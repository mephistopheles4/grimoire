// `setup.mjs wizard <act>`: what the voice page's setup wizard asks of this computer (incantation C57).
// Each act prints one JSON object on a line, or, for `level`, one per closed bucket, for the voice
// server alone, which passes it to the page. A mic's name and a heard line go there and nowhere
// else: no file, no log. A refusal is a plain line and its NEXT step, as every setup.mjs refusal is.
//
//   wizard state                                whether setup is done, and the kept model, voice and mic
//   wizard plan <model>                         each part's state and size, the total and the minutes
//   wizard devices                              the mics by name, the list's stamp, the kept one
//   wizard level <index> <stamp> [listed]       the mic's level digits, until stdin closes or 60 s; with `listed`,
//                                               stdin's first line is the list `devices` made, for the voice server
//   wizard hear <index> <stamp> <model>         one line said into the mic, written out
//   wizard voices                               the voices offered, and each language beside English, and Pocket TTS's English, with its state, size and voices
//   wizard play <voice>                         that voice says its own line
//   wizard speak <language> <voice>             a voice of an added language says its own line
//   wizard pick <language> <voice>              that voice speaks the language from the next start on

import { execFile } from 'node:child_process';
import { captureArgs, listDevices, pickDevice, resolveRecorder, stampOf } from './capture/ffmpeg.mjs';
import { loadEngine } from './engines/index.mjs';
import { frameBytes, levelDb } from './gate.mjs';
import { openWith, stopRecorder } from './listener/mic.mjs';
import { METER, Meter } from './meter.mjs';
import { makePlayer } from './player.mjs';
import { HEARING, INSTALL_ORDER, PARTS, RATE_BYTES_PER_S, checkRuntime, fetchOptional, filesHere, findUv, planRuntime, mb as mbOf, platformKey } from './runtime/install.mjs';
import { ADDABLE } from './languages/index.mjs';
import { fetchVoice, languageState, pickedVoice, planLanguage, pocketGap, voicesHere } from './runtime/pocket.mjs';
import { VOICES, cleanText, deviceDigest, hearingOf, readKey, readSettings, readText, readWispSettings, runDir, settingsPath, pickedVoicePath, voiceFile, voiceLanguage, writeWhole } from './lib.mjs';

// The line every voice says on Play (GRIM-388): Wisp, by the name the person gave it, greets in that voice and asks
// one short, warm thing, the greeting and the ask each picked at random.
export const PLAY_GREETINGS = Object.freeze(['Hello there', 'Hi', 'Hey there', 'Hello', 'Hi there', 'Hey']);
export const PLAY_ASKS = Object.freeze(['Do you want to pair up?', 'Shall we build something together?', 'What are we making today?', 'Ready when you are.', 'Glad to meet you.']);
const oneOf = (list, pick) => list[Math.min(list.length - 1, Math.floor(pick() * list.length))];
export const playLine = (name, pick = Math.random) => `${oneOf(PLAY_GREETINGS, pick)}, I'm ${name}. ${oneOf(PLAY_ASKS, pick)}`;

/** How long a 16-bit mono WAV the engine made plays, in ms: its data after the 44-byte header, at its rate. */
const wavMs = wav => {
  const rate = wav.length >= 44 ? wav.readUInt32LE(24) : 0;
  return rate ? Math.round(((wav.length - 44) / 2 / rate) * 1000) : 0;
};

// How long `level` runs at most, and how long `hear` records.
export const LEVEL_MS = 60_000;
// The setup page's meter closes a bucket with every 30 ms frame the mic is read in, the finest it can, and the
// voice server hands each digit to the page as it comes; the band's meter stays at 250 ms.
export const LEVEL_METER = Object.freeze({ ...METER, bucketMs: METER.frameMs });
// How long `level ... listed` waits for the list on stdin before it lists the mics itself.
const LISTED_WAIT_MS = 2_000;
export const HEAR_MS = 5_000;
const RATE = 16_000;

export const WIZARD_LINES = {
  usage: 'usage: setup.mjs wizard state | plan <model> | devices | level <index> <stamp> | hear <index> <stamp> <model> | voices | play <voice> | speak <language> <voice> | pick <language> <voice>\nNEXT: Run it again as the usage line above shows.',
  recorder: 'setup: ffmpeg was not found on an absolute PATH entry outside this folder.\nNEXT: See README step 1.',
  devices: 'setup: ffmpeg listed no microphone.\nNEXT: Plug a mic in, then look again.',
  stale: 'setup: the microphone list changed since it was shown.\nNEXT: Look at the list again, and pick the mic once more.',
  capture: 'setup: the mic gave no sound.\nNEXT: Close other programs that use it, or allow it in the settings of the system, then try again.',
  hearing: 'setup: the hearing model is not on this computer.\nNEXT: Wait for the download to finish, then try again.',
  heard: 'setup: the line could not be written out.\nNEXT: Try again, a little closer to the mic.',
  voice: 'setup: no voice with that id.\nNEXT: Pick a voice from the list.',
  absent: 'setup: that voice is not on this computer.\nNEXT: Press Play to bring it here, then pick it again.',
  speak: 'setup: that voice could not play.\nNEXT: Press Play again. When it fails again, press Remove, then Add.',
  play: 'setup: that voice could not play.\nNEXT: Wait for the download to finish, then press Play again.',
};

const refusal = line => ({ refused: line, code: 1 });
const usage = () => ({ refused: WIZARD_LINES.usage, code: 2 });
const answer = value => ({ out: [value], code: 0 });

function recorderOf(o, platform) {
  return resolveRecorder({ platform, pathValue: o.pathValue, startDir: o.startDir, home: o.home, fs: o.fs });
}

// As setup.mjs lists them: no shell, a time limit, both streams read.
const runListing = cwd => (file, args) =>
  new Promise(resolve =>
    execFile(file, args, { cwd, shell: false, windowsHide: true, timeout: 15_000, maxBuffer: 1_000_000, encoding: 'utf8' }, (error, stdout, stderr) => {
      if (error && (error.code === 'ENOENT' || error.killed)) return resolve(null);
      resolve(`${stdout ?? ''}\n${stderr ?? ''}`);
    }),
  );

async function listing(o, platform) {
  const recorder = recorderOf(o, platform);
  if (!recorder) return { refused: WIZARD_LINES.recorder };
  const { row, devices } = await listDevices({ recorder, platform, run: o.list ?? runListing(runDir(o.home)) });
  if (!devices.length) return { refused: WIZARD_LINES.devices };
  return { recorder, row, devices };
}

// The settings as the guard reads them, or undefined when there are none usable.
function settingsOf(home) {
  try {
    return readSettings(home);
  } catch {
    return undefined;
  }
}

// The mic the settings keep, by its keyed digests, as the listener finds it.
function keptIndex(home, devices, settings) {
  if (!settings?.device) return null;
  const key = readKey(home);
  const { device, how } = pickDevice(devices, settings.device, text => (key ? deviceDigest(key, text) : ''));
  return device && how !== 'fallback' ? devices.indexOf(device) : null;
}

// The model the settings name, read loosely: a file that is there but out of range still names one.
function keptHearing(home) {
  try {
    return hearingOf(JSON.parse(readText(settingsPath(home))));
  } catch {
    return HEARING[0];
  }
}

// Whether the whole runtime is on disk for that model, as the guard checks it. A test says so itself.
const runtimeOk = (o, platform, arch, hearing) => (o.runtimeOk ? o.runtimeOk(hearing) : checkRuntime(o.home, platformKey(platform, arch), o.pins, hearing).ok);

async function state(o, platform, arch) {
  const settings = settingsOf(o.home);
  const hearing = settings ? hearingOf(settings) : keptHearing(o.home);
  const runtime = runtimeOk(o, platform, arch, hearing);
  if (!settings) return answer({ set: false, hearing, runtime });
  const found = await listing(o, platform);
  const index = found.devices ? keptIndex(o.home, found.devices, settings) : null;
  const mic = index === null ? null : cleanText(found.devices[index].name, 64);
  // The languages that are set up, for the summary, by their voices alone: the page's Voice step looks at every file.
  const languages = languagesOf(o).flatMap(language => {
    const here = voicesHere(o.home, language);
    return here.length ? [{ id: language.id, name: language.name, voice: language.voices.find(v => v.id === pickedVoice(o.home, language, here)).name }] : [];
  });
  const english = englishOf(o);
  const own = english && pickedVoice(o.home, english, voicesHere(o.home, english));
  return answer({ set: true, hearing, runtime, voice: settings.profile, ...(own ? { english: english.voices.find(v => v.id === own).name } : {}), mic, languages });
}

// The plan's lines as the page draws them: no host, no path.
export function planOf(lines, ok) {
  const parts = [];
  let mb = 0;
  let minutes = 0;
  for (const line of lines) {
    const part = line.split(' ', 1)[0];
    const sized = /^(\w+) (present|missing) (\d+) MB$/.exec(line);
    if (sized && PARTS.includes(part)) parts.push({ part, state: sized[2], mb: Number(sized[3]) });
    else if (PARTS.includes(part) && /^\w+ (unavailable|skipped) /.test(line)) parts.push({ part, state: line.split(' ')[1] });
    const total = /^total download (\d+) MB, .* about (\d+) min/.exec(line);
    if (total) minutes = Number(total[2]);
  }
  // The total is what is missing; with nothing missing, nothing downloads.
  mb = parts.reduce((n, p) => n + (p.state === 'missing' ? p.mb : 0), 0);
  if (!mb) minutes = 0;
  // The cause before what it skips: no uv, then a part this platform has none of.
  const why = ok ? undefined : [/^uv is required/, / unavailable /, / skipped /].map(rule => lines.find(l => rule.test(l))).find(Boolean);
  return { ok, parts, mb, minutes, ...(why ? { why } : {}) };
}

function plan(args, o, platform, arch) {
  if (args.length !== 1 || !HEARING.includes(args[0])) return usage();
  const uv = findUv({ platform, pathValue: o.pathValue, startDir: o.startDir, home: o.home, fs: o.fs });
  const planned = planRuntime({ home: o.home, platform, arch, uv, release: o.release, pins: o.pins, hearing: args[0] });
  // With the order the install fetches them, so the page knows which part comes next.
  return answer({ ...planOf(planned.lines, planned.ok), order: [...INSTALL_ORDER] });
}

async function devices(o, platform) {
  const found = await listing(o, platform);
  if (found.refused) return refusal(found.refused);
  const mics = found.devices.map((d, index) => ({ index, name: cleanText(d.name, 64) }));
  // `listing` is for the voice server alone, which keeps it a short while and strips it from the page's answer: a
  // level capture of the same list then skips listing the mics again (GRIM-386).
  return answer({ stamp: stampOf(found.devices), mics, kept: keptIndex(o.home, found.devices, settingsOf(o.home)), listing: { row: found.row, devices: found.devices.map(({ name, id }) => ({ name, id })) } });
}

// The device an index and stamp name, as `choose` checks them.
async function picked(args, o, platform) {
  if (!/^\d{1,3}$/.test(args[0] ?? '') || !/^[0-9a-f]{16}$/.test(args[1] ?? '')) return { usage: true };
  const found = await listing(o, platform);
  if (found.refused) return found;
  if (args[1] !== stampOf(found.devices) || Number(args[0]) >= found.devices.length) return { refused: WIZARD_LINES.stale };
  return { ...found, device: found.devices[Number(args[0])] };
}

// The mic's sound, 16-bit mono 16 kHz, until `stop()`: the listener's own capture.
function capture({ recorder, row, device }, o, platform) {
  if (o.capture) return o.capture(device);
  const child = openWith(recorder, captureArgs(platform, row, device.id), { cwd: runDir(o.home), platform });
  child.on('error', () => {});
  const exited = new Promise(done => child.once('exit', done));
  return { stdout: child.stdout, stop: () => void stopRecorder(child, exited, { platform }) };
}

// Frames of the capture, `frameBytes()` each, to `each` until `done` resolves.
function frames(stream, each) {
  const size = frameBytes();
  let rest = Buffer.alloc(0);
  stream.on('data', chunk => {
    rest = Buffer.concat([rest, chunk]);
    while (rest.length >= size) {
      each(rest.subarray(0, size));
      rest = rest.subarray(size);
    }
  });
}

// The list the voice server sent on stdin, as `picked` would answer it, or undefined to list the mics here: one that
// is not whole, or not the list the stamp names, is not used.
async function listedPick(args, o, platform) {
  const recorder = recorderOf(o, platform);
  if (!recorder || !o.stdinFirst) return undefined;
  const line = await Promise.race([o.stdinFirst(), new Promise(done => setTimeout(done, LISTED_WAIT_MS))]);
  let given;
  try {
    given = JSON.parse(line ?? '');
  } catch {
    return undefined;
  }
  const isDevice = d => d && typeof d.name === 'string' && typeof d.id === 'string' && d.name.length <= 512 && d.id.length <= 512;
  if (!Number.isInteger(given?.row) || given.row < 0 || given.row > 9 || !Array.isArray(given.devices) || given.devices.length > 64 || !given.devices.every(isDevice)) return undefined;
  const devices = given.devices.map(({ name, id }) => ({ name, id }));
  if (args[1] !== stampOf(devices) || Number(args[0]) >= devices.length) return undefined;
  return { recorder, row: given.row, devices, device: devices[Number(args[0])] };
}

async function level(args, o, platform) {
  const isListed = args.length === 3 && args[2] === 'listed';
  if (args.length !== 2 && !isListed) return usage();
  if (!/^\d{1,3}$/.test(args[0] ?? '') || !/^[0-9a-f]{16}$/.test(args[1] ?? '')) return usage();
  const given = isListed ? await listedPick(args, o, platform) : undefined;
  const found = given ?? (await picked(args.slice(0, 2), o, platform));
  if (found.usage) return usage();
  if (found.refused) return refusal(found.refused);
  const meter = new Meter(LEVEL_METER);
  const sound = capture(found, o, platform);
  const clock = o.clock ?? (() => Date.now());
  let heard = false;
  frames(sound.stdout, frame => {
    heard = true;
    if (meter.add(levelDb(frame), clock())) o.emit?.({ digits: meter.digits });
  });
  // The page holds stdin open while it asks; its end, or the most a level runs, ends the capture.
  await new Promise(resolve => {
    const timer = setTimeout(resolve, o.levelMs ?? LEVEL_MS);
    // Run as a program, setup.mjs gives the end of its stdin; with none, only the time limit or the mic ends it.
    const ended = o.stdinEnded ? o.stdinEnded() : new Promise(() => {});
    ended.then(() => (clearTimeout(timer), resolve()));
    sound.stdout.on('end', () => (clearTimeout(timer), resolve()));
  });
  sound.stop();
  if (heard) return { out: [], code: 0 };
  // A list from the voice server can be out of date: a mic unplugged since. Listing again says so, as a stale list.
  if (given) {
    const fresh = await picked(args.slice(0, 2), o, platform);
    if (fresh.refused) return refusal(fresh.refused);
  }
  return refusal(WIZARD_LINES.capture);
}

async function hear(args, o, platform, arch) {
  if (args.length !== 3 || !HEARING.includes(args[2])) return usage();
  const found = await picked(args, o, platform);
  if (found.usage) return usage();
  if (found.refused) return refusal(found.refused);
  if (!runtimeOk(o, platform, arch, args[2])) return refusal(WIZARD_LINES.hearing);
  const sound = capture(found, o, platform);
  const chunks = [];
  let bytes = 0;
  const most = (RATE * 2 * (o.hearMs ?? HEAR_MS)) / 1000;
  await new Promise(resolve => {
    const timer = setTimeout(resolve, (o.hearMs ?? HEAR_MS) + 2_000);
    sound.stdout.on('data', chunk => {
      chunks.push(chunk);
      bytes += chunk.length;
      if (bytes >= most) (clearTimeout(timer), resolve());
    });
    sound.stdout.on('end', () => (clearTimeout(timer), resolve()));
  });
  sound.stop();
  if (!bytes) return refusal(WIZARD_LINES.capture);
  const pcm = Buffer.concat(chunks).subarray(0, most);
  let engine;
  try {
    engine = await (o.loadEngine ?? loadEngine)('sherpa', { home: o.home, platform, arch, env: o.env ?? process.env, hearing: args[2], profile: Object.keys(VOICES)[0] });
    const got = await engine.transcribe(pcm);
    const text = typeof got === 'string' ? got : got?.text;
    const lang = typeof got === 'object' && /^[a-z]{2}$/.test(got?.lang ?? '') ? got.lang : undefined;
    if (typeof text !== 'string') return refusal(WIZARD_LINES.heard);
    return answer({ text: cleanText(text, 500), ...(lang ? { lang } : {}) });
  } catch {
    return refusal(WIZARD_LINES.heard);
  } finally {
    try { engine?.close?.(); } catch {}
  }
}

const allOf = o => o.languages ?? ADDABLE;
const languagesOf = o => allOf(o).filter(language => language.code !== 'en');
/** Pocket TTS's own English, whose picked voice speaks in place of Phonon's. */
const englishOf = o => allOf(o).find(language => language.code === 'en');

// A language beside English, or Pocket TTS's English, as the page draws it: `state` is languageState's, or `unavailable`, and `why` says what stands
// in the way of an add. `mb`, `diskMb` and `minutes` are what Add or Update costs.
function languageRow(language, o, platform, arch) {
  const { id, name, isChecked } = language;
  const key = platformKey(platform, arch);
  const asked = { pins: o.pocketPins, lockDir: o.lockDir };
  const here = voicesHere(o.home, language);
  const row = { id, name, isChecked, voices: language.voices.map(v => ({ id: v.id, name: v.name, here: here.includes(v.id), ...(v.from ? { from: v.from } : {}) })), kept: pickedVoice(o.home, language, here) ?? null };
  const gap = pocketGap(key, o.release, o.pocketPins);
  if (gap) return { ...row, state: 'unavailable', why: gap };
  const state = languageState(o.home, key, language, asked);
  if (state === 'ok') return { ...row, state };
  const uv = findUv({ platform, pathValue: o.pathValue, startDir: o.startDir, home: o.home, fs: o.fs });
  const { ok, download, disk } = planLanguage({ home: o.home, platform, arch, language, uv, release: o.release, ...asked });
  return { ...row, state, mb: mbOf(download), diskMb: mbOf(disk), minutes: Math.max(1, Math.ceil(download / RATE_BYTES_PER_S / 60)), ...(ok ? {} : { why: 'uv is required' }) };
}

// Every English voice, each with whether its file is on this computer: Everly's comes with Phonon, the others
// when Install or Play fetches them (GRIM-388).
function voices(o, platform, arch) {
  const kept = settingsOf(o.home)?.profile;
  const here = filesHere(o.home, 'phonon', platformKey(platform, arch), o.pins);
  return answer({ voices: Object.entries(VOICES).map(([id, name]) => ({ id, name, lang: voiceLanguage(id), here: here.has(voiceFile(id)) })), kept: kept ?? null, ...(englishOf(o) ? { english: languageRow(englishOf(o), o, platform, arch) } : {}), languages: languagesOf(o).map(language => languageRow(language, o, platform, arch)) });
}

// `play <voice> held`, as the voice server runs it: the end of stdin is the page's Stop, which ends the line at once,
// or the load before it (GRIM-388). Run without `held`, from a terminal, stdin is not read.
//
// `make` brings the voice's file when it is not here, and answers the line as { wav, madeMs }, or null. `madeMs` is how long
// the line alone took to make.
async function sound(held, make, failed, o, platform) {
  let stopped = false;
  let stopNow = () => {};
  if (held) void o.stdinEnded?.().then(() => ((stopped = true), stopNow()));
  const recorder = recorderOf(o, platform);
  if (!recorder) return refusal(WIZARD_LINES.recorder);
  const engines = [];
  const load = async settings => {
    const engine = await (o.loadEngine ?? loadEngine)('sherpa', { home: o.home, platform, arch: o.arch ?? process.arch, env: o.env ?? process.env, ttsOnly: true, ...settings });
    engines.push(engine);
    return engine;
  };
  let handle;
  try {
    const made = await make(load, () => stopped);
    if (stopped) return answer({ stopped: true });
    if (!made?.wav) return refusal(failed);
    const { wav, madeMs } = made;
    const player = o.player ?? makePlayer({ platform, recorder, tempDir: runDir(o.home), env: o.env ?? process.env });
    handle = player.play(wav);
    // The page's Play turns from loading to playing on this line, for as long as the line plays.
    o.emit?.({ sounding: true, ms: wavMs(wav), ...(madeMs === undefined ? {} : { madeMs }) });
    const ended = new Promise(done => (stopNow = done));
    const done = await Promise.race([handle.done, ended.then(() => 'stopped')]);
    if (done === 'stopped') return answer({ stopped: true });
    return done ? answer({ played: true }) : refusal(failed);
  } catch {
    return refusal(failed);
  } finally {
    try { handle?.stop(); } catch {}
    for (const engine of engines) try { engine.close?.(); } catch {}
  }
}

async function play(args, o, platform, arch) {
  const [voice, held] = args;
  if (args.length < 1 || args.length > 2 || (args.length === 2 && held !== 'held')) return usage();
  if (!Object.hasOwn(VOICES, voice)) return refusal(WIZARD_LINES.voice);
  return sound(held, async (load, isStopped) => {
    // A voice not on this computer comes first, alone: the press of Play is the yes for its one file (GRIM-388).
    const key = platformKey(platform, arch);
    if (!filesHere(o.home, 'phonon', key, o.pins).has(voiceFile(voice))) {
      const got = await (o.fetchOptional ?? fetchOptional)({ home: o.home, platform, arch, part: 'phonon', file: voiceFile(voice), ...(o.pins ? { pins: o.pins } : {}), ...(o.transport ? { transport: o.transport } : {}) });
      if (!got) return null;
    }
    if (isStopped()) return null;
    return { wav: await (await load({ profile: voice })).synthesize(playLine(readWispSettings(o.home).name, o.random)) };
  }, WIZARD_LINES.play, o, platform);
}

// The same for an added language, with the time that making the line took: the page says so when it is slow here.
async function speak(args, o, platform) {
  const [id, voice, held] = args;
  if (args.length < 2 || args.length > 3 || (args.length === 3 && held !== 'held')) return usage();
  const language = allOf(o).find(l => l.id === id);
  if (!language?.voices.some(v => v.id === voice)) return refusal(WIZARD_LINES.voice);
  return sound(held, async (load, isStopped) => {
    if (!(await (o.fetchVoice ?? fetchVoice)({ home: o.home, language, id: voice, ...(o.transport ? { transport: o.transport } : {}) }))) return null;
    if (isStopped()) return null;
    const pocket = (await load({})).pocket();
    if (!pocket?.languages.some(l => l.code === language.code && l.isWhole) || !(await pocket.load(language.code)) || isStopped()) return null;
    const began = performance.now();
    const wav = await pocket.say(language.words.hello.replace('{name}', () => readWispSettings(o.home).name), language.code, voice);
    return { wav, madeMs: Math.round(performance.now() - began) };
  }, WIZARD_LINES.speak, o, platform);
}

function pick(args, o) {
  if (args.length !== 2) return usage();
  const language = allOf(o).find(l => l.id === args[0]);
  if (!language?.voices.some(v => v.id === args[1])) return refusal(WIZARD_LINES.voice);
  if (!voicesHere(o.home, language).includes(args[1])) return refusal(WIZARD_LINES.absent);
  writeWhole(pickedVoicePath(o.home, language.code), args[1]);
  return answer({ picked: true });
}

// One act of the wizard. Returns the objects to print, one per line, and the exit code; `level`
// prints its digits through `o.emit` as they come.
export async function runWizard(args, o, platform) {
  const arch = o.arch ?? process.arch;
  const [act, ...rest] = args;
  switch (act) {
    case 'state':
      return rest.length ? usage() : state(o, platform, arch);
    case 'plan':
      return plan(rest, o, platform, arch);
    case 'devices':
      return rest.length ? usage() : devices(o, platform);
    case 'level':
      return level(rest, o, platform);
    case 'hear':
      return hear(rest, o, platform, arch);
    case 'voices':
      return rest.length ? usage() : voices(o, platform, arch);
    case 'play':
      return play(rest, o, platform, arch);
    case 'speak':
      return speak(rest, o, platform);
    case 'pick':
      return pick(rest, o);
    default:
      return usage();
  }
}
