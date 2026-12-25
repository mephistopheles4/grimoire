// The joined chat, the second one in the voice room (GRIM-622, docs/spec/incantation/03-modules.md): who may join, how its turns
// and lines reach it, and what happens when it goes. `room.mjs` decides which chat a turn is for, and `room-link.mjs` reads and
// writes the link's lines.
import { isClosing, isWait } from '../gate.mjs';
import { DEFAULT_NAME, cleanText, joinedVoice, voiceLanguage } from '../lib.mjs';
import { openLink } from '../room-link.mjs';
import { LINK_VERSION } from '../room.mjs';

// `voice` holds what is never replaced, so it may be taken apart; `state` in it may not. `parts` is not full yet when this
// runs: write `parts.<part>.<function>()` where it is used, and never take one out up here.
export function makeJoined(voice, parts) {
  const { clock, endedChains, holder, knobs, lanes, ownProfile, queue, room, state, trace } = voice;

  let isInviting = false;

  // The words and numbers of the room in the trace, while a chat is in.
  const traceRoom = record => {
    if (room.chat) trace.write({ at: Date.now(), ...record });
  };

  // A kept turn for a chat: the lines of that chat that wait were written without it.
  const overtake = (chat, backchannel = false) => {
    if (!backchannel) lanes[chat].epoch++;
    lanes[chat].turns++;
    if (chat !== 'room') return;
    state.isAsking = false;
    state.workingUntil = null;
  };

  // A turn on its way to a chat. With one in the room it waits until nobody can have heard it twice, since what a phone
  // heard too is a guest's and not the owner's, and words that a chat got can't be taken back.
  const enqueue = item => {
    if (room.chat) return void state.incoming.push(item);
    const { marks } = placeOf(item);
    queue.push({ ...item, marks });
  };
  const placeOf = item => {
    const main = voiceLanguage(ownProfile);
    const spokenIn = (item.langs ?? []).find(lang => lang !== main);
    const said = {
      item,
      text: cleanText(item.text, knobs.maxText * 16),
      guest: parts.hear.guestOf(item.tag),
      from: item.from,
      isClosing: isClosing(item.text),
      isWait: isWait(item.text),
      isUnsure: !item.tag && (parts.hear.isOverGuest(item) || (parts.phones.isGroupRoom() && ((item.holdUntil ?? 0) > 0 || item.passes) && (parts.hear.isPhoneBusy() || parts.hear.isOnHeldPhone(item)))),
      isFirst: item.isFirst === true,
      backchannel: item.backchannel,
      continued: item.continued,
      chain: item.chain,
      more: item.cut && !endedChains.has(item.chain),
      interrupted: lanes.joined.cut,
      language: main && spokenIn ? [spokenIn, main] : null,
    };
    return { said, ...room.place(said, { now: clock(), isGroup: parts.phones.isGroupRoom(), isProactive: state.settings.proactiveGroup === true }) };
  };
  const placeTurns = () => {
    if (!state.incoming.length) return;
    const now = Date.now();
    // The turns after one that waits wait with it, so their order holds. A command word goes past them.
    const kept = room.chat ? state.incoming.findIndex(item => !item.passes && ((item.holdUntil ?? 0) > now || parts.hear.isOnHeldPhone(item))) : -1;
    // The owner's "wait" takes what they said before it along, or the chat would hear the request after the stop.
    const stop = state.incoming.findLastIndex(item => item.passes && parts.hear.guestOf(item.tag) === null && isWait(item.text));
    const ready = kept < 0 ? state.incoming : state.incoming.filter((item, i) => i < Math.max(kept, stop) || item.passes);
    state.incoming = state.incoming.filter(item => !ready.includes(item));
    for (const item of ready) placeTurn(item);
    clearTimeout(state.placeTimer);
    const until = state.incoming[0]?.holdUntil ?? 0;
    if (until > now) state.placeTimer = setTimeout(parts.deliver.serve, until - now + 5);
  };
  const placeTurn = item => {
    const { said, n, to, rule, marks, turn } = placeOf(item);
    traceRoom({ kind: 'turn', n, for: to, rule, waitMs: Math.round(item.waitMs) });
    state.cueFor = to;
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
    state.link.send(turn);
    holder?.joined?.({ turn: { to: room.chat.name, text: turn.heard, tag: tag ?? null, isHanded: turn.handed !== null } });
    parts.show.writeJoined();
  };

  // The room chat hands over the last turn it was given.
  const pass = () => {
    if (room.chat && parts.deliver.hasWords()) return parts.deliver.releaseTurns(), 'held\n';
    const given = room.passable;
    const { word, turn } = room.pass(clock());
    if (turn) {
      traceRoom({ kind: 'turn', n: turn.n, for: 'joined', rule: 'handed', waitMs: 0 });
      state.cueFor = 'joined';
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
    state.leftName = room.chat.name;
    state.isAsking ||= room.waiting.room;
    state.link = null;
    lanes.joined.epoch++;
    if (isDropped) state.goneChat = { name: room.chat.name, app: room.chat.app, is: 'gone' };
    if (isDropped) giveBack(room.drop());
    else room.leave();
    parts.show.writeJoined();
    parts.deliver.serve();
  };
  const remove = () => {
    if (!state.link) return 'nobody\n';
    if (state.current && state.playingLine.line.by === 'joined') parts.speak.stopLine();
    state.link.end({ type: 'out', why: 'removed' });
    chatLeaves();
    return 'out\n';
  };

  // Why a chat may not join now, or null.
  const refusal = name => {
    if (state.finished || state.ending || !state.isWarm) return 'voice-off';
    if (state.link || isInviting) return 'full';
    const key = text => text.normalize('NFC').toLowerCase();
    // The page, the band and the background name the owner `You` or `the owner`.
    return [state.settings.name ?? DEFAULT_NAME, 'You', 'Owner'].some(taken => key(name) === key(taken)) ? 'name-taken' : null;
  };
  const takeInvite = async (from, { id, chat, name, app }) => {
    const refuse = word => from.end({ type: 'answer', id, word });
    const why = refusal(name);
    if (why) return refuse(why);
    isInviting = true;
    const voice = joinedVoice(ownProfile);
    const voices = await Promise.resolve().then(() => state.engine.profiles()).catch(() => []);
    isInviting = false;
    if (from.isGone) return;
    if (!voices.some(v => v.id === voice)) return refuse('no-voice');
    if (state.finished || state.ending) return refuse('voice-off');
    state.link = from;
    lanes.joined = parts.speak.makeLane();
    room.join({ id: chat, name: name.normalize('NFC'), app }, clock(), { isWaiting: state.isAsking });
    state.goneChat = null;
    parts.show.writeJoined();
    from.answer(id, 'in');
    parts.speak.sayOwn(`${room.chat.name} here.`, () => state.link !== from, voice);
    parts.cues.makeCues('joined', voice).catch(() => {});
  };
  const takeJoinedSay = (from, { id, text: raw, ask: isAsk, after }) => {
    const answer = word => from.answer(id, word);
    const word = state.link === from ? room.sayWord(after) : 'off';
    if (word) return answer(word);
    const text = cleanText(raw, knobs.maxSayChars);
    const line = { by: 'joined', name: room.chat.name, text, ask: isAsk, after, from, voice: joinedVoice(ownProfile), reply: answer };
    if (!text || (!state.voiceMuted && !parts.speak.player.available) || lanes.joined.inSay >= 1 + knobs.sayQueueMax) return answer('say-failed');
    const counts = state.voiceMuted ? () => (parts.speak.lineCounts(line), parts.show.showLine(text, line.name), answer('muted')) : undefined;
    parts.speak.queueLine({ ...line, counts, started: () => (answer('speaking'), () => {}) });
  };
  // May the joined chat act? Words that nobody has placed yet can be for it, a "no, wait" included, so its answer waits for them.
  const takeJoinedWorking = async (from, { id, after }) => {
    const waitedFrom = Date.now();
    const isHearing = () => state.link === from && parts.deliver.hearingTurn();
    while (isHearing() && Date.now() - waitedFrom <= knobs.holdSayMs) await new Promise(r => setTimeout(r, knobs.holdPollMs));
    from.answer(id, state.link !== from ? 'off' : isHearing() ? 'held' : room.workingWord(after));
  };
  const takeState = ({ turn: n, is }) => {
    traceRoom({ kind: 'state', n, is });
    if (is === 'taken') room.took(n);
    else if (is === 'waits') room.waits(n);
    else {
      giveBack(room.lost(n));
      parts.deliver.serve();
    }
  };
  const takeMessage = (from, message) => {
    if (message.type === 'invite') return void takeInvite(from, message);
    if (message.type === 'say') return void takeJoinedSay(from, message);
    if (message.type === 'working') return void takeJoinedWorking(from, message);
    if (message.type === 'state') return void (state.link === from && takeState(message));
    from.end({ type: 'answer', id: message.id, word: 'out' });
    if (state.link === from) chatLeaves();
  };
  const takeLink = (socket, version, rest) => {
    if (version !== LINK_VERSION) return void socket.end(`${JSON.stringify({ type: 'out', why: 'version' })}\n`);
    socket.write(`${JSON.stringify({ type: 'room', version: LINK_VERSION })}\n`);
    openLink(socket, rest, {
      take: takeMessage,
      gone(from) {
        from.isGone = true;
        if (state.link === from && !state.finished) chatLeaves({ isDropped: true });
      },
    });
  };
  // What the time does in the room: an answer that is owed and an open question lapse, and a turn waits for a chat that is busy.
  const tickRoom = () => {
    if (!room.chat) return;
    room.tick(clock());
    parts.show.writeJoined();
    if (room.takeBusyDue(clock())) parts.speak.sayOwn(`${room.chat.name} is busy, and gets this next.`, () => !room.isBusy);
  };

  return { overtake, enqueue, placeTurns, pass, remove, takeLink, tickRoom };
}
