// Tests of the listener's side of the PC page's mic (incantation C28,
// S4, S5 and S8.1; claims 1 and 13 (the listener's half), 3, 4, 5 and 9), with the test as the Brigade
// service on the pipe and a fake page behind it. Tones and silence only.

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import type { Socket } from 'node:net';
import type { Down } from '../brigade/service/phone-sound.ts';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { ask, main, pickSource, readChannel, say } from '../skills/incantation/scripts/listen.mjs';
import { KNOBS } from '../skills/incantation/scripts/gate.mjs';
import { liftWav } from '../skills/incantation/scripts/dip.mjs';
import { messageOf, micPath, numberOf, openPhonePipe, phonePath, readMessages } from '../skills/incantation/scripts/phone.mjs';
import { levelsPath, readSettings, tracePath } from '../skills/incantation/scripts/lib.mjs';
import { HANG_MS, cli, joinPipe, rig, texts, wait, until, shortTmp, written } from './incantation-listen-fixture.mts';
import type { Rig, RigOptions } from './incantation-listen-fixture.mts';

const TAG = '[voice from Ana on "Kitchen"]';

// The page sends frames of 20 ms: 320 samples, 640 bytes.
const frame = (amp: number) => {
  const b = Buffer.alloc(640);
  for (let i = 0; i < 320; i++) b.writeInt16LE(i % 2 ? amp : -amp, i * 2);
  return b;
};

// A real WAV, so the dip's lift can be seen in it: 100 ms of 16 kHz mono 16-bit at a low level.
const WAV = (() => {
  const n = 1600;
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0, 'latin1');
  b.writeUInt32LE(36 + n * 2, 4);
  b.write('WAVEfmt ', 8, 'latin1');
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24);
  b.writeUInt32LE(32000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36, 'latin1');
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(i % 2 ? 1000 : -1000, 44 + i * 2);
  return b;
})();

/** A line sent down, of the kinds of `Down` the one that these tests look for. */
type Line = Extract<Down, { line: number }>;
/** What picks the source of a listener that was given none. */
type Picked = Parameters<typeof pickSource>[0];
/** The service's end of the pipe, with what the listener sent it. `answer` is the message that each line gets, or null for a page that holds it. */
type Service = Awaited<ReturnType<typeof joinPipe>> & {
  given: { page: number; token: string; pipe: string };
  wavs: { id: number; wav: Buffer }[];
  stops: number[]; mutes: { isMuted: boolean }[]; drops: number[]; refusals: number[]; accepts: number[];
  closed: boolean; answer: string | null;
  send(type: string, body?: Buffer<ArrayBuffer> | string): boolean;
};
/** A rig with a page behind it: `page` sends so many frames at a level, `pageTurn` a whole turn. */
type PageRig = Rig & { page(amp: number, n?: number): void; pageTurn(): void; status(): Promise<string>; mic(): string | null };

/** The test as the service, joined with run/phone's token and pipe version 2 (docs/spec/incantation/03-modules.md). */
async function service(home: string): Promise<Service> {
  const given = JSON.parse(readFileSync(phonePath(home), 'utf8'));
  const pipeEnds = await joinPipe(home, given.pipe);
  const { socket } = pipeEnds;
  const s = { ...pipeEnds, given, wavs: [], stops: [], mutes: [], drops: [], refusals: [], accepts: [], closed: false, answer: 'p' } as unknown as Service;
  socket.once('close', () => (s.closed = true));
  readMessages(
    socket,
    (type: string, body: Buffer<ArrayBuffer>) => {
      if (type === 'w') {
        s.wavs.push({ id: body.readUInt32BE(0), wav: body.subarray(4) });
        if (s.answer) socket.write(messageOf(s.answer, body.subarray(0, 4)));
      }
      if (type === 'x') s.stops.push(body.readUInt32BE(0));
      // Version 2: `m` is about the page alone, `d` names its source (0, the page), and `a`/`r` carry no number.
      if (type === 'm') s.mutes.push({ isMuted: body[0] === 1 });
      if (type === 'd') s.drops.push(body.readUInt32BE(0));
      if (type === 'r') s.refusals.push(body.length);
      if (type === 'a') s.accepts.push(body.length);
    },
    { max: 1 << 24 },
  );
  socket.write(messageOf('k', Buffer.from(given.token, 'hex')));
  socket.write(messageOf('v', Buffer.from([2])));
  s.send = (type: string, body?: Buffer<ArrayBuffer> | string) => socket.write(messageOf(type, body === undefined ? Buffer.alloc(0) : Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8')));
  return s;
}

/** A listener with the pipe, warmed up, the service joined, and a fake page behind it. */
async function pageRig(t: TestContext, options: RigOptions = {}) {
  const r = rig({ source: openPhonePipe, ...options }) as PageRig;
  t.after(r.cleanup);
  const l = await r.start();
  t.after(() => l.stop());
  assert.match(await wait(r.home), /^ready /m);
  r.push(1000, 34); // the room's level, from ffmpeg
  const s = await service(r.home);
  t.after(() => s.socket.destroy());
  // Each 20 ms frame moves the test's clock 20 ms.
  r.page = (amp: number, n = 1) => {
    for (let i = 0; i < n; i++) {
      s.send('s', Buffer.concat([numberOf(0), frame(amp)]));
      r.t += 20;
    }
  };
  r.pageTurn = () => {
    r.page(1000, 50); // the room
    r.page(3163, 23); // voice, 10 dB over it
    r.page(1000, 23); // the end of the turn
  };
  r.status = () => ask(readChannel(r.home), 'status', HANG_MS);
  r.mic = () => (existsSync(micPath(r.home)) ? readFileSync(micPath(r.home), 'utf8') : null);
  return { r, l, s };
}

/** The page takes, and the listener has closed ffmpeg. */
async function takes(r: PageRig, s: Service) {
  const answered = s.accepts.length;
  s.send('g');
  await until(() => s.accepts.length === answered + 1, 'the service is told the take is taken');
  await until(() => r.recorder.killed, 'ffmpeg closes when the page takes the mic');
  await until(() => r.mic() === 'page\n', 'run/mic names the page');
}

test('S5.4: run/phone says the listener knows the page\'s take', async t => {
  const { s } = await pageRig(t);
  assert.equal(s.given.page, 1);
  assert.match(s.given.token, /^[0-9a-f]{64}$/);
});

// Holds incantation C28.
test('claim 1: on g ffmpeg closes, the page\'s words come in as the owner\'s own [voice], and the chat\'s lines play on the page', async t => {
  const { r, s } = await pageRig(t);
  await takes(r, s);
  r.pageTurn();
  const out = await wait(r.home);
  assert.match(out, /^Heard: "hello there"$/m);
  assert.doesNotMatch(out, /^from /m, 'no speaker line: the page is the PC\'s own mic');
  const spoken = say(readChannel(r.home), 'On it.', HANG_MS);
  await until(() => s.wavs.length === 1, 'the line goes down the pipe');
  assert.equal(await spoken, 'speaking\n');
  assert.equal(r.player.plays.length, 0, 'nothing plays on the PC\'s player while the page holds the mic');
});

test('S4.3: a turn ffmpeg had open when the page takes ends as a turn, and the page is heard after it', async t => {
  const { r, s } = await pageRig(t);
  r.push(1000, 34);
  r.push(3163, 15); // speaking into ffmpeg, and the page takes mid-turn
  await takes(r, s);
  assert.match(await wait(r.home), /^Heard: "hello there"$/m, 'the turn heard so far is a turn');
  r.pageTurn();
  assert.match(await wait(r.home), /^Heard: "hello there"$/m, 'the page\'s next turn is heard');
});

test('S5.5: the page\'s frames pass no canceller', async t => {
  const processed: Buffer[] = [];
  const aec = { active: true, process: async (f: Buffer) => (processed.push(f), f), close() {} };
  const { r, s } = await pageRig(t, { aec });
  const before = processed.length;
  assert.ok(before > 0, 'ffmpeg\'s frames went through the canceller');
  await takes(r, s);
  r.pageTurn();
  assert.match(await wait(r.home), /^Heard: "hello there"$/m);
  assert.equal(processed.length, before, 'no page frame went through the canceller');
});

test('S5.5: a page turn that repeats the line it talked over is dropped as its echo, and the next real turn is heard', async t => {
  const { r, s } = await pageRig(t, { engineOptions: { text: texts('hello there', 'Something new.') } });
  await takes(r, s);
  s.answer = null; // the page holds the line, so the turn begins over it
  r.page(1000, 50);
  assert.equal(await say(readChannel(r.home), 'hello there', HANG_MS), 'speaking\n');
  await until(() => s.wavs.length === 1, 'the line is on the page');
  r.page(3163, 23); // the line heard back through the room
  r.page(1000, 23);
  await written(r, 1);
  r.page(1000, 200); // past the echo hold
  r.pageTurn();
  const out = await wait(r.home);
  assert.match(out, /^Heard[^:]*: "Something new\."$/m);
  assert.doesNotMatch(out, /hello there/, 'the echo of the line is not a turn');
});

test('S5.6: while the page holds the mic each line comes lifted by the dip\'s dB', async t => {
  const dip = { missing: false, down: async () => 0, up() {}, close: async () => {} };
  const { r, s } = await pageRig(t, { dip, engineOptions: { synth: WAV } });
  await takes(r, s);
  r.page(1000, 10);
  assert.equal(await say(readChannel(r.home), 'A lifted line.', HANG_MS), 'speaking\n');
  await until(() => s.wavs.length === 1, 'the line is on the page');
  assert.deepEqual(s.wavs[0].wav, liftWav(WAV, KNOBS.dipDb));
  assert.notDeepEqual(s.wavs[0].wav, WAV);
});

test('S5.8: the page\'s frames feed the meter', async t => {
  const { r, s } = await pageRig(t);
  await takes(r, s);
  r.page(0, 30);
  await s.heard();
  const quiet = readFileSync(levelsPath(r.home), 'utf8');
  r.page(8000, 30);
  await until(() => readFileSync(levelsPath(r.home), 'utf8').split(' ').slice(1).join(' ') !== quiet.split(' ').slice(1).join(' '), 'the level moves with the page\'s sound');
});

test('claim 3: the page leaving ends its turn as a turn, and ffmpeg holds the mic again, unmuted, with the band\'s line', async t => {
  const { r, s } = await pageRig(t);
  await takes(r, s);
  r.page(1000, 50);
  r.page(3163, 23); // speaking, and then the page goes mid-turn
  s.send('l');
  await until(() => r.recorder.spawned.length === 2, 'ffmpeg opens again');
  assert.equal(r.mic(), 'page-left\n', 'the band can say the page let go');
  const out = await wait(r.home);
  assert.match(out, /^Heard: "hello there"$/m, 'the turn heard so far is a turn');
  assert.notEqual(await r.status(), 'muted\n', 'not muted: the page and ffmpeg are the same computer\'s mic');
  assert.deepEqual(s.drops, [], 'the service already knows of a leave');
  r.push(1000, 40);
  r.turn();
  assert.match(await wait(r.home), /^Heard: "hello there"$/m, 'ffmpeg is heard again');
});

test('claim 3: a line playing on the page when it leaves is failed and stopped there', async t => {
  const { r, s } = await pageRig(t);
  await takes(r, s);
  s.answer = null; // the page holds each line
  r.page(1000, 10);
  assert.equal(await say(readChannel(r.home), 'A long answer.', HANG_MS), 'speaking\n');
  await until(() => s.wavs.length === 1, 'the line is on the page');
  s.send('l');
  await until(() => s.stops.includes(s.wavs[0].id), 'the page is told to stop the line');
  await until(() => r.recorder.spawned.length === 2, 'ffmpeg opens again');
  r.push(1000, 40);
  r.turn();
  assert.match(await wait(r.home), /^say-failed$/m, 'the session hears the line failed');
});

test('claim 3: a page that sends nothing for the quiet time is let go with d, and its silence frames keep it held', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { r, s } = await pageRig(t, { knobs: { phoneQuietMs: 300 } });
  await takes(r, s);
  for (let i = 0; i < 6; i++) {
    s.send('s', Buffer.concat([numberOf(0), Buffer.alloc(640)])); // the page's own mute sends silence
    await s.heard();
    t.mock.timers.tick(299);
  }
  assert.equal(r.recorder.spawned.length, 1, 'silence keeps the page held');
  t.mock.timers.tick(1);
  await until(() => r.recorder.spawned.length === 2, 'no frame for the quiet time hands the mic back to ffmpeg');
  await until(() => s.drops.length === 1, 'the service is told');
  assert.deepEqual(s.drops, [0], 'with the page\'s number, 0');
  assert.equal(await r.status(), 'listening\n');
});

test('claim 3: a service restart (the pipe closing) hands the mic back to ffmpeg, unmuted', async t => {
  const { r, s } = await pageRig(t);
  await takes(r, s);
  s.socket.destroy();
  await until(() => r.recorder.spawned.length === 2, 'ffmpeg opens again');
  assert.equal(await r.status(), 'listening\n');
  assert.equal(r.mic(), 'page-left\n');
});

// Holds incantation C28.
test('claims 3 and 5: a mute the person set holds through the take and the hand-back', async t => {
  const { r, s } = await pageRig(t);
  assert.equal(await ask(readChannel(r.home), 'mute', HANG_MS), 'mic-muted\n');
  await takes(r, s);
  assert.equal(await r.status(), 'muted\n', 'the take keeps the mute');
  await until(() => s.mutes.length === 1, 'the service is told the mute holds');
  assert.deepEqual(s.mutes, [{ isMuted: true }]);
  s.send('l');
  await until(() => r.recorder.spawned.length === 2, 'ffmpeg opens again');
  assert.equal(await r.status(), 'muted\n', 'the hand-back keeps the mute');
});

test('GRIM-599 claim 6: silence from the page after an unmute uses up the time that is dropped, so later words come whole', async t => {
  const { r, s } = await pageRig(t);
  await takes(r, s);
  r.page(1000, 50);
  await s.heard();
  assert.equal(await ask(readChannel(r.home), 'mute', HANG_MS), 'mic-muted\n');
  assert.equal(await ask(readChannel(r.home), 'unmute', HANG_MS), 'mic-unmuted\n');
  r.page(0, 150); // the page's speaker is off, so it sends silence
  r.page(3163, 23);
  r.page(1000, 23);
  assert.match(await wait(r.home), /^Heard: "hello there"$/m);
  const [line] = readFileSync(tracePath(r.home), 'utf8').split('\n').filter(Boolean).map(one => JSON.parse(one));
  assert.ok(line.voiceMs >= 450, `all 460 ms of it: ${line.voiceMs}`);
});

test('claim 5: mute and unmute words from the page do what they do from ffmpeg', async t => {
  const { r, s } = await pageRig(t, { engineOptions: { text: texts('Mute.', 'Unmute.', 'hello there') } });
  await takes(r, s);
  r.pageTurn(); // "Mute."
  await until(async () => (await r.status()) === 'muted\n', 'the page\'s mute word mutes');
  r.pageTurn(); // "Unmute."
  await until(async () => (await r.status()) === 'listening\n', 'the page\'s unmute word unmutes: they are the owner\'s words');
});

test('a phone\'s mic opens beside the page\'s; the page keeps the PC\'s mic, and the phone leaving mutes nothing', async t => {
  const { r, s } = await pageRig(t, { engineOptions: { text: texts('From the page.', 'From Ana.') } });
  await takes(r, s);
  s.send('o', Buffer.concat([numberOf(1), Buffer.from(TAG)]));
  await s.heard();
  assert.equal(r.mic(), 'page\n', 'the page is still the PC\'s mic');
  assert.equal(r.recorder.spawned.length, 1, 'ffmpeg stays closed');
  r.pageTurn();
  const first = await wait(r.home);
  assert.match(first, /^Heard: "From the page\."$/m);
  assert.doesNotMatch(first, /^from /m, 'the page\'s words are the owner\'s own');
  const tone = (amp: number) => {
    const b = Buffer.alloc(960);
    for (let i = 0; i < 480; i++) b.writeInt16LE(i % 2 ? amp : -amp, i * 2);
    return b;
  };
  const fromPhone = (amp: number, n: number) => {
    for (let i = 0; i < n; i++) {
      s.send('s', Buffer.concat([numberOf(1), tone(amp)]));
      r.t += 30;
    }
  };
  fromPhone(1000, 34);
  fromPhone(3163, 15);
  fromPhone(1000, 15);
  const second = await wait(r.home);
  assert.match(second, /^from \[voice from Ana on "Kitchen"\]$/m);
  assert.match(second, /^Heard: "From Ana\."$/m);
  s.send('c', numberOf(1));
  await s.heard();
  assert.doesNotMatch(await r.status(), /muted/, 'a phone closing mutes nothing');
  assert.equal(r.mic(), 'page\n');
  s.send('g'); // a g again while the page holds is refused, and the page holds on
  await until(() => s.refusals.length === 1, 'answered');
  assert.deepEqual([s.accepts, s.refusals], [[0], [0]], 'each answer with no body');
  assert.equal(r.mic(), 'page\n');
});

test('claim 13: with pageMic off the listener refuses g, and ffmpeg keeps the mic', async t => {
  const { r, s } = await pageRig(t, { settings: { pageMic: false } });
  s.send('g');
  await until(() => s.refusals.length === 1, 'the take is refused');
  assert.deepEqual(s.refusals, [0], 'an r with no body');
  assert.equal(await r.status(), 'listening\n');
  assert.equal(r.recorder.killed, false, 'ffmpeg still holds the mic');
  assert.equal(r.mic(), null);
});

test('claim 13: with pageMic on, or absent, the listener takes g', async t => {
  const { r, s } = await pageRig(t, { settings: { pageMic: true } });
  await takes(r, s);
});

test('S4.1: a g before ffmpeg has given any sound is refused, so a listener with no real mic still ends', async t => {
  const r = rig({ source: openPhonePipe });
  t.after(r.cleanup);
  const l = await r.start();
  t.after(() => l.stop());
  assert.match(await wait(r.home), /^ready /m);
  const s = await service(r.home);
  t.after(() => s.socket.destroy());
  s.send('g');
  await until(() => s.refusals.length === 1, 'the take is refused');
  assert.equal(r.recorder.killed, false, 'ffmpeg keeps the mic');
  r.push(0, 120); // only silence: the listener ends with `mic`, as before
  assert.equal(await l.done, 'mic');
});

test('S5.3: a refused g changes nothing for an open phone mic, and d names each source by its number', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { r, s } = await pageRig(t, { settings: { pageMic: false }, knobs: { phoneQuietMs: 300 } });
  s.send('o', Buffer.concat([numberOf(4), Buffer.from(TAG)]));
  s.send('g');
  await until(() => s.refusals.length === 1, 'refused');
  assert.deepEqual(s.accepts, [], 'a refused take is answered only with r');
  t.mock.timers.tick(300);
  await until(() => s.drops.length === 1, 'the phone goes quiet and is dropped');
  assert.deepEqual(s.drops, [4], 'd names the phone by its own number');
  assert.equal(r.recorder.killed, false, 'ffmpeg keeps the PC\'s mic throughout');
});

test('S5.3: a g with a body closes the pipe, and takes nothing', async t => {
  const { r, s } = await pageRig(t);
  s.send('g', 'x');
  await until(() => s.closed, 'the listener drops the client');
  assert.equal(await r.status(), 'listening\n');
  assert.equal(r.recorder.killed, false);
});

test('claim 9: the listener opens the pipe on Windows, macOS and Linux, and for a listener another app holds (docs/spec/incantation/03-modules.md)', () => {
  // The choice reads no platform at all; the pipe's own tests run on each OS CI runs, a Unix socket off Windows.
  assert.equal(pickSource({ holder: null } as Picked), openPhonePipe);
  assert.equal(pickSource({ holder: {}, phone: true } as Picked), openPhonePipe, 'a holder that asks for it by name');
  assert.equal(pickSource({ holder: {} } as Picked), null, 'a holder that does not, such as a model\'s shell, gets no token');
  assert.equal(pickSource({ holder: {}, phone: true, given: null }), null, 'a test may open none');
  assert.equal(pickSource({ holder: null, given: null }), null, 'a test may open none');
});

test('claim 9: with no source given, the listener opens the pipe on this OS, and a page takes the mic through it', async t => {
  const r = rig({ defaultSource: true });
  t.after(r.cleanup);
  const l = await r.start();
  t.after(() => l.stop());
  assert.match(await wait(r.home), /^ready /m);
  r.push(1000, 34);
  const s = await service(r.home);
  t.after(() => s.socket.destroy());
  if (process.platform === 'win32') assert.match(s.given.pipe, /^\\\\\.\\pipe\\/, 'a named pipe');
  else assert.match(s.given.pipe, /phone-[0-9a-f]{8}\.sock$/, 'a Unix socket in the run folder');
  s.send('g');
  await until(() => r.recorder.killed, 'the page takes the mic');
});

test('claim 13: page-mic-off and page-mic-on write the setting, with no listener running', async t => {
  const r = rig();
  t.after(r.cleanup);
  const run = async (verb: string) => {
    const out: string[] = [];
    const write = process.stdout.write;
    process.stdout.write = (text: string | Uint8Array, ...rest: any[]) => (typeof text === 'string' ? (out.push(text), true) : write.call(process.stdout, text, ...rest));
    try {
      await main(['node', 'listen.mjs', verb], r.home);
    } finally {
      process.stdout.write = write;
    }
    return out.join('');
  };
  assert.equal(await run('page-mic-off'), 'page-mic-off\n');
  assert.equal((readSettings(r.home) as { pageMic?: boolean }).pageMic, false);
  assert.equal(await run('page-mic-on'), 'page-mic-on\n');
  assert.equal((readSettings(r.home) as { pageMic?: boolean }).pageMic, true);
});

test('live preview uses z PC-only frame on page mic and phone-sound routes z strictly to page, never guest phones', async t => {
  const { r } = await pageRig(t);
  const { previewMic } = await import('../brigade/service/mic.ts');
  const { openPhoneSound } = await import('../brigade/service/phone-sound.ts');
  const got: Record<string, Line[]> = { page: [], phone: [] };
  const ps = openPhoneSound({
    home: r.home,
    down: (id, msg) => got[id]?.push(msg as Line),
    dropped: () => {},
    ended: () => {},
    muted: () => {},
  });
  t.after(() => ps.close());
  assert.equal(await ps.takePage('page'), true);
  assert.equal(await ps.take('phone', TAG), 'open');
  // Trigger preview over TCP channel: must send `z` down-frame (strictly to page, zero to phone).
  const previewP = previewMic('One sec.', r.home, 5000);
  await until(() => got.page.length === 1, 'page received preview WAV');
  assert.equal(got.phone.length, 0, 'guest phone receives zero preview WAVs');
  ps.played('page', got.page[0].line, true);
  assert.deepEqual(await previewP, { ok: true });
  // Confirm normal `say` sends `w` to both page and phone (sanity contrast).
  const sayP = say(readChannel(r.home), 'Hello room.');
  await until(() => got.phone.length === 1, 'phone received normal say WAV');
  assert.ok(got.page.length >= 2);
  ps.played('page', got.page.at(-1)!.line, true);
  await sayP;
});

test('live reload emits name notice (when !holder) and refreshes cues; preview enforces muted/busy/holder guards and voice-relay accepts name', async t => {
  const { reloadMic, previewMic } = await import('../brigade/service/mic.ts');
  const { readAsk } = await import('../skills/incantation/scripts/holder.mjs');
  const { worthATurn } = await import('../brigade/voice-relay.ts');
  const { settingsPath } = await import('../skills/incantation/scripts/lib.mjs');

  assert.equal(worthATurn('name Nova'), true, 'voice-relay wakes a turn on name notice');
  assert.deepEqual(readAsk(Buffer.from('{"id":1,"do":"reload"}')), { id: 1, verb: 'reload' });
  assert.deepEqual(readAsk(Buffer.from('{"id":2,"do":"preview","text":"One sec."}')), { id: 2, verb: 'preview', text: 'One sec.' });

  const r = rig();
  t.after(r.cleanup);
  const l = await r.start();
  t.after(() => l.stop());
  assert.match(await wait(r.home), /^ready /m);

  // Update settings.json on disk and reload: must emit `name Nova` to pending wait when !holder.
  const cur = readSettings(r.home);
  writeFileSync(settingsPath(r.home), JSON.stringify({ ...cur, name: 'Nova', preset: 'crisp', cues: ['Checking.'] }));
  const pending = wait(r.home);
  assert.equal(await reloadMic(r.home), true);
  assert.match(await pending, /^name Nova$/m);

  // Mute voice: live preview returns voice-muted.
  const ch = readChannel(r.home);
  await ask(ch, 'mute-voice');
  assert.deepEqual(await previewMic('One sec.', r.home, 5000), { status: 'voice-muted' });
  await ask(ch, 'unmute-voice');

  // PC-mic live preview succeeds via local player.
  const prevP = previewMic('Custom cue!', r.home, 5000);
  await until(() => r.player.plays.length >= 1, 'local preview played');
  // Concurrent preview while playing is refused as busy.
  assert.deepEqual(await previewMic('Another cue!', r.home, 5000), { status: 'busy' });
  r.player.plays.at(-1)!.end();
  assert.deepEqual(await prevP, { ok: true });

  // Holder mode: TCP JSON preview is refused (socket destroyed) and reload does not emit duplicate `name` notice.
  const { PassThrough } = await import('node:stream');
  const hIn = new PassThrough();
  const hOut = new PassThrough();
  const hr = rig({ pipe: { input: hIn, output: hOut } });
  t.after(hr.cleanup);
  const hl = await hr.start();
  t.after(() => hl.stop());
  assert.equal('ok' in (await previewMic('One sec.', hr.home, 5000)), false);
});

/** What the listener opens its source with, as far as these tests look into it. */
type PipeOptions = { home: string; on: { room(peers: number): void; lost(): void } };
/** Wraps openPhonePipe to observe on.room / on.lost deterministically without sleeps. */
function spyRoom() {
  const state: { peers: number | null; lost: number } = { peers: null, lost: 0 };
  const source = (opts: PipeOptions) => openPhonePipe({
    ...opts,
    on: {
      ...opts.on,
      room: (peers: number) => { opts.on.room(peers); state.peers = peers; },
      lost: () => { opts.on.lost(); state.lost++; },
    },
  });
  return { state, source };
}

/** The rest of the quiet after a turn, past the time a cue plays (GRIM-599). */
const quietForCue = async (r: Rig) => {
  r.push(1000, 60);
  await new Promise(done => setImmediate(done));
};

// Holds incantation C19.
test('room peer count (u frame), isNameAddressed, group name-gated cues, 4s cue echo, and room: group metadata', async t => {
  const { FAMILIAR_PRESETS, isNameAddressed, settingsPath } = await import('../skills/incantation/scripts/lib.mjs');
  const { openPhoneSound, openSharedSound, PAGE_HOLDER } = await import('../brigade/service/phone-sound.ts');
  const { reloadMic } = await import('../brigade/service/mic.ts');
  const { mkdtempSync, mkdirSync, rmSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { createServer } = await import('node:net');

  // C12: isNameAddressed Unicode word boundaries, NFC, curly apostrophe, multi-word, and substring rejection.
  assert.equal(isNameAddressed('Wisp, check the tests.', 'Wisp'), true);
  assert.equal(isNameAddressed('Hey wisp!', 'Wisp'), true);
  assert.equal(isNameAddressed("That's Wisp\u2019s job", 'Wisp'), true);
  assert.equal(isNameAddressed("Hey O\u2019Brien!", "O'Brien"), true);
  assert.equal(isNameAddressed('Hey Sir   Wisp, run it', 'Sir Wisp'), true);
  assert.equal(isNameAddressed('cafe\u0301, help me', 'caf\u00e9'), true);
  assert.equal(isNameAddressed('Do not whisper in here.', 'Wisp'), false);
  assert.equal(isNameAddressed('wispily drifting', 'Wisp'), false);
  assert.equal(isNameAddressed('', 'Wisp'), false);

  // C10: openPhoneSound omits `u` frames when run/phone does not advertise `room: 1`.
  const compatHome = mkdtempSync(join(shortTmp(), 'incantation-room-compat-'));
  t.after(() => rmSync(compatHome, { recursive: true, force: true }));
  mkdirSync(join(compatHome, '.grimoire', 'incantation', 'run'), { recursive: true });
  const compatPipe = process.platform === 'win32'
    ? `\\\\.\\pipe\\grimoire-phone-${'bb'.repeat(16)}`
    : join(compatHome, '.grimoire', 'incantation', 'run', 'phone-deadbeef.sock');
  const compatFrames: string[] = [];
  let compatTo: Socket;
  let compatLine: number | undefined;
  const compatServer = createServer(sock => {
    compatTo = sock;
    readMessages(sock, (type: string) => compatFrames.push(type), { max: 1 << 16 });
  });
  await new Promise<void>(res => compatServer.listen(compatPipe, res));
  t.after(() => compatServer.close());
  writeFileSync(phonePath(compatHome), JSON.stringify({
    pipe: compatPipe,
    token: 'aa'.repeat(32),
    pipe_version: 2,
    page: 1,
  }));
  const compatSound = openPhoneSound({ home: compatHome, down: (_, what) => (compatLine = (what as Line).line), ended: () => {} });
  t.after(() => compatSound.close());
  // Trigger a pipe connection via takePage so we verify `k` + `v` arrive without `u`.
  const takeP = compatSound.takePage('page');
  await until(() => compatFrames.includes('v') && compatFrames.includes('g'), 'compat pipe sent k, v, g');
  compatSound.room(2);
  compatSound.syncRoom();
  // A line the page has played is told on the same pipe, so a `u` would come before its `p`.
  compatTo!.write(messageOf('a'));
  assert.equal(await takeP, true);
  compatTo!.write(messageOf('w', Buffer.concat([numberOf(1), Buffer.from('RIFF')])));
  await until(() => compatLine !== undefined, 'a line for the page');
  compatSound.played('page', compatLine!, true);
  await until(() => compatFrames.includes('p'), 'the line is told as played');
  assert.equal(compatFrames.includes('u'), false, 'C10: older listener without room: 1 receives no u frame');
  compatSound.close();

  // C10: pre-joined phones recorded via room(1) before run/phone exists sync on syncRoom() once listener starts.
  const preSpy = spyRoom();
  const preR = rig({ source: preSpy.source });
  t.after(preR.cleanup);
  const preShared = openSharedSound({ home: preR.home });
  t.after(() => preShared.close());
  const preView = preShared.join({ down: () => {}, ended: () => {} }, id => id !== PAGE_HOLDER);
  preView.room(1); // listener not running yet
  const preL = await preR.start();
  t.after(() => preL.stop());
  assert.match(await wait(preR.home), /^ready /m);
  preShared.syncRoom();
  await until(() => preSpy.state.peers === 1, 'C10: syncRoom pushes pre-joined peer count once listener starts');
  // What the listener tells the chat is the evidence: a turn is marked while the guest is counted, and not after the pipe goes.
  preR.t += 5000;
  preR.turn();
  assert.match(await wait(preR.home), /^room: group$/m);
  preShared.close();
  await until(() => preSpy.state.lost >= 1, 'the listener lost the pipe');
  preR.t += 5000;
  preR.turn();
  const alone = await wait(preR.home);
  assert.match(alone, /^Heard: /m);
  assert.doesNotMatch(alone, /^room: group/m, 'C10: the lost pipe takes the guest count with it');

  // C10 & C13 & C14 & C15: live listener with room: 1 pipe, SharedSound room/syncRoom, name-gated cues, and room: group*.
  const mainSpy = spyRoom();
  const { r } = await pageRig(t, {
    source: mainSpy.source,
    knobs: { perMinute: 100 }, // more deliveries than the listener lets go in one minute
    engineOptions: {
      text: texts(
        'Hey Sam, pass the coffee.',
        'Wisp, check the logs.',
        'One sec.',
        'Unaddressed after toggle off.',
        'Back to solo room.',
      ),
    },
  });
  const meta = JSON.parse(readFileSync(phonePath(r.home), 'utf8'));
  assert.equal(meta.room, 1, 'C10: run/phone advertises room: 1');
  assert.equal(meta.pipe_version, 2, 'C10: PIPE_VERSION stays 2');
  await until(() => r.engine.spun === FAMILIAR_PRESETS.wisp.cues.length, 'default Wisp cues synthesized');

  const shared = openSharedSound({ home: r.home });
  t.after(() => shared.close());
  const phoneView = shared.join({ down: () => {}, ended: () => {} }, id => id !== PAGE_HOLDER);

  // Push 1 non-host peer -> group mode (2+ people).
  phoneView.room(1);
  shared.syncRoom();
  await until(() => mainSpy.state.peers === 1, 'listener received room(1)');

  // 1) Unaddressed turn in group mode with nameGatedCues ON: zero cue, delivers with `room: group`.
  r.t += 5000;
  r.turn();
  const out1 = await wait(r.home);
  assert.match(out1, /^room: group$/m);
  assert.match(out1, /^Heard: "Hey Sam, pass the coffee\."$/m);
  await quietForCue(r);
  assert.equal(r.player.spinners.length, 0, 'C13: unaddressed turn in group mode suppresses pre- and post-STT cues');

  // 2) Addressed turn in group mode: post-STT cue plays once, delivers with `room: group`.
  r.t += 5000;
  r.turn();
  const out2 = await wait(r.home);
  assert.match(out2, /^room: group$/m);
  assert.match(out2, /^Heard: "Wisp, check the logs\."$/m);
  await quietForCue(r);
  await until(() => r.player.spinners.length === 1, 'C13: addressed turn plays one post-STT cue');
  await until(() => r.player.spinners[0].ended, 'cue finishes');

  // 3) C13: custom cue heard back within 4 s on clock() (past 1.5 s echoHoldMs, non-overlap) is dropped as cue echo.
  const echoSpy = spyRoom();
  const echoRig = await pageRig(t, {
    source: echoSpy.source,
    settings: { cues: [], customCues: [{ text: 'Custom echo.', on: true }] },
    engineOptions: {
      text: texts('Wisp, check it.', 'Custom echo.', 'Real follow up.'),
      synth: (line: string) => Buffer.from(`RIFF-spin-${line}`),
    },
  });
  await until(() => echoRig.r.engine.synthesized.includes('Custom echo.'), 'single custom cue synthesized');
  const echoShared = openSharedSound({ home: echoRig.r.home });
  t.after(() => echoShared.close());
  echoShared.join({ down: () => {}, ended: () => {} }, id => id !== PAGE_HOLDER).room(1);
  await until(() => echoSpy.state.peers === 1, 'echoRig received room(1)');
  echoRig.r.t += 5000;
  echoRig.r.turn(); // "Wisp, check it." -> plays "Custom echo."
  assert.match(await wait(echoRig.r.home), /^Heard: "Wisp, check it\."$/m);
  await quietForCue(echoRig.r);
  await until(() => echoRig.r.player.spinners.length === 1 && echoRig.r.player.spinners[0].ended, 'custom cue played');
  // Wait for STT to consume "Custom echo." before advancing r.t past the window, or the async
  // transcribe callback can read the later clock and miss the 4 s recentCueEcho window (GRIM-412).
  const callsBeforeEcho = echoRig.r.engine.calls;
  echoRig.r.t += 1600; // past 1.5 s echoHoldMs, still within 4 s clock() window
  echoRig.r.turn(); // "Custom echo." -> must be dropped as recentCueEcho!
  await until(() => echoRig.r.engine.calls > callsBeforeEcho, 'custom echo transcribed within 4 s window');
  echoRig.r.t += 5000;
  echoRig.r.turn(); // "Real follow up." -> delivered directly, proving "Custom echo." was dropped
  const afterEcho = await wait(echoRig.r.home);
  assert.doesNotMatch(afterEcho, /Custom echo\./, 'C13: custom cue heard back within 4 s is dropped');
  assert.match(afterEcho, /^Heard: "Real follow up\."$/m);

  // 4) C14 & C15: toggle nameGatedCues OFF and proactiveGroup ON, reload -> a cue for every turn + `room: group proactive`.
  const cur = readSettings(r.home);
  writeFileSync(settingsPath(r.home), JSON.stringify({ ...cur, nameGatedCues: false, proactiveGroup: true }));
  assert.equal(await reloadMic(r.home), true);
  r.t += 5000;
  r.turn();
  const out4 = await wait(r.home);
  assert.match(out4, /^room: group proactive$/m);
  assert.match(out4, /^Heard: "One sec\."$/m);
  await quietForCue(r);
  assert.equal(r.player.spinners.length, 2, 'C14: with nameGatedCues OFF an unaddressed turn gets a cue');

  // 5) C10 & C15: reset room(0) -> back to 1-on-1 (omits `room:` line).
  phoneView.room(0);
  await until(() => mainSpy.state.peers === 0, 'listener received room(0)');
  r.t += 5000;
  r.turn();
  const out5 = await wait(r.home);
  assert.doesNotMatch(out5, /^room: /m, 'C15: 1-on-1 room omits room: line');
  assert.match(out5, /^Heard: "Unaddressed after toggle off\."$/m);

  // 6) C10 & C13: a phone of the person at the computer, which the service does not count, stays 1-on-1; an unaddressed phone of another in group mode suppresses pre- and post-STT cues.
  const phoneSpy = spyRoom();
  const ownerRig = await pageRig(t, {
    source: phoneSpy.source,
    settings: { cues: ['One sec.'], customCues: [] },
    engineOptions: { text: texts('Owner phone line.', 'Guest banter line.') },
  });
  await until(() => ownerRig.r.engine.spun === 1, 'ownerRig cue synthesized');
  const ownerTag = '[voice from Kit on "Pixel"]';
  ownerRig.s.send('u', numberOf(0));
  const tone = (amp: number) => {
    const b = Buffer.alloc(960);
    for (let i = 0; i < 480; i++) b.writeInt16LE(i % 2 ? amp : -amp, i * 2);
    return b;
  };
  ownerRig.s.send('o', Buffer.concat([numberOf(7), Buffer.from(ownerTag)]));
  for (const [amp, n] of [[1000, 34], [3163, 15], [1000, 15]]) {
    for (let i = 0; i < n; i++) {
      ownerRig.s.send('s', Buffer.concat([numberOf(7), tone(amp)]));
      ownerRig.r.t += 30;
    }
  }
  const ownerOut = await wait(ownerRig.r.home);
  assert.match(ownerOut, /^from \[voice from Kit on "Pixel"\]$/m);
  assert.doesNotMatch(ownerOut, /^room: /m, 'C10: their own phone stays 1-on-1');

  const phoneQuiet = async (n: number) => {
    for (let i = 0; i < 75; i++) {
      ownerRig.s.send('s', Buffer.concat([numberOf(n), tone(1000)]));
      ownerRig.r.t += 30;
    }
    await ownerRig.s.heard();
  };
  await phoneQuiet(7);
  const beforeGuestSpinners = ownerRig.r.player.spinners.length;
  assert.equal(beforeGuestSpinners, 1, 'the owner\'s own turn gets its cue');
  ownerRig.s.send('u', numberOf(1));
  await until(() => phoneSpy.state.peers === 1, 'ownerRig received room(1)');
  ownerRig.s.send('o', Buffer.concat([numberOf(8), Buffer.from(TAG)]));
  for (const [amp, n] of [[1000, 34], [3163, 15], [1000, 15]]) {
    for (let i = 0; i < n; i++) {
      ownerRig.s.send('s', Buffer.concat([numberOf(8), tone(amp)]));
      ownerRig.r.t += 30;
    }
  }
  const guestOut = await wait(ownerRig.r.home);
  assert.match(guestOut, /^room: group$/m);
  assert.match(guestOut, /^Heard: "Guest banter line\."$/m);
  await phoneQuiet(8);
  assert.equal(ownerRig.r.player.spinners.length, beforeGuestSpinners, 'C13: an unaddressed turn on a phone suppresses pre- and post-STT cues');

  // 7) C15: notice-only delivery (rename) in a group room omits `room: group`.
  const curName = readSettings(r.home);
  phoneView.room(1);
  await until(() => mainSpy.state.peers === 1, 'listener received room(1) for notice-only check');
  writeFileSync(settingsPath(r.home), JSON.stringify({ ...curName, name: 'Nova', preset: 'quiet', cues: [], customCues: [] }));
  const noticeWait = wait(r.home);
  assert.equal(await reloadMic(r.home), true);
  const noticeOut = await noticeWait;
  assert.match(noticeOut, /^name Nova$/m);
  assert.doesNotMatch(noticeOut, /^room: /m, 'C15: notice-only delivery omits room: group');

  // 8) C14: reload to preset: 'quiet' (cues: []) yields zero cues on addressed turn.
  const beforeQuiet = r.player.spinners.length;
  r.t += 5000;
  r.turn();
  assert.match(await wait(r.home), /^Heard: "Back to solo room\."$/m);
  await quietForCue(r);
  assert.equal(r.player.spinners.length, beforeQuiet, 'C14: quiet preset plays zero cues');
});

test('group mode handles cut-over before STT settle, 3-chunk chainNamed persistence, and real barge-in', async t => {
  const { openSharedSound, PAGE_HOLDER } = await import('../brigade/service/phone-sound.ts');

  // (a) Cut-over before chunk-1 STT settles: chunk-1 addressed Wisp -> plays 1 cue when STT resolves.
  const cutSpy = spyRoom();
  let resolveStt: (text: string) => void;
  const cutRig = await pageRig(t, {
    source: cutSpy.source,
    settings: { cues: ['One sec.'], customCues: [] },
    knobs: { maxTurnMs: 600, softTurnMs: 500 },
    engineOptions: { text: () => new Promise(res => { resolveStt = res; }) },
  });
  await until(() => cutRig.r.engine.spun === 1, 'cue synthesized');
  const cutShared = openSharedSound({ home: cutRig.r.home });
  t.after(() => cutShared.close());
  cutShared.join({ down: () => {}, ended: () => {} }, id => id !== PAGE_HOLDER).room(1);
  await until(() => cutSpy.state.peers === 1, 'cutRig received room(1)');
  cutRig.r.push(1000, 34);
  cutRig.r.push(3163, 21); // triggers cut=true
  cutRig.r.push(1000, 20); // triggers cut-over while STT is still pending
  await until(() => cutRig.r.engine.calls === 1, 'the engine is asked for chunk 1');
  assert.equal(await cli(cutRig.r.home, 'ping'), 'alive\n');
  await quietForCue(cutRig.r);
  assert.equal(cutRig.r.player.spinners.length, 0, 'no pre-STT cue on cut-over');
  resolveStt!('Wisp, check the deploy.');
  assert.match(await wait(cutRig.r.home), /^Heard: "Wisp, check the deploy\."$/m);
  await quietForCue(cutRig.r);
  await until(() => cutRig.r.player.spinners.length === 1, 'plays 1 post-STT cue after cut-over settles');

  // (b) 3-chunk cut turn: chunk 1 addresses Wisp, chunks 2 & 3 do not -> chainNamed persists across chunk 2 and plays 1 cue at end.
  const multiSpy = spyRoom();
  let chunkCalls = 0;
  const multiTexts = ['Wisp, start a long task', 'through all the files and', 'tell me what fails.'];
  const multiRig = await pageRig(t, {
    source: multiSpy.source,
    settings: { cues: ['One sec.'], customCues: [] },
    knobs: { maxTurnMs: 600, softTurnMs: 500 },
    engineOptions: { text: () => multiTexts[chunkCalls++] ?? '' },
  });
  await until(() => multiRig.r.engine.spun === 1, 'multiRig cue synthesized');
  const multiShared = openSharedSound({ home: multiRig.r.home });
  t.after(() => multiShared.close());
  multiShared.join({ down: () => {}, ended: () => {} }, id => id !== PAGE_HOLDER).room(1);
  await until(() => multiSpy.state.peers === 1, 'multiRig received room(1)');
  multiRig.r.push(1000, 34);
  multiRig.r.push(3163, 21); // chunk 1 (cut=true): "Wisp, start a long task"
  await written(multiRig.r, 1);
  assert.equal(multiRig.r.player.spinners.length, 0, 'no cue while chunk 1 is still cut');
  multiRig.r.push(3163, 21); // chunk 2 (cut=true): "through all the files and"
  await written(multiRig.r, 2);
  assert.equal(multiRig.r.player.spinners.length, 0, 'no cue while chunk 2 is still cut');
  multiRig.r.push(3163, 10);
  multiRig.r.push(1000, 20); // chunk 3 (cut=false): "tell me what fails."
  const multiOut = await wait(multiRig.r.home);
  await quietForCue(multiRig.r);
  await until(() => multiRig.r.player.spinners.length === 1, 'C13: 3-chunk cut turn retains chainNamed and plays 1 cue at end');
  assert.match(multiOut, /Wisp, start a long task/);
  assert.match(multiOut, /tell me what fails\./);

  // (b2) GRIM-676: a talk in two cut parts, both texts after its end. Chunk 1 addresses Wisp, chunk 2 does not -> 1 cue.
  const lateSpy = spyRoom();
  const answers: ((text: string) => void)[] = [];
  const lateRig = await pageRig(t, {
    source: lateSpy.source,
    settings: { cues: ['One sec.'], customCues: [] },
    knobs: { maxTurnMs: 600, softTurnMs: 500 },
    engineOptions: { text: () => new Promise(res => answers.push(res)) },
  });
  await until(() => lateRig.r.engine.spun === 1, 'lateRig cue synthesized');
  const lateShared = openSharedSound({ home: lateRig.r.home });
  t.after(() => lateShared.close());
  lateShared.join({ down: () => {}, ended: () => {} }, id => id !== PAGE_HOLDER).room(1);
  await until(() => lateSpy.state.peers === 1, 'lateRig received room(1)');
  lateRig.r.push(1000, 34);
  lateRig.r.push(3163, 21); // chunk 1 (cut=true)
  await until(() => answers.length === 1, 'the engine is asked for chunk 1');
  lateRig.r.push(3163, 10); // chunk 2 (cut=true, at the first quiet)
  lateRig.r.push(1000, 20); // cut-over while both are pending
  await until(() => answers.length === 2, 'the engine is asked for chunk 2');
  answers[0]('Wisp, check the deploy.');
  answers[1]('Tell me what fails.');
  assert.match(await wait(lateRig.r.home), /^Heard: "Wisp, check the deploy\. Tell me what fails\."$/m);
  await quietForCue(lateRig.r);
  await until(() => lateRig.r.player.spinners.length === 1, 'plays 1 cue once both texts are in');

  // (c) Real barge-in (> bargeMs over playing reply) in group mode skips post-STT cue.
  const bargeSpy = spyRoom();
  const bargeRig = await pageRig(t, {
    source: bargeSpy.source,
    settings: { cues: ['One sec.'], customCues: [] },
    engineOptions: { text: texts('Wisp, stop talking.') },
  });
  await until(() => bargeRig.r.engine.spun === 1, 'cue synthesized');
  const bargeShared = openSharedSound({ home: bargeRig.r.home });
  t.after(() => bargeShared.close());
  bargeShared.join({ down: () => {}, ended: () => {} }, id => id !== PAGE_HOLDER).room(1);
  await until(() => bargeSpy.state.peers === 1, 'bargeRig received room(1)');
  const sayP = say(readChannel(bargeRig.r.home), 'Here is a long reply.');
  await until(() => bargeRig.r.player.plays.length === 1, 'reply playing');
  bargeRig.r.push(3163, 15); // > bargeMs
  bargeRig.r.push(1000, 15);
  const bargeOut = await wait(bargeRig.r.home);
  assert.match(bargeOut, /^interrupted heard (?:nothing|".*")$/m);
  assert.match(bargeOut, /^Heard \(after reply\): "Wisp, stop talking\."$/m);
  await quietForCue(bargeRig.r);
  assert.equal(bargeRig.r.player.spinners.length, 0, 'C13: real barge-in skips post-STT cue');
  await sayP;
});
