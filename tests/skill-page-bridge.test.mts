// The skill pages' bridge on the stand-in document: what a card in an app or a Claude chat, and a copy in a browser, make of the service's answers. The page in
// it is one of the test's own, for what the skills' own pages do is theirs. skill-pages.test.mts holds which card the
// service gives the page to.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assembleSkillPageApp } from '../brigade/pages/assemble.ts';
import { loadBrigadeDeps } from '../brigade/service/deps.ts';
import { SKILL_PAGE_REFUSALS, SKILL_PAGE_REFUSAL_NEXTS } from '../brigade/service/words.ts';
import { openDocument, settle } from './page-stand-in.mts';

const deps = await loadBrigadeDeps();
const app = assembleSkillPageApp(deps.dir, deps.html.parse, { views: [] });
const script = app.html.split('<script>').slice(1).map(part => part.split('</script>')[0]).join('\n');

type Asked = { op: string; view?: string; take?: boolean; ok?: boolean; code?: string; requestId?: string; pageId?: string; submission?: number; text?: string; mark?: string; state?: unknown };
type Answer = Record<string, unknown>;
/** An answer that a test gives when it wants to. */
const heldAnswer = () => Promise.withResolvers<Answer>();
const NEVER = new Promise<Answer>(() => {});

const LOST = 'Your last change here came too late and was not kept. NEXT: ';
const NOT_SAVED = 'Your last change here was not saved. NEXT: ';
const PAGE = { skill: 'groundtrack', pageId: 'page-1', title: 'A page', kind: 'groundtrack' };
/** What another card's taking of the page looks like to this one. */
const TAKEN = { elsewhere: true };

/** What a test reads and presses in either copy. `shown` holds each state that the bridge gave the page, and how. */
function viewOf(page: any, shown: unknown[][]) {
  const text = (name: string) => page.body.querySelector(name).textContent;
  return {
    page, shown,
    status: () => text('.sp-hosted-status'),
    notice: () => text('.sp-hosted-notice'),
    /** The banner of a copy that waits, or nothing while it has the page. */
    elsewhere: () => { const banner = page.getElementById('sp-elsewhere-banner'); return banner.hidden ? '' : banner.textContent; },
    /** Whether the page takes no input, but for the bar at its bottom. */
    isPaused: () => {
      const parts = new Set(page.body.children.filter((one: { id: string }) => one.id !== 'sp-hosted-dock').map((one: { inert?: boolean }) => one.inert === true));
      return parts.size === 1 ? parts.has(true) : 'in part';
    },
    /** Whether the bar offers Open in browser. */
    canLeave: () => !page.body.querySelectorAll('button').find((button: { textContent: string }) => /^(Open|Reopen) in browser$/.test(button.textContent)).hidden,
    press: async (words: string) => {
      page.body.querySelectorAll('button').find((button: { textContent: string }) => button.textContent === words).click();
      await settle();
    },
    /** The person changes something in the page. */
    change: async (state: unknown) => {
      const saved = page.window.pageLink.saveState(state);
      await settle();
      return saved;
    },
  };
}
const SKILLS = ['eagle-eye', 'contract', 'groundtrack'];
const hostOf = (shown: unknown[][]) => ({ __skillMounts: Object.fromEntries(SKILLS.map(skill => [skill, () => {}])), __skillPageHost: { getState: () => ({}), onReload() {}, onHydrateState: (...given: unknown[]) => { shown.push(structuredClone(given)); } } });

/**
 * A card whose page the service gave it, as `view-1`; each press of Use it here gives the next one. `answers` may answer a
 * call in the service's place. A card with no place of its own is
 * told so, a poll with no answer is held, and any other call is taken. `more` is put into the page's window.
 */
async function openCard(answers: (asked: Asked) => Answer | Promise<Answer> | undefined, context = {}, more = {}) {
  const shown: unknown[][] = [];
  let pageState: unknown = {};
  let views = 0;
  const given = (more = {}) => ({ ...PAGE, data: {}, rev: 1, view: `view-${++views}`, ...more });
  const opened = await openDocument({
    script, roots: ['skill-mount', 'sp-opening', ...SKILLS.map(skill => `skill-tpl-${skill}`)], data: {}, context,
    around: window => {
      Object.assign(window, hostOf(shown), more);
      const host = window.__skillPageHost;
      const { onHydrateState } = host;
      Object.assign(host, { getState: () => pageState, onHydrateState: (...given: unknown[]) => { pageState = given[0] ?? {}; onHydrateState(...given); } });
    },
    tools: { skill_page_sync: (asked: Asked) => answers(asked) ?? (asked.op === 'init' ? given() : asked.op !== 'poll' ? { ok: true } : asked.view ? NEVER : TAKEN) },
  });
  opened.app.say('ui/notifications/tool-result', { content: [], structuredContent: { pageId: PAGE.pageId } });
  await settle();
  const view = viewOf(opened.page, shown);
  return { ...opened, ...view, given, change: (state: unknown) => { pageState = state; return view.change(state); }, asked: (op: string): Asked[] => opened.app.calls.filter((call: Asked) => call.op === op) };
}

// Holds page-link C33.
test('in the app a card whose page another card takes shows it, takes no input and asks for nothing, until Use it here', async () => {
  let poll = heldAnswer();
  let savedState: unknown = { note: 'theirs' };
  const card = await openCard(asked => (asked.take ? { ...card.given(), savedState } : asked.op === 'poll' && asked.view ? poll.promise : undefined));
  assert.equal(card.status(), 'Live');
  assert.equal(card.isPaused(), false);
  assert.equal(card.canLeave(), true);

  // A dialog that is open lies over the bar.
  let isClosed = false;
  const { querySelectorAll } = card.page;
  card.page.querySelectorAll = (selectors: string) => (selectors === 'dialog[open]' ? [{ close: () => { isClosed = true; } }] : querySelectorAll(selectors));
  poll.resolve(TAKEN);
  await settle();
  assert.equal(card.status(), 'Open elsewhere');
  assert.equal(isClosed, true);
  assert.equal(card.canLeave(), false, 'a paused card offers Open in browser');
  assert.match(card.elsewhere(), /^This page is open in another card of this chat\. This copy is paused/);
  assert.equal(card.isPaused(), true);
  assert.equal(card.page.getElementById('sp-hosted-dock').inert, undefined, 'its bar takes the press');
  await card.passed(600_000);
  assert.deepEqual(card.app.calls.map((call: Asked) => call.op), ['init', 'poll'], 'a paused card goes on calling');

  poll = heldAnswer();
  await card.press('Use it here');
  assert.equal(card.asked('init').at(-1)?.take, true);
  assert.equal(card.status(), 'Live');
  assert.equal(card.isPaused(), false);
  assert.deepEqual(card.shown.at(-1), [{ note: 'theirs' }, 'back'], 'the page comes with its answers');
  assert.equal(card.asked('poll').at(-1)?.view, 'view-2');

  // The person pressed Reset in the other card.
  poll.resolve(TAKEN);
  await settle();
  savedState = null;
  await card.press('Use it here');
  assert.deepEqual(card.shown.at(-1), [null, 'back']);
});

for (const isFirst of [true, false]) {
  // Holds page-link C33.
  test(`in the app a card that takes the page back stays live when its last ask while paused is answered late, ${isFirst ? 'before' : 'after'} the page comes`, async () => {
    const [lastAsk, taken] = [heldAnswer(), heldAnswer()];
    // It hears that it is paused while it answers a command, and asks for its commands once more, with no place of its own.
    const card = await openCard(asked => {
      if (asked.take) return taken.promise;
      if (asked.op === 'ack') return TAKEN;
      if (asked.op !== 'poll' || asked.view === 'view-2') return undefined;
      return asked.view === 'view-1' ? { commands: [{ id: 'read-1', kind: 'read' }] } : lastAsk.promise;
    });
    assert.equal(card.status(), 'Open elsewhere');
    assert.deepEqual(card.asked('poll').map(one => one.view), ['view-1', undefined]);

    await card.press('Use it here');
    if (isFirst) lastAsk.resolve(TAKEN);
    await settle();
    taken.resolve(card.given());
    await settle();
    lastAsk.resolve(TAKEN);
    await settle();
    assert.equal(card.status(), 'Live');
    assert.equal(card.isPaused(), false);
    assert.deepEqual(card.asked('poll').slice(2).map(one => one.view), ['view-2'], 'it asks for its commands again');
  });
}

/** A card that loses the page while its save is on its way. `answer` answers that save, and every later one is taken. */
async function cardWithLateSave() {
  const save = heldAnswer();
  let poll = heldAnswer();
  let saves = 0;
  const card = await openCard(asked => {
    if (asked.op === 'state') return saves++ === 0 ? save.promise : { ok: true };
    return asked.op === 'poll' ? poll.promise : undefined;
  });
  /** Another card takes the page. */
  const takeAway = async () => {
    const { resolve } = poll;
    poll = heldAnswer();
    resolve(TAKEN);
    await settle();
  };
  const isKept = card.page.window.pageLink.saveState({ note: 'mine' });
  await settle();
  await takeAway();
  assert.equal(card.status(), 'Open elsewhere');
  const answer = async (given: Answer) => {
    save.resolve(given);
    return await isKept;
  };
  return { ...card, answer, takeAway };
}

// Holds page-link C33, page-link C43.
test('in the app a card that took the page back stays live when a save from before is answered late, and says that it was not kept until a save holds it', async () => {
  const card = await cardWithLateSave();
  await card.press('Use it here');
  assert.equal(await card.answer({ ...TAKEN, isKept: false }), false);
  await settle();
  assert.equal(card.status(), 'Live');
  assert.equal(card.isPaused(), false);
  assert.ok(card.notice().startsWith(LOST), card.notice());
  assert.equal(await card.change({ note: 'mine again' }), true);
  assert.equal(card.notice(), '');
});

// Holds page-link C43.
test('in the app a paused card says of its late save that it was not kept and where to make it again, and nothing when it was kept', async () => {
  for (const [answer, isKept, words] of [
    [{ ...TAKEN, isKept: true }, true, undefined],
    [{ ...TAKEN, isKept: false }, false, `${LOST}Press Use it here, and make the change again.`],
    [{ ...TAKEN, poppedOut: true }, false, `${LOST}Make the change again in the copy of this page in your browser.`],
    [{ ok: false, error: 'Too large.', next: 'Shorten it.' }, false, `${NOT_SAVED}Press Use it here, and make the change again.`],
  ] as const) {
    const card = await cardWithLateSave();
    assert.equal(await card.answer(answer), isKept);
    await settle();
    assert.equal(card.status(), 'Open elsewhere');
    if (words) assert.ok(card.elsewhere().includes(words), card.elsewhere());
    else assert.doesNotMatch(card.elsewhere(), /NEXT:/);
    assert.equal(card.notice(), '', 'the banner alone says it');
    // The words are about that change, and not about the next time that the card waits.
    await card.press('Use it here');
    await card.takeAway();
    assert.equal(card.status(), 'Open elsewhere');
    assert.doesNotMatch(card.elsewhere(), /NEXT:/);
  }
});

// Holds page-link C43.
test('in the app a later save that is kept makes up for one that failed in a paused card', async () => {
  const [first, second, poll] = [heldAnswer(), heldAnswer(), heldAnswer()];
  const saves = [first, second];
  const card = await openCard(asked => (asked.op === 'state' ? saves.shift()!.promise : asked.op === 'poll' ? poll.promise : undefined));
  const kept = [{ note: 'one' }, { note: 'one and two' }].map(state => card.page.window.pageLink.saveState(state));
  await settle();
  poll.resolve(TAKEN);
  first.resolve({ ok: false });
  assert.equal(await kept[0], false);
  await settle();
  assert.ok(card.elsewhere().includes(NOT_SAVED), card.elsewhere());
  second.resolve({ ...TAKEN, isKept: true });
  assert.equal(await kept[1], true);
  await settle();
  assert.equal(card.status(), 'Open elsewhere');
  assert.doesNotMatch(card.elsewhere(), /NEXT:/);
});

// Holds page-link C43.
test('in the app the live card says that a change was not saved, until a later save holds it', async () => {
  for (const [fails, words] of [
    [{ refused: 'Refused: The app said no.' }, NOT_SAVED],
    [{ ok: false, error: 'Too large.', next: 'Shorten it.' }, 'Too large. NEXT: Shorten it.'],
  ] as const) {
    let answer: Answer | undefined = fails;
    const card = await openCard(asked => (asked.op === 'state' ? answer : undefined));
    assert.equal(await card.change({ note: 'mine' }), false);
    assert.ok(card.notice().startsWith(words), card.notice());
    answer = undefined;
    assert.equal(await card.change({ note: 'mine too' }), true);
    assert.equal(card.notice(), '');
  }
});

// Holds page-link C43.
test('in the app a card that has the page takes a late save of the card before, until a change of its own, and counts afresh each time the page comes', async () => {
  let poll = heldAnswer();
  // Its own save and its press are still on their way all along.
  const card = await openCard(asked => (asked.op === 'poll' ? poll.promise : asked.op === 'popout' || asked.op === 'state' ? NEVER : undefined));
  const say = async (answer: Answer) => {
    const { resolve } = poll;
    poll = heldAnswer();
    resolve(answer);
    await settle();
  };
  const late = async (id: string) => {
    await say({ commands: [{ id, kind: 'state', savedState: { note: id } }] });
    const { ok, code } = card.asked('ack').at(-1)!;
    return [ok, code, card.shown.at(-1)];
  };
  // A page may save as it takes the state, and that is no change of the person.
  const host = card.page.window.__skillPageHost;
  const { onHydrateState } = host;
  host.onHydrateState = (...given: unknown[]) => { onHydrateState(...given); void card.page.window.pageLink.saveState(given[0]); };
  assert.deepEqual(await late('late-1'), [true, undefined, [{ note: 'late-1' }, 'back']]);
  assert.deepEqual(card.asked('state'), []);
  void card.page.window.pageLink.saveState({ note: 'mine' });
  await settle();
  assert.deepEqual(await late('late-2'), [false, 'newer', [{ note: 'late-1' }, 'back']], 'its own change is the newer one');

  await say(TAKEN);
  await card.press('Use it here');
  assert.deepEqual(await late('late-3'), [true, undefined, [{ note: 'late-3' }, 'back']]);
  // On its way to the browser the page goes with what stands here now.
  await card.press('Open in browser');
  assert.deepEqual(await late('late-4'), [false, 'newer', [{ note: 'late-3' }, 'back']]);
});

/** What the service adds for a page in a Claude chat. `clearedAt` comes only after a Reset. */
const IN_CHAT = { view: 'view-1', quiet: true, key: 'key-1' };
const CARD = 'toolu_1';
/** The app asks the person about a call, and they say no. */
const HELD = { refused: 'The user does not want to run this tool.' };
const GONE = 'This page has closed. NEXT: Ask in the chat to open it again';
const KEEPS = `${GONE}; your answers are kept.`;
const MINE = { note: 'mine' };
const LATER = { note: 'later' };
/** When each test begins, by both clocks. */
const START = Date.parse('2026-12-03T14:20:00Z');
type Draft = { key: string; at: number; state: unknown };

/**
 * `kept` is the draft that the app has for the card from before, as when it loads again. `answers` may answer a call in the
 * service's place, and is given the time of the page's clock; the first call is given the page, and any other is taken. `drafts`
 * holds each draft that the app was given.
 */
async function openInChat({ kept, answers = () => undefined, keeps = () => ({}) }: { kept?: unknown; answers?: (asked: any, now: number) => Answer | Promise<Answer> | undefined; keeps?: () => object } = {}) {
  const shown: unknown[][] = [];
  const drafts: (Draft | null)[] = [];
  /** What the page was given at each redraw, and whether it knew that it is in a Claude chat when it was drawn. */
  const redrawn: unknown[] = [];
  const knew: unknown[] = [];
  let pageState: unknown = {};
  let now = () => 0;
  const given = (more = {}) => ({ ...PAGE, data: {}, rev: 1, ...IN_CHAT, savedState: null, now: now(), ...more });
  const opened = await openDocument({
    script, roots: ['skill-mount', 'sp-opening', 'skill-tpl-groundtrack'], data: {},
    context: { toolInfo: { id: CARD, tool: { name: 'skill_page_open', inputSchema: { type: 'object' } } }, ...(kept === undefined ? {} : { viewState: kept }) },
    around: (window, app) => {
      Object.assign(window, hostOf(shown));
      // The page's state is what it was last given, or what the person made of it since.
      const host = window.__skillPageHost;
      const { onHydrateState } = host;
      // A page may save as it is drawn, and that is no act of the person.
      window.__skillMounts.groundtrack = () => { knew.push(window.pageLink.isQuiet); window.pageLink.saveState({ note: 'as it is drawn' }); };
      Object.assign(host, { onReload: ({ data }: { data: unknown }) => void redrawn.push(data), getState: () => pageState, onHydrateState: (...given: unknown[]) => { pageState = given[0] ?? {}; onHydrateState(...given); } });
      window.document.documentElement.setAttribute('data-sp-in-chat', '');
      now = () => window.Date.now();
      app.keeps = (draft: Draft | null) => { drafts.push(draft); return keeps(); };
    },
    tools: { skill_page_sync: (asked: Asked) => answers(asked, now()) ?? (asked.op === 'init' ? given() : { ok: true }) },
  });
  opened.app.say('ui/notifications/tool-result', { content: [], structuredContent: { pageId: PAGE.pageId } });
  await settle();
  const view = viewOf(opened.page, shown);
  const link = opened.page.window.pageLink;
  return {
    ...opened, ...view, given, drafts, redrawn, knew,
    now: () => now(),
    calls: () => opened.app.calls.map(({ op }: Asked) => op),
    last: (op: string) => opened.app.calls.filter((call: Asked) => call.op === op).at(-1),
    opening: () => opened.page.getElementById('sp-opening').textContent,
    /** What the page says of where the draft is kept, or nothing. */
    keptWhere: () => { const line = opened.page.body.querySelector('.sp-draft-line'); return line.hidden ? '' : line.textContent; },
    change: async (state: unknown) => { pageState = state; await view.change(state); },
    reset: async () => { pageState = {}; const done = link.saveState(null, { reset: true }); await settle(); return done as Promise<boolean>; },
    send: async () => { const done = link.send('What I chose', {}); await settle(); return done as Promise<boolean>; },
    /** The app takes the card away. */
    end: async () => { opened.app.deliver({ jsonrpc: '2.0', id: 'end', method: 'ui/resource-teardown', params: {} }); await settle(); },
  };
}

// Holds page-link C44.
test('in a Claude chat a change makes no call, the app keeps it as the card\'s draft, and the card that loads again shows it and sends all of it', async () => {
  const card = await openInChat();
  assert.equal(card.status(), 'Ready');
  assert.deepEqual(card.knew, [true], 'the page words itself as it is drawn');
  assert.equal(card.keptWhere(), 'What you do here may be stored in your Claude account until you press Reset.');
  for (const note of ['m', 'mi', 'mine']) await card.change({ note });
  await card.passed(900);
  assert.equal(card.drafts.length, 0, 'no change goes to the app by itself');
  await card.passed(1_000);
  assert.deepEqual(card.drafts, [{ key: 'key-1', at: card.drafts[0]!.at, state: MINE }], 'the app has the last one, and nothing beside it');
  await card.passed(600_000);
  assert.deepEqual([card.calls(), card.drafts.length], [['init'], 1]);

  card.app.holds.add('ui/set-view-state');
  await card.change({ note: 'the app is taking this' });
  await card.passed(2_000);
  await card.change(LATER);
  card.app.holds.clear();
  card.app.release();
  await settle();
  await card.passed(2_000);
  assert.deepEqual(card.drafts.at(-1)?.state, LATER, 'what comes while the app takes a draft goes to it next');

  const again = await openInChat({ kept: card.drafts[0] });
  assert.deepEqual(again.shown, [[MINE, undefined]]);
  await again.change(LATER);
  await again.send();
  assert.equal(again.notice(), 'Sent to chat.');
  const { text, state, key, at } = again.last('submit');
  assert.deepEqual([text, state, key], ['What I chose', LATER, 'key-1']);
  assert.ok(at > START);
  assert.deepEqual(again.calls(), ['init', 'submit']);
});

// Holds page-link C44.
test('in a Claude chat the app gets the last change when it takes the card away, and the service hears nothing of it', async () => {
  const card = await openInChat();
  await card.change(MINE);
  await card.end();
  assert.deepEqual(card.drafts.map(one => one?.state), [MINE]);
  assert.deepEqual(card.calls(), ['init']);
  assert.equal(card.app.replies.at(-1).id, 'end', 'the app hears that the page is done');
});

// Holds page-link C44.
test('in a Claude chat Reset empties the draft and what was sent, also of a card that loaded again, and says so until it got through', async () => {
  const before = { key: 'key-1', at: START - 60_000, state: MINE };
  let answer: Answer | undefined = HELD;
  const card = await openInChat({ kept: before, answers: asked => (asked.op === 'state' ? answer : undefined) });
  const NOT_RESET = 'What you sent may still be kept on this computer. NEXT: Press Reset again.';
  for (const fails of [HELD, { ok: false }]) {
    answer = fails;
    assert.equal(await card.reset(), false);
    assert.equal(card.notice(), NOT_RESET);
    await card.passed(2_000);
    assert.deepEqual(card.drafts.at(-1)?.state, {}, 'an empty draft keeps what was sent from coming back');
    assert.equal(card.notice(), NOT_RESET, 'the draft that was kept does not take the words away');
  }
  answer = undefined;
  assert.equal(await card.reset(), true);
  await card.passed(2_000);
  assert.equal(card.drafts.at(-1), null);
  const { pageId, state, reset, key, at } = card.last('state');
  assert.deepEqual([pageId, state, reset, key], [PAGE.pageId, null, true, 'key-1']);
  assert.ok(at > before.at);
});

// Holds page-link C44.
test('in a Claude chat a page that is gone gives the draft to the service, and says that the answers are kept only when they are', async () => {
  const draft = { key: 'key-1', at: START - 1_000, state: MINE };
  for (const [by, answer, words, isLeft] of [
    ['load', { closed: true, isKept: true }, KEEPS, false],
    // The person pressed Reset in another card since, or sent something newer.
    ['load', { closed: true, isKept: false, isOld: true }, `${GONE}.`, false],
    ['load', { closed: true, isKept: false }, `${GONE}.`, true],
    ['send', { closed: true, isKept: true }, KEEPS, false],
    ['send', { closed: true, isKept: false }, `${GONE}.`, true],
  ] as const) {
    const what = `${by}: ${JSON.stringify(answer)}`;
    const card = await openInChat({ kept: draft, answers: asked => (asked.op === (by === 'load' ? 'init' : 'submit') ? answer : undefined) });
    if (by === 'send') assert.equal(await card.send(), false, what);
    else assert.deepEqual((({ key, at, state, quiet }) => ({ key, at, state, quiet }))(card.last('init')), { ...draft, quiet: true }, what);
    assert.equal(by === 'load' ? card.opening() : card.notice(), words, what);
    assert.equal(card.status(), 'Closed', what);
    await card.passed(2_000);
    assert.deepEqual(card.drafts, isLeft ? [] : [null], what);
    if (by === 'send') assert.equal(card.keptWhere() !== '', isLeft, what);
  }
});

// Holds page-link C44.
test('in a Claude chat what the person changes while a press is on its way stays, and counts as after it', async () => {
  for (const [press, answer] of [['reset', { ok: true }], ['send', { ok: true }]] as const) {
    const call = heldAnswer();
    const card = await openInChat({ answers: asked => (asked.op === 'init' ? undefined : call.promise) });
    const isDone = press === 'reset' ? card.page.window.pageLink.saveState(null, { reset: true }) : card.page.window.pageLink.send('What I chose', {});
    // Within one millisecond of the press.
    await card.change(LATER);
    call.resolve(answer);
    assert.equal(await isDone, true);
    await card.passed(2_000);
    const { at, state } = card.drafts.at(-1)!;
    assert.deepEqual(state, LATER, press);
    assert.ok(at > card.last(press === 'reset' ? 'state' : 'submit').at, press);
  }
});

// Holds page-link C44.
test('in a Claude chat what the person changes while a send to a page that is gone is on its way goes to the next opening too, or stays with the card', async () => {
  for (const [offered, isLeft] of [[{ closed: true, isKept: true }, false], [HELD, true]] as const) {
    const sent = heldAnswer();
    const card = await openInChat({ answers: asked => (asked.op === 'submit' ? sent.promise : asked.state ? offered : undefined) });
    const isDone = card.page.window.pageLink.send('What I chose', {});
    await card.change(LATER);
    sent.resolve({ closed: true, isKept: true });
    assert.equal(await isDone, false);
    await card.passed(2_000);
    assert.equal(card.notice(), KEEPS);
    const { state, key, at } = card.last('init');
    assert.deepEqual([state, key], [LATER, 'key-1'], 'the page offers it to the service');
    assert.ok(at > card.last('submit').at, 'the service would take it for older than the send');
    assert.deepEqual(card.drafts.at(-1)?.state ?? null, isLeft ? LATER : null);
    assert.equal(card.keptWhere() !== '', isLeft);
  }
});

// Holds page-link C44.
test('in a Claude chat each act is dated by the clock of the service, and after all that the page knows of', async () => {
  // How far the service's clock is from the page's, and how long the first call takes on its way there and back.
  for (const [gap, thereMs, backMs] of [[0, 0, 0], [-600_000, 0, 0], [600_000, 0, 0], [0, 0, 9_000], [0, 9_000, 0]] as const) {
    const back = heldAnswer();
    const card = await openInChat({ answers: asked => (asked.op === 'init' ? back.promise : undefined) });
    await card.passed(thereMs);
    const answer = card.given({ now: card.now() + gap });
    await card.passed(backMs);
    back.resolve(answer);
    await settle();
    await card.change(MINE);
    await card.passed(1_000);
    await card.send();
    await card.reset();
    const dates = [card.drafts[0]!.at, card.last('submit').at, card.last('state').at];
    const from = START + gap + thereMs + backMs;
    assert.ok(dates.every(at => at >= from && at <= from + 5_000), `${gap}, ${thereMs}, ${backMs}: ${dates.map(at => at - from)}`);
    assert.deepEqual(dates, [...new Set(dates)].sort((a, b) => a - b), 'each comes after the one before');
  }
  // The Reset that the service tells of came in the very millisecond of its answer.
  let cleared = 0;
  const card = await openInChat({ answers: (asked, now) => {
    if (asked.op !== 'init') return undefined;
    cleared = now;
    return { ...PAGE, data: {}, rev: 1, ...IN_CHAT, savedState: null, clearedAt: now, now };
  } });
  await card.change(MINE);
  await card.passed(1_000);
  assert.ok(card.drafts[0]!.at > cleared, 'the next load would take the change for one from before the Reset');
});

// Holds page-link C44.
test('in a Claude chat a card that loads again drops its draft when Reset was pressed in another card since, or when it is of another draft of the page', async () => {
  const draft = { key: 'key-1', at: START - 1_000, state: MINE };
  const sent = { note: 'sent since' };
  for (const [more, shown, drafts] of [
    [{ clearedAt: draft.at - 1 }, [[MINE, undefined]], []],
    // The person went on after a send.
    [{ savedState: sent }, [[MINE, undefined]], []],
    [{ clearedAt: draft.at }, [], [null]],
    [{ clearedAt: draft.at + 1, savedState: sent }, [[sent, undefined]], [null]],
    [{ clearedAt: draft.at + 1, key: 'key-2' }, [], [null]],
    [{ key: 'key-2', savedState: sent }, [[sent, undefined]], []],
  ] as const) {
    const card = await openInChat({ kept: draft, answers: asked => (asked.op === 'init' ? ({ ...PAGE, data: {}, rev: 1, ...IN_CHAT, savedState: null, now: START, ...more }) : undefined) });
    await card.passed(2_000);
    assert.deepEqual([card.shown, card.drafts], [shown, drafts], JSON.stringify(more));
  }
});

// Holds page-link C44.
test('in a Claude chat a page that the chat has changed says so at the send, and Use it here brings the change with what the person did', async () => {
  const card = await openInChat({ answers: asked => {
    if (asked.op === 'init' && asked.take) return card.given({ rev: 2, key: 'key-2', data: { title: 'Changed' } });
    return asked.op === 'submit' && asked.rev === 1 ? TAKEN : undefined;
  } });
  await card.change(MINE);
  assert.equal(await card.send(), false);
  assert.equal(card.status(), 'Open elsewhere');
  assert.match(card.elsewhere(), /^The chat has changed this page since\. NEXT: Press Use it here\. Your answers here stay\./);
  await card.press('Use it here');
  assert.equal(card.status(), 'Ready');
  assert.equal(card.isPaused(), false);
  assert.deepEqual(card.redrawn, [{ title: 'Changed' }]);
  assert.deepEqual(card.shown, [], 'nothing goes over what stands in the page');
  await card.passed(2_000);
  assert.deepEqual((({ key, state }) => [key, state])(card.drafts.at(-1)!), ['key-2', MINE], 'the draft goes with the changed page');
  await card.send();
  assert.equal(card.notice(), 'Sent to chat.');
  assert.deepEqual([card.last('submit').rev, card.last('submit').state], [2, MINE]);
});

// Holds page-link C44.
test('in a Claude chat whose app keeps no draft the page says so, and a send that the app held can be made again', async () => {
  let answer: Answer | undefined = HELD;
  const card = await openInChat({ keeps: () => ({ error: { code: -32601, message: 'Method not found' } }), answers: asked => (asked.op === 'submit' ? answer : undefined) });
  await card.change(MINE);
  await card.passed(1_000);
  assert.equal(card.notice(), 'The app could not keep what you did here. NEXT: Send it before you leave this card.');
  assert.equal(card.keptWhere(), '', 'it says that something is stored');
  assert.equal(await card.send(), false);
  assert.equal(card.notice(), 'The app did not let this send through. NEXT: Send it again, and allow it if the app asks.');
  assert.equal(card.isPaused(), false);
  answer = undefined;
  assert.equal(await card.send(), true);
  assert.equal(card.notice(), 'Sent to chat.');
});

/** What the service says when the browser did not start. The page is in the browser for it all the same. */
const NOT_STARTED = { ok: false, poppedOut: true, url: 'http://127.0.0.1:1/p/page-1', openedByHost: false, error: 'Could not open the skill page in a browser.', next: 'Press Open in browser again, or ask in the chat for the link of the page.' };
const OPENED = { ok: true, poppedOut: true, openedByHost: true };
const LEAVING = 'Opening in your browser. This page takes no changes until then. NEXT: Allow it if the app asks.';
const NOT_OPENED = 'Could not open in browser. NEXT: Ask in the chat to open the page there.';

/** A card whose presses of Open in browser the test answers, each in `presses`. `answers` may answer any other call. */
async function cardThatLeaves(isClaude: boolean, answers: (asked: any) => Answer | Promise<Answer> | undefined = () => undefined) {
  const presses: PromiseWithResolvers<Answer>[] = [];
  const answer = (asked: any) => {
    if (asked.op !== 'popout') return answers(asked);
    presses.push(heldAnswer());
    return presses.at(-1)!.promise;
  };
  const card = await (isClaude ? openInChat({ answers: answer }) : openCard(answer, { toolInfo: { id: CARD, tool: { name: 'skill_page_open', inputSchema: { type: 'object' } } } }));
  const host = card.page.window.__skillPageHost;
  let now: unknown = {};
  if (!isClaude) host.getState = () => now;
  return {
    ...card, presses, host,
    change: async (state: unknown) => { now = state; return await card.change(state); },
    leave: async (words = 'Open in browser') => { await card.press(words); return card.app.calls.filter((call: Asked) => call.op === 'popout').at(-1); },
    answer: async (nth: number, given: Answer) => { presses[nth]!.resolve(given); await settle(); },
  };
}

for (const isClaude of [true, false]) {
  const what = isClaude ? 'in a Claude chat' : 'in the app';

  // Holds page-link C43.
  test(`${what} a page on its way to the browser takes no change, goes with all that was done, and goes on when it did not open`, async () => {
    const act = heldAnswer();
    const polls = [act.promise];
    const card = await cardThatLeaves(isClaude, asked => (asked.op === 'poll' ? polls.shift() ?? NEVER : undefined));
    await card.change(MINE);
    await card.passed(2_000);
    const { state, rev, view } = await card.leave();
    assert.deepEqual([state, rev], [MINE, 1]);
    assert.equal(card.isPaused(), true);
    assert.equal(card.notice(), LEAVING);
    if (!isClaude) {
      act.resolve({ commands: [{ id: 'act-1', kind: 'act', action: { op: 'press', index: 0 } }] });
      await settle();
      assert.match(view, /^view-\d+$/, 'the service knows by it which card left');
      const { requestId, ok, code } = card.app.calls.find((call: Asked) => call.op === 'ack');
      assert.deepEqual([requestId, ok, code], ['act-1', false, 'pageDisconnected'], 'the agent changes nothing either');
      assert.equal(card.app.calls.find((call: Asked) => call.op === 'state').rev, 1, 'the service can tell a save of older data by it');
    }

    await card.answer(0, HELD);
    assert.equal(card.notice(), NOT_OPENED);
    assert.equal(card.isPaused(), false);
    await card.change(LATER);
    const second = await card.leave();
    assert.deepEqual(second.state, LATER);
    await card.answer(1, { ok: true, poppedOut: true, url: 'http://127.0.0.1:1/p/page-1', openedByHost: false });
    assert.equal(card.status(), 'Popped out');
    assert.equal(card.notice(), '');
    assert.deepEqual(card.app.links, ['http://127.0.0.1:1/p/page-1'], 'the app opens the link when the service could not');
    await card.passed(2_000);
    if (isClaude) {
      assert.ok(second.at > START);
      assert.equal((card as Awaited<ReturnType<typeof openInChat>>).drafts.at(-1), null, 'the browser has it now, and what the app keeps only gets older');
      assert.equal((card as Awaited<ReturnType<typeof openInChat>>).keptWhere(), '', 'nothing is stored in the account any more');
    }
    await card.leave('Open in browser again');
    assert.equal(card.presses.length, 3);
  });

  // Holds page-link C43.
  test(`${what} the page takes input again only when no press is left that may still open it, and a late answer changes nothing`, async () => {
    const card = await cardThatLeaves(isClaude);
    await card.leave();
    await card.answer(0, NOT_STARTED);
    assert.equal(card.notice(), wordsOf(NOT_STARTED));
    assert.equal(card.isPaused(), false);
    await card.change(MINE);
    assert.deepEqual((await card.leave()).state, MINE, 'what was done since the browser did not start goes along');
    await card.leave();
    await card.answer(1, HELD);
    assert.deepEqual([card.isPaused(), card.notice()], [true, LEAVING], 'the other press may still open it');
    await card.leave();
    await card.answer(3, OPENED);
    assert.deepEqual([card.status(), card.notice()], ['Popped out', '']);
    await card.answer(2, HELD);
    assert.deepEqual([card.status(), card.notice()], ['Popped out', ''], 'the answer to an older press comes last');

    const refused = await cardThatLeaves(isClaude);
    await refused.leave();
    await refused.leave();
    await refused.answer(1, HELD);
    assert.equal(refused.isPaused(), true, 'the first press may still open it');
    await refused.answer(0, OPENED);
    assert.equal(refused.status(), 'Popped out');
  });

  // Holds page-link C43.
  test(`${what} a card that is not drawn yet leaves for the browser without a word of answers`, async () => {
    const card = await cardThatLeaves(isClaude, asked => (asked.op === 'init' ? NEVER : undefined));
    const asked = await card.leave();
    assert.deepEqual([asked.pageId, 'state' in asked], [PAGE.pageId, false]);
    await card.answer(0, OPENED);
    assert.equal(card.page.getElementById('sp-popout-card').hidden, false, 'it says where the page is');
  });
}

// Holds page-link C43.
test('in the app a save that was on its way when the page left says nothing in the card, for the browser has that change', async () => {
  const save = heldAnswer();
  const card = await cardThatLeaves(false, asked => (asked.op === 'state' ? save.promise : undefined));
  const isKept = card.change(MINE);
  await settle();
  assert.deepEqual((await card.leave()).state, MINE);
  await card.answer(0, OPENED);
  save.resolve({ ok: false, poppedOut: true });
  assert.equal(await isKept, false);
  assert.deepEqual([card.status(), card.notice()], ['Popped out', '']);
});

// Holds page-link C46.
test('in the app a press that meets newer data of the chat waits for that, and then goes with what the page carried over', async () => {
  for (const isReloadFirst of [true, false]) {
    const polls = [heldAnswer(), heldAnswer()];
    let polled = 0;
    const card = await cardThatLeaves(false, asked => (asked.op === 'poll' ? polls[polled++]?.promise ?? NEVER : undefined));
    await card.change(MINE);
    // The page keeps what still fits, and saves as it redraws.
    card.host.onReload = () => void card.change({ note: 'carried over' });
    const before = card.app.calls.filter((call: Asked) => call.op === 'state').length;
    await card.leave();
    const reload = async () => { polls[0]!.resolve({ commands: [{ id: 'reload-1', kind: 'reload', rev: 2, title: 'Changed', data: {} }] }); await settle(); };
    if (isReloadFirst) await reload();
    await card.answer(0, { retryAfterReload: 2 });
    assert.equal(card.isPaused(), true);
    if (!isReloadFirst) {
      assert.equal(card.presses.length, 1, 'it waits for the newer data');
      await reload();
    }
    assert.equal(card.presses.length, 2);
    assert.equal(card.app.calls.find((call: Asked) => call.op === 'ack').requestId, 'reload-1');
    const { state, rev } = card.app.calls.filter((call: Asked) => call.op === 'popout').at(-1);
    assert.deepEqual([state, rev], [{ note: 'carried over' }, 2]);
    assert.equal(card.app.calls.filter((call: Asked) => call.op === 'state').length, before, 'a save of the redraw would go over what is kept for the newer data');
    await card.answer(1, OPENED);
    assert.equal(card.status(), 'Popped out');
  }
});

// Holds page-link C43.
test('in a Claude chat a card that loads again after a press that opened nothing takes its draft along at the next one', async () => {
  const kept = { key: 'key-1', at: START - 1_000, state: MINE };
  const card = await openInChat({ kept, answers: asked => (asked.op === 'init' ? { ...PAGE, data: {}, rev: 1, ...IN_CHAT, savedState: null, now: START, poppedOut: true } : asked.op === 'popout' ? OPENED : undefined) });
  assert.equal(card.status(), 'Popped out');
  await card.press('Open in browser again');
  const { key, at, state } = card.last('popout');
  assert.deepEqual({ key, at, state }, kept);
});

// Holds page-link C39.
test('in a Claude chat a page whose first call the app held goes on once a press of Open in browser got through', async () => {
  let isHeld = true;
  const card = await cardThatLeaves(true, asked => (asked.op !== 'init' ? undefined : isHeld ? HELD : { ...PAGE, data: {}, rev: 1, ...IN_CHAT, savedState: null, now: START, poppedOut: true }));
  assert.equal(card.status(), 'Not connected');
  isHeld = false;
  await card.leave();
  await card.answer(0, OPENED);
  assert.deepEqual(card.app.calls.map((call: Asked) => call.op), ['init', 'popout', 'init']);
  assert.equal(card.status(), 'Popped out');
});

// Holds page-link C44.
test('in a Claude chat a page that is gone at a press of Open in browser gives its draft to the next opening, and takes no change meanwhile', async () => {
  for (const isKept of [true, false]) {
    const given = heldAnswer();
    const card = await cardThatLeaves(true, asked => (asked.op === 'init' && asked.state ? given.promise : undefined));
    await card.change(MINE);
    await card.leave();
    await card.answer(0, { refused: 'Refused: No skill page with that id is open. NEXT: Call skill_page_open.' });
    const { pageId, key, state } = card.app.calls.at(-1);
    assert.deepEqual([pageId, key, state], [PAGE.pageId, 'key-1', MINE]);
    assert.equal(card.isPaused(), true, 'a change now would be in neither place');
    given.resolve({ closed: true, isKept });
    await settle();
    assert.deepEqual([card.status(), card.notice()], ['Closed', isKept ? KEEPS : `${GONE}.`]);
  }
});

const SECRET = 'a'.repeat(64);
/** How a copy signs in. The service closes one with another key for good. */
const hello = (resume: boolean) => ({ type: 'hello', pageId: PAGE.pageId, secret: SECRET, resume });

/** A copy in a tab of a browser. `sockets` holds its connections, and the test answers in the service's place. `more` is put into the page's window. */
async function openTab(more = {}, config = {}) {
  const shown: unknown[][] = [];
  const sockets: any[] = [];
  const opened = await openDocument({
    script, roots: ['skill-mount', 'another-part'], data: { 'skill-page-config': { ...PAGE, surface: 'browser', wsPort: 1, ...config } },
    around: window => Object.assign(window, hostOf(shown), {
      location: { hash: `#${SECRET}`, pathname: '/p/page-1', search: '' },
      history: { state: null as unknown, address: undefined as unknown, replaceState(state: unknown, _: string, address?: string) { this.state = state; this.address = address ?? this.address; } },
      WebSocket: class {
        readyState = 1;
        sent: any[] = [];
        acts = new Map<string, (event: object) => void>();
        constructor() { sockets.push(this); }
        addEventListener(name: string, act: (event: object) => void) { this.acts.set(name, act); }
        send(text: string) { this.sent.push(JSON.parse(text)); }
        close() { this.readyState = 3; }
      },
    }, more),
  });
  /** The newest connection opens, and the service gives it the page. */
  const hear = async (message: object) => { sockets.at(-1).acts.get('message')({ data: JSON.stringify(message) }); await settle(); };
  const takePage = async (answer = {}) => {
    sockets.at(-1).acts.get('open')({});
    await hear({ type: 'hello-ok', savedState: null, ...answer });
    return sockets.at(-1).sent[0];
  };
  const drop = async (code: number) => {
    sockets.at(-1).readyState = 3;
    sockets.at(-1).acts.get('close')({ code });
    await settle();
  };
  return { ...opened, ...viewOf(opened.page, shown), sockets, hear, takePage, drop };
}

// Holds page-link C17.
test('in a browser the copy that another one takes the page from pauses and stays quiet, and Use it here takes the page back', async () => {
  const tab = await openTab();
  assert.deepEqual(await tab.takePage({ tookOver: true, savedState: { note: 'theirs' } }), hello(false), 'a load takes the page');
  assert.equal(tab.status(), 'Live');
  assert.deepEqual(tab.shown.at(-1), [{ note: 'theirs' }, 'new']);

  // A connection that is lost comes back by itself, and takes the page from nobody. The page hears that nobody had it meanwhile, so what the person did stays.
  await tab.drop(1006);
  await tab.passed(5_000);
  assert.equal(tab.sockets.length, 2);
  assert.deepEqual(await tab.takePage({ savedState: { note: 'theirs' } }), hello(true));
  assert.deepEqual(tab.shown.at(-1), [{ note: 'theirs' }, undefined]);

  await tab.drop(4409);
  assert.equal(tab.status(), 'Open elsewhere');
  assert.match(tab.elsewhere(), /^This page is open in another tab or window\. This copy is paused/);
  assert.equal(tab.isPaused(), true);
  await tab.passed(600_000);
  assert.equal(tab.sockets.length, 2, 'the paused copy connects by itself');

  await tab.press('Use it here');
  assert.equal(tab.sockets.length, 3);
  assert.deepEqual(await tab.takePage({ tookOver: true, savedState: { note: 'changed there' } }), hello(false));
  assert.equal(tab.status(), 'Live');
  assert.equal(tab.isPaused(), false);
  assert.deepEqual(tab.shown.at(-1), [{ note: 'changed there' }, 'back']);

  // The person pressed Reset in the other copy.
  await tab.drop(4409);
  await tab.press('Use it here');
  await tab.takePage({ tookOver: true });
  assert.deepEqual(tab.shown.at(-1), [null, 'back']);
});

// Holds page-link C17, page-link C18.
test('in a browser the icon asks once for a copy in the default browser, says when none opened, and the copy it left goes quiet', async () => {
  const tab = await openTab();
  const icon = tab.page.body.querySelectorAll('button').find((button: any) => button.getAttribute('aria-label') === 'Open in your browser');
  const isOff = () => icon.getAttribute('aria-disabled') === 'true';
  const press = async () => { icon.click(); await settle(); };
  const asks = () => tab.sockets.flatMap(socket => socket.sent).filter(({ type }) => type === 'open_in_browser').length;
  assert.equal(isOff(), true, 'it has no connection yet');
  await press();
  await tab.takePage();
  assert.deepEqual([isOff(), asks()], [false, 0]);

  await press();
  await press();
  assert.deepEqual([isOff(), asks()], [true, 1], 'a second press meanwhile opens nothing more');
  await tab.hear({ type: 'open_failed', error: 'It did not open.', next: 'Press again.' });
  assert.deepEqual([tab.notice(), tab.status(), tab.isPaused(), isOff()], ['It did not open. NEXT: Press again.', 'Live', false, false]);

  // The answer to a press is lost with the connection.
  await press();
  await tab.drop(1006);
  assert.equal(tab.notice(), '');
  await tab.passed(5_000);
  await tab.takePage();
  assert.equal(isOff(), false);

  await press();
  await tab.drop(4409);
  assert.match(tab.elsewhere(), /^This page is now open in your browser\. This copy is paused/);
  assert.deepEqual([icon.hidden, tab.isPaused()], [true, true]);
  const { length } = tab.sockets;
  await tab.passed(600_000);
  assert.deepEqual([tab.sockets.length, asks()], [length, 3]);
});

const saidAs = (key: 'chatRefused' | 'chatWaits') => ({ error: SKILL_PAGE_REFUSALS[key], next: SKILL_PAGE_REFUSAL_NEXTS[key] });
const wordsOf = ({ error, next }: { error: string; next: string }) => `${error} NEXT: ${next}`;
const SENT = 'Sent to chat.';
const NO_ANSWER = 'This send got no answer. NEXT: Look in the chat. If it is not there, send it again.';
/** How the service answers a send that the card is to put in the chat, and what it says once the app took it. */
const TO_CHAT = { ok: true, wakeText: 'What the person sent', submission: 7, ifRefused: saidAs('chatRefused') };
/** The app refuses a message with an answer that says so, or with an error. */
const APP_SAYS_NO = [{ isError: true }, { error: { code: -32000, message: 'Denied' } }];

/** A card of the live page with a service that remembers what the chat took, as the real one does. `say` answers the poll that it holds, and `tell` does so with commands. */
async function openSender({ answer = TO_CHAT, opening = {}, state = {}, context = {} }: { answer?: Answer; opening?: object; state?: unknown; context?: object } = {}) {
  let poll = heldAnswer();
  let mark: string | undefined;
  const card = await openCard(asked => {
    if (asked.op === 'init') return { ...PAGE, data: {}, rev: 1, view: 'view-1', savedState: state, ...opening };
    if (asked.op === 'submit') { mark = asked.mark; return answer; }
    if (asked.op === 'sent') return { ok: true, sentMark: mark };
    if (asked.op === 'claim') return asked.requestId === 'wake-1' ? { ok: true, wakeText: 'What the browser sent' } : { ok: true, isOver: true };
    return asked.op === 'poll' ? poll.promise : undefined;
  }, context);
  const say = async (given: Answer) => {
    const { resolve } = poll;
    poll = heldAnswer();
    resolve(given);
    await settle();
  };
  const tell = (...commands: object[]) => say({ commands });
  const send = async () => { const done: Promise<boolean> = card.page.window.pageLink.send('What I chose', {}); await settle(); return done; };
  /** The service has forgotten what was sent, after another draft. */
  const redraft = () => { mark = undefined; return tell({ id: 'reload-1', kind: 'reload', rev: 2, title: 'A newer draft', kindName: PAGE.kind, data: {}, savedState: undefined }); };
  return { ...card, say, tell, send, redraft, ops: () => card.app.calls.map((call: Asked) => call.op), isKept: () => card.page.window.pageLink.wasKept as boolean };
}

// Holds page-link C26.
test('in the app a page says that its send is in the chat only when it was taken, and else what stopped it', async () => {
  for (const [answer, taken, words, isKept] of [
    [TO_CHAT, {}, SENT, false],
    ...APP_SAYS_NO.map(no => [TO_CHAT, no, wordsOf(saidAs('chatRefused')), true] as const),
    // The agent already waited for it, so nothing goes to the chat.
    [{ ok: true }, undefined, SENT, false],
    [{ ok: false, error: 'These answers are of another draft.', next: 'Ask for the page again.' }, undefined, 'These answers are of another draft. NEXT: Ask for the page again.', false],
    [{ refused: 'Refused: Not now. NEXT: Press again.' }, undefined, 'Refused: Not now. NEXT: Press again.', false],
    [{ ok: false, ...saidAs('chatWaits'), isKept: true }, undefined, wordsOf(saidAs('chatWaits')), true],
    // The app's own words, where it gives the card no id.
    [HELD, undefined, `${HELD.refused} NEXT: Try again, or ask in the chat to open the page again.`, false],
    [{ error: { code: -32000, message: 'Timed out' } }, undefined, NO_ANSWER, false],
  ] as const) {
    const card = await openSender({ answer });
    card.app.takes = () => taken;
    card.app.holds.add('ui/message');
    const sent = card.send();
    await settle();
    const isForChat = taken !== undefined;
    assert.deepEqual(card.app.messages, isForChat ? [TO_CHAT.wakeText] : []);
    if (isForChat) assert.deepEqual([card.notice(), card.asked('sent')], ['Sending…', []]);
    card.app.release();
    assert.equal(await sent, words === SENT);
    await settle();
    assert.equal(card.notice(), words);
    assert.equal(card.isKept(), isKept, 'whether the page may offer its own copy');
    const [asked] = card.asked('submit');
    assert.deepEqual([asked!.pageId, asked!.view, asked!.text], [PAGE.pageId, 'view-1', 'What I chose']);
    assert.deepEqual(card.asked('sent').map(({ pageId, view, submission }) => ({ pageId, view, submission })), isForChat && words === SENT ? [{ pageId: PAGE.pageId, view: 'view-1', submission: TO_CHAT.submission }] : []);
  }
});

test('a page that could not be drawn says why, and what to do', async () => {
  const card = await openCard(() => undefined, {}, { __skillMounts: { [PAGE.skill]: () => { throw new Error('no such step'); } } });
  assert.equal(card.notice(), 'View error: no such step. NEXT: Tell the agent in the chat what this line says, so that it can open the page again.');
});

// Holds page-link C34.
test('in the app a send under way is said to be sent only for the answers and the draft in it, and in the card that has the page by then', async () => {
  type Sender = Awaited<ReturnType<typeof openSender>>;
  for (const [what, meanwhile, words] of [
    ['nothing else', async () => {}, SENT],
    ['a change of what the send leaves out', (card: Sender) => card.change({ move: 1, note: 'mine' }), SENT],
    ['other answers', (card: Sender) => card.change({ move: 2 }), ''],
    ['another draft', (card: Sender) => card.redraft(), ''],
  ] as const) {
    const card = await openSender({ state: { move: 1 } });
    card.app.holds.add('ui/message');
    const sent = card.send();
    await settle();
    await meanwhile(card);
    card.app.release();
    assert.equal(await sent, true);
    await settle();
    assert.equal(card.notice(), words, what);
  }

  // Another card takes the page: the one that sent still says to the service that the app took it, and the live one hears that.
  const [sender, live] = [await openSender({ state: { move: 1 } }), await openSender({ state: { move: 1 } })];
  sender.app.holds.add('ui/message');
  const sent = sender.send();
  await settle();
  await sender.say(TAKEN);
  sender.app.release();
  await sent;
  assert.deepEqual(sender.asked('sent').map(({ pageId, submission }) => ({ pageId, submission })), [{ pageId: PAGE.pageId, submission: TO_CHAT.submission }]);
  const { mark } = sender.asked('submit')[0]!;
  await live.tell({ id: 'cmd-1', kind: 'sent', sentMark: mark });
  assert.equal(live.notice(), SENT);
  await live.change({ move: 2 });
  assert.equal(live.notice(), '');
  await live.tell({ id: 'cmd-2', kind: 'sent', sentMark: mark });
  assert.equal(live.notice(), '', 'the live card shows other answers by now');
});

const PICKED = { option: 'job-b', fields: { does: 'x' } };
const VIEW = { graphId: 'g', runIndex: 0, move: 1, tab: 'code', view: 'graph', layer: 'all' };
/** What the person answers on each skill's page, the same as it comes back, and other answers: one for each part that the send is about. */
const ANSWERED = {
  'eagle-eye': [{ sel: { a: 'a1', b: 'b1' }, view: 'sheet' }, { sel: { b: 'b1', a: 'a1' }, view: 'findings' }, [{ sel: { a: 'a2', b: 'b1' } }]],
  contract: [{ answers: [['job', PICKED]], edits: [] }, { answers: [['job', { fields: { does: 'x' }, option: 'job-b', restored: true }]], edits: [] }, [{ answers: [], edits: [] }, { answers: [['job', PICKED]], edits: [{ op: 'remove', id: 'duty-read' }] }]],
  groundtrack: [VIEW, { ...VIEW, note: 'mine' }, [{ graphId: 'h' }, { runIndex: 1 }, { move: 2 }, { tab: 'files' }, { view: 'tree' }, { layer: 'one' }].map(other => ({ ...VIEW, ...other }))],
} as const;

for (const [skill, [answers, same, others]] of Object.entries(ANSWERED)) {
  // Holds page-link C34.
  test(`in the app a page that loads again sends and changes nothing, and says Sent to chat only for the answers that were sent: ${skill}`, async () => {
    const before = await openSender({ opening: { skill }, state: answers });
    assert.equal(await before.send(), true);
    const { mark: sentMark } = before.asked('submit')[0]!;
    const again = (state: unknown, more = {}) => openSender({ opening: { skill, sentMark, ...more }, state });

    const card = await again(same);
    assert.equal(card.notice(), SENT);
    // An app may give the opening's result when the card has its page already. Asking again would take the page from this very card.
    card.app.say('ui/notifications/tool-result', { content: [], structuredContent: { pageId: PAGE.pageId } });
    await settle();
    assert.deepEqual([card.ops(), card.app.messages], [['init', 'poll'], []], 'loading made a call that is not a read');
    for (const other of others) {
      await card.change(other);
      assert.equal(card.notice(), '', `other answers: ${JSON.stringify(other)}`);
      await card.change(same);
      assert.equal(card.notice(), SENT, 'the answers that were sent are back');
    }
    assert.equal((await again(others[0])).notice(), '', 'it came back with other answers');
    assert.equal((await again(same, { sentMark: undefined })).notice(), '', 'nothing was sent');

    const reset = await again(same);
    await reset.page.window.pageLink.saveState(null, { reset: true });
    assert.equal(reset.notice(), '', 'after Reset');
    await reset.change(same);
    assert.equal(reset.notice(), '', 'nor when the answers come back');

    const redrawn = await again(same);
    await redrawn.redraft();
    assert.equal(redrawn.notice(), '', 'another draft with the same answers');
    assert.equal(await redrawn.send(), true);
    assert.equal(redrawn.notice(), SENT);
  });
}

// Holds page-link C14, page-link C20, page-link C26.
test('a card whose page is in the browser puts each send from there in the chat once, and goes on calling while the app asks', async () => {
  for (const [taken, ok] of [[{}, true], ...APP_SAYS_NO.map(no => [no, false] as const)] as const) {
    const card = await openSender({ opening: { skill: 'page', kind: 'page', poppedOut: true } });
    assert.equal(card.page.getElementById('sp-popout-card').querySelector('h2').textContent, 'Popped out to browser');
    card.app.takes = () => taken;
    card.app.holds.add('ui/message');
    await card.tell({ id: 'wake-1', kind: 'wake' });
    assert.deepEqual(card.app.messages, ['What the browser sent']);
    assert.deepEqual([card.asked('poll').length, card.asked('ack').length], [2, 0], 'the app has not said anything yet');
    // One that the service gave to somebody else meanwhile.
    await card.tell({ id: 'wake-2', kind: 'wake' });
    card.app.release();
    await settle();
    assert.deepEqual(card.asked('ack').map(({ requestId, view, ok }) => ({ requestId, view, ok })), [{ requestId: 'wake-1', view: 'view-1', ok }]);
    assert.deepEqual([card.asked('claim').length, card.app.messages.length], [2, 1]);
  }
});

// Holds page-link C7, page-link C14.
test('in the app a page that the chat closes says so and pauses, and only a live card says at its end that it goes', async () => {
  const end = async (card: Awaited<ReturnType<typeof openSender>>) => { card.app.deliver({ jsonrpc: '2.0', id: 'end', method: 'ui/resource-teardown', params: {} }); await settle(); };
  const closed = await openSender();
  await closed.say({ ok: true, closed: true, poppedOut: false, commands: [{ id: 'close-1', kind: 'close' }] });
  assert.deepEqual([closed.status(), closed.notice(), closed.isPaused()], ['Closed', KEEPS, true]);
  await end(closed);
  assert.deepEqual(closed.asked('detach'), []);
  await closed.passed(600_000);
  assert.equal(closed.asked('poll').length, 1, 'a closed page goes on calling');

  const live = await openSender();
  await end(live);
  assert.deepEqual(live.asked('detach').map(({ pageId, view }) => [pageId, view]), [[PAGE.pageId, 'view-1']]);
  assert.equal(live.app.replies.at(-1).id, 'end', 'the app hears that it may take the card away');
});

// Holds page-link C26.
test('in a browser a page says what became of each of its sends, and why one was not taken', async () => {
  const tab = await openTab();
  const { pageLink } = tab.page.window;
  const send = async (text: string): Promise<{ done: Promise<boolean>; id: string }> => {
    const done = pageLink.send(text, {});
    await settle();
    const { type, id, text: sent } = tab.sockets.at(-1).sent.at(-1);
    assert.deepEqual([type, sent], ['submit', text]);
    return { done, id };
  };
  tab.sockets[0].readyState = 0;
  assert.equal(await pageLink.send('too early'), false);
  assert.equal(tab.notice(), 'Not connected to the Brigade service yet. NEXT: Send it again when this bar says Live. If it does not, ask in the chat to open the page again.');
  tab.sockets[0].readyState = 1;
  await tab.takePage();
  for (const [answer, words, isKept] of [
    [{ ok: true }, SENT, false],
    [{ ok: false, ...saidAs('chatWaits'), isKept: true }, wordsOf(saidAs('chatWaits')), true],
    [{ ok: false, error: 'block: not a contract.', next: 'Press Sign.' }, 'block: not a contract. NEXT: Press Sign.', false],
  ] as const) {
    const { done, id } = await send('mine');
    assert.equal(tab.notice(), 'Sending…');
    await tab.hear({ type: 'submit_ack', id, ...answer });
    assert.deepEqual([await done, tab.notice(), pageLink.wasKept], [answer.ok, words, isKept]);
  }
  // Each answer is about its own send, whichever comes first.
  const [first, second] = [await send('first'), await send('second')];
  await tab.hear({ type: 'submit_ack', id: second.id, ok: false, ...saidAs('chatWaits'), isKept: true });
  await tab.hear({ type: 'submit_ack', id: first.id, ok: true });
  assert.deepEqual([await first.done, await second.done], [true, false]);

  const lost = await send('lost');
  await tab.drop(1006);
  assert.equal(await lost.done, false);
  assert.equal(tab.notice(), NO_ANSWER);

  // The chat closes the page before it answers the send.
  const closed = await openTab();
  const unanswered = closed.page.window.pageLink.send('mine', {});
  await settle();
  await closed.hear({ type: 'close' });
  await closed.drop(1000);
  assert.deepEqual([await unanswered, closed.notice()], [false, 'The chat closed this page. NEXT: Ask in the chat to open it again.']);
});

// Holds page-link C9, page-link C24, page-link C25.
test('in a browser the secret goes from the address into the tab\'s history entry, for a reload alone, and is gone once the page is closed', async () => {
  const KEPT = { skillPageSecret: SECRET };
  const tab = await openTab();
  const { history } = tab.page.window;
  assert.deepEqual([structuredClone(history.state), history.address], [KEPT, '/p/page-1']);

  const back = (type: string, state: unknown = KEPT) => openTab({
    location: { hash: '', pathname: '/p/page-1', search: '' }, performance: { getEntriesByType: () => [{ type }] },
    history: { state, replaceState(next: unknown) { this.state = next; } },
  });
  const reloaded = await back('reload');
  assert.deepEqual(await reloaded.takePage(), hello(false));
  const returned = await back('back_forward', { ...KEPT, own: 1 });
  assert.equal((await returned.takePage()).secret, '');
  assert.deepEqual(structuredClone(returned.page.window.history.state), { own: 1 }, 'the page\'s own fields stay');

  for (const [end, words] of [
    [(one: typeof tab) => one.hear({ type: 'close' }), 'The chat closed this page. NEXT: Ask in the chat to open it again.'],
    [(one: typeof tab) => one.drop(4401), 'This tab could not connect to the chat, so the page is closed here. NEXT: Open the link from the chat, or ask there to open the page again.'],
  ] as const) {
    const one = await openTab();
    await one.takePage();
    await end(one);
    assert.deepEqual([one.status(), one.notice(), one.page.window.history.state], ['Closed', words, null]);
    await one.drop(1000);
    await one.passed(600_000);
    assert.equal(one.sockets.length, 1, 'a closed page connects again');
  }
});

// Holds page-link C14.
test('in a browser the page says for as long as it lasts that the chat\'s pane is gone', async () => {
  const tab = await openTab();
  const isSaid = () => !tab.page.getElementById('sp-detached-banner').hidden;
  await tab.takePage({ poppedOut: true, paneDetached: false });
  assert.deepEqual([tab.status(), isSaid()], ['Popped out', false]);
  await tab.hear({ type: 'pane_detached' });
  assert.equal(isSaid(), true);
  await tab.hear({ type: 'pane_attached' });
  assert.equal(isSaid(), false);
  await tab.drop(1006);
  await tab.passed(5_000);
  await tab.takePage({ poppedOut: true, paneDetached: true });
  assert.equal(isSaid(), true, 'it went while the page had no connection');
});

// Holds page-link C27.
test('a page follows the theme of its app, or else of the system, until the person presses its button, also after a reload', async () => {
  const systemOf = (isDark: boolean) => {
    const acts: (() => void)[] = [];
    const dark = { matches: isDark, addEventListener: (_: string, act: () => void) => void acts.push(act) };
    return { turn: (now: boolean) => { dark.matches = now; for (const act of acts) act(); }, matchMedia: (query: string) => (query === '(prefers-color-scheme: dark)' ? dark : { matches: false, addEventListener() {} }) };
  };
  const isDark = (one: { page: any }) => one.page.documentElement.getAttribute('data-vl-scheme') === 'dark';
  /** A press inside the element that `selector` names. */
  const pressIn = (one: { send: (name: string, event: object) => Promise<void> }, name: string) => one.send('click', { target: { closest: (selector: string) => (selector === name ? {} : null) } });
  const BUTTON = '[data-vl-scheme-toggle]';

  const system = systemOf(false);
  const card = await openCard(() => undefined, { theme: 'dark' }, { matchMedia: system.matchMedia });
  const appTurns = async (theme: string) => { card.app.say('ui/notifications/host-context-changed', { theme }); await settle(); };
  assert.equal(isDark(card), true);
  await appTurns('light');
  system.turn(true);
  assert.equal(isDark(card), false, 'the app names a theme, so the system\'s does not count');
  await appTurns('dark');
  assert.equal(isDark(card), true);
  await pressIn(card, '[data-send]');
  await appTurns('light');
  assert.equal(isDark(card), false, 'a press of something else');
  await pressIn(card, BUTTON);
  await appTurns('dark');
  assert.equal(isDark(card), false);

  const own = systemOf(true);
  const tab = await openTab({ matchMedia: own.matchMedia });
  assert.equal(isDark(tab), true);
  own.turn(false);
  assert.equal(isDark(tab), false);
  await pressIn(tab, BUTTON);
  own.turn(true);
  assert.equal(isDark(tab), false);

  // The button keeps the person's choice, and the page's first script puts it back before this one runs.
  const localStorage = { getItem: (name: string) => (name === 'vellum-scheme' ? 'light' : null) };
  assert.equal(isDark(await openTab({ matchMedia: systemOf(true).matchMedia, localStorage })), false);
  assert.equal(isDark(await openTab({ matchMedia: systemOf(true).matchMedia }, { skill: 'page' })), false, 'a page of its own look');
});

// Holds page-link C4, page-link C5.
test('the agent\'s press and words reach the page\'s controls, and not those that are the person\'s own', async () => {
  const card = await openSender();
  const pressed: string[] = [];
  const mount = card.page.getElementById('skill-mount');
  const add = (tag: string, label: string, more: Record<string, string> = {}) => {
    const node = Object.assign(card.page.createElement(tag), { nodeType: 1 });
    for (const [name, value] of Object.entries({ 'aria-label': label, ...more })) node.setAttribute(name, value);
    node.addEventListener('click', () => pressed.push(label));
    mount.appendChild(node);
    return node;
  };
  const heard: string[] = [];
  const name = Object.assign(add('input', 'Name'), { dispatchEvent: ({ type }: Event) => heard.push(type) });
  add('button', 'More');
  add('button', 'Send it', { 'data-send': '' });
  add('button', 'Reset');
  add('button', 'Undo reset', { class: 'reset' });
  add('button', 'Later', { 'aria-disabled': 'true' });
  let acts = 0;
  const act = async (action: object) => {
    const id = `act-${++acts}`;
    await card.tell({ id, kind: 'act', action });
    const { ok, code, requestId } = card.asked('ack').at(-1)!;
    assert.equal(requestId, id);
    return ok ? 'done' : code;
  };
  for (const [action, said] of [
    [{ op: 'press', label: 'More' }, 'done'],
    [{ op: 'fill', label: 'Name', value: 'Ada' }, 'done'],
    [{ op: 'fill', label: 'More', value: 'x' }, 'notTextInput'],
    [{ op: 'press', label: 'Send it' }, 'sendProtected'],
    [{ op: 'press', label: 'Reset' }, 'resetProtected'],
    [{ op: 'press', label: 'Undo reset' }, 'resetProtected'],
    [{ op: 'press', label: 'Later' }, 'controlDisabled'],
    [{ op: 'press', label: 'Nowhere' }, 'controlNotFound'],
  ] as const) assert.equal(await act(action), said, JSON.stringify(action));
  assert.deepEqual([pressed, name.value, heard], [['More'], 'Ada', ['input', 'change']]);
});
