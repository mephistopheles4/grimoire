// The pact's test-hygiene selectors, for the no-restricted-* rules.
// Source: mephistopheles4/the-pact, gates/testlint/oxlint.config.mts at PENDING (PACT-471).
//
// A vendored copy: the pact's config is no package. To update it, copy the lists from that file at a newer commit, set
// the commit here, and keep the messages on grimoire's `say`, whose NEXT steps name grimoire's files. Left out on purpose:
// the pact's `source` selectors, as grimoire's rule 7 resolves a path through names and imported helpers instead
// (lint/hygiene.mts, its record rule); setImmediate, which grimoire's tests use to let one turn of the event loop pass, an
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

// A cast is a node of its own to a selector, so `(globalThis as any).setTimeout` is no member of globalThis. The two
// helpers below take a node as it stands or under one or two casts; two is `as unknown as T`.
const CAST = ':matches(TSAsExpression, TSSatisfiesExpression, TSNonNullExpression)';
/** An attribute test on the node a path of fields leads to, with a cast allowed at each field. */
const at = (path, test, depths = ['', '.expression', '.expression.expression']) => {
  const paths = path.split(' ').reduce((all, field) => all.flatMap(p => depths.map(d => `${p}${field}${d}.`)), ['']);
  return `:matches(${paths.map(p => `[${p}${test}]`).join(', ')})`;
};
/** `child` directly under `parent`, or with casts between them. */
const down = (parent, child, field = '') =>
  `:matches(${parent} > ${child}${field}, ${parent} > ${CAST}${field} > ${child}, ${parent} > ${CAST}${field} > ${CAST} > ${child})`;

/** The properties above where a cast hides the object from no-restricted-properties. */
export const castSyntax = [...timerProps, ...stopwatchProps].flatMap(({ object, property, message }) => {
  const cast = (field) => at(field, `name='${object}'`, ['.expression', '.expression.expression']);
  return [
    { selector: `MemberExpression:matches([property.name='${property}'], [property.value='${property}'])${cast('object')}`, message },
    { selector: `:matches(VariableDeclarator${cast('init')}, :matches(AssignmentExpression, AssignmentPattern)${cast('right')}) > ObjectPattern > Property[key.name='${property}']`, message },
  ];
});
export const timerSyntax = [
  { selector: `CallExpression${at('callee', "name='require'")}${at('arguments.0', `value=${TIMERS_MODULE}`)}`, message: say('timer', 'the timers module') },
  { selector: `ImportExpression${at('source', `value=${TIMERS_MODULE}`)}`, message: say('timer', 'the timers module') },
];
const clockRead = (side) => `${at(`${side} callee`, "property.name='now'")}${at(`${side} callee object`, "name='Date'")}`;
export const limitSyntax = [
  { selector: `BinaryExpression[operator=/^[<>]=?$/]:matches(${clockRead('left')}, ${clockRead('right')})`, message: say('limit', 'a clock read compared') },
];
const SPAWNS = 'spawnSync|execFileSync|execSync|spawn|execFile|exec|fork';
const TIMED_CALL = `CallExpression:matches(${at('callee', `name=/^(${SPAWNS}|test|it|describe)$/`)}, ${at('callee', `property.name=/^(${SPAWNS})$/`)})`;
export const timeoutSyntax = [
  { selector: `${down(TIMED_CALL, 'ObjectExpression')} > Property[key.name='timeout']${at('value', 'value<60000')}`, message: say('timeout', 'a timeout under 60 s') },
];
export const copySyntax = [
  { selector: ':matches(FunctionDeclaration, VariableDeclarator)[id.name=/^(until|untilEnded|comes)$/]', message: say('copy', 'a copy of the shared wait') },
];
