// The spinner word said while the chat thinks: made ahead in each chat's voice, played, and known when a mic hears it back.
// The exported `makeCues` makes what this file holds; the `makeCues` inside it makes one chat's clips,
// and `voice` there is the voice that speaks them.
import { LANGUAGES } from '../languages/index.mjs';
import { normalizeSpeech } from '../engines/sherpa.mjs';
import { FAMILIAR_PRESETS, RETIRED_CUES, WISP_CUES, cleanCueText } from '../lib.mjs';

// Every spinner word the listener has had, the retired ones too (W3, W6, S5.2; incantation C56).
export const SPINNERS = [...WISP_CUES, ...RETIRED_CUES];
const cueKey = text => String(text).normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();
const SPINNER_KEYS = new Set(SPINNERS.map(cueKey));
const presetOf = s => (s?.preset && Object.hasOwn(FAMILIAR_PRESETS, s.preset) ? s.preset : 'wisp');
const starterCues = s => (Array.isArray(s?.cues) ? s.cues : FAMILIAR_PRESETS[presetOf(s)].cues);
const customCues = s => (Array.isArray(s?.customCues) ? s.customCues.filter(c => c?.on).map(c => c.text) : []);
/** Active cue phrases from current settings (preset starter cues + enabled custom cues). */
const activeCueTexts = s => [...starterCues(s), ...customCues(s)];
/** The preset's words in an added language: all of them when any of its English ones is on, else none (GRIM-823). */
const cueTextsIn = (s, lang) => (starterCues(s).length ? LANGUAGES.find(language => language.code === lang).words.cues[presetOf(s)] : []);
/** An index into `n` spinner words, never `last` again while there is another. */
export function pickSpinner(n, last, rand = Math.random) {
  if (n <= 1) return 0;
  const skip = last >= 0 && last < n;
  const i = Math.min(Math.floor(rand() * (skip ? n - 1 : n)), skip ? n - 2 : n - 1);
  return skip && i >= last ? i + 1 : i;
}
// A WAV with `ms` of silence in front (the player loses its first moment while it
// opens the device). Anything that is not a plain 44-byte-header PCM WAV is returned as it came.
export function leadSilence(wav, ms = 150) {
  if (!Buffer.isBuffer(wav) || wav.length <= 44 || wav.toString('latin1', 0, 4) !== 'RIFF' || wav.toString('latin1', 36, 40) !== 'data') return wav;
  const pad = Buffer.alloc(Math.round((wav.readUInt32LE(24) * ms) / 1000) * wav.readUInt16LE(22) * 2);
  const data = Buffer.concat([pad, wav.subarray(44)]);
  const head = Buffer.from(wav.subarray(0, 44));
  head.writeUInt32LE(36 + data.length, 4);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

// `voice` holds what is never replaced, so it may be taken apart; `state` in it may not. `parts` is not full yet when this
// runs: write `parts.<part>.<function>()` where it is used, and never take one out up here.
export function makeCues(voice, parts) {
  const { clock, cues, gate, joiner, knobs, room, state } = voice;

  let cueGen = 0;
  let cueEchoKeys = new Set(SPINNER_KEYS);
  const recentCueEcho = []; // { key, at } for 4 s on clock()
  const isRecentCueEcho = (text, at = clock()) => {
    const k = cueKey(text);
    if (!k) return false;
    return recentCueEcho.some(e => at - e.at >= -500 && at - e.at <= 4000 && e.key === k);
  };
  const isCueEcho = text => {
    const k = cueKey(text);
    if (!k) return false;
    if (cueEchoKeys.has(k)) return true;
    return isRecentCueEcho(text);
  };

  // The spinner word (S5.2): one of the cues that the settings name. None on a muted voice, and it never
  // counts in `plays`. It may play over a line.
  const playSpinner = by => {
    // Until those of an added language are made, the English ones play: nobody waits in silence while it loads.
    const set = cues[by].others?.[parts.languages.talksIn()] ?? cues[by];
    const { clips, keys, last } = set;
    if (state.voiceMuted || state.ending || !parts.speak.player.available || state.spinner || !clips.length) return;
    const picked = (set.last = pickSpinner(clips.length, last));
    let handle = null;
    try {
      handle = parts.speak.player.play(clips[picked]);
    } catch {
      handle = null;
    }
    if (!handle) return;
    const playedKey = keys[picked];
    if (playedKey) {
      recentCueEcho.push({ key: playedKey, at: clock() });
      while (recentCueEcho.length > 8) recentCueEcho.shift();
    }
    state.spinner = handle;
    parts.mic.allGates.sound(true, clock());
    handle.done.then(() => {
      if (state.spinner !== handle) return;
      state.spinner = null;
      parts.mic.allGates.sound(false, clock());
    });
  };

  // Cuts it off, and the gates hear at once that it is over.
  const endSpinner = () => {
    if (!state.spinner) return;
    state.spinner.stop();
    state.spinner = null;
    parts.mic.allGates.sound(false, clock());
  };

  // The cue waits until the person has been quiet for cueMs and their turn has gone (GRIM-599),
  // so none plays while they only pause. Speech on any mic, or a line of the session's, comes
  // first and there is none. The text may still be on its way then: `settle`, in hear.mjs, takes the cue back
  // through `noCue`, for a mute word, a stop word, a fragment, a failed transcript, or our own sound heard back.
  // It plays whatever began the turn (a quick answer inside the echo window, talk over a line).
  // A turn the gate cut for length is no stop (GRIM-51): its cue comes with the end of the rest,
  // or when the gate says no rest came. A muted mic skips it (and a muted voice plays nothing).
  const gateOf = phone => (phone ? phone.gate : gate);
  const armCue = (turn, phone) => (state.cue = { turn, chain: turn.chain, phone, lastVoiceAt: turn.lastVoiceAt, before: state.cue });
  const armChainCue = (chain, phone) => (state.cue = { turn: null, chain, phone, lastVoiceAt: gateOf(phone).lastVoiceAt, before: state.cue });
  const checkCue = () => {
    while (state.cue && !state.cue.phone && parts.mutes.silenced()) state.cue = state.cue.before; // a mute here takes no cue from a phone
    if (!state.cue) return;
    // What this computer hears while it is muted is nobody's turn.
    if (parts.phones.phonesHearing() || (gate.hearing && !parts.mutes.silenced()) || gateOf(state.cue.phone).lastVoiceAt !== state.cue.lastVoiceAt) return void (state.cue = null);
    if (parts.hear.pcHold.turns.some(turn => !parts.mutes.isMutedTurn(turn)) || parts.hear.phonesHolding() || clock() - state.cue.lastVoiceAt < knobs.cueMs) return;
    // With a chat in the room the cue is in the voice of the one that answers, so it waits until the turn is placed.
    if (room.isShared && (state.unheard > 0 || state.incoming.length > 0 || joiner.hold)) return;
    if (state.previewing || state.asking) return; // it plays once the one that is tried out, or the word that asks for a turn, is over
    state.cue = null;
    const by = room.isShared ? state.cueFor : 'room';
    if (Object.hasOwn(cues, by)) playSpinner(by);
  };
  // The turn turned out to be nothing to cue: a cue that it replaced is due again.
  const dropCue = turn => {
    const isIts = c => c.turn === turn || (turn.chain !== undefined && c.chain === turn.chain);
    const rest = [];
    for (let c = state.cue; c; c = c.before) if (!isIts(c)) rest.push(c);
    state.cue = rest.reduceRight((before, c) => ({ ...c, before }), null);
  };
  const noCue = turn => {
    dropCue(turn);
    state.spinner?.stop();
  };

  // After `ready` (and on `reload`), synthesize active cues into local arrays and swap atomically via cueGen.
  // A chat that joins gets its own, in its voice.
  const makeCues = async (by, voice) => {
    const gen = cueGen;
    const isStale = () => state.finished || gen !== cueGen || (by !== 'room' && !room.joined.has(by));
    const clips = [];
    const keys = [];
    cues[by] ??= { clips: [], keys: [], last: -1 };
    const texts = activeCueTexts(state.settings);
    for (const line of texts) {
      if (isStale()) return;
      const wav = await Promise.resolve(voice ? state.engine.synthesize(line, voice) : state.engine.synthesize(line)).catch(() => null);
      if (isStale()) return;
      if (wav) {
        clips.push(leadSilence(wav));
        keys.push(cueKey(line));
      }
    }
    if (isStale()) return;
    cues[by] = { clips, keys, last: -1, others: cues[by].others ?? {} }; // the old ones play until theirs are made
    cueEchoKeys = new Set([...texts, ...parts.languages.ready().flatMap(lang => cueTextsIn(state.settings, lang))].map(cueKey).filter(Boolean));
    for (const lang of parts.languages.ready()) await makeCuesIn(lang, by);
  };
  // The same for a conversation in an added language: the preset's words in it, and the person's own as they are in `cues`.
  const makeCuesIn = async (lang, by) => {
    const gen = cueGen;
    const own = new Set(customCues(state.settings).map(cueKey));
    const clips = [];
    const keys = [];
    for (const line of cueTextsIn(state.settings, lang)) {
      const wav = await parts.languages.say(line, { by }, lang).catch(() => null);
      if (state.finished || gen !== cueGen || !Object.hasOwn(cues, by)) return;
      if (!wav) continue;
      clips.push(leadSilence(wav));
      keys.push(cueKey(line));
      cueEchoKeys.add(cueKey(line));
    }
    cues[by].keys.forEach((key, i) => {
      if (!own.has(key)) return;
      clips.push(cues[by].clips[i]);
      keys.push(key);
    });
    (cues[by].others ??= {})[lang] = { clips, keys, last: -1 };
  };
  /** Called once a language has loaded. */
  const makeIn = async lang => {
    for (const by of Object.keys(cues)) await makeCuesIn(lang, by);
  };
  const makeSpinners = async () => {
    cueGen++;
    await makeCues('room');
    for (const { key, voice } of [...room.joined.values()]) await makeCues(key, voice);
  };

  const previewCue = async rawText => {
    if (state.voiceMuted) return 'voice-muted\n';
    if (state.current || state.playing > 0 || parts.speak.isSaying() || state.spinner || state.previewing || state.asking) return 'busy\n';
    if (typeof rawText !== 'string' || rawText.length > 128) return 'preview-failed\n';
    const cleaned = cleanCueText(rawText);
    const len = Array.from(cleaned).length;
    if (len < 1 || len > 28) return 'preview-failed\n';
    const norm = normalizeSpeech(cleaned);
    if (!norm) return 'preview-failed\n';
    state.previewing = true;
    try {
      const wav = await Promise.resolve(state.engine.synthesize(norm)).catch(() => null);
      if (!wav || state.finished || state.voiceMuted || state.current || state.playing > 0 || parts.speak.isSaying() || state.spinner) {
        return state.voiceMuted ? 'voice-muted\n' : 'preview-failed\n';
      }
      const k = cueKey(cleaned);
      if (k) {
        recentCueEcho.push({ key: k, at: clock() });
        while (recentCueEcho.length > 8) recentCueEcho.shift();
      }
      const heardWav = leadSilence(wav);
      let handle = null;
      try {
        // PC-only playback: never broadcast to phones (incantation C56).
        handle = state.micFrom === 'page' && state.phonePipe?.isJoined() ? state.phonePipe.playPcOnly(heardWav) : parts.speak.playHere(wav, heardWav);
      } catch {
        handle = null;
      }
      if (!handle) return 'preview-failed\n';
      parts.mic.allGates.sound(true, clock());
      try {
        const outcome = await handle.done;
        return outcome === false || outcome === 'failed' ? 'preview-failed\n' : 'previewed\n';
      } finally {
        parts.mic.allGates.sound(false, clock());
      }
    } finally {
      state.previewing = false;
    }
  };

  return { isRecentCueEcho, isCueEcho, endSpinner, armCue, armChainCue, checkCue, dropCue, noCue, makeCues, makeIn, makeSpinners, previewCue };
}
