// Tests of gate.mjs (docs/spec/incantation/03-modules.md; claims 4, 7 and 9), from
// #622's listener tests with the sound server taken out. The turn logic is
// driven with scripted frames and scripted playback, tones and silence only,
// never recorded speech.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Gate, HeardQueue, Joiner, KNOBS, formatHeard, heardLines, isComplete, isFragment, isMuteWord, isStopWord, isUnmuteWord } from '../skills/incantation/scripts/gate.mjs';


// Frames: 30 ms of a square wave, so its level is exactly the amplitude.
const frame = (amp: number) => {
  const b = Buffer.alloc(960);
  for (let i = 0; i < 480; i++) b.writeInt16LE(i % 2 ? amp : -amp, i * 2);
  return b;
};
const QUIET = 1000;
const VOICE = 3163; // 10.0006 dB over QUIET
const OVER_6 = 1996; // 6.003 dB over QUIET: voice at the 6 dB the gate asks (T17)
const UNDER_6 = 1995; // 5.999 dB over QUIET

type GateRig = {
  gate: Gate; t: number; turns: any[]; barges: number; ends: any[]; shorts: any[]; unopened: any[];
  feed: (amp: number, n?: number, speech?: boolean | null) => void; calibrate: () => void; play: (n: number) => void; skip: (ms: number) => number;
};

// A gate and a clock that feeds it: each call advances 30 ms.
function rig(options: { silenceMs?: number; playing?: number; knobs?: Record<keyof typeof KNOBS, number>; t?: number } = {}) {
  const gate = new Gate({ silenceMs: 300, ...options });
  const r = { gate, t: options.t ?? 0, turns: [], barges: 0, ends: [], shorts: [], unopened: [] } as unknown as GateRig;
  r.feed = (amp: number, n = 1, speech: boolean | null = true) => {
    for (let i = 0; i < n; i++) {
      for (const e of gate.frame(frame(amp), r.t, null, speech as boolean)) {
        if (e.type === 'turn') r.turns.push(e);
        else if (e.type === 'cut-over') r.ends.push(e);
        else if (e.type === 'short') r.shorts.push(e);
        else if (e.type === 'unopened') r.unopened.push(e);
        else if (e.type === 'barge') r.barges++;
      }
      r.t += 30;
    }
  };
  r.calibrate = () => r.feed(QUIET, 34);
  r.play = (n: number) => gate.playback(n, r.t);
  r.skip = (ms: number) => (r.t += ms);
  return r;
}

// Claim 19: the turn logic.

test('T17: a frame 6 dB over the floor is voice and one just under is not; the person\'s own noise cancelling, not this gate, is the main filter', () => {
  const over = rig();
  over.calibrate();
  over.feed(OVER_6, 14);
  over.feed(QUIET, 12);
  assert.equal(over.turns.length, 1);
  const under = rig();
  under.calibrate();
  under.feed(UNDER_6, 10);
  under.feed(QUIET, 12);
  assert.equal(under.turns.length, 0);
  assert.equal(KNOBS.voiceDb, 6);
});

test('a turn ends after the end-of-speech wait, not before', () => {
  const r = rig({ silenceMs: 300 });
  r.calibrate();
  r.feed(VOICE, 14);
  r.feed(QUIET, 9);
  assert.equal(r.turns.length, 0);
  r.feed(QUIET, 1);
  assert.equal(r.turns.length, 1);
  assert.equal(r.turns[0].silenceMs, 300);
});

// Holds incantation C13.
test('T17: a 0.12 s turn, a clipped "yes", is delivered and a 0.09 s click is dropped, after a reply or not', () => {
  for (const afterReply of [false, true]) {
    const r = rig();
    r.calibrate();
    if (afterReply) {
      r.play(1);
      r.skip(60);
      r.play(0);
    }
    r.feed(VOICE, 4); // 0.12 s
    r.feed(QUIET, 12);
    r.feed(VOICE, 3); // 0.09 s
    r.feed(QUIET, 12);
    assert.deepEqual(r.ends, [], 'a click with no cut before it ends no chain');
    assert.equal(r.turns.length, 1, afterReply ? 'after a reply' : 'with no reply before it');
  }
  assert.equal(KNOBS.minVoiceMs, 120);
});

test('GRIM-429 claim 5 (gate): a turn says when it opened, its voice and its length; a turn under minVoiceMs is reported as short, not lost unseen', () => {
  const r = rig();
  r.calibrate();
  const opened = r.t;
  r.feed(VOICE, 4); // 0.12 s
  r.feed(QUIET, 12);
  assert.equal(r.turns.length, 1);
  assert.equal(r.turns[0].openedAt, opened);
  assert.equal(r.turns[0].voiceMs, 120);
  assert.equal(r.turns[0].lengthMs, 14 * 30, '4 frames of voice and the 10 of silence that end it');
  const click = r.t;
  r.feed(VOICE, 3); // 0.09 s
  r.feed(QUIET, 12);
  assert.equal(r.turns.length, 1, 'the click is no turn');
  assert.deepEqual(r.shorts, [{ type: 'short', openedAt: click, voiceMs: 90, lengthMs: 15 * 30, waitMs: 300, pauseMs: 390 }]);
  assert.equal(r.barges, 0, 'a short turn is no barge-in');
});

// Holds incantation C128.
test('GRIM-429 claim 5 (gate): with near-misses on, a stretch of 120 ms that is speech under the bar, or loud and not speech, is reported once as unopened; off, nothing is', () => {
  const on = rig();
  on.gate.nearMiss = true;
  on.calibrate();
  on.feed(UNDER_6, 4, true); // 0.12 s of speech, under the 6 dB bar
  on.feed(QUIET, 2, false);
  on.feed(VOICE, 4, false); // 0.12 s, loud, and the detector said no
  on.feed(QUIET, 2, false);
  on.feed(UNDER_6, 3, true); // 0.09 s: too short to count
  on.feed(QUIET, 2, false);
  assert.equal(on.turns.length, 0);
  assert.deepEqual(on.unopened.map(e => [e.reason, e.lengthMs]), [['quiet', 120], ['not-speech', 120]]);
  assert.equal(on.unopened[0].openedAt, 34 * 30);
  // A quiet start that becomes a turn is that turn's, not a near-miss.
  on.feed(UNDER_6, 4, true);
  on.feed(VOICE, 6, true);
  on.feed(QUIET, 12, false);
  assert.equal(on.turns.length, 1);
  assert.equal(on.unopened.length, 2);
  // With no speech detector (`speech` null), a quiet frame is no near-miss: nothing says it was speech.
  on.feed(UNDER_6, 6, null);
  on.feed(QUIET, 2, null);
  assert.equal(on.unopened.length, 2);

  const off = rig();
  off.calibrate();
  off.feed(UNDER_6, 6, true);
  off.feed(VOICE, 6, false);
  off.feed(QUIET, 2, false);
  assert.deepEqual(off.unopened, [], 'off, the gate does not count them');
  assert.equal(KNOBS.nearMissMs, 120);
});

test('T5 and T17: a headset that gates the room to zero: a room at -70 dBFS opens no turn, a quiet word at -50 dBFS does, and speech does', () => {
  const r = rig();
  r.feed(0, 34); // noise cancelling: the room reads as silence, so the relative floor is meaningless
  r.feed(10, 40); // -70 dBFS: a headset's own hiss
  r.feed(0, 12);
  assert.equal(r.turns.length, 0, 'a quiet room is not a turn');
  r.feed(33, 20); // -60 dBFS, under the absolute floor
  r.feed(0, 12);
  assert.equal(r.turns.length, 0, 'nor is a sound under the floor');
  r.feed(100, 8); // -50 dBFS: a quiet word, over a near-zero floor
  r.feed(0, 12);
  assert.equal(r.turns.length, 1, 'a quiet word is a turn: the canceller in front of the mic is trusted to keep the rest out');
  r.feed(VOICE, 15); // speech, -20 dBFS
  r.feed(0, 12);
  assert.equal(r.turns.length, 2, 'speech still is');
  assert.ok(KNOBS.minVoiceDbfs <= -45 && KNOBS.minVoiceDbfs >= -65);
  assert.equal(KNOBS.minVoiceDbfs, -55);
});

test('a turn is cut at 30 s and the rest goes on as the next turn, marked as its continuation', () => {
  const r = rig();
  r.calibrate();
  r.feed(VOICE, 1100); // 33 s of voice
  r.feed(QUIET, 12);
  assert.equal(r.turns.length, 2);
  assert.ok(r.turns[0].pcm.length >= 960 * 990 && r.turns[0].pcm.length <= 960 * 1000);
  assert.equal(r.turns[0].cut, true, 'the first part says it was cut');
  assert.equal(r.turns[1].cut, false);
  assert.equal(r.turns[1].continued, true, 'the rest says it continues a cut turn');
  assert.equal(r.turns[0].chain, r.turns[1].chain, 'and both name the same chain');
  assert.equal(r.turns[0].continued, false);
});

test('a turn nears its limit: the cut waits for a lull between words, not the middle of one, and the hard limit still holds', () => {
  const r = rig();
  r.calibrate();
  r.feed(VOICE, 840); // 25.2 s of voice, past the soft limit, with no lull yet
  assert.equal(r.turns.length, 0, 'a word is not cut for the soft limit alone');
  r.feed(QUIET, 1); // a lull between words
  assert.equal(r.turns.length, 1);
  assert.equal(r.turns[0].cut, true);
  r.feed(VOICE, 30);
  r.feed(QUIET, 12);
  assert.equal(r.turns[1].continued, true);
  // Without any lull the hard limit cuts at 30 s as before.
  const hard = rig();
  hard.calibrate();
  hard.feed(VOICE, 1000);
  assert.equal(hard.turns.length, 1);
});

test('GRIM-429 S5: the floor one gate measured carries over to a new gate, which hears against it at once, with no calibration of its own', () => {
  const a = rig();
  a.calibrate();
  // Each new gate hears one frame: a quiet frame would move the floor it is judged against.
  const under = rig();
  under.gate.floor = a.gate.floor;
  assert.equal(under.gate.floor, a.gate.floor);
  under.feed(UNDER_6, 1);
  assert.equal(under.gate.hearing, false, 'a frame just under the carried floor\'s bar opens no turn');
  const over = rig();
  over.gate.floor = a.gate.floor;
  over.feed(OVER_6, 1);
  assert.equal(over.gate.hearing, true, 'a frame over it does, on the first frame');
});

test('GRIM-429 S5.3: when the end-of-speech wait and the soft limit fall on one frame, silence wins: the turn ends, and is not cut', () => {
  // The soft limit is set to the turn's length on the frame its silence reaches
  // silenceMs: its pre-roll, 10 frames of voice and 10 of silence (300 ms).
  const softTurnMs = (KNOBS.preRollFrames + 20) * KNOBS.frameMs;
  const r = rig({ knobs: { ...KNOBS, softTurnMs } });
  r.calibrate();
  r.feed(QUIET, KNOBS.preRollFrames);
  r.feed(VOICE, 10);
  r.feed(QUIET, 9);
  assert.equal(r.turns.length, 0, 'neither rule fires before that frame');
  r.feed(QUIET, 1);
  assert.equal(r.turns.length, 1);
  assert.equal(r.turns[0].lengthMs, softTurnMs, 'the soft limit is due on this frame too');
  assert.equal(r.turns[0].cut, false);
});

test('a turn that begins after the cut by more than the end-of-speech wait is not a continuation, and the gate says the chain is over', () => {
  const r = rig({ silenceMs: 300 });
  r.calibrate();
  r.feed(VOICE, 1000); // cut at the hard limit
  r.feed(QUIET, 15);
  assert.deepEqual(r.ends.map(e => e.chain), [r.turns[0].chain], 'one end-of-chain event, once');
  r.feed(VOICE, 20);
  r.feed(QUIET, 12);
  assert.equal(r.turns[1].continued, false);
  assert.equal(r.turns[1].chain, undefined);
});

test('claim 6 (gate): a turn that begins while a reply plays, or within echoHoldMs of one, is flagged overlap; a later one is not', () => {
  const r = rig();
  r.calibrate();
  r.play(1);
  r.feed(VOICE, 10); // the person talks over a reply
  r.play(0);
  r.feed(QUIET, 12);
  assert.equal(r.turns[0].overlap, true);
  r.feed(QUIET, 5);
  r.feed(VOICE, 10); // within 1.5 s of the reply's end
  r.feed(QUIET, 12);
  assert.equal(r.turns[1].overlap, true);
  r.skip(KNOBS.echoHoldMs + 100);
  r.feed(VOICE, 10);
  r.feed(QUIET, 12);
  assert.equal(r.turns[2].overlap, false);
  assert.equal(KNOBS.echoHoldMs, 1500);
  assert.equal(KNOBS.preRollFrames, 20, 'about 0.6 s kept from before a voice is confirmed');
});

test('T11: the mic is never closed to the session\'s own speech: a turn is heard while a reply plays, and right after it', () => {
  const r = rig();
  r.calibrate();
  r.play(1);
  r.feed(VOICE, 20);
  r.feed(QUIET, 12);
  assert.equal(r.turns.length, 1, 'heard while a reply plays');
  r.play(0);
  r.feed(VOICE, 15); // no tail: it is heard at once
  r.feed(QUIET, 12);
  assert.equal(r.turns.length, 2, 'heard the moment it ends');
  assert.equal(rig({ playing: 1 }).gate.playing, true, 'one already playing at start is known');
});

test('T8: voice over a playing reply is a barge-in, once per turn, at 360 ms of voice; none when nothing plays', () => {
  const r = rig();
  r.calibrate();
  r.feed(VOICE, 30);
  r.feed(QUIET, 12);
  assert.equal(r.barges, 0, 'no reply playing: no barge');
  r.play(1);
  r.feed(VOICE, 11); // 330 ms
  assert.equal(r.barges, 0, 'a cough is not enough');
  r.feed(VOICE, 1); // 360 ms
  assert.equal(r.barges, 1);
  r.feed(VOICE, 20);
  assert.equal(r.barges, 1, 'once for the turn');
  r.feed(QUIET, 12);
  assert.equal(r.turns.at(-1)!.barged, true, 'the turn says it cut a reply off');
  r.feed(VOICE, 20);
  assert.equal(r.barges, 2, 'a new turn over the same reply cuts again');
});

test('a turn is marked after reply once any playback began after the last delivery, even a turn that began over the reply', () => {
  const r = rig();
  r.calibrate();
  r.feed(VOICE, 14);
  r.feed(QUIET, 12);
  assert.equal(r.turns[0].afterReply, false, 'no playback yet');
  r.gate.delivered(r.t);
  // A yes said after the delivery but before the say-back plays is not marked.
  r.feed(VOICE, 14);
  r.feed(QUIET, 12);
  assert.equal(r.turns[1].afterReply, false);
  r.gate.delivered(r.t);
  r.skip(30);
  r.play(1);
  r.skip(900);
  r.play(0);
  r.feed(VOICE, 14);
  r.feed(QUIET, 12);
  assert.equal(r.turns[2].afterReply, true);
  assert.equal(r.turns[2].firstAfterReply, true);
  r.feed(VOICE, 14);
  r.feed(QUIET, 12);
  assert.equal(r.turns[3].afterReply, true);
  assert.equal(r.turns[3].firstAfterReply, false, 'only the first after each playback');
  r.gate.delivered(r.t);
  r.feed(VOICE, 14);
  r.feed(QUIET, 12);
  assert.equal(r.turns[4].afterReply, false, 'a delivery clears the mark until the next playback');
  r.play(1);
  r.feed(VOICE, 14); // over the reply
  r.feed(QUIET, 12);
  assert.equal(r.turns[5].afterReply, true, 'a turn over a playing reply is a reply to it');
});

test('hearing is true while a turn is open', () => {
  const r = rig();
  r.calibrate();
  assert.equal(r.gate.hearing, false);
  r.feed(VOICE, 3);
  assert.equal(r.gate.hearing, true);
  r.feed(QUIET, 12);
  assert.equal(r.gate.hearing, false);
});

test('the queue keeps 20 turns, drops the oldest, and ages out a turn after 5 minutes', () => {
  const q = new HeardQueue();
  for (let i = 0; i < 25; i++) q.push({ text: `t${i}`, at: 0 });
  assert.equal(q.items.length, 20);
  assert.equal(q.items[0].text, 't5');
  assert.equal(q.dropped, 5);
  assert.equal(q.ready(KNOBS.ageMs + 1), false);
  assert.equal(q.dropped, 25);
});

/** What a heard turn can say of itself beside its words. */
type Flags = { afterReply?: boolean; exempt?: boolean; cut?: boolean; continued?: boolean; chain?: number; langs?: string[] };

// Holds incantation C16.
test('deliveries are held to 4 a minute, except the turns that are never held', () => {
  const q = new HeardQueue();
  const put = (text: string, extra: Flags = {}) => q.push({ text, at: 0, ...extra });
  for (let i = 0; i < 4; i++) {
    put(`a${i}`);
    assert.equal(q.ready(i * 1000), true);
    q.take(i * 1000);
  }
  put('held');
  assert.equal(q.ready(10_000), false);
  assert.equal(q.nextAt(10_000), 60_000);
  assert.equal(q.ready(60_001), true);
  q.take(60_001);
  put('hold-again');
  put('stop', { exempt: isStopWord('Stop.') });
  assert.equal(q.ready(61_000), true);
  const taken = q.take(61_000);
  assert.deepEqual(taken.turns.map(t => t.text), ['hold-again', 'stop'], 'a never-held turn lets the whole queue go, in order');
  assert.equal(q.deliveries.length, 4, 'and does not count toward the cap');
  q.push({ text: 'first marked', at: 0, exempt: true });
  assert.equal(q.ready(62_000), true);
  q.take(62_000);
  q.push({ text: 'second marked', at: 0, exempt: false });
  q.deliveries = [61_000, 61_100, 61_200, 61_300];
  assert.equal(q.ready(62_100), false, 'a second marked turn after the same playback is held');
});

// Holds incantation C16.
test('stop, that is all and wait, as a whole turn, are never held', () => {
  for (const yes of ['Stop.', 'stop', "That's all!", 'thats all', 'Wait', 'wait.']) assert.equal(isStopWord(yes), true, yes);
  for (const no of ['stop that now', 'wait for the build', 'please stop', '']) assert.equal(isStopWord(no), false, no);
});

// Holds incantation C13.
test('T5: a turn whose whole text is a silence phrase or a filler is dropped, each one named; a word a person could mean is not', () => {
  for (const junk of ['you', 'You.', 'Thank you.', 'thank you', 'Thanks for watching.', 'Thank you for watching!', 'Uh', 'Um...', 'hmm', '[BLANK_AUDIO]', '(silence)', '...', '', '  ']) assert.equal(isFragment(junk), true, JSON.stringify(junk));
  for (const real of ['yes', 'No.', 'stop', 'wait', 'you should rename it', 'thank you, run the tests', 'okay', 'mute', 'Got it']) assert.equal(isFragment(real), false, real);
});

test('T11: mute and unmute, as a whole turn, are the person\'s mic words', () => {
  for (const w of ['Mute.', 'mute', 'Mute the mic!', 'mute microphone']) assert.equal(isMuteWord(w), true, w);
  for (const w of ['Unmute.', 'un-mute', 'Unmute the mic', 'unmute microphone']) assert.equal(isUnmuteWord(w), true, w);
  for (const w of ['mute the build', 'please mute', 'unmute the volume on the video', 'mute mute', '']) assert.equal(isMuteWord(w) || isUnmuteWord(w), false, w);
  assert.equal(isMuteWord('unmute'), false);
  assert.equal(isUnmuteWord('mute'), false);
});

// Holds incantation C12.
test('a turn that was cut is held for its continuation and joined to it, whatever its punctuation; nothing is lost and nothing waits for ever', () => {
  const item = (text: string, extra: Flags = {}) => ({ text, at: 0, afterReply: false, exempt: false, ...extra });
  const j = new Joiner();
  // The first part ends a sentence, and is still held: its continuation is coming.
  assert.deepEqual(j.offer(item('That is the first part.', { cut: true, chain: 1 }), 0), []);
  assert.equal(j.nextAt(), KNOBS.cutJoinMs);
  const out = j.offer(item('and here is the rest.', { continued: true, chain: 1 }), 5000);
  assert.deepEqual(out.map((i: any) => i.text), ['That is the first part. and here is the rest.']);
  assert.equal(j.nextAt(), null);
  // A reply to the session's speech is held too when it was cut, and its continuation joins it though it is marked afterReply.
  assert.deepEqual(j.offer(item('first', { cut: true, chain: 2, afterReply: true }), 0), []);
  const reply = j.offer(item('second.', { continued: true, chain: 2, afterReply: true }), 10);
  assert.deepEqual(reply.map((i: any) => [i.text, i.afterReply]), [['first second.', true]]);
  // A chain of several cuts is one turn.
  j.offer(item('one', { cut: true, chain: 3 }), 0);
  assert.deepEqual(j.offer(item('two', { cut: true, continued: true, chain: 3 }), 10), []);
  assert.deepEqual(j.offer(item('three.', { continued: true, chain: 3 }), 20).map((i: any) => i.text), ['one two three.']);
  // A continuation that never arrives: the held part goes when the chain is over, or at the bound.
  j.offer(item('lonely part', { cut: true, chain: 4 }), 0);
  assert.deepEqual(j.flush(5).map(i => i.text), ['lonely part'], 'the gate said the chain is over');
  assert.equal(j.flush(6).length, 0);
  j.offer(item('another', { cut: true, chain: 5 }), 0);
  assert.deepEqual(j.due(KNOBS.cutJoinMs - 1), []);
  assert.deepEqual(j.due(KNOBS.cutJoinMs).map(i => i.text), ['another']);
  // A flush for another chain leaves a held part alone.
  j.offer(item('held', { cut: true, chain: 6 }), 0);
  assert.deepEqual(j.flush(5, 7), []);
  assert.deepEqual(j.flush(5, 6).map(i => i.text), ['held']);
});

test('heard text longer than one line is split at word ends into several lines, none lost and none cut', () => {
  const words = Array.from({ length: 300 }, (_, i) => `word${i}`).join(' ');
  const lines = heardLines(words, true);
  assert.ok(lines.length >= 3);
  assert.match(lines[0], /^Heard \(after reply\): "/);
  for (const l of lines.slice(1)) assert.match(l, /^Heard: "/);
  const back = lines.map(l => l.replace(/^Heard(?: \(after reply\))?: "/, '').replace(/"$/, '')).join(' ');
  assert.equal(back, words, 'every word, in order');
  for (const l of lines) assert.ok(l.length <= KNOBS.maxText + 30);
  assert.deepEqual(heardLines('short', false), ['Heard: "short"']);
  assert.deepEqual(heardLines('say "hi"', false), ['Heard: "say \\"hi\\""']);
  // One unbroken run longer than a line is cut at the line, and the rest goes on as its own line.
  const run = heardLines('x'.repeat(1100), false);
  assert.equal(run.map(l => l.length - 'Heard: ""'.length).reduce((a, b) => a + b, 0), 1100);
});

// Holds incantation C12.
test('T10: a turn that stops mid-sentence is held and joined to the next; one that ends a sentence goes at once', () => {
  assert.equal(isComplete('Run the tests.'), true);
  assert.equal(isComplete('Is it done?'), true);
  assert.equal(isComplete('and then rename the'), false);
  const j = new Joiner();
  const item = (text: string, extra: Flags = {}) => ({ text, at: 0, afterReply: false, exempt: false, ...extra });
  assert.deepEqual(j.offer(item('Run the tests.'), 0).map((i: any) => i.text), ['Run the tests.']);
  assert.deepEqual(j.offer(item('and then rename the'), 0), []);
  assert.equal(j.nextAt(), KNOBS.joinMs);
  assert.deepEqual(j.due(KNOBS.joinMs - 1), []);
  const joined = j.offer(item('parse helper, please.'), 1000);
  assert.deepEqual(joined.map((i: any) => i.text), ['and then rename the parse helper, please.']);
  assert.equal(j.nextAt(), null);
  // A held turn goes on its own when nothing joins it.
  j.offer(item('so I was thinking'), 0);
  assert.deepEqual(j.due(KNOBS.joinMs).map(i => i.text), ['so I was thinking']);
  // A stop word and a reply to the session's speech are never held, and let a held turn go first.
  j.offer(item('so I was thinking'), 0);
  assert.deepEqual(j.offer(item('stop', { exempt: true }), 10).map((i: any) => i.text), ['so I was thinking', 'stop']);
  j.offer(item('so I was thinking'), 0);
  assert.deepEqual(j.offer(item('yes', { afterReply: true }), 10).map((i: any) => i.text), ['so I was thinking', 'yes']);
  assert.deepEqual(j.offer(item('yes', { afterReply: true }), 20).map((i: any) => i.text), ['yes'], 'a reply is not held for a sentence mark');
  // At most four turns join.
  let out = [];
  for (let i = 0; i < 6 && !out.length; i++) out = j.offer(item(`part ${i}`), i);
  assert.equal(out.length, 1);
  assert.equal(out[0].joins, KNOBS.maxJoins);
});

// Claim 21: what `wait` prints.

test('heard text is printed with hidden characters removed, quotes escaped and cut at 500', () => {
  assert.equal(formatHeard('hello', false), 'Heard: "hello"');
  assert.equal(formatHeard('hello', true), 'Heard (after reply): "hello"');
  assert.equal(formatHeard('a\u0007b‮c d​e\u0000f\ng', false), 'Heard: "abcdefg"');
  assert.equal(formatHeard('say "hi" \\ now', false), 'Heard: "say \\"hi\\" \\\\ now"');
  const long = formatHeard('x'.repeat(900), false);
  assert.equal(long, `Heard: "${'x'.repeat(500)}"`);
});

test('incantation C61: two joined turns carry both their languages', () => {
  const item = (text: string, extra: Flags = {}) => ({ text, at: 0, afterReply: false, exempt: false, ...extra });
  const j = new Joiner();
  assert.deepEqual(j.offer(item('Bonjour,', { cut: true, chain: 1, langs: ['fr'] }), 0), []);
  const [joined] = j.offer(item('and the rest.', { continued: true, chain: 1, langs: ['en'] }), 10);
  assert.deepEqual([...joined.langs].sort(), ['en', 'fr']);
  const k = new Joiner();
  k.offer(item('one', { cut: true, chain: 2 }), 0);
  const [plain] = k.offer(item('two.', { continued: true, chain: 2, langs: ['de'] }), 10);
  assert.deepEqual(plain.langs, ['de'], 'a turn with no language adds none');
});

// Holds incantation C127.
test('GRIM-510 claim 1 (gate): 2 s of voice over a playing line stops it, once a turn, before any transcript; 1.98 s does not, and nothing stops with no line playing', () => {
  assert.equal(KNOBS.stopOverMs, 2000);
  const r = rig();
  const stops = [];
  const feed = (amp: number, n: number) => {
    for (let i = 0; i < n; i++) {
      for (const e of r.gate.frame(frame(amp), r.t, null, true)) if (e.type === 'stop-over') stops.push(e);
      r.t += 30;
    }
  };
  r.calibrate();
  feed(VOICE, 80);
  feed(QUIET, 12);
  assert.equal(stops.length, 0, 'no line playing: nothing to stop');
  r.play(1);
  feed(VOICE, 66); // 1980 ms
  assert.equal(stops.length, 0, 'under 2 s the line plays on, lowered');
  feed(VOICE, 1); // 2010 ms
  assert.equal(stops.length, 1, 'at 2 s it stops, with the turn still open');
  assert.equal(r.gate.hearing, true);
  feed(VOICE, 40);
  assert.equal(stops.length, 1, 'once for the turn');
});

// Holds incantation C84.
test('GRIM-510 S4: the end-of-speech wait can change while the gate runs, and the next turn ends on the new one', () => {
  const r = rig({ silenceMs: 1500 });
  r.calibrate();
  r.gate.silenceMs = 690;
  r.feed(VOICE, 10);
  r.feed(QUIET, 22); // 660 ms
  assert.equal(r.turns.length, 0, 'under the new wait the turn is still open');
  r.feed(QUIET, 1); // 690 ms
  assert.equal(r.turns.length, 1);
  assert.equal(r.turns[0].silenceMs, 690, 'the turn says the wait it was ended on');
});

// GRIM-231: the quiet between two turns. Each frame carries its number in its first sample, and `numbers` reads them back.
function numbered(silenceMs: number) {
  const gate = new Gate({ silenceMs });
  const r = { turns: [], shorts: 0, n: 0 } as unknown as { turns: number[][]; shorts: number; n: number; feed: (amp: number, count: number, speech?: boolean) => number };
  r.feed = (amp: number, count: number, speech = true) => {
    const first = r.n;
    for (let i = 0; i < count; i++) {
      const buf = frame(amp);
      buf.writeInt16LE(r.n, 0);
      for (const e of gate.frame(buf, r.n * 30, null, speech)) {
        if (e.type === 'turn') r.turns.push(numbers(e.pcm));
        else if (e.type === 'short') r.shorts++;
      }
      r.n++;
    }
    return first;
  };
  r.feed(QUIET, 34); // the room's level
  return r;
}
const numbers = (pcm: Buffer) => Array.from({ length: pcm.length / 960 }, (_, i) => pcm.readInt16LE(i * 960));
const run = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);

// Holds incantation C103.
test('GRIM-231 claim 1: speech that the detector had not noticed when the turn closed is in the next turn', () => {
  const r = numbered(700);
  r.feed(VOICE, 14);
  r.feed(QUIET, 17);
  const missed = r.feed(VOICE, 7, false); // the last 0.2 s before the close
  assert.equal(r.turns.length, 1, 'the turn closed on the last of them');
  r.feed(VOICE, 14);
  r.feed(QUIET, 24);
  assert.deepEqual(r.turns[1].filter((n: number) => n >= missed && n < missed + 7), run(missed, missed + 7));
});

// Holds incantation C103.
test('GRIM-231 claim 2: no frame between two turns is missing, up to the pre-roll limit, and none is in both', () => {
  // Each case: the wait, the frames of voice in the first turn, those of quiet after it, and how many of these are in neither turn.
  for (const [silenceMs, voice, quiet, dropped] of [[700, 14, 24, 0], [300, 14, 10, 0], [1500, 14, 50, 20], [700, 1000, 0, 0]]) {
    const r = numbered(silenceMs);
    const start = r.feed(VOICE, voice);
    if (quiet > 0) r.feed(QUIET, quiet);
    assert.equal(r.turns.length, 1, 'the first turn is over');
    const next = r.feed(VOICE, 14);
    r.feed(QUIET, 50);
    const kept = Math.min(quiet, 10);
    assert.deepEqual(r.turns[0], run(start, start + voice + kept));
    assert.deepEqual(r.turns[1], run(start + voice + kept + dropped, next + 24), `a wait of ${silenceMs} ms after ${voice} frames of voice`);
  }
});

// Holds incantation C103.
test('GRIM-231 claim 3: after a turn too short to keep, the next one starts with the quiet that followed it and none of its voice', () => {
  // At 300 ms the quiet alone does not fill the pre-roll, so voice that moved with it would show.
  for (const [silenceMs, quiet, moved] of [[700, 24, KNOBS.preRollFrames], [300, 10, 10]]) {
    const r = numbered(silenceMs);
    r.feed(VOICE, 3);
    r.feed(QUIET, quiet);
    assert.equal(r.shorts, 1);
    const next = r.feed(VOICE, 14);
    r.feed(QUIET, quiet);
    assert.deepEqual(r.turns, [run(next - moved, next + 24)], `a wait of ${silenceMs} ms`);
  }
});
