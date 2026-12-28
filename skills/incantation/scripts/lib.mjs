// Shared by the Incantation scripts. No dependencies: node built-ins only.
// Nothing here reads the environment or the working folder: each caller hands
// in the home folder.

import { createHmac, randomBytes } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, statSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

// The state folder and the two inside it (docs/spec/incantation/03-modules.md, and its
// amendments). It sits beside eagle-eye's, in the grimoire folder.
export const grimoireDir = home => join(home, '.grimoire');
export const stateDir = home => join(grimoireDir(home), 'incantation');
export const runDir = home => join(stateDir(home), 'run');
export const observeDir = home => join(stateDir(home), 'observe');
export const settingsPath = home => join(stateDir(home), 'settings.json');
export const pickedVoicePath = (home, code) => join(stateDir(home), `voice-${code}`); // the id of the voice picked for a language beside English, or of Pocket TTS's English in place of Phonon's, apart from the settings: an older version refuses a settings key it does not know
export const statusPath = home => join(runDir(home), 'status');
export const hiddenPath = home => join(runDir(home), 'hidden'); // the mods' word that the person hid the band in every chat (GRIM-828); a start removes it
export const voicePath = home => join(runDir(home), 'voice'); // `muted` or `on`, while a listener runs (S5.6)
export const keyPath = home => join(stateDir(home), 'key'); // the key the mic digests are made with (S13.5)
export const levelsPath = home => join(runDir(home), 'levels');
// Who is heard now, or within the last second, as JSON tags, `''` for this computer's mic (incantation C55).
export const speakersPath = home => join(runDir(home), 'speakers');
// Who was brought into the voice room and what that chat does now, as JSON, with no word of what is said (GRIM-624).
export const joinedPath = home => join(runDir(home), 'joined');
export const commandPath = home => join(runDir(home), 'command');
// Every file a click may be in (`clickFile` in brigade/mic-view.ts picks it).
export const commandPaths = home => ['command', 'command-mic', 'command-voice', 'command-room'].map(name => join(runDir(home), name));
export const spokenPath = home => join(runDir(home), 'spoken'); // the newest lines said and where the current group begins, as JSON, for the band
export const typedPath = home => join(runDir(home), 'typed'); // the mod's mark that the person sent a typed message; removed when read
// The turn trace and the one it rolled over from (GRIM-429 S3; trace.mjs writes them).
export const tracePath = home => join(runDir(home), 'trace.jsonl');
export const oldTracePath = home => join(runDir(home), 'trace.1.jsonl');

// A file larger than this is not one of ours. A read past it fails.
const MAX_FILE = 1_000_000;

// The bytes of a file, or null when it is not there. Any other error, and a
// file over the cap, throws: a file the caller cannot read is not an absent one.
export function readBuffer(path, max = MAX_FILE) {
  let st;
  try {
    st = statSync(path);
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return null;
    throw e;
  }
  if (!st.isFile() || st.size > max) throw new Error('unreadable');
  return readFileSync(path);
}

export function readText(path, max) {
  const bytes = readBuffer(path, max);
  return bytes === null ? null : bytes.toString('utf8');
}

// Control, invisible and line-separator characters, removed from any text a
// script prints or keeps.
const HIDDEN = /[\x00-\x1F\x7F-\x9F\u{2028}\u{2029}\u{FFFE}\u{FFFF}\p{Default_Ignorable_Code_Point}\p{Bidi_Control}]/gu;
export const cleanText = (text, max = 500) => [...String(text).replace(HIDDEN, '').trim()].slice(0, max).join('');

// One folder of the state tree, made when it is missing. A link to a folder is
// followed. Throws Error('state') when it cannot be made, when something else
// stands in its place, or when it is missing and `create` is false.
export function ensureFolder(path, { create = true } = {}) {
  try {
    if (create) mkdirSync(path, { recursive: true });
    if (statSync(path).isDirectory()) return;
  } catch {
    // The one error below covers every way it can fail.
  }
  throw new Error('state');
}

// The whole state tree, in order, so no file is written before its folder is
// there.
export function ensureState(home, options = {}) {
  for (const p of [stateDir(home), runDir(home), observeDir(home)]) ensureFolder(p, options);
}

// True when a file of the state tree is there, false when it is not. Anything
// else in its place, or a file that cannot be asked about, is Error('state').
export function checkFile(path) {
  let st;
  try {
    st = statSync(path);
  } catch (e) {
    if (e.code === 'ENOENT') return false;
    throw new Error('state');
  }
  if (!st.isFile()) throw new Error('state');
  return true;
}

// Written whole, through a temporary name.
export function writeWhole(path, text) {
  const tmp = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, text, { flag: 'wx' });
    renameSync(tmp, path);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

// For a file that is removed as the listener ends: one that can't be deleted stays, and the ending goes on (GRIM-692).
export function removeIfPossible(path) {
  try {
    rmSync(path, { force: true });
  } catch {}
}

// Phonon's English voices (incantation C65): every voice of the pinned catalog whose language is `en`,
// as [profile id, name, catalog voice_id], Everly first as the default and the rest in the catalog's order.
// Kept in lib.mjs so settings validation and setup never create a cycle with engines/ or runtime/; the pins
// in runtime/pins.mjs fetch each one's file, and brigade/voice/settings.ts keeps the same ids.
const PHONON_ENGLISH = [
  ['everly', 'Everly', 'vjFyp2BcCyTlUmYb'],
  ['zoey', 'Zoey', 'NbpkqMVS3CJeq2j8'],
  ['juniper', 'Juniper', 'NIWIOv5vTi5eRMj8'],
  ['harper', 'Harper', '4SZHfMpw-p46Ywgs'],
  ['hadley', 'Hadley', 'bXwrkHhURL1VFJdG'],
  ['delia', 'Delia', 'nGzMHMPAWGaJFHOo'],
  ['easton', 'Easton', 'LMDIYE0Oa377Qh6Z'],
  ['micah', 'Micah', '40QrMVgAxFiUnP9f'],
  ['trevor', 'Trevor', '0zLApsZfVLLNaEGl'],
  ['russell', 'Russell', '_6Aslh2DxfmnRLmP'],
  ['preston', 'Preston', 'qIxlZ7Ei8KvWlyQH'],
  ['miles', 'Miles', 'd9XCyhjo4JhkHF1d'],
  ['maeve', 'Maeve', '6PWnV0Nq4wu7RVBT'],
  ['freya', 'Freya', 'GgfEkEJtxZR7gnpy'],
  ['pippa', 'Pippa', 'uem82D50GRv2Dwma'],
  ['elodie-rose', 'Elodie-Rose', 'y9bQqIDnyxwqK01t'],
  ['imogen', 'Imogen', 'gDT1nz7Ie36ZhL-C'],
  ['lottie', 'Lottie', 'm9MxpY6IUGXtWp76'],
  ['alfie', 'Alfie', 'X6NceqF285Gr04gb'],
  ['hugh', 'Hugh', 'YyKcxPG7iIgS3jsK'],
  ['edwin', 'Edwin', 'zUCxzrOrugTSis03'],
  ['spencer', 'Spencer', 'JOW0vchyswkQUMDS'],
  ['toby', 'Toby', 'dME3IWyZBvmh1n1q'],
  ['teddy', 'Teddy', 'Zn7g6NxLqXlJb7Qi'],
  ['bryony', 'Bryony', 'gfP44RlHwr2kEwk7'],
  ['captain-silas-blackwater', 'Captain Silas Blackwater', 'xPDpsV3F592srkjA'],
  ['morwenna-of-the-deep', 'Morwenna of the Deep', 'nOykTmcH9ydsGGIc'],
  ['old-mortlake', 'Old Mortlake', 'lX3LavMNdlIbgEHH'],
  ['azgorath', 'Azgorath', 'dGyGDKo2osj7h3s7'],
  ['fennick-the-young-elf', 'Fennick the Young Elf', 'cXoIXJ2llS8S0WOW'],
  ['the-thing-under-the-stairs', 'The Thing Under the Stairs', 'GXaSqMEmOg12OIYb'],
  ['vyrmathrax-the-ancient', 'Vyrmathrax the Ancient', 'xO8xQo3BrB8FuI6J'],
  ['grub-the-ogre', 'Grub the Ogre', 'cYtsRSxV5q9IMehn'],
  ['master-aldric', 'Master Aldric', 'gSgG5Tor0GPEnqzC'],
  ['the-snow-queen', 'The Snow Queen', 'NIWoEurJHMJjyUTe'],
  ['sir-bramwell', 'Sir Bramwell', 'y2eiKxtQo2B67deU'],
  ['fairy-godmother', 'Fairy Godmother', 'QXNr0SvkukLB4wPq'],
];
export const VOICES = Object.freeze(Object.fromEntries(PHONON_ENGLISH.map(([id, name]) => [id, name])));
export const isProfile = name => typeof name === 'string' && Object.hasOwn(VOICES, name);
/** The catalog's voice_id for a profile: the worker names its voice by it, so no name can match two voices. */
export const phononVoiceId = profile => (isProfile(profile) ? PHONON_ENGLISH.find(([id]) => id === profile)[2] : undefined);
/** A voice's file in the Phonon part, as runtime/pins.mjs names it: Everly's is required, every other optional. */
export const voiceFile = profile => (isProfile(profile) ? `voices/${phononVoiceId(profile)}.safetensors` : undefined);

// Each voice's median pitch in hertz, measured once over the same lines (GRIM-622).
const VOICE_PITCH = Object.freeze({
  everly: 182, zoey: 200, juniper: 185, harper: 196, hadley: 188, delia: 186,
  easton: 137, micah: 127, trevor: 143, russell: 130, preston: 112, miles: 140,
  maeve: 182, freya: 197, pippa: 234, 'elodie-rose': 197, imogen: 211, lottie: 229,
  alfie: 142, hugh: 143, edwin: 165, spencer: 127, toby: 143, teddy: 170,
  bryony: 190, 'captain-silas-blackwater': 100, 'morwenna-of-the-deep': 161, 'old-mortlake': 88, azgorath: 83, 'fennick-the-young-elf': 138,
  'the-thing-under-the-stairs': 88, 'vyrmathrax-the-ancient': 88, 'grub-the-ogre': 156, 'master-aldric': 156, 'the-snow-queen': 193, 'sir-bramwell': 137,
  'fairy-godmother': 176,
});
/** The voices of the voice room. A chat that joins gets one that nobody there has, so one chat fewer than these can join. */
export const ROOM_VOICES = Object.freeze(['everly', 'preston', 'pippa', 'trevor']);
/** The room's voices that are not among `taken`, the one furthest in pitch from its nearest taken voice first. The first of
 *  `taken` is the room's own; `ownPitch` is that of Pocket TTS's English voice, when one speaks in its place.
 *  @param {string[]} taken @param {number} [ownPitch] */
export const freeVoices = (taken, ownPitch) => byDistance(ROOM_VOICES, taken, id => (id === taken[0] && ownPitch) || VOICE_PITCH[id]);
/** The ids that are not among `taken`, the one furthest in pitch from its nearest taken voice first. */
export const byDistance = (ids, taken, pitchOf) => {
  const distance = id => Math.min(...taken.map(other => Math.abs(Math.log2(pitchOf(id) / pitchOf(other)))));
  return ids.filter(id => !taken.includes(id)).sort((a, b) => distance(b) - distance(a));
};

// The language each voice speaks (incantation C61). Every Phonon voice offered is English.
const VOICE_LANGUAGES = Object.freeze(Object.fromEntries(PHONON_ENGLISH.map(([id]) => [id, 'en'])));
export const voiceLanguage = profile => (isProfile(profile) ? VOICE_LANGUAGES[profile] ?? null : null);

/** The rule of a turn (incantation C61): Wisp answers in the language just spoken when a kept
 *  voice speaks it, and otherwise in the main voice's language. */
export const answerLanguage = (spoken, voiceLanguages, mainLanguage) => (voiceLanguages.includes(spoken) ? spoken : mainLanguage);

/** The language to answer turns in these languages in: theirs when they share one that a voice speaks, else the main voice's.
 *  `others` are the languages beside the main voice's that can be spoken now. */
export function answerFor(langs, main, others = []) {
  const codes = new Set(langs);
  return codes.size === 1 ? answerLanguage([...codes][0], [main, ...others], main) : main;
}

/** The delivery line that tells the model the answer language, or null when every turn was in the main voice's language, or
 *  they carry none. `langs` are the turns' languages; the main voice is the settings' profile, and `others` as in `answerFor`. */
export function spokenLine(langs, profile, others = []) {
  const main = voiceLanguage(profile);
  const codes = [...new Set(langs)].filter(l => /^[a-z]{2}$/.test(l)).sort();
  if (!main || codes.every(l => l === main)) return null;
  return `spoken ${codes.join(' ')} answer ${answerFor(codes, main, others)}`;
}

// Wisp-native starter cues and presets (incantation C56).
export const WISP_CUES = Object.freeze([
  'Sparkling.',
  'Zipping along.',
  'Buzzing about.',
  'Flying by.',
  'Conjuring.',
  'Chasing a spark.',
  'Weaving a spell.',
  'Listening.',
  'One sec.',
  'Let me see.',
  'On it.',
  'Looking into it.',
  'Checking.',
  'Pondering.',
  'Percolating.',
  'Noodling on it.',
  'Ooh, let me look.',
  'Right away!',
]);

// Cues no longer offered: Phonon does not yet play a hum well (GRIM-326). A settings file that holds one stays
// valid, the cue is left out when read, and the listener still knows it as its own echo.
export const RETIRED_CUES = Object.freeze(['Mm-hmm.']);

export const FAMILIAR_PRESETS = Object.freeze({
  wisp: Object.freeze({
    label: 'Wisp',
    note: 'Magical, with a little play',
    cues: Object.freeze(['Sparkling.', 'Zipping along.', 'Buzzing about.', 'Flying by.', 'Conjuring.', 'Chasing a spark.', 'Weaving a spell.']),
  }),
  crisp: Object.freeze({
    label: 'Crisp',
    note: 'Brief and direct',
    cues: Object.freeze(['One sec.', 'On it.', 'Checking.']),
  }),
  playful: Object.freeze({
    label: 'Playful',
    note: 'Lively and curious',
    cues: Object.freeze(['Ooh, let me look.', 'Percolating.', 'Noodling on it.', 'Right away!']),
  }),
  quiet: Object.freeze({
    label: 'Quiet',
    note: 'Minimal audio cues',
    cues: Object.freeze([]),
  }),
});

export const WISP_PATCH_KEYS = Object.freeze(['name', 'preset', 'cues', 'customCues', 'nameGatedCues', 'proactiveGroup', 'debugTrace']);

const CUE_STRIP = /[\x00-\x1F\x7F-\x9F\u{2028}\u{2029}\u{FFFE}\u{FFFF}\p{Default_Ignorable_Code_Point}\p{Bidi_Control}\p{Cs}]/gu;
export const cleanCueText = raw => String(raw).replace(CUE_STRIP, '').replace(/[ \t]+/g, ' ').trim();
const REGEX_META = /[.*+?^${}()|[\]\\]/g;
/** Returns true when `text` directly addresses `familiarName` on Unicode word boundaries (incantation C56). */
export function isNameAddressed(text, familiarName = DEFAULT_NAME) {
  if (typeof text !== 'string' || typeof familiarName !== 'string') return false;
  const hay = text.normalize('NFC').replaceAll('\u2019', "'").replace(/\s+/g, ' ').trim();
  const name = familiarName.normalize('NFC').replaceAll('\u2019', "'").replace(/[ \t]+/g, ' ').trim();
  if (!hay || !name) return false;
  const escaped = name.replace(REGEX_META, '\\$&').replace(/ /g, '\\s+');
  return new RegExp(`(?:^|[^\\p{L}\\p{M}\\p{N}])${escaped}(?:$|[^\\p{L}\\p{M}\\p{N}])`, 'iu').test(hay);
}
const isCueLength = cleaned => {
  const len = Array.from(cleaned).length;
  return len >= 1 && len <= 28;
};
export const isPreset = v => typeof v === 'string' && Object.hasOwn(FAMILIAR_PRESETS, v);
export const isCuesList = v =>
  Array.isArray(v) &&
  v.length <= 24 &&
  v.every(c => typeof c === 'string' && (WISP_CUES.includes(c) || RETIRED_CUES.includes(c))) &&
  new Set(v).size === v.length;
export const isCustomCues = v => {
  if (!Array.isArray(v) || v.length > 8) return false;
  const seen = new Set();
  for (const item of v) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return false;
    const keys = Object.keys(item);
    if (keys.length !== 2 || !Object.hasOwn(item, 'text') || !Object.hasOwn(item, 'on')) return false;
    if (typeof item.text !== 'string' || item.text.length > 128 || typeof item.on !== 'boolean') return false;
    const cleaned = cleanCueText(item.text);
    if (!isCueLength(cleaned)) return false;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
};

// The settings file's keys. Each check returns true for a value in range.
export const SETTINGS_KEYS = {
  engine: v => typeof v === 'string' && /^[a-z]{1,32}$/.test(v),
  profile: isProfile,
  // The mic's id and name are kept as keyed digests, never as text (S13.5): #208's rule that no device name or id is in a file holds.
  device: v =>
    v !== null &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.keys(v).every(k => ['index', 'stamp', 'id', 'name'].includes(k)) &&
    Number.isInteger(v.index) &&
    v.index >= 0 &&
    v.index <= 999 &&
    typeof v.stamp === 'string' &&
    /^[0-9a-f]{16}$/.test(v.stamp) &&
    ['id', 'name'].every(k => !(k in v) || (typeof v[k] === 'string' && /^[0-9a-f]{64}$/.test(v[k]))),
  // Where setup found ffmpeg. Each start finds it again and never reads this; it stays so older copies read the file.
  recorder: v => typeof v === 'string' && v.length <= 1024 && isAbsolute(v) && !v.includes('\0'),
  endOfSpeechMs: v => Number.isInteger(v) && v >= 300 && v <= 3000,
  // Does other sound go down while a line plays? Written only when it is false
  // (incantation C24), so an older grimoire still reads everyone else's settings.
  dip: v => typeof v === 'boolean',
  // The voice's own name, given in the greeting (incantation C45). Absent until the person renames it.
  name: v => isName(v),
  // Wisp settings & group multiplayer toggles (incantation C56). Omitted when equal to defaults.
  preset: isPreset,
  cues: isCuesList,
  customCues: isCustomCues,
  nameGatedCues: v => typeof v === 'boolean',
  proactiveGroup: v => typeof v === 'boolean',
  // Debug mode (GRIM-429 S3.3): the turn trace keeps the words heard. Written only when it is true.
  debugTrace: v => typeof v === 'boolean',
  // A switch from before every install had the voice room (GRIM-626). Nothing reads it: a file that still holds it is a good one.
  voiceRoom: () => true,
  // The switch that kept the page off the mic, gone in GRIM-826. Nothing reads it either.
  pageMic: () => true,
  // The hearing model (incantation C59). Written only when it is Cohere: no key is Parakeet,
  // so a settings file without it reads the same on an older grimoire.
  hearing: v => v === 'cohere',
};

/** The hearing model a settings object names: Cohere, or Parakeet when it names none. */
export const hearingOf = settings => (settings?.hearing === 'cohere' ? 'cohere' : 'parakeet');

// The name the greeting gives when the settings hold none.
export const DEFAULT_NAME = 'Wisp';
// 1 to 24 characters: words of letters, joined by one space, hyphen or apostrophe (incantation C45).
export const isName = v => typeof v === 'string' && v.length <= 24 && /^\p{L}[\p{L}\p{M}]*(?:[ '-]\p{L}[\p{L}\p{M}]*)*$/u.test(v);
export const SETTINGS_DEFAULTS = { endOfSpeechMs: 1500 };

// The settings, checked whole, or Error('settings'). Every key must be known
// and in range; engine, profile, device and recorder must be there (setup writes them).
export function parseSettings(text) {
  const fail = () => {
    throw new Error('settings');
  };
  let given;
  try {
    given = JSON.parse(text);
  } catch {
    return fail();
  }
  if (given === null || typeof given !== 'object' || Array.isArray(given)) fail();
  const out = { ...SETTINGS_DEFAULTS };
  for (const [k, v] of Object.entries(given)) {
    if (!Object.hasOwn(SETTINGS_KEYS, k) || !SETTINGS_KEYS[k](v)) fail();
    out[k] = v;
  }
  for (const k of ['engine', 'profile', 'device', 'recorder']) if (!(k in given)) fail();
  return out;
}

// Error('state') when something else stands where the folder or the file
// belongs; Error('settings') when the file is missing or out of range.
export function readSettings(home, options = {}) {
  let text;
  // Nothing there at all is a machine where setup has not run.
  try {
    lstatSync(stateDir(home));
  } catch (e) {
    if (e?.code === 'ENOENT') throw new Error('settings');
  }
  ensureFolder(stateDir(home), { create: false });
  if (!checkFile(settingsPath(home))) throw new Error('settings');
  try {
    text = readText(settingsPath(home));
  } catch {
    throw new Error('settings');
  }
  return parseSettings(text);
}

// Turns the dip on or off in the settings, and leaves every other key as it
// stands. Error('settings') or Error('state') as readSettings gives them.
export function writeDip(home, on) {
  readSettings(home);
  const settings = JSON.parse(readText(settingsPath(home)));
  delete settings.dip;
  if (!on) settings.dip = false;
  writeWhole(settingsPath(home), `${JSON.stringify(settings, null, 2)}\n`);
}

// Sets the voice's name in the settings, and leaves every other key as it
// stands (incantation C45). The caller checks the name with isName first.
export function writeName(home, name) {
  readSettings(home);
  const settings = JSON.parse(readText(settingsPath(home)));
  settings.name = name;
  writeWhole(settingsPath(home), `${JSON.stringify(settings, null, 2)}\n`);
}

const sameList = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Default Wisp settings shape (incantation C56). */
export const defaultWispSettings = () => ({
  name: DEFAULT_NAME,
  preset: 'wisp',
  cues: [...FAMILIAR_PRESETS.wisp.cues],
  customCues: [],
  nameGatedCues: true,
  proactiveGroup: false,
  debugTrace: false,
});

/** Reads Wisp settings without throwing on ENOENT or corrupt JSON (incantation C56). */
export function readWispSettings(home) {
  const path = settingsPath(home);
  let st;
  try {
    st = statSync(path);
  } catch (e) {
    if (e?.code === 'ENOENT' || e?.code === 'ENOTDIR') return { installed: false, ...defaultWispSettings() };
    return { installed: true, corrupt: true, ...defaultWispSettings() };
  }
  if (!st.isFile() || st.size > MAX_FILE) return { installed: true, corrupt: true, ...defaultWispSettings() };
  let parsed;
  try {
    parsed = parseSettings(readFileSync(path, 'utf8'));
  } catch {
    return { installed: true, corrupt: true, ...defaultWispSettings() };
  }
  const preset = Object.hasOwn(parsed, 'preset') ? parsed.preset : 'wisp';
  const cues = Object.hasOwn(parsed, 'cues') ? parsed.cues.filter(c => !RETIRED_CUES.includes(c)) : [...FAMILIAR_PRESETS[preset].cues];
  const customCues = Object.hasOwn(parsed, 'customCues') ? parsed.customCues.map(c => ({ text: cleanCueText(c.text), on: c.on })) : [];
  return {
    installed: true,
    name: Object.hasOwn(parsed, 'name') ? parsed.name : DEFAULT_NAME,
    preset,
    cues,
    customCues,
    nameGatedCues: Object.hasOwn(parsed, 'nameGatedCues') ? parsed.nameGatedCues : true,
    proactiveGroup: Object.hasOwn(parsed, 'proactiveGroup') ? parsed.proactiveGroup : false,
    debugTrace: parsed.debugTrace === true,
  };
}

/**
 * Patches only the Wisp keys (or `{ reset: true }` alone) in settings.json,
 * omitting keys equal to defaults so older listeners stay compatible (incantation C56).
 * Debug mode turned off deletes the turn trace here too, so its words go even with no
 * listener running (GRIM-429 S3.4).
 */
export function patchSettings(home, patch) {
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('patch');
  const keys = Object.keys(patch);
  const isReset = keys.length === 1 && keys[0] === 'reset' && patch.reset === true;
  if (!isReset) {
    if (keys.length === 0) throw new Error('patch');
    for (const k of keys) {
      if (!WISP_PATCH_KEYS.includes(k)) throw new Error('patch');
      if (!SETTINGS_KEYS[k](patch[k])) throw new Error('patch');
    }
  }
  // Fails with Error('settings') if not installed (zero mkdir).
  readSettings(home);
  const settings = JSON.parse(readText(settingsPath(home)));
  const wasDebug = settings.debugTrace === true;
  if (isReset) {
    for (const k of WISP_PATCH_KEYS) delete settings[k];
  } else {
    for (const k of keys) {
      if (k === 'customCues') settings[k] = patch[k].map(c => ({ text: cleanCueText(c.text), on: c.on }));
      else settings[k] = patch[k];
    }
    const preset = Object.hasOwn(settings, 'preset') ? settings.preset : 'wisp';
    if (settings.name === DEFAULT_NAME) delete settings.name;
    if (settings.preset === 'wisp') delete settings.preset;
    if (Array.isArray(settings.cues) && sameList(settings.cues, FAMILIAR_PRESETS[preset].cues)) delete settings.cues;
    if (Array.isArray(settings.customCues) && settings.customCues.length === 0) delete settings.customCues;
    if (settings.nameGatedCues === true) delete settings.nameGatedCues;
    if (settings.proactiveGroup === false) delete settings.proactiveGroup;
    if (settings.debugTrace === false) delete settings.debugTrace;
  }
  const out = `${JSON.stringify(settings, null, 2)}\n`;
  parseSettings(out);
  writeWhole(settingsPath(home), out);
  if (wasDebug && settings.debugTrace !== true) {
    for (const path of [tracePath(home), oldTracePath(home)]) {
      try {
        rmSync(path, { force: true });
      } catch {
        // The setting is saved; a running listener, or the next start, deletes what is left.
      }
    }
  }
  return readWispSettings(home);
}

// The key the mic's id and name digests are made with (S13.5, D14): 32 random
// bytes, made once by `setup.mjs choose`, kept in the state folder, so a
// digest cannot be reversed by guessing device names. Null when there is none.
export function readKey(home) {
  try {
    if (!checkFile(keyPath(home))) return null;
    const text = (readText(keyPath(home), 256) ?? '').trim();
    return /^[0-9a-f]{64}$/.test(text) ? Buffer.from(text, 'hex') : null;
  } catch {
    return null;
  }
}

// The key, made first when it is not there.
export function ensureKey(home) {
  const have = readKey(home);
  if (have) return have;
  const key = randomBytes(32);
  writeWhole(keyPath(home), `${key.toString('hex')}\n`);
  return key;
}

// HMAC-SHA-256 of a device's id or name, in hex.
export const deviceDigest = (key, text) => createHmac('sha256', key).update(String(text)).digest('hex');
