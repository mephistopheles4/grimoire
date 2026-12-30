// Setup (docs/adr/0025-incantation-uses-one-local-speech-runtime.md). The person runs it in their own
// terminal, never a session: device and profile names go to that terminal
// only. It writes ~/.grimoire/incantation/settings.json, where listen.mjs's dip-off
// and dip-on change one key.
//
//   node setup.mjs devices                              the stamp and each microphone, by index
//   node setup.mjs profiles                             the speech runtime's profiles, by id
//   node setup.mjs choose <index> <stamp> <profile id> [parakeet | cohere]
//                                                       checks all three, pins ffmpeg, writes the settings
//   node setup.mjs runtime plan | install | verify [parakeet | cohere]
//                                                       the speech runtime (docs/spec/incantation/03-modules.md), with the
//                                                       hearing model named, else the settings' (incantation C59)
//   node setup.mjs runtime plan | add | remove <language>   a language beside English, such as french, or english, Pocket TTS's own: what it costs, fetch it, delete it (GRIM-823)
//   node setup.mjs wizard <act> ...                    the voice page's setup wizard, in JSON (incantation C57; wizard.mjs)
//   node setup.mjs name [<8 hex>]                       prints the voice's name, or sets it from observe/name-<8 hex>.txt (incantation C45)

import { lstatSync, readFileSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { HEARING, checkRuntime, findUv, installRuntime, planRuntime, platformKey, verifyRuntime } from './runtime/install.mjs';
import { ADDABLE } from './languages/index.mjs';
import { addLanguage, holdLanguages, languageState, planLanguage, removeLanguage, verifyLanguage } from './runtime/pocket.mjs';
import { ask, readChannel } from './listen.mjs';
import { listDevices, listingLines, resolveRecorder, stampOf } from './capture/ffmpeg.mjs';
import { loadEngine } from './engines/index.mjs';
import { makePlayer } from './player.mjs';
import { runWizard } from './wizard.mjs';
import { DEFAULT_NAME, SETTINGS_DEFAULTS, SETTINGS_KEYS, hearingOf, cleanCueText, cleanText, isName, observeDir, patchSettings, pickedVoicePath, readSettings, writeName, deviceDigest, ensureKey, readText, runDir, ensureState, settingsPath, writeWhole } from './lib.mjs';

// A refusal says what failed, then on a NEXT line what to do instead (AGENTS.md, "Refusals").
export const LINES = {
  phoneOff: 'setup: multiplayer is off, or nothing listens.\nNEXT: Type /incantation phone on.',
  phoneAway: 'The room is open over Tailscale. Type /incantation phone link to see its link.',
  usage: `usage: setup.mjs devices | profiles | choose <index> <stamp> <profile id> [parakeet | cohere] | runtime plan | install | verify [parakeet | cohere] | runtime plan | add | remove <${ADDABLE.map(language => language.id).join(' | ')}> | name [<8 hex>] | settings --stdin | preview --stdin | wizard <act> | phone-link\nNEXT: Run it again as the usage line above shows.`,
  recorder: 'setup: ffmpeg was not found on an absolute PATH entry outside this folder.\nNEXT: See README step 1.',
  devices: 'setup: ffmpeg listed no microphone.\nNEXT: See README step 4.',
  stale: 'setup: the microphone list changed since you listed it.\nNEXT: Run setup.mjs devices again.',
  index: 'setup: there is no microphone with that index.\nNEXT: Use a number that setup.mjs devices lists.',
  runtime: 'setup: the speech runtime is not installed.\nNEXT: Run /incantation install.',
  profile: 'setup: no Phonon voice with that id.\nNEXT: Run setup.mjs profiles, and use an id it lists.',
  voices: 'setup: no voice is installed.\nNEXT: Run setup.mjs runtime install first.',
  state: "setup: the ~/.grimoire/incantation folder cannot be used: part of it is missing or cannot be made or read, or a file and a folder stand in each other's place.\nNEXT: See README step 3.",
  failed: 'setup: could not save the settings.\nNEXT: See README step 3, then run setup.mjs choose again.',
  saved: 'setup: saved. Run /incantation in a session.',
  name: "setup: that name can't be used.\nNEXT: Use 1 to 24 letters, with one space, hyphen or apostrophe between words.",
  unset: 'setup: there are no usable settings yet.\nNEXT: Run /incantation install first.',
  patch: 'setup: that settings change is out of range.\nNEXT: Check the name, preset, or cue text and try again.',
  preview: 'setup: could not preview that cue.\nNEXT: Check that the voice runtime is installed and try again.',
};

// The next step after a runtime command that ends in a failure, under its own lines.
export const RUNTIME_NEXT = {
  plan: 'NEXT: See README step 1 for what this machine needs, then run setup.mjs runtime plan again.',
  install: 'NEXT: Fix what the lines above name (README step 1 lists what this machine needs), then run setup.mjs runtime install again: it fetches only the parts that are not ok.',
  verify: 'NEXT: Run setup.mjs runtime install to fetch the failed parts again.',
};

// The same for a language beside English, and for Pocket TTS's English.
export const languageLines = ({ id, name }) => ({
  voiceOn: `setup: voice is on, and ${name} cannot be added or removed under it.\nNEXT: Stop voice, then run it again.`,
  busy: 'setup: another add or remove of a language is running.\nNEXT: Wait for it to end, then run it again. When none is running, delete languages.lock in ~/.grimoire/incantation first.',
  absent: `setup: ${name} is not installed, so there is nothing to remove.\nNEXT: To add it, run setup.mjs runtime add ${id}.`,
  stays: `setup: ${name} could not be deleted: one of its folders is a link, or a file in it is in use.\nNEXT: Stop voice, look at ${id}, ${id}.next and ${id}.old in ~/.grimoire/incantation/runtime/pocket, then run setup.mjs runtime remove ${id} again.`,
  due: `${id} left as it is: it is damaged, or older than this release.\nNEXT: Stop voice, then run setup.mjs runtime add ${id}. It shows the download first.`,
  plan: `NEXT: See README, "Other languages, only if you add them", for which computers can have ${name}, and step 1 for uv, then run setup.mjs runtime plan ${id} again. The English voice works without it.`,
  add: `NEXT: Fix what the line above names (README step 1 lists what this machine needs), then run setup.mjs runtime add ${id} again. The English voice works as before.`,
});

// Every fresh `choose` writes this engine.
export const FRESH_ENGINE = 'sherpa';

// uv, run by the installer: no shell, no window, a named environment and the
// runtime folder as its working folder, all handed in. Its own words are not
// printed: they carry paths.
const runUv = (file, args, { cwd, env, signal }) =>
  new Promise(resolve =>
    execFile(file, args, { cwd, env, signal, shell: false, windowsHide: true, timeout: 40 * 60_000, maxBuffer: 10_000_000, encoding: 'utf8' }, (error, stdout) =>
      resolve({ code: error ? (typeof error.code === 'number' ? error.code : 1) : 0, stdout: stdout ?? '' }),
    ),
  );

// `setup.mjs runtime plan | install | verify` (S5.9). plan and verify print
// their lines at once; install prints a line per file and per part through
// `o.log` as it goes (it runs as a background command) and returns none of its
// own then.
async function runtimeCommand(args, o, platform) {
  const arch = o.arch ?? process.arch;
  const key = platformKey(platform, arch);
  const languages = o.languages ?? ADDABLE;
  const pocket = { home: o.home, platform, arch, release: o.release, pins: o.pocketPins, lockDir: o.lockDir };
  const language = languages.find(({ id }) => id === args[1]);
  // `runtime add <language> held`, as the voice server runs it: the end of stdin, so also of that server, ends the add.
  const isHeld = args[0] === 'add' && args[2] === 'held';
  if (language && args.length === (isHeld ? 3 : 2) && ['plan', 'add', 'remove'].includes(args[0])) return languageCommand(args[0], o, { ...pocket, language, signal: isHeld ? endOf(o) : undefined }, key);
  if (!['plan', 'install', 'verify'].includes(args[0]) || args.length > 2 || (args.length === 2 && !HEARING.includes(args[1]))) return { lines: [LINES.usage], code: 2 };
  const hearing = args[1] ?? keptHearing(o.home);
  if (args[0] === 'verify') {
    const verified = verifyRuntime({ home: o.home, platform, arch, hearing });
    const lines = verified.code ? [...verified.lines, RUNTIME_NEXT.verify] : verified.lines;
    let { code } = verified;
    for (const each of languages) {
      const checked = verifyLanguage(o.home, each);
      if (!checked) continue;
      lines.push(checked.line, ...(checked.code ? [languageLines(each).due] : []));
      code ||= checked.code;
    }
    return { lines, code };
  }
  const find = () => findUv({ platform, pathValue: o.pathValue, startDir: o.startDir, home: o.home, fs: o.fs });
  if (args[0] === 'plan') {
    const planned = planRuntime({ home: o.home, platform, arch, uv: find(), release: o.release, hearing });
    return { lines: planned.ok ? planned.lines : [...planned.lines, RUNTIME_NEXT.plan], code: planned.ok ? 0 : 1 };
  }
  const tools = { pathValue: o.pathValue, startDir: o.startDir, fs: o.fs, env: o.env ?? process.env, runUv: o.runUv ?? runUv, transport: o.transport, free: o.free, log: o.log };
  const done = await installRuntime({ home: o.home, platform, arch, hearing, release: o.release, pins: o.pins, lockDir: o.lockDir, ...tools });
  // No language is fetched here: its own add shows what that costs, and which hosts it asks, first.
  for (const each of languages) {
    if (!['damaged', 'outdated'].includes(languageState(o.home, key, each, pocket))) continue;
    o.log?.(languageLines(each).due);
    done.lines.push(languageLines(each).due);
  }
  if (done.code) o.log?.(RUNTIME_NEXT.install);
  return { lines: o.log ? [] : done.code ? [...done.lines, RUNTIME_NEXT.install] : done.lines, code: done.code };
}

function endOf(o) {
  const stop = new AbortController();
  void o.stdinEnded?.().then(() => stop.abort());
  return stop.signal;
}

// Whether a listener answers on the channel, so voice is on in some chat of this account.
const isVoiceOn = async home => (await ask(readChannel(home), 'ping', 2000)) === 'alive\n';

// The command is the person's yes to the download, as `runtime install` is, and its cost comes first.
async function languageCommand(act, o, asked, key) {
  const { language } = asked;
  const says = languageLines(language);
  const plan = () => planLanguage({ ...asked, uv: findUv({ platform: asked.platform, pathValue: o.pathValue, startDir: o.startDir, home: o.home, fs: o.fs }) });
  if (act === 'plan') {
    const planned = plan();
    return { lines: planned.ok ? planned.lines : [...planned.lines, says.plan], code: planned.ok ? 0 : 1 };
  }
  if (await (o.isVoiceOn ?? isVoiceOn)(o.home)) return { lines: [says.voiceOn], code: 1 };
  ensureState(o.home);
  const letGo = holdLanguages(o.home);
  if (!letGo) return { lines: [says.busy], code: 1 };
  try {
    return await changeLanguage(act, o, asked, key, { says, plan });
  } finally {
    letGo();
  }
}

async function changeLanguage(act, o, asked, key, { says, plan }) {
  const { language } = asked;
  if (act === 'remove') {
    const removed = removeLanguage(o.home, language);
    return { ok: { lines: [`${language.id} removed`], code: 0 }, absent: { lines: [says.absent], code: 1 }, failed: { lines: [says.stays], code: 1 } }[removed];
  }
  const planned = plan();
  if (!planned.ok) return { lines: [...planned.lines, says.plan], code: 1 };
  // Either hearing model will do: the choice of one is kept only once the person has chosen a mic.
  if (!HEARING.some(h => checkRuntime(o.home, key, o.pins, h).ok)) return { lines: [LINES.runtime], code: 1 };
  planned.lines.forEach(l => o.log?.(l));
  const done = await addLanguage({ ...asked, pathValue: o.pathValue, startDir: o.startDir, fs: o.fs, env: o.env ?? process.env, runUv: o.runUv ?? runUv, transport: o.transport, free: o.free, log: o.log, isVoiceOn: () => (o.isVoiceOn ?? isVoiceOn)(o.home) });
  if (done.code) o.log?.(says.add);
  return { lines: o.log ? [] : [...planned.lines, ...done.lines, ...(done.code ? [says.add] : [])], code: done.code };
}

const runListing = cwd => (file, args) =>
  new Promise(resolve =>
    execFile(file, args, { cwd, shell: false, windowsHide: true, timeout: 15_000, maxBuffer: 1_000_000, encoding: 'utf8' }, (error, stdout, stderr) => {
      if (error && (error.code === 'ENOENT' || error.killed)) return resolve(null);
      resolve(`${stdout ?? ''}\n${stderr ?? ''}`);
    }),
  );

// The keys a fresh choose keeps: dip, name, and Wisp settings. Read on
// their own, since settings from an older setup may be refused as a whole.
function kept(home) {
  let old;
  try {
    old = JSON.parse(readText(settingsPath(home)));
  } catch {
    return {};
  }
  const keep = {};
  if (old?.dip === false) keep.dip = false;
  for (const k of ['name', 'preset', 'cues', 'customCues', 'nameGatedCues', 'proactiveGroup', 'debugTrace']) {
    if (Object.hasOwn(old ?? {}, k) && SETTINGS_KEYS[k](old[k])) keep[k] = old[k];
  }
  return keep;
}

// The settings' hearing model, read as kept() reads its keys: a missing or
// unreadable file, or a value out of range, is Parakeet (incantation C59).
function keptHearing(home) {
  try {
    return hearingOf(JSON.parse(readText(settingsPath(home))));
  } catch {
    return HEARING[0];
  }
}

const MAX_STDIN = 65_536;
const PREVIEW_TIMEOUT_MS = 20_000;

async function readStdin(o) {
  if (typeof o.stdinText === 'string') {
    if (Buffer.byteLength(o.stdinText, 'utf8') > MAX_STDIN) throw new Error('patch');
    return o.stdinText;
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of process.stdin) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_STDIN) throw new Error('patch');
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function settingsCommand(args, o) {
  if (args.length !== 1 || args[0] !== '--stdin') return { lines: [LINES.usage], code: 2 };
  let given;
  try {
    given = JSON.parse(await readStdin(o));
  } catch {
    return { lines: [LINES.patch], code: 1 };
  }
  try {
    patchSettings(o.home, given);
  } catch (e) {
    if (e?.message === 'settings') return { lines: [LINES.unset], code: 1 };
    if (e?.message === 'patch') return { lines: [LINES.patch], code: 1 };
    throw e;
  }
  return { lines: ['settings ok'], code: 0 };
}

async function previewCommand(args, o, platform) {
  if (args.length !== 1 || args[0] !== '--stdin') return { lines: [LINES.usage], code: 2 };
  let given;
  try {
    given = JSON.parse(await readStdin(o));
  } catch {
    return { lines: [LINES.patch], code: 1 };
  }
  if (given === null || typeof given !== 'object' || Array.isArray(given) || typeof given.text !== 'string' || given.text.length > 128) {
    return { lines: [LINES.patch], code: 1 };
  }
  const cleaned = cleanCueText(given.text);
  const len = Array.from(cleaned).length;
  if (len < 1 || len > 28) return { lines: [LINES.patch], code: 1 };
  let settings;
  try {
    settings = readSettings(o.home);
  } catch (e) {
    if (e?.message === 'settings') return { lines: [LINES.unset], code: 1 };
    throw e;
  }
  const loader = o.loadEngine ?? loadEngine;
  let engine;
  let handle;
  let timer;
  const stopAll = () => {
    try { handle?.stop(); } catch {}
    try { engine?.close?.(); } catch {}
  };
  const onSignal = () => {
    stopAll();
    process.exit(1);
  };
  process.once('SIGTERM', onSignal);
  process.once('SIGINT', onSignal);
  try {
    const run = async () => {
      engine = await loader(settings.engine, { ...settings, home: o.home, platform, arch: o.arch ?? process.arch, env: o.env ?? process.env, ttsOnly: true });
      const wav = await engine.synthesize(cleaned);
      if (!wav) return { lines: [LINES.preview], code: 1 };
      const recorder = resolveRecorder({ platform, pathValue: o.pathValue, startDir: o.startDir, home: o.home, fs: o.fs });
      const player = o.player ?? makePlayer({ platform, recorder, tempDir: runDir(o.home), env: o.env ?? process.env });
      handle = player.play(wav);
      const played = await handle.done;
      return played ? { lines: ['preview ok'], code: 0 } : { lines: [LINES.preview], code: 1 };
    };
    const timed = new Promise(resolve => {
      timer = setTimeout(() => {
        stopAll();
        resolve({ lines: [LINES.preview], code: 1 });
      }, o.previewTimeoutMs ?? PREVIEW_TIMEOUT_MS);
    });
    return await Promise.race([run(), timed]);
  } catch {
    return { lines: [LINES.preview], code: 1 };
  } finally {
    clearTimeout(timer);
    process.off('SIGTERM', onSignal);
    process.off('SIGINT', onSignal);
    stopAll();
  }
}

// `setup.mjs name [<8 hex>]` (incantation C45): with nothing more, the current name;
// with 8 hex digits, the new name from observe/name-<8 hex>.txt, a file the
// session wrote with its file tool, so the person's words never reach a shell.
// The file is read once and deleted whatever the result; the name is checked,
// then written, every other key kept.
// The room's plain address, as the Brigade service writes it in run/network. It holds no code, and
// any other shape is not printed: the line goes into a chat.
function phoneLinkCommand(args, home) {
  if (args.length) return { lines: [LINES.usage], code: 2 };
  let link;
  let away;
  try {
    ({ link, away } = JSON.parse(readText(join(runDir(home), 'network'), 256) ?? '') ?? {});
  } catch {
    // No room, or a file that does not read: refused below.
  }
  if (link === undefined && away === true) return { lines: [LINES.phoneAway], code: 0 };
  return typeof link === 'string' && /^https:\/\/[0-9A-Za-z.:[\]-]{1,80}\/$/.test(link) ? { lines: [link], code: 0 } : { lines: [LINES.phoneOff], code: 1 };
}

async function nameCommand(args, home) {
  if (!args.length) {
    let name = DEFAULT_NAME;
    try {
      name = readSettings(home).name ?? DEFAULT_NAME;
    } catch {
      // No settings yet, or settings out of range: the greeting uses the default.
    }
    return { lines: [`name ${name}`], code: 0 };
  }
  if (args.length !== 1 || !/^[0-9a-f]{8}$/.test(args[0])) return { lines: [LINES.usage], code: 2 };
  const path = join(observeDir(home), `name-${args[0]}.txt`);
  let text = null;
  try {
    const st = lstatSync(path);
    if (st.isFile() && !st.isSymbolicLink() && st.size <= 256) text = readFileSync(path, 'utf8');
  } catch {
    // missing or unreadable: refused below as no name
  }
  rmSync(path, { force: true });
  // A file tool may add a byte-order mark or line breaks at the end; neither is part of the name.
  const name = text?.replace(/^\uFEFF/, '').replace(/[\r\n]+$/, '');
  if (!isName(name)) return { lines: [LINES.name], code: 1 };
  try {
    writeName(home, name);
  } catch (e) {
    if (e?.message === 'settings') return { lines: [LINES.unset], code: 1 };
    throw e;
  }
  await notifyReload(home);
  return { lines: [`name ${name}`], code: 0 };
}

function notifyReload(home) {
  let ch;
  try {
    ch = JSON.parse(readText(join(runDir(home), 'listen.json'), 256) ?? '');
  } catch {
    return Promise.resolve();
  }
  if (!Number.isInteger(ch?.port) || ch.port < 1 || ch.port > 65535 || typeof ch?.token !== 'string' || !/^[0-9a-f]{64}$/.test(ch.token)) {
    return Promise.resolve();
  }
  return new Promise(done => {
    const socket = connect({ host: '127.0.0.1', port: ch.port }, () => socket.write(`reload ${ch.token}\n`));
    const t = setTimeout(() => socket.destroy(), 1000);
    socket.on('error', () => {});
    socket.on('close', () => {
      clearTimeout(t);
      done();
    });
  });
}

// Everything a test replaces comes in through `o`: the platform, the PATH
// value, the start folder, the recorder's file system and listing, the engine.
// Returns the lines to print and the exit code.
export async function runSetup(argv, o) {
  const platform = o.platform ?? process.platform;
  const [command, ...args] = argv;
  if (!['devices', 'profiles', 'choose', 'runtime', 'name', 'settings', 'preview', 'wizard', 'phone-link'].includes(command)) return { lines: [LINES.usage], code: 2 };
  // Reads one file and makes nothing.
  if (command === 'phone-link') return phoneLinkCommand(args, o.home);
  // Start runs `name` on every start, and `settings`/`preview` must refuse pre-install with zero mkdir.
  if (command === 'name') return nameCommand(args, o.home);
  if (command === 'settings') return settingsCommand(args, o);
  if (command === 'preview') return previewCommand(args, o, platform);
  // The wizard's plan, state and voices make no folder; what lists or opens the mic needs the run folder.
  if (command === 'wizard') {
    if (!['state', 'plan', 'voices'].includes(args[0])) {
      try {
        ensureState(o.home);
      } catch {
        return { lines: [LINES.state], code: 1 };
      }
    }
    const done = await runWizard(args, { ...o, emit: o.emit ?? (value => o.log?.(JSON.stringify(value))) }, platform);
    return done.refused ? { lines: [done.refused], code: done.code } : { lines: done.out.map(value => JSON.stringify(value)), code: 0 };
  }
  try {
    ensureState(o.home);
  } catch {
    return { lines: [LINES.state], code: 1 };
  }
  if (command === 'runtime') return runtimeCommand(args, o, platform);
  // The engine of the hearing model being chosen: named, else kept (incantation C59).
  const hearing = command === 'choose' && HEARING.includes(args[3]) ? args[3] : keptHearing(o.home);
  const engine = o.engine ?? (await (o.loadEngine ?? loadEngine)(FRESH_ENGINE, { home: o.home, platform, arch: o.arch ?? process.arch, hearing }));
  const recorderOf = () => resolveRecorder({ platform, pathValue: o.pathValue, startDir: o.startDir, home: o.home, fs: o.fs });
  const listOf = async recorder => listDevices({ recorder, platform, run: o.list ?? runListing(runDir(o.home)) });

  if (command === 'profiles') {
    const profiles = await engine.profiles();
    if (!profiles?.length) return { lines: [LINES.voices], code: 1 };
    return { lines: profiles.filter(p => SETTINGS_KEYS.profile(p.id)).map(p => `${p.id} ${cleanText(p.name, 64)}${p.engine ? ` (${cleanText(p.engine, 32)})` : ''}`), code: 0 };
  }
  const recorder = recorderOf();
  if (!recorder) return { lines: [LINES.recorder], code: 1 };
  const { devices } = await listOf(recorder);
  if (!devices.length) return { lines: [LINES.devices], code: 1 };
  if (command === 'devices') return { lines: listingLines(devices), code: 0 };

  if (args.length < 3 || args.length > 4 || !/^\d{1,3}$/.test(args[0]) || !/^[0-9a-f]{16}$/.test(args[1]) || (args.length === 4 && !HEARING.includes(args[3]))) return { lines: [LINES.usage], code: 2 };
  const index = Number(args[0]);
  if (args[1] !== stampOf(devices)) return { lines: [LINES.stale], code: 1 };
  if (index >= devices.length) return { lines: [LINES.index], code: 1 };
  if (!SETTINGS_KEYS.profile(args[2])) return { lines: [LINES.profile], code: 1 };
  const profiles = await engine.profiles();
  if (!profiles?.length) return { lines: [LINES.voices], code: 1 };
  if (!profiles.some(p => p.id === args[2])) return { lines: [LINES.profile], code: 1 };
  // The mic is kept as keyed digests of its id and name, never as text (S13.5);
  // the key is made at the first choose and stays, so older digests keep matching.
  const key = ensureKey(o.home);
  const settings = { ...SETTINGS_DEFAULTS, engine: FRESH_ENGINE, profile: args[2], device: { index, stamp: args[1], id: deviceDigest(key, devices[index].id), name: deviceDigest(key, devices[index].name) }, recorder, ...kept(o.home), ...(hearing === 'cohere' ? { hearing } : {}) };
  for (const [k, v] of Object.entries(settings)) if (!SETTINGS_KEYS[k](v)) return { lines: [LINES.usage], code: 2 };
  writeWhole(settingsPath(o.home), `${JSON.stringify(settings, null, 2)}\n`);
  rmSync(pickedVoicePath(o.home, 'en'), { force: true }); // one of Pocket TTS's in its place is a pick of its own, after this
  return { lines: [LINES.saved], code: 0 };
}

// stdin as `wizard level` reads it: its first line, if the voice server sends one, and its end, which stops the
// capture. Both come from one reader, made on the first ask; a first line longer than MAX_STDIN is none.
function stdinLines() {
  let made;
  const make = () => {
    if (made) return made;
    let text = '';
    let first;
    const firstLine = new Promise(done => (first = done));
    const ended = new Promise(done => {
      process.stdin.on('data', chunk => {
        if (text === null) return;
        text += chunk.toString('utf8');
        const at = text.indexOf('\n');
        if (at >= 0) {
          first(text.slice(0, at));
          text = null;
        } else if (text.length > MAX_STDIN) {
          first(undefined);
          text = null;
        }
      });
      const end = () => {
        first(undefined);
        done();
      };
      process.stdin.on('end', end).on('close', end).resume();
    });
    return (made = { firstLine, ended });
  };
  return { stdinFirst: () => make().firstLine, stdinEnded: () => make().ended };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let result;
  process.stdout.on('error', () => {}); // the voice server that reads it has ended: an add still has to clean up
  try {
    result = await runSetup(process.argv.slice(2), { home: homedir(), pathValue: process.env.PATH ?? process.env.Path, startDir: process.cwd(), env: process.env, log: l => process.stdout.write(`${l}\n`), ...stdinLines() });
  } catch (e) {
    result = { lines: [e?.message === 'state' ? LINES.state : LINES.failed], code: 1 };
  }
  process.stdout.write(`${result.lines.join('\n')}\n`, () => process.exit(result.code));
}
