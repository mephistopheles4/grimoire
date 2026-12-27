// Which language the listener speaks (GRIM-823; ADR 0050): the voice of each line, French's
// loading at the first French turn, and what happens when it can't speak. Until that turn every line is English and no
// French process runs. The engine holds the French part as `french()`: null without one.
import { answerFor, voiceLanguage } from '../lib.mjs';
import { furthestVoice } from '../french-voices.mjs';
import { FRENCH_LOST, FRENCH_PROGRESS } from '../french-words.mjs';

// A line of this many words or fewer goes by the language last heard: too short to tell by its words.
const SHORT = 4;
const wordsOf = text => text.toLowerCase().match(/[\p{L}\p{N}]+(?:[.-][\p{L}\p{N}]+)*['’]?/gu) ?? [];
const FRENCH_ONLY = new Set("le la les un une des du je tu il elle nous vous est sont et ou que qui pas ne dans pour avec sur c' j' l' d' n' qu' s'".split(' '));
const ENGLISH_ONLY = new Set("the is are was i i' you it to of and in for my your we have has do not with that this there done".split(' '));
const countOf = (text, small) => wordsOf(text).filter(word => small.has(word.replace('’', "'"))).length;
/** Without the French worker, which tells the two apart: is this line French? Two of its small words say so. */
export const looksFrench = text => countOf(text, FRENCH_ONLY) >= 2;
const looksEnglish = text => countOf(text, ENGLISH_ONLY) > 0;

// `voice` holds what is never replaced, so it may be taken apart; `state` in it may not. `parts` is not full yet when this
// runs: write `parts.<part>.<function>()` where it is used, and never take one out up here.
export function makeLanguages(voice, parts) {
  const { clock, knobs, room, state } = voice;

  let last = null; // the language last heard
  let loading = null; // from the first French turn on
  let isReady = false;
  let isLost = false; // French can't speak until the next start
  let isTold = false; // and the person has heard so
  const toldFrench = new Set(); // the chats, by key, whose last delivery told them to answer in French
  const voices = new Map(); // the French voice of each joined chat, by its key
  const progress = { job: null, count: 0, at: 0, next: 0 };

  const french = () => state.engine.french?.() ?? null;
  /** Can a line be said in this language, beside the main voice's? */
  const speaks = lang => lang === 'fr' && !isLost && french()?.isWhole === true;
  const isFrench = () => last === 'fr' && speaks('fr');

  const lose = () => {
    if (isLost || state.finished) return;
    isLost = true;
    isReady = false;
    tell();
  };
  // A muted voice, or a person who talks on, can keep it from playing: the next French turn tries again.
  const tell = () => parts.speak.sayOwn(FRENCH_LOST, () => isTold, { starts: () => (isTold = true) });
  const load = async part => {
    if (!(await part.load().catch(() => false))) return lose();
    if (state.finished) return;
    isReady = true;
    // Each is made alone, after the one before, so the first line waits for one of them at most.
    parts.cues.makeFrench().then(() => parts.askTurn.prepare()).catch(() => {});
  };
  /** A turn that is kept. The first French one loads the voice. */
  const heard = lang => {
    if (lang === null) return;
    if (isReady && french().isOver()) lose();
    last = lang;
    if (lang !== 'fr') return;
    if (isLost && !isTold) return tell();
    if (loading || isLost) return;
    const part = french();
    if (!part) return;
    if (part.isWhole) loading = load(part);
    else lose();
  };

  /** The languages of a turn, for the answer's. With French here, words said over a line (`isBackchannel`) keep the talk in its language. */
  const turnLangs = (lang, isBackchannel) => {
    if (isBackchannel && speaks('fr')) return last === 'fr' ? ['fr'] : [];
    return lang ? [lang] : [];
  };

  // The room's own chat has the picked voice, and each other one the voice furthest in pitch from those in use.
  const voiceOf = by => {
    const { voice: picked, voices: here } = french();
    if (by === 'room') return picked;
    if (!voices.has(by)) {
      for (const key of voices.keys()) if (!room.joined.has(key)) voices.delete(key);
      voices.set(by, furthestVoice(here, [picked, ...voices.values()]) ?? picked);
    }
    return voices.get(by);
  };
  /** A line in a chat's French voice, or null. */
  const sayFrench = async (text, by) => {
    await loading;
    if (!isReady) return null;
    const wav = await french().say(text, voiceOf(by));
    if (french().isOver()) lose();
    return wav;
  };

  /** A text in one chat's voice for that language. `own` is its English voice, none for the room's own chat. */
  const say = async (text, { by, voice: own }, lang) => {
    if (lang === 'fr') return sayFrench(text, by);
    return own ? state.engine.synthesize(text, own) : state.engine.synthesize(text);
  };

  // The language of a line, by its own words, or null for a French one that nobody can say.
  const languageOf = async ({ by, text }) => {
    if (by === null) return 'en';
    // With French lost, the English voice still gets what looks English. A chat that was told to answer in French may still
    // do so, until its next delivery: then a line has to show that it is English.
    const withoutFrench = () => (isLost && (looksFrench(text) || (toldFrench.has(by) && !looksEnglish(text))) ? null : 'en');
    if (!loading) return withoutFrench();
    await loading;
    if (isReady) {
      const lang = wordsOf(text).length <= SHORT ? last : await french().which(text);
      if (!french().isOver()) return lang === 'fr' ? 'fr' : 'en';
      lose();
    }
    return withoutFrench();
  };
  /** The audio of a line, in the voice that its words ask for, or null. `line.lang` says which that was. */
  const make = async line => {
    line.lang = await languageOf(line);
    return line.lang && say(line.text, line, line.lang);
  };

  /** A chat gets a delivery, which tells it to answer in this language. */
  const told = (by, lang) => void (lang === 'fr' ? toldFrench.add(by) : toldFrench.delete(by));
  /** The language to answer in, for the turns' languages. */
  const answerIn = langs => answerFor(langs, voiceLanguage(state.settings.profile), speaks('fr') ? ['fr'] : []);

  // The French progress lines: the first at the first progress check, the next a minute later, then one every two minutes, even
  // when the step changes. A line of the chat's or a turn heard begins another job.
  /** The French progress line that is due now, or null. */
  const progressDue = job => {
    if (progress.job !== job) Object.assign(progress, { job, count: 0 });
    const gap = [0, knobs.frenchAgainMs, knobs.frenchLaterMs][Math.min(progress.count, 2)];
    return clock() - progress.at >= gap || progress.count === 0 ? FRENCH_PROGRESS[progress.next % FRENCH_PROGRESS.length] : null;
  };
  const progressSaid = () => {
    progress.count++;
    progress.next++;
    progress.at = clock();
  };

  return { speaks, isFrench, isReady: () => isReady, heard, turnLangs, say, sayFrench, make, answerIn, told, progressDue, progressSaid };
}
