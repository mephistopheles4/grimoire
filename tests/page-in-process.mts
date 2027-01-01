// A page of ours in the test's own process, in jsdom: it parses, runs and answers as a browser's page does, and draws nothing.
// A test that needs a size, a style or a real press opens a browser instead.

import { createRequire } from 'node:module';
import { join } from 'node:path';
import { Script } from 'node:vm';

/** Where the locked jsdom is, as athanor's image and CI on Linux set it. */
const dir = process.env.GRIMOIRE_PAGE_DIR?.trim();
/** Why a test on such a page is skipped here, or false. */
export const NO_PAGE = !dir && !(process.env.CI && process.platform === 'linux') && 'GRIMOIRE_PAGE_DIR is not set: athanor and CI on Linux have jsdom';

/** One page that a test drives: `js` runs in it, and `iframeJs` in the page inside its frame. */
export type ProcessTab = {
  js: (expression: string) => Promise<any>;
  iframeJs: (expression: string) => Promise<any>;
  exceptions: string[];
  close: () => Promise<void>;
};

/** What a browser has and jsdom has not, as far as our pages ask for it. */
function complete(window: any, base: string, closing: AbortSignal) {
  const noSize = class { observe() {} unobserve() {} disconnect() {} };
  Object.assign(window, {
    ResizeObserver: noSize, IntersectionObserver: noSize, scrollTo() {}, structuredClone,
    // A page that is closed hears no more of what it asked.
    fetch: (to: string, how?: RequestInit) => new Promise((done, fail) => {
      fetch(new URL(to, base), { ...how, signal: closing }).then(async answer => {
        const body = await answer.text();
        if (!closing.aborted) done({ ok: answer.ok, status: answer.status, text: async () => body, json: async () => window.JSON.parse(body) });
      }).catch(error => closing.aborted || fail(error));
    }),
    matchMedia: (media: string) => ({ media, matches: false, addEventListener() {}, removeEventListener() {} }),
  });
  window.CSS ??= {};
  window.CSS.escape ??= (text: string) => text.replace(/[^\w-]/g, mark => `\\${mark}`);
  window.Element.prototype.scrollIntoView = () => {};
  window.Element.prototype.checkVisibility = function () {
    for (let node = this; node; node = node.parentElement) if (node.hidden || window.getComputedStyle(node).display === 'none') return false;
    return this.isConnected;
  };
}

/** A script of a page that runs, compiled once for all the pages that have it. */
const compiled = new Map<string, Script>();
const INLINE_SCRIPT = /(<script(?![^>]*\b(?:src|type)=)[^>]*>)([\s\S]*?)(<\/script>)/gi;

/** Opens the page at `url`. `early` runs in it before its own scripts. */
export async function openInProcess(url: string, early = ''): Promise<ProcessTab> {
  const { JSDOM, VirtualConsole } = createRequire(join(dir!, 'node_modules', 'jsdom', 'package.json'))('jsdom');
  const exceptions: string[] = [];
  const closing = new AbortController();
  const windows: any[] = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (error: any) => error.type === 'not-implemented' || exceptions.push(String(error.cause?.stack ?? error.message)));

  /** jsdom reads a script in the page letter by letter, as it reads all text, and ours hold most of a megabyte. So each one runs from here, in its own place in the page. */
  const draw = (html: string, at: string, prepare: (window: any) => void) => {
    const scripts: Script[] = [];
    const light = html.replace(INLINE_SCRIPT, (_, open, text, close) => {
      if (!compiled.has(text)) compiled.set(text, new Script(text, { filename: `${at}#script-${scripts.length}` }));
      return `${open}__script(${scripts.push(compiled.get(text)!) - 1})${close}`;
    });
    const dom = new JSDOM(light, {
      url: at, runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole,
      beforeParse(window: any) {
        windows.push(window);
        complete(window, url, closing.signal);
        window.__script = (n: number) => void scripts[n]!.runInContext(window);
        prepare(window);
      },
    });
    return dom.window;
  };
  /** Carries messages from `source` to `to`. Each has its sender, which the app and the page check, and which jsdom leaves out. */
  const carry = (to: any, source: any) => (data: unknown) => {
    const copy = to.JSON.parse(JSON.stringify(data));
    setImmediate(() => closing.signal.aborted || to.dispatchEvent(Object.defineProperty(new to.MessageEvent('message', { data: copy }), 'source', { value: source })));
  };

  let inner: any;
  const outer = draw(await (await fetch(url)).text(), url, window => {
    window.eval(early);
    // The frame's page is a page of its own, with no storage and no origin, as a sandboxed one is.
    Object.defineProperty(window.HTMLIFrameElement.prototype, 'srcdoc', {
      set(html: string) {
        draw(html, 'about:srcdoc', frame => {
          inner = frame;
          Object.defineProperty(frame, 'parent', { value: { postMessage: carry(window, frame) } });
          Object.defineProperty(this, 'contentWindow', { value: frame });
          frame.postMessage = carry(frame, frame.parent);
        });
      },
    });
  });
  const run = async (window: any, expression: string) => {
    const answer = await window.eval(expression);
    return answer === undefined ? undefined : JSON.parse(JSON.stringify(answer));
  };
  return {
    js: expression => run(outer, expression),
    iframeJs: expression => run(inner, expression),
    exceptions,
    close: async () => {
      closing.abort();
      for (const window of windows) window.close();
    },
  };
}
