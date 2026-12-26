// The step that runs a pull request's new and changed tests again (GRIM-732, scripts/repeat-changed-tests.mts).

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import type { TestEvent } from 'node:test/reporters';
import { HANG_MS } from '../brigade/service/wait.mts';
import failedOnly from '../scripts/lib/failed-only.mts';
import { failedTests, filesFor, modRun, repeat, runNode } from '../scripts/repeat-changed-tests.mts';
import type { Run } from '../scripts/repeat-changed-tests.mts';

/** A test file on disk that fails each time its count of runs comes to a multiple of `every`. */
function planted(t: TestContext, every: number) {
  const folder = mkdtempSync(join(tmpdir(), 'grimoire-repeat-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const count = join(folder, 'count');
  writeFileSync(count, '0');
  const file = join(folder, 'planted.test.mjs');
  writeFileSync(file, `import { test } from 'node:test';
import { readFileSync, writeFileSync } from 'node:fs';
const runs = Number(readFileSync(${JSON.stringify(count)}, 'utf8')) + 1;
writeFileSync(${JSON.stringify(count)}, String(runs));
test('a steady one', () => {});
test('the planted one', () => { if (runs % ${every} === 0) throw new Error('now and then'); });
`);
  return { file, runs: () => Number(readFileSync(count, 'utf8')) };
}

test('a planted test that fails one time in three is caught, with its name and its count, and gets no run for a pass', t => {
  const { file, runs } = planted(t, 3);
  const said: string[] = [];
  assert.equal(repeat({ files: [file], run: runNode, say: line => said.push(line), budgetMs: 600_000 }), false);
  assert.equal(said[1], `FAILED: ${file} failed 1 of 5 runs: the planted one`);
  assert.match(said.at(-1)!, /^NEXT: /);
  assert.equal(runs(), 5);
});

/** What the step says when each run of a file is `ran`. */
function logOf(ran: Run) {
  const said: string[] = [];
  assert.equal(repeat({ files: ['a file'], run: () => ran, say: line => said.push(line) }), false);
  return said.join('\n');
}

test('a test that fails early in a long file is named with its whole message, and the output stays short', t => {
  const folder = mkdtempSync(join(tmpdir(), 'grimoire-repeat-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, 'long.test.mjs');
  writeFileSync(file, `import { test } from 'node:test';
test('the early one', () => { throw new Error(Array.from({ length: 200 }, (_, i) => 'line ' + i + ' of the message').join('\\n')); });
for (let i = 0; i < 400; i++) test('fine ' + i, () => console.log('chatter'));
`);
  const log = logOf(runNode(file, HANG_MS));
  assert.match(log, /not ok \d+ - the early one/);
  assert.deepEqual(Array.from({ length: 200 }, (_, i) => i).filter(i => !log.includes(`line ${i} of the message`)), []);
  assert.ok(log.split('\n').length < 450, `${log.split('\n').length} lines`);
});

test('a failed test is shown before the run ends, so a run cut off still shows it', async () => {
  const error = Object.assign(new Error('the wait failed'), { code: 'ERR_TEST_FAILURE', failureType: 'testCodeFailure' });
  let isOver = false;
  async function* events() {
    yield { type: 'test:fail', data: { name: 'the early one', nesting: 0, testNumber: 1, details: { duration_ms: 1, error } } } as unknown as TestEvent;
    isOver = true;
  }
  let shown = '';
  for await (const text of failedOnly(events())) if (!isOver) shown += text;
  assert.match(shown, /the wait failed/);
  assert.match(logOf({ passed: undefined, output: 'not ok 1 - the early one\n', failures: shown }), /the wait failed[^]*FAILED: a file /);
});

/** Runs `files` on a clock of its own: each run takes the time `takes` gives next, or is cut off at its limit. */
function timed(files: string[], takes: (file: string, run: number) => number, output = '') {
  let clock = 0;
  const said: string[] = [];
  const runs = new Map<string, number>();
  const run = (file: string, limitMs: number): Run => {
    runs.set(file, (runs.get(file) ?? 0) + 1);
    const needs = takes(file, runs.get(file)!);
    clock += Math.min(needs, limitMs);
    return { passed: needs > limitMs ? undefined : true, output };
  };
  const isClean = repeat({ files, run, say: line => said.push(line), now: () => clock });
  return { isClean, said, seconds: clock / 1000 };
}

test('the step stops when its time is over, and names what it left out', () => {
  const { isClean, said, seconds } = timed(['small', 'large', 'longer', 'last'], file => ({ small: 5, large: 40, longer: 60 })[file]! * 1000);
  assert.deepEqual([isClean, seconds], [true, 150]);
  assert.deepEqual(said, [
    'ok: small passed 5 of 5 runs', 'ok: large passed 2 of 2 runs', 'NOTE: large ran 2 times and not 5, as the time for this step was over',
    'LEFT OUT: longer, as the time for this step was over', 'LEFT OUT: last, as the time for this step was over',
  ]);
});

test('a run that hangs fails its file, and so does one cut off after a test in it failed', () => {
  const hung = timed(['sticks', 'next'], (file, run) => (file === 'sticks' && run === 3 ? Infinity : 1000));
  assert.equal(hung.isClean, false);
  assert.match(hung.said.join('\n'), /The run did not end in 30 s, and the longest before it took 1 s\.\nFAILED: sticks failed 1 of 5 runs: .*\nok: next passed 5 of 5 runs\nNEXT: /);
  const cut = timed(['slow'], () => Infinity, 'not ok 1 - the broken one\n');
  assert.equal(cut.isClean, false);
  assert.match(cut.said.join('\n'), /FAILED: slow failed 1 of 1 runs: the broken one/);
});

test('the script itself exits 1 on a pull request whose new test fails, and 0 once it passes', t => {
  const folder = mkdtempSync(join(tmpdir(), 'grimoire-repeat-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const git = (...args: string[]) => {
    const { status, stderr } = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: folder, encoding: 'utf8', timeout: HANG_MS });
    assert.equal(status, 0, stderr);
  };
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  };
  /** Merges a branch that writes the test, as GitHub does for a pull request, and runs the script on the merge. */
  const merged = (branch: string, body: string) => {
    git('switch', '-qc', branch);
    write('tests/new.test.mjs', `import { test } from 'node:test';\ntest('the new one', () => { ${body} });\n`);
    git('add', '-A');
    git('commit', '-qm', branch);
    git('switch', '-q', 'main');
    git('merge', '-q', '--no-ff', '-m', 'merge', branch);
    return spawnSync(process.execPath, [join(import.meta.dirname, '..', 'scripts', 'repeat-changed-tests.mts'), 'linux'], { cwd: folder, encoding: 'utf8', timeout: HANG_MS });
  };
  git('init', '-q', '-b', 'main');
  write('.github/workflows/check.yml', 'jobs:\n');
  git('add', '-A');
  git('commit', '-qm', 'base');
  const red = merged('red', "throw new Error('broken')");
  assert.deepEqual([red.status, /FAILED: tests\/new\.test\.mjs failed 5 of 5 runs: the new one/.test(red.stdout)], [1, true], red.stdout + red.stderr);
  const green = merged('green', '');
  assert.deepEqual([green.status, /ok: tests\/new\.test\.mjs passed 5 of 5 runs/.test(green.stdout)], [0, true], green.stdout + green.stderr);
});

test("a failed test of the mod is named, and its message kept, from Claude Code's own output", () => {
  const output = 'brigade/a.test.ts:\n(pass) panes > it opens [2.92ms]\n(fail) panes > it shuts [1.73ms]\n  Error: now and then\n\n 1 pass\n 1 fail\n';
  assert.deepEqual(failedTests(output), ['panes > it shuts']);
  const passes = Array.from({ length: 400 }, (_, i) => `(pass) panes > fine ${i} [0.10ms]\n`).join('');
  const log = logOf(modRun({ status: 1, signal: null, stdout: output + passes, stderr: 'chatter\n'.repeat(400) }));
  assert.match(log, /\(fail\) panes > it shuts \[1\.73ms\]\n  Error: now and then\n/);
  assert.ok(log.split('\n').length < 200, `${log.split('\n').length} lines`);
});

test('each job repeats the changed tests that it runs', () => {
  const workflow = 'jobs:\n  linux:\n    steps:\n      - run: node scripts/check.mjs\n  macos:\n    steps:\n      - run: node --test brigade/service/a.test.mts tests/b.test.mts\n  windows-service:\n    steps:\n      - run: node --test tests/b.test.mts\n';
  const changed = ['README.md', 'brigade/service/a.test.mts', 'tests/b.test.mts', 'tests/c.test.mjs', 'brigade/panes.test.tsx', 'brigade/service/a.mts'];
  assert.deepEqual(filesFor('linux', changed, workflow), ['brigade/service/a.test.mts', 'tests/b.test.mts', 'tests/c.test.mjs']);
  assert.deepEqual(filesFor('macos', changed, workflow), ['brigade/service/a.test.mts', 'tests/b.test.mts']);
  assert.deepEqual(filesFor('windows-service', changed, workflow), ['tests/b.test.mts']);
  assert.deepEqual(filesFor('mod', changed, workflow), ['brigade/panes.test.tsx']);
  assert.throws(() => filesFor('macos', changed, 'jobs:\n'), /no job macos/);
});
