// The lines the listener says: queued, made, played, lowered and cut, and the progress lines. `player` sounds each one here and
// on the phones. In `sayOwn`, `voice` is the voice that speaks the line, and `starts` is called as it begins.
import { heardNotice, heardPart, levelDb, playedPart } from '../gate.mjs';
import { cleanText, readSettings } from '../lib.mjs';
import { liftWav } from '../dip.mjs';
import { wavTo16k } from '../echo.mjs';
import { wavSamples } from '../stream.mjs';
import { lineMs, shareOf } from '../phone.mjs';

/** The longest progress line, in characters. */
export const PROGRESS_CHARS = 200;
// The one progress line that asks something of the person. It has no French words yet, so a French conversation hears it as it is.
const isForScreen = text => /\b(on|check) your screen\b|\blook at the screen\b/i.test(text);
const isForChat = item => !item.backchannel && !item.roomTalk;
const isQuestion = text => /\?["')\]\u201d\u2019]*\s*$/.test(text);

// What each chat's lines need: `heard`, what the person heard of them since its last delivery (GRIM-429 S4), and `cut`,
// what of a joined chat's was heard when one was talked over; `inSay`, its lines taken and not over, played in order
// on `tail`; `epoch`, which a cut or a kept turn moves on, so a line that waited is dropped; and `turns`, the kept
// turns alone: a line that one overtook is answered say-held. `own` is the listener's own lines. `makeLane` stands up here because
// listen.mjs makes the lanes before the parts are there.
export const makeLane = () => ({ heard: [], cut: null, inSay: 0, tail: Promise.resolve(), epoch: 0, turns: 0 });

// How loud a WAV is in each `ms` of it, in dBFS. None for one that can't be read.
function levelsOf(wav, ms) {
  const line = wavSamples(wav);
  if (!line) return [];
  const { buffer, byteOffset, byteLength } = line.samples;
  const bytes = Buffer.from(buffer, byteOffset, byteLength);
  const size = Math.round((line.rate * ms) / 1000) * 2;
  return Array.from({ length: Math.ceil(byteLength / size) }, (_, i) => levelDb(bytes.subarray(i * size, (i + 1) * size)));
}

// `voice` holds what is never replaced, so it may be taken apart; `state` in it may not. `parts` is not full yet when this
// runs: write `parts.<part>.<function>()` where it is used, and never take one out up here.
export function makeSpeak(voice, parts) {
  const { clock, dip, home, joiner, knobs, lanes, loopback, notices, queue, rawPlayer, refFeed, room, state, stream, trace } = voice;

  let says = 0; // the session's lines taken, played or not yet
  let isMakingProgress = false; // the audio of a progress line is being made, or it waits to start
  const spoken = []; // the last lines said, which a heard echo is matched against (text kept in memory only)
  const noteSpoken = text => {
    if (!text) return;
    spoken.push({ text, at: Date.now() });
    while (spoken.length > 3) spoken.shift();
  };
  const recentSpoken = () => spoken.filter(s => Date.now() - s.at < 30_000).map(s => s.text);

  // The PC's own player, or its steady output.
  const playHere = (wav, heard) => {
    if (stream) return stream.play(wav, heard);
    const handle = rawPlayer.play(heard);
    if (!handle) return handle;
    if (!loopback.active) refFeed.add(wavTo16k(wav));
    return {
      done: handle.done,
      played: () => handle.played?.(),
      level: (db, rampMs) => handle.level?.(db, rampMs),
      stop() {
        if (!loopback.active) refFeed.clear();
        handle.stop();
      },
    };
  };
  const player = {
    available: rawPlayer.available,
    name: rawPlayer.name,
    // `heard` is what sounds; `wav`, the line without its lift, is the canceller's reference.
    // Every line plays on the PC's output and goes down to the phones as it starts (S8.7.1); its handle ends on the PC.
    play(wav, heard = wav) {
      // The PC's page, while it is the PC's mic, is the PC's output too: its played or failed ends the line, and that
      // browser takes it out of what it hears (incantation C28). The service passes the same `w` on to the phones.
      if (state.micFrom === 'page' && state.phonePipe?.isJoined()) return state.phonePipe.play(heard);
      const down = state.phonePipe?.send(heard) ?? null;
      const here = playHere(wav, heard);
      if (!here) {
        down?.stop();
        return here;
      }
      if (!down) return here;
      return {
        done: here.done,
        played: () => here.played?.(),
        level(db, rampMs) {
          down.level?.(db, rampMs);
          here.level?.(db, rampMs);
        },
        stop() {
          down.stop();
          here.stop();
        },
      };
    },
  };
  let toldNoDip = false;
  // The setting is read before each line, so a change holds from the next one.
  const dipOn = () => {
    try {
      return dip !== null && readSettings(home).dip !== false;
    } catch {
      return dip !== null && state.settings.dip !== false;
    }
  };
  const isSaying = () => Object.values(lanes).some(lane => lane.inSay > 0);
  let next = null; // the line that is about to play
  // The line lowered by voice over it (GRIM-429 S6.1), and how much of it had played then: the cut point
  // if a turn stops it (S4.3). Null while no line is lowered.
  let lowered = null;

  // The room chat, or a joined chat that has not left.
  const isInRoom = by => by === 'room' || room.joined.has(by);

  // The `interrupted` notice for a cut line (GRIM-429 S4.1): what played since the last delivery, the
  // lines in full and then the cut line's estimate. The cut line's part stays in what was heard, so a
  // second cut before the delivery tells both.
  const noteCut = cut => {
    const share = lowered?.handle === cut ? lowered.share : state.playingLine.played();
    const { by, text, ask: isAsk, isProgress } = state.playingLine.line;
    if (!by || !isInRoom(by)) return;
    const lane = lanes[by];
    const part = playedPart(text, share);
    if (by === 'room') notices.set('interrupted', heardNotice([...lane.heard, part]));
    else lane.cut = heardPart([...lane.heard, part]);
    if (part) lane.heard.push(`${part} …`);
    lane.epoch++;
    room.lineEnds({ by, ask: isAsk && !isProgress, text, part: part && `${part} …` }, clock());
  };

  // The line playing stops: every say that has not started is dropped (its caller gets say-held), and the next
  // delivery says `interrupted` (W8, incantation C17).
  const stopLine = () => {
    const cut = state.current;
    state.current = null;
    state.playing = 0;
    state.lineEndedAt = clock();
    parts.mic.allGates.playback(0, clock());
    noteCut(cut);
    lowered = null;
    cut.stop();
  };
  // A person who keeps talking over a line, stopOverMs of it, has moved on (GRIM-510 S1): the line stops at once,
  // as a turn with words would stop it, without waiting for the transcript. The turn is delivered when it is heard.
  // This computer's mute holds over its own mic alone, as for lowering.
  const stopOver = (isPhone = false) => {
    if (!isPhone && parts.mutes.silenced()) return;
    if (!state.current) return;
    stopLine();
    if (!room.isShared) lanes.room.turns++;
    parts.show.writeStatus();
  };

  // A person who talks over a reply lowers it (GRIM-429 S6.1, incantation C17): the line plays on, lowerDb
  // down on every device, and the lines behind it stay. Each turn heard over it decides when it is
  // transcribed (`settle`, in hear.mjs): one with a word beyond the backchannels stops it, and anything else lets it up.
  // Voice on any device lowers the line on every device (S6.1a); this computer's mute holds over its own mic alone.
  const lower = (isPhone = false) => {
    if (!isPhone && parts.mutes.silenced()) return;
    if (!state.current || lowered?.handle === state.current) return;
    lowered = { handle: state.current, share: state.current === state.playingLine.handle ? state.playingLine.played() : 0 };
    state.current.level?.(-knobs.lowerDb, knobs.lowerRampMs);
  };
  // The lowered line comes back up over raiseMs once no turn on any mic is open and none waits for its
  // decision (S6.1a), this computer's mute or not: a phone's turn held or being judged counts too.
  // A line that ended while lowered is let go, and the next plays at its level (S6.4).
  const raiseWhenDecided = () => {
    if (!lowered) return;
    if (state.current === lowered.handle && (parts.deliver.hearingTurn() || parts.hear.pcHold.holding || state.unheard > 0)) return;
    const was = lowered;
    lowered = null;
    if (state.current === was.handle) was.handle.level?.(0, knobs.raiseMs);
  };

  // One reply, start to end (T18): generated by the engine, played by the player
  // this listener owns, so the status word and the idle wait follow the audio
  // itself. `line.reply` answers the one `say` that asked, once, with a fixed line.
  // A line that a kept turn overtook is `say-held`: the session has not seen that turn when it wrote
  // the line, so it decides again with the turn in hand. Any other end of a line is `say-failed`,
  // a line that waits past holdSayMs included: that one is failed, not held.
  // A line of a joined chat that may no longer be said is answered with the room's word for why.
  // `line.counts` makes a line count in its place in the order, with no sound, when the voice is muted by then.
  // A line of the listener's own has none, and is dropped.
  const speakOne = async line => {
    const { by, reply } = line;
    const lane = laneOf(line);
    const word = () => (by === 'room' || by === null ? null : room.sayWord(by, line.after));
    const gone = () => state.finished || line.epoch !== lane.epoch || word() !== null || line.isOver?.() === true;
    const dropped = () => reply(word() ?? (by === 'room' && !state.finished && line.turnAt !== lane.turns ? 'say-held' : 'say-failed'));
    if (gone()) return dropped();
    let wav = null;
    const make = async () => {
      try {
        wav = await parts.languages.make(line);
      } catch {
        wav = null;
      }
      line.madeAt = Date.now();
    };
    if (!state.voiceMuted) {
      await make();
      if (gone()) return dropped();
      if (!wav) return reply('say-failed');
    }
    // Never over the person (bug fix): while a turn is being heard, or its text
    // is not settled, the line waits. If that turn is kept the line is stale and
    // is dropped (gone); if it is dropped the line goes on. A person who talks
    // past holdSayMs fails the line rather than have it spoken over them.
    const waitedFrom = Date.now();
    // With other chats in the room it waits for another chat's line too, for the answer to another's question, and for an answer that another owes.
    const isTaken = () => state.spinner || state.asking || state.previewing || state.current || (next && next !== line) || (by && room.isBlocked(by));
    // In a group room it asks for a turn, and then a short silence is enough (GRIM-815).
    const held = () => isTaken() || parts.askTurn.isTooSoon(line) || (parts.deliver.hearingTurn() && !parts.askTurn.isOpen(line));
    let dipped = false;
    let lift = 0;
    for (;;) {
      while (!gone() && held()) {
        if (Date.now() - waitedFrom > knobs.holdSayMs) return reply('say-failed');
        if (wav && !isTaken()) parts.askTurn.askWhenDue(line, wav);
        await new Promise(r => setTimeout(r, knobs.holdPollMs));
      }
      if (gone()) return dropped();
      if (state.voiceMuted) return line.counts ? line.counts() : dropped();
      // The voice came on while the line waited: its sound is made now, and it waits on.
      if (!wav) {
        await make();
        if (!wav) return reply('say-failed');
        continue;
      }
      if (!dipOn()) break;
      next = line;
      lift = await dip.down();
      if (dip.missing && !toldNoDip) {
        toldNoDip = true;
        notices.set('dip-none', true);
      }
      // The person may have spoken meanwhile: the sound comes up, and the line waits or is dropped.
      next = null;
      dipped = !gone() && !held() && !state.voiceMuted;
      if (dipped) break;
      dip.up();
    }
    try {
      await playLine(line, wav, lift, dipped);
    } finally {
      if (dipped) dip.up();
    }
  };

  const laneOf = line => lanes[line.by ?? 'own'];
  let lineCount = 0;
  // A line takes its place behind the ones of the same chat.
  const queueLine = line => {
    const lane = laneOf(line);
    const cameAt = Date.now();
    const isTraced = room.isShared && line.by !== null;
    const id = isTraced ? ++lineCount : null;
    const { reply } = line;
    line.reply = word => {
      line.outcome ??= word;
      reply(word);
    };
    line.epoch = lane.epoch;
    line.turnAt = lane.turns;
    lane.inSay++;
    lane.tail = lane.tail
      .then(() => speakOne(line))
      .catch(() => line.reply('say-failed'))
      .finally(() => {
        lane.inSay--;
        if (isTraced) trace.write({ at: cameAt, kind: 'line', id, by: line.by, after: line.after, madeAt: line.madeAt ?? null, playedAt: line.playedAt ?? null, outcome: line.outcome ?? null });
      });
  };
  // A line of the listener's own: no chat said it, and it is dropped without a word once `isOver`.
  const sayOwn = (text, isOver, { voice, starts = () => {} } = {}) => {
    if (state.voiceMuted || !player.available) return;
    queueLine({ by: null, text, voice, isOver, reply: () => {}, started: () => (starts(), () => {}) });
  };
  // What a line means once it plays, or once its place comes on a muted voice.
  const lineCounts = line => {
    state.plays++;
    state.thinkingUntil = 0;
    room.lineStarts(line, clock());
    if (state.voiceMuted) room.lineEnds(line, clock());
    parts.show.writeJoined();
    state.heardWhole = null;
    if (line.by !== 'room') return;
    state.workingUntil = null;
    state.isAsking = isQuestion(line.text);
  };

  // The line itself, until it ended, failed or was cut. `line.started` is called when it
  // begins, and the function it returns is called with how the line went. A progress line (GRIM-317) leaves the session
  // working, goes on no list of lines said, and raises no notice when it fails. One of the listener's own counts as nobody's.
  const playLine = async (given, wav, lift, dipped = false) => {
    const { by, text, reply, started, isProgress = false } = given;
    const isRooms = by === 'room' && !isProgress;
    const isShown = by && !isProgress;
    // The browser that plays the line while the page holds the mic is one of the programs the dip
    // lowers, so the line is lifted by the dip's dB, as on macOS (incantation C28). Read at the
    // moment the line goes out, with the holder it goes to.
    const up = dipped && state.micFrom === 'page' && !dip?.missing ? Math.max(lift, knobs.dipDb) : lift;
    const handle = player.play(wav, liftWav(wav, up));
    if (!handle) return reply('say-failed');
    state.current = handle;
    const startedAt = Date.now();
    // A player that cannot say how much played, the file player, is taken at its clock: the time since
    // its start over the line's length (GRIM-429 S4.2).
    const byClock = () => shareOf(Date.now() - startedAt, lineMs(wav));
    state.playingLine = { handle, line: given, from: clock(), played: () => handle.played?.() ?? byClock() };
    given.playedAt = startedAt;
    noteSpoken(text);
    state.cue = null; // the line is the answer the cue would have filled in for
    const line = isShown ? parts.show.showLine(text, given.name) : null;
    state.playing = 1;
    state.lineLevels = levelsOf(wav, knobs.frameMs);
    if (by && !isProgress) lineCounts(given);
    else {
      if (by) state.plays++;
      state.thinkingUntil = 0;
    }
    notices.delete('progress-due'); // one that nobody took yet is about the time before this line
    state.lastPlayEvent = Date.now();
    parts.mic.allGates.playback(1, clock());
    parts.show.writeStatus();
    const over = started();
    const outcome = await handle.done;
    given.outcome = outcome === 'ended' ? 'played' : outcome === 'failed' ? 'say-failed' : 'cut';
    if (outcome === 'failed' && state.shownLines.includes(line)) {
      state.shownLines = state.shownLines.filter(l => l !== line);
      parts.show.saveShown();
    }
    if (state.current !== handle) return over('cut'); // cut off, or the listener stopped: already settled
    state.current = null;
    state.playing = 0;
    state.lineEndedAt = clock();
    state.lastPlayEvent = Date.now();
    parts.mic.allGates.playback(0, clock());
    if (outcome === 'failed' && isRooms) notices.set('say-failed', true);
    // A chat that left while its line played has no part in the room any more.
    if (outcome === 'ended' && by && isInRoom(by)) {
      if (!isProgress) state.heardWhole = { by, at: state.lineEndedAt };
      lanes[by].heard.push(text);
      room.lineEnds({ by, ask: given.ask && !isProgress, text }, clock());
    }
    parts.show.writeStatus();
    over(outcome === 'ended' ? 'played' : outcome === 'failed' ? 'say-failed' : 'cut');
  };

  // A progress line (GRIM-317), the one line that never waits: it is said only in quiet work, at least progressMs after
  // the last line, and is dropped otherwise. Its audio is made outside the queue, so a say that comes meanwhile goes
  // first and this one is dropped; it takes a place in the queue only to play. `mine` is that place.
  const isQuietWork = (mine = 0) =>
    parts.deliver.isWorking() && !state.finished && !state.ending && !state.voiceMuted && player.available && !parts.deliver.hasWords() && !state.current && !next && state.playing === 0 && lanes.room.inSay === mine && !room.isBlocked('room') && !state.spinner && !state.asking && !state.cue && !state.previewing && clock() - state.lineEndedAt >= knobs.progressMs;
  const takeProgress = async (socket, given) => {
    const answer = line => {
      if (!socket.destroyed) socket.end(`${line}\n`);
    };
    const dropped = () => answer('progress-dropped');
    const [text, plain] = [given?.text, given?.plain].map(raw => (typeof raw === 'string' ? cleanText(raw, PROGRESS_CHARS + 1) : ''));
    if (![text, plain].every(line => line && [...line].length <= PROGRESS_CHARS)) return dropped();
    if (isMakingProgress || !isQuietWork()) return dropped();
    isMakingProgress = true;
    const saysBefore = says;
    const turnAt = lanes.room.turns;
    const isPlain = parts.phones.isGroupRoom();
    // The full line is for a room with one person in it.
    const isStale = mine => !isQuietWork(mine) || says !== saysBefore || lanes.room.turns !== turnAt || (!isPlain && parts.phones.isGroupRoom());
    const isFrench = parts.languages.isFrench() && !isForScreen(text);
    const line = isFrench ? parts.languages.progressDue(`${says} ${turnAt}`) : isPlain ? plain : text;
    try {
      if (!line) return dropped();
      const wav = await Promise.resolve(isFrench ? parts.languages.sayFrench(line, 'room') : state.engine.synthesize(line)).catch(() => null);
      if (!wav || isStale(0)) return dropped();
      lanes.room.inSay++;
      lanes.room.tail = lanes.room.tail
        .then(async () => {
          const isDipped = dipOn();
          const lift = isDipped ? await dip.down() : 0;
          try {
            if (isStale(1)) return dropped();
            await playLine({ by: 'room', text: line, reply: dropped, started: () => (isFrench && parts.languages.progressSaid(), answer('speaking'), () => {}), isProgress: true }, wav, lift, isDipped);
          } finally {
            if (isDipped) dip.up();
          }
        })
        .catch(dropped)
        .finally(() => lanes.room.inSay--);
      await lanes.room.tail;
    } finally {
      isMakingProgress = false;
    }
  };

  // `untilOver`: the asker is answered when the line is over, and not when it starts.
  // `writtenAt` is when the line's file was written. The holder's says have none: `seen` is how many deliveries it had
  // when it sent the line, so one that crossed a turn on its way to the holder is held too (GRIM-515).
  // `isAsk` marks a line that asks for a yes, which counts only with a chat in the room.
  const sayText = (socket, raw, untilOver = false, writtenAt = Infinity, isAsk = false, seen = Infinity) => {
    const answer = line => {
      if (!socket.destroyed) socket.end(`${line}\n`);
    };
    const text = cleanText(raw, knobs.maxSayChars + 1);
    if (!text || [...text].length > knobs.maxSayChars) return answer('say-refused');
    // A turn kept and not yet delivered, or its held first part: the session wrote this line
    // without it, so the line is held and the session decides again once it has seen the turn.
    // Turns past ageMs go first, so an expired turn holds nothing.
    // A backchannel heard over a line is no request, and holds no line (GRIM-429 S6.3). Neither does talk in a group
    // room that is not for the chat (GRIM-815).
    // A turn already delivered may have come while the session's own `idle` waited, so the queue alone can't tell.
    queue.age(Date.now());
    if (writtenAt <= state.turnGivenAt || seen < state.turnGiven || queue.items.some(isForChat) || (!room.isShared && joiner.hold && isForChat(joiner.hold))) return parts.deliver.releaseTurns(), answer('say-held');
    const line = { by: 'room', text, ask: isAsk, after: room.roomSeat.last };
    const started = () => {
      if (!untilOver) {
        answer('speaking');
        return () => {};
      }
      socket.last = 'cut\n'; // its answer when the listener ends during the line
      return answer;
    };
    // On a muted voice the line counts as said, in its place in the order (the play count and the reply mark
    // stay true, so a spoken yes still counts), but nothing is synthesized or played.
    const counts = () => {
      lineCounts(line);
      parts.mic.allGates.playback(1, clock());
      parts.mic.allGates.playback(0, clock());
      parts.show.showLine(text);
      parts.show.writeStatus();
      answer(untilOver ? 'muted' : 'speaking');
    };
    if (!state.voiceMuted && !player.available) return answer('say-no-player');
    if (lanes.room.inSay >= 1 + knobs.sayQueueMax) return answer('say-busy');
    says++;
    queueLine({ ...line, reply: answer, started, counts });
  };

  return {
    makeLane, recentSpoken, playHere, player, isSaying, stopLine, stopOver, lower, raiseWhenDecided, queueLine, sayOwn, lineCounts, takeProgress, sayText,
  };
}
