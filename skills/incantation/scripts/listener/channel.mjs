// Who may ask the listener, and what each ask does. `takeSocket` answers the token channel, and `takeAsk` the holder, whose asks
// `holder.mjs` reads. They share the mute words and the idle wait; some asks differ, such as `working`. `pollCommand` takes the
// band's command files.
import { timingSafeEqual } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { commandPaths, removeIfPossible, writeDip } from '../lib.mjs';

const sameToken = (given, token) => {
  if (!/^[0-9a-f]{64}$/.test(given)) return false;
  return timingSafeEqual(Buffer.from(given, 'hex'), token);
};
/** The most bytes of the two versions of a progress line as they are sent. */
export const PROGRESS_BYTES = 1000;
/** The most bytes of a click file: a `remove` with a name of 24 letters for each chat that can be in, and more. */
export const CLICK_BYTES = 512;

// `voice` holds what is never replaced, so it may be taken apart; `state` in it may not. `parts` is not full yet when this
// runs: write `parts.<part>.<function>()` where it is used, and never take one out up here.
export function makeChannel(voice, parts) {
  const { finish, holder, home, idlers, joiner, knobs, lanes, queue, reloadSettings, room, state, tailMs, token } = voice;

  // The band's click (T16): a file holding one of `mute`, `unmute`, `mute-voice`, `unmute-voice` and `remove <name>`, or several
  // `remove` lines, written to the run folder, read once and removed. A link, a big file or a stale one is removed unread. One that can't be removed counts once (GRIM-695).
  // One with no word yet stays until it is stale.
  const acted = new Map(); // for each file, the last click whose word was read: the file may stay
  const statOf = path => {
    try {
      const st = lstatSync(path);
      return { st, id: `${st.ino} ${st.mtimeMs}` };
    } catch {
      return null;
    }
  };
  const takeClick = path => {
    const found = statOf(path);
    if (!found) return null;
    const { st, id } = found;
    const isFresh = st.isFile() && Date.now() - st.mtimeMs <= knobs.commandFreshMs;
    if (isFresh && st.size === 0) return null;
    let word = '';
    try {
      if (id !== acted.get(path) && isFresh && st.size <= CLICK_BYTES) word = readFileSync(path, 'utf8').trim();
    } catch {
      // Unreadable: removed below, unread.
    }
    if (word) acted.set(path, id);
    if (statOf(path)?.id === id) removeIfPossible(path); // a newer click in its place is read at the next look
    return { word, at: st.mtimeMs };
  };
  const pollCommand = () => {
    const clicks = commandPaths(home).map(takeClick).filter(Boolean).sort((a, b) => a.at - b.at);
    for (const { word, at } of clicks) {
      if (word === 'mute' || word === 'unmute') parts.mutes.setMuted(word === 'mute', { agoMs: Math.max(0, Date.now() - at) });
      // The band's second button: the listener's own voice, apart from the mic.
      if (word === 'mute-voice' || word === 'unmute-voice') parts.mutes.setVoiceMuted(word === 'mute-voice');
      for (const line of word.split('\n')) {
        const [, name] = /^remove(?: (.+))?$/.exec(line.trim()) ?? [];
        if (name !== undefined || line.trim() === 'remove') parts.joined.remove(name);
      }
    }
  };

  // The mute words, from the channel or the holder, and what each answers. `mute-end` comes from the holder alone.
  const MUTES = {
    mute: () => (parts.mutes.setMuted(true), 'mic-muted\n'),
    unmute: () => (parts.mutes.setMuted(false), 'mic-unmuted\n'),
    // The holder's last ask before its goodbye: a mute that throws away what was heard and not delivered.
    'mute-end': () => {
      state.ending = true;
      queue.items = [];
      state.incoming = [];
      joiner.take();
      state.cue = null;
      pollCommand(); // only now, since a mute click hands on the held part of a long talk
      parts.mutes.setMuted(true);
      return 'mic-muted\n';
    },
    'mute-voice': () => (parts.mutes.setVoiceMuted(true), 'voice-muted\n'),
    'unmute-voice': () => (parts.mutes.setVoiceMuted(false), 'voice-unmuted\n'),
  };
  // Reads a waiting click first: it was made before this ask, and the person's last act counts.
  const takeMute = word => {
    if (word !== 'mute-end') pollCommand();
    return MUTES[word]();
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
    takeBody(socket, have, count, text => (holder ? socket.end('say-failed\n') : parts.speak.sayText(socket, text, false, writtenAt, isAsk)));
  };
  const takeProgressText = (socket, have, count) => {
    if (holder || count > PROGRESS_BYTES) return void socket.end('progress-dropped\n');
    takeBody(socket, have, count, body => {
      let given = null;
      try {
        given = JSON.parse(body);
      } catch {}
      void parts.speak.takeProgress(socket, given);
    });
  };

  // Replies still playing or waiting, or ended less than the tail ago, hold an
  // idle wait (T12), and so does a turn being heard: the person is mid-sentence
  // and a reply now would be spoken over them (bug fix).
  // A line of a joined chat that waits for the room chat's answer holds none.
  // An idle wait asked for right before a line (`beforeSay`) does not wait for the talk of a group room to end: the line
  // itself waits, and asks for its turn (GRIM-815).
  const checkIdle = () => {
    if (state.playing > 0 || lanes.room.inSay > 0 || state.spinner || Date.now() - state.lastPlayEvent < tailMs) return;
    const isHearing = parts.deliver.hearingTurn();
    for (const s of idlers) {
      if (isHearing && !(s.beforeSay && parts.phones.isGroupRoom())) continue;
      idlers.delete(s);
      s.end('idle\n');
    }
    if (idlers.size > 0) return;
    clearInterval(state.idlePoll);
    state.idlePoll = null;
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
    state.idlePoll ??= setInterval(checkIdle, 50);
    checkIdle();
  };

  // One ask of the holder (docs/spec/incantation/03-modules.md).
  const takeAsk = asked => {
    if (asked.verb === 'stop') {
      asked.last = 'stopped\n'; // answered as the listener ends
      return void finish('stopped');
    }
    if (state.finished) return;
    if (asked.verb === 'wait') return parts.deliver.takeWait(asked);
    if (asked.verb === 'idle') return takeIdle(asked);
    if (asked.verb === 'say') {
      asked.last = 'say-failed\n';
      return void parts.speak.sayText(asked, asked.text, asked.untilOver, undefined, asked.ask, asked.seen);
    }
    if (asked.verb === 'progress') {
      asked.last = 'progress-dropped\n';
      return void parts.speak.takeProgress(asked, asked);
    }
    if (asked.verb === 'working') {
      if (parts.deliver.hasWords()) return parts.deliver.releaseTurns(), void asked.end('held\n');
      if (room.roomSeat.isWaiting) return void asked.end('waiting\n');
      parts.deliver.setWorking();
      return void asked.end('working\n');
    }
    if (asked.verb === 'pass') return void asked.end(parts.joined.pass(asked.chat));
    if (asked.verb === 'remove') return void asked.end(parts.joined.remove(asked.chat));
    if (asked.verb === 'reload') {
      reloadSettings();
      return void asked.end('reloaded\n');
    }
    if (asked.verb === 'preview') {
      asked.last = 'preview-failed\n';
      return void parts.cues.previewCue(asked.text).then(ans => asked.end(ans));
    }
    if (Object.hasOwn(MUTES, asked.verb)) return void asked.end(takeMute(asked.verb));
    try {
      writeDip(home, asked.verb === 'dip-on');
      asked.end(`${asked.verb}\n`);
    } catch {
      asked.end('listener error settings\n');
    }
  };

  // A connection says `wait`, `stop`, `ping` and the other one-word commands, `say` or
  // `progress` with a byte count and its text, or a preview as one line of JSON, with the
  // token, within 2 s, or it is closed. Until then it holds no slot. With a holder nobody hears or speaks here:
  // `wait`, `say`, `progress`, `idle`, `working`, `work-on`, `pass` and a preview do nothing, and the rest goes on working.
  // `pass` and `remove` may name a joined chat after the token.
  // `room` opens the Brigade service's link for a chat that joins, and stays open (room-link.mjs).
  const takeSocket = socket => {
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
        return void parts.joined.takeLink(socket, Number(joins[2]), Buffer.from(pending.slice(nl + 1), 'latin1'));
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
        return void parts.cues.previewCue(msg.preview).then(ans => socket.end(ans));
      }
      const m = /^(wait|stop|ping|release|mute|unmute|idle|status|working|work-on|mute-voice|unmute-voice|reload|pass|remove) ([0-9a-f]{64})(?: ([^\r]+))?\r?$/.exec(firstLine);
      if (!m || !sameToken(m[2], token) || (m[3] !== undefined && !['pass', 'remove'].includes(m[1]))) return socket.destroy();
      const name = m[3] === undefined ? undefined : Buffer.from(m[3], 'latin1').toString('utf8');
      if (m[1] === 'ping') return void socket.end('alive\n');
      if (m[1] === 'status') return void socket.end(`${parts.show.stateWord()}\n`);
      if (m[1] === 'reload') {
        reloadSettings();
        return void socket.end('reloaded\n');
      }
      if (Object.hasOwn(MUTES, m[1])) return void socket.end(takeMute(m[1]));
      if (m[1] === 'remove') return void socket.end(parts.joined.remove(name));
      if (m[1] === 'release') return void socket.end(parts.deliver.release());
      if (m[1] === 'stop') return void finish('stopped').then(() => socket.end('stopped\n'));
      if (holder) return void socket.end({ wait: 'listener error waiting\n', idle: 'idle-timeout\n', working: '', 'work-on': '', pass: 'refused\n' }[m[1]]);
      if (m[1] === 'pass') return void socket.end(parts.joined.pass(name));
      if (m[1] === 'work-on') return void socket.end(parts.deliver.workOn());
      if (m[1] === 'working') {
        if (room.roomSeat.isWaiting) return void socket.end('waiting\n');
        state.isAsking = false; // the session itself says that it acts
        parts.deliver.setWorking();
        return void socket.end('working\n');
      }
      if (m[1] === 'idle') return takeIdle(socket);
      parts.deliver.takeWait(socket);
    };
    socket.on('data', onData);
    socket.once('close', () => clearTimeout(idle));
  };

  return { pollCommand, takeAsk, takeSocket };
}
