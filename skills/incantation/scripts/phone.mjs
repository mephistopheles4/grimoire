// The listener's end of the phone pipe (docs/spec/0034-incantation-from-a-phone.md, S8.2 and S8.3),
// which also carries the PC's own Incantation page (docs/spec/0044-incantation-hears-through-the-page.md,
// S5.3). Node built-ins only.
//
// The Brigade service brings a phone's sound here and takes this listener's lines to the phone. The
// listener makes the pipe at its start, with a name and a 256-bit token that are new each time, and
// writes both to `run/phone`, with `"page": 1` to say it knows the page's take, and deletes the file when it ends. The service reads that file, joins the
// pipe and sends the token first. Nothing is written to a client before its token matches, and one
// whose first message is not the token, or that sends nothing in time, is dropped.
//
// Each message is a type byte, a 4-byte length (big-endian) and its bytes:
//   up, service to listener     k token (32 bytes), t take (the tag of S9.1), g the PC's page takes
//                               (no body: its words are the owner's own, so no tag can stand for it),
//                               n new tag (the holder's, after its mark changed; never a take), s samples
//                               (16 kHz mono 16-bit), l leave, p played and f failed (4-byte line id)
//   down, listener to service   w wav (4-byte line id, then the WAV), x stop (4-byte line id),
//                               m muted (4-byte take, then 1 when the person's mute at the PC holds
//                               over the phone, 0 when it no longer does), d dropped (4-byte take: the
//                               phone or page was let go after the quiet time), a taken (4-byte take:
//                               the page holds the mic), r refused (4-byte take: the number the page's
//                               take would have had; whoever held the mic keeps it)
// A take, `t` or a `g` that is not refused, is counted on each client from 1; `m` and `d` name the take they are about, so the service
// ignores one that crossed a newer take on the pipe. Every `g` is answered with `a` or `r`; the service sends no page
// `s` and no later take until the answer arrives, so it counts a `g` only once it knows. The service counts each take as not muted, and `m`
// goes only when that changes.
//
// It keeps no sound, word or tag in a file. Only the newest authenticated client is heard.

import { randomBytes, timingSafeEqual } from 'node:crypto';
import { rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { runDir, writeWhole } from './lib.mjs';

/** Where the pipe's name and token are, while the listener runs. */
export const phonePath = home => join(runDir(home), 'phone');
/**
 * One word for the band while the recorder is not the one heard, or has just come back: `phone` (a phone holds it),
 * `left` (the phone left, and the PC's mic stays closed until the person unmutes it at the PC), `page` (the PC's own
 * page holds it) or `page-left` (the page let go, and the recorder holds it again). No file: the recorder holds it.
 */
export const micPath = home => join(runDir(home), 'mic');

/** How long past a line's own length the phone may take to say it played. */
export const LINE_MARGIN_MS = 10_000;
/** A WAV's length in ms from its header, or a minute when it has none to read. */
export const lineMs = wav => {
  const byteRate = wav.length >= 44 && wav.toString('latin1', 0, 4) === 'RIFF' ? wav.readUInt32LE(28) : 0;
  return byteRate > 0 ? Math.ceil(((wav.length - 44) / byteRate) * 1000) : 60_000;
};

/** The largest message the listener takes: one frame of samples is 3200 bytes, a tag far less. */
export const MAX_UP = 64 * 1024;
/** What a tag from the service must be (S9.1): the names hold letters, digits, spaces and hyphens only. */
export const TAG = /^\[voice from [\p{L}\p{N} -]{1,32} on "[\p{L}\p{N} -]{1,32}"\]$/u;

/** One message on the pipe. */
export const messageOf = (type, body = Buffer.alloc(0)) => {
  const head = Buffer.alloc(5);
  head.write(type, 0, 'latin1');
  head.writeUInt32BE(body.length, 1);
  return Buffer.concat([head, body]);
};
const idOf = id => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(id >>> 0);
  return b;
};

/** Reads messages off a stream, each at most `max` bytes, read from its header and refused before it is read. */
export function readMessages(socket, take, { max = MAX_UP, refused = () => socket.destroy() } = {}) {
  let held = Buffer.alloc(0);
  socket.on('data', chunk => {
    held = held.length ? Buffer.concat([held, chunk]) : chunk;
    while (held.length >= 5) {
      const length = held.readUInt32BE(1);
      if (length > max) return refused();
      if (held.length < 5 + length) return;
      const type = String.fromCharCode(held[0]);
      const body = Buffer.from(held.subarray(5, 5 + length));
      held = held.subarray(5 + length);
      if (take(type, body) === false) return;
    }
  });
}

/** The pipe's address: a named pipe on Windows, a socket in the run folder elsewhere (docs/spec/0044, S8.1). */
const addressOf = (home, platform, hex) => (platform === 'win32' ? `\\\\.\\pipe\\grimoire-phone-${hex}` : join(runDir(home), `phone-${hex.slice(0, 8)}.sock`));

/**
 * Makes the pipe and writes `run/phone`. `on` hears the client that holds it:
 * take(tag), pageTake() (true when taken, and the client is sent `a`; on false it is sent `r`), retag(tag), samples(buffer), leave(), and lost()
 * when it closes. Resolves { play, failAll, muted, dropped, close, isJoined }.
 */
export async function openPhonePipe({ home, platform = process.platform, handshakeMs = 2000, lineMarginMs = LINE_MARGIN_MS, on }) {
  const token = randomBytes(32);
  const address = addressOf(home, platform, randomBytes(16).toString('hex'));
  let client = null;
  let nextId = 1;
  // The takes this client has sent, and whether the service was last told the person's mute holds over the phone.
  let takes = 0;
  let isToldMuted = false;
  const lines = new Map(); // line id -> settle(outcome)
  const settleAll = outcome => {
    for (const settle of lines.values()) settle(outcome);
    lines.clear();
  };

  const server = createServer(socket => {
    socket.on('error', () => {});
    let isAuthed = false;
    const late = setTimeout(() => socket.destroy(), handshakeMs);
    socket.once('close', () => {
      clearTimeout(late);
      if (client !== socket) return;
      client = null;
      settleAll('failed');
      on.lost();
    });
    readMessages(socket, (type, body) => {
      if (!isAuthed) {
        if (type !== 'k' || body.length !== token.length || !timingSafeEqual(body, token)) {
          socket.destroy();
          return false;
        }
        isAuthed = true;
        clearTimeout(late);
        // The newest client is the one heard: a service that restarted joins again.
        const old = client;
        client = socket;
        takes = 0;
        isToldMuted = false;
        if (old) {
          settleAll('failed');
          old.destroy();
          on.lost();
        }
        return;
      }
      if (client !== socket) return false;
      if (type === 's') return void on.samples(body);
      if (type === 't' || type === 'n') {
        const tag = body.toString('utf8');
        if (!TAG.test(tag)) return void socket.destroy();
        if (type === 'n') return void on.retag?.(tag);
        takes += 1;
        isToldMuted = false;
        return void on.take(tag);
      }
      // The PC's page (docs/spec/0044, S5.3): no body, so nothing in it can name a speaker.
      if (type === 'g') {
        if (body.length !== 0) return void socket.destroy();
        // A refused take does not count: the holder before it keeps its number, and `r` names the one this would have had.
        const wasToldMuted = isToldMuted;
        takes += 1;
        isToldMuted = false;
        // Every `g` is answered, `a` taken or `r` refused, so the service numbers it only once it knows (amendment 2).
        if (on.pageTake?.() === true) return void socket.write(messageOf('a', idOf(takes)));
        takes -= 1;
        isToldMuted = wasToldMuted;
        socket.write(messageOf('r', idOf(takes + 1)));
        return;
      }
      if (type === 'l') return void on.leave();
      if ((type === 'p' || type === 'f') && body.length === 4) {
        const id = body.readUInt32BE(0);
        lines.get(id)?.(type === 'p' ? 'ended' : 'failed');
        lines.delete(id);
        return;
      }
      socket.destroy();
      return false;
    });
  });
  server.on('error', () => {});
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(address, resolve);
  });
  writeWhole(phonePath(home), JSON.stringify({ pipe: address, token: token.toString('hex'), page: 1 }));

  return {
    isJoined: () => client !== null,
    /** One line to the phone: { done, stop }, as the listener's own player gives, or null with no service joined. */
    play(wav) {
      if (!client || !Buffer.isBuffer(wav)) return null;
      const id = nextId++;
      const to = client;
      let settle;
      // A phone that never answers does not hold the voice: past the line's own length and a margin, it failed.
      const late = setTimeout(() => settle('failed'), lineMs(wav) + lineMarginMs);
      const done = new Promise(resolve => {
        settle = outcome => {
          clearTimeout(late);
          lines.delete(id);
          resolve(outcome);
        };
      });
      lines.set(id, settle);
      to.write(messageOf('w', Buffer.concat([idOf(id), wav])));
      return {
        done,
        stop() {
          if (!lines.has(id)) return;
          if (!to.destroyed) to.write(messageOf('x', idOf(id)));
          settle('killed');
        },
      };
    },
    /** Every line still playing over the pipe is stopped there and fails: the holder let go (docs/spec/0044, S4.5). */
    failAll() {
      for (const [id, settle] of [...lines]) {
        if (client && !client.destroyed) client.write(messageOf('x', idOf(id)));
        settle('failed');
      }
    },
    /** Tells the service whether the person's mute at the PC holds over the phone that holds the mic, when that changed. */
    muted(isMuted) {
      if (!client || takes === 0 || isMuted === isToldMuted) return;
      isToldMuted = isMuted;
      client.write(messageOf('m', Buffer.concat([idOf(takes), Buffer.from([isMuted ? 1 : 0])])));
    },
    /** Tells the service that the phone of the last take was let go after the quiet time. */
    dropped() {
      if (!client || takes === 0) return;
      isToldMuted = false;
      client.write(messageOf('d', idOf(takes)));
    },
    close() {
      settleAll('failed');
      client?.destroy();
      client = null;
      server.close();
      rmSync(phonePath(home), { force: true });
      if (platform !== 'win32') rmSync(address, { force: true });
    },
  };
}
