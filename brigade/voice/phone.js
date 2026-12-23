// The Incantation page's way out on a phone (docs/spec/incantation/03-modules.md):
// the same connectHost() shape as ../panel/browser.js, for a page that the phone listener serves. Before
// the page can call, the person joins with their name, the phone's and the join code, which the QR
// code's link carries after '#' or the person types. Join gives two halves of a
// key: the listener keeps one in a cookie the page cannot read, and the page keeps the other in its
// localStorage and sends it as a header. What differs from the page on the PC:
//   voice_start                 is not sent: a phone cannot start voice (S7.6).
//   opened                      waits until the person has joined.
//   canShare                    is false: a phone's page has no QR button (S4.1).
//   voice_mute mute and unmute  this phone's own mute, never the computer's: it sends silence while it holds the mic (S8.3).
//   voice_mute mute-voice       this phone's own speaker, its Sound switch, never the computer's voice (S8.3, GRIM-327).
// It also brings the phone's mic and speaker (S8): **Join**, and later **Use this phone**, opens the mic, at that press only,
// sends 16 kHz samples from /worklet.js on one WebSocket, and plays the lines the computer sends back.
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
  const words = {
    end: { title: 'This phone is no longer joined.', says: ['Join again to go on.'] },
  };

  let key = localStorage.getItem('key') ?? undefined;
  // The part after '#' goes in no request and no Referer; it is taken off the address at once, so the
  // code stays in no bookmark or history entry made after this.
  const linked = /^#join=([A-Za-z0-9-]{8,9})$/.exec(location.hash)?.[1];
  const once = /^#once=([A-Za-z0-9_-]{22})$/.exec(location.hash)?.[1];
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  // A second link tapped in the same tab changes only this part, which loads nothing by itself.
  addEventListener('hashchange', () => /^#(join|once)=/.test(location.hash) && location.reload());
  // --- the page's calls: two at a time, the long call and one other: the computer takes three connections from one phone, and a sound socket that opens is the third ---

  let running = 0;
  /** The calls that wait for their turn: a press first, then the long call, then a look. */
  const waiting = [[], [], []];
  const rank = body => (body.tool === 'voice_view' ? 2 : body.tool === 'voice_next' ? 1 : 0);

  /** The calls that are out, so that back online they need not be waited for. */
  const out = new Set();

  async function send(path, body) {
    const call = new AbortController();
    const late = setTimeout(() => call.abort(), PATIENCE);
    out.add(call);
    try {
      const answer = await fetch(path, {
        method: 'POST', body: JSON.stringify(body), credentials: 'same-origin', signal: call.signal,
        headers: { 'Content-Type': 'application/json', ...(key === undefined ? {} : { [HEADER]: key }) },
      });
      return { status: answer.status, given: answer.ok ? await answer.json() : {} };
    } catch (problem) {
      // One cut short to go again is as one that never reached the computer.
      throw call.isCut ? new TypeError('cut') : problem;
    } finally {
      clearTimeout(late);
      out.delete(call);
    }
  }

  async function post(path, body) {
    if (running < MAX_CALLS) running++;
    else await new Promise(go => waiting[rank(body)].push(go));
    try {
      return await send(path, body).catch(problem => {
        // One that never reached the computer is tried once more. A join is not: it would join twice.
        if (path === '/join' || problem.name === 'TimeoutError' || problem.name === 'AbortError') throw problem;
        return send(path, body);
      });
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

  /**
   * Draws Join over the page, and settles once the person has joined, with the sound made in the press of Join. A phone that
   * left keeps its key, so it is asked for a name alone, and the name given goes with its next take of the mic.
   */
  function join() {
    const isBack = key !== undefined;
    return new Promise(done => {
      const person = el('input', { id: 'join-person', class: 'find', autocomplete: 'off', maxlength: '32', enterkeyhint: 'next' });
      const phone = el('input', { id: 'join-phone', class: 'find', autocomplete: 'off', maxlength: '32', enterkeyhint: 'go' });
      const code = el('input', { id: 'join-code', class: 'find', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: '9', enterkeyhint: 'go' });
      const codePart = el('div', linked || once ? { hidden: '' } : {}, el('label', { for: 'join-code' }, 'The code on the computer'), code);
      const said = el('p', { class: 'bad', role: 'alert' });
      const button = el('button', { class: 'button main', type: 'submit' }, 'Join');
      const form = el('form', { class: 'join start', 'aria-labelledby': 'join-title' },
        el('h2', { id: 'join-title' }, 'Join this voice session'),
        el('p', {}, 'Your words go to the chat on the computer, with your name. Everyone in the session hears what it says.'),
        el('label', { for: 'join-person' }, 'Your name'), person,
        el('p', { class: 'hint small soft' }, isBack ? 'Leave it empty to keep the name you have.' : 'Leave it empty to join as a guest.'),
        ...(isBack ? [] : [el('label', { for: 'join-phone' }, "This phone's name"), phone, codePart]), said, button);
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const proof = codePart.getAttribute('hidden') === null ? { code: code.value.trim() } : once === undefined ? { code: linked } : { once };
        const names = { person: person.value.trim(), phone: phone.value.trim(), ...proof };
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
            // A guest is asked who is speaking at Use this phone (S6.1).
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
      document.getElementById('page').before(form);
      person.focus();
    });
  }

  const opened = key === undefined ? join() : linked === undefined && once === undefined ? Promise.resolve() : rejoin();

  /** A link opened on a phone that still holds a key: where the computer forgot that key, Join shows with this link. */
  async function rejoin() {
    const { status } = await post('/call', { tool: 'voice_view', inputs: {} }).catch(() => ({}));
    if (status !== 401) return;
    forget();
    return join();
  }

  // --- The phone's mic and speaker (S8) ---

  // `lost`, `voiceOff` and `talking` are copies of PHONE_SAYS.noSocket, PHONE_SAYS.voiceOff and PHONE_SAYS.talking in brigade/service/words.ts: keep them the same.
  const SAYS = {
    provider: "What you say here, with your name and this phone's name, goes into the chat on the computer, which sends it to its AI provider.",
    mic: 'This phone could not open its mic. Allow the mic for this page, then press Use this phone again.',
    lost: 'This phone lost its line to the computer. Press Use this phone again.',
    reconnecting: 'Reconnecting…',
    reconnectingOpen: "Reconnecting… This phone's mic is still open.",
    voiceOff: 'Voice is off. Start it in a chat at the computer.',
    talking: 'Six phones are talking already. Wait for one to close its mic, or press Listen.',
    ended: 'Voice ended at the PC.',
    mutedAtPc: 'The computer is muted, so nobody hears this phone. Unmute at the computer to be heard.',
    dropped: 'The computer stopped hearing this phone for 5 seconds. Press Use this phone again.',
    micOn: "This phone's mic is on.",
    listening: 'This phone hears the room. Press Use this phone to talk.',
    oneRoom: 'In the same room as another device? Turn Sound off on one of them.',
    failed: 'The computer did not answer. Try again.',
    mended: "This phone's sound stopped, so it started it again.",
    soundLost: "This phone's sound stopped again. Press Use this phone to try again.",
  };
  /**
   * This phone's sound: `isMine` while its mic is open, the audio graph, the socket (`/socket` with the mic, `/listen`
   * without it), its own mute, the lines and voices playing, and its **Sound** switch, kept in localStorage (S8.7.5).
   * `leaves` counts the times the person left, so that a press still under way then brings nothing back, and `opening` is
   * the mic such a press has opened, which goes off as the person leaves.
   */
  const sound = { takes: 0, leaves: 0, down: undefined, mark: undefined, mic: undefined, isMine: false, isMuted: false, isMutedAtPc: false, isBusy: false, ctx: undefined, stream: undefined, socket: undefined, plays: new Map(), voices: new Map(), isOn: localStorage.getItem('sound') !== 'off' };
  const person = el('input', { id: 'phone-person', class: 'find', autocomplete: 'off', maxlength: '32', enterkeyhint: 'go' });
  const asked = el('div', { class: 'asked' }, el('label', { for: 'phone-person' }, "Who's speaking?"), person, el('p', { class: 'hint small soft' }, 'Leave it empty to stay a guest.'));
  const useButton = el('button', { class: 'button main', type: 'button' }, 'Use this phone');
  // A page that opened with no press hears nothing until one: Listen opens its sound and no mic (S8.7.4).
  const listenButton = el('button', { class: 'button', type: 'button' }, 'Listen');
  const soundSwitch = el('button', { id: 'phone-sound', class: 'switch', type: 'button', role: 'switch', 'aria-labelledby': 'phone-sound-label' });
  const soundRow = el('div', { class: 'phone-sound' }, el('span', { id: 'phone-sound-label' }, 'Sound'), soundSwitch);
  const holds = el('p', { class: 'holds small soft', 'aria-live': 'polite' });
  const bad = el('p', { class: 'bad small', role: 'alert' });
  const shareButton = el('button', { class: 'text-button share', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'phone-share' }, 'Share this room');
  const sharing = el('div', { id: 'phone-share', class: 'phone-share', hidden: '' });
  // `Hosted by <name>` (S6.8.3), filled from a voice_view answer.
  const hostLine = el('p', { class: 'host small soft', translate: 'no', hidden: '' });
  // Revision 16, by the owner's ask: the phone's mic and sharing sit in a popover from a button beside Stop voice, where
  // the PC's page has its QR button, so the page itself stays as it is on the PC. On a phone it is a sheet at the foot.
  const bar = el('section', { class: 'phone-mic' },
    el('div', { class: 'phone-top' }, el('h2', { id: 'phone-title' }, 'This phone'), hostLine),
    asked, useButton, listenButton, holds, bad, el('p', { class: 'hint small soft' }, SAYS.provider),
    soundRow, el('p', { class: 'hint small soft' }, SAYS.oneRoom),
    el('div', { class: 'phone-share-row' }, shareButton), sharing);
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
  const drawHolds = () => (holds.textContent = sound.down ? '' : sound.isMine ? (sound.isMutedAtPc ? SAYS.mutedAtPc : SAYS.micOn) : sound.socket ? SAYS.listening : '');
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
    redraw();
  }

  /** The mic and the speaker, as the PC's page has them too (mic-sound.js). */
  const parts = micAndSpeaker();

  /** Lets go of this phone's mic and sound: the mic, the socket and what plays, and says why. */
  function release(why) {
    const { ctx, stream, socket } = sound;
    endRetries();
    // The phone's own mute stays as the person set it, for its next take of the mic (S8.3).
    Object.assign(sound, { isMine: false, isMutedAtPc: false, ctx: undefined, stream: undefined, mic: undefined, socket: undefined });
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
    const { status, given: { ticket, mark } } = await post('/ticket', {});
    // A late socket would take the place of the one the person came back with.
    if (sound.leaves !== leaves) throw new Error('left');
    if (status === 401) {
      forget();
      throw new Error('unjoined');
    }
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
    Object.assign(sound, { isMine: false, stream: undefined, mic: undefined });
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
      // Another room or voice than before, or a phone that is put out: nothing comes back without a press.
      if (problem.message === 'moved') return release(SAYS.lost);
      if (problem.message === 'unjoined') return release('');
      return later(down);
    }
    if (sound.down !== down) return void (socket.onclose = null, socket.close());
    swap(socket);
    bad.textContent = '';
    if (!sound.isMine) return drawBar();
    sound.isBusy = true;
    if (sound.mic) sendUp(sound.mic, socket);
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
      return lose(down.since, down.tries);
    }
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
    Object.assign(sound, { isMine: false, isMutedAtPc: false, stream: undefined });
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
    if (said?.dropped === true && sound.isMine) void hearOn(SAYS.dropped);
    // The person's mute at the PC holds over this phone, or no longer does (S8.3).
    if (typeof said?.mutedAtPc === 'boolean' && sound.isMine) {
      sound.isMutedAtPc = said.mutedAtPc;
      drawBar();
    }
  }

  /** Sends the mic's frames from the worklet `mic` up `socket`. While muted here the phone sends silence, so the computer knows it is still there (S8.3). */
  function sendUp(mic, socket) {
    mic.port.onmessage = ({ data }) => socket.readyState === WebSocket.OPEN && socket.send(isMicOff() ? new ArrayBuffer(data.byteLength) : data);
  }

  /** The least time between two mends of this phone's sound: one that fails again sooner is let go. */
  const MEND_GAP_MS = 10_000;
  let mendedAt = -Infinity;
  let isMending = false;

  /**
   * Watches `ctx`, this phone's sound (GRIM-327). On a Pixel the audio device failed under it: the browser said so, the
   * sound stopped, the worklet posted no frame, and after 5 seconds the computer stopped hearing a phone that still said
   * its mic was on. Any error, or a pause the page did not make, mends it.
   */
  function keep(ctx) {
    ctx.onerror = () => void mend(ctx);
    ctx.onstatechange = () => ctx.state !== 'running' && ctx.state !== 'closed' && void mend(ctx);
  }

  /**
   * Mends this phone's sound: `ctx` is resumed, and one that will not run is made again, with the mic opened again in it
   * while this phone holds the mic. The socket stays, so the computer goes on hearing it under the same take. A sound
   * that fails again within MEND_GAP_MS is let go, and the page says to press again.
   */
  async function mend(ctx) {
    if (sound.ctx !== ctx || isMending) return;
    isMending = true;
    try {
      await ctx.resume().catch(() => {});
      if (sound.ctx !== ctx || ctx.state === 'running') return;
      if (Date.now() - mendedAt < MEND_GAP_MS) return void release(SAYS.soundLost);
      mendedAt = Date.now();
      const { isMine, socket, stream } = sound;
      sound.mic = undefined;
      stream?.getTracks().forEach(track => track.stop());
      ctx.onerror = ctx.onstatechange = null;
      ctx.close().catch(() => {});
      sound.plays.clear();
      sound.voices.clear();
      const made = new AudioContext();
      Object.assign(sound, { ctx: made, stream: undefined });
      keep(made);
      if (isMine) {
        const again = await parts.askMic();
        const mic = await parts.hear(made, again);
        // Dropped, let go or moved to /listen meanwhile: the mic it opened goes, and sends up nothing.
        // With the line down the mic waits for the next socket.
        if (sound.ctx !== made || !sound.isMine) return void again.getTracks().forEach(track => track.stop());
        Object.assign(sound, { stream: again, mic });
        if (sound.socket?.readyState === WebSocket.OPEN) sendUp(mic, sound.socket);
      }
      bad.textContent = SAYS.mended;
      drawBar();
    } catch {
      release(SAYS.soundLost);
    } finally {
      isMending = false;
    }
  }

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
      Object.assign(sound, { ctx, stream, mic, opening: undefined });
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

  /** The door: out of the room at once, whatever the line does, and back to the choice of a name. The phone stays joined. */
  async function leave() {
    sound.leaves++;
    sound.isBusy = false;
    sound.opening?.getTracks().forEach(track => track.stop());
    sound.opening = undefined;
    // With no line there is nothing to tell: the computer let go of the mic as the line closed, and a late word would end the next take.
    if (sound.socket) void ask('phone_leave', {});
    release('');
    if (isOpen()) pop.hidePopover();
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

  // --- sharing the room (S6.1): the QR code and the code, as the PC's popup shows them ---

  const SVG = 'http://www.w3.org/2000/svg';
  /** Shows this on's code, asked of the computer, and the QR code of this address with it; a second press hides them. */
  async function share() {
    if (shareButton.getAttribute('aria-expanded') === 'true') {
      sharing.textContent = '';
      shown(sharing, false);
      shareButton.setAttribute('aria-expanded', 'false');
      return;
    }
    const answer = await post('/call', { tool: 'phone_share' }).then(got => got.given, () => ({}));
    const code = answer?.data?.code;
    if (typeof code !== 'string' || !/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) {
      bad.textContent = typeof answer?.refused === 'string' ? answer.refused : SAYS.failed;
      return;
    }
    bad.textContent = '';
    const modules = qrModules(`${location.origin}/#join=${code}`);
    const parts = [];
    if (modules) {
      const size = modules.length + 8;
      const picture = document.createElementNS(SVG, 'svg');
      for (const [name, value] of Object.entries({ viewBox: `0 0 ${size} ${size}`, role: 'img', 'aria-label': 'QR code of this address, with the code', 'shape-rendering': 'crispEdges' })) picture.setAttribute(name, value);
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('d', qrPath(modules));
      path.setAttribute('fill', '#000');
      picture.append(path);
      parts.push(picture);
    }
    parts.push(
      el('p', { class: 'join-code' }, 'Code ', el('span', { class: 'line', translate: 'no' }, code)),
      el('p', { class: 'small soft' }, `Scan it with another phone's camera: the code comes with it. Or open ${location.host} and type the code.`),
    );
    sharing.textContent = '';
    sharing.append(...parts);
    shown(sharing, true);
    shareButton.setAttribute('aria-expanded', 'true');
  }
  shareButton.addEventListener('click', () => void share());

  /** A view of the page, as this phone has it: its own mute, never the computer's (S8.3), and whether its own mic is open (S6.7). */
  function seen(given, takes) {
    const mic = given?.data?.phoneMic;
    // The computer no longer hears this phone's mic: it goes on hearing, as after a drop.
    // A look asked before the mic was taken again says nothing of it.
    if (mic && mic.isMine === false && sound.isMine && !sound.isBusy && !sound.down && takes === sound.takes) void hearOn(SAYS.dropped);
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

  async function ask(tool, inputs) {
    if (key === undefined) return { hasEnded: true };
    // A phone cannot start voice: say so here, as the listener refuses it.
    if (tool === 'voice_start') return { refused: SAYS.voiceOff };
    // A phone's Stop is the door: it leaves the room, this phone's mic and sound, and voice goes on for everyone else (revision 16).
    if (tool === 'voice_stop') {
      void leave();
      return { data: {} };
    }
    // A phone's mute is its own: it sends silence while it holds the mic, and the computer's mic is not touched (S8.3).
    if (tool === 'voice_mute' && (inputs?.act === 'mute' || inputs?.act === 'unmute')) {
      sound.isMuted = inputs.act === 'mute';
      // Unmuting the mic while the speaker is muted turns the speaker back on too, as Discord does: else the mic would stay off.
      if (inputs.act === 'unmute' && !sound.isOn) setSound(true);
      return { data: {} };
    }
    // Its Mute the voice is its own speaker, as **Sound** is (GRIM-327, the owner: "It's supposed to mute the speaker, not you").
    if (tool === 'voice_mute' && (inputs?.act === 'mute-voice' || inputs?.act === 'unmute-voice')) {
      setSound(inputs.act === 'unmute-voice');
      return { data: {} };
    }
    // A lost network never ends the page: its looks only come further apart.
    if (slowAt > 0 && (tool === 'voice_view' || tool === 'voice_next')) await pause();
    try {
      const takes = sound.takes;
      const { status, given } = await post('/call', { tool, inputs });
      slowAt = 0;
      if (tool === 'voice_view') showHost(given?.data?.host);
      if (status !== 401) return tool === 'voice_view' ? seen(given, takes) : given;
      forget();
      release('');
      return { hasEnded: true };
    } catch {
      slowAt ||= Date.now() + SLOW_MS;
      return {};
    }
  }

  document.body.classList.toggle('touch', matchMedia('(pointer: coarse)').matches);

  return {
    words,
    isDocked: () => true,
    onDocked: async then => then(),
    onOpened: () => {},
    call: async (tool, inputs) => {
      await opened;
      return ask(tool, inputs);
    },
    canSend: () => false,
    canShare: false,
    /** The page draws its Stop as the door (revision 16). It is never off: a person whose line is lost can leave too. */
    hasDoor: true,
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
