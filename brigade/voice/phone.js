// The Incantation page's way out on a phone (docs/spec/incantation/03-modules.md):
// the same connectHost() shape as ../panel/browser.js, for a page that the phone listener serves. Before
// the page can call, the person joins with their name, the phone's and the join code, which the QR
// code's link carries after '#' or the person types. Join gives two halves of a
// key: the listener keeps one in a cookie the page cannot read, and the page keeps the other in its
// localStorage and sends it as a header. What differs from the page on the PC:
//   opened                      waits until the person has joined.
//   voice_mute mute and unmute  this phone's own mute, never the computer's: it sends silence while it holds the mic (S8.3).
//   voice_mute mute-voice       this phone's own speaker, its Sound switch, never the computer's voice (S8.3, GRIM-327).
// It also brings the phone's mic and speaker (S8): **Join**, the page's mic button or **Start listening** opens the mic. With no new press the
// page opens it only to mend its sound, and after a reload or back in front where it was open before (incantation C198). It sends 16 kHz samples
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
    person = '';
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
        el('p', {}, 'Your words go to the chat on the computer, with your name, and from there to its AI provider. Everyone in the session hears you and the chat.'),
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
            // Whoever gave no name may say who is speaking in Wisp settings (S6.1).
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
    mic: 'This phone could not open its mic. Allow the mic for this page, then press again.',
    micAtStart: 'This phone could not open its mic, so voice starts without it. Allow the mic for this page, then press the mic button once voice is on.',
    lost: 'This phone lost its line to the computer.',
    voiceOff: 'Voice is off. Press Start listening first.',
    talking: 'Six phones are talking already. Wait for one to close its mic, then press again.',
    dropped: 'The computer stopped hearing this phone for 5 seconds.',
    oneRoom: 'In the same room as another device? Turn Sound off on one of them.',
    soundLost: "This phone's sound stopped.",
  };

  // --- a mic that gives only silence (GRIM-805) ---
  // A phone may take the mic from a page that is not in front, and tells it nothing: every sample is 0 from then on.

  /** What the line at the top says for each reason that the mic is off, short enough for a phone of 320 px; the settings say it whole. */
  const WHY_OFF = new Map([
    [SAYS.lost, 'Mic off: the line was lost'],
    [SAYS.dropped, 'Mic off: its sound got lost'],
    [SAYS.soundLost, 'Mic off: the sound stopped'],
    [SAYS.talking, 'Mic off: six phones are talking'],
    [SAYS.mic, 'Mic off: it did not open'],
  ]);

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
  const sound = { takes: 0, leaves: 0, down: undefined, mark: undefined, mic: undefined, isMine: false, isMuted: false, isBusy: false, silentFor: 0, isDeaf: false, held: [], sentAt: [], credit: 0, ctx: undefined, stream: undefined, socket: undefined, plays: new Map(), voices: new Map(), isOn: localStorage.getItem('sound') !== 'off' };
  /** What a guest writes as their name, for the next take of the mic. */
  let person = '';
  const isGuest = () => localStorage.getItem('guest') === 'yes';
  const nameNow = () => (isGuest() ? person.trim() : '');
  /** Why this phone's mic or sound is off with no wish of the person: the line at the top says it until the mic is open (incantation C168). */
  let note = '';
  /** Whether voice is on, from the last view. */
  let isVoiceOn = false;
  /** Whose session it is (S6.8.3), from a voice_view answer. */
  let hostName;
  /** The page's redraw, given by page.js. */
  let redraw = () => {};

  /**
   * Whether this page's mic sends silence: its own mute, or its speaker muted, which mutes the mic too, as Discord's
   * deafen does (GRIM-327, the owner: "when we mute the speaker, we should automatically mute the mic too"). The
   * person's own mute is kept apart, so the speaker back on gives the mic back as it was.
   */
  const isMicOff = () => sound.isMuted || !sound.isOn;
  /** After each change of this phone's sound. */
  function changed() {
    void keepAwake();
    if (sound.isMine) keepMic();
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
    Object.assign(sound, { ...NOT_SILENT, isMine: false, ctx: undefined, stream: undefined, mic: undefined, socket: undefined });
    dropHeld();
    sound.plays.clear();
    sound.voices.clear();
    parts.close({ stream, socket, ctx });
    forgetMic();
    if (why !== undefined) note = why;
    changed();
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
    sound.socket = undefined;
    dropHeld();
    sound.voices.clear();
    const down = sound.down = { since, tries };
    down.patience = setTimeout(closeMic, since + MIC_WAIT_MS - Date.now());
    later(down);
    changed();
  }

  function later(down) {
    clearTimeout(down.timer);
    down.timer = setTimeout(() => void retry(), RETRY_MS[Math.min(down.tries++, RETRY_MS.length - 1)]);
  }

  /** Two minutes with no line: the mic closes, and talking again takes a press; the screen may sleep again. */
  function closeMic() {
    if (sound.down) sound.down.isLong = true;
    if (sound.isMine) note = SAYS.lost;
    sound.stream?.getTracks().forEach(track => track.stop());
    Object.assign(sound, { ...NOT_SILENT, isMine: false, stream: undefined, mic: undefined });
    dropHeld();
    changed();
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
    if (!sound.isMine) return changed();
    if (sound.mic) sendUp(sound.mic, socket);
    // A mic that still gives nothing is not taken again: its first sound does that.
    if (sound.isDeaf && sound.silentFor > 0) return changed();
    await takeAgain(socket, down);
  }

  /** Asks the computer to hear this phone's open mic again, on `socket`. With no answer the line counts as lost, since `since` and after `tries`. */
  async function takeAgain(socket, { since, tries } = {}) {
    const { leaves } = sound;
    sound.isBusy = true;
    changed();
    const name = nameNow();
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
    changed();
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
    Object.assign(sound, { ...NOT_SILENT, isMine: false, stream: undefined });
    dropHeld();
    if (why !== SAYS.dropped) forgetMic();
    note = why;
    changed();
    if (!ctx) return;
    try {
      // Into the same room and voice alone, as a lost line comes back.
      const socket = await open('/listen', sound.mark);
      if (sound.ctx !== ctx) return void (socket.onclose = null, socket.close());
      swap(socket);
    } catch {
      if (sound.ctx === ctx) release(why);
    }
    changed();
  }

  /** The speaker's button while this phone plays nothing yet (S8.7.4): the page's sound, made in the press, and a `/listen` socket; no mic. */
  async function listen() {
    // A line that is down comes back by itself, with the mic where one is open.
    if (sound.isBusy || sound.socket || sound.down) return;
    const { leaves } = sound;
    sound.isBusy = true;
    changed();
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
      say(`${SAYS.lost} ${AGAIN}`);
    }
    sound.isBusy = false;
    changed();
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
    if (said?.ended === true) release('');
    // Another page of this phone took its socket: this one does not take it back.
    if (said?.replaced === true && replacing === 0 && sound.socket === socket) release(SAYS.lost);
    if (said?.dropped === true && sound.isMine && !sound.isDeaf) void hearOn(SAYS.dropped);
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
      if (sound.isMine) keepMic();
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
    changed();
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
    mended: changed,
    lost: () => release(SAYS.soundLost),
  });

  /**
   * The page's mic button, **Join** or **Start listening** (S8.1), or the mic's own return: the mic opens here alone, with the browser's
   * echo canceller and noise suppression. `made` is the sound made in the press, and `given` the name a phone that left came back with.
   * `isAuto` marks one with no press now: it says nothing when it fails, and with `same` it opens in the room and voice of that mark alone.
   */
  async function use(made, given, { isAuto = false, same } = {}) {
    if (sound.isBusy || sound.isMine) return void made?.close().catch(() => {});
    const { leaves } = sound;
    sound.isBusy = true;
    if (!isAuto) note = '';
    changed();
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
      // The mark is checked before a mic opens that nobody pressed for now; on a phone that hears, `comeBack` has.
      if (same !== undefined && !isListening) socket = await open('/socket', same);
      // With no press now, no mic opens behind another page.
      const isAway = () => isAuto && document.hidden;
      if (isAway()) throw new Error('away');
      stream = await parts.askMic();
      if (sound.leaves !== leaves) throw new Error('left');
      sound.opening = stream;
      changed();
      const mic = await parts.hear(ctx, stream);
      // Its mic is open first: only then may a page with no press start its sound (GRIM-266).
      if (isAuto && !(await parts.starts(ctx, AUTO_START_MS))) throw new Error('quiet');
      if (sound.leaves !== leaves) throw new Error('left');
      socket ??= await open('/socket', same);
      if (sound.leaves !== leaves) throw new Error('left');
      if (isAway()) throw new Error('away');
      Object.assign(sound, { ...NOT_SILENT, ctx, stream, mic, opening: undefined });
      keep(ctx);
      swap(socket);
      sendUp(mic, socket);
    } catch (problem) {
      if (sound.leaves !== leaves) return parts.close({ stream, socket, ctx });
      sound.isBusy = false;
      sound.opening = undefined;
      if (!isAuto || problem.message === 'moved') forgetMic();
      // A phone that was listening goes on listening; one that was not lets go of what it opened.
      if (isListening && (sound.socket?.readyState === WebSocket.OPEN || sound.down)) {
        if (sound.down) later(sound.down);
        parts.close({ stream, socket });
        if (!isAuto) note = stream ? SAYS.lost : SAYS.mic;
        return changed();
      }
      parts.close({ stream, socket, ctx });
      // What the phone listened with is gone too.
      if (isAuto) return isListening ? release() : changed();
      return release(stream ? SAYS.lost : SAYS.mic);
    }
    const name = given || nameNow();
    const taken = await ask('phone_take', name ? { person: name } : {});
    if (sound.leaves !== leaves) return;
    sound.isBusy = false;
    // Six phones talking already: this one goes on hearing, with no new press (S8.3, S8.7.4).
    if (taken?.refused === SAYS.talking) return void hearOn(SAYS.talking);
    if (taken?.data === undefined) return release(isAuto ? undefined : typeof taken?.refused === 'string' ? taken.refused : SAYS.lost);
    if (taken.data.isGuest === false) localStorage.removeItem('guest');
    sound.isMine = true;
    note = '';
    // The next mic with no press takes a new load, or a page that comes back in front.
    mayReturn = false;
    dropStart();
    changed();
  }

  // --- a press that fails says why (GRIM-881): a popup, at such a press alone ---

  const AGAIN = 'Press again to try again.';
  const saidNow = el('p', { role: 'alert' });
  const closeButton = el('button', { class: 'button', type: 'button', autofocus: '' }, 'Close');
  const sayPop = el('div', { id: 'phone-pop', class: 'pop', popover: '', role: 'dialog', 'aria-labelledby': 'phone-pop-title' },
    el('div', { class: 'pop-head' }, el('h2', { id: 'phone-pop-title' }, 'This phone')),
    el('div', { class: 'pop-body' }, saidNow),
    el('div', { class: 'pop-foot' }, closeButton));
  const closePop = () => sayPop.matches(':popover-open') && sayPop.hidePopover();
  closeButton.addEventListener('click', closePop);
  /** Says `what` in the popup. */
  function say(what) {
    saidNow.textContent = what;
    if (!sayPop.matches(':popover-open')) sayPop.showPopover();
    const at = document.querySelector('#page :is(.mute-mic, .button.main)')?.getBoundingClientRect();
    if (at) popover.placeBy(sayPop, at);
  }
  /** The mic's button while no mic is open: opens it, and says why where it did not open. */
  async function openMic() {
    if (sound.isBusy || sound.isMine) return;
    const { leaves } = sound;
    await use();
    if (sound.leaves === leaves && !sound.isMine && note) say(note === SAYS.lost ? `${note} ${AGAIN}` : note);
  }

  // --- the mic that opens with no press of its own (GRIM-881): after Start listening here, and after a reload ---

  /** How long a press on Start listening counts for the mic: a busy chat takes its time. */
  const START_WAIT_MS = 300_000;
  /** How long a page with no press of its own waits for its sound to run. */
  const AUTO_START_MS = 2000;
  /** The press on Start listening here that waits for voice: the sound made in it, and until when it counts. */
  let started;
  function dropStart() {
    started?.ctx.close().catch(() => {});
    started = undefined;
  }
  /** Whether the browser opens the mic for this page without asking. */
  const isAllowed = async () => {
    try {
      return (await navigator.permissions.query({ name: 'microphone' })).state === 'granted';
    } catch {
      return false;
    }
  };
  /** In the press on Start listening: the sound is made, and the browser asks for the mic now if it has to. The mic itself opens once voice is on. */
  async function pressStart() {
    dropStart();
    const mine = started = { ctx: new AudioContext(), until: Date.now() + START_WAIT_MS };
    if (await isAllowed()) return;
    mine.isAsking = true;
    try {
      (await parts.askMic()).getTracks().forEach(track => track.stop());
    } catch {
      if (started !== mine) return;
      dropStart();
      say(SAYS.micAtStart);
    }
    mine.isAsking = false;
  }

  /** In which voice this page had its mic open and not muted, by the time it last was and the room's mark. It stays in this tab, over a reload,
   * and a browser may bring it back with a closed tab. */
  const KEPT_MIC = 'mic';
  /** How long after its mic was last open a page may open it again with no press: whoever comes back later may only want to look. */
  const MIC_RETURN_MS = 300_000;
  const forgetMic = () => sessionStorage.removeItem(KEPT_MIC);
  const keepMic = () => (isMicOff() ? forgetMic() : sessionStorage.setItem(KEPT_MIC, `${Date.now()} ${sound.mark}`));
  function keptMark() {
    const [, at, mark] = /^(\d+) (.+)$/.exec(sessionStorage.getItem(KEPT_MIC) ?? '') ?? [];
    return Math.abs(Date.now() - Number(at)) < MIC_RETURN_MS ? mark : undefined;
  }
  /** Whether the page has just loaded or come back in front, so that the mic it had may come back once. */
  let mayReturn = true;
  document.addEventListener('visibilitychange', () => { mayReturn = !document.hidden && !sound.isMine; });
  /** After each view with voice on: opens the mic that Start listening here asked for, or the one this page had before. */
  async function comeBack(isAsked) {
    if (document.hidden || sound.isBusy || sound.isMine || sound.down || replacing > 0) return;
    if (started) {
      const { ctx, until, isAsking } = started;
      if (isAsking) return;
      if (Date.now() >= until) return dropStart();
      // The voice that is on is not, or not yet known as, the one this press asked for.
      if (!isAsked) return;
      started = undefined;
      return use(ctx, undefined, { isAuto: true });
    }
    const same = keptMark();
    if (!mayReturn || same === undefined) return;
    mayReturn = false;
    if (sound.socket && sound.mark !== same) return forgetMic();
    const { leaves } = sound;
    if (!(await isAllowed()) || document.hidden || !isVoiceOn || sound.leaves !== leaves) return;
    await use(undefined, undefined, { isAuto: true, same });
  }

  /** Out of the room at once, whatever the line does: nothing of this phone's mic or sound is left open, and no popup lies over Join. */
  function letGo() {
    sound.leaves++;
    sound.isBusy = false;
    dropStart();
    sound.opening?.getTracks().forEach(track => track.stop());
    sound.opening = undefined;
    release('');
    for (const pop of [sayPop, document.getElementById('wisp-settings')]) if (pop?.matches(':popover-open')) pop.hidePopover();
  }

  /** The door: back to the choice of a name. The phone stays joined. */
  async function leave() {
    // With no line there is nothing to tell: the computer let go of the mic as the line closed, and a late word would end the next take.
    if (sound.socket) void ask('phone_leave', {});
    letGo();
    const { ctx, name } = await join();
    void use(ctx, name);
  }

  // Sound off plays nothing here, lines or voices, and asks nothing of the computer (S8.7.5).
  // The page's Mute the voice is this switch too (GRIM-327): it mutes this device's speaker, never the voice for everyone.
  function setSound(isOn) {
    sound.isOn = isOn;
    // A browser plays only after a press, and this is one.
    if (isOn && isVoiceOn) void listen();
    if (sound.isOn) localStorage.removeItem('sound');
    else {
      localStorage.setItem('sound', 'off');
      // With no mic open too: the speaker muted mutes the mic, so none comes back by itself.
      forgetMic();
      for (const line of [...sound.plays.keys()]) parts.stopLine(sound.plays, line);
    }
    changed();
  }

  /** A view of the page, as this phone has it: its own speaker, never the computer's (S8.3), and whether its own mic is open (S6.7). */
  function seen(given, takes) {
    const mic = given?.data?.phoneMic;
    // The computer no longer hears this phone's mic: it goes on hearing, as after a drop.
    // A look asked before the mic was taken again says nothing of it.
    if (mic && mic.isMine === false && sound.isMine && !sound.isBusy && !sound.down && !sound.isDeaf && takes === sound.takes) void hearOn(SAYS.dropped);
    // With voice off, no reason from the voice before stands at the next one's start.
    const wasVoiceOn = isVoiceOn;
    if (given?.data) isVoiceOn = given.data.state === 'on';
    if (given?.data && !['on', 'starting'].includes(given.data.state) && !sound.socket && !sound.down) {
      note = '';
      forgetMic();
      if (wasVoiceOn) closePop();
    }
    if (isVoiceOn) void comeBack(given?.data?.isAsked === true);
    // The voice shown is this device's speaker, not the computer's voice (GRIM-327).
    if (given?.data?.mic) given.data.mic = { ...given.data.mic, voice: sound.isOn ? 'on' : 'muted' };
    return given;
  }

  // A phone that has just joined takes the mic at once (S8.1). One that joined before waits for a press on the page's mic or speaker button.
  opened.then(joined => {
    document.body.append(sayPop);
    changed();
    if (joined) void use(joined.ctx);
  });

  /** Keeps whose session it is, from a voice_view answer's host (S6.8.3). */
  function keepHost(name) {
    if (typeof name === 'string' && (name === 'the owner' || NAME.test(name))) hostName = name;
  }

  /** Whether this phone plays nothing yet, by no wish of the person: a browser plays only after a press (S8.7.4). */
  const isQuiet = () => isVoiceOn && sound.isOn && sound.socket === undefined && !sound.down;
  const plays = () => sound.isOn && !isQuiet();
  /** Why no mic is open, in the few words of the line at the top, where there is a reason. */
  const whyOff = () => (sound.isMine ? undefined : WHY_OFF.get(note));

  /** This phone's part of Wisp settings (GRIM-881), drawn with the page's own `h`. */
  const settings = h => h('section', { key: 'phone', id: 'phone-settings', class: 'wisp-section' },
    h('h3', {}, 'This phone'),
    hostName && h('p', { key: 'host', class: 'host small soft', translate: 'no' }, `Hosted by ${hostName}`),
    isGuest() && !sound.isMine && h('div', { key: 'asked', class: 'asked' },
      h('label', { for: 'phone-person' }, 'Your name'),
      h('input', { id: 'phone-person', class: 'find', autocomplete: 'off', maxlength: '32', value: person, oninput: event => { person = event.target.value; } }),
      h('p', { class: 'small soft' }, 'Used when you next open the mic. Leave it empty to go on showing as Guest and a number.')),
    whyOff() && h('p', { key: 'why-off', class: 'small' }, note),
    h('div', { key: 'sound', class: 'wisp-row wisp-switch-row' },
      h('span', { id: 'phone-sound-label' }, 'Sound'),
      h('button', { id: 'phone-sound', type: 'button', class: 'switch', role: 'switch', 'aria-checked': String(plays()), 'aria-labelledby': 'phone-sound-label', onclick: () => setSound(!plays()) })),
    h('p', { key: 'one-room', class: 'small soft' }, SAYS.oneRoom),
    h('p', { key: 'provider', class: 'small soft' }, SAYS.provider),
    h('a', { key: 'brigade', class: 'button way', href: '/brigade' }, 'Open Brigade'));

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
      changed(); // The look that follows may take long, or never come.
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
      if (tool === 'voice_view') keepHost(given?.data?.host);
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
      ? { title: 'The room is off', says: "The room is off. Once it is on again at the computer or over Claude's Remote Control, this page goes on." }
      : { title: 'The computer does not answer', says: 'The computer does not answer. The page keeps trying.' }),
    /** The page draws the door beside its Stop (revision 16): this phone's mic and sound leave the room, and voice goes on. It is never off: a person whose line is lost can leave too. */
    hasDoor: true,
    leaveRoom: () => void leave(),
    onDraw: then => (redraw = then),
    /** This phone's part of Wisp settings, and what it shows now, so open settings follow a change. */
    settings: { section: settings, mark: () => [hostName, isGuest(), sound.isMine, plays(), whyOff()].join() },
    isQuiet,
    /** What the line at the top says of a mic that is not open yet: the line is down, or it is opening. */
    micLine: () => (sound.down ? 'no line' : sound.isBusy && (sound.opening || sound.stream) ? 'opening' : undefined),
    whyOff,
    listen: () => void listen(),
    isBusy: () => sound.isBusy,
    /** Why the room does not hear this phone's mic: none is open, its own mute, or the line is down. Undefined while it hears it: the computer's mute is not the phone's (S8.3). */
    ownMic: () => (!sound.isMine ? 'off' : isMicOff() ? 'muted' : sound.down ? 'no line' : undefined),
    openMic: () => void openMic(),
    /** The press on Start listening here, and one that started nothing. */
    pressStart: () => void pressStart(),
    dropStart,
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
     * muted, and as the room is while only its mic is (GRIM-878).
     */
    look: word => (sound.isOn ? word : 'muted'),
    opened,
    leave: () => {},
  };
}
