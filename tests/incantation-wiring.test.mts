// The echo stack as the listener wires it (docs/spec/incantation/03-modules.md; claim 9), with a
// fake recorder, engine, player, canceller and turn judge. Each layer is used
// when present and passed through when it fails; the text guard drops a heard
// echo and keeps a stop word; the turn hold joins and never loses a turn.

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { Socket } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { stampOf } from '../skills/incantation/scripts/capture/ffmpeg.mjs';
import { ask, readChannel, say, startListener } from '../skills/incantation/scripts/listen.mjs';
import { ensureState, settingsPath, writeWhole } from '../skills/incantation/scripts/lib.mjs';
import { HANG_MS, asked, until, written } from './incantation-listen-fixture.mts';

const RECORDER = process.platform === 'win32' ? 'C:\\fake\\bin\\ffmpeg.exe' : '/fake/bin/ffmpeg';
const LISTINGS = {
  win32: '[in#0 @ 0000] "Desk Mic One" (audio)\n[in#0 @ 0000]   Alternative name "@device_cm_{MADEUP}\\wave_{0001}"\n',
  darwin: '[AVFoundation indev @ 0x1] AVFoundation audio devices:\n[AVFoundation indev @ 0x1] [0] Desk Mic One\n',
  linux: 'Auto-detected sources for pulse:\n* made_up_source.analog [Desk Mic One]\n',
};
const PARSED = { win32: [{ name: 'Desk Mic One', id: '@device_cm_{MADEUP}\\wave_{0001}' }], darwin: [{ name: 'Desk Mic One', id: ':0' }], linux: [{ name: 'Desk Mic One', id: 'made_up_source.analog' }] };
const listing = (LISTINGS as Record<string, string>)[process.platform] ?? LISTINGS.linux;
const STAMP = stampOf((PARSED as Record<string, typeof PARSED.linux>)[process.platform] ?? PARSED.linux);

const frame = (amp: number) => {
  const b = Buffer.alloc(960);
  for (let i = 0; i < 480; i++) b.writeInt16LE(i % 2 ? amp : -amp, i * 2);
  return b;
};
/** Whether the listener still holds the one wait it was asked, once it has acted on every frame pushed so far. */
const isHeld = async (home: string, ear: Socket) => {
  assert.equal(await ask(readChannel(home), 'ping', HANG_MS), 'alive\n');
  return !ear.writableEnded;
};
const wait = (home: string) => ask(readChannel(home), 'wait', HANG_MS);

async function rig(t: TestContext, { text = 'hello there', ...layers }: { text?: string | ((n: number) => string); aec?: object; turnJudge?: unknown } = {}): Promise<any> {
  const home = mkdtempSync(join(tmpdir(), 'incantation-wiring-'));
  ensureState(home);
  writeWhole(settingsPath(home), JSON.stringify({ engine: 'sherpa', profile: 'everly', device: { index: 0, stamp: STAMP }, recorder: RECORDER, endOfSpeechMs: 300 }));
  const engine = {
    calls: 0,
    answered: 0,
    tailMs: 300,
    health: async () => true,
    warm: async () => 42,
    synthesize: async () => Buffer.from('RIFF-made-up-audio'),
    transcribe: async () => {
      engine.calls++;
      try {
        return await (typeof text === 'function' ? text(engine.calls) : text);
      } finally {
        engine.answered++;
      }
    },
  };
  const child = new EventEmitter() as EventEmitter & { stdout: PassThrough; kill: () => unknown };
  child.stdout = new PassThrough();
  child.kill = () => setImmediate(() => child.emit('exit', 0));
  const recorder = { path: RECORDER, list: async () => listing, spawn: () => child };
  const plays: any[] = [];
  const player = {
    available: true,
    play: (wav: Buffer) => {
      let end!: (how: string) => void;
      const done = new Promise(r => (end = r));
      const h = { done, end: (o: any) => end(o ?? 'ended'), stop: () => end('killed') };
      if (!String(wav).startsWith('RIFF-spin-')) plays.push(h);
      return h;
    },
  };
  const r: any = { home, engine, plays, t: 0 };
  r.push = (amp: number, n = 1) => {
    for (let i = 0; i < n; i++) {
      child.stdout.write(frame(amp));
      r.t += 30;
    }
  };
  const l = await startListener({ home, engine, recorder, player, clock: () => r.t, parentPid: 1234, ppid: () => 1234, parentAlive: () => true, knobs: { parentPollMs: 20, handshakeMs: HANG_MS, joinMs: 0 }, ...layers });
  t.after(async () => {
    await l.stop();
    rmSync(home, { recursive: true, force: true });
  });
  assert.match(await wait(home), /^ready /m);
  return r;
};

// Holds incantation C14.
test('claim 9: a turn that starts over a line just spoken and repeats its words is dropped; a stop word over it is kept', async t => {
  const r = await rig(t, { text: (n: number) => (n === 1 ? 'I will run the tests now and tell you what they say' : 'stop') });
  r.push(1000, 34);
  assert.equal(await say(readChannel(r.home), 'I will run the tests now and tell you what they say.', HANG_MS), 'speaking\n');
  r.push(3163, 15); // voice over the line: its echo
  r.push(1000, 15);
  const pending = wait(r.home);
  await written(r, 1);
  const [{ socket }] = await asked(r.home);
  assert.ok(await isHeld(r.home, socket), 'the echo is not a turn');
  assert.equal(r.engine.calls, 1);
  r.push(3163, 15);
  r.push(1000, 15);
  assert.match(await pending, /Heard.*"stop"/, 'a stop word is never dropped as an echo');
});

test('claim 9: a canceller that is active cleans the frames the gate hears; one that fails passes them through', async t => {
  let calls = 0;
  const silent = { active: true, close() {}, process: async (frame: Buffer) => (calls++, Buffer.alloc(frame.length)) };
  const a = await rig(t, { aec: silent });
  a.push(1000, 34);
  a.push(3163, 15);
  a.push(1000, 15);
  wait(a.home);
  const [{ socket }] = await asked(a.home);
  await until(() => calls >= 64, 'every frame went through the canceller');
  assert.ok(await isHeld(a.home, socket), 'loud mic, cleaned to silence: no turn');
  assert.equal(a.engine.calls, 0);

  const broken = { active: true, close() {}, process: async () => Promise.reject(new Error('worker')) };
  const b = await rig(t, { aec: broken });
  b.push(1000, 34);
  b.push(3163, 15);
  b.push(1000, 15);
  assert.match(await wait(b.home), /Heard.*"hello there"/, 'a failed canceller leaves the frame as the mic gave it');
});

test('claim 9: a turn that sounds unfinished is held and joined with what follows, and heard again as one; and it is never held forever', async t => {
  const chances = [0.1, 0.9];
  const judge = { active: true, close() {}, done: async () => chances.shift() ?? null };
  const r = await rig(t, { turnJudge: judge });
  r.push(1000, 34);
  r.push(3163, 15);
  r.push(1000, 15);
  const held = wait(r.home);
  let [{ socket }] = await asked(r.home);
  assert.ok(await isHeld(r.home, socket), 'held, not delivered');
  assert.equal(r.engine.calls, 1, 'its text is made meanwhile');
  r.push(1000, 30); // 0.9 s of quiet: still under the hold
  r.push(3163, 15);
  r.push(1000, 15);
  assert.match(await held, /Heard.*"hello there"/);
  assert.equal(r.engine.calls, 3, 'the short second part alone, which could be a command, then the two parts as one');

  const never = { active: true, close() {}, done: async () => 0.1 };
  const s = await rig(t, { turnJudge: never });
  s.push(1000, 34);
  s.push(3163, 15);
  s.push(1000, 15);
  const lone = wait(s.home);
  [{ socket }] = await asked(s.home);
  assert.ok(await isHeld(s.home, socket));
  s.push(1000, 100); // 3 s of quiet: past the hold
  assert.match(await lone, /Heard.*"hello there"/, 'the hold lets the turn go when nothing follows');
});
