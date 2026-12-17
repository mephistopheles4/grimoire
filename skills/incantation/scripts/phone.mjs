// The listener's end of the phone pipe, version 2 (docs/spec/incantation/03-modules.md and
// S8.3, revision 15), which also carries the PC's own Incantation page (incantation C28,
// S5.3). Node built-ins only.
//
// The Brigade service brings each phone's sound here and takes this listener's lines to the phones. The
// listener makes the pipe at its start, with a name and a 256-bit token that are new each time, and
// writes both to `run/phone`, with `"page": 1` and `"pipe_version": 2`, and deletes the file when it ends. The
// service reads that file, joins the pipe and sends the token first, then `v` with its pipe version.
// A listener another app holds (docs/spec/incantation/03-modules.md) writes `run/phone` with `"held": 1` and no token,
// and gives the token to its holder alone, so no service joins its pipe.
// Nothing is written to a client before its token and version match, and one that sends anything else
// first, or nothing in time, is dropped.
//
// Each message is a type byte, a 4-byte length (big-endian) and its body. `n` is a 4-byte number: a
// phone's, given by the service at its `o`, or 0 for the PC's own mic. `id` is a 4-byte line id.
//   up, service to listener     k token (32 bytes), v version (1 byte, 2), o open (n, then the tag of S9.1),
//                               n new tag (n, then the tag), s samples (n, then 16 kHz mono 16-bit; 0 is the
//                               PC's page while it is the PC's mic), c close (n), g the PC's page takes the
//                               PC's mic (no body), l the page lets go of it (no body), p played and f failed (id,
//                               from the PC's page alone)
//   down, listener to service   w wav (id, then the WAV), x stop (id), v level (id, then the gain in dB as a
//                               signed byte and the ramp in ms as 2 bytes, GRIM-429 S6.1), y voice (n, then a frame), a page
//                               taken and r refused (no body), m muted (1 byte: the person's mute at the PC
//                               holds over the page), d dropped (n: that source was let go after the quiet time)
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
 * One word for the band while the recorder is not the one heard, or has just come back: `page` (the PC's own
 * page is the PC's mic) or `page-left` (the page let go, and the recorder is the PC's mic again). No file: the recorder.
 */
export const micPath = home => join(runDir(home), 'mic');
/** Words for the band about the phones' sound (S8.7.2), one a line; `mismatch` when the service's pipe version differs (S8.2). */
export const voicesPath = home => join(runDir(home), 'voices');

/** The pipe's version (S8.2): the listener writes it to `run/phone`, and the service sends its own with `v`. */
export const PIPE_VERSION = 2;
/** How long past a line's own length the page may take to say it played. */
export const LINE_MARGIN_MS = 10_000;
/** A WAV's length in ms from its header, or a minute when it has none to read. */
export const lineMs = wav => {
  const byteRate = wav.length >= 44 && wav.toString('latin1', 0, 4) === 'RIFF' ? wav.readUInt32LE(28) : 0;
  return byteRate > 0 ? Math.ceil(((wav.length - 44) / byteRate) * 1000) : 60_000;
};
/** How long a page or phone takes to start a line after it was sent: the trip and the decode, as an estimate (GRIM-429 S4.2). */
export const PAGE_START_MS = 150;
/** The share of a line played after `ms` of its `lengthMs`, from 0 to 1 (GRIM-429 S4.2); a line of no length has played. */
export const shareOf = (ms, lengthMs) => (lengthMs > 0 ? Math.max(0, Math.min(1, ms / lengthMs)) : 1);

/** The `v` message's body (GRIM-429 S6.1): line `id`, its gain in whole dB (0 its own level, at most -127) and the ramp's ms. */
export const levelOf = (id, db, rampMs) => {
  const body = Buffer.alloc(7);
  body.writeUInt32BE(id >>> 0, 0);
  body.writeInt8(Math.max(-127, Math.min(0, Math.round(Number(db) || 0))), 4);
  body.writeUInt16BE(Math.max(0, Math.min(65_535, Math.round(Number(rampMs) || 0))), 5);
  return messageOf('v', body);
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
/** A 4-byte big-endian number: a line id or a phone's number. */
export const numberOf = n => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n >>> 0);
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

/** The pipe's address: a named pipe on Windows, a socket in the run folder elsewhere (incantation C28). */
const addressOf = (home, platform, hex) => (platform === 'win32' ? `\\\\.\\pipe\\grimoire-phone-${hex}` : join(runDir(home), `phone-${hex.slice(0, 8)}.sock`));

/**
 * Makes the pipe and writes `run/phone`. `on` hears the client:
 *   open(n, tag), retag(n, tag), samples(n, frame) (n 0: the PC's page), close(n), pageTake() (true when taken,
 *   and the client is sent `a`; on false `r`), pageLeave(), lost() when it closes, and mismatch() when a client
 *   gave the token but not this pipe's version.
 * With `held`, `run/phone` holds no token (docs/spec/incantation/03-modules.md): `at` gives it, for the holder alone.
 * Resolves { at, play, send, failAll, muted, dropped, close, isJoined }.
 */
export async function openPhonePipe({ home, platform = process.platform, handshakeMs = 2000, lineMarginMs = LINE_MARGIN_MS, held = false, on, now = Date.now }) {
  const token = randomBytes(32);
  const address = addressOf(home, platform, randomBytes(16).toString('hex'));
  let client = null;
  let nextId = 1;
  // Whether the service was last told the person's mute holds over the page.
  let isToldMuted = false;
  const lines = new Map(); // line id -> settle(outcome), for lines the page plays as the PC's output
  const settleAll = outcome => {
    for (const settle of lines.values()) settle(outcome);
    lines.clear();
  };
  const write = message => {
    if (client && !client.destroyed) client.write(message);
  };

  const server = createServer(socket => {
    socket.on('error', () => {});
    // `token`, then `version`, then the client is heard.
    let step = 'token';
    const late = setTimeout(() => socket.destroy(), handshakeMs);
    socket.once('close', () => {
      clearTimeout(late);
      if (client !== socket) return;
      client = null;
      settleAll('failed');
      on.lost();
    });
    readMessages(socket, (type, body) => {
      if (step === 'token') {
        if (type !== 'k' || body.length !== token.length || !timingSafeEqual(body, token)) {
          socket.destroy();
          return false;
        }
        step = 'version';
        return;
      }
      if (step === 'version') {
        // A service of another pipe version: it gave the token, so it is ours, but it speaks another table (S8.2).
        if (type !== 'v' || body.length !== 1 || body[0] !== PIPE_VERSION) {
          on.mismatch?.();
          socket.destroy();
          return false;
        }
        step = 'heard';
        clearTimeout(late);
        // The newest client is the one heard: a service that restarted joins again.
        const old = client;
        client = socket;
        isToldMuted = false;
        if (old) {
          settleAll('failed');
          old.destroy();
          on.lost();
        }
        return;
      }
      if (client !== socket) return false;
      const n = body.length >= 4 ? body.readUInt32BE(0) : -1;
      if (type === 's') {
        if (n < 0) return void socket.destroy();
        return void on.samples(n, body.subarray(4));
      }
      if (type === 'o' || type === 'n') {
        const tag = body.subarray(4).toString('utf8');
        if (n < 1 || !TAG.test(tag)) return void socket.destroy();
        return void (type === 'o' ? on.open(n, tag) : on.retag?.(n, tag));
      }
      if (type === 'c') {
        if (body.length !== 4 || n < 1) return void socket.destroy();
        return void on.close(n);
      }
      // The PC's page (incantation C28): no body, so nothing in it can name a speaker. Every `g` is answered.
      if (type === 'g') {
        if (body.length !== 0) return void socket.destroy();
        isToldMuted = false;
        socket.write(messageOf(on.pageTake?.() === true ? 'a' : 'r'));
        return;
      }
      if (type === 'l') {
        if (body.length !== 0) return void socket.destroy();
        return void on.pageLeave?.();
      }
      if ((type === 'p' || type === 'f') && body.length === 4) {
        lines.get(n)?.(type === 'p' ? 'ended' : 'failed');
        lines.delete(n);
        return;
      }
      // Room non-mine peer count (incantation C56): 4-byte uint32BE.
      if (type === 'u') {
        if (body.length !== 4) return void socket.destroy();
        return void on.room?.(n);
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
  const at = { pipe: address, token: token.toString('hex'), page: 1, room: 1, pipe_version: PIPE_VERSION };
  writeWhole(phonePath(home), JSON.stringify(held ? { pipe: address, page: 1, room: 1, pipe_version: PIPE_VERSION, held: 1 } : at));

  return {
    /** The pipe's address and token, as `run/phone` has them without `held`. */
    at: () => ({ ...at }),
    isJoined: () => client !== null,
    /** One line for the PC's page to play as the PC's output: { done, stop, played, level }, as the listener's own player gives, or null with no service joined.
     *  `played()` is the share played so far: the time since it was sent, less the page's start, over the line's length (GRIM-429 S4.2). */
    play(wav) {
      if (!client || !Buffer.isBuffer(wav)) return null;
      const id = nextId++;
      const sentAt = now();
      const lengthMs = lineMs(wav);
      let settle;
      // A page that never answers does not hold the voice: past the line's own length and a margin, it failed.
      const late = setTimeout(() => settle('failed'), lineMs(wav) + lineMarginMs);
      const done = new Promise(resolve => {
        settle = outcome => {
          clearTimeout(late);
          lines.delete(id);
          resolve(outcome);
        };
      });
      lines.set(id, settle);
      write(messageOf('w', Buffer.concat([numberOf(id), wav])));
      return {
        done,
        played: () => shareOf(now() - sentAt - PAGE_START_MS, lengthMs),
        level(db, rampMs) {
          if (lines.has(id)) write(levelOf(id, db, rampMs));
        },
        stop() {
          if (!lines.has(id)) return;
          write(messageOf('x', numberOf(id)));
          settle('killed');
        },
      };
    },
    /** PC-only preview line (`z` down-frame): routed strictly to the PC page hearer, never LAN guest phones (incantation C56). */
    playPcOnly(wav) {
      if (!client || !Buffer.isBuffer(wav)) return null;
      const id = nextId++;
      let settle;
      const late = setTimeout(() => settle('failed'), lineMs(wav) + lineMarginMs);
      const done = new Promise(resolve => {
        settle = outcome => {
          clearTimeout(late);
          lines.delete(id);
          resolve(outcome);
        };
      });
      lines.set(id, settle);
      write(messageOf('z', Buffer.concat([numberOf(id), wav])));
      return {
        done,
        stop() {
          if (!lines.has(id)) return;
          write(messageOf('x', numberOf(id)));
          settle('killed');
        },
      };
    },
    /** One line for the phones, while the PC plays it itself (S8.7.1): no answer is waited for. Returns its stop and level, or null with no service joined. */
    send(wav) {
      if (!client || !Buffer.isBuffer(wav)) return null;
      const id = nextId++;
      write(messageOf('w', Buffer.concat([numberOf(id), wav])));
      let isStopped = false;
      return {
        /** The line's level on the phones (GRIM-429 S6.1); a page that does not know `v` plays on at its own. */
        level(db, rampMs) {
          if (!isStopped) write(levelOf(id, db, rampMs));
        },
        stop() {
          if (isStopped) return;
          isStopped = true;
          write(messageOf('x', numberOf(id)));
        },
      };
    },
    /** One frame of a device's voice, `n` 0 for the PC's mic (S8.7.2): the service plays it on every device but `n`. Nothing with no service joined. */
    voice(n, frame) {
      if (!client || !Buffer.isBuffer(frame)) return;
      write(messageOf('y', Buffer.concat([numberOf(n), frame])));
    },
    /** Every line still playing on the page is stopped there and fails: the page let go (incantation C28). */
    failAll() {
      for (const [id, settle] of [...lines]) {
        write(messageOf('x', numberOf(id)));
        settle('failed');
      }
    },
    /** Tells the service whether the person's mute at the PC holds over the PC's page as its mic, when that changed. */
    muted(isMuted) {
      if (!client || isMuted === isToldMuted) return;
      isToldMuted = isMuted;
      write(messageOf('m', Buffer.from([isMuted ? 1 : 0])));
    },
    /** Tells the service that source `n` (0: the PC's page) was let go after the quiet time. */
    dropped(n) {
      write(messageOf('d', numberOf(n)));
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
