// The page's way out in a browser (ADR 0021): the
// same one function as in bridge.js, which says what it answers. The page signs in with the code
// in its address. Its token is kept for the tab, so the page goes on when it is loaded again. What
// differs here:
//   app                         is not there, as no app is around the page.
//   open                        is not there, as the page's own links open by themselves.
//   send(text, late, lead)      goes through the service, as no app is around the page. It answers 'unheard'
//                               too, when nothing beside the lead's chat took the message, and 'waiting'
//                               when it goes in once the lead's step has ended.
//   call(tool, inputs, isPoll)  answers { hasEnded: true } too, when the page is signed in no more.
//   trail                       is the tab's history, where the page keeps its places (B8). In an app there is none.
//   opened, leave()             a promise of the id of the lead that the page was opened for, and
//                               what signs the page out.
function connectHost() {
  'use strict';
  const code = location.hash.slice(1);
  // A page that is loaded again finds its place there. A new link starts anew.
  history.replaceState(code === '' ? history.state : null, '', '/');

  const MAX_CALLS = 4;
  const PATIENCE = 30_000;
  /** How many calls in a row may fail before the page says that it has ended: about half a minute. */
  const MAX_MISSES = 12;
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
  const JOINS = 'A Claude Code lead joins when you type /brigade browser in its chat.';
  const words = {
    end: { title: 'This page has ended.', says: ['To go on, open the panel again from your lead.'] },
    pick: { title: 'Which lead?', says: ['These are open now. The page shows one at a time.', JOINS] },
    none: { title: 'No lead is open', says: ['A conversation in the Antigravity or the Codex app shows here once its agent has used Brigade or its Brigade panel is open.', JOINS] },
  };

  const queue = [];
  const openPlans = new Map();
  let token = sessionStorage.getItem('token') ?? undefined;
  let misses = 0;
  let running = 0;

  const post = (path, body, options) => fetch(path, {
    method: 'POST', body: JSON.stringify(body), ...options,
    headers: { 'Content-Type': 'application/json', ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }) },
  });

  function forget() {
    token = undefined;
    sessionStorage.clear();
  }

  async function signIn() {
    if (code !== '') {
      try {
        const answer = await post('/sign-in', { code });
        if (answer.ok) for (const [name, value] of Object.entries(await answer.json())) sessionStorage.setItem(name, value);
      } catch {
        // The port is closed, so the link has ended.
      }
      token = sessionStorage.getItem('token') ?? undefined;
    }
    return sessionStorage.getItem('lead') ?? undefined;
  }
  const opened = signIn();

  async function ask(tool, inputs) {
    if (token === undefined) return { hasEnded: true };
    try {
      const answer = await post('/call', { tool, inputs }, { signal: AbortSignal.timeout(PATIENCE) });
      const given = answer.ok ? await answer.json() : {};
      misses = 0;
      if (answer.status !== 401) return given;
      forget();
      return { hasEnded: true };
    } catch (problem) {
      return problem.name !== 'TimeoutError' && ++misses >= MAX_MISSES ? { hasEnded: true } : {};
    }
  }

  // A press goes ahead of every other call that waits.
  async function next() {
    if (running >= MAX_CALLS || queue.length === 0) return;
    const press = queue.findIndex(({ isPoll }) => !isPoll);
    const [{ tool, inputs, done }] = queue.splice(Math.max(press, 0), 1);
    running++;
    done(await ask(tool, inputs));
    running--;
    next();
  }

  function leave() {
    if (token === undefined) return;
    post('/sign-out', {}, { keepalive: true }).catch(() => {});
    forget();
  }
  document.body.classList.toggle('touch', matchMedia('(pointer: coarse)').matches);

  const call = async (tool, inputs, isPoll = false) => {
    // Which plan is open is kept for the app alone, so this page remembers its own choice. The Autonomy part has one for every page.
    if (tool === 'panel_open_plan' && inputs.harness !== 'autonomy') {
      openPlans.set(inputs.harness, inputs.isOpen);
      return { data: { isOpen: inputs.isOpen } };
    }
    await opened;
    const answer = await new Promise(done => {
      queue.push({ tool, inputs, isPoll, done });
      next();
    });
    for (const plan of answer.data?.usage ?? []) plan.isOpen = openPlans.get(plan.key ?? plan.harness) ?? plan.isOpen;
    return answer;
  };

  return {
    words,
    isDocked: () => true,
    onDocked: async then => then(),
    onOpened: () => {},
    call,
    send: async (line, late, lead) => {
      const { data, refused } = await call('panel_send_line', { lead, line });
      return data?.how ?? (refused === undefined ? 'silent' : 'refused');
    },
    canSend: () => true,
    canDeliver: () => false,
    isLink,
    trail: history,
    opened,
    leave,
  };
}
