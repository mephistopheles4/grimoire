// The voice page: it shows whether the mic is open, what was heard and what the chat said, and it
// brings each heard line into the chat (docs/spec/incantation/03-modules.md). In a browser it
// belongs to a Claude Code chat, whose mod brings the lines, and it only shows and switches what is
// there (incantation C27). DESIGN.md beside
// this file says how it looks, and a letter and number in a comment here name its rule, or with
// another letter than I one of ../panel/DESIGN.md. How the page reaches its server and the chat
// is in ../panel/bridge.js, what it draws with in ../panel/draw.js, and the picture under it in creature.js.
// What each app is called is in ../apps.mjs, which each form of the page carries as `apps`.
(() => {
  'use strict';

  const QUARTER_SECOND = 250;
  const HALF_SECOND = 500;
  // In an app every ask of the mic's level goes through its host: at most 20 a second there (GRIM-386).
  const LEVEL_GAP_MS = 50;
  const SECOND = 1000;
  const MAX_SAID = 20;
  const MAX_LINES = 40; // of what was said (I33)
  /** What has to stay free under the part that never scrolls away, for the lines said. */
  const FREE = 90;
  const NO_ANSWER = 'No answer came. It may have worked, so look before you press again.';

  const key = JSON.parse(document.getElementById('page-key').textContent);
  const host = connectHost({ name: 'incantation', inputs: { key }, isVouched: true, keepsSignIn: true });
  const { h, fill, showHidden, chatLines } = drawing();
  const root = document.getElementById('page');
  const live = document.getElementById('live');
  const canvas = document.getElementById('creature');
  const creature = createCreature(canvas);
  const typed = host.app === 'codex' ? '$incantation' : '/incantation';
  const isBrowser = host.app === undefined;
  // Wisp settings: on every page, a phone's included (incantation C56).
  let multi;
  const wisp = typeof createWispSettings === 'function'
    ? createWispSettings({ h, fill, showHidden, call: host.call, render: () => render(), onOpen: () => multi?.close(), typed, isPhone: host.hasDoor === true, float: host.float, phone: host.settings, setup: () => setup, blocked: () => changeBlock(), stopVoice: () => stopForChange() })
    : undefined;
  const CHAT_IS = { answering: 'answering', busy: 'busy', gone: 'can’t be reached' };
  /** What a chat of the voice room does, in words. */
  const chatIs = is => Object.hasOwn(CHAT_IS, is ?? '') && CHAT_IS[is];
  // Multiplayer voice: on every page whose script has it, a phone's included (docs/spec/incantation/03-modules.md).
  multi = typeof createMultiplayer === 'function'
    ? createMultiplayer({ h, fill, call: host.call, render: () => render(), onOpen: () => wisp?.close(), wisp: () => view?.wisp, onWisp: next => { if (view && next) view = { ...view, wisp: next }; wisp?.sync(next); }, isPhone: !!host.hasDoor, chatList: popup => createChatList({ ...popup, h, showHidden, chatLines, isVoiceOn: () => view?.state === 'on', appName: app => apps.nameOf(app), chatIs }), ...(!isBrowser && { inFrame: true, popOut: () => popOutOfFrame(), isLive: () => view?.multiplayer === true }) })
    : undefined;
  // The setup wizard (incantation C57): on every PC page whose script has it, never on a phone's.
  const setup = typeof createSetupWizard === 'function'
    ? createSetupWizard({ h, call: host.call, render: () => render(), typed, startButton: () => (isList() ? chatRows() : startButton()), gap: isBrowser ? 0 : LEVEL_GAP_MS })
    : undefined;
  // The page as an app: only on this computer's page in a browser, whose script has it (incantation C173).
  const install = isBrowser && typeof createInstall === 'function' ? createInstall({ host, name: 'Incantation', tool: 'voice_keep', render: () => render() }) : undefined;
  let isSetupAsked = false; // the wizard has asked once whether setup is done
  let isSummaryComing = false; // opened on setup, and its summary has not come yet: no Voice is ready flashes first
  // The mic, in this page itself, while voice is on: only on the page of a Claude Code chat at this computer, whose script has it (incantation C28).
  const pageMic = isBrowser && typeof createPageMic === 'function' ? createPageMic({ call: host.call, changed: () => render() }) : undefined;

  // --- what the page knows ---

  const ACTIVE = ['starting', 'on', 'closing'];
  const nothing = () => ({ heard: '', said: [], missed: [], lines: [] });

  let view; // the newest answer of voice_view
  let words = nothing(); // what was heard and said. The server gives no word of it after the end, so it is kept here (I13).
  let usesTalk = false; // true once a server voice_view supplies `lines` (I33).
  let count = 0; // of all lines said, so that each keeps its place in the list
  let newer = 0; // how many of them came while the owner read further up (I11)
  let mic; // the newest frame of the listener's, and when it came
  let micAt = 0;
  let misses = 0; // looks in a row that got no answer
  let isEnded = false; // the sign-in in a browser is over
  let unheard = 0; // `voice_next` calls in a row that got no answer
  let isLong = false; // the heard line has more than its four lines (I9)
  let isOpen = false;
  let isFolded = true; // the sentence in Codex (I18)
  let isLoose = false;
  let copiedUntil = 0;
  let note; // { place, text }: what came of a press (I21)
  let isPicking = false; // Start listening was pressed on a page that knows no chat, so the list stands in its place (I48)
  let isOfPress = false; // the start that runs began with a press whose chat tells its steps
  let isDirect = false; // and that press opened the mic, with the chat behind it
  let saidSteps = { at: 0, steps: new Set() }; // the steps of that start that were spoken
  const busy = new Set(); // the places of presses that have no answer yet (X7)
  const openedAt = Date.now();

  /**
   * Since when this window is up. A website can bring up the window of a page that a kept key signed in, under a double click,
   * so what starts or takes something there counts no press in the first half second (ADR 0101).
   */
  let upSince = openedAt;
  const isJustUp = () => (view?.byKey === true || host.isElsewhere?.() === true) && Date.now() - upSince < HALF_SECOND;
  const isActive = () => ACTIVE.includes(view?.state);
  /** The person picks the chat: always in the installed app, and else after the press on a page that knows no chat. */
  const isList = () => view?.byKey === true || (isPicking && view?.chats !== undefined);
  const isSilent = () => isActive() && misses >= 2;
  /** A press on Start listening whose chat tells its steps goes on (incantation C199). */
  const isStartOpen = () => !isActive() && view?.start !== undefined && !Object.hasOwn(START_ENDS, view.start.step);
  /** The service is gone while a kept key lets the page wait for it. While voice may be on, the band says so instead. */
  const isGone = () => host.hasKey?.() === true && unheard >= 2 && !isActive();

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

  // --- in a browser: one call is always open, also from a hidden page. So the service knows that a page is there, and the page hears at once that voice has started (incantation C27) ---

  async function watch() {
    let isOn;
    while (!isEnded) {
      const askedAt = Date.now();
      const { data, hasEnded } = await host.call('voice_next', { isOn });
      const wasGone = isGone();
      unheard = data ? 0 : unheard + 1;
      if (isGone() !== wasGone) render();
      if (hasEnded) end();
      else if (data && data.isOn !== isOn) {
        isOn = data.isOn;
        // Heard also while the page is hidden, so the mic goes within 2 seconds of voice ending (incantation C28).
        pageMic?.voiceIs(isOn === true);
        poll();
      } else {
        // The list of chats may be another now, and a service that is back knows this page anew.
        if (data && (wasGone || view?.chats || data.isStarting || view?.start)) poll();
        if (Date.now() - askedAt < SECOND) {
          await new Promise(done => setTimeout(done, SECOND));
          // With no call open, nothing told of a change since.
          if (data && view?.chats) poll();
        }
      }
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
    } else if (++misses === 2 && isActive()) speak(silent());
    render();
  }

  /** Looks again and again while voice is on and the page can be seen, and else once. */
  async function poll() {
    clearTimeout(pollTimer);
    if (isAway()) return;
    if (isPolling) return void (isLookDue = true);
    isPolling = true;
    do {
      isLookDue = false;
      await look();
    } while (isLookDue);
    isPolling = false;
    pollLater();
  }
  /** Hidden, and with no window of the creature over other apps, which a phone may have (float.js). */
  const isAway = () => document.hidden && !host.isFloating?.();
  let lookAt = 0; // when the next look is due
  function pollLater() {
    clearTimeout(pollTimer);
    const wait = creature.isMoving() && misses === 0 ? QUARTER_SECOND : HALF_SECOND;
    lookAt = Date.now() + wait;
    // A moving creature is worth each digit of the loudness as it comes (brigade/voice/DESIGN.md).
    if ((isActive() || isStartOpen()) && !isAway() && !isEnded) pollTimer = setTimeout(poll, wait);
  }
  // A browser holds back the timers of a hidden page, so there the beat of the phone's mic brings each look.
  host.onBeat?.(isNow => {
    if (isNow || (document.hidden && isActive() && !isEnded && !isPolling && Date.now() >= lookAt)) poll();
  });

  function take(given, fromServer = true) {
    const was = view;
    const wasActive = isActive();
    view = given;
    if (!given.chats) isPicking = false;
    if (isActive() !== wasActive) {
      isTop = true;
      note = undefined;
    }
    if (isActive() && !wasActive) {
      words = nothing();
      usesTalk = false;
      [newer, mic, isOpen] = [0, undefined, false];
    }
    if (fromServer && Array.isArray(given.lines)) usesTalk = true;
    else if (given.state === 'ready') usesTalk = false;
    if (given.state === 'starting' || given.state === 'on') {
      if (given.mic) [mic, micAt] = [given.mic, Date.now()];
      else if (Date.now() - micAt >= SECOND) mic = undefined;
      // I33: every new line of the list counts.
      const added = !given.lines ? addedTo(words.said, given.said)
        : isOnlyShorter(words.lines, given.lines) ? 0 : addedTo(words.lines, given.lines, MAX_LINES, isSameLine);
      count += added;
      if (isEndInSight()) isAtEnd ||= added > 0;
      else newer += added;
      words = { heard: given.heard, said: given.said, missed: given.missed, lines: given.lines ?? [] };
      for (const text of warnings(given)) {
        const isOneMore = text === LOST && given.missed.length > (was?.missed?.length ?? 0);
        if (warnings(was).includes(text) && !isOneMore) continue;
        isWarned = true;
        speak(text);
      }
    }
    tellStep();
    if (given.lost !== undefined && was?.lost === undefined) speak(LOST_CHAT);
    if (given.state === 'over' && was && was.state !== 'over') speak(whyOver(given.why));
    if (given.wisp) wisp?.sync(given.wisp);
    pageMic?.see(given);
    install?.see(given);
  }

  /** Speaks each step of a start once. */
  function tellStep() {
    const { at, step } = view.start ?? {};
    if (!isActive()) isOfPress = view.start !== undefined;
    if (view.start) isDirect = isDirectStart(view.start);
    else if (!isActive()) isDirect = false;
    if (isActive() && view.start?.isOpen) {
      // The voice loads and the chat gets ready side by side, so the chat's own line is said beside the voice's.
      const said = `open ${step}`;
      if (saidSteps.at !== at) saidSteps = { at, steps: new Set() };
      if (!saidSteps.steps.has(said)) {
        saidSteps.steps.add(said);
        speak(EARLY_WHYS[step] ?? EARLY);
      }
      return;
    }
    if (isActive() && isOfPress && isLoadingVoice() && !saidSteps.steps.has('loading')) {
      saidSteps.steps.add('loading');
      return speak(CHAT_STEPS[3]);
    }
    if (isActive() || step === undefined) return;
    if (saidSteps.at !== at) saidSteps = { at, steps: new Set() };
    if (saidSteps.steps.has(step)) return;
    saidSteps.steps.add(step);
    speak(endOf(view.start) ?? STEP_WHYS[step] ?? stepNow());
  }

  /** How many of the lines said are new. Only a full list drops its first ones. The Brigade service has a copy (browser.ts). */
  function addedTo(before, after, max = MAX_SAID, isSame = (one, other) => one === other) {
    for (let added = 0; added < after.length; added++) {
      const kept = after.slice(0, after.length - added);
      const isWhole = kept.length === before.length || after.length === max;
      if (isWhole && kept.length <= before.length && kept.every((line, n) => isSame(line, before[before.length - kept.length + n]))) return added;
    }
    return after.length;
  }
  /** Whether lines only left the list, as a turn does that a joined chat did not get: nothing in it is new then. */
  function isOnlyShorter(before, after) {
    let at = 0;
    return after.length > 0 && after.length < before.length && after.every(line => {
      while (at < before.length && !isSameLine(line, before[at])) at++;
      return at++ < before.length;
    });
  }
  /** One speaker: who, from where, on which phone (I33). */
  const speaker = line => JSON.stringify([line.from, line.who, line.phone ?? '']);
  const isSameLine = (one, other) =>
    (one.from === 'chat' && other.from === 'chat' ? one.text === other.text && (one.joined === other.joined && (!one.joined || one.who === other.who)) : speaker(one) === speaker(other) && one.text === other.text);

  // --- the presses ---

  /** One press that calls the server. `taken` gets its data, and the page then looks at once. */
  async function press(place, tool, inputs, { taken, silent = () => NO_ANSWER } = {}) {
    busy.add(place);
    note = undefined;
    render();
    const { data, refused } = await host.call(tool, inputs);
    const says = data ? taken?.(data) : (refused?.replace('\nNEXT: ', ' ') ?? silent());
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
    take({ state: 'starting', mic: null, ...nothing(), notices: [], sentence: view.sentence, byKey: view.byKey }, false);
    render();
    relay();
  }

  /** Opens the list of chats in the place of Start listening. */
  function pick() {
    isPicking = isTop = true;
    note = undefined;
    render();
  }

  /** `chat` is the one picked on the list. */
  async function start(chat) {
    if (placeOf() !== still?.place) return render(); // It moved after the last drawing.
    if (isJustUp()) return;
    if (isBrowser) {
      if (chat === undefined && view.chats) return pick();
      // It is the press for the mic too, so voice started here is heard here.
      pageMic?.pressed();
      host.pressStart?.();
      const isAsked = await press('start', 'voice_start', chat === undefined ? {} : { chat });
      if (!isAsked) host.dropStart?.();
      // A chat that tells its steps shows them in place of this.
      else if (!view?.start) {
        note = { place: 'start', text: ASKED };
        speak(ASKED);
        render();
      }
      // The page's chat has closed since the last look, which the look after the press knows.
      if (!isAsked && chat === undefined && view?.chats) pick();
      return;
    }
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
  // An unmute opens something, so it counts no press just after the window comes up.
  const mute = act => () => act.startsWith('unmute') && isJustUp() ? undefined : press('mutes', 'voice_mute', { act }, {
    taken: ({ said }) => {
      if (said === 'failed') return NO_ANSWER;
      if (Object.hasOwn(DONE, said)) speak(DONE[said]);
    },
  });
  const stop = () => press('stop', 'voice_stop', {}, { silent: () => `No answer came. ${isBrowser ? 'Look in the chat' : 'Close this tab'} to be sure that the mic closes.` });

  /** What keeps Wisp settings from opening a step of the setup now, or undefined (incantation C63). */
  const changeBlock = () => (isEnded ? 'ended' : !host.isDocked() ? 'small' : isActive() ? 'voice' : view?.state === 'elsewhere' ? 'elsewhere' : undefined);
  /** Stop, from a row of Wisp settings. Answers what went wrong, or undefined. */
  const stopForChange = async () => ((await stop()) ? undefined : (note?.text ?? NO_ANSWER));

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
  let isWarned = false; // there is a new notice, which in a low pane scrolls away (I8)
  let isFollowing = true; // the newest line was in sight at the last drawing or scroll

  // Where Start listening stands, on the page and in the window, for which chat, and since when (I14, P3).
  let still;
  function placeOf() {
    const nodes = [...root.querySelectorAll('.main, .chat-start')];
    return nodes.map(node => {
      const { left, top } = node.getBoundingClientRect();
      return `${Math.round(left + scrollX)},${Math.round(top + scrollY)},${node.getAttribute('data-chat') ?? ''}`;
    }).join(' ') || undefined;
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
    const height = [...root.querySelectorAll('.band, .notice, .heard')].reduce((sum, part) => sum + part.offsetHeight, 0);
    const wasLoose = isLoose;
    isLoose = hasBand() && height > innerHeight - FREE;
    // Another box scrolls now. A notice that would scroll away with the rest comes first (I8).
    if (isLoose && !wasLoose && root.querySelector('.notice')) isWarned = true;
    else if (isLoose !== wasLoose) isAtEnd ||= isFollowing;
    const place = placeOf();
    if (still?.place !== place) still = place && { place, since: Date.now() };
    return [isLong, isLoose, still?.place].join() !== before;
  }

  function draw() {
    now = Date.now();
    wakeAt = Infinity;
    root.setAttribute('class', [hasBand() && 'on', isLoose && 'loose', areTipsAway && 'quiet'].filter(Boolean).join(' '));
    // With no band, the link has a line of its own at the top.
    fill(root, [!hasBand() && view?.inPane === true && h('p', { key: 'popout-line', class: 'popout-line small soft' }, popOut()), page()].flat(9).filter(Boolean));
  }

  /** The PC's page: asleep while its voice is muted, and as the room is with its mic muted alone (docs/spec/incantation/03-modules.md, GRIM-342, GRIM-878). */
  const pcLook = word => (mic?.voice === 'muted' && view.state === 'on' && !isSilent() ? 'muted' : word);

  function render() {
    clearTimeout(alarm);
    const focused = document.activeElement;
    draw();
    if (measure()) draw();
    if (focused && focused !== document.body && !focused.isConnected) root.querySelector('h2')?.focus({ preventScroll: true }); // I23, X3
    const isNoticeFirst = isWarned && isLoose;
    if (isTop) scrollTo(0, 0);
    if (isNoticeFirst) root.querySelector('.rest').scrollTop = 0;
    if (isAtEnd && isActive() && !isNoticeFirst) {
      lastSaid()?.scrollIntoView({ block: 'nearest' });
      if (newer > 0) {
        newer = 0;
        draw();
      }
    }
    isTop = isAtEnd = isWarned = false;
    isFollowing = isEndInSight();
    // Every page's creature sleeps with its speaker, not its mic (GRIM-327, GRIM-342): a joined page's `host.look` says how it looks.
    const look = hasBand() ? (host.look?.(wordNow()) ?? pcLook(wordNow())) : 'muted';
    canvas?.setAttribute('data-look', look);
    creature.set({ state: look, digits: mic?.digits, home: root.querySelector('.home'), isAwake: isActive(), isShown: host.isDocked() });
    if (hasBand()) host.showFloating?.({ state: look, word: capital(wordNow()), digits: mic?.digits });
    if (wakeAt < Infinity) alarm = setTimeout(render, Math.max(wakeAt - Date.now(), 16));
    wisp?.follow();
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

  // --- the three buttons with a sign (I6) ---

  const SLASH = 'M4 3.5 20 20.5';
  const SIGNS = {
    mic: [h('rect', { x: 8.75, y: 2.75, width: 6.5, height: 11.5, rx: 3.25 }), h('path', { d: 'M5.25 11a6.75 6.75 0 0 0 13.5 0M12 17.75v3.5M8.75 21.25h6.5' })],
    voice: h('path', { d: 'M3.25 9.25v5.5H7l5.25 4.5V4.75L7 9.25zM15.75 9.25a4 4 0 0 1 0 5.5M18.25 6.5a7.75 7.75 0 0 1 0 11' }),
    stop: h('rect', { x: 6, y: 6, width: 12, height: 12, rx: 2.25 }),
    // A phone's way out of the room (incantation C37): a door, for no label is drawn.
    door: h('path', { d: 'M3.75 20.75h16.5M6.25 20.75V4.75a1.5 1.5 0 0 1 1.5-1.5h8.5a1.5 1.5 0 0 1 1.5 1.5v16M14 12v.5' }),
  };
  let areTipsAway = false; // Escape was pressed, until the pointer or the focus goes on
  const signButton = (sign, label, act, { isMuted = false, off }) =>
    button([
      h('svg', { key: 'sign', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, SIGNS[sign], isMuted && [h('path', { class: 'cut', d: SLASH }), h('path', { class: 'slash', d: SLASH })]),
      h('span', { key: 'tip', class: 'tip', 'aria-hidden': 'true' }, label),
    ], act, { key: sign, off, look: `button icon-button ${sign === 'stop' || sign === 'door' ? `stop ${sign}` : `mute-${sign}`}${isMuted ? ' muted' : ''}`, 'aria-label': label });

  // --- the band (I1 to I7) ---

  const MIC = { 'no sound': 'The mic gives no sound', starting: 'The mic is opening', stopping: 'The mic is off', 'no answer': 'The mic may be open', on: 'The mic may be open', muted: 'The mic is muted' };
  /** What a phone says of its own mic while it is not open to the room (incantation C168), by the host's `ownMic`. The page on the computer has none. */
  const OWN_MIC = { opening: "This phone's mic is opening", off: "This phone's mic is off", muted: 'The mic is muted', 'no line': 'This phone is reconnecting' };
  const HINTS = {
    'no sound': 'Talk, and it hears you again by itself. If it does not, another app may have the mic: close that app, then leave this page and come back.',
    starting: 'The voice warms up, which can take a minute. Wait for the greeting before you talk.',
    'warming muted': 'The voice warms up, which can take a minute.',
    warming: 'The voice warms up, which can take a minute. What you say already goes to the chat.',
    early: 'You can talk already. The chat gets your words as soon as it is ready.',
    'early muted': 'The chat gets ready.',
    'warming off': 'The voice warms up, which can take a minute. To talk from this phone, press its mic button.',
    stopping: 'The last words are on their way to the chat.',
  };
  /** Whether this device's own mic is muted, or a phone has none open. A phone knows its own, also while voice starts or the computer gives no answer. */
  const isMicMuted = () => (host.ownMic ? ['off', 'muted'].includes(host.ownMic()) : mic?.word === 'muted');
  /** What the room does. A muted mic changes it on no device: only the mic's button and its line say so (incantation C55, GRIM-878). An older listener gives no word beside its mute. */
  const roomWord = () => (mic?.word === 'muted' ? mic.room ?? 'listening' : mic?.word ?? 'on');
  const wordNow = () => (isSilent() ? 'no answer' : view.state === 'closing' ? 'stopping' : view.state === 'starting' || view.starting ? 'starting' : host.isDeaf?.() && !isMicMuted() && roomWord() === 'listening' ? 'no sound' : roomWord());
  const capital = word => word[0].toUpperCase() + word.slice(1);

  // --- the steps of a start (incantation C199) ---

  /** In the order that the chat's own way takes them, and in the order of a press that opens the mic itself: there the last two go side by side. */
  const CHAT_STEPS = ['Reaching the chat', 'Getting the chat ready', 'Opening the mic', 'Loading the voice'];
  const PRESS_STEPS = ['Reaching the chat', 'Opening the mic', 'Loading the voice', 'Getting the chat ready'];
  /** What the chat waits for, under the step it holds up. */
  const STEP_WHYS = {
    busy: 'The chat is busy with other work. It starts voice when that is done.',
    asking: 'The chat asks for an OK. Answer it in the chat.',
  };
  /** The same while the mic is open already. */
  const EARLY = 'The mic is open, and the chat gets ready.';
  const EARLY_WHYS = {
    busy: 'The chat is busy with other work. It gets your words when that is done. After 5 minutes the mic closes.',
    asking: 'The chat asks for an OK to other work. Answer it in the chat. After 5 minutes the mic closes.',
  };
  /** How a start ends that came to nothing. */
  const START_ENDS = {
    silent: 'The chat did not answer. Its window may be closed, or the computer asleep. Open the chat on the computer, then start again.',
    failed: 'The chat did not start voice. Look in the chat for the reason, then start again.',
    lost: 'The chat’s connection was lost. Voice may still start, and this page will show it.',
  };
  const SETUP = `Open the setup by typing ${typed} install in the chat, then start again.`;
  /** The same for a failure that the chat's mod has a key for. */
  const START_WHYS = {
    rule: 'A rule on the computer does not let this chat start voice.',
    ended: 'The mic did not open on the computer. Start again.',
    stopped: 'Voice was stopped before the chat was ready.',
    late: 'The chat did not get ready in time, so the mic closed. What you said was dropped. Look in the chat, then start again.',
    'busy-limit': 'The chat was busy for 5 minutes, so the mic closed. What you said was dropped. Start again when its work is done.',
    busy: 'Voice was already on, or starting, somewhere else. Start again in a moment, or stop it there first.',
    'guard-node': 'The computer needs Node 24 or later. Incantation’s README, step 1, says how to get it.',
    'guard-settings': `The settings are missing or out of range. ${SETUP}`,
    'guard-engine': `The speech engine in the settings is not known. ${SETUP}`,
    'guard-state': `A file or folder of Incantation’s is missing or damaged. ${SETUP}`,
    'guard-runtime': `The speech files are not installed, or one is damaged. ${SETUP}`,
    'guard-recorder': 'ffmpeg was not found on the computer. Incantation’s README, step 1, says how to get it.',
    'guard-late': 'The setup check took too long. Start again.',
  };
  /** The sentence of a start that is over, or undefined while it goes on. */
  const endOf = ({ step, why, isDirect: direct }) => {
    if (step !== 'failed') return START_ENDS[step];
    if (why !== undefined && Object.hasOwn(START_WHYS, why)) return START_WHYS[why];
    if (why !== undefined && Object.hasOwn(WHY, why)) return WHY[why];
    // The chat knows nothing of a mic that the press itself opens.
    return direct ? `Voice did not start, and no reason came. Start again. If it happens again, type ${typed} in the chat.` : START_ENDS.failed;
  };
  /** Whether the press opens the mic itself, which is what it does unless the chat says otherwise. */
  const isDirectStart = ({ step, isDirect: direct }) => direct === true || ['asked', 'silent'].includes(step);
  const isLoadingVoice = () => !isSilent() && (view.state === 'starting' || view.starting === true);
  /** Which steps a start is at, or ended at, by their places in `steps()`. */
  const stepsAt = () => {
    if (isActive()) {
      if (view.state === 'starting' && !mic) return [isDirect ? 1 : 2];
      if (!isDirect) return [3];
      return [...(isLoadingVoice() ? [2] : []), ...(view.start ? [3] : [])];
    }
    const { step, isOpening, isOpen: wasOpen } = view.start;
    if (['asked', 'silent'].includes(step)) return [0];
    if (isDirect) return [wasOpen ? 3 : 1];
    return [step === 'starting' || isOpening ? 2 : 1];
  };
  const steps = () => (isDirect ? PRESS_STEPS : CHAT_STEPS);
  const stepNow = () => steps()[stepsAt()[0]];
  const STEP_SIGNS = { done: 'M3 8.5l3.2 3.2L13 4.8', bad: ICONS.warning };
  /** A start with no chat step that is known has the last two alone, as in Codex and Antigravity. */
  function startSteps(why, hasEnded = false) {
    const at = stepsAt();
    const last = at.at(-1);
    const first = isActive() && !isOfPress ? 2 : 0;
    return h('ol', { key: 'steps', class: 'parts start-steps', role: 'list' }, steps().slice(first).map((name, n) => {
      const is = at.includes(first + n) ? (hasEnded ? 'bad' : 'now') : first + n < last || (isActive() && isDirect) ? 'done' : 'next';
      return h('li', { key: name, class: `is-${is}${is === 'bad' ? ' failed' : ''}`, 'aria-current': is === 'now' ? 'step' : undefined },
        is === 'now' || is === 'next'
          ? h('span', { key: is, class: is === 'now' ? 'spin' : 'todo', 'aria-hidden': 'true' })
          : h('svg', { key: is, class: `icon state-${is}`, viewBox: '0 0 16 16', 'aria-hidden': 'true' }, h('path', { d: STEP_SIGNS[is] })),
        h('span', { class: `name${is === 'next' ? ' soft' : ''}` }, name, h('span', { class: 'unseen' }, { done: '. Done', now: '. Now', next: '. Still to come', bad: '. Stopped here' }[is])),
        first + n === last && why && h('p', { class: 'why' }, why));
    }));
  }
  /** Takes the press back (incantation C202). What opens meanwhile closes again. */
  const cancelButton = () => button('Cancel', () => press('start', 'voice_stop', {}, { silent: () => 'No answer came. Look in the chat to be sure that no mic opens.' }), { key: 'cancel', off: busy.has('start') });
  /** In the place of Start listening after a press. A start that ended has the button again. */
  function startPart() {
    const { step } = view.start;
    const end = endOf(view.start);
    const again = () => (view.chats ? [chatRows(), besideList()] : startButton());
    if (end) return whole(step === 'lost' ? 'Voice may still start' : 'Voice did not start', h('p', {}, 'The mic is not open.'), startSteps(end, true), again());
    return whole('Starting voice', h('p', { class: 'soft' }, 'The mic is not open yet.'), startSteps(STEP_WHYS[step]), view.start.canCancel && cancelButton(),
      // A chat that keeps the person waiting leaves the others to press.
      STEP_WHYS[step] && view.chats ? again() : [besideList(), noteAt('start')]);
  }

  // --- who is speaking (I41; incantation C55) ---

  /** A box with an arrow out of it, the size of the band's text, beside the mic's state: the page in the Browser pane opens in the default browser (incantation C28, GRIM-326). */
  const POP_OUT_SIGN = 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5';
  const popOut = () => view?.inPane === true && h('button', {
    key: 'popout', type: 'button', class: 'popout', 'aria-label': 'Open in your browser', title: 'Open in your browser',
    'aria-disabled': busy.has('popout') ? 'true' : undefined, onclick: () => !busy.has('popout') && press('popout', 'voice_popout', {}, { taken: ({ said }) => said }),
  }, h('svg', { key: 'sign', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, h('path', { d: POP_OUT_SIGN })));
  // --- the page in an app's frame holds no mic (docs/spec/incantation/03-modules.md) ---

  /** The voice server serves this page in the browser itself, and hands its link to the system's opener alone. */
  const popOutOfFrame = () => !busy.has('popout') && press('popout', 'voice_popout', {}, { taken: ({ said }) => said });
  /** In an app's frame, an icon button right after the mic and the voice: the page opens in the browser, where it hears through its own mic (GRIM-342). */
  const framePopOut = () => !isBrowser && view.state === 'on' && button([
    h('svg', { key: 'sign', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, h('path', { d: POP_OUT_SIGN })),
    h('span', { key: 'tip', class: 'tip', 'aria-hidden': 'true' }, 'Open in your browser'),
  ], popOutOfFrame, { key: 'popout', off: busy.has('popout'), look: 'button icon-button popout-button', 'aria-label': 'Open in your browser' });
  const PHONE_SIGN = 'M7.5 2.5h9a1.5 1.5 0 0 1 1.5 1.5v16a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 20V4a1.5 1.5 0 0 1 1.5-1.5M10.5 18h3';
  const graphemes = text => (typeof Intl.Segmenter === 'function' ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map(part => part.segment) : [...text]);
  const wordsOf = name => name.trim().split(/[\s\-‐]+/u).filter(Boolean);
  /** One word gives its first letter, more the first and the last word's: "Sam" S, "Noor Haddad" NH (S2.4). */
  const initialsOf = name => {
    const words = wordsOf(name);
    return words.length ? (graphemes(words[0])[0] + (words.length > 1 ? graphemes(words.at(-1))[0] : '')).toLocaleUpperCase() : '';
  };
  /** Each chip's letters, or none for a sign; two of those given with the same letters show their first word, cut at 8 (S2.4). Give it the chips shown. */
  function chipsOf(speakers) {
    const marks = speakers.map(one => (typeof one.who === 'string' && one.who.trim() ? initialsOf(one.who) : null));
    return speakers.map((one, n) => {
      const mark = marks[n];
      if (mark === null) return { sign: one.from === 'phone' ? 'phone' : 'mic' };
      const isTwin = marks.some((other, m) => m !== n && other === mark);
      return { text: isTwin ? graphemes(wordsOf(one.who)[0]).slice(0, 8).join('') : mark };
    });
  }
  /** What a screen reader reads for the group (S2.7): on a phone its own person is "you", and the PC's mic is not. */
  function heardSentence(speakers) {
    const isPhone = !!host.hasDoor;
    const said = speakers.map(one => {
      if (one.me) return 'you';
      if (one.from === 'mic') return one.who ? `${one.who}, on the PC mic` : isPhone ? 'the PC mic' : 'you, on the PC mic';
      return `${one.who ?? 'someone'}, on a phone`;
    });
    return `Hearing ${said.length > 1 ? `${said.slice(0, -1).join('; ')} and ${said.at(-1)}` : said[0]}.`;
  }
  /** The chips beside the creature, under the word, while it hears (S2.1): in its place, or in the row where it has none (S2.2). */
  function speakersNow(word) {
    const speakers = Array.isArray(view.speakers) ? view.speakers.filter(one => one && (one.from === 'mic' || one.from === 'phone')) : [];
    if (word !== 'hearing' || !speakers.length) return null;
    const isInRow = !creature.hasPicture || innerHeight < 420;
    const fits = isInRow ? 3 : Math.max(1, Math.floor((Math.min(264, Math.max(120, innerHeight * 0.36)) + 6) / 40));
    const shown = speakers.length > fits ? fits - 1 : speakers.length;
    const chip = ({ sign, text }, n) => h('li', { key: `chip ${n}`, class: `speaker${sign || graphemes(text).length <= 2 ? ' one' : ''}`, 'aria-hidden': 'true' },
      sign ? h('svg', { key: 'sign', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, sign === 'mic' ? SIGNS.mic : h('path', { d: PHONE_SIGN })) : text);
    return h('ul', { key: 'speakers', class: `speakers${isInRow ? ' in-row' : ''}`, role: 'img', 'aria-label': heardSentence(speakers) },
      chipsOf(speakers.slice(0, shown)).map(chip),
      shown < speakers.length && h('li', { key: 'more', class: 'speaker more', 'aria-hidden': 'true' }, `+${speakers.length - shown}`));
  }

  // --- who is in the room (GRIM-624): there only while another chat is, or was until its link dropped ---

  /** Each chat with its app and what it does. */
  function roomNow() {
    const chats = Array.isArray(view.inRoom) ? view.inRoom : [];
    return chats.length > 0 && h('section', { key: 'room', class: 'in-room', 'aria-label': 'In the room' },
      h('ul', { role: 'list' }, chats.map((chat, n) => h('li', { key: `chat ${n}`, class: 'small' },
        h('span', { class: 'name' }, chat.name),
        h('span', { class: 'soft' }, ` · ${apps.nameOf(chat.app) ?? 'another app'}${chatIs(chat.is) ? ` · ${chatIs(chat.is)}` : ''}`)))));
  }

  function band() {
    const word = wordNow();
    const off = isSilent() || busy.has('mutes');
    const own = host.ownMic?.();
    const isMuted = isMicMuted();
    // A phone that plays nothing yet, since a browser plays only after a press, shows its voice as off (incantation C168).
    const isQuiet = host.isQuiet?.() === true;
    const isVoiceMuted = mic?.voice === 'muted' || isQuiet;
    const isVoiceOff = view.state === 'on' && !isSilent() && isVoiceMuted;
    const isAllOff = isVoiceOff && own === 'off' && !host.micLine();
    const whyOff = own === 'off' && !host.micLine() && host.whyOff?.();
    // The mic hears before the voice is ready, so the page says so and has its mute (incantation C173).
    const isWarming = word === 'starting' && view.state === 'on';
    const isEarly = view.start?.isOpen === true && own !== 'off';
    const hint = isEarly ? (isMuted ? 'early muted' : 'early') : isWarming ? (own === 'off' ? 'warming off' : isMuted ? 'warming muted' : 'warming') : word;
    const micWord = isMuted && view.state === 'on' && !isSilent() ? 'muted' : isWarming ? undefined : host.isDeaf?.() ? 'no sound' : word;
    const speakers = speakersNow(word);
    const isInRow = speakers?.props.class.includes('in-row');
    return h('section', { key: 'band', class: 'band', 'aria-label': 'Voice' },
      h('div', { class: 'row' },
        h('h2', { class: 'state', tabindex: '-1' }, word === 'starting' && (view.starting || view.byKey) ? 'Voice is starting' : capital(word)),
        // GRIM-429 S3.3a: on every page in the room, a phone's included, so everyone in the room knows their words are kept.
        view.debug === true && h('span', { key: 'debug', class: 'debug-badge', title: 'Debug mode: the words heard are being kept on the host\'s computer.' }, 'Debug mode'),
        isInRow && speakers,
        h('span', { key: 'mic-state', class: 'small soft' }, whyOff ? whyOff : isAllOff ? "This phone's mic and sound are off" : [OWN_MIC[(own === 'off' && host.micLine()) || own] ?? MIC[micWord] ?? 'The mic is open', isVoiceOff && '. The voice is muted'], view.inPane === true && ' ', popOut())),
      creature.hasPicture && h('div', { key: 'home', class: 'home' }, !isInRow && speakers),
      HINTS[hint] && h('p', { key: 'hint', class: 'soft' }, HINTS[hint]),
      word !== 'stopping' && h('div', { key: 'mutes', class: 'row mutes' },
        (word !== 'starting' || isWarming) && [
          own === 'off'
            ? signButton('mic', "Use this phone's mic", host.openMic, { isMuted, off: host.isBusy?.() })
            : signButton('mic', `${isMuted ? 'Unmute' : 'Mute'} the mic`, mute(isMuted ? 'unmute' : 'mute'), { isMuted, off: host.ownMic ? busy.has('mutes') : off }),
          signButton('voice', `${isVoiceMuted ? 'Unmute' : 'Mute'} the voice`, isQuiet ? host.listen : mute(isVoiceMuted ? 'unmute-voice' : 'mute-voice'), { isMuted: isVoiceMuted, off: off || host.isBusy?.() }),
          framePopOut()],
        multi?.button(),
        wisp?.button(),
        // On a phone the door leaves the room, and voice goes on for everyone else (incantation C37).
        host.hasDoor && signButton('door', 'Leave the room', host.leaveRoom, {}),
        signButton('stop', host.hasDoor ? 'Stop voice for everyone' : 'Stop voice', stop, {})),
      host.float?.failure(h),
      roomNow(),
      versionsLine(),
      pageMicLine(),
      noteAt('popout'),
      noteAt('mutes'), noteAt('stop'));
  }

  // A copy of VERSIONS_LINE in brigade/mic-view.ts: keep them the same.
  const VERSIONS = 'Voice and the Brigade service are from different versions. Stop voice and start it again.';
  /** The listener and the service speak different pipe versions (docs/spec/incantation/03-modules.md): on the PC's page and every phone's. */
  function versionsLine() {
    return view.versions === true && h('p', { key: 'versions', class: 'small bad', role: 'status' }, VERSIONS);
  }

  /** Whether this page holds the mic, or why not, and what to do (incantation C28). */
  function pageMicLine() {
    const said = pageMic?.line();
    return said && h('p', { key: 'page-mic', class: 'small soft page-mic', role: 'status' }, said.text, said.next ? ` ${said.next}` : '', said.again && ' ', said.again && button(said.again, () => isJustUp() || pageMic.again(), { look: 'text-button' }));
  }

  // --- what went wrong (I20) ---

  /** What it says while no view comes; a phone has its own words for it (phone.js). */
  const silent = () => host.noView?.().says ?? SILENT;
  const SILENT = isBrowser
    ? 'The Brigade service does not answer. The mic may still be open. To be sure, look at the mic band in the chat. The page keeps trying.'
    : 'The voice server does not answer. If it has ended, the mic is closed. To be sure, press Stop voice or close this tab. The page keeps trying.';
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
    isSilent() && notice('silent', h('p', {}, silent())),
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

  // --- what was said, by whom and from where (I33 to I35) ---

  const SOURCE_SIGNS = {
    mic: 'M8 1.8a2 2 0 0 0-2 2v4a2 2 0 0 0 4 0v-4a2 2 0 0 0-2-2M3.8 7.5a4.2 4.2 0 0 0 8.4 0M8 11.7v2.5',
    phone: 'M5.2 1.6h5.6a1 1 0 0 1 1 1v10.8a1 1 0 0 1-1 1H5.2a1 1 0 0 1-1-1V2.6a1 1 0 0 1 1-1M7 12.2h2',
    chat: 'M2.4 3.2h11.2v7.4H7.2l-3 2.6v-2.6H2.4z',
  };
  const FROM = { mic: 'PC mic', phone: 'phone' };
  const sourceSign = from => h('svg', { class: 'icon', viewBox: '0 0 16 16', 'aria-hidden': 'true' }, h('path', { d: SOURCE_SIGNS[from] ?? SOURCE_SIGNS.mic }));
  /** Who said it and where it came from: `You · PC mic`, `Sam · phone`, `Chat`. The dot is drawn. */
  const whoLabel = line => [
    sourceSign(line.from),
    h('span', { class: 'name' }, line.who),
    line.from !== 'chat' && h('span', { class: 'from' }, line.to ? `to ${line.to}` : (FROM[line.from] ?? FROM.mic)),
  ];
  const showEmptyTalk = () => (usesTalk || view?.lost !== undefined) && view?.state === 'on';
  const LOST_CHAT = 'This page lost the chat you picked, so what is said does not show here.';
  const hasList = () => showEmptyTalk() || words.said.length > 0 || words.lines.length > 0;
  const talk = () => (words.lines.length > 0 || showEmptyTalk()) && h('section', { key: 'said', class: 'said talk' },
    h('h3', {}, 'What was said'),
    words.lines.length > 0
      ? h('ul', { id: 'said', role: 'list' }, words.lines.map((line, n) => {
          const isNewest = words.lines.findLastIndex(other => speaker(other) === speaker(line)) === n;
          const isLost = line.from !== 'chat' && words.missed.includes(line.text);
          return h('li', { key: count - words.lines.length + n, class: [isNewest && 'newest', isLost && 'lost'].filter(Boolean).join(' ') },
            h('p', { class: 'who small' }, whoLabel(line), h('span', { class: 'unseen' }, ':')),
            spoken(line.text),
            isLost && h('p', { class: 'small warn lost-mark' }, icon('warning'), 'May not have reached the chat'));
        }))
      : view?.lost !== undefined
        // The picked chat reconnected, and a page gets it back by a press alone (incantation C176).
        ? [h('p', { key: 'lost-chat', class: 'any' }, LOST_CHAT), button('Show it again', () => press('lost-chat', 'voice_start', { chat: view.lost, isAgain: true }), { key: 'again', off: busy.has('lost-chat') }), noteAt('lost-chat')]
        : h('p', { class: 'soft' }, 'Nothing yet.'));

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

  const STAYS_OPEN = host.hasDoor
    ? 'Voice starts on the computer, for everyone in the room, and this phone’s mic opens with it. They stay open until someone stops voice. The computer’s mic hears whoever is near it.'
    : 'The mic stays open until you stop it, also when you look at another chat. Closing this page does not stop the mic.';
  const IT_HEARS = host.hasDoor ? 'What they hear' : 'What it hears';
  const OPEN_MIC = isBrowser
    ? `${STAYS_OPEN} ${IT_HEARS} goes into the chat that started voice and to its model’s provider.`
    : 'The mic stays open until you stop it, also when you look at another chat. Closing this tab stops it. What it hears goes into this chat and to its model’s provider.';
  const ASKED = 'The chat was asked to start voice. It starts when the chat is free. If nothing happens, look in the chat.';
  const WHY = {
    button: 'Stop voice was pressed, here or on a joined phone.',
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
    ? [
        wisp
          ? h('div', { key: 'start-actions', class: 'start-actions' }, button('Start listening', () => start(), { key: 'main', off: !isStill() || busy.has('start'), look: 'button main' }), wisp.button(true), host.hasDoor && multi.button())
          : button('Start listening', () => start(), { key: 'main', off: !isStill() || busy.has('start'), look: 'button main' }),
        noteAt('start'),
      ]
    : h('p', { key: 'cannot' }, 'This app takes no messages from a page, so voice can’t work here.'));
  /** The chats that voice can start in, for a page that knows none: the person picks one (incantation C173, C175). */
  const chatRows = () => [
    // The summary of the setup has these rows with no picker around them, so they say it there.
    (view.chats ?? []).length === 0 ? h('p', { key: 'no-chat' }, 'No chat is open. Start one in Claude Code; it shows up here.') : h('ul', { key: 'chats', class: 'chat-rows', role: 'list' }, (view.chats ?? []).map(one => {
      const { chat } = one;
      const { title, says } = chatLines(one);
      return h('li', { key: `chat ${chat}` },
        h('div', { class: 'grow' },
          h('p', { class: 'name clip' }, showHidden(title).kids),
          says && h('p', { key: 'says', class: 'small soft any' }, showHidden(says).kids)),
        button('Start listening', () => start(chat), { key: `start ${chat}`, off: !isStill() || busy.has('start'), look: 'button chat-start', 'data-chat': chat, 'aria-label': `Start listening in ${title}${says && `, ${says}`}` }));
    })),
    noteAt('start'),
  ];
  let isLeaving = false;
  /** What a Sign out that was not confirmed leaves to say, whatever is pressed next. */
  let unconfirmed;
  const unconfirmedLine = () => unconfirmed && h('p', { key: 'unconfirmed', class: 'note small any warn' }, unconfirmed);
  async function signOut() {
    note = undefined;
    unconfirmed = undefined;
    isLeaving = true;
    render();
    const isDone = await host.leave(end);
    isLeaving = false;
    if (isDone) return end();
    unconfirmed = `The Brigade service did not confirm the sign-out, so this sign-in may still count. Type ${typed} browser sign-out in a chat.`;
    speak(unconfirmed);
    render();
  }
  /** Under the page while voice is off: the app to install or to sign in again, and the way out of a kept sign-in. */
  function appPart() {
    const offer = install?.now();
    const isKept = host.hasKey?.() === true;
    return (offer || isKept) && h('section', { key: 'app', class: 'app-part', 'aria-label': 'App' },
      offer && [
        button(offer.label, offer.act, { key: 'install', off: offer.isBusy }),
        h('p', { key: 'install-says', class: 'small soft' }, offer.says),
      ],
      offer?.failed && h('p', { key: 'install-failed', class: 'note small any warn', role: 'status' }, offer.failed),
      isKept && h('div', { key: 'app-actions', class: 'start-actions' },
        // Elsewhere it stands beside Start listening, and here each chat has one.
        view.state === 'ready' && view.byKey && wisp?.button(true),
        button('Sign out', signOut, { key: 'leave', look: 'text-button' })),
      unconfirmedLine());
  }
  const step = (number, ...inner) => h('li', {}, h('span', { class: 'strong' }, number), h('div', {}, inner));
  const againButton = () => [button('Check again', checkAgain, { off: busy.has('check') }), noteAt('check')];

  /** The installed app with voice off, and each page that knows no chat once Start listening is pressed. */
  const picker = () => (view.chats ?? []).length === 0
    ? whole('No chat is open', h('p', {}, 'Start one in Claude Code; it shows up here.'), noteAt('start'), OTHER_APPS, besideList())
    : whole('Start voice in a chat', h('p', {}, `${view.byKey ? 'The mic stays open until you stop it, also when you close this window.' : STAYS_OPEN} ${IT_HEARS} goes into the chat you pick and to its model’s provider. It can also reach claude.ai and the devices signed in there, and a Brigade member’s lead.`), chatRows(), OTHER_APPS, besideList());
  /** What stands beside Start listening, while the list is in its place. The app has it at Sign out. */
  const besideList = () => !view.byKey && wisp && h('div', { key: 'start-actions', class: 'start-actions' }, wisp.button(true), host.hasDoor && multi.button());
  const OTHER_APPS = h('p', { key: 'other-apps', class: 'soft' }, 'Codex and Antigravity chats start voice in their own page.');

  const PARTS = {
    guard: () => whole('Voice can’t start yet',
      h('p', { class: 'guard any' }, view.guard),
      h('p', {}, /\binstall\b/.test(view.guard) ? 'Do the install in a terminal, not in this chat. Incantation’s README has the commands.' : 'See Incantation’s README, step 1.', ` Then type ${typed} here again.`)),
    ready: () => isList() ? picker() : whole('Voice is ready', view.sentence
      ? h('ol', { class: 'steps', role: 'list' },
        step('1', h('p', {}, 'Send this in the chat as your own message, once. Without it, the chat does not act on what you say.'), sentence()),
        step('2', h('p', {}, OPEN_MIC), startButton()))
      : [h('p', {}, OPEN_MIC), startButton()]),
    elsewhere: () => whole('Voice is on in another chat or app. Stop it there first.',
      h('p', { class: 'soft' }, 'Say “that’s all” to it, or press Stop voice if it has a page like this one. If its mic is muted, unmute it there before you speak.'),
      againButton()),
    over: () => [whole('Voice is off', h('p', {}, whyOver(view.why)), startButton()), fold(), lost(), ...(words.lines.length > 0 ? [talk()] : [words.heard && heard(), said()])],
  };
  // One of the two boxes scrolls: the lines, and in a low pane all that is under the band (I8).
  const whileOn = () => [
    band(),
    h('div', { key: 'rest', class: 'rest' },
      (isLoadingVoice() || view.start) && h('div', { key: 'start-steps', class: 'steps-on' }, startSteps(EARLY_WHYS[view.start?.step])), notices(), view.state !== 'starting' && !isBrowser && !usesTalk && words.lines.length === 0 && (words.heard || view.state === 'on') && heard(),
      h('div', { key: 'lines', class: 'lines', ...(hasList() && { tabindex: '0', role: 'region', 'aria-label': showEmptyTalk() || words.lines.length > 0 ? 'What was said' : 'What the chat said' }) }, (showEmptyTalk() || words.lines.length > 0) ? talk() : said(), showNewer(), fold())),
  ];
  const hasBand = () => isActive() && host.isDocked() && !isEnded && !host.isElsewhere?.();

  async function expand() {
    const kept = await host.expand();
    note = kept ? { place: 'expand', text: kept } : undefined;
    if (kept) speak(kept);
    render();
  }
  const expandButton = () => [host.canExpand() && button('Expand', expand), noteAt('expand')];

  /** Inside the chat, in Codex: the state, and Expand where the app offers it (I19). */
  function small() {
    if (!isActive() && setup?.needsSetup()) return h('div', { key: 'small', class: 'small-form' }, icon('mic'),
      h('div', {}, h('p', { class: 'strong' }, 'Voice is not set up'), h('p', { class: 'soft' }, 'Press Expand to set it up.'), expandButton()));
    const word = isActive() ? wordNow() : undefined;
    const says = word === undefined ? 'Voice is off'
      : { starting: 'Voice is starting', stopping: 'Voice is stopping', 'no answer': 'The voice server does not answer', on: 'Voice is on' }[word] ?? `Voice is on. ${capital(word)}`;
    const isMuted = isActive() && view.state === 'on' && !isSilent() && isMicMuted();
    return h('div', { key: 'small', class: 'small-form' }, icon(word === undefined || isMuted || word === 'stopping' ? 'off' : 'mic'),
      h('div', {}, h('p', { class: 'strong' }, says, isMuted && '. The mic is muted'), h('p', { class: 'soft' }, 'Press Expand to use voice.'), expandButton()));
  }

  function page() {
    const server = isBrowser ? 'Brigade service' : 'voice server';
    if (isLeaving) return whole('Signing out', h('p', { class: 'soft' }, 'This takes half a minute at most.'));
    if (isEnded && (host.isSignedOut?.() || install?.isApp())) return whole('This app is signed out', h('p', {}, `Type ${typed} browser default in a chat, then press Keep the app signed in on the page that opens.`));
    if (isEnded) return whole('This page has ended', h('p', {}, 'Press Open page in the chat’s mic band, or type /incantation browser default. If voice is on, it stays on.'));
    if (host.isElsewhere?.()) return whole('Voice is open in another window.', button('Use it here', () => isJustUp() || host.useHere(), { key: 'here', look: 'button main' }), unconfirmedLine());
    if (isGone()) return whole('Brigade is not running', h('p', {}, 'It starts with your next chat, and this page goes on by itself.'), h('p', { class: 'soft' }, `If a chat is open and this stays, type ${typed} browser default there, then press Keep the app signed in.`), unconfirmedLine());
    if (!view) {
      if (misses > 0) return whole(host.noView?.().title ?? `The ${server} does not answer`, againButton());
      return !isAhead(openedAt + HALF_SECOND) && whole('Incantation', h('p', { class: 'soft' }, `Connecting to the ${server}.`));
    }
    if (setup && !isSetupAsked && !isActive()) {
      isSetupAsked = true;
      // Opened by /incantation install: the setup's summary, or the wizard when setup is not done (incantation C64).
      if (view?.setup === true) {
        isSummaryComing = true;
        void setup.openSummary().finally(() => {
          isSummaryComing = false;
          render();
        });
      } else void setup.check();
    }
    if (!host.isDocked()) return small();
    if (isActive()) {
      if (setup?.isShown()) setup.close();
      return whileOn();
    }
    if (setup?.isShown() && view.state !== 'elsewhere') return setup.draw();
    if (isSummaryComing) return !isAhead(openedAt + HALF_SECOND) && whole('Voice setup', h('p', { class: 'soft' }, 'Looking at what this computer has.'));
    // With voice on it is in the band.
    return [view.start ? startPart() : PARTS[view.state]?.(), host.hasDoor && multi && !mayStart() && h('div', { key: 'room', class: 'room' }, multi.button()), appPart()];
  }

  // --- what starts it all ---

  const short = matchMedia('(max-height: 419px)');
  host.onDocked(() => {
    if (note?.place === 'expand') note = undefined;
    still = undefined;
    render();
    poll();
  });
  host.onOpened(poll);
  host.onElsewhere?.(() => render());
  host.onDraw?.(() => render());
  window.addEventListener('focus', () => (upSince = Date.now()));
  if (isBrowser) watch();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return clearTimeout(pollTimer);
    upSince = Date.now();
    still = undefined;
    isAtEnd = true;
    render();
    poll();
  });
  document.addEventListener('keydown', event => {
    // A key held down would press again what it has just opened.
    if (event.repeat && event.key === 'Enter' && event.target.tagName === 'BUTTON') event.preventDefault();
    if (event.key === 'Escape') showTips(false);
  });
  function showTips(isShown) {
    if (areTipsAway !== isShown) return;
    areTipsAway = !isShown;
    render();
  }
  document.addEventListener('focusin', () => showTips(true));
  document.addEventListener('pointerover', ({ target }) => target.closest('.icon-button') || showTips(true));
  document.addEventListener('scroll', () => {
    isFollowing = isEndInSight();
    if (newer > 0 && isFollowing) {
      newer = 0;
      render();
    }
  }, true);
  window.addEventListener('resize', render);
  render();
})();
