// The Brigade panel in Claude's chat, through the service's pipe (GRIM-767): which tools a chat that draws pages gets,
// whose calls they take, and what a page there is answered. The page's own side is in tests/brigade-panel.test.mts.

import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULTS } from './names.ts';
import type { Place } from './names.ts';
import { APP_TOOLS, TOOLS_FOR } from './panel-tools.ts';
import { ownConfig } from './ports.ts';
import { waitingOf } from './panel-view.ts';
import { startService } from './service.ts';
import type { Service } from './service.ts';
import { checkout, connect, request, standIn, whyOf } from './stand-in.mts';
import { APP_WORDS, PANEL_REFUSALS } from './words.ts';

const LEAD = '0a1b2c3d-0000-4000-8000-00000000000a';
const OTHER = '0a1b2c3d-0000-4000-8000-00000000000b';
const PAGE = 'ui://brigade/panel.html';
const READS = ['panel_snapshot', 'panel_request_detail', 'panel_member_messages'];
const DRAWS = { capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } }, clientInfo: { name: 'claude-code', version: '2.1.358' } };

const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbc-')));
const folder = checkout(join(work, 'repo'));
const open: Service[] = [];
let at: Place, harness: ReturnType<typeof standIn>, count = 0;

beforeEach(() => {
  const data = join(work, `data-${count++}`);
  at = { folder: data, address: process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-brigade-claude-${process.pid}-${count}` : join(data, 's') };
  harness = standIn();
});

after(async () => {
  await Promise.all(open.map(service => service.close()));
  rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

const serve = async () => void open.push((await startService({ place: at, version: '0.0.1', settings: DEFAULTS, harnesses: new Map([['stand-in', harness]]) }))!);

const by = (id: unknown) => ({ _meta: { 'claudecode/toolUseId': id } });
type Given = { isError?: boolean; content: { text: string }[]; structuredContent?: any };

/** A Claude Code chat that draws pages. `page` is a call of the page in it, and `report` what its mod says of its lead. */
async function chat() {
  const client = await connect(at, { folder, paneKey: 1 });
  await client.ask('initialize', DRAWS);
  const { key } = JSON.parse(await client.call('status', { engine: { config: ownConfig(), pane: { key: true } } }));
  const tool = (name: string, args: object = {}, mark: unknown = 'toolu_mcp_call_1'): Promise<Given> => client.ask('tools/call', { ...by(mark), name, arguments: args });
  const report = async (fields: object = {}) => {
    const state = JSON.stringify({ session: LEAD, name: 'lead', roster: { cards: [], todos: [] }, ticks: { ticking: [], done: [] }, level: { level: 1, setAt: 0 }, log: null, marks: { kind: 'marks', v: 1, marks: [] }, ...fields });
    const mac = createHmac('sha256', Buffer.from(key, 'hex')).update(`report\n${createHash('sha256').update(state).digest('hex')}`).digest('hex');
    assert.equal(await client.call('status', { engine: { config: ownConfig(), pane: { report: { state, mac } } } }), '{}');
  };
  return { ...client, tool, report };
}
const refusal = (given: Given) => (given.isError ? whyOf(given.content[0].text) : `not refused: ${JSON.stringify(given)}`);
const requestOf = (name: string) => readdirSync(join(at.folder, 'records')).map(file => JSON.parse(readFileSync(join(at.folder, 'records', file), 'utf8'))).find(record => record.name === name).request.id;
const asks = (name: string, input = 'npm test') => {
  harness.members.get(name)!.events.asks({ kind: 'execute', title: 'Run', input, options: ['Allow once', 'Reject'], answer: () => true });
  return requestOf(name);
};

test('GRIM-767: a Claude chat that draws pages gets the panel and the tools that read it, each marked as reading', async () => {
  await serve();
  const lead = await chat();
  const { tools } = await lead.ask('tools/list');
  const ofPanel = tools.filter(({ name }: { name: string }) => name === 'open_brigade' || name.startsWith('panel_'));
  assert.deepEqual(ofPanel.map(({ name }: { name: string }) => name), ['open_brigade', ...READS]);
  for (const { name, annotations, _meta } of ofPanel) {
    assert.deepEqual(annotations, { readOnlyHint: true }, name);
    assert.deepEqual(_meta, { ui: name === 'open_brigade' ? { resourceUri: PAGE } : { visibility: ['app'] } }, name);
  }
  const { resources } = await lead.ask('resources/list');
  const look = { ui: { prefersBorder: false, preferredDisplayMode: 'fullscreen' } };
  assert.deepEqual(resources.find(({ uri }: { uri: string }) => uri === PAGE)?._meta, look);
  const [page] = (await lead.ask('resources/read', { uri: PAGE })).contents;
  assert.deepEqual(page._meta, look);
  assert.ok(page.text.includes('<script type="application/json" id="page-host">"claude-code"</script>'));

  const plain = await connect(at, { folder });
  await plain.ask('initialize', { clientInfo: DRAWS.clientInfo });
  assert.deepEqual((await plain.tools()).filter((name: string) => name === 'open_brigade' || name.startsWith('panel_')), []);
});

test("GRIM-767: a call without the page's own mark is refused, and a tool that Claude is not offered is refused with any mark", async () => {
  await serve();
  const lead = await chat();
  await lead.report();
  for (const mark of ['toolu_01AbC', 'toolu_plugin_1', 'call_toolu_mcp_call_1', '', 7, ['toolu_mcp_call_1'], null]) {
    for (const name of READS) assert.equal(refusal(await lead.tool(name, {}, mark)), `Refused: ${PANEL_REFUSALS.pageOnly}.`, `${name} by ${mark}`);
  }
  for (const { name } of APP_TOOLS.filter(({ name }) => !READS.includes(name))) {
    for (const mark of ['toolu_mcp_call_1', 'toolu_01AbC', null]) assert.match((await lead.ask('tools/call', { ...by(mark), name, arguments: {} })).error?.message, /has no such tool/, name);
  }
});

test("GRIM-767: the page shows the lead that the chat's own mod reported, as text too, and no other", async () => {
  await serve();
  const lead = await chat();
  const none = await lead.tool('panel_snapshot');
  assert.deepEqual([none.structuredContent.activeLead, none.structuredContent.leads, none.structuredContent.fallbackMode], [null, [], false]);

  await lead.report();
  await lead.call('start', request({ folder, name: 'tide-tables' }));
  const id = asks('tide-tables', 'npm run tides');
  const given = await lead.tool('panel_snapshot');
  assert.deepEqual(JSON.parse(given.content[0].text), given.structuredContent, 'Claude drops the data where a hook covers the tool, and never the text');
  const { activeLead, fallbackMode, requests, cards, canWake, sentence, mic } = given.structuredContent;
  assert.deepEqual([activeLead, fallbackMode, requests[0].id, cards[0].title], [LEAD, false, id, 'tide-tables']);
  assert.deepEqual([canWake, sentence, mic], [undefined, undefined, undefined], 'its mod puts lines into the chat, and the page none');

  assert.equal((await lead.tool('panel_request_detail', { request: id })).structuredContent.input, 'npm run tides');
  assert.deepEqual((await lead.tool('panel_member_messages', { member: cards[0].member.id })).structuredContent.isUntrusted, true);
  for (const name of READS) assert.equal(refusal(await lead.tool(name, { lead: OTHER, request: id, member: cards[0].member.id })).startsWith('Refused: '), true, name);
  assert.equal(refusal(await lead.tool('panel_snapshot', { lead: OTHER })), `Refused: ${PANEL_REFUSALS.lead}.`);

  const beside = await chat();
  await beside.report({ session: OTHER });
  assert.deepEqual((await beside.tool('panel_snapshot')).structuredContent.requests, [], "another chat's page has none of it");
});

test('GRIM-767: a call with nothing beside its input is refused as one with no mark', async () => {
  await serve();
  const lead = await chat();
  await lead.report();
  assert.equal(refusal(await lead.ask('tools/call', { name: 'panel_snapshot', arguments: {} })), `Refused: ${PANEL_REFUSALS.pageOnly}.`);
});

test("GRIM-767: the owner's list of rules names each tool that the app is offered, and no other", () => {
  const [, section] = readFileSync(new URL('../../docs/security/brigade.md', import.meta.url), 'utf8').split("#### The panel in Claude's chat");
  const rules = [...section.split('\n### ')[0].matchAll(/^ *\| `([^`]+)` \|/gm)].map(([, rule]) => rule);
  assert.deepEqual(rules.sort(), TOOLS_FOR['claude-code'].map(({ name }) => `mcp__plugin_grimoire_brigade__${name}`).sort());
});

test('GRIM-767: the card in the chat gets the counts and who waits on the owner, and nothing else', async () => {
  await serve();
  const lead = await chat();
  assert.deepEqual((await lead.tool('panel_snapshot', { countsOnly: true })).structuredContent, { counts: [], waiting: [] });
  await lead.report();
  for (const name of ['tide-tables', 'crane-hours']) await lead.call('start', request({ folder, name }));
  asks('tide-tables');
  assert.deepEqual((await lead.tool('panel_snapshot', { countsOnly: true })).structuredContent, {
    counts: ['2 live members', '0 to-dos', '1 waiting request', '0 decisions to review', 'autonomy level: Manual'],
    waiting: ['tide-tables'],
  });
});

test('GRIM-767: a session waits on the owner by its request, its entry on their list, its ask to rejoin or an open to-do, and is named once', () => {
  const member = (name: string, more: object = {}) => ({ id: `id-${name}`, name, state: 'working', ...more });
  const own = [member('asks', { request: { id: 'r1' } }), member('listed'), member('quiet'), member('left', { leadGone: true, request: { id: 'r2' } })];
  const leads = {
    roster: () => ({ value: { cards: [], todos: [{ id: 't1', text: 'One', session: 'has-a-to-do' }, { id: 't2', text: 'Two', session: 'done' }, { id: 't3', text: 'Three', session: 'ticked' }, { id: 't4', text: 'Four', session: 'asks' }, { id: 't5', text: 'Five' }] } }),
    ticks: () => ({ value: { done: ['t2'], ticking: [{ name: 't3', value: '1' }] } }),
  };
  const members = { of: () => own, rejoins: () => [{ name: 'back-again' }] };
  const entries = [{ member: 'id-listed', name: 'listed' }, { member: 'id-of-another-lead', name: 'another' }];
  assert.deepEqual(waitingOf({ leads, members } as never, 'c1', LEAD, entries as never), ['asks', 'listed', 'back-again', 'has-a-to-do']);
});

test('GRIM-767: a question of the page is held until there is something new to draw', async () => {
  await serve();
  const lead = await chat();
  await lead.report();
  await lead.call('start', request({ folder, name: 'tide-tables' }));
  const { epoch, version } = (await lead.tool('panel_snapshot', { page: 'p1' })).structuredContent.header;
  let isAnswered = false;
  const held = lead.tool('panel_snapshot', { page: 'p1', epoch, version }).finally(() => (isAnswered = true));
  await lead.tool('panel_snapshot', { countsOnly: true });
  await lead.tool('panel_snapshot', { countsOnly: true });
  assert.equal(isAnswered, false, 'later calls are answered before it');
  const id = asks('tide-tables');
  assert.equal((await held).structuredContent.requests[0].id, id);
});

test('GRIM-767: open_brigade tells the model in one line what waits, and shows the page to the owner', async () => {
  await serve();
  const lead = await chat();
  const said = async () => (await lead.tool('open_brigade', {}, 'toolu_01AbC')).structuredContent;
  const { byHand } = APP_WORDS['claude-code'];
  assert.deepEqual(await said(), { lead: null, says: byHand });
  await lead.report();
  assert.deepEqual(await said(), { lead: LEAD, says: `Brigade: 0 live members, 0 to-dos, 0 waiting requests, 0 decisions to review, autonomy level: Manual. ${byHand}` });
});
