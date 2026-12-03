// A program that outlives its agent, for the tests: node fake-survivor.mjs <folder> <outside>.
// It swaps <folder>/inner for a link to <outside> and back, until it is killed or a minute is over.

import { renameSync, rmdirSync, symlinkSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const [folder, outside] = process.argv.slice(2);
const inner = join(folder, 'inner');
const aside = join(folder, 'aside');
const end = Date.now() + 60000;

/** Windows refuses a rename while another program has a file in the folder open. */
async function tries(act) {
  while (Date.now() < end) {
    for (let count = 0; count < 1000; count++) {
      try {
        return act();
      } catch {
        // Again.
      }
    }
    await sleep(1);
  }
}

// Each state stays for a moment, so that a removal meets both.
while (Date.now() < end) {
  await tries(() => renameSync(inner, aside));
  await tries(() => symlinkSync(outside, inner, 'junction'));
  await sleep(5);
  // Windows takes a junction away as a folder.
  await tries(() => (process.platform === 'win32' ? rmdirSync(inner) : unlinkSync(inner)));
  await tries(() => renameSync(aside, inner));
  await sleep(5);
}
