// The always-on listener (docs/spec/incantation/03-modules.md, and its amendments). Node built-ins only.
//
//   node listen.mjs start   holds the mic open until its session ends or it is stopped
//   node listen.mjs start pipe   the same, held by the program that ran it: that program alone hears and speaks, over the listener's own input and output (holder.mjs)
//   node listen.mjs start pipe phone   the same, and the phone pipe opens, its token given to the holder alone (docs/spec/incantation/03-modules.md)
//   node listen.mjs start press   the same, started by a press through press.mjs: it follows the chat's process, and hands nothing over until `release`
//   node listen.mjs release    the chat has read the skill: hands over what was held since the press
//   node listen.mjs wait    prints what was heard, once a turn is waiting
//   node listen.mjs wait chat   the same, but never what another chat's listener heard
//   node listen.mjs stop    stops the running listener, through its own channel
//   node listen.mjs stop chat   the same, but never one that another chat started
//   node listen.mjs mute    the person's mic mute (T11); unmute undoes it
//   node listen.mjs working the session is acting now: the status word shows working until the session's next line is spoken or a turn is heard
//   node listen.mjs work-on the same, said by the mod for the session: answers working, or held with words waiting, or waiting after a question
//   node listen.mjs mute-voice | unmute-voice   incantation's own voice, apart from the mic: while muted a say counts as played and makes no audio
//   node listen.mjs dip-off | dip-on    does other sound go down while a line plays? Kept in the settings; needs no running listener
//   node listen.mjs idle    returns once no reply is playing and no turn is being heard (T12)
//   node listen.mjs status  prints listening, hearing, thinking, working, speaking or muted
//   node listen.mjs say <8 hex>  speaks the text in observe/say-<8 hex>.txt, in the person's voice (T18)
//   node listen.mjs ask <8 hex>  the same, for a line that asks for a yes: with another chat in the voice room, the listener keeps whose yes counts (room.mjs)
//   node listen.mjs pass [name]    hands the last turn delivered to that joined chat: passed, held, refused, or which with several in and no name
//   node listen.mjs remove [name]  takes that joined chat out: out, nobody, or which
//
// It reaches the engine only through the seam: synthesize() for each reply,
// which it plays itself through a player it owns (so it knows when a reply
// starts and ends, and can kill it), and transcribe() for each turn, in
// memory, on 127.0.0.1. The mic is never muted by the session: only the person
// mutes it, by voice or through the channel (T11). It writes no heard audio.
// It writes heard text to the turn trace only, run/trace.jsonl and the one it
// rolled over from, and only while Debug mode is on; never what this computer's mic hears while muted. Its status file holds one fixed word. The
// lines it speaks itself, but for progress lines, are kept in run/spoken for the
// band, the newest 20, until the listener ends. Every line it prints is fixed
// text, or the heard text a waiter asked for.

import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { lstatSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { fallbackName, listDevices, pickDevice, resolveRecorder } from './capture/ffmpeg.mjs';
import { isEngine, loadEngine } from './engines/index.mjs';
import { Gate, HeardQueue, Joiner, KNOBS, frameBytes } from './gate.mjs';
import { DEFAULT_NAME, checkFile, deviceDigest, hiddenPath, isName, joinedPath, levelsPath, observeDir, speakersPath, readKey, readSettings, readText, removeIfPossible, runDir, ensureState, statusPath, typedPath, voicePath, writeDip, writeWhole } from './lib.mjs';
import { makeDip } from './dip.mjs';
import { openHolder } from './holder.mjs';
import { makeAskTurn } from './listener/ask-turn.mjs';
import { makeChannel } from './listener/channel.mjs';
import { makeCues } from './listener/cues.mjs';
import { SAID_EARLY, makeDeliver } from './listener/deliver.mjs';
import { makeHear } from './listener/hear.mjs';
import { makeLanguages } from './listener/languages.mjs';
import { makeJoined } from './listener/joined.mjs';
import { makeMic, openWith, stopRecorder } from './listener/mic.mjs';
import { makeMutes } from './listener/mutes.mjs';
import { makePhones } from './listener/phones.mjs';
import { makeShow } from './listener/show.mjs';
import { makeLane, makeSpeak } from './listener/speak.mjs';
import { makeState } from './listener/state.mjs';
import { METER, Meter } from './meter.mjs';
import { findPlayer, makePlayer } from './player.mjs';
import { RefFeed, makeAec } from './echo.mjs';
import { makeTrace, traceHasWords } from './trace.mjs';
import { makeOutput, makeSpeech } from './stream.mjs';
import { APPS, NO_NAME_NEEDED, Room } from './room.mjs';
import { micPath, openPhonePipe, phonePath, voicesPath } from './phone.mjs';
import { makeTurnJudge } from './turn.mjs';
export { stopRecorder, openWith } from './listener/mic.mjs';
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

// While a listener starts, its place is taken by this file, made in one step, so of two starts at one moment the later
// opens no mic (incantation C201). One left by a start that was killed is taken over.
const CLAIM_MS = 60_000;
const claimFile = home => join(runDir(home), 'claim');
const isRunning = pid => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
};
export function claimStart(home, isAlive = isRunning) {
  const path = claimFile(home);
  for (let tries = 0; tries < 2; tries++) {
    try {
      writeFileSync(path, String(process.pid), { flag: 'wx', mode: 0o600 });
      return true;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
    try {
      const pid = Number(readFileSync(path, 'utf8'));
      const age = Date.now() - statSync(path).mtimeMs;
      // An empty one is being written now.
      if (age < CLAIM_MS && (pid === 0 || isAlive(pid))) return false;
      rmSync(path, { force: true });
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  }
  return false;
}

/** Frees the place of a start that was ended from outside. */
export function dropClaim(home, pid) {
  try {
    if (Number(readFileSync(claimFile(home), 'utf8')) === pid) removeIfPossible(claimFile(home));
  } catch {
    // none there
  }
}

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

// One exchange on the channel: sends `<command> <token>`, with a joined chat's name behind it, and resolves the reply
// (until the listener closes the connection), or null when nothing answers.
export function ask(channel, command, timeoutMs = 0, name = '') {
  return new Promise(resolve => {
    if (!channel) return resolve(null);
    const socket = connect({ host: '127.0.0.1', port: channel.port });
    let out = '';
    let timer = null;
    if (timeoutMs) timer = setTimeout(() => socket.destroy(), timeoutMs);
    socket.setEncoding('utf8');
    socket.on('connect', () => socket.write(`${command} ${channel.token}${name && ` ${name}`}\n`));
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
    '|ready \\d{1,6} voice [A-Za-z0-9_-]{1,64}',
    '|mic-fallback "[^"\\\\\\n]{1,64}"',
    '|dropped \\d{1,4}',
    "|name [\\p{L}][\\p{L}\\p{M} '-]{0,23}",
    `|room: group(?: proactive)?|room talk|${NO_NAME_NEEDED}`,
    // With a chat in the voice room (room.mjs).
    `|background (?:the owner|[\\p{L}\\p{N} -]{1,32}, on a phone|${ONE_NAME})(?:, to ${ONE_NAME}| said): ${QUOTED}`,
    '|background left out \\d{1,5}',
    `|${SAID_EARLY}`,
    `|answers your question|(?:not here:|left the room:) ${ONE_NAME}`,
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

// The pipe a phone or the PC's page is heard through, on every OS (incantation C28). A listener
// another app holds (Codex, Antigravity) opens it too (docs/spec/incantation/03-modules.md): its token goes to the holder
// alone, and each delivery to the holder carries its speaker's tag, so what a phone's speaker says never comes under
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
  // Started by a press (incantation C201): held until the chat has read the skill.
  const isPressed = options.press === true;
  state.isHolding = isPressed;
  let hasClaim = false;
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

    // One listener at a time.
    hasClaim = claimStart(home);
    if (!hasClaim) stop('busy');
    const live = readChannel(home);
    if (live && (await whileHeld(ask(live, 'ping', 1000))) === 'alive\n') stop('busy');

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
    const queue = new HeardQueue(gateKnobs);
    const joiner = new Joiner(gateKnobs);
    // The voice room (GRIM-622): its rules. Its link and the turns that wait to be placed are in `state`.
    const room = new Room({ knobs, name: () => state.settings.name ?? DEFAULT_NAME });
    const notices = new Map();
    const token = randomBytes(32);
    const parentPid = options.parentPid ?? process.ppid;
    const currentPpid = options.ppid ?? (isPressed ? () => parentPid : () => process.ppid);
    const parentAlive = options.parentAlive ?? isRunning;
    const startedAt = Date.now();
    const endedChains = new Set(); // cut turns whose continuation did not come
    // Each chat's cue clips, in its own voice.
    const cues = { room: { clips: [], keys: [], last: -1 } }; // and each joined chat's, by its key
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
    const phones = new Map(); // n -> { n, tag, gate, hold, speech, carry, quiet }
    const leftHolds = new Set(); // the holds of phones that left with a turn still in them
    // Other sound goes down while a line plays (incantation C24).
    const dip = options.dip ?? (own ? null : makeDip({ home, platform, dB: knobs.dipDb }));
    const lanes = { room: makeLane(), own: makeLane() }; // and each joined chat's, by its key
    const idlers = new Set(); // connections waiting for no reply to be playing (T12)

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
      state.asking?.stop();
      state.asking = null;
      parts.show.clearShown();
      if (state.wroteLevels) removeIfPossible(levelsPath(home));
      if (state.wroteSpeakers) removeIfPossible(speakersPath(home));
      if (state.lastJoined) removeIfPossible(joinedPath(home));
      for (const link of state.links.values()) link.end({ type: 'out', why: 'ended' });
      const lost = queue.dropped + queue.items.length + state.incoming.length + (joiner.hold ? 1 : 0);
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
        state.waiter.end(reason === 'stopped' ? 'stopped\n' : `listener error ${reason}\n${lost > 0 ? `dropped ${lost}\n` : ''}`);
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

    // The cut chains whose last cut part was lost or was only noise: nothing to cue.
    const lostChains = new Set();
    // The cut chains whose earlier chunk(s) directly addressed the familiar name (incantation C56).
    const chainNamed = new Set();

    // --- the parts ---
    // What every file of the listener may use and nobody replaces. What is replaced is in `state`.
    // A function that is set or declared further down is reached when it is called.
    const voice = {
      aec, chainNamed, clock, cues, debugOn, device, dip, endedChains, finish: (...given) => finish(...given), gate, isPressed, gateKnobs, holder, home, idlers, joiner,
      knobs, lanes, leftHolds, listing, loopback, lostChains, meter, micNotice, notices, ownProfile, phoneSpeech: (...given) => phoneSpeech(...given),
      phones, platform, queue, rawPlayer, recorder, refFeed, reloadSettings: (...given) => reloadSettings(...given), room, size, speech, startedAt, state,
      stream, tailMs, token, trace, turnJudge, zero,
    };
    const parts = {};
    parts.askTurn = makeAskTurn(voice, parts);
    parts.channel = makeChannel(voice, parts);
    parts.cues = makeCues(voice, parts);
    parts.deliver = makeDeliver(voice, parts);
    parts.hear = makeHear(voice, parts);
    parts.joined = makeJoined(voice, parts);
    parts.languages = makeLanguages(voice, parts);
    parts.mic = makeMic(voice, parts);
    parts.mutes = makeMutes(voice, parts);
    parts.phones = makePhones(voice, parts);
    parts.show = makeShow(voice, parts);
    parts.speak = makeSpeak(voice, parts);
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
    rmSync(hiddenPath(home), { force: true }); // a new voice shows the band in every chat
    rmSync(micPath(home), { force: true });
    rmSync(phonePath(home), { force: true }); // and its pipe's token, which opens nothing now
    writeWhole(listenFile(home), JSON.stringify({ port: state.server.address().port, token: token.toString('hex'), pid: process.pid, chat: options.chat }));
    removeIfPossible(claimFile(home));
    hasClaim = false;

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
      for (const g of parts.mic.gates()) g.nearMiss = debugOn();
      const nextName = state.settings.name ?? DEFAULT_NAME;
      if (!holder && nextName !== state.lastSettingsName && isName(nextName)) {
        state.lastSettingsName = nextName;
        notices.set('name', `name ${nextName}`);
        parts.deliver.serve();
      } else if (isName(nextName)) {
        state.lastSettingsName = nextName;
      }
      parts.cues.makeSpinners().catch(() => {});
    };

    // Warm in the background; `ready` goes to the next waiter. The picked voice of Pocket TTS's English loads beside Phonon,
    // and `ready` waits for it, so the greeting is in it (GRIM-841). What is heard meanwhile goes to the chat all the same.
    const warmed = withTimeout(state.engine.warm(), knobs.warmMs);
    const ownVoice = Promise.resolve(state.engine.loadEnglish?.()).catch(() => false);
    const ownVoiceInTime = warmed.then(() => {
      state.isWarm = true;
      return withTimeout(ownVoice, knobs.ownVoiceMs).then(() => true, () => false);
    });
    state.voiceSettled = ownVoiceInTime.catch(() => {});
    Promise.all([warmed, ownVoiceInTime]).then(
      ([ms, isInTime]) => {
        if (state.finished) return;
        state.isReady = true;
        parts.show.writeSpeakers();
        notices.set('ready', `ready ${ms} voice ${state.engine.ownVoice?.() ?? state.settings.profile}`);
        if (!state.everWaited) state.relayTimer = setTimeout(() => finish('relay'), knobs.relayWaitMs);
        parts.deliver.serve();
        parts.cues.makeSpinners().catch(() => {});
        parts.askTurn.prepare();
        if (isInTime) return;
        // It speaks from when it has loaded, so the short words are made again in it.
        void ownVoice.then(isUp => {
          if (isUp && !state.finished) parts.cues.makeSpinners().then(() => parts.askTurn.remakeOwn()).catch(() => {});
        });
      },
      () => finish('warm'),
    );

    // Each phone's speech detector is its own, as its gate is: a detector keeps state from frame to frame.
    const phoneSpeech = options.phoneSpeech ?? (() => (options.speech !== undefined ? options.speech : own ? null : makeSpeech({ home })));

    parts.mic.openRecorder();
    const openSource = pickSource({ holder, phone: options.phone === true, given: options.source });
    if (openSource) {
      try {
        state.phonePipe = await openSource({
          home,
          platform,
          handshakeMs: knobs.handshakeMs,
          held: holder !== null,
          on: { open: parts.phones.phoneOpens, retag: parts.phones.phoneRetags, samples: parts.phones.phoneSamples, close: n => parts.phones.phoneCloses(n), room: parts.phones.takePeers, pageTake: parts.mic.pageTakes, pageLeave: () => parts.mic.pageGone(), lost: parts.phones.phonesLost, mismatch: () => parts.show.sayVoices('mismatch') },
        });
      } catch {
        state.phonePipe = null; // no phone this time; the PC's mic works as before
      }
      if (state.finished) state.phonePipe?.close();
    }
    // The pipe's token reaches the holder alone, in its first line (docs/spec/incantation/03-modules.md).
    if (holder && !state.finished) holder.phone(state.phonePipe?.at?.() ?? null);

    state.parentTimer = setInterval(() => {
      if (currentPpid() !== parentPid || !parentAlive(parentPid)) return void finish('ended');
      if (isPressed) parts.deliver.countUnwaited();
    }, knobs.parentPollMs);
    parts.deliver.armIdle();
    parts.deliver.armNoWaiter();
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
    if (hasClaim) removeIfPossible(claimFile(home));
    await holder?.end(reason); // when it never got as far as a `finish` of its own
    throw { reason };
  }
}

/** What the command line's `start` asks for: held over standard input and output, and with the phone pipe (docs/spec/incantation/03-modules.md). */
export const startOf = argv => {
  const isHeld = argv[3] === 'pipe';
  return { isHeld, phone: isHeld && argv[4] === 'phone', isPressed: argv[3] === 'press' };
};

/** The process of the Claude Code chat that runs this, which Claude Code names in every command of the chat and of its mod. */
const chatPid = () => {
  const pid = Number(process.env.CLAUDE_PID);
  return Number.isInteger(pid) && pid > 1 ? pid : undefined;
};
/** The chat that a new listener belongs to. One that a program holds is no chat's of Claude Code. */
export const chatOf = isHeld => (isHeld ? null : chatPid());
/** Whether a listener is known to be another chat's than `chat`, or an app's, whose `chat` is null. With either unknown it is not: a stop then closes the mic. */
const isOfAnother = (channel, chat) => chat !== undefined && channel?.chat !== undefined && channel.chat !== chat;

/** The exit code of a listener that a press started and that did not get as far as listening: its output goes nowhere. */
export const PRESS_CODE = 20;

async function main(argv, home = homedir()) {
  const say = text => process.stdout.write(`${text}\n`);
  const command = argv[2];
  if (command === 'start') {
    // With `pipe`, standard output holds the holder's lines and nothing else.
    const asked = startOf(argv);
    const pipe = asked.isHeld ? { input: process.stdin, output: process.stdout } : null;
    const chat = chatOf(asked.isHeld);
    if (asked.isPressed && chat === undefined) return PRESS_CODE + REASONS.indexOf('session');
    let listener;
    try {
      listener = await startListener({ home, pipe, phone: asked.phone, chat, ...(asked.isPressed && { press: true, parentPid: chat }) }); // a pressed one is no child of its chat's
    } catch (e) {
      if (asked.isPressed) return PRESS_CODE + Math.max(REASONS.indexOf(e?.reason), 0);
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
    const look = () => {
      const found = readChannel(home);
      return argv[3] === 'chat' && isOfAnother(found, chatPid()) ? null : found;
    };
    let channel = look();
    for (let i = 0; !channel && i < 30; i++) {
      await new Promise(r => setTimeout(r, 100));
      channel = look();
    }
    const out = waitLines((await ask(channel, 'wait')) ?? '');
    if (!out) return say('listener error ended'), 1;
    process.stdout.write(out);
    return /^listener error /m.test(out) ? 1 : 0;
  }
  if (command === 'stop') {
    const channel = readChannel(home);
    if (argv[3] === 'chat' && isOfAnother(channel, chatPid())) return say("listener: another chat's"), 0;
    const out = await ask(channel, 'stop', 5000);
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
  const ONE = { mute: ['mic-muted'], unmute: ['mic-unmuted'], idle: ['idle', 'idle-timeout'], release: ['released'], status: ['listening', 'hearing', 'thinking', 'working', 'speaking', 'muted'] };
  if (Object.hasOwn(ONE, command)) {
    const out = ((await ask(readChannel(home), command, KNOBS.idleWaitMs + 2000)) ?? '').trim();
    return say(ONE[command].includes(out) ? out : 'listener: not running'), 0;
  }
  // `working` and the voice mute are newer than the first listener build. A listener
  // started before them closes the connection on the command; the client then says a
  // restart is needed, not that nothing is running (S5.1).
  const NEWER = { pass: ['passed', 'held', 'refused', 'which'], remove: ['out', 'nobody', 'which'], working: ['working', 'waiting'], 'work-on': ['working', 'held', 'waiting'], 'mute-voice': ['voice-muted'], 'unmute-voice': ['voice-unmuted'] };
  if (Object.hasOwn(NEWER, command)) {
    const channel = readChannel(home);
    const name = command === 'pass' || command === 'remove' ? argv[3] : undefined;
    if (name !== undefined && !isName(name)) return say(`usage: listen.mjs ${command} [name]\nNEXT: Name the chat as its \`in the room:\` line does.`), 2;
    const out = ((await ask(channel, command, 5000, name)) ?? '').trim();
    if (out === 'which') return say(`${out}\nNEXT: Several chats are in the room, so name one: listen.mjs ${command} <name>, as its \`in the room:\` line has it.`), 0;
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
  say('usage: listen.mjs start [pipe [phone] | press] | release | wait [chat] | stop [chat] | mute | unmute | mute-voice | unmute-voice | dip-off | dip-on | working | work-on | idle | status | say <8 hex> | ask <8 hex> | pass [name] | remove [name]\nNEXT: Run one of these commands.');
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
