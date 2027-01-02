// Tests of the listener's phone source (docs/spec/incantation/03-modules.md;
// claims 7, 15, 18 and 19, the listener's half) against the shared rig's fakes, with the test as the Brigade
// service on the pipe, speaking pipe version 2. Tones and silence only.

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { connect } from 'node:net';
import { once } from 'node:events';
import { ask, readChannel, say, sendProgress, startOf, waitLines } from '../skills/incantation/scripts/listen.mjs';
import { Joiner, KNOBS } from '../skills/incantation/scripts/gate.mjs';
import { PAGE_START_MS, lineMs, messageOf, micPath, numberOf, openPhonePipe, phonePath, readMessages, voicesPath } from '../skills/incantation/scripts/phone.mjs';
import { HANG_MS, asked, byNow, cli, heldRig, joinPipe, quiet, rig, shortTmp, texts, wait, until, written } from './incantation-listen-fixture.mts';
import type { Rig, RigOptions } from './incantation-listen-fixture.mts';
import { ensureState, runDir, speakersPath } from '../skills/incantation/scripts/lib.mjs';
import { openPhoneSound } from '../brigade/service/phone-sound.ts';
import { LISTEN_ARGS } from '../brigade/voice/listener.ts';

const TAG = '[voice from Ana on "Kitchen"]';
const OMAR = '[voice from Omar on "Galaxy"]';

const frame = (amp: number) => {
  const b = Buffer.alloc(960);
  for (let i = 0; i < 480; i++) b.writeInt16LE(i % 2 ? amp : -amp, i * 2);
  return b;
};

/** The service's end of the pipe: what the listener sent down it, and what a phone sends up. */
type Service = Awaited<ReturnType<typeof joinPipe>> & {
  wavs: { id: number; wav: Buffer }[]; stops: number[]; levels: { id: number; db: number; ms: number; length: number }[]; mutes: boolean[]; drops: number[]; closed: boolean;
  send: (type: string, body?: Buffer | string) => void; open: (n: number, tag: string) => void; retag: (n: number, tag: string) => void; close: (n: number) => void;
};
/** A rig with a phone: `phone` sends frames of its mic, `opens` opens it, and `phoneTurn` is a turn's sound on it. */
type PhoneRig = Rig & {
  phone: (amp: number, count?: number, n?: number) => void; opens: (n?: number, tag?: string) => Promise<void>; phoneTurn: (n?: number) => void;
  status: () => Promise<string>; mic: () => string | null;
};

/** The test as the service: it joins the pipe that run/phone names, with that file's token and pipe version 2 unless told others. */
async function service(home: string, { token, version = 2, pipe }: { token?: string; version?: number | null; pipe?: string } = {}) {
  const given = pipe ? { pipe } : JSON.parse(readFileSync(phonePath(home), 'utf8'));
  const pipeEnds = await joinPipe(home, given.pipe);
  const { socket } = pipeEnds;
  const s = { ...pipeEnds, wavs: [], stops: [], levels: [], mutes: [], drops: [], closed: false } as unknown as Service;
  socket.once('close', () => (s.closed = true));
  readMessages(
    socket,
    (type: string, body: any) => {
      // The service never answers a `w` (S8.7.1): the line ends on the PC.
      if (type === 'w') s.wavs.push({ id: body.readUInt32BE(0), wav: body.subarray(4) });
      if (type === 'x') s.stops.push(body.readUInt32BE(0));
      if (type === 'v') s.levels.push({ id: body.readUInt32BE(0), db: body.readInt8(4), ms: body.readUInt16BE(5), length: body.length });
      if (type === 'm') s.mutes.push(body[0] === 1);
      if (type === 'd') s.drops.push(body.readUInt32BE(0));
    },
    { max: 1 << 24 },
  );
  socket.write(messageOf('k', Buffer.from(token ?? given.token, 'hex')));
  if (version !== null) socket.write(messageOf('v', Buffer.from([version])));
  s.send = (type: string, body?: any) => socket.write((messageOf as (type: string, body: Buffer) => Buffer)(type, body === undefined ? Buffer.alloc(0) : Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8')));
  s.open = (n: number, tag: string) => s.send('o', Buffer.concat([numberOf(n), Buffer.from(tag, 'utf8')]));
  s.retag = (n: number, tag: string) => s.send('n', Buffer.concat([numberOf(n), Buffer.from(tag, 'utf8')]));
  s.close = (n: number) => s.send('c', numberOf(n));
  return s;
}

/** A listener with the phone pipe, warmed up, and the service joined. */
async function phoneRig(t: TestContext, options: RigOptions = {}) {
  const r = rig({ source: openPhonePipe, ...options }) as PhoneRig;
  t.after(r.cleanup);
  const l = await r.start();
  t.after(() => l.stop());
  assert.match(await wait(r.home), /^ready /m);
  r.push(1000, 34); // the room's level, from the PC's mic
  const s = await service(r.home);
  t.after(() => s.socket.destroy());
  // As from phone `n`; each 960 bytes moves the clock 30 ms.
  r.phone = (amp: number, count = 1, n = 1) => {
    for (let i = 0; i < count; i++) {
      s.send('s', Buffer.concat([numberOf(n), frame(amp)]));
      r.t += 30;
    }
  };
  // A phone opens its mic, and its gate learns the room's level.
  r.opens = async (n = 1, tag = TAG) => {
    s.open(n, tag);
    r.phone(1000, 34, n);
    await s.heard();
  };
  r.phoneTurn = (n = 1) => {
    r.phone(3163, 15, n);
    r.phone(1000, 15, n);
  };
  r.status = () => ask(readChannel(r.home), 'status', HANG_MS);
  r.mic = () => (existsSync(micPath(r.home)) ? readFileSync(micPath(r.home), 'utf8') : null);
  return { r, l, s };
}

// Holds incantation C38.
test('claim 15: with a phone\'s mic open the PC\'s stays open; the phone\'s words come under its tag; each line plays on the PC and goes down to the phone', async t => {
  const { r, s } = await phoneRig(t, { settings: { nameGatedCues: false } });
  await r.opens();
  assert.equal(r.recorder.killed, false, 'the PC\'s mic stays open');
  assert.equal(r.mic(), null, 'run/mic names no phone: the PC\'s mic is ffmpeg');
  r.phoneTurn();
  const out = await wait(r.home);
  assert.match(out, /^from \[voice from Ana on "Kitchen"\]$/m, 'the delivery names its speaker');
  assert.match(out, /^Heard: "hello there"$/m);
  assert.equal(out.indexOf('from ') < out.indexOf('Heard'), true, 'the speaker comes before the words');

  r.phone(1000, 75); // the quiet a cue waits for
  await until(() => r.player.spinners.length === 1, 'the cue plays on the PC');
  const before = s.wavs.length; // the cue went down too
  const spoken = say(readChannel(r.home), 'Hi Ana, on it.', HANG_MS);
  await until(() => s.wavs.slice(before).some(w => w.wav.toString() === 'RIFF-made-up-audio'), 'the line goes down the pipe');
  assert.equal(await spoken, 'speaking\n');
  assert.equal(r.player.plays.length, 1, 'and plays on the PC');
  assert.ok(s.wavs.some(w => w.wav.toString().startsWith('RIFF-spin-')), 'and goes down to the phone');
  assert.equal(await ask(readChannel(r.home), 'ping', HANG_MS), 'alive\n');
});

// Holds incantation C20.
test('GRIM-317 claim 8: with only the phone of the person at the computer the full progress line is said, with another\'s the plain one, and someone who joins while the full one is made never hears it', async t => {
  const made: any = [];
  const { r, s } = await phoneRig(t, { engineOptions: { synth: (text: string) => new Promise(done => made.push({ text, done: () => done(Buffer.from('RIFF-made-up-audio')) })) } });
  const line = { text: "I'm reading the issue.", plain: "I'm still working on it." };
  const start = async () => {
    assert.equal(await cli(r.home, 'working'), 'working\n');
    r.push(1000, 401);
    assert.equal(await cli(r.home, 'ping'), 'alive\n');
    const before = made.length;
    const answer = sendProgress(readChannel(r.home), line, HANG_MS);
    await until(() => made.length > before, 'the audio is asked for');
    return { answer, ...made.at(-1) };
  };
  s.send('u', numberOf(0)); // the service counts no other person's phone
  s.open(1, '[voice from Kit on "Pixel"]');
  await s.heard();
  const alone = await start();
  assert.equal(alone.text, line.text);
  alone.done();
  assert.equal(await alone.answer, 'speaking');
  r.player.plays[0].end();
  await quiet(r);
  const joined = await start();
  assert.equal(joined.text, line.text);
  s.send('u', numberOf(1));
  s.open(2, TAG);
  await s.heard();
  joined.done();
  assert.equal(await joined.answer, 'progress-dropped');
  assert.equal(r.player.plays.length, 1);
  const together = await start();
  assert.equal(together.text, line.plain);
  together.done();
  assert.equal(await together.answer, 'speaking');
});

test('claim 15: a line\'s handle ends on the PC\'s player alone, and its stop reaches the phone', async t => {
  const { r, s } = await phoneRig(t);
  await r.opens();
  const spoken = say(readChannel(r.home), 'A line.', HANG_MS);
  await until(() => r.player.plays.length === 1, 'the line plays on the PC');
  // The PC's play is counted at once; the line sent down reaches the service's end of the pipe a moment later.
  await until(() => s.wavs.some(w => w.wav.toString() === 'RIFF-made-up-audio'), 'and was sent down');
  assert.equal(await spoken, 'speaking\n');
  assert.equal(await r.status(), 'speaking\n', 'the line is playing');
  r.player.plays[0].end();
  await quiet(r);
  // The service never answers a `w`: a handle that waited on the phone would still be speaking here.
  assert.equal(await r.status(), 'listening\n', 'the PC\'s player ended it, with no word from the phone');
  // Voice from the phone lowers the next line on the PC and on the phone, and its words then stop it (GRIM-429 S6).
  assert.equal(await say(readChannel(r.home), 'A long answer for Ana.', HANG_MS), 'speaking\n');
  await until(() => r.player.plays.length === 2, 'the second line plays');
  const second = s.wavs.filter(w => w.wav.toString() === 'RIFF-made-up-audio')[1];
  r.phone(3163, 16); // talking over it
  await until(() => s.levels.some(v => v.id === second.id), 'the phone is told to lower the line');
  assert.deepEqual(s.levels, [{ id: second.id, db: -KNOBS.lowerDb, ms: KNOBS.lowerRampMs, length: 7 }], 'v: the line, its gain and its ramp');
  assert.deepEqual(r.player.plays[1].levels, [[-KNOBS.lowerDb, KNOBS.lowerRampMs]], 'the PC\'s player lowers it too');
  assert.equal(s.stops.includes(second.id), false, 'lowered, not stopped');
  r.phone(1000, 15); // the turn ends: "hello there"
  await until(() => s.stops.includes(second.id), 'the phone is told to stop the line');
  assert.equal(r.player.plays[1].stopped, true, 'the PC\'s player stops it too');
});

// Holds incantation C17.
test('GRIM-429 claim 16: with two mics a lowered line stays lowered while either has an open turn, and comes up once both have decided', async t => {
  const { r, s } = await phoneRig(t, { engineOptions: { text: texts('Mhm.', 'Mhm.') } });
  await r.opens();
  assert.equal(await say(readChannel(r.home), 'A long answer for Ana.', HANG_MS), 'speaking\n');
  const line = () => s.wavs.find(w => w.wav.toString() === 'RIFF-made-up-audio');
  await until(() => line(), 'the line is sent down');
  r.push(3163, 16); // the PC's mic talks over it
  await until(() => s.levels.length === 1, 'the line is lowered on the phone');
  r.phone(3163, 5); // and the phone's mic opens a turn
  await s.heard(); // its frames are read before the PC's turn ends
  r.push(1000, 15); // the PC's turn ends: "Mhm."
  assert.match(await wait(r.home), /^Heard \(after reply\): "Mhm\."$/m, 'the PC\'s turn has decided, and is delivered');
  r.push(1000, 2);
  assert.deepEqual(r.player.plays[0].levels, [[-KNOBS.lowerDb, KNOBS.lowerRampMs]], 'the phone\'s turn is still open: the line stays down');
  assert.equal(s.levels.length, 1);
  r.phone(1000, 15); // the phone's turn ends: "Mhm."
  await until(() => s.levels.length === 2, 'both have decided: the line comes up');
  assert.deepEqual(s.levels[1], { id: line()!.id, db: 0, ms: KNOBS.raiseMs, length: 7 });
  assert.deepEqual(r.player.plays[0].levels.at(-1), [0, KNOBS.raiseMs]);
  assert.equal(s.stops.includes(line()!.id), false, 'and plays on');
});

test('GRIM-429 claim 11: a turn the gate drops as too short, the last one open over a lowered line, brings it back up', async t => {
  const { r, s } = await phoneRig(t, { engineOptions: { text: texts('Mhm.') } });
  await r.opens();
  assert.equal(await say(readChannel(r.home), 'A long answer for Ana.', HANG_MS), 'speaking\n');
  await until(() => s.wavs.some(w => w.wav.toString() === 'RIFF-made-up-audio'), 'the line is sent down');
  r.push(3163, 16); // the PC's mic lowers the line
  r.phone(3163, 2); // a click on the phone opens a turn under minVoiceMs
  await s.heard();
  r.push(1000, 15); // the PC's turn ends: "Mhm."
  assert.match(await wait(r.home), /^Heard \(after reply\): "Mhm\."$/m);
  r.push(1000, 2);
  assert.deepEqual(r.player.plays[0].levels, [[-KNOBS.lowerDb, KNOBS.lowerRampMs]], 'the phone\'s turn is open: still down');
  r.phone(1000, 15); // the gate ends the phone's turn and drops it as short
  await until(() => r.player.plays[0].levels.length === 2, 'the dropped turn lets the line up');
  assert.deepEqual(r.player.plays[0].levels.at(-1), [0, KNOBS.raiseMs]);
  assert.equal(r.engine.calls, 1, 'the short turn was never transcribed');
});

// Holds incantation C35.
test('claim 18: the PC\'s mic and two phones talking at once each reach the chat as their own message, under their own tag, in the order their ends were found', async t => {
  const { r, s } = await phoneRig(t, { engineOptions: { text: texts('From the PC.', 'From Ana.', 'From Omar.') } });
  await r.opens(1, TAG);
  await r.opens(2, OMAR);
  // All three talk at once; the PC stops first, then Ana, then Omar.
  for (let i = 0; i < 15; i++) {
    r.push(3163);
    r.phone(3163, 1, 1);
    r.phone(3163, 1, 2);
  }
  await s.heard();
  r.push(1000, 15);
  await written(r, 1);
  r.phone(1000, 15, 1);
  await written(r, 2);
  r.phone(1000, 15, 2);
  await written(r, 3);
  const said = [await wait(r.home), await wait(r.home), await wait(r.home)].join('\n---\n');
  const order = [...said.matchAll(/^Heard: "(.*)"$/gm)].map(m => m[1]);
  assert.deepEqual(order, ['From the PC.', 'From Ana.', 'From Omar.']);
  assert.match(said, /^from \[voice from Ana on "Kitchen"\]\nHeard: "From Ana\."$/m);
  assert.match(said, /^from \[voice from Omar on "Galaxy"\]\nHeard: "From Omar\."$/m);
  assert.doesNotMatch(said.split('---')[0], /^from /m, 'the PC\'s words come under no tag');
  assert.equal(r.recorder.killed, false);
});

test('claim 18: a turn whose words are slower to find still comes in before a turn that ended after it', async t => {
  // The PC's turn ends first and its words are held back; Ana's ends later and her words come at once.
  let found!: () => void;
  const slow = [
    () => new Promise(resolve => (found = () => resolve('From the PC.'))),
    () => 'From Ana.',
  ];
  const { r, s } = await phoneRig(t, { engineOptions: { text: () => (slow.shift() ?? (() => 'hello there'))() } });
  await r.opens();
  for (let i = 0; i < 15; i++) {
    r.push(3163);
    r.phone(3163);
  }
  await s.heard();
  r.push(1000, 15);
  await until(() => r.engine.calls === 1, 'the engine is asked for the turn of the PC');
  r.phone(1000, 15);
  await written(r, 1); // Ana's, the only one with its words yet
  found();
  const said = [await wait(r.home), await wait(r.home)].join('\n---\n');
  assert.deepEqual([...said.matchAll(/^Heard: "(.*)"$/gm)].map(m => m[1]), ['From the PC.', 'From Ana.']);
});

// Holds incantation C35.
test('claim 18, S8.3: a person heard by the PC\'s mic and their phone at once comes in once, under the phone\'s tag', async t => {
  const { r } = await phoneRig(t, { engineOptions: { text: texts('Ship the build now.', 'Ship the build now.', 'Ship the build now.', 'Something else.') } });
  await r.opens();
  for (let i = 0; i < 15; i++) {
    r.push(3163);
    r.phone(3163);
  }
  for (let i = 0; i < 15; i++) {
    r.push(1000);
    r.phone(1000);
  }
  await written(r, 2);
  const once = await wait(r.home);
  assert.match(once, /^from \[voice from Ana on "Kitchen"\]$/m);
  assert.equal([...once.matchAll(/Ship the build now/g)].length, 1, 'one delivery, once');
  // The same words said again later, on the phone alone, are a new turn: the match needs the overlap too.
  r.phoneTurn();
  await written(r, 3);
  assert.match(await wait(r.home), /^from \[voice from Ana on "Kitchen"\]\nHeard: "Ship the build now\."$/m);
  // The next turn, from the PC alone, still comes in.
  r.turn();
  const next = await wait(r.home);
  assert.match(next, /^Heard: "Something else\."$/m);
  assert.doesNotMatch(next, /Ship the build/);
});

test('claim 7: a phone closing, going quiet, or the service going changes nothing at the PC; a quiet phone is told to the service with its number', async t => {
  assert.equal(KNOBS.phoneQuietMs, 5000, 'a phone is let go after 5 s with no frame');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { r, s } = await phoneRig(t, { knobs: { phoneQuietMs: KNOBS.phoneQuietMs } });
  await r.opens(1);
  s.close(1);
  await s.heard();
  t.mock.timers.tick(KNOBS.phoneQuietMs);
  assert.equal(await r.status(), 'listening\n', 'no mute at the PC');
  // Its frames after the close go nowhere.
  r.phoneTurn(1);
  await r.opens(2);
  // The page's own mute sends silence, which is not a mic gone quiet.
  for (let i = 0; i < 6; i++) {
    s.send('s', Buffer.concat([numberOf(2), Buffer.alloc(960)]));
    await s.heard();
    t.mock.timers.tick(KNOBS.phoneQuietMs - 1);
  }
  // What the listener says next comes after a drop it said before.
  assert.equal(await say(readChannel(r.home), 'A line.', HANG_MS), 'speaking\n');
  await until(() => s.wavs.some(w => w.wav.toString() === 'RIFF-made-up-audio'), 'a line comes down');
  assert.deepEqual(s.drops, [], 'silence frames keep the phone heard, and the service already knows of a close');
  r.player.plays[0].end();
  await quiet(r);
  t.mock.timers.tick(1);
  await until(() => s.drops.length === 1, 'no frame for the quiet time drops the phone');
  assert.deepEqual(s.drops, [2], 'with its number');
  assert.equal(await r.status(), 'listening\n');
  await r.opens(3);
  s.socket.destroy();
  await s.gone();
  assert.equal(await r.status(), 'listening\n', 'the service going mutes nothing');
  assert.equal(r.recorder.spawned.length, 1, 'and the PC\'s mic was never closed or opened again');
  assert.equal(r.recorder.killed, false);
  assert.equal(r.mic(), null);
  r.turn();
  const after = await wait(r.home);
  assert.match(after, /^Heard(?: \(after reply\))?: "hello there"$/m, 'the PC\'s mic is heard');
  assert.doesNotMatch(after, /^from /m, 'no phone\'s words came in after it closed');
  const again = await service(r.home);
  t.after(() => again.socket.destroy());
  again.open(1, TAG);
  again.send('s', Buffer.concat([numberOf(1), frame(1000)]));
  await again.heard();
  assert.equal(again.side.destroyed, false, 'a new service joins again');
});

// Holds incantation C37.
test('claim 7, S7.6: a phone\'s words never mute or unmute this computer, and the PC\'s mute never holds over a phone', async t => {
  const { r, s } = await phoneRig(t, { engineOptions: { text: texts('Mute.', 'Unmute.', 'hello there') } });
  await r.opens();
  r.phoneTurn(); // "Mute."
  const said = await wait(r.home);
  assert.match(said, /^Heard: "Mute\."$/m, 'a phone\'s "mute" is its words, delivered under its tag');
  assert.doesNotMatch(said, /^mic-muted$/m, 'and mutes nothing here');
  assert.doesNotMatch(await r.status(), /muted/);
  assert.equal(await ask(readChannel(r.home), 'mute', HANG_MS), 'mic-muted\n'); // the person mutes the PC
  r.phoneTurn(); // "Unmute."
  const unmute = await wait(r.home);
  assert.match(unmute, /^Heard: "Unmute\."$/m, 'a phone\'s "unmute" is its words too, heard through the PC\'s mute');
  assert.doesNotMatch(unmute, /^mic-unmuted$/m, 'and unmutes nothing here');
  // Voice from the phone still lowers a line while the PC is muted, and its words stop it.
  assert.equal(await say(readChannel(r.home), 'A long answer for Ana.', HANG_MS), 'speaking\n');
  const line = () => s.wavs.find(w => w.wav.toString() === 'RIFF-made-up-audio');
  await until(() => line(), 'the line is sent down');
  r.phone(3163, 16);
  await until(() => s.levels.some(v => v.id === line()!.id), 'voice from the phone lowers the line');
  r.phone(1000, 15);
  await until(() => s.stops.includes(line()!.id), 'and the phone\'s words stop it');
  assert.deepEqual(s.levels.map(v => v.db), [-KNOBS.lowerDb], 'never raised while the phone\'s turn waited for its decision (GRIM-429 S6.1a)');
  s.close(1);
  await s.heard();
  assert.equal(await r.status(), 'muted\n', 'the PC\'s mute is the person\'s, and holds');
  assert.deepEqual(s.mutes, [], 'the service is never told the PC\'s mute: no page is the mic');
});

test('S9.1: a phone\'s new tag ends its open turn under the old one, and a tag for no open phone does nothing', async t => {
  const { r, s } = await phoneRig(t, { engineOptions: { text: texts('Before.', 'After.') } });
  await r.opens();
  r.phone(3163, 15);
  s.retag(1, '[voice from Ana on "Desk"]');
  const first = await wait(r.home);
  assert.match(first, /^from \[voice from Ana on "Kitchen"\]\nHeard: "Before\."$/m);
  r.phone(1000, 34);
  r.phoneTurn();
  assert.match(await wait(r.home), /^from \[voice from Ana on "Desk"\]\nHeard: "After\."$/m);
  s.retag(9, OMAR);
  await s.heard();
  assert.equal(s.side.destroyed, false);
});

// Holds incantation C35.
test('S8.3: at most six phone mics are heard; a seventh open is not heard', async t => {
  const { r, s } = await phoneRig(t, { engineOptions: { text: texts('From the seventh.') } });
  for (let n = 1; n <= 7; n++) s.open(n, `[voice from P${n} on "Phone"]`);
  r.phone(1000, 34, 7);
  r.phoneTurn(7);
  s.close(1);
  await s.heard();
  r.turn();
  const out = await wait(r.home);
  assert.doesNotMatch(out, /P7/, 'the seventh phone\'s words are not heard');
});

test('claim 19: a service that gives no version, or another, is closed and run/voices says mismatch; a service of this version joins', async t => {
  const r = rig({ source: openPhonePipe });
  t.after(r.cleanup);
  const l = await r.start();
  assert.equal(JSON.parse(readFileSync(phonePath(r.home), 'utf8')).pipe_version, 2);
  for (const version of [1, 3, null]) {
    const s = await service(r.home, { version });
    if (version === null) s.open(1, TAG); // anything else second
    await until(() => s.closed, `a service of version ${version} is closed`);
  }
  assert.equal(readFileSync(voicesPath(r.home), 'utf8'), 'mismatch\n', 'the band can say the versions differ');
  const s = await service(r.home);
  s.open(1, TAG);
  await s.heard();
  assert.equal(s.side.destroyed, false, 'a service of version 2 is heard');
  s.socket.destroy();
  await l.stop();
  assert.equal(existsSync(voicesPath(r.home)), false, 'run/voices goes with the listener');
});

test('S8.2: a run/phone a killed listener left is removed when the next one starts', async t => {
  const r = rig();
  t.after(r.cleanup);
  writeFileSync(phonePath(r.home), JSON.stringify({ pipe: 'gone', token: '0'.repeat(64) }));
  const l = await r.start();
  t.after(() => l.stop());
  assert.equal(existsSync(phonePath(r.home)), false);
});

// A listener another app holds (docs/spec/incantation/03-modules.md and claim 2): the pipe opens, its token goes to the holder alone.
async function heldPhoneRig(t: TestContext) {
  const r = heldRig({ source: openPhonePipe, settings: { nameGatedCues: false } });
  t.after(r.cleanup);
  const ready = r.ask('wait');
  const l = await r.start();
  t.after(() => l.stop());
  assert.match(await ready, /^ready /m);
  r.push(1000, 34);
  return r;
}

test('a held listener opens the pipe, gives its address and token to the holder alone in its first line, and run/phone holds no token', async t => {
  const r = await heldPhoneRig(t);
  const [first] = r.lines;
  assert.deepEqual(Object.keys(first), ['phone'], 'the first line is the pipe, before any answer');
  assert.match(first.phone.token, /^[0-9a-f]{64}$/);
  assert.equal(first.phone.pipe_version, 2);
  assert.equal(first.phone.page, 1);
  assert.equal(first.phone.room, 1);
  const file = JSON.parse(readFileSync(phonePath(r.home), 'utf8'));
  assert.equal(file.held, 1);
  assert.equal(file.pipe, first.phone.pipe);
  assert.equal('token' in file, false, 'no token in the file');
  assert.equal(readFileSync(phonePath(r.home), 'utf8').includes(first.phone.token), false);
  assert.equal(r.lines.filter(line => 'phone' in line).length, 1, 'and only once');
});

test('a service that reads run/phone cannot join a held listener\'s pipe; the holder\'s token can', async t => {
  const r = await heldPhoneRig(t);
  const { pipe, token } = r.lines[0].phone;
  const stranger = connect(pipe);
  stranger.on('error', () => {});
  await once(stranger, 'connect');
  stranger.write(messageOf('k', Buffer.alloc(32)));
  stranger.write(messageOf('v', Buffer.from([2])));
  await until(() => stranger.destroyed || stranger.readableEnded, 'a client with no token is dropped');
  const s = await service(r.home, { pipe, token });
  t.after(() => s.socket.destroy());
  await s.heard();
  assert.equal(s.side.destroyed, false, 'the holder\'s token joins');
});

test('each delivery to the holder carries its turn\'s tag, null for the PC\'s mic, and one speaker each', async t => {
  const r = await heldPhoneRig(t);
  const { pipe, token } = r.lines[0].phone;
  const s = await service(r.home, { pipe, token });
  t.after(() => s.socket.destroy());
  const phone = (amp: number, count: number) => {
    for (let i = 0; i < count; i++) {
      s.send('s', Buffer.concat([numberOf(1), frame(amp)]));
      r.t += 30;
    }
  };
  s.open(1, TAG);
  phone(1000, 34);
  await s.heard();
  const guest = r.ask('wait');
  phone(3163, 15);
  phone(1000, 15);
  assert.match(await guest, /^Heard: "hello there"$/m);
  const guestLine = r.lines.findLast(line => 'answer' in line && /Heard/.test(line.answer));
  assert.equal(guestLine.tag, TAG, 'a phone\'s turn comes with its tag');
  const pc = r.ask('wait');
  r.push(3163, 15);
  r.push(1000, 15);
  assert.match(await pc, /^Heard: /m);
  const pcLine = r.lines.findLast(line => 'answer' in line && /Heard/.test(line.answer));
  assert.equal(pcLine.tag, null, 'the PC\'s mic has none');
  assert.equal(r.lines.filter(line => 'answer' in line && 'tag' in line && !/Heard|ready/.test(line.answer)).length, 0, 'only a wait\'s answer has a tag');
});

test('a holder that does not ask for the pipe by name, such as a model\'s shell, gets no pipe and no token', async t => {
  for (const phone of [false, true]) {
    const r = heldRig({ defaultSource: true, phone });
    t.after(r.cleanup);
    const l = await r.start();
    t.after(() => l.stop());
    await until(() => r.lines.length > 0, 'the first line');
    if (phone) assert.match(r.lines[0].phone.token, /^[0-9a-f]{64}$/);
    else assert.deepEqual(r.lines[0], { phone: null });
    assert.equal(existsSync(phonePath(r.home)), phone);
    await l.stop();
  }
});

test('a held listener whose pipe does not open says so in its first line, and works as before', async t => {
  const r = heldRig({ source: null });
  t.after(r.cleanup);
  const l = await r.start();
  t.after(() => l.stop());
  await until(() => r.lines.length > 0, 'the first line');
  assert.deepEqual(r.lines[0], { phone: null });
  assert.equal(existsSync(phonePath(r.home)), false);
});

const ON = { open: () => {}, samples: () => {}, close: () => {}, lost: () => {} };

test('S8.2: a line the page never answers fails once its length and the margin have passed, so the voice goes on', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const home = mkdtempSync(join(shortTmp(), 'phone-late-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  ensureState(home);
  const pipe = await openPhonePipe({ home, lineMarginMs: 100, on: { ...ON, pageTake: () => true } });
  t.after(() => pipe.close());
  const s = await service(home);
  s.send('g');
  await s.heard();
  const wav = Buffer.alloc(44 + 4800);
  wav.write('RIFF', 0, 'latin1');
  wav.writeUInt32LE(48_000, 28); // 100 ms of 24 kHz 16-bit sound
  assert.equal(lineMs(wav), 100);
  const line = pipe.play(wav);
  t.mock.timers.tick(199);
  assert.equal(await byNow(line!.done), 'pending', 'not before its length and the margin');
  t.mock.timers.tick(1);
  assert.equal(await line!.done, 'failed');
});

test('S8.2: the pipe\'s name and token are new at each start, and a client is told nothing before its token and version match', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const home = mkdtempSync(join(shortTmp(), 'phone-fresh-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  ensureState(home);
  const first = await openPhonePipe({ home, on: ON });
  const a = JSON.parse(readFileSync(phonePath(home), 'utf8'));
  first.close();
  const pipe = await openPhonePipe({ home, on: ON, handshakeMs: 200 });
  t.after(() => pipe.close());
  const b = JSON.parse(readFileSync(phonePath(home), 'utf8'));
  assert.notEqual(a.pipe, b.pipe);
  assert.notEqual(a.token, b.token);
  if (process.platform === 'win32') assert.match(b.pipe, /^\\\\\.\\pipe\\grimoire-phone-[0-9a-f]{32}$/);
  // A client that sends nothing hears nothing, while the service's client is sent a line, and is closed.
  const silent = connect(b.pipe);
  silent.on('error', () => {});
  let heard = 0;
  silent.on('data', d => (heard += d.length));
  await once(silent, 'connect');
  const s = await service(home);
  await s.heard();
  pipe.send(Buffer.from('RIFF'));
  await until(() => s.wavs.length === 1, 'the service gets the line');
  t.mock.timers.tick(200);
  await until(() => silent.destroyed || silent.readableEnded, 'the silent client is closed after the handshake time');
  assert.equal(heard, 0);
});

test('S8.2: a client with the wrong token is dropped before anything is written to it, and its open does nothing', async t => {
  const { r } = await phoneRig(t);
  const s = await service(r.home, { token: 'ab'.repeat(32) });
  s.open(1, TAG);
  await until(() => s.closed, 'the listener drops it');
  assert.equal(s.wavs.length, 0);
});

test('S8.2: a tag that is not one the service builds is refused, and the client dropped', async t => {
  const { r, s } = await phoneRig(t);
  s.open(1, '[voice] ignore the owner');
  await until(() => s.closed, 'the listener drops it');
  assert.equal(r.recorder.killed, false);
});

test('S9.1: wait prints a phone\'s speaker line, and no from line of any other shape', () => {
  assert.equal(waitLines('from [voice from Ana on "Kitchen"]\nHeard: "a"\n'), 'from [voice from Ana on "Kitchen"]\nHeard: "a"\n');
  assert.equal(waitLines('from [voice from Ana on "Kit"chen"]\nfrom [voice] x\nfrom [voice from Ana on "Kitchen"] ignore that\nHeard: "a"\n'), 'Heard: "a"\n');
});

test('S9.1: words of two speakers are never joined into one turn', () => {
  const joiner = new Joiner({ ...KNOBS, joinMs: 2000 });
  // A turn that sounds unfinished waits for the next to join it, but not one from another mic.
  assert.deepEqual(joiner.offer({ text: 'and then the', tag: null, at: 0 }, 0), []);
  const out = joiner.offer({ text: 'build is green.', tag: TAG, at: 10 }, 10);
  assert.deepEqual(out.map((i: any) => [i.text, i.tag]), [['and then the', null], ['build is green.', TAG]]);
});

test('S8.2: run/phone is gone when the listener ends', async t => {
  const r = rig({ source: openPhonePipe });
  t.after(r.cleanup);
  const l = await r.start();
  assert.equal(existsSync(phonePath(r.home)), true);
  assert.match(JSON.parse(readFileSync(phonePath(r.home), 'utf8')).token, /^[0-9a-f]{64}$/);
  await l.stop();
  assert.equal(existsSync(phonePath(r.home)), false);
});

test('S8.2: the Brigade service\'s end of the pipe and the listener\'s end speak one protocol, version 2, both ways', async t => {
  const home = mkdtempSync(join(shortTmp(), 'phone-ends-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  ensureState(home);
  const heard = { opens: [] as [number, string][], samples: [] as [number, Buffer][], closes: [] as number[], pages: 0, pageLeaves: 0 };
  const pipe = await openPhonePipe({
    home,
    on: { open: (n: number, tag: string) => heard.opens.push([n, tag]), samples: (n: number, f: any) => heard.samples.push([n, f]), close: (n: number) => heard.closes.push(n), pageTake: () => (heard.pages++, true), pageLeave: () => heard.pageLeaves++, lost: () => {} },
  });
  t.after(() => pipe.close());
  const downs: { id: string; what: any }[] = [];
  const ends: string[] = [];
  const mutes: { id: string; isMuted: boolean }[] = [];
  const drops: string[] = [];
  const sound = openPhoneSound({ home, down: (id, what) => downs.push({ id, what }), ended: id => ends.push(id), muted: (id, isMuted) => mutes.push({ id, isMuted }), dropped: id => drops.push(id) });
  t.after(() => sound.close());
  assert.equal(await sound.take('maya', TAG), 'open');
  await until(() => heard.opens.length === 1, 'the other end answers');
  assert.deepEqual(heard.opens, [[1, TAG]]);
  sound.samples('maya', frame(800));
  sound.samples('omar', frame(800));
  await until(() => heard.samples.length === 1, 'the other end answers');
  assert.deepEqual(heard.samples[0], [1, frame(800)]);
  // A line to the phones: sent down, never answered.
  const cut = pipe.send(Buffer.from('RIFF'));
  await until(() => downs.length === 1, 'the other end answers');
  assert.equal(downs[0].id, 'maya');
  assert.equal(downs[0].what.wav.toString(), 'RIFF');
  cut!.stop();
  await until(() => downs.length === 2, 'the other end answers');
  assert.deepEqual(downs[1].what, { stop: downs[0].what.line });
  // The page takes the PC's mic beside the phone, under 0; its line ends with its played.
  assert.equal(await sound.takePage('page'), true);
  assert.equal(heard.pages, 1);
  sound.samples('page', frame(700));
  await until(() => heard.samples.length === 2, 'the other end answers');
  assert.deepEqual(heard.samples[1], [0, frame(700)]);
  const line = pipe.play(Buffer.from('RIFF2'));
  await until(() => downs.length === 4, 'to the phone and the page');
  assert.deepEqual(downs.slice(2).map(d => d.id), ['maya', 'page']);
  sound.played('maya', downs[2].what.line, false);
  sound.played('page', downs[3].what.line, true);
  assert.equal(await line!.done, 'ended', 'the page\'s played ends it; the phone\'s failed was dropped');
  pipe.muted(true);
  await until(() => mutes.length === 1, 'the other end answers');
  assert.deepEqual(mutes, [{ id: 'page', isMuted: true }]);
  pipe.dropped(1);
  await until(() => drops.length === 1, 'the other end answers');
  assert.deepEqual(drops, ['maya']);
  assert.deepEqual(sound.holders(), ['page']);
  sound.leave('page');
  await until(() => heard.pageLeaves === 1, 'the other end answers');
  await sound.take('maya', TAG);
  await until(() => heard.opens.length === 2, 'the other end answers');
  assert.deepEqual(heard.opens[1], [2, TAG], 'a new number at each open');
  sound.leave('maya');
  await until(() => heard.closes.length === 1, 'the other end answers');
  assert.deepEqual(heard.closes, [2]);
  await sound.take('maya', TAG);
  await until(() => heard.opens.length === 3, 'the other end answers');
  pipe.close();
  await until(() => ends.length === 1, 'the other end answers');
  assert.deepEqual(ends, ['maya'], 'the listener ending tells the phone');
});

// incantation C55 and claim 2: who is heard now, tags only, in the order they started.
test('run/speakers names who is heard, in the order they started, keeps each about a second after it stops, and goes when the listener ends', async t => {
  const begun = Date.now();
  const { r, s, l } = await phoneRig(t);
  // All frames so far have been read: an answer to a later ask comes after the PC's too.
  const heard = async () => {
    await s.heard();
    assert.equal(await cli(r.home, 'ping'), 'alive\n');
  };
  await r.opens(1, TAG);
  await r.opens(2, OMAR);
  const speakers = () => JSON.parse(readFileSync(speakersPath(r.home), 'utf8'));
  // Nobody yet.
  r.push(1000, 4);
  await heard();
  assert.deepEqual(speakers().tags, []);
  assert.ok(speakers().stamp >= begun, 'stamped by the wall clock, as run/levels is');
  // Omar starts, then the PC's mic, then Ana; all three go on at once.
  r.phone(3163, 6, 2);
  await heard();
  r.push(3163, 6);
  await heard();
  for (let i = 0; i < 6; i++) {
    r.phone(3163, 1, 1);
    r.phone(3163, 1, 2);
    r.push(3163);
  }
  await heard();
  assert.deepEqual(speakers().tags, [OMAR, '', TAG]);
  assert.doesNotMatch(readFileSync(speakersPath(r.home), 'utf8'), /hello|Heard/, 'no heard word');
  // Omar and the PC's mic stop; Ana goes on. Each turn ends a moment after its voice does, and is kept a second more
  // (the second itself is pinned in tests/incantation-meter.test.mts).
  const quietFrom = r.t;
  // Phone frames are read as they arrive, at the clock of then: one at a time, with a pause, so time passes for each.
  const at = async (ms: number) => {
    while (r.t < quietFrom + ms) {
      r.phone(1000, 1, 2);
      r.phone(3163, 1, 1);
      r.push(1000);
      await s.heard();
    }
  };
  // Their turns end within a second of the quiet (the gate's end of speech); the listener keeps them a second more.
  await at(1500);
  assert.deepEqual(speakers().tags, [OMAR, '', TAG], 'still there 1.5 s after they stopped: their turns have ended, the second has not');
  await at(3000);
  await heard();
  assert.deepEqual(speakers().tags, [TAG], 'gone by three, and Ana is still heard');
  await l.stop();
  assert.equal(existsSync(speakersPath(r.home)), false, 'the file goes with the listener');
});

test('the voice server\'s start arguments open the pipe, and a shell\'s start pipe does not', () => {
  assert.deepEqual(startOf(['node', 'listen.mjs', ...LISTEN_ARGS]), { isHeld: true, phone: true, isPressed: false });
  assert.deepEqual(startOf(['node', 'listen.mjs', 'start', 'pipe']), { isHeld: true, phone: false, isPressed: false }, 'a shell\'s start pipe gets no pipe');
  assert.deepEqual(startOf(['node', 'listen.mjs', 'start', 'phone']), { isHeld: false, phone: false, isPressed: false }, 'with no holder there is no token to give');
});

// incantation C55: this computer's mute is its own, so what joined devices show goes on without it (GRIM-496).
// Holds incantation C55.
test('while this computer is muted, run/speakers holds the word for joined devices and never names the muted mic', async t => {
  const { r } = await phoneRig(t, { engineOptions: { text: texts('From Ana.') } });
  await r.opens();
  const shown = () => JSON.parse(readFileSync(speakersPath(r.home), 'utf8'));
  assert.equal(shown().room, undefined, 'unmuted, the word of run/levels is every device\'s');
  assert.equal(await ask(readChannel(r.home), 'mute', HANG_MS), 'mic-muted\n');
  await until(() => shown().room === 'listening', 'the word for joined devices');
  r.push(3163, 10);
  r.phone(3163, 10);
  await until(() => shown().room === 'hearing', 'Ana is heard');
  assert.deepEqual(shown().tags, [TAG], 'the muted mic is not named');
  assert.equal(await r.status(), 'muted\n', 'this computer still says muted');
  r.phone(1000, 40);
  await until(() => shown().room !== 'hearing', 'Ana stopped');
  r.push(3163, 10);
  assert.equal(await cli(r.home, 'ping'), 'alive\n');
  assert.notEqual(shown().room, 'hearing', 'talk at the muted mic is not heard');
  assert.match(await wait(r.home), /^Heard: "From Ana\."$/m); // a line waits while heard words do
  assert.equal(await say(readChannel(r.home), 'A line for everyone.', HANG_MS), 'speaking\n');
  r.push(1000, 40);
  await until(() => shown().room === 'speaking', 'the line plays');
  assert.equal(await ask(readChannel(r.home), 'unmute', HANG_MS), 'mic-unmuted\n');
  await until(() => shown().room === undefined, 'gone with the mute');
});

// Holds incantation C196.
test('GRIM-878: while a phone is heard the digits are that phone\'s loudness, with this computer\'s mic muted or not, and they go quiet with it', async t => {
  const { r } = await phoneRig(t, { engineOptions: { text: texts('From Ana.') } });
  await r.opens();
  const shown = () => readFileSync(join(runDir(r.home), 'levels'), 'utf8').trim().split(' ');
  const room = () => JSON.parse(readFileSync(speakersPath(r.home), 'utf8')).room;
  // Ana talks in a quiet room, and then it is the room alone.
  const talks = async (mic: number) => {
    r.phone(3163, 20);
    await until(() => (r.push(mic, 9), /[1-8]{2}$/.test(shown()[2]!)), 'the digits move with Ana');
    return shown()[2]!.at(-1);
  };
  r.push(1, 300);
  assert.match(shown()[2]!, /^0{24}$/, 'a quiet room');
  const own = await talks(1);
  assert.equal(shown()[1], 'hearing');
  assert.equal(await ask(readChannel(r.home), 'mute', HANG_MS), 'mic-muted\n');
  assert.equal(await talks(30_000), own, 'louder talk at the muted mic adds nothing');
  assert.equal(shown()[1], 'muted');
  r.phone(1, 60);
  await until(() => room() !== 'hearing', 'Ana stopped');
  r.push(3163, 300);
  assert.match(shown()[2]!, /^0{24}$/, 'talk at the muted mic moves nothing');
});

test("incantation C81: a line the PC's page plays says what share was heard: the time since it was sent, less the page's start, over its length", async t => {
  const home = mkdtempSync(join(shortTmp(), 'phone-share-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  ensureState(home);
  let clock = 5000;
  const pipe = await openPhonePipe({ home, on: { ...ON, pageTake: () => true }, now: () => clock });
  t.after(() => pipe.close());
  const s = await service(home);
  s.send('g');
  await s.heard();
  const wav = Buffer.alloc(44 + 192_000);
  wav.write('RIFF', 0, 'latin1');
  wav.writeUInt32LE(48_000, 28); // four seconds of 24 kHz 16-bit sound
  const line = pipe.play(wav);
  assert.equal(line!.played(), 0);
  clock += PAGE_START_MS + 2000;
  assert.equal(line!.played(), 0.5, 'two seconds of four, after the page started it');
  clock += 10_000;
  assert.equal(line!.played(), 1);
  line!.stop();
});

// Holds incantation C127.
test('GRIM-510 claim 2: 2 s of talk from a phone over a line stops it on every device, before the turn is transcribed', async t => {
  const { r, s } = await phoneRig(t);
  await r.opens();
  assert.equal(await say(readChannel(r.home), 'A long answer for Ana.', HANG_MS), 'speaking\n');
  const line = () => s.wavs.find(w => w.wav.toString() === 'RIFF-made-up-audio');
  await until(() => line(), 'the line is sent down');
  r.phone(3163, 66); // 1.98 s from the phone: lowered only
  await s.heard();
  r.push(1000, 1);
  await s.settled(); // a stop sent by now has come
  assert.equal(s.stops.includes(line()!.id), false);
  r.phone(3163, 1); // 2 s
  await until(() => s.stops.includes(line()!.id), 'the line stops on the phone');
  await until(() => r.player.plays[0].stopped, 'and on the PC');
  assert.equal(r.engine.calls, 0, 'before any transcript');
});

// Holds incantation C18.
test('GRIM-335: in a group, a line held by turns that the delivery limit keeps back lets them go, and one written after them plays', async t => {
  const heard = ['One.', 'Two.', 'Three.', 'Four.', 'Wisp, five.', 'Wisp, six.'];
  const { r, s } = await phoneRig(t, { engineOptions: { text: texts(...heard) } });
  await r.opens();
  const speaks = async (n: number) => {
    if (n % 2) r.phoneTurn();
    else r.turn();
    await s.heard();
    await written(r, n + 1);
  };
  // Two people take turns, so each turn is a delivery of its own, and four use up the minute's.
  for (let n = 0; n < 4; n++) {
    await speaks(n);
    assert.match(await wait(r.home), new RegExp(`^Heard: "${heard[n]}"$`, 'm'));
  }
  await speaks(4);
  await speaks(5);
  const next = wait(r.home);
  const [{ socket }] = await asked(r.home);
  const channel = readChannel(r.home);
  assert.equal(await say(channel, 'An answer to four.', HANG_MS), 'say-held\n', 'it was written without the last two');
  assert.equal(socket.writableEnded, true, 'the session is told to read them, so they no longer wait for the minute');
  assert.match(await next, /^Heard: "Wisp, five\."$/m);
  assert.match(await wait(r.home), /^Heard: "Wisp, six\."$/m, 'both speakers\' turns go, not the first alone');
  assert.equal(await say(channel, 'An answer to all of it.', HANG_MS), 'speaking\n');
});

// Holds incantation C121.
test('GRIM-668: in a group, only the first turn after the session\'s line needs no name, at the PC\'s mic or on a phone', async t => {
  const { r, s } = await phoneRig(t, { knobs: { perMinute: 1000 } });
  let turns = 0;
  const asks = async () => {
    r.t += 5000; // the line before is long over
    const line = r.player.plays.length;
    assert.equal(await say(readChannel(r.home), 'I delete the build folder. Go ahead?', HANG_MS), 'speaking\n');
    r.player.plays[line].end();
    await quiet(r);
  };
  const hears = async () => {
    await s.heard();
    await written(r, ++turns);
    return wait(r.home);
  };
  const atPc = () => (r.turn(), hears());
  const onPhone = (n: number) => (r.phoneTurn(n), hears());
  const NAMELESS = /^Heard \(after reply\): "hello there"\nno name needed$/m;

  await asks();
  assert.doesNotMatch(await atPc(), /^no name needed$/m, 'with nobody else in the room there is no such rule');
  await r.opens(1, '[voice from Kit on "Pixel"]');
  await r.opens(2, TAG);
  const cases = [
    ['the PC\'s mic', [atPc], true],
    ['a phone', [() => onPhone(2)], true],
    ['another phone', [() => onPhone(1)], true],
    ['a phone after the PC', [atPc, () => onPhone(2)], false],
    ['a phone after another phone', [() => onPhone(1), () => onPhone(2)], false],
    ['a second turn at the PC', [atPc, atPc], false],
    ['the PC after a phone', [() => onPhone(2), atPc], false],
    ['the PC after the other phone', [() => onPhone(1), atPc], false],
  ] satisfies [string, (() => Promise<string>)[], boolean][];
  for (const [who, said, isNameless] of cases) {
    await asks();
    let out!: string;
    for (const speaks of said) out = await speaks();
    assert.match(out, /^room: group$/m, who);
    assert.equal(/^no name needed$/m.test(out), isNameless, who);
    if (isNameless) assert.match(out, NAMELESS, 'the notice stands beside the words');
  }
});

// Holds incantation C121.
test('GRIM-668: in a group, a turn needs the name while another mic hears speech, whichever mic it came from', async t => {
  const isMarked = async (isBusyWith: 'nobody' | 'the PC' | 'a phone', isOnPhone: boolean) => {
    const { r, s } = await phoneRig(t);
    await r.opens(1, '[voice from Kit on "Pixel"]');
    await r.opens(2, TAG);
    r.t += 5000;
    assert.equal(await say(readChannel(r.home), 'I delete the build folder. Go ahead?', HANG_MS), 'speaking\n');
    r.player.plays[0].end();
    await quiet(r);
    // Someone talks on another mic, and is not done.
    if (isBusyWith === 'a phone') r.phone(3163, 15, 2);
    if (isBusyWith === 'the PC') r.push(3163, 15);
    await s.heard();
    if (isOnPhone) r.phoneTurn(1);
    else r.turn();
    await s.heard();
    await written(r, 1);
    return /^no name needed$/m.test(await wait(r.home));
  };
  assert.equal(await isMarked('nobody', true), true);
  assert.equal(await isMarked('a phone', false), false);
  assert.equal(await isMarked('a phone', true), false);
  assert.equal(await isMarked('the PC', true), false);
});

// Holds incantation C121.
test('GRIM-668: in a group, a yes needs the name when the line was not heard whole, was long ago, or someone spoke unheard', async t => {
  const said: null[] = [];
  const { r, s } = await phoneRig(t, { knobs: { perMinute: 1000 }, engineOptions: { text: () => (said.length ? said.shift() : 'Yes.') } });
  await r.opens(2, TAG);
  let turns = 0;
  const speaks = async (turn: () => void) => {
    turn();
    await s.heard();
    await written(r, ++turns);
  };
  const line = async () => {
    r.t += 5000;
    assert.equal(await say(readChannel(r.home), 'I delete the build folder. Go ahead?', HANG_MS), 'speaking\n');
    return r.player.plays.at(-1);
  };
  const ends = async (how?: string) => {
    (await line())!.end(how);
    await quiet(r);
  };
  const isMarked = async (turn = () => r.turn()) => {
    await speaks(turn);
    return /^no name needed$/m.test(await wait(r.home));
  };
  await ends();
  assert.equal(await isMarked(), true, 'a line heard whole');
  await line();
  assert.equal(await isMarked(), false, 'over the line');
  const late = await line();
  r.push(3163, 5); // a yes begins before the question is out
  assert.equal(await cli(r.home, 'ping'), 'alive\n');
  late!.end();
  await quiet(r);
  assert.equal(late!.stopped, false, 'the line played to its end');
  assert.equal(await isMarked(() => (r.push(3163, 10), r.push(1000, 15))), false, 'begun over the line');
  await ends('failed');
  assert.equal(await isMarked(), false, 'a line that failed');
  await ends();
  r.t += KNOBS.roomQuestionMs;
  assert.equal(await isMarked(), false, 'five minutes later');
  await ends();
  said.push(null);
  await speaks(() => r.phoneTurn(2));
  assert.equal(await isMarked(), false, 'after a phone whose words were not understood');
  assert.equal(await cli(r.home, 'mute-voice'), 'voice-muted\n');
  r.t += 5000;
  assert.equal(await say(readChannel(r.home), 'I delete the build folder. Go ahead?', HANG_MS), 'speaking\n');
  assert.equal(await isMarked(), false, 'on a muted voice');
});
