// The turn trace (GRIM-429 S3, docs/adr/0087): one JSON line for each turn a gate
// opens, on the PC's mic and on every phone, saying which stage kept or dropped it
// and how long each stage took. The words heard are in it only while debug mode
// (`debugTrace`) is on, and turning it off deletes the whole trace. It stays on
// this computer: nothing here reads it back but the check for words at start, and
// no tool, page or relay sends it anywhere (S3.5).
//
// A write that fails is skipped: the trace never delays, drops or changes a turn.

import { appendFileSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { oldTracePath, tracePath } from './lib.mjs';

export { oldTracePath, tracePath };

// A line's `text` key, never inside a value: JSON escapes the quote marks there.
const HAS_TEXT = /[{,]"text":/;

/** The number of words in a turn's text. */
export const wordCount = text => String(text).trim().split(/\s+/u).filter(Boolean).length;

/** Deletes both trace files. One that cannot be deleted is left. */
export function clearTrace(home) {
  for (const path of [tracePath(home), oldTracePath(home)]) {
    try {
      rmSync(path, { force: true });
    } catch {
      // Nothing more can be done here; the next start looks again.
    }
  }
}

/** Does either trace file hold a heard word? */
export function traceHasWords(home) {
  for (const path of [tracePath(home), oldTracePath(home)]) {
    try {
      if (HAS_TEXT.test(readFileSync(path, 'utf8'))) return true;
    } catch {
      // Not there, or not readable: nothing to delete.
    }
  }
  return false;
}

/**
 * The trace's writer. At `max` bytes the file is renamed to trace.1.jsonl, replacing the old one,
 * and a new file starts, so two files at most stay on disk (S3.2).
 */
export function makeTrace({ home, max }) {
  const path = tracePath(home);
  let size = null; // the file's size as last known; null when it must be asked again
  return {
    write(record) {
      try {
        const line = `${JSON.stringify(record)}\n`;
        const bytes = Buffer.byteLength(line);
        if (size === null) {
          try {
            size = statSync(path).size;
          } catch {
            size = 0;
          }
        }
        if (size > 0 && size + bytes > max) {
          renameSync(path, oldTracePath(home));
          size = 0;
        }
        appendFileSync(path, line, { mode: 0o600 });
        size += bytes;
      } catch {
        size = null;
      }
    },
    clear() {
      clearTrace(home);
      size = null;
    },
  };
}
