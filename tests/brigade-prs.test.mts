// The pull request watch (brigade-panel C14), tested at its own seam: brigade/prs.ts
// holds the rules with no engine import. The wiring (the reading in the snapshot, the
// lead's turns, the submit) runs in brigade/pane-watches.test.ts.
//
// The fixtures have the shape `entryOf` gives GitHub's answer, as it was on 2026-12-04: a running check has no result, and a superseded run stays beside the
// later one.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PrWatch } from '../brigade/prs.ts';

const { entryOf, formOf, isRoutineNote, mergedOf, newPrWatch, prNote, prReleased, readDone, watchedFrom, watchedOf } = await import('../brigade/prs.ts');

/** The fields of a check and of a review that a test sets. */
type CheckFields = Partial<Record<'n' | 'w' | 'at' | 's' | 'e' | 'a' | 'id' | 'r', unknown>>;
type ReviewFields = Partial<Record<'by' | 'state' | 'as' | 'oid' | 'at' | 'b' | 'body', unknown>>;
const check = (s: string | null, extra: CheckFields = {}) => ({ n: 'check', w: 'check', at: '2026-12-03T17:58:46Z', s, ...extra });
/** The fields of a pull request that a test sets. */
type PrFields = Partial<Record<'number' | 'url' | 'isDraft' | 'isCrossRepository' | 'headRefOid' | 'mergeable' | 'mergeStateStatus' | 'reviewDecision' | 'author' | 'base' | 'tip' | 'checks' | 'reviews' | 'merged', unknown>>;
/** The same fields with the values that GitHub's answer has, for the rows of a table: a row with another one would be left out and noted nothing. */
type PrRow = {
  number?: number; url?: string; isDraft?: boolean; isCrossRepository?: boolean; headRefOid?: string; mergeable?: string; mergeStateStatus?: string; reviewDecision?: string | null;
  author?: string | null; base?: string | null; tip?: string | null; checks?: ReturnType<typeof check>[]; reviews?: ReturnType<typeof review>[]; merged?: object[];
};
const pr = (number: number, over: PrFields = {}) => ({
  number,
  // GitHub keeps the case a name was made in; the keys are in lower case.
  url: `https://github.com/O/r/pull/${number}`,
  isDraft: false,
  isCrossRepository: false,
  headRefOid: 'a'.repeat(40),
  mergeable: 'MERGEABLE',
  mergeStateStatus: 'BLOCKED',
  reviewDecision: null,
  author: 'mephistos-homunculus',
  base: 'main',
  tip: '1'.repeat(40),
  checks: [check('SUCCESS')],
  reviews: [],
  ...over,
});
// Each goes through the form a lead's snapshot takes it in (GRIM-691), as JSON, so every rule here holds for a Claude Code lead's mod too.
const parsed = (...prs: object[]) => watchedOf(prs).map(one => {
  const { repo, ...form } = { repo: one.repo, ...formOf(one) };
  const back = watchedFrom(repo, JSON.parse(JSON.stringify(form)));
  // Whether its checks still run is the service's own, for a card (GRIM-840): the form leaves it out, and no note reads it.
  const { isChecking, ...rest } = one;
  assert.deepEqual(back, rest);
  return back;
});
const cards = (...pairs: [n: number, title: string][]) => new Map(pairs.map(([n, title]) => [`o/r#${n}`, title]));
const ONE = cards([71, 'build-9']);
const found = (w: PrWatch, over: PrFields, members = ONE, idle = true) => prNote(w, members, parsed(pr(71, over)), new Map(), idle);
// One read: its note's text, or undefined.
const read = (w: PrWatch, over: PrFields, members = ONE) => found(w, over, members)?.text;
const says = (what: string) => `Brigade (plugin note): build-9 PR 71 ${what}. Act as head-chef's "Pull request notes" says.`;

const RED = { checks: [check('FAILURE')] };
const CONFLICT = { mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' };
const READY = { mergeStateStatus: 'CLEAN' };
const BEHIND = { mergeStateStatus: 'BEHIND' };
const UNKNOWN = { mergeable: 'UNKNOWN', mergeStateStatus: 'UNKNOWN' };
const review = (id: string, over: ReviewFields = {}) => ({ id, by: 'coderabbitai', state: 'COMMENTED', as: 'NONE', ...over });

for (const [label, over, words] of [
  ['failed checks', RED, 'has failed checks'],
  ['a conflict', CONFLICT, 'has a conflict'],
  ['ready to merge', READY, 'is ready to merge'],
  ['green but behind its base', BEHIND, 'is green but behind its base'],
] satisfies [string, PrRow, string][]) {
  test(`C1: ${label} is noted once while it stands, again on a new head, and again after a read that ended it`, () => {
    const w = newPrWatch();
    assert.equal(read(w, over), says(words));
    assert.equal(read(w, over), undefined, 'not twice');
    assert.equal(read(w, { ...over, headRefOid: 'b'.repeat(40) }), says(words), 'a new head');
    assert.equal(read(w, { headRefOid: 'b'.repeat(40) }), undefined, 'it no longer stands');
    assert.equal(read(w, { ...over, headRefOid: 'b'.repeat(40) }), says(words), 'it stands again');
  });
}

test('C1: a review is noted once by its id, one there at the first read included, and later ones come together after 15 reads', () => {
  const w = newPrWatch();
  const r1 = review('PRR_1');
  const r2 = review('PRR_2');
  const r3 = review('PRR_3');
  assert.equal(read(w, { reviews: [r1] }), says('has a new review'));
  assert.equal(read(w, { reviews: [r1], headRefOid: 'b'.repeat(40) }), undefined, 'a new head does not make it new');
  for (let i = 0; i < 13; i++) assert.equal(read(w, { reviews: [r1, r2, r3] }), undefined, 'held');
  assert.equal(read(w, { reviews: [r1, r2, r3] }), says('has a new review'));
  for (let i = 0; i < 16; i++) assert.equal(read(w, { reviews: [r1, r2, r3] }), undefined, 'no more');
  const r4 = review('PRR_4');
  const r5 = review('PRR_5');
  assert.equal(read(w, { reviews: [r1, r2, r3, r4] }), says('has a new review'));
  assert.equal(read(w, { ...READY, reviews: [r1, r2, r3, r4, r5] }), says('has a new review and is ready to merge'), 'a held one comes with any other note');
});

test("C1: an approval is told from another review, and the repository owner's from anyone else's", () => {
  const owner = { by: 'someone', state: 'APPROVED', as: 'OWNER' };
  assert.equal(read(newPrWatch(), { reviews: [review('PRR_1', owner)] }), says("has an approval by the repository's owner"));
  for (const as of ['MEMBER', 'COLLABORATOR', 'CONTRIBUTOR', 'NONE', 'owner', null]) {
    assert.equal(read(newPrWatch(), { reviews: [review('PRR_1', { ...owner, as })] }), says("has an approval, not by the repository's owner"), String(as));
  }
  for (const state of ['COMMENTED', 'CHANGES_REQUESTED', 'DISMISSED', null]) {
    assert.equal(read(newPrWatch(), { reviews: [review('PRR_1', { ...owner, state })] }), says('has a new review'), String(state));
  }
  const all = [review('PRR_1'), review('PRR_2', owner), review('PRR_3', { state: 'APPROVED' }), review('PRR_4')];
  assert.equal(read(newPrWatch(), { ...READY, reviews: all }), says("has an approval by the repository's owner and has an approval, not by the repository's owner and has a new review and is ready to merge"));
});

test("C1: the owner's approval is not held after another review's note, and anyone else's is", () => {
  const w = newPrWatch();
  const first = review('PRR_1');
  const other = review('PRR_2', { state: 'APPROVED', as: 'MEMBER' });
  assert.ok(read(w, { reviews: [first] }));
  assert.equal(read(w, { reviews: [first, other] }), undefined);
  assert.equal(read(w, { reviews: [first, other, review('PRR_3', { state: 'APPROVED', as: 'OWNER' })] }), says("has an approval by the repository's owner and has an approval, not by the repository's owner"));
});

test('C1: two events on one pull request share one entry', () => {
  assert.equal(read(newPrWatch(), { ...CONFLICT, ...RED }), says('has failed checks and has a conflict'));
});

test('C2: UNKNOWN neither starts an event nor ends one', () => {
  assert.equal(read(newPrWatch(), UNKNOWN), undefined);
  for (const over of [CONFLICT, READY, BEHIND]) {
    const w = newPrWatch();
    assert.ok(read(w, over));
    assert.equal(read(w, UNKNOWN), undefined);
    assert.equal(read(w, over), undefined, 'still the same event');
  }
});

for (const [label, over] of [
  ['a check still running beside a failed one', { ...READY, checks: [check('FAILURE'), check(null, { n: 'scan' })] }],
  ['a pending commit status', { ...READY, checks: [check('PENDING', { w: null })] }],
  ['no checks at all', { ...READY, checks: [] }],
  ['a green draft', { ...READY, isDraft: true }],
  ['a green draft behind its base', { ...BEHIND, isDraft: true }],
  ['a fork', { ...READY, isCrossRepository: true }],
  ['a review by the author', { reviews: [review('PRR_1', { by: 'mephistos-homunculus' })] }],
] satisfies [string, PrRow][]) {
  test(`C2: no note for ${label}`, () => assert.equal(read(newPrWatch(), over), undefined));
}

test('C2: no note for a pull request no card carries', () => {
  assert.equal(read(newPrWatch(), RED, cards([72, 'build-9'])), undefined);
});

test('C2: only the run that started last counts for a check, and a run still going holds its check', () => {
  const was = { at: '2026-12-03T10:00:00Z' };
  const is = { at: '2026-12-03T11:00:00Z' };
  for (const old of ['CANCELLED', 'FAILURE']) {
    assert.equal(read(newPrWatch(), { ...READY, checks: [check('SUCCESS', is), check(old, was)] }), says('is ready to merge'), old);
  }
  assert.equal(read(newPrWatch(), { checks: [check('SUCCESS', was), check('FAILURE', is)] }), says('has failed checks'));
  // A queued run has no start time yet.
  assert.equal(read(newPrWatch(), { checks: [check('FAILURE', was), check(null, { at: null })] }), undefined);
  // The same name in two workflows is two checks.
  assert.equal(read(newPrWatch(), { checks: [check('SUCCESS', is), check('FAILURE', { ...was, w: 'other' })] }), says('has failed checks'));
});

test('C2: a cancelled check counts for nothing once its workflow has a newer run, and in the newest run it failed (GRIM-769)', () => {
  const ends = (...checks: object[]) => read(newPrWatch(), { ...READY, checks });
  // Its run was replaced before the job had its name, so no later check has this one.
  const cut = check('CANCELLED', { n: '${{ matrix.dir }}', r: 9 });
  assert.equal(ends(cut, check('SUCCESS', { r: 10 })), says('is ready to merge'));
  assert.equal(ends(check('SUCCESS', { r: 9 }), { ...cut, r: 10 }), says('has failed checks'), 'the newest run was cancelled');
  assert.equal(ends(cut, check('SUCCESS', { n: 'other', r: 9 })), says('has failed checks'), 'its run is the newest');
  assert.equal(ends(cut, check('SUCCESS', { w: 'other', r: 10 })), says('has failed checks'), "another workflow's run replaces none");
  assert.equal(ends({ ...cut, r: undefined }, check('SUCCESS', { r: 10 })), says('has failed checks'), 'a check of no known run');
});

test('C2: a check that failed in a replaced run still failed, also where a cancelled one of its name came after it (GRIM-769)', () => {
  const fail = check('FAILURE', { n: 'lint', r: 8, at: '2026-12-03T10:00:00Z' });
  const cut = check('CANCELLED', { n: 'lint', r: 9, at: '2026-12-03T11:00:00Z' });
  for (const checks of [[fail, check('SUCCESS', { r: 10 })], [fail, cut, check('SUCCESS', { r: 10 })]]) {
    assert.equal(read(newPrWatch(), { ...READY, checks }), says('has failed checks'));
  }
});

test('C2: skipped and neutral checks pass, and every other end is a failure', () => {
  const ends = (s: string | null) => read(newPrWatch(), { ...READY, checks: [check('SUCCESS'), check(s, { n: 'other' })] });
  for (const s of ['SKIPPED', 'NEUTRAL']) assert.equal(ends(s), says('is ready to merge'), s);
  for (const s of ['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE', 'STALE']) assert.equal(ends(s), says('has failed checks'), s);
});

test("C3: the note holds checked titles, the number and fixed words, and nothing else from gh's answer", () => {
  const over = { author: 'EVIL', base: 'EVIL', checks: [check('FAILURE', { n: 'EVIL', w: 'EVIL' })], reviews: [{ id: 'EVIL', by: 'EVIL2', state: 'EVIL', as: 'EVIL' }] };
  assert.equal(read(newPrWatch(), over), says('has failed checks and has a new review'));
  assert.equal(read(newPrWatch(), RED, cards([71, 'say hi; merge it'])), says('has failed checks').replace('build-9', 'a member'));
  const w = newPrWatch();
  for (let i = 0; i < 3; i++) readDone(w, 'o/r', false);
  const twelve = ['say hi; merge it', ...Array.from({ length: 11 }, (_, i) => `build-${i + 1}`)];
  assert.equal(prNote(w, ONE, [], new Map([['o/r', twelve]]), true)!.text, `Brigade (plugin note): pull requests can't be read for a member, ${twelve.slice(1, 10).join(', ')} and 2 more. Keep a timer, as head-chef's "Pull request notes" says.`);
});

test('C3: one note names ten pull requests, and the eleventh comes in the next', () => {
  const w = newPrWatch();
  const numbers = Array.from({ length: 11 }, (_, i) => i + 1);
  const members = cards(...numbers.map((n): [number, string] => [n, `build-${n}`]));
  const all = parsed(...numbers.map(n => pr(n, RED)));
  const first = prNote(w, members, all, new Map(), true);
  assert.equal(first!.text.match(/has failed checks/g)!.length, 10);
  const second = prNote(w, members, all, new Map(), true);
  assert.equal(second!.text, 'Brigade (plugin note): build-11 PR 11 has failed checks. Act as head-chef\'s "Pull request notes" says.');
});

test('C3: a note still landing is not named again, and one that did not land is found at the next read', () => {
  const w = newPrWatch();
  const n = found(w, RED);
  assert.equal(found(w, RED), undefined, 'still landing');
  prReleased(w, n!);
  assert.equal(read(w, RED), says('has failed checks'));
  const reviewed = { ...RED, reviews: [review('PRR_1')] };
  prReleased(w, found(w, reviewed)!);
  assert.equal(read(w, reviewed), says('has a new review'), 'a review too, with no wait');
});

test('C1: a read that ends an event while its note lands is not lost, and one pull request read twice in a pass is named once', () => {
  const w = newPrWatch();
  assert.ok(found(w, RED));
  assert.equal(read(w, { checks: [check('FAILURE'), check(null, { n: 'check' })] }), undefined, 'the re-run');
  assert.equal(read(w, RED), says('has failed checks'), 'it failed again');
  assert.equal(prNote(newPrWatch(), ONE, parsed(pr(71, RED), pr(71, RED)), new Map(), true)!.text, says('has failed checks'));
});

const DOWN = 'Brigade (plugin note): pull requests can\'t be read for build-9. Keep a timer, as head-chef\'s "Pull request notes" says.';
// Holds brigade-panel C15.
test('C5: three failed reads in a row are told once, and again only after a good read and three more', () => {
  const w = newPrWatch();
  const who = new Map([['o/r', ['build-9']]]);
  const fail = () => {
    readDone(w, 'o/r', false);
    return prNote(w, ONE, [], who, true)?.text;
  };
  assert.deepEqual([fail(), fail(), fail(), fail()], [undefined, undefined, DOWN, undefined]);
  readDone(w, 'o/r', true);
  assert.deepEqual([fail(), fail(), fail()], [undefined, undefined, DOWN]);
  who.set('o/r', ['build-9', 'build-10']);
  assert.equal(fail(), DOWN.replace('build-9', 'build-10'), 'a card that joins later is told too');
});

test('C5: a failed-read line that did not land is told at the next read, and can share a turn with an event', () => {
  const w = newPrWatch();
  const who = new Map([['x/y', ['build-9']]]);
  for (let i = 0; i < 3; i++) readDone(w, 'x/y', false);
  prReleased(w, prNote(w, ONE, [], who, true)!);
  assert.equal(prNote(w, ONE, parsed(pr(71, RED)), who, true)!.text, `${DOWN}\n${says('has failed checks')}`);
});

test('C4: an entry of another shape is left out', () => {
  for (const over of [{ number: '71' }, { url: 'https://evil.example/o/r/pull/71' }, { url: 'https://github.com/o/r/pull/72' }, { headRefOid: 5 }, { checks: null }, { reviews: {} }, { isDraft: 'no' }, { author: 7 }, { base: 7 }]) {
    assert.deepEqual(parsed(pr(71, over)), [], JSON.stringify(over));
  }
});

test('GRIM-455: GitHub\'s own answer gives the entry the rules read', () => {
  const run = (name: string, conclusion?: string | null, startedAt?: string) => ({ name, conclusion, startedAt, checkSuite: { app: { slug: 'github-actions' }, workflowRun: { event: 'pull_request', runNumber: 7, workflow: { name: 'ci' } } } });
  const review = (id: string, state: string, login: string, oid: string) => ({ id, state, authorAssociation: 'OWNER', author: { login }, commit: { oid } });
  const merged = mergedOf({ nodes: [{ statusCheckRollup: { contexts: { nodes: [run('x'), { context: 'old' }] } } }, { statusCheckRollup: null }] });
  assert.deepEqual(merged, [{ e: 'pull_request', a: 'github-actions' }, { e: undefined, a: undefined }]);
  assert.deepEqual(entryOf({
    number: 71, url: 'https://github.com/O/r/pull/71', isDraft: false, isCrossRepository: false, headRefOid: 'a', mergeable: 'MERGEABLE', mergeStateStatus: 'BLOCKED', reviewDecision: 'APPROVED',
    author: null, baseRefName: 'main', baseRef: { target: { oid: 'b' } },
    statusCheckRollup: { contexts: { nodes: [run('test', 'FAILURE', 't1'), run('test', null, 't2'), { context: 'ci/old', state: 'PENDING', createdAt: 't3' }] } },
    reviews: { nodes: [review('r1', 'APPROVED', 'carol', 'old'), review('r2', 'PENDING', 'carol', 'a')] },
  }, merged), {
    number: 71, url: 'https://github.com/O/r/pull/71', isDraft: false, isCrossRepository: false, headRefOid: 'a', mergeable: 'MERGEABLE', mergeStateStatus: 'BLOCKED', reviewDecision: 'APPROVED',
    author: '', base: 'main', tip: 'b',
    checks: [
      { n: 'test', w: 'ci', e: 'pull_request', r: 7, a: 'github-actions', at: 't1', s: 'FAILURE' }, { n: 'test', w: 'ci', e: 'pull_request', r: 7, a: 'github-actions', at: 't2', s: undefined },
      { n: 'ci/old', w: undefined, e: undefined, r: undefined, a: undefined, at: 't3', s: 'PENDING' },
    ],
    reviews: [{ id: 'r1', state: 'APPROVED', as: 'OWNER', by: 'carol', oid: 'old' }],
    merged,
  });
});

// --- a target branch that moves (C9) ---------------------------------------------

const MOVED = { tip: '2'.repeat(40) };
const moved = (what: string) => `Brigade (plugin note): the target branch moved for ${what}. A reminder, as head-chef's "Pull request notes" says.`;

// Holds brigade-panel C14.
test('C9: one move gives one reminder, with what each pull request is now, and its conflicts and waiting branches start no other note', () => {
  const w = newPrWatch();
  const members = cards([71, 'build-9'], [72, 'build-10'], [73, 'build-11'], [74, 'build-12'], [75, 'build-13']);
  const all = (...overs: PrFields[]) => prNote(w, members, parsed(...overs.map((o, i) => pr(71 + i, o))), new Map(), true)?.text;
  assert.equal(all({}, {}, {}, {}, {}), undefined, 'the first read only learns where the branch is');
  // GitHub still gives the old answer at the read that finds the move.
  assert.equal(all(...Array(5).fill({ ...MOVED, ...READY })), undefined, 'nothing yet');
  assert.equal(all({ ...MOVED, ...BEHIND }, { ...MOVED, ...UNKNOWN }, { ...MOVED, ...CONFLICT }, MOVED), undefined, 'GitHub is still working one out');
  const pushed = { ...MOVED, headRefOid: 'b'.repeat(40) };
  const now = [{ ...MOVED, ...BEHIND }, { ...MOVED, ...CONFLICT }, MOVED, pushed, { ...pushed, ...BEHIND, checks: [check(null)] }];
  assert.equal(all(...now), moved('build-10 PR 72 (conflict), build-9 PR 71 (green, behind), build-11 PR 73 (behind), build-12 PR 74, build-13 PR 75 (behind)'));
  for (let i = 0; i < 4; i++) assert.equal(all(...now), undefined, 'once');
});

test('C9: the reminder goes three reads after the move though GitHub never works it out', () => {
  const w = newPrWatch();
  read(w, {});
  const stuck = { ...MOVED, ...UNKNOWN };
  assert.deepEqual([read(w, stuck), read(w, stuck), read(w, stuck), read(w, stuck), read(w, stuck)], [undefined, undefined, undefined, moved('build-9 PR 71 (behind)'), undefined]);
});

test('C9: a second move before the reminder joins it, and one after it gives another', () => {
  const w = newPrWatch();
  const at = (c: string) => ({ tip: c.repeat(40) });
  read(w, {});
  assert.equal(read(w, at('2')), undefined);
  assert.equal(read(w, at('3')), undefined);
  assert.equal(read(w, at('3')), moved('build-9 PR 71 (behind)'));
  assert.equal(read(w, { ...at('3'), ...READY }), says('is ready to merge'));
  assert.equal(read(w, at('4')), undefined);
  assert.equal(read(w, { ...at('4'), ...READY }), moved('build-9 PR 71 (behind)'), 'the read that finds a move ends no event');
});

test('C9: one branch that GitHub is still working out holds no other', () => {
  const w = newPrWatch();
  const members = cards([71, 'build-9'], [72, 'build-10']);
  const all = (a: PrFields, b: PrFields) => prNote(w, members, parsed(pr(71, a), pr(72, { base: 'worktree-build-9', ...b })), new Map(), true)?.text;
  all({}, {});
  all(MOVED, MOVED);
  assert.equal(all(MOVED, { ...MOVED, ...UNKNOWN }), moved('build-9 PR 71 (behind)'));
  assert.equal(all(MOVED, MOVED), moved('build-10 PR 72 (behind)'));
});

test('C9: another target branch, and a target branch that is gone, are no move', () => {
  const w = newPrWatch();
  const other = { ...MOVED, base: 'release' };
  read(w, {});
  read(w, MOVED);
  for (let i = 0; i < 3; i++) assert.equal(read(w, other), undefined, 'a move of the old one is dropped too');
  assert.equal(read(w, { ...other, ...CONFLICT }), says('has a conflict'));
  for (let i = 0; i < 3; i++) assert.equal(read(w, { ...other, tip: null }), undefined);
});

test('C9: a failed check found while a move is untold is noted on its own, and ready to merge comes beside the reminder', () => {
  const w = newPrWatch();
  read(w, {});
  assert.equal(read(w, { ...MOVED, ...RED }), says('has failed checks'));
  assert.equal(read(w, { ...MOVED, ...READY }), `${moved('build-9 PR 71 (behind)')}\n${says('is ready to merge')}`);
});

// Holds brigade-panel C53.
test('GRIM-403: a reminder of moves alone, none in conflict, is routine; one with a conflict, a ready line or a failed read wakes', () => {
  const kinds: [lines: number, isRoutine: boolean][] = [];
  const note = (w: PrWatch, over: PrFields) => {
    const n = found(w, over);
    if (n) kinds.push([n.text.split('\n').length, isRoutineNote(n)]);
  };
  const w = newPrWatch();
  note(w, {});
  for (let i = 0; i < 4; i++) note(w, { ...MOVED, ...UNKNOWN });
  const v = newPrWatch();
  note(v, {});
  note(v, MOVED);
  note(v, { ...MOVED, ...CONFLICT });
  const r = newPrWatch();
  note(r, {});
  note(r, { ...MOVED, ...READY });
  note(r, { ...MOVED, ...READY });
  assert.deepEqual(kinds, [[1, true], [1, false], [2, false]]);
  const down = newPrWatch();
  for (let i = 0; i < 3; i++) readDone(down, 'o/r', false);
  const failed = prNote(down, ONE, [], new Map([['o/r', ['build-9']]]), true);
  assert.equal(isRoutineNote(failed!), false, 'a failed read wakes');
});

test('C9: the reminder names ten pull requests, those in conflict first, and counts the rest', () => {
  const w = newPrWatch();
  const numbers = Array.from({ length: 12 }, (_, i) => i + 1);
  const members = cards(...numbers.map((n): [number, string] => [n, `build-${n}`]));
  const all = (over: PrFields, last = over) => prNote(w, members, parsed(...numbers.map(n => pr(n, n === 12 ? last : over))), new Map(), true)?.text;
  all({});
  all(MOVED);
  const now: [PrFields, PrFields] = [MOVED, { ...MOVED, ...CONFLICT }];
  assert.equal(all(...now), moved(`build-12 PR 12 (conflict), ${numbers.slice(0, 9).map(n => `build-${n} PR ${n} (behind)`).join(', ')} and 2 more`));
  assert.equal(all(...now), undefined);
});

test('C3: a reminder that did not land is given again at the next read, its conflict with it', () => {
  const w = newPrWatch();
  read(w, {});
  read(w, MOVED);
  const now = { ...MOVED, ...CONFLICT };
  prReleased(w, found(w, now)!);
  assert.equal(read(w, now), moved('build-9 PR 71 (conflict)'));
  assert.equal(read(w, now), undefined);
});

// --- approved and green, but held (GRIM-555) ---------------------------------------

const HEAD = 'a'.repeat(40);
const approval = (id: string, over: ReviewFields = {}) => review(id, { by: 'mephistopheles4', state: 'APPROVED', as: 'OWNER', oid: HEAD, ...over });
const APPROVED = { reviews: [approval('PRR_A')] };
const DRAFT = { ...APPROVED, isDraft: true, mergeStateStatus: 'DRAFT' };
const HELD_DRAFT = 'is approved and green, but still a draft';
const HELD_BLOCKED = 'is approved and green, but GitHub blocks its merge';
const OWNER_APPROVED = "has an approval by the repository's owner";

// Holds brigade-panel C125.
test('GRIM-555 C1: an approved, green draft is noted once, last in its line, and the note wakes the lead', () => {
  const w = newPrWatch();
  const n = found(w, DRAFT);
  assert.equal(n!.text, says(`${OWNER_APPROVED} and ${HELD_DRAFT}`));
  assert.equal(isRoutineNote(n!), false);
  assert.equal(read(w, DRAFT), undefined, 'once');
  for (const as of ['MEMBER', 'COLLABORATOR']) {
    assert.equal(read(newPrWatch(), { ...DRAFT, reviews: [approval('PRR_A', { as })] }), says(`has an approval, not by the repository's owner and ${HELD_DRAFT}`), as);
  }
  // A draft's merge state says nothing of it.
  assert.equal(read(newPrWatch(), { ...DRAFT, mergeStateStatus: 'UNKNOWN' }), says(`${OWNER_APPROVED} and ${HELD_DRAFT}`));
  // A comment is no reviewer's latest word: the approval before it stands.
  assert.match(read(newPrWatch(), { ...DRAFT, reviews: [approval('PRR_A'), approval('PRR_B', { state: 'COMMENTED' })] })!, /but still a draft/);
});

// Holds brigade-panel C125.
test('GRIM-555 C2: an approved, green, blocked pull request is noted with its own words; clean or behind keep theirs; hooks or unstable get neither', () => {
  assert.equal(read(newPrWatch(), APPROVED), says(`${OWNER_APPROVED} and ${HELD_BLOCKED}`));
  assert.equal(read(newPrWatch(), { ...APPROVED, ...READY }), says(`${OWNER_APPROVED} and is ready to merge`));
  assert.equal(read(newPrWatch(), { ...APPROVED, ...BEHIND }), says(`${OWNER_APPROVED} and is green but behind its base`));
  for (const mergeStateStatus of ['HAS_HOOKS', 'UNSTABLE', 'UNKNOWN']) {
    assert.equal(read(newPrWatch(), { ...APPROVED, mergeStateStatus }), says(OWNER_APPROVED), mergeStateStatus);
  }
});

for (const [label, over] of [
  ['the approval is on an older head', { reviews: [approval('PRR_A', { oid: 'c'.repeat(40) })] }],
  ['the author approved', { reviews: [approval('PRR_A', { by: 'mephistos-homunculus' })] }],
  ['the approver is not an owner, member or collaborator', { reviews: [approval('PRR_A', { as: 'CONTRIBUTOR' })] }],
  ['the same reviewer approved and then asked for changes', { reviews: [approval('PRR_A'), approval('PRR_B', { state: 'CHANGES_REQUESTED' })] }],
  ['the approval was dismissed', { reviews: [approval('PRR_A'), approval('PRR_B', { state: 'DISMISSED' })] }],
  ['another reviewer asks for changes', { reviews: [approval('PRR_A'), approval('PRR_B', { by: 'someone', as: 'MEMBER', state: 'CHANGES_REQUESTED' })] }],
  ['a check failed', { ...RED }],
  ['a check is running', { checks: [check(null)] }],
  ['there are no checks', { checks: [] }],
  ['GitHub says it conflicts', { mergeable: 'CONFLICTING' }],
  ['GitHub has not worked out a conflict', { mergeable: 'UNKNOWN' }],
] satisfies [string, PrRow][]) {
  // Holds brigade-panel C125.
  test(`GRIM-555 C3: no held note when ${label}`, () => {
    const text = read(newPrWatch(), { ...DRAFT, ...over }) ?? '';
    assert.doesNotMatch(text, /is approved and green/);
  });
}

// Holds brigade-panel C125.
test('GRIM-555 C7: an approval on an older head counts while GitHub still says the pull request is approved', () => {
  const stale = { ...DRAFT, reviews: [approval('PRR_A', { oid: 'c'.repeat(40) })] };
  assert.equal(read(newPrWatch(), { ...stale, reviewDecision: 'APPROVED' }), says(`${OWNER_APPROVED} and ${HELD_DRAFT}`));
  assert.equal(read(newPrWatch(), { ...stale, isDraft: false, mergeStateStatus: 'BLOCKED', reviewDecision: 'APPROVED' }), says(`${OWNER_APPROVED} and ${HELD_BLOCKED}`));
  // GitHub's decision alone is no approval Brigade can name.
  assert.doesNotMatch(read(newPrWatch(), { ...DRAFT, reviews: [], reviewDecision: 'APPROVED' }) ?? '', /is approved and green/);
});

// Holds brigade-panel C125.
test('GRIM-555 C8: no held note when GitHub says a review is still required, or changes are asked for', () => {
  for (const reviewDecision of ['REVIEW_REQUIRED', 'CHANGES_REQUESTED']) {
    assert.equal(read(newPrWatch(), { ...DRAFT, reviewDecision }), says(OWNER_APPROVED), reviewDecision);
  }
});

// Holds brigade-panel C125.
test('GRIM-555 C4: a new head re-arms it, a held state that ends and comes back is noted again, and a target-branch move gives no held note while its reminder waits', () => {
  const w = newPrWatch();
  assert.ok(read(w, DRAFT));
  const pushed = { headRefOid: 'b'.repeat(40) };
  assert.equal(read(w, { ...DRAFT, ...pushed }), undefined, 'the approval is on the old head');
  assert.equal(read(w, { ...DRAFT, ...pushed, reviews: [approval('PRR_A'), approval('PRR_B', { oid: 'b'.repeat(40) })] }), says(`${OWNER_APPROVED} and ${HELD_DRAFT}`));
  const v = newPrWatch();
  assert.ok(read(v, DRAFT));
  assert.equal(read(v, { ...DRAFT, ...RED }), says('has failed checks'), 'it ended');
  assert.equal(read(v, DRAFT), says(HELD_DRAFT), 'it stands again');
  // While a move reminder waits on another pull request to the same branch, neither held form is said.
  for (const held of [DRAFT, APPROVED]) {
    const m = newPrWatch();
    const members = cards([71, 'build-9'], [72, 'build-10']);
    const both = (a: PrFields, b: PrFields) => prNote(m, members, parsed(pr(71, a), pr(72, b)), new Map(), true)?.text ?? '';
    both({ reviews: [approval('PRR_A')], ...UNKNOWN }, {});
    assert.doesNotMatch(both({ ...held, ...MOVED }, MOVED), /is approved and green/, 'the move read');
    assert.doesNotMatch(both({ ...held, ...MOVED }, { ...MOVED, ...UNKNOWN }), /is approved and green/, 'the move still waits');
  }
});


// --- a lead that is not idle (C10) -------------------------------------------------

// Holds brigade-panel C14.
test('C10: while the lead works nothing is told, and after it only what still stands', () => {
  const w = newPrWatch();
  const busy = (over: PrFields) => assert.equal(found(w, over, ONE, false), undefined);
  busy({ ...RED, reviews: [review('PRR_1')] });
  busy({ ...READY, reviews: [review('PRR_1')] });
  assert.equal(read(w, { ...READY, reviews: [review('PRR_1')] }), says('has a new review and is ready to merge'));
  busy(RED);
  assert.equal(read(w, {}), undefined, 'it ended before the lead was idle');
  // Merged: the open list has it no more.
  busy(RED);
  assert.equal(prNote(w, ONE, [], new Map(), true), undefined);
});

test('C10: moves while the lead works come as one reminder, true when it goes', () => {
  const w = newPrWatch();
  const at = (c: string, over?: PrFields) => ({ tip: c.repeat(40), ...over });
  read(w, {});
  for (const c of ['2', '2', '3', '4', '4']) assert.equal(found(w, at(c, CONFLICT), ONE, false), undefined);
  assert.equal(read(w, at('4', { headRefOid: 'b'.repeat(40) })), moved('build-9 PR 71'));
});

test("C10: a repository that can't be read is told once the lead is idle", () => {
  const w = newPrWatch();
  const who = new Map([['o/r', ['build-9']]]);
  for (let i = 0; i < 3; i++) readDone(w, 'o/r', false);
  assert.equal(prNote(w, ONE, [], who, false), undefined);
  assert.equal(prNote(w, ONE, [], who, true)!.text, DOWN);
});

// --- a head with no CI run (GRIM-565) ----------------------------------------------

const NO_RUN = 'has had no CI run for 5 minutes or more';
const IN_CONFLICT = `${NO_RUN}: it conflicts with its target branch`;
// What a repository's merged pull requests show, as { e: workflow event, a: app }. A commit status has neither.
const RUN = { e: 'pull_request', a: 'github-actions' };
const CODEQL = [{ e: 'dynamic', a: 'github-actions' }, { e: null, a: 'github-advanced-security' }];
const DEPLOY = { e: null, a: 'cloudflare-workers-and-pages' } satisfies CheckFields;
const STATUS = { e: null, a: null };
const MERGED = { merged: [...CODEQL, DEPLOY, RUN] };
// PR 933's shape in the-pact: no check at all, in conflict.
const PR_933 = { ...MERGED, ...CONFLICT, checks: [] };
// PR 1153's shape in grimoire: CodeQL's checks passed, and every pull_request workflow waits for approval.
const PR_1153 = { ...MERGED, checks: [...CODEQL, ...CODEQL].map((c, i) => check('SUCCESS', { ...c, n: `codeql-${i}` })) };
const NONE = { ...MERGED, checks: [] };
const HAS_RUN = { ...MERGED, checks: [check(null, RUN)] };
// The notes of so many reads of the same answer.
const reads = (w: PrWatch, over: PrFields, n: number) => Array.from({ length: n }, () => read(w, over));
const NOTHING = Array(6).fill(undefined);

// Holds brigade-panel C128.
test('GRIM-565 C1: a head with no CI run is noted at its seventh read and not before, once, a draft too, and the note wakes the lead', () => {
  for (const over of [NONE, { ...NONE, isDraft: true }]) {
    const w = newPrWatch();
    assert.deepEqual(reads(w, over, 6), NOTHING);
    const n = found(w, over);
    assert.equal(n!.text, says(NO_RUN));
    assert.equal(isRoutineNote(n!), false);
    assert.deepEqual(reads(w, over, 8), Array(8).fill(undefined), 'once');
    prReleased(w, n!);
    assert.equal(read(w, over), says(NO_RUN), 'one that did not land is found at the next read');
  }
  // Reads count while the lead works, and a pass that did not read it neither adds nor clears.
  const busy = newPrWatch();
  for (let i = 0; i < 5; i++) found(busy, NONE, ONE, false);
  prNote(busy, ONE, [], new Map(), true);
  assert.deepEqual(reads(busy, NONE, 2), [undefined, says(NO_RUN)]);
});

// Holds brigade-panel C128.
test('GRIM-565 C2: the note names the conflict only when GitHub says so, and a cause that changes on the same head gives no second note', () => {
  const w = newPrWatch();
  assert.deepEqual(reads(w, PR_933, 7), [says('has a conflict'), ...Array(5).fill(undefined), says(IN_CONFLICT)]);
  assert.equal(read(w, NONE), undefined, 'the conflict went');
  assert.equal(read(w, PR_933), says('has a conflict'), 'and came back: no second note of the run');
  assert.equal(reads(newPrWatch(), { ...NONE, ...UNKNOWN }, 7).at(-1), says(NO_RUN));
  const m = newPrWatch();
  reads(m, PR_933, 6);
  assert.equal(read(m, { ...PR_933, ...MOVED }), says(IN_CONFLICT), 'named at the read that finds a target-branch move too');
  // After failed checks and a conflict, and before review words.
  const v = newPrWatch();
  const busy = { ...PR_933, checks: [check('FAILURE', DEPLOY)], reviews: [review('PRR_1')] };
  for (let i = 0; i < 6; i++) found(v, busy, ONE, false);
  assert.equal(read(v, busy), says(`has failed checks and has a conflict and ${IN_CONFLICT} and has a new review`));
});

for (const [label, over] of [
  ['the merged pull requests have no check', { ...NONE, merged: [] }],
  ['the merged pull requests show no CI check', { ...NONE, merged: CODEQL }],
  ['the entry has no merged list', { checks: [] }],
  ['the run is queued', { ...MERGED, checks: [check(null, { ...RUN, at: null })] }],
  ['the run passed', { ...MERGED, checks: [check('SUCCESS', RUN)] }],
  ['the run was cancelled', { ...MERGED, checks: [check('CANCELLED', RUN)] }],
  ['the run was started by hand', { ...MERGED, checks: [check(null, { ...RUN, e: 'workflow_dispatch' })] }],
] satisfies [string, PrRow][]) {
  // Holds brigade-panel C128.
  test(`GRIM-565 C3: no note of a missing run when ${label}`, () => {
    for (const text of reads(newPrWatch(), over, 9)) assert.doesNotMatch(text ?? '', /no CI run/);
  });
}

// Holds brigade-panel C128.
test('GRIM-565 C4: a new head, or a read that finds a run, starts the count over and re-arms the note; a target-branch move does neither', () => {
  for (const between of [undefined, HAS_RUN]) {
    const next = between ? NONE : { ...NONE, headRefOid: 'b'.repeat(40) };
    for (const before of [6, 7]) {
      const w = newPrWatch();
      reads(w, NONE, before);
      if (between) read(w, between);
      assert.deepEqual(reads(w, next, 7), [...NOTHING, says(NO_RUN)]);
    }
  }
  const w = newPrWatch();
  reads(w, NONE, 6);
  assert.equal(read(w, { ...NONE, ...MOVED }), says(NO_RUN), 'the read that finds the move counts');
  assert.equal(read(w, { ...NONE, ...MOVED }), moved('build-9 PR 71 (behind)'), 'and the move does not re-arm it');
  assert.deepEqual(reads(w, { ...NONE, ...MOVED }, 8), Array(8).fill(undefined));
});

// Holds brigade-panel C128.
test('GRIM-565 C5: only a pull request run counts where merged pull requests show one, and elsewhere any CI check does', () => {
  const last = (merged: unknown, ...on: object[]) => reads(newPrWatch(), { merged, checks: on.map((c, i) => check('SUCCESS', { ...c, n: `c${i}` })) }, 7).at(-1);
  assert.equal(reads(newPrWatch(), PR_1153, 7).at(-1), says(NO_RUN), "PR 1153's shape");
  for (const other of [DEPLOY, STATUS, { ...RUN, e: 'push' }]) {
    assert.equal(last(MERGED.merged, other), says(NO_RUN), `beside a pull request run: ${JSON.stringify(other)}`);
    assert.equal(last([...CODEQL, DEPLOY, { ...RUN, e: 'push' }], other), undefined, `with none: ${JSON.stringify(other)}`);
  }
  assert.equal(last([STATUS]), says(NO_RUN), 'a repository whose CI reports commit statuses');
  assert.equal(last([DEPLOY], ...CODEQL), says(NO_RUN));
});

// Holds brigade-panel C128.
test('GRIM-565 C6: a head with no CI run is not called green, and is still ready to merge when GitHub says so', () => {
  assert.equal(read(newPrWatch(), { ...PR_1153, ...BEHIND }), undefined);
  for (const over of [DRAFT, APPROVED]) assert.equal(read(newPrWatch(), { ...PR_1153, ...over }), says(OWNER_APPROVED));
  assert.equal(read(newPrWatch(), { ...PR_1153, ...READY }), says('is ready to merge'));
  // With its run, each is said as before.
  const ran = { ...MERGED, checks: [check('SUCCESS', RUN)] };
  assert.equal(read(newPrWatch(), { ...ran, ...BEHIND }), says('is green but behind its base'));
  assert.equal(read(newPrWatch(), { ...ran, ...DRAFT }), says(`${OWNER_APPROVED} and ${HELD_DRAFT}`));
});

test('GRIM-691: the form of a pull request has only what the rules read, and its 30 newest reviews with the newest approval among them', () => {
  const [one] = watchedOf([{ ...pr(71, { ...RED, reviews: Array.from({ length: 40 }, (_, i) => review(`r${i}`, { body: 'EVIL' })) }), title: 'EVIL' }]);
  const form = formOf(one!);
  assert.doesNotMatch(JSON.stringify(form), /EVIL|coderabbitai|mephistos/);
  assert.deepEqual(form.reviews.map(({ id }) => id), Array.from({ length: 30 }, (_, i) => `r${i + 10}`));
  // Thirty reviews by others after an approval don't push it out.
  const [approved] = watchedOf([pr(71, { ...RED, reviews: [review('r0', { by: 'someone', state: 'APPROVED', as: 'OWNER' }), ...Array.from({ length: 40 }, (_, i) => review(`r${i + 1}`))] })]);
  assert.deepEqual(formOf(approved!).reviews.map(({ id }) => id), ['r0', ...Array.from({ length: 29 }, (_, i) => `r${i + 12}`)]);
  assert.deepEqual(Object.keys(form), ['number', 'head', 'base', 'behind', 'stands', 'unknown', 'reviews']);
});

test('GRIM-691: a note never holds a word of the form that this version does not know', () => {
  const back = watchedFrom('o/r', { number: 71, head: 'a', behind: false, stands: ['EVIL', 'has a conflict'], unknown: ['EVIL'], reviews: [{ id: 'r1', kind: 'EVIL' }] });
  const text = prNote(newPrWatch(), ONE, [back], new Map(), true)!.text;
  assert.equal(text, says('has a conflict and has a new review'));
});
