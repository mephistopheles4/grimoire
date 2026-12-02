// The steady output and the speech detector (docs/spec/0001, S5.8).
//
//   makeStreamPlayer  one ffplay for as long as the output stays the same, fed
//                     silence between lines (docs/spec/0012). A new ffplay per line landed the speaker delay
//                     somewhere new each time (391 to 466 ms), and the echo
//                     canceller leaked the first second of every line while it
//                     found it again. Every sample written is also handed to
//                     `onWrite` at 16 kHz: the canceller's reference.
//   makeSpeech        Silero VAD through sherpa-onnx: is this frame speech? A
//                     keyboard or a click is loud but is not.
//
// Both are optional: with no ffplay the listener keeps its old player, and with
// no model every frame counts as speech, as before.

import { spawn as nodeSpawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { runtimeDir } from './runtime/install.mjs';

export const OUT_RATE = 24_000;

/** Samples of a 16-bit mono WAV, and its rate; null for anything else. */
export function wavSamples(wav) {
  if (!Buffer.isBuffer(wav) || wav.length < 44 || wav.toString('latin1', 0, 4) !== 'RIFF') return null;
  if (wav.readUInt16LE(20) !== 1 || wav.readUInt16LE(22) !== 1 || wav.readUInt16LE(34) !== 16) return null;
  const n = Math.floor((wav.length - 44) / 2);
  const s = new Int16Array(n);
  for (let i = 0; i < n; i++) s[i] = wav.readInt16LE(44 + i * 2);
  return { samples: s, rate: wav.readUInt32LE(24) };
}

/** Linear resampling between any two rates. */
export function resample(samples, from, to) {
  if (from === to) return samples;
  const m = Math.floor((samples.length * to) / from);
  const out = new Int16Array(m);
  for (let j = 0; j < m; j++) {
    const x = (j * from) / to;
    const i = Math.floor(x);
    const a = samples[i] ?? 0;
    const b = samples[i + 1] ?? a;
    out[j] = Math.round(a + (b - a) * (x - i));
  }
  return out;
}

const FFPLAY_STREAM = ['-hide_banner', '-nodisp', '-loglevel', 'quiet', '-stats', '-f', 's16le', '-ar', String(OUT_RATE), '-ch_layout', 'mono', '-i', 'pipe:0'];

// A line of ffplay's -stats: its clock, `nan` until the output first takes
// audio, and the KB of audio waiting to be played. ffplay goes on reading its
// input for seconds after the output stops, so this is the only early sign.
const STATS = /(\S+) +(?:[A-Z]-[A-Z])? *: *\S+ +fd= *\d+ +aq= *(\d+)KB/g;
// A stall: the waiting audio grew by STALL_KB over STALL_MS without falling
// once. While ffplay still opens the output, only after OPEN_MS.
const STALL_KB = 12;
const STALL_MS = 300;
const OPEN_MS = 3000;

/** The session's player. `play(wav)` queues a line and returns { done, stop }
 *  like the old player; `done` resolves 'ended' once the line has been written
 *  and `latencyMs` more have passed, 'killed' on stop, or 'failed' if its
 *  ffplay exited or the output stopped taking audio. The next line, or
 *  `changed()`, then starts a new ffplay. Time comes from `now`, and `tick` is
 *  driven by the caller's timer (or a test). */
export function makeStreamPlayer({ ffplay, cwd, spawn = nodeSpawn, exists = existsSync, now = () => Date.now(), onWrite = () => {}, latencyMs = 400, leadMs = 100, tickMs = 20, timers = true } = {}) {
  if (!ffplay || !exists(ffplay)) return null;
  let child = null;
  let dead = false;
  let down = false; // ffplay is gone, and nothing has asked for a new one yet
  let stale = false; // the output changed since this ffplay started
  const lines = [];
  const t0 = now();
  let written = 0; // samples at OUT_RATE written since t0
  let released = 0; // of those, handed to onWrite as due to play
  const pending = [];
  const finishing = new Set();
  const started = () => finishing.size > 0 || lines[0]?.pos > 0;
  // The line being played will not be heard, so the reference gets silence for it.
  const failStarted = () => {
    for (const l of finishing) l.settle('failed');
    finishing.clear();
    if (lines[0]?.pos > 0) lines.shift().settle('failed');
    for (const p of pending) p.fill(0);
  };
  const gone = c => {
    if (c !== child) return;
    child = null;
    failStarted();
    down = !lines.length;
  };
  // SIGKILL: an ffplay stuck on its output may not act on SIGTERM, and it holds nothing to save.
  const drop = c => {
    try {
      c?.kill('SIGKILL');
    } catch {}
  };
  const watch = c => {
    const from = now();
    let pulled = false;
    let last = 0;
    let base = 0;
    let since = from;
    c.stderr.on('data', d => {
      for (const [, clock, kb] of d.toString('latin1').matchAll(STATS)) {
        const t = now();
        const waiting = Number(kb);
        const first = !pulled && clock !== 'nan';
        if (first) pulled = true;
        if (first || waiting < last) base = waiting;
        if (waiting === base) since = t;
        last = waiting;
        if (c !== child || waiting - base < STALL_KB || t - since < STALL_MS || (!pulled && t - from < OPEN_MS)) continue;
        drop(c);
        gone(c);
      }
    });
  };
  // ffplay starts with the first write, not before. A pumped player's first
  // write comes with the mic's first frame, so ffplay opens the output device
  // that is in use once the mic is open. On macOS, opening a Bluetooth headset's
  // mic switches its output, and an ffplay started before that played nothing.
  const start = () => {
    let c;
    try {
      // `cwd` is the state folder (never the session's folder, where a planted DLL could be found by name).
      c = spawn(ffplay, FFPLAY_STREAM, { shell: false, windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'], ...(cwd ? { cwd } : {}) });
    } catch {
      return gone(child);
    }
    child = c;
    c.on('error', () => gone(c));
    c.on('exit', () => gone(c));
    c.stdin.on('error', () => gone(c));
    watch(c);
    // A later ffplay gets the lead again, as silence, so it too runs ahead of the mic.
    if (written) c.stdin.write(Buffer.alloc(Math.round((leadMs * OUT_RATE) / 1000) * 2));
  };
  // Writes up to `ms` of stream time plus the lead. Driven by the mic (`pump`),
  // the player and the reference share the sound card's clock; the timer is
  // only for a player nobody pumps.
  let micMs = null;
  const tick = () => {
    if (dead) return;
    const at = micMs ?? now() - t0;
    const due = Math.floor(((at + leadMs) * OUT_RATE) / 1000) - written;
    if (due <= 0) return;
    if (stale && !started()) {
      stale = down = false;
      const old = child;
      child = null;
      drop(old);
    }
    if (!child && !down) start();
    const out = new Int16Array(due);
    let k = 0;
    while (k < due && lines.length) {
      const l = lines[0];
      if (stale && !l.pos) break; // it waits for the new ffplay
      const take = Math.min(due - k, l.samples.length - l.pos);
      out.set(l.samples.subarray(l.pos, l.pos + take), k);
      l.pos += take;
      k += take;
      if (l.pos >= l.samples.length) {
        lines.shift();
        // its last sample is heard about latencyMs after its place in the stream
        l.endAt = Math.round(((written + k) * 1000) / OUT_RATE) + latencyMs;
        finishing.add(l);
      }
    }
    written += due;
    child?.stdin.write(Buffer.from(out.buffer, out.byteOffset, out.byteLength));
    // The reference gets each sample when it is due to play, not when it is
    // written ahead: written ahead, it ran the lead's length early.
    pending.push(out);
    const dueRef = Math.floor((at * OUT_RATE) / 1000) - released;
    if (dueRef > 0) {
      const all = pending.length === 1 ? pending[0] : Int16Array.from(pending.flatMap(a => [...a]));
      const give = all.subarray(0, Math.min(dueRef, all.length));
      pending.length = 0;
      if (give.length < all.length) pending.push(all.subarray(give.length));
      released += give.length;
      onWrite(resample(give, OUT_RATE, 16_000));
    }
    for (const l of finishing) if (at >= l.endAt) {
      finishing.delete(l);
      l.settle('ended');
    }
  };
  const timer = timers ? setInterval(tick, tickMs) : null;
  timer?.unref?.();
  return {
    available: true,
    name: ffplay,
    tick,
    /** One mic frame more: the stream advances by exactly its length. */
    pump(frameMs = 30) {
      if (micMs === null) {
        // Carry on where the timer left off; with nothing written yet, the mic's
        // time starts now, and this frame's write puts the lead ahead of it.
        micMs = written ? Math.round((written * 1000) / OUT_RATE) - leadMs : 0;
        clearInterval(timer);
      }
      micMs += frameMs;
      tick();
    },
    play(wav) {
      if (dead) return null;
      const w = wavSamples(wav);
      if (!w) return null;
      let resolve;
      const done = new Promise(r => (resolve = r));
      const line = { samples: resample(w.samples, w.rate, OUT_RATE), pos: 0, settled: false };
      line.settle = outcome => {
        if (line.settled) return;
        line.settled = true;
        resolve(outcome);
      };
      lines.push(line);
      down = false;
      return {
        done,
        stop() {
          const i = lines.indexOf(line);
          if (i >= 0) lines.splice(i, 1);
          finishing.delete(line);
          line.settle('killed');
        },
      };
    },
    /** The default output is another one: a new ffplay before the next line. */
    changed() {
      stale = true;
    },
    /** The output used before the last change is gone: a line still playing there is not heard. */
    lost() {
      if (stale) failStarted();
    },
    close() {
      clearInterval(timer);
      dead = true;
      try {
        child?.stdin.end();
        child?.kill();
      } catch {}
      failStarted();
      for (const l of lines.splice(0)) l.settle('failed');
    },
  };
}

/** `(frame) => boolean` for 16 kHz 16-bit frames, or null when the model or
 *  the addon is missing. */
export function makeSpeech({ home = homedir(), model = join(runtimeDir(home), 'vad', 'silero_vad.onnx'), sherpaDir = join(runtimeDir(home), 'node_modules', 'sherpa-onnx-node'), exists = existsSync, load } = {}) {
  if (!exists(model)) return null;
  let vad;
  try {
    const sherpa = load ? load() : createRequire(import.meta.url)(sherpaDir);
    vad = new sherpa.Vad(
      { sileroVad: { model, threshold: 0.5, minSilenceDuration: 0.3, minSpeechDuration: 0.1, windowSize: 512 }, sampleRate: 16_000, numThreads: 1, provider: 'cpu', debug: false },
      30,
    );
  } catch {
    return null;
  }
  return frame => {
    const n = frame.length / 2;
    const f = new Float32Array(n);
    for (let i = 0; i < n; i++) f[i] = frame.readInt16LE(i * 2) / 32768;
    vad.acceptWaveform(f);
    while (!vad.isEmpty()) vad.pop();
    return vad.isDetected();
  };
}
