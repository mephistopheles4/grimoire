// German for Pocket TTS, as data (GRIM-823): its files, its voices and its short lines. engines/pocket/ holds its settings and
// its number rules. The first voice is the one it starts with.
//
// Juergen comes from Common Voice: CC0. french.mjs names the licences of the others.
const REPO = '/kyutai/pocket-tts-without-voice-cloning/resolve';

export const GERMAN = Object.freeze({
  id: 'german',
  code: 'de',
  name: 'German',
  isChecked: false,
  model: [
    ['model/model.safetensors', `${REPO}/3463ec7ee18d2b18a1320bc1669fdcf2a04aabc0/languages/german/model.safetensors`, 219029196, '9fe42605604832349e3f495177bde56b77ae8fee73b2ed4b63236092ccde7621'],
    ['model/tokenizer.json', `${REPO}/691aeea41c59c8c8b3a49c65d67149d018d8bb47/languages/german/tokenizer.json`, 245966, '2d77849811e3d1b6ae80e5b11b203f57e1847901104d8a0573b34f46f8dddb53'],
  ],
  voicesAt: `${REPO}/3463ec7ee18d2b18a1320bc1669fdcf2a04aabc0/languages/german/embeddings`,
  voices: [
    { id: 'juergen', name: 'Juergen', pitch: 93, size: 6096696, sha256: '65104a25b2aa797c50b2cee555cb75deb6abba10169168b95857227a054126d1' },
    { id: 'estelle', name: 'Estelle', pitch: 242, size: 7571256, sha256: 'ea90dd538585661872343983fdf5ccff64e0013d749675d7dff81fcfe4dbe747', from: 'French' },
    { id: 'fantine', name: 'Fantine', pitch: 191, size: 6440760, sha256: 'b77367001a30d0862e83741f19ba9263870d882310e19a0cac3ba8befe406b04', from: 'English' },
    { id: 'caro_davy', name: 'Caro Davy', pitch: 156, size: 5064504, sha256: '1f19753a2d06366db2dc261bf9026f582836cde579fea9857a21e9f28c474362', from: 'English' },
    { id: 'marius', name: 'Marius', pitch: 198, size: 6244152, sha256: '1919d2fed89aa8f894753569fe15079f20abc4c9859ed9da889c8b282b244449', from: 'English' },
    { id: 'michael', name: 'Michael', pitch: 86, size: 7128888, sha256: 'cf14510456e4a0047160f052ccaa35a24b012eddf260b593b64dfa9fa1fe6d73', from: 'English' },
  ],
  words: {
    cues: {
      wisp: ['Einen Moment.', 'Ich sehe nach.', 'Mal sehen.'],
      crisp: ['Einen Moment.', 'Ich prüfe das.', 'Ich kümmere mich darum.'],
      playful: ['Warte kurz.', 'Mal sehen.', 'Ich sehe nach.'],
      quiet: ['Einen Moment.', 'Ich prüfe das.'],
    },
    ask: ['Hey!', 'Oh!', 'Also.', 'Ah!'],
    progress: ['Ich mache weiter.', 'Ich arbeite noch daran.', 'Ich bin noch dabei.'],
    hello: 'Hallo, ich bin {name}. Wollen wir anfangen?',
  },
  small: 'der den dem ein eine einen und ist sind nicht ich sie wir ihr mit auf für von zu im wie auch noch aber oder wenn kann kannst bitte mir mich dir dich wird nur nach bei jetzt hast habe nein',
});
