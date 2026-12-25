// Tests of the steady output's mix of the phones' voices (docs/spec/incantation/03-modules.md;
// claim 17, the listener's half): each voice frame is summed with any line and other voice, clipped at full scale,
// and handed to the canceller's reference with the rest; a frame more than 200 ms late is dropped; and a voice
// meets GRIM-294's late-burst trim by losing the samples the trim skips, never by holding the stream back.
// A fake ffplay; tones only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { OUT_RATE, makeStreamPlayer } from '../skills/incantation/scripts/stream.mjs';

type FakeChild = EventEmitter & { stdin: PassThrough; stdout: PassThrough; stderr: PassThrough; kill: () => void; exitCode: number | null };

function fakeChild(onIn: (chunk: any) => void) {
  const child = new EventEmitter() as FakeChild;
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.stdin.on('data', onIn);
  child.kill = () => {};
  child.exitCode = null;
  return child;
}
const wav = (value: number, ms: number) => {
  const n = (OUT_RATE * ms) / 1000;
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0, 'latin1');
  b.write('WAVE', 8, 'latin1');
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(OUT_RATE, 24);
  b.writeUInt16LE(16, 34);
  b.write('data', 36, 'latin1');
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(value, 44 + i * 2);
  return b;
};
/** A voice frame as the pipe brings it: 16 kHz mono 16-bit, `ms` long, every sample `value`. */
const voice = (value: number, ms = 30) => {
  const b = Buffer.alloc((16 * ms) * 2);
  for (let i = 0; i < b.length / 2; i++) b.writeInt16LE(value, i * 2);
  return b;
};

/** A pumped player on a fake ffplay: `out` is every sample written to it, `ref` every sample of reference. */
function rig({ leadMs = 0, now = () => 0 }: { leadMs?: number; now?: () => number } = {}) {
  const out: number[] = [];
  const ref: number[] = [];
  const child = fakeChild((d: Buffer) => {
    for (let i = 0; i + 1 < d.length; i += 2) out.push(d.readInt16LE(i));
  });
  const player = makeStreamPlayer({ ffplay: 'ffplay', exists: () => true, spawn: () => child, onWrite: (s: Int16Array) => ref.push(...s), timers: false, latencyMs: 0, leadMs, now } as object);
  return { player, out, ref, flush: () => new Promise(r => setImmediate(r)) };
}
const count = (samples: any, value: number) => samples.filter((s: any) => s === value).length;

test('claim 17: a phone\'s voice is summed with the line playing and with another phone\'s, and goes to the reference with them', async () => {
  const { player, out, ref, flush } = rig();
  player!.play(wav(1000, 100));
  player!.voice(1, voice(2000));
  player!.voice(2, voice(300));
  player!.pump(30);
  await flush();
  assert.equal(out.length, (30 * OUT_RATE) / 1000, 'the voices add nothing to the stream\'s length');
  assert.ok(count(out, 3300) >= 700, `the line and both voices sound as one, got ${count(out, 3300)} of 720`);
  assert.ok(count(ref, 3300) >= 400, 'and the canceller\'s reference has the sum, so the PC\'s mic does not pass the voices on');
  player!.pump(30);
  await flush();
  assert.equal(count(out.slice(720), 1000), 720, 'with the frames played, the line goes on alone');
  player!.close();
});

test('claim 17: a voice with no line plays on its own, and a sum past full scale is clipped, not wrapped', async () => {
  const { player, out, ref, flush } = rig();
  player!.voice(1, voice(1500));
  player!.pump(30);
  await flush();
  assert.ok(count(out, 1500) >= 700, 'a voice plays with no line');
  player!.play(wav(30000, 100));
  player!.voice(1, voice(30000));
  player!.voice(2, voice(-30000));
  player!.voice(3, voice(30000));
  player!.pump(30);
  await flush();
  const second = out.slice(720);
  assert.ok(count(second, 32767) >= 700, 'clipped at full scale');
  assert.equal(second.some((s: any) => s < 0), false, 'never wrapped round to a negative sample');
  assert.ok(count(ref, 32767) >= 300, 'the reference is clipped the same way');
  assert.equal(ref.some(s => s < 0), false, 'and never wrapped either');
  player!.close();
});

test('claim 17: a voice frame that would start more than 200 ms late is dropped; its speaker\'s earlier frames still play', async () => {
  let t = 0;
  const { player, out, flush } = rig({ now: () => t });
  // Frames 30 ms apart on the wall clock too, so GRIM-294's trim has nothing to skip.
  const frame = () => ((t += 30), player!.pump(30));
  frame(); // the output is open
  for (let i = 0; i < 8; i++) player!.voice(1, voice(700)); // 240 ms arrive at once
  for (let i = 0; i < 12; i++) frame();
  await flush();
  assert.equal(count(out, 700), (210 * OUT_RATE) / 1000, 'seven frames play, from 0 to 180 ms late; the eighth, 210 ms late, does not');
  player!.voice(2, voice(900));
  frame();
  await flush();
  assert.ok(count(out, 900) >= 700, 'another speaker\'s lateness is its own');
  player!.close();
});

test('GRIM-294: a voice never holds the stream back; its samples in a span the late-burst trim skips are dropped with it', async () => {
  let t = 0;
  const { player, out, flush } = rig({ leadMs: 300, now: () => t });
  // The mic hands over frames in a burst: the clock stands still, so the waiting audio reaches the lead and the slack.
  for (let i = 0; i < 5; i++) player!.pump(30);
  await flush();
  const before = out.length;
  player!.voice(1, voice(800, 60));
  player!.pump(30); // the trim passes these 30 ms as stream time not written
  await flush();
  assert.equal(out.length, before, 'nothing is written for the skipped span, voice or not');
  t += 1000; // the output has played what it was given
  player!.pump(30);
  player!.pump(30);
  await flush();
  assert.equal(count(out, 800), (30 * OUT_RATE) / 1000, 'the voice\'s first 30 ms went with the skipped span; only its last 30 ms play');
  player!.close();
});
