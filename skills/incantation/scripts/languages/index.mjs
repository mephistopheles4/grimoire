// The languages that Wisp can speak beside English (GRIM-823), each a file of data here. The order is the one a person sees.
//
// A language is:
//   id        its name in commands and folders
//   code      its two letters, as the hearing gives them
//   isChecked whether someone who speaks it has checked its words
//   model     [the file here, its address on Hugging Face, its size, its sha256], for the model and its tokenizer
//   voicesAt  the address that its voice files are under
//   voices    the first is the one it comes with; each other one is one file, fetched alone. `pitch` is the voice's median
//             pitch in hertz over the same four lines, which tells two chats in one room apart. `from` names the language
//             that the voice was recorded in, when it is another one. Only voices whose licence allows paid work.
//   words     `cues` while the chat thinks, by preset: they play when the person has ticked any of the starter words. `ask`
//             asks for a turn in a group room, in the order of ASK_WORDS in listener/ask-turn.mjs. `progress` is said during
//             a long job, taken in turn. `hello` is what a voice says on Play, with {name} for the name the person gave Wisp
//   small     small words that show a line is in it, when no worker is there to tell: two of them say so
//
// Beside it stand its settings and its number words, engines/pocket/<id>.yaml and engines/pocket/spoken_<code>.py.
import { byDistance } from '../lib.mjs';
import { DUTCH } from './dutch.mjs';
import { ENGLISH } from './english.mjs';
import { FRENCH } from './french.mjs';
import { GERMAN } from './german.mjs';
import { ITALIAN } from './italian.mjs';
import { PORTUGUESE } from './portuguese.mjs';
import { SPANISH } from './spanish.mjs';

export const LANGUAGES = Object.freeze([FRENCH, GERMAN, SPANISH, PORTUGUESE, ITALIAN, DUTCH]);
/** What can be added and removed: these, and Pocket TTS's own English. That one must stay out of LANGUAGES: it has no `small`, and
 *  `hello` alone in `words`, since the English words and lines are the listener's own. */
export const ADDABLE = Object.freeze([ENGLISH, ...LANGUAGES]);

/** The voice of `here` that is furthest in pitch from those `taken`, or undefined when each is taken. */
export const furthestVoice = (language, here, taken) => byDistance(here, taken, id => language.voices.find(voice => voice.id === id).pitch)[0];
/** Said once, in the English voice, when a language is on disk and can't speak. */
export const lostLine = language => `My ${language.name} voice isn't working, so I'll go on in English.`;
