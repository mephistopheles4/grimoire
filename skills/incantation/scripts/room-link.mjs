// The voice room's link, from the listener's side (GRIM-622; docs/spec/incantation/03-modules.md): one connection of the
// Brigade service on the token channel, with one JSON object a line each way. A line that is not one of its messages
// closes it. tests/voice-room-messages.json holds an example of each, for both sides.

import { LINK_LINE_MAX, readMessage } from './room.mjs';

/** `rest` is what came with the first line. `take` gets each message, and `gone` is called once, when the link has closed. */
export function openLink(socket, rest, { take, gone }) {
  let held = Buffer.alloc(0);
  let isOver = false;
  socket.setNoDelay(true);
  const send = message => {
    if (!isOver && !socket.destroyed) socket.write(`${JSON.stringify(message)}\n`);
  };
  const link = {
    send,
    answer: (id, word) => send({ type: 'answer', id, word }),
    /** The last message, and the link closes. */
    end(message) {
      send(message);
      isOver = true;
      socket.end();
    },
  };
  const read = d => {
    held = Buffer.concat([held, d]);
    for (let nl = held.indexOf(10); nl >= 0 && !isOver; nl = held.indexOf(10)) {
      const message = nl < LINK_LINE_MAX ? messageOf(held.subarray(0, nl)) : null;
      held = held.subarray(nl + 1);
      if (!message) return void socket.destroy();
      take(link, message);
    }
    if (held.length >= LINK_LINE_MAX) socket.destroy();
  };
  socket.on('data', read);
  socket.once('close', () => gone(link));
  if (rest.length) read(rest);
  return link;
}

const messageOf = bytes => {
  try {
    return readMessage(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
};
