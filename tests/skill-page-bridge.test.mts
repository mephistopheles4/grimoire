// The skill pages' bridge on the stand-in document: what a card in an app, and a copy in a browser, make of the service's answers. The page in
// it is one of the test's own, for what the skills' own pages do is theirs. skill-pages.test.mts holds which card the
// service gives the page to.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assembleSkillPageApp } from '../brigade/pages/assemble.ts';
import { loadBrigadeDeps } from '../brigade/service/deps.ts';
import { openDocument, settle } from './page-stand-in.mts';

const deps = await loadBrigadeDeps();
const app = assembleSkillPageApp(deps.dir, deps.html.parse, { views: [] });
const script = app.html.split('<script>').slice(1).map(part => part.split('</script>')[0]).join('\n');

type Asked = { op: string; view?: string; take?: boolean; ok?: boolean; code?: string; requestId?: string };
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
const hostOf = (shown: unknown[][]) => ({ __skillMounts: { groundtrack() {} }, __skillPageHost: { getState: () => ({}), onReload() {}, onHydrateState: (...given: unknown[]) => { shown.push(structuredClone(given)); } } });

/**
 * A card whose page the service gave it, as `view-1`; each press of Use it here gives the next one. `answers` may answer a
 * call in the service's place. A card with no place of its own is
 * told so, a poll with no answer is held, and any other call is taken.
 */
async function openCard(answers: (asked: Asked) => Answer | Promise<Answer> | undefined) {
  const shown: unknown[][] = [];
  let views = 0;
  const given = (more = {}) => ({ ...PAGE, data: {}, rev: 1, view: `view-${++views}`, ...more });
  const opened = await openDocument({
    script, roots: ['skill-mount', 'sp-opening', 'skill-tpl-groundtrack'], data: {},
    around: window => Object.assign(window, hostOf(shown)),
    tools: { skill_page_sync: (asked: Asked) => answers(asked) ?? (asked.op === 'init' ? given() : asked.op !== 'poll' ? { ok: true } : asked.view ? NEVER : TAKEN) },
  });
  opened.app.say('ui/notifications/tool-result', { content: [], structuredContent: { pageId: PAGE.pageId } });
  await settle();
  return { ...opened, ...viewOf(opened.page, shown), given, asked: (op: string): Asked[] => opened.app.calls.filter((call: Asked) => call.op === op) };
}

// Holds page-link C33.
test('in the app a card whose page another card takes shows it, takes no input and asks for nothing, until Use it here', async () => {
  let poll = heldAnswer();
  let savedState: unknown = { note: 'theirs' };
  const card = await openCard(asked => (asked.take ? { ...card.given(), savedState } : asked.op === 'poll' && asked.view ? poll.promise : undefined));
  assert.equal(card.status(), 'Live');
  assert.equal(card.isPaused(), false);

  poll.resolve(TAKEN);
  await settle();
  assert.equal(card.status(), 'Open elsewhere');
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
  assert.deepEqual(await late('late-1'), [true, undefined, [{ note: 'late-1' }, 'back']]);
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

const SECRET = 'a'.repeat(64);
/** How a copy signs in. The service closes one with another key for good. */
const hello = (resume: boolean) => ({ type: 'hello', pageId: PAGE.pageId, secret: SECRET, resume });

/** A copy in a tab of a browser. `sockets` holds its connections, and the test answers in the service's place. */
async function openTab() {
  const shown: unknown[][] = [];
  const sockets: any[] = [];
  const opened = await openDocument({
    script, roots: ['skill-mount', 'another-part'], data: { 'skill-page-config': { ...PAGE, surface: 'browser', wsPort: 1 } },
    around: window => Object.assign(window, hostOf(shown), {
      location: { hash: `#${SECRET}`, pathname: '/p/page-1', search: '' },
      history: { state: null as unknown, replaceState(state: unknown) { this.state = state; } },
      WebSocket: class {
        readyState = 1;
        sent: any[] = [];
        acts = new Map<string, (event: object) => void>();
        constructor() { sockets.push(this); }
        addEventListener(name: string, act: (event: object) => void) { this.acts.set(name, act); }
        send(text: string) { this.sent.push(JSON.parse(text)); }
      },
    }),
  });
  /** The newest connection opens, and the service gives it the page. */
  const takePage = async (answer = {}) => {
    sockets.at(-1).acts.get('open')({});
    sockets.at(-1).acts.get('message')({ data: JSON.stringify({ type: 'hello-ok', savedState: null, ...answer }) });
    await settle();
    return sockets.at(-1).sent[0];
  };
  const drop = async (code: number) => {
    sockets.at(-1).readyState = 3;
    sockets.at(-1).acts.get('close')({ code });
    await settle();
  };
  return { ...opened, ...viewOf(opened.page, shown), sockets, takePage, drop };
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
