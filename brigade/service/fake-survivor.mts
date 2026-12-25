// A program that outlives its agent, for the tests: node fake-survivor.mts <folder> <outside>.
// It swaps <folder>/inner for a link to <outside> and back, until it is killed or <folder> is gone.

import { existsSync, renameSync, rmdirSync, symlinkSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

const [folder, outside] = process.argv.slice(2);
const inner = join(folder, 'inner');
const aside = join(folder, 'aside');
const turn = () => new Promise(done => setImmediate(done));

/** Windows refuses a rename while another program has a file in the folder open. */
async function tries(act: () => void) {
  while (existsSync(folder)) {
    for (let count = 0; count < 1000; count++) {
      try {
        return act();
      } catch {
        // Again.
      }
    }
    await turn();
  }
}

// Each state stays for some turns, so that a removal meets both.
const stays = async () => {
  for (let count = 0; count < 500; count++) await turn();
};
while (existsSync(folder)) {
  await tries(() => renameSync(inner, aside));
  await tries(() => symlinkSync(outside, inner, 'junction'));
  await stays();
  // Windows takes a junction away as a folder.
  await tries(() => (process.platform === 'win32' ? rmdirSync(inner) : unlinkSync(inner)));
  await tries(() => renameSync(aside, inner));
  await stays();
}
