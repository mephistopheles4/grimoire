// What the service reads of the sessions on a Claude Code lead's cards (./sessions.ts), from the
// engine's own files in a made-up config folder, and how a snapshot has it.

import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { projectFolder } from '../roster.ts';
import { viewOf } from './panel-view.ts';
import { openReports } from './reports.ts';
import { openSessions } from './sessions.ts';
import type { Audience, ViewCard } from '../view-shape.mjs';
import { openSnapshots } from './snapshot.ts';
import { until } from './wait.mts';
import { movesOf } from '../card-sessions.ts';
import type { SessionOfCard } from '../card-sessions.ts';
import type { Caller } from './members.ts';
import type { Card } from '../types/index.d.ts';

const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gss-')));
const LEAD = '0a1b2c3d-0000-4000-8000-00000000000a';
const S1 = '11111111-0000-4000-8000-000000000001';
const S2 = '22222222-0000-4000-8000-000000000002';
const MINUTE = 60_000;
let count = 0;
let config: string;

after(() => rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

beforeEach(() => {
  config = join(work, `c${++count}`);
  for (const folder of ['sessions', 'projects']) mkdirSync(join(config, folder), { recursive: true });
});

const card = (title: string, more?: Partial<Record<keyof Card, unknown>>) => ({ title, work: 'GRIM-1', settings: 'opus', status: 'working', ...more }) as Card;
const cwdOf = (name: string) => join(work, 'repo', name);
/** A session as the engine writes it: its file by process id, and its transcript. */
function plantSession(pid: number, name: string, sessionId: string, more?: { status?: string; waitingFor?: string; kind?: string; name?: string; cwd?: string; updatedAt?: number; pid?: number }) {
  writeFileSync(join(config, 'sessions', `${pid}.json`), JSON.stringify({ pid, sessionId, cwd: cwdOf(name), kind: 'interactive', name, status: 'idle', updatedAt: Date.now(), ...more }));
}
const call = (id: string, at: string|number|Date, input: number) => JSON.stringify({
  type: 'assistant', timestamp: new Date(at).toISOString(), requestId: id,
  message: { id, model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: 'SECRET-TEXT' }], usage: { input_tokens: input, cache_creation_input_tokens: 1000, cache_read_input_tokens: 20_000, output_tokens: 500, cache_creation: { ephemeral_1h_input_tokens: 1000, ephemeral_5m_input_tokens: 0 } } },
});
function plantTranscript(name: string, sessionId: string, lines: string[]) {
  const folder = join(config, 'projects', projectFolder(cwdOf(name)));
  mkdirSync(folder, { recursive: true });
  const file = join(folder, `${sessionId}.jsonl`);
  writeFileSync(file, `${lines.join('\n')}\n`);
  return file;
}
/** Looks until the first read is in. */
async function looked(sessions: ReturnType<typeof openSessions>, cards: ReturnType<typeof card>[], own: any[] = [], is = (found: ReadonlyMap<string, any>) => found.size > 0) {
  const lead = {};
  const look = () => sessions.look(lead, cards, own).found;
  await until(() => is(look()), 'the sessions were read');
  return { found: look(), look, links: sessions.look(lead, cards, own).links };
}

// Holds brigade-service C97.
test("C97: a card has its session's live word and name, its cache and its context and burn, by the pane's rules", async () => {
  const now = Date.now();
  plantSession(11, 'one', S1, { status: 'waiting', waitingFor: 'permission prompt' });
  plantTranscript('one', S1, [JSON.stringify({ type: 'system', subtype: 'bridge_status', url: 'https://claude.ai/code/session_01SECRETLINK' }), call('a', now - 5 * MINUTE, 10), call('b', now - 2 * MINUTE, 20)]);
  writeFileSync(join(config, 'settings.json'), JSON.stringify({ autoCompactWindow: 150_000, env: { TOKEN: 'SECRET-TEXT' } }));
  plantSession(12, 'elsewhere', S2);
  const { found, links } = await looked(openSessions({ config }), [card('one'), card('none')]);
  assert.deepEqual([...found.keys()], ['one'], 'a session that is on no card is not told of');
  const { session, cache, meter } = found.get('one')!;
  assert.deepEqual(session, { state: 'waiting · permission prompt', name: 'one' });
  assert.deepEqual(cache, { kind: 'call', at: now - 2 * MINUTE, tokens: 21_020, windowMs: 60 * MINUTE });
  assert.deepEqual([meter!.context, meter!.compactAt, meter!.window], [[21_010, 21_020], 150_000, 1_000_000]);
  assert.equal(meter!.burn!.reduce((sum: number, one: number) => sum + one, 0), 2 * 1500 + 30);
  // The link is beside what is told, for the opener alone.
  assert.deepEqual([...links], [['one', 'https://claude.ai/code/session_01SECRETLINK']]);
  const said = JSON.stringify([...found]);
  assert.doesNotMatch(said, /SECRET|projects|jsonl|repo/);
  assert.ok(!said.includes(S1));
});

// Holds brigade-service C97.
test("C97: a card moves to its session's live state, and not when two sessions share it or it is done", async () => {
  plantSession(11, 'one', S1, { status: 'waiting', waitingFor: 'permission prompt' });
  plantSession(12, 'both', S1, { status: 'waiting' });
  plantSession(13, 'both', S2, { status: 'waiting' });
  plantSession(14, 'over', S2, { status: 'waiting' });
  const cards = [card('one'), card('both'), card('over', { status: 'done' })];
  const { found } = await looked(openSessions({ config }), cards);
  assert.deepEqual([...found.keys()].sort(), ['both', 'one', 'over']);
  assert.deepEqual([...movesOf(cards, [], found, Date.now())], [['one', 'waiting']]);
});

// Holds brigade-service C97.
test('C97: a member that no session file names is read by the session on its record', async () => {
  // In the form that the service keeps it (./files.ts).
  const member = { id: 'a'.repeat(32), name: 'm1', harness: 'claude-code', state: 'working', session: S1, worktree: cwdOf('m1') };
  plantTranscript('m1', S1, [call('a', Date.now() - MINUTE, 10)]);
  const { found } = await looked(openSessions({ config }), [card('m1', { bgId: member.id })], [member]);
  assert.deepEqual([found.get('m1')!.session, (found.get('m1')!.cache as { tokens?: number }).tokens], [undefined, 21_010]);
});

// Holds brigade-service C97.
test("C97: a member that a session file names is read by that file's session, not the one on its record", async () => {
  const member = { id: 'a'.repeat(32), name: 'm1', harness: 'claude-code', state: 'idle', session: S2, worktree: cwdOf('m1') };
  plantSession(11, 'm1', S1);
  plantTranscript('m1', S1, [call('a', Date.now() - MINUTE, 10)]);
  plantTranscript('m1', S2, [call('b', Date.now() - MINUTE, 20)]);
  const { found } = await looked(openSessions({ config }), [card('m1', { bgId: member.id })], [member]);
  assert.deepEqual(found.get('m1')!.meter!.context, [21_010]);
});

// Holds brigade-service C97.
test("C97: a session's own summary file gives the model and the figures of a transcript that is too large to read", async () => {
  const now = Date.now();
  plantSession(11, 'one', S1);
  plantTranscript('one', S1, [call('a', now - MINUTE, 10), 'x'.repeat(4 * 1024 * 1024)]);
  const usage = join(config, 'plugins', 'data', 'grimoire-mephistopheles4', 'brigade', 'usage');
  mkdirSync(usage, { recursive: true });
  writeFileSync(join(usage, `${S1}.json`), JSON.stringify({ version: 1, at: now, window: 1_000_000, burn: Array(30).fill(0), context: [151_006], lastAt: now - 1000, lastTokens: 151_006, cache: 1, model: 'opus' }));
  const { found } = await looked(openSessions({ config }), [card('one')]);
  assert.deepEqual([found.get('one')!.model, found.get('one')!.cache, found.get('one')!.meter!.context], ['opus', { kind: 'call', at: now - 1000, tokens: 151_006, windowMs: 60 * MINUTE }, [151_006]]);
});

// Holds brigade-service C97.
test('C97: it reads every 10 s while somebody looks, keeps what it knew when the folder cannot be read, and reads for nobody else', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  plantSession(11, 'one', S1);
  const sessions = openSessions({ config });
  const { look } = await looked(sessions, [card('one')]);
  const state = () => look().get('one')?.session?.state;
  assert.equal(state(), 'idle');
  plantSession(11, 'one', S1, { status: 'busy' });
  const nextRead = () => t.mock.timers.tick(10_000);
  /** Reads what there is now, and gives `sessions` time for its own read: this one starts after it, over the same files. */
  const readAfter = async () => {
    nextRead();
    state();
    const other = openSessions({ config });
    const lead = {};
    other.look(lead, [card('one')], []);
    await other.first(lead);
  };
  nextRead();
  await until(() => state() === 'busy', 'the change was read');
  rmSync(join(config, 'sessions'), { recursive: true });
  for (let reads = 0; reads < 3; reads++) await readAfter();
  assert.equal(state(), 'busy');
  mkdirSync(join(config, 'sessions'));
  await until(() => (nextRead(), state() === undefined), 'the session has gone');
  sessions.close();
  plantSession(11, 'one', S1);
  for (let reads = 0; reads < 3; reads++) await readAfter();
  assert.equal(state(), undefined, 'nothing is read after the close');
});

// Holds brigade-service C97.
test('C97: a transcript that is a link, or lies under one, is not read', { skip: process.platform === 'win32' && 'a file link needs a right of its own on Windows' }, async () => {
  plantSession(11, 'one', S1);
  const file = plantTranscript('one', S1, []);
  const real = join(config, 'elsewhere.jsonl');
  writeFileSync(real, call('a', Date.now() - MINUTE, 10));
  rmSync(file);
  symlinkSync(real, file);
  const { found } = await looked(openSessions({ config }), [card('one')]);
  assert.deepEqual(found.get('one')!.cache, { kind: 'not-found' });
});

const figures = { session: { state: 'busy', name: 'own name' }, model: 'opus', cache: { kind: 'call', at: 5, tokens: 10 }, meter: { at: 6, window: 200_000, burn: [1, 2], context: [3, 4] } };
/** The view of a lead whose mod reported these cards and lines, over what its sessions are said to be. */
function viewed(cards: ReturnType<typeof card>[], reports: unknown, found: Record<string, Partial<Record<keyof SessionOfCard, unknown>>>, { canOpenCards = true, more = {} }: { canOpenCards?: boolean; more?: { archiveLeft?: unknown } } = {}) {
  const members = { of: () => [], leftovers: () => [], figures: () => undefined, rejoins: () => [], terminal: () => ({}), isInVoiceRoom: () => false };
  const pullRequests = { look: () => ({ cards: [], answers: { base: new Map() }, isDown: false }) };
  const opened = openReports({ members, pullRequests: pullRequests as unknown as Parameters<typeof openReports>[0]['pullRequests'], sessions: { look: (_lead: object, given: any[]) => ({ found: new Map(given.flatMap(({ title }) => (found[title] ? [[title, found[title]]] : []))), links: new Map([['one', 'https://claude.ai/code/session_01SECRETLINK']]) }) } as unknown as Parameters<typeof openReports>[0]['sessions'] });
  const who = { connection: 'c1' } as Caller;
  const state = { session: LEAD, name: 'lead', roster: { cards, todos: [] }, ticks: { ticking: [], done: [] }, level: { level: 1, setAt: 0 }, log: null, marks: { kind: 'marks', v: 1, marks: [] }, reports, ...more };
  assert.ok(opened.keep(who, JSON.stringify(state)));
  const gathered = viewOf({ usage: { plans: () => [] }, ...opened.of(who)!.sources }, 'c1', LEAD, {}, true, canOpenCards);
  return (audience: Audience) => openSnapshots((what, problem) => assert.fail(problem as Error)).seal(LEAD, audience, { ...structuredClone(gathered), requests: [], ownerList: [] });
}

// Holds brigade-service C97.
test("C97: a page's snapshot has a card's session figures and its last report, and the lead's has neither and says so", () => {
  const seal = viewed([card('one'), card('two')], [{ from: 'one', line: 'first', at: '10:00' }, { from: 'own name', line: 'newest', at: '10:05' }, { from: 'other', line: 'not its', at: '10:06' }], { one: figures });
  const [one, two] = seal('page').cards;
  assert.deepEqual({ session: one.session, model: one.model, cache: one.cache, meter: one.meter }, figures);
  assert.deepEqual([one.report, two.report], [{ line: 'newest', at: '10:05' }, undefined]);
  // Open is there for a card whose link was found, and the link itself is nowhere.
  assert.deepEqual([one.canOpen, two.canOpen], [true, undefined]);
  assert.doesNotMatch(JSON.stringify(seal('page')), /SECRETLINK/);
  const lead = seal('lead');
  for (const field of ['session', 'model', 'cache', 'meter', 'report', 'canOpen']) {
    assert.equal(lead.cards[0][field as keyof ViewCard], undefined, field);
    assert.deepEqual(lead.header.omitted.find(({ at }) => at === `cards.${field}`), { at: `cards.${field}`, kept: 0, total: 1, why: 'audience' });
  }
});

// Holds brigade-panel C168.
test('GRIM-678 line 10: a card with no member has the context, cache time and burn of its own session, and the lead is told that they are left out', () => {
  const at = Date.now() - 2 * MINUTE;
  const its = { cache: { kind: 'call', at, tokens: 100_000, windowMs: 60 * MINUTE }, meter: { at: Date.now(), window: 1_000_000, burn: Array(30).fill(3000), context: [90_000, 100_000], compactAt: 400_000 } };
  const seal = viewed([card('one'), card('two'), card('three')], [], { one: its, two: { cache: { kind: 'too-large' } } });
  const [one, two, three] = seal('page').cards;
  assert.deepEqual([one.graph!.used, one.graph!.full, one.graph!.warmUntil, one.graph!.burn!.length], [100_000, 400_000, at + 60 * MINUTE, 30]);
  assert.deepEqual([two.graph, three.graph], [undefined, undefined]);
  const lead = seal('lead');
  assert.equal(lead.cards[0].graph, undefined);
  assert.deepEqual(lead.header.omitted.find(({ at: field }) => field === 'cards.graph'), { at: 'cards.graph', kept: 0, total: 1, why: 'audience' });
});

// Holds brigade-panel C167.
test("GRIM-678 line 12: a card can be opened by its own id or link in its whole form alone, and only where this computer has an opener", () => {
  const web = 'https://claude.ai/code/session_01Abc';
  const local = 'local_0a1b2c3d-0000-4000-8000-000000000001';
  const opens = (more: Partial<Record<keyof Card, unknown>>, options?: { canOpenCards?: boolean }) => viewed([card('two', more)], [], {}, options)('page').cards[0]?.canOpen;
  for (const more of [{ url: web }, { desktopId: local }]) assert.deepEqual([opens(more), opens(more, { canOpenCards: false })], [true, undefined], JSON.stringify(more));
  for (const extra of ['/more', '?a=b', '#x', '%2F..', '\n', ' ']) {
    for (const more of [{ url: web + extra }, { desktopId: local + extra }]) assert.equal(opens(more), undefined, JSON.stringify(more));
  }
});

// Holds brigade-panel C100.
test('GRIM-678 line 13: the snapshot says how many archived decisions the report left out, and nothing of a count that is none', () => {
  const omitted = (archiveLeft: string|number|null|undefined, audience: Audience = 'page') => viewed([card('one')], [], {}, { more: { archiveLeft } })(audience).header.omitted.filter(({ at }) => at === 'decisions.archive');
  assert.deepEqual(omitted(12), [{ at: 'decisions.archive', kept: 0, total: 12, why: 'cap' }]);
  assert.deepEqual(omitted(12, 'lead'), []);
  for (const none of [undefined, 0, -1, 1.5, '12', null]) assert.deepEqual(omitted(none), [], String(none));
});

// Holds brigade-service C97.
test('C97: a report of a lead from an older mod, or with lines of another form, has its cards all the same', () => {
  for (const reports of [undefined, 'no list', [{ from: 'one' }, null, { from: 'one', line: 5, at: '10:00' }]]) {
    const [one] = viewed([card('one')], reports, {})('page').cards;
    assert.deepEqual([one.title, one.report], ['one', undefined]);
  }
});
