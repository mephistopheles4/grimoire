// One Parakeet recognizer in its own thread (parakeet.mjs). It loads the addon from the runtime folder the
// listener named, answers each `{ samples }` with `{ text }` (null when the decode failed), and holds nothing.

import { createRequire } from 'node:module';
import { parentPort, workerData } from 'node:worker_threads';
import { decodeWith, recognizerConfig } from './parakeet.mjs';

const { addon, dir, threads } = workerData;
const sherpa = createRequire(import.meta.url)(addon);
const asr = new sherpa.OfflineRecognizer(recognizerConfig(dir, threads));

parentPort.on('message', ({ samples }) => {
  let text = null;
  try {
    text = decodeWith(asr, samples);
  } catch {
    text = null;
  }
  parentPort.postMessage({ text });
});
