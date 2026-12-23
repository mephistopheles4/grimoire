// A spoken line for the person, said without the session: grimoire's mod runs this, never the model.
//
//   node nudge.mjs           "I need your OK on screen.", when Claude Code is about to wait on a
//                            permission prompt; at most once every 20 seconds
//   node nudge.mjs progress now | progress last | progress
//                            when a progress beat found no tool call to carry it (one long call, or a
//                            long stretch of thinking); the mod runs it once per beat. With `now` or `last` it reads the step's words
//                            from stdin, at most 200 bytes, and says "Still working. Current step:
//                            <words>." or "Still working. Last step: <words>."; with neither, or with
//                            words that fail the filter below, "Still working on it."
//   node nudge.mjs drop <8 hex>...  speaks nothing: it deletes the say files of a line that the mod held
//
// It speaks through the listener the way the session's own `say` does: a say file in the observe
// folder, then `listen.mjs say <8 hex>`. It never answers the prompt, takes no argument but the
// words above, since spoken words never pass through a command line, and with no live listener does
// nothing. With the voice muted the listener plays nothing, as for any line.

import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { observeDir, runDir, ensureState, statusPath } from './lib.mjs';

export const LINES = { nudge: 'I need your OK on screen.', progress: 'Still working on it.' };
const STEP = { now: 'Current', last: 'Last' };
const STDIN_BYTES = 200;
export const FRESH_MS = 10_000; // the status file is touched every 2 s while a listener runs
export const EVERY_MS = 20_000;
export const MARKER = 'nudge.stamp';

/**
 * A step's description as it may be spoken, or undefined: 3 to 80 characters of plain words, with no
 * path, digit, flag or code, and no capitalised name after the first word. The mod holds the same
 * filter in `brigade/voice-relay.ts`, since it imports nothing from a skill; a test holds the two to
 * the same answers.
 */
export function stepWords(said) {
  if (typeof said !== 'string') return undefined;
  const text = said.trim().replace(/\.$/, '');
  if (text.length < 3 || text.length > 80 || !/^[A-Za-z][A-Za-z ,'-]*$/.test(text)) return undefined;
  const [first = '', ...later] = text.split(/[ ,]+/);
  if ([first, ...later].some(w => w.length > 20 || !/^[A-Za-z']*(?:[A-Za-z]-[A-Za-z][A-Za-z']*)?$/.test(w))) return undefined;
  if (/[a-z].*[A-Z]/.test(first) || later.some(w => /[A-Z]/.test(w) && !/^[A-Z]{1,5}$/.test(w))) return undefined;
  return /^.['-]?[A-Z]/.test(text) ? text : text.charAt(0).toLowerCase() + text.slice(1);
}

/** The progress line for a step: `when` is `now` or `last`. Words that fail the filter give the fixed line. */
function stepLine(when, said) {
  const words = stepWords(said);
  return words === undefined ? LINES.progress : `Still working. ${STEP[when]} step: ${words}.`;
}

/**
 * Says one line, or nothing: the mode's fixed line, or `line` in its place. `speak(hex)` runs
 * `listen.mjs say <hex>`; the caller injects it so a test never opens a listener. Returns what
 * happened: `spoke`, `no-listener` or `too-soon`.
 */
export function nudge(home, mode, speak, now = Date.now(), line = LINES[mode]) {
  if (typeof mode !== 'string' || !Object.hasOwn(LINES, mode)) return 'no-listener';
  try {
    if (now - statSync(statusPath(home)).mtimeMs > FRESH_MS) return 'no-listener';
  } catch {
    return 'no-listener';
  }
  ensureState(home);
  if (mode === 'nudge') {
    // A nudge within the last few seconds is enough: the marker's mtime says when.
    const marker = join(runDir(home), MARKER);
    try {
      if (now - statSync(marker).mtimeMs < EVERY_MS) return 'too-soon';
    } catch {
      // no marker yet
    }
    writeFileSync(marker, '');
  }
  const hex = randomBytes(4).toString('hex');
  writeFileSync(join(observeDir(home), `say-${hex}.txt`), line);
  speak(hex);
  return 'spoke';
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

/** The first 200 bytes of stdin. */
async function readWords() {
  let got = Buffer.alloc(0);
  for await (const piece of process.stdin) {
    got = Buffer.concat([got, piece]);
    if (got.length >= STDIN_BYTES) break;
  }
  return got.subarray(0, STDIN_BYTES).toString('utf8');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , mode = 'nudge', when, ...rest] = process.argv;
  if (mode === 'drop') {
    dropSays(homedir(), process.argv.slice(3));
    process.exit(0);
  }
  const step = mode === 'progress' && when !== undefined && Object.hasOwn(STEP, when);
  if (rest.length > 0 || !Object.hasOwn(LINES, mode) || (when !== undefined && !step)) process.exit(0);
  try {
    const line = step ? stepLine(when, await readWords()) : LINES[mode];
    const script = join(dirname(fileURLToPath(import.meta.url)), 'listen.mjs');
    const out = nudge(homedir(), mode, hex => {
      execFile(process.execPath, [script, 'say', hex], { windowsHide: true, timeout: 100_000 }, () => process.exit(0));
    }, Date.now(), line);
    if (out !== 'spoke') process.exit(0);
  } catch {
    process.exit(0);
  }
}
