// Tests of an answer that asks for its turn in a group room (GRIM-815; docs/spec/incantation/04-claims.md): the word it
// says, the short silence it takes, and what is left alone. On the listener rig's fakes, its clock and mocked timers.
// Tones and silence only.

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { ASK_WORDS, softWord } from '../skills/incantation/scripts/listener/ask-turn.mjs';
import { FRENCH } from '../skills/incantation/scripts/languages/french.mjs';
import { wavSamples } from '../skills/incantation/scripts/stream.mjs';
import { passing, byNow, cli, comes, heldRig, rig, spoken, until, wait } from './incantation-listen-fixture.mts';
import type { HeldRig, Rig, RigOptions } from './incantation-listen-fixture.mts';
import { CHEF, frenchPart, openRoom, voicedEngine } from './incantation-room-fixture.mts';
import type { Room } from './incantation-room-fixture.mts';

const ANA = '[voice from Ana on "Kitchen"]';
const ROOM = 1000;
const VOICE = 3163;
const FRAME = 30;
const ANSWER = 'The tests are green.';
const loopTurn = () => new Promise(done => setImmediate(done));
const tone = (amp: number) => {
  const b = Buffer.alloc(960);
  for (let i = 0; i < 480; i++) b.writeInt16LE(i % 2 ? amp : -amp, i * 2);
  return b;
};
/** An echo canceller that changes nothing. */
const passThroughAec = () => ({ active: true, ready: Promise.resolve(true), process: async (frame: Buffer) => frame, close() {} });
/** What each play of a line or a word says, without the voice of it. */
const saysOf = (r: Rig) => r.player.plays.map(play => String(play.wav).replace(/^RIFF-line \w+: /, ''));
const isWord = (text: string) => ([...ASK_WORDS, ...FRENCH.words.ask] as string[]).includes(text);

/** The listener's side of the phone pipe, as the listener calls it. */
type On = { open(n: number, tag: string): void; samples(n: number, body: Buffer): void; room(peers: number): void };
type AskOptions = RigOptions & { texts?: string[]; peers?: number; held?: boolean; joins?: boolean; wordMs?: number };
type AskRig = Rig & {
  on: On; copies: string[]; at: number[];
  /** So many ms of sound at the PC's mic, and at the phone's when a level is given for it. */
  sound: (ms: number, pc: number, phone?: number) => Promise<void>;
  say: (text?: string) => { answer: Promise<unknown> };
  ask: HeldRig['ask'];
  /** Ends the listener, and then the mocked clock, for a test that starts another: a timer that is left would keep the program open. */
  over: () => Promise<void>;
  /** With `joins`: the joined chat's end of its link. */
  chef: Room;
};

/** A listener with another person's phone in the room, or `peers` of them. A word that plays ends by itself after `wordMs`. */
async function group(t: TestContext, { texts = [], peers = 1, held = false, joins = false, wordMs = 600, ...options }: AskOptions = {}): Promise<AskRig> {
  let on: On | undefined;
  const copies: string[] = [];
  const engine = options.engine ?? voicedEngine({ text: () => texts.shift() ?? 'Pass the coffee.' });
  const r = (held ? heldRig : rig)({
    ...options,
    settings: { endOfSpeechMs: 1500, cues: [], customCues: [], ...options.settings },
    engine,
    knobs: { perMinute: 1000, ...options.knobs },
    source: async (given: { on: On }) => {
      on = given.on;
      return { at: () => null, isJoined: () => false, send: (wav: unknown) => (copies.push(String(wav)), null), close() {}, muted() {}, dropped() {}, failAll() {} };
    },
  }) as unknown as AskRig;
  t.after(r.cleanup);
  // Before the start: a timer made on the real clock can't be cleared on the mocked one, and would keep the program open.
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  const listener = await r.start();
  t.after(() => listener.stop());
  assert.match(await (held ? r.ask('wait') : wait(r.home)), /^ready /m);
  r.over = async () => {
    await listener.stop();
    t.mock.timers.reset();
  };
  r.on = on!;
  r.copies = copies;
  r.at = [];
  if (peers > 0) {
    r.on.room(peers);
    r.on.open(1, ANA);
  }
  if (joins) {
    r.chef = openRoom(r.home);
    t.after(() => r.chef.socket.destroy());
    assert.equal(await r.chef.asks(CHEF), `in ${CHEF.name}`);
    await until(() => r.player.plays.length === 1 || void t.mock.timers.tick(FRAME), 'the hello plays');
    r.player.plays[0].end();
    await until(() => engine.synthesized.filter(isWord).length === 2 * ASK_WORDS.length, 'the words of both chats are made');
  }
  const ends = new Map<number, number>();
  const step = async (pc: number, phone: number) => {
    r.push(pc);
    if (peers > 0) r.on.samples(1, tone(phone));
    await loopTurn();
    t.mock.timers.tick(FRAME);
    await loopTurn();
    await loopTurn();
    for (let i = r.at.length; i < r.player.plays.length; i++) {
      r.at.push(r.t);
      if (isWord(saysOf(r)[i])) ends.set(i, r.t + wordMs);
    }
    for (const [i, at] of ends) {
      if (r.t < at) continue;
      ends.delete(i);
      r.player.plays[i].end();
    }
  };
  r.sound = async (ms, pc, phone = ROOM) => {
    for (let i = 0; i < Math.round(ms / FRAME); i++) await step(pc, phone);
  };
  r.say = (text = ANSWER) => ({ answer: spoken(r, text) });
  await r.sound(1020, ROOM);
  if (peers > 0) await until(() => ASK_WORDS.every(word => engine.synthesized.includes(word)), 'the words are made');
  return r;
}
/** Waits until the line's audio is made, so the listener holds it back from here on. */
const isMade = (r: Rig, text = ANSWER) => until(() => r.engine.synthesized.includes(text), 'the audio of the line is made');

// Holds incantation C148, incantation C149.
test('GRIM-815: in a lively group room a ready answer says a word and plays in the next short silence', async t => {
  const r = await group(t);
  await r.sound(600, VOICE);
  const { answer } = r.say();
  await isMade(r);
  await r.sound(1800, VOICE);
  assert.deepEqual(saysOf(r), [], 'nothing before the answer has waited 2 s');
  await r.sound(2600, VOICE);
  assert.deepEqual(saysOf(r), ['Hey!']);
  await r.sound(660, ROOM);
  await r.sound(600, VOICE, VOICE);
  assert.deepEqual(saysOf(r), ['Hey!', ANSWER]);
  assert.equal(await comes(answer, 'the answer is said'), 'speaking\n');
  assert.deepEqual(r.copies.map(copy => copy.replace(/^RIFF-line \w+: /, '')), ['Hey!', ANSWER], 'the phones get both');
});

// Holds incantation C149.
test('GRIM-815: when everyone falls silent as the word begins, the answer waits for the word and 0.6 s more', async t => {
  // The longer word outlasts the end-of-speech wait, so no turn is open any more when it ends.
  for (const wordMs of [900, 2100]) {
    const r = await group(t, { wordMs });
    await r.sound(600, VOICE);
    const { answer } = r.say();
    await isMade(r);
    for (let i = 0; i < 200 && saysOf(r).length === 0; i++) await r.sound(FRAME, VOICE);
    assert.deepEqual(saysOf(r), ['Hey!']);
    await r.sound(wordMs + 540, ROOM);
    assert.deepEqual(saysOf(r), ['Hey!'], 'not over the word, nor right at its end');
    await r.sound(180, ROOM);
    assert.equal(await comes(answer, 'the answer is said'), 'speaking\n');
    assert.ok(r.at[1] - r.at[0] >= wordMs + 600);
    await r.over();
  }
});

// Holds incantation C148.
test('GRIM-815: an answer that comes due in a silence that is long enough goes with no word', async t => {
  const r = await group(t);
  await r.sound(600, VOICE);
  const { answer } = r.say();
  await isMade(r);
  await r.sound(1200, VOICE);
  await r.sound(1200, ROOM);
  assert.equal(await comes(answer, 'the answer is said'), 'speaking\n');
  assert.deepEqual(saysOf(r), [ANSWER]);
});

// Holds incantation C148.
test('GRIM-815: the 12 s between words hold for the whole room, and an answer they keep silent takes the next silence', async t => {
  const r = await group(t);
  for (const text of ['One.', 'Two.']) {
    await r.sound(600, VOICE);
    const { answer } = r.say(text);
    await isMade(r, text);
    await r.sound(3500, VOICE);
    await r.sound(720, ROOM);
    assert.equal(await comes(answer, `"${text}" is said`), 'speaking\n');
    r.player.plays.at(-1)!.end();
    await r.sound(300, ROOM);
  }
  assert.deepEqual(saysOf(r), ['Hey!', 'One.', 'Two.']);
});

// Holds incantation C148, incantation C149.
test('GRIM-815: with no short silence on every mic the answer never plays: three words in order, then say-failed at 45 s', async t => {
  const r = await group(t);
  await r.sound(600, VOICE);
  const { answer } = r.say();
  await isMade(r);
  const from = r.t;
  // Each mic leaves silences, and never both at once for 0.6 s.
  for (let ms = 0; ms < 46_000; ms += 2000) {
    await r.sound(1000, VOICE, ROOM);
    await r.sound(540, ROOM, ROOM);
    await r.sound(460, ROOM, VOICE);
  }
  assert.equal(await comes(answer, 'the answer is given up'), 'say-failed\n');
  assert.deepEqual(saysOf(r), ['Hey!', 'Oh!', 'Um...']);
  assert.ok(r.at[0] - from >= 2000);
  assert.ok(r.at[1] - r.at[0] >= 12_000 && r.at[2] - r.at[1] >= 12_000);
});

// Holds incantation C148.
test('GRIM-815: the next answer takes the next word, and one that finds quiet says none', async t => {
  const r = await group(t);
  for (const text of ['One.', 'Two.']) {
    await r.sound(600, VOICE);
    const { answer } = r.say(text);
    await isMade(r, text);
    await r.sound(13_000, VOICE);
    await r.sound(660, ROOM);
    assert.equal(await comes(answer, `"${text}" is said`), 'speaking\n');
    r.player.plays.at(-1)!.end();
    await r.sound(3000, ROOM);
  }
  const { answer } = r.say('Three.');
  await isMade(r, 'Three.');
  await r.sound(300, ROOM);
  assert.equal(await comes(answer, 'the third is said'), 'speaking\n');
  assert.deepEqual(saysOf(r), ['Hey!', 'One.', 'Oh!', 'Two.', 'Three.']);
});

// Holds incantation C148.
test('GRIM-815: an answer whose words are not ready takes the same silence with no word', async t => {
  const engine = voicedEngine({ text: () => 'Pass the coffee.' });
  const made = engine.synthesize as (text: string, voice?: string) => Promise<Buffer<ArrayBuffer>>;
  engine.synthesize = async (text: string, voice?: string) => {
    const wav = await made(text, voice);
    return isWord(text) ? (null as never) : wav;
  };
  const r = await group(t, { engine });
  await r.sound(600, VOICE);
  const { answer } = r.say();
  await isMade(r);
  await r.sound(4400, VOICE);
  await r.sound(660, ROOM);
  assert.equal(await comes(answer, 'the answer is said'), 'speaking\n');
  assert.deepEqual(saysOf(r), [ANSWER]);
});

// Holds incantation C150.
test('GRIM-815: with no other person\'s phone in the room no word is made or said, and talk holds the answer as before', async t => {
  const r = await group(t, { peers: 0 });
  await r.sound(600, VOICE);
  const { answer } = r.say();
  await isMade(r);
  await r.sound(4400, VOICE);
  await r.sound(1400, ROOM);
  assert.deepEqual(saysOf(r), []);
  await r.sound(300, ROOM);
  assert.equal(await comes(answer, 'the answer is held'), 'say-held\n');
  assert.deepEqual(r.engine.synthesized.filter(isWord), []);
});

// Holds incantation C151.
test('GRIM-815: in a group room talk that names no chat holds no answer and is delivered, and a turn that names Wisp holds it', async t => {
  const r = await group(t, { texts: ['Pass the coffee.', 'Wisp, use the other branch.'] });
  // A turn kept before the answer comes, and not delivered yet.
  await r.sound(900, VOICE);
  await r.sound(1600, ROOM);
  await until(() => r.engine.answered === 1, 'the talk is text');
  await r.sound(600, VOICE);
  const { answer } = r.say();
  await isMade(r);
  await r.sound(1600, ROOM);
  assert.equal(await comes(answer, 'the answer is held'), 'say-held\n');
  assert.deepEqual(saysOf(r), []);
  const out = await wait(r.home);
  assert.match(out, /^Heard: "Pass the coffee\."$/m);
  assert.match(out, /^Heard: "Wisp, use the other branch\."$/m);
});

// Holds incantation C151.
test('GRIM-815: an answer written before talk was delivered still plays, and one written before a named turn is held', async t => {
  for (const [text, says] of [['Pass the coffee.', 'speaking'], ['Wisp, use the other branch.', 'say-held']] as const) {
    const r = await group(t, { held: true, texts: [text] });
    await r.sound(900, VOICE);
    await r.sound(1700, ROOM);
    const out = String(await r.ask('wait'));
    assert.match(out, new RegExp(`^Heard: "${text}"$`, 'm'));
    assert.equal(/^room talk$/m.test(out), says === 'speaking', 'only talk for no chat has the mark');
    const answer = r.ask('say', { text: ANSWER, seen: 1 });
    await r.sound(300, ROOM);
    assert.equal(await comes(answer, 'the answer is settled'), says);
    await r.over();
  }
});

// Holds incantation C151.
test('GRIM-815: the first turn after a line of Wisp\'s, with no name, holds the next line', async t => {
  const r = await group(t, { texts: ['No, the other one.'] });
  const first = r.say('Shall I use this branch?');
  await isMade(r, 'Shall I use this branch?');
  await r.sound(300, ROOM);
  assert.equal(await comes(first.answer, 'the question is said'), 'speaking\n');
  r.player.plays.at(-1)!.end();
  await r.sound(600, ROOM);
  await r.sound(900, VOICE);
  const { answer } = r.say();
  await isMade(r);
  await r.sound(1700, ROOM);
  assert.equal(await comes(answer, 'the answer is held'), 'say-held\n');
});

// Holds incantation C151.
test('GRIM-815: a long talk that named Wisp in its first part holds the answer by its last', async t => {
  const r = await group(t, { texts: ['Wisp, use the other branch,', 'the one from Monday.'], knobs: { softTurnMs: 3000, maxTurnMs: 4000 } });
  await r.sound(3900, VOICE);
  await r.sound(60, ROOM);
  await until(() => r.engine.answered === 1, 'the first part is text');
  await r.sound(600, VOICE);
  const { answer } = r.say();
  await r.sound(300, VOICE);
  await r.sound(1800, ROOM);
  assert.equal(await comes(answer, 'the answer is held'), 'say-held\n');
  assert.deepEqual(saysOf(r), []);
  // Its two parts are one turn now, which still names Wisp.
  await until(() => r.engine.answered === 2, 'the last part is text');
  await r.sound(300, ROOM);
  assert.equal(await comes(r.say('They are red.').answer, 'the next answer is held'), 'say-held\n');
});

// Holds incantation C151.
test('GRIM-815: a person who pauses and then talks on over the answer stops it, with the echo canceller too', async t => {
  for (const aec of [undefined, passThroughAec()]) {
    const r = await group(t, { aec, texts: ['Pass the coffee. No, not that, the other one.'] });
    await r.sound(600, VOICE);
    const { answer } = r.say();
    await isMade(r);
    await r.sound(3600, VOICE);
    await r.sound(660, ROOM);
    assert.equal(await comes(answer, 'the answer is said'), 'speaking\n');
    const play = r.player.plays.at(-1)!;
    await r.sound(240, VOICE);
    assert.equal(play.stopped, false, 'a syllable does not stop it');
    // The canceller settles first: until then what is left of the answer in the mic could pass for a voice.
    await r.sound(aec ? 4500 : 900, VOICE);
    await r.sound(1700, ROOM);
    await until(() => play.stopped, 'the talk over the answer stops it');
    await r.over();
  }
});

// Holds incantation C151.
test('GRIM-815: what the echo canceller leaves of the answer itself does not stop it', async t => {
  let isEcho = false;
  const clean = tone(VOICE);
  const aec = { active: true, ready: Promise.resolve(true), process: async (frame: Buffer) => (isEcho ? clean : frame), close() {} };
  const r = await group(t, { aec, texts: ['Pass the coffee.'] });
  await r.sound(600, VOICE);
  const { answer } = r.say();
  await isMade(r);
  await r.sound(3600, VOICE);
  await r.sound(660, ROOM);
  assert.equal(await comes(answer, 'the answer is said'), 'speaking\n');
  isEcho = true;
  await r.sound(600, 20_000);
  isEcho = false;
  await r.sound(1700, ROOM);
  await until(() => r.engine.answered === 1, 'the sentence is text');
  await r.sound(300, ROOM);
  assert.equal(r.player.plays.at(-1)!.stopped, false);
});

// Holds incantation C151.
test('GRIM-815: words over a line, with no name, hold a line that was written before them', async t => {
  const r = await group(t, { held: true, texts: ['No, the other one.'] });
  const first = r.ask('say', { text: 'I will use this branch.', seen: 1 });
  await r.sound(300, ROOM);
  assert.equal(await comes(first, 'the first line is said'), 'speaking');
  await r.sound(900, VOICE);
  await r.sound(1700, ROOM);
  await until(() => r.player.plays.at(-1)!.stopped, 'the words stop the line');
  const out = String(await r.ask('wait'));
  assert.match(out, /^interrupted heard /m);
  assert.doesNotMatch(out, /^room talk$/m);
  assert.equal(await comes(r.ask('say', { text: ANSWER, seen: 1 }), 'the next line is held'), 'say-held');
});

// Holds incantation C151.
test('GRIM-815: talk over one line does not stop the next, when the end of the talk is judged late', async t => {
  const turnJudge = { active: true, close() {}, done: async () => 0.1 };
  const r = await group(t, { turnJudge, texts: ['Pass the coffee and'], settings: { endOfSpeechMs: 450 } });
  const first = r.say('One.');
  await isMade(r, 'One.');
  await r.sound(300, ROOM);
  assert.equal(await comes(first.answer, 'the first line is said'), 'speaking\n');
  await r.sound(600, VOICE);
  r.player.plays.at(-1)!.end();
  const second = r.say('Two.');
  await isMade(r, 'Two.');
  await r.sound(2700, ROOM);
  assert.equal(await comes(second.answer, 'the second line is said'), 'speaking\n');
  await r.sound(1500, ROOM);
  await until(() => r.engine.answered > 0, 'the talk is text');
  await r.sound(300, ROOM);
  assert.equal(r.player.plays.at(-1)!.stopped, false);
});

// Holds incantation C151.
test('GRIM-815: a sentence that began before the answer does not stop it, and words over the answer do', async t => {
  const r = await group(t, { texts: ['Pass the coffee.', 'No, the other one.'] });
  await r.sound(600, VOICE);
  const { answer } = r.say();
  await isMade(r);
  await r.sound(4400, VOICE);
  await r.sound(660, ROOM);
  assert.equal(await comes(answer, 'the answer is said'), 'speaking\n');
  const play = r.player.plays.at(-1)!;
  await r.sound(1200, ROOM);
  await until(() => r.engine.answered === 1, 'the sentence is text');
  await r.sound(300, ROOM);
  assert.equal(play.stopped, false);
  await r.sound(900, ROOM, VOICE);
  await r.sound(1600, ROOM);
  await until(() => r.engine.answered === 2, 'the words over the answer are text');
  await until(() => play.stopped, 'the words stop the answer');
});

// Holds incantation C151.
test('GRIM-815: a sentence that began before the answer and names Wisp stops it once it is text', async t => {
  const r = await group(t, { texts: ['Wisp, not that branch.'] });
  await r.sound(600, VOICE);
  const { answer } = r.say();
  await isMade(r);
  await r.sound(4400, VOICE);
  await r.sound(660, ROOM);
  assert.equal(await comes(answer, 'the answer is said'), 'speaking\n');
  await r.sound(1200, ROOM);
  await until(() => r.player.plays.at(-1)!.stopped, 'the named sentence stops the answer');
});

// Holds incantation C149, incantation C152.
test('GRIM-815: a muted computer mic holds no answer back, and a muted voice says no word', async t => {
  const r = await group(t);
  assert.equal(await cli(r.home, 'mute'), 'mic-muted\n');
  await r.sound(600, VOICE, VOICE);
  const { answer } = r.say();
  await isMade(r);
  await r.sound(4400, VOICE, VOICE);
  await r.sound(660, VOICE, ROOM);
  assert.equal(await comes(answer, 'the answer is said'), 'speaking\n');
  assert.deepEqual(saysOf(r), ['Hey!', ANSWER]);

  // Muted once the line is made: no word comes. Muted while the word sounds: the word is cut off.
  await r.over();
  for (const isOver of [false, true]) {
    const quiet = await group(t);
    await quiet.sound(600, VOICE);
    const muted = quiet.say();
    await isMade(quiet);
    for (let i = 0; isOver && i < 200 && saysOf(quiet).length === 0; i++) await quiet.sound(FRAME, VOICE);
    await cli(quiet.home, 'mute-voice');
    await quiet.sound(4400, VOICE);
    await quiet.sound(1800, ROOM);
    assert.equal(await comes(muted.answer, 'the muted answer counts as said'), 'speaking\n');
    assert.deepEqual(saysOf(quiet), isOver ? ['Hey!'] : []);
    if (isOver) assert.equal(quiet.player.plays[0].stopped, true);
    await quiet.over();
  }
});

// Holds incantation C152.
test('GRIM-815: the word that asks for a turn, heard back by a mic, is no turn, even when it is read as another word, and words said over it are heard', async t => {
  for (const [heard, isKept] of [['Num?', false], ['Wait.', true], ['Wisp?', true], ['Not now.', true], ['We need more coffee.', true]] as const) {
    let dips = 0;
    const dip = { missing: false, down: async () => (dips++, 0), up() {}, close: async () => {} };
    // The computer talks on, so the word heard on the phone is the first turn that ends.
    const r = await group(t, { texts: [heard, 'Pass the coffee.'], dip });
    await r.sound(600, VOICE);
    const { answer } = r.say();
    await isMade(r);
    for (let i = 0; i < 200 && saysOf(r).length === 0; i++) await r.sound(FRAME, VOICE);
    assert.deepEqual(saysOf(r), ['Hey!']);
    await r.sound(480, VOICE, VOICE);
    await r.sound(1700, VOICE, ROOM);
    await until(() => r.engine.answered === 1, `"${heard}" is text`);
    assert.equal(dips, 0, 'a word starts no dip');
    assert.equal(r.player.plays.length, 1);
    if (isKept) {
      const out = await wait(r.home);
      assert.match(out, new RegExp(`^Heard: "${heard.replace('?', '\\?')}"$`, 'm'));
      assert.match(out, /^plays 0$/m, 'the word is no line');
      // Words for no chat are heard, and hold nothing.
      if (['Wait.', 'Wisp?'].includes(heard)) assert.equal(await comes(answer, 'the answer is held'), 'say-held\n');
      else {
        await r.sound(1700, ROOM);
        assert.equal(await comes(answer, 'the answer is said'), 'speaking\n');
      }
    } else {
      await r.sound(1700, ROOM);
      assert.equal(await comes(answer, 'the answer is said'), 'speaking\n');
      await until(() => r.engine.answered === 2, 'the talk is text');
      const out = await wait(r.home);
      assert.deepEqual([...out.matchAll(/^Heard[^"]*"(.*)"$/gm)].map(m => m[1]), ['Pass the coffee.']);
    }
    await r.over();
  }
});

// Holds incantation C152.
test('GRIM-815: a joined chat asks in its own voice', async t => {
  const r = await group(t, { joins: true, texts: ['Chef, are the tests green?'] });
  await r.sound(900, VOICE);
  await r.sound(1600, ROOM);
  const { n } = await r.chef.turn(1);
  await r.sound(600, VOICE);
  const answer = r.chef.say(ANSWER, n);
  await isMade(r);
  await r.sound(4400, VOICE);
  await r.sound(660, ROOM);
  assert.equal(await answer, 'speaking');
  assert.deepEqual(r.player.plays.slice(-2).map(play => String(play.wav)), ['RIFF-line preston: Hey!', `RIFF-line preston: ${ANSWER}`]);
});

// Holds incantation C153.
test('GRIM-815: the voice server\'s idle before a line does not wait out the talk of a group room, and any other idle does', async t => {
  const r = await group(t, { held: true });
  await r.sound(600, VOICE);
  const plain = r.ask('idle');
  const before = r.ask('idle', { beforeSay: true });
  await loopTurn();
  await r.sound(300, VOICE);
  assert.equal(await before, 'idle');
  assert.equal(await byNow(plain), 'pending');

  await r.over();
  const alone = await group(t, { held: true, peers: 0 });
  await alone.sound(600, VOICE);
  const asked = alone.ask('idle', { beforeSay: true });
  await loopTurn();
  await alone.sound(300, VOICE);
  assert.equal(await byNow(asked), 'pending', 'with nobody else in, it waits for the person');
});

/** `ms` of a tone at `level`, with quiet around it, as a WAV. */
function wavOf(level: number, ms: number, quietMs: number) {
  const rate = 24_000;
  const [sound, quiet] = [ms, quietMs].map(one => (rate * one) / 1000);
  const wav = Buffer.alloc(44 + (sound + 2 * quiet) * 2);
  wav.write('RIFF', 0, 'latin1');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8, 'latin1');
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36, 'latin1');
  wav.writeUInt32LE(wav.length - 44, 40);
  for (let i = 0; i < sound; i++) wav.writeInt16LE(i % 2 ? level : -level, 44 + (quiet + i) * 2);
  return wav;
}

// Holds incantation C148.
test('GRIM-815: the word that plays is the softened one', async t => {
  const engine = voicedEngine({ text: () => 'Pass the coffee.' });
  const made = engine.synthesize as (text: string, voice?: string) => Promise<Buffer<ArrayBuffer>>;
  const word = wavOf(8000, 500, 400);
  engine.synthesize = async (text: string, voice?: string) => {
    const wav = await made(text, voice);
    return (isWord(text) ? word : wav) as never;
  };
  const r = await group(t, { engine });
  await r.sound(600, VOICE);
  const { answer } = r.say();
  await isMade(r);
  await r.sound(2600, VOICE);
  assert.equal(r.player.plays.length, 1);
  assert.ok(r.player.plays[0].wav.length < word.length, 'the quiet around it is gone');
  r.player.plays[0].end();
  await r.sound(1700, ROOM);
  assert.equal(await comes(answer, 'the answer is said'), 'speaking\n');
});

// Holds incantation C148.
test('GRIM-815: a word is cut to its sound and is 5 dB under the answer, whatever its own level', () => {
  for (const level of [2000, 16_000]) {
    const { samples, rate } = wavSamples(softWord(wavOf(level, 500, 400), wavOf(8000, 1000, 200)))!;
    assert.ok(samples.length / rate < 0.85, 'the quiet around it is gone');
    const top = samples.reduce((most: number, s: number) => Math.max(most, Math.abs(s)), 0);
    assert.ok(Math.abs(20 * Math.log10(top / 8000) + 5) < 0.2, `${top} is 5 dB under 8000`);
  }
});

// Holds incantation C148, C152 and C159.
test('GRIM-823: a French answer asks for its turn with a French word, in the French voice, and an English one with an English word', async t => {
  const part = frenchPart();
  const said: string[] = [];
  const say = part.say;
  part.say = (text, lang, voice) => (said.push(text), say(text, lang, voice));
  const engine = Object.assign(voicedEngine({ text: () => ({ text: 'Passe-moi le café.', lang: 'fr' }) }), { pocket: () => part });
  const r = await group(t, { engine });
  await r.sound(600, VOICE);
  await r.sound(2100, ROOM);
  await until(() => FRENCH.words.ask.every(word => said.includes(word)), 'the French words are made');
  for (const [answer, word] of [['Les tests sont finis et tout est au vert.', 'Hé !'], ['The tests are done and the build is green.', 'Oh!']]) {
    await r.sound(600, VOICE);
    const plays = r.player.plays.length;
    r.say(answer);
    await until(() => said.includes(answer) || r.engine.synthesized.includes(answer), 'the audio of the line is made');
    await r.sound(4400, VOICE);
    await r.sound(1260, ROOM);
    assert.deepEqual(saysOf(r).slice(plays), [word, answer]);
    r.player.plays.at(-1)!.end();
    await r.sound(12_000, ROOM);
  }
  assert.match(String(r.player.plays[0].wav), /^RIFF-line estelle: /);
});

// Holds incantation C148 and C163.
test("GRIM-823: the words that ask for a turn are made again in the picked voice of Pocket TTS's English", async t => {
  let ends!: (ok: boolean) => void;
  let own = 'everly';
  const engine = voicedEngine({ text: () => 'Pass the coffee.' }) as any;
  const phonon = engine.synthesize;
  engine.synthesize = (text: string, voice = own) => phonon(text, voice);
  engine.loadEnglish = () => new Promise<boolean>(res => (ends = ok => ((own = 'alba'), res(ok))));
  const r = await passing(t.mock, group(t, { engine }), 'Phonon goes on without the late voice');
  await until(() => engine.synthesized.filter(isWord).length === ASK_WORDS.length, 'the words are made');
  ends(true);
  await until(() => engine.synthesized.filter(isWord).length === 2 * ASK_WORDS.length, 'and made again');
  await r.sound(600, VOICE);
  r.say('The tests are done and the build is green.');
  await until(() => engine.synthesized.includes('The tests are done and the build is green.'), 'the audio of the line is made');
  await r.sound(4400, VOICE);
  await r.sound(1260, ROOM);
  assert.match(String(r.player.plays[0].wav), /^RIFF-line alba: /);
  assert.ok(isWord(saysOf(r)[0]));
});
