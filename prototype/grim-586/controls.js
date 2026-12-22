// The controls beside the panel: what sets each change off, whether it moves, and how fast.
{
  const { set, DEFAULTS } = motion;
  const KEY = 'panel-motion-586';
  const $ = id => document.getElementById(id);
  const wait = ms => new Promise(done => setTimeout(done, ms));
  const panel = () => motion.panel;
  const { cards, todos, requests, bump, turn, write, step, card } = world;

  const chatId = () => panel().ui().chat;
  const pause = async () => wait(set.isOn ? set.kinds.chat.ms * set.slow + 120 : 60);
  /** Shows the list of sessions, where the cards are. */
  async function toList() {
    if (panel().isNarrow() && chatId() !== undefined) {
      panel().close();
      await pause();
    }
    if (panel().ui().view !== 'sessions' && panel().isNarrow()) panel().go('sessions');
  }
  /** Opens a chat with a session that works, if none is open. */
  async function toChat() {
    if (chatId() === undefined || !world.find(chatId())) {
      await toList();
      const one = cards.find(({ word }) => word === 'working') ?? cards[0];
      panel().open(one.member.id, false);
      await wait(250);
      await pause();
    }
    return world.find(chatId());
  }
  const seeTop = async () => {
    await toList();
    if (scrollY > 200) {
      scrollTo({ top: 0, behavior: set.isOn && !set.isReduced ? 'smooth' : 'auto' });
      await wait(350);
    }
  };

  const NEW = [['chart-room', 'Prints the chart for the day'], ['night-watch', 'Tells the watch when a lamp goes out'], ['rope-stock', 'Counts the rope that is left'], ['gull-count', 'Counts the gulls on the pier'], ['fog-horn', 'Sounds the horn when the fog comes in']];
  let news = 0;
  const added = [];
  const isNear = one => one && cards.includes(one);

  const PLAYS = {
    async arrive() {
      await seeTop();
      const [name, work] = NEW[news++ % NEW.length];
      const one = card(news > NEW.length ? `${name}-${Math.ceil(news / NEW.length)}` : name, work, 'working', { age: 0, used: 12_000, now: step(), stage: 'Plan (Quick)' });
      write(one.member.id, 'I have the ticket and I am reading the code.');
      const at = cards.findIndex(({ word }) => word === 'working');
      cards.splice(at < 0 ? 0 : at + 1, 0, one);
      added.push(one);
      if (added.filter(isNear).length > 5) cards.splice(cards.indexOf(added.find(isNear)), 1);
      bump();
    },
    async leave() {
      await seeTop();
      const last = added.filter(isNear).at(-1) ?? cards.filter(({ group }) => group === 'working').at(-1);
      if (!last) return PLAYS.arrive();
      cards.splice(cards.indexOf(last), 1);
      bump();
    },
    async state() {
      await seeTop();
      const works = cards.filter(({ word }) => word === 'working');
      const rests = cards.filter(({ word }) => word === 'idle');
      const isRest = works.length > 1 && (rests.length < 2 || plays.state % 2 === 0);
      plays.state++;
      const one = isRest ? works[0] : rests.at(-1) ?? works[0];
      if (!one) return PLAYS.arrive();
      turn(one, one.word === 'working' ? 'idle' : 'working');
      bump();
    },
    async fold() {
      await toList();
      const heads = [...document.querySelectorAll('#panel .sessions .card .name')];
      const open = heads.find(one => one.getAttribute('aria-expanded') === 'true');
      (open ?? heads[1] ?? heads[0])?.click();
    },
    async section() {
      await toList();
      [...document.querySelectorAll('#panel .sessions .group h3 button')].find(one => one.textContent.startsWith('Done'))?.click();
    },
    async chat() {
      if (chatId() !== undefined) return panel().close();
      await toList();
      panel().open((cards.find(({ word }) => word === 'working') ?? cards[0]).member.id, false);
    },
    async message() {
      const one = await toChat();
      write(one.member.id, world.replies());
      bump();
    },
    async now() {
      const one = await toChat();
      if (one.word !== 'working') turn(one, 'working');
      else one.member.now = { label: step(), since: Date.now() };
      bump();
    },
    async tick() {
      await seeTop();
      if (todos.every(({ isDone, tickedAt }) => isDone || tickedAt)) {
        for (const one of todos) {
          one.isDone = false;
          delete one.tickedAt;
        }
        return bump();
      }
      document.querySelector('#panel .todo:not(.ticked):not([data-ghost]) > .box')?.click();
    },
    async ask() {
      await seeTop();
      if (requests.length > 0) requests.shift();
      else requests.push({ id: `r${Date.now()}`, member: cards[0].member.id, name: cards[0].title, kind: 'execute', title: 'Run the tide tests', options: [], input: 'npm test -- tides', fullLength: 17, detailLoaded: true, firstSeenAt: Date.now(), canAllow: true });
      bump();
    },
    async finish() {
      await seeTop();
      const one = cards.find(({ word }) => word === 'working') ?? cards.find(({ word }) => word === 'idle');
      if (!one) return PLAYS.arrive();
      turn(one, 'done');
      bump();
    },
  };
  const plays = { state: 0 };

  // Each change: its name, what it plays, and what sets it off.
  const ROWS = [
    ['arrive', 'A card arrives', [['arrive', 'New session'], ['ask', 'Permission']]],
    ['leave', 'A card leaves', [['leave', 'Remove'], ['finish', 'Finish one']]],
    ['state', 'A card changes state', [['state', 'Change']]],
    ['fold', 'Opening and folding', [['fold', 'Card'], ['section', 'Section']]],
    ['chat', 'A chat opens and closes', [['chat', 'Open or close']]],
    ['message', 'A new message', [['message', 'Send one']]],
    ['now', 'The “now” line changes', [['now', 'Next step']]],
    ['tick', 'A to-do is ticked', [['tick', 'Tick one']]],
  ];
  const el = (tag, props = {}, ...kids) => {
    const node = Object.assign(document.createElement(tag), props);
    for (const [name, value] of Object.entries(props)) if (name.includes('-')) node.setAttribute(name, value);
    node.append(...kids);
    return node;
  };
  const seconds = ms => `${(ms / 1000).toFixed(2)} s`;
  const playButton = (play, label, name) => el('button', { type: 'button', className: 'button', onclick: () => void PLAYS[play](), 'aria-label': name ? `${name}: ${label}` : label }, label);

  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    for (const name of ['isOn', 'slow', 'ease', 'travel', 'bar']) if (name in kept) set[name] = kept[name];
    for (const [kind, one] of Object.entries(kept.kinds ?? {})) if (set.kinds[kind]) Object.assign(set.kinds[kind], one);
  } catch {
    // Nothing kept, or nothing may be.
  }

  const words = () => [
    'My picks for the panel motion:',
    ...ROWS.map(([kind, name]) => `- ${name}: ${set.kinds[kind].on ? seconds(set.kinds[kind].ms) : 'off'}`),
    `- Feel: ${set.ease}`, `- Distance: ${set.travel} px`, `- Scroll bar: ${{ today: 'as today', track: 'a faint track that always shows', space: 'an empty space that is always kept' }[set.bar]}`, ...(set.isOn ? [] : ['- All motion is off']),
  ].join('\n');

  const sync = [];
  function changed() {
    motion.apply();
    for (const one of sync) one();
    try {
      localStorage.setItem(KEY, JSON.stringify(set));
    } catch {
      // It goes on without.
    }
  }

  for (const [kind, name, all] of ROWS) {
    const its = set.kinds[kind];
    const box = el('input', { type: 'checkbox', className: 'switch', id: `on-${kind}`, onchange: () => { its.on = box.checked; changed(); } });
    const time = el('input', { type: 'range', id: `ms-${kind}`, min: '80', max: '900', step: '20', 'aria-label': `${name}: how long`, oninput: () => { its.ms = Number(time.value); changed(); } });
    const says = el('output', { className: 'small soft' });
    const row = el('div', { className: 'tune' }, el('div', { className: 'tune-top' }, box, el('label', { htmlFor: box.id, className: 'grow strong' }, name)), el('div', { className: 'tune-time' }, time, says), el('div', { className: 'tune-plays' }, ...all.map(([play, label]) => playButton(play, label, name))));
    sync.push(() => {
      box.checked = its.on;
      time.value = its.ms;
      time.setAttribute('aria-valuetext', seconds(its.ms));
      says.textContent = its.on ? seconds(its.ms) : 'off';
      time.disabled = !its.on;
      row.classList.toggle('is-off', !its.on);
    });
    $('rows').append(row);
  }
  for (const [play, label] of [['arrive', 'Card arrives'], ['leave', 'Card leaves'], ['state', 'State'], ['fold', 'Open card'], ['section', 'Fold section'], ['chat', 'Chat'], ['message', 'Message'], ['now', 'Now line'], ['tick', 'Tick'], ['ask', 'Permission']]) $('chips').append(playButton(play, label));

  /** A row of choices, of which one is on. */
  function choice(id, options, get, put) {
    const all = options.map(([value, label]) => [value, el('button', { type: 'button', role: 'radio', onclick: () => { put(value); changed(); } }, label)]);
    $(id).append(...all.map(([, node]) => node));
    sync.push(() => { for (const [value, node] of all) node.setAttribute('aria-checked', String(get() === value)); });
  }
  choice('whole', [[true, 'With motion'], [false, 'As it is today']], () => set.isOn, value => (set.isOn = value));
  choice('slow', [[1, 'Real'], [2, 'Half'], [5, 'Slow motion']], () => set.slow, value => (set.slow = value));
  choice('ease', [['soft', 'Soft'], ['crisp', 'Crisp'], ['even', 'Even']], () => set.ease, value => (set.ease = value));
  choice('travel', [[0, 'None'], [8, 'Small'], [16, 'More']], () => set.travel, value => (set.travel = value));
  choice('bar', [['track', 'Faint track'], ['space', 'Empty space'], ['today', 'As today']], () => set.bar, value => { set.bar = value; window.dispatchEvent(new Event('resize')); });
  let width = 'full';
  choice('width', [['phone', 'Phone'], ['beside', 'Beside a chat'], ['full', 'Full']], () => width, value => {
    width = value;
    $('stage').style.maxWidth = { phone: '390px', beside: '560px', full: '' }[value];
    window.dispatchEvent(new Event('resize'));
  });

  const reduced = $('reduced');
  reduced.onchange = () => { set.isReduced = reduced.checked; changed(); };
  sync.push(() => (reduced.checked = set.isReduced));

  // Let it run: the changes come by themselves, as on a working day.
  let life;
  const DAY = ['state', 'arrive', 'now', 'message', 'state', 'leave', 'now', 'state', 'message'];
  let hour = 0;
  function live() {
    const play = DAY[hour++ % DAY.length];
    // It never takes the page to another place: only what can be seen where the owner is.
    if (chatId() === undefined || !panel().isNarrow()) {
      if (play === 'message' || play === 'now') {
        const one = world.find(chatId());
        if (one) void PLAYS[play]();
      } else void liveList(play);
    } else if (play === 'message' || play === 'now') void PLAYS[play]();
  }
  const liveList = async play => (scrollY > 200 ? undefined : PLAYS[play]());
  const run = $('run');
  run.onclick = () => {
    life = life ? void clearInterval(life) : setInterval(() => !document.hidden && live(), 2600);
    run.setAttribute('aria-pressed', String(Boolean(life)));
    run.textContent = life ? 'Stop the day' : 'Let a day run';
  };

  $('reset').onclick = () => {
    Object.assign(set, structuredClone({ ...DEFAULTS, kinds: undefined }), { kinds: set.kinds });
    for (const [kind, one] of Object.entries(DEFAULTS.kinds)) Object.assign(set.kinds[kind], one);
    changed();
  };
  sync.push(() => ($('picks').textContent = words()));
  $('copy').onclick = async () => {
    let isCopied = false;
    try {
      await navigator.clipboard.writeText(words());
      isCopied = true;
    } catch {
      getSelection().selectAllChildren($('picks'));
    }
    $('copy').textContent = isCopied ? 'Copied' : 'Select and copy the text below';
    setTimeout(() => ($('copy').textContent = 'Copy my picks'), 2500);
  };
  const more = $('more');
  more.onclick = () => {
    const isOpen = $('controls').classList.toggle('is-open');
    more.setAttribute('aria-expanded', String(isOpen));
    more.textContent = isOpen ? 'Close' : 'Tune';
  };
  changed();
}
