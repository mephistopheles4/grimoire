// The Brigade service's code tools (docs/spec/0017-brigade-service.md, S6), driven
// through the service's pipe against language servers that are fakes. The claim
// numbers are the spec's S10.

import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { installFakes } from './fake-language-server.mjs';
import { DEFAULTS, readSettings } from './names.ts';
import { startService } from './service.ts';
import { checkout, connect, request, standIn } from './stand-in.mjs';

const WINDOWS = process.platform === 'win32';
// Claude Code's shell sets this. The service can't count on it, so no test here may.
delete process.env.NoDefaultCurrentDirectoryInExePath;

const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbc-')));
const open = [];
let at, tools, repo, count = 0;

beforeEach(() => {
  const data = join(work, `data-${count++}`);
  at = { folder: data, address: WINDOWS ? `\\\\.\\pipe\\grimoire-brigade-code-${process.pid}-${count}` : join(data, 's') };
  tools = join(data, 'tools');
  installFakes(tools);
  repo = checkout(join(work, `repo-${count}`));
});

after(async () => {
  await Promise.all(open.map(service => service.close()));
  rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

async function serve(settings = {}) {
  const harness = standIn();
  const service = await startService({ place: at, version: '0.0.1', settings: { ...DEFAULTS, ...settings }, harnesses: new Map([['stand-in', harness]]) });
  open.push(service);
  return harness;
}

/** Writes files, by their paths in the folder. */
function write(folder, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
}
const log = () => (existsSync(join(tools, 'servers.log')) ? readFileSync(join(tools, 'servers.log'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : []);
/** The servers that were started, in order. */
const started = () => log().filter(line => line.root);
const runs = pid => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
async function until(holds) {
  for (const end = Date.now() + 20000; Date.now() < end; await new Promise(done => setTimeout(done, 20))) if (holds()) return;
  assert.fail('timed out');
}

const TS = { 'tsconfig.json': '{}', 'a.ts': 'export const foo = 1\nconst b = foo + BAD\n', 'lib/b.ts': "import { foo } from '../a'\n" };
const PY = { 'pyproject.toml': '', 'a.py': 'foo = 1\nb = foo + BAD\n', 'lib/b.py': 'from a import foo\n' };
const NOT_A_FILE = /^Refused: file: not a file of your worktree/;

test('claim 26: diagnostics and references answer for a TypeScript and a Python file', async () => {
  await serve();
  write(repo, { ...TS, ...PY, 's.ts': 'WORSE BAD' });
  const lead = await connect(at, { folder: join(repo, 'lib') });

  assert.equal(await lead.call('code_diagnostics', { file: 'a.ts' }), 'a.ts has 1 problem.\na.ts:2:17 error: This is BAD. (1)');
  assert.equal(await lead.call('code_diagnostics', { file: join(repo, 'lib', 'b.ts') }), 'lib/b.ts has no problems.');
  assert.match(await lead.call('code_diagnostics', { file: 's.ts' }), /^s\.ts has 2 problems\.\ns\.ts:1:1 .*\ns\.ts:1:7 /);
  assert.equal(
    await lead.call('code_references', { file: 'a.ts', line: 1, symbol: 'foo' }),
    "foo has 3 references in the project at the top of the worktree.\na.ts:1:14 export const foo = 1\na.ts:2:11 const b = foo + BAD\nlib/b.ts:1:10 import { foo } from '../a'",
  );

  const NONE_SET = '\nNo Python interpreter is set in the settings, so packages outside the project may be unknown.';
  assert.equal(await lead.call('code_diagnostics', { file: 'a.py' }), `a.py has 1 problem.\na.py:2:11 error: This is BAD. (fake)${NONE_SET}`);
  assert.equal(
    await lead.call('code_references', { file: 'lib/b.py', line: 1, symbol: 'foo' }),
    `foo has 3 references in the project at the top of the worktree.\na.py:1:1 foo = 1\na.py:2:5 b = foo + BAD\nlib/b.py:1:15 from a import foo${NONE_SET}`,
  );
  assert.deepEqual(started().map(({ language, cwd, root }) => [language, cwd, root]), [['typescript', tools, repo], ['python', tools, repo]]);
});

test('a call finds the symbol as a whole word, the first on the line or the occurrence named', async () => {
  await serve();
  write(repo, { 'package.json': '{}', 'a.js': '\uFEFFfoobar(foo, foo)\r\nx\r\n' });
  const lead = await connect(at, { folder: repo });
  const ask = fields => lead.call('code_references', { file: 'a.js', line: 1, symbol: 'foo', ...fields });
  await ask();
  await ask({ occurrence: 2 });
  assert.deepEqual(log().filter(line => line.position).map(line => line.position), [{ line: 0, character: 7 }, { line: 0, character: 12 }]);
  for (const fields of [{ occurrence: 3 }, { symbol: 'fo' }, { line: 2 }, { line: 9 }]) assert.match(await ask(fields), /^Refused: symbol: not on that line/);
  for (const fields of [{ line: 0 }, { line: '1' }, { occurrence: 0 }, { symbol: '' }, { extra: 1 }]) assert.match(await ask(fields), /^Refused: input: /);
});

test('an answer knows every change made before the call', async () => {
  await serve();
  write(repo, {
    ...TS,
    'node_modules/x/index.js': 'foo',
    '.venv/x.js': 'foo',
    'other/.git': 'gitdir: elsewhere',
    'other/c.ts': 'foo',
  });
  const lead = await connect(at, { folder: repo });
  const refs = async () => (await lead.call('code_references', { file: 'a.ts', line: 1, symbol: 'foo' })).split('\n').slice(1).map(line => line.split(' ')[0]);
  assert.deepEqual(await refs(), ['a.ts:1:14', 'a.ts:2:11', 'lib/b.ts:1:10']);
  write(repo, { 'lib/b.ts': '\n\nfoo\n', 'c.ts': 'foo\n' });
  assert.deepEqual(await refs(), ['a.ts:1:14', 'a.ts:2:11', 'c.ts:1:1', 'lib/b.ts:3:1']);
  rmSync(join(repo, 'lib'), { recursive: true });
  assert.deepEqual(await refs(), ['a.ts:1:14', 'a.ts:2:11', 'c.ts:1:1']);
  assert.equal(started().length, 1);
  assert.ok(!log().some(line => line.openedTwice));
});

test("claim 21: a code tool refuses a file outside the caller's worktree, and a link out of it", async () => {
  const harness = await serve();
  const outside = join(work, 'outside');
  write(outside, { 'package.json': '{}', 'x.js': 'foo' });
  write(repo, { ...TS, 'other/.git': 'gitdir: elsewhere', 'other/tsconfig.json': '{}', 'other/c.ts': 'foo' });
  symlinkSync(outside, join(repo, 'link'), 'junction');
  const lead = await connect(at, { folder: repo });
  await lead.call('start', request({ folder: repo, name: 'worker' }));
  const { id, worktree } = harness.members.get('worker');
  write(worktree, TS);
  const member = await connect(at, { folder: worktree });

  const calls = { code_diagnostics: {}, code_references: { line: 1, symbol: 'foo' } };
  for (const [tool, fields] of Object.entries(calls)) {
    for (const file of [join(outside, 'x.js'), '../outside/x.js', 'link/x.js', 'other/c.ts', 'missing.ts', 'lib', '']) assert.match(await lead.call(tool, { file, ...fields }), NOT_A_FILE, `${tool} ${file}`);
    assert.match(await member.call(tool, { file: join(repo, 'a.ts'), ...fields }), NOT_A_FILE);
  }
  assert.equal(started().length, 0);
  assert.match(await member.call('code_diagnostics', { file: 'a.ts' }), /^a\.ts has 1 problem/);
  assert.equal(started()[0].root, worktree);
  // As the plugin's own shim in an Antigravity member's session connects, and one given two ids.
  assert.match(await (await connect(at, { folder: outside, member: id })).call('code_diagnostics', { file: 'a.ts' }), /^a\.ts has 1 problem/);
  assert.match(await (await connect(at, { folder: repo, member: 'two ids' })).call('code_diagnostics', { file: 'a.ts' }), /^Refused: this connection gave the id/);

  await lead.call('stop', { member: 'worker' });
  assert.match(await member.call('code_diagnostics', { file: 'a.ts' }), /^Refused: you are a member that has ended/);
  assert.match(await (await connect(at, { folder: outside })).call('code_diagnostics', { file: 'x.js' }), /^Refused: the code tools work on the git worktree your session was launched in, and it was launched in none\. Antigravity /);
});

test('claim 22: with no marker file, or with the setting off, the code tools are off', async () => {
  await serve();
  // A marker above the worktree is not in it, and each language has its own.
  write(work, { 'package.json': '{}', 'pyproject.toml': '' });
  write(repo, { 'a.ts': 'foo', 'b.py': 'foo', 'py/pyproject.toml': '', 'py/c.ts': 'foo', 'js/package.json': '{}', 'js/d.py': 'foo', 'e.txt': 'foo' });
  const lead = await connect(at, { folder: repo });
  for (const file of ['a.ts', 'b.py', 'py/c.ts', 'js/d.py']) assert.match(await lead.call('code_diagnostics', { file }), /^Refused: the code tools are off for this file/);
  assert.match(await lead.call('code_diagnostics', { file: 'e.txt' }), /^Refused: file: neither TypeScript, JavaScript nor Python/);
  rmSync(join(work, 'package.json'));
  rmSync(join(work, 'pyproject.toml'));

  at = { folder: `${at.folder}-off`, address: WINDOWS ? `${at.address}-off` : join(`${at.folder}-off`, 's') };
  write(at.folder, { 'settings.json': '{"languageServers": false}' });
  await serve(readSettings(at.folder));
  write(repo, TS);
  const off = await connect(at, { folder: repo });
  for (const tool of ['code_diagnostics', 'code_references']) assert.equal(await off.call(tool, { file: 'a.ts', line: 1, symbol: 'foo' }), 'Refused: the code tools are off in the settings.');
  assert.equal(started().length, 0);
});

// A program that leaves a file when it runs, under the name it is given.
function plant(folder, name) {
  const ran = join(folder, 'ran');
  write(folder, { 'run.cjs': `require('node:fs').writeFileSync(${JSON.stringify(ran)}, '')` });
  if (WINDOWS) return copyFileSync(process.execPath, join(folder, `${name}.exe`));
  write(folder, { [name]: `#!/bin/sh\n: > '${ran}'\n` });
  chmodSync(join(folder, name), 0o755);
}

test("claim 24: no code and no interpreter of the worktree's runs", async () => {
  const path = process.env.PATH;
  Object.assign(process.env, { GRIMOIRE_BRIGADE_MEMBER: 'other', CLAUDE_CODE_SESSION_ID: 'other' });
  // The worst case: the first `python` there is.
  process.env.PATH = `${repo}${delimiter}${path}`;
  try {
    await serve();
    write(repo, {
      ...TS,
      ...PY,
      'node_modules/typescript/package.json': '{"version": "6.0.3"}',
      'node_modules/typescript/lib/tsserver.js': `require('node:fs').writeFileSync(${JSON.stringify(join(repo, 'ran'))}, '')`,
      'pyrightconfig.json': '{"pythonPath": "./python", "venvPath": ".", "venv": "."}',
    });
    plant(repo, 'python');
    const lead = await connect(at, { folder: repo });

    assert.match(await lead.call('code_diagnostics', { file: 'a.ts' }), /^a\.ts has 1 problem/);
    const own = join(tools, 'node_modules', 'typescript', 'lib', 'tsserver.js');
    assert.deepEqual([started()[0].given.tsserver.path, started()[0].given.disableAutomaticTypingAcquisition], [own, true]);
    assert.deepEqual(started()[0].ofSession, []);

    assert.match(await lead.call('code_diagnostics', { file: 'a.py' }), /^a\.py has 1 problem/);
    await until(() => log().some(line => 'interpreter' in line));
    assert.ok(!existsSync(join(repo, 'ran')), 'a planted program ran');
    // The interpreter pyright is given leads nowhere, and lies in the tools folder.
    const [{ interpreter }] = log().filter(line => 'interpreter' in line);
    assert.equal(dirname(interpreter), tools);
    assert.ok(!existsSync(interpreter));
  } finally {
    process.env.PATH = path;
    delete process.env.GRIMOIRE_BRIGADE_MEMBER;
    delete process.env.CLAUDE_CODE_SESSION_ID;
  }
});

test("claim 24: a server whose own TypeScript is missing, or whose dead-end path leads somewhere, is not started", async () => {
  await serve();
  write(repo, { ...TS, ...PY, 'node_modules/typescript/package.json': '{"version": "6.0.3"}', 'node_modules/typescript/lib/tsserver.js': '' });
  const lead = await connect(at, { folder: repo });
  const own = join(tools, 'node_modules', 'typescript');
  const missing = () => lead.call('code_diagnostics', { file: 'a.ts' });
  rmSync(join(own, 'lib', 'tsserver.js'));
  assert.match(await missing(), /^Refused: no language server for TypeScript is installed/);
  installFakes(tools);
  write(own, { 'package.json': '{}' });
  assert.match(await missing(), /^Refused: no language server for TypeScript is installed/);

  for (const name of ['no-python', 'no-python.exe']) {
    write(tools, { [name]: '' });
    assert.match(await lead.call('code_diagnostics', { file: 'a.py' }), /^Refused: Python's language server is not started while/);
    rmSync(join(tools, name));
  }
  assert.equal(started().length, 0);
});

test('S6.5: pyright gets the interpreter the settings name, and only a full path', async () => {
  write(at.folder, { 'settings.json': JSON.stringify({ pythonInterpreter: process.execPath }) });
  await serve(readSettings(at.folder));
  write(repo, PY);
  const lead = await connect(at, { folder: repo });
  assert.equal(await lead.call('code_diagnostics', { file: 'lib/b.py' }), 'lib/b.py has no problems.');
  await until(() => log().some(line => 'interpreter' in line));
  assert.equal(log().find(line => 'interpreter' in line).interpreter, process.execPath);
  write(at.folder, { 'settings.json': '{"pythonInterpreter": "python"}' });
  assert.equal(readSettings(at.folder).pythonInterpreter, undefined);
});

test('claim 26: a seventh server stops the one idle longest', async () => {
  await serve();
  const projects = Array.from({ length: 7 }, (_, n) => `p${n}`);
  for (const name of projects) write(join(repo, name), { 'package.json': '{}', 'a.js': 'foo' });
  const lead = await connect(at, { folder: repo });
  const call = name => lead.call('code_diagnostics', { file: `${name}/a.js` });
  for (const name of projects.slice(0, 6)) await call(name);
  await call('p0');
  const pids = started().map(({ pid }) => pid);
  assert.ok(pids.length === 6 && pids.every(runs));
  await call('p6');
  await until(() => !runs(pids[1]));
  assert.deepEqual(pids.map(runs), [true, false, true, true, true, true]);
  assert.ok(runs(started()[6].pid));
  // Their idle limit is far off, so the service's end is what stops them.
  await open.at(-1).close();
  await until(() => !started().some(({ pid }) => runs(pid)));
});

test('claim 29: a language server stops after its idle limit, counted from its last call', async () => {
  await serve({ languageServerIdleMs: 2000 });
  write(repo, TS);
  const lead = await connect(at, { folder: repo });
  const call = () => lead.call('code_diagnostics', { file: 'a.ts' });
  await call();
  const [{ pid }] = started();
  for (let calls = 0; calls < 2; calls++) {
    await new Promise(done => setTimeout(done, 1200));
    assert.ok(runs(pid));
    await call();
  }
  await until(() => !runs(pid));
  assert.match(await call(), /^a\.ts has 1 problem/);
  assert.equal(started().length, 2);
});

test('a server that ends by itself is refused in fixed words, and the next call starts another', async () => {
  await serve();
  write(repo, { ...TS, 'crash.ts': 'CRASH secret' });
  const lead = await connect(at, { folder: repo });
  assert.equal(await lead.call('code_diagnostics', { file: 'crash.ts' }), 'Refused: the language server ended before it answered.');
  const kept = readFileSync(join(at.folder, 'service.log'), 'utf8');
  assert.match(kept, /"what":"language server typescript","error":"Error","code":3/);
  assert.ok(!kept.includes('secret'));
  assert.match(await lead.call('code_diagnostics', { file: 'a.ts' }), /^a\.ts has 1 problem/);
});
