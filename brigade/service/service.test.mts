// The Brigade service and its shim (docs/spec/brigade-service/03-modules.md), driven
// at their seams: a shim process's standard input and output, and the
// service's pipe. It also calls the few functions a shim process can't show: the
// start of a service with a harness, and the rules for names, versions, settings
// and places. The members and the steering tools are in members.test.mts.
// The claim numbers are spec 0017's, which Git keeps (docs/spec/README.md).
//
// Every test has a data folder and a pipe of its own, so none reaches a real
// service. The service a shim starts outlives the shim, so the end of each test
// ends its own.

import { after, afterEach, test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createInterface } from 'node:readline';
import { PassThrough } from 'node:stream';
import { recordsFolder } from '../dispatch.ts';
import { NAME_REASONS, NOT_MAIN } from '../start.ts';
import type { Clock } from './clock.ts';
import { copyPrint, isNewer, newerCopy } from './copies.ts';
import { DEFAULTS, isTestCopy, ownPlace, pipeAddress, readSettings, VERSION } from './names.ts';
import { nodePorts, ownConfig } from './ports.ts';
import { askSystem, run, runningAs } from './processes.ts';
import { HANG_MS, comes, cutShort, isRunning, shortTmp, until as wait, untilEnded } from './wait.mts';
import { logEnds, startService } from './service.ts';
import { ownOptions, runShim } from './shim.ts';
import { SCRIPT, startApart } from './start-apart.ts';
import { createHmac } from 'node:crypto';
import { keyOf, keyTagOf, nextRenewSecret, renewMessage, renewSecretOf } from '../pane-key.ts';
import { checkout, connect, request, standIn, whyOf } from './stand-in.mts';
import { TURNS_MS } from './members.ts';
import { onLines, send } from './wire.ts';
import { INBOX_SAYS, nextOf, REFUSALS, RESTART_SAYS } from './words.ts';
import type { Place } from './names.ts';
import type { StartFields } from './stand-in.mts';

const HERE = import.meta.dirname;
// A lead's status with no members names its Brigade id first (brigade-service C47).
const NO_MEMBERS = /^You are Brigade lead [0-9a-f]{32}\.(?: Other live leads: [^\n]*\.)? No members\.$/;
const SHIM = new URL('./shim.ts', import.meta.url).href;
const WINDOWS = process.platform === 'win32';
const TOOLS = [
  'start', 'send', 'interrupt', 'pause', 'read', 'wait', 'status', 'view', 'stop', 'answer', 'take_over', 'join_as_lead', 'rejoin', 'admit', 'voice_room', 'report', 'resume',
  'code_diagnostics', 'code_references', 'code_symbol', 'code_find', 'code_rename', 'code_fix', 'code_move', 'install_language_server', 'restart',
  'skill_page_open', 'skill_page_read', 'skill_page_act', 'skill_page_wait', 'skill_page_close',
];

// For the tests that wait for a service to end: one that never does fails them.
// Past HANG_MS, so that a wait that hangs fails by its name before the test is ended.
const LIMIT = { timeout: 120000 };
// Far off, so that no slow machine meets it. The end of each test ends its services.
const IDLE_MS = 2 * 60_000;
const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbs-')));
// The home folder of the copies of the plugin below. Its path is short, because a socket's is at most 103 bytes on macOS.
const home = realpathSync.native(mkdtempSync(join(shortTmp(), 'gbh-')));
const homePlaces: Place[] = [];
/** The places that the test under way made: no test uses another's. */
let made: Pick<Place, 'address'>[] = [];
const shims = new Set<ChildProcess>();
let places = 0;

const waitFor = (what: string, holds: () => unknown) => wait(holds, what);

function place() {
  const folder = join(work, String(places++));
  const address = WINDOWS ? `\\\\.\\pipe\\grimoire-brigade-test-${process.pid}-${places}` : join(folder, 's');
  mkdirSync(folder);
  writeFileSync(join(folder, 'settings.json'), JSON.stringify({ idleExitMinutes: IDLE_MS / 60000 }));
  made.push({ address });
  return { folder, address };
}

const answers = ({ address }: Pick<Place, 'address'>) =>
  new Promise(done => {
    const socket = net.connect(address, () => done(true));
    socket.on('connect', () => socket.destroy());
    socket.on('error', () => done(false));
  });

/** Whether the service there takes a connection and answers a call on it. A pipe alone can take one for a program that was just killed. */
async function serves(at: Place) {
  const client = await connect(at, { folder: work });
  const tools = await client.tools();
  await client.close();
  return tools.length > 0;
}

/** Ends the service there, if one is, as a newer copy does. */
async function endService(at: Pick<Place, 'address'>, what: string) {
  if (!(await answers(at))) return;
  (await connect(at, { folder: work, version: '9999.0.0' })).restart();
  await waitFor(what, async () => !(await answers(at)));
}

/** The system's lines of its node and, on Windows, PowerShell processes: each a pid and a command line. */
function processLines() {
  const [file, ...args] = WINDOWS
    ? [POWERSHELL, '-NoProfile', '-NonInteractive', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='node.exe' or Name='powershell.exe'\" | ForEach-Object { '' + $_.ProcessId + ' ' + $_.CommandLine }"]
    : ['ps', '-A', '-ww', '-o', 'pid=,args='];
  const { stdout } = spawnSync(file, args, { encoding: 'utf8', timeout: HANG_MS, maxBuffer: 1e8, windowsHide: true });
  return stdout.split(/\r?\n/);
}

/** The lines of the Brigade processes of that folder, by their role: each launcher and each service. */
function processesOf({ folder }: Pick<Place, 'folder'>, roles = 'service', lines = processLines()) {
  const role = new RegExp(`main\\.ts"?\\s+"?(?:${roles})\\b`);
  return lines.filter(line => role.test(line) && line.includes(folder));
}

/** The pid of the service process of that folder, as the system lists it. */
function pidOf(at: Place) {
  const [found, ...more] = processesOf(at);
  assert.ok(found && more.length === 0, `one service runs for ${at.folder}: ${[found, ...more].join('; ')}`);
  return Number(found.trim().split(/\s+/)[0]);
}

/** A line of the script that has Windows start a service apart (./start-apart.ts). Its PowerShell's command line holds it, and no folder. */
const STARTS_APART = SCRIPT.split('\n').find(line => line.includes('Win32_ProcessStartup'));

/**
 * Waits until the launches that raced for that folder's pipe have settled: one service runs, and no launcher or other
 * service is left. A service still starting takes the pipe the moment the one there ends, so a restart sent before then
 * can end one service and leave the next one serving (GRIM-557). On Windows a launcher hands the start to PowerShell
 * and may end before the service exists, and that PowerShell names no folder, so any start still in PowerShell is a
 * launch that has not settled.
 */
const settled = (at: Place, what: string) =>
  waitFor(what, () => {
    const lines = processLines();
    return processesOf(at, 'service|launch', lines).length === 1 && !lines.some(line => line.includes(STARTS_APART!));
  });

// A shim in a process of its own, as a harness runs one, and off Windows in a
// process group of its own, so that a test can kill the group.
function shim(at: Place, options: Partial<Parameters<typeof runShim>[0]> = {}, env = process.env) {
  const given = { place: at, ...options };
  const code = `import { runShim } from ${JSON.stringify(SHIM)}; await runShim(${JSON.stringify(given)}); process.exit(0);`;
  return shimOf(['--input-type=module', '-e', code], env);
}

/** What a pane asks the service for, beside the status. */
type PaneAsk = { key?: true; waiting?: true; renew?: { nonce: string; mac: string } };
type Client = Awaited<ReturnType<typeof connect>>;
type Shim = ReturnType<typeof shimOf>;
function shimOf(args: string[], env: NodeJS.ProcessEnv, cwd = work) {
  const child = spawn(process.execPath, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], detached: !WINDOWS });
  shims.add(child);
  const waiting = new Map<number, (message: any) => void>();
  /** Every line the shim wrote to the harness, and what it wrote to standard error. */
  const out: string[] = [];
  let err = '';
  child.stderr.on('data', chunk => {
    err += chunk;
    process.stderr.write(chunk);
  });
  let id = 0;
  createInterface({ input: child.stdout }).on('line', line => {
    out.push(line);
    const message = JSON.parse(line);
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
  });
  const ask = (method: string, params: object = {}) => {
    const mine = ++id;
    const answer = new Promise<any>(done => waiting.set(mine, done));
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: mine, method, params })}\n`);
    return comes(answer, `the answer to ${method}`);
  };
  return {
    child,
    ask,
    out,
    err: () => err,
    open: (capabilities = {}, name = 'test') => ask('initialize', { protocolVersion: '2025-06-18', capabilities, clientInfo: { name, version: '0' } }),
    close: () => new Promise(done => (child.once('exit', done), child.stdin.end())),
  };
}

// A service outlives the shim that started it, at about 70 MB each. Left to the end of the file, they held 1 GB together (GRIM-730).
afterEach(async () => {
  const ending = made;
  made = [];
  for (const child of shims) child.kill();
  shims.clear();
  for (const at of ending) await endService(at, 'the service of the test has ended');
});

// Again, for a service that was still starting when its test ended.
after(async () => {
  for (let i = 0; i < places; i++) {
    const folder = join(work, String(i));
    const address = WINDOWS ? `\\\\.\\pipe\\grimoire-brigade-test-${process.pid}-${i + 1}` : join(folder, 's');
    await endService({ address }, `service ${i} has ended`);
  }
  for (const at of homePlaces) await endService(at, 'the service of a copy has ended');
  rmSync(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

// Holds brigade-service C1.
test('claim 1: a shim with no service running starts one, and a lead lists twenty-one tools', async () => {
  const at = place();
  assert.equal(await answers(at), false);
  const lead = shim(at);

  const { result } = await lead.open();
  assert.equal(result.serverInfo.name, 'grimoire-brigade');
  assert.equal(result.serverInfo.version, JSON.parse(readFileSync(join(HERE, '..', '..', '.claude-plugin', 'plugin.json'), 'utf8')).version);
  assert.equal(await answers(at), true);

  const listed = await lead.ask('tools/list');
  assert.deepEqual(listed.result.tools.map((t: { name: string }) => t.name), TOOLS);
  assert.ok((await lead.ask('tools/call', { name: 'other', arguments: {} })).error);
  // The service as it ships starts Claude Code members: this start gets as far as its folder.
  const start = await lead.ask('tools/call', { name: 'start', arguments: request({ harness: 'claude-code', folder: work }) });
  assert.equal(whyOf(start.result.content[0].text), `Refused: ${NOT_MAIN}.`);
  await lead.close();
});

// Holds brigade-service C1.
test('claim 2: two shims at once both reach a service, and of services started at once one holds the pipe', async () => {
  const at = place();
  const pair = [shim(at), shim(at)];
  for (const { result } of await Promise.all(pair.map(s => s.open()))) assert.equal(result.serverInfo.version, VERSION);
  await Promise.all(pair.map(s => s.close()));

  for (let round = 0; round < 5; round++) {
    const at = place();
    // What a service killed in the middle leaves behind where the pipe is a file.
    if (!WINDOWS) leaveStaleSocket(at.address);
    const started = await Promise.all([1, 2, 3, 4].map(() => startService({ place: at, version: VERSION, settings: DEFAULTS })));
    const holders = started.filter(Boolean);
    assert.equal(holders.length, 1);
    assert.equal(await answers(at), true);
    await holders[0]!.close();
  }
});

function leaveStaleSocket(address: string) {
  const code = `require('node:net').createServer().listen(${JSON.stringify(address)}, () => process.kill(process.pid, 'SIGKILL'))`;
  spawnSync(process.execPath, ['-e', code], { timeout: 60_000 });
  assert.equal(existsSync(address), true);
}

// A copy of the plugin's code, as an app or a person keeps one. `git` is what its root has under that name.
function copyOf(root: string, git?: 'folder' | 'file') {
  const own = join(import.meta.dirname, '..', '..');
  for (const part of ['brigade', '.claude-plugin', '.codex-plugin']) cpSync(join(own, part), join(root, part), { recursive: true });
  if (git === 'folder') mkdirSync(join(root, '.git'));
  if (git === 'file') writeFileSync(join(root, '.git'), 'gitdir: elsewhere');
  return root;
}

// Holds brigade-service C2.
test('claim 2: every installed copy starts and shares one service, and each test copy starts its own', LIMIT, async () => {
  const copies = {
    desktop: copyOf(join(home, 'AppData', 'Roaming', 'Claude', 'rpm', 'a', 'b', 'plugin_1')),
    cli: copyOf(join(home, '.claude', 'plugins', 'cache', 'm', 'grimoire', '1')),
    antigravity: copyOf(join(home, '.gemini', 'config', 'plugins', 'grimoire'), 'folder'),
    codex: copyOf(join(home, '.codex', 'plugins', 'cache', 'm', 'grimoire', '1'), 'folder'),
    checkout: copyOf(join(home, 'src', 'grimoire'), 'folder'),
    worktree: copyOf(join(home, 'src', 'grimoire', '.claude', 'worktrees', 'w'), 'file'),
  };
  // A home folder kept in git makes no copy a test copy.
  mkdirSync(join(home, '.git'));
  const owners = ['desktop', 'checkout', 'worktree'].map(name => ownPlace(copies[name as keyof typeof copies], home));
  assert.equal(owners[0].folder, join(home, '.grimoire', 'brigade-service'));
  for (const { folder } of owners) {
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'settings.json'), JSON.stringify({ idleExitMinutes: IDLE_MS / 60000 }));
  }
  homePlaces.push(...owners);
  made.push(...owners);

  // Each copy's own entry file, all at once. The service that takes the call logs it in its data folder.
  // No copy is a member's: another test file of the same process can have set an id.
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: undefined, CODEX_HOME: undefined, GRIMOIRE_BRIGADE_MEMBER: undefined };
  await Promise.all(Object.entries(copies).map(async ([name, root]) => {
    const lead = shimOf([join(root, 'brigade', 'service', 'main.ts')], env);
    assert.equal((await lead.open()).result?.serverInfo.version, VERSION, name);
    const { result } = await lead.ask('tools/call', { name: 'start', arguments: request({ harness: 'claude-code', folder: work, repository: `from-${name}/repo` }) });
    assert.equal(whyOf(result?.content[0].text), `Refused: ${NOT_MAIN}.`, name);
    await lead.close();
  }));
  const callers = ({ folder }: Place) => [...readFileSync(join(folder, 'start.log'), 'utf8').matchAll(/from-(\w+)/g)].map(found => found[1]).sort();
  assert.deepEqual(owners.map(callers), [['antigravity', 'cli', 'codex', 'desktop'], ['checkout'], ['worktree']]);

  // As Codex starts it, with no service running: by its registration, in the plugin's folder, with a short environment.
  // Each copy launched a service, so the ones that lost the race end first (GRIM-557).
  await settled(owners[0], 'one service runs for the shared folder, and no other is starting');
  await endService(owners[0], 'the shared service has ended');
  const { command, args, cwd, env_vars: passed } = JSON.parse(readFileSync(join(copies.codex, '.codex-plugin', 'mcp.json'), 'utf8')).mcpServers['brigade-lead'];
  assert.deepEqual([command, passed.includes('GRIMOIRE_BRIGADE_MEMBER')], ['node', true]);
  const short = Object.fromEntries(['PATH', 'SystemRoot', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', ...(env.GRIMOIRE_DEPS_DIR ? ['GRIMOIRE_DEPS_DIR'] : []), ...passed].map((name: string) => [name, env[name] ?? (name === 'GRIMOIRE_BRIGADE_MEMBER' ? undefined : process.env[name])]));
  const chat = shimOf(args, short, join(copies.codex, cwd));
  assert.equal((await chat.open()).result?.serverInfo.version, VERSION);
  // A call with none of Codex's marks is refused, so the registration made it Codex's.
  assert.equal(whyOf((await chat.ask('tools/call', { name: 'status', arguments: {} })).result.content[0].text), `Refused: ${REFUSALS.codexForm}.`);
  await chat.close();
});

test('S3.2: a test copy has one place by whichever link it is reached, and the pane reads that place', () => {
  const root = join(work, 'linked-copy');
  mkdirSync(join(root, '.git'), { recursive: true });
  symlinkSync(root, join(work, 'link'), 'junction');
  const own = ownPlace(root, home);
  const installed = ownPlace(join(work, 'none'), home);
  assert.deepEqual(ownPlace(join(work, 'link'), home), own);
  assert.notEqual(own.address, installed.address);
  const records = (testRoot?: string) => recordsFolder(join(home, '.claude'), { profile: home, home }, testRoot);
  assert.deepEqual([records(root), records()], [join(own.folder, 'records'), join(installed.folder, 'records')]);
});

test('brigade-service C2: a copy with a .git at its root, outside the folders where Antigravity and Codex install plugins, is a test copy', () => {
  const at = (...path: string[]) => join(work, 'copies-0039', ...path);
  const copies = {
    // Claude Code's installed copy keeps no .git; Antigravity's and Codex's do.
    cli: [at('home', '.claude', 'plugins', 'cache', 'm', 'grimoire', '1'), false, false],
    antigravity: [at('home', '.gemini', 'config', 'plugins', 'grimoire'), true, false],
    codex: [at('home', '.codex', 'plugins', 'cache', 'm', 'grimoire', '1'), true, false],
    unpacked: [at('home', 'unpacked'), false, false],
    checkout: [at('home', 'src', 'grimoire'), true, true],
    worktree: [at('home', 'src', 'grimoire', '.claude', 'worktrees', 'w'), true, true],
  } satisfies Record<string, [string, boolean, boolean]>;
  for (const [root, git] of Object.values(copies)) mkdirSync(git ? join(root, '.git') : root, { recursive: true });
  for (const [name, [root, , isTest]] of Object.entries(copies)) assert.equal(isTestCopy(root, at('home')), isTest, name);
});

test('S3.3 and S3.5: the entry file takes the member id from its flag, and with none from its environment', () => {
  const member = (args: string[], given?: string) => ownOptions(args, { GRIMOIRE_BRIGADE_MEMBER: given }).member;
  assert.deepEqual([member([]), member(['--member=a1=b'])], [undefined, 'a1=b']);
  assert.deepEqual([member([], 'a1'), member(['--member=a1'], 'b2')], ['a1', 'a1']);
});

test('S3.3: the shim sends its launch folder and member id once, then each message as it came, and answers for a service that is cut off', async () => {
  const at = place();
  const seen: string[] = [];
  const server = net.createServer(socket => {
    socket.on('error', () => {});
    createInterface({ input: socket }).on('line', line => {
      seen.push(line);
      const { id, brigade, method } = JSON.parse(line);
      if (method === 'cut') return socket.end(`${JSON.stringify({ brigade: 'bye', was: 'c-0123456789abcdef' })}\n`);
      socket.write(`${JSON.stringify(brigade ? { brigade: 'welcome', version: VERSION } : { jsonrpc: '2.0', id, result: {} })}\n`);
    });
  });
  await new Promise<void>(done => server.listen(at.address, done));
  const member = shim(at, { member: 'abc123' });
  await member.ask('tools/list', { odd: 'é' });
  await member.ask('ping');
  // The build is the print of the shim's own copy (GRIM-300).
  assert.deepEqual(JSON.parse(seen[0]), { brigade: 'hello', version: VERSION, folder: work, paneKey: 1, renews: 1, member: 'abc123', build: copyPrint(join(HERE, '..')) });
  const spaced = '{ "method":"notifications/x",   "jsonrpc" : "2.0" }';
  member.child.stdin.write(`${spaced}\n`);
  await waitFor('the last message arrives', () => seen.length === 4);
  assert.deepEqual(seen.slice(1), [
    '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{"odd":"é"}}',
    '{"jsonrpc":"2.0","id":2,"method":"ping","params":{}}',
    spaced,
  ]);
  assert.match((await member.ask('cut')).error.message, /ended before it answered/);
  assert.deepEqual((await member.ask('ping')).result, {});
  // The next service hears that one served this session before, so it gives no pane's key (brigade-service C29).
  assert.deepEqual(seen.filter(line => line.includes('"hello"')).map(line => JSON.parse(line).again), [undefined, true]);
  // And it names the connection the service before knew it by (brigade-service C194).
  assert.deepEqual(seen.filter(line => line.includes('"hello"')).map(line => JSON.parse(line).was), [undefined, 'c-0123456789abcdef']);
  await member.close();
  await new Promise(done => server.close(done));
});

// Holds brigade-service C3.
test('S3.12: the service outlives the shim that started it, when the whole process tree is killed', async () => {
  const at = place();
  const lead = shim(at);
  await lead.open();
  const pid = pidOf(at);
  const gone = new Promise(done => lead.child.once('exit', done));
  if (WINDOWS) execFileSync('taskkill', ['/PID', String(lead.child.pid), '/T', '/F'], { stdio: 'ignore', timeout: HANG_MS });
  else process.kill(-lead.child.pid!, 'SIGKILL');
  await gone;
  // It answers, stays, and answers again.
  assert.equal(await serves(at), true);
  assert.ok(isRunning(pid));
  assert.equal(await serves(at), true);
  // Linux and macOS never ask Windows, so no start there falls back.
  if (!WINDOWS) assert.deepEqual(fellBack(at), []);
});

test('claim 29: a service process ends by itself after the idle time that its folder sets', async t => {
  const at = place();
  writeFileSync(join(at.folder, 'settings.json'), JSON.stringify({ idleExitMinutes: 0.001 }));
  // No shim, as one could come after so short a time: nobody connects, and nothing but that time ends it.
  const child = spawn(process.execPath, [MAIN, 'service', at.folder, at.address], { cwd: at.folder, stdio: 'ignore', windowsHide: true });
  t.after(() => child.kill('SIGKILL'));
  const code = await comes(new Promise(done => child.once('exit', done)), 'the idle service has ended');
  assert.equal(code, 0);
});

// Holds brigade-service C3.
test('claim 29: the service exits when idle, and a connection or a live member keeps it', LIMIT, async t => {
  const at = place();
  const harness = standIn();
  const folder = checkout(join(work, 'idle'));
  // Before the service starts: a mocked clearTimeout leaves a real timer set, and the idle one would keep this program for ten minutes.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const service = await startService({ place: at, version: VERSION, settings: DEFAULTS, harnesses: new Map([['stand-in', harness]]) });
  let ended: unknown;
  service!.done.then(why => (ended = why));

  const idle = () => t.mock.timers.tick(DEFAULTS.idleExitMs);

  const lead = await connect(at, { folder: work });
  idle();
  assert.equal(await serves(at), true);
  assert.equal(ended, undefined, 'a connection keeps it');

  await lead.call('start', request({ folder, name: 'idler' }));
  await lead.close();
  // The second look is at a service that knows that nobody is connected.
  for (let looks = 0; looks < 2; looks++) {
    idle();
    assert.equal(await serves(at), true);
  }
  assert.equal(ended, undefined, 'a live member keeps it');

  harness.members.get('idler')!.events.state('done');
  // Its time starts once the last connection's end has reached it.
  await waitFor('the service ends', () => (idle(), ended));
  assert.equal(ended, 'idle');
  assert.equal(await answers(at), false);
});

test('claim 29 and S3.11: each limit has its default unless the settings file gives another that can be used', () => {
  const { folder } = place();
  const settings = join(folder, 'settings.json');
  const defaults = { idleExitMs: 600000, maxDepth: 2, maxHeld: 20, maxWakesPerHour: 30, agents: {}, languageServers: true, errorsAfterEdits: true, errorsAfterEditMs: 2500, languageServerIdleMs: 900000, maxLanguageServers: 6, nativeServerIdleMs: 120000, installMs: 300000, answerMs: 300000, passMs: 86400000, phonePort: 47613 };
  assert.deepEqual(readSettings(folder), { ...defaults, idleExitMs: IDLE_MS });
  writeFileSync(settings, '{"maxDepth":3,"maxMembers":1,"maxHeld":5,"maxWakesPerHour":4,"phonePort":50123}');
  assert.deepEqual(readSettings(folder), { ...defaults, maxDepth: 3, maxHeld: 5, maxWakesPerHour: 4, phonePort: 50123 });
  for (const text of ['{"phonePort":80}', '{"phonePort":70000}', '{"phonePort":"47614"}', '{"phonePort":47613.5}', '{"idleExitMinutes":0}', '{"idleExitMinutes":"5"}', '{"idleExitMinutes":1e9}', '{"maxDepth":0,"maxMembers":1.5,"maxHeld":"9"}', '[]', 'null', '{']) {
    writeFileSync(settings, text);
    assert.deepEqual(readSettings(folder), defaults, text);
  }
  rmSync(settings);
  assert.deepEqual(readSettings(folder), defaults);
});

// Holds brigade-service C4.
test('claim 30: a newer shim gets a restarted service of its version when no member lives, and an older shim is still served', LIMIT, async () => {
  const at = place();
  const old = await startService({ place: at, version: '0.0.2', settings: DEFAULTS });
  const older = shim(at, { version: '0.0.1' });
  assert.equal((await older.open()).result.serverInfo.version, '0.0.2');

  const newer = shim(at);
  assert.equal((await newer.open()).result.serverInfo.version, VERSION);
  assert.equal(await old!.done, 'restart');

  // The older shim was cut off by the restart. Its next call reaches the new service.
  assert.deepEqual((await older.ask('tools/list')).result.tools.map((t: { name: string }) => t.name), TOOLS);
  assert.equal((await older.open()).result.serverInfo.version, VERSION);
  await Promise.all([older.close(), newer.close()]);
});

test('GRIM-273: a copy\'s print changes with what a file of it says, and not with a file written again the same', () => {
  const copy = join(work, `copy-${places++}`);
  mkdirSync(join(copy, 'voice'), { recursive: true });
  writeFileSync(join(copy, 'service.ts'), 'one');
  writeFileSync(join(copy, 'voice', 'phone.js'), 'two');
  writeFileSync(join(copy, 'voice', 'phone.test.mts'), 'a test');
  const first = copyPrint(copy);
  writeFileSync(join(copy, 'voice', 'phone.js'), 'two');
  assert.equal(copyPrint(copy), first, 'the same words, written again');
  writeFileSync(join(copy, 'voice', 'phone.test.mts'), 'another test');
  assert.equal(copyPrint(copy), first, 'a test is no part of what the service runs');
  mkdirSync(join(copy, 'node_modules', 'pkg'), { recursive: true });
  writeFileSync(join(copy, 'node_modules', 'pkg', 'index.js'), 'installed');
  assert.equal(copyPrint(copy), first, 'installed packages are no part of the copy');
  writeFileSync(join(copy, 'voice', 'phone.js'), 'three');
  const changed = copyPrint(copy);
  assert.notEqual(changed, first);
  renameSync(join(copy, 'voice', 'phone.js'), join(copy, 'voice', 'page.js'));
  assert.notEqual(copyPrint(copy), changed, 'a file moved is a change');
});

// Holds brigade-service C4.
test('GRIM-273: a service whose own copy changed on disk at the same version says a restart waits, and ends for it once no member lives', LIMIT, async t => {
  // The looks run on the test's own clock, set before the service starts (GRIM-529).
  t.mock.timers.enable({ apis: ['setInterval'] });
  const LOOK_MS = 1000;
  const look = (times: number) => {
    for (let n = 0; n < times; n++) t.mock.timers.tick(LOOK_MS);
  };
  const at = place();
  const harness = standIn();
  // The print the service reads: as started, unread, changing at every look, or rewritten and still.
  let print = 'as started';
  let looks = 0;
  const read = () => {
    looks++;
    if (print === 'unread') throw new Error('a file is held');
    return print === 'changing' ? `changing ${looks}` : print;
  };
  const old = await startService({ place: at, version: '0.0.2', settings: DEFAULTS, harnesses: new Map([['stand-in', harness]]), copy: { print: read, lookMs: LOOK_MS } });
  const lead = await connect(at, { folder: work });
  await lead.call('start', request({ folder: checkout(join(work, 'copy-waits')), name: 'keeper' }));
  const same = /, and no newer copy of the plugin has asked it to restart\. A restart starts the same copy again\./;
  look(5);
  assert.ok(looks >= 6, 'the mocked clock moves the looks: one read at the start, and one at each look');
  assert.match(await lead.call('restart'), same);
  // A print that can't be read, and one that has not held still, change nothing.
  for (const state of ['unread', 'changing']) {
    print = state;
    look(4);
    assert.match(await lead.call('restart'), same, state);
  }

  print = 'rewritten';
  look(2);
  await waitFor('the restart waits', async () => /^The Brigade service is version 0\.0\.2, and a newer copy is installed\. Nothing restarts until you call restart again with confirm yes\. It ends these members: keeper\./.test(await lead.call('restart')));
  assert.ok(await answers(at), 'it serves while a member lives');
  const beside = shim(at, { version: '0.0.2' });
  assert.match((await beside.open()).result.instructions, /A newer copy of the Brigade service is installed, and this one, 0\.0\.2, goes on serving: its restart waits until no member is live\./);
  await lead.call('stop', { member: 'keeper' });
  assert.equal(await old!.done, 'copy');
  assert.ok(lead.told.includes('bye'), 'its connections are told it ends for a restart');
  await beside.close();
});

// Holds brigade-service C5, brigade-service C115.
test('GRIM-300: a lead whose copy is another build of the running version restarts the service from its copy, on confirm', LIMIT, async () => {
  const at = place();
  const running = 'a'.repeat(64);
  const other = 'b'.repeat(64);
  const old = await startService({ place: at, version: '0.0.2', settings: DEFAULTS, copy: { print: () => running } });
  const restart = async (session: Shim, args: { confirm?: string } = {}): Promise<string> => whyOf((await session.ask('tools/call', { name: 'restart', arguments: args })).result.content[0].text) as string;
  const sameCopy = /, and no newer copy of the plugin has asked it to restart\. A restart starts the same copy again\./;
  // The same build, a build of an older version and a build that is no print are no other build of this version.
  const same = shim(at, { version: '0.0.2', build: running });
  await same.open();
  assert.match(await restart(same), sameCopy);
  const older = await connect(at, { folder: work, version: '0.0.1', build: other });
  assert.match(await older.call('restart'), sameCopy);
  const odd = await connect(at, { folder: work, version: '0.0.2', build: 'not a print' });
  assert.match(await odd.call('restart'), sameCopy);

  const lead = shim(at, { version: '0.0.2', build: other });
  assert.equal((await lead.open()).result.instructions, undefined, 'another build alone restarts nothing by itself');
  assert.doesNotMatch(await restart(lead), /oracle/);
  await same.ask('tools/call', { name: 'join_as_lead', arguments: { oracle: 'on' } });
  // brigade-service C115: another build of the same version takes the hand-over file, so both answers say the oracle stays (GRIM-562).
  const stays = /The registered oracle stays registered in the new service\./;
  assert.match(await restart(lead), stays);
  assert.match(await restart(lead), /^The Brigade service is version 0\.0\.2, and this chat's copy of the plugin is another build of that version\. Nothing restarts until you call restart again with confirm yes\. It ends no member\./);
  assert.ok(await serves(at), 'nothing restarts without confirm');
  assert.ok(!older.told.includes('bye'), 'nobody is told that it ends');

  const confirmed = await restart(lead, { confirm: 'yes' });
  assert.match(confirmed, /^The Brigade service restarts now from this chat's copy, or from a newer one that is installed\. It ends no member\./);
  assert.match(confirmed, stays);
  assert.equal(await old!.done, 'restart');
  await waitFor('the other connections are told it ends', () => older.told.includes('bye') && odd.told.includes('bye'));
  assert.ok([...older.controls, ...odd.controls].every(said => said.start === undefined), 'only the lead that confirmed starts the next service');
  // The lead's shim starts the next service at once, from its own copy, before any call of its own.
  await waitFor('the new service answers', () => answers(at));
  assert.equal((await lead.open()).result.serverInfo.version, VERSION);
  // The two connections without a shim ended with the old service.
  await Promise.all([same.close(), lead.close()]);
});

test('an app that can show the Brigade panel still gets it from the service that replaces its own', LIMIT, async () => {
  const at = place();
  const old = await startService({ place: at, version: '0.0.2', settings: DEFAULTS });
  const app = shim(at, { version: '0.0.1' });
  await app.open({ extensions: { 'com.google.antigravity/ui': {} } });
  const other = shim(at);
  await other.open();
  assert.equal(await old!.done, 'restart');
  // The app greets only once. Its shim tells the new service what it said.
  const page = await app.ask('resources/read', { uri: 'ui://brigade/panel.html' });
  assert.equal(page.result?.contents.length, 1);
  assert.deepEqual((await other.ask('tools/list')).result.tools.map((t: { name: string }) => t.name), TOOLS);
  await Promise.all([app.close(), other.close()]);
});

// Holds brigade-service C4.
test('claim 30: with a live member the older service stays and says a restart waits, then restarts when the member ends', LIMIT, async () => {
  const at = place();
  const harness = standIn();
  const old = await startService({ place: at, version: '0.0.2', settings: DEFAULTS, harnesses: new Map([['stand-in', harness]]) });
  const lead = await connect(at, { folder: work });
  await lead.call('start', request({ folder: checkout(join(work, 'waits')), name: 'keeper' }));
  const newer = shim(at);
  const { result } = await newer.open();
  assert.equal(result.serverInfo.version, '0.0.2');
  assert.match(result.instructions, /restart waits/);

  // Every call open when the last member ends is still answered.
  const [waited, stopped] = await Promise.all([lead.call('wait', { member: 'keeper' }), lead.call('stop', { member: 'keeper' })]);
  assert.match(waited, /^Changed./);
  assert.match(stopped, /keeper is stopped/);
  assert.equal(await old!.done, 'restart');
  await waitFor('the new service answers', () => answers(at));
  assert.equal((await newer.open()).result.serverInfo.version, VERSION);
  await newer.close();
});

// Holds brigade-service C5.
test('GRIM-222: a lead learns what a restart now would end, and restarts the waiting service on confirm; a member may not', LIMIT, async () => {
  const at = place();
  const harness = standIn();
  const old = await startService({ place: at, version: '0.0.2', settings: DEFAULTS, harnesses: new Map([['stand-in', harness]]) });
  const lead = await connect(at, { folder: work });
  await lead.call('start', request({ folder: checkout(join(work, 'forced')), name: 'keeper' }));
  const newer = shim(at);
  const { result } = await newer.open();
  assert.equal(result.serverInfo.version, '0.0.2');
  assert.match(result.instructions, new RegExp(`A newer version of the Brigade service, ${VERSION.replaceAll('.', '\\.')}, is installed, and this one, 0\\.0\\.2, goes on serving`));

  const member = await connect(at, { folder: work, member: harness.members.get('keeper')!.id });
  assert.equal(await member.call('restart', { confirm: 'yes' }), `Refused: ${REFUSALS.leadOnly}.`);
  assert.ok(!(await member.tools()).includes('restart'));

  // brigade-service C5: an open request to rejoin is lost too.
  await lead.call('start', request({ folder: checkout(join(work, 'left')), name: 'gone' }));
  await lead.call('stop', { member: 'gone' });
  assert.match(await (await connect(at, { folder: work })).call('rejoin', { member: 'gone' }), /^Asked to rejoin/);

  const asked = await lead.call('restart');
  assert.match(asked, /^The Brigade service is version 0\.0\.2, and version .+ is installed\. Nothing restarts until you call restart again with confirm yes\. It ends these members: keeper\./);
  assert.match(asked, /A request to rejoin is open; it is lost, and its session has to ask again\./);
  assert.ok(await serves(at), 'nothing restarts without confirm');
  assert.ok(!lead.told.includes('bye'), 'nobody is told that it ends');

  assert.match(await lead.call('restart', { confirm: 'yes' }), /^The Brigade service restarts now as version .+\. It ends these members: keeper\./);
  assert.equal(await old!.done, 'restart');
  await waitFor('the new service answers', () => answers(at));
  assert.equal((await newer.open()).result.serverInfo.version, VERSION);
  await newer.close();
});

/** A lead with a working member, and a send to it that stays under way until `release` is called. */
async function underWay(name: string) {
  const at = place();
  const harness = standIn();
  harness.midWork = true;
  const old = await startService({ place: at, version: '0.0.2', settings: DEFAULTS, harnesses: new Map([['stand-in', harness]]) });
  const lead = await connect(at, { folder: work });
  await lead.call('start', request({ folder: checkout(join(work, name)), name: 'busy' }));
  const member = harness.members.get('busy');
  member!.events.state('working');
  let release!: () => void;
  member!.steerHold = new Promise<void>(done => (release = done));
  const caller = shim(at, { version: '0.0.2' });
  await caller.open();
  const answer = caller.ask('tools/call', { name: 'send', arguments: { member: 'busy', message: 'mid-work' } });
  await waitFor('the send is under way', () => member!.steerCalls === 1);
  const newer = shim(at);
  await newer.open();
  return { old, lead, caller, newer, answer, release, at, harness };
}

test('brigade-service C142 (GRIM-563 C9): at a confirmed restart a held wait answers at once, and a call under way that ends in time gets its own answer', LIMIT, async () => {
  const { old, lead, caller, newer, answer, release } = await underWay('drained');
  // A wait on a member, a wait on the inbox and the mod's queue call: none of them holds the restart up.
  const held = [lead.call('wait', { member: 'busy' }), lead.call('wait', {}), lead.call('status', { engine: { config: ownConfig(), queue: { wait: true } } })];
  await lead.call('restart', { confirm: 'yes' });
  const [waited, inbox, queued] = await Promise.all(held);
  assert.match(waited, /^No change\./);
  assert.equal(inbox, INBOX_SAYS.none);
  assert.equal(queued, '{"entries":[]}');
  release();
  assert.match((await answer).result.content[0].text, /^delivered mid-work/);
  assert.equal(await old!.done, 'restart');
  await Promise.all([caller.close(), newer.close()]);
});

test('brigade-service C142: a call that does not end within 10 seconds gets the restart sentence with its next step', LIMIT, async () => {
  const { old, lead, caller, newer, answer } = await underWay('stuck');
  await lead.call('restart', { confirm: 'yes' });
  const { error } = await answer;
  assert.match(error.message, /^The Brigade service ended before it answered\. .*\nNEXT: /);
  assert.equal(await old!.done, 'restart');
  await Promise.all([caller.close(), newer.close()]);
});

test('brigade-service C142: during those seconds a wait answers at once, and the hand-over file takes a member started then and leaves one stopped then', LIMIT, async () => {
  const { old, lead, caller, newer, answer, release, at, harness } = await underWay('meanwhile');
  await lead.call('start', request({ folder: checkout(join(work, 'meanwhile-gone')), name: 'gone' }));
  await lead.call('restart', { confirm: 'yes' });
  assert.match(await lead.call('wait', { member: 'busy' }), /^No change\./);
  assert.equal(await lead.call('wait', {}), INBOX_SAYS.none);
  // The mod asks again at once. Its queue call asked now is held, so it cannot spin, and answered as the service ends.
  const queued = lead.call('status', { engine: { config: ownConfig(), queue: { wait: true } } });
  assert.equal(await lead.call('wait', {}), `${INBOX_SAYS.none} ${INBOX_SAYS.noteWakes}`);
  await lead.call('start', request({ folder: checkout(join(work, 'meanwhile-late')), name: 'late' }));
  assert.match(await lead.call('stop', { member: 'gone' }), /gone is stopped/);
  release();
  await answer;
  assert.equal(await queued, '{"entries":[]}');
  assert.equal(await old!.done, 'restart');
  // Read at once: the next service deletes it.
  const carried = JSON.parse(readFileSync(join(at.folder, 'hand-over.json'), 'utf8')).members.map(({ id }: { id: string }) => id);
  assert.deepEqual(carried.sort(), ['busy', 'late'].map(name => harness.members.get(name)!.id).sort());
  await Promise.all([caller.close(), newer.close()]);
});

/** A lead whose member `busy` is in a turn of a harness that takes messages mid-work, and whose member `idler` is idle. */
async function busyAndIdle(name: string) {
  const at = place();
  const harness = standIn();
  harness.midWork = true;
  const service = await startService({ place: at, version: '0.0.2', settings: DEFAULTS, harnesses: new Map([['stand-in', harness]]) });
  // Another build of an older version is no other build of this one, so its shim starts nothing.
  const lead = await connect(at, { folder: work, version: '0.0.1', build: 'b'.repeat(64) });
  for (const member of ['busy', 'idler']) await lead.call('start', request({ folder: checkout(join(work, `${name}-${member}`)), name: member }));
  const [busy, idler] = ['busy', 'idler'].map(member => harness.members.get(member)!);
  busy.events.state('working');
  idler.events.state('idle');
  return { service: service!, lead, busy, idler, at, harness };
}

test('brigade-service C183 (GRIM-741): past 15 minutes nothing restarts, what was held goes out at once, and each lead that asked is told who is mid-turn', LIMIT, async t => {
  const { service, lead, busy, idler, at } = await busyAndIdle('limit');
  let isOver = false;
  cutShort(t, TURNS_MS, () => isOver, 'the test ends the wait');
  assert.match(await lead.call('restart', { confirm: 'yes', wait: 'yes' }), /^The Brigade service restarts once these turns have ended: busy\. .* 15 minutes after the first such call, nothing restarts/);
  const second = await connect(at, { folder: work });
  assert.match(await second.call('restart', { confirm: 'yes', wait: 'yes' }), /^The Brigade service restarts once these turns have ended: busy\./);
  assert.equal(await lead.call('send', { member: 'busy', message: 'for busy' }), RESTART_SAYS.holding('busy', false));
  assert.equal(await lead.call('send', { member: 'idler', message: 'for idler' }), RESTART_SAYS.holding('idler', false));
  assert.deepEqual([busy.steered, idler.sent], [[], []]);
  isOver = true;
  await waitFor('what was held goes out', () => busy.steered.length === 1 && idler.sent.length === 1);
  for (const asked of [lead, second]) assert.match((await asked.ask('tools/call', { name: 'status', arguments: {} })).content.map(({ text }: { text: string }) => text).join('\n'), /The Brigade service did not restart: after 15 minutes these are still mid-turn: busy\. What was held for members goes out now\.\nNEXT: /);
  // The turn that ends later restarts nothing.
  busy.events.state('idle');
  assert.equal(await lead.call('send', { member: 'busy', message: 'later' }), 'delivered');
  assert.ok(await serves(at));
  await service.close();
});

test('brigade-service C183: a restart confirmed without waiting overtakes one that waits, and one with no turn under way waits for nothing', LIMIT, async () => {
  const waits = await busyAndIdle('overtaken');
  waits.busy.events.asks({ kind: 'execute', title: 'Run', input: 'npm test', options: ['Allow once', 'Reject'], answer: () => true });
  assert.match(await waits.lead.call('restart', { confirm: 'yes', wait: 'yes' }), /once these turns have ended: busy\./, 'a request within a turn is part of it');
  assert.match(await waits.lead.call('restart', { confirm: 'yes' }), /^The Brigade service restarts now as the same version, 0\.0\.2\./);
  assert.equal(await waits.service.done, 'copy', 'the next service starts from this one\'s copy');
  await waitFor('the lead is told it ends', () => waits.lead.told.includes('bye'));
  assert.ok(waits.lead.controls.every(said => said.start === undefined), 'the chat of the lead starts nothing');

  const quiet = await busyAndIdle('quiet');
  quiet.busy.events.state('idle');
  assert.match(await quiet.lead.call('restart', { confirm: 'yes', wait: 'yes' }), /^The Brigade service restarts now as the same version/);
  assert.equal(await quiet.service.done, 'copy');
});

test('brigade-service C183: a restart that waits lets a start under way finish, and the turn it began', LIMIT, async () => {
  const { service, lead, busy, at, harness } = await busyAndIdle('starting');
  busy.events.state('idle');
  const start = harness.start;
  let isAsked = false;
  let letStart = () => {};
  const held = new Promise<void>(done => (letStart = done));
  harness.start = async function (...given) {
    isAsked = true;
    await held;
    return start.apply(this, given);
  };
  const starting = lead.call('start', request({ folder: checkout(join(work, 'starting-late')), name: 'late' }));
  await waitFor('the harness is asked', () => isAsked);
  assert.match(await lead.call('restart', { confirm: 'yes', wait: 'yes' }), /^The Brigade service restarts once these turns have ended: late\./);
  letStart();
  assert.match(await starting, /^Started late/);
  assert.ok(await serves(at), 'its first turn is under way');
  harness.members.get('late')!.events.state('idle');
  assert.equal(await service.done, 'copy');
});

test('brigade-service C183: when the chat whose copy would start the next service has closed during the wait, the service starts its own', LIMIT, async () => {
  for (const asks of ['another build', 'a newer copy']) {
    const at = place();
    const harness = standIn();
    const service = await startService({ place: at, version: '0.0.2', settings: DEFAULTS, harnesses: new Map([['stand-in', harness]]), copy: { print: () => 'a'.repeat(64) } });
    const stays = await connect(at, { folder: work });
    await stays.call('start', request({ folder: checkout(join(work, `left-${asks.replaceAll(' ', '-')}`)), name: 'busy' }));
    const { events } = harness.members.get('busy')!;
    events.state('working');
    const closes = await connect(at, { folder: work, version: asks === 'another build' ? '0.0.2' : '9.9.9', build: 'b'.repeat(64) });
    if (asks === 'a newer copy') {
      closes.restart('9.9.9');
      await waitFor('its restart waits', () => closes.told.includes('waits'));
    }
    assert.match(await closes.call('restart', { confirm: 'yes', wait: 'yes' }), /once these turns have ended: busy\./);
    await closes.close();
    events.state('idle');
    assert.equal(await service!.done, 'copy', asks);
  }
});

test('GRIM-224: the service says its tools can change, and tells a session that reached it again to list them anew', LIMIT, async () => {
  const at = place();
  const service = await startService({ place: at, version: '0.10.0', settings: DEFAULTS });
  const first = await connect(at, { folder: work });
  await first.ask('initialize');
  // A shim that a service served before reaches a new one with `again`: its session holds the old service's list.
  const again = await connect(at, { folder: work, again: true });
  await again.ask('tools/list');
  assert.deepEqual([first.notified, again.notified], [[], ['notifications/tools/list_changed']]);
  await service!.close();
});

const OLD = /This session's grimoire plugin is version 0\.9\.0, older than the Brigade service's 0\.10\.0\./;
const updates = (text: string) => ['claude plugin update', 'agy plugin install', 'codex plugin marketplace upgrade'].filter(command => text.includes(command));

test('GRIM-123: a session on an older copy is told once, with its app\'s update command, and one on the same or a newer copy is not', LIMIT, async () => {
  const at = place();
  const service = await startService({ place: at, version: '0.10.0', settings: DEFAULTS });
  const greet = async (version: string, name: string) => (await (await connect(at, { folder: work, version })).ask('initialize', { clientInfo: { name } })).instructions;

  const claude = await greet('0.9.0', 'claude-code');
  assert.match(claude, OLD);
  assert.match(claude, /claude plugin update grimoire@mephistopheles4/);
  assert.deepEqual(updates(claude), ['claude plugin update']);
  const antigravity = await greet('0.9.0', 'antigravity-client');
  assert.match(antigravity, OLD);
  assert.deepEqual(updates(antigravity), ['agy plugin install']);
  // Antigravity reads no listing, so the command itself names the service's release and not main.
  assert.match(antigravity, /`agy plugin install https:\/\/github\.com\/mephistopheles4\/grimoire\/tree\/v0\.10\.0`/);
  const codex = await greet('0.9.0', 'codex-mcp-client');
  assert.match(codex, OLD);
  assert.deepEqual(updates(codex), ['codex plugin marketplace upgrade']);
  // Its registration says that it is Codex, whatever name the app gives itself.
  const renamed = shim(at, { version: '0.9.0', host: 'codex' });
  assert.deepEqual(updates((await renamed.open()).result.instructions), ['codex plugin marketplace upgrade']);
  await renamed.close();
  // A name nobody knows gets every command and is not repeated.
  const other = await greet('0.9.0', 'PLANTED');
  assert.equal(updates(other).length, 3);
  assert.doesNotMatch(other, /PLANTED/);
  for (const version of ['0.10.0', '0.11.0']) assert.equal(await greet(version, 'claude-code'), undefined, version);

  // Told when it initialized, so not again in an answer.
  const told = await connect(at, { folder: work, version: '0.9.0' });
  await told.ask('initialize');
  assert.equal((await told.ask('tools/call', { name: 'status' })).content.length, 1);
  await service!.close();
});

test('GRIM-123: a session that initialized with a service since replaced is told once, beside its first answer', LIMIT, async () => {
  const at = place();
  const first = await startService({ place: at, version: '0.9.0', settings: DEFAULTS });
  const session = shim(at, { version: '0.9.0' });
  assert.equal((await session.open()).result.instructions, undefined);
  const codex = shim(at, { version: '0.9.0', host: 'codex' });
  assert.equal((await codex.open()).result.instructions, undefined);
  await first!.close();
  const second = await startService({ place: at, version: '0.10.0', settings: DEFAULTS });
  const status = async () => (await session.ask('tools/call', { name: 'status', arguments: {} })).result.content.map((c: { text: string }) => c.text);
  // The mod's own call, whose answer reaches no model, does not use the warning up.
  assert.equal((await session.ask('tools/call', { name: 'start', arguments: { engine: { config: 'x' } } })).result.content.length, 1);
  const [answer, warning] = await status();
  assert.match(answer, NO_MEMBERS);
  assert.match(warning, OLD);
  const again = await status();
  assert.equal(again.length, 1);
  assert.match(again[0], NO_MEMBERS);
  // A Codex chat, by a call with each mark of its model, is told Codex's command alone.
  // Its shim's first message can still go to the service that has ended, and gets an error then.
  await waitFor("Codex's shim has reached the second service", async () => !(await codex.ask('ping')).error);
  const id = '0199a000-0000-7000-8000-000000000001';
  const _meta = { threadId: id, sessionId: id, callId: 'call-1', 'x-codex-turn-metadata': { thread_id: id, session_id: id, thread_source: 'user', turn_id: 't' } };
  const { content } = (await codex.ask('tools/call', { name: 'status', arguments: {}, _meta })).result;
  assert.match(content[0].text, NO_MEMBERS);
  assert.deepEqual(updates(content[1].text), ['codex plugin marketplace upgrade']);
  await codex.close();
  await session.close();
  await second!.close();
});

test('GRIM-123: a version that is none reaches no text', LIMIT, async () => {
  const at = place();
  const service = await startService({ place: at, version: '0.10.0', settings: DEFAULTS });
  for (const version of ['0.9.0 PLANTED', 'PLANTED\n0.9.0', '0.9.0\n', '0.9', '', `0.9.${'0'.repeat(20)}`, ['0.9.0'], { PLANTED: 1 }, 9, null]) {
    const session = await connect(at, { folder: work, version });
    // Before it initializes, so that the answer too could hold the warning.
    assert.equal((await session.ask('tools/call', { name: 'status' })).content.length, 1, JSON.stringify(version));
    assert.equal((await session.ask('initialize')).instructions, undefined, JSON.stringify(version));
  }
  await service!.close();
});

test('claim 30: versions compare by number, and one that is not a version is never newer', () => {
  assert.equal(isNewer('0.203.0', '0.99.9'), true);
  assert.equal(isNewer('0.99.9', '0.203.0'), false);
  assert.equal(isNewer('1.0.0', '1.0.0'), false);
  assert.equal(isNewer('1.0.1', '1.0.0'), true);
  assert.equal(isNewer('1.0.0', '0.9.9'), true);
  assert.equal(isNewer('next', '1.0.0'), false);
  assert.equal(isNewer('1.0.0', undefined), false);
});

test('S3.1: the pipe is named for the account and the data folder on Windows and is a file in that folder elsewhere', () => {
  const pipe = (folder: string, account = 'ada') => pipeAddress(folder, account, 'win32');
  assert.match(pipe('C:\\data'), /^\\\\\.\\pipe\\grimoire-brigade-ada-[0-9a-f]{16}$/);
  assert.equal(pipe('C:\\data'), pipe('c:\\Data\\'));
  assert.equal(new Set([pipe('C:\\data'), pipe('C:\\data2'), pipe('C:\\atad'), pipe('C:\\data', 'bob')]).size, 4);
  assert.equal(pipeAddress('/data', 'ada', 'linux'), join('/data', 'service.sock'));
});

// Moved from claude.test.mjs, whose adapter is gone (ADR 0041): they hold for every harness.

test('brigade-service C6: a signal, an uncaught error and an unhandled rejection each write a line before the service ends', () => {
  const handlers = new Map<string, any>();
  const lines: [string, string][] = [];
  const exits: unknown[] = [];
  let closes = 0;
  logEnds({ on: (name: string, handler: unknown) => handlers.set(name, handler), exit: (code: unknown) => exits.push(code) } as unknown as NodeJS.Process, (what, problem) => lines.push([what, (problem as Error).message]), () => closes++);
  handlers.get('SIGTERM')();
  handlers.get('SIGHUP')();
  handlers.get('uncaughtException')(new Error('boom'));
  handlers.get('unhandledRejection')(new Error('lost'));
  assert.deepEqual(lines, [['signal', 'SIGTERM'], ['signal', 'SIGHUP'], ['uncaught', 'boom'], ['unhandled', 'lost']]);
  assert.equal(closes, 2);
  assert.deepEqual(exits, [1, 1]);
  assert.ok(handlers.has('SIGINT'));
});

test("claim 17: a program runs in its folder, and the install's own gives its exit code and ends at its time limit or when the call is interrupted", LIMIT, async () => {
  const folder = checkout(join(work, 'programs'));
  const program = (code: string) => [process.execPath, '-e', code];
  const { stdout } = (await run(program('process.stdout.write(process.cwd())'), { timeoutMs: HANG_MS, cwd: folder }))!;
  assert.equal(realpathSync.native(stdout), folder);

  const spawned = (code: string, capMs: number, signal = new AbortController().signal) => nodePorts(folder, signal).spawn(program(code), { cwd: folder }, capMs);
  const up = join(folder, 'up');
  const hangs = `fs.writeFileSync(${JSON.stringify(up)}, ''); setInterval(() => {}, 1000)`;
  assert.equal(await spawned("process.exit(fs.existsSync('.git') ? 7 : 1)", HANG_MS), 7);
  // Each of these goes on until it is ended.
  assert.notEqual(await spawned(hangs, 100), 0);
  rmSync(up, { force: true });
  const call = new AbortController();
  const interrupted = spawned(hangs, HANG_MS, call.signal);
  await waitFor('it runs', () => existsSync(up));
  call.abort();
  assert.notEqual(await interrupted, 0);
  const file = join(folder, 'ran');
  assert.equal(await spawned(`fs.writeFileSync(${JSON.stringify(file)}, '')`, HANG_MS, AbortSignal.abort()), undefined);
  assert.ok(!existsSync(file));
});

/** Asks about id 7 of a system that answers `said`. `gone` is what each look at the id finds, in order. */
const askedOf = async (gone: boolean[], said: Awaited<ReturnType<typeof askSystem>> | Error) => {
  const looks = [...gone];
  const answer = await runningAs(7, {
    isGone: () => looks.shift() ?? assert.fail('it looked once more at the id'),
    ask: async () => { if (said instanceof Error) throw said; return said; },
  });
  assert.deepEqual(looks, [], 'it looked fewer times at the id');
  return answer;
};

// Holds brigade-service C96.
test('C96: a program that ends while the system is asked about it counts as ended, also when another program has its id by then', async () => {
  const runs = { startedAt: 1000, program: 'node' };
  assert.equal(await askedOf([true], runs), 'none');
  // Another program has the id from here on, so a second look would find it alive.
  assert.equal(await askedOf([false], 'none'), 'none');
  for (const factless of [undefined, { startedAt: NaN, program: 'node' }, { startedAt: 1000, program: '' }, new Error('no answer')]) {
    assert.equal(await askedOf([false, true], factless), 'none');
    assert.equal(await askedOf([false, false], factless), 'unknown');
  }
  assert.deepEqual(await askedOf([false], runs), { pid: 7, ...runs });
});

// Holds brigade-service C96.
test('C96: the system names a program that runs, and Windows says so of an id that no program can have', async () => {
  assert.equal(typeof await runningAs(process.pid), 'object');
  // Windows gives out multiples of 4 alone.
  if (WINDOWS) assert.equal(await askSystem(1_999_999_997), 'none');
});

// Holds brigade-service C7.
test('S3.7: a member whose program the service runs cannot pass for the mod', LIMIT, async () => {
  const at = place();
  const harness = standIn();
  // One harness under the mod's name, so that the member's start passes every check but the member guard.
  const service = await startService({ place: at, version: VERSION, settings: DEFAULTS, harnesses: new Map([['claude-code', harness]]) });
  const lead = await connect(at, { folder: work });
  const folder = checkout(join(work, 'mod'));
  await lead.call('start', request({ harness: 'claude-code', folder, name: 'inner' }));
  const member = await connect(at, { member: harness.members.get('inner')!.id });
  const engine = { config: ownConfig(), session: '11111111-2222-3333-4444-555555555555', titles: [], sessionNames: [], tried: [], isComplete: true, leadId: /You are Brigade lead ([0-9a-f]{32})/.exec(await lead.call('status'))![1] };
  assert.match(await member.call('start', request({ harness: 'claude-code', folder, name: 'outer', engine })), /^Refused: input: /);
  assert.equal(harness.members.size, 1);
  await service!.close();
});

test("brigade-service C12, brigade-panel C47: a mod start is refused a name on a card, of a live session or of a member, or tried before, and an incomplete read of the session files; a fresh one starts, and its note may name a card or a session", LIMIT, async () => {
  const at = place();
  const harness = standIn();
  const service = await startService({ place: at, version: VERSION, settings: DEFAULTS, harnesses: new Map([['claude-code', harness]]) });
  const lead = await connect(at, { folder: work });
  const folder = checkout(join(work, 'named'));
  // What the mod knows: the roster's titles, the live sessions' names, the names it tried and its lead's id, as its own start sends them.
  const { leadId } = JSON.parse(await lead.call('status', { engine: { lead: true } }));
  await lead.call('join_as_lead', { name: 'head-chef' });
  const facts = { config: ownConfig(), session: '11111111-2222-3333-4444-555555555555', titles: ['Carded'], sessionNames: ['Other-1'], tried: ['tried-1'], isComplete: true, leadId };
  const modStart = async (fields: StartFields & { name: string; note?: string }, more: { isComplete?: boolean } = {}) => JSON.parse(await lead.call('start', request({ harness: 'claude-code', folder, ...fields, engine: { ...facts, ...more } })));
  const refusedAs = (why: string) => ({ refused: why, next: nextOf(why) });
  assert.deepEqual(await modStart({ name: 'carded' }), refusedAs(NAME_REASONS.card));
  assert.deepEqual(await modStart({ name: 'OTHER-1' }), refusedAs(NAME_REASONS.session));
  assert.deepEqual(await modStart({ name: 'Tried-1' }), refusedAs(NAME_REASONS.attempted));
  assert.deepEqual(await modStart({ name: 'fresh' }, { isComplete: false }), refusedAs(NAME_REASONS.incomplete));
  assert.equal(harness.members.size, 0);
  assert.match((await modStart({ name: 'fresh', note: 'Work with carded and Other-1.' })).result, /^Started fresh: member [0-9a-f]{32}\./);
  // A live member's name is the service's own refusal.
  assert.deepEqual(await modStart({ name: 'FRESH' }), refusedAs(REFUSALS.name));
  assert.equal(harness.members.size, 1);
  await service!.close();
});

test('brigade-service C30: the shim takes a secret on its first connection only, checks a proof once a connection, moves its secret on after a yes, and passes none of it on', async () => {
  const at = place();
  const sockets: { socket: net.Socket; lines: any[] }[] = [];
  const hellos: any[] = [];
  const server = net.createServer(socket => {
    socket.on('error', () => {});
    const own: { socket: net.Socket; lines: any[] } = { socket, lines: [] };
    sockets.push(own);
    createInterface({ input: socket }).on('line', line => {
      const message = JSON.parse(line);
      own.lines.push(message);
      if (message.brigade === 'hello') hellos.push(message);
      if (message.brigade === 'hello') return void socket.write(`${JSON.stringify({ brigade: 'welcome', version: VERSION })}
`);
      if (message.id !== undefined) socket.write(`${JSON.stringify({ jsonrpc: '2.0', id: message.id, result: {} })}
`);
    });
  });
  await new Promise<void>(done => server.listen(at.address, done));
  const lead = shim(at);
  const tell = (line: { brigade: 'renew'; secret: string | null } | { brigade: 'check'; nonce: string; mac: string }) => sockets.at(-1)!.socket.write(`${JSON.stringify(line)}
`);
  const mac = (secret: string, nonce: string) => createHmac('sha256', Buffer.from(secret, 'hex')).update(renewMessage(nonce)).digest('hex');
  /** The shim's answer to one check on the newest connection. */
  const check = async (nonce: string, signed: string) => {
    const own = sockets.at(-1);
    const before = own!.lines.filter((line: any) => line.brigade === 'checked').length;
    tell({ brigade: 'check', nonce, mac: signed });
    await waitFor('the shim answers the check', () => own!.lines.filter((line: any) => line.brigade === 'checked').length > before);
    return own!.lines.filter((line: any) => line.brigade === 'checked').at(-1).ok;
  };
  /** The service goes, as at a restart, and the next message reaches a new connection. */
  const reconnect = async () => {
    const before = sockets.length;
    sockets.at(-1)!.socket.destroy();
    await waitFor('shim reconnects', async () => {
      await lead.ask('ping').catch(() => {});
      return sockets.length > before;
    });
  };
  const [s1, x, y] = ['1', '2', '3'].map(c => c.repeat(64));

  await lead.ask('ping');
  assert.deepEqual([hellos[0].renews, hellos[0].again, hellos[0].canRenew], [1, undefined, undefined]);
  // A first connection takes the secret it is given with the key; one that is not 64 hex characters is dropped.
  tell({ brigade: 'renew', secret: s1 });
  tell({ brigade: 'renew', secret: 'zz' });
  tell({ brigade: 'renew', secret: 'A'.repeat(64) });
  assert.equal(await check('a1', mac(x, 'a1')), false, 'a proof under another secret');
  assert.equal(await check('a2', mac(s1, 'a2')), false, 'one check a connection');

  // On a reconnect the hello says it holds a secret and carries none.
  await reconnect();
  assert.deepEqual([hellos[1].again, hellos[1].canRenew], [true, true]);
  assert.equal(JSON.stringify(hellos[1]).includes(s1), false);
  // A reconnect takes no secret from the pipe, as a stand-in at a restart would send one: the first still checks.
  tell({ brigade: 'renew', secret: x });
  assert.equal(await check('b1', mac(s1, 'b1')), true);
  // After the yes the shim moves its secret on, and takes none sent after it.
  tell({ brigade: 'renew', secret: y });
  const s2 = nextRenewSecret(s1, 'b1');

  await reconnect();
  assert.equal(hellos[2].canRenew, true);
  assert.equal(await check('c1', mac(s2, 'c1')), true, 'the next secret, which no one on the pipe was sent');
  const s3 = nextRenewSecret(s2, 'c1');
  // A contest clears it, and the next hello says it holds none.
  tell({ brigade: 'renew', secret: null });
  await reconnect();
  assert.deepEqual([hellos[3].again, hellos[3].canRenew], [true, undefined]);
  assert.equal(await check('d1', mac(s3, 'd1')), false, 'no secret, no yes');

  // None of it reached the harness or standard error.
  for (const line of lead.out) assert.equal(/"brigade"|"secret"|"check"/.test(line), false, line);
  for (const value of [s1, s2, s3, x, y]) assert.equal(lead.err().includes(value), false);
  await lead.close();
  await new Promise(done => server.close(done));
});

test('brigade-service C30, a real shim and service: the mod renews its key through its own shim after each restart of the service', LIMIT, async () => {
  const at = place();
  const serve = () => startService({ place: at, version: VERSION, settings: DEFAULTS });
  let service = await serve();
  const lead = shim(at, { version: VERSION });
  await lead.open();
  /** The mod's own call for its pane, as mod/key.ts sends it. */
  const pane = async (given: PaneAsk) => {
    const { result } = await lead.ask('tools/call', { name: 'status', arguments: { engine: { config: ownConfig(), pane: given } } });
    const text = result.content[0].text;
    return result.isError ? { refused: text } : JSON.parse(text);
  };
  const mac = (secret: string, nonce: string) => createHmac('sha256', Buffer.from(secret, 'hex')).update(renewMessage(nonce)).digest('hex');
  const { key } = await pane({ key: true });
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal((await pane({ waiting: true })).keyTag, keyTagOf(keyOf(key)!));
  /** The service starts again, and the shim's next connection lists a nonce. */
  const restart = async () => {
    await service!.close();
    service = await serve();
    let listed;
    await waitFor('the shim has reached the new service', async () => {
      listed = await pane({ waiting: true }).catch(() => undefined);
      return listed?.hasKey === false;
    });
    assert.match(listed!.renewNonce, /^[0-9a-f]{32}$/);
    return listed!.renewNonce;
  };
  let secret = renewSecretOf(keyOf(key)!);
  const keys = [key];
  for (let round = 0; round < 2; round++) {
    const nonce = await restart();
    const renewed = await pane({ key: true, renew: { nonce, mac: mac(secret, nonce) } });
    assert.match(renewed.key ?? renewed.refused, /^[0-9a-f]{64}$/);
    assert.equal((await pane({ waiting: true })).keyTag, keyTagOf(keyOf(renewed.key)!));
    keys.push(renewed.key);
    secret = nextRenewSecret(secret, nonce);
  }
  // The first secret proves nothing after a renewal moved it on.
  const nonce = await restart();
  assert.match((await pane({ key: true, renew: { nonce, mac: mac(renewSecretOf(keyOf(key)!), nonce) } })).refused, /renew/i);
  for (const line of lead.out) for (const value of [renewSecretOf(keyOf(key)!), secret]) assert.equal(line.includes(value), false);
  await lead.close();
  await service!.close();
});

// GRIM-561 C10, the reproduction of S2.3 kept as its regression test (it passes on main), with a real service and real shims: a restart, a renewal,
// then a reload that keeps its shim (the kept key still counts) or starts a new one (a first connection, which gives a key on the first ask).
for (let round = 1; round <= 3; round++) {
  // Holds brigade-service C129.
  test(`GRIM-561 C10, run ${round}: after a restart and a renewal, a reload's kept key counts on its shim, and a new shim gives one`, LIMIT, async () => {
    const at = place();
    const serve = () => startService({ place: at, version: VERSION, settings: DEFAULTS });
    let service = await serve();
    const lead = shim(at, { version: VERSION });
    await lead.open();
    const paneOf = (one: Shim | Client) => async (given: PaneAsk) => {
      const { result } = await one.ask('tools/call', { name: 'status', arguments: { engine: { config: ownConfig(), pane: given } } });
      const text = result.content[0].text;
      return result.isError ? { refused: text } : JSON.parse(text);
    };
    const pane = paneOf(lead);
    const mac = (secret: string, nonce: string) => createHmac('sha256', Buffer.from(secret, 'hex')).update(renewMessage(nonce)).digest('hex');
    const { key } = await pane({ key: true });
    await service!.close();
    service = await serve();
    let listed;
    await waitFor('the shim has reached the new service', async () => {
      listed = await pane({ waiting: true }).catch(() => undefined);
      return listed?.hasKey === false;
    });
    const renewed = await pane({ key: true, renew: { nonce: listed!.renewNonce, mac: mac(renewSecretOf(keyOf(key)!), listed!.renewNonce) } });
    assert.match(renewed.key ?? renewed.refused, /^[0-9a-f]{64}$/);
    // A reload that keeps the shim: the list shows the renewed key's tag, which the mod's take-back keeps.
    assert.equal((await pane({ waiting: true })).keyTag, keyTagOf(keyOf(renewed.key)!));
    // A reload that starts a new shim: its first connection gives a key on the first ask.
    const next = shim(at, { version: VERSION });
    await next.open();
    const given = await paneOf(next)({ key: true });
    assert.match(given.key ?? given.refused, /^[0-9a-f]{64}$/);
    await next.close();
    await lead.close();
    await service!.close();
    // C16's key part: none of the keys, the renewal secrets, their tags or the renewal's nonce is in any file of the service's
    // folder, its logs included.
    const secrets = [key, renewed.key, given.key, renewSecretOf(keyOf(key)!), renewSecretOf(keyOf(given.key)!), nextRenewSecret(renewSecretOf(keyOf(key)!), listed!.renewNonce), keyTagOf(keyOf(key)!), keyTagOf(keyOf(renewed.key)!), listed!.renewNonce];
    const filesIn = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap(entry => (entry.isDirectory() ? filesIn(join(folder, entry.name)) : entry.isFile() ? [join(folder, entry.name)] : []));
    const files = filesIn(at.folder);
    assert.ok(files.some((file: string) => file.endsWith('settings.json')), 'the service folder was read');
    for (const file of files) assert.deepEqual(secrets.filter(secret => readFileSync(file, 'latin1').includes(secret)), [], file);
  });
}

// GRIM-561 C13, and why "Restart Claude" is the step while a newer copy waits (decision 603): a newer copy's shim that an
// older running service serves, as after an app restart, is a first connection, and its pane gets a key on its first ask.
// Holds brigade-service C131.
test('GRIM-561 C13: while a newer copy waits on an older service with a live member, a pane opened from either copy gets a key', LIMIT, async () => {
  const at = place();
  const harness = standIn();
  const old = await startService({ place: at, version: '0.0.2', settings: DEFAULTS, harnesses: new Map([['stand-in', harness]]) });
  const lead = await connect(at, { folder: work });
  await lead.call('start', request({ folder: checkout(join(work, 'waits-561')), name: 'keeper' }));
  const paneOf = (one: Shim | Client) => async (given: PaneAsk) => {
    const { result } = await one.ask('tools/call', { name: 'status', arguments: { engine: { config: ownConfig(), pane: given } } });
    const text = result.content[0].text;
    return result.isError ? { refused: text } : JSON.parse(text);
  };
  const newer = shim(at);
  const opened = await newer.open();
  assert.equal(opened.result.serverInfo.version, '0.0.2');
  assert.match(opened.result.instructions, /restart waits/);
  const fromNewer = await paneOf(newer)({ key: true });
  assert.match(fromNewer.key ?? fromNewer.refused, /^[0-9a-f]{64}$/);
  const older = shim(at, { version: '0.0.2' });
  await older.open();
  const fromOlder = await paneOf(older)({ key: true });
  assert.match(fromOlder.key ?? fromOlder.refused, /^[0-9a-f]{64}$/);
  await lead.call('stop', { member: 'keeper' });
  assert.equal(await old!.done, 'restart');
  await Promise.all([newer.close(), older.close()]);
});

// The same copy with another version in its manifest, as an app installs one release or the next.
function versioned(root: string, version: string, git?: 'folder' | 'file') {
  const manifest = join(copyOf(root, git), '.claude-plugin', 'plugin.json');
  writeFileSync(manifest, JSON.stringify({ ...JSON.parse(readFileSync(manifest, 'utf8')), version }));
  return root;
}

function listForClaudeCode(at: string, ...roots: string[]) {
  const plugins = join(at, '.claude', 'plugins');
  mkdirSync(plugins, { recursive: true });
  writeFileSync(join(plugins, 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'grimoire@mephistopheles4': roots.map(installPath => ({ scope: 'user', installPath })) } }));
}

// Holds brigade-service C71.
test('GRIM-227: an older copy starts the newest installed copy\'s service, its own when that one does not start, and a test copy always its own', LIMIT, async () => {
  const at = join(home, 'n');
  const cache = join(at, '.claude', 'plugins', 'cache', 'mephistopheles4', 'grimoire');
  const older = versioned(join(cache, '0.0.1'), '0.0.1');
  const newest = versioned(join(cache, '0.0.3'), '0.0.3');
  // The owner went back from this one: Claude Code's cache keeps it, and its list does not name it.
  versioned(join(cache, '0.0.4'), '0.0.4');
  listForClaudeCode(at, newest);
  const checkout = versioned(join(at, 'src'), '0.0.2', 'folder');
  const env = { ...process.env, HOME: at, USERPROFILE: at, CLAUDE_CONFIG_DIR: undefined, CODEX_HOME: undefined, GRIMOIRE_BRIGADE_MEMBER: undefined };
  const served = async (root: string, args = [join(root, 'brigade', 'service', 'main.ts')]) => {
    const own = ownPlace(root, at);
    mkdirSync(own.folder, { recursive: true });
    writeFileSync(join(own.folder, 'settings.json'), JSON.stringify({ idleExitMinutes: IDLE_MS / 60000 }));
    if (!homePlaces.some(({ address }) => address === own.address)) homePlaces.push(own);
    made.push(own);
    const chat = shimOf(args, env);
    const { result } = await chat.open();
    await chat.close();
    return result?.serverInfo.version;
  };
  assert.equal(await served(older), '0.0.3');
  assert.equal(await served(checkout), '0.0.2');

  await endService(ownPlace(older, at), 'the shared service has ended');
  // It leaves a mark as it ends, so that an end told before then is seen.
  const mark = join(at, 'ended');
  writeFileSync(join(newest, 'brigade', 'service', 'main.ts'), `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(mark)}, ''); process.exit(1)`);
  // The same shim, which starts again at its next try and not after five seconds (GRIM-532). Each copy's service starts once:
  // the shim's later tries, while its own comes up, start no second one.
  // It writes the services it started and each launcher's end, in order, for the test to read. Both places come as arguments, not in its code.
  const shimAt = pathToFileURL(join(older, 'brigade', 'service', 'shim.ts')).href;
  const order = join(at, 'started.json');
  const patient = "import { existsSync, writeFileSync } from 'node:fs'; const [, shimAt, order, mark] = process.argv; const { launch, runShim } = await import(shimAt); const said = []; const say = text => { said.push(text); writeFileSync(order, JSON.stringify(said)); }; await runShim({ startAgainMs: 0, launch: (place, main) => said.includes(main) || (say(main), launch(place, main).then(() => say(existsSync(mark) ? 'ended' : 'told too early'))) }); process.exit(0);";
  assert.equal(await served(older, ['--input-type=module', '-e', patient, shimAt, order, mark]), '0.0.1');
  const main = (root: string) => realpathSync(join(root, 'brigade', 'service', 'main.ts'));
  // The second launcher's end may be there too.
  const said: string[] = JSON.parse(readFileSync(order, 'utf8'));
  assert.deepEqual(said.slice(0, 3).concat(said.slice(3).filter(line => line !== 'ended')).map(line => (existsSync(line) ? realpathSync(line) : line)), [main(newest), 'ended', main(older)], 'the newest copy\'s service first, then its own once that launcher has ended');
});

// Holds brigade-service C71.
test('GRIM-227: the newest installed copy is found in each app\'s own place, and a folder that holds no whole copy counts for none', t => {
  const kept = ['CLAUDE_CONFIG_DIR', 'CODEX_HOME'].map(name => [name, process.env[name]] as const);
  for (const [name] of kept) delete process.env[name];
  t.after(() => kept.forEach(([name, value]) => value !== undefined && (process.env[name] = value)));
  const at = join(work, 'apps');
  // A copy's manifest and the entry file of its service are all that is read.
  const put = (root: string, version: string, name = 'grimoire', hasMain = true) => {
    mkdirSync(join(root, '.claude-plugin'), { recursive: true });
    mkdirSync(join(root, 'brigade', 'service'), { recursive: true });
    writeFileSync(join(root, '.claude-plugin', 'plugin.json'), JSON.stringify({ name, version }));
    if (hasMain) writeFileSync(join(root, 'brigade', 'service', 'main.ts'), '');
    return root;
  };
  assert.equal(newerCopy('0.0.1', at), undefined, 'no app has a copy');
  const desktop = (...base: string[]) => join(at, ...base, 'Claude', 'rpm', 'a', 'b');
  const places = [
    join(at, '.claude', 'plugins', 'cache', 'mephistopheles4', 'grimoire', '0.1.0'),
    join(at, '.codex', 'plugins', 'cache', 'mephistopheles4', 'grimoire', '0.2.0'),
    join(at, '.gemini', 'config', 'plugins', 'grimoire'),
    join(desktop('AppData', 'Roaming'), 'plugin_1'),
    join(desktop('Library', 'Application Support'), 'plugin_1'),
    join(desktop('.config'), 'plugin_1'),
  ];
  listForClaudeCode(at, places[0]);
  places.forEach((root, i) => {
    put(root, `0.${i + 1}.0`);
    assert.deepEqual(newerCopy('0.0.1', at), { version: `0.${i + 1}.0`, main: join(root, 'brigade', 'service', 'main.ts') });
  });
  put(join(desktop('.config'), 'plugin_2'), '0.9.0', 'another-plugin');
  put(join(desktop('.config'), 'plugin_3'), '0.9.0', 'grimoire', false);
  put(join(desktop('.config'), 'plugin_4'), '0.9.0-next');
  mkdirSync(join(desktop('.config'), 'plugin_5'));
  assert.equal(newerCopy('0.5.9', at)!.version, '0.6.0');
  assert.equal(newerCopy('0.6.0', at), undefined, 'an equal copy is not newer');
  assert.equal(newerCopy(undefined, at)!.version, '0.6.0', 'a copy its app has removed is older than any');
  put(places[0], '0.7.0');
  assert.equal(newerCopy('0.0.1', at)!.version, '0.7.0', 'the newest wins, not the last found');
  const checkout = put(join(at, 'src'), '0.8.0');
  mkdirSync(join(checkout, '.git'));
  listForClaudeCode(at, places[0], checkout);
  assert.equal(newerCopy('0.0.1', at)!.version, '0.7.0', 'a test copy is no installed one');
});

// brigade-service C3, C110, C111, C1 and C114, in order: how the service starts outside the app's job on Windows.
const ONLY_WINDOWS = { ...LIMIT, skip: !WINDOWS && 'jobs and WMI are on Windows only' };
const POWERSHELL = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const MAIN = join(HERE, 'main.ts');
const fellBack = ({ folder }: Place) => {
  const log = join(folder, 'service.log');
  return existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)).filter(({ what }) => what === 'started inside its app').map(({ message }) => message) : [];
};
/** How a launch runs its shell. */
type Shell = Parameters<typeof startApart>[1];
// In place of PowerShell: a node program that does the one thing said.
const shellOf = (code: string) => ({ shell: process.execPath, args: ['-e', code] });
const HANGS = 'setInterval(() => {}, 1000)';

// Puts itself in a job that ends all it holds when its last handle closes, which is when this helper ends, then runs the given program.
const IN_A_JOB = `
$ErrorActionPreference = 'Stop'
$job = Add-Type -PassThru -Name Job -Namespace Test -MemberDefinition @'
[DllImport("kernel32.dll")] public static extern IntPtr CreateJobObject(IntPtr a, string name);
[DllImport("kernel32.dll")] public static extern bool SetInformationJobObject(IntPtr job, int kind, byte[] info, int size);
[DllImport("kernel32.dll")] public static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
[DllImport("kernel32.dll")] public static extern IntPtr GetCurrentProcess();
'@
$handle = $job::CreateJobObject([IntPtr]::Zero, $null)
$limits = New-Object byte[] 144
$limits[17] = 0x20
if (-not $job::SetInformationJobObject($handle, 9, $limits, 144)) { exit 3 }
if (-not $job::AssignProcessToJobObject($handle, $job::GetCurrentProcess())) { exit 4 }
& $env:TEST_NODE $env:TEST_PROGRAM
`;

// Holds brigade-service C3.
test('GRIM-460: a service that a shim started inside a job still answers after the job is closed and all in it ended', ONLY_WINDOWS, async () => {
  const at = place();
  const said = join(work, 'job-said.json');
  const program = join(work, 'job-shim.mjs');
  writeFileSync(program, `
    import { writeFileSync } from 'node:fs';
    import { PassThrough } from 'node:stream';
    import { runShim } from ${JSON.stringify(SHIM)};
    const input = new PassThrough(), output = new PassThrough();
    output.once('data', line => writeFileSync(${JSON.stringify(said)}, JSON.stringify({ pid: process.pid, line: String(line) })));
    input.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } } }) + '\\n');
    await runShim({ place: ${JSON.stringify(at)}, input, output });`);
  const script = join(work, 'job.ps1');
  writeFileSync(script, IN_A_JOB);
  const env = { ...process.env, TEST_NODE: process.execPath, TEST_PROGRAM: program, GRIMOIRE_BRIGADE_MEMBER: undefined };
  const helper = spawn(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], { env, stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true });
  shims.add(helper);
  const { pid, line } = await wait(() => JSON.parse(readFileSync(said, 'utf8')), 'the shim in the job has its answer');
  assert.ok(JSON.parse(line).result, line);
  const service = pidOf(at);

  helper.kill();
  // Only the job ends the shim: a kill of the helper alone leaves its child.
  await untilEnded(pid, 'the job ended the shim');
  assert.equal(await serves(at), true);
  assert.ok(isRunning(service));
  assert.equal(await serves(at), true);
  assert.deepEqual(fellBack(at), []);
});

// Holds brigade-service C110.
test('GRIM-460: a service that Windows starts has the environment and folder it was given, value for value', ONLY_WINDOWS, async () => {
  const at = place();
  const main = join(work, 'says env.mjs');
  writeFileSync(main, `
    import net from 'node:net';
    import { until } from ${JSON.stringify(new URL('./wait.mts', import.meta.url).href)};
    const said = JSON.stringify({ env: process.env, cwd: process.cwd(), args: process.argv.slice(2) });
    net.createServer(socket => {
      socket.on('error', () => {});
      socket.on('data', () => socket.end(said, () => process.exit(0)));
    }).listen(process.argv[4]);
    // Nobody asked.
    until(() => false, 'a question').catch(() => process.exit(1));`);
  const env = {
    ...process.env,
    T_QUOTES: `a "b" 'c' \`d\``, T_SIGNS: '%PATH% $env:PATH $(1) & | ^ ;', T_SLASH: 'C:\\x\\', T_ACCENT: 'é ü ñ', T_EMOJI: '🧙', T_LINES: 'one\r\ntwo\n', T_EMPTY: '', T_LONG: 'x'.repeat(30000),
  };
  assert.deepEqual(await startApart({ main, ...at }, { env, limitMs: 10 * HANG_MS }), { isApart: true });
  const said = await new Promise<{ env: NodeJS.ProcessEnv; cwd: string; args: string[] }>((done, failed) => {
    let text = '';
    const socket = net.connect(at.address, () => socket.write('say'));
    socket.on('data', part => (text += part)).on('end', () => done(JSON.parse(text))).on('error', failed).setEncoding('utf8');
  });
  // Compared by name first, so that a failure prints no value of the runner's environment.
  assert.deepEqual(Object.keys(said.env).sort(), Object.keys(env).sort());
  assert.deepEqual(Object.keys(env).filter(name => said.env[name] !== (env as NodeJS.ProcessEnv)[name]), []);
  assert.deepEqual([said.cwd, said.args], [at.folder, ['service', at.folder, at.address]]);
});

// Holds brigade-service C111.
test('GRIM-460: when Windows does not start the service, it starts as a plain child and one log line says why', ONLY_WINDOWS, async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const pidFile = join(work, 'hung.pid');
  const writesPid = `require('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid))`;
  const pid = () => Number(readFileSync(pidFile, 'utf8'));
  // More than a pipe holds, so a shell that reads nothing leaves some of it unwritten.
  const large = { ...process.env, T_A: 'x'.repeat(30000), T_B: 'x'.repeat(30000), T_C: 'x'.repeat(30000) };
  const cases = {
    'is refused': [shellOf("process.stdin.resume().on('end', () => process.exit(9))"), '9'],
    'cannot be run': [{ shell: join(work, 'none.exe') }, 'error'],
    'exits with its input unread': [{ ...shellOf('process.exit(7)'), env: large }, '7'],
    'hangs': [{ ...shellOf(`${writesPid}; ${HANGS}`), limitMs: 60_000 }, 'timeout'],
    'says 0 and starts nothing': [{ ...shellOf(`${writesPid}; process.stdin.resume().on('end', () => process.exit(0))`), limitMs: 60_000 }, 'no answer'],
  } satisfies Record<string, [Shell, string]>;
  for (const [name, [options, why]] of Object.entries<[Shell, string]>(cases)) {
    const at = place();
    rmSync(pidFile, { force: true });
    // Its limit runs out only once the shell has done its part: it hangs, or it has ended. The launcher's sleep is an import
    // that the mocked clock does not reach, so the one is cut short; the other counts the limit by the date.
    if (why === 'timeout') cutShort(t, options!.limitMs!, pid, 'the shell that hangs wrote its pid');
    const started = startApart({ main: MAIN, ...at }, options);
    if (why === 'no answer') {
      await untilEnded(await wait(pid, 'the shell that says 0 wrote its pid'), 'the shell that says 0 has ended');
      t.mock.timers.tick(options!.limitMs!);
    }
    assert.deepEqual(await comes(started, `the start when the shell ${name}`), { isApart: false, why }, name);
    if (why === 'timeout') await untilEnded(pid(), 'the shell that hung was ended');
    // The wait is the connection: a service with none exits after a second.
    await waitFor(`the service answers when the shell ${name}`, () => answers(at));
    assert.deepEqual(fellBack(at), [why], name);
  }
});

/** A clock that moves only when the shim waits. What is due `later` is done before the shim tries again, so its limits race the launcher's and never the computer (GRIM-875). */
function standInClock() {
  let now = Date.now();
  const due: { at: number; act: () => unknown }[] = [];
  const later = (ms: number, act: () => unknown) => due.push({ at: now + ms, act });
  const clock: Clock = {
    now: () => now,
    async sleep(ms, value) {
      now += ms;
      for (let next; (next = due.findIndex(({ at }) => at <= now)) >= 0; ) await due.splice(next, 1)[0].act();
      return value!;
    },
  };
  return { clock, later };
}

/** Stands in for the service: it greets the shim, answers its one request, and ends when a newer copy asks, as the end of each test does. One that is preparing says so and ends. */
function standInService(at: Place, { isPreparing = false } = {}) {
  const service = net.createServer(socket => {
    socket.on('error', () => {});
    onLines(socket, line => {
      const message = JSON.parse(line);
      if (message.brigade === 'hello') send(socket, isPreparing ? { brigade: 'preparing' } : { brigade: 'welcome', version: VERSION });
      if (isPreparing || message.brigade === 'restart') service.close(), socket.end();
      if (message.id !== undefined) send(socket, { jsonrpc: '2.0', id: message.id, result: {} });
    });
  });
  return () => new Promise<void>(done => service.listen(at.address, done));
}

/** Runs a shim in this program and gives its answer to one request. */
async function answerOf(options: Parameters<typeof runShim>[0]) {
  const input = new PassThrough();
  const output = new PassThrough();
  const served = runShim({ ...options, input, output });
  const answer = new Promise<string>(done => createInterface({ input: output }).once('line', done));
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })}\n`);
  try {
    return JSON.parse(await comes(answer, 'the answer to initialize'));
  } finally {
    input.end();
    await served;
  }
}

// Holds brigade-service C111. No program runs here.
test('GRIM-460: a shim whose Windows start hangs is answered before it starts a second launcher', async () => {
  const at = place();
  const events: string[] = [];
  const { clock, later } = standInClock();
  const listen = standInService(at);
  // Stands in for the programs: the shell never ends by itself, and the plain child is the service, which takes a second to start.
  const run = ((program: string) => {
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), unref() {}, kill: () => events.push('the shell is ended') });
    if (program === 'shell') events.push('the shell hangs');
    else {
      events.push('the service starts as a plain child');
      later(1000, listen);
    }
    return child;
  }) as unknown as typeof spawn;

  const launchers: ReturnType<typeof startApart>[] = [];
  const launch = (to: Place, main: string) => {
    events.push('a launcher starts');
    const sleep: Clock['sleep'] = (ms, value) => new Promise(done => later(ms, () => (done(value!), started)));
    const started = startApart({ main, ...to }, { platform: 'win32', shell: 'shell', clock: { ...clock, sleep }, run });
    launchers.push(started);
    return started;
  };
  assert.deepEqual(await answerOf({ place: at, launch, clock }), { jsonrpc: '2.0', id: 1, result: {} });
  assert.deepEqual(events, ['a launcher starts', 'the shell hangs', 'the shell is ended', 'the service starts as a plain child']);
  assert.deepEqual(await launchers[0], { isApart: false, why: 'timeout' });
  assert.deepEqual(fellBack(at), ['timeout']);
});

// Holds brigade-service C71. Each row has the launchers in turn, the last for all after it: the second in which it ends, and in
// which its service answers, both from its start. Then the seconds at which the shim starts one, and the one in which it gives up.
const NEVER = Infinity;
for (const [name, launchers, starts, givesUp, isPreparing] of [
  ['a launcher that ends late gets the next one 5 seconds after its end', [[6, NEVER], [0, 1]], [0, 11]],
  ['a launcher that never ends is given 10 seconds, and the next one has the other 10', [[NEVER, NEVER], [3, 7]], [0, 10]],
  ['a launcher that ends after the next one started takes no time from that one', [[12, NEVER], [NEVER, NEVER]], [0, 10], 20],
  ['with no service at all the shim gives up after 20 seconds', [[0, NEVER]], [0, 5, 10, 15], 20],
  ['a service that ends while it is preparing gets a new launcher at once, and the shim 20 more seconds', [[1.05, 1], [0, NEVER]], [0, 1, 6, 11, 16], 21, true],
] as [string, [number, number][], number[], number?, boolean?][]) {
  test(`GRIM-875: ${name}`, async () => {
    const at = place();
    const { clock, later } = standInClock();
    const from = clock.now();
    const listen = standInService(at, { isPreparing });
    const started: number[] = [];
    const launch = () => {
      const [ends, answersIn] = launchers[Math.min(started.length, launchers.length - 1)];
      started.push(Math.floor((clock.now() - from) / 1000));
      later(answersIn * 1000, listen);
      return new Promise<void>(done => later(ends * 1000, done));
    };
    const { result, error } = await answerOf({ place: at, launch, clock });
    assert.deepEqual(started, starts);
    assert.deepEqual([result, error?.message], givesUp ? [undefined, 'The Brigade service did not start.'] : [{}, undefined]);
    if (givesUp) assert.equal(Math.floor((clock.now() - from) / 1000), givesUp);
  });
}

// Holds brigade-service C1.
test('GRIM-460: a service that starts late, while another holds the pipe, exits by itself, changes no file, and the first goes on', LIMIT, async () => {
  const at = place();
  const lead = shim(at);
  await lead.open();
  const files = () => readdirSync(at.folder, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile()).map(({ parentPath, name }) => [join(parentPath, name), readFileSync(join(parentPath, name), 'utf8')]).sort();
  const before = files();
  const late = spawn(process.execPath, [MAIN, 'service', at.folder, at.address], { cwd: at.folder, stdio: 'ignore', windowsHide: true });
  shims.add(late);
  const exit = new Promise(done => late.once('exit', done));
  await wait(() => late.exitCode !== null, 'the late service has ended');
  assert.equal(await exit, 0);
  assert.deepEqual(files(), before);
  assert.ok((await lead.ask('tools/list')).result);
  await lead.close();
});

// Reads the five logs since a time, and answers which of two texts each holds. A log that is off, or that it may not read, ends it with an error.
const READ_LOGS = `
$ErrorActionPreference = 'Stop'
$since = [DateTimeOffset]::FromUnixTimeMilliseconds([long]$env:TEST_SINCE).LocalDateTime
$secret = $env:TEST_HALF_A + $env:TEST_HALF_B
foreach ($log in 'Microsoft-Windows-WMI-Activity/Operational', 'Microsoft-Windows-PowerShell/Operational', 'Windows PowerShell', 'Application', 'System') {
  if (-not (Get-WinEvent -ListLog $log).IsEnabled) { throw ($log + ' is off') }
  try { $events = @(Get-WinEvent -FilterHashtable @{ LogName = $log; StartTime = $since }) }
  catch { if ($_.FullyQualifiedErrorId -like 'NoMatchingEventsFound*') { $events = @() } else { throw } }
  foreach ($event in $events) {
    $text = $event.ToXml()
    if ($text.Contains($secret)) { 'secret in ' + $log }
    if ($text.Contains($env:TEST_CONTROL)) { 'control in ' + $log }
  }
}
'read'
`;

// Holds brigade-service C114.
test('GRIM-460: no value of the environment reaches a file of the data folder or a Windows event log, however the start goes', ONLY_WINDOWS, async () => {
  const since = Date.now() - 1000;
  // Never whole in a command line or a script, which PowerShell logs.
  const halves = [`mark${process.pid}x`, `${Date.now()}end`];
  const secret = halves.join('');
  const env = { ...process.env, T_SECRET: secret, T_LAST: `${secret}${secret}` };
  // Passes the real script its input without the last 10 characters, which cuts the last variable.
  const cut = join(work, 'cut.mjs');
  writeFileSync(cut, `
    import { spawnSync } from 'node:child_process';
    import { readFileSync } from 'node:fs';
    const { status } = spawnSync(${JSON.stringify(POWERSHELL)}, ['-NoProfile', '-NonInteractive', '-Command', ${JSON.stringify(SCRIPT)}], { input: readFileSync(0).subarray(0, -10), timeout: 90_000, windowsHide: true });
    process.exit(status ?? 1);`);
  const missing = place();
  rmSync(missing.folder, { recursive: true });
  const cases = [
    [place(), { limitMs: 10 * HANG_MS }, { isApart: true }],
    // Windows refuses a folder that is not there, with a code of its own.
    [missing, { limitMs: 10 * HANG_MS }, { isApart: false, why: 'refused' }],
    // Out of time once the script has read its whole input.
    [place(), { args: ['-NoProfile', '-NonInteractive', '-Command', SCRIPT.replace('if (', 'Wait-Event\nif (')] }, { isApart: false, why: 'timeout' }],
    [place(), { limitMs: 10 * HANG_MS, shell: process.execPath, args: [cut] }, { isApart: false, why: '201' }],
  ] satisfies [{ folder: string; address: string; }, { limitMs: number; } | { args: string[]; } | { limitMs: number; shell: string; args: string[]; }, { isApart: boolean; } | { isApart: boolean; why: string; }][];
  for (const [at, options, expected] of cases) {
    const { isApart, why } = await startApart({ main: MAIN, ...at }, { env, ...options });
    const isWindowsCode = /^\d+$/.test(why!) && !['0', '201', '202'].includes(why!);
    assert.deepEqual({ isApart, ...(why === undefined ? {} : { why: isWindowsCode ? 'refused' : why }) }, expected);
    if (at !== missing) await waitFor('the service answers', () => answers(at));
    const files = readdirSync(at.folder, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile()).map(({ parentPath, name }) => join(parentPath, name));
    assert.deepEqual(files.filter(file => readFileSync(file).includes(secret)), []);
  }

  // PowerShell logs its own command line, and WMI a query that fails, so once both hold this text they hold what came
  // before it. The other three logs have no such mark: they are only known to be on and read.
  const control = `control${process.pid}x${Date.now()}`;
  const ps = (script: string, more?: NodeJS.ProcessEnv) => spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', script], { env: { ...process.env, ...more }, encoding: 'utf8', timeout: 90_000, windowsHide: true });
  ps(`Get-CimInstance -Query 'select * from ${control}'`);
  const said = await wait(() => {
    const { stdout, stderr } = ps(READ_LOGS, { TEST_SINCE: String(since), TEST_HALF_A: halves[0], TEST_HALF_B: halves[1], TEST_CONTROL: control });
    const isWhole = ['read', 'control in Windows PowerShell', 'control in Microsoft-Windows-WMI-Activity/Operational'].every(line => stdout.split(/\r?\n/).includes(line));
    if (!isWhole) throw new Error(stderr || `the control is not in both logs: ${stdout}`);
    return stdout;
  }, 'the five logs are read, with the control in two');
  assert.doesNotMatch(said, /secret/);
});
