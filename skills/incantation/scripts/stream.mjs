// The steady output and the speech detector (docs/spec/incantation/03-modules.md).
//
//   makeStreamPlayer  one ffplay for as long as the output stays the same, fed
//                     silence between lines (incantation C23). A new ffplay per
//                     line landed the speaker delay somewhere new each time (391
//                     to 466 ms), and the echo canceller leaked the first second
//                     of every line while it found it again. Every sample written
//                     is also handed to `onWrite` at 16 kHz: the canceller's
//                     reference.
//   makeOutputWatch   on macOS, tells the player when the default output changes
//   makeOutput        the player, its watcher and the reference, wired together
//   makeSpeech        Silero VAD through sherpa-onnx: is this frame speech? A
//                     keyboard or a click is loud but is not.
//
// The player and the detector are optional: with no ffplay the listener keeps
// its old player, and with no model every frame counts as speech, as before.

import { spawn as nodeSpawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeLoopback, onWords, workerOptions } from './echo.mjs';
import { pythonExe, runtimeDir } from './runtime/install.mjs';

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

// A line of ffplay's -stats, which ends in a carriage return: its clock, `nan`
// until the output first takes audio, and the KB of audio waiting to be played.
// ffplay goes on reading its input for seconds after the output stops, so this
// is the only early sign of it.
const STATS = /^\s*(\S+) .*\baq= *(\d+)KB/;
// A stall: the waiting audio grew by STALL_KB over STALL_MS, with no fall and no
// LEVEL_MS without a rise. The stream is written all the time, so waiting audio
// that stays level is being played: a busy listener writes what it missed in one
// burst, and that burst can wait at one level with no fall ever printed.
const STALL_KB = 12;
const STALL_MS = 300;
const LEVEL_MS = 250;
// Two kinds of level prove nothing. After a gap this long, the readings are old
// ones that a frozen listener reads at one moment. And ffplay reads no more than
// about 104 KB ahead, so from FULL_KB up the waiting audio cannot grow by STALL_KB.
const GAP_MS = 100;
const FULL_KB = 92;
// How long an output may take to open, and a line may stay undecided past its end.
const WAIT_MS = 3000;
// How far past the lead the audio waiting in ffplay may run (GRIM-294). A mic that stalls and then
// hands over what it held in one burst (a phone's on a busy network, a busy listener's) pumps the
// stalled time all at once, after the output already played it as silence. Written, it would wait in
// ffplay for good, and every later line would sound that much after the levels drawn for it.
// A mic clock that runs fast against the wall clock trims a little silence the same way.
const SLACK_MS = 150;
// A phone's voice frame that would start later than this behind its speaker's earlier ones is dropped (docs/spec/incantation/03-modules.md).
const VOICE_LATE_MS = 200;

/** The session's player. `play(wav, heard)` queues a line and returns { done, stop, played, level }
 *  like the old player. `heard` is what sounds and `wav`, of the same length, is
 *  what `onWrite` gets: they differ when the line is lifted (incantation C24). `done` resolves 'ended' once the line has been written,
 *  `latencyMs` more have passed and the output has taken its audio; 'killed' on
 *  stop; or 'failed' if its output was lost, never opened or stopped taking
 *  audio, or its ffplay exited (incantation C23).
 *  The next line, or `changed()`, then starts a new ffplay. Time comes from
 *  `now`, and `tick` is driven by the caller's timer (or a test). */
export function makeStreamPlayer({ ffplay, cwd, spawn = nodeSpawn, exists = existsSync, now = () => Date.now(), onWrite = () => {}, latencyMs = 400, leadMs = 100, tickMs = 20, timers = true } = {}) {
  if (!ffplay || !exists(ffplay)) return null;
  // The ffplay in use, or null:
  //   fed     it gets the stream; a later ffplay is held at its lead until it pulls
  //   pulled  the output has taken audio
  //   noStats it printed none in time, so nothing is judged by them
  //   low     the waiting KB when the output was last seen taking audio: at a fall, at
  //           a level, or at the first pull; `lowAt` is when it was last read
  //   roseAt  when the waiting KB last rose, or could not show a level; `readAt` is the last reading
  let cur = null;
  let everStarted = false;
  let dead = false;
  let down = false; // ffplay is gone, and nothing has asked for a new one yet
  let stale = false; // the output changed since this ffplay started
  const lines = [];
  const t0 = now();
  let written = 0; // samples at OUT_RATE of stream time used since t0
  // When this ffplay, playing in real time, runs out of what it was given: the clock time, or null
  // before its first write. It knows nothing of ffplay's own start, so it never counts more waiting than there is.
  let playsTill = null;
  let released = 0; // of those, handed to onWrite as due to play
  const pending = [];
  const finishing = new Set();
  // The phones' voices (docs/spec/incantation/03-modules.md), by speaker: what waits to sound, at OUT_RATE. A voice is live,
  // so it never waits for the output as a line does: what is due and cannot sound is dropped.
  const voices = new Map(); // n -> { chunks: Int16Array[], length }
  const dropVoices = count => {
    for (const [n, v] of voices) {
      let left = count;
      while (left > 0 && v.chunks.length) {
        const c = v.chunks[0];
        if (c.length <= left) {
          left -= c.length;
          v.length -= c.length;
          v.chunks.shift();
        } else {
          v.chunks[0] = c.subarray(left);
          v.length -= left;
          left = 0;
        }
      }
      if (!v.length) voices.delete(n);
    }
  };
  // Adds what is due of every voice into `out` and `ref`, from 0 to `due`, clipped at full scale.
  const mixVoices = (out, ref, due) => {
    for (const [n, v] of voices) {
      let k = 0;
      while (k < due && v.chunks.length) {
        const c = v.chunks[0];
        const take = Math.min(due - k, c.length);
        for (let i = 0; i < take; i++) {
          out[k + i] = Math.max(-32768, Math.min(32767, out[k + i] + c[i]));
          ref[k + i] = Math.max(-32768, Math.min(32767, ref[k + i] + c[i]));
        }
        k += take;
        v.length -= take;
        if (take === c.length) v.chunks.shift();
        else v.chunks[0] = c.subarray(take);
      }
      if (!v.length) voices.delete(n);
    }
  };
  // A line's gain at its sample `p`: a straight ramp from `from` to `to` over `len` samples from `at`.
  const gainAt = (l, p) => {
    const r = l.ramp;
    if (!r) return 1;
    if (p >= r.at + r.len) return r.to;
    return p <= r.at ? r.from : r.from + ((r.to - r.from) * (p - r.at)) / r.len;
  };
  const lineStarted = () => finishing.size > 0 || lines[0]?.pos > 0;
  // The line being played will not be heard, so the reference gets silence for it.
  const failStarted = () => {
    for (const l of finishing) l.settle('failed');
    finishing.clear();
    if (lines[0]?.pos > 0) lines.shift().settle('failed');
    for (const p of pending) p.fill(0);
  };
  const kill = (f, signal) => {
    try {
      f?.child?.kill(signal);
    } catch {}
  };
  const gone = f => {
    if (f !== cur) return; // an old ffplay
    cur = null;
    // SIGKILL: an ffplay stuck on its output may not act on SIGTERM, and it holds nothing to save.
    kill(f, 'SIGKILL');
    if (lineStarted()) failStarted();
    else if (!f.fed && !stale) lines.shift()?.settle('failed'); // it waited for this output to open
    down = !lines.length;
  };
  // Driven by the mic (`pump`), the player and the reference share the sound
  // card's clock; the timer is only for a player nobody pumps.
  let micMs = null;
  const at = () => micMs ?? now() - t0;
  const settleDue = () => {
    for (const l of finishing) {
      if (at() < l.endAt) continue;
      if (cur.noStats || (cur.pulled && cur.waiting <= cur.low)) {
        finishing.delete(l);
        l.settle('ended');
      } else if (at() - l.endAt >= WAIT_MS) return gone(cur);
    }
  };
  const reading = (f, clock, kb) => {
    if (f !== cur || f.noStats) return;
    f.printed = true;
    const t = now();
    const first = !f.pulled && !/nan/i.test(clock);
    if (first) f.pulled = f.fed = true;
    if (kb > f.waiting || kb >= FULL_KB || t - f.readAt > GAP_MS) f.roseAt = t;
    f.readAt = t;
    if (first || kb < f.waiting || t - f.roseAt >= LEVEL_MS) f.low = kb;
    if (kb === f.low) f.lowAt = t;
    f.waiting = kb;
    if (f.pulled && kb - f.low >= STALL_KB && t - f.lowAt >= STALL_MS) gone(f);
    else settleDue();
  };
  // ffplay starts with the first write, not before. A pumped player's first
  // write comes with the mic's first frame, so ffplay opens the output device
  // that is in use once the mic is open. On macOS, opening a Bluetooth headset's
  // mic switches its output, and an ffplay started before that played nothing.
  const start = () => {
    playsTill = null;
    const f = { child: null, from: now(), fed: !everStarted, pulled: false, printed: false, noStats: false, waiting: 0, low: 0, lowAt: 0, roseAt: 0, readAt: 0 };
    cur = f;
    try {
      // `cwd` is the state folder (never the session's folder, where a planted DLL could be found by name).
      f.child = spawn(ffplay, FFPLAY_STREAM, { shell: false, windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'], ...(cwd ? { cwd } : {}) });
    } catch {
      f.fed = false; // nothing was given to it: the line that waited fails
      return gone(f);
    }
    f.child.on('error', () => gone(f));
    f.child.on('exit', () => gone(f));
    f.child.stdin.on('error', () => gone(f));
    let text = '';
    f.child.stderr.on('data', d => {
      const parts = (text + d.toString('latin1')).split(/[\r\n]/);
      text = parts.pop().slice(-1000);
      for (const part of parts) {
        const m = STATS.exec(part);
        if (m) reading(f, m[1], Number(m[2]));
      }
    });
    // A later ffplay opens on the lead alone, as silence, and gets the stream from
    // its first pull on. Audio queued before that would stay queued, and the
    // speaker would run that late.
    if (everStarted) f.child.stdin.write(Buffer.alloc(Math.round((leadMs * OUT_RATE) / 1000) * 2));
    everStarted = true;
  };
  // An output that has not opened in time is gone, unless its ffplay prints no
  // numbers at all: then it is taken as open and never judged.
  const checkOpen = f => {
    if (!f || f.pulled || f.noStats || now() - f.from < WAIT_MS) return;
    if (f.printed) return gone(f);
    f.noStats = f.fed = true;
  };
  // Writes the stream up to `at()` plus the lead.
  const tick = () => {
    if (dead) return;
    let due = Math.floor(((at() + leadMs) * OUT_RATE) / 1000) - written;
    if (due <= 0) return;
    // A burst that would put more than the lead and the slack in front of the speaker passes as
    // stream time not written: the output played it as silence while the mic was still. A line keeps
    // its every sample; it comes on as the burst ends. The reference gets that silence too.
    const t = now();
    const waiting = playsTill === null ? 0 : Math.max(0, Math.floor(((playsTill - t) * OUT_RATE) / 1000));
    const skip = Math.min(due, waiting + due - Math.floor(((leadMs + SLACK_MS) * OUT_RATE) / 1000));
    if (cur?.fed && skip > 0) {
      written += skip;
      pending.push(new Int16Array(skip));
      dropVoices(skip); // a voice's samples in the skipped span went with it: a voice never holds the stream back
      due -= skip;
      if (due <= 0) return;
    }
    checkOpen(cur);
    if (stale && !lineStarted()) {
      const old = cur;
      cur = null;
      stale = down = false;
      kill(old, 'SIGKILL');
    }
    if (!cur && !down) start();
    const out = new Int16Array(due);
    const ref = new Int16Array(due);
    let k = 0;
    while (cur?.fed && k < due && lines.length) {
      const l = lines[0];
      if (stale && !l.pos) break; // it waits for the new ffplay
      const take = Math.min(due - k, l.samples.length - l.pos);
      if (l.pos === 0) l.startMs = ((written + k) * 1000) / OUT_RATE; // its first sample's place in the stream
      out.set(l.heard.subarray(l.pos, l.pos + take), k);
      ref.set(l.samples.subarray(l.pos, l.pos + take), k);
      // A lowered line (GRIM-429 S6.1): what is written and the canceller's reference get the same gain.
      if (l.ramp) {
        for (let i = 0; i < take; i++) {
          const g = gainAt(l, l.pos + i);
          out[k + i] = Math.round(out[k + i] * g);
          ref[k + i] = Math.round(ref[k + i] * g);
        }
        if (l.ramp.to === 1 && l.pos + take >= l.ramp.at + l.ramp.len) l.ramp = null;
      }
      l.pos += take;
      k += take;
      if (l.pos >= l.samples.length) {
        lines.shift();
        // its last sample is heard about latencyMs after its place in the stream
        l.endAt = Math.round(((written + k) * 1000) / OUT_RATE) + latencyMs;
        finishing.add(l);
      }
    }
    if (cur?.fed) mixVoices(out, ref, due);
    else dropVoices(due); // no output takes the stream yet: the voice due now is not heard
    written += due;
    if (cur?.fed) {
      cur.child.stdin.write(Buffer.from(out.buffer, out.byteOffset, out.byteLength));
      playsTill = Math.max(playsTill ?? t, t) + (due * 1000) / OUT_RATE;
    }
    // The reference gets each sample when it is due to play, not when it is
    // written ahead: written ahead, it ran the lead's length early.
    pending.push(ref);
    const dueRef = Math.floor((at() * OUT_RATE) / 1000) - released;
    if (dueRef > 0) {
      const all = pending.length === 1 ? pending[0] : Int16Array.from(pending.flatMap(a => [...a]));
      const give = all.subarray(0, Math.min(dueRef, all.length));
      pending.length = 0;
      if (give.length < all.length) pending.push(all.subarray(give.length));
      released += give.length;
      onWrite(resample(give, OUT_RATE, 16_000));
    }
    settleDue();
  };
  const timer = timers ? setInterval(tick, tickMs) : null;
  timer?.unref?.();
  return {
    available: true,
    name: ffplay,
    tick,
    /** The output changed, and this player still plays to the one before. */
    get stale() {
      return stale;
    },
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
    play(wav, heard = wav) {
      if (dead) return null;
      const w = wavSamples(wav);
      const h = heard === wav ? w : wavSamples(heard);
      if (!w || !h) return null;
      let resolve;
      const done = new Promise(r => (resolve = r));
      const samples = resample(w.samples, w.rate, OUT_RATE);
      const line = { samples, heard: h === w ? samples : resample(h.samples, h.rate, OUT_RATE), pos: 0, settled: false };
      line.settle = outcome => {
        if (line.settled) return;
        line.settled = true;
        resolve(outcome);
      };
      lines.push(line);
      down = false;
      return {
        done,
        // The share of the line played so far (GRIM-429 S4.2): its stream time up to now, never past its
        // samples written less the lead, less the output's latency, over its length. An output that stalls
        // takes no more samples, so the share stops with it. Nothing until its first sample is written.
        played: () => {
          if (line.startMs === undefined) return 0;
          const lengthMs = (line.samples.length * 1000) / OUT_RATE;
          const writtenMs = (line.pos * 1000) / OUT_RATE - leadMs;
          return Math.max(0, Math.min(1, (Math.min(at() - line.startMs, writtenMs) - latencyMs) / lengthMs));
        },
        /** Brings the line to `db` (0 its own level) over `rampMs`, from the next sample written (GRIM-429 S6.1). */
        level(db, rampMs = 0) {
          const to = 10 ** (Math.min(0, Number(db) || 0) / 20);
          line.ramp = { from: gainAt(line, line.pos), to, at: line.pos, len: Math.max(1, Math.round((Math.max(0, rampMs) * OUT_RATE) / 1000)) };
        },
        stop() {
          const i = lines.indexOf(line);
          if (i >= 0) lines.splice(i, 1);
          finishing.delete(line);
          line.settle('killed');
        },
      };
    },
    /** One frame of phone `n`'s voice, 16 kHz mono 16-bit, to sound as soon as it is due (docs/spec/incantation/03-modules.md).
     *  A frame that would start more than 200 ms behind its speaker's earlier ones is dropped. */
    voice(n, frame) {
      if (dead || !Buffer.isBuffer(frame) || frame.length < 2) return;
      const v = voices.get(n) ?? { chunks: [], length: 0 };
      if (v.length > (VOICE_LATE_MS * OUT_RATE) / 1000) return;
      const pcm = new Int16Array(frame.length >> 1);
      for (let i = 0; i < pcm.length; i++) pcm[i] = frame.readInt16LE(i * 2);
      const samples = resample(pcm, 16_000, OUT_RATE);
      v.chunks.push(samples);
      v.length += samples.length;
      voices.set(n, v);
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
      const f = cur;
      cur = null;
      try {
        f?.child.stdin.end();
      } catch {}
      kill(f);
      failStarted();
      for (const l of lines.splice(0)) l.settle('failed');
    },
  };
}

export const OUTPUT_WORKER = fileURLToPath(new URL('./engines/output-worker.py', import.meta.url));

/** On macOS, engines/output-worker.py calls `changed` and `lost` as the default
 *  output moves. Elsewhere, or when it cannot run, nothing does. */
export function makeOutputWatch({ changed, lost, home = homedir(), platform = process.platform, env = process.env, python = pythonExe(home, platform), worker = OUTPUT_WORKER, spawn = nodeSpawn, exists = existsSync } = {}) {
  const off = { close() {} };
  if (platform !== 'darwin' || !exists(python) || !exists(worker)) return off;
  let child;
  try {
    child = spawn(python, ['-I', worker], workerOptions({ home, env, platform }));
  } catch {
    return off;
  }
  child.on('error', () => {});
  child.stdin.on('error', () => {});
  onWords(child.stdout, { changed, lost });
  return {
    close() {
      try {
        child.stdin.end();
        child.kill();
      } catch {}
    },
  };
}

/** The steady player, what watches the output for it, and which samples are the
 *  canceller's reference (incantation C23): on Windows what the speaker
 *  plays, but the player's own while that capture is off, and while a line still
 *  sounds on the output before. `stream` is null with no ffplay. */
export function makeOutput({ refFeed, ffplay, cwd, ...rest }) {
  let stream = null;
  const changed = () => stream?.changed();
  const lost = () => stream?.lost();
  const loopback = makeLoopback({
    ...rest,
    changed,
    lost,
    onSamples: s => {
      if (stream?.stale) return;
      refFeed.append(s);
      refFeed.trim(1600); // 100 ms: the reference stays just ahead of its echo
    },
  });
  stream = makeStreamPlayer({ ...rest, ffplay, cwd, onWrite: s => (loopback.active && !stream.stale) || refFeed.append(s), leadMs: 300, timers: false });
  const watch = stream ? makeOutputWatch({ ...rest, changed, lost }) : null;
  return {
    stream,
    loopback,
    close() {
      loopback.close();
      watch?.close();
      stream?.close();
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
