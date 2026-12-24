// The harness in a member's terminal, for the tests (docs/adr/0094): node fake-terminal.mts <folder> <words...>. It writes
// what it got to <folder>/terminal.jsonl and stays, as a harness at work does, until the test makes <folder>/close.

import { appendFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { isRunning, until } from './wait.mts';

const [folder, ...words] = process.argv.slice(2);
/** Whether an agent of the member still runs. Asked before anything else is done here. */
const isBeside = readFileSync(join(folder, 'seen.jsonl'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)).some(({ cwd, pid }) => cwd && isRunning(pid));
appendFileSync(join(folder, 'terminal.jsonl'), `${JSON.stringify({ pid: process.pid, words, isBeside, cwd: process.cwd(), member: process.env.GRIMOIRE_BRIGADE_MEMBER, isTty: process.stdout.isTTY === true, at: Date.now() })}\n`);
if (process.stdout.isTTY) {
  // A real window: its title is for the test to find it by, and it is in the middle of a turn until it closes.
  if (process.platform === 'win32') process.title = basename(folder);
  else process.stdout.write(`\x1b]0;${basename(folder)}\x07`);
  process.stdout.write('working ');
}
await until(() => existsSync(join(folder, 'close')), 'the test closes the terminal');
appendFileSync(join(folder, 'closed.jsonl'), `${JSON.stringify({ at: Date.now() })}\n`);
rmSync(join(folder, 'close'), { force: true });
