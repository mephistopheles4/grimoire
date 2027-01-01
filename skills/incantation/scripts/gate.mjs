// The gate and the heard queue (docs/spec/incantation/03-modules.md, and its trial
// amendments), from #622's listener with the engine seam in place of the sound
// server. Pure: time comes in with each call, so a test drives it with scripted
// frames and scripted playback, and nothing here reads a clock, a file or the
// network. The mic is never closed to the session's own speech: only the person
// mutes it (T11), and a person who talks over a reply cuts it off (T8).

import { cleanText } from './lib.mjs';

// The listener's own numbers, in one place. Each is a starting point.
export const KNOBS = {
  frameMs: 30,
  floorMs: 1000, // how long the room's level is measured at start
  voiceDb: 6, // a frame is voice at this many dB over the floor (T17; was 10)
  minVoiceDbfs: -55, // ...and at least this loud in absolute terms, so a near-silent headset room (hiss, -70) cannot make a turn (T5; T17: was -45)
  minVoiceMs: 120, // a turn with less voice is dropped: under a clipped "yes", over a click (T17; T5 had 400, and before it 250)
  nearMissMs: 120, // with near-misses on (debug mode), a stretch this long that came close and opened no turn is reported (GRIM-429 S3.1a)
  maxTurnMs: 30_000, // a longer turn is cut, and the rest goes on as its continuation: the two are joined again before they reach the session
  softTurnMs: 25_000, // ...at the first lull between words once a turn is this long, so a word is not split; maxTurnMs cuts wherever it is
  cutJoinMs: 60_000, // a cut turn waits at most this long for its continuation
  echoHoldMs: 1500, // a turn that starts this soon after a reply ends may be its echo (646 trial)
  workingMs: 10 * 60_000, // "working" shows this long after the session says it is acting, at most
  progressMs: 12_000, // working, with no line spoken and no turn heard this long: a progress line is due (L5)
  stillAgainMs: 60_000, // the second progress line of a job in an added language comes this long after the first (GRIM-823)
  stillLaterMs: 120_000, // and each after it this long after the one before
  holdSayMs: 45_000, // a line waits at most this long for the person to finish talking, then fails
  holdPollMs: 50, // and looks this often whether they have
  // In a group room, an answer that waits on talk says a small word to ask for a turn (GRIM-815; listener/ask-turn.mjs).
  askAfterMs: 2000, // the word comes once the answer has waited this long
  askEveryMs: 12_000, // and at most this often in the whole room
  askMax: 3, // and this many times for one answer
  askGapMs: 600, // after the word, this much with no voice on any open mic lets the answer go
  askEchoMs: 500, // one word heard up to this long after the small word ends may be its echo
  tailMs: 300, // a reply counts as ended this long after its last playback ends (F2 may raise it, at most 1500)
  bargeMs: 360, // this much voice while a reply plays lowers the reply (GRIM-429 S6.1)
  lowerDb: 12, // ...by this much, on every device, until the turn decides (GRIM-429 S6.1)
  lowerRampMs: 50, // the lowering's ramp, short enough to be at once and long enough not to click
  raiseMs: 200, // a turn that does not stop the line brings it back to its level over this long (GRIM-429 S6.2)
  stopOverMs: 2000, // this much voice over a line, counted as the barge rule counts it, stops the line before any transcript (GRIM-510 S1)
  judgedEndMs: 700, // the end-of-speech wait while Smart Turn judges a pause, unless the person set a lower one (GRIM-510 S4)
  finishedWaitMs: 1200, // a turn that sounds finished goes this long after its last voice, unless the person chose a wait (GRIM-599)
  cueMs: 2000, // the end-of-speech cue waits for this much quiet, so a pause between sentences gets none (GRIM-599)
  // The next four apply only while the echo canceller runs (frame gets `raw`); without it the rule above is the whole rule (S5.8).
  bargeExtraDb: 10, // ...counting only frames this much louder than voice, so the reply's own echo does not cut it (646 trial)
  bargeGraceMs: 1500, // no barge-in counts this soon after a reply starts, while the canceller settles (646 trial)
  bargeRemovedDb: 9, // ...and only frames the canceller took less than this much out of: echo is mostly removed, a person talking over the reply is not (646 trial)
  bargeWarmMs: 3000, // no barge-in at all until this much has played this session: the canceller converges once (646 trial)
  joinMs: 2000, // a turn that stops mid-sentence waits this long for the next to join it
  maxJoins: 4, // at most this many turns join into one
  heartbeatMs: 2000, // the status file is touched this often
  commandPollMs: 250, // the band's click file is looked for this often (T16)
  commandFreshMs: 5000, // and a click older than this is dropped unread
  captureMs: 120, // sound can reach the listener this long after it was made, so an unmute lets it in only this long after the click (GRIM-599)
  lateClickMs: 1000, // an unmute read later than this keeps no sound from before it was read: a stalled listener can't tell how old that is (GRIM-599)
  thinkingMs: 60_000, // "thinking" shows this long after a turn, at most
  idleWaitMs: 60_000, // an idle wait gives up after this long
  maxSayChars: 800, // one spoken reply, at most; a longer text is refused and goes to chat (T18)
  sayQueueMax: 3, // replies waiting behind the one playing; the next is refused as busy (T18)
  sayWaitMs: 90_000, // the say command waits this long for its answer: a generation can be slow (T18)
  queueMax: 20,
  ageMs: 5 * 60_000,
  perMinute: 4,
  idleMs: 30 * 60_000, // no heard turn this long ends the listener
  quietMs: 10 * 60_000, // a wait with nothing this long prints quiet
  noWaiterMs: 5 * 60_000, // no wait connected this long ends the listener
  pressNoWaiterMs: 60_000, // the same for a listener that a press started, counted only while this computer is awake
  pressHoldMs: 330_000, // and one whose chat never read the skill ends after this, also with a wait there: later than the mod's own limit (BUSY_LIMIT_MS)
  relayWaitMs: 60_000, // no wait connected this long after ready: the relay is not running, and the listener ends
  maxText: 500,
  maxHeard: 200, // the `interrupted heard` text keeps its last this many characters (GRIM-429 S4.1)
  sttFailures: 3,
  sttTimeoutMs: 15_000,
  parentPollMs: 500,
  preRollFrames: 20, // about 0.6 s kept from before a voice is confirmed, so a first word is not lost (was 3)
  silentStartMs: 3000, // all-zero frames this long at start: the OS mic permission is off
  phoneQuietMs: 5000, // no frame from a phone, or from the PC's page as its mic, this long: the listener stops hearing it (docs/spec/incantation/03-modules.md)
  maxPhoneMics: 6, // phone mics heard at once (docs/spec/incantation/03-modules.md; P8)
  twiceMs: 1500, // the longest a PC turn waits for a phone that may have heard the same words (docs/spec/incantation/03-modules.md)
  phoneTailMs: 1000, // an unmute this soon after a phone's speech is not taken as this computer's (GRIM-701)
  warmMs: 60_000,
  ownVoiceMs: 10_000, // once Phonon is up, `ready` waits this long at most for the picked voice of Pocket TTS's English: it took about 3 s (GRIM-841)
  handshakeMs: 2000,
  dipDb: 6, // other sound goes this much lower while a line plays (incantation C24)
  traceBytes: 2_000_000, // the turn trace rolls over to trace.1.jsonl at this size (GRIM-429 S3.2)
  // The voice room (GRIM-622; room.mjs).
  roomAnswerMs: 5 * 60_000, // with no turn and no line this long, no chat has an answer to give any more
  roomQuestionMs: 5 * 60_000, // a question nobody answered closes after this long
  roomBackgroundChars: 12_000, // what another chat hears later keeps its newest this many characters
  roomBusyMs: 4000, // a turn that waits this long for the chat's work: the listener says that it is busy
  feedOpenMs: 5000, // the playback feed must answer before the mic opens
};

export const SAMPLE_RATE = 16_000;
export const frameBytes = (knobs = KNOBS) => (SAMPLE_RATE * 2 * knobs.frameMs) / 1000;
const STOP_WORDS = new Set(['stop', 'thats all', 'wait']);
const CLOSING = new Set(['stop', 'thats all', 'goodbye', 'were done']); // the phrases that end voice

// Heard text as a waiter prints it: control, invisible and line-separator
// characters removed, inner quotes escaped, cut at 500 characters.
export function formatHeard(text, afterReply, max = KNOBS.maxText) {
  const clean = cleanText(text, max).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `Heard${afterReply ? ' (after reply)' : ''}: "${clean}"`;
}

// How far a cut line got (GRIM-429 S4.2): the whole words of its text, counted by characters, up to
// `share`, the part of the line that played. The word the share falls inside is dropped. It reads
// only the text and the share, so it works the same for every player and every voice engine.
export function playedPart(text, share) {
  const s = String(text ?? '');
  const limit = Number.isFinite(share) ? Math.max(0, Math.min(1, share)) * s.length : 0;
  let end = 0;
  for (const word of s.matchAll(/\S+/g)) {
    if (word.index + word[0].length > limit) break;
    end = word.index + word[0].length;
  }
  return s.slice(0, end);
}

// What was heard of a chat's own lines (GRIM-429 S4.1): what played since the last delivery, the lines played in
// full and then the cut line's estimate, as one line that keeps its last `max` characters. Empty when nothing was.
export function heardPart(pieces, max = KNOBS.maxHeard) {
  const body = pieces
    .map(p => cleanText(String(p ?? '').replace(/[\r\n\u2028\u2029]+/g, ' '), 100_000).replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' ');
  if (!body) return '';
  let chars = [...`${body} …`];
  if (chars.length > max) chars = ['…', ...chars.slice(chars.length - (max - 1))];
  return chars.join('');
}

// The `interrupted` notice, with that text escaped.
export function heardNotice(pieces, max) {
  const part = heardPart(pieces, max);
  return part ? `interrupted heard "${part.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"` : 'interrupted heard nothing';
}

// The lines of one heard turn, in order: the text split at word ends into pieces
// of at most `max` characters, so a long turn, a joined cut turn included, loses
// nothing to the cap. The first piece carries the after-reply mark. A sanity cap
// of 16 pieces keeps one turn from filling a delivery.
export function heardLines(text, afterReply, max = KNOBS.maxText) {
  let rest = cleanText(text, max * 16);
  const lines = [];
  do {
    let cut = rest.length;
    if (cut > max) {
      const space = rest.lastIndexOf(' ', max);
      cut = space > max / 2 ? space : max;
    }
    lines.push(formatHeard(rest.slice(0, cut), afterReply && !lines.length, max));
    rest = rest.slice(cut).trim();
  } while (rest);
  return lines;
}

// Does the whole turn say stop, that's all, or wait?
const bare = text => String(text).toLowerCase().replace(/['’.,!?]/g, '').replace(/\s+/g, ' ').trim();
export function isStopWord(text) {
  return STOP_WORDS.has(bare(text));
}
export const isClosing = text => CLOSING.has(bare(text));
export const isWait = text => bare(text) === 'wait';

// The loudness of 16-bit mono samples, in dBFS.
export const levelDb = buf => {
  let sum = 0;
  const n = Math.floor(buf.length / 2);
  for (let i = 0; i < n; i++) {
    const s = buf.readInt16LE(i * 2);
    sum += s * s;
  }
  const rms = Math.sqrt(sum / Math.max(n, 1));
  return rms < 1 ? -100 : 20 * Math.log10(rms / 32768);
};

// The gate's rules, as strategies (GRIM-429 S5). Each holds one rule and reads
// only what a frame carries, `f`: its loudness (`level`), what the echo
// canceller took out of it (`removed`, with `raw` when one ran), the speech
// detector's answer (`speech`), and, once heard, `loud` and `voice`. Time and
// playback come in from the gate: no strategy has a clock of its own, and none
// reads text. The gate keeps the state no one rule owns, the open turn included.

// Start: measures the room's floor, then opens a turn on a frame that is speech
// and loud enough over the floor and in itself.
export const floorStart = k => ({
  floor: null,
  calib: [],
  // Hears the frame: sets `f.loud` and `f.voice`. False while the floor is still measured.
  hear(f) {
    if (this.floor === null) {
      this.calib.push(f.level);
      if (this.calib.length * k.frameMs >= k.floorMs) this.floor = this.calib.reduce((a, b) => a + b, 0) / this.calib.length;
      return false;
    }
    f.loud = f.level >= this.floor + k.voiceDb && f.level >= k.minVoiceDbfs;
    f.voice = f.speech !== false && f.loud;
    return true;
  },
  opens: f => f.voice,
  // A frame with no voice moves the floor toward it.
  settle(f) {
    this.floor = this.floor * 0.98 + f.level * 0.02;
  },
  // Why a frame that opened no turn came close: speech under the loudness bar, or loud and the speech detector said no.
  missed: f => (f.speech === true ? 'quiet' : f.speech === false && f.loud ? 'not-speech' : null),
});

// Stop: silenceMs of silence ends the turn. `silenceMs` is a number, or a function that gives the wait now (GRIM-510 S4).
export const silenceStop = (k, silenceMs) => ({
  kind: 'end',
  stops: turn => turn.silent * k.frameMs >= (typeof silenceMs === 'function' ? silenceMs() : silenceMs),
});

// Stop: a long turn is cut, at the first lull between words once it is past softTurnMs, anywhere at maxTurnMs.
export const lengthCut = k => ({
  kind: 'cut',
  stops(turn, f) {
    const length = turn.frames.length * k.frameMs;
    return length >= k.maxTurnMs || (length >= k.softTurnMs && !f.voice);
  },
});

// Keep: a turn with less than minVoiceMs of voice is dropped.
export const minVoiceKeep = k => ({
  keeps: turn => turn.voice * k.frameMs >= k.minVoiceMs,
});

// Barge: bargeMs of loud voice over a line. With the canceller running, only a
// frame well above the voice level, that the canceller left mostly alone, and
// past the settle time, counts. `play` is null with nothing playing, else how
// long this playback has run (`ms`) and how much the session has heard in all
// (`heardMs`). True on the frame that makes the turn a barge-in.
// The same count stops the line at stopOverMs (GRIM-510 S1): `stops` is true once a turn, on that frame.
// `turn.voiceOver` counts the voice over this playback at any level, but none that can be echo the canceller has left.
export const loudBarge = k => ({
  frame(turn, f, play, floor) {
    const isPerson = !!play && f.voice && (f.raw === null || (play.ms >= k.bargeGraceMs && play.heardMs >= k.bargeWarmMs && f.removed < k.bargeRemovedDb));
    if (isPerson) turn.voiceOver++;
    if (f.raw !== null) {
      turn.cancelled = true;
      if (isPerson && f.level >= floor + k.voiceDb + k.bargeExtraDb) turn.loud++;
    } else if (f.voice) turn.loud = turn.voice - (turn.voiceBefore ?? 0);
    return !!play && !turn.barged && turn.loud * k.frameMs >= k.bargeMs;
  },
  stops: (turn, play) => !!play && !turn.stoppedOver && turn.loud * k.frameMs >= k.stopOverMs,
});

// Turns out of frames. Pure: time comes in with each call, so a test drives it
// with scripted frames and scripted playback, and nothing here reads a clock.
// Every frame is heard, a reply playing or not. While a reply plays and a turn
// holds enough voice, the gate says so once ({ type: 'barge' }), so the
// listener can cut the reply off.
// Its rules are the strategies above. The first start strategy that fires opens
// a turn; the stop strategies run in order, silence before length, and the first
// that fires ends or cuts it, so silence wins over a cut; the keep strategy runs
// after a stop; the barge strategy runs on each frame of a turn.
export class Gate {
  constructor({ silenceMs = 1500, knobs = KNOBS, playing = 0, t = 0 } = {}) {
    this.k = knobs;
    this.silenceMs = silenceMs;
    this.floorStart = floorStart(knobs);
    this.starts = [this.floorStart];
    this.stops = [silenceStop(knobs, () => this.silenceMs), lengthCut(knobs)];
    this.keep = minVoiceKeep(knobs);
    this.barge = loudBarge(knobs);
    this.count = playing;
    this.playStart = playing > 0 ? t : null;
    this.playEnd = null;
    this.playedMs = 0; // playback heard so far this session
    this.playId = playing > 0 ? 1 : 0;
    this.exemptPlay = 0;
    this.deliveredAt = -Infinity;
    this.roll = [];
    this.turn = null;
    this.lastVoiceAt = null; // the time of the last frame that was voice in a turn
    this.chains = 0; // the last cut turn's chain number
    this.cutAt = null; // when the last turn was cut and its continuation may still come
    this.cutChain = null;
    // Near-misses (GRIM-429 S3.1a): counted only while this is on, as the listener sets it in debug mode.
    this.nearMiss = false;
    this.near = null; // the stretch being counted: { reason, openedAt, frames }
  }

  // The room's floor, in dBFS: null while it is still measured. The listener carries it over to a new gate.
  get floor() {
    return this.floorStart.floor;
  }

  set floor(db) {
    this.floorStart.floor = db;
  }

  // The stretch counted so far, as an event when it was long enough, and none after.
  #nearEnds(events) {
    const near = this.near;
    this.near = null;
    if (near && near.frames * this.k.frameMs >= this.k.nearMissMs) events.push({ type: 'unopened', reason: near.reason, openedAt: near.openedAt, lengthMs: near.frames * this.k.frameMs });
  }

  // Is a reply playing now?
  get playing() {
    return this.count > 0;
  }

  // The number of streams now playing, at time t.
  playback(count, t) {
    if (count > 0 && this.count === 0) {
      this.playStart = t;
      this.playId++;
      // A line that takes a short silence begins inside an open turn (GRIM-815): what was said before it is no voice over it.
      if (this.turn) this.turn.voiceOver = 0;
      if (this.turn && !this.turn.cancelled) [this.turn.voiceBefore, this.turn.loud] = [this.turn.voice, 0];
    } else if (count === 0 && this.count > 0) {
      this.playEnd = t;
      this.playedMs += t - this.playStart;
    }
    this.count = count;
  }

  delivered(t) {
    this.deliveredAt = t;
  }

  // The listener's own short sounds that are not a reply (a spinner word): a turn
  // that begins while one plays, or soon after, is flagged `overlap` like one over
  // a reply. They do not mark a turn as after a reply.
  sound(on, t) {
    this.soundOn = on;
    if (!on) this.soundEnd = t;
  }

  // Is a turn open, with voice in it, now?
  get hearing() {
    return !!this.turn;
  }

  // Removes the frames of the last `ms` and returns them. A turn that opened in that time is dropped, and an older
  // open one now ends before it. For a mute's click, which the listener reads a moment after it was made (GRIM-599).
  takeBack(ms, t) {
    const { turn } = this;
    const frames = turn?.frames ?? this.roll;
    const n = Math.min(Math.round(ms / this.k.frameMs), frames.length);
    const since = n > 0 ? frames.splice(-n) : [];
    if (!turn || n === 0) return since;
    const before = turn.voices.at(-1);
    turn.voices = turn.voices.filter(i => i < frames.length);
    if (turn.openedAt > t - ms || turn.voices.length === 0) {
      this.turn = null;
      // It was the rest of a cut turn, which waits for one again.
      if (turn.continued) [this.cutAt, this.cutChain] = [t, turn.chain];
      return since;
    }
    turn.voice = turn.voices.length;
    turn.silent = frames.length - 1 - turn.voices.at(-1);
    this.lastVoiceAt -= (before - turn.voices.at(-1)) * this.k.frameMs;
    return since;
  }

  // The chain of a cut turn that still waits for its rest, which will not come now; null when none does.
  endCut() {
    const chain = this.cutAt === null ? null : this.cutChain;
    this.cutAt = null;
    return chain;
  }

  // The same once no voice came back within the silence that ends a turn: it was not cut mid-speech, and its chain is over.
  cutOver(t) {
    return this.cutAt !== null && t - this.cutAt > this.silenceMs ? this.endCut() : null;
  }

  // One frame; returns the events it caused: { type: 'turn', ... }, { type: 'barge' }, { type: 'stop-over' },
  // { type: 'cut-over' }, { type: 'short' } for a turn dropped under minVoiceMs, and,
  // with `nearMiss` on, { type: 'unopened' }.
  // `raw`, when an echo canceller ran, is the frame as the mic gave it (`buf` is the
  // cleaned one); `speech`, when a speech detector ran, whether the frame holds a voice
  // (null when none ran).
  frame(buf, t, raw = null, speech = true) {
    const k = this.k;
    const events = [];
    const level = levelDb(buf);
    this.level = level; // the last frame's loudness, for the meter (T16)
    const f = { level, removed: raw ? levelDb(raw) - level : 0, raw, speech, loud: false, voice: false };
    if (!this.floorStart.hear(f)) return events;
    if (!this.turn) {
      if (!this.starts.some(s => s.opens(f))) {
        const reason = this.nearMiss ? this.floorStart.missed(f) : null;
        if (reason !== this.near?.reason) {
          this.#nearEnds(events);
          if (reason) this.near = { reason, openedAt: t, frames: 0 };
        }
        if (this.near) this.near.frames++;
        this.floorStart.settle(f);
        this.roll.push(buf);
        if (this.roll.length > k.preRollFrames) this.roll.shift();
        const over = this.cutOver(t);
        if (over !== null) events.push({ type: 'cut-over', chain: over });
        return events;
      }
      // A turn is a reply to the session once any playback began after the last delivery.
      const afterReply = this.playStart !== null && this.playStart > this.deliveredAt;
      // A turn that begins over a reply, or soon after one ends, may be its echo.
      const overlap = this.count > 0 || (this.playEnd !== null && t - this.playEnd < k.echoHoldMs) || !!this.soundOn || (this.soundEnd != null && t - this.soundEnd < k.echoHoldMs);
      // The rest of a cut turn: it begins within the end-of-speech wait of the cut.
      const continued = this.cutAt !== null && t - this.cutAt <= this.silenceMs;
      // A quiet start that becomes a turn is that turn's, not a near-miss.
      this.near = null;
      this.turn = { frames: [...this.roll, buf], openedAt: t, voice: 1, voices: [this.roll.length], voiceOver: 0, loud: 0, silent: 0, afterReply, overlap, playId: this.playId, barged: false, stoppedOver: false, cancelled: false, continued, chain: continued ? this.cutChain : undefined, pauseMs: this.lastVoiceAt === null ? null : t - this.lastVoiceAt };
      this.cutAt = null;
      this.roll = [];
    } else {
      this.turn.frames.push(buf);
      if (f.voice) {
        this.turn.voice++;
        this.turn.voices.push(this.turn.frames.length - 1);
        this.turn.silent = 0;
      } else {
        this.turn.silent++;
        this.floorStart.settle(f);
      }
    }
    const turn = this.turn;
    if (f.voice) this.lastVoiceAt = t;
    const play = this.count > 0 ? { ms: t - this.playStart, heardMs: this.playedMs + (t - this.playStart) } : null;
    if (this.barge.frame(turn, f, play, this.floor)) {
      turn.barged = true;
      events.push({ type: 'barge' });
    }
    if (this.barge.stops(turn, play)) {
      turn.stoppedOver = true;
      events.push({ type: 'stop-over' });
    }
    const stop = this.stops.find(s => s.stops(turn, f));
    if (stop) {
      const cut = stop.kind === 'cut';
      const length = turn.frames.length * k.frameMs;
      this.turn = null;
      if (cut) {
        this.cutAt = t;
        this.cutChain = turn.chain ?? ++this.chains;
      }
      const voiceMs = turn.voice * k.frameMs;
      const kept = this.keep.keeps(turn);
      // The closing quiet that this turn does not carry starts the next one: speech that the detector had not noticed yet
      // may be in it (GRIM-231).
      const left = kept ? Math.max(0, turn.silent - 10) : turn.silent;
      this.roll = turn.frames.slice(turn.frames.length - Math.min(left, k.preRollFrames));
      if (kept) {
        let first = false;
        if (turn.afterReply && this.exemptPlay !== turn.playId) {
          first = true;
          this.exemptPlay = turn.playId;
        }
        events.push({
          type: 'turn',
          pcm: Buffer.concat(turn.frames.slice(0, turn.frames.length - left)),
          openedAt: turn.openedAt,
          voiceMs,
          lengthMs: length,
          afterReply: turn.afterReply,
          overlap: turn.overlap,
          nearLine: turn.overlap || this.playId !== turn.playId, // or a line began while it was heard
          firstAfterReply: first,
          barged: turn.barged,
          voiceOver: { from: this.playStart, ms: turn.voiceOver * k.frameMs }, // its voice over the last line, and when that began (GRIM-815)
          // How much of the turn passed the person test, when the canceller ran; null when none did (GRIM-510 S3).
          personMs: turn.cancelled ? turn.loud * k.frameMs : null,
          silenceMs: this.silenceMs,
          waitMs: turn.silent * k.frameMs, // the silence counted since the last voice
          pauseMs: turn.pauseMs, // from this mic's last voice before the turn to the turn's first; null for its first turn
          lastVoiceAt: this.lastVoiceAt,
          cut,
          continued: turn.continued,
          chain: cut ? this.cutChain : turn.chain,
        });
      } else {
        // Too little voice to be a turn: it is dropped, and said, for the turn trace (GRIM-429 S3.1).
        events.push({ type: 'short', openedAt: turn.openedAt, voiceMs, lengthMs: length, waitMs: turn.silent * k.frameMs, pauseMs: turn.pauseMs });
        // The rest of a cut turn was too short to be one: the chain is over here.
        if (!cut && turn.continued) events.push({ type: 'cut-over', chain: turn.chain });
      }
    }
    return events;
  }
}

// The words of a turn, lowercased, with punctuation taken out.
const words = text =>
  String(text)
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// What the speech-to-text model delivers out of silence or room noise (T5): a
// lone "you", a filler, a sound tag such as [BLANK_AUDIO], or nothing but
// punctuation. Such a turn is dropped before it is queued. A word a person
// could mean, yes and no and a stop word included, is never in this set.
const FRAGMENTS = new Set(['you', 'uh', 'um', 'uhm', 'er', 'erm', 'hmm', 'hm', 'mm', 'huh', 'ah', 'thank you', 'thanks for watching', 'thank you for watching']);
// The backchannels of references/tuning.md, "Backchannels" (GRIM-429 S6.2a): alone, they are not a
// request. "Yeah" and "yep" are not among them: they count as a yes. A test holds the two lists together.
export const BACKCHANNELS = ['mhm', 'uh huh', 'okay', 'ok', 'right', 'sure', 'got it', 'go on', "d'accord", 'genau', 'alles klar', 'vale', 'claro', 'tá bom', 'certo', 'va bene', 'oké', 'precies'];

// Does the turn hold no word beyond backchannels and fragments (GRIM-429 S6.2)? Such a turn heard
// over a line does not stop it. At each word the longest phrase that fits is taken, so "uh huh" before "uh".
const NOT_A_REQUEST = [...new Set([...BACKCHANNELS.map(words), ...FRAGMENTS])].map(p => p.split(' ')).sort((a, b) => b.length - a.length);
export function isBackchannel(text) {
  if (isFragment(text)) return true;
  const w = words(text).split(' ');
  for (let i = 0; i < w.length; ) {
    const phrase = NOT_A_REQUEST.find(p => p.every((x, j) => w[i + j] === x));
    if (!phrase) return false;
    i += phrase.length;
  }
  return true;
}

export function isFragment(text) {
  const t = String(text).trim();
  if (!t) return true;
  if (/^[\[(][^\])]{0,40}[\])]$/.test(t)) return true;
  const w = words(t);
  return w === '' || FRAGMENTS.has(w);
}

// The person's own mic words (T11): the whole turn says mute or unmute.
const MUTE = new Set(['mute', 'mute mic', 'mute the mic', 'mute microphone', 'mute the microphone']);
const UNMUTE = new Set(['unmute', 'un mute', 'unmute mic', 'unmute the mic', 'unmute microphone', 'unmute the microphone']);
export const isMuteWord = text => MUTE.has(words(text));
export const isUnmuteWord = text => UNMUTE.has(words(text));

// Does the text end a sentence? A turn that does not may be a turn cut at a breath.
export const isComplete = text => /[.?!…]["')\]]*$/.test(String(text).trim());

// At most this many parts of one cut turn are joined (about three minutes of talk).
const MAX_CUT_JOINS = 6;

// A turn cut at a breath is joined to the next one (T10). Pure: time comes in
// with each call. A turn that ends a sentence, a stop word and a reply to the
// session's own speech are never held, and any of them lets a held turn go first.
// A turn the gate cut for length (`cut`) is always held for its continuation
// (`continued`, same `chain`), whatever its punctuation, and the two are one turn
// when they go: nothing the person said is split off or lost. The held part goes
// when the gate says the chain is over and no text of it is due (`flush`), or at cutJoinMs.
export class Joiner {
  constructor(knobs = KNOBS) {
    this.k = knobs;
    this.hold = null;
    this.deadline = null;
  }

  take() {
    const held = this.hold;
    this.hold = null;
    this.deadline = null;
    return held;
  }

  // Items to queue now, in order.
  offer(item, now) {
    // Words of two speakers are never one turn: a held turn from another mic goes on alone first (docs/spec/incantation/03-modules.md).
    // Nor are words from before a mute and after it.
    if (this.hold && ((this.hold.tag ?? null) !== (item.tag ?? null) || this.hold.muteAt !== item.muteAt)) return [this.take(), ...this.offer(item, now)];
    const chained = !!item.continued && !!this.hold?.cut;
    if (!chained && !item.cut && (item.exempt || item.afterReply)) return [...(this.hold ? [this.take()] : []), item];
    // A joined turn keeps the languages of both its parts (incantation C61), and the later wait for a copy from a phone.
    const merged = this.hold ? { ...this.hold, to: item.to, holdUntil: Math.max(this.hold.holdUntil ?? 0, item.holdUntil ?? 0), parts: [...(this.hold.parts ?? []), ...(item.parts ?? [])], text: `${this.hold.text} ${item.text}`, joins: this.hold.joins + 1, at: item.at, waitMs: item.waitMs, cut: !!item.cut, chain: item.chain ?? this.hold.chain, langs: [...new Set([...(this.hold.langs ?? []), ...(item.langs ?? [])])], backchannel: !!this.hold.backchannel && !!item.backchannel, roomTalk: !!this.hold.roomTalk && !!item.roomTalk } : { ...item, joins: 0, cut: !!item.cut };
    if (item.cut && merged.joins < MAX_CUT_JOINS) {
      this.hold = merged;
      this.deadline = now + this.k.cutJoinMs;
      return [];
    }
    // Smart Turn judged it and its hold ran out, finished-sounding or not: the text's punctuation has no say (GRIM-599).
    if (item.ranOut || isComplete(merged.text) || merged.joins >= this.k.maxJoins || merged.text.length >= this.k.maxText - 100) {
      this.hold = null;
      this.deadline = null;
      return [merged];
    }
    this.hold = merged;
    this.deadline = now + this.k.joinMs;
    return [];
  }

  // The held turn, once its wait is over.
  due(now) {
    return this.hold && now >= this.deadline ? [this.take()] : [];
  }

  // The held turn now, when it is for `chain` (any, when none is named): its
  // continuation will not come, or has failed.
  flush(now, chain) {
    return this.hold && (chain === undefined || this.hold.chain === chain) ? [this.take()] : [];
  }

  nextAt() {
    return this.hold ? this.deadline : null;
  }
}

// Heard text waiting for a waiter: at most 20 turns, none older than 5 minutes,
// deliveries held to 4 a minute except for the turns that are never held.
export class HeardQueue {
  constructor(knobs = KNOBS) {
    this.k = knobs;
    this.items = [];
    this.dropped = 0;
    this.deliveries = [];
    this.isOwed = false;
  }

  // The session was told to read these turns first, so the limit no longer keeps them back, until none is left (GRIM-335).
  owe() {
    this.isOwed = this.items.length > 0;
  }

  push(item) {
    if (!this.items.length) this.isOwed = false;
    this.items.push(item);
    while (this.items.length > this.k.queueMax) {
      this.items.shift();
      this.dropped++;
    }
  }

  age(now) {
    const before = this.items.length;
    this.items = this.items.filter(i => now - i.at <= this.k.ageMs);
    this.dropped += before - this.items.length;
  }

  held(now) {
    this.deliveries = this.deliveries.filter(d => now - d < 60_000);
    return this.deliveries.length >= this.k.perMinute;
  }

  // Can a delivery go now? A turn that is never held lets the whole queue go.
  ready(now) {
    this.age(now);
    if (!this.items.length) return false;
    return this.isOwed || this.items.some(i => i.exempt) || !this.held(now);
  }

  // When the cap lifts, for a waiter that is waiting on it; null when it is not the cap.
  nextAt(now) {
    this.age(now);
    if (!this.items.length || !this.held(now)) return null;
    return Math.min(...this.deliveries) + 60_000;
  }

  take(now) {
    const exempt = this.items.some(i => i.exempt);
    const turns = this.items;
    const dropped = this.dropped;
    this.items = [];
    this.dropped = 0;
    if (!exempt) this.deliveries.push(now);
    return { turns, dropped };
  }
}
