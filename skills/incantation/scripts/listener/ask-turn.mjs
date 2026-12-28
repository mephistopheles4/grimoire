// Wisp asks for a turn (GRIM-815): in a group room, an answer that waits while people talk is led in by a small word in its
// chat's own voice, and then goes in the next short silence. With nobody else's phone in the room no word is made or said,
// and a line waits as `speak.mjs` says.
import { isClosing } from '../gate.mjs';
import { wavSamples } from '../stream.mjs';
import { LANGUAGES } from '../languages/index.mjs';
import { leadSilence } from './cues.mjs';

/** The words, taken in order. The owner chose them by ear. The tests and the README name some of them. */
export const ASK_WORDS = Object.freeze(['Hey!', 'Oh!', 'Um...', 'Ooh!']);

const WORDS = { en: ASK_WORDS, ...Object.fromEntries(LANGUAGES.map(({ code, words }) => [code, words.ask])) };

const SOFTER = 10 ** (-5 / 20); // a word is this much under the answer it asks for
const SPEECH = 0.01 * 32768; // a stretch of sound louder than this holds speech
const MAX_GAIN = 4;
const keyOf = text => String(text).toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();

// How loud the speech in some samples is: the quiet in it does not count. 0 with none.
function loudness(samples, rate) {
  const size = Math.round(rate * 0.02);
  let sum = 0;
  let count = 0;
  for (let i = 0; i + size <= samples.length; i += size) {
    let part = 0;
    for (let j = i; j < i + size; j++) part += samples[j] ** 2;
    if (part / size < SPEECH ** 2) continue;
    sum += part;
    count += size;
  }
  return count ? Math.sqrt(sum / count) : 0;
}

/** The word as it plays before `answer`: cut to its sound, so the silence after it is counted from its end, and a little
 *  softer than the answer. One that can't be read comes back as it was. */
export function softWord(word, answer) {
  const read = wavSamples(word);
  if (!read) return word;
  const { samples, rate } = read;
  const first = samples.findIndex(s => Math.abs(s) > SPEECH);
  if (first < 0) return word;
  const last = samples.findLastIndex(s => Math.abs(s) > SPEECH);
  const from = Math.max(0, first - Math.round(rate * 0.04));
  const part = samples.subarray(from, Math.min(samples.length, last + Math.round(rate * 0.12)));
  const line = wavSamples(answer);
  const wanted = line ? loudness(line.samples, line.rate) * SOFTER : 0;
  const own = loudness(part, rate);
  const gain = wanted && own ? Math.min(wanted / own, MAX_GAIN) : 1;
  const fade = rate * 0.05;
  const out = Buffer.concat([word.subarray(0, 44), Buffer.alloc(part.length * 2)]);
  out.writeUInt32LE(36 + part.length * 2, 4);
  out.writeUInt32LE(part.length * 2, 40);
  part.forEach((s, i) => out.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(s * gain * Math.min(1, (part.length - i) / fade)))), 44 + i * 2));
  return leadSilence(out);
}

// `voice` holds what is never replaced, so it may be taken apart; `state` in it may not. `parts` is not full yet when this
// runs: write `parts.<part>.<function>()` where it is used, and never take one out up here.
export function makeAskTurn(voice, parts) {
  const { clock, gate, joiner, knobs, phones, room, state } = voice;

  const made = Object.fromEntries(Object.keys(WORDS).map(lang => [lang, new Map()])); // by language: each chat's words, by its key, in the order of ASK_WORDS
  let askedAt = -Infinity; // when the last word was due, whichever chat's answer it was for
  let endedAt = -Infinity;
  let lastWord = -1; // the word said last, whoever said it
  const said = []; // the last words that played: { key, from, to }

  // Makes the words of each chat that has none yet, in the voices that its lines are in. Called when a room becomes a group,
  // when a chat joins and when a language has loaded. A chat keeps its voice while it is in, and a new voice for the room is a new listener.
  const prepare = async () => {
    if (!parts.phones.isGroupRoom() || !state.isWarm) return;
    for (const { key, voice: own } of [{ key: 'room' }, ...room.joined.values()]) {
      for (const lang of ['en', ...parts.languages.ready()]) {
        if (made[lang].has(key)) continue;
        const wavs = [];
        made[lang].set(key, wavs);
        for (const word of WORDS[lang]) {
          if (state.finished) return;
          wavs.push(await parts.languages.say(word, { by: key, voice: own }, lang).catch(() => null));
        }
      }
    }
  };

  /** The room's own English words again: its voice has changed. The old ones play until then. */
  const remakeOwn = async () => {
    const old = made.en.get('room');
    if (!old) return;
    const wavs = [];
    for (const word of WORDS.en) wavs.push(await parts.languages.say(word, { by: 'room' }, 'en').catch(() => null));
    if (!state.finished) made.en.set('room', wavs);
  };

  const openGates = () => [...(parts.mutes.silenced() ? [] : [gate]), ...[...phones.values()].map(phone => phone.gate)];
  const isShortSilence = () => clock() - Math.max(endedAt, ...openGates().map(g => g.lastVoiceAt ?? -Infinity)) >= knobs.askGapMs;
  // Kept words that may be for a chat and have not reached one yet: they go before the answer.
  const hasWordsForChat = () => [...state.incoming, ...(joiner.hold ? [joiner.hold] : [])].some(item => !item.roomTalk && !item.backchannel);

  /** May this line go now, though a turn is still being heard? */
  const isOpen = line =>
    line.mayTake === true && parts.phones.isGroupRoom() && !state.asking && !hasWordsForChat() && isShortSilence();

  /** Must a line wait though no turn is open? Between the parts of a talk that a gate cut for its length the person may only
   *  be breathing, and after its word a line leaves the silence that it asked for. */
  const isTooSoon = line => line.by !== null && parts.phones.isGroupRoom() && (line.asks > 0 || openGates().some(g => g.cutAt !== null)) && !isShortSilence();

  const finishWord = () => {
    state.asking = null;
    endedAt = said.at(-1).to = clock();
    parts.mic.allGates.sound(false, clock());
  };
  // Says the next word that is ready in the chat's voice. With none, or when it can't play, the ask counts all the same.
  const play = (line, answer) => {
    endedAt = clock();
    const words = WORDS[line.lang];
    const wavs = made[line.lang].get(line.by) ?? [];
    const next = ASK_WORDS.map((_, i) => (lastWord + 1 + i) % ASK_WORDS.length).find(i => i !== lastWord && wavs[i]);
    if (next === undefined || !parts.speak.player.available) return;
    let handle = null;
    try {
      handle = parts.speak.player.play(softWord(wavs[next], answer));
    } catch {
      handle = null;
    }
    if (!handle) return;
    lastWord = next;
    said.push({ key: keyOf(words[next]), from: clock(), to: Infinity });
    while (said.length > 4) said.shift();
    state.asking = handle;
    parts.mic.allGates.sound(true, clock());
    handle.done.then(() => {
      if (state.asking === handle) finishWord();
    });
  };

  /** Called while talk alone keeps a chat's line back, with its audio: says the word when it is due. An answer that is due
   *  while the room's limit holds the word back takes the next silence too, since the room was asked just before. Nor is
   *  a word said into a silence that is long enough already. */
  const askWhenDue = (line, answer) => {
    if (line.by === null || !parts.phones.isGroupRoom() || state.voiceMuted || state.ending || state.finished) return;
    line.talkSince ??= clock();
    if (clock() - line.talkSince < knobs.askAfterMs) return;
    line.mayTake = true;
    if (isShortSilence()) return;
    if (state.asking || (line.asks ?? 0) >= knobs.askMax || clock() - askedAt < knobs.askEveryMs) return;
    line.asks = (line.asks ?? 0) + 1;
    askedAt = clock();
    play(line, answer);
  };

  /** Is a turn our own word, heard back by a mic? A recognizer may write our short word as another one, so one word that
   *  ends while it sounds, or within askEchoMs, counts as it. Two words do not: "not now" is a person. The caller keeps names. */
  const isWord = (heard, text) => {
    const key = keyOf(text);
    if (isClosing(text)) return false;
    return said.some(word => heard.openedAt >= word.from && (
      (heard.lastVoiceAt <= word.to + knobs.askEchoMs && !key.includes(' '))
      || (key === word.key && heard.openedAt <= word.to + knobs.echoHoldMs)));
  };

  /** Cuts the word off, and the gates hear at once that it is over. */
  const end = () => {
    if (!state.asking) return;
    state.asking.stop();
    finishWord();
  };

  return { prepare, remakeOwn, isOpen, isTooSoon, askWhenDue, isWord, end };
}
