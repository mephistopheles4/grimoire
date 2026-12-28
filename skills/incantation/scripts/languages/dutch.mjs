// Dutch for Pocket TTS, as data (GRIM-823): its files, its voices and its short lines. engines/pocket/ holds its settings and
// its number rules. The first voice is the one it starts with.
//
// Daan comes from CML-TTS: CC BY 4.0. french.mjs names the licences of the others.
const REPO = '/kyutai/pocket-tts-without-voice-cloning/resolve';

export const DUTCH = Object.freeze({
  id: 'dutch',
  code: 'nl',
  name: 'Dutch',
  isChecked: false,
  model: [
    ['model/model.safetensors', `${REPO}/cede6cf48364ff0c87a54a0a9cb563dfa8b99299/languages/dutch/model.safetensors`, 219029196, '59b5c3249ab05e8b5fcb0a296e9b0cb0c0a20da5e1fd28c04bb90b2175612aeb'],
    ['model/tokenizer.json', `${REPO}/ab8bd2e8053328e6db9fe2b1193e67572ea4fa1b/languages/dutch/tokenizer.json`, 245206, 'e6f610b98c427641b4ab0e1024dca7843e3d6b620871a14b204932e42c5a1736'],
  ],
  voicesAt: `${REPO}/cede6cf48364ff0c87a54a0a9cb563dfa8b99299/languages/dutch/embeddings`,
  voices: [
    { id: 'daan', name: 'Daan', pitch: 87, size: 3884848, sha256: 'be6b053e504c8345a9832c1e3676f539304a2921c416b7140ec5ebb5f95016c4' },
    { id: 'estelle', name: 'Estelle', pitch: 216, size: 7571256, sha256: 'c2f8d01e4b710d45b5c9da236d72540e1890c59ff09f0ac8907af6a43b2c28b3', from: 'French' },
    { id: 'fantine', name: 'Fantine', pitch: 195, size: 6440760, sha256: '432e93e52dd344c22b8ddc7542976cb1f271b1848d1f1a213eff31081c4bc795', from: 'English' },
    { id: 'caro_davy', name: 'Caro Davy', pitch: 185, size: 5064504, sha256: '4d7adabad1d66687c1dc59df2de36786da76827511941a4726a0219f6c2d11de', from: 'English' },
    { id: 'marius', name: 'Marius', pitch: 185, size: 6244152, sha256: '415745f5dfc458eff2bd9eaffbe334a508e25feb90370a06c5ef65d873aef9af', from: 'English' },
    { id: 'michael', name: 'Michael', pitch: 89, size: 7128888, sha256: '4d2c7be46735a8c0d56b2995df4a25edd5185a0e678dc9ddd27ac0cff66e4b80', from: 'English' },
  ],
  words: {
    cues: {
      wisp: ['Een moment.', 'Ik kijk even.', 'Even kijken.'],
      crisp: ['Een moment.', 'Ik controleer het.', 'Ik regel het.'],
      playful: ['Wacht even.', 'Even kijken.', 'Ik kijk even.'],
      quiet: ['Een moment.', 'Ik controleer het.'],
    },
    ask: ['Hé!', 'Oh!', 'Zeg.', 'Ah!'],
    progress: ['Ik ben nog bezig.', 'Ik ben er nog mee bezig.', 'Ik werk er nog aan.'],
    hello: 'Hallo, ik ben {name}. Zullen we beginnen?',
  },
  small: 'het een zijn niet ik jij hij zij wij dat op voor van te om maar ook nog als kun wat dit deze heb heeft naar bij nu geen nee aan uit',
});
