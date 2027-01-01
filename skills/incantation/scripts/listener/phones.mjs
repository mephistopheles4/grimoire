// Every phone's mic, beside the computer's (docs/spec/incantation/03-modules.md): a phone that opens, sends sound, changes its
// tag, goes quiet or closes. `phone.mjs` is the protocol of the pipe that they come through.
// Number 0 on the pipe is the PC itself: its page's sound is handed on to the PC's mic, and its own voice goes out here too.
import { Gate } from '../gate.mjs';
import { TAG } from '../phone.mjs';

// `voice` holds what is never replaced, so it may be taken apart; `state` in it may not. `parts` is not full yet when this
// runs: write `parts.<part>.<function>()` where it is used, and never take one out up here.
export function makePhones(voice, parts) {
  const { chainNamed, clock, debugOn, gateKnobs, knobs, leftHolds, lostChains, phoneSpeech, phones, size, state, stream, zero } = voice;

  // The joined phones of other people than the computer's, as the service counts them ('u' frame, incantation C56). Until it
  // has said, any open phone may be another person's.
  let roomPeers = null;
  const isGroupRoom = () => (roomPeers ?? phones.size) > 0;
  const isNameGated = () => isGroupRoom() && state.settings.nameGatedCues !== false;
  const phonesHearing = () => [...phones.values()].some(phone => phone.gate.hearing);

  // The loudest sound of the phones that are heard, since the last call. Their frames come in bursts, so a phone with no new
  // frame keeps its last level.
  const loudest = () => {
    const heard = [...phones.values()].filter(phone => phone.gate.hearing).map(phone => phone.peak);
    for (const phone of phones.values()) phone.peak = phone.gate.level;
    return Math.max(...heard); // -Infinity with none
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
    if (!state.phonePipe?.isJoined()) return;
    state.phonePipe.voice(n, frame);
    if (n !== 0 && state.micFrom === 'pc') stream?.voice?.(n, frame);
  };

  // Each gate counts its own chains: a phone's are kept apart from the PC's, from each other's and, as a number can
  // be used again, from those of the phone that had it before.
  const chainOf = (phone, chain) => `${phone.n}.${phone.opening}.${chain}`;
  // No more comes of a talk that the gate cut for length.
  const endTalk = (phone, given) => {
    const chain = chainOf(phone, given);
    if (!lostChains.delete(chain) && !isNameGated()) parts.cues.armChainCue(chain, phone);
    parts.deliver.endChain(chain, phone);
  };

  // One frame of a phone's: its own gate, no canceller (its browser has its own, S8.4), and it paces nothing.
  const onPhoneFrame = (phone, frame) => {
    if (state.finished) return;
    // The phone's own mute sends silence: the gate is not fed it, so the room's level it keeps is not dragged down.
    // Sound from before the mute must not start a turn after it (GRIM-231).
    if (!phone.gate.hearing && frame.every(b => b === 0)) {
      phone.gate.roll = [];
      phone.voiceHang = 0;
      const over = phone.gate.cutOver(clock());
      if (over !== null) endTalk(phone, over);
      return void parts.hear.liftTwice();
    }
    const isSpeech = phone.speech ? phone.speech(frame) : null;
    phone.gate.silenceMs = parts.mic.endWait();
    const events = phone.gate.frame(frame, clock(), null, isSpeech);
    phone.peak = Math.max(phone.peak, phone.gate.level);
    const isSounded = phone.speech ? isSpeech : phone.gate.hearing;
    if (isSounded) parts.hear.noteSound(phone);
    voiceOut(phone, phone.n, frame, isSounded);
    for (const e of events) {
      if (e.type === 'cut-over') {
        endTalk(phone, e.chain);
        continue;
      }
      if (e.chain !== undefined) e.chain = chainOf(phone, e.chain);
      if (e.type === 'turn') {
        e.tag = phone.tag;
        e.phone = phone;
        e.to = clock();
        e.from = e.to - e.pcm.length / 32;
        e.traces = [parts.hear.traceRecord(e, `phone ${phone.n}`)];
        parts.hear.offer(phone.hold, e);
      } else if (e.type === 'short' || e.type === 'unopened') parts.hear.traceGate(e, `phone ${phone.n}`);
      else if (e.type === 'barge') parts.speak.lower(true);
      else if (e.type === 'stop-over') parts.speak.stopOver(true);
    }
    parts.mic.beat();
    parts.show.writeSpeakers();
    parts.hear.liftTwice();
    parts.speak.raiseWhenDecided();
  };
  const armPhoneQuiet = phone => {
    clearTimeout(phone.quiet);
    phone.quiet = setTimeout(() => phoneCloses(phone.n, 'quiet'), knobs.phoneQuietMs);
  };
  let openings = 0; // the phones opened so far
  // A phone opened its mic (S8.2's `o`): its own gate and speech detector, beside the PC's mic and every other phone's.
  const phoneOpens = (n, tag) => {
    if (state.finished || !TAG.test(tag) || phones.has(n) || phones.size >= knobs.maxPhoneMics) return;
    const phone = { n, opening: ++openings, tag, gate: new Gate({ silenceMs: state.settings.endOfSpeechMs, knobs: gateKnobs, playing: state.playing, t: clock() }), hold: null, speech: phoneSpeech(), peak: -Infinity, carry: Buffer.alloc(0), quiet: null };
    phone.hold = parts.hear.makeHold(phone);
    phone.gate.nearMiss = debugOn();
    phones.set(n, phone);
    armPhoneQuiet(phone);
    parts.askTurn.prepare();
    parts.deliver.armIdle();
    parts.show.writeStatus(true);
  };
  // A phone's name changed (S9.1): a turn open or held now goes under the old tag, and its next words under the new one.
  const phoneRetags = (n, tag) => {
    const phone = phones.get(n);
    if (state.finished || !phone || !TAG.test(tag) || tag === phone.tag) return;
    // The silence that ends the turn is not the room: the gate keeps the level it had.
    parts.mutes.endOpenTurn(phone.gate, () => onPhoneFrame(phone, zero));
    phone.gate.roll = []; // the quiet it leaves was heard under the old tag (GRIM-231)
    phone.hold.flush();
    phone.tag = tag;
  };
  const phoneSamples = (n, body) => {
    if (state.finished) return;
    if (n === 0) {
      if (state.micFrom !== 'page') return;
      parts.mic.armPageQuiet();
      return void parts.mic.feed(body, null);
    }
    const phone = phones.get(n);
    if (!phone) return;
    armPhoneQuiet(phone);
    phone.carry = phone.carry.length ? Buffer.concat([phone.carry, body]) : body;
    while (phone.carry.length >= size && !state.finished && phones.get(n) === phone) {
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
    // The parts of a long talk that were heard go to the chat: no more of it comes.
    const cut = phone.gate.turn?.continued ? phone.gate.turn.chain : phone.gate.endCut();
    if (cut !== null) parts.deliver.endChain(chainOf(phone, cut), phone);
    if (why === 'quiet') state.phonePipe?.dropped(n);
    parts.hear.liftTwice();
    parts.deliver.armIdle();
    parts.show.writeStatus(true);
  };
  // The pipe to the service went: every phone goes with it, and the page.
  const phonesLost = () => {
    roomPeers = null;
    for (const n of [...phones.keys()]) phoneCloses(n);
    parts.mic.pageGone();
  };
  const takePeers = peers => {
    roomPeers = peers;
    parts.askTurn.prepare();
  };

  return { isGroupRoom, isNameGated, phonesHearing, loudest, voiceOut, phoneOpens, phoneRetags, phoneSamples, phoneCloses, phonesLost, takePeers };
}
