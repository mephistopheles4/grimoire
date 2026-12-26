// A page's way out, and the only file that knows the page is an MCP App, and in which app
// (docs/spec/brigade-panel/03-modules.md). The
// Brigade panel and the voice page in ../voice use it. The panel in a browser has browser.js instead.
//
// connectHost({ name, inputs, isVouched, startsOver }) takes the page's name for the app, what goes
// with each call, whether the owner vouches for its lines in a chat that believes no page (Codex),
// and whether a move of the page drops what it asked for and was not sent yet. It answers:
//   app                         'antigravity', 'codex' or 'claude-code'.
//   words                       the Brigade panel's sentences on what is around it, each a title and
//                               its paragraphs: `pick` above the list of leads, `none` when
//                               there is no lead. `chat` is one sentence, for the page in the chat.
//   least                       the least time between two questions of a page that goes on asking.
//   hasRoom                     whether the page shows the phone room.
//   isDocked()                  whether the page stands beside the chat, and not in it.
//   onDocked(then)              calls `then` once that is known, and at each change of it or of canExpand.
//   canExpand()                 whether the page stands in the chat and the app says it can put it beside.
//   expand()                    asks the app for that: nothing when it did, or the words to show when it did not.
//   onOpened(then)              calls `then` when the tool that opens the page was answered.
//   call(tool, inputs, isPoll)  one call to the page's server. Never rejects. Answers { data },
//                               { refused: words }, or {} when no answer came. `isPoll`
//                               says that no press made it.
//   send(text, late, lead)      one message to the chat as the owner's words: 'taken', 'refused',
//                               or 'silent' when no answer came. A later one goes to `late`. In a browser and
//                               beside Claude's chat it goes through the service, needs the lead, and can
//                               also answer 'unheard' and 'waiting' (./browser.js).
//   canSend(isChosen, isVouched)  whether this page sends here. A page whose lead was chosen from a list
//                               stands in no chat of that lead's.
//   canDeliver(isVouched)       whether the lead's queue may come into the chat here (brigade-panel C42 to C45).
//   isLink(url), open(url)      whether an address may be opened, and whether it was.
// It also sets the theme, the app's colours and the `touch` class, and keeps them up to date.
function connectHost(page) {
  'use strict';
  const MAX_CALLS = 4;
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
    'claude-code': {
      none: { title: 'No lead yet', says: ['This chat leads no brigade yet. Type /brigade, or ask for the head-chef skill.'] },
      chat: "To see all of Brigade beside this chat, press the app's own Show in another pane.",
      // Only a new page helps one whose chat has lost the plugin's server, and the page cannot tell that from a restart.
      lost: 'If this lasts, the chat may have lost it. Type /brigade browser for a panel that works.',
    },
  };

  // A page that does not say its app ends here: it could else count as one that may send.
  const app = JSON.parse(document.getElementById('page-host').textContent);
  // What it can do, by the table in ../apps.mjs. An app that the table does not know needs
  // the code that the owner vouched for.
  const can = apps.pageOf(app);
  const view = apps.viewOf(app);
  const docks = view?.docks === true;
  // Claude Code may look at each call before it lets it through, for up to 10 seconds (GRIM-719), and the service holds a question for 20.
  const isView = view?.inChat === true;
  const PATIENCE = isView ? 45_000 : 30_000;
  const MAX_IN_CHAT_PX = 640;
  const needsNoCode = can?.needsCode === false;
  const queue = [];
  let running = 0;
  let context = {};
  let moved = () => {};
  let tellOpened = () => {};
  // An app that cannot dock a page always draws it beside the chat, so there it counts as docked.
  const isDocked = () => !docks || context.displayMode === 'fullscreen';
  // Where the app has a sign of its own for it, the page has no button.
  const canExpand = () => !isView && !isDocked() && context.availableDisplayModes?.includes('fullscreen') === true;

  // The ext-apps App class (../panel/app-library.ts) speaks to the app. It sizes the page itself only in the chat, below.
  const host = new McpApps.App(
    { name: page.name, version: '1' },
    { availableDisplayModes: docks ? ['inline', 'fullscreen'] : ['inline'] },
    { autoResize: false },
  );
  // The app's answer, as { result }, { error } or, when it stays silent past PATIENCE, {}. An answer after that goes to `late`.
  const asked = (asking, late) =>
    new Promise(done => {
      let isOver = false;
      const end = answer => {
        if (isOver) return late?.(answer);
        isOver = true;
        clearTimeout(patience);
        done(answer);
      };
      const patience = setTimeout(() => {
        isOver = true;
        done({});
      }, PATIENCE);
      // The App class gets the longest wait a timer allows, so it never gives up first: PATIENCE decides, and an answer after it goes to `late`.
      asking({ timeout: 2 ** 31 - 1 }).then(result => end({ result: result ?? {} }), () => end({ error: true }));
    });

  function change(changes) {
    const was = isDocked();
    const could = canExpand();
    dress(changes ?? {});
    if (isView) tellSize();
    if (isDocked() === was && canExpand() === could) return;
    if (page.startsOver) for (const { done } of queue.splice(0)) done({});
    moved();
  }
  host.addEventListener('hostcontextchanged', change);
  // What the opening tool was given and answered is not read: the page asks for its own data.
  host.addEventListener('toolresult', () => tellOpened());
  host.onteardown = async () => ({});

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
      // The App class gives each name the app left out as undefined: that is no change.
      if (typeof value === 'string') root.style.setProperty(name, value);
      else if (value !== undefined) root.style.removeProperty(name);
    }
    const given = name => root.style.getPropertyValue(name).trim() !== '';
    const isWhole = Object.values(COLOURS).every(given);
    const use = (own, theirs, isOn) => (isOn ? document.body.style.setProperty(own, `var(${theirs})`) : document.body.style.removeProperty(own));
    for (const [own, theirs] of Object.entries(COLOURS)) use(own, theirs, isWhole);
    use('--good', '--color-text-success', isWhole && given('--color-text-success'));
    // In Claude's dark theme the first background is the one of raised parts, and the third is next to the app's own page (GRIM-799).
    if (isView && isWhole && given('--color-background-tertiary')) use('--ground', '--color-background-tertiary', true);
    for (const [own, theirs] of Object.entries(ALONE)) use(own, theirs, given(theirs));
    document.body.classList.toggle('touch', context.deviceCapabilities?.touch === true);
    // What the app lays over the page's edges.
    for (const [side, px] of Object.entries(changes.safeAreaInsets ?? {})) root.style.setProperty(`--clear-${side}`, `${px > 0 ? px : 0}px`);
  }

  // --- the calls ---

  /** The data as text: Claude Code drops the data itself where a hook of the owner's covers the tool. */
  function inText(text) {
    try {
      const data = JSON.parse(text);
      return typeof data === 'object' && data !== null ? data : undefined;
    } catch {
      return undefined;
    }
  }

  // The app refuses a fifth call at once. A press goes ahead of every other call that waits.
  function next() {
    if (running >= MAX_CALLS || queue.length === 0) return;
    const press = queue.findIndex(({ isPoll }) => !isPoll);
    const [{ name, inputs, done }] = queue.splice(Math.max(press, 0), 1);
    running++;
    asked(options => host.callServerTool({ name, arguments: { ...inputs, ...page.inputs } }, options)).then(({ result }) => {
      running--;
      if (!result) done({});
      else if (result.isError) done({ refused: String(result.content?.[0]?.text ?? 'Refused.') });
      else {
        const data = result.structuredContent ?? inText(result.content?.[0]?.text);
        done(data ? { data } : {});
      }
      next();
    });
  }

  // An app silent past PATIENCE gets the page as it is: its look and its size are set up either way.
  const ready = host.connect(new McpApps.PostMessageTransport(window.parent, window.parent), { timeout: PATIENCE }).catch(() => {}).then(() => {
    dress(host.getHostContext() ?? {});
    // In the chat the app gives the page the height it asks for. In the side pane it does not look.
    new ResizeObserver(tellSize).observe(document.documentElement);
  });
  /** The box of the page and never its window's height, or the page would grow to the app's limit. */
  function tellSize() {
    if (isView ? isDocked() : context.displayMode !== 'inline') return;
    const { width, height } = document.documentElement.getBoundingClientRect();
    void host.sendSizeChanged({ width: Math.ceil(width), height: Math.min(Math.ceil(height), isView ? MAX_IN_CHAT_PX : Infinity) }).catch(() => {});
  }
  const abilities = () => host.getHostCapabilities() ?? {};

  // brigade-panel C29: any https address with a named host, no userinfo and no port, read back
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

  const call = async (name, inputs, isPoll = false) => {
    await ready;
    return new Promise(done => {
      queue.push({ name, inputs, isPoll, done });
      next();
    });
  };
  // Claude's chat takes no line from a page, so the lead's own mod puts it in.
  const sendByService = async (line, lead) => {
    const { data, refused } = await call('panel_send_line', { lead, line });
    return data?.how ?? (refused === undefined ? 'silent' : 'refused');
  };
  const howTaken = ({ result, error }) => (error || result?.isError ? 'refused' : result ? 'taken' : 'silent');

  return {
    app,
    words: WORDS[app],
    least: isView ? 5000 : 500,
    hasRoom: !isView,
    isDocked,
    onDocked: then => ready.then(() => {
      moved = then;
      then();
    }),
    canExpand,
    expand: async () => {
      const { result } = await asked(options => host.requestDisplayMode({ mode: 'fullscreen' }, options));
      if (result?.mode !== 'fullscreen') return "The app kept this page in the chat. Open it with the app's own Expand button.";
      change({ displayMode: result.mode });
    },
    onOpened: then => (tellOpened = then),
    call,
    send: async (text, late, lead) => {
      if (isView) return sendByService(text, lead);
      await ready;
      return howTaken(await asked(options => host.sendMessage({ role: 'user', content: [{ type: 'text', text }] }, options), late && (answer => late(howTaken(answer)))));
    },
    canSend: (isChosen, isVouched) => isView || (isChosen !== true && (needsNoCode || page.isVouched === true || isVouched === true) && abilities().message !== undefined),
    canDeliver: isVouched => (needsNoCode || isVouched === true) && abilities().message !== undefined,
    isLink,
    open: async url => {
      if (!isLink(url) || abilities().openLinks === undefined) return false;
      const { result } = await asked(options => host.openLink({ url }, options));
      return result !== undefined && !result.isError;
    },
  };
}
