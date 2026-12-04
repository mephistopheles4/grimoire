// Codex chats as leads (docs/spec/0022-brigade-panel-codex.md, S4): whose call it is, through
// the service's pipe, and what the shim that Codex starts says and answers, through a shim
// process. The claim numbers are that spec's S12.

import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { DEFAULTS, VERSION } from './names.ts';
import { startService } from './service.ts';
import { checkout, connect, request, standIn } from './stand-in.mjs';
import { CODE_REFUSALS, REFUSALS } from './words.ts';

const A = '0a1b2c3d-0000-4000-8000-00000000000a';
const B = '0a1b2c3d-0000-4000-8000-00000000000b';
const C = '0a1b2c3d-0000-4000-8000-00000000000c';
const D = '0a1b2c3d-0000-4000-8000-00000000000d';
const SHIM = new URL('./shim.ts', import.meta.url).href;
const STEERING = ['start', 'send', 'read', 'wait', 'status', 'stop', 'answer', 'take_over'];
const TODAY = [...STEERING, 'code_diagnostics', 'code_references', 'code_rename', 'install_language_server'];
const GREETING = { capabilities: {}, clientInfo: { name: 'codex-mcp-client', version: '0.173.0' } };
const PAGES = { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } };
const ANTIGRAVITY = { extensions: { 'com.google.antigravity/ui': {} } };

const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbx-')));
const folder = checkout(join(work, 'repo'));
const open = [];
const shims = [];
let at, harness, count = 0;

beforeEach(() => {
  const data = join(work, `data-${count++}`);
  mkdirSync(data);
  at = { folder: data, address: process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-brigade-codex-${process.pid}-${count}` : join(data, 's') };
  harness = standIn();
  rmSync(join(folder, '.claude'), { recursive: true, force: true });
});

after(async () => {
  for (const child of shims) child.kill();
  await Promise.all(open.map(service => service.close()));
  rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

/** Of the version the shims have, so that none asks it to make way for a real one. */
async function serve() {
  const service = await startService({ place: at, version: VERSION, settings: DEFAULTS, harnesses: new Map([['stand-in', harness]]) });
  open.push(service);
  return service;
}

/** What Codex sends with a call of the model in a chat. `turn` and `beside` change it: a key set to undefined is not sent. */
const ofChat = (id, turn = {}, beside = {}) => ({
  _meta: { threadId: id, sessionId: id, callId: 'call-1', 'x-codex-turn-metadata': { thread_id: id, session_id: id, thread_source: 'user', turn_id: 't', ...turn }, ...beside },
});
/** And of a helper agent of that chat, which has a thread of its own. */
const ofHelper = (id, own) => ofChat(id, { thread_id: own, thread_source: 'subagent', parent_thread_id: id, subagent_kind: 'worker' }, { threadId: own });

async function codex(hello = { folder }) {
  const client = await connect(at, hello);
  await client.ask('initialize', GREETING);
  return client;
}
const recordOf = name => readdirSync(join(at.folder, 'records')).map(file => JSON.parse(readFileSync(join(at.folder, 'records', file), 'utf8'))).find(record => record.name === name);
const run = (who, name, params) => who.call('start', request({ folder, name }), params);
const waitsOn = name => {
  harness.members.get(name).events.asks({ kind: 'execute', title: 'Run', input: 'npm test', options: ['Allow once', 'Reject'], answer: () => true });
  return recordOf(name).request.id;
};

/** A shim as a harness starts it, with the entry file's arguments. */
function shim(args, env = {}) {
  const code = `import { ownOptions, runShim } from ${JSON.stringify(SHIM)}; await runShim({ ...ownOptions(${JSON.stringify(args)}, process.env), place: ${JSON.stringify(at)} }); process.exit(0);`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], { cwd: work, env: { ...process.env, GRIMOIRE_BRIGADE_MEMBER: undefined, ...env }, stdio: ['pipe', 'pipe', 'inherit'] });
  shims.push(child);
  const waiting = new Map();
  let id = 0;
  createInterface({ input: child.stdout }).on('line', line => {
    const message = JSON.parse(line);
    waiting.get(message.id)?.(message);
  });
  const ask = (method, params = {}) =>
    new Promise(done => {
      waiting.set(++id, done);
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  return { ask, call: async (name, args = {}, params = {}) => (await ask('tools/call', { ...params, name, arguments: args })).result.content[0].text };
}

/** Settles once a shim has reached the service that is there now. Its first message can still go to one that has ended, and gets an error then. */
async function reachesNext(client) {
  for (let i = 0; i < 5; i++) if (!(await client.ask('ping')).error) return;
  assert.fail('the shim reached no service');
}

// --- who is a Codex client ---

test('claim 1: what Codex sends with a call means nothing on a connection of another client', async () => {
  await serve();
  const other = await connect(at, { folder });
  for (const params of [undefined, { capabilities: {}, clientInfo: { name: 'claude-code' } }]) {
    if (params) await other.ask('initialize', params);
    for (const meta of [ofChat(A), ofHelper(A, B), { _meta: { thread_id: A, threadId: A } }, {}]) assert.equal(await other.call('status', {}, meta), 'No members.');
  }
  // The code tools ask nothing of whose call it is, and an Antigravity helper's goes as far as any.
  const helper = { _meta: { 'antigravity.google/conversation_id': B, 'antigravity.google/root_conversation_id': A } };
  assert.equal(await other.call('install_language_server', { language: 'cobol' }, helper), `Refused: ${CODE_REFUSALS.installLanguage}.`);
  await run(other, 'worker', ofChat(A));
  assert.match(recordOf('worker').lead, /^c-[0-9a-f]+$/);
});

test('S4.1: a Codex client gets the twelve tools and no panel, also when it says it can show one, and stays Codex\'s', async () => {
  await serve();
  let lead;
  for (const capabilities of [{}, PAGES, ANTIGRAVITY]) {
    lead = await connect(at, { folder });
    assert.deepEqual((await lead.ask('initialize', { ...GREETING, capabilities })).capabilities, { tools: {} });
    assert.deepEqual(await lead.tools(), TODAY);
    assert.equal((await lead.ask('resources/list')).error.code, -32601);
    assert.equal((await lead.ask('tools/call', { ...ofChat(A), name: 'panel_snapshot', arguments: {} })).error.code, -32602);
  }
  await lead.ask('initialize', { capabilities: ANTIGRAVITY, clientInfo: { name: 'other' } });
  assert.deepEqual(await lead.tools(), TODAY);
  assert.equal(await lead.call('status'), `Refused: ${REFUSALS.codexForm}.`);
});

// --- whose call it is ---

const BROKEN = {
  'no _meta': {},
  'a _meta that is no object': { _meta: [A] },
  'no threadId': ofChat(A, {}, { threadId: undefined }),
  'no sessionId': ofChat(A, {}, { sessionId: undefined }),
  'no turn metadata': ofChat(A, {}, { 'x-codex-turn-metadata': undefined }),
  'turn metadata as text': ofChat(A, {}, { 'x-codex-turn-metadata': JSON.stringify(ofChat(A)._meta['x-codex-turn-metadata']) }),
  'no thread_id in it': ofChat(A, { thread_id: undefined }),
  'no session_id in it': ofChat(A, { session_id: undefined }),
  'no thread_source in it': ofChat(A, { thread_source: undefined }),
  'ids that are no UUID': ofChat('chat-1'),
  'ids with a path behind them': ofChat(`${A}/..`),
  'ids in a list': ofChat([A]),
  'a parent_thread_id': ofChat(A, { parent_thread_id: A }),
  'a parent_thread_id of null': ofChat(A, { parent_thread_id: null }),
  'a subagent_kind': ofChat(A, { subagent_kind: 'worker' }),
  'an outer thread_id': ofChat(A, {}, { thread_id: A }),
  "the page's form": { _meta: { thread_id: A, threadId: A } },
  "Antigravity's form": { _meta: { 'antigravity.google/conversation_id': A, 'antigravity.google/root_conversation_id': A } },
};
const OF_HELPER = {
  'the form of a helper agent': ofHelper(A, B),
  'another threadId': ofChat(A, {}, { threadId: B }),
  'another sessionId': ofChat(A, {}, { sessionId: B }),
  'another thread_id': ofChat(A, { thread_id: B }),
  'another session_id': ofChat(A, { session_id: B }),
  'the thread_source of a helper agent': ofChat(A, { thread_source: 'subagent' }),
  'a thread_source nobody knows': ofChat(A, { thread_source: 'other' }),
};

test("claim 4: a call that lacks one mark of the chat's model, or has one of something else, is refused every tool", async () => {
  await serve();
  const lead = await codex();
  await run(lead, 'worker', ofChat(A));
  const waiting = waitsOn('worker');
  const args = { start: request({ folder, name: 'second' }), answer: { request: waiting, decision: 'allow' }, install_language_server: { language: 'typescript' } };
  for (const [calls, why] of [[BROKEN, REFUSALS.codexForm], [OF_HELPER, REFUSALS.subagent]]) {
    for (const [what, params] of Object.entries(calls)) {
      for (const tool of TODAY) assert.equal(await lead.call(tool, args[tool] ?? { member: 'worker', message: 'x' }, params), `Refused: ${why}.`, `${tool} with ${what}`);
    }
  }
  // The mod's own inputs are no way round it.
  assert.equal(await lead.call('stop', { engine: { job: '0123abcd' } }, ofHelper(A, B)), `Refused: ${REFUSALS.subagent}.`);
  assert.deepEqual([recordOf('worker').state, recordOf('worker').answered, harness.members.size], ['waiting', [], 1]);
  assert.match(await lead.call('answer', args.answer, ofChat(A.toUpperCase())), /^Answered allow/);
});

test('claim 7: two chats on one connection, and two on two, see and steer their own members alone', async () => {
  await serve();
  const [one, two] = [await codex(), await codex()];
  await run(one, 'ofa', ofChat(A));
  await run(one, 'ofb', ofChat(B));
  await run(two, 'ofc', ofChat(C));
  const connection = recordOf('ofa').lead.split(':')[0];
  assert.deepEqual([recordOf('ofa').lead, recordOf('ofa').starter, recordOf('ofb').lead], [`${connection}:${A}`, `${connection}:${A}`, `${connection}:${B}`]);

  const waiting = waitsOn('ofa');
  for (const [who, id, own] of [[one, B, 'ofb'], [two, C, 'ofc']]) {
    const lines = (await who.call('status', {}, ofChat(id))).split('\n').slice(1).map(line => JSON.parse(line));
    assert.deepEqual(lines.filter(line => line.starter === 'you').map(line => line.name), [own]);
    assert.deepEqual(lines.find(line => line.name === 'ofa'), { name: 'ofa', harness: 'stand-in', repository: 'owner/repo', state: 'waiting', leadGone: false });
    assert.equal(await who.call('answer', { request: waiting, decision: 'allow' }, ofChat(id)), `Refused: ${REFUSALS.notYours}.`);
    assert.equal(await who.call('status', { request: waiting }, ofChat(id)), `Refused: ${REFUSALS.request}.`);
    for (const tool of ['send', 'read', 'wait', 'stop']) assert.equal(await who.call(tool, { member: 'ofa', message: 'x' }, ofChat(id)), `Refused: ${REFUSALS.notYours}.`, tool);
    assert.equal(await who.call('take_over', { member: 'ofa' }, ofChat(id)), `Refused: ${REFUSALS.leadConnected}.`);
  }
  assert.match(await one.call('status', { request: waiting }, ofChat(A)), /npm test/);
});

// --- a member's chat that comes back as a lead's ---

test("claim 9: a chat that is a Codex member's, live or ended, or a fork of one, leads nothing, and nobody is told its session", async () => {
  const first = await serve();
  let lead = await codex();
  await run(lead, 'live', ofChat(C));
  await run(lead, 'ended', ofChat(C));
  harness.members.get('live').events.session(A.toUpperCase());
  harness.members.get('ended').events.session(B);
  const waiting = waitsOn('live');
  await lead.call('stop', { member: 'ended' }, ofChat(C));
  assert.deepEqual([recordOf('live').session, recordOf('ended').session, recordOf('ended').state], [A.toUpperCase(), B, 'stopped']);

  const refusesBoth = async () => {
    for (const id of [A, B]) {
      const forms = { itself: ofChat(id), 'a helper of it': ofHelper(id, D), 'its threadId alone': { _meta: { threadId: id } }, 'its sessionId alone': { _meta: { sessionId: id } }, 'a fork of it': ofChat(D, { forked_from_thread_id: id.toUpperCase() }) };
      for (const [what, params] of Object.entries(forms)) {
        for (const tool of TODAY) assert.equal(await lead.call(tool, { request: waiting, decision: 'allow', language: 'typescript' }, params), `Refused: ${REFUSALS.codexMember}.`, `${tool} from ${what}`);
      }
    }
  };
  await refusesBoth();
  assert.equal(recordOf('live').state, 'waiting');
  for (const answer of [await lead.call('status', {}, ofChat(C)), await lead.call('status', { request: waiting }, ofChat(C)), await lead.call('stop', { member: 'live' }, ofChat(C))]) {
    assert.ok(!answer.toLowerCase().includes(A) && !answer.includes(B), answer);
  }

  // The next service knows them from the records. A fork of any other chat is a chat.
  await first.close();
  await serve();
  lead = await codex();
  await refusesBoth();
  assert.match(await lead.call('status', {}, ofChat(D, { forked_from_thread_id: C })), /"name":"live"/);
});

test("claim 9: a member's own connection is that member's, whatever Codex sends with its calls", async () => {
  await serve();
  const lead = await codex();
  await run(lead, 'worker', ofChat(C));
  const { id, events } = harness.members.get('worker');
  events.session(A);
  const member = await codex({ folder, member: id });
  for (const params of [ofChat(A), {}]) {
    assert.match(await member.call('status', {}, params), /"name":"worker"/);
    assert.equal(await member.call('answer', {}, params), `Refused: ${REFUSALS.leadOnly}.`);
  }
  const stranger = await codex({ folder, member: 'nobody' });
  for (const params of [ofChat(D), {}]) assert.equal(await stranger.call('status', {}, params), `Refused: ${REFUSALS.stranger}.`);
});

// --- the code tools ---

test('claim 10: the code tools refuse a Codex lead that was launched in a git checkout with a project', async () => {
  await serve();
  writeFileSync(join(folder, 'tsconfig.json'), '{}');
  writeFileSync(join(folder, 'a.ts'), 'export const foo = 1\n');
  const lead = await codex();
  const symbol = { file: 'a.ts', line: 1, symbol: 'foo' };
  for (const [tool, args] of Object.entries({ code_diagnostics: { file: 'a.ts' }, code_references: symbol, code_rename: { ...symbol, new_name: 'bar' } })) {
    assert.equal(await lead.call(tool, args, ofChat(A)), `Refused: ${CODE_REFUSALS.noWorktree}.`, tool);
    // Another client launched there gets as far as its language server.
    assert.equal(await (await connect(at, { folder })).call(tool, args), `Refused: ${CODE_REFUSALS.noTypescript}.`, tool);
  }
  // An install is for no worktree, so it gets as far as its input, as from Antigravity.
  assert.equal(await lead.call('install_language_server', { language: 'cobol' }, ofChat(A)), `Refused: ${CODE_REFUSALS.installLanguage}.`);
});

// --- the shim that Codex starts ---

test("claim 4: the shim's --host=codex makes a client of any name Codex's, also in the service that replaces its own", async () => {
  const first = await serve();
  const lead = shim(['--host=codex']);
  const isCodex = async () => {
    assert.deepEqual((await lead.ask('tools/list')).result.tools.map(tool => tool.name), TODAY);
    assert.equal(await lead.call('status', {}, ofChat(A)), 'No members.');
    assert.equal(await lead.call('status', {}, ofHelper(A, B)), `Refused: ${REFUSALS.subagent}.`);
    assert.equal(await lead.call('status'), `Refused: ${REFUSALS.codexForm}.`);
  };
  await lead.ask('initialize', { capabilities: ANTIGRAVITY, clientInfo: { name: 'renamed' } });
  await isCodex();
  await first.close();
  await serve();
  await reachesNext(lead);
  await isCodex();
});

test("claim 20: a shim with a member's id in its environment and --host=codex is that member", async () => {
  await serve();
  const lead = await codex();
  await run(lead, 'worker', ofChat(C));
  const waiting = waitsOn('worker');
  const member = shim(['--host=codex'], { GRIMOIRE_BRIGADE_MEMBER: harness.members.get('worker').id });
  await member.ask('initialize', GREETING);
  assert.deepEqual((await member.ask('tools/list')).result.tools.map(tool => tool.name), TODAY.filter(name => name !== 'answer' && name !== 'take_over'));
  assert.equal(await member.call('answer', { request: waiting, decision: 'allow' }, ofChat(A)), `Refused: ${REFUSALS.leadOnly}.`);
  assert.equal(await member.call('take_over', { member: 'worker' }, ofChat(A)), `Refused: ${REFUSALS.leadOnly}.`);
  assert.equal(recordOf('worker').state, 'waiting');
});

/** A service that only greets, with `welcome` in its greeting, stays when it is asked to make way, and answers each request with its method's name. */
async function pretend(welcome) {
  const seen = [];
  const sockets = [];
  const server = net.createServer(socket => {
    sockets.push(socket);
    socket.on('error', () => {});
    createInterface({ input: socket }).on('line', line => {
      const message = JSON.parse(line);
      seen.push(message);
      if (message.brigade === 'hello') socket.write(`${JSON.stringify({ brigade: 'welcome', version: VERSION, key: 'k', ...welcome })}\n`);
      if (message.brigade === 'restart') socket.write(`${JSON.stringify({ brigade: 'waits' })}\n`);
      if (message.id) socket.write(`${JSON.stringify({ jsonrpc: '2.0', id: message.id, result: { content: [{ type: 'text', text: message.method }] } })}\n`);
    });
  });
  await new Promise(done => server.listen(at.address, done));
  const close = () => new Promise(done => (server.close(done), sockets.forEach(socket => socket.destroy())));
  open.push({ close });
  return { seen, close };
}

test('claim 3: a shim for Codex answers each tool call itself while the service does not say that it knows Codex', async () => {
  const older = await pretend({ version: '0.0.1' });
  // An empty id is none: the service is sent none, and takes the connection for a lead.
  const [flagged, named, empty, other, member] = [shim(['--host=codex']), shim([]), shim(['--host=codex'], { GRIMOIRE_BRIGADE_MEMBER: '' }), shim([]), shim(['--host=codex', '--member=abc'])];
  for (const [client, params] of [[flagged, { capabilities: PAGES, clientInfo: { name: 'renamed' } }], [named, GREETING], [empty, GREETING], [other, { capabilities: ANTIGRAVITY }], [member, GREETING]]) await client.ask('initialize', params);
  // With `ui` true an older service would offer a panel.
  assert.deepEqual(older.seen.filter(({ brigade }) => brigade === 'client'), [
    { brigade: 'client', ui: false, host: 'codex', page: true },
    { brigade: 'client', ui: false, host: 'codex', page: false },
    { brigade: 'client', ui: false, host: 'codex', page: false },
    { brigade: 'client', ui: true },
    { brigade: 'client', ui: false, host: 'codex', page: false },
  ]);
  for (const client of [flagged, named, empty]) {
    const { result } = await client.ask('tools/call', { ...ofChat(A), name: 'status', arguments: {} });
    assert.deepEqual([result.isError, result.content[0].text], [true, `Refused: ${REFUSALS.olderService}.`]);
    assert.equal((await client.ask('tools/list')).result.content[0].text, 'tools/list');
  }
  assert.equal(older.seen.some(({ method }) => method === 'tools/call'), false);
  for (const client of [other, member]) assert.equal(await client.call('status'), 'tools/call');

  // It goes by what each service it reaches says.
  await older.close();
  await pretend({ hosts: ['codex'] });
  for (const client of [flagged, named, empty]) {
    await reachesNext(client);
    assert.equal(await client.call('status'), 'tools/call');
  }
});
