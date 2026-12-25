// The test-hygiene lint's configuration (GRIM-554, from GRIM-301, GRIM-468, GRIM-488, GRIM-491, GRIM-492). No test may
// pass or fail by how busy the machine is, and a test runs the code rather than reading it (CONTRIBUTING.md, "Wait for the
// event, not for a time" and "Test what the code does"). lint/check.mts writes this as JSON for the locked Oxlint in
// the folder GRIMOIRE_LINT_DIR names (GRIM-686), so this file imports no package.
//
// No comment lifts a rule. Oxlint can be told to pass over `eslint-disable`, but obeys `oxlint-disable` and has no setting
// against it, so the recorder notes each comment that tries to set a rule, and lint/check.mts refuses it. The one file
// that may name a timer is brigade/service/wait.mts, whose waits take no time from their caller.
//
// Each check of the tokenizer guard that GRIM-554 replaced (its rules 1 to 7), and what keeps it now:
//   1. No timer: setTimeout or setInterval by its bare name or off any object but a made-up window or clock (hygiene/timer,
//      and the pact's no-restricted-globals and -properties); by its text in brackets (hygiene/timer); the timers module
//      (no-restricted-imports, the pact's require and import() selectors, and hygiene/timer for its name in any string);
//      Atomics, scheduler, AbortSignal.timeout (hygiene/timer, no-restricted-properties); the global object handed on
//      whole (hygiene/timer); a timer or a sleep in a program a test writes as text, but for the interval that does
//      nothing and keeps it alive (hygiene/timer).
//   2. No stopwatch: performance.now, hrtime, timeStamp (hygiene/stopwatch, no-restricted-properties); Date.now handed on
//      uncalled (hygiene/stopwatch).
//   3. No limit on elapsed time, under or over, in place or kept in a name or a field, nor in expect(...).toBeLessThan;
//      no read of the clock compared with a moment (hygiene/limit, and the pact's limit selector).
//   4. No deadline of its own: until, untilEnded and comes, by any name imported, take no time; ask, say, within and
//      raced none under LONG_MS (hygiene/deadline).
//   5. No `timeout:` under LONG_MS but a harness hook's, and no spawnSync, execFileSync or execSync without one
//      (hygiene/timeout, and the pact's timeout selector).
//   6. No copy of until, untilEnded, comes or shortTmp (hygiene/copy, and the pact's copy selector).
//   7. No test reads a shipped code file or a prompt as text, but for the pairs in lint/reads-source.mts (the recorder in
//      lint/hygiene.mts, resolved in lint/check.mts).
// The pact's selectors add console.time, timeEnd and timeLog, which the old guard did not name.
//
// What the lint does not see, as it reads code and runs nothing:
//   - a name put together at run time, such as globalThis['set' + 'Timeout'];
//   - a timer in a file outside tests/ and brigade/ that a test imports;
//   - a short time given to the product as a setting, such as `idleMs: 600`, that the test must then beat;
//   - a count of turns of the event loop that stands in for a wait;
//   - a wait in a language other than JavaScript or TypeScript, but for the shell and Python sleeps it reads in text;
//   - a call whose function stands under a cast, such as `(until as any)(check, 'x', 70)`, but for the pact's selectors;
//   - a time passed in a name that is not a `const` of the same file;
//   - for rule 7: a path that came from a list of a folder, as a function's argument or from a function; a read through
//     openSync; a computed name or a copy of the file; a function turned into text with String; a read by another
//     program; a search over a page built from our source; a match on prompt text that a module exports; and a new check
//     of a phrase in a test file already paired with that file.
import { fileURLToPath } from 'node:url';
import { castSyntax, copySyntax, limitSyntax, stopwatchProps, timeoutSyntax, timerGlobals, timerImports, timerProps, timerSyntax, typeOnlySyntax } from './pact-selectors.mjs';

const SCRIPT = String.raw`\.(?:mjs|js|cjs|mts|cts|ts|tsx)$`;
/** The files the tests are made of: in tests/ every script, and in brigade/ the test files and the plain modules. */
const FILES = [new RegExp(`^tests/.*${SCRIPT}`), new RegExp(`^brigade/.*\\.test${SCRIPT}`), /^brigade\/.*\.(?:mjs|cjs|mts|cts)$/, /^brigade\/test-kit\.ts$/];
export const isTestFile = (rel: string) => FILES.some(one => one.test(rel)) && !/(?:^|\/)node_modules\//.test(rel);
/** One file of each kind that FILES must take in, so a kind that falls out of it is refused. */
export const MUST_READ = ['tests/old-scripts.test.mts', 'tests/incantation-listen-fixture.mts', 'brigade/service/fake-agent.mts', 'brigade/set-roster.test.ts', 'brigade/warning.test.tsx', 'brigade/test-kit.ts'];
const WAITS = 'brigade/service/wait.mts';

/**
 * The config for one run in `root`, with the path of the package that holds ESLint's own rules and the file the recorder
 * adds its records to. Every rule holds in every file the run names. The rules ESLint has too are ESLint's: Oxlint has no
 * no-restricted-syntax of its own, and its own versions of the others put our message in another field. hygiene/timer sees
 * all that no-restricted-globals and -imports see in the canary, so it does not notice when one of those two stops.
 */
export function configFor({ root, eslintRules, records }: { root: string; eslintRules: string; records: string }) {
  const rules = ({ timers = true } = {}) => ({
    'eslint-js/no-restricted-globals': timers ? ['error', ...timerGlobals] : 'off',
    'eslint-js/no-restricted-imports': timers ? ['error', { paths: timerImports }] : 'off',
    'eslint-js/no-restricted-properties': timers ? ['error', ...timerProps, ...stopwatchProps] : 'off',
    'eslint-js/no-restricted-syntax': ['error', ...(timers ? [...castSyntax, ...typeOnlySyntax, ...timerSyntax, ...copySyntax, ...limitSyntax] : []), ...timeoutSyntax],
    'hygiene/timer': timers ? 'error' : 'off',
    'hygiene/stopwatch': timers ? 'error' : 'off',
    'hygiene/limit': timers ? 'error' : 'off',
    'hygiene/copy': timers ? 'error' : 'off',
    'hygiene/deadline': 'error',
    'hygiene/timeout': 'error',
    'hygiene/record': ['error', { to: records }],
  });
  // A folder's own name may hold a sign that means something in a glob, such as a bracket.
  const folder = root.replaceAll('\\', '/').replace(/[[\]{}*?!]/g, one => `\\${one}`);
  return {
    plugins: [],
    categories: { correctness: 'off' },
    options: { respectEslintDisableDirectives: false },
    jsPlugins: [
      { name: 'hygiene', specifier: fileURLToPath(new URL('./hygiene.mts', import.meta.url)) },
      { name: 'eslint-js', specifier: eslintRules },
    ],
    rules: rules(),
    // The shared wait may name a timer, read the clock and write the wait; it keeps the deadline and timeout rules.
    overrides: [{ files: [`${folder}/${WAITS}`], rules: rules({ timers: false }) }],
  };
}
