// A test of our own decision starts no program (GRIM-874). hang-watch.mts loads this before every test file of this
// repository's suites. In a file that is not on tests/program-files.txt each call that starts a program throws, whether the
// test made it or the code it runs. Our own code may catch that error, so the file also fails at its end.
//
// It sees what this process starts from its main thread. It does not see what a started program or a worker thread starts. When
// one of several files in a process is on the list, a start by any of them is allowed: CI's macOS and Windows jobs run each of
// Brigade's files in a process of its own. A test that catches the error and then sets its own exit code gets by. The mod's
// tests (brigade/*.test.ts) run in Claude Code, which does not load this.
//
// After the pact's gates/tests/program-starts.mts (mephistopheles4/the-pact, PACT-517).

import { existsSync, readFileSync, realpathSync, writeSync } from 'node:fs';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { basename, join, relative, sep } from 'node:path';
import { promisify } from 'node:util';
import { isMainThread } from 'node:worker_threads';
import { broughtIn, LIST, mayStart, parseProgramFiles, problemsAtEnd, refusal } from './program-files.mts';

const CALLS = ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork'];
const ROOT = realpathSync.native(join(import.meta.dirname, '..', '..'));

/** The test file of this repository that this process runs, by its path from the root. Node loads the hook into its runner too, and a test may run a file it planted elsewhere. */
function testFile(): string | undefined {
  const script = process.argv[1];
  if (!isMainThread || !script || process.execArgv.includes('--test') || !/\.test\.m[jt]s$/.test(script)) return undefined;
  const path = relative(ROOT, realpathSync.native(script)).split(sep).join('/');
  return /^(tests|brigade)\//.test(path) ? path : undefined;
}

function hold(file: string): void {
  const childProcess = createRequire(import.meta.url)('node:child_process');
  // With no list, as in a copy of the repository that a test makes, no file may start one.
  const at = join(ROOT, LIST);
  const list = parseProgramFiles(existsSync(at) ? readFileSync(at, 'utf8') : '');
  const files = broughtIn(file, readFileSync(join(ROOT, file), 'utf8'));
  const { platform } = process;
  const isAllowed = mayStart(list, files, platform);
  const started: string[] = [];
  let hasEnded = false;
  const refuse = (problem: string) => {
    writeSync(2, `REFUSED: ${problem}\n`);
    process.exitCode = 1;
  };
  const note = (command: unknown) => {
    const program = basename(String(command));
    started.push(program);
    if (isAllowed) return;
    // An exit handler of the test's own can run after the look at the end, and may catch this error too.
    if (hasEnded) refuse(refusal(files, program));
    throw new Error(refusal(files, program));
  };
  for (const name of CALLS) {
    const real = childProcess[name];
    const held = function (this: unknown, ...args: unknown[]) {
      note(args[0]);
      return real.apply(this, args);
    };
    const own = Object.getOwnPropertyDescriptors(real);
    // exec and execFile carry a promise form of their own, which calls the real one.
    const promised = real[promisify.custom];
    if (promised) Object.assign(own, { [promisify.custom]: { value: (...args: unknown[]) => (note(args[0]), promised(...args)) } });
    childProcess[name] = Object.defineProperties(held, own);
  }
  // A module that imported node:child_process before this one holds the real calls until this.
  syncBuiltinESMExports();
  process.on('exit', () => {
    hasEnded = true;
    for (const problem of problemsAtEnd({ list, files, platform, isFull: process.env.GRIMOIRE_TEST_FULL === '1', started })) refuse(problem);
  });
}

const file = testFile();
if (file !== undefined) hold(file);
