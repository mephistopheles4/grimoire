// This computer's mute, by voice, click or ask, and the mute of the listener's own voice. A line here is the moment that a
// mute or an unmute counts from.

// `voice` holds what is never replaced, so it may be taken apart; `state` in it may not. `parts` is not full yet when this
// runs: write `parts.<part>.<function>()` where it is used, and never take one out up here.
export function makeMutes(voice, parts) {
  const { clock, gate, knobs, notices, state, zero } = voice;

  // Each mute is one device's (docs/spec/incantation/03-modules.md): `userMuted` is this computer's, its mic or its page's,
  // and a phone's mute is that phone's own, which sends silence. A phone is heard whatever this computer's mute says.
  const silenced = () => state.userMuted;

  // The person's mute, and nobody else's (T11). The mic stays open either way:
  // while muted a turn is still transcribed here, on this machine, only to
  // catch "unmute", and nothing else reaches the session.
  // The moment of the click is the line (GRIM-599): words said before it are delivered, words said after a
  // mute never are, and after an unmute they are again. `agoMs` is how long ago the click was. It draws its line
  // when the mute already says the same too, for a spoken word may be on its way that says otherwise.
  // No phone mutes or unmutes it (docs/spec/incantation/03-modules.md).
  const setMuted = (muted, { agoMs = 0 } = {}) => {
    const isNews = muted !== state.userMuted;
    // The click's time is worked out now: by the time the canceller has caught up, the clock has moved on.
    const now = clock();
    const at = (lastClickAt = Math.max(lastClickAt, Math.min(state.arrivedAt, now - agoMs)));
    // The frames that came since the click. Never more than its age holds: late frames can come many at once.
    const sinceMs = Math.min(agoMs, state.arrivals.filter(arrival => arrival > now - agoMs).length * knobs.frameMs);
    const line = { at: Infinity, muted }; // after all that was heard so far, until the canceller has handed that on
    drawLine(line);
    followLines();
    const end = () => {
      if (state.finished) return;
      muteLines.splice(muteLines.indexOf(line), 1);
      drawLine(Object.assign(line, { at }));
      // A spoken "mute" whose text is still to come makes any unmute a change.
      if (muted || isNews || state.pcUnheard > 0 || parts.hear.pcHold.turns.length > 0) cutHere(muted, agoMs, sinceMs, now);
      followLines();
    };
    if (state.aecPending === 0) end();
    else state.aecChain = state.aecChain.then(end);
  };
  // A turn that was only "mute" or "unmute": its line is at the end of the word.
  const saidMute = (muted, turn) => {
    drawLine({ at: turn.lastVoiceAt, muted });
    followLines();
  };
  // The mute is what the last line says.
  const followLines = () => {
    // An unmute waits for the canceller: what it still holds was said while muted.
    const { muted } = muteLines.findLast(line => line.muted || line.at !== Infinity);
    if (muted === state.userMuted) return;
    state.userMuted = muted;
    notices.delete(muted ? 'mic-unmuted' : 'mic-muted');
    notices.set(muted ? 'mic-muted' : 'mic-unmuted', true);
    // The PC's page that holds the mic is told whether anyone hears it (incantation C28); a phone is heard either way.
    if (state.micFrom === 'page') state.phonePipe?.muted(muted);
    parts.deliver.armIdle();
    parts.show.writeStatus();
    parts.deliver.serve();
  };

  // The listener's own voice, apart from the mic (S5.1): while muted a say
  // counts as played and makes and plays no audio.
  const setVoiceMuted = muted => {
    state.voiceMuted = muted;
    if (muted) {
      parts.cues.endSpinner();
      parts.askTurn.end();
    }
    parts.show.writeStatus(true);
  };

  // The lines that this computer's mutes draw, in the order of their times on the clock of its frames. A click's time is
  // when it was made. A spoken word's is its last voice, and is known only when its text is: so its line goes in where
  // it belongs, and a click made after the word has the last word.
  const muteLines = [{ at: -Infinity, muted: false }];
  let lastClickAt = -Infinity;
  const drawLine = line => {
    muteLines.push(line);
    muteLines.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    if (muteLines.length > 64) muteLines.shift();
  };
  // The line that a turn was said behind. Words this computer heard while it was muted never reach the session,
  // whatever the mute says by the time their text is there.
  const lineOf = turn => muteLines.findLast(line => line.at < turn.openedAt) ?? muteLines[0];
  const isMutedTurn = turn => !turn.tag && lineOf(turn).muted;
  // Ends the turn that a gate has open, with silence. That silence is not the room, so the gate keeps its floor.
  const endOpenTurn = (open, feedSilence) => {
    const { floor } = open;
    for (let i = 0; open.hearing && i < Math.ceil(parts.mic.endWait() / knobs.frameMs) + 2; i++) feedSilence();
    if (floor !== null) open.floor = floor;
  };
  // A click ends the turn open now, and nothing said after it joins what was said before. Only the frames that came since
  // the click, `sinceMs` of them, are taken back.
  const cutHere = (muted, agoMs, sinceMs, now) => {
    state.lateFrames = 0;
    const since = gate.takeBack(sinceMs, now);
    endOpenTurn(gate, () => parts.mic.onFrame(zero, zero));
    gate.roll = muted || agoMs > knobs.lateClickMs ? [] : since;
    // The first frames after an unmute still hold sound from before it.
    if (!muted) {
      state.lateFrames = Math.ceil(knobs.captureMs / knobs.frameMs);
      state.lateFrames -= gate.roll.splice(0, state.lateFrames).length;
    }
    const chain = gate.endCut();
    if (chain !== null) parts.deliver.endChain(chain, null);
    parts.hear.pcHold.flush();
  };

  return { silenced, setMuted, saidMute, setVoiceMuted, lineOf, isMutedTurn, endOpenTurn };
}
