// Italian for Pocket TTS, as data (GRIM-823): its files, its voices and its short lines. engines/pocket/ holds its settings and
// its number rules. The first voice is the one it starts with.
//
// Giovanni comes from Common Voice: CC0. french.mjs names the licences of the others.
const REPO = '/kyutai/pocket-tts-without-voice-cloning/resolve';

export const ITALIAN = Object.freeze({
  id: 'italian',
  code: 'it',
  name: 'Italian',
  isChecked: false,
  model: [
    ['model/model.safetensors', `${REPO}/3463ec7ee18d2b18a1320bc1669fdcf2a04aabc0/languages/italian/model.safetensors`, 219029196, '16365c43eaabee9b222cd414d6a48f0976b4800a21fe5d55253f645eff7eeb1f'],
    ['model/tokenizer.json', `${REPO}/691aeea41c59c8c8b3a49c65d67149d018d8bb47/languages/italian/tokenizer.json`, 246586, '4bc1c0d4d54f9480183e94c94cfabf74fd89b0912537d4ef607d1982c4a381ec'],
  ],
  voicesAt: `${REPO}/3463ec7ee18d2b18a1320bc1669fdcf2a04aabc0/languages/italian/embeddings`,
  voices: [
    { id: 'giovanni', name: 'Giovanni', pitch: 112, size: 4130608, sha256: '5cede7852c7076f611750e4a8d3c95d19c6386852abc55940b3279f775fc5f9b' },
    { id: 'estelle', name: 'Estelle', pitch: 222, size: 7571256, sha256: '1c687bac16e3e1d0911c633c528728a6544a17ec6125697b61d7a517a7533f85', from: 'French' },
    { id: 'fantine', name: 'Fantine', pitch: 182, size: 6440760, sha256: 'f7d900d34f3d4709ea3138d74a5d31956a0d78f7395b9fe1e758d754402622ed', from: 'English' },
    { id: 'caro_davy', name: 'Caro Davy', pitch: 140, size: 5064504, sha256: '58817a09c7caf0febddef1780111326f3d80fbc26e0ad585f7a033b09f208acf', from: 'English' },
    { id: 'marius', name: 'Marius', pitch: 138, size: 6244152, sha256: 'f0ff88d23b2afb0f6ecb8f028b1c616a71295531a867746eb5a39561520b1cd9', from: 'English' },
    { id: 'michael', name: 'Michael', pitch: 86, size: 7128888, sha256: 'fcb8bcbfe18f9875f2aa6c5d404972f7e46f9a9e155ecf88967d82cbc53dd143', from: 'English' },
  ],
  words: {
    cues: {
      wisp: ['Un momento.', 'Guardo subito.', 'Vediamo.'],
      crisp: ['Un momento.', 'Controllo.', 'Me ne occupo io.'],
      playful: ['Aspetta un attimo.', 'Vediamo.', 'Guardo subito.'],
      quiet: ['Un momento.', 'Controllo.'],
    },
    ask: ['Ehi!', 'Oh!', 'Allora.', 'Ah!'],
    progress: ['Vado avanti.', 'Ci sto ancora lavorando.', "Ci vuole ancora un po'."],
    hello: 'Ciao, sono {name}. Cominciamo?',
  },
  small: 'gli è io che di della dei delle nel nella ma più molto puoi questo questa ho hai fare adesso anche già sì alla dal cosa perché',
});
