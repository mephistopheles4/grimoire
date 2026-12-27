// The line to a listener's holder: the program that ran `listen.mjs start pipe`
// and alone hears and speaks through it (docs/spec/incantation/03-modules.md). One JSON object a
// line, UTF-8, over the listener's own standard input and output, so no heard
// word and no line to be spoken is in a file or on a command line.
//
//   from the holder   { "id", "do" }, and for "say" a "text" and, if wanted, "end": true, and "ask": true for one that
//                     wants a yes, and "seen": how many answers to "wait" the holder had when it sent the line;
//                     for "progress" a "text" and a "plain", the line for a room with other people in it;
//                     for "idle" "beforeSay": true for one asked right before a line;
//                     for "pass" and "remove" a "chat", the name of the joined chat, which may be left out with one in
//   to the holder     { "phone" } first, once the listener is up: the phone pipe's address and token, or null
//                     with none (docs/spec/incantation/03-modules.md); then { "id", "answer" } for each, a "wait" also with
//                     "tag", its speaker's tag or null for the PC's mic; and { "ended": "<reason>" } as the last line.
//                     With other chats in the voice room (room.mjs), { "joined": { "turn": { "to", "text", "tag", "isHanded" } } }
//                     as a turn goes to one of them, { "joined": { "lost": { "text", "tag" } } } as one it did not get comes back,
//                     and { "joined": { "line": { "who", "text" } } } as it says a line: for the page alone
//
// A line that is none of these, or over 16 KiB, is dropped without an answer.

import { EventEmitter } from 'node:events';

const LINE_MAX = 16 * 1024;
const FLUSH_MS = 500; // a holder that reads nothing keeps the listener no longer than this
const VERBS = new Set(['wait', 'say', 'progress', 'idle', 'working', 'mute', 'mute-end', 'unmute', 'mute-voice', 'unmute-voice', 'dip-off', 'dip-on', 'reload', 'preview', 'pass', 'remove', 'stop']);

const isId = id => Number.isSafeInteger(id) || (typeof id === 'string' && id.length > 0 && id.length <= 64);

/** One line from the holder as { id, verb, text, untilOver, ask, seen, chat, beforeSay }, or null when it is none of the known ones. */
export function readAsk(bytes) {
  let given;
  try {
    given = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
  if (given === null || typeof given !== 'object' || !isId(given.id) || !VERBS.has(given.do)) return null;
  if (given.do === 'preview') {
    if (typeof given.text !== 'string' || given.text.length > 128) return null;
    return { id: given.id, verb: 'preview', text: given.text };
  }
  if (given.do === 'progress') {
    if (typeof given.text !== 'string' || typeof given.plain !== 'string') return null;
    return { id: given.id, verb: 'progress', text: given.text, plain: given.plain };
  }
  if (given.do === 'pass' || given.do === 'remove') {
    if (given.chat !== undefined && (typeof given.chat !== 'string' || given.chat.length > 64)) return null;
    return { id: given.id, verb: given.do, chat: given.chat };
  }
  if (given.do === 'idle') return { id: given.id, verb: 'idle', beforeSay: given.beforeSay === true };
  if (given.do !== 'say') return { id: given.id, verb: given.do };
  if (typeof given.text !== 'string' || ![given.end, given.ask].every(mark => [undefined, true, false].includes(mark))) return null;
  if (given.seen !== undefined && !(Number.isSafeInteger(given.seen) && given.seen >= 0)) return null;
  return { id: given.id, verb: 'say', text: given.text, untilOver: given.end === true, ask: given.ask === true, seen: given.seen ?? Infinity };
}

/** The holder at the other end of `input` and `output`.
 *  `gone` rejects with `error` once it has closed its side. */
export function openHolder({ input, output, error = new Error('gone') }) {
  const open = new Set(); // asks with no answer yet
  const early = []; // asks that came before the listener was up
  let take = ask => {
    early.push(ask);
    if (ask.verb !== 'stop') return;
    ask.last = 'stopped\n';
    close(); // a stop ends the start as a closed input does
  };
  let ended = false;
  let closed = false;
  let leave;
  const gone = new Promise((_, reject) => (leave = reject));
  gone.catch(() => {});
  const close = () => {
    closed = true;
    leave(error);
  };

  const send = (line, done = () => {}) => {
    if (output.destroyed) return done();
    output.write(`${JSON.stringify(line)}\n`, done);
  };

  // An ask has the face of a connection on the channel, as far as the listener uses
  // one: `end` answers it, once, and then it is closed. `last` is its answer when the
  // listener ends first.
  const makeAsk = given => {
    const ask = Object.assign(new EventEmitter(), given, { last: null, destroyed: false });
    ask.end = text => {
      if (ask.destroyed) return;
      ask.destroyed = true;
      open.delete(ask);
      send(ask.verb === 'wait' ? { id: ask.id, answer: text, tag: ask.tag ?? null } : { id: ask.id, answer: text.trim() });
      ask.emit('close');
    };
    open.add(ask);
    return ask;
  };

  let parts = [];
  let size = 0; // over LINE_MAX: the rest of this line is thrown away
  const add = piece => {
    size += piece.length;
    if (size <= LINE_MAX) parts.push(piece);
    else parts = [];
  };
  input.on('data', data => {
    let from = 0;
    for (let nl = data.indexOf(10); nl >= 0; nl = data.indexOf(10, from)) {
      add(data.subarray(from, nl));
      const given = size <= LINE_MAX ? readAsk(Buffer.concat(parts)) : null;
      parts = [];
      size = 0;
      from = nl + 1;
      if (given && !ended) take(makeAsk(given));
    }
    add(data.subarray(from));
  });
  for (const event of ['end', 'close', 'error']) input.on(event, close);
  for (const event of ['close', 'error']) output.on(event, close);

  return {
    gone,
    get closed() {
      return closed;
    },
    /** The phone pipe's address and token, or null: once, before any answer. */
    phone(at) {
      if (!ended) send({ phone: at ?? null });
    },
    /** What a joined chat was told or says, as it happens: { turn: { to, text, tag, isHanded } }, { lost: { text, tag } } or { line: { who, text } }. */
    joined(what) {
      if (!ended) send({ joined: what });
    },
    /** Every ask goes to `fn` from here, those that came early first. */
    listen(fn) {
      take = fn;
      for (const ask of early.splice(0)) fn(ask);
    },
    /** The last line. What is still open is answered first. Resolves once it is written. */
    async end(reason) {
      if (ended) return;
      ended = true;
      for (const ask of [...open]) if (ask.last !== null) ask.end(ask.last);
      let timer;
      await Promise.race([new Promise(r => send({ ended: reason }, () => r())), new Promise(r => (timer = setTimeout(r, FLUSH_MS)))]);
      clearTimeout(timer);
    },
  };
}
