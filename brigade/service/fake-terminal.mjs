// The harness in a member's terminal, for the tests (docs/adr/0094): node fake-terminal.mjs <folder> <words...>. It writes
// what it got to <folder>/terminal.jsonl and stays, as a harness at work does, until the test makes <folder>/close.

import { appendFileSync, existsSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { until } from './wait.mjs';

const [folder, ...words] = process.argv.slice(2);
appendFileSync(join(folder, 'terminal.jsonl'), `${JSON.stringify({ pid: process.pid, words, cwd: process.cwd(), member: process.env.GRIMOIRE_BRIGADE_MEMBER, isTty: process.stdout.isTTY === true, at: Date.now() })}\n`);
if (process.stdout.isTTY) {
  // A real window: its title is for the test to find it by, and it is in the middle of a turn until it closes.
  if (process.platform === 'win32') process.title = basename(folder);
  else process.stdout.write(`\x1b]0;${basename(folder)}\x07`);
  process.stdout.write('working ');
}
await until(() => existsSync(join(folder, 'close')), 'the test closes the terminal');
rmSync(join(folder, 'close'), { force: true });
