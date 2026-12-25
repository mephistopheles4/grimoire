// The voice room's rules (GRIM-622; docs/spec/incantation/04-claims.md), driven as pure calls: which chat a turn is for,
// whose question is open, who may speak, and what each chat is told. The listener's half is in incantation-room-link.test.mts.
// Claim and S numbers in the test names are GRIM-622's own; the lasting claims are C104 to C112 of that page.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { KNOBS } from '../skills/incantation/scripts/gate.mjs';
import { Room, backgroundLines, isAddressed, readMessage } from '../skills/incantation/scripts/room.mjs';

const SHARED = JSON.parse(readFileSync(new URL('./voice-room-messages.json', import.meta.url), 'utf8'));
const MINUTE = 60_000;

/** What a test says of a turn beside its words, and what the room answers on it. */
type Turn = {
  guest?: string | null; now?: number; from?: number; isGroup?: boolean; isProactive?: boolean; isFirst?: boolean; isClosing?: boolean; isWait?: boolean; isUnsure?: boolean;
  backchannel?: boolean; chain?: number | string; more?: boolean; continued?: boolean;
};
type Placed = { n: number; to: string; rule: string; answers: boolean; marks: string[]; turn: any };
type Line = { ask?: boolean; text?: string; part?: string; now?: number };

/** A room with Chef in it, run by Wispy. `says` places a turn of the owner's, or a guest's with `guest`. */
function makeRoom() {
  const room = new Room({ knobs: KNOBS, name: () => 'Wispy' });
  room.join({ id: 'c1', name: 'Chef', app: 'codex' }, 0);
  const says = (text: string, { guest = null, now = 0, isGroup = guest !== null, isProactive = false, ...more }: Turn = {}) =>
    room.place({ text, guest, ...more }, { now, isGroup, isProactive }) as Placed;
  /** One line of `by`, played to its end, or cut after `part`. */
  const plays = (by: string, { ask = false, text = 'A line.', part, now = 0 }: Line = {}) => {
    room.lineStarts({ by, ask }, now);
    room.lineEnds({ by, ask, text, part }, now);
  };
  return { room, says, plays };
}

// --- claim 3: who answers ---

// What came before the turn: nothing, an answer of Chef's, or a question of Chef's that is still open.
const BEFORE = {
  nothing(_: ReturnType<typeof makeRoom>) {},
  answer({ says, plays }: ReturnType<typeof makeRoom>) {
    says('Chef, hello.');
    plays('joined');
  },
  question({ says, plays }: ReturnType<typeof makeRoom>) {
    says('Chef, hello.');
    plays('joined', { ask: true });
  },
};

// [the turn, what came before it, who answers, by which rule, anything else about the turn]
const TABLE = [
  // A name opens the turn.
  ['Chef, how does the build look?', 'nothing', 'joined', 'name'],
  ['Chef. How does the build look?', 'nothing', 'joined', 'name'],
  ['Hey Chef, how does the build look?', 'nothing', 'joined', 'name'],
  ['Hey, Chef, are you there?', 'nothing', 'joined', 'name'],
  ['Yes, Chef, go ahead.', 'nothing', 'joined', 'name'],
  ['Great, Chef, do it.', 'nothing', 'joined', 'name'],
  ['Perfect. Chef, go on.', 'nothing', 'joined', 'name'],
  ['Good morning, Chef, how is it?', 'nothing', 'joined', 'name'],
  ['Okay so Chef, what is next?', 'nothing', 'joined', 'name'],
  ['chef how does the build look', 'nothing', 'joined', 'name'],
  ['Chef can you merge it?', 'nothing', 'joined', 'name'],
  ['Chef is it green?', 'nothing', 'joined', 'name'],
  ['Chef merge it please.', 'nothing', 'joined', 'name'],
  ['Chef?', 'nothing', 'joined', 'name'],
  ['Thanks, Chef.', 'nothing', 'joined', 'name'],
  ['Wispy, what do you think?', 'answer', 'room', 'name'],
  ['Hey Wispy, open the page.', 'answer', 'room', 'name'],
  ['Wispy, yes.', 'answer', 'room', 'name'],
  ['No, Wispy, not that one.', 'answer', 'room', 'name'],
  ['Wispy, ask Chef about it.', 'answer', 'room', 'name'],
  ['Chef, tell Wispy to wait.', 'nothing', 'joined', 'name'],
  // A name closes it, after a comma.
  ['How does the build look, Chef?', 'nothing', 'joined', 'name'],
  ['Go ahead, Chef.', 'nothing', 'joined', 'name'],
  ['What do you think, Wispy?', 'answer', 'room', 'name'],
  // The opening name goes before the closing one.
  ['Chef, is that right, Wispy?', 'nothing', 'joined', 'name'],
  // A name that is only mentioned.
  ["Chef said it's done.", 'nothing', 'room', 'no-name'],
  ['Chef says the build is green.', 'nothing', 'room', 'no-name'],
  ['Chef is done with the build.', 'nothing', 'room', 'no-name'],
  ['Chef will do it tomorrow.', 'nothing', 'room', 'no-name'],
  ["Chef's build is green.", 'nothing', 'room', 'no-name'],
  ['Chef and I looked at it.', 'nothing', 'room', 'no-name'],
  ['Chef already merged it.', 'nothing', 'room', 'no-name'],
  ['Tell Chef to go on.', 'nothing', 'room', 'no-name'],
  ['Ask the chef about it.', 'nothing', 'room', 'no-name'],
  ['I talked to Chef.', 'nothing', 'room', 'no-name'],
  ['What did Chef say about the build?', 'nothing', 'room', 'no-name'],
  ['Yes, Chef said so.', 'nothing', 'room', 'no-name'],
  ['Wispy said the same.', 'answer', 'room', 'no-name'],
  ['The chefs are here.', 'nothing', 'room', 'no-name'],
  ['Chefs, listen.', 'nothing', 'room', 'no-name'],
  // No name, and one misheard: the chat that runs voice, whoever spoke last.
  ['And after that?', 'answer', 'room', 'no-name'],
  ['And after that?', 'nothing', 'room', 'no-name'],
  ['Yes.', 'answer', 'room', 'no-name'],
  // But the answer to a question that Chef has just asked is for Chef.
  ['Yes.', 'question', 'joined', 'answer'],
  ['The second one.', 'question', 'joined', 'answer'],
  ['Wispy, yes.', 'question', 'room', 'name'],
  ["That's all.", 'question', 'room', 'whole', { isClosing: true }],
  ['Yes.', 'question', 'room', 'group', { isGroup: true }],
  ['Yes.', 'question', 'room', 'guest', { guest: 'Ana' }],
  ['Jeff, how does the build look?', 'nothing', 'room', 'no-name'],
  // The whole room's words.
  ["That's all.", 'answer', 'room', 'whole', { isClosing: true }],
  ['Stop.', 'answer', 'room', 'whole', { isClosing: true }],
  ['Goodbye.', 'answer', 'room', 'whole', { isClosing: true }],
  ['Wait.', 'answer', 'both', 'whole', { isWait: true }],
  ['Wait.', 'nothing', 'both', 'whole', { isWait: true }],
  ['Wait, Chef, not yet.', 'nothing', 'joined', 'name'],
  // In a group a turn that names no chat gets no answer.
  ['And after that?', 'answer', 'room', 'group', { isGroup: true }],
  ['Yes.', 'answer', 'room', 'group', { isGroup: true }],
  ['Chef, yes.', 'nothing', 'joined', 'name', { isGroup: true }],
  // A guest's turn, whatever it says and whoever spoke last.
  ['Chef, how does the build look?', 'answer', 'room', 'guest', { guest: 'Ana' }],
  ['And after that?', 'answer', 'room', 'guest', { guest: 'Ana' }],
  ['Wait.', 'answer', 'room', 'guest', { guest: 'Ana', isWait: true }],
] satisfies [string, keyof typeof BEFORE, string, string, Turn?][];

test('claim 3: each rule picks the chat it says, in order', () => {
  assert.ok(TABLE.length >= 40);
  for (const [text, before, to, rule, more] of TABLE) {
    const made = makeRoom();
    BEFORE[before](made);
    const placed = made.says(text, more);
    assert.deepEqual([placed.to, placed.rule], [to, rule], `"${text}" after ${before}`);
  }
});

test('claim 3: the rest of a turn cut for length goes where its first part went, whatever it says', () => {
  const { says } = makeRoom();
  assert.equal(says('Chef, this is a long one', { chain: 4, more: true }).to, 'joined');
  assert.deepEqual(says('Wispy, is how it goes on', { chain: 4, continued: true, more: true }).to, 'joined');
  const rest = says('and that is it.', { chain: 4, continued: true });
  assert.deepEqual([rest.to, rest.rule], ['joined', 'rest']);
  assert.equal(says('What else?', { chain: 5, continued: true }).rule, 'no-name', 'the rest of a turn that nobody got goes by the other rules');
});

test('a name of two words, and one with marks, is heard as it is written', () => {
  assert.equal(isAddressed('Hey Old Mortlake, hello', 'Old Mortlake'), true);
  assert.equal(isAddressed('Chloe\u0301, hello', 'Chlo\u00e9'), true);
  assert.equal(isAddressed('Chefette, hello', 'Chef'), false);
});

test('claim 3: a guest who names the joined chat is marked, and gives it nothing to answer', () => {
  const { room, says } = makeRoom();
  assert.deepEqual(says('Chef, hello.', { guest: 'Ana' }).marks, ['asked for Chef']);
  assert.deepEqual(says('Hello all.', { guest: 'Ana' }).marks, []);
  assert.equal(room.owes!.joined, null);
});

test('S11: a turn that names the chat that left goes to the room chat, marked, and only while it is out', () => {
  const { room, says } = makeRoom();
  room.leave();
  const placed = says('Chef, are you there?');
  assert.deepEqual([placed.to, placed.marks], ['room', ['not here: Chef']]);
  room.join({ id: 'c1', name: 'Chef', app: 'codex' }, 0);
  assert.deepEqual(says('Chef, are you there?').marks, []);
});

// --- no name: the room chat's, but for an answer to Chef's question ---

test('GRIM-688: no name is for the room chat after Chef was named and answered, whether or not the room chat answered late', () => {
  for (const isLate of [false, true]) {
    const { room, says, plays } = makeRoom();
    assert.equal(says('What is on today?').to, 'room');
    const { n, to } = says('Hey, Chef, what are you up to?');
    assert.equal(to, 'joined');
    assert.equal(room.isBlocked('room'), true, 'the room chat\'s answer waits for Chef\'s');
    plays('joined');
    if (isLate) plays('room');
    assert.equal(room.sayWord(n), null, 'the late answer takes nothing from Chef, who may say more');
    assert.deepEqual([says('And how long will that take?').to, says('Why is that?').to], ['room', 'room'], `late: ${isLate}`);
    assert.equal(room.sayWord(n), 'no-floor', 'and now the owner talks with the room chat');
  }
});

test('GRIM-688: a late answer of Chef\'s takes no turn from the room chat, which was named last', () => {
  const { room, says, plays } = makeRoom();
  const { n } = says('Chef, how does the build look?');
  assert.equal(says('Hey, Wispy, what are you up to?').to, 'room');
  plays('room');
  assert.equal(room.sayWord(n), null, 'Chef still owes its answer');
  plays('joined');
  assert.deepEqual([says('And how long will that take?').to, says('Why is that?').to], ['room', 'room']);
});

test('GRIM-689: the answer to Chef\'s question needs no name once, and only while the question is open', () => {
  const asked = () => {
    const made = makeRoom();
    made.says('Chef, merge it.');
    made.plays('joined', { ask: true });
    return made;
  };
  const once = asked();
  const yes = once.says('Yes.');
  assert.deepEqual([yes.to, yes.answers, once.room.sayWord(yes.n)], ['joined', true, null]);
  assert.equal(once.says('And the docs?').to, 'room', 'the question is closed');
  assert.equal(asked().says('Yes.', { now: 5 * MINUTE - 1 }).to, 'joined');
  assert.equal(asked().says('Yes.', { now: 5 * MINUTE }).to, 'room', 'five minutes close it');
  const elsewhere = asked();
  elsewhere.says('Wispy, what time is it?');
  assert.equal(elsewhere.says('Yes.').to, 'room', 'a turn for the room chat closed it');
  const long = asked();
  long.says('Yes, and then', { chain: 1, more: true });
  assert.equal(long.says('the docs.', { chain: 1, continued: true }).to, 'joined', 'the rest of a cut answer');
  const cut = makeRoom();
  cut.says('Chef, merge it.');
  cut.plays('joined', { ask: true, part: 'Shall I …', now: 1000 });
  assert.equal(cut.says('Tell me more.', { from: 1001, now: 1100 }).to, 'room', 'it began after the question was cut');
  const plain = makeRoom();
  plain.says('Chef, merge it.');
  plain.plays('joined', { text: 'Shall I?' });
  assert.equal(plain.says('Yes.').to, 'room', 'only `ask` makes a question');
});

// --- claim 9: who may speak ---

test('claim 9: Chef speaks only to answer, in one line or more, until the room chat has a newer turn, a leave or the lapse', () => {
  const { room, says, plays } = makeRoom();
  const { n } = says('Chef, how does the build look?');
  assert.equal(room.sayWord(n), null);
  plays('joined', { text: 'I look at it.' });
  assert.equal(room.sayWord(n), null, 'the rest of its answer');
  says('Hm, no reply.', { guest: 'Ana' });
  assert.equal(room.sayWord(n), null, 'a guest\'s talk ends nothing');
  says('Wispy, and you?');
  assert.equal(room.sayWord(n), 'no-floor');
  says('Chef, and the tests?');
  says('And you?'); // Chef still owes its answer
  assert.equal(room.sayWord(4), null);
  plays('joined');
  assert.equal(room.sayWord(4), 'no-floor');
  says('Chef, and now?');
  says('Wispy, and you?');
  room.tick(5 * MINUTE);
  assert.equal(room.sayWord(6), 'no-floor', 'the lapse ended what it owed');
  const last = says('Chef, and the docs?', { now: 5 * MINUTE }).n;
  plays('joined', { now: 5 * MINUTE });
  room.tick(10 * MINUTE - 1);
  assert.equal(room.sayWord(last), null, 'until five minutes have passed');
  room.tick(10 * MINUTE);
  assert.equal(room.sayWord(last), 'no-floor', 'and the rest of an answer');
  room.leave();
  assert.equal(room.sayWord(last), 'off');
});

test('claim 9: a turn for one chat holds the other\'s line until it is answered, and a later turn for the other is answered at once', () => {
  const { room, says, plays } = makeRoom();
  says('Wispy, what is next?');
  assert.equal(room.isBlocked('room'), false);
  says('Chef, how does the build look?');
  assert.equal(room.isBlocked('room'), true, 'Wispy\'s line waited when the turn for Chef came');
  assert.equal(room.isBlocked('joined'), false);
  says('Wispy, and you?');
  assert.equal(room.isBlocked('room'), false, 'a later turn for Wispy');
  assert.equal(room.isBlocked('joined'), true, 'and now Chef\'s waits');
  plays('room');
  assert.equal(room.isBlocked('joined'), false);
  assert.equal(room.isBlocked('room'), true, 'an unasked line waits while Chef owes an answer');
  plays('joined');
  assert.equal(room.isBlocked('room'), false);
});

test('claim 9: while a chat has a question open the other\'s lines wait, its own do not', () => {
  for (const [by, other] of [['room', 'joined'], ['joined', 'room']]) {
    const { room, says, plays } = makeRoom();
    says(by === 'room' ? 'Wispy, look at it.' : 'Chef, look at it.');
    plays(by, { ask: true });
    assert.deepEqual([room.isBlocked(by), room.isBlocked(other)], [false, true], by);
    room.tick(5 * MINUTE);
    assert.equal(room.isBlocked(other), false, 'five minutes close it');
  }
});

// --- claim 8's listener half: numbers ---

test('a number Chef was not given is unknown, an old one is held, and the newest goes on', () => {
  const { room, says } = makeRoom();
  const first = says('Chef, one.').n;
  const other = says('Wispy, two.').n;
  const last = says('Chef, three.').n;
  assert.deepEqual([first, other, last], [1, 2, 3], 'the numbers never start again');
  for (const ask of ['sayWord', 'workingWord'] as const) {
    assert.equal(room[ask](first), 'held');
    assert.equal(room[ask](other), 'unknown', 'that turn was Wispy\'s');
    assert.equal(room[ask](99), 'unknown');
  }
  assert.equal(room.workingWord(last), 'go on');
});

// --- claim 10: whose yes counts ---

test('claim 10: `answers your question` reaches the chat that asked and no other, over every mix', () => {
  for (const asker of ['room', 'joined']) {
    const other = asker === 'room' ? 'joined' : 'room';
    const [mine, theirs] = asker === 'room' ? ['Wispy', 'Chef'] : ['Chef', 'Wispy'];
    for (const isGroup of [false, true]) {
      for (const ask of [true, false]) {
        for (const guestFirst of [false, true]) {
          for (const [text, to] of [['Yes.', isGroup || !ask ? 'room' : asker], [`${mine}, yes.`, asker], [`${theirs}, yes.`, other], ['Jeff, yes.', isGroup || !ask ? 'room' : asker]]) {
            const { room, says, plays } = makeRoom();
            says(`${mine}, merge it.`, { isGroup });
            plays(asker, { ask, text: ask ? 'I merge it now' : 'Is it green?' }); // the mark says it, never a "?"
            const why = JSON.stringify({ asker, isGroup, ask, guestFirst, text });
            if (guestFirst) assert.equal(says('Yes!', { guest: 'Ana' }).answers, false, `a guest's: ${why}`);
            const placed = says(text, { isGroup });
            assert.equal(placed.to, to, why);
            assert.equal(placed.answers, ask && to === asker && placed.rule !== 'group', why);
            assert.equal(says(`${mine}, yes.`, { isGroup }).answers, false, `one turn closes it: ${why}`);
          }
        }
      }
    }
  }
});

test('claim 10: a question opens when its line has played or the owner answers over it, and not when a guest cut it', () => {
  const over = makeRoom();
  over.says('Chef, merge it.');
  over.plays('joined', { ask: true, part: 'Shall I …' });
  assert.equal(over.says('Yes.').answers, true);
  const guest = makeRoom();
  guest.says('Chef, merge it.');
  guest.plays('joined', { ask: true, part: 'Shall I …' });
  guest.says('Hold on!', { guest: 'Ana' });
  assert.equal(guest.says('Yes.').answers, false);
  assert.equal(guest.room.workingWord(1), 'waiting', 'no answer reached Chef');
});

test('claim 10: a question that closed with no answer waits until a turn of the owner\'s comes, and a hand-over does not end that', () => {
  const { room, says, plays } = makeRoom();
  const { n } = says('Chef, merge it.');
  plays('joined', { ask: true });
  assert.equal(room.workingWord(n), 'waiting');
  assert.equal(says('Wispy, yes.').answers, false, 'closed, with no yes for Chef');
  room.delivered([{ text: 'Wispy, yes.', guest: null }]);
  const passed = room.pass(0);
  assert.equal(passed.turn!.answers, false);
  assert.equal(room.workingWord(passed.turn!.n), 'waiting', 'handed over');
  room.tick(5 * MINUTE);
  room.delivered([{ text: 'Ask the chef.', guest: null }]);
  assert.equal(room.workingWord(room.pass(0).turn!.n), 'waiting', 'after a lapse, handed over');
  const own = says('Chef, yes.');
  assert.equal(own.answers, false, 'the question had closed: Chef has to ask again');
  assert.equal(room.workingWord(own.n), 'go on');
});

test('claim 10: a backchannel closes no question', () => {
  const { room, says, plays } = makeRoom();
  says('Chef, merge it.');
  plays('joined', { ask: true });
  assert.equal(says('Mhm.', { backchannel: true }).to, 'none');
  assert.equal(room.workingWord(1), 'waiting');
  assert.equal(says('Yes.').answers, true);
});

// --- what each chat gets ---

test('the other chat gets every turn and line as background, in order, and not its own', () => {
  const { room, says, plays } = makeRoom();
  says('What is on today?');
  plays('room', { text: 'Two reviews.' });
  says('Can you say that again?', { guest: 'Ana' });
  plays('room', { text: 'Two reviews and a build.', part: 'Two reviews …' });
  says('Hm.', { isGroup: true });
  const { turn } = says('Chef, how does the build look?');
  assert.deepEqual(turn.background, [
    { speaker: 'the owner', to: 'Wispy', text: 'What is on today?' },
    { speaker: 'Wispy', to: null, text: 'Two reviews.' },
    { speaker: 'Ana, a guest', to: 'Wispy', text: 'Can you say that again?' },
    { speaker: 'Wispy', to: null, text: 'Two reviews …' },
    { speaker: 'the owner', to: null, text: 'Hm.' },
  ]);
  plays('joined', { text: 'It is green.' });
  assert.deepEqual(room.takeBackground('room').parts.map((p: any) => p.text), ['Chef, how does the build look?', 'It is green.']);
  assert.deepEqual(room.takeBackground('room').parts, [], 'each once');
  assert.deepEqual(says('Chef, and now?').turn.background, []);
});

test('the background keeps the newest 12,000 characters, whole parts, and counts what it left out', () => {
  const { says } = makeRoom();
  for (const c of 'abcd') says(c.repeat(4000));
  const { turn } = says('Chef, hello.');
  assert.deepEqual(turn.background.map((p: any) => p.text[0]), ['b', 'c', 'd']);
  assert.equal(turn.left, 1);
});

test('a hand-over gives Chef the owner\'s own words, takes them out of its background, and is refused for a guest\'s', () => {
  const { room, says } = makeRoom();
  assert.equal(room.pass(0).word, 'refused', 'nothing was delivered yet');
  says('Ask the chef about it.');
  room.delivered([{ text: 'Ask the chef about it.', guest: null }]);
  const { word, turn } = room.pass(0);
  assert.equal(word, 'passed');
  assert.deepEqual([turn!.heard, turn!.handed, turn!.n, turn!.background, turn!.answers], ['Ask the chef about it.', 'Wispy', 2, [], false]);
  assert.equal(room.sayWord(2), null, 'Chef may answer it');
  assert.equal(room.pass(0).word, 'refused', 'once');
  room.delivered([{ text: 'Chef, hello.', guest: 'Ana' }]);
  assert.equal(room.pass(0).word, 'refused');
});

test('S11: a turn that is lost goes back for the room chat once, and answers nothing', () => {
  const { room, says, plays } = makeRoom();
  says('Chef, merge it.');
  room.took(1);
  plays('joined', { ask: true });
  says('Yes.');
  const [item] = room.lost(2);
  assert.deepEqual([item.text, item.marks], ['Yes.', ['not here: Chef']]);
  assert.deepEqual(room.lost(2), []);
  assert.equal(room.workingWord(1), 'held', 'Chef never heard the yes');
});

test('claim 9: after a lost turn or a lost "wait", a later "wait" lets Chef say nothing', () => {
  for (const isWait of [false, true]) {
    const { room, says } = makeRoom();
    const { n } = says('Chef, merge it.');
    room.lost(isWait ? says('Wait.', { isWait }).n : n);
    const { n: last } = says('Wait.', { isWait: true });
    assert.equal(room.sayWord(last), 'no-floor', `a lost wait: ${isWait}`);
  }
});

test('claim 8: once a correction is lost, the older turn allows nothing, and a question that it closed is open for Chef again', () => {
  const { room, says, plays } = makeRoom();
  says('Chef, delete the branch.');
  says('Chef, no, keep it.');
  room.lost(2);
  assert.deepEqual([room.workingWord(1), room.sayWord(1)], ['held', 'held']);
  says('Chef, now merge it.');
  plays('joined', { ask: true });
  says('Wait.', { isWait: true });
  assert.deepEqual(room.lost(4), [], 'both got it');
  assert.equal(room.workingWord(3), 'held');
  assert.equal(room.waiting!.joined, true, 'no answer reached Chef');
});

test('S6: words that a guest may have said go to the room chat alone, and answer nothing of Chef\'s', () => {
  const { room, says, plays } = makeRoom();
  says('Chef, merge it.');
  plays('joined', { ask: true });
  const placed = says('Chef, yes, do it.', { isUnsure: true });
  assert.deepEqual([placed.to, placed.rule, placed.answers, placed.turn], ['room', 'unsure', false, undefined]);
  assert.equal(room.workingWord(1), 'waiting');
  const wait = says('Wait.', { isWait: true, isUnsure: true });
  assert.deepEqual([wait.to, wait.answers, wait.turn.answers], ['both', false, false], 'a wait stops both, and is no yes');
  assert.equal(room.workingWord(wait.n), 'waiting');
  assert.deepEqual(wait.turn.background, []);
  room.delivered([{ text: 'Chef, yes, do it.', guest: null, isUnsure: true }]);
  assert.equal(room.pass(0).word, 'refused', 'and can\'t be handed over');
  const yes = says('Chef, yes.');
  assert.equal(yes.answers, true, 'the question stayed open for the owner');
});

test('S6: in words that a guest may have said, only Wisp\'s name makes them count for Wisp, and Chef\'s holds Chef', () => {
  const { room, says, plays } = makeRoom();
  says('Chef, merge it.');
  assert.equal(room.workingWord(1), 'go on');
  plays('room', { ask: true });
  const yes = says('Yes.', { isUnsure: true, isGroup: true });
  assert.deepEqual([yes.answers, yes.marks, room.owes!.room, room.waiting!.room], [false, [], null, true]);
  assert.equal(room.workingWord(1), 'go on');
  says('Chef, no, keep it.', { isUnsure: true, isGroup: true });
  assert.equal(room.workingWord(1), 'waiting', 'it may be the owner\'s own no');
  plays('room', { ask: true });
  assert.deepEqual(says('Wispy, yes.', { isUnsure: true, isGroup: true }).marks, ['answers your question']);
  assert.equal(room.workingWord(says('Chef, go on.').n), 'go on', 'until the owner speaks to Chef');
});

test('GRIM-668: with Chef in, a first turn at the PC in a group answers Wisp\'s question with no name, and none of Chef\'s', () => {
  const { room, says, plays } = makeRoom();
  const inGroup = (more: Turn) => ({ isGroup: true, ...more });
  plays('room', { ask: true });
  assert.deepEqual(says('Yes.', inGroup({ isFirst: true })).marks, ['answers your question', 'no name needed']);
  assert.equal(room.waiting!.room, false);
  plays('room', { ask: true });
  assert.deepEqual(says('Yes.', inGroup({ isFirst: false })).marks, [], 'a later one needs the name');
  assert.equal(room.waiting!.room, true);
  plays('room', { ask: true });
  assert.deepEqual(says('Yes.', inGroup({ isFirst: true, isUnsure: true })).marks, [], 'and so do words that a guest may have said');
  plays('room');
  assert.deepEqual(says('Yes.', inGroup({ isFirst: true })).marks, [], 'and a yes to no question');
  plays('joined', { ask: true });
  const yes = says('Yes.', inGroup({ isFirst: true }));
  assert.deepEqual([yes.to, yes.marks, yes.answers, room.waiting!.joined], ['room', [], false, true]);
});

test('claim 10: a "wait" after Chef\'s question says so to Chef alone', () => {
  const { says, plays } = makeRoom();
  says('Chef, merge it.');
  plays('joined', { ask: true });
  const wait = says('Wait.', { isWait: true });
  assert.deepEqual([wait.marks, wait.turn.answers], [[], true]);
  plays('room', { ask: true });
  const again = says('Wait.', { isWait: true });
  assert.deepEqual([again.marks, again.turn.answers], [['answers your question'], false]);
});

test('S11: a turn for the chat that left goes to the room chat, marked, and not to the one that came after it', () => {
  const { room, says, plays } = makeRoom();
  room.leave();
  room.join({ id: 'c2', name: 'Max', app: 'codex' }, 0);
  plays('room', { ask: true });
  const placed = says('Chef, yes, delete the branch.', { more: true, chain: 'a' });
  assert.deepEqual([placed.to, placed.rule, placed.marks], ['room', 'gone', ['not here: Chef']], 'a yes to Chef is none to Wisp');
  assert.deepEqual([says('and the tag.', { continued: true, chain: 'a' }).rule, room.waiting!.room], ['gone', true]);
  assert.equal(says('Max, hello.').to, 'joined');
  plays('joined', { ask: true });
  const late = says('Chef, yes.');
  assert.deepEqual([late.to, late.rule, late.answers], ['room', 'gone', false], 'nor to Max, who has just asked');
  room.leave();
  room.join({ id: 'c3', name: 'Zoe', app: 'codex' }, 0);
  assert.deepEqual([says('Chef, stop it.').marks, says('Max, stop it.').marks], [['not here: Chef'], ['not here: Max']]);
});

test('S11: the room chat keeps what it has not read, and its open question, when another chat joins', () => {
  const { room, plays } = makeRoom();
  plays('joined', { text: 'The build is red.' });
  room.leave();
  room.join({ id: 'c2', name: 'Max', app: 'codex' }, 0, { isWaiting: true });
  assert.deepEqual(room.takeBackground('room').parts.map((part: any) => part.text), ['The build is red.']);
  assert.deepEqual([room.takeBackground('joined').parts, room.waiting], [[], { room: true, joined: false }]);
});

test('S11: a lost "wait" ends the answer that Chef owes, and an older lost turn does not undo a later one', () => {
  const { room, says, plays } = makeRoom();
  says('Chef, merge it.');
  says('Wait.', { isWait: true });
  room.lost(2);
  assert.equal(room.isBlocked('room'), false);
  says('Chef, merge it.');
  plays('joined', { ask: true });
  says('Chef, no.');
  says('Chef, yes, do it.');
  room.took(5);
  room.lost(4);
  assert.equal(room.workingWord(5), 'go on');
  plays('joined', { ask: true });
  says('Chef, no.');
  says('Chef, yes, do it.');
  room.lost(6);
  room.lost(7);
  assert.equal(room.waiting!.joined, true, 'no answer reached Chef');
});

test('claim 3: the rest of a cut turn that named nobody in a group counts for no chat either', () => {
  const { room, says, plays } = makeRoom();
  plays('room', { ask: true });
  room.tick(KNOBS.roomQuestionMs); // the question closed with no answer
  says('We went on and on', { isGroup: true, more: true, chain: 'a' });
  const rest = says('and on.', { isGroup: true, continued: true, chain: 'a' });
  assert.deepEqual([rest.to, rest.rule], ['room', 'group']);
  assert.deepEqual([room.waiting!.room, room.owes!.room], [true, null]);
});

test('S11: a lost turn ends no answer that Chef owes for another, takes the rest of its cut turn along, and is read in its place', () => {
  const { room, says, plays } = makeRoom();
  says('Chef, one.');
  says('Chef, two.');
  room.took(2);
  room.lost(1);
  assert.equal(room.sayWord(2), null, 'Chef has the second');
  plays('joined', { text: 'Two is done.' });
  plays('room', { text: 'First.' });
  says('Chef, a long', { more: true, chain: 'b' });
  plays('room', { text: 'Second.' });
  says('Chef, three.');
  const [long] = room.lost(3);
  room.lost(4);
  assert.equal(long.text, 'Chef, a long');
  assert.deepEqual(says('one.', { continued: true, chain: 'b' }).to, 'room');
  const { turn } = says('Chef, four.');
  assert.deepEqual(turn.background.map((p: any) => p.text), ['Chef, one.', 'First.', 'Chef, a long', 'Second.', 'Chef, three.', 'one.']);
  assert.deepEqual(Object.keys(turn.background[0]), ['speaker', 'to', 'text']);
  assert.deepEqual(room.takeBackground('room').parts.map((p: any) => p.text), ['Chef, two.', 'Two is done.', 'Chef, four.'], 'what came back as a turn is no background');
});

test('claim 5: what lost turns give back stays within the limit', () => {
  const { room, says, plays } = makeRoom();
  for (let n = 1; n <= 4; n++) {
    plays('room', { text: 'x'.repeat(KNOBS.roomBackgroundChars - 100) });
    says('Chef, go on.');
  }
  for (let n = 1; n <= 4; n++) room.lost(n);
  const { turn } = says('Chef, now.');
  assert.ok(turn.background.reduce((sum: number, p: any) => sum + p.text.length, 0) <= KNOBS.roomBackgroundChars);
  assert.equal(turn.left > 0, true);
});

test('S7: a turn or a line that began before Chef came in is not for Chef', () => {
  const { room, says } = makeRoom();
  room.join({ id: 'c2', name: 'Chef', app: 'codex' }, 1000);
  says('Did they hire Chef yet?', { guest: 'Ana', from: 900, now: 1100 });
  says('Mm-hm.', { guest: 'Ana', backchannel: true, from: 900, now: 1100 });
  assert.deepEqual([says('Chef is a good name.', { from: 900, now: 1100 }).to, says('Chef, hello.', { from: 900, now: 1100 }).to], ['room', 'room']);
  room.lineEnds({ by: 'room', ask: false, text: 'Said before.' } as any, 1200);
  assert.deepEqual(says('Chef, hello.', { from: 1300, now: 1400 }).turn.background, []);
});

test('claim 16: a link that drops gives back what Chef had not taken, and a leave throws every word away', () => {
  const dropped = makeRoom();
  dropped.says('Chef, one.');
  dropped.room.took(1);
  dropped.says('Chef, two.');
  dropped.says('Wait.', { isWait: true });
  assert.deepEqual(dropped.room.drop().map(i => i.text), ['Chef, two.'], 'not the one taken, nor the wait that both got');
  const left = makeRoom();
  left.says('Chef, one.');
  left.says('Wispy, two.');
  left.room.leave();
  left.room.join({ id: 'c2', name: 'Miso', app: 'antigravity' }, 0);
  assert.deepEqual(left.says('Miso, hello.').turn.background, []);
});

test('S9: a turn that waits 4 s for the chat\'s work is said once', () => {
  const { room, says } = makeRoom();
  const { n } = says('Chef, one.', { now: 0 });
  assert.equal(room.takeBusyDue(9000), false, 'it may be on its way');
  room.waits(n);
  assert.equal(room.takeBusyDue(3999), false);
  assert.equal(room.takeBusyDue(4000), true);
  assert.equal(room.takeBusyDue(5000), false);
  const next = says('Chef, two.', { now: 5000 }).n;
  room.waits(next);
  room.took(next);
  assert.equal(room.takeBusyDue(20_000), false, 'taken');
});

// --- the shared message file ---

test('every message of the service in the shared file is read as it is, and a bad one is none', () => {
  for (const message of Object.values(SHARED.fromService)) assert.deepEqual(readMessage(JSON.stringify(message)), message);
  const { invite, say, state } = SHARED.fromService;
  for (const bad of [
    'no json', '[]', 'null', '{"type":"hello"}',
    { ...say, more: 1 }, { ...say, text: '' }, { ...say, text: 'a'.repeat(801) }, { ...say, ask: 1 }, { ...say, after: '4' }, { ...say, after: 0 }, { ...say, id: '' }, { ...say, id: 'a'.repeat(65) },
    { ...invite, name: 'Chef 2' }, { ...invite, name: 'a'.repeat(25) }, { ...invite, app: 'word' }, { ...invite, chat: '../x' },
    { ...state, is: 'gone' }, { type: 'leave' },
  ]) assert.equal(readMessage(typeof bad === 'string' ? bad : JSON.stringify(bad)), null, JSON.stringify(bad));
});

test('a turn has the fields of the shared file\'s, and the room chat\'s background lines are its own', () => {
  const { says } = makeRoom();
  const { turn } = says('Chef, hello.');
  assert.deepEqual(Object.keys(turn), Object.keys(SHARED.fromListener.turn));
  assert.deepEqual(
    backgroundLines({ parts: [{ speaker: 'the owner', to: 'Chef', text: 'How does the "build" look?' }, { speaker: 'Chef', to: null, text: 'It is green.' }], left: 3 }),
    SHARED.roomChat.lines.background,
  );
});
