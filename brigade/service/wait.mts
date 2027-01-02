// The waits the test files share (GRIM-301, GRIM-491). A test that waits a fixed time and then checks passes or fails on how
// busy the machine is; one that waits for the event it needs does not. Import these rather than copy them.
//
// This is the one file of the tests that may name a timer: tests/test-hygiene.test.mts refuses one anywhere else, whatever
// is written beside it. So no wait here takes a time from its caller. HANG_MS bounds a hang and claims nothing: no test
// passes or fails by how long a thing took, only by whether it came. One wait does more at the deadline: `answeringChrome`
// starts a second Chrome, once.

import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import type { TestContext } from 'node:test';
import sleeps from 'node:timers/promises';

// Taken before any test can put a mocked clock in their place, so that these waits go on in real time under one.
const { setTimeout: realSetTimeout, clearTimeout: realClearTimeout } = globalThis;

/** The one deadline of every wait in the tests: long enough for a real Chrome to start on a busy runner, which was the longest wait there was. */
export const HANG_MS = 90_000;
const EVERY_MS = 10;

/** What is left of T once a wait has seen that it is truthy. */
type Truthy<T> = Exclude<T, void | undefined | null | false | 0 | ''>;

const pause = (ms: number) => new Promise<void>(done => realSetTimeout(done, ms));

/**
 * Polls `check` until it returns a truthy value, and returns that value. `check` may be async; a throw counts as not yet.
 * At the deadline it calls `check` once more, and only if that is falsy too does it fail with `what` and the last error, if
 * there was one.
 */
export async function until<T>(check: () => T | Promise<T>, what: string, ...more: never[]): Promise<Truthy<T>> {
  if (more.length > 0) throw new Error(`until takes no time of its own: ${what}`);
  const end = performance.now() + HANG_MS;
  let failed: unknown;
  for (;;) {
    const last = performance.now() >= end;
    try {
      const value = await check();
      if (value) return value as Truthy<T>;
    } catch (e) {
      failed = e;
    }
    if (last) throw new Error(`not within ${HANG_MS} ms: ${what}${failed ? ` (last error: ${(failed as Error).message})` : ''}`, { cause: failed });
    await pause(EVERY_MS);
  }
}

/** What `promise` comes to. Fails with `what` when it is still pending at the deadline. */
export async function comes<T>(promise: Promise<T>, what: string, ...more: never[]): Promise<T> {
  if (more.length > 0) throw new Error(`comes takes no time of its own: ${what}`);
  let timer: NodeJS.Timeout | undefined;
  const hung = new Promise<never>((_, failed) => {
    timer = realSetTimeout(() => failed(new Error(`not within ${HANG_MS} ms: ${what}`)), HANG_MS);
  });
  try {
    return await Promise.race([promise, hung]);
  } finally {
    realClearTimeout(timer);
  }
}

/** The errors of commands that had no answer by the deadline, from a Chrome and a page that had not ended by then. */
const silences = new WeakSet<object>();

/**
 * How a test tells a Chrome something over its debugging `socket`: the function sends one command and gives its result. It
 * fails with the command's name when no answer comes by the deadline or the connection closes. Each command after that fails
 * with the same words at once, so that a wait that asks again and again ends too. When `t`'s own limit comes first, the log
 * names the commands still unanswered (GRIM-661). A command that Chrome refuses, or whose script throws in the page, fails
 * alone, with Chrome's words (GRIM-684). So does one to a page that crashed, was closed or shows a dialog: Chrome leaves
 * those unanswered. At the deadline the words say whether Chrome and that page still answer, and what the page last told of
 * itself, for one that has `Page.enable`; then which page it was, how many of the others answer, and how long Chrome's page
 * processes worked meanwhile: a page that spins and one that waits are two causes. The error's stack is the asker's (GRIM-694).
 */
export function chromeTold(socket: WebSocket, t: Pick<TestContext, 'signal' | 'diagnostic'>) {
  let last = 0;
  let broken: unknown;
  let isClosed = false;
  const asked = new Map<number, { what: string; sessionId?: string; done: (result: any) => void; failed: (error: Error) => void }>();
  /** Why a page can answer nothing more, by its session. */
  const gone = new Map<string, string>();
  /** The names of the last events of each page. No address: a page's can hold its secret. */
  const told = new Map<string, string[]>();
  /** How many commands each page has answered, in the order the pages were first asked. */
  const answered = new Map<string, number>();
  const hear = (method: string, params: any, sessionId = '') => {
    if (method.startsWith('Network.')) ((globalThis as any).g892 ??= []).push([Date.now(), sessionId.slice(0, 4), method.slice(8), params.requestId, params.request?.method, params.request?.url?.replace(/#.*/, ''), params.errorText, params.blockedReason, params.canceled, params.response && [params.response.status, params.response.connectionId, params.response.connectionReused, params.response.remotePort]].filter(one => one !== undefined).join(' '));
    if (method.startsWith('Page.')) told.set(sessionId, [...(told.get(sessionId) ?? []), method].slice(-6));
    const session = method === 'Target.detachedFromTarget' ? params.sessionId : sessionId;
    const why = { 'Inspector.targetCrashed': 'its page crashed', 'Target.detachedFromTarget': 'its page was closed', 'Page.javascriptDialogOpening': 'its page shows a dialog' }[method];
    if (method === 'Page.javascriptDialogClosed' || method === 'Inspector.targetReloadedAfterCrash') gone.delete(session);
    if (!why) return;
    gone.set(session, why);
    for (const [id, one] of asked) if (one.sessionId === session && asked.delete(id)) one.failed(new Error(`${one.what}, and it cannot: ${why}`));
  };
  t.signal.addEventListener('abort', () => {
    for (const { what } of asked.values()) t.diagnostic(`still unanswered: ${what}`);
  });
  socket.addEventListener('message', ({ data }) => {
    const { id, result, error, method, params, sessionId } = JSON.parse(data);
    if (method) return hear(method, params, sessionId);
    const one = asked.get(id);
    asked.delete(id);
    if (one?.sessionId) answered.set(one.sessionId, (answered.get(one.sessionId) ?? 0) + 1);
    const thrown = result?.exceptionDetails;
    if (error) one?.failed(new Error(`${one.what}, and it refused: ${error.message}`));
    else if (thrown) one?.failed(new Error(`${one.what}, and the script threw: ${thrown.exception?.description ?? thrown.exception?.value ?? thrown.text}`));
    else one?.done(result ?? {});
  });
  socket.addEventListener('close', () => {
    isClosed = true;
    for (const { what, failed } of asked.values()) failed(new Error(`the connection to Chrome closed before ${what}`));
    asked.clear();
    broken ??= new Error('the connection to Chrome closed');
  });
  /** What a command that takes no time comes to, for the words of one that had no answer: nothing when it has none either. */
  const answerTo = async (method: string, params: object = {}, sessionId?: string) => {
    const id = ++last;
    const answer = new Promise<any>(done => asked.set(id, { what: method, sessionId, done, failed: () => done({}) }));
    socket.send(JSON.stringify({ id, method, params, sessionId }));
    return Promise.race([answer, pause(5_000).then(() => void asked.delete(id))]);
  };
  const word = (answer: unknown) => (answer ? 'still answers' : 'answers nothing');
  /** The seconds that Chrome's page processes have worked, by its own count. */
  const worked = (info: any): number | undefined => info?.processInfo?.filter((one: any) => one.type === 'renderer').reduce((sum: number, one: any) => sum + one.cpuTime, 0);
  /** What Chrome, the page of `sessionId` and the other pages do now. */
  const stateNow = async (sessionId?: string) => {
    const others = [...answered.keys()].filter(one => one !== sessionId && !gone.has(one));
    const [before, page, chrome, ...rest] = await Promise.all([
      answerTo('SystemInfo.getProcessInfo'), sessionId && answerTo('Runtime.evaluate', { expression: '1' }, sessionId), answerTo('Browser.getVersion'),
      ...others.map(one => answerTo('Runtime.evaluate', { expression: '1' }, one)),
    ]);
    if (!sessionId) return `; Chrome ${word(chrome)}`;
    const work = worked(before) === undefined ? undefined : worked(await answerTo('SystemInfo.getProcessInfo'));
    const lastTold = told.has(sessionId) ? ` and last told of ${told.get(sessionId)!.join(', ')}` : '';
    const nth = [...answered.keys()].indexOf(sessionId) + 1;
    const which = nth ? `it was page ${nth} of ${answered.size} and had answered ${answered.get(sessionId)} commands` : 'it had answered no command';
    const busy = work === undefined ? '' : `, and Chrome's page processes worked ${(work - worked(before)!).toFixed(1)} s meanwhile`;
    return `; Chrome ${word(chrome)}, its page ${word(page)}${lastTold}; ${which}; ${rest.filter(Boolean).length} of ${others.length} other pages answer${busy}`;
  };
  return async (method: string, params = {}, sessionId?: string) => {
    if (broken) throw broken;
    const what = `Chrome answers ${method} ${JSON.stringify(params).slice(0, 200)}`;
    const why = gone.get(sessionId ?? '');
    // A Page command can bring it back: one answers the dialog, and one loads the page again.
    if (why && !method.startsWith('Page.')) throw new Error(`${what}, and it cannot: ${why}`);
    const asker = new Error('asked').stack?.split('\n').slice(1).join('\n');
    const id = ++last;
    const answer = new Promise<any>((done, failed) => asked.set(id, { what, sessionId, done, failed }));
    socket.send(JSON.stringify({ id, method, params, sessionId }));
    try {
      return await comes(answer, what);
    } catch (error) {
      // One that Chrome answered is off the list already, and says nothing of the next command.
      if (!asked.delete(id)) throw error;
      broken = error;
      const silence = new Error(`${(error as Error).message}${await stateNow(sessionId)}`, { cause: error });
      // Where the test asked it: the deadline's own stack names only a timer.
      silence.stack = `${silence.name}: ${silence.message}\n${asker}`;
      // One that ended while it was asked whether it still answers was not only silent.
      if (!isClosed && !gone.has(sessionId ?? '')) silences.add(silence);
      throw (broken = silence);
    }
  };
}

/** A Chrome that a test started: how it is told something, and what ends it. */
type Started = { tell: ReturnType<typeof chromeTold>; end: () => Promise<unknown> };

/**
 * A Chrome from `start` that has answered the first calls to a blank tab. Now and then a new Chrome on CI leaves one of them unanswered,
 * for a cause not known (GRIM-694). That one is ended, the log says so with what it left unanswered, and one other is started,
 * once. No page of ours is open yet, so this hides no failure of a page: a Chrome that refuses, crashes or ends fails the
 * test, and so does the second one's silence and any later one.
 */
export async function answeringChrome<C extends Started>(start: () => Promise<C>, t: Pick<TestContext, 'diagnostic'>): Promise<C> {
  const answered = async (chrome: C) => {
    const { targetId } = await chrome.tell('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await chrome.tell('Target.attachToTarget', { targetId, flatten: true });
    await chrome.tell('Page.enable', {}, sessionId);
    await chrome.tell('Target.closeTarget', { targetId });
    return chrome;
  };
  const first = await start();
  try {
    return await answered(first);
  } catch (error) {
    if (!silences.has(error as object)) throw error;
    t.diagnostic(`a new Chrome left one of its first calls unanswered, before any page of ours was open, so another is started, once (GRIM-694): ${(error as Error).message}`);
    await first.end();
  }
  return answered(await start());
}

/** Resolves with `value` once the test's own mocked clock has moved on by `ms`. Refused on the real clock, where it would be a sleep. */
export function onMockedClock(ms: number): Promise<undefined>;
export function onMockedClock<T>(ms: number, value: T): Promise<T>;
export function onMockedClock<T>(ms: number, value?: T): Promise<T> {
  if (globalThis.setTimeout === realSetTimeout) throw new Error('onMockedClock needs mock.timers.enable with setTimeout first');
  return new Promise(done => globalThis.setTimeout(done, ms, value));
}

/**
 * What `promise` comes to while the test's mocked clock moves on, `ms` at each look. For a product limit on a path that the
 * test cannot see being reached: a tick before the limit is set would be lost, and the test would hang.
 */
export async function passing<T>(mock: TestContext['mock'], promise: Promise<T>, what: string, ms = 1000): Promise<T> {
  if (globalThis.setTimeout === realSetTimeout) throw new Error('passing needs mock.timers.enable with setTimeout first');
  let come: { value: T } | { error: unknown } | undefined;
  promise.then(
    value => (come = { value }),
    error => (come = { error }),
  );
  await until(() => come ?? void mock.timers.tick(ms), what);
  if ('error' in come!) throw come.error;
  return come!.value;
}

/**
 * Node's own sleep, which each test puts back at its end. The one a helper found can be another helper's of the same test, and
 * that one may wait for an event that no longer comes.
 */
const ownSleep = sleeps.setTimeout;

/**
 * The first sleep of `ms` that the product takes from here on is over at once. For a product limit on an answer or an end
 * that never comes: nothing races it, so waiting it out shows nothing more. Later ones of the same length are real.
 * When the test reads what the other side got in that time, `seen` says that it came, and the sleep is over only then.
 */
const putSleep = (sleep: (ms?: number, ...more: any[]) => Promise<any>) => {
  sleeps.setTimeout = sleep as typeof sleeps.setTimeout;
  syncBuiltinESMExports();
};

export function cutShort(t: Pick<TestContext, 'after'>, ms: number, seen: () => unknown = () => true, what = 'the event that ends the sleep') {
  const { setTimeout: real } = sleeps;
  const put = putSleep;
  put((asked: number | undefined, ...more: any[]) => {
    if (asked !== ms) return real(asked, ...more);
    put(real);
    return until(seen, what).then(() => real(0, ...more));
  });
  t.after(() => put(ownSleep));
}

/** The length of each sleep the product takes from here on, in the order asked. For a test that shows a path takes none. */
export function sleepsAsked(t: Pick<TestContext, 'after'>) {
  const { setTimeout: real } = sleeps;
  const asked: (number | undefined)[] = [];
  putSleep((ms: number | undefined, ...more: any[]) => (asked.push(ms), real(ms, ...more)));
  t.after(() => putSleep(ownSleep));
  return asked;
}

/** Runs each timer of this program a hundred times sooner. For a program a test starts, whose wait nothing can end. */
export function hurry() {
  (globalThis as { setTimeout: unknown }).setTimeout = (then: (...given: any[]) => void, ms: number, ...given: any[]) => realSetTimeout(then, ms / 100, ...given);
}

/** Runs each timer of this program a hundred times later. For a program a test starts, whose own deadline would else race a busy machine. */
export function linger() {
  (globalThis as { setTimeout: unknown }).setTimeout = (then: (...given: any[]) => void, ms: number, ...given: any[]) => realSetTimeout(then, ms * 100, ...given);
}

/** Keeps this program running until something ends it: for a stand-in that must not end by itself. */
export const stayOpen = () => void setInterval(() => {}, HANG_MS);

/** Whether a process with this pid is still there. */
export const isRunning = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

/**
 * Waits until none of `pids` is running. Check this with a wait, never once right after the act: Windows reports a
 * child's exit late, so a process that is ending can still answer for a moment (GRIM-261).
 */
export const untilEnded = (pids: number | undefined | (number | undefined)[], what = 'every process has ended') => {
  const all = [pids].flat() as number[];
  // A pid that is not a number would read as ended with nothing checked.
  if (!all.length || !all.every(pid => Number.isInteger(pid) && pid > 0)) throw new Error(`untilEnded needs pids, not ${JSON.stringify(pids)}: ${what}`);
  return until(() => !all.some(isRunning), what);
};

// macOS caps a unix socket path at 104 bytes (Linux at 108), and a socket a test makes can sit some 70 bytes below the temp
// folder. So on darwin a temp folder over 32 bytes (the default one is longer) is swapped for /tmp; a short one, as a test
// sets in TMPDIR, is kept. Windows pipes take no file path, so the temp folder stays.
export const shortTmp = () => {
  const dir = tmpdir();
  return process.platform === 'darwin' && dir.length > 32 ? '/tmp' : dir;
};
