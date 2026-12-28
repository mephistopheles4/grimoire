// What the listener shows, through files in its run folder that the band, the page and other sessions read: the state word, the
// levels, who is heard, who is in the room, the lines said, whether its voice is muted, whose mic it hears and how the voices
// stand (docs/spec/incantation/03-modules.md). It also takes the mod's mark that the person sent a message.
import { lstatSync, rmSync } from 'node:fs';
import { DEFAULT_NAME, joinedPath, levelsPath, speakersPath, spokenPath, statusPath, typedPath, voicePath, writeWhole } from '../lib.mjs';
import { Speakers, levelsLine } from '../meter.mjs';
import { micPath, voicesPath } from '../phone.mjs';

const SHOWN_MAX = 20; // lines said that the band can still show

// `voice` holds what is never replaced, so it may be taken apart; `state` in it may not. `parts` is not full yet when this
// runs: write `parts.<part>.<function>()` where it is used, and never take one out up here.
export function makeShow(voice, parts) {
  const { aec, clock, gate, holder, home, meter, phones, room, state, stream } = voice;

  const voiceWords = new Set(); // the words in run/voices that stay once said (S8.7.2)

  // The one word on screen (T9): muted, hearing, speaking, working, thinking or listening.
  const stateWord = () => (parts.mutes.silenced() ? 'muted' : roomWord());
  // The word without this computer's mute, which is its own: joined devices show it while this computer is muted (incantation C55).
  const roomWord = () => ((parts.mutes.silenced() ? parts.phones.phonesHearing() : parts.mic.anyHearing()) ? 'hearing' : state.playing > 0 ? 'speaking' : parts.deliver.isWorking() ? 'working' : Date.now() < state.thinkingUntil ? 'thinking' : 'listening');
  const writeStatus = (force = false) => {
    const word = stateWord();
    writeLevels(force);
    if (!force && word === state.lastState) return;
    state.lastState = word;
    try {
      writeWhole(voicePath(home), state.voiceMuted ? 'muted\n' : 'on\n');
    } catch {
      // A convenience, like the status word.
    }
    try {
      writeWhole(statusPath(home), `${word}\n`);
    } catch {
      // The status line is a convenience: a file that will not write never stops the listener.
    }
  };
  let lastLevels = '';
  // Who is heard now, for the chips beside the creature (incantation C55): this computer's mic as `''` and each phone by its tag.
  // `starting` stands there until the voice is ready, for the installed app's page (incantation C173).
  const speakers = new Speakers();
  let lastSpeakers = null;
  function writeSpeakers(force = false) {
    const now = clock();
    const heard = [...(gate.hearing ? [''] : []), ...[...phones.values()].filter(phone => phone.gate.hearing).map(phone => phone.tag)];
    // A muted mic is heard by no one, so it is not named.
    const tags = speakers.note(heard, now).filter(tag => tag !== '' || !parts.mutes.silenced());
    const shown = { tags, ...(!state.isReady && { starting: true }), ...(parts.mutes.silenced() && { room: roomWord() }) };
    const body = JSON.stringify(shown);
    if (!force && body === lastSpeakers) return;
    lastSpeakers = body;
    try {
      writeWhole(speakersPath(home), `${JSON.stringify({ stamp: Date.now(), ...shown })}\n`);
      state.wroteSpeakers = true;
    } catch {
      // A convenience, like the status word.
    }
  }
  function writeJoined(force = false) {
    const chats = [...[...room.joined.values()].map(({ key, id, name, app, owes }) => ({ chat: id, name, app, is: room.isBusy(key) ? 'busy' : owes !== null ? 'answering' : null })), ...state.goneChats];
    const shown = chats.length ? { chats } : null;
    const body = shown && JSON.stringify(shown);
    if (body === state.lastJoined && !(force && shown)) return;
    try {
      if (shown) writeWhole(joinedPath(home), `${JSON.stringify({ stamp: Date.now(), ...shown })}\n`);
      else rmSync(joinedPath(home), { force: true });
      state.lastJoined = body;
    } catch {
      // Tried again on the next beat.
    }
  }
  // The loudness for the band and the page (T16, and brigade/voice/DESIGN.md): the stamp, the word and 24 digits, written when
  // the digits or the word change, and on the heartbeat so a reader can tell a gone listener.
  function writeLevels(force = false) {
    writeSpeakers(force);
    writeJoined(force);
    const body = `${stateWord()} ${meter.digits}`;
    if (!force && body === lastLevels) return;
    lastLevels = body;
    try {
      writeWhole(levelsPath(home), levelsLine(Date.now(), stateWord(), meter.digits));
      state.wroteLevels = true;
    } catch {
      // A convenience, like the status word.
    }
  }
  let shownDirty = false;
  const saveShown = () => {
    try {
      if (state.shownLines.length) {
        const from = state.shownLines.findIndex(l => l.group === state.shownLines.at(-1).group);
        writeWhole(spokenPath(home), JSON.stringify({ from, lines: state.shownLines.map(l => l.text), ...(state.shownLines.some(l => l.by) && { own: state.settings.name ?? DEFAULT_NAME, by: state.shownLines.map(l => l.by) }) }));
      } else rmSync(spokenPath(home), { force: true });
      shownDirty = false;
    } catch {
      shownDirty = true;
    }
  };
  // `by` is a joined chat's name on a line of its own, and null on this chat's.
  const showLine = (text, by = null) => {
    pollTyped(); // a message typed since the last beat comes before this line
    const line = { text, group: state.shownGroup, by };
    if (by) holder?.joined?.({ line: { who: by, text } });
    // A holder has the lines itself. In the file, every open Claude Code session would draw what another app's chat said.
    if (holder) return line;
    state.shownLines = [...state.shownLines, line].slice(-SHOWN_MAX);
    saveShown();
    return line;
  };
  const clearShown = () => {
    if (!state.shownLines.length) return;
    state.shownLines = [];
    saveShown();
  };
  const pollTyped = () => {
    if (shownDirty) saveShown();
    try {
      lstatSync(typedPath(home));
    } catch {
      return;
    }
    state.shownGroup++;
    try {
      rmSync(typedPath(home), { force: true });
    } catch {
      // Still there: looked at again on the next beat.
    }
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
  const sendsVoice0 = () => !parts.mutes.silenced() && (state.micFrom === 'page' || aec.active);
  const voicesNow = () => {
    if (state.finished || !state.phonePipe?.isJoined()) return [];
    const words = [];
    if (state.micFrom === 'page' || aec.active) {
      if (sendsVoice0()) words.push('heard');
    } else words.push('no-echo');
    if (state.micFrom === 'pc' && !stream) words.push('unmixed');
    return words;
  };
  const writeVoices = () => {
    const words = [...voiceWords, ...voicesNow()];
    const text = words.length ? `${words.join('\n')}\n` : '';
    if (text === state.voicesText) return;
    state.voicesText = text;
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

  return { stateWord, writeStatus, writeSpeakers, writeJoined, saveShown, showLine, clearShown, pollTyped, writeMic, sendsVoice0, writeVoices, sayVoices };
}
