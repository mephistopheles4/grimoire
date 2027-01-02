// What the tests of the plugin's pages put in place of a browser and an app: a document with only
// what the pages use, an app that answers when a test says so, and a clock that a test moves.

import assert from 'node:assert/strict';
import { createContext, runInContext } from 'node:vm';

class Style extends Map<string, unknown> {
  setProperty(name: string, value: unknown) { this.set(name, value); }
  getPropertyValue(name: string) { return this.get(name) ?? ''; }
  removeProperty(name: string) { this.delete(name); }
}

class Element {
  declare tag: string;
  declare page: any;
  declare kids: any[];
  declare attributes: Map<string, string>;
  declare style: Style;
  declare parent: Element | undefined;
  declare value: string;
  declare checked: boolean;
  declare scrollHeight: number;
  declare classList: { toggle(name: string, isOn: boolean): void; add(name: string): void; remove(name: string): void; contains(name: string): boolean };
  declare listeners?: Map<string, ((event: any) => unknown)[]>;
  declare isOpen?: boolean;
  /** What a page sets on it, such as `onclick`. */
  [key: string]: any;
  constructor(tag: string, page: any) {
    Object.assign(this, { tag, page, kids: [], attributes: new Map(), style: new Style(), parent: undefined, value: '', checked: false, scrollHeight: 0 });
    const names = () => (this.getAttribute('class') ?? '').split(' ').filter(Boolean);
    const toggle = (name: string, isOn: boolean) => this.setAttribute('class', [...names().filter((one: string) => one !== name), ...(isOn ? [name] : [])].join(' '));
    this.classList = { toggle, add: name => toggle(name, true), remove: name => toggle(name, false), contains: name => names().includes(name) };
  }
  get tagName() { return this.tag.toUpperCase(); }
  get id() { return this.getAttribute('id') ?? ''; }
  set id(id: string) { this.setAttribute('id', id); }
  get firstChild() { return this.kids[0] ?? null; }
  get nextSibling() { return this.parent!.kids[this.parent!.kids.indexOf(this) + 1] ?? null; }
  get isConnected(): boolean { return this === this.page.body || (this.parent?.isConnected ?? false); }
  contains(node: unknown): boolean { return node === this || this.kids.some(kid => kid.contains?.(node)); }
  get textContent() { return this.kids.map(kid => kid.data ?? kid.textContent).join(''); }
  set textContent(text) { this.kids = text === '' ? [] : [{ data: text, parent: this }]; }
  set innerHTML(_: unknown) { throw new Error('The page made markup from a string.'); }
  setAttribute(name: string, value: unknown) { this.attributes.set(name, String(value)); }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  removeAttribute(name: string) { this.attributes.delete(name); }
  hasAttribute(name: string) { return this.attributes.has(name); }
  get className() { return this.getAttribute('class') ?? ''; }
  set className(names: string) { this.setAttribute('class', names); }
  get children() { return this.kids.filter(kid => kid.tag); }
  appendChild(node: Element | Text) { this.insertBefore(node, null); return node; }
  /** A press, as the element's own listeners hear it. */
  click() { const event = { target: this, preventDefault() {} }; this.onclick?.(event); for (const act of this.listeners?.get('click') ?? []) act(event); }
  insertBefore(node: Element | Text, at?: Element | Text | null) {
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
  is(selector: string): boolean {
    const within = selector.lastIndexOf(' ');
    if (within > 0) return this.is(selector.slice(within + 1)) && (this.parent?.closest(selector.slice(0, within)) ?? null) !== null;
    if (selector.startsWith('.')) return (this.getAttribute('class') ?? '').split(' ').includes(selector.slice(1));
    return selector.startsWith('[') ? this.attributes.has(selector.slice(1, -1)) : this.tag === selector;
  }
  querySelectorAll(selectors: string) { return this.all().filter(node => selectors.split(', ').some((selector: string) => node.is(selector))); }
  querySelector(selectors: string) { return this.querySelectorAll(selectors)[0] ?? null; }
  closest(selector: string): Element | null { return this.is(selector) ? this : (this.parent?.closest(selector) ?? null); }
  focus() { this.page.activeElement = this; }
  // It draws no pictures. A test that wants one gives its own.
  getContext() { return null; }
  scrollIntoView() {}
  before(node: Element | Text) { this.parent!.insertBefore(node, this); }
  append(...nodes: (Element | Text | string)[]) { for (const node of nodes) this.insertBefore(typeof node === 'string' ? new Text(node) : node, null); }
  addEventListener(name: string, act: (...given: any[]) => unknown) { (this.listeners ??= new Map()).set(name, [...(this.listeners.get(name) ?? []), act]); }
  // A popover, as multiplayer.js uses one: open or not, and its toggle event.
  matches(selector: string) { return selector === ':popover-open' ? Boolean(this.isOpen) : this.is(selector); }
  togglePopover() { this.isOpen ? this.hidePopover() : this.showPopover(); }
  showPopover() { this.isOpen = true; for (const act of this.listeners?.get('toggle') ?? []) act({ newState: 'open' }); }
  hidePopover() { this.isOpen = false; for (const act of this.listeners?.get('toggle') ?? []) act({ newState: 'closed' }); }
  // Each element stands 10 lower than the one before it, so a new one above moves it.
  getBoundingClientRect() { return { left: 0, top: this.page.body.all().indexOf(this) * 10 - this.page.window.scrollY, width: 0, height: 0 }; }
}

class Text {
  declare data: unknown;
  declare parent: Element | undefined;
  constructor(data: any) { this.data = data; }
  contains(node: unknown) { return node === this; }
  get nextSibling() { return this.parent!.kids[this.parent!.kids.indexOf(this) + 1] ?? null; }
  remove() { this.parent?.kids.splice(this.parent.kids.indexOf(this), 1); this.parent = undefined; }
}

export const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise(setImmediate);
};

/** What a test opens a page with; `openDocument` says what each is. */
type Opened = {
  script: string; roots: string[]; data: Record<string, unknown>; tools?: Record<string, any>; abilities?: object; context?: object;
  isHidden?: boolean; holds?: string[]; around?: (window: any, app: any) => void; hasForms?: boolean; hasIntervals?: boolean; isText?: boolean; isOnKeptPort?: boolean; isInstalled?: boolean;
};

/**
 * A page's own script, run and connected. `roots` are the ids of the elements in its document,
 * and `data` the JSON elements that its server wrote. `app` holds what the page sent:
 * `app.calls`, `app.messages`, `app.links`, `app.told`, and all of it in order in `app.sent`. A function
 * in `app.tools` answers a tool: with the data, with a string for a refusal, or with { refused }
 * for its whole words. Each look at the clock takes `app.tick` milliseconds. What `app.holds` names gets no answer until `app.release()`. With `isText` the data comes as text alone. `around` puts more
 * round the script than an app's page has.
 */
export async function openDocument({ script, roots, data, tools, abilities = { message: {}, openLinks: {} }, context = {}, isHidden = false, holds = [], around = () => {}, hasForms = false, hasIntervals = false, isText = false, isOnKeptPort = false, isInstalled = false }: Opened) {
  const clock = { now: Date.parse('2026-12-03T14:20:00Z'), timers: new Map<number, { act: () => unknown; at: number }>(), last: 0 };
  const listeners = new Map<string, ((event?: any) => unknown)[]>();
  const listen = (name: string, act: (...given: any[]) => unknown) => listeners.set(name, [...(listeners.get(name) ?? []), act]);
  const parent: { postMessage?: (message: any) => void } = {};
  const page: any = { hidden: isHidden, addEventListener: listen, execCommand: () => true, querySelector: (selector: string) => (isOnKeptPort && selector === 'meta[name="kept-port"]' ? {} : null) };
  const window: any = {
    parent, addEventListener: listen, document: page, scrollX: 0, scrollY: 0, scrollTo(x: number, y: number) { window.scrollY = y; },
    // A width query reads `innerWidth`, which `resize` sets, and `isInstalled` says that it has a window of its own; any other query is false.
    matchMedia: (query: string) => ({ get matches() { if (query === '(display-mode: standalone)') return isInstalled; const least = /min-width: (\d+)px/.exec(query); return least !== null && window.innerWidth >= Number(least[1]); }, addEventListener() {} }), getSelection: () => ({ selectAllChildren() {} }), navigator: { platform: 'Win32' },
    // URL is the browser's own WHATWG parser; the panel's link check reads an address with it (brigade-panel C29).
    ResizeObserver: class { observe() {} }, Event, dispatchEvent() {}, innerHeight: 500, innerWidth: 800, TextEncoder, URL, getComputedStyle: () => ({ lineHeight: '19px' }),
    setTimeout: (act: (...given: any[]) => unknown, ms: number, ...given: any[]) => { clock.timers.set(++clock.last, { act: () => act(...given), at: clock.now + ms }); return clock.last; },
    clearTimeout: (id: any) => clock.timers.delete(id),
    // A frame is a timer 16 ms on, on the same clock: the setup wizard's mic meter draws on frames (GRIM-386).
    requestAnimationFrame: (act: (...given: any[]) => unknown) => window.setTimeout(() => act(clock.now), 16),
    cancelAnimationFrame: (id: any) => clock.timers.delete(id),
    // No page here repeats on its own but multiplayer.js's looks, which a test does by opening the popup, or by asking for them.
    setInterval: (act: () => unknown, ms: number) => {
      if (!hasIntervals) return 0;
      const again = () => window.setTimeout(() => (again(), act()), ms);
      return again();
    },
    // A context's own console is V8's inspector's: it keeps each message with its objects, and so the whole page, for as
    // long as the process runs. The App class writes one for each message it sends (GRIM-730).
    console: { debug() {}, info() {}, log() {}, warn() {}, error() {} },
    // The App class (GRIM-518) makes one for each request the app sends, as a browser has it.
    AbortController,
    AbortSignal,
    Date: class extends Date {
      constructor(...given: any[]) { super(...((given.length ? given : [clock.now]) as [number])); }
      static now() { return clock.now += app.tick ?? 0; }
    },
  };
  page.window = window;
  page.createElement = (tag: string) => {
    // The phone's page is no app's frame, and its Join is a form (docs/spec/incantation/03-modules.md).
    if (!hasForms) assert.notEqual(tag, 'form', 'a sandboxed page never gets a form\'s submit');
    return new Element(tag, page);
  };
  page.createElementNS = (_: unknown, tag: string) => new Element(tag, page);
  page.createTextNode = (data: any) => new Text(data);
  page.documentElement = new Element('html', page);
  page.body = new Element('body', page);
  page.activeElement = page.body;
  page.querySelectorAll = (selectors: string) => page.body.querySelectorAll(selectors);
  page.getElementById = (id: any) => page.body.all().find((node: Element) => node.getAttribute('id') === id) ?? null;
  for (const id of [...roots, ...Object.keys(data)]) {
    const node = new Element('div', page);
    node.setAttribute('id', id);
    page.body.insertBefore(node);
  }
  for (const [id, value] of Object.entries(data)) page.getElementById(id).textContent = JSON.stringify(value);

  const app: any = {
    calls: [], messages: [], links: [], replies: [], sent: [], told: [], modes: undefined, holds: new Set(holds), held: [], takes: () => ({}), keeps: () => ({}), moves: ({ mode }: any) => ({ mode }), tools,
    deliver: (data: any, source = parent) => { for (const act of listeners.get('message')!) act({ source, data }); },
    say: (method: string, params: unknown) => app.deliver({ jsonrpc: '2.0', method, params }),
    release: () => { for (const answer of app.held.splice(0)) answer(); },
  };
  parent.postMessage = message => {
    const { id, method, params } = structuredClone(message);
    // A page whose test says nothing of setup finds it done (incantation C57), and that look is not counted.
    if (method === 'tools/call' && params.name === 'voice_setup' && typeof app.tools?.voice_setup !== 'function') {
      return void setImmediate(() => app.deliver({ jsonrpc: '2.0', id, result: { content: [], structuredContent: { set: true, runtime: true } } }));
    }
    app.sent.push(method === 'tools/call' ? params.name : method);
    const answer = (result: unknown) => () => app.deliver({ jsonrpc: '2.0', id, result: structuredClone(result) });
    const give = (name: string, act: (...given: any[]) => unknown) => (app.holds.has(name) ? app.held.push(act) : setImmediate(act));
    if (method === undefined) app.replies.push(message);
    if (method?.startsWith('ui/notifications/')) app.told.push(method);
    if (method === 'ui/initialize') app.modes = params.appCapabilities?.availableDisplayModes;
    if (method === 'ui/initialize') give(method, answer({ protocolVersion: '2026-01-26', hostInfo: { name: 'stand-in', version: '1' }, hostCapabilities: abilities, hostContext: context }));
    if (method === 'ui/open-link') { app.links.push(params.url); give(method, answer({})); }
    if (method === 'ui/message') { app.messages.push(params.content[0].text); give(method, async () => { const taken = await app.takes(params.content[0].text); if (taken.error) app.deliver({ jsonrpc: '2.0', id, error: taken.error }); else answer(taken)(); }); }
    if (method === 'ui/set-view-state') give(method, () => { const kept = app.keeps(params.state); if (kept.error) app.deliver({ jsonrpc: '2.0', id, error: kept.error }); else answer(kept)(); });
    if (method === 'ui/request-display-mode') give(method, () => {
      const moved = app.moves(params);
      if (moved.error) app.deliver({ jsonrpc: '2.0', id, error: moved.error });
      else answer(moved)();
    });
    if (method !== 'tools/call') return;
    app.calls.push({ tool: params.name, ...params.arguments });
    give(params.name, async () => {
      const given = await app.tools[params.name](params.arguments);
      if (typeof given?.error === 'object') return app.deliver({ jsonrpc: '2.0', id, error: given.error });
      const refused = typeof given === 'string' ? `Refused: ${given}.` : given?.refused;
      answer(refused === undefined ? (isText ? { content: [{ type: 'text', text: JSON.stringify(given) }] } : { content: [], structuredContent: given }) : { isError: true, content: [{ type: 'text', text: refused }] })();
    });
  };

  around(window, app);
  createContext(window);
  window.window = window;
  runInContext(script, window);
  await settle();

  const passed = async (ms: number) => {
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
  const root = page.getElementById(roots[0]);
  const seen = () => root.textContent;
  const buttons = () => root.querySelectorAll('button, a, input, textarea').filter((node: Element) => !node.closest('[hidden]'));
  const find = (label: string) => buttons().find((node: Element) => node.textContent === label || node.getAttribute('aria-label') === label || node.getAttribute('id') === label);
  const event = (more = {}) => ({ detail: 1, preventDefault() {}, ...more });
  const press = async (label: string, more?: object) => {
    const node = find(label);
    assert.ok(node, `no "${label}" in: ${seen()}`);
    node.focus();
    node.onclick(event(more));
    await settle();
  };
  const type = async (id: any, text: string) => {
    const node = page.getElementById(id);
    node.focus();
    node.value = text;
    node.oninput({ target: node });
    await settle();
  };
  const turnTo = async (isHidden: boolean) => {
    page.hidden = isHidden;
    for (const act of listeners.get('visibilitychange')!) act();
    await settle();
  };
  /** A key pressed where the focus is, as the page's own key listener hears it. */
  const keyDown = async (key: string, more = {}) => {
    for (const act of listeners.get('keydown') ?? []) act({ key, target: page.activeElement, repeat: false, preventDefault() {}, ...more });
    await settle();
  };
  /** An event of the browser's own, as the page's listeners hear it. */
  const send = async (name: string, event: object = {}) => {
    for (const act of listeners.get(name) ?? []) act(event);
    await settle();
  };
  const resize = async (width: number) => {
    window.innerWidth = width;
    for (const act of listeners.get('resize') ?? []) act();
    await settle();
  };
  const isOff = (label: string) => find(label).getAttribute('aria-disabled') === 'true';
  const callsOf = (tool: string) => app.calls.filter((call: { tool: string }) => call.tool === tool);
  return { app, page, root, passed, seen, find, press, type, turnTo, resize, send, keyDown, isOff, callsOf };
}
