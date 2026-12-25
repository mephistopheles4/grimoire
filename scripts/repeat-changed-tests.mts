#!/usr/bin/env node
// A test that fails now and then is caught on the pull request that brings it (GRIM-732).
//
//   node scripts/repeat-changed-tests.mts linux|macos|windows-service|mod
//
// Runs each test file that the pull request adds or changes TIMES more times, one after the other, and exits 1 when one
// of those runs fails. It is a step of the jobs in .github/workflows/check.yml, after the step that runs every test once.
// It never runs a failed test again to get a pass: one failure among the runs is the answer.
//
// **Which files.** `linux` takes every Node test. `macos` and `windows-service` take the ones that job names in check.yml,
// as the others are not written for that system. `mod` takes the mod's own tests, brigade/*.test.ts and *.test.tsx, which
// Claude Code runs.
//
// **The time.** All of it takes at most about BUDGET_MS. Small files go first, so that a large one takes no other file's
// time, and what the time did not allow is named, never passed over in silence. A run that takes ten times as long as the
// runs before it hangs, and counts as failed.

import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { testsRunBy } from './lib/ci-routes.mts';

const TIMES = 5;
const BUDGET_MS = 120_000;
/** How far a run that has begun may go past the budget, and the least time a run gets before it counts as one that hangs. */
const GRACE_MS = 30_000;

const NODE_TEST = /\.test\.m[jt]s$/;
const MOD_TEST = /^brigade\/[^/]+\.test\.tsx?$/;

/**
 * One run of a file: whether it passed, or `undefined` when its time ended first, what it printed, and its failed tests
 * alone, each with its whole message.
 */
export type Run = { passed: boolean | undefined; output: string; failures?: string };
type Given = { files: string[]; run: (file: string, limitMs: number) => Run; say?: (line: string) => void; now?: () => number; budgetMs?: number };

/** The names of the tests that failed, from Node's TAP output or from Claude Code's `(fail) name [2.10ms]`. */
export const failedTests = (output: string) =>
  [...new Set([...output.matchAll(/^\s*(?:not ok \d+ - (.+?)(?: # .*)?|\(fail\) (.+?)(?: \[[\d.]+m?s\])?)$/gm)].map(([, node, mod]) => node ?? mod))];

/** How many tests a run skipped, as one that waits for a program or a setting the job does not give it. */
const skipped = (output: string) => Number(/^# skipped (\d+)$/m.exec(output)?.[1] ?? 0);

/** Runs each file again and again, and says what came of it. True when no run failed. */
export function repeat({ files, run, say = console.log, now = Date.now, budgetMs = BUDGET_MS }: Given): boolean {
  const end = now() + budgetMs;
  let isClean = true;
  for (const file of files) {
    let runs = 0;
    let failed = 0;
    let longest = 0;
    let firstFailure = '';
    let messages = '';
    let skips = 0;
    while (runs < TIMES && now() + longest < end) {
      const began = now();
      const left = end + GRACE_MS - began;
      const { passed, output, failures = '' } = run(file, runs === 0 ? left : Math.min(left, Math.max(GRACE_MS, 10 * longest)));
      const took = now() - began;
      // Cut off. It failed if a test had, or if it took far longer than the runs before it. Else the file is too long for the time left.
      const isHung = passed === undefined && runs > 0 && took > 2 * longest;
      if (passed === undefined && !isHung && failedTests(output).length === 0) break;
      runs++;
      skips = skipped(output);
      if (!isHung) longest = Math.max(longest, took);
      if (passed) continue;
      if (failed++ > 0) continue;
      messages = failures.trimEnd();
      firstFailure = isHung ? `${output}\nThe run did not end in ${Math.round(took / 1000)} s, and the longest before it took ${Math.round(longest / 1000)} s.` : output;
    }
    if (failed > 0) {
      isClean = false;
      // The end of the output, for what the tests and the runner said last, then every message whole: in a long file they stand
      // far above that end (GRIM-754).
      const ending = firstFailure.split('\n').slice(-150).join('\n');
      say(messages ? `${ending}\nThe failed tests of that run, each with its whole message:\n${messages}` : ending);
      say(`FAILED: ${file} failed ${failed} of ${runs} runs: ${failedTests(firstFailure).join('; ') || 'its output is above'}`);
    } else if (runs > 0) say(`ok: ${file} passed ${runs} of ${runs} runs${skips > 0 ? `, each with ${skips} skipped` : ''}`);
    if (runs < TIMES) say(runs === 0 ? `LEFT OUT: ${file}, as the time for this step was over` : `NOTE: ${file} ran ${runs} times and not ${TIMES}, as the time for this step was over`);
  }
  if (!isClean) say('NEXT: fix the test in this pull request, or the code it found wrong. Do not start the job again to get a pass. When the test is not yours, open a ticket that names it.');
  return isClean;
}

/** The files among `changed` that `job` repeats. `workflow` is the text of check.yml. */
export function filesFor(job: string, changed: string[], workflow: string): string[] {
  if (job === 'mod') return changed.filter(file => MOD_TEST.test(file));
  const tests = changed.filter(file => NODE_TEST.test(file));
  if (job === 'linux') return tests;
  const block = workflow.split(/^(?=  [\w-]+:\r?$)/m).find(part => part.startsWith(`  ${job}:`));
  const named = new Set(testsRunBy(block ?? '').tests.map(({ path }) => path));
  if (named.size === 0) throw new Error(`check.yml has no job ${job} that names a test`);
  return tests.filter(file => named.has(file));
}

type Ran = Pick<ReturnType<typeof spawnSync>, 'status' | 'signal' | 'error' | 'stdout' | 'stderr'>;
const ranAs = ({ status, signal, error, stdout, stderr }: Ran, failures: string): Run => {
  const isOver = (error as NodeJS.ErrnoException | undefined)?.code === 'ETIMEDOUT';
  if (error && !isOver) throw error;
  return { passed: isOver ? undefined : status === 0 && signal === null, output: `${stdout}${stderr}`, failures };
};
const MOST_OUTPUT = 64 * 1024 * 1024;

/** A run of one Node test file, as CI's own steps run it. */
export function runNode(file: string, limitMs: number): Run {
  // The runner reads this variable as "a runner started me", which is so in a test of this script.
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  const watch = new URL('./lib/hang-watch.mts', import.meta.url).href;
  const failedOnly = new URL('./lib/failed-only.mts', import.meta.url).href;
  const ran = spawnSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', `--import=${watch}`, '--test', '--test-timeout=300000',
    '--test-reporter=tap', '--test-reporter-destination=stdout', `--test-reporter=${failedOnly}`, '--test-reporter-destination=stderr', file],
    { encoding: 'utf8', timeout: limitMs, maxBuffer: MOST_OUTPUT, env: { ...env, GRIMOIRE_IN_TEST: '1' } });
  return ranAs({ ...ran, stderr: '' }, ran.stderr);
}

/**
 * A run of the mod's tests, from what Claude Code printed. On stdout it says each message under its test, so its failures are
 * all but the lines of the tests that passed; what the tests print themselves is on stderr. It prints nothing before a file
 * ends, so a run cut off has no message to show.
 */
export const modRun = (ran: Ran): Run => ranAs(ran, `${ran.stdout ?? ''}`.replace(/^\(pass\) .*\r?\n/gm, ''));

/** Runs of one test file of the mod. Claude Code runs every test file of a folder, so each runs in a copy that holds no other. */
function modRunner(copy: string) {
  cpSync('.', copy, { recursive: true, filter: from => !['.git', 'node_modules', 'tests'].includes(basename(from)) });
  const clear = () => {
    for (const name of readdirSync(join(copy, 'brigade'))) if (/\.test\.tsx?$/.test(name)) rmSync(join(copy, 'brigade', name));
  };
  return (file: string, limitMs: number): Run => {
    clear();
    cpSync(file, join(copy, file));
    return modRun(spawnSync('claude', ['plugin', 'test', '.'], { cwd: copy, encoding: 'utf8', timeout: limitMs, maxBuffer: MOST_OUTPUT }));
  };
}

function main(job: string | undefined): number {
  if (!['linux', 'macos', 'windows-service', 'mod'].includes(job ?? '')) {
    console.error('REFUSED: the job is one of linux, macos, windows-service and mod.\nNEXT: run `node scripts/repeat-changed-tests.mts linux`.');
    return 1;
  }
  // The checkout of a pull request is its merge with the base, so the first parent is the base.
  const diff = spawnSync('git', ['diff', '--name-only', '-z', '--no-renames', '--diff-filter=AM', 'HEAD^1', 'HEAD'], { encoding: 'utf8' });
  if (diff.status !== 0) {
    console.error(`REFUSED: git cannot say what the pull request changed: ${diff.stderr.trim()}\nNEXT: check out the merge commit with \`fetch-depth: 2\` or more.`);
    return 1;
  }
  const files = filesFor(job!, diff.stdout.split('\0').filter(Boolean), readFileSync('.github/workflows/check.yml', 'utf8'))
    .sort((a, b) => statSync(a).size - statSync(b).size);
  if (files.length === 0) {
    console.log('ok: the pull request adds or changes no test file that this job runs');
    return 0;
  }
  if (job !== 'mod') return repeat({ files, run: runNode }) ? 0 : 1;
  const copy = mkdtempSync(join(tmpdir(), 'grimoire-mod-'));
  try {
    return repeat({ files, run: modRunner(copy) }) ? 0 : 1;
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
}

if (import.meta.main) process.exitCode = main(process.argv[2]);
