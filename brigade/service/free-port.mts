// The one source of a port that a test has to know before its listener opens on it. A port that the system offers and a
// test lets go is anyone's: another test file, in a process of its own, can be offered it next (GRIM-704). So each process
// holds a block of ports, by a listener on the block's first one that stays open until the process ends, and hands out
// the others, each once. The blocks lie below every system's ephemeral range, so no listener on port 0 and no
// connection gets a port in one, and away from the Incantation page's own (PAGE_PORTS in brigade/voice/page-port.ts).
// A test that can listen on port 0 itself needs none of this.

import net from 'node:net';

const ADDRESS = '127.0.0.1';
export const PORTS = { from: 10000, to: 19999 } as const;
export const BLOCK = 100;

/** A listener on this port, or undefined where another program has it, or Windows keeps it for itself. */
const listenerOn = (port: number) => new Promise<net.Server | undefined>((done, failed) => {
  const server = net.createServer();
  server.once('error', (problem: NodeJS.ErrnoException) => (problem.code === 'EADDRINUSE' || problem.code === 'EACCES' ? done(undefined) : failed(problem)));
  server.listen(port, ADDRESS, () => done(server));
});

/** The first port of the block that this process holds, and how far into it the next port is. */
let block: number = PORTS.from - BLOCK;
let next = BLOCK;

/** Holds the next block that no process holds. */
async function holdBlock() {
  for (block += BLOCK; block < PORTS.to; block += BLOCK) {
    const holder = await listenerOn(block);
    if (holder) return void holder.unref();
  }
  throw new Error(`no block of ports is left from ${PORTS.from} to ${PORTS.to}`);
}

async function take(): Promise<number> {
  for (;;) {
    if (next === BLOCK) {
      await holdBlock();
      next = 1;
    }
    const port = block + next++;
    // A program that is no test may have it.
    const probe = await listenerOn(port);
    if (!probe) continue;
    await new Promise(done => probe.close(done));
    return port;
  }
}

let turn: Promise<unknown> = Promise.resolve();
/** A port of 127.0.0.1 that no other test gets, in this process or another. */
export function freePort(): Promise<number> {
  const mine = turn.then(take);
  turn = mine.catch(() => {});
  return mine;
}
