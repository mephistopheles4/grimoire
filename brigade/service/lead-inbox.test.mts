// The leads' inboxes (./lead-inbox.ts) on a clock the test moves, with no service: the limits, the waits and the hand-overs.
// One test opens the member rules, which tell the inboxes whose connection is open. What a session sees of them through
// the service is in members.test.mts, wakes.test.mts and acp-resumes.test.mts.

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openLeadInboxes } from './lead-inbox.ts';
import type { Sent, TakenOn } from './lead-inbox.ts';
import { openMembers } from './members.ts';
import { DEFAULTS } from './names.ts';
import { FIRST_LINES, INBOX_SAYS } from './words.ts';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const [LEAD, NEXT, CHAT] = ['lead', 'next', 'chat'];

function open(t: TestContext, settings: { maxHeld?: number; maxWakesPerHour?: number } = {}) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_800_000_000_000 });
  const inboxes = openLeadInboxes({ settings: { maxHeld: 20, maxWakesPerHour: 30, ...settings }, isOpen: () => true, crashSays: members => INBOX_SAYS.lostInCrash(members) });
  const send = (to: string, text: string, sent: Partial<Sent>) => inboxes.send(to, { kind: 'lead', text, firstLine: FIRST_LINES.otherLead, sender: 'a session', ...sent });
  const bodies = (texts: string[]) => texts.map(text => text.split('\n\n').at(-1));
  return {
    inboxes,
    fromMember: (to: string, text: string, from = 'worker') => send(to, text, { kind: 'member', from, sender: from }),
    fromLead: (to: string, text: string, fromLead = 'other') => send(to, text, { fromLead, sender: fromLead }),
    fromOracle: (to: string, text: string) => send(to, text, { kind: 'oracle', fromLead: 'oracle' }),
    /** What the lead's chat may take now, and takes. */
    taken(id: string) {
      const got = inboxes.take(id, CHAT, 50);
      for (const { n } of got) assert.ok(inboxes.settle(id, CHAT, n, 'taken'));
      return bodies(got.map(({ text }) => text));
    },
    /** What the lead reads, which leaves unless its answer could not be written. */
    read(id: string, isWritten = true) {
      const answer = new AbortController().signal;
      const texts = inboxes.readAll(id, answer);
      inboxes.written(answer, isWritten);
      return bodies(texts);
    },
    /** Counts the times a wait on that inbox is woken with something to wake for. */
    waiting(id: string) {
      const watch = inboxes.watch(id);
      const wait = { woken: 0, mayWake: watch.mayWake };
      watch.onChange(() => (wait.woken += watch.mayWake() ? 1 : 0));
      return wait;
    },
  };
}

test('a full room refuses a member and a lead, and the oracle, the note and the copies of the owner\'s messages take none of it', t => {
  const { inboxes, fromMember, fromLead, fromOracle, read } = open(t, { maxHeld: 2 });
  const seen: string[] = [];
  for (const text of ['copy 1', 'copy 2', 'copy 3']) inboxes.copy(LEAD, { text, firstLine: FIRST_LINES.ownerCopy('worker', 'app'), from: 'worker', onSeen: () => seen.push(text) });
  fromOracle(LEAD, 'o1');
  assert.notEqual(fromMember(LEAD, 'm1'), 'full');
  assert.notEqual(fromLead(LEAD, 'l1'), 'full');
  assert.equal(fromMember(LEAD, 'm2'), 'full');
  assert.equal(fromLead(LEAD, 'l2'), 'full');
  assert.notEqual(fromOracle(LEAD, 'o2'), 'full');
  assert.deepEqual(inboxes.counts(LEAD), { waiting: 6, refused: 2, entries: 7 });
  const note = INBOX_SAYS.note(5, [{ name: 'worker', count: 1 }, { name: 'other', count: 1 }]).split('\n\n').at(-1);
  assert.deepEqual(read(LEAD), ['copy 2', 'copy 3', 'o1', 'm1', 'l1', note, 'o2'], 'the oldest copy went');
  assert.deepEqual(seen, ['copy 2', 'copy 3'], 'and nobody says that the lead saw it');
  assert.deepEqual(inboxes.counts(LEAD), { waiting: 0, refused: 0, entries: 0 });
});

// Holds brigade-service C52.
test("past the hour's cap a member's message rides the next answer, spends no wake, and wakes a lead that waits once the hour turns", t => {
  const { inboxes, fromMember, fromLead, taken, waiting } = open(t, { maxWakesPerHour: 2 });
  taken(LEAD);
  for (const text of ['a', 'b']) {
    assert.equal(fromMember(LEAD, text), 'delivered');
    assert.deepEqual(taken(LEAD), [text]);
  }
  const wait = waiting(LEAD);
  assert.equal(fromMember(LEAD, 'c'), 'capped');
  assert.deepEqual([wait.woken, taken(LEAD)], [0, []]);
  t.mock.timers.tick(30 * MINUTE);
  assert.deepEqual(taken(LEAD), [], 'its chat still asks, and gets nothing');
  const answer = new AbortController().signal;
  assert.deepEqual(inboxes.pull(LEAD, answer).map(text => text.split('\n\n').at(-1)), ['c'], 'it rides');
  inboxes.written(answer, true);
  assert.equal(fromMember(LEAD, 'd'), 'capped');
  t.mock.timers.tick(30 * MINUTE);
  assert.equal(wait.woken, 0, 'not before the first leaves the hour');
  t.mock.timers.tick(10);
  assert.ok(wait.woken > 0, 'the wait is told');
  assert.deepEqual(taken(LEAD), ['d']);
  assert.equal(fromMember(LEAD, 'e'), 'delivered', 'c spent no wake of the hour');
  assert.equal(fromMember(LEAD, 'f'), 'capped');
  assert.equal(fromLead(LEAD, 'l'), 'delivered', "a lead's is not counted");
});

// Holds brigade-service C56.
test("a member's message the same as one that went out in the last hour waits, and wakes past the hour", t => {
  const { inboxes, fromMember, taken } = open(t);
  fromMember(LEAD, 'Done: PR 12.');
  assert.deepEqual(taken(LEAD), ['Done: PR 12.']);
  fromMember(LEAD, 'Done: PR 12.');
  assert.deepEqual(taken(LEAD), [], 'a repeat waits');
  fromMember(LEAD, 'Done: PR 13.');
  assert.deepEqual(taken(LEAD), ['Done: PR 13.', 'Done: PR 12.'], 'a new one wakes, and the repeat goes with it');
  fromMember(LEAD, 'Done: PR 13.', 'peer');
  assert.deepEqual(taken(LEAD), ['Done: PR 13.'], "another member's same words are its own");
  t.mock.timers.tick(HOUR);
  fromMember(LEAD, 'Done: PR 13.');
  assert.deepEqual(taken(LEAD), ['Done: PR 13.'], 'past the hour it is news again');
  // A copy sent before the first went out is no repeat.
  for (const text of ['Once more.', 'Once more.']) fromMember(LEAD, text);
  const [first] = inboxes.take(LEAD, CHAT, 1);
  inboxes.settle(LEAD, CHAT, first.n, 'taken');
  assert.deepEqual(taken(LEAD), ['Once more.']);
});

// Holds brigade-service C56.
test('a routine message that no turn takes wakes the lead after 15 minutes', t => {
  const { inboxes, fromMember, taken } = open(t);
  fromMember(LEAD, 'moving');
  let heard = 0;
  inboxes.onQueue(LEAD, CHAT, () => heard++);
  t.mock.timers.tick(15 * MINUTE - 1);
  assert.deepEqual([heard, taken(LEAD)], [0, []]);
  t.mock.timers.tick(1);
  assert.deepEqual([heard, taken(LEAD)], [1, ['moving']]);
});

test('a merge moves every message once and in order after those that wait, with the hour and the repeats, and ends the merged inbox', t => {
  const { inboxes, fromMember, fromLead, taken, read, waiting } = open(t, { maxWakesPerHour: 1 });
  fromMember(LEAD, 'went out');
  taken(LEAD);
  fromLead(NEXT, 'n1');
  for (const text of ['l1', 'l2', 'l3']) fromLead(LEAD, text);
  // One is out to the old chat, and two are in an answer on its way: all three move, and neither outcome takes one out of the new inbox.
  const [out] = inboxes.take(LEAD, CHAT, 1);
  const answer = new AbortController().signal;
  assert.equal(inboxes.readAll(LEAD, answer).length, 2);
  const wait = waiting(NEXT);
  inboxes.merge(LEAD, NEXT);
  assert.ok(wait.woken > 0, 'a wait there is told');
  assert.equal(inboxes.settle(LEAD, CHAT, out.n, 'taken'), false);
  inboxes.written(answer, true);
  assert.equal(inboxes.counts(LEAD).entries, 0);
  assert.equal(fromMember(NEXT, 'past the cap'), 'capped', 'what went out counts in the new inbox');
  assert.deepEqual(read(NEXT), ['n1', 'l1', 'l2', 'l3', 'past the cap']);
  assert.deepEqual(read(NEXT), []);
  t.mock.timers.tick(HOUR - 1);
  fromMember(NEXT, 'went out');
  assert.deepEqual(inboxes.take(NEXT, CHAT, 50, true).map(({ routine }) => routine), [true], 'and the same words again are a repeat there');
});

// Holds brigade-service C192.
test('two leads that become one hear of a crash in one line, whatever became of the answer that had the news of either (GRIM-772)', t => {
  const says = (...names: string[]) => INBOX_SAYS.lostInCrash(names);
  for (const [reader, isWritten, left] of [
    [undefined, true, says('b', 'a')], [LEAD, true, says('b')], [NEXT, true, says('a')], [LEAD, false, says('b', 'a')], [NEXT, false, says('b', 'a')],
  ] as const) {
    const { inboxes, read } = open(t);
    for (const [id, name] of [[LEAD, 'a'], [NEXT, 'b']] as const) inboxes.put(id, { text: says(name), isRiding: true, news: { kind: 'crash', members: [name] } });
    const answer = new AbortController().signal;
    if (reader) assert.equal(inboxes.readAll(reader, answer).length, 1);
    inboxes.merge(LEAD, NEXT);
    inboxes.written(answer, isWritten);
    assert.deepEqual(read(NEXT).sort(), [left], `${reader} had read it, and the answer was ${isWritten ? '' : 'not '}written`);
    assert.deepEqual(inboxes.news(), []);
    t.mock.timers.reset();
  }
});

// Holds brigade-service C192.
test('news of a crash that a chat did not take is one line with the news that a join brought meanwhile (GRIM-772)', t => {
  const { inboxes, fromLead, read } = open(t);
  for (const [id, name] of [[LEAD, 'a'], [NEXT, 'b']] as const) inboxes.put(id, { text: INBOX_SAYS.lostInCrash([name]), isRiding: true, news: { kind: 'crash', members: [name] } });
  fromLead(NEXT, 'n1');
  const out = inboxes.take(NEXT, CHAT, 50);
  assert.equal(out.length, 2);
  inboxes.merge(LEAD, NEXT);
  for (const { n } of out) assert.ok(inboxes.settle(NEXT, CHAT, n, 'refused'));
  assert.deepEqual(read(NEXT).sort(), [INBOX_SAYS.lostInCrash(['b', 'a']), 'n1'].sort());
});

// Holds brigade-service C56.
test('a routine message waits the rest of its 15 minutes after a merge and a take-over, then wakes the new lead', t => {
  for (const [how, what] of [['merge', 'moving'], ['move', 'moving'], ['merge', 'copy'], ['move', 'copy']] as const) {
    const { inboxes, fromMember, taken } = open(t);
    if (what === 'moving') fromMember(LEAD, what);
    else inboxes.copy(LEAD, { text: what, firstLine: FIRST_LINES.ownerCopy('worker', 'app'), from: 'worker', onSeen: () => {} });
    t.mock.timers.tick(5 * MINUTE);
    inboxes[how](LEAD, NEXT);
    let heard = 0;
    inboxes.onQueue(NEXT, CHAT, () => heard++);
    t.mock.timers.tick(10 * MINUTE - 1);
    assert.deepEqual([heard, taken(NEXT)], [0, []], `${how}, ${what}: not before its time`);
    t.mock.timers.tick(1);
    assert.deepEqual([heard, taken(NEXT)], [1, [what]], `${how}, ${what}`);
    t.mock.timers.reset();
  }
});

// Holds brigade-service C134.
test("an oracle's message that rides wakes the new lead after a merge and a take-over when it was to wake the old one, still at most once a minute", t => {
  for (const [how, isJustWoken] of [['merge', false], ['move', false], ['merge', true], ['move', true]] as const) {
    const { inboxes, fromOracle, taken } = open(t);
    fromOracle(LEAD, 'o1');
    assert.deepEqual(taken(LEAD), ['o1']);
    t.mock.timers.tick(MINUTE / 6);
    fromOracle(LEAD, 'o2');
    if (isJustWoken) {
      // The oracle woke the new lead itself 10 seconds after o2 came, so o2 waits a minute from then.
      t.mock.timers.tick(MINUTE / 6);
      fromOracle(NEXT, 'x');
      assert.deepEqual(taken(NEXT), ['x']);
    }
    inboxes[how](LEAD, NEXT);
    let heard = 0;
    inboxes.onQueue(NEXT, CHAT, () => heard++);
    t.mock.timers.tick((isJustWoken ? MINUTE : (MINUTE * 5) / 6) - 1);
    assert.deepEqual([heard, taken(NEXT)], [0, []], `${how}: not before its time`);
    t.mock.timers.tick(1);
    assert.deepEqual([heard, taken(NEXT)], [1, ['o2']], how);
    fromOracle(NEXT, 'o3');
    assert.deepEqual(taken(NEXT), [], `${how}: the next one waits its minute`);
    t.mock.timers.reset();
  }
});

// Holds brigade-service C134.
test("an oracle's message the old lead had not taken wakes the new one at the hand-over, unless the oracle woke it within the minute", t => {
  for (const how of ['merge', 'move'] as const) {
    const { inboxes, fromOracle, taken } = open(t);
    fromOracle(LEAD, 'a1');
    inboxes[how](LEAD, NEXT);
    assert.deepEqual(taken(NEXT), ['a1'], `${how}: at once`);
    fromOracle(LEAD, 'a2');
    t.mock.timers.tick(MINUTE / 6);
    inboxes[how](LEAD, NEXT);
    t.mock.timers.tick((MINUTE * 5) / 6 - 1);
    assert.deepEqual(taken(NEXT), [], `${how}: the hand-over's wake counts`);
    t.mock.timers.tick(1);
    assert.deepEqual(taken(NEXT), ['a2'], how);
    t.mock.timers.reset();
  }
});

test("an oracle's message keeps its time through two hand-overs, also when the first joins it with one that is due later", t => {
  for (const how of ['merge', 'move'] as const) {
    const { inboxes, fromOracle, taken } = open(t);
    fromOracle(NEXT, 'x');
    taken(NEXT);
    fromOracle(NEXT, 'due first');
    t.mock.timers.tick(MINUTE / 2);
    fromOracle(LEAD, 'y');
    taken(LEAD);
    fromOracle(LEAD, 'due later');
    inboxes[how](LEAD, NEXT);
    inboxes[how](NEXT, 'third');
    t.mock.timers.tick(MINUTE / 2 - 1);
    assert.deepEqual(taken('third'), [], how);
    t.mock.timers.tick(1);
    assert.deepEqual(taken('third'), ['due first', 'due later'], how);
    t.mock.timers.reset();
  }
});

test('a wait that is open when its inbox is merged away is told, and goes on in the inbox that got its messages', t => {
  const { inboxes, fromLead, read, waiting } = open(t);
  const wait = waiting(LEAD);
  fromLead(LEAD, 'l1');
  let heard = 0;
  inboxes.onQueue(LEAD, CHAT, () => heard++);
  assert.equal(wait.woken, 1);
  inboxes.merge(LEAD, NEXT);
  assert.deepEqual([wait.woken, wait.mayWake()], [2, true]);
  fromLead(NEXT, 'n1');
  assert.equal(wait.woken, 3, 'and hears what comes there next');
  assert.equal(heard, 1, "a queue's wait ends at the merge, and is not called again");
  read(NEXT);
  assert.equal(wait.mayWake(), false, 'nothing waits there any more');
});

test("a take-over moves the taken members' messages while the room lasts, and the rest stays in order", t => {
  const { inboxes, fromMember, fromLead, read, waiting } = open(t, { maxHeld: 4 });
  fromMember(LEAD, 'w1');
  fromMember(LEAD, 's1', 'side');
  fromMember(LEAD, 'w2');
  fromLead(NEXT, 'n1');
  const wait = waiting(NEXT);
  inboxes.move(LEAD, NEXT, new Set(['worker']));
  assert.ok(wait.woken > 0, 'the new lead is told');
  fromMember(LEAD, 'w3');
  fromLead(LEAD, 'l1');
  // With no member left under the old lead everything goes, but the room of 4 takes one more.
  inboxes.move(LEAD, NEXT);
  assert.deepEqual(read(NEXT).filter(text => /^\w\d$/.test(text ?? '')), ['n1', 'w1', 'w2', 's1']);
  assert.deepEqual(read(LEAD).filter(text => /^\w\d$/.test(text ?? '')), ['w3', 'l1']);
});

test("a merge and a take-over keep one note, the receiving lead's, rewritten with the sum", t => {
  for (const how of ['merge', 'move'] as const) {
    const { inboxes, fromLead, read } = open(t, { maxHeld: 2 });
    for (const text of ['x1', 'x2', 'x3']) fromLead(LEAD, text, 'first');
    fromLead(NEXT, 'y1');
    if (how === 'merge') for (const text of ['y2', 'y3']) fromLead(NEXT, text, 'first');
    inboxes[how](LEAD, NEXT);
    const refused = how === 'merge' ? 2 : 1;
    assert.equal(inboxes.counts(NEXT).refused, refused, how);
    const notes = read(NEXT).filter(text => text?.includes('refused'));
    assert.equal(notes.length, 1, how);
    assert.match(notes[0] ?? '', how === 'merge' ? /first \(2\)/ : /first \(1\)/);
    // The take-over's room left one message behind, and no note with it.
    assert.deepEqual(inboxes.counts(LEAD), { waiting: how === 'merge' ? 0 : 1, refused: 0, entries: how === 'merge' ? 0 : 1 }, how);
    t.mock.timers.reset();
  }
});

test("a restart carries the members' and leads' messages with their numbers and the counts, and nothing of the owner's or the service's", t => {
  const { inboxes, fromMember, fromLead, fromOracle } = open(t, { maxHeld: 2 });
  inboxes.put(LEAD, { text: 'the service' });
  inboxes.copy(LEAD, { text: "the owner's", firstLine: FIRST_LINES.ownerCopy('worker', 'app'), from: 'worker', onSeen: () => assert.fail('nobody saw it') });
  fromOracle(LEAD, 'o1');
  fromMember(LEAD, 'm1');
  fromLead(LEAD, 'refused');
  const [carried, ...more] = inboxes.carried();
  assert.deepEqual([carried, more], [{ id: LEAD, entries: [{ n: 3, kind: 'lead', from: 'oracle', text: 'o1' }, { n: 4, kind: 'member', from: 'worker', text: 'm1' }], refused: 1, oracleDropped: 0 }, []]);
  t.mock.timers.reset();

  const next = open(t, { maxHeld: 2 });
  const entries = carried.entries.map(({ n, kind, from, text }): TakenOn => ({ n, kind, text, firstLine: FIRST_LINES.otherLead, ...(kind === 'member' ? { from } : { fromLead: from }) }));
  next.inboxes.takeOn(LEAD, entries.toReversed(), carried);
  assert.deepEqual(next.inboxes.counts(LEAD), { waiting: 2, refused: 1, entries: 3 });
  // Once the oracle registers again its message takes no room, so one more fits.
  next.inboxes.nameOracle('oracle');
  assert.notEqual(next.fromLead(LEAD, 'l1'), 'full');
  assert.equal(next.fromLead(LEAD, 'l2'), 'full');
  assert.deepEqual(next.inboxes.take(LEAD, CHAT, 50).map(({ n }) => n), [3, 4, 6, 5], 'each keeps its number, a new one goes on from there, and the note rides last');
});

test("a connection that has closed is no deliverer any more, so the lead's next connection gets what waits at once", async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const folder = mkdtempSync(join(tmpdir(), 'gli-'));
  const members = openMembers({ folder, version: '0.0.0-test', settings: DEFAULTS, harnesses: new Map(), changed: () => {} });
  t.after(async () => {
    await members.close();
    rmSync(folder, { recursive: true, force: true });
  });
  const conversation = '0a1b2c3d-0000-4000-8000-00000000000a';
  const [closing, next, other] = [members.caller({ folder }), members.caller({ folder }), members.caller({ folder })];
  const pulled = (who: typeof next) => members.inbox(who, conversation, new AbortController().signal).map(text => text.split('\n\n').at(-1));
  const member = members.leadIdOfCall(closing, conversation);
  members.deliverable(closing, conversation, 20);
  assert.deepEqual(await members.call('send', other, { member, message: 'Hello.' }, new AbortController().signal), { text: 'delivered' });
  assert.deepEqual(pulled(closing), [], 'while its connection is open, the message is left to the deliverer');
  members.left(closing);
  assert.equal(members.leadIdOfCall(next, conversation), member, 'the same lead');
  assert.deepEqual(pulled(next), ['Hello.']);
});
