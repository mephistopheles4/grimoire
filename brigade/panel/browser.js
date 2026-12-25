// The page's way out in a browser, whichever door it goes through: ./browser-link.js for the page on this computer
// (ADR 0021), and ./phone-bridge.js for one on a joined phone. It is the same one function as in bridge.js, which says what
// it answers. What differs here:
//   app                         is not there, as no app is around the page.
//   open                        is not there, as the page's own links open by themselves.
//   send(text, late, lead)      goes through the service, as no app is around the page. It answers 'unheard'
//                               too, when nothing beside the lead's chat took the message, and 'waiting'
//                               when it goes in once the lead's step has ended.
//   call(tool, inputs, isPoll)  answers { hasEnded: true } too, when the page is signed in no more.
//   trail                       is the tab's history, where the page keeps its places (B8). In an app there is none.
//   isPhone                     is true on a joined phone.
//   opened, leave()             a promise of the id of the lead that the page was opened for, and
//                               what signs the page out.
// `door` is what the two differ in: the path of a call and what it carries, how many go at once, whether the page is signed
// in, what a call waits for (`ready`), what an answer's status ends, whether
// it goes on however many calls fail (`isPatient`), what goes when the page has ended, and `opened`, `leave` and the words.
function connectPage(door) {
  'use strict';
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
  const JOINS = 'A Claude Code lead joins when you type /brigade in its chat.';
  const words = {
    end: door.end,
    pick: { title: 'Which lead?', says: ['These are open now. The page shows one at a time.', JOINS] },
    none: { title: 'No lead is open', says: ['A conversation in the Antigravity or the Codex app shows here once its agent has used Brigade or its Brigade panel is open.', JOINS] },
  };

  const queue = [];
  const openPlans = new Map();
  let misses = 0;
  let running = 0;

  const over = () => {
    door.ended();
    return { hasEnded: true };
  };

  async function ask(tool, inputs, isPoll) {
    await door.ready?.();
    if (!door.isIn()) return { hasEnded: true };
    try {
      const answer = await door.post(door.path, { tool, inputs }, { signal: AbortSignal.timeout(PATIENCE) });
      const given = answer.ok ? await answer.json() : {};
      misses = 0;
      if (door.isOver(answer.status)) return over();
      // A phone's key was refused, and Join is up. A look goes again once the phone has joined; a press takes another press.
      return answer.status === 401 && (isPoll || tool === 'panel_snapshot') ? ask(tool, inputs, isPoll) : given;
    } catch (problem) {
      // A computer that takes this long is slow, not gone.
      if (!door.isPatient && problem.name !== 'TimeoutError') misses++;
      return misses >= MAX_MISSES ? over() : {};
    }
  }

  // A press goes ahead of every other call that waits.
  async function next() {
    if (running >= door.maxCalls || queue.length === 0) return;
    const press = queue.findIndex(({ isPoll }) => !isPoll);
    const [{ tool, inputs, isPoll, done }] = queue.splice(Math.max(press, 0), 1);
    running++;
    done(await ask(tool, inputs, isPoll));
    running--;
    next();
  }

  document.body.classList.toggle('touch', matchMedia('(pointer: coarse)').matches);

  const call = async (tool, inputs, isPoll = false) => {
    // Which plan is open is kept for the app alone, so this page remembers its own choice. The Autonomy part has one for every page.
    if (tool === 'panel_open_plan' && inputs.harness !== 'autonomy') {
      openPlans.set(inputs.harness, inputs.isOpen);
      return { data: { isOpen: inputs.isOpen } };
    }
    await door.opened;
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
    opened: door.opened,
    isPhone: door.isPhone,
    leave: door.leave,
  };
}
