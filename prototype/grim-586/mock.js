// A made-up service: it answers the calls the panel makes, and holds each question until something changes, as the real one does.
const world = (() => {
  const MIN = 60_000;
  const t0 = Date.now();
  const LEAD = '1f3c9a2b-1111-4222-8333-444444444444';
  const REPO = 'acme/harbour';
  const burn = seed => Array.from({ length: 30 }, (_, i) => Math.max(0, Math.round(9000 + 7000 * Math.sin((i + seed) / 3) + 2500 * Math.sin((i * seed) / 2))));
  let made = 0;
  function card(title, work, word, more = {}) {
    const n = ++made;
    const state = word === 'failed' ? 'failed' : word;
    const isLive = word === 'working' || word === 'idle';
    return {
      title, work, settings: more.settings ?? 'Sonnet 5.6, medium', status: word === 'failed' ? 'idle' : word, word, group: word === 'done' || word === 'stopped' ? 'finished' : 'working', since: t0 - (more.age ?? 3) * MIN,
      ...(more.pulls ? { pulls: more.pulls } : {}),
      member: { id: `m${n}`.padEnd(32, '0'), name: title, harness: more.harness ?? 'Claude Code', repository: REPO, issue: `HAR-${100 + n}`, state, isLive, leadGone: false, acts: isLive ? ['stop', 'open'] : ['open'], ...(more.now ? { now: { label: more.now, since: t0 - 14_000 } } : {}), ...(more.stage ? { stage: more.stage } : {}) },
      graph: { used: more.used ?? 62_000, full: 200_000, warmUntil: t0 + (more.warm ?? 48) * MIN, burn: burn(n) },
    };
  }
  const pull = (number, state, title, cardTitle, more = {}) => ({ number: String(number), state, title, cardTitle, repo: REPO, url: `https://github.com/${REPO}/pull/${number}`, age: '2h', ...more });
  const cards = [
    card('tide-tables', 'Reads the tide from the new source and keeps the old one as a fallback', 'working', { age: 12, used: 88_000, now: 'Running the tide tests', stage: 'Build (Standard)', pulls: [{ number: '41', state: 'open' }] }),
    card('buoy-map', 'Draws the buoys on the map at every zoom', 'working', { age: 26, harness: 'Codex', settings: 'GPT, high', used: 121_000, now: 'Editing map/buoys.ts', stage: 'Test (Quick)' }),
    card('dock-fees', 'Works out the fee for a night at the dock', 'idle', { age: 7, warm: 16, used: 54_000, pulls: [{ number: '38', state: 'open' }] }),
    card('signal-lamps', 'Finds why two lamps blink out of step', 'idle', { age: 31, harness: 'Antigravity', settings: 'Gemini, high', warm: 33, used: 140_000 }),
    card('ferry-times', 'Shows the next ferry on the front page', 'done', { age: 95, pulls: [{ number: '35', state: 'merged' }] }),
    card('harbour-log', 'Moves the log to one file a day', 'done', { age: 180, pulls: [{ number: '33', state: 'merged' }] }),
  ];
  const todos = [
    { id: 't1', text: 'Look at the new tide chart on a phone', session: 'tide-tables', isDone: false },
    { id: 't2', text: 'Pick a colour for the night buoys', session: 'buoy-map', isDone: false },
    { id: 't3', text: 'Say if a half night at the dock costs half', session: 'dock-fees', isDone: false },
  ];
  const requests = [];
  const said = new Map();
  const talk = member => said.get(member) ?? said.set(member, { messages: [] }).get(member);
  const write = (member, text, from = 'member', more = {}) => {
    const its = talk(member);
    its.messages.push({ n: its.messages.length + 1, at: Date.now(), text, from, ...more });
  };
  const START = [
    ['member', 'I read the ticket and the old source. The new one gives the tide every six minutes, the old one every hour.'],
    ['owner', 'Keep the old one as a fallback, please.'],
    ['member', 'Kept. When the new source is silent for ten minutes, the page goes back to the old one and says so:\n\n- the chart stays where it is\n- a small line names the source\n- it goes forward again by itself'],
    ['member', 'The chart draws from both now. I am writing the tests for the switch between them.'],
  ];
  for (const { member } of cards) START.forEach(([from, text], i) => talk(member.id).messages.push({ n: i + 1, at: t0 - (20 - i * 4) * MIN, text, from, ...(from === 'owner' ? { delivery: 'delivered', leadSaw: true } : {}) }));

  const entry = (n, question, pick, options, why) => ({ key: `k${n}`, id: `D-${n}`, at: t0 - n * 23 * MIN, level: 2, levelName: 'Auto', source: 'lead', waiting: false, work: 'HAR-10' + (n % 6), question, options, pick, why, undo: 'One commit, taken back with a revert.', revisit: '', answers: '' });
  let unread = [
    entry(1, 'Which tide source comes first?', 'The new one, with the old as a fallback', ['The new one, with the old as a fallback', 'The old one until spring'], 'It gives ten times the readings, and the fallback covers a silent hour.'),
    entry(2, 'Where does the fee rule live?', 'Beside the booking code', ['Beside the booking code', 'In a package of its own'], 'Only bookings read it today.'),
  ];
  const history = [...unread, entry(3, 'Do the lamps share one clock?', 'Yes, the harbour clock', ['Yes, the harbour clock', 'No, one each'], 'Two clocks drift apart, which is the bug.'), entry(4, 'How long is a log kept?', 'Ninety days', ['Thirty days', 'Ninety days'], 'The harbour office asks for a quarter.')].map((one, i) => (i > 1 ? { ...one, mark: 'read' } : one));
  let autonomy = { level: 2, setAt: t0 - 140 * MIN };
  const usage = [
    { key: 'claude', harness: 'claude', name: 'Claude', isOpen: false, readAt: t0, hours: { percent: 34, resetsAt: t0 + 140 * MIN }, week: { percent: 52, resetsAt: t0 + 3 * 1440 * MIN } },
    { key: 'codex', harness: 'codex', name: 'Codex', isOpen: false, readAt: t0, hours: { percent: 18, resetsAt: t0 + 200 * MIN }, week: { percent: 41, resetsAt: t0 + 4 * 1440 * MIN } },
  ];

  let version = 1;
  let waiters = [];
  function bump() {
    version++;
    const all = waiters;
    waiters = [];
    for (const go of all) go();
  }
  const wrote = id => `${talk(id).messages.length}`;
  function snapshot() {
    const rows = [
      pull(41, 'open', 'Read the tide from the new source', 'tide-tables', { review: 'commented' }), pull(38, 'open', 'Work out the dock fee', 'dock-fees', { review: 'owner', age: '5h' }),
    ];
    const merged = [pull(35, 'merged', 'Show the next ferry', 'ferry-times', { review: 'owner', age: '1d' }), pull(33, 'merged', 'One log file a day', 'harbour-log', { review: 'owner', age: '2d' })];
    return structuredClone({
      fallbackMode: true, activeLead: LEAD, linePrefix: '', leads: [{ lead: LEAD, label: `Harbour lead (${LEAD.slice(0, 8)})`, harness: 'Claude Code', updatedAt: t0 }],
      header: { schema: 'brigade.view/1', epoch: 'e1', version, lead: 'c'.repeat(32), audience: 'page', builtAt: Date.now(), omitted: [], errors: {} },
      cards: cards.map(one => ({ ...one, member: { ...one.member, wrote: wrote(one.member.id) } })), todos, requests, ownerList: [], usage, autonomy,
      pullRequests: { open: rows, draft: [], merged, closed: [] },
      decisions: { toReview: unread[0] ? { entry: unread[0], place: 1 } : null, flagged: [], history, hasMoreHistory: false, counts: { toReview: unread.length, toReviewInAll: unread.length, history: history.length }, markAllDigest: `d${unread.length}`, markAllCount: unread.length },
    });
  }
  const find = id => cards.find(({ member }) => member.id === id);
  function turn(one, word) {
    const isLive = word === 'working' || word === 'idle';
    Object.assign(one, { word, status: word === 'failed' ? 'idle' : word, group: word === 'done' || word === 'stopped' ? 'finished' : 'working', since: Date.now() });
    Object.assign(one.member, { state: word, isLive, acts: isLive ? ['stop', 'open'] : ['open'] });
    one.graph.used = Math.min(190_000, one.graph.used + 9_000);
    if (word === 'idle') one.graph.warmUntil = Date.now() + 58 * MIN;
    if (word === 'working') one.member.now = { label: step(), since: Date.now() };
    else delete one.member.now;
  }
  const STEPS = ['Running the tide tests', 'Reading docs/tides.md', 'Editing chart/draw.ts', 'Thinking', 'Searching the web', 'Running the build'];
  let steps = 0;
  const step = () => STEPS[++steps % STEPS.length];
  const REPLIES = ['Done. The switch back takes under a second, and the chart no longer jumps.', 'Two tests failed on a slow clock. I fixed the clock in the tests, and all 48 pass now.', 'I found the cause: the page asked twice when the window came back. It asks once now.\n\nNext I clean up and open the pull request.', 'Yes, I can do that after this step.'];
  let replies = 0;

  const refuse = 'Refused: this prototype does not do that.\nNEXT: Try another control.';
  const tools = {
    panel_snapshot: async ({ countsOnly, epoch, version: drawn }) => {
      if (countsOnly) return { counts: [] };
      if (epoch !== undefined && drawn === version) {
        let isChanged = false;
        await new Promise(done => {
          waiters.push(() => { isChanged = true; done(); });
          setTimeout(done, 20_000);
        });
        if (!isChanged) return { unchanged: true };
      }
      return snapshot();
    },
    panel_member_messages: ({ member, from = 0 }) => structuredClone({ messages: talk(member).messages.filter(({ n }) => n >= from), isCut: false }),
    panel_toggle_todo: ({ id, isTicked }) => {
      const one = todos.find(todo => todo.id === id);
      if (isTicked) {
        const at = (one.tickedAt = Date.now());
        setTimeout(() => {
          if (one.tickedAt !== at) return;
          one.isDone = true;
          bump();
        }, 30_000);
      } else delete one.tickedAt;
      bump();
      return { isTicked };
    },
    panel_send_member: ({ member, text }) => {
      write(member, text, 'owner', { delivery: 'delivered', leadSaw: true });
      bump();
      setTimeout(() => {
        write(member, REPLIES[replies++ % REPLIES.length]);
        bump();
      }, 1600);
      return {};
    },
    panel_answer_request: ({ request }) => {
      requests.splice(requests.findIndex(({ id }) => id === request), 1);
      bump();
      return {};
    },
    panel_stop_member: ({ member }) => {
      turn(find(member), 'stopped');
      bump();
      return {};
    },
    panel_open_plan: ({ harness, isOpen }) => {
      const plan = usage.find(({ key }) => key === harness);
      if (plan) plan.isOpen = isOpen;
      return { isOpen };
    },
    panel_set_autonomy: ({ level, goal }) => {
      const previousLevel = autonomy.level;
      autonomy = { level, setAt: Date.now(), ...(goal ? { goal } : {}) };
      bump();
      return { ...autonomy, previousLevel };
    },
    panel_mark_decision: ({ action, ids = [] }) => {
      for (const one of history) if (action === 'mark_all_read' || ids.includes(one.key)) one.mark = 'read';
      unread = action === 'mark_all_read' ? [] : unread.filter(({ key }) => !ids.includes(key));
      bump();
      return {};
    },
  };
  return { cards, todos, requests, bump, write, turn, step, card, find, tools, refuse, LEAD, replies: () => REPLIES[replies++ % REPLIES.length] };
})();

function connectHost() {
  document.body.classList.toggle('touch', matchMedia('(pointer: coarse)').matches);
  return {
    words: { end: { title: 'This page has ended.', says: [] }, pick: { title: 'Which lead?', says: ['These are open now. The page shows one at a time.'] }, none: { title: 'No lead is open', says: [] } },
    isDocked: () => true, onDocked: async then => then(), onOpened: () => {},
    call: async (tool, inputs) => {
      await new Promise(done => setTimeout(done, 25)); // about what a call on one machine takes
      const act = world.tools[tool];
      return act ? { data: await act(inputs) } : { refused: world.refuse };
    },
    send: async () => 'taken', canSend: () => true, canDeliver: () => false,
    isLink: url => typeof url === 'string' && url.startsWith('https://'), open: async () => true,
    opened: Promise.resolve(world.LEAD),
  };
}
