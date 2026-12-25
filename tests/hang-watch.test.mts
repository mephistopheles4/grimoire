// The watch that ends a test file which never exits (GRIM-651): scripts/lib/hang-watch.mts and its thread. Each case runs a
// planted file under Node's own runner, as the suites run, with a short quiet limit.

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { endLeft, untilEnded } from '../brigade/service/wait.mts';
import { QUIET_MS, under } from '../scripts/lib/hang-watch.mts';
import { checkIn, tree } from './check-fixture.mts';
import { root, run, runAsync } from './helpers.mts';

const WATCH = pathToFileURL(join(root, 'scripts', 'lib', 'hang-watch.mts')).href;
/** Far past a planted file's start on a busy runner, and far under the real limit. */
const QUIET = { GRIMOIRE_TEST_QUIET_MS: '10000' };
/** Blocks the planted file's process, using no processor time, and only for so long, so a failed case leaves nothing running. */
const block = (ms: number) => `Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${ms});`;
/** A child the test never ends, held open by a server, with its pid left in the folder. */
const LEAVES_CHILD = `const c = spawn(process.execPath, ['-e', "require('node:net').createServer().listen(0, '127.0.0.1')"], { stdio: 'ignore' }); writeFileSync(join(import.meta.dirname, 'pid'), String(c.pid));`;
const HEAD = "import { spawn } from 'node:child_process';\nimport { writeFileSync } from 'node:fs';\nimport { createServer } from 'node:net';\nimport { join } from 'node:path';\nimport { test } from 'node:test';\n";

/** Ends the children a planted file left in `dir`, should the watch not have. */
const endsChild = (t: TestContext, dir: string) => t.after(() => existsSync(join(dir, 'pid')) && endLeft(readFileSync(join(dir, 'pid'), 'utf8').split(' ').map(Number)));

/** Runs `files`, each a name and its body, and returns what the runner said. `first` is loaded before the watch. */
async function watched(t: TestContext, files: Record<string, string>, first: string | undefined = undefined) {
  const dir = mkdtempSync(join(tmpdir(), 'grimoire-hang-'));
  endsChild(t, dir);
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  const paths = Object.entries(files).map(([name, body]) => {
    writeFileSync(join(dir, name), HEAD + body);
    return join(dir, name);
  });
  const r = await runAsync(`--import=${first ?? WATCH}`, [`--import=${WATCH}`, '--test', '--test-reporter=spec', ...paths], { cwd: dir, env: QUIET });
  return { code: r.code, out: r.stdout + r.stderr, dir };
}

test('a test file that passes and never exits is ended and named with the child it left, and the other files still run', async t => {
  const { code, out, dir } = await watched(t, {
    'left-child.test.mjs': `test('leaves a child', () => { ${LEAVES_CHILD} });`,
    'fine.test.mjs': "test('is fine', () => {});",
  });
  assert.equal(code, 1, out);
  assert.match(out, /HUNG: left-child\.test\.mjs: no test started or ended for 10000 ms/);
  assert.match(out, /last test event: ended leaves a child/);
  assert.match(out, /still open in it: .*ProcessWrap/);
  const pid = Number(readFileSync(join(dir, 'pid'), 'utf8'));
  assert.match(out, new RegExp(`^\\W*${pid} \\(parent \\d+\\) `, 'm'));
  assert.match(out, /NEXT: /);
  assert.match(out, /is fine/);
  assert.doesNotMatch(out, /HUNG: fine/);
  await untilEnded(pid, 'the child it left');
});

/**
 * Loaded before the watch, it has the watch's thread wait 3 s before each kill but its first, so that what it ends first is
 * long gone while the rest still runs. It says each wait, so a test can tell that it reached the thread.
 */
const HOLDS_KILLS = `data:text/javascript,${encodeURIComponent(`
import workers from 'node:worker_threads';
import { syncBuiltinESMExports } from 'node:module';
const slow = 'data:text/javascript,' + encodeURIComponent("import { writeSync } from 'node:fs'; const { kill } = process; let kills = 0; process.kill = (...args) => { if (kills++) { writeSync(2, 'a kill is held\\\\n'); ${block(3000)} } return kill.apply(process, args); };");
const { Worker } = workers;
if (workers.isMainThread) {
  workers.Worker = class extends Worker { constructor(url, options) { super(url, { ...options, execArgv: ['--import', slow] }); } };
  syncBuiltinESMExports();
}`)}`;

test('a file that could finish by itself once the watch ends its first child still fails, and none of its children is left', async t => {
  // Whichever child is ended first, the file has nothing left to hold it open (GRIM-677).
  const child = `spawn(process.execPath, ['-e', "require('node:net').createServer().listen(0, '127.0.0.1')"], { stdio: 'ignore' })`;
  const { code, out, dir } = await watched(
    t,
    { 'two.test.mjs': `test('leaves two', () => { const both = [${child}, ${child}]; writeFileSync(join(import.meta.dirname, 'pid'), both.map(c => c.pid).join(' ')); for (const c of both) c.once('exit', () => both.forEach(one => one.unref())); });` },
    HOLDS_KILLS,
  );
  assert.match(out, /HUNG: two\.test\.mjs: /);
  assert.match(out, /a kill is held/);
  assert.equal(code, 1, out);
  await untilEnded(readFileSync(join(dir, 'pid'), 'utf8').split(' ').map(Number), 'the children it left');
});

test('a program that started before the file is not its child, though its own parent once had the file\'s number', () => {
  // As on GitHub's Windows machine: the parent of wininit has ended, and Windows gives its number to a test file (GRIM-671).
  const file = { pid: 708, parent: 7204, startedAt: 5000, command: 'node left-child.test.mjs' };
  const child = { pid: 9000, parent: 708, startedAt: 5000, command: 'node -e' };
  const grandchild = { pid: 9004, parent: 9000, startedAt: 6000, command: 'cmd' };
  const wininit = { pid: 820, parent: 708, startedAt: 1000, command: 'wininit.exe' };
  const runner = { pid: 3940, parent: 820, startedAt: 2000, command: 'Runner.Listener.exe' };
  const untold = { pid: 720, parent: 708, startedAt: NaN, command: '' };
  assert.deepEqual(under([wininit, untold, runner, file, child, grandchild], file.pid), [child, grandchild]);
  // Linux and macOS give an orphan a new parent, and no start is read there.
  const plain = [{ pid: 7, parent: 1, command: 'node' }, { pid: 8, parent: 7, command: 'node -e' }];
  assert.deepEqual(under(plain, 7), [plain[1]]);
});

test('a test file with no child is told what holds it open', async t => {
  const { code, out } = await watched(t, { 'server.test.mts': "test('leaves a server', (_t, done) => { createServer().listen(0, '127.0.0.1', done); });" });
  assert.equal(code, 1, out);
  assert.match(out, /HUNG: server\.test\.mts: /);
  assert.match(out, /still open in it: .*TCPServerWrap/);
  assert.match(out, /its processes: none/);
});

test('a test that blocks its whole process, which the limit for one test cannot end, is ended and named', async t => {
  const { code, out } = await watched(t, { 'blocked.test.mjs': `test('fine', () => {});\ntest('blocks here', () => { ${block(120_000)} });` });
  assert.equal(code, 1, out);
  assert.match(out, /HUNG: blocked\.test\.mjs: /);
  assert.match(out, /last test event: started blocks here/);
  assert.match(out, /still open in it: not known, since its process is blocked/);
});

test('a healthy file that runs past the limit in all passes, and the real limit is past the one for a single test', async t => {
  // Six tests of 2.5 s: past the 10 s limit together, a quarter of it each.
  const { code, out } = await watched(t, { 'slow.test.mjs': `for (let i = 0; i < 6; i++) test('fine ' + i, () => { ${block(2500)} });` });
  assert.equal(code, 0, out);
  assert.doesNotMatch(out, /HUNG/);
  assert.ok(QUIET_MS > 300_000);
});

test('the check ends a test file that never exits, names it and fails', t => {
  const dir = tree();
  mkdirSync(join(dir, 'tests'));
  endsChild(t, join(dir, 'tests'));
  writeFileSync(join(dir, 'tests', 'left-child.test.mjs'), `${HEAD}test('leaves a child', () => { ${LEAVES_CHILD} });`);
  const r = run(checkIn(dir), [], { cwd: dir, env: { GRIMOIRE_IN_TEST: null, ...QUIET }, timeout: 120_000 });
  assert.equal(r.code, 1, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout + r.stderr, /HUNG: left-child\.test\.mjs: /);
  assert.match(r.stderr, /the test suite failed/);
});

test('every other place that runs the Node tests loads the watch and a limit for one test: the workflows and athanor', () => {
  const folder = join(root, '.github', 'workflows');
  const lines = [
    ...readdirSync(folder).flatMap(name => readFileSync(join(folder, name), 'utf8').split('\n').filter(line => !/^\s*#/.test(line))),
    ...Object.values(JSON.parse(readFileSync(join(root, 'athanor.json'), 'utf8')).commands as Record<string, string[] | { argv: string[] }>).map(one => (Array.isArray(one) ? one : one.argv).join(' ')),
  ].filter(line => /\bnode\b.* --test /.test(line));
  assert.ok(lines.length >= 6, `found only ${lines.length}`);
  for (const line of lines) assert.match(line, /node (?:--disable-warning=\S+ )?--import=\.\/scripts\/lib\/hang-watch\.mts --test --test-timeout=300000 /);
});
