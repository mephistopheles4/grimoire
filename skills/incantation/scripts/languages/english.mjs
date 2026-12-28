// More English voices, of Pocket TTS, as data (GRIM-823): their files and what they say on Play. English is Phonon's, and one
// of these speaks in the room's own voice only when the person picked it. engines/pocket/ holds the settings and number rules.
//
// Alba is Alba MacKenna, a voice that Kyutai offers: CC BY 4.0. french.mjs names the licences of the others.
const REPO = '/kyutai/pocket-tts-without-voice-cloning/resolve';

export const ENGLISH = Object.freeze({
  id: 'english',
  code: 'en',
  name: 'English by Pocket TTS',
  isChecked: true,
  model: [
    ['model/model.safetensors', `${REPO}/a7056f505a4a8ca72d8b5fb1440071d6f1a35739/languages/english/model.safetensors`, 219029196, '4c56cbd171c63e8a26ea61f5d48b8a0cd8f3c51f4652c0ab9a19bfcced8c931d'],
    ['model/tokenizer.json', `${REPO}/00eac05ed3d16bdc3f6b5d598874019c34a89214/languages/english/tokenizer.json`, 245020, 'f498428e1eafee50492f7be13dc9bfafcfc12e508cd0eb1b01c92ecd5d8c6687'],
  ],
  voicesAt: `${REPO}/a7056f505a4a8ca72d8b5fb1440071d6f1a35739/languages/english/embeddings`,
  voices: [
    { id: 'alba', name: 'Alba', pitch: 134, size: 6244152, sha256: '5850f417028fb2bf6de31e5e395e56ee7a21ac0e52ef31aebd4a6a2847d72e9c' },
    { id: 'fantine', name: 'Fantine', pitch: 202, size: 6440760, sha256: '2c3cde0d2324a9bf4d77dc28f9bfb9fe78e8e1f8c29a412f035fb4855b09fda3' },
    { id: 'caro_davy', name: 'Caro Davy', pitch: 155, size: 5064504, sha256: '90309a130521328aa79f33b5ccc6008ba26163f621967455c0ed5c7b9e2854fd' },
    { id: 'michael', name: 'Michael', pitch: 96, size: 7128888, sha256: '9f6538650ed3b664ab847d05244f51f04db22ce7ea00e2b285f51d91d6308ce0' },
  ],
  words: { hello: "Hi, I'm {name}. Shall we start?" },
});
