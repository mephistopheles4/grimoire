// Which files a chat may ask the code tools about, and which it may change
// (brigade-service C39 to C42 and C78), through the service's pipe
// against the fake language servers. The claim numbers are spec 0025's, which Git keeps (docs/spec/README.md). No test reads
// the real lists of trusted folders.

import { after, beforeEach, test as nodeTest } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs, { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { createInterface } from 'node:readline';
import { PassThrough } from 'node:stream';
import { tmpdir } from 'node:os';
import { basename, dirname, join, parse, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { realPath } from './checkout.ts';
import { installFakes } from './fake-language-server.mts';
import { DEFAULTS, type Place } from './names.ts';
import { startService, type Service } from './service.ts';
import { runShim } from './shim.ts';
import { checkout, connect, ofChat, ofHelper, request, standIn, whyOf } from './stand-in.mts';
import { until } from './wait.mts';
import { CODE_REFUSALS, REFUSALS } from './words.ts';

const WINDOWS = process.platform === 'win32';
const A = '0a1b2c3d-0000-4000-8000-00000000000a';
const B = '0a1b2c3d-0000-4000-8000-00000000000b';
const SECRET = 'a-sign-in-of-the-owner';

const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbo-')));
const open: (Service|null)[] = [];
let at: Place, home: string, repo: string, count = 0;

beforeEach(() => {
  const data = join(work, `data-${count++}`);
  at = { folder: data, address: WINDOWS ? `\\\\.\\pipe\\grimoire-brigade-scope-${process.pid}-${count}` : join(data, 's') };
  home = join(work, `home-${count}`);
  installFakes(join(data, 'tools'));
  repo = checkout(join(work, `repo-${count}`));
  write(repo, TS);
});

after(() => rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

async function serve() {
  const harness = standIn();
  open.push(await startService({ place: at, version: '0.0.1', settings: DEFAULTS, harnesses: new Map([['stand-in', harness]]), home }));
  return harness;
}

function write(folder: string, files: Record<string, string>) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
}
const TS = { 'tsconfig.json': '{}', 'a.ts': 'export const foo = 1\nconst b = foo + BAD\n', 'lib/b.ts': "import { foo } from '../a'\n" };
const RENAMED = { file: 'a.ts', line: 1, symbol: 'foo', new_name: 'bar' };
const rename = (who: Awaited<ReturnType<typeof connect>>, folder: string, params?: object) => who.call('code_rename', { ...RENAMED, file: join(folder, 'a.ts') }, params);
const isRenamed = (folder: string) => readFileSync(join(folder, 'a.ts'), 'utf8').includes('bar');
const untrusted = (folder: string) => `Refused: ${CODE_REFUSALS.untrusted}. The checkout's top is ${folder}.`;
const DONE = (folder: string) => `Paths are from the top of the worktree ${folder}.\nRenamed foo to bar: 3 edits in 2 files, in the project at the top of the worktree.\na.ts: 2\nlib/b.ts: 1`;
// The service reads a list where the app keeps it, and these say where that is.
const MOVED = ['CLAUDE_CONFIG_DIR', 'CODEX_HOME'];
const test = (name: string, run: (t: TestContext) => Promise<void>) =>
  nodeTest(name, async t => {
    const before = MOVED.map(one => process.env[one]);
    for (const one of MOVED) delete process.env[one];
    try {
      await run(t);
    } finally {
      // Each has language servers, and together they need more memory than the container has.
      await Promise.all(open.splice(0).map(service => service!.close()));
      MOVED.forEach((one, at) => (before[at] === undefined ? delete process.env[one] : (process.env[one] = before[at])));
    }
  });
const git = (folder: string, ...args: string[]) => execFileSync('git', ['-C', folder, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { timeout: 60_000, encoding: 'utf8' });

/** A worktree of a main checkout, as git makes it. */
function worktreeOf(main: string, name: string) {
  git(main, 'commit', '--quiet', '--allow-empty', '-m', 'x');
  const folder = join(work, `${name}-${count}`);
  git(main, 'worktree', 'add', '--quiet', '-b', name, folder);
  write(folder, TS);
  return realpathSync.native(folder);
}

// Each app, with how it connects, the marks on its calls, and how its list names folders. Antigravity has two lists.
const CODEX = { capabilities: {}, clientInfo: { name: 'codex-mcp-client' } };
const ANTIGRAVITY = { capabilities: { extensions: { 'com.google.antigravity/ui': {} } }, clientInfo: { name: 'antigravity' } };
const CLAUDE = { capabilities: {}, clientInfo: { name: 'claude-code' } };
const slashed = (path: string) => path.replaceAll('\\', '/');
const CODEX_LIST = '.codex/config.toml';
const codexList = (yes: string[], no: string[] = []) => {
  const entries = [...yes.map((path: string) => [path, 'trusted']), ...no.map(path => [path, 'untrusted'])];
  write(home, { [CODEX_LIST]: `key = "${SECRET}"\n${entries.map(([path, level]) => `[projects.'${path}']\ntrust_level = "${level}"\n`).join('')}` });
};
const PROJECT = '.gemini/config/projects/a.json';
const APPS: Record<string, { hello: object; params: object; file: string; list: (folders: string[]) => void }> = {
  'claude-code': {
    hello: CLAUDE,
    params: {},
    file: '.claude.json',
    list: (folders: string[]) => write(home, { '.claude.json': JSON.stringify({ oauthAccount: SECRET, projects: Object.fromEntries([...[work, ...readdirSync(work).map(name => join(work, name))].map(path => [slashed(path), { hasTrustDialogAccepted: false }]), ...folders.map((path: string) => [slashed(path), { hasTrustDialogAccepted: true }])]) }) }),
  },
  codex: { hello: CODEX, params: ofChat(A), file: CODEX_LIST, list: codexList },
  antigravity: {
    hello: ANTIGRAVITY,
    params: {},
    file: '.gemini/antigravity-cli/settings.json',
    list: folders => write(home, { '.gemini/antigravity-cli/settings.json': JSON.stringify({ key: SECRET, trustedWorkspaces: folders }) }),
  },
  "antigravity's projects": {
    hello: ANTIGRAVITY,
    params: {},
    file: PROJECT,
    list: (folders: string[]) => write(home, { [PROJECT]: JSON.stringify({ name: SECRET, projectResources: { resources: folders.map((path: string) => ({ gitFolder: { folderUri: pathToFileURL(path).href } })) } }) }),
  },
};
const noList = () => rmSync(home, { recursive: true, force: true });

async function app({ hello }: { hello: object }, folder = work) {
  const lead = await connect(at, { folder });
  await lead.ask('initialize', hello);
  return lead;
}

// Holds brigade-service C39.
test('claim 1: a Codex and an Antigravity chat get the errors and uses of a file by its full path, in a checkout that no list names', async () => {
  await serve();
  const inner = checkout(join(repo, 'inner'));
  write(inner, TS);
  for (const name of ['codex', 'antigravity']) {
    // Each is launched in the plugin's own folder, and this one is a checkout.
    const lead = await app(APPS[name], repo);
    const { params } = APPS[name];
    for (const folder of [repo, inner]) {
      assert.equal(await lead.call('code_diagnostics', { file: slashed(join(folder, 'a.ts')) }, params), `Paths are from the top of the worktree ${folder}.\na.ts has 1 problem.\na.ts:2:17 error: This is BAD. (1)`);
      assert.match(await lead.call('code_references', { file: join(folder, 'lib', '..', 'a.ts'), line: 1, symbol: 'foo' }, params), /^Paths are from [^\n]*\nfoo has 3 references in the project at the top of the worktree\.\na\.ts:1:14 /);
    }
    for (const tool of ['code_diagnostics', 'code_references', 'code_rename']) assert.equal(await lead.call(tool, { ...(tool === 'code_diagnostics' ? {} : { line: 1, symbol: 'foo' }), ...(tool === 'code_rename' ? { new_name: 'bar' } : {}), file: 'a.ts' }, params), `Refused: ${CODE_REFUSALS.fullPath}.`);
  }
});

// Holds brigade-service C39.
test('claim 32: a chat whose client names its folders gets a short path from the one of them that holds it, and none from outside them', async (t: TestContext) => {
  await serve();
  const other = checkout(join(work, `other-${count}`));
  write(other, TS);
  const kind = WINDOWS ? 'junction' : 'dir';
  // A third folder that is the second by a link, and a link in the second that leads out to another checkout.
  const same = join(work, `same-${count}`);
  fs.symlinkSync(repo, same, kind);
  fs.symlinkSync(other, join(repo, 'out'), kind);
  const ROOTS = { ...ANTIGRAVITY, capabilities: { ...ANTIGRAVITY.capabilities, roots: { listChanged: true } } };
  const lead = await connect(at, { folder: work }, { roots: [work, repo, same].map(folder => pathToFileURL(folder).href) });
  await lead.ask('initialize', ROOTS);
  const PROBLEM = `Paths are from the top of the worktree ${repo}.\na.ts has 1 problem.\na.ts:2:17 error: This is BAD. (1)`;
  // Not in the first folder; in the second, and in the third as the same file.
  assert.equal(await lead.call('code_diagnostics', { file: 'a.ts' }), PROBLEM);
  assert.equal(await lead.call('code_diagnostics', { file: './lib/../a.ts' }), PROBLEM);
  // Out of a folder by a link, and by .. though it comes back in: each is refused, and each file is there.
  assert.equal(await lead.call('code_diagnostics', { file: join('out', 'a.ts') }), `Refused: ${CODE_REFUSALS.outsideRoots}.`);
  assert.equal(await lead.call('code_diagnostics', { file: join('..', basename(repo), 'a.ts') }), `Refused: ${CODE_REFUSALS.outsideRoots}.`);
  assert.equal(await lead.call('code_diagnostics', { file: 'none.ts' }), `Refused: ${CODE_REFUSALS.notInRoots}.`);
  // A caller that the service refuses is refused as before, and its client is not asked first.
  const stranger = await connect(at, { folder: work, member: 'not-a-member' }, { roots: [pathToFileURL(repo).href] });
  await stranger.ask('initialize', ROOTS);
  assert.equal(await stranger.call('code_diagnostics', { file: join('..', 'a.ts') }), `Refused: ${REFUSALS.stranger}.`);
  assert.ok(!stranger.lines.some(line => line.method === 'roots/list'));
  // A client that says it can name its folders and then does not gets the refusal of today.
  const silent = await connect(at, { folder: work });
  await silent.ask('initialize', ROOTS);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const said = silent.call('code_diagnostics', { file: 'a.ts' });
  await until(() => silent.lines.some(line => line.method === 'roots/list'), 'the client is asked for its folders');
  t.mock.timers.tick(2000);
  assert.equal(await said, `Refused: ${CODE_REFUSALS.fullPath}.`);
  t.mock.timers.reset();
});

/** A chat behind a real shim, whose client answers `roots/list` with `roots`. The shim starts no service. */
function shimChat(roots: string[]) {
  const [input, output] = [new PassThrough(), new PassThrough()];
  const ended = runShim({ place: at, version: '0.0.1', input: input as any, output: output as any, launch: () => {} });
  const waiting = new Map<number, (answer: any) => void>();
  const write = (message: object) => input.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  createInterface({ input: output }).on('line', line => {
    const message = JSON.parse(line);
    if (message.method === 'roots/list') write({ id: message.id, result: { roots: roots.map(folder => ({ uri: pathToFileURL(folder).href })) } });
    else waiting.get(message.id)?.(message);
  });
  let id = 0;
  const ask = (method: string, params: object = {}) => new Promise<any>(done => {
    waiting.set(++id, done);
    write({ id, method, params });
  });
  return {
    ask,
    call: async (name: string, args: object, params: object = {}): Promise<string> => whyOf((await ask('tools/call', { ...params, name, arguments: args })).result.content[0].text as string),
    close: () => (input.end(), ended),
  };
}

// Holds brigade-service C186.
test("GRIM-761: a service that replaces a chat's own still knows the client's version and that it names its folders, for every app", async () => {
  await serve();
  const PAGES = { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } };
  const hellos = {
    'claude-code': { capabilities: { roots: {}, extensions: PAGES }, clientInfo: { name: 'claude-code', version: '9.8.7' } },
    codex: { capabilities: { roots: {} }, clientInfo: CODEX.clientInfo },
    antigravity: { capabilities: { ...ANTIGRAVITY.capabilities, roots: {} }, clientInfo: ANTIGRAVITY.clientInfo },
  };
  const chats = Object.entries(hellos).map(([name, hello]) => ({ name, hello, params: APPS[name]!.params, chat: shimChat([repo]) }));
  const knows = async (when: string) => {
    for (const { name, params, chat } of chats) assert.match(await chat.call('code_diagnostics', { file: 'a.ts' }, params), /\na\.ts has 1 problem\./, `${name}, ${when}: a short path`);
    const { chat } = chats[0]!;
    const card = { _meta: { 'claudecode/toolUseId': `toolu_${when}` } };
    const { pageId } = (await chat.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'self-check' }, ...card })).result.structuredContent;
    const page = async (args: object) => (await chat.ask('tools/call', { name: 'skill_page_sync', arguments: { pageId, ...args }, _meta: { 'claudecode/toolUseId': 'toolu_mcp_call_1' } })).result.structuredContent;
    const { view } = await page({ op: 'init' });
    await page({ op: 'check', view, payload: { step: 'versions', app: '1.0' } });
    assert.match(await chat.call('skill_page_wait', { pageId, timeoutMs: 1 }), /Claude Code: 9\.8\.7/, when);
  };
  // The shim says the folder that it runs in, and a short path in a checkout would be from there.
  const before = process.cwd();
  process.chdir(work);
  try {
    for (const { hello, chat } of chats) await chat.ask('initialize', hello);
    await knows('first');
    await open.pop()!.close();
    await serve();
    // A first message can still go to the service that ended, and gets an error then.
    for (const { name, chat } of chats) {
      let isThere = false;
      for (let turn = 0; turn < 5 && !isThere; turn++) isThere = !(await chat.ask('ping')).error;
      assert.ok(isThere, `${name}: the shim reaches the next service`);
    }
    await knows('after');
  } finally {
    process.chdir(before);
    await Promise.all(chats.map(({ chat }) => chat.close()));
  }
});

// Holds brigade-service C39.
test('claim 33: two folders of a chat that each hold a different file by one short path get a refusal that asks for the full one', async () => {
  await serve();
  const other = checkout(join(work, `other-${count}`));
  write(other, TS);
  const ROOTS = { ...ANTIGRAVITY, capabilities: { ...ANTIGRAVITY.capabilities, roots: {} } };
  const lead = await connect(at, { folder: work }, { roots: [pathToFileURL(repo).href, pathToFileURL(other).href] });
  await lead.ask('initialize', ROOTS);
  assert.equal(await lead.call('code_diagnostics', { file: 'a.ts' }), `Refused: ${CODE_REFUSALS.twoRoots}.`);
});

test('claims 2, 3 and 10: a rename takes an entry of the caller\'s own app for that very checkout, or for the main one of a worktree, and tells nothing of a list', async () => {
  await serve();
  const answers: unknown[] = [];
  for (const [name, one] of Object.entries(APPS)) {
    noList();
    const main = checkout(join(work, `main-${answers.length}`));
    write(main, { ...TS, 'inside/x': '' });
    const worktree = worktreeOf(main, `wt-${answers.length}`);
    const lead = await app(one);
    const refused = async (why: string) => {
      for (const folder of [main, worktree]) {
        answers.push(await rename(lead, folder, one.params));
        assert.equal(answers.at(-1), untrusted(folder), `${name}: ${why}`);
        assert.ok(!isRenamed(folder));
      }
    };
    await refused('no file');
    for (const other of Object.values(APPS)) if (other.hello !== one.hello) other.list([main, worktree]);
    await refused('the other apps name both');
    for (const list of [[], [work], [join(main, 'inside')], [`${main}-x`, main.slice(0, -1)], [join(worktree, 'lib')]]) {
      one.list(list);
      await refused(JSON.stringify(list));
    }
    for (const text of [`{"${SECRET}`, SECRET, 'null', '[]', '{}', `"""${SECRET}`]) {
      write(home, { [one.file]: text });
      await refused(text);
    }
    one.list([WINDOWS ? main.toUpperCase() : main]);
    for (const folder of [worktree, main]) {
      answers.push(await rename(lead, folder, one.params));
      assert.equal(answers.at(-1), DONE(folder), name);
      assert.ok(isRenamed(folder));
    }
    assert.match(await lead.call('code_diagnostics', { file: join(main, 'a.ts') }, one.params), /\na\.ts has 1 problem/);
    // An entry for a worktree is for that one alone.
    const second = worktreeOf(main, `second-${answers.length}`);
    one.list([second]);
    assert.equal(await rename(lead, second, one.params), DONE(second), name);
  }
  const kept = readdirSync(at.folder, { recursive: true, withFileTypes: true }).filter(file => file.isFile() && !file.parentPath.includes('node_modules')).map(file => readFileSync(join(file.parentPath, file.name), 'utf8'));
  assert.ok(!JSON.stringify([answers, kept]).includes(SECRET));
});

test('a list is read in the folder that CLAUDE_CONFIG_DIR or CODEX_HOME names', async () => {
  await serve();
  for (const [name, variable, folder] of [['claude-code', 'CLAUDE_CONFIG_DIR', home], ['codex', 'CODEX_HOME', join(home, '.codex')]]) {
    const lead = await app(APPS[name]);
    const moved = join(work, `moved-${name}`);
    const target = checkout(join(work, `target-${name}`));
    write(target, TS);
    APPS[name].list([target]);
    renameSync(folder, moved);
    assert.equal(await rename(lead, target, APPS[name].params), untrusted(target));
    process.env[variable] = moved;
    assert.equal(await rename(lead, target, APPS[name].params), DONE(target));
  }
});

// Holds brigade-service C41.
test("claim 3: Codex's no for a main checkout or for its worktree wins over its yes for the other", async () => {
  await serve();
  const worktree = worktreeOf(repo, 'wt');
  const lead = await app(APPS.codex);
  for (const [yes, no] of [[[repo], [worktree]], [[worktree], [repo]], [[repo, worktree], [repo]]]) {
    codexList(yes, no);
    assert.equal(await rename(lead, worktree, ofChat(A)), untrusted(worktree));
  }
  codexList([repo, worktree]);
  assert.equal(await rename(lead, worktree, ofChat(A)), DONE(worktree));
});

/** The paths that the service's file calls are given while `run` works. One that is not local goes no further. */
async function opened(run: () => Promise<unknown>) {
  const seen: any[] = [];
  const before: (() => void)[] = [];
  const note = (call: Function, args: any[]) => {
    for (const path of args.slice(0, 2)) if (typeof path === 'string') seen.push(path);
    if (seen.some(path => path.includes('other-machine'))) throw Object.assign(new Error('It was opened.'), { code: 'ENOENT' });
    return call(...args);
  };
  for (const object of [fs, fs.promises] as Record<string, any>[]) {
    for (const name of ['realpathSync', 'statSync', 'lstatSync', 'openSync', 'readFileSync', 'readdirSync', 'existsSync', 'stat', 'lstat', 'open', 'readFile', 'readdir', 'realpath', 'access']) {
      const call = object[name];
      if (!call) continue;
      before.push(() => (object[name] = call));
      object[name] = Object.assign((...args: any[]) => note(call, args), call, call.native ? { native: (...args: any[]) => note(call.native, args) } : {});
    }
  }
  syncBuiltinESMExports();
  try {
    await run();
  } finally {
    for (const back of before) back();
    syncBuiltinESMExports();
  }
  return seen;
}

test("claim 4: a .git file that points at a trusted checkout is believed only when that checkout names it back, and nothing is read of one that is not trusted", async () => {
  await serve();
  const worktree = worktreeOf(repo, 'wt');
  const planted = join(work, `planted-${count}`);
  const entries = join(repo, '.git', 'worktrees');
  const name = readdirSync(entries)[0];
  const lead = await app(APPS.codex);
  codexList([repo]);
  for (const entry of [join(entries, name), slashed(join(entries, name)), join(entries, 'none'), join(repo, '.git'), join(repo, '.git', 'modules', 'x')]) {
    write(planted, { ...TS, '.git': `gitdir: ${entry}\n` });
    assert.equal(await rename(lead, planted, ofChat(A)), untrusted(planted), entry);
    assert.ok(!isRenamed(planted));
  }

  codexList([worktree.slice(0, -1)]);
  const answers: any[] = [];
  const seen = await opened(async () => answers.push(await rename(lead, worktree, ofChat(A))));
  assert.deepEqual([answers, seen.filter(path => path.startsWith(repo))], [[untrusted(worktree)], []]);
  assert.ok(seen.includes(join(worktree, '.git')));

  // To read a pipe is to wait for whoever writes to it.
  if (!WINDOWS) {
    const pipe = join(planted, '.git');
    rmSync(pipe);
    execFileSync('mkfifo', [pipe], { timeout: 60_000 });
    // Nobody ever writes to this one, so an answer is the proof that none was waited for.
    assert.equal(await rename(lead, planted, ofChat(A)), untrusted(planted));
  }

  // Git writes both ways in short form when it is told to.
  codexList([repo]);
  // On Windows git hides the file, and a hidden one can't be written over.
  rmSync(join(worktree, '.git'));
  write(worktree, { '.git': `gitdir: ${slashed(relative(worktree, join(entries, name)))}\n` });
  writeFileSync(join(entries, name, 'gitdir'), `${slashed(relative(join(entries, name), worktree))}/.git\n`);
  assert.equal(await rename(lead, worktree, ofChat(A)), DONE(worktree));
});

// Holds brigade-service C40.
test("claim 5: the service opens only local paths: the caller's, a .git file's, and one that a language server's answer names", async () => {
  await serve();
  const shares = WINDOWS ? ['\\\\other-machine\\share\\a.ts', '//other-machine/share/a.ts', '\\\\?\\UNC\\other-machine\\share\\a.ts', '\\\\.\\UNC\\other-machine\\share\\a.ts'] : ['//other-machine/share/a.ts'];
  const address = WINDOWS ? 'file://other-machine/share/x.ts' : 'file:////other-machine/share/x.ts';
  const planted = join(work, `planted-${count}`);
  const main = shares[0].replace('a.ts', 'x');
  write(planted, { ...TS, '.git': `gitdir: ${main}/.git/worktrees/y\n` });
  write(repo, { 'look.ts': `one //also ${address}\n`, 'edit.ts': `two //also ${address}\n`, 'from.ts': `three //from ${address}\n`, 'calls.ts': `function five() { six() } //from ${address}\n` });
  const LOOKS = [['from.ts', 'three', 'definition'], ['look.ts', 'one', 'implementations'], ['calls.ts', 'five', 'calls']];
  const answers: any[] = [];
  const seen = await opened(async () => {
    for (const { hello, params, list } of Object.values(APPS)) {
      const lead = await app({ hello });
      const ask = async (tool: string, args: Record<string, unknown>) => answers.push([tool, await lead.call(tool, args, params)]);
      noList();
      for (const file of shares) await ask('code_diagnostics', { file });
      list([main]);
      await ask('code_rename', { ...RENAMED, file: join(planted, 'a.ts') });
      noList();
      await ask('code_references', { file: join(repo, 'look.ts'), line: 1, symbol: 'one' });
      for (const [file, symbol, kind] of LOOKS) await ask('code_symbol', { file: join(repo, file), line: 1, symbol, kind });
      await ask('code_find', { file: join(repo, 'look.ts'), name: 'one' });
      list([repo]);
      await ask('code_rename', { file: join(repo, 'edit.ts'), line: 1, symbol: 'two', new_name: 'bar' });
      await ask('code_rename', { file: join(repo, 'from.ts'), line: 1, symbol: 'three', new_name: 'four' });
    }
  });
  assert.deepEqual(seen.filter(path => path.includes('other-machine')), []);
  for (const [at, [tool, answer]] of answers.entries()) {
    const step = at % (shares.length + 8);
    if (step < shares.length) assert.equal(answer, `Refused: ${CODE_REFUSALS.notLocal}.`);
    else if (step === shares.length) assert.equal(answer, untrusted(planted));
    else if (step === shares.length + 1) assert.match(answer, /\none has 1 reference in [^\n]*\nlook\.ts:1:1 [^\n]*\n2 more are outside the worktree\.$/);
    else if (step < shares.length + 6) assert.match(answer, /\n\d (?:is|are) outside the worktree\.$/, tool);
    else assert.equal(answer, `Refused: ${CODE_REFUSALS.outside}.`, tool);
  }
  assert.ok(readFileSync(join(repo, 'edit.ts'), 'utf8').startsWith('two'));
});

test('claim 5: a link that leads off the local disks is refused in words that say so', async (t: TestContext) => {
  await serve();
  const lead = await app(APPS.antigravity);
  const { native } = realpathSync;
  t.after(() => (realpathSync.native = native));
  realpathSync.native = (path: any): any => (path.endsWith('linked.ts') ? (WINDOWS ? '\\\\other-machine\\share\\linked.ts' : '//other-machine/share/linked.ts') : native(path));
  assert.equal(await lead.call('code_diagnostics', { file: join(repo, 'linked.ts') }), `Refused: ${CODE_REFUSALS.elsewhere}.`);
});

test('a project on a drive that the owner connected is worked on by its letter', async (t: TestContext) => {
  await serve();
  const lead = await app(APPS.antigravity);
  const { native } = realpathSync;
  t.after(() => (realpathSync.native = native));
  const drive = parse(repo).root;
  const share = WINDOWS ? '\\\\other-machine\\share\\' : '//other-machine/share/';
  realpathSync.native = (path: any): any => native(path).replace(drive, () => share);
  assert.equal(await lead.call('code_diagnostics', { file: join(repo, 'a.ts') }), `Paths are from the top of the worktree ${repo}.\na.ts has 1 problem.\na.ts:2:17 error: This is BAD. (1)`);
  realpathSync.native = (path: any): any => (path === drive ? share : WINDOWS ? '\\\\third-machine\\share\\a.ts' : '//third-machine/share/a.ts');
  assert.match(realPath(join(drive, 'repo', 'a.ts')), /third-machine/);
});

// Holds brigade-service C41.
test('claims 7 and 8: a member and a Claude Code lead change their own worktree though no list names it, and a member and another client change no other', async () => {
  const harness = await serve();
  const other = checkout(join(work, `other-${count}`));
  write(other, TS);
  const lead = await app(APPS['claude-code'], join(repo, 'lib'));
  assert.equal(await lead.call('code_rename', RENAMED), 'Renamed foo to bar: 3 edits in 2 files, in the project at the top of the worktree.\na.ts: 2\nlib/b.ts: 1');
  assert.equal(await rename(lead, other), untrusted(other));
  assert.match(await lead.call('code_diagnostics', { file: join(other, 'a.ts') }), /^Paths are from /);

  await lead.call('start', request({ folder: repo, name: 'worker' }));
  const { worktree } = harness.members.get('worker')!;
  write(worktree, TS);
  APPS['claude-code'].list([repo, other]);
  const member = await app(APPS['claude-code'], worktree);
  for (const folder of [repo, other]) {
    assert.equal(await rename(member, folder), `Refused: ${CODE_REFUSALS.noList}. The checkout's top is ${folder}.`);
    assert.match(await member.call('code_references', { file: join(folder, 'a.ts'), line: 1, symbol: folder === repo ? 'bar' : 'foo' }), /^Paths are from [^\n]*\n\w+ has 3 references/);
  }
  assert.match(await member.call('code_rename', RENAMED), /^Renamed foo to bar: 3 edits/);
  for (const name of ['codex', 'antigravity']) {
    APPS[name].list([repo, other]);
    const one = await app(APPS[name], worktree);
    assert.equal(await rename(one, other, APPS[name].params), `Refused: ${CODE_REFUSALS.noList}. The checkout's top is ${other}.`);
    assert.match(await one.call('code_diagnostics', { file: 'a.ts' }, APPS[name].params), /^a\.ts has 1 problem/);
  }

  const nameless = await connect(at, { folder: repo });
  for (const one of Object.values(APPS)) one.list([other]);
  assert.equal(await rename(nameless, other), `Refused: ${CODE_REFUSALS.noList}. The checkout's top is ${other}.`);
  assert.match(await nameless.call('code_diagnostics', { file: 'a.ts' }), /^a\.ts has 1 problem/);
  assert.ok(!isRenamed(other));
});

test("claim 9: any call of a Codex chat gets the code tools, and a helper agent is refused the install and every steering tool", async () => {
  await serve();
  const lead = await app(APPS.codex);
  const helper = ofHelper(A, B);
  assert.match(await lead.call('code_diagnostics', { file: join(repo, 'a.ts') }, helper), /\na\.ts has 1 problem/);
  assert.match(await lead.call('code_references', { file: join(repo, 'a.ts'), line: 1, symbol: 'foo' }, helper), /\nfoo has 3 references/);
  assert.equal(await rename(lead, repo, helper), untrusted(repo));
  codexList([repo]);
  assert.equal(await rename(lead, repo, helper), DONE(repo));
  for (const tool of ['install_language_server', 'start', 'send', 'interrupt', 'pause', 'read', 'wait', 'status', 'view', 'stop', 'answer', 'take_over', 'rejoin', 'admit', 'report', 'resume']) assert.equal(await lead.call(tool, { language: 'cobol' }, helper), `Refused: ${REFUSALS.subagent}.`, tool);
  assert.equal(await lead.call('install_language_server', { language: 'cobol' }, ofChat(A)), `Refused: ${CODE_REFUSALS.installLanguage}.`);
  // A form that nobody knows.
  assert.match(await lead.call('code_diagnostics', { file: join(repo, 'a.ts') }), /\na\.ts has 1 problem/);
  assert.match(await lead.call('status'), /^Refused: /);
});

// Holds brigade-service C78.
test('claims 11 and 22: the tools that only read say so, and their descriptions keep to their size', async () => {
  await serve();
  const codeTools = async (one: any) => (await (await app(one)).ask('tools/list')).tools.filter(({ name }: { name: string }) => /^code_|^install_/.test(name));
  const hints = async (one: any) => Object.fromEntries((await codeTools(one)).flatMap(({ name, annotations }: any) => (annotations ? [[name, annotations]] : [])));
  for (const hello of [CODEX, CLAUDE, ANTIGRAVITY, { capabilities: {} }]) assert.deepEqual(await hints({ hello }), Object.fromEntries(['code_diagnostics', 'code_references', 'code_symbol', 'code_find'].map(name => [name, { readOnlyHint: true }])));
  const tools = await codeTools(APPS.codex);
  assert.ok(JSON.stringify(tools).length <= 6500);
});
