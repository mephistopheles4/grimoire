// The PC's Incantation page as a holder of the mic (incantation C28,
// S4 and S5). While voice is on and the PC's own mic (ffmpeg) is the one heard, the page opens the mic
// itself, with no press, with the browser's echo canceller, sends 20 ms frames to the listener on one
// WebSocket at /sound, and plays the chat's lines in the same AudioContext, so the canceller hears what
// it plays. The mic is asked for before anything plays: a page's AudioContext may resume with no press
// only once the page holds a mic stream (GRIM-266). It lets go of every track within 2 seconds of voice
// ending, a phone taking the mic, the listener's let-go or a closed socket, and sends nothing more.
// A sound that stops under it is repaired as on a phone's page (mic-sound.js); when that fails, the page lets go of the mic,
// says so, and takes it again only at the person's press or in the next voice (GRIM-663).
// A page that a kept key signed in takes no mic until the person presses, here or on Start listening, as a website can make
// the browser open it (ADR 0101).
//
// `call(tool, inputs, isPoll)` is the page's own call to its server; `changed()` draws the page again.
function createPageMic(given) {
  'use strict';

  const { call, changed } = given;
  /** 20 ms of 16 kHz samples (S5.1). */
  const SAMPLES = 320;
  const SECOND = 1000;
  const SAYS = {
    cannot: "This browser can't use the mic, so the PC's mic is used.",
    lost: "The page lost its line to the computer, so the PC's mic is used.",
    soundLost: "The page's sound stopped, so the PC's mic is used.",
    again: "Use this page's mic",
    byKey: "The computer's mic stays as it is.",
    take: "Use this app's mic",
    busyPort: 'The browser may ask for the mic again: its usual port was busy.',
  };

  const parts = micAndSpeaker();
  /** The mic while this page holds it: the audio graph, the stream, its worklet, the socket, and the lines playing. */
  const sound = { ctx: undefined, stream: undefined, mic: undefined, socket: undefined, plays: new Map(), voices: new Map() };
  let isOn = false; // voice is on, as the page last heard
  let taking; // the take under way: its stream, sound and socket. Voice that ends drops it, and the next voice starts its own
  let isHolding = false; // the socket is open: the listener hears this page
  let why; // why this page does not hold the mic, for as long as this voice lasts: a refusal and its next step, a stopped sound and its button, or `{}` in the Browser pane, which is told nothing (GRIM-589, the owner)
  let isOffKeptPort = false;
  let isInPane = false; // Claude Desktop's Browser pane shows this page, with its pop-out sign
  let isWaiting = false; // signed in by a kept key, with no press yet in this voice, while the PC's own mic is the one heard
  let isPressed = false;
  let looking = false;
  /** After the listener refused a take (S5.3), no take before this time; each refusal in a row waits twice as long, up to a minute. */
  let calmUntil = 0;
  let calmMs = 0;
  let heldAt = 0;
  let isSilentSince = 0; // when the page was ready to send, while no frame has come from its mic since; or 0

  function sendUp({ port }, socket, since = Date.now()) {
    isSilentSince = since;
    port.onmessage = ({ data }) => {
      isSilentSince = 0;
      if (socket.readyState === WebSocket.OPEN) socket.send(data);
    };
  }
  const SOUND_LOST = { text: SAYS.soundLost, again: SAYS.again };
  const { keep, mend, mendingSince } = parts.keeper(sound, { samples: SAMPLES, hasMic: () => isHolding, send: (mic, since) => sendUp(mic, sound.socket, since), lost: () => letGo(SOUND_LOST) });

  /** Lets go of all of it: every track, the socket and what plays. Answers nothing; the page is drawn again. */
  function letGo(because) {
    const { ctx, stream, socket } = sound;
    Object.assign(sound, { ctx: undefined, stream: undefined, mic: undefined, socket: undefined });
    sound.plays.clear();
    sound.voices.clear();
    parts.close({ stream, socket, ctx });
    const was = isHolding;
    isHolding = false;
    if (because !== undefined) why = because;
    if (was || because !== undefined) changed();
    // Still on: the page takes the mic again once ffmpeg holds it, as after a phone left and the PC was unmuted (S4.4).
    if (isOn) void look();
  }

  /** What the browser says of the mic before it is asked: `granted`, `denied` or `prompt`, or undefined from one that can't tell. */
  const micPermission = async () => (await navigator.permissions?.query({ name: 'microphone' }).catch(() => undefined))?.state;

  const tell = value => sound.socket?.readyState === WebSocket.OPEN && sound.socket.send(JSON.stringify(value));

  function heard({ data }) {
    if (data instanceof ArrayBuffer) {
      const ctx = sound.ctx;
      return parts.sound(ctx, data, { plays: sound.plays, voices: sound.voices, tell, isCurrent: () => sound.ctx === ctx });
    }
    let said;
    try {
      said = JSON.parse(data);
    } catch {
      return;
    }
    if (Number.isInteger(said?.stop)) parts.stopLine(sound.plays, said.stop);
    if (Number.isInteger(said?.level)) parts.levelLine(sound.plays, said.level, said.db, said.ms);
    // The listener refused the take (S5.3): ffmpeg keeps the mic, and the page waits before it asks again, so no mic opens each second.
    if (said?.refused === true) {
      // A take that held the mic a while ends the run of refusals: the next wait is short again.
      if (Date.now() - heldAt > 30 * SECOND) calmMs = 0;
      calmMs = Math.min(Math.max(calmMs * 2, 5 * SECOND), 60 * SECOND);
      calmUntil = Date.now() + calmMs;
    }
    // Voice ended, the listener refused the take or let go after 5 seconds, or a phone took the mic (S4.4 to S4.6).
    // Let go after seconds of a repair, or of a mic with no frame at all: a browser may say that a sound runs that does not (GRIM-664).
    // Another take would only fail the same way. A page that sent frames and then fell silent takes the mic again, and so does one where
    // more time went by than a whole repair takes, as in the computer's sleep.
    const since = mendingSince() ?? isSilentSince;
    const lasted = Date.now() - since;
    const isSoundLost = since > 0 && lasted >= 4 * SECOND && lasted <= 30 * SECOND;
    if (said?.ended === true || said?.letGo === true) letGo(said.letGo === true && isSoundLost ? SOUND_LOST : undefined);
  }

  /**
   * The take (S4.2): the ticket first, so no mic opens where the service refuses one (a phone's mic, another app's voice);
   * then the mic, before anything plays (GRIM-266); then the socket, with a new ticket. A refusal holds until voice starts again.
   * Claude Desktop refuses its Browser pane the mic (GRIM-218), so a page there that is told so asks for none.
   */
  async function take() {
    const mine = (taking = {});
    const isDropped = () => taking !== mine;
    try {
      const { data, refused, next } = await call('voice_sound', {});
      if (isDropped()) return;
      if (typeof data?.ticket !== 'string') {
        why = typeof refused === 'string' ? { text: refused, next } : { text: SAYS.lost };
        return;
      }
      let stream;
      try {
        const permission = await micPermission();
        if (isDropped()) return;
        if (isInPane && permission === 'denied') throw new Error('denied');
        // With the permission given there is no question to wait for, and an answer that never comes is a failure (GRIM-664).
        stream = await parts.askMic(permission === 'granted' ? 10 * SECOND : undefined);
      } catch {
        if (!isDropped()) why = isInPane ? {} : { text: SAYS.cannot };
        return;
      }
      if (isDropped()) return parts.close({ stream });
      if (!stream) {
        why = { text: SAYS.cannot, again: SAYS.again };
        return;
      }
      mine.stream = stream;
      const ctx = (mine.ctx = new AudioContext());
      const mic = await parts.hear(ctx, stream, SAMPLES);
      // With a mic stream held, the browser lets the page play with no press (GRIM-266).
      const isRunning = await parts.starts(ctx);
      if (isDropped()) return;
      if (!isRunning) {
        parts.close(mine);
        why = SOUND_LOST;
        return;
      }
      // The person may take longer over the browser's question than a ticket lasts, so the socket gets a new one (GRIM-218).
      const fresh = await call('voice_sound', {});
      if (isDropped()) return;
      if (typeof fresh.data?.ticket !== 'string') {
        parts.close(mine);
        // What changed meanwhile, such as a phone that took the mic, may change back: the next look asks from the start.
        if (typeof fresh.refused !== 'string') why = { text: SAYS.lost };
        return;
      }
      // The ticket goes as the socket's protocol, never in its address (S6.2).
      const socket = (mine.socket = new WebSocket(`ws://${location.host}/sound`, [fresh.data.ticket]));
      socket.binaryType = 'arraybuffer';
      await new Promise((done, failed) => {
        socket.onopen = done;
        socket.onerror = failed;
        socket.onclose = failed;
      });
      if (isDropped()) return;
      Object.assign(sound, { ctx, stream, mic, socket });
      isHolding = true;
      heldAt = Date.now();
      socket.onmessage = heard;
      socket.onerror = null;
      socket.onclose = () => letGo();
      sendUp(mic, socket);
      keep(ctx);
      // It may have stopped before it was watched.
      void mend(ctx);
    } catch (problem) {
      // What closes under a dropped take is no failure.
      if (isDropped()) return;
      // Its kind and words alone, for the browser's console: never a frame, a ticket or a token.
      console.warn('Incantation page mic:', problem?.name ?? 'Error', problem?.message ?? '');
      parts.close(mine);
      why = { text: SAYS.lost };
    } finally {
      if (!isDropped()) {
        taking = undefined;
        changed();
      }
    }
  }

  /** What one answer of voice_view says: whose mic is heard, and whether the port is the kept one. */
  function see(view) {
    if (!view) return;
    isOffKeptPort = view.isOffKeptPort === true;
    isInPane = view.inPane === true;
    const isActive = ['starting', 'on', 'closing'].includes(view.state);
    if (!isActive) return voiceIs(false);
    isOn = true;
    // A phone holds the mic, or it left and the PC's mic stays closed (S4.4): the page lets go.
    if (isHolding && (view.micFrom === 'phone' || view.micFrom === 'none')) letGo();
    const was = isWaiting;
    isWaiting = view.byKey === true && !isPressed && view.state === 'on' && view.micFrom === 'pc' && !isHolding;
    if (was !== isWaiting) changed();
    if (isWaiting) return;
    if (view.state === 'on' && view.micFrom === 'pc' && !isHolding && !taking && why === undefined && Date.now() >= calmUntil) void take();
  }

  /** Looks for itself while voice is on and it does not hold the mic, as a hidden page does not look (S4.2). */
  async function look() {
    if (looking) return;
    looking = true;
    while (isOn && !isHolding && why === undefined) {
      const { data } = await call('voice_view', {}, true);
      see(data);
      await new Promise(done => setTimeout(done, SECOND));
    }
    looking = false;
  }

  /** Voice is on or off, as the page's watch hears it at once, also while the page is hidden. */
  function voiceIs(on) {
    if (on === isOn) return;
    isOn = on;
    if (on) return void look();
    // Voice ended: the mic goes within 2 seconds (S4.6), and the next voice tries again.
    // A take under way goes with it, whatever it waits for.
    if (taking) parts.close(taking);
    taking = undefined;
    why = undefined;
    isWaiting = false;
    isPressed = false;
    [calmUntil, calmMs] = [0, 0];
    letGo();
  }

  /** The person's press, after a stopped sound or on a page that a kept key signed in: the page takes the mic. */
  function again() {
    pressed();
    why = undefined;
    changed();
    void look();
  }

  /** A press that counts for the mic: this one or Start listening. It holds until the voice ends. */
  function pressed() {
    isPressed = true;
    isWaiting = false;
  }

  /** The one line the page shows of its mic, or nothing: none while it holds the mic (the owner's ask, 2026-12-09). */
  function line() {
    if (isHolding) return undefined;
    if (!isOn) return undefined;
    if (why) return why.text === undefined ? undefined : why;
    if (isWaiting) return { text: SAYS.byKey, again: SAYS.take };
    if (isOffKeptPort) return { text: SAYS.busyPort };
    return undefined;
  }

  window.addEventListener('pagehide', () => {
    tell({ leave: true });
    letGo();
  });

  return { see, voiceIs, line, again, pressed, isHolding: () => isHolding };
}
