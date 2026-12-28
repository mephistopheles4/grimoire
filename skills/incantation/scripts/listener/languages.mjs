// Which language the listener speaks (GRIM-823; ADR 0050): the voice of each line, the loading of a language at its first
// turn, and what happens when it can't speak. Until the first turn in an added language every line is English and no
// process of theirs runs, but the one that a picked voice of Pocket TTS's English needs. `lang` is a language's code everywhere here.
import { answerFor, voiceLanguage } from '../lib.mjs';
import { LANGUAGES, furthestVoice, lostLine } from '../languages/index.mjs';

// A line of this many words or fewer goes by the language last heard: too short to tell by its words.
const SHORT = 4;
const wordsOf = text => text.toLowerCase().match(/[\p{L}\p{N}]+(?:[.-][\p{L}\p{N}]+)*['’]?/gu) ?? [];
const ENGLISH_ONLY = new Set("the is are was i i' you it to of and in for my your we have has do not with that this there done".split(' '));
const smallWords = new Map(LANGUAGES.map(language => [language.code, new Set(language.small.split(' '))]));
const countOf = (text, small) => wordsOf(text).filter(word => small.has(word.replace('’', "'"))).length;
/** Without the worker, which tells the languages apart: is this line in that one? Two of its small words say so. */
export const looksLike = (lang, text) => countOf(text, smallWords.get(lang)) >= 2;
const looksEnglish = text => countOf(text, ENGLISH_ONLY) > 0;
const dataOf = lang => LANGUAGES.find(language => language.code === lang);

// `voice` holds what is never replaced, so it may be taken apart; `state` in it may not. `parts` is not full yet when this
// runs: write `parts.<part>.<function>()` where it is used, and never take one out up here.
export function makeLanguages(voice, parts) {
  const { clock, knobs, room, state } = voice;

  let last = null; // the language last heard
  const loading = new Map(); // by language, from its first turn on
  const ready = new Set();
  const lost = new Set(); // can't speak until the next start
  const saidLost = new Set(); // and the person has heard so
  const told = new Map(); // by a chat's key: the language that its last delivery told it to answer in
  const voices = new Map(); // by language: the voice of each joined chat, by its key
  const progress = { job: null, count: 0, at: 0, next: 0 };

  const pocket = () => state.engine.pocket?.() ?? null;
  const partOf = lang => pocket()?.languages.find(language => language.code === lang);
  /** Can a line be said in this language, beside the main voice's? */
  const speaks = lang => !lost.has(lang) && partOf(lang)?.isWhole === true;
  /** The added languages that a line can be said in. */
  const others = () => (pocket()?.languages ?? []).map(language => language.code).filter(speaks);
  /** The language of the talk now. */
  const talksIn = () => (last !== null && speaks(last) ? last : 'en');

  // One that can't speak is lost alone; with the worker over, all are.
  const lose = lang => {
    if (state.finished) return;
    const gone = pocket().isOver() ? others() : [lang].filter(code => !lost.has(code));
    if (!gone.length) return;
    for (const code of gone) {
      lost.add(code);
      ready.delete(code);
    }
    tell(gone.includes(lang) ? lang : gone.find(code => loading.has(code)) ?? gone[0]);
  };
  // A muted voice, or a person who talks on, can keep it from playing: the next turn in that language tries again.
  const tell = lang => parts.speak.sayOwn(lostLine(dataOf(lang)), () => saidLost.has(lang), { starts: () => saidLost.add(lang) });
  const load = async lang => {
    if (!(await pocket().load(lang).catch(() => false))) return lose(lang);
    if (state.finished) return;
    ready.add(lang);
    // Each is made alone, after the one before, so the first line waits for one of them at most.
    parts.cues.makeIn(lang).then(() => parts.askTurn.prepare()).catch(() => {});
  };
  const loaded = lang => {
    if (!loading.has(lang)) loading.set(lang, load(lang));
    return loading.get(lang);
  };
  /** A turn that is kept. The first one in an added language loads its voice. */
  const heard = lang => {
    if (lang === null) return;
    if (loading.size && pocket().isOver()) lose(lang);
    last = lang;
    const part = partOf(lang);
    if (!part) return;
    if (lost.has(lang)) return void (saidLost.has(lang) || tell(lang));
    if (part.isWhole) loaded(lang);
    else lose(lang);
  };

  /** The languages of a turn, for the answer's. With an added language here, words said over a line (`isBackchannel`) keep the talk in its language. */
  const turnLangs = (lang, isBackchannel) => {
    if (isBackchannel && others().length) return talksIn() === 'en' ? [] : [last];
    return lang ? [lang] : [];
  };

  // The room's own chat has the picked voice, and each other one the voice furthest in pitch from those in use.
  const voiceOf = (by, lang) => {
    const { voice: picked, voices: here } = partOf(lang);
    if (by === 'room') return picked;
    if (!voices.has(lang)) voices.set(lang, new Map());
    const own = voices.get(lang);
    if (!own.has(by)) {
      for (const key of own.keys()) if (!room.joined.has(key)) own.delete(key);
      own.set(by, furthestVoice(dataOf(lang), here, [picked, ...own.values()]) ?? picked);
    }
    return own.get(by);
  };

  /** A text in one chat's voice for that language, or null. `own` is its English voice, none for the room's own chat. */
  const say = async (text, { by, voice: own }, lang) => {
    if (lang === 'en') {
      if (own) return state.engine.synthesize(text, own);
      await state.voiceSettled;
      return state.engine.synthesize(text);
    }
    if (!speaks(lang)) return null;
    await loaded(lang);
    if (!ready.has(lang)) return null;
    const wav = await pocket().say(text, lang, voiceOf(by, lang));
    if (pocket().isOver()) lose(lang);
    return wav;
  };

  // The language of a line, by its own words, or null for one that no voice here can say.
  const languageOf = async ({ by, text }) => {
    if (by === null) return 'en';
    // With a language lost, the English voice still gets what looks English. A chat that was told to answer in that
    // language may still do so, until its next delivery: then a line has to show that it is English.
    const withoutWorker = () => ([...lost].some(lang => looksLike(lang, text)) || (lost.has(told.get(by)) && !looksEnglish(text)) ? null : 'en');
    if (!loading.size) return withoutWorker();
    await Promise.all(loading.values());
    if (ready.size) {
      const isShort = wordsOf(text).length <= SHORT;
      const lang = isShort ? last : await pocket().which(text);
      if (pocket().isOver()) lose(last);
      else if (speaks(lang)) return lang;
      else if (!isShort && lost.has(lang)) return null;
    }
    return withoutWorker();
  };
  /** The audio of a line, in the voice that its words ask for, or null. `line.lang` says which that was. */
  const make = async line => {
    line.lang = await languageOf(line);
    return line.lang && say(line.text, line, line.lang);
  };

  /** A chat gets a delivery, which tells it to answer in this language. */
  const tells = (by, lang) => void told.set(by, lang);
  /** The language to answer in, for the turns' languages. */
  const answerIn = langs => answerFor(langs, voiceLanguage(state.settings.profile), others());

  // The progress lines of an added language: the first at the first progress check, the next a minute later, then one every
  // two minutes, even when the step changes. A line of the chat's or a turn heard begins another job.
  /** The progress line that is due now in that language, or null. */
  const progressDue = (job, lang) => {
    if (progress.job !== job) Object.assign(progress, { job, count: 0 });
    const gap = [0, knobs.stillAgainMs, knobs.stillLaterMs][Math.min(progress.count, 2)];
    const lines = dataOf(lang).words.progress;
    return clock() - progress.at >= gap || progress.count === 0 ? lines[progress.next % lines.length] : null;
  };
  const progressSaid = () => {
    progress.count++;
    progress.next++;
    progress.at = clock();
  };

  return { speaks, others, talksIn, ready: () => [...ready], heard, turnLangs, say, make, answerIn, tells, progressDue, progressSaid };
}
