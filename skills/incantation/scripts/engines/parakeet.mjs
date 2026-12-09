// Parakeet, the recognizer, in worker threads (docs/spec/incantation/03-modules.md; P8).
// With every mic open at once, turns can end together. On the listener's own thread four decodes in a
// row held every mic's frames and the player's pacing for 600 ms; in 2 workers of 4 threads each the
// frame clock stayed within 16 ms. Each turn goes to the first free worker, in the order the turns
// were given. Samples cross by transfer; nothing is written anywhere.

import { Worker } from 'node:worker_threads';
import { join } from 'node:path';

export const RATE = 16_000;
/** Workers, and the threads of each one's recognizer, as P8 measured them. */
export const WORKERS = 2;
export const THREADS = 4;

/** The recognizer's settings: the provider is `cpu` everywhere (docs/adr/0025-incantation-uses-one-local-speech-runtime.md, O6). */
export const recognizerConfig = (dir, threads = THREADS) => ({
  featConfig: { sampleRate: RATE, featureDim: 80 },
  modelConfig: {
    transducer: { encoder: join(dir, 'encoder.int8.onnx'), decoder: join(dir, 'decoder.int8.onnx'), joiner: join(dir, 'joiner.int8.onnx') },
    tokens: join(dir, 'tokens.txt'),
    modelType: 'nemo_transducer',
    numThreads: threads,
    provider: 'cpu',
    debug: false,
  },
  decodingMethod: 'greedy_search',
});

/** One recognizer's answer to 16 kHz float samples: its text trimmed, or null when it failed. */
export function decodeWith(asr, samples) {
  const stream = asr.createStream();
  stream.acceptWaveform({ sampleRate: RATE, samples });
  asr.decode(stream);
  const text = asr.getResult(stream)?.text;
  return typeof text === 'string' ? text.trim() : null;
}

/** A worker thread that loads the addon at `addon` and the models in `dir`. */
export const threadWorker = ({ addon, dir, threads = THREADS }) => () => {
  const worker = new Worker(new URL('./parakeet-worker.mjs', import.meta.url), { workerData: { addon, dir, threads } });
  worker.unref(); // the listener's own server keeps it alive; a worker never does
  return worker;
};

/**
 * The pool: `count` workers, each made by `spawnWorker` when first needed, and again after one fails.
 * `run(samples)` resolves the text, or null when its worker failed or the pool closed.
 */
export function recognizerPool({ count = WORKERS, spawnWorker }) {
  const slots = [];
  const waiting = [];
  let isClosed = false;

  const settle = (slot, text) => {
    const job = slot.job;
    slot.job = null;
    job?.resolve(typeof text === 'string' ? text : null);
    pump();
  };
  const lose = slot => {
    const at = slots.indexOf(slot);
    if (at < 0) return;
    slots.splice(at, 1);
    settle(slot, null);
  };
  const spawn = () => {
    const slot = { worker: spawnWorker(), job: null };
    slot.worker.on('message', message => settle(slot, message?.text));
    slot.worker.on('error', () => lose(slot));
    slot.worker.on('exit', () => lose(slot));
    slots.push(slot);
    return slot;
  };
  function pump() {
    while (waiting.length && !isClosed) {
      const slot = slots.find(s => !s.job) ?? (slots.length < count ? spawn() : undefined);
      if (!slot) return;
      slot.job = waiting.shift();
      slot.worker.postMessage({ samples: slot.job.samples }, [slot.job.samples.buffer]);
    }
  }

  return {
    run(samples) {
      if (isClosed) return Promise.resolve(null);
      return new Promise(resolve => {
        waiting.push({ samples, resolve });
        pump();
      });
    },
    /** Runs one decode on every worker at once, so the first turns find each one loaded. */
    warmAll(samples) {
      return Promise.all(Array.from({ length: count }, () => this.run(samples.slice())));
    },
    close() {
      isClosed = true;
      for (const job of waiting.splice(0)) job.resolve(null);
      for (const slot of slots.splice(0)) {
        slot.job?.resolve(null);
        void slot.worker.terminate();
      }
    },
  };
}
