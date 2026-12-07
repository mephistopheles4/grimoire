// The pane's key (docs/spec/0033-brigade-permission-policy.md, S5.2), the service's part, through
// its pipe: a Claude Code lead's mod asks for one key on its connection, lists what waits on the
// owner, is shown an input with a nonce, and presses with an HMAC under the key. The claim numbers
// are that spec's S10. What the pane draws is tested in brigade/set-roster.test.ts, and the panels in tests/brigade-panel.test.mjs.

import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hmacSha256Hex, keyOf, pressMessage, viewMessage } from '../pane-key.ts';
import { DEFAULTS } from './names.ts';
import { ownConfig } from './ports.ts';
import { startService } from './service.ts';
import { checkout, connect, request, standIn } from './stand-in.mjs';
import { PANE_KEY_REFUSALS, REFUSALS, SEAT_REFUSALS } from './words.ts';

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

async function serve() {
  const service = await startService({ place: at, version: '0.0.1', settings: DEFAULTS, harnesses: new Map([['stand-in', harness]]) });
  open.push(service);
  return service;
}

/** A Claude Code lead's connection: `pane` is its mod's call, `call` its model's. */
async function lead(hello = { paneKey: 1 }) {
  const client = await connect(at, { folder, ...hello });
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
