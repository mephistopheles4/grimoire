// The app's part in the tests of the pages that open in a chat: a sandboxed frame with the page in it, and what an app
// does for it by the rules of MCP Apps (GRIM-719). It gives the opening result as each app does, passes the page's calls
// on to the service, and refuses what an app refuses. `problems` names each rule that the page broke, and `close` fails with them.

import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

type Ask = (method: string, params?: object) => Promise<any>;
/** The answer of the tool that opens the page, as the service gave it. */
export type Opening = { structuredContent?: any; content?: unknown; isError?: boolean };
/** How the page is mounted. */
export type Mount = {
  /** What the page gets of the opening result: all of it, its text alone, or nothing. */
  opening?: 'data' | 'text' | 'never';
  /** Takes `structuredContent` out of each answer to the page, as Claude does where a plugin watches its calls. */
  strip?: boolean;
  /** The app's id of the card, which it tells the page; left out where an app gives none. */
  card?: string;
};
export type AppHost = Awaited<ReturnType<typeof openAppHost>>;

const inScript = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c');

/** Plays the app for the page `html`, opened by each of `openings`. */
export async function openAppHost({ ask, html, openings, hostContext = {}, callMeta, hostVersion = '1.0', isSized = false, keepsDrafts = true }: { /** The app keeps a draft for each card, as Claude does. */ keepsDrafts?: boolean; /** Gives the page's frame the height the page asks for, in a chat of 1244 px. */ isSized?: boolean; ask: Ask; html: string; openings: Opening[]; hostContext?: object; hostVersion?: string; /** What the app says of each call of the page. */ callMeta?: object }) {
  const forPage = new Set<string>((await ask('tools/list')).tools.filter((tool: any) => tool._meta?.ui?.visibility?.includes('app')).map((tool: any) => tool.name));
  const problems: string[] = [];
  const hostCalls: any[] = [];
  const host = {
    hostCalls,
    problems,
    /** What the app keeps for each card: the draft of the page in it. */
    drafts: new Map<string, any>(),
    /** By its `op`, what a call of the page gets in place of the service's answer. */
    answers: {} as Record<string, object | undefined>,
    /** Each call of the page and each answer, in their order, as one short line, for a failed wait to tell. */
    trail: [] as string[],
    /** Which calls of the page wait before they go to the service, and for what: a call that is slow on its way. */
    holds: (_args: any): Promise<unknown> | undefined => undefined,
    /** What the app makes of the service's answer to a call before the page gets it, or a promise of that: an answer that is slow on its way back. */
    passes: (_args: any, answer: any): any => answer,
    /** Until a test says that the person acted, the page is only loading, and may send nothing. */
    personActed: false,
    /** Where the page of an opening is mounted: its `pageId`, or the opening's place in the list. */
    urlOf: (page: string | number, { opening = 'data', strip = false, card = '' }: Mount = {}) => {
      const index = typeof page === 'number' ? page : openings.findIndex(one => one.structuredContent?.pageId === page);
      return `http://127.0.0.1:${(server.address() as AddressInfo).port}/host?${new URLSearchParams({ index: String(index), opening, strip: String(strip), card })}`;
    },
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>(done => server.close(() => done()));
      assert.deepEqual(problems.splice(0), [], "the page keeps the app's rules");
    },
  };

  const pageOf = (query: URLSearchParams) => {
    const { content, structuredContent, isError } = openings[Number(query.get('index'))]!;
    const text = { content, ...(isError ? { isError } : {}) };
    const card = query.get('card');
    const context = { ...hostContext, ...(card ? { toolInfo: { id: card, tool: { name: 'skill_page_open', inputSchema: { type: 'object' } } } } : {}) };
    const draft = host.drafts.get(card ?? '');
    if (draft) Object.assign(context, { viewState: draft });
    const opened = { data: { ...text, structuredContent }, text, never: undefined }[query.get('opening') as 'data' | 'text' | 'never'];
    return `<!doctype html><html><body>
      <iframe id="app" sandbox="allow-scripts"${isSized ? ' style="width:1244px;height:150px;border:0"' : ''}></iframe>
      <script>
        const opened = ${inScript(opened ?? null)};
        const frame = document.getElementById('app');
        const tell = message => frame.contentWindow.postMessage({ jsonrpc: '2.0', ...message }, '*');
        // The app goes on only when the problem is noted, so a test that sees a later answer sees the problem too.
        const broke = what => {
          const note = new XMLHttpRequest();
          note.open('POST', '/broke', false);
          note.send(what);
        };
        let isReady = false;
        // An app passes a page's saves on in their order, which requests side by side would not keep.
        let lastSave = Promise.resolve();
        window.__uiMessages = [];
        // As Claude does when the person moves the card to another pane, resizes that or puts the card back. In the chat the page asks for its height.
        let mode = ${inScript((hostContext as { displayMode?: string }).displayMode ?? null)};
        window.__show = (displayMode, width, height) => {
          mode = displayMode;
          Object.assign(frame.style, { width: width + 'px', ...(height ? { height: height + 'px' } : {}) });
          tell({ method: 'ui/notifications/host-context-changed', params: { displayMode } });
        };
        /** The app takes the card away, and gives the page its moment for that. */
        window.__end = () => tell({ id: 'end', method: 'ui/resource-teardown', params: {} });
        window.__messageAnswer = { result: {} };
        window.addEventListener('message', async ({ data: msg, source }) => {
          if (source !== frame.contentWindow || !msg || typeof msg !== 'object') return;
          window.__uiMessages.push(msg);
          if (msg.jsonrpc !== '2.0') broke('a message that is not JSON-RPC 2.0');
          if (!isReady && /^(tools|resources)\\/|^ui\\/(message|open-link|request-display-mode)$/.test(msg.method ?? '')) broke(msg.method + ' before ui/notifications/initialized');
          if (msg.method === 'ui/initialize') {
            tell({ id: msg.id, result: { protocolVersion: '2026-01-26', hostInfo: { name: 'test-host', version: ${inScript(hostVersion)} }, hostCapabilities: {}, hostContext: ${inScript(context)} } });
          } else if (msg.method === 'ui/notifications/initialized') {
            isReady = true;
            if (opened) tell({ method: 'ui/notifications/tool-result', params: opened });
          } else if (msg.method === 'tools/call') {
            const call = () => fetch('/call?strip=${query.get('strip')}', { method: 'POST', body: JSON.stringify(msg.params) }).then(answer => answer.json());
            const answer = msg.params.arguments?.op === 'state' ? (lastSave = lastSave.then(call, call)) : call();
            tell({ id: msg.id, ...(await answer) });
            window.__told = msg.params.arguments?.op;
          } else if (msg.method === 'ui/notifications/size-changed' && ${inScript(isSized)}) {
            // As Claude does: in the chat the frame gets the height its page asks for, up to 5000 px. In a pane it has the pane's.
            window.__heights = [...(window.__heights ?? []), msg.params.height];
            if (mode !== 'fullscreen') frame.style.height = Math.min(msg.params.height, 5000) + 'px';
          } else if (msg.method === 'ui/set-view-state' && ${inScript(keepsDrafts)}) {
            // As Claude does: one draft for a card, which comes back when the card loads again.
            await fetch('/draft?card=${encodeURIComponent(card ?? '')}', { method: 'POST', body: JSON.stringify(msg.params.state) });
            tell({ id: msg.id, result: {} });
          } else if (msg.method === 'ui/set-view-state') {
            tell({ id: msg.id, error: { code: -32601, message: 'Method not found' } });
          } else if (msg.method === 'ui/request-display-mode') {
            // As Claude does for a page that asks with no press of the person.
            tell({ id: msg.id, error: { code: -32000, message: 'Refused: no press.' } });
          } else if (msg.method === 'ui/message' && window.__messageAnswer) {
            tell({ id: msg.id, ...window.__messageAnswer });
          }
        });
        frame.srcdoc = ${inScript(html)};
      </script>
    </body></html>`;
  };

  const callOf = async (call: { name: string; arguments?: any }, strip: boolean) => {
    hostCalls.push(call);
    if (!forPage.has(call.name)) {
      problems.push(`a call of ${call.name}, which is not for the page`);
      return { error: { code: -32000, message: `${call.name} is not for the page` } };
    }
    const op = call.arguments?.op;
    if (op === 'submit' && !host.personActed) problems.push('a send while the page was only loading');
    const { view, take } = call.arguments ?? {};
    const named = `${op}${take ? ' take' : ''} ${String(view ?? 'no view').slice(0, 4)}`;
    host.trail.push(`${Date.now()} > ${named}`);
    await host.holds(call.arguments ?? {});
    if (host.answers[op]) return { result: host.answers[op] };
    const { structuredContent, ...text } = await ask('tools/call', { name: call.name, arguments: call.arguments, ...(callMeta ? { _meta: callMeta } : {}) });
    const { ok, elsewhere, view: given } = structuredContent ?? {};
    host.trail.push(`${Date.now()} < ${named} ${JSON.stringify({ ok, elsewhere, given: given?.slice(0, 4) })}`);
    return { result: await host.passes(call.arguments ?? {}, strip || !structuredContent ? text : { ...text, structuredContent }) };
  };

  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url!, 'http://127.0.0.1');
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(part);
    const body = Buffer.concat(parts).toString('utf8');
    if (url.pathname === '/host') return void response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(pageOf(url.searchParams));
    if (url.pathname === '/draft') host.drafts.set(url.searchParams.get('card')!, JSON.parse(body));
    if (url.pathname === '/broke') problems.push(body);
    else if (url.pathname === '/call') {
      const answer = await callOf(JSON.parse(body), url.searchParams.get('strip') === 'true').catch(error => ({ error: { code: -32000, message: String(error.message) } }));
      return void response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(answer));
    }
    response.writeHead(url.pathname === '/broke' || url.pathname === '/draft' ? 204 : 404).end();
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  return host;
}
