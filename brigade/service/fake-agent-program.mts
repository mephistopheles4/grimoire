// The fake agent as a program of its own: node fake-agent-program.mts <folder> (./fake-agent.mts).

import { writeSync } from 'node:fs';
import { fakeAgent } from './fake-agent.mts';
import { stayOpen } from './wait.mts';

const [folder, ...args] = process.argv.slice(2);
fakeAgent({
  folder, args, pid: process.pid, cwd: process.cwd(), env: process.env, input: process.stdin,
  write: text => void writeSync(1, text), error: text => void writeSync(2, text), stays: stayOpen, exit: code => process.exit(code), isOver: () => false,
});
