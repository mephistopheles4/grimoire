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
/** The key of the first chat that joins. One that joins after it is the next number. */
const CHEF = 'joined 1';

/** What a test says of a turn beside its words, and what the room answers on it. */
type Turn = {
  person?: string | null; tag?: string | null; now?: number; from?: number; isGroup?: boolean; isProactive?: boolean; firstAfter?: string | null; isClosing?: boolean; isWait?: boolean;
  interrupted?: Record<string, string>; backchannel?: boolean; chain?: number | string; more?: boolean; continued?: boolean;
};
type Placed = { n: number; to: string; rule: string; answers: boolean; marks: string[]; turns: { to: string; turn: any }[]; turn: any };
type Line = { ask?: boolean; text?: string; part?: string; now?: number };

/** A room with Chef in it, run by Wispy. `says` places a turn at the computer, or one of a phone's with `person`; `turn` is the first joined chat's copy. */
function makeRoom() {
  const room = new Room({ knobs: KNOBS, name: () => 'Wispy' });
  room.join({ id: 'c1', name: 'Chef', app: 'codex' }, 0);
  const says = (text: string, { person = null, tag = person && `[voice from ${person} on "Kitchen"]`, now = 0, isGroup = false, isProactive = false, ...more }: Turn = {}): Placed => {
    const placed = room.place({ text, person, tag, ...more } as any, { now, isGroup, isProactive });
    return { ...placed, turn: placed.turns[0]?.turn };
  };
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
    plays(CHEF);
  },
  question({ says, plays }: ReturnType<typeof makeRoom>) {
    says('Chef, hello.');
    plays(CHEF, { ask: true });
  },
};

// [the turn, what came before it, who answers, by which rule, anything else about the turn]
const TABLE = [
  // A name opens the turn.
  ['Chef, how does the build look?', 'nothing', CHEF, 'name'],
  ['Chef. How does the build look?', 'nothing', CHEF, 'name'],
  ['Hey Chef, how does the build look?', 'nothing', CHEF, 'name'],
  ['Hey, Chef, are you there?', 'nothing', CHEF, 'name'],
  ['Yes, Chef, go ahead.', 'nothing', CHEF, 'name'],
  ['Great, Chef, do it.', 'nothing', CHEF, 'name'],
  ['Perfect. Chef, go on.', 'nothing', CHEF, 'name'],
  ['Good morning, Chef, how is it?', 'nothing', CHEF, 'name'],
  ['Okay so Chef, what is next?', 'nothing', CHEF, 'name'],
  ['chef how does the build look', 'nothing', CHEF, 'name'],
  ['Chef can you merge it?', 'nothing', CHEF, 'name'],
  ['Chef is it green?', 'nothing', CHEF, 'name'],
  ['Chef merge it please.', 'nothing', CHEF, 'name'],
  ['Chef?', 'nothing', CHEF, 'name'],
  ['Thanks, Chef.', 'nothing', CHEF, 'name'],
  ['Wispy, what do you think?', 'answer', 'room', 'name'],
  ['Hey Wispy, open the page.', 'answer', 'room', 'name'],
  ['Wispy, yes.', 'answer', 'room', 'name'],
  ['No, Wispy, not that one.', 'answer', 'room', 'name'],
  ['Wispy, ask Chef about it.', 'answer', 'room', 'name'],
  ['Chef, tell Wispy to wait.', 'nothing', CHEF, 'name'],
  // A name closes it, after a comma.
  ['How does the build look, Chef?', 'nothing', CHEF, 'name'],
  ['Go ahead, Chef.', 'nothing', CHEF, 'name'],
  ['What do you think, Wispy?', 'answer', 'room', 'name'],
  // The opening name goes before the closing one.
  ['Chef, is that right, Wispy?', 'nothing', CHEF, 'name'],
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
  ['Yes.', 'question', CHEF, 'answer'],
  ['The second one.', 'question', CHEF, 'answer'],
  ['Wispy, yes.', 'question', 'room', 'name'],
  ["That's all.", 'question', 'room', 'whole', { isClosing: true }],
  ['Yes.', 'question', 'room', 'group', { isGroup: true }],
  ['Jeff, how does the build look?', 'nothing', 'room', 'no-name'],
  // The whole room's words.
  ["That's all.", 'answer', 'room', 'whole', { isClosing: true }],
  ['Stop.', 'answer', 'room', 'whole', { isClosing: true }],
  ['Goodbye.', 'answer', 'room', 'whole', { isClosing: true }],
  ['Wait.', 'answer', 'all', 'whole', { isWait: true }],
  ['Wait.', 'nothing', 'all', 'whole', { isWait: true }],
  ['Wait, Chef, not yet.', 'nothing', CHEF, 'name'],
  // In a group a turn that names no chat gets no answer.
  ['And after that?', 'answer', 'room', 'group', { isGroup: true }],
  ['Yes.', 'answer', 'room', 'group', { isGroup: true }],
  ['Chef, yes.', 'nothing', CHEF, 'name', { isGroup: true }],
] satisfies [string, keyof typeof BEFORE, string, string, Turn?][];

// Holds incantation C105.
test('claim 3: each rule picks the chat it says, in order', () => {
  assert.ok(TABLE.length >= 40);
  for (const [text, before, to, rule, more] of TABLE) {
    for (const person of [null, 'Ana']) {
      const made = makeRoom();
      BEFORE[before](made);
      const placed = made.says(text, { ...more, person });
      assert.deepEqual([placed.to, placed.rule], [to, rule], `"${text}" after ${before}, by ${person ?? 'the computer'}`);
    }
  }
});

// Holds incantation C105.
test('GRIM-724: a turn from a phone answers the joined chat\'s question as one at the computer does, and carries the phone\'s tag', () => {
  for (const person of [null, 'Ana']) {
    const { room, says, plays } = makeRoom();
    says('Chef, merge it.', { person });
    plays(CHEF, { ask: true });
    assert.equal(room.workingWord(CHEF, 1), 'waiting');
    const { turn } = says('Yes.', { person });
    assert.deepEqual([turn.answers, turn.tag], [true, person && '[voice from Ana on "Kitchen"]']);
    assert.equal(room.workingWord(CHEF, 2), 'go on');
  }
});

test('claim 3: the rest of a turn cut for length goes where its first part went, whatever it says', () => {
  const { says } = makeRoom();
  assert.equal(says('Chef, this is a long one', { chain: 4, more: true }).to, CHEF);
  assert.deepEqual(says('Wispy, is how it goes on', { chain: 4, continued: true, more: true }).to, CHEF);
  const rest = says('and that is it.', { chain: 4, continued: true });
  assert.deepEqual([rest.to, rest.rule], [CHEF, 'rest']);
  assert.equal(says('What else?', { chain: 5, continued: true }).rule, 'no-name', 'the rest of a turn that nobody got goes by the other rules');
});

test('a name of two words, and one with marks, is heard as it is written', () => {
  assert.equal(isAddressed('Hey Old Mortlake, hello', 'Old Mortlake'), true);
  assert.equal(isAddressed('Chloe\u0301, hello', 'Chlo\u00e9'), true);
  assert.equal(isAddressed('Chefette, hello', 'Chef'), false);
});

test('S11: a turn that names the chat that left goes to the room chat, marked, and only while it is out', () => {
  const { room, says } = makeRoom();
  room.leave(CHEF);
  const placed = says('Chef, are you there?');
  assert.deepEqual([placed.to, placed.marks], ['room', ['not here: Chef']]);
  room.join({ id: 'c1', name: 'Chef', app: 'codex' }, 0);
  assert.deepEqual(says('Chef, are you there?').marks, []);
});

// --- no name: the room chat's, but for an answer to Chef's question ---

// Holds incantation C105.
test('GRIM-688: no name is for the room chat after Chef was named and answered, whether or not the room chat answered late', () => {
  for (const isLate of [false, true]) {
    const { room, says, plays } = makeRoom();
    assert.equal(says('What is on today?').to, 'room');
    const { n, to } = says('Hey, Chef, what are you up to?');
    assert.equal(to, CHEF);
    assert.equal(room.isBlocked('room'), true, 'the room chat\'s answer waits for Chef\'s');
    plays(CHEF);
    if (isLate) plays('room');
    assert.equal(room.sayWord(CHEF, n), null, 'the late answer takes nothing from Chef, who may say more');
    assert.deepEqual([says('And how long will that take?').to, says('Why is that?').to], ['room', 'room'], `late: ${isLate}`);
    assert.equal(room.sayWord(CHEF, n), 'no-floor', 'and now the owner talks with the room chat');
  }
});

// Holds incantation C105.
test('GRIM-688: a late answer of Chef\'s takes no turn from the room chat, which was named last', () => {
  const { room, says, plays } = makeRoom();
  const { n } = says('Chef, how does the build look?');
  assert.equal(says('Hey, Wispy, what are you up to?').to, 'room');
  plays('room');
  assert.equal(room.sayWord(CHEF, n), null, 'Chef still owes its answer');
  plays(CHEF);
  assert.deepEqual([says('And how long will that take?').to, says('Why is that?').to], ['room', 'room']);
});

// Holds incantation C106.
test('GRIM-689: the answer to Chef\'s question needs no name once, and only while the question is open', () => {
  const asked = () => {
    const made = makeRoom();
    made.says('Chef, merge it.');
    made.plays(CHEF, { ask: true });
    return made;
  };
  const once = asked();
  const yes = once.says('Yes.');
  assert.deepEqual([yes.to, yes.answers, once.room.sayWord(CHEF, yes.n)], [CHEF, true, null]);
  assert.equal(once.says('And the docs?').to, 'room', 'the question is closed');
  assert.equal(asked().says('Yes.', { now: 5 * MINUTE - 1 }).to, CHEF);
  assert.equal(asked().says('Yes.', { now: 5 * MINUTE }).to, 'room', 'five minutes close it');
  const elsewhere = asked();
  elsewhere.says('Wispy, what time is it?');
  assert.equal(elsewhere.says('Yes.').to, 'room', 'a turn for the room chat closed it');
  const long = asked();
  long.says('Yes, and then', { chain: 1, more: true });
  assert.equal(long.says('the docs.', { chain: 1, continued: true }).to, CHEF, 'the rest of a cut answer');
  const cut = makeRoom();
  cut.says('Chef, merge it.');
  cut.plays(CHEF, { ask: true, part: 'Shall I …', now: 1000 });
  assert.equal(cut.says('Tell me more.', { from: 1001, now: 1100 }).to, 'room', 'it began after the question was cut');
  const plain = makeRoom();
  plain.says('Chef, merge it.');
  plain.plays(CHEF, { text: 'Shall I?' });
  assert.equal(plain.says('Yes.').to, 'room', 'only `ask` makes a question');
});

// --- claim 9: who may speak ---

// Holds incantation C107.
test('claim 9: Chef speaks only to answer, in one line or more, until the room chat has a newer turn, a leave or the lapse', () => {
  const { room, says, plays } = makeRoom();
  const { n } = says('Chef, how does the build look?');
  assert.equal(room.sayWord(CHEF, n), null);
  plays(CHEF, { text: 'I look at it.' });
  assert.equal(room.sayWord(CHEF, n), null, 'the rest of its answer');
  says('Hm, no reply.', { person: 'Ana', isGroup: true });
  assert.equal(room.sayWord(CHEF, n), null, 'talk in a group that names no chat ends nothing');
  says('Wispy, and you?');
  assert.equal(room.sayWord(CHEF, n), 'no-floor');
  says('Chef, and the tests?');
  says('And you?'); // Chef still owes its answer
  assert.equal(room.sayWord(CHEF, 4), null);
  plays(CHEF);
  assert.equal(room.sayWord(CHEF, 4), 'no-floor');
  says('Chef, and now?');
  says('Wispy, and you?');
  room.tick(5 * MINUTE);
  assert.equal(room.sayWord(CHEF, 6), 'no-floor', 'the lapse ended what it owed');
  const last = says('Chef, and the docs?', { now: 5 * MINUTE }).n;
  plays(CHEF, { now: 5 * MINUTE });
  room.tick(10 * MINUTE - 1);
  assert.equal(room.sayWord(CHEF, last), null, 'until five minutes have passed');
  room.tick(10 * MINUTE);
  assert.equal(room.sayWord(CHEF, last), 'no-floor', 'and the rest of an answer');
  room.leave(CHEF);
  assert.equal(room.sayWord(CHEF, last), 'off');
});

test('claim 9: a turn for one chat holds the other\'s line until it is answered, and a later turn for the other is answered at once', () => {
  const { room, says, plays } = makeRoom();
  says('Wispy, what is next?');
  assert.equal(room.isBlocked('room'), false);
  says('Chef, how does the build look?');
  assert.equal(room.isBlocked('room'), true, 'Wispy\'s line waited when the turn for Chef came');
  assert.equal(room.isBlocked(CHEF), false);
  says('Wispy, and you?');
  assert.equal(room.isBlocked('room'), false, 'a later turn for Wispy');
  assert.equal(room.isBlocked(CHEF), true, 'and now Chef\'s waits');
  plays('room');
  assert.equal(room.isBlocked(CHEF), false);
  assert.equal(room.isBlocked('room'), true, 'an unasked line waits while Chef owes an answer');
  plays(CHEF);
  assert.equal(room.isBlocked('room'), false);
});

// Holds incantation C149.
test('GRIM-815: in a proactive group, talk that names no chat holds no other chat\'s line, and a turn that names Wispy does', () => {
  const { room, says } = makeRoom();
  const group = { isGroup: true, isProactive: true };
  says('Chef, how does the build look?', group);
  says('Pass the coffee.', group);
  assert.equal(room.isBlocked(CHEF), false);
  says('Wispy, and you?', group);
  says('And the milk.', group);
  assert.equal(room.isBlocked(CHEF), true, 'talk after it does not free Wispy of its answer');

  const asked = makeRoom();
  asked.says('Chef, how does the build look?', group);
  asked.plays('room', { ask: true });
  asked.says('Yes, do.', { ...group, firstAfter: 'room' });
  assert.equal(asked.room.isBlocked(CHEF), true, 'nor does an answer to its own question');
});

test('claim 9: while a chat has a question open the other\'s lines wait, its own do not', () => {
  for (const [by, other] of [['room', CHEF], [CHEF, 'room']]) {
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
    assert.equal(room[ask](CHEF, first), 'held');
    assert.equal(room[ask](CHEF, other), 'unknown', 'that turn was Wispy\'s');
    assert.equal(room[ask](CHEF, 99), 'unknown');
  }
  assert.equal(room.workingWord(CHEF, last), 'go on');
});

// --- claim 10: whose yes counts ---

// Holds incantation C108.
test('claim 10: `answers your question` reaches the chat that asked and no other, over every mix', () => {
  for (const asker of ['room', CHEF]) {
    const other = asker === 'room' ? CHEF : 'room';
    const [mine, theirs] = asker === 'room' ? ['Wispy', 'Chef'] : ['Chef', 'Wispy'];
    for (const isGroup of [false, true]) {
      for (const ask of [true, false]) {
        for (const person of [null, 'Ana']) {
          for (const [text, to] of [['Yes.', isGroup || !ask ? 'room' : asker], [`${mine}, yes.`, asker], [`${theirs}, yes.`, other], ['Jeff, yes.', isGroup || !ask ? 'room' : asker]]) {
            const { room, says, plays } = makeRoom();
            says(`${mine}, merge it.`, { isGroup, person });
            plays(asker, { ask, text: ask ? 'I merge it now' : 'Is it green?' }); // the mark says it, never a "?"
            const why = JSON.stringify({ asker, isGroup, ask, person, text });
            const placed = says(text, { isGroup, person });
            assert.equal(placed.to, to, why);
            assert.equal(placed.answers, ask && to === asker && placed.rule !== 'group', why);
            assert.equal(says(`${mine}, yes.`, { isGroup, person }).answers, false, `one turn closes it: ${why}`);
          }
        }
      }
    }
  }
});

test('claim 10: a question opens when its line has played or someone answers over it, and not when talk in a group cut it', () => {
  const over = makeRoom();
  over.says('Chef, merge it.');
  over.plays(CHEF, { ask: true, part: 'Shall I …' });
  assert.equal(over.says('Yes.').answers, true);
  const group = makeRoom();
  group.says('Chef, merge it.');
  group.plays(CHEF, { ask: true, part: 'Shall I …' });
  group.says('Hold on!', { person: 'Ana', isGroup: true });
  assert.equal(group.says('Yes.').answers, false);
  assert.equal(group.room.workingWord(CHEF, 1), 'waiting', 'no answer reached Chef');
});

test('claim 10: a question that closed with no answer waits until a turn of the owner\'s comes, and a hand-over does not end that', () => {
  const { room, says, plays } = makeRoom();
  const { n } = says('Chef, merge it.');
  plays(CHEF, { ask: true });
  assert.equal(room.workingWord(CHEF, n), 'waiting');
  assert.equal(says('Wispy, yes.').answers, false, 'closed, with no yes for Chef');
  room.delivered([{ text: 'Wispy, yes.', person: null }]);
  const passed = room.pass(CHEF, 0);
  assert.equal(passed.turn!.answers, false);
  assert.equal(room.workingWord(CHEF, passed.turn!.n), 'waiting', 'handed over');
  room.tick(5 * MINUTE);
  room.delivered([{ text: 'Ask the chef.', person: null }]);
  assert.equal(room.workingWord(CHEF, room.pass(CHEF, 0).turn!.n), 'waiting', 'after a lapse, handed over');
  const own = says('Chef, yes.');
  assert.equal(own.answers, false, 'the question had closed: Chef has to ask again');
  assert.equal(room.workingWord(CHEF, own.n), 'go on');
});

test('claim 10: a backchannel closes no question', () => {
  const { room, says, plays } = makeRoom();
  says('Chef, merge it.');
  plays(CHEF, { ask: true });
  assert.equal(says('Mhm.', { backchannel: true }).to, 'none');
  assert.equal(room.workingWord(CHEF, 1), 'waiting');
  assert.equal(says('Yes.').answers, true);
});

// --- what each chat gets ---

// Holds incantation C109.
test('the other chat gets every turn and line as background, in order, and not its own', () => {
  const { room, says, plays } = makeRoom();
  says('What is on today?');
  plays('room', { text: 'Two reviews.' });
  says('Can you say that again?', { person: 'Ana' });
  plays('room', { text: 'Two reviews and a build.', part: 'Two reviews …' });
  says('Hm.', { isGroup: true });
  const { turn } = says('Chef, how does the build look?');
  assert.deepEqual(turn.background, [
    { speaker: 'the owner', to: 'Wispy', text: 'What is on today?' },
    { speaker: 'Wispy', to: null, text: 'Two reviews.' },
    { speaker: 'Ana, on a phone', to: 'Wispy', text: 'Can you say that again?' },
    { speaker: 'Wispy', to: null, text: 'Two reviews …' },
    { speaker: 'the owner', to: null, text: 'Hm.' },
  ]);
  plays(CHEF, { text: 'It is green.' });
  assert.deepEqual(room.takeBackground().parts.map((p: any) => p.text), ['Chef, how does the build look?', 'It is green.']);
  assert.deepEqual(room.takeBackground().parts, [], 'each once');
  assert.deepEqual(says('Chef, and now?').turn.background, []);
});

test('the background keeps the newest 12,000 characters, whole parts, and counts what it left out', () => {
  const { says } = makeRoom();
  for (const c of 'abcd') says(c.repeat(4000));
  const { turn } = says('Chef, hello.');
  assert.deepEqual(turn.background.map((p: any) => p.text[0]), ['b', 'c', 'd']);
  assert.equal(turn.left, 1);
});

test('a hand-over gives Chef the person\'s own words, takes them out of its background, and goes for a phone\'s too', () => {
  const { room, says } = makeRoom();
  assert.equal(room.pass(CHEF, 0).word, 'refused', 'nothing was delivered yet');
  says('Ask the chef about it.');
  room.delivered([{ text: 'Ask the chef about it.', person: null }]);
  const { word, turn } = room.pass(CHEF, 0);
  assert.equal(word, 'passed');
  assert.deepEqual([turn!.heard, turn!.handed, turn!.n, turn!.background, turn!.answers], ['Ask the chef about it.', 'Wispy', 2, [], false]);
  assert.equal(room.sayWord(CHEF, 2), null, 'Chef may answer it');
  assert.equal(room.pass(CHEF, 0).word, 'refused', 'once');
  says('Ask the chef too.', { person: 'Ana' });
  room.delivered([{ text: 'Ask the chef too.', person: 'Ana', tag: '[voice from Ana on "Kitchen"]' }]);
  const phones = room.pass(CHEF, 0);
  assert.deepEqual([phones.word, phones.turn!.tag, phones.turn!.background], ['passed', '[voice from Ana on "Kitchen"]', []]);
});

test('S11: a turn that is lost goes back for the room chat once, and answers nothing', () => {
  const { room, says, plays } = makeRoom();
  says('Chef, merge it.');
  room.took(CHEF, 1);
  plays(CHEF, { ask: true });
  says('Yes.');
  const [item] = room.lost(CHEF, 2);
  assert.deepEqual([item.text, item.marks], ['Yes.', ['not here: Chef']]);
  assert.deepEqual(room.lost(CHEF, 2), []);
  assert.equal(room.workingWord(CHEF, 1), 'held', 'Chef never heard the yes');
});

// Holds incantation C107.
test('claim 9: after a lost turn or a lost "wait", a later "wait" lets Chef say nothing', () => {
  for (const isWait of [false, true]) {
    const { room, says } = makeRoom();
    const { n } = says('Chef, merge it.');
    room.lost(CHEF, isWait ? says('Wait.', { isWait }).n : n);
    const { n: last } = says('Wait.', { isWait: true });
    assert.equal(room.sayWord(CHEF, last), 'no-floor', `a lost wait: ${isWait}`);
  }
});

// Holds incantation C107.
test('claim 8: once a correction is lost, the older turn allows nothing, and a question that it closed is open for Chef again', () => {
  const { room, says, plays } = makeRoom();
  says('Chef, delete the branch.');
  says('Chef, no, keep it.');
  room.lost(CHEF, 2);
  assert.deepEqual([room.workingWord(CHEF, 1), room.sayWord(CHEF, 1)], ['held', 'held']);
  says('Chef, now merge it.');
  plays(CHEF, { ask: true });
  says('Wait.', { isWait: true });
  assert.deepEqual(room.lost(CHEF, 4), [], 'both got it');
  assert.equal(room.workingWord(CHEF, 3), 'held');
  assert.equal(room.joined.get(CHEF)!.isWaiting, true, 'no answer reached Chef');
});

// Holds incantation C121.
test('GRIM-668: with Chef in, a first turn at the PC in a group answers Wisp\'s question with no name', () => {
  const { room, says, plays } = makeRoom();
  const inGroup = (more: Turn) => ({ isGroup: true, ...more });
  plays('room', { ask: true });
  assert.deepEqual(says('Yes.', inGroup({ firstAfter: 'room' })).marks, ['answers your question', 'no name needed']);
  assert.equal(room.roomSeat.isWaiting, false);
  plays('room', { ask: true });
  assert.deepEqual(says('Yes.', inGroup({ firstAfter: null })).marks, [], 'a later one needs the name');
  assert.equal(room.roomSeat.isWaiting, true);
  plays('room', { ask: true });
  assert.deepEqual(says('Wispy, yes.', inGroup({ person: 'Ana' })).marks, ['answers your question'], 'from a phone too');
  plays('room');
  assert.deepEqual(says('Yes.', inGroup({ firstAfter: 'room' })).marks, [], 'and a yes to no question');
});

test('claim 10: a "wait" after Chef\'s question says so to Chef alone', () => {
  const { says, plays } = makeRoom();
  says('Chef, merge it.');
  plays(CHEF, { ask: true });
  const wait = says('Wait.', { isWait: true });
  assert.deepEqual([wait.marks, wait.turn.answers], [[], true]);
  plays('room', { ask: true });
  const again = says('Wait.', { isWait: true });
  assert.deepEqual([again.marks, again.turn.answers], [['answers your question'], false]);
});

// Holds incantation C105.
test('S11: a turn for the chat that left goes to the room chat, marked, and not to the one that came after it', () => {
  const { room, says, plays } = makeRoom();
  room.leave(CHEF);
  const max = room.join({ id: 'c2', name: 'Max', app: 'codex' }, 0);
  plays('room', { ask: true });
  const placed = says('Chef, yes, delete the branch.', { more: true, chain: 'a' });
  assert.deepEqual([placed.to, placed.rule, placed.marks], ['room', 'gone', ['not here: Chef']], 'a yes to Chef is none to Wisp');
  assert.deepEqual([says('and the tag.', { continued: true, chain: 'a' }).rule, room.roomSeat.isWaiting], ['gone', true]);
  assert.equal(says('Max, hello.').to, max);
  plays(max, { ask: true });
  const late = says('Chef, yes.');
  assert.deepEqual([late.to, late.rule, late.answers], ['room', 'gone', false], 'nor to Max, who has just asked');
  room.leave(max);
  room.join({ id: 'c3', name: 'Zoe', app: 'codex' }, 0);
  assert.deepEqual([says('Chef, stop it.').marks, says('Max, stop it.').marks], [['not here: Chef'], ['not here: Max']]);
});

// Holds incantation C111.
test('S11: the room chat keeps what it has not read, and its open question, when another chat joins', () => {
  const { room, says, plays } = makeRoom();
  plays(CHEF, { text: 'The build is red.' });
  room.leave(CHEF);
  const max = room.join({ id: 'c2', name: 'Max', app: 'codex' }, 0, { isWaiting: true });
  assert.deepEqual(room.takeBackground().parts.map((part: any) => part.text), ['The build is red.']);
  assert.deepEqual([room.roomSeat.isWaiting, room.joined.get(max)!.isWaiting], [true, false]);
  assert.deepEqual(says('Max, hello.').turn.background, []);
});

// Holds incantation C107.
test('S11: a lost "wait" ends the answer that Chef owes, and an older lost turn does not undo a later one', () => {
  const { room, says, plays } = makeRoom();
  says('Chef, merge it.');
  says('Wait.', { isWait: true });
  room.lost(CHEF, 2);
  assert.equal(room.isBlocked('room'), false);
  says('Chef, merge it.');
  plays(CHEF, { ask: true });
  says('Chef, no.');
  says('Chef, yes, do it.');
  room.took(CHEF, 5);
  room.lost(CHEF, 4);
  assert.equal(room.workingWord(CHEF, 5), 'go on');
  plays(CHEF, { ask: true });
  says('Chef, no.');
  says('Chef, yes, do it.');
  room.lost(CHEF, 6);
  room.lost(CHEF, 7);
  assert.equal(room.joined.get(CHEF)!.isWaiting, true, 'no answer reached Chef');
});

// Holds incantation C105.
test('claim 3: the rest of a cut turn that named nobody in a group counts for no chat either', () => {
  const { room, says, plays } = makeRoom();
  plays('room', { ask: true });
  room.tick(KNOBS.roomQuestionMs); // the question closed with no answer
  says('We went on and on', { isGroup: true, more: true, chain: 'a' });
  const rest = says('and on.', { isGroup: true, continued: true, chain: 'a' });
  assert.deepEqual([rest.to, rest.rule], ['room', 'group']);
  assert.deepEqual([room.roomSeat.isWaiting, room.roomSeat.owes], [true, null]);
});

// Holds incantation C107.
test('S11: a lost turn ends no answer that Chef owes for another, takes the rest of its cut turn along, and is read in its place', () => {
  const { room, says, plays } = makeRoom();
  says('Chef, one.');
  says('Chef, two.');
  room.took(CHEF, 2);
  room.lost(CHEF, 1);
  assert.equal(room.sayWord(CHEF, 2), null, 'Chef has the second');
  plays(CHEF, { text: 'Two is done.' });
  plays('room', { text: 'First.' });
  says('Chef, a long', { more: true, chain: 'b' });
  plays('room', { text: 'Second.' });
  says('Chef, three.');
  const [long] = room.lost(CHEF, 3);
  room.lost(CHEF, 4);
  assert.equal(long.text, 'Chef, a long');
  assert.deepEqual(says('one.', { continued: true, chain: 'b' }).to, 'room');
  const { turn } = says('Chef, four.');
  assert.deepEqual(turn.background.map((p: any) => p.text), ['Chef, one.', 'First.', 'Chef, a long', 'Second.', 'Chef, three.', 'one.']);
  assert.deepEqual(Object.keys(turn.background[0]), ['speaker', 'to', 'text']);
  assert.deepEqual(room.takeBackground().parts.map((p: any) => p.text), ['Chef, two.', 'Two is done.', 'Chef, four.'], 'what came back as a turn is no background');
});

test('claim 5: what lost turns give back stays within the limit', () => {
  const { room, says, plays } = makeRoom();
  for (let n = 1; n <= 4; n++) {
    plays('room', { text: 'x'.repeat(KNOBS.roomBackgroundChars - 100) });
    says('Chef, go on.');
  }
  for (let n = 1; n <= 4; n++) room.lost(CHEF, n);
  const { turn } = says('Chef, now.');
  assert.ok(turn.background.reduce((sum: number, p: any) => sum + p.text.length, 0) <= KNOBS.roomBackgroundChars);
  assert.equal(turn.left > 0, true);
});

// Holds incantation C109.
test('S7: a turn or a line that began before Chef came in is not for Chef', () => {
  const { room, says } = makeRoom();
  room.leave(CHEF);
  room.join({ id: 'c2', name: 'Chef', app: 'codex' }, 1000);
  says('Did they hire Chef yet?', { person: 'Ana', from: 900, now: 1100 });
  says('Mm-hm.', { person: 'Ana', backchannel: true, from: 900, now: 1100 });
  assert.deepEqual([says('Chef is a good name.', { from: 900, now: 1100 }).to, says('Chef, hello.', { from: 900, now: 1100 }).to], ['room', 'room']);
  room.lineEnds({ by: 'room', ask: false, text: 'Said before.' } as any, 1200);
  assert.deepEqual(says('Chef, hello.', { from: 1300, now: 1400 }).turn.background, []);
});

test('claim 16: a link that drops gives back what Chef had not taken, and a leave throws every word away', () => {
  const dropped = makeRoom();
  dropped.says('Chef, one.');
  dropped.room.took(CHEF, 1);
  dropped.says('Chef, two.');
  dropped.says('Wait.', { isWait: true });
  assert.deepEqual(dropped.room.drop(CHEF).map(i => i.text), ['Chef, two.'], 'not the one taken, nor the wait that both got');
  const left = makeRoom();
  left.says('Chef, one.');
  left.says('Wispy, two.');
  left.room.leave(CHEF);
  left.room.join({ id: 'c2', name: 'Miso', app: 'antigravity' }, 0);
  assert.deepEqual(left.says('Miso, hello.').turn.background, []);
});

test('S9: a turn that waits 4 s for the chat\'s work is said once', () => {
  const { room, says } = makeRoom();
  const busyAt = (now: number) => room.takeBusyDue(now).map((seat: any) => seat.name);
  const { n } = says('Chef, one.', { now: 0 });
  assert.deepEqual(busyAt(9000), [], 'it may be on its way');
  room.waits(CHEF, n);
  assert.deepEqual(busyAt(3999), []);
  assert.deepEqual(busyAt(4000), ['Chef']);
  assert.deepEqual(busyAt(5000), []);
  const next = says('Chef, two.', { now: 5000 }).n;
  room.waits(CHEF, next);
  room.took(CHEF, next);
  assert.deepEqual(busyAt(20_000), [], 'taken');
});

// --- the shared message file ---

test('every message of the service in the shared file is read as it is, and a bad one is none', () => {
  for (const message of Object.values(SHARED.fromService)) assert.deepEqual(readMessage(JSON.stringify(message)), message);
  const { invite, say, state } = SHARED.fromService;
  assert.deepEqual(readMessage(JSON.stringify({ ...invite, name: null })), { ...invite, name: null }, 'the listener names that chat');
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

// --- several chats (GRIM-749): Wispy runs voice, and Chef, Pippa and Trevor joined it ---

const [PIPPA, TREVOR] = ['joined 2', 'joined 3'];

function makeFull() {
  const made = makeRoom();
  made.room.join({ id: 'c2', name: 'Pippa', app: 'claude-code' }, 0);
  made.room.join({ id: 'c3', name: 'Trevor', app: 'antigravity' }, 0);
  return made;
}
/** The chat has asked, in answer to a turn of its own. */
function asks({ says, plays }: ReturnType<typeof makeRoom>, by: string, now = 0) {
  const name = { room: 'Wispy', [CHEF]: 'Chef', [PIPPA]: 'Pippa', [TREVOR]: 'Trevor' }[by];
  const { n } = says(`${name}, look at it.`, { now });
  plays(by, { ask: true, now });
  return n;
}
const parts = (background: { text: string }[]) => background.map(({ text }) => text);
/** Said right after that chat's line, in a room with one person or with more. */
const RIGHT_AFTER = [false, true].map(isGroup => ({ isGroup, right: (by: string): Turn => ({ isGroup, firstAfter: by }) }));

// Holds incantation C105.
test('GRIM-749: with three chats in, each rule sends a turn to one of them, and only a "wait" to all', () => {
  const rows: [string, string, string, string[], Turn?][] = [
    ["That's all.", 'room', 'whole', [], { isClosing: true }],
    ['Wait.', 'all', 'whole', [CHEF, PIPPA, TREVOR], { isWait: true }],
    ['Pippa, how is the build?', PIPPA, 'name', [PIPPA]],
    ['How is the build, Pippa?', PIPPA, 'name', [PIPPA]],
    ['Chef, ask Pippa about it.', CHEF, 'name', [CHEF]],
    ['Trevor, is that right, Chef?', TREVOR, 'name', [TREVOR]],
    ["Chef said it's done.", 'room', 'no-name', []],
    ['And after that?', 'room', 'no-name', []],
    ['Mm-hm.', 'none', 'no-name', [], { backchannel: true }],
  ];
  for (const person of [null, 'Ana']) {
    for (const [text, to, rule, woken, more] of rows) {
      const placed = makeFull().says(text, { ...more, person });
      assert.deepEqual([placed.to, placed.rule, placed.turns.map(turn => turn.to)], [to, rule, woken], `"${text}" by ${person ?? 'the computer'}`);
    }
    const made = makeFull();
    made.says('Pippa, a long one', { chain: 1, more: true, person });
    assert.deepEqual(made.says('Chef, is how it goes on.', { chain: 1, continued: true, person }).turns.map(turn => turn.to), [PIPPA], 'the rest of a cut turn');
    made.room.leave(TREVOR);
    const gone = made.says('Trevor, are you there?', { person });
    assert.deepEqual([gone.to, gone.marks, gone.turns], ['room', ['not here: Trevor'], []]);
    made.says('Pippa, another long one', { chain: 2, more: true, person });
    made.room.leave(PIPPA);
    assert.equal(made.says('and how it ends.', { chain: 2, continued: true, person }).to, 'room', 'the rest of a turn for a chat that left');
  }
});

test('GRIM-749: after a "wait" nobody owes an answer to it, and each chat reads the same number', () => {
  const { room, says } = makeFull();
  const { turns, n } = says('Wait.', { isWait: true });
  assert.deepEqual(turns.map(({ turn }) => turn.n), [n, n, n]);
  for (const key of [CHEF, PIPPA, TREVOR]) assert.deepEqual([room.sayWord(key, n), room.isBlocked(key)], ['no-floor', false]);
  assert.equal(room.isBlocked('room'), false);
});

test('GRIM-749: every other chat reads of a turn and of a line, and the one it was for or by does not', () => {
  const { says, plays, room } = makeFull();
  says('Chef, one.');
  plays(CHEF, { text: 'One is done.' });
  assert.deepEqual(says('Pippa, two.').turn.background, [
    { speaker: 'the owner', to: 'Chef', text: 'Chef, one.' },
    { speaker: 'Chef', to: null, text: 'One is done.' },
  ]);
  assert.deepEqual(parts(says('Trevor, three.').turn.background), ['Chef, one.', 'One is done.', 'Pippa, two.']);
  assert.deepEqual(parts(says('Chef, four.').turn.background), ['Pippa, two.', 'Trevor, three.']);
  assert.deepEqual(parts(room.takeBackground().parts), ['Chef, one.', 'One is done.', 'Pippa, two.', 'Trevor, three.', 'Chef, four.']);
});

// Holds incantation C105, incantation C109.
test('GRIM-749: what began before a chat joined never reaches it, by its name, as background, by a "wait" or by a hand-over', () => {
  const { room, says, plays } = makeRoom();
  room.join({ id: 'c2', name: 'Pippa', app: 'codex' }, 0);
  room.leave(PIPPA);
  room.delivered([{ text: 'Ask her.', person: null, from: 900 }]);
  room.lineStarts({ by: CHEF, ask: false }, 950);
  const again = room.join({ id: 'c9', name: 'Pippa', app: 'codex' }, 1000);
  room.lineEnds({ by: CHEF, ask: false, text: 'Before Pippa.' } as any, 1050);
  assert.equal(room.pass(again, 1050).word, 'refused');
  const early = { from: 900, now: 1100 };
  const named = says('Pippa, are you there?', early);
  assert.deepEqual([named.to, named.rule, named.marks], ['room', 'gone', ['not here: Pippa']], 'she counts as the one who left');
  const { turns } = says('Wait.', { ...early, isWait: true });
  assert.deepEqual(turns.map(({ to, turn }) => [to, parts(turn.background)]), [[CHEF, ['Pippa, are you there?']]]);
  assert.equal(says('Chef, hello.', early).to, CHEF, 'the others go on as before');
  says('Mm-hm.', { ...early, backchannel: true });
  const now = says('Pippa, hello.', { from: 1200, now: 1300 });
  assert.deepEqual([now.to, now.marks, now.turns[0]!.turn.background], [again, [], []]);
  assert.deepEqual(parts(says('Chef, and you?', { from: 1400, now: 1500 }).turn.background), ['Mm-hm.', 'Pippa, hello.']);
  plays(CHEF, { text: 'After Pippa.', now: 1600 });
  assert.deepEqual(parts(says('Pippa, go on.', { from: 1700, now: 1700 }).turn.background), ['Chef, and you?', 'After Pippa.']);
});

// Holds incantation C108.
test('GRIM-749: a question that waits behind an open one is not the one a yes answers', () => {
  for (const { isGroup, right } of RIGHT_AFTER) {
    const made = makeFull();
    const { room, says, plays } = made;
    const pippas = says('Pippa, merge it.', { isGroup }).n;
    asks(made, CHEF);
    assert.equal(room.isBlocked(PIPPA), true, 'her question has to wait');
    const first = says('Yes.', right(CHEF));
    assert.deepEqual([first.to, first.turns[0]!.turn.answers, room.workingWord(PIPPA, pippas)], [CHEF, true, 'go on']);
    plays(CHEF);
    assert.equal(room.isBlocked(PIPPA), false);
    plays(PIPPA, { ask: true });
    const second = says('Yes.', right(PIPPA));
    assert.deepEqual([second.to, second.turns.map(({ turn }) => turn.answers)], [PIPPA, [true]], `a group: ${isGroup}`);
  }
});

// Holds incantation C108.
test('GRIM-749: a question that nobody answered in five minutes gets no later yes, and its chat goes on waiting', () => {
  for (const { isGroup, right } of RIGHT_AFTER) {
    const made = makeFull();
    const chefs = asks(made, CHEF);
    asks(made, PIPPA, 5 * MINUTE);
    const yes = made.says('Yes.', { ...right(PIPPA), now: 5 * MINUTE });
    assert.deepEqual([yes.to, yes.turns[0]!.turn.answers], [PIPPA, true]);
    assert.equal(made.room.workingWord(CHEF, chefs), 'waiting', `a group: ${isGroup}`);
    assert.equal(made.room.workingWord(PIPPA, yes.n), 'go on');
  }
});

// Holds incantation C106, incantation C108.
test('GRIM-749: a yes after the line of a chat that left answers nobody\'s question', () => {
  for (const leaves of ['leave', 'drop'] as const) {
    for (const { isGroup, right } of RIGHT_AFTER) {
      const { room, says, plays } = makeFull();
      says('Wispy, merge it.', { isGroup });
      plays('room', { ask: true });
      says('Hm.', { ...right('room'), firstAfter: null, person: 'Ana' });
      plays(CHEF);
      room[leaves](CHEF);
      assert.equal(room.joined.has(CHEF), false);
      const yes = says('Yes.', right(CHEF));
      assert.deepEqual([yes.to, yes.answers, yes.marks], ['room', false, []], `${leaves}, a group: ${isGroup}`);
    }
  }
  const made = makeFull();
  asks(made, CHEF);
  made.room.leave(CHEF);
  assert.deepEqual([made.room.isBlocked(PIPPA), made.says('Yes.').to], [false, 'room'], 'its open question goes with it');
});

// Holds incantation C108.
test('GRIM-749: a yes to another chat by name closes the question with no answer', () => {
  for (const { isGroup, right } of RIGHT_AFTER) {
    for (const [asker, other, text] of [[CHEF, PIPPA, 'Pippa, yes.'], [PIPPA, CHEF, 'Chef, go ahead.']] as const) {
      const made = makeFull();
      const n = asks(made, asker);
      const yes = made.says(text, right(asker));
      assert.deepEqual([yes.to, yes.answers, yes.turns[0]!.turn.answers], [other, false, false]);
      assert.equal(made.room.workingWord(asker, n), 'waiting');
      assert.equal(made.says('Yes.', { isGroup }).to, 'room', `closed, a group: ${isGroup}`);
    }
  }
});

// Holds incantation C108.
test('GRIM-749: a yes to the room chat\'s question is no joined chat\'s, whose line waited', () => {
  for (const { isGroup, right } of RIGHT_AFTER) {
    const { room, says, plays } = makeFull();
    says('Chef, look at it.', { isGroup });
    says('Wispy, merge it.', { isGroup });
    plays('room', { ask: true });
    assert.equal(room.isBlocked(CHEF), true);
    const yes = says('Yes.', right('room'));
    assert.deepEqual([yes.to, yes.answers, yes.turns, yes.marks], ['room', true, [], isGroup ? ['answers your question', 'no name needed'] : ['answers your question']]);
  }
});

// Holds incantation C106.
test('GRIM-749: in a group a bare yes answers a joined chat only as the first turn after its question was heard whole', () => {
  const group = (firstAfter: string | null, more: Turn = {}): Turn => ({ isGroup: true, firstAfter, ...more });
  const asked = () => {
    const made = makeFull();
    asks(made, CHEF);
    return made;
  };
  const first = asked().says('Yes.', group(CHEF));
  assert.deepEqual([first.to, first.rule, first.marks, first.turn.answers], [CHEF, 'answer', [], true]);

  const late = asked();
  assert.equal(late.says('Hm, let me think.', group(CHEF, { person: 'Ana' })).to, CHEF, 'Ana was first');
  assert.equal(late.says('Yes.', group(null)).to, 'room', 'and the yes is not');

  assert.equal(asked().says('Yes.', group(CHEF, { now: 5 * MINUTE })).to, 'room', 'after five minutes');

  const cut = makeFull();
  cut.says('Chef, merge it.');
  cut.plays(CHEF, { ask: true, part: 'Shall I …' });
  assert.equal(cut.says('Yes.', group(null)).to, 'room', 'one that cut the line needs the name');

  const told = makeFull();
  told.says('Chef, merge it.');
  told.plays(CHEF, { text: 'It is merged.' });
  assert.equal(told.says('Great.', group(CHEF)).to, 'room', 'a line that asked nothing');

  const sound = asked();
  assert.equal(sound.says('Mm-hm.', group(CHEF, { backchannel: true })).to, 'none');
});

// Holds incantation C107.
test('GRIM-749: a chat\'s line waits for any other chat, and it adds to its answer until any other has a newer turn', () => {
  const { room, says, plays } = makeFull();
  const chefs = says('Chef, one.').n;
  const pippas = says('Pippa, two.').n;
  assert.deepEqual([CHEF, PIPPA, 'room'].map(by => room.isBlocked(by)), [true, false, true], 'the newer turn is answered first');
  plays(PIPPA);
  assert.deepEqual([CHEF, 'room'].map(by => room.isBlocked(by)), [false, true]);
  plays(CHEF);
  assert.equal(room.isBlocked('room'), false);
  assert.deepEqual([room.sayWord(CHEF, chefs), room.sayWord(PIPPA, pippas)], ['no-floor', null]);
  says('Trevor, three.');
  assert.equal(room.sayWord(PIPPA, pippas), 'no-floor');
  plays(TREVOR, { ask: true });
  assert.deepEqual([CHEF, PIPPA, 'room', TREVOR].map(by => room.isBlocked(by)), [true, true, true, false], 'his open question');
});

// Holds incantation C111.
test('GRIM-749: a link that drops gives one chat\'s turns back once, and the others keep their question, turns and background', () => {
  const made = makeFull();
  const { room, says } = made;
  says('Chef, one.');
  const pippas = asks(made, PIPPA);
  assert.deepEqual(room.drop(CHEF).map(({ text, marks }: any) => [text, marks]), [['Chef, one.', ['not here: Chef']]]);
  assert.deepEqual(room.drop(CHEF), []);
  assert.deepEqual([...room.joined.keys()], [PIPPA, TREVOR]);
  assert.equal(room.workingWord(PIPPA, pippas), 'waiting');
  const yes = says('Yes.');
  assert.deepEqual([yes.to, yes.turns[0]!.turn.answers], [PIPPA, true]);
  assert.deepEqual(parts(says('Trevor, go on.').turn.background), ['Chef, one.', 'Pippa, look at it.', 'A line.', 'Yes.']);
});

test('GRIM-749: a cut line\'s heard part goes with the turn of the chat that said it, and no other\'s', () => {
  const { says } = makeFull();
  const interrupted = { [PIPPA]: 'The build is …' };
  assert.deepEqual(says('Wait.', { isWait: true, interrupted }).turns.map(({ turn }) => turn.interrupted), [null, 'The build is …', null]);
});

test('GRIM-749: chats leave in any order, and the last one takes the room with it', () => {
  const { room, says } = makeFull();
  room.leave(PIPPA);
  assert.equal(says('Chef, one.').to, CHEF);
  room.leave(CHEF);
  assert.deepEqual([says('Trevor, two.').to, says('Chef, three.').marks, says('Pippa, four.').marks], [TREVOR, ['not here: Chef'], ['not here: Pippa']]);
  room.leave(TREVOR);
  assert.deepEqual([room.isShared, room.isBlocked('room')], [false, false]);
  assert.equal(room.join({ id: 'c4', name: 'Chef', app: 'codex' }, 0), 'joined 4', 'no key comes twice');
  assert.equal(says('Chef, five.').n > 4, true, 'nor does a number');
});
