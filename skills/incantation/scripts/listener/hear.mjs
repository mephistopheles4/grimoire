// A turn that ended: the hold for speech that resumes, its text, the echo and heard-twice checks, what becomes of it, and its line
// in the trace. Also when the phones heard speech.
import { isBackchannel, isClosing, isFragment, isMuteWord, isStopWord, isUnmuteWord } from '../gate.mjs';
import { DEFAULT_NAME, cleanText, isNameAddressed, readWispSettings, voiceLanguage } from '../lib.mjs';
import { isEcho, isHeldIn } from '../echo.mjs';
import { wordCount } from '../trace.mjs';
import { isAddressed } from '../room.mjs';
import { TurnHold } from '../turn.mjs';

// `voice` holds what is never replaced, so it may be taken apart; `state` in it may not. `parts` is not full yet when this
// runs: write `parts.<part>.<function>()` where it is used, and never take one out up here.
export function makeHear(voice, parts) {
  const {
    chainNamed, clock, cues, debugOn, endedChains, finish, gate, holder, home, joiner, knobs, leftHolds, lostChains, notices, phones, queue, room, state,
    trace, turnJudge,
  } = voice;

  let sttFails = 0;
  let transcribing = Promise.resolve();
  // Who speaks on a phone, by the name in its tag; null for the computer's mic.
  const personOf = tag => (tag ? /^\[voice from (.*) on "/.exec(tag)[1] : null);

  // Each device's turns wait for what follows them (S5.8, turn.mjs) in a hold of its own, so
  // nobody's words join another's; with no judge running, turns pass straight to `heard`.
  const makeHold = phone =>
    new TurnHold({
      judge: turnJudge,
      finishedWaitMs: () => parts.mic.finishedWait(),
      read: async turn => {
        const { text } = textOf(await earlyText(turn).catch(() => null));
        return text !== null && (isPass(text) || isMuteWord(text) || isUnmuteWord(text));
      },
      release: turn => {
        if (state.finished) return;
        // The words of a phone's held turn come next: a PC turn that waited for them waits on.
        if (phone) for (const item of [...state.incoming, ...queue.items]) if (item.holdUntil && overlaps(item, turn)) item.holdUntil = Date.now() + knobs.twiceMs;
        if (!turn.cut && !parts.phones.isNameGated() && !parts.mutes.isMutedTurn(turn)) parts.cues.armCue(turn, phone);
        heard(turn);
      },
    });
  const pcHold = makeHold(null);
  const phoneHolds = () => [...[...phones.values()].map(phone => phone.hold), ...leftHolds];
  const phonesHolding = () => phoneHolds().some(hold => hold.holding);
  const tickHolds = () => {
    const now = clock();
    pcHold.tick(now, gate.hearing);
    for (const phone of phones.values()) phone.hold.tick(now, phone.gate.hearing);
    for (const hold of leftHolds) {
      hold.tick(now, false);
      if (!hold.holding) leftHolds.delete(hold);
    }
  };

  // The parts of each talk cut for length whose text is still on its way, by chain, from the moment the gate ends one (GRIM-676).
  const partsDue = new Map();
  const countPart = ({ chain }, by) => {
    if (chain === undefined) return;
    const due = (partsDue.get(chain) ?? 0) + by;
    if (due > 0) partsDue.set(chain, due);
    else partsDue.delete(chain);
  };
  const isPartDue = chain => partsDue.has(chain);
  // Each turn the gates end comes in here.
  const offer = (hold, turn) => {
    countPart(turn, 1);
    hold.offer(turn, clock());
  };
  // Does a later part of this turn's talk still come? Asked while the turn itself settles, so it is counted too.
  const isMoreDue = turn => !!turn.cut && (!endedChains.has(turn.chain) || partsDue.get(turn.chain) > 1);

  // The trace's line for one gate turn (GRIM-429 S3.1), filled in when the turn's outcome is known. `from` is `pc` or
  // `phone <n>`, the phone's number on the pipe: never a person's name.
  const traceRecord = (e, from) => ({
    line: { at: Math.round(Date.now() - (clock() - e.openedAt)), from, voiceMs: e.voiceMs ?? null, lengthMs: e.lengthMs, waitMs: e.waitMs, pauseMs: e.pauseMs, gate: e.cut ? 'cut' : 'kept', ...(e.cut && { chain: e.chain }) },
    end: clock(),
  });
  const NO_STAGES = { hold: null, sttMs: null, words: null, outcome: null, deliverMs: null };
  // A turn the gate dropped as short, or a near-miss that opened none (S3.1a): their line now.
  const traceGate = (e, from) => {
    const line = { at: Math.round(Date.now() - (clock() - e.openedAt)), from, voiceMs: e.voiceMs ?? null, lengthMs: e.lengthMs, waitMs: e.waitMs ?? null, pauseMs: e.pauseMs ?? null, gate: e.type, ...(e.reason && { reason: e.reason }), ...NO_STAGES };
    trace.write(line);
  };
  // The settings file, not the last reload, says whether words are kept (GRIM-429 S3.4): a listener that missed the
  // reload after debug mode went off clears the trace here and keeps no more words.
  const wordsKept = () => {
    if (!debugOn()) return false;
    if (readWispSettings(home).debugTrace === true) return true;
    state.settings = { ...state.settings, debugTrace: false };
    trace.clear();
    for (const g of parts.mic.gates()) g.nearMiss = false;
    return false;
  };
  // A turn's lines, one for each gate turn in it, with what became of it. The words only in debug mode, and
  // never those that this computer's own mic heard while it was muted.
  const traceTurn = (turn, outcome, text = null) => {
    const keep = text !== null && outcome !== 'muted' && wordsKept();
    for (const r of turn.traces ?? []) {
      const line = { ...r.line, hold: r.hold ?? null, sttMs: turn.sttMs === undefined ? null : Math.round(turn.sttMs), words: text === null ? null : wordCount(text), outcome, deliverMs: outcome === 'delivered' ? Math.round(clock() - r.end) : null };
      if (keep) line.text = cleanText(text, knobs.maxText * 16);
      trace.write(line);
    }
  };

  // A turn's text, started once: during its hold, or when it goes. A turn that is joined is a new one, and the text
  // of its parts is dropped where it stands.
  const earlyText = turn => {
    if (!turn.early) {
      const began = clock();
      turn.early = Promise.resolve()
        .then(() => state.engine.transcribe(turn.pcm))
        .finally(() => (turn.sttMs = clock() - began));
      turn.early.catch(() => {}); // whoever waits for it hears of it
    }
    return turn.early;
  };
  // An engine resolves to the text, or to { text, lang } (incantation C61).
  const textOf = heardAs => ({
    text: typeof heardAs === 'string' ? heardAs : typeof heardAs?.text === 'string' ? heardAs.text : null,
    lang: typeof heardAs?.lang === 'string' && /^[a-z]{2}$/.test(heardAs.lang) ? heardAs.lang : null,
  });
  // With a holder the four closing phrases pass at once, as the stop words do everywhere:
  // past the echo check, the limit of deliveries and the wait for a second half.
  const isPass = text => isStopWord(text) || (holder !== null && isClosing(text));

  // The recognizer starts on a turn at once, on the first free worker (docs/spec/incantation/03-modules.md); the texts
  // settle in the order the turns' ends were found, so each device's turn reaches the chat in that order.
  const heard = turn => {
    state.unheard++;
    const counts = !turn.tag && !parts.mutes.isMutedTurn(turn);
    if (turn.tag) state.phoneUnheard++;
    if (counts) state.pcUnheard++;
    const text = earlyText(turn);
    transcribing = transcribing
      .then(() => settle(turn, text))
      .catch(() => {})
      .finally(() => {
        state.unheard--;
        countPart(turn, -1);
        if (turn.tag) state.phoneUnheard--;
        if (counts) state.pcUnheard--;
        liftTwice();
        parts.speak.raiseWhenDecided();
      });
  };

  // A turn heard twice (docs/spec/incantation/03-modules.md): a person in the PC's room who talks into their phone is heard by
  // both mics. A turn repeats another device's when they overlap in time by more than half of the shorter and the other holds
  // most of its words (`isHeldIn`). So a turn never gives way to one that holds only a part of it. The phone's goes over the
  // PC's, and one turn of the PC's may hold what phones sent as several (`isPhones`). Between two phones the one settled
  // first, whose end was found first, is delivered, and the later one too unless the turns of one other phone hold it. The
  // delivered turns kept lately, with their clock times; text in memory only.
  const kept = [];
  let keptCount = 0;
  const overlaps = (a, b) => Math.min(a.to, b.to) - Math.max(a.from, b.from) > Math.min(a.to - a.from, b.to - b.from) / 2;
  // Turns hold a text's words: one of them alone, or together those that are themselves mostly in it, so that other talk
  // over it never adds up to it.
  const isHeldBy = (text, said) => said.some(one => isHeldIn(text, [one])) || isHeldIn(text, said.filter(one => isHeldIn(one, [text])));
  const isPhones = (pc, ...more) => {
    const said = [...kept.filter(o => o.tag && overlaps(o, pc)), ...more].map(o => o.text);
    return isHeldBy(pc.text, said);
  };
  const isHeardTwice = (turn, text) => {
    if (turn.from === undefined) return false;
    const near = kept.filter(o => o.tag !== turn.tag && overlaps(o, turn));
    const heard = { tag: turn.tag ?? null, from: turn.from, to: turn.to, text };
    if (!turn.tag) return isPhones(heard);
    // Between phones, only the turns of one phone add up.
    const phones = near.filter(o => o.tag);
    if (phones.some(({ tag }) => isHeldBy(text, phones.filter(o => o.tag === tag).map(o => o.text)))) return true;
    // A "stop" or "wait" that the chat already has from the PC: a second one could halt what the chat has begun since.
    const isQueued = o => [...state.incoming, ...queue.items].some(item => item.parts?.some(part => part.src === o.src));
    if (isPass(text) && near.some(o => !o.tag && isPass(o.text) && isHeldBy(text, [o.text]) && !isQueued(o))) return true;
    const others = near.filter(o => !o.tag && isPhones(o, heard));
    // The PC's turns not yet delivered give way to the phone's, which may hold several of them in one.
    // Of one that was joined from several, the parts that the phone did not hear stay.
    const isLeft = item => {
      if (!item?.parts) return true;
      const parts = item.parts.filter(part => !others.some(o => o.src === part.src));
      if (parts.length < item.parts.length) Object.assign(item, { parts, text: parts.map(part => part.text).join(' ') });
      return parts.length > 0;
    };
    queue.items = queue.items.filter(isLeft);
    state.incoming = state.incoming.filter(isLeft);
    if (!isLeft(joiner.hold)) joiner.take();
    return false;
  };
  const keep = (turn, text, src) => {
    if (turn.from === undefined) return;
    kept.push({ tag: turn.tag ?? null, from: turn.from, to: turn.to, text, src });
    while (kept.length && clock() - kept[0].to > 60_000) kept.shift();
  };
  // While a phone may still be hearing the same words, a PC turn waits up to twiceMs before it is delivered.
  const isPhoneBusy = () => parts.phones.phonesHearing() || state.phoneUnheard > 0 || phonesHolding();
  // Does any other mic hear speech, or hold words that have not settled? The turn asked about is still counted itself.
  const isOtherBusy = turn => {
    if (!turn.tag) return isPhoneBusy();
    if (state.phoneUnheard > 1 || state.pcUnheard > 0 || [...leftHolds].some(hold => hold.holding)) return true;
    if (!parts.mutes.silenced() && (gate.hearing || pcHold.holding)) return true;
    if (pcHold.turns.some(one => !parts.mutes.isMutedTurn(one))) return true;
    return [...phones.values()].some(phone => phone !== turn.phone && (phone.gate.hearing || phone.hold.holding));
  };
  // A phone holds a turn that overlaps this one of the PC's: they may be the same words, so the PC's waits for the hold's end.
  const isOnHeldPhone = item => !item.tag && item.from !== undefined && phoneHolds().some(hold => hold.turns.some(turn => overlaps(item, turn)));
  // Does a phone hold words said before this turn?
  const isBehindPhone = turn => phoneHolds().some(hold => hold.turns.some(one => one.from < turn.from && !overlaps(one, turn)));
  // When each phone gave speech, by its speech detector: a phone's voice plays here from its first word, before its gate has
  // measured the room. With no detector, while its gate has a turn open, for all of it plays. An unmute that this mic hears
  // then is not taken.
  let phoneSounds = [];
  const noteSound = phone => {
    const at = clock();
    const last = phoneSounds.findLast(sound => sound.phone === phone);
    if (last && at - last.to < knobs.phoneTailMs) last.to = at;
    else phoneSounds = [...phoneSounds.filter(sound => clock() - sound.to < 60_000), { phone, from: at, to: at }];
  };
  // Any overlap counts here, and `phoneTailMs` after it.
  const isOverPhone = turn => phoneSounds.some(sound => turn.openedAt < sound.to + knobs.phoneTailMs && turn.lastVoiceAt > sound.from);
  const liftTwice = () => {
    if (isPhoneBusy() || !(state.incoming.length > 0 || queue.items.some(item => item.holdUntil))) return;
    for (const item of [...state.incoming, ...queue.items]) item.holdUntil = 0;
    parts.deliver.serve();
  };

  // With the canceller running, a turn whose frames passed the person test is the person's, whatever words it shares
  // with a line just spoken (GRIM-510 S3): a lone "yep" over a line that said "yep". Without a canceller the text
  // decides alone, so an echoed "yes" never counts as a yes.
  const isPerson = turn => (turn.personMs ?? 0) >= 3 * knobs.frameMs;

  // Nothing of this turn is delivered. Was it the rest of a cut one, that part goes as it is.
  const endRest = turn => {
    if (turn.continued) parts.deliver.releaseHeld(turn.chain);
    parts.deliver.serve();
  };
  // One turn's text, and what it does (the body of `heard`, after the turns before it).
  const settle = async (turn, said) => {
    if (state.finished) return;
    // A turn the gate cut for length, or the rest of one: the two are joined, and
    // if either is lost the session is told at once, not left to wonder (S5.7, bug fix).
    const chained = !!turn.cut || !!turn.continued;
    const { text, lang } = textOf(await said);
    state.sttMs = turn.sttMs ?? 0;
    if (state.finished || state.ending) return;
    if (text === null) {
      traceTurn(turn, 'stt-failed');
      if (!parts.mutes.isMutedTurn(turn)) state.heardWhole = null; // someone spoke, whatever they said
      parts.cues.noCue(turn); // nothing was understood
      if (turn.cut) lostChains.add(turn.chain);
      chainNamed.delete(turn.chain);
      if (parts.mutes.isMutedTurn(turn)) return endRest(turn);
      sttFails++;
      if (sttFails >= knobs.sttFailures) return finish('stt');
      if (notices.get('stt-dropped') !== 'urgent') notices.set('stt-dropped', chained ? 'urgent' : true);
      if (turn.continued) parts.deliver.releaseHeld(turn.chain);
      return parts.deliver.serve();
    }
    sttFails = 0;
    // This computer's mute holds over its own words alone: a phone's are heard through it (docs/spec/incantation/03-modules.md).
    if (parts.mutes.isMutedTurn(turn)) {
      traceTurn(turn, 'muted', text);
      // A holder speaks for a model that may not undo the mute. So near one of its lines the
      // word is not taken, whatever the line said: it can be that line, heard back.
      // With or without a holder, a word over any part of a phone's speech, or just after it, is not taken.
      if (isUnmuteWord(text) && !(holder && turn.nearLine) && !isOverPhone(turn)) parts.mutes.saidMute(false, turn);
      return endRest(turn);
    }
    // A phone's words never mute or unmute this computer; its own mute is on its page (docs/spec/incantation/03-modules.md and claim 7).
    if (!turn.tag && isMuteWord(text)) {
      traceTurn(turn, 'muted', text);
      parts.cues.noCue(turn);
      parts.mutes.saidMute(true, turn);
      return endRest(turn);
    }
    const passes = isPass(text);
    const isNamed = isNameAddressed(text, state.settings.name ?? DEFAULT_NAME) || [...room.joined.values()].some(({ name }) => isAddressed(text, name));
    // Our own spinner word, or a line we just spoke, picked up again by the mic: not a turn.
    // Recent cue echo (4 s on clock()) runs independently of turn.overlap so custom cues and previews
    // never echo back into the chat even past gate.mjs's 1.5 s echoHoldMs (incantation C56).
    const dropped = isFragment(text)
      ? 'fragment'
      : !passes && (parts.cues.isRecentCueEcho(text, turn.from ?? clock()) || (turn.overlap && parts.cues.isCueEcho(text)) || (!isNamed && parts.askTurn.isWord(turn, text)))
        ? 'cue-echo'
        : turn.overlap && !passes && !isPerson(turn) && isEcho(text, parts.speak.recentSpoken())
          ? 'echo'
          : null;
    if (dropped) {
      traceTurn(turn, dropped, text);
      parts.cues.noCue(turn);
      if (turn.cut) lostChains.add(turn.chain);
      chainNamed.delete(turn.chain);
      if (turn.continued) parts.deliver.releaseHeld(turn.chain);
      return parts.deliver.serve();
    }
    if (isHeardTwice(turn, text)) {
      traceTurn(turn, 'heard-twice', text);
      parts.cues.dropCue(turn); // the first copy's cue stays
      chainNamed.delete(turn.chain);
      if (turn.continued) parts.deliver.releaseHeld(turn.chain);
      return parts.deliver.serve();
    }
    // No model has read the skill yet, so nobody else would end voice at these words (incantation C204).
    if (state.isHolding && isClosing(text)) {
      traceTurn(turn, 'closing', text);
      return finish('stopped');
    }
    traceTurn(turn, 'delivered', text);
    if (turn.cut) lostChains.delete(turn.chain);
    // While another mic hears someone, nobody can tell whose words this one got, or who spoke first.
    const isRightAfter = state.heardWhole !== null && turn.openedAt >= state.heardWhole.at && turn.openedAt - state.heardWhole.at < knobs.roomQuestionMs;
    const firstAfter = !chained && !isOtherBusy(turn) && isRightAfter ? state.heardWhole.by : null;
    state.heardWhole = null;
    if (passes) parts.cues.noCue(turn);
    const hadCurrent = Boolean(state.current);
    const stillCut = isMoreDue(turn);
    const prevNamed = chainNamed.delete(turn.chain);
    if (stillCut) {
      if (prevNamed || isNamed) {
        chainNamed.add(turn.chain);
        if (chainNamed.size > 50) chainNamed.delete(chainNamed.values().next().value);
      }
    } else {
      const wasNamed = prevNamed || isNamed;
      if (parts.phones.isNameGated() && !hadCurrent && !notices.has('interrupted') && !passes && (turn.tag || !parts.mutes.silenced()) && !state.voiceMuted && cues.room.clips.length > 0 && wasNamed) {
        parts.cues.armCue(turn, turn.phone);
      }
    }
    // Talk in a group room that names no chat, is no stop or closing word, and is not the first turn after a line of the
    // room chat's, or after a joined chat's question, played to its end (GRIM-815). It is delivered, and holds back no
    // answer. When it began before a line, and hardly went on over it, it does not stop that line either.
    const isTalk = parts.phones.isGroupRoom() && !passes && !isClosing(text) && !isNamed && firstAfter !== 'room' && (firstAfter === null || room.question?.by !== firstAfter);
    const voiceOverMs = turn.voiceOver?.from >= state.playingLine.from ? turn.voiceOver.ms : 0;
    const isBeforeLine = turn.openedAt < state.playingLine.from && voiceOverMs < knobs.bargeMs;
    state.shownGroup++;
    // Only backchannels, heard over a line, are no request (GRIM-429 S6.3): the turn is delivered, and the
    // line and the lines behind it play on. "Yeah" and "yep" are not backchannels: they stop it.
    // A turn in a language that Wisp can't speak now is not words for the stop rule either (GRIM-510 S2):
    // a loud cough heard as Japanese. Real talk in it still stops the line by its length (S1), and a stop word at once.
    const otherTongue = lang !== null && voiceLanguage(state.settings.profile) !== null && lang !== voiceLanguage(state.settings.profile) && !parts.languages.speaks(lang);
    const backchannel = !passes && (Boolean(state.current) || turn.overlap) && (isBackchannel(text) || otherTongue);
    if (!backchannel) parts.languages.heard(lang);
    // Any other real turn heard moves the reply on (W8, incantation C17): a line still playing stops,
    // every say that has not started is dropped (its caller gets say-held),
    // and the next delivery says `interrupted`. With a chat in the room, only the says of the chat that the turn
    // is for are, once it is placed.
    if (state.current && !backchannel && !(isTalk && isBeforeLine)) parts.speak.stopLine();
    // Who cuts a line off may be answering it, so the lines written before that are held.
    const roomTalk = isTalk && !notices.has('interrupted');
    if (!room.isShared) parts.joined.overtake('room', backchannel || roomTalk);
    parts.deliver.armIdle();
    state.thinkingUntil = Date.now() + knobs.thinkingMs;
    const src = ++keptCount;
    keep(turn, text, src);
    const item = {
      parts: [{ src, text, from: turn.openedAt, to: turn.lastVoiceAt }],
      // A PC turn waits while a phone may be hearing the same words (S8.3), up to twiceMs. A "stop" or "wait" waits
      // only for words that a phone heard before it; `serve` keeps it behind a turn of the PC's that waits.
      holdUntil: !turn.tag && isPhoneBusy() && (!passes || isBehindPhone(turn)) ? Date.now() + knobs.twiceMs : 0,
      text,
      langs: parts.languages.turnLangs(lang, backchannel),
      from: turn.from,
      to: turn.to,
      waitMs: turn.waitedMs ?? turn.waitMs,
      ranOut: turn.ranOut === true,
      muteAt: turn.tag ? null : parts.mutes.lineOf(turn).at,
      passes,
      tag: turn.tag ?? null,
      afterReply: turn.afterReply,
      firstAfter,
      exempt: turn.firstAfterReply || passes,
      backchannel,
      early: state.isHolding || turn.openedAt < state.releasedAt,
      roomTalk,
      at: Date.now(),
      cut: stillCut,
      continued: !!turn.continued,
      chain: turn.chain,
    };
    for (const out of joiner.offer(item, Date.now())) parts.joined.enqueue(out);
    parts.deliver.armJoin();
    parts.show.writeStatus();
    parts.deliver.serve();
  };

  return {
    personOf, makeHold, offer, isPartDue, pcHold, phonesHolding, tickHolds, traceRecord, traceGate, isPhoneBusy, isOnHeldPhone, noteSound, liftTwice,
  };
}
