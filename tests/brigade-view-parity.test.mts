// What the mod holds of a Claude Code lead, beside what the view snapshot says of the same lead
// (docs/adr/0074-every-brigade-adapter-reads-one-snapshot.md; docs/spec/brigade-panel/04-claims.md, C70).
//
// Each state is given to both the way it reaches them: the members as the service's records on disk,
// and the rest as the mod holds it, which the service gets through `stateOf` and the mod's report.

import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, mock, test } from 'node:test';
import type { Stats } from 'node:fs';
import type { DecisionEntry, Mark, MarkState } from '../brigade/decisions.ts';
import type { GhPr } from '../brigade/roster.ts';
import type { DispatchRecord } from '../brigade/service/files.ts';
import type { Caller } from '../brigade/service/members.ts';
import type { Sources } from '../brigade/service/panel-view.ts';
import type { PaneNow } from '../brigade/browser-panel.ts';
import type { Card } from '../brigade/types/index.d.ts';
import type { DecisionLog } from '../brigade/decisions.ts';
import type { MemberRow, PrRow } from '../brigade/view.ts';

const { readMembers, scopedMembers } = await import('../brigade/dispatch.ts');
const { groupCards, cardPrs, drawnTitle, movedLook, prRows, prRowsOf, pullsSaidBy, sessionsSaidBy, statusOf } = await import('../brigade/view.ts');
const { quickAction, quickActionOf } = await import('../brigade/quick.ts');
const { movesOf } = await import('../brigade/card-sessions.ts');
const { stateOf } = await import('../brigade/browser-panel.ts');
const { MAX_LOG_BYTES, MAX_MARKS_BYTES, MAX_REPORTED_ARCHIVE_BYTES } = await import('../brigade/decisions.ts');
const { MAX_ROSTER_BYTES } = await import('../brigade/roster.ts');
const { MAX_STATE_BYTES } = await import('../brigade/start-run.ts');
const { checkView } = await import('../brigade/view-shape.mjs');
const { openFiles } = await import('../brigade/service/files.ts');
const { membersOfLead } = await import('../brigade/service/leadership.ts');
const { openReports } = await import('../brigade/service/reports.ts');
const { viewOf } = await import('../brigade/service/panel-view.ts');
const { openSnapshots } = await import('../brigade/service/snapshot.ts');

const LEAD = '0a1b2c3d-0000-4000-8000-00000000000a';
const CONNECTION = 'c-00000000000000aa';
const NOW = Date.now();
// Held there: a member's heartbeat is NOW, and one over 2 minutes old reads as not answering (GRIM-621).
mock.timers.enable({ apis: ['Date'], now: NOW });
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const folders: string[] = [];
after(() => folders.forEach(folder => rmSync(folder, { recursive: true, force: true })));

// --- the states ---

type Todo = { id: string; text: string; link?: string; session?: string };
/** What a lead has, as both ways are given it. */
type State = {
  records: DispatchRecord[]; cards: Card[]; todos: Todo[]; done: string[]; ticking: { name: string; value: string }[]; base: Map<number, GhPr>; named: Map<string, Map<number, GhPr>>;
  entries: DecisionEntry[] | undefined; marks: Mark[]; level: { level: 1 | 2 | 3; at: number | undefined; goal: string | undefined }; isDown?: boolean; archive?: PaneNow['archive'];
};

const id = (n: number) => String(n).padStart(32, '0');
const record = (n: number, more: Partial<DispatchRecord> = {}): DispatchRecord => ({
  id: id(n), name: `session-${n}`, harness: 'codex', repository: 'acme/harbour', worktree: `/srv/crane/${n}`, issue: `HAR-${n}`, starter: CONNECTION, lead: CONNECTION,
  leadGone: false, depth: 1, child: { pid: 7, startedAt: 1, program: 'codex' }, state: 'working', stateAt: NOW - n * MINUTE, heartbeat: NOW, answered: [], ...more,
});
const LEFT = record(999, { state: 'stopped' });
const card = (n: number, more: Partial<Card> = {}): Card => ({ title: `session-${n}`, work: `Work of ${n}`, settings: 'claude-opus-5-5 · high', status: 'working', since: NOW - n * MINUTE, ...more });
const pull = (number: number, more: Partial<GhPr> = {}): GhPr => ({ number, title: `Pull ${number}`, state: 'open', additions: 10, deletions: 2, updatedAt: NOW - MINUTE, repo: 'acme/harbour', ...more });
const entry = (n: number, more: Partial<DecisionEntry> = {}): DecisionEntry => ({ id: String(n), at: NOW - 1000 * MINUTE + n * 1000, level: 2, source: 'lead', waiting: false, work: `HAR-${n}`, question: `Which berth for ${n}?`, options: ['East', 'West'], pick: 'East', why: 'It is free.', undo: 'Move it.', revisit: '', answers: '', ...more });
const mark = (one: DecisionEntry, state: MarkState): Mark => ({ log: LEAD, id: one.id, entryAt: one.at, state, at: NOW });
const numbers = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const by = (rows: GhPr[]) => new Map(rows.map(row => [row.number, row]));

const entries = [entry(1), entry(2, { flag: 'It costs a day.' }), entry(3, { source: 'owner', level: 1 }), entry(4, { waiting: true, pick: '' }), entry(5, { source: 'relayed', answers: '4', pick: 'West' }), entry(6)];

const STATES: Record<string, Partial<State>> = {
  'a lead at work': {
    records: [record(1), record(2, { state: 'idle' }), record(3, { state: 'waiting' }), record(4, { state: 'done' }), record(5, { state: 'stopped' }), record(6, { harness: 'antigravity', state: 'idle' })],
    cards: [
      card(1, { prs: [{ pr: '11' }, { pr: '12' }, { pr: '11', repo: 'acme/tide' }] }), card(2, { pr: '13', prState: 'draft' }), card(3), card(4, { status: 'idle' }), card(5),
      card(7, { status: 'done', pr: '14', prState: 'merged' }), card(8, { status: 'stopped', pr: '9', repo: 'acme/tide', prState: 'closed' }), card(9, { status: 'idle', pr: '15' }),
    ],
    todos: [{ id: 't1', text: 'Read the pull request', link: 'https://github.com/acme/harbour/pull/11' }, { id: 't2', text: 'Answer', link: 'HAR-2', session: 'session-2' }, { id: 't3', text: 'Book it', link: 'https://example.com/berth' }, { id: 't4', text: 'Done already' }, { id: 't5', text: 'Going' }],
    done: ['t4'],
    ticking: [{ name: 't5', value: String(NOW) }],
    base: by([pull(11, { review: 'owner' }), pull(12, { review: 'changes', below: 11 }), pull(13, { state: 'draft' }), pull(14, { state: 'merged' })]),
    named: new Map([['acme/tide', by([pull(9, { state: 'closed', repo: 'acme/tide' }), pull(11, { review: 'changes', repo: 'acme/tide' })])]]),
    entries,
    marks: [mark(entries[0], 'read'), mark(entries[5], 'flagged')],
    level: { level: 2, at: NOW - DAY, goal: 'The snapshot.' },
  },
  'an empty roster': { level: { level: 1, at: undefined, goal: undefined } },
  'an empty roster with members': { records: [record(1), record(2, { state: 'idle' }), record(3, { state: 'done' })] },
  'members that ended': {
    records: [record(1, { state: 'done' }), record(2, { state: 'stopped' }), record(3, { state: 'done' }), record(4, { state: 'stopped' }), record(5, { state: 'done', stateAt: NOW - 2 * DAY }), record(6, { state: 'done' })],
    cards: [card(1), card(2, { status: 'idle' }), card(6, { status: 'done' })],
  },
  'members left behind': {
    records: [record(1, { lead: 'c-00000000000000bb', leadGone: true }), record(2, { lead: 'c-00000000000000bb', leadGone: true }), record(3, { lead: 'c-00000000000000cc' }), record(4)],
    cards: [card(1), card(3)],
  },
  'lists at their caps': {
    records: numbers(1, 110).map(n => record(n)),
    cards: numbers(1, 50).map(n => card(n, { prs: [{ pr: String(1000 + n) }, { pr: String(2000 + n) }] })),
    todos: numbers(1, 50).map(n => ({ id: `t${n}`, text: `To do ${n}` })),
    base: by(numbers(1, 50).flatMap(n => [pull(1000 + n), pull(2000 + n, { state: 'merged' })])),
    entries: numbers(1, 500).map(n => entry(n)),
    marks: numbers(1, 450).map(n => mark(entry(n), n % 9 === 0 ? 'flagged' : 'read')),
    level: { level: 3, at: NOW, goal: undefined },
  },
  'a stack that forks, and a done card': {
    cards: [card(1, { pr: '21' }), card(2, { pr: '22' }), card(3, { pr: '23' }), card(4, { status: 'done', pr: '24' })],
    base: by([pull(21), pull(22, { below: 21 }), pull(23, { below: 21 }), pull(24)]),
  },
  'no answer from gh': { cards: [card(1, { pr: '11', prState: 'open' }), card(2, { pr: '12', prState: 'merged' })], isDown: true },
};

const whole = (state: Partial<State>): State => ({ records: [], cards: [], todos: [], done: [], ticking: [], base: new Map(), named: new Map(), entries: undefined, marks: [], level: { level: 1, at: undefined, goal: undefined }, isDown: false, ...state });

// --- the mod's own way ---

const kindOf = (stat: Stats) => (stat.isDirectory() ? 'dir' : 'file');
const io = {
  stat: async (path: string) => ({ kind: kindOf(statSync(path)), size: statSync(path).size, isLink: false, realPath: realpathSync(path) }),
  list: async (path: string) => readdirSync(path).map(name => ({ name, kind: kindOf(statSync(join(path, name))), isLink: false, size: statSync(join(path, name)).size, mtimeMs: statSync(join(path, name)).mtimeMs })),
  read: async (path: string) => readFileSync(path, 'utf8'),
};

/** Where the members move the cards, from their records as the mod reads them. */
async function polled({ records, cards }: State) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'view-parity-')));
  folders.push(folder);
  const files = openFiles(folder);
  for (const one of records) assert.ok(files.save(one));
  const read = records.length === 0 ? { members: [], complete: true } : await readMembers(join(folder, 'records'), io, new Map());
  assert.equal(read.complete, true);
  const own = new Set(membersOfLead(records, { connection: CONNECTION, now: NOW }).map(one => one.id));
  return { moves: movesOf(cards, scopedMembers(cards, read.members, own, NOW), undefined, NOW) };
}

const logOf = ({ entries }: State): DecisionLog | null => (entries === undefined ? null : { kind: 'decisions', v: 1, next: 1 + Math.max(0, ...entries.map(one => Number(one.id))), project: null, entries });

// --- the same, out of the snapshot ---

async function snapshotOf(state: State, { search, pages }: { search?: string; pages?: number } = {}) {
  const who = { connection: CONNECTION, isOpen: true } as Caller;
  const members: Sources['members'] = { of: (connection, conversation, cards) => membersOfLead(state.records, { connection, conversation, cards, now: NOW }), leftovers: () => [LEFT], figures: () => undefined, isInVoiceRoom: () => false, terminal: () => ({}), rejoins: () => [] };
  const { cards, todos, done, ticking, level, base, named, isDown } = state;
  // What the service's `gh` answered (brigade/service/pulls.ts), which no longer comes from the mod.
  const pullRequests = { look: (_connection: unknown, _lead: unknown, { cards }: { cards: readonly Card[] }) => ({ cards, answers: { base, named, pinned: 'acme/harbour' }, isDown: isDown === true }) } as unknown as Sources['pullRequests'];
  const reports = openReports({ members, pullRequests });
  // As JSON, which is how it crosses to the service.
  const told = JSON.stringify(stateOf({ sid: LEAD, name: 'lead', roster: { cards, todos }, ticking, done, level, log: logOf(state), archive: state.archive, marks: [{ kind: 'marks', v: 1, marks: state.marks }] } satisfies Omit<PaneNow, 'reports'> as unknown as PaneNow));
  assert.equal(reports.keep(who, told), true);
  const { sources } = reports.of(who)!;
  const gathered = viewOf({ ...sources, usage: { plans: () => [] } }, CONNECTION, LEAD, { search, historyPages: pages }, false);
  const failed = (what: string, problem: unknown) => assert.fail(`${what}: ${(problem as Error).message}`);
  const snapshot = openSnapshots(failed).seal('c'.repeat(32), 'page', { ...gathered, requests: [], ownerList: [] });
  assert.deepEqual(snapshot.leftovers!.map(({ member }) => member), [LEFT.id], 'what the pane never showed comes through a seat too');
  return snapshot;
}

/** The same value with no field that is undefined, as JSON has none. */
const plain = <Value,>(value: Value): Value => JSON.parse(JSON.stringify(value));

for (const [name, given] of Object.entries(STATES)) {
  test(`C70: the snapshot has the level and goal that the mod keeps: ${name}`, async () => {
    const state = whole(given);
    const { autonomy, header } = await snapshotOf(state);
    assert.deepEqual([header.errors, autonomy.level, autonomy.goal], [{}, state.level.level, state.level.goal]);
  });
}

test("C99: the snapshot has the decisions of the mod's report: the archive with the log, the owner's marks on both, a wait's answer and each count", async () => {
  const archive: DecisionLog = { kind: 'decisions', v: 1, next: 6, project: 'a'.repeat(64), entries: [entry(1), entry(2, { waiting: true, pick: '' }), entry(3)] };
  const state: State = { ...whole({}), entries: [entry(6, { source: 'relayed', answers: '2', pick: 'West' }), entry(7, { flag: 'It costs a day.' }), entry(8, { source: 'owner', level: 1 })], archive, marks: [{ log: LEAD, id: '1', entryAt: entry(1).at, state: 'flagged', at: NOW }, { log: LEAD, id: '6', entryAt: entry(6).at, state: 'read', at: NOW }] };
  const { decisions } = await snapshotOf(state);
  const ids = (list: { id: string }[]) => list.map(one => one.id);
  assert.deepEqual([ids(decisions!.history), ids(decisions!.flagged)], [['8', '7', '6', '3', '2', '1'], ['1', '7']]);
  assert.deepEqual([decisions!.toReview!.entry.id, decisions!.toReview!.answer, decisions!.toReview!.place], ['2', undefined, 1]);
  assert.deepEqual(decisions!.toReview!.entry.answeredBy, { id: '6', pick: 'West' });
  assert.deepEqual(decisions!.history.filter(one => one.answeredBy).length, 1);
  assert.deepEqual(decisions!.counts, { toReview: 2, toReviewInAll: 2, history: 6, unread: 2, flagged: 2, flaggedInAll: 2, inAll: 6 });
  const found = (await snapshotOf(state, { search: 'har-7' })).decisions;
  assert.deepEqual(found!.counts, { toReview: 0, toReviewInAll: 2, history: 1, unread: 2, flagged: 1, flaggedInAll: 2, inAll: 6 });
  // The lead's own name is in each of its entries, for a search.
  assert.equal((await snapshotOf(state, { search: 'lead' })).decisions!.counts.history, 6);
});

// The mod keeps its own roster, and finds what `gh` said of each pull request in the snapshot (GRIM-443).
for (const [name, given] of Object.entries(STATES).filter(([, { cards = [] }]) => cards.some(one => one.pr || one.prs))) {
  test(`C70: the mod's pull requests and quick actions, found in the snapshot, are what gh answered for its own cards: ${name}`, async () => {
    const state = whole(given);
    const { cards, base, named } = state;
    const read = await polled(state);
    const view = checkView(plain(await snapshotOf(state))).view;
    const saidOf = pullsSaidBy(view);
    // A stack's entry is one of its own layers.
    const flat = (groups: Record<string, PrRow[]>) => plain(Object.values(groups).map(rows => rows.map(row => [row, ...(row.stack ?? [])].map(one => ({ ...one, stack: undefined })))));
    for (const hidden of [new Set(), new Set(cards.slice(0, 1).map(one => one.title)), new Set(cards.slice(1, 2).map(one => one.title))]) {
      const [found, answered] = [prRowsOf(cards, read.moves, saidOf), prRows(cards, base, NOW, read.moves, named, 'acme/harbour')];
      assert.deepEqual(flat(found), flat(answered));
    }
    for (const one of cards) {
      const first = cardPrs(one).findIndex(pr => pr.repo === undefined);
      const isMerge = view!.cards.find(({ title }) => title === one.title)!.quickAction?.action === 'merge';
      const quick = quickActionOf(one, (pr, k) => saidOf(one, pr, k), isMerge ? saidOf(one, cardPrs(one)[first], first)?.repo : undefined, read.moves);
      assert.deepEqual(quick, quickAction(one, { base, named, pinned: 'acme/harbour' }, read.moves), one.title);
    }
    assert.equal(view!.pullRequests.unavailable === true, state.isDown === true);
  });
}

const FAILING = {
  records: [record(1, { state: 'failed' }), record(2, { heartbeat: NOW - 10 * MINUTE }), record(3, { state: 'failed' }), record(4, { state: 'failed' })],
  cards: [card(1), card(2), card(3, { status: 'done' })],
};
// The mod keeps its own roster, and finds what is said of each card's session, and the members with no card, in the snapshot (GRIM-442).
for (const [name, given] of Object.entries({ ...STATES, 'members that failed or do not answer': FAILING })) {
  test(`C64: the mod finds each card and member in the snapshot with its word and group: ${name}`, async () => {
    const state = whole(given);
    const view = checkView(plain(await snapshotOf(state))).view;
    const said = sessionsSaidBy(view, state.cards);
    const placed = groupCards([...state.cards, ...said.members], said.moves);
    const drawn = (['working', 'finished'] as const).flatMap(group => placed[group].map(({ c }) => [drawnTitle((c as MemberRow).member?.name ?? c.title), (movedLook(c, said.moves) ?? statusOf(c.status))!.word, group]));
    const inOrder = (list: unknown[][]) => list.map(one => one.join(', ')).sort();
    assert.deepEqual(inOrder(drawn), inOrder(view!.cards.filter(({ word }) => word).map(({ title, word, group }) => [title, word, group])));
  });
}

test('C64: a status that the head chef wrote after the snapshot was made holds over what the snapshot says of that card', async () => {
  const view = checkView(plain(await snapshotOf(whole(FAILING)))).view;
  const { moves } = sessionsSaidBy(view, [card(1, { status: 'done' }), card(2)]);
  assert.deepEqual([moves.get('session-1'), moves.get('session-2')], [undefined, 'not answering']);
});

test("C100: the caps of a report's roster, log, marks and archive leave room in it for the 50 reports drawn", () => {
  // The room left is for the reports drawn on the Sessions tab: 50 of them, each a line of at most 300 characters.
  const room = MAX_STATE_BYTES - MAX_ROSTER_BYTES - MAX_LOG_BYTES - MAX_MARKS_BYTES - MAX_REPORTED_ARCHIVE_BYTES;
  assert.ok(room >= 50 * 1024, `${room} bytes are left`);
});
