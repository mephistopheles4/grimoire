// A spoken line for the person, said without the session: grimoire's mod runs this, never the model.
//
//   node nudge.mjs           "I need your OK on screen.", when Claude Code is about to wait on a
//                            permission prompt; at most once every 20 seconds
//   node nudge.mjs progress  one progress line, which the mod gives on stdin as `{ "text", "plain" }`, at most 1,000
//                            bytes: the full line, and the one for a room with other people in it. It hands both to the
//                            listener, which says one or drops it, and prints `speaking` or `progress-dropped`
//   node nudge.mjs drop <8 hex>...  speaks nothing: it deletes the say files of a line that the mod held
//
// The nudge speaks through the listener the way the session's own `say` does: a say file in the observe
// folder, then `listen.mjs say <8 hex>`. It never answers the prompt. Spoken words never pass through a
// command line, and with no live listener nothing is said. With the voice muted the listener plays nothing,
// as for any line.

import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { observeDir, runDir, ensureState, statusPath } from './lib.mjs';

export const LINE = 'I need your OK on screen.';
const STDIN_BYTES = 1000;
export const FRESH_MS = 10_000; // the status file is touched every 2 s while a listener runs
export const EVERY_MS = 20_000;
export const MARKER = 'nudge.stamp';

/**
 * Says the fixed line, or nothing. `speak(hex)` runs `listen.mjs say <hex>`; the caller injects it so a
 * test never opens a listener. Returns what happened: `spoke`, `no-listener` or `too-soon`.
 */
export function nudge(home, speak, now = Date.now()) {
  try {
    if (now - statSync(statusPath(home)).mtimeMs > FRESH_MS) return 'no-listener';
  } catch {
    return 'no-listener';
  }
  ensureState(home);
  // A nudge within the last few seconds is enough: the marker's mtime says when.
  const marker = join(runDir(home), MARKER);
  try {
    if (now - statSync(marker).mtimeMs < EVERY_MS) return 'too-soon';
  } catch {
    // no marker yet
  }
  writeFileSync(marker, '');
  const hex = randomBytes(4).toString('hex');
  writeFileSync(join(observeDir(home), `say-${hex}.txt`), LINE);
  speak(hex);
  return 'spoke';
}

/** Hands one progress line to the listener. `given` is the JSON from stdin; anything else, or no listener, says nothing. */
async function sayProgress(home, given) {
  try {
    const { text, plain } = JSON.parse(given);
    const { readChannel, sendProgress } = await import('./listen.mjs');
    return await sendProgress(readChannel(home), { text, plain });
  } catch {
    return 'progress-dropped';
  }
}

/** Deletes the say file of each name that is 8 hex digits, and touches nothing else. One that can't be deleted is left. */
function dropSays(home, names) {
  for (const hex of names.filter(name => /^[0-9a-f]{8}$/.test(name))) {
    try {
      rmSync(join(observeDir(home), `say-${hex}.txt`), { force: true });
    } catch {
      // in use, or no file: the rest still go
    }
  }
}

/** Says the fixed line through the listener's own `say`, and ends with it. A failure is dropped. */
function sayNudge() {
  try {
    const script = join(dirname(fileURLToPath(import.meta.url)), 'listen.mjs');
    nudge(homedir(), hex => {
      execFile(process.execPath, [script, 'say', hex], { windowsHide: true, timeout: 100_000 }, () => {});
    });
  } catch {
    // nothing is said
  }
}

/** What stdin holds, or nothing when it is over the limit. */
async function readInput() {
  let got = Buffer.alloc(0);
  for await (const piece of process.stdin) {
    got = Buffer.concat([got, piece]);
    if (got.length > STDIN_BYTES) return '';
  }
  return got.toString('utf8');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , mode, more] = process.argv;
  if (mode === 'drop') {
    dropSays(homedir(), process.argv.slice(3));
  } else if (mode === 'progress' && more === undefined) {
    const answer = await sayProgress(homedir(), await readInput());
    console.log(answer);
  } else if (mode === undefined) {
    sayNudge();
  }
}
