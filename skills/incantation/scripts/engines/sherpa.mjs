// The sherpa-onnx engine (docs/adr/0025-incantation-uses-one-local-speech-runtime.md).
// Parakeet TDT 0.6b v2 hears, Phonon speaks. The addon and the models come from
// the runtime folder (runtime/install.mjs fetches and checks them); nothing here
// downloads, opens a port or changes PATH. The provider is `cpu` everywhere (O6).
// Parakeet runs in 2 worker threads, never on the listener's own (parakeet.mjs;
// docs/spec/incantation/03-modules.md); Phonon runs in its own worker, from the runtime's own interpreter.

import { EventEmitter } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { spawn as nodeSpawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { VOICES, frenchVoicePath, hearingOf, isProfile, phononVoiceId, stateDir, voiceFile } from '../lib.mjs';
import { frenchDir, frenchPython, frenchState, frenchVoices } from '../runtime/french.mjs';
import { checkRuntime, filesHere, platformKey, pythonExe, runtimeDir, workerEnv } from '../runtime/install.mjs';
import { WORKERS, decodeWith, recognizerConfig, recognizerPool, threadWorker } from './parakeet.mjs';

export { VOICES, isProfile };

/** Normalizes em dashes, horizontal bars, and spaced en dashes before Phonon TTS synthesis. */
export function normalizeSpeech(text) {
  if (typeof text !== 'string') return '';
  const clean = text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]*[\u2014\u2015]+(?=[ \t]*["\u201d'\u2019](?:$|[\s,.;:!?]))/g, '')
    .replace(/([,.;:!?])[ \t]*[\u2014\u2015]+[ \t]*/g, '$1 ')
    .replace(/[ \t]*[\u2014\u2015]+[ \t]*([,.;:!?])/g, '$1')
    .replace(/^[ \t]*[\u2014\u2015]+[ \t]*/gm, '')
    .replace(/[ \t]*[\u2014\u2015]+[ \t]*$/gm, '')
    .replace(/^[ \t]*\u2013[ \t]*$/gm, '')
    .replace(/[ \t]*[\u2014\u2015]+[ \t]*/g, ', ')
    .replace(/[ \t]+\u2013[ \t]+/g, ', ');
  return clean
    .split('\n')
    .map(line => line.replace(/[ \t]{2,}/g, ' ').trim())
    .join('\n')
    .trim();
}

const RATE = 16_000;

/** A test's addon, given as `load`, answers in the listener's thread as a worker would: one recognizer each. */
const inThreadWorker = (sherpa, dir) => () => {
  const worker = new EventEmitter();
  const asr = new sherpa.OfflineRecognizer(recognizerConfig(dir));
  worker.postMessage = ({ samples }) => {
    let text = null;
    try {
      text = decodeWith(asr, samples);
    } catch {
      text = null;
    }
    setImmediate(() => worker.emit('message', { text }));
  };
  worker.terminate = async () => {};
  return worker;
};
const PHONON_WORKER = fileURLToPath(new URL('./phonon-worker.py', import.meta.url));
const FRENCH_WORKER = fileURLToPath(new URL('./french-worker.py', import.meta.url));
const COHERE_WORKER = fileURLToPath(new URL('./cohere-worker.py', import.meta.url));

// One long-running Python worker; replies come back in order, one JSON line
// each. No shell, `-I`, the runtime's own interpreter, stdin and stdout pipes
// only, stderr discarded, the state folder as its working folder, a named
// environment; it exits when its stdin closes. `ask` resolves to the reply
// when it is ok, else null; a worker that has exited answers null.
function lineWorker(script, args, { python, home, spawn, env, platform }) {
  const child = spawn(python, ['-I', script, ...args], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, shell: false, cwd: stateDir(home), env: workerEnv(home, env, platform) });
  const waiting = [];
  let ready;
  const readyP = new Promise((res, rej) => {
    ready = { res, rej };
  });
  readyP.catch(() => {});
  let buf = '';
  let isOver = false;
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', d => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      let msg = null;
      try {
        msg = JSON.parse(line);
      } catch {}
      if (msg?.ready) {
        ready.res();
        continue;
      }
      waiting.shift()?.(msg?.ok ? msg : null);
    }
  });
  child.stdin.on('error', () => {});
  const fail = () => {
    isOver = true;
    ready.rej(new Error('worker'));
    while (waiting.length) waiting.shift()(null);
  };
  child.on('exit', fail);
  child.on('error', fail);
  return {
    ready: readyP,
    isOver: () => isOver,
    ask(request) {
      return new Promise(res => {
        if (isOver || child.exitCode !== null) return res(null);
        waiting.push(res);
        child.stdin.write(`${JSON.stringify(request)}\n`);
      });
    },
    close() {
      try { child.stdin.end(); } catch {}
      if (child.exitCode === null) {
        try { child.kill(); } catch {}
        const grace = setTimeout(() => {
          if (child.exitCode === null) {
            try { child.kill('SIGKILL'); } catch {}
          }
        }, 1500);
        grace.unref?.();
      }
    },
  };
}

const phononWorker = (voice, o) => {
  const w = lineWorker(PHONON_WORKER, [voice], o);
  return { ready: w.ready, say: (text, other) => w.ask(other ? { text, voice: other } : { text }), close: w.close };
};

/** How long French may take to load, and to answer one request: the longest line takes about 13 s on a fast computer. */
const FRENCH_MS = Object.freeze({ load: 60_000, ask: 80_000 });
const LATE = Symbol('late');
const within = (promise, ms) => {
  let timer;
  return Promise.race([promise, new Promise(res => (timer = setTimeout(res, ms, LATE)))]).finally(() => clearTimeout(timer));
};
// French beside the main voice (GRIM-823): a worker of its own, from its own folder, started by `load` and never before. One that
// does not answer in time is ended, and `isOver` says so. `isWhole` is false for a part that is damaged: it can't speak.
function frenchPart(o, { voices, isWhole, times }) {
  const picked = (() => {
    try {
      return readFileSync(frenchVoicePath(o.home), 'utf8').trim();
    } catch {
      return null;
    }
  })();
  const voice = voices.includes(picked) ? picked : voices[0];
  let w = null;
  let isEnded = false;
  const end = () => {
    isEnded = true;
    w?.close();
  };
  const ask = async request => {
    const answer = await within(w.ask(request), times.ask);
    if (answer !== LATE) return answer;
    end();
    return null;
  };
  return {
    isWhole, voice, voices,
    isOver: () => isEnded || w?.isOver() === true,
    async load() {
      w = lineWorker(FRENCH_WORKER, [frenchDir(o.home), voice], o);
      const isReady = await within(w.ready.then(() => true, () => false), times.load);
      if (isReady !== true) end();
      return isReady === true;
    },
    /** `fr` or `en`, or null. */
    which: async text => (await ask({ which: text }))?.lang ?? null,
    async say(text, id = voice) {
      const clean = normalizeSpeech(text);
      return clean ? wavOf(await ask({ text: clean, voice: id })) : null;
    },
    close: end,
  };
}

// Cohere Transcribe 2.0 nano (incantation C60 and C61), in place of the
// recognizer pool: one worker, turns in order. A turn resolves to { text, lang },
// lang only when it is two lower-case letters, or to null when it failed.
function cohereWorker(dir, o) {
  const w = lineWorker(COHERE_WORKER, [dir], o);
  const run = samples =>
    w.ready.then(
      async () => {
        const pcm = Buffer.alloc(samples.length * 2);
        for (let i = 0; i < samples.length; i++) pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32768))), i * 2);
        const r = await w.ask({ pcm: pcm.toString('base64') });
        if (typeof r?.text !== 'string') return null;
        return typeof r.lang === 'string' && /^[a-z]{2}$/.test(r.lang) ? { text: r.text, lang: r.lang } : { text: r.text };
      },
      () => null,
    );
  // The worker warms itself before it says it is ready.
  return { run, warmAll: () => w.ready.then(() => ['']), close: w.close };
}

export const VALUES = Object.freeze({ tailMs: { value: 150, verified: false } });

function wav16(samples, rate) {
  const n = samples.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0, 'latin1');
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVE', 8, 'latin1');
  buf.write('fmt ', 12, 'latin1');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'latin1');
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), 44 + i * 2);
  return buf;
}

/** A worker's spoken answer as a WAV, or null for none. */
function wavOf(r) {
  if (!r) return null;
  const pcm = Buffer.from(r.pcm, 'base64');
  const samples = new Float32Array(pcm.length / 2);
  for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(i * 2) / 32768;
  return wav16(samples, r.rate);
}

// `load` loads the addon, `spawn` starts a worker, `exists` checks a file: all
// replaceable by a test, as `frenchOf` (the pins of French) and `frenchMs` (its time limits) are. Everything else comes
// from the settings and the home.
export function makeEngine({ profile, hearing, home = homedir(), platform = process.platform, arch = process.arch, env = process.env, load, spawn = nodeSpawn, exists = existsSync, pins, workers = WORKERS, ttsOnly = false, frenchOf = {}, frenchMs } = {}) {
  let sherpa = null;
  let asr = null; // the recognizer pool
  const key = platformKey(platform, arch);
  const root = runtimeDir(home);
  // The hearing model (incantation C59): Cohere when the settings name it, else Parakeet.
  const model = hearingOf({ hearing });
  // The worker names its voice by the catalog's voice_id (lib.mjs).
  const phononVoice = phononVoiceId(profile);
  let phonon = null;

  const addonPath = join(root, 'node_modules', 'sherpa-onnx-node');
  const loadAddon = load ?? (() => createRequire(import.meta.url)(addonPath));
  const loadModels = () => {
    if (!phononVoice) throw new Error('profile');
    if (!ttsOnly && !asr && model === 'cohere') {
      asr = cohereWorker(join(root, 'cohere-nano'), { python: pythonExe(home, platform), home, spawn, env, platform });
    } else if (!ttsOnly && !asr) {
      sherpa = loadAddon();
      // The addon loaded here first, so one that is missing fails here, and not in a worker.
      asr = recognizerPool({ count: workers, spawnWorker: load ? inThreadWorker(sherpa, join(root, 'parakeet')) : threadWorker({ addon: addonPath, dir: join(root, 'parakeet') }) });
    }
    if (phonon) return;
    phonon = phononWorker(phononVoice, { python: pythonExe(home, platform), home, spawn, env, platform });
  };
  // Only Cohere hears French. The part can't change while voice is on, so it is looked at once.
  let french;
  const findFrench = () => {
    if (ttsOnly || model !== 'cohere') return null;
    let is = 'damaged';
    let voices = [];
    try {
      is = frenchState(home, key, frenchOf);
      voices = frenchVoices(home, frenchOf.pins);
    } catch {} // one that can't be read is damaged: it never keeps voice from starting
    if (is === 'absent') return null;
    const o = { python: frenchPython(home, platform), home, spawn, env, platform };
    return frenchPart(o, { voices, isWhole: is !== 'damaged' && voices.length > 0 && exists(o.python), times: { ...FRENCH_MS, ...frenchMs } });
  };
  const samplesOf = pcm => {
    const n = Math.floor(pcm.length / 2);
    const samples = new Float32Array(n);
    for (let i = 0; i < n; i++) samples[i] = pcm.readInt16LE(i * 2) / 32768;
    return samples;
  };

  // pcm: 16-bit mono 16 kHz, as the listener captures it.
  // Each turn goes to the first free worker (docs/spec/incantation/03-modules.md). Parakeet
  // resolves to the text, Cohere to { text, lang } (incantation C61).
  const transcribe = async pcm => {
    try {
      loadModels();
      return await asr.run(samplesOf(pcm));
    } catch {
      return null;
    }
  };

  return {
    name: 'sherpa',
    host: '127.0.0.1',
    capture: 'ffmpeg',
    tailMs: VALUES.tailMs.value,
    // Cheap: all six runtime parts and the worker interpreter are present.
    async health() {
      if (!checkRuntime(home, key, pins, model).ok) return false;
      // The kept voice's own file: Phonon's voices but Everly are optional (GRIM-388).
      if (phononVoice && !filesHere(home, 'phonon', key, pins).has(voiceFile(profile))) return false;
      return exists(pythonExe(home, platform));
    },
    transcribe,
    // A voice is offered only when the full runtime and its worker interpreter
    // are present, and its own file is on disk: a voice the guard would refuse is not one to pick.
    async profiles() {
      const rt = checkRuntime(home, key, pins, model);
      if (!rt.ok || !exists(pythonExe(home, platform))) return [];
      const here = filesHere(home, 'phonon', key, pins);
      return Object.entries(VOICES).filter(([id]) => here.has(voiceFile(id))).map(([id, name]) => ({ id, name, engine: 'phonon' }));
    },
    // Loads the hearing model (Parakeet in every worker, or the Cohere worker) and the Phonon worker, and runs each once, so the first real turns and line are warm.
    async warm() {
      const began = performance.now();
      loadModels();
      this.french(); // reads every file's size, so not at the first French turn
      await phonon.ready;
      if ((await asr.warmAll(samplesOf(Buffer.alloc(RATE * 2)))).includes(null)) throw new Error('warm');
      return Math.round(performance.now() - began);
    },
    /** The French part (`frenchPart`), or null without one, or with a model that hears English alone. */
    french: () => (french ??= { part: findFrench() }).part,
    close() {
      asr?.close();
      phonon?.close();
      french?.part?.close();
    },
    // In the voice the engine was made for, or in `other`'s, a profile whose file is on disk (GRIM-622).
    async synthesize(text, other) {
      if (typeof text !== 'string' || !text || !phononVoice || (other !== undefined && !isProfile(other))) return null;
      const clean = normalizeSpeech(text);
      if (!clean) return wav16(new Float32Array(160), 16000);
      try {
        loadModels();
        return wavOf(await phonon.say(clean, phononVoiceId(other)));
      } catch {
        return null;
      }
    },
  };
}
