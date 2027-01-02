// The errors that an edit brings, told with no call (brigade-service C46 and C79),
// through the service's pipe as each app's hooks call it, and through the role `edited`, against
// the fake language servers. The claim numbers are spec 0027's, which Git keeps (docs/spec/README.md).

import { after, mock, test as nodeTest } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs, { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { runEdited } from './edited.ts';
import { newProblems } from './edits-check.ts';
import { fakeGithub } from './fake-github.mts';
import { installFakes, plantTypescript, serversHere, type ServersHere } from './fake-language-server.mts';
import { DEFAULTS, readSettings, VERSION, type Place } from './names.ts';
import { startService, type Service } from './service.ts';
import { checkoutFiles, connect, GIT_BY_FILES, ofChat, request, standIn } from './stand-in.mts';
import { until } from './wait.mts';
import type { Settings } from './names.ts';

const WINDOWS = process.platform === 'win32';
/** The language servers of one test. */
let fakes: ServersHere;
/** What the service takes in place of each program it would start. */
const here = () => ({ processes: fakes.processes, worktrees: GIT_BY_FILES, runs: fakeGithub({}).runs });
const A = '0a1b2c3d-0000-4000-8000-00000000000a';
const B = '0a1b2c3d-0000-4000-8000-00000000000b';
const CODEX = { capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } }, clientInfo: { name: 'codex-mcp-client' } };
const TOOL = 'errors_since_edit';
const HEAD = 'New errors since your edit, from the TypeScript language server:';
const OLD = 'const old = BAD\n';
const HOUR = 60 * 60_000;
/** The check's own limit in a test that puts it on a mocked clock: less than what a language server gets for one answer. */
const LATE_MS = 60_000;

const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbe-')));
/** A connection to the service, as `connect` opens it. */
type Client = Awaited<ReturnType<typeof connect>>;
let at: Place, tools: string, home: string, repo: string, claude: Client, harness: ReturnType<typeof standIn>, service: Service|null, count = 0;

after(() => rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

/**
 * A test with a service, and a chat of Claude Code in a checkout. The check after an edit has an hour here, so a slow
 * machine's answer still counts. A test of a late one sets its own limit, or gives the one call `ms: 1` (GRIM-488).
 */
const test = (name: string, run: (t: TestContext) => unknown, settings: Partial<Settings> = {}) =>
  nodeTest(name, async t => {
    const before = process.env.CLAUDE_CONFIG_DIR;
    delete process.env.CLAUDE_CONFIG_DIR;
    const data = join(work, `data-${count++}`);
    at = { folder: data, address: WINDOWS ? `\\\\.\\pipe\\grimoire-brigade-edits-${process.pid}-${count}` : join(data, 's') };
    tools = join(data, 'tools');
    home = join(work, `home-${count}`);
    installFakes(tools);
    repo = checkoutFiles(join(work, `repo-${count}`));
    fakes = serversHere();
    write({ 'tsconfig.json': '{}' });
    harness = standIn();
    // Before the service starts: a mocked clearTimeout leaves a real timer set, which would keep this program alive.
    if (settings.errorsAfterEditMs === LATE_MS) mock.timers.enable({ apis: ['setTimeout'] });
    service = await startService({ place: at, version: VERSION, settings: { ...DEFAULTS, errorsAfterEditMs: HOUR, ...settings }, harnesses: new Map([['stand-in', harness]]), home, ...here() });
    try {
      claude = await connect(at, { folder: repo });
      await claude.ask('initialize', { capabilities: {}, clientInfo: { name: 'claude-code' } });
      await run(t);
    } finally {
      await service!.close();
      mock.timers.reset();
      if (before !== undefined) process.env.CLAUDE_CONFIG_DIR = before;
      await fakes.ended();
    }
  });

const path = (file: string) => join(repo, file);
function write(files: Record<string, string>) {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(path(file)), { recursive: true });
    writeFileSync(path(file), text);
  }
}
const log = () => (existsSync(join(tools, 'servers.log')) ? readFileSync(join(tools, 'servers.log'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : []);
const release = () => writeFileSync(join(tools, 'go'), '');
/** What a call answers while the language server is held. The deadline bounds a hang, which is how a call that waits for the server shows. */
async function unheld(call: Promise<any>) {
  let given: any;
  void call.then(answer => (given = { answer }));
  return (await until(() => given, 'an answer while the language server is held')).answer;
}
/** What a hook hands over, in any shape: some tests break it on purpose. */
type HookArgs = Partial<Record<'step' | 'session' | 'agent' | 'file' | 'cwd' | 'patch' | 'made' | 'ms', unknown>>;
const hook = async (who: Client, args: HookArgs, params: { _meta?: object } = {}) => (await who.ask('tools/call', { ...params, name: TOOL, arguments: args })).content;

/** The text that an app's hook adds, or undefined for an answer with nothing in it. */
function told(content: { text: string }[]) {
  if (content.length === 0) return undefined;
  assert.equal(content.length, 1);
  const { hookSpecificOutput } = JSON.parse(content[0].text);
  assert.equal(hookSpecificOutput.hookEventName, 'PostToolUse');
  return hookSpecificOutput.additionalContext;
}
const before = (file: string, more: HookArgs = {}) => hook(claude, { step: 'before', session: A, agent: '', file: path(file), ...more });
const afterwards = async (file: string, more: HookArgs = {}) => told(await hook(claude, { step: 'after', session: A, agent: '', file: path(file), ...more }));
/** An edit by Claude Code, with its two hooks. */
async function edit(file: string, text: string, more?: HookArgs) {
  assert.deepEqual(await before(file, more), []);
  write({ [file]: text });
  return afterwards(file, more);
}
const bad = (file: string, line: number, column = 13) => `${file}:${line}:${column} error: This is BAD. (1)`;
const said = (...lines: string[]) => [HEAD, ...lines].join('\n');

// Holds brigade-service C46.
test('claims 1 and 2: an edit that brings an error answers that one and no other, and one that brings none answers nothing', async () => {
  write({ 'a.ts': OLD });
  assert.equal(await edit('a.ts', `${OLD}const two = BAD\n`), said(bad('a.ts', 2)));
  assert.equal(await edit('a.ts', `${OLD}const two = BAD\nconst ok = 1\n`), undefined);
  assert.equal(await edit('a.ts', 'const ok = 1\n'), undefined);
  // Warnings are no errors.
  assert.equal(await edit('a.ts', 'const ok = LONG\n'), undefined);
});

test("claims 1 and 2: the same for Python, and in a project that the owner trusts, whose own TypeScript does not run", async () => {
  write({ 'pyproject.toml': '', 'a.py': 'x = BAD\n', 'a.ts': OLD });
  assert.equal(await edit('a.py', 'x = BAD\ny = BAD\n'), 'New errors since your edit, from the Python language server:\na.py:2:5 error: This is BAD. (fake)');
  assert.equal(await edit('a.py', 'x = BAD\ny = BAD\nz = 1\n'), undefined);
  const ran = join(work, `ran-${count}`);
  plantTypescript(join(repo, 'node_modules'), '7.0.2', { ran, scratch: work });
  const instead = "Answered by the service's TypeScript 6.0.3. The project has 7.0.2.";
  assert.equal(await edit('a.ts', `${OLD}const two = BAD\n`), said(bad('a.ts', 2), instead));
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, '.claude.json'), JSON.stringify({ projects: { [repo.replaceAll('\\', '/')]: { hasTrustDialogAccepted: true } } }));
  assert.equal(await edit('a.ts', `${OLD}const two = BAD\nconst three = BAD\n`), said(bad('a.ts', 3, 15), instead));
  assert.ok(!existsSync(ran));
  // A code tool's call runs it.
  assert.match(await claude.call('code_diagnostics', { file: 'a.ts' }), /\(7\)/);
  assert.ok(existsSync(ran));
});

test("claim 3: an old error is not told again when its line moved, when its line was edited, and when another file's change brought it", async () => {
  write({ 'a.ts': 'const old = BAD\n//needs shape\n', 'b.ts': 'export const shape = 1\n' });
  assert.equal(await edit('a.ts', '\n\nconst old = BAD\n//needs shape\n'), undefined);
  assert.equal(await edit('a.ts', 'const renamed = 1 + BAD\n//needs shape\n'), undefined);
  // Someone else takes away what the file needs, and the agent then edits the file.
  write({ 'b.ts': 'export const other = 1\n' });
  assert.equal(await edit('a.ts', 'const renamed = 1 + BAD\n//needs shape\nconst ok = 1\n'), undefined);
  assert.equal(await edit('a.ts', 'const renamed = 1 + BAD\n//needs shape\n//needs gone\n'), said('a.ts:3:9 error: This is BAD. (1)'));
});

nodeTest('claim 4: each old error is paired once, by its line first', () => {
  const one = (source: string, text = 'x') => ({ code: 1, text, source });
  const [same, moved, other] = [one('a'), one('b'), one('a', 'y')];
  assert.deepEqual(newProblems([same, moved], [one('a')]), [moved]);
  assert.deepEqual(newProblems([moved, same], [one('a')]), [moved]);
  assert.deepEqual(newProblems([same, same], [one('c')]), [same]);
  assert.deepEqual(newProblems([same, moved, other], [one('c'), one('a')]), [other]);
  assert.deepEqual(newProblems([], [one('a')]), []);
});

test('claim 5: after a check, and after one that was late or failed with the old text in place, the next answer is for the text on disk', async () => {
  const problems = async () => (await claude.call('code_diagnostics', { file: 'a.ts' })).split('\n').slice(1);
  write({ 'a.ts': OLD });
  await edit('a.ts', `const ok = 1\n${OLD}`);
  assert.deepEqual(await problems(), [bad('a.ts', 2)]);

  // Its old text is the slow one, so the time is up while that is in place.
  write({ 'a.ts': `SLOW\n${OLD}` });
  assert.equal(await late(() => edit('a.ts', `${OLD}const two = BAD\n`)), undefined);
  const next = problems();
  release();
  assert.deepEqual(await next, [bad('a.ts', 1), bad('a.ts', 2)]);

  // Here the file is away when its own text is to be put back, as it can be in a checkout of another branch.
  rmSync(join(tools, 'go'));
  write({ 'a.ts': 'SLOW\n', 'b.ts': '' });
  assert.equal(await late(() => edit('a.ts', OLD)), undefined);
  renameSync(path('a.ts'), path('away'));
  release();
  // The server takes one call at a time, so the text was to go back before this answer.
  assert.equal(await claude.call('code_diagnostics', { file: 'b.ts' }), 'b.ts has no problems.');
  renameSync(path('away'), path('a.ts'));
  assert.deepEqual(await problems(), [bad('a.ts', 1)]);

  // And here the server ends while it is in place.
  write({ 'a.ts': 'CRASH\n' });
  assert.equal(await edit('a.ts', OLD), undefined);
  assert.deepEqual(await problems(), [bad('a.ts', 1)]);
  assert.ok(!log().some(line => line.openedTwice));
}, { errorsAfterEditMs: LATE_MS });

// Holds brigade-service C79.
test('claim 6: what is not checked in time comes with the next edit of the chat, of that file or of another, and only once', async () => {
  write({ 'a.ts': OLD, 'b.ts': OLD, 'c.ts': 'const ok = 1\n' });
  await claude.call('code_diagnostics', { file: 'a.ts' });
  // The server answers for this text only after `release`, so an answer before it did not wait for the server.
  assert.equal(await late(() => edit('a.ts', `${OLD}SLOW\nconst two = BAD\n`)), undefined);
  release();
  // Of another file: its own errors first.
  assert.equal(await edit('b.ts', `${OLD}const two = BAD\n`), said(bad('b.ts', 2), bad('a.ts', 3)));
  assert.equal(await edit('b.ts', `${OLD}const two = BAD\nconst ok = 1\n`), undefined);

  // Of that file, where the next edit brings one more.
  rmSync(join(tools, 'go'));
  assert.equal(await late(() => edit('a.ts', `${OLD}SLOW\nconst two = BAD\nconst three = BAD\n`)), undefined);
  release();
  assert.equal(await edit('a.ts', `${OLD}const two = BAD\nconst three = BAD\nconst four = BAD\n`), said(bad('a.ts', 3, 15), bad('a.ts', 4, 14)));

  // One patch of two files, of which the second is late.
  rmSync(join(tools, 'go'));
  const codex = await codexChat();
  const patch = '*** Begin Patch\n*** Update File: b.ts\n@@\n*** Update File: c.ts\n@@\n*** End Patch\n';
  await codex(patch, 'before');
  write({ 'b.ts': 'const b = BAD\nconst two = BAD\nconst ok = 1\nconst new = BAD\n', 'c.ts': 'SLOW\nconst c = BAD\n' });
  assert.equal(await late(() => codex(patch)), said(bad(shown('b.ts'), 4)));
  release();
  await codex(patch.replace('*** Update File: c.ts\n@@\n', ''), 'before');
  write({ 'b.ts': 'const b = BAD\n' });
  assert.equal(await codex(patch.replace('*** Update File: c.ts\n@@\n', '')), said(bad(shown('c.ts'), 2, 11)));
}, { errorsAfterEditMs: LATE_MS });

/** In a test whose limit is LATE_MS: what `work` answers when the time is up as soon as the server holds back an answer it needs. The service runs in this process. */
async function late(work: () => Promise<any>) {
  const held = () => log().filter(line => line.held).length;
  const before = held();
  const answer = work();
  await until(() => held() > before, 'the server holds an answer back');
  mock.timers.tick(LATE_MS);
  return unheld(answer);
}

/** A chat in Codex, which calls as its hooks do: `_meta` has these two and no more. A path in its answers is a full one. */
async function codexChat(thread = A, session = A) {
  const codex = await connect(at, { folder: work });
  await codex.ask('initialize', CODEX);
  let token = 0;
  const call = async (patch: string, step = 'after') => told(await hook(codex, { step, session, cwd: repo, patch }, { _meta: { threadId: thread, progressToken: ++token } }));
  return Object.assign(call, { codex });
}
const shown = (file: string) => path(file).replaceAll('\\', '/');

test('claim 7: the call before an edit does not wait for a language server', async () => {
  write({ 'a.ts': 'SLOW\n' });
  const slow = claude.call('code_diagnostics', { file: 'a.ts' });
  // The server is held until `release`, and the check's own limit is an hour: a call that waited for either gets no answer here.
  assert.deepEqual(await unheld(before('a.ts')), []);
  release();
  await slow;
});

test('claim 7: the call before an edit starts the language server', async () => {
  write({ 'a.ts': OLD });
  await before('a.ts');
  await until(() => log().some(line => line.root), 'language server started');
  assert.equal(log().filter(line => line.root).length, 1);
});

test('claim 8: with no language server, one that ends, a path that is refused or a file of another language, the answer is nothing', async () => {
  const outside = join(work, `outside-${count}`);
  mkdirSync(outside);
  write({ 'a.ts': OLD, 'a.txt': 'x', 'other/a.py': 'x = 1\n' });
  assert.equal(await edit('a.ts', 'CRASH\n'), undefined);
  // That check failed, so its text is gone: what it had missed does not come later.
  write({ 'a.ts': 'const x = BAD\nconst y = BAD\n' });
  assert.equal(await edit('a.ts', 'const x = BAD\nconst y = BAD\nconst ok = 1\n'), undefined);
  assert.equal(await edit('a.txt', 'BAD'), undefined);
  // With no marker file of its language.
  assert.equal(await edit('other/a.py', 'x = BAD\n'), undefined);
  const more = { file: join(outside, 'a.ts') };
  writeFileSync(more.file, OLD);
  assert.deepEqual(await before('', more), []);
  writeFileSync(more.file, 'const x = BAD\nconst y = BAD\n');
  assert.equal(await afterwards('', more), undefined);
  for (const args of [undefined, {}, { step: 'after' }, { step: 'after', session: A, file: 3 }, { step: 'x', session: A, file: path('a.ts') }, { step: 'after', session: A, patch: 3 }]) assert.deepEqual(await hook(claude, args as HookArgs), [], JSON.stringify(args));
  rmSync(join(tools, 'node_modules'), { recursive: true });
  // A server that runs goes on without its files.
  await service!.close();
  service = await startService({ place: at, version: VERSION, settings: DEFAULTS, home, ...here() });
  claude = await connect(at, { folder: repo });
  assert.equal(await edit('a.ts', 'const x = BAD\n'), undefined);
});

for (const setting of ['languageServers', 'errorsAfterEdits'])
  nodeTest(`claim 8: with "${setting}": false in the settings file the answer is nothing, and no file is read`, async () => {
    const data = join(work, `off-${setting}`);
    const place = { folder: data, address: WINDOWS ? `\\\\.\\pipe\\grimoire-brigade-edits-${process.pid}-${setting}` : join(data, 's') };
    installFakes(join(data, 'tools'));
    writeFileSync(join(data, 'settings.json'), JSON.stringify({ [setting]: false }));
    fakes = serversHere();
    const off = checkoutFiles(join(work, `repo-${setting}`));
    const file = join(off, 'a.ts');
    writeFileSync(join(off, 'tsconfig.json'), '{}');
    writeFileSync(file, OLD);
    const service = await startService({ place, version: VERSION, settings: readSettings(data), home: join(work, 'none'), ...here() });
    const read: string[] = [];
    const { readFileSync: real } = fs;
    (fs as { readFileSync: unknown }).readFileSync = (path: string, ...rest: []) => (read.push(String(path)), real(path, ...rest));
    syncBuiltinESMExports();
    try {
      const who = await connect(place, { folder: off });
      assert.deepEqual(await hook(who, { step: 'before', session: A, file }), []);
      writeFileSync(file, `${OLD}const two = BAD\n`);
      assert.deepEqual(await hook(who, { step: 'after', session: A, file }), []);
      assert.ok(!read.includes(file));
    } finally {
      fs.readFileSync = real;
      syncBuiltinESMExports();
      await service!.close();
    }
  });

test('claim 9: a new file has all its errors told, and a patch of two changed files and a new one answers for the three', async () => {
  assert.equal(await edit('new.ts', 'const x = BAD\nconst y = BAD\n'), said(bad('new.ts', 1, 11), bad('new.ts', 2, 11)));
  write({ 'a.ts': OLD, 'lib/b.ts': OLD, 'gone.ts': OLD, 'from.ts': OLD });
  const codex = await codexChat();
  const patch = `*** Begin Patch\n*** Update File: a.ts\n@@\n+x\n*** Update File: ${path('lib/b.ts')}\r\n@@\n*** Add File: lib/c.ts\n+*** Add File: not.ts\n*** Delete File: gone.ts\n*** Update File: from.ts\n*** Move to: to.ts\n@@\n*** End Patch\n`;
  assert.equal(await codex(patch, 'before'), undefined);
  rmSync(path('gone.ts'));
  rmSync(path('from.ts'));
  write({ 'a.ts': `${OLD}const x = BAD\n`, 'lib/b.ts': `${OLD}const x = BAD\n`, 'lib/c.ts': 'const x = BAD\n', 'not.ts': 'const x = BAD\n', 'to.ts': `${OLD}const x = BAD\n` });
  assert.equal(await codex(patch), said(bad(shown('a.ts'), 2, 11), bad(shown('lib/b.ts'), 2, 11), bad(shown('lib/c.ts'), 1, 11)));
});

test('claim 10: after an edit that did not happen, what someone else then changes is not told at the next edit', async () => {
  write({ 'a.ts': 'const ok = 1\n', 'b.ts': 'const ok = 1\n' });
  await before('a.ts');
  // No hook after it comes: the owner refused it. Then a person edits the file.
  write({ 'a.ts': OLD });
  assert.equal(await edit('b.ts', 'const ok = 2\n'), undefined);
  assert.equal(await edit('a.ts', `${OLD}const ok = 1\n`), undefined);
});

test('claim 10: two chats, and a chat and its subagent, are each told of their own edits', async () => {
  write({ 'a.ts': OLD, 'b.ts': 'const ok = 1\n' });
  const others = [{ session: B }, { agent: 'sub' }];
  // Each has a file whose check is late, so it is open when another one edits.
  assert.equal(await late(() => edit('a.ts', `${OLD}SLOW\nconst two = BAD\n`)), undefined);
  release();
  for (const [n, more] of others.entries()) assert.equal(await edit('b.ts', `const b${n} = BAD\n`.repeat(n + 1), more), said(bad('b.ts', n + 1, 12)));
  assert.equal(await edit('b.ts', 'const ok = 1\n'), said(bad('a.ts', 3)));
  // A helper agent in Codex has its chat's session, and a thread of its own.
  const [chat, helper] = [await codexChat(), await codexChat(B, A)];
  const patch = (file: string) => `*** Update File: ${file}\n`;
  rmSync(join(tools, 'go'));
  await chat(patch('a.ts'), 'before');
  write({ 'a.ts': 'SLOW\nconst x = BAD\nconst y = BAD\nconst z = BAD\n' });
  assert.equal(await late(() => chat(patch('a.ts'))), undefined);
  release();
  await helper(patch('b.ts'), 'before');
  assert.equal(await helper(patch('b.ts')), undefined);
  await chat(patch('b.ts'), 'before');
  assert.match(await chat(patch('b.ts')), /a\.ts:/);
}, { errorsAfterEditMs: LATE_MS });

// --- Antigravity, whose hook starts the role `edited`

const MAIN = join(import.meta.dirname, 'main.ts');
const NAMES = new URL('./edited.ts', import.meta.url).href;

type MadeFields = { result?: string; error?: string };
/** What Antigravity gives a hook after one of its edits. */
const made = (name: string, args: object, result: string, more: MadeFields = {}) => ({ hookEventName: 'PostToolUse', conversationId: A, rootConversationId: A, cwd: repo, error: '', result, toolCall: { name, args }, ...more });
const MADE = (n: number) => `Made ${n} replacement${n === 1 ? '' : 's'} in a.ts starting at line 1 (+1/-1 lines).`;
const replaced = (file: string, target: string, replacement: string, more?: MadeFields) => made('edit_file', { Path: path(file), Target: target, Replacement: replacement }, MADE(1), more);
const written = (file: string, args: { Overwrite?: boolean; Append?: boolean } = {}, more: MadeFields = {}) => made('write_file', { Path: path(file), Content: 'x', ...args }, 'Created file.', more);

type Ran = { out: string; code: number | null };
/**
 * Runs the role in the test's own process, against the test's own place. Its clock stands an hour before its start, so that
 * its 2.5 seconds are not up on a slow machine.
 */
async function edited(input: string | object, place = at): Promise<string> {
  const output = new PassThrough();
  const cwd = process.cwd();
  // As `run` does for the program: the role starts in a folder that is in no checkout.
  process.chdir(work);
  try {
    await runEdited({ place, env: {}, input: Readable.from([typeof input === 'string' ? input : JSON.stringify(input)]), output, now: () => -HOUR });
  } finally {
    process.chdir(cwd);
  }
  return String(output.read());
}
/** Runs the role as the hook does, as a program. `first` is code that its process runs before it. */
function editedByHook(input: string | object, place = at, env: NodeJS.ProcessEnv = {}, first = '') {
  const code = `import { runEdited } from ${JSON.stringify(NAMES)}; ${first} await runEdited({ place: ${JSON.stringify(place)}, env: process.env }); process.exit(0);`;
  return run(['--input-type=module', '-e', code], input, env);
}
function run(args: string[], input: string | object, env: NodeJS.ProcessEnv = {}) {
  return new Promise<Ran>(done => {
    // The minute bounds a hang alone: a program ended by it has no exit code.
    const child = spawn(process.execPath, args, { timeout: 60_000, killSignal: 'SIGKILL', cwd: work, env: { ...process.env, GRIMOIRE_BRIGADE_MEMBER: undefined, ...env }, stdio: ['pipe', 'pipe', 'inherit'] });
    let out = '';
    child.stdout.on('data', text => (out += text));
    child.on('close', code => done({ out, code }));
    child.stdin.end(typeof input === 'string' ? input : JSON.stringify(input));
  });
}
const NOTHING = '{}';
/** The clock of `edited`, for the role as a program: its start is an hour ahead. */
const AHEAD = `performance.now = () => -${HOUR};`;
type Input = { result: string; [more: string]: unknown };
const overwritten = async (input: Input) => addedTo(input, await edited(input));
/** What the role's answer puts after the edit's own result, or undefined when it leaves that as it is. */
function addedTo(input: Input, out: string) {
  if (out === NOTHING) return undefined;
  const { overwriteResult, ...rest } = JSON.parse(out);
  assert.deepEqual(rest, {});
  assert.ok(overwriteResult.startsWith(`${input.result}\n\n`));
  return overwriteResult.slice(input.result.length + 2);
}

test('claims 11 and 12: in Antigravity the old text is undone where that is certain, and the result comes first, as it was', async () => {
  for (const end of ['\n', '\r\n']) {
    write({ 'a.ts': `const old = BAD${end}const two =${end}  BAD${end}` });
    assert.equal(await overwritten(replaced('a.ts', 'const two =\n  1', 'const two =\n  BAD')), said(bad(shown('a.ts'), 3, 3)));
  }
  // The same from the hook's own program, with its input, its output and its end.
  const hooked = replaced('a.ts', 'const two =\n  1', 'const two =\n  BAD');
  const { out, code } = await editedByHook(hooked, at, {}, AHEAD);
  assert.deepEqual([addedTo(hooked, out), code], [said(bad(shown('a.ts'), 3, 3)), 0]);
  // With a list of edits, each is undone.
  write({ 'b.ts': 'const x = BAD\nconst y = BAD\nconst z = BAD\n' });
  const Edits = [{ Target: 'y = 1', Replacement: 'y = BAD' }, { Target: 'z = 1', Replacement: 'z = BAD' }];
  assert.equal(await overwritten(made('edit_file', { Path: path('b.ts'), Edits }, MADE(2))), said(bad(shown('b.ts'), 2, 11), bad(shown('b.ts'), 3, 11)));
  // A new file. An overwrite has the same result, and says so in its arguments.
  write({ 'c.ts': 'const c = BAD\n' });
  assert.equal(await overwritten(written('c.ts')), said(bad(shown('c.ts'), 1, 11)));
  assert.equal(await overwritten(replaced('a.ts', 'x', 'const old')), undefined);
});

test('claims 11 and 12: the same with the two lines that the Antigravity app puts before a result', async () => {
  const app = <T extends { result: string }>(input: T) => ({ ...input, result: `Created At: 2026-12-04T17:23:57-05:00\nCompleted At: 2026-12-04T17:23:57-05:00\n${input.result}` });
  write({ 'a.ts': `${OLD}const two = BAD\n`, 'b.ts': 'const b = BAD\n' });
  assert.equal(await overwritten(app(replaced('a.ts', 'two = 1', 'two = BAD'))), said(bad(shown('a.ts'), 2)));
  assert.equal(await overwritten(app(written('b.ts'))), said(bad(shown('b.ts'), 1, 11)));
  // An edit that was not made has them too.
  write({ 'c.ts': 'const x = BAD\n' });
  for (const result of ['', 'Refused by the user.', 'Not made.\nMade 1 replacement in c.ts']) assert.equal(await edited(app(replaced('c.ts', 'x = 1', 'x = BAD', { result }))), NOTHING);
});

test('claim 11: an edit in Antigravity that was not made answers nothing', async () => {
  write({ 'a.ts': 'const x = BAD\n' });
  const failed = { result: '', error: 'target content not found in the file' };
  assert.equal(await edited(replaced('a.ts', 'x = 1', 'x = BAD', failed)), NOTHING);
  assert.equal(await edited(replaced('a.ts', 'x = 1', 'x = BAD', { result: 'Refused by the user.' })), NOTHING);
  assert.equal(await edited(written('a.ts', {}, failed)), NOTHING);
});

test('claim 11: where the old text is not certain, Antigravity gets a comparison with the last check, and with none it gets nothing', async () => {
  const uncertain = {
    'an edit that takes text away': (file: string) => replaced(file, 'gone', ''),
    'a replacement that is there twice': (file: string) => replaced(file, 'x', 'const'),
    'an overwrite': (file: string) => written(file, { Overwrite: true }),
    'an appended text': (file: string) => written(file, { Append: true }),
  };
  for (const [n, [name, input]] of Object.entries(uncertain).entries()) {
    const file = `f${n}.ts`;
    write({ [file]: 'const a = 1\nconst b = BAD\n' });
    assert.equal(await overwritten(input(file)), undefined, name);
    write({ [file]: 'const a = BAD\nconst b = BAD\n' });
    assert.equal(await overwritten(input(file)), said(bad(shown(file), 1, 11)), name);
    write({ [file]: 'const a = BAD\nconst b = BAD\nconst c = BAD\n' });
    assert.equal(await overwritten(input(file)), said(bad(shown(file), 3, 11)), name);
  }
});

test('claim 11: a late check in Antigravity keeps the old text, and another conversation is not told of it', async () => {
  write({ 'a.ts': 'SLOW\nconst x = BAD\n', 'b.ts': 'const ok = 1\n' });
  // The same call as the role's, with no time.
  const late = { step: 'after', session: A, file: path('a.ts'), made: { edits: [{ target: 'x = 1', replacement: 'x = BAD' }] }, ms: 1 };
  assert.deepEqual(await unheld(hook(claude, late)), []);
  release();
  assert.equal(await overwritten({ ...replaced('b.ts', 'ok = 2', 'ok = 1'), conversationId: B }), undefined);
  assert.equal(await overwritten(replaced('b.ts', 'ok = 2', 'ok = 1')), said(bad(shown('a.ts'), 2, 11)));
  assert.equal(await overwritten(replaced('b.ts', 'ok = 2', 'ok = 1')), undefined);
});

test("claim 11: the hook's own limit ends a late check, and a second edit of that file is told both errors", async () => {
  write({ 'a.ts': 'SLOW\nconst x = BAD\nconst y = BAD\n' });
  const made = { edits: [{ target: 'y = 1', replacement: 'y = BAD' }] };
  // The server is held until `release`, and the service's limit is an hour, so only the call's own `ms` can end this one.
  assert.deepEqual(await unheld(hook(claude, { step: 'after', session: B, file: path('a.ts'), made, ms: 1 })), []);
  release();
  write({ 'a.ts': 'SLOW\nconst x = BAD\nconst y = BAD\nconst z = BAD\n' });
  const [{ text }] = await hook(claude, { step: 'after', session: B, file: path('a.ts'), made: { edits: [{ target: 'z = 1', replacement: 'z = BAD' }] } });
  assert.equal(text, said(bad('a.ts', 3, 11), bad('a.ts', 4, 11)));
});

test('claim 12: with no service, a broken input and nothing new, the role answers {}, and its program exits with 0', async () => {
  write({ 'a.ts': 'const x = BAD\n' });
  const none = { folder: join(work, 'no-service'), address: WINDOWS ? `\\\\.\\pipe\\grimoire-brigade-none-${process.pid}` : join(work, 'no-service', 's') };
  for (const ran of [await edited(replaced('a.ts', 'x = 1', 'x = BAD'), none), await edited('{"result": '), await edited(''), await edited({}), await edited(made('edit_file', { Path: path('a.ts'), Edits: [null] }, MADE(1))), await edited(replaced('a.ts', 'x', 'const')), await edited(replaced('a.txt', 'x', 'const'))]) assert.equal(ran, NOTHING);
  assert.ok(!existsSync(none.folder));
  // The entry file has the role.
  const ran = await run([MAIN, 'edited'], 'not JSON');
  assert.deepEqual([ran.out, ran.code], [NOTHING, 0]);
});

// The role's process on a clock that stands still 100 ms after its start. Its one timer, the limit, leaves its wait in the
// file `limit`, and is up once the file `up` is there. The file `ended` says whether it was up when the process ended.
const STILL = `
  const { existsSync, writeFileSync } = await import('node:fs');
  const { until } = await import(${JSON.stringify(new URL('./wait.mts', import.meta.url).href)});
  let isUp = false;
  process.on('exit', () => writeFileSync('ended', isUp ? 'at its limit' : 'before its limit'));
  performance.now = () => 100;
  globalThis.setTimeout = (limit, ms) => {
    writeFileSync('limit', String(ms));
    void until(() => existsSync('up'), 'the limit is up').then(() => ((isUp = true), limit()));
  };`;

// Holds brigade-service C79.
nodeTest('claim 12: a service that does not answer is left after 2.5 seconds, and an older one is not asked to restart', async () => {
  const address = WINDOWS ? `\\\\.\\pipe\\grimoire-brigade-mute-${process.pid}` : join(work, 'mute');
  const lines: any[] = [];
  let answers = (message: any): object | undefined => (message.brigade === 'hello' ? { brigade: 'welcome', version: '0.0.1' } : undefined);
  const server = net.createServer(socket => {
    socket.on('error', () => {});
    socket.on('data', chunk => {
      for (const line of String(chunk).split('\n').filter(Boolean)) {
        const message = JSON.parse(line);
        lines.push(message);
        const answer = answers(message);
        if (answer) socket.write(`${JSON.stringify(answer)}\n`);
      }
    });
  });
  await new Promise<void>(done => server.listen(address, done));
  after(() => server.close());
  repo = work;
  const input = replaced('a.ts', 'x', 'y');
  let mute: Ran | undefined;
  void editedByHook(input, { folder: work, address }, { GRIMOIRE_BRIGADE_MEMBER: 'a-member' }, STILL).then(ran => (mute = ran));
  await until(() => lines.length === 3, 'the service is asked');
  // Of the 2.5 seconds 100 ms are gone, and the answer has 200 ms more to get here.
  assert.equal(readFileSync(join(work, 'limit'), 'utf8'), '2600');
  writeFileSync(join(work, 'up'), '');
  await until(() => mute, 'the role ends at its limit');
  assert.equal(readFileSync(join(work, 'ended'), 'utf8'), 'at its limit', 'it waits for the answer until then');
  rmSync(join(work, 'up'));
  assert.deepEqual([mute!.out, mute!.code], [NOTHING, 0]);
  assert.deepEqual(lines.map(({ brigade, method }) => brigade ?? method), ['hello', 'client', 'tools/call']);
  assert.deepEqual([lines[0].member, lines[1].ui], ['a-member', true]);
  assert.equal(lines[2].params.arguments.ms, 2400);
  // An older service has no such tool, and says so.
  answers = message => (message.brigade === 'hello' ? { brigade: 'welcome', version: '0.0.1' } : message.id ? { jsonrpc: '2.0', id: message.id, error: { code: -32602, message: 'The Brigade service has no such tool.' } } : undefined);
  // Its limit is never up here, so it is the refusal that ends the role.
  const older = await editedByHook(input, { folder: work, address }, {}, STILL);
  assert.deepEqual([older.out, older.code], [NOTHING, 0]);
});

test('claim 13: a network path is not opened by either step', async () => {
  const asked: string[] = [];
  const real = { ...fs };
  const names = ['readFileSync', 'openSync', 'statSync', 'lstatSync', 'existsSync', 'realpathSync'] as const;
  const noted = (call: Function) => (given: unknown, ...rest: unknown[]) => (asked.push(String(given)), call(given, ...rest));
  for (const name of names) (fs as any)[name] = Object.assign(noted(real[name]), (real[name] as any).native && { native: noted((real[name] as any).native) });
  syncBuiltinESMExports();
  try {
    const codex = await codexChat();
    for (const far of WINDOWS ? ['\\\\192.0.2.1\\share\\a.ts', '//192.0.2.1/share/a.ts'] : ['//192.0.2.1/share/a.ts']) {
      for (const step of ['before', 'after']) {
        assert.deepEqual(await hook(claude, { step, session: A, file: far }), []);
        assert.equal(await codex(`*** Update File: ${far}\n`, step), undefined);
        assert.deepEqual(await hook(codex.codex, { step, session: A, cwd: dirname(far), patch: '*** Update File: a.ts\n' }), []);
      }
      assert.deepEqual(await hook(claude, { step: 'after', session: A, file: far, made: { isNew: true } }), []);
    }
  } finally {
    Object.assign(fs, Object.fromEntries(names.map(name => [name, real[name]])));
    syncBuiltinESMExports();
  }
  // Elsewhere than on Windows, a folder that is spelled with two slashes is one of this machine.
  assert.deepEqual(asked.filter(one => /^[\\/]{2}192/.test(one)), []);
});

test("claim 14: a Codex hook's call answers a new error and leaves the chat's panel as it was", async () => {
  write({ 'a.ts': OLD });
  const codex = await codexChat();
  const ask = (name: string, args: object, params: { _meta?: object }) => codex.codex.ask('tools/call', { name, arguments: args, ...params });
  await ask('open_brigade', {}, ofChat(A));
  await ask('start', request({ folder: repo, name: 'worker' }), ofChat(A));
  const { id } = harness.members.get('worker')!;
  await codex('*** Update File: a.ts\n', 'before');
  write({ 'a.ts': `${OLD}const x = BAD\n` });
  assert.equal(await codex('*** Update File: a.ts\n'), said(bad(shown('a.ts'), 2, 11)));
  const stopped = await ask('panel_stop_member', { member: id }, { _meta: { thread_id: A, threadId: A } });
  assert.ok(!stopped.isError, JSON.stringify(stopped));
  assert.equal(harness.members.get('worker')!.stops, 1);
});

test('claim 15: the tool is in no list', async () => {
  const codex = await codexChat();
  const antigravity = await connect(at, { folder: repo });
  await antigravity.ask('initialize', { capabilities: { extensions: { 'com.google.antigravity/ui': {} } }, clientInfo: { name: 'antigravity' } });
  for (const who of [claude, codex.codex, antigravity]) assert.ok(!(await who.tools()).includes(TOOL));
});

test('claim 16: the whole answer has at most 10 errors with 300 characters each, and says what it leaves out', async () => {
  write({ 'a.ts': '', 'b.ts': '', 'c.ts': '' });
  const codex = await codexChat();
  const patch = ['a.ts', 'b.ts', 'c.ts'].map(file => `*** Update File: ${file}\n`).join('');
  await codex(patch, 'before');
  const long = `BAD //says ${'x'.repeat(400)}\n`;
  write({ 'a.ts': long.repeat(8), 'b.ts': long.repeat(5), 'c.ts': long });
  const lines = (await codex(patch)).split('\n');
  assert.deepEqual([lines.length, lines[0], lines.at(-1)], [12, HEAD, `4 more, in ${shown('b.ts')} and ${shown('c.ts')}. code_diagnostics lists them.`]);
  assert.equal(lines[1], `${shown('a.ts')}:1:1 error: ${'x'.repeat(300)} (1)`);
  assert.equal(lines[10], `${shown('b.ts')}:2:1 error: ${'x'.repeat(300)} (1)`);
});
