// The test-hygiene guard (GRIM-301, GRIM-468, GRIM-488, GRIM-491, GRIM-492; on Oxlint since GRIM-686). No test may pass or
// fail by how busy the machine is, and a test runs the code rather than reading it. See CONTRIBUTING.md ("Wait for the
// event, not for a time").
//
// The rules are lint/oxlint.config.mts's, which maps each check to the rule that keeps it and names what none sees. This
// test runs lint/check.mts with the locked Oxlint in the folder GRIMOIRE_LINT_DIR names, so an athanor run and CI both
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

test('a command that Chrome refuses, and a script that throws in the page, fail with its words and the next goes on; once the connection closes each one fails (GRIM-684)', async t => {
  const answers = [{ error: { message: 'No target with given id' } }, { result: { exceptionDetails: { text: 'Uncaught', exception: { description: 'TypeError: no panel' } } } }, { result: { exceptionDetails: { text: 'Uncaught', exception: { value: 'just words' } } } }, { result: { value: 1 } }];
  const socket = Object.assign(new EventTarget(), {
    send: (command: string) => queueMicrotask(() => socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ id: JSON.parse(command).id, ...answers.shift() }) }))),
  });
  const tell = waits.chromeTold(socket as unknown as WebSocket, t);
  await assert.rejects(tell('Target.closeTarget'), /Target\.closeTarget.*refused: No target with given id/);
  await assert.rejects(tell('Runtime.evaluate'), /Runtime\.evaluate.*threw: TypeError: no panel/);
  await assert.rejects(tell('Runtime.evaluate'), /threw: just words/);
  assert.deepEqual(await tell('Page.enable'), { value: 1 });
  socket.dispatchEvent(new Event('close'));
  await assert.rejects(tell('Page.enable'), /connection to Chrome closed/);
});

for (const [event, why] of [
  [{ method: 'Inspector.targetCrashed', params: {}, sessionId: 'one' }, /its page crashed/],
  [{ method: 'Target.detachedFromTarget', params: { sessionId: 'one' } }, /its page was closed/],
  [{ method: 'Page.javascriptDialogOpening', params: { message: 'Leave?' }, sessionId: 'one' }, /its page shows a dialog/],
] satisfies [object, RegExp][]) {
  test(`a command to a page that Chrome will not answer fails at once, and another page goes on: ${why.source} (GRIM-694)`, async t => {
    const socket = Object.assign(new EventTarget(), { send: (_command: string) => {} });
    const says = (message: object) => socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
    const tell = waits.chromeTold(socket as unknown as WebSocket, t);
    const waiting = tell('Runtime.evaluate', {}, 'one');
    const beside = tell('Runtime.evaluate', {}, 'two');
    says(event);
    await assert.rejects(waiting, why);
    await assert.rejects(tell('Runtime.evaluate', {}, 'one'), why);
    says({ id: 2, result: { value: 2 } });
    assert.deepEqual(await beside, { value: 2 });
    const later = tell('Runtime.evaluate', {}, 'two');
    says({ id: 3, result: { value: 3 } });
    assert.deepEqual(await later, { value: 3 });
  });
}

for (const [ends, command, back] of [
  ['Page.javascriptDialogOpening', 'Page.handleJavaScriptDialog', 'Page.javascriptDialogClosed'],
  ['Inspector.targetCrashed', 'Page.reload', 'Inspector.targetReloadedAfterCrash'],
] as const) {
  test(`a page takes ${command} after ${ends}, and then every command again (GRIM-694)`, async t => {
    const socket = Object.assign(new EventTarget(), { send: (_command: string) => {} });
    const says = (message: object) => socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
    const tell = waits.chromeTold(socket as unknown as WebSocket, t);
    says({ method: ends, params: {}, sessionId: 'one' });
    const comesBack = tell(command, {}, 'one');
    says({ method: back, params: {}, sessionId: 'one' });
    says({ id: 1, result: {} });
    await comesBack;
    const asked = tell('Runtime.evaluate', {}, 'one');
    says({ id: 2, result: { value: 2 } });
    assert.deepEqual(await asked, { value: 2 });
  });
}

test('a command with no answer says whether Chrome, its page and the others still answer, what the page last told, how busy Chrome is and who asked, and not the address it is at (GRIM-694)', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  // A copy of its own: wait.mts takes its timers as it loads, so this one waits on the mocked clock.
  const copy = '../brigade/service/wait.mts?mocked';
  const mocked: typeof waits = await import(copy);
  const says = (message: object) => socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
  let asksAfter: () => void;
  const bothAsked = new Promise<void>(done => (asksAfter = done));
  let cpuTime = 2;
  const socket = Object.assign(new EventTarget(), {
    send(command: string) {
      const { id, method, sessionId } = JSON.parse(command);
      if (method === 'SystemInfo.getProcessInfo') {
        const processInfo = [{ type: 'browser', cpuTime: 50 }, { type: 'renderer', cpuTime: (cpuTime += 4.5) }];
        queueMicrotask(() => says({ id, result: { processInfo } }));
      }
      if (method === 'Page.enable' || sessionId === 'two') queueMicrotask(() => says({ id, sessionId, result: {} }));
      if (method === 'Browser.getVersion') queueMicrotask(() => (says({ id, result: {} }), asksAfter()));
    },
  });
  const tell = mocked.chromeTold(socket as unknown as WebSocket, t);
  for (const page of ['one', 'two', 'three']) await tell('Page.enable', {}, page);
  const failed = assert.rejects(tell('Runtime.evaluate', { expression: 'document.title' }, 'one'), (error: Error) => {
    assert.match(error.message, /Runtime\.evaluate.*; Chrome still answers, its page answers nothing and last told of Page\.frameStartedNavigating; it was page 1 of 3 and had answered 1 commands; 1 of 2 other pages answer, and Chrome's page processes worked 4\.5 s meanwhile$/);
    assert.match(error.stack!, /test-hygiene\.test\.mts/);
    assert.doesNotMatch(error.message, /secret/);
    return true;
  });
  says({ method: 'Page.frameStartedNavigating', params: { url: 'http://127.0.0.1/#secret' }, sessionId: 'one' });
  t.mock.timers.tick(waits.HANG_MS);
  await bothAsked;
  t.mock.timers.tick(waits.HANG_MS);
  await failed;
});

/** A Chrome that answers its first `answers` commands and then `how`, in place of a real one; `isEnded` says whether it was ended. */
function madeUpChrome(told: typeof waits.chromeTold, t: TestContext, answers: number, how: 'silent' | 'refuses' | 'closes' | 'crashes' | 'closes late' = 'silent') {
  const chrome = { isEnded: false };
  const says = (message: object) => queueMicrotask(() => socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) })));
  const socket = Object.assign(new EventTarget(), {
    send(command: string) {
      const { id, method } = JSON.parse(command);
      const left = answers-- > 0 ? { result: { targetId: 'tab', sessionId: 'one' } } : how === 'refuses' ? { error: { message: 'no' } } : undefined;
      if (left) says({ id, ...left });
      else if (how === 'crashes') says({ method: 'Inspector.targetCrashed', params: {}, sessionId: 'one' });
      // The last one ends only once it is asked whether it still answers, after the deadline.
      else if (how === 'closes' || (how === 'closes late' && method === 'Browser.getVersion')) queueMicrotask(() => socket.dispatchEvent(new Event('close')));
    },
  });
  return Object.assign(chrome, { tell: told(socket as unknown as WebSocket, t), end: async () => { chrome.isEnded = true; } });
}

/** What comes of Chromes that start in turn: which were started, what the log says, and the one that is given or the error. */
async function startsInTurn(t: TestContext, name: string, ...made: Parameters<typeof madeUpChrome> extends [any, any, ...infer Rest] ? Rest[] : never) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  // A copy of its own, which waits on the mocked clock.
  const copy = `../brigade/service/wait.mts?${name}`;
  const mocked: typeof waits = await import(copy);
  const started: ReturnType<typeof madeUpChrome>[] = [];
  const log: string[] = [];
  let isOver = false;
  const over = mocked.answeringChrome(async () => {
    const chrome = madeUpChrome(mocked.chromeTold, t, ...made[started.length]!);
    started.push(chrome);
    return chrome;
  }, { diagnostic: text => void log.push(text) }).then(given => ({ given, error: undefined }), (error: Error) => ({ given: undefined, error })).finally(() => (isOver = true));
  await waits.until(() => (t.mock.timers.tick(waits.HANG_MS), isOver), 'the Chrome is given or refused');
  return { started, log, ...(await over) };
}

test('a new Chrome that never answers its first tab is ended and replaced once, and the log says so (GRIM-694)', async t => {
  const { started, log, given } = await startsInTurn(t, 'one-silent', [2], [9]);
  assert.equal(started.length, 2);
  assert.equal(given, started[1]);
  assert.deepEqual(started.map(chrome => chrome.isEnded), [true, false]);
  assert.equal(log.length, 1);
  assert.match(log[0]!, /another is started, once.*Page\.enable.*Chrome answers nothing, its page answers nothing/);
});

test('a second silent Chrome fails the test, and a third is not started (GRIM-694)', async t => {
  const { started, error } = await startsInTurn(t, 'two-silent', [2], [0], [9]);
  assert.equal(started.length, 2);
  assert.match(error!.message, /^not within .*Target\.createTarget/);
});

for (const [how, why] of [['refuses', /refused: no/], ['closes', /connection to Chrome closed/], ['crashes', /its page crashed/], ['closes late', /^not within /]] as const) {
  test(`a Chrome that ${how} at its first tab fails the test, with no other started (GRIM-694)`, async t => {
    const { started, log, error } = await startsInTurn(t, how, [2, how], [9]);
    assert.equal(started.length, 1);
    assert.match(error!.message, why);
    assert.deepEqual(log, []);
  });
}

test('the shared waits take no time from their caller, and nothing else there can wait (GRIM-491)', async () => {
  assert.deepEqual(Object.keys(waits).sort(), ['HANG_MS', 'answeringChrome', 'chromeTold', 'comes', 'cutShort', 'endLeft', 'hurry', 'isRunning', 'linger', 'onMockedClock', 'passing', 'shortTmp', 'sleepsAsked', 'stayOpen', 'until', 'untilEnded']);
  assert.ok(waits.HANG_MS >= LONG_MS);
  await assert.rejects(waits.until(() => true, 'it', 70 as never), /takes no time of its own/);
  await assert.rejects(waits.comes(Promise.resolve(), 'it', 70 as never), /takes no time of its own/);
  assert.throws(() => waits.onMockedClock(5), /needs mock\.timers\.enable/);
  await assert.rejects(waits.passing({} as TestContext['mock'], Promise.resolve(), 'it'), /needs mock\.timers\.enable/);
});
