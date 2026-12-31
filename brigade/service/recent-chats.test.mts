// The recent Codex and Antigravity chats of the Brigade page's list (./recent-chats.ts): the read of Codex through a stand-in
// for its program, what is kept and for how long on a mocked clock, and what a page gets from a service. No test runs Codex or
// Antigravity. The page's own side is in tests/brigade-panel.test.mts and the hook's in ./hook-burn.test.mts.

import { after, afterEach, beforeEach, test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { askCodex } from './codex-app-server.ts';
import { DEFAULTS } from './names.ts';
import type { Place } from './names.ts';
import { codexChats, openRecentChats, readCodexChats } from './recent-chats.ts';
import type { ReadCodexChats, RecentApps, RecentChat } from './recent-chats.ts';
import { startService } from './service.ts';
import type { Service } from './service.ts';
import { browser, checkout, connect, ofChat, request, seenByHook, standIn } from './stand-in.mts';
import { shortTmp, until, untilEnded } from './wait.mts';
import { PANEL_REFUSALS } from './words.ts';

const FAKE = join(import.meta.dirname, 'fake-app-server.mts');
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const NOW = Date.parse('2026-12-31T12:00:00Z');
const idOf = (n: number) => `019b7000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const NONE = new Set<string>();

const work = realpathSync.native(mkdtempSync(join(shortTmp(), 'grc-')));
const open: Service[] = [];
let count = 0;
let at: Place;

beforeEach(() => {
  const data = join(work, `data-${count++}`);
  mkdirSync(data);
  at = { folder: data, address: process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-brigade-recent-${process.pid}-${count}` : join(data, 's') };
});
afterEach(() => Promise.all(open.splice(0).map(service => service.close())));
after(() => rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

/** The stand-in's settings for one test, in the environment that it inherits. */
function fake(t: TestContext, settings: { FAKE_CODEX?: string; FAKE_CHATS?: string; FAKE_LOG?: string; FAKE_PID?: string }) {
  const before = Object.keys(settings).map(name => [name, process.env[name]] as const);
  Object.assign(process.env, settings);
  t.after(() => before.forEach(([name, value]) => (value === undefined ? delete process.env[name] : (process.env[name] = value))));
}
const read = (signal = new AbortController().signal) => readCodexChats(work, [process.execPath, FAKE])(signal);
const row = (n: number, more: object = {}) => ({ id: idOf(n), parentThreadId: null, name: 'Fix the slow search', preview: 'a secret of the preview', cwd: '\\\\?\\C:\\code\\storefront', updatedAt: NOW / 1000, status: { type: 'notLoaded' }, source: 'vscode', ...more });

// Holds brigade-panel C228.
test('GRIM-863: a read asks Codex for its list alone, and keeps four fields of each chat', async t => {
  const log = join(work, 'asked.log');
  fake(t, { FAKE_CODEX: 'ok', FAKE_CHATS: JSON.stringify([row(1)]), FAKE_LOG: log });
  assert.deepEqual(await read(), [{ id: idOf(1), app: 'codex', title: 'Fix the slow search', folder: 'C:\\code\\storefront', activeAt: NOW }]);
  const lines = readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(lines.map(({ method }) => method), ['initialize', 'initialized', 'thread/list']);
  assert.deepEqual(lines[2].params, { limit: 50, sortKey: 'updated_at', archived: false });
});

// Holds brigade-panel C223.
test('GRIM-863: a helper agent and an id of a wrong shape are left out, and a chat with no title or time stays', () => {
  const data = [row(1, { parentThreadId: idOf(9) }), row(2, { id: 'not an id' }), null, row(3, { name: null, cwd: 7, updatedAt: 'soon' })];
  assert.deepEqual(codexChats({ data }), [{ id: idOf(3), app: 'codex' }]);
  for (const nonsense of [undefined, null, 'x', {}, { data: {} }]) assert.equal(codexChats(nonsense), undefined);
});

// Holds brigade-panel C228.
test('GRIM-863: a read ends its program and what that started: once answered, on a failure, after 15 s, and when it is called off', async t => {
  const pids = join(work, 'pids');
  const started = () => readFileSync(pids, 'utf8').split(' ').map(Number);
  fake(t, { FAKE_CODEX: 'tree', FAKE_CHATS: '[]', FAKE_PID: pids });
  assert.deepEqual(await read(), []);
  assert.equal(started().length, 2);
  await untilEnded(started(), 'the program and the one it started');
  for (const mode of ['refuse', 'exit', 'old', 'nonsense', 'flood']) {
    process.env.FAKE_CODEX = mode;
    assert.equal(await read(), undefined, mode);
  }
  rmSync(pids);
  process.env.FAKE_CODEX = 'silent';
  // From here the 15 s pass only where the test says so.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calledOff = new AbortController();
  const waits = read(calledOff.signal);
  await until(() => started()[1], 'the program runs');
  calledOff.abort();
  assert.equal(await waits, undefined);
  await untilEnded(started(), 'one that was called off');
  process.env.FAKE_CODEX = 'tree';
  const answeredAfter = (ms: number) => askCodex({ program: [process.execPath, FAKE], folder: work, maxBytes: 1024 }, async request => {
    t.mock.timers.tick(ms);
    return (await request('thread/list', {})).result;
  });
  assert.deepEqual(await answeredAfter(14_999), { data: [], nextCursor: null });
  assert.equal(await answeredAfter(15_000), undefined);
  await untilEnded(started(), 'one that took too long');
});

/** The list on a mocked clock. Each read of Codex waits until the test gives its answer. */
function listOn(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: NOW });
  const reads: ((rows?: RecentChat[]) => Promise<void>)[] = [];
  const is = { hasCodex: true, hasAntigravity: false, looks: 0, failures: 0 };
  const apps: RecentApps = {
    codex: () => {
      is.looks++;
      return is.hasCodex ? () => new Promise(done => reads.push(async rows => (done(rows), await new Promise<void>(settled => setImmediate(settled))))) : undefined;
    },
    hasAntigravity: () => is.hasAntigravity,
  };
  const recent = openRecentChats({ apps, failed: () => is.failures++ });
  // A read that the test left unanswered holds this up for good.
  t.after(() => void recent.close());
  return { recent, reads, is, list: (taken: ReadonlySet<string> = NONE) => recent.list(taken), ids: (taken: ReadonlySet<string> = NONE) => recent.list(taken).chats.map(({ id }) => id) };
}
const ofCodex = (n: number, ago = 0): RecentChat => ({ id: idOf(n), app: 'codex', activeAt: Date.now() - ago });
const lineOf = (n: number, more: object = {}) => ({ conversation: idOf(n), folder: '/code/storefront', line: `Line ${n}`, ...more });

// Holds brigade-panel C225, brigade-panel C226.
test('GRIM-863: Codex is read at most once a minute, one at a time, 5 minutes after a failure, and no answer waits for it', async t => {
  const { reads, is, list, ids } = listOn(t);
  assert.deepEqual(list(), { chats: [], from: { codex: 'looking' } }, 'answered with the read still under way');
  t.mock.timers.tick(MINUTE);
  list();
  assert.equal(reads.length, 1, 'one at a time');
  await reads[0]!([ofCodex(1)]);
  assert.deepEqual(list().from, { codex: 'read' });
  assert.equal(reads.length, 2, 'a minute has gone since the first began');
  assert.deepEqual(ids(), [idOf(1)], 'the rows stand while the next read runs');
  await reads[1]!([ofCodex(2)]);
  t.mock.timers.tick(MINUTE - 1);
  assert.deepEqual(ids(), [idOf(2)], 'one that Codex names no more has left');
  assert.equal(reads.length, 2);
  t.mock.timers.tick(1);
  list();
  await reads[2]!(undefined);
  assert.deepEqual([list(), is.failures], [{ chats: [], from: { codex: 'failed' } }, 1]);
  for (let gone = 0; gone < 4; gone++) (t.mock.timers.tick(MINUTE), list());
  assert.equal(reads.length, 3);
  t.mock.timers.tick(MINUTE);
  assert.deepEqual(list().from, { codex: 'failed' }, 'until a read succeeds');
  assert.equal(reads.length, 4);
  is.hasCodex = false;
  await reads[3]!([ofCodex(1)]);
  t.mock.timers.tick(MINUTE);
  assert.deepEqual(list(), { chats: [], from: {} }, 'one that was taken off the computer');
  assert.equal(is.looks, 5, 'the programs are looked up no more often');
});

// Holds brigade-panel C225.
test('GRIM-863: with no page asking for 2 minutes Codex\'s rows go, and nothing is read', async t => {
  const { reads, list } = listOn(t);
  list();
  await reads[0]!([ofCodex(1)]);
  assert.equal(list().chats.length, 1);
  t.mock.timers.tick(2 * MINUTE);
  assert.equal(reads.length, 1);
  assert.deepEqual(list(), { chats: [], from: { codex: 'looking' } });
  assert.equal(reads.length, 2);
});

// Holds brigade-panel C228.
test('GRIM-863: closing waits for the read under way, and the service ends its program', async t => {
  const pids = join(work, 'pids-of-the-service');
  let signal: AbortSignal | undefined;
  let isSettled = false;
  const { page } = await serve(t, [], async given => {
    signal = given;
    const rows = await readCodexChats(at.folder, [process.execPath, FAKE])(given);
    isSettled = true;
    return rows;
  });
  fake(t, { FAKE_CODEX: 'silent', FAKE_PID: pids });
  await page.snapshot();
  const both = await until(() => {
    const ids = readFileSync(pids, 'utf8').split(' ').map(Number);
    return ids.length === 2 && ids;
  }, 'the read is under way');
  assert.equal(isSettled, false);
  await open.at(-1)!.close();
  assert.deepEqual([signal!.aborted, isSettled], [true, true], 'called off by the service, and waited for');
  await untilEnded(both, 'the program and the one it started');

  const { recent, reads, list } = listOn(t);
  list();
  let isClosed = false;
  const closing = recent.close().then(() => (isClosed = true));
  await new Promise<void>(settled => setImmediate(settled));
  assert.equal(isClosed, false);
  await reads[0]!(undefined);
  await closing;
});

// Holds brigade-panel C222, brigade-panel C223.
test('GRIM-863: the list has the newest 10 of each app, of the last 24 hours, and none that is taken', async t => {
  const { recent, reads, list, ids } = listOn(t);
  list();
  await reads[0]!([ofCodex(1, DAY), ofCodex(2, DAY - 1), ofCodex(3, -3 * MINUTE), ofCodex(4, -MINUTE), { id: idOf(5), app: 'codex' }, ofCodex(6)]);
  assert.deepEqual(ids(), [4, 6, 2, 5].map(idOf), 'the one with no time stands last');
  assert.deepEqual(ids(new Set([idOf(6)])), [4, 2, 5].map(idOf));
  for (let n = 21; n <= 32; n++) (t.mock.timers.tick(1), recent.seen(lineOf(n)));
  assert.deepEqual(ids().filter(id => id >= idOf(21) && id <= idOf(32)), [32, 31, 30, 29, 28, 27, 26, 25, 24, 23].map(idOf));
  assert.deepEqual(list().from, { codex: 'read', antigravity: true }, 'a row says that the app is there');
  t.mock.timers.tick(MINUTE);
  list();
  await reads[1]!(Array.from({ length: 12 }, (_, n) => ofCodex(41 + n, n)));
  assert.deepEqual(list().chats.filter(({ app }) => app === 'codex').map(({ id }) => id), [41, 42, 43, 44, 45, 46, 47, 48, 49, 50].map(idOf));
});

// Holds brigade-panel C224, brigade-service C203.
test('GRIM-863: an Antigravity chat goes by the first line told of it, for 24 hours after the last, and a line of a wrong shape is dropped', t => {
  const { recent, is, list, ids } = listOn(t);
  is.hasCodex = false;
  recent.seen(lineOf(1, { line: undefined }));
  recent.seen(lineOf(1, { line: 'The first that was heard' }));
  t.mock.timers.tick(MINUTE);
  recent.seen(lineOf(1, { line: 'A later one', folder: undefined }));
  const chat = { id: idOf(1), app: 'antigravity', title: 'The first that was heard', folder: '/code/storefront', activeAt: NOW + MINUTE };
  assert.deepEqual(list().chats, [chat]);
  for (const wrong of [{ conversation: 'no id' }, { conversation: 7 }, { folder: 7 }, { folder: 'y'.repeat(5000) }, { line: ['x'] }, { line: 'y'.repeat(301) }]) recent.seen(lineOf(2, wrong));
  assert.deepEqual(list().chats, [chat]);
  t.mock.timers.tick(DAY - 1);
  assert.deepEqual(ids(), [idOf(1)]);
  t.mock.timers.tick(1);
  assert.deepEqual(ids(), []);
  recent.seen(lineOf(1, { line: 'After its day' }));
  assert.equal(list().chats[0]!.title, 'After its day', 'nothing of it was kept');
  for (let n = 100; n < 150; n++) recent.seen(lineOf(n));
  t.mock.timers.tick(1);
  recent.seen(lineOf(100, { line: 'Again' }));
  assert.equal(list().chats[0]!.title, 'Line 100', '50 are kept');
  t.mock.timers.tick(1);
  recent.seen(lineOf(1, { line: 'Once more' }));
  assert.equal(list().chats.find(({ id }) => id === idOf(1))!.title, 'Once more', 'the 51st took the oldest one\'s place');
});

// --- what a page gets ---

/** A service with both apps there, whose Codex is the stand-in, and a page of it in a browser. */
async function serve(t: TestContext, chats: object[], codex: ReadCodexChats = readCodexChats(at.folder, [process.execPath, FAKE])) {
  fake(t, { FAKE_CODEX: 'ok', FAKE_CHATS: JSON.stringify(chats) });
  const { web, signIn } = browser();
  const harness = standIn();
  const recentApps = { codex: () => codex, hasAntigravity: () => true };
  const service = (await startService({ place: at, version: '0.0.1', settings: DEFAULTS, harnesses: new Map([['stand-in', harness]]), web, recentApps }))!;
  open.push(service);
  await service.web.open('');
  const page = await signIn();
  const codexRead = () => until(async () => (await page.snapshot()).recentFrom.codex === 'read', 'Codex was read');
  return { page, harness, codexRead };
}
const now = () => Math.floor(Date.now() / 1000);
const logOf = () => readdirSync(at.folder, { recursive: true, withFileTypes: true }).filter(one => one.isFile() && !one.parentPath.includes('node_modules')).map(one => readFileSync(join(one.parentPath, one.name), 'utf8')).join('\n');

// Holds brigade-panel C222, brigade-panel C227, brigade-panel C224.
test('GRIM-863: a page with no lead chosen gets the chats of both apps with no id, path or preview, no tool does, and none can be made a lead', async t => {
  // Of one minute, as real ids are: they start alike and differ soon after.
  const [one, two] = ['019b7000-1a2b-7000-8000-4c5d6e7f8a9b', '019b7000-9f8e-7000-8000-7d6c5b4a3f2e'];
  const { page, codexRead } = await serve(t, [row(1, { id: one, name: 'Tide tables', updatedAt: now() }), row(2, { id: two, name: 'Tide tables', updatedAt: now() - 60 }), row(3, { name: null, cwd: homedir(), updatedAt: now() - 120 })]);
  await codexRead();
  await seenByHook(at, lineOf(4, { folder: 'c:\\code\\recipes', line: 'Sort the soups' }));
  const { recentChats, recentFrom, otherChats, leads } = await page.snapshot();
  const [first, ...rest] = recentChats;
  assert.deepEqual({ ...first, activeAt: 0 }, { app: 'antigravity', title: 'Sort the soups', folder: 'recipes', activeAt: 0 });
  assert.deepEqual(rest.map(({ app, title, folder, shortId }: RecentChat & { shortId?: string }) => [app, title, folder, shortId]), [['codex', 'Tide tables', 'storefront', '019b7000-1'], ['codex', 'Tide tables', 'storefront', '019b7000-9'], ['codex', undefined, 'home', undefined]]);
  assert.deepEqual([recentFrom, otherChats, leads], [{ codex: 'read', antigravity: true }, [], []]);
  assert.doesNotMatch(JSON.stringify(rest), /secret of the preview|code\\\\|vscode|notLoaded/);
  for (const chat of [one, idOf(4)]) assert.match((await page.call('panel_make_lead', { chat })).refused, new RegExp(PANEL_REFUSALS.chatClosed));

  const app = await connect(at, { folder: work });
  await app.ask('initialize', { capabilities: { extensions: { 'com.google.antigravity/ui': {} } } });
  const inApp = JSON.stringify([await app.ask('tools/call', { name: 'panel_snapshot', arguments: {} }), await app.call('status')]);
  assert.doesNotMatch(inApp, /Tide tables|Sort the soups|recentChats/);
  assert.doesNotMatch(logOf(), /Tide tables|Sort the soups|storefront|recipes/, 'nor does any file');
});

// Holds brigade-panel C223, brigade-panel C224.
test('GRIM-863: a member\'s chat, live or ended, and the oracle\'s are not listed, and one that comes to lead moves to the leads', async t => {
  const folder = checkout(join(work, `repo-${count}`));
  const rows = [1, 2, 3, 4].map(n => row(n, { name: `Chat ${n}`, updatedAt: now() - n }));
  const { page, harness, codexRead } = await serve(t, rows);
  await codexRead();
  await seenByHook(at, lineOf(5));
  await seenByHook(at, lineOf(6));
  const titles = async () => (await page.snapshot()).recentChats.map(({ title }: { title: string }) => title).sort();
  assert.deepEqual(await titles(), ['Chat 1', 'Chat 2', 'Chat 3', 'Chat 4', 'Line 5', 'Line 6']);

  const codex = await connect(at, { folder });
  await codex.ask('initialize', { capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } }, clientInfo: { name: 'codex-mcp-client', version: '0.173.0' } });
  for (const [name, session] of [['worker', idOf(2)], ['helper', idOf(6)]] as const) {
    await codex.call('start', request({ folder, name }), ofChat(idOf(1)));
    harness.members.get(name)!.events.session!(session);
  }
  assert.deepEqual(await titles(), ['Chat 3', 'Chat 4', 'Line 5'], 'neither the lead nor its members');
  await codex.call('stop', { member: 'worker' }, ofChat(idOf(1)));
  assert.deepEqual(await titles(), ['Chat 3', 'Chat 4', 'Line 5']);
  // In a terminal, whose chats are never among the page's leads.
  const terminal = await connect(at, { folder });
  await terminal.ask('initialize', { capabilities: {}, clientInfo: { name: 'codex-mcp-client', version: '0.173.0' } });
  await terminal.call('join_as_lead', { name: 'owl', oracle: 'on' }, ofChat(idOf(3)));
  assert.deepEqual(await titles(), ['Chat 4', 'Line 5']);

  const CONVERSATION = 'antigravity.google/conversation_id';
  const antigravity = await connect(at, { folder });
  await antigravity.ask('initialize', { capabilities: { extensions: { 'com.google.antigravity/ui': {} } } });
  await antigravity.call('open_brigade', {}, { _meta: { [CONVERSATION]: idOf(5), 'antigravity.google/root_conversation_id': idOf(5) } });
  assert.deepEqual(await titles(), ['Chat 4']);
  assert.ok((await page.snapshot()).leads.some(({ lead }: { lead: string }) => lead === idOf(5)));
});

// Holds brigade-service C204.
test('GRIM-863: a chat that the hook tells of in a member\'s worktree changes nothing of that member', async t => {
  const folder = checkout(join(work, `repo-${count}`));
  const { page } = await serve(t, []);
  const lead = await connect(at, { folder });
  await lead.call('start', request({ folder, name: 'worker' }));
  const record = () => readdirSync(join(at.folder, 'records')).map(file => readFileSync(join(at.folder, 'records', file), 'utf8'));
  const before = record();
  await seenByHook(at, lineOf(7, { folder: JSON.parse(before[0]!).worktree }));
  assert.deepEqual(record(), before);
  assert.deepEqual((await page.snapshot()).recentChats.map(({ title }: { title: string }) => title), ['Line 7']);
});

// Holds brigade-panel C226.
test('GRIM-863: a Codex that can\'t be read leaves Antigravity\'s rows, and the log says no more than that', async t => {
  const { page } = await serve(t, []);
  process.env.FAKE_CODEX = 'old';
  await seenByHook(at, lineOf(8));
  const given = await until(async () => {
    const snapshot = await page.snapshot();
    return snapshot.recentFrom.codex === 'failed' && snapshot;
  }, 'the read failed');
  assert.deepEqual(given.recentChats.map(({ title }: { title: string }) => title), ['Line 8']);
  const noted = readFileSync(join(at.folder, 'service.log'), 'utf8').split('\n').filter(line => line.includes('Codex chats')).map(line => JSON.parse(line)).map(({ at: _, ...line }) => line);
  assert.deepEqual(noted, [{ what: 'recent Codex chats', end: 'not read' }]);
});
