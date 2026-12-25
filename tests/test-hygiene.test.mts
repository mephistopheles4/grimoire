// The test-hygiene guard (GRIM-301, GRIM-468, GRIM-488, GRIM-491, GRIM-492; on ESLint since GRIM-554). No test may pass or
// fail by how busy the machine is, and a test runs the code rather than reading it. See CONTRIBUTING.md ("Wait for the
// event, not for a time").
//
// The rules are lint/eslint.config.mts's, which maps each check to the rule that keeps it and names what none sees. This
// test runs lint/check.mts with the locked ESLint in the folder GRIMOIRE_LINT_DIR names, so an athanor run and CI both
// hold the tests to it; the canary of every planted case runs first. On a host with neither GRIMOIRE_LINT_DIR nor CI set
// the lint is skipped, as scripts/check.mjs runs with nothing installed; under CI it never is.
//
// No comment lifts a rule, and there is no list of exceptions. The one file that may name a timer is
// brigade/service/wait.mts, whose waits take no time from their caller; the test 'the shared waits take no time from their caller' holds what
// it exports.

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import * as waits from '../brigade/service/wait.mts';
import { check, NEXT } from '../lint/check.mts';
import { LONG_MS } from '../lint/hygiene.mts';

test('every file of the tests passes the test-hygiene lint, after its canary of planted cases (GRIM-554)', async t => {
  if (!process.env.GRIMOIRE_LINT_DIR?.trim() && !process.env.CI) {
    t.skip(`the locked lint is not installed here. ${NEXT.missing}`);
    return;
  }
  const { ok, out } = await check([]);
  assert.ok(ok, out.join('\n'));
});

test('the shared waits take no time from their caller, and nothing else there can wait (GRIM-491)', async () => {
  assert.deepEqual(Object.keys(waits).sort(), ['HANG_MS', 'chromeTold', 'comes', 'cutShort', 'endLeft', 'hurry', 'isRunning', 'onMockedClock', 'passing', 'shortTmp', 'sleepsAsked', 'stayOpen', 'until', 'untilEnded']);
  assert.ok(waits.HANG_MS >= LONG_MS);
  await assert.rejects(waits.until(() => true, 'it', 70 as never), /takes no time of its own/);
  await assert.rejects(waits.comes(Promise.resolve(), 'it', 70 as never), /takes no time of its own/);
  assert.throws(() => waits.onMockedClock(5), /needs mock\.timers\.enable/);
  await assert.rejects(waits.passing({} as TestContext['mock'], Promise.resolve(), 'it'), /needs mock\.timers\.enable/);
});
