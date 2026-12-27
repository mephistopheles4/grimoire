// Serves the Incantation phone page from this checkout's code, for a live try on a phone at a USB cable, apart from
// the installed Brigade service, voice and phone room. The room listens on 127.0.0.1 alone, on a port, in a home folder and
// with a certificate of its own. A stand-in hears the phone by loudness alone: it keeps no sound, sends none on, and
// answers what it hears with a short tune. It prints when the phone's mic opens and closes.
//
//   node scripts/try-phone-room.mts [port]
//
// It prints the two things to do. The browser warns of the certificate, which is made at each start; go on past it.
// Ctrl+C ends the room and removes its folder.

import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { loadBrigadeDeps } from '../brigade/service/deps.ts';
import { ADDRESS, CODE, roomOptions } from '../brigade/service/phone-kit.mts';
import { messageOf } from '../brigade/service/phone-sound.ts';
import { shortTmp } from '../brigade/service/wait.mts';
import { openRoom } from '../brigade/voice/room.ts';
import type { Line } from '../brigade/voice/browser.ts';
import type { RoomVoice } from '../brigade/voice/room.ts';

const port = Number(process.argv[2] ?? 47713);
if (process.argv.length > 3 || !Number.isInteger(port) || port < 1024 || port > 65_535) {
  console.error('Refused: try-phone-room takes one port, from 1024 to 65535, or nothing.\nNEXT: Run node scripts/try-phone-room.mts.');
  process.exit(2);
}

const folder = realpathSync.native(mkdtempSync(join(shortTmp(), 'gpr-')));
const home = join(folder, 'home');
mkdirSync(home);
const pipe = process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-phone-${randomBytes(16).toString('hex')}` : join(folder, 'p');
const said = (what: string) => console.log(`${new Date().toLocaleTimeString('en-GB')}  ${what}`);

// --- the stand-in for the listener ---

const RATE = 16_000;
/** Louder than this is a voice, and this long without one ends what was said. */
const LOUD = 0.02;
const PAUSE_MS = 1200;
const THINKING_MS = 3000;
const TUNE_S = 6;

/** Six seconds of soft notes, as a WAV: a reply is worth hearing out while another app is in front. */
function tune(): Buffer {
  const notes = [262, 330, 392, 330, 440, 392, 330, 294, 262, 330, 392, 262];
  const data = Buffer.alloc(RATE * TUNE_S * 2);
  const each = (RATE * TUNE_S) / notes.length;
  for (let i = 0; i < RATE * TUNE_S; i++) {
    const along = (i % each) / each;
    data.writeInt16LE(Math.round(6000 * Math.sin(Math.PI * along) * Math.sin((2 * Math.PI * notes[Math.floor(i / each)]! * i) / RATE)), i * 2);
  }
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(RATE * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

let word = 'listening';
let digits = '0'.repeat(24);
let heardAt = 0;
let count = 0;
const lines: Line[] = [{ from: 'chat', who: 'Pip', text: 'Say something, and I answer with a tune.' }];
let down: (message: Buffer) => void = () => {};

function answers() {
  word = 'thinking';
  setTimeout(() => {
    word = 'speaking';
    lines.push({ from: 'chat', who: 'Pip', text: `That was number ${++count}. Here is a tune.` });
    const line = Buffer.alloc(4);
    line.writeUInt32BE(count);
    down(messageOf('w', Buffer.concat([line, tune()])));
    setTimeout(() => (word = 'listening'), TUNE_S * 1000);
  }, THINKING_MS);
}
function hears(samples: Buffer) {
  let sum = 0;
  for (let i = 0; i + 1 < samples.length; i += 2) sum += (samples.readInt16LE(i) / 32_768) ** 2;
  const level = Math.sqrt(sum / (samples.length / 2));
  digits = digits.slice(1) + Math.min(8, Math.round(level * 40));
  if (level > LOUD && (word === 'listening' || word === 'hearing')) {
    if (word === 'listening') said('heard a voice');
    word = 'hearing';
    heardAt = Date.now();
  } else if (word === 'hearing' && Date.now() - heardAt > PAUSE_MS) answers();
}

const listener = createServer(socket => {
  let held = Buffer.alloc(0);
  down = message => void socket.write(message);
  socket.on('error', () => {});
  socket.on('data', chunk => {
    held = Buffer.concat([held, chunk]);
    while (held.length >= 5 && held.length >= 5 + held.readUInt32BE(1)) {
      const [type, body] = [String.fromCharCode(held[0]!), held.subarray(5, 5 + held.readUInt32BE(1))];
      held = held.subarray(5 + body.length);
      if (type === 'o') said('the phone is heard');
      if (type === 'c') said('the phone is not heard any more');
      if (type === 's') hears(body.subarray(4));
    }
  });
});
await new Promise<void>(done => listener.listen(pipe, done));

// --- the room ---

const { dir, ws } = await loadBrigadeDeps();
const room = openRoom({
  ws, depsDir: dir, home, folder, port,
  at: () => ({ pipe, token: Buffer.alloc(32), page: false, room: false }),
  voice: () => ({
    isOn: () => true, view: () => ({ mic: { stamp: 1, word, digits, voice: 'on' }, said: [], lines }),
    stop: async () => said('Stop voice was pressed; this room stays on'),
    settings: async () => ({ refused: 'This try has no settings.\nNEXT: Change them on the page of your own Incantation.' }), chats: async () => ({ data: { chats: [], canJoin: [] } }),
  }) as unknown as RoomVoice,
  app: 'codex',
  chatName: () => 'Pip',
  changed: () => {},
  failed: said,
  phone: roomOptions,
});
const end = async (code: number) => {
  await room.close();
  rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  process.exit(code);
};
process.on('SIGINT', () => void end(0));
process.on('SIGTERM', () => void end(0));

const opened = await room.multiplayer({ isOn: true });
if ('refused' in opened || !opened.isOn) {
  console.error(`Refused: the room did not open on port ${port}.\nNEXT: Run it again with another port, as in node scripts/try-phone-room.mts ${port + 1}.`);
  await end(1);
}
console.log(`1. With the phone at its cable, run: adb reverse tcp:${port} tcp:${port}`);
console.log(`2. In Chrome on the phone open https://${ADDRESS}:${port}/, go on past the warning, and join with any name and the code ${CODE}.`);
console.log('Ctrl+C ends it.');
