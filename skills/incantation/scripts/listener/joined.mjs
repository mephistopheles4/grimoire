// The joined chats of the voice room (GRIM-622, GRIM-749; docs/spec/incantation/03-modules.md): who may join, how each one's turns
// and lines reach it, and what happens when it goes. `room.mjs` decides which chat a turn is for, and `room-link.mjs` reads and
// writes the link's lines.
import { isClosing, isWait } from '../gate.mjs';
import { DEFAULT_NAME, ROOM_VOICES, VOICES, cleanText, freeVoices, voiceLanguage } from '../lib.mjs';
import { openLink } from '../room-link.mjs';
import { LINK_VERSION, nameKey } from '../room.mjs';

// `voice` holds what is never replaced, so it may be taken apart; `state` in it may not. `parts` is not full yet when this
// runs: write `parts.<part>.<function>()` where it is used, and never take one out up here.
export function makeJoined(voice, parts) {
  const { clock, cues, endedChains, holder, knobs, lanes, ownProfile, queue, room, state, trace } = voice;

  // The words and numbers of the room in the trace, while a chat is in.
  const traceRoom = record => {
    if (room.isShared) trace.write({ at: Date.now(), ...record });
  };

  // A kept turn for a chat: the lines of that chat that wait were written without it. Backchannels drop none of
  // them, and neither does talk in a group room that is not for the chat (GRIM-815).
  const overtake = (chat, isNoRequest = false) => {
    if (!isNoRequest) lanes[chat].epoch++;
    lanes[chat].turns++;
    if (chat !== 'room') return;
    state.isAsking = false;
    state.workingUntil = null;
  };

  // A turn on its way to a chat. With one in the room it waits until nobody can have heard it twice, since words
  // that a chat got can't be taken back.
  const enqueue = item => {
    if (room.isShared) return void state.incoming.push(item);
    const { marks } = placeOf(item);
    queue.push({ ...item, marks });
  };
  const placeOf = item => {
    const main = voiceLanguage(ownProfile);
    const spokenIn = (item.langs ?? []).find(lang => lang !== main);
    const said = {
      item,
      text: cleanText(item.text, knobs.maxText * 16),
      person: parts.hear.personOf(item.tag),
      tag: item.tag ?? null,
      from: item.from,
      isClosing: isClosing(item.text),
      isWait: isWait(item.text),
      firstAfter: item.firstAfter ?? null,
      backchannel: item.backchannel,
      continued: item.continued,
      chain: item.chain,
      more: item.cut && !endedChains.has(item.chain),
      interrupted: Object.fromEntries([...state.links.keys()].map(key => [key, lanes[key].cut])),
      language: main && spokenIn ? [spokenIn, parts.languages.answerIn(item.langs)] : null,
    };
    return { said, ...room.place(said, { now: clock(), isGroup: parts.phones.isGroupRoom(), isProactive: state.settings.proactiveGroup === true }) };
  };
  const placeTurns = () => {
    if (!state.incoming.length) return;
    const now = Date.now();
    // The turns after one that waits wait with it, so their order holds. A command word goes past them.
    const kept = room.isShared ? state.incoming.findIndex(item => !item.passes && ((item.holdUntil ?? 0) > now || parts.hear.isOnHeldPhone(item))) : -1;
    // A "wait" takes what they said before it along, or the chat would hear the request after the stop.
    const stop = state.incoming.findLastIndex(item => item.passes && isWait(item.text));
    const ready = kept < 0 ? state.incoming : state.incoming.filter((item, i) => i < Math.max(kept, stop) || item.passes);
    state.incoming = state.incoming.filter(item => !ready.includes(item));
    for (const item of ready) placeTurn(item);
    clearTimeout(state.placeTimer);
    const until = state.incoming[0]?.holdUntil ?? 0;
    if (until > now) state.placeTimer = setTimeout(parts.deliver.serve, until - now + 5);
  };
  const placeTurn = item => {
    const { said, n, to, rule, marks, turns } = placeOf(item);
    traceRoom({ kind: 'turn', n, for: to, rule, waitMs: Math.round(item.waitMs) });
    state.cueFor = to;
    if (to === 'room' || to === 'all') toRoom(item, said, marks);
    // A "wait" that goes to all is one line on the page.
    turns.forEach(({ to: key, turn }, i) => toJoined(key, turn, item.tag, i === 0));
  };
  const toRoom = (item, said, marks) => {
    overtake('room', item.backchannel || item.roomTalk);
    // With no chat in the room, the queue itself waits for a copy from a phone.
    queue.push({ ...item, holdUntil: room.isShared ? 0 : item.holdUntil, said, marks });
  };
  const toJoined = (key, turn, tag, isShown = true) => {
    overtake(key);
    lanes[key].heard = [];
    lanes[key].cut = null;
    state.links.get(key).send(turn);
    parts.languages.tells(key, turn.language?.[1]);
    if (isShown) holder?.joined?.({ turn: { to: room.joined.get(key).name, text: turn.heard, tag: tag ?? null, isHanded: turn.handed !== null } });
    parts.show.writeJoined();
  };

  // The joined chat that a name means: undefined for none, and `which` for no name with several in.
  const seatOf = name => {
    const seats = [...room.joined.values()];
    if (name === undefined) return seats.length > 1 ? 'which' : seats[0];
    return seats.find(seat => nameKey(seat.name) === nameKey(name));
  };
  // The room chat hands over the last turn it was given.
  const pass = name => {
    if (room.isShared && parts.deliver.hasWords()) return parts.deliver.releaseTurns(), 'held\n';
    const seat = seatOf(name);
    if (seat === 'which') return 'which\n';
    if (!seat) return 'refused\n';
    const given = room.passable;
    const { word, turn } = room.pass(seat.key, clock());
    if (turn) {
      traceRoom({ kind: 'turn', n: turn.n, for: seat.key, rule: 'handed', waitMs: 0 });
      state.cueFor = seat.key;
      toJoined(seat.key, turn, given.item.tag);
    }
    return `${word}\n`;
  };
  // Turns that a joined chat did not get, for the room chat.
  const giveBack = turns => {
    for (const { marks, ...said } of turns) {
      holder?.joined?.({ lost: { text: said.text, tag: said.item.tag ?? null } });
      toRoom({ ...said.item, at: Date.now() }, said, marks);
    }
  };
  // A joined chat is out, however it went. A dropped link gives the turns it had not taken back; every other way throws them away.
  const chatLeaves = (key, { isDropped = false } = {}) => {
    const { id, name, app } = room.joined.get(key);
    state.leftNames.push(name);
    state.links.delete(key);
    delete cues[key];
    lanes[key].epoch++;
    // A yes that comes now is no answer to a chat that is not there.
    if (state.heardWhole?.by === key) state.heardWhole = null;
    if (isDropped) state.goneChats.push({ chat: id, name, app, is: 'gone' });
    // Ahead of the turns that come back, which answer the room chat.
    if (room.joined.size === 1) state.isAsking ||= room.roomSeat.isWaiting;
    if (isDropped) giveBack(room.drop(key));
    else room.leave(key);
    parts.show.writeJoined();
    parts.deliver.serve();
  };
  const remove = name => {
    const seat = seatOf(name);
    if (seat === 'which') return 'which\n';
    if (!seat) return 'nobody\n';
    if (state.current && state.playingLine.line.by === seat.key) parts.speak.stopLine();
    state.links.get(seat.key).end({ type: 'out', why: 'removed' });
    chatLeaves(seat.key);
    return 'out\n';
  };

  // The voice and the name of a chat that wants to join now, or the word that refuses it. With no name given it goes by its voice's.
  const placeFor = (name, voices) => {
    if (state.finished || state.ending || !state.isWarm) return { word: 'voice-off' };
    const joined = [...room.joined.values()];
    if (joined.length >= ROOM_VOICES.length - 1) return { word: 'full' };
    // The page, the band and the background name the owner `You` or `the owner`.
    const taken = [state.settings.name ?? DEFAULT_NAME, 'You', 'Owner', ...joined.map(seat => seat.name)].map(nameKey);
    const isTaken = wanted => taken.includes(nameKey(wanted));
    if (name !== null && isTaken(name)) return { word: 'name-taken' };
    const free = freeVoices([ownProfile, ...joined.map(seat => seat.voice)], state.engine.ownPitch?.());
    const here = free.filter(id => voices.some(v => v.id === id));
    if (!here.length) return { word: ['no-voice', ...free.map(id => VOICES[id])].join(' ') };
    const voice = here.find(id => name !== null || !isTaken(VOICES[id]));
    return voice ? { voice, name: (name ?? VOICES[voice]).normalize('NFC') } : { word: 'name-taken' };
  };
  const takeInvite = async (from, { id, chat, name, app }) => {
    const voices = await Promise.resolve().then(() => state.engine.profiles()).catch(() => []);
    if (from.isGone) return;
    // From here to the joining nothing waits, so of two invites that come together the second sees the first one in.
    const place = placeFor(name, voices);
    if (place.word) return from.end({ type: 'answer', id, word: place.word });
    const { voice, name: called } = place;
    const key = room.join({ id: chat, name: called, app, voice }, clock(), { isWaiting: state.isAsking });
    from.key = key;
    state.links.set(key, from);
    lanes[key] = parts.speak.makeLane();
    const others = state.goneChats.filter(gone => gone.chat !== chat && nameKey(gone.name) !== nameKey(called));
    state.goneChats = others.length === state.goneChats.length ? others.slice(1) : others;
    parts.show.writeJoined();
    from.answer(id, `in ${called}`);
    // A "great" after the hello answers nobody's question.
    const starts = () => {
      state.heardWhole = null;
      room.helloStarts();
    };
    parts.speak.sayOwn(`${called} here.`, () => !isIn(from), { voice, starts });
    parts.cues.makeCues(key, voice).catch(() => {});
    parts.askTurn.prepare();
  };
  const isIn = from => state.links.get(from.key) === from;
  const takeJoinedSay = (from, { id, text: raw, ask: isAsk, after }) => {
    const answer = word => from.answer(id, word);
    const word = isIn(from) ? room.sayWord(from.key, after) : 'off';
    if (word) return answer(word);
    const { name, voice } = room.joined.get(from.key);
    const text = cleanText(raw, knobs.maxSayChars);
    const line = { by: from.key, name, text, ask: isAsk, after, voice, reply: answer };
    if (!text || (!state.voiceMuted && !parts.speak.player.available) || lanes[from.key].inSay >= 1 + knobs.sayQueueMax) return answer('say-failed');
    const counts = () => (parts.speak.lineCounts(line), parts.show.showLine(text, name), answer('muted'));
    parts.speak.queueLine({ ...line, counts, started: () => (answer('speaking'), () => {}) });
  };
  // May a joined chat act? Words that nobody has placed yet can be for it, a "no, wait" included, so its answer waits for them.
  const takeJoinedWorking = async (from, { id, after }) => {
    const waitedFrom = Date.now();
    const isHearing = () => isIn(from) && parts.deliver.hearingTurn();
    while (isHearing() && Date.now() - waitedFrom <= knobs.holdSayMs) await new Promise(r => setTimeout(r, knobs.holdPollMs));
    from.answer(id, !isIn(from) ? 'off' : isHearing() ? 'held' : room.workingWord(from.key, after));
  };
  const takeState = ({ key }, { turn: n, is }) => {
    traceRoom({ kind: 'state', n, by: key, is });
    if (is === 'taken') room.took(key, n);
    else if (is === 'waits') room.waits(key, n);
    else {
      giveBack(room.lost(key, n));
      parts.deliver.serve();
    }
  };
  const takeMessage = (from, message) => {
    if (message.type === 'invite') return void takeInvite(from, message);
    if (message.type === 'say') return void takeJoinedSay(from, message);
    if (message.type === 'working') return void takeJoinedWorking(from, message);
    if (message.type === 'state') return void (isIn(from) && takeState(from, message));
    from.end({ type: 'answer', id: message.id, word: 'out' });
    if (isIn(from)) chatLeaves(from.key);
  };
  const takeLink = (socket, version, rest) => {
    if (version !== LINK_VERSION) return void socket.end(`${JSON.stringify({ type: 'out', why: 'version' })}\n`);
    socket.write(`${JSON.stringify({ type: 'room', version: LINK_VERSION })}\n`);
    openLink(socket, rest, {
      take: takeMessage,
      gone(from) {
        from.isGone = true;
        if (isIn(from) && !state.finished) chatLeaves(from.key, { isDropped: true });
      },
    });
  };
  // What the time does in the room: an answer that is owed and an open question lapse, and a turn waits for a chat that is busy.
  const tickRoom = () => {
    if (!room.isShared) return;
    room.tick(clock());
    parts.show.writeJoined();
    // Not over an open question: a yes to this line would count as the yes to that question.
    for (const { key, name } of room.takeBusyDue(clock())) parts.speak.sayOwn(`${name} is busy, and gets this next.`, () => !room.isBusy(key) || room.question !== null);
  };

  return { overtake, enqueue, placeTurns, pass, remove, takeLink, tickRoom };
}
