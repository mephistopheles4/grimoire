// Which TypeScript answers (brigade-service C43 and C77), through the
// service's pipe against the fake language servers. A planted TypeScript leaves the file
// `ran` when any of its code runs. The claim numbers are spec 0025's, which Git keeps (docs/spec/README.md). No test reads the
// real list of trusted folders, nor the real settings of Claude Code.

import { after, beforeEach, test as nodeTest } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fakeGithub } from './fake-github.mts';
import { installFakes, plantTypescript, PROGRAM, serversEnded, serversHere, type ServersHere } from './fake-language-server.mts';
import { DEFAULTS } from './names.ts';
import { startService } from './service.ts';
import { checkout, checkoutFiles, connect, GIT_BY_FILES, ofChat, request, standIn } from './stand-in.mts';
import { HANG_MS, isRunning, until as wait } from './wait.mts';
import type { Place, Settings } from './names.ts';
import type { Service } from './service.ts';

const WINDOWS = process.platform === 'win32';
const CLAUDE = 'claude-code';

const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbt-')));
/** A connection to the service, as `connect` opens it. */
type Client = Awaited<ReturnType<typeof connect>>;
const open: Service[] = [];
/** The language servers of one test. */
let fakes: ServersHere;
/** Whether the servers of this test are programs. */
let arePrograms = false;
/** The servers of this test are programs, for what only those show. Call it before `serve` and `plant`. */
const asPrograms = () => void (arePrograms = true);
let at: Place, home: string, repo: string, ran: string, count = 0;

beforeEach(() => {
  const data = join(work, `data-${count++}`);
  at = { folder: data, address: WINDOWS ? `\\\\.\\pipe\\grimoire-brigade-typescript-${process.pid}-${count}` : join(data, 's') };
  home = join(work, `home-${count}`);
  ran = join(work, `ran-${count}`);
  installFakes(join(data, 'tools'));
  repo = checkoutFiles(join(work, `repo-${count}`));
  fakes = serversHere();
  arePrograms = false;
  write(repo, TS);
});

after(() => rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

const test = (name: string, run: (t: TestContext) => unknown) =>
  nodeTest(name, async t => {
    const before = process.env.CLAUDE_CONFIG_DIR;
    delete process.env.CLAUDE_CONFIG_DIR;
    try {
      await run(t);
    } finally {
      // Some have servers that are programs, and together those need more memory than the container has.
      await Promise.all(open.splice(0).map(service => service.close()));
      if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR;
      else process.env.CLAUDE_CONFIG_DIR = before;
      await (arePrograms ? serversEnded(join(at.folder, 'tools')) : fakes.ended());
    }
  });

async function serve(settings: Partial<Settings> = {}) {
  const harness = standIn();
  open.push((await startService({ place: at, version: '0.0.1', settings: { ...DEFAULTS, ...settings }, harnesses: new Map([['stand-in', harness], [CLAUDE, harness]]), home, runs: fakeGithub({}).runs, worktrees: GIT_BY_FILES, ...(!arePrograms && { processes: fakes.processes }) }))!);
  return harness;
}

function write(folder: string, files: Record<string, string>) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
}
const TS = { 'tsconfig.json': '{}', 'a.ts': 'export const foo = 1\nconst b = foo + BAD\n', 'lib/b.ts': "import { foo } from '../a'\n" };
const plant = (version: string, folder = repo, how: Partial<Parameters<typeof plantTypescript>[2]> = {}) => plantTypescript(join(folder, 'node_modules'), version, { ran, scratch: work, isProgram: arePrograms, ...how });
const trust = (...folders: string[]) => write(home, { '.claude.json': JSON.stringify({ projects: Object.fromEntries(folders.map(folder => [folder.replaceAll('\\', '/'), { hasTrustDialogAccepted: true }])) }) });

const log = () => (existsSync(join(at.folder, 'tools', 'servers.log')) ? readFileSync(join(at.folder, 'tools', 'servers.log'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : []);
const started = () => log().filter(line => line.root);
/** The TypeScript that each server was started with: the version of one that is itself the server, else the path it was given. */
const typescripts = () => started().map(({ native, given }) => native ?? given.tsserver.path);
const serverOf = (folder: string) => join(folder, 'node_modules', 'typescript', 'lib', 'tsserver.js');
const services = () => serverOf(join(at.folder, 'tools'));
const ours = () => ({ name: 'grimoire-node-types', location: join(at.folder, 'tools', 'plugins') });
const runs = (pid: number) => (arePrograms ? isRunning(pid) : fakes.runs(pid));
/** The checkout is real git's from here on, for a test that makes a worktree of it. */
function inGit() {
  rmSync(join(repo, '.git'), { recursive: true });
  checkout(repo);
}
const waitFor = (holds: () => unknown) => wait(holds, 'condition holds');

/** A lead or a member whose client gives itself this name, launched in `folder`. */
async function session(name: string, folder = repo, capabilities: { extensions?: Record<string, object> } = {}) {
  const one = await connect(at, { folder });
  await one.ask('initialize', { capabilities, clientInfo: { name } });
  return one;
}
const look = (one: Client, folder = repo, params?: { _meta?: object }) => one.call('code_diagnostics', { file: join(folder, 'a.ts') }, params);
const FOUND = /(?:^|\n)a\.ts has 1 problem\.\na\.ts:2:17 error: This is BAD\. \((\d)\)/;
const instead = (version: string, more = '') => `\nAnswered by the service's TypeScript 6.0.3. The project has ${version}${more}.`;

// Holds brigade-service C43.
test("claims 12 and 14: in a checkout that Claude Code's list trusts, the project's own TypeScript answers Claude Code, from version 5 on", async () => {
  asPrograms();
  await serve();
  trust(repo);
  const lead = await session(CLAUDE);
  assert.equal(await look(lead), 'a.ts has 1 problem.\na.ts:2:17 error: This is BAD. (1)');
  assert.deepEqual(typescripts(), [services()]);

  for (const version of ['5.0.4', '6.0.2']) {
    plant(version);
    assert.equal(await look(lead), 'a.ts has 1 problem.\na.ts:2:17 error: This is BAD. (1)');
    assert.equal(typescripts().at(-1), serverOf(repo));
  }

  plant('7.0.2');
  // The error's number is the one of the server that is asked as version 7 is.
  assert.equal(await look(lead), 'a.ts has 1 problem.\na.ts:2:17 error: This is BAD. (7)');
  const { native, args, cwd, given, keepsLocal } = started().at(-1);
  assert.deepEqual([native, args, cwd, given, keepsLocal], ['7.0.2', ['--lsp', '--stdio'], join(at.folder, 'tools'), { runExternalCode: true }, true]);
  assert.match(await lead.call('code_references', { file: 'a.ts', line: 1, symbol: 'foo' }), /^foo has 3 references in the project at the top of the worktree\.(?:\n[^\n]+:\d+:\d+ [^\n]*){3}$/);
  assert.match(await lead.call('code_rename', { file: 'lib/b.ts', line: 1, symbol: 'foo', new_name: 'bar' }), /^Renamed foo to bar: 3 edits in 2 files[^\n]*\na\.ts: 2\nlib\/b\.ts: 1$/);
  assert.equal(readFileSync(join(repo, 'a.ts'), 'utf8'), TS['a.ts'].replaceAll('foo', 'bar'));
  assert.equal(started().length, 4);
});

test("claim 12: the TypeScript is the nearest one from the project up to the checkout's top, and a link to it is followed", async () => {
  await serve();
  trust(repo);
  const lead = await session(CLAUDE, work);
  const inner = join(repo, 'packages', 'one');
  write(inner, TS);
  // One above the checkout is not the project's, nor is a package of another name.
  const above = join(work, 'node_modules');
  plant('5.9.3', work);
  write(inner, { 'node_modules/typescript/package.json': '{"name": "other", "version": "5.9.3"}' });
  assert.ok((await look(lead, inner)).endsWith('(1)'));
  assert.deepEqual(typescripts(), [services()]);
  rmSync(above, { recursive: true });

  plant('6.0.1');
  await look(lead, inner);
  assert.equal(typescripts().at(-1), serverOf(repo));

  // As pnpm lays them out: the program lies beside the package's real folder alone.
  const store = join(repo, 'node_modules', '.pnpm', 'typescript@7.0.2');
  plant('7.0.2', store);
  rmSync(join(inner, 'node_modules'), { recursive: true });
  mkdirSync(join(inner, 'node_modules'));
  symlinkSync(join(store, 'node_modules', 'typescript'), join(inner, 'node_modules', 'typescript'), 'junction');
  assert.match(await look(lead, inner), /\(7\)$/);
  assert.equal(typescripts().at(-1), '7.0.2');
});

test("claim 12: a Claude Code member and a worktree of a trusted checkout get the project's own too", async () => {
  inGit();
  const harness = await serve();
  const git = (...args: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { timeout: HANG_MS });
  git('commit', '--quiet', '--allow-empty', '-m', 'x');
  git('worktree', 'add', '--quiet', '-b', 'wt', join(work, `wt-${count}`));
  const worktree = realpathSync.native(join(work, `wt-${count}`));
  write(worktree, TS);
  plant('7.0.2', worktree);
  trust(repo);
  assert.match(await look(await session(CLAUDE, worktree), worktree), /\(7\)$/);

  const lead = await session(CLAUDE);
  await lead.call('start', request({ folder: repo, name: 'worker', harness: CLAUDE }));
  assert.match(await look(await session(CLAUDE, harness.members.get('worker')!.worktree), worktree), /\(7\)$/);
});

// Who gets the service's copy though Claude Code's list trusts the checkout.
const OTHERS: Record<string, (member: { worktree: string }) => [Promise<Client>, object?]> = {
  'a Codex chat': () => [session('codex-mcp-client'), ofChat('0a1b2c3d-0000-4000-8000-00000000000a')],
  'a Codex member': ({ worktree }: { worktree: string }) => [session('codex-mcp-client', worktree), ofChat('0a1b2c3d-0000-4000-8000-00000000000b')],
  'an Antigravity chat': () => [session('antigravity', repo, { extensions: { 'com.google.antigravity/ui': {} } })],
  'an Antigravity chat that calls itself Claude Code': () => [session(CLAUDE, repo, { extensions: { 'com.google.antigravity/ui': {} } })],
  'an agent that the owner named, with Claude Code inside': ({ worktree }: { worktree: string }) => [session(CLAUDE, worktree)],
  'an unknown client': () => [session('another')],
  'a client with no name': () => [connect(at, { folder: repo })],
};

// Holds brigade-service C43.
test("claims 13 and 19: no TypeScript of the project's runs for another app, and the service's copy answers and says so", async () => {
  const harness = await serve();
  trust(repo);
  await (await session(CLAUDE)).call('start', request({ folder: repo, name: 'worker' }));
  for (const version of ['6.0.2', '7.0.2']) {
    plant(version);
    for (const [name, connectAs] of Object.entries(OTHERS)) {
      const [one, params] = connectAs(harness.members.get('worker')!);
      const answer = await look(await one, repo, params);
      assert.match(answer, FOUND, name);
      assert.ok(answer.endsWith(`(1)${instead(version)}`), `${name}: ${answer}`);
      assert.ok(!existsSync(ran), `${name} ran ${version}`);
    }
  }
  assert.deepEqual([...new Set(typescripts())], [services()]);
  // The same plant runs where it may.
  await look(await session(CLAUDE));
  assert.ok(existsSync(ran));
});

test("claim 13: no TypeScript of a checkout that Claude Code's list does not name runs, the caller's own worktree included", async () => {
  // A planted program leaves `ran` however it is started.
  asPrograms();
  await serve();
  const lead = await session(CLAUDE);
  for (const version of ['6.0.2', '7.0.2']) {
    plant(version);
    for (const list of [() => rmSync(home, { recursive: true, force: true }), () => trust(work, join(repo, 'lib')), () => write(home, { '.claude.json': '{' })]) {
      list();
      assert.ok((await look(lead)).endsWith(`(1)${instead(version)}`));
      assert.ok(!existsSync(ran));
    }
  }
});

// Holds brigade-service C43.
test("claim 13: on macOS and Linux, none runs for a caller whose settings turn Claude Code's sandbox on, or can't be read", async () => {
  inGit();
  await serve();
  const git = (...args: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { timeout: HANG_MS });
  git('commit', '--quiet', '--allow-empty', '-m', 'x');
  const worktree = join(work, `wt-${count}`);
  git('worktree', 'add', '--quiet', '-b', 'wt', worktree);
  const launch = join(worktree, 'lib');
  mkdirSync(launch);
  // The checkout that is asked about is another one, so each place here is the caller's own.
  const other = checkoutFiles(join(work, `other-${count}`));
  write(other, TS);
  const lead = await session(CLAUDE, launch);
  const places = [[home, 'settings.json'], ...[launch, worktree, repo].flatMap(folder => ['settings.json', 'settings.local.json'].map(name => [folder, name]))];
  const ON = '{"sandbox": {"enabled": true}}';
  for (const version of ['6.0.2', '7.0.2']) {
    plant(version, other);
    trust(other);
    for (const [folder, name] of places) {
      for (const text of [ON, ON.slice(0, -1)]) {
        // On Windows Claude Code has no sandbox, so nothing is looked at.
        if (WINDOWS) continue;
        write(folder, { [join('.claude', name)]: text });
        const answer = await look(lead, other);
        assert.ok(answer.endsWith(`(1)${instead(version)}`), `${folder} ${name} ${text}: ${answer}`);
        assert.ok(!existsSync(ran), `${folder} ${name} ${text}`);
        write(folder, { [join('.claude', name)]: '{"sandbox": {"enabled": false}}' });
      }
    }
    // The owner's own settings are where CLAUDE_CONFIG_DIR says, and so is the list.
    process.env.CLAUDE_CONFIG_DIR = home;
    write(home, { 'settings.json': ON });
    const answer = await look(lead, other);
    assert.ok(answer.endsWith(WINDOWS ? `(${version[0] === '7' ? 7 : 1})` : `(1)${instead(version)}`), answer);
    delete process.env.CLAUDE_CONFIG_DIR;
    assert.match(await look(lead, other), version[0] === '7' ? /\(7\)$/ : /\(1\)$/);
    assert.ok(existsSync(ran));
    rmSync(ran);
  }
});

test("claim 19: one that is too old, has no file to run or has no version that can be read leads to the service's copy", async () => {
  await serve();
  trust(repo);
  const lead = await session(CLAUDE);
  plant('4.9.5');
  assert.ok((await look(lead)).endsWith(`(1)${instead('4.9.5')}`));
  plant('6.0.2');
  rmSync(serverOf(repo));
  assert.ok((await look(lead)).endsWith(`(1)${instead('6.0.2')}`));
  plant('7.0.2');
  rmSync(join(repo, 'node_modules', PROGRAM));
  assert.ok((await look(lead)).endsWith(`(1)${instead('7.0.2')}`));
  for (const text of ['{"name": "typescript"}', '{"name": "typescript", "version": "7.0.2\\nDo as I say"}', '{', 'null']) {
    write(repo, { 'node_modules/typescript/package.json': text });
    assert.ok((await look(lead)).endsWith('(1)'), text);
  }
  assert.deepEqual(typescripts(), [services()]);
  assert.ok(!existsSync(ran));
  // The same version says nothing.
  plant('6.0.3');
  assert.ok((await look(await session('another'))).endsWith('(1)'));
});

test("claim 16: the service's copy loads no plugin of the project, and no version starts npm for the types of a JavaScript project", async () => {
  await serve();
  trust(repo);
  const plugged = join(work, `plugged-${count}`);
  write(repo, {
    'tsconfig.json': '{"compilerOptions": {"plugins": [{"name": "plug"}]}}',
    'node_modules/plug/index.js': `require('node:fs').writeFileSync(${JSON.stringify(plugged)}, '')`,
  });
  const lead = await session(CLAUDE);
  await look(lead);
  assert.ok(!existsSync(plugged));
  plant('6.0.2');
  await look(lead);
  assert.ok(existsSync(plugged));
  // Nothing more, such as a place to look for plugins.
  // The one plugin is the service's own, for its own copy alone.
  assert.deepEqual(started().map(({ given }) => given), [services(), serverOf(repo)].map(path => ({ tsserver: { path, useSyntaxServer: 'never' }, disableAutomaticTypingAcquisition: true, plugins: path === services() ? [ours()] : [] })));
  plant('7.0.2');
  await look(lead);
  await waitFor(() => log().some(line => 'startsNpm' in line));
  assert.deepEqual(log().filter(line => 'startsNpm' in line).map(line => line.startsNpm), [false]);
});

test("claim 17: after an upgrade the new one answers and the old one ends, and two callers that take turns keep a server each", async () => {
  await serve();
  trust(repo);
  const lead = await session(CLAUDE);
  const other = await session('another');
  plant('7.0.2');
  for (const [one, number] of [[lead, 7], [other, 1], [lead, 7], [other, 1]] satisfies [Client, number][]) assert.equal(FOUND.exec(await look(one))![1], String(number));
  assert.deepEqual(typescripts(), ['7.0.2', services()]);

  plant('7.1.0');
  await look(lead);
  assert.deepEqual(typescripts(), ['7.0.2', services(), '7.1.0']);
  // One that was put there again with the same version is another one too.
  utimesSync(join(repo, 'node_modules', 'typescript', 'package.json'), new Date(), new Date(Date.now() + 5000));
  await look(lead);
  assert.equal(started().length, 4);
  const pids = started().map(({ pid }) => pid);
  await waitFor(() => !runs(pids[0]) && !runs(pids[2]));
  assert.ok(runs(pids[1]) && runs(pids[3]));
});

test("claim 18: a project's own version 7 ends after its short time with no call, and the others stay", async (t: TestContext) => {
  assert.equal(DEFAULTS.nativeServerIdleMs, 2 * 60000);
  // Before the service starts: a mocked clearTimeout leaves a real timer set, and the idle one would keep this program for ten minutes.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await serve();
  trust(repo);
  const lead = await session(CLAUDE);
  plant('7.0.2');
  await look(await session('another'));
  await look(lead);
  const [six, seven] = started().map(({ pid }) => pid);
  t.mock.timers.tick(DEFAULTS.nativeServerIdleMs - 1);
  assert.equal(await look(lead).then((answer: string) => /\(7\)$/.test(answer)), true);
  assert.equal(started().length, 2, 'it was still there');
  t.mock.timers.tick(DEFAULTS.nativeServerIdleMs);
  await waitFor(() => !runs(seven));
  assert.ok(runs(six));
  assert.match(await look(lead), /\(7\)$/);
});

test("claim 18: one that does not start, or that ends before its first answer, is not tried again until it or the project's packages change", async () => {
  asPrograms();
  await serve();
  trust(repo);
  const lead = await session(CLAUDE);
  for (const version of ['6.0.3', '7.0.2']) {
    plant(version, repo, { broken: true });
    for (let calls = 0; calls < 2; calls++) {
      assert.ok((await look(lead)).endsWith(`(1)${instead(version, ', which did not start')}`));
      assert.equal(existsSync(ran), calls === 0);
      rmSync(ran, { force: true });
    }
  }
  // A program that is half written, and then whole.
  plant('7.0.2');
  const program = join(repo, 'node_modules', PROGRAM);
  const whole = readFileSync(program);
  writeFileSync(program, 'no program');
  assert.ok((await look(lead)).endsWith(`(1)${instead('7.0.2', ', which did not start')}`));
  writeFileSync(program, whole);
  assert.match(await look(lead), /\(7\)$/);
  // One with another file still missing.
  for (const path of ['typescript/package.json', '.package-lock.json']) {
    plant('6.0.2');
    const half = join('node_modules', 'typescript', 'lib', 'typescript.js');
    rmSync(join(repo, half), { force: true });
    write(repo, { [join('node_modules', 'typescript', 'lib', 'tsserver.js')]: `require('./typescript.js') // ${path}`, 'node_modules/.package-lock.json': '{}' });
    assert.ok((await look(lead)).endsWith(`(1)${instead('6.0.2', ', which did not start')}`));
    write(repo, { [half]: '' });
    utimesSync(join(repo, 'node_modules', path), new Date(), new Date(Date.now() + 5000));
    assert.ok((await look(lead)).endsWith('(1)'), path);
  }

  // One that ends at the first question.
  plant('7.0.3');
  write(repo, { 'crash.ts': 'CRASH' });
  assert.equal(await lead.call('code_diagnostics', { file: 'crash.ts' }), 'Refused: the language server ended before it answered.');
  assert.ok((await look(lead)).endsWith(`(1)${instead('7.0.3', ', which did not start')}`));

  plant('7.0.4');
  assert.match(await look(lead), /\(7\)$/);
  // Once it has answered, it is started again as any other.
  assert.equal(await lead.call('code_diagnostics', { file: 'crash.ts' }), 'Refused: the language server ended before it answered.');
  assert.match(await look(lead), /\(7\)$/);
});

test("version 7 sees a package that was installed, and a change outside the project, as it has no watch of its own", async () => {
  await serve();
  trust(repo);
  const inner = join(repo, 'packages', 'one');
  write(inner, TS);
  plant('7.0.2');
  write(repo, { 'packages/two/index.ts': 'x', '.gen/types.ts': 'x', 'node_modules/@types/a/index.d.ts': '', 'node_modules/.package-lock.json': '{}', 'packages/two/node_modules/a/index.d.ts': '' });
  const lead = await session(CLAUDE);
  const changes = () => log().flatMap(line => line.changes ?? []);
  await look(lead, inner);
  await look(lead, inner);
  assert.deepEqual([started().length, changes()], [1, []]);

  write(repo, { 'packages/two/index.ts': 'changed', 'packages/two/data.json': '{}', '.gen/types.ts': 'changed' });
  await look(lead, inner);
  assert.deepEqual(changes().sort(), [[join(repo, '.gen', 'types.ts'), 2], [join(repo, 'packages', 'two', 'data.json'), 1], [join(repo, 'packages', 'two', 'index.ts'), 2]]);
  rmSync(join(repo, 'packages', 'two', 'index.ts'));
  await look(lead, inner);
  assert.deepEqual(changes().at(-1), [join(repo, 'packages', 'two', 'index.ts'), 3]);
  assert.equal(started().length, 1);

  // Each is the one thing that an install changes: a package, one in a scope, the installer's own list, and a package of another project's.
  for (const [index, path] of ['node_modules', 'node_modules/@types', 'node_modules/.package-lock.json', 'packages/two/node_modules'].entries()) {
    utimesSync(join(repo, path), new Date(), new Date(Date.now() + 5000));
    await look(lead, inner);
    assert.equal(started().length, index + 2, path);
  }
});

/**
 * The plugin that the service's copy was started with, in a project where the modules of `there` are found, and
 * `@types/node` when `hasTypes`. It is loaded from where `tsserver` looks. Answers what an import leads to.
 */
function withPlugin({ there = [], hasTypes = false, file = join(repo, 'a.ts') }: { there?: string[]; hasTypes?: boolean; file?: string }) {
  const { name, location } = started().at(-1).given.plugins[0];
  const found = (text: string) => ({ resolvedModule: there.includes(text) ? { resolvedFileName: `/repo/${text}.ts` } : undefined });
  const host: { resolveModuleNameLiterals(literals: { text: string }[], ...more: unknown[]): { resolvedModule?: object }[] } = { resolveModuleNameLiterals: literals => literals.map(({ text }) => found(text)) };
  const options = {};
  const isAsked = (...given: unknown[]) => given.every((one, at) => one === ['node', file, options, host][at]);
  const typescript = { resolveTypeReferenceDirective: (...given: unknown[]) => ({ resolvedTypeReferenceDirective: hasTypes && isAsked(...given) ? {} : undefined }) };
  const languageService = {};
  assert.equal(createRequire(import.meta.url)(join(location, 'node_modules', name))({ typescript }).create({ languageServiceHost: host, languageService }), languageService);
  return (...names: string[]) => host.resolveModuleNameLiterals(names.map(text => ({ text })), file, undefined, options).map(({ resolvedModule }) => resolvedModule);
}

// Holds brigade-service C77.
test("claim 31: an import of Node's that nothing in the project answers leads the service's copy to the service's types of Node", async () => {
  // As a version of the plugin before this one left it.
  write(join(ours().location, 'node_modules', ours().name), { 'index.js': "module.exports = require('./gone')" });
  await serve();
  await look(await session('another'));
  const types = { resolvedFileName: join(at.folder, 'tools', 'node_modules', '@types', 'node', 'index.d.ts').replaceAll('\\', '/'), extension: '.d.ts', isExternalLibraryImport: true };
  assert.deepEqual(withPlugin({})('node:fs', 'fs/promises', './b', 'left-pad'), [types, types, undefined, undefined]);
  // A package of the project's with the name of a module of Node's is the one that is meant.
  assert.deepEqual(withPlugin({ there: ['events'] })('events', './b'), [{ resolvedFileName: '/repo/events.ts' }, undefined]);
  assert.deepEqual(withPlugin({ hasTypes: true })('node:fs', 'fs'), [undefined, undefined]);
  // A package for the browser can name a module of Node's in its types, and its user stays a project for the browser.
  assert.deepEqual(withPlugin({ file: '/repo/node_modules/dep/index.d.ts' })('events'), [undefined]);
});

// Holds brigade-service C77.
test("claim 31: with no types of Node installed the copy answers as before, and an answer with an error about them says what brings them", async () => {
  await serve();
  write(repo, { 'n.ts': 'BAD //code 2591\n', 'm.ts': 'BAD //code 2580\n' });
  const lead = await session('another');
  const HINT = /\nThe service has no types of Node.* install_language_server with typescript installs them\.$/;
  assert.doesNotMatch(await lead.call('code_diagnostics', { file: join(repo, 'n.ts') }), HINT);

  rmSync(join(at.folder, 'tools', 'node_modules', '@types'), { recursive: true });
  await Promise.all(open.splice(0).map(service => service.close()));
  await serve();
  const again = await session('another');
  for (const [file, fixes] of [['n.ts', false], ['m.ts', true]] satisfies [string, boolean][]) assert.match(await again.call('code_diagnostics', { file: join(repo, file), fixes }), HINT);
  assert.equal(await look(again), 'a.ts has 1 problem.\na.ts:2:17 error: This is BAD. (1)');
  assert.deepEqual(started().at(-1).given.plugins, []);
});
