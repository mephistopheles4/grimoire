// How a skill page's card starts, and the calls that it makes by itself: page-bridge.js on the stand-in document, with the
// service's answers made up. skill-pages.test.mts holds that the service gives these answers. The self-check runs its own
// page against the service's own judge.

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { assembleSkillPageApp } from '../brigade/pages/assemble.ts';
import { loadBrigadeDeps } from '../brigade/service/deps.ts';
import { openSelfChecks } from '../brigade/service/self-check.ts';
import { SKILL_PAGE_REFUSALS, SKILL_PAGE_REFUSAL_NEXTS } from '../brigade/service/words.ts';
import { openDocument, settle } from './page-stand-in.mts';

const deps = await loadBrigadeDeps();
const scriptOf = ({ html }: { html: string }) => html.split('<script>').slice(1).map(part => part.split('</script>')[0]).join('\n');
const script = scriptOf(assembleSkillPageApp(deps.dir, deps.html.parse, { views: [] }));

type Answer = Record<string, unknown>;
type Answers = Record<string, Answer | Promise<Answer> | undefined>;
const ID = 'page-1';
/** What the made-up page holds, as the agent reads it. */
const STATE = { answers: 'as typed' };
const CARD = 'toolu_1';
const OPENINGS = ['data', 'text', 'never'] as const;
type Opening = (typeof OPENINGS)[number];

const CANT_REACH = "This page can't reach grimoire from here. NEXT: Ask in the chat to open it in the browser.";
const WAITING = 'Still waiting for the app to let this page reach grimoire. This can take some seconds. NEXT: Allow it if the app asks, or ask in the chat to open the page in the browser.';
const HELD = 'The app did not let this page reach grimoire. NEXT: Press Try again and allow it, or ask in the chat to open the page in the browser.';
const CLOSED = 'This page has closed. NEXT: Ask in the chat to open it again';
const IN_BROWSER = 'This page is open in your browser.';
const NOT_SHOWN = 'No browser shows this page now. NEXT: Ask in the chat for its link.';
/** The app asks the person about a call, and they say no. */
const BY_APP = { refused: 'The user does not want to run this tool.' };
const BLOCKED = { refused: 'Refused: Blocked in test. NEXT: Press again.' };
const refusal = (key: keyof typeof SKILL_PAGE_REFUSALS) => ({ refused: `Refused: ${SKILL_PAGE_REFUSALS[key]}\nNEXT: ${SKILL_PAGE_REFUSAL_NEXTS[key]}` });
const heldAnswer = () => Promise.withResolvers<Answer>();
const NEVER = new Promise<Answer>(() => {});

/** The opening's result, as an app passes it on. Its title holds a line like the one that names the page. */
const resultOf = (opening: Opening, more = {}, mark = '') =>
  opening === 'data'
    ? { content: [], structuredContent: { pageId: ID, title: 'Old', data: { title: 'Old' }, ...more } }
    : { content: [{ type: 'text', text: `Opened: My plan\npage_id: nothing-here\nfor today\npage_id: ${ID}${mark}` }] };

/**
 * A card that an app has just drawn. `answers` gives the answer to each kind of call, and a test may change it; a first call gets the page,
 * a poll is held, and any other call is taken. `result` is what the app says of the opening, if anything.
 */
async function openCard({ isClaude = false, opening = 'data', result, answers = {}, page = {}, context = {}, isText = false }: { isClaude?: boolean; opening?: Opening; result?: object; answers?: Answers; page?: object; context?: object; /** The answers to the page's calls come as text alone. */ isText?: boolean } = {}) {
  const drawn: unknown[] = [];
  const given = { skill: 'groundtrack', pageId: ID, title: 'A page', kind: 'groundtrack', data: { title: 'New' }, rev: 1, view: 'view-1', ...(isClaude ? { quiet: true, key: 'key-1' } : {}), ...page };
  const opened = await openDocument({
    script, roots: ['skill-mount', 'sp-opening', 'skill-tpl-groundtrack'], data: {}, isText,
    context: { ...(isClaude ? { toolInfo: { id: CARD, tool: { name: 'skill_page_open', inputSchema: { type: 'object' } } } } : {}), ...context },
    around: window => {
      Object.assign(window, { __skillMounts: { groundtrack: (data: unknown) => void drawn.push(structuredClone(data)) }, __skillPageHost: { getState: () => STATE, onReload() {}, onHydrateState() {} } });
      if (isClaude) window.document.documentElement.setAttribute('data-sp-in-chat', '');
    },
    tools: { skill_page_sync: ({ op }: { op: string }) => answers[op] ?? (op === 'init' ? { ...given } : op === 'poll' ? NEVER : { ok: true }) },
  });
  const { app, page: document, passed } = opened;
  const tell = async (said: object) => { app.say('ui/notifications/tool-result', said); await settle(); };
  if (result) await tell(result);
  else if (opening !== 'never') await tell(resultOf(opening));
  const text = (name: string) => document.body.querySelector(name).textContent;
  return {
    ...opened, tell, drawn, answers,
    calls: (): any[] => app.calls.map(({ tool: _, ...call }: { tool: string }) => call),
    ops: (): string[] => app.calls.map(({ op }: { op: string }) => op),
    says: () => document.getElementById('sp-opening').textContent,
    status: () => text('.sp-hosted-status'),
    notice: () => text('.sp-hosted-notice'),
    press: async (words: string) => {
      const button = document.body.querySelectorAll('button').find((one: { textContent: string }) => one.textContent === words);
      button.click();
      await settle();
    },
    sends: async () => { const sent = document.window.pageLink.send('later', {}); await settle(); return sent as Promise<boolean>; },
    /** The waits for the opening and for a first answer are over. */
    waits: () => passed(5_000),
  };
}

for (const isClaude of [false, true]) {
  // Holds page-link C30, page-link C34, page-link C36.
  test(`${isClaude ? 'in a Claude chat a card starts from the opening\'s data, its text or its own id alone, and calls no more by itself' : 'in the app a card starts from the opening\'s data or its text, and asks for its commands'}, and it draws what the service holds`, async () => {
    for (const opening of isClaude ? OPENINGS : (['data', 'text'] as const)) for (const isText of [false, true]) {
      const ask = heldAnswer();
      const card = await openCard({ isClaude, opening, isText, answers: isClaude ? {} : { poll: ask.promise } });
      if (opening === 'never') {
        await card.passed(999);
        assert.deepEqual(card.ops(), [], 'the opening may still say that the page is in the browser');
        await card.passed(1);
      }
      const [first] = card.calls();
      assert.deepEqual(first, { op: 'init', ...(opening === 'never' ? {} : { pageId: ID }), ...(isClaude ? { card: CARD, quiet: true } : {}) }, opening);
      assert.deepEqual(card.drawn, [{ title: 'New' }], `${opening}: the opening's own data may be old`);
      assert.equal(card.status(), isClaude ? 'Ready' : 'Live');
      await card.passed(600_000);
      assert.deepEqual(card.ops(), isClaude ? ['init'] : ['init', 'poll'], opening);
      if (isClaude) continue;
      card.answers.poll = undefined;
      ask.resolve({ commands: [{ id: 'read-1', kind: 'read' }] });
      await settle();
      const [, poll, { op, pageId, requestId, ok, result }] = card.calls();
      assert.deepEqual([poll.pageId, op, pageId, requestId, ok, result.state], [ID, 'ack', ID, 'read-1', true, STATE], 'the agent can read it');
    }
  });
}

// Holds page-link C31.
test('in the app a card with no opening result says that it cannot reach grimoire, and one whose opening was refused says why', async () => {
  const never = await openCard({ opening: 'never' });
  await never.passed(4_999);
  assert.equal(never.says(), '');
  await never.passed(1);
  assert.equal(never.says(), CANT_REACH);

  const { refused } = refusal('missingSkill');
  const why = await openCard({ result: { isError: true, content: [{ type: 'text', text: refused }] } });
  assert.equal(why.says(), refused);
  await why.waits();
  assert.deepEqual([why.says(), why.ops()], [refused, []], 'the refusal stays');
});

// Holds page-link C31.
test('in the app a card whose page is gone says that it has closed, and asks for nothing more by itself', async () => {
  for (const gone of [refusal('noPage'), refusal('notForLead'), { closed: true }] as Answer[]) {
    const what = JSON.stringify(gone);
    const submit = refusal('noPage');
    const undrawn = await openCard({ opening: 'text', answers: { init: gone, submit } });
    assert.equal(undrawn.says(), `${CLOSED}.`, what);
    await undrawn.passed(60_000);
    assert.equal(await undrawn.sends(), false, what);
    assert.deepEqual(undrawn.ops(), ['init', 'submit'], what);

    const drawn = await openCard({ answers: { poll: gone, submit } });
    assert.deepEqual([drawn.notice(), drawn.status()], [`${CLOSED}; your answers are kept.`, 'Closed'], what);
    await drawn.passed(60_000);
    assert.equal(await drawn.sends(), false, what);
    assert.deepEqual(drawn.ops(), ['init', 'poll', 'submit'], what);
  }
});

// Holds page-link C31.
test('in the app a page asks again after a refusal that may pass, draws nothing until then, and says why a press was refused', async () => {
  const card = await openCard({ opening: 'text', answers: { init: BLOCKED, poll: BLOCKED } });
  assert.deepEqual([card.ops(), card.drawn], [['init'], []]);
  card.answers.init = undefined;
  await card.passed(4_999);
  assert.deepEqual([card.ops(), card.drawn], [['init'], []]);
  await card.passed(1);
  assert.deepEqual([card.ops(), card.drawn], [['init', 'init', 'poll'], [{ title: 'New' }]]);
  await card.passed(500);
  assert.equal(card.ops().filter(op => op === 'poll').length, 2, 'it asks for its commands again');
  card.answers.poll = undefined;
  await card.passed(500);
  await card.passed(60_000);
  assert.equal(card.ops().filter(op => op === 'poll').length, 3, 'and then one call is held');

  Object.assign(card.answers, { popout: BLOCKED, state: BLOCKED, submit: refusal('noPage') });
  await card.press('Open in browser');
  assert.equal(card.notice(), BLOCKED.refused);
  const saved = card.page.window.pageLink.saveState({});
  await settle();
  assert.equal(await saved, false, 'a refused save is not said to be kept');
  assert.equal(await card.sends(), false);
  assert.equal(card.notice(), `${CLOSED}; your answers are kept.`);
});

// Holds page-link C39.
test('in a Claude chat the card of a page in the browser says where the page is and makes no call, or one when the opening result never comes', async () => {
  for (const isShown of [true, false]) {
    const words = isShown ? IN_BROWSER : NOT_SHOWN;
    for (const opening of OPENINGS) {
      const result = opening === 'never' ? undefined : resultOf(opening, { inBrowser: true, isShown }, ` surface=browser${isShown ? '' : ' not_shown'}`);
      const card = await openCard({ isClaude: true, opening, result, answers: { init: { ok: true, pageId: ID, inBrowser: true, isShown } } });
      await card.waits();
      const what = `${opening}, ${isShown ? 'shown' : 'not shown'}`;
      assert.deepEqual([card.says(), card.status(), card.drawn], [words, isShown ? 'In your browser' : 'Closed', []], what);
      assert.deepEqual(card.ops(), opening === 'never' ? ['init'] : [], what);
    }
  }
});

// Holds page-link C39.
test('in a Claude chat a first call that the app held is made again only at a press, and one that the service refused by itself', async () => {
  const held = await openCard({ isClaude: true, answers: { init: BY_APP } });
  assert.deepEqual([held.says(), held.status()], [HELD, 'Not connected']);
  await held.passed(600_000);
  assert.deepEqual([held.says(), held.ops()], [HELD, ['init']], 'a no that came before the wait was over stays');
  const second = heldAnswer();
  held.answers.init = second.promise;
  await held.press('Try again');
  assert.equal(held.says(), WAITING);
  await held.press('Try again');
  assert.equal(held.ops().length, 2, 'a press while the app has the call does nothing');
  second.resolve(BY_APP);
  await settle();
  assert.equal(held.says(), HELD);
  held.answers.init = undefined;
  await held.press('Try again');
  assert.deepEqual([held.drawn.length, held.status()], [1, 'Ready']);

  const refused = await openCard({ isClaude: true, answers: { init: BLOCKED } });
  await refused.passed(4_999);
  assert.equal(refused.ops().length, 1);
  await refused.passed(1);
  assert.deepEqual([refused.says(), refused.ops().length], [CANT_REACH, 2]);
  refused.answers.init = BY_APP;
  await refused.waits();
  assert.equal(refused.says(), HELD);
});

// Holds page-link C31.
test('in a Claude chat a first call that is still waiting says so, and that it cannot reach grimoire only when it failed or named no page', async () => {
  const waiting = async (opening: Opening) => {
    const look = heldAnswer();
    const card = await openCard({ isClaude: true, opening, answers: { init: look.promise } });
    await card.passed(4_999);
    assert.deepEqual([card.says(), card.ops()], ['', ['init']], opening);
    await card.passed(1);
    assert.equal(card.says(), WAITING, opening);
    return { ...card, answer: async (given: Answer) => { card.answers.init = undefined; look.resolve(given); await settle(); } };
  };
  const page = { skill: 'groundtrack', pageId: ID, quiet: true, key: 'key-1', data: {}, rev: 1, view: 'view-1' };
  for (const opening of OPENINGS) {
    const card = await waiting(opening);
    await card.answer(page);
    assert.equal(card.drawn.length, 1, opening);
  }
  const none = await waiting('never');
  await none.answer({ unknown: true });
  assert.equal(none.says(), CANT_REACH);
  const failed = await waiting('data');
  await failed.answer(BLOCKED);
  assert.equal(failed.says(), CANT_REACH);

  // The opening's result comes while the call by the card's id waits, and says more than the answer to that call.
  const late = await waiting('never');
  await late.tell(resultOf('text'));
  await late.answer({ unknown: true });
  assert.deepEqual([late.calls().at(-1).pageId, late.drawn.length], [ID, 1], 'the id came meanwhile, so it asks by that');
  for (const [result, words] of [
    [resultOf('text', {}, ' surface=browser'), IN_BROWSER],
    [{ isError: true, content: [{ type: 'text', text: refusal('noPage').refused }] }, refusal('noPage').refused],
  ] as const) {
    const card = await waiting('never');
    await card.tell(result);
    assert.equal(card.says(), words);
    await card.answer(BY_APP);
    await card.waits();
    assert.deepEqual([card.says(), card.ops()], [words, ['init']]);
  }
});

// Holds page-link C35.
test('a skill page keeps what the app says of its covered edges, also after they change', async () => {
  const card = await openCard({ context: { safeAreaInsets: { top: 41, right: 32, bottom: 53, left: 24 } } });
  const sides = () => ['top', 'right', 'bottom', 'left'].map(side => [card.page.window.pageLink.safeArea[side], card.page.documentElement.style.getPropertyValue(`--sp-safe-${side}`)]);
  assert.deepEqual(sides(), [[41, '41px'], [32, '32px'], [53, '53px'], [24, '24px']]);
  card.app.say('ui/notifications/host-context-changed', { safeAreaInsets: { top: 80, right: 60, bottom: 90, left: 0 } });
  await settle();
  assert.deepEqual(sides(), [[80, '80px'], [60, '60px'], [90, '90px'], [0, '0px']]);
});

/** The contract's card in a Claude chat, which holds a call. The test answers each, `ms` after it was made and with what the service held it for. */
async function openLed(held = 20_000) {
  let calls: PromiseWithResolvers<Answer>[] = [];
  const answers = {} as Answers;
  for (const op of ['poll', 'ack']) Object.defineProperty(answers, op, { enumerable: true, get: () => { const call = heldAnswer(); calls.push(call); return call.promise; } });
  const card = await openCard({ isClaude: true, answers, page: { isLed: true, holdMs: held } });
  const isHeld = ({ hold }: { hold?: boolean }) => hold === true;
  return {
    ...card,
    held: () => card.calls().filter(isHeld),
    touch: () => card.send('input'),
    answer: async (ms: number, more: Answer = {}) => {
      if (ms) await card.passed(ms);
      const [call, ...rest] = calls;
      calls = rest;
      call!.resolve({ ok: true, commands: [], heldMs: ms, ...more });
      await settle();
    },
  };
}

// Holds page-link C45.
test('in a Claude chat the contract holds one call at a time, does what the agent asks by it, and ends it at the send', async () => {
  const card = await openLed();
  assert.equal(card.status(), 'Live');
  const { isLast, ...first } = card.held()[0];
  assert.deepEqual([first, isLast], [{ op: 'poll', pageId: ID, view: 'view-1', rev: 1, hold: true }, false]);
  for (let touch = 0; touch < 3; touch++) await card.touch();
  assert.equal(card.held().length, 1, 'no touch makes a call beside the held one');

  await card.answer(10, { commands: [{ id: 'act-1', kind: 'act', action: { op: 'press', index: 99 } }, { id: 'read-1', kind: 'read' }] });
  assert.deepEqual(card.calls().slice(2).map(({ op, requestId, hold, ok }) => [op, requestId, hold, ok]), [['ack', 'act-1', undefined, false]]);
  await card.answer(0);
  const last = card.calls().at(-1);
  assert.deepEqual([last.op, last.requestId, last.hold, last.ok, last.result.state], ['ack', 'read-1', true, true, STATE], 'the last answer goes with the next held call');

  assert.equal(await card.sends(), true);
  await card.answer(10, { isOver: true });
  assert.equal(card.status(), 'Ready');
  await card.touch();
  assert.deepEqual([card.status(), card.held().length], ['Ready', 2], 'a touch does not start it again');
});

// Holds page-link C45.
test('in a Claude chat the contract pauses when neither the person nor the agent used it for five minutes, and starts at a touch', async () => {
  const card = await openLed();
  /** Answers each held call at its end, until one says that it is the last. Gives how long the page went unused before that one. */
  const untilLast = async () => {
    let unused = 0;
    while (!card.held().at(-1).isLast) { await card.answer(20_000); unused += 20_000; }
    return unused;
  };
  await card.answer(20_000);
  await card.touch();
  assert.equal(await untilLast(), 280_000, 'a touch counts');
  await card.answer(10_000, { commands: [{ id: 'read-1', kind: 'read' }] });
  assert.equal(card.status(), 'Live', 'so does the agent');
  assert.equal(await untilLast(), 280_000);
  await card.passed(1_000);
  await card.touch();
  await card.answer(19_000);
  assert.equal(card.status(), 'Live', 'so does a touch during the last call');
  await untilLast();
  const { length } = card.held();
  await card.answer(20_000);
  assert.deepEqual([card.status(), card.held().length], ['Ready', length]);
  await card.passed(600_000);
  assert.equal(card.held().length, length, 'it starts by itself');
  await card.touch();
  assert.deepEqual([card.status(), card.held().length, card.held().at(-1).isLast], ['Live', length + 1, false]);
});

// Holds page-link C45.
test('in a Claude chat the contract stops its held calls for good at one that was refused or not answered, and at two slow ones in a row', async () => {
  const isStopped = async (card: Awaited<ReturnType<typeof openLed>>, what: string) => {
    const { length } = card.held();
    assert.equal(card.status(), 'Ready', what);
    await card.touch();
    await card.passed(60_000);
    assert.deepEqual([card.status(), card.held().length], ['Ready', length], what);
  };
  const refused = await openLed();
  await refused.answer(10, BY_APP);
  await isStopped(refused, 'refused');

  // The service says so when another card, or the browser, has the page's calls.
  const over = await openLed();
  await over.answer(0, { isOver: true, commands: undefined, heldMs: undefined });
  await isStopped(over, 'over');

  const silent = await openLed();
  await silent.passed(44_999);
  assert.equal(silent.status(), 'Live');
  await silent.passed(1);
  await isStopped(silent, 'not answered');

  const slow = await openLed();
  // How long each call took, and how long of that the service held it.
  for (const [ms, heldMs] of [[20_000, 20_000], [20_000, 20_000], [5_400, 0], [5_400, 0], [7_000, 0], [0, 0], [7_000, 0]] as const) {
    await slow.answer(ms, { heldMs });
    assert.equal(slow.status(), 'Live', `${ms} ms, held for ${heldMs}`);
  }
  await slow.answer(7_000, { heldMs: 0 });
  await isStopped(slow, 'two slow ones in a row');
});

const LOOKS = { displayMode: 'inline', theme: 'dark', safeAreaInsets: { top: 0, right: 0, bottom: 8, left: 0 } };
type Asked = { step: string };
/** The self-check in an app where one thing is broken, and the step that then fails. `passes` may change the answer to a step. */
const SELF_CHECKS: { what: string; fails?: string; opening?: Opening; looks?: object; version?: string; passes?: (asked: Asked, answer: Answer, nth: number) => Answer; isOneByOne?: boolean; slow?: string; /** The app refuses the page the side panel. */ isHeldInline?: boolean }[] = [
  { what: 'nothing is broken' },
  { what: 'the opening and the answers come as text', opening: 'text' },
  { what: 'the opening never comes', opening: 'never' },
  { what: 'the app tells no version', fails: 'versions', version: '' },
  { what: 'the app cuts a long answer', fails: 'answer', passes: ({ step }, answer) => (step === 'big' ? { ok: true, big: 'x'.repeat(1000) } : answer) },
  { what: 'the app gives up on a long call', fails: 'waits', passes: ({ step }, answer) => (step === 'hold' ? { refused: 'Timed out.' } : answer) },
  { what: 'the app makes one call at a time', fails: 'waits', isOneByOne: true },
  { what: 'the app tells no theme', fails: 'look', looks: { ...LOOKS, theme: undefined } },
  { what: 'the app gives no side panel', isHeldInline: true },
  { what: 'a call waits for somebody', slow: 'versions' },
  { what: 'the app refuses a short call', fails: 'times', passes: ({ step }, answer, nth) => (step === 'beside' && nth === 1 ? BY_APP : answer) },
];

// Holds page-link C40.
test('the self-check passes in an app where all works, and fails the one step that is broken', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const folder = mkdtempSync(join(tmpdir(), 'page-start-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const checks = openSelfChecks({ folder, version: '1.0.0', now: () => 0 });
  const { signal } = new AbortController();
  const whole = scriptOf(assembleSkillPageApp(deps.dir, deps.html.parse));

  const mount = async (pageId: string, { opening = 'data', looks = LOOKS, version = '1.0', passes = (_, answer) => answer, isOneByOne, slow, isHeldInline }: Partial<(typeof SELF_CHECKS)[number]>) => {
    const counts = new Map<string, number>();
    let before: Promise<unknown> = Promise.resolve();
    let clock = 0;
    const answer = async ({ op, payload, card, ...of }: { op: string; payload: Asked; card?: string; pageId?: string; view?: string }) => {
      if (op === 'init') return { skill: 'self-check', pageId, title: 'Self-check', kind: 'self-check', data: null, rev: 1, view: 'view-1', extra: checks.opened(pageId, card !== undefined) };
      // As the service does: no other call is for this page, and one without the page's mark is for another card.
      if (op !== 'check') return refusal('noPage');
      if (of.pageId !== pageId || of.view !== 'view-1') return { elsewhere: true };
      const nth = (counts.get(payload.step) ?? 0) + 1;
      counts.set(payload.step, nth);
      if (payload.step === slow) clock += 11_000;
      return passes(payload, await checks.take(pageId, payload, signal), nth);
    };
    const opened = await openDocument({
      script: whole, roots: ['skill-mount', 'sp-opening', 'skill-tpl-self-check', 'self-check-says'], data: {}, isText: opening === 'text',
      context: { ...looks, toolInfo: { id: CARD, tool: { name: 'skill_page_open', inputSchema: { type: 'object' } } } },
      around: (window, app) => {
        Object.assign(window, { performance: { now: () => clock } });
        window.document.documentElement.setAttribute('data-sp-in-chat', '');
        if (isHeldInline) app.moves = () => ({ error: { code: -32000, message: 'Not here.' } });
        const { deliver } = app;
        app.deliver = (said: any, ...more: unknown[]) => { if (said.result?.hostInfo) said.result.hostInfo.version = version; deliver(said, ...more); };
      },
      tools: { skill_page_sync: (asked: any) => {
        if (!isOneByOne) return answer(asked);
        const mine = before.then(() => answer(asked));
        before = mine;
        return mine;
      } },
    });
    if (opening === 'data') opened.app.say('ui/notifications/tool-result', { content: [], structuredContent: { pageId } });
    if (opening === 'text') opened.app.say('ui/notifications/tool-result', { content: [{ type: 'text', text: `page_id: ${pageId}` }] });
    await settle();
    if (opening === 'never') await opened.passed(1_000);
    return { ...opened, says: () => opened.page.getElementById('self-check-says').textContent, status: () => opened.page.body.querySelector('.sp-hosted-status').textContent };
  };

  const results = [];
  for (const [at, how] of SELF_CHECKS.entries()) {
    const pageId = `page-${at}`;
    checks.start(pageId, '9.8.7');
    const card = await mount(pageId, how);
    // The short calls beside the long one come 200 ms apart, and the service ends the long one after 25 s.
    for (let turn = 0; turn < 20 && !checks.resultOf(pageId)!.isEnded; turn++) {
      await card.passed(200);
      if (turn === 5) t.mock.timers.tick(25_000);
      await settle();
    }
    const result = checks.resultOf(pageId)!;
    assert.equal(result.isEnded, true, `${how.what}: ${result.text}`);
    assert.deepEqual(result.steps.filter(one => one.result !== 'pass').map(one => one.step), how.fails ? [how.fails] : [], `${how.what}: ${result.text}`);
    assert.deepEqual([card.says(), card.status()], [result.text, how.fails ? 'Failed' : 'Passed'], how.what);
    results.push(result);
  }
  assert.match(results[0]!.text, /^Self-check: pass, 6 of 6 steps passed\.\n1\. Versions: pass \(grimoire: 1\.0\.0, Claude Code: 9\.8\.7, app: 1\.0\)\n2\. .*: pass \(by: card and data\)/);
  assert.deepEqual(results.slice(0, 2).map(({ steps }) => steps[2]!.facts), ['data', 'text'].map(as => ({ bytes: 1_048_576, as })));
  assert.equal(results[9]!.steps[5]!.facts['slowest in ms'], 11_000, 'a slow call is told, and fails nothing');

  // The app may hold each later call of a card that it draws again, so the first answer has to bring the result (GRIM-796).
  const again = await mount('page-0', {});
  await again.passed(60_000);
  assert.deepEqual([again.says(), again.status()], [`${results[0]!.text}\nmounted again: 1`, 'Passed']);
  assert.deepEqual(again.app.calls.map(({ op }: { op: string }) => op), ['init'], 'and repeats nothing');

  const log = readFileSync(join(folder, 'page-check.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(log.map(line => line.result ?? line.note), [...SELF_CHECKS.map(one => (one.fails ? 'fail' : 'pass')), 'mounted again']);
  assert.doesNotMatch(JSON.stringify(log), /Timed out|does not want|toolu|stand-in/);
});
