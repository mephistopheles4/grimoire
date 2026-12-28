// Spanish for Pocket TTS, as data (GRIM-823): its files, its voices and its short lines. engines/pocket/ holds its settings and
// its number rules. The first voice is the one it starts with.
//
// Lola comes from Common Voice: CC0. french.mjs names the licences of the others.
const REPO = '/kyutai/pocket-tts-without-voice-cloning/resolve';

export const SPANISH = Object.freeze({
  id: 'spanish',
  code: 'es',
  name: 'Spanish',
  isChecked: false,
  model: [
    ['model/model.safetensors', `${REPO}/1e08e6a23401048648a9fdcfde2f89348215c2a7/languages/spanish/model.safetensors`, 219029196, 'c4988ff376692f2ab1e85b17350755b08f16e49c0b5f0de8b271efa9abd71de7'],
    ['model/tokenizer.json', `${REPO}/4e1e0a3e611c51c0b4ed8174fc10f32a54644303/languages/spanish/tokenizer.json`, 246610, '9ade09bbdc64ab2b59952b90773fa0890b780ece4fd5aef0d36a00c6ad5f0531'],
  ],
  voicesAt: `${REPO}/1e08e6a23401048648a9fdcfde2f89348215c2a7/languages/spanish/embeddings`,
  voices: [
    { id: 'lola', name: 'Lola', pitch: 203, size: 5457720, sha256: '967b8f08639345ff5ad1a912a5542fe421518c3f80b87d52078c6726348ab1e7' },
    { id: 'estelle', name: 'Estelle', pitch: 229, size: 7571256, sha256: 'ea11513a9654bc2fdd460328eb54ae4de389eb192744e9e5ca06fd3d2c4832cf', from: 'French' },
    { id: 'fantine', name: 'Fantine', pitch: 186, size: 6440760, sha256: '3156e3afa0457d0ab3f7440b9eb59bc3c41b19392652e6dca402367e2a7b6f79', from: 'English' },
    { id: 'caro_davy', name: 'Caro Davy', pitch: 160, size: 5064504, sha256: '902c51bc924990679b291ada1f1d8062e1d99de99611070012edcffba20b9500', from: 'English' },
    { id: 'marius', name: 'Marius', pitch: 155, size: 6244152, sha256: '9f5efb293cb02ffe40e8ae8e54633a30c5cc00dd67081d0031d4358131c48b1e', from: 'English' },
    { id: 'michael', name: 'Michael', pitch: 86, size: 7128888, sha256: '3512b08d2594526394297c018ecf5cd78995adbae15160b71ce6f1cc2f75642a', from: 'English' },
  ],
  words: {
    cues: {
      wisp: ['Un momento.', 'Voy a mirar.', 'Veamos.'],
      crisp: ['Un momento.', 'Lo compruebo.', 'Yo me encargo.'],
      playful: ['Espera un poco.', 'Veamos.', 'Voy a mirar.'],
      quiet: ['Un momento.', 'Lo compruebo.'],
    },
    ask: ['¡Eh!', '¡Oh!', 'Bueno.', '¡Ah!'],
    progress: ['Sigo con ello.', 'Todavía estoy trabajando en ello.', 'Aún no he terminado.'],
    hello: 'Hola, soy {name}. ¿Empezamos?',
  },
  small: 'el los las unos unas y están yo tú su pero más muy cuando qué cómo puedes hay ya sí eso esto tiene hacer ahora también',
});
