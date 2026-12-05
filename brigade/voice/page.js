// The voice page: it shows whether the mic is open, what was heard and what the chat said, and it
// brings each heard line into the chat (docs/spec/0023-incantation-page.md, S6). In a browser it
// belongs to a Claude Code chat, whose mod brings the lines, and it only shows and switches what is
// there (docs/spec/0028-voice-page-in-a-browser.md, S3). DESIGN.md beside
// this file says how it looks, and a letter and number in a comment here name its rule, or with
// another letter than I one of ../panel/DESIGN.md. How the page reaches its server and the chat
// is in ../panel/bridge.js, and what it draws with in ../panel/draw.js.
(() => {
  'use strict';

  const HALF_SECOND = 500;
  const SECOND = 1000;
  const MAX_SAID = 20;
  /** What has to stay free under the part that never scrolls away, for the lines said. */
  const FREE = 90;
  const NO_ANSWER = 'No answer came. It may have worked, so look before you press again.';

  const key = JSON.parse(document.getElementById('page-key').textContent);
  const host = connectHost({ name: 'incantation', inputs: { key }, isVouched: true });
  const { h, fill, showHidden } = drawing();
  const root = document.getElementById('page');
  const live = document.getElementById('live');
  const typed = host.app === 'codex' ? '$incantation' : '/incantation';
  const isBrowser = host.app === undefined;

  // --- what the page knows ---

  const ACTIVE = ['starting', 'on', 'closing'];
  const nothing = () => ({ heard: '', said: [], missed: [] });

  let view; // the newest answer of voice_view
  let words = nothing(); // what was heard and said. The server gives no word of it after the end, so it is kept here (I13).
  let count = 0; // of all lines said, so that each keeps its place in the list
  let newer = 0; // how many of them came while the owner read further up (I11)
  let mic; // the newest frame of the listener's, and how many looks found none since
  let gaps = 0;
  let misses = 0; // looks in a row that got no answer
  let isEnded = false; // the sign-in in a browser is over
  let isLong = false; // the heard line has more than its four lines (I9)
  let isOpen = false;
  let isFolded = true; // the sentence in Codex (I18)
  let isLoose = false;
  let copiedUntil = 0;
  let note; // { place, text }: what came of a press (I21)
  const busy = new Set(); // the places of presses that have no answer yet (X7)
  const openedAt = Date.now();

  const isActive = () => ACTIVE.includes(view?.state);
  const isSilent = () => isActive() && misses >= 2;

  let now = openedAt;
  let wakeAt = Infinity;
  let alarm;
  /** Whether `time` is still to come. If so, the page is drawn again then. */
  const isAhead = time => {
    if (time <= now) return false;
    wakeAt = Math.min(wakeAt, time);
    return true;
  };

  const unsaid = [];
  function speak(text) {
    live.textContent = '';
    if (unsaid.push(text) === 1) setTimeout(() => (live.textContent = unsaid.splice(0).join(' ')), 50);
  }

  // --- the relay: it brings the owner's words into the chat, also from a hidden page (S5.5) ---

  let isRelaying = false;
  async function relay() {
    if (isRelaying) return;
    isRelaying = true;
    let askedAt = Date.now();
    let open = host.call('voice_next', {});
    for (;;) {
      const { data } = await open;
      if (data && !ACTIVE.includes(data.state)) break;
      // With an answer it needs no timer, as an app may slow the timers of a hidden page.
      if (!data && Date.now() - askedAt < SECOND) await new Promise(done => setTimeout(done, SECOND));
      askedAt = Date.now();
      open = host.call('voice_next', {});
      if (data?.line) hand(data.line);
    }
    isRelaying = false;
  }

  async function hand({ id, text }) {
    const tell = how => host.call('voice_sent', { line: id, how });
    tell(await host.send(text, tell));
  }

  // --- in a browser: one call is always open, also from a hidden page. So the service knows that a page is there, and the page hears at once that voice has started (0028, S3) ---

  async function watch() {
    let isOn;
    while (!isEnded) {
      const askedAt = Date.now();
      const { data, hasEnded } = await host.call('voice_next', { isOn });
      if (hasEnded) end();
      else if (data && data.isOn !== isOn) {
        isOn = data.isOn;
        poll();
      } else if (Date.now() - askedAt < SECOND) await new Promise(done => setTimeout(done, SECOND));
    }
  }

  function end() {
    isEnded = true;
    clearTimeout(pollTimer);
    render();
  }

  // --- looking (S6.4) ---

  let turn = 0; // the number of the newest look
  let drawnTurn = 0; // and of the one whose answer is drawn
  let isPolling = false;
  let isLookDue = false; // a look was asked for while another one was under way
  let pollTimer;

  async function look() {
    const mine = ++turn;
    const { data, hasEnded } = await host.call('voice_view', {}, true);
    if (hasEnded) return end();
    if (mine < drawnTurn) return; // A newer answer is drawn already.
    if (data) {
      drawnTurn = mine;
      misses = 0;
      take(data);
    } else if (++misses === 2 && isActive()) speak(SILENT);
    render();
  }

  /** Looks again and again while voice is on and the page can be seen, and else once. */
  async function poll() {
    clearTimeout(pollTimer);
    if (document.hidden) return;
    if (isPolling) return void (isLookDue = true);
    isPolling = true;
    do {
      isLookDue = false;
      await look();
    } while (isLookDue);
    isPolling = false;
    pollLater();
  }
  function pollLater() {
    clearTimeout(pollTimer);
    if (isActive() && !document.hidden && !isEnded) pollTimer = setTimeout(poll, HALF_SECOND);
  }

  function take(given) {
    const was = view;
    const wasActive = isActive();
    view = given;
    if (isActive() !== wasActive) {
      isTop = true;
      note = undefined;
    }
    if (isActive() && !wasActive) {
      words = nothing();
      [newer, gaps, mic, isOpen] = [0, 0, undefined, false];
    }
    if (given.state === 'starting' || given.state === 'on') {
      if (given.mic) [mic, gaps] = [given.mic, 0];
      else if (++gaps >= 2) mic = undefined;
      const added = addedTo(words.said, given.said);
      count += added;
      if (isEndInSight()) isAtEnd ||= added > 0;
      else newer += added;
      words = { heard: given.heard, said: given.said, missed: given.missed };
      for (const text of warnings(given)) {
        const isOneMore = text === LOST && given.missed.length > (was?.missed?.length ?? 0);
        if (warnings(was).includes(text) && !isOneMore) continue;
        isWarned = true;
        speak(text);
      }
    }
    if (given.state === 'over' && was && was.state !== 'over') speak(whyOver(given.why));
  }

  /** How many of the lines said are new. Only a full list drops its first ones. */
  function addedTo(before, after) {
    for (let added = 0; added < after.length; added++) {
      const kept = after.slice(0, after.length - added);
      const isWhole = kept.length === before.length || after.length === MAX_SAID;
      if (isWhole && kept.length <= before.length && kept.every((line, n) => line === before[before.length - kept.length + n])) return added;
    }
    return after.length;
  }

  // --- the presses ---

  /** One press that calls the server. `taken` gets its data, and the page then looks at once. */
  async function press(place, tool, inputs, { taken, silent = () => NO_ANSWER } = {}) {
    busy.add(place);
    note = undefined;
    render();
    const { data, refused } = await host.call(tool, inputs);
    const says = data ? taken?.(data) : (refused ?? silent());
    await look();
    busy.delete(place);
    if (says) {
      note = { place, text: says };
      speak(says);
    }
    render();
    pollLater();
    return data;
  }

  /** Voice may be on from here, so Stop is there and the page goes on looking, whatever the first look says. */
  function begin() {
    drawnTurn = ++turn; // A look from before the press is out of date.
    take({ state: 'starting', mic: null, ...nothing(), notices: [], sentence: view.sentence });
    render();
    relay();
  }

  async function start() {
    if (placeOf() !== still?.place) return render(); // It moved after the last drawing.
    if (isBrowser) return void press('start', 'voice_start', {}, { taken: () => ASKED });
    const data = await press('start', 'voice_start', {}, {
      taken: ({ state }) => {
        if (state !== 'elsewhere') begin();
      },
      silent: () => {
        begin();
        return NO_ANSWER;
      },
    });
    if (data?.state === 'elsewhere' && mayStart()) {
      note = { place: 'start', text: 'The last voice has not closed yet. Press again in a few seconds.' };
      speak(note.text);
      render();
    }
  }

  const DONE = { 'mic-muted': 'The mic is muted', 'mic-unmuted': 'The mic is open', 'voice-muted': 'The voice is muted', 'voice-unmuted': 'The voice is on' };
  const mute = act => () => press('mutes', 'voice_mute', { act }, {
    taken: ({ said }) => {
      if (said === 'failed') return NO_ANSWER;
      if (Object.hasOwn(DONE, said)) speak(DONE[said]);
    },
  });
  const stop = () => press('stop', 'voice_stop', {}, { silent: () => `No answer came. ${isBrowser ? 'Look in the chat' : 'Close this tab'} to be sure that the mic closes.` });

  async function checkAgain() {
    busy.add('check');
    note = undefined;
    render();
    await look();
    busy.delete('check');
    if (view?.state === 'elsewhere') {
      note = { place: 'check', text: 'It is still on there.' };
      speak(note.text);
    }
    render();
    pollLater();
  }

  function copy() {
    getSelection().selectAllChildren(document.getElementById('sentence'));
    note = undefined;
    if (document.execCommand('copy')) {
      copiedUntil = Date.now() + 2 * SECOND;
      speak('Copied');
    } else {
      note = { place: 'copy', text: `Press ${navigator.platform.startsWith('Mac') ? 'Cmd' : 'Ctrl'}+C to copy.` };
      speak(note.text);
    }
    render();
  }

  // --- after a drawing: the focus, the place on the page, and the half second ---

  let isTop = false; // the page goes to its top, as it shows something else now
  let isAtEnd = false; // the page goes to the newest line said
  let isWarned = false; // there is a new notice, which in a low pane scrolls with the page (I8)

  // Where Start listening stands, on the page and in the window, and since when (I14, P3).
  let still;
  function placeOf() {
    const node = root.querySelector('.main');
    if (!node) return undefined;
    const { left, top } = node.getBoundingClientRect();
    return `${Math.round(left + scrollX)},${Math.round(top + scrollY)}`;
  }
  const isStill = () => still !== undefined && !isAhead(still.since + HALF_SECOND);

  const lastSaid = () => document.getElementById('said')?.lastElementChild;
  const isEndInSight = () => (lastSaid()?.getBoundingClientRect().bottom ?? 0) <= innerHeight + 4;

  const linesOf = node => node.scrollHeight / (parseFloat(getComputedStyle(node).lineHeight) || 19);

  /** Looks at what only the drawn page can tell. Answers whether it has to be drawn again. */
  function measure() {
    const before = [isLong, isLoose, still?.place].join();
    const line = document.getElementById('heard');
    if (line) isLong = linesOf(line) > (short.matches ? 2 : 4) + 0.5;
    const header = root.querySelector('header');
    const height = [...(header?.children ?? [])].reduce((sum, part) => sum + part.offsetHeight, 0);
    isLoose = height > innerHeight - FREE;
    document.documentElement.style.setProperty('--head', `${isLoose ? (root.querySelector('.band')?.offsetHeight ?? 0) : height}px`);
    const place = placeOf();
    if (still?.place !== place) still = place && { place, since: Date.now() };
    return [isLong, isLoose, still?.place].join() !== before;
  }

  function draw() {
    now = Date.now();
    wakeAt = Infinity;
    fill(root, [page()].flat(9).filter(Boolean));
  }

  function render() {
    clearTimeout(alarm);
    const focused = document.activeElement;
    draw();
    if (measure()) draw();
    if (focused && focused !== document.body && !focused.isConnected) root.querySelector('h2')?.focus({ preventScroll: true }); // I23, X3
    const isNoticeFirst = isWarned && isLoose;
    if (isTop || isNoticeFirst) scrollTo(0, 0);
    if (isAtEnd && isActive() && !isNoticeFirst) {
      lastSaid()?.scrollIntoView({ block: 'nearest' });
      if (newer > 0) {
        newer = 0;
        draw();
      }
    }
    isTop = isAtEnd = isWarned = false;
    if (wakeAt < Infinity) alarm = setTimeout(render, Math.max(wakeAt - Date.now(), 16));
  }

  // --- small parts ---

  const MIC_SIGN = 'M8 1.8a2 2 0 0 0-2 2v4a2 2 0 0 0 4 0v-4a2 2 0 0 0-2-2M3.8 7.5a4.2 4.2 0 0 0 8.4 0M8 11.7v2.5';
  const ICONS = { mic: MIC_SIGN, off: `${MIC_SIGN}M2.5 2.5l11 11`, warning: 'M8 2.2 14.2 13H1.8zM8 6.4v3M8 11.2v.1' };
  const icon = name => h('svg', { class: 'icon', viewBox: '0 0 16 16', 'aria-hidden': 'true' }, h('path', { d: ICONS[name] }));

  /** A button. One that is off keeps the focus and does nothing, and the second half of a double click never presses it. */
  const button = (label, act, { off = false, look = 'button', key = label, ...props } = {}) =>
    h('button', {
      key, type: 'button', class: look, ...props, 'aria-disabled': off ? 'true' : undefined,
      onclick: ({ detail }) => {
        if (!off && !(detail > 1)) act();
      },
    }, label);
  const noteAt = place => note?.place === place && h('p', { key: `note ${place}`, class: 'note small any warn' }, note.text);

  /** Somebody's words: as text, with the hidden characters drawn, in the direction of their language (I12). */
  const spoken = (text, { look = '', ...props } = {}) => h('p', { class: `words ${look}`, dir: 'auto', ...props }, showHidden(text).kids);

  // --- the band (I1 to I7) ---

  const WAVES = ['listening', 'hearing', 'thinking', 'working'];
  const MIC = { starting: 'The mic is opening', stopping: 'The mic is off', 'no answer': 'The mic may be open', on: 'The mic may be open', muted: 'The mic is muted' };
  const HINTS = {
    starting: 'The voice warms up, which can take a minute. Wait for the greeting before you talk.',
    stopping: 'The last words are on their way to the chat.',
  };
  const wordNow = () => (isSilent() ? 'no answer' : view.state === 'closing' ? 'stopping' : view.state === 'starting' ? 'starting' : (mic?.word ?? 'on'));
  const capital = word => word[0].toUpperCase() + word.slice(1);

  /** The loudness runs out from the disc to both sides, the newest reading beside it (I4). */
  function sound(word) {
    const digits = [...(mic?.digits ?? '0'.repeat(24))].map(Number);
    const isWave = WAVES.includes(word);
    const isSpeaking = word === 'speaking';
    const side = isLeft => h('svg', { viewBox: '0 0 120 44', preserveAspectRatio: 'none' }, !isSpeaking && digits.toReversed().map((digit, n) => {
      const height = isWave ? 2 + digit * 4.5 : 2;
      return h('rect', { x: isLeft ? 120 - n * 5 - 4 : n * 5 + 1, y: 22 - height / 2, width: 3, height });
    }));
    const loud = digits.slice(-3).reduce((sum, digit) => sum + digit, 0) / 24;
    const circle = (r, look) => h('circle', { class: look, cx: 22, cy: 22, r });
    const middle = isSpeaking ? [circle(10), circle(15, 'ring'), circle(20, 'ring')] : isWave ? circle(6 + loud * 10) : circle(7, 'ring');
    return h('div', { key: 'sound', class: `sound ${isWave || isSpeaking ? word : 'muted'}`, 'aria-hidden': 'true' }, side(true), h('svg', { viewBox: '0 0 44 44' }, middle), side(false));
  }

  function band() {
    const word = wordNow();
    const off = isSilent() || busy.has('mutes');
    const isMuted = mic?.word === 'muted';
    const isVoiceMuted = mic?.voice === 'muted';
    return h('section', { key: 'band', class: 'band', 'aria-label': 'Voice' },
      h('div', { class: 'row' },
        h('h2', { class: 'state', tabindex: '-1' }, capital(word)),
        h('span', { class: 'small soft' }, MIC[word] ?? 'The mic is open', view.state === 'on' && !isSilent() && isVoiceMuted && '. The voice is muted')),
      sound(word),
      HINTS[word] && h('p', { key: 'hint', class: 'soft' }, HINTS[word]),
      word !== 'stopping' && h('div', { key: 'mutes', class: 'row mutes' },
        word !== 'starting' && [
          button(isMuted ? 'Unmute' : 'Mute', mute(isMuted ? 'unmute' : 'mute'), { key: 'mic', off, look: 'button mic-button' }),
          button(isVoiceMuted ? 'Unmute voice' : 'Mute voice', mute(isVoiceMuted ? 'unmute-voice' : 'mute-voice'), { key: 'voice', off, look: 'button voice-button' })],
        button('Stop', stop, { look: 'button stop' })),
      noteAt('mutes'), noteAt('stop'));
  }

  // --- what went wrong (I20) ---

  const SILENT = isBrowser
    ? 'The Brigade service does not answer. The mic may still be open. To be sure, look at the mic band in the chat. The page keeps trying.'
    : 'The voice server does not answer. If it has ended, the mic is closed. To be sure, press Stop or close this tab. The page keeps trying.';
  const UNPLAYED = 'The chat’s last line could not be played. You can read it below.';
  const WARNINGS = {
    'mic-fallback': name => `The mic from your setup was not found. It listens with “${name}”.`,
    'stt-dropped': () => 'Something you said could not be written out. Say it again.',
    'say-failed': () => UNPLAYED,
    'say-no-player': () => UNPLAYED,
  };
  const LOST = 'This may not have reached the chat:';
  /** What a view warns of, each as one sentence. */
  const warnings = of => [
    ...((of?.missed ?? []).length > 0 ? [LOST] : []),
    ...(of?.notices ?? []).filter(({ what }) => Object.hasOwn(WARNINGS, what)).map(({ what, name }) => WARNINGS[what](name)),
  ];

  const notice = (key, ...inner) => h('div', { key, class: 'notice warn' }, icon('warning'), h('div', { class: 'grow any' }, inner));
  const lost = () => words.missed.length > 0 && notice('lost', h('p', { class: 'strong' }, LOST), words.missed.map(line => spoken(line)), h('p', { class: 'soft' }, 'Look in the chat before you say it again.'));
  const notices = () => [
    isSilent() && notice('silent', h('p', {}, SILENT)),
    lost(),
    warnings(view).filter(text => text !== LOST).map(text => notice(text, h('p', {}, showHidden(text).kids))),
  ];

  // --- what was heard and said (I8 to I12) ---

  const heard = () => h('section', { key: 'heard', class: 'heard' },
    h('h3', {}, 'Last heard'),
    words.heard ? spoken(words.heard, { key: 'line', id: 'heard', look: isOpen && isLong ? 'long' : 'short' }) : h('p', { key: 'none', class: 'soft' }, 'Nothing yet.'),
    words.heard && isLong && button(isOpen ? 'Show less' : 'Show all', () => {
      isOpen = !isOpen;
      render();
    }, { key: 'all', look: 'text-button', 'aria-expanded': String(isOpen) }));

  const said = () => words.said.length > 0 && h('section', { key: 'said', class: 'said' },
    h('h3', {}, 'What the chat said'),
    h('ul', { id: 'said', role: 'list' }, words.said.map((line, n) => h('li', { key: count - words.said.length + n }, spoken(line)))));

  const showNewer = () => newer > 0 && button(`${newer} newer ${newer === 1 ? 'line' : 'lines'}`, () => {
    isAtEnd = true;
    render();
  }, { key: 'newer', look: 'button newer' });

  // --- the sentence in Codex (I16 to I18) ---

  const sentence = () => [
    h('p', { key: 'sentence', id: 'sentence', class: 'vouch line' }, view.sentence),
    button(isAhead(copiedUntil) ? 'Copied' : 'Copy', copy, { key: 'copy' }),
    noteAt('copy'),
  ];
  const fold = () => view.sentence && h('section', { key: 'fold', class: 'fold' },
    button(isFolded ? 'Show the sentence for this chat' : 'Hide the sentence', () => {
      isFolded = !isFolded;
      render();
    }, { key: 'fold', look: 'text-button', 'aria-expanded': String(!isFolded) }),
    !isFolded && [h('p', { key: 'why', class: 'soft' }, 'If the chat does not act on what you say, send it this as your own message.'), sentence()]);

  // --- before and after (I13 to I15) ---

  const OPEN_MIC = isBrowser
    ? 'The mic stays open until you stop it, also when you look at another chat. Closing this page does not stop the mic. What it hears goes into the chat that started voice and to its model’s provider.'
    : 'The mic stays open until you stop it, also when you look at another chat. Closing this tab stops it. What it hears goes into this chat and to its model’s provider.';
  const ASKED = 'The chat was asked to start voice. It starts when the chat is free. If nothing happens, look in the chat.';
  const WHY = {
    button: 'You stopped it.',
    phrase: 'You ended it by voice.',
    chat: 'The chat ended it.',
    outside: 'It was stopped from outside this chat, for example in the Brigade panel.',
    page: 'This page stopped asking for your words, so the mic was closed.',
    sleep: 'The computer slept, so the mic was closed.',
    ended: 'Voice ended by itself. It does that after 30 minutes with nothing heard.',
    mic: 'The mic gave no sound. Close other programs that use it, or allow it in the settings of the system.',
    device: 'No mic was found. Plug one in, then start again.',
    recorder: 'The recording broke off. Start again.',
    stt: 'Your words could not be written out, several times in a row. Start again.',
    warm: 'The voice did not warm up in time. Start again.',
    ...Object.fromEntries(['engine', 'settings', 'state'].map(why => [why, `The setup has a problem. Type ${typed} to check it.`])),
  };
  const whyOver = why => (Object.hasOwn(WHY, why) ? WHY[why] : `Voice ended with an error. Type ${typed} to check the setup.`);

  const whole = (title, ...inner) => h('section', { key: 'start', class: 'start' }, h('h2', { tabindex: '-1' }, title), inner);
  const mayStart = () => ['ready', 'over'].includes(view?.state);
  const startButton = () => (host.canSend() || isBrowser
    ? [button('Start listening', start, { key: 'main', off: !isStill() || busy.has('start'), look: 'button main' }), noteAt('start')]
    : h('p', { key: 'cannot' }, 'This app takes no messages from a page, so voice can’t work here.'));
  const step = (number, ...inner) => h('li', {}, h('span', { class: 'strong' }, number), h('div', {}, inner));
  const againButton = () => [button('Check again', checkAgain, { off: busy.has('check') }), noteAt('check')];

  const PARTS = {
    guard: () => whole('Voice can’t start yet',
      h('p', { class: 'guard any' }, view.guard),
      h('p', {}, /\binstall\b/.test(view.guard) ? 'Do the install in a terminal, not in this chat. Incantation’s README has the commands.' : 'See Incantation’s README, step 1.', ` Then type ${typed} here again.`)),
    ready: () => whole('Voice is ready', view.sentence
      ? h('ol', { class: 'steps', role: 'list' },
        step('1', h('p', {}, 'Send this in the chat as your own message, once. Without it, the chat does not act on what you say.'), sentence()),
        step('2', h('p', {}, OPEN_MIC), startButton()))
      : [h('p', {}, OPEN_MIC), startButton()]),
    elsewhere: () => whole('Voice is on in another chat or app. Stop it there first.',
      h('p', { class: 'soft' }, 'Say “that’s all” to it, or press Stop if it has a page like this one. If its mic is muted, unmute it there before you speak.'),
      againButton()),
    over: () => [whole('Voice is off', h('p', {}, whyOver(view.why)), startButton()), fold(), lost(), words.heard && heard(), said()],
  };
  const whileOn = () => [
    h('header', { key: 'header', class: isLoose ? 'loose' : undefined }, band(), notices(), view.state !== 'starting' && !isBrowser && (words.heard || view.state === 'on') && heard()),
    said(), showNewer(), fold(),
  ];

  /** Inside the chat, in Codex: the state, and nothing to press (I19). */
  function small() {
    const word = isActive() ? wordNow() : undefined;
    const says = word === undefined ? 'Voice is off'
      : { starting: 'Voice is starting', stopping: 'Voice is stopping', 'no answer': 'The voice server does not answer', muted: 'Voice is on. The mic is muted', on: 'Voice is on' }[word] ?? `Voice is on. ${capital(word)}`;
    return h('div', { key: 'small', class: 'small-form' }, icon(word === undefined || word === 'muted' || word === 'stopping' ? 'off' : 'mic'),
      h('div', {}, h('p', { class: 'strong' }, says), h('p', { class: 'soft' }, 'Press Expand to use voice.')));
  }

  function page() {
    const server = isBrowser ? 'Brigade service' : 'voice server';
    if (isEnded) return whole('This page has ended', h('p', {}, 'Press Open page in the chat’s mic band, or type /incantation browser. If voice is on, it stays on.'));
    if (!view) {
      if (misses > 0) return whole(`The ${server} does not answer`, againButton());
      return !isAhead(openedAt + HALF_SECOND) && whole('Incantation', h('p', { class: 'soft' }, `Connecting to the ${server}.`));
    }
    if (!host.isDocked()) return small();
    return isActive() ? whileOn() : PARTS[view.state]?.();
  }

  // --- what starts it all ---

  const short = matchMedia('(max-height: 419px)');
  host.onDocked(() => {
    still = undefined;
    render();
    poll();
  });
  host.onOpened(poll);
  if (isBrowser) watch();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return clearTimeout(pollTimer);
    still = undefined;
    isAtEnd = true;
    render();
    poll();
  });
  document.addEventListener('keydown', event => {
    // A key held down would press again what it has just opened.
    if (event.repeat && event.key === 'Enter' && event.target.tagName === 'BUTTON') event.preventDefault();
  });
  window.addEventListener('scroll', () => {
    if (newer > 0 && isEndInSight()) {
      newer = 0;
      render();
    }
  });
  window.addEventListener('resize', render);
  render();
})();
