// French (GRIM-823), as Wisp speaks it: what the installer fetches, its voices, and the short lines that the listener says by
// itself. index.mjs says what each part is. Taking a voice out is deleting its line here, and its credit in the README.
//
// The owner chose the voices and the words by ear. Estelle is Kyutai's own recording, Caro Davy comes from Voice-Zero and
// Marius from the Unmute Voice Donation Project: all three CC0. Fantine and Michael come from the VCTK Corpus: CC BY 4.0.
const REPO = '/kyutai/pocket-tts-without-voice-cloning/resolve';

export const FRENCH = Object.freeze({
  id: 'french',
  code: 'fr',
  name: 'French',
  isChecked: true,
  model: [
    ['model/model.safetensors', `${REPO}/1e08e6a23401048648a9fdcfde2f89348215c2a7/languages/french/model.safetensors`, 219029196, '56366cfed6c25bfcd3bf4c61e66e06efaf52e78a5d06e1dcade1c588495bc699'],
    ['model/tokenizer.json', `${REPO}/8843db76457a91db32077edf8dfcd1c0e3e755fd/languages/french/tokenizer.json`, 246403, '6211acffe9cb95172f71f0051f18e26ea305b2b32ea00b331ee976551c70887f'],
  ],
  voicesAt: `${REPO}/a7056f505a4a8ca72d8b5fb1440071d6f1a35739/languages/french/embeddings`,
  voices: [
    { id: 'estelle', name: 'Estelle', pitch: 233, size: 7571256, sha256: 'd9efd55657f74ba9483caec23f9fd1d155e121b058feef86af3760d54ea8aa15' },
    { id: 'fantine', name: 'Fantine', pitch: 198, size: 6440760, sha256: '2ebba7baef8586851c589226e58414b21386a20dbac4c45746cd4317e51ff57b' },
    { id: 'caro_davy', name: 'Caro Davy', pitch: 157, size: 5064504, sha256: '40db2cb5e47bb98f151d7a3591ae269fd437682c08e4762a231009ac516bb66d' },
    { id: 'marius', name: 'Marius', pitch: 105, size: 6244152, sha256: 'f2b741148f2bc01f617e0aedfc5767f477b150b36f98490fa49f8ed0a39556fd' },
    { id: 'michael', name: 'Michael', pitch: 89, size: 7128888, sha256: '7dc7c44c71e514fcec8203a310676c410b3a68280dd52f6d60c424d51a8b638a' },
  ],
  words: {
    cues: {
      wisp: ['Un instant.', 'Je regarde.', 'Voyons voir.'],
      crisp: ['Un instant.', 'Je vérifie.', "Je m'en occupe."],
      playful: ['Hmm, attends.', 'Voyons voir.', 'Je regarde.'],
      quiet: ['Un instant.', 'Je vérifie.'],
    },
    ask: ['Hé !', 'Oh !', 'Euh…', 'Ouh !'],
    hello: "Bonjour, moi, c'est {name}. On commence ?",
    progress: ['Je continue.', "J'y travaille encore.", 'Je suis toujours dessus.'],
  },
  small: "le la les un une des du je tu il elle nous vous est sont et ou que qui pas ne dans pour avec sur c' j' l' d' n' qu' s'",
});
