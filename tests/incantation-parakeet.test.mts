// Tests of the recognizer's workers (skills/incantation/scripts/engines/parakeet.mjs;
// docs/spec/incantation/03-modules.md and P8), with fake workers and a fake addon. No model.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { THREADS, WORKERS, recognizerPool, threadWorker } from '../skills/incantation/scripts/engines/parakeet.mjs';

/** A worker's own parts, and what the test reads and sets of it. */
type FakeWorker = EventEmitter & { given: Float32Array[]; postMessage: (message: { samples: Float32Array }) => void; answer: (text: string) => void; ended: boolean; terminate: () => Promise<void> };

/** Workers the test answers by hand: each keeps the samples it was given. */
function fakeWorkers() {
  const made: FakeWorker[] = [];
  const spawnWorker = () => {
    const worker = new EventEmitter() as FakeWorker;
    worker.given = [];
    worker.postMessage = ({ samples }) => worker.given.push(samples);
    worker.answer = (text: string) => worker.emit('message', { text });
    worker.ended = false;
    worker.terminate = async () => void (worker.ended = true);
    made.push(worker);
    return worker;
  };
  return { made, spawnWorker };
}
const samples = (n: number) => new Float32Array([n]);

test('S8.3, P8: two workers; each turn goes to the first free one, in the order given, and each text comes back to its own turn', async () => {
  assert.deepEqual([WORKERS, THREADS], [2, 4], 'as P8 measured');
  const { made, spawnWorker } = fakeWorkers();
  const pool = recognizerPool({ spawnWorker });
  const first = pool.run(samples(1));
  const second = pool.run(samples(2));
  const third = pool.run(samples(3));
  assert.equal(made.length, 2, 'no more workers than two');
  assert.deepEqual(made.map((w: any) => w.given.map((s: any) => s[0])), [[1], [2]], 'the third waits');
  made[1].answer('two');
  assert.equal(await second, 'two');
  assert.deepEqual(made[1].given.map((s: any) => s[0]), [2, 3], 'the third goes to the worker that came free first');
  made[0].answer('one');
  made[1].answer('three');
  assert.deepEqual(await Promise.all([first, third]), ['one', 'three']);
});

test('S8.3: a worker that fails answers null for its turn, and a new worker takes the next', async () => {
  const { made, spawnWorker } = fakeWorkers();
  const pool = recognizerPool({ count: 1, spawnWorker });
  const lost = pool.run(samples(1));
  const next = pool.run(samples(2));
  made[0].emit('error', new Error('gone'));
  assert.equal(await lost, null);
  assert.equal(made.length, 2, 'a new worker');
  assert.deepEqual(made[1].given.map((s: any) => s[0]), [2]);
  made[1].answer('heard');
  assert.equal(await next, 'heard');
  made[1].emit('exit', 1);
  const after = pool.run(samples(3));
  assert.equal(made.length, 3, 'and after an exit');
  made[2].answer(42 as unknown as string); // anything but text is no text
  assert.equal(await after, null);
});

test('S8.3: close answers every turn still waiting with null and ends each worker', async () => {
  const { made, spawnWorker } = fakeWorkers();
  const pool = recognizerPool({ count: 1, spawnWorker });
  const running = pool.run(samples(1));
  const waiting = pool.run(samples(2));
  pool.close();
  assert.deepEqual(await Promise.all([running, waiting]), [null, null]);
  assert.equal(made[0].ended, true);
  assert.equal(await pool.run(samples(3)), null, 'a closed pool takes no turn');
  assert.equal(made.length, 1);
});

test('S8.3, P8: the recognizer runs in a worker thread, never on the listener\'s own, with 4 threads and the cpu provider', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'incantation-parakeet-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const addon = join(dir, 'fake-addon.cjs');
  // A fake addon: its recognizer says which thread it decodes on, its threads and provider, and how many samples it got.
  writeFileSync(
    addon,
    `const { isMainThread } = require('node:worker_threads');
module.exports = { OfflineRecognizer: class {
  constructor(cfg) { this.cfg = cfg; }
  createStream() { const s = {}; s.acceptWaveform = a => (s.n = a.samples.length); return s; }
  decode(s) { this.last = s; }
  getResult() { return { text: \` \${isMainThread ? 'main' : 'worker'} \${this.cfg.modelConfig.numThreads} \${this.cfg.modelConfig.provider} \${this.last.n} \` }; }
} };
`,
  );
  const pool = recognizerPool({ spawnWorker: threadWorker({ addon, dir }) });
  t.after(() => pool.close());
  const given = new Float32Array(16_000);
  assert.deepEqual(await Promise.all([pool.run(given), pool.run(new Float32Array(8))]), ['worker 4 cpu 16000', 'worker 4 cpu 8']);
  assert.equal(given.length, 0, 'the samples were moved to the worker, not copied');
});
