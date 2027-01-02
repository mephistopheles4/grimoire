// The pane's key (brigade-service C29), the service's part, through
// its pipe: a Claude Code lead's mod asks for one key on its connection and signs its lead's report and
// its asks for the snapshot with it. The claim numbers are spec 0033's, which Git keeps (docs/spec/README.md).
// The mod's part is tested in brigade/pane-watches.test.ts.

import { after, afterEach, beforeEach, test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { keyOf, keyTagOf, nextRenewSecret, renewMessage, renewSecretOf } from '../pane-key.ts';
import { fakeGithub, pull } from './fake-github.mts';
import { DEFAULTS } from './names.ts';
import { ownConfig } from './ports.ts';
import { startService } from './service.ts';
import { checkoutFiles, connect, GIT_BY_FILES, request, standIn } from './stand-in.mts';
import { comes, until } from './wait.mts';
import { PANE_KEY_REFUSALS, REFUSALS, SEAT_REFUSALS } from './words.ts';
import type { Place } from './names.ts';
import type { Events } from './members.ts';
import type { Service, ServiceOptions } from './service.ts';
import type { Hello } from './stand-in.mts';

const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbk-')));
// The mod proves it is one by naming Claude Code's config folder, as it does for the browser panel:
// the one the service sees when called, which another suite in the same run may have set.
const config = () => ownConfig();
const folder = checkoutFiles(join(work, 'repo'));
/** What the mod sends on its lead's connection. A test sends wrong values on purpose, so only the names are held. */
type PaneInput = {
  renew?: { nonce?: unknown; mac?: unknown } | string; report?: { state?: unknown; mac?: unknown }; look?: { asked?: unknown; mac?: unknown };
} & { [Name in 'key' | 'waiting' | 'show' | 'press' | 'send' | 'terminal' | 'open']?: unknown };
type Lead = Awaited<ReturnType<typeof lead>>;
const open: Service[] = [];
let at: Place, harness: ReturnType<typeof standIn>, count = 0;

beforeEach(() => {
  const data = join(work, `data-${count++}`);
  at = { folder: data, address: process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-brigade-panekey-${process.pid}-${count}` : join(data, 's') };
  harness = standIn();
  rmSync(join(folder, '.claude'), { recursive: true, force: true });
});

// A service holds its pages, some 3 MB, until it is closed, and the hook `after` runs once every file of this process is done.
afterEach(() => Promise.all(open.splice(0).map(service => service.close())));

after(() => {
  rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

async function serve(options: Partial<ServiceOptions> = {}) {
  const service = await startService({ place: at, version: '0.0.1', settings: DEFAULTS, worktrees: GIT_BY_FILES, runs: fakeGithub({}).runs, harnesses: new Map([['stand-in', harness]]), ...options });
  open.push(service!);
  return service;
}

/** A Claude Code lead's connection: `pane` is its mod's call, `call` its model's. */
async function lead(hello: Hello = { paneKey: 1 }, options: Parameters<typeof connect>[2] = {}) {
  const client = await connect(at, { folder, ...hello }, options);
  await client.ask('initialize', {});
  const pane = async (given: PaneInput, named: ReturnType<typeof config> | null = config()) => {
    const text = await client.call('status', { engine: { ...(named === null ? {} : { config: named }), pane: given } });
    return text.startsWith('Refused: ') ? text : JSON.parse(text);
  };
  return { ...client, pane };
}

const recordOf = (name: string) => readdirSync(join(at.folder, 'records')).map(file => JSON.parse(readFileSync(join(at.folder, 'records', file), 'utf8'))).find(record => record.name === name);
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const refused = (words: string) => `Refused: ${words}.`;
const signed = (key: string, word: string, text: string) => createHmac('sha256', Buffer.from(key, 'hex')).update(`${word}\n${sha(text)}`).digest('hex');
/** The state a mod reports of its lead, as text. */
const stateOf = (session = '0a1b2c3d-0000-4000-8000-000000000001') => JSON.stringify({ session, name: 'lead', roster: null, ticks: { ticking: [], done: [] }, level: { level: 1, setAt: 0 }, log: null, marks: { kind: 'marks', v: 1, marks: [] } });
const INPUT = JSON.stringify({ rawInput: { command: 'npm test' } });

/** Makes `name` ask; `given` collects the answers it got, true for an allow. */
function asks(name: string, fields: Partial<Parameters<Events['asks']>[0]> = {}) {
  const given: boolean[] = [];
  harness.members.get(name)!.events.asks({ kind: 'execute', title: 'Run npm test', input: INPUT, options: ['Allow once', 'Deny'], answer: (allow: boolean) => (given.push(allow), true), ...fields });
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

// Holds brigade-service C29.
test('GRIM-725: a chat on an older copy still lists what waits, and each press there says where to answer', async () => {
  await serve();
  const old = await lead({ paneKey: 1, version: '0.0.0' });
  const now = await lead({ paneKey: 1, version: '0.0.1' });
  for (const [chat, name] of [[old, 'theirs'], [old, 'ended'], [now, 'mine']] as const) await chat.call('start', request({ folder, name }));
  await old.pane({ key: true });
  // Of both leads: one request passed to the owner, and one held.
  const passed = asks('theirs');
  await old.call('answer', { request: passed.id, decision: 'owner', note: 'Yours.' });
  await now.call('answer', { request: asks('mine').id, decision: 'owner' });
  const held = asks('theirs');
  asks('mine');
  await old.call('stop', { member: 'ended' });
  const rejoin = /[0-9a-f]{32}/.exec(await (await lead({})).call('rejoin', { member: 'ended' }))?.[0];
  const { items, sendNonce, terminalNonce } = await old.pane({ waiting: true });
  const theirs = { member: recordOf('theirs').id, name: 'theirs', kind: 'execute', title: 'Run npm test', lines: 1, length: INPUT.length, isCut: false, isKept: true };
  assert.deepEqual(items, [
    { id: held.id, is: 'request', ...theirs, view: held.id },
    { id: passed.id, is: 'entry', ...theirs, note: 'Yours.', why: 'passed', view: passed.id },
    { id: rejoin, is: 'rejoin', member: recordOf('ended').id, name: 'ended', kind: '', title: '', lines: 0, length: 0, isCut: false, isKept: true, app: items[2]?.app, conversation: false, inWorktree: false, view: rejoin },
  ]);
  assert.equal(typeof items[2].app, 'string');
  const mac = '0'.repeat(64);
  // The 0.331.0 pane sends no message and no terminal press without these, and drops the refusal of a rejoin's Show input.
  const member = theirs.member;
  for (const nonce of [sendNonce, terminalNonce]) assert.match(nonce, /^[0-9a-f]{1,64}$/);
  const { nonce, ...shown } = await old.pane({ show: { id: rejoin, nonce: rejoin, mac } });
  assert.match(nonce, /^[0-9a-f]{1,64}$/);
  assert.deepEqual(shown, { input: '', isCut: false, isKept: true });
  for (const act of [
    ...[held.id, passed.id].map(id => ({ show: { id, nonce: id, mac } })),
    ...items.map(({ id }) => ({ press: { id, decision: 'allow', nonce, mac } })),
    { send: { member, text: 'hi', nonce: sendNonce, mac } },
    { terminal: { member, act: 'terminal', nonce: terminalNonce, mac } },
  ] satisfies PaneInput[]) assert.equal(await old.pane(act), refused(PANE_KEY_REFUSALS.older), Object.keys(act)[0]);
  assert.deepEqual([held.given, harness.members.get('theirs')!.sent], [[], []]);
  assert.equal((await old.pane({ waiting: true })).items.length, 3);
  assert.deepEqual((await now.pane({ waiting: true })).items, []);
});

// Holds brigade-service C29.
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
  const member = await connect(at, { folder, member: harness.members.get('worker')!.id });
  assert.equal(await member.call('status', { engine: { config: config(), pane: { key: true } } }), refused(SEAT_REFUSALS.client));
});

// Holds brigade-service C81.
test("GRIM-443: the snapshot the pane's key opens has nothing of what waits, and a report's signature opens none", async () => {
  await serve();
  const one = await lead();
  const { key } = await one.pane({ key: true });
  await one.call('start', request({ folder, name: 'worker' }));
  const first = asks('worker', { input: 'the passed input' });
  await one.call('answer', { request: first.id, decision: 'owner' });
  asks('worker', { input: 'the held input' });
  const state = stateOf();
  assert.deepEqual(await one.pane({ report: { state, mac: signed(key, 'report', state) } }), {});
  const asked = JSON.stringify({ page: 'pane' });
  const view = await one.pane({ look: { asked, mac: signed(key, 'look', asked) } });
  assert.deepEqual([view.requests, view.ownerList, view.header.omitted], [[], [], []]);
  assert.ok(!/the (held|passed) input/.test(JSON.stringify(view)));
  // The watch's reading is for the mod alone (GRIM-691): the lead's own view has none.
  assert.deepEqual(view.watch, { at: 0, repos: [] });
  assert.ok(!/"watch"/.test(await one.call('view', {})));
  assert.equal(await one.call('view', { section: 'watch' }), refused(REFUSALS.view));
  assert.equal(await one.pane({ look: { asked: state, mac: signed(key, 'report', state) } }), refused(PANE_KEY_REFUSALS.look));
});

/** A service that reads these pull requests of `owner/repo`. */
async function serveWith(t: TestContext, pulls: ReturnType<typeof pull>[]) {
  // The service looks for a program `gh` before it runs one. `runs` answers in its place, so this one is never run.
  const [bin, path] = [join(work, 'bin'), process.env.PATH];
  mkdirSync(bin, { recursive: true });
  copyFileSync(process.execPath, join(bin, process.platform === 'win32' ? 'gh.exe' : 'gh'));
  process.env.PATH = `${bin}${delimiter}${path}`;
  t.after(() => void (process.env.PATH = path));
  await serve({ runs: fakeGithub({ 'owner/repo': pulls }).runs });
}

test("GRIM-691: the mod's snapshot has what the service read of its lead's pull requests", async t => {
  await serveWith(t, [7, 8].map(n => pull('owner/repo', n, { mergeStateStatus: 'CLEAN' })));
  const one = await lead();
  const { key } = await one.pane({ key: true });
  const state = JSON.stringify({ ...JSON.parse(stateOf()), roster: { cards: [{ title: 'worker', work: 'x', settings: 'x', status: 'working', pr: '7', repo: 'owner/repo' }], todos: [] } });
  assert.deepEqual(await one.pane({ report: { state, mac: signed(key, 'report', state) } }), {});
  const asked = JSON.stringify({ page: 'pane' });
  const look = () => one.pane({ look: { asked, mac: signed(key, 'look', asked) } });
  await until(async () => (await look()).watch.at > 0, 'a pass was read');
  const { watch: { repos } } = await look();
  assert.deepEqual(repos.map(({ repo, prs, unread }: { repo: string; prs: { number: number; stands: string[] }[]; unread: number[] }) => [repo, prs.map(({ number, stands }) => [number, stands]), unread]), [['owner/repo', [[7, ['is ready to merge']]], []]]);
});

/** Claude Code 2.1.358 saves a tool answer of more characters than this to a file. Past 100,000, a mod's call gets words about that file in its place. */
const CLAUDE_CODE_SAVES = 50_000;

// Holds brigade-service C81.
test("GRIM-756: a mod's snapshot is one that Claude Code hands on whole and saves to no file, however long its lead's log, and one that did not change is not sent again", async t => {
  await serveWith(t, Array.from({ length: 21 }, (_, n) => pull('owner/repo', 100 + n, { mergeStateStatus: 'CLEAN' })));
  const one = await lead();
  const { key } = await one.pane({ key: true });
  const long = (n: number, length: number) => `${n} ${'the crane books the berth and waits for the tide '.repeat(20)}`.slice(0, length);
  const cards = Array.from({ length: 18 }, (_, n) => ({ title: `worker-${n}`, work: long(n, 110), settings: long(n, 60), status: n < 7 ? 'working' : 'done', repo: 'owner/repo', prs: [0, 1, 2].map(k => ({ pr: String(100 + n * 3 + k), prState: n < 7 ? 'open' : 'merged' })) }));
  const entries = Array.from({ length: 280 }, (_, n) => ({ id: String(n + 1), at: 1000 + n, level: 2, source: 'lead', waiting: false, work: 'GRIM-1', question: long(n, 200), options: ['a', 'b'], pick: 'a', why: long(n, 400), undo: 'Pick b.', revisit: '', answers: '', flag: 'look here' }));
  const report = async (more: object) => {
    const state = JSON.stringify({ ...JSON.parse(stateOf()), roster: { cards, todos: [] }, log: { kind: 'decisions', v: 1, next: entries.length + 1, project: null, entries }, ...more });
    assert.deepEqual(await one.pane({ report: { state, mac: signed(key, 'report', state) } }), {});
  };
  const look = (args: object) => {
    const asked = JSON.stringify({ page: 'pane', ...args });
    return one.call('status', { engine: { config: config(), pane: { look: { asked, mac: signed(key, 'look', asked) } } } });
  };
  await report({});
  await until(async () => JSON.parse(await look({})).watch.at > 0, 'a pass was read');
  const text = await look({});
  assert.ok(text.length <= CLAUDE_CODE_SAVES, `${text.length} characters`);
  const { cards: drawn, pullRequests, watch, header: { epoch, version } } = JSON.parse(text);
  assert.deepEqual([drawn.length, Object.values<unknown[]>(pullRequests).flat().length, watch.repos[0].prs.length], [18, 54, 21]);
  // The mod reads no decision, so a change of the log is none for it. Its next ask ends the one that is held.
  await report({ log: null });
  const held = look({ epoch, version });
  void look({ epoch, version }).catch(() => undefined);
  assert.equal(await held, '{"unchanged":true}');
});

test("brigade-panel C99: a report of another session gives the mod's snapshot another number, also when both draw the same", async () => {
  await serve();
  const one = await lead();
  const { key } = await one.pane({ key: true });
  const report = (session: string) => {
    const state = stateOf(session);
    return one.pane({ report: { state, mac: signed(key, 'report', state) } });
  };
  const numberNow = async () => {
    const asked = JSON.stringify({ page: 'pane' });
    return (await one.pane({ look: { asked, mac: signed(key, 'look', asked) } })).header.version;
  };
  const [before, after] = ['0a1b2c3d-0000-4000-8000-000000000001', '0a1b2c3d-0000-4000-8000-000000000002'];
  assert.deepEqual(await report(before), {});
  const first = await numberNow();
  assert.equal(await numberNow(), first, 'nothing changed');
  assert.deepEqual(await report(after), {});
  assert.notEqual(await numberNow(), first);
});

// Holds brigade-service C29.
test("GRIM-678: a press, a Show input, a send, an open or a terminal act that a mod from before this one signs is refused, and the list holds no request", async () => {
  await serve();
  const one = await lead();
  const { key } = await one.pane({ key: true });
  await one.call('start', request({ folder, name: 'worker' }));
  const { id, given } = asks('worker');
  assert.deepEqual((await one.pane({ waiting: true })).items, []);
  const nonce = 'a'.repeat(32);
  const member = recordOf('worker').id;
  const sign = (message: string) => createHmac('sha256', Buffer.from(key, 'hex')).update(message).digest('hex');
  const asked = JSON.stringify({ card: 'one' });
  for (const act of [
    { show: { id, nonce, mac: sign(`view\n${nonce}\n${id}`) } },
    { press: { id, decision: 'allow', nonce, mac: sign(`${nonce}\n${sha(INPUT)}\nallow`) } },
    { send: { member, text: 'hi', nonce, mac: sign(`send\n${nonce}\n${member}\n${sha('hi')}`) } },
    { terminal: { member, act: 'terminal', nonce, mac: sign(`terminal\n${nonce}\nterminal\n${member}`) } },
    { open: { asked, mac: signed(key, 'open', asked) } },
  ] satisfies PaneInput[]) assert.equal(await one.pane(act), refused(PANE_KEY_REFUSALS.input), Object.keys(act)[0]);
  assert.deepEqual([given, recordOf('worker').state, harness.members.get('worker')!.sent], [[], 'waiting', []]);
});

test('claim 17: a report or an ask for the snapshot counts only under the key of its own connection, and only over its own text', async () => {
  await serve();
  const one = await lead();
  const { key } = await one.pane({ key: true });
  const two = await lead();
  const otherKey = (await two.pane({ key: true })).key;
  const keyless = await lead();
  const state = stateOf();
  const asked = JSON.stringify({ page: 'pane' });
  const report = (who: Lead, mac: string) => who.pane({ report: { state, mac } });
  const look = (who: Lead, mac: string) => who.pane({ look: { asked, mac } });
  assert.equal(await report(keyless, signed(key, 'report', state)), refused(PANE_KEY_REFUSALS.noKey));
  assert.equal(await look(keyless, signed(key, 'look', asked)), refused(PANE_KEY_REFUSALS.noKey));
  for (const [why, by, text] of [['a wrong key', '00'.repeat(32)], ["another connection's key", otherKey], ['another text', key, 'another text']] satisfies [string, string, string?][]) {
    assert.equal(await report(one, signed(by, 'report', text ?? state)), refused(PANE_KEY_REFUSALS.report), why);
    assert.equal(await look(one, signed(by, 'look', text ?? asked)), refused(PANE_KEY_REFUSALS.look), why);
  }
  assert.equal(await report(one, 'xyz'), refused(PANE_KEY_REFUSALS.input), 'a signature of the wrong shape');
  // No proof of the mod, as a lead's model could send it.
  assert.equal(await one.pane({ report: { state, mac: signed(key, 'report', state) } }, null), refused(REFUSALS.config));
  assert.equal('reported' in (await one.pane({ waiting: true })), false, 'none of those was kept');
  assert.deepEqual(await report(one, signed(key, 'report', state)), {});
  assert.equal((await one.pane({ waiting: true })).reported, sha(state));
});

// Holds brigade-service C30.
test("S5.2: after the service started again, a lead's own connection gets no key by a plain ask", async () => {
  await serve();
  // The shim's reconnect: the mod asked the service before, and asks this one for nothing.
  const again = await lead({ paneKey: 1, again: true });
  assert.equal(await again.pane({ key: true }), refused(PANE_KEY_REFUSALS.given));
  assert.equal((await again.pane({ waiting: true })).hasKey, false);
});

// --- brigade-service C30: the pane's key survives a restart of the service ---

const RENEWS = { paneKey: 1, renews: 1 } satisfies Hello;
const AGAIN = { ...RENEWS, again: true, canRenew: true } satisfies Hello;
const secretOf = (key: string) => renewSecretOf(keyOf(key)!);
const renewMac = (secret: string, nonce: string) => createHmac('sha256', Buffer.from(secret, 'hex')).update(renewMessage(nonce)).digest('hex');
/** A shim's check (brigade-service C30), under `secret`, once per connection. */
const shimCheck = (secret: string) => {
  let isAnswered = false;
  return ({ nonce, mac: sent }: { nonce?: unknown; mac?: unknown }) => {
    const ok = !isAnswered && typeof nonce === 'string' && sent === renewMac(secret, nonce);
    isAnswered = true;
    return ok;
  };
};
const controls = (client: Lead, kind: string) => client.lines.filter(line => line.brigade === kind);
/** The renewal the mod sends: the list's nonce, signed under the renewal secret it holds, in hex. */
async function renew(client: Lead, secret: string, nonce?: string) {
  const given = nonce ?? (await client.pane({ waiting: true })).renewNonce;
  return client.pane({ key: true, renew: { nonce: given, mac: renewMac(secret, given) } });
}

test('the secret, the next secret, the proof and the key tag match fixed values, so a shim and a mod of different builds agree', () => {
  // Worked out apart from pane-key.ts, with node:crypto alone.
  const key = keyOf('ab'.repeat(32))!;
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

  await first!.close();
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
  assert.equal((await again.pane({ waiting: true })).keyTag, keyTagOf(keyOf(renewed.key)!), 'the list carries the tag of the connection\'s key');
  // The lead's report counts under the new key, and no longer under the old one.
  const state = stateOf();
  assert.equal(await again.pane({ report: { state, mac: signed(key, 'report', state) } }), refused(PANE_KEY_REFUSALS.report));
  assert.deepEqual(await again.pane({ report: { state, mac: signed(renewed.key, 'report', state) } }), {});
  assert.equal('renewNonce' in (await again.pane({ waiting: true })), false, 'a connection with a key lists no nonce');

  // A second restart renews under the next secret, which the shim and the mod each work out; the old one proves nothing.
  const next = nextRenewSecret(secretOf(key), listed.renewNonce);
  await second!.close();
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
  let answer: unknown;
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
  await first!.close();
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
  await first!.close();
  await serve();
  const again = await lead({ ...AGAIN, canRenew: { secret: secretOf(key) } }, { check: shimCheck(secretOf(key)) });
  const odd = await lead(AGAIN, { check: shimCheck(secretOf(key)) });
  await odd.pane({ key: true, renew: { nonce: { x: secretOf(key) }, mac: [secretOf(key)] } });
  await odd.pane({ key: true, renew: 'x' });
  const good = await lead(AGAIN, { check: shimCheck(secretOf(key)) });
  const goodNonce = (await good.pane({ waiting: true })).renewNonce;
  const renewed = await renew(good, secretOf(key), goodNonce);
  await again.pane({ waiting: true });
  const all: string[] = [];
  const walk = (dir: string) => {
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
