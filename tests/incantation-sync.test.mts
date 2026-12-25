// GRIM-294: the voice heard from the PC's speaker stays in step with the levels a band and the
// page draw, both counted off by mic frames, after the mic stalls and catches up in a burst.
// The listener runs with the steady player (stream.mjs) on a made-up ffplay whose output plays
// at the rate of the test's clock from its first sample, and plays silence when it has none.
// Tones and silence only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_RATE, makeStreamPlayer } from '../skills/incantation/scripts/stream.mjs';
import { runDir } from '../skills/incantation/scripts/lib.mjs';
import { rig, spoken } from './incantation-listen-fixture.mts';

const FRAME_MS = 30;
const LEAD_MS = 300; // as makeOutput sets it

// A 16-bit mono WAV of `parts`: how loud, and for how many seconds.
function wavOf(...parts: number[][]) {
  const samples = parts.flatMap(([amp, seconds]) => Array.from({ length: OUT_RATE * seconds }, (_, i) => (i % 2 ? amp : -amp)));
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0, 'latin1');
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(OUT_RATE, 24);
  b.writeUInt16LE(16, 34);
  samples.forEach((s, i) => b.writeInt16LE(s, 44 + i * 2));
  return b;
}

const frame = (amp: number) => {
  const b = Buffer.alloc(960);
  for (let i = 0; i < 480; i++) b.writeInt16LE(i % 2 ? amp : -amp, i * 2);
  return b;
};

type Speaker = { queue: number[]; from: number; playedAt: number | null; heard: any; played: number; drain: () => void; spawn: () => any };
type FakeChild = EventEmitter & { stderr: EventEmitter; stdin: EventEmitter & { write: (buf: Buffer) => any; end: () => void }; kill: () => void };

/** A made-up ffplay: its output takes the samples written, in order, at OUT_RATE of `now()`. */
function speaker(now: () => number) {
  const out = { queue: [], from: 0, playedAt: null, heard: null, played: 0 } as unknown as Speaker;
  // Plays what is due by now: a sample is heard at `playedAt`, and an empty queue lets time pass in silence.
  out.drain = () => {
    if (out.playedAt === null) return;
    let due = Math.floor(((now() - out.playedAt) * OUT_RATE) / 1000);
    out.playedAt += (due * 1000) / OUT_RATE;
    for (; due > 0 && out.from < out.queue.length; due--) {
      const s = out.queue[out.from++];
      if (s !== 0 && out.heard === null) out.heard = now();
    }
  };
  out.spawn = () => {
    const kid = new EventEmitter() as FakeChild;
    kid.stderr = new EventEmitter();
    kid.stdin = new EventEmitter() as FakeChild['stdin'];
    kid.stdin.write = buf => {
      out.drain();
      out.playedAt ??= now();
      for (let i = 0; i < buf.length; i += 2) out.queue.push(buf.readInt16LE(i));
      // As ffplay -stats prints: its output has taken audio, and a little waits.
      kid.stderr.emit('data', Buffer.from('   1.00 M-A:  0.000 fd=   0 aq=   10KB vq=    0KB sq=    0B \r', 'latin1'));
      return true;
    };
    kid.stdin.end = () => {};
    kid.kill = () => {};
    return kid;
  };
  return out;
}

// The line is 8 at its loud part; the room in these frames is 5.
const loudNow = (home: string) => /8$/.test(readFileSync(join(runDir(home), 'levels'), 'utf8').trim());

test('GRIM-294: after the mic stalls and catches up in a burst, the voice from the PC is heard when the levels show it, not seconds later', async t => {
  let r: any;
  const now = () => r?.t ?? 0; // the rig's clock, which starts at 0
  const out = speaker(now);
  // The canceller's reference, at 16 kHz: it is handed out as the stream is due to play, skipped time as silence.
  let reference = 0;
  const stream = makeStreamPlayer({ ffplay: 'ffplay', exists: () => true, spawn: out.spawn, now, timers: false, leadMs: LEAD_MS, onWrite: (s: Int16Array) => (reference += s.length) } as object);
  r = rig({ engineOptions: { synth: () => wavOf([0, 1], [8000, 2]) }, output: { stream, loopback: { active: false, close() {} }, close() {} } });
  t.after(r.cleanup);
  const l = await r.start();
  t.after(() => l.stop());
  let pumped = 0;
  const frames = async (n: number, { burst = false } = {}) => {
    for (let i = 0; i < n; i++, pumped++) {
      r.recorder.child.stdout.write(frame(1000));
      if (!burst) r.t += FRAME_MS;
      await new Promise(setImmediate);
      out.drain();
    }
  };
  await frames(40); // the room, steady
  // The mic goes still for two seconds, as a phone's on a busy network does or a busy listener's,
  // then hands over everything it held at once.
  r.t += 2000;
  out.drain();
  await frames(Math.round(2000 / FRAME_MS), { burst: true });
  await frames(40);

  out.heard = null;
  assert.equal(await spoken(r, 'All green.'), 'speaking\n');
  let shown = null;
  for (let i = 0; i < 200 && (shown === null || out.heard === null); i++) {
    await frames(1);
    if (shown === null && loudNow(r.home)) shown = r.t;
  }
  assert.ok(shown !== null && out.heard !== null, 'the loud part is both drawn and heard');
  const lateMs = out.heard - shown;
  // The digits run up to the lead ahead of the speaker, and a bucket is 250 ms.
  assert.ok(lateMs < LEAD_MS + 250 + 2 * FRAME_MS, `the voice came ${lateMs} ms after the levels showed it`);

  // The skip passes stream time alone: every loud sample of the line reaches the speaker.
  const loud = () => out.queue.filter(s => s !== 0).length;
  for (let i = 0; i < 200 && loud() < 2 * OUT_RATE; i++) await frames(1);
  assert.equal(loud(), 2 * OUT_RATE, 'the whole line is written, none of it skipped');
  // A stall and a burst in the middle of a line skip none of it either: the rest comes on after the burst.
  // The first line ends on the mic's clock, so frames go on while the second waits its turn.
  let second = null;
  spoken(r, 'All green again.').then(answer => (second = answer));
  for (let i = 0; i < 200 && second === null; i++) await frames(1);
  assert.equal(second, 'speaking\n');
  await frames(50); // into the line's loud part
  r.t += 2000;
  out.drain();
  await frames(Math.round(2000 / FRAME_MS), { burst: true });
  for (let i = 0; i < 300 && loud() < 4 * OUT_RATE; i++) await frames(1);
  assert.equal(loud(), 4 * OUT_RATE, 'the second line is written whole through the burst');
  // And the reference stays on the mic's clock: one frame of 16 kHz samples for each frame pumped.
  assert.ok(Math.abs(reference - pumped * FRAME_MS * 16) <= FRAME_MS * 16, `the reference holds ${reference} samples for ${pumped} frames`);
});
