// A test of our own decision starts no program (GRIM-874): the hook scripts/lib/program-starts.mts, on planted test files in a
// copy with a list of its own, and the list's reader, scripts/lib/program-files.mts.
// Holds checks-and-release C32.

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { broughtIn, LIST, mayStart, parseProgramFiles, problemsAtEnd } from '../scripts/lib/program-files.mts';
import { checkIn, tree } from './check-fixture.mts';
import { root, run } from './helpers.mts';
import type { Env } from './helpers.mts';

/** Each call that starts a program, on Node itself, which ends at once. */
const STARTS: Record<string, string> = {
  spawn: "await once(cp.spawn(process.execPath, ['-e', '']), 'close')",
  spawnSync: "cp.spawnSync(process.execPath, ['-e', ''], { timeout: 60_000 })",
  exec: "await new Promise(done => cp.exec('node -e 0', done))",
  execSync: "cp.execSync('node -e 0', { timeout: 60_000 })",
  execFile: "await new Promise(done => cp.execFile(process.execPath, ['-e', ''], done))",
  execFileSync: "cp.execFileSync(process.execPath, ['-e', ''], { timeout: 60_000 })",
  fork: "await once(cp.fork('empty.mjs'), 'close')",
  'exec as a promise': "await promisify(cp.exec)('node -e 0')",
  'execFile as a promise': "await promisify(cp.execFile)(process.execPath, ['-e', ''])",
};
const HEAD = "import * as cp from 'node:child_process';\nimport { once } from 'node:events';\nimport { test } from 'node:test';\nimport { promisify } from 'node:util';\n";

/** Runs one planted test file, by its path, in a copy of the hook whose list is `list`. */
function planted(t: TestContext, { file = 'tests/a.test.mts', body, list = '', isFull = false }: { file?: string; body: string; list?: string; isFull?: boolean }) {
  const dir = mkdtempSync(join(tmpdir(), 'grimoire-starts-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  for (const folder of ['tests', 'brigade/service', 'scripts/lib']) mkdirSync(join(dir, folder), { recursive: true });
  for (const name of ['program-files.mts', 'program-starts.mts']) cpSync(join(root, 'scripts/lib', name), join(dir, 'scripts/lib', name));
  writeFileSync(join(dir, 'empty.mjs'), '');
  writeFileSync(join(dir, LIST), list);
  writeFileSync(join(dir, 'brigade/service/b.test.mts'), `${HEAD}test('b', async () => { ${STARTS.spawnSync}; });`);
  writeFileSync(join(dir, file), HEAD + body);
  const hook = pathToFileURL(join(dir, 'scripts/lib/program-starts.mts')).href;
  // Something else has imported the calls before the hook loads, as another --import may.
  const r = run(`--import=data:text/javascript,import 'node:child_process'`, [`--import=${hook}`, join(dir, file)], { cwd: dir, env: { GRIMOIRE_TEST_FULL: isFull ? '1' : null, NODE_TEST_CONTEXT: null } });
  return { code: r.code, out: r.stdout + r.stderr };
}

test('the list takes a path and a reason, and a system where the path starts a program there alone', () => {
  const list = parseProgramFiles('# why\n\ntests/a.test.mts: git\r\nbrigade/service/b.test.mjs (windows, macos): its store\n');
  assert.deepEqual([...list], [['tests/a.test.mts', []], ['brigade/service/b.test.mjs', ['win32', 'darwin']]]);
  assert.deepEqual(['linux', 'win32', 'darwin'].map(platform => mayStart(list, ['brigade/service/b.test.mjs'], platform)), [false, true, true]);
  for (const line of ['tests/a.test.mts', 'tests/a.test.mts:', 'tests/a.mts: why', 'tests/a.test.mts (plan9): why', 'tests/a.test.mts (constructor): why', 'tests/a.test.mts: why\ntests/a.test.mts: again'])
    assert.throws(() => parseProgramFiles(line), /tests\/program-files\.txt line \d: .*\nNEXT: /, line);
});

test('each line of the list names a test file that is there', () => {
  const list = parseProgramFiles(readFileSync(join(root, LIST), 'utf8'));
  assert.ok(list.size > 0);
  assert.deepEqual([...list.keys()].filter(file => !existsSync(join(root, file))), [], `NEXT: take the line off ${LIST}, or give it the file's new path`);
});

test('every call that starts a program is refused in a file that is not listed', t => {
  // Each start has a test of its own there, so one that got through shows as a test that passed.
  const names = Object.keys(STARTS);
  const { code, out } = planted(t, { body: names.map(name => `test(${JSON.stringify(name)}, async () => { ${STARTS[name]}; });`).join('\n') });
  assert.equal(code, 1, out);
  assert.match(out, new RegExp(`^. fail ${names.length}$`, 'm'), out);
  assert.match(out, /tests\/a\.test\.mts started a program \(node(\.exe)?\), and is not on tests\/program-files\.txt for this system\.\n\s*NEXT: /);
});

test('every call starts its program in a listed file', t => {
  const names = Object.keys(STARTS);
  const { code, out } = planted(t, { list: 'tests/a.test.mts: why\n', isFull: true, body: names.map(name => `test(${JSON.stringify(name)}, async () => { ${STARTS[name]}; });`).join('\n') });
  assert.equal(code, 0, out);
  assert.match(out, new RegExp(`^. pass ${names.length}$`, 'm'), out);
});

test('a refused start that the code catches still fails the file, and so does one as the process ends', t => {
  const cases = {
    'tests/a.test.mts': `test('a', () => { try { ${STARTS.spawnSync}; } catch {} });`,
    'brigade/service/a.test.mts': `test('a', () => { process.on('exit', () => { try { ${STARTS.spawnSync}; } catch {} }); });`,
  };
  for (const [file, body] of Object.entries(cases)) {
    const { code, out } = planted(t, { file, body });
    assert.match(out, /^. pass 1$/m, out);
    assert.match(out, new RegExp(`^REFUSED: ${file} started a program .*\nNEXT: `, 'm'));
    assert.equal(code, 1, out);
  }
});

test('a file that brings in others goes by their lines', t => {
  const body = "import '../brigade/service/b.test.mts';\n";
  assert.deepEqual(broughtIn('tests/a.test.mts', HEAD + body), ['tests/a.test.mts', 'brigade/service/b.test.mts']);
  const listed = planted(t, { body, list: 'brigade/service/b.test.mts: why\n' });
  assert.equal(listed.code, 0, listed.out);
  const unlisted = planted(t, { body });
  assert.equal(unlisted.code, 1, unlisted.out);
  assert.match(unlisted.out, /REFUSED: tests\/a\.test\.mts, brigade\/service\/b\.test\.mts started a program/);
});

test('a listed file that starts no program fails a full run alone', t => {
  const some = planted(t, { body: "test('a', () => {});", list: 'tests/a.test.mts: why\n' });
  assert.equal(some.code, 0, some.out);
  const list = parseProgramFiles('tests/a.test.mts: why\ntests/w.test.mts (windows): why\n');
  const idle = { list, files: ['tests/a.test.mts'], platform: 'linux', isFull: true, started: [] };
  assert.match(problemsAtEnd(idle).join(), /^tests\/a\.test\.mts is on tests\/program-files\.txt for this system and started no program\.\nNEXT: /);
  assert.deepEqual(problemsAtEnd({ ...idle, isFull: false }), []);
  assert.deepEqual(problemsAtEnd({ ...idle, started: ['git'] }), []);
  assert.deepEqual(problemsAtEnd({ ...idle, files: ['tests/w.test.mts'] }), []);
  assert.equal(problemsAtEnd({ ...idle, files: ['tests/w.test.mts'], platform: 'win32' }).length, 1);
});

test('the check refuses a planted test that starts a program, and a line that is no longer needed', () => {
  const dir = tree();
  mkdirSync(join(dir, 'tests'));
  writeFileSync(join(dir, LIST), 'tests/idle.test.mts: why\n');
  writeFileSync(join(dir, 'tests/idle.test.mts'), `${HEAD}test('idle', () => {});`);
  writeFileSync(join(dir, 'tests/new.test.mts'), `${HEAD}test('new', () => { try { ${STARTS.spawnSync}; } catch {} });`);
  const check = (env: Env) => {
    const r = run(checkIn(dir), [], { cwd: dir, env: { GRIMOIRE_IN_TEST: null, CI: null, GRIMOIRE_LINT_DIR: null, ...env }, timeout: 120_000 });
    assert.equal(r.code, 1, r.stdout + r.stderr);
    assert.match(r.stdout + r.stderr, /REFUSED: tests\/new\.test\.mts started a program/);
    return r.stdout + r.stderr;
  };
  assert.match(check({ CI: 'true' }), /REFUSED: tests\/idle\.test\.mts is on tests\/program-files\.txt for this system and started no program/);
  // Where the lint or the browser may be missing, a test that skips for it starts nothing, and its line is still needed.
  assert.doesNotMatch(check({}), /idle\.test\.mts is on/);
});
