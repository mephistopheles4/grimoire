// Tests of the pause that ends a turn (GRIM-599; docs/spec/incantation/03-modules.md): how long a turn waits
// for what follows it, what joins it, when the cue plays, and whose words stay whose. On the listener rig's
// fakes and its clock, with a made-up Smart Turn. Tones and silence only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, renameSync, utimesSync, writeFileSync } from 'node:fs';
import { FAMILIAR_PRESETS, commandPath, tracePath } from '../skills/incantation/scripts/lib.mjs';
import { Gate, Joiner } from '../skills/incantation/scripts/gate.mjs';
import { messageOf, numberOf, openPhonePipe, phonePath } from '../skills/incantation/scripts/phone.mjs';
import { TurnHold } from '../skills/incantation/scripts/turn.mjs';
import { HANG_MS, cli, fakePlayer, joinPipe, rig, spoken, until, wait } from './incantation-listen-fixture.mjs';

const ANA = '[voice from Ana on "Kitchen"]';
const OWNER = '[voice from the owner on "Kitchen"]';
const ROOM = 1000;
const VOICE = 3163;
const FRAME = 30;
const loopTurn = () => new Promise(done => setImmediate(done));
const tone = amp => {
  const b = Buffer.alloc(960);
  for (let i = 0; i < 480; i++) b.writeInt16LE(i % 2 ? amp : -amp, i * 2);
  return b;
};
/** The turns of the next delivery, which holds all that the listener has kept from one speaker so far. */
const heardNext = async r => heardIn(await wait(r.home));
const heardIn = out => [...out.matchAll(/^Heard(?: \(after reply\))?: "(.*)"$/gm)].map(m => m[1]);
const framesFor = ms => Math.round(ms / FRAME);

/**
 * A listener whose Smart Turn gives `chances` in turn, then 0.92, and whose texts take `textMs` on the test's clock.
 * `texts` come in the order the listener asks for them. `say(ms)` is speech and `still(ms)` the room, at the PC's mic.
 */
async function room(t, { chances = [], texts = [], textMs = 0, settings = {}, knobs = {}, judge, phones = false, ...more } = {}) {
  const due = [];
  const r = rig({
    settings: { endOfSpeechMs: 1500, nameGatedCues: false, ...settings },
    turnJudge: judge === null ? undefined : { active: true, close() {}, done: async () => chances.shift() ?? 0.92 },
    engineOptions: {
      text: () => {
        const text = texts.length ? texts.shift() : 'Run the tests.';
        const takes = Array.isArray(textMs) ? (textMs.shift() ?? 0) : textMs;
        return new Promise(resolve => due.push({ at: r.t + takes, end: () => resolve(text) }));
      },
    },
    knobs,
    ...(phones && { source: openPhonePipe }),
    ...more,
  });
  t.after(r.cleanup);
  const l = await r.start();
  t.after(() => l.stop());
  assert.match(await wait(r.home), /^ready /m);
  await until(() => r.engine.spun === FAMILIAR_PRESETS.wisp.cues.length, 'the cues are made');
  // The listener takes each frame, and all that comes of it, before the next.
  const lands = async () => {
    await loopTurn();
    for (const d of due.splice(0)) d.at <= r.t ? d.end() : due.push(d);
    await loopTurn();
  };
  r.lands = lands;
  r.frames = async (amp, n) => {
    for (let i = 0; i < n; i++) {
      r.push(amp);
      await lands();
    }
  };
  r.say = ms => r.frames(VOICE, framesFor(ms));
  r.still = ms => r.frames(ROOM, framesFor(ms));
  r.trace = () => {
    try {
      return readFileSync(tracePath(r.home), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
    } catch {
      return [];
    }
  };
  r.cues = () => r.player.spinners.length;
  await r.still(1020);
  if (phones) {
    const given = JSON.parse(readFileSync(phonePath(r.home), 'utf8'));
    const pipe = await joinPipe(r.home, given.pipe);
    t.after(() => pipe.socket.destroy());
    pipe.socket.write(messageOf('k', Buffer.from(given.token, 'hex')));
    pipe.socket.write(messageOf('v', Buffer.from([2])));
    r.pipe = pipe;
    // The PC's mic is open beside the phone's, so each step is a frame from both.
    r.both = async (pc, phone, ms, n = 1) => {
      for (let i = 0; i < framesFor(ms); i++) {
        pipe.socket.write(messageOf('s', Buffer.concat([numberOf(n), tone(phone)])));
        await pipe.heard();
        r.push(pc);
        await lands();
      }
    };
    r.retag = async (tag, n = 1) => {
      pipe.socket.write(messageOf('n', Buffer.concat([numberOf(n), Buffer.from(tag, 'utf8')])));
      await pipe.heard();
      await lands();
    };
    r.opens = async (tag = ANA, n = 1) => {
      pipe.socket.write(messageOf('o', Buffer.concat([numberOf(n), Buffer.from(tag, 'utf8')])));
      await r.both(ROOM, ROOM, 1020, n);
    };
  }
  return r;
}


test('GRIM-599 claim 1: speech that resumes 0.70 or 0.87 s after a finished-sounding sentence is one turn with it', async t => {
  for (const pause of [720, 870]) {
    const r = await room(t, { texts: ['First part.', 'Both parts.'], textMs: 300 });
    await r.say(1800);
    await r.still(pause);
    await r.say(1800);
    await r.still(1500);
    assert.deepEqual(await heardNext(r), ['Both parts.'], `${pause} ms`);
  }
});

test('GRIM-599 claim 1: a short second turn whose text takes 700 ms still joins the held one', async t => {
  const r = await room(t, { texts: ['First part.', 'And this.', 'First part and this.'], textMs: [300, 700, 300] });
  await r.say(1800);
  await r.still(870);
  await r.say(600);
  await r.still(2400);
  assert.deepEqual(await heardNext(r), ['First part and this.']);
});

test('GRIM-599 claim 2: a finished-sounding turn goes 1200 ms after its last voice, or as soon as its text is there, whatever its punctuation', async t => {
  for (const [textMs, text, whole] of [[300, 'Run the tests.', 1200], [700, 'Run the tests.', 1400], [300, 'Run the tests', 1200]]) {
    // The text joiner's own wait is far past the deadline of every wait here: a turn it held would never come.
    const r = await room(t, { texts: [text], textMs, knobs: { joinMs: 10 * HANG_MS } });
    await r.say(1800);
    await r.still(1170);
    assert.deepEqual(r.trace(), [], 'nothing before 1200 ms');
    await r.still(600);
    const [line] = r.trace();
    const waited = line.waitMs + line.deliverMs;
    assert.ok(waited >= whole && waited <= whole + 3 * FRAME, `${textMs} ms of text: ${waited}`);
    const out = await wait(r.home);
    assert.deepEqual(heardIn(out), [text]);
    assert.match(out, /^timing: wait 12\d\d stt \d+$/m, 'the wait the turn had');
  }
});

test('GRIM-599 claim 3: the early text of a turn that is then joined is dropped, its failure too', async t => {
  const r = await room(t, { texts: [null, null, null, 'All of it.'], settings: { debugTrace: true } });
  for (let i = 0; i < 3; i++) {
    await r.say(1800);
    await r.still(870);
  }
  await r.say(1800);
  await r.still(1500);
  const out = await wait(r.home); // three failures that counted would have ended the listener
  assert.deepEqual(heardIn(out), ['All of it.']);
  assert.doesNotMatch(out, /stt-dropped/);
  assert.deepEqual(r.trace().map(line => [line.outcome, line.text]), Array(4).fill(['delivered', 'All of it.']));
});

test('GRIM-599 claim 4: a stop word goes as soon as its text is there, even when speech has resumed', async t => {
  const r = await room(t, { texts: ['Stop.', 'Something else.'], textMs: 300 });
  await r.say(300);
  await r.still(870);
  await r.say(240);
  assert.equal(r.trace()[0]?.outcome, 'delivered', 'gone while the person talks on');
  await r.say(1800);
  await r.still(1500);
  assert.deepEqual(await heardNext(r), ['Stop.', 'Something else.']);
});

test('GRIM-599 claim 4: "Mute." and "Stop." said 0.9 s after another sentence stay commands of their own', async t => {
  const r = await room(t, { texts: ['Let me think.', 'Stop.', 'Let me think.', 'Mute.'] });
  await r.say(1800);
  await r.still(900);
  await r.say(300);
  await r.still(1500);
  assert.deepEqual(await heardNext(r), ['Let me think.', 'Stop.']);
  await r.say(1800);
  await r.still(900);
  await r.say(300);
  await r.still(1500);
  assert.equal(await cli(r.home, 'status'), 'muted\n');
});

test('GRIM-599 claim 5: no cue plays in a pause, and one plays at 2 s of quiet, or when the turn goes if that is later', async t => {
  for (const [chance, pause, at] of [[0.95, 720, 2000], [0.92, 870, 2000], [0.97, 1800, 2000], [0.1, 2550, 3200]]) {
    const r = await room(t, { chances: [chance, 0.92, chance] });
    await r.say(1800);
    await r.still(pause);
    await r.say(1800);
    assert.equal(r.cues(), 0, `none in a pause of ${pause} ms`);
    await r.still(4000);
    assert.equal(r.cues(), 1, 'one once the person is done');
    await r.say(1800);
    await r.still(at - FRAME);
    assert.equal(r.cues(), 1, `none before ${at} ms`);
    await r.still(3 * FRAME);
    assert.equal(r.cues(), 2, `one at ${at} ms`);
  }
});

test('GRIM-599 claim 5: a phone gets no cue in a pause either, and one at 2 s', async t => {
  const r = await room(t, { phones: true });
  await r.opens();
  await r.both(ROOM, VOICE, 900);
  await r.both(ROOM, ROOM, 1800);
  await r.both(ROOM, VOICE, 900);
  assert.equal(r.cues(), 0);
  await r.both(ROOM, ROOM, 1950);
  assert.equal(r.cues(), 0);
  await r.both(ROOM, ROOM, 120);
  assert.equal(r.cues(), 1);
});

test('GRIM-599 claim 5: no cue for a fragment, a failed transcript, a command word or an echo, nor once a line has started', async t => {
  const r = await room(t, { texts: ['uh', null, 'Stop.', 'A line we said.', 'Run the tests.', 'Run them again.'] });
  const turn = async () => {
    await r.say(900);
    await r.still(3000);
    return r.cues();
  };
  assert.equal(await turn(), 0, 'a fragment');
  assert.equal(await turn(), 0, 'a failed transcript');
  assert.equal(await turn(), 0, 'a command word');
  await wait(r.home);
  assert.equal(await spoken(r, 'A line we said.'), 'speaking\n');
  r.player.plays[0].end();
  await r.lands();
  assert.equal(await turn(), 0, 'an echo');
  await r.say(900);
  await r.still(1500); // the turn has gone, and its cue is not due
  await wait(r.home);
  assert.equal(await spoken(r, 'Running them.'), 'speaking\n');
  r.player.plays[1].end();
  await r.still(1500);
  assert.equal(r.cues(), 0, 'a line came first');
  assert.equal(await turn(), 1, 'and an ordinary turn still gets one');
});

test('GRIM-599 claim 5: no cue for a turn heard twice', async t => {
  // The phone's copy ends last and settles after the PC's, and Omar's phone hears the same words as Ana's.
  const r = await room(t, { phones: true, texts: ['Ship the build now.', 'Ship the build now.'] });
  await r.opens(ANA, 1);
  await r.both(VOICE, VOICE, 900);
  await r.both(ROOM, ROOM, 1500);
  const before = r.trace().map(line => line.outcome);
  assert.equal(before.length, 2, 'both copies are settled');
  await r.both(ROOM, ROOM, 3000);
  assert.ok(r.cues() <= 1, 'one cue at most for one sentence');
});

test('GRIM-599 claim 6: two devices\' held turns go apart, each under its own tag, and speech on one does not hold the other', async t => {
  const r = await room(t, { phones: true, chances: [0.92, 0.92], texts: ['From the PC.', 'From Ana.'] });
  await r.opens();
  await r.both(VOICE, ROOM, 900);
  await r.both(ROOM, VOICE, 1500); // Ana talks on through the PC's hold
  assert.deepEqual(r.trace().map(line => [line.from, line.outcome]), [['pc', 'delivered']]);
  await r.both(ROOM, ROOM, 1500);
  const out = [await wait(r.home), await wait(r.home)];
  assert.deepEqual(out.map(heardIn), [['From the PC.'], ['From Ana.']]);
  assert.doesNotMatch(out[0], /^from /m);
  assert.match(out[1], /^from \[voice from Ana on "Kitchen"\]$/m);
});

test('GRIM-599 claim 6: words said while muted never go, though an unmute and more words follow within the hold', async t => {
  const r = await room(t, { texts: ['Said while muted.', 'Said after.'] });
  assert.equal(await cli(r.home, 'mute'), 'mic-muted\n');
  await r.say(1800);
  await r.still(870); // held
  assert.equal(await cli(r.home, 'unmute'), 'mic-unmuted\n');
  await r.say(1800);
  await r.still(1500);
  assert.deepEqual(await heardNext(r), ['Said after.']);
  assert.deepEqual(r.trace().map(line => line.outcome), ['muted', 'delivered']);
  // The same with the turn still open at the unmute.
  const open = await room(t, { texts: ['Said while muted.', 'Said after.'] });
  assert.equal(await cli(open.home, 'mute'), 'mic-muted\n');
  await open.say(1800);
  assert.equal(await cli(open.home, 'unmute'), 'mic-unmuted\n');
  await open.say(1800);
  await open.still(1500);
  assert.deepEqual(await heardNext(open), ['Said after.']);
});

test('GRIM-599 claim 6: words said before a mute are delivered, open, held or being written out, and never joined to words after an unmute', async t => {
  for (const [where, still, textMs] of [['open', 0, 0], ['held', 870, 0], ['being written out', 1260, 900]]) {
    const r = await room(t, { texts: ['Said before.', 'Said after.'], textMs });
    await r.say(1800);
    await r.still(still);
    assert.equal(await cli(r.home, 'mute'), 'mic-muted\n');
    await r.still(90);
    assert.equal(await cli(r.home, 'unmute'), 'mic-unmuted\n');
    await r.still(300);
    await r.say(1800);
    await r.still(2400);
    assert.deepEqual(await heardNext(r), ['Said before.', 'Said after.'], where);
  }
});

test('GRIM-599 claim 6: a mute in the middle of a sentence delivers the part before the click and nothing after it', async t => {
  const r = await room(t, { texts: ['The first half', 'the second half.', 'Said after.'], settings: { debugTrace: true } });
  await r.say(1800);
  assert.equal(await cli(r.home, 'mute'), 'mic-muted\n');
  await r.say(1800);
  await r.still(1500);
  assert.equal(await cli(r.home, 'unmute'), 'mic-unmuted\n');
  await r.say(900);
  await r.still(1500);
  assert.deepEqual(await heardNext(r), ['The first half', 'Said after.']);
  assert.deepEqual(r.trace().map(line => [line.outcome, line.voiceMs, line.text]), [['delivered', 1800, 'The first half'], ['muted', 1800, undefined], ['delivered', 900, 'Said after.']]);
});

test('GRIM-599 claim 6: a click counts from when it was made, not from when the listener reads it', () => {
  const gate = new Gate();
  let now = 0;
  const hear = (amp, n) => {
    for (let i = 0; i < n; i++) gate.frame(tone(amp), (now += FRAME));
  };
  hear(ROOM, 60); // the first 34 are the room's level
  hear(VOICE, 20);
  assert.equal(gate.takeBack(240, now).length, 8, 'eight frames came since the click');
  assert.equal(gate.turn.frames.length, 32, 'the 20 before a voice and 12 of it stay');
  gate.turn = null;
  hear(VOICE, 5);
  gate.takeBack(240, now);
  assert.equal(gate.hearing, false, 'a turn that opened after the click is gone');
});

test('GRIM-599 claim 6: the band\'s click counts from the time of its file, so words begun after it are not delivered', async t => {
  const r = await room(t, { knobs: { commandPollMs: 5, commandFreshMs: HANG_MS } });
  await r.say(300);
  // The click was made 5 s ago, before the sentence that is open now.
  const path = commandPath(r.home);
  writeFileSync(`${path}.new`, 'mute');
  const made = Date.now() / 1000 - 5;
  utimesSync(`${path}.new`, made, made);
  renameSync(`${path}.new`, path);
  await until(() => !existsSync(path), 'the click is read');
  assert.equal(await cli(r.home, 'unmute'), 'mic-unmuted\n');
  await r.say(900);
  await r.still(1500);
  assert.deepEqual(r.trace().map(line => [line.outcome, line.voiceMs]), [['delivered', 900]]);
});

test('GRIM-599 claim 6: words that wait in the text joiner are never joined over a mute', () => {
  const joiner = new Joiner();
  assert.deepEqual(joiner.offer({ text: 'said before', part: 0 }, 0), []);
  assert.deepEqual(joiner.offer({ text: 'Said after.', part: 1 }, 1).map(item => item.text), ['said before', 'Said after.']);
});

test('GRIM-599 claim 6: a spoken "mute" holds from the end of the word, and a spoken "unmute" too', async t => {
  const r = await room(t, { texts: ['Mute.', 'Said under it.', 'Unmute.', 'Said after.'], textMs: 600 });
  const turn = async () => {
    await r.say(300);
    await r.still(900); // held, and its text is not there yet
  };
  await turn();
  await turn();
  await r.still(1500);
  await turn();
  await turn();
  await r.still(1500);
  assert.deepEqual(await heardNext(r), ['Said after.']);
});

test('GRIM-599 claim 6: a mute reaches the turn whose frames are still in the echo canceller', async t => {
  const behind = [];
  const aec = { active: true, close() {}, process: frame => new Promise(done => behind.push(() => done(frame))) };
  const r = await room(t, { aec, texts: ['Said before.', 'Said after.'] });
  const through = async () => {
    while (behind.length) {
      behind.shift()();
      await r.lands();
    }
  };
  await through();
  await r.say(1800); // none of it has reached the gate
  assert.equal(await cli(r.home, 'mute'), 'mic-muted\n');
  assert.equal(await cli(r.home, 'unmute'), 'mic-unmuted\n');
  await through();
  await r.say(1800);
  await through();
  for (let i = 0; i < 50; i++) {
    await r.still(FRAME);
    await through();
  }
  assert.deepEqual(await heardNext(r), ['Said before.', 'Said after.']);
});

test('GRIM-599 claim 6: a phone relabelled during a hold, or while its turn is open, gives two deliveries, each under its own label', async t => {
  for (const still of [870, 0]) {
    const r = await room(t, { phones: true, texts: ['From the guest.', 'From the owner.'] });
    await r.opens();
    await r.both(ROOM, VOICE, 1800);
    await r.both(ROOM, ROOM, still);
    await r.retag(OWNER);
    await r.both(ROOM, ROOM, 90);
    await r.both(ROOM, VOICE, 1800);
    await r.both(ROOM, ROOM, 1500);
    const out = [await wait(r.home), await wait(r.home)];
    assert.deepEqual(out.map(heardIn), [['From the guest.'], ['From the owner.']]);
    assert.ok(out[0].includes(`from ${ANA}\n`) && out[1].includes(`from ${OWNER}\n`));
  }
});

test('GRIM-599 claim 6: the same words on the computer, judged finished, and on a phone, judged unfinished, come once', async t => {
  // twiceMs is long over by the end of the phone's hold: it is the hold that the PC's copy waits for.
  // Each step sends the phone's frame first, so the first chance is the phone's.
  const r = await room(t, { phones: true, chances: [0.1, 0.92], knobs: { twiceMs: 1 }, texts: ['Ship the build now.', 'Ship the build now.', 'Ship the build now.'] });
  await r.opens();
  await r.both(VOICE, VOICE, 900);
  const first = wait(r.home);
  await r.both(ROOM, ROOM, 4500);
  const out = await first;
  assert.match(out, /^from \[voice from Ana on "Kitchen"\]$/m);
  assert.deepEqual(heardIn(out), ['Ship the build now.']);
});

test('GRIM-599 claim 6: a phone that leaves has its held turn delivered when the hold ends', async t => {
  const r = await room(t, { phones: true, texts: ['From Ana.'] });
  await r.opens();
  await r.both(ROOM, VOICE, 900);
  await r.both(ROOM, ROOM, 870);
  r.pipe.socket.write(messageOf('c', numberOf(1)));
  await r.pipe.heard();
  await r.still(600);
  assert.deepEqual(await heardNext(r), ['From Ana.']);
});

const turnOf = (words, more = {}) => ({ pcm: Buffer.from(words), voiceMs: 5000, waitMs: 720, ...more });
const holdOf = (chances, more = {}) => {
  const released = [];
  return { released, hold: new TurnHold({ judge: { done: async () => chances.shift() ?? 0.9 }, release: turn => released.push(turn), finishedWaitMs: () => 1200, ...more }) };
};

test('GRIM-599 claim 7: the rest of a cut turn, joined with the turn after it, still joins the cut part', async () => {
  const { released, hold } = holdOf([]);
  await hold.offer(turnOf('aa', { cut: true, chain: 1 }), 0);
  await hold.offer(turnOf('bb', { continued: true, chain: 1, openedAt: 30, from: 10, personMs: 400 }), 1000);
  await hold.offer(turnOf('cc', { openedAt: 1800, from: 1500, personMs: 90 }), 2500);
  hold.tick(2979, false);
  assert.equal(released.length, 1, 'the cut part alone, straight through');
  hold.tick(2980, false);
  const { pcm, chain, continued, cut, openedAt, from, personMs } = released[1];
  assert.deepEqual({ pcm: pcm.toString(), chain, continued, cut, openedAt, from, personMs }, { pcm: 'bbcc', chain: 1, continued: true, cut: undefined, openedAt: 30, from: 10, personMs: 400 });
  // Two chains are two turns: the end of one goes before the start of the next.
  const two = holdOf([]);
  await two.hold.offer(turnOf('bb', { continued: true, chain: 1 }), 0);
  await two.hold.offer(turnOf('cc', { cut: true, chain: 2 }), 900);
  assert.deepEqual(two.released.map(turn => [turn.pcm.toString(), turn.chain]), [['bb', 1], ['cc', 2]]);
});

test('GRIM-599 claim 7: a finished turn joined with a cut one after it goes when the gate says the chain is over', async t => {
  const r = await room(t, { texts: ['A first sentence.', 'All of the long talk'], knobs: { softTurnMs: 3000, joinMs: 10 * HANG_MS } });
  await r.say(1800);
  await r.still(870);
  await r.say(3600); // past softTurnMs: cut at the first lull
  await r.still(1500);
  assert.deepEqual(await heardNext(r), ['All of the long talk'], 'not at cutJoinMs');
});

test('GRIM-599 claim 7: text that Smart Turn heard finished joins the cut part before it and waits for no punctuation', () => {
  const joiner = new Joiner();
  assert.deepEqual(joiner.offer({ text: 'the long part', cut: true, chain: 1 }, 0), []);
  assert.deepEqual(joiner.offer({ text: 'and its rest', continued: true, chain: 1, judged: true }, 1).map(item => item.text), ['the long part and its rest']);
  assert.deepEqual(joiner.offer({ text: 'no verdict on this' }, 2), [], 'without a verdict it waits, as before');
});

test('GRIM-599 claim 8: a wait that a person set is honoured', async t => {
  for (const [endOfSpeechMs, judge, at] of [[2000, undefined, 2000], [450, undefined, 450], [1500, undefined, 1200], [1500, null, 1500]]) {
    const r = await room(t, { settings: { endOfSpeechMs }, judge });
    await r.say(1800);
    await r.still(at - FRAME);
    assert.deepEqual(r.trace(), [], `${endOfSpeechMs}: nothing before ${at} ms`);
    await r.still(3 * FRAME);
    const waited = Number(/^timing: wait (\d+) /m.exec(await wait(r.home))[1]);
    assert.ok(waited >= at && waited <= at + FRAME, `${endOfSpeechMs}: ${waited}`);
  }
});

test('GRIM-599 claim 9: a held turn never passes 6 joins, and takes no other hold past 60 s of sound', async () => {
  const { released, hold } = holdOf([]);
  for (let i = 0; i < 7; i++) await hold.offer(turnOf('a'), i * 100);
  assert.deepEqual(released.map(turn => [turn.pcm.length, turn.joins]), [[7, 6]]);
  const long = holdOf([]);
  const half = Buffer.alloc(32 * 30_000);
  await long.hold.offer(turnOf('', { pcm: half }), 0);
  assert.equal(long.released.length, 0);
  await long.hold.offer(turnOf('', { pcm: half }), 900);
  assert.equal(long.released.length, 1);
});

test('GRIM-599 claim 10: the trace gives each kept turn its wait and the pause before it, and no words with debug mode off', async t => {
  const r = await room(t, { texts: ['One.', 'One and two.'] });
  await r.say(1800);
  await r.still(870);
  await r.say(1800);
  await r.still(1500);
  assert.deepEqual(r.trace().map(line => [line.waitMs, line.pauseMs]), [[720, null], [720, 900]]);
  assert.ok(r.trace().every(line => !('text' in line)));
});
