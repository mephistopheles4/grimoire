import { byDistance } from './lib.mjs';

// The French voices (docs/spec/incantation/03-modules.md, GRIM-823): the one list of them. The installer's
// pins are made from it, so taking a voice out is deleting its line, and its credit in the README. The first is the
// default, and comes with French; each other one is one file, fetched alone. `pitch` is the voice's median pitch in hertz
// over the same four lines, which tells two chats in one room apart.
//
// Only voices whose licence allows paid work. Estelle is Kyutai's own recording, Caro Davy comes from Voice-Zero and Marius
// from the Unmute Voice Donation Project: all three CC0. Fantine and Michael come from the VCTK Corpus: CC BY 4.0.
export const FRENCH_VOICES = Object.freeze([
  { id: 'estelle', name: 'Estelle', pitch: 233, size: 7571256, sha256: 'd9efd55657f74ba9483caec23f9fd1d155e121b058feef86af3760d54ea8aa15' },
  { id: 'fantine', name: 'Fantine', pitch: 198, size: 6440760, sha256: '2ebba7baef8586851c589226e58414b21386a20dbac4c45746cd4317e51ff57b' },
  { id: 'caro_davy', name: 'Caro Davy', pitch: 157, size: 5064504, sha256: '40db2cb5e47bb98f151d7a3591ae269fd437682c08e4762a231009ac516bb66d' },
  { id: 'marius', name: 'Marius', pitch: 105, size: 6244152, sha256: 'f2b741148f2bc01f617e0aedfc5767f477b150b36f98490fa49f8ed0a39556fd' },
  { id: 'michael', name: 'Michael', pitch: 89, size: 7128888, sha256: '7dc7c44c71e514fcec8203a310676c410b3a68280dd52f6d60c424d51a8b638a' },
]);

const pitchOf = id => FRENCH_VOICES.find(voice => voice.id === id).pitch;
/** The voice of `here` that is furthest in pitch from those `taken`, or undefined when each is taken. */
export const furthestVoice = (here, taken) => byDistance(here, taken, pitchOf)[0];
