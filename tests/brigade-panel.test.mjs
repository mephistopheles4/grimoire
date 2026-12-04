// The Brigade panel's page (docs/spec/0020-brigade-panel-antigravity.md, S7), as its script runs:
// on a small stand-in document, with a stand-in app and a clock that moves when a test says so.
// The claim numbers are that spec's S11, and the letters and numbers are the rules of
// brigade/panel/DESIGN.md. The page for a browser (docs/spec/0021-brigade-panel-browser.md, S4.1)
// runs on the same document, with a stand-in for its server. The last test runs the page in a
// real Chrome, because a stand-in cannot show what the page's policy stops.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createContext, runInContext } from 'node:vm';
import { assembleBrowserPage, assemblePage } from '../brigade/panel/assemble.ts';
import { PANEL_REFUSALS, REFUSALS, WEB_SAYS } from '../brigade/service/words.ts';

const KEY = 'a'.repeat(32);
const LEAD = '1f3c9a2b-1111-4222-8333-444444444444';
const scriptOf = page => page.split('<script>')[1].split('</script>')[0];
const script = scriptOf(assemblePage());
const browserScript = scriptOf(assembleBrowserPage().html);

// --- a document with only what the page uses ---

class Style extends Map {
  setProperty(name, value) { this.set(name, value); }
  getPropertyValue(name) { return this.get(name) ?? ''; }
  removeProperty(name) { this.delete(name); }
}

class Element {
  constructor(tag, page) {
    Object.assign(this, { tag, page, kids: [], attributes: new Map(), style: new Style(), parent: undefined, value: '', checked: false });
    this.classList = { toggle: (name, isOn) => this.setAttribute('class', isOn ? name : '') };
  }
  get tagName() { return this.tag.toUpperCase(); }
  get firstChild() { return this.kids[0] ?? null; }
  get nextSibling() { return this.parent.kids[this.parent.kids.indexOf(this) + 1] ?? null; }
  get isConnected() { return this === this.page.body || (this.parent?.isConnected ?? false); }
  get textContent() { return this.kids.map(kid => kid.data ?? kid.textContent).join(''); }
  set textContent(text) { this.kids = text === '' ? [] : [{ data: text, parent: this }]; }
  set innerHTML(_) { throw new Error('The page made markup from a string.'); }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) { this.attributes.delete(name); }
  insertBefore(node, at) {
    node.remove();
    this.kids.splice(at ? this.kids.indexOf(at) : this.kids.length, 0, node);
    node.parent = this;
  }
  remove() {
    this.parent?.kids.splice(this.parent.kids.indexOf(this), 1);
    this.parent = undefined;
    if (!this.page.activeElement.isConnected) this.page.activeElement = this.page.body;
  }
  all() { return this.kids.flatMap(kid => (kid.all ? [kid, ...kid.all()] : [])); }
  is(selector) {
    if (selector.startsWith('.')) return (this.getAttribute('class') ?? '').split(' ').includes(selector.slice(1));
    return selector.startsWith('[') ? this.attributes.has(selector.slice(1, -1)) : this.tag === selector;
  }
  querySelectorAll(selectors) { return this.all().filter(node => selectors.split(', ').some(selector => node.is(selector))); }
  querySelector(selectors) { return this.querySelectorAll(selectors)[0] ?? null; }
  closest(selector) { return this.is(selector) ? this : (this.parent?.closest(selector) ?? null); }
  focus() { this.page.activeElement = this; }
  scrollIntoView() {}
  // Each element stands 10 lower than the one before it, so a new one above moves it.
  getBoundingClientRect() { return { left: 0, top: this.page.body.all().indexOf(this) * 10 - this.page.window.scrollY, width: 0, height: 0 }; }
}

class Text {
  constructor(data) { this.data = data; }
  get nextSibling() { return this.parent.kids[this.parent.kids.indexOf(this) + 1] ?? null; }
  remove() { this.parent?.kids.splice(this.parent.kids.indexOf(this), 1); this.parent = undefined; }
}

const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise(setImmediate);
};

/**
 * The page, drawn and connected. `snapshot` is what the service answers, and a test changes it.
 * `app` holds what the page sent: `app.calls`, `app.messages`, `app.links`, `app.told`. A function in
 * `app.tools` answers a tool. What `app.holds` names gets no answer until `app.release()`.
 * With `answers` it is the page for a browser, whose every request `answers(path)` may answer
 * with `{ status, body }` in the server's place. `app.posts` then holds what it sent.
 */
async function openPage(changes = {}, { abilities = { message: {}, openLinks: {} }, context = {}, isHidden = false, host = 'antigravity', isSilent = false, tools = {}, answers, hash = '#the-code' } = {}) {
  const clock = { now: Date.parse('2026-12-03T14:20:00Z'), timers: new Map(), last: 0 };
  const listeners = new Map();
  const listen = (name, act) => listeners.set(name, [...(listeners.get(name) ?? []), act]);
  const parent = {};
  const page = { hidden: isHidden, addEventListener: listen, execCommand: () => true };
  const window = {
    parent, addEventListener: listen, document: page, scrollX: 0, scrollY: 0, scrollTo(x, y) { window.scrollY = y; },
    matchMedia: () => ({ matches: false }), getSelection: () => ({ selectAllChildren() {} }), navigator: { platform: 'Win32' },
    ResizeObserver: class { observe() {} },
    setTimeout: (act, ms, ...given) => { clock.timers.set(++clock.last, { act: () => act(...given), at: clock.now + ms }); return clock.last; },
    clearTimeout: id => clock.timers.delete(id),
    Date: class extends Date {
      constructor(...given) { super(...(given.length ? given : [clock.now])); }
      static now() { return clock.now; }
    },
  };
  page.window = window;
  page.createElement = tag => {
    assert.notEqual(tag, 'form', 'a sandboxed page never gets a form\'s submit');
    return new Element(tag, page);
  };
  page.createElementNS = (_, tag) => new Element(tag, page);
  page.createTextNode = data => new Text(data);
  page.documentElement = new Element('html', page);
  page.body = new Element('body', page);
  page.activeElement = page.body;
  page.getElementById = id => page.body.all().find(node => node.getAttribute('id') === id) ?? null;
  for (const id of ['panel', 'live', 'page-key', 'page-host']) {
    const node = new Element('div', page);
    node.setAttribute('id', id);
    page.body.insertBefore(node);
  }
  page.getElementById('page-key').textContent = JSON.stringify(KEY);
  page.getElementById('page-host').textContent = JSON.stringify(host);

  const snapshot = {
    fallbackMode: false, activeLead: LEAD, acts: 'on', linearSlug: null, cards: [], todos: [], requests: [], usage: [], errors: {},
    pullRequests: { open: [], draft: [], merged: [], closed: [] },
    decisions: { toReview: null, flagged: [], history: [], hasMoreHistory: false, counts: { toReview: 0, toReviewInAll: 0, history: 0 }, markAllDigest: 'd1', markAllCount: 0 },
    autonomy: { level: 2, setAt: clock.now }, ...changes,
  };
  const app = {
    calls: [], messages: [], links: [], told: [], replies: [], posts: [], addresses: [], holds: new Set(isSilent ? ['panel_snapshot'] : []), held: [], takes: () => ({}),
    tools: { panel_snapshot: ({ countsOnly }) => (countsOnly ? { counts: ['2 live members', '1 waiting request'] } : snapshot), ...tools },
    deliver: (data, source = parent) => { for (const act of listeners.get('message')) act({ source, data }); },
    say: (method, params) => app.deliver({ jsonrpc: '2.0', method, params }),
    release: () => { for (const answer of app.held.splice(0)) answer(); },
  };
  parent.postMessage = message => {
    const { id, method, params } = structuredClone(message);
    const answer = result => () => app.deliver({ jsonrpc: '2.0', id, result: structuredClone(result) });
    const give = (name, act) => (app.holds.has(name) ? app.held.push(act) : setImmediate(act));
    if (method === undefined) app.replies.push(message);
    if (method?.startsWith('ui/notifications/')) app.told.push(method);
    if (method === 'ui/initialize') give(method, answer({ hostCapabilities: abilities, hostContext: context }));
    if (method === 'ui/open-link') { app.links.push(params.url); give(method, answer({})); }
    if (method === 'ui/message') { app.messages.push(params.content[0].text); give(method, answer(app.takes())); }
    if (method !== 'tools/call') return;
    app.calls.push({ tool: params.name, ...params.arguments });
    give(params.name, () => {
      const given = app.tools[params.name](params.arguments);
      answer(typeof given === 'string' ? { isError: true, content: [{ type: 'text', text: `Refused: ${given}.` }] } : { content: [], structuredContent: given })();
    });
  };

  // --- what the page for a browser has around it ---
  const call = ({ tool, inputs }) => {
    app.calls.push({ tool, ...inputs });
    const given = app.tools[tool](inputs);
    return typeof given === 'string' ? { refused: `Refused: ${given}.` } : { data: given };
  };
  Object.assign(window, {
    location: { hash }, history: { replaceState: (...given) => app.addresses.push(given[2]) }, AbortSignal: { timeout: patience => ({ patience }) },
    fetch: async (path, { headers, body, ...options }) => {
      assert.equal(app.addresses[0], '/', 'the code is out of the address before anything is sent');
      app.posts.push({ path, token: headers.Authorization, body: JSON.parse(body), keepalive: options.keepalive });
      if (path === '/call') assert.equal(options.signal.patience, 30_000);
      const { status = 200, body: given } = answers(path) ?? { body: path === '/sign-in' ? { token: 'the-token', lead: LEAD } : call(JSON.parse(body)) };
      return { status, ok: status === 200, json: async () => structuredClone(given), text: async () => given };
    },
  });

  createContext(window);
  window.window = window;
  runInContext(answers ? browserScript : script, window);
  await settle();

  const passed = async ms => {
    const end = clock.now + ms;
    for (;;) {
      const [id, timer] = [...clock.timers].sort(([, a], [, b]) => a.at - b.at)[0] ?? [];
      if (!timer || timer.at > end) break;
      clock.timers.delete(id);
      clock.now = Math.max(clock.now, timer.at);
      timer.act();
      await settle();
    }
    clock.now = end;
    await settle();
  };
  const root = page.getElementById('panel');
  const seen = () => root.textContent;
  const buttons = () => root.querySelectorAll('button, a, input, textarea').filter(node => !node.closest('[hidden]'));
  const find = label => buttons().find(node => node.textContent === label || node.getAttribute('aria-label') === label || node.getAttribute('id') === label);
  const event = (more = {}) => ({ detail: 1, preventDefault() {}, ...more });
  const press = async (label, more) => {
    const node = find(label);
    assert.ok(node, `no "${label}" in: ${seen()}`);
    node.focus();
    node.onclick(event(more));
    await settle();
  };
  const type = async (id, text) => {
    const node = page.getElementById(id);
    node.focus();
    node.value = text;
    node.oninput({ target: node });
    await settle();
  };
  const turnTo = async isHidden => {
    page.hidden = isHidden;
    for (const act of listeners.get('visibilitychange')) act();
    await settle();
  };
  const leave = async () => {
    for (const act of listeners.get('pagehide')) act();
    await settle();
  };
  const isOff = label => find(label).getAttribute('aria-disabled') === 'true';
  const callsOf = tool => app.calls.filter(call => call.tool === tool);
  const asked = () => callsOf('panel_snapshot').length;
  return { app, snapshot, page, root, passed, seen, find, press, type, turnTo, leave, isOff, callsOf, asked };
}

const member = (name, more = {}) => ({ id: name.padEnd(32, '0'), name, harness: 'Codex', repository: 'acme/harbour', issue: 'HAR-1', state: 'idle', isLive: true, leadGone: false, ...more });
const card = (title, more = {}) => ({ title, work: `${title} does its work`, settings: 'GPT, high', status: 'idle', word: 'idle', group: 'working', since: 0, member: member(title), ...more });
const ask = (title, quickDigest = 'q1') => card(title, { quickAction: { action: 'ask', label: 'Ask', line: `What does ${title} need from me?`, quickDigest } });
const request = (input = 'npm test', more = {}) => ({ id: 'r1', member: 'm1', name: 'tide-tables', kind: 'execute', title: 'Run the tests', options: [], input: input.slice(0, 2000), fullLength: input.length, detailLoaded: false, firstSeenAt: 0, ...more });
const HALF = 500;

// --- what reaches the page ---

test('claim 12: the page takes no message but the app\'s, and answers a ping', async () => {
  const { app, seen } = await openPage({ cards: [card('tide-tables')] });
  assert.match(seen(), /tide-tables/);
  for (const source of [{}, null]) app.deliver({ jsonrpc: '2.0', id: 'p0', method: 'ping' }, source);
  assert.equal(app.replies.length, 0);
  app.deliver({ jsonrpc: '2.0', id: 'p1', method: 'ping' });
  assert.deepEqual(app.replies.map(({ id, result }) => [id, { ...result }]), [['p1', {}]]);
});

test('claim 12: an answer from another window is not taken for the app\'s', async () => {
  const opened = await openPage();
  opened.app.holds.add('panel_snapshot');
  await opened.passed(2500);
  const forged = { ...opened.snapshot, cards: [card('forged')] };
  for (let id = 1; id < 9; id++) opened.app.deliver({ jsonrpc: '2.0', id, result: { structuredContent: forged } }, {});
  await settle();
  assert.doesNotMatch(opened.seen(), /forged/);
});

test('claim 12: hostile text stays text', async () => {
  const hostile = '<img src=x onerror=alert(1)><script>alert(1)</script>';
  const { seen, root } = await openPage({
    cards: [card(hostile, { work: hostile })], todos: [{ id: 't1', text: hostile, session: hostile, isDone: false }], requests: [request(hostile, { title: hostile, name: hostile })],
  });
  assert.equal(seen().split(hostile).length - 1, 7);
  assert.equal(root.querySelectorAll('img, script').length, 0);
});

test('claim 12: the app\'s variables pass only with a plain name, and its colours only as a full set', async () => {
  const { page, app } = await openPage({}, { context: { theme: 'dark' } });
  const root = page.documentElement.style;
  const change = variables => app.say('ui/notifications/host-context-changed', { styles: { variables } });
  assert.equal(root.get('color-scheme'), 'dark');
  change({ '--font-sans': 'Inter', 'color': 'red', '--a b': 'red', [`--${'a'.repeat(81)}`]: 'red', '--color-text-primary': '#111' });
  assert.deepEqual([...root.keys()].filter(name => !['color-scheme', '--head', '--foot'].includes(name)), ['--font-sans', '--color-text-primary']);
  assert.equal(page.body.style.get('--sans'), 'var(--font-sans)');
  assert.equal(page.body.style.has('--text'), false, 'one colour alone is not used');
  const names = ['background', 'text', 'border'].flatMap(part => ['primary', 'secondary', 'info', 'warning', 'danger'].map(kind => `--color-${part}-${kind}`));
  change(Object.fromEntries([...names, '--color-background-inverse', '--color-text-inverse'].map(name => [name, '#123456'])));
  assert.equal(page.body.style.get('--text'), 'var(--color-text-primary)');
  assert.equal([...page.body.style.keys()].length, 18);
  app.say('ui/notifications/host-context-changed', { theme: 'light', styles: { variables: { '--color-border-danger': null } } });
  assert.equal(root.get('color-scheme'), 'light');
  assert.equal(page.body.style.has('--text'), false, 'the set is no longer whole');
});

test('claim 12: a link opens only on a press, through the app, and only to the two places', async () => {
  const pull = (number, url) => ({ number, state: 'open', title: `PR ${number}`, cardTitle: 'x', url });
  const urls = ['https://github.com/acme/harbour/pull/1', 'https://linear.app/acme/issue/HAR-1', 'https://github.com.evil.example/1', 'http://github.com/1', 'javascript:alert(1)'];
  const { app, find, press } = await openPage({ pullRequests: { open: urls.map((url, index) => pull(String(index + 1), url)), draft: [], merged: [], closed: [] } });
  await press('tab-pulls');
  assert.deepEqual(app.links, []);
  let kept = 0;
  for (const number of [1, 2]) await press(`open pull request PR ${number}`, { preventDefault: () => kept++ });
  assert.equal(kept, 2, 'the page itself goes nowhere');
  assert.deepEqual(app.links, urls.slice(0, 2));
  for (const number of [3, 4, 5]) assert.equal(find(`open pull request PR ${number}`), undefined);
});

test('E6: a link that the app does not open shows its address', async () => {
  const url = 'https://linear.app/acme/issue/HAR-1';
  const { press, root, app } = await openPage({ todos: [{ id: 't1', text: 'Look', label: 'HAR-1', url, isDone: false }] }, { abilities: {} });
  await press('HAR-1');
  assert.deepEqual(root.querySelectorAll('.note').map(node => node.textContent), [url]);
  assert.deepEqual(app.links, []);
});

// --- the calls ---

test('claim 12: every call carries the page\'s key, and at most four are under way, a press before a poll', async () => {
  const todos = [1, 2, 3, 4, 5, 6].map(id => ({ id: `t${id}`, text: `to-do ${id}`, isDone: false }));
  const { app, press, passed, asked } = await openPage({ todos });
  app.tools.panel_toggle_todo = () => ({ isTicked: true, isDone: false });
  app.holds.add('panel_toggle_todo');
  for (const id of [1, 2, 3, 4]) await press(`Done: to-do ${id}`);
  const before = app.calls.length;
  await passed(2500); // A poll is due, and waits.
  await press('Done: to-do 5');
  assert.equal(app.calls.length, before);
  app.held.shift()();
  await settle();
  assert.equal(app.calls[before].id, 't5');
  assert.ok(app.calls.every(({ key }) => key === KEY));
  const polls = asked();
  await passed(31_000); // None of the four gets an answer.
  assert.ok(asked() > polls, 'their places are free again');
});

test('claim 12: a call that the app never answers gives its place back after 30 seconds', async () => {
  const { app, press, passed, seen, asked, callsOf } = await openPage({ todos: [{ id: 't1', text: 'one', isDone: false }] });
  app.holds.add('panel_snapshot');
  await passed(2500);
  const before = asked();
  await passed(29_000);
  assert.equal(asked(), before, 'one poll is under way at most');
  app.holds.clear();
  app.holds.add('panel_toggle_todo');
  await passed(4000);
  assert.ok(asked() > before, 'the poll that got no answer holds up no other');
  app.tools.panel_toggle_todo = () => ({ isTicked: true, isDone: false });
  await press('Done: one', { detail: 2 });
  assert.equal(callsOf('panel_toggle_todo').length, 0, 'the second click of a double click does not untick it');
  await press('Done: one');
  await press('Done: one');
  assert.equal(callsOf('panel_toggle_todo').length, 1, 'the box is off until the answer (X7)');
  await passed(30_000);
  assert.match(seen(), /No answer came\. It may have worked, so look before you press again\./);
});

test('claim 12: a hidden page asks nothing, and asks at once when it is seen again', async () => {
  const { asked, passed, turnTo, app } = await openPage();
  assert.equal(app.calls[0].includeMic, true);
  await passed(2500);
  assert.equal(asked(), 2);
  await turnTo(true);
  await passed(60_000);
  assert.equal(asked(), 2);
  await turnTo(false);
  assert.equal(asked(), 3);
  const unseen = await openPage({}, { isHidden: true });
  assert.equal(unseen.asked(), 0);
});

test('claim 11: the mic\'s band shows while there is a frame, with a poll each half second, and one gap keeps it', async () => {
  const opened = await openPage({ mic: { stamp: 1, word: 'hearing', digits: '012345670123456701234567', voice: 'on' } });
  const { snapshot, seen, passed, asked, press, callsOf, app } = opened;
  assert.match(seen(), /Hearing/);
  app.tools.panel_mic_command = () => ({ written: 'mute' });
  for (const label of ['Mute mic', 'Mute voice']) await press(label, { detail: 2 });
  assert.equal(callsOf('panel_mic_command').length, 0, 'the second click of a double click does not undo the first');
  await press('Mute mic');
  assert.deepEqual(callsOf('panel_mic_command'), [{ tool: 'panel_mic_command', command: 'mute', key: KEY }]);
  const before = asked();
  await passed(2500);
  assert.equal(asked() - before, 5);
  snapshot.mic = null;
  await passed(500);
  assert.match(seen(), /Hearing/);
  await passed(500);
  assert.doesNotMatch(seen(), /Hearing/);
});

test('claim 12: a refresh keeps the typing, the focus and what is open', async () => {
  const { snapshot, page, press, type, passed, seen, find } = await openPage({ cards: [card('berth-planner')] });
  await press('berth-planner');
  await press('level-3');
  await type('goal', 'HAR-1 merged');
  const box = page.getElementById('goal');
  const row = find('berth-planner');
  snapshot.cards = [card('crane-hours'), card('berth-planner', { word: 'working' })];
  snapshot.requests = [request()];
  page.window.scrollY = 300;
  await passed(2500);
  assert.equal(page.window.scrollY, 300);
  assert.equal(page.activeElement, box);
  assert.equal(page.getElementById('goal'), box);
  assert.equal(box.value, 'HAR-1 merged');
  assert.equal(find('berth-planner'), row);
  assert.match(seen(), /SettingsGPT, high/);
});

// --- a permission request ---

test('claim 12: a new request\'s buttons are off for half a second, and again when they move or the page comes back', async () => {
  const { app, snapshot, press, passed, isOff, turnTo, callsOf } = await openPage();
  app.tools.panel_answer_request = () => ({ said: 'ok' });
  snapshot.requests = [request()];
  await passed(2500);
  assert.equal(isOff('Allow once'), true);
  for (const label of ['Allow once', 'Deny']) await press(label);
  assert.equal(callsOf('panel_answer_request').length, 0);
  await passed(HALF - 1);
  assert.equal(isOff('Deny'), true);
  await passed(20);
  assert.deepEqual([isOff('Allow once'), isOff('Deny')], [false, false]);

  snapshot.requests = [request('rm -r build', { id: 'r0', name: 'fog-signal' }), request()];
  await passed(2000);
  await press('Deny'); // The first request's, which is new.
  assert.equal(callsOf('panel_answer_request').length, 0);
  snapshot.requests = [request()];
  await passed(2500 + HALF);
  assert.equal(isOff('Allow once'), false);
  await turnTo(true);
  await turnTo(false);
  assert.equal(isOff('Allow once'), true);
  await passed(HALF + 20);

  await press('Allow once', { detail: 2 });
  assert.equal(callsOf('panel_answer_request').length, 0, 'the second half of a double click allows nothing');
  snapshot.requests = [];
  await press('Allow once');
  assert.deepEqual(callsOf('panel_answer_request'), [{ tool: 'panel_answer_request', request: 'r1', decision: 'allow', key: KEY }]);
});

test('claim 12: buttons that moved since the last drawing take no press', async () => {
  const { page, root, press, passed, callsOf, app } = await openPage({ requests: [request()] });
  app.tools.panel_answer_request = () => ({ said: 'ok' });
  await passed(HALF + 20);
  page.body.insertBefore(page.createElement('p'), page.body.firstChild);
  await press('Allow once');
  assert.equal(callsOf('panel_answer_request').length, 0);
  await passed(HALF + 20);
  root.querySelector('footer').offsetHeight = 40;
  await press('Allow once');
  assert.equal(callsOf('panel_answer_request').length, 0, 'a lower foot may have uncovered them');
  await passed(HALF + 20);
  await press('Allow once');
  assert.equal(callsOf('panel_answer_request').length, 1);
});

test('claim 12: a long request is allowed only after this page drew all of it, whatever the service says of another', async () => {
  const whole = `${'x'.repeat(2500)}the end`;
  const { app, seen, press, passed, isOff, find } = await openPage({ requests: [request(whole, { detailLoaded: true })] });
  await passed(HALF + 20);
  assert.match(seen(), /The first 2,000 of 2,507 characters\./);
  assert.deepEqual([isOff('Allow once'), isOff('Deny')], [true, false]);
  app.tools.panel_request_detail = () => ({ request: 'r1', input: whole, fullLength: whole.length, isUntrusted: true });
  await press('Show all 2,507');
  assert.ok(seen().includes(whole));
  assert.equal(isOff('Allow once'), true, 'the buttons moved, so the half second begins again');
  await passed(HALF + 20);
  assert.equal(isOff('Allow once'), false);
  assert.equal(find('Show all 2,507'), undefined);
});

test('P7: a request whose end nobody has can only be denied', async () => {
  const { app, seen, press, passed, find } = await openPage({ requests: [request('x'.repeat(100_001))] });
  assert.equal(find('Allow once'), undefined);
  assert.equal(find('Show all 100,001'), undefined);
  assert.match(seen(), /You can only deny it\./);
  app.tools.panel_answer_request = () => ({ said: 'ok' });
  await passed(HALF + 20);
  await press('Deny');
  assert.equal(app.calls.findLast(({ tool }) => tool === 'panel_answer_request').decision, 'deny');

  const short = await openPage({ requests: [request('x'.repeat(3000))] });
  short.app.tools.panel_request_detail = () => ({ request: 'r1', input: 'x'.repeat(2999), fullLength: 3000, isUntrusted: true });
  await short.press('Show all 3,000');
  assert.equal(short.find('Allow once'), undefined);
});

test('claim 12: each hidden character is drawn, and plain text that looks the same is not', async () => {
  const input = 'a\u202Eb\u200Bc\u00A0d\u0007e\uD800f\u{E0041}g\rh\r\n\ti \\u{202E} \u2028\u3164\u2800';
  const { root, seen } = await openPage({ requests: [request(input, { title: 'Run\u202E it', kind: 'ex\u2066ec' })] });
  assert.deepEqual(root.querySelectorAll('.hidden-char').map(node => node.textContent), ['202E', '2066', '202E', '200B', 'A0', '7', 'D800', 'E0041', 'D', '2028', '3164', '2800'].map(code => `\\u{${code}}`));
  assert.match(seen(), /12 hidden characters, drawn in red where they stand\./);
  assert.doesNotMatch(seen(), /[\u202E\u2066\u200B\u2028]/);
  const cut = await openPage({ requests: [request(`${'x'.repeat(1999)}\u{1F600}${'x'.repeat(9)}`)] });
  assert.equal(cut.root.querySelectorAll('.hidden-char').length, 0, 'the service cut this pair in two');
});

// --- what the panel asks twice ---

/** Opens the row and presses its action there (Q1). */
const askOn = async ({ press }) => {
  await press('crane-hours');
  await press('Ask: crane-hours');
};

test('Q1: the action is the first button of the opened row, and a closed row has none', async () => {
  const { press, find, root } = await openPage({ cards: [ask('crane-hours')] });
  assert.equal(find('Ask: crane-hours'), undefined);
  await press('crane-hours');
  const [card] = root.querySelectorAll('.card');
  assert.deepEqual(card.querySelectorAll('button').map(({ textContent }) => textContent), ['crane-hours', 'Ask', 'Stop', 'Dismiss']);
});

test('claim 12: a quick action goes out on the second press, word for word', async () => {
  const { app, press, seen, passed } = await openPage({ cards: [ask('crane-hours')] });
  await askOn({ press });
  assert.deepEqual(app.messages, []);
  assert.match(seen(), /This goes to the lead as your words:What does crane-hours need from me\?/);
  await press('Send it', { detail: 2 });
  assert.deepEqual(app.messages, [], 'a double click does not send');
  app.holds.add('ui/message');
  await press('Send it');
  await press('Sending');
  assert.deepEqual(app.messages, ['What does crane-hours need from me?']);
  app.release();
  await settle();
  assert.match(seen(), /Sent to the lead\./);
  await passed(10_020);
  assert.doesNotMatch(seen(), /Sent to the lead\./);
});

test('claim 12: when the card changes, its question closes and nothing is sent', async () => {
  for (const cards of [[ask('crane-hours', 'q2')], [card('crane-hours')], []]) {
    const { app, snapshot, press, seen, passed, find } = await openPage({ cards: [ask('crane-hours')] });
    await askOn({ press });
    snapshot.cards = cards;
    await passed(2500);
    assert.equal(find('Send it'), undefined);
    assert.match(seen(), /The card changed, so nothing was sent\./);
    assert.deepEqual(app.messages, []);
  }
  const silent = await openPage({ cards: [ask('crane-hours')] });
  await askOn(silent);
  silent.app.tools.panel_snapshot = () => 'no';
  await silent.passed(5000);
  assert.ok(silent.isOff('Send it'), 'nobody knows whether it changed');
});

test('claim 12: where nothing can be sent, the line is there to copy and there is no Send it', async () => {
  const leads = [{ lead: LEAD, label: 'harbour (1f3c9a2b)', updatedAt: 0 }];
  for (const [changes, options] of [[{ fallbackMode: true, leads }, {}], [{}, { abilities: {} }]]) {
    const { app, press, seen, find } = await openPage({ cards: [ask('crane-hours')], ...changes }, options);
    await askOn({ press });
    assert.match(seen(), /The panel can't send from here\. Copy this into the lead's chat:What does crane-hours need from me\?/);
    assert.equal(find('Send it'), undefined);
    await press('Copy');
    assert.ok(find('Copied'));
    assert.deepEqual(app.messages, []);
  }
  const refused = await openPage({ cards: [ask('crane-hours')] });
  refused.app.takes = () => ({ isError: true });
  await askOn(refused);
  await refused.press('Send it');
  assert.match(refused.seen(), /The app did not take the message\./);
  assert.equal(refused.find('Send it'), undefined);

  const silent = await openPage({ cards: [ask('crane-hours')] });
  silent.app.holds.add('ui/message');
  await askOn(silent);
  await silent.press('Send it');
  await silent.passed(30_000);
  assert.match(silent.seen(), /The app did not answer\. Look in the lead's chat before you send this again\./);
});

test('C9: Stop asks in the row, and stops the member that it named', async () => {
  const { app, snapshot, press, seen, passed, find, callsOf } = await openPage({ cards: [card('berth-planner')] });
  app.tools.panel_stop_member = () => ({ said: 'ok' });
  await press('berth-planner');
  await press('Stop');
  assert.match(seen(), /Stop berth-planner\? It ends at once, even in the middle of a step\./);
  assert.equal(callsOf('panel_stop_member').length, 0);
  snapshot.cards = [card('berth-planner', { member: member('another') })];
  await passed(2500);
  assert.equal(find('Stop it'), undefined, 'the member it named is gone');
  await press('berth-planner');
  await press('Stop');
  await press('Stop it');
  assert.deepEqual(callsOf('panel_stop_member').map(call => call.member), [member('another').id]);
});

test('C9: one line stands where a card was, and goes after 10 seconds', async () => {
  const { app, snapshot, press, seen, passed } = await openPage({ cards: [ask('crane-hours'), card('tide-tables')] });
  app.tools.panel_stop_member = () => {
    snapshot.cards = [card('tide-tables')];
    return { said: 'ok' };
  };
  await askOn({ press });
  snapshot.cards = [card('crane-hours', { word: 'done', group: 'finished' }), card('tide-tables')];
  await passed(2500);
  snapshot.cards = [card('crane-hours'), card('tide-tables')];
  await passed(2500);
  await press('Stop');
  await press('Stop it');
  assert.equal(seen().match(/Stopped crane-hours\./g).length, 1);
  await passed(12_500);
  assert.doesNotMatch(seen(), /Stopped crane-hours\.|The card changed/);
});

// --- the level ---

const levels = (opened, level) => {
  opened.app.tools.panel_set_autonomy = given => {
    const previousLevel = opened.snapshot.autonomy.level;
    opened.snapshot.autonomy = { level: given.level, setAt: 1, ...(given.goal ? { goal: given.goal } : {}) };
    return { ...opened.snapshot.autonomy, previousLevel };
  };
  opened.snapshot.autonomy.level = level;
};
const isSet = (opened, level) => opened.find(`level-${level}`).getAttribute('aria-checked') === 'true';
const LINE = 'Autonomy level is now 1 (Manual). Call read_autonomy before continuing.';

test('claim 7: a lower level is told to the lead in one fixed line, and a higher one is not', async () => {
  const opened = await openPage();
  levels(opened, 2);
  await opened.press('level-3');
  assert.equal(opened.callsOf('panel_set_autonomy').length, 0, 'the goal comes first (A2)');
  await opened.type('goal', 'HAR-1 merged');
  await opened.press('Set Turbo');
  assert.equal(opened.callsOf('panel_set_autonomy')[0].goal, 'HAR-1 merged');
  assert.ok(isSet(opened, 3));
  assert.deepEqual(opened.app.messages, []);
  await opened.press('level-1');
  assert.ok(isSet(opened, 1));
  assert.deepEqual(opened.app.messages, [LINE]);
  assert.doesNotMatch(opened.seen(), /the lead was not told/);
});

test('claim 7: when the lead could not be told, a warning with the line stays until the owner told it', async () => {
  const leads = [{ lead: LEAD, label: 'harbour (1f3c9a2b)', updatedAt: 0 }];
  const ways = [[{}, {}, app => (app.takes = () => ({ isError: true }))], [{}, { abilities: {} }, () => {}], [{ fallbackMode: true, leads }, {}, () => {}], [{}, {}, app => app.holds.add('ui/message')]];
  for (const [changes, options, spoil] of ways) {
    const opened = await openPage(changes, options);
    levels(opened, 2);
    spoil(opened.app);
    await opened.press('level-1');
    await opened.passed(31_000);
    for (const tab of ['tab-decisions', 'tab-pulls', 'tab-sessions']) {
      await opened.press(tab);
      assert.match(opened.seen(), /The level is 1 Manual, but the lead was not told\. Send this in its chat:/);
      assert.ok(opened.seen().includes(LINE));
    }
    await opened.press('I told it');
    assert.doesNotMatch(opened.seen(), /the lead was not told/);
  }
});

test('claim 7: nothing is sent while another lead\'s first answer is under way, and the first lead\'s warning stays', async () => {
  const other = `77d0be41${LEAD.slice(8)}`;
  const leads = [LEAD, other].map(lead => ({ lead, label: lead, updatedAt: 0 }));
  const opened = await openPage({ fallbackMode: true, leads });
  const { app, root, press } = opened;
  levels(opened, 2);
  app.tools.panel_snapshot = ({ lead }) => ({ ...opened.snapshot, activeLead: lead ?? null });
  app.holds.add('panel_set_autonomy').add('panel_snapshot');
  await press('level-1');
  await press('Change');
  root.querySelectorAll('.pick')[1].onclick({ detail: 1 });
  await settle();
  app.held.shift()();
  await settle();
  assert.deepEqual(app.messages, []);
  app.holds.clear();
  app.release();
  await settle();
  assert.doesNotMatch(opened.seen(), /the lead was not told/, 'the other lead has no such warning');
  await press('Change');
  root.querySelectorAll('.pick')[0].onclick({ detail: 1 });
  await settle();
  assert.match(opened.seen(), /the lead was not told/);
});

test('claim 7: when no notice gets an answer, only a level that is back where it was needs no warning', async () => {
  for (const [from, presses, isWarned] of [[2, [1, 2], false], [3, [2, 1, 2], true]]) {
    const opened = await openPage();
    levels(opened, from);
    await opened.passed(2500);
    opened.app.holds.add('ui/message');
    for (const level of presses) await opened.press(`level-${level}`);
    await opened.passed(31_000);
    assert.equal(opened.seen().includes('the lead was not told'), isWarned, `from ${from}`);
  }
});

test('claim 7: the level shown is the service\'s, and a drop that it made without an answer is told too', async () => {
  const opened = await openPage();
  levels(opened, 2);
  opened.app.tools.panel_set_autonomy = () => 'the level could not be written';
  await opened.press('level-1');
  assert.ok(isSet(opened, 2));
  assert.match(opened.seen(), /Refused: the level could not be written\./);
  assert.deepEqual(opened.app.messages, []);
  opened.app.tools.panel_set_autonomy = () => {
    opened.snapshot.autonomy = { level: 1, setAt: 1 };
    return 'it could not be logged';
  };
  await opened.press('level-1');
  assert.deepEqual(opened.app.messages, [LINE]);
});

// --- whose panel it is, and when it ends ---

test('E1: a page that the service no longer knows says how to go on, and stops asking', async () => {
  const { app, seen, passed, asked } = await openPage({ cards: [card('tide-tables')] });
  app.tools.panel_snapshot = () => PANEL_REFUSALS.key;
  await passed(2500);
  assert.match(seen(), /^Close this panel and open it again.*Open Brigade again from the side pane's \+ menu, under Plugins\..*Without one, the level and the sessions are as they were/);
  const before = asked();
  await passed(60_000);
  assert.equal(asked(), before);
});

test('L1 to L5: without a conversation the owner picks a lead by its whole short id, and one that leaves brings the picker back', async () => {
  const other = `77d0be41${LEAD.slice(8)}`;
  const leads = [{ lead: LEAD, label: 'harbour (1f3c9a2b)', updatedAt: 0 }, { lead: other, label: `${'long '.repeat(40)}(77d0be41)`, updatedAt: 0 }];
  const { app, snapshot, root, seen, press, type, passed } = await openPage();
  app.tools.panel_snapshot = ({ lead }) => {
    if (lead === undefined) return { ...snapshot, fallbackMode: true, leads, activeLead: null, pullRequests: null, decisions: null, autonomy: null };
    return leads.some(one => one.lead === lead) ? { ...snapshot, fallbackMode: true, leads, activeLead: lead } : PANEL_REFUSALS.lead;
  };
  await passed(2500);
  assert.match(seen(), /^Which lead\?/);
  assert.deepEqual(root.querySelectorAll('.id').map(node => node.textContent), ['1f3c9a2b', '77d0be41']);
  const pick = root.querySelectorAll('.pick')[1];
  pick.onclick({ detail: 1 });
  await settle();
  assert.match(seen(), /77d0be41Change/);
  await press('level-3');
  await type('goal', 'for the second lead');
  leads.pop();
  await passed(2500);
  assert.match(seen(), /^Which lead\?/, 'also with one lead left');
  root.querySelectorAll('.pick')[0].onclick({ detail: 1 });
  await settle();
  assert.match(seen(), /harbour1f3c9a2bChange/);
  assert.doesNotMatch(seen(), /Goal for Turbo/, 'nothing typed for one lead is there for another');
  assert.ok(app.calls.at(-1).lead === LEAD);
});

test('C5: a card shows what its member does, and a failed one is never folded away', async () => {
  const cards = [
    card('a', { word: 'working', member: member('a', { state: 'failed', isLive: false }) }), card('b', { word: 'idle', member: member('b', { state: 'stopped', isLive: false }) }),
    card('c', { word: 'done', group: 'finished', member: member('c', { state: 'failed' }) }), card('d', { settings: undefined, word: 'stopped', group: 'finished', member: member('d', { state: 'failed', isLive: false }) }),
  ];
  cards.push(card('e', { member: member('e', { leadGone: true }) }));
  const { seen, find } = await openPage({ cards });
  assert.match(seen(), /Working3/);
  assert.match(seen(), /e does its workidlelost its lead/);
  assert.match(seen(), /Done and stopped2/);
  assert.deepEqual(['a', 'b', 'c', 'd'].map(title => find(title) !== undefined), [true, false, false, true]);
});

const graph = (more = {}) => ({ used: 284000, full: 400000, warmUntil: Date.parse('2026-12-03T15:01:30Z'), burn: [...Array(28).fill(0), 330000, 330000], ...more });

test('C13 to C16: a closed card says when a context is nearly full, the cache of an idle session and the burn of a live one', async () => {
  const gone = { member: member('gone', { state: 'failed', isLive: false }) };
  const { seen, root, press } = await openPage({ cards: [
    card('busy', { word: 'working', member: member('busy', { state: 'working' }), graph: graph() }), card('rests', { graph: graph({ burn: Array(30).fill(0), used: 359000 }) }),
    card('cold', { graph: graph({ warmUntil: 1, used: 361000 }) }), card('uncached', { graph: graph({ warmUntil: undefined, burn: [...Array(29).fill(0), 165000] }) }), card('other'), card('gone', { ...gone, graph: graph() }),
  ] });
  assert.equal(root.querySelectorAll('.dial').length, 5);
  assert.equal(root.querySelectorAll('.of-codex').length, 8, 'in the colour of the session\'s own app');
  assert.match(seen(), /busy does its workworkingCodex22k\/min/);
  assert.match(seen(), /rests does its workidleCodex90% fullwarm for 42m/);
  assert.match(seen(), /cold does its workidleCodex90% fullcold22k\/min/);
  assert.match(seen(), /uncached does its workidleCodex5\.5k\/min/);
  assert.match(seen(), /gone does its workfailedCodex(?!\d)/);
  assert.equal(root.querySelectorAll('.arc').filter(arc => arc.is('.low')).length, 2);
  assert.deepEqual(root.querySelectorAll('.arc').slice(0, 2).map(arc => arc.getAttribute('stroke-dasharray')), ['71 200', '90 200']);
  assert.deepEqual(root.querySelectorAll('.warm').map(disc => disc.getAttribute('stroke-dasharray')), ['100 200', '70 200', '0 200', '70 200'], 'a disc for each session with a cache');
  assert.deepEqual(root.querySelectorAll('.burnt').map(bar => bar.getAttribute('height')), ['14', '14', '14', '14', '7'], 'one scale for all sessions');
  await press('rests');
  assert.match(seen(), /Context359k of 400k90%Cachea reply now is cheap42m leftBurna minute, over 30 minutes0/);
  await press('cold');
  assert.match(seen(), /Cachethe next reply reads it all againcold/);
  await press('busy');
  assert.match(seen(), /Context284k of 400k71%Cacherenewed at each stepwarmBurna minute, over 30 minutes22k/);
});

test('C7 and G2: a pull request says its state in its icon and in its name', async () => {
  const row = (number, state) => ({ number, state, title: `Pull ${number}`, cardTitle: `s${number}`, repo: 'acme/harbour', url: `https://github.com/acme/harbour/pull/${number}` });
  const states = ['open', 'draft', 'merged', 'closed'];
  const { root, press } = await openPage({ cards: states.map((_, index) => card(`s${index + 1}`, { pr: index + 1 })), pullRequests: Object.fromEntries(states.map((state, index) => [state, [row(index + 1, state)]])) });
  const names = look => root.querySelectorAll(look).map(({ textContent }) => textContent);
  assert.deepEqual(names('.pull'), states.map((state, index) => `${state} pull request #${index + 1}`));
  for (const state of states) assert.equal(root.querySelectorAll(`.pr-${state}`).length, 1, state);
  await press('tab-pulls');
  for (const state of ['open', 'draft']) assert.equal(root.querySelectorAll(`.pr-${state}`).length, 1, state);
});

const HOUR = 3_600_000;
const plan = (more = {}) => {
  const now = Date.parse('2026-12-03T14:20:00Z');
  return { harness: 'claude', name: 'Claude', isOpen: false, readAt: now, hours: { percent: 18, resetsAt: now + 3.75 * HOUR }, week: { percent: 32.4, resetsAt: now + 100 * HOUR }, ...more };
};

test('U1 to U6: the plan usage shows the fuller limit, opens on a press with both and their pace, and is not there without figures', async () => {
  // A lead was picked, and the choice is still of no lead.
  const leads = [LEAD, `77d0be41${LEAD.slice(8)}`].map(lead => ({ lead, label: lead, updatedAt: 0 }));
  const { snapshot, seen, root, page, press, passed, app, callsOf } = await openPage({ usage: [plan()], fallbackMode: true, leads });
  app.tools.panel_snapshot = ({ lead }) => ({ ...snapshot, activeLead: lead ?? null });
  await press('Change');
  root.querySelectorAll('.pick')[0].onclick({ detail: 1 });
  await settle();
  assert.match(seen(), /Claudeweek 32%/);
  assert.doesNotMatch(seen(), /resets in/);
  assert.equal(root.querySelectorAll('.mark').length, 0);
  const amber = () => root.querySelector('.usage').querySelectorAll('.warn, .low').map(node => node.getAttribute('class'));
  app.tools.panel_open_plan = ({ isOpen }) => ({ isOpen: (snapshot.usage[0].isOpen = isOpen) });
  await press('Claudeweek 32%');
  assert.deepEqual(callsOf('panel_open_plan'), [{ tool: 'panel_open_plan', harness: 'claude', isOpen: true, key: KEY }]);
  assert.match(seen(), /ClaudeWeek32%resets in 4d5 hours18%resets in 3h/);
  assert.deepEqual(amber(), []);
  assert.equal(root.querySelector('.plan').getAttribute('aria-expanded'), 'true');
  assert.ok(page.getElementById(root.querySelector('.plan').getAttribute('aria-controls')));
  // How far round each mark stands, clockwise from the top: 68 of the week's 168 hours, and a quarter of the 5.
  const turned = root.querySelectorAll('.mark').map(mark => {
    const [x, y] = /L(\S+) (\S+)$/.exec(mark.getAttribute('d')).slice(1).map(Number);
    return (Math.atan2(x - 18, 18 - y) / (2 * Math.PI) + 1) % 1;
  });
  assert.deepEqual(turned.map(part => part.toFixed(3)), [(68 / 168).toFixed(3), '0.250']);
  await press('Claudeweek 32%');
  assert.equal(callsOf('panel_open_plan').at(-1).isOpen, false);
  assert.doesNotMatch(seen(), /resets in/);
  await press('Claudeweek 32%');
  root.querySelector('.plan-open').onclick({ detail: 1 });
  await settle();
  assert.doesNotMatch(seen(), /resets in/, 'a press on the opened part closes it too');
  snapshot.usage = [plan({ isOpen: true, readAt: Date.parse('2026-12-03T11:20:00Z'), hours: { percent: 89.6, resetsAt: Date.parse('2026-12-03T14:20:40Z') } })];
  await passed(2500);
  assert.match(seen(), /Clauderead 3h agoWeek32%resets in 4d5 hours90%resets in 1mClaude5h 90%/);
  assert.deepEqual(amber(), ['arc low', 'limit small warn', 'arc low', 'icon warn', 'plan-says small warn']);
  app.holds.add('panel_open_plan');
  await press('Claude5h 90%');
  const last = snapshot.usage;
  snapshot.usage = [];
  await passed(2500);
  assert.equal(root.querySelector('.usage'), null);
  app.tools.panel_open_plan = () => ({ isOpen: false });
  app.release();
  await settle();
  snapshot.usage = last;
  await passed(2500);
  assert.equal(root.querySelector('.plan').getAttribute('aria-disabled'), null, 'a plan that went away during a press can be pressed when it is back');
});

test('X4: requests that come together are all spoken, and so is what a search found', async () => {
  const { page, snapshot, passed, press, type } = await openPage();
  const spoken = () => page.getElementById('live').textContent;
  snapshot.requests = [request(), request('npm run b', { id: 'r2', name: 'crane-hours' })];
  await passed(2600);
  assert.equal(spoken(), 'tide-tables asks for permission, crane-hours asks for permission');
  snapshot.decisions.counts.history = 2;
  await passed(2500);
  await press('tab-decisions');
  await type('search', 'fee');
  await passed(400);
  assert.equal(spoken(), '2 decisions found.');
  snapshot.decisions.counts.history = 0;
  await type('search', 'feet');
  await passed(400);
  assert.equal(spoken(), 'Nothing matches.');
});

test('D7: Read, next marks a question with its answer once, and is off until the next one is drawn', async () => {
  const entry = { key: 'k1', id: '11', at: 1, level: 2, levelName: 'Auto', source: 'lead', waiting: true, work: 'HAR-33', question: 'Who sees the weeks?', options: ['Only theirs', 'All'], pick: '', why: '', undo: '', revisit: '', answers: '' };
  const answer = { ...entry, key: 'k2', id: '12', source: 'relayed', waiting: false, pick: 'Only theirs', why: 'Hours are personal.', answers: '11' };
  const opened = await openPage();
  const { app, snapshot, press, seen, passed, callsOf, isOff } = opened;
  Object.assign(snapshot.decisions, { toReview: { entry, answer, place: 1 }, counts: { toReview: 2, toReviewInAll: 2, history: 3 }, markAllCount: 3 });
  await passed(2500);
  await press('tab-decisions');
  assert.match(seen(), /1 of 2Your answer, as the lead relayed it.*Only theirs \(your answer\).*Decision 11, answered by decision 12/);
  app.tools.panel_mark_decision = () => ({});
  app.holds.add('panel_snapshot');
  await press('Read, next');
  assert.equal(opened.find('Marking').getAttribute('aria-disabled'), 'true');
  await press('Marking');
  assert.deepEqual(callsOf('panel_mark_decision'), [{ tool: 'panel_mark_decision', action: 'read', ids: ['k1', 'k2'], key: KEY }]);
  snapshot.decisions.toReview = { entry: { ...entry, key: 'k3', question: 'The next one?' }, place: 1 };
  app.release();
  await settle();
  assert.match(seen(), /The next one\?/);
  assert.equal(isOff('Read, next'), false);
  for (const label of ['Read, next', 'Flag']) await press(label, { detail: 2 });
  assert.equal(callsOf('panel_mark_decision').length, 1, 'the second click of a double click lands on the next one');
});

// --- in Codex (docs/spec/0022-brigade-panel-codex.md, S5 to S7; the claim numbers are that spec's S12) ---

const DOCKED = { host: 'codex', context: { displayMode: 'fullscreen' } };
const LOGGED = { key: 'k1', id: '1', at: 1, level: 1, levelName: 'Manual', source: 'lead', waiting: false, work: 'HAR-33', question: 'Which tide table?', options: ['a', 'b'], pick: 'a', why: 'It is.', undo: '', revisit: '', answers: '' };
/** A snapshot with something for each act of the panel. */
const full = acts => ({
  acts,
  cards: [ask('tide-tables'), card('berth-planner', { member: member('berth-planner', { leadGone: true }) })],
  todos: [{ id: 't1', text: 'Merge it', isDone: false }], requests: [request('x'.repeat(2500))], usage: [plan()],
  mic: { stamp: 1, word: 'hearing', digits: '0'.repeat(24), voice: 'on' },
  decisions: { toReview: { entry: LOGGED, place: 1 }, flagged: [LOGGED], history: [LOGGED], hasMoreHistory: false, counts: { toReview: 1, toReviewInAll: 1, history: 1 }, markAllDigest: 'd1', markAllCount: 1 },
  autonomy: { level: 2, setAt: 0, goal: 'HAR-33 in acme/harbour' },
});
/** Every control of a full panel that can be pressed, with all of its rows open. One that is off stands there with a star. */
async function controls(opened) {
  const { press, passed, root, find } = opened;
  await passed(HALF);
  const names = () => root.querySelectorAll('button, input, textarea').filter(node => !node.closest('[hidden]')).map(node => `${node.getAttribute('aria-label') ?? node.textContent}${node.getAttribute('aria-disabled') === 'true' ? '*' : ''}`);
  for (const title of ['tide-tables', 'berth-planner']) await press(title);
  const all = names();
  await press('tab-decisions');
  const flagged = root.querySelectorAll('button').find(node => node.textContent === 'Flagged to revisit1');
  flagged.onclick({ detail: 1 });
  await settle();
  await press('flagged-k1');
  all.push(...names());
  assert.ok(find('tab-pulls'));
  return [...new Set(all)];
}
const VIEWING = [
  'Sessions2', 'Decisions1', 'Pull requests', 'tide-tables', 'berth-planner', 'Dismiss', 'Show all 2,500', 'Claudeweek 32%', 'Search decisions', 'Skip',
  'Flagged to revisit1', 'History1', 'a (unread)',
];

test('claims 16 and 17: while the acts do not pass, a notice says why, and only Stop, Deny and a lower level work', async () => {
  const says = {
    unproven: 'The buttons work once the lead has used Brigade in this chat.',
    changed: 'Codex has changed how it marks calls, so the buttons are off and the level is 1. Update grimoire. Until then, tell the lead in the chat.',
  };
  for (const [acts, words] of Object.entries(says)) {
    const opened = await openPage(full(acts), DOCKED);
    assert.deepEqual(opened.root.querySelectorAll('.notice').map(node => node.textContent), [words]);
    const all = await controls(opened);
    const works = ['Ask: tide-tables', 'Stop', 'Deny', '1 Manual'];
    assert.deepEqual(all.filter(name => !name.endsWith('*') && !VIEWING.includes(name)).sort(), works.sort(), acts);
    const off = ['Allow once*', 'Done: Merge it*', 'Take over*', 'Mute mic*', 'Mute voice*', '2 Auto*', '3 Turbo*', 'Mark all as read*', 'Read, next*', 'Flag*', 'Unflag*'];
    assert.deepEqual(all.filter(name => name.endsWith('*')).sort(), off.sort(), acts);
    await opened.press('2 Auto');
    await opened.press('tab-sessions');
    await opened.press('Done: Merge it');
    await opened.press('Claudeweek 32%');
    assert.match(opened.seen(), /resets in 4d/, 'a plan opens in this page alone');
    assert.deepEqual([...new Set(opened.app.calls.map(({ tool }) => tool))], ['panel_snapshot'], 'what is off does nothing');

    const answer = { said: 'Done.', level: 1, previousLevel: 2, setAt: 1, request: 'r1', input: 'x'.repeat(2500), fullLength: 2500 };
    const ACTS = ['panel_request_detail', 'panel_answer_request', 'panel_set_autonomy', 'panel_stop_member'];
    for (const tool of ACTS) opened.app.tools[tool] = () => answer;
    for (const label of ['Show all 2,500', 'Deny', '1 Manual', 'Stop', 'Stop it']) {
      await opened.press(label);
      await opened.passed(HALF);
    }
    assert.deepEqual(opened.app.calls.map(({ tool }) => tool).filter(tool => tool !== 'panel_snapshot'), ACTS);
  }
  const opened = await openPage(full('on'), DOCKED);
  assert.equal(opened.root.querySelectorAll('.notice').length, 0);
  opened.snapshot.acts = 'changed';
  await opened.passed(2500);
  assert.equal(opened.page.getElementById('live').textContent, says.changed);
});

test('S6.4: when the service refuses the page\'s own calls as of an unknown form, the page drops its data and says what happened', async () => {
  const says = 'Codex has changed how it marks calls, so the buttons are off and the level is 1. Update grimoire. Until then, tell the lead in the chat.';
  const opened = await openPage(full('on'), DOCKED);
  const { panel_snapshot: snapshot } = opened.app.tools;
  await opened.press('tide-tables');
  await opened.press('Stop');
  opened.app.tools.panel_snapshot = () => REFUSALS.codexForm;
  await opened.passed(600);
  assert.equal(opened.seen(), says);
  assert.equal(opened.page.getElementById('live').textContent, says);
  // It keeps asking, so what still works comes back when its calls have their form again.
  opened.app.tools.panel_snapshot = snapshot;
  opened.snapshot.acts = 'changed';
  await opened.passed(2500);
  assert.equal(opened.isOff('Allow once'), true);
  assert.equal(opened.find('Stop it'), undefined, 'what was open is gone too');
});

test('A8: a level that a change in Codex put back is not said to come from a restart', async () => {
  const reset = { autonomy: { level: 1, setAt: 0 }, decisions: { ...full('on').decisions, history: [{ ...LOGGED, source: 'pane' }] } };
  assert.match((await openPage({ ...reset, acts: 'on' }, DOCKED)).seen(), /Set back to Manual when the app or the service restarted/);
  assert.doesNotMatch((await openPage({ ...reset, acts: 'changed' }, DOCKED)).seen(), /restarted/);
});

test('claim 16: in Codex each quick action and a lowered level show their line to copy, whatever the app says it can do, and the page tells the chat nothing', async () => {
  const LINES = { Ask: 'What does tide-tables need from me?', Merge: 'Merge PR 7.', 'Clean up': 'Clean up tide-tables.' };
  for (const [label, line] of Object.entries(LINES)) {
    const { press, seen, find, app } = await openPage({ ...full('on'), cards: [card('tide-tables', { quickAction: { action: label, label, line, quickDigest: 'q1' } })] }, DOCKED);
    await press('tide-tables');
    await press(`${label}: tide-tables`);
    assert.ok(seen().includes(`The panel can't send from here. Copy this into the lead's chat:${line}`), seen());
    assert.equal(find('Send it'), undefined);
    await press('Copy');
    assert.ok(find('Copied'));
    assert.deepEqual(app.messages, []);
  }
  const opened = await openPage(full('on'), DOCKED);
  opened.app.tools.panel_set_autonomy = ({ level }) => ({ level: (opened.snapshot.autonomy.level = level), previousLevel: 2, setAt: 0 });
  await opened.press('1 Manual');
  assert.match(opened.seen(), /the lead was not told\. Send this in its chat:Autonomy level is now 1 \(Manual\)\./);
  assert.deepEqual(opened.app.messages, []);
});

test('claim 14: in the chat the page asks once, for the counts alone, and has no button', async () => {
  const opened = await openPage(full('on'), { host: 'codex', context: { displayMode: 'inline' } });
  const { app, seen, root, passed, callsOf, turnTo } = opened;
  assert.equal(seen(), '2 live members1 waiting requestPress Expand to open Brigade beside this chat.');
  assert.equal(root.querySelectorAll('button, a, input, textarea').length, 0);
  await passed(60_000);
  await turnTo(true);
  await turnTo(false);
  assert.deepEqual(callsOf('panel_snapshot'), [{ tool: 'panel_snapshot', countsOnly: true, key: KEY }]);
  assert.deepEqual(app.told, ['ui/notifications/initialized']);
});

test('claim 14: docked, the page asks for everything and polls, and back in the chat it drops it all and stops', async () => {
  const opened = await openPage(full('on'), { host: 'codex', context: { displayMode: 'inline' } });
  const { app, page, seen, passed, callsOf, asked, type, press, snapshot } = opened;
  const turn = async displayMode => {
    app.say('ui/notifications/host-context-changed', { displayMode });
    await settle();
  };
  const whole = () => callsOf('panel_snapshot').filter(call => !call.countsOnly).length;
  await turn('fullscreen');
  assert.equal(whole(), 1);
  assert.match(seen(), /tide-tables asks for permission/);
  await passed(1000);
  assert.equal(whole(), 3, 'it polls');

  // Something was spoken, and a question and a search are under way when it goes back.
  snapshot.requests.push(request('npm test', { id: 'r2', name: 'berth-planner' }));
  await passed(600);
  assert.match(page.getElementById('live').textContent, /berth-planner asks for permission/);
  await press('tab-decisions');
  await type('search', 'tide');
  app.holds.add('panel_snapshot');
  await passed(500);
  app.holds.clear();
  const before = asked();
  await turn('inline');
  app.release();
  await settle();
  await passed(60_000);
  assert.equal(seen(), '2 live members1 waiting requestPress Expand to open Brigade beside this chat.');
  assert.equal(page.getElementById('live').textContent, '');
  assert.deepEqual(callsOf('panel_snapshot').slice(before), [{ tool: 'panel_snapshot', countsOnly: true, key: KEY }]);
  // A change of something else is no change of where it stands.
  app.say('ui/notifications/host-context-changed', { theme: 'dark' });
  await settle();
  assert.equal(asked(), before + 1);

  // The old poll is no reason to wait with the new one.
  app.holds.add('panel_snapshot');
  await turn('fullscreen');
  await turn('inline');
  await turn('fullscreen');
  assert.equal(seen(), '', 'nothing of before is drawn while it waits');
  app.release();
  await settle();
  assert.match(seen(), /Waiting on you/);
  assert.equal(page.getElementById('search'), null, 'and it starts on Sessions');
});

test('claim 14: what was asked for and not sent yet goes when the page moves, so nothing but the counts is asked from the chat', async () => {
  const { app } = await openPage(full('on'), { host: 'codex', context: { displayMode: 'inline' }, isSilent: true });
  for (const displayMode of ['fullscreen', 'inline', 'fullscreen', 'inline', 'fullscreen', 'inline']) {
    app.say('ui/notifications/host-context-changed', { displayMode });
    await settle();
  }
  assert.equal(app.calls.length, 4, 'the rest waits for one of these to be answered');
  app.release();
  await settle();
  assert.deepEqual(app.calls.slice(4).map(({ countsOnly }) => countsOnly), [true]);
});

test('claim 14: the page says that it is there though the service never answers, and draws the small form without the counts', async () => {
  const opened = await openPage({}, { host: 'codex', isSilent: true });
  assert.deepEqual(opened.app.told, ['ui/notifications/initialized']);
  assert.equal(opened.seen(), 'Press Expand to open Brigade beside this chat.');
});

test('E1: in Codex a page that has ended says how to open it again there', async () => {
  const opened = await openPage({}, DOCKED);
  opened.app.tools.panel_snapshot = () => PANEL_REFUSALS.key;
  await opened.passed(2500);
  assert.match(opened.seen(), /^Close this panel and open it again.*Open Brigade again from the app's own list/);
  assert.doesNotMatch(opened.seen(), /side pane/);
});

test('E3: when the first question is refused, the page says why', async () => {
  const again = await openPage({}, { ...DOCKED, tools: { panel_snapshot: () => REFUSALS.codexMember } });
  await again.passed(2500);
  assert.equal(again.seen(), `Refused: ${REFUSALS.codexMember}.`);
});

test('claim 15: only bridge.js names an app around the page or a method of its protocol', () => {
  const read = name => readFileSync(new URL(`../brigade/panel/${name}`, import.meta.url), 'utf8');
  const NAMED = /antigravity|codex|chatgpt|openai|postMessage|\bui\/|tools\/call|notifications\/|displayMode|fullscreen/i;
  // A session's own app has a colour, wherever the panel stands.
  const ofSessions = { 'panel.js': /^ {2}const APPS = .*$/m, 'panel.css': /^ {2}--claude: .*$|^\.of-claude .*$/gm };
  for (const [name, line] of Object.entries(ofSessions)) {
    const text = read(name);
    assert.match(text, line);
    assert.doesNotMatch(text.replace(line, ''), NAMED, name);
  }
  assert.match(read('bridge.js'), NAMED);
});

// --- the page for a browser (spec 0021, S4) ---

const OTHER = `77d0be41${LEAD.slice(8)}`;
const LIVE = [
  { lead: LEAD, label: 'harbour (1f3c9a2b)', updatedAt: Date.parse('2026-12-03T14:00:00Z'), harness: 'Antigravity' },
  { lead: OTHER, label: '77d0be41', updatedAt: 0, harness: 'Codex' },
];
const ENDED = /^This page has ended\.To go on, open the panel again from your lead\.$/;

/** The page for a browser on its first lead. `answers` may answer a request in the server's place. */
async function openInBrowser(changes = {}, answers = () => undefined, options = {}) {
  const opened = await openPage({ fallbackMode: true, leads: LIVE, ...changes }, { answers, ...options });
  const { app, snapshot } = opened;
  app.tools.panel_snapshot = ({ lead }) => {
    if (lead === undefined) return { ...snapshot, activeLead: null, pullRequests: null, decisions: null, autonomy: null };
    return snapshot.leads.some(one => one.lead === lead) ? { ...snapshot, activeLead: lead } : PANEL_REFUSALS.lead;
  };
  return opened;
}

test('Open in browser: the app\'s page has the button where the service can open one, and says what came of it', async () => {
  for (const changes of [{}, { fallbackMode: true, leads: LIVE }]) assert.equal((await openPage(changes)).find('Open in browser'), undefined);
  const { app, press, seen, callsOf } = await openPage({ canOpenBrowser: true });
  app.tools.panel_open_browser = () => ({ isOpen: true, said: WEB_SAYS.opened });
  await press('Open in browser');
  assert.deepEqual(callsOf('panel_open_browser'), [{ tool: 'panel_open_browser', key: KEY }]);
  assert.ok(seen().includes(WEB_SAYS.opened));
  app.tools.panel_open_browser = () => ({ isOpen: false, said: WEB_SAYS.failed });
  await press('Open in browser');
  assert.ok(seen().includes(WEB_SAYS.failed));
});

test('S4.1 and S4.2: in a browser the page signs in, starts on the lead that asked, and lists the leads with their apps', async () => {
  const { app, root, seen, press } = await openInBrowser();
  assert.deepEqual(app.posts.slice(0, 2).map(({ path, token, body }) => [path, token, body.code ?? body.inputs.lead]), [['/sign-in', undefined, 'the-code'], ['/call', 'Bearer the-token', LEAD]]);
  assert.match(seen(), /^harbourAntigravity1f3c9a2bChangeSign out/);
  await press('Change');
  assert.match(seen(), /^Which lead\?These are open now/);
  assert.deepEqual(root.querySelectorAll('.pick').map(node => node.textContent), ['harbourAntigravity1f3c9a2b20m', 'No nameCodex77d0be41']);
  root.querySelectorAll('.pick')[1].onclick({ detail: 1 });
  await settle();
  assert.equal(app.calls.at(-1).lead, OTHER);
});

test('S4.2: a lead that has gone brings the list back, also when it is the one that asked', async () => {
  const opened = await openInBrowser();
  opened.snapshot.leads = [LIVE[1]];
  await opened.passed(2500);
  assert.match(opened.seen(), /^Which lead\?/);
  opened.snapshot.leads = [];
  await opened.passed(2500);
  assert.match(opened.seen(), /^No lead is open/);
});

test('claim 9: in a browser the higher levels are off, and a lower one shows the line for the lead', async () => {
  const opened = await openInBrowser({ autonomy: { level: 2, setAt: 0, goal: 'HAR-1 merged' } });
  levels(opened, 2);
  assert.deepEqual([1, 2, 3].map(level => opened.isOff(`level-${level}`)), [false, false, true]);
  assert.match(opened.seen(), /To raise it, use the Brigade panel in the Antigravity app\./);
  for (const level of [2, 3]) await opened.press(`level-${level}`);
  assert.deepEqual(opened.callsOf('panel_set_autonomy'), []);
  assert.equal(opened.find('goal'), undefined);
  await opened.press('level-1');
  assert.deepEqual(opened.callsOf('panel_set_autonomy'), [{ tool: 'panel_set_autonomy', level: 1, lead: LEAD }]);
  assert.match(opened.seen(), /the lead was not told\. Send this in its chat:Autonomy level is now 1/);

  const codex = await openInBrowser({ leads: [{ ...LIVE[0], harness: 'Codex' }], autonomy: { level: 1, setAt: 0 } });
  assert.match(codex.seen(), /To raise it, use the Brigade panel in the Codex app\./);

  const turbo = await openInBrowser({ autonomy: { level: 3, setAt: 0, goal: 'HAR-1 merged' } });
  assert.match(turbo.seen(), /Goal: HAR-1 merged/);
  assert.equal(turbo.find('Change goal'), undefined);
  assert.doesNotMatch(turbo.seen(), /To raise it/);
});

test('S4.1: in a browser a link is the page\'s own, only to the two places, and tells them nothing of the page', async () => {
  const pull = (number, url) => ({ number, state: 'open', title: `PR ${number}`, cardTitle: 'x', url });
  const urls = ['https://github.com/acme/harbour/pull/1', 'https://linear.app/acme/issue/HAR-1', 'https://github.com.evil.example/1', 'javascript:alert(1)'];
  const { root, press } = await openInBrowser({ pullRequests: { open: urls.map((url, index) => pull(String(index + 1), url)), draft: [], merged: [], closed: [] } });
  await press('tab-pulls');
  assert.deepEqual(root.querySelectorAll('a').map(node => ['href', 'target', 'rel'].map(name => node.getAttribute(name))), urls.slice(0, 2).map(url => [url, '_blank', 'noopener noreferrer']));
});

test('S4.3: in a browser the page itself remembers which plan is open', async () => {
  const { seen, press, passed, callsOf } = await openInBrowser({ usage: [plan()] });
  await press('Claudeweek 32%');
  await passed(2500);
  assert.match(seen(), /resets in/);
  assert.deepEqual(callsOf('panel_open_plan'), []);
});

test('S4.1: the page ends after two failed connections in a row or one 401, and then never asks again', async () => {
  const cut = () => { throw new TypeError('Failed to fetch'); };
  const ways = [
    { name: 'a 401', polls: [() => ({ status: 401, body: 'ended' })], ends: true },
    { name: 'two cuts', polls: [cut, cut], ends: true },
    { name: 'a cut between answers', polls: [cut, () => undefined, cut, () => undefined], ends: false },
    { name: 'two that took too long', polls: [1, 2].map(() => () => { throw new DOMException('', 'TimeoutError'); }), ends: false },
  ];
  for (const { name, polls, ends } of ways) {
    let next;
    const { app, seen, passed } = await openInBrowser({}, path => (path === '/call' ? next?.() : undefined));
    for (next of polls) await passed(2500);
    next = undefined;
    const sent = app.posts.length;
    await passed(60_000);
    assert.equal(ENDED.test(seen()), ends, `${name}: ${seen()}`);
    assert.equal(app.posts.length === sent, ends, name);
  }
});

test('S3.2: a link that does not sign in says why, and sends nothing more', async () => {
  const USED = /^This link was used already\.If you did not just use it yourself, open the panel again from your lead: that ends the other page\.$/;
  const refuse = word => () => ({ status: 401, body: word });
  for (const [answers, hash, says, sent] of [[refuse('used'), '#c', USED, 1], [refuse('ended'), '#c', ENDED, 1], [() => undefined, '', ENDED, 0]]) {
    const { app, seen, passed } = await openInBrowser({}, answers, { hash });
    await passed(10_000);
    assert.match(seen(), says);
    assert.equal(app.posts.length, sent);
  }
});

test('S3.2: Sign out and leaving the page sign it out, with a request that outlives it', async () => {
  for (const go of [({ press }) => press('Sign out'), ({ leave }) => leave()]) {
    const opened = await openInBrowser();
    await go(opened);
    assert.deepEqual(opened.app.posts.at(-1), { path: '/sign-out', token: 'Bearer the-token', body: {}, keepalive: true });
    const sent = opened.app.posts.length;
    await opened.passed(10_000);
    assert.match(opened.seen(), ENDED);
    assert.equal(opened.app.posts.length, sent);
  }
});

// --- the page's policy, in a real browser ---

const CHROMES = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'];
const chrome = CHROMES.find(path => path && existsSync(path));

test('claim 12: in Chrome the page makes no markup from a string and runs no other script, and without its policy both work', { skip: chrome === undefined && !process.env.GITHUB_ACTIONS && 'no Chrome here' }, t => {
  assert.ok(chrome, 'the runner has a Chrome');
  const folder = mkdtempSync(join(tmpdir(), 'brigade-panel-'));
  t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  // The added line runs inside the page's own script, where the policy lets it run, and tries to leave it.
  const attack = `
    const tell = (name, value) => document.body.setAttribute('data-' + name, value);
    try { document.createElement('p').innerHTML = '<img src=x>'; tell('markup', 'made'); } catch (problem) { tell('markup', problem.name); }
    try { const other = document.createElement('script'); other.append("document.body.setAttribute('data-other', 'ran')"); document.body.append(other); } catch {}
  `;
  const page = assemblePage(undefined, script + attack);
  const run = html => {
    const file = join(folder, 'page.html');
    writeFileSync(file, html);
    const { stdout } = spawnSync(chrome, ['--headless=new', '--disable-gpu', '--no-sandbox', `--user-data-dir=${join(folder, 'profile')}`, '--dump-dom', pathToFileURL(file).href], { encoding: 'utf8', timeout: 60_000 });
    const [body] = /<body[^>]*>/.exec(stdout) ?? [stdout];
    return [/data-markup="(\w+)"/.exec(body)?.[1], /data-other="(\w+)"/.exec(body)?.[1]];
  };
  assert.deepEqual(run(page), ['TypeError', undefined]);
  assert.deepEqual(run(page.replace(/<meta http-equiv[^>]*>/, '')), ['made', 'ran'], 'the control: the policy is what stops them');
});
