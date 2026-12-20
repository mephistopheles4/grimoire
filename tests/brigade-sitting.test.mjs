// The sitting note (GRIM-556), tested at its own seam: brigade/sitting.ts holds
// the rules with no engine import. The wiring runs in brigade/set-roster.test.ts
// (the Claude Code mod) and brigade/service/wakes.test.mjs (Antigravity and Codex).

import { test } from 'node:test';
import assert from 'node:assert/strict';

const { SITTING_MS, newSitting, sittingCheck, landed, released, cardSeats } = await import('../brigade/sitting.ts');
const { newWatch } = await import('../brigade/quiet.ts');

const GAP = 60000;
const seat = (key, extra = {}) => ({ key, title: key, idle: true, at: 1000, ...extra });
// One check whose note lands: the text, or undefined.
const check = (s, seats, now, ms = SITTING_MS) => {
  const f = sittingCheck(s, seats, now, ms, GAP);
  if (f === undefined) return undefined;
  landed(s, f);
  return f.text;
};

test('C126: a member idle 20 minutes with no send since gives one waking note, and only once a spell', () => {
  const s = newSitting();
  const seats = [seat('build-1')];
  assert.equal(check(s, seats, 1000 + SITTING_MS - 1), undefined, 'not before 20 minutes');
  assert.equal(
    check(s, seats, 1000 + SITTING_MS),
    'Brigade (plugin note): build-1 has sat idle 20 minutes since its last turn. Give it its next item, or stop it, as head-chef\'s "Sending and idle notices" says.',
  );
  assert.equal(check(s, seats, 1000 + SITTING_MS * 5), undefined, 'not twice in one spell');
});

test('C126: the member working again, or a send, ends the spell; a new spell is noted after its own wait', () => {
  const s = newSitting();
  assert.ok(check(s, [seat('build-1')], 1000 + SITTING_MS));
  // It worked, then went idle again at 5000000.
  assert.equal(check(s, [seat('build-1', { idle: false })], 4000000), undefined);
  assert.equal(check(s, [seat('build-1', { at: 5000000 })], 5000000 + SITTING_MS - 1), undefined);
  assert.ok(check(s, [seat('build-1', { at: 5000000 })], 5000000 + SITTING_MS), 'the new spell is noted');
  // A send at or after the spell start ends it.
  const t = newSitting();
  assert.equal(check(t, [seat('build-2', { sent: 1000 })], 1000 + SITTING_MS), undefined);
  assert.ok(check(t, [seat('build-3', { sent: 999 })], 1000 + SITTING_MS), 'a send before the spell does not end it');
});

test('C126: a row with no time starts its spell at the first check that saw it idle, and again after it works', () => {
  const s = newSitting();
  const seats = [seat('build-1', { at: undefined })];
  assert.equal(check(s, seats, 7000), undefined);
  assert.equal(check(s, seats, 7000 + SITTING_MS - 1), undefined);
  assert.ok(check(s, seats, 7000 + SITTING_MS));
  // It works, then goes idle again: the new spell starts at the check that sees it.
  assert.equal(check(s, [seat('build-1', { at: undefined, idle: false })], 3000000), undefined);
  assert.equal(check(s, seats, 4000000), undefined);
  assert.equal(check(s, seats, 4000000 + SITTING_MS - 1), undefined);
  assert.ok(check(s, seats, 4000000 + SITTING_MS));
});

test('C126: a dropped note is released and found again; notes keep their gap; a pending one is not named twice', () => {
  const s = newSitting();
  const now = 1000 + SITTING_MS;
  const f = sittingCheck(s, [seat('build-1')], now, SITTING_MS, GAP);
  assert.ok(f);
  assert.equal(sittingCheck(s, [seat('build-1')], now + GAP, SITTING_MS, GAP), undefined, 'pending: not named again');
  released(s, f);
  assert.equal(sittingCheck(s, [seat('build-1')], now + GAP - 1, SITTING_MS, GAP), undefined, 'the gap holds');
  assert.ok(sittingCheck(s, [seat('build-1')], now + GAP, SITTING_MS, GAP), 'found again after the gap');
});

test('C126: the note names checked titles, member ids in their shape, at most ten, and counts the rest', () => {
  const s = newSitting();
  const id = 'a'.repeat(32);
  const seats = [
    seat('build-1', { id }),
    seat('bad\ntitle'),
    ...Array.from({ length: 10 }, (_, i) => seat(`m-${i}`)),
  ];
  const text = check(s, seats, 1000 + SITTING_MS);
  assert.match(text, new RegExp(`^Brigade \\(plugin note\\): build-1 \\(member ${id}\\), m-0, .*m-8 and 2 more have sat idle 20 minutes since their last turn\\. Give each its next item, or stop it, as head-chef's "Sending and idle notices" says\\.$`));
  assert.doesNotMatch(text, /bad/);
  const f = sittingCheck(newSitting(), [seat('build-1')], 1000 + SITTING_MS, SITTING_MS, GAP);
  assert.equal(f.routine, false, 'it wakes');
});

// --- the Claude Code mod's seats, from the quiet watch's cards and rows ------

const card = (title, extra = {}) => ({ title, work: 'w', settings: 's', status: 'working', ...extra });
const member = (id, name, state, stateAt) => ({ id, name, state, stateAt, heartbeat: stateAt, lead: 'l', host: 'codex' });

test('C126: the mod reads a service member\'s own state: a done or failed record is not idle, an unreached one and a stopped card are left out', () => {
  const w = newWatch();
  const id1 = '1'.repeat(32);
  const id2 = '2'.repeat(32);
  const id3 = '3'.repeat(32);
  const id4 = '4'.repeat(32);
  const id5 = '5'.repeat(32);
  const cards = [card('a', { bgId: id1 }), card('b', { bgId: id2 }), card('c', { bgId: id3, status: 'stopped' }), card('d', { status: 'done' }), card('e', { bgId: id4 }), card('f', { bgId: id5 })];
  // The watch's rows fold done into idle; the record says otherwise.
  const rows = new Map([
    ['a', [{ name: 'a', status: 'idle', updatedAt: 10 }]],
    ['b', [{ name: 'b', status: 'idle', updatedAt: 20 }]],
    ['c', [{ name: 'c', status: 'idle', updatedAt: 30 }]],
    ['d', [{ name: 'd', status: 'idle', updatedAt: 40 }]],
    ['e', [{ name: 'e', status: 'idle', updatedAt: 50 }]],
    ['f', [{ name: 'f', status: '?' }]],
  ]);
  w.fromRecord = new Set(['a', 'b', 'c', 'e', 'f']);
  w.ids = new Map([['a', id1], ['b', id2], ['c', id3], ['e', id4], ['f', id5]]);
  w.sent.set('a', 9); // recordRows' own stamp, just before stateAt
  const members = [member(id1, 'a', 'idle', 10), member(id2, 'b', 'done', 20), member(id3, 'c', 'idle', 30), member(id4, 'e', 'failed', 50), member(id5, 'f', 'idle', 60)];
  const seats = cardSeats(w, cards, rows, members, 100);
  assert.deepEqual(seats.map(x => [x.key, x.idle, x.at, x.id]), [['a', true, 10, id1], ['b', false, 20, id2], ['d', true, 40, undefined], ['e', false, 50, id4]]);
  // The stamp just before stateAt does not end the spell.
  assert.ok(check(newSitting(), seats, 10 + SITTING_MS));
});
