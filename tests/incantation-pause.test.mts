// Tests of the pause that ends a turn (GRIM-599; docs/spec/incantation/03-modules.md): how long a turn waits
// for what follows it, what joins it, when the cue plays, and whose words stay whose. On the listener rig's
// fakes and its clock, with a made-up Smart Turn. Tones and silence only.

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs, { existsSync, readFileSync, renameSync, utimesSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { FAMILIAR_PRESETS, commandPath, tracePath } from '../skills/incantation/scripts/lib.mjs';
import { Gate, Joiner } from '../skills/incantation/scripts/gate.mjs';
import { messageOf, numberOf, openPhonePipe, phonePath } from '../skills/incantation/scripts/phone.mjs';
import { readChannel, sendProgress } from '../skills/incantation/scripts/listen.mjs';
import { TurnHold } from '../skills/incantation/scripts/turn.mjs';
import { HANG_MS, byNow, cli, fakeEngine, heldRig, joinPipe, rig, spoken, until, wait } from './incantation-listen-fixture.mts';
import type { HeldRig, Rig, RigOptions } from './incantation-listen-fixture.mts';

const ANA = '[voice from Ana on "Kitchen"]';
const OMAR = '[voice from Omar on "Galaxy"]';
const OWNER = '[voice from the owner on "Kitchen"]';
const ROOM = 1000;
const VOICE = 3163;
const FRAME = 30;
const loopTurn = () => new Promise(done => setImmediate(done));
const tone = (amp: number) => {
  const b = Buffer.alloc(960);
  for (let i = 0; i < 480; i++) b.writeInt16LE(i % 2 ? amp : -amp, i * 2);
  return b;
};
/** The band's click: a file whose time, `agoMs` back, is when it was made. It does not wait for the listener to read it. */
const press = (r: Rig, word: string, agoMs: number) => {
  const path = commandPath(r.home);
  writeFileSync(`${path}.new`, word);
  const made = (Date.now() - agoMs) / 1000;
  utimesSync(`${path}.new`, made, made);
  renameSync(`${path}.new`, path);
};
/** A click that the listener's timer reads. */
const click = async (r: Rig, word: string, agoMs: number) => {
  press(r, word, agoMs);
  await until(() => !existsSync(commandPath(r.home)), 'the click is read');
};
const deliveredTexts = (r: PauseRig) => r.trace().filter(line => line.outcome === 'delivered').map(line => line.text);
/** The turns of the next delivery, which holds all that the listener has kept from one speaker so far. */
const heardNext = async (r: Rig) => heardIn(await wait(r.home));
const heardIn = (out: string) => [...out.matchAll(/^Heard(?: \(after reply\))?: "(.*)"$/gm)].map(m => m[1]);
const framesFor = (ms: number) => Math.round(ms / FRAME);

type Phones = Awaited<ReturnType<typeof joinPipe>>;
/** What a test gives `room`: Smart Turn's answers, the texts and what they take, and the listener's options. */
type RoomOptions = RigOptions & { chances?: number[]; texts?: (string | null)[]; textMs?: number | number[]; judge?: null; phones?: boolean; held?: boolean };
type PauseRig = Rig & {
  lands: () => Promise<void>; frames: (amp: number, n: number) => Promise<void>; say: (ms: number) => Promise<void>; still: (ms: number) => Promise<void>;
  trace: () => any[]; cues: () => number; ask: HeldRig['ask'];
  /** With `phones` only: the service's end of the pipe, and a frame from each mic. */
  pipe: Phones; both: (pc: number, phone: number, ms: number, n?: number) => Promise<void>; retag: (tag: string, n?: number) => Promise<void>; opens: (tag?: string, n?: number) => Promise<void>;
};

/**
 * A listener whose Smart Turn gives `chances` in turn, then 0.92, and whose texts take `textMs` on the test's clock.
 * `texts` come in the order the listener asks for them. `say(ms)` is speech and `still(ms)` the room, at the PC's mic.
 */
async function room(t: TestContext, { chances = [], texts = [], textMs = 0, settings = {}, knobs = {}, judge, phones = false, held = false, ...more }: RoomOptions = {}) {
  const due: { at: number; end: () => void }[] = [];
  const r = (held ? heldRig : rig)({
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
  }) as unknown as PauseRig;
  t.after(r.cleanup);
  const l = await r.start();
  t.after(() => l.stop());
  assert.match(await (held ? r.ask('wait') : wait(r.home)), /^ready /m);
  await until(() => r.engine.spun === FAMILIAR_PRESETS.wisp.cues.length, 'the cues are made');
  // The listener takes each frame, and all that comes of it, before the next.
  const lands = async () => {
    await loopTurn();
    for (const d of due.splice(0)) d.at <= r.t ? d.end() : due.push(d);
    await loopTurn();
  };
  r.lands = lands;
  r.frames = async (amp: number, n: number) => {
    for (let i = 0; i < n; i++) {
      r.push(amp);
      await lands();
    }
  };
  r.say = (ms: number) => r.frames(VOICE, framesFor(ms));
  r.still = (ms: number) => r.frames(ROOM, framesFor(ms));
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
    r.both = async (pc: number, phone: number, ms: number, n = 1) => {
      for (let i = 0; i < framesFor(ms); i++) {
        pipe.socket.write(messageOf('s', Buffer.concat([numberOf(n), tone(phone)])));
        await pipe.heard();
        r.push(pc);
        await lands();
      }
    };
    r.retag = async (tag: string, n = 1) => {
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


// Holds incantation C84.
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

// Holds incantation C84.
test('GRIM-599 claim 2: a finished-sounding turn goes 1200 ms after its last voice, or as soon as its text is there, whatever its punctuation', async t => {
  for (const [textMs, text, whole] of [[300, 'Run the tests.', 1200], [700, 'Run the tests.', 1400], [300, 'Run the tests', 1200]] satisfies [number, string, number][]) {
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

// Holds incantation C126.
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

// Holds incantation C126.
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
  assert.deepEqual(await heardNext(r), ['Let me think.'], 'the words before a spoken mute still come');
});

// Holds incantation C19.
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

for (const [second, ...texts] of [
  ['heard-twice', 'Ship the build now.', 'Ship the build now.'],
  ['delivered', 'Ship the build now.', 'Ship the build now, then call the office today.'],
  ['heard-twice', 'Ship the build now, then call the office today.', 'Ship the build now.'],
]) test(`GRIM-599 claim 5: a sentence that two phones hear gets one cue: "${texts.join('", "')}"`, async t => {
  const r = await room(t, { phones: true, texts });
  await r.opens(ANA, 1);
  await r.opens(OMAR, 2);
  const phones = async (amp: number, ms: number) => {
    for (let i = 0; i < framesFor(ms); i++) {
      for (const n of [1, 2]) r.pipe.socket.write(messageOf('s', Buffer.concat([numberOf(n), tone(amp)])));
      await r.pipe.heard();
      await r.frames(ROOM, 1);
    }
  };
  await phones(VOICE, 900);
  await phones(ROOM, 4500);
  assert.deepEqual(r.trace().map(line => line.outcome), ['delivered', second]);
  assert.equal(r.cues(), 1);
});

test('GRIM-599 claim 5: a phone\'s cue is not lost to a fragment at the computer, nor to talk near it while it is muted', async t => {
  const r = await room(t, { phones: true, texts: ['Ship the build now.', 'uh'] });
  await r.opens();
  await r.both(ROOM, VOICE, 900);
  await r.both(VOICE, VOICE, 150);
  await r.both(VOICE, ROOM, 300);
  await r.both(ROOM, ROOM, 3000);
  assert.deepEqual(r.trace().map(line => line.outcome).sort(), ['delivered', 'fragment']);
  assert.equal(r.cues(), 1, 'beside a fragment');
  assert.equal(await cli(r.home, 'mute'), 'mic-muted\n');
  await r.both(ROOM, VOICE, 900);
  await r.both(VOICE, ROOM, 3000);
  assert.equal(r.cues(), 2, 'beside talk that nobody is to hear');
});

test('GRIM-317 claim 7: a progress line is dropped in a pause that may not end the turn', async t => {
  const r = await room(t, { chances: [0.1] }); // it sounds unfinished, so the turn is held for 2.5 s
  assert.equal(await cli(r.home, 'working'), 'working\n');
  await r.say(1800);
  await r.still(1800);
  assert.equal(await sendProgress(readChannel(r.home), { text: "I'm reading the issue.", plain: "I'm still working on it." }, HANG_MS), 'progress-dropped');
  assert.deepEqual(r.engine.synthesized, []);
  await r.still(3000);
  assert.deepEqual(await heardNext(r), ['Run the tests.'], 'the turn was held, and goes later');
});

// Holds incantation C84.
test('GRIM-599 claim 6: two devices\' held turns go apart, each under its own tag, and speech on one does not hold the other', async t => {
  const r = await room(t, { phones: true, chances: [0.92, 0.92], texts: ['From the PC.', 'From Ana.'] });
  await r.opens();
  await r.both(VOICE, ROOM, 900);
  await r.both(ROOM, VOICE, 1500); // Ana talks on through the PC's hold
  assert.deepEqual(r.trace().map(line => [line.from, line.outcome]), [['pc', 'delivered']]);
  await r.both(ROOM, VOICE, 900);
  assert.equal(r.cues(), 0, 'and no cue plays over Ana');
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

// Holds incantation C8.
test('GRIM-599 claim 6: words said before a mute are delivered, open, held or being written out, and never joined to words after an unmute', async t => {
  for (const [where, still, textMs] of [['open', 0, 0], ['held', 870, 0], ['being written out', 1260, 900]] satisfies [string, number, number][]) {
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

// Holds incantation C8, incantation C128.
test('GRIM-599 claim 6: a mute in the middle of a sentence delivers the part before the click and nothing after it', async t => {
  const r = await room(t, { texts: ['The first half', 'the second half.', 'Said after.'], settings: { debugTrace: true } });
  await r.say(1800);
  assert.equal(await cli(r.home, 'mute'), 'mic-muted\n');
  await r.say(1800);
  await r.still(1500);
  assert.equal(await cli(r.home, 'unmute'), 'mic-unmuted\n');
  await r.still(120); // captureMs
  await r.say(900);
  await r.still(1500);
  assert.deepEqual(await heardNext(r), ['The first half', 'Said after.']);
  assert.deepEqual(r.trace().map(line => [line.outcome, line.voiceMs, line.text]), [['delivered', 1800, 'The first half'], ['muted', 1800, undefined], ['delivered', 900, 'Said after.']]);
});

test('GRIM-599 claim 6: a click counts from when it was made, not from when the listener reads it', () => {
  const gate = new Gate();
  let now = 0;
  const hear = (amp: number, n: number) => {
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
  await click(r, 'mute', 5000); // made before the sentence that is open now
  assert.equal(await cli(r.home, 'unmute'), 'mic-unmuted\n');
  await r.still(120); // captureMs
  await r.say(900);
  await r.still(1500);
  assert.deepEqual(r.trace().map(line => [line.outcome, line.voiceMs]), [['delivered', 900]]);
});

// Holds incantation C5.
test('GRIM-695: a click whose file cannot be deleted counts once, also when it could not be read at first, and the next click counts too', async t => {
  const r = await room(t, { knobs: { commandPollMs: 5, commandFreshMs: HANG_MS } });
  const path = commandPath(r.home);
  const { readFileSync, rmSync } = fs;
  let refused = 0;
  const remove = t.mock.method(fs, 'rmSync', (...given: Parameters<typeof rmSync>) => {
    if (given[0] !== path) return rmSync(...given);
    refused++;
    if (refused % 2 === 0) return; // a delete can also fail without a word
    throw Object.assign(new Error('refused'), { code: 'EBUSY' });
  });
  let unread = 0;
  const read = t.mock.method(fs, 'readFileSync', (...given: Parameters<typeof readFileSync>) => {
    if (given[0] !== path || unread > 0) return readFileSync(...given);
    unread++;
    throw Object.assign(new Error('refused'), { code: 'EBUSY' });
  });
  syncBuiltinESMExports();
  t.after(() => {
    remove.mock.restore();
    read.mock.restore();
    syncBuiltinESMExports();
  });
  const press = (word: string, agoMs: number) => {
    writeFileSync(`${path}.new`, word);
    const made = (Date.now() - agoMs) / 1000;
    utimesSync(`${path}.new`, made, made);
    renameSync(`${path}.new`, path);
  };
  press('mute', 1000);
  await until(async () => (await cli(r.home, 'status')) === 'muted\n', 'the click mutes');
  assert.equal(unread, 1, 'its first read was refused');
  assert.equal(await cli(r.home, 'unmute'), 'mic-unmuted\n');
  const before = refused;
  await until(() => refused >= before + 3, 'the same file is looked at again');
  assert.equal(await cli(r.home, 'status'), 'listening\n', 'the old click does not mute again');
  press('mute', 0);
  await until(async () => (await cli(r.home, 'status')) === 'muted\n', 'a new click mutes');
});

test('GRIM-599 claim 6: the first words after an unmute click are kept, though it is read late', async t => {
  // The click is made between two frames, not as one arrives, so it does not matter how late the listener reads it.
  const r = await room(t, { knobs: { commandPollMs: 5, commandFreshMs: HANG_MS, lateClickMs: HANG_MS } });
  assert.equal(await cli(r.home, 'mute'), 'mic-muted\n');
  await r.still(600);
  await click(r, 'unmute', 315);
  await r.say(900);
  await r.still(1500);
  const [line] = r.trace();
  assert.equal(line.outcome, 'delivered');
  assert.ok(line.lengthMs >= 900 + 720 + 180, `the sound since the click is in it: ${line.lengthMs}`);
});

test('GRIM-599 claim 6: sound that reaches the listener late does not cross an unmute', async t => {
  const r = await room(t, { knobs: { commandPollMs: 5, commandFreshMs: HANG_MS } });
  assert.equal(await cli(r.home, 'mute'), 'mic-muted\n');
  await r.say(900);
  assert.equal(await cli(r.home, 'unmute'), 'mic-unmuted\n');
  await r.say(120); // the end of what was said while muted, still on its way at the click
  await r.still(1500);
  assert.deepEqual(deliveredTexts(r), []);
  assert.equal(r.trace().length, 1, 'only the muted turn: the late sound opened none');

  assert.equal(await cli(r.home, 'mute'), 'mic-muted\n');
  await r.still(1800);
  await r.say(1800);
  await click(r, 'unmute', 3000); // read so late that nobody knows what was said when
  await r.still(120); // captureMs
  await r.say(900);
  await r.still(1500);
  const line = r.trace().at(-1);
  assert.equal(line.outcome, 'delivered');
  assert.ok(line.lengthMs <= 900 + 720, `none of the older sound is in it: ${line.lengthMs}`);
});

test('GRIM-599 claim 6: the last click wins while the echo canceller is behind and then catches up at once', async t => {
  const frames: any[] = [];
  const aec = { active: true, close() {}, process: (f: any) => new Promise(done => frames.push(() => done(f))) };
  const catchUp = async (r: any) => {
    while (frames.length) {
      frames.shift()();
      await r.lands();
    }
  };
  // Each frame waits in the canceller, and `catchUp` hands them all on.
  const lag = async (r: any, amp: number, ms: number) => {
    for (let i = 0; i < framesFor(ms); i++) {
      await r.frames(amp, 1);
      await catchUp(r);
    }
  };
  const start = async (texts: string[], textMs: number) => {
    const r = await room(t, { aec, texts, textMs, knobs: { commandPollMs: 5, commandFreshMs: HANG_MS } });
    await catchUp(r);
    assert.equal(await cli(r.home, 'mute'), 'mic-muted\n');
    await lag(r, ROOM, 300);
    return r;
  };
  const talkOn = async (r: any) => {
    await catchUp(r);
    await lag(r, ROOM, 900);
    await lag(r, VOICE, 900);
    await lag(r, ROOM, 3000);
    assert.deepEqual(r.trace().filter((line: any) => line.outcome === 'delivered'), []);
    assert.equal(await cli(r.home, 'status'), 'muted\n');
  };

  const clicks = await start(['Private words.'], 0);
  await clicks.still(30);
  await click(clicks, 'unmute', 20);
  await clicks.still(240);
  await click(clicks, 'mute', 200);
  await clicks.still(30);
  await talkOn(clicks);

  const word = await start(['Unmute.', 'Private words.'], 600);
  await lag(word, VOICE, 330);
  await word.say(150);
  await word.still(120);
  await click(word, 'mute', 100); // 20 ms after the word
  await talkOn(word);
});

test('GRIM-599 claim 6: words after an unmute click are delivered while a spoken "Mute." is still being read', async t => {
  const r = await room(t, { texts: ['Mute.', 'Said while muted', 'Said after.'], textMs: 900 });
  await r.say(300);
  await r.still(750);
  await r.say(240);
  assert.equal(await cli(r.home, 'unmute'), 'mic-unmuted\n');
  await r.say(1200);
  await r.still(2500);
  assert.deepEqual(await heardNext(r), ['Said after.']);
});

test('GRIM-599 claim 5: a mute click at the computer leaves a phone its cue', async t => {
  const r = await room(t, { phones: true, texts: ['From Ana.', 'From the PC.'] });
  await r.opens();
  await r.both(ROOM, VOICE, 600);
  await r.both(VOICE, VOICE, 300);
  await r.both(VOICE, ROOM, 60);
  await r.both(ROOM, ROOM, 1500);
  assert.equal(await cli(r.home, 'mute'), 'mic-muted\n');
  await r.both(ROOM, ROOM, 3000);
  assert.equal(r.cues(), 1);
});

for (const [clicked, agoMs, kept] of [['after the sound has stopped', 150, 900], ['before the sound stops', 5150, 750]] satisfies [string, number, number][]) {
  // Holds incantation C125.
  test(`GRIM-708: a mute click ${clicked} keeps the words said before the click and no later one`, async t => {
    const r = await room(t, { knobs: { commandPollMs: 5, commandFreshMs: HANG_MS } });
    await r.say(900);
    r.t += 5000; // no frame comes in this time
    await click(r, 'mute', agoMs);
    await r.still(1500);
    const [line] = r.trace();
    assert.equal(line.outcome, 'delivered');
    // The click's age is real time: a slow machine takes a little more back, never less.
    assert.ok(kept < 900 ? line.voiceMs <= kept + FRAME && line.voiceMs > 0 : line.voiceMs === kept, `${line.voiceMs}`);
  });
}

// Holds incantation C125.
test('GRIM-708: a mute click keeps the words said before it, also when the sound stops and comes again after the click', async t => {
  const r = await room(t, { knobs: { commandPollMs: HANG_MS, commandFreshMs: HANG_MS } });
  await r.say(900);
  r.t += 5000; // no frame comes in this time
  await r.say(90);
  press(r, 'mute', 2000);
  assert.equal(await cli(r.home, 'mute'), 'mic-muted\n');
  await r.still(1500);
  assert.deepEqual(r.trace().map(line => [line.outcome, line.voiceMs]), [['delivered', 900]]);
});

// Holds incantation C125.
test('GRIM-708: a click made while another is being read counts too', async t => {
  const r = await room(t, { knobs: { commandPollMs: 5, commandFreshMs: HANG_MS } });
  const path = commandPath(r.home);
  const { readFileSync } = fs;
  let isSwapped = false;
  const read = t.mock.method(fs, 'readFileSync', (...given: Parameters<typeof readFileSync>) => {
    const text = readFileSync(...given);
    if (given[0] === path && !isSwapped) {
      isSwapped = true;
      press(r, 'unmute', 0);
    }
    return text;
  });
  syncBuiltinESMExports();
  t.after(() => {
    read.mock.restore();
    syncBuiltinESMExports();
  });
  press(r, 'mute', 1000);
  await until(() => isSwapped && !existsSync(path), 'both are read');
  assert.equal(await cli(r.home, 'status'), 'listening\n');
});

test('GRIM-599 claim 6: a click made before a long talk is cut ends the part at the click', async t => {
  // The timer never looks for the click here: the talk's own frames do.
  const r = await room(t, { texts: ['The long part.'], knobs: { softTurnMs: 3000, commandPollMs: HANG_MS, commandFreshMs: HANG_MS } });
  await r.say(3300);
  const path = commandPath(r.home);
  writeFileSync(`${path}.new`, 'mute');
  const made = Date.now() / 1000 - 0.24;
  utimesSync(`${path}.new`, made, made);
  renameSync(`${path}.new`, path);
  await r.still(3000);
  assert.equal(existsSync(path), false, 'read at the lull');
  const [line] = r.trace();
  assert.equal(line.outcome, 'delivered');
  assert.ok(line.voiceMs <= 3300 - 210, `nothing after the click is in it: ${line.voiceMs}`);
});

for (const change of ['takes the mic', 'leaves']) {
  // Holds incantation C125.
  test(`GRIM-703: a mute click just before the voice page ${change} counts from the moment of the click`, async t => {
    const r = await room(t, { phones: true, knobs: { commandPollMs: HANG_MS, commandFreshMs: HANG_MS } });
    const sent = (type: string, body = Buffer.alloc(0)) => r.pipe.socket.write(messageOf(type, body));
    const take = async () => {
      sent('g');
      await until(() => r.recorder.killed, 'the page has the mic');
    };
    const says = async (amp: number, ms: number, isPage = change === 'leaves') => {
      if (!isPage) return r.frames(amp, framesFor(ms));
      for (let i = 0; i < framesFor(ms); i++) {
        sent('s', Buffer.concat([numberOf(0), tone(amp)]));
        r.t += FRAME;
        await r.pipe.heard();
        await r.lands();
      }
    };
    if (change === 'leaves') await take();
    await says(ROOM, 1020);
    await says(VOICE, 1500);
    press(r, 'mute', 600);
    if (change === 'leaves') {
      const { length } = r.recorder.spawned;
      sent('l');
      await until(() => r.recorder.spawned.length > length, 'the recorder has the mic again');
    } else await take();
    await says(ROOM, 3000, change !== 'leaves');
    const [line] = r.trace();
    assert.equal(line.outcome, 'delivered', 'the words before the click');
    assert.ok(line.voiceMs <= 1500 - 540, `the click is 600 ms back, less two frames: ${line.voiceMs}`);
    assert.equal(r.trace().length, 1);
    assert.equal(await cli(r.home, 'status'), 'muted\n');
  });
}

// The mutes come from the command line or, with a holder, over its pipe.
for (const held of [false, true]) {
  const from = held ? 'the pipe' : 'the command line';
  const asks = (r: PauseRig, word: string) => (held ? r.ask(word) : cli(r.home, word));
  for (const [clicked, asked, isMuted] of [['unmute', 'mute', true], ['mute', 'unmute', false]] satisfies [string, string, boolean][]) {
    // Holds incantation C125.
    test(`GRIM-703: "${asked}" from ${from} after a click on "${clicked}" counts, though the click was not read yet`, async t => {
      // The ask reads the click. The talk past softTurnMs is there so that the file is read in any case, as the timer would.
      const r = await room(t, { held, knobs: { softTurnMs: 300, commandPollMs: HANG_MS, commandFreshMs: HANG_MS } });
      if (isMuted) await asks(r, 'mute');
      press(r, clicked, 100);
      await asks(r, asked);
      await r.say(900);
      assert.equal(existsSync(commandPath(r.home)), false, 'the click is read by now');
      assert.match(await cli(r.home, 'status'), isMuted ? /^muted\n$/ : /^(?!muted)[a-z]/);
    });
  }

  // Holds incantation C125.
  test(`GRIM-703: with a mute click and then "unmute" from ${from}, the part before the click is what is delivered`, async t => {
    const r = await room(t, { held, knobs: { commandPollMs: HANG_MS, commandFreshMs: HANG_MS } });
    await r.say(1500);
    press(r, 'mute', 600);
    await asks(r, 'unmute');
    await r.still(3000);
    const [line] = r.trace();
    assert.equal(line.outcome, 'delivered');
    assert.ok(line.voiceMs <= 1500 - 540, `the click is 600 ms back, less two frames: ${line.voiceMs}`);
    assert.equal(r.trace().length, 1);
  });
}

// A talk of 25 s and more, in short: the gate cuts it at the first quiet past softTurnMs, and the quiet goes on.
const longTalk = async (say: (ms: number) => Promise<void>, still: (ms: number) => Promise<void>, parts = 2) => {
  for (let i = 1; i < parts; i++) {
    await say(900);
    await still(120);
  }
  await say(900);
  await still(3000);
};
const LONG = { softTurnMs: 600, maxTurnMs: 6000 };
const TALK = ['Check the deploy.', 'Tell me what fails.', 'Then fix it.'];
const gates = (r: PauseRig) => r.trace().map(line => line.gate);

for (const [which, textMs] of [['the last part', [0, 5000]], ['every part', [5000, 5000, 5000]], ['the first part', [5000, 0]]] as [string, number[]][]) {
  // Holds incantation C126.
  test(`GRIM-676: a long talk is one message when the text of ${which} comes after its end`, async t => {
    const parts = textMs.length;
    const r = await room(t, { knobs: LONG, textMs, texts: TALK.slice(0, parts) });
    await longTalk(r.say, r.still, parts);
    await r.still(4000);
    assert.deepEqual(gates(r), Array(parts).fill('cut'), 'the gate cut every part, the last too');
    assert.deepEqual(await heardNext(r), [TALK.slice(0, parts).join(' ')]);
  });
}

// Holds incantation C126.
test('GRIM-676: a long talk on a phone is one message when the text of its last part comes after its end', async t => {
  const r = await room(t, { phones: true, knobs: LONG, textMs: [0, 5000], texts: TALK.slice(0, 2) });
  await r.opens();
  const still = (ms: number) => r.both(ROOM, ROOM, ms);
  await longTalk(ms => r.both(ROOM, VOICE, ms), still);
  await still(4000);
  assert.deepEqual(gates(r), ['cut', 'cut']);
  assert.deepEqual(await heardNext(r), [TALK.slice(0, 2).join(' ')]);
});

test('GRIM-676: two long talks stay two messages when the second phone gets the number of the first, whose texts are late', async t => {
  const r = await room(t, { phones: true, knobs: LONG, textMs: 6500, texts: ['One', 'two.', 'Three', 'four.'] });
  const still = (ms: number) => r.both(ROOM, ROOM, ms);
  const talk = () => longTalk(ms => r.both(ROOM, VOICE, ms), still);
  await r.opens();
  await talk();
  r.pipe.socket.write(messageOf('c', numberOf(1)));
  await r.opens();
  assert.deepEqual(gates(r), [], 'no text is in yet');
  await talk();
  await still(4500);
  assert.deepEqual(gates(r), Array(4).fill('cut'));
  assert.deepEqual(await heardNext(r), ['One two.', 'Three four.']);
});

for (const [what, late] of [['fails', null], ['is only noise', 'uh'], ['is a spoken mute', 'Mute.']] as [string, string | null][]) {
  // Holds incantation C126.
  test(`GRIM-676: a late text that ${what} lets the parts before it go`, async t => {
    const r = await room(t, { knobs: LONG, textMs: [0, 5000], texts: [TALK[0], late] });
    await longTalk(r.say, r.still);
    await r.still(4000);
    assert.deepEqual(gates(r), ['cut', 'cut']);
    assert.deepEqual(await heardNext(r), [TALK[0]]);
  });
}

// Holds incantation C126.
test('GRIM-676: a text that never comes lets the parts before it go in the end', async t => {
  const r = await room(t, { knobs: { ...LONG, cutJoinMs: 1500 }, textMs: [0, 1e9], texts: [TALK[0], 'Never.'] });
  await longTalk(r.say, r.still);
  assert.deepEqual(await heardNext(r), [TALK[0]]);
});

test('GRIM-676: a long talk whose texts are all there goes when it ends', async t => {
  const r = await room(t, { knobs: LONG, texts: [TALK[0], 'Tell me what'] });
  const next = wait(r.home);
  await longTalk(r.say, r.still);
  await cli(r.home, 'status'); // what the listener sent before this answer is here by now
  assert.deepEqual(heardIn(String(await byNow(next))), ['Check the deploy. Tell me what']);
});

// Holds incantation C125.
test('GRIM-599 claim 6: a click outranks a spoken mute or unmute said before it, however late its text is', async t => {
  for (const textMs of [300, 900]) {
    const start = (texts: string[]) => room(t, { texts, textMs, settings: { debugTrace: true } });
    const word = async (r: any) => {
      await r.say(300);
      await r.still(750);
    };
    const talkOn = async (r: any) => {
      await r.say(1800);
      await r.still(2500);
    };
    const again = await start(['Unmute.', 'Private words.']);
    await cli(again.home, 'mute');
    await word(again);
    await cli(again.home, 'mute');
    await talkOn(again);
    assert.deepEqual(deliveredTexts(again), [], 'muted, "Unmute.", a mute click');
    assert.equal(await cli(again.home, 'status'), 'muted\n');

    const both = await start(['Unmute.', 'Private words.']);
    await cli(both.home, 'mute');
    await word(both);
    await cli(both.home, 'unmute');
    await both.still(120);
    await cli(both.home, 'mute');
    await talkOn(both);
    assert.deepEqual(deliveredTexts(both), [], '"Unmute.", an unmute click, a mute click');

    const said = await start(['Mute.', 'Private words.']);
    await word(said);
    await said.say(240);
    await cli(said.home, 'mute');
    await talkOn(said);
    assert.deepEqual(deliveredTexts(said), [], '"Mute.", private words, a mute click');

    const open = await start(['Mute.', 'Said after.']);
    await word(open);
    await cli(open.home, 'mute');
    await open.still(120);
    await cli(open.home, 'unmute');
    await talkOn(open);
    assert.deepEqual(deliveredTexts(open), ['Said after.'], '"Mute.", a mute click, an unmute click');
    assert.notEqual(await cli(open.home, 'status'), 'muted\n');
  }
});

test('GRIM-599 claim 6: the long part of a cut talk goes at once when a mute follows it, spoken or clicked', async t => {
  // The part would wait cutJoinMs for its rest, which is far past every deadline here.
  const spokenMute = await room(t, { texts: ['The long part.', 'Mute.'], knobs: { softTurnMs: 3000 } });
  await spokenMute.say(3300);
  await spokenMute.still(450);
  await spokenMute.say(300);
  await spokenMute.still(1500);
  assert.deepEqual(await heardNext(spokenMute), ['The long part.']);

  const clicked = await room(t, { texts: ['The long part.'], knobs: { softTurnMs: 3000, commandPollMs: 5, commandFreshMs: HANG_MS } });
  await clicked.say(3300);
  await clicked.still(300);
  await clicked.say(150);
  await click(clicked, 'mute', 240);
  await clicked.still(1500);
  assert.deepEqual(await heardNext(clicked), ['The long part.']);
});

test('GRIM-599: "Stop." at the computer does not wait for the held turn of a guest', async t => {
  const r = await room(t, { phones: true, chances: [0.1, 0.92], texts: ['So what I meant', 'Stop.'] });
  await r.opens();
  await r.both(ROOM, VOICE, 600);
  await r.both(VOICE, VOICE, 300);
  await r.both(ROOM, ROOM, 900); // the guest sounds unfinished, so their turn is held for 2.5 s
  assert.deepEqual(await heardNext(r), ['Stop.']);
});

test('GRIM-599 claim 6: "Stop." at the computer leaves its unlabelled copy of a guest\'s held words behind', async t => {
  const guest = 'So what I meant to say';
  const r = await room(t, { phones: true, chances: [0.1, 0.92, 0.92], texts: [guest, guest, 'Stop.'] });
  await r.opens();
  await r.both(VOICE, VOICE, 1500); // the computer hears the guest too
  await r.both(ROOM, ROOM, 1290);
  await r.both(VOICE, ROOM, 300);
  await r.both(ROOM, ROOM, 780);
  const first = await wait(r.home);
  assert.deepEqual(heardIn(first), ['Stop.']);
  assert.doesNotMatch(first, /^from /m);
  await r.both(ROOM, ROOM, 3000);
  const second = await wait(r.home);
  assert.match(second, /^from \[voice from Ana on "Kitchen"\]$/m);
  assert.deepEqual(heardIn(second), [guest]);
});

test('GRIM-599: the end of voice throws away what is still on its way, so its goodbye plays', async t => {
  for (const still of [0, 450, 900]) {
    const r = await room(t, { held: true, texts: ['Said before.'], textMs: 300 });
    await r.say(1800);
    await r.still(still);
    assert.equal(await r.ask('mute-end'), 'mic-muted');
    void r.ask('say', { text: 'Voice is off.', end: true });
    await r.still(1500);
    await until(() => r.player.plays.length === 1, `the goodbye plays, ${still} ms after the last word`);
  }
});

// Holds incantation C125.
test('GRIM-703: the first sound after an unmute click is dropped also when the voice page takes the mic with the canceller behind', async t => {
  const behind: (() => void)[] = [];
  let isBehind = false;
  const aec = { active: true, close() {}, process: (frame: Buffer) => (isBehind ? new Promise(done => behind.push(() => done(frame))) : Promise.resolve(frame)) };
  const r = await room(t, { aec, phones: true, knobs: { commandPollMs: HANG_MS, commandFreshMs: HANG_MS } });
  const page = async (amp: number, ms: number) => {
    for (let i = 0; i < framesFor(ms); i++) {
      r.pipe.socket.write(messageOf('s', Buffer.concat([numberOf(0), tone(amp)])));
      r.t += FRAME;
      await r.pipe.heard();
      await r.lands();
    }
  };
  await cli(r.home, 'mute');
  await r.say(600);
  isBehind = true;
  await r.say(FRAME);
  press(r, 'unmute', 0);
  r.pipe.socket.write(messageOf('g', Buffer.alloc(0)));
  await until(() => r.recorder.killed, 'the page has the mic');
  while (behind.length) {
    behind.shift()!();
    await r.lands();
  }
  await page(VOICE, 900);
  await page(ROOM, 3000);
  const line = r.trace().find(one => one.outcome === 'delivered');
  // captureMs, 120 ms, is dropped after the click: a frame of it was in the canceller at the most.
  assert.ok(line.voiceMs <= 900 - 90 && line.voiceMs >= 600, `the sound after the unmute: ${line.voiceMs}`);
});

// Holds incantation C126.
test('GRIM-703: the end of voice throws away the held part of a long talk, also with a mute click not read yet', async t => {
  const r = await room(t, { held: true, texts: ['The long part.'], knobs: { softTurnMs: 3000, commandPollMs: HANG_MS, commandFreshMs: HANG_MS } });
  const next = r.ask('wait');
  await r.say(3300);
  await r.still(450);
  assert.deepEqual(r.trace().map(line => line.outcome), ['delivered'], 'the long part is held for its rest');
  press(r, 'mute', 100);
  assert.equal(await r.ask('mute-end'), 'mic-muted');
  await r.still(1500);
  assert.equal(existsSync(commandPath(r.home)), false, 'the click is read');
  assert.equal(await byNow(next), 'pending', 'nothing of it came');
});

test('GRIM-599 claim 6: words that wait in the text joiner are never joined over a mute', () => {
  const joiner = new Joiner();
  assert.deepEqual(joiner.offer({ text: 'said before', muteAt: 0 }, 0), []);
  assert.deepEqual(joiner.offer({ text: 'Said after.', muteAt: 1 }, 1).map((item: any) => item.text), ['said before', 'Said after.']);
});

// Holds incantation C8.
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
  const behind: (() => void)[] = [];
  const aec = { active: true, close() {}, process: (frame: unknown) => new Promise(done => behind.push(() => done(frame))) };
  const r = await room(t, { aec, texts: ['Said before.', 'Said after.'] });
  const through = async () => {
    while (behind.length) {
      behind.shift()!();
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

// Holds incantation C84.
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

/** A phone's speech detector: all over the room's level is speech. */
const isLoud = (frame: Buffer) => Math.abs(frame.readInt16LE(0)) > ROOM;

// The phone speaks for 600 ms, then the computer's mic hears "unmute" `after` ms later, or over the phone's end when below 0.
for (const [after, by, holds, when] of [
  [-600, ANA, true, 'over a phone\'s speech'],
  [-600, OWNER, true, 'over the speech of the owner\'s phone'],
  [-120, ANA, true, 'over the end of a phone\'s speech'],
  [900, ANA, true, '0.9 s after a phone\'s speech'],
  [1200, ANA, false, '1.2 s after a phone\'s speech'],
  [1200, ANA, true, '1.2 s after a phone\'s speech, with no detector, while its turn is open and still plays here'],
] satisfies [number, string, boolean, string][]) {
  // Holds incantation C37.
  test(`GRIM-701: an unmute heard ${when} ${holds ? 'leaves the computer muted' : 'counts'}`, async t => {
    const r = await room(t, { phones: true, texts: ['Unmute.', 'Unmute.', 'Unmute.'], ...(!when.includes('no detector') && { phoneSpeech: () => isLoud }) });
    await r.opens(by);
    assert.equal(await cli(r.home, 'mute'), 'mic-muted\n');
    const over = Math.max(0, -after);
    if (over < 600) await r.both(ROOM, VOICE, 600 - over);
    if (over) await r.both(VOICE, VOICE, over);
    else await r.both(ROOM, ROOM, after);
    if (over < 600) await r.both(VOICE, ROOM, 600 - over);
    await r.both(ROOM, ROOM, 3000);
    assert.equal(await cli(r.home, 'status') === 'muted\n', holds);
    if (!holds) return;
    await r.both(VOICE, ROOM, 600);
    await r.both(ROOM, ROOM, 3000);
    assert.notEqual(await cli(r.home, 'status'), 'muted\n', 'the computer\'s own word, with no phone speaking');
  });
}

// Holds incantation C37.
test('GRIM-701: an unmute heard over a phone\'s first words, before its gate knows the room, leaves the computer muted', async t => {
  const r = await room(t, { phones: true, texts: ['Unmute.'], phoneSpeech: () => isLoud });
  assert.equal(await cli(r.home, 'mute'), 'mic-muted\n');
  r.pipe.socket.write(messageOf('o', Buffer.concat([numberOf(1), Buffer.from(ANA, 'utf8')])));
  await r.both(VOICE, VOICE, 600);
  await r.both(ROOM, ROOM, 3000);
  assert.equal(await cli(r.home, 'status'), 'muted\n');
});

test('GRIM-701: a sentence whose text comes over a minute after it, as when the computer slept, is delivered', async t => {
  const r = await room(t, { texts: ['Ship the build now.'], textMs: 70_000 });
  const next = wait(r.home);
  await r.say(900);
  await r.still(4500);
  r.t += 70_000;
  await r.still(3000);
  assert.deepEqual(heardIn(await next), ['Ship the build now.']);
});

// Holds incantation C37.
test('GRIM-701: an unmute counts when a phone starts to speak after it, before its text is there', async t => {
  const r = await room(t, { phones: true, texts: ['Unmute.'], textMs: 1500 });
  await r.opens();
  assert.equal(await cli(r.home, 'mute'), 'mic-muted\n');
  await r.both(VOICE, ROOM, 600);
  await r.both(ROOM, ROOM, 300);
  await r.both(ROOM, VOICE, 1800);
  await r.both(ROOM, ROOM, 4500);
  assert.notEqual(await cli(r.home, 'status'), 'muted\n');
});

for (const [first, more] of [['computer', 0], ['phone', 300]] satisfies [string, number][]) {
  // Holds incantation C35.
  test(`GRIM-701: a computer's sentence comes too when under 70% of its words are in the phone's copy, the ${first}'s turn first`, async t => {
    const [part, whole, last] = ['Run it.', 'Run it after the lunch break.', 'Call the office today.'];
    const r = await room(t, { phones: true, texts: [part, whole, last] });
    await r.opens();
    await r.both(VOICE, VOICE, 900);
    if (more) await r.both(VOICE, ROOM, more);
    await r.both(ROOM, ROOM, 4500);
    await r.both(VOICE, ROOM, 900);
    await r.both(ROOM, ROOM, 1500);
    const heard: string[] = [];
    while (!heard.includes(last)) heard.push(...heardIn(await wait(r.home)));
    assert.deepEqual(heard.sort(), [last, part, whole].sort(), 'all that came up to the last sentence');
  });
}

test('GRIM-599 claim 6: a phone that joins two sentences replaces both of the computer\'s copies', async t => {
  const both = 'Ship the build now. Then call the office today.';
  const r = await room(t, { phones: true, chances: [0.1, 0.92, 0.92, 0.92], texts: ['Ship the build now.', 'Ship the build now.', both, 'Then call the office today.'] });
  await r.opens();
  await r.both(VOICE, VOICE, 1800);
  await r.both(ROOM, ROOM, 1500);
  await r.both(VOICE, VOICE, 1800);
  await r.both(ROOM, ROOM, 4500);
  const out = await wait(r.home);
  assert.match(out, /^from \[voice from Ana on "Kitchen"\]$/m);
  assert.deepEqual(heardIn(out), [both]);
  const next = wait(r.home);
  await r.both(ROOM, VOICE, 900);
  await r.both(ROOM, ROOM, 1500);
  assert.deepEqual(heardIn(await next), ['Run the tests.'], 'nothing came between');
});

for (const first of ['phone', 'computer']) {
  // Holds incantation C35.
  test(`GRIM-701: two sentences that a phone sends apart and the computer joins come once, the ${first}'s last turn first`, async t => {
    const [one, two, last] = ['Ship the build now.', 'Then call the office today.', 'Run the tests.'];
    const joined = `${one} ${two}`;
    const r = await room(t, { phones: true, chances: [0.92, 0.1, 0.92, 0.92], texts: [one, one, ...(first === 'phone' ? [two, joined] : [joined, two]), last] });
    await r.opens();
    await r.both(VOICE, VOICE, 1800);
    await r.both(ROOM, ROOM, 1500);
    await r.both(VOICE, VOICE, 1800);
    await (first === 'phone' ? r.both(VOICE, ROOM, 300) : r.both(ROOM, VOICE, 300));
    await r.both(ROOM, ROOM, 4500);
    await r.both(ROOM, VOICE, 900);
    await r.both(ROOM, ROOM, 1500);
    const heard: string[] = [];
    while (!heard.includes(last)) heard.push(...heardIn(await wait(r.home)));
    assert.deepEqual(heard, [one, two, last]);
  });
}

/** Two phones and the computer's mic at once, a frame of each at a time, each at its own level. */
const three = async (r: PauseRig, pc: number, one: number, two: number, ms: number) => {
  for (let i = 0; i < framesFor(ms); i++) {
    for (const [n, amp] of [[1, one], [2, two]]) r.pipe.socket.write(messageOf('s', Buffer.concat([numberOf(n), tone(amp)])));
    await r.pipe.heard();
    await r.frames(pc, 1);
  }
};
for (const [name, words, comes] of [
  ['a phone\'s longer sentence comes beside another phone\'s shorter one, and once', ['Ship the build now.', 'Ship the build now, then call the office today.', 'Ship the build now, then call the office today.'], [0, 1]],
  ['the computer\'s sentence comes when only a phone\'s turn that was not delivered holds it', ['Ship the build now, then call the big office.', 'Ship the build now, then call the office again today please.', 'Call the office again today please.'], [0, 2]],
  ['a sentence that says all of a phone\'s words and more comes', ['Check the deploy and the logs.', 'Check the deploy and the logs today.', 'First check the deploy and the logs today.'], [0, 1, 2]],
  ['a sentence heard with one word changed comes once', ['Ship the new build now.', 'Ship a new build now.', 'Ship the new build no.'], [0]],
  ['a sentence at the computer that says a phone\'s words again and again comes', ['Yes, okay.', 'Water my old green shoes.', 'Yes, yes, yes, okay, yes, okay.'], [0, 1, 2]],
  ['a phone\'s shorter sentence in another phone\'s longer one comes once', ['Ship the build now, then call the office today.', 'Ship the build now.', 'Ship the build now.'], [0]],
  ['three different sentences said at once all come', ['Call the office about a car now.', 'Today and water my old green shoes.', 'Call the office today and water the plants.'], [0, 1, 2]],
  ['a sentence that the computer joins from two phones comes once', ['Ship the build now.', 'Then call the office today.', 'Ship the build now. Then call the office today.'], [0, 1]],
] satisfies [string, string[], number[]][]) for (const isPcLast of [true, false]) {
  // Holds incantation C35.
  test(`GRIM-701: ${name}, the ${isPcLast ? 'computer' : 'phones'} last`, async t => {
    const last = 'Run the tests.';
    const r = await room(t, { phones: true, texts: [...(isPcLast ? words : [words[2], words[0], words[1]]), last] });
    await r.opens(ANA, 1);
    await r.opens(OMAR, 2);
    await three(r, VOICE, VOICE, VOICE, 1800);
    await (isPcLast ? three(r, VOICE, ROOM, ROOM, 300) : three(r, ROOM, VOICE, VOICE, 300));
    await three(r, ROOM, ROOM, ROOM, 4500);
    await three(r, ROOM, VOICE, ROOM, 900);
    await three(r, ROOM, ROOM, ROOM, 1500);
    const heard: string[] = [];
    while (!heard.includes(last)) heard.push(...heardIn(await wait(r.home)));
    assert.deepEqual(heard.slice(0, -1).sort(), comes.map(i => words[i]).sort());
  });
}

// Holds incantation C35.
test('GRIM-707: a long sentence on one phone comes beside a short one on another, also when it says the same words again', async t => {
  const [short, long] = ['Yes, okay.', 'Yes, yes, yes, okay, yes, okay.'];
  const r = await room(t, { phones: true, texts: [short, long] });
  await r.opens(ANA, 1);
  await r.opens(OWNER, 2);
  await three(r, ROOM, ROOM, VOICE, 900);
  await three(r, ROOM, VOICE, VOICE, 900);
  await three(r, ROOM, ROOM, VOICE, 3600);
  await three(r, ROOM, ROOM, ROOM, 4500);
  const out = [await wait(r.home), await wait(r.home)];
  assert.deepEqual(out.map(heardIn), [[short], [long]]);
  assert.ok(out[0].includes(`from ${ANA}\n`) && out[1].includes(`from ${OWNER}\n`));
});

// Holds incantation C35.
test('GRIM-707: two sentences that one phone sends apart and another joins come once', async t => {
  const [one, two, last] = ['Ship the build now.', 'Then call the office today.', 'Run the tests.'];
  const r = await room(t, { phones: true, chances: [0.92, 0.1, 0.92, 0.92], texts: [one, one, two, `${one} ${two}`, last] });
  await r.opens(ANA, 1);
  await r.opens(OMAR, 2);
  await three(r, ROOM, VOICE, VOICE, 1800);
  await three(r, ROOM, ROOM, ROOM, 1500);
  await three(r, ROOM, VOICE, VOICE, 1800);
  await three(r, ROOM, ROOM, VOICE, 300);
  await three(r, ROOM, ROOM, ROOM, 4500);
  await three(r, ROOM, VOICE, ROOM, 900);
  await three(r, ROOM, ROOM, ROOM, 1500);
  const heard: string[] = [];
  while (!heard.includes(last)) heard.push(...heardIn(await wait(r.home)));
  assert.deepEqual(heard, [one, two, last]);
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

/** What a turn can say of itself beside its words. */
type TurnFlags = { pcm?: Buffer; cut?: boolean; continued?: boolean; chain?: number; openedAt?: number; from?: number; personMs?: number };
const turnOf = (words: string, more: TurnFlags = {}) => ({ pcm: Buffer.from(words), voiceMs: 5000, waitMs: 720, ...more });
const holdOf = (chances: number[], more = {}) => {
  const released: any[] = [];
  return { released, hold: new TurnHold({ judge: { done: async () => chances.shift() ?? 0.9 }, release: (turn: any) => released.push(turn), finishedWaitMs: () => 1200, ...more }) };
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
  assert.deepEqual(joiner.offer({ text: 'and its rest', continued: true, chain: 1, ranOut: true }, 1).map((item: any) => item.text), ['the long part and its rest']);
  assert.deepEqual(joiner.offer({ text: 'no verdict on this' }, 2), [], 'without a verdict it waits, as before');
});

test('GRIM-599 claim 8: a wait that a person set is honoured', async t => {
  for (const [endOfSpeechMs, judge, at] of [[2000, undefined, 2000], [450, undefined, 450], [1500, undefined, 1200], [1500, null, 1500]] satisfies [number, undefined | null, number][]) {
    const r = await room(t, { settings: { endOfSpeechMs }, judge });
    await r.say(1800);
    await r.still(at - FRAME);
    assert.deepEqual(r.trace(), [], `${endOfSpeechMs}: nothing before ${at} ms`);
    await r.still(3 * FRAME);
    const waited = Number(/^timing: wait (\d+) /m.exec(await wait(r.home))![1]);
    assert.ok(waited >= at && waited <= at + FRAME, `${endOfSpeechMs}: ${waited}`);
  }
});

// Holds incantation C84.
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

// Holds incantation C80.
test('GRIM-599 claim 10: the trace gives each kept turn its wait and the pause before it, and no words with debug mode off', async t => {
  const r = await room(t, { texts: ['One.', 'One and two.'] });
  await r.say(1800);
  await r.still(870);
  await r.say(1800);
  await r.still(1500);
  assert.deepEqual(r.trace().map(line => [line.waitMs, line.pauseMs]), [[720, null], [720, 900]]);
  assert.ok(r.trace().every(line => !('text' in line)));
});

// Holds incantation C103.
test('GRIM-231 claim 4: the quiet carried into the next turn never crosses a mute, an unmute click, a new label or a change of mic', async t => {
  const LEFT = 900; // the quiet just before the switch: under the voice bar, not silence, and told from the room by its level
  const phone = async (r: PauseRig, amp: number, n: number) => r.both(ROOM, amp, n * FRAME);
  const pc = (r: PauseRig, amp: number, n: number) => r.frames(amp, n);
  const page = async (r: PauseRig, amp: number, n: number) => {
    for (let i = 0; i < n; i++) {
      r.pipe.socket.write(messageOf('s', Buffer.concat([numberOf(0), tone(amp)])));
      r.t += FRAME;
      await r.pipe.heard();
      await r.lands();
    }
  };
  const pageTakes = async (r: PauseRig) => {
    r.pipe.socket.write(messageOf('g', Buffer.alloc(0)));
    await until(() => r.recorder.killed, 'the page has the mic');
  };
  // A canceller that keeps the quiet and the silence that ends the turn, until `catchUp` hands them on.
  const kept: (() => void)[] = [];
  const aec = { active: true, close() {}, process: (f: any) => ([LEFT, 0].includes(Math.abs(f.readInt16LE(0))) ? new Promise(done => kept.push(() => done(f))) : Promise.resolve(f)) };
  const catchUp = async (r: PauseRig) => {
    while (kept.length) {
      kept.shift()!();
      await r.lands();
    }
  };
  type Step = (r: PauseRig, amp: number, n: number) => Promise<unknown>;
  const cases: Record<string, { aec?: object; first?: (r: PauseRig) => Promise<unknown>; before: Step; after: Step; act: (r: PauseRig) => Promise<unknown> }> = {
    'a mute click': { before: pc, after: pc, act: (r: PauseRig) => cli(r.home, 'mute') },
    'an unmute click': { first: (r: PauseRig) => cli(r.home, 'mute'), before: pc, after: pc, act: (r: PauseRig) => cli(r.home, 'unmute') },
    'the page taking the mic': { before: pc, after: page, act: pageTakes },
    'the page taking the mic, with the canceller behind': { aec, before: pc, after: page, act: async (r: PauseRig) => (await pageTakes(r), await catchUp(r)) },
    'a new label': { first: (r: PauseRig) => r.opens(), before: phone, after: phone, act: (r: PauseRig) => r.retag(OWNER) },
    "a phone's own mute": { first: (r: PauseRig) => r.opens(), before: phone, after: phone, act: (r: PauseRig) => phone(r, 0, 10) },
  };
  for (const [name, { aec, first, before, after, act }] of Object.entries(cases)) {
    const engine = fakeEngine();
    const heard: Buffer[] = [];
    (engine as { transcribe: unknown }).transcribe = async (pcm: Buffer) => (heard.push(Buffer.from(pcm)), 'Run the tests.');
    // A detector for the phone, as a real one has: without it, its mute's silence would drag the room's level down.
    const phoneSpeech = () => (frame: Buffer) => Math.abs(frame.readInt16LE(0)) === VOICE;
    const r = await room(t, { aec, engine, phoneSpeech, judge: null, phones: true, settings: { endOfSpeechMs: 700 } });
    await first?.(r);
    await before(r, VOICE, 20);
    await before(r, LEFT, 17);
    assert.equal(heard.length, 0, `${name}: the turn is still open`);
    await act(r);
    await after(r, VOICE, 20);
    await after(r, ROOM, 30);
    await until(() => heard.length === 2, `${name}: both turns are written out`);
    const levels = heard.map(pcm => new Set(Array.from({ length: pcm.length / 2 }, (_, i) => Math.abs(pcm.readInt16LE(i * 2)))));
    assert.ok(levels[0].has(LEFT) && levels[0].has(VOICE), `${name}: the first turn keeps its own quiet`);
    assert.ok(levels[1].has(VOICE) && !levels[1].has(LEFT) && !levels[1].has(0), `${name}: none of it, nor of the silence that ended it, is in the next turn`);
  }
});

for (const [what, then] of [
  ['leaves', async (r: PauseRig) => {
    r.pipe.socket.write(messageOf('c', numberOf(1)));
    await r.pipe.heard();
  }],
  ['leaves in the middle of the next part', async (r: PauseRig) => {
    await r.both(ROOM, VOICE, 300);
    r.pipe.socket.write(messageOf('c', numberOf(1)));
    await r.pipe.heard();
  }],
  ['mutes itself', (r: PauseRig) => r.both(ROOM, 0, 3000)],
] as [string, (r: PauseRig) => Promise<void>][]) {
  // Holds incantation C37, incantation C126.
  test(`GRIM-779: a long talk goes to the chat when the phone ${what} after a part of it, and holds no line`, async t => {
    const r = await room(t, { phones: true, knobs: LONG, texts: [TALK[0]] });
    await r.opens();
    await r.both(ROOM, VOICE, 900);
    await r.both(ROOM, ROOM, 120);
    assert.deepEqual(gates(r), ['cut'], 'the first part was cut in a lull');
    await then(r);
    const next = wait(r.home);
    await cli(r.home, 'status');
    assert.deepEqual(heardIn(String(await byNow(next))), [TALK[0]]);
  });
}

// Holds incantation C126.
test("GRIM-779: a long talk goes to the chat when the PC's page sends silence after a part of it", async t => {
  const r = await room(t, { phones: true, knobs: LONG, texts: [TALK[0]] });
  r.pipe.socket.write(messageOf('g'));
  await r.pipe.heard();
  await r.both(ROOM, ROOM, 1020, 0);
  await r.both(ROOM, VOICE, 900, 0);
  await r.both(ROOM, ROOM, 120, 0);
  assert.deepEqual(gates(r), ['cut'], 'the first part was cut in a lull');
  const next = wait(r.home);
  await r.both(ROOM, 0, 300, 0);
  await cli(r.home, 'status');
  assert.equal(await byNow(next), 'pending', 'a short mute is no end of the talk');
  await r.both(ROOM, 0, 2700, 0);
  await cli(r.home, 'status');
  assert.deepEqual(heardIn(String(await byNow(next))), [TALK[0]]);
});

// Holds incantation C35.
test('GRIM-779: a "Stop." with no turn waiting before it goes to the chat while a phone still hears someone', async t => {
  const r = await room(t, { phones: true, texts: ['Stop.'], knobs: { twiceMs: HANG_MS } });
  await r.opens();
  const next = wait(r.home);
  await r.both(VOICE, VOICE, 600);
  await r.both(ROOM, VOICE, 1800);
  await cli(r.home, 'status');
  assert.deepEqual(heardIn(String(await byNow(next))), ['Stop.']);
});

// Holds incantation C35.
test('GRIM-779: a "Wait." that the PC and a phone hear comes once, and the phone\'s copy holds no line of the chat', async t => {
  const r = await room(t, { phones: true, texts: ['Wait.', 'Wait.'] });
  await r.opens();
  const next = wait(r.home);
  await r.both(VOICE, VOICE, 600);
  await r.both(ROOM, VOICE, 1800);
  assert.deepEqual(heardIn(await next), ['Wait.']);
  const line = spoken(r, 'What would you like?');
  await r.both(ROOM, ROOM, 3000);
  assert.equal(await line, 'speaking\n');
  assert.deepEqual(r.trace().map(({ outcome }) => outcome), ['delivered', 'heard-twice']);
});

// Holds incantation C35.
test('GRIM-779: a request and then "Stop." that a phone hears too come once and in their order', async t => {
  const r = await room(t, { phones: true, texts: ['Run the tests.', 'Run the tests.', 'Stop.', 'Stop.'], textMs: [5000, 0, 5000, 0], knobs: { twiceMs: HANG_MS } });
  await r.opens();
  const next = wait(r.home);
  await r.both(VOICE, VOICE, 900);
  await r.both(ROOM, ROOM, 1500);
  await r.both(VOICE, VOICE, 300);
  await r.both(ROOM, ROOM, 9000);
  const outs = [await next];
  if (heardIn(outs[0]).length === 1) outs.push(await wait(r.home));
  assert.deepEqual(outs.flatMap(heardIn), ['Run the tests.', 'Stop.']);
  for (const out of outs) assert.match(out, /^from \[voice from Ana on "Kitchen"\]$/m, 'the phone\'s copy is the one that stays');
  const later = wait(r.home);
  await cli(r.home, 'status');
  assert.equal(await byNow(later), 'pending', 'and nothing after it');
});

// Holds incantation C35.
test('GRIM-779: a "Stop." waits behind a request that a phone is still hearing', async t => {
  const r = await room(t, { phones: true, texts: ['Run the tests.', 'Stop.', 'Run the tests. Stop.'], knobs: { twiceMs: HANG_MS } });
  await r.opens();
  const next = wait(r.home);
  await r.both(VOICE, VOICE, 900);
  await r.both(ROOM, VOICE, 1500);
  await r.both(VOICE, VOICE, 300);
  await r.both(ROOM, VOICE, 1500);
  await cli(r.home, 'status');
  assert.equal(await byNow(next), 'pending', 'neither goes while the phone may hold them');
  await r.both(ROOM, ROOM, 3000);
  const out = await next;
  assert.deepEqual(heardIn(out), ['Run the tests. Stop.']);
  assert.match(out, /^from \[voice from Ana on "Kitchen"\]$/m);
});

// Holds incantation C35.
test('GRIM-779: a "Stop." comes after a request that a phone alone heard, also when the phone hears the "Stop." a little later', async t => {
  const r = await room(t, { phones: true, texts: ['Run the tests.', 'Stop.', 'Stop.'], knobs: { twiceMs: HANG_MS } });
  await r.opens();
  const next = wait(r.home);
  await r.both(ROOM, VOICE, 1200);
  await r.both(ROOM, ROOM, 900);
  await r.both(VOICE, ROOM, 90);
  await r.both(VOICE, VOICE, 330);
  await r.both(ROOM, VOICE, 90);
  await r.both(ROOM, ROOM, 3000);
  assert.deepEqual(heardIn(await next), ['Run the tests.', 'Stop.']);
});
