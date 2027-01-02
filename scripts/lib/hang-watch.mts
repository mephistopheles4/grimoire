// A test file that never ends is ended, and named (GRIM-651). Every `node --test` of this repository's suites loads this
// before its test files: scripts/check.mjs, CI's own jobs, and athanor's "fast" and "brigade".
//
//   node --import=./scripts/lib/hang-watch.mts --test <files>
//
// `--test-timeout` ends a test, not a file. When every test has passed and something is still open, or a test blocks the
// process, the runner waits and prints nothing for that file, and CI's job ran to its limit with no name in the log. So each
// test file gets a thread that ends it once no test has started or ended for QUIET_MS (hang-watch-thread.mts).
//
// One hang is not covered: a process that a file's own child left behind and that still holds the file's output. The file
// ends, its thread with it, and the runner waits for that output to close.
//
// After the pact's gates/tests/hang-limits.mts (mephistopheles4/the-pact, PACT-445).

import { basename } from 'node:path';
import { isMainThread, Worker } from 'node:worker_threads';
// Here, so that every `node --test` has it: a test file off tests/program-files.txt starts no program (GRIM-874).
import './program-starts.mts';

/**
 * How long a test file may go with no test starting or ending: half a minute past the 300 s of `--test-timeout`, by which a
 * test that can be ended has been. It only ends a hang, so no healthy file meets it.
 */
export const QUIET_MS = Number(process.env.GRIMOIRE_TEST_QUIET_MS) || 330_000;

/**
 * The cells of the shared count: how many events, the length of the last one's text, the length of what is open, and whether
 * the thread has begun to end the file.
 */
export const CELL = { events: 0, name: 1, open: 2, ending: 3 };
export const CELLS_BYTES = 16;
export const TEXT_BYTES = 400;

/**
 * How long a file that the thread is ending waits for its own end. The thread only has its report to print and its kills to
 * make. Past it the file still fails, by its exit code, but a child not ended by then is left.
 */
const END_MS = 60_000;

/** One process of the system's list, with the one that started it. `startedAt` is in milliseconds, and only Windows gives it. */
export type Row = { pid: number; parent: number; startedAt?: number; command: string };

/** The processes in the text of the system's list, as hang-watch-thread.mts asks for it. A start that Windows did not tell is NaN. */
export function rowsOf(text: string, platform: string = process.platform): Row[] {
  const isWindows = platform === 'win32';
  const line = isWindows ? /^\s*(\d+)\s+(\d+)\s+(\d+|unknown)\s*(.*?)\s*$/ : /^\s*(\d+)\s+(\d+)()\s*(.*?)\s*$/;
  return text.split('\n').flatMap(one => {
    const m = line.exec(one);
    return m ? [{ pid: Number(m[1]), parent: Number(m[2]), startedAt: isWindows ? Number(m[3]) : undefined, command: m[4] }] : [];
  });
}

/**
 * Every process of `rows` under `root`, parents first. One whose parent has ended is not found. Windows keeps the number of
 * that parent and gives it out again, so one that started before its parent, or at a time not told, is no child. Without
 * that, a test file that got such a number ended the machine's own programs, GitHub's runner too (GRIM-671).
 */
export function under(rows: Row[], root: number) {
  const found: Row[] = [];
  const parents = rows.filter(row => row.pid === root);
  for (const parent of parents) {
    for (const row of rows) {
      if (row.parent !== parent.pid || parents.includes(row)) continue;
      if (row.startedAt !== undefined && !(row.startedAt >= parent.startedAt!)) continue;
      found.push(row);
      parents.push(row);
    }
  }
  return found;
}

/** Starts the thread that watches this file, and tells it of each test's start and end. */
function watchFile(file: string) {
  // Neither here nor below a top-level await: the thread imports this file, and Node 24 crashes when a file ends while its
  // thread is still in the body of a module that imports one with such an await (GRIM-752, nodejs/node#67550).
  const { afterEach, beforeEach } = process.getBuiltinModule('node:test');
  const shared = new SharedArrayBuffer(CELLS_BYTES + 2 * TEXT_BYTES);
  const cells = new Int32Array(shared, 0, CELLS_BYTES / 4);
  /** Puts `text` in one of the two places for text, and its length in `cell`. */
  const put = (cell: number, place: number, text: string) => {
    // encodeInto stops at the last whole character that fits, but takes no shared memory everywhere.
    const bytes = Buffer.alloc(TEXT_BYTES);
    const { written } = new TextEncoder().encodeInto(text, bytes);
    new Uint8Array(shared, CELLS_BYTES + place * TEXT_BYTES, TEXT_BYTES).set(bytes);
    Atomics.store(cells, cell, written);
  };
  const tick = (event: string, name: string) => {
    put(CELL.name, 0, `${event} ${name}`);
    Atomics.add(cells, CELL.events, 1);
  };
  beforeEach(t => tick('started', t.name));
  afterEach(t => tick('ended', t.name));
  // The thread ends the file's children before the file. Without the child that held it open, the file could then finish by
  // itself, counted as passed, and take the thread with it before the rest is ended (GRIM-677). So it fails, and waits here.
  // Not covered: a file whose own 'exit' handlers were already running, or end the process before this one runs.
  process.on('exit', () => {
    if (!Atomics.load(cells, CELL.ending)) return;
    process.exitCode = 1;
    Atomics.wait(cells, CELL.ending, 1, END_MS);
  });
  // No execArgv: the thread must not load this file again.
  const watch = new Worker(new URL('./hang-watch-thread.mts', import.meta.url), { workerData: { shared, file, quietMs: QUIET_MS }, execArgv: [] });
  // The thread asks what is open just before it ends the file. A blocked process never answers, and that is told too.
  watch.on('message', () => put(CELL.open, 1, process.getActiveResourcesInfo().join(', ') || 'nothing'));
  // Unref'd last, since a listener for its messages refs it: it never keeps a finished file alive.
  watch.unref();
}

// Only in a test file's own process, and not in its thread, which reads the constants here: node loads this into the runner too.
const script = basename(process.argv[1] ?? '');
if (isMainThread && /\.test\.m[jt]s$/.test(script)) watchFile(script);
