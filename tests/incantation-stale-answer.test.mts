// GRIM-602: a line written before the person's latest words is not played, even when those words were
// delivered while the session's own `idle` waited for them to finish. Each line here is a real say file, and
// each say the real command.

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { say } from '../skills/incantation/scripts/listen.mjs';
import { observeDir } from '../skills/incantation/scripts/lib.mjs';
import { LISTEN, rig, wait, cli, asked, quiet, spoken, until, HANG_MS } from './incantation-listen-fixture.mts';

const live = async (t: TestContext, text: string) => {
  const r = rig({ engineOptions: { text } });
  t.after(r.cleanup);
  const l = await r.start();
  t.after(() => l.stop());
  assert.match(await wait(r.home), /^ready /m);
  return r;
};
const HEX = '0123abcd';
const fileOf = (r: any) => join(observeDir(r.home), `say-${HEX}.txt`);
const write = (r: any, offset = 0) => {
  writeFileSync(fileOf(r), 'An answer to the older words.');
  const at = (Date.now() + offset + 0.5) / 1000; // a real file's time has parts of a millisecond
  utimesSync(fileOf(r), at, at);
};
const sayFile = (r: any) =>
  new Promise(res => {
    execFile(process.execPath, [LISTEN, 'say', HEX], { env: { ...process.env, HOME: r.home, USERPROFILE: r.home }, encoding: 'utf8', timeout: HANG_MS }, (_, out) => res(out));
  });

// Holds incantation C18.
test('GRIM-602: idle then say, with a turn spoken and delivered during the idle, holds the line, and one written after that turn plays', async t => {
  const r = await live(t, 'The skill needs to say so.');
  write(r, -1000);
  const relay = wait(r.home);
  r.push(1000, 34);
  r.push(3163, 15); // the person speaks; the line is already written
  const idle = cli(r.home, 'idle');
  await asked(r.home, 2); // the relay's wait and this one
  r.push(1000, 15);
  assert.match(await relay, /The skill needs to say so/);
  assert.equal(await idle, 'idle\n');
  assert.equal(await sayFile(r), 'say-held\n');
  assert.equal(existsSync(fileOf(r)), false, 'the held line\'s file is gone');
  assert.equal(r.player.plays.length, 0);
  write(r, 1000);
  assert.equal(await sayFile(r), 'speaking\n');
  assert.equal(r.player.plays.length, 1);
  // It is the last turn that counts, not the first.
  r.player.plays[0].end();
  await quiet(r);
  write(r, 1);
  const next = wait(r.home);
  r.push(1000, 60);
  r.turn();
  assert.match(await next, /The skill needs to say so/);
  assert.equal(await sayFile(r), 'say-held\n');
});

test('GRIM-602: "mhm" over a line holds no line written before it', async t => {
  const r = await live(t, 'Mhm.');
  r.push(1000, 34);
  assert.equal(await spoken(r, 'First line.'), 'speaking\n');
  write(r, -1000);
  r.push(3163, 15);
  r.push(1000, 15);
  assert.match(await wait(r.home), /"Mhm\."$/m);
  r.player.plays[0].end();
  await quiet(r);
  assert.equal(await sayFile(r), 'speaking\n');
});

// A listener from before the time was sent: it closes on any other say line, and answers a ping. `answers` false never answers a say.
async function oldListener(t: TestContext, answers: any) {
  const token = 'a'.repeat(64);
  const says: string[] = [];
  const server = createServer(socket => {
    socket.on('error', () => {});
    socket.once('data', d => {
      const [head] = d.toString('utf8').split('\n');
      if (head.startsWith('ping ')) return void socket.end('alive\n');
      says.push(head);
      if (!answers) return;
      if (/^say [0-9a-f]{64} \d{1,5}$/.test(head)) socket.end('speaking\n');
      else socket.destroy();
    });
  });
  t.after(() => new Promise(done => server.close(done)));
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  return { channel: { port: (server.address() as AddressInfo).port, token }, says };
}

test('GRIM-602: a listener still running from before the update is sent the line without its time', async t => {
  const { channel, says } = await oldListener(t, true);
  assert.equal(await say(channel, 'Hello.', HANG_MS, Date.now() as unknown as undefined), 'speaking\n');
  assert.equal(says.length, 2);
});

test('GRIM-602: a say that ran out of time is not sent again, so no line plays twice', async t => {
  const { channel, says } = await oldListener(t, false);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const said = say(channel, 'Hello.', HANG_MS, Date.now() as unknown as undefined);
  await until(() => says.length === 1, 'the listener has the line');
  t.mock.timers.tick(HANG_MS);
  assert.equal(await said, null);
  assert.equal(says.length, 1);
});
