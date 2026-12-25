// The thread that hang-watch.mts starts beside each test file (GRIM-651). When no test has started or ended for quietMs, it
// names the file, its last test and what is still open, and ends the file's processes, the file's own last. The runner then
// reports the file as failed and goes on. After the pact's gates/tests/hang-watch.mts (PACT-445).

import { spawnSync } from 'node:child_process';
import { writeSync } from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import { CELL, CELLS_BYTES, TEXT_BYTES } from './hang-watch.mts';

/** One process of the list, with the process that started it. */
type Row = { pid: number; parent: number; command: string };

const { shared, file, quietMs } = workerData;
const cells = new Int32Array(shared, 0, CELLS_BYTES / 4);
const textAt = (cell: number, place: number) => Buffer.from(new Uint8Array(shared, CELLS_BYTES + place * TEXT_BYTES, TEXT_BYTES).slice(0, Atomics.load(cells, cell))).toString('utf8');

/** What a system command printed: nothing when it fails or takes too long, since the report and the kill go on without it. */
function ask(command: string, args: string[]) {
  const { pid, stdout } = spawnSync(command, args, { encoding: 'utf8', timeout: 60_000, windowsHide: true });
  return { pid, text: stdout ?? '' };
}

/** Every process under `root`, parents first, but the one that lists them. One whose parent has ended is not found. */
function descendants(root: number) {
  const { pid: lister, text } =
    process.platform === 'win32'
      ? ask('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $($_.CommandLine)" }'])
      : ask('ps', ['-Ao', 'pid=,ppid=,args=']);
  const rows = text.split('\n').flatMap(line => {
    const m = /^\s*(\d+)\s+(\d+)\s*(.*?)\s*$/.exec(line);
    return m ? [{ pid: Number(m[1]), parent: Number(m[2]), command: m[3] }] : [];
  });
  const found = [];
  const parents = [root];
  for (const parent of parents) {
    for (const row of rows) {
      if (row.parent !== parent || row.pid === lister || parents.includes(row.pid)) continue;
      found.push(row);
      parents.push(row.pid);
    }
  }
  return found;
}

/** Names the file and what it left, then ends it. `answered` says whether the file's own thread told what is open. */
function end(answered: boolean) {
  const children = descendants(process.pid);
  const lines = [
    `HUNG: ${file}: no test started or ended for ${quietMs} ms, so the file and its processes are ended`,
    `last test event: ${textAt(CELL.name, 0) || 'none had started'}`,
    `still open in it: ${answered ? textAt(CELL.open, 1) : 'not known, since its process is blocked'}`,
    `its processes: ${children.length ? '' : 'none'}`,
    ...children.map(c => `  ${c.pid} (parent ${c.parent}) ${c.command.slice(0, 300)}`),
    'NEXT: find what the last test, or the code after it, waits on or leaves open, and end it in the test; a process listed above was still running',
  ];
  // From here on, a file that finishes by itself fails (hang-watch.mts).
  Atomics.store(cells, CELL.ending, 1);
  writeSync(2, `${lines.join('\n')}\n`);
  for (const pid of [...children.map(c => c.pid).reverse(), process.pid]) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // It has ended already.
    }
  }
}

// This thread has its own event loop, so its timers run when the file's thread is blocked. It never blocks itself with
// Atomics.wait: on Linux, Node 24 crashed as a finished file ended with its thread in one, and each file failed that way.
const LOOKS = 20;
/** How long the file's thread has to say what is open, in looks of a twentieth of a second. */
const ANSWER_LOOKS = 100;
let seen = Atomics.load(cells, CELL.events);
let still = 0;
const watching = setInterval(() => {
  const now = Atomics.load(cells, CELL.events);
  still = now === seen ? still + 1 : 0;
  seen = now;
  if (still < LOOKS) return;
  clearInterval(watching);
  parentPort!.postMessage('what is open?');
  let looks = 0;
  const asking = setInterval(() => {
    const answered = Atomics.load(cells, CELL.open) > 0;
    if (!answered && ++looks < ANSWER_LOOKS) return;
    clearInterval(asking);
    end(answered);
  }, 50);
}, quietMs / LOOKS);
