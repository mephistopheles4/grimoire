// The lead state (docs/spec/brigade-panel/03-modules.md): the files of each
// lead, through `openLeads`, and who a conversation is and what it may steer, through
// the service's pipe. The claim numbers are spec 0020's, which Git keeps (docs/spec/README.md).

import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FULL, LEVEL_REPLIES, MAX_ENTRIES, ownerEntry, TODO_WAIT_RULE } from '../decisions.ts';
import { conversationOf, openLeads, type Checked, type Leads } from './leads.ts';
import { openMembers, type MembersOptions } from './members.ts';
import { DEFAULTS, type Place } from './names.ts';
import { startService, type Service } from './service.ts';
import { checkout, connect, request, standIn } from './stand-in.mts';
import { until as wait } from './wait.mts';
import { LEAD_REFUSALS } from './words.ts';
import type { Args } from './members.ts';
import type { Card } from '../types/index.d.ts';
import type { DecisionEntry } from '../decisions.ts';

const A = '0a1b2c3d-0000-4000-8000-00000000000a';
const B = '0a1b2c3d-0000-4000-8000-00000000000b';
const DAY = 24 * 60 * 60 * 1000;
const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbl-')));
const folder = checkout(join(work, 'repo'));
/** A connection to the service, as `connect` opens it. */
type Unversioned = Omit<MembersOptions, 'version'>;
type Client = Awaited<ReturnType<typeof connect>>;
const open: (Service|null)[] = [];
let at: Place, harness: ReturnType<typeof standIn>, count = 0;

beforeEach(() => {
  const data = join(work, `data-${count++}`);
  at = { folder: data, address: process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-brigade-leads-${process.pid}-${count}` : join(data, 's') };
  harness = standIn();
  rmSync(join(folder, '.claude'), { recursive: true, force: true });
});

after(async () => {
  await Promise.all(open.map(service => service!.close()));
  rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

// --- the files of one lead ---

/** The store with each answer's two sides open to read: a test that reads the side that is not there fails on it. */
type Opened<R> = R extends Promise<infer P> ? Promise<Opened<P>> : [R] extends [Checked<unknown>] ? { value: NonNullable<Extract<R, { value: unknown }>['value']>; error: string } : R;
type OpenLeads = { [K in keyof Leads]: Leads[K] extends (...given: infer A) => infer R ? (...given: A) => Opened<R> : Leads[K] };
const leadsIn = (data = at.folder) => openLeads({ folder: data, prune: () => {} }) as OpenLeads;
const path = (lead: string, file: string) => join(at.folder, 'leads', lead, `${file}.json`);
const stored = (lead: string, file: string) => JSON.parse(readFileSync(path(lead, file), 'utf8'));
function plant(lead: string, file: string, content: unknown) {
  mkdirSync(join(at.folder, 'leads', lead), { recursive: true });
  writeFileSync(path(lead, file), typeof content === 'string' ? content : JSON.stringify(content));
}
const card = (fields?: Partial<Record<keyof Card, unknown>>) => ({ title: 'build-1', work: 'GRIM-1', settings: 'opus', status: 'working', ...fields });
const todo = (id: string, text = 'Read it') => ({ id, text });
type EntryFields = Partial<Record<keyof DecisionEntry | 'ask' | 'stop' | 'extra', unknown>>;
const entry = (fields?: EntryFields) => ({ source: 'lead', work: 'GRIM-1', question: 'Which?', options: ['a', 'b'], pick: 'a', why: 'It is.', undo: 'Pick b.', ...fields });

test('claim 5: a roster is kept as { cards, todos } alone, and a call that breaks its shape changes nothing', async () => {
  const leads = leadsIn();
  const begun = Date.now();
  assert.deepEqual(leads.roster(A), { value: undefined });
  assert.deepEqual(await leads.setRoster(A, { cards: [card({ status: 'needs-you' })], todos: [todo('t1')] }), { value: { cards: 1, todos: 1 } });
  const kept = stored(A, 'roster');
  assert.deepEqual(Object.keys(kept), ['cards', 'todos']);
  assert.equal(kept.cards[0].status, 'idle');
  const ended = Date.now();
  assert.ok(kept.cards[0].since >= begun && kept.cards[0].since <= ended);
  plant(A, 'roster', { ...kept, cards: [{ ...kept.cards[0], since: 5000 }] });
  await leads.setRoster(A, { cards: [card({ status: 'idle' })], todos: [todo('t1')] });
  assert.equal(stored(A, 'roster').cards[0].since, 5000);
  plant(A, 'roster', kept);

  const many = (n: number) => Array.from({ length: n }, (_, i) => card({ title: `m${i}` }));
  const refused = [
    { cards: [] },
    { cards: [], todos: [], done: [] },
    { cards: [card({ since: 1 })], todos: [] },
    { cards: many(51), todos: [] },
    { cards: [], todos: [], workspace: 7 },
    { cards: [], todos: [], workspace: '\\\\server\\share\\repo' },
    { cards: [], todos: [], workspace: join(work, 'x'.repeat(260)) },
  ];
  for (const input of refused) assert.ok('error' in (await leads.setRoster(A, input)), JSON.stringify(input).slice(0, 80));
  assert.deepEqual(stored(A, 'roster'), kept);
  assert.deepEqual(await leads.setRoster(A, { cards: many(50), todos: [] }), { value: { cards: 50, todos: 0 } });
});

test('claim 5: a lead\'s files are its own', async () => {
  const leads = leadsIn();
  await leads.setRoster(A, { cards: [card()], todos: [todo('t1')] });
  leads.logDecision(A, entry({ question: 'Only A asks this' }));
  leads.mark(A, 'read', [{ id: '1', at: stored(A, 'decisions').entries[0].at }]);
  leads.setAutonomy(A, 2);
  assert.deepEqual([leads.roster(B), leads.decisions(B), leads.marks(B), leads.autonomy(B).level], [{ value: undefined }, { value: undefined }, { value: undefined }, 1]);
  assert.ok(!existsSync(join(at.folder, 'leads', B)));
  assert.equal(stored(A, 'marks').marks[0].log, A);
  for (const name of ['..', A.toUpperCase(), `${A}/../${B}`]) assert.throws(() => leads.roster(name));
});

test('claim 5: the main checkout\'s origin is pinned once, and only from a folder that is a repository itself', async () => {
  const leads = leadsIn();
  const set = (lead: string, workspace: string) => leads.setRoster(lead, { cards: [], todos: [], workspace });
  const inside = join(folder, 'inside');
  const empty = join(folder, 'empty');
  mkdirSync(inside, { recursive: true });
  mkdirSync(join(empty, '.git'), { recursive: true });
  symlinkSync(folder, join(work, 'linked-repo'), 'junction');
  for (const workspace of [inside, empty, join(work, 'linked-repo'), join(work, 'missing')]) {
    assert.deepEqual(await set(A, workspace), { value: { cards: 0, todos: 0 } });
    assert.equal(leads.meta(A)!.pinnedRepo, undefined, workspace);
    assert.equal(leads.meta(A)!.workspace, workspace);
  }
  const elsewhere = checkout(join(work, 'elsewhere'), 'https://example.com/owner/repo.git');
  await set(A, elsewhere);
  assert.equal(leads.meta(A)!.pinnedRepo, undefined);

  // A git setting of the session that started the service does not choose the repository.
  const other = checkout(join(work, 'other'), 'git@github.com:Other/other.repo.git');
  process.env.GIT_DIR = join(other, '.git');
  try {
    await set(A, folder);
  } finally {
    delete process.env.GIT_DIR;
  }
  assert.equal(leads.meta(A)!.pinnedRepo, 'owner/repo');
  const { createdAt } = leads.meta(A)!;
  await set(A, other);
  assert.deepEqual([leads.meta(A)!.pinnedRepo, leads.meta(A)!.workspace, leads.meta(A)!.createdAt], ['owner/repo', other, createdAt]);
  // Of two calls at once, the one that named the folder last is heard.
  await Promise.all([set(B, folder), set(B, other)]);
  assert.deepEqual([leads.meta(B)!.pinnedRepo, leads.meta(B)!.workspace], ['Other/other.repo', other]);

  const good = stored(B, 'meta');
  for (const bad of [{ ...good, pinnedRepo: 'a/b/c' }, { ...good, workspace: '\\\\server\\share' }, { ...good, x: 1 }]) {
    plant(B, 'meta', bad);
    assert.equal(leads.meta(B), undefined);
    await set(B, folder);
    assert.deepEqual(stored(B, 'meta'), bad);
  }
});

test('claim 8: a tick can be undone for 30 seconds, then the to-do is done, and one that left the roster goes', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const leads = leadsIn();
  await leads.setRoster(A, { cards: [], todos: [todo('t1'), todo('t2'), todo('t3')] });
  assert.equal(leads.toggleTodo(A, 't1').value.ticking.length, 1);
  assert.deepEqual(leads.toggleTodo(A, 't1').value, { kind: 'ticks', v: 1, ticking: [], done: [] });
  leads.toggleTodo(A, 't1');
  t.mock.timers.tick(29999);
  assert.deepEqual(leads.ticks(A).value.done, []);
  t.mock.timers.tick(1);
  assert.deepEqual(leads.ticks(A).value, { kind: 'ticks', v: 1, ticking: [], done: ['t1'] });
  assert.deepEqual(stored(A, 'ticks').done, ['t1']);
  for (const id of ['t1', 'nope']) assert.deepEqual(leads.toggleTodo(A, id), { error: LEAD_REFUSALS.todo });

  leads.toggleTodo(A, 't2');
  leads.toggleTodo(A, 't3');
  await leads.setRoster(A, { cards: [], todos: [todo('t3')] });
  assert.deepEqual([stored(A, 'ticks').ticking.map((pair: { name: string }) => pair.name), stored(A, 'ticks').done], [['t3'], []]);
});

test('claim 8: a roster that cannot be read drops no tick', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const leads = leadsIn();
  await leads.setRoster(A, { cards: [], todos: [todo('t1')] });
  leads.toggleTodo(A, 't1');
  const before = stored(A, 'ticks');
  plant(A, 'roster', '{');
  t.mock.timers.tick(60000);
  assert.deepEqual(leads.ticks(A).value, before);
  assert.deepEqual(leads.toggleTodo(A, 't1'), { error: LEAD_REFUSALS.roster });
  assert.deepEqual(stored(A, 'ticks'), before);
});

test('claim 5: a file that fails its check is told in fixed words and never written over', async () => {
  const leads = leadsIn();
  type FileName = 'roster' | 'ticks' | 'decisions' | 'marks';
  const calls = {
    roster: () => leads.setRoster(A, { cards: [], todos: [] }),
    ticks: () => leads.toggleTodo(A, 't1'),
    decisions: () => leads.logDecision(A, entry()),
    marks: () => leads.mark(A, 'read', [{ id: '1', at: 1 }]),
  };
  const good = {
    roster: { cards: [], todos: [todo('t1')] },
    ticks: { kind: 'ticks', v: 1, ticking: [], done: [] },
    decisions: { kind: 'decisions', v: 1, next: 1, project: null, entries: [] },
    marks: { kind: 'marks', v: 1, marks: [] },
  };
  const names = (n: number) => Array.from({ length: n }, (_, i) => `t${i}`);
  const more = {
    roster: [{ cards: [] }, { ...good.roster, done: [] }],
    ticks: [{ ...good.ticks, done: names(51) }, { ...good.ticks, ticking: names(51).map(name => ({ name, value: '1' })) }, { ...good.ticks, ticking: [{ name: 't1' }] }, { ...good.ticks, x: 1 }],
    decisions: [{ ...good.decisions, v: 2 }],
    marks: [{ ...good.marks, v: 2 }],
  };
  for (const [file, call] of Object.entries(calls)) {
    for (const [other, content] of Object.entries(good)) plant(A, other, content);
    const padded = `${JSON.stringify(good[file as FileName])}${' '.repeat(256 * 1024)}`;
    for (const content of ['', '[]', padded, ...more[file as FileName].map((one: any) => JSON.stringify(one))]) {
      plant(A, file, content);
      assert.deepEqual(leads[file as FileName](A), { error: LEAD_REFUSALS[file as FileName] }, `${file}: ${content.slice(0, 60)}`);
      assert.deepEqual(await call(), { error: LEAD_REFUSALS[file as FileName] }, `${file}: ${content.slice(0, 60)}`);
      assert.equal(readFileSync(path(A, file), 'utf8'), content);
    }
    rmSync(path(A, file));
    mkdirSync(path(A, file));
    assert.deepEqual(await call(), { error: LEAD_REFUSALS[file as FileName] });
    rmSync(path(A, file), { recursive: true });
  }
});

test('claim 5: a decision is mapped, checked at the level in force, stamped and kept', () => {
  const leads = leadsIn();
  const said = leads.logDecision(A, entry({ id: '9', extra: 'x' })).value;
  assert.match(said, /^Logged decision 1 at .+, at Manual\. .+/);
  const [kept] = leads.decisions(A).value.entries;
  assert.deepEqual([kept.id, kept.level, kept.pick], ['1', 1, 'a']);
  assert.match(leads.logDecision(A, entry({ why: 'x'.repeat(1001) })).error, /^why is over 1000 characters\. The decision log is unchanged/);

  leads.setAutonomy(A, 3, 'GRIM-1');
  const wait = { waiting: true, pick: '', ask: 'question' };
  assert.match(leads.logDecision(A, entry(wait)).error, /^wait: the entry's ask, stop or question does not pass the gate on waits\. The decision log is unchanged\.\nNEXT: At Turbo a wait needs one stop/);
  assert.match(leads.logDecision(A, entry({ ...wait, stop: 'blocked' })).value, /^Logged decision 3 .+ at Turbo/);
  assert.equal(leads.decisions(A).value.entries.length, 3);
});

test('claim 5: at level 3 a new to-do needs an open waiting entry', async () => {
  const leads = leadsIn();
  const set = (...todos: ReturnType<typeof todo>[]) => leads.setRoster(A, { cards: [], todos });
  await set(todo('old'));
  leads.setAutonomy(A, 3);
  assert.deepEqual(await set(todo('old'), todo('new')), { error: TODO_WAIT_RULE });
  assert.deepEqual(await set(todo('old', 'Changed')), { error: TODO_WAIT_RULE });
  leads.logDecision(A, entry({ waiting: true, pick: '', ask: 'question', stop: 'blocked' }));
  assert.deepEqual(await set(todo('old'), todo('w2')), { value: { cards: 0, todos: 2 } });
  leads.setAutonomy(A, 2);
  assert.deepEqual(await set(todo('new')), { value: { cards: 0, todos: 1 } });
});

const stamped = (i: number, over: EntryFields = {}) => ({ ...entry(), id: `${i + 1}`, at: i + 1, level: 1, waiting: false, revisit: '', answers: '', ...over });
const plantFull = (lead: string, over?: (i: number) => Parameters<typeof stamped>[1]) => plant(lead, 'decisions', { kind: 'decisions', v: 1, next: MAX_ENTRIES + 1, project: null, entries: Array.from({ length: MAX_ENTRIES }, (_, i) => stamped(i, over?.(i))) });

// Holds brigade-panel C9.
test('claim 5: a full log drops what the owner has read, moves the rest to the archive, and refuses only when nothing can go', () => {
  const leads = leadsIn();
  plantFull(A);
  leads.setAutonomy(A, 3, 'GRIM-1');
  // Nothing read: the oldest moves to the first part, and the level holds.
  assert.match(leads.logDecision(A, entry()).value, /^Logged decision 502 /);
  assert.deepEqual(stored(A, 'archive-1').entries.map((one: any) => one.id), ['1', '2']);
  assert.equal(stored(A, 'archive-1').kind, 'archive');
  assert.equal(leads.autonomy(A).level, 3);
  // A read entry drops and is never archived.
  leads.mark(A, 'read', [{ id: '7', at: 7 }]);
  assert.match(leads.logDecision(A, entry()).value, /^Logged decision 503 /);
  assert.ok(!leads.decisions(A).value.entries.some(one => one.id === '7'));
  assert.ok(!stored(A, 'archive-1').entries.some((one: any) => one.id === '7'));
  // A log of open waits refuses.
  plantFull(B, () => ({ waiting: true, pick: '' }));
  assert.deepEqual(leads.logDecision(B, entry()), { error: FULL });
});

test('archived entries are reviewed and marked as the log\'s own, and one read is pruned from its part', () => {
  const leads = leadsIn();
  plantFull(A);
  leads.logDecision(A, entry());
  assert.equal(leads.review(A).value.logs.reduce((n: number, one: { log: { entries: unknown[] } }) => n + one.log.entries.length, 0), MAX_ENTRIES + 1);
  assert.equal(leads.toReview(A).value.total, MAX_ENTRIES + 1);
  // Marks for archived entries are for known entries; read ones leave their part, flagged ones stay.
  assert.deepEqual(leads.mark(A, 'flagged', [{ id: '1', at: 1 }]), { value: true });
  plant(A, 'archive-1', { ...stored(A, 'archive-1'), entries: [stamped(0), stamped(1)] });
  assert.deepEqual(leads.mark(A, 'read', [{ id: '2', at: 2 }]), { value: true });
  assert.deepEqual(stored(A, 'archive-1').entries.map((one: any) => one.id), ['1']);
  // Mark all as read takes archived entries too.
  assert.deepEqual(leads.markAllRead(A, leads.toReview(A).value.hash), { value: true });
  assert.equal(leads.toReview(A).value.total, 0);
});

test('a damaged part is never written, and the next number takes the moved entries', () => {
  const leads = leadsIn();
  plantFull(A);
  plant(A, 'archive-1', '{');
  assert.match(leads.logDecision(A, entry()).value, /^Logged decision 501 /);
  assert.equal(readFileSync(path(A, 'archive-1'), 'utf8'), '{');
  assert.deepEqual(stored(A, 'archive-2').entries.map((one: any) => one.id), ['1']);
});

test('claim 8: marks are made for entries that are there, and Mark all as read only for the set that was shown', () => {
  const leads = leadsIn();
  for (let i = 0; i < 3; i++) leads.logDecision(A, entry({ question: `Question ${i}` }));
  const entries = leads.decisions(A).value.entries.map(({ id, at }) => ({ id, at }));
  assert.deepEqual(leads.mark(A, 'read', [entries[0], { id: '2', at: 5 }]), { error: LEAD_REFUSALS.entry });
  assert.deepEqual(leads.mark(A, 'read', []), { error: LEAD_REFUSALS.entry });
  assert.deepEqual(leads.marks(A), { value: undefined });
  assert.deepEqual(leads.mark(A, 'flagged', entries.slice(0, 2)), { value: true });
  assert.deepEqual(leads.marks(A).value.marks.map(({ id, state, log }) => [id, state, log]), [['1', 'flagged', A], ['2', 'flagged', A]]);

  leads.logDecision(A, entry({ question: 'The lead flags it', flag: 'Not sure' }));
  const { hash, n } = leads.toReview(A).value;
  assert.equal(n, 1);
  leads.logDecision(A, entry({ question: 'Came after' }));
  const before = leads.marks(A);
  assert.deepEqual(leads.markAllRead(A, hash), { error: LEAD_REFUSALS.changed });
  assert.deepEqual(leads.marks(A), before);
  assert.deepEqual(leads.markAllRead(A, leads.toReview(A).value.hash), { value: true });
  assert.equal(leads.toReview(A).value.n, 0);
  assert.deepEqual(leads.marks(A).value.marks.filter(mark => mark.state === 'read').map(mark => mark.id), ['3', '5']);
  assert.deepEqual(leads.markAllRead(A, ''), { error: LEAD_REFUSALS.changed });
});

test('claim 7: the level is kept with its goal and logged, and a file that fails its check reads as 1', () => {
  const leads = leadsIn();
  assert.equal(leads.autonomy(A).level, 1);
  const set = leads.setAutonomy(A, 3, '  ship\nGRIM-1 ').value;
  assert.deepEqual([set.level, set.previousLevel, set.goal], [3, 1, 'ship GRIM-1']);
  assert.deepEqual(stored(A, 'autonomy'), { kind: 'autonomy', v: 1, level: 3, setAt: set.setAt, goal: 'ship GRIM-1', source: 'owner', entry: { id: '1', at: leads.decisions(A).value.entries[0]!.at } });
  assert.deepEqual(leads.setAutonomy(A, 3, 'x'.repeat(301)), { error: LEVEL_REPLIES.goalLong });
  assert.equal(leads.setAutonomy(A, 3, 'x'.repeat(300)).value.goal!.length, 300);
  assert.equal(leads.setAutonomy(A, 3).value.goal, undefined);
  assert.deepEqual(leads.setAutonomy(A, 4), { error: LEAD_REFUSALS.level });
  const guest = '"Maya" on "Pixel 8"';
  const byGuest = leads.setAutonomy(A, 3, 'GRIM-1', guest).value;
  assert.equal(byGuest.guest, guest);
  assert.equal(stored(A, 'autonomy').guest, guest);
  assert.match(leads.decisions(A).value.entries.at(-1)!.why, /by a guest: "Maya" on "Pixel 8"$/);
  const low = leads.setAutonomy(A, 1, 'a goal').value;
  assert.equal('guest' in stored(A, 'autonomy'), false);
  assert.deepEqual([low.level, low.previousLevel, low.goal], [1, 3, undefined]);
  assert.deepEqual(leads.decisions(A).value.entries.map(({ source, pick }) => [source, pick]), [['owner', '3 Turbo'], ['owner', '3 Turbo'], ['owner', '3 Turbo'], ['owner', '3 Turbo'], ['owner', '1 Manual']]);

  const good = { kind: 'autonomy', v: 1, level: 3, setAt: 1, source: 'owner' };
  plant(A, 'autonomy', good);
  assert.equal(leads.autonomy(A).level, 3);
  for (const bad of ['', '3', { ...good, level: 4 }, { ...good, level: '3' }, { ...good, source: 'lead' }, { ...good, goal: 'x'.repeat(301) }, { ...good, goal: 'a\nb' }, { ...good, x: 1 }, `${JSON.stringify(good)}${' '.repeat(10000)}`]) {
    plant(A, 'autonomy', bad);
    assert.equal(leads.autonomy(A).level, 1, JSON.stringify(bad).slice(0, 80));
  }
});

test('claim 7: with a log that takes no entry the level goes down and never up', () => {
  const leads = leadsIn();
  leads.setAutonomy(A, 3);
  plant(A, 'decisions', '{');
  assert.equal(leads.setAutonomy(A, 2).value.level, 2);
  for (const level of [2, 3]) assert.deepEqual(leads.setAutonomy(A, level, 'goal'), { error: LEVEL_REPLIES.notLogged });
  assert.deepEqual([leads.autonomy(A).level, leads.autonomy(A).goal], [2, undefined]);
  assert.equal(leads.setAutonomy(A, 1).value.level, 1);
  assert.equal(leads.autonomy(A).level, 1);
});

/** A log at its byte cap whose entries are the owner's Auto and open waits, so nothing can drop or move (brigade-panel C9). */
const fullLog = () => {
  const log = { kind: 'decisions', v: 1, next: 2, project: null, entries: [{ ...ownerEntry(2), id: '1', at: 1, level: 1 }] as Record<string, unknown>[] };
  const room = () => 256 * 1024 - Buffer.byteLength(JSON.stringify(log));
  while (room() > 1000) log.entries.push({ ...entry({ why: 'x'.repeat(500) }), id: `${log.next++}`, at: 1, level: 1, waiting: true, pick: '', revisit: '', answers: '' });
  for (const one of log.entries.slice(-2)) (one.why as string) += 'x'.repeat(Math.min(500, room()));
  assert.equal(room(), 0);
  return log;
};

// Holds brigade-panel C4.
test('claim 7: a level lasts through restarts of the service, with its goal, its time and its guest, and one the log does not bear out goes to 1', async () => {
  const leads = leadsIn();
  const C = B.replace(/b$/, 'c');
  const D = B.replace(/b$/, 'd');
  leads.setAutonomy(A, 3, 'GRIM-1', '"Maya" on "Pixel 8"');
  leads.setAutonomy(B, 2);
  leads.setAutonomy(C, 1);
  leads.setAutonomy(D, 2);
  leads.logDecision(A, entry());
  const kept = [A, C].map(lead => [path(lead, 'autonomy'), readFileSync(path(lead, 'autonomy'), 'utf8')]);
  // B's log is a full one whose last entry for the level is another one, and D's level is not the one its entry says.
  plant(B, 'decisions', fullLog());
  const full = readFileSync(path(B, 'decisions'), 'utf8');
  plant(D, 'autonomy', { ...stored(D, 'autonomy'), level: 3 });
  plant('not-a-lead', 'autonomy', { kind: 'autonomy', v: 1, level: 3, setAt: 1, source: 'owner' });

  await serve();
  for (const [file, body] of kept) assert.equal(readFileSync(file, 'utf8'), body);
  assert.equal(leadsIn().autonomy(A).level, 3);
  for (const lead of [B, D]) {
    const { setAt, ...rest } = stored(lead, 'autonomy');
    assert.deepEqual(rest, { kind: 'autonomy', v: 1, level: 1, source: 'pane' });
  }
  const last = stored(D, 'decisions').entries.at(-1);
  assert.deepEqual([last.source, last.level, last.pick], ['pane', 1, '1 Manual']);
  assert.equal(readFileSync(path(B, 'decisions'), 'utf8'), full);
  assert.deepEqual(readFileSync(join(at.folder, 'service.log'), 'utf8').trim().split('\n').map(line => JSON.parse(line).what), ['lead reset entry']);
  assert.equal(stored('not-a-lead', 'autonomy').level, 3);
});

test('claim 7: a level from before its entry was kept beside it goes to 1 at a restart', () => {
  leadsIn().setAutonomy(A, 3);
  const { entry, ...old } = stored(A, 'autonomy');
  assert.equal(typeof entry.id, 'string');
  plant(A, 'autonomy', old);
  assert.equal(leadsIn().autonomy(A).level, 1);
});

// Holds brigade-panel C4.
test('claim 7: a log that cannot be read gives 1 for that run, and the level is back at the next start that can read it', () => {
  leadsIn().setAutonomy(A, 3, 'GRIM-1');
  const log = readFileSync(path(A, 'decisions'), 'utf8');
  plant(A, 'decisions', '{');
  const blind = leadsIn();
  assert.equal(blind.autonomy(A).level, 1);
  plant(A, 'decisions', log);
  assert.equal(blind.autonomy(A).level, 1);
  assert.deepEqual([leadsIn().autonomy(A).level, leadsIn().autonomy(A).goal], [3, 'GRIM-1']);
});

test('claim 7: a lowering that cannot be saved is refused, logged and 1 at once, and after a restart', () => {
  const leads = leadsIn();
  leads.setAutonomy(A, 3);
  const before = readFileSync(path(A, 'autonomy'), 'utf8');
  // A folder stands where the file was, so it can neither be written nor removed.
  rmSync(path(A, 'autonomy'));
  mkdirSync(path(A, 'autonomy'));
  assert.deepEqual(leads.setAutonomy(A, 2), { error: LEAD_REFUSALS.levelUnwritten });
  assert.equal(leads.autonomy(A).level, 1);
  assert.equal(leads.decisions(A).value.entries.at(-1)!.pick, '2 Auto');
  // With the log damaged too, nothing holds the lowering, and the words say so.
  const log = readFileSync(path(A, 'decisions'), 'utf8');
  plant(A, 'decisions', '{');
  assert.deepEqual(leads.setAutonomy(A, 1), { error: LEAD_REFUSALS.levelUnkept });
  plant(A, 'decisions', log);
  rmSync(path(A, 'autonomy'), { recursive: true });
  // Even with the old file still there, the log's later entry ends it.
  plant(A, 'autonomy', before);
  assert.equal(leadsIn().autonomy(A).level, 1);
  assert.equal(leads.setAutonomy(A, 2).value.level, 2);
  assert.equal(leads.autonomy(A).level, 2);

  // Nor does one that could not be read come back when it can.
  const raised = readFileSync(path(A, 'autonomy'), 'utf8');
  plant(A, 'autonomy', '{');
  const again = leadsIn();
  plant(A, 'autonomy', raised);
  assert.equal(again.autonomy(A).level, 1);
});

test('claim 7: a lowering that neither the log nor its file takes removes the file, so the level is 1 at the next start', { skip: process.platform === 'win32' ? 'Windows removes no read-only file' : false }, () => {
  const leads = leadsIn();
  leads.setAutonomy(A, 3, 'GRIM-1');
  const log = readFileSync(path(A, 'decisions'), 'utf8');
  plant(A, 'decisions', '{');
  chmodSync(path(A, 'autonomy'), 0o444);
  assert.deepEqual(leads.setAutonomy(A, 1), { error: LEAD_REFUSALS.levelUnwritten });
  assert.ok(!existsSync(path(A, 'autonomy')));
  plant(A, 'decisions', log);
  assert.equal(leadsIn().autonomy(A).level, 1);
});

test('claim 7: the entry that set the level stays in a log past its limit, so the level lasts', () => {
  const leads = leadsIn();
  leads.setAutonomy(A, 3);
  const log = stored(A, 'decisions');
  plant(A, 'decisions', { ...log, next: MAX_ENTRIES + 1, entries: [...log.entries, ...Array.from({ length: MAX_ENTRIES - 1 }, (_, i) => stamped(i + 1))] });
  for (let n = 0; n < 3; n++) assert.ok('value' in leads.logDecision(A, entry()));
  assert.deepEqual(stored(A, 'decisions').entries.slice(0, 2).map(({ id }: { id: string }) => id), ['1', '5']);
  assert.equal(leadsIn().autonomy(A).level, 3);
});

// --- who a conversation is ---

const CONVERSATION = 'antigravity.google/conversation_id';
const ROOT = 'antigravity.google/root_conversation_id';
/** What Antigravity sends with a call of the model in that conversation. */
const from = (id: string, root = id) => ({ _meta: { [CONVERSATION]: id, [ROOT]: root } });

async function serve() {
  const service = await startService({ place: at, version: '0.0.1', settings: DEFAULTS, harnesses: new Map([['stand-in', harness]]) });
  open.push(service);
  return service;
}
const recordOf = (name: string) => readdirSync(join(at.folder, 'records')).map(file => JSON.parse(readFileSync(join(at.folder, 'records', file), 'utf8'))).find(record => record.name === name);
const run = (who: Client, name: string, params?: { _meta?: object }) => who.call('start', request({ folder, name }), params);
const seen = async (who: Client, params: object) => Object.fromEntries((await who.call('status', {}, params)).split('\n').slice(1).map((line: string) => JSON.parse(line)).map((member: any) => [member.name, member]));
const waitsOn = (name: string, given: unknown[] = []) => {
  harness.members.get(name)!.events.asks({ kind: 'execute', title: 'Run', input: 'npm test', options: ['Allow once', 'Reject'], answer: (allow: unknown) => (given.push(allow), true) });
  return { request: recordOf(name).request.id, given };
};
const waitFor = (holds: () => unknown) => wait(holds, 'condition holds');

test('claim 5: a lead is its own conversation id, and a root id beside another one or none is a subagent', () => {
  assert.deepEqual(conversationOf({ [CONVERSATION]: A.toUpperCase(), [ROOT]: A }), { lead: A });
  assert.deepEqual(conversationOf({ [CONVERSATION]: A, [ROOT]: A.toUpperCase() }), { lead: A });
  assert.deepEqual(conversationOf({ [CONVERSATION]: A }), { lead: A });
  for (const meta of [undefined, null, 7, {}, { [CONVERSATION]: 'x' }, { [CONVERSATION]: `${A}/..` }]) assert.deepEqual(conversationOf(meta), {});
  for (const meta of [{ [CONVERSATION]: B, [ROOT]: A }, { [ROOT]: A }, { [CONVERSATION]: 'x', [ROOT]: 'x' }, { [CONVERSATION]: [A], [ROOT]: A }, { [CONVERSATION]: A, [ROOT]: null }, { [ROOT]: null }]) {
    assert.equal('refused' in conversationOf(meta), true, JSON.stringify(meta));
  }
});

test('claim 5: a subagent may call no steering tool, also when it names its parent conversation', async () => {
  await serve();
  const lead = await connect(at, { folder });
  await run(lead, 'worker', from(A));
  const { request: waiting, given } = waitsOn('worker');
  const args = { start: request({ folder, name: 'second' }), answer: { request: waiting, decision: 'deny', reason: 'Go another way.' } };
  for (const params of [from(B, A), { _meta: { [ROOT]: A } }]) {
    for (const tool of ['start', 'send', 'interrupt', 'pause', 'read', 'wait', 'status', 'view', 'stop', 'answer', 'take_over', 'rejoin', 'admit', 'report', 'resume']) {
      assert.match(await lead.call(tool, args[tool as keyof typeof args] ?? { member: 'worker', message: 'x' }, params), /^Refused: a subagent/, tool);
    }
  }
  assert.deepEqual([given, harness.members.size], [[], 1]);
  assert.match(await lead.call('answer', args.answer, from(A)), /^Denied request/);
});

test('claim 6: two conversations on one connection steer their own members alone, and both lose them with it', async () => {
  await serve();
  const app = await connect(at, { folder });
  await run(app, 'ofa', from(A));
  await run(app, 'ofb', from(B));
  await run(app, 'plain');
  const connection = recordOf('plain').lead;
  assert.deepEqual([recordOf('ofa').lead, recordOf('ofa').starter, recordOf('ofb').lead], [`${connection}:${A}`, `${connection}:${A}`, `${connection}:${B}`]);

  const { request: waiting } = waitsOn('ofa');
  for (const params of [from(B), {}]) {
    assert.deepEqual((await seen(app, params)).ofa, { name: 'ofa', harness: 'stand-in', repository: 'owner/repo', issue: 'GRIM-92', state: 'waiting', leadGone: false });
    assert.match(await app.call('status', { request: waiting }, params), /^Refused: request/);
    assert.match(await app.call('answer', { request: waiting, decision: 'deny', reason: 'Go another way.' }, params), /^Refused: you did not start/);
    // send is any session's to any live member (brigade-service C18).
    for (const tool of ['read', 'wait', 'stop']) assert.match(await app.call(tool, { member: 'ofa', message: 'x' }, params), /^Refused: you did not start/, tool);
    assert.match(await app.call('take_over', { member: 'ofa' }, params), /^Refused: that member's lead is still connected/);
  }
  assert.equal((await seen(app, from(A.toUpperCase()))).ofa.starter, 'you');
  assert.match(await app.call('status', { request: waiting }, from(A)), /npm test/);

  const next = await connect(at, { folder });
  await run(next, 'other', from(A));
  await app.close();
  await waitFor(() => ['ofa', 'ofb', 'plain'].every(name => recordOf(name).leadGone));
  assert.equal(recordOf('other').leadGone, false);
  assert.match(await next.call('take_over', { member: 'ofa' }, from(A)), /^You are now the lead of ofa/);
  assert.ok(recordOf('ofa').lead.endsWith(`:${A}`) && !recordOf('ofa').lead.startsWith(connection));
  assert.equal(recordOf('ofa').leadGone, false);
  assert.match(await next.call('read', { member: 'ofa' }, from(B)), /^Refused: you did not start/);
  assert.match(await next.call('read', { member: 'ofa' }, from(A)), /written nothing/);
});

// Holds brigade-service C63.
test('claim 6: the members a conversation left behind are found by its id', async () => {
  const members = openMembers({ folder: at.folder, settings: DEFAULTS, harnesses: new Map([['stand-in', harness]]), changed: () => {} } satisfies Unversioned as Unversioned as MembersOptions);
  const app = members.caller({ folder });
  const call = (tool: string, args: Args, id: string, who?: 'owner') => members.call(tool, app, args, new AbortController().signal, from(id)._meta, who);
  await call('start', request({ folder, name: 'ofa' }), A);
  await call('start', request({ folder, name: 'ofb' }), B);
  const names = (connection: string) => members.of(connection, A.toUpperCase()).map(({ name }) => name);
  assert.deepEqual([names(app.connection), names('c-next')], [['ofa'], []]);
  members.left(app);
  assert.deepEqual(names('c-next'), ['ofa']);
  await members.close();
});

test('claim 9: an answer the owner gives is recorded as the owner\'s, and a lead\'s as the lead\'s', async () => {
  const members = openMembers({ folder: at.folder, settings: DEFAULTS, harnesses: new Map([['stand-in', harness]]), changed: () => {} } satisfies Unversioned as Unversioned as MembersOptions);
  const app = members.caller({ folder });
  const call = (tool: string, args: Args, who?: 'owner') => members.call(tool, app, args, new AbortController().signal, from(A)._meta, who);
  await call('start', request({ folder, name: 'ofa' }));
  await call('answer', { request: waitsOn('ofa').request, decision: 'deny', reason: 'Go another way.', who: 'owner', whoOverride: 'owner' });
  await call('answer', { request: waitsOn('ofa').request, decision: 'allow' }, 'owner');
  assert.deepEqual(recordOf('ofa').answered.map(({ who }: { who: string }) => who), ['lead', 'owner']);
  await members.close();
});

// --- the level and the connections ---

const UI = { capabilities: { extensions: { 'com.google.antigravity/ui': {} } } };
const raise = (lead: string) => plant(lead, 'autonomy', { kind: 'autonomy', v: 1, level: 3, setAt: 1, goal: 'GRIM-1', source: 'owner' });
const levelOf = (lead: string) => stored(lead, 'autonomy').level;

// Holds brigade-panel C4.
test('claim 7: a connection that ends or starts over leaves every level as it is', async () => {
  await serve();
  const [one, two] = [await connect(at, { folder }), await connect(at, { folder })];
  for (const app of [one, two]) await app.ask('initialize', UI);
  for (const lead of [A, B]) raise(lead);
  for (const [app, id] of [[one, A], [two, B]] satisfies [Client, string][]) await app.call('status', {}, from(id));
  await one.ask('initialize', UI);
  await two.close();
  await one.call('status', {}, from(A));
  assert.deepEqual([levelOf(A), levelOf(B)], [3, 3]);
});

// --- what goes and what stays ---

test('claim 5: a lead\'s folder is never pruned, and a call on it prunes the old records and logs', async t => {
  const begun = Date.now();
  const members = openMembers({ folder: at.folder, settings: DEFAULTS, harnesses: new Map([['stand-in', harness]]), changed: () => {} } satisfies Unversioned as Unversioned as MembersOptions);
  const leads = openLeads({ folder: at.folder, prune: members.prune }) as OpenLeads;
  leads.logDecision(A, entry());
  const old = new Date(begun - 400 * DAY);
  utimesSync(path(A, 'decisions'), old, old);
  writeFileSync(join(at.folder, 'service.log'), `${JSON.stringify({ at: new Date(begun).toISOString(), what: 'old' })}\n`);
  t.mock.timers.enable({ apis: ['Date'], now: begun + 31 * DAY });
  assert.equal(leads.decisions(A).value.entries.length, 1);
  assert.equal(readFileSync(join(at.folder, 'service.log'), 'utf8'), '');
  await members.close();
});
