// The sherpa-onnx engine (docs/adr/0025-incantation-uses-one-local-speech-runtime.md).
// Parakeet TDT 0.6b v2 hears, Phonon speaks. The addon and the models come from
// the runtime folder (runtime/install.mjs fetches and checks them); nothing here
// downloads, opens a port or changes PATH. The provider is `cpu` everywhere (O6).
// Parakeet runs in 2 worker threads, never on the listener's own (parakeet.mjs;
// docs/spec/incantation/03-modules.md); Phonon runs in its own worker, from the runtime's own interpreter.

import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { spawn as nodeSpawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { VOICES, hearingOf, isProfile, phononVoiceId, stateDir, voiceFile } from '../lib.mjs';
import { ADDABLE } from '../languages/index.mjs';
import { languageState, pickedVoice, pocketDir, pocketPython, voicesHere } from '../runtime/pocket.mjs';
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
const POCKET_WORKER = fileURLToPath(new URL('./pocket-worker.py', import.meta.url));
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

/** How long a language may take to load, and to answer one request, from the moment that the one before it is answered: the
 *  longest line takes about 13 s on a fast computer, and its language may have to load again first. */
const POCKET_MS = Object.freeze({ load: 60_000, ask: 80_000 });
/** How long a line in Pocket TTS's English may take, the wait for another language included, before Phonon says it. */
const ENGLISH_MS = 20_000;
const LATE = Symbol('late');
const within = (promise, ms) => {
  let timer;
  return Promise.race([promise, new Promise(res => (timer = setTimeout(res, ms, LATE)))]).finally(() => clearTimeout(timer));
};
// The languages beside the main voice (GRIM-823): one worker for them all, from its own folder, started by the first `load`
// and never before. One that does not answer in time is ended, and `isOver` says so. `languages` are those on disk, each
// { id, code, voices, isWhole }: one that is not whole is damaged, and can't speak. Pocket TTS's own English is one of them
// when it is picked.
function pocketPart(o, languages) {
  const here = languages.map(language => ({ ...language, voice: pickedVoice(o.home, language, language.voices) ?? language.voices[0] }));
  let w = null;
  let isEnded = false;
  const end = () => {
    isEnded = true;
    w?.close();
  };
  let before = Promise.resolve();
  const ask = (request, ms) => (before = before.then(() => askNow(request, ms)));
  const askNow = async (request, ms = POCKET_MS.ask) => {
    if (isEnded) return null;
    const answer = await within(w.ask(request), ms);
    if (answer !== LATE) return answer;
    end();
    return null;
  };
  return {
    languages: here,
    isOver: () => isEnded || w?.isOver() === true,
    async load(code) {
      if (isEnded) return false;
      w ??= lineWorker(POCKET_WORKER, [pocketDir(o.home), JSON.stringify(here.filter(l => l.isWhole).map(({ id, code, voice }) => ({ id, code, voice })))], o);
      const isUp = await within(w.ready.then(() => true, () => false), POCKET_MS.load);
      if (isUp !== true) {
        end();
        return false;
      }
      return (await ask({ load: code }, POCKET_MS.load)) !== null;
    },
    /** The language of a line, English or one of these, or null. */
    which: async text => (await ask({ which: text }))?.lang ?? null,
    async say(text, code, id = here.find(l => l.code === code).voice) {
      const clean = normalizeSpeech(text);
      return clean ? wavOf(await ask({ text: clean, lang: code, voice: id })) : null;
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
// replaceable by a test, as `pocketOf` (what is added to it and the pins) is. Everything else comes from the settings and the home.
export function makeEngine({ profile, hearing, home = homedir(), platform = process.platform, arch = process.arch, env = process.env, load, spawn = nodeSpawn, exists = existsSync, pins, workers = WORKERS, ttsOnly = false, pocketOf = {} } = {}) {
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
  // Only Cohere hears more than English; the setup page's Play needs no hearing, and no pick of English. What is on disk can't change while voice is on, so it is looked at once.
  let pocket;
  const pocketWithEnglish = () => (pocket ??= { part: findPocket() }).part;
  let isEnglishUp = false; // the picked voice of Pocket TTS's English has loaded
  const findPocket = () => {
    const python = pocketPython(home, platform);
    const here = (pocketOf.languages ?? ADDABLE).flatMap(language => {
      if (!ttsOnly && language.code !== 'en' && model !== 'cohere') return [];
      let is = 'damaged';
      let voices = [];
      try {
        is = languageState(home, key, language, pocketOf);
        voices = voicesHere(home, language);
      } catch {} // one that can't be read is damaged: it never keeps voice from starting
      if (!ttsOnly && language.code === 'en' && !pickedVoice(home, language, voices)) return [];
      return is === 'absent' ? [] : [{ id: language.id, code: language.code, voices, isWhole: is !== 'damaged' && voices.length > 0 && exists(python) }];
    });
    return here.length ? pocketPart({ python, home, spawn, env, platform }, here) : null;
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
      this.pocket(); // reads every file's size, so not at the first turn in an added language
      await phonon.ready;
      if ((await asr.warmAll(samplesOf(Buffer.alloc(RATE * 2)))).includes(null)) throw new Error('warm');
      return Math.round(performance.now() - began);
    },
    /** The languages beside English (`pocketPart`), or null without one, or with a model that hears English alone. With `ttsOnly`, Pocket TTS's English too. */
    pocket() {
      const part = pocketWithEnglish();
      const languages = part?.languages.filter(language => ttsOnly || language.code !== 'en') ?? [];
      return languages.length ? { ...part, languages } : null;
    },
    /** Loads the picked voice of Pocket TTS's English, when there is one: is it ready? Until then, and when it fails, `synthesize` uses Phonon. */
    async loadEnglish() {
      const part = pocketWithEnglish();
      if (!part?.languages.some(language => language.code === 'en' && language.isWhole)) return false;
      return (isEnglishUp = await part.load('en').catch(() => false));
    },
    /** The id of the picked voice of Pocket TTS's English once it speaks; undefined while Phonon does. */
    ownVoice() {
      const part = isEnglishUp ? pocketWithEnglish() : null;
      return part?.isOver() ? undefined : part?.languages.find(language => language.code === 'en')?.voice;
    },
    /** The pitch of the picked voice of Pocket TTS's English, from before it has loaded; undefined when Phonon speaks. */
    ownPitch() {
      const part = pocketWithEnglish();
      const own = part?.isOver() ? undefined : part?.languages.find(language => language.code === 'en' && language.isWhole);
      return own && (pocketOf.languages ?? ADDABLE).find(({ code }) => code === 'en').voices.find(({ id }) => id === own.voice).pitch;
    },
    close() {
      asr?.close();
      phonon?.close();
      pocket?.part?.close();
    },
    // In the voice the engine was made for, or the English one of Pocket TTS that is picked in its place, or in `other`'s, a profile whose file is on disk (GRIM-622).
    /** @returns {Promise<Buffer | null>} */
    async synthesize(text, other) {
      if (typeof text !== 'string' || !text || !phononVoice || (other !== undefined && !isProfile(other))) return null;
      const clean = normalizeSpeech(text);
      if (!clean) return wav16(new Float32Array(160), 16000);
      try {
        const wav = other === undefined && isEnglishUp ? await within(pocketWithEnglish().say(text, 'en'), ENGLISH_MS) : null;
        if (wav && wav !== LATE) return wav;
        loadModels();
        return wavOf(await phonon.say(clean, phononVoiceId(other)));
      } catch {
        return null;
      }
    },
  };
}
