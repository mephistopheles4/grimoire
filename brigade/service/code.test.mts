// The Brigade service's code tools (docs/spec/brigade-service/03-modules.md), driven
// through the service's pipe against language servers that are fakes. The claim
// numbers are spec 0017's, which Git keeps (docs/spec/README.md).

import { after, beforeEach, test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, type ChildProcess } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fakeGithub } from './fake-github.mts';
import { fakeInstall } from './fake-npm.mts';
import { installFakes, serversHere, type ServersHere } from './fake-language-server.mts';
import { MARK, openRegistry } from './fake-registry.mts';
import { DEFAULTS, readSettings, type Settings } from './names.ts';
import { startService } from './service.ts';
import { checkoutFiles, connect, endNoted, GIT_BY_FILES, request, standIn } from './stand-in.mts';
import { HANG_MS, isRunning, until as wait } from './wait.mts';
import { CODE_REFUSALS } from './words.ts';
import type { Service } from './service.ts';
import type { npmInstall } from './npm.ts';
import { PROCESSES } from './processes.ts';
import type { Place } from './names.ts';

const WINDOWS = process.platform === 'win32';
// Claude Code's shell sets this. The service can't count on it, so no test here may.
delete process.env.NoDefaultCurrentDirectoryInExePath;

const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbc-')));
const open: Service[] = [];
let at: Place, tools: string, repo: string, fakes: Pick<ServersHere, 'processes' | 'runs'>, count = 0;

beforeEach(async () => {
  // Some have servers that are programs, and those of all tests together need more memory than the container has.
  await Promise.all(open.splice(0).map(service => service.close()));
  const data = join(work, `data-${count++}`);
  at = { folder: data, address: WINDOWS ? `\\\\.\\pipe\\grimoire-brigade-code-${process.pid}-${count}` : join(data, 's') };
  tools = join(data, 'tools');
  installFakes(tools);
  repo = checkoutFiles(join(work, `repo-${count}`));
  fakes = serversHere();
});

after(async () => {
  await Promise.all(open.map(service => service.close()));
  rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

/** The servers of this test are programs, for what only those show. Call it before `serve`. */
const asPrograms = () => void (fakes = { processes: PROCESSES, runs: isRunning });

async function serve(settings: Partial<Settings> = {}, npm?: typeof npmInstall) {
  const harness = standIn() as ReturnType<typeof standIn> & { settings: Settings };
  // The service reads them at each use, so a test may change one.
  harness.settings = { ...DEFAULTS, ...settings };
  const service = await startService({ place: at, version: '0.0.1', settings: harness.settings, harnesses: new Map([['stand-in', harness]]), processes: fakes.processes, worktrees: GIT_BY_FILES, runs: fakeGithub({}).runs, npm });
  open.push(service!);
  return harness;
}

/** Writes files, by their paths in the folder. */
function write(folder: string, files: Record<string, string | Buffer>) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
}
const read = (path: string) => readFileSync(join(repo, path), 'utf8');
const log = () => (existsSync(join(tools, 'servers.log')) ? readFileSync(join(tools, 'servers.log'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : []);
/** The servers that were started, in order. */
const started = () => log().filter(line => line.root);
const runs = (pid: number) => fakes.runs(pid);
const waitFor = (holds: () => unknown) => wait(holds, 'condition holds');

const TS = { 'tsconfig.json': '{}', 'a.ts': 'export const foo = 1\nconst b = foo + BAD\n', 'lib/b.ts': "import { foo } from '../a'\n" };
const PY = { 'pyproject.toml': '', 'a.py': 'foo = 1\nb = foo + BAD\n', 'lib/b.py': 'from a import foo\n' };
const SITE = WINDOWS ? join('.venv', 'lib', 'site-packages') : '.venv/lib/python3.14/site-packages';
const VENV = { '.venv/pyvenv.cfg': '', [join(SITE, 'inst.py')]: '' };
const NOT_A_FILE = /^Refused: file: no file is there\.$/;

test('claim 26: diagnostics and references answer for a TypeScript and a Python file', async () => {
  // Over real pipes: each server's start, its answers and `keepsLocal`.
  asPrograms();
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
  assert.deepEqual(started().map(({ language, cwd, root, keepsLocal }) => [language, cwd, root, keepsLocal]), [['typescript', tools, repo, true], ['python', tools, repo, true]]);
});

test('a call finds the symbol as a whole word, the first on the line or the occurrence named', async () => {
  await serve();
  write(repo, { 'package.json': '{}', 'a.js': '\uFEFFfoobar(foo, foo)\r\nx\r\n' });
  const lead = await connect(at, { folder: repo });
  const ask = (fields?: { occurrence?: number; symbol?: string; line?: number | string; extra?: number }) => lead.call('code_references', { file: 'a.js', line: 1, symbol: 'foo', ...fields });
  await ask();
  await ask({ occurrence: 2 });
  assert.deepEqual(log().filter(line => line.position).map(line => line.position), [{ line: 0, character: 7 }, { line: 0, character: 12 }]);
  for (const fields of [{ occurrence: 3 }, { symbol: 'fo' }]) assert.match(await ask(fields), /^Refused: symbol: /);
  for (const line of [2, 9]) assert.match(await ask({ line }), /^Refused: symbol: matches several places in that file that may be different symbols[\s\S]*a\.js:1:8 foobar\(foo, foo\)[\s\S]*a\.js:1:13 foobar\(foo, foo\)/);
  for (const fields of [{ line: 0 }, { line: '1' }, { occurrence: 0 }, { symbol: '' }, { extra: 1 }]) assert.match(await ask(fields), /^Refused: input: /);
});

test('GRIM-584: read-only code tools find a symbol when line is omitted or wrong, and refuse ambiguous or missing ones', async () => {
  await serve();
  const aPath = join(repo, 'a.ts');
  const bPath = join(repo, 'b.ts');
  write(repo, {
    ...TS,
    'b.ts': 'export const foo = 2\n',
    'only.ts': 'export const solo = 1\n',
    'same.ts': ['import { foo } from "./a"', 'const x = 1', 'const y = 2', 'const z = foo', 'const w = 3', 'const u = foo'].join('\n'),
    'amb.ts': [`foo //from ${aPath}`, `foo //from ${bPath}`].join('\n'),
    'many.ts': Array.from({ length: 21 }, () => 'const v = foo').join('\n'),
  });
  const lead = await connect(at, { folder: repo });

  // Omitted line with unique match.
  assert.equal(
    await lead.call('code_references', { file: 'only.ts', symbol: 'solo' }),
    'Found solo on line 1.\nsolo has 1 reference in the project at the top of the worktree.\nonly.ts:1:14 export const solo = 1',
  );
  // Omitted line with multiple same-definition matches.
  assert.match(
    await lead.call('code_references', { file: 'a.ts', symbol: 'foo' }),
    /^Found foo on line 1\.\nfoo has \d+ references in the project at the top of the worktree\./,
  );
  // With wrong line closest to line 4, nearest match is line 4.
  assert.match(await lead.call('code_references', { file: 'same.ts', line: 5, symbol: 'foo' }), /^foo was not on line 5; used line 4\.\nfoo has /);
  // Ambiguous matches (different definitions) list them and do not guess.
  const amb = await lead.call('code_references', { file: 'amb.ts', symbol: 'foo' });
  assert.match(amb, /^Refused: symbol: matches several places in that file that may be different symbols/);
  assert.match(amb, /amb\.ts:1:1 foo/);
  assert.match(amb, /amb\.ts:2:1 foo/);
  // More than 20 matches cannot be resolved safely and are listed.
  const many = await lead.call('code_references', { file: 'many.ts', line: 99, symbol: 'foo' });
  assert.match(many, /^Refused: symbol: matches several places in that file that may be different symbols/);
  assert.match(many, /many\.ts:1:11 /);
  // Symbol absent from file is refused.
  const missing = await lead.call('code_references', { file: 'a.ts', symbol: 'nowhere' });
  assert.match(missing, /^Refused: symbol: not in that file as a whole word\.$/);
  // Omitted line with occurrence is refused.
  assert.match(await lead.call('code_references', { file: 'a.ts', symbol: 'foo', occurrence: 2 }), /^Refused: input: /);
  // Write tool code_rename stays strict: requires line and refuses wrong line.
  assert.match(await lead.call('code_rename', { file: 'a.ts', symbol: 'foo', new_name: 'bar' }), /^Refused: input: /);
  assert.match(await lead.call('code_rename', { file: 'a.ts', line: 9, symbol: 'foo', new_name: 'bar' }), /^Refused: symbol: not on that line/);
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

test("claim 21: a code tool takes a file of any checkout from a member and from a lead, and none outside one", async () => {
  const harness = await serve();
  const outside = join(work, 'outside');
  write(outside, { 'package.json': '{}', 'x.js': 'foo' });
  write(repo, TS);
  symlinkSync(outside, join(repo, 'link'), 'junction');
  const lead = await connect(at, { folder: repo });
  await lead.call('start', request({ folder: repo, name: 'worker' }));
  const { id, worktree } = harness.members.get('worker')!;
  write(worktree, { ...TS, 'other/.git': 'gitdir: elsewhere', 'other/tsconfig.json': '{}', 'other/c.ts': 'foo' });
  symlinkSync(outside, join(worktree, 'link'), 'junction');
  const member = await connect(at, { folder: worktree });

  const calls = { code_diagnostics: {}, code_references: { line: 1, symbol: 'foo' }, code_rename: { line: 1, symbol: 'foo', new_name: 'bar' } };
  for (const [tool, fields] of Object.entries(calls)) {
    for (const file of [join(outside, 'x.js'), '../outside/x.js', 'link/x.js']) assert.equal(await lead.call(tool, { file, ...fields }), `Refused: ${CODE_REFUSALS.noCheckout}.`, `${tool} ${file}`);
    for (const file of ['missing.ts', 'lib', '']) assert.match(await lead.call(tool, { file, ...fields }), NOT_A_FILE, `${tool} ${file}`);
    for (const file of [join(outside, 'x.js'), 'link/x.js']) assert.equal(await member.call(tool, { file, ...fields }), `Refused: ${CODE_REFUSALS.noCheckout}.`, `${tool} ${file}`);
    for (const file of ['missing.ts', 'lib']) assert.match(await member.call(tool, { file, ...fields }), NOT_A_FILE, `${tool} ${file}`);
  }
  assert.equal(started().length, 0);
  assert.match(await member.call('code_diagnostics', { file: 'a.ts' }), /^a\.ts has 1 problem/);
  assert.equal(started()[0].root, worktree);
  assert.match(await member.call('code_rename', { file: join(worktree, 'a.ts'), line: 1, symbol: 'foo', new_name: 'bar' }), /^Renamed foo to bar: 3 edits in 2 files/);
  const inner = join(worktree, 'other');
  assert.ok((await member.call('code_diagnostics', { file: 'other/c.ts' })).startsWith(`Paths are from the top of the worktree ${inner}.\n`));
  assert.equal(await member.call('code_rename', { file: 'other/c.ts', ...calls.code_rename }), `Refused: ${CODE_REFUSALS.noList}. The checkout's top is ${inner}.`);
  // As the plugin's own shim in an Antigravity member's session connects, and one with an id that is no member's.
  assert.match(await (await connect(at, { folder: outside, member: id })).call('code_diagnostics', { file: 'a.ts' }), /^a\.ts has 1 problem/);
  assert.match(await (await connect(at, { folder: repo, member: '0'.repeat(32) })).call('code_diagnostics', { file: 'a.ts' }), /^Refused: this connection gave the id/);

  await lead.call('stop', { member: 'worker' });
  assert.match(await member.call('code_diagnostics', { file: 'a.ts' }), /^Refused: you are a member that has ended/);
  assert.equal(await (await connect(at, { folder: outside })).call('code_diagnostics', { file: 'x.js' }), `Refused: ${CODE_REFUSALS.fullPath}.`);
});

// Holds brigade-service C45.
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
  for (const tool of ['code_diagnostics', 'code_references', 'code_rename', 'install_language_server']) assert.equal(await off.call(tool, { file: 'a.ts', line: 1, symbol: 'foo', new_name: 'bar' }), 'Refused: the code tools are off in the settings.');
  assert.equal(started().length, 0);
});

// A program that leaves a file when it runs, under the name it is given.
function plant(folder: string, name: string) {
  const ran = join(folder, 'ran');
  write(folder, { 'run.cjs': `require('node:fs').writeFileSync(${JSON.stringify(ran)}, '')` });
  if (WINDOWS) return copyFileSync(process.execPath, join(folder, `${name}.exe`));
  write(folder, { [name]: `#!/bin/sh\n: > '${ran}'\n` });
  chmodSync(join(folder, name), 0o755);
}

// Holds brigade-service C43.
test("claim 24: no code and no interpreter of the worktree's runs", async () => {
  asPrograms();
  const path = process.env.PATH;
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
    write(repo, VENV);
    for (const folder of ['Scripts', 'bin']) plant(join(repo, '.venv', folder), 'python');
    const lead = await connect(at, { folder: repo });

    assert.match(await lead.call('code_diagnostics', { file: 'a.ts' }), /^a\.ts has 1 problem/);
    const own = join(tools, 'node_modules', 'typescript', 'lib', 'tsserver.js');
    assert.deepEqual([started()[0].given.tsserver.path, started()[0].given.disableAutomaticTypingAcquisition], [own, true]);

    assert.match(await lead.call('code_diagnostics', { file: 'a.py' }), /^a\.py has 1 problem/);
    await waitFor(() => log().some(line => 'interpreter' in line));
    for (const folder of ['.', '.venv/Scripts', '.venv/bin']) assert.ok(!existsSync(join(repo, folder, 'ran')), 'a planted program ran');
    // The interpreter pyright is given leads nowhere, and lies in the tools folder.
    const [{ interpreter }] = log().filter(line => 'interpreter' in line);
    assert.equal(dirname(interpreter), tools);
    assert.ok(!existsSync(interpreter));
  } finally {
    process.env.PATH = path;
  }
});

test("claim 24: a server whose own TypeScript is missing is not started", async () => {
  await serve();
  write(repo, { ...TS, 'node_modules/typescript/package.json': '{"version": "6.0.3"}', 'node_modules/typescript/lib/tsserver.js': '' });
  const lead = await connect(at, { folder: repo });
  const own = join(tools, 'node_modules', 'typescript');
  const missing = () => lead.call('code_diagnostics', { file: 'a.ts' });
  rmSync(join(own, 'lib', 'tsserver.js'));
  assert.match(await missing(), /^Refused: no language server for TypeScript is installed/);
  installFakes(tools);
  write(own, { 'package.json': '{}' });
  assert.match(await missing(), /^Refused: no language server for TypeScript is installed/);

  assert.equal(started().length, 0);
});

test('S6.5: pyright gets the interpreter the settings name, and only a full path', async () => {
  asPrograms();
  write(at.folder, { 'settings.json': JSON.stringify({ pythonInterpreter: process.execPath }) });
  await serve(readSettings(at.folder));
  write(repo, PY);
  const lead = await connect(at, { folder: repo });
  assert.equal(await lead.call('code_diagnostics', { file: 'lib/b.py' }), 'lib/b.py has no problems.');
  await waitFor(() => log().some(line => 'interpreter' in line));
  assert.equal(log().find(line => 'interpreter' in line).interpreter, process.execPath);
  write(at.folder, { 'settings.json': '{"pythonInterpreter": "python"}' });
  assert.equal(readSettings(at.folder).pythonInterpreter, undefined);
});

/** The packages each Python server was told of, in order. */
const packages = () => log().filter(line => 'packages' in line).map(line => line.packages);
const FROM = (name: string) => `\nNo Python interpreter is set in the settings. Installed packages were looked for in the project's ${name}, or in the environment its pyright settings name.`;
const UNKNOWN = '\nNo Python interpreter is set in the settings, so packages outside the project may be unknown.';
const ends = (answer: string, line: string) => assert.ok(answer.endsWith(line), answer);

test("claim 47: pyright is told of the packages in the project's own virtual environment", async () => {
  asPrograms();
  await serve();
  const other = SITE.replace('.venv', 'venv');
  write(repo, { ...PY, ...VENV, 'other/pyproject.toml': '', 'other/a.py': '', 'other/venv/pyvenv.cfg': '', [join('other', other, 'x.py')]: '' });
  // Where both are, .venv counts.
  write(repo, { 'venv/pyvenv.cfg': '', [join(other, 'x.py')]: '' });
  // A .pth file can name a folder outside the worktree, where an editable install of another checkout lies, and a link to one.
  const [away, link] = [join(work, `away-${count}`), join(repo, 'link')];
  mkdirSync(away);
  symlinkSync(away, link, 'junction');
  write(repo, { [join(SITE, 'e.pth')]: ['# a comment', `import os; ${'x'.repeat(5000)}`, '', join(repo, 'lib'), away, link, join(repo, 'gone')].join('\n') });
  const files = () => readdirSync(repo, { recursive: true }).sort();
  const before = files();
  const lead = await connect(at, { folder: repo });
  ends(await lead.call('code_diagnostics', { file: 'a.py' }), FROM('.venv'));
  ends(await lead.call('code_diagnostics', { file: 'other/a.py' }), FROM('venv'));
  await waitFor(() => packages().length === 2);
  assert.deepEqual(packages(), [
    { path: [join(repo, SITE), join(repo, 'lib'), away, link], prefix: join(repo, '.venv') },
    { path: [join(repo, 'other', other)], prefix: join(repo, 'other', 'venv') },
  ]);
  assert.deepEqual(files(), before);
});

test('claim 47: an environment made, or a package installed, after the server started is known to the next call', async () => {
  await serve();
  write(repo, PY);
  const lead = await connect(at, { folder: repo });
  const call = () => lead.call('code_diagnostics', { file: 'a.py' });
  ends(await call(), UNKNOWN);
  write(repo, VENV);
  ends(await call(), FROM('.venv'));
  await call();
  assert.equal(started().length, 2);
  write(repo, { [join(SITE, 'more.py')]: '' });
  // The folder's time has changed, however coarse the disk's clock is.
  utimesSync(join(repo, SITE), new Date(), new Date(Date.now() + 5000));
  await call();
  const pids = started().map(({ pid }) => pid);
  assert.equal(pids.length, 3);
  // The ones that know less do not stay.
  await waitFor(() => !runs(pids[0]) && !runs(pids[1]));
  assert.ok(runs(pids[2]));
});

test('claim 47: an environment is taken through a link, and none from a folder with no pyvenv.cfg, nor beside an interpreter the settings name', async () => {
  asPrograms();
  const away = join(work, `away-${count}`);
  write(away, VENV);
  write(repo, PY);
  await serve();
  const lead = await connect(at, { folder: repo });
  const call = () => lead.call('code_diagnostics', { file: 'a.py' });

  symlinkSync(join(away, '.venv'), join(repo, '.venv'), 'junction');
  ends(await call(), FROM('.venv'));
  // The server may ask after its first answer. It has to ask before the link goes, and before the next server takes its place.
  await waitFor(() => packages().length === 1);
  rmSync(join(repo, '.venv'));
  write(repo, VENV);
  rmSync(join(repo, '.venv/pyvenv.cfg'));
  ends(await call(), UNKNOWN);
  await waitFor(() => packages().length === 2);
  assert.deepEqual(packages(), [{ path: [join(repo, SITE)], prefix: join(repo, '.venv') }, null]);

  write(repo, VENV);
  at = { folder: `${at.folder}-set`, address: WINDOWS ? `${at.address}-set` : join(`${at.folder}-set`, 's') };
  tools = join(at.folder, 'tools');
  installFakes(tools);
  await serve({ pythonInterpreter: process.execPath });
  const set = await connect(at, { folder: repo });
  assert.equal(await set.call('code_diagnostics', { file: 'lib/b.py' }), 'lib/b.py has no problems.');
  await waitFor(() => packages().length === 1);
  assert.deepEqual(packages(), [null]);
});

test('claim 26: a seventh server stops the one idle longest', async () => {
  await serve();
  const projects = Array.from({ length: 7 }, (_, n) => `p${n}`);
  for (const name of projects) write(join(repo, name), { 'package.json': '{}', 'a.js': 'foo' });
  const lead = await connect(at, { folder: repo });
  const call = (name: string) => lead.call('code_diagnostics', { file: `${name}/a.js` });
  for (const name of projects.slice(0, 6)) await call(name);
  await call('p0');
  const pids = started().map(({ pid }) => pid);
  assert.ok(pids.length === 6 && pids.every(runs));
  await call('p6');
  await waitFor(() => !runs(pids[1]));
  assert.deepEqual(pids.map(runs), [true, false, true, true, true, true]);
  assert.ok(runs(started()[6].pid));
  // Their idle limit is far off, so the service's end is what stops them.
  await open.at(-1)!.close();
  await waitFor(() => !started().some(({ pid }) => runs(pid)));
});

// Holds brigade-service C45.
test('claim 29: a language server stops after its idle limit, counted from its last call', async t => {
  // Before the service starts: a mocked clearTimeout leaves a real timer set, and the idle one would keep this program for ten minutes.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await serve();
  const idle = DEFAULTS.languageServerIdleMs;
  write(repo, TS);
  const lead = await connect(at, { folder: repo });
  const call = () => lead.call('code_diagnostics', { file: 'a.ts' });
  await call();
  const [{ pid }] = started();
  for (let calls = 0; calls < 2; calls++) {
    t.mock.timers.tick(idle - 1);
    await call();
    // The same one answered: the call before started its time again.
    assert.equal(started().length, 1);
  }
  assert.ok(runs(pid));
  t.mock.timers.tick(idle);
  await waitFor(() => !runs(pid));
  assert.match(await call(), /^a\.ts has 1 problem/);
  assert.equal(started().length, 2);
});

/** The programs that the servers started and that hang. None outlives the test. */
function hung(t: TestContext) {
  const lines = log().filter(line => line.hung);
  t.after(() => endNoted(lines.map(({ hung: pid, at }) => ({ pid, at }))));
  return lines.map(line => line.hung);
}

test('a program that a language server started ends with it, even one that hangs', async t => {
  asPrograms();
  await serve();
  write(repo, { 'tsconfig.json': '{}', 'a.ts': 'HANG' });
  const lead = await connect(at, { folder: repo });
  await lead.call('code_diagnostics', { file: 'a.ts' });
  const pids = hung(t);
  assert.ok(pids.length > 0 && pids.every(runs));
  await open.at(-1)!.close();
  await waitFor(() => !pids.some(runs));
});

test('a server that ends by itself is refused in fixed words, the service log has what it wrote last, and the next call starts another', async t => {
  asPrograms();
  await serve();
  write(repo, { ...TS, 'crash.ts': 'HANG\nCRASH why' });
  const lead = await connect(at, { folder: repo });
  assert.equal(await lead.call('code_diagnostics', { file: 'crash.ts' }), 'Refused: the language server ended before it answered.');
  const pids = hung(t);
  assert.ok(pids.length > 0);
  await waitFor(() => !pids.some(runs));
  const kept = readFileSync(join(at.folder, 'service.log'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
  const ended = kept.filter(({ what }) => what === 'language server typescript');
  assert.equal(ended.length, 1, 'its end is told once');
  assert.deepEqual([ended[0].code, ended[0].output], [3, 'CRASH why']);
  assert.match(await lead.call('code_diagnostics', { file: 'a.ts' }), /^a\.ts has 1 problem/);
});

test('a server that writes a message with no length is ended, the service log says why, and the next call starts another', async () => {
  await serve();
  write(repo, { ...TS, 'garbled.ts': 'GARBLE BAD' });
  const lead = await connect(at, { folder: repo });
  assert.equal(await lead.call('code_diagnostics', { file: 'garbled.ts' }), 'Refused: the language server ended before it answered.');
  const kept = readFileSync(join(at.folder, 'service.log'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
  const ended = kept.filter(({ what }) => what === 'language server typescript');
  assert.equal(ended.length, 1);
  assert.match(ended[0].message, /Content-Length/);
  assert.match(await lead.call('code_diagnostics', { file: 'a.ts' }), /^a\.ts has 1 problem/);
  assert.equal(started().length, 2);
});

test('a request of the server other than for its settings is answered with nothing, and no error', async () => {
  await serve();
  write(repo, { ...TS, 'asks.ts': 'ASKS' });
  const lead = await connect(at, { folder: repo });
  await lead.call('code_diagnostics', { file: 'asks.ts' });
  await waitFor(() => log().some(line => 'applyEdit' in line));
  assert.deepEqual(log().find(line => 'applyEdit' in line), { language: 'typescript', pid: started()[0].pid, applyEdit: null, error: null });
});

test('claim 21: a rename changes every reference inside the project', async () => {
  await serve();
  write(repo, { ...TS, 'crlf.ts': '\uFEFFfoo\r\nfoobar foo foo\r\n', ...PY });
  const lead = await connect(at, { folder: repo });
  assert.equal(
    await lead.call('code_rename', { file: 'a.ts', line: 1, symbol: 'foo', new_name: 'renamed' }),
    'Renamed foo to renamed: 6 edits in 3 files, in the project at the top of the worktree.\na.ts: 2\ncrlf.ts: 3\nlib/b.ts: 1',
  );
  assert.equal(read('a.ts'), 'export const renamed = 1\nconst b = renamed + BAD\n');
  assert.equal(read('lib/b.ts'), "import { renamed } from '../a'\n");
  assert.equal(read('crlf.ts'), '\uFEFFrenamed\r\nfoobar renamed renamed\r\n');
  // From a file that imports it, and from its own.
  assert.match(await lead.call('code_rename', { file: 'lib/b.ts', line: 1, symbol: 'renamed', new_name: 'again' }), /6 edits in 3 files/);
  assert.equal(read('a.ts'), 'export const again = 1\nconst b = again + BAD\n');
  assert.match(await lead.call('code_rename', { file: 'a.py', line: 1, symbol: 'foo', new_name: 'bar' }), /^Renamed foo to bar: 3 edits in 2 files/);
  assert.equal(read('lib/b.py'), 'from a import bar\n');
});

test('claim 21: after a file was moved by hand, a rename still changes the importers of another settings file (GRIM-179)', async () => {
  await serve();
  write(repo, { 'tsconfig.json': '{}', 'lib/b.ts': 'export const foo = 1\n', 'a.ts': "import { foo } from './lib/b'\n", 'scripts/tsconfig.json': '{}', 'scripts/use.ts': "import { foo } from '../lib/b'\n" });
  const lead = await connect(at, { folder: repo });
  assert.match(await lead.call('code_references', { file: 'lib/b.ts', line: 1, symbol: 'foo' }), /^foo has 3 references/);
  const before = started().length;
  // Another program moves the file while the server runs.
  rmSync(join(repo, 'lib', 'b.ts'));
  write(repo, { 'lib/c.ts': 'export const foo = 1\n', 'a.ts': "import { foo } from './lib/c'\n", 'scripts/use.ts': "import { foo } from '../lib/c'\n" });
  assert.equal(await lead.call('code_rename', { file: 'lib/c.ts', line: 1, symbol: 'foo', new_name: 'bar' }), 'Renamed foo to bar: 3 edits in 3 files, in the project at the top of the worktree.\na.ts: 1\nlib/c.ts: 1\nscripts/use.ts: 1');
  assert.equal(read('scripts/use.ts'), "import { bar } from '../lib/c'\n");
  assert.equal(started().length, before + 1);
});

// Holds brigade-service C42.
test('claim 21: a rename that cannot reach the symbol in another project changes nothing, and one that can says where it did not look', async () => {
  await serve();
  const from = `//from ${join(repo, 'a', 'i.ts')}\n`;
  // A member of the other project, an import of it, and an import of another name for it.
  const unreached = { 'b/i.ts': `x.foo ${from}`, 'b/k.ts': `import { foo } from '../a/i' ${from}`, 'b/l.ts': `import { other } from '../a/i' ${from}` };
  write(repo, { 'a/package.json': '{}', 'a/i.ts': 'export const foo = 1\n', 'b/package.json': '{}', ...unreached, 'b/j.ts': `mine ${from}` });
  const lead = await connect(at, { folder: repo });
  for (const [file, text] of Object.entries(unreached)) {
    const symbol = file === 'b/l.ts' ? 'other' : 'foo';
    assert.match(await lead.call('code_rename', { file, line: 1, symbol, new_name: 'bar' }), /^Refused: nothing was changed: a rename from here would not reach the symbol itself/, file);
    assert.equal(read(file), text);
  }
  // An import's own name for it is this project's.
  assert.match(await lead.call('code_rename', { file: 'b/j.ts', line: 1, symbol: 'mine', new_name: 'yours' }), /^Renamed mine to yours: 1 edit in 1 file/);
  assert.match(await lead.call('code_rename', { file: 'a/i.ts', line: 1, symbol: 'foo', new_name: 'bar' }), /^Renamed foo to bar: 1 edit in 1 file, in the project a\.[^]*\nFiles of the worktree outside that project were not searched\.$/);
  // A method of this project that overrides one of the other.
  write(repo, { 'a/m.ts': 'go\n', 'b/m.ts': `go //also ${join(repo, 'a', 'm.ts')}\n` });
  assert.match(await lead.call('code_rename', { file: 'b/m.ts', line: 1, symbol: 'go', new_name: 'run' }), /^Refused: nothing was changed: a rename from here would not reach the symbol itself/);
  assert.deepEqual([read('a/m.ts'), read('b/m.ts').slice(0, 3)], ['go\n', 'go ']);
  // In Python, pyright does not reach a base class outside the project, so a rename says what it can't know.
  write(repo, { 'py/pyproject.toml': '', 'py/m.py': 'def meth(self):\n  return self.meth()\n' });
  const pyAnswer = await lead.call('code_rename', { file: 'py/m.py', line: 1, symbol: 'meth', new_name: 'ours' });
  assert.match(pyAnswer, /^Renamed meth to ours: 2 edits in 1 file, in the project py\./);
  assert.match(pyAnswer, /\nIn Python, a method that overrides one outside the project is renamed here alone, leaving its base class unchanged\./);
  const tsAnswer = await lead.call('code_rename', { file: 'a/i.ts', line: 1, symbol: 'bar', new_name: 'baz' });
  assert.doesNotMatch(tsAnswer, /In Python, a method that overrides/);
});

test('claim 21: a rename changes nothing when one edit is outside the worktree, or its file is a link', async () => {
  await serve();
  const outside = join(work, 'outside-rename');
  // No source file, so that its edit is in its own case alone.
  write(outside, { 'x.ts': 'foo', 'hard.txt': 'foo' });
  write(repo, { 'real/y.ts': 'foo', 'other/.git': 'gitdir: elsewhere', 'other/z.ts': 'foo' });
  symlinkSync(outside, join(repo, 'out'), 'junction');
  symlinkSync(join(repo, 'real'), join(repo, 'in'), 'junction');
  linkSync(join(outside, 'hard.txt'), join(repo, 'hard.txt'));
  const lead = await connect(at, { folder: repo });
  const files = ['out/x.ts', 'in/y.ts', 'hard.txt', 'other/z.ts', 'missing.ts'].map(path => join(repo, path));
  for (const target of [join(outside, 'x.ts'), ...files]) {
    const text = `foo\nfoo //also ${target}\n`;
    write(repo, { 'tsconfig.json': '{}', 'a.ts': text });
    assert.match(await lead.call('code_rename', { file: 'a.ts', line: 1, symbol: 'foo', new_name: 'bar' }), /^Refused: an edit is in a file outside the worktree, or in a link/, target);
    assert.equal(read('a.ts'), text);
  }
  for (const path of [join(outside, 'x.ts'), join(outside, 'hard.txt'), join(repo, 'real', 'y.ts'), join(repo, 'other', 'z.ts')]) assert.equal(readFileSync(path, 'utf8'), 'foo');
});

test('a rename the server refuses, an edit that fits no text and a bad name change nothing', async () => {
  await serve();
  write(repo, { 'tsconfig.json': '{}', 'b.ts': 'else\n', 'a.ts': `foo fixed //also ${join(repo, 'b.ts')}\n` });
  const before = read('a.ts');
  const lead = await connect(at, { folder: repo });
  const rename = (fields?: { symbol?: string; new_name?: string | number }) => lead.call('code_rename', { file: 'a.ts', line: 1, symbol: 'foo', new_name: 'bar', ...fields });
  assert.equal(await rename({ symbol: 'fixed' }), 'Refused: the language server cannot do this here.');
  assert.match(await rename(), /^Refused: an edit does not fit the text of its file/);
  for (const name of ['', 'a b', '1a', 'a;b', '#a', 1]) assert.match(await rename({ new_name: name }), /^Refused: (?:new_name|input): /);
  assert.equal(read('a.ts'), before);
  assert.equal(read('b.ts'), 'else\n');
});

// For the installs that run the real npm: it asks a registry of the test's own, and these
// settings keep it off the machine's npm settings and cache.
async function openNpm(t: TestContext) {
  const registry = await openRegistry(work);
  const own = { registry: registry.url, cache: join(at.folder, 'npm-cache'), userconfig: join(work, 'no-npmrc'), globalconfig: join(work, 'no-global-npmrc'), noproxy: '127.0.0.1' };
  // A session that npm started can have such settings in its environment. An install must not follow them.
  const theirs = { global: 'true', location: 'global', prefix: join(work, 'elsewhere'), ignore_scripts: 'false', save: 'false', save_dev: 'true', omit: 'dev', dry_run: 'true', package_lock_only: 'true', usage: 'true', color: 'always' };
  const before = { ...process.env };
  for (const [key, value] of Object.entries({ ...own, ...theirs })) process.env[`npm_config_${key}`] = value;
  t.after(async () => {
    for (const key of Object.keys({ ...own, ...theirs })) delete process.env[`npm_config_${key}`];
    Object.assign(process.env, before);
    await registry.close();
  });
  rmSync(tools, { recursive: true });
  return registry;
}
/** Whether npm ran: it makes its cache before all else. */
const npmRan = () => existsSync(join(at.folder, 'npm-cache'));
const version = (name: string) => JSON.parse(readFileSync(join(tools, 'node_modules', name, 'package.json'), 'utf8')).version;

// Holds brigade-service C44.
test('claim 23: with no server installed, a code tool names the missing language and starts no download', async t => {
  const registry = await openNpm(t);
  await serve();
  write(repo, { 'package.json': '{}', 'a.js': 'foo', ...PY });
  const lead = await connect(at, { folder: repo });
  for (const [file, language] of [['a.js', 'TypeScript'], ['a.py', 'Python']]) {
    const symbol = { file, line: 1, symbol: 'foo' };
    for (const [tool, args] of [['code_diagnostics', { file }], ['code_references', symbol], ['code_rename', { ...symbol, new_name: 'bar' }]] satisfies [string, { file: string; } | { file: string; line: number; symbol: string; } | { new_name: string; file: string; line: number; symbol: string; }][]) {
      assert.match(await lead.call(tool, args), new RegExp(`^Refused: no language server for ${language} is installed`));
    }
  }
  assert.deepEqual([registry.asked, npmRan(), existsSync(tools)], [[], false, false]);
});

// Holds brigade-service C44.
test('claim 25: install_language_server takes a listed language and nothing else', async t => {
  const registry = await openNpm(t);
  const harness = await serve();
  const lead = await connect(at, { folder: repo });
  for (const args of [{}, { language: 'ruby' }, { language: 'pyright' }, { language: 'toString' }, { language: ['python'] }, { language: 'python', version: '1' }]) {
    assert.match(await lead.call('install_language_server', args), /^Refused: language: typescript or python/, JSON.stringify(args));
  }
  const stranger = await connect(at, { folder: repo, member: '0'.repeat(32) });
  assert.match(await stranger.call('install_language_server', { language: 'python' }), /^Refused: this connection gave the id of a member/);
  await lead.call('start', request({ folder: repo, name: 'worker' }));
  const ended = await connect(at, { folder: harness.members.get('worker')!.worktree });
  await lead.call('stop', { member: 'worker' });
  assert.match(await ended.call('install_language_server', { language: 'python' }), /^Refused: you are a member that has ended/);
  assert.deepEqual([registry.asked, npmRan(), existsSync(tools)], [[], false, false]);
});

test('claim 25: an install runs npm in the tools folder, and a repeat call takes the latest version', async t => {
  const registry = await openNpm(t);
  registry.publish('typescript-language-server', '6.1.0');
  registry.publish('typescript', '6.0.2');
  registry.publish('typescript', '7.0.2');
  registry.publish('@types/node', '26.6.11');
  registry.publish('pyright', '1.1.414');
  await serve();
  write(repo, { ...TS, ...PY });
  // By itself npm installs to the nearest folder above that has one of these, such as the home folder.
  write(at.folder, { 'package.json': '{}' });
  // A lead whose folder is in no worktree may install too.
  const lead = await connect(at, { folder: work });
  const coder = await connect(at, { folder: repo });
  const install = (language: string) => lead.call('install_language_server', { language });

  assert.equal(await install('typescript'), 'Installed for TypeScript and JavaScript: typescript-language-server 6.1.0, typescript 6.0.2, @types/node 26.6.11.');
  assert.equal(await install('python'), 'Installed for Python: pyright 1.1.414.');
  assert.match(await coder.call('code_diagnostics', { file: 'a.ts' }), /^a\.ts has 1 problem/);
  assert.match(await coder.call('code_diagnostics', { file: 'a.py' }), /^a\.py has 1 problem/);

  registry.publish('typescript-language-server', '7.0.0');
  registry.publish('typescript', '6.0.3');
  registry.publish('typescript', '7.0.3');
  registry.publish('@types/node', '27.0.0');
  registry.publish('pyright', '1.1.415');
  const [typescript, python] = started().map(({ pid }) => pid);
  assert.equal(await install('typescript'), 'Installed for TypeScript and JavaScript: typescript-language-server 7.0.0, typescript 6.0.3, @types/node 27.0.0.');
  assert.equal(version('pyright'), '1.1.414');
  // The server of the old version is gone, and the next call starts the new one.
  await waitFor(() => !runs(typescript));
  assert.ok(runs(python));
  assert.match(await coder.call('code_diagnostics', { file: 'a.ts' }), /^a\.ts has 1 problem/);
  assert.equal(started().length, 3);

  // No audit request went out.
  assert.deepEqual(registry.asked.filter(path => !/^\/(?:typescript|typescript-language-server|@types(?:%2f|\/)node|pyright)(?:$|\/-\/)/i.test(path!)), []);
  // npm writes this only for an install that is not global.
  assert.ok(existsSync(join(tools, 'package-lock.json')));
  assert.deepEqual([join(tools, MARK), join(work, 'elsewhere'), join(at.folder, 'node_modules')].filter(path => existsSync(path)), []);
});

// Holds brigade-service C44.
test('S3.9: an install that fails says so in fixed words, the service log has the words of npm, and what was installed goes on working', async t => {
  await openNpm(t);
  installFakes(tools);
  await serve();
  write(repo, PY);
  const lead = await connect(at, { folder: repo });
  assert.equal(await lead.call('install_language_server', { language: 'python' }), 'Refused: npm could not install it, and a language server that worked before still does.');
  const kept = readFileSync(join(at.folder, 'service.log'), 'utf8');
  assert.match(kept, /"what":"npm python","error":"Error","message":".*npm error code E404/);
  assert.match(await lead.call('code_diagnostics', { file: 'a.py' }), /^a\.py has 1 problem/);
});

/** Ends the npm that the service runs, from outside. The service is in this process, so npm is a child of it. */
function endNpm() {
  const npm = (process as unknown as { _getActiveHandles(): (ChildProcess & { spawnargs?: string[] })[] })._getActiveHandles().find(handle => handle.spawnargs?.some((arg: string) => arg.endsWith('npm-cli.js')));
  // By another program, as this process would know of a signal it sent itself.
  execFileSync(process.execPath, ['-e', `process.kill(${npm!.pid}, 'SIGKILL')`], { timeout: HANG_MS });
}

test('while npm works, its language waits and no second install starts; one that is stopped leaves no half of a package', async () => {
  rmSync(tools, { recursive: true });
  const npm = fakeInstall(work);
  npm.publish('typescript-language-server', '6.1.0');
  npm.publish('typescript', '6.0.3');
  npm.publish('@types/node', '26.6.11');
  npm.publish('pyright', '1.1.414');
  await serve({}, npm.install);
  write(repo, { ...TS, ...PY });
  const lead = await connect(at, { folder: repo });
  const install = (language: string) => lead.call('install_language_server', { language });
  for (const language of ['typescript', 'python']) assert.match(await install(language), /^Installed/);
  // A server that runs does not go on answering during the install.
  assert.match(await lead.call('code_diagnostics', { file: 'a.py' }), /^a\.py has 1 problem/);

  npm.publish('pyright', '1.1.415');
  let release: (() => void) | undefined;
  npm.held = new Promise<void>(done => (release = done));
  const stopped = install('python');
  await waitFor(() => npm.asked.includes('pyright@1.1.415'));
  // The mark is there before npm is done, for a service that dies now.
  assert.ok(existsSync(join(tools, 'unfinished-python')));
  assert.match(await lead.call('code_diagnostics', { file: 'a.py' }), /^Refused: a language server is being installed/);
  assert.match(await install('typescript'), /^Refused: a language server is being installed/);
  assert.match(await lead.call('code_diagnostics', { file: 'a.ts' }), /^a\.ts has 1 problem/);
  // As if npm had written the package's entry file and not yet the rest.
  installFakes(tools);
  npm.end();
  assert.match(await stopped, /^Refused: npm was stopped before it was done/);
  assert.match(await lead.call('code_diagnostics', { file: 'a.py' }), /^Refused: no language server for Python is installed/);
  release!();
  assert.equal(await install('python'), 'Installed for Python: pyright 1.1.415.');
  assert.match(await lead.call('code_diagnostics', { file: 'a.py' }), /^a\.py has 1 problem/);
});

test('npm that is ended from outside was cut short, whatever it had written, and the next npm mends what it left', async t => {
  const registry = await openNpm(t);
  registry.publish('pyright', '1.1.414');
  // Node warns of a file that is not there, so npm's error output is not empty.
  const before = process.env.NODE_EXTRA_CA_CERTS;
  process.env.NODE_EXTRA_CA_CERTS = join(work, 'no-certificates');
  t.after(() => (before === undefined ? delete process.env.NODE_EXTRA_CA_CERTS : (process.env.NODE_EXTRA_CA_CERTS = before)));
  const { settings } = await serve({ installMs: HANG_MS });
  const lead = await connect(at, { folder: repo });
  const install = () => lead.call('install_language_server', { language: 'python' });
  assert.equal(await install(), 'Installed for Python: pyright 1.1.414.');
  // This one is cut short while it replaces a package.
  registry.publish('pyright', '1.1.415');
  let release: (() => void) | undefined;
  registry.held = new Promise<void>(done => (release = done));
  const stopped = install();
  await waitFor(() => registry.asked.some(path => path!.endsWith('/1.1.415.tgz')));
  endNpm();
  assert.match(await stopped, /^Refused: npm was stopped before it was done/);
  assert.ok(existsSync(join(tools, 'unfinished-python')));
  // The registry still holds its answer, so this one is ended by its own time.
  settings.installMs = 1;
  assert.match(await install(), /^Refused: npm was stopped before it was done/);
  settings.installMs = HANG_MS;
  release!();
  assert.equal(await install(), 'Installed for Python: pyright 1.1.415.');
  // npm alone takes a package with a file missing for whole.
  const lost = join(tools, 'node_modules', 'pyright', 'mark.js');
  rmSync(lost);
  write(tools, { 'unfinished-python': '' });
  assert.equal(await install(), 'Installed for Python: pyright 1.1.415.');
  assert.ok(existsSync(lost));
});

test('an install ends with the service', async t => {
  const registry = await openNpm(t);
  registry.publish('pyright', '1.1.414');
  registry.held = new Promise(() => {});
  await serve();
  const lead = await connect(at, { folder: repo });
  void lead.call('install_language_server', { language: 'python' });
  await waitFor(() => registry.asked.some(path => path!.endsWith('.tgz')));
  assert.equal(registry.dropped, 0);
  await open.at(-1)!.close();
  await waitFor(() => registry.dropped > 0);
  assert.ok(existsSync(join(tools, 'unfinished-python')));
});

test('what an install that died with the service left is not run, and the next install mends it', async () => {
  rmSync(tools, { recursive: true });
  const npm = fakeInstall(work);
  npm.publish('typescript-language-server', '6.1.0');
  npm.publish('typescript', '6.0.3');
  npm.publish('@types/node', '26.6.11');
  await serve({}, npm.install);
  write(repo, TS);
  const lead = await connect(at, { folder: repo });
  const install = () => lead.call('install_language_server', { language: 'typescript' });
  assert.match(await install(), /^Installed/);
  // A file the service doesn't look for, so that only the mark of an unfinished install tells. The stand-in alone takes the package for whole, as npm does.
  const lost = join(tools, 'node_modules', 'typescript', 'mark.js');
  rmSync(lost);
  write(tools, { 'unfinished-typescript': '' });
  assert.match(await lead.call('code_diagnostics', { file: 'a.ts' }), /^Refused: no language server for TypeScript is installed/);
  assert.match(await install(), /^Installed/);
  assert.ok(existsSync(lost));
  assert.match(await lead.call('code_diagnostics', { file: 'a.ts' }), /^a\.ts has 1 problem/);
});
