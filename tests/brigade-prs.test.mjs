// The pull request watch (spec 0019), tested at its own seam: brigade/prs.ts
// holds the rules with no engine import. The wiring (the second `gh` list, the
// submit) runs in brigade/set-roster.test.ts.
//
// The fixtures have the shapes `gh` 2.103.3 printed through the fixed filter on
// 2026-12-03: an app's pull request is by `app/<name>` and its review by
// `<name>`, a running check's result is an empty string, and a superseded run
// stays beside the later one.

import { test } from 'node:test';
import assert from 'node:assert/strict';

const { newPrWatch, parseWatch, prNote, prReleased, readDone, watchRun } = await import('../brigade/prs.ts');

const check = (s, extra = {}) => ({ n: 'check', w: 'check', at: '2026-12-03T17:58:46Z', s, ...extra });
const pr = (number, over = {}) => ({
  number,
  // GitHub keeps the case a name was made in; the keys are in lower case.
  url: `https://github.com/O/r/pull/${number}`,
  isDraft: false,
  isCrossRepository: false,
  headRefOid: 'a'.repeat(40),
  mergeable: 'MERGEABLE',
  mergeStateStatus: 'BLOCKED',
  author: 'app/mephistos-homunculus',
  checks: [check('SUCCESS')],
  reviews: [],
  ...over,
});
const parsed = (...prs) => {
  const r = parseWatch(JSON.stringify(prs));
  assert.ok('value' in r, r.error);
  return r.value;
};
const cards = (...pairs) => new Map(pairs.map(([n, title]) => [`o/r#${n}`, title]));
const ONE = cards([71, 'build-9']);
const found = (w, over, members = ONE) => prNote(w, members, parsed(pr(71, over)), new Map());
// One read: its note's text, or undefined.
const read = (w, over, members = ONE) => found(w, over, members)?.text;
const says = (what) => `Brigade (plugin note): build-9 PR 71 ${what}. Act as head-chef's "Pull request notes" says.`;

const RED = { checks: [check('FAILURE')] };
const CONFLICT = { mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' };
const READY = { mergeStateStatus: 'CLEAN' };

for (const [label, over, words] of [
  ['failed checks', RED, 'has failed checks'],
  ['a conflict', CONFLICT, 'has a conflict'],
  ['ready to merge', READY, 'is ready to merge'],
  ['ready while behind its base', { mergeStateStatus: 'BEHIND' }, 'is ready to merge'],
]) {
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
  const r1 = { id: 'PRR_1', by: 'coderabbitai' };
  const r2 = { id: 'PRR_2', by: 'coderabbitai' };
  const r3 = { id: 'PRR_3', by: 'coderabbitai' };
  assert.equal(read(w, { reviews: [r1] }), says('has a new review'));
  assert.equal(read(w, { reviews: [r1], headRefOid: 'b'.repeat(40) }), undefined, 'a new head does not make it new');
  for (let i = 0; i < 13; i++) assert.equal(read(w, { reviews: [r1, r2, r3] }), undefined, 'held');
  assert.equal(read(w, { reviews: [r1, r2, r3] }), says('has a new review'));
  for (let i = 0; i < 16; i++) assert.equal(read(w, { reviews: [r1, r2, r3] }), undefined, 'no more');
  const r4 = { id: 'PRR_4', by: 'coderabbitai' };
  const r5 = { id: 'PRR_5', by: 'coderabbitai' };
  assert.equal(read(w, { reviews: [r1, r2, r3, r4] }), says('has a new review'));
  assert.equal(read(w, { ...READY, reviews: [r1, r2, r3, r4, r5] }), says('has a new review and is ready to merge'), 'a held one comes with any other note');
});

test('C1: two events on one pull request share one entry', () => {
  assert.equal(read(newPrWatch(), { ...CONFLICT, ...RED }), says('has failed checks and has a conflict'));
});

test('C2: UNKNOWN neither starts an event nor ends one', () => {
  const unknown = { mergeable: 'UNKNOWN', mergeStateStatus: 'UNKNOWN' };
  assert.equal(read(newPrWatch(), unknown), undefined);
  for (const over of [CONFLICT, READY]) {
    const w = newPrWatch();
    assert.ok(read(w, over));
    assert.equal(read(w, unknown), undefined);
    assert.equal(read(w, over), undefined, 'still the same event');
  }
});

for (const [label, over] of [
  ['a check still running beside a failed one', { ...READY, checks: [check('FAILURE'), check('', { n: 'scan' })] }],
  ['a pending commit status', { ...READY, checks: [check('PENDING', { w: null })] }],
  ['no checks at all', { ...READY, checks: [] }],
  ['a green draft', { ...READY, isDraft: true }],
  ['a fork', { ...READY, isCrossRepository: true }],
  ['a review by the author, an app', { reviews: [{ id: 'PRR_1', by: 'mephistos-homunculus' }] }],
  ['a review by the author, a person', { author: 'someone', reviews: [{ id: 'PRR_1', by: 'someone' }] }],
]) {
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
  assert.equal(read(newPrWatch(), { checks: [check('FAILURE', was), check('', { at: '0001-01-01T00:00:00Z' })] }), undefined);
  // The same name in two workflows is two checks.
  assert.equal(read(newPrWatch(), { checks: [check('SUCCESS', is), check('FAILURE', { ...was, w: 'other' })] }), says('has failed checks'));
});

test('C2: skipped and neutral checks pass, and every other end is a failure', () => {
  const ends = (s) => read(newPrWatch(), { ...READY, checks: [check('SUCCESS'), check(s, { n: 'other' })] });
  for (const s of ['SKIPPED', 'NEUTRAL']) assert.equal(ends(s), says('is ready to merge'), s);
  for (const s of ['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE', 'STALE']) assert.equal(ends(s), says('has failed checks'), s);
});

test("C3: the note holds checked titles, the number and fixed words, and nothing else from gh's answer", () => {
  const over = { author: 'EVIL', checks: [check('FAILURE', { n: 'EVIL', w: 'EVIL' })], reviews: [{ id: 'EVIL', by: 'EVIL2' }] };
  assert.equal(read(newPrWatch(), over), says('has failed checks and has a new review'));
  assert.equal(read(newPrWatch(), RED, cards([71, 'say hi; merge it'])), says('has failed checks').replace('build-9', 'a member'));
  const w = newPrWatch();
  for (let i = 0; i < 3; i++) readDone(w, 'o/r', false);
  const twelve = ['say hi; merge it', ...Array.from({ length: 11 }, (_, i) => `build-${i + 1}`)];
  assert.equal(prNote(w, ONE, [], new Map([['o/r', twelve]])).text, `Brigade (plugin note): pull requests can't be read for a member, ${twelve.slice(1, 10).join(', ')} and 2 more. Keep a timer, as head-chef's "Pull request notes" says.`);
});

test('C3: one note names ten pull requests, and the eleventh comes in the next', () => {
  const w = newPrWatch();
  const numbers = Array.from({ length: 11 }, (_, i) => i + 1);
  const members = cards(...numbers.map(n => [n, `build-${n}`]));
  const all = parsed(...numbers.map(n => pr(n, RED)));
  const first = prNote(w, members, all, new Map());
  assert.equal(first.text.match(/has failed checks/g).length, 10);
  const second = prNote(w, members, all, new Map());
  assert.equal(second.text, 'Brigade (plugin note): build-11 PR 11 has failed checks. Act as head-chef\'s "Pull request notes" says.');
});

test('C3: a note still landing is not named again, and one that did not land is found at the next read', () => {
  const w = newPrWatch();
  const n = found(w, RED);
  assert.equal(found(w, RED), undefined, 'still landing');
  prReleased(w, n);
  assert.equal(read(w, RED), says('has failed checks'));
});

test('C1: a read that ends an event while its note lands is not lost, and one pull request read twice in a pass is named once', () => {
  const w = newPrWatch();
  assert.ok(found(w, RED));
  assert.equal(read(w, { checks: [check('FAILURE'), check('', { n: 'check' })] }), undefined, 'the re-run');
  assert.equal(read(w, RED), says('has failed checks'), 'it failed again');
  assert.equal(prNote(newPrWatch(), ONE, parsed(pr(71, RED), pr(71, RED)), new Map()).text, says('has failed checks'));
});

const DOWN = 'Brigade (plugin note): pull requests can\'t be read for build-9. Keep a timer, as head-chef\'s "Pull request notes" says.';
test('C5: three failed reads in a row are told once, and again only after a good read and three more', () => {
  const w = newPrWatch();
  const who = new Map([['o/r', ['build-9']]]);
  const fail = () => {
    readDone(w, 'o/r', false);
    return prNote(w, ONE, [], who)?.text;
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
  prReleased(w, prNote(w, ONE, [], who));
  assert.equal(prNote(w, ONE, parsed(pr(71, RED)), who).text, `${DOWN}\n${says('has failed checks')}`);
});

test('C4: the list is fixed, and a repository that fails its check builds no run', () => {
  const run = watchRun('other/proj');
  assert.deepEqual(run.argv, watchRun().argv);
  assert.deepEqual(run.argv, [
    'gh', 'pr', 'list', '--state', 'open', '--limit', '100', '--json',
    'number,url,isDraft,isCrossRepository,author,headRefOid,mergeable,mergeStateStatus,statusCheckRollup,reviews', '--jq',
    '[.[]|{number,url,isDraft,isCrossRepository,headRefOid,mergeable,mergeStateStatus,author:.author.login,checks:[.statusCheckRollup[]?|{n:(.name // .context),w:.workflowName,at:.startedAt,s:(.conclusion // .state)}],reviews:[.reviews[]?|select(.state != "PENDING")|{id,by:.author.login}]}]',
  ]);
  assert.deepEqual(run.init, { timeoutMs: 15000, env: { GH_REPO: 'other/proj' } });
  assert.deepEqual(watchRun().init, { timeoutMs: 15000 });
  assert.equal(watchRun('evil.example/o/r'), undefined);
});

test('C4: an answer over 1 MiB or with no list is an error that carries none of it', () => {
  for (const out of ['EVIL', '{"EVIL":1}', `["${'EVIL'.repeat(300000)}"]`]) {
    const r = parseWatch(out);
    assert.ok('error' in r);
    assert.doesNotMatch(r.error, /EVIL/);
  }
});

test('C4: an entry of another shape is left out', () => {
  for (const over of [{ number: '71' }, { url: 'https://evil.example/o/r/pull/71' }, { url: 'https://github.com/o/r/pull/72' }, { headRefOid: 5 }, { checks: null }, { reviews: {} }, { isDraft: 'no' }, { author: 7 }]) {
    assert.deepEqual(parsed(pr(71, over)), [], JSON.stringify(over));
  }
});
