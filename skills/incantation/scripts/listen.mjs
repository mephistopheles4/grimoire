// The always-on listener (docs/spec/incantation/03-modules.md, and its amendments). Node built-ins only.
//
//   node listen.mjs start   holds the mic open until its session ends or it is stopped
//   node listen.mjs start pipe   the same, held by the program that ran it: that program alone hears and speaks, over the listener's own input and output (holder.mjs)
//   node listen.mjs start pipe phone   the same, and the phone pipe opens, its token given to the holder alone (docs/spec/incantation/03-modules.md)
//   node listen.mjs wait    prints what was heard, once a turn is waiting
//   node listen.mjs stop    stops the running listener, through its own channel
//   node listen.mjs mute    the person's mic mute (T11); unmute undoes it
//   node listen.mjs working the session is acting now: the status word shows working until the session's next line is spoken or a turn is heard
//   node listen.mjs work-on the same, said by the mod for the session: answers working, or held with words waiting, or waiting after a question
//   node listen.mjs mute-voice | unmute-voice   incantation's own voice, apart from the mic: while muted a say counts as played and makes no audio
//   node listen.mjs dip-off | dip-on    does other sound go down while a line plays? Kept in the settings; needs no running listener
//   node listen.mjs page-mic-off | page-mic-on    may the PC's Incantation page hold the mic (incantation C28)? Kept in the settings; read at the next start
//   node listen.mjs idle    returns once no reply is playing and no turn is being heard (T12)
//   node listen.mjs status  prints listening, hearing, thinking, working, speaking or muted
//   node listen.mjs say <8 hex>  speaks the text in observe/say-<8 hex>.txt, in the person's voice (T18)
//   node listen.mjs ask <8 hex>  the same, for a line that asks for a yes: with a chat in the voice room, the listener keeps whose yes counts (room.mjs)
//   node listen.mjs pass    hands the last turn delivered to the joined chat: passed, held or refused
//   node listen.mjs remove  takes the joined chat out: out, or nobody
//
// It reaches the engine only through the seam: synthesize() for each reply,
// which it plays itself through a player it owns (so it knows when a reply
// starts and ends, and can kill it), and transcribe() for each turn, in
// memory, on 127.0.0.1. The mic is never muted by the session: only the person
// mutes it, by voice or through the channel (T11). It writes no audio and no
// heard text to any file or log. Its status file holds one fixed word. The lines
// it speaks itself, but for progress lines, are kept in run/spoken for the band,
// the newest 20, until the listener ends. Every line it prints is fixed text, or
// the heard text a waiter asked for.

import { execFile, spawn } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { lstatSync, readFileSync, rmSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { captureArgs, fallbackName, listDevices, pickDevice, resolveRecorder } from './capture/ffmpeg.mjs';
import { isEngine, loadEngine } from './engines/index.mjs';
import { normalizeSpeech } from './engines/sherpa.mjs';
import { Gate, HeardQueue, Joiner, KNOBS, frameBytes, heardLines, heardNotice, heardPart, isBackchannel, isClosing, isFragment, isMuteWord, isStopWord, isUnmuteWord, isWait, levelDb, playedPart } from './gate.mjs';
import { DEFAULT_NAME, FAMILIAR_PRESETS, RETIRED_CUES, SETTINGS_DEFAULTS, WISP_CUES, checkFile, cleanCueText, cleanText, commandPath, deviceDigest, isName, isNameAddressed, joinedPath, joinedVoice, levelsPath, observeDir, speakersPath, readKey, readSettings, readText, readWispSettings, runDir, ensureState, spokenLine, spokenPath, statusPath, typedPath, voiceLanguage, voicePath, writeDip, writePageMic, writeWhole } from './lib.mjs';
import { liftWav, makeDip } from './dip.mjs';
import { openHolder } from './holder.mjs';
import { METER, Meter, Speakers, levelsLine } from './meter.mjs';
import { findPlayer, makePlayer } from './player.mjs';
import { RefFeed, isEcho, makeAec, wavTo16k } from './echo.mjs';
import { makeTrace, traceHasWords, wordCount } from './trace.mjs';
import { makeOutput, makeSpeech, wavSamples } from './stream.mjs';
import { openLink } from './room-link.mjs';
import { APPS, LINK_VERSION, NO_NAME_NEEDED, Room, backgroundLines, isAddressed } from './room.mjs';
import { TAG, lineMs, micPath, openPhonePipe, phonePath, shareOf, voicesPath } from './phone.mjs';
import { TurnHold, makeTurnJudge } from './turn.mjs';

class Stop extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}
const SHOWN_MAX = 20; // lines said that the band can still show
const stop = reason => {
  throw new Stop(reason);
};

export const REASONS = ['recorder', 'device', 'mic', 'engine', 'settings', 'state', 'session', 'stt', 'busy', 'warm', 'ended', 'waiting', 'relay'];

const listenFile = home => join(runDir(home), 'listen.json');

// The channel's address, from listen.json, or null. Never printed.
export function readChannel(home) {
  try {
    if (!checkFile(listenFile(home))) return null;
    const given = JSON.parse(readText(listenFile(home)));
    if (!Number.isInteger(given?.port) || given.port < 1 || given.port > 65535 || typeof given.token !== 'string' || !/^[0-9a-f]{64}$/.test(given.token)) return null;
    return given;
  } catch {
    return null;
  }
}

// One exchange on the channel: sends `<command> <token>`, resolves the reply
// (until the listener closes the connection), or null when nothing answers.
export function ask(channel, command, timeoutMs = 0) {
  return new Promise(resolve => {
    if (!channel) return resolve(null);
    const socket = connect({ host: '127.0.0.1', port: channel.port });
    let out = '';
    let timer = null;
    if (timeoutMs) timer = setTimeout(() => socket.destroy(), timeoutMs);
    socket.setEncoding('utf8');
    socket.on('connect', () => socket.write(`${command} ${channel.token}\n`));
    socket.on('data', d => {
      if (out.length < 1_000_000) out += d;
    });
    socket.on('error', () => {});
    socket.on('close', () => {
      clearTimeout(timer);
      resolve(out || null);
    });
  });
}

const sameToken = (given, token) => {
  if (!/^[0-9a-f]{64}$/.test(given)) return false;
  return timingSafeEqual(Buffer.from(given, 'hex'), token);
};

// A device listing through the recorder: stdout and stderr joined, or null.
// ffmpeg prints the Windows and macOS listings on stderr, the Linux one on stdout.
export const runListing = (cwd, run = execFile) => (file, args) =>
  new Promise(resolve =>
    run(file, args, { cwd, shell: false, windowsHide: true, timeout: 15_000, maxBuffer: 1_000_000, encoding: 'utf8' }, (error, stdout, stderr) => {
      if (error && (error.code === 'ENOENT' || error.killed)) return resolve(null);
      resolve(`${stdout ?? ''}\n${stderr ?? ''}`);
    }),
  );

// What `wait` may print: only lines in the listener's own grammar (S6). Any
// other line, from whatever answers on the port listen.json names, is dropped.
const ONE_NAME = "[\\p{L}][\\p{L}\\p{M} '-]{0,23}";
const QUOTED = '"(?:[^"\\\\\\n]|\\\\["\\\\])*"';
const WAIT_LINE = new RegExp(
  [
    '^(?:',
    'Heard(?: \\(after reply\\))?: "(?:[^"\\\\\\n]|\\\\["\\\\])*"',
    '|from \\[voice from [\\p{L}\\p{N} -]{1,32} on "[\\p{L}\\p{N} -]{1,32}"\\]',
    '|timing: wait \\d{1,5} stt \\d{1,6}',
    '|plays \\d{1,4}',
    '|spoken [a-z]{2}(?: [a-z]{2}){0,13} answer [a-z]{2}',
    '|ready \\d{1,6} voice [A-Za-z0-9-]{1,64}',
    '|mic-fallback "[^"\\\\\\n]{1,64}"',
    '|dropped \\d{1,4}',
    "|name [\\p{L}][\\p{L}\\p{M} '-]{0,23}",
    `|room: group(?: proactive)?|${NO_NAME_NEEDED}`,
    // With a chat in the voice room (room.mjs).
    `|background (?:the owner|[\\p{L}\\p{N} -]{1,32}, a guest|${ONE_NAME})(?:, to ${ONE_NAME}| said): ${QUOTED}`,
    '|background left out \\d{1,5}',
    `|answers your question|(?:asked for|not here:|left the room:) ${ONE_NAME}`,
    `|in the room: ${ONE_NAME} on (?:${APPS.join('|')})`,
    '|interrupted heard (?:nothing|"(?:[^"\\\\\\n]|\\\\["\\\\])*")',
    '|stt-dropped|say-failed|dip-none|mic-muted|mic-unmuted|progress-due|quiet \\d{1,4}|stopped',
    `|listener error (?:${REASONS.join('|')})`,
    ')$',
  ].join(''),
  'u',
);
export const waitLines = out =>
  String(out)
    .split('\n')
    .filter(l => WAIT_LINE.test(l))
    .map(l => `${l}\n`)
    .join('');

// One `say` on the channel: `say <token> <byte count>` and then that many bytes
// of UTF-8 text. Resolves the listener's one fixed line, or null when nothing
// answers. The text goes to the listener in memory, over 127.0.0.1, and nowhere else.
export const SAY_REPLIES = ['speaking', 'say-failed', 'say-held', 'say-refused', 'say-busy', 'say-no-player'];

/** The longest progress line, in characters, and the most bytes of the two versions of one as they are sent. */
export const PROGRESS_CHARS = 200;
export const PROGRESS_BYTES = 1000;
const isQuestion = text => /\?["')\]\u201d\u2019]*\s*$/.test(text);

// The instant acknowledgement (W3, W6, S5.2; incantation C56): Wisp-native cues.
export const SPINNERS = [...WISP_CUES, ...RETIRED_CUES];
const cueKey = text => String(text).normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();
const SPINNER_KEYS = new Set(SPINNERS.map(cueKey));
/** Active cue phrases from current settings (preset starter cues + enabled custom cues). */
const activeCueTexts = s => {
  const preset = s?.preset && Object.hasOwn(FAMILIAR_PRESETS, s.preset) ? s.preset : 'wisp';
  const starter = Array.isArray(s?.cues) ? s.cues : FAMILIAR_PRESETS[preset].cues;
  const custom = Array.isArray(s?.customCues) ? s.customCues.filter(c => c?.on).map(c => c.text) : [];
  return [...starter, ...custom];
};
/** An index into `n` spinner words, never `last` again while there is another. */
export function pickSpinner(n, last, rand = Math.random) {
  if (n <= 1) return 0;
  const skip = last >= 0 && last < n;
  const i = Math.min(Math.floor(rand() * (skip ? n - 1 : n)), skip ? n - 2 : n - 1);
  return skip && i >= last ? i + 1 : i;
}
// A WAV with `ms` of silence in front (the player loses its first moment while it
// opens the device). Anything that is not a plain 44-byte-header PCM WAV is returned as it came.
export function leadSilence(wav, ms = 150) {
  if (!Buffer.isBuffer(wav) || wav.length <= 44 || wav.toString('latin1', 0, 4) !== 'RIFF' || wav.toString('latin1', 36, 40) !== 'data') return wav;
  const pad = Buffer.alloc(Math.round((wav.readUInt32LE(24) * ms) / 1000) * wav.readUInt16LE(22) * 2);
  const data = Buffer.concat([pad, wav.subarray(44)]);
  const head = Buffer.from(wav.subarray(0, 44));
  head.writeUInt32LE(36 + data.length, 4);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}
// `writtenAt`, in clock ms, is when the session wrote the line: the listener holds one written before the last turn
// it delivered (GRIM-602). A listener started before it knew that time closes the connection at once, so it is sent
// the line once more without it. A say that ran out of time is never sent again: its line may still play.
// The same for the mark of a line that asks for a yes: one that old has no voice room.
async function sendSay(channel, text, timeoutMs = 0, writtenAt = null, isAsk = false) {
  const first = await sendOnce(channel, text, timeoutMs, writtenAt, isAsk);
  if (first.out !== null || first.timedOut || (writtenAt === null && !isAsk) || (await ask(channel, 'ping', 2000)) !== 'alive\n') return first.out;
  return (await sendOnce(channel, text, timeoutMs, null, false)).out;
}

// One progress line (GRIM-317), as `{ text, plain }`: `progress <token> <byte count>` and then that many bytes of JSON.
// Resolves `speaking` or `progress-dropped`; a listener too old to know `progress` closes the connection, and nothing is said.
export async function sendProgress(channel, given, timeoutMs = 60_000) {
  const { out } = await sendBody(channel, 'progress', JSON.stringify(given), timeoutMs);
  return out === 'speaking\n' ? 'speaking' : 'progress-dropped';
}

function sendOnce(channel, text, timeoutMs, writtenAt, isAsk) {
  const body = String(text);
  if (channel && Buffer.byteLength(body) > 99_999) return Promise.resolve({ out: 'say-refused\n', timedOut: false });
  return sendBody(channel, 'say', body, timeoutMs, `${writtenAt === null ? '' : ` ${Math.max(0, Math.floor(writtenAt))}`}${isAsk ? ' ask' : ''}`);
}

function sendBody(channel, word, text, timeoutMs, more = '') {
  return new Promise(done => {
    let timedOut = false;
    const resolve = out => done({ out, timedOut });
    if (!channel) return resolve(null);
    const body = Buffer.from(text, 'utf8');
    const socket = connect({ host: '127.0.0.1', port: channel.port });
    let out = '';
    let timer = null;
    if (timeoutMs) timer = setTimeout(() => ((timedOut = true), socket.destroy()), timeoutMs);
    socket.setEncoding('utf8');
    socket.on('connect', () => socket.write(Buffer.concat([Buffer.from(`${word} ${channel.token} ${body.length}${more}\n`, 'latin1'), body])));
    socket.on('data', d => {
      if (out.length < 1000) out += d;
    });
    socket.on('error', () => {});
    socket.on('close', () => {
      clearTimeout(timer);
      resolve(out || null);
    });
  });
}

// How loud a WAV is in each `ms` of it, in dBFS. None for one that can't be read.
function levelsOf(wav, ms) {
  const line = wavSamples(wav);
  if (!line) return [];
  const { buffer, byteOffset, byteLength } = line.samples;
  const bytes = Buffer.from(buffer, byteOffset, byteLength);
  const size = Math.round((line.rate * ms) / 1000) * 2;
  return Array.from({ length: Math.ceil(byteLength / size) }, (_, i) => levelDb(bytes.subarray(i * size, (i + 1) * size)));
}

const withTimeout = (promise, ms) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms).unref())]);

// Ends the recorder: its stop signal, then SIGKILL if it has not exited within
// the grace. macOS's avfoundation capture ignores SIGTERM and ends on SIGINT;
// one that outlived the listener kept the mic open with parent PID 1 (GRIM-57).
export async function stopRecorder(child, exited, { platform = process.platform, graceMs = 2000 } = {}) {
  const within = ms => Promise.race([exited.then(() => true), new Promise(r => setTimeout(() => r(false), ms).unref())]);
  try {
    child.kill(platform === 'darwin' ? 'SIGINT' : 'SIGTERM');
  } catch {}
  if (await within(graceMs)) return;
  try {
    child.kill('SIGKILL');
  } catch {}
  await within(1000);
}

// The pipe a phone or the PC's page is heard through, on every OS (incantation C28). A listener
// another app holds (Codex, Antigravity) opens it too (docs/spec/incantation/03-modules.md): its token goes to the holder
// alone, and each delivery to the holder carries its speaker's tag, so a guest's words never come under
// the owner's label. A holder asks for it by name (`start pipe phone`, as the voice server runs it), so a
// model that runs `start pipe` from a shell gets no token in its output. A test gives its own.
export const pickSource = ({ holder, phone = false, given }) => (given !== undefined ? given : holder && !phone ? null : openPhonePipe);

// The listener. Everything a test replaces comes in through `options`: the
// engine, the recorder (its listing and its spawn), the parent, a clock and
// the knobs. The command line passes only `home`, and `pipe` (its input and
// output) when a holder started it. `source` opens the phone pipe (phone.mjs,
// docs/spec/incantation/03-modules.md), which also carries the PC's page (incantation C28): by default on every OS (pickSource),
// and none when it is null. Resolves { done, stop } once
// it is listening; rejects with { reason } when it cannot start. `done`
// resolves with the reason it ended.
export async function startListener(options = {}) {
  const { home } = options;
  const platform = options.platform ?? process.platform;
  const knobs = { ...KNOBS, ...options.knobs };
  const clock = options.clock ?? (() => performance.now());
  let finished = false;
  let finish = async () => {};
  // The program that holds this listener, if one does (docs/spec/incantation/03-modules.md). When it
  // goes while the listener is still starting, the start ends there, with no mic opened.
  const holder = options.pipe ? openHolder({ ...options.pipe, error: new Stop('stopped') }) : null;
  const whileHeld = promise => (holder ? Promise.race([promise, holder.gone]) : promise);

  try {
    if (typeof home !== 'string' || !home) stop('settings');
    let settings;
    try {
      settings = readSettings(home);
    } catch (e) {
      return stop(e.message === 'state' ? 'state' : 'settings');
    }
    if (!isEngine(settings.engine)) stop('engine');
    try {
      ensureState(home);
    } catch {
      stop('state');
    }
    const run = runDir(home);
    const ownProfile = settings.profile; // the engine keeps the voice it started with
    // The turn trace (GRIM-429 S3): one line a turn, with the words only while debug mode is on.
    // A trace left with words in it while debug mode is off is deleted whole (S3.4).
    const trace = makeTrace({ home, max: knobs.traceBytes });
    const debugOn = () => settings.debugTrace === true;
    if (!debugOn() && traceHasWords(home)) trace.clear();

    // The recorder: found at each start by the platform rule, so an ffmpeg update needs no new setup.
    const recorder = options.recorder ?? {
      path: resolveRecorder({ platform, pathValue: process.env.PATH ?? process.env.Path, startDir: process.cwd(), home }),
      list: runListing(run),
      spawn: (file, args) => spawn(file, args, { cwd: run, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }),
    };
    if (!recorder.path) stop('recorder');

    // The device: the saved mic, wherever it sits in the list now (found by the
    // digest of its id, then of its name), or another when it is gone, named in
    // the first delivery so the session says so (S5.5). With no key the digests
    // match nothing, and settings from before (no id or name) match by stamp and index.
    const listing = await whileHeld(listDevices({ recorder: recorder.path, platform, run: recorder.list }));
    if (listing.row < 0) stop('device');
    const key = readKey(home);
    const { device, how } = pickDevice(listing.devices, settings.device, text => (key ? deviceDigest(key, text) : ''));
    if (!device) stop('device');
    const micNotice = how === 'fallback' ? `mic-fallback "${fallbackName(device.name)}"` : null;

    // One listener at a time.
    const live = readChannel(home);
    if (live && (await whileHeld(ask(live, 'ping', 1000))) === 'alive\n') stop('busy');

    let engine;
    try {
      engine = options.engine ?? (await whileHeld(loadEngine(settings.engine, { ...settings, home, platform, arch: options.arch ?? process.arch })));
    } catch (e) {
      return stop(e instanceof Stop ? e.reason : 'engine');
    }
    if (!(await whileHeld(engine.health()))) stop('engine');
    const tailMs = Math.min(Math.max(engine.tailMs ?? knobs.tailMs, 0), 1500);
    const gateKnobs = { ...knobs, tailMs };

    // The PC's own mic's gate. Each phone that opens its mic gets its own beside it (docs/spec/incantation/03-modules.md).
    const gate = new Gate({ silenceMs: settings.endOfSpeechMs, knobs: gateKnobs, t: clock() });
    gate.nearMiss = debugOn();
    const gates = () => [gate, ...[...phones.values()].map(phone => phone.gate)];
    // A line playing, a sound of ours and a delivery are every gate's to know: voice on any device cuts a line (S8.3).
    const allGates = {
      playback: (count, t) => gates().forEach(g => g.playback(count, t)),
      sound: (on, t) => gates().forEach(g => g.sound(on, t)),
      delivered: t => gates().forEach(g => g.delivered(t)),
    };
    const queue = new HeardQueue(gateKnobs);
    const joiner = new Joiner(gateKnobs);
    // The voice room (GRIM-622): its rules, the joined chat's link while one is in, and the turns that wait to be placed.
    const room = new Room({ knobs, name: () => settings.name ?? DEFAULT_NAME });
    let link = null;
    let incoming = [];
    let isInviting = false;
    let isWarm = false;
    let leftName = null; // the chat that left since the last delivery
    const notices = new Map();
    const token = randomBytes(32);
    const parentPid = options.parentPid ?? process.ppid;
    const currentPpid = options.ppid ?? (() => process.ppid);
    const parentAlive =
      options.parentAlive ??
      (pid => {
        try {
          process.kill(pid, 0);
          return true;
        } catch (e) {
          return e.code === 'EPERM';
        }
      });
    let waiter = null;
    let child = null;
    let childExited = null;
    let server;
    let lastDeliveryAt = Date.now();
    let rateTimer = null;
    let idleTimer = null;
    let noWaiterTimer = null;
    // No wait connects within relayWaitMs of ready: the mod that relays heard turns is not running (S4.7).
    let relayTimer = null;
    let everWaited = false;
    let parentTimer = null;
    let sttMs = 0;
    let sttFails = 0;
    let transcribing = Promise.resolve();
    let playing = 0;
    // How loud the line being played is, one level for each mic frame still to come.
    let lineLevels = [];
    let plays = 0;
    let userMuted = false; // the person's mute, by voice or through the channel, and nobody else's (T11)
    let thinkingUntil = 0;
    let workingUntil = null; // the session said it is acting now (clock time it lapses); a spoken line or a heard turn ends it
    let progressFrom = 0; // the clock time the progress beat counts from, unless a line ended later
    let lineEndedAt = -Infinity; // the clock time the last line stopped sounding, whoever's it was
    let says = 0; // the session's lines taken, played or not yet
    let isAsking = false; // the session's last line was a question, and nobody has spoken since
    let heardWholeAt = null; // the clock time the room chat's last line played to its end, until a turn is heard on any mic or a line starts
    let isMakingProgress = false; // the audio of a progress line is being made, or it waits to start
    let voiceMuted = false; // incantation's own voice, apart from the mic: a say counts as played and makes no audio
    let ending = false; // the holder ends the voice: nothing heard and not delivered counts any more
    let unheard = 0; // turns the gate handed over whose text is not settled yet
    const endedChains = new Set(); // cut turns whose continuation did not come
    // Each chat's cue clips, in its own voice.
    const cues = { room: { clips: [], keys: [], last: -1 }, joined: { clips: [], keys: [], last: -1 } };
    let cueGen = 0;
    let cueEchoKeys = new Set(SPINNER_KEYS);
    const recentCueEcho = []; // { key, at } for 4 s on clock()
    let previewing = false;
    let lastSettingsName = settings.name ?? DEFAULT_NAME;
    const isRecentCueEcho = (text, at = clock()) => {
      const k = cueKey(text);
      if (!k) return false;
      return recentCueEcho.some(e => at - e.at >= -500 && at - e.at <= 4000 && e.key === k);
    };
    const isCueEcho = text => {
      const k = cueKey(text);
      if (!k) return false;
      if (cueEchoKeys.has(k)) return true;
      return isRecentCueEcho(text);
    };
    let spinner = null; // the handle of the spinner word playing now
    let lastPlayEvent = 0;
    let joinTimer = null;
    let heartbeat = null;
    let commandTimer = null;
    let phoneQuiet = null; // the PC's page as its mic that sends nothing this long is let go
    let lastState = '';
    let voicesText = ''; // up here, since `finish` reads it and can run before `writeVoices` is there
    // The replies this listener plays itself (T18): the one playing, the says
    // accepted and not yet finished, and a count that a barge-in or a stop moves on,
    // so a say that was waiting behind a cut reply is dropped with it.
    const rawPlayer = options.player ?? makePlayer({ platform, recorder: recorder.path, tempDir: run });
    // The echo stack (S5.8), each layer optional: a missing part or a failed worker
    // leaves frames and turns as they were. A test that gives its own player gets no
    // layer unless it gives one too.
    const own = !!options.player;
    const off = { active: false, close() {} };
    // Every line played is also the canceller's reference, and the last lines spoken
    // are what a heard echo is matched against (text kept in memory only).
    const refFeed = new RefFeed();
    const aec = options.aec ?? (own ? { ...off, process: async frame => frame } : makeAec({ home, platform }));
    // One ffplay for as long as the output stays the same, so the speaker delay stays
    // put and the canceller converges once (incantation C23). On Windows what the speaker
    // really plays, notification sounds included, is the better reference; while it
    // runs, the player's own samples are not added again.
    const ffplay = own ? null : findPlayer({ platform, recorder: recorder.path });
    // `options.output` is for the tests: a steady player on a made-up ffplay.
    const output = options.output ?? (own ? { stream: null, loopback: options.loopback ?? off, close() {} } : makeOutput({ home, platform, cwd: run, refFeed, ffplay: ffplay && /ffplay(\.exe)?$/i.test(ffplay.file) ? ffplay.file : null }));
    const { stream, loopback } = output;
    const speech = options.speech === undefined ? (own ? null : makeSpeech({ home })) : options.speech;
    const turnJudge = options.turnJudge ?? (own ? { ...off, done: () => Promise.resolve(null) } : makeTurnJudge({ home, platform }));
    // The end-of-speech wait (GRIM-510 S4): while Smart Turn judges a pause, judgedEndMs, or the person's own wait when
    // that is lower; without it, the person's wait is the whole rule, since nothing else guards a pause mid-sentence.
    const endWait = () => (turnJudge.active ? Math.min(settings.endOfSpeechMs, knobs.judgedEndMs) : settings.endOfSpeechMs);
    // How long after its last voice a turn that sounds finished goes (GRIM-599). Setup writes the default into every
    // settings file, so a saved default is a wait nobody chose.
    const finishedWait = () => ((settings.endOfSpeechMs ?? SETTINGS_DEFAULTS.endOfSpeechMs) === SETTINGS_DEFAULTS.endOfSpeechMs ? knobs.finishedWaitMs : settings.endOfSpeechMs);
    const spoken = [];
    const noteSpoken = text => {
      if (!text) return;
      spoken.push({ text, at: Date.now() });
      while (spoken.length > 3) spoken.shift();
    };
    const recentSpoken = () => spoken.filter(s => Date.now() - s.at < 30_000).map(s => s.text);
    // The PC's own mic (docs/spec/incantation/03-modules.md): `pc`, the recorder, or `page`, the PC's own Incantation page
    // (incantation C28), whose lines play there. Both are the owner's words, with no tag. Every phone's mic
    // is heard beside it, each under its own tag, in `phones` by its number on the pipe (S8.2).
    let micFrom = 'pc';
    let phonePipe = null;
    let roomPeers = 0; // non-mine joined phones reported by the service ('u' frame, incantation C56)
    const phones = new Map(); // n -> { n, tag, gate, hold, speech, carry, quiet }
    const leftHolds = new Set(); // the holds of phones that left with a turn still in them
    const isOwnerTag = tag => typeof tag === 'string' && tag.startsWith('[voice from the owner on "');
    const isGroupRoom = () => roomPeers > 0 || [...phones.values()].some(phone => !isOwnerTag(phone.tag));
    const isNameGated = () => isGroupRoom() && settings.nameGatedCues !== false;
    const phonesHearing = () => [...phones.values()].some(phone => phone.gate.hearing);
    const anyHearing = () => gate.hearing || phonesHearing();
    let phoneUnheard = 0; // phone turns whose text is not settled yet
    let pcUnheard = 0; // and this computer's, but for those said while it was muted
    const voiceWords = new Set(); // what run/voices says (S8.7.2)
    // Each mute is one device's (docs/spec/incantation/03-modules.md): `userMuted` is this computer's, its mic or its page's,
    // and a phone's mute is that phone's own, which sends silence. A phone is heard whatever this computer's mute says.
    const silenced = () => userMuted;
    // The PC's own player, or its steady output.
    const playHere = (wav, heard) => {
      if (stream) return stream.play(wav, heard);
      const handle = rawPlayer.play(heard);
      if (!handle) return handle;
      if (!loopback.active) refFeed.add(wavTo16k(wav));
      return {
        done: handle.done,
        played: () => handle.played?.(),
        level: (db, rampMs) => handle.level?.(db, rampMs),
        stop() {
          if (!loopback.active) refFeed.clear();
          handle.stop();
        },
      };
    };
    const player = {
      available: rawPlayer.available,
      name: rawPlayer.name,
      // `heard` is what sounds; `wav`, the line without its lift, is the canceller's reference.
      // Every line plays on the PC's output and goes down to the phones as it starts (S8.7.1); its handle ends on the PC.
      play(wav, heard = wav) {
        // The PC's page, while it is the PC's mic, is the PC's output too: its played or failed ends the line, and that
        // browser takes it out of what it hears (incantation C28). The service passes the same `w` on to the phones.
        if (micFrom === 'page' && phonePipe?.isJoined()) return phonePipe.play(heard);
        const down = phonePipe?.send(heard) ?? null;
        const here = playHere(wav, heard);
        if (!here) {
          down?.stop();
          return here;
        }
        if (!down) return here;
        return {
          done: here.done,
          played: () => here.played?.(),
          level(db, rampMs) {
            down.level?.(db, rampMs);
            here.level?.(db, rampMs);
          },
          stop() {
            down.stop();
            here.stop();
          },
        };
      },
    };
    // Other sound goes down while a line plays (incantation C24). The setting is read
    // before each line, so a change holds from the next one.
    const dip = options.dip ?? (own ? null : makeDip({ home, platform, dB: knobs.dipDb }));
    let toldNoDip = false;
    const dipOn = () => {
      try {
        return dip !== null && readSettings(home).dip !== false;
      } catch {
        return dip !== null && settings.dip !== false;
      }
    };
    let current = null;
    // What each chat's lines need: `heard`, what the person heard of them since its last delivery (GRIM-429 S4), and `cut`,
    // what of a joined chat's was heard when one was talked over; `inSay`, its lines taken and not over, played in order
    // on `tail`; `epoch`, which a cut or a kept turn moves on, so a line that waited is dropped; and `turns`, the kept
    // turns alone: a line that one overtook is answered say-held. `own` is the listener's own lines.
    const makeLane = () => ({ heard: [], cut: null, inSay: 0, tail: Promise.resolve(), epoch: 0, turns: 0 });
    const lanes = { room: makeLane(), joined: makeLane(), own: makeLane() };
    const isSaying = () => Object.values(lanes).some(lane => lane.inSay > 0);
    let next = null; // the line that is about to play
    // The line playing now, and how much of it played, for the `interrupted heard` notice.
    let playingLine = { handle: null, line: null, played: () => 0 };
    // The line lowered by voice over it (GRIM-429 S6.1), and how much of it had played then: the cut point
    // if a turn stops it (S4.3). Null while no line is lowered.
    let lowered = null;
    // When a turn that is a request was last delivered. A line written before that was written without it (GRIM-602).
    let turnGivenAt = -Infinity;
    let given = 0; // the deliveries the holder was handed, and the count at the last one with a real turn (GRIM-515)
    let turnGiven = 0;
    const idlers = new Set(); // connections waiting for no reply to be playing (T12)
    let idlePoll = null;

    // Is the session acting now (`working`), and has the status word not lapsed?
    const isWorking = () => workingUntil !== null && clock() < workingUntil;
    // The one word on screen (T9): muted, hearing, speaking, working, thinking or listening.
    const stateWord = () => (silenced() ? 'muted' : roomWord());
    // The word without this computer's mute, which is its own: joined devices show it while this computer is muted (incantation C55).
    const roomWord = () => ((silenced() ? phonesHearing() : anyHearing()) ? 'hearing' : playing > 0 ? 'speaking' : isWorking() ? 'working' : Date.now() < thinkingUntil ? 'thinking' : 'listening');
    const writeStatus = (force = false) => {
      const word = stateWord();
      writeLevels(force);
      if (!force && word === lastState) return;
      lastState = word;
      try {
        writeWhole(voicePath(home), voiceMuted ? 'muted\n' : 'on\n');
      } catch {
        // A convenience, like the status word.
      }
      try {
        writeWhole(statusPath(home), `${word}\n`);
      } catch {
        // The status line is a convenience: a file that will not write never stops the listener.
      }
    };
    // The loudness for the band and the page (T16, and brigade/voice/DESIGN.md): the stamp, the word and 24 digits, written when
    // the digits or the word change, and on the heartbeat so a reader can tell a gone listener.
    const meter = new Meter({ ...METER, frameMs: knobs.frameMs });
    let lastLevels = '';
    let wroteLevels = false;
    // Who is heard now, for the chips beside the creature (incantation C55): this computer's mic as `''` and each phone by its tag.
    const speakers = new Speakers();
    let lastSpeakers = null;
    let wroteSpeakers = false;
    function writeSpeakers(force = false) {
      const now = clock();
      const heard = [...(gate.hearing ? [''] : []), ...[...phones.values()].filter(phone => phone.gate.hearing).map(phone => phone.tag)];
      // A muted mic is heard by no one, so it is not named.
      const tags = speakers.note(heard, now).filter(tag => tag !== '' || !silenced());
      const shown = { tags, ...(silenced() && { room: roomWord() }) };
      const body = JSON.stringify(shown);
      if (!force && body === lastSpeakers) return;
      lastSpeakers = body;
      try {
        writeWhole(speakersPath(home), `${JSON.stringify({ stamp: Date.now(), ...shown })}\n`);
        wroteSpeakers = true;
      } catch {
        // A convenience, like the status word.
      }
    }
    // Who is in the room beside this chat, for the band and the page. A chat whose link dropped is `gone` there until
    // another comes in, so the owner sees why it does not answer.
    let goneChat = null;
    let lastJoined = null;
    function writeJoined(force = false) {
      const { chat } = room;
      const shown = chat ? { name: chat.name, app: chat.app, is: room.isBusy ? 'busy' : room.owes.joined !== null ? 'answering' : null } : goneChat;
      const body = shown && JSON.stringify(shown);
      if (body === lastJoined && !(force && shown)) return;
      try {
        if (shown) writeWhole(joinedPath(home), `${JSON.stringify({ stamp: Date.now(), ...shown })}\n`);
        else rmSync(joinedPath(home), { force: true });
        lastJoined = body;
      } catch {
        // Tried again on the next beat.
      }
    }
    function writeLevels(force = false) {
      writeSpeakers(force);
      writeJoined(force);
      const body = `${stateWord()} ${meter.digits}`;
      if (!force && body === lastLevels) return;
      lastLevels = body;
      try {
        writeWhole(levelsPath(home), levelsLine(Date.now(), stateWord(), meter.digits));
        wroteLevels = true;
      } catch {
        // A convenience, like the status word.
      }
    }
    // The newest lines said, for the band (GRIM-103): never what the person said, and no
    // spinner word. A heard turn or a typed message only raises the group number, so the next
    // line said begins a new group and nothing changes before it. No lines, no file. A write that fails (the band
    // reading at that moment, on Windows) is tried again on the command beat.
    let shownLines = [];
    let shownGroup = 0;
    let shownDirty = false;
    const saveShown = () => {
      try {
        if (shownLines.length) {
          const from = shownLines.findIndex(l => l.group === shownLines.at(-1).group);
          writeWhole(spokenPath(home), JSON.stringify({ from, lines: shownLines.map(l => l.text), ...(shownLines.some(l => l.by) && { own: settings.name ?? DEFAULT_NAME, by: shownLines.map(l => l.by) }) }));
        } else rmSync(spokenPath(home), { force: true });
        shownDirty = false;
      } catch {
        shownDirty = true;
      }
    };
    // `by` is the joined chat's name on a line of its own, and null on this chat's.
    const showLine = (text, by = null) => {
      pollTyped(); // a message typed since the last beat comes before this line
      const line = { text, group: shownGroup, by };
      if (by) holder?.joined?.({ line: { who: by, text } });
      // A holder has the lines itself. In the file, every open Claude Code session would draw what another app's chat said.
      if (holder) return line;
      shownLines = [...shownLines, line].slice(-SHOWN_MAX);
      saveShown();
      return line;
    };
    const clearShown = () => {
      if (!shownLines.length) return;
      shownLines = [];
      saveShown();
    };
    const pollTyped = () => {
      if (shownDirty) saveShown();
      try {
        lstatSync(typedPath(home));
      } catch {
        return;
      }
      shownGroup++;
      try {
        rmSync(typedPath(home), { force: true });
      } catch {
        // Still there: looked at again on the next beat.
      }
    };
    // The band's click (T16): a file holding exactly `mute` or `unmute`, written to the
    // run folder, read once and removed. A link, a big file or a stale one is removed unread.
    const pollCommand = () => {
      const path = commandPath(home);
      let st;
      try {
        st = lstatSync(path);
      } catch {
        return;
      }
      let word = '';
      try {
        if (st.isFile() && !st.isSymbolicLink() && st.size <= 16 && Date.now() - st.mtimeMs <= knobs.commandFreshMs) word = readFileSync(path, 'utf8').trim();
      } catch {
        // Unreadable: removed below, unread.
      }
      rmSync(path, { force: true });
      if (word === 'mute' || word === 'unmute') setMuted(word === 'mute', { agoMs: Math.max(0, Date.now() - st.mtimeMs) });
      // The band's second button: the listener's own voice, apart from the mic.
      if (word === 'mute-voice' || word === 'unmute-voice') setVoiceMuted(word === 'mute-voice');
      if (word === 'remove') remove();
    };

    let resolveDone;
    const done = new Promise(r => (resolveDone = r));
    finish = async reason => {
      if (finished) return;
      finished = true;
      for (const t of [rateTimer, idleTimer, noWaiterTimer, joinTimer, relayTimer, placeTimer]) clearTimeout(t);
      clearInterval(parentTimer);
      clearInterval(heartbeat);
      clearInterval(idlePoll);
      for (const s of idlers) s.end('idle-timeout\n');
      idlers.clear();
      clearInterval(commandTimer);
      clearTimeout(phoneQuiet);
      for (const phone of phones.values()) clearTimeout(phone.quiet);
      phones.clear();
      phonePipe?.close();
      if (voicesText) rmSync(voicesPath(home), { force: true });
      rmSync(micPath(home), { force: true });
      if (lastState) rmSync(statusPath(home), { force: true });
      if (lastState) rmSync(voicePath(home), { force: true });
      spinner?.stop();
      spinner = null;
      clearShown();
      if (wroteLevels) rmSync(levelsPath(home), { force: true });
      if (wroteSpeakers) rmSync(speakersPath(home), { force: true });
      if (lastJoined) rmSync(joinedPath(home), { force: true });
      link?.end({ type: 'out', why: 'ended' });
      queue.items = [];
      incoming = [];
      joiner.take();
      current?.stop();
      current = null;
      aec.close?.();
      turnJudge.close?.();
      engine?.close?.(); // the recognizer's workers
      output.close();
      const raised = dip?.close(); // after the player, so a lifted line is not left to play
      if (child && childExited) await stopRecorder(child, childExited, { platform });
      if (waiter) {
        // A stop the person asked for is no error.
        waiter.end(reason === 'stopped' ? 'stopped\n' : `listener error ${reason}\n`);
        waiter = null;
      }
      server?.close();
      server?.closeAllConnections?.();
      await raised;
      const mine = readChannel(home);
      if (mine && mine.token === token.toString('hex')) rmSync(listenFile(home), { force: true });
      await holder?.end(reason);
      resolveDone(reason);
    };

    const armNoWaiter = () => {
      clearTimeout(noWaiterTimer);
      noWaiterTimer = setTimeout(() => finish('ended'), knobs.noWaiterMs);
    };

    const serve = () => {
      if (finished) return;
      placeTurns();
      if (!waiter) return;
      const now = Date.now();
      // A PC turn a phone may have heard too waits, and the turns after it with it, so their order holds (S8.3).
      queue.age(now); // so a command word that is too old to go is not counted on below
      // The hold's end asks again. A command word goes past them.
      const waiting = queue.items.filter(item => !item.passes && isOnHeldPhone(item));
      if (waiting.length && !queue.items.some(item => item.passes)) return;
      const twiceUntil = Math.max(0, ...queue.items.map(item => item.holdUntil ?? 0));
      if (twiceUntil > now) {
        clearTimeout(rateTimer);
        rateTimer = setTimeout(serve, twiceUntil - now + 5);
        return;
      }
      // A wait ends only on a real heard turn, the first ready line, a stop or an
      // error (T14), and on two notices: a progress line that is due, which the
      // mod or the voice server says, and a turn lost out of a cut one (nothing the person said
      // goes missing unsaid). Every other notice, a quiet stretch and a dropped
      // count included, rides in the next such delivery, so silence costs the
      // session no turn.
      if (!queue.ready(now) && !notices.has('ready') && !notices.has('progress-due') && !notices.has('name') && notices.get('stt-dropped') !== 'urgent') {
        clearTimeout(rateTimer);
        const at = queue.nextAt(now);
        if (at !== null) rateTimer = setTimeout(serve, Math.max(at - now, 0) + 5);
        return;
      }
      const lines = [];
      let dropped = 0;
      let tag = null;
      if (queue.ready(now)) {
        const taken = queue.take(now);
        taken.turns = taken.turns.filter(t => !waiting.includes(t));
        // One speaker a delivery (docs/spec/incantation/03-modules.md): a phone's turns come under its tag, and the
        // turns of another speaker wait for the next delivery.
        const speaker = taken.turns[0]?.tag ?? null;
        const other = taken.turns.findIndex(t => (t.tag ?? null) !== speaker);
        if (other > 0) queue.items = [...taken.turns.splice(other), ...queue.items];
        queue.items = [...waiting, ...queue.items];
        if (speaker) lines.push(`from ${speaker}`);
        tag = speaker;
        if (taken.turns.some(t => !t.backchannel)) {
          turnGivenAt = now;
          turnGiven = given + 1;
        }
        for (const t of taken.turns) lines.push(...heardLines(t.text, t.afterReply, knobs.maxText), ...(t.marks ?? []));
        lines.push(...backgroundLines(room.takeBackground('room'), knobs.maxText));
        if (leftName) lines.push(`left the room: ${leftName}`);
        leftName = null;
        if (room.chat) lines.push(`in the room: ${room.chat.name} on ${room.chat.app}`);
        room.delivered(taken.turns.map(t => t.said ?? t));
        const answerIn = spokenLine(taken.turns.flatMap(t => t.langs ?? []), settings.profile);
        if (answerIn) lines.push(answerIn);
        lines.push(`timing: wait ${Math.round(taken.turns.at(-1).waitMs)} stt ${Math.round(sttMs)}`);
        // Lines the listener played since the last delivery: the skill counts a
        // heard yes only when exactly one, its own say-back, came between.
        lines.push(`plays ${Math.min(plays, 9999)}`);
        plays = 0;
        dropped = taken.dropped;
        allGates.delivered(clock());
        const quiet = Math.floor((now - lastDeliveryAt) / knobs.quietMs);
        if (quiet > 0) lines.push(`quiet ${Math.min(quiet, 9999)}`);
        const inGroup = isGroupRoom() || Boolean(speaker && !isOwnerTag(speaker));
        if (inGroup) lines.push(settings.proactiveGroup ? 'room: group proactive' : 'room: group');
        lastDeliveryAt = now;
      }
      if (notices.has('ready')) {
        if (micNotice) lines.push(micNotice); // a fallback mic is said before ready, once
        lines.push(notices.get('ready'));
      }
      if (dropped) lines.push(`dropped ${dropped}`);
      if (notices.has('name')) lines.push(notices.get('name'));
      for (const n of ['stt-dropped', 'say-failed', 'dip-none', 'mic-muted', 'mic-unmuted', 'interrupted', 'progress-due']) if (notices.has(n)) lines.push(n === 'interrupted' ? notices.get(n) : n);
      notices.clear();
      lanes.room.heard = []; // what was heard is told since the last delivery, of any kind
      const w = waiter;
      waiter = null;
      // A holder's wait carries its speaker's tag beside the text (docs/spec/incantation/03-modules.md).
      if (holder) w.tag = tag;
      given++;
      clearTimeout(rateTimer);
      armNoWaiter();
      w.end(`${lines.join('\n')}\n`);
    };

    const armIdle = () => {
      clearTimeout(idleTimer);
      idleTimer = silenced() ? null : setTimeout(() => finish('ended'), knobs.idleMs);
    };

    // The person's mute, and nobody else's (T11). The mic stays open either way:
    // while muted a turn is still transcribed here, on this machine, only to
    // catch "unmute", and nothing else reaches the session.
    // The moment of the click is the line (GRIM-599): words said before it are delivered, words said after a
    // mute never are, and after an unmute they are again. `agoMs` is how long ago the click was. It draws its line
    // when the mute already says the same too, for a spoken word may be on its way that says otherwise.
    // No phone mutes or unmutes it (docs/spec/incantation/03-modules.md and claim 7).
    const setMuted = (muted, { agoMs = 0 } = {}) => {
      const isNews = muted !== userMuted;
      // The click's time is worked out now: by the time the canceller has caught up, the clock has moved on.
      const now = clock();
      const at = (lastClickAt = Math.max(lastClickAt, Math.min(arrivedAt, now - agoMs)));
      const line = { at: Infinity, muted }; // after all that was heard so far, until the canceller has handed that on
      drawLine(line);
      followLines();
      const end = () => {
        if (finished) return;
        muteLines.splice(muteLines.indexOf(line), 1);
        drawLine(Object.assign(line, { at }));
        // A spoken "mute" whose text is still to come makes any unmute a change.
        if (muted || isNews || pcUnheard > 0 || pcHold.turns.length > 0) cutHere(muted, agoMs, now);
        followLines();
      };
      if (aecPending === 0) end();
      else aecChain = aecChain.then(end);
    };
    // A turn that was only "mute" or "unmute": its line is at the end of the word.
    const saidMute = (muted, turn) => {
      drawLine({ at: turn.lastVoiceAt, muted });
      followLines();
    };
    // The mute is what the last line says.
    const followLines = () => {
      // An unmute waits for the canceller: what it still holds was said while muted.
      const { muted } = muteLines.findLast(line => line.muted || line.at !== Infinity);
      if (muted === userMuted) return;
      userMuted = muted;
      notices.delete(muted ? 'mic-unmuted' : 'mic-muted');
      notices.set(muted ? 'mic-muted' : 'mic-unmuted', true);
      // The PC's page that holds the mic is told whether anyone hears it (incantation C28); a phone is heard either way.
      if (micFrom === 'page') phonePipe?.muted(muted);
      armIdle();
      writeStatus();
      serve();
    };

    // Held turns go to the queue once their wait is over (T10).
    const armJoin = () => {
      clearTimeout(joinTimer);
      const at = joiner.nextAt();
      if (at === null) return;
      joinTimer = setTimeout(() => {
        for (const item of joiner.due(Date.now())) enqueue(item);
        armJoin();
        serve();
      }, Math.max(at - Date.now(), 0) + 5);
    };

    // The listener's own voice, apart from the mic (S5.1): while muted a say
    // counts as played and makes and plays no audio.
    const setVoiceMuted = muted => {
      voiceMuted = muted;
      if (muted) {
        spinner?.stop();
        spinner = null;
      }
      writeStatus(true);
    };

    // The held part of a cut turn goes on now: its continuation will not come, or was lost.
    const releaseHeld = chain => {
      for (const out of joiner.flush(Date.now(), chain)) enqueue(out);
      armJoin();
    };

    // The gate says no continuation came for a cut turn: it goes as it is, now or when its text settles.
    const endChain = (chain, phone) => {
      endedChains.add(chain);
      if (endedChains.size > 50) endedChains.delete(endedChains.values().next().value);
      if (chainNamed.delete(chain) && isNameGated() && !current && !voiceMuted && cues.room.clips.length > 0 && (phone || !silenced())) {
        armChainCue(chain, phone);
      }
      releaseHeld(chain);
      serve();
    };

    // The progress beat (L5): while the session is working and no turn is heard, `progress-due` is raised once per
    // progressMs, counted from the end of the last line, the session's own included (GRIM-317). A line of the session's or
    // a turn heard ends the working state, so the beat ends with it; a progress line does not. Called on every frame;
    // the fake clock of a test moves with its frames.
    const checkProgress = () => {
      if (!isWorking() || hearingTurn() || playing > 0 || lanes.room.inSay > 0) return;
      const now = clock();
      if (now - Math.max(progressFrom, lineEndedAt) < knobs.progressMs) return;
      progressFrom = now;
      notices.set('progress-due', true);
      serve();
    };

    // Is a turn being heard now: one open in the gate, one waiting for its text, or a held part waiting for its rest?
    // Never words said while the mic was muted: nothing said then reaches the session, so it holds no line,
    // no idle wait and no progress beat. The mic mute is not the voice mute (S5.1).
    // A phone's turn is heard through this computer's mute (docs/spec/incantation/03-modules.md).
    // So is a turn that is not placed yet: nobody knows which chat it is for.
    const hearingTurn = () => !ending && (incoming.length > 0 || phonesHearing() || phoneUnheard > 0 || phonesHolding() || pcUnheard > 0 || !!joiner.hold || pcHold.turns.some(turn => !isMutedTurn(turn)) || (!silenced() && (gate.hearing || pcHold.holding)));

    // Does the listener have words that it has not delivered, in any stage from the mic to the queue?
    const hasWords = () => {
      queue.age(Date.now());
      return hearingTurn() || queue.items.length > 0;
    };

    // The session is told that turns wait for it, and these go to it now: held back by the limit of deliveries, they would
    // hold every line of its for up to a minute (GRIM-335).
    const releaseTurns = () => {
      queue.owe();
      serve();
    };

    // The session is acting now. The word shows until the next line is spoken or
    // turn heard, or workingMs after the last call. A repeat call extends the word;
    // the progress beat counts from when work began, not from the repeat (S5.3).
    const setWorking = () => {
      const now = clock();
      if (!isWorking()) progressFrom = now;
      thinkingUntil = 0;
      workingUntil = now + knobs.workingMs;
      writeStatus();
    };
    // The same, said by the mod for the session: never over words that wait, nor while a question waits for its answer.
    const workOn = () => {
      if (hasWords()) return releaseTurns(), 'held\n';
      if (room.chat ? room.waiting.room : isAsking) return 'waiting\n';
      setWorking();
      return 'working\n';
    };

    // --- the voice room (GRIM-622; room.mjs, docs/spec/incantation/03-modules.md) ---

    // The words and numbers of the room in the trace, while a chat is in.
    const traceRoom = record => {
      if (room.chat) trace.write({ at: Date.now(), ...record });
    };
    const guestOf = tag => (!tag || isOwnerTag(tag) ? null : /^\[voice from (.*) on "/.exec(tag)[1]);

    // A kept turn for a chat: the lines of that chat that wait were written without it.
    const overtake = (chat, backchannel = false) => {
      if (!backchannel) lanes[chat].epoch++;
      lanes[chat].turns++;
      if (chat !== 'room') return;
      isAsking = false;
      workingUntil = null;
    };

    // A turn on its way to a chat. With one in the room it waits until nobody can have heard it twice, since what a phone
    // heard too is a guest's and not the owner's, and words that a chat got can't be taken back.
    const enqueue = item => {
      if (room.chat) return void incoming.push(item);
      const { marks } = placeOf(item);
      queue.push({ ...item, marks });
    };
    const placeOf = item => {
      const main = voiceLanguage(ownProfile);
      const spokenIn = (item.langs ?? []).find(lang => lang !== main);
      const said = {
        item,
        text: cleanText(item.text, knobs.maxText * 16),
        guest: guestOf(item.tag),
        from: item.from,
        isClosing: isClosing(item.text),
        isWait: isWait(item.text),
        isUnsure: !item.tag && (isOverGuest(item) || (isGroupRoom() && ((item.holdUntil ?? 0) > 0 || item.passes) && (isPhoneBusy() || isOnHeldPhone(item)))),
        isFirst: item.isFirst === true,
        backchannel: item.backchannel,
        continued: item.continued,
        chain: item.chain,
        more: item.cut && !endedChains.has(item.chain),
        interrupted: lanes.joined.cut,
        language: main && spokenIn ? [spokenIn, main] : null,
      };
      return { said, ...room.place(said, { now: clock(), isGroup: isGroupRoom(), isProactive: settings.proactiveGroup === true }) };
    };
    let placeTimer = null;
    let cueFor = 'room'; // the chat that the last turn was placed for
    const placeTurns = () => {
      if (!incoming.length) return;
      const now = Date.now();
      // The turns after one that waits wait with it, so their order holds. A command word goes past them.
      const kept = room.chat ? incoming.findIndex(item => !item.passes && ((item.holdUntil ?? 0) > now || isOnHeldPhone(item))) : -1;
      // The owner's "wait" takes what they said before it along, or the chat would hear the request after the stop.
      const stop = incoming.findLastIndex(item => item.passes && guestOf(item.tag) === null && isWait(item.text));
      const ready = kept < 0 ? incoming : incoming.filter((item, i) => i < Math.max(kept, stop) || item.passes);
      incoming = incoming.filter(item => !ready.includes(item));
      for (const item of ready) placeTurn(item);
      clearTimeout(placeTimer);
      const until = incoming[0]?.holdUntil ?? 0;
      if (until > now) placeTimer = setTimeout(serve, until - now + 5);
    };
    const placeTurn = item => {
      const { said, n, to, rule, marks, turn } = placeOf(item);
      traceRoom({ kind: 'turn', n, for: to, rule, waitMs: Math.round(item.waitMs) });
      cueFor = to;
      if (to === 'room' || to === 'both') toRoom(item, said, marks);
      if (turn) toJoined(turn, item.tag);
    };
    const toRoom = (item, said, marks) => {
      overtake('room', item.backchannel);
      // With no chat in the room, the queue itself waits for a copy from a phone.
      queue.push({ ...item, holdUntil: room.chat ? 0 : item.holdUntil, said, marks });
    };
    const toJoined = (turn, tag) => {
      overtake('joined');
      lanes.joined.heard = [];
      lanes.joined.cut = null;
      link.send(turn);
      holder?.joined?.({ turn: { to: room.chat.name, text: turn.heard, tag: tag ?? null, isHanded: turn.handed !== null } });
      writeJoined();
    };

    // The room chat hands over the last turn it was given.
    const pass = () => {
      if (room.chat && hasWords()) return releaseTurns(), 'held\n';
      const given = room.passable;
      const { word, turn } = room.pass(clock());
      if (turn) {
        traceRoom({ kind: 'turn', n: turn.n, for: 'joined', rule: 'handed', waitMs: 0 });
        cueFor = 'joined';
        toJoined(turn, given.item.tag);
      }
      return `${word}\n`;
    };
    // Turns that the joined chat did not get, for the room chat.
    const giveBack = turns => {
      for (const { marks, ...said } of turns) {
        holder?.joined?.({ lost: { text: said.text, tag: said.item.tag ?? null } });
        toRoom({ ...said.item, at: Date.now() }, said, marks);
      }
    };
    // The chat is out, however it went. A dropped link gives the turns it had not taken back; every other way throws them away.
    const chatLeaves = ({ isDropped = false } = {}) => {
      leftName = room.chat.name;
      isAsking ||= room.waiting.room;
      link = null;
      lanes.joined.epoch++;
      if (isDropped) goneChat = { name: room.chat.name, app: room.chat.app, is: 'gone' };
      if (isDropped) giveBack(room.drop());
      else room.leave();
      writeJoined();
      serve();
    };
    const remove = () => {
      if (!link) return 'nobody\n';
      if (current && playingLine.line.by === 'joined') stopLine();
      link.end({ type: 'out', why: 'removed' });
      chatLeaves();
      return 'out\n';
    };

    // Why a chat may not join now, or null.
    const refusal = name => {
      if (finished || ending || !isWarm) return 'voice-off';
      if (link || isInviting) return 'full';
      const key = text => text.normalize('NFC').toLowerCase();
      // The page, the band and the background name the owner `You` or `the owner`.
      return [settings.name ?? DEFAULT_NAME, 'You', 'Owner'].some(taken => key(name) === key(taken)) ? 'name-taken' : null;
    };
    const takeInvite = async (from, { id, chat, name, app }) => {
      const refuse = word => from.end({ type: 'answer', id, word });
      const why = refusal(name);
      if (why) return refuse(why);
      isInviting = true;
      const voice = joinedVoice(ownProfile);
      const voices = await Promise.resolve().then(() => engine.profiles()).catch(() => []);
      isInviting = false;
      if (from.isGone) return;
      if (!voices.some(v => v.id === voice)) return refuse('no-voice');
      if (finished || ending) return refuse('voice-off');
      link = from;
      lanes.joined = makeLane();
      room.join({ id: chat, name: name.normalize('NFC'), app }, clock(), { isWaiting: isAsking });
      goneChat = null;
      writeJoined();
      from.answer(id, 'in');
      sayOwn(`${room.chat.name} here.`, () => link !== from, voice);
      makeCues('joined', voice).catch(() => {});
    };
    const takeJoinedSay = (from, { id, text: raw, ask: isAsk, after }) => {
      const answer = word => from.answer(id, word);
      const word = link === from ? room.sayWord(after) : 'off';
      if (word) return answer(word);
      const text = cleanText(raw, knobs.maxSayChars);
      const line = { by: 'joined', name: room.chat.name, text, ask: isAsk, after, from, voice: joinedVoice(ownProfile), reply: answer };
      if (!text || (!voiceMuted && !player.available) || lanes.joined.inSay >= 1 + knobs.sayQueueMax) return answer('say-failed');
      const counts = voiceMuted ? () => (lineCounts(line), showLine(text, line.name), answer('muted')) : undefined;
      queueLine({ ...line, counts, started: () => (answer('speaking'), () => {}) });
    };
    // May the joined chat act? Words that nobody has placed yet can be for it, a "no, wait" included, so its answer waits for them.
    const takeJoinedWorking = async (from, { id, after }) => {
      const waitedFrom = Date.now();
      const isHearing = () => link === from && hearingTurn();
      while (isHearing() && Date.now() - waitedFrom <= knobs.holdSayMs) await new Promise(r => setTimeout(r, knobs.holdPollMs));
      from.answer(id, link !== from ? 'off' : isHearing() ? 'held' : room.workingWord(after));
    };
    const takeState = ({ turn: n, is }) => {
      traceRoom({ kind: 'state', n, is });
      if (is === 'taken') room.took(n);
      else if (is === 'waits') room.waits(n);
      else {
        giveBack(room.lost(n));
        serve();
      }
    };
    const takeMessage = (from, message) => {
      if (message.type === 'invite') return void takeInvite(from, message);
      if (message.type === 'say') return void takeJoinedSay(from, message);
      if (message.type === 'working') return void takeJoinedWorking(from, message);
      if (message.type === 'state') return void (link === from && takeState(message));
      from.end({ type: 'answer', id: message.id, word: 'out' });
      if (link === from) chatLeaves();
    };
    const takeLink = (socket, version, rest) => {
      if (version !== LINK_VERSION) return void socket.end(`${JSON.stringify({ type: 'out', why: 'version' })}\n`);
      socket.write(`${JSON.stringify({ type: 'room', version: LINK_VERSION })}\n`);
      openLink(socket, rest, {
        take: takeMessage,
        gone(from) {
          from.isGone = true;
          if (link === from && !finished) chatLeaves({ isDropped: true });
        },
      });
    };
    // What the time does in the room: the floor and an open question lapse, and a turn waits for a chat that is busy.
    const tickRoom = () => {
      if (!room.chat) return;
      room.tick(clock());
      writeJoined();
      if (room.takeBusyDue(clock())) sayOwn(`${room.chat.name} is busy, and gets this next.`, () => !room.isBusy);
    };

    // The four mute words, from the channel or the holder, and what each answers.
    const MUTES = {
      mute: () => (setMuted(true), 'mic-muted\n'),
      unmute: () => (setMuted(false), 'mic-unmuted\n'),
      // The holder's last ask before its goodbye: a mute that throws away what was heard and not delivered.
      'mute-end': () => {
        ending = true;
        queue.items = [];
        incoming = [];
        joiner.take();
        cue = null;
        setMuted(true);
        return 'mic-muted\n';
      },
      'mute-voice': () => (setVoiceMuted(true), 'voice-muted\n'),
      'unmute-voice': () => (setVoiceMuted(false), 'voice-unmuted\n'),
    };

    // The spinner word (S5.2): one of the ten. None on a muted voice, and it never
    // counts in `plays`. It may play over a line.
    const playSpinner = by => {
      const { clips, keys, last } = cues[by];
      if (voiceMuted || ending || !player.available || spinner || !clips.length) return;
      const picked = (cues[by].last = pickSpinner(clips.length, last));
      let handle = null;
      try {
        handle = player.play(clips[picked]);
      } catch {
        handle = null;
      }
      if (!handle) return;
      const playedKey = keys[picked];
      if (playedKey) {
        recentCueEcho.push({ key: playedKey, at: clock() });
        while (recentCueEcho.length > 8) recentCueEcho.shift();
      }
      spinner = handle;
      allGates.sound(true, clock());
      handle.done.then(() => {
        if (spinner !== handle) return;
        spinner = null;
        allGates.sound(false, clock());
      });
    };

    // Each device's turns wait for what follows them (S5.8, turn.mjs) in a hold of its own, so
    // nobody's words join another's; with no judge running, turns pass straight to `heard`.
    const makeHold = phone =>
      new TurnHold({
        judge: turnJudge,
        finishedWaitMs: finishedWait,
        read: async turn => {
          const { text } = textOf(await earlyText(turn).catch(() => null));
          return text !== null && (isPass(text) || isMuteWord(text) || isUnmuteWord(text));
        },
        release: turn => {
          if (finished) return;
          // The words of a phone's held turn come next: a PC turn that waited for them waits on.
          if (phone) for (const item of [...incoming, ...queue.items]) if (item.holdUntil && overlaps(item, turn)) item.holdUntil = Date.now() + knobs.twiceMs;
          if (!turn.cut && !isNameGated() && !isMutedTurn(turn)) armCue(turn, phone);
          heard(turn);
        },
      });
    const pcHold = makeHold(null);
    const phoneHolds = () => [...[...phones.values()].map(phone => phone.hold), ...leftHolds];
    const phonesHolding = () => phoneHolds().some(hold => hold.holding);
    const tickHolds = () => {
      const now = clock();
      pcHold.tick(now, gate.hearing);
      for (const phone of phones.values()) phone.hold.tick(now, phone.gate.hearing);
      for (const hold of leftHolds) {
        hold.tick(now, false);
        if (!hold.holding) leftHolds.delete(hold);
      }
    };

    // The lines that this computer's mutes draw, in the order of their times on the clock of its frames. A click's time is
    // when it was made. A spoken word's is its last voice, and is known only when its text is: so its line goes in where
    // it belongs, and a click made after the word has the last word.
    const muteLines = [{ at: -Infinity, muted: false }];
    let arrivedAt = -Infinity; // when this computer's last frame came in
    let frameAt = -Infinity; // when the last one that its gate has read came in
    let lastClickAt = -Infinity;
    let lateFrames = 0; // the frames still to drop after an unmute
    const drawLine = line => {
      muteLines.push(line);
      muteLines.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
      if (muteLines.length > 64) muteLines.shift();
    };
    // The line that a turn was said behind. Words this computer heard while it was muted never reach the session,
    // whatever the mute says by the time their text is there.
    const lineOf = turn => muteLines.findLast(line => line.at < turn.openedAt) ?? muteLines[0];
    const isMutedTurn = turn => !turn.tag && lineOf(turn).muted;
    // Ends the turn that a gate has open, with silence. That silence is not the room, so the gate keeps its floor.
    const endOpenTurn = (open, feedSilence) => {
      const { floor } = open;
      for (let i = 0; open.hearing && i < Math.ceil(endWait() / knobs.frameMs) + 2; i++) feedSilence();
      if (floor !== null) open.floor = floor;
    };
    // A click ends the turn open now, and nothing said after it joins what was said before.
    const cutHere = (muted, agoMs, now) => {
      lateFrames = 0;
      const since = gate.takeBack(agoMs, now);
      endOpenTurn(gate, () => onFrame(zero, zero));
      gate.roll = muted || agoMs > knobs.lateClickMs ? [] : since;
      // The first frames after an unmute still hold sound from before it.
      if (!muted) {
        lateFrames = Math.ceil(knobs.captureMs / knobs.frameMs);
        lateFrames -= gate.roll.splice(0, lateFrames).length;
      }
      const chain = gate.endCut();
      if (chain !== null) endChain(chain, null);
      pcHold.flush();
    };

    // The cut chains whose last cut part was lost or was only noise: nothing to cue.
    const lostChains = new Set();
    // The cut chains whose earlier chunk(s) directly addressed the familiar name (incantation C56).
    const chainNamed = new Set();

    // The cue waits until the person has been quiet for cueMs and their turn has gone (GRIM-599),
    // so none plays while they only pause. Speech on any mic, or a line of the session's, comes
    // first and there is none. The text may still be on its way then: `settle` takes the cue back
    // for a mute word, a stop word, a fragment, a failed transcript, or our own sound heard back.
    // It plays whatever began the turn (a quick answer inside the echo window, talk over a line).
    // A turn the gate cut for length is no stop (GRIM-51): its cue comes with the end of the rest,
    // or when the gate says no rest came. A muted mic skips it (and a muted voice plays nothing).
    let cue = null; // { turn or chain, phone, lastVoiceAt, before: the cue it replaced }
    const gateOf = phone => (phone ? phone.gate : gate);
    const armCue = (turn, phone) => (cue = { turn, chain: turn.chain, phone, lastVoiceAt: turn.lastVoiceAt, before: cue });
    const armChainCue = (chain, phone) => (cue = { turn: null, chain, phone, lastVoiceAt: gateOf(phone).lastVoiceAt, before: cue });
    const checkCue = () => {
      while (cue && !cue.phone && silenced()) cue = cue.before; // a mute here takes no cue from a phone
      if (!cue) return;
      // What this computer hears while it is muted is nobody's turn.
      if (phonesHearing() || (gate.hearing && !silenced()) || gateOf(cue.phone).lastVoiceAt !== cue.lastVoiceAt) return void (cue = null);
      if (pcHold.turns.some(turn => !isMutedTurn(turn)) || phonesHolding() || clock() - cue.lastVoiceAt < knobs.cueMs) return;
      // With a chat in the room the cue is in the voice of the one that answers, so it waits until the turn is placed.
      if (room.chat && (unheard > 0 || incoming.length > 0 || joiner.hold)) return;
      cue = null;
      const by = room.chat ? cueFor : 'room';
      if (Object.hasOwn(cues, by)) playSpinner(by);
    };
    // The turn turned out to be nothing to cue: a cue that it replaced is due again.
    const dropCue = turn => {
      const isIts = c => c.turn === turn || (turn.chain !== undefined && c.chain === turn.chain);
      const rest = [];
      for (let c = cue; c; c = c.before) if (!isIts(c)) rest.push(c);
      cue = rest.reduceRight((before, c) => ({ ...c, before }), null);
    };
    const noCue = turn => {
      dropCue(turn);
      spinner?.stop();
    };

    // What every frame does, whichever mic it came from.
    const beat = () => {
      tickHolds();
      tickRoom();
      checkCue();
      checkProgress();
    };

    // The trace's line for one gate turn (GRIM-429 S3.1), filled in when the turn's outcome is known. `from` is `pc` or
    // `phone <n>`, the phone's number on the pipe: never a person's name.
    const traceRecord = (e, from) => ({
      line: { at: Math.round(Date.now() - (clock() - e.openedAt)), from, voiceMs: e.voiceMs ?? null, lengthMs: e.lengthMs, waitMs: e.waitMs, pauseMs: e.pauseMs, gate: e.cut ? 'cut' : 'kept', ...(e.cut && { chain: e.chain }) },
      end: clock(),
    });
    const NO_STAGES = { hold: null, sttMs: null, words: null, outcome: null, deliverMs: null };
    // A turn the gate dropped as short, or a near-miss that opened none (S3.1a): their line now.
    const traceGate = (e, from) => {
      const line = { at: Math.round(Date.now() - (clock() - e.openedAt)), from, voiceMs: e.voiceMs ?? null, lengthMs: e.lengthMs, waitMs: e.waitMs ?? null, pauseMs: e.pauseMs ?? null, gate: e.type, ...(e.reason && { reason: e.reason }), ...NO_STAGES };
      trace.write(line);
    };
    // A turn's lines, one for each gate turn in it, with what became of it. The words only in debug mode, and
    // never those heard while this computer's mic was muted.
    // The settings file, not the last reload, says whether words are kept (GRIM-429 S3.4): a listener that missed the
    // reload after debug mode went off clears the trace here and keeps no more words.
    const wordsKept = () => {
      if (!debugOn()) return false;
      if (readWispSettings(home).debugTrace === true) return true;
      settings = { ...settings, debugTrace: false };
      trace.clear();
      for (const g of gates()) g.nearMiss = false;
      return false;
    };
    const traceTurn = (turn, outcome, text = null) => {
      const keep = text !== null && outcome !== 'muted' && wordsKept();
      for (const r of turn.traces ?? []) {
        const line = { ...r.line, hold: r.hold ?? null, sttMs: turn.sttMs === undefined ? null : Math.round(turn.sttMs), words: text === null ? null : wordCount(text), outcome, deliverMs: outcome === 'delivered' ? Math.round(clock() - r.end) : null };
        if (keep) line.text = cleanText(text, knobs.maxText * 16);
        trace.write(line);
      }
    };

    // A turn's text, started once: during its hold, or when it goes. A turn that is joined is a new one, and the text
    // of its parts is dropped where it stands.
    const earlyText = turn => {
      if (!turn.early) {
        const began = clock();
        turn.early = Promise.resolve()
          .then(() => engine.transcribe(turn.pcm))
          .finally(() => (turn.sttMs = clock() - began));
        turn.early.catch(() => {}); // whoever waits for it hears of it
      }
      return turn.early;
    };
    // An engine resolves to the text, or to { text, lang } (incantation C61).
    const textOf = heardAs => ({
      text: typeof heardAs === 'string' ? heardAs : typeof heardAs?.text === 'string' ? heardAs.text : null,
      lang: typeof heardAs?.lang === 'string' && /^[a-z]{2}$/.test(heardAs.lang) ? heardAs.lang : null,
    });
    // With a holder the four closing phrases pass at once, as the stop words do everywhere:
    // past the echo check, the limit of deliveries and the wait for a second half.
    const isPass = text => isStopWord(text) || (holder !== null && isClosing(text));

    // The recognizer starts on a turn at once, on the first free worker (docs/spec/incantation/03-modules.md); the texts
    // settle in the order the turns' ends were found, so each device's turn reaches the chat in that order.
    const heard = turn => {
      unheard++;
      const counts = !turn.tag && !isMutedTurn(turn);
      if (turn.tag) phoneUnheard++;
      if (counts) pcUnheard++;
      const text = earlyText(turn);
      transcribing = transcribing
        .then(() => settle(turn, text))
        .catch(() => {})
        .finally(() => {
          unheard--;
          if (turn.tag) phoneUnheard--;
          if (counts) pcUnheard--;
          liftTwice();
          raiseWhenDecided();
        });
    };

    // A turn heard twice (docs/spec/incantation/03-modules.md): a person in the PC's room who talks into their phone is heard by
    // both mics. When two devices' turns overlap in time by more than half of the shorter and their words match by
    // `isEcho`'s share, one is delivered: the phone's over the PC's, and between two phones the one settled first,
    // whose end was found first. The turns kept lately, with their clock times; text in memory only.
    const kept = [];
    let keptCount = 0;
    const overlaps = (a, b) => Math.min(a.to, b.to) - Math.max(a.from, b.from) > Math.min(a.to - a.from, b.to - b.from) / 2;
    const sameWords = (a, b) => isEcho(a, [b]) || isEcho(b, [a]);
    const isHeardTwice = (turn, text) => {
      if (turn.from === undefined) return false;
      const others = kept.filter(o => o.tag !== (turn.tag ?? null) && overlaps(o, turn) && sameWords(o.text, text));
      if (others.some(o => !turn.tag || o.tag)) return true;
      // The PC's turns not yet delivered give way to the phone's, which may hold several of them in one.
      // Of one that was joined from several, the parts that the phone did not hear stay.
      const isLeft = item => {
        if (!item?.parts) return true;
        const parts = item.parts.filter(part => !others.some(o => o.src === part.src));
        if (parts.length < item.parts.length) Object.assign(item, { parts, text: parts.map(part => part.text).join(' ') });
        return parts.length > 0;
      };
      queue.items = queue.items.filter(isLeft);
      incoming = incoming.filter(isLeft);
      if (!isLeft(joiner.hold)) joiner.take();
      return false;
    };
    const keep = (turn, text, src) => {
      if (turn.from === undefined) return;
      kept.push({ tag: turn.tag ?? null, from: turn.from, to: turn.to, text, src });
      while (kept.length > 8 || (kept.length && clock() - kept[0].to > 30_000)) kept.shift();
    };
    // While a phone may still be hearing the same words, a PC turn waits up to twiceMs before it is delivered.
    const isPhoneBusy = () => phonesHearing() || phoneUnheard > 0 || phonesHolding();
    // A phone holds a turn that overlaps this one of the PC's: they may be the same words, so the PC's waits for the hold's end.
    const isOnHeldPhone = item => !item.tag && item.from !== undefined && phoneHolds().some(hold => hold.turns.some(turn => overlaps(item, turn)));
    // When guests' phones heard speech. A PC turn over it may be a guest's own words, also when the phone's copy never comes
    // or reads otherwise, so it is not surely the owner's.
    let guestSpeech = [];
    const noteGuest = (phone, events) => {
      if (guestOf(phone.tag) === null) return;
      const { turn, lastVoiceAt } = phone.gate;
      const last = guestSpeech.findLast(span => span.phone === phone);
      if (turn && last?.from === turn.openedAt) last.to = lastVoiceAt;
      else if (turn) guestSpeech = [...guestSpeech.filter(span => clock() - span.to < 60_000), { phone, from: turn.openedAt, to: lastVoiceAt }];
      // What its gate dropped as too short was no speech.
      for (const e of events) if (e.type === 'short') guestSpeech = guestSpeech.filter(span => span.phone !== phone || span.from !== e.openedAt);
    };
    const isOverGuest = item => item.parts.some(part => guestSpeech.some(span => overlaps(part, span)));
    const liftTwice = () => {
      if (isPhoneBusy() || !(incoming.length > 0 || queue.items.some(item => item.holdUntil))) return;
      for (const item of [...incoming, ...queue.items]) item.holdUntil = 0;
      serve();
    };

    // With the canceller running, a turn whose frames passed the person test is the person's, whatever words it shares
    // with a line just spoken (GRIM-510 S3): a lone "yep" over a line that said "yep". Without a canceller the text
    // decides alone, so an echoed "yes" never counts as a yes.
    const isPerson = turn => (turn.personMs ?? 0) >= 3 * knobs.frameMs;

    // One turn's text, and what it does (the body of `heard`, after the turns before it).
    // Nothing of this turn is delivered. Was it the rest of a cut one, that part goes as it is.
    const endRest = turn => {
      if (turn.continued) releaseHeld(turn.chain);
      serve();
    };
    const settle = async (turn, said) => {
      if (finished) return;
      // A turn the gate cut for length, or the rest of one: the two are joined, and
      // if either is lost the session is told at once, not left to wonder (S5.7, bug fix).
      const chained = !!turn.cut || !!turn.continued;
      const { text, lang } = textOf(await said);
      sttMs = turn.sttMs ?? 0;
      if (finished || ending) return;
      if (text === null) {
        traceTurn(turn, 'stt-failed');
        if (!isMutedTurn(turn)) heardWholeAt = null; // someone spoke, whatever they said
        noCue(turn); // nothing was understood
        if (turn.cut) lostChains.add(turn.chain);
        chainNamed.delete(turn.chain);
        if (isMutedTurn(turn)) return endRest(turn);
        sttFails++;
        if (sttFails >= knobs.sttFailures) return finish('stt');
        if (notices.get('stt-dropped') !== 'urgent') notices.set('stt-dropped', chained ? 'urgent' : true);
        if (turn.continued) releaseHeld(turn.chain);
        return serve();
      }
      sttFails = 0;
      // This computer's mute holds over its own words alone: a phone's are heard through it (docs/spec/incantation/03-modules.md).
      if (isMutedTurn(turn)) {
        traceTurn(turn, 'muted', text);
        // A holder speaks for a model that may not undo the mute. So near one of its lines the
        // word is not taken, whatever the line said: it can be that line, heard back.
        if (isUnmuteWord(text) && !(holder && turn.nearLine)) saidMute(false, turn);
        return endRest(turn);
      }
      // A phone's words never mute or unmute this computer; its own mute is on its page (docs/spec/incantation/03-modules.md and claim 7).
      if (!turn.tag && isMuteWord(text)) {
        traceTurn(turn, 'muted', text);
        noCue(turn);
        saidMute(true, turn);
        return endRest(turn);
      }
      const passes = isPass(text);
      // Our own spinner word, or a line we just spoke, picked up again by the mic: not a turn.
      // Recent cue echo (4 s on clock()) runs independently of turn.overlap so custom cues and previews
      // never echo back into the chat even past gate.mjs's 1.5 s echoHoldMs (incantation C56).
      const dropped = isFragment(text)
        ? 'fragment'
        : !passes && (isRecentCueEcho(text, turn.from ?? clock()) || (turn.overlap && isCueEcho(text)))
          ? 'cue-echo'
          : turn.overlap && !passes && !isPerson(turn) && isEcho(text, recentSpoken())
            ? 'echo'
            : null;
      if (dropped) {
        traceTurn(turn, dropped, text);
        noCue(turn);
        if (turn.cut) lostChains.add(turn.chain);
        chainNamed.delete(turn.chain);
        if (turn.continued) releaseHeld(turn.chain);
        return serve();
      }
      if (isHeardTwice(turn, text)) {
        traceTurn(turn, 'heard-twice', text);
        dropCue(turn); // the first copy's cue stays
        chainNamed.delete(turn.chain);
        if (turn.continued) releaseHeld(turn.chain);
        return serve();
      }
      traceTurn(turn, 'delivered', text);
      if (turn.cut) lostChains.delete(turn.chain);
      // While a phone hears someone, nobody can tell whose words the PC's mic got, or who spoke first.
      const isRightAfter = heardWholeAt !== null && turn.openedAt >= heardWholeAt && turn.openedAt - heardWholeAt < knobs.roomQuestionMs;
      const isFirst = !turn.tag && !chained && !isPhoneBusy() && isRightAfter;
      heardWholeAt = null;
      if (passes) noCue(turn);
      const hadCurrent = Boolean(current);
      const isNamed = isNameAddressed(text, settings.name ?? DEFAULT_NAME) || (room.chat !== null && isAddressed(text, room.chat.name));
      const stillCut = Boolean(turn.cut && !endedChains.has(turn.chain));
      const prevNamed = chainNamed.delete(turn.chain);
      if (stillCut) {
        if (prevNamed || isNamed) {
          chainNamed.add(turn.chain);
          if (chainNamed.size > 50) chainNamed.delete(chainNamed.values().next().value);
        }
      } else {
        const wasNamed = prevNamed || isNamed;
        if (isNameGated() && !hadCurrent && !notices.has('interrupted') && !passes && (turn.tag || !silenced()) && !voiceMuted && cues.room.clips.length > 0 && wasNamed) {
          armCue(turn, turn.phone);
        }
      }
      shownGroup++;
      // Only backchannels, heard over a line, are no request (GRIM-429 S6.3): the turn is delivered, and the
      // line and the lines behind it play on. "Yeah" and "yep" are not backchannels: they stop it.
      // A turn in another language than the answer language is not words for the stop rule either (GRIM-510 S2):
      // a loud cough heard as Japanese. Real talk in it still stops the line by its length (S1), and a stop word at once.
      const otherTongue = lang !== null && voiceLanguage(settings.profile) !== null && lang !== voiceLanguage(settings.profile);
      const backchannel = !passes && (Boolean(current) || turn.overlap) && (isBackchannel(text) || otherTongue);
      // Any other real turn heard moves the reply on (W8, incantation C17): a line still playing stops,
      // every say that has not started is dropped (its caller gets say-held),
      // and the next delivery says `interrupted`. With a chat in the room, only the says of the chat that the turn
      // is for are, once it is placed.
      if (current && !backchannel) stopLine();
      if (!room.chat) overtake('room', backchannel);
      armIdle();
      thinkingUntil = Date.now() + knobs.thinkingMs;
      const src = ++keptCount;
      keep(turn, text, src);
      const item = {
        parts: [{ src, text, from: turn.openedAt, to: turn.lastVoiceAt }],
        // A PC turn waits while a phone may be hearing the same words (S8.3), up to twiceMs.
        holdUntil: !turn.tag && isPhoneBusy() ? Date.now() + knobs.twiceMs : 0,
        text,
        langs: lang ? [lang] : [],
        from: turn.from,
        to: turn.to,
        waitMs: turn.waitedMs ?? turn.waitMs,
        ranOut: turn.ranOut === true,
        muteAt: turn.tag ? null : lineOf(turn).at,
        passes,
        tag: turn.tag ?? null,
        afterReply: turn.afterReply,
        isFirst,
        exempt: turn.firstAfterReply || passes,
        backchannel,
        at: Date.now(),
        cut: !!turn.cut && !endedChains.has(turn.chain),
        continued: !!turn.continued,
        chain: turn.chain,
      };
      for (const out of joiner.offer(item, Date.now())) enqueue(out);
      armJoin();
      writeStatus();
      serve();
    };

    // The `interrupted` notice for a cut line (GRIM-429 S4.1): what played since the last delivery, the
    // lines in full and then the cut line's estimate. The cut line's part stays in what was heard, so a
    // second cut before the delivery tells both.
    const noteCut = cut => {
      const share = lowered?.handle === cut ? lowered.share : playingLine.played();
      const { by, text, ask: isAsk, isProgress, from } = playingLine.line;
      if (!by || (by === 'joined' && from !== link)) return;
      const lane = lanes[by];
      const part = playedPart(text, share);
      if (by === 'room') notices.set('interrupted', heardNotice([...lane.heard, part]));
      else lane.cut = heardPart([...lane.heard, part]);
      if (part) lane.heard.push(`${part} …`);
      lane.epoch++;
      room.lineEnds({ by, ask: isAsk && !isProgress, text, part: part && `${part} …` }, clock());
    };

    // The line playing stops: every say that has not started is dropped (its caller gets say-held), and the next
    // delivery says `interrupted` (W8, incantation C17).
    const stopLine = () => {
      const cut = current;
      current = null;
      playing = 0;
      lineEndedAt = clock();
      allGates.playback(0, clock());
      noteCut(cut);
      lowered = null;
      cut.stop();
    };
    // A person who keeps talking over a line, stopOverMs of it, has moved on (GRIM-510 S1): the line stops at once,
    // as a turn with words would stop it, without waiting for the transcript. The turn is delivered when it is heard.
    // This computer's mute holds over its own mic alone, as for lowering.
    const stopOver = (isPhone = false) => {
      if (!isPhone && silenced()) return;
      if (!current) return;
      stopLine();
      if (!room.chat) lanes.room.turns++;
      writeStatus();
    };

    // A person who talks over a reply lowers it (GRIM-429 S6.1, incantation C17): the line plays on, lowerDb
    // down on every device, and the lines behind it stay. Each turn heard over it decides when it is
    // transcribed (`settle`): one with a word beyond the backchannels stops it, and anything else lets it up.
    // Voice on any device lowers the line on every device (S6.1a); this computer's mute holds over its own mic alone.
    const lower = (isPhone = false) => {
      if (!isPhone && silenced()) return;
      if (!current || lowered?.handle === current) return;
      lowered = { handle: current, share: current === playingLine.handle ? playingLine.played() : 0 };
      current.level?.(-knobs.lowerDb, knobs.lowerRampMs);
    };
    // The lowered line comes back up over raiseMs once no turn on any mic is open and none waits for its
    // decision (S6.1a), this computer's mute or not: a phone's turn held or being judged counts too.
    // A line that ended while lowered is let go, and the next plays at its level (S6.4).
    const raiseWhenDecided = () => {
      if (!lowered) return;
      if (current === lowered.handle && (hearingTurn() || pcHold.holding || unheard > 0)) return;
      const was = lowered;
      lowered = null;
      if (current === was.handle) was.handle.level?.(0, knobs.raiseMs);
    };

    // One reply, start to end (T18): generated by the engine, played by the player
    // this listener owns, so the status word and the idle wait follow the audio
    // itself. `line.reply` answers the one `say` that asked, once, with a fixed line.
    // A line that a kept turn overtook is `say-held`: the session has not seen that turn when it wrote
    // the line, so it decides again with the turn in hand. Any other end of a line is `say-failed`,
    // a line that waits past holdSayMs included: that one is failed, not held.
    // A line of the joined chat that may no longer be said is answered with the room's word for why.
    // `line.counts` makes a line on a muted voice count, in its place in the order, with no sound made if it is still muted then.
    const speakOne = async line => {
      const { by, reply } = line;
      const lane = laneOf(line);
      const word = () => (by !== 'joined' ? null : link === line.from ? room.sayWord(line.after) : 'off');
      const gone = () => finished || line.epoch !== lane.epoch || word() !== null || line.isOver?.() === true;
      const dropped = () => reply(word() ?? (by === 'room' && !finished && line.turnAt !== lane.turns ? 'say-held' : 'say-failed'));
      if (gone()) return dropped();
      let wav = null;
      const make = async () => {
        try {
          wav = await (line.voice ? engine.synthesize(line.text, line.voice) : engine.synthesize(line.text));
        } catch {
          wav = null;
        }
        line.madeAt = Date.now();
      };
      if (!line.counts) {
        await make();
        if (gone()) return dropped();
        if (!wav) return reply('say-failed');
      }
      // Never over the person (bug fix): while a turn is being heard, or its text
      // is not settled, the line waits. If that turn is kept the line is stale and
      // is dropped (gone); if it is dropped the line goes on. A person who talks
      // past holdSayMs fails the line rather than have it spoken over them.
      const waitedFrom = Date.now();
      // With a chat in the room it waits for the other chat's line too, for the answer to its question, and for its answer.
      const held = () => hearingTurn() || spinner || current || (next && next !== line) || (by && room.isBlocked(by));
      let dipped = false;
      let lift = 0;
      for (;;) {
        while (!gone() && held()) {
          if (Date.now() - waitedFrom > knobs.holdSayMs) return reply('say-failed');
          await new Promise(r => setTimeout(r, knobs.holdPollMs));
        }
        if (gone()) return dropped();
        if (line.counts && voiceMuted) return line.counts(); // with no sound
        // The voice came on while the line waited: its sound is made now, and it waits on.
        if (!wav) {
          await make();
          if (!wav) return reply('say-failed');
          continue;
        }
        if (!dipOn()) break;
        next = line;
        lift = await dip.down();
        if (dip.missing && !toldNoDip) {
          toldNoDip = true;
          notices.set('dip-none', true);
        }
        // The person may have spoken meanwhile: the sound comes up, and the line waits or is dropped.
        next = null;
        dipped = !gone() && !held();
        if (dipped) break;
        dip.up();
      }
      try {
        await playLine(line, wav, lift, dipped);
      } finally {
        if (dipped) dip.up();
      }
    };

    const laneOf = line => lanes[line.by ?? 'own'];
    let lineCount = 0;
    // A line takes its place behind the ones of the same chat.
    const queueLine = line => {
      const lane = laneOf(line);
      const cameAt = Date.now();
      const isTraced = room.chat !== null && line.by !== null;
      const id = isTraced ? ++lineCount : null;
      const { reply } = line;
      line.reply = word => {
        line.outcome ??= word;
        reply(word);
      };
      line.epoch = lane.epoch;
      line.turnAt = lane.turns;
      lane.inSay++;
      lane.tail = lane.tail
        .then(() => speakOne(line))
        .catch(() => line.reply('say-failed'))
        .finally(() => {
          lane.inSay--;
          if (isTraced) trace.write({ at: cameAt, kind: 'line', id, by: line.by, after: line.after, madeAt: line.madeAt ?? null, playedAt: line.playedAt ?? null, outcome: line.outcome ?? null });
        });
    };
    // A line of the listener's own: no chat said it, and it is dropped without a word once `isOver`.
    const sayOwn = (text, isOver, voice) => {
      if (voiceMuted || !player.available) return;
      queueLine({ by: null, text, voice, isOver, reply: () => {}, started: () => () => {} });
    };
    // What a line means once it plays, or at once on a muted voice.
    const lineCounts = line => {
      plays++;
      thinkingUntil = 0;
      room.lineStarts(line, clock());
      if (voiceMuted) room.lineEnds(line, clock());
      writeJoined();
      heardWholeAt = null;
      if (line.by !== 'room') return;
      workingUntil = null;
      isAsking = isQuestion(line.text);
    };

    // The line itself, until it ended, failed or was cut. `line.started` is called when it
    // begins, and the function it returns is called with how the line went. A progress line (GRIM-317) leaves the session
    // working, goes on no list of lines said, and raises no notice when it fails. One of the listener's own counts as nobody's.
    const playLine = async (given, wav, lift, dipped = false) => {
      const { by, text, reply, started, isProgress = false } = given;
      const isRooms = by === 'room' && !isProgress;
      const isShown = by && !isProgress;
      // The browser that plays the line while the page holds the mic is one of the programs the dip
      // lowers, so the line is lifted by the dip's dB, as on macOS (incantation C28). Read at the
      // moment the line goes out, with the holder it goes to.
      const up = dipped && micFrom === 'page' && !dip?.missing ? Math.max(lift, knobs.dipDb) : lift;
      const handle = player.play(wav, liftWav(wav, up));
      if (!handle) return reply('say-failed');
      current = handle;
      const startedAt = Date.now();
      // A player that cannot say how much played, the file player, is taken at its clock: the time since
      // its start over the line's length (GRIM-429 S4.2).
      const byClock = () => shareOf(Date.now() - startedAt, lineMs(wav));
      playingLine = { handle, line: given, played: () => handle.played?.() ?? byClock() };
      given.playedAt = startedAt;
      noteSpoken(text);
      cue = null; // the line is the answer the cue would have filled in for
      const line = isShown ? showLine(text, given.name) : null;
      playing = 1;
      lineLevels = levelsOf(wav, knobs.frameMs);
      if (by && !isProgress) lineCounts(given);
      else {
        if (by) plays++;
        thinkingUntil = 0;
      }
      notices.delete('progress-due'); // one that nobody took yet is about the time before this line
      lastPlayEvent = Date.now();
      allGates.playback(1, clock());
      writeStatus();
      const over = started();
      const outcome = await handle.done;
      given.outcome = outcome === 'ended' ? 'played' : outcome === 'failed' ? 'say-failed' : 'cut';
      if (outcome === 'failed' && shownLines.includes(line)) {
        shownLines = shownLines.filter(l => l !== line);
        saveShown();
      }
      if (current !== handle) return over('cut'); // cut off, or the listener stopped: already settled
      current = null;
      playing = 0;
      lineEndedAt = clock();
      lastPlayEvent = Date.now();
      allGates.playback(0, clock());
      if (outcome === 'failed' && isRooms) notices.set('say-failed', true);
      if (outcome === 'ended' && isRooms) heardWholeAt = lineEndedAt;
      // A chat that left while its line played has no part in the room any more.
      if (outcome === 'ended' && by && (by === 'room' || link === given.from)) {
        lanes[by].heard.push(text);
        room.lineEnds({ by, ask: given.ask && !isProgress, text }, clock());
      }
      writeStatus();
      over(outcome === 'ended' ? 'played' : outcome === 'failed' ? 'say-failed' : 'cut');
    };

    // A progress line (GRIM-317), the one line that never waits: it is said only in quiet work, at least progressMs after
    // the last line, and is dropped otherwise. Its audio is made outside the queue, so a say that comes meanwhile goes
    // first and this one is dropped; it takes a place in the queue only to play. `mine` is that place.
    const isQuietWork = (mine = 0) =>
      isWorking() && !finished && !ending && !voiceMuted && player.available && !hasWords() && !current && !next && playing === 0 && lanes.room.inSay === mine && !room.isBlocked('room') && !spinner && !cue && !previewing && clock() - lineEndedAt >= knobs.progressMs;
    const takeProgress = async (socket, given) => {
      const answer = line => {
        if (!socket.destroyed) socket.end(`${line}\n`);
      };
      const dropped = () => answer('progress-dropped');
      const [text, plain] = [given?.text, given?.plain].map(raw => (typeof raw === 'string' ? cleanText(raw, PROGRESS_CHARS + 1) : ''));
      if (![text, plain].every(line => line && [...line].length <= PROGRESS_CHARS)) return dropped();
      if (isMakingProgress || !isQuietWork()) return dropped();
      isMakingProgress = true;
      const saysBefore = says;
      const turnAt = lanes.room.turns;
      const isPlain = isGroupRoom();
      // A guest who came in the meantime never hears the full line.
      const isStale = mine => !isQuietWork(mine) || says !== saysBefore || lanes.room.turns !== turnAt || (!isPlain && isGroupRoom());
      const line = isPlain ? plain : text;
      try {
        const wav = await Promise.resolve(engine.synthesize(line)).catch(() => null);
        if (!wav || isStale(0)) return dropped();
        lanes.room.inSay++;
        lanes.room.tail = lanes.room.tail
          .then(async () => {
            const isDipped = dipOn();
            const lift = isDipped ? await dip.down() : 0;
            try {
              if (isStale(1)) return dropped();
              await playLine({ by: 'room', text: line, reply: dropped, started: () => (answer('speaking'), () => {}), isProgress: true }, wav, lift, isDipped);
            } finally {
              if (isDipped) dip.up();
            }
          })
          .catch(dropped)
          .finally(() => lanes.room.inSay--);
        await lanes.room.tail;
      } finally {
        isMakingProgress = false;
      }
    };

    // `untilOver`: the asker is answered when the line is over, and not when it starts.
    // `writtenAt` is when the line's file was written. The holder's says have none: `seen` is how many deliveries it had
    // when it sent the line, so one that crossed a turn on its way to the holder is held too (GRIM-515).
    // `isAsk` marks a line that asks for a yes, which counts only with a chat in the room.
    const sayText = (socket, raw, untilOver = false, writtenAt = Infinity, isAsk = false, seen = Infinity) => {
      const answer = line => {
        if (!socket.destroyed) socket.end(`${line}\n`);
      };
      const text = cleanText(raw, knobs.maxSayChars + 1);
      if (!text || [...text].length > knobs.maxSayChars) return answer('say-refused');
      // A turn kept and not yet delivered, or its held first part: the session wrote this line
      // without it, so the line is held and the session decides again once it has seen the turn.
      // Turns past ageMs go first, so an expired turn holds nothing.
      // A backchannel heard over a line is no request, and holds no line (GRIM-429 S6.3).
      // A turn already delivered may have come while the session's own `idle` waited, so the queue alone can't tell.
      queue.age(Date.now());
      if (writtenAt <= turnGivenAt || seen < turnGiven || queue.items.some(item => !item.backchannel) || (!room.chat && joiner.hold && !joiner.hold.backchannel)) return releaseTurns(), answer('say-held');
      const line = { by: 'room', text, ask: isAsk, after: room.last.room };
      const started = () => {
        if (!untilOver) {
          answer('speaking');
          return () => {};
        }
        socket.last = 'cut\n'; // its answer when the listener ends during the line
        return answer;
      };
      if (voiceMuted) {
        // A muted voice: the line counts as said (the play count and the reply mark
        // stay true, so a spoken yes still counts) but nothing is synthesized or played.
        const counts = () => {
          lineCounts(line);
          allGates.playback(1, clock());
          allGates.playback(0, clock());
          showLine(text);
          writeStatus();
          answer(untilOver ? 'muted' : 'speaking');
        };
        // With a chat in the room it waits its turn as a line with sound does.
        return room.chat ? queueLine({ ...line, reply: answer, started, counts }) : counts();
      }
      if (!player.available) return answer('say-no-player');
      if (lanes.room.inSay >= 1 + knobs.sayQueueMax) return answer('say-busy');
      says++;
      queueLine({ ...line, reply: answer, started });
    };

    // The bytes that a header counted, within the handshake time.
    const takeBody = (socket, have, count, take) => {
      const parts = [have];
      let size = have.length;
      const timer = setTimeout(() => socket.destroy(), knobs.handshakeMs);
      const more = d => {
        parts.push(d);
        size += d.length;
        if (size >= count) enough();
      };
      const enough = () => {
        clearTimeout(timer);
        socket.off('data', more);
        take(Buffer.concat(parts).subarray(0, count).toString('utf8'));
      };
      socket.once('close', () => clearTimeout(timer));
      if (size >= count) return enough();
      socket.on('data', more);
    };

    const takeSay = (socket, have, count, writtenAt, isAsk) => {
      if (count > knobs.maxSayChars * 4) return void socket.end(holder ? 'say-failed\n' : 'say-refused\n');
      // With a holder, only the holder speaks.
      takeBody(socket, have, count, text => (holder ? socket.end('say-failed\n') : sayText(socket, text, false, writtenAt, isAsk)));
    };
    const takeProgressText = (socket, have, count) => {
      if (holder || count > PROGRESS_BYTES) return void socket.end('progress-dropped\n');
      takeBody(socket, have, count, body => {
        let given = null;
        try {
          given = JSON.parse(body);
        } catch {}
        void takeProgress(socket, given);
      });
    };

    // Replies still playing or waiting, or ended less than the tail ago, hold an
    // idle wait (T12), and so does a turn being heard: the person is mid-sentence
    // and a reply now would be spoken over them (bug fix).
    // A line of the joined chat that waits for the room chat's answer holds none.
    const checkIdle = () => {
      if (playing > 0 || lanes.room.inSay > 0 || spinner || hearingTurn() || Date.now() - lastPlayEvent < tailMs) return;
      for (const s of idlers) s.end('idle\n');
      idlers.clear();
      clearInterval(idlePoll);
      idlePoll = null;
    };

    // Asks for the moment nothing plays and nobody speaks, from the channel or the holder.
    const takeIdle = socket => {
      if (idlers.size >= 4) return void socket.end('idle-timeout\n');
      idlers.add(socket);
      const gaveUp = setTimeout(() => {
        if (idlers.delete(socket)) socket.end('idle-timeout\n');
      }, knobs.idleWaitMs);
      socket.once('close', () => {
        clearTimeout(gaveUp);
        idlers.delete(socket);
      });
      idlePoll ??= setInterval(checkIdle, 50);
      checkIdle();
    };

    // The one that waits for the next delivery, from the channel or the holder.
    const takeWait = socket => {
      // A second wait while one is live is not the listener failing: it says a wait is already running (T13).
      if (waiter) return void socket.end('listener error waiting\n');
      waiter = socket;
      clearTimeout(noWaiterTimer);
      everWaited = true;
      clearTimeout(relayTimer);
      socket.on('close', () => {
        if (waiter === socket) {
          waiter = null;
          if (!finished) armNoWaiter();
        }
      });
      serve();
    };

    // One ask of the holder (docs/spec/incantation/03-modules.md).
    const takeAsk = asked => {
      if (asked.verb === 'stop') {
        asked.last = 'stopped\n'; // answered as the listener ends
        return void finish('stopped');
      }
      if (finished) return;
      if (asked.verb === 'wait') return takeWait(asked);
      if (asked.verb === 'idle') return takeIdle(asked);
      if (asked.verb === 'say') {
        asked.last = 'say-failed\n';
        return void sayText(asked, asked.text, asked.untilOver, undefined, asked.ask, asked.seen);
      }
      if (asked.verb === 'progress') {
        asked.last = 'progress-dropped\n';
        return void takeProgress(asked, asked);
      }
      if (asked.verb === 'working') {
        if (hasWords()) return releaseTurns(), void asked.end('held\n');
        if (room.waiting.room) return void asked.end('waiting\n');
        setWorking();
        return void asked.end('working\n');
      }
      if (asked.verb === 'pass') return void asked.end(pass());
      if (asked.verb === 'remove') return void asked.end(remove());
      if (asked.verb === 'reload') {
        reloadSettings();
        return void asked.end('reloaded\n');
      }
      if (asked.verb === 'preview') {
        asked.last = 'preview-failed\n';
        return void previewCue(asked.text).then(ans => asked.end(ans));
      }
      if (Object.hasOwn(MUTES, asked.verb)) return void asked.end(MUTES[asked.verb]());
      try {
        writeDip(home, asked.verb === 'dip-on');
        asked.end(`${asked.verb}\n`);
      } catch {
        asked.end('listener error settings\n');
      }
    };

    // A connection says `wait`, `stop`, `ping` and the other one-word commands, or
    // `say` with its byte count and text, with the token, within 2 s, or it is
    // closed. Until then it holds no slot. With a holder nobody hears or speaks here:
    // `wait`, `say`, `progress`, `idle`, `working`, `work-on` and `pass` do nothing, and the rest goes on working.
    // `room` opens the Brigade service's link for a chat that joins, and stays open (room-link.mjs).
    server = createServer(socket => {
      socket.on('error', () => {});
      const idle = setTimeout(() => socket.destroy(), knobs.handshakeMs);
      let pending = '';
      const onData = d => {
        pending += d.toString('latin1');
        const nl = pending.indexOf('\n');
        if (nl < 0 || nl > 256) {
          if (pending.length > 256) socket.destroy();
          return;
        }
        socket.off('data', onData);
        clearTimeout(idle);
        const head = /^say ([0-9a-f]{64}) (\d{1,5})(?: (\d{1,15}))?( ask)?\r?$/.exec(pending.slice(0, nl));
        if (head) {
          if (!sameToken(head[1], token)) return socket.destroy();
          return void takeSay(socket, Buffer.from(pending.slice(nl + 1), 'latin1'), Number(head[2]), head[3] === undefined ? undefined : Number(head[3]), head[4] !== undefined);
        }
        const joins = /^room ([0-9a-f]{64}) (\d{1,9})\r?$/.exec(pending.slice(0, nl));
        if (joins) {
          if (!sameToken(joins[1], token)) return socket.destroy();
          return void takeLink(socket, Number(joins[2]), Buffer.from(pending.slice(nl + 1), 'latin1'));
        }
        const progress = /^progress ([0-9a-f]{64}) (\d{1,5})\r?$/.exec(pending.slice(0, nl));
        if (progress) {
          if (!sameToken(progress[1], token)) return socket.destroy();
          return void takeProgressText(socket, Buffer.from(pending.slice(nl + 1), 'latin1'), Number(progress[2]));
        }
        const firstLine = pending.slice(0, nl);
        if (firstLine.startsWith('{')) {
          if (holder) return socket.destroy();
          let msg = null;
          try {
            msg = JSON.parse(Buffer.from(firstLine, 'latin1').toString('utf8'));
          } catch {}
          if (msg === null || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.token !== 'string' || !/^[0-9a-f]{64}$/.test(msg.token) || !sameToken(msg.token, token) || typeof msg.preview !== 'string' || msg.preview.length > 128) {
            return socket.destroy();
          }
          return void previewCue(msg.preview).then(ans => socket.end(ans));
        }
        const m = /^(wait|stop|ping|mute|unmute|idle|status|working|work-on|mute-voice|unmute-voice|reload|pass|remove) ([0-9a-f]{64})\r?$/.exec(firstLine);
        if (!m || !sameToken(m[2], token)) return socket.destroy();
        if (m[1] === 'ping') return void socket.end('alive\n');
        if (m[1] === 'status') return void socket.end(`${stateWord()}\n`);
        if (m[1] === 'reload') {
          reloadSettings();
          return void socket.end('reloaded\n');
        }
        if (Object.hasOwn(MUTES, m[1])) return void socket.end(MUTES[m[1]]());
        if (m[1] === 'remove') return void socket.end(remove());
        if (m[1] === 'stop') return void finish('stopped').then(() => socket.end('stopped\n'));
        if (holder) return void socket.end({ wait: 'listener error waiting\n', idle: 'idle-timeout\n', working: '', 'work-on': '', pass: 'refused\n' }[m[1]]);
        if (m[1] === 'pass') return void socket.end(pass());
        if (m[1] === 'work-on') return void socket.end(workOn());
        if (m[1] === 'working') {
          if (room.waiting.room) return void socket.end('waiting\n');
          isAsking = false; // the session itself says that it acts
          setWorking();
          return void socket.end('working\n');
        }
        if (m[1] === 'idle') return takeIdle(socket);
        takeWait(socket);
      };
      socket.on('data', onData);
      socket.once('close', () => clearTimeout(idle));
    });
    await new Promise((res, rej) => {
      server.once('error', rej);
      server.listen(0, '127.0.0.1', res);
    });
    if (holder?.closed) stop('stopped');
    // What a listener that was killed left behind goes before this one can be reached.
    saveShown();
    rmSync(joinedPath(home), { force: true });
    rmSync(typedPath(home), { force: true });
    rmSync(micPath(home), { force: true });
    rmSync(phonePath(home), { force: true }); // and its pipe's token, which opens nothing now
    writeWhole(listenFile(home), JSON.stringify({ port: server.address().port, token: token.toString('hex') }));

    // Warm in the background; `ready` goes to the next waiter.
    // After `ready` (and on `reload`), synthesize active cues into local arrays and swap atomically via cueGen.
    // A chat that joins gets its own, in its voice.
    const makeCues = async (by, voice) => {
      const gen = cueGen;
      const from = link;
      const isStale = () => finished || gen !== cueGen || (by === 'joined' && link !== from);
      const clips = [];
      const keys = [];
      if (by === 'joined') cues.joined = { clips: [], keys: [], last: -1 }; // the voice of the chat before it
      const texts = activeCueTexts(settings);
      for (const line of texts) {
        if (isStale()) return;
        const wav = await Promise.resolve(voice ? engine.synthesize(line, voice) : engine.synthesize(line)).catch(() => null);
        if (isStale()) return;
        if (wav) {
          clips.push(leadSilence(wav));
          keys.push(cueKey(line));
        }
      }
      if (isStale()) return;
      cues[by] = { clips, keys, last: -1 };
      cueEchoKeys = new Set(texts.map(cueKey).filter(Boolean));
    };
    const makeSpinners = async () => {
      cueGen++;
      await makeCues('room');
      if (link) await makeCues('joined', joinedVoice(ownProfile));
    };

    const reloadSettings = () => {
      let next;
      try {
        next = readSettings(home);
      } catch {
        return;
      }
      const wasDebug = debugOn();
      settings = next;
      // Debug mode turned off deletes the whole trace, words and all (GRIM-429 S3.4).
      if (wasDebug && !debugOn()) trace.clear();
      for (const g of gates()) g.nearMiss = debugOn();
      const nextName = settings.name ?? DEFAULT_NAME;
      if (!holder && nextName !== lastSettingsName && isName(nextName)) {
        lastSettingsName = nextName;
        notices.set('name', `name ${nextName}`);
        serve();
      } else if (isName(nextName)) {
        lastSettingsName = nextName;
      }
      makeSpinners().catch(() => {});
    };

    const previewCue = async rawText => {
      if (voiceMuted) return 'voice-muted\n';
      if (current || playing > 0 || isSaying() || spinner || previewing) return 'busy\n';
      if (typeof rawText !== 'string' || rawText.length > 128) return 'preview-failed\n';
      const cleaned = cleanCueText(rawText);
      const len = Array.from(cleaned).length;
      if (len < 1 || len > 28) return 'preview-failed\n';
      const norm = normalizeSpeech(cleaned);
      if (!norm) return 'preview-failed\n';
      previewing = true;
      try {
        const wav = await Promise.resolve(engine.synthesize(norm)).catch(() => null);
        if (!wav || finished || voiceMuted || current || playing > 0 || isSaying() || spinner) {
          return voiceMuted ? 'voice-muted\n' : 'preview-failed\n';
        }
        const k = cueKey(cleaned);
        if (k) {
          recentCueEcho.push({ key: k, at: clock() });
          while (recentCueEcho.length > 8) recentCueEcho.shift();
        }
        const heardWav = leadSilence(wav);
        let handle = null;
        try {
          // PC-only playback: never broadcast to LAN guest phones (incantation C56).
          handle = micFrom === 'page' && phonePipe?.isJoined() ? phonePipe.playPcOnly(heardWav) : playHere(wav, heardWav);
        } catch {
          handle = null;
        }
        if (!handle) return 'preview-failed\n';
        allGates.sound(true, clock());
        try {
          const outcome = await handle.done;
          return outcome === false || outcome === 'failed' ? 'preview-failed\n' : 'previewed\n';
        } finally {
          allGates.sound(false, clock());
        }
      } finally {
        previewing = false;
      }
    };
    withTimeout(engine.warm(), knobs.warmMs).then(
      ms => {
        isWarm = true;
        notices.set('ready', `ready ${ms} voice ${settings.profile}`);
        if (!everWaited && !finished) relayTimer = setTimeout(() => finish('relay'), knobs.relayWaitMs);
        serve();
        makeSpinners().catch(() => {});
      },
      () => finish('warm'),
    );

    const size = frameBytes(knobs);
    const silentFrames = Math.ceil(knobs.silentStartMs / knobs.frameMs);
    const zero = Buffer.alloc(size);
    let framesSeen = 0;
    let anySound = false;
    let micProved = false; // once any recorder has given sound, never reset: S4.1 asks this of the first start only
    let carry = Buffer.alloc(0);
    // Frames reach the gate in order, through the echo canceller while it runs
    // (`clean` is the cleaned frame, `raw` the one the mic gave). A phone's frames
    // pass no canceller: its browser has its own (docs/spec/incantation/03-modules.md). Nor do the
    // PC's page's: the browser that plays the lines cancels them (incantation C28).
    let aecChain = Promise.resolve();
    let aecPending = 0;
    // A frame with no mic in it (the phone's own mute sends silence, and no mic at all while the
    // phone has left): the player and the reference go on, and the gate is not fed, so the room's
    // level it keeps is not dragged down to nothing.
    const quietFrame = () => {
      if (finished) return;
      beat();
      const lineLevel = lineLevels.shift() ?? -Infinity;
      meter.add(playing ? lineLevel : -100, clock(), silenced());
      writeVoices();
      raiseWhenDecided();
      writeStatus();
    };
    const onFrame = (clean, raw, tag = null, cancelled = false, at = frameAt) => {
      if (finished) return;
      if (lateFrames > 0) {
        lateFrames--;
        return;
      }
      const isSpeech = speech ? speech(clean) : null;
      gate.silenceMs = endWait();
      frameAt = at;
      const events = gate.frame(clean, frameAt, cancelled ? raw : null, isSpeech);
      // Voice 0 is what the canceller left: the PC's echo stack, or the page's browser (docs/spec/incantation/03-modules.md).
      // A mute ends the hang too, so an unmute sends nothing until speech is heard again.
      if (tag === null && sendsVoice0() && (micFrom === 'page' || cancelled)) voiceOut(pcVoice, 0, clean, speech ? isSpeech : gate.hearing);
      else if (tag === null) pcVoice.voiceHang = 0;
      writeVoices();
      for (const e of events) {
        if (e.type === 'turn') {
          e.tag = tag;
          e.to = at;
          e.from = e.to - e.pcm.length / 32;
          e.traces = [traceRecord(e, 'pc')];
          pcHold.offer(e, clock());
        }
        else if (e.type === 'short' || e.type === 'unopened') traceGate(e, 'pc');
        else if (e.type === 'barge') lower();
        else if (e.type === 'stop-over') stopOver();
        else if (e.type === 'cut-over') {
          if (!lostChains.delete(e.chain) && !isNameGated()) armChainCue(e.chain, null);
          endChain(e.chain, null);
        }
      }
      beat();
      // While a line plays the digits are the line's own loudness (brigade/voice/DESIGN.md). The mic's
      // frames count it off. The digits run a little ahead of the speaker, and readers see the file
      // about as much later, so nothing corrects for either.
      const lineLevel = lineLevels.shift() ?? -Infinity;
      meter.add(playing && !gate.hearing ? lineLevel : gate.level, clock(), silenced());
      raiseWhenDecided();
      writeStatus();
    };
    // One frame from the mic that is heard: the recorder's, the PC's page's (`tag` null for both) or a phone's.
    const takeFrame = (frame, tag) => {
      stream?.pump(knobs.frameMs); // the mic's clock paces the player and the reference
      const ref = refFeed.take(frame.length / 2);
      const isPc = tag === null && micFrom === 'pc';
      const cancel = isPc && aec.active;
      if (!isPc && aecPending === 0 && !gate.hearing && frame.every(b => b === 0)) {
        if (lateFrames > 0) lateFrames--;
        return void quietFrame();
      }
      // Without a canceller the frame goes straight on, in the same turn of the loop, as before.
      // A long talk is cut at its next lull and sent, so a click made before that lull is read first.
      if (gate.turn && gate.turn.frames.length * knobs.frameMs >= knobs.softTurnMs) pollCommand();
      const at = (arrivedAt = clock());
      if (!cancel && aecPending === 0) return void onFrame(frame, frame, tag, false, at);
      aecPending++;
      aecChain = aecChain
        .then(() => (cancel ? aec.process(frame, ref) : frame))
        .then(clean => onFrame(clean, frame, tag, cancel, at), () => onFrame(frame, frame, tag, false, at))
        .finally(() => aecPending--);
    };
    const feed = (d, tag) => {
      carry = carry.length ? Buffer.concat([carry, d]) : d;
      while (carry.length >= size && !finished) {
        const frame = Buffer.from(carry.subarray(0, size));
        carry = carry.subarray(size);
        if (tag === null && micFrom === 'pc' && !anySound) {
          framesSeen++;
          if (frame.some(b => b !== 0)) anySound = micProved = true;
          else if (framesSeen >= silentFrames) return void finish('mic');
        }
        takeFrame(frame, tag);
      }
    };

    // The PC's mic: the recorder, opened at the start.
    const openRecorder = () => {
      const made = recorder.spawn(recorder.path, captureArgs(platform, listing.row, device.id));
      child = made;
      childExited = new Promise(r => made.once('exit', r));
      const lost = () => {
        if (child === made) finish('recorder');
      };
      made.on('error', lost);
      made.on('exit', lost);
      framesSeen = 0;
      anySound = false;
      carry = Buffer.alloc(0);
      made.stdout.on('data', d => {
        if (child === made && micFrom === 'pc') feed(d, null);
      });
    };
    // Closed while a phone holds the mic, so the PC's mic is not open (docs/spec/incantation/03-modules.md).
    const closeRecorder = () => {
      const [was, exited] = [child, childExited];
      child = null;
      childExited = null;
      if (was) void stopRecorder(was, exited, { platform });
    };

    const writeMic = word => {
      try {
        if (word) writeWhole(micPath(home), `${word}\n`);
        else rmSync(micPath(home), { force: true });
      } catch {
        // A convenience for the band, like the status word.
      }
    };
    // The band's words about the voices (docs/spec/incantation/03-modules.md), one a line. `mismatch` stays once said; the
    // others say how things stand while a service is joined: `heard` while voice 0 goes down, `no-echo` when it
    // cannot (the recorder with no canceller running), `unmixed` when the PC has nowhere to play the phones' voices.
    const sendsVoice0 = () => !silenced() && (micFrom === 'page' || aec.active);
    const voicesNow = () => {
      if (finished || !phonePipe?.isJoined()) return [];
      const words = [];
      if (micFrom === 'page' || aec.active) {
        if (sendsVoice0()) words.push('heard');
      } else words.push('no-echo');
      if (micFrom === 'pc' && !stream) words.push('unmixed');
      return words;
    };
    const writeVoices = () => {
      const words = [...voiceWords, ...voicesNow()];
      const text = words.length ? `${words.join('\n')}\n` : '';
      if (text === voicesText) return;
      voicesText = text;
      try {
        if (text) writeWhole(voicesPath(home), text);
        else rmSync(voicesPath(home), { force: true });
      } catch {
        // A convenience for the band, like the status word.
      }
    };
    const sayVoices = word => {
      voiceWords.add(word);
      writeVoices();
    };
    // One frame of a device's voice (S8.7.2): it goes down while the device's speech detector hears speech, and
    // VOICE_HANG_MS after, so open mics do not add up their rooms' noise. With no detector, its gate's hearing says.
    // A phone's voice also plays on the PC's steady output, unless the PC's page is the PC's output: it plays them.
    // The hang is counted in frames, each knobs.frameMs of sound, so it holds however late a frame is handled.
    const VOICE_HANG_MS = 300;
    const voiceOut = (device, n, frame, isSpeech) => {
      if (isSpeech) device.voiceHang = Math.ceil(VOICE_HANG_MS / knobs.frameMs);
      else if (device.voiceHang > 0) device.voiceHang--;
      else return;
      if (!phonePipe?.isJoined()) return;
      phonePipe.voice(n, frame);
      if (n !== 0 && micFrom === 'pc') stream?.voice?.(n, frame);
    };
    const pcVoice = { voiceHang: 0 };
    // A turn open when the PC's mic changes from the recorder to the page, or back, ends with the mic it began on.
    // With `keepFloor`, the room's level the gate keeps is put back once the silence has ended the turn: else the
    // next mic's ordinary room sound reads as speech that never ends (incantation C28).
    const endTurn = ({ keepFloor = false } = {}) => {
      const floor = gate.floor;
      for (let i = 0; gate.hearing && i < Math.ceil(endWait() / knobs.frameMs) + 2; i++) takeFrame(zero, null);
      // Behind the frames still in the canceller, for they end the turn. The quiet it leaves is the old mic's (GRIM-231).
      const ended = () => {
        gate.roll = [];
        if (keepFloor && floor !== null) gate.floor = floor;
      };
      if (aecPending === 0) ended();
      else aecChain = aecChain.then(ended);
    };
    let pageGone = () => {};
    // The page as the PC's mic that sends no frame this long is let go.
    const armPageQuiet = () => {
      clearTimeout(phoneQuiet);
      phoneQuiet = setTimeout(() => pageGone('quiet'), knobs.phoneQuietMs);
    };

    // --- every phone's mic, beside the PC's (docs/spec/incantation/03-modules.md) ---
    // Each phone's speech detector is its own, as its gate is: a detector keeps state from frame to frame.
    const phoneSpeech = options.phoneSpeech ?? (() => (options.speech !== undefined ? options.speech : own ? null : makeSpeech({ home })));
    // One frame of a phone's: its own gate, no canceller (its browser has its own, S8.4), and it paces nothing.
    const onPhoneFrame = (phone, frame) => {
      if (finished) return;
      // The phone's own mute sends silence: the gate is not fed it, so the room's level it keeps is not dragged down.
      // Sound from before the mute must not start a turn after it (GRIM-231).
      if (!phone.gate.hearing && frame.every(b => b === 0)) {
        phone.gate.roll = [];
        phone.voiceHang = 0;
        return void liftTwice();
      }
      const isSpeech = phone.speech ? phone.speech(frame) : null;
      phone.gate.silenceMs = endWait();
      const events = phone.gate.frame(frame, clock(), null, isSpeech);
      noteGuest(phone, events);
      voiceOut(phone, phone.n, frame, phone.speech ? isSpeech : phone.gate.hearing);
      for (const e of events) {
        // Each gate counts its own chains: a phone's are kept apart from the PC's and from each other's.
        if (e.chain !== undefined) e.chain = `${phone.n}.${e.chain}`;
        if (e.type === 'turn') {
          e.tag = phone.tag;
          e.phone = phone;
          e.to = clock();
          e.from = e.to - e.pcm.length / 32;
          e.traces = [traceRecord(e, `phone ${phone.n}`)];
          phone.hold.offer(e, clock());
        } else if (e.type === 'short' || e.type === 'unopened') traceGate(e, `phone ${phone.n}`);
        else if (e.type === 'barge') lower(true);
        else if (e.type === 'stop-over') stopOver(true);
        else if (e.type === 'cut-over') {
          if (!lostChains.delete(e.chain) && !isNameGated()) armChainCue(e.chain, phone);
          endChain(e.chain, phone);
        }
      }
      beat();
      writeSpeakers();
      liftTwice();
      raiseWhenDecided();
    };
    const armPhoneQuiet = phone => {
      clearTimeout(phone.quiet);
      phone.quiet = setTimeout(() => phoneCloses(phone.n, 'quiet'), knobs.phoneQuietMs);
    };
    // A phone opened its mic (S8.2's `o`): its own gate and speech detector, beside the PC's mic and every other phone's.
    const phoneOpens = (n, tag) => {
      if (finished || !TAG.test(tag) || phones.has(n) || phones.size >= knobs.maxPhoneMics) return;
      const phone = { n, tag, gate: new Gate({ silenceMs: settings.endOfSpeechMs, knobs: gateKnobs, playing, t: clock() }), hold: null, speech: phoneSpeech(), carry: Buffer.alloc(0), quiet: null };
      phone.hold = makeHold(phone);
      phone.gate.nearMiss = debugOn();
      phones.set(n, phone);
      armPhoneQuiet(phone);
      armIdle();
      writeStatus(true);
    };
    // A phone's mark changed (S9.1): a turn open or held now goes under the old tag, and its next words under the new one.
    const phoneRetags = (n, tag) => {
      const phone = phones.get(n);
      if (finished || !phone || !TAG.test(tag) || tag === phone.tag) return;
      // The silence that ends the turn is not the room: the gate keeps the level it had.
      endOpenTurn(phone.gate, () => onPhoneFrame(phone, zero));
      phone.gate.roll = []; // the quiet it leaves was heard under the old tag (GRIM-231)
      phone.hold.flush();
      phone.tag = tag;
    };
    const phoneSamples = (n, body) => {
      if (finished) return;
      if (n === 0) {
        if (micFrom !== 'page') return;
        armPageQuiet();
        return void feed(body, null);
      }
      const phone = phones.get(n);
      if (!phone) return;
      armPhoneQuiet(phone);
      phone.carry = phone.carry.length ? Buffer.concat([phone.carry, body]) : body;
      while (phone.carry.length >= size && !finished && phones.get(n) === phone) {
        const frame = Buffer.from(phone.carry.subarray(0, size));
        phone.carry = phone.carry.subarray(size);
        onPhoneFrame(phone, frame);
      }
    };
    // A phone closed its mic, its socket closed, it sent nothing for phoneQuietMs, or the service went (S8.3, claim 7):
    // its gate goes, with a turn it had not ended. Nothing changes at the PC. On `quiet` alone, the service is told with `d`.
    const phoneCloses = (n, why) => {
      const phone = phones.get(n);
      if (!phone) return;
      clearTimeout(phone.quiet);
      phones.delete(n);
      if (phone.hold.holding) leftHolds.add(phone.hold);
      for (const k of chainNamed) if (typeof k === 'string' && k.startsWith(`${n}.`)) chainNamed.delete(k);
      if (why === 'quiet') phonePipe?.dropped(n);
      liftTwice();
      armIdle();
      writeStatus(true);
    };
    // The PC's page takes the PC's mic (incantation C28), only from the recorder, and only while
    // the person allows it. A phone's open mic never stops it (docs/spec/incantation/03-modules.md).
    // Its frames are the owner's own words, as the recorder's are; a mute the person set holds.
    const pageTakes = () => {
      if (finished || settings.pageMic === false || micFrom !== 'pc') return false;
      // Until a recorder has once given sound it may be no mic at all (a remote host): the listener
      // ends there, as before, and no page takes its place (S4.1). A reopened ffmpeg need not prove it again.
      if (!micProved) return false;
      endTurn({ keepFloor: true });
      closeRecorder();
      micFrom = 'page';
      carry = Buffer.alloc(0);
      writeMic('page');
      armPageQuiet();
      phonePipe?.muted(userMuted);
      writeStatus(true);
      return true;
    };
    // The page left, closed, went still for the quiet time, or the service went (S4.5): the turn heard so
    // far ends as a turn, a line still playing on the page fails, and the recorder holds the mic again.
    // No mute: the page and the recorder are the same computer's mic. On `quiet` alone, tell the service with `d`.
    pageGone = why => {
      if (finished || micFrom !== 'page') return;
      if (why === 'quiet') phonePipe?.dropped(0);
      clearTimeout(phoneQuiet);
      endTurn({ keepFloor: true });
      phonePipe?.failAll();
      micFrom = 'pc';
      carry = Buffer.alloc(0);
      writeMic('page-left');
      openRecorder();
      writeStatus(true);
    };

    openRecorder();
    const openSource = pickSource({ holder, phone: options.phone === true, given: options.source });
    if (openSource) {
      try {
        const lost = () => {
          roomPeers = 0;
          for (const n of [...phones.keys()]) phoneCloses(n);
          pageGone();
        };
        phonePipe = await openSource({
          home,
          platform,
          handshakeMs: knobs.handshakeMs,
          held: holder !== null,
          on: { open: phoneOpens, retag: phoneRetags, samples: phoneSamples, close: n => phoneCloses(n), room: peers => { roomPeers = peers; }, pageTake: pageTakes, pageLeave: () => pageGone(), lost, mismatch: () => sayVoices('mismatch') },
        });
      } catch {
        phonePipe = null; // no phone this time; the PC's mic works as before
      }
      if (finished) phonePipe?.close();
    }
    // The pipe's token reaches the holder alone, in its first line (docs/spec/incantation/03-modules.md).
    if (holder && !finished) holder.phone(phonePipe?.at?.() ?? null);

    parentTimer = setInterval(() => {
      if (currentPpid() !== parentPid || !parentAlive(parentPid)) finish('ended');
    }, knobs.parentPollMs);
    armIdle();
    armNoWaiter();
    writeStatus(true);
    // The status file is touched on a beat, so a reader can tell a listener that has gone from one that is quiet.
    heartbeat = setInterval(() => writeStatus(true), knobs.heartbeatMs);
    heartbeat.unref?.();
    commandTimer = setInterval(() => {
      pollCommand();
      pollTyped();
    }, knobs.commandPollMs);
    commandTimer.unref?.();
    if (holder) {
      holder.gone.catch(() => finish('stopped'));
      holder.listen(takeAsk);
    }

    return { done, stop: reason => finish(reason ?? 'ended'), port: server.address().port };
  } catch (e) {
    const reason = e instanceof Stop ? e.reason : 'settings';
    await finish(reason);
    await holder?.end(reason); // when it never got as far as a `finish` of its own
    throw { reason };
  }
}

/** What the command line's `start` asks for: held over standard input and output, and with the phone pipe (docs/spec/incantation/03-modules.md). */
export const startOf = argv => {
  const isHeld = argv[3] === 'pipe';
  return { isHeld, phone: isHeld && argv[4] === 'phone' };
};

async function main(argv, home = homedir()) {
  const say = text => process.stdout.write(`${text}\n`);
  const command = argv[2];
  if (command === 'start') {
    // With `pipe`, standard output holds the holder's lines and nothing else.
    const asked = startOf(argv);
    const pipe = asked.isHeld ? { input: process.stdin, output: process.stdout } : null;
    let listener;
    try {
      listener = await startListener({ home, pipe, phone: asked.phone });
    } catch (e) {
      if (pipe) return e?.reason === 'stopped' ? 0 : 1;
      return say(`listener error ${REASONS.includes(e?.reason) ? e.reason : 'settings'}`), 1;
    }
    const end = () => listener.stop('ended');
    process.on('SIGTERM', end);
    process.on('SIGINT', end);
    const reason = await listener.done;
    if (pipe) return reason === 'stopped' ? 0 : 1;
    if (reason === 'stopped') return say('listener stopped'), 0;
    return say(`listener error ${REASONS.includes(reason) ? reason : 'ended'}`), 1;
  }
  if (command === 'wait') {
    // The first wait can start before the listener is up: look for its channel
    // for a few seconds before saying it is not running.
    let channel = readChannel(home);
    for (let i = 0; !channel && i < 30; i++) {
      await new Promise(r => setTimeout(r, 100));
      channel = readChannel(home);
    }
    const out = waitLines((await ask(channel, 'wait')) ?? '');
    if (!out) return say('listener error ended'), 1;
    process.stdout.write(out);
    return /^listener error /m.test(out) ? 1 : 0;
  }
  if (command === 'stop') {
    const out = await ask(readChannel(home), 'stop', 5000);
    if (out === 'stopped\n') return say('listener stopped'), 0;
    return say('listener: not running'), 0;
  }
  // The session's speech: the text comes on stdin, never as an argument, so no
  // shell ever sees it. One fixed line comes back.
  if (command === 'say' || command === 'ask') {
    const hex = argv[3];
    if (argv.length !== 4 || !/^[0-9a-f]{8}$/.test(hex)) return say(`usage: listen.mjs ${command} <8 hex>\nNEXT: Write the line to say-<8 hex>.txt in the observe folder, then run this with the same 8 hex digits.`), 2;
    // The session's own words, in a file it wrote with its file tool: read once,
    // then deleted whatever the result. A link, a folder or a file over the cap is refused.
    const path = join(observeDir(home), `say-${hex}.txt`);
    let text = null;
    let writtenAt = null;
    try {
      const st = lstatSync(path);
      if (st.isFile() && !st.isSymbolicLink() && st.size <= KNOBS.maxSayChars * 4) text = readFileSync(path, 'utf8');
      writtenAt = st.mtimeMs;
    } catch {
      // not there
    }
    rmSync(path, { force: true });
    if (text === null) return say('say-refused'), 0;
    const out = ((await sendSay(readChannel(home), text, KNOBS.sayWaitMs, writtenAt, command === 'ask')) ?? '').trim();
    return say(SAY_REPLIES.includes(out) ? out : 'listener: not running'), 0;
  }
  // The person's mute, the idle wait and the status word: each answers one fixed line.
  const ONE = { mute: ['mic-muted'], unmute: ['mic-unmuted'], idle: ['idle', 'idle-timeout'], status: ['listening', 'hearing', 'thinking', 'working', 'speaking', 'muted'] };
  if (Object.hasOwn(ONE, command)) {
    const out = ((await ask(readChannel(home), command, KNOBS.idleWaitMs + 2000)) ?? '').trim();
    return say(ONE[command].includes(out) ? out : 'listener: not running'), 0;
  }
  // `working` and the voice mute are newer than the first listener build. A listener
  // started before them closes the connection on the command; the client then says a
  // restart is needed, not that nothing is running (S5.1).
  const NEWER = { pass: ['passed', 'held', 'refused'], remove: ['out', 'nobody'], working: ['working', 'waiting'], 'work-on': ['working', 'held', 'waiting'], 'mute-voice': ['voice-muted'], 'unmute-voice': ['voice-unmuted'] };
  if (Object.hasOwn(NEWER, command)) {
    const channel = readChannel(home);
    const out = ((await ask(channel, command, 5000)) ?? '').trim();
    if (NEWER[command].includes(out)) return say(command === 'pass' && out === 'refused' ? `${out}\nNEXT: Answer the turn yourself: only the newest turn of the owner's, once, goes to a chat that is in the room.` : out), 0;
    const alive = (await ask(channel, 'ping', 2000)) === 'alive\n';
    return say(alive ? 'listener: restart needed for this command' : 'listener: not running'), 0;
  }
  // The dip's switch is a setting: the listener reads it before each line.
  if (command === 'dip-off' || command === 'dip-on') {
    try {
      writeDip(home, command === 'dip-on');
    } catch {
      return say('listener error settings'), 1;
    }
    return say(command), 0;
  }
  // The page's mic is a setting too: the listener reads it at its next start (incantation C28).
  if (command === 'page-mic-off' || command === 'page-mic-on') {
    try {
      writePageMic(home, command === 'page-mic-on');
    } catch {
      return say('listener error settings'), 1;
    }
    return say(command), 0;
  }
  say('usage: listen.mjs start [pipe [phone]] | wait | stop | mute | unmute | mute-voice | unmute-voice | dip-off | dip-on | page-mic-off | page-mic-on | working | work-on | idle | status | say <8 hex> | ask <8 hex> | pass | remove');
  return 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let code;
  try {
    code = await main(process.argv);
  } catch {
    process.stdout.write('listener error settings\n');
    code = 1;
  }
  process.exit(code);
}

export { main, sendSay as say };
