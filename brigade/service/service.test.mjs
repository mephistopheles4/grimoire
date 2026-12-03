// The Brigade service and its shim (docs/spec/0017-brigade-service.md), driven
// at their seams: a shim process's standard input and output, and the
// service's pipe. It also calls the few functions a shim process can't show: the
// start of a service with a harness, and the rules for names, versions, settings
// and allowed folders. The members and the steering tools are in members.test.mjs.
// The claim numbers are the spec's S10.
//
// Every test has a data folder and a pipe of its own, so none reaches a real
// service. A service a shim starts here exits three seconds after its last
// connection, so none outlives the run.

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { NOT_MAIN } from '../start.ts';
import { accountDigest } from './account.ts';
import { DEFAULTS, pipeAddress, readSettings, VERSION } from './names.ts';
import { startService } from './service.ts';
import { isNewer, mayStart, ownOptions } from './shim.ts';
import { checkout, connect, request, standIn } from './stand-in.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const SHIM = new URL('./shim.ts', import.meta.url).href;
const WINDOWS = process.platform === 'win32';
const TOOLS = [
  'start', 'send', 'read', 'wait', 'status', 'stop', 'answer', 'take_over',
  'code_diagnostics', 'code_references', 'code_rename', 'install_language_server',
];

// For the tests that wait for a service to end: one that never does fails them.
const LIMIT = { timeout: 60000 };
const IDLE_MS = 3000;
const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbs-')));
const shims = new Set();
let places = 0;

const sleep = ms => new Promise(done => setTimeout(done, ms));
async function until(what, holds, gap = 50) {
  for (const end = Date.now() + 20000; Date.now() < end; await sleep(gap)) if (await holds()) return;
  assert.fail(`timed out waiting until ${what}`);
}

function place() {
  const folder = join(work, String(places++));
  const address = WINDOWS ? `\\\\.\\pipe\\grimoire-brigade-test-${process.pid}-${places}` : join(folder, 's');
  mkdirSync(folder);
  writeFileSync(join(folder, 'settings.json'), JSON.stringify({ idleExitMinutes: IDLE_MS / 60000 }));
  return { folder, address };
}

const answers = ({ address }) =>
  new Promise(done => {
    const socket = net.connect(address, () => done(true));
    socket.on('connect', () => socket.destroy());
    socket.on('error', () => done(false));
  });

// A shim in a process of its own, as a harness runs one, and off Windows in a
// process group of its own, so that a test can kill the group.
function shim(at, options = {}, env = process.env) {
  const given = { place: at, allowedFolders: [HERE], ...options };
  const code = `import { runShim } from ${JSON.stringify(SHIM)}; await runShim(${JSON.stringify(given)}); process.exit(0);`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], { cwd: work, env, stdio: ['pipe', 'pipe', 'inherit'], detached: !WINDOWS });
  shims.add(child);
  const waiting = new Map();
  let id = 0;
  createInterface({ input: child.stdout }).on('line', line => {
    const message = JSON.parse(line);
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
  });
  const ask = (method, params = {}) => {
    const mine = ++id;
    const answer = new Promise((done, failed) => {
      const timer = setTimeout(() => failed(new Error(`no answer to ${method}`)), 25000);
      waiting.set(mine, message => (clearTimeout(timer), done(message)));
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: mine, method, params })}\n`);
    return answer;
  };
  return {
    child,
    ask,
    open: () => ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } }),
    close: () => new Promise(done => (child.once('exit', done), child.stdin.end())),
  };
}

after(async () => {
  for (const child of shims) child.kill();
  // The services the shims started end by themselves. Each look is a connection,
  // which starts the idle time again, so the looks are further apart than it is.
  await sleep(IDLE_MS + 500);
  for (let i = 0; i < places; i++) {
    const folder = join(work, String(i));
    const address = WINDOWS ? `\\\\.\\pipe\\grimoire-brigade-test-${process.pid}-${i + 1}` : join(folder, 's');
    await until(`service ${i} has ended`, async () => !(await answers({ address })), IDLE_MS + 500);
  }
  rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

test('claim 1: a shim with no service running starts one, and a lead lists twelve tools, the install tool not built yet', async () => {
  const at = place();
  assert.equal(await answers(at), false);
  const lead = shim(at);

  const { result } = await lead.open();
  assert.equal(result.serverInfo.name, 'grimoire-brigade');
  assert.equal(result.serverInfo.version, JSON.parse(readFileSync(join(HERE, '..', '..', '.claude-plugin', 'plugin.json'), 'utf8')).version);
  assert.equal(await answers(at), true);

  const listed = await lead.ask('tools/list');
  assert.deepEqual(listed.result.tools.map(t => t.name), TOOLS);
  const { result: install } = await lead.ask('tools/call', { name: 'install_language_server', arguments: {} });
  assert.equal(install.isError, true);
  assert.match(install.content[0].text, /not built/);
  assert.ok((await lead.ask('tools/call', { name: 'other', arguments: {} })).error);
  // The service as it ships starts Claude Code members: this start gets as far as its folder.
  const start = await lead.ask('tools/call', { name: 'start', arguments: request({ harness: 'claude-code', folder: work }) });
  assert.equal(start.result.content[0].text, `Refused: ${NOT_MAIN}.`);
  await lead.close();
});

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
    await holders[0].close();
  }
});

function leaveStaleSocket(address) {
  const code = `require('node:net').createServer().listen(${JSON.stringify(address)}, () => process.kill(process.pid, 'SIGKILL'))`;
  spawnSync(process.execPath, ['-e', code], { timeout: 10000 });
  assert.equal(existsSync(address), true);
}

test('claim 2: a shim outside the allowed folders starts no service, and says so', async () => {
  const at = place();
  const stray = shim(at, { allowedFolders: [join(work, 'plugins')] });
  const { error } = await stray.open();
  assert.match(error.message, /not an installed plugin/);
  assert.equal(await answers(at), false);
  await stray.close();

  mkdirSync(join(work, 'allowed', 'copy'), { recursive: true });
  mkdirSync(join(work, 'allowed-not'));
  assert.equal(mayStart(join(work, 'allowed', 'copy'), [join(work, 'missing'), join(work, 'allowed')]), true);
  assert.equal(mayStart(join(work, 'allowed-not'), [join(work, 'allowed')]), false);
  assert.equal(mayStart(work, [join(work, 'allowed')]), false);
  assert.equal(mayStart(join(work, 'allowed'), [join(work, 'missing')]), false);
  // A link in the allowed folder is judged by where it leads.
  symlinkSync(join(work, 'allowed-not'), join(work, 'allowed', 'link'), 'junction');
  assert.equal(mayStart(join(work, 'allowed', 'link'), [join(work, 'allowed')]), false);
});

test('claim 2, S3.3 and S3.5: the entry file allows only the installed plugins, and takes the member id from its flag or its environment', () => {
  const home = join(work, 'home');
  const other = join(work, 'config');
  const antigravity = join(home, '.gemini', 'config', 'plugins');
  assert.deepEqual(ownOptions([], {}, home), { allowedFolders: [join(home, '.claude', 'plugins', 'cache'), antigravity], member: undefined });
  assert.deepEqual(ownOptions(['--member=a1=b'], { CLAUDE_CONFIG_DIR: other }, home), { allowedFolders: [join(other, 'plugins', 'cache'), antigravity], member: 'a1=b' });
  const member = (args, given) => ownOptions(args, { GRIMOIRE_BRIGADE_MEMBER: given }, home).member;
  assert.deepEqual([member([], 'a1'), member(['--member=a1'], 'a1')], ['a1', 'a1']);
  // An id that is no member's: the service lets such a caller do nothing.
  assert.equal(member(['--member=a1'], 'b2'), 'two ids');
});

test('S3.3: the shim sends its launch folder and member id once, its account only as a digest, then each message as it came, and answers for a service that is cut off', async () => {
  const at = place();
  const seen = [];
  const server = net.createServer(socket => {
    socket.on('error', () => {});
    createInterface({ input: socket }).on('line', line => {
      seen.push(line);
      const { id, brigade, method } = JSON.parse(line);
      if (method === 'cut') return socket.destroy();
      if (brigade === 'account') return;
      socket.write(`${JSON.stringify(brigade ? { brigade: 'welcome', version: VERSION, key: 'k' } : { jsonrpc: '2.0', id, result: {} })}\n`);
    });
  });
  await new Promise(done => server.listen(at.address, done));
  const env = { ...process.env, ANTHROPIC_API_KEY: 'planted' };
  const member = shim(at, { member: 'abc123' }, env);
  await member.ask('tools/list', { odd: 'é' });
  await member.ask('ping');
  assert.deepEqual(JSON.parse(seen[0]), { brigade: 'hello', version: VERSION, folder: work, member: 'abc123' });
  assert.deepEqual(JSON.parse(seen[1]), { brigade: 'account', digest: accountDigest('k', env) });
  const spaced = '{ "method":"notifications/x",   "jsonrpc" : "2.0" }';
  member.child.stdin.write(`${spaced}\n`);
  await until('the last message arrives', () => seen.length === 5);
  assert.deepEqual(seen.slice(2), [
    '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{"odd":"é"}}',
    '{"jsonrpc":"2.0","id":2,"method":"ping","params":{}}',
    spaced,
  ]);
  assert.match((await member.ask('cut')).error.message, /ended before it answered/);
  assert.deepEqual((await member.ask('ping')).result, {});
  await member.close();
  await new Promise(done => server.close(done));
});

test('S3.12: the service outlives the shim that started it, when the whole process tree is killed', async () => {
  const at = place();
  const lead = shim(at);
  await lead.open();
  const gone = new Promise(done => lead.child.once('exit', done));
  if (WINDOWS) execFileSync('taskkill', ['/PID', String(lead.child.pid), '/T', '/F'], { stdio: 'ignore' });
  else process.kill(-lead.child.pid, 'SIGKILL');
  await gone;
  await sleep(500);
  assert.equal(await answers(at), true);
});

test('claim 29: the service exits when idle, and a connection or a live member keeps it', LIMIT, async () => {
  const at = place();
  const harness = standIn();
  const folder = checkout(join(work, 'idle'));
  const service = await startService({ place: at, version: VERSION, settings: { ...DEFAULTS, idleExitMs: 300 }, harnesses: new Map([['stand-in', harness]]) });
  let ended;
  service.done.then(why => (ended = why));

  const lead = await connect(at, { folder: work });
  await sleep(900);
  assert.equal(ended, undefined, 'a connection keeps it');

  await lead.call('start', request({ folder, name: 'idler' }));
  await lead.close();
  await sleep(900);
  assert.equal(ended, undefined, 'a live member keeps it');

  harness.members.get('idler').events.state('done');
  assert.equal(await service.done, 'idle');
  assert.equal(await answers(at), false);
});

test('claim 29 and S3.11: each limit has its default unless the settings file gives another that can be used', () => {
  const { folder } = place();
  const settings = join(folder, 'settings.json');
  const defaults = { idleExitMs: 600000, maxDepth: 2, maxMembers: 8, maxHeld: 20, agents: {}, languageServers: true, languageServerIdleMs: 900000, maxLanguageServers: 6 };
  assert.deepEqual(readSettings(folder), { ...defaults, idleExitMs: IDLE_MS });
  writeFileSync(settings, '{"maxDepth":3,"maxMembers":1,"maxHeld":5}');
  assert.deepEqual(readSettings(folder), { ...defaults, maxDepth: 3, maxMembers: 1, maxHeld: 5 });
  for (const text of ['{"idleExitMinutes":0}', '{"idleExitMinutes":"5"}', '{"idleExitMinutes":1e9}', '{"maxDepth":0,"maxMembers":1.5,"maxHeld":"9"}', '[]', 'null', '{']) {
    writeFileSync(settings, text);
    assert.deepEqual(readSettings(folder), defaults, text);
  }
  rmSync(settings);
  assert.deepEqual(readSettings(folder), defaults);
});

test('claim 30: a newer shim gets a restarted service of its version when no member lives, and an older shim is still served', LIMIT, async () => {
  const at = place();
  const old = await startService({ place: at, version: '0.0.2', settings: DEFAULTS });
  const older = shim(at, { version: '0.0.1' });
  assert.equal((await older.open()).result.serverInfo.version, '0.0.2');

  const newer = shim(at);
  assert.equal((await newer.open()).result.serverInfo.version, VERSION);
  assert.equal(await old.done, 'restart');

  // The older shim was cut off by the restart. Its next call reaches the new service.
  assert.deepEqual((await older.ask('tools/list')).result.tools.map(t => t.name), TOOLS);
  assert.equal((await older.open()).result.serverInfo.version, VERSION);
  await Promise.all([older.close(), newer.close()]);
});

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
  assert.equal(await old.done, 'restart');
  await until('the new service answers', () => answers(at));
  assert.equal((await newer.open()).result.serverInfo.version, VERSION);
  await newer.close();
});

test('claim 30: a newer shim that may not start a service does not end the one that runs', async () => {
  const at = place();
  const old = await startService({ place: at, version: '0.0.2', settings: DEFAULTS });
  const stray = shim(at, { allowedFolders: [] });
  assert.equal((await stray.open()).result.serverInfo.version, '0.0.2');
  await stray.close();
  assert.equal(await answers(at), true);
  await old.close();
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

test('S3.1: the pipe is named for the account on Windows and is a file in the data folder elsewhere', () => {
  assert.equal(pipeAddress('C:\\data', 'ada', 'win32'), '\\\\.\\pipe\\grimoire-brigade-ada');
  assert.equal(pipeAddress('/data', 'ada', 'linux'), join('/data', 'service.sock'));
});
