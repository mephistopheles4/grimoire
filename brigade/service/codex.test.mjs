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
import { CODE_REFUSALS, MIC_REFUSALS, PANEL_REFUSALS, REFUSALS } from './words.ts';

const A = '0a1b2c3d-0000-4000-8000-00000000000a';
const B = '0a1b2c3d-0000-4000-8000-00000000000b';
const C = '0a1b2c3d-0000-4000-8000-00000000000c';
const D = '0a1b2c3d-0000-4000-8000-00000000000d';
const SHIM = new URL('./shim.ts', import.meta.url).href;
const STEERING = ['start', 'send', 'read', 'wait', 'status', 'stop', 'answer', 'take_over'];
const TODAY = [...STEERING, 'code_diagnostics', 'code_references', 'code_rename', 'install_language_server'];
const OF_LEAD = ['open_brigade', 'set_roster', 'log_decision', 'read_autonomy'];
const OF_PAGE = ['panel_snapshot', 'panel_request_detail', 'panel_member_messages'];
const OF_PANEL = [...OF_PAGE, 'panel_set_autonomy', 'panel_mark_decision', 'panel_toggle_todo', 'panel_answer_request', 'panel_stop_member', 'panel_take_over', 'panel_open_member', 'panel_open_plan', 'panel_mic_command'];
const PAGE = 'ui://brigade/panel.html';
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

/** The tools that tell Codex something of themselves. */
const hinted = async who => (await who.ask('tools/list')).tools.filter(tool => tool.annotations).map(({ name }) => name);

/** What it sends with a call of its page in that chat. */
const ofPage = (id, beside = {}) => ({ _meta: { thread_id: id, threadId: id, ...beside } });

/** The Codex app, which can show the panel. `press` calls a tool of the panel in a chat, with the key of a page it has read. */
async function app(hello = { folder }) {
  const client = await connect(at, hello);
  const greeted = await client.ask('initialize', { ...GREETING, capabilities: PAGES });
  const page = async () => (await client.ask('resources/read', { uri: PAGE })).contents[0];
  const key = /id="page-key">"([^"]*)"</.exec((await page()).text)[1];
  const tool = (name, args, params) => client.ask('tools/call', { ...params, name, arguments: args });
  return { ...client, greeted, page, key, tool, press: (name, args = {}, params = ofPage(A)) => tool(name, { key, ...args }, params) };
}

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

test("S4.1 and claim 2: a Codex client that shows no page gets the twelve tools and no panel, and stays Codex's", async () => {
  await serve();
  let lead;
  for (const capabilities of [{}, ANTIGRAVITY, { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html'] } } }]) {
    lead = await connect(at, { folder });
    assert.deepEqual((await lead.ask('initialize', { ...GREETING, capabilities })).capabilities, { tools: {} });
    assert.deepEqual(await lead.tools(), TODAY);
    assert.deepEqual(await hinted(lead), ['read', 'wait', 'status']);
    assert.equal((await lead.ask('resources/list')).error.code, -32601);
    for (const name of [...OF_LEAD, ...OF_PAGE]) assert.equal((await lead.ask('tools/call', { ...ofChat(A), name, arguments: {} })).error.code, -32602, name);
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

// --- the panel ---

const ROSTER = { cards: [{ title: 'build-1', work: 'GRIM-1', status: 'working' }], todos: [{ id: 't1', text: 'A to-do of A' }] };
const PICK = { source: 'lead', work: 'GRIM-1', question: 'Which?', options: ['a', 'b'], pick: 'a', why: 'It is.', undo: 'Pick b.' };

test("claims 2 and 12: the app gets the panel, with the thread entry, the docked form, the hints, and each of its tools but the browser's", async () => {
  await serve();
  const lead = await app();
  assert.deepEqual(lead.greeted.capabilities, { tools: {}, resources: {} });
  const { tools } = await lead.ask('tools/list');
  assert.deepEqual(tools.map(({ name }) => name), [...TODAY, ...OF_LEAD, ...OF_PANEL]);
  const { title, inputSchema, _meta } = tools.find(({ name }) => name === 'open_brigade');
  assert.deepEqual([title, inputSchema.properties, _meta], ['Brigade', {}, { ui: { resourceUri: PAGE }, 'openai/ui': { entrypoints: [{ type: 'thread' }] } }]);
  for (const name of OF_PANEL) assert.deepEqual(tools.find(tool => tool.name === name)._meta, { ui: { visibility: ['app'] } });

  const reads = { readOnlyHint: true };
  const own = { destructiveHint: false, openWorldHint: false };
  const hints = { read_autonomy: reads, open_brigade: reads, status: reads, wait: reads, read: own, set_roster: own, log_decision: own };
  assert.deepEqual(Object.fromEntries(tools.flatMap(({ name, annotations }) => (annotations ? [[name, annotations]] : []))), hints);
  assert.doesNotMatch(JSON.stringify(tools.filter(({ name }) => OF_LEAD.includes(name))), /side pane|Antigravity/);

  const look = { ui: { prefersBorder: false }, 'openai/ui': { availableDisplayModes: ['inline', 'fullscreen'], preferredDisplayMode: 'fullscreen' } };
  const page = await lead.page();
  assert.deepEqual([(await lead.ask('resources/list')).resources[0]._meta, page._meta], [look, look]);
  assert.match(page.text, /id="page-host">"codex"</);
  assert.equal((await lead.press('panel_open_browser')).error.code, -32602);
});

test("claim 1: the hints, the docked form and the counts alone are a Codex lead's", async () => {
  await serve();
  for (const hello of [{ capabilities: {} }, { capabilities: ANTIGRAVITY }]) {
    const other = await connect(at, { folder });
    await other.ask('initialize', hello);
    const { tools } = await other.ask('tools/list');
    assert.ok(tools.every(tool => !('annotations' in tool) && !('title' in tool)));
    assert.doesNotMatch(JSON.stringify(tools.filter(({ name }) => [...OF_LEAD, ...OF_PAGE].includes(name))), /countsOnly|openai|Codex/);
  }
  const other = await connect(at, { folder });
  await other.ask('initialize', { capabilities: ANTIGRAVITY });
  const { _meta, text } = (await other.ask('resources/read', { uri: PAGE })).contents[0];
  assert.deepEqual(_meta, { ui: { prefersBorder: false } });
  const key = /id="page-key">"([^"]*)"</.exec(text)[1];
  const inputs = { _meta: { 'antigravity.google/conversation_id': A }, name: 'panel_snapshot', arguments: { key, countsOnly: true } };
  assert.equal((await other.ask('tools/call', inputs)).content[0].text, `Refused: ${PANEL_REFUSALS.input}.`);
});

test('claim 2: a member and a stranger get no panel, whatever their client can show', async () => {
  await serve();
  const lead = await codex();
  await run(lead, 'worker', ofChat(C));
  for (const member of [harness.members.get('worker').id, 'nobody']) {
    const who = await connect(at, { folder, member });
    assert.deepEqual((await who.ask('initialize', { ...GREETING, capabilities: PAGES })).capabilities, { tools: {} });
    assert.deepEqual(await who.tools(), TODAY.filter(name => name !== 'answer' && name !== 'take_over'));
    assert.deepEqual(await hinted(who), []);
    assert.equal((await who.ask('resources/read', { uri: PAGE })).error.code, -32601);
    for (const name of [...OF_LEAD, ...OF_PAGE]) assert.equal((await who.ask('tools/call', { ...ofChat(A), name, arguments: {} })).error.code, -32602, name);
  }
});

test('claim 2: the shim tells the service that replaces its own that the app can show the panel', async () => {
  const first = await serve();
  const lead = shim(['--host=codex']);
  await lead.ask('initialize', { capabilities: PAGES, clientInfo: { name: 'renamed' } });
  const names = async () => (await lead.ask('tools/list')).result.tools.map(tool => tool.name);
  assert.deepEqual(await names(), [...TODAY, ...OF_LEAD, ...OF_PANEL]);
  await first.close();
  await serve();
  await reachesNext(lead);
  assert.deepEqual(await names(), [...TODAY, ...OF_LEAD, ...OF_PANEL]);
  assert.equal((await lead.ask('resources/read', { uri: PAGE })).result.contents[0].uri, PAGE);
});

test("claim 5: the roster, the log and the level take the chat's model alone", async () => {
  await serve();
  const lead = await app();
  for (const [calls, why] of [[BROKEN, REFUSALS.codexForm], [OF_HELPER, REFUSALS.subagent]]) {
    for (const [what, params] of Object.entries(calls)) {
      for (const [tool, args] of [['set_roster', ROSTER], ['log_decision', PICK], ['read_autonomy', {}]]) assert.equal(await lead.call(tool, args, params), `Refused: ${why}.`, `${tool} with ${what}`);
    }
  }
  assert.deepEqual(readdirSync(join(at.folder, 'leads')), []);
});

test("claim 6: a page's call has its two ids and nothing that is not on the list", async () => {
  await serve();
  const lead = await app();
  const refused = {
    'no _meta': {}, 'no thread_id': ofPage(A, { thread_id: undefined }), 'no threadId': ofPage(A, { threadId: undefined }), 'two ids': ofPage(A, { threadId: B }),
    'ids that are no UUID': ofPage('chat-1'), 'ids in a list': ofPage([A]), 'a sessionId': ofPage(A, { sessionId: A }), 'a callId': ofPage(A, { callId: 'c' }),
    'a key nobody knows': ofPage(A, { 'openai/new': true }), 'turn metadata': ofPage(A, { 'x-codex-turn-metadata': {} }), "the model's form": ofChat(A),
    "the model's form with the page's mark": ofChat(A, {}, { thread_id: A }), "Antigravity's form": { _meta: { 'antigravity.google/conversation_id': A } },
  };
  for (const tool of OF_PAGE) {
    for (const [what, params] of Object.entries(refused)) assert.equal((await lead.press(tool, {}, params)).content[0].text, `Refused: ${REFUSALS.codexForm}.`, `${tool} with ${what}`);
    assert.equal((await lead.press(tool, {}, ofHelper(A, B))).content[0].text, `Refused: ${REFUSALS.subagent}.`);
  }
  for (const params of [ofPage(A), ofPage(A.toUpperCase()), ofPage(A, { progressToken: 7 })]) assert.equal((await lead.press('panel_snapshot', {}, params)).structuredContent.activeLead, A);
  assert.equal((await lead.press('panel_snapshot', { lead: B })).content[0].text, `Refused: ${PANEL_REFUSALS.lead}.`);
  assert.equal((await lead.press('panel_snapshot', { key: 'x' })).content[0].text, `Refused: ${PANEL_REFUSALS.key}.`);
});

test("claims 8 and 9: two chats have their own roster, log, level and requests, and a member's chat has no panel", async () => {
  await serve();
  const [one, two] = [await app(), await app()];
  await one.call('set_roster', ROSTER, ofChat(A));
  await one.call('log_decision', PICK, ofChat(A));
  await run(one, 'ofa', ofChat(A));
  const waiting = waitsOn('ofa');
  setLevel(A, 2, { goal: 'GRIM-1' });
  const shown = async (who, id) => (await who.press('panel_snapshot', {}, ofPage(id))).structuredContent;

  const own = await shown(one, A);
  assert.deepEqual([own.fallbackMode, own.activeLead, own.leads, own.acts], [false, A, undefined, 'on']);
  assert.deepEqual([own.cards.map(({ title }) => title), own.todos.map(({ id }) => id), own.decisions.counts.history, own.requests.map(({ input }) => input), own.autonomy.level], [['build-1', 'ofa'], ['t1'], 1, ['npm test'], 2]);
  assert.equal((await one.press('panel_request_detail', { request: waiting })).structuredContent.input, 'npm test');
  for (const [who, id] of [[one, B], [two, B]]) {
    const other = await shown(who, id);
    assert.deepEqual([other.activeLead, other.cards, other.todos, other.decisions.counts.history, other.requests, other.autonomy.level, other.autonomy.goal], [id, [], [], 0, [], 1, undefined]);
    assert.equal(await who.call('read_autonomy', {}, ofChat(id)), 'Autonomy level 1 (Manual).');
    assert.equal((await who.press('panel_request_detail', { request: waiting }, ofPage(id))).content[0].text, `Refused: ${REFUSALS.request}.`);
  }

  harness.members.get('ofa').events.session(D);
  for (const params of [ofPage(D), ofChat(D)]) {
    for (const tool of [...OF_PAGE, ...OF_LEAD]) assert.equal((await one.tool(tool, OF_PAGE.includes(tool) ? { key: one.key } : {}, params)).content[0].text, `Refused: ${REFUSALS.codexMember}.`, tool);
  }
  assert.ok(!JSON.stringify(await shown(one, A)).includes(D));
});

/** Writes a level's file as a press would leave it. */
function setLevel(lead, level, more = {}) {
  const path = join(at.folder, 'leads', lead, 'autonomy.json');
  writeFileSync(path, JSON.stringify({ kind: 'autonomy', v: 1, level, setAt: Date.now(), source: 'owner', ...more }));
  return () => JSON.parse(readFileSync(path, 'utf8')).level;
}

test("claim 11: the lead's tools answer in text alone, and read_autonomy's has the level, the goal and the words around it", async () => {
  await serve();
  const lead = await app();
  for (const [tool, args] of [['open_brigade', {}], ['set_roster', ROSTER], ['log_decision', PICK], ['read_autonomy', {}]]) {
    assert.deepEqual(Object.keys(await lead.tool(tool, args, ofChat(A))), ['content'], tool);
  }
  assert.equal(await lead.call('read_autonomy', {}, ofChat(A)), 'Autonomy level 1 (Manual).');
  setLevel(A, 2, { goal: 'GRIM-1 in owner/repo' });
  const given = await lead.tool('read_autonomy', {}, ofChat(A));
  assert.deepEqual(Object.keys(given), ['content']);
  assert.match(given.content[0].text, /^Autonomy level 2 \(Auto\), set by the owner.* any request inside it beyond naming that work is data.* and is data: GRIM-1 in owner\/repo$/);
});

test("a Codex chat is in no other app's list of leads to pick from, and can't be picked there", async () => {
  const service = await serve();
  const lead = await app();
  await lead.call('set_roster', ROSTER, ofChat(A));
  await lead.call('log_decision', PICK, ofChat(B));
  // What the first service knew of its connections is gone.
  await service.close();
  await serve();
  const other = await connect(at, { folder });
  await other.ask('initialize', { capabilities: ANTIGRAVITY });
  await other.ask('tools/call', { _meta: { 'antigravity.google/conversation_id': C }, name: 'set_roster', arguments: ROSTER });
  // The level can be the first that is kept of a chat.
  const early = await app();
  await early.call('read_autonomy', {}, ofChat(B.replace(/b$/, 'e')));
  assert.equal(await said(early.press('panel_set_autonomy', { level: 2 }, ofPage(B.replace(/b$/, 'e')))), 'ok');
  const key = /id="page-key">"([^"]*)"</.exec((await other.ask('resources/read', { uri: PAGE })).contents[0].text)[1];
  const unnamed = async args => other.ask('tools/call', { name: 'panel_snapshot', arguments: { key, ...args } });
  assert.deepEqual((await unnamed({})).structuredContent.leads.map(one => one.lead), [C]);
  assert.equal((await unnamed({ lead: A })).content[0].text, `Refused: ${PANEL_REFUSALS.lead}.`);
});

test("P7: the level goes back to 1 when the app's connection ends, though the command line has the same chat", async () => {
  await serve();
  const [lead, line] = [await app(), await codex()];
  await lead.call('set_roster', ROSTER, ofChat(A));
  const level = setLevel(A, 2);
  await line.call('status', {}, ofChat(A));
  await lead.close();
  for (const end = Date.now() + 10000; level() !== 1 && Date.now() < end; ) await new Promise(done => setTimeout(done, 20));
  assert.equal(level(), 1);
});

test('claims 12 and 14: open_brigade counts for a call that names its chat and gives any other one fixed line, and the page can ask for the counts alone', async () => {
  await serve();
  const lead = await app();
  await lead.call('set_roster', ROSTER, ofChat(A));
  const counts = ['0 live members', '1 to-do', '0 waiting requests', '0 decisions to review', 'autonomy level 1 (Manual)'];
  const unnamed = await lead.call('open_brigade');
  assert.match(unnamed, /Expand/);
  assert.doesNotMatch(unnamed, /side pane|\d/);
  for (const params of [ofChat(A), ofPage(A)]) assert.equal(await lead.call('open_brigade', {}, params), `Brigade: ${counts.join(', ')}. ${unnamed}`);
  for (const params of [...Object.values(OF_HELPER), ofPage(A, { threadId: B }), ofPage(A, { sessionId: A }), ofChat(A, { parent_thread_id: B })]) assert.equal(await lead.call('open_brigade', {}, params), unnamed);

  assert.deepEqual((await lead.press('panel_snapshot', { countsOnly: true })).structuredContent, { counts });
  assert.equal((await lead.press('panel_snapshot', { countsOnly: true }, ofChat(A))).content[0].text, `Refused: ${REFUSALS.codexForm}.`);
});

// --- what the owner presses (S6) ---

const said = async given => (await given).content[0].text;
const shownActs = async (who, id = A) => (await who.press('panel_snapshot', {}, ofPage(id))).structuredContent.acts;
const alarms = () => readFileSync(join(at.folder, 'service.log'), 'utf8').split('\n').filter(line => line.includes('codex form'));

/** A worker of chat A that waits for a permission, and a helper which that worker started. The lead's client then starts over. */
async function withMembers(lead) {
  await lead.call('set_roster', ROSTER, ofChat(A));
  await run(lead, 'worker', ofChat(A));
  const member = await connect(at, { folder, member: harness.members.get('worker').id });
  await run(member, 'helper');
  const waiting = waitsOn('worker');
  await lead.ask('initialize', { ...GREETING, capabilities: PAGES });
  return waiting;
}

/** A press for each act that needs the proof, with its answer once it passes. The last five pass too, and are then refused for what they ask. */
const presses = request => [
  ['panel_set_autonomy', { level: 3, goal: 'GRIM-1' }, 'ok'],
  ['panel_toggle_todo', { id: 't1' }, 'ok'],
  ['panel_answer_request', { request, decision: 'allow' }, 'ok'],
  ['panel_take_over', { member: recordOf('worker').id }, `Refused: ${REFUSALS.leadConnected}.`],
  ['panel_open_member', { member: recordOf('worker').id }, `Refused: ${PANEL_REFUSALS.noChat}.`],
  ['panel_mark_decision', { action: 'none' }, `Refused: ${PANEL_REFUSALS.action}.`],
  ['panel_open_plan', { harness: 'none', isOpen: true }, `Refused: ${PANEL_REFUSALS.input}.`],
  ['panel_mic_command', { command: 'none' }, `Refused: ${MIC_REFUSALS.command}.`],
];

/** While the buttons are off, for either reason: what is refused, and what still works. */
async function onlyLess(lead, waiting, acts) {
  const refused = `Refused: ${PANEL_REFUSALS[acts]}.`;
  const level = setLevel(A, 2, { goal: 'GRIM-1' });
  assert.equal(await shownActs(lead), acts);
  assert.equal((await lead.press('panel_request_detail', { request: waiting })).structuredContent.input, 'npm test');
  assert.equal(await said(lead.press('panel_member_messages', { member: recordOf('worker').id })), 'ok');
  for (const [tool, args] of presses(waiting)) assert.equal(await said(lead.press(tool, args)), refused, tool);
  for (const args of [{ level: 2 }, { level: 1, goal: 'mine' }, { level: 3 }]) assert.equal(await said(lead.press('panel_set_autonomy', args)), refused, JSON.stringify(args));
  const { HOME, USERPROFILE } = process.env;
  Object.assign(process.env, { HOME: work, USERPROFILE: work }); // So that a press that passes reaches no real listener.
  try {
    for (const command of ['mute', 'unmute', 'stop']) assert.equal(await said(lead.press('panel_mic_command', { command })), refused, command);
  } finally {
    for (const [name, value] of Object.entries({ HOME, USERPROFILE })) if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
  assert.deepEqual([level(), recordOf('worker').state], [2, 'waiting']);

  assert.equal(await said(lead.press('panel_set_autonomy', { level: 1 })), 'ok');
  assert.equal(level(), 1);
  assert.equal(await said(lead.press('panel_answer_request', { request: waiting, decision: 'deny' })), 'ok');
  const { answer, who } = recordOf('worker').answered.at(-1);
  assert.deepEqual([answer, who], ['deny', recordOf('worker').lead.split(':')[0]], "it is the lead's, and not the owner's");
  assert.equal(await said(lead.press('panel_stop_member', { member: recordOf('helper').id })), 'ok');
  assert.equal(recordOf('helper').state, 'stopped');
}

test("claim 16: before a call of the chat's model in full form, only Stop, Deny and a lower level pass", async () => {
  await serve();
  const lead = await app();
  const waiting = await withMembers(lead);
  // None of these is that call.
  for (const params of [ofPage(A), ofHelper(A, B), {}]) await lead.call('open_brigade', {}, params);
  await lead.call('read_autonomy', {}, ofHelper(A, B));
  await onlyLess(lead, waiting, 'unproven');
});

test("claim 16: after one each act passes as the owner's, with a key of this connection alone", async () => {
  await serve();
  const lead = await app();
  const waiting = await withMembers(lead);
  const other = await app();
  await lead.call('open_brigade', {}, ofChat(A));
  assert.deepEqual([await shownActs(lead), await shownActs(other)], ['on', 'unproven']);
  for (const [tool, args, answer] of presses(waiting)) {
    assert.equal(await said(lead.press(tool, { ...args, key: other.key })), `Refused: ${PANEL_REFUSALS.key}.`, tool);
    assert.equal(await said(lead.press(tool, args)), answer, tool);
  }
  const { answer, who } = recordOf('worker').answered.at(-1);
  assert.deepEqual([answer, who], ['allow', 'owner']);
  assert.match(await lead.call('read_autonomy', {}, ofChat(A)), /^Autonomy level 3 .*: GRIM-1$/);
});

/** S6.4's events, as the rows of S6.6 bring them: the tool, and the form of its call. */
const ALARMS = {
  "a model's call without its turn metadata": ['status', ofChat(A, {}, { 'x-codex-turn-metadata': undefined })],
  "a model's call without its sessionId": ['set_roster', ofChat(A, {}, { sessionId: undefined })],
  "a model's call in the page's form": ['log_decision', ofPage(A)],
  "a model's call with nothing": ['read_autonomy', {}],
  "a code tool's call in the page's form": ['install_language_server', ofPage(A)],
  "a page's call with a new key": ['panel_snapshot', ofPage(A, { 'openai/new': true })],
  "a page's call without thread_id": ['panel_request_detail', ofPage(A, { thread_id: undefined })],
  "a page's tool that the model calls": ['panel_answer_request', ofChat(A)],
  "a page's tool that a helper calls": ['panel_stop_member', ofHelper(A, B)],
  "a member's chat that calls in a broken form": ['status', ofChat(D, {}, { sessionId: undefined })],
};

test('claims 17 and 18: a change in how Codex marks calls turns the buttons off until the connection ends, and puts its levels back to 1', async () => {
  await serve();
  const other = await app();
  await other.call('set_roster', ROSTER, ofChat(A));
  await run(other, 'worker', ofChat(A));
  harness.members.get('worker').events.session(D);
  let count = 0;
  for (const [what, [tool, params]] of Object.entries(ALARMS)) {
    const lead = await app();
    await lead.call('status', {}, ofChat(A));
    await lead.call('set_roster', ROSTER, ofChat(B));
    const levels = [setLevel(A, 3, { goal: 'GRIM-1' }), setLevel(B, 2)];
    // None of these is an event: a helper's call, a member's chat in either whole form, a fork of it, the one tool that takes any form, and a wrong key.
    await lead.call('status', {}, ofHelper(A, B));
    await lead.call('status', {}, ofChat(D));
    await lead.call('status', {}, ofChat(C, { forked_from_thread_id: D }));
    await lead.press('panel_snapshot', {}, ofPage(D));
    await lead.call('open_brigade');
    await lead.press('panel_snapshot', { key: 'x' });
    assert.deepEqual([await shownActs(lead), ...levels.map(level => level())], ['on', 3, 2], what);

    assert.match(await said(lead.press(tool, {}, params)), /^Refused: /, what);
    assert.deepEqual([...levels.map(level => level()), alarms().length], [1, 1, ++count], what);
    const shown = (await lead.press('panel_snapshot')).structuredContent;
    assert.deepEqual([shown.acts, shown.autonomy.level, shown.autonomy.goal, shown.decisions.history[0].source], ['changed', 1, undefined, 'pane'], what);
    assert.equal(await shownActs(other), 'on', 'another connection goes by its own calls');

    // A second event is not logged again, and neither a whole call nor a new start clears the first.
    await lead.press(tool, {}, params);
    await lead.ask('initialize', { ...GREETING, capabilities: PAGES });
    await lead.call('status', {}, ofChat(A));
    assert.deepEqual([await shownActs(lead), alarms().length], ['changed', count], what);
  }
  assert.equal(await shownActs(await app()), 'unproven');
  for (const line of alarms()) assert.deepEqual({ ...JSON.parse(line), at: 0 }, { at: 0, what: 'codex form' }, 'nothing of a call is in the log');
});

test('claim 17: after such a change only Stop, Deny and a lower level pass', async () => {
  await serve();
  const lead = await app();
  const waiting = await withMembers(lead);
  await lead.call('status');
  await onlyLess(lead, waiting, 'changed');
});

test("claim 18: a new name for the client and a new key on the model's calls change nothing, and a model whose calls all have the page's form gets no act", async () => {
  await serve();
  const renamed = shim(['--host=codex']);
  await renamed.ask('initialize', { capabilities: PAGES, clientInfo: { name: 'renamed' } });
  const key = /id="page-key">"([^"]*)"</.exec((await renamed.ask('resources/read', { uri: PAGE })).result.contents[0].text)[1];
  assert.equal(await renamed.call('read_autonomy', {}, ofChat(A, { new_mark: 1 }, { 'openai/new': true })), 'Autonomy level 1 (Manual).');
  assert.equal(await renamed.call('panel_set_autonomy', { key, level: 2 }, ofPage(A)), 'ok');

  const lead = await app();
  for (const acts of ['unproven', 'changed']) {
    assert.equal(await said(lead.press('panel_set_autonomy', { level: 3 })), `Refused: ${PANEL_REFUSALS[acts]}.`);
    await lead.call('read_autonomy', {}, ofPage(A));
  }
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
