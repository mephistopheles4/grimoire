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
import { randomBytes } from 'node:crypto';
import { lstatSync, readFileSync, rmSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { captureArgs, fallbackName, listDevices, pickDevice, resolveRecorder } from './capture/ffmpeg.mjs';
import { isEngine, loadEngine } from './engines/index.mjs';
import { Gate, HeardQueue, Joiner, KNOBS, frameBytes, heardLines, isBackchannel, isClosing, isFragment, isMuteWord, isStopWord, isUnmuteWord } from './gate.mjs';
import { DEFAULT_NAME, SETTINGS_DEFAULTS, checkFile, cleanText, deviceDigest, isName, isNameAddressed, joinedPath, levelsPath, observeDir, speakersPath, readKey, readSettings, readText, readWispSettings, removeIfPossible, runDir, ensureState, spokenLine, statusPath, typedPath, voiceLanguage, voicePath, writeDip, writePageMic, writeWhole } from './lib.mjs';
import { makeDip } from './dip.mjs';
import { openHolder } from './holder.mjs';
import { makeChannel } from './listener/channel.mjs';
import { makeCues } from './listener/cues.mjs';
import { makeJoined } from './listener/joined.mjs';
import { makePhones } from './listener/phones.mjs';
import { makeShow } from './listener/show.mjs';
import { makeLane, makeSpeak } from './listener/speak.mjs';
import { makeState } from './listener/state.mjs';
import { METER, Meter } from './meter.mjs';
import { findPlayer, makePlayer } from './player.mjs';
import { RefFeed, isEcho, makeAec } from './echo.mjs';
import { makeTrace, traceHasWords, wordCount } from './trace.mjs';
import { makeOutput, makeSpeech } from './stream.mjs';
import { APPS, NO_NAME_NEEDED, Room, backgroundLines, isAddressed } from './room.mjs';
import { micPath, openPhonePipe, phonePath, voicesPath } from './phone.mjs';
import { TurnHold, makeTurnJudge } from './turn.mjs';
export { PROGRESS_CHARS } from './listener/speak.mjs';
export { SPINNERS, pickSpinner, leadSilence } from './listener/cues.mjs';
export { PROGRESS_BYTES } from './listener/channel.mjs';

class Stop extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}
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

// Opens the recorder so that it ends with this program, however this program ends (GRIM-697). Windows ends a child with its
// parent. Elsewhere sh leaves a waiter behind and becomes the recorder, both in a process group of their own. The waiter reads
// a pipe that closes with this program, or once the recorder has exited, and then ends its group: it needs no process number.
// Bash can take three things from the environment that would undo this: TMOUT, a time limit for read; `set -m`, which gives the
// waiter a group of its own; and `set -e`, which ends the waiter when the pipe closes.
// The line is fixed: sh takes the recorder and its arguments, which come after it, as arguments and never as script.
const OPENER = Object.freeze(['-c', 'set +em; (unset TMOUT; read -r _ <&3; kill -9 0) >/dev/null & exec "$@" 3<&-', 'sh']);
export const openWith = (file, args, { cwd, platform }) => {
  if (platform === 'win32') return spawn(file, args, { cwd, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  const child = spawn('/bin/sh', OPENER.concat(file, args), { cwd, shell: false, detached: true, stdio: ['ignore', 'pipe', 'ignore', 'pipe'] });
  const held = child.stdio[3];
  held?.on('error', () => {});
  held?.unref();
  child.once('exit', () => held?.destroy());
  return child;
};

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
  const state = makeState();
  let finish = async () => {};
  // The program that holds this listener, if one does (docs/spec/incantation/03-modules.md). When it
  // goes while the listener is still starting, the start ends there, with no mic opened.
  const holder = options.pipe ? openHolder({ ...options.pipe, error: new Stop('stopped') }) : null;
  const whileHeld = promise => (holder ? Promise.race([promise, holder.gone]) : promise);

  try {
    if (typeof home !== 'string' || !home) stop('settings');
    try {
      state.settings = readSettings(home);
    } catch (e) {
      return stop(e.message === 'state' ? 'state' : 'settings');
    }
    if (!isEngine(state.settings.engine)) stop('engine');
    try {
      ensureState(home);
    } catch {
      stop('state');
    }
    const run = runDir(home);
    const ownProfile = state.settings.profile; // the engine keeps the voice it started with
    // The turn trace (GRIM-429 S3): one line a turn, with the words only while debug mode is on.
    // A trace left with words in it while debug mode is off is deleted whole (S3.4).
    const trace = makeTrace({ home, max: knobs.traceBytes });
    const debugOn = () => state.settings.debugTrace === true;
    if (!debugOn() && traceHasWords(home)) trace.clear();

    // The recorder: found at each start by the platform rule, so an ffmpeg update needs no new setup.
    const recorder = {
      spawn: (file, args) => openWith(file, args, { cwd: run, platform }),
      ...(options.recorder ?? {
        path: resolveRecorder({ platform, pathValue: process.env.PATH ?? process.env.Path, startDir: process.cwd(), home }),
        list: runListing(run),
      }),
    };
    if (!recorder.path) stop('recorder');

    // The device: the saved mic, wherever it sits in the list now (found by the
    // digest of its id, then of its name), or another when it is gone, named in
    // the first delivery so the session says so (S5.5). With no key the digests
    // match nothing, and settings from before (no id or name) match by stamp and index.
    const listing = await whileHeld(listDevices({ recorder: recorder.path, platform, run: recorder.list }));
    if (listing.row < 0) stop('device');
    const key = readKey(home);
    const { device, how } = pickDevice(listing.devices, state.settings.device, text => (key ? deviceDigest(key, text) : ''));
    if (!device) stop('device');
    const micNotice = how === 'fallback' ? `mic-fallback "${fallbackName(device.name)}"` : null;

    // One listener at a time.
    const live = readChannel(home);
    if (live && (await whileHeld(ask(live, 'ping', 1000))) === 'alive\n') stop('busy');

    try {
      state.engine = options.engine ?? (await whileHeld(loadEngine(state.settings.engine, { ...state.settings, home, platform, arch: options.arch ?? process.arch })));
    } catch (e) {
      return stop(e instanceof Stop ? e.reason : 'engine');
    }
    if (!(await whileHeld(state.engine.health()))) stop('engine');
    const tailMs = Math.min(Math.max(state.engine.tailMs ?? knobs.tailMs, 0), 1500);
    const gateKnobs = { ...knobs, tailMs };
    const size = frameBytes(knobs); // the bytes of one frame of a mic
    const zero = Buffer.alloc(size); // one frame of silence

    // The PC's own mic's gate. Each phone that opens its mic gets its own beside it (docs/spec/incantation/03-modules.md).
    const gate = new Gate({ silenceMs: state.settings.endOfSpeechMs, knobs: gateKnobs, t: clock() });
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
    // The voice room (GRIM-622): its rules. Its link and the turns that wait to be placed are in `state`.
    const room = new Room({ knobs, name: () => state.settings.name ?? DEFAULT_NAME });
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
    let lastDeliveryAt = Date.now();
    let sttFails = 0;
    let transcribing = Promise.resolve();
    let progressFrom = 0; // the clock time the progress beat counts from, unless a line ended later
    const endedChains = new Set(); // cut turns whose continuation did not come
    // Each chat's cue clips, in its own voice.
    const cues = { room: { clips: [], keys: [], last: -1 }, joined: { clips: [], keys: [], last: -1 } };
    state.lastSettingsName = state.settings.name ?? DEFAULT_NAME;
    // What plays the replies here (T18).
    const rawPlayer = options.player ?? makePlayer({ platform, recorder: recorder.path, tempDir: run });
    // The echo stack (S5.8), each layer optional: a missing part or a failed worker
    // leaves frames and turns as they were. A test that gives its own player gets no
    // layer unless it gives one too.
    const own = !!options.player;
    const off = { active: false, close() {} };
    // Every line played is also the canceller's reference.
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
    const endWait = () => (turnJudge.active ? Math.min(state.settings.endOfSpeechMs, knobs.judgedEndMs) : state.settings.endOfSpeechMs);
    // How long after its last voice a turn that sounds finished goes (GRIM-599). Setup writes the default into every
    // settings file, so a saved default is a wait nobody chose.
    const finishedWait = () => ((state.settings.endOfSpeechMs ?? SETTINGS_DEFAULTS.endOfSpeechMs) === SETTINGS_DEFAULTS.endOfSpeechMs ? knobs.finishedWaitMs : state.settings.endOfSpeechMs);
    const phones = new Map(); // n -> { n, tag, gate, hold, speech, carry, quiet }
    const leftHolds = new Set(); // the holds of phones that left with a turn still in them
    const isOwnerTag = tag => typeof tag === 'string' && tag.startsWith('[voice from the owner on "');
    const anyHearing = () => gate.hearing || parts.phones.phonesHearing();
    // Each mute is one device's (docs/spec/incantation/03-modules.md): `userMuted` is this computer's, its mic or its page's,
    // and a phone's mute is that phone's own, which sends silence. A phone is heard whatever this computer's mute says.
    const silenced = () => state.userMuted;
    // Other sound goes down while a line plays (incantation C24). The setting is read
    // before each line, so a change holds from the next one.
    const dip = options.dip ?? (own ? null : makeDip({ home, platform, dB: knobs.dipDb }));
    const lanes = { room: makeLane(), joined: makeLane(), own: makeLane() };
    let given = 0; // the deliveries the holder was handed (GRIM-515)
    const idlers = new Set(); // connections waiting for no reply to be playing (T12)

    // Is the session acting now (`working`), and has the status word not lapsed?
    const isWorking = () => state.workingUntil !== null && clock() < state.workingUntil;
    const meter = new Meter({ ...METER, frameMs: knobs.frameMs });

    const done = new Promise(r => (state.resolveDone = r));
    finish = async reason => {
      if (state.finished) return;
      state.finished = true;
      // The recorder is told before any run file is deleted (GRIM-692).
      const recorderGone = state.child && state.childExited ? stopRecorder(state.child, state.childExited, { platform }) : null;
      for (const t of [state.rateTimer, state.idleTimer, state.noWaiterTimer, state.joinTimer, state.relayTimer, state.placeTimer]) clearTimeout(t);
      clearInterval(state.parentTimer);
      clearInterval(state.heartbeat);
      clearInterval(state.idlePoll);
      for (const s of idlers) s.end('idle-timeout\n');
      idlers.clear();
      clearInterval(state.commandTimer);
      clearTimeout(state.phoneQuiet);
      for (const phone of phones.values()) clearTimeout(phone.quiet);
      phones.clear();
      state.phonePipe?.close();
      if (state.voicesText) removeIfPossible(voicesPath(home));
      removeIfPossible(micPath(home));
      if (state.lastState) removeIfPossible(statusPath(home));
      if (state.lastState) removeIfPossible(voicePath(home));
      state.spinner?.stop();
      state.spinner = null;
      parts.show.clearShown();
      if (state.wroteLevels) removeIfPossible(levelsPath(home));
      if (state.wroteSpeakers) removeIfPossible(speakersPath(home));
      if (state.lastJoined) removeIfPossible(joinedPath(home));
      state.link?.end({ type: 'out', why: 'ended' });
      queue.items = [];
      state.incoming = [];
      joiner.take();
      state.current?.stop();
      state.current = null;
      aec.close?.();
      turnJudge.close?.();
      state.engine?.close?.(); // the recognizer's workers
      output.close();
      const raised = dip?.close(); // after the player, so a lifted line is not left to play
      await recorderGone;
      if (state.waiter) {
        // A stop the person asked for is no error.
        state.waiter.end(reason === 'stopped' ? 'stopped\n' : `listener error ${reason}\n`);
        state.waiter = null;
      }
      state.server?.close();
      state.server?.closeAllConnections?.();
      await raised;
      const mine = readChannel(home);
      if (mine && mine.token === token.toString('hex')) removeIfPossible(listenFile(home));
      await holder?.end(reason);
      state.resolveDone(reason);
    };

    const armNoWaiter = () => {
      clearTimeout(state.noWaiterTimer);
      state.noWaiterTimer = setTimeout(() => finish('ended'), knobs.noWaiterMs);
    };

    const serve = () => {
      if (state.finished) return;
      parts.joined.placeTurns();
      if (!state.waiter) return;
      const now = Date.now();
      // A PC turn a phone may have heard too waits, and the turns after it with it, so their order holds (S8.3).
      queue.age(now); // so a command word that is too old to go is not counted on below
      // The hold's end asks again. A command word goes past them.
      const waiting = queue.items.filter(item => !item.passes && isOnHeldPhone(item));
      if (waiting.length && !queue.items.some(item => item.passes)) return;
      const twiceUntil = Math.max(0, ...queue.items.map(item => item.holdUntil ?? 0));
      if (twiceUntil > now) {
        clearTimeout(state.rateTimer);
        state.rateTimer = setTimeout(serve, twiceUntil - now + 5);
        return;
      }
      // A wait ends only on a real heard turn, the first ready line, a stop or an
      // error (T14), and on two notices: a progress line that is due, which the
      // mod or the voice server says, and a turn lost out of a cut one (nothing the person said
      // goes missing unsaid). Every other notice, a quiet stretch and a dropped
      // count included, rides in the next such delivery, so silence costs the
      // session no turn.
      if (!queue.ready(now) && !notices.has('ready') && !notices.has('progress-due') && !notices.has('name') && notices.get('stt-dropped') !== 'urgent') {
        clearTimeout(state.rateTimer);
        const at = queue.nextAt(now);
        if (at !== null) state.rateTimer = setTimeout(serve, Math.max(at - now, 0) + 5);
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
          state.turnGivenAt = now;
          state.turnGiven = given + 1;
        }
        for (const t of taken.turns) lines.push(...heardLines(t.text, t.afterReply, knobs.maxText), ...(t.marks ?? []));
        lines.push(...backgroundLines(room.takeBackground('room'), knobs.maxText));
        if (state.leftName) lines.push(`left the room: ${state.leftName}`);
        state.leftName = null;
        if (room.chat) lines.push(`in the room: ${room.chat.name} on ${room.chat.app}`);
        room.delivered(taken.turns.map(t => t.said ?? t));
        const answerIn = spokenLine(taken.turns.flatMap(t => t.langs ?? []), state.settings.profile);
        if (answerIn) lines.push(answerIn);
        lines.push(`timing: wait ${Math.round(taken.turns.at(-1).waitMs)} stt ${Math.round(state.sttMs)}`);
        // Lines the listener played since the last delivery: the skill counts a
        // heard yes only when exactly one, its own say-back, came between.
        lines.push(`plays ${Math.min(state.plays, 9999)}`);
        state.plays = 0;
        dropped = taken.dropped;
        allGates.delivered(clock());
        const quiet = Math.floor((now - lastDeliveryAt) / knobs.quietMs);
        if (quiet > 0) lines.push(`quiet ${Math.min(quiet, 9999)}`);
        const inGroup = parts.phones.isGroupRoom() || Boolean(speaker && !isOwnerTag(speaker));
        if (inGroup) lines.push(state.settings.proactiveGroup ? 'room: group proactive' : 'room: group');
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
      const w = state.waiter;
      state.waiter = null;
      // A holder's wait carries its speaker's tag beside the text (docs/spec/incantation/03-modules.md).
      if (holder) w.tag = tag;
      given++;
      clearTimeout(state.rateTimer);
      armNoWaiter();
      w.end(`${lines.join('\n')}\n`);
    };

    const armIdle = () => {
      clearTimeout(state.idleTimer);
      state.idleTimer = silenced() ? null : setTimeout(() => finish('ended'), knobs.idleMs);
    };

    // The person's mute, and nobody else's (T11). The mic stays open either way:
    // while muted a turn is still transcribed here, on this machine, only to
    // catch "unmute", and nothing else reaches the session.
    // The moment of the click is the line (GRIM-599): words said before it are delivered, words said after a
    // mute never are, and after an unmute they are again. `agoMs` is how long ago the click was. It draws its line
    // when the mute already says the same too, for a spoken word may be on its way that says otherwise.
    // No phone mutes or unmutes it (docs/spec/incantation/03-modules.md and claim 7).
    const setMuted = (muted, { agoMs = 0 } = {}) => {
      const isNews = muted !== state.userMuted;
      // The click's time is worked out now: by the time the canceller has caught up, the clock has moved on.
      const now = clock();
      const at = (lastClickAt = Math.max(lastClickAt, Math.min(state.arrivedAt, now - agoMs)));
      const line = { at: Infinity, muted }; // after all that was heard so far, until the canceller has handed that on
      drawLine(line);
      followLines();
      const end = () => {
        if (state.finished) return;
        muteLines.splice(muteLines.indexOf(line), 1);
        drawLine(Object.assign(line, { at }));
        // A spoken "mute" whose text is still to come makes any unmute a change.
        if (muted || isNews || state.pcUnheard > 0 || pcHold.turns.length > 0) cutHere(muted, agoMs, now);
        followLines();
      };
      if (state.aecPending === 0) end();
      else state.aecChain = state.aecChain.then(end);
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
      if (muted === state.userMuted) return;
      state.userMuted = muted;
      notices.delete(muted ? 'mic-unmuted' : 'mic-muted');
      notices.set(muted ? 'mic-muted' : 'mic-unmuted', true);
      // The PC's page that holds the mic is told whether anyone hears it (incantation C28); a phone is heard either way.
      if (state.micFrom === 'page') state.phonePipe?.muted(muted);
      armIdle();
      parts.show.writeStatus();
      serve();
    };

    // Held turns go to the queue once their wait is over (T10).
    const armJoin = () => {
      clearTimeout(state.joinTimer);
      const at = joiner.nextAt();
      if (at === null) return;
      state.joinTimer = setTimeout(() => {
        for (const item of joiner.due(Date.now())) parts.joined.enqueue(item);
        armJoin();
        serve();
      }, Math.max(at - Date.now(), 0) + 5);
    };

    // The listener's own voice, apart from the mic (S5.1): while muted a say
    // counts as played and makes and plays no audio.
    const setVoiceMuted = muted => {
      state.voiceMuted = muted;
      if (muted) {
        state.spinner?.stop();
        state.spinner = null;
      }
      parts.show.writeStatus(true);
    };

    // The held part of a cut turn goes on now: its continuation will not come, or was lost.
    const releaseHeld = chain => {
      for (const out of joiner.flush(Date.now(), chain)) parts.joined.enqueue(out);
      armJoin();
    };

    // The gate says no continuation came for a cut turn: it goes as it is, now or when its text settles.
    const endChain = (chain, phone) => {
      endedChains.add(chain);
      if (endedChains.size > 50) endedChains.delete(endedChains.values().next().value);
      if (chainNamed.delete(chain) && parts.phones.isNameGated() && !state.current && !state.voiceMuted && cues.room.clips.length > 0 && (phone || !silenced())) {
        parts.cues.armChainCue(chain, phone);
      }
      releaseHeld(chain);
      serve();
    };

    // The progress beat (L5): while the session is working and no turn is heard, `progress-due` is raised once per
    // progressMs, counted from the end of the last line, the session's own included (GRIM-317). A line of the session's or
    // a turn heard ends the working state, so the beat ends with it; a progress line does not. Called on every frame;
    // the fake clock of a test moves with its frames.
    const checkProgress = () => {
      if (!isWorking() || hearingTurn() || state.playing > 0 || lanes.room.inSay > 0) return;
      const now = clock();
      if (now - Math.max(progressFrom, state.lineEndedAt) < knobs.progressMs) return;
      progressFrom = now;
      notices.set('progress-due', true);
      serve();
    };

    // Is a turn being heard now: one open in the gate, one waiting for its text, or a held part waiting for its rest?
    // Never words said while the mic was muted: nothing said then reaches the session, so it holds no line,
    // no idle wait and no progress beat. The mic mute is not the voice mute (S5.1).
    // A phone's turn is heard through this computer's mute (docs/spec/incantation/03-modules.md).
    // So is a turn that is not placed yet: nobody knows which chat it is for.
    const hearingTurn = () => !state.ending && (state.incoming.length > 0 || parts.phones.phonesHearing() || state.phoneUnheard > 0 || phonesHolding() || state.pcUnheard > 0 || !!joiner.hold || pcHold.turns.some(turn => !isMutedTurn(turn)) || (!silenced() && (gate.hearing || pcHold.holding)));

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
      state.thinkingUntil = 0;
      state.workingUntil = now + knobs.workingMs;
      parts.show.writeStatus();
    };
    // The same, said by the mod for the session: never over words that wait, nor while a question waits for its answer.
    const workOn = () => {
      if (hasWords()) return releaseTurns(), 'held\n';
      if (room.chat ? room.waiting.room : state.isAsking) return 'waiting\n';
      setWorking();
      return 'working\n';
    };

    const guestOf = tag => (!tag || isOwnerTag(tag) ? null : /^\[voice from (.*) on "/.exec(tag)[1]);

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
          if (state.finished) return;
          // The words of a phone's held turn come next: a PC turn that waited for them waits on.
          if (phone) for (const item of [...state.incoming, ...queue.items]) if (item.holdUntil && overlaps(item, turn)) item.holdUntil = Date.now() + knobs.twiceMs;
          if (!turn.cut && !parts.phones.isNameGated() && !isMutedTurn(turn)) parts.cues.armCue(turn, phone);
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
    let frameAt = -Infinity; // when the last of this computer's frames that its gate has read came in
    let lastClickAt = -Infinity;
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
      state.lateFrames = 0;
      const since = gate.takeBack(agoMs, now);
      endOpenTurn(gate, () => onFrame(zero, zero));
      gate.roll = muted || agoMs > knobs.lateClickMs ? [] : since;
      // The first frames after an unmute still hold sound from before it.
      if (!muted) {
        state.lateFrames = Math.ceil(knobs.captureMs / knobs.frameMs);
        state.lateFrames -= gate.roll.splice(0, state.lateFrames).length;
      }
      const chain = gate.endCut();
      if (chain !== null) endChain(chain, null);
      pcHold.flush();
    };

    // The cut chains whose last cut part was lost or was only noise: nothing to cue.
    const lostChains = new Set();
    // The cut chains whose earlier chunk(s) directly addressed the familiar name (incantation C56).
    const chainNamed = new Set();

    // What every frame does, whichever mic it came from.
    const beat = () => {
      tickHolds();
      parts.joined.tickRoom();
      parts.cues.checkCue();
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
      state.settings = { ...state.settings, debugTrace: false };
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
          .then(() => state.engine.transcribe(turn.pcm))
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
      state.unheard++;
      const counts = !turn.tag && !isMutedTurn(turn);
      if (turn.tag) state.phoneUnheard++;
      if (counts) state.pcUnheard++;
      const text = earlyText(turn);
      transcribing = transcribing
        .then(() => settle(turn, text))
        .catch(() => {})
        .finally(() => {
          state.unheard--;
          if (turn.tag) state.phoneUnheard--;
          if (counts) state.pcUnheard--;
          liftTwice();
          parts.speak.raiseWhenDecided();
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
      state.incoming = state.incoming.filter(isLeft);
      if (!isLeft(joiner.hold)) joiner.take();
      return false;
    };
    const keep = (turn, text, src) => {
      if (turn.from === undefined) return;
      kept.push({ tag: turn.tag ?? null, from: turn.from, to: turn.to, text, src });
      while (kept.length > 8 || (kept.length && clock() - kept[0].to > 30_000)) kept.shift();
    };
    // While a phone may still be hearing the same words, a PC turn waits up to twiceMs before it is delivered.
    const isPhoneBusy = () => parts.phones.phonesHearing() || state.phoneUnheard > 0 || phonesHolding();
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
      if (isPhoneBusy() || !(state.incoming.length > 0 || queue.items.some(item => item.holdUntil))) return;
      for (const item of [...state.incoming, ...queue.items]) item.holdUntil = 0;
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
      if (state.finished) return;
      // A turn the gate cut for length, or the rest of one: the two are joined, and
      // if either is lost the session is told at once, not left to wonder (S5.7, bug fix).
      const chained = !!turn.cut || !!turn.continued;
      const { text, lang } = textOf(await said);
      state.sttMs = turn.sttMs ?? 0;
      if (state.finished || state.ending) return;
      if (text === null) {
        traceTurn(turn, 'stt-failed');
        if (!isMutedTurn(turn)) state.heardWholeAt = null; // someone spoke, whatever they said
        parts.cues.noCue(turn); // nothing was understood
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
        parts.cues.noCue(turn);
        saidMute(true, turn);
        return endRest(turn);
      }
      const passes = isPass(text);
      // Our own spinner word, or a line we just spoke, picked up again by the mic: not a turn.
      // Recent cue echo (4 s on clock()) runs independently of turn.overlap so custom cues and previews
      // never echo back into the chat even past gate.mjs's 1.5 s echoHoldMs (incantation C56).
      const dropped = isFragment(text)
        ? 'fragment'
        : !passes && (parts.cues.isRecentCueEcho(text, turn.from ?? clock()) || (turn.overlap && parts.cues.isCueEcho(text)))
          ? 'cue-echo'
          : turn.overlap && !passes && !isPerson(turn) && isEcho(text, parts.speak.recentSpoken())
            ? 'echo'
            : null;
      if (dropped) {
        traceTurn(turn, dropped, text);
        parts.cues.noCue(turn);
        if (turn.cut) lostChains.add(turn.chain);
        chainNamed.delete(turn.chain);
        if (turn.continued) releaseHeld(turn.chain);
        return serve();
      }
      if (isHeardTwice(turn, text)) {
        traceTurn(turn, 'heard-twice', text);
        parts.cues.dropCue(turn); // the first copy's cue stays
        chainNamed.delete(turn.chain);
        if (turn.continued) releaseHeld(turn.chain);
        return serve();
      }
      traceTurn(turn, 'delivered', text);
      if (turn.cut) lostChains.delete(turn.chain);
      // While a phone hears someone, nobody can tell whose words the PC's mic got, or who spoke first.
      const isRightAfter = state.heardWholeAt !== null && turn.openedAt >= state.heardWholeAt && turn.openedAt - state.heardWholeAt < knobs.roomQuestionMs;
      const isFirst = !turn.tag && !chained && !isPhoneBusy() && isRightAfter;
      state.heardWholeAt = null;
      if (passes) parts.cues.noCue(turn);
      const hadCurrent = Boolean(state.current);
      const isNamed = isNameAddressed(text, state.settings.name ?? DEFAULT_NAME) || (room.chat !== null && isAddressed(text, room.chat.name));
      const stillCut = Boolean(turn.cut && !endedChains.has(turn.chain));
      const prevNamed = chainNamed.delete(turn.chain);
      if (stillCut) {
        if (prevNamed || isNamed) {
          chainNamed.add(turn.chain);
          if (chainNamed.size > 50) chainNamed.delete(chainNamed.values().next().value);
        }
      } else {
        const wasNamed = prevNamed || isNamed;
        if (parts.phones.isNameGated() && !hadCurrent && !notices.has('interrupted') && !passes && (turn.tag || !silenced()) && !state.voiceMuted && cues.room.clips.length > 0 && wasNamed) {
          parts.cues.armCue(turn, turn.phone);
        }
      }
      state.shownGroup++;
      // Only backchannels, heard over a line, are no request (GRIM-429 S6.3): the turn is delivered, and the
      // line and the lines behind it play on. "Yeah" and "yep" are not backchannels: they stop it.
      // A turn in another language than the answer language is not words for the stop rule either (GRIM-510 S2):
      // a loud cough heard as Japanese. Real talk in it still stops the line by its length (S1), and a stop word at once.
      const otherTongue = lang !== null && voiceLanguage(state.settings.profile) !== null && lang !== voiceLanguage(state.settings.profile);
      const backchannel = !passes && (Boolean(state.current) || turn.overlap) && (isBackchannel(text) || otherTongue);
      // Any other real turn heard moves the reply on (W8, incantation C17): a line still playing stops,
      // every say that has not started is dropped (its caller gets say-held),
      // and the next delivery says `interrupted`. With a chat in the room, only the says of the chat that the turn
      // is for are, once it is placed.
      if (state.current && !backchannel) parts.speak.stopLine();
      if (!room.chat) parts.joined.overtake('room', backchannel);
      armIdle();
      state.thinkingUntil = Date.now() + knobs.thinkingMs;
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
      for (const out of joiner.offer(item, Date.now())) parts.joined.enqueue(out);
      armJoin();
      parts.show.writeStatus();
      serve();
    };

    // The one that waits for the next delivery, from the channel or the holder.
    const takeWait = socket => {
      // A second wait while one is live is not the listener failing: it says a wait is already running (T13).
      if (state.waiter) return void socket.end('listener error waiting\n');
      state.waiter = socket;
      clearTimeout(state.noWaiterTimer);
      state.everWaited = true;
      clearTimeout(state.relayTimer);
      socket.on('close', () => {
        if (state.waiter === socket) {
          state.waiter = null;
          if (!state.finished) armNoWaiter();
        }
      });
      serve();
    };

    // --- the parts ---
    // What every part may use and nobody replaces. What is replaced is in `state`.
    // A function that is set or declared further down is reached when it is called.
    const voice = {
      aec, chainNamed, clock, cues, debugOn, dip, endedChains, finish: (...given) => finish(...given), gate, gateKnobs, holder, home, idlers, joiner, knobs,
      lanes, leftHolds, loopback, lostChains, meter, notices, ownProfile, phoneSpeech: (...given) => phoneSpeech(...given), phones, queue, rawPlayer,
      refFeed, reloadSettings: (...given) => reloadSettings(...given), room, size, state, stream, tailMs, token, trace, zero,
    };
    const parts = {};
    parts.channel = makeChannel(voice, parts);
    parts.cues = makeCues(voice, parts);
    parts.joined = makeJoined(voice, parts);
    parts.phones = makePhones(voice, parts);
    parts.show = makeShow(voice, parts);
    parts.speak = makeSpeak(voice, parts);
    // These parts are still in this function. Some of their functions are declared further down, so each is reached when it is called.
    parts.mutes = {
      endOpenTurn: (...given) => endOpenTurn(...given),
      isMutedTurn: (...given) => isMutedTurn(...given),
      setMuted: (...given) => setMuted(...given),
      setVoiceMuted: (...given) => setVoiceMuted(...given),
      silenced: (...given) => silenced(...given),
    };
    parts.deliver = {
      armIdle: (...given) => armIdle(...given),
      endChain: (...given) => endChain(...given),
      hasWords: (...given) => hasWords(...given),
      hearingTurn: (...given) => hearingTurn(...given),
      isWorking: (...given) => isWorking(...given),
      releaseTurns: (...given) => releaseTurns(...given),
      serve: (...given) => serve(...given),
      setWorking: (...given) => setWorking(...given),
      takeWait: (...given) => takeWait(...given),
      workOn: (...given) => workOn(...given),
    };
    parts.mic = {
      allGates,
      anyHearing: (...given) => anyHearing(...given),
      armPageQuiet: (...given) => armPageQuiet(...given),
      beat: (...given) => beat(...given),
      endWait: (...given) => endWait(...given),
      feed: (...given) => feed(...given),
      pageGone: (...given) => pageGone(...given),
    };
    parts.hear = {
      guestOf: (...given) => guestOf(...given),
      isOnHeldPhone: (...given) => isOnHeldPhone(...given),
      isOverGuest: (...given) => isOverGuest(...given),
      isOwnerTag: (...given) => isOwnerTag(...given),
      isPhoneBusy: (...given) => isPhoneBusy(...given),
      liftTwice: (...given) => liftTwice(...given),
      makeHold: (...given) => makeHold(...given),
      noteGuest: (...given) => noteGuest(...given),
      pcHold,
      phonesHolding: (...given) => phonesHolding(...given),
      traceGate: (...given) => traceGate(...given),
      traceRecord: (...given) => traceRecord(...given),
    };
    // --- the parts are connected ---

    state.server = createServer(parts.channel.takeSocket);
    await new Promise((res, rej) => {
      state.server.once('error', rej);
      state.server.listen(0, '127.0.0.1', res);
    });
    if (holder?.closed) stop('stopped');
    // What a listener that was killed left behind goes before this one can be reached.
    parts.show.saveShown();
    rmSync(joinedPath(home), { force: true });
    rmSync(typedPath(home), { force: true });
    rmSync(micPath(home), { force: true });
    rmSync(phonePath(home), { force: true }); // and its pipe's token, which opens nothing now
    writeWhole(listenFile(home), JSON.stringify({ port: state.server.address().port, token: token.toString('hex') }));

    const reloadSettings = () => {
      let next;
      try {
        next = readSettings(home);
      } catch {
        return;
      }
      const wasDebug = debugOn();
      state.settings = next;
      // Debug mode turned off deletes the whole trace, words and all (GRIM-429 S3.4).
      if (wasDebug && !debugOn()) trace.clear();
      for (const g of gates()) g.nearMiss = debugOn();
      const nextName = state.settings.name ?? DEFAULT_NAME;
      if (!holder && nextName !== state.lastSettingsName && isName(nextName)) {
        state.lastSettingsName = nextName;
        notices.set('name', `name ${nextName}`);
        serve();
      } else if (isName(nextName)) {
        state.lastSettingsName = nextName;
      }
      parts.cues.makeSpinners().catch(() => {});
    };

    // Warm in the background; `ready` goes to the next waiter.
    withTimeout(state.engine.warm(), knobs.warmMs).then(
      ms => {
        state.isWarm = true;
        notices.set('ready', `ready ${ms} voice ${state.settings.profile}`);
        if (!state.everWaited && !state.finished) state.relayTimer = setTimeout(() => finish('relay'), knobs.relayWaitMs);
        serve();
        parts.cues.makeSpinners().catch(() => {});
      },
      () => finish('warm'),
    );

    const silentFrames = Math.ceil(knobs.silentStartMs / knobs.frameMs);
    let framesSeen = 0;
    let anySound = false;
    let micProved = false; // once any recorder has given sound, never reset: S4.1 asks this of the first start only
    let carry = Buffer.alloc(0);
    // A frame with no mic in it (the phone's own mute sends silence, and no mic at all while the
    // phone has left): the player and the reference go on, and the gate is not fed, so the room's
    // level it keeps is not dragged down to nothing.
    const quietFrame = () => {
      if (state.finished) return;
      beat();
      const lineLevel = state.lineLevels.shift() ?? -Infinity;
      meter.add(state.playing ? lineLevel : -100, clock(), silenced());
      parts.show.writeVoices();
      parts.speak.raiseWhenDecided();
      parts.show.writeStatus();
    };
    // Frames reach the gate in order, through the echo canceller while it runs
    // (`clean` is the cleaned frame, `raw` the one the mic gave). A phone's frames
    // pass no canceller: its browser has its own (docs/spec/incantation/03-modules.md). Nor do the
    // PC's page's: the browser that plays the lines cancels them (incantation C28).
    const onFrame = (clean, raw, tag = null, cancelled = false, at = frameAt) => {
      if (state.finished) return;
      if (state.lateFrames > 0) {
        state.lateFrames--;
        return;
      }
      const isSpeech = speech ? speech(clean) : null;
      gate.silenceMs = endWait();
      frameAt = at;
      const events = gate.frame(clean, frameAt, cancelled ? raw : null, isSpeech);
      // Voice 0 is what the canceller left: the PC's echo stack, or the page's browser (docs/spec/incantation/03-modules.md).
      // A mute ends the hang too, so an unmute sends nothing until speech is heard again.
      if (tag === null && parts.show.sendsVoice0() && (state.micFrom === 'page' || cancelled)) parts.phones.voiceOut(pcVoice, 0, clean, speech ? isSpeech : gate.hearing);
      else if (tag === null) pcVoice.voiceHang = 0;
      parts.show.writeVoices();
      for (const e of events) {
        if (e.type === 'turn') {
          e.tag = tag;
          e.to = at;
          e.from = e.to - e.pcm.length / 32;
          e.traces = [traceRecord(e, 'pc')];
          pcHold.offer(e, clock());
        }
        else if (e.type === 'short' || e.type === 'unopened') traceGate(e, 'pc');
        else if (e.type === 'barge') parts.speak.lower();
        else if (e.type === 'stop-over') parts.speak.stopOver();
        else if (e.type === 'cut-over') {
          if (!lostChains.delete(e.chain) && !parts.phones.isNameGated()) parts.cues.armChainCue(e.chain, null);
          endChain(e.chain, null);
        }
      }
      beat();
      // While a line plays the digits are the line's own loudness (brigade/voice/DESIGN.md). The mic's
      // frames count it off. The digits run a little ahead of the speaker, and readers see the file
      // about as much later, so nothing corrects for either.
      const lineLevel = state.lineLevels.shift() ?? -Infinity;
      meter.add(state.playing && !gate.hearing ? lineLevel : gate.level, clock(), silenced());
      parts.speak.raiseWhenDecided();
      parts.show.writeStatus();
    };
    // One frame from the mic that is heard: the recorder's, the PC's page's (`tag` null for both) or a phone's.
    const takeFrame = (frame, tag) => {
      stream?.pump(knobs.frameMs); // the mic's clock paces the player and the reference
      const ref = refFeed.take(frame.length / 2);
      const isPc = tag === null && state.micFrom === 'pc';
      const cancel = isPc && aec.active;
      if (!isPc && state.aecPending === 0 && !gate.hearing && frame.every(b => b === 0)) {
        if (state.lateFrames > 0) state.lateFrames--;
        return void quietFrame();
      }
      // Without a canceller the frame goes straight on, in the same turn of the loop, as before.
      // A long talk is cut at its next lull and sent, so a click made before that lull is read first.
      if (gate.turn && gate.turn.frames.length * knobs.frameMs >= knobs.softTurnMs) parts.channel.pollCommand();
      const at = (state.arrivedAt = clock());
      if (!cancel && state.aecPending === 0) return void onFrame(frame, frame, tag, false, at);
      state.aecPending++;
      state.aecChain = state.aecChain
        .then(() => (cancel ? aec.process(frame, ref) : frame))
        .then(clean => onFrame(clean, frame, tag, cancel, at), () => onFrame(frame, frame, tag, false, at))
        .finally(() => state.aecPending--);
    };
    const feed = (d, tag) => {
      carry = carry.length ? Buffer.concat([carry, d]) : d;
      while (carry.length >= size && !state.finished) {
        const frame = Buffer.from(carry.subarray(0, size));
        carry = carry.subarray(size);
        if (tag === null && state.micFrom === 'pc' && !anySound) {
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
      state.child = made;
      state.childExited = new Promise(r => made.once('exit', r));
      const lost = () => {
        if (state.child === made) finish('recorder');
      };
      made.on('error', lost);
      made.on('exit', lost);
      // An error that ends this program ends the recorder too (GRIM-695). Nothing can wait for it by then, so it is killed.
      const endIt = () => {
        try {
          made.kill('SIGKILL');
        } catch {}
      };
      process.on('exit', endIt);
      made.once('exit', () => process.off('exit', endIt));
      framesSeen = 0;
      anySound = false;
      carry = Buffer.alloc(0);
      made.stdout.on('data', d => {
        if (state.child === made && state.micFrom === 'pc') feed(d, null);
      });
    };
    // Closed while a phone holds the mic, so the PC's mic is not open (docs/spec/incantation/03-modules.md).
    const closeRecorder = () => {
      const [was, exited] = [state.child, state.childExited];
      state.child = null;
      state.childExited = null;
      if (was) void stopRecorder(was, exited, { platform });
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
      if (state.aecPending === 0) ended();
      else state.aecChain = state.aecChain.then(ended);
    };
    let pageGone = () => {};
    // The page as the PC's mic that sends no frame this long is let go.
    const armPageQuiet = () => {
      clearTimeout(state.phoneQuiet);
      state.phoneQuiet = setTimeout(() => pageGone('quiet'), knobs.phoneQuietMs);
    };

    // Each phone's speech detector is its own, as its gate is: a detector keeps state from frame to frame.
    const phoneSpeech = options.phoneSpeech ?? (() => (options.speech !== undefined ? options.speech : own ? null : makeSpeech({ home })));
    // The PC's page takes the PC's mic (incantation C28), only from the recorder, and only while
    // the person allows it. A phone's open mic never stops it (docs/spec/incantation/03-modules.md).
    // Its frames are the owner's own words, as the recorder's are; a mute the person set holds.
    const pageTakes = () => {
      if (state.finished || state.settings.pageMic === false || state.micFrom !== 'pc') return false;
      // Until a recorder has once given sound it may be no mic at all (a remote host): the listener
      // ends there, as before, and no page takes its place (S4.1). A reopened ffmpeg need not prove it again.
      if (!micProved) return false;
      endTurn({ keepFloor: true });
      closeRecorder();
      state.micFrom = 'page';
      carry = Buffer.alloc(0);
      parts.show.writeMic('page');
      armPageQuiet();
      state.phonePipe?.muted(state.userMuted);
      parts.show.writeStatus(true);
      return true;
    };
    // The page left, closed, went still for the quiet time, or the service went (S4.5): the turn heard so
    // far ends as a turn, a line still playing on the page fails, and the recorder holds the mic again.
    // No mute: the page and the recorder are the same computer's mic. On `quiet` alone, tell the service with `d`.
    pageGone = why => {
      if (state.finished || state.micFrom !== 'page') return;
      if (why === 'quiet') state.phonePipe?.dropped(0);
      clearTimeout(state.phoneQuiet);
      endTurn({ keepFloor: true });
      state.phonePipe?.failAll();
      state.micFrom = 'pc';
      carry = Buffer.alloc(0);
      parts.show.writeMic('page-left');
      openRecorder();
      parts.show.writeStatus(true);
    };

    openRecorder();
    const openSource = pickSource({ holder, phone: options.phone === true, given: options.source });
    if (openSource) {
      try {
        state.phonePipe = await openSource({
          home,
          platform,
          handshakeMs: knobs.handshakeMs,
          held: holder !== null,
          on: { open: parts.phones.phoneOpens, retag: parts.phones.phoneRetags, samples: parts.phones.phoneSamples, close: n => parts.phones.phoneCloses(n), room: parts.phones.takePeers, pageTake: pageTakes, pageLeave: () => pageGone(), lost: parts.phones.phonesLost, mismatch: () => parts.show.sayVoices('mismatch') },
        });
      } catch {
        state.phonePipe = null; // no phone this time; the PC's mic works as before
      }
      if (state.finished) state.phonePipe?.close();
    }
    // The pipe's token reaches the holder alone, in its first line (docs/spec/incantation/03-modules.md).
    if (holder && !state.finished) holder.phone(state.phonePipe?.at?.() ?? null);

    state.parentTimer = setInterval(() => {
      if (currentPpid() !== parentPid || !parentAlive(parentPid)) finish('ended');
    }, knobs.parentPollMs);
    armIdle();
    armNoWaiter();
    parts.show.writeStatus(true);
    // The status file is touched on a beat, so a reader can tell a listener that has gone from one that is quiet.
    state.heartbeat = setInterval(() => parts.show.writeStatus(true), knobs.heartbeatMs);
    state.heartbeat.unref?.();
    state.commandTimer = setInterval(() => {
      parts.channel.pollCommand();
      parts.show.pollTyped();
    }, knobs.commandPollMs);
    state.commandTimer.unref?.();
    if (holder) {
      holder.gone.catch(() => finish('stopped'));
      holder.listen(parts.channel.takeAsk);
    }

    return { done, stop: reason => finish(reason ?? 'ended'), port: state.server.address().port };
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
