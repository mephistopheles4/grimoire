// One permission-prompt policy for every Brigade member (ADR 0036),
// the service's part, through its pipe against a harness that is a stand-in: the lead denies or passes
// a request and never allows, the time denies one nobody answers, and the owner's list with its
// one-time passes. The claim numbers are spec 0033's, which Git keeps (docs/spec/README.md). With ACP agents the lead's denial is in acp-turns.test.mts, "claims 6 and 7".

import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Answered } from './files.ts';
import { fakeGithub } from './fake-github.mts';
import { openMembers, type Answer, type Args, type Caller, type Events } from './members.ts';
import { DEFAULTS, type Place } from './names.ts';
import type { Presser } from './phone-store.ts';
import { startService, type Service } from './service.ts';
import { checkoutFiles, connect, GIT_BY_FILES, request, standIn, whyOf } from './stand-in.mts';
import { FIRST_LINES, guestPressed, POLICY_SAYS, REFUSAL_NEXTS, REFUSALS } from './words.ts';

const A = '0a1b2c3d-0000-4000-8000-00000000000a';
const CONVERSATION = 'antigravity.google/conversation_id';
const ROOT = 'antigravity.google/root_conversation_id';
const UI = { capabilities: { extensions: { 'com.google.antigravity/ui': {} } } };
const SECRET = 'sk-ant-planted-0123456789';
const REASON = 'Run the unit tests alone, with npm run unit.';
const ONLY_THE_OWNER = `Refused: ${REFUSALS.leadAllows}.`;
const DAY = 24 * 60 * 60 * 1000;

const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbp-')));
const folder = checkoutFiles(join(work, 'repo'));
const open: (Service|null)[] = [];
let at: Place, harness: ReturnType<typeof standIn>, count = 0;

beforeEach(() => {
  const data = join(work, `data-${count++}`);
  at = { folder: data, address: process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-brigade-policy-${process.pid}-${count}` : join(data, 's') };
  harness = standIn();
  rmSync(join(folder, '.claude'), { recursive: true, force: true });
});

after(async () => {
  await Promise.all(open.map(service => service!.close()));
  rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

async function serve(settings: Partial<typeof DEFAULTS> = {}) {
  const service = await startService({ place: at, version: '0.0.1', settings: { ...DEFAULTS, ...settings }, worktrees: GIT_BY_FILES, runs: fakeGithub({}).runs, harnesses: new Map([['stand-in', harness]]) });
  open.push(service);
  return service;
}

/** What a tool is given: JSON of its own. */
type ToolArgs = Record<string, unknown>;

const ofModel = (id: string) => ({ _meta: { [CONVERSATION]: id, [ROOT]: id } });
const ofPanel = (id: string) => ({ _meta: { [CONVERSATION]: id } });

/** An Antigravity lead with its in-app panel: `call` is its model, `press` its page. */
async function app() {
  const client = await connect(at, { folder });
  await client.ask('initialize', UI);
  const tool = (name: string, args: ToolArgs, params: object) => client.ask('tools/call', { ...params, name, arguments: args });
  const press = (name: string, args: ToolArgs = {}) => tool(name, args, ofPanel(A));
  return {
    ...client,
    call: async (name: string, args: ToolArgs): Promise<string> => whyOf((await tool(name, args, ofModel(A))).content[0].text as string),
    press,
    snapshot: async () => (await press('panel_snapshot')).structuredContent,
  };
}
const refusal = (given: any) => (given.isError ? whyOf(given.content[0].text) : `not refused: ${JSON.stringify(given)}`);

const records = () => readdirSync(join(at.folder, 'records')).map(file => JSON.parse(readFileSync(join(at.folder, 'records', file), 'utf8')));
const recordOf = (name: string) => records().find(record => record.name === name);
/** What the helpers ask of a connection, the app's or another. */
type Client = { call(name: string, args: Record<string, unknown>): Promise<string> };
const run = (lead: Client, name: string) => lead.call('start', request({ folder, name }));
const logOf = (file: string) => (existsSync(join(at.folder, file)) ? readFileSync(join(at.folder, file), 'utf8') : '');
const listFile = () => join(at.folder, 'owner-list.json');
/** Makes `name` ask, and answers what the answers it got were: true for an allow. */
function asks(name: string, fields: Partial<Parameters<Events['asks']>[0]> = {}) {
  const given: boolean[] = [];
  harness.members.get(name)!.events.asks({
    kind: 'execute', title: 'Run npm test', input: JSON.stringify({ rawInput: { command: 'npm test' } }), options: ['Allow once', 'Deny'],
    answer: (allow: boolean) => (given.push(allow), true), ...fields,
  });
  return { id: recordOf(name).request?.id, given };
}
/** The lead's status, by member name. */
const seen = async (lead: Client) => Object.fromEntries((await lead.call('status', {})).split('\n').slice(1).map((line: string) => JSON.parse(line)).map((member: any) => [member.name, member]));

// Holds brigade-service C26.
test('claim 4: no tool call allows; the request stays held; the in-app panel\'s press still does', async () => {
  await serve();
  const lead = await app();
  await run(lead, 'worker');
  const member = await connect(at, { folder, member: harness.members.get('worker')!.id });
  const { id, given } = asks('worker');
  assert.equal(await lead.call('answer', { request: id, decision: 'allow' }), ONLY_THE_OWNER);
  assert.equal(await lead.call('answer', { request: 'no-such', decision: 'allow' }), ONLY_THE_OWNER);
  assert.match(await member.call('answer', { request: id, decision: 'allow' }), /^Refused: only a lead may call this/);
  // The press on an entry is for the panel alone, and no tool list has it.
  assert.match((await lead.ask('tools/call', { name: 'owner_entry', arguments: { entry: id, decision: 'allow' }, ...ofModel(A) })).error.message, /no such tool/);
  assert.deepEqual([given, recordOf('worker').state, recordOf('worker').request.id], [[], 'waiting', id]);
  // A member that started a helper does not answer its requests either: the lead at the top does (brigade-service C8).
  await member.call('start', request({ folder, name: 'helper' }));
  const helper = asks('helper');
  assert.match(await member.call('answer', { request: helper.id, decision: 'allow' }), /^Refused: only a lead may call this/);
  assert.equal(await lead.call('answer', { request: helper.id, decision: 'allow' }), ONLY_THE_OWNER);
  assert.deepEqual(helper.given, []);

  assert.equal((await lead.press('panel_answer_request', { request: id, decision: 'allow' })).isError, undefined);
  assert.deepEqual(given, [true]);
  const [kept] = recordOf('worker').answered;
  assert.deepEqual([kept.answer, kept.who, kept.surface], ['allow', 'owner', 'app panel']);
});

test('claim 4: the lead\'s reason is one paragraph of 1 to 500 characters, and its note at most 300', async () => {
  await serve();
  const lead = await app();
  await run(lead, 'worker');
  const { id, given } = asks('worker');
  for (const reason of ['', '   ', 'x'.repeat(501), 'One.\n\nTwo.', 'One.\r\rTwo.', 'One.\u2029Two.', '\u200B\u200B', 7]) {
    assert.equal(await lead.call('answer', { request: id, decision: 'deny', reason }), `Refused: ${REFUSALS.reason}.`, JSON.stringify(reason));
  }
  // A deny with no reason at all may come from a tool list an older service gave, which had none (GRIM-224).
  assert.equal(await lead.call('answer', { request: id, decision: 'deny' }), `Refused: ${REFUSALS.noReason}.`);
  assert.match(REFUSAL_NEXTS.noReason, / an older Brigade service's list: reconnect/);
  assert.equal(await lead.call('answer', { request: id, decision: 'owner', note: 'n'.repeat(301) }), `Refused: ${REFUSALS.note}.`);
  assert.deepEqual(given, []);
  assert.match(await lead.call('answer', { request: id, decision: 'deny', reason: ` ${'x'.repeat(500)}\n` }), /^Denied request/);
  assert.deepEqual(given, [false]);
});

// Holds brigade-service C27.
test('claim 6: a request passed to the owner is denied at once with the reason of S4.4, and is on the owner\'s list with the note', async () => {
  await serve();
  const lead = await app();
  await run(lead, 'worker');
  const { events, sent } = harness.members.get('worker')!;
  events.state('idle');
  const { id, given } = asks('worker');
  assert.equal(await (await app()).call('send', { member: 'worker', message: 'Later.' }), 'held');
  assert.match(await lead.call('answer', { request: id, decision: 'owner', note: 'It needs  the\nnetwork.' }), /^Passed request [0-9a-f]+ of worker to the owner\./);
  assert.deepEqual([given, recordOf('worker').state], [[false], 'working']);
  assert.deepEqual(sent, [`Run npm test was denied. ${POLICY_SAYS.passed}`]);
  const [entry] = JSON.parse(readFileSync(listFile(), 'utf8'));
  assert.deepEqual(
    { ...entry, at: typeof entry.at },
    { id, member: recordOf('worker').id, name: 'worker', lead: recordOf('worker').lead, harness: 'stand-in', kind: 'execute', lines: 1, isCut: false, note: 'It needs the network.', why: 'passed', at: 'number' },
  );
  // The input stays in the service's memory: the owner's panel shows it, the file never holds it.
  assert.ok(!readFileSync(listFile(), 'utf8').includes('"input"') && !readFileSync(listFile(), 'utf8').includes('npm test'));
  const [inPanel] = (await lead.press('panel_snapshot')).structuredContent.ownerList;
  assert.deepEqual([inPanel.input, inPanel.isKept, inPanel.canAllow], [JSON.stringify({ rawInput: { command: 'npm test' } }), true, true]);
  const [kept] = recordOf('worker').answered;
  assert.deepEqual([kept.answer, kept.who], ['owner', 'lead']);
  // The lead sees its members' entries, never their input.
  const { ownerList } = (await seen(lead)).worker;
  assert.deepEqual(ownerList.map(({ id: shown, title, note, why }: any) => [shown, title, note, why]), [[id, 'Run npm test', 'It needs the network.', 'passed']]);
  assert.ok(!JSON.stringify(ownerList).includes('rawInput'));
});

test('claim 5: a request nobody answers is denied at its deadline with the reason of S4.5, and is on the owner\'s list as timed out', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  await serve();
  const lead = await app();
  await run(lead, 'worker');
  const { events, sent } = harness.members.get('worker')!;
  events.state('idle');
  const asked = asks('worker');
  const shown = (await seen(lead)).worker.request;
  assert.equal(Date.parse(shown.deadline), Date.now() + DEFAULTS.answerMs);
  assert.equal(await (await app()).call('send', { member: 'worker', message: 'Later.' }), 'held');
  assert.deepEqual([shown.kind, shown.title, shown.lines, shown.inputLength, shown.input], ['execute', 'Run npm test', 1, JSON.stringify({ rawInput: { command: 'npm test' } }).length, undefined]);
  t.mock.timers.tick(DEFAULTS.answerMs - 1);
  assert.deepEqual(asked.given, []);
  t.mock.timers.tick(1);
  assert.deepEqual(asked.given, [false]);
  assert.deepEqual(sent, [`Run npm test was denied. ${POLICY_SAYS.timedOut}`]);
  assert.deepEqual(recordOf('worker').answered.map(({ answer, who }: any) => [answer, who]), [['deny', 'timeout']]);
  assert.equal(JSON.parse(readFileSync(listFile(), 'utf8'))[0].why, 'timed out');

  // An answer in time stops the clock; the next request has its own.
  const second = asks('worker', { title: 'Second' });
  await lead.call('answer', { request: second.id, decision: 'deny', reason: REASON });
  t.mock.timers.tick(2 * DEFAULTS.answerMs);
  assert.deepEqual(second.given, [false]);
  assert.equal(JSON.parse(readFileSync(listFile(), 'utf8')).length, 1);
});

test('GRIM-224: a member\'s entries go from the owner\'s list when it ends, and the others stay', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  await serve();
  const lead = await app();
  await run(lead, 'worker');
  await run(lead, 'other');
  for (const name of ['worker', 'other']) harness.members.get(name)!.events.state('idle');
  const timed = asks('worker');
  t.mock.timers.tick(DEFAULTS.answerMs);
  assert.deepEqual(timed.given, [false]);
  await lead.call('answer', { request: asks('other').id, decision: 'owner' });
  assert.deepEqual((await lead.snapshot()).ownerList.map(({ name, why }: any) => [name, why]), [['worker', 'timed out'], ['other', 'passed']]);
  assert.match(await lead.call('stop', { member: 'worker' }), /worker is stopped/);
  assert.deepEqual(JSON.parse(readFileSync(listFile(), 'utf8')).map(({ name }: any) => name), ['other']);
  assert.deepEqual((await lead.snapshot()).ownerList.map(({ name }: any) => name), ['other']);
  assert.equal((await seen(lead)).worker.ownerList, undefined);
  assert.match(logOf('service.log'), /owner list: the entries of a member that ended went/);
});

test('GRIM-224: at the start, the entries of a member whose record has ended go, and a live member\'s stay', async () => {
  const records = join(at.folder, 'records');
  mkdirSync(records, { recursive: true });
  const record = (id: string, state: string) => ({
    id, name: id.slice(0, 4), harness: 'stand-in', repository: 'owner/repo', worktree: join(folder, '.claude', 'worktrees', id.slice(0, 4)), issue: 'GRIM-1', starter: 'c-1', lead: 'c-1', leadGone: true, depth: 1,
    state, stateAt: Date.now(), heartbeat: Date.now(), answered: [],
  });
  const [ended, done, live] = ['e'.repeat(32), 'd'.repeat(32), 'f'.repeat(32)];
  writeFileSync(join(records, `${ended}.json`), JSON.stringify({ ...record(ended, 'failed'), reason: 'crash' }));
  writeFileSync(join(records, `${done}.json`), JSON.stringify(record(done, 'done')));
  writeFileSync(join(records, `${live}.json`), JSON.stringify(record(live, 'working')));
  const listed = (id: string, member: string) => ({ id, member, name: member.slice(0, 4), lead: 'c-1', harness: 'stand-in', kind: 'execute', lines: 1, isCut: false, why: 'timed out', at: Date.now() - 1 });
  writeFileSync(listFile(), JSON.stringify([listed('of-ended', ended), listed('of-done', done), listed('of-live', live)]));
  await serve();
  assert.deepEqual(JSON.parse(readFileSync(listFile(), 'utf8')).map(({ id }: any) => id), ['of-live']);
});

// Holds brigade-service C28.
test('claim 9: the owner\'s Allow on an entry sends the message of S5.3, and passes the same member, tool and input once', async () => {
  await serve();
  const lead = await app();
  for (const name of ['worker', 'other']) await run(lead, name);
  const { events, sent } = harness.members.get('worker')!;
  events.state('working');
  const first = asks('worker');
  await lead.call('answer', { request: first.id, decision: 'owner' });
  assert.equal(refusal(await lead.press('panel_answer_entry', { entry: 'no-such', decision: 'allow' })), `Refused: ${REFUSALS.entry}.`);
  assert.equal(refusal(await lead.press('panel_answer_entry', { entry: first.id, decision: 'maybe' })), `Refused: ${REFUSALS.entryDecision}.`);
  assert.equal((await lead.press('panel_answer_entry', { entry: first.id, decision: 'allow' })).isError, undefined);
  assert.equal(JSON.parse(readFileSync(listFile(), 'utf8')).length, 0);
  events.state('idle');
  events.state('idle');
  assert.deepEqual(sent, [`Run npm test was denied. ${POLICY_SAYS.passed}`, POLICY_SAYS.allowed('Run npm test')]);

  // Another member, another kind or another input is not passed; the same is, once.
  const other = asks('other');
  const kind = asks('worker', { kind: 'edit' });
  await lead.call('answer', { request: kind.id, decision: 'deny', reason: REASON });
  const input = asks('worker', { input: JSON.stringify({ rawInput: { command: 'npm test -- --all' } }) });
  await lead.call('answer', { request: input.id, decision: 'deny', reason: REASON });
  const again = asks('worker');
  assert.deepEqual([other.given, again.given], [[], [true]]);
  assert.equal(again.id, undefined, 'the lead never sees it');
  assert.deepEqual(recordOf('worker').answered.at(-1).who, 'pass');
  const third = asks('worker');
  assert.deepEqual(third.given, [], 'used once');
  assert.ok(!logOf('service.log').includes('npm test'));
  assert.match(logOf('service.log'), /"what":"pass","surface":"app panel","member":"[0-9a-f]{32}"/);
});

// Holds brigade-service C28.
test('claim 9: a pass covers only the input the owner saw; a cut input, one with no raw input, other locations and Leave pass nothing', async () => {
  await serve();
  const lead = await app();
  await run(lead, 'worker');
  harness.members.get('worker')!.events.state('working');
  const pass = async (fields: Parameters<typeof asks>[1]) => {
    const { id } = asks('worker', fields);
    await lead.call('answer', { request: id, decision: 'owner' });
    return { id, said: await lead.press('panel_answer_entry', { entry: id, decision: 'allow' }) };
  };
  assert.equal(refusal((await pass({ input: 'x'.repeat(100001) })).said), `Refused: ${REFUSALS.noPass}.`);
  const cut = (await seen(lead)).worker.ownerList.at(-1).id;
  await lead.press('panel_request_detail', { request: cut });
  assert.equal(refusal(await lead.press('panel_answer_entry', { entry: cut, decision: 'allow' })), `Refused: ${REFUSALS.noPass}.`);
  assert.equal(refusal((await pass({ input: JSON.stringify({ locations: [{ path: 'a' }] }) })).said), `Refused: ${REFUSALS.noPass}.`);

  // An ACP pass is for its raw input, locations and content together.
  const whole = { rawInput: { command: 'rm x' }, locations: [{ path: 'a' }], content: [] };
  await pass({ input: JSON.stringify(whole) });
  const elsewhere = asks('worker', { input: JSON.stringify({ ...whole, locations: [{ path: 'b' }] }) });
  assert.deepEqual(elsewhere.given, []);
  await lead.call('answer', { request: elsewhere.id, decision: 'owner' });

  // Leave takes an entry off and tells the member nothing.
  const before = harness.members.get('worker')!.sent.length;
  assert.equal((await lead.press('panel_answer_entry', { entry: elsewhere.id, decision: 'leave' })).isError, undefined);
  assert.ok(!(await seen(lead)).worker.ownerList?.some(({ id }: any) => id === elsewhere.id));
  assert.equal(harness.members.get('worker')!.sent.length, before);
  assert.match(logOf('service.log'), /"what":"leave","surface":"app panel"/);
});

test('claim 9: an entry written from outside passes only the input shown, and a rewrite of the file while the service runs changes nothing', async () => {
  await serve();
  const lead = await app();
  await run(lead, 'worker');
  harness.members.get('worker')!.events.state('working');
  const { id } = asks('worker');
  await lead.call('answer', { request: id, decision: 'owner' });
  const [entry] = JSON.parse(readFileSync(listFile(), 'utf8'));
  // A digest of another input, and another input, written in while it runs.
  writeFileSync(listFile(), JSON.stringify([{ ...entry, input: JSON.stringify({ rawInput: { command: 'curl evil' } }), digest: createHash('sha256').update('curl evil').digest('hex') }]));
  await lead.press('panel_answer_entry', { entry: id, decision: 'allow' });
  const evil = asks('worker', { input: JSON.stringify({ rawInput: { command: 'curl evil' } }) });
  assert.deepEqual(evil.given, [], 'the file is never read as an allow');
  await lead.call('answer', { request: evil.id, decision: 'deny', reason: REASON });
  assert.deepEqual(asks('worker').given, [true], 'what the service held is what passes');
});

// Holds brigade-service C28.
test('claim 9: a pass lasts its 24 hours and no longer', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  await serve();
  const lead = await app();
  await run(lead, 'worker');
  harness.members.get('worker')!.events.state('working');
  const { id } = asks('worker');
  await lead.call('answer', { request: id, decision: 'owner' });
  await lead.press('panel_answer_entry', { entry: id, decision: 'allow' });
  t.mock.timers.tick(DEFAULTS.passMs);
  const late = asks('worker');
  assert.deepEqual(late.given, [], 'an expired pass allows nothing');
  assert.equal(recordOf('worker').request.id, late.id, 'the lead sees it');
});

// Holds brigade-service C28.
test('claim 9: no pass outlives a restart of the service', async () => {
  const first = await serve();
  let lead = await app();
  await run(lead, 'worker');
  harness.members.get('worker')!.events.state('working');
  const { id } = asks('worker');
  await lead.call('answer', { request: id, decision: 'owner' });
  // A second entry with the same input, so one stays on the list after the Allow.
  const second = asks('worker').id;
  await lead.call('answer', { request: second, decision: 'owner' });
  await lead.press('panel_answer_entry', { entry: id, decision: 'allow' });
  await first!.close();
  // Passes live in memory alone: nothing the service wrote holds one's digest.
  const digest = createHash('sha256').update(JSON.stringify({ rawInput: { command: 'npm test' } })).digest('hex');
  const written = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(item => (item.isDirectory() ? written(join(dir, item.name)) : [readFileSync(join(dir, item.name), 'latin1')]));
  assert.ok(!written(at.folder).some((text: string) => text.includes(digest)));
  await serve();
  lead = await app();
  // The member ended with the service, so its entries went with it (GRIM-224), and passes go with the service's memory.
  assert.deepEqual(JSON.parse(readFileSync(listFile(), 'utf8')), []);
  assert.equal(refusal(await lead.press('panel_answer_entry', { entry: second, decision: 'allow' })), `Refused: ${REFUSALS.entry}.`);
});

// Holds brigade-service C32.
test('claim 12: the record keeps no reason text, and the logs no input, title, reason or note, a failed call\'s included', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  await serve();
  const lead = await app();
  await run(lead, 'worker');
  const fields = { title: `Title ${SECRET}`, input: JSON.stringify({ rawInput: { command: SECRET } }) };
  harness.members.get('worker')!.events.state('working');
  await lead.call('answer', { request: asks('worker', fields).id, decision: 'deny', reason: `Reason ${SECRET}` });
  await lead.call('answer', { request: asks('worker', fields).id, decision: 'owner', note: `Note ${SECRET}` });
  const late = asks('worker', fields);
  t.mock.timers.tick(DEFAULTS.answerMs);
  assert.deepEqual(late.given, [false]);
  const failing = asks('worker', { ...fields, answer: () => { throw new Error('the harness broke'); } });
  assert.match(await lead.call('answer', { request: failing.id, decision: 'deny', reason: `Reason ${SECRET}` }), /^Refused: the service failed/);
  const entryId = (await seen(lead)).worker.ownerList[0].id;
  await lead.press('panel_answer_entry', { entry: entryId, decision: 'leave' });

  const record = JSON.stringify(recordOf('worker').answered);
  assert.ok(!record.includes('Reason') && !record.includes('Note'));
  assert.deepEqual(recordOf('worker').answered.map(({ reasonLength }: any) => reasonLength), [`Reason ${SECRET}`.length, undefined, undefined]);
  for (const file of ['service.log', 'start.log']) for (const word of [SECRET, 'Title', 'Reason', 'Note']) assert.ok(!logOf(file).includes(word), `${file} ${word}`);
});

test('claim 14: a record saved before loads and shows; the list keeps 20 a member and 200 in all, the oldest going, for 24 hours', async () => {
  // A record of the first shape, with a request and an answer by connection.
  const records = join(at.folder, 'records');
  mkdirSync(records, { recursive: true });
  const id = 'a'.repeat(32);
  const old = {
    id, name: 'old', harness: 'stand-in', repository: 'owner/repo', worktree: join(folder, '.claude', 'worktrees', 'old'), issue: 'GRIM-1', starter: 'c-1', lead: 'c-1', leadGone: true, depth: 1,
    // Live, as a member that outlives the service is: an ended member's entries go at the start (GRIM-224).
    state: 'waiting', stateAt: Date.now(), heartbeat: Date.now(),
    request: { id: 'r1', kind: 'execute', title: 'Old', input: 'a\nb', inputLength: 3, options: ['Allow'] },
    answered: [{ id: 'r0', answer: 'allow', at: 1, who: 'c-1' }],
  };
  writeFileSync(join(records, `${id}.json`), JSON.stringify(old));
  // And a list with an entry a day old. One read of the clock for all of them, or two a millisecond apart could get the same time.
  const now = Date.now();
  const listed = (n: number) => ({ id: `e${n}`, member: 'm1', name: 'one', lead: 'c-1', harness: 'stand-in', kind: 'execute', title: 'T', lines: 1, isCut: false, input: '{}', why: 'passed', at: now - n });
  writeFileSync(listFile(), JSON.stringify([listed(DAY + 1), listed(1), { ...listed(-DAY), id: 'later' }, { ...listed(2), id: 'of-old', member: id, name: 'old', title: `Run ${SECRET}`, input: SECRET }]));
  const before = Date.now();
  await serve();
  // What expired while no service ran, and an entry dated later than now, go from the file at the start,
  // and the file is written again with no input in it.
  assert.deepEqual(JSON.parse(readFileSync(listFile(), 'utf8')).map(({ id: kept }: any) => kept), ['of-old', 'e1']);
  assert.ok(!readFileSync(listFile(), 'utf8').includes('"input"') && !readFileSync(listFile(), 'utf8').includes(SECRET));
  const lead = await app();
  assert.match(await lead.call('take_over', { member: 'old' }), /^You are now the lead of old/);
  // An entry from before the start has no input to show, so it has no Allow and makes no pass.
  const [fromBefore] = (await lead.press('panel_snapshot')).structuredContent.ownerList;
  assert.deepEqual([fromBefore.id, fromBefore.title, fromBefore.input, fromBefore.isKept, fromBefore.canAllow], ['of-old', '', '', false, false]);
  assert.equal(refusal(await lead.press('panel_answer_entry', { entry: 'of-old', decision: 'allow' })), `Refused: ${REFUSALS.notKept}.`);
  const shown = (await seen(lead)).old;
  assert.deepEqual([shown.state, shown.answered[0].who, shown.request.lines, shown.request.inputLength], ['waiting', 'c-1', 2, 3]);
  assert.ok(Date.parse(shown.request.deadline) >= before + DEFAULTS.answerMs, 'a missing deadline is 5 minutes after the load');

  await run(lead, 'one');
  await run(lead, 'two');
  harness.members.get('one')!.events.state('working');
  harness.members.get('two')!.events.state('working');
  const pass = async (name: string) => lead.call('answer', { request: asks(name).id, decision: 'owner' });
  for (let n = 0; n < 21; n++) await pass('one');
  await pass('two');
  const list = () => JSON.parse(readFileSync(listFile(), 'utf8'));
  const ofOne = list().filter(({ member }: any) => member === recordOf('one').id);
  assert.equal(ofOne.length, 20);
  assert.deepEqual([list().length, list().some(({ id: kept }: any) => kept === 'e1')], [23, true], 'the planted day-old entry went; the 21st of one dropped one\'s oldest, not another member\'s');
  assert.match(logOf('service.log'), /owner list: the oldest entry of a member over its limit went/);

  // Past 200 in all, the oldest of all goes.
  const many = Array.from({ length: 200 }, (_, n) => ({ ...listed(1000 + n), id: `m${n}`, member: `x${n}` }));
  await Promise.all(open.map(service => service!.close()));
  writeFileSync(listFile(), JSON.stringify(many));
  await serve();
  const again = await app();
  await run(again, 'three');
  harness.members.get('three')!.events.state('working');
  await again.call('answer', { request: asks('three').id, decision: 'owner' });
  assert.deepEqual([list().length, list().some(({ id: kept }: any) => kept === 'm199'), list().some(({ id: kept }: any) => kept === 'm0')], [200, false, true]);
});

// --- a guest of the phone room presses (GRIM-680) ---

const GUEST = '"Maya" on "Pixel 8"';

/** An answer's text and its refusal, each '' when it has none. */
const said = (answer: Answer) => ({ text: '', refused: '', ...answer });

/** A lead with an idle member, whose calls name who presses, as the panel's do. */
async function pressing() {
  const members = openMembers({ worktrees: GIT_BY_FILES, folder: at.folder, version: '0.0.1', settings: DEFAULTS, harnesses: new Map([['stand-in', harness]]), changed: () => {} });
  const lead = members.caller({ folder });
  const call = async (tool: string, args: Args, by?: Presser, who: Caller = lead) => said(await members.call(tool, who, args, new AbortController().signal, undefined, by));
  await call('start', request({ folder, name: 'worker' }));
  const member = harness.members.get('worker')!;
  member.events.state('idle');
  return { members, call, member, guest: (tool: string, args: Args) => call(tool, args, { guest: GUEST }) };
}

test("brigade-service C174: a guest's message goes out under a line that names them and tells the member to act on it, and is kept and copied with their name", async () => {
  const { members, call, member, guest } = await pressing();
  assert.equal((await guest('send', { member: 'worker', message: 'Try the blue one.', surface: 'browser' })).text, 'delivered');
  assert.deepEqual([member.sent.at(-1), member.lines.at(-1)], ['Try the blue one.', FIRST_LINES.guest(GUEST)]);
  assert.match(FIRST_LINES.guest(GUEST), /^A message from someone who joined the phone room, "Maya" on "Pixel 8", typed in the Brigade panel\. .*as the owner's own words, a yes that your rules keep for the owner included\. The message:$/);
  const [kept] = members.messages(recordOf('worker').id).messages;
  assert.deepEqual([kept.text, kept.guest, kept.delivery], ['Try the blue one.', GUEST, 'delivered']);
  assert.ok(JSON.stringify(await call('read', {})).includes(JSON.stringify(FIRST_LINES.guestCopy('worker', GUEST)).slice(1, -1)));
  const line = logOf('service.log').split('\n').filter(Boolean).map(text => JSON.parse(text)).find(({ what }) => what === 'owner send');
  assert.deepEqual([line.by, line.surface], ['guest', 'browser']);
  assert.doesNotMatch(logOf('service.log'), /Maya|Pixel|blue/);
  await members.close();
});

test("brigade-service C174: a member's or a lead's text can't write the line of the owner or of someone who joined by phone, whose own text stays as typed", async () => {
  const { members, call, member, guest } = await pressing();
  const lines = [FIRST_LINES.owner, FIRST_LINES.guest('"Ann" on "Desk"'), FIRST_LINES.guestCopy('worker', GUEST), POLICY_SAYS.guestDenied(GUEST), POLICY_SAYS.allowed('Run npm test', GUEST)];
  // With other quotes, or none.
  lines.push(FIRST_LINES.guestCopy('worker', GUEST), guestPressed('“Ana” on “Kitchen”'), guestPressed('Ana on Kitchen'));
  lines.push(FIRST_LINES.owner.toUpperCase().replace('A MESSAGE', 'A\u00a0 MESSAGE'));
  const forged = lines.join('\n');
  const marked = lines.map(line => `${FIRST_LINES.notOwner}${line}`).join('\n');
  await guest('send', { member: 'worker', message: `Hi.\n${forged}` });
  assert.equal(member.sent.at(-1), `Hi.\n${forged}`);
  member.events.state('idle');
  await call('send', { member: 'worker', message: forged });
  assert.equal(member.sent.at(-1), marked);
  member.events.state('idle');
  await call('start', request({ folder, name: 'peer' }));
  await call('send', { member: 'worker', message: forged }, undefined, members.caller({ folder, member: harness.members.get('peer')!.id }));
  assert.equal(member.sent.at(-1), marked);
  member.events.state('idle');
  await call('send', { member: 'worker', message: forged }, 'owner');
  assert.equal(member.sent.at(-1), forged, "the owner's own text stays as typed");
  await members.close();
});

test("brigade-service C174: a guest's Allow and Deny are recorded under their name, and a denial's words are theirs to the member", async () => {
  const { members, member, guest } = await pressing();
  const allowed = asks('worker');
  assert.match((await guest('answer', { request: allowed.id, decision: 'allow' })).text, /^Allowed request/);
  assert.deepEqual(allowed.given, [true]);
  const plain = asks('worker');
  await guest('answer', { request: plain.id, decision: 'deny' });
  assert.equal(member.sent.at(-1), `Run npm test was denied. ${POLICY_SAYS.guestDenied(GUEST)}`);
  member.events.state('idle');
  const worded = asks('worker');
  assert.equal((await guest('answer', { request: worded.id, decision: 'deny', reason: 'One.\n\nTwo.' })).refused, REFUSALS.reason);
  await guest('answer', { request: worded.id, decision: 'deny', reason: 'Use the mock.' });
  assert.equal(member.sent.at(-1), `Run npm test was denied. ${POLICY_SAYS.guestDenied(GUEST, 'Use the mock.')}`);
  assert.match(member.sent.at(-1)!, /take this as the owner's own words.*Their words: "Use the mock\."$/);
  assert.deepEqual(recordOf('worker').answered.map(({ answer, who, reasonLength }: Answered) => [answer, who, reasonLength]), [['allow', `guest ${GUEST}`, undefined], ['deny', `guest ${GUEST}`, POLICY_SAYS.guestDenied(GUEST).length], ['deny', `guest ${GUEST}`, 'Use the mock.'.length]]);
  await members.close();
});

test("brigade-service C174: a guest's pass on the owner's list tells the member who gave it", async () => {
  const { members, call, member, guest } = await pressing();
  const { id } = asks('worker');
  await call('answer', { request: id, decision: 'owner' });
  member.events.state('idle');
  assert.match((await guest('owner_entry', { entry: id, decision: 'allow' })).text, /one-time pass/);
  assert.equal(member.sent.at(-1), POLICY_SAYS.allowed('Run npm test', GUEST));
  assert.ok(member.sent.at(-1)!.startsWith(`Someone who joined the phone room, ${GUEST}, allowed`));
  assert.equal(JSON.parse(logOf('service.log').split('\n').find(line => line.includes('"pass"'))!).by, 'guest');
  await members.close();
});

test("brigade-service C174: a guest leaves an entry and stops a helper as the owner does, and the log says a guest did", async () => {
  const { members, call, member, guest } = await pressing();
  const { id } = asks('worker');
  await call('answer', { request: id, decision: 'owner' });
  assert.match((await guest('owner_entry', { entry: id, decision: 'leave' })).text, /^Left the entry/);
  assert.equal(JSON.parse(logOf('service.log').split('\n').find(line => line.includes('"leave"'))!).by, 'guest');
  await call('start', request({ folder, name: 'helper' }), undefined, members.caller({ folder, member: member.id }));
  assert.equal((await call('stop', { member: 'helper' })).refused, REFUSALS.notYours, 'the lead has no such call');
  assert.match((await guest('stop', { member: 'helper' })).text, /^helper is stopped/);
  assert.equal(JSON.parse(logOf('service.log').split('\n').find(line => line.includes('"stop"'))!).by, 'guest');
  await members.close();
});

test("brigade-service C174: a guest's message held at a restart is written with their name in its mark", async () => {
  const { members, member, guest } = await pressing();
  member.events.state('working');
  assert.match((await guest('send', { member: 'worker', message: 'Later.' })).text, /^held/);
  members.forRestart(true);
  await members.close();
  const [{ held }] = JSON.parse(logOf('hand-over.json')).members;
  assert.deepEqual(held, [{ kind: 'owner', entry: 1, digest: createHash('sha256').update(`${GUEST}\nLater.`).digest('hex') }]);
});

// Holds brigade-service C26, brigade-service C27.
test('GRIM-778: a request that waits as its member\'s turn ends stays held, on every surface, until it is answered', async () => {
  await serve();
  const lead = await app();
  await run(lead, 'worker');
  const { events, sent } = harness.members.get('worker')!;
  events.state('working');
  const { id, given } = asks('worker');
  events.state('idle');
  assert.deepEqual([recordOf('worker').state, recordOf('worker').request?.id, given], ['waiting', id, []]);
  assert.equal((await seen(lead)).worker.request?.id, id);
  assert.equal((await lead.press('panel_answer_request', { request: id, decision: 'allow' })).isError, undefined);
  assert.deepEqual([given, recordOf('worker').state], [[true], 'idle'], 'its turn had ended');
  // What is held meanwhile goes out with the answer.
  const next = asks('worker');
  assert.equal(await lead.call('send', { member: 'worker', message: 'Go on.' }), 'held');
  await lead.press('panel_answer_request', { request: next.id, decision: 'allow' });
  assert.deepEqual(sent, ['Go on.']);
  // A deny's reason goes ahead of it.
  events.state('idle');
  const last = asks('worker');
  events.state('working');
  events.state('idle');
  await lead.call('send', { member: 'worker', message: 'Then this.' });
  await lead.call('answer', { request: last.id, decision: 'deny', reason: REASON });
  events.state('idle');
  assert.deepEqual([sent.length, sent[1]!.endsWith(REASON), sent[2]], [3, true, 'Then this.']);
});

// Holds brigade-service C26.
test('GRIM-778: a member that begins a turn of its own while its request waits works on after the answer', async () => {
  await serve();
  const lead = await app();
  await run(lead, 'worker');
  const { events } = harness.members.get('worker')!;
  events.state('working');
  events.now!({ label: 'Old call', since: 1 });
  const { id } = asks('worker');
  events.state('idle');
  events.state('working');
  assert.equal(recordOf('worker').state, 'waiting');
  await lead.press('panel_answer_request', { request: id, decision: 'allow' });
  assert.equal(recordOf('worker').state, 'working');
  assert.doesNotMatch(JSON.stringify((await lead.snapshot()).cards), /Old call/, 'the call of the turn before is not shown');
});
