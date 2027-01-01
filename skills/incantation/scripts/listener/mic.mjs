// This computer's mic: the recorder or the page, the echo canceller, and each frame on its way to the gate.
import { spawn } from 'node:child_process';
import { captureArgs } from '../capture/ffmpeg.mjs';
import { SETTINGS_DEFAULTS } from '../lib.mjs';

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

// `voice` holds what is never replaced, so it may be taken apart; `state` in it may not. `parts` is not full yet when this
// runs: write `parts.<part>.<function>()` where it is used, and never take one out up here.
export function makeMic(voice, parts) {
  const {
    aec, clock, device, finish, gate, knobs, listing, lostChains, meter, phones, platform, recorder, refFeed, size, speech, state, stream, turnJudge, zero,
  } = voice;

  const gates = () => [gate, ...[...phones.values()].map(phone => phone.gate)];
  // A line playing, a sound of ours and a delivery are every gate's to know: voice on any device cuts a line (S8.3).
  const allGates = {
    playback: (count, t) => gates().forEach(g => g.playback(count, t)),
    sound: (on, t) => gates().forEach(g => g.sound(on, t)),
    delivered: t => gates().forEach(g => g.delivered(t)),
  };

  // The end-of-speech wait (GRIM-510 S4): while Smart Turn judges a pause, judgedEndMs, or the person's own wait when
  // that is lower; without it, the person's wait is the whole rule, since nothing else guards a pause mid-sentence.
  const endWait = () => (turnJudge.active ? Math.min(state.settings.endOfSpeechMs, knobs.judgedEndMs) : state.settings.endOfSpeechMs);
  // How long after its last voice a turn that sounds finished goes (GRIM-599). Setup writes the default into every
  // settings file, so a saved default is a wait nobody chose.
  const finishedWait = () => ((state.settings.endOfSpeechMs ?? SETTINGS_DEFAULTS.endOfSpeechMs) === SETTINGS_DEFAULTS.endOfSpeechMs ? knobs.finishedWaitMs : state.settings.endOfSpeechMs);
  const anyHearing = () => gate.hearing || parts.phones.phonesHearing();
  let frameAt = -Infinity; // when the last of this computer's frames that its gate has read came in

  // What every frame does, whichever mic it came from.
  const beat = () => {
    parts.hear.tickHolds();
    parts.joined.tickRoom();
    parts.cues.checkCue();
    parts.deliver.checkProgress();
  };

  const silentFrames = Math.ceil(knobs.silentStartMs / knobs.frameMs);
  let framesSeen = 0;
  let anySound = false;
  let micProved = false; // once any recorder has given sound, never reset: S4.1 asks this of the first start only
  let carry = Buffer.alloc(0);
  // No more comes of a talk that the gate cut for length.
  const endTalk = chain => {
    if (!lostChains.delete(chain) && !parts.phones.isNameGated()) parts.cues.armChainCue(chain, null);
    parts.deliver.endChain(chain, null);
  };
  // The loudness the digits show, for the same one that the state word names (brigade/voice/DESIGN.md): whoever is heard, else
  // the line that plays, else this computer's mic at `own`. Its mute takes that mic alone out of it (GRIM-878). The mic's
  // frames count the line off. The digits run a little ahead of the speaker, and readers see the file about as much later, so
  // nothing corrects for either.
  const loudness = own => {
    const line = state.lineLevels.shift() ?? -Infinity;
    const phone = parts.phones.loudest();
    const mic = parts.mutes.silenced() ? -Infinity : own;
    if (parts.phones.phonesHearing()) return gate.hearing ? Math.max(phone, mic) : phone;
    return state.playing && (!gate.hearing || parts.mutes.silenced()) ? line : mic;
  };
  // A frame of pure silence from the page. This computer's own mute does not make one: the page goes on sending
  // sound. The player and the reference go on, and the gate is not fed, so the room's level it keeps is not dragged down to nothing.
  const quietFrame = () => {
    if (state.finished) return;
    const over = gate.cutOver(clock());
    if (over !== null) endTalk(over);
    beat();
    meter.add(loudness(-Infinity), clock());
    parts.show.writeVoices();
    parts.speak.raiseWhenDecided();
    parts.show.writeStatus();
  };
  // Frames reach the gate in order, through the echo canceller while it runs
  // (`clean` is the cleaned frame, `raw` the one the mic gave). The PC's page's
  // frames pass no canceller here: the browser that plays the lines cancels them (incantation C28).
  // A phone's frames never come here: phones.mjs reads them with the phone's own gate.
  const onFrame = (clean, raw, tag = null, cancelled = false, at = frameAt) => {
    if (state.finished) return;
    // Only the mic's own frames can be late: the silence that ends a turn (`zero`) is not one of them.
    if (state.lateFrames > 0 && raw !== zero) {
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
        e.traces = [parts.hear.traceRecord(e, 'pc')];
        parts.hear.offer(parts.hear.pcHold, e);
      }
      else if (e.type === 'short' || e.type === 'unopened') parts.hear.traceGate(e, 'pc');
      else if (e.type === 'barge') parts.speak.lower();
      else if (e.type === 'stop-over') parts.speak.stopOver();
      else if (e.type === 'cut-over') {
        endTalk(e.chain);
      }
    }
    beat();
    meter.add(loudness(gate.level), clock());
    parts.speak.raiseWhenDecided();
    parts.show.writeStatus();
  };
  // One frame from the mic that is heard: the recorder's or the PC's page's, both with `tag` null.
  const takeFrame = (frame, tag) => {
    stream?.pump(knobs.frameMs); // the mic's clock paces the player and the reference
    const ref = refFeed.take(frame.length / 2);
    const isPc = tag === null && state.micFrom === 'pc';
    const cancel = isPc && aec.active;
    if (!isPc && state.aecPending === 0 && !gate.hearing && frame.every(b => b === 0)) {
      if (state.lateFrames > 0) state.lateFrames--;
      return void quietFrame();
    }
    // A long talk is cut at its next lull and sent, so a click made before that lull is read first.
    if (gate.turn && gate.turn.frames.length * knobs.frameMs >= knobs.softTurnMs) parts.channel.pollCommand();
    const at = (state.arrivedAt = clock());
    state.arrivals.push(at);
    while (at - state.arrivals[0] > knobs.commandFreshMs) state.arrivals.shift();
    // Without a canceller the frame goes straight on, in the same turn of the loop.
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
  // Closed while the PC's page holds the mic, so only one of the two is open (incantation C28).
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
  // The page as the PC's mic that sends no frame this long is let go.
  const armPageQuiet = () => {
    clearTimeout(state.phoneQuiet);
    state.phoneQuiet = setTimeout(() => pageGone('quiet'), knobs.phoneQuietMs);
  };

  // The PC's page takes the PC's mic (incantation C28), only from the recorder. A phone's open mic never stops it (docs/spec/incantation/03-modules.md).
  // Its frames are the owner's own words, as the recorder's are; a mute the person set holds.
  const pageTakes = () => {
    if (state.finished || state.micFrom !== 'pc') return false;
    // Until a recorder has once given sound it may be no mic at all (a remote host): the listener
    // ends there, and no page takes its place (S4.1). A reopened ffmpeg need not prove it again.
    if (!micProved) return false;
    parts.channel.pollCommand(); // reads a waiting click first, since the person made it before the mic changes hands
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
  const pageGone = why => {
    if (state.finished || state.micFrom !== 'page') return;
    if (why === 'quiet') state.phonePipe?.dropped(0);
    clearTimeout(state.phoneQuiet);
    parts.channel.pollCommand(); // as in pageTakes
    endTurn({ keepFloor: true });
    state.phonePipe?.failAll();
    state.micFrom = 'pc';
    carry = Buffer.alloc(0);
    parts.show.writeMic('page-left');
    openRecorder();
    parts.show.writeStatus(true);
  };

  return { gates, allGates, endWait, finishedWait, anyHearing, beat, onFrame, feed, openRecorder, armPageQuiet, pageTakes, pageGone };
}
