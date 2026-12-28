// Portuguese for Pocket TTS, as data (GRIM-823): its files, its voices and its short lines. engines/pocket/ holds its settings and
// its number rules. Lola is the closest cleared voice: she speaks Spanish, and no Portuguese one was found that may be used.
//
// Lola comes from Common Voice: CC0. french.mjs names the licences of the others.
const REPO = '/kyutai/pocket-tts-without-voice-cloning/resolve';

export const PORTUGUESE = Object.freeze({
  id: 'portuguese',
  code: 'pt',
  name: 'Portuguese',
  isChecked: false,
  model: [
    ['model/model.safetensors', `${REPO}/1e08e6a23401048648a9fdcfde2f89348215c2a7/languages/portuguese/model.safetensors`, 219029196, '28e20f32515ba8bd0eaec69671f11f8921414fcdc375aa072fa09f46cc1057c5'],
    ['model/tokenizer.json', `${REPO}/691aeea41c59c8c8b3a49c65d67149d018d8bb47/languages/portuguese/tokenizer.json`, 247014, 'b33e269f7f042a763080d71ba087d74d2f6759674b238a723c028e436b1a25ab'],
  ],
  voicesAt: `${REPO}/1e08e6a23401048648a9fdcfde2f89348215c2a7/languages/portuguese/embeddings`,
  voices: [
    { id: 'lola', name: 'Lola', pitch: 212, size: 5457720, sha256: '0169b537f8a562907eacba75bfa35ce645fa88f9f2e7da3b29aa35af8ac10bad', from: 'Spanish' },
    { id: 'estelle', name: 'Estelle', pitch: 253, size: 7571256, sha256: '3272dfb763dab2f834357b583c603654ac6752a916fb47253c7a186591525e63', from: 'French' },
    { id: 'fantine', name: 'Fantine', pitch: 182, size: 6440760, sha256: '0934eabaa5fa5fe12535614c136bf4d073d4fe1085124495b4866011a02b4a11', from: 'English' },
    { id: 'caro_davy', name: 'Caro Davy', pitch: 162, size: 5064504, sha256: '1c6ad7eb3746121912edda71d26e411f4a3150c0080c07147bccf07e84765df2', from: 'English' },
    { id: 'marius', name: 'Marius', pitch: 180, size: 6244152, sha256: '9f6cc305d08f6652aa15ff0ac17c216bcd17a3fe50432afc0bcab6cd4573cbdd', from: 'English' },
    { id: 'michael', name: 'Michael', pitch: 87, size: 7128888, sha256: '07b19d1897d626a8456a9c58e76461bb8d21289f42b594b9c05ec7b4091cb8b2', from: 'English' },
  ],
  words: {
    cues: {
      wisp: ['Um momento.', 'Vou dar uma olhada.', 'Vamos ver.'],
      crisp: ['Um momento.', 'Vou verificar.', 'Eu cuido disso.'],
      playful: ['Espera um pouco.', 'Vamos ver.', 'Vou dar uma olhada.'],
      quiet: ['Um momento.', 'Vou verificar.'],
    },
    ask: ['Ei!', 'Oh!', 'Bom.', 'Ah!'],
    progress: ['Continuo trabalhando.', 'Ainda estou trabalhando nisso.', 'Ainda não terminei.'],
    hello: 'Olá, meu nome é {name}. Vamos começar?',
  },
  small: 'um uma uns é são não eu você em na nos nas dos mas muito pode isso isto tem fazer agora também já sim ao seu foi esse essa',
});
