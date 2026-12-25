// The voice room's rules, while a second chat is in it (GRIM-622; docs/spec/incantation/03-modules.md): which chat a
// turn is for, whose question is open, who may speak, and what each chat is told. Pure: time comes in with each call,
// and nothing here reads a clock, a file or the network. The listener hears (listener/hear.mjs), speaks (listener/speak.mjs)
// and holds the link (listener/joined.mjs).
//
// The key `room` is the room chat, the one that runs voice, and `joined` the chat that was brought in.

import { cleanText, isName } from './lib.mjs';

export const APPS = ['claude-code', 'codex', 'antigravity'];
export const LINK_VERSION = 1;
export const LINK_LINE_MAX = 256 * 1024;
/** The notice beside a turn in a group that may say yes to the room chat without its name (GRIM-668). */
export const NO_NAME_NEEDED = 'no name needed';
/** The notice under words of this computer's mic that were said while a guest's phone heard speech. */
export const MAY_BE_GUESTS = "may be a guest's";
const OWNER = 'the owner';
const otherOf = chat => (chat === 'room' ? 'joined' : 'room');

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
  invite: { id: isId, chat: v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v), name: v => isName(v) && /^[\p{L}\p{M}]+$/u.test(v), app: v => APPS.includes(v) },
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

/**
 * `name()` is the room chat's own name. A turn comes in as { text, guest: a guest's name or null for the owner, from: when
 * it began, isClosing, isWait, isUnsure: a guest's phone may have heard these words too, isFirst: said at the PC's own mic,
 * with no phone hearing speech, as the first turn right after the room chat's last line played to its end, backchannel, continued, chain,
 * more, interrupted, language }.
 */
export class Room {
  constructor({ knobs, name }) {
    this.k = knobs;
    this.roomName = name;
    this.numbers = 0; // the turns placed since voice started: a number is never used twice
    this.left = []; // the names of the chats that left
    this.empty();
  }

  empty() {
    this.chat = null;
    this.at = 0; // the last turn or line
    this.joinedAt = -Infinity;
    this.playing = null; // the chat whose line began while both were in
    this.owes = { room: null, joined: null }; // the turn that each has still to answer
    this.last = { room: 0, joined: 0 }; // the latest turn that each was to answer; the joined chat's goes back to 0 after `roomAnswerMs` with no turn and no line
    this.given = new Set(); // the numbers that the joined chat was given
    this.newest = 0; // and the highest of them, a lost one included: no older one is good again
    this.pending = new Map(); // and those it has not taken yet
    this.question = null; // { by, at }: the one open now
    this.cutAsk = null; // { by, at }: a question that was cut, until the next turn says who by
    this.waiting = { room: false, joined: false }; // asked, and no turn of the owner's has come since
    this.background = { room: { parts: [], left: 0 }, joined: { parts: [], left: 0 } };
    this.passable = null; // the last turn delivered to the room chat
    this.chains = new Map(); // where the first part of a cut turn went, and by which rule
    this.heard = 0; // the parts of the background so far: each keeps its place
  }

  nameOf(chat) {
    return chat === 'room' ? this.roomName() : this.chat.name;
  }

  /** A chat comes in. `isWaiting`: the room chat has asked the owner something, and has no answer yet. */
  join(chat, now, { isWaiting = false } = {}) {
    this.#emptyJoined();
    this.waiting.room = isWaiting;
    this.chat = chat;
    this.at = now;
    this.joinedAt = now;
  }

  /** The chat is out, and every word it has not taken is thrown away. */
  leave() {
    if (this.chat && !this.left.includes(this.chat.name)) this.left.push(this.chat.name);
    this.#emptyJoined();
  }

  // Everything but what the room chat has still to read.
  #emptyJoined() {
    const { room } = this.background;
    this.empty();
    this.background.room = room;
  }

  /** The link dropped: the chat is out, and the turns it had not taken come back for the room chat. */
  drop() {
    const items = [...this.pending.keys()].flatMap(n => this.lost(n));
    this.leave();
    return items;
  }

  tick(now) {
    if (this.question && now - this.question.at >= this.k.roomQuestionMs) this.question = null;
    if (now - this.at < this.k.roomAnswerMs) return;
    this.owes = { room: null, joined: null };
    this.last.joined = 0;
  }

  // ---- turns ----

  // Words that the joined chat may not get: a guest may have said them on the owner's mic, or they are from before it joined.
  #isKeptBack(turn) {
    return turn.isUnsure === true || turn.from < this.joinedAt;
  }

  #pick(turn, isGroup) {
    if (turn.guest !== null) return ['room', 'guest'];
    if (turn.isClosing) return ['room', 'whole'];
    if (turn.isWait) return ['both', 'whole'];
    if (this.#isKeptBack(turn)) return ['room', 'unsure'];
    const first = turn.continued ? this.chains.get(turn.chain) : undefined;
    if (first) return [first.to, first.rule === 'group' || first.rule === 'gone' ? first.rule : 'rest'];
    const names = [['room', this.roomName()], ...(this.chat ? [['joined', this.chat.name]] : [])];
    const said = names.filter(([, name]) => isAddressed(turn.text, name));
    if (said.length) return [this.#opener(turn.text, said), 'name'];
    if (this.#goneName(turn)) return ['room', 'gone'];
    if (isGroup) return ['room', 'group'];
    return this.#asker(turn.from) === 'joined' ? ['joined', 'answer'] : ['room', 'no-name'];
  }

  // The chat that this turn names, when it has left.
  #goneName(turn) {
    return this.left.find(name => name !== this.chat?.name && isAddressed(turn.text, name));
  }

  // Of two chats named in one turn, the one whose name comes first.
  #opener(text, said) {
    const at = name => text.toLowerCase().indexOf(name.toLowerCase());
    return said.reduce((a, b) => (at(b[1]) < at(a[1]) ? b : a))[0];
  }

  /** Places one kept turn: which chat it is for, by which rule, and what that chat is told beside the words. */
  place(turn, { now, isGroup, isProactive }) {
    this.tick(now);
    this.at = now;
    const n = ++this.numbers;
    let [to, rule] = this.#pick(turn, isGroup);
    const isOwner = turn.guest === null;
    const isKeptBack = this.#isKeptBack(turn);
    // Sounds of listening are no request: both chats may read of them, and nothing changes.
    if (turn.backchannel) to = 'none';
    const marks = [];
    if (this.chat && !isOwner && isAddressed(turn.text, this.chat.name)) marks.push(`asked for ${this.chat.name}`);
    const gone = isOwner && this.#goneName(turn);
    if (gone) marks.push(`not here: ${gone}`);
    // Only here, and at `isAnswer` below, is a yes in a group let off the name. Words that may be a guest's have the rule `unsure`.
    const isNameless = rule === 'group' && turn.isFirst === true && !turn.backchannel;
    if (!this.chat && isNameless) marks.push(NO_NAME_NEEDED);
    if (!this.chat || to === 'none') {
      if (this.chat) this.#hear({ speaker: isOwner ? OWNER : `${turn.guest}, a guest`, to: null, text: turn.text }, isKeptBack ? 'room' : undefined);
      return { n, to, rule, answers: false, marks };
    }
    // Words that a guest may have said are for the room chat only by its name, and hold the joined chat by that one's.
    const isUnsure = turn.isUnsure === true && rule === 'unsure';
    if (isUnsure && isAddressed(turn.text, this.chat.name)) this.waiting.joined = true;
    const isNobodys = rule === 'group' || (isUnsure && !isAddressed(turn.text, this.roomName()));
    if (turn.more) this.chains.set(turn.chain, { to, rule: isNobodys ? 'group' : rule });

    // One that is kept back can answer the room chat alone, and leaves the joined chat's question open.
    const isTheirs = (this.question ?? this.cutAsk)?.by === 'joined';
    const asker = isKeptBack && isTheirs ? null : this.#answers(to, isOwner, turn.from);
    const isAnswer = isNameless && asker === 'room';
    if (isAnswer) marks.push(NO_NAME_NEEDED);
    const isCounted = isAnswer || (!isNobodys && rule !== 'gone'); // may it answer a question?
    const answered = isCounted ? asker : null; // the chat whose question this turn answers
    const wasWaiting = this.waiting.joined;
    if (answered === 'room') marks.unshift('answers your question');
    if (isOwner && isCounted) for (const chat of ['room', 'joined']) if ((to === chat || to === 'both') && !(isKeptBack && chat === 'joined')) this.waiting[chat] = false;

    const isAsked = isOwner ? rule !== 'whole' && (!isNobodys || isProactive) : isProactive || isAddressed(turn.text, this.roomName());
    if (to !== 'both' && isAsked) {
      this.owes[to] = n;
      this.last[to] = n;
    }
    if (to !== 'both' && !(isKeptBack && to === 'room')) this.#hear({ speaker: isOwner ? OWNER : `${turn.guest}, a guest`, to: rule === 'group' ? null : this.nameOf(to), text: turn.text }, otherOf(to));
    const placed = { n, to, rule, answers: answered !== null, marks };
    return to === 'room' ? placed : { ...placed, turn: this.#give(n, turn, { now, answers: answered === 'joined', isBoth: to === 'both', wasWaiting }) };
  }

  // The chat whose question a turn of the owner's, begun at `from`, can answer. One that began after a question was cut does not answer it.
  #asker(from) {
    return this.cutAsk && !(from > this.cutAsk.at) ? this.cutAsk.by : this.question?.by;
  }

  // The chat whose open question the owner's turn answers, or null. One turn of theirs closes it, whoever it is for.
  #answers(to, isOwner, from) {
    const by = this.#asker(from);
    this.cutAsk = null;
    if (!isOwner) return null;
    this.question = null;
    return by !== undefined && (to === by || to === 'both') ? by : null;
  }

  // The joined chat's turn, as the link carries it, with the background so far.
  #give(n, turn, { now, answers = false, handed = null, isBoth = false, wasWaiting = this.waiting.joined }) {
    const background = this.background.joined;
    this.background.joined = { parts: [], left: 0 };
    this.given.add(n);
    this.newest = n;
    this.pending.set(n, { turn, background, place: ++this.heard, wasWaiting, isBoth, at: now, isWaiting: false });
    return {
      type: 'turn', n, heard: turn.text, background: background.parts.map(plainPart), left: background.left,
      answers, more: turn.more === true, handed, interrupted: turn.interrupted ?? null, language: turn.language ?? null,
    };
  }

  /** What the last delivery gave the room chat: the last request in it is the one it can hand over. */
  delivered(turns) {
    this.passable = turns.findLast(turn => !turn.backchannel) ?? null;
  }

  /** The room chat hands its last turn over. */
  pass(now) {
    const turn = this.passable;
    if (!this.chat || !turn || turn.guest !== null || this.#isKeptBack(turn)) return { word: 'refused' };
    this.passable = null;
    this.at = now;
    const n = ++this.numbers;
    this.owes = { room: null, joined: n };
    this.last.joined = n;
    this.#unhear('joined', turn.text);
    return { word: 'passed', turn: this.#give(n, { ...turn, more: false, interrupted: null }, { now, handed: this.roomName() }) };
  }

  took(n) {
    return this.pending.delete(n);
  }

  waits(n) {
    if (this.pending.has(n)) this.pending.get(n).isWaiting = true;
  }

  /** Is a turn waiting for the joined chat's work so long that the owner should hear of it? Once for each turn. */
  takeBusyDue(now) {
    const due = [...this.pending.values()].filter(p => p.isWaiting && !p.isSaid && now - p.at >= this.k.roomBusyMs);
    for (const p of due) p.isSaid = true;
    return due.length > 0;
  }

  /** Is a turn that the owner was told of still waiting for the joined chat's work? */
  get isBusy() {
    return [...this.pending.values()].some(p => p.isSaid);
  }

  /** A turn that the joined chat could not be given: it comes back for the room chat, as a list of none or one. */
  lost(n) {
    const was = this.pending.get(n);
    if (!was) return [];
    this.pending.delete(n);
    this.given.delete(n);
    // The joined chat reads of it with its next turn, among what it had not read either, each in its place.
    const kept = this.background.joined;
    const itself = { speaker: OWNER, to: was.isBoth ? null : this.chat.name, text: was.turn.text, place: was.place };
    this.background.joined = { parts: [...was.background.parts, itself, ...kept.parts].sort((a, b) => a.place - b.place), left: was.background.left + kept.left };
    this.#trim(this.background.joined);
    if (was.turn.more) this.chains.set(was.turn.chain, { to: 'room', rule: 'rest' });
    // The question that it answered is open again, unless the joined chat took a later turn. One still on its way may be lost too.
    const later = [...this.given].filter(m => m > n);
    if (later.every(m => this.pending.has(m))) {
      if (later.length) this.pending.get(later[0]).wasWaiting ||= was.wasWaiting;
      else this.waiting.joined ||= was.wasWaiting;
    }
    // After a lost "wait" the joined chat can't answer an older turn either.
    if (was.isBoth || this.owes.joined === n) {
      this.owes.joined = null;
      this.last.joined = 0; // nor say more of an answer by the number of a later "wait"
    }
    if (was.isBoth) return [];
    this.#unhear('room', was.turn.text); // it comes as a turn now
    return [{ ...was.turn, marks: [`not here: ${this.chat.name}`] }];
  }

  // ---- the background ----

  #hear(part, chat) {
    const place = ++this.heard;
    for (const to of chat ? [chat] : ['room', 'joined']) {
      this.background[to].parts.push({ ...part, place });
      this.#trim(this.background[to]);
    }
  }

  #trim(heard) {
    let size = heard.parts.reduce((sum, p) => sum + p.text.length, 0);
    while (size > this.k.roomBackgroundChars) {
      size -= heard.parts.shift().text.length;
      heard.left++;
    }
  }

  // Words of the owner's that a chat gets as a turn after all are no background of its.
  #unhear(chat, text) {
    const { parts } = this.background[chat];
    const said = parts.findLastIndex(part => part.speaker === OWNER && part.text === text);
    if (said >= 0) parts.splice(said, 1);
  }

  takeBackground(chat) {
    const taken = this.background[chat];
    this.background[chat] = { parts: [], left: 0 };
    return { parts: taken.parts.map(plainPart), left: taken.left };
  }

  // ---- lines ----

  /** Must a line of this chat wait: for the other's open question, or for an answer that the other has still to give? */
  isBlocked(by) {
    if (!this.chat) return false;
    const other = otherOf(by);
    if (this.question?.by === other) return true;
    if (this.owes[other] && this.last[other] > this.last[by]) return true;
    return by === 'room' && !this.owes.room && this.owes.joined !== null;
  }

  lineStarts({ by, ask }, now) {
    if (!this.chat) return;
    this.at = now;
    this.playing = by;
    this.owes[by] = null;
    this.cutAsk = null;
    if (ask) this.waiting[by] = true;
  }

  /** A line is over. `part` is what was heard of one that was cut: undefined for one that played to its end. */
  lineEnds({ by, ask, text, part }, now) {
    if (!this.chat) return;
    this.at = now;
    // A line that began before the chat joined is no part of the room.
    if (this.playing !== by) return;
    this.playing = null;
    const heard = part ?? text;
    if (heard) this.#hear({ speaker: this.nameOf(by), to: null, text: heard }, otherOf(by));
    if (!ask) return;
    if (part === undefined) this.question = { by, at: now };
    else this.cutAsk = { by, at: now };
  }

  // Why the joined chat may not go by this number: it was not given it, or has a newer one. Null when it may.
  #numberWord(after) {
    if (!this.chat) return 'off';
    if (!this.given.has(after)) return 'unknown';
    return after < this.newest ? 'held' : null;
  }

  /**
   * Why the joined chat may not say a line now, or null. It may say the answer it owes, and more lines of that answer until the
   * room chat has a newer turn to answer. `no-floor` is the link's word for a chat with no answer to give.
   */
  sayWord(after) {
    return this.#numberWord(after) ?? (this.owes.joined !== null || this.last.joined > this.last.room ? null : 'no-floor');
  }

  /** May the joined chat act on this turn? */
  workingWord(after) {
    return this.#numberWord(after) ?? (this.waiting.joined ? 'waiting' : 'go on');
  }
}
