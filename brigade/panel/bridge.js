// A page's way out, and the only file that knows the page is an MCP App, and in which app
// (docs/spec/0020-brigade-panel-antigravity.md, S7.2, and 0022-brigade-panel-codex.md, S7). The
// Brigade panel and the voice page in ../voice use it. The panel in a browser has browser.js instead.
//
// connectHost({ name, inputs, isVouched, startsOver }) takes the page's name for the app, what goes
// with each call, whether the owner vouches for its lines in a chat that believes no page (Codex),
// and whether a move of the page drops what it asked for and was not sent yet. It answers:
//   app                         'antigravity' or 'codex'.
//   words                       the Brigade panel's sentences on what is around it, each a title and
//                               its paragraphs: `pick` above the list of leads, `none` when
//                               there is no lead. `chat` is one sentence, for the page in the chat.
//   isDocked()                  whether the page stands beside the chat, and not in it.
//   onDocked(then)              calls `then` once that is known, and at each change of it.
//   onOpened(then)              calls `then` when the tool that opens the page was answered.
//   call(tool, inputs, isPoll)  one call to the page's server. Never rejects. Answers { data },
//                               { refused: words }, or {} when no answer came.
//   send(text, late)            one message to the chat as the owner's words: 'taken', 'refused',
//                               or 'silent' when no answer came. A later one goes to `late`.
//   canSend()                   whether this page sends here. Without it there is no `send`.
//   canDeliver(isVouched)       whether the Brigade panel may take its lead's queue into the chat here: in Codex
//                               only once the owner has sent the sentence the service gave it (spec 0055, S5.2).
//   isLink(url), open(url)      whether an address may be opened, and whether it was.
// It also sets the theme, the app's colours and the `touch` class, and keeps them up to date.
function connectHost(page) {
  'use strict';
  const MAX_CALLS = 4;
  const PATIENCE = 30_000;
  // By the name that the service gives the app (`Host` in brigade/service/wire.ts).
  const WORDS = {
    antigravity: {
      pick: { title: 'Which lead?', says: ['The app did not say which conversation this panel belongs to.'] },
      none: { title: 'No lead yet', says: ['In an Antigravity conversation, ask the agent to load the head-chef skill. Its work then shows here.'] },
    },
    // Its calls always name their chat, so there is no list of leads to pick from.
    codex: {
      none: { title: 'No lead yet', says: ['In a Codex chat, ask for the head-chef skill. Its work then shows here.'] },
      chat: 'Press Expand to open Brigade beside this chat.',
    },
  };

  // A page that does not say its app ends here: it could else count as one that may send.
  const app = JSON.parse(document.getElementById('page-host').textContent);
  // It draws the page in the chat or beside it.
  const isCodex = app === 'codex';
  const waiting = new Map();
  const queue = [];
  let last = 0;
  let running = 0;
  let abilities = {};
  let context = {};
  let moved = () => {};
  let tellOpened = () => {};
  const isDocked = () => !isCodex || context.displayMode === 'fullscreen';

  const post = message => window.parent.postMessage({ jsonrpc: '2.0', ...message }, '*');

  // Answers { result }, { error } or, when the app stays silent, {}. An answer after that goes to `late`.
  const request = (method, params, late) =>
    new Promise(done => {
      const id = ++last;
      const end = answer => {
        clearTimeout(patience);
        waiting.delete(id);
        done(answer);
      };
      const patience = setTimeout(() => {
        end({});
        if (!late) return;
        waiting.set(id, answer => {
          waiting.delete(id);
          late(answer);
        });
      }, PATIENCE);
      waiting.set(id, end);
      post({ id, method, params });
    });

  window.addEventListener('message', ({ source, data }) => {
    if (source !== window.parent || data?.jsonrpc !== '2.0') return;
    const { id, method, params } = data;
    if (method === undefined) {
      const end = waiting.get(id);
      if (typeof end === 'function') end(data.error ? { error: true } : { result: data.result ?? {} });
      return;
    }
    if (method === 'ui/notifications/host-context-changed') {
      const was = isDocked();
      dress(params ?? {});
      if (isDocked() === was) return;
      if (page.startsOver) for (const { done } of queue.splice(0)) done({});
      moved();
      return;
    }
    if (method === 'ui/notifications/tool-result') return tellOpened();
    if (id === undefined) return; // What the opening tool was given and answered is not read: the page asks for its own data.
    if (method === 'ping' || method === 'ui/resource-teardown') return post({ id, result: {} });
    post({ id, error: { code: -32601, message: 'Method not found' } });
  });

  // --- the app's look ---

  const VARIABLE = /^--[a-zA-Z0-9_-]{1,80}$/;
  // The pages' colours, and what the standard calls them. They are used as a full set or not at all.
  const COLOURS = {
    '--ground': '--color-background-primary', '--raised': '--color-background-secondary',
    '--text': '--color-text-primary', '--soft': '--color-text-secondary',
    '--edge': '--color-border-primary', '--line': '--color-border-secondary',
    '--solid': '--color-background-inverse', '--on-solid': '--color-text-inverse',
    '--you': '--color-text-info', '--you-bg': '--color-background-info', '--you-line': '--color-border-info',
    '--warn': '--color-text-warning', '--warn-bg': '--color-background-warning', '--warn-line': '--color-border-warning',
    '--bad': '--color-text-danger', '--bad-bg': '--color-background-danger', '--bad-line': '--color-border-danger',
  };
  const ALONE = { '--sans': '--font-sans', '--mono': '--font-mono', '--r': '--border-radius-md' };

  function dress(changes) {
    context = { ...context, ...changes };
    const root = document.documentElement;
    if (['light', 'dark'].includes(context.theme)) root.style.setProperty('color-scheme', context.theme);
    for (const [name, value] of Object.entries(changes.styles?.variables ?? {})) {
      if (!VARIABLE.test(name)) continue;
      if (typeof value === 'string') root.style.setProperty(name, value);
      else root.style.removeProperty(name);
    }
    const given = name => root.style.getPropertyValue(name).trim() !== '';
    const isWhole = Object.values(COLOURS).every(given);
    const use = (own, theirs, isOn) => (isOn ? document.body.style.setProperty(own, `var(${theirs})`) : document.body.style.removeProperty(own));
    for (const [own, theirs] of Object.entries(COLOURS)) use(own, theirs, isWhole);
    use('--good', '--color-text-success', isWhole && given('--color-text-success'));
    for (const [own, theirs] of Object.entries(ALONE)) use(own, theirs, given(theirs));
    document.body.classList.toggle('touch', context.deviceCapabilities?.touch === true);
  }

  // --- the calls ---

  // The app refuses a fifth call at once. A press goes ahead of every poll that waits.
  function next() {
    if (running >= MAX_CALLS || queue.length === 0) return;
    const press = queue.findIndex(({ isPoll }) => !isPoll);
    const [{ name, inputs, done }] = queue.splice(Math.max(press, 0), 1);
    running++;
    request('tools/call', { name, arguments: { ...inputs, ...page.inputs } }).then(({ result }) => {
      running--;
      if (!result) done({});
      else if (result.isError) done({ refused: String(result.content?.[0]?.text ?? 'Refused.') });
      else done(result.structuredContent ? { data: result.structuredContent } : {});
      next();
    });
  }

  const ready = request('ui/initialize', {
    protocolVersion: '2026-01-26',
    appInfo: { name: page.name, version: '1' },
    appCapabilities: { availableDisplayModes: isCodex ? ['inline', 'fullscreen'] : ['inline'] },
  }).then(({ result }) => {
    abilities = result?.hostCapabilities ?? {};
    dress(result?.hostContext ?? {});
    post({ method: 'ui/notifications/initialized' });
    // In the chat the app gives the page the height it asks for. In the side pane it does not look.
    new ResizeObserver(() => {
      if (context.displayMode !== 'inline') return;
      const { width, height } = document.documentElement.getBoundingClientRect();
      post({ method: 'ui/notifications/size-changed', params: { width: Math.ceil(width), height: Math.ceil(height) } });
    }).observe(document.documentElement);
  });

  // Spec 0047, S4.3: any https address with a named host, no userinfo and no port, read back
  // unchanged. The service builds each address from a checked parse; this is the page's own check.
  const isLink = url => {
    if (typeof url !== 'string' || !url.startsWith('https://')) return false;
    try {
      const u = new URL(url);
      const last = u.hostname.split('.').at(-1) ?? '';
      return u.protocol === 'https:' && u.username === '' && u.password === '' && u.port === '' && u.href === url && u.hostname.includes('.') && /^[a-z]/.test(last);
    } catch {
      return false;
    }
  };

  const howTaken = ({ result, error }) => (error || result?.isError ? 'refused' : result ? 'taken' : 'silent');

  return {
    app,
    words: WORDS[app],
    isDocked,
    onDocked: then => ready.then(() => {
      moved = then;
      then();
    }),
    onOpened: then => (tellOpened = then),
    call: async (name, inputs, isPoll = false) => {
      await ready;
      return new Promise(done => {
        queue.push({ name, inputs, isPoll, done });
        next();
      });
    },
    send: async (text, late) => {
      await ready;
      return howTaken(await request('ui/message', { role: 'user', content: [{ type: 'text', text }] }, late && (answer => late(howTaken(answer)))));
    },
    canSend: () => (app === 'antigravity' || page.isVouched === true) && abilities.message !== undefined,
    canDeliver: isVouched => (app === 'antigravity' || isVouched === true) && abilities.message !== undefined,
    isLink,
    open: async url => {
      if (!isLink(url) || abilities.openLinks === undefined) return false;
      const { result } = await request('ui/open-link', { url });
      return result !== undefined && !result.isError;
    },
  };
}
