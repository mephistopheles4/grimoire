// The voice room's rules, while other chats are in it (GRIM-622, GRIM-749; docs/spec/incantation/03-modules.md): which chat a
// turn is for, whose question is open, who may speak, and what each chat is told. Pure: time comes in with each call,
// and nothing here reads a clock, a file or the network. The listener hears (listener/hear.mjs), speaks (listener/speak.mjs)
// and holds the links (listener/joined.mjs).
//
// The key `room` is the room chat, the one that runs voice, and `joined 1` the first chat that was brought in. Each joining
// gets a number of its own, so a chat that comes back is another one here, and the trace names no chat (C112).

import { cleanText, isName } from './lib.mjs';

export const APPS = ['claude-code', 'codex', 'antigravity'];
export const LINK_VERSION = 3;
export const LINK_LINE_MAX = 256 * 1024;
/** The notice beside a turn in a group that may say yes to the room chat without its name (GRIM-668). */
export const NO_NAME_NEEDED = 'no name needed';
const OWNER = 'the owner';
// Who a turn is by, in the background: a phone by the name its person gave.
const speakerOf = person => (person === null ? OWNER : `${person}, on a phone`);
/** Two names are one in any capitals. */
export const nameKey = name => name.normalize('NFC').toLowerCase();

// ---- who is spoken to ----------------------------------------------------

const REGEX_META = /[.*+?^${}()|[\]\\]/g;
// What may come before a name that opens a turn.
const LEAD = "(?:hey|hi|hello|ok|okay|yes|yeah|yep|no|nope|so|well|and|but|oh|um|uh|alright|all right|right|sure|great|good|perfect|nice|cool|fine|good morning|good afternoon|good evening|thanks|thank you|please|now|actually|wait|stop|listen|look)[\\s,.!?;:-]+";
const PRONOUNS = new Set(['you', 'we', 'i', 'it', 'this', 'that', 'there', 'they']);
// With no comma after the name, these next words say something about the chat and not to it, unless a pronoun follows ("Chef can you").
const AUXILIARY = new Set(['is', 'was', 'has', 'had', 'will', 'would', 'can', 'could', 'should', 'might', 'may', 'does', 'did', "isn't", "wasn't", "hasn't", "won't", "can't", "doesn't", "didn't"]);
// After these the turn is always about the chat ("Chef said"), and so it is after a word that ends as "merges" or "merged" does.
const ABOUT = new Set(['and', 'or', 'said', 'told', 'sent', 'got', 'made', 'found', 'went', 'ran', 'gave', 'took', 'left', 'put', 'wrote', 'thought', 'just', 'already', 'also', 'never', 'always', 'still', 'only', 'really', 'probably']);
// These only look like such a verb.
const NOT_VERBS = new Set(['this', 'yes', 'thanks', 'perhaps', 'sometimes', 'lets']);
const isAbout = (word, next) => {
  if (AUXILIARY.has(word)) return !PRONOUNS.has(next);
  if (ABOUT.has(word)) return true;
  return !word.includes("'") && !NOT_VERBS.has(word) && (/[^su]s$/.test(word) || /[^e]ed$/.test(word));
};

/** Is the turn said to the chat of this name: does the name open it, or close it after a comma? A name that is only mentioned does not count. */
export function isAddressed(text, name) {
  const plain = s => s.normalize('NFC').replaceAll('\u2019', "'").replace(/\s+/g, ' ').trim();
  const said = plain(String(text));
  const named = plain(name).replace(REGEX_META, '\\$&');
  const opening = new RegExp(`^(?:${LEAD})*${named}(?![\\p{L}\\p{M}\\p{N}'])(.*)$`, 'iu').exec(said);
  if (opening) {
    const rest = opening[1].trim();
    if (!rest || !/^[\p{L}\p{N}]/u.test(rest)) return true;
    const [word, next] = rest.toLowerCase().split(/[^\p{L}\p{N}']+/u);
    if (!isAbout(word, next)) return true;
  }
  return new RegExp(`,\\s*${named}[\\s.!?\u2026]*$`, 'iu').test(said);
}

// ---- the link's messages -------------------------------------------------

const isId = v => typeof v === 'string' && v.length >= 1 && v.length <= 64;
const isNumber = v => Number.isSafeInteger(v) && v >= 1;
const MESSAGES = {
  invite: { id: isId, chat: v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v), name: v => v === null || (isName(v) && /^[\p{L}\p{M}]+$/u.test(v)), app: v => APPS.includes(v) },
  say: { id: isId, text: v => typeof v === 'string' && v.length > 0 && [...v].length <= 800, ask: v => typeof v === 'boolean', after: isNumber },
  working: { id: isId, after: isNumber },
  state: { turn: isNumber, is: v => ['taken', 'waits', 'lost'].includes(v) },
  leave: { id: isId },
};

/** One line of the Brigade service on the link, or null when it is not exactly one of its messages. */
export function readMessage(line) {
  let given;
  try {
    given = JSON.parse(line);
  } catch {
    return null;
  }
  if (given === null || typeof given !== 'object' || !Object.hasOwn(MESSAGES, given.type)) return null;
  const fields = MESSAGES[given.type];
  const isWhole = Object.keys(given).length === Object.keys(fields).length + 1 && Object.entries(fields).every(([key, isGood]) => Object.hasOwn(given, key) && isGood(given[key]));
  return isWhole ? given : null;
}

// ---- the room chat's lines -----------------------------------------------

const quoted = text => `"${cleanText(text, 100_000).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** The background as the room chat's delivery gives it: each part a line of its own that names its speaker, a long one in pieces of `max` characters. */
export function backgroundLines({ parts, left }, max = 500) {
  const lines = parts.flatMap(({ speaker, to, text }) => {
    const who = to === null ? `${speaker} said` : `${speaker}, to ${to}`;
    const chars = [...cleanText(text, 100_000)];
    return Array.from({ length: Math.ceil(chars.length / max) }, (_, i) => `background ${who}: ${quoted(chars.slice(i * max, (i + 1) * max).join(''))}`);
  });
  return left ? [...lines, `background left out ${left}`] : lines;
}

// ---- the room ------------------------------------------------------------

const plainPart = ({ speaker, to, text }) => ({ speaker, to, text });
const noBackground = () => ({ parts: [], left: 0 });

/** What the room keeps of one chat. */
const makeSeat = (key, chat, joinedAt) => ({
  key,
  ...chat, // a joined chat's { id, name, app, voice }
  joinedAt,
  owes: null, // the turn that it has still to answer
  isFree: false, // that turn named no chat, so it may be left with no answer, and no other chat waits for one
  last: 0, // the latest turn that it was to answer; a joined chat's goes back to 0 after `roomAnswerMs` with no turn and no line
  given: new Set(), // the numbers that it was given
  newest: 0, // and the highest of them, a lost one included: no older one is good again
  pending: new Map(), // and those it has not taken yet
  isWaiting: false, // it asked, and no turn for it has come since
  background: noBackground(),
});

/**
 * `name()` is the room chat's own name. A turn comes in as { text, person: the name given on a phone or null for the computer's
 * mic, tag: the phone's or null, from: when it began, isClosing, isWait, firstAfter: the chat whose line played to its end
 * right before it, for the first turn after that line, said while no other mic hears speech, backchannel, continued, chain, more,
 * interrupted: what was heard of each joined chat's cut line, by its key, language }. Who said a turn changes only how it is
 * shown: everyone who joined counts alike.
 */
export class Room {
  constructor({ knobs, name }) {
    this.k = knobs;
    this.roomName = name;
    this.numbers = 0; // the turns placed since voice started: a number is never used twice, whichever chat got it
    this.joinings = 0;
    this.left = []; // the names of the chats that left
    this.roomSeat = makeSeat('room', {}, -Infinity); // the room chat's
    this.joined = new Map(); // each joined chat's, by its key, in the order they came
    this.#empty();
  }

  // Everything but what the room chat has still to read.
  #empty() {
    const { background } = this.roomSeat;
    this.roomSeat = { ...makeSeat('room', {}, -Infinity), background };
    this.joined = new Map();
    this.at = 0; // the last turn or line
    this.playing = null; // { by, hearers }: the line that plays, and the chats that were in as it began
    this.question = null; // { by, at }: the one open now
    this.cutAsk = null; // { by, at }: a question that was cut, until the next turn says who by
    this.passable = null; // the last turn delivered to the room chat
    this.chains = new Map(); // where the first part of a cut turn went, and by which rule
    this.heard = 0; // the parts of the background so far: each keeps its place
  }

  /** Is any other chat in? */
  get isShared() {
    return this.joined.size > 0;
  }

  get #seats() {
    return [this.roomSeat, ...this.joined.values()];
  }

  #seat(key) {
    return key === 'room' ? this.roomSeat : this.joined.get(key);
  }

  #nameOf(seat) {
    return seat === this.roomSeat ? this.roomName() : seat.name;
  }

  /** A chat comes in, and gets its key. `isWaiting`: the room chat has asked something, and has no answer yet. */
  join(chat, now, { isWaiting = false } = {}) {
    if (!this.isShared) {
      this.#empty();
      this.roomSeat.isWaiting = isWaiting;
      this.at = now;
    }
    const key = `joined ${++this.joinings}`;
    this.joined.set(key, makeSeat(key, chat, now));
    return key;
  }

  /** The chat is out, and every word it has not taken is thrown away. */
  leave(key) {
    const seat = this.joined.get(key);
    if (!seat) return;
    if (!this.left.includes(seat.name)) this.left.push(seat.name);
    this.joined.delete(key);
    if (!this.isShared) return this.#empty();
    if (this.question?.by === key) this.question = null;
    if (this.cutAsk?.by === key) this.cutAsk = null;
    if (this.playing?.by === key) this.playing = null;
    for (const [chain, { to }] of this.chains) if (to === key) this.chains.delete(chain);
  }

  /** The link dropped: the chat is out, and the turns it had not taken come back for the room chat. */
  drop(key) {
    const items = [...(this.joined.get(key)?.pending.keys() ?? [])].flatMap(n => this.lost(key, n));
    this.leave(key);
    return items;
  }

  tick(now) {
    if (this.question && now - this.question.at >= this.k.roomQuestionMs) this.question = null;
    if (now - this.at < this.k.roomAnswerMs) return;
    for (const seat of this.#seats) seat.owes = null;
    for (const seat of this.joined.values()) seat.last = 0;
  }

  // ---- turns ----

  // The joined chats that were in when these words began. The others may not get them, and count as not in.
  #hearers(turn) {
    return [...this.joined.values()].filter(seat => turn.from === undefined || turn.from >= seat.joinedAt);
  }

  #pick(turn, isGroup, hearers) {
    if (turn.isClosing) return ['room', 'whole'];
    if (turn.isWait) return ['all', 'whole'];
    const first = turn.continued ? this.chains.get(turn.chain) : undefined;
    if (first) return [first.to, first.rule === 'group' || first.rule === 'gone' ? first.rule : 'rest'];
    const named = [this.roomSeat, ...hearers].filter(seat => isAddressed(turn.text, this.#nameOf(seat)));
    if (named.length) return [this.#opener(turn.text, named).key, 'name'];
    if (this.#goneName(turn, hearers)) return ['room', 'gone'];
    const isTheirs = by => hearers.some(({ key }) => key === by);
    if (isGroup) return this.question && this.question.by === turn.firstAfter && isTheirs(this.question.by) ? [this.question.by, 'answer'] : ['room', 'group'];
    const asker = this.#asker(turn.from);
    return isTheirs(asker) ? [asker, 'answer'] : ['room', 'no-name'];
  }

  // The chat that this turn names, when it has left.
  #goneName(turn, hearers) {
    const isIn = name => hearers.some(seat => nameKey(seat.name) === nameKey(name));
    return this.left.find(name => !isIn(name) && isAddressed(turn.text, name));
  }

  // Of the chats named in one turn, the one whose name comes first.
  #opener(text, named) {
    const at = seat => text.toLowerCase().indexOf(this.#nameOf(seat).toLowerCase());
    return named.reduce((a, b) => (at(b) < at(a) ? b : a));
  }

  /** Places one kept turn: which chat it is for, by which rule, what the room chat is told beside the words, and each joined chat's own copy. */
  place(turn, { now, isGroup, isProactive }) {
    this.tick(now);
    this.at = now;
    const n = ++this.numbers;
    const hearers = this.#hearers(turn);
    let [to, rule] = this.#pick(turn, isGroup, hearers);
    const speaker = speakerOf(turn.person);
    // Sounds of listening are no request: every chat may read of them, and nothing changes.
    if (turn.backchannel) to = 'none';
    const marks = [];
    const gone = this.#goneName(turn, hearers);
    if (gone) marks.push(`not here: ${gone}`);
    // Only here, at `isAnswer` below and in `#pick`, is a yes in a group let off the name.
    const isNameless = rule === 'group' && turn.firstAfter === 'room' && !turn.backchannel;
    if (!this.isShared && isNameless) marks.push(NO_NAME_NEEDED);
    if (!this.isShared || to === 'none') {
      if (this.isShared) this.#hear({ speaker, to: null, text: turn.text }, [this.roomSeat, ...hearers]);
      return { n, to, rule, answers: false, marks, turns: [] };
    }
    const isNobodys = rule === 'group';
    if (turn.more) this.chains.set(turn.chain, { to, rule });

    const asker = this.#answers(to, turn.from, hearers);
    const isAnswer = isNameless && asker === 'room';
    if (isAnswer) marks.push(NO_NAME_NEEDED);
    const isCounted = isAnswer || (!isNobodys && rule !== 'gone'); // may it answer a question?
    const answered = isCounted ? asker : null; // the chat whose question this turn answers
    if (answered === 'room') marks.unshift('answers your question');
    const wereWaiting = new Set(hearers.filter(seat => seat.isWaiting));
    const isFor = seat => to === seat.key || to === 'all';
    if (isCounted) for (const seat of [this.roomSeat, ...hearers]) if (isFor(seat)) seat.isWaiting = false;

    if (to !== 'all') {
      const seat = this.#seat(to);
      if (rule !== 'whole' && (!isNobodys || isProactive)) {
        seat.isFree = isNobodys && !isNameless && (seat.owes === null || seat.isFree);
        seat.owes = seat.last = n;
      }
      this.#hear({ speaker, to: isNobodys ? null : this.#nameOf(seat), text: turn.text }, [this.roomSeat, ...hearers].filter(other => other !== seat));
    }
    const turns = hearers.filter(isFor).map(seat => ({ to: seat.key, turn: this.#give(seat, n, turn, { now, answers: answered === seat.key, isForAll: to === 'all', wasWaiting: wereWaiting.has(seat) }) }));
    return { n, to, rule, answers: answered !== null, marks, turns };
  }

  // The chat whose question a turn, begun at `from`, can answer. One that began after a question was cut does not answer it.
  #asker(from) {
    return this.cutAsk && !(from > this.cutAsk.at) ? this.cutAsk.by : this.question?.by;
  }

  // The chat whose open question the turn answers, or null. One turn closes it, whoever it is for, but not one that began
  // before the chat that asked was in.
  #answers(to, from, hearers) {
    const open = (this.question ?? this.cutAsk)?.by;
    if (open !== undefined && open !== 'room' && !hearers.some(({ key }) => key === open)) return null;
    const by = this.#asker(from);
    this.cutAsk = null;
    this.question = null;
    return by !== undefined && (to === by || to === 'all') ? by : null;
  }

  // A joined chat's turn, as its link carries it, with the background so far.
  #give(seat, n, turn, { now, answers = false, handed = null, isForAll = false, wasWaiting = seat.isWaiting }) {
    const { background } = seat;
    seat.background = noBackground();
    seat.given.add(n);
    seat.newest = n;
    seat.pending.set(n, { turn, background, place: ++this.heard, wasWaiting, isForAll, at: now, isWaiting: false });
    return {
      type: 'turn', n, tag: turn.tag ?? null, heard: turn.text, background: background.parts.map(plainPart), left: background.left,
      answers, more: turn.more === true, handed, interrupted: turn.interrupted?.[seat.key] ?? null, language: turn.language ?? null,
    };
  }

  /** What the last delivery gave the room chat: the last request in it is the one it can hand over. */
  delivered(turns) {
    this.passable = turns.findLast(turn => !turn.backchannel) ?? null;
  }

  /** The room chat hands its last turn over to a joined chat. */
  pass(key, now) {
    const turn = this.passable;
    const seat = this.joined.get(key);
    if (!seat || !turn || !this.#hearers(turn).includes(seat)) return { word: 'refused' };
    this.passable = null;
    this.at = now;
    const n = ++this.numbers;
    this.roomSeat.owes = null;
    seat.owes = seat.last = n;
    seat.isFree = false;
    this.#unhear(seat, turn);
    return { word: 'passed', turn: this.#give(seat, n, { ...turn, more: false, interrupted: null }, { now, handed: this.roomName() }) };
  }

  took(key, n) {
    return this.joined.get(key)?.pending.delete(n) ?? false;
  }

  waits(key, n) {
    const turn = this.joined.get(key)?.pending.get(n);
    if (turn) turn.isWaiting = true;
  }

  /** The joined chats whose work a turn has waited for so long that they should hear of it. Once for each turn. */
  takeBusyDue(now) {
    return [...this.joined.values()].filter(({ pending }) => {
      const due = [...pending.values()].filter(p => p.isWaiting && !p.isSaid && now - p.at >= this.k.roomBusyMs);
      for (const p of due) p.isSaid = true;
      return due.length > 0;
    });
  }

  /** Is a turn that they were told of still waiting for this joined chat's work? */
  isBusy(key) {
    return [...(this.joined.get(key)?.pending.values() ?? [])].some(p => p.isSaid);
  }

  /** A turn that a joined chat could not be given: it comes back for the room chat, as a list of none or one. */
  lost(key, n) {
    const seat = this.joined.get(key);
    const was = seat?.pending.get(n);
    if (!was) return [];
    seat.pending.delete(n);
    seat.given.delete(n);
    // That chat reads of it with its next turn, among what it had not read either, each in its place.
    const kept = seat.background;
    const itself = { speaker: speakerOf(was.turn.person), to: was.isForAll ? null : seat.name, text: was.turn.text, place: was.place };
    seat.background = { parts: [...was.background.parts, itself, ...kept.parts].sort((a, b) => a.place - b.place), left: was.background.left + kept.left };
    this.#trim(seat.background);
    // The rest of a cut "wait" is no other chat's to lose.
    if (was.turn.more && !was.isForAll) this.chains.set(was.turn.chain, { to: 'room', rule: 'rest' });
    // The question that it answered is open again, unless the chat took a later turn. One still on its way may be lost too.
    const later = [...seat.given].filter(m => m > n);
    if (later.every(m => seat.pending.has(m))) {
      if (later.length) seat.pending.get(later[0]).wasWaiting ||= was.wasWaiting;
      else seat.isWaiting ||= was.wasWaiting;
    }
    // After a lost "wait" the chat can't answer an older turn either.
    if (was.isForAll || seat.owes === n) {
      seat.owes = null;
      seat.last = 0; // nor say more of an answer by the number of a later "wait"
    }
    if (was.isForAll) return [];
    this.#unhear(this.roomSeat, was.turn); // it comes as a turn now
    return [{ ...was.turn, marks: [`not here: ${seat.name}`] }];
  }

  // ---- the background ----

  #hear(part, seats) {
    const place = ++this.heard;
    for (const { background } of seats) {
      background.parts.push({ ...part, place });
      this.#trim(background);
    }
  }

  #trim(heard) {
    let size = heard.parts.reduce((sum, p) => sum + p.text.length, 0);
    while (size > this.k.roomBackgroundChars) {
      size -= heard.parts.shift().text.length;
      heard.left++;
    }
  }

  // Words that a chat gets as a turn after all are no background of its.
  #unhear({ background: { parts } }, { person, text }) {
    const said = parts.findLastIndex(part => part.speaker === speakerOf(person) && part.text === text);
    if (said >= 0) parts.splice(said, 1);
  }

  /** What the room chat has still to read, once. */
  takeBackground() {
    const { parts, left } = this.roomSeat.background;
    this.roomSeat.background = noBackground();
    return { parts: parts.map(plainPart), left };
  }

  // ---- lines ----

  /** Must a line of this chat wait: for another's open question, or for an answer that another has still to give? */
  isBlocked(by) {
    if (!this.isShared) return false;
    const seat = this.#seat(by);
    const others = this.#seats.filter(other => other !== seat);
    if (this.question && this.question.by !== by) return true;
    if (others.some(other => other.owes && !other.isFree && other.last > (seat?.last ?? 0))) return true;
    return by === 'room' && !this.roomSeat.owes && others.some(other => other.owes !== null);
  }

  lineStarts({ by, ask }, now) {
    const seat = this.#seat(by);
    if (!this.isShared || !seat) return;
    this.at = now;
    this.playing = { by, hearers: this.#seats };
    seat.owes = null;
    // The next turn answers what this chat said last, so its question before this line is over.
    if (this.question?.by === by) this.question = null;
    this.cutAsk = null;
    if (ask) seat.isWaiting = true;
  }

  /** A line is over. `part` is what was heard of one that was cut: undefined for one that played to its end. */
  lineEnds({ by, ask, text, part }, now) {
    if (!this.isShared) return;
    this.at = now;
    // A line that began before a chat joined is no part of the room for that chat.
    if (this.playing?.by !== by) return;
    const { hearers } = this.playing;
    this.playing = null;
    const seat = this.#seat(by);
    const heard = part ?? text;
    if (heard) this.#hear({ speaker: this.#nameOf(seat), to: null, text: heard }, this.#seats.filter(other => other !== seat && hearers.includes(other)));
    if (!ask) return;
    if (part === undefined) this.question = { by, at: now };
    else this.cutAsk = { by, at: now };
  }

  /** A chat that just joined says hello: an open question takes no answer any more, and its chat has to ask again. */
  helloStarts() {
    this.question = null;
    this.cutAsk = null;
  }

  // Why a joined chat may not go by this number: it was not given it, or has a newer one. Null when it may.
  #numberWord(seat, after) {
    if (!seat) return 'off';
    if (!seat.given.has(after)) return 'unknown';
    return after < seat.newest ? 'held' : null;
  }

  /**
   * Why a joined chat may not say a line now, or null. It may say the answer it owes, and more lines of that answer until any
   * other chat has a newer turn to answer. `no-floor` is the link's word for a chat with no answer to give.
   */
  sayWord(key, after) {
    const seat = this.joined.get(key);
    const isNewest = () => this.#seats.every(other => other === seat || other.last < seat.last);
    return this.#numberWord(seat, after) ?? (seat.owes !== null || isNewest() ? null : 'no-floor');
  }

  /** May a joined chat act on this turn? */
  workingWord(key, after) {
    const seat = this.joined.get(key);
    return this.#numberWord(seat, after) ?? (seat.isWaiting ? 'waiting' : 'go on');
  }
}
