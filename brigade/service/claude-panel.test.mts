// The Brigade panel in Claude's chat, through the service's pipe (GRIM-767): which tools a chat that draws pages gets,
// whose calls they take, and what a page there is answered. The page's own side is in tests/brigade-panel.test.mts.

import { after, beforeEach, test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fakeGithub } from './fake-github.mts';
import { DEFAULTS } from './names.ts';
import type { Place } from './names.ts';
import { APP_TOOLS } from './panel-tools.ts';
import { ownConfig } from './ports.ts';
import { waitingOf } from './panel-view.ts';
import { startService } from './service.ts';
import { until } from './wait.mts';
import { CODEX_ASKS, LEAD_ENDS, MEMBER_ENDS, PANEL_ENDS } from '../allow-rules.ts';
import { LEAD_ONLY } from './members.ts';
import type { Caller } from './members.ts';
import type { Report } from './reports.ts';
import { openSeats } from './seats.ts';
import { projectFolder } from '../roster.ts';
import type { Service } from './service.ts';
import { browser as linkCatcher, checkoutFiles, connect, GIT_BY_FILES, request, standIn, whyOf } from './stand-in.mts';
import { APP_WORDS, PANEL_REFUSAL_NEXTS, PANEL_REFUSALS, REFUSALS, SEAT_REFUSALS, WEB_SAYS } from './words.ts';

const LEAD = '0a1b2c3d-0000-4000-8000-00000000000a';
const OTHER = '0a1b2c3d-0000-4000-8000-00000000000b';
const THIRD = '4e5f6a7b-0000-4000-8000-00000000000c';
const PAGE = 'ui://brigade/panel.html';
const READS = ['panel_snapshot', 'panel_request_detail', 'panel_member_messages'];
const PRESSES = [
  'panel_send_member', 'panel_set_autonomy', 'panel_mark_decision', 'panel_toggle_todo', 'panel_answer_request', 'panel_answer_entry', 'panel_answer_rejoin', 'panel_stop_member',
  'panel_take_over', 'panel_open_member', 'panel_open_terminal', 'panel_take_back', 'panel_open_plan', 'panel_dismiss', 'panel_clear_history', 'panel_open_browser', 'panel_send_line',
];
const DRAWS = { capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } }, clientInfo: { name: 'claude-code', version: '2.1.358' } };

const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbc-')));
const folder = checkoutFiles(join(work, 'repo'));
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

const serve = async (options: Partial<Parameters<typeof startService>[0]> = {}) => void open.push((await startService({ place: at, version: '0.0.1', settings: DEFAULTS, worktrees: GIT_BY_FILES, runs: fakeGithub({}).runs, harnesses: new Map([['stand-in', harness]]), ...options }))!);

const by = (id: unknown) => ({ _meta: { 'claudecode/toolUseId': id } });
type Given = { isError?: boolean; content: { text: string }[]; structuredContent?: any };

/** A Claude Code chat that draws pages. `page` is a call of the page in it, and `report` what its mod says of its lead. */
async function chat() {
  const client = await connect(at, { folder, paneKey: 1 });
  await client.ask('initialize', DRAWS);
  const { key } = JSON.parse(await client.call('status', { engine: { config: ownConfig(), pane: { key: true } } }, by('toolu_plugin_1')));
  const tool = (name: string, args: object = {}, mark: unknown = 'toolu_mcp_call_1'): Promise<Given> => client.ask('tools/call', { ...by(mark), name, arguments: args });
  const report = async (fields: object = {}) => {
    const state = JSON.stringify({ session: LEAD, name: 'lead', roster: { cards: [], todos: [] }, ticks: { ticking: [], done: [] }, level: { level: 1, setAt: 0 }, log: null, marks: { kind: 'marks', v: 1, marks: [] }, ...fields });
    const mac = createHmac('sha256', Buffer.from(key, 'hex')).update(`report\n${createHash('sha256').update(state).digest('hex')}`).digest('hex');
    assert.equal(await client.call('status', { engine: { config: ownConfig(), pane: { report: { state, mac } } } }, by('toolu_plugin_1')), '{}');
  };
  const browser = async (given: object) => JSON.parse(await client.call('status', { engine: { config: ownConfig(), browser: given } }, by('toolu_plugin_1')));
  /** As the mod does once it noticed the page: it takes a seat, and answers each press that it then hears of. */
  const seated = async () => {
    const { seat } = await browser({ sit: { session: LEAD } });
    const listen = (results: object[] = []) => browser({ seat, listen: { results } });
    // One call after another waits for the next press, as the mod's do.
    let hears = listen();
    hears.catch(() => {});
    /** What the mod got of one press, whose answer it gives as `result`, and what the page then got. */
    const pressed = async (name: string, args: object, result = 'done') => {
      const answer = tool(name, args);
      const early = answer.then(given => assert.fail(`answered before the mod heard of it: ${JSON.stringify(given)}`));
      const [{ id, ...act }] = (await Promise.race([hears, early])).presses;
      early.catch(() => {});
      hears = listen([{ id, result }]);
      hears.catch(() => {});
      return { act, given: await answer };
    };
    return { pressed };
  };
  return { ...client, tool, report, browser, seated };
}
const refusal = (given: Given) => (given.isError ? whyOf(given.content[0].text) : `not refused: ${JSON.stringify(given)}`);
const requestOf = (name: string) => readdirSync(join(at.folder, 'records')).map(file => JSON.parse(readFileSync(join(at.folder, 'records', file), 'utf8'))).find(record => record.name === name).request.id;
const asks = (name: string, input = 'npm test', given: unknown[] = []) => {
  harness.members.get(name)!.events.asks({ kind: 'execute', title: 'Run', input, options: ['Allow once', 'Reject'], answer: (isAllowed: boolean) => (given.push(isAllowed), true) });
  return requestOf(name);
};

// Holds brigade-panel C177.
test('GRIM-767: a Claude chat that draws pages gets the panel, and of its tools the reads alone are marked as reading', async () => {
  await serve();
  const lead = await chat();
  const { tools } = await lead.ask('tools/list');
  const ofPanel = tools.filter(({ name }: { name: string }) => name === 'open_brigade' || name.startsWith('panel_'));
  assert.deepEqual(ofPanel.map(({ name }: { name: string }) => name), ['open_brigade', ...READS, ...PRESSES]);
  for (const { name, annotations, _meta } of ofPanel) {
    assert.deepEqual(annotations, PRESSES.includes(name) ? undefined : { readOnlyHint: true }, name);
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

// Holds brigade-panel C177.
test("GRIM-767: a call without the page's own mark is refused, and a tool that Claude is not offered is refused with any mark", async () => {
  await serve();
  const lead = await chat();
  await lead.report();
  for (const mark of ['toolu_01AbC', 'toolu_plugin_1', 'call_toolu_mcp_call_1', '', 7, ['toolu_mcp_call_1'], null]) {
    for (const name of [...READS, ...PRESSES]) assert.equal(refusal(await lead.tool(name, {}, mark)), `Refused: ${PANEL_REFUSALS.pageOnly}.`, `${name} by ${mark}`);
  }
  for (const { name } of APP_TOOLS.filter(({ name }) => ![...READS, ...PRESSES].includes(name))) {
    for (const mark of ['toolu_mcp_call_1', 'toolu_01AbC', null]) assert.match((await lead.ask('tools/call', { ...by(mark), name, arguments: {} })).error?.message, /has no such tool/, name);
  }
});

// Holds brigade-panel C177.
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
  const inputs = { panel_snapshot: {}, panel_request_detail: { request: id }, panel_member_messages: { member: cards[0].member.id } };
  for (const [name, args] of Object.entries(inputs)) assert.equal(refusal(await lead.tool(name, { ...args, lead: OTHER })), `Refused: ${PANEL_REFUSALS.lead}.`, name);
  assert.equal(refusal(await lead.tool('panel_snapshot', { lead: OTHER })), `Refused: ${PANEL_REFUSALS.lead}.`);

  const beside = await chat();
  await beside.report({ session: OTHER });
  assert.deepEqual((await beside.tool('panel_snapshot')).structuredContent.requests, [], "another chat's page has none of it");
});

// Holds brigade-panel C177.
test('GRIM-767: a call with nothing beside its input is refused as one with no mark', async () => {
  await serve();
  const lead = await chat();
  await lead.report();
  assert.equal(refusal(await lead.ask('tools/call', { name: 'panel_snapshot', arguments: {} })), `Refused: ${PANEL_REFUSALS.pageOnly}.`);
});

// Holds brigade-panel C177.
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

// Holds brigade-panel C177.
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

// Holds brigade-panel C177.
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

// Holds brigade-panel C177.
test('GRIM-767: open_brigade tells the model in one line what waits, and shows the page to the owner', async () => {
  await serve();
  const lead = await chat();
  const said = async () => (await lead.tool('open_brigade', {}, 'toolu_01AbC')).structuredContent;
  const { byHand } = APP_WORDS['claude-code'];
  assert.deepEqual(await said(), { lead: null, says: byHand });
  await lead.report();
  assert.deepEqual(await said(), { lead: LEAD, says: `Brigade: 0 live members, 0 to-dos, 0 waiting requests, 0 decisions to review, autonomy level: Manual. ${byHand}` });
});

// Holds brigade-panel C179.
test('GRIM-767: a press for a member acts as the owner does, on this lead alone', async () => {
  await serve();
  const lead = await chat();
  await lead.report();
  await lead.call('start', request({ folder, name: 'tide-tables' }));
  const given: unknown[] = [];
  const id = asks('tide-tables', 'npm test', given);
  const { member } = (await lead.tool('panel_snapshot')).structuredContent.cards[0];
  await lead.tool('panel_request_detail', { request: id });
  assert.equal(refusal(await lead.tool('panel_answer_request', { request: id, decision: 'allow' }, 'toolu_01AbC')), `Refused: ${PANEL_REFUSALS.pageOnly}.`);
  assert.deepEqual(given, [], 'the model allows nothing');
  assert.equal((await lead.tool('panel_answer_request', { request: id, decision: 'allow' })).isError, undefined);
  assert.deepEqual(given, [true]);
  assert.deepEqual((await lead.tool('panel_snapshot')).structuredContent.requests, []);
  assert.equal((await lead.tool('panel_dismiss', { cards: [{ title: 'tide-tables', member: member.id }], isDismissed: true })).structuredContent.isDismissed, true);
  assert.equal((await lead.tool('panel_open_plan', { harness: 'autonomy', isOpen: false })).structuredContent.isOpen, false);

  const beside = await chat();
  await beside.report({ session: OTHER });
  for (const [name, args] of [['panel_stop_member', {}], ['panel_send_member', { text: 'Stop.' }], ['panel_open_terminal', {}]] as [string, object][]) assert.equal(refusal(await beside.tool(name, { member: member.id, ...args })), `Refused: ${REFUSALS.member}.`, name);
  assert.equal(refusal(await beside.tool('panel_stop_member', { lead: LEAD, member: member.id })), `Refused: ${PANEL_REFUSALS.lead}.`);
  assert.equal((await lead.tool('panel_stop_member', { member: member.id })).isError, undefined);
});

// Holds brigade-panel C179.
test("GRIM-767: what the chat's mod does reaches it from the page, once it has a seat, and is refused until then", async () => {
  const { web, links, signIn } = linkCatcher();
  await serve({ web });
  const lead = await chat();
  const entry = { id: '1', at: 1000, level: 2, source: 'lead', waiting: false, work: 'GRIM-1', question: 'Which?', options: ['a', 'b'], pick: 'a', why: 'It is.', undo: 'Pick b.', revisit: '', answers: '' };
  await lead.report({ roster: { cards: [], todos: [{ id: 't1', text: 'Read the tide tables' }] }, log: { kind: 'decisions', v: 1, next: 2, project: null, entries: [entry] } });
  const before = (await lead.tool('panel_snapshot')).structuredContent;
  const flag = { action: 'flag', ids: [before.decisions.toReview.entry.key] };
  const acts: [string, object][] = [['panel_set_autonomy', { level: 2 }], ['panel_mark_decision', flag], ['panel_toggle_todo', { id: 't1', isTicked: true }], ['panel_send_line', { line: 'Merge PR #7 in o/r.' }], ['panel_open_browser', {}]];
  for (const [name, args] of acts) assert.equal(refusal(await lead.tool(name, args)), `Refused: ${PANEL_REFUSALS.noSeat}.`, name);
  assert.deepEqual([(await lead.tool('panel_snapshot')).structuredContent.header.version, links], [before.header.version, []], 'a refused press changes nothing');
  const { pressed } = await lead.seated();
  const level = await pressed('panel_set_autonomy', { lead: LEAD, level: 2 });
  assert.deepEqual([level.act, level.given.structuredContent.level], [{ act: 'level', level: 2 }, 2]);
  assert.deepEqual((await pressed('panel_mark_decision', flag)).act, { act: 'mark', state: 'flagged', entries: [{ id: '1', at: 1000 }] });
  assert.equal((await lead.tool('panel_open_browser')).structuredContent.isOpen, true);
  assert.equal(links.length, 1);
  await (await signIn()).leave();
  assert.deepEqual((await pressed('panel_send_line', { line: 'Merge PR #7 in o/r.' })).act, { act: 'say', line: 'Merge PR #7 in o/r.' });
  const { act, given } = await pressed('panel_toggle_todo', { id: 't1', isTicked: true });
  assert.deepEqual([act, given.isError], [{ act: 'tick', todo: 't1', isTicked: true }, undefined]);
  assert.deepEqual((await pressed('panel_send_line', { lead: LEAD, line: 'Go on.' }, 'waiting')).given.structuredContent, { how: 'waiting' });
});

// Holds brigade-panel C179.
test('GRIM-767: the seat of another connection takes no press of this page', async () => {
  await serve();
  const [lead, beside] = [await chat(), await chat()];
  await beside.report();
  await beside.tool('panel_snapshot');
  await beside.seated();
  await lead.report();
  assert.equal(refusal(await lead.tool('panel_send_line', { line: 'Go on.' })), `Refused: ${PANEL_REFUSALS.noSeat}.`);
});

// Holds brigade-service C198.
test("GRIM-767: a status call with the mod's own input is taken from the mod alone", async () => {
  await serve();
  const lead = await chat();
  await lead.report();
  await lead.tool('panel_snapshot');
  const sit = { engine: { config: ownConfig(), browser: { sit: { session: LEAD } } } };
  for (const mark of ['toolu_01AbC', 'toolu_mcp_call_1', 'call_1', '', 7, null]) {
    assert.equal(refusal(await lead.tool('status', sit, mark)), `Refused: ${SEAT_REFUSALS.mark}.`, String(mark));
    for (const own of ['browser', 'pane', 'voice', 'phone', 'queue', 'copy']) {
      assert.equal(refusal(await lead.tool('status', { engine: { config: ownConfig(), [own]: {} } }, mark)), `Refused: ${SEAT_REFUSALS.mark}.`, own);
    }
  }
  assert.match((await lead.tool('status', sit, 'toolu_plugin_1')).content[0].text, /"seat"/);
  const other = await connect(at, { folder });
  await other.ask('initialize', { clientInfo: { name: 'other' } });
  assert.equal(refusal(await other.ask('tools/call', { ...by('toolu_01AbC'), name: 'status', arguments: sit })), `Refused: ${SEAT_REFUSALS.client}.`, "the model's mark, from any client");
  assert.equal((await lead.tool('status', {}, 'toolu_01AbC')).isError, undefined, 'its own look at its members goes on');
});

// Holds brigade-service C196.
test('GRIM-818: each tool that a model is offered in an app has a line on what its allow rule ends, and no other tool has', async () => {
  await serve();
  type Listed = { name: string; annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; openWorldHint?: boolean }; _meta?: { ui?: { visibility?: string[] } } };
  const ofModel = async (hello: object): Promise<Listed[]> => {
    const lead = await connect(at, { folder });
    await lead.ask('initialize', hello);
    return (await lead.ask('tools/list')).tools.filter(({ _meta }: Listed) => _meta?.ui?.visibility === undefined || _meta.ui.visibility.includes('model'));
  };
  const names = (tools: Listed[]) => tools.map(({ name }) => name).sort();
  const lines = Object.keys({ ...MEMBER_ENDS, ...LEAD_ENDS });
  assert.deepEqual(names(await ofModel(DRAWS)), [...lines, 'open_brigade'].sort());
  assert.deepEqual(names(await ofModel({ capabilities: { extensions: { 'com.google.antigravity/ui': {} } }, clientInfo: { name: 'antigravity' } })), [...lines, ...Object.keys(PANEL_ENDS)].sort());
  const codex = await ofModel({ ...DRAWS, clientInfo: { name: 'codex-mcp-client' } });
  assert.deepEqual(names(codex), [...lines, ...Object.keys(PANEL_ENDS)].sort());
  // Codex asks unless a tool says that it only reads, or that it destroys nothing and reaches nothing outside.
  const asks = codex.filter(({ annotations: { readOnlyHint, destructiveHint, openWorldHint } = {} }) => !readOnlyHint && !(destructiveHint === false && openWorldHint === false));
  assert.deepEqual(names(asks), [...CODEX_ASKS].sort());
  assert.deepEqual(Object.keys(LEAD_ENDS).filter(name => name !== 'restart' && !name.startsWith('skill_page_')).sort(), [...LEAD_ONLY].sort());
});

/** The sessions folder that the service reads the titles in, and not the one of whoever runs this. */
function titlesFolder(t: TestContext): string {
  const config = join(work, `titled-${count}`);
  const sessions = join(config, 'sessions');
  mkdirSync(sessions, { recursive: true });
  const before = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = config;
  t.after(() => (before === undefined ? delete process.env.CLAUDE_CONFIG_DIR : (process.env.CLAUDE_CONFIG_DIR = before)));
  return sessions;
}

// Holds brigade-panel C194 and brigade-service C202.
test('GRIM-859: a Claude Code lead that typed nothing is on every page\'s list, and takes a seat once it is picked there', async t => {
  writeFileSync(join(titlesFolder(t), '1.json'), JSON.stringify({ sessionId: LEAD, cwd: folder, name: 'Tide tables', status: 'busy', statusUpdatedAt: 1, startedAt: 1 }));
  const { web, links, signIn } = linkCatcher();
  await serve({ web });
  const lead = await chat();
  await lead.report();
  const waits = async () => JSON.parse(await lead.call('status', { engine: { config: ownConfig(), pane: { waiting: true } } }, by('toolu_plugin_1'))).wantsSeat;
  const service = open.at(-1)!;
  await service.web.open(OTHER);
  const linked = await signIn();
  await service.web.open('');
  const app = await signIn();
  assert.equal(links[0]!.port, links[1]!.port);
  assert.deepEqual((await linked.snapshot()).leads.map((one: { lead: string }) => one.lead), [LEAD], 'also on a page of a link');
  const { data } = await app.call('panel_keep');
  assert.match(data.key, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual((await app.snapshot()).leads.map((one: { lead: string; folder: string; harness: string }) => [one.lead, one.folder, one.harness]), [[LEAD, basename(folder), 'Claude Code']]);
  // The title that the app gives the chat, in place of the name its mod reports. The page gets no path.
  const [titled] = await until(async () => {
    const { leads } = await app.snapshot();
    return leads[0].title === 'Tide tables' && leads;
  }, 'the title is read');
  const { updatedAt, ...shown0 } = titled;
  assert.deepEqual(shown0, { lead: LEAD, harness: 'Claude Code', folder: basename(folder), title: 'Tide tables', activeAt: 1, startedAt: 1, isWorking: true, sessions: 0 });
  assert.equal(await waits(), undefined, 'the list asks for nothing');

  // The pick shows it, and asks its mod for the seat.
  const shown = await app.snapshot({ lead: LEAD });
  assert.deepEqual([shown.activeLead, shown.autonomy.level], [LEAD, 1]);
  assert.equal(await waits(), true);
  for (const [tool, inputs] of [['panel_set_autonomy', { level: 2 }], ['panel_mark_decision', { action: 'mark_all_read', digest: 'x' }], ['panel_toggle_todo', { id: 't1' }], ['panel_send_line', { line: 'Go on.' }]] as const) {
    assert.equal((await app.call(tool, { lead: LEAD, ...inputs })).refused, `Refused: ${PANEL_REFUSALS.noSeat}.`, tool);
  }
  assert.equal(existsSync(join(at.folder, 'leads', LEAD)), false, 'a refused press writes nothing');
  // Not every kind of page says when it closes, so a page's last look counts for 30 seconds.
  const before = Date.now();
  await app.snapshot({ lead: LEAD });
  const after = Date.now();
  await app.closes();
  t.mock.timers.enable({ apis: ['Date'], now: before + 29_999 });
  assert.equal(await waits(), true);
  t.mock.timers.setTime(after + 30_000);
  assert.equal(await waits(), undefined, 'a page that is gone asks for no seat');
  t.mock.timers.reset();
  await linked.snapshot({ lead: LEAD });
  assert.equal(await waits(), true, 'a page of a link asks for it too');
  await linked.snapshot();
  assert.equal(await waits(), undefined, 'and no more once it is back on the list');
  await app.snapshot({ lead: LEAD });
  // A connection of the same session that reports later is the one, on one row.
  const twin = await chat();
  await twin.report();
  assert.equal((await app.snapshot({ lead: LEAD })).leads.length, 1);
  assert.equal(await waits(), undefined);
  const ofTwin = async (pane: object) => JSON.parse(await twin.call('status', { engine: { config: ownConfig(), pane } }, by('toolu_plugin_1')));
  assert.equal((await ofTwin({ waiting: true })).wantsSeat, true);
  // Its reads stop, and what it reported goes with them.
  await ofTwin({ stopped: true });
  assert.equal(await waits(), true);

  const { seat } = await lead.browser({ sit: { session: LEAD } });
  assert.equal(await waits(), undefined);
  // Also when the other window of the chat reports after the one that has the seat.
  await twin.report();
  assert.deepEqual((await linked.snapshot()).leads.map((one: { lead: string }) => one.lead), [LEAD]);
  assert.equal((await app.snapshot()).leads.length, 1, 'once, not twice');
  await ofTwin({ stopped: true });
  const heard = lead.browser({ seat, listen: { results: [] } });
  const pressed = app.call('panel_set_autonomy', { lead: LEAD, level: 2 });
  const [{ id, ...act }] = (await heard).presses;
  assert.deepEqual(act, { act: 'level', level: 2 });
  const next = lead.browser({ seat, listen: { results: [{ id, result: 'done' }] } });
  assert.equal((await pressed).data.level, 2);
  void next.catch(() => {});
});

/** What a chat's mod says every 30 seconds, whether or not it leads. */
const isHere = (one: Awaited<ReturnType<typeof chat>>, session: string, more: object = { canLead: true }) => one.call('status', { engine: { config: ownConfig(), voice: { here: { session, ...more } } } }, by('toolu_plugin_1'));

// Holds brigade-panel C201.
test('GRIM-859: a page that shows no lead lists the open Claude Code chats that can become one, and one that shows a lead does not', async t => {
  const sessions = titlesFolder(t);
  const { web, signIn } = linkCatcher();
  await serve({ web });
  const [lead, plain, old] = [await chat(), await chat(), await chat()];
  await lead.report();
  await isHere(lead, LEAD);
  await isHere(plain, THIRD);
  await isHere(old, OTHER, {});
  await open.at(-1)!.web.open('');
  const page = await signIn();
  const others = async () => (await page.snapshot()).otherChats;
  assert.deepEqual(await others(), [{ chat: THIRD, folder: basename(folder) }], 'neither the lead nor a chat whose mod is too old to lead from here');

  // Titles come for both lists in one read, so a lead and a chat that read the same are told apart.
  for (const [n, sessionId] of [LEAD, THIRD].entries()) {
    writeFileSync(join(sessions, `${n + 1}.json`), JSON.stringify({ sessionId, cwd: folder, name: 'Tide tables', status: 'idle', statusUpdatedAt: 1, startedAt: 1 }));
  }
  const both = await until(async () => {
    const { leads, otherChats } = await page.snapshot();
    return otherChats[0].title && [leads[0], otherChats[0]];
  }, 'the titles are read');
  assert.deepEqual(both.map(({ title, shortId }: { title: string; shortId: string }) => [title, shortId]), [['Tide tables', LEAD.slice(0, 8)], ['Tide tables', THIRD.slice(0, 8)]]);
  assert.equal(both[0].sessions, 0);

  assert.equal('otherChats' in (await page.snapshot({ lead: LEAD })), false);
  await plain.report({ session: THIRD });
  assert.deepEqual(await others(), [], 'it leads now');
  await isHere(old, OTHER);
  assert.deepEqual((await others()).map((one: { chat: string }) => one.chat), [OTHER]);
  await old.close();
  await until(async () => (await others()).length === 0, 'a chat that closed is off the list');
});

// Holds brigade-panel C201.
test('GRIM-859: no member and no oracle is among the other chats', async () => {
  const { web, signIn } = linkCatcher();
  await serve({ web });
  const [lead, seer] = [await chat(), await chat()];
  await lead.call('start', request({ folder, name: 'worker' }));
  const id = readdirSync(join(at.folder, 'records')).map(file => JSON.parse(readFileSync(join(at.folder, 'records', file), 'utf8')))[0].id;
  const member = await connect(at, { folder, member: id });
  await member.ask('initialize', DRAWS);
  assert.equal(await isHere(member as unknown as typeof seer, THIRD), '{}');
  await isHere(seer, OTHER);
  await open.at(-1)!.web.open('');
  const page = await signIn();
  const others = async () => (await page.snapshot()).otherChats.map(({ chat }: { chat: string }) => chat);
  assert.deepEqual(await others(), [OTHER]);
  await seer.call('join_as_lead', { name: 'owl', oracle: 'on' });
  assert.deepEqual(await others(), []);
});

// Holds brigade-panel C250, brigade-panel C251.
test("GRIM-869: a page reads a live Claude Code lead's own chat, and no app is offered the call", async t => {
  const record = join(titlesFolder(t), '..', 'projects', projectFolder(folder));
  mkdirSync(record, { recursive: true });
  const row = (uuid: string, parentUuid: string | null, words: string) => `${JSON.stringify({ type: 'user', uuid, parentUuid, isSidechain: false, origin: { kind: 'human' }, message: { content: words } })}\n`;
  writeFileSync(join(record, `${LEAD}.jsonl`), row('a', null, 'Plan the tide tables.') + row('b', 'a', 'And [the moon](https://moon.example/1).'));

  const { web, links, signIn } = linkCatcher();
  await serve({ web });
  const lead = await chat();
  await open.at(-1)!.web.open('');
  const page = await signIn();
  const refusedAs = async (why: string, inputs: object) => assert.equal((await page.call('panel_lead_messages', inputs)).refused, `Refused: ${why}.`);
  await refusedAs(PANEL_REFUSALS.lead, { lead: LEAD });
  await lead.report();
  assert.equal((await page.snapshot({ lead: LEAD })).canReadLead, true);
  const { data } = await page.call('panel_lead_messages', { lead: LEAD });
  assert.deepEqual([data.messages.map(({ from, text }: { from: string; text: string }) => [from, text]), data.hasOlder], [[['owner', 'Plan the tide tables.'], ['owner', 'And [the moon](https://moon.example/1).']], false]);
  assert.deepEqual((await page.call('panel_lead_messages', { lead: LEAD, after: data.messages[1].mark })).data.messages, []);
  assert.deepEqual((await page.call('panel_lead_messages', { lead: LEAD, before: data.messages[1].mark })).data.messages, [data.messages[0]]);
  for (const more of [{ path: 'x' }, { before: 7 }, { after: 'x'.repeat(65) }, { before: 'a', after: 'b' }]) await refusedAs(PANEL_REFUSALS.input, { lead: LEAD, ...more });
  for (const other of [OTHER, undefined, 7]) await refusedAs(PANEL_REFUSALS.lead, { lead: other });

  // In the Browser pane the service opens a link of a message that it gave, and no other address (C105).
  links.push(new URL((await lead.browser({ open: { session: LEAD, isInPane: true } })).link));
  const pane = await signIn();
  const press = (url: string, n: string) => pane.call('panel_open_link', { lead: LEAD, url, n });
  const [first, second] = data.messages.map(({ mark }: { mark: string }) => mark);
  assert.deepEqual(await press('https://moon.example/1', second), { data: {} });
  assert.equal(String(links.at(-1)), 'https://moon.example/1');
  for (const [url, n] of [['https://moon.example/1', first], ['https://moon.example/2', second], ['https://moon.example/1', 'none']]) assert.equal((await press(url, n)).refused, `Refused: ${PANEL_REFUSALS.notShown}.`);

  assert.equal('canReadLead' in (await lead.tool('panel_snapshot')).structuredContent, false, "the chat is beside the app's own panel already");
  assert.ok(!(await lead.ask('tools/list')).tools.some(({ name }: { name: string }) => name === 'panel_lead_messages'));
  for (const mark of ['toolu_mcp_call_1', 'toolu_01AbC', null]) assert.match((await lead.ask('tools/call', { ...by(mark), name: 'panel_lead_messages', arguments: { lead: LEAD } })).error?.message, /has no such tool/);

  await lead.close();
  await until(async () => (await page.call('panel_lead_messages', { lead: LEAD })).refused === `Refused: ${PANEL_REFUSALS.lead}.`, 'a lead that has gone is read no more');
});

// Holds brigade-panel C257, brigade-panel C258, brigade-panel C262.
test("GRIM-869: a message from a page goes to a Claude Code lead's mod as it was written, what comes of it is told, and no app is offered the call", async t => {
  const { web, signIn } = linkCatcher();
  await serve({ web });
  const lead = await chat();
  await open.at(-1)!.web.open('');
  const page = await signIn();
  const text = 'Plan the tide tables.\n\nThen, a-made-up-secret.';
  const write = (inputs: object = {}) => page.call('panel_write_lead', { lead: LEAD, text, ...inputs });
  assert.equal((await write()).refused, `Refused: ${PANEL_REFUSALS.lead}.`);
  await lead.report();
  assert.deepEqual((await write()).data, { how: 'unready' });
  const { seat } = await lead.browser({ sit: { session: LEAD } });
  const listen = (results: object[] = []) => lead.browser({ seat, listen: { results } });
  for (const [result, how] of [['done', 'taken'], ['waiting', 'taken'], ['refused', 'refused']]) {
    const written = write();
    const [{ id, ...act }] = (await listen()).presses;
    assert.deepEqual(act, { act: 'write', text });
    const next = listen([{ id, result }]);
    const { at: sentAt, ...given } = (await written).data;
    assert.deepEqual(given, { how, shown: text });
    assert.equal(typeof sentAt, 'number');
    void next.catch(() => {});
  }
  for (const wrong of ['', ' \n', 'x'.repeat(20_001), 'a\tb', 'a\rb', 'a\u2028b', 'a\u2029b', 'a\u0000b', 7, undefined]) assert.equal((await write({ text: wrong })).refused, `Refused: ${PANEL_REFUSALS.input}.`, JSON.stringify(wrong)?.slice(0, 20));
  assert.equal((await write({ path: 'x' })).refused, `Refused: ${PANEL_REFUSALS.input}.`);
  for (const other of [OTHER, undefined, 7]) assert.equal((await write({ lead: other })).refused, `Refused: ${PANEL_REFUSALS.lead}.`);
  // The longest still goes through the page's door and the lead's pipe.
  const long = '\u{1F30A}'.repeat(10_000);
  const written = write({ text: long });
  const [{ id, ...act }] = (await listen()).presses;
  assert.deepEqual(act, { act: 'write', text: long });
  void listen([{ id, result: 'done' }]).catch(() => {});
  assert.equal((await written).data.how, 'taken');

  assert.ok(!(await lead.ask('tools/list')).tools.some(({ name }: { name: string }) => name === 'panel_write_lead'));
  for (const mark of ['toolu_mcp_call_1', 'toolu_01AbC', null]) assert.match((await lead.ask('tools/call', { ...by(mark), name: 'panel_write_lead', arguments: { lead: LEAD, text } })).error?.message, /has no such tool/);
  const logs = readdirSync(at.folder, { recursive: true, withFileTypes: true } as const).filter(one => one.isFile() && /\.(log|json|jsonl)$/.test(one.name)).map(one => readFileSync(join(one.parentPath, one.name), 'utf8'));
  assert.ok(logs.length > 0 && !logs.some(log => log.includes('a-made-up-secret')), 'no file of the service has its text');
});

// Holds brigade-panel C203, brigade-panel C205.
test('GRIM-859: Make lead tells that one chat to lead, and a press on any other id is refused with a next step', async () => {
  const { web, signIn } = linkCatcher();
  await serve({ web, asksWait: { silentMs: 60_000 } });
  const [lead, plain] = [await chat(), await chat()];
  await lead.report();
  await isHere(lead, LEAD);
  await isHere(plain, OTHER);
  await open.at(-1)!.web.open('');
  const [page, bell] = [await signIn(), join(at.folder, 'lead-asks')];
  for (const id of [LEAD, THIRD, undefined, 7]) assert.equal((await page.call('panel_make_lead', { chat: id })).refused, `${PANEL_REFUSALS.chatClosed}\nNEXT: Pick another one, or open it again.`);
  assert.equal((await page.call('panel_make_lead', { chat: OTHER, args: 'mine' })).refused, `Refused: ${PANEL_REFUSALS.input}.`);
  assert.equal(existsSync(bell), false, 'a refused press writes nothing');
  // No app has it as a tool, so no model can call it.
  assert.ok(!(await lead.ask('tools/list')).tools.some(({ name }: { name: string }) => name === 'panel_make_lead'));
  assert.match((await lead.ask('tools/call', { ...by('toolu_mcp_call_1'), name: 'panel_make_lead', arguments: { chat: OTHER } })).error?.message, /has no such tool/);
  mkdirSync(`${bell}.tmp`);
  assert.equal((await page.call('panel_make_lead', { chat: OTHER })).refused, `${PANEL_REFUSALS.notAsked}\nNEXT: ${PANEL_REFUSAL_NEXTS.notAsked}`);
  rmdirSync(`${bell}.tmp`);
  const noted = () => readFileSync(join(at.folder, 'service.log'), 'utf8').split('\n').filter(line => line.includes('panel_make_lead')).map(line => JSON.parse(line)).map(({ at, ...line }) => line);
  const before = noted();
  assert.deepEqual(await page.call('panel_make_lead', { chat: OTHER }), { data: { ask: 'asking' } });
  assert.equal(readFileSync(bell, 'utf8'), `${OTHER}\n`);
  assert.deepEqual([before, noted()], [[], [{ what: 'panel_make_lead' }]], 'the log has a press that asked, and nothing else of it');
  assert.equal((await page.snapshot()).otherChats[0].ask, 'asking');
  assert.equal(await isHere(plain, OTHER, { canLead: true, asks: true }), '{"lead":true}', 'the owner\'s own press adds no words');
  assert.equal((await page.snapshot()).otherChats[0].ask, 'taken');
  await isHere(plain, OTHER, { canLead: true, asked: 'done' });
  await plain.report({ session: OTHER });
  const { leads, otherChats } = await page.snapshot();
  assert.deepEqual([leads.map((one: { lead: string }) => one.lead).sort(), otherChats], [[LEAD, OTHER].sort(), []]);
});

// Holds brigade-panel C196.
test('GRIM-850: a page in the Browser pane keeps no sign-in and says what to do, and the typed sign-out needs no seat and ends every page on the kept port', async () => {
  const { web, links, signIn } = linkCatcher();
  await serve({ web });
  const lead = await chat();
  await lead.report();
  const service = open.at(-1)!;
  await service.web.open(LEAD, link => void links.push(new URL(link)));
  const pane = await signIn();
  // `call` fails a refusal with no next step.
  assert.equal((await pane.call('panel_keep')).refused, 'Refused: This Brigade page is not on its usual port, so its sign-in is not kept.');
  await service.web.open(OTHER);
  const app = await signIn();
  await app.call('panel_keep');
  assert.match((await lead.browser({ signOut: true })).said, /^Every kept sign-in of the Brigade page on this computer has ended/);
  await assert.rejects(app.snapshot());
  assert.ok(await pane.snapshot(), 'a page on a free port goes on');
});

// Holds brigade-panel C106, brigade-panel C196.
test('GRIM-850: with its port busy or moved, the page opens and says what becomes of the app, and so does a sign-out that is not saved', async () => {
  const { web, signIn } = linkCatcher();
  await serve({ web });
  const first = open.at(-1)!;
  await first.web.open('');
  const app = await signIn();
  await app.call('panel_keep');
  await first.close();
  const other = net.createServer().listen(Number(new URL(app.origin).port), '127.0.0.1');
  await once(other, 'listening');
  try {
    await serve({ web });
    const lead = await chat();
    await lead.report();
    const opens = async () => (await lead.browser({ open: { session: LEAD } })).said;
    assert.equal(await opens(), `${WEB_SAYS.opened} ${WEB_SAYS.busyPort}`);
    // The arrow of the page in the chat says the same.
    await lead.seated();
    assert.equal((await lead.tool('panel_open_browser')).structuredContent.said, `${WEB_SAYS.opened} ${WEB_SAYS.busyPort}`);
    writeFileSync(join(at.folder, 'brigade-port.json'), 'not a port');
    assert.equal(await opens(), `${WEB_SAYS.opened} ${WEB_SAYS.movedPort}`);
    assert.equal(await opens(), WEB_SAYS.opened, 'said once');
    const keys = join(at.folder, 'brigade-keys.json');
    await (await signIn()).call('panel_keep');
    rmSync(keys);
    mkdirSync(join(keys, 'in the way'), { recursive: true });
    assert.equal((await lead.browser({ signOut: true })).said, WEB_SAYS.signOutUnsaved);
  } finally {
    other.close();
  }
});

// Holds brigade-panel C179.
test('GRIM-767: a seat lasts while the page in its chat asks and for 30 seconds after, also when the last browser page closes', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const who = {} as Caller;
  const seats = openSeats({ folder: work, leads: { callerOf: () => undefined }, reports: { of: () => ({ session: LEAD, name: 'lead', at: 0, sources: {} }) as unknown as Report }, web: { canOpen: () => false, open: async () => 'failed', isOpen: () => false, endKept: () => true, moved: () => {} } });
  const ask = async (browser: object) => JSON.parse(((await seats.call(who, { config: ownConfig(), browser }, AbortSignal.abort(), null)) as { text: string }).text);
  const { seat } = await ask({ sit: { session: LEAD } });
  const listen = () => ask({ seat, listen: { results: [] } });
  const answered = seats.pageAsks(who);
  t.mock.timers.tick(14_000);
  assert.deepEqual(await listen(), { presses: [] });
  answered();
  seats.over();
  for (const _ of [1, 2]) {
    t.mock.timers.tick(14_000);
    assert.deepEqual(await listen(), { presses: [] });
  }
  t.mock.timers.tick(2_000);
  assert.deepEqual(await listen(), { isOver: true });
  const again = await ask({ sit: { session: LEAD } });
  seats.over();
  assert.match((await ask({ seat: again.seat, listen: { results: [] } })).refused, /none with that key/);
});
