// End-to-end headless Chromium + MCP stdio integration suite for GRIM-465 (M3).
// Drives the real skill `page.mjs` builders, real `assemble.ts`, real `skill-web.ts`,
// real `skill-pages.ts`, real `skill-page-tools.ts`, and `/usr/bin/chromium` over CDP.
// Uses event-driven waits and injected short service timeouts (zero multi-second sleeps).

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { assembleSkillPageBrowser } from '../brigade/pages/assemble.ts';
import { partsOf } from '../brigade/pages/page-parts.ts';
import { loadBrigadeDeps } from '../brigade/service/deps.ts';
import { DEFAULTS } from '../brigade/service/names.ts';
import { startService } from '../brigade/service/service.ts';
import { SKILL_PAGE_URI } from '../brigade/service/skill-page-tools.ts';
import { connect, standIn } from '../brigade/service/stand-in.mts';
import { answeringChrome, chromeTold, comes, HANG_MS, until as wait } from '../brigade/service/wait.mts';
import { SKILL_PAGE_REFUSAL_NEXTS, SKILL_PAGE_REFUSALS } from '../brigade/service/words.ts';
import { openAppHost, type AppHost, type Mount, type Opening } from './app-stand-in.mts';
import { loadPageInput as loadContract } from '../skills/contract/scripts/page.mjs';
import { loadPageInput as loadEagleEye } from '../skills/eagle-eye/lib/page.mjs';
import { loadPageInput as loadGroundtrack } from '../skills/groundtrack/scripts/page.mjs';

const realTimeout = globalThis.setTimeout;
const ROOT = resolve(fileURLToPath(import.meta.url), '..', '..');
const EXAMPLE_BOX = join(ROOT, 'skills', 'eagle-eye', 'examples', 'eagle-eye-skill.box.json');
const EXAMPLE_CONTRACT = join(ROOT, 'skills', 'contract', 'examples', 'release-notes.interview.json');
const EXAMPLE_FLIGHTPATH = join(ROOT, 'skills', 'groundtrack', 'examples', 'greet.flightpath.json');

const SKILL_PAGES = [['eagle-eye', EXAMPLE_BOX], ['contract', EXAMPLE_CONTRACT], ['groundtrack', EXAMPLE_FLIGHTPATH]] as const;

const CHROMES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
];
const chrome = CHROMES.find(p => p && existsSync(p));
const IN_CHROME = { skip: chrome === undefined && !process.env.GITHUB_ACTIONS && 'no Chrome here' };

const deps = await loadBrigadeDeps();
const WebSocketClient = deps.ws.WebSocket;

const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'spb-')));
let seq = 0;
const nextDir = () => {
  const dir = join(work, `run-${seq++}`);
  mkdirSync(dir, { recursive: true });
  return dir;
};

const cleanups: (() => unknown)[] = [];
/** Closes a test's own server. Chrome can hold a connection open that it sent nothing on, and Node 24 waits for that one, for minutes (GRIM-739). */
const closed = (server: http.Server) => new Promise<void>(done => {
  server.close(() => done());
  server.closeAllConnections();
});
let stopChrome: (() => unknown) | null = null;
afterEach(async () => {
  try {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      await fn?.();
    }
  } finally {
    if (hung) await afterHang(hung);
    else hangsInARow = 0;
  }
});
after(async () => {
  await stopChrome?.();
  // The parts of a Chrome end a little after it, and on Windows each keeps its files until then.
  await wait(() => (rmSync(work, { recursive: true, force: true }), true), 'the last part of Chrome has let go of its files');
});

// One wait that runs out fails its test, and no other, but for a new Chrome's first silence, which `answeringChrome` meets with another Chrome: the next test gets a new Chrome, as it does after one that ended (GRIM-694). When that one's wait runs out
// too, each later test fails at once: a Chrome that never works would else cost every test its whole deadline and use up the job's.
let hung: Error | undefined;
let givenUp: Error | undefined;
let hangsInARow = 0;
async function afterHang(why: Error) {
  hung = undefined;
  if (++hangsInARow === 2) givenUp = why;
  chromePromise = undefined;
  const stop = stopChrome;
  stopChrome = null;
  await stop?.();
}
/** What `act` comes to. One that ran out of time marks the test as hung. */
async function marksHang<T>(act: Promise<T>): Promise<T> {
  try {
    return await act;
  } catch (error) {
    if (/^not within /.test((error as Error).message)) hung ??= error as Error;
    throw error;
  }
}
async function waitFor<T>(fn: () => T | Promise<T>, what = 'the condition holds') {
  const earlier = hung ?? givenUp;
  if (earlier) throw new Error(`an earlier wait ran out: ${earlier.message}`, { cause: earlier });
  return marksHang(wait(fn, what));
}
/** The page's script has run and it has its connection. */
const goesLive = (tab: Tab) => waitFor(async () => (await tab.js(`document.querySelector('#sp-hosted-bar .sp-hosted-status')?.textContent`)) === 'Live', 'the page goes live');

/**
 * Runs in each page before its own scripts: it keeps the timers the page has set, for `staysQuiet` to run, and counts its
 * connections. With `holds`, a timer of 1 s or more runs only from `__runDue`, so no test waits for it or races it; the app
 * library's own timeouts, of a minute or more, are left alone.
 */
const watched = (holds = false) => `(() => {
  const { setTimeout: later, clearTimeout: drop, WebSocket: Socket } = window;
  const due = new Map();
  window.__connections = 0;
  window.setTimeout = (act, ...rest) => {
    if (${holds} && rest[0] >= 60_000) return later(act, ...rest);
    const id = ${holds} && rest[0] >= 1000 ? later(() => {}, ...rest) : later((...given) => {
      due.delete(id);
      act(...given);
    }, ...rest);
    due.set(id, act);
    return id;
  };
  window.clearTimeout = id => {
    due.delete(id);
    drop(id);
  };
  window.WebSocket = class extends Socket {
    constructor(...given) {
      super(...given);
      window.__connections++;
    }
  };
  window.__runDue = () => {
    for (const [id, act] of [...due]) {
      window.clearTimeout(id);
      act();
    }
    return window.__connections;
  };
})()`;

/**
 * Two copies of a page stay as they are: every timer they have set runs now, and neither connects to the service again, which
 * is how a copy takes the page. Before the fix a paused copy did that about four times a second.
 */
async function staysQuiet(copies: Pick<Tab, 'js'>[], skill: string) {
  for (const copy of copies) {
    const connections = await copy.js('window.__connections');
    assert.equal(await copy.js('window.__runDue()'), connections, `${skill}: a copy connects again by itself`);
  }
  for (const copy of copies) assert.deepEqual(await copy.js('window.__changes'), [], `${skill}: a copy did not stay quiet`);
}

let chromePromise: Promise<OpenTab> | undefined;
/** The tests share a Chrome, so no single test's end or log is its own. */
const CHROME_OUTLIVES_ITS_TEST = { signal: new AbortController().signal, diagnostic: () => {} };
/** A connection to the service; what it answers is JSON. */
type Client = { ask: (method: string, params?: object) => Promise<any>; close: () => unknown };
/** What `skill_page_open` answers. */
type Opened = { structuredContent: { pageId: string; [key: string]: unknown } };
/** One page that the tests drive. */
type Tab = {
  js: (expression: string, userGesture?: boolean) => Promise<any>;
  iframeJs: (expression: string, userGesture?: boolean) => Promise<any>;
  click: (selector: string) => Promise<void>;
  requests: () => string[]; exceptions: string[]; consoleErrors: string[];
  close: () => Promise<void>; sessionId: string;
  cdp: (method: string, params?: object, sessionId?: string) => Promise<any>;
  context: { browserContextId?: string };
};
type OpenTab = (url: string, how?: { apart?: boolean; beside?: Pick<Tab, 'context'> }) => Promise<Tab>;
async function getBrowser() {
  assert.ok(chrome, 'the runner has a Chrome');
  if (givenUp) throw new Error(`an earlier wait ran out: ${givenUp.message}`, { cause: givenUp });
  /** Starts one, driven over its own debugging connection. */
  const start = async () => {
    // One of its own, for Chrome leaves the file with its port behind.
    const profile = mkdtempSync(join(work, 'chrome-profile-'));
    // On a Mac, `--use-mock-keychain` keeps Chrome from waiting on a keychain dialog that nobody sees. That this is what silenced one is not shown (GRIM-694).
    const child = spawn(
      chrome,
      ['--headless=new', '--disable-gpu', '--disable-features=BackForwardCache', '--no-sandbox', '--no-first-run', '--use-mock-keychain', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'],
      { stdio: 'ignore' },
    );
    await once(child, 'spawn');
    const exited = new Promise(done => child.once('exit', done));
    const end = () => (child.kill('SIGKILL'), comes(exited, 'Chrome has ended'));
    stopChrome = end;
    const portFile = join(profile, 'DevToolsActivePort');
    const portLines = await waitFor(() => {
      if (!existsSync(portFile)) return null;
      const lines = readFileSync(portFile, 'utf8').split(/\r?\n/);
      return lines[0] && lines[1] ? lines : null;
    }, 'Chrome DevToolsActivePort did not appear');

    const socket = new WebSocketClient(`ws://127.0.0.1:${portLines[0]}${portLines[1]}`);
    await marksHang(comes(
      new Promise((resolveOpen, rejectOpen) => {
        socket.once('open', resolveOpen);
        socket.once('error', rejectOpen);
      }),
      'Chrome takes the debugging connection',
    ));
    let isReplaced = false;
    socket.once('close', () => isReplaced || forget());
    const events: any[] = [];
    socket.on('message', raw => events.push(JSON.parse(String(raw))));
    const tell = chromeTold(socket as unknown as WebSocket, CHROME_OUTLIVES_ITS_TEST);
    return { tell, socket, events, end: () => ((isReplaced = true), end()) };
  };
  const made: Promise<OpenTab> = (chromePromise ??= (async () => {
    const { tell, socket, events } = await marksHang(answeringChrome(start, { diagnostic: text => console.log(text) }));
    const cdp: typeof tell = (...command) => marksHang(tell(...command));

    // `apart` opens the page as another browser would: with storage of its own. `beside` opens it in that tab's browser.
    return async (url: string, { apart = false, beside }: { apart?: boolean; beside?: Pick<Tab, 'context'> } = {}) => {
      const context = apart ? await cdp('Target.createBrowserContext') : (beside?.context ?? {});
      const { targetId } = await cdp('Target.createTarget', { url: 'about:blank', ...context });
      const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
      const exceptions: string[] = [];
      const consoleErrors: string[] = [];
      const contexts: any[] = [];
      let mainFrameId: string | null = null;
      let childSessionId: string | null = null;
      const onMessage = (raw: any) => {
        const msg = JSON.parse(String(raw));
        if (msg.method === 'Target.attachedToTarget' && msg.sessionId === sessionId && msg.params?.targetInfo?.type === 'iframe') {
          childSessionId = msg.params.sessionId;
          // The frame can be gone before it answers, and then the page has another.
          Promise.all([cdp('Runtime.enable', {}, childSessionId!), cdp('Page.enable', {}, childSessionId!)]).catch(error => { if (!/its page was closed|Session with given id not found/.test(error.message)) throw error; });
          return;
        }
        if (msg.sessionId !== sessionId && msg.sessionId !== childSessionId) return;
        if (msg.sessionId === sessionId && msg.method === 'Runtime.executionContextCreated' && msg.params?.context) {
          contexts.push(msg.params.context);
        }
        if (msg.method === 'Runtime.exceptionThrown') {
          exceptions.push(msg.params?.exceptionDetails?.exception?.description || msg.params?.exceptionDetails?.text || 'exception');
        }
        if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
          consoleErrors.push((msg.params.args || []).map((a: any) => a.value ?? a.description ?? '').join(' '));
        }
      };
      socket.on('message', onMessage);
      try {
        await cdp('Runtime.enable', {}, sessionId);
        await cdp('Network.enable', {}, sessionId);
        await cdp('Page.enable', {}, sessionId);
        await cdp('Page.addScriptToEvaluateOnNewDocument', { source: watched() }, sessionId);
        await cdp('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, sessionId);
        const ft = await cdp('Page.getFrameTree', {}, sessionId);
        mainFrameId = ft?.frameTree?.frame?.id || null;
        let onMsg: ((raw: unknown) => void) | undefined;
        let onSocketClose: (() => void) | undefined;
        const loaded = new Promise<void>((resolveLoad, rejectLoad) => {
          onMsg = raw => {
            const msg = JSON.parse(String(raw));
            if (msg.sessionId === sessionId && msg.method === 'Page.loadEventFired') {
              resolveLoad();
            }
          };
          onSocketClose = () => rejectLoad(new Error('CDP socket closed before page loaded'));
          socket.on('message', onMsg);
          socket.once('close', onSocketClose);
        });
        try {
          await cdp('Page.navigate', { url }, sessionId);
          await marksHang(comes(loaded, 'Chrome loads the page'));
        } finally {
          if (onMsg) socket.off('message', onMsg);
          if (onSocketClose) socket.off('close', onSocketClose);
        }
      } catch (err) {
        socket.off('message', onMessage);
        try { await cdp('Target.closeTarget', { targetId }); } catch {}
        throw err;
      }

      const js = async (expression: string, userGesture = false) => {
        const answer = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture }, sessionId);
        return answer.result?.value;
      };
      const iframeJs = async (expression: string, userGesture = false) => {
        const target = await waitFor(() => {
          if (childSessionId) return { targetSession: childSessionId };
          const ctx = [...contexts].reverse().find(c => c.origin === 'null' || (mainFrameId && c.auxData?.frameId && c.auxData.frameId !== mainFrameId));
          return ctx ? { targetSession: sessionId, contextId: ctx.id } : null;
        }, 'sandboxed iframe execution context did not appear');
        const params: { contextId?: number; [name: string]: unknown } = { expression, awaitPromise: true, returnByValue: true, userGesture };
        if (target.contextId !== undefined) params.contextId = target.contextId;
        const answer = await cdp('Runtime.evaluate', params, target.targetSession);
        return answer.result?.value;
      };
      const click = async (selector: string) => {
        const at = await js(`(() => {
          const el = document.querySelector(${JSON.stringify(selector)});
          if (!el) return null;
          el.scrollIntoView({ block: 'center' });
          const b = el.getBoundingClientRect();
          return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
        })()`);
        assert.ok(at, `click selector not found: ${selector}`);
        for (const type of ['mousePressed', 'mouseReleased']) {
          await cdp('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 }, sessionId);
        }
      };
      const requests = () =>
        events
          .filter(e => e.sessionId === sessionId && e.method === 'Network.requestWillBeSent')
          .map(e => e.params.request.url);
      const close = async () => {
        socket.off('message', onMessage);
        try { await cdp('Target.closeTarget', { targetId }); } catch {}
      };
      return { js, iframeJs, click, requests, exceptions, consoleErrors, close, sessionId, cdp, context };
    };
  })());
  /** Ends what is left of this Chrome, and the next test starts its own. */
  function forget() {
    if (chromePromise !== made) return;
    chromePromise = undefined;
    void stopChrome?.();
  }
  made.catch(forget);
  return made;
}

async function openServiceAndClient({ opener, holdMs = 5_000, ackTimeoutMs = 10 * HANG_MS, ledWaitMs = 10 * HANG_MS, greeting = { capabilities: { extensions: { 'com.google.antigravity/ui': {} } } } }: { opener?: (url: string) => unknown; holdMs?: number; ackTimeoutMs?: number; ledWaitMs?: number; greeting?: object } = {}) {
  const dir = nextDir();
  const pipe = process.platform === 'win32'
    ? `\\\\.\\pipe\\grimoire-spb-${process.pid}-${seq}`
    : join(dir, 'service.sock');
  const harness = standIn();
  const openedUrls: string[] = [];
  const service = await startService({
    place: { folder: dir, address: pipe },
    version: '1.0.0',
    settings: DEFAULTS,
    harnesses: new Map([['stand-in', harness]]) as unknown as Parameters<typeof startService>[0]['harnesses'],
    skillPages: {
      opener: (url: string) => { openedUrls.push(url); return opener?.(url) as boolean | undefined; },
      holdMs,
      // No test here may meet these: one that ran out would look like an answer.
      ackTimeoutMs,
      ledWaitMs,
      waitTimeoutMs: 10 * HANG_MS,
      authTimeoutMs: 10 * HANG_MS,
      selfCheckHoldMs: 5_000,
      undrawnMs: 10 * HANG_MS,
    },
  });
  cleanups.push(() => service!.close());
  const client: Client = await connect({ folder: dir, address: pipe } as { address: string }, { folder: dir });
  cleanups.push(() => client.close());
  await client.ask('initialize', greeting);
  return { dir, service, client, openedUrls };
}

test('browser HTTP/WS security invariants: headers, CSP, #secret hash scrub, Host/Origin/secret/size rejection', IN_CHROME, async () => {
  const { client, openedUrls } = await openServiceAndClient();
  const openRes = await client.ask('tools/call', {
    name: 'skill_page_open',
    arguments: { skill: 'eagle-eye', path: EXAMPLE_BOX, surface: 'browser' },
  });
  assert.equal(openRes.isError, undefined, JSON.stringify(openRes));
  const { pageId } = openRes.structuredContent;
  assert.equal(openRes.structuredContent.url, undefined);
  const browserUrl = openedUrls.at(-1)!;
  assert.ok(browserUrl && /#[0-9a-f]{16,}/i.test(browserUrl), `browser URL includes #secret hash: ${browserUrl}`);

  const u = new URL(browserUrl);
  const pageUrlNoHash = `${u.origin}${u.pathname}`;
  const httpRes = await fetch(pageUrlNoHash);
  assert.equal(httpRes.status, 200);
  assert.equal(httpRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(httpRes.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(httpRes.headers.get('cache-control'), 'no-store');
  const hdrCsp = httpRes.headers.get('content-security-policy') || '';
  assert.match(hdrCsp, /frame-ancestors 'none'/);
  assert.match(hdrCsp, /require-trusted-types-for 'script'/);
  const htmlBody = await httpRes.text();
  assert.match(htmlBody, /<meta http-equiv="Content-Security-Policy"/i);

  // Host header check over raw TCP/HTTP
  const badHost = await new Promise((resolveRes, rejectRes) => {
    const req = http.request(
      { host: '127.0.0.1', port: Number(u.port), path: u.pathname, headers: { Host: 'evil.example:9999' } },
      res => { res.resume(); resolveRes(res.statusCode); },
    );
    req.on('error', rejectRes);
    req.end();
  });
  assert.equal(badHost, 403);

  // WS checks: bad Origin -> rejected; bad secret -> 4401; >1 MiB payload -> 1009
  const wsUrl = `ws://127.0.0.1:${u.port}/ws`;
  const badOrigin = await new Promise(resolveWs => {
    const ws = new WebSocketClient(wsUrl, { headers: { Origin: 'https://evil.example' } });
    ws.once('unexpected-response', (_req: unknown, res: any) => resolveWs(res.statusCode));
    ws.once('open', () => { ws.close(); resolveWs('let in'); });
    ws.once('error', (error: any) => resolveWs(`no answer: ${error.message}`));
  });
  assert.equal(badOrigin, 403);

  const badSecretCode = await new Promise(resolveWs => {
    const ws = new WebSocketClient(wsUrl, { headers: { Origin: u.origin } });
    ws.once('open', () => ws.send(JSON.stringify({ type: 'hello', pageId, secret: 'wrong-secret' })));
    ws.once('close', code => resolveWs(code));
  });
  assert.equal(badSecretCode, 4401);

  const secret = u.hash.replace(/^#(?:secret=)?/, '');
  const bigFrameCode = await new Promise(resolveWs => {
    const ws = new WebSocketClient(wsUrl, { headers: { Origin: u.origin } });
    ws.once('open', () => {
      ws.send(JSON.stringify({ type: 'hello', pageId, secret }));
    });
    ws.on('message', raw => {
      const m = JSON.parse(String(raw));
      if (m.type === 'hello-ok') {
        ws.send('x'.repeat(1024 * 1024 + 32));
      }
    });
    ws.once('close', code => resolveWs(code));
  });
  assert.equal(bigFrameCode, 1009);

  // Real Chromium load: hash scrubbed immediately & external fetch blocked by CSP
  const openTab = await getBrowser();
  const tab = await openTab(browserUrl);
  cleanups.push(() => tab.close());

  await goesLive(tab);
  assert.equal(await tab.js(`location.hash`), '', 'bridge scrubbed #secret from location.hash');
  assert.deepEqual(tab.exceptions, [], `unexpected runtime exceptions: ${tab.exceptions.join('; ')}`);

  // It answers every page that asks, so only the page's own policy can stop the fetch.
  let reached = 0;
  const outside = http.createServer((_req, res) => { reached++; res.writeHead(200, { 'Access-Control-Allow-Origin': '*' }).end('outside'); });
  await new Promise<void>(resolveListen => outside.listen(0, '127.0.0.1', resolveListen));
  cleanups.push(() => closed(outside));
  const fetched = await tab.js(`fetch('http://127.0.0.1:${(outside.address() as AddressInfo).port}/').then(() => 'let through', () => 'blocked')`);
  assert.deepEqual([fetched, reached], ['blocked', 0], 'CSP connect-src blocks a fetch to another origin');
  const reqs = tab.requests().filter((r: string) => !r.startsWith('data:') && !r.startsWith('blob:'));
  assert.ok(reqs.length > 0, 'the requests of the page were seen');
  assert.ok(reqs.every((r: string) => r.startsWith(u.origin)), `unexpected external requests: ${reqs.join(', ')}`);
});

// Holds page-link C4.
test('eagle-eye browser flow: real Chrome load, read/act, sendProtected, hot reload preserves valid picks, person send wakes wait', IN_CHROME, async () => {
  const { client, openedUrls } = await openServiceAndClient();
  const openRes = await client.ask('tools/call', {
    name: 'skill_page_open',
    arguments: { skill: 'eagle-eye', path: EXAMPLE_BOX, surface: 'browser' },
  });
  const { pageId } = openRes.structuredContent;
  const browserUrl = openedUrls.at(-1)!;
  const openTab = await getBrowser();
  const tab = await openTab(browserUrl);
  cleanups.push(() => tab.close());

  await goesLive(tab);
  assert.deepEqual(tab.exceptions, [], `eagle-eye Chrome exceptions: ${tab.exceptions.join('; ')}`);

  const readRes = await client.ask('tools/call', { name: 'skill_page_read', arguments: { pageId } });
  assert.equal(readRes.isError, undefined);
  assert.ok(readRes.content[0].text.includes('<skill_page_data untrusted="true"'));

  // Model cannot click [data-send]
  const sendAttempt = await client.ask('tools/call', {
    name: 'skill_page_act',
    arguments: { pageId, op: 'press', label: 'Send to your agent' },
  });
  assert.equal(sendAttempt.isError, true);
  assert.match(sendAttempt.content[0].text, /NEXT:/);

  // Pick a second option on the first decision via browser click
  const boxObj = JSON.parse(readFileSync(EXAMPLE_BOX, 'utf8'));
  const firstDim = boxObj.dims[0];
  const altOpt = firstDim.opts.find((o: any) => o.id !== (firstDim.chosen || firstDim.opts[0].id)) || firstDim.opts[0];
  await tab.click('#viewSheet');
  await waitFor(async () => (await tab.js(`window.__skillPageHost?.getState()?.view`)) === 'sheet');
  await tab.js(`document.querySelector('[data-cell="${altOpt.id}"]')?.click()`);
  await waitFor(async () => (await tab.js(`window.__skillPageHost?.getState()?.sel?.[${JSON.stringify(firstDim.id)}]`)) === altOpt.id);

  // Hot-reload with an updated box that keeps altOpt.id and drops or modifies another dim
  const updatedBox = structuredClone(boxObj);
  updatedBox.title = `${boxObj.title} (Reloaded)`;
  const reloadRes = await client.ask('tools/call', {
    name: 'skill_page_open',
    arguments: { skill: 'eagle-eye', data: updatedBox, pageId, surface: 'browser' },
  });
  assert.equal(reloadRes.isError, undefined, JSON.stringify(reloadRes));
  await waitFor(async () => (await tab.js(`document.getElementById('title')?.textContent`)) === updatedBox.title);
  assert.equal(await tab.js(`window.__skillPageHost?.getState()?.sel?.[${JSON.stringify(firstDim.id)}]`), altOpt.id, 'hot reload preserved valid selection');

  // Person clicks [data-send] -> skill_page_wait wakes with untrusted envelope
  const waitP = client.ask('tools/call', { name: 'skill_page_wait', arguments: { pageId } });
  await tab.click('[data-send]');
  const waitRes = await waitP;
  assert.equal(waitRes.isError, undefined);
  assert.ok(waitRes.content[0].text.includes('<skill_page_data untrusted="true"'));
});

test('contract browser flow: high-stakes reveal, Reset/Undo protected, send validates answers, hot reload carries over', IN_CHROME, async () => {
  const { client, openedUrls } = await openServiceAndClient();
  const openRes = await client.ask('tools/call', {
    name: 'skill_page_open',
    arguments: { skill: 'contract', path: EXAMPLE_CONTRACT, surface: 'browser' },
  });
  const { pageId } = openRes.structuredContent;
  const browserUrl = openedUrls.at(-1)!;
  const openTab = await getBrowser();
  const tab = await openTab(browserUrl);
  cleanups.push(() => tab.close());

  await goesLive(tab);
  assert.deepEqual(tab.exceptions, [], `contract Chrome exceptions: ${tab.exceptions.join('; ')}`);

  // Both [data-send] and Reset must be protected from skill_page_act
  const resetAct = await client.ask('tools/call', {
    name: 'skill_page_act',
    arguments: { pageId, op: 'press', label: 'Reset' },
  });
  assert.equal(resetAct.isError, true);
  assert.match(resetAct.content[0].text, /NEXT:/);

  // Switch to Signing, click [data-send] as person -> server validates answers
  await tab.js(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'Sign'); if (b) b.click(); })()`);
  await waitFor(async () => Boolean(await tab.js(`document.querySelector('[data-send]')`)));

  const waitP = client.ask('tools/call', { name: 'skill_page_wait', arguments: { pageId } });
  await tab.click('[data-send]');
  const waitRes = await waitP;
  assert.equal(waitRes.isError, undefined, JSON.stringify(waitRes));
  assert.ok(waitRes.content[0].text.includes('<skill_page_data untrusted="true"'));
});

// Holds page-link C4.
test('groundtrack browser flow: schema getState/setState, hot reload, hosted-only [data-send] delivers view + note', IN_CHROME, async () => {
  const { client, openedUrls } = await openServiceAndClient();
  const openRes = await client.ask('tools/call', {
    name: 'skill_page_open',
    arguments: { skill: 'groundtrack', path: EXAMPLE_FLIGHTPATH, surface: 'browser' },
  });
  const { pageId } = openRes.structuredContent;
  const browserUrl = openedUrls.at(-1)!;
  const openTab = await getBrowser();
  const tab = await openTab(browserUrl);
  cleanups.push(() => tab.close());

  await goesLive(tab);
  assert.deepEqual(tab.exceptions, [], `groundtrack Chrome exceptions: ${tab.exceptions.join('; ')}`);
  assert.ok(await tab.js(`Boolean(document.querySelector('[data-send]'))`), 'hosted groundtrack mounts [data-send]');

  // skill_page_act set_state updates view & tab & move cleanly
  const actRes = await client.ask('tools/call', {
    name: 'skill_page_act',
    arguments: { pageId, op: 'set_state', state: { view: 'tree', tab: 'files', move: 1 } },
  });
  assert.equal(actRes.isError, undefined, JSON.stringify(actRes));

  const state = await tab.js(`window.__skillPageHost.getState()`);
  assert.equal(state.view, 'tree');
  assert.equal(state.tab, 'files');
  assert.equal(state.move, 1);
  assert.equal(typeof state.maxMove, 'number');
  assert.equal(typeof state.graphId, 'string');
  assert.equal(typeof state.runIndex, 'number');
  assert.equal(typeof state.runName, 'string');
  assert.equal(typeof state.tourAt, 'number');
  assert.equal(typeof state.tourLength, 'number');

  // Hot reload updates title while keeping connection alive
  const fp = JSON.parse(readFileSync(EXAMPLE_FLIGHTPATH, 'utf8'));
  fp.title = `${fp.title} (Reloaded)`;
  const reloadRes = await client.ask('tools/call', {
    name: 'skill_page_open',
    arguments: { skill: 'groundtrack', data: fp, pageId, surface: 'browser' },
  });
  assert.equal(reloadRes.isError, undefined);
  await waitFor(async () => (await tab.js(`document.getElementById('title')?.textContent`)) === fp.title);

  // Select a node cleanly, enter optional note & press [data-send] -> skill_page_wait receives activeNodeId + view + note
  const expectedNodeId = await tab.js(`(() => {
    const nodes = [...document.querySelectorAll('[data-node]')];
    const target = nodes[nodes.length - 1];
    if (target) target.click();
    return target ? target.getAttribute('data-node') : null;
  })()`);
  assert.ok(typeof expectedNodeId === 'string' && expectedNodeId.length > 0, 'groundtrack has a selectable [data-node]');
  await tab.js(`(() => { const n = document.querySelector('[data-send-note]'); if (n) n.value = 'check edge at step 1'; })()`);
  const waitP = client.ask('tools/call', { name: 'skill_page_wait', arguments: { pageId } });
  await tab.click('[data-send]');
  const waitRes = await waitP;
  assert.ok(waitRes.content[0].text.includes(`, node ${expectedNodeId}\n`), waitRes.content[0].text);
  assert.match(waitRes.content[0].text, /check edge at step 1/);
});

/** A person's answer in the example contract. */
const PICKS_JOB = `(() => {
  [...document.querySelectorAll('button, [role="button"]')].find(x => x.pageKey === 'blank:job')?.click();
  const option = [...document.querySelectorAll('input')].find(x => x.pageKey === 'opt:job-b');
  if (option) { option.checked = true; option.dispatchEvent(new Event('change', { bubbles: true })); }
})()`;

/** The app with the skill pages in it, whose long timers a test runs itself. The test fails at its end when a page broke one of the app's rules. */
async function openPaneHost(client: Client, openings: Opening[], hostContext: object = {}, callMeta?: object, hostVersion?: string, isSized?: boolean, keepsDrafts?: boolean) {
  const page = (await client.ask('resources/read', { uri: SKILL_PAGE_URI })).contents[0].text;
  const html = page.replace('<head>', () => `<head><script>${watched(true)}</script>`);
  assert.notEqual(html, page, 'the page has a head to put the timers in');
  const host = await openAppHost({ ask: client.ask, html, openings, hostContext, callMeta, hostVersion, isSized, keepsDrafts });
  cleanups.push(() => host.close());
  lastHost = host;
  return host;
}
/** The app of the test that runs, whose calls a wait that ran out tells. */
let lastHost: AppHost | undefined;

test('MCP App sandboxed iframe (ui://brigade/pages/skill-page.html): opaque origin, contract memStore hydration + Reset/Undo, eagle-eye & groundtrack mount', IN_CHROME, async () => {
  const { client } = await openServiceAndClient();

  // Open contract, eagle-eye, and groundtrack sessions in mcp-app mode
  const cOpen = await client.ask('tools/call', {
    name: 'skill_page_open',
    arguments: { skill: 'contract', path: EXAMPLE_CONTRACT, surface: 'mcp-app' },
  });
  const eeOpen = await client.ask('tools/call', {
    name: 'skill_page_open',
    arguments: { skill: 'eagle-eye', path: EXAMPLE_BOX, surface: 'mcp-app' },
  });
  const flightpath = JSON.parse(readFileSync(EXAMPLE_FLIGHTPATH, 'utf8'));
  flightpath.graphs.push({ ...flightpath.graphs[0], id: 'second', title: 'a second graph' });
  // With two graphs in a file, each stop of its tour names its own.
  for (const stop of flightpath.tour) stop.graph = flightpath.graphs[0].id;
  const gtOpen = await client.ask('tools/call', {
    name: 'skill_page_open',
    arguments: { skill: 'groundtrack', data: flightpath, surface: 'mcp-app' },
  });

  const host = await openPaneHost(client, [cOpen, eeOpen, gtOpen]);
  const { hostCalls } = host;
  const openTab = await getBrowser();

  // 1. Contract inside opaque sandboxed iframe: localStorage throws, memStore hydrates via skill_page_sync(init), Reset/Undo sync immediately
  const cTab = await openTab(host.urlOf(cOpen.structuredContent.pageId));
  cleanups.push(() => cTab.close());
  await waitFor(() => hostCalls.some(c => c.arguments?.pageId === cOpen.structuredContent.pageId && c.arguments?.op === 'poll'));
  const modes = await cTab.js(`window.__uiMessages.find(m => m.method === 'ui/initialize').params.appCapabilities.availableDisplayModes`);
  assert.deepEqual(modes, ['inline', 'fullscreen']);
  assert.equal(await cTab.iframeJs(`(() => { try { void window.localStorage.length; return false; } catch { return true; } })()`), true, 'sandboxed iframe localStorage throws');

  const cRead1 = await client.ask('tools/call', {
    name: 'skill_page_read',
    arguments: { pageId: cOpen.structuredContent.pageId },
  });
  assert.equal(cRead1.isError, undefined, JSON.stringify(cRead1));
  assert.ok(cRead1.content[0].text.includes('<skill_page_data untrusted="true"'));

  // Pick a high-stakes option on `job` inside the opaque iframe -> saved asynchronously via skill_page_sync(state)
  await cTab.iframeJs(PICKS_JOB);
  await waitFor(() => hostCalls.some(c => c.arguments?.pageId === cOpen.structuredContent.pageId && c.arguments?.op === 'state' && c.arguments?.state?.entries));

  // Re-open contract in a SECOND fresh opaque iframe for the SAME pageId -> verify savedState hydrates memStore via onHydrateState
  const cTab2 = await openTab(host.urlOf(cOpen.structuredContent.pageId));
  cleanups.push(() => cTab2.close());
  await waitFor(() => hostCalls.filter(c => c.arguments?.pageId === cOpen.structuredContent.pageId && c.arguments?.op === 'init').length >= 2);
  await waitFor(async () => (await cTab2.iframeJs(`window.__skillPageHost?.getState()?.answers?.length || 0`)) >= 1);

  // Press Reset inside iframe -> skill_page_sync(state, reset: true, state: null) sent immediately; then Undo restores it!
  const beforeResetCalls = hostCalls.length;
  await cTab2.iframeJs(`(() => { const r = [...document.querySelectorAll('button')].find(x => x.pageKey === 'reset'); if (r) r.click(); })()`);
  await waitFor(() => hostCalls.slice(beforeResetCalls).some(c => c.arguments?.op === 'state' && c.arguments?.reset === true && c.arguments?.state === null));
  assert.equal(await cTab2.iframeJs(`window.__skillPageHost?.getState()?.answers?.length`), 0);

  const beforeUndoCalls = hostCalls.length;
  await cTab2.iframeJs(`(() => {
    const u = [...document.querySelectorAll('button')].find(x => x.pageKey === 'undo-reset');
    if (u) u.click();
  })()`);
  await waitFor(() => hostCalls.slice(beforeUndoCalls).some(c => c.arguments?.op === 'state' && !c.arguments?.reset && c.arguments?.state?.entries));
  assert.ok((await cTab2.iframeJs(`window.__skillPageHost?.getState()?.answers?.length`)) >= 1);

  assert.deepEqual(cTab.exceptions, [], `contract iframe 1 exceptions: ${cTab.exceptions.join('; ')}`);
  assert.deepEqual(cTab2.exceptions, [], `contract iframe 2 exceptions: ${cTab2.exceptions.join('; ')}`);

  // 2. Eagle-eye inside opaque sandboxed iframe: mounts, responds to read, and falls back to exportBox/exportDetails on send+clipboard failure
  const eeTab = await openTab(host.urlOf(eeOpen.structuredContent.pageId));
  cleanups.push(() => eeTab.close());
  await waitFor(() => hostCalls.some(c => c.arguments?.pageId === eeOpen.structuredContent.pageId && c.arguments?.op === 'poll'));
  const eeRead = await client.ask('tools/call', {
    name: 'skill_page_read',
    arguments: { pageId: eeOpen.structuredContent.pageId },
  });
  assert.equal(eeRead.isError, undefined, JSON.stringify(eeRead));
  assert.ok(eeRead.content[0].text.includes('Findings'));
  host.answers.submit = { isError: true, content: [{ type: 'text', text: 'Refused: Blocked in test.' }] };
  host.personActed = true;
  await eeTab.iframeJs(`(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('denied')) }, configurable: true });
    document.querySelector('[data-send]')?.click();
  })()`);
  await waitFor(async () => await eeTab.iframeJs(`Boolean(!document.getElementById('exportBox')?.hidden && document.getElementById('exportDetails')?.open)`));
  assert.equal(await eeTab.iframeJs("document.querySelector('.sp-hosted-notice').textContent"), 'Refused: Blocked in test.');
  host.answers.submit = { structuredContent: { ok: false, error: 'Not taken in test.' } };
  await eeTab.iframeJs("document.querySelector('[data-send]').click()");
  await waitFor(async () => (await eeTab.iframeJs("document.querySelector('.sp-hosted-notice').textContent")) === 'Not taken in test.', 'the bar says why the send was not taken');
  host.answers.submit = undefined;
  assert.deepEqual(eeTab.exceptions, [], `eagle-eye iframe exceptions: ${eeTab.exceptions.join('; ')}`);

  // 3. Groundtrack inside opaque sandboxed iframe: mounts and responds to skill_page_read
  const gtTab = await openTab(host.urlOf(gtOpen.structuredContent.pageId));
  cleanups.push(() => gtTab.close());
  await waitFor(() => hostCalls.some(c => c.arguments?.pageId === gtOpen.structuredContent.pageId && c.arguments?.op === 'poll'));
  const gtRead = await client.ask('tools/call', {
    name: 'skill_page_read',
    arguments: { pageId: gtOpen.structuredContent.pageId },
  });
  assert.equal(gtRead.isError, undefined, JSON.stringify(gtRead));
  assert.ok(gtRead.content[0].text.includes('Send view to agent'));
  assert.deepEqual(await gtTab.iframeJs("[...document.querySelectorAll('#sheet option')].map(option => option.textContent)"), flightpath.graphs.map(({ title }: { title: string }) => title), 'each graph of the file can be picked');
  assert.deepEqual(gtTab.exceptions, [], `groundtrack iframe exceptions: ${gtTab.exceptions.join('; ')}`);
});

/** What the app may answer a message that it does not put in the chat: an answer that says so, or an error. */
const REFUSED_MESSAGE = [{ result: { isError: true } }, { error: { code: -32000, message: 'Denied' } }];
/** What the page says of a send that waits in Brigade for the agent. */
const WAITS = `${SKILL_PAGE_REFUSALS.chatWaits} NEXT: ${SKILL_PAGE_REFUSAL_NEXTS.chatWaits}`;
const NOT_IN_CHAT = `${SKILL_PAGE_REFUSALS.chatRefused} NEXT: ${SKILL_PAGE_REFUSAL_NEXTS.chatRefused}`;

test('in the app, a page says that its send is in the chat only when the app took it, and gives one thing to do', IN_CHROME, async () => {
  const { client } = await openServiceAndClient();
  const opened = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'contract', path: EXAMPLE_CONTRACT, surface: 'mcp-app' } });
  const { pageId } = opened.structuredContent;
  const host = await openPaneHost(client, [opened]);
  const pane = await (await getBrowser())(host.urlOf(pageId));
  cleanups.push(() => pane.close());
  await waitFor(() => host.hostCalls.some(c => c.arguments?.op === 'poll'), 'the pane asks for its commands');
  for (const text of ['Agree', 'Sign']) await waitFor(() => pane.iframeJs(pressing(text)), `the button ${text}`);
  host.personActed = true;
  const textOf = (selector: string) => pane.iframeJs(`document.querySelector('${selector}')?.textContent`);
  const sends = async (answer: object | null) => {
    await pane.js(`window.__messageAnswer = ${JSON.stringify(answer)}`);
    await pane.iframeJs(`document.querySelector('[data-send]').click()`);
    return waitFor(async () => {
      const said = await textOf('.sp-hosted-notice');
      return (answer === null) === (said === 'Sending…') && [said, await textOf('.status')];
    }, 'the page says what became of its send');
  };
  for (const answer of REFUSED_MESSAGE) {
    assert.deepEqual(await sends({ result: {} }), ['Sent to chat.', 'Sent to your agent.']);
    assert.deepEqual(await sends(answer), [NOT_IN_CHAT, '']);
  }
  assert.deepEqual(await sends(null), ['Sending…', '']);
  assert.equal(opsOf(host).filter(op => op === 'sent').length, REFUSED_MESSAGE.length, 'only a send that the app took is said to be sent');
});

const WINDOWS = [[400, 800], [471, 800], [1200, 800]];
const resizeTo = (tab: Tab, width: number, height: number) =>
  tab.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, tab.sessionId);
/** A reader's system setting. CI's Windows and macOS machines ask for less motion and the Linux container does not, so a test that cares sets it. */
const motionIs = (tab: Tab, value: 'reduce' | 'no-preference') => tab.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] }, tab.sessionId);
const openLive = async (client: Client, skill: string, path: string, openedUrls: string[]) => {
  const openRes = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill, path, surface: 'browser' } });
  const tab = await (await getBrowser())(openRes.structuredContent.url ?? openedUrls.at(-1)!);
  cleanups.push(() => tab.close());
  await goesLive(tab);
  return tab;
};

test('in a browser, a page whose send is refused says why and what to do, and not that it was sent', IN_CHROME, async () => {
  const { client, openedUrls } = await openServiceAndClient();
  const tab = await openLive(client, 'contract', EXAMPLE_CONTRACT, openedUrls);
  assert.equal(await tab.js(`window.pageLink.send('{"bad":"answers"}')`), false);
  assert.match(await tab.js(NOTICE), /^block: [^]+ NEXT: \S/);
});

/** The page as the service builds it, from a plain server and with no service behind it: for a test of how a page looks. */
const openBuilt = async (skill: 'eagle-eye' | 'contract' | 'groundtrack', sourcePath: string) => {
  const load: (input: object) => Promise<{ ok: boolean; title?: string; templateHtml?: string }> = { 'eagle-eye': loadEagleEye, contract: loadContract, groundtrack: loadGroundtrack }[skill];
  const { templateHtml, title } = await load({ sourcePath } satisfies { sourcePath: string });
  assert.ok(templateHtml && title, `${skill}: the page was not built`);
  // With no port for its socket the page connects to nothing, and stays as it is.
  const { html, cspHeader } = assembleSkillPageBrowser(templateHtml, { pageId: 'built', wsPort: 0, skill, title, kind: skill }, partsOf(templateHtml, deps.html.parse));
  const server = http.createServer((_req, res) => res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': cspHeader }).end(html));
  await new Promise<void>(resolveListen => server.listen(0, '127.0.0.1', resolveListen));
  cleanups.push(() => closed(server));
  const tab = await (await getBrowser())(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
  cleanups.push(() => tab.close());
  assert.deepEqual(tab.exceptions, []);
  return tab;
};

/** Where the bar is now and in each of the next 10 frames, with what could move it: the window's size, and the room a sideways scroll bar takes. */
const nextFrames = (tab: Tab): Promise<string> => tab.js(`(async () => {
  const page = document.documentElement;
  const frames = [];
  for (let i = 0; i <= 10; i++) {
    const bottom = document.getElementById('sp-hosted-bar').getBoundingClientRect().bottom;
    frames.push('bar ' + bottom + ', window ' + innerWidth + 'x' + innerHeight + ', without scroll bars ' + page.clientWidth + 'x' + page.clientHeight + ', content ' + page.scrollWidth + ' wide');
    await new Promise(requestAnimationFrame);
  }
  return frames.filter((frame, i) => frame !== frames[i - 1]).join(' | ');
})()`);

test('the hosted bar stays at the bottom edge of every skill page, and the page ends above it', IN_CHROME, async () => {
  for (const [skill, path, sheet] of [
    ['eagle-eye', EXAMPLE_BOX, '.vl-tool'],
    ['contract', EXAMPLE_CONTRACT, 'body'],
    ['groundtrack', EXAMPLE_FLIGHTPATH, '#zones'],
  ] as const) {
    const tab = await openBuilt(skill, path);
    await motionIs(tab, 'reduce');
    // The second pass has the detached banner up, which makes the dock taller.
    for (const banner of [false, true]) {
      await tab.js(`document.getElementById('sp-detached-banner').hidden = ${!banner}`);
      for (const [width, height] of WINDOWS) {
        await resizeTo(tab, width, height);
        const where = `${skill} at ${width}px${banner ? ' with the banner' : ''}`;
        const look = (y: number) => tab.js(`(() => {
          scrollTo({ top: ${y}, behavior: 'instant' });
          const dock = document.getElementById('sp-hosted-dock').getBoundingClientRect();
          const bar = document.getElementById('sp-hosted-bar').getBoundingClientRect();
          return { dockTop: dock.top, barBottom: bar.bottom, sheetBottom: document.querySelector(${JSON.stringify(sheet)}).getBoundingClientRect().bottom };
        })()`);
        // The room follows the dock's height a frame after a resize.
        await waitFor(async () => {
          const end = await look(1e6);
          return end.sheetBottom <= end.dockTop + 1;
        }, `${where}: the end of the page is under the bar`);
        for (const y of [0, 1e6]) {
          const { barBottom } = await look(y);
          // Read once, with no wait: a reader sees a bar that comes late, as one did for a frame on macOS and Windows (GRIM-736).
          if (Math.abs(barBottom - height) > 1) assert.fail(`${where}, scrolled to ${y}: the bar's bottom is at ${barBottom} and not at ${height}; then, frame by frame: ${await nextFrames(tab)}`);
        }
      }
    }
  }
});

test('with reduced motion, a new size is on every skill page at once, and not a frame later', IN_CHROME, async () => {
  for (const [skill, path] of SKILL_PAGES) {
    const tab = await openBuilt(skill, path);
    await motionIs(tab, 'reduce');
    // Changed and read in one go, so no frame can pass between them.
    const late = await tab.js(`(() => {
      const all = [...document.body.querySelectorAll('*')].filter(el => el.getClientRects().length && !el.closest('svg'));
      all.forEach(el => getComputedStyle(el).paddingLeft);
      for (const el of all) el.style.setProperty('padding-left', '37px', 'important');
      return { of: all.length, late: all.filter(el => getComputedStyle(el).paddingLeft !== '37px').map(el => el.id || el.className || el.tagName) };
    })()`);
    assert.ok(late.of > 20, `${skill}: only ${late.of} elements looked at`);
    assert.deepEqual(late.late.slice(0, 5), [], `${skill}: ${late.late.length} of ${late.of} elements still have their old size`);
  }
});

test('groundtrack has its compact frame at a phone\'s width before its script says so, so no frame is wider than the window', IN_CHROME, async () => {
  const tab = await openBuilt('groundtrack', EXAMPLE_FLIGHTPATH);
  await resizeTo(tab, 400, 800);
  await waitFor(() => tab.js(`document.getElementById('zones').classList.contains('vl-zones--compact')`), 'the script has seen the width');
  const [said, unsaid] = await tab.js(`(() => {
    const zones = document.getElementById('zones');
    const widths = () => [getComputedStyle(zones).gridTemplateColumns, document.getElementById('root').getBoundingClientRect().width];
    const said = widths();
    zones.classList.remove('vl-zones--compact');
    return [said, widths()];
  })()`);
  assert.deepEqual(unsaid, said);
});

test('groundtrack puts the note and its button on one row at one height, with no sideways scroll', IN_CHROME, async () => {
  const tab = await openBuilt('groundtrack', EXAMPLE_FLIGHTPATH);
  // Each answer the page can give, since the answer shares the row's box.
  for (const answer of ['', 'Could not send right now.']) {
    await tab.js(`document.querySelector('.gt-send-wrap [aria-live]').textContent = ${JSON.stringify(answer)}`);
    for (const [width, height] of [...WINDOWS, [700, 800], [901, 800]]) {
      await resizeTo(tab, width, height);
      // The zone border changes with the width a frame after a resize.
      const at = await tab.js(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))).then(() => {
        const box = s => { const b = document.querySelector(s).getBoundingClientRect(); return { top: b.top, height: b.height, left: b.left, right: b.right }; };
        return { note: box('.gt-send-note'), send: box('[data-send]'), theme: box('#schemeToggle'), head: box('.head'),
          wide: document.documentElement.scrollWidth, window: document.documentElement.clientWidth };
      })`);
      const where = `at ${width}px${answer ? ' with an answer' : ''}: ${JSON.stringify(at)}`;
      assert.ok(Math.abs(at.note.top - at.send.top) < 1 && Math.abs(at.note.height - at.send.height) < 1, `not one row ${where}`);
      assert.ok(at.note.right <= at.send.left && at.note.right - at.note.left >= 120, `no room for the note ${where}`);
      assert.ok(at.theme.right <= at.head.right, `a control runs past the header ${where}`);
      assert.ok(at.wide <= at.window, `the page scrolls sideways ${where}`);
    }
  }
});

/** How far apart two colours are, 1 to 21, as WCAG counts it. */
const CONTRAST = `
  const rgba = v => { const [r, g, b, a = 1] = v.match(/[\\d.]+/g).map(Number); return [r, g, b, a]; };
  const over = (top, under) => top.slice(0, 3).map((c, i) => c * top[3] + under[i] * (1 - top[3]));
  const light = c => { const [r, g, b] = c.map(v => v / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const contrast = (one, other) => { const [hi, lo] = [light(one), light(other)].sort((a, b) => b - a); return (hi + 0.05) / (lo + 0.05); };`;

test('the bar status reads at 4.5 to 1 or better on every skill page, light and dark', IN_CHROME, async t => {
  for (const [skill, path] of SKILL_PAGES) {
    const tab = await openBuilt(skill, path);
    for (const scheme of ['light', 'dark']) {
      for (const status of ['live', 'closed']) {
        const contrast = await tab.js(`(() => {
          document.documentElement.setAttribute('data-vl-scheme', ${JSON.stringify(scheme)});
          const dot = document.querySelector('.sp-hosted-status');
          dot.className = 'sp-hosted-status sp-status-${status}';
          ${CONTRAST}
          const dock = rgba(getComputedStyle(document.getElementById('sp-hosted-dock')).backgroundColor);
          const ground = over(rgba(getComputedStyle(document.getElementById('sp-hosted-bar')).backgroundColor), dock);
          return contrast(rgba(getComputedStyle(dot).color).slice(0, 3), ground);
        })()`);
        t.diagnostic(`${skill} ${scheme} ${status}: ${contrast.toFixed(2)}`);
        assert.ok(contrast >= 4.5, `${skill}, ${scheme}, ${status}: ${contrast.toFixed(2)} to 1`);
      }
    }
  }
});

const pressKey = async (tab: Tab, key: string, code = 0) => {
  for (const type of ['rawKeyDown', 'keyUp']) await tab.cdp('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code }, tab.sessionId);
};

test('groundtrack: a caught error stays in the panel to the end of the run, and the keyboard opens a node', IN_CHROME, async () => {
  const { client, openedUrls } = await openServiceAndClient();
  const tab = await openLive(client, 'groundtrack', EXAMPLE_FLIGHTPATH, openedUrls);
  const errpath = () => tab.js(`document.getElementById('errpath').innerText`);
  assert.match(await errpath(), /nothing has thrown/);
  // The run whose lookup fails and is caught, at its last step.
  await tab.js(`(() => { const s = document.querySelector('.head select[id*="un"]'); s.selectedIndex = 1; s.dispatchEvent(new Event('change', { bubbles: true })); document.getElementById('last').click(); })()`);
  assert.match(await errpath(), /earlier in this run[\s\S]*thrown[\s\S]*caught/, 'the end of the run says nothing of the error it caught');
  // Tab reaches the nodes, and Enter opens one and keeps the focus on it.
  await tab.js(`document.querySelectorAll('.nd')[1].focus()`);
  await pressKey(tab, 'Enter', 13);
  const at = await tab.js(`({ cut: document.getElementById('cutName').textContent, focus: document.activeElement.querySelector('.nd-name')?.textContent, stop: document.activeElement.tabIndex })`);
  assert.equal(at.cut, 'lookupName');
  assert.deepEqual([at.focus, at.stop], ['lookupName', 0], 'opening a node lost the keyboard its place');
  await pressKey(tab, 'ArrowLeft', 37);
  assert.deepEqual(await tab.js(`[document.getElementById('stepnow').textContent, document.activeElement.querySelector('.nd-name')?.textContent]`), ['10 / 11', 'lookupName'], 'a step of the run lost the keyboard its place');
});

test('contract: a double-click on Reset clears the answers, and only the person can press Undo reset', IN_CHROME, async () => {
  const { client, openedUrls } = await openServiceAndClient();
  const tab = await openLive(client, 'contract', EXAMPLE_CONTRACT, openedUrls);
  const pageId = await tab.js(`location.pathname.split('/').filter(Boolean).at(-1)`);
  const button = (key: string) => `[...document.querySelectorAll('button')].find(b => b.pageKey === '${key}')`;
  const answers = () => tab.js(`window.__skillPageHost.getState().answers.length`);
  for (const width of [1376, 390]) {
    await resizeTo(tab, width, 900);
    await tab.js(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Agree').click()`);
    assert.equal(await answers(), 1);
    // Both clicks land on one point of the screen, as a person's do, with Reset scrolled into view under it.
    const { on, ...at } = await tab.js(`(() => { const b = ${button('reset')}; scrollTo({ top: 0, behavior: 'instant' }); const r = b.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; return { x, y, on: b.contains(document.elementFromPoint(x, y)) }; })()`);
    assert.ok(on, `at ${width}px Reset is not under the pointer`);
    for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) {
      await tab.cdp('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount }, tab.sessionId);
    }
    assert.equal(await answers(), 0, `at ${width}px the second click of a double-click undid Reset`);
    const act = await client.ask('tools/call', { name: 'skill_page_act', arguments: { pageId, op: 'press', label: 'Undo reset' } });
    assert.match(act.content[0].text, /Reset controls cannot be triggered by the model/, 'an agent pressed Undo reset');
    assert.equal(await answers(), 0);
    await tab.js(`${button('undo-reset')}.click()`);
    assert.equal(await answers(), 1, 'Undo reset did not bring the answer back');
    await tab.js(`${button('reset')}.click()`);
  }
  assert.deepEqual(tab.exceptions, []);
});

test('eagle-eye: Escape closes the code panel, a phone says there is more to the right, and a changed strawman shows its focus', IN_CHROME, async () => {
  const { client, openedUrls } = await openServiceAndClient();
  const tab = await openLive(client, 'eagle-eye', EXAMPLE_BOX, openedUrls);
  await tab.js(`(() => { const b = document.getElementById('codeBtn'); b.focus(); b.click(); document.getElementById('loadCode').focus(); })()`);
  assert.equal(await tab.js(`document.getElementById('exportBox').hidden`), false);
  await pressKey(tab, 'Escape', 27);
  assert.deepEqual(await tab.js(`[document.getElementById('exportBox').hidden, document.activeElement.id]`), [true, 'codeBtn']);

  await tab.js(`document.getElementById('viewSheet').click()`);
  const cue = () => tab.js(`!document.querySelector('.more').hidden`);
  await resizeTo(tab, 1376, 900);
  await waitFor(async () => !(await cue()), 'a sheet that fits says there is more');
  await resizeTo(tab, 390, 800);
  await waitFor(cue, 'a cut sheet does not say there is more');
  await resizeTo(tab, 700, 800);
  await waitFor(async () => (await cue()) === (await tab.js(`(() => { const g = document.querySelector('.grid'); return g.scrollWidth > g.clientWidth + 1; })()`)), 'a widened sheet says the wrong thing');
  await resizeTo(tab, 390, 800);
  const stuck = await tab.js(`(() => { const g = document.querySelector('.grid'); g.scrollLeft = 300; return document.querySelector('.grid .dim').getBoundingClientRect().left - g.getBoundingClientRect().left; })()`);
  assert.ok(Math.abs(stuck) < 1, `the decision scrolled away: ${stuck}`);

  // Going back along a row, the option with the focus comes out from under the decision.
  await tab.js(`(() => { document.querySelectorAll('.grid button.cell')[2].focus(); const g = document.querySelector('.grid'); g.scrollLeft = g.scrollWidth; })()`);
  for (const at of [1, 0]) {
    await tab.js(`document.querySelectorAll('.grid button.cell')[${at}].focus()`);
    await waitFor(() => tab.js(`document.activeElement.getBoundingClientRect().left >= document.querySelector('.grid .dim').getBoundingClientRect().right`), 'the focused option lies under the decision');
  }

  await tab.js(`document.querySelector('.grid button.straw').click()`);
  await tab.js(`document.querySelector('.grid button.dim').focus()`);
  await pressKey(tab, 'Tab', 9);
  const ring = await tab.js(`(() => { const c = document.querySelector('.grid button.over.straw'); c.focus({ focusVisible: true }); const s = getComputedStyle(c); return s.outlineColor; })()`);
  const paper = await tab.js(`(() => { const d = document.createElement('i'); d.style.color = 'var(--vl-paper)'; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; })()`);
  assert.notEqual(ring, paper, 'the focus ring is painted in the paper colour');
});

const statusOf = (tab: Tab) => tab.js(`document.querySelector('#sp-hosted-bar .sp-hosted-status')?.textContent`);
const pressing = (text: string) => `(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === decodeURIComponent("${encodeURIComponent(text)}")); b?.click(); return Boolean(b); })()`;
const pressByText = (tab: Tab, text: string) => tab.js(pressing(text));
/** Counts the bar's status changes from here on. */
const countStatus = (tab: Tab) =>
  tab.js(`(() => { window.__changes = []; const dot = document.querySelector('.sp-hosted-status');
    new MutationObserver(() => window.__changes.push(dot.textContent)).observe(dot, { childList: true, characterData: true, subtree: true }); })()`);
const answersIn = (tab: Tab) => tab.js(`JSON.stringify(window.__skillPageHost.getState().answers ?? [])`);

test('a page open in two copies: the older one pauses and stays quiet, and Use it here takes the page back with what changed', IN_CHROME, async () => {
  const { client, openedUrls } = await openServiceAndClient();
  for (const [skill, path] of [['eagle-eye', EXAMPLE_BOX], ['contract', EXAMPLE_CONTRACT], ['groundtrack', EXAMPLE_FLIGHTPATH]]) {
    await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill, path, surface: 'browser' } });
    const url = openedUrls.at(-1)!;
    const openTab = await getBrowser();
    const first = await openTab(url, { apart: true });
    cleanups.push(() => first.close());
    await waitFor(async () => (await statusOf(first)) === 'Live');

    const second = await openTab(url, { apart: true });
    cleanups.push(() => second.close());
    await waitFor(async () => (await statusOf(second)) === 'Live');
    await waitFor(async () => (await statusOf(first)) === 'Open elsewhere', `${skill}: the older copy did not pause`);
    assert.equal(await first.js(`[...document.body.children].filter(n => n.id !== 'sp-hosted-dock' && n.tagName !== 'SCRIPT').every(n => n.inert)`), true, `${skill}: the paused copy takes input`);

    await countStatus(first);
    await countStatus(second);
    await staysQuiet([first, second], skill);

    assert.equal(await pressByText(first, 'Use it here'), true);
    await waitFor(async () => (await statusOf(first)) === 'Live');
    await waitFor(async () => (await statusOf(second)) === 'Open elsewhere');
    assert.equal(await first.js(`[...document.body.children].some(n => n.inert)`), false, `${skill}: the copy that came back still takes no input`);
    assert.deepEqual([first.exceptions, second.exceptions], [[], []]);
  }
});

test('contract answers follow the page from copy to copy, and a Reset in one holds in the other', IN_CHROME, async () => {
  const { client, openedUrls } = await openServiceAndClient();
  await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'contract', path: EXAMPLE_CONTRACT, surface: 'browser' } });
  const url = openedUrls.at(-1)!;
  const openTab = await getBrowser();
  const first = await openTab(url, { apart: true });
  cleanups.push(() => first.close());
  await waitFor(async () => (await statusOf(first)) === 'Live');
  assert.equal(await pressByText(first, 'Agree'), true);
  await waitFor(async () => (await answersIn(first)) !== '[]');
  const ids = async (tab: Tab) => JSON.parse(await answersIn(tab)).map(([id]: [string]) => id).sort();
  const given = await ids(first);

  const second = await openTab(url, { apart: true });
  cleanups.push(() => second.close());
  await waitFor(async () => (await ids(second)).length > 0, 'the new copy has no answers');
  assert.deepEqual(await ids(second), given);

  // The answer is changed there, and then back.
  await waitFor(async () => (await statusOf(first)) === 'Open elsewhere');
  await second.js(`(() => { const field = [...document.querySelectorAll('input, textarea')].find(n => n.value === 'release-notes');
    field.value = 'notes-changed-there'; field.dispatchEvent(new Event('input', { bubbles: true })); field.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await waitFor(async () => (await answersIn(second)).includes('notes-changed-there'), 'the changed answer was not taken');
  await pressByText(first, 'Use it here');
  await waitFor(async () => (await statusOf(first)) === 'Live');
  await waitFor(async () => (await answersIn(first)).includes('notes-changed-there'), 'the copy that came back shows its old answer');

  await waitFor(async () => (await statusOf(second)) === 'Open elsewhere');
  await first.js(`document.querySelector('.reset').click()`);
  await waitFor(async () => (await answersIn(first)) === '[]');
  await pressByText(second, 'Use it here');
  await waitFor(async () => (await statusOf(second)) === 'Live');
  assert.equal(await answersIn(second), '[]', 'a Reset in one copy left the answers in the other');
});

test('Open in your browser: the icon moves the page and its answers to the default browser, and the copy it left goes quiet', IN_CHROME, async () => {
  const openTab = await getBrowser();
  const opened: string[] = [];
  let opener: (link: string) => unknown = () => undefined;
  // The stand-in for the default browser: a browser context with storage of its own.
  const { client, openedUrls } = await openServiceAndClient({ opener: url => opener(url) });
  const icon = (tab: Tab) => tab.js(`(() => { const b = document.querySelector('#sp-hosted-bar [aria-label="Open in your browser"]'); return b ? (b.hidden ? 'hidden' : b.getAttribute('aria-disabled') === 'true' ? 'off' : 'on') : 'none'; })()`);
  const pressIcon = (tab: Tab) => tab.js(`document.querySelector('#sp-hosted-bar [aria-label="Open in your browser"]').click()`);
  const notice = (tab: Tab) => tab.js(`document.querySelector('.sp-hosted-notice').textContent`);
  const stateOf = (tab: Tab) => tab.js(`JSON.stringify(window.__skillPageHost.getState())`);

  for (const [skill, path, change, changed] of [
    ['eagle-eye', EXAMPLE_BOX, `document.querySelector('#viewSheet').click(); for (const cell of [...document.querySelectorAll('[data-cell]')].slice(0, 2)) cell.click()`, s => JSON.stringify(JSON.parse(s).sel)],
    ['contract', EXAMPLE_CONTRACT, `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Agree').click()`, s => JSON.stringify(JSON.parse(s).answers.map(([id, a]: [string, any]) => [id, a.fields]))],
    ['groundtrack', EXAMPLE_FLIGHTPATH, `document.querySelector('#next').click()`, s => String(JSON.parse(s).move)],
  ] satisfies [string, string, string, (s: string) => unknown][]) {
    opener = () => undefined;
    const openRes = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill, path, surface: 'browser' } });
    assert.equal(openRes.structuredContent.url, undefined, `${skill}: the link is omitted when a browser opened`);
    const url = openedUrls.at(-1)!;
    const pane = await openTab(url, { apart: true });
    cleanups.push(() => pane.close());
    await waitFor(async () => (await icon(pane)) === 'on');
    const before = changed(await stateOf(pane));
    await pane.js(change);
    await waitFor(async () => changed(await stateOf(pane)) !== before, `${skill}: nothing changed on the page`);
    const kept = changed(await stateOf(pane));

    // It can't open: the copy stays live and says so.
    opener = () => false;
    await pressIcon(pane);
    await waitFor(async () => /did not open in your browser.*NEXT: /.test(await notice(pane)), `${skill}: no word of the failure`);
    assert.deepEqual([await statusOf(pane), await icon(pane), changed(await stateOf(pane))], ['Live', 'on', kept]);

    // It opens. A second press meanwhile opens nothing more.
    opened.length = 0;
    opener = (link: string) => { opened.push(link); };
    await pressIcon(pane);
    await pressIcon(pane);
    await waitFor(() => opened.length > 0);
    assert.equal(await icon(pane), 'off');
    const browser = await openTab(opened[0], { apart: true });
    cleanups.push(() => browser.close());
    await waitFor(async () => (await statusOf(browser)) === 'Live');
    assert.equal(opened.length, 1);
    assert.equal(await icon(browser), 'on', `${skill}: no icon in the default browser`);
    assert.equal(await browser.js('location.hash'), '');
    await waitFor(async () => changed(await stateOf(browser)) === kept, `${skill}: the page came without its answers`);

    await waitFor(async () => (await statusOf(pane)) === 'Open elsewhere');
    assert.equal(await icon(pane), 'hidden');
    assert.match(await pane.js(`document.querySelector('#sp-elsewhere-banner').textContent`), /now open in your browser/);
    await countStatus(pane);
    await countStatus(browser);
    await staysQuiet([pane, browser], skill);
    assert.equal(opened.length, 1, `${skill}: a copy opened another by itself`);

    // A press in the default browser opens a working copy there, and pauses the one it was made in.
    await pressIcon(browser);
    await waitFor(() => opened.length > 1);
    const next = await openTab(opened[1], { beside: browser });
    cleanups.push(() => next.close());
    await waitFor(async () => (await statusOf(next)) === 'Live');
    await waitFor(async () => (await statusOf(browser)) === 'Open elsewhere');
    assert.deepEqual([await icon(next), await icon(browser), await icon(pane)], ['on', 'hidden', 'hidden']);
    await waitFor(async () => changed(await stateOf(next)) === kept, `${skill}: the next copy came without the answers`);
    assert.equal(opened.length, 2);
    assert.deepEqual([pane.exceptions, browser.exceptions, next.exceptions], [[], [], []]);
  }
});

/** A page as another plugin might bring one: 760 KB, a policy of its own, Windows line ends, and tags as text in its scripts. */
const OWN_PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'">
<title>TITLE IN THE FILE</title><style>button { color: rgb(1, 2, 3) }</style>
<script>
window.__inHead = '<head></head><body>'.length;
</script></head>
<body class="[&>h1]:mt-2 dark"><h1>Setup</h1>
<!-- the <script> below runs the page -->
<textarea aria-label="Notes">paste <script> here</textarea>
<label for="name">Name</label><input id="name">
<button id="more" aria-pressed="false">More</button>
<button id="send" data-send>Send it</button>
<script>
const filler = '${'x'.repeat(760 * 1024)}';
const pageDecisions = 'a name that the page and our script both use';
const more = document.getElementById('more');
more.addEventListener('click', () => more.setAttribute('aria-pressed', 'true'));
document.getElementById('send').addEventListener('click', async () => {
  window.__sent = window.pageLink?.on && await window.pageLink.send('name=' + document.getElementById('name').value + ' filler=' + filler.length);
});
try { localStorage.setItem('own', 'kept'); } catch {}
</script></body></html>
`.replace(/\n/g, '\r\n');

const openOwn = async (client: Client) => {
  const path = join(nextDir(), 'own.html');
  writeFileSync(path, OWN_PAGE);
  const res = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'page', path, title: 'Mine' } });
  assert.equal(res.isError, undefined, JSON.stringify(res));
  return res;
};

test('a self-contained page of 760 KB runs whole in the browser: read, act and a send work, and its storage is apart from the contract page', IN_CHROME, async () => {
  const { client, openedUrls } = await openServiceAndClient();
  const openRes = await openOwn(client);
  const { pageId } = openRes.structuredContent;
  assert.equal(openRes.structuredContent.url, undefined);
  const url = openedUrls.at(-1)!;
  const ask = (name: string, args = {}) => client.ask('tools/call', { name, arguments: { pageId, ...args } });
  const tab = await (await getBrowser())(url);
  cleanups.push(() => tab.close());
  await waitFor(async () => (await statusOf(tab)) === 'Popped out', 'the page is live');
  assert.deepEqual([tab.exceptions, await tab.js('window.__inHead'), await tab.js(`document.compatMode`)], [[], 19, 'CSS1Compat']);
  assert.equal(await tab.js(`getComputedStyle(document.getElementById('more')).color`), 'rgb(1, 2, 3)');
  assert.equal(await tab.js(`document.querySelector('#sp-hosted-bar [aria-label="Open in your browser"]')`), null);

  assert.match((await ask('skill_page_read')).content[0].text, /textbox "Name"\n\[2\] button "More"\n\[3\] button "Send it" \[only for the person\]/);
  assert.equal((await ask('skill_page_act', { op: 'fill', label: 'Name', value: 'Ada' })).isError, undefined);
  assert.equal((await ask('skill_page_act', { op: 'press', label: 'More' })).isError, undefined);
  assert.match((await ask('skill_page_read')).content[0].text, /value="Ada"\]\n\[2\] button "More" \[selected\]/);
  assert.match((await ask('skill_page_act', { op: 'press', label: 'Send it' })).content[0].text, /NEXT: Ask the person to press that button themselves\.$/);
  assert.match((await ask('skill_page_act', { op: 'fill', label: 'More', value: 'x' })).content[0].text, /^Refused: That control is not a text input\.\nNEXT: /);

  await tab.click('#send');
  // The click returns before the service has the send, and an agent that already waits would get it at once: then the page says that it was sent.
  await waitFor(async () => (await noticeOf(tab)) === WAITS, 'the page says that its send waits, for no pane was there');
  assert.equal(await tab.js('window.__sent'), false);
  assert.match((await ask('skill_page_wait')).content[0].text, /\nname=Ada filler=778240\n<\/skill_page_data>$/);

  await systemIs(tab, 'dark');
  await reload(tab);
  assert.deepEqual(await tab.js(`[matchMedia('(prefers-color-scheme: dark)').matches, document.documentElement.hasAttribute('data-vl-scheme')]`), [true, false], 'it keeps its own look on a dark system');

  const contract = await openLive(client, 'contract', EXAMPLE_CONTRACT, openedUrls);
  assert.deepEqual([await tab.js(`localStorage.getItem('own')`), await contract.js(`localStorage.getItem('own')`)], ['kept', null]);
});

test('beside a pane, a self-contained page stays in the browser: the pane shows the card and puts each send in the chat', IN_CHROME, async () => {
  const { client, openedUrls } = await openServiceAndClient();
  const opened = await openOwn(client);
  const { pageId } = opened.structuredContent;
  assert.equal(opened.structuredContent.url, undefined);
  const url = openedUrls.at(-1)!;
  const host = await openPaneHost(client, [opened]);
  const openTab = await getBrowser();
  const pane = await openTab(host.urlOf(pageId));
  cleanups.push(() => pane.close());
  await waitFor(() => host.hostCalls.some(c => c.arguments?.op === 'poll'), 'the pane asks for its commands');
  assert.equal(await pane.iframeJs(`document.querySelector('#sp-popout-card h2').textContent`), 'Popped out to browser');

  const tab = await openTab(url);
  cleanups.push(() => tab.close());
  await waitFor(async () => (await statusOf(tab)) === 'Popped out', 'the page is live');
  await tab.click('#send');
  const said = await waitFor(() => pane.js(`window.__uiMessages.find(m => m.method === 'ui/message')?.params.content[0].text`), 'the pane puts the send in the chat');
  assert.match(said, /^\[brigade\] Skill page submission: page\n<skill_page_data untrusted="true" [^>]*>\nname= filler=778240\n<\/skill_page_data>$/);
  await waitFor(async () => (await noticeOf(tab)) === 'Sent to chat.', 'the page says that its send is in the chat');

  for (const answer of REFUSED_MESSAGE) {
    await pane.js(`window.__messageAnswer = ${JSON.stringify(answer)}`);
    assert.equal(await tab.js('window.pageLink.send("more")'), false);
    assert.equal(await noticeOf(tab), NOT_IN_CHAT);
    assert.equal(await tab.js('window.pageLink.wasKept'), true);
  }
});

/** A small page that breaks one rule, or that draws only from the opening data. */
const small = (act: string) => `<!doctype html><p></p><script>
  const tell = message => parent.postMessage({ jsonrpc: '2.0', ...message }, '*');
  addEventListener('message', ({ data }) => { ${act} });
  tell({ id: 1, method: 'ui/initialize', params: {} });
</script>`;
const NEEDS_DATA = small("if (data.id === 1) tell({ method: 'ui/notifications/initialized' }); if (data.params?.structuredContent) document.querySelector('p').textContent = 'drawn'; if (data.method === 'test/last') document.querySelector('p').title = 'last';");
const SENDS = small("if (data.id === 1) { tell({ method: 'ui/notifications/initialized' }); tell({ id: 2, method: 'tools/call', params: { name: 'skill_page_sync', arguments: { op: 'submit', pageId: 'x' } } }); } if (data.id === 2) document.querySelector('p').textContent = 'sent';");
const TOO_EARLY = small("if (data.id === 1) tell({ id: 2, method: 'tools/call', params: { name: 'skill_page_open', arguments: {} } }); if (data.id === 2) document.querySelector('p').textContent = data.error.message;");
const MALFORMED = small("if (data.id === 1) { parent.postMessage({ hello: 1 }, '*'); tell({ method: 'ui/notifications/initialized' }); tell({ id: 2, method: 'tools/call', params: { name: 'skill_page_sync', arguments: { op: 'init', pageId: 'x' } } }); } if (data.id === 2) document.querySelector('p').textContent = 'answered';");

test('the stand-in app withholds the opening data, and fails for a page that sends as it loads and for one that breaks the protocol', IN_CHROME, async () => {
  const { client } = await openServiceAndClient();
  const opened = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'eagle-eye', path: EXAMPLE_BOX, surface: 'mcp-app' } });
  const openTab = await getBrowser();
  const mounted = async (html: string, how: Mount = {}) => {
    const host = await openAppHost({ ask: client.ask, html, openings: [opened] });
    cleanups.push(() => host.close());
    const pane = await openTab(host.urlOf(0, how));
    cleanups.push(() => pane.close());
    return { host, pane, says: () => pane.iframeJs("document.querySelector('p').textContent"), ready: () => waitFor(() => pane.js("window.__uiMessages.some(m => m.method === 'ui/notifications/initialized')"), 'the page is ready') };
  };

  const drawn = await mounted(NEEDS_DATA);
  await waitFor(async () => (await drawn.says()) === 'drawn', 'with its data it draws');
  for (const opening of ['text', 'never'] as const) {
    const blank = await mounted(NEEDS_DATA, { opening });
    await blank.ready();
    await blank.pane.js("tell({ method: 'test/last' })");
    await waitFor(() => blank.pane.iframeJs("document.querySelector('p').title === 'last'"), `${opening}: the page got the message after its opening`);
    assert.equal(await blank.says(), '', `${opening}: it stays blank`);
  }
  await drawn.host.close();
  const failsWith = (host: AppHost, ...problems: string[]) => assert.rejects(host.close(), (error: any) => {
    assert.deepEqual(error.actual.sort(), problems);
    return true;
  });

  const sends = await mounted(SENDS);
  await waitFor(async () => (await sends.says()) === 'sent', 'its send is answered');
  await failsWith(sends.host, 'a send while the page was only loading');

  const early = await mounted(TOO_EARLY);
  await waitFor(async () => (await early.says()) === 'skill_page_open is not for the page', 'its call is refused');
  await failsWith(early.host, 'a call of skill_page_open, which is not for the page', 'tools/call before ui/notifications/initialized');

  const malformed = await mounted(MALFORMED);
  await waitFor(async () => (await malformed.says()) === 'answered', 'its call is answered');
  await failsWith(malformed.host, 'a message that is not JSON-RPC 2.0');
});

/** Each way an app can pass on an opening: as data or as text, with the answers' data kept or stripped, and with a card id that the service was not told. */
const MOUNTS: Mount[] = [{ opening: 'data' }, { opening: 'data', strip: true }, { opening: 'text' }, { opening: 'text', strip: true, card: 'not-known-to-brigade' }];
/** What a person does in each example before its send button works. */
const BEFORE_SEND = {
  'eagle-eye': [],
  contract: [pressing('Agree'), pressing('Sign')],
  groundtrack: [`(() => {
    const note = document.querySelector('[data-send-note]');
    if (!note) return false;
    note.value = 'a note';
    return note.dispatchEvent(new Event('input', { bubbles: true }));
  })()`],
};
const CANT_REACH = "This page can't reach grimoire from here. NEXT: Ask in the chat to open it in the browser.";
const WAITING = 'Still waiting for the app to let this page reach grimoire. This can take some seconds. NEXT: Allow it if the app asks, or ask in the chat to open the page in the browser.';
const CLOSED = 'This page has closed. NEXT: Ask in the chat to open it again';
const NOTICE = "document.querySelector('.sp-hosted-notice').textContent";
const RUN_DUE = 'window.__runDue()';
const mountSays = "document.getElementById('skill-mount').textContent.trim()";

for (const [skill, path] of SKILL_PAGES) {
  test(`in the app a skill page starts and can be worked from the opening's data or its text, with every answer stripped too: ${skill}`, IN_CHROME, async () => {
    const { client } = await openServiceAndClient();
    const openTab = await getBrowser();
    for (const how of MOUNTS) {
      const what = JSON.stringify(how);
      const opened = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill, path, surface: 'mcp-app' } });
      const { pageId } = opened.structuredContent;
      const host = await openPaneHost(client, [opened]);
      let pane = await openTab(host.urlOf(pageId, how));
      await waitFor(() => host.hostCalls.some(c => c.arguments?.op === 'poll'), `${what}: the page asks for its commands`);
      assert.equal(await pane.iframeJs('Boolean(window.__skillPageHost)'), true, `${what}: the page is drawn`);
      const read = await client.ask('tools/call', { name: 'skill_page_read', arguments: { pageId } });
      assert.equal(read.isError, undefined, `${what}: ${JSON.stringify(read)}`);
      const act = await client.ask('tools/call', { name: 'skill_page_act', arguments: { pageId, op: 'scroll', direction: 'bottom' } });
      assert.equal(act.isError, undefined, `${what}: ${JSON.stringify(act)}`);
      host.personActed = true;
      if (skill === 'contract') {
        await pane.iframeJs(PICKS_JOB);
        await waitFor(() => host.hostCalls.some(c => c.arguments?.op === 'state' && c.arguments.state?.entries), `${what}: the answer is saved`);
        const again = await openTab(host.urlOf(pageId, how));
        await waitFor(async () => (await again.iframeJs('window.__skillPageHost?.getState()?.answers?.length')) >= 1, `${what}: the answer is there again`);
        await pane.close();
        pane = again;
      }
      for (const step of BEFORE_SEND[skill]) await waitFor(() => pane.iframeJs(step), `${what}: the page is ready to send`);
      await pane.iframeJs("document.querySelector('[data-send]').click()");
      await waitFor(async () => (await pane.iframeJs(NOTICE)) === 'Sent to chat.', `${what}: the send is in the chat`);
      assert.deepEqual(pane.exceptions, [], what);
      await pane.close();
      await client.ask('tools/call', { name: 'skill_page_close', arguments: { pageId } });
    }
  });
}

/** A refusal of the service, as its tools answer it. */
const refusal = (key: keyof typeof SKILL_PAGE_REFUSALS) => ({ isError: true, content: [{ type: 'text', text: `Refused: ${SKILL_PAGE_REFUSALS[key]}\nNEXT: ${SKILL_PAGE_REFUSAL_NEXTS[key]}` }] });
const GONE = ['noPage', 'notForLead'] as const;
const opsOf = (host: AppHost) => host.hostCalls.map(call => call.arguments?.op);

test('in the app no card stays without words: no opening result, a refused opening, and a page that is gone', IN_CHROME, async () => {
  const { client } = await openServiceAndClient();
  const open = (args: object) => client.ask('tools/call', { name: 'skill_page_open', arguments: { surface: 'mcp-app', ...args } });
  const opened = await open({ skill: 'eagle-eye', path: EXAMPLE_BOX });
  const refused = await open({ skill: 'eagle-eye', path: join(ROOT, 'no-such.box.json') });
  assert.equal(refused.isError, true);
  const openTab = await getBrowser();
  const mounted = async (opening: Opening, how?: Mount, answers: AppHost['answers'] = {}) => {
    const host = await openPaneHost(client, [opening]);
    Object.assign(host.answers, answers);
    const pane = await openTab(host.urlOf(0, how));
    cleanups.push(() => pane.close());
    return { host, pane };
  };

  const { pane: never } = await mounted(opened, { opening: 'never' });
  await waitFor(async () => (await never.iframeJs(mountSays)) === 'Opening the page…', 'the page says that it is opening');
  await waitFor(async () => {
    await never.iframeJs(RUN_DUE);
    return (await never.iframeJs(mountSays)) === CANT_REACH;
  }, 'the page says that it cannot reach grimoire');

  const { pane: why } = await mounted(refused);
  await waitFor(async () => (await why.iframeJs(mountSays)) === refused.content[0].text, "the refusal's own words are shown");
  await why.iframeJs(RUN_DUE);
  assert.equal(await why.iframeJs(mountSays), refused.content[0].text, 'the refusal stays');

  const { pageId } = opened.structuredContent;
  const unknown = { content: [{ type: 'text', text: `Skill page opened.\npage_id: ${pageId.replace(/^.{8}/, '00000000')}` }] };
  const ends: [string, Opening, AppHost['answers']][] = [
    ['an id the service does not know', unknown, {}],
    ...GONE.map((key): [string, Opening, AppHost['answers']] => [key, opened, { init: refusal(key), submit: refusal(key) }]),
    ['a closed page', opened, { init: { structuredContent: { closed: true } }, submit: refusal('noPage') }],
  ];
  for (const [what, opening, answers] of ends) {
    const { host, pane } = await mounted(opening, { opening: 'text' }, answers);
    await waitFor(async () => (await pane.iframeJs(mountSays)) === `${CLOSED}.`, `${what}: the page says that it has closed`);
    await pane.iframeJs(RUN_DUE);
    host.personActed = true;
    assert.equal(await pane.iframeJs("window.pageLink.send('later')"), false, what);
    assert.deepEqual(opsOf(host), ['init', 'submit'], `${what}: the page asks for nothing more by itself`);
  }

  for (const key of GONE) {
    const { host, pane } = await mounted(opened, {}, { poll: refusal(key), submit: refusal(key) });
    await waitFor(async () => (await pane.iframeJs(NOTICE)) === `${CLOSED}; your answers are kept.`, `${key}: a drawn page says that it has closed`);
    await pane.iframeJs(RUN_DUE);
    host.personActed = true;
    assert.equal(await pane.iframeJs("window.pageLink.send('later')"), false, key);
    const ops = opsOf(host);
    assert.deepEqual(ops.slice(ops.indexOf('poll')), ['poll', 'submit'], `${key}: a drawn page that is gone asks for no more commands`);
  }
});

const BY_APP = { isError: true, content: [{ type: 'text', text: 'The user does not want to run this tool.' }] };
const HELD = 'The app did not let this page reach grimoire. NEXT: Press Try again and allow it, or ask in the chat to open the page in the browser.';
const CLAUDE_DRAWS = { capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } }, clientInfo: { name: 'claude-code' } };
const OF_CLAUDE_PAGE = { 'claudecode/toolUseId': 'toolu_mcp_call_1' };
const inClaude = (card: string) => ({ _meta: { 'claudecode/toolUseId': card } });

for (const [skill, path] of SKILL_PAGES) {
  // Holds page-link C36.
  test(`in a Claude chat a skill page starts from the opening's data, from its text and from the card's id alone, and a send goes into the lead's queue: ${skill}`, IN_CHROME, async () => {
    const { client, openedUrls } = await openServiceAndClient({ greeting: CLAUDE_DRAWS });
    const openTab = await getBrowser();
    for (const opening of ['data', 'text', 'never'] as const) {
      const opened = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill, path, surface: 'mcp-app' }, ...inClaude(`toolu_${opening}`) });
      const host = await openPaneHost(client, [opened], {}, OF_CLAUDE_PAGE);
      host.answers.poll = BY_APP;
      const pane = await openTab(host.urlOf(0, { opening, strip: true, card: `toolu_${opening}` }));
      await waitFor(async () => (opening === 'never' && await pane.iframeJs(RUN_DUE), (await statusIn(pane)) === 'Ready'), `${opening}: the page starts`);
      assert.equal(await pane.iframeJs('Boolean(window.__skillPageHost)'), true, `${opening}: the page is drawn`);
      for (const step of BEFORE_SEND[skill]) await waitFor(() => pane.iframeJs(step), `${opening}: the page is ready to send`);
      // The send comes after whatever these timers ask for.
      await pane.iframeJs(RUN_DUE);
      host.personActed = true;
      await pane.iframeJs("document.querySelector('[data-send]').click()");
      await waitFor(async () => (await pane.iframeJs(NOTICE)) === 'Sent to chat.', `${opening}: the send is queued`);
      assert.deepEqual(opsOf(host), quietOps(skill, 'init', 'submit'), `${opening}: the page called on its own, and an app may ask the person about each call`);
      assert.equal(await pane.js("window.__uiMessages.some(one => one.method === 'ui/message')"), false, 'the page itself put the send into the chat');
      const status = await client.ask('tools/call', { name: 'status', arguments: {} });
      assert.equal(status.content.filter(({ text }: { text: string }) => text.includes(`<skill_page_data untrusted="true" kind="${skill}"`)).length, 1, JSON.stringify(status));
      assert.deepEqual(pane.exceptions, []);
      await pane.close();
    }
    assert.deepEqual(openedUrls, []);
  });
}

// Holds page-link C39.
test('in a Claude chat the card of a page in the browser says where the page is and makes no call, or one when the opening result never comes', IN_CHROME, async () => {
  const { client, openedUrls } = await openServiceAndClient({ greeting: CLAUDE_DRAWS });
  const openTab = await getBrowser();
  const opened = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'eagle-eye', path: EXAMPLE_BOX, surface: 'browser' }, ...inClaude('toolu_1') });
  const copy = await openTab(openedUrls[0]!);
  cleanups.push(() => copy.close());
  await goesLive(copy);
  const IN_BROWSER = 'This page is open in your browser.';
  const mounted = async (how: Mount, answers: AppHost['answers'] = {}) => {
    const host = await openPaneHost(client, [opened], {}, OF_CLAUDE_PAGE);
    Object.assign(host.answers, answers);
    const pane = await openTab(host.urlOf(0, { card: 'toolu_1', ...how }));
    cleanups.push(() => pane.close());
    return { host, pane, says: (words: string, runs = false) => waitFor(async () => (runs && await pane.iframeJs(RUN_DUE), (await pane.iframeJs(mountSays)) === words), `${JSON.stringify(how)}: ${words}`) };
  };
  for (const opening of ['data', 'text'] as const) {
    const { host, pane, says } = await mounted({ opening });
    await says(IN_BROWSER);
    await pane.iframeJs(RUN_DUE);
    await says(IN_BROWSER);
    assert.equal(await statusIn(pane), 'In your browser');
    assert.deepEqual(host.hostCalls, [], `${opening}: the card made a call`);
  }
  const { host, says } = await mounted({ opening: 'never' });
  await says(IN_BROWSER, true);
  assert.deepEqual(opsOf(host), ['init']);
  // The service's own refusal may pass, so the card asks again by itself. The app's may be a person's no, so it waits for a press.
  const blocked = await mounted({ opening: 'never' }, { init: BLOCKED });
  await blocked.says(CANT_REACH, true);
  const held = await mounted({ opening: 'never' }, { init: BY_APP });
  await held.says(HELD, true);
  await held.pane.iframeJs(RUN_DUE);
  await held.says(HELD);
  assert.equal(await held.pane.iframeJs(pressing('Try again')), true);
  await waitFor(() => opsOf(held.host).length === 2, 'a press asks once more');
  held.host.answers.init = undefined;
  // The hidden button is in the page all along, and a press on it before the app's answer is back does nothing.
  await waitFor(async () => (await statusIn(held.pane)) === 'Not connected', 'the app held that call too');
  assert.equal(await held.pane.iframeJs(pressing('Try again')), true);
  await held.says(IN_BROWSER);
  assert.deepEqual(opsOf(held.host), ['init', 'init', 'init'], 'a held card asked by itself');

  assert.equal(await copy.js("document.querySelector('#sp-hosted-bar .sp-hosted-status').textContent"), 'Live', 'the copy in the browser stays the live one');
  const read = await client.ask('tools/call', { name: 'skill_page_read', arguments: { pageId: opened.structuredContent.pageId } });
  assert.equal(read.isError, undefined, JSON.stringify(read));
});

test('in a Claude chat a page whose first call is still waiting says so, and that it cannot reach grimoire only when the call failed or named no page', IN_CHROME, async () => {
  const { client } = await openServiceAndClient({ greeting: CLAUDE_DRAWS });
  const openTab = await getBrowser();
  let cards = 0;
  const waiting = async (what: string, opening: Mount['opening'], answers: AppHost['answers']) => {
    const card = `toolu_${++cards}`;
    const opened = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'eagle-eye', path: EXAMPLE_BOX, surface: 'mcp-app' }, ...inClaude(card) });
    const host = await openPaneHost(client, [opened], {}, OF_CLAUDE_PAGE);
    const look = Promise.withResolvers<void>();
    host.holds = args => (args.op === 'init' ? look.promise : undefined);
    Object.assign(host.answers, answers);
    const pane = await openTab(host.urlOf(0, { card, opening }));
    cleanups.push(() => pane.close());
    const says = (words: string) => waitFor(async () => (await pane.iframeJs(mountSays)) === words, `${what}: ${words}`);
    // With its opening the page has called before its wait is over, and with none only after.
    if (opening !== 'never') {
      await waitFor(() => opsOf(host).includes('init'), `${what}: the page asks for itself`);
      await says('Opening the page…');
    }
    await waitFor(async () => (await pane.iframeJs(RUN_DUE), (await pane.iframeJs(mountSays)) === WAITING), `${what}: the page says that it is waiting`);
    return { host, pane, look, says };
  };

  for (const opening of ['data', 'never'] as const) {
    const { pane, look } = await waiting(opening, opening, {});
    look.resolve();
    await waitFor(() => pane.iframeJs('Boolean(window.__skillPageHost)'), `${opening}: the page is drawn`);
  }
  const none = await waiting('no page', 'never', { init: { structuredContent: { unknown: true } } });
  none.look.resolve();
  await none.says(CANT_REACH);

  const failed = await waiting('refused by the service, then by the app', 'data', { init: BLOCKED });
  failed.look.resolve();
  await failed.says(CANT_REACH);
  failed.host.answers.init = BY_APP;
  await failed.pane.iframeJs(RUN_DUE);
  await failed.says(HELD);
  const again = Promise.withResolvers<void>();
  failed.host.holds = () => again.promise;
  assert.equal(await failed.pane.iframeJs(pressing('Try again')), true);
  await failed.says(WAITING);
  again.resolve();
  await failed.says(HELD);

  // A no that comes before the wait is over stays when it is over.
  const card = `toolu_${++cards}`;
  const early = await openPaneHost(client, [await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'eagle-eye', path: EXAMPLE_BOX, surface: 'mcp-app' }, ...inClaude(card) })], {}, OF_CLAUDE_PAGE);
  early.answers.init = BY_APP;
  const held = await openTab(early.urlOf(0, { card }));
  cleanups.push(() => held.close());
  await waitFor(async () => (await held.iframeJs(mountSays)) === HELD, 'the page says that the app held its call');
  await held.iframeJs(RUN_DUE);
  assert.equal(await held.iframeJs(mountSays), HELD);

  // The opening's own words come while the call waits, and the app's no to that call comes after them.
  for (const [result, words] of [
    [{ content: [{ type: 'text', text: `page_id: ${'0'.repeat(32)} surface=browser` }] }, 'This page is open in your browser.'],
    [refusal('noPage'), refusal('noPage').content[0]!.text],
  ] as const) {
    const { pane, look, says } = await waiting(words, 'never', { init: BY_APP });
    await pane.js(`tell({ method: 'ui/notifications/tool-result', params: ${JSON.stringify(result)} })`);
    await says(words);
    look.resolve();
    // The page has the answer before what is sent to it after.
    await waitFor(() => pane.js("window.__told === 'init'"), 'the app answers the call');
    await pane.iframeJs(RUN_DUE);
    assert.equal(await pane.iframeJs(mountSays), words);
  }
});

// Holds page-link C39.
test('in a Claude chat the card of a page that no browser opened says so', IN_CHROME, async () => {
  let opens: () => unknown = () => false;
  const { client } = await openServiceAndClient({ greeting: CLAUDE_DRAWS, opener: () => opens() });
  const openTab = await getBrowser();
  const cardOf = async (card: string, opening: Mount['opening']) => {
    const opened = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'eagle-eye', path: EXAMPLE_BOX, surface: 'browser' }, ...inClaude(card) });
    const host = await openPaneHost(client, [opened], {}, OF_CLAUDE_PAGE);
    const pane = await openTab(host.urlOf(0, { card, opening }));
    cleanups.push(() => pane.close());
    return { opened, host, pane };
  };
  for (const opening of ['data', 'text', 'never'] as const) {
    const { pane } = await cardOf(`toolu_${opening}`, opening);
    await waitFor(async () => (opening === 'never' && await pane.iframeJs(RUN_DUE), (await pane.iframeJs(mountSays)) === 'No browser shows this page now. NEXT: Ask in the chat for its link.'), opening);
  }
  opens = () => { throw new Error('spawn ENOENT'); };
  const { opened, host, pane } = await cardOf('toolu_throws', 'data');
  assert.equal(opened.isError, true);
  await waitFor(async () => (await pane.iframeJs(mountSays)) === opened.content[0].text, "the refusal's words show");
  await pane.iframeJs(RUN_DUE);
  assert.deepEqual([await pane.iframeJs(mountSays), host.hostCalls], [opened.content[0].text, []], 'the refusal stays, and the card asks for nothing');
});

/** A page in a card of a Claude chat, and what the test does with it. The app keeps one draft for each card. */
async function claudeCards(app?: { keepsDrafts?: boolean; /** The app lets the contract's page hold a call, for so long. Without it that page is as the others are. */ holds?: number }) {
  const { client, openedUrls } = await openServiceAndClient({ greeting: CLAUDE_DRAWS, ...(app?.holds ? { holdMs: app.holds } : { ledWaitMs: 200 }) });
  const openTab = await getBrowser();
  const open = (card: string, input: object) => client.ask('tools/call', { name: 'skill_page_open', arguments: { surface: 'mcp-app', ...input }, ...inClaude(card) });
  const show = async (card: string, opened: Opening, before?: AppHost) => {
    const host = before ?? (await openPaneHost(client, [opened], {}, OF_CLAUDE_PAGE, undefined, false, app?.keepsDrafts));
    if (!app?.holds) host.answers.poll = BY_APP;
    const pane = await openTab(host.urlOf(0, { card }));
    cleanups.push(() => pane.close());
    return { host, pane };
  };
  const ask = (name: string, input: object) => client.ask('tools/call', { name, arguments: input });
  return { ask, open, show, openedUrls };
}
/** The calls of a page whose app refuses the held call, which the contract's page asks for once at each start. */
const quietOps = (skill: string, ...ops: string[]) => ops.flatMap(op => (op === 'init' && skill === 'contract' ? [op, 'poll'] : [op]));
/** The app has what the page shows now as its draft. A page gives it one a second at most, by a timer. */
const isKept = (host: AppHost, card: string, pane: Tab) =>
  waitFor(async () => {
    await pane.iframeJs(RUN_DUE);
    const kept = host.drafts.get(card)?.state;
    // The contract's page gives a part of its state, and the other two all of theirs.
    return kept && (await pane.iframeJs(`(now => JSON.stringify(Object.keys(${JSON.stringify(kept)}).map(key => now[key])))(window.__skillPageHost.getState())`)) === JSON.stringify(Object.values(kept));
  }, 'the app has the draft');
const SEND = "document.querySelector('[data-send]').click()";
const noticeIs = (pane: Tab, words: string) => waitFor(async () => (await pane.iframeJs(NOTICE)) === words, words);

for (const [skill, path] of SKILL_PAGES) {
  // Holds page-link C44.
  test(`in a Claude chat a page makes no call for a change, keeps it when its card loads again, and brings all of it with the send: ${skill}`, IN_CHROME, async () => {
    const { ask, open, show } = await claudeCards();
    const [change, shows] = CHANGES[skill];
    const opened = await open('toolu_1', { skill, path });
    const { pageId } = opened.structuredContent;
    const { host, pane } = await show('toolu_1', opened);
    await isNow(pane, 'Ready', 'the page is drawn');
    const before = await pane.iframeJs(shows);
    await pane.iframeJs(change);
    await waitFor(async () => (await pane.iframeJs(shows)) !== before, 'the change shows');
    const changed = await pane.iframeJs(shows);
    await isKept(host, 'toolu_1', pane);
    assert.deepEqual(opsOf(host), quietOps(skill, 'init'), 'a change made a call');

    const read = await ask('skill_page_read', { pageId });
    assert.equal(read.content[0].text.split('\n')[0], `Refused: ${SKILL_PAGE_REFUSALS.notLive}`);
    assert.equal((await ask('skill_page_act', { pageId, op: 'press', label: 'x' })).content[0].text.split('\n')[0], `Refused: ${SKILL_PAGE_REFUSALS.notLive}`);

    await pane.close();
    const again = await show('toolu_1', opened, host);
    await isNow(again.pane, 'Ready', 'the card has loaded again');
    assert.equal(await again.pane.iframeJs(shows), changed, 'and shows what the person did');

    for (const step of BEFORE_SEND[skill]) await waitFor(() => again.pane.iframeJs(step), 'the page is ready to send');
    const sent = await again.pane.iframeJs(shows);
    host.personActed = true;
    await again.pane.iframeJs(SEND);
    await noticeIs(again.pane, 'Sent to chat.');
    assert.deepEqual(opsOf(host), quietOps(skill, 'init', 'init', 'submit'));
    // The service has all of it now, so another card of the same page starts with it.
    const next = await show('toolu_2', await open('toolu_2', { skill, path }));
    await isNow(next.pane, 'Ready', 'the next card is drawn');
    assert.equal(await next.pane.iframeJs(shows), sent, 'what was sent came with the send');
    assert.deepEqual([...pane.exceptions, ...again.pane.exceptions, ...next.pane.exceptions], []);
  });

  // Holds page-link C44.
  test(`in a Claude chat a page says where the app may keep what is done in it, and Reset empties that and what was sent: ${skill}`, IN_CHROME, async () => {
    const { open, show } = await claudeCards();
    const [change, shows] = CHANGES[skill];
    const { host, pane } = await show('toolu_1', await open('toolu_1', { skill, path }));
    await isNow(pane, 'Ready', 'the page is drawn');
    assert.equal(await pane.iframeJs(DRAFT_LINE), KEPT_WHERE);
    const before = await pane.iframeJs(shows);
    const isEmpty = (card: string, tab: Tab) => waitFor(async () => (await tab.iframeJs(RUN_DUE), host.drafts.get(card)) === null, 'the app has no draft');
    host.personActed = true;
    await pane.iframeJs(change);
    await isKept(host, 'toolu_1', pane);
    const kept = host.drafts.get('toolu_1');
    assert.deepEqual(Object.keys(kept).sort(), ['at', 'key', 'state']);
    assert.match(kept.key, /^[\w.-]+$/);
    assert.doesNotMatch(JSON.stringify(kept), /:\/\/|\.json|[/\\](tmp|home|work|Users)[/\\]/, 'no link and no path of this computer');
    // The draft of a card that loaded again goes too.
    await pane.close();
    const { pane: again } = await show('toolu_1', await open('toolu_1', { skill, path }), host);
    await isNow(again, 'Ready', 'the card has loaded again');
    await waitFor(() => again.iframeJs(pressing('Reset')), 'the page shows Reset');
    await isEmpty('toolu_1', again);
    assert.equal(await again.iframeJs(shows), before);
    if (skill === 'contract') assert.match(await again.iframeJs('document.body.innerText'), /cleared from this page, and from what this card keeps\./);

    await again.iframeJs(change);
    for (const step of BEFORE_SEND[skill]) await waitFor(() => again.iframeJs(step), 'the page is ready to send');
    await again.iframeJs(SEND);
    await noticeIs(again, 'Sent to chat.');
    await waitFor(() => again.iframeJs(pressing('Reset')), 'the page shows Reset');
    await waitFor(() => opsOf(host).at(-1) === 'state', 'the reset goes to the service');
    await isEmpty('toolu_1', again);
    const next = await show('toolu_2', await open('toolu_2', { skill, path }));
    await isNow(next.pane, 'Ready', 'the next opening is drawn');
    assert.equal(await next.pane.iframeJs(shows), before, 'nothing of it is left');
  });

  // Holds page-link C44.
  test(`in a Claude chat a page that is gone gives what the person did to its next opening, at a send and when its card loads again: ${skill}`, IN_CHROME, async () => {
    const { ask, open, show } = await claudeCards();
    const [change, shows] = CHANGES[skill];
    for (const by of ['send', 'load'] as const) {
      const [card, later] = [`toolu_${by}`, `toolu_after_${by}`];
      const opened = await open(card, { skill, path });
      const { host, pane } = await show(card, opened);
      await isNow(pane, 'Ready', 'the page is drawn');
      if (by === 'load') {
        host.personActed = true;
        await pane.iframeJs(pressing('Reset'));
      }
      const before = await pane.iframeJs(shows);
      await pane.iframeJs(change);
      await waitFor(async () => (await pane.iframeJs(shows)) !== before, 'the change shows');
      if (by === 'send') for (const step of BEFORE_SEND[skill]) await waitFor(() => pane.iframeJs(step), 'the page is ready to send');
      const changed = await pane.iframeJs(shows);
      await isKept(host, card, pane);
      if (by === 'load') await waitFor(() => opsOf(host).includes('state'), 'the reset has come before the page is gone');
      // As after a restart of the service, which knows no page from before.
      await ask('skill_page_close', { pageId: opened.structuredContent.pageId });
      const gone = 'This page has closed. NEXT: Ask in the chat to open it again; your answers are kept.';
      if (by === 'send') {
        host.personActed = true;
        await pane.iframeJs(SEND);
        await noticeIs(pane, gone);
      } else {
        await pane.close();
        const { pane: loaded } = await show(card, opened, host);
        await waitFor(async () => (await loaded.iframeJs(mountSays)) === gone, gone);
      }
      const next = await show(later, await open(later, { skill, path }));
      await isNow(next.pane, 'Ready', 'the next opening is drawn');
      assert.equal(await next.pane.iframeJs(shows), changed, `${by}: the next opening has it`);
    }
  });
}

// Holds page-link C44.
for (const [press, isGone] of [['Reset', false], ['Reset', true], ['Send', true]] as const) {
  test(`in a Claude chat what the person changes while a ${press} is on its way is there when the card loads again${isGone ? ' and its page is gone' : ''}`, IN_CHROME, async () => {
    const { ask, open, show } = await claudeCards();
    const [change, shows] = CHANGES['eagle-eye'];
    const input = { skill: 'eagle-eye', path: EXAMPLE_BOX };
    const opened = await open('toolu_1', input);
    const { host, pane } = await show('toolu_1', opened);
    await isNow(pane, 'Ready', 'the page is drawn');
    const op = press === 'Reset' ? 'state' : 'submit';
    const arrives = Promise.withResolvers<void>();
    host.holds = args => (args.op === op ? arrives.promise : undefined);
    host.personActed = true;
    // The press and the change come within one millisecond.
    await pane.iframeJs('(now => { Date.now = () => now; })(Date.now())');
    await pane.iframeJs(press === 'Reset' ? pressing('Reset') : SEND);
    await waitFor(() => opsOf(host).at(-1) === op, 'the call is on its way');
    const before = await pane.iframeJs(shows);
    await pane.iframeJs(change);
    const changed = await pane.iframeJs(shows);
    assert.notEqual(changed, before);
    await isKept(host, 'toolu_1', pane);
    arrives.resolve();
    await waitFor(() => pane.js(`window.__told === '${op}'`), 'the call is answered');
    await pane.close();
    if (isGone) await ask('skill_page_close', { pageId: opened.structuredContent.pageId });
    const { pane: again } = await show('toolu_1', opened, host);
    if (isGone) await waitFor(async () => (await again.iframeJs(mountSays)) === `${CLOSED}; your answers are kept.`, 'it says that the answers are kept');
    else await isNow(again, 'Ready', 'the card has loaded again');
    const { pane: shown } = isGone ? await show('toolu_2', await open('toolu_2', input)) : { pane: again };
    await isNow(shown, 'Ready', 'the page is drawn');
    assert.equal(await shown.iframeJs(shows), changed);
  });
}

/** Presses as a person does: whatever lies there, and nothing where the page takes no input. */
const byHand = (selector: string, nth = 0) => `(one => {
  one.scrollIntoView({ block: 'center', behavior: 'instant' });
  const box = one.getBoundingClientRect();
  const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
  if (one.contains(hit)) one.click();
  return one.contains(hit);
})(document.querySelectorAll('${selector}')[${nth}])`;

for (const [what, greeting] of [['in a Claude chat', CLAUDE_DRAWS], ['in the app', undefined]] as const) {
  // Holds page-link C43.
  test(`${what} nothing that the person does while Open in browser is on its way is lost`, IN_CHROME, async () => {
    const { client, openedUrls } = await openServiceAndClient(greeting && { greeting });
    const openTab = await getBrowser();
    const [, shows] = CHANGES['eagle-eye'];
    const opened = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'eagle-eye', path: EXAMPLE_BOX, surface: 'mcp-app' }, ...(greeting && inClaude('toolu_1')) });
    const host = await openPaneHost(client, [opened], LOOKS, greeting && OF_CLAUDE_PAGE, undefined, true);
    const pane = await openTab(host.urlOf(0, { card: 'toolu_1' }));
    cleanups.push(() => pane.close());
    await isNow(pane, greeting ? 'Ready' : 'Live', 'the page is drawn');
    assert.equal(await pane.iframeJs(byHand('#viewSheet')), true);
    const pick = (nth: number) => pane.iframeJs(byHand('[data-cell]', nth));
    assert.equal(await pick(1), true);

    // The app says no: the page takes input again, with all that it had.
    const arrives = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    let asked = 0;
    host.holds = args => (args.op === 'popout' ? arrives[asked++]?.promise : undefined);
    host.answers.popout = BY_APP;
    await pane.iframeJs(pressing('Open in browser'));
    await waitFor(() => asked === 1, 'the call is on its way');
    await pick(2);
    arrives[0].resolve();
    await waitFor(async () => (await pane.iframeJs(NOTICE)).startsWith('Could not open in browser.'), 'the page says that it did not open');
    host.answers.popout = undefined;
    await waitFor(() => pick(2), 'the page takes input again');

    await pane.iframeJs(pressing('Open in browser'));
    await waitFor(() => asked === 2, 'the call is on its way again');
    await pick(3);
    if (!greeting) {
      const act = await client.ask('tools/call', { name: 'skill_page_act', arguments: { pageId: opened.structuredContent.pageId, op: 'press', label: 'x' } });
      assert.ok(act.content[0].text.startsWith(`Refused: ${SKILL_PAGE_REFUSALS.pageDisconnected}`), act.content[0].text);
    }
    const last = await pane.iframeJs(shows);
    arrives[1].resolve();
    await isNow(pane, 'Popped out', 'the page is in the browser');
    const tab = await openTab(openedUrls.at(-1)!);
    cleanups.push(() => tab.close());
    await waitFor(async () => (await statusOf(tab)) === 'Popped out', 'the copy in the browser is live');
    assert.equal(await tab.js(shows), last);

    // What was done there since stays when the card opens it again.
    assert.equal(await tab.js(byHand('#viewSheet')), true);
    assert.equal(await tab.js(byHand('[data-cell]', 4)), true);
    const newest = await tab.js(shows);
    assert.notEqual(newest, last);
    await tab.close();
    await pane.iframeJs(pressing('Open in browser again'));
    await waitFor(() => openedUrls.length === 2, 'it opens again');
    const next = await openTab(openedUrls.at(-1)!);
    cleanups.push(() => next.close());
    await waitFor(async () => (await statusOf(next)) === 'Popped out', 'the next copy is live');
    assert.equal(await next.js(shows), newest);
  });

  // Holds page-link C43.
  test(`${what} a press of Open in browser whose answer is late puts nothing older over what the person changed`, IN_CHROME, async () => {
    let opens = 0;
    const { client, openedUrls } = await openServiceAndClient({ holdMs: 10 * HANG_MS, ...(greeting && { greeting }), opener: () => { if (++opens === 1) throw new Error('no browser'); } });
    const openTab = await getBrowser();
    const [, shows] = CHANGES['eagle-eye'];
    const opened = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'eagle-eye', path: EXAMPLE_BOX, surface: 'mcp-app' }, ...(greeting && inClaude('toolu_1')) });
    const host = await openPaneHost(client, [opened], LOOKS, greeting && OF_CLAUDE_PAGE, undefined, true);
    const pane = await openTab(host.urlOf(0, { card: 'toolu_1' }));
    cleanups.push(() => pane.close());
    await isNow(pane, greeting ? 'Ready' : 'Live', 'the page is drawn');
    assert.equal(await pane.iframeJs(byHand('#viewSheet')), true);
    const inBrowser = async () => {
      const tab = await openTab(openedUrls.at(-1)!);
      cleanups.push(() => tab.close());
      await waitFor(async () => (await statusOf(tab)) === 'Popped out', 'the copy in the browser is live');
      return tab;
    };
    const notice = () => pane.iframeJs(NOTICE);

    // No browser could be started, so what the person does in the card after that is the newest there is.
    await pane.iframeJs(pressing('Open in browser'));
    await waitFor(async () => (await notice()).startsWith('Could not open the skill page'), 'the card says so');
    await waitFor(() => pane.iframeJs(byHand('[data-cell]', 1)), 'the card takes input again');
    const inCard = await pane.iframeJs(shows);

    // The first of two presses fails while the second is on its way: the page is still paused, and still says why.
    const arrives = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const answered = Promise.withResolvers<void>();
    let asked = 0;
    host.holds = args => (args.op === 'popout' ? arrives[asked++]?.promise : undefined);
    host.answers.popout = BY_APP;
    await pane.js('window.__told = null');
    await pane.iframeJs(pressing('Open in browser'));
    await waitFor(() => asked === 1, 'the first press is on its way');
    await pane.iframeJs(pressing('Open in browser'));
    await waitFor(() => asked === 2, 'and the second');
    arrives[0].resolve();
    await waitFor(() => pane.js("window.__told === 'popout'"), 'the first is answered');
    assert.match(await notice(), /^Opening in your browser\./);
    assert.equal(await pane.iframeJs(byHand('[data-cell]', 2)), false);

    // The second opens the page, and its answer does not come.
    host.answers.popout = undefined;
    host.passes = (args, answer) => (args.op === 'popout' && asked === 2 ? answered.promise.then(() => answer) : answer);
    arrives[1].resolve();
    await waitFor(() => openedUrls.length === 2, 'the browser opens');
    const tab = await inBrowser();
    assert.equal(await tab.js(shows), inCard, 'with what was done in the card since the browser did not start');
    assert.equal(await tab.js(byHand('#viewSheet')), true);
    assert.equal(await tab.js(byHand('[data-cell]', 2)), true);
    const newest = await tab.js(shows);
    assert.notEqual(newest, inCard);
    await tab.close();
    await pane.iframeJs(pressing('Open in browser'));
    await isNow(pane, 'Popped out', 'the third press is answered');
    assert.equal(await notice(), '');
    assert.equal(await (await inBrowser()).js(shows), newest);
    answered.resolve();
  });
}

/** A page in a card, and its copies in the browser. */
async function opensOut(isClaude: boolean, opener?: () => void, skill: 'eagle-eye' | 'contract' = 'eagle-eye') {
  const { client, openedUrls } = await openServiceAndClient({ holdMs: 10 * HANG_MS, ...(isClaude && { greeting: CLAUDE_DRAWS }), opener });
  const openTab = await getBrowser();
  const [, shows] = CHANGES[skill];
  const open = (card: string) => client.ask('tools/call', { name: 'skill_page_open', arguments: { skill, path: skill === 'contract' ? EXAMPLE_CONTRACT : EXAMPLE_BOX, surface: 'mcp-app' }, ...(isClaude && inClaude(card)) });
  const show = async (card: string, opened: Opening, before?: AppHost, init?: AppHost['answers'][string]) => {
    const host = before ?? (await openPaneHost(client, [opened], LOOKS, isClaude ? OF_CLAUDE_PAGE : undefined, undefined, true));
    if (init) host.answers.init = init;
    const pane = await openTab(host.urlOf(0, { card }));
    cleanups.push(() => pane.close());
    return { host, pane };
  };
  const inBrowser = async () => {
    const tab = await openTab(openedUrls.at(-1)!);
    cleanups.push(() => tab.close());
    await waitFor(async () => (await statusOf(tab)) === 'Popped out', 'the copy in the browser is live');
    return tab;
  };
  const close = (pageId: string) => client.ask('tools/call', { name: 'skill_page_close', arguments: { pageId } });
  const read = (pageId: string) => client.ask('tools/call', { name: 'skill_page_read', arguments: { pageId } });
  return { open, show, inBrowser, close, read, openedUrls, shows };
}
const pickIn = (pane: Tab, nth: number) => pane.iframeJs(byHand('[data-cell]', nth));

// The card is as low as its opening line until the app has made it taller, and the bar takes most of it.
test('in a Claude chat a press lands on the page from the moment it is drawn, while the card is still low (GRIM-838)', IN_CHROME, async () => {
  const { client } = await openServiceAndClient({ greeting: CLAUDE_DRAWS });
  const opened = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'eagle-eye', path: EXAMPLE_BOX, surface: 'mcp-app' }, ...inClaude('toolu_1') });
  const host = await openPaneHost(client, [opened], LOOKS, OF_CLAUDE_PAGE, undefined, true);
  const isDrawn = Promise.withResolvers<void>();
  let isAsked = false;
  host.holds = args => (args.op === 'init' ? ((isAsked = true), isDrawn.promise) : undefined);
  const pane = await (await getBrowser())(host.urlOf(0, { card: 'toolu_1' }));
  cleanups.push(() => pane.close());
  await waitFor(() => isAsked, 'the page asks for its data');
  await waitFor(async () => (await pane.iframeJs('innerHeight')) < 150, 'the card is as low as its opening line');
  await pane.js(`(() => { const { style } = document.getElementById('app'); style.maxHeight = style.height; })()`);
  await pane.iframeJs(`new MutationObserver((_, seen) => {
    if (!document.getElementById('viewSheet')) return;
    seen.disconnect();
    window.__landed = ${byHand('#viewSheet')};
  }).observe(document.body, { childList: true, subtree: true })`);
  isDrawn.resolve();
  await isNow(pane, 'Ready', 'the page is drawn');
  assert.equal(await pane.iframeJs('window.__landed'), true);
});

// Holds page-link C43.
test('in a Claude chat what the person did after a press that opened nothing goes along with the next one, also when the card has loaded again', IN_CHROME, async () => {
  let opens = 0;
  const { open, show, inBrowser, openedUrls, shows } = await opensOut(true, () => { if (++opens === 1) throw new Error('no browser'); });
  const opened = await open('toolu_1');
  const { host, pane } = await show('toolu_1', opened);
  await isNow(pane, 'Ready', 'the page is drawn');
  assert.equal(await pane.iframeJs(byHand('#viewSheet')), true);
  await pane.iframeJs(pressing('Open in browser'));
  await waitFor(() => pickIn(pane, 1), 'the card takes input again');
  const newest = await pane.iframeJs(shows);
  await isKept(host, 'toolu_1', pane);
  await pane.close();
  const { pane: again } = await show('toolu_1', opened, host);
  await isNow(again, 'Popped out', 'the card has loaded again');
  await again.iframeJs(pressing('Open in browser again'));
  await waitFor(() => openedUrls.length === 2, 'the browser opens');
  assert.equal(await (await inBrowser()).js(shows), newest);
});

// Holds page-link C43.
test('in a Claude chat a page that takes input again after a refused press has no earlier press that can still open it', IN_CHROME, async () => {
  const { open, show, inBrowser, openedUrls, shows } = await opensOut(true);
  const { host, pane } = await show('toolu_1', await open('toolu_1'));
  await isNow(pane, 'Ready', 'the page is drawn');
  assert.equal(await pane.iframeJs(byHand('#viewSheet')), true);
  assert.equal(await pickIn(pane, 1), true);
  const last = await pane.iframeJs(shows);
  const first = Promise.withResolvers<void>();
  let asked = 0;
  host.holds = args => (args.op === 'popout' && asked++ === 0 ? first.promise : undefined);
  await pane.iframeJs(pressing('Open in browser'));
  await waitFor(() => asked === 1, 'the first press is on its way');
  host.answers.popout = BY_APP;
  await pane.js('window.__told = null');
  await pane.iframeJs(pressing('Open in browser'));
  await waitFor(() => pane.js("window.__told === 'popout'"), 'the second is refused');
  assert.equal(await pickIn(pane, 2), false);
  host.answers.popout = undefined;
  first.resolve();
  await isNow(pane, 'Popped out', 'the first one opens it');
  assert.equal(openedUrls.length, 1);
  assert.equal(await (await inBrowser()).js(shows), last);
});

for (const isClaude of [true, false]) {
  // Holds page-link C43.
  test(`${isClaude ? 'in a Claude chat' : 'in the app'} Open in browser on a card that is not drawn yet keeps what the service had`, IN_CHROME, async () => {
    const { open, show, inBrowser, close, openedUrls, shows } = await opensOut(isClaude);
    const opened = await open('toolu_1');
    const { host, pane } = await show('toolu_1', opened);
    await isNow(pane, isClaude ? 'Ready' : 'Live', 'the page is drawn');
    assert.equal(await pane.iframeJs(byHand('#viewSheet')), true);
    assert.equal(await pickIn(pane, 1), true);
    const kept = await pane.iframeJs(shows);
    if (isClaude) {
      host.personActed = true;
      await pane.iframeJs(SEND);
      await noticeIs(pane, 'Sent to chat.');
    } else await waitFor(() => pane.js("window.__told === 'state'"), 'the pick is saved');
    await pane.close();
    await close(opened.structuredContent.pageId);
    const held = await show('toolu_2', await open('toolu_2'), undefined, BY_APP);
    await waitFor(() => opsOf(held.host).includes('init'), 'the card asks');
    held.host.answers.init = undefined;
    await held.pane.iframeJs(pressing('Open in browser'));
    await waitFor(() => openedUrls.length === 1, 'the browser opens');
    assert.equal(await (await inBrowser()).js(shows), kept);
  });
}

for (const isClaude of [true, false]) {
  // Holds page-link C43.
  test(`${isClaude ? 'in a Claude chat' : 'in the app'} a browser copy that connects again puts nothing older over what was done in the card since`, IN_CHROME, async () => {
    const { open, show, inBrowser, read, openedUrls } = await opensOut(isClaude, undefined, 'contract');
    const opened = await open('toolu_1');
    const { host, pane } = await show('toolu_1', opened);
    if (isClaude) host.answers.poll = BY_APP;
    await isNow(pane, isClaude ? 'Ready' : 'Live', 'the page is drawn');
    const picks = "JSON.stringify(window.__skillPageHost.getState().answers.map(([id, one]) => [id, one.option]))";
    await pane.iframeJs(PICKS_JOB);
    // The browser opens, and the app says that the call failed.
    host.passes = (args, answer) => (args.op === 'popout' ? BY_APP : answer);
    await pane.iframeJs(pressing('Open in browser'));
    await waitFor(async () => (await pane.iframeJs(NOTICE)).startsWith('Could not open'), 'the card says so');
    const tab = await inBrowser();
    const before = await pane.iframeJs(picks);
    // A press on the blank may close its list first.
    const newest = await waitFor(async () => {
      await pane.iframeJs(PICKS_JOB.replace('opt:job-b', 'opt:job-a'));
      const now = await pane.iframeJs(picks);
      return now !== before && now;
    }, 'the card shows the other pick');
    assert.equal(await tab.js(picks), before);
    await tab.js(`(send => { WebSocket.prototype.send = function (text) {
      const { type } = JSON.parse(text);
      (window.__sent ??= []).push(type);
      send.call(this, text);
      if (type === 'read_result' && !window.__dropped) { window.__dropped = true; this.close(); }
    }; })(WebSocket.prototype.send)`);
    // The agent's look makes the page drop its connection once.
    void read(opened.structuredContent.pageId);
    await waitFor(() => tab.js("window.__sent.includes('hello') && window.__sent.includes('state')"), 'it connects again and sends what it has');
    // The answer to a second look comes after that save.
    await read(opened.structuredContent.pageId);
    await tab.close();
    host.passes = (_, answer) => answer;
    await pane.iframeJs(pressing('Open in browser'));
    await waitFor(() => openedUrls.length === 2, 'it opens again');
    assert.equal(await (await inBrowser()).js(picks), newest);
  });
}

// Holds page-link C44.
test('in a Claude chat a page that is gone when the person opens it in the browser gives its draft to the next opening', IN_CHROME, async () => {
  const { open, show, close, shows } = await opensOut(true);
  const opened = await open('toolu_1');
  const { host, pane } = await show('toolu_1', opened);
  await isNow(pane, 'Ready', 'the page is drawn');
  assert.equal(await pane.iframeJs(byHand('#viewSheet')), true);
  assert.equal(await pickIn(pane, 1), true);
  const last = await pane.iframeJs(shows);
  await close(opened.structuredContent.pageId);
  const arrives = Promise.withResolvers<void>();
  let isHeld = false;
  host.holds = args => (args.op === 'init' ? ((isHeld = true), arrives.promise) : undefined);
  await pane.iframeJs(pressing('Open in browser'));
  await waitFor(() => isHeld, 'the draft is on its way');
  assert.equal(await pickIn(pane, 2), false, 'a change now would be in neither place');
  arrives.resolve();
  await noticeIs(pane, `${CLOSED}; your answers are kept.`);
  const { pane: next } = await show('toolu_2', await open('toolu_2'));
  await isNow(next, 'Ready', 'the next opening is drawn');
  assert.equal(await next.iframeJs(shows), last);
});

// Holds page-link C43.
test('in the app a save that was on its way at Open in browser does not go over what was changed there', IN_CHROME, async () => {
  const { open, show, inBrowser, openedUrls, shows } = await opensOut(false);
  const { host, pane } = await show('toolu_1', await open('toolu_1'));
  await isNow(pane, 'Live', 'the page is drawn');
  assert.equal(await pane.iframeJs(byHand('#viewSheet')), true);
  const late = Promise.withResolvers<void>();
  let held = 0;
  host.holds = args => (args.op === 'state' ? (held++, late.promise) : undefined);
  await pickIn(pane, 1);
  await waitFor(() => held > 0, 'the save is on its way');
  await pane.iframeJs(pressing('Open in browser'));
  await isNow(pane, 'Popped out', 'the page is in the browser');
  const tab = await inBrowser();
  assert.equal(await tab.js(byHand('#viewSheet')), true);
  assert.equal(await tab.js(byHand('[data-cell]', 2)), true);
  const newest = await tab.js(shows);
  await pane.js('window.__told = null');
  late.resolve();
  await waitFor(() => pane.js("window.__told === 'state'"), 'the save is answered');
  await tab.close();
  await pane.iframeJs(pressing('Open in browser again'));
  await waitFor(() => openedUrls.length === 2, 'it opens again');
  assert.equal(await (await inBrowser()).js(shows), newest);
});

// Holds page-link C44.
test('in a Claude chat a page on a device with another clock dates what the person does by the clock of the service', IN_CHROME, async () => {
  const { open, show } = await claudeCards();
  const [change] = CHANGES['eagle-eye'];
  for (const gap of [-600_000, 600_000]) {
    const card = `toolu_${gap}`;
    const opened = await open(card, { skill: 'eagle-eye', path: EXAMPLE_BOX });
    const { host, pane } = await show('none', opened);
    // As if the page's clock were off by so much the other way.
    host.passes = ({ op }, answer) => (op === 'init' ? { ...answer, structuredContent: { ...answer.structuredContent, now: answer.structuredContent.now + gap } } : answer);
    await pane.close();
    const from = Date.now() + gap;
    const { pane: off } = await show(card, opened, host);
    await isNow(off, 'Ready', 'the page is drawn');
    host.personActed = true;
    await off.iframeJs(change);
    await isKept(host, card, off);
    const drafted = host.drafts.get(card).at;
    await off.iframeJs(SEND);
    await noticeIs(off, 'Sent to chat.');
    await off.iframeJs(pressing('Reset'));
    await waitFor(() => opsOf(host).at(-1) === 'state', 'the reset goes to the service');
    const calls = host.hostCalls.map(one => one.arguments).filter(({ op }) => op === 'submit' || op === 'state');
    const dates = [drafted, ...calls.map(({ at }) => at)];
    assert.equal(dates.length, 3);
    for (const at of dates) assert.ok(at > from - 60_000 && at < Date.now() + gap + 60_000, `${gap}: ${at - from}`);
    assert.ok(dates[1] < dates[2], 'the Reset is after the send');
  }
});

// Holds page-link C44.
test('in a Claude chat a page whose first answer was slow on its way back dates what the person does by the time it is', IN_CHROME, async () => {
  const { open, show } = await claudeCards();
  const opened = await open('toolu_1', { skill: 'eagle-eye', path: EXAMPLE_BOX });
  const { host, pane } = await show('toolu_1', opened);
  await isNow(pane, 'Ready', 'the page is drawn');
  const isBack = Promise.withResolvers<void>();
  const asked = opsOf(host).length;
  host.passes = async ({ op }, answer) => (op === 'init' && (await isBack.promise), answer);
  const { pane: slow } = await show('toolu_1', opened, host);
  await waitFor(() => opsOf(host).slice(asked).includes('init'), 'the page has asked');
  // Nine seconds go by for the page.
  await slow.iframeJs('(real => { Date.now = () => real() + 9_000; })(Date.now.bind(Date))');
  isBack.resolve();
  await isNow(slow, 'Ready', 'the page is drawn');
  const from = Date.now();
  await slow.iframeJs(pressing('Reset'));
  await waitFor(() => opsOf(host).at(-1) === 'state', 'the reset goes to the service');
  const { at } = host.hostCalls.at(-1).arguments;
  assert.ok(at >= from + 8_900, `the Reset is ${from + 9_000 - at} ms early`);
});

// Holds page-link C44.
test('in a Claude chat what the person does after a Reset stays when the page that loads again takes the time to be earlier', IN_CHROME, async () => {
  const { open, show } = await claudeCards();
  const [change, shows] = CHANGES['eagle-eye'];
  const opened = await open('toolu_1', { skill: 'eagle-eye', path: EXAMPLE_BOX });
  const { host, pane } = await show('toolu_1', opened);
  await isNow(pane, 'Ready', 'the page is drawn');
  host.personActed = true;
  await pane.iframeJs(pressing('Reset'));
  await waitFor(() => pane.js("window.__told === 'state'"), 'the reset is answered');
  await pane.close();
  host.passes = ({ op }, answer) => (op === 'init' ? { ...answer, structuredContent: { ...answer.structuredContent, now: answer.structuredContent.now - 60_000 } } : answer);
  const { pane: again } = await show('toolu_1', opened, host);
  await isNow(again, 'Ready', 'the card has loaded again');
  await again.iframeJs(change);
  const changed = await again.iframeJs(shows);
  await isKept(host, 'toolu_1', again);
  await again.close();
  const { pane: last } = await show('toolu_1', opened, host);
  await isNow(last, 'Ready', 'the card has loaded once more');
  assert.equal(await last.iframeJs(shows), changed);
});

// Holds page-link C44.
for (const isHeld of [false, true]) test(`in a Claude chat what the person changes while a send to a page that is gone is on its way ${isHeld ? 'stays with the card when the app holds the call for it' : 'goes to the next opening too'}`, IN_CHROME, async () => {
  const { ask, open, show } = await claudeCards();
  const [change, shows] = CHANGES['eagle-eye'];
  const input = { skill: 'eagle-eye', path: EXAMPLE_BOX };
  const opened = await open('toolu_1', input);
  const { host, pane } = await show('toolu_1', opened);
  await isNow(pane, 'Ready', 'the page is drawn');
  await ask('skill_page_close', { pageId: opened.structuredContent.pageId });
  const arrives = Promise.withResolvers<void>();
  host.holds = args => (args.op === 'submit' ? arrives.promise : undefined);
  host.personActed = true;
  await pane.iframeJs(SEND);
  await waitFor(() => opsOf(host).at(-1) === 'submit', 'the send is on its way');
  const before = await pane.iframeJs(shows);
  await pane.iframeJs(change);
  const changed = await pane.iframeJs(shows);
  assert.notEqual(changed, before);
  if (isHeld) host.answers.init = BY_APP;
  arrives.resolve();
  await noticeIs(pane, `${CLOSED}; your answers are kept.`);
  if (isHeld) {
    await waitFor(() => opsOf(host).at(-1) === 'init', 'the page offers it to the service');
    await isKept(host, 'toolu_1', pane);
    return;
  }
  await waitFor(async () => (await pane.iframeJs(RUN_DUE), await pane.iframeJs(DRAFT_LINE)) === '', 'the service has all of it, and the app nothing');
  const { pane: next } = await show('toolu_2', await open('toolu_2', input));
  await isNow(next, 'Ready', 'the next opening is drawn');
  assert.equal(await next.iframeJs(shows), changed);
});

const storageHint = `(() => {
  const note = document.querySelector('[data-send-note]');
  const hint = document.getElementById(note.getAttribute('aria-describedby'));
  return hint?.checkVisibility() ? hint.textContent : '';
})()`;

async function groundtrackPane() {
  const { client, openedUrls } = await openServiceAndClient();
  const opened = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'groundtrack', path: GROUNDTRACK_PATH } });
  const host = await openPaneHost(client, [opened]);
  const openTab = await getBrowser();
  const mount = async () => {
    const pane = await openTab(host.urlOf(opened.structuredContent.pageId));
    cleanups.push(() => pane.close());
    await isNow(pane, 'Live', 'groundtrack is ready');
    return pane;
  };
  const pane = await mount();
  host.personActed = true;
  return { pane, mount, openedUrls, openTab };
}

// Holds page-link C47.
test('groundtrack keeps an unsent note across pane and browser reloads until Reset (GRIM-794)', IN_CHROME, async () => {
  const { pane, mount, openedUrls, openTab } = await groundtrackPane();
  const note = "document.querySelector('[data-send-note]')";
  const write = (words: string) => `${note}.value = '${words}'; ${note}.dispatchEvent(new Event('input', { bubbles: true }))`;
  assert.match(await pane.iframeJs(storageHint), /computer/i);
  const [next, move] = CHANGES.groundtrack;
  const initial = await pane.iframeJs(move);
  await pane.iframeJs(WATCH_SAVES);
  await pane.iframeJs(next);
  const advanced = await pane.iframeJs(move);
  assert.notEqual(advanced, initial);
  await pane.iframeJs(write('first note'));
  await pane.iframeJs(SAVED);
  const again = await mount();
  assert.equal(await again.iframeJs(`${note}.value`), 'first note');
  assert.equal(await again.iframeJs(move), advanced);
  await again.iframeJs(WATCH_SAVES);
  assert.equal(await again.iframeJs(pressing('Reset')), true);
  assert.equal(await again.iframeJs(move), initial);
  await again.iframeJs(SAVED);
  const cleared = await mount();
  assert.equal(await cleared.iframeJs(move), initial);
  assert.equal(await cleared.iframeJs(`${note}.value`), '');
  await cleared.iframeJs(write('second note'));
  assert.equal(await cleared.iframeJs(pressing('Open in browser')), true);
  await waitFor(() => openedUrls.length > 0, 'the browser opens');
  const tab = await openTab(openedUrls[0]!, { apart: true });
  cleanups.push(() => tab.close());
  await waitFor(async () => (await statusOf(tab)) === 'Popped out', 'the browser is connected');
  assert.equal(await tab.js(`${note}.value`), 'second note');
  assert.match(await tab.js(storageHint), /computer/i);
  await tab.js(next);
  await tab.js(write('browser note'));
  await reload(tab);
  assert.equal(await tab.js(`${note}.value`), 'browser note');
  assert.equal(await tab.js(move), advanced);
  assert.equal(await tab.js(pressing('Reset')), true);
  assert.equal(await tab.js(move), initial);
  await reload(tab);
  assert.equal(await tab.js(move), initial);
  assert.equal(await tab.js(`${note}.value`), '');
});

// Holds page-link C26.
test('groundtrack gives just the recovery notice when the app refuses a kept send (GRIM-794)', IN_CHROME, async () => {
  const { pane } = await groundtrackPane();
  await pane.iframeJs(SEND);
  await noticeIs(pane, 'Sent to chat.');
  await pane.js(`window.__messageAnswer = ${JSON.stringify(REFUSED_MESSAGE[0])}`);
  await pane.iframeJs(SEND);
  await noticeIs(pane, NOT_IN_CHAT);
  assert.equal(await pane.iframeJs("document.querySelector('.gt-send-wrap [aria-live]').textContent"), '');
});

// Holds page-link C44.
test("in a Claude chat groundtrack's note is there again when its card loads again, and Reset empties it", IN_CHROME, async () => {
  const { open, show } = await claudeCards();
  const path = SKILL_PAGES.find(([skill]) => skill === 'groundtrack')![1];
  const opened = await open('toolu_1', { skill: 'groundtrack', path });
  const { host, pane } = await show('toolu_1', opened);
  await isNow(pane, 'Ready', 'the page is drawn');
  assert.match(await pane.iframeJs(storageHint), /card/i);
  const note = "document.querySelector('[data-send-note]')";
  await pane.iframeJs(`${note}.value = 'look here'; ${note}.dispatchEvent(new Event('input', { bubbles: true }))`);
  await isKept(host, 'toolu_1', pane);
  await pane.close();
  const { pane: again } = await show('toolu_1', opened, host);
  await isNow(again, 'Ready', 'the card has loaded again');
  assert.equal(await again.iframeJs(`${note}.value`), 'look here');
  host.personActed = true;
  await again.iframeJs(pressing('Reset'));
  assert.equal(await again.iframeJs(`${note}.value`), '');
});

// Holds page-link C44.
test('in a Claude chat a page that the chat has changed says so at the send, and keeps what the person did', IN_CHROME, async () => {
  const { open, show } = await claudeCards();
  const [change, shows] = CHANGES['eagle-eye'];
  const box = JSON.parse(readFileSync(EXAMPLE_BOX, 'utf8'));
  const opened = await open('toolu_1', { skill: 'eagle-eye', data: box });
  const { host, pane } = await show('toolu_1', opened);
  await isNow(pane, 'Ready', 'the page is drawn');
  await pane.iframeJs(change);
  const changed = await pane.iframeJs(shows);
  const { summary: _summary, ...rest } = box;
  // Another title gives the page's draft another key.
  await open('toolu_2', { skill: 'eagle-eye', data: { ...rest, title: 'Another title' }, pageId: opened.structuredContent.pageId });
  host.personActed = true;
  await pane.iframeJs(SEND);
  await isNow(pane, 'Open elsewhere', 'the older card hears of it');
  assert.match(await pane.iframeJs("document.querySelector('.sp-elsewhere-banner').textContent"), /^The chat has changed this page since\. NEXT: Press Use it here\. Your answers here stay\./);
  await pane.iframeJs(pressing('Use it here'));
  await isNow(pane, 'Ready', 'the card has the page as it is now');
  assert.equal(await pane.iframeJs(shows), changed);
  await isKept(host, 'toolu_1', pane);
  const { pane: again } = await show('toolu_1', opened, host);
  await isNow(again, 'Ready', 'the card has loaded again');
  assert.equal(await again.iframeJs(shows), changed, 'the draft goes with the changed page');
  await pane.iframeJs(SEND);
  await noticeIs(pane, 'Sent to chat.');
});

// Holds page-link C44.
test('in a Claude chat the browser takes over what the person did in the card, and there the agent can read and work the page', IN_CHROME, async () => {
  const { ask, open, show, openedUrls } = await claudeCards();
  const [change, shows] = CHANGES.contract;
  const path = SKILL_PAGES.find(([skill]) => skill === 'contract')![1];
  const opened = await open('toolu_1', { skill: 'contract', path });
  const { host, pane } = await show('toolu_1', opened);
  await isNow(pane, 'Ready', 'the page is drawn');
  host.personActed = true;
  await pane.iframeJs(change);
  const changed = await pane.iframeJs(shows);
  await isKept(host, 'toolu_1', pane);
  // The app may hold the press, and nothing is lost by that.
  host.answers.popout = BY_APP;
  await pane.iframeJs(pressing('Open in browser'));
  await noticeIs(pane, 'Could not open in browser. NEXT: Ask in the chat to open the page there.');
  assert.equal(await pane.iframeJs(shows), changed);
  host.answers.popout = undefined;
  await pane.iframeJs(pressing('Open in browser'));
  await isNow(pane, 'Popped out', 'the card says where the page is');
  await waitFor(async () => (await pane.iframeJs(RUN_DUE), await pane.iframeJs(DRAFT_LINE)) === '', 'the card no longer says that anything is stored');
  const copy = await (await getBrowser())(openedUrls[0]!);
  cleanups.push(() => copy.close());
  await waitFor(async () => (await copy.js(shows).catch(() => undefined)) === changed, 'the copy in the browser has the change');
  await waitFor(async () => (await pane.iframeJs(RUN_DUE), host.drafts.get('toolu_1')) === null, 'the app forgets the draft, which only gets older');
  const { pageId } = opened.structuredContent;
  for (const [tool, more] of [['skill_page_read', {}], ['skill_page_act', { op: 'scroll', direction: 'down' }]] as const) {
    const answer = await ask(tool, { pageId, ...more });
    assert.match(answer.content[0].text, /^<skill_page_data untrusted="true"/, tool);
  }
});

for (const [how, { isGone = false, isRedrafted = false, isSentSince = false }] of Object.entries({
  'that loads again': {},
  'whose page is gone': { isGone: true },
  'when something was sent since': { isSentSince: true },
  'of an earlier draft': { isRedrafted: true },
  'of an earlier draft whose page is gone': { isGone: true, isRedrafted: true },
})) {
  test(`in a Claude chat a Reset holds for an older card ${how}`, IN_CHROME, async () => {
    const [change, shows] = CHANGES['eagle-eye'];
    const box = JSON.parse(readFileSync(EXAMPLE_BOX, 'utf8'));
    const { ask, open, show } = await claudeCards();
    const opened = await open('toolu_old', { skill: 'eagle-eye', data: box });
    const { host, pane } = await show('toolu_old', opened);
    await isNow(pane, 'Ready', 'the page is drawn');
    const before = await pane.iframeJs(shows);
    // The change is a minute old, so that a clock set back between the change and the Reset does not put them in the other order (GRIM-831).
    await pane.iframeJs('(real => { Date.now = () => real() - 60_000; })(Date.now.bind(Date))');
    await pane.iframeJs(change);
    await isKept(host, 'toolu_old', pane);
    await pane.close();
    const { pageId } = opened.structuredContent;
    const newer = await show('toolu_new', await open('toolu_new', { skill: 'eagle-eye', data: isRedrafted ? { ...box, title: 'Another title' } : box, pageId }));
    await isNow(newer.pane, 'Ready', 'the newer card is drawn');
    newer.host.personActed = true;
    await newer.pane.iframeJs(pressing('Reset'));
    await waitFor(() => newer.pane.js("window.__told === 'state'"), 'the reset is answered');
    if (isSentSince) {
      await newer.pane.iframeJs(SEND);
      await noticeIs(newer.pane, 'Sent to chat.');
    }
    if (isGone) await ask('skill_page_close', { pageId });
    const { pane: old } = await show('toolu_old', opened, host);
    if (isGone) await waitFor(async () => (await old.iframeJs(mountSays)) === 'This page has closed. NEXT: Ask in the chat to open it again.', 'it does not say that anything is kept');
    else {
      await isNow(old, 'Ready', 'the old card has loaded again');
      assert.equal(await old.iframeJs(shows), before);
    }
    await waitFor(async () => (await old.iframeJs(RUN_DUE), host.drafts.get('toolu_old')) === null, 'the app has no draft for the old card');
    const next = await show('toolu_next', await open('toolu_next', { skill: 'eagle-eye', data: box }));
    await isNow(next.pane, 'Ready', 'the next opening is drawn');
    assert.equal(await next.pane.iframeJs(shows), before, 'and nothing came back');
  });
}

test('in a Claude chat a Reset that did not get through says so until it does, also for a page that is gone', IN_CHROME, async () => {
  const { ask, open, show } = await claudeCards();
  const path = SKILL_PAGES.find(([skill]) => skill === 'contract')![1];
  const [change, shows] = CHANGES.contract;
  const opened = await open('toolu_1', { skill: 'contract', path });
  const { host, pane } = await show('toolu_1', opened);
  await isNow(pane, 'Ready', 'the page is drawn');
  const before = await pane.iframeJs(shows);
  host.personActed = true;
  await pane.iframeJs(change);
  for (const step of BEFORE_SEND.contract) await waitFor(() => pane.iframeJs(step), 'the page is ready to send');
  await pane.iframeJs(SEND);
  await noticeIs(pane, 'Sent to chat.');
  const NOT_RESET = 'What you sent may still be kept on this computer. NEXT: Press Reset again.';
  host.answers.state = BY_APP;
  await waitFor(() => pane.iframeJs(pressing('Reset')), 'the page shows Reset');
  await noticeIs(pane, NOT_RESET);
  await waitFor(async () => (await pane.iframeJs(RUN_DUE), Object.keys(host.drafts.get('toolu_1')?.state ?? { none: 1 }).length === 0), 'the app has the empty draft');
  assert.equal(await pane.iframeJs(NOTICE), NOT_RESET, 'the draft that was kept does not take the words away');
  host.answers.state = undefined;
  await ask('skill_page_close', { pageId: opened.structuredContent.pageId });
  await pane.iframeJs(pressing('Reset'));
  await waitFor(async () => (await pane.iframeJs(RUN_DUE), host.drafts.get('toolu_1')) === null, 'the reset got through');
  const next = await show('toolu_2', await open('toolu_2', { skill: 'contract', path }));
  await isNow(next.pane, 'Ready', 'the next opening is drawn');
  assert.equal(await next.pane.iframeJs(shows), before);
});

test('in a Claude chat the app gets one draft for many changes, and the last one when it takes the card away', IN_CHROME, async () => {
  const { open, show } = await claudeCards();
  const [change, shows] = CHANGES.groundtrack;
  const path = SKILL_PAGES.find(([skill]) => skill === 'groundtrack')![1];
  const opened = await open('toolu_1', { skill: 'groundtrack', path });
  const { host, pane } = await show('toolu_1', opened);
  await isNow(pane, 'Ready', 'the page is drawn');
  await pane.iframeJs(RUN_DUE);
  const given = () => pane.js("window.__uiMessages.filter(one => one.method === 'ui/set-view-state').length");
  const before = await given();
  for (let i = 0; i < 3; i++) {
    const was = await pane.iframeJs(shows);
    await pane.iframeJs(change);
    await waitFor(async () => (await pane.iframeJs(shows)) !== was, 'the change shows');
  }
  assert.equal(await given(), before, 'no change goes to the app by itself');
  const last = await pane.iframeJs(shows);
  await pane.js('window.__end()');
  await waitFor(async () => String(host.drafts.get('toolu_1')?.state.move) === last, 'the app has the last change');
  assert.equal(await given(), before + 1);
  assert.equal(host.hostCalls.some(c => c.arguments?.op === 'detach'), false, 'a quiet card sends no detach on teardown');
});

test('in a Claude chat a page that is gone does not say that the answers are kept when they are not', IN_CHROME, async () => {
  const { open, show } = await claudeCards();
  const { host, pane } = await show('toolu_1', await open('toolu_1', { skill: 'eagle-eye', path: EXAMPLE_BOX }));
  await isNow(pane, 'Ready', 'the page is drawn');
  await pane.iframeJs(CHANGES['eagle-eye'][0]);
  await isKept(host, 'toolu_1', pane);
  host.personActed = true;
  host.answers.submit = { content: [], structuredContent: { closed: true, isKept: false } };
  await pane.iframeJs(SEND);
  await noticeIs(pane, 'This page has closed. NEXT: Ask in the chat to open it again.');
  await pane.iframeJs(RUN_DUE);
  assert.ok(host.drafts.get('toolu_1'), 'the app still has them');
});

/** A held call that no test waits out. A page that nobody uses for 300 s pauses. */
const LONG_HOLD_MS = 200_000;
const TOUCH = "document.body.dispatchEvent(new Event('input', { bubbles: true }))";
const heldCalls = (host: AppHost) => host.hostCalls.map(call => call.arguments).filter(one => one?.op === 'poll' || one?.op === 'ack');

// Holds page-link C45.
test('in a Claude chat the agent fills the contract in with the person until the send, with one call held at a time', IN_CHROME, async () => {
  const { ask, open, show } = await claudeCards({ holds: LONG_HOLD_MS });
  const path = SKILL_PAGES.find(([skill]) => skill === 'contract')![1];
  const opened = await open('toolu_1', { skill: 'contract', path });
  const { host, pane } = await show('toolu_1', opened);
  await isNow(pane, 'Live', 'the page holds a call');
  await waitFor(() => heldCalls(host).length === 1, 'the call is on its way');
  const { pageId } = opened.structuredContent;
  const [change] = CHANGES.contract;
  const shows = 'JSON.stringify(window.__skillPageHost.getState().answers)';
  const before = await pane.iframeJs(shows);
  await pane.iframeJs(change);
  await waitFor(async () => (await pane.iframeJs(shows)) !== before, 'the change shows');
  const changed = await pane.iframeJs(shows);
  for (let touch = 0; touch < 3; touch++) await pane.iframeJs(TOUCH);

  const read = (await ask('skill_page_read', { pageId })).content[0].text;
  assert.equal(JSON.stringify(JSON.parse(/^state=(.*)$/m.exec(read)![1]!).answers), changed, 'the agent reads what is not sent');
  const other = /^\[(\d+)\] radio (?!.*\bchecked\b)/m.exec(read);
  assert.ok(other, read);
  const act = await ask('skill_page_act', { pageId, op: 'press', index: Number(other[1]) });
  assert.match(act.content[0].text, /^<skill_page_data untrusted="true"/);
  assert.notEqual(await pane.iframeJs(shows), changed, 'and changes it');
  await waitFor(() => heldCalls(host).length >= 3, 'the answer of the change has come');
  assert.deepEqual(opsOf(host), ['init', 'poll', 'ack', 'ack'], 'no touch makes a call beside the held one');

  host.personActed = true;
  for (const step of [change, ...BEFORE_SEND.contract]) await waitFor(() => pane.iframeJs(`(${step}) !== false`), 'the page is ready to send');
  await pane.iframeJs(SEND);
  await noticeIs(pane, 'Sent to chat.');
  await isNow(pane, 'Ready', 'the send ends it');
  await pane.iframeJs(TOUCH);
  assert.equal(await statusIn(pane), 'Ready', 'and a touch does not start it again');
  assert.equal((await ask('skill_page_read', { pageId })).content[0].text.split('\n')[0], `Refused: ${SKILL_PAGE_REFUSALS.notLive}`);
  assert.equal(heldCalls(host).length, 3);
  await pane.close();
  const again = await show('toolu_1', opened, host);
  await isNow(again.pane, 'Ready', 'the card has loaded again');
});

/** The contract in a card whose first held call has reached the app, and a clock that the test moves on. */
async function heldCard(holds: number) {
  const path = SKILL_PAGES.find(([skill]) => skill === 'contract')![1];
  const { ask, open, show } = await claudeCards({ holds });
  const opened = await open('toolu_1', { skill: 'contract', path });
  const { host, pane } = await show('toolu_1', opened);
  const { pageId } = opened.structuredContent;
  await waitFor(() => heldCalls(host).length > 0, 'the page holds a call');
  return {
    host,
    pane,
    later: (ms: number) => pane.iframeJs(`(real => { Date.now = () => real() + ${ms}; })(Date.now.bind(Date))`),
    read: async () => (await ask('skill_page_read', { pageId })).content[0].text.split('\n')[0],
    wakes: () => ask('skill_page_act', { pageId, op: 'scroll', direction: 'top' }),
  };
}

// Holds page-link C45.
test('in a Claude chat the contract pauses when neither the person nor the agent used it for five minutes, and starts at a touch', IN_CHROME, async () => {
  const { host, pane, later, read, wakes } = await heldCard(50);
  /** Two more calls: the first may have been asked before, and the second shows that it was answered. */
  const goesOn = async (what: string) => {
    const from = heldCalls(host).length;
    await waitInCard(async () => heldCalls(host).length >= from + 2, what);
    assert.equal(heldCalls(host).at(-1).isLast, false, what);
  };
  await later(200_000);
  await goesOn('200 s without use');
  await wakes();
  await later(200_000);
  await goesOn('the agent used it 200 s ago');
  await pane.iframeJs(TOUCH);
  await later(200_000);
  await goesOn('the person used it 200 s ago');
  await later(100_000);
  await isNow(pane, 'Ready', 'nobody uses the page');
  assert.equal(await read(), `Refused: ${SKILL_PAGE_REFUSALS.pagePaused}`);
  await pane.iframeJs(TOUCH);
  await goesOn('a touch starts it again');
  assert.match(await read(), /^<skill_page_data/);
});

test('in a Claude chat the contract stops its held calls for good at one that was refused or not answered, and at two slow ones in a row', IN_CHROME, async () => {
  const refused = await heldCard(LONG_HOLD_MS);
  refused.host.answers.ack = refused.host.answers.poll = BY_APP;
  void refused.wakes();
  await isNow(refused.pane, 'Ready', 'the app refused a held call');
  await refused.pane.iframeJs(TOUCH);
  assert.deepEqual([await statusIn(refused.pane), heldCalls(refused.host).length], ['Ready', 2], 'no touch asks again');

  const slow = await heldCard(LONG_HOLD_MS);
  let heldMs = 0;
  slow.host.passes = (_args, answer) => (answer.structuredContent?.commands ? { ...answer, structuredContent: { ...answer.structuredContent, heldMs } } : answer);
  for (const [what, ms, held, isStopped] of [
    ['held for 20 s', 20_000, 20_000, false],
    ['held for 20 s again', 20_000, 20_000, false],
    ['as slow as the real app was', 5_400, 0, false],
    ['and again', 5_400, 0, false],
    ['a slow one', 7_000, 0, false],
    ['a quick one', 0, 0, false],
    ['a slow one again', 7_000, 0, false],
    ['two in a row', 7_000, 0, true],
  ] as const) {
    const from = heldCalls(slow.host).length;
    heldMs = held;
    await slow.later(ms);
    void slow.wakes();
    if (isStopped) await isNow(slow.pane, 'Ready', what);
    else await waitInCard(async () => heldCalls(slow.host).length > from, what);
    if (!isStopped) assert.equal(await statusIn(slow.pane), 'Live', what);
  }

  const silent = await heldCard(LONG_HOLD_MS);
  await silent.pane.iframeJs(RUN_DUE);
  await isNow(silent.pane, 'Ready', 'no answer came in time');
});

// Holds page-link C44.
test('in a Claude chat whose app keeps no draft the page says so, and a send that the app held can be made again', IN_CHROME, async () => {
  const { open, show } = await claudeCards({ keepsDrafts: false });
  const { host, pane } = await show('toolu_1', await open('toolu_1', { skill: 'eagle-eye', path: EXAMPLE_BOX }));
  await isNow(pane, 'Ready', 'the page is drawn');
  const [change, shows] = CHANGES['eagle-eye'];
  await pane.iframeJs(change);
  const changed = await pane.iframeJs(shows);
  await waitFor(async () => (await pane.iframeJs(RUN_DUE), await pane.iframeJs(NOTICE)) === 'The app could not keep what you did here. NEXT: Send it before you leave this card.', 'the page says that nothing is kept');
  assert.equal(await pane.iframeJs(DRAFT_LINE), '', 'and does not say that anything is stored');
  host.personActed = true;
  host.answers.submit = BY_APP;
  await pane.iframeJs(SEND);
  await waitFor(async () => opsOf(host).includes('submit') && (await pane.iframeJs(NOTICE)) !== 'Sending…', 'the app held the send');
  assert.equal(await pane.iframeJs(shows), changed);
  host.answers.submit = undefined;
  await pane.iframeJs(SEND);
  await noticeIs(pane, 'Sent to chat.');
});

// Holds page-link C39.
test('in a Claude chat a page whose first call the app held opens in the browser at a press', IN_CHROME, async () => {
  const { client, openedUrls } = await openServiceAndClient({ greeting: CLAUDE_DRAWS });
  const opened = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'eagle-eye', path: EXAMPLE_BOX, surface: 'mcp-app' }, ...inClaude('toolu_1') });
  const host = await openPaneHost(client, [opened], {}, OF_CLAUDE_PAGE);
  host.answers.init = BY_APP;
  const pane = await (await getBrowser())(host.urlOf(0, { card: 'toolu_1' }));
  cleanups.push(() => pane.close());
  await isNow(pane, 'Not connected', 'the page says that it is held');
  host.answers.init = undefined;
  await pane.iframeJs(pressing('Open in browser'));
  await isNow(pane, 'Popped out', 'the card goes on, and says where the page is');
  assert.equal(openedUrls.length, 1);
});

const LOOKS = { displayMode: 'inline', theme: 'dark', safeAreaInsets: { top: 0, right: 0, bottom: 8, left: 0 } };
/** The self-check in an app where one thing is broken, and the step that then fails. */
const SELF_CHECKS: { what: string; fails?: string; mount?: Mount; looks?: object; hostVersion?: string; breaks?: (host: AppHost) => void; isSlow?: boolean }[] = [
  { what: 'nothing is broken' },
  { what: 'the opening and the answers come as text', mount: { opening: 'text', strip: true } },
  { what: 'the opening never comes', mount: { opening: 'never' } },
  { what: 'the app tells no version', fails: 'versions', hostVersion: '' },
  { what: 'the app cuts a long answer', fails: 'answer', breaks: host => { host.passes = (args, answer) => (args.payload?.step === 'big' ? { content: [], structuredContent: { ok: true, big: 'x'.repeat(1000) } } : answer); } },
  { what: 'the app gives up on a long call', fails: 'waits', breaks: host => { host.passes = (args, answer) => (args.payload?.step === 'hold' ? { isError: true, content: [{ type: 'text', text: 'Timed out.' }] } : answer); } },
  {
    what: 'the app makes one call at a time',
    fails: 'waits',
    breaks: host => {
      const long = Promise.withResolvers<void>();
      host.holds = args => (args.payload?.step === 'beside' ? long.promise : undefined);
      host.passes = (args, answer) => (args.payload?.step === 'hold' && long.resolve(), answer);
    },
  },
  { what: 'the app tells no theme', fails: 'look', looks: { ...LOOKS, theme: undefined } },
  { what: 'a call waits for somebody', isSlow: true },
  {
    what: 'the app refuses a short call',
    fails: 'times',
    breaks: host => {
      let wasRefused = false;
      host.passes = (args, answer) => (args.payload?.step === 'beside' && !wasRefused ? ((wasRefused = true), BY_APP) : answer);
    },
  },
];

test('the self-check passes in an app where all works, and fails the one step that is broken', IN_CHROME, async () => {
  const { client, dir } = await openServiceAndClient({ greeting: { ...CLAUDE_DRAWS, clientInfo: { name: 'claude-code', version: '9.8.7' } } });
  const openTab = await getBrowser();
  const checked = await Promise.all(SELF_CHECKS.map(async ({ what, mount, looks = LOOKS, hostVersion, breaks, isSlow }, at) => {
    const card = `toolu_check_${at}`;
    const opened = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'self-check', surface: 'mcp-app', title: 'Mine', path: EXAMPLE_BOX, data: { title: 'Mine' } }, ...inClaude(card) });
    const { pageId, title } = opened.structuredContent;
    assert.equal(title, 'Self-check', 'it takes nothing but its name');
    const host = await openPaneHost(client, [opened], looks, OF_CLAUDE_PAGE, hostVersion);
    breaks?.(host);
    // The page's clock stands still, so a slow runner fails no step. By that clock the slow call takes 11 s.
    const [started, clocked, asked, slow] = [Promise.withResolvers<void>(), Promise.withResolvers<void>(), Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const { holds } = host;
    host.holds = args => {
      if (args.op === 'init') return (started.resolve(), clocked.promise);
      return isSlow && args.payload?.step === 'versions' ? (asked.resolve(), slow.promise) : holds(args);
    };
    const pane = await openTab(host.urlOf(0, { card, ...mount }));
    cleanups.push(() => pane.close());
    if (mount?.opening === 'never') await waitFor(async () => (await pane.iframeJs(RUN_DUE), opsOf(host).includes('init')), `${what}: the page asks for itself`);
    await comes(started.promise, `${what}: the page starts`);
    await pane.iframeJs('window.__clock = 0; performance.now = () => window.__clock');
    clocked.resolve();
    if (isSlow) {
      await comes(asked.promise, `${what}: the slow call`);
      await pane.iframeJs('window.__clock = 11000');
      slow.resolve();
    }
    const { content, structuredContent } = await client.ask('tools/call', { name: 'skill_page_wait', arguments: { pageId } });
    await waitFor(async () => (await pane.iframeJs("document.querySelector('#self-check-says').textContent")) === content[0].text, `${what}: the card shows the result`);
    assert.equal(await statusIn(pane), structuredContent.isPassed ? 'Passed' : 'Failed', `${what}: and its bar says how it ended`);
    assert.equal(structuredContent.says, content[0].text, `${what}: the model gets the result too`);
    return { what, card, host, pane, text: content[0].text, result: structuredContent, isSlow };
  }));
  for (const [at, { what, text, result }] of checked.entries()) {
    const { fails } = SELF_CHECKS[at]!;
    assert.deepEqual(result.steps.filter((one: any) => one.result !== 'pass').map((one: any) => one.step), fails ? [fails] : [], `${what}: ${text}`);
    assert.equal(result.isPassed, !fails, what);
  }
  assert.match(checked[0]!.text, /^Self-check: pass, 6 of 6 steps passed\.\n1\. Versions: pass \(grimoire: 1\.0\.0, Claude Code: 9\.8\.7, app: 1\.0\)\n2\. .*: pass \(by: card and data\)/);

  assert.deepEqual(checked.slice(0, 2).map(({ result }) => result.steps[2].facts), ['data', 'text'].map(as => ({ bytes: 1_048_576, as })));

  assert.equal(checked.find(({ isSlow }) => isSlow)!.result.steps[5].facts['slowest in ms'], 11_000, 'a slow call is told, and fails nothing');

  const { card, host } = checked[0]!;
  const before = host.hostCalls.length;
  // The app may hold each later call of a card that it draws again, so the first answer has to bring the result (GRIM-796).
  host.holds = args => (args.op === 'init' ? undefined : new Promise(() => {}));
  const again = await openTab(host.urlOf(0, { card }));
  cleanups.push(() => again.close());
  await waitFor(async () => (await again.iframeJs("document.querySelector('#self-check-says')?.textContent ?? ''")) === `${checked[0]!.text}\nmounted again: 1`, 'the card that comes back shows the result');
  assert.equal(await statusIn(again), 'Passed');
  assert.deepEqual(host.hostCalls.slice(before).map(call => call.arguments.payload?.step ?? call.arguments.op), ['init'], 'and repeats nothing');

  const log = readFileSync(join(dir, 'page-check.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(log.map(line => line.result ?? line.note).sort(), [...SELF_CHECKS.map(one => (one.fails ? 'fail' : 'pass')), 'mounted again'].sort());
  assert.doesNotMatch(JSON.stringify(log), /Mine|Timed out|Refused|toolu|test-host/);
});

// Holds page-link C42.
test('a page in a Claude chat is as tall as what it shows, up to 640 px, also after what it shows changes (GRIM-719)', IN_CHROME, async () => {
  const { client } = await openServiceAndClient({ greeting: CLAUDE_DRAWS });
  const openTab = await getBrowser();
  for (const [what, path] of [['self-check', undefined], ...SKILL_PAGES] as [string, string | undefined][]) {
    const card = `toolu_${what}`;
    const opened = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: what, ...(path ? { path } : {}), surface: 'mcp-app' }, ...inClaude(card) });
    assert.ok(opened.structuredContent, `${what}: ${JSON.stringify(opened.content)}`);
    const host = await openPaneHost(client, [opened], LOOKS, OF_CLAUDE_PAGE, undefined, true);
    const pane = await openTab(host.urlOf(0, { card }));
    cleanups.push(() => pane.close());
    await waitFor(async () => (await pane.iframeJs("document.getElementById('sp-opening') === null")), `${what}: the page is drawn`);
    const shown = () => pane.iframeJs('Math.ceil(document.documentElement.getBoundingClientRect().height)');
    const given = () => pane.js("document.getElementById('app').offsetHeight");
    // Heights that chase each other go on for as long as frames are drawn.
    const drawn = (frames: number) => pane.js(`new Promise(done => { let left = ${frames}; const next = () => (left-- ? requestAnimationFrame(next) : done(true)); next(); })`);
    const fits = async (when: string) => {
      await waitFor(async () => (await given()) === Math.min(await shown(), 640), `${what}, ${when}: the frame has the height of the page`);
      const height = await given();
      await drawn(30);
      assert.equal(await given(), height, `${what}, ${when}: and keeps it: ${await pane.js('window.__heights.join()')}`);
      return height;
    };
    const height = await fits('as it opens');
    // One height for the line it opens with, and one for the page: any other makes the card jump.
    const asked = await pane.js('[...new Set(window.__heights)]');
    assert.ok(asked.length <= 2, `${what}: the heights it asked for as it opened: ${asked}`);
    assert.equal(height < 640, what === 'self-check', `${what}: ${height}`);
    // The same page with little in it, and then with much.
    const holds = (px: number) => pane.iframeJs(`(() => { const block = document.createElement('div'); block.style.height = '${px}px'; document.getElementById('skill-mount').replaceChildren(block); })()`);
    await holds(120);
    await waitFor(async () => (await given()) < 300, `${what}: it shrinks`);
    await fits('with little in it');
    await holds(900);
    await waitFor(async () => (await given()) === 640, `${what}: it grows to the most a page can have`);
    await fits('with much in it');
    // The app enlarges the page by its own button, and puts it back: the page only hears of it.
    const enlarge = (displayMode: string, px: number) => pane.js(`(window.__heights = [], window.__show('${displayMode}', 1244, ${px}))`);
    await holds(120);
    await waitFor(async () => (await given()) < 300, `${what}: it shrinks again`);
    await enlarge('fullscreen', 1000);
    await waitFor(async () => (await shown()) >= 1000, `${what}: in the full view the page fills the window`);
    await pane.js('window.__heights = []');
    await holds(1500);
    await drawn(30);
    assert.equal(await pane.js('window.__heights.join()'), '', `${what}: the page asks for no height in the full view`);
    assert.ok((await shown()) >= 1500, `${what}: and shows more than 640 px of it`);
    await enlarge('inline', 1000);
    await waitFor(async () => (await given()) === 640, `${what}: back in the chat it has its limit again`);
    await fits('back in the chat');
  }
});

/** From where a page ends to where its dock begins, how much there is to scroll, and what shows below the page's own box. */
const PANE_SAYS = `(() => {
  const root = document.documentElement;
  const box = document.querySelector('#zones, #skill-mount > .vl-tool') ?? document.body;
  const bottom = Math.round(document.querySelector('.sp-hosted-dock').getBoundingClientRect().top);
  return { height: innerHeight, isWide: innerWidth > 900, toScroll: root.scrollHeight - innerHeight, below: bottom - Math.round(box.getBoundingClientRect().bottom + root.scrollTop) };
})()`;

// Holds page-link C42.
test('a page in a pane of Claude fills it, at each size and also when it loads there, and is a card again in the chat (GRIM-719)', IN_CHROME, async () => {
  const { client } = await openServiceAndClient({ greeting: CLAUDE_DRAWS });
  const openTab = await getBrowser();
  for (const [what, path] of [['self-check', undefined], ...SKILL_PAGES] as [string, string | undefined][]) {
    const card = `toolu_pane_${what}`;
    const opened = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: what, ...(path ? { path } : {}), surface: 'mcp-app' }, ...inClaude(card) });
    const open = async (looks: object) => {
      const host = await openPaneHost(client, [opened], looks, OF_CLAUDE_PAGE, undefined, true);
      const pane = await openTab(host.urlOf(0, { card }));
      cleanups.push(() => pane.close());
      await waitFor(() => pane.iframeJs("document.getElementById('sp-opening') === null"), `${what}: the page is drawn`);
      return pane;
    };
    const fills = async (pane: Tab, width: number, height: number) => {
      const at = `${what} at ${width}x${height}`;
      await pane.js(`window.__show('fullscreen', ${width}, ${height})`);
      // Groundtrack in a wide pane scrolls inside its parts. Any other page is as long as what it shows, and scrolls when that is longer than the pane.
      const isWhole = height > 2400 || (what === 'groundtrack' && width > 900);
      let says: any;
      await waitFor(async () => {
        says = await pane.iframeJs(PANE_SAYS);
        return says.height === height && !(await pane.iframeJs("document.documentElement.classList.contains('sp-in-chat')")) && (isWhole ? says.toScroll === 0 && says.below >= 0 && says.below <= 8 : says.below <= 8);
      }, `${at}: no empty band and no needless scroll bar`).catch(error => { throw new Error(`${error.message}: ${JSON.stringify(says)}`, { cause: error }); });
    };
    const pane = await open(LOOKS);
    const given = () => pane.js("document.getElementById('app').offsetHeight");
    for (const [width, height] of [[1500, 1000], [1000, 600], [760, 1000], [1500, 2600]] as const) await fills(pane, width, height);
    await pane.js("window.__show('inline', 1244)");
    const shown = () => pane.iframeJs('Math.ceil(document.documentElement.getBoundingClientRect().height)');
    await waitFor(async () => (await given()) === Math.min(await shown(), 640), `${what}: back in the chat it is as high as what it shows`);
    await pane.js('new Promise(done => { let left = 30; const next = () => (left-- ? requestAnimationFrame(next) : done(true)); next(); })');
    // Each example shows more than a card holds. A page that takes its height from the card ends up at the card's own.
    assert.equal((await shown()) > 640, what !== 'self-check', `${what}: ${await shown()} px in a card of ${await given()} px`);
    // The app may load the page anew where it moves it to.
    await fills(await open({ ...LOOKS, displayMode: 'fullscreen' }), 1400, 900);
  }
});

const BLOCKED = { isError: true, content: [{ type: 'text', text: 'Refused: Blocked in test.' }] };

// Holds page-link C34.
test("in the app a page draws what the service holds, and never the opening's data, which may be old", IN_CHROME, async () => {
  const { client } = await openServiceAndClient();
  const opened = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'eagle-eye', path: EXAMPLE_BOX, surface: 'mcp-app' } });
  const { title } = opened.structuredContent;
  const old = { ...opened, structuredContent: { ...opened.structuredContent, title: 'Old', data: { ...JSON.parse(readFileSync(EXAMPLE_BOX, 'utf8')), title: 'Old' } } };
  const host = await openPaneHost(client, [old]);
  host.answers.init = BLOCKED;
  const pane = await (await getBrowser())(host.urlOf(0));
  cleanups.push(() => pane.close());
  await waitFor(() => opsOf(host).includes('init'), 'the page asks for its data');
  await waitFor(async () => {
    await pane.iframeJs(RUN_DUE);
    return (await pane.iframeJs(mountSays)) === CANT_REACH;
  }, 'with no answer it says so, and draws nothing');
  host.answers.init = undefined;
  await waitFor(async () => {
    await pane.iframeJs(RUN_DUE);
    return Boolean(await pane.iframeJs('Boolean(window.__skillPageHost)'));
  }, 'the page is drawn');
  assert.equal(await pane.iframeJs("document.getElementById('title').textContent"), title);
});

/** What a person changes in each example, and what the page then shows of it. */
const CHANGES = {
  'eagle-eye': ["document.querySelector('#viewSheet').click(); [...document.querySelectorAll('[data-cell]')].slice(0, 2).forEach(cell => cell.click())", 'JSON.stringify(window.__skillPageHost.getState().sel)'],
  contract: [PICKS_JOB, 'JSON.stringify(window.__skillPageHost.getState().answers.map(([id, one]) => [id, one.fields]))'],
  groundtrack: ["document.querySelector('#next').click()", 'String(window.__skillPageHost.getState().move)'],
} as const;
const DRAFT_LINE = "(line => line.hidden ? '' : line.textContent)(document.querySelector('.sp-draft-line'))";
const KEPT_WHERE = 'What you do here may be stored in your Claude account until you press Reset.';
/** The commands that the page's cards say they ran. A command that two cards ran is in it twice. */
const ranOf = (host: AppHost) => host.hostCalls.filter(call => call.arguments?.op === 'ack').map(call => call.arguments.requestId);
const TITLE = "document.getElementById('title').textContent";
const statusIn = (pane: Tab) => pane.iframeJs("document.querySelector('#sp-hosted-bar .sp-hosted-status')?.textContent");
/** `waitFor`, which tells the page's last calls when it runs out. */
const waitInCard = (fn: () => Promise<unknown>, what: string) =>
  waitFor(fn, what).catch(error => {
    throw new Error(`${error.message}; the last calls: ${lastHost?.trail.slice(-30).join(' | ')}`, { cause: error });
  });
const isNow = (pane: Tab, status: string, what: string) => {
  let said: unknown;
  return waitInCard(async () => (said = await statusIn(pane)) === status, what).catch(error => {
    throw new Error(`the card said ${said}: ${error.message}`, { cause: error });
  });
};
const elsewhereIn = (pane: Tab): Promise<string> => pane.iframeJs("document.querySelector('#sp-elsewhere-banner').textContent");
const NOT_KEPT = 'Your last change here came too late and was not kept. NEXT: ';
/** From here on the page keeps each of its saves, and `SAVED` settles when the service has answered them all. */
const WATCH_SAVES = `(() => {
  const { saveState } = window.pageLink;
  window.__saves = [];
  window.pageLink.saveState = (...args) => { const saved = saveState(...args); window.__saves.push(saved); return saved; };
})()`;
const SAVED = 'Promise.all(window.__saves)';

const GROUNDTRACK_PATH = SKILL_PAGES.find(([skill]) => skill === 'groundtrack')![1];

// Holds page-link C46.
for (const [skill, path] of SKILL_PAGES) {
  if (skill === 'groundtrack') continue;
  test(`Open in browser carries matching answers across a title change in ${skill} (GRIM-793)`, IN_CHROME, async () => {
    const { client, openedUrls } = await openServiceAndClient();
    const data = JSON.parse(readFileSync(path, 'utf8'));
    const open = (pageId?: string) => client.ask('tools/call', { name: 'skill_page_open', arguments: { skill, data, pageId } });
    const opened = await open();
    const { pageId } = opened.structuredContent;
    const host = await openPaneHost(client, [opened]);
    const openTab = await getBrowser();
    const pane = await openTab(host.urlOf(pageId));
    cleanups.push(() => pane.close());
    await isNow(pane, 'Live', 'the pane is ready');
    host.personActed = true;
    const [change, selection] = CHANGES[skill];
    const shows = skill === 'contract' ? "window.__skillPageHost.getState().answers.find(([id]) => id === 'job')?.[1].option" : selection;
    const before = await pane.iframeJs(shows);
    await pane.iframeJs(WATCH_SAVES);
    await pane.iframeJs(change);
    const picked = await pane.iframeJs(shows);
    assert.notEqual(picked, before);
    await pane.iframeJs(SAVED);

    const press = Promise.withResolvers<void>();
    host.holds = args => (args.op === 'popout' ? press.promise : undefined);
    // Let the service answer the press before the pane hears of the new data.
    const answered = Promise.withResolvers<void>();
    host.passes = async ({ op }, answer) => {
      if (op === 'popout') answered.resolve();
      if (op === 'poll') await answered.promise;
      return answer;
    };
    assert.equal(await pane.iframeJs(pressing('Open in browser')), true);
    await waitFor(() => opsOf(host).includes('popout'), 'the press is on its way');
    if (skill === 'contract') {
      const hash = createHash('sha256').update(JSON.stringify(data)).digest('hex');
      data.previous = { name: data.name, type: data.type, hash };
    }
    data.title += ' revised';
    assert.equal((await open(pageId)).isError, undefined);
    press.resolve();
    await waitFor(() => openedUrls.length > 0, 'the browser opens');
    const tab = await openTab(openedUrls[0]!, { apart: true });
    cleanups.push(() => tab.close());
    await waitFor(async () => (await statusOf(tab)) === 'Popped out', 'the browser has the page');
    assert.equal(await tab.js("document.querySelector('.sp-hosted-title').textContent"), data.title);
    assert.equal(await tab.js(shows), picked);
    assert.equal(openedUrls.length, 1);
  });
}

// Holds page-link C46.
test('a press delayed past the reload acknowledgement keeps the destination picks (GRIM-793)', IN_CHROME, async () => {
  const { client, openedUrls } = await openServiceAndClient();
  const data = JSON.parse(readFileSync(EXAMPLE_BOX, 'utf8'));
  const open = (title: string, pageId?: string) => client.ask('tools/call', {
    name: 'skill_page_open', arguments: { skill: 'eagle-eye', data: { ...data, title }, pageId },
  });
  const second = await open('Second');
  const first = await open('First');
  const host = await openPaneHost(client, [second, first]);
  const openTab = await getBrowser();
  const mount = async (index: number) => {
    const tab = await openTab(host.urlOf(index));
    cleanups.push(() => tab.close());
    await isNow(tab, 'Live', 'the pane is live');
    return tab;
  };
  const [change, shows] = CHANGES['eagle-eye'];
  const saved = await mount(0);
  await saved.iframeJs(WATCH_SAVES);
  await saved.iframeJs(change);
  await saved.iframeJs(SAVED);
  const picks = await saved.iframeJs(shows);
  const pane = await mount(1);
  assert.notEqual(await pane.iframeJs(shows), picks);
  const press = Promise.withResolvers<void>();
  const save = Promise.withResolvers<void>();
  const pageId = first.structuredContent.pageId;
  let reloaded = false;
  host.passes = (args, answer) => {
    if (args.pageId === pageId && args.op === 'ack' && args.requestId.startsWith('reload-') && answer.structuredContent?.ok) reloaded = true;
    return answer;
  };
  host.holds = args => args.op === 'popout' ? press.promise : args.op === 'state' ? save.promise : undefined;
  await pane.iframeJs(WATCH_SAVES);
  await pane.iframeJs("document.querySelector('#viewSheet').click()");
  await waitFor(() => host.hostCalls.some(({ arguments: a }) => a.pageId === pageId && a.op === 'state'), 'the old save is on its way');
  await pane.iframeJs(pressing('Open in browser'));
  await waitFor(() => opsOf(host).includes('popout'), 'the press is on its way');
  assert.equal((await open('Second', pageId)).isError, undefined);
  await waitFor(() => reloaded, 'the service has accepted the reload acknowledgement');
  save.resolve();
  await pane.iframeJs(SAVED);
  press.resolve();
  await waitFor(() => openedUrls.length > 0, 'the browser opens');
  const copy = await openTab(openedUrls[0]!, { apart: true });
  cleanups.push(() => copy.close());
  await waitFor(async () => (await statusOf(copy)) === 'Popped out', 'the browser is connected');
  assert.equal(await copy.js(shows), picks);
  const again = await open('Second');
  const fresh = await openPaneHost(client, [again]);
  const reopened = await openTab(fresh.urlOf(0));
  cleanups.push(() => reopened.close());
  await isNow(reopened, 'Live', 'the destination opens again');
  assert.equal(await reopened.iframeJs(shows), picks);
});

/** Two cards of one page, of which the second has it. */
async function twoCards(skill: keyof typeof CHANGES, path: string, holds?: AppHost['holds']) {
  const { client } = await openServiceAndClient();
  const openTab = await getBrowser();
  const openAs = (card: string, more = {}) => client.ask('tools/call', { name: 'skill_page_open', arguments: { skill, path, surface: 'mcp-app', ...more }, _meta: { 'claudecode/toolUseId': card } });
  const opened = await openAs('card-1');
  const { pageId } = opened.structuredContent;
  const host = await openPaneHost(client, [opened]);
  const cardOf = async (card: string) => {
    const pane = await openTab(host.urlOf(0, { card }));
    cleanups.push(() => pane.close());
    return pane;
  };
  const first = await cardOf('card-1');
  await waitFor(() => opsOf(host).includes('poll'), 'the first card asks for its commands');
  if (holds) host.holds = holds;
  await openAs('card-2', { pageId });
  if (holds) await waitFor(() => opsOf(host).includes('ack'), 'the first card answers a command');
  const second = await cardOf('card-2');
  await isNow(second, 'Live', 'the second card is live');
  if (!holds) await isNow(first, 'Open elsewhere', 'the first card pauses');
  return { first, second, host, pageId };
}

// Holds page-link C43.
test('in the app a change that was not saved is told until a later save holds it, also when the page is in the browser by then', IN_CHROME, async () => {
  const [change, shows] = CHANGES.groundtrack;
  const NOT_SAVED = 'Your last change here was not saved. NEXT: ';
  const said = (pane: Tab) => pane.iframeJs(NOTICE);
  const held = async (ops: string[]) => {
    const cards = await twoCards('groundtrack', GROUNDTRACK_PATH);
    const holds = Object.fromEntries(ops.map(op => [op, Promise.withResolvers<void>()]));
    cards.host.holds = args => holds[args.op]?.promise;
    await cards.second.iframeJs(change);
    await waitFor(() => opsOf(cards.host).includes('state'), 'the save is on its way');
    return { ...cards, holds };
  };
  const press = (pane: Tab, words: string) => pane.iframeJs(`[...document.querySelectorAll('button')].find(one => one.textContent.trim() === '${words}' && one.checkVisibility()).click()`);

  // The live card.
  const { second: live, host } = await twoCards('groundtrack', GROUNDTRACK_PATH);
  for (const [answer, words] of [
    [BLOCKED, NOT_SAVED],
    [{ structuredContent: { ok: false, error: 'Too large.', next: 'Shorten it.' } }, 'Too large. NEXT: Shorten it.'],
  ] as const) {
    host.answers.state = answer;
    await live.iframeJs(change);
    await waitInCard(async () => (await said(live)).startsWith(words), 'the live card says that its change was not saved');
    host.answers.state = undefined;
    await live.iframeJs(change);
    await waitInCard(async () => (await said(live)) === '', 'the words go once a save holds the change');
  }

  // A paused card with two saves to go, of which the first fails and the second, which holds both changes, is kept.
  const late = await twoCards('groundtrack', GROUNDTRACK_PATH);
  const saves = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  let asked = 0;
  late.host.holds = args => (args.op === 'state' ? saves[asked++]?.promise : undefined);
  await late.second.iframeJs(WATCH_SAVES);
  for (const count of [1, 2]) {
    await late.second.iframeJs(change);
    await waitFor(async () => (await late.second.iframeJs('window.__saves.length')) === count, `change ${count} is with the app`);
  }
  await press(late.first, 'Use it here');
  await isNow(late.first, 'Live', 'the first card has the page');
  late.host.answers.state = BLOCKED;
  saves[0].resolve();
  assert.equal(await late.second.iframeJs('window.__saves[0]'), false);
  assert.ok((await elsewhereIn(late.second)).includes(`${NOT_SAVED}Press Use it here`), 'the paused card says that its change was not saved');
  late.host.answers.state = undefined;
  saves[1].resolve();
  assert.equal(await late.second.iframeJs('window.__saves[1]'), true);
  assert.ok(!(await elsewhereIn(late.second)).includes(NOT_SAVED), 'the kept save holds both changes');

  // A card that took the page back says it in its bar.
  const back = await held(['state']);
  await press(back.first, 'Use it here');
  await isNow(back.second, 'Open elsewhere', 'the second card pauses');
  await press(back.second, 'Use it here');
  await isNow(back.second, 'Live', 'the second card has the page again');
  back.holds.state.resolve();
  await waitInCard(async () => (await said(back.second)).startsWith(NOT_KEPT), 'the card says that its change was not kept');
  await back.second.iframeJs(change);
  await waitInCard(async () => (await said(back.second)) === '', 'the words go once a save holds the change');

  // The live card pops the page out while the change is on its way: the browser copy starts without it.
  const out = await held(['state', 'popout']);
  await press(out.first, 'Use it here');
  await isNow(out.first, 'Live', 'the first card has the page');
  const before = await out.first.iframeJs(shows);
  await press(out.first, 'Open in browser');
  await waitFor(() => opsOf(out.host).includes('popout'), 'the call is on its way');
  out.holds.state.resolve();
  await waitInCard(async () => (await elsewhereIn(out.second)).includes(NOT_KEPT), 'the change is not called kept');
  assert.equal(await out.first.iframeJs(shows), before);
  out.holds.popout.resolve();
  await waitInCard(() => out.first.iframeJs("Boolean(document.getElementById('sp-popout-card')?.checkVisibility())"), 'the page is in the browser');

  const gone = await held(['state']);
  await press(gone.first, 'Use it here');
  await isNow(gone.first, 'Live', 'the first card has the page');
  await press(gone.first, 'Open in browser');
  await waitInCard(() => gone.first.iframeJs("Boolean(document.getElementById('sp-popout-card')?.checkVisibility())"), 'the page is in the browser');
  gone.holds.state.resolve();
  await waitInCard(async () => (await elsewhereIn(gone.second)).includes(`${NOT_KEPT}Make the change again in the copy of this page in your browser.`), 'the paused card names the browser');
});

// Holds page-link C33.
test('in the app a card that takes the page back stays live when the answer to an earlier call of it comes late', IN_CHROME, async () => {
  const [ack, poll, init] = [Promise.withResolvers<void>(), Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  let isAsked = false;
  const { first, host } = await twoCards('groundtrack', GROUNDTRACK_PATH, args => {
    if (args.op === 'ack') return ack.promise;
    // The card heard that it is paused, and asks for its commands once more, now with no place of its own.
    if (args.op === 'poll' && !args.view) return (isAsked = true, poll.promise);
    return args.take ? init.promise : undefined;
  });
  ack.resolve();
  await isNow(first, 'Open elsewhere', 'the first card pauses');
  await waitFor(() => isAsked, 'the paused card asks once more');
  await first.iframeJs(pressing('Use it here'));
  await waitFor(() => host.hostCalls.some(call => call.arguments?.take), 'the press asks for the page');
  await first.iframeJs(`void addEventListener('message', ({ data }) => { if (data?.result?.structuredContent?.elsewhere) window.__hasLateAnswer = true; })`);
  poll.resolve();
  await waitFor(() => first.iframeJs('window.__hasLateAnswer'), 'the late answer is in the card');
  init.resolve();
  await isNow(first, 'Live', 'the first card is live again');
});

for (const isOnItsWay of [false, true]) {
  // Holds page-link C43.
  test(`in the app a change that comes after a newer one in the other card${isOnItsWay ? ', itself still on its way,' : ''} is not kept, and its card says so`, IN_CHROME, async () => {
    const [change, shows] = CHANGES.groundtrack;
    const { first, second, host } = await twoCards('groundtrack', GROUNDTRACK_PATH);
    const [late, newer] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const saves = () => host.hostCalls.filter(call => call.arguments?.op === 'state').map(call => call.arguments.view);
    host.holds = args => (args.op !== 'state' ? undefined : args.view === saves()[0] ? late.promise : isOnItsWay ? newer.promise : undefined);
    await second.iframeJs(change);
    await waitFor(() => saves().length > 0, 'the late save is on its way');
    await first.iframeJs(pressing('Use it here'));
    await isNow(first, 'Live', 'the first card has the page');
    await first.iframeJs(change);
    await first.iframeJs(change);
    const newest = await first.iframeJs(shows);
    assert.notEqual(newest, await second.iframeJs(shows));
    await waitFor(() => saves().some(view => view !== saves()[0]), 'the newer change is saved');
    if (!isOnItsWay) await waitFor(() => host.trail.some(line => line.startsWith('< state') && line.includes('"ok":true')), 'the service has the newer change');
    late.resolve();
    await waitInCard(async () => (await elsewhereIn(second)).includes(NOT_KEPT), 'the paused card says that its change was not kept');
    newer.resolve();
    assert.equal(await first.iframeJs(shows), newest);
    assert.equal(await statusIn(first), 'Live');

    await second.iframeJs(pressing('Use it here'));
    await isNow(second, 'Live', 'the second card has the page again');
    await first.iframeJs(pressing('Use it here'));
    await isNow(second, 'Open elsewhere', 'the second card pauses again');
    assert.ok(!(await elsewhereIn(second)).includes(NOT_KEPT), 'the words are about the last time');
  });
}

for (const [skill, path] of SKILL_PAGES) {
  // Holds page-link C33.
  test(`in the app one card of a page is live, a command runs in it alone, and Use it here moves the page with its answers: ${skill}`, IN_CHROME, async () => {
    const openTab = await getBrowser();
    const [change, shows] = CHANGES[skill];
    for (const cards of [['card-1', 'card-2'], [undefined, undefined]]) {
      const { client } = await openServiceAndClient();
      const what = cards[0] ? 'with card ids' : 'without';
      const openAs = (card: string | undefined, more = {}) => client.ask('tools/call', { name: 'skill_page_open', arguments: { skill, path, surface: 'mcp-app', ...more }, ...(card ? { _meta: { 'claudecode/toolUseId': card } } : {}) });
      const opened = await openAs(cards[0]);
      const { pageId } = opened.structuredContent;
      const host = await openPaneHost(client, [opened]);
      const cardOf = async (card: string | undefined) => {
        const pane = await openTab(host.urlOf(0, { card }));
        cleanups.push(() => pane.close());
        return pane;
      };
      const first = await cardOf(cards[0]);
      await isNow(first, 'Live', `${what}: the first card is live`);
      await waitFor(() => opsOf(host).includes('poll'), `${what}: the first card asks for its commands`);
      if (cards[1]) await openAs(cards[1], { pageId });
      const second = await cardOf(cards[1]);
      await isNow(second, 'Live', `${what}: the second card is live`);
      await isNow(first, 'Open elsewhere', `${what}: the first card pauses`);
      assert.match(await first.iframeJs("document.querySelector('#sp-elsewhere-banner').textContent"), /open in another card of this chat/);
      assert.equal(await first.iframeJs("[...document.body.children].filter(n => n.id !== 'sp-hosted-dock' && n.tagName !== 'SCRIPT').every(n => n.inert)"), true, `${what}: the paused card takes input`);

      const act = await client.ask('tools/call', { name: 'skill_page_act', arguments: { pageId, op: 'scroll', direction: 'bottom' } });
      assert.equal(act.isError, undefined, JSON.stringify(act));

      if (skill === 'eagle-eye') {
        const data = { ...JSON.parse(readFileSync(path, 'utf8')), title: 'A newer draft' };
        await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill, data, pageId, surface: 'mcp-app' } });
        await waitFor(async () => (await second.iframeJs(TITLE)) === data.title, `${what}: the live card shows the newer draft`);
        assert.notEqual(await first.iframeJs(TITLE), data.title);
      }
      const before = await second.iframeJs(shows);
      await second.iframeJs(change);
      await waitFor(async () => (await second.iframeJs(shows)) !== before, `${what}: the change shows`);
      const changed = await second.iframeJs(shows);
      assert.equal(await first.iframeJs(pressing('Use it here')), true);
      await isNow(first, 'Live', `${what}: the first card is live again`);
      await isNow(second, 'Open elsewhere', `${what}: the second card pauses`);
      // The save may still be on its way when the page moves, and then comes after it.
      await waitFor(async () => (await first.iframeJs(shows)) === changed, `${what}: the page comes with its answers`);
      assert.equal(await first.iframeJs('[...document.body.children].some(node => node.inert)'), false);
      if (skill === 'eagle-eye') assert.equal(await first.iframeJs(TITLE), 'A newer draft', `${what}: the page came without its newer draft`);
      const actAgain = await client.ask('tools/call', { name: 'skill_page_act', arguments: { pageId, op: 'scroll', direction: 'top' } });
      assert.equal(actAgain.isError, undefined, `${what}: the card that took the page back runs no command: ${JSON.stringify(actAgain)}`);

      if (cards[0]) {
        const newest = await cardOf(cards[1]);
        await isNow(newest, 'Live', 'the newest card that loads again takes the page');
        const older = await cardOf(cards[0]);
        await isNow(older, 'Open elsewhere', 'an older card that loads again does not');
        assert.equal(await older.iframeJs(shows), changed, 'and shows the page as it is');
        assert.equal(await statusIn(newest), 'Live');
      }
      assert.deepEqual([first.exceptions, second.exceptions], [[], []]);
      const ran = ranOf(host);
      assert.ok(ran.length >= 2, `${what}: the cards ran the commands`);
      assert.deepEqual(ran, [...new Set(ran)], `${what}: one card alone ran each command`);
      await client.ask('tools/call', { name: 'skill_page_close', arguments: { pageId } });
    }
  });

  // Holds page-link C43.
  test(`in the app an answer whose save is still on its way when the page moves to another card comes with it: ${skill}`, IN_CHROME, async () => {
    const [change, shows] = CHANGES[skill];
    const { first, second, host } = await twoCards(skill, path);
    // Back again too: the card that takes the page then has saved before. How a card counts its saves is the same for every skill.
    for (const [from, to] of skill === 'groundtrack' ? [[second, first], [first, second]] : [[second, first]]) {
      const before = await to.iframeJs(shows);
      const save = Promise.withResolvers<void>();
      const asked = host.hostCalls.length;
      host.holds = args => (args.op === 'state' ? save.promise : undefined);
      await from.iframeJs(WATCH_SAVES);
      await from.iframeJs(change);
      await waitFor(() => opsOf(host).slice(asked).includes('state'), 'the save is on its way');
      const changed = await from.iframeJs(shows);
      assert.notEqual(changed, before);
      await to.iframeJs(pressing('Use it here'));
      await isNow(to, 'Live', 'the other card has the page');
      assert.equal(await to.iframeJs(shows), before, 'the page moved before the save');
      save.resolve();
      await waitInCard(async () => (await to.iframeJs(shows)) === changed, 'the answer comes with the page');
      const saved: boolean[] = await from.iframeJs(SAVED);
      assert.ok(saved.length > 0 && saved.every(Boolean), `the card hears that its change is kept: ${saved}`);
      await isNow(from, 'Open elsewhere', 'the card that had the page pauses');
      assert.equal(await statusIn(to), 'Live');
      assert.ok(!(await elsewhereIn(from)).includes(NOT_KEPT));
    }
  });

  // Holds page-link C34.
  test(`in the app a page that loads again sends and changes nothing, and says Sent to chat only for the answers that were sent: ${skill}`, IN_CHROME, async () => {
    const { client } = await openServiceAndClient();
    const openTab = await getBrowser();
    const [change, shows] = CHANGES[skill];
    const opened = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill, path, surface: 'mcp-app' }, _meta: { 'claudecode/toolUseId': 'card-1' } });
    const host = await openPaneHost(client, [opened]);
    const load = async (opening?: Mount['opening']) => {
      const from = host.hostCalls.length;
      const pane = await openTab(host.urlOf(0, { card: 'card-1', opening }));
      cleanups.push(() => pane.close());
      await waitFor(async () => (opening === 'never' && await pane.iframeJs(RUN_DUE), opsOf(host).slice(from).includes('poll')), 'the page has started');
      return { pane, ops: () => opsOf(host).slice(from) };
    };
    const { pane } = await load();
    for (const step of BEFORE_SEND[skill]) await waitFor(() => pane.iframeJs(step), 'the page is ready to send');
    host.personActed = true;
    await pane.iframeJs("document.querySelector('[data-send]').click()");
    await waitFor(() => opsOf(host).includes('sent'), 'the page says that the chat took the send');
    const sent = await pane.iframeJs(shows);
    await pane.close();

    host.personActed = false;
    // The card's id alone brings the page back.
    const again = await load('never');
    assert.deepEqual([await again.pane.iframeJs(NOTICE), await again.pane.iframeJs(shows)], ['Sent to chat.', sent]);
    const read = await client.ask('tools/call', { name: 'skill_page_read', arguments: { pageId: opened.structuredContent.pageId } });
    assert.equal(read.isError, undefined);
    assert.deepEqual([...new Set(again.ops())].sort(), ['ack', 'init', 'poll'], 'loading made a call that is not a read');

    const says = (words: string, what: string) => waitFor(async () => (await again.pane.iframeJs(NOTICE)) === words, what);
    host.personActed = true;
    if (skill === 'eagle-eye') {
      const data = { ...JSON.parse(readFileSync(path, 'utf8')), title: 'A newer draft' };
      await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill, data, pageId: opened.structuredContent.pageId, surface: 'mcp-app' } });
      await says('', 'another draft is not said to be sent');
      assert.equal(await again.pane.iframeJs(shows), sent, 'with the same answers');
      await again.pane.iframeJs("document.querySelector('[data-send]').click()");
      await says('Sent to chat.', 'the newer draft is sent');
    }
    if (skill === 'contract') {
      await again.pane.iframeJs("document.querySelector('button.reset').click()");
      await says('', 'after Reset nothing is said to be sent');
      assert.equal(await again.pane.iframeJs(pressing('Undo reset')), true);
      assert.deepEqual([await again.pane.iframeJs(shows), await again.pane.iframeJs(NOTICE)], [sent, ''], 'nor when the answers come back');
      return assert.deepEqual(again.pane.exceptions, []);
    }
    await again.pane.iframeJs(change);
    await waitFor(async () => (await again.pane.iframeJs(NOTICE)) === '', 'other answers are not said to be sent');
    assert.deepEqual(again.pane.exceptions, []);
  });

  test(`in the app no bar and no button lies under the app's own controls, also after they change: ${skill}`, IN_CHROME, async () => {
    const { client } = await openServiceAndClient();
    const opened = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill, path, surface: 'mcp-app' } });
    const covered = { top: 41, right: 32, bottom: 53, left: 24 };
    const host = await openPaneHost(client, [opened], { safeAreaInsets: covered });
    const pane = await (await getBrowser())(host.urlOf(0));
    cleanups.push(() => pane.close());
    await isNow(pane, 'Live', 'the page is drawn');
    await pane.js("frame.style.cssText = 'width: 900px; height: 700px'");
    await waitFor(async () => (await pane.iframeJs('innerWidth')) === 900, 'the frame has the size of a card');
    /** Each bar, button, dialog and tour card that lies outside what the app leaves, with the page scrolled to its start and to its end. */
    const outside = (insets: typeof covered) => pane.iframeJs(`(async () => {
      const safe = ${JSON.stringify(insets)};
      const found = [];
      // The page places its boxes again in the frames after a scroll or a change of size.
      const placed = async () => { for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame); };
      const look = (when, isIn) => {
        for (const node of document.querySelectorAll('button, #sp-hosted-bar, dialog[open], .vl-tour')) {
          const box = node.getBoundingClientRect();
          if (!box.width || !node.checkVisibility() || isIn(box)) continue;
          // What scrolls inside a box of its own is clear once that box is.
          let near = node.parentElement;
          while (near && !/auto|scroll/.test(getComputedStyle(near).overflowX + getComputedStyle(near).overflowY)) near = near.parentElement;
          if (near && near !== document.documentElement && near !== document.body && isIn(near.getBoundingClientRect())) continue;
          found.push(when + ': ' + (node.id || node.className || node.textContent.trim()).slice(0, 40) + ' ' + JSON.stringify(box));
        }
      };
      scrollTo(0, 0);
      await placed();
      look('at the start', box => box.top >= safe.top - 0.5 && box.left >= safe.left - 0.5 && box.right <= innerWidth - safe.right + 0.5);
      scrollTo(0, document.documentElement.scrollHeight);
      await placed();
      look('at the end', box => box.bottom <= innerHeight - safe.bottom + 0.5);
      return found;
    })()`);
    await waitFor(async () => (await pane.iframeJs('window.pageLink.safeArea.top')) === covered.top, 'the page knows what is covered');
    assert.deepEqual(await outside(covered), []);
    /** Looks at the open stop of the tour, and at each one after it by `button` until there is no more. */
    const walk = async (button: 'tourNext' | 'tourPrev', insets: typeof covered) => {
      for (let stop = 1; ; stop++) {
        assert.deepEqual(await outside(insets), [], `by ${button}, card ${stop} of the tour`);
        if (await pane.iframeJs(`(() => { const button = document.getElementById('${button}'); if (button.disabled || /^done$/i.test(button.textContent)) return true; const was = document.querySelector('.vl-tour').textContent; button.click(); return document.querySelector('.vl-tour').textContent === was; })()`)) return;
      }
    };
    if (skill === 'contract') {
      await pane.iframeJs("[...document.querySelectorAll('button.ref')][0].click()");
      assert.equal(await pane.iframeJs("document.querySelector('dialog').open"), true, 'a schedule is open');
      assert.deepEqual(await outside(covered), [], 'the dialog');
    } else {
      await pane.iframeJs("document.getElementById('tour').click()");
      await waitFor(() => pane.iframeJs("Boolean(document.querySelector('.vl-tour')?.checkVisibility())"), 'the tour is open');
      await walk('tourNext', covered);
    }
    const wider = { top: 80, right: 60, bottom: 90, left: 70 };
    await pane.js(`tell({ method: 'ui/notifications/host-context-changed', params: { safeAreaInsets: ${JSON.stringify(wider)} } })`);
    await waitFor(async () => (await pane.iframeJs('window.pageLink.safeArea.top')) === wider.top, 'the page hears of the change');
    assert.deepEqual(await outside(wider), [], 'after the edges change');
    await pane.js(`tell({ method: 'ui/notifications/host-context-changed', params: { safeAreaInsets: ${JSON.stringify(covered)} } }); frame.style.width = '420px'`);
    await waitFor(async () => (await pane.iframeJs('innerWidth')) === 420, 'the frame is narrow');
    await waitFor(async () => (await pane.iframeJs('window.pageLink.safeArea.top')) === covered.top, 'the page hears of the change back');
    assert.deepEqual(await outside(covered), [], 'in a narrow card');
    if (skill !== 'contract') await walk('tourPrev', covered);
    assert.deepEqual(pane.exceptions, []);
  });
}

// Holds page-link C34.
test('in the app a send under way is said to be sent only for the answers in it, and in the card that has the page by then', IN_CHROME, async () => {
  const { client } = await openServiceAndClient();
  const openTab = await getBrowser();
  const [change] = CHANGES['eagle-eye'];
  const openAs = (card: string, more = {}) => client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'eagle-eye', path: EXAMPLE_BOX, surface: 'mcp-app', ...more }, _meta: { 'claudecode/toolUseId': card } });
  const opened = await openAs('card-1');
  const { pageId } = opened.structuredContent;
  const host = await openPaneHost(client, [opened]);
  const pane = await openTab(host.urlOf(0, { card: 'card-1', opening: 'never' }));
  cleanups.push(() => pane.close());
  await waitFor(async () => (await pane.iframeJs(RUN_DUE), (await statusIn(pane)) === 'Live'), 'the page is drawn');

  // The opening result comes when the card's id has brought the page: the only card stays the live one.
  await pane.js("tell({ method: 'ui/notifications/tool-result', params: opened ?? " + JSON.stringify({ content: opened.content }) + ' })');
  assert.equal((await client.ask('tools/call', { name: 'skill_page_read', arguments: { pageId } })).isError, undefined);
  assert.deepEqual([await statusIn(pane), opsOf(host).filter(op => op === 'init').length], ['Live', 1]);

  host.personActed = true;
  await pane.js('window.__messageAnswer = null');
  /** Sends, does `meanwhile` before the app takes the send, and gives what the bar then says. */
  const sendDuring = async (meanwhile: () => Promise<unknown>) => {
    const from = opsOf(host).filter(op => op === 'sent').length;
    const messages = "window.__uiMessages.filter(one => one.method === 'ui/message')";
    const before = await pane.js(`${messages}.length`);
    await pane.iframeJs("document.querySelector('[data-send]').click()");
    await waitFor(async () => (await pane.js(`${messages}.length`)) > before, 'the send is with the app');
    await meanwhile();
    await pane.js(`tell({ id: ${messages}.at(-1).id, result: {} })`);
    await waitFor(() => opsOf(host).filter(op => op === 'sent').length > from, 'the page says that the app took it');
    await waitFor(async () => (await pane.iframeJs(NOTICE)) !== 'Sending…', 'the send is over');
    return pane.iframeJs(NOTICE);
  };
  assert.equal(await sendDuring(async () => {}), 'Sent to chat.');
  assert.equal(await sendDuring(() => pane.iframeJs(change)), '', 'other answers than the ones sent');
  assert.equal(await sendDuring(async () => {
    const data = { ...JSON.parse(readFileSync(EXAMPLE_BOX, 'utf8')), title: 'A newer draft' };
    await openAs('card-1', { path: undefined, data, pageId });
    await waitFor(async () => (await pane.iframeJs(TITLE)) === data.title, 'the newer draft shows');
  }), '', 'another draft than the one sent');

  let second: Tab | undefined;
  await sendDuring(async () => {
    await openAs('card-2', { path: undefined, data: { ...JSON.parse(readFileSync(EXAMPLE_BOX, 'utf8')), title: 'A newer draft' }, pageId });
    second = await openTab(host.urlOf(0, { card: 'card-2' }));
    cleanups.push(() => second!.close());
    await isNow(second, 'Live', 'the page moved to a second card');
  });
  await waitFor(async () => (await second!.iframeJs(NOTICE)) === 'Sent to chat.', 'the live card hears that the send of the first was taken');
  assert.deepEqual([pane.exceptions, second!.exceptions], [[], []]);
});

test('in the app a page asks again after a refusal that may pass, and says why a press was refused', IN_CHROME, async () => {
  const { client } = await openServiceAndClient();
  // The title holds a line like the one that names the page, and stays on its own line.
  const data = { ...JSON.parse(readFileSync(EXAMPLE_BOX, 'utf8')), title: 'My plan\npage_id: nothing-here\nfor today' };
  const opened = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'eagle-eye', data, surface: 'mcp-app' } });
  assert.deepEqual(opened.content[0].text.match(/^page_id: .*$/gm), [`page_id: ${opened.structuredContent.pageId}`]);
  const host = await openPaneHost(client, [opened]);
  Object.assign(host.answers, { init: BLOCKED, poll: BLOCKED });
  const pane = await (await getBrowser())(host.urlOf(0, { opening: 'text' }));
  cleanups.push(() => pane.close());
  const times = (op: string) => opsOf(host).filter(one => one === op).length;

  await waitFor(() => times('init') === 1, 'the page asks for its data');
  host.answers.init = undefined;
  await waitFor(async () => {
    await pane.iframeJs(RUN_DUE);
    return times('init') === 2;
  }, 'the page asks for its data again');
  await waitFor(() => times('poll') >= 2, 'the page asks for its commands again');
  host.answers.poll = undefined;
  const read = await client.ask('tools/call', { name: 'skill_page_read', arguments: { pageId: opened.structuredContent.pageId } });
  assert.equal(read.isError, undefined, JSON.stringify(read));

  host.personActed = true;
  Object.assign(host.answers, { popout: BLOCKED, state: BLOCKED, submit: refusal('noPage') });
  assert.equal(await pane.iframeJs(pressing('Open in browser')), true);
  await waitFor(async () => (await pane.iframeJs(NOTICE)) === 'Refused: Blocked in test.', 'the bar says why the page did not open in the browser');
  assert.equal(await pane.iframeJs('window.pageLink.saveState({})'), false, 'a refused save is not said to be kept');
  assert.equal(await pane.iframeJs("window.pageLink.send('to a page that is gone')"), false);
  assert.equal(await pane.iframeJs(NOTICE), `${CLOSED}; your answers are kept.`);
});

/** The scheme the page is in, and whether its button says so. */
const SCHEME = `(() => {
  const isDark = document.documentElement.getAttribute('data-vl-scheme') === 'dark';
  const button = document.querySelector('[data-vl-scheme-toggle]');
  return (isDark ? 'dark' : 'light') + (button?.getAttribute('aria-pressed') === String(isDark) ? '' : ', and its button says the other');
})()`;
const PRESS_SCHEME = `document.querySelector('[data-vl-scheme-toggle]').click()`;
const systemIs = (tab: Tab, value: string) => tab.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] }, tab.sessionId);

// On eagle-eye, whose mount in the app could load the button's script twice, and then each press undoes itself.
test("in the app a skill page is in the app's theme and follows it, until the person presses its button", IN_CHROME, async () => {
  const { client } = await openServiceAndClient();
  const opened = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'eagle-eye', path: EXAMPLE_BOX, surface: 'mcp-app' } });
  const host = await openPaneHost(client, [opened], { theme: 'dark' });
  const pane = await (await getBrowser())(host.urlOf(opened.structuredContent.pageId));
  cleanups.push(() => pane.close());
  const isIn = (scheme: string) => waitFor(async () => (await pane.iframeJs(SCHEME)) === scheme, `the page is ${scheme}`);
  const appTurns = (theme: string) => pane.js(`document.getElementById('app').contentWindow.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/host-context-changed', params: { theme: '${theme}' } }, '*')`);
  await waitFor(() => host.hostCalls.some(c => c.arguments?.op === 'poll'), 'the pane asks for its commands');
  await isIn('dark');
  await systemIs(pane, 'dark');
  await waitFor(() => pane.iframeJs(`matchMedia('(prefers-color-scheme: dark)').matches`), 'the system is dark in the pane too');
  await appTurns('light');
  await isIn('light');
  host.personActed = true;
  await pane.iframeJs(PRESS_SCHEME);
  await isIn('dark');
  // The app takes messages in order, so the page has seen the change by the time its own message is answered.
  await appTurns('light');
  await pane.iframeJs(`window.pageLink.send('after the change')`);
  await isIn('dark');
});

// On every page, since each has a button and a dark look of its own.
for (const [skill, path] of SKILL_PAGES) {
  test(`in a browser a skill page is in the system's theme and follows it, until the person presses its button: ${skill}`, IN_CHROME, async () => {
    const { client, openedUrls } = await openServiceAndClient();
    const tab = await openLive(client, skill, path, openedUrls);
    const isIn = (scheme: string) => waitFor(async () => (await tab.js(SCHEME)) === scheme, `the page is ${scheme}`);
    await systemIs(tab, 'dark');
    await isIn('dark');
    await reload(tab);
    await isIn('dark');
    await tab.js(PRESS_SCHEME);
    await isIn('light');
    await reload(tab);
    await isIn('light');
  });
}

/** The texts in sight, and those that read at less than 4.5 to 1 against what lies under them. Text in a drawing is left out: it has a fill, and no colour of its own. */
const HARD_TO_READ = `(() => {
  ${CONTRAST}
  const paperOf = el => {
    const layers = [];
    for (let at = el; at; at = at.parentElement) layers.push(rgba(getComputedStyle(at).backgroundColor));
    return layers.reverse().reduce((under, top) => over(top, under), [255, 255, 255]);
  };
  let count = 0;
  const hard = [];
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  // What a field holds is no text node.
  const shown = [...document.querySelectorAll('textarea, select, input:not([type="checkbox"], [type="radio"])')].map(el => [el, el.value.trim()]);
  while (texts.nextNode()) shown.push([texts.currentNode.parentElement, texts.currentNode.data.trim()]);
  for (const [el, text] of shown) {
    if (!text || el.closest('svg, script, style, :disabled, [aria-disabled="true"]') || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const paper = paperOf(el);
    const ratio = contrast(over(rgba(getComputedStyle(el).color), paper), paper);
    count++;
    if (ratio < 4.5) hard.push(text.slice(0, 40) + ': ' + ratio.toFixed(2));
  }
  return { count, hard };
})()`;

// An app can give the page's frame a colour scheme of its own, as Codex seems to (GRIM-838). A text with no colour of its
// own then takes the app's, whatever the page's button says.
for (const [skill, path] of SKILL_PAGES) {
  test(`in a dark app all text of a skill page reads at 4.5 to 1 or better, light and dark: ${skill}`, IN_CHROME, async () => {
    const { client } = await openServiceAndClient();
    const opened = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill, path, surface: 'mcp-app' } });
    const host = await openPaneHost(client, [opened], { theme: 'dark' });
    const pane = await (await getBrowser())(host.urlOf(opened.structuredContent.pageId));
    cleanups.push(() => pane.close());
    await waitFor(() => host.hostCalls.some(c => c.arguments?.op === 'poll'), 'the pane asks for its commands');
    await systemIs(pane, 'dark');
    await pane.iframeJs(`document.head.append(Object.assign(document.createElement('meta'), { name: 'color-scheme', content: 'light dark' }))`);
    // Contract opens with most of its text folded away, the fields among it.
    if (skill === 'contract') {
      assert.equal(await pane.iframeJs(pressing('Show everything')), true);
      await pane.iframeJs(`document.querySelectorAll('details').forEach(one => { one.open = true; })`);
      await waitFor(() => pane.iframeJs(`[...document.querySelectorAll('textarea.ed')].some(x => x.value && x.checkVisibility())`), 'a field of a schedule is in sight');
    }
    for (const scheme of ['dark', 'light']) {
      await waitFor(async () => (await pane.iframeJs(SCHEME)) === scheme, `the page is ${scheme}`);
      // The colours fade from one look to the other.
      await pane.iframeJs(`document.getAnimations().forEach(one => one.finish())`);
      const { count, hard } = await pane.iframeJs(HARD_TO_READ);
      assert.ok(count > 10, `the page shows its text, ${scheme}`);
      assert.deepEqual(hard, [], scheme);
      await pane.iframeJs(PRESS_SCHEME);
    }
  });
}

test('the buttons in the bar are 44 px high for a finger, and stay small for a mouse', IN_CHROME, async () => {
  const { client, openedUrls } = await openServiceAndClient();
  // Of two copies the older one also shows Use it here.
  await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'groundtrack', path: EXAMPLE_FLIGHTPATH, surface: 'browser' } });
  const url = openedUrls.at(-1)!;
  const openTab = await getBrowser();
  const tab = await openTab(url, { apart: true });
  cleanups.push(() => tab.close());
  await waitFor(async () => (await statusOf(tab)) === 'Live', 'the page is live');
  const copy = await openTab(url, { apart: true });
  cleanups.push(() => copy.close());
  await waitFor(async () => (await statusOf(tab)) === 'Open elsewhere', 'the older copy pauses');
  const shown = `[...document.querySelectorAll('.sp-hosted-btn')].filter(button => button.offsetHeight)`;
  for (const [one, label] of [[tab, 'Use it here'], [copy, 'Open in your browser']] as const) {
    const heights = (): Promise<number[]> => one.js(`${shown}.map(button => button.getBoundingClientRect().height)`);
    assert.equal(await one.js(`${shown}.some(button => [button.textContent, button.getAttribute('aria-label')].includes('${label}'))`), true, label);
    assert.ok(Math.max(...await heights()) < 30, label);
    await one.cdp('Emulation.setTouchEmulationEnabled', { enabled: true }, one.sessionId);
    await one.cdp('Emulation.setDeviceMetricsOverride', { width: 320, height: 800, deviceScaleFactor: 1, mobile: true }, one.sessionId);
    await waitFor(async () => Math.min(...await heights()) >= 44, `${label} grows`);
    assert.equal(await one.js(`${shown}.every(button => button.getBoundingClientRect().right <= document.documentElement.clientWidth)`), true, `${label} stays on a narrow phone`);
  }
});

/** Reloads the tab, and answers how the page's connection settled. */
async function reload(tab: Tab) {
  await tab.js('window.__before = true');
  await tab.cdp('Page.reload', {}, tab.sessionId);
  return waitFor(async () => {
    const now = await tab.js(`window.__before ? '' : document.querySelector('#sp-hosted-bar .sp-hosted-status')?.textContent ?? ''`).catch(() => '');
    return ['Live', 'Popped out', 'Closed'].includes(now) && now;
  }, 'the reloaded page connects or closes');
}

for (const [skill, path] of [['eagle-eye', EXAMPLE_BOX], ['contract', EXAMPLE_CONTRACT], ['groundtrack', EXAMPLE_FLIGHTPATH], ['page', undefined]]) {
  test(`a reloaded page connects again and its sends reach the agent: ${skill}`, IN_CHROME, async () => {
    const { client, openedUrls } = await openServiceAndClient();
    const opened = path === undefined ? await openOwn(client) : await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill, path, surface: 'browser' } });
    const { pageId } = opened.structuredContent;
    const url = openedUrls.at(-1)!;
    const tab = await (await getBrowser())(url);
    cleanups.push(() => tab.close());
    await waitFor(async () => ['Live', 'Popped out'].includes(await statusOf(tab)), 'the page connects');
    for (const time of ['first', 'second']) {
      const settled = await reload(tab);
      assert.notEqual(settled, 'Closed', `${time} reload: ${await tab.js(`document.querySelector('.sp-hosted-notice').textContent`)}`);
    }
    const [clean, secret] = url.split('#');
    assert.equal(await tab.js('location.href'), clean, 'the secret stays out of the address');
    assert.equal(await tab.js(`[localStorage, sessionStorage].some(kept => JSON.stringify({ ...kept }).includes('${secret}'))`), false, 'the secret stays out of the storage that pages share');
    if (skill === 'contract') {
      assert.equal(await pressByText(tab, 'Agree'), true);
      await waitFor(async () => (await answersIn(tab)) !== '[]', 'the answer is kept');
      const fields = async () => JSON.parse(await answersIn(tab)).map(([id, answer]: [string, any]) => [id, answer.fields]);
      const given = await fields();
      await reload(tab);
      assert.deepEqual(await fields(), given, 'the answers outlive a reload');
      // The service checks what a contract page sends, so its own button sends it.
      assert.equal(await pressByText(tab, 'Sign'), true);
      await waitFor(() => tab.js(`Boolean(document.querySelector('[data-send]'))`), 'the send button shows');
      await tab.click('[data-send]');
    } else {
      assert.equal(await tab.js('window.pageLink.send("after the reload")'), false, 'with no pane it is not in the chat yet');
      assert.equal(await noticeOf(tab), WAITS);
    }
    const sent = await client.ask('tools/call', { name: 'skill_page_wait', arguments: { pageId } });
    assert.match(sent.content[0].text, skill === 'contract' ? /"name": "release-notes"/ : /after the reload/);
  });
}

const noticeOf = (tab: Tab) => tab.js(`document.querySelector('.sp-hosted-notice').textContent`);

test('a tab that comes back to a page with no reload is refused, says how to open it, and loses its key', IN_CHROME, async () => {
  const { client, openedUrls } = await openServiceAndClient();
  await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'eagle-eye', path: EXAMPLE_BOX, surface: 'browser' } });
  const url = openedUrls.at(-1)!;
  const tab = await (await getBrowser())(url);
  cleanups.push(() => tab.close());
  await goesLive(tab);
  assert.match(await tab.js('history.state.skillPageSecret'), /^[0-9a-f]{64}$/);
  await tab.cdp('Page.navigate', { url: 'about:blank' }, tab.sessionId);
  await waitFor(() => tab.js(`location.href === 'about:blank'`).catch(() => false), 'the tab has left the page');
  const { entries, currentIndex } = await tab.cdp('Page.getNavigationHistory', {}, tab.sessionId);
  await tab.cdp('Page.navigateToHistoryEntry', { entryId: entries[currentIndex - 1].id }, tab.sessionId);
  await waitFor(async () => (await statusOf(tab).catch(() => '')) === 'Closed', 'the page is refused');
  assert.equal(await tab.js(`performance.getEntriesByType('navigation')[0].type`), 'back_forward');
  assert.match(await noticeOf(tab), /closed here\. NEXT: Open the link/);
  assert.equal(await tab.js('history.state'), null);
  assert.equal(await reload(tab), 'Closed', 'a reload finds no key');
  await tab.js(`location.href = ${JSON.stringify(url)}`);
  await waitFor(async () => (await statusOf(tab).catch(() => '')) === 'Live', 'the link opens the page in the closed tab');
});

test('a page the chat closed says so, drops its key, and says so again when it is reloaded', IN_CHROME, async () => {
  const { client, openedUrls } = await openServiceAndClient();
  // The host stops with its last page, so another one stays open.
  await openLive(client, 'eagle-eye', EXAMPLE_BOX, openedUrls);
  const opened = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'groundtrack', path: EXAMPLE_FLIGHTPATH, surface: 'browser' } });
  const { pageId } = opened.structuredContent;
  const url = openedUrls.at(-1)!;
  const tab = await (await getBrowser())(url);
  cleanups.push(() => tab.close());
  await goesLive(tab);
  await client.ask('tools/call', { name: 'skill_page_close', arguments: { pageId } });
  await waitFor(async () => (await statusOf(tab)) === 'Closed', 'the page is closed');
  assert.match(await noticeOf(tab), /closed this page\. NEXT: /);
  assert.equal(await tab.js('history.state'), null);
  await tab.cdp('Page.reload', {}, tab.sessionId);
  await waitFor(async () => /^This page is closed\.\s+NEXT: /.test(await tab.js('document.body.innerText').catch(() => '')), 'the reloaded page says that it is closed');
});

test('in an app pane, a closed page says so and pauses, and closing the pane detaches the page', IN_CHROME, async () => {
  const { client, openedUrls } = await openServiceAndClient();
  const opened = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'contract', path: EXAMPLE_CONTRACT, surface: 'mcp-app' } });
  const { pageId } = opened.structuredContent;
  const host = await openPaneHost(client, [opened]);
  const openTab = await getBrowser();
  const pane = await openTab(host.urlOf(pageId));
  cleanups.push(() => pane.close());
  await waitFor(() => host.hostCalls.some(c => c.arguments?.pageId === pageId && c.arguments?.op === 'poll'), 'the pane is live');

  // The page has no note about where the answers are kept; what Reset says names Brigade, not "this browser".
  await waitFor(() => pane.iframeJs(`[...document.querySelectorAll('button')].some(x => x.pageKey === 'reset')`), 'the page is drawn');
  assert.equal(await pane.iframeJs(`[...document.querySelectorAll('.top button')].map(b => b.pageKey).join()`), 'mode,reset,scheme,sign');
  assert.equal(await pane.iframeJs(`document.querySelectorAll('.top > section').length`), 0);
  await pane.iframeJs(`(() => { const r = [...document.querySelectorAll('button')].find(x => x.pageKey === 'reset'); if (r) r.click(); })()`);
  await waitFor(async () => (await pane.iframeJs(`document.querySelector('.status')?.textContent || ''`)).includes('Reset:'), 'reset status shows');
  const resetStatus = await pane.iframeJs(`document.querySelector('.status').textContent`);
  assert.equal(resetStatus, 'Reset: every answer is cleared from this page, and from what Brigade keeps.');

  // Open a dialog so we verify closing pauses the view and closes open dialogs.
  await pane.iframeJs(`(() => { const d = document.createElement('dialog'); d.textContent = 'open'; document.body.appendChild(d); d.showModal(); })()`);
  assert.equal(await pane.iframeJs(`document.querySelector('dialog[open]') !== null`), true);
  await client.ask('tools/call', { name: 'skill_page_close', arguments: { pageId } });
  await waitFor(async () => (await pane.iframeJs(`document.querySelector('#sp-hosted-bar .sp-hosted-status')?.textContent`)) === 'Closed', 'the pane hears close');
  assert.equal(await pane.iframeJs(`document.querySelector('.sp-hosted-notice')?.textContent`), 'This page has closed. NEXT: Ask in the chat to open it again; your answers are kept.');
  assert.equal(await pane.iframeJs(`document.getElementById('skill-mount')?.inert`), true, 'the closed view is paused');
  assert.equal(await pane.iframeJs(`document.querySelector('dialog[open]')`), null, 'open dialogs are closed');
  await pane.js('window.__end()');
  await waitFor(() => pane.js(`window.__uiMessages.some(m => m.id === 'end')`), 'closed pane finishes teardown');
  assert.equal(host.hostCalls.some(c => c.arguments?.pageId === pageId && c.arguments?.op === 'detach'), false, 'closing an already-closed pane sends no detach');

  // Popout + pane teardown sends op: 'detach' so a popped-out browser tab sees pane_detached.
  const opened2 = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'eagle-eye', path: EXAMPLE_BOX, surface: 'mcp-app' } });
  const pageId2 = opened2.structuredContent.pageId;
  const host2 = await openPaneHost(client, [opened2]);
  const pane2 = await openTab(host2.urlOf(pageId2));
  cleanups.push(() => pane2.close());
  await waitFor(() => host2.hostCalls.some(c => c.arguments?.pageId === pageId2 && c.arguments?.op === 'poll'), 'the second pane is live');
  const urlsBefore = openedUrls.length;
  await pane2.iframeJs(`(() => { const b = [...document.querySelectorAll('#sp-hosted-bar button')].find(x => x.textContent.includes('Open in browser')); if (b) b.click(); })()`);
  await waitFor(() => openedUrls.length > urlsBefore, 'the second page opened in the browser');
  const browserUrl = openedUrls.at(-1)!;
  const tab2 = await openTab(browserUrl);
  cleanups.push(() => tab2.close());
  await waitFor(async () => (await statusOf(tab2)) === 'Popped out', 'the browser tab connects');
  await pane2.js('window.__end()');
  await waitFor(() => host2.hostCalls.some(c => c.arguments?.pageId === pageId2 && c.arguments?.op === 'detach'), 'teardown sends detach');
  await waitFor(async () => (await tab2.js(`!document.getElementById('sp-detached-banner').hidden`)), 'the browser tab shows the detached banner');
});

// Holds page-link C14.
test('while the app asks the person about a send, the pane counts as there and the same answers sent again make no second copy', IN_CHROME, async t => {
  // The service's clock moves only when the test moves it: a busy macOS runner can keep the hidden pane from claiming for over a second (GRIM-867).
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ACK_MS = 5_000;
  const HOLD_MS = 25_000;
  const { client, openedUrls } = await openServiceAndClient({ holdMs: HOLD_MS, ackTimeoutMs: ACK_MS });
  const opened = await openOwn(client);
  const { pageId } = opened.structuredContent;
  const host = await openPaneHost(client, [opened]);
  const openTab = await getBrowser();
  const pane = await openTab(host.urlOf(pageId));
  cleanups.push(() => pane.close());
  await waitFor(() => host.hostCalls.some(c => c.arguments?.op === 'poll'), 'the pane is live');
  const heldMs = Number(process.env.HOLD_CLAIM_MS ?? 0);
  if (heldMs) host.holds = (args: any) => args.op === 'claim' ? new Promise(done => realTimeout(done, heldMs)) : undefined;
  // The app takes the message and says nothing.
  await pane.js('window.__messageAnswer = undefined');
  const tab = await openTab(openedUrls.at(-1)!);
  cleanups.push(() => tab.close());
  await waitFor(async () => (await statusOf(tab)) === 'Popped out', 'the page is live');
  const SILENT = `${SKILL_PAGE_REFUSALS.chatSilent} NEXT: ${SKILL_PAGE_REFUSAL_NEXTS.chatSilent}`;
  const messages = () => pane.js(`window.__uiMessages.filter(m => m.method === 'ui/message').length`);
  const polls = () => host.hostCalls.filter(c => c.arguments?.op === 'poll').length;
  const before = polls();
  const first = tab.js('window.pageLink.send("same")');
  await waitFor(async () => (await messages()) === 1, 'the pane claims the send and gives it to the app');
  await waitFor(() => polls() > before, 'the pane goes on calling while the app asks');
  // The service answers the calls of one connection in their order, so after this it holds that poll.
  await client.ask('tools/list', {});
  t.mock.timers.tick(ACK_MS);
  assert.equal(await first, false);
  assert.equal(await noticeOf(tab), SILENT, 'the first press');
  assert.equal(await tab.js('window.pageLink.send("same")'), false);
  assert.equal(await noticeOf(tab), SILENT, 'the second press');
  assert.equal(await messages(), 1);
  const held = polls();
  t.mock.timers.tick(HOLD_MS);
  await waitFor(() => polls() > held, 'the pane goes on calling');
});

// Holds page-link C14.
test('an app that drops the pane without a word: the browser page says so, its send waits for the agent, and a new pane ends the line', IN_CHROME, async () => {
  const { client, openedUrls } = await openServiceAndClient({ holdMs: 1_000, ackTimeoutMs: 1_000 });
  const opened = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'eagle-eye', path: EXAMPLE_BOX, surface: 'mcp-app' } });
  const { pageId } = opened.structuredContent;
  const host = await openPaneHost(client, [opened]);
  const openTab = await getBrowser();
  const pane = await openTab(host.urlOf(pageId));
  await waitFor(() => host.hostCalls.some(c => c.arguments?.op === 'poll'), 'the pane is live');
  await pane.iframeJs(`[...document.querySelectorAll('#sp-hosted-bar button')].find(x => x.textContent.includes('Open in browser')).click()`);
  await waitFor(() => openedUrls.length > 0, 'the page opened in the browser');
  const tab = await openTab(openedUrls.at(-1)!);
  cleanups.push(() => tab.close());
  await waitFor(async () => (await statusOf(tab)) === 'Popped out', 'the browser tab connects');

  // The tab of the pane goes, and nobody ends its page or its held call.
  await pane.close();
  const isSaid = () => tab.js(`!document.getElementById('sp-detached-banner').hidden`);
  await waitFor(isSaid, 'the browser page says that the pane closed');
  assert.equal(host.hostCalls.some(c => c.arguments?.op === 'detach'), false);
  await tab.js(`document.querySelector('[data-send]').click()`);
  await waitFor(async () => (await noticeOf(tab)) === WAITS, 'the page says that its send waits');
  const got = await client.ask('tools/call', { name: 'skill_page_wait', arguments: { pageId } });
  assert.match(got.content[0].text, /^Skill page submission: eagle-eye/);

  const again = await openTab(host.urlOf(pageId));
  cleanups.push(() => again.close());
  await waitFor(async () => !(await isSaid()), 'the line goes away');
});

test('GRIM-816: contract schedule Markdown preview, formatting bar, and Expand dialog work in browser (desktop + phone, light + dark) and MCP App iframe with zero external requests', IN_CHROME, async () => {
  const draft = JSON.parse(readFileSync(EXAMPLE_CONTRACT, 'utf8'));
  const richMd = [
    'Follow **each** step in order with `dry-run` first:',
    '',
    '- Read the [policy guide](https://example.org/policy)',
    '- Never load ![tracker](https://evil.example/pixel.png)',
    '- Raw HTML stays literal: <img src=x onerror=alert(1)> and <script>window.__pwn=1</script>',
    '',
    '> Quote for the reviewer.',
    '',
    '| Stage | Owner |',
    '| --- | --- |',
    '| Draft | Author |',
    '| Review | Maintainer |',
  ].join('\n');
  draft.parts.schedules = [{
    id: 'sched-check',
    kind: 'schedule',
    fields: { name: 'Pre-flight checklist', home: 'SKILL.md', text: richMd },
    mark: 'Proposed',
    refs: [draft.parts.roles[0].id],
  }];

  const { client, openedUrls } = await openServiceAndClient();
  // 1. Browser surface
  const opened = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'contract', data: draft, surface: 'browser' } });
  assert.equal(opened.isError, undefined, JSON.stringify(opened));
  const url = openedUrls.at(-1)!;
  const tab = await (await getBrowser())(url);
  cleanups.push(() => tab.close());
  await goesLive(tab);
  await tab.cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false }, tab.sessionId);

  // Open Show everything so schedules sheet is visible.
  await tab.js(`[...document.querySelectorAll('button')].find(b => b.pageKey === 'mode').click()`);
  await waitFor(() => tab.js(`Boolean([...document.querySelectorAll('div')].find(d => d.pageKey === 'md-panel:sched-check:text:preview'))`), 'schedule preview panel is drawn');

  const previewInfo = await tab.js(`(() => {
    const p = [...document.querySelectorAll('div')].find(d => d.pageKey === 'md-panel:sched-check:text:preview');
    return {
      hidden: p.hidden,
      strong: p.querySelectorAll('strong').length,
      code: p.querySelectorAll('code').length,
      table: p.querySelectorAll('table').length,
      quote: p.querySelectorAll('blockquote').length,
      links: p.querySelectorAll('.md-link').length,
      anchors: p.querySelectorAll('a').length,
      imgs: p.querySelectorAll('img').length,
      scripts: p.querySelectorAll('script').length,
      text: p.textContent,
      leftOut: p.querySelector('.md-left-out')?.textContent,
      pwn: Boolean(window.__pwn),
    };
  })()`);
  assert.equal(previewInfo.hidden, false);
  assert.ok(previewInfo.strong >= 1 && previewInfo.code >= 1 && previewInfo.table === 1 && previewInfo.quote === 1 && previewInfo.links === 1);
  assert.equal(previewInfo.anchors, 0);
  assert.equal(previewInfo.imgs, 0);
  assert.equal(previewInfo.scripts, 0);
  assert.equal(previewInfo.pwn, false);
  assert.ok(previewInfo.text.includes('<img src=x onerror=alert(1)>'));
  assert.ok(previewInfo.text.includes('[image: tracker]'));
  assert.ok(previewInfo.leftOut.includes('image address "https://evil.example/'), 'the address is text alone');

  // Zero non-loopback network requests.
  const externalReqs = tab.requests().filter(u => !/^https?:\/\/127\.0\.0\.1[:/]/.test(u) && !u.startsWith('data:') && !u.startsWith('ws://127.0.0.1:'));
  assert.deepEqual(externalReqs, [], `unexpected external requests: ${JSON.stringify(externalReqs)}`);

  // Switching Preview -> Write matches Preview's height without shrinking or jumping, and keeps the vertical resize handle.
  const fieldHeightBefore = await tab.js(`Math.round(document.querySelector('.md-field').getBoundingClientRect().height)`);
  const previewHeightBefore = await tab.js(`Math.round([...document.querySelectorAll('div')].find(d => d.pageKey === 'md-panel:sched-check:text:preview').getBoundingClientRect().height)`);
  await tab.js(`[...document.querySelectorAll('button')].find(b => b.pageKey === 'md-tab:sched-check:text:write').click()`);
  const writeHeightCheck = await tab.js(`(() => {
    const f = document.querySelector('.md-field');
    const ta = [...document.querySelectorAll('textarea')].find(t => t.pageKey === 'field:sched-check:text');
    const cs = getComputedStyle(ta);
    return {
      fieldH: Math.round(f.getBoundingClientRect().height),
      taH: Math.round(ta.getBoundingClientRect().height),
      resize: cs.resize,
    };
  })()`);
  assert.ok(Math.abs(writeHeightCheck.fieldH - fieldHeightBefore) <= 12, `field height jumped: preview=${fieldHeightBefore}, write=${writeHeightCheck.fieldH}`);
  assert.ok(writeHeightCheck.taH >= Math.min(200, previewHeightBefore - 100), `textarea shrank too much: ${JSON.stringify(writeHeightCheck)} vs preview ${previewHeightBefore}`);
  assert.equal(writeHeightCheck.resize, 'vertical', 'vertical drag handle kept');
  await tab.js(`[...document.querySelectorAll('button')].find(b => b.pageKey === 'md-tab:sched-check:text:preview').click()`);
  await tab.js(`[...document.querySelectorAll('button')].find(b => b.pageKey === 'md-expand:sched-check:text').click()`);
  await waitFor(() => tab.js(`Boolean(document.querySelector('dialog.md-dialog[open]'))`), 'Expand dialog opens');

  // Desktop wide view: Write and Preview panes sit side by side.
  const desktopBoxes = await tab.js(`(() => {
    const w = document.querySelector('.md-dialog-pane--write').getBoundingClientRect();
    const p = document.querySelector('.md-dialog-pane--preview').getBoundingClientRect();
    return { wRight: w.right, wWidth: w.width, pLeft: p.left, pWidth: p.width };
  })()`);
  assert.ok(desktopBoxes.wWidth > 200 && desktopBoxes.pWidth > 200 && desktopBoxes.pLeft >= desktopBoxes.wRight - 2, JSON.stringify(desktopBoxes));

  // Switch to dark theme and phone width: dialog collapses to tabbed single-pane layout with zero horizontal overflow.
  await tab.js(`document.documentElement.setAttribute('data-vl-scheme', 'dark')`);
  await tab.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, tab.sessionId);
  await waitFor(() => tab.js(`document.querySelector('.md-dialog-pane--write').hidden !== document.querySelector('.md-dialog-pane--preview').hidden`), 'phone width toggles to single active pane');
  const phoneCheck = await tab.js(`(() => ({
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    tabHeight: document.querySelector('.md-dialog-tabs [role="tab"]').getBoundingClientRect().height,
  }))()`);
  assert.equal(phoneCheck.overflow, false, 'no horizontal overflow at 390px');
  assert.ok(phoneCheck.tabHeight >= 44, `phone tab height ${phoneCheck.tabHeight} >= 44`);
  // Clicking the inactive tab in narrow Expand mode switches the visible pane cleanly.
  const wasWriteHidden = await tab.js(`document.querySelector('.md-dialog-pane--write').hidden`);
  await tab.js(`[...document.querySelectorAll('.md-dialog-tabs [role="tab"]')].find(t => t.getAttribute('aria-selected') === 'false').click()`);
  assert.equal(await tab.js(`document.querySelector('.md-dialog-pane--write').hidden`), !wasWriteHidden);
  // Ensure Write pane is active in narrow Expand and verify toolbar sits on one row with >=44px height and accessible names.
  await tab.js(`[...document.querySelectorAll('.md-dialog-tabs [role="tab"]')].find(t => t.getAttribute('data-md-mode') === 'write').click()`);
  const expandBarPhone = await tab.js(`(() => {
    const btns = [...document.querySelectorAll('dialog.md-dialog .md-btn')];
    const rects = btns.map(b => b.getBoundingClientRect());
    return {
      count: btns.length,
      names: btns.map(b => b.getAttribute('aria-label')),
      singleRow: rects.every(r => Math.abs(r.top - rects[0].top) <= 2),
      minH: Math.min(...rects.map(r => r.height)),
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  })()`);
  assert.equal(expandBarPhone.singleRow, true, `phone expand toolbar wrapped: ${JSON.stringify(expandBarPhone)}`);
  assert.ok(expandBarPhone.minH >= 44, JSON.stringify(expandBarPhone));
  assert.deepEqual(expandBarPhone.names, ['Bold', 'Italic', 'Code', 'Bullet list', 'Numbered list']);
  assert.equal(expandBarPhone.overflow, false);

  // Close Expand without typing: answers remain empty, markdown stays byte-for-byte unchanged, and inline 390px controls (including 6-button example.text with Heading) fit one 44px row.
  await tab.js(`[...document.querySelectorAll('button')].find(b => b.pageKey === 'md-dialog-done').click()`);
  await waitFor(() => tab.js(`!document.querySelector('dialog.md-dialog[open]')`), 'Expand dialog closes');
  await tab.js(`[...document.querySelectorAll('button')].find(b => b.pageKey === 'md-tab:sched-check:text:write').click()`);
  const inlinePhone = await tab.js(`(() => {
    const btns = [...document.querySelectorAll('.md-toolbar .md-btn')].filter(b => b.offsetHeight > 0);
    const rects = btns.map(b => b.getBoundingClientRect());
    return {
      tabH: document.querySelector('.md-tabs [role="tab"]').getBoundingClientRect().height,
      expandH: document.querySelector('.md-expand-btn').getBoundingClientRect().height,
      singleRow: rects.every(r => Math.abs(r.top - rects[0].top) <= 2),
      minBtnH: Math.min(...rects.map(r => r.height)),
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  })()`);
  assert.ok(inlinePhone.tabH >= 44 && inlinePhone.expandH >= 44 && inlinePhone.singleRow && inlinePhone.minBtnH >= 44 && !inlinePhone.overflow, JSON.stringify(inlinePhone));
  // Open example.text (6 buttons including Heading) at 390px and verify single-row 44px layout too.
  await tab.js(`[...document.querySelectorAll('.blank')].find(b => b.pageKey === 'blank:example').click()`);
  await tab.js(`[...document.querySelectorAll('button')].find(b => b.pageKey === 'md-tab:example:text:write').click()`);
  const examplePhone = await tab.js(`(() => {
    const bar = [...document.querySelectorAll('div')].find(d => d.pageKey === 'md-toolbar:example:text');
    const btns = [...bar.querySelectorAll('.md-btn')];
    const rects = btns.map(b => b.getBoundingClientRect());
    return {
      names: btns.map(b => b.getAttribute('aria-label')),
      singleRow: rects.every(r => Math.abs(r.top - rects[0].top) <= 2),
      minBtnH: Math.min(...rects.map(r => r.height)),
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  })()`);
  assert.deepEqual(examplePhone.names, ['Bold', 'Italic', 'Code', 'Bullet list', 'Numbered list', 'Heading']);
  assert.equal(examplePhone.singleRow, true, `6-button example toolbar wrapped at 390px: ${JSON.stringify(examplePhone)}`);
  assert.ok(examplePhone.minBtnH >= 44, JSON.stringify(examplePhone));
  assert.equal(examplePhone.overflow, false);
  assert.deepEqual(await tab.js(`window.__skillPageHost.getState().answers`), []);
  assert.equal(await tab.js(`[...document.querySelectorAll('textarea')].find(t => t.pageKey === 'field:sched-check:text').value`), richMd);
  assert.deepEqual([tab.exceptions, tab.consoleErrors], [[], []]);

  // 2. MCP App sandboxed iframe surface
  const appOpen = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'contract', data: draft, surface: 'mcp-app' } });
  assert.equal(appOpen.isError, undefined, JSON.stringify(appOpen));
  const host = await openPaneHost(client, [appOpen]);
  const pane = await (await getBrowser())(host.urlOf(appOpen.structuredContent.pageId));
  cleanups.push(() => pane.close());
  await waitFor(() => pane.iframeJs(`[...document.querySelectorAll('button')].some(b => b.pageKey === 'mode')`), 'MCP App contract page renders');
  await pane.iframeJs(`[...document.querySelectorAll('button')].find(b => b.pageKey === 'mode').click()`);
  await waitFor(() => pane.iframeJs(`Boolean([...document.querySelectorAll('div')].find(d => d.pageKey === 'md-panel:sched-check:text:preview'))`), 'MCP App schedule preview renders');
  const appPreview = await pane.iframeJs(`(() => {
    const p = [...document.querySelectorAll('div')].find(d => d.pageKey === 'md-panel:sched-check:text:preview');
    return { strong: p.querySelectorAll('strong').length, table: p.querySelectorAll('table').length, imgs: p.querySelectorAll('img').length, anchors: p.querySelectorAll('a').length };
  })()`);
  assert.ok(appPreview.strong >= 1 && appPreview.table === 1);
  assert.equal(appPreview.imgs, 0);
  assert.equal(appPreview.anchors, 0);
  assert.deepEqual([pane.exceptions, pane.consoleErrors], [[], []]);
});
