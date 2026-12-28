// The Incantation page's way out on a phone (docs/spec/incantation/03-modules.md):
// the same connectHost() shape as ../panel/browser.js, for a page that the phone listener serves. Before
// the page can call, the person joins with their name, the phone's and the join code, which the QR
// code's link carries after '#' or the person types. Join gives two halves of a
// key: the listener keeps one in a cookie the page cannot read, and the page keeps the other in its
// localStorage and sends it as a header. What differs from the page on the PC:
//   opened                      waits until the person has joined.
//   voice_mute mute and unmute  this phone's own mute, never the computer's: it sends silence while it holds the mic (S8.3).
//   voice_mute mute-voice       this phone's own speaker, its Sound switch, never the computer's voice (S8.3, GRIM-327).
// It also brings the phone's mic and speaker (S8): **Join**, and later **Use this phone**, opens the mic, and after
// that press the page opens it again by itself only to mend its sound, or when it comes back in front and hears nothing. It sends 16 kHz samples
// from /worklet.js on one WebSocket, and plays the lines the computer sends back.
// While its mic is open the creature can float over other apps (float.js), and with that window open a phone goes on hearing.
function connectHost() {
  'use strict';

  const PATIENCE = 30_000;
  const MAX_CALLS = 2;
  // While calls fail the page asks for its view this often.
  const SLOW_MS = 5000;
  // How long after a lost line each new try comes, the last one again and again, and how long the mic waits for a line.
  const RETRY_MS = [1000, 2000, 4000, 8000, 15_000];
  const MIC_WAIT_MS = 120_000;
  const HEADER = 'X-Grimoire-Phone';
  const NAME = /^[\p{L}\p{N} -]{0,32}$/u;

  let key = localStorage.getItem('key') ?? undefined;
  // The part after '#' goes in no request and no Referer; it is taken off the address at once, so the
  // code stays in no bookmark or history entry made after this.
  let linked = /^#join=([A-Za-z0-9-]{8,9})$/.exec(location.hash)?.[1];
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  // A second link tapped in the same tab changes only this part, which loads nothing by itself.
  addEventListener('hashchange', () => /^#join=/.test(location.hash) && location.reload());
  // --- the page's calls: two at a time, the long call and one other: the computer takes five connections from one phone, and a sound socket that opens and the browser's own two are the others ---

  let running = 0;
  /** The calls that wait for their turn: a press first, then the long call, then a look. */
  const waiting = [[], [], []];
  const rank = body => (body.tool === 'voice_view' ? 2 : body.tool === 'voice_next' ? 1 : 0);

  /** The calls that are out, so that back online they need not be waited for. */
  const out = new Set();

  async function send(path, body) {
    const used = key;
    const call = new AbortController();
    const late = setTimeout(() => call.abort(), PATIENCE);
    out.add(call);
    try {
      const answer = await fetch(path, {
        method: 'POST', body: JSON.stringify(body), credentials: 'same-origin', signal: call.signal,
        headers: { 'Content-Type': 'application/json', ...(used === undefined ? {} : { [HEADER]: used }) },
      });
      return { status: answer.status, used, given: answer.ok ? await answer.json() : {} };
    } catch (problem) {
      // One cut short to go again is as one that never reached the computer.
      throw call.isCut ? new TypeError('cut') : problem;
    } finally {
      clearTimeout(late);
      out.delete(call);
    }
  }

  /** Another tab of this phone joined since `used` went out: its key is this phone's key now. */
  function hasNewer(used) {
    const kept = localStorage.getItem('key');
    if (used === undefined || kept === null || kept === used) return false;
    key = kept;
    return true;
  }
  /** Join is up here and another tab has joined: the page starts again with that key. */
  const isJoinedElsewhere = () => key === undefined && localStorage.getItem('key') !== null && location.reload();
  addEventListener('storage', isJoinedElsewhere);
  document.addEventListener('visibilitychange', isJoinedElsewhere);

  async function post(path, body) {
    if (running < MAX_CALLS) running++;
    else await new Promise(go => waiting[rank(body)].push(go));
    try {
      const answer = await send(path, body).catch(problem => {
        // One that never reached the computer is tried once more. A join is not: it would join twice.
        if (path === '/join' || problem.name === 'TimeoutError' || problem.name === 'AbortError') throw problem;
        return send(path, body);
      });
      return answer.status === 401 && hasNewer(answer.used) ? await send(path, body) : answer;
    } finally {
      const go = waiting.find(list => list.length > 0)?.shift();
      if (go) go();
      else running--;
    }
  }

  /** When the next look may go while calls fail, or 0 while they answer, and the looks that wait for it. */
  let slowAt = 0;
  const paused = new Set();
  function pause() {
    const at = Math.max(slowAt, Date.now());
    slowAt = at + SLOW_MS;
    return new Promise(done => {
      const end = () => {
        clearTimeout(timer);
        paused.delete(end);
        done();
      };
      const timer = setTimeout(end, at - Date.now());
      paused.add(end);
    });
  }

  function forget() {
    key = undefined;
    localStorage.removeItem('key');
    localStorage.removeItem('guest');
  }

  // --- Join (S6.1) ---

  const el = (tag, attrs = {}, ...kids) => {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    node.append(...kids);
    return node;
  };

  let joinForm;
  /**
   * Draws Join over the page, in place of a Join that is there, and settles once the person has joined, with the sound made
   * in the press of Join. A phone that left keeps its key, so it is asked for a name alone, and the name given goes with its next take of the mic.
   */
  function join() {
    const isBack = key !== undefined;
    return new Promise(done => {
      const person = el('input', { id: 'join-person', class: 'find', autocomplete: 'off', maxlength: '32', enterkeyhint: 'next' });
      const phone = el('input', { id: 'join-phone', class: 'find', autocomplete: 'off', maxlength: '32', enterkeyhint: 'go' });
      const code = el('input', { id: 'join-code', class: 'find', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: '9', enterkeyhint: 'go' });
      const codePart = el('div', linked ? { hidden: '' } : {}, el('label', { for: 'join-code' }, 'The code on the computer'), code);
      const said = el('p', { class: 'bad', role: 'alert' });
      const button = el('button', { class: 'button main', type: 'submit' }, 'Join');
      const form = el('form', { class: 'join start', 'aria-labelledby': 'join-title' },
        el('h2', { id: 'join-title' }, 'Join this voice session'),
        el('p', {}, 'Your words go to the chat on the computer, with your name. Everyone in the session hears what it says.'),
        el('label', { for: 'join-person' }, 'Your name (optional)'), person,
        el('p', { class: 'hint small soft' }, isBack ? 'Leave it empty to keep the name you have.' : 'Leave it empty to show as Guest and a number.'),
        ...(isBack ? [] : [el('label', { for: 'join-phone' }, "This phone's name (optional)"), phone, codePart]), said, button);
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const names = { person: person.value.trim(), phone: phone.value.trim(), code: codePart.getAttribute('hidden') === null ? code.value.trim() : linked };
        if (!NAME.test(names.person) || !NAME.test(names.phone)) {
          said.textContent = 'A name may hold only letters, digits, spaces and hyphens, up to 32 characters.';
          return;
        }
        button.setAttribute('aria-disabled', 'true');
        // Join also takes the mic (S8.1): the sound is made in this press, so the browser lets it play.
        const ctx = new AudioContext();
        if (isBack) {
          form.remove();
          return done({ ctx, name: names.person });
        }
        try {
          const { given } = await post('/join', names);
          if (typeof given.key === 'string') {
            key = given.key;
            localStorage.setItem('key', key);
            // The link has done its work: a later Join asks for the code.
            linked = undefined;
            // Whoever gave no name is asked who is speaking at Use this phone (S6.1).
            if (given.isGuest === true) localStorage.setItem('guest', 'yes');
            form.remove();
            return done({ ctx });
          }
          said.textContent = typeof given.refused === 'string' ? given.refused : 'The computer did not let this phone join. Try again.';
          // A code from an old QR code is typed instead.
          codePart.removeAttribute('hidden');
        } catch {
          said.textContent = 'The computer did not answer. Try again.';
        }
        ctx.close().catch(() => {});
        button.removeAttribute('aria-disabled');
      });
      joinForm?.remove();
      joinForm = form;
      document.getElementById('page').before(form);
      // With a link, one press joins: a keyboard over the button would be in its way.
      (linked && !isBack ? button : person).focus();
    });
  }

  const opened = key === undefined ? join() : linked === undefined ? Promise.resolve() : rejoin();

  /** A link opened on a phone that still holds a key: where the computer forgot that key, Join shows with this link. */
  async function rejoin() {
    const { status } = await post('/call', { tool: 'voice_view', inputs: {} }).catch(() => ({}));
    if (status !== 401) return;
    forget();
    return join();
  }

  /** The Join that every look waits for while the phone has no key. */
  let joining = Promise.resolve();
  /** The computer refused `used`, the key a call went with: Join takes the page's place, once for all the calls it refused. */
  function refused(used) {
    if (used === undefined || used !== key) return;
    forget();
    letGo();
    joining = join().then(({ ctx }) => void use(ctx));
  }

  // --- The phone's mic and speaker (S8) ---

  // `lost`, `voiceOff` and `talking` are copies of PHONE_SAYS.noSocket, PHONE_SAYS.voiceOff and PHONE_SAYS.talking in brigade/service/words.ts: keep them the same.
  const SAYS = {
    provider: "What you say here, with your name and this phone's name, goes into the chat on the computer, which sends it to its AI provider.",
    mic: 'This phone could not open its mic. Allow the mic for this page, then press Use this phone again.',
    lost: 'This phone lost its line to the computer. Press Use this phone again.',
    reconnecting: 'Reconnecting…',
    reconnectingOpen: "Reconnecting… This phone's mic is still open.",
    voiceOff: 'Voice is off. Press Start listening first.',
    talking: 'Six phones are talking already. Wait for one to close its mic, or press Listen.',
    ended: 'Voice ended at the PC.',
    mutedAtPc: 'The computer is muted, so nobody hears this phone. Unmute at the computer to be heard.',
    dropped: 'The computer stopped hearing this phone for 5 seconds. Press Use this phone again.',
    micOn: "This phone's mic is on.",
    listening: 'This phone hears the room. Press Use this phone to talk.',
    oneRoom: 'In the same room as another device? Turn Sound off on one of them.',
    mended: "This phone's sound stopped, so it started it again.",
    soundLost: "This phone's sound stopped again. Press Use this phone to try again.",
    noSound: "This phone's mic gives no sound.",
  };

  // --- a mic that gives only silence (GRIM-805) ---
  // A phone may take the mic from a page that is not in front, and tells it nothing: every sample is 0 from then on.

  /** How many such seconds, one after another, before a page that is away counts its mic as gone. With the window open the phone leaves
   * the mic be, so there it waits longer: the noise filter of some phones gives zeros in a quiet room too. */
  const SILENT_S = 5;
  const SILENT_FLOATING_S = 30;
  /** How long a page back in front waits for sound before it opens its mic again. */
  const FRONT_MS = 3000;
  /** What is said while the computer takes the mic again is held, at most this many frames of 100 ms. */
  const MAX_HELD = 100;
  /** Held frames go up evenly, 3 for every 2 that the mic gives, and never more than 18 in a second: the computer closes a
   * socket that brings more than 64 KiB in one, which is 20 frames, and a slow network can push two seconds' frames together. */
  const CATCH_UP = 1.5;
  const MAX_SENT = 18;
  /** The listener measures the room in the first second of a mic it opens (`floorMs` in gate.mjs) and hears no word in it. So 1.1 s of
   * all but silence goes first, at the lowest level that is not 0, which the listener would skip. */
  const LEAD_IN = 11;
  const leadIn = () => Array.from({ length: LEAD_IN }, () => Int16Array.from({ length: 1600 }, (_, n) => (n % 2 ? 1 : -1)).buffer);
  /**
   * This phone's sound: `isMine` while its mic is open, the audio graph, the socket (`/socket` with the mic, `/listen`
   * without it), its own mute, the lines and voices playing, and its **Sound** switch, kept in localStorage (S8.7.5).
   * `leaves` counts the times the person left, so that a press still under way then brings nothing back, and `opening` is
   * the mic such a press has opened, which goes off as the person leaves. `silentFor` is how many seconds the mic has given
   * nothing but zeros; `isDeaf` says that the computer was told so and hears this phone no more, until there is sound again.
   * `held` is the frames that wait to go up, `sentAt` when those of the last second went, and `credit` how many may go now.
   */
  const sound = { takes: 0, leaves: 0, down: undefined, mark: undefined, mic: undefined, isMine: false, isMuted: false, isMutedAtPc: false, isBusy: false, silentFor: 0, isDeaf: false, held: [], sentAt: [], credit: 0, ctx: undefined, stream: undefined, socket: undefined, plays: new Map(), voices: new Map(), isOn: localStorage.getItem('sound') !== 'off' };
  const person = el('input', { id: 'phone-person', class: 'find', autocomplete: 'off', maxlength: '32', enterkeyhint: 'go' });
  const asked = el('div', { class: 'asked' }, el('label', { for: 'phone-person' }, "Who's speaking?"), person, el('p', { class: 'hint small soft' }, 'Leave it empty to go on showing as Guest and a number.'));
  const useButton = el('button', { class: 'button main', type: 'button' }, 'Use this phone');
  // A page that opened with no press hears nothing until one: Listen opens its sound and no mic (S8.7.4).
  const listenButton = el('button', { class: 'button', type: 'button' }, 'Listen');
  const soundSwitch = el('button', { id: 'phone-sound', class: 'switch', type: 'button', role: 'switch', 'aria-labelledby': 'phone-sound-label' });
  const soundRow = el('div', { class: 'phone-sound' }, el('span', { id: 'phone-sound-label' }, 'Sound'), soundSwitch);
  const holds = el('p', { class: 'holds small soft', 'aria-live': 'polite' });
  const bad = el('p', { class: 'bad small', role: 'alert' });
  // `Hosted by <name>` (S6.8.3), filled from a voice_view answer.
  const hostLine = el('p', { class: 'host small soft', translate: 'no', hidden: '' });
  // Revision 16, by the owner's ask: the phone's mic and speaker sit in a popover from a button beside Stop voice, after
  // the QR button that every page has, so the page itself stays as it is on the PC. On a phone it is a sheet at the foot.
  const bar = el('section', { class: 'phone-mic' },
    el('div', { class: 'phone-top' }, el('h2', { id: 'phone-title' }, 'This phone'), hostLine),
    asked, useButton, listenButton, holds, bad, el('p', { class: 'hint small soft' }, SAYS.provider),
    soundRow, el('p', { class: 'hint small soft' }, SAYS.oneRoom),
    el('a', { class: 'button way', href: '/brigade' }, 'Open Brigade'));
  const closeButton = el('button', { class: 'button', type: 'button' }, 'Close');
  const pop = el('div', { id: 'phone-pop', class: 'pop phone-pop', popover: '', role: 'dialog', 'aria-labelledby': 'phone-title' },
    bar, el('div', { class: 'pop-foot' }, closeButton));
  closeButton.addEventListener('click', () => pop.hidePopover());
  const isOpen = () => pop.matches(':popover-open');
  // A press on its own button closes it (GRIM-326): light dismiss closes it at pointerdown, so the click must not reopen it.
  let wasOpen = false;
  const toggle = () => {
    if (wasOpen) isOpen() && pop.hidePopover();
    else pop.togglePopover();
    wasOpen = false;
  };
  /** Opens the popover, so a reason or the next press is in sight. */
  const showPop = () => !isOpen() && pop.showPopover();
  /** The page's redraw, given by page.js with the button's `h`, so the button shows what the popover changed. */
  let redraw = () => {};
  pop.addEventListener('toggle', () => redraw());

  // The phone's sign, as a line said from a phone has it (I34), drawn at the size of the page's signs.
  const PHONE_SIGN = 'M7.5 2.5h9a1.5 1.5 0 0 1 1.5 1.5v16a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 20V4a1.5 1.5 0 0 1 1.5-1.5M10.5 18h3';

  const shown = (node, isShown) => (isShown ? node.removeAttribute('hidden') : node.setAttribute('hidden', ''));
  /** This phone's own line: its mic on, or hearing alone. It names no other device (S6.7). */
  /**
   * Whether this page's mic sends silence: its own mute, or its speaker muted, which mutes the mic too, as Discord's
   * deafen does (GRIM-327, the owner: "when we mute the speaker, we should automatically mute the mic too"). The
   * person's own mute is kept apart, so the speaker back on gives the mic back as it was.
   */
  const isMicOff = () => sound.isMuted || !sound.isOn;
  const drawHolds = () => (holds.textContent = sound.down ? '' : sound.isMine ? (sound.isMutedAtPc ? SAYS.mutedAtPc : sound.isDeaf ? SAYS.noSound : SAYS.micOn) : sound.socket ? SAYS.listening : '');
  function drawBar() {
    shown(asked, !sound.isMine && localStorage.getItem('guest') === 'yes');
    shown(useButton, !sound.isMine);
    shown(listenButton, sound.socket === undefined && !sound.down && !sound.isBusy);
    soundSwitch.setAttribute('aria-checked', String(sound.isOn));
    drawHolds();
    // The panel draws any aria-disabled as off, so the attribute is there only while a press waits.
    if (sound.isBusy) useButton.setAttribute('aria-disabled', 'true');
    else useButton.removeAttribute('aria-disabled');
    void keepAwake();
    // The window says that this phone hears, so it goes with the mic.
    if (!sound.isMine) float.close();
    redraw();
  }

  /** The mic and the speaker, as the PC's page has them too (mic-sound.js). */
  const parts = micAndSpeaker({ tells: true });

  const float = createFloat({
    changed: () => redraw(),
    toggleMic: () => {
      void ask('voice_mute', { act: isMicOff() ? 'unmute' : 'mute' });
      onBeat(true);
    },
  });
  /** The page's own look at the computer, which its timers cannot bring while it is hidden; `isNow` asks for one at once. */
  let onBeat = () => {};

  /** The silence of a mic that has just opened, or of none. */
  const NOT_SILENT = { silentFor: 0, isDeaf: false };
  function dropHeld() {
    sound.held = [];
    sound.credit = 0;
  }

  /** Lets go of this phone's mic and sound: the mic, the socket and what plays, and says why. */
  function release(why) {
    const { ctx, stream, socket } = sound;
    endRetries();
    // The phone's own mute stays as the person set it, for its next take of the mic (S8.3).
    Object.assign(sound, { ...NOT_SILENT, isMine: false, isMutedAtPc: false, ctx: undefined, stream: undefined, mic: undefined, socket: undefined });
    dropHeld();
    sound.plays.clear();
    sound.voices.clear();
    parts.close({ stream, socket, ctx });
    if (why !== undefined) bad.textContent = why;
    // A reason the mic closed is shown where its next press is.
    if (why) showPop();
    drawBar();
  }

  const tell = value => sound.socket?.readyState === WebSocket.OPEN && sound.socket.send(JSON.stringify(value));

  /** A line or another speaker's voice from the computer, by its kind byte (S8.7.3); with Sound off, nothing plays (S8.7.5). */
  function play(data) {
    if (!sound.isOn) return;
    const ctx = sound.ctx;
    parts.sound(ctx, data, { plays: sound.plays, voices: sound.voices, tell, isCurrent: () => sound.ctx === ctx });
  }

  /** How many new sockets are opening now: the computer closes a phone's socket once a new one takes its place, and that close may come first. */
  let replacing = 0;

  /**
   * Opens a socket at `path` with a new ticket, `/socket` for the mic or `/listen` to hear alone, and answers it open.
   * With `same`, only into the room and voice of that mark.
   */
  async function open(path, same) {
    replacing++;
    try {
      return await openNow(path, same);
    } finally {
      replacing--;
    }
  }

  async function openNow(path, same) {
    const { leaves } = sound;
    const { status, used, given: { ticket, mark } } = await post('/ticket', {});
    if (status === 401) refused(used);
    // A late socket would take the place of the one the person came back with.
    if (sound.leaves !== leaves) throw new Error('left');
    if (typeof ticket !== 'string') throw new Error('ticket');
    if (same !== undefined && mark !== same) throw new Error('moved');
    // The ticket goes as the socket's protocol, never in its address (S6.3).
    const socket = new WebSocket(`wss://${location.host}${path}`, [ticket]);
    socket.binaryType = 'arraybuffer';
    try {
      await new Promise((done, failed) => {
        socket.onopen = done;
        socket.onerror = failed;
        socket.onclose = failed;
      });
    } catch (problem) {
      socket.onclose = null;
      socket.close();
      throw problem;
    }
    socket.onmessage = event => heard(event, socket);
    socket.onerror = null;
    // A close while a new socket opens is the computer making room for it; any other is a line lost.
    socket.onclose = () => replacing === 0 && sound.socket === socket && lose();
    sound.mark = mark;
    return socket;
  }

  /** Puts `socket` in place of the one before, which closes with no word: the computer takes the new one in its place. */
  function swap(socket) {
    const old = sound.socket;
    endRetries();
    sound.socket = socket;
    if (old && old !== socket) {
      old.onclose = null;
      old.close();
    }
  }

  // --- a lost line comes back by itself, into the same room and the same voice alone ---

  /** Stops trying: the line is back, or the phone lets go of its sound. */
  function endRetries() {
    clearTimeout(sound.down?.timer);
    clearTimeout(sound.down?.patience);
    sound.down = undefined;
  }

  /** The socket closed and nobody here ended it. The mic stays open in the same stream; what it hears now goes nowhere. */
  function lose(since = Date.now(), tries = 0) {
    Object.assign(sound, { socket: undefined, isMutedAtPc: false });
    dropHeld();
    sound.voices.clear();
    const down = sound.down = { since, tries };
    down.patience = setTimeout(closeMic, since + MIC_WAIT_MS - Date.now());
    later(down);
    bad.textContent = sound.isMine ? SAYS.reconnectingOpen : SAYS.reconnecting;
    showPop();
    drawBar();
  }

  function later(down) {
    clearTimeout(down.timer);
    down.timer = setTimeout(() => void retry(), RETRY_MS[Math.min(down.tries++, RETRY_MS.length - 1)]);
  }

  /** Two minutes with no line: the mic closes, and talking again takes a press; the screen may sleep again. */
  function closeMic() {
    if (sound.down) {
      sound.down.isLong = true;
      bad.textContent = SAYS.reconnecting;
    }
    sound.stream?.getTracks().forEach(track => track.stop());
    Object.assign(sound, { ...NOT_SILENT, isMine: false, stream: undefined, mic: undefined });
    dropHeld();
    drawBar();
  }

  function retry() {
    const down = sound.down;
    if (!down || down.trying) return;
    // The page is busy with a press or a take: the try after this one is still due.
    if (sound.isBusy) return later(down);
    clearTimeout(down.timer);
    // A page that slept runs its timers late, so the time is read here too.
    if (Date.now() - down.since >= MIC_WAIT_MS) closeMic();
    down.trying = reopen(down).finally(() => (down.trying = undefined));
  }

  async function reopen(down) {
    const { leaves } = sound;
    let socket;
    try {
      socket = await open(sound.isMine ? '/socket' : '/listen', sound.mark);
    } catch (problem) {
      if (sound.down !== down) return;
      // Another room or voice than before: nothing comes back without a press.
      if (problem.message === 'moved') return release(SAYS.lost);
      return later(down);
    }
    if (sound.down !== down) return void (socket.onclose = null, socket.close());
    swap(socket);
    bad.textContent = '';
    if (!sound.isMine) return drawBar();
    if (sound.mic) sendUp(sound.mic, socket);
    // A mic that still gives nothing is not taken again: its first sound does that.
    if (sound.isDeaf && sound.silentFor > 0) return drawBar();
    await takeAgain(socket, down);
  }

  /** Asks the computer to hear this phone's open mic again, on `socket`. With no answer the line counts as lost, since `since` and after `tries`. */
  async function takeAgain(socket, { since, tries } = {}) {
    const { leaves } = sound;
    sound.isBusy = true;
    drawBar();
    const name = localStorage.getItem('guest') === 'yes' ? person.value.trim() : '';
    const taken = await ask('phone_take', name ? { person: name } : {});
    if (sound.leaves !== leaves) return;
    sound.isBusy = false;
    sound.takes++;
    // Lost again or let go meanwhile: that has its own way on.
    if (sound.socket !== socket) return;
    if (taken?.refused === SAYS.talking) return void hearOn(SAYS.talking);
    if (typeof taken?.refused === 'string') return release(taken.refused);
    // The take got no answer: the line is not back yet, and its two minutes go on.
    if (taken?.data === undefined) {
      socket.onclose = null;
      socket.close();
      return lose(since, tries);
    }
    if (sound.isDeaf) sound.held.unshift(...leadIn());
    sound.isDeaf = false;
    drawBar();
  }

  /** Back in front, or back online: what waits goes at once, and what hangs on the old line is sent again. */
  function wake() {
    if (sound.down || slowAt > 0) {
      for (const call of out) {
        call.isCut = true;
        call.abort();
      }
    }
    slowAt = 0;
    for (const end of [...paused]) end();
    retry();
    void keepAwake();
  }
  addEventListener('online', wake);
  document.addEventListener('visibilitychange', () => !document.hidden && wake());

  // --- the screen stays on while the phone is in the room and its page is in front ---

  let lock;
  let isLocking = false;
  async function keepAwake() {
    // With no line for two minutes the phone is not in the room.
    if (!sound.ctx || document.hidden || sound.down?.isLong) {
      lock?.release().catch(() => {});
      lock = undefined;
      return;
    }
    if (isLocking || (lock && !lock.released) || !navigator.wakeLock) return;
    isLocking = true;
    try {
      lock = await navigator.wakeLock.request('screen');
    } catch {}
    isLocking = false;
    // Let go meanwhile.
    if (lock && !sound.ctx) void keepAwake();
  }

  /**
   * The mic closes and the phone goes on hearing on `/listen` in the same sound, with no new press (S8.7.4): after the
   * cap refused it, or the computer stopped hearing it. `why` is said; with no sound left, all of it goes.
   */
  async function hearOn(why) {
    const { ctx, stream } = sound;
    stream?.getTracks().forEach(track => track.stop());
    Object.assign(sound, { ...NOT_SILENT, isMine: false, isMutedAtPc: false, stream: undefined });
    dropHeld();
    bad.textContent = why;
    showPop();
    drawBar();
    if (!ctx) return;
    try {
      // Into the same room and voice alone, as a lost line comes back.
      const socket = await open('/listen', sound.mark);
      if (sound.ctx !== ctx) return void (socket.onclose = null, socket.close());
      swap(socket);
    } catch {
      if (sound.ctx === ctx) release(why);
    }
    drawBar();
  }

  /** **Listen** (S8.7.4): the page's sound, made in the press, and a `/listen` socket; no mic. */
  async function listen() {
    if (sound.isBusy || sound.socket) return;
    const { leaves } = sound;
    sound.isBusy = true;
    bad.textContent = '';
    drawBar();
    const ctx = new AudioContext();
    try {
      const socket = await open('/listen');
      if (sound.leaves !== leaves) return parts.close({ socket, ctx });
      Object.assign(sound, { ctx });
      keep(ctx);
      swap(socket);
    } catch {
      ctx.close().catch(() => {});
      if (sound.leaves !== leaves) return;
      bad.textContent = SAYS.lost;
    }
    sound.isBusy = false;
    drawBar();
  }

  function heard({ data }, socket) {
    if (data instanceof ArrayBuffer) return play(data);
    let said;
    try {
      said = JSON.parse(data);
    } catch {
      return;
    }
    if (Number.isInteger(said?.stop)) parts.stopLine(sound.plays, said.stop);
    if (Number.isInteger(said?.level)) parts.levelLine(sound.plays, said.level, said.db, said.ms);
    if (said?.ended === true) release(SAYS.ended);
    // Another page of this phone took its socket: this one does not take it back.
    if (said?.replaced === true && replacing === 0 && sound.socket === socket) release(SAYS.lost);
    if (said?.dropped === true && sound.isMine && !sound.isDeaf) void hearOn(SAYS.dropped);
    // The person's mute at the PC holds over this phone, or no longer does (S8.3).
    if (typeof said?.mutedAtPc === 'boolean' && sound.isMine) {
      sound.isMutedAtPc = said.mutedAtPc;
      drawBar();
    }
  }

  /** Sends the mic's frames from the worklet `mic` up `socket`. While muted here the phone sends silence, so the computer knows it is still there (S8.3). */
  function sendUp(mic, socket) {
    mic.port.onmessage = ({ data }) => {
      if (typeof data === 'string') return told(data);
      // What it hears with no line goes nowhere (C86).
      if (sound.down || socket?.readyState !== WebSocket.OPEN) return;
      const frame = isMicOff() ? new ArrayBuffer(data.byteLength) : data;
      if (!sound.isDeaf) {
        sound.held.push(frame);
        pour(socket);
      // From the first sound on it is kept, until the computer hears this phone again.
      } else if (sound.silentFor === 0 && sound.held.length < MAX_HELD) sound.held.push(frame);
    };
  }

  /** Sends what waits, oldest first, as one frame of the mic comes: that one alone, or a little more while there is something to catch up on. */
  function pour(socket) {
    const now = Date.now();
    sound.sentAt = sound.sentAt.filter(at => Math.abs(now - at) < 1000);
    sound.credit = Math.min(sound.credit + CATCH_UP, 2);
    while (sound.held.length > 0 && sound.credit >= 1 && sound.sentAt.length < MAX_SENT) {
      socket.send(sound.held.shift());
      sound.sentAt.push(now);
      sound.credit--;
    }
    if (sound.held.length === 0) sound.credit = 0;
  }

  /** The worklet's words (worklet.js). */
  function told(what) {
    if (what === 'beat') {
      float.beat();
      return onBeat();
    }
    if (what === 'sound') {
      sound.silentFor = 0;
      return void hearAgain();
    }
    sound.silentFor++;
    if (document.hidden && sound.silentFor >= (float.isOpen() ? SILENT_FLOATING_S : SILENT_S)) goDeaf();
  }

  /** The call that tells the computer that this phone hears nothing: a take goes only after it. */
  let deafTold;
  /** The mic gives nothing: the computer is told, so this phone does not stand as listening. The stream and the socket stay, and lines go on playing. */
  function goDeaf() {
    // What was said before the silence goes up first.
    if (sound.isDeaf || !sound.isMine || sound.isBusy || sound.down || sound.held.length > 0) return;
    sound.isDeaf = true;
    dropHeld();
    deafTold = ask('phone_leave', {});
    drawBar();
  }
  async function hearAgain() {
    // With the line down, the take that comes with the next line does it.
    if (!sound.isDeaf || sound.isBusy || sound.down) return;
    const { socket } = sound;
    await deafTold;
    if (sound.isDeaf && !sound.isBusy && !sound.down && sound.socket === socket) await takeAgain(socket);
  }
  /** Whether the mic has given nothing for all but the whole of the wait that ends now, with the page in front. */
  const isStillSilent = () => !document.hidden && sound.isMine && sound.silentFor * 1000 >= FRONT_MS - 1000;
  /** Back in front and still nothing: the mic is opened again, with no press, and where that fails the page says what to press. */
  async function openAgain() {
    if (!isStillSilent()) return;
    const { ctx, stream: old } = sound;
    const isSame = () => sound.isMine && sound.ctx === ctx && sound.stream === old;
    let stream;
    try {
      stream = await parts.askMic();
      const mic = await parts.hear(ctx, stream);
      if (!isSame()) return void stream.getTracks().forEach(track => track.stop());
      sound.mic.port.onmessage = null;
      old.getTracks().forEach(track => track.stop());
      Object.assign(sound, { stream, mic });
      sendUp(mic, sound.socket);
      // The new mic gives nothing either: the page says so, with what to do.
      setTimeout(() => isStillSilent() && goDeaf(), FRONT_MS);
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      if (isSame()) void hearOn(SAYS.mic);
    }
  }
  let openingAgain; // the wait for sound since the page came back in front
  document.addEventListener('visibilitychange', () => {
    clearTimeout(openingAgain);
    if (!document.hidden) openingAgain = setTimeout(openAgain, FRONT_MS);
    // Only the silence while it is away counts.
    else if (!sound.isDeaf) sound.silentFor = 0;
  });

  /** Repairs this phone's sound when it stops under it (mic-sound.js), with its mic while this phone holds one. */
  const { keep } = parts.keeper(sound, {
    hasMic: () => sound.isMine,
    // With the line down its frames go nowhere, but its first sound is still heard here.
    send: mic => sendUp(mic, sound.socket),
    mended() {
      bad.textContent = SAYS.mended;
      drawBar();
    },
    lost: () => release(SAYS.soundLost),
  });

  /**
   * **Use this phone**, or **Join** (S8.1): the mic opens here, at that press only, with the browser's echo canceller and
   * noise suppression. `made` is the sound Join made in its own press, and `given` the name a phone that left came back with.
   */
  async function use(made, given) {
    if (sound.isBusy || sound.isMine) return void made?.close().catch(() => {});
    const { leaves } = sound;
    sound.isBusy = true;
    bad.textContent = '';
    drawBar();
    // Made in the press, so the browser lets it play; a phone that listens already keeps its sound (S8.7.4).
    if (made && sound.ctx) void made.close().catch(() => {});
    const ctx = sound.ctx ?? made ?? new AudioContext();
    const isListening = sound.ctx === ctx;
    let stream;
    let socket;
    try {
      // A try that is under way ends first, or its socket would take this press's place.
      clearTimeout(sound.down?.timer);
      await sound.down?.trying;
      stream = await parts.askMic();
      if (sound.leaves !== leaves) throw new Error('left');
      sound.opening = stream;
      const mic = await parts.hear(ctx, stream);
      if (sound.leaves !== leaves) throw new Error('left');
      socket = await open('/socket');
      if (sound.leaves !== leaves) throw new Error('left');
      Object.assign(sound, { ...NOT_SILENT, ctx, stream, mic, opening: undefined });
      keep(ctx);
      swap(socket);
      sendUp(mic, socket);
    } catch {
      if (sound.leaves !== leaves) return parts.close({ stream, socket, ctx });
      sound.isBusy = false;
      // A phone that was listening goes on listening; one that was not lets go of what it opened.
      if (isListening && (sound.socket?.readyState === WebSocket.OPEN || sound.down)) {
        if (sound.down) later(sound.down);
        stream?.getTracks().forEach(track => track.stop());
        bad.textContent = stream ? SAYS.lost : SAYS.mic;
        showPop();
        return drawBar();
      }
      parts.close({ stream, socket, ctx });
      return release(stream ? SAYS.lost : SAYS.mic);
    }
    const name = given || (localStorage.getItem('guest') === 'yes' ? person.value.trim() : '');
    const taken = await ask('phone_take', name ? { person: name } : {});
    if (sound.leaves !== leaves) return;
    sound.isBusy = false;
    // Six phones talking already: this one goes on hearing, with no new press (S8.3, S8.7.4).
    if (taken?.refused === SAYS.talking) return void hearOn(SAYS.talking);
    if (taken?.data === undefined) return release(typeof taken?.refused === 'string' ? taken.refused : SAYS.lost);
    if (taken.data.isGuest === false) localStorage.removeItem('guest');
    sound.isMine = true;
    drawBar();
  }

  /** Out of the room at once, whatever the line does: nothing of this phone's mic, sound or popover is left open. */
  function letGo() {
    sound.leaves++;
    sound.isBusy = false;
    sound.opening?.getTracks().forEach(track => track.stop());
    sound.opening = undefined;
    release('');
    if (isOpen()) pop.hidePopover();
  }

  /** The door: back to the choice of a name. The phone stays joined. */
  async function leave() {
    // With no line there is nothing to tell: the computer let go of the mic as the line closed, and a late word would end the next take.
    if (sound.socket) void ask('phone_leave', {});
    letGo();
    const { ctx, name } = await join();
    void use(ctx, name);
  }

  useButton.addEventListener('click', () => void use());
  listenButton.addEventListener('click', () => void listen());
  // Sound off plays nothing here, lines or voices, and asks nothing of the computer (S8.7.5).
  // The page's Mute the voice is this switch too (GRIM-327): it mutes this device's speaker, never the voice for everyone.
  function setSound(isOn) {
    sound.isOn = isOn;
    if (sound.isOn) localStorage.removeItem('sound');
    else {
      localStorage.setItem('sound', 'off');
      for (const line of [...sound.plays.keys()]) parts.stopLine(sound.plays, line);
    }
    drawBar();
  }
  soundSwitch.addEventListener('click', () => setSound(!sound.isOn));

  /** A view of the page, as this phone has it: its own mute, never the computer's (S8.3), and whether its own mic is open (S6.7). */
  function seen(given, takes) {
    const mic = given?.data?.phoneMic;
    // The computer no longer hears this phone's mic: it goes on hearing, as after a drop.
    // A look asked before the mic was taken again says nothing of it.
    if (mic && mic.isMine === false && sound.isMine && !sound.isBusy && !sound.down && !sound.isDeaf && takes === sound.takes) void hearOn(SAYS.dropped);
    if (mic?.isMine === true && sound.isMine) sound.isMutedAtPc = mic.isMutedAtPc === true;
    drawHolds();
    const word = given?.data?.mic?.word;
    if (word !== undefined && (isMicOff() || word === 'muted')) given.data.mic = { ...given.data.mic, word: isMicOff() ? 'muted' : 'listening' };
    // The voice shown is this device's speaker, not the computer's voice (GRIM-327).
    if (given?.data?.mic) given.data.mic = { ...given.data.mic, voice: sound.isOn ? 'on' : 'muted' };
    return given;
  }

  // A phone that has just joined takes the mic at once (S8.1); one that joined before presses Use this phone.
  opened.then(joined => {
    document.body.append(pop);
    drawBar();
    if (joined) void use(joined.ctx);
    // One that joined before opens on its press, Use this phone, in sight.
    else showPop();
  });

  // --- whose session it is (S6.8.3) ---

  /** Shows `Hosted by <name>` at the top of the bar, from a voice_view answer's host. */
  function showHost(host) {
    if (typeof host !== 'string' || !(host === 'the owner' || NAME.test(host))) return;
    hostLine.textContent = `Hosted by ${host}`;
    shown(hostLine, true);
  }

  /** Whether the computer answered last that its room is off. */
  let isRoomOff = false;

  async function ask(tool, inputs) {
    const isLook = tool === 'voice_view' || tool === 'voice_next';
    if (key === undefined) {
      if (!isLook) return {};
      await joining;
    }
    // A phone's mute is its own: it sends silence while it holds the mic, and the computer's mic is not touched (S8.3).
    if (tool === 'voice_mute' && (inputs?.act === 'mute' || inputs?.act === 'unmute')) {
      sound.isMuted = inputs.act === 'mute';
      // Unmuting the mic while the speaker is muted turns the speaker back on too, as Discord does: else the mic would stay off.
      if (inputs.act === 'unmute' && !sound.isOn) setSound(true);
      drawBar(); // The look that follows may take long, or never come.
      return { data: {} };
    }
    // Its Mute the voice is its own speaker, as **Sound** is (GRIM-327, the owner: "It's supposed to mute the speaker, not you").
    if (tool === 'voice_mute' && (inputs?.act === 'mute-voice' || inputs?.act === 'unmute-voice')) {
      setSound(inputs.act === 'unmute-voice');
      return { data: {} };
    }
    // A lost network never ends the page: its looks only come further apart.
    if (slowAt > 0 && isLook) await pause();
    try {
      const takes = sound.takes;
      const { status, used, given } = await post('/call', { tool, inputs });
      slowAt = 0;
      isRoomOff = status === 403;
      if (tool === 'voice_view') showHost(given?.data?.host);
      if (status !== 401) return tool === 'voice_view' ? seen(given, takes) : given;
      refused(used);
      return isLook ? ask(tool, inputs) : {};
    } catch {
      isRoomOff = false;
      slowAt ||= Date.now() + SLOW_MS;
      return {};
    }
  }

  document.body.classList.toggle('touch', matchMedia('(pointer: coarse)').matches);

  return {
    isDocked: () => true,
    onDocked: async then => then(),
    onOpened: () => {},
    call: async (tool, inputs) => {
      await opened;
      return ask(tool, inputs);
    },
    canSend: () => false,
    /** What the page says while no view comes: a title, and what goes on. */
    noView: () => (isRoomOff
      ? { title: 'The room is off', says: 'The room is off. Once it is on again at the computer or over Remote Control, this page goes on.' }
      : { title: 'The computer does not answer', says: 'The computer does not answer. The page keeps trying.' }),
    /** The page draws the door beside its Stop (revision 16): this phone's mic and sound leave the room, and voice goes on. It is never off: a person whose line is lost can leave too. */
    hasDoor: true,
    leaveRoom: () => void leave(),
    /**
     * The button beside Stop voice that opens this phone's popover (revision 16), drawn by page.js with its own `h`; `render`
     * redraws the page. It is lit while this phone holds the mic.
     */
    button: (h, render) => {
      redraw = render;
      return h('button', {
        key: 'phone', id: 'phone-button', type: 'button', class: `button icon-button share${sound.isMine ? ' live' : ''}`,
        'aria-label': 'This phone', 'aria-haspopup': 'dialog', 'aria-expanded': String(isOpen()), 'aria-controls': 'phone-pop', onpointerdown: () => { wasOpen = isOpen(); }, onclick: toggle,
      },
      h('svg', { key: 'sign', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, h('path', { d: PHONE_SIGN })),
      h('span', { key: 'tip', class: 'tip', 'aria-hidden': 'true' }, 'This phone'));
    },
    /** Why the room does not hear this phone's mic: none is open, its own mute, the line is down, or the computer is muted. Undefined while it hears it. */
    ownMic: () => (!sound.isMine ? 'off' : isMicOff() ? 'muted' : sound.down ? 'no line' : sound.isMutedAtPc ? 'unheard' : undefined),
    /** The mic's button while no mic is open: the sheet, which says why and has Use this phone. */
    openMic: showPop,
    /** Whether the mic is open and gives nothing but zeros, so the page's word says so and not Listening. */
    isDeaf: () => sound.isDeaf,
    /** The creature over other apps, while this phone holds the mic and where the browser can: its row in Wisp settings, and what the page says when the window did not open. */
    float: {
      is: () => (sound.isMine ? float.is() : undefined),
      row: (h, name, pressed) => sound.isMine && float.row(h, name, pressed),
      failure: h => sound.isMine && float.failure(h),
    },
    /** What the window shows: the page's own reading, but for a line that is down. */
    showFloating: reading => {
      float.show(sound.down ? { ...reading, word: 'Reconnecting' } : reading);
      float.setMic(!isMicOff());
    },
    isFloating: () => float.isOpen(),
    onBeat: then => (onBeat = then),
    isLink: () => false,
    /**
     * How the creature looks for the page's word (GRIM-327, the owner: "when I mute the speaker, I cannot hear you or
     * anyone else, so I think it's valid to go into sleeping mode"): asleep, as muted, while this device's speaker is
     * muted, and awake while only its mic is.
     */
    look: word => (!sound.isOn ? 'muted' : word === 'muted' ? 'listening' : word),
    opened,
    leave: () => {},
  };
}
