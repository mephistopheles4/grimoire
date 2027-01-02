// End-to-end headless Chromium + MCP stdio integration suite for GRIM-465 (M3).
// Drives the real skill `page.mjs` builders, real `assemble.ts`, real `skill-web.ts`,
// real `skill-pages.ts`, real `skill-page-tools.ts`, and `/usr/bin/chromium` over CDP.
// Uses event-driven waits and injected short service timeouts (zero multi-second sleeps).

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadBrigadeDeps } from '../brigade/service/deps.ts';
import { OUTSIDE_PAGE } from '../brigade/service/outside-page.ts';
import { filesOf, type Loaders } from '../brigade/service/page-files-kit.mts';
import { DEFAULTS } from '../brigade/service/names.ts';
import { startService } from '../brigade/service/service.ts';
import { SKILL_PAGE_URI } from '../brigade/service/skill-page-tools.ts';
import { connect, standIn } from '../brigade/service/stand-in.mts';
import { answeringChrome, chromeTold, comes, HANG_MS, until as wait } from '../brigade/service/wait.mts';
import { SKILL_PAGE_REFUSAL_NEXTS, SKILL_PAGE_REFUSALS } from '../brigade/service/words.ts';
import { openAppHost, type AppHost, type Mount, type Opening } from './app-stand-in.mts';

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
 * Runs in each page before its own scripts: it keeps the timers the page has set, for `__runDue` to run. With `holds`, a timer
 * of 1 s or more runs only from there, so no test waits for it or races it; the app library's own timeouts, of a minute or
 * more, are left alone.
 */
const watched = (holds = false) => `(() => {
  const { setTimeout: later, clearTimeout: drop } = window;
  const due = new Map();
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
  window.__runDue = () => {
    for (const [id, act] of [...due]) {
      window.clearTimeout(id);
      act();
    }
  };
})()`;

let chromePromise: Promise<OpenTab> | undefined;
/** The tests share a Chrome, so no single test's end or log is its own. */
const CHROME_OUTLIVES_ITS_TEST = { signal: new AbortController().signal, diagnostic: () => {} };
/** A connection to the service; what it answers is JSON. */
type Client = { ask: (method: string, params?: object) => Promise<any>; close: () => unknown };
/** One page that the tests drive. */
type Tab = {
  js: (expression: string, userGesture?: boolean) => Promise<any>;
  iframeJs: (expression: string, userGesture?: boolean) => Promise<any>;
  click: (selector: string) => Promise<void>;
  requests: () => string[]; exceptions: string[]; consoleErrors: string[];
  close: () => Promise<void>; sessionId: string;
  cdp: (method: string, params?: object, sessionId?: string) => Promise<any>;
};
type OpenTab = (url: string, how?: { apart?: boolean }) => Promise<Tab>;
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

    // `apart` opens the page as another browser would: with storage of its own.
    return async (url: string, { apart = false }: { apart?: boolean } = {}) => {
      const context = apart ? await cdp('Target.createBrowserContext') : {};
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
      return { js, iframeJs, click, requests, exceptions, consoleErrors, close, sessionId, cdp };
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

/** What the service's worker reads each kind with. */
const REAL_LOADERS: Loaders = {
  'eagle-eye': () => import('../skills/eagle-eye/lib/page.mjs'),
  contract: () => import('../skills/contract/scripts/page.mjs'),
  groundtrack: () => import('../skills/groundtrack/scripts/page.mjs'),
  page: async () => OUTSIDE_PAGE,
};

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
      pageFiles: filesOf(REAL_LOADERS, deps),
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

/** A link, or a path of this computer: a page's state goes to the app in a Claude chat, and perhaps into the person's account. */
const HOLDS_A_PLACE = /:\/\/|\.json|[/\\](tmp|home|work|Users)[/\\]/;

// Holds page-link C4, page-link C44.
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
  const began = await tab.js('window.__skillPageHost.getState()');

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
  assert.doesNotMatch(JSON.stringify(state), HOLDS_A_PLACE);

  // A card that takes the page back shows where the other one left it, though it stood elsewhere itself.
  const moveAfter = await tab.js(`(() => { const host = window.__skillPageHost; host.onHydrateState({ ...host.getState(), move: 0 }, 'back'); return host.getState().move; })()`);
  assert.equal(moveAfter, 0);

  // A Reset in the other copy holds here too, and is not saved once more. Any other empty state changes nothing (page-link C47).
  const [stays, goesBack, savedMeanwhile] = await tab.js(`(async () => {
    const host = window.__skillPageHost;
    const { saveState } = window.pageLink;
    let saves = 0;
    window.pageLink.saveState = (...given) => (saves++, saveState(...given));
    host.setState({ move: 1, note: 'mine' });
    host.onHydrateState(null);
    const stays = host.getState();
    document.querySelector('.gt-send-wrap [aria-live]').textContent = 'Sent.';
    host.onHydrateState(null, 'back');
    const goesBack = { ...host.getState(), said: document.querySelector('.gt-send-wrap [aria-live]').textContent };
    await new Promise(requestAnimationFrame);
    window.pageLink.saveState = saveState;
    return [stays, goesBack, saves];
  })()`);
  assert.deepEqual([stays.move, stays.note, stays.tab], [1, 'mine', 'files']);
  assert.deepEqual(goesBack, { ...began, said: '' }, 'the page is as it began');
  assert.equal(savedMeanwhile, 0);

  // Hot reload updates title while keeping connection alive. What the person did goes along, and the service hears of it: with
  // nothing kept for the new data, another copy that takes the page back would take that for a Reset.
  await tab.js(`(() => {
    const { saveState } = window.pageLink;
    window.pageLink.saveState = (...given) => (window.__saved = given[0], saveState(...given));
    window.__skillPageHost.setState({ move: 1, note: 'mine' });
  })()`);
  const fp = JSON.parse(readFileSync(EXAMPLE_FLIGHTPATH, 'utf8'));
  fp.title = `${fp.title} (Reloaded)`;
  const reloadRes = await client.ask('tools/call', {
    name: 'skill_page_open',
    arguments: { skill: 'groundtrack', data: fp, pageId, surface: 'browser' },
  });
  assert.equal(reloadRes.isError, undefined);
  await waitFor(async () => (await tab.js(`document.getElementById('title')?.textContent`)) === fp.title);
  assert.deepEqual(await tab.js('[window.__saved?.move, window.__saved?.note]'), [1, 'mine']);
  // It saves nothing over what is kept for the new data, and nothing when the data is the same.
  const savesOf = (data: object, savedState: unknown) => tab.js(`(() => {
    window.__saved = undefined;
    window.__skillPageHost.onReload(${JSON.stringify({ data, savedState })});
    return window.__saved?.note ?? null;
  })()`);
  assert.equal(await savesOf({ ...fp, title: 'Kept' }, { move: 0, note: 'kept' }), null);
  assert.equal(await savesOf({ ...fp, title: 'Kept' }, null), null);
  assert.equal(await savesOf(fp, null), 'mine');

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
async function openPaneHost(client: Client, openings: Opening[], hostContext: object = {}, callMeta?: object, isSized?: boolean) {
  const page = (await client.ask('resources/read', { uri: SKILL_PAGE_URI })).contents[0].text;
  const html = page.replace('<head>', () => `<head><script>${watched(true)}</script>`);
  assert.notEqual(html, page, 'the page has a head to put the timers in');
  const host = await openAppHost({ ask: client.ask, html, openings, hostContext, callMeta, isSized });
  cleanups.push(() => host.close());
  lastHost = host;
  return host;
}
/** The app of the test that runs, whose calls a wait that ran out tells. */
let lastHost: AppHost | undefined;

// Holds page-link C44.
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
  // In a Claude chat the card keeps the note, and the page says so.
  assert.match(await gtTab.iframeJs(storageHint), /computer/);
  await gtTab.iframeJs(`(() => {
    window.pageLink.isQuiet = true;
    document.getElementById('skill-mount').replaceChildren(document.importNode(document.getElementById('skill-tpl-groundtrack').content, true));
    window.__skillMounts.groundtrack(${JSON.stringify(flightpath)}, {});
  })()`);
  assert.match(await gtTab.iframeJs(storageHint), /This card keeps your note/);
  // Reset tells the app and Brigade to forget what they keep.
  assert.deepEqual(await gtTab.iframeJs(`(() => {
    const saves = [];
    const { saveState } = window.pageLink;
    window.pageLink.saveState = (...given) => (saves.push(given), Promise.resolve(true));
    document.querySelector('.gt-send-wrap .reset').click();
    window.pageLink.saveState = saveState;
    return saves.at(-1);
  })()`), [null, { reset: true }]);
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

test('contract: an agent cannot press Undo reset, and the person\'s press brings the answer back', IN_CHROME, async () => {
  const { client, openedUrls } = await openServiceAndClient();
  const tab = await openLive(client, 'contract', EXAMPLE_CONTRACT, openedUrls);
  const pageId = await tab.js(`location.pathname.split('/').filter(Boolean).at(-1)`);
  const press = (key: string) => tab.js(`[...document.querySelectorAll('button')].find(b => b.pageKey === '${key}').click()`);
  const answers = () => tab.js(`window.__skillPageHost.getState().answers.length`);
  await pressByText(tab, 'Agree');
  assert.equal(await answers(), 1);
  await press('reset');
  assert.equal(await answers(), 0);
  const act = await client.ask('tools/call', { name: 'skill_page_act', arguments: { pageId, op: 'press', label: 'Undo reset' } });
  assert.match(act.content[0].text, /Reset controls cannot be triggered by the model/);
  assert.equal(await answers(), 0);
  await press('undo-reset');
  assert.equal(await answers(), 1);
  assert.deepEqual(tab.exceptions, []);
});

test('eagle-eye: Escape closes the code panel and gives the focus back to its button, and an option with the focus comes out from under the decision', IN_CHROME, async () => {
  const { client, openedUrls } = await openServiceAndClient();
  const tab = await openLive(client, 'eagle-eye', EXAMPLE_BOX, openedUrls);
  await tab.js(`(() => { const b = document.getElementById('codeBtn'); b.focus(); b.click(); document.getElementById('loadCode').focus(); })()`);
  assert.equal(await tab.js(`document.getElementById('exportBox').hidden`), false);
  await pressKey(tab, 'Escape', 27);
  assert.deepEqual(await tab.js(`[document.getElementById('exportBox').hidden, document.activeElement.id]`), [true, 'codeBtn']);

  // Going back along a row on a phone, where the decision stays in view over the options.
  await tab.js(`document.getElementById('viewSheet').click()`);
  await tab.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 1, mobile: false }, tab.sessionId);
  await tab.js(`(() => { document.querySelectorAll('.grid button.cell')[2].focus(); const g = document.querySelector('.grid'); g.scrollLeft = g.scrollWidth; })()`);
  for (const at of [1, 0]) {
    await tab.js(`document.querySelectorAll('.grid button.cell')[${at}].focus()`);
    await waitFor(() => tab.js(`document.activeElement.getBoundingClientRect().left >= document.querySelector('.grid .dim').getBoundingClientRect().right`), 'the focused option lies under the decision');
  }
});

const statusOf = (tab: Tab) => tab.js(`document.querySelector('#sp-hosted-bar .sp-hosted-status')?.textContent`);
const pressing = (text: string) => `(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === decodeURIComponent("${encodeURIComponent(text)}")); b?.click(); return Boolean(b); })()`;
const answersIn = (tab: Tab) => tab.js(`JSON.stringify(window.__skillPageHost.getState().answers ?? [])`);
const pressByText = (tab: Tab, text: string) => tab.js(pressing(text));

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
const NOTICE = "document.querySelector('.sp-hosted-notice').textContent";
const RUN_DUE = 'window.__runDue()';

/** A refusal of the service, as its tools answer it. */
const refusal = (key: keyof typeof SKILL_PAGE_REFUSALS) => ({ isError: true, content: [{ type: 'text', text: `Refused: ${SKILL_PAGE_REFUSALS[key]}\nNEXT: ${SKILL_PAGE_REFUSAL_NEXTS[key]}` }] });
const opsOf = (host: AppHost) => host.hostCalls.map(call => call.arguments?.op);

const CLAUDE_DRAWS = { capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } }, clientInfo: { name: 'claude-code' } };
const OF_CLAUDE_PAGE = { 'claudecode/toolUseId': 'toolu_mcp_call_1' };
const inClaude = (card: string) => ({ _meta: { 'claudecode/toolUseId': card } });

const SEND = "document.querySelector('[data-send]').click()";
const noticeIs = (pane: Tab, words: string) => waitFor(async () => (await pane.iframeJs(NOTICE)) === words, words);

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

const LOOKS = { displayMode: 'inline', theme: 'dark', safeAreaInsets: { top: 0, right: 0, bottom: 8, left: 0 } };

// Holds page-link C42.
test('a page in a Claude chat asks for the height of what it shows, at most 640 px, and for none in the full view (GRIM-719)', IN_CHROME, async () => {
  const { client } = await openServiceAndClient({ greeting: CLAUDE_DRAWS });
  const opened = await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'eagle-eye', path: EXAMPLE_BOX, surface: 'mcp-app' }, ...inClaude('toolu_1') });
  const host = await openPaneHost(client, [opened], LOOKS, OF_CLAUDE_PAGE, true);
  const pane = await (await getBrowser())(host.urlOf(0, { card: 'toolu_1' }));
  cleanups.push(() => pane.close());
  const asks = (px: number, what: string) => waitFor(async () => (await pane.js('window.__heights?.at(-1)')) === px, `${what}: it asks for ${px} px`);
  const holds = (px: number) => pane.iframeJs(`(() => { const block = document.createElement('div'); block.style.height = '${px}px'; document.getElementById('skill-mount').replaceChildren(block); })()`);
  const shown = () => pane.iframeJs('Math.ceil(document.documentElement.getBoundingClientRect().height)');
  await asks(640, 'the whole example');
  await holds(120);
  await waitFor(async () => (await pane.js('window.__heights.at(-1)')) < 300, 'with little in it: it asks for less');
  await asks(await shown(), 'with little in it');
  await holds(900);
  await asks(640, 'with much in it');
  const isCard = () => pane.iframeJs(`document.documentElement.classList.contains('sp-in-chat')`);
  await pane.js(`window.__show('fullscreen', 1244, 1000)`);
  await waitFor(async () => !(await isCard()), 'in the full view it is no card');
  await pane.js('window.__heights = []');
  await holds(1500);
  // An ask would come with the frames in which the page is drawn again.
  await pane.js('new Promise(done => { let left = 30; const next = () => (left-- ? requestAnimationFrame(next) : done(true)); next(); })');
  assert.equal(await pane.js('window.__heights.join()'), '');
  await pane.js(`window.__show('inline', 1244)`);
  await asks(640, 'back in the chat');
  assert.equal(await isCard(), true);
});

/** What a person changes in each example, and what the page then shows of it. */
const CHANGES = {
  'eagle-eye': ["document.querySelector('#viewSheet').click(); [...document.querySelectorAll('[data-cell]')].slice(0, 2).forEach(cell => cell.click())", 'JSON.stringify(window.__skillPageHost.getState().sel)'],
  contract: [PICKS_JOB, 'JSON.stringify(window.__skillPageHost.getState().answers.map(([id, one]) => [id, one.fields]))'],
  groundtrack: ["document.querySelector('#next').click()", 'String(window.__skillPageHost.getState().move)'],
} as const;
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
/** From here on the page keeps each of its saves, and `SAVED` settles when the service has answered them all. */
const WATCH_SAVES = `(() => {
  const { saveState } = window.pageLink;
  window.__saves = [];
  window.pageLink.saveState = (...args) => { const saved = saveState(...args); window.__saves.push(saved); return saved; };
})()`;
const SAVED = 'Promise.all(window.__saves)';

const GROUNDTRACK_PATH = SKILL_PAGES.find(([skill]) => skill === 'groundtrack')![1];

// Holds page-link C33.
// The real page on the real service. skill-page-bridge.test.mts holds the card's own half, with a made-up page.
test('in the app one card of a page is live, a command runs in it alone, and Use it here moves the page with its answers', IN_CHROME, async () => {
  const openTab = await getBrowser();
  const [change, shows] = CHANGES['eagle-eye'];
  for (const cards of [['card-1', 'card-2'], [undefined, undefined]]) {
    const { client } = await openServiceAndClient();
    const what = cards[0] ? 'with card ids' : 'without';
    const openAs = (card: string | undefined, more = {}) => client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'eagle-eye', path: EXAMPLE_BOX, surface: 'mcp-app', ...more }, ...(card ? { _meta: { 'claudecode/toolUseId': card } } : {}) });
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

    const data = { ...JSON.parse(readFileSync(EXAMPLE_BOX, 'utf8')), title: 'A newer draft' };
    await client.ask('tools/call', { name: 'skill_page_open', arguments: { skill: 'eagle-eye', data, pageId, surface: 'mcp-app' } });
    await waitFor(async () => (await second.iframeJs(TITLE)) === data.title, `${what}: the live card shows the newer draft`);
    assert.notEqual(await first.iframeJs(TITLE), data.title);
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
    assert.equal(await first.iframeJs(TITLE), 'A newer draft', `${what}: the page came without its newer draft`);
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
    if (!cards[0]) {
      // In a Claude chat Reset tells the app and Brigade to forget the picks. What the page gives them to keep holds no link and no path.
      const [picks, after, ...saves] = await first.iframeJs(`(() => {
        const link = window.pageLink;
        const { getState } = window.__skillPageHost;
        const picks = getState();
        const saves = [];
        window.pageLink = { ...link, isQuiet: true, saveState: (...given) => (saves.push(given), Promise.resolve(true)) };
        document.getElementById('reset').click();
        window.pageLink = link;
        return [picks, JSON.stringify(getState().sel), ...saves];
      })()`);
      assert.doesNotMatch(JSON.stringify(picks), HOLDS_A_PLACE);
      assert.deepEqual(saves.at(-1), [null, { reset: true }]);
      assert.equal(after, before, 'and the page shows the picks it began with');
    }
    assert.deepEqual([first.exceptions, second.exceptions], [[], []]);
    const ran = ranOf(host);
    assert.ok(ran.length >= 2, `${what}: the cards ran the commands`);
    assert.deepEqual(ran, [...new Set(ran)], `${what}: one card alone ran each command`);
    await client.ask('tools/call', { name: 'skill_page_close', arguments: { pageId } });
  }
});

for (const [skill, path] of SKILL_PAGES) {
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
