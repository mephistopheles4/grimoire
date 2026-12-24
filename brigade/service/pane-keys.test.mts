// The pane's key (brigade-service C29), the service's part, through
// its pipe: a Claude Code lead's mod asks for one key on its connection, lists what waits on the
// owner, is shown an input with a nonce, and presses with an HMAC under the key. The claim numbers
// are spec 0033's, which Git keeps (docs/spec/README.md). What the pane draws is tested in brigade/pane-watches.test.ts, and the panels in tests/brigade-panel.test.mts.

import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hmacSha256Hex, keyOf, keyTagOf, nextRenewSecret, pressMessage, renewMessage, renewSecretOf, sendMessage, terminalMessage, viewMessage } from '../pane-key.ts';
import { DEFAULTS } from './names.ts';
import { ownConfig } from './ports.ts';
import { startService } from './service.ts';
import { checkout, connect, request, standIn } from './stand-in.mts';
import { comes, until } from './wait.mts';
import { projectFolder } from '../roster.ts';
import { FIRST_LINES, PANE_KEY_REFUSALS, PANEL_REFUSALS, REFUSALS, SEAT_REFUSALS } from './words.ts';

const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbk-')));
// The mod proves it is one by naming Claude Code's config folder, as it does for the browser panel:
// the one the service sees when called, which another suite in the same run may have set.
const config = () => ownConfig();
const folder = checkout(join(work, 'repo'));
const open = [];
let at, harness, count = 0;

beforeEach(() => {
  const data = join(work, `data-${count++}`);
  at = { folder: data, address: process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-brigade-panekey-${process.pid}-${count}` : join(data, 's') };
  harness = standIn();
  rmSync(join(folder, '.claude'), { recursive: true, force: true });
});

after(async () => {
  await Promise.all(open.map(service => service.close()));
  rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

async function serve(options = {}) {
  const service = await startService({ place: at, version: '0.0.1', settings: DEFAULTS, harnesses: new Map([['stand-in', harness]]), ...options });
  open.push(service);
  return service;
}

/** A Claude Code lead's connection: `pane` is its mod's call, `call` its model's. */
async function lead(hello = { paneKey: 1 }, options = {}) {
  const client = await connect(at, { folder, ...hello }, options);
  await client.ask('initialize', {});
  let key;
  const pane = async (given, named = config()) => {
    const text = await client.call('status', { engine: { ...(named === null ? {} : { config: named }), pane: given } });
    const answer = text.startsWith('Refused: ') ? text : JSON.parse(text);
    if (given.key === true && answer.key) key = answer.key;
    return answer;
  };
  /** Show input as the mod makes it: the list's nonce for the item, signed under the key, `signer` if given. */
  const view = async (id, signer = key) => {
    const { items } = await pane({ waiting: true });
    const nonce = items.find(item => item.id === id)?.view ?? '0'.repeat(32);
    return pane({ show: { id, nonce, mac: viewMac(signer ?? '00'.repeat(32), nonce, id) } });
  };
  return { ...client, pane, view };
}

const recordOf = name => readdirSync(join(at.folder, 'records')).map(file => JSON.parse(readFileSync(join(at.folder, 'records', file), 'utf8'))).find(record => record.name === name);
const listFile = () => JSON.parse(readFileSync(join(at.folder, 'owner-list.json'), 'utf8'));
const sha = text => createHash('sha256').update(text).digest('hex');
const mac = (key, nonce, input, decision) => createHmac('sha256', Buffer.from(key, 'hex')).update(pressMessage(nonce, sha(input), decision)).digest('hex');
const viewMac = (key, nonce, id) => createHmac('sha256', Buffer.from(key, 'hex')).update(viewMessage(nonce, id)).digest('hex');
const refused = words => `Refused: ${words}.`;
const INPUT = JSON.stringify({ rawInput: { command: 'npm test' } });

/** Makes `name` ask; `given` collects the answers it got, true for an allow. */
function asks(name, fields = {}) {
  const given = [];
  harness.members.get(name).events.asks({ kind: 'execute', title: 'Run npm test', input: INPUT, options: ['Allow once', 'Deny'], answer: allow => (given.push(allow), true), ...fields });
  return { id: recordOf(name).request?.id, given };
}

test('GRIM-292: the list names the ids of this connection\'s own members, and none of another\'s', async () => {
  await serve();
  const one = await lead();
  const two = await lead();
  await one.call('start', request({ folder, name: 'mine' }));
  await two.call('start', request({ folder, name: 'theirs' }));
  assert.deepEqual((await one.pane({ waiting: true })).own, [recordOf('mine').id]);
  assert.deepEqual((await two.pane({ waiting: true })).own, [recordOf('theirs').id]);
});

test('claim 17: a connection gets one key, on its first ask, never again; another connection gets its own', async () => {
  await serve();
  const one = await lead();
  const { key } = await one.pane({ key: true });
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal(await one.pane({ key: true }), refused(PANE_KEY_REFUSALS.given));
  assert.equal(await one.pane({ key: true }), refused(PANE_KEY_REFUSALS.given));
  const two = await lead();
  const other = (await two.pane({ key: true })).key;
  assert.match(other, /^[0-9a-f]{64}$/);
  assert.notEqual(other, key);
  // A call with no proof of the mod, as a model could send it, gets nothing.
  const three = await lead();
  assert.equal(await three.pane({ key: true }, null), refused(REFUSALS.config));
  assert.match((await three.pane({ key: true })).key, /^[0-9a-f]{64}$/, 'the refusal used up nothing');
  // A shim's reconnect, after the service started again, and an older copy, whose mod asks for no key, get none:
  // a key asked there is not the mod's.
  assert.equal(await (await lead({ paneKey: 1, again: true })).pane({ key: true }), refused(PANE_KEY_REFUSALS.given));
  assert.equal(await (await lead({})).pane({ key: true }), refused(PANE_KEY_REFUSALS.given));
  // A member is no lead, and asks for nothing.
  await one.call('start', request({ folder, name: 'worker' }));
  const member = await connect(at, { folder, member: harness.members.get('worker').id });
  assert.equal(await member.call('status', { engine: { config: config(), pane: { key: true } } }), refused(SEAT_REFUSALS.client));
});

test("GRIM-443: the snapshot the pane's key opens has what waits without its input, and a report's signature opens none", async () => {
  await serve();
  const one = await lead();
  const { key } = await one.pane({ key: true });
  await one.call('start', request({ folder, name: 'worker' }));
  const first = asks('worker', { input: 'the passed input' });
  await one.call('answer', { request: first.id, decision: 'owner' });
  const second = asks('worker', { input: 'the held input' });
  const signed = (word, text) => createHmac('sha256', Buffer.from(key, 'hex')).update(`${word}\n${sha(text)}`).digest('hex');
  const state = JSON.stringify({ session: '0a1b2c3d-0000-4000-8000-000000000001', name: 'lead', roster: null, ticks: { ticking: [], done: [] }, level: { level: 1, setAt: 0 }, log: null, marks: { kind: 'marks', v: 1, marks: [] } });
  assert.deepEqual(await one.pane({ report: { state, mac: signed('report', state) } }), {});
  const asked = JSON.stringify({ page: 'pane' });
  const view = await one.pane({ look: { asked, mac: signed('look', asked) } });
  assert.deepEqual([view.requests, view.ownerList].map(list => list.map(({ title, fullLength, input }) => [title, fullLength, input])), [[['Run npm test', 14, undefined]], [['Run npm test', 16, undefined]]]);
  assert.equal(view.requests[0].id, second.id);
  assert.deepEqual(view.header.omitted.map(({ at: where, why }) => [where, why]), [['requests.input', 'audience'], ['ownerList.input', 'audience']]);
  assert.ok(!/the (held|passed) input/.test(JSON.stringify(view)));
  assert.equal(await one.pane({ look: { asked: state, mac: signed('report', state) } }), refused(PANE_KEY_REFUSALS.look));
});

test("brigade-panel C99: a report of another session gives the pane's snapshot another number, also when both draw the same", async () => {
  await serve();
  const one = await lead();
  const { key } = await one.pane({ key: true });
  const signed = (word, text) => createHmac('sha256', Buffer.from(key, 'hex')).update(`${word}\n${sha(text)}`).digest('hex');
  const report = session => {
    const state = JSON.stringify({ session, name: 'lead', roster: null, ticks: { ticking: [], done: [] }, level: { level: 1, setAt: 0 }, log: null, marks: { kind: 'marks', v: 1, marks: [] } });
    return one.pane({ report: { state, mac: signed('report', state) } });
  };
  const numberNow = async () => {
    const asked = JSON.stringify({ page: 'pane' });
    return (await one.pane({ look: { asked, mac: signed('look', asked) } })).header.version;
  };
  const [before, after] = ['0a1b2c3d-0000-4000-8000-000000000001', '0a1b2c3d-0000-4000-8000-000000000002'];
  assert.deepEqual(await report(before), {});
  const first = await numberNow();
  assert.equal(await numberNow(), first, 'nothing changed');
  assert.deepEqual(await report(after), {});
  assert.notEqual(await numberNow(), first);
});

test("C98: a press on Open that the pane's key signed opens the link found for that card, by its title alone", async t => {
  const was = process.env.CLAUDE_CONFIG_DIR;
  const engine = join(work, 'engine');
  process.env.CLAUDE_CONFIG_DIR = engine;
  t.after(() => void (was === undefined ? delete process.env.CLAUDE_CONFIG_DIR : (process.env.CLAUDE_CONFIG_DIR = was)));
  const session = '11111111-0000-4000-8000-000000000001';
  for (const part of ['sessions', join('projects', projectFolder(folder))]) mkdirSync(join(engine, part), { recursive: true });
  writeFileSync(join(engine, 'sessions', '11.json'), JSON.stringify({ pid: 11, sessionId: session, cwd: folder, kind: 'interactive', name: 'one', status: 'idle', updatedAt: Date.now() }));
  writeFileSync(join(engine, 'projects', projectFolder(folder), `${session}.jsonl`), `${JSON.stringify({ type: 'system', subtype: 'bridge_status', url: 'https://claude.ai/code/session_01FOUND' })}\n`);
  const opened = [];
  let fails = false;
  const start = (_program, args) => {
    opened.push(args);
    const child = new EventEmitter();
    setImmediate(() => (fails ? child.emit('error', new Error(`cannot start ${args[0]}`)) : child.emit('spawn')));
    return child;
  };
  await serve({ web: { platform: 'darwin', start } });
  const one = await lead();
  const { key } = await one.pane({ key: true });
  const signed = (word, text, by = key) => createHmac('sha256', Buffer.from(by, 'hex')).update(`${word}\n${sha(text)}`).digest('hex');
  const press = (asked, word = 'open', by = key) => one.pane({ open: { asked, mac: signed(word, asked, by) } });
  const wanted = JSON.stringify({ card: 'one' });
  assert.equal(await press(wanted), refused(PANE_KEY_REFUSALS.noReport));
  const cards = ['one', 'two'].map(title => ({ title, work: '', settings: '', status: 'working' }));
  const state = JSON.stringify({ session: '0a1b2c3d-0000-4000-8000-000000000001', name: 'lead', roster: { cards, todos: [] }, ticks: { ticking: [], done: [] }, level: { level: 1, setAt: 0 }, log: null, marks: { kind: 'marks', v: 1, marks: [] } });
  await one.pane({ report: { state, mac: signed('report', state) } });
  const look = JSON.stringify({ page: 'pane' });
  // The first snapshot has the sessions: one made before they were read would say that each is gone.
  const view = await one.pane({ look: { asked: look, mac: signed('look', look) } });
  assert.deepEqual([view.cards[0].session, view.cards[0].word, view.cards[0].canOpen], [{ state: 'idle', name: 'one' }, 'idle', true]);
  assert.ok(!JSON.stringify(view).includes('01FOUND'));

  // Signed as another call, under another key, by a caller with no key, or for a card with no link: nothing opens.
  assert.equal(await press(wanted, 'look'), refused(PANE_KEY_REFUSALS.open));
  assert.equal(await press(wanted, 'open', '00'.repeat(32)), refused(PANE_KEY_REFUSALS.open));
  assert.equal(await (await lead()).pane({ open: { asked: wanted, mac: signed('open', wanted) } }), refused(PANE_KEY_REFUSALS.noKey));
  for (const given of [{ card: 'two' }, { card: 'https://claude.ai/code/session_01OTHER' }, {}]) assert.equal(await press(JSON.stringify(given)), refused(PANEL_REFUSALS.noLink));
  assert.deepEqual(opened, []);

  assert.deepEqual(await press(wanted), {});
  assert.deepEqual(opened, [['claude://claude.ai/code/session_01FOUND']]);
  fails = true;
  assert.equal(await press(wanted), refused(PANEL_REFUSALS.unopenedLink));
  const log = readFileSync(join(at.folder, 'service.log'), 'utf8');
  assert.match(log, /the opener did not start/);
  assert.ok(!log.includes('01FOUND'), 'the link is in no log');
});

test('claim 17: a press with a valid HMAC over the service\'s nonce and the SHA-256 of the input it holds allows, once, and the record names the pane', async () => {
  await serve();
  const one = await lead();
  const { key } = await one.pane({ key: true });
  await one.call('start', request({ folder, name: 'worker' }));
  const { id, given } = asks('worker');
  const { hasKey, items } = await one.pane({ waiting: true });
  assert.equal(hasKey, true);
  assert.deepEqual(items.map(({ id: shown, is, title, lines, length, isCut, isKept }) => [shown, is, title, lines, length, isCut, isKept]), [[id, 'request', 'Run npm test', 1, INPUT.length, false, true]]);
  assert.equal('input' in items[0], false, 'the list holds no input: Show input asks for it');
  const shown = await one.view(id);
  assert.deepEqual([shown.input, shown.isCut], [INPUT, false]);
  assert.match(shown.nonce, /^[0-9a-f]{32}$/);
  // The mod's own HMAC, with no Node, is Node's.
  const signed = mac(key, shown.nonce, shown.input, 'allow');
  assert.equal(hmacSha256Hex(keyOf(key), pressMessage(shown.nonce, sha(shown.input), 'allow')), signed);
  assert.match((await one.pane({ press: { id, decision: 'allow', nonce: shown.nonce, mac: signed } })).said, /^Allowed request/);
  assert.deepEqual(given, [true]);
  const [kept] = recordOf('worker').answered;
  assert.deepEqual([kept.answer, kept.who, kept.surface], ['allow', 'owner', 'pane']);
  assert.equal(await one.pane({ press: { id, decision: 'allow', nonce: shown.nonce, mac: signed } }), refused(PANE_KEY_REFUSALS.nonce), 'a used nonce');
});

test("brigade-service C152: a request to rejoin is listed with its facts, and only a press the pane's key signed admits or refuses it", async () => {
  await serve();
  const one = await lead();
  const { key } = await one.pane({ key: true });
  await one.call('start', request({ folder, name: 'worker' }));
  await one.call('stop', { member: 'worker' });
  const ask = async () => /request ([0-9a-f]{32})/.exec(await (await connect(at, { folder })).call('rejoin', { member: 'worker' }))[1];
  const [first, second] = [await ask(), await ask()];
  const listed = async () => (await one.pane({ waiting: true })).items.map(({ id, is, name, app, conversation, inWorktree }) => [id, is, name, app, conversation, inWorktree]);
  assert.deepEqual(await listed(), [first, second].map(id => [id, 'rejoin', 'worker', '', false, false]));
  const press = async (id, decision, by = key) => {
    const { nonce, input } = await one.view(id);
    const { app, conversation, inWorktree } = JSON.parse(input);
    assert.deepEqual([app, conversation, inWorktree], ['', false, false], 'the press signs the facts');
    return one.pane({ press: { id, decision, nonce, mac: mac(by, nonce, input, decision) } });
  };
  assert.equal(await press(first, 'allow', '00'.repeat(32)), refused(PANE_KEY_REFUSALS.mac));
  assert.equal(await press(first, 'deny'), refused(PANE_KEY_REFUSALS.decision));
  assert.equal((await listed()).length, 2);
  // The lead's own admit may not choose between two, so this one is the owner's.
  assert.match((await press(second, 'allow')).said, /^Admitted the session that asked as worker/);
  assert.deepEqual(await listed(), []);
  await one.call('stop', { member: 'worker' });
  assert.match((await press(await ask(), 'refuse')).said, /^Refused the request/);
  assert.deepEqual(await listed(), []);
});

test('claim 17: no key, a wrong key, a used nonce, another input\'s SHA-256, or a key or nonce of another connection allows nothing and makes no pass', async () => {
  await serve();
  const one = await lead();
  const { key } = await one.pane({ key: true });
  const two = await lead();
  const otherKey = (await two.pane({ key: true })).key;
  const keyless = await lead();
  await one.call('start', request({ folder, name: 'worker' }));
  const { id, given } = asks('worker');
  const { nonce } = await one.view(id);
  const press = (who, fields) => who.pane({ press: { id, decision: 'allow', nonce, ...fields } });

  // With no key on its connection a caller, as a lead's model is, reads no input and its press counts for nothing.
  assert.equal(await keyless.view(id, key), refused(PANE_KEY_REFUSALS.noKey), 'no input without the key');
  const listed = await keyless.pane({ waiting: true });
  assert.deepEqual([listed.hasKey, listed.items], [false, []]);
  // On the mod's own connection, Show input signed with another key, or with a nonce the list never gave, shows nothing.
  assert.equal(await one.view(id, otherKey), refused(PANE_KEY_REFUSALS.mac), 'a view signed with another key');
  // That spent nothing: the pane's own Show input still works with the nonce the list gave.
  assert.equal((await one.view(id)).input, INPUT);
  assert.equal(await one.pane({ show: { id, nonce: 'e'.repeat(32), mac: viewMac(key, 'e'.repeat(32), id) } }), refused(PANE_KEY_REFUSALS.nonce));
  assert.equal(await press(keyless, { mac: mac(key, nonce, INPUT, 'allow') }), refused(PANE_KEY_REFUSALS.noKey));
  // No proof of the mod, as a lead's model could send it.
  assert.equal(await one.pane({ press: { id, decision: 'allow', nonce, mac: mac(key, nonce, INPUT, 'allow') } }, null), refused(REFUSALS.config));
  // Each of these uses its nonce up, so each takes a fresh one.
  const fresh = async () => (await one.view(id)).nonce;
  let n = await fresh();
  assert.equal(await press(one, { nonce: n, mac: mac('00'.repeat(32), n, INPUT, 'allow') }), refused(PANE_KEY_REFUSALS.mac), 'a wrong key');
  assert.equal(await press(one, { nonce: n, mac: mac(key, n, INPUT, 'allow') }), refused(PANE_KEY_REFUSALS.nonce), 'its nonce went with the wrong press');
  n = await fresh();
  assert.equal(await press(one, { nonce: n, mac: mac(key, n, 'another input', 'allow') }), refused(PANE_KEY_REFUSALS.mac), "another input's SHA-256");
  n = await fresh();
  assert.equal(await press(one, { nonce: n, mac: mac(key, n, INPUT, 'deny') }), refused(PANE_KEY_REFUSALS.mac), 'signed for another decision');
  n = await fresh();
  assert.equal(await press(one, { nonce: n, mac: mac(otherKey, n, INPUT, 'allow') }), refused(PANE_KEY_REFUSALS.mac), "another connection's key");
  n = await fresh();
  assert.equal(await press(two, { nonce: n, mac: mac(otherKey, n, INPUT, 'allow') }), refused(PANE_KEY_REFUSALS.nonce), "a nonce given another connection");
  assert.equal(await press(one, { nonce: 'f'.repeat(32), mac: mac(key, 'f'.repeat(32), INPUT, 'allow') }), refused(PANE_KEY_REFUSALS.nonce), 'a nonce never given');
  assert.deepEqual([given, recordOf('worker').state, recordOf('worker').request.id], [[], 'waiting', id]);

  // The same on an entry of the owner's list: nothing passes, and the entry stays.
  await one.call('answer', { request: id, decision: 'owner' });
  n = await fresh();
  assert.equal(await one.pane({ press: { id, decision: 'allow', nonce: n, mac: mac(otherKey, n, INPUT, 'allow') } }), refused(PANE_KEY_REFUSALS.mac));
  assert.equal(listFile().length, 1);
  const again = asks('worker');
  assert.deepEqual(again.given, [], 'no pass was made');

  // A Deny signed right counts, as the owner's from the pane.
  const shown = await one.view(again.id);
  assert.match((await one.pane({ press: { id: again.id, decision: 'deny', nonce: shown.nonce, mac: mac(key, shown.nonce, INPUT, 'deny') } })).said, /^Denied/);
  assert.deepEqual(again.given, [false]);
  const denied = recordOf('worker').answered.at(-1);
  assert.deepEqual([denied.answer, denied.who, denied.surface], ['deny', 'owner', 'pane']);
});

test('claim 17: an entry\'s Allow by the pane makes a pass for the input shown; Leave takes it off; a cut input has no allow', async () => {
  await serve();
  const one = await lead();
  const { key } = await one.pane({ key: true });
  await one.call('start', request({ folder, name: 'worker' }));
  harness.members.get('worker').events.state('working');
  const first = asks('worker');
  await one.call('answer', { request: first.id, decision: 'owner', note: 'Looks fine to me.' });
  const [entry] = (await one.pane({ waiting: true })).items;
  assert.deepEqual([entry.id, entry.is, entry.note, entry.why], [first.id, 'entry', 'Looks fine to me.', 'passed']);
  let { nonce, input } = await one.view(first.id);
  assert.equal(await one.pane({ press: { id: first.id, decision: 'deny', nonce, mac: mac(key, nonce, input, 'deny') } }), refused(PANE_KEY_REFUSALS.decision));
  ({ nonce, input } = await one.view(first.id));
  assert.match((await one.pane({ press: { id: first.id, decision: 'allow', nonce, mac: mac(key, nonce, input, 'allow') } })).said, /one-time pass/);
  assert.equal(listFile().length, 0);
  assert.deepEqual(asks('worker').given, [true], 'the pass allows the same input once');
  assert.match(readFileSync(join(at.folder, 'service.log'), 'utf8'), /"what":"pass","surface":"pane"/);

  const second = asks('worker', { input: JSON.stringify({ rawInput: { command: 'npm run lint' } }) });
  await one.call('answer', { request: second.id, decision: 'owner' });
  ({ nonce, input } = await one.view(second.id));
  assert.match((await one.pane({ press: { id: second.id, decision: 'leave', nonce, mac: mac(key, nonce, input, 'leave') } })).said, /^Left the entry/);
  assert.deepEqual((await one.pane({ waiting: true })).items, []);

  // An input cut when held cannot be shown whole, so nothing allows it.
  const long = asks('worker', { input: JSON.stringify({ rawInput: { command: 'x'.repeat(200000) } }) });
  const shown = await one.view(long.id);
  assert.equal(shown.isCut, true);
  assert.equal(await one.pane({ press: { id: long.id, decision: 'allow', nonce: shown.nonce, mac: mac(key, shown.nonce, shown.input, 'allow') } }), refused(REFUSALS.cut));
  assert.deepEqual(long.given, []);
});

test('S5.2: after the service started again, a lead\'s own connection gets no key, and a model there reads no entry\'s input and allows nothing', async () => {
  await serve();
  // The shim's reconnect: the mod asked the service before, and asks this one for nothing.
  const again = await lead({ paneKey: 1, again: true });
  await again.call('start', request({ folder, name: 'worker' }));
  const { id, given } = asks('worker');
  await again.call('answer', { request: id, decision: 'owner' });
  assert.equal(await again.pane({ key: true }), refused(PANE_KEY_REFUSALS.given));
  const listed = await again.pane({ waiting: true });
  assert.deepEqual([listed.hasKey, listed.items.map(item => [item.id, item.is, 'view' in item, 'input' in item])], [false, [[id, 'entry', false, false]]]);
  assert.equal(await again.view(id, '11'.repeat(32)), refused(PANE_KEY_REFUSALS.noKey));
  assert.equal(await again.pane({ press: { id, decision: 'allow', nonce: '1'.repeat(32), mac: '1'.repeat(64) } }), refused(PANE_KEY_REFUSALS.noKey));
  assert.equal(listFile().length, 1);
  assert.deepEqual(asks('worker').given, [], 'no pass was made');
  assert.deepEqual(given, [false]);
});

// --- brigade-service C30: the pane's key survives a restart of the service ---

const RENEWS = { paneKey: 1, renews: 1 };
const AGAIN = { ...RENEWS, again: true, canRenew: true };
const secretOf = key => renewSecretOf(keyOf(key));
const renewMac = (secret, nonce) => createHmac('sha256', Buffer.from(secret, 'hex')).update(renewMessage(nonce)).digest('hex');
/** A shim's check (brigade-service C30), under `secret`, once per connection. */
const shimCheck = secret => {
  let isAnswered = false;
  return ({ nonce, mac: sent }) => {
    const ok = !isAnswered && typeof nonce === 'string' && sent === renewMac(secret, nonce);
    isAnswered = true;
    return ok;
  };
};
const controls = (client, kind) => client.lines.filter(line => line.brigade === kind);
/** The renewal the mod sends: the list's nonce, signed under the renewal secret it holds, in hex. */
async function renew(client, secret, nonce) {
  const given = nonce ?? (await client.pane({ waiting: true })).renewNonce;
  return client.pane({ key: true, renew: { nonce: given, mac: renewMac(secret, given) } });
}

test('the secret, the next secret, the proof and the key tag match fixed values, so a shim and a mod of different builds agree', () => {
  // Worked out apart from pane-key.ts, with node:crypto alone.
  const key = keyOf('ab'.repeat(32));
  const first = renewSecretOf(key);
  assert.equal(first, '90a1eab136142b7d61eedbf8c987cda24053e7404bbefa50204fcebc0b531eaa');
  assert.equal(nextRenewSecret(first, 'b'.repeat(32)), 'fb6af97029f0427cedc2ced5df10e58d4a40af76ac8a8ec36456b86f8d795cac');
  assert.equal(renewMac(first, 'b'.repeat(32)), '5f31ca95754bc38459e9d3a963719f3ec6e6c66070f2d88ccd6d7330b55fd0ec');
  assert.equal(keyTagOf(key), '5ed235e53dce214a');
});

test('after a restart the mod renews its key through the shim\'s check, the shim is told the first secret before the key\'s answer, and each renewal moves the secret on with no line', async () => {
  const first = await serve();
  const one = await lead(RENEWS);
  const { key } = await one.pane({ key: true });
  // The secret goes to the shim in a control line, before the key's answer, and is the one the mod works out.
  const at0 = one.lines.findIndex(line => line.brigade === 'renew');
  const atKey = one.lines.findIndex(line => line.result?.content?.[0]?.text?.includes(key));
  assert.ok(at0 >= 0 && at0 < atKey, 'the renew line comes before the key\'s answer');
  assert.deepEqual(controls(one, 'renew'), [{ brigade: 'renew', secret: secretOf(key) }]);
  assert.equal('renew' in (await one.pane({ waiting: true })), false);

  await first.close();
  const second = await serve();
  const again = await lead(AGAIN, { check: shimCheck(secretOf(key)) });
  const listed = await again.pane({ waiting: true });
  assert.equal(listed.hasKey, false);
  assert.match(listed.renewNonce, /^[0-9a-f]{32}$/);
  const renewed = await renew(again, secretOf(key), listed.renewNonce);
  assert.match(renewed.key, /^[0-9a-f]{64}$/);
  assert.notEqual(renewed.key, key);
  assert.deepEqual(controls(again, 'renew'), [], 'a renewal sends the shim no secret');
  assert.equal(controls(again, 'check').length, 1);
  assert.equal((await again.pane({ waiting: true })).keyTag, keyTagOf(keyOf(renewed.key)), 'the list carries the tag of the connection\'s key');
  // Show input and Allow work for a member the lead starts on the new service.
  await again.call('start', request({ folder, name: 'worker' }));
  const { id, given } = asks('worker');
  const shown = await again.view(id, renewed.key);
  assert.equal(shown.input, INPUT);
  assert.match((await again.pane({ press: { id, decision: 'allow', nonce: shown.nonce, mac: mac(renewed.key, shown.nonce, INPUT, 'allow') } })).said, /^Allowed request/);
  assert.deepEqual(given, [true]);
  assert.equal('renewNonce' in (await again.pane({ waiting: true })), false, 'a connection with a key lists no nonce');

  // A second restart renews under the next secret, which the shim and the mod each work out; the old one proves nothing.
  const next = nextRenewSecret(secretOf(key), listed.renewNonce);
  await second.close();
  await serve();
  const stale = await lead(AGAIN, { check: shimCheck(next) });
  assert.equal(await renew(stale, secretOf(key)), refused(PANE_KEY_REFUSALS.renew));
  const third = await lead(AGAIN, { check: shimCheck(next) });
  assert.match((await renew(third, next)).key, /^[0-9a-f]{64}$/);
});

test('a wrong proof, a stale nonce, a second try or a shim that says no gives no key, with the renew refusal; a plain ask gets given', async () => {
  await serve();
  const old = 'cd'.repeat(32);
  // A plain ask on a reconnect is refused as today, and spends no try.
  const plain = await lead(AGAIN, { check: shimCheck(secretOf(old)) });
  assert.equal(await plain.pane({ key: true }), refused(PANE_KEY_REFUSALS.given));
  assert.match((await renew(plain, secretOf(old))).key, /^[0-9a-f]{64}$/, 'the plain ask spent no try');
  // A wrong proof: the shim says no, and the try is spent, so the right one after it gets nothing either.
  const wrong = await lead(AGAIN, { check: shimCheck(secretOf(old)) });
  assert.equal(await renew(wrong, secretOf('ef'.repeat(32))), refused(PANE_KEY_REFUSALS.renew));
  assert.equal('renewNonce' in (await wrong.pane({ waiting: true })), false, 'no nonce after the try');
  assert.equal(await renew(wrong, secretOf(old), 'a'.repeat(32)), refused(PANE_KEY_REFUSALS.renew));
  // A stale nonce: only the last one listed counts, and the shim is never asked.
  const stale = await lead(AGAIN, { check: shimCheck(secretOf(old)) });
  const early = (await stale.pane({ waiting: true })).renewNonce;
  await stale.pane({ waiting: true });
  assert.equal(await renew(stale, secretOf(old), early), refused(PANE_KEY_REFUSALS.renew));
  assert.equal(controls(stale, 'check').length, 0);
  // A mac that is not 64 hex characters is never sent to the shim.
  const odd = await lead(AGAIN, { check: shimCheck(secretOf(old)) });
  const n = (await odd.pane({ waiting: true })).renewNonce;
  assert.equal(await odd.pane({ key: true, renew: { nonce: n, mac: 'xyz' } }), refused(PANE_KEY_REFUSALS.renew));
  assert.equal(controls(odd, 'check').length, 0);
  // A shim that says no.
  const no = await lead(AGAIN, { check: () => false });
  assert.equal(await renew(no, secretOf(old)), refused(PANE_KEY_REFUSALS.renew));
  // A connection whose shim said it holds no secret lists no nonce, and renews nothing.
  const none = await lead({ ...RENEWS, again: true }, { check: shimCheck(secretOf(old)) });
  assert.equal('renewNonce' in (await none.pane({ waiting: true })), false);
  assert.equal(await renew(none, secretOf(old), 'a'.repeat(32)), refused(PANE_KEY_REFUSALS.renew));
  // No proof of the mod, as a lead's model could send it.
  const model = await lead(AGAIN, { check: shimCheck(secretOf(old)) });
  const m = (await model.pane({ waiting: true })).renewNonce;
  assert.equal(await model.pane({ key: true, renew: { nonce: m, mac: renewMac(secretOf(old), m) } }, null), refused(REFUSALS.config));
});

test('a shim that does not answer the check within 5 seconds gives no key', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await serve();
  const old = 'cd'.repeat(32);
  const silent = await lead(AGAIN, { check: () => undefined });
  let answer;
  const renewed = renew(silent, secretOf(old)).then(said => (answer = said));
  await until(() => controls(silent, 'check').length === 1, 'the shim is asked');
  t.mock.timers.tick(4999);
  // A later answer on the same connection comes first.
  await silent.pane({ waiting: true });
  assert.equal(answer, undefined, 'it waits for the shim');
  t.mock.timers.tick(1);
  assert.equal(await comes(renewed, 'the renewal is refused'), refused(PANE_KEY_REFUSALS.renew));
});

test('brigade-service C30: a second key ask on a connection that gave a key contests it, and the shim is told to forget its secret', async () => {
  const first = await serve();
  // A model asks first, and the mod's ask comes second: the connection is contested.
  const one = await lead(RENEWS);
  const { key } = await one.pane({ key: true });
  assert.equal(await one.pane({ key: true }), refused(PANE_KEY_REFUSALS.given));
  assert.deepEqual(controls(one, 'renew'), [{ brigade: 'renew', secret: secretOf(key) }, { brigade: 'renew', secret: null }]);
  // After a restart on a new connection, a model that renewed with the stolen key is contested by the mod's next plain ask.
  await first.close();
  await serve();
  const again = await lead(AGAIN, { check: shimCheck(secretOf(key)) });
  const renewed = await renew(again, secretOf(key));
  assert.match(renewed.key, /^[0-9a-f]{64}$/);
  assert.equal(await again.pane({ key: true }), refused(PANE_KEY_REFUSALS.given));
  assert.deepEqual(controls(again, 'renew').map(line => line.secret), [null]);
  // A renewal ask on the contested connection is refused with given's words, as S4.1 and claim 2 say.
  assert.equal(await again.pane({ key: true, renew: { nonce: 'ab'.repeat(16), mac: 'cd'.repeat(32) } }), refused(PANE_KEY_REFUSALS.given));
});

test('an older shim or a reconnect with no secret gets no control line, no nonce and no key, as today', async () => {
  await serve();
  const older = await lead({ paneKey: 1 });
  const { key } = await older.pane({ key: true });
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.deepEqual(controls(older, 'renew'), [], 'a shim that did not say renews gets no renew line');
  assert.equal(await older.pane({ key: true }), refused(PANE_KEY_REFUSALS.given));
  assert.deepEqual(controls(older, 'renew'), [], 'nor a clear');
  // canRenew from a shim that did not say renews counts for nothing.
  const odd = await lead({ paneKey: 1, again: true, canRenew: true });
  assert.equal('renewNonce' in (await odd.pane({ waiting: true })), false);
  assert.equal(await odd.pane({ key: true }), refused(PANE_KEY_REFUSALS.given));
});

test('no file the service writes, its log included, holds a key or a renewal secret', async () => {
  const first = await serve();
  const one = await lead(RENEWS);
  const { key } = await one.pane({ key: true });
  await first.close();
  await serve();
  const again = await lead({ ...AGAIN, canRenew: { secret: secretOf(key) } }, { check: shimCheck(secretOf(key)) });
  const odd = await lead(AGAIN, { check: shimCheck(secretOf(key)) });
  await odd.pane({ key: true, renew: { nonce: { x: secretOf(key) }, mac: [secretOf(key)] } });
  await odd.pane({ key: true, renew: 'x' });
  const good = await lead(AGAIN, { check: shimCheck(secretOf(key)) });
  const goodNonce = (await good.pane({ waiting: true })).renewNonce;
  const renewed = await renew(good, secretOf(key), goodNonce);
  await again.pane({ waiting: true });
  const all = [];
  const walk = dir => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile()) all.push(readFileSync(path, 'latin1'));
    }
  };
  walk(at.folder);
  const text = all.join('\n');
  for (const value of [key, secretOf(key), renewed.key, nextRenewSecret(secretOf(key), goodNonce)]) assert.equal(text.includes(value), false);
});

const sendMac = (key, nonce, member, text) => createHmac('sha256', Buffer.from(key, 'hex')).update(sendMessage(nonce, member, sha(text))).digest('hex');

test("GRIM-541: the owner's send from the pane, signed over the list's nonce, the member's id and the text's SHA-256, reaches the member once, as the owner's", async () => {
  await serve();
  const one = await lead();
  const { key } = await one.pane({ key: true });
  await one.call('start', request({ folder, name: 'worker' }));
  const id = recordOf('worker').id;
  const text = 'Keep the 36 px column.\nAnd the dial.';
  const { sendNonce: nonce } = await one.pane({ waiting: true });
  assert.match(nonce, /^[0-9a-f]{32}$/);
  assert.equal((await one.pane({ waiting: true })).sendNonce, nonce, 'the nonce holds until a send spends it');
  // The mod's own HMAC, with no Node, is Node's.
  assert.equal(hmacSha256Hex(keyOf(key), sendMessage(nonce, id, sha(text))), sendMac(key, nonce, id, text));
  const { events, sent, lines } = harness.members.get('worker');
  events.state('idle');
  assert.equal((await one.pane({ send: { member: id, text, nonce, mac: sendMac(key, nonce, id, text) } })).said, 'delivered');
  assert.deepEqual([sent.at(-1), lines.at(-1)], [text, FIRST_LINES.owner]);
  const kept = JSON.parse(readFileSync(join(at.folder, 'messages', `${id}.json`), 'utf8')).messages.at(-1);
  assert.deepEqual([kept.text, kept.from, kept.surface], [text, 'owner', 'pane']);
  assert.equal(await one.pane({ send: { member: id, text, nonce, mac: sendMac(key, nonce, id, text) } }), refused(PANE_KEY_REFUSALS.nonce), 'a used nonce');
});

test("GRIM-427: a press on Open in terminal or Take back, signed over the list's nonce, the act and the member's id, is the owner's, once", async () => {
  await serve();
  const one = await lead();
  const { key } = await one.pane({ key: true });
  const two = await lead();
  const otherKey = (await two.pane({ key: true })).key;
  await one.call('start', request({ folder, name: 'worker' }));
  await two.call('start', request({ folder, name: 'other' }));
  const id = recordOf('worker').id;
  const theirs = recordOf('other').id;
  const nonce = async () => (await one.pane({ waiting: true })).terminalNonce;
  const macOf = (by, n, act, member) => hmacSha256Hex(keyOf(by), terminalMessage(n, act, member));
  const press = fields => one.pane({ terminal: { member: id, act: 'terminal', ...fields } });
  const n = await nonce();
  assert.match(n, /^[0-9a-f]{32}$/);
  assert.equal(await press({ nonce: n, mac: macOf(otherKey, n, 'terminal', id) }), refused(PANE_KEY_REFUSALS.terminal), 'another key');
  assert.equal(await press({ nonce: n, act: 'take_back', mac: macOf(key, n, 'terminal', id) }), refused(PANE_KEY_REFUSALS.terminal), 'another act');
  assert.equal(await press({ nonce: n, member: theirs, mac: macOf(key, n, 'terminal', id) }), refused(PANE_KEY_REFUSALS.terminal), 'another member');
  assert.equal(await press({ nonce: n, act: 'stop', mac: macOf(key, n, 'stop', id) }), refused(PANE_KEY_REFUSALS.input), 'no other act');
  assert.equal(await press({ nonce: 'e'.repeat(32), mac: macOf(key, 'e'.repeat(32), 'terminal', id) }), refused(PANE_KEY_REFUSALS.nonce));
  assert.equal(await one.pane({ terminal: { member: id, act: 'terminal', nonce: n, mac: macOf(key, n, 'terminal', id) } }, null), refused(REFUSALS.config), 'no proof of the mod');
  assert.equal(await nonce(), n, 'none of those spent it');
  // The stand-in harness opens no session again, so the service's own answer to the owner's press shows that it was taken.
  assert.equal(await press({ nonce: n, mac: macOf(key, n, 'terminal', id) }), refused(REFUSALS.resumeNone));
  assert.equal(await press({ nonce: n, mac: macOf(key, n, 'terminal', id) }), refused(PANE_KEY_REFUSALS.nonce), 'a used one');
  const next = await nonce();
  assert.equal(await press({ nonce: next, act: 'take_back', mac: macOf(key, next, 'take_back', id) }), refused(REFUSALS.terminalNone));
  const last = await nonce();
  assert.equal(await press({ nonce: last, member: theirs, mac: macOf(key, last, 'terminal', theirs) }), refused(REFUSALS.member), "another lead's member");
});

test("GRIM-541: a send with no key, another key, another text or member than signed, or to another lead's member, sends nothing", async () => {
  await serve();
  const one = await lead();
  const { key } = await one.pane({ key: true });
  const two = await lead();
  const otherKey = (await two.pane({ key: true })).key;
  const keyless = await lead();
  await one.call('start', request({ folder, name: 'worker' }));
  await two.call('start', request({ folder, name: 'other' }));
  const id = recordOf('worker').id;
  const theirs = recordOf('other').id;
  const nonce = async (who = one) => (await who.pane({ waiting: true })).sendNonce;
  const send = async (fields, who = one) => who.pane({ send: { member: id, text: 'hi', ...fields } });
  assert.equal(await keyless.pane({ waiting: true }).then(l => l.sendNonce), undefined, 'no nonce without the key');
  const n = await nonce();
  assert.equal(await send({ nonce: n, mac: sendMac(key, n, id, 'hi') }, keyless), refused(PANE_KEY_REFUSALS.noKey));
  assert.equal(await send({ nonce: n, mac: sendMac(otherKey, n, id, 'hi') }), refused(PANE_KEY_REFUSALS.send), 'another key');
  assert.equal(await send({ nonce: n, mac: sendMac(key, n, id, 'bye') }), refused(PANE_KEY_REFUSALS.send), 'another text');
  assert.equal(await send({ nonce: n, member: theirs, mac: sendMac(key, n, id, 'hi') }), refused(PANE_KEY_REFUSALS.send), 'another member');
  assert.equal(await send({ nonce: 'e'.repeat(32), mac: sendMac(key, 'e'.repeat(32), id, 'hi') }), refused(PANE_KEY_REFUSALS.nonce));
  // No proof of the mod, as a lead's model could send it.
  assert.equal(await one.pane({ send: { member: id, text: 'hi', nonce: n, mac: sendMac(key, n, id, 'hi') } }, null), refused(REFUSALS.config));
  // None of those spent the pane's nonce: a send the key signed still holds it, and spends it, here on another lead's member.
  assert.equal(await nonce(), n);
  assert.equal(await send({ nonce: n, member: theirs, mac: sendMac(key, n, theirs, 'hi') }), refused(REFUSALS.member), "another lead's member");
  assert.equal(await send({ nonce: n, mac: sendMac(key, n, id, 'hi') }), refused(PANE_KEY_REFUSALS.nonce), 'spent by the signed send');
  assert.deepEqual([harness.members.get('worker').sent, harness.members.get('other').sent], [[], []]);
});
