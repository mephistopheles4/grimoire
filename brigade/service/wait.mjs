// The waits the test files share (GRIM-301). A test that sleeps a fixed time and then checks passes or fails on how busy the
// machine is; one that waits for the event it needs, with a deadline, does not. Import these rather than copy them.
//
// A deadline here bounds a hang and is not a timing claim: it sits far above the slowest pass seen, and under the test's own
// time limit. A test whose claim is about time ("nothing arrives within N ms") keeps its own sleep, with a comment saying so.

import { tmpdir } from 'node:os';

const pause = ms => new Promise(done => setTimeout(done, ms));

/**
 * Polls `check` every `every` ms until it returns a truthy value, and returns that value. `check` may be async; a throw
 * counts as not yet. On reaching `ms` it calls `check` once more, and only if that is falsy too does it fail with `what`
 * and the last error, if there was one.
 */
export async function until(check, what, ms = 10000, every = 10) {
  const end = performance.now() + ms;
  let failed;
  for (;;) {
    const last = performance.now() >= end;
    try {
      const value = await check();
      if (value) return value;
    } catch (e) {
      failed = e;
    }
    if (last) throw new Error(`not within ${ms} ms: ${what}${failed ? ` (last error: ${failed.message})` : ''}`, { cause: failed });
    await pause(Math.max(Math.min(end - performance.now(), every), 0));
  }
}

/** Whether a process with this pid is still there. */
export const isRunning = pid => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

/** Ends what still runs of `pids`. Windows refuses the call, with EPERM, for a program that is already ending (GRIM-454). */
export const endLeft = pids => {
  for (const pid of [pids].flat()) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch (err) {
      if (err.code !== 'ESRCH' && err.code !== 'EPERM') throw err;
    }
  }
};

/**
 * Waits until none of `pids` is running. Check this with a wait, never once right after the act: Windows reports a
 * child's exit late, so a process that is ending can still answer for a moment (GRIM-261).
 */
export const untilEnded = (pids, what = 'every process has ended', ms = 20000) => {
  const all = [pids].flat();
  // A pid that is not a number would read as ended with nothing checked.
  if (!all.length || !all.every(pid => Number.isInteger(pid) && pid > 0)) throw new Error(`untilEnded needs pids, not ${JSON.stringify(pids)}: ${what}`);
  return until(() => !all.some(isRunning), what, ms);
};

// macOS caps a unix socket path at 104 bytes (Linux at 108), and a socket a test makes can sit some 70 bytes below the temp
// folder. So on darwin a temp folder over 32 bytes (the default one is longer) is swapped for /tmp; a short one, as a test
// sets in TMPDIR, is kept. Windows pipes take no file path, so the temp folder stays.
export const shortTmp = () => {
  const dir = tmpdir();
  return process.platform === 'darwin' && dir.length > 32 ? '/tmp' : dir;
};
