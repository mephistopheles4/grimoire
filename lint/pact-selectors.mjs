// The pact's test-hygiene selectors, for ESLint's own no-restricted-* rules.
// Source: mephistopheles4/the-pact, eslint/eslint.config.mjs at 5e067a3c917a03e3a893ace85199e461a1aff199 (PACT-319, PR 921).
//
// A vendored copy: the pact's config is no package. To update it, copy the lists from that file at a newer commit, set
// the commit here, and keep the messages on grimoire's `say`, whose NEXT steps name grimoire's files. Left out on purpose:
// the pact's `source` selectors, as grimoire's rule 7 resolves a path through names and imported helpers instead
// (lint/hygiene.mts, makeRecorder); setImmediate, which grimoire's tests use to let one turn of the event loop pass, an
// order and no time; two selectors that refuse what grimoire's guard has always let by, `Date.now`
// handed on with `.mock` after it (a mocked clock's own handle) and `Date.now()` less any call, such as
// `Date.now() - Date.parse(when)`, a moment and no elapsed time; and the paths its config is applied to.
import { say } from './hygiene.mts';

const TIMER_NAMES = ['setTimeout', 'setInterval'];
const TIMERS_MODULE = /^(node:)?timers(\/promises)?$/;
export const timerGlobals = TIMER_NAMES.map(name => ({ name, message: say('timer', name) }));
export const timerImports = ['timers', 'node:timers', 'timers/promises', 'node:timers/promises'].map(name => ({ name, message: say('timer', 'the timers module') }));
export const timerProps = [
  ...TIMER_NAMES.map(property => ({ object: 'globalThis', property, message: say('timer', property) })),
  { object: 'Atomics', property: 'wait', message: say('timer', 'Atomics.wait') },
  { object: 'Atomics', property: 'waitAsync', message: say('timer', 'Atomics.waitAsync') },
  { object: 'scheduler', property: 'wait', message: say('timer', 'scheduler.wait') },
  { object: 'AbortSignal', property: 'timeout', message: say('timer', 'AbortSignal.timeout') },
];
export const stopwatchProps = [
  { object: 'performance', property: 'now', message: say('stopwatch', 'performance.now') },
  { object: 'process', property: 'hrtime', message: say('stopwatch', 'process.hrtime') },
  { object: 'console', property: 'time', message: say('stopwatch', 'console.time') },
  { object: 'console', property: 'timeEnd', message: say('stopwatch', 'console.timeEnd') },
  { object: 'console', property: 'timeLog', message: say('stopwatch', 'console.timeLog') },
];

const DATE_NOW = "CallExpression[callee.object.name='Date'][callee.property.name='now']";
const SPAWNS = 'spawnSync|execFileSync|execSync|spawn|execFile|exec|fork';
export const timerSyntax = [
  { selector: `CallExpression[callee.name='require'][arguments.0.value=${TIMERS_MODULE}]`, message: say('timer', 'the timers module') },
  { selector: `ImportExpression[source.value=${TIMERS_MODULE}]`, message: say('timer', 'the timers module') },
];
export const limitSyntax = [
  { selector: `BinaryExpression[operator=/^[<>]=?$/]:has(> ${DATE_NOW})`, message: say('limit', 'a clock read compared') },
];
export const timeoutSyntax = [
  { selector: `CallExpression:matches([callee.name=/^(${SPAWNS}|test|it|describe)$/], [callee.property.name=/^(${SPAWNS})$/]) > ObjectExpression > Property[key.name='timeout'][value.value<60000]`, message: say('timeout', 'a timeout under 60 s') },
];
export const copySyntax = [
  { selector: ':matches(FunctionDeclaration, VariableDeclarator)[id.name=/^(until|untilEnded|comes)$/]', message: say('copy', 'a copy of the shared wait') },
];
