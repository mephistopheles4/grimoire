// The ports that tests open their listeners on (free-port.mts), across processes, as the test files run.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import net from 'node:net';
import { createInterface } from 'node:readline';
import { PAGE_PORTS } from '../voice/page-port.ts';
import { BLOCK, PORTS, freePort } from './free-port.mts';
import { comes } from './wait.mts';

const MANY = 150; // more than one block

test('GRIM-704: no two test files get one port, however many each asks for, and each port is free to listen on', async t => {
  const code = `import { freePort } from ${JSON.stringify(new URL('./free-port.mts', import.meta.url).href)};
    const ports = [];
    for (let i = 0; i < ${MANY}; i++) ports.push(await freePort());
    console.log(JSON.stringify(ports));
    process.stdin.resume();`;
  // Each lives on until the ports are compared, as a test file does that still uses its own.
  const others = [0, 1, 2].map(() => spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['pipe', 'pipe', 'inherit'] }));
  t.after(() => others.forEach(other => other.kill()));
  const lines = others.map(other => once(createInterface(other.stdout), 'line'));
  // This process asks for all of its own at once.
  const own = await Promise.all(Array.from({ length: MANY }, () => freePort()));
  const all = [...own, ...(await comes(Promise.all(lines), 'the ports of the other processes')).flatMap(([line]) => JSON.parse(line) as number[])];
  assert.equal(all.length, 4 * MANY);
  assert.equal(new Set(all).size, all.length);
  assert.ok(all.every(port => port > PORTS.from && port <= PORTS.to));
  // The page's own ports lie below every system's ephemeral range, so these do too.
  assert.ok(PORTS.to < PAGE_PORTS.from);
  const server = net.createServer().listen(all[0], '127.0.0.1');
  await once(server, 'listening');
  server.close();
});

test('GRIM-704: a port that another program holds is passed over', async t => {
  let port = await freePort();
  // The one after a block's last is another block's, which another process may hold.
  while ((port + 1) % BLOCK === 0) port = await freePort();
  const holder = net.createServer().listen(port + 1, '127.0.0.1');
  await once(holder, 'listening');
  t.after(() => holder.close());
  assert.notEqual(await freePort(), port + 1);
});
