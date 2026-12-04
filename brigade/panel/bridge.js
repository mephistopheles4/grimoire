// The page's way out, and the only file that knows the page is an MCP App, and in which app
// (docs/spec/0020-brigade-panel-antigravity.md, S7.2, and 0022-brigade-panel-codex.md, S7).
// panel.js and panel.css know nothing of the app, so a page that runs elsewhere brings another
// file with this one function.
//
// connectHost() answers:
//   words                       the sentences that name what is around the page, each a title and
//                               its paragraphs: `end` when the page has ended, `pick` above the
//                               list of leads, `none` when there is no lead. Two are one sentence each:
//                               `chat` while the page stands in the chat, and `acts`, by the snapshot's
//                               `acts`, when what the owner presses does not pass. The service can also
//                               refuse the page's own calls for that reason: `refused` is then `acts.changed`.
//   isDocked()                  whether the page stands beside the chat, and not in it.
//   onDocked(then)              calls `then` once that is known, and at each change of it.
//   call(tool, inputs, isPoll)  one call to the Brigade service. Never rejects. Answers { data },
//                               { refused: words }, { hasEnded: true } when the service no longer
//                               knows this page, or {} when no answer came.
//   send(text)                  one message to the lead as the owner's words: 'taken', 'refused',
//                               or 'silent' when no answer came.
//   canSend()                   whether there is a chat to send to. Without one there is no `send`.
//   canRaise                    whether the level may go up from here. If not, `words.raise` says where,
//                               by the lead's app as the list of leads names it.
//   isLink(url), open(url)      whether an address may be opened, and whether it was. There is no
//                               `open` where the page's own links open by themselves.
//   opened, leave()             only where the page was opened for one lead and signed in: a
//                               promise of that lead's id, and what signs the page out.
// It also sets the theme, the app's colours and the `touch` class, and keeps them up to date.
function connectHost() {
  'use strict';
  const MAX_CALLS = 4;
  const PATIENCE = 30_000;
  const LINKS = ['https://github.com/', 'https://linear.app/'];
  // A refusal has no code, so these two are known by their words (brigade/service/words.ts).
  const KEY_GONE = 'Refused: this page of the Brigade panel is no longer known: close the panel and open it again.';
  const FORM_UNKNOWN = 'Refused: Codex sent this call in a form that this version of grimoire does not know, so nothing was done. Tell the owner that grimoire has to be updated.';
  // By the name that the service gives the app (`Host` in brigade/service/wire.ts).
  const WORDS = {
    antigravity: {
      end: {
        title: 'Close this panel and open it again',
        says: [
          "The Brigade service no longer knows this page. Either it restarted, or the page was read ten more times, which a model can do too. Open Brigade again from the side pane's + menu, under Plugins.",
          "Your decisions are kept. After a restart the level is 1 Manual, and sessions other than Claude Code's have ended. Without one, the level and the sessions are as they were, and the lead goes on.",
        ],
      },
      pick: { title: 'Which lead?', says: ['The app did not say which conversation this panel belongs to.'] },
      none: { title: 'No lead yet', says: ['In an Antigravity conversation, ask the agent to load the head-chef skill. Its work then shows here.'] },
    },
    // Its calls always name their chat, so there is no list of leads to pick from.
    codex: {
      end: {
        title: 'Close this panel and open it again',
        says: [
          "The Brigade service no longer knows this page. Either it restarted, or the page was read ten more times, which a model can do too. Open Brigade again from the app's own list, or ask the lead to open it.",
          "Your decisions are kept. After a restart the level is 1 Manual, and sessions other than Claude Code's have ended. Without one, the level and the sessions are as they were, and the lead goes on.",
        ],
      },
      none: { title: 'No lead yet', says: ['In a Codex chat, ask for the head-chef skill. Its work then shows here.'] },
      chat: 'Press Expand to open Brigade beside this chat.',
      acts: {
        unproven: 'The buttons work once the lead has used Brigade in this chat.',
        changed: 'Codex has changed how it marks calls, so the buttons are off and the level is 1. Update grimoire. Until then, tell the lead in the chat.',
      },
    },
  };

  const ownData = id => JSON.parse(document.getElementById(id).textContent);
  const key = ownData('page-key');
  const app = ownData('page-host');
  // It draws the page in the chat or beside it. What a page sends there its model does not take as the owner's.
  const isCodex = app === 'codex';
  const waiting = new Map();
  const queue = [];
  let last = 0;
  let running = 0;
  let abilities = {};
  let context = {};
  let moved = () => {};
  const isDocked = () => !isCodex || context.displayMode === 'fullscreen';

  const post = message => window.parent.postMessage({ jsonrpc: '2.0', ...message }, '*');

  // Answers { result }, { error } or, when the app stays silent, {}.
  const request = (method, params) =>
    new Promise(done => {
      const id = ++last;
      const end = answer => {
        clearTimeout(patience);
        waiting.delete(id);
        done(answer);
      };
      const patience = setTimeout(end, PATIENCE, {});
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
      // What was asked for and not sent yet was for the place where the page stood.
      for (const { done } of queue.splice(0)) done({});
      moved();
      return;
    }
    if (id === undefined) return; // What open_brigade was given and answered: the page asks for its own data.
    if (method === 'ping' || method === 'ui/resource-teardown') return post({ id, result: {} });
    post({ id, error: { code: -32601, message: 'Method not found' } });
  });

  // --- the app's look ---

  const VARIABLE = /^--[a-zA-Z0-9_-]{1,80}$/;
  // The panel's colours, and what the standard calls them. They are used as a full set or not at all.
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
    request('tools/call', { name, arguments: { ...inputs, key } }).then(({ result }) => {
      running--;
      if (!result) done({});
      else if (result.isError) {
        const refused = String(result.content?.[0]?.text ?? 'Refused.');
        done(refused === KEY_GONE ? { hasEnded: true } : { refused: refused === FORM_UNKNOWN ? WORDS.codex.acts.changed : refused });
      }
      else done(result.structuredContent ? { data: result.structuredContent } : {});
      next();
    });
  }

  const ready = request('ui/initialize', {
    protocolVersion: '2026-01-26',
    appInfo: { name: 'brigade-panel', version: '1' },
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

  const isLink = url => typeof url === 'string' && LINKS.some(start => url.startsWith(start));

  return {
    words: WORDS[app],
    isDocked,
    onDocked: then => ready.then(() => {
      moved = then;
      then();
    }),
    call: async (name, inputs, isPoll = false) => {
      await ready;
      return new Promise(done => {
        queue.push({ name, inputs, isPoll, done });
        next();
      });
    },
    send: async text => {
      const { result, error } = await request('ui/message', { role: 'user', content: [{ type: 'text', text }] });
      return error || result?.isError ? 'refused' : result ? 'taken' : 'silent';
    },
    canSend: () => !isCodex && abilities.message !== undefined,
    canRaise: true,
    isLink,
    open: async url => {
      if (!isLink(url) || abilities.openLinks === undefined) return false;
      const { result } = await request('ui/open-link', { url });
      return result !== undefined && !result.isError;
    },
  };
}
