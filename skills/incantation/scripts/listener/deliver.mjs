// Words to the chat: what a delivery holds and when it goes, the wait that takes it, and the held part of a cut turn
// (`gate.mjs` has the queue and the joiner). Also whether a turn is being heard, the working state, the beat of the progress
// lines, and the timers that end a listener that nobody speaks to or waits on.
import { heardLines } from '../gate.mjs';
import { spokenLine } from '../lib.mjs';
import { backgroundLines } from '../room.mjs';

/** Stands before words said before the chat had read the skill (incantation C203). */
export const SAID_EARLY = 'said early: never a yes';

// `voice` holds what is never replaced, so it may be taken apart; `state` in it may not. `parts` is not full yet when this
// runs: write `parts.<part>.<function>()` where it is used, and never take one out up here.
export function makeDeliver(voice, parts) {
  const { chainNamed, clock, cues, endedChains, finish, gate, holder, joiner, knobs, lanes, micNotice, notices, queue, room, startedAt, state } = voice;

  let lastDeliveryAt = startedAt;
  let progressFrom = 0; // the clock time the progress beat counts from, unless a line ended later
  let given = 0; // the deliveries so far; a holder's say names how many it had (GRIM-515)

  // Is the session acting now (`working`), and has the status word not lapsed?
  const isWorking = () => state.workingUntil !== null && clock() < state.workingUntil;

  const armNoWaiter = () => {
    if (voice.isPressed) return void (state.unwaitedMs = 0);
    clearTimeout(state.noWaiterTimer);
    state.noWaiterTimer = setTimeout(() => finish('ended'), knobs.noWaiterMs);
  };

  const serve = () => {
    if (state.finished || state.isHolding) return;
    parts.joined.placeTurns();
    if (!state.waiter) return;
    const now = Date.now();
    // A PC turn a phone may have heard too waits, and the turns after it with it, so their order holds (S8.3).
    queue.age(now); // so a command word that is too old to go is not counted on below
    // When the phone's hold ends, hear.mjs calls `serve` again. A command word goes past them.
    const waiting = queue.items.filter(item => !item.passes && parts.hear.isOnHeldPhone(item));
    if (waiting.length && !queue.items.some(item => item.passes)) return;
    const twiceUntil = Math.max(0, ...queue.items.map(item => item.holdUntil ?? 0));
    if (twiceUntil > now) {
      clearTimeout(state.rateTimer);
      state.rateTimer = setTimeout(serve, twiceUntil - now + 5);
      return;
    }
    // A wait ends only on a real heard turn, the first ready line, a stop or an
    // error (T14), and on three notices: a progress line that is due, which the
    // mod or the voice server says, a turn lost out of a cut one (nothing the person said
    // goes missing unsaid), and a changed name. Every other notice, a quiet stretch and a dropped
    // count included, rides in the next such delivery, so silence costs the
    // session no turn.
    if (!queue.ready(now) && !notices.has('ready') && !notices.has('progress-due') && !notices.has('name') && notices.get('stt-dropped') !== 'urgent') {
      clearTimeout(state.rateTimer);
      const at = queue.nextAt(now);
      if (at !== null) state.rateTimer = setTimeout(serve, Math.max(at - now, 0) + 5);
      return;
    }
    const lines = [];
    let dropped = 0;
    let tag = null;
    if (queue.ready(now)) {
      const taken = queue.take(now);
      taken.turns = taken.turns.filter(t => !waiting.includes(t));
      // One speaker a delivery (docs/spec/incantation/03-modules.md): a phone's turns come under its tag, and the
      // turns of another speaker wait for the next delivery.
      const speaker = taken.turns[0]?.tag ?? null;
      const other = taken.turns.findIndex(t => (t.tag ?? null) !== speaker);
      if (other > 0) queue.items = [...taken.turns.splice(other), ...queue.items];
      queue.items = [...waiting, ...queue.items];
      if (speaker) lines.push(`from ${speaker}`);
      tag = speaker;
      const isTalk = taken.turns.every(t => t.backchannel || (t.roomTalk && !t.marks?.length));
      if (!isTalk) {
        state.turnGivenAt = now;
        state.turnGiven = given + 1;
      }
      for (const t of taken.turns) lines.push(...(t.early ? [SAID_EARLY] : []), ...heardLines(t.text, t.afterReply, knobs.maxText), ...(t.marks ?? []));
      lines.push(...backgroundLines(room.takeBackground(), knobs.maxText));
      for (const name of state.leftNames.splice(0)) lines.push(`left the room: ${name}`);
      for (const { name, app } of room.joined.values()) lines.push(`in the room: ${name} on ${app}`);
      room.delivered(taken.turns.map(t => t.said ?? t));
      const langs = taken.turns.flatMap(t => t.langs ?? []);
      const answerIn = spokenLine(langs, state.settings.profile, parts.languages.others());
      if (answerIn) lines.push(answerIn);
      parts.languages.tells('room', parts.languages.answerIn(langs));
      lines.push(`timing: wait ${Math.round(taken.turns.at(-1).waitMs)} stt ${Math.round(state.sttMs)}`);
      // Lines the listener played since the last delivery: the skill counts a
      // heard yes only when exactly one, its own say-back, came between.
      lines.push(`plays ${Math.min(state.plays, 9999)}`);
      state.plays = 0;
      dropped = taken.dropped;
      parts.mic.allGates.delivered(clock());
      const quiet = Math.floor((now - lastDeliveryAt) / knobs.quietMs);
      if (quiet > 0) lines.push(`quiet ${Math.min(quiet, 9999)}`);
      if (parts.phones.isGroupRoom()) lines.push(state.settings.proactiveGroup ? 'room: group proactive' : 'room: group');
      // The relay and the voice server take this line out: a line of the chat's may play before the chat has read such talk.
      if (isTalk && taken.turns.some(t => t.roomTalk) && !notices.has('interrupted') && !notices.has('stt-dropped')) lines.push('room talk');
      lastDeliveryAt = now;
    }
    if (notices.has('ready')) {
      if (micNotice) lines.push(micNotice); // a fallback mic is said before ready, once
      lines.push(notices.get('ready'));
    }
    if (dropped) lines.push(`dropped ${dropped}`);
    if (notices.has('name')) lines.push(notices.get('name'));
    for (const n of ['stt-dropped', 'say-failed', 'dip-none', 'mic-muted', 'mic-unmuted', 'interrupted', 'progress-due']) if (notices.has(n)) lines.push(n === 'interrupted' ? notices.get(n) : n);
    notices.clear();
    lanes.room.heard = []; // what was heard is told since the last delivery, of any kind
    const w = state.waiter;
    state.waiter = null;
    // A holder's wait carries its speaker's tag beside the text (docs/spec/incantation/03-modules.md).
    if (holder) w.tag = tag;
    given++;
    clearTimeout(state.rateTimer);
    armNoWaiter();
    w.end(`${lines.join('\n')}\n`);
  };

  const armIdle = () => {
    clearTimeout(state.idleTimer);
    state.idleTimer = parts.mutes.silenced() ? null : setTimeout(() => finish('ended'), knobs.idleMs);
  };

  // Held turns go to the queue once their wait is over (T10).
  const armJoin = () => {
    clearTimeout(state.joinTimer);
    const at = joiner.nextAt();
    if (at === null) return;
    state.joinTimer = setTimeout(() => {
      for (const item of joiner.due(Date.now())) parts.joined.enqueue(item);
      armJoin();
      serve();
    }, Math.max(at - Date.now(), 0) + 5);
  };

  // The held part of a cut turn goes on now: its continuation will not come, or was lost.
  const releaseHeld = chain => {
    for (const out of joiner.flush(Date.now(), chain)) parts.joined.enqueue(out);
    armJoin();
  };

  // The gate says no continuation came for a cut turn: it goes as it is, now or when the text of its last part settles.
  // A text that fails lets the held part go (`settle`, in hear.mjs), and one that never comes does at cutJoinMs.
  const endChain = (chain, phone) => {
    endedChains.add(chain);
    if (endedChains.size > 50) endedChains.delete(endedChains.values().next().value);
    if (chainNamed.delete(chain) && parts.phones.isNameGated() && !state.current && !state.voiceMuted && cues.room.clips.length > 0 && (phone || !parts.mutes.silenced())) {
      parts.cues.armChainCue(chain, phone);
    }
    if (!parts.hear.isPartDue(chain)) releaseHeld(chain);
    serve();
  };

  // The progress beat (L5): while the session is working and no turn is heard, `progress-due` is raised once per
  // progressMs, counted from the end of the last line, the session's own included (GRIM-317). A line of the session's or
  // a turn heard ends the working state, so the beat ends with it; a progress line does not. Called on every frame;
  // the fake clock of a test moves with its frames.
  const checkProgress = () => {
    if (!isWorking() || hearingTurn() || state.playing > 0 || lanes.room.inSay > 0) return;
    const now = clock();
    if (now - Math.max(progressFrom, state.lineEndedAt) < knobs.progressMs) return;
    progressFrom = now;
    notices.set('progress-due', true);
    serve();
  };

  // Is a turn being heard now: one open in the gate, one waiting for its text, or a held part waiting for its rest?
  // Never words said while the mic was muted: nothing said then reaches the session, so it holds no line,
  // no idle wait and no progress beat. The mic mute is not the voice mute (S5.1).
  // A phone's turn is heard through this computer's mute (docs/spec/incantation/03-modules.md).
  // So is a turn that is not placed yet: nobody knows which chat it is for.
  const hearingTurn = () => !state.ending && (state.incoming.length > 0 || parts.phones.phonesHearing() || state.phoneUnheard > 0 || parts.hear.phonesHolding() || state.pcUnheard > 0 || !!joiner.hold || parts.hear.pcHold.turns.some(turn => !parts.mutes.isMutedTurn(turn)) || (!parts.mutes.silenced() && (gate.hearing || parts.hear.pcHold.holding)));

  // Does the listener have words that it has not delivered, in any stage from the mic to the queue?
  const hasWords = () => {
    queue.age(Date.now());
    return hearingTurn() || queue.items.length > 0;
  };

  // The session is told that turns wait for it, and these go to it now: held back by the limit of deliveries, they would
  // hold every line of its for up to a minute (GRIM-335).
  const releaseTurns = () => {
    queue.owe();
    serve();
  };

  // The session is acting now. The word shows until the next line is spoken or
  // turn heard, or workingMs after the last call. A repeat call extends the word;
  // the progress beat counts from when work began, not from the repeat (S5.3).
  const setWorking = () => {
    const now = clock();
    if (!isWorking()) progressFrom = now;
    state.thinkingUntil = 0;
    state.workingUntil = now + knobs.workingMs;
    parts.show.writeStatus();
  };
  // The same, said by the mod for the session: never over words that wait, nor while a question waits for its answer.
  const workOn = () => {
    if (hasWords()) return releaseTurns(), 'held\n';
    if (room.isShared ? room.roomSeat.isWaiting : state.isAsking) return 'waiting\n';
    setWorking();
    return 'working\n';
  };

  // The chat has read the skill, so what was held goes to it now.
  const release = () => {
    if (state.isHolding) {
      state.isHolding = false;
      state.releasedAt = clock();
      releaseTurns();
    }
    return 'released\n';
  };

  // One beat of a listener that a press started. It counts its beats and reads no clock, so the time that the computer slept
  // is not counted (incantation C205).
  const countUnwaited = () => {
    if (state.isHolding && (state.heldMs += knobs.parentPollMs) >= knobs.pressHoldMs) return void finish('ended');
    if (state.waiter) return;
    state.unwaitedMs += knobs.parentPollMs;
    if (state.unwaitedMs >= knobs.pressNoWaiterMs) finish('ended');
  };

  // The one that waits for the next delivery, from the channel or the holder.
  const takeWait = socket => {
    // A second wait while one is live is not the listener failing: it says a wait is already running (T13).
    if (state.waiter) return void socket.end('listener error waiting\n');
    state.waiter = socket;
    clearTimeout(state.noWaiterTimer);
    state.everWaited = true;
    clearTimeout(state.relayTimer);
    socket.on('close', () => {
      if (state.waiter === socket) {
        state.waiter = null;
        if (!state.finished) armNoWaiter();
      }
    });
    serve();
  };

  return {
    isWorking, armNoWaiter, serve, armIdle, armJoin, releaseHeld, endChain, checkProgress, hearingTurn, hasWords, releaseTurns, release, countUnwaited, setWorking, workOn, takeWait,
  };
}
