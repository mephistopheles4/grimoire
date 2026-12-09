// Other sound goes down while a line plays (incantation C24).
//
//   makeDip   starts engines/dip-worker.py, which lowers other programs' sound and
//             puts it back; `down()` before a line, `up()` after it
//   liftWav   a line made louder, for a system where lowering other sound lowers
//             ours too (macOS)
//
// Optional, like the echo layers: with no worker, or no way to lower other sound,
// lines play as they are and `missing` says so.

import { spawn as nodeSpawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { workerOptions } from './echo.mjs';
import { KNOBS } from './gate.mjs';
import { ensureKey } from './lib.mjs';
import { pythonExe } from './runtime/install.mjs';
import { wavSamples } from './stream.mjs';

export const DIP_WORKER = fileURLToPath(new URL('./engines/dip-worker.py', import.meta.url));

const ANSWER_MS = 250; // a line waits this long for the sound to go down, and no longer
const UP_MS = 600; // the sound comes back this long after a line, so lines said back to back keep one dip
const CLOSE_MS = 1000; // how long the worker may take to put everything back at the end
// The sound server is found by these on Linux.
const SOUND_ENV = ['XDG_RUNTIME_DIR', 'PULSE_SERVER', 'PULSE_COOKIE'];

/** `down()` resolves the dB to lift the line by, `up()` ends the dip a moment
 *  later, and `close()` puts everything back. The worker starts at once, whether
 *  or not a line will ever dip: it may have a crash to repair. */
export function makeDip({ home = homedir(), platform = process.platform, env = process.env, dB = KNOBS.dipDb, python = pythonExe(home, platform), worker = DIP_WORKER, spawn = nodeSpawn, exists = existsSync, makeKey = ensureKey } = {}) {
  const none = { missing: true, down: () => Promise.resolve(0), up() {}, close: () => Promise.resolve() };
  if (!exists(python) || !exists(worker)) return none;
  let child;
  try {
    makeKey(home); // the digests in run/dip.json are made with it
    const options = workerOptions({ home, env, platform });
    if (platform === 'linux') for (const name of SOUND_ENV) if (typeof env[name] === 'string') options.env[name] = env[name];
    child = spawn(python, ['-I', worker, String(dB)], options);
  } catch {
    return none;
  }
  let dead = false;
  let missing = false;
  let n = 0;
  let asked = null; // the `down` waiting for its answer
  let upTimer = null;
  let exited;
  const gone = new Promise(r => (exited = r));
  const send = word => {
    if (!dead) child.stdin.write(`${word}\n`);
  };
  const answer = lift => {
    if (!asked) return;
    clearTimeout(asked.timer);
    asked.resolve(lift);
    asked = null;
  };
  const end = () => {
    dead = missing = true;
    answer(0);
    exited();
  };
  child.on('error', end);
  child.on('exit', end);
  child.stdin.on('error', end);
  let text = '';
  child.stdout.on('data', d => {
    const lines = (text + d.toString('latin1')).split('\n');
    text = lines.pop().slice(-1000);
    for (const line of lines) {
      const m = /^(?:down (\d+) (\d{1,2}(?:\.\d{1,2})?)|none (\d+))$/.exec(line.trim());
      if (!m) continue;
      if (m[3]) missing = true;
      // An answer that comes late belongs to no line.
      if (asked && Number(m[1] ?? m[3]) === asked.n) answer(m[3] ? 0 : Math.min(Number(m[2]), dB));
    }
  });
  return {
    /** Other sound can't be lowered here, or the worker is gone. */
    get missing() {
      return missing;
    },
    down() {
      clearTimeout(upTimer);
      answer(0);
      if (dead) return Promise.resolve(0);
      return new Promise(resolve => {
        const timer = setTimeout(() => {
          // The line plays now, as it is, so what was about to go down comes back.
          send('up');
          answer(0);
        }, ANSWER_MS);
        asked = { n: ++n, resolve, timer };
        send(`down ${n}`);
      });
    },
    up() {
      clearTimeout(upTimer);
      upTimer = setTimeout(send, UP_MS, 'up');
    },
    async close() {
      clearTimeout(upTimer);
      answer(0);
      if (dead) return;
      child.stdin.end();
      const timer = setTimeout(() => {
        try {
          child.kill('SIGKILL'); // it ignores the softer ones
        } catch {}
        exited();
      }, CLOSE_MS);
      await gone;
      clearTimeout(timer);
    },
  };
}

const KNEE = 0.8;

/** The line `dB` louder, at the same length. Up to 0.8 of full scale it is only
 *  multiplied; above that a soft curve keeps it under full scale. */
export function liftWav(wav, dB) {
  const w = dB > 0 ? wavSamples(wav) : null;
  if (!w) return wav;
  const gain = 10 ** (dB / 20) / 32768;
  const out = Buffer.from(wav);
  w.samples.forEach((s, i) => {
    const x = s * gain;
    const over = Math.abs(x) - KNEE;
    const y = over <= 0 ? x : Math.sign(x) * (KNEE + (1 - KNEE) * Math.tanh(over / (1 - KNEE)));
    out.writeInt16LE(Math.round(Math.max(-32767, Math.min(32767, y * 32768))), 44 + i * 2);
  });
  return out;
}
