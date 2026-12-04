// The page's way out in a browser (docs/spec/0021-brigade-panel-browser.md, S3.2 and S4.1): the
// same one function as in bridge.js, which says what it answers. The page signs in with the code
// in its address. Its token is in this page's memory and nowhere else. What differs here:
//   words.raise                 how to raise the level, as `canRaise` is false: by the lead's app as
//                               the list of leads names it, with the lines to copy.
//   open                        is not there, as the page's own links open by themselves.
//   opened, leave()             a promise of the id of the lead that the page was opened for, and
//                               what signs the page out.
function connectHost() {
  'use strict';
  const code = location.hash.slice(1);
  history.replaceState(null, '', '/');

  const MAX_CALLS = 4;
  const PATIENCE = 30_000;
  const LINKS = ['https://github.com/', 'https://linear.app/'];
  const USED = { title: 'This link was used already.', says: ['If you did not just use it yourself, open the panel again from your lead: that ends the other page.'] };
  const JOINS = 'A Claude Code lead joins when you type /brigade browser in its chat.';
  const words = {
    end: { title: 'This page has ended.', says: ['To go on, open the panel again from your lead.'] },
    pick: { title: 'Which lead?', says: ['These are open now. The page shows one at a time.', JOINS] },
    none: { title: 'No lead is open', says: ['A conversation in the Antigravity or the Codex app shows here once its agent has used Brigade or its Brigade panel is open.', JOINS] },
    raise: {
      'Claude Code': { says: "To raise it, type this in the lead's chat:", lines: [{ id: 'auto', level: 2, text: '/brigade auto' }, { id: 'turbo', level: 3, text: '/brigade turbo ', then: 'and your goal' }] },
      Antigravity: { says: 'To raise it, use the Brigade panel in the Antigravity app.', lines: [] },
      Codex: { says: 'To raise it, use the Brigade panel in the Codex app.', lines: [] },
    },
  };

  const queue = [];
  const openPlans = new Map();
  let token;
  let misses = 0;
  let running = 0;

  const post = (path, body, options) => fetch(path, {
    method: 'POST', body: JSON.stringify(body), ...options,
    headers: { 'Content-Type': 'application/json', ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }) },
  });

  async function signIn() {
    if (code === '') return undefined;
    try {
      const answer = await post('/sign-in', { code });
      if (answer.ok) {
        const given = await answer.json();
        token = given.token;
        return given.lead;
      }
      if ((await answer.text()) === 'used') words.end = USED;
    } catch {
      // The port is closed, so the link has ended.
    }
    return undefined;
  }
  const opened = signIn();

  // Another program may get the port later, so a page that has lost its service never asks there again.
  async function ask(tool, inputs) {
    if (token === undefined) return { hasEnded: true };
    try {
      const answer = await post('/call', { tool, inputs }, { signal: AbortSignal.timeout(PATIENCE) });
      const given = answer.ok ? await answer.json() : {};
      misses = 0;
      if (answer.status !== 401) return given;
      token = undefined;
    } catch (problem) {
      if (problem.name !== 'TimeoutError' && ++misses === 2) token = undefined;
    }
    return token === undefined ? { hasEnded: true } : {};
  }

  // A press goes ahead of every poll that waits.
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
    token = undefined;
  }
  window.addEventListener('pagehide', leave);
  document.body.classList.toggle('touch', matchMedia('(pointer: coarse)').matches);

  return {
    words,
    isDocked: () => true,
    onDocked: async then => then(),
    call: async (tool, inputs, isPoll = false) => {
      // Which plan is open is kept for the app alone, so this page remembers its own choice.
      if (tool === 'panel_open_plan') {
        openPlans.set(inputs.harness, inputs.isOpen);
        return { data: { isOpen: inputs.isOpen } };
      }
      await opened;
      const answer = await new Promise(done => {
        queue.push({ tool, inputs, isPoll, done });
        next();
      });
      for (const plan of answer.data?.usage ?? []) plan.isOpen = openPlans.get(plan.harness) ?? plan.isOpen;
      return answer;
    },
    canSend: () => false,
    canRaise: false,
    isLink: url => typeof url === 'string' && LINKS.some(start => url.startsWith(start)),
    opened,
    leave,
  };
}
