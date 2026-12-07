// Tests of the listener's side of the PC page's mic (docs/spec/0044-incantation-hears-through-the-page.md,
// S4, S5 and S8.1; claims 1 and 13 (the listener's half), 3, 4, 5 and 9), with the test as the Brigade
// service on the pipe and a fake page behind it. Tones and silence only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { once } from 'node:events';
import { ask, main, pickSource, readChannel, say } from '../skills/incantation/scripts/listen.mjs';
import { KNOBS } from '../skills/incantation/scripts/gate.mjs';
import { liftWav } from '../skills/incantation/scripts/dip.mjs';
import { messageOf, micPath, openPhonePipe, phonePath, readMessages } from '../skills/incantation/scripts/phone.mjs';
import { levelsPath, readSettings } from '../skills/incantation/scripts/lib.mjs';
import { rig, texts, wait, tick, until } from './incantation-listen-fixture.mjs';

const TAG = '[voice from Ana on "Kitchen"]';

// The page sends frames of 20 ms: 320 samples, 640 bytes.
const frame = amp => {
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

/** The test as the service, joined with run/phone's token. */
async function service(home) {
  const given = JSON.parse(readFileSync(phonePath(home), 'utf8'));
  const socket = connect(given.pipe);
  socket.on('error', () => {});
  await once(socket, 'connect');
  const s = { socket, given, wavs: [], stops: [], mutes: [], drops: [], refusals: [], accepts: [], closed: false, answer: 'p' };
  socket.once('close', () => (s.closed = true));
  readMessages(
    socket,
    (type, body) => {
      if (type === 'w') {
        s.wavs.push({ id: body.readUInt32BE(0), wav: body.subarray(4) });
        if (s.answer) socket.write(messageOf(s.answer, body.subarray(0, 4)));
      }
      if (type === 'x') s.stops.push(body.readUInt32BE(0));
      if (type === 'm') s.mutes.push({ take: body.readUInt32BE(0), isMuted: body[4] === 1 });
      if (type === 'd') s.drops.push(body.readUInt32BE(0));
      if (type === 'r') s.refusals.push(body.readUInt32BE(0));
      if (type === 'a') s.accepts.push(body.readUInt32BE(0));
    },
    { max: 1 << 24 },
  );
  socket.write(messageOf('k', Buffer.from(given.token, 'hex')));
  s.send = (type, body) => socket.write(messageOf(type, body === undefined ? Buffer.alloc(0) : Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8')));
  return s;
}

/** A listener with the pipe, warmed up, the service joined, and a fake page behind it. */
async function pageRig(t, options = {}) {
  const r = rig({ source: openPhonePipe, ...options });
  t.after(r.cleanup);
  const l = await r.start();
  t.after(() => l.stop());
  assert.match(await wait(r.home), /^ready /m);
  r.push(1000, 34); // the room's level, from ffmpeg
  const s = await service(r.home);
  t.after(() => s.socket.destroy());
  // Each 20 ms frame moves the test's clock 20 ms.
  r.page = (amp, n = 1) => {
    for (let i = 0; i < n; i++) {
      s.send('s', frame(amp));
      r.t += 20;
    }
  };
  r.pageTurn = () => {
    r.page(1000, 50); // the room
    r.page(3163, 23); // voice, 10 dB over it
    r.page(1000, 23); // the end of the turn
  };
  r.status = () => ask(readChannel(r.home), 'status', 1000);
  r.mic = () => (existsSync(micPath(r.home)) ? readFileSync(micPath(r.home), 'utf8') : null);
  return { r, l, s };
}

/** The page takes, and the listener has closed ffmpeg. */
async function takes(r, s) {
  const answered = s.accepts.length;
  s.send('g');
  await until(() => s.accepts.length === answered + 1, 'the service is told the take is taken', 2000);
  await until(() => r.recorder.killed, 'ffmpeg closes when the page takes the mic', 2000);
  await until(() => r.mic() === 'page\n', 'run/mic names the page', 2000);
}

test('S5.4: run/phone says the listener knows the page\'s take', async t => {
  const { s } = await pageRig(t);
  assert.equal(s.given.page, 1);
  assert.match(s.given.token, /^[0-9a-f]{64}$/);
});

test('claim 1: on g ffmpeg closes, the page\'s words come in as the owner\'s own [voice], and the chat\'s lines play on the page', async t => {
  const { r, s } = await pageRig(t);
  await takes(r, s);
  r.pageTurn();
  await tick(150);
  const out = await wait(r.home);
  assert.match(out, /^Heard: "hello there"$/m);
  assert.doesNotMatch(out, /^from /m, 'no speaker line: the page is the PC\'s own mic');
  const spoken = say(readChannel(r.home), 'On it.', 3000);
  await until(() => s.wavs.length === 1, 'the line goes down the pipe', 3000);
  assert.equal(await spoken, 'speaking\n');
  assert.equal(r.player.plays.length, 0, 'nothing plays on the PC\'s player while the page holds the mic');
});

test('S4.3: a turn ffmpeg had open when the page takes ends as a turn, and the page is heard after it', async t => {
  const { r, s } = await pageRig(t);
  r.push(1000, 34);
  r.push(3163, 15); // speaking into ffmpeg, and the page takes mid-turn
  await tick(50);
  await takes(r, s);
  assert.match(await wait(r.home), /^Heard: "hello there"$/m, 'the turn heard so far is a turn');
  r.pageTurn();
  await tick(150);
  assert.match(await wait(r.home), /^Heard: "hello there"$/m, 'the page\'s next turn is heard');
});

test('S5.5: the page\'s frames pass no canceller', async t => {
  const processed = [];
  const aec = { active: true, process: async f => (processed.push(f), f), close() {} };
  const { r, s } = await pageRig(t, { aec });
  const before = processed.length;
  assert.ok(before > 0, 'ffmpeg\'s frames went through the canceller');
  await takes(r, s);
  r.pageTurn();
  await tick(150);
  assert.match(await wait(r.home), /^Heard: "hello there"$/m);
  assert.equal(processed.length, before, 'no page frame went through the canceller');
});

test('S5.5: a page turn that repeats the line it talked over is dropped as its echo, and the next real turn is heard', async t => {
  const { r, s } = await pageRig(t, { engineOptions: { text: texts('hello there', 'Something new.') } });
  await takes(r, s);
  s.answer = null; // the page holds the line, so the turn begins over it
  r.page(1000, 50);
  assert.equal(await say(readChannel(r.home), 'hello there', 3000), 'speaking\n');
  await until(() => s.wavs.length === 1, 'the line is on the page', 2000);
  r.page(3163, 23); // the line heard back through the room
  r.page(1000, 23);
  await tick(150);
  r.page(1000, 200); // past the echo hold
  r.pageTurn();
  await tick(150);
  const out = await wait(r.home);
  assert.match(out, /^Heard[^:]*: "Something new\."$/m);
  assert.doesNotMatch(out, /hello there/, 'the echo of the line is not a turn');
});

test('S5.6: while the page holds the mic each line comes lifted by the dip\'s dB', async t => {
  const dip = { missing: false, down: async () => 0, up() {}, close: async () => {} };
  const { r, s } = await pageRig(t, { dip, engineOptions: { synth: WAV } });
  await takes(r, s);
  r.page(1000, 10);
  assert.equal(await say(readChannel(r.home), 'A lifted line.', 3000), 'speaking\n');
  await until(() => s.wavs.length === 1, 'the line is on the page', 3000);
  assert.deepEqual(s.wavs[0].wav, liftWav(WAV, KNOBS.dipDb));
  assert.notDeepEqual(s.wavs[0].wav, WAV);
});

test('S5.8: the page\'s frames feed the meter', async t => {
  const { r, s } = await pageRig(t);
  await takes(r, s);
  r.page(0, 30);
  await tick(100);
  const quiet = readFileSync(levelsPath(r.home), 'utf8');
  r.page(8000, 30);
  await until(() => readFileSync(levelsPath(r.home), 'utf8').split(' ').slice(1).join(' ') !== quiet.split(' ').slice(1).join(' '), 'the level moves with the page\'s sound', 2000);
});

test('claim 3: the page leaving ends its turn as a turn, and ffmpeg holds the mic again, unmuted, with the band\'s line', async t => {
  const { r, s } = await pageRig(t);
  await takes(r, s);
  r.page(1000, 50);
  r.page(3163, 23); // speaking, and then the page goes mid-turn
  await tick(100);
  s.send('l');
  await until(() => r.recorder.spawned.length === 2, 'ffmpeg opens again', 2000);
  assert.equal(r.mic(), 'page-left\n', 'the band can say the page let go');
  const out = await wait(r.home);
  assert.match(out, /^Heard: "hello there"$/m, 'the turn heard so far is a turn');
  assert.notEqual(await r.status(), 'muted\n', 'not muted: the page and ffmpeg are the same computer\'s mic');
  assert.deepEqual(s.drops, [], 'the service already knows of a leave');
  r.push(1000, 40);
  r.turn();
  await tick(150);
  assert.match(await wait(r.home), /^Heard: "hello there"$/m, 'ffmpeg is heard again');
});

test('claim 3: a line playing on the page when it leaves is failed and stopped there', async t => {
  const { r, s } = await pageRig(t);
  await takes(r, s);
  s.answer = null; // the page holds each line
  r.page(1000, 10);
  assert.equal(await say(readChannel(r.home), 'A long answer.', 3000), 'speaking\n');
  await until(() => s.wavs.length === 1, 'the line is on the page', 2000);
  s.send('l');
  await until(() => s.stops.includes(s.wavs[0].id), 'the page is told to stop the line', 2000);
  await until(() => r.recorder.spawned.length === 2, 'ffmpeg opens again', 2000);
  r.push(1000, 40);
  r.turn();
  await tick(150);
  assert.match(await wait(r.home), /^say-failed$/m, 'the session hears the line failed');
});

test('claim 3: a page that sends nothing for the quiet time is let go with d, and its silence frames keep it held', async t => {
  const { r, s } = await pageRig(t, { knobs: { phoneQuietMs: 300 } });
  await takes(r, s);
  for (let i = 0; i < 6; i++) {
    s.send('s', Buffer.alloc(640)); // the page's own mute sends silence
    await tick(100);
  }
  assert.equal(r.recorder.spawned.length, 1, 'silence keeps the page held');
  await until(() => r.recorder.spawned.length === 2, 'no frame for the quiet time hands the mic back to ffmpeg', 3000);
  await until(() => s.drops.length === 1, 'the service is told', 2000);
  assert.deepEqual(s.drops, [1], 'with the take\'s number');
  assert.equal(await r.status(), 'listening\n');
});

test('claim 3: a service restart (the pipe closing) hands the mic back to ffmpeg, unmuted', async t => {
  const { r, s } = await pageRig(t);
  await takes(r, s);
  s.socket.destroy();
  await until(() => r.recorder.spawned.length === 2, 'ffmpeg opens again', 2000);
  assert.equal(await r.status(), 'listening\n');
  assert.equal(r.mic(), 'page-left\n');
});

test('claims 3 and 5: a mute the person set holds through the take and the hand-back', async t => {
  const { r, s } = await pageRig(t);
  assert.equal(await ask(readChannel(r.home), 'mute', 1000), 'mic-muted\n');
  await takes(r, s);
  assert.equal(await r.status(), 'muted\n', 'the take keeps the mute');
  await until(() => s.mutes.length === 1, 'the service is told the mute holds', 2000);
  assert.deepEqual(s.mutes, [{ take: 1, isMuted: true }]);
  s.send('l');
  await until(() => r.recorder.spawned.length === 2, 'ffmpeg opens again', 2000);
  assert.equal(await r.status(), 'muted\n', 'the hand-back keeps the mute');
});

test('claim 5: mute and unmute words from the page do what they do from ffmpeg', async t => {
  const { r, s } = await pageRig(t, { engineOptions: { text: texts('Mute.', 'Unmute.', 'hello there') } });
  await takes(r, s);
  r.pageTurn(); // "Mute."
  await until(async () => (await r.status()) === 'muted\n', 'the page\'s mute word mutes', 2000);
  r.pageTurn(); // "Unmute."
  await until(async () => (await r.status()) === 'listening\n', 'the page\'s unmute word unmutes: they are the owner\'s words', 2000);
});

test('claim 4: a phone takes the mic from the page; when it leaves the listener mutes; unmute opens ffmpeg, and the page takes it again', async t => {
  const { r, s } = await pageRig(t);
  await takes(r, s);
  s.send('t', TAG);
  await until(() => r.mic() === 'phone\n', 'the phone holds the mic', 2000);
  assert.equal(r.recorder.spawned.length, 1, 'ffmpeg stays closed');
  s.send('g'); // the page may not take it from a phone
  await until(() => s.refusals.length === 1, 'the page\'s take is refused', 2000);
  assert.deepEqual(s.refusals, [3], 'with the number of its take');
  assert.equal(r.mic(), 'phone\n');
  s.send('l');
  await until(async () => (await r.status()) === 'muted\n', 'the phone leaving mutes', 2000);
  assert.equal(r.mic(), 'left\n');
  s.send('g'); // nor while the phone's mute holds and ffmpeg is closed
  await until(() => s.refusals.length === 2, 'refused again', 2000);
  assert.equal(await ask(readChannel(r.home), 'unmute', 1000), 'mic-unmuted\n');
  await until(() => r.recorder.spawned.length === 2, 'unmute opens ffmpeg', 2000);
  assert.equal(r.mic(), null, 'micFrom reads pc');
  // no sound pushed: the reopened ffmpeg need not prove itself again (S4.1 is checked once)
  const kills = r.recorder.signals.length;
  s.send('g');
  await until(() => r.mic() === 'page\n', 'run/mic names the page', 2000);
  await until(() => r.recorder.signals.length === kills + 1, 'the page takes the mic from the reopened ffmpeg, which closes', 2000);
  assert.deepEqual(s.accepts, [1, 3], 'each take is answered with its number; the refused ones used none');
});

test('claim 13: with pageMic off the listener refuses g, and ffmpeg keeps the mic', async t => {
  const { r, s } = await pageRig(t, { settings: { pageMic: false } });
  s.send('g');
  await until(() => s.refusals.length === 1, 'the take is refused', 2000);
  assert.deepEqual(s.refusals, [1]);
  await tick(100);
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
  await until(() => s.refusals.length === 1, 'the take is refused', 2000);
  assert.equal(r.recorder.killed, false, 'ffmpeg keeps the mic');
  r.push(0, 120); // only silence: the listener ends with `mic`, as before
  assert.equal(await l.done, 'mic');
});

test('S5.3: a refused g is no take: the phone that holds the mic keeps its take number', async t => {
  const { r, s } = await pageRig(t, { knobs: { phoneQuietMs: 300 } });
  s.send('t', TAG);
  await until(() => r.mic() === 'phone\n', 'the phone holds the mic', 2000);
  assert.equal(await ask(readChannel(r.home), 'mute', 1000), 'mic-muted\n');
  await until(() => s.mutes.length === 1, 'the service is told the mute holds over the phone', 2000);
  s.send('g');
  await until(() => s.refusals.length === 1, 'refused', 2000);
  assert.deepEqual(s.refusals, [2], 'r names the number the take would have had');
  assert.deepEqual(s.accepts, [], 'a refused take is answered only with r');
  assert.equal(await ask(readChannel(r.home), 'unmute', 1000), 'mic-unmuted\n');
  await until(() => s.mutes.length === 2, 'the unmute is told: the refusal kept what the service knew', 2000);
  assert.deepEqual(s.mutes, [{ take: 1, isMuted: true }, { take: 1, isMuted: false }]);
  await until(() => s.drops.length === 1, 'the phone goes quiet and is dropped', 3000);
  assert.deepEqual(s.drops, [1], 'd still names the phone\'s own take');
});

test('S5.3: a g with a body closes the pipe, and takes nothing', async t => {
  const { r, s } = await pageRig(t);
  s.send('g', 'x');
  await until(() => s.closed, 'the listener drops the client', 2000);
  await tick(100);
  assert.equal(r.recorder.killed, false);
});

test('claim 9: the listener opens the pipe on Windows, macOS and Linux, but not for a listener another app holds', () => {
  // The choice reads no platform at all; the pipe's own tests run on each OS CI runs, a Unix socket off Windows.
  assert.equal(pickSource({ holder: null }), openPhonePipe);
  assert.equal(pickSource({ holder: {} }), null);
  assert.equal(pickSource({ holder: {}, given: openPhonePipe }), null, 'not even when given one');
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
  await until(() => r.recorder.killed, 'the page takes the mic', 2000);
});

test('claim 13: page-mic-off and page-mic-on write the setting, with no listener running', async t => {
  const r = rig();
  t.after(r.cleanup);
  const run = async verb => {
    const out = [];
    const write = process.stdout.write;
    process.stdout.write = (text, ...rest) => (typeof text === 'string' ? (out.push(text), true) : write.call(process.stdout, text, ...rest));
    try {
      await main(['node', 'listen.mjs', verb], r.home);
    } finally {
      process.stdout.write = write;
    }
    return out.join('');
  };
  assert.equal(await run('page-mic-off'), 'page-mic-off\n');
  assert.equal(readSettings(r.home).pageMic, false);
  assert.equal(await run('page-mic-on'), 'page-mic-on\n');
  assert.equal(readSettings(r.home).pageMic, true);
});
