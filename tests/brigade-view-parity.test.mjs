// What the Claude Code pane works out today from its own reads, beside what the view snapshot says
// of the same lead (docs/adr/0074-every-brigade-adapter-reads-one-snapshot.md;
// docs/spec/brigade-panel/04-claims.md, C70). The pane switches to the snapshot one tab at a time
// (GRIM-442, GRIM-443, GRIM-444), each only while its test here passes, and that change removes the tab's part here.
// Not compared here, so that the switch of their tab compares them: what waits on the owner beside to-dos,
// a member's context and burn, the pane's own drawing in brigade/register.tsx, and usage.
//
// Each state is given to both the way it reaches them: the members as the service's records on disk,
// and the rest as the mod holds it, which the service gets through `stateOf` and the seat.
// `paneOf` makes the calls that brigade/register.tsx makes when it draws.

import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const { liveOf, memberCards, memberOf, memberWord, readMembers, scopedMembers } = await import('../brigade/dispatch.ts');
const { flaggedRows, historyRows, markAllSet, markKey, mergeMarks, reviewCards, searchWords, withLeadFlags } = await import('../brigade/decisions.ts');
const { groupCards, cardPrs, movedLook, movesFrom, prAnswer, prRepo, prRows, statusOf, waitingCount } = await import('../brigade/view.ts');
const { quickAction } = await import('../brigade/quick.ts');
const { linearLabel, linearSlug, linearUrl, linkLabel, linkUrl, oneLine, parseLinear, parseLink, parsePlainLink } = await import('../brigade/roster.ts');
const { stateOf } = await import('../brigade/browser-panel.ts');
const { sessionsView } = await import('../brigade/view-model.mjs');
const { openFiles } = await import('../brigade/service/files.ts');
const { membersOfLead } = await import('../brigade/service/leadership.ts');
const { openSeats } = await import('../brigade/service/seats.ts');
const { viewOf } = await import('../brigade/service/panel-view.ts');
const { openSnapshots } = await import('../brigade/service/snapshot.ts');

const LEAD = '0a1b2c3d-0000-4000-8000-00000000000a';
const CONNECTION = 'c-00000000000000aa';
const CONFIG = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude');
const NOW = Date.now();
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const folders = [];
after(() => folders.forEach(folder => rmSync(folder, { recursive: true, force: true })));

// --- the states ---

const id = n => String(n).padStart(32, '0');
const record = (n, more = {}) => ({
  id: id(n), name: `session-${n}`, harness: 'codex', repository: 'acme/harbour', worktree: `/srv/crane/${n}`, issue: `HAR-${n}`, starter: CONNECTION, lead: CONNECTION,
  leadGone: false, depth: 1, child: { pid: 7, startedAt: 1, program: 'codex' }, state: 'working', stateAt: NOW - n * MINUTE, heartbeat: NOW, answered: [], ...more,
});
const card = (n, more = {}) => ({ title: `session-${n}`, work: `Work of ${n}`, settings: 'claude-opus-5-5 · high', status: 'working', since: NOW - n * MINUTE, ...more });
const pull = (number, more = {}) => ({ number, title: `Pull ${number}`, state: 'open', additions: 10, deletions: 2, updatedAt: NOW - MINUTE, repo: 'acme/harbour', ...more });
const entry = (n, more = {}) => ({ id: String(n), at: NOW - 1000 * MINUTE + n * 1000, level: 2, source: 'lead', waiting: false, work: `HAR-${n}`, question: `Which berth for ${n}?`, options: ['East', 'West'], pick: 'East', why: 'It is free.', undo: 'Move it.', revisit: '', answers: '', ...more });
const mark = (one, state) => ({ log: LEAD, id: one.id, entryAt: one.at, state, at: NOW });
const numbers = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const by = rows => new Map(rows.map(row => [row.number, row]));

const entries = [entry(1), entry(2, { flag: 'It costs a day.' }), entry(3, { source: 'owner', level: 1 }), entry(4, { waiting: true, pick: '' }), entry(5, { source: 'relayed', answers: '4', pick: 'West' }), entry(6)];

const STATES = {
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
  'no answer from gh': { cards: [card(1, { pr: '11', prState: 'open' }), card(2, { pr: '12', prState: 'merged' })], isDown: true },
};

const whole = state => ({ records: [], cards: [], todos: [], done: [], ticking: [], base: new Map(), named: new Map(), entries: undefined, marks: [], level: { level: 1, at: undefined, goal: undefined }, isDown: false, ...state });

// --- the pane's own way ---

const kindOf = stat => (stat.isDirectory() ? 'dir' : 'file');
const io = {
  stat: async path => ({ kind: kindOf(statSync(path)), size: statSync(path).size, isLink: false, realPath: realpathSync(path) }),
  list: async path => readdirSync(path).map(name => ({ name, kind: kindOf(statSync(join(path, name))), isLink: false, size: statSync(join(path, name)).size, mtimeMs: statSync(join(path, name)).mtimeMs })),
  read: async path => readFileSync(path, 'utf8'),
};

/** The members as the mod's poll has them, and the moves it takes from them. */
async function polled({ records, cards }) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'view-parity-')));
  folders.push(folder);
  const files = openFiles(folder);
  for (const one of records) assert.ok(files.save(one));
  const read = records.length === 0 ? { members: [], complete: true } : await readMembers(join(folder, 'records'), io, new Map());
  assert.equal(read.complete, true);
  const own = new Set(membersOfLead(records, { connection: CONNECTION, now: NOW }).map(one => one.id));
  const members = scopedMembers(cards, read.members, own, NOW);
  const moves = movesFrom(cards.flatMap(one => { const said = liveOf(one, members, NOW); return said ? [{ name: one.title, ...said }] : []; }));
  return { folder, members, moves };
}

const logOf = ({ entries }) => (entries === undefined ? null : { kind: 'decisions', v: 1, next: entries.length + 1, project: null, entries });

function paneOf(state, { members, moves }, { search = '', pages = 1 } = {}) {
  const { cards, todos, done, ticking, base, named, level } = state;
  const all = [...cards, ...memberCards(cards, members, NOW)];
  const placed = groupCards(all, new Set(), moves, new Set());
  const view = sessionsView({
    surface: 'desktop',
    rows: ['working', 'finished'].flatMap(group => placed[group].map(({ c }) => ({ item: c, word: (movedLook(c, moves) ?? statusOf(c.status))?.word, group }))),
    todos: todos.map(todo => ({ done: waitingCount([todo], done, ticking) === 0 })),
    requests: 0,
    hidden: 0,
  });
  const logs = logOf(state) ? [{ sid: LEAD, writer: '', log: logOf(state) }] : [];
  const states = withLeadFlags(mergeMarks([{ kind: 'marks', v: 1, marks: state.marks }], NOW), logs, LEAD);
  const words = searchWords(search);
  const queue = reviewCards(logs, LEAD, states, new Set(), words);
  const history = historyRows(logs, words, pages);
  const markAll = markAllSet(reviewCards(logs, LEAD, states, new Set(), []).cards);
  const row = ({ entry }) => ({ ...entry, mark: states.get(markKey(LEAD, entry.id, entry.at)) });
  const pr = ({ number, state, title, detail, href, review }) => ({ number, state, title, ...detail, url: href, review });
  const label = link => {
    const [github, linear] = [parseLink(link), parseLinear(link)];
    return github ? linkLabel(github) : linear ? linearLabel(linear) : parsePlainLink(link)?.label;
  };
  const url = link => {
    const [github, linear] = [parseLink(link), parseLinear(link)];
    return github ? linkUrl(github) : linear ? linearUrl(linear, linearSlug(process.env.GRIMOIRE_LINEAR_SLUG)) : parsePlainLink(link)?.url;
  };
  return {
    sessions: {
      waiting: view.groups[0].count,
      groups: view.groups.slice(1).map(({ key, rows }) => [key, rows.map(({ item, word }) => {
        const member = 'member' in item ? item.member : memberOf(item, members, NOW);
        return {
          title: 'member' in item ? item.member.name : item.title, work: 'member' in item ? (item.member.issue ?? '') : oneLine(item.work, 300), word,
          settings: item.settings, since: 'member' in item ? item.member.stateAt : item.since, member: member?.id, state: member && memberWord(member, NOW), isLeft: member?.leadGone === true,
          quick: 'member' in item ? undefined : quickAction(item, { base, named, pinned: 'acme/harbour' }, moves),
        };
      })]),
      todos: todos.filter(({ id }) => !done.includes(id)).map(({ id, text, session, link }) => ({ id, text, session, label: label(link), url: url(link), isTicking: ticking.some(({ name }) => name === id) })),
    },
    pulls: { ...Object.fromEntries(Object.entries(prRows(cards, new Set(), base, NOW, moves, named, new Set(), 'acme/harbour')).map(([group, rows]) => [group, rows.map(one => ({ ...pr(one), stack: one.stack?.map(pr) }))])), isDown: state.isDown,
      ofCards: cards.map(one => [one.title, cardPrs(one).map(p => { const answer = prAnswer(p, base, named); return [p.pr, prRepo(p, answer, 'acme/harbour'), answer?.title ?? one.title, answer?.review]; })]) },
    decisions: {
      toReview: queue.head && [row(queue.head), queue.answer && row(queue.answer), queue.n, queue.total], flagged: flaggedRows(logs, states, words).map(row),
      history: history.rows.map(row), more: history.more, total: history.total, markAll: [markAll.n, markAll.hash],
    },
    level: { level: level.level, goal: level.goal },
  };
}

// --- the same, out of the snapshot ---

async function snapshotOf(state, { folder, moves }, { search, pages } = {}) {
  const who = { connection: CONNECTION, isOpen: true };
  const members = { of: (connection, conversation, cards) => membersOfLead(state.records, { connection, conversation, cards, now: NOW }), figures: () => undefined };
  const seats = openSeats({ folder, leads: { callerOf: () => undefined }, members, web: { canOpen: () => true, isOpen: () => true, open: async () => 'opened' } });
  const ask = async browser => JSON.parse((await seats.call(who, { config: CONFIG, browser }, new AbortController().signal, undefined)).text);
  const { seat } = await ask({ open: { session: LEAD } });
  const { cards, todos, done, ticking, level, base, named, isDown } = state;
  // As JSON, which is how it crosses to the service.
  const told = JSON.parse(JSON.stringify(stateOf({ sid: LEAD, name: 'lead', roster: { cards, todos }, ticking, done, level, log: logOf(state), marks: [{ kind: 'marks', v: 1, marks: state.marks }], moves, base, named, pinned: 'acme/harbour', isDown })));
  assert.deepEqual(await ask({ seat, state: told }), {});
  const { sources } = seats.of(LEAD);
  const gathered = viewOf({ ...sources, usage: { plans: () => [] } }, CONNECTION, LEAD, { search, historyPages: pages }, false);
  seats.over();
  const failed = (what, problem) => assert.fail(`${what}: ${problem.message}`);
  return openSnapshots(failed).seal('c'.repeat(32), 'page', { ...gathered, requests: [], ownerList: [] });
}

/** What a surface draws of a snapshot, in the form of `paneOf`. */
function drawnFrom(state, { cards, todos, requests, ownerList, pullRequests: { unavailable, ...pulls }, decisions, autonomy, header }) {
  assert.deepEqual(header.errors, {});
  const view = sessionsView({ surface: 'desktop', rows: cards.filter(({ word }) => word).map(item => ({ item, word: item.word, group: item.group })), todos: todos.map(({ isDone, tickedAt }) => ({ done: isDone, ticked: tickedAt !== undefined })), requests: requests.length + ownerList.length });
  const row = ({ key, levelName, ...entry }) => ({ ...entry, mark: entry.mark });
  return {
    sessions: {
      waiting: view.groups[0].count,
      groups: view.groups.slice(1).map(({ key, rows }) => [key, rows.map(({ item: { title, work, settings, since, member, quickAction: quick }, word }) => ({ title, work, word, settings, since, member: member?.id, state: member?.state, isLeft: member?.leadGone === true, quick: quick && { action: quick.action, label: quick.label, line: quick.line } }))]),
      todos: todos.filter(({ isDone }) => !isDone).map(({ id, text, session, label, url, tickedAt }) => ({ id, text, session, label, url, isTicking: tickedAt !== undefined })),
    },
    pulls: { ...pulls, isDown: unavailable === true,
      ofCards: cards.filter(one => state.cards.some(({ title }) => title === one.title)).map(one => [one.title, (one.pulls ?? []).map(({ number, repo }) => {
        const row = Object.values(pulls).flat().flatMap(entry => entry.stack ?? [entry]).find(entry => entry.cardTitle === one.title && entry.number === number && (repo === undefined || entry.repo === repo));
        return [number, row?.repo, row?.title, row?.review];
      })]) },
    decisions: {
      toReview: decisions.toReview ? [row(decisions.toReview.entry), decisions.toReview.answer && row(decisions.toReview.answer), decisions.toReview.place, decisions.counts.toReview] : undefined, flagged: decisions.flagged.map(row),
      history: decisions.history.map(row), more: decisions.hasMoreHistory, total: decisions.counts.history, markAll: [decisions.markAllCount, decisions.markAllDigest],
    },
    level: { level: autonomy.level, goal: autonomy.goal },
  };
}

/** The same value with no field that is undefined, as JSON has none. */
const plain = value => JSON.parse(JSON.stringify(value));

for (const [name, given] of Object.entries(STATES)) {
  for (const [tab, parts] of Object.entries({ Sessions: ['sessions'], 'Pull requests': ['pulls'], 'Decisions and the level': ['decisions', 'level'] })) {
    test(`C70: ${tab} has the same from the snapshot as from the pane's own reads: ${name}`, async () => {
      const state = whole(given);
      const read = await polled(state);
      for (const wanted of [{}, ...(tab.startsWith('Decisions') ? [{ search: 'har-3' }, { pages: 2 }] : [])]) {
        const [own, snapshot] = [paneOf(state, read, wanted), drawnFrom(state, await snapshotOf(state, read, wanted))];
        for (const part of parts) assert.deepEqual(plain(snapshot[part]), plain(own[part]), part);
      }
    });
  }
}

test('C70: what the pane draws of a failed member or one not answering changes with its switch (GRIM-442), and nothing else of it does', async () => {
  const state = whole({
    records: [record(1, { state: 'failed' }), record(2, { heartbeat: NOW - 10 * MINUTE }), record(3, { state: 'failed' }), record(4, { state: 'failed' })],
    cards: [card(1), card(2), card(3, { status: 'done' })],
  });
  const read = await polled(state);
  const rows = ({ sessions }) => sessions.groups.flatMap(([group, list]) => list.map(({ word, ...rest }) => [`${rest.title}: ${word}, ${group}`, rest]));
  const [own, snapshot] = [rows(paneOf(state, read)), rows(drawnFrom(state, await snapshotOf(state, read)))];
  assert.deepEqual(own.map(([look]) => look), ['session-1: working, working', 'session-2: working, working', 'session-3: done, finished', 'session-4: stopped, finished']);
  assert.deepEqual(snapshot.map(([look]) => look), ['session-1: failed, working', 'session-2: not answering, working', 'session-4: failed, working', 'session-3: done, finished']);
  const inOrder = list => plain(list.map(([, rest]) => rest).sort((a, b) => a.title.localeCompare(b.title)));
  assert.deepEqual(inOrder(snapshot), inOrder(own));
});
