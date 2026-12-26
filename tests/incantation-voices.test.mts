// Tests of the listener's voices (docs/spec/incantation/03-modules.md; claims 17 and 20, the
// listener's half): each device's voice goes down the pipe as `y` while its speech detector hears speech and
// 300 ms after, after its echo canceller; no voice 0 without one; every phone's voice is mixed into the PC's
// steady output, never voice 0; and run/voices says `heard`, `no-echo` and `unmixed`. The test is the Brigade
// service on the pipe, speaking pipe version 2. Tones and silence only.

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ask, readChannel } from '../skills/incantation/scripts/listen.mjs';
import { messageOf, numberOf, openPhonePipe, phonePath, readMessages, voicesPath } from '../skills/incantation/scripts/phone.mjs';
import { HANG_MS, joinPipe, rig, until, wait } from './incantation-listen-fixture.mts';
import type { Rig, RigOptions } from './incantation-listen-fixture.mts';

const TAG = '[voice from Ana on "Kitchen"]';
const ROOM = 1000;
const SPEECH = 3163;

const frame = (amp: number) => {
  const b = Buffer.alloc(960);
  for (let i = 0; i < 480; i++) b.writeInt16LE(i % 2 ? amp : -amp, i * 2);
  return b;
};
const ampOf = (f: any) => Math.abs(f.readInt16LE(2));
// A speech detector that hears speech in a frame louder than the room's level, before or after the halving canceller.
const detector = () => (f: any) => ampOf(f) > 1200;

type Voice = { n: number; frame: Buffer };
type Phones = { voices: Voice[]; send: (type: string, body?: Buffer) => void; of: (n: number) => Voice[] };

/** The test as the service: it joins the pipe and keeps every voice sent down, as { n, frame }. */
async function service(home: string) {
  const given = JSON.parse(readFileSync(phonePath(home), 'utf8'));
  const pipeEnds = await joinPipe(home, given.pipe);
  const { socket } = pipeEnds;
  const s = { ...pipeEnds, voices: [] } as unknown as typeof pipeEnds & Phones;
  readMessages(socket, (type: string, body: any) => {
    if (type === 'y') s.voices.push({ n: body.readUInt32BE(0), frame: Buffer.from(body.subarray(4)) });
  }, { max: 1 << 24 });
  socket.write(messageOf('k', Buffer.from(given.token, 'hex')));
  socket.write(messageOf('v', Buffer.from([2])));
  s.send = (type: string, body: any = Buffer.alloc(0)) => socket.write(messageOf(type, body));
  s.of = (n: number) => s.voices.filter(v => v.n === n);
  return s;
}

/** The PC's steady output, faked: it keeps every voice it is given. */
const fakeOutput = () => {
  const stream = {
    voices: [] as Voice[],
    pump() {},
    play: () => ({ done: Promise.resolve('ended'), stop() {} }),
    voice(n: number, f: any) {
      stream.voices.push({ n, frame: Buffer.from(f) });
    },
  };
  return { stream, loopback: { active: false, close() {} }, close() {} };
};
// An echo canceller that halves what it is given, so a frame it worked on can be told apart.
const halving = () => ({
  active: true,
  close() {},
  process: async (f: any) => {
    const out = Buffer.alloc(f.length);
    for (let i = 0; i < f.length; i += 2) out.writeInt16LE(Math.trunc(f.readInt16LE(i) / 2), i);
    return out;
  },
});

/** A rig with a phone: `phone` sends frames of its mic, `opens` lets the room's level in, and `words` reads what the band shows. */
type VoicesRig = Rig & { phone: (amp: number, count?: number, n?: number) => void; opens: (n?: number) => Promise<void>; words: () => string[] };

async function voicesRig(t: TestContext, options: RigOptions = {}) {
  const r = rig({ source: openPhonePipe, speech: detector(), phoneSpeech: detector, settings: { nameGatedCues: false }, ...options }) as VoicesRig;
  t.after(r.cleanup);
  const l = await r.start();
  t.after(() => l.stop());
  assert.match(await wait(r.home), /^ready /m);
  r.push(ROOM, 34);
  const s = await service(r.home);
  t.after(() => s.socket.destroy());
  r.phone = (amp: number, count = 1, n = 1) => {
    for (let i = 0; i < count; i++) {
      s.send('s', Buffer.concat([numberOf(n), frame(amp)]));
      r.t += 30;
    }
  };
  r.opens = async (n = 1) => {
    s.send('o', Buffer.concat([numberOf(n), Buffer.from(TAG, 'utf8')]));
    r.phone(ROOM, 34, n);
    await s.settled();
  };
  r.words = () => (existsSync(voicesPath(r.home)) ? readFileSync(voicesPath(r.home), 'utf8').split('\n').filter(Boolean).sort() : []);
  return { r, l, s };
}

// Holds incantation C38.
test('claim 17: a phone\'s voice goes down as `y` under its number only while its detector hears speech, and 300 ms after; it is mixed into the PC\'s output', async t => {
  const output = fakeOutput();
  const { r, s } = await voicesRig(t, { output });
  await r.opens(1);
  assert.equal(s.of(1).length, 0, 'the room\'s level alone sends nothing');
  r.phone(SPEECH, 15);
  r.phone(ROOM, 15);
  await until(() => s.of(1).length >= 25, 'the voice goes down');
  await s.settled();
  assert.equal(s.of(1).length, 25, '15 frames of speech and 300 ms after them, and not the rest of the room');
  assert.equal(ampOf(s.of(1)[0].frame), SPEECH, 'the phone\'s own frame, which its browser already cleaned');
  assert.equal(s.of(1)[0].frame.length, 960);
  assert.equal(output.stream.voices.filter(v => v.n === 1).length, 25, 'the PC plays the same voice');
  assert.equal(r.words().includes('unmixed'), false, 'with a steady output nothing says the voices are not played');
});

// Holds incantation C38.
test('claim 20: with no echo canceller on the PC\'s mic no voice 0 goes down, and run/voices says no-echo and unmixed; it is gone when the listener ends', async t => {
  const { r, l, s } = await voicesRig(t);
  await r.opens(1);
  r.push(SPEECH, 15);
  r.push(ROOM, 15);
  r.phone(SPEECH, 15);
  r.phone(ROOM, 15);
  await until(() => s.of(1).length >= 25, 'the phone\'s voice still goes down');
  await s.settled();
  assert.equal(s.of(0).length, 0, 'the PC\'s mic hears the phones\' voices the PC plays, so it sends none');
  assert.deepEqual(r.words(), ['no-echo', 'unmixed'], 'and the band says both');
  await l.stop();
  assert.equal(existsSync(voicesPath(r.home)), false, 'run/voices goes with the listener');
});

// Holds incantation C38.
test('claim 17: with an echo canceller, the PC\'s voice goes down as voice 0 after it, never into the PC\'s own output; a mute at the PC stops it', async t => {
  const output = fakeOutput();
  const { r, s } = await voicesRig(t, { output, aec: halving() });
  await r.opens(1);
  r.push(SPEECH, 15);
  r.push(ROOM, 15);
  await until(() => s.of(0).length >= 25, 'voice 0 goes down');
  await s.settled();
  assert.equal(s.of(0).length, 25);
  assert.equal(ampOf(s.of(0)[0].frame), Math.trunc(SPEECH / 2), 'what the canceller left, not the raw frame');
  assert.equal(output.stream.voices.some(v => v.n === 0), false, 'voice 0 never plays on the PC');
  assert.deepEqual(r.words(), ['heard'], 'the band says joined phones hear this mic');
  assert.equal(await ask(readChannel(r.home), 'mute', HANG_MS), 'mic-muted\n');
  const before = s.of(0).length;
  r.push(SPEECH, 15);
  r.push(ROOM, 15);
  await s.settled();
  assert.equal(s.of(0).length, before, 'a muted device sends none');
  assert.deepEqual(r.words(), [], 'and the band no longer says this mic is heard');
  // Muted mid-speech: the 300 ms after it do not carry over the unmute.
  assert.equal(await ask(readChannel(r.home), 'unmute', HANG_MS), 'mic-unmuted\n');
  r.push(ROOM, 4); // captureMs
  r.push(SPEECH, 5);
  await until(() => s.of(0).length === before + 5, 'speech goes down again');
  assert.equal(await ask(readChannel(r.home), 'mute', HANG_MS), 'mic-muted\n');
  r.push(ROOM, 3); // the mic stays open while muted
  await s.settled();
  assert.equal(await ask(readChannel(r.home), 'unmute', HANG_MS), 'mic-unmuted\n');
  r.push(ROOM, 15);
  await s.settled();
  assert.equal(s.of(0).length, before + 5, 'an unmuted device sends nothing until it hears speech');
});

test('claim 17: sound the canceller still holds when the PC is unmuted does not go down as voice 0', async t => {
  let held: Promise<unknown>|null = null; // the frames wait while this is set
  const aec = halving();
  const { r, s } = await voicesRig(t, { aec: { ...aec, process: async (f: any) => (await held, aec.process(f)) } });
  await r.opens(1);
  assert.equal(await ask(readChannel(r.home), 'mute', HANG_MS), 'mic-muted\n');
  let release!: (value?: any) => void;
  held = new Promise(done => (release = done));
  r.push(SPEECH, 15); // said while muted
  assert.equal(await ask(readChannel(r.home), 'unmute', HANG_MS), 'mic-unmuted\n');
  held = null;
  release();
  r.push(ROOM, 4);
  await s.settled();
  assert.equal(s.of(0).length, 0);
});

test('claim 17: with no speech detector, a device\'s voice goes down while its gate hears it, and not the room', async t => {
  const { r, s } = await voicesRig(t, { speech: null, phoneSpeech: () => null });
  await r.opens(1);
  const room = s.of(1).length;
  r.phone(ROOM, 15);
  await s.settled();
  assert.equal(s.of(1).length, room, 'the room\'s level alone sends nothing more');
  r.phone(SPEECH, 15);
  await until(() => s.of(1).some((v: any) => ampOf(v.frame) === SPEECH), 'speech the gate hears goes down');
  r.phone(ROOM, 40);
  await s.settled();
  const after = s.of(1).length;
  r.phone(ROOM, 15);
  await s.settled();
  assert.equal(s.of(1).length, after, 'once the gate has stopped hearing and the 300 ms are past, nothing goes down');
});

// Holds incantation C39.
test('claim 17: no voice frame is written to a file', async t => {
  const output = fakeOutput();
  const { r, l, s } = await voicesRig(t, { output, aec: halving() });
  await r.opens(1);
  r.push(SPEECH, 15);
  r.phone(SPEECH, 15);
  r.push(ROOM, 15);
  r.phone(ROOM, 15);
  await until(() => s.of(0).length >= 25 && s.of(1).length >= 25, 'both voices go down');
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) files.push(p);
    }
  };
  const check = () => {
    files.length = 0;
    walk(r.home);
    for (const p of files) {
      const body = readFileSync(p);
      assert.equal(body.includes(s.of(1)[0].frame), false, `a phone's voice is in ${p}`);
      assert.equal(body.includes(s.of(0)[0].frame), false, `the PC's voice is in ${p}`);
    }
  };
  check();
  await l.stop();
  check();
});

// Holds incantation C38.
test('claim 17: while the PC\'s page is its mic and its output, its voice goes down as voice 0 and the listener mixes no phone\'s voice: the page plays them', async t => {
  const output = fakeOutput();
  const { r, s } = await voicesRig(t, { output });
  await r.opens(1);
  s.send('g');
  await s.settled();
  const page = (amp: number, count: number) => {
    for (let i = 0; i < count; i++) {
      s.send('s', Buffer.concat([numberOf(0), frame(amp)]));
      r.t += 30;
    }
  };
  page(ROOM, 34);
  page(SPEECH, 15);
  page(ROOM, 15);
  await until(() => s.of(0).length >= 25, 'the page\'s voice goes down');
  assert.equal(ampOf(s.of(0)[0].frame), SPEECH, 'its browser cleaned it already');
  assert.deepEqual(r.words(), ['heard'], 'the page\'s browser is the canceller, so no no-echo');
  r.phone(SPEECH, 15);
  r.phone(ROOM, 15);
  await until(() => s.of(1).length >= 25, 'the phone\'s voice goes down');
  assert.equal(output.stream.voices.length, 0, 'the listener plays no voice while the page is the PC\'s output');
});
