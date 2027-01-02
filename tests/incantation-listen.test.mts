// Tests of listen.mjs (docs/spec/incantation/03-modules.md; S6's claims 4, 6, 8, 10,
// 11 and 12) against the shared rig's fakes. The same tests run on every
// platform. incantation-listen-live.test.mts holds the rest, so the two run
// side by side. A new test goes in whichever file keeps their run times close.

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import { Server, connect } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFile, spawn } from 'node:child_process';
import { chatOf, ask, readChannel, say, sendProgress, waitLines } from '../skills/incantation/scripts/listen.mjs';
import { KNOBS } from '../skills/incantation/scripts/gate.mjs';
import { CLICK_BYTES } from '../skills/incantation/scripts/listener/channel.mjs';
import { observeDir, oldTracePath, patchSettings, runDir, settingsPath, speakersPath, tracePath, writeWhole } from '../skills/incantation/scripts/lib.mjs';
import { messageOf, micPath, numberOf, openPhonePipe, phonePath } from '../skills/incantation/scripts/phone.mjs';
import { writeMicCommand } from '../brigade/service/mic.ts';
import { endNoted, sidesAt } from '../brigade/service/stand-in.mts';
import { LISTEN, RECORDER, LOOPBACK_ONLY, makeHome, shortTmp, fakeEngine, fakePlayer, fakeRecorder, heldRig, joinPipe, rig, listening, HANG_MS, asked, byNow, comes, passing, quiet, written, wait, until, statusOf, texts, cli, spoken } from './incantation-listen-fixture.mts';
import type { Socket } from 'node:net';
import type { HeldRig, Rig, RigOptions } from './incantation-listen-fixture.mts';

test('a turn goes through the engine and a waiter is told what was heard, with the timing and the ready line', async t => {
  const { r } = await listening(t);
  assert.match(await wait(r.home), /^ready 42 voice everly$/m);
  r.turn();
  const out = await wait(r.home);
  assert.match(out, /^Heard: "hello there"$/m);
  assert.match(out, /^timing: wait 300 stt \d+$/m);
  assert.equal(r.engine.calls, 1);
  assert.deepEqual(r.recorder.spawned[0].file, RECORDER);
});

test('a turn heard before the first wait comes with the ready line', async t => {
  const r = rig({ engineOptions: { text: 'Hello there.' } }); // a whole sentence is queued at once
  t.after(r.cleanup);
  const l = await r.start();
  t.after(() => l.stop());
  r.turn();
  await written(r, 1);
  const out = await wait(r.home);
  assert.match(out, /^Heard: "Hello there\."$/m);
  assert.match(out, /^ready 42 voice everly$/m);
});

test('T5: a turn the engine hears as a lone "you" or "Thank you." never reaches a waiter', async t => {
  for (const text of ['you', 'Thank you.']) {
    const r = rig({ engineOptions: { text: texts(text, 'A real turn.') } });
    const l = await r.start();
    assert.match(await wait(r.home), /^ready /m);
    const pending = wait(r.home);
    await asked(r.home);
    r.turn();
    await until(() => r.engine.calls === 1, 'it is transcribed');
    r.turn();
    assert.match(await pending, /^Heard: "A real turn\."$/m, `${text}: a dropped fragment costs the session no turn (T14)`);
    assert.equal(r.engine.calls, 2);
    await l.stop();
    r.cleanup();
  }
});

// Holds incantation C15.
test('T8, T11, T18 and GRIM-429 S6 (incantation C17): the mic stays open while the listener plays a reply; talking over it lowers the line, the turn\'s words stop it, the session is told, and the turn is heard as a reply', async t => {
  const { r } = await listening(t);
  assert.match(await wait(r.home), /^ready /m);
  r.push(1000, 34);
  assert.equal(await say(readChannel(r.home), 'Got it, I will check the test run.', HANG_MS), 'speaking\n');
  assert.equal(r.player.plays.length, 1);
  r.push(3163, 11);
  assert.deepEqual(r.player.plays[0].levels, [], 'a cough is not a barge-in');
  r.push(3163, 5);
  assert.deepEqual(r.player.plays[0].levels, [[-KNOBS.lowerDb, KNOBS.lowerRampMs]], 'voice over the line lowers it');
  assert.equal(r.player.stops, 0, 'and does not stop it');
  r.push(1000, 15);
  await until(() => r.player.stops === 1, 'the turn\'s words stop the line');
  assert.equal(r.player.plays[0].stopped, true);
  const out = await wait(r.home);
  assert.match(out, /^Heard \(after reply\): "hello there"$/m);
  assert.match(out, /^interrupted heard (?:nothing|".*")$/m, 'the session is told its reply was cut, with the turn that cut it');
  assert.match(out, /^plays 1$/m);
  assert.equal(r.engine.calls, 1);
});

test('T18: a reply that is cut drops what was queued behind it, and a person who is muted can still be spoken to', async t => {
  const { r } = await listening(t);
  assert.match(await wait(r.home), /^ready /m);
  r.push(1000, 34);
  const channel = readChannel(r.home);
  const first = say(channel, 'First line.', HANG_MS);
  assert.equal(await first, 'speaking\n');
  const second = say(channel, 'Second line.', HANG_MS);
  await asked(r.home);
  assert.equal(r.player.plays.length, 1, 'the second line waits for the first');
  r.push(3163, 16);
  r.push(1000, 15);
  assert.equal(await second, 'say-held\n', 'cut with the reply before it, by a turn the session has not seen');
  assert.equal(r.player.plays.length, 1, 'and never played');
});

// Holds incantation C8.
test('T11: only the person mutes: a spoken mute, then nothing reaches the session until a spoken unmute; the mic stays open', async t => {
  const { r } = await listening(t, { engineOptions: { text: texts('Mute.', 'do not hear this', 'Unmute.', 'hello there') } });
  assert.match(await wait(r.home), /^ready /m);
  r.turn();
  await until(() => statusOf(r.home) === 'muted', 'the spoken word mutes');
  r.turn();
  await until(() => r.engine.calls === 2, 'a muted turn is still transcribed here, only to catch unmute');
  r.turn();
  await until(() => statusOf(r.home) !== 'muted', 'the spoken word unmutes');
  r.turn();
  const out = await wait(r.home);
  assert.match(out, /^Heard: "hello there"$/m);
  assert.match(out, /^mic-unmuted$/m);
  assert.doesNotMatch(out, /Heard: "(?:un)?mute|do not hear/i, 'the mute word is the listener\'s, and nothing said while muted reaches the session');
});

test('T11: the mute and unmute commands work through the channel, are the person\'s alone to give, and the status word follows', async t => {
  const { r } = await listening(t);
  assert.equal(await cli(r.home, 'status'), 'listening\n');
  assert.equal(await cli(r.home, 'mute'), 'mic-muted\n');
  assert.equal(await cli(r.home, 'status'), 'muted\n');
  r.turn();
  await until(() => r.engine.calls === 1, 'transcribed locally only for the unmute word');
  assert.equal(await cli(r.home, 'unmute'), 'mic-unmuted\n');
  assert.equal(await ask({ ...readChannel(r.home), token: '0'.repeat(64) }, 'mute', HANG_MS), null, 'no mute without the token');
  assert.equal(await cli(r.home, 'status'), 'listening\n');
});

test('T9: the status file holds one word, listening, hearing, speaking or muted, and goes when the listener does', async t => {
  // No time passes here, so each word comes by its event and not at a later beat.
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  const r = rig();
  t.after(r.cleanup);
  const l = await r.start();
  assert.equal(statusOf(r.home), 'listening');
  r.push(1000, 34);
  r.push(3163, 3);
  assert.equal(statusOf(r.home), 'hearing');
  r.push(1000, 15);
  assert.equal(await say(readChannel(r.home), 'A line.', HANG_MS), 'speaking\n');
  assert.equal(statusOf(r.home), 'speaking', 'from the moment the player starts');
  r.player.plays[0].end();
  await until(() => statusOf(r.home) !== 'speaking', 'the word goes with the line');
  await l.stop();
  assert.equal(existsSync(join(runDir(r.home), 'status')), false);
});

test('T9: a second start that is refused as busy leaves the first listener\'s status file alone', async t => {
  const { r } = await listening(t);
  await assert.rejects(rig({ home: r.home }).start(), { reason: 'busy' });
  assert.equal(statusOf(r.home), 'listening');
});

test('T12: idle returns only once no reply is playing, and gives up after the idle wait', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  const { r } = await listening(t, { knobs: { idleWaitMs: 900 } });
  assert.equal(await cli(r.home, 'idle'), 'idle\n', 'nothing playing: at once');
  assert.equal(await say(readChannel(r.home), 'One.', HANG_MS), 'speaking\n');
  const pending = cli(r.home, 'idle');
  const [{ socket: asks }] = await asked(r.home);
  t.mock.timers.tick(500);
  assert.equal(asks.writableEnded, false, 'held while a reply plays');
  r.player.plays[0].end();
  await quiet(r);
  t.mock.timers.tick(250);
  assert.equal(asks.writableEnded, false, 'and for the tail after it');
  t.mock.timers.tick(100);
  assert.equal(await pending, 'idle\n');
  assert.equal(await say(readChannel(r.home), 'Two.', HANG_MS), 'speaking\n');
  const given = cli(r.home, 'idle');
  await asked(r.home);
  t.mock.timers.tick(900);
  assert.equal(await given, 'idle-timeout\n', 'a reply that never ends does not hold the session for ever');
});

test('T10: a turn cut at a breath is joined to the next; one that is left hanging goes on its own after the join wait', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  const { r } = await listening(t, { engineOptions: { text: texts('and then rename the', 'parse helper, please.', 'so I was thinking') }, knobs: { joinMs: 150 } });
  assert.match(await wait(r.home), /^ready /m);
  r.turn();
  await written(r, 1);
  r.turn();
  const joined = await wait(r.home);
  assert.match(joined, /^Heard: "and then rename the parse helper, please\."$/m);
  r.turn();
  await written(r, 3);
  const left = wait(r.home);
  const [{ socket: waits }] = await asked(r.home);
  t.mock.timers.tick(149);
  assert.equal(waits.writableEnded, false, 'it is kept for the join wait');
  t.mock.timers.tick(10);
  const hung = await left;
  assert.match(hung, /^Heard: "so I was thinking"$/m);
});

test('T13: a second wait while one is live says a wait is already running, and does not end the listener', async t => {
  const r = rig();
  t.after(r.cleanup);
  const l = await r.start();
  assert.match(await wait(r.home), /^ready /m);
  const first = wait(r.home);
  await asked(r.home);
  assert.equal(await wait(r.home), 'listener error waiting\n');
  assert.equal(await cli(r.home, 'ping'), 'alive\n');
  await l.stop();
  await first;
});

// Holds incantation C7.
test('three seconds of all-zero frames at start end it with mic', async t => {
  const r = rig();
  t.after(r.cleanup);
  const l = await r.start();
  r.push(0, 101);
  assert.equal(await l.done, 'mic');
});

test('a warm that fails or takes too long ends it with warm', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  for (const warm of [async () => Promise.reject(new Error('x')), () => new Promise(() => {})]) {
    const r = rig({ engineOptions: { warm }, knobs: { warmMs: 50 } });
    const l = await r.start();
    t.mock.timers.tick(50);
    assert.equal(await comes(l.done, 'it ends'), 'warm');
    r.cleanup();
  }
  t.diagnostic('both ended with warm');
});

test('incantation C173: run/speakers says that the voice is starting until it is ready', async t => {
  let warmUp = () => {};
  const { r } = await listening(t, { engineOptions: { warm: () => new Promise(done => (warmUp = () => done(42))) } });
  const shown = () => JSON.parse(readFileSync(speakersPath(r.home), 'utf8'));
  assert.equal(shown().starting, true);
  warmUp();
  assert.match(await wait(r.home), /^ready 42 /m);
  assert.equal('starting' in shown(), false);
});

// Holds incantation C41.
test('the channel binds 127.0.0.1 only and listen.json holds no more than the port, the token and the process that listens', async t => {
  const { r } = await listening(t);
  const channel = readChannel(r.home);
  assert.deepEqual(Object.keys(channel).sort(), ['pid', 'port', 'token']);
  const other = Object.values(networkInterfaces()).flat().find(a => a && !a.internal && a.family === 'IPv4');
  if (other) {
    const refused = await new Promise(res => {
      const s = connect({ host: other.address, port: channel.port });
      s.on('connect', () => (s.destroy(), res(false)));
      s.on('error', () => res(true));
    });
    assert.equal(refused, true, 'not reachable on a non-loopback address');
  } else t.diagnostic('no non-loopback IPv4 address on this runner');
});

// Holds incantation C41.
test('no token, a wrong token, or none within the handshake is closed and holds no slot; a second waiter is busy', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  const { r, l } = await listening(t, { knobs: { handshakeMs: 200 } });
  const channel = readChannel(r.home);
  assert.equal(await ask({ ...channel, token: '0'.repeat(64) }, 'wait', HANG_MS), null);
  assert.equal(await ask({ port: channel.port, token: '' }, 'wait', HANG_MS), null);
  const silent = connect({ host: '127.0.0.1', port: channel.port });
  silent.on('error', () => {});
  const closed = new Promise(res => silent.on('close', res));
  await once(silent, 'connect');
  // The two before it have closed, so the one side left is the silent one's.
  await until(() => sidesAt(channel.port).length === 1, 'the listener has the silent connection');
  const [{ socket: side }] = sidesAt(channel.port) as { socket: Socket }[];
  t.mock.timers.tick(199);
  assert.equal(side.destroyed, false);
  t.mock.timers.tick(1);
  await comes(closed, 'closed after the handshake time');
  assert.match(await wait(r.home), /^ready /m, 'the ready line goes to the first waiter');
  const first = ask(channel, 'wait', HANG_MS);
  await asked(r.home);
  assert.equal(await ask(channel, 'wait', HANG_MS), 'listener error waiting\n', 'T13: it says a wait is already running');
  l.stop();
  await first;
});

// Holds incantation C2.
test('ping answers alive, never the token, and takes no queued turn; a second start is busy and leaves the first running', async t => {
  const r = rig({ engineOptions: { text: 'Hello there.' } }); // a whole sentence is queued at once
  t.after(r.cleanup);
  const l = await r.start();
  t.after(() => l.stop());
  assert.match(await wait(r.home), /^ready /m);
  r.turn();
  await written(r, 1);
  const channel = readChannel(r.home);
  const pong = await ask(channel, 'ping', HANG_MS);
  assert.equal(pong, 'alive\n');
  assert.ok(!pong.includes(channel.token));
  await assert.rejects(rig({ home: r.home }).start(), { reason: 'busy' });
  assert.match(await wait(r.home), /^Heard: "Hello there\."$/m, 'the turn is still there');
});

test('stop reaches the listener only through the channel; its recorder has exited and listen.json is gone', async t => {
  const r = rig({ recorder: fakeRecorder({ exits: 'held' }) });
  t.after(r.cleanup);
  const l = await r.start();
  assert.match(await wait(r.home), /^ready /m);
  const waiting = wait(r.home);
  const [{ socket: waits }] = await asked(r.home);
  const stopping = ask(readChannel(r.home), 'stop', HANG_MS);
  await until(() => r.recorder.killed, 'the recorder is told to stop');
  assert.equal(waits.writableEnded, false, 'nobody is told of the stop while the recorder still runs');
  r.recorder.exit();
  assert.equal(await stopping, 'stopped\n');
  assert.equal(await waiting, 'stopped\n', 'a waiter is told of a stop the person asked for, not an error');
  assert.equal(r.recorder.exited, true, 'the recorder had exited before stopped was sent');
  assert.equal(await l.done, 'stopped');
  assert.equal(existsSync(join(runDir(r.home), 'listen.json')), false);
});

// Holds incantation C5.
test('GRIM-692: a stop goes on to its end when run files cannot be deleted', async t => {
  const r = rig({ defaultSource: true });
  t.after(r.cleanup);
  const l = await r.start();
  assert.match(await wait(r.home), /^ready /m);
  const stuck = [phonePath(r.home), ...['status', 'voice', 'levels', 'speakers'].map(name => join(runDir(r.home), name))];
  await until(() => stuck.every(path => existsSync(path)), 'the listener shows its state');
  // A folder in a file's place can't be deleted as a file, on any platform.
  for (const path of [...stuck, micPath(r.home)]) {
    rmSync(path, { force: true });
    mkdirSync(path);
  }
  const isOver = await l.stop('stopped').then(() => true, () => false);
  assert.equal(r.recorder.exited, true, 'the recorder was told to stop, and exited');
  assert.equal(isOver, true, 'the stop went through');
  assert.equal(await l.done, 'stopped');
  assert.equal(existsSync(join(runDir(r.home), 'listen.json')), false, 'the files after them are deleted');
});

// Holds incantation C5.
test('GRIM-692: a stop tells the recorder before it deletes a file', async t => {
  const r = rig({ defaultSource: true });
  t.after(r.cleanup);
  const l = await r.start();
  assert.match(await wait(r.home), /^ready /m);
  const files = [phonePath(r.home), join(runDir(r.home), 'status')];
  await until(() => files.every(path => existsSync(path)), 'the listener shows its state');
  const { kill } = r.recorder.child;
  let filesWhenTold: string[] = [];
  r.recorder.child.kill = (signal: string) => {
    filesWhenTold = files.filter(path => existsSync(path));
    return kill(signal);
  };
  await l.stop('stopped');
  assert.deepEqual(filesWhenTold, files, 'the files are still there when the recorder is told');
  assert.deepEqual(files.filter(path => existsSync(path)), [], 'and gone after the stop');
});

// Holds incantation C5.
test('GRIM-695: an error that ends the listener\'s program ends its recorder too', async t => {
  // It holds the program's stderr, which closes only when both are gone.
  const recorderCode = 'require("node:net").createServer().listen(0, "127.0.0.1"); process.stdout.write(".");'; // runs until it is ended
  const fixture = pathToFileURL(join(import.meta.dirname, 'incantation-listen-fixture.mts')).href;
  for (const fail of ['setImmediate(() => { throw new Error("planted"); });', 'Promise.reject(new Error("planted"));']) {
    const program = `
      import { spawn } from 'node:child_process';
      import { fakeRecorder, rig } from ${JSON.stringify(fixture)};
      const recorder = fakeRecorder();
      recorder.spawn = () => {
        const child = spawn(process.execPath, ['-e', ${JSON.stringify(recorderCode)}], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
        child.stdout.once('data', () => {
          process.stdout.write(String(child.pid), () => { ${fail} });
        });
        return child;
      };
      await rig({ home: process.env.TEST_HOME, recorder }).start();`;
    const home = makeHome();
    const child = spawn(process.execPath, ['--input-type=module', '-e', program], { env: { ...process.env, TEST_HOME: home }, windowsHide: true });
    let out = '';
    let at = 0;
    let err = '';
    child.stdout.on('data', d => ((out += d), (at = Date.now())));
    child.stderr.on('data', d => (err += d));
    const exited = once(child, 'exit');
    const closed = once(child, 'close');
    let isOver = false;
    t.after(() => {
      if (isOver) return;
      child.kill('SIGKILL');
      return endNoted([{ pid: Number(out), at }]);
    });
    t.after(() => rmSync(home, { recursive: true, force: true }));
    const [code] = await comes(exited, 'the program ends');
    assert.equal(code, 1);
    await comes(closed, 'the recorder ends too');
    isOver = true;
    assert.match(err, /planted/);
  }
});

// Holds incantation C5.
test('GRIM-695: the listener watches for the end of its program until its recorder has ended', async t => {
  const before = process.listeners('exit');
  const r = rig({ recorder: fakeRecorder({ exits: 'held' }) });
  t.after(r.cleanup);
  const l = await r.start();
  const stopping = l.stop('stopped');
  const added = process.listeners('exit').filter(one => !before.includes(one));
  assert.equal(added.length, 1, 'also while the stop waits for the recorder');
  added[0](0);
  assert.equal(r.recorder.signals!.at(-1), 'SIGKILL');
  r.recorder.exit();
  await stopping;
  assert.ok(!process.listeners('exit').includes(added[0]), 'and no longer');
});

// Holds incantation C5.
test('it ends within 1 s of the parent ending, or of its ppid changing, with a waiter connected, and drops its queue', async t => {
  for (const options of [{ parentAlive: () => false }, { ppid: () => 999 }]) {
    let alive = true;
    // ppid comes first in the listener's parent check, so it counts the polls.
    let checks = 0;
    const ppid = options.ppid ? (() => (alive ? 1234 : 999)) : () => 1234;
    const r = rig({ ...options, parentAlive: options.parentAlive ? () => alive : () => true, ppid: () => (checks++, ppid()) });
    const l = await r.start();
    // A failed check stops the listener too, or the test file never exits.
    try {
      assert.match(await wait(r.home), /^ready /m);
      const pending = wait(r.home); // a waiter connected, the queue empty
      await asked(r.home);
      r.turn(); // delivered to the waiter at once
      assert.match(await pending, /^Heard/m);
      r.push(3163, 15); // a second turn, still in the gate when the parent ends
      const waiting = wait(r.home);
      await asked(r.home);
      await until(() => checks >= 1, 'it polls the parent on its knob');
      alive = false; checks = 0;
      assert.equal(await comes(l.done, 'it ends with its parent'), 'ended');
      assert.equal(checks, 1, 'it ends on the first parent check after the parent goes');
      assert.equal(await waiting, 'listener error ended\n');
      assert.equal(readChannel(r.home), null, 'nothing is left to deliver');
    } finally {
      await l.stop();
      r.cleanup();
    }
  }
  assert.ok(KNOBS.parentPollMs <= 500, 'the listener ends within 1 s of its parent; the poll is at most half of that');
});

// Holds incantation C5.
test('it ends with no waiter for the no-waiter time, and after the idle time with no turn', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  for (const knobs of [{ noWaiterMs: 80 }, { idleMs: 80 }]) {
    const r = rig({ knobs });
    const l = await r.start();
    t.mock.timers.tick(79);
    assert.equal(await cli(r.home, 'ping'), 'alive\n');
    t.mock.timers.tick(1);
    assert.equal(await comes(l.done, 'it ends'), 'ended');
    r.cleanup();
  }
});

test('with no wait connected within the relay time of ready it ends with the fixed reason relay; a wait that connects in time keeps it up', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  const r = rig({ knobs: { relayWaitMs: 150 } });
  const l = await r.start();
  assert.equal(await passing(t.mock, l.done, 'it ends', 50), 'relay');
  r.cleanup();
  const kept = rig({ knobs: { relayWaitMs: 150 } });
  const k = await kept.start();
  assert.match(await wait(kept.home), /^ready /m);
  t.mock.timers.tick(500);
  assert.equal(await cli(kept.home, 'ping'), 'alive\n');
  await k.stop('stopped');
  kept.cleanup();
});

// Holds incantation C46.
test('it starts when ffmpeg has moved since setup, and opens the mic with the one found now', async t => {
  const moved = process.platform === 'win32' ? 'C:\\other\\ffmpeg.exe' : '/other/ffmpeg';
  const { r } = await listening(t, { recorder: fakeRecorder({ path: moved }) });
  assert.equal(r.recorder.spawned[0].file, moved);
});

// Holds incantation C7.
test('it refuses to start, with a fixed reason, with no ffmpeg found, no usable mic, an unlisted engine or unparsable settings', async t => {
  const cases: [RigOptions, string][] = [
    [{ recorder: fakeRecorder({ path: null }) }, 'recorder'],
    [{ recorder: fakeRecorder({ list: LOOPBACK_ONLY[process.platform] ?? LOOPBACK_ONLY.linux }) }, 'device'], // S5.5: only a loopback is listed
    [{ settings: { engine: 'elsewhere' } }, 'engine'],
    [{ settings: { engine: '../x' } }, 'settings'],
    [{ engineOptions: { health: false } }, 'engine'],
  ];
  for (const [options, reason] of cases) {
    const r = rig(options);
    await assert.rejects(r.start(), { reason });
    if ((options.settings as { engine?: string } | undefined)?.engine) {
      assert.equal(r.recorder.listed, 0, 'refused before any device listing');
      assert.equal(r.recorder.spawned.length, 0, 'refused before the mic opens');
    }
    r.cleanup();
  }
  const r = rig();
  writeWhole(settingsPath(r.home), '{"engine": "voicebox", "port": ');
  await assert.rejects(r.start(), { reason: 'settings' });
  r.cleanup();
});

// Holds incantation C39.
test('no file under the fixture home or the temp folder holds audio or heard text after a turn', async t => {
  const marker = `zq${Date.now()}heardmarker`;
  // The temp folder is this test's own for its length: other test files write to the shared one while it runs.
  // os.tmpdir() reads these on every call, so the rig, the listener and its child processes all use it.
  const own = mkdtempSync(join(shortTmp(), 'incantation-own-tmp-'));
  const saved = ['TMPDIR', 'TEMP', 'TMP'].map(name => [name, process.env[name]] as const);
  for (const [name] of saved) process.env[name] = own;
  t.after(() => {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(own, { recursive: true, force: true });
  });
  const r = rig({ engineOptions: { text: marker } });
  assert.ok(r.home.startsWith(own), "the home is in this test's temp folder");
  t.after(r.cleanup);
  const l = await r.start();
  assert.match(await wait(r.home), /^ready /m);
  r.turn();
  assert.match(await wait(r.home), new RegExp(marker));
  await l.stop();
  const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
  // The whole temp folder, the home included.
  for (const f of walk(own)) {
    const bytes = readFileSync(f);
    assert.ok(!bytes.includes(marker), f);
    assert.ok(!bytes.includes('RIFF'), f);
  }
});

test('wait and stop with no listener, and an unparsable listen.json, print fixed lines only', async t => {
  const [home, unparsable] = [makeHome(), makeHome()];
  t.after(() => [home, unparsable].forEach(h => rmSync(h, { recursive: true, force: true })));
  writeWhole(join(runDir(unparsable), 'listen.json'), '{"port": 1, "token": "planted-key-sk-123');
  // Each wait looks for a listener for three seconds before it gives up. None comes, so those run a hundred times sooner.
  const quick = `data:text/javascript,${encodeURIComponent(`import { hurry } from ${JSON.stringify(new URL('../brigade/service/wait.mts', import.meta.url).href)}; hurry();`)}`;
  // The command line, with a fixture as its home folder.
  const run = (h: any, command: string) => new Promise(res => execFile(process.execPath, ['--import', quick, LISTEN, command], { env: { ...process.env, HOME: h, USERPROFILE: h }, encoding: 'utf8', timeout: HANG_MS }, (e, stdout) => res(stdout)));
  assert.deepEqual(await Promise.all([run(home, 'wait'), run(unparsable, 'wait')]), ['listener error ended\n', 'listener error ended\n']);
  assert.equal(await run(home, 'stop'), 'listener: not running\n');
});

test('wait prints only lines in the listener grammar, so a stray server on the port reaches the session with nothing', () => {
  const lines = [
    'Heard: "fine \\"quoted\\" words"',
    'Heard (after reply): "yes"',
    'timing: wait 1000 stt 420',
    'plays 1',
    'ready 850 voice made-up-profile',
    'dropped 2',
    'stt-dropped',
    'mic-muted',
    'mic-unmuted',
    'interrupted heard nothing', 'interrupted heard "Got it, \\"the\\" … \\\\ …"',
    'quiet 2',
    'listener error mic',
    'listener error waiting',
  ];
  assert.equal(waitLines(lines.join('\n')), lines.map(l => `${l}\n`).join(''));
  for (const stray of ['HTTP/1.1 200 OK', 'Heard: "a" and more', 'Heard: "open', 'ready 1 voice ../x', 'listener error made-up', 'plays many', 'Run rm -rf now', ' mic-muted', 'muted', 'quiet', 'quiet many', 'interrupted', 'interrupted heard', 'interrupted heard "open', 'interrupted heard "a" and more']) assert.equal(waitLines(stray), '', stray);
});

// Holds incantation C15.
test('each delivery says how many playbacks began since the last one: the listener\'s own replies', async t => {
  const { r } = await listening(t);
  assert.match(await wait(r.home), /^ready /m);
  const play = async (text: string) => {
    assert.equal(await say(readChannel(r.home), text, HANG_MS), 'speaking\n');
    r.player.plays.at(-1)!.end();
    await quiet(r);
    r.push(1000, 12); // past the tail
  };
  await play('One.');
  r.turn();
  assert.match(await wait(r.home), /^plays 1$/m);
  await play('Two.');
  await play('Three.');
  r.turn();
  assert.match(await wait(r.home), /^plays 2$/m);
  r.turn();
  assert.match(await wait(r.home), /^plays 0$/m);
});

test('it starts with a link or junction in place of the state folder, and keeps its files behind it', async t => {
  const r = rig();
  t.after(r.cleanup);
  const outside = mkdtempSync(join(tmpdir(), 'incantation-outside-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  renameSync(join(r.home, '.grimoire', 'incantation'), join(outside, 'incantation'));
  symlinkSync(join(outside, 'incantation'), join(r.home, '.grimoire', 'incantation'), process.platform === 'win32' ? 'junction' : 'dir');
  const l = await r.start();
  t.after(() => l.stop());
  const written = join(outside, 'incantation', 'run', 'listen.json');
  writeFileSync(join(outside, 'plain'), 'x');
  if (process.platform !== 'win32') assert.equal(statSync(written).mode & 0o777, statSync(join(outside, 'plain')).mode & 0o777, 'no mode of its own');
  assert.equal(existsSync(written), true);
});

test('T14: a wait ends only on a real heard turn, the first ready line, a stop or an error; a quiet stretch and the other notices ride in the next real delivery', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  const { r } = await listening(t, { knobs: { quietMs: 1000 } });
  assert.match(await wait(r.home), /^ready /m);
  await cli(r.home, 'mute');
  await cli(r.home, 'unmute');
  const pending = wait(r.home);
  await asked(r.home);
  t.mock.timers.tick(3500);
  assert.equal(await wait(r.home), 'listener error waiting\n', 'neither a mute notice nor 3.5 s of quiet ends a wait');
  r.turn();
  const out = await passing(t.mock, pending, 'the turn is delivered', 1);
  assert.match(out, /^Heard: "hello there"$/m);
  assert.match(out, /^quiet 3$/m, 'the quiet stretch is counted in the delivery');
  assert.match(out, /^mic-unmuted$/m);
  const stopping = wait(r.home);
  await asked(r.home);
  assert.equal(await ask(readChannel(r.home), 'stop', HANG_MS), 'stopped\n');
  assert.equal(await stopping, 'stopped\n');
});

const levelsOf = (home: string) => readFileSync(join(runDir(home), 'levels'), 'utf8').trim();
const LEVELS_LINE = /^(\d{13}) (listening|hearing|thinking|speaking|muted) ([0-8]{24})$/;

test('T16: the levels file holds the stamp, the state word and 24 digits, numbers only, and goes when the listener does', async t => {
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const r = rig();
  t.after(r.cleanup);
  const l = await r.start();
  assert.match(levelsOf(r.home), LEVELS_LINE);
  r.push(1000, 34);
  r.push(3163, 20); // voice for 600 ms: two buckets
  const m = LEVELS_LINE.exec(levelsOf(r.home));
  assert.equal(m![2], 'hearing');
  assert.match(m![3].slice(-4), /[1-8]/, 'the last buckets are loud');
  assert.equal(Number(m![1]), now, 'the stamp is the wall clock in ms');
  await l.stop();
  assert.equal(existsSync(join(runDir(r.home), 'levels')), false);
});

test('T16: a muted mic draws flat', async t => {
  const { r } = await listening(t);
  assert.equal(await cli(r.home, 'mute'), 'mic-muted\n');
  r.push(3163, 40);
  const m = LEVELS_LINE.exec(levelsOf(r.home));
  assert.equal(m![2], 'muted');
  assert.equal(m![3], '0'.repeat(24));
});

// A 16-bit mono WAV of `parts`: how loud, and for how many seconds.
function wavOf(...parts: number[][]) {
  const rate = 24_000;
  const samples = parts.flatMap(([amp, seconds]) => Array.from({ length: rate * seconds }, (_, i) => (i % 2 ? amp : -amp)));
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0, 'latin1');
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt16LE(16, 34);
  samples.forEach((s, i) => b.writeInt16LE(s, 44 + i * 2));
  return b;
}

test('while Claude speaks the digits are the line\'s own loudness, and the mic\'s again when the person talks over it', async t => {
  const { r } = await listening(t, { engineOptions: { synth: () => wavOf([8000, 1.5], [0, 1.5], [8000, 3]) } });
  r.push(1000, 34); // the room's own noise, which is 5 of 8
  assert.equal(await spoken(r, 'All green.'), 'speaking\n');
  const now = () => LEVELS_LINE.exec(levelsOf(r.home))!.slice(2);
  r.push(1000, 50);
  assert.deepEqual([now()[0], now()[1].slice(-4)], ['speaking', '8888']);
  r.push(1000, 50);
  assert.equal(now()[1].slice(-4), '0000', 'silent in the line, so silent here');
  r.push(1000, 25);
  assert.equal(now()[1].slice(-2), '88');
  r.push(3163, 25);
  assert.equal(now()[0], 'hearing');
  assert.match(now()[1].slice(-2), /^([67])\1$/);
});

// Holds incantation C196.
test('GRIM-878: with this computer\'s mic muted the digits are still the line\'s own loudness, and nothing of the muted mic is in them', async t => {
  const { r } = await listening(t, { engineOptions: { synth: () => wavOf([8000, 1.5], [0, 1.5], [8000, 3]) } });
  r.push(1000, 34);
  assert.equal(await cli(r.home, 'mute'), 'mic-muted\n');
  assert.equal(await spoken(r, 'All green.'), 'speaking\n');
  const now = () => LEVELS_LINE.exec(levelsOf(r.home))!.slice(2);
  r.push(3163, 50); // talk at the muted mic, as loud as the room gets
  assert.deepEqual([now()[0], now()[1].slice(-4)], ['muted', '8888']);
  r.push(3163, 50);
  assert.equal(now()[1].slice(-4), '0000', 'silent in the line, so silent here');
  r.push(3163, 25);
  assert.equal(now()[1].slice(-2), '88');
});

/** A command poll: any length, as the test moves its clock by it. */
const COMMAND_POLL_MS = 1000;
/** Waits for `check` while the listener's command polls run on the test's mocked clock, one poll at each look. */
const polled = (t: TestContext, check: () => unknown, what: string) => until(() => (t.mock.timers.tick(COMMAND_POLL_MS), check()), what);

test('T16: a click file holding mute or unmute is read once, removed, and acts like the person\'s own mute', async t => {
  // The command polls run on the test's own clock, and each look moves it on by one poll (GRIM-529).
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { r } = await listening(t, { knobs: { commandPollMs: COMMAND_POLL_MS, commandFreshMs: HANG_MS } });
  const click = join(runDir(r.home), 'command');
  writeFileSync(click, 'mute');
  await polled(t, () => statusOf(r.home) === 'muted', 'the click mutes');
  assert.equal(existsSync(click), false, 'read once and removed');
  writeFileSync(click, 'unmute\n');
  await polled(t, () => statusOf(r.home) === 'listening', 'the click unmutes');
  // The notice rides in the next delivery, as the voice mute's does; the last change wins.
  r.turn();
  const out = await wait(r.home);
  assert.match(out, /^mic-unmuted$/m);
});

for (const [first, second] of [['mute', 'mute-voice'], ['mute-voice', 'mute']]) {
  // Holds incantation C125.
  test(`GRIM-708: "${first}" and "${second}" pressed one after the other both count, and the last press of each does`, async t => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    const { r } = await listening(t, { knobs: { commandPollMs: COMMAND_POLL_MS, commandFreshMs: HANG_MS } });
    const voice = () => readFileSync(join(runDir(r.home), 'voice'), 'utf8').trim();
    for (const word of [first, second]) assert.deepEqual(writeMicCommand(word, r.home), { written: word });
    await polled(t, () => statusOf(r.home) === 'muted' && voice() === 'muted', 'both count');
    for (const word of [first, second, `un${first}`, `un${second}`]) writeMicCommand(word, r.home);
    await polled(t, () => statusOf(r.home) === 'listening' && voice() === 'on', 'the last of each counts');
    assert.deepEqual(readdirSync(runDir(r.home)).filter(name => name.startsWith('command')), [], 'read once and removed');
  });
}

// Holds incantation C125.
test('GRIM-708: of two presses of one button the later counts, whichever file each is in', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { r } = await listening(t, { knobs: { commandPollMs: COMMAND_POLL_MS, commandFreshMs: HANG_MS } });
  const [first, beside] = ['command', 'command-mic'].map(name => join(runDir(r.home), name));
  for (const [older, newer] of [[beside, first], [first, beside]]) {
    writeFileSync(older, 'mute');
    const made = new Date(Date.now() - 1000);
    utimesSync(older, made, made);
    writeFileSync(newer, 'unmute');
    await polled(t, () => !existsSync(first) && !existsSync(beside), 'both are read');
    assert.equal(statusOf(r.home), 'listening');
  }
});

// Holds incantation C125.
test('GRIM-708: a click file is read once its word is there, and an old one without a word is removed', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { r } = await listening(t, { knobs: { commandPollMs: COMMAND_POLL_MS, commandFreshMs: HANG_MS } });
  const click = join(runDir(r.home), 'command');
  writeFileSync(click, '');
  t.mock.timers.tick(3 * COMMAND_POLL_MS);
  assert.equal(existsSync(click), true, 'its word may be on its way');
  writeFileSync(click, 'mute');
  await polled(t, () => statusOf(r.home) === 'muted', 'the click mutes');
  writeFileSync(click, '');
  const old = new Date(Date.now() - 2 * HANG_MS);
  utimesSync(click, old, old);
  await polled(t, () => !existsSync(click), 'an old empty one is removed');
  assert.equal(statusOf(r.home), 'muted');
});

test('T16: a click file that is anything else is removed and acts on nothing: wrong words, too big, stale, or a link', async t => {
  // The command polls run on the test's own clock, and each look moves it on by one poll (GRIM-529).
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { r } = await listening(t, { knobs: { commandPollMs: COMMAND_POLL_MS, commandFreshMs: HANG_MS } });
  const click = join(runDir(r.home), 'command');
  // The third is `mute` but for its size, one byte over the most that are read.
  for (const body of ['stop', 'mute now', 'mute'.padEnd(CLICK_BYTES + 1, ' ')]) {
    writeFileSync(click, body);
    await polled(t, () => !existsSync(click), `removed: ${JSON.stringify(body.slice(0, 8))}`);
    assert.equal(statusOf(r.home), 'listening');
  }
  // Made old before it is put there, or the listener could read it while it is new.
  const made = join(r.home, 'made.txt');
  writeFileSync(made, 'mute');
  const old = new Date(Date.now() - 2 * HANG_MS);
  utimesSync(made, old, old);
  renameSync(made, click);
  await polled(t, () => !existsSync(click), 'a stale click is removed');
  assert.equal(statusOf(r.home), 'listening', 'a stale click does nothing');
  const target = join(r.home, 'elsewhere.txt');
  writeFileSync(target, 'mute');
  try {
    symlinkSync(target, click);
  } catch {
    return; // no link rights on this machine
  }
  await polled(t, () => !lstatSync(click, { throwIfNoEntry: false }), 'the link is removed');
  assert.equal(statusOf(r.home), 'listening', 'a link is never followed');
});

// T18: the listener plays the replies itself.

test('T18: say hands the text to the engine whole, plays the WAV it gets back, and answers once the player has started', async t => {
  const { r } = await listening(t);
  const text = 'Got it: "check the run" $(not run) ; `nor this` \\ and a new\nline, café.';
  assert.equal(await spoken(r, text), 'speaking\n');
  assert.deepEqual(r.engine.synthesized, [text.replace('\n', '')], 'the control character is cleaned, nothing else is touched');
  assert.equal(r.player.plays.length, 1);
  assert.deepEqual(r.player.plays[0].wav, r.engine.wav);
});

test('T18: say needs the token, text, and a player; and it refuses text that is too long rather than cutting it', async t => {
  const { r } = await listening(t, { knobs: { maxSayChars: 40 } });
  assert.equal(await say({ ...readChannel(r.home), token: '0'.repeat(64) }, 'Hello.', HANG_MS), null, 'no say without the token');
  assert.equal(await spoken(r, ''), 'say-refused\n');
  assert.equal(await spoken(r, '\u0000​  '), 'say-refused\n', 'nothing left once control and invisible characters go');
  assert.equal(await spoken(r, 'x'.repeat(41)), 'say-refused\n');
  assert.equal(await spoken(r, 'x'.repeat(40)), 'speaking\n');
  assert.equal(r.engine.synthesized.length, 1, 'a refused say never reaches the engine');
  const none = rig({ player: fakePlayer({ available: false }) });
  t.after(none.cleanup);
  const l2 = await none.start();
  t.after(() => l2.stop());
  assert.equal(await spoken(none, 'Hello.'), 'say-no-player\n');
  assert.equal(none.engine.synthesized.length, 0, 'no generation when nothing could play it');
});

test('T18: a say whose audio fails is say-failed and plays nothing; a full queue is say-busy', async t => {
  const { r } = await listening(t, { engineOptions: { synth: () => null }, knobs: { sayQueueMax: 2 } });
  assert.equal(await spoken(r, 'Hello.'), 'say-failed\n');
  assert.equal(r.player.plays.length, 0);
  assert.notEqual(statusOf(r.home), 'speaking');
  const q = rig({ knobs: { sayQueueMax: 2 } });
  t.after(q.cleanup);
  const l2 = await q.start();
  t.after(() => l2.stop());
  assert.equal(await spoken(q, 'One.'), 'speaking\n');
  const two = spoken(q, 'Two.');
  const three = spoken(q, 'Three.');
  await asked(q.home, 2);
  assert.equal(await spoken(q, 'Four.'), 'say-busy\n', 'one playing, two waiting, the next is refused');
  q.player.plays[0].end();
  assert.equal(await two, 'speaking\n');
  q.player.plays[1].end();
  assert.equal(await three, 'speaking\n');
});

// Holds incantation C9.
test('T18: the person muting the mic does not stop the session speaking to them', async t => {
  const { r } = await listening(t);
  assert.equal(await cli(r.home, 'mute'), 'mic-muted\n');
  assert.equal(await spoken(r, 'Still here.'), 'speaking\n');
  assert.equal(r.player.plays.length, 1);
});

test('T18: a player that fails after it started frees the line and rides a say-failed notice in the next delivery', async t => {
  const { r } = await listening(t);
  assert.match(await wait(r.home), /^ready /m);
  assert.equal(await spoken(r, 'Hello.'), 'speaking\n');
  r.player.plays[0].end('failed');
  await quiet(r);
  r.push(1000, 34);
  r.turn();
  assert.match(await wait(r.home), /^say-failed$/m);
});

// Holds incantation C15.
test('T18: a reply that ends on its own is not an interruption, and the turn after it is "after reply" with no notice', async t => {
  const { r } = await listening(t);
  assert.match(await wait(r.home), /^ready /m);
  r.push(1000, 34);
  assert.equal(await spoken(r, 'A line.'), 'speaking\n');
  r.player.plays[0].end();
  await quiet(r);
  r.push(1000, 12);
  r.push(3163, 15);
  r.push(1000, 15);
  const out = await wait(r.home);
  assert.match(out, /^Heard \(after reply\): "hello there"$/m);
  assert.doesNotMatch(out, /^interrupted/m);
  assert.equal(r.player.stops, 0);
});

// Claim 5 of the skill: no wait before listening is worked out from the length of a line.
/** The fake engine's tail (300 ms) and one idle look (50 ms) more. */
const PAST_TAIL_MS = 350;

test('claim 5: the listener hears the turn that follows a line as soon as it ends, and is idle, whatever the line\'s length', async t => {
  // The reply's tail runs on the test's clock, moved on at each look, and not on the real one (GRIM-532).
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  for (const line of ['Yes.', 'A long line of many words. '.repeat(20).trim()]) {
    const { r } = await listening(t);
    assert.match(await wait(r.home), /^ready /m);
    r.push(1000, 34);
    assert.equal(await spoken(r, line), 'speaking\n');
    const order: string[] = [];
    const heard = wait(r.home).then(out => (order.push('heard'), out));
    const idle = cli(r.home, 'idle').then(out => (order.push('idle'), out));
    await asked(r.home, 2);
    assert.deepEqual(order, [], 'nothing is over while it plays');
    r.player.plays[0].end();
    // The same move of the clock for each line: a tail that grew with the line would not be over by then.
    await quiet(r);
    t.mock.timers.tick(PAST_TAIL_MS);
    assert.equal(await comes(idle, 'the listener is idle once the tail is over'), 'idle\n');
    r.push(1000, 12);
    r.push(3163, 15);
    r.push(1000, 15);
    assert.match(await passing(t.mock, heard, 'the turn is heard', 50), /^Heard \(after reply\): "hello there"$/m);
    assert.deepEqual(order, ['idle', 'heard']);
  }
});

test('T18: stopping the listener kills a reply that is playing and drops the ones queued', async t => {
  const r = rig();
  t.after(r.cleanup);
  const l = await r.start();
  assert.equal(await spoken(r, 'One.'), 'speaking\n');
  const two = spoken(r, 'Two.');
  await asked(r.home);
  await l.stop();
  assert.equal(r.player.stops, 1);
  assert.equal(r.player.plays.length, 1);
  assert.equal(await two, 'say-failed\n');
});

// Holds incantation C40.
test('T18: the say command line reads the session\'s file, prints one fixed line, deletes the file whatever happens, and takes no text as an argument', async t => {
  const { r } = await listening(t);
  const run = (home: string, args: any) =>
    new Promise<string>(res => {
      const env = { ...process.env, HOME: home, USERPROFILE: home };
      execFile(process.execPath, [LISTEN, ...args], { env, encoding: 'utf8', timeout: HANG_MS }, (e, stdout) => res(stdout));
    });
  const fileFor = (home: string, hex: string) => join(observeDir(home), `say-${hex}.txt`);
  writeFileSync(fileFor(r.home, 'abcd1234'), 'Hello from a file.');
  assert.equal(await run(r.home, ['say', 'abcd1234']), 'speaking\n');
  assert.deepEqual(r.engine.synthesized, ['Hello from a file.']);
  assert.equal(existsSync(fileFor(r.home, 'abcd1234')), false, 'read once, then gone');
  for (const args of [['say'], ['say', 'text as an argument'], ['say', 'abcd1234', 'extra'], ['say', 'ABCD1234'], ['say', '../abcd12']] satisfies [string, string?, string?][]) {
    assert.match(await run(r.home, args), /^usage: /, args.join(' '));
  }
  assert.equal(await run(r.home, ['say', 'ffff0000']), 'say-refused\n', 'no such file');
  writeFileSync(fileFor(r.home, 'abcd1235'), 'x'.repeat(5000));
  assert.equal(await run(r.home, ['say', 'abcd1235']), 'say-refused\n', 'a file over the cap');
  assert.equal(existsSync(fileFor(r.home, 'abcd1235')), false, 'and gone all the same');
  assert.equal(r.engine.synthesized.length, 1);
  if (process.platform !== 'win32') {
    const target = join(r.home, 'elsewhere.txt');
    writeFileSync(target, 'a link must not be followed');
    symlinkSync(target, fileFor(r.home, 'abcd1236'));
    assert.equal(await run(r.home, ['say', 'abcd1236']), 'say-refused\n');
    assert.equal(r.engine.synthesized.length, 1);
    assert.equal(existsSync(target), true, 'only the link goes');
  }
  const gone = makeHome();
  t.after(() => rmSync(gone, { recursive: true, force: true }));
  writeFileSync(fileFor(gone, 'abcd1237'), 'Hello.');
  assert.equal(await run(gone, ['say', 'abcd1237']), 'listener: not running\n');
  assert.equal(existsSync(fileFor(gone, 'abcd1237')), false);
});

test('T18: no file under the fixture home holds the reply text or its audio after a say', async t => {
  const r = rig();
  t.after(r.cleanup);
  const l = await r.start();
  assert.equal(await spoken(r, 'A private sentence about the migration.'), 'speaking\n');
  r.player.plays[0].end();
  await quiet(r);
  await l.stop();
  const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
  for (const file of walk(r.home)) {
    const bytes = readFileSync(file);
    assert.equal(bytes.includes('private sentence'), false, file);
    assert.equal(bytes.includes('RIFF'), false, file);
  }
});

// The listener held by a pipe (docs/spec/incantation/03-modules.md).

/** A held rig past its ready: `voice` is a turn's sound, and `done` how the listener ended. */
type Held = HeldRig & { voice: () => void; done: Promise<string> };

const held = async (t: TestContext, options?: RigOptions) => {
  const r = heldRig(options) as Held;
  t.after(r.cleanup);
  const ready = r.ask('wait'); // before the listener is up, as a holder that asks at once does
  await until(() => r.pipe.input.readableLength > 0, 'the holder has asked');
  const l = await r.start();
  t.after(() => l.stop());
  assert.match(await ready, /^ready 42 voice everly\n$/);
  r.push(1000, 34); // the room's level, so a turn after it is only voice and silence
  r.done = l.done;
  r.voice = () => {
    r.push(3163, 15);
    r.push(1000, 15);
  };
  return r;
};

test('GRIM-317: the holder gives a progress line over the pipe, both versions, and on the socket neither new word does anything', async t => {
  const r = await held(t);
  const line = { text: "I'm reading the issue.", plain: "I'm still working on it." };
  assert.equal(await r.ask('progress', line), 'progress-dropped', 'no work');
  assert.equal(await r.ask('working'), 'working');
  r.push(1000, 401);
  assert.equal(await sendProgress(readChannel(r.home), line, HANG_MS), 'progress-dropped');
  assert.equal(await ask(readChannel(r.home), 'work-on', HANG_MS), null, 'no answer');
  const before = r.lines.length;
  for (const part of [{ text: 'One.' }, { plain: 'One.' }]) r.pipe.input.write(`${JSON.stringify({ id: 900, do: 'progress', ...part })}\n`);
  assert.equal(await r.ask('progress', line), 'speaking');
  assert.equal(r.lines.length, before + 1, 'a line without both versions is no ask');
  assert.deepEqual(r.engine.synthesized, [line.text]);
  assert.equal(statusOf(r.home), 'speaking');
  r.player.plays[0].end();
  await until(() => statusOf(r.home) === 'working', 'the session still works');
});

test('the holder gets each delivery and gives each line and word over the pipe; a line that is none of these is dropped', async t => {
  const r = await held(t);
  const first = r.ask('wait');
  assert.equal(await r.ask('wait'), 'listener error waiting\n');
  r.voice();
  assert.match(await first, /^Heard: "hello there"\ntiming: wait 300 stt \d+\nplays 0\n$/);
  assert.equal(await r.ask('working'), 'working');
  assert.equal(statusOf(r.home), 'working');
  const before = r.lines.length;
  for (const line of ['{"id":', 'null', '[]', '{"do":"mute"}', '{"id":{},"do":"mute"}', '{"id":901,"do":"unknown"}', '{"id":902,"do":"toString"}', '{"id":903,"do":"say"}', '{"id":904,"do":"say","text":"No.","end":1}', `{"id":905,"do":"mute","pad":"${'x'.repeat(16 * 1024)}"}`]) r.pipe.input.write(`${line}\n`);
  // A line in pieces, cut inside a character.
  const bytes = Buffer.from('{"id":906,"do":"say","text":"Café."}\n');
  const cut = bytes.indexOf(0xa9);
  r.pipe.input.write(bytes.subarray(0, cut));
  r.pipe.input.write(bytes.subarray(cut));
  await until(() => r.lines.length > before, 'the say is answered');
  assert.deepEqual(r.lines.slice(before), [{ id: 906, answer: 'speaking' }], 'the dropped lines have no answer and did nothing');
  assert.deepEqual(r.engine.synthesized, ['Café.']);
  // The reply's tail runs on the test's clock, moved on at each look, from the line's end to the idle answer (GRIM-532).
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.now() });
  r.player.plays[0].end();
  let idle: string | undefined;
  r.ask('idle').then(answer => (idle = answer));
  assert.equal(await until(() => idle ?? void t.mock.timers.tick(50), 'the holder hears that the listener is idle'), 'idle');
  t.mock.timers.reset();
  const dip = () => JSON.parse(readFileSync(settingsPath(r.home), 'utf8')).dip;
  for (const [verb, answer, acted] of [
    ['mute', 'mic-muted', () => statusOf(r.home) === 'muted'],
    ['unmute', 'mic-unmuted', () => statusOf(r.home) !== 'muted'],
    ['mute-voice', 'voice-muted', () => readFileSync(join(runDir(r.home), 'voice'), 'utf8') === 'muted\n'],
    ['unmute-voice', 'voice-unmuted', () => readFileSync(join(runDir(r.home), 'voice'), 'utf8') === 'on\n'],
    ['dip-off', 'dip-off', () => dip() === false],
    ['dip-on', 'dip-on', () => dip() === undefined],
  ] satisfies [string, string, () => unknown][]) {
    assert.equal(await r.ask(verb), answer);
    assert.ok(acted(), `${verb} acts`);
  }
  assert.equal(await r.ask('stop'), 'stopped');
  assert.equal(await r.done, 'stopped');
  assert.deepEqual(r.lines.at(-1), { ended: 'stopped' });
});

// Holds incantation C132.
test('GRIM-515: a holder\'s say sent before it had the last heard turn is held, and one sent after it plays', async t => {
  const r = await held(t);
  const first = r.ask('wait');
  r.voice();
  assert.match(await first, /^Heard: "hello there"/);
  const given = r.lines.filter(line => 'tag' in line).length;
  assert.equal(await r.ask('say', { text: 'An answer to older words.', seen: given - 1 }), 'say-held');
  assert.deepEqual(r.engine.synthesized, [], 'nothing was made or played');
  const before = r.lines.length;
  for (const seen of ['-1', '1.5', '"1"', 'null']) r.pipe.input.write(`{"id":950,"do":"say","text":"No.","seen":${seen}}\n`);
  assert.equal(await r.ask('say', { text: 'An answer to these.', seen: given }), 'speaking');
  assert.equal(r.lines.slice(before).some(line => line.id === 950), false, 'a count that is none is dropped');
  assert.deepEqual(r.engine.synthesized, ['An answer to these.']);
});

test('say with end answers once the line is over, with how it went, and as any say when it never started', async t => {
  const r = await held(t);
  const say = (text: string) => r.ask('say', { text, end: true });
  const playing = (n: number) => until(() => r.player.plays.length === n, `line ${n} plays`);
  const played = say('One.');
  await playing(1);
  // A later ask has its answer, and the line has none.
  assert.equal(await r.ask('dip-on'), 'dip-on');
  assert.equal(await byNow(played), 'pending');
  r.player.plays[0].end();
  assert.equal(await played, 'played');
  const broke = say('Two.');
  await playing(2);
  r.player.plays[1].end('failed');
  assert.equal(await broke, 'say-failed');
  const cut = say('Three.');
  await playing(3);
  r.voice(); // talked over
  assert.equal(await cut, 'cut');
  assert.equal(await say('Four.'), 'say-held', 'the turn that cut it is not delivered yet');
  assert.match(await r.ask('wait'), /^Heard/);
  assert.equal(await say(''), 'say-refused');
  await r.ask('mute-voice');
  assert.equal(await say('Five.'), 'muted');
  await r.ask('unmute-voice');
  const last = say('Six.');
  await playing(4);
  const behind = say('Seven.');
  assert.equal(await r.ask('stop'), 'stopped');
  assert.equal(await last, 'cut');
  assert.equal(await behind, 'say-failed');
  await r.done;
  assert.deepEqual(r.lines.at(-1), { ended: 'stopped' }, 'nothing comes after the last line');
});

test('working answers held, and leaves the state, while words are heard, written out, joined or kept back by the limit', async t => {
  // The limit counts a minute, which the test must not outlast.
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);
  let write!: (text: string) => void;
  const spokenTexts = [() => new Promise(resolve => (write = resolve)), () => 'and then', () => 'the rest.'];
  const r = await held(t, { engineOptions: { text: () => (spokenTexts.shift() ?? (() => 'One more.'))() }, knobs: { joinMs: 60_000 } });
  const isHeld = async (why: string) => {
    assert.equal(await r.ask('working'), 'held', why);
    assert.notEqual(statusOf(r.home), 'working', why);
  };
  let delivery = r.ask('wait');
  r.push(3163, 15);
  await isHeld('a turn is being heard');
  r.push(1000, 15);
  await until(() => write, 'the turn is being written out');
  await isHeld('a turn is being written out');
  write('First.');
  assert.match(await delivery, /^Heard: "First\."/);
  assert.equal(await r.ask('working'), 'working', 'delivered');
  delivery = r.ask('wait');
  r.voice();
  await until(() => r.engine.answered === 2, 'the first half is written out');
  await isHeld('a first half waits for its second');
  r.voice();
  assert.match(await delivery, /^Heard: "and then the rest\."/);
  for (let n = 3; n <= 4; n++) {
    delivery = r.ask('wait');
    r.voice();
    assert.match(await delivery, /^Heard: "One more\."/);
  }
  const fifth = r.ask('wait');
  r.voice();
  await written(r, 6);
  assert.equal(await byNow(fifth, 'kept back'), 'kept back');
  await isHeld('the fifth turn within a minute');
  assert.match(await fifth, /^Heard: "One more\."/, 'told to read it first, the session gets it (GRIM-335)');
});

test('on the channel of a held listener nobody hears or speaks, and ping, status, the mute words and stop work', async t => {
  const r = await held(t);
  const delivery = r.ask('wait');
  assert.equal(await wait(r.home), 'listener error waiting\n');
  r.voice();
  assert.match(await delivery, /^Heard/);
  r.voice(); // this one waits for the holder
  await until(() => r.engine.calls === 2, 'a turn waits');
  assert.equal(await wait(r.home), 'listener error waiting\n', 'with no wait of the holder open either');
  assert.match(await r.ask('wait'), /^Heard/, 'and the turn is still the holder\'s');
  assert.equal(await spoken(r, 'From outside.'), 'say-failed\n');
  assert.equal(await spoken(r, 'x'.repeat(9000)), 'say-failed\n');
  assert.deepEqual(r.engine.synthesized, []);
  assert.equal(await cli(r.home, 'idle'), 'idle-timeout\n');
  const before = statusOf(r.home);
  assert.equal(await cli(r.home, 'working'), null);
  assert.equal(statusOf(r.home), before);
  assert.equal(await cli(r.home, 'ping'), 'alive\n');
  for (const [word, answer] of [['mute', 'mic-muted\n'], ['status', 'muted\n'], ['unmute', 'mic-unmuted\n'], ['mute-voice', 'voice-muted\n'], ['unmute-voice', 'voice-unmuted\n']]) assert.equal(await cli(r.home, word), answer);
  assert.equal(await cli(r.home, 'stop'), 'stopped\n');
  assert.deepEqual(r.lines.at(-1), { ended: 'stopped' });
});

// Holds incantation C8.
test('with a holder, an "unmute" heard near a line does not open the muted mic, and one after it does', async t => {
  const r = await held(t, { engineOptions: { text: () => 'Unmute.' } });
  await r.ask('mute');
  const heard = async (n: number) => {
    await until(() => r.engine.answered === n, `turn ${n} is written out`);
    // Its words have been acted on by the time a later ask is answered.
    assert.equal(await r.ask('dip-on'), 'dip-on');
    return statusOf(r.home);
  };
  // Begun over a line, whose words need not be the ones that were heard.
  const said = r.ask('say', { text: 'An mute.', end: true });
  await until(() => r.player.plays.length === 1, 'the line plays');
  r.voice();
  assert.equal(await heard(1), 'muted');
  r.player.plays[0].end();
  await said;
  r.voice();
  assert.equal(await heard(2), 'muted', 'right after the line');
  r.push(1000, 60);
  // Begun before a line that then plays.
  r.push(3163, 5);
  const second = r.ask('say', { text: 'Unmute.', end: true });
  await until(() => r.player.plays.length === 2, 'the second line plays');
  r.push(3163, 10);
  r.push(1000, 15);
  assert.equal(await heard(3), 'muted', 'a line that began while the mic heard something');
  r.player.plays[1].end();
  await second;
  r.push(1000, 60);
  r.voice();
  assert.notEqual(await heard(4), 'muted');
});

// Holds incantation C8.
test('without a holder, an "unmute" said over a line opens the mic as before', async t => {
  const { r } = await listening(t, { engineOptions: { text: () => 'Unmute.' } });
  assert.match(await wait(r.home), /^ready /m);
  r.push(1000, 34);
  await cli(r.home, 'mute');
  assert.equal(await spoken(r, 'A line.'), 'speaking\n');
  r.turn();
  await until(() => statusOf(r.home) !== 'muted', 'the mic opens');
});

test('with a holder the four closing phrases pass the limit of deliveries, the wait for a second half and the echo check; without one goodbye waits as before', async t => {
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);
  for (const phrase of ['Stop', "That's all", 'Goodbye', "we're done"]) {
    const r = await held(t, { engineOptions: { text: texts('One.', 'Two.', 'Three.', 'Four.', phrase, phrase) }, knobs: { joinMs: 60_000 } });
    for (let n = 1; n <= 5; n++) {
      const delivery = r.ask('wait');
      r.voice();
      assert.match(await delivery, n < 5 ? /^Heard: "(?:One|Two|Three|Four)\."/ : new RegExp(`^Heard: "${phrase}"`), `${phrase}, turn ${n}`);
    }
    assert.equal(await r.ask('say', { text: "We're done. Say goodbye, or stop, or that's all." }), 'speaking');
    const over = r.ask('wait');
    r.voice();
    assert.match(await over, new RegExp(`"${phrase}"`), `${phrase}, over a line that holds its words`);
  }
  const { r, l } = await listening(t, { engineOptions: { text: 'Goodbye' }, knobs: { joinMs: 60_000 } });
  assert.match(await wait(r.home), /^ready /m);
  const waiting = wait(r.home);
  const [{ socket: waits }] = await asked(r.home);
  r.turn();
  await until(() => r.engine.calls === 1, 'it is written out');
  assert.equal(await cli(r.home, 'ping'), 'alive\n');
  assert.equal(waits.writableEnded, false, 'still waiting');
  // It ends here: a later test's mocked clock would leave its time limit set.
  await l.stop();
  await waiting;
});

// Holds incantation C5.
test('it ends when its input closes, its recorder with it, and no file holds a line or a heard word', async t => {
  // No time passes here: the input's end alone ends it.
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  const home = makeHome();
  const shown = join(runDir(home), 'spoken');
  writeFileSync(shown, '{"from":0,"lines":["left by a killed listener"]}');
  // Besides a player that fails: speech that can't be made and a turn that can't be written out, each with the words in its error.
  const fail = (words: string) => {
    throw new Error(words);
  };
  const heardTexts = [() => fail('a heard secret'), () => 'a heard secret.'];
  const r = await held(t, { home, engineOptions: { text: () => heardTexts.shift()!(), synth: (text: string) => (text.startsWith('Fail') ? fail(text) : Buffer.from('RIFF-made-up-audio')) } });
  let printed = '';
  t.mock.method(process.stderr, 'write', (text: string) => ((printed += text), true));
  assert.equal(existsSync(shown), false, 'one that was left goes at the start');
  const noText = (when: string) => {
    for (const file of readdirSync(home, { recursive: true, withFileTypes: true }).filter(e => e.isFile())) assert.doesNotMatch(readFileSync(join(file.parentPath, file.name), 'utf8'), /secret/, `${file.name}, ${when}`);
  };
  const line = r.ask('say', { text: 'A spoken secret.', end: true });
  await until(() => r.player.plays.length === 1, 'the line plays');
  noText('while a line plays');
  r.player.plays[0].end('failed');
  assert.equal(await line, 'say-failed');
  assert.equal(await r.ask('say', { text: 'Fail on a spoken secret.' }), 'say-failed');
  r.voice();
  await until(() => r.engine.calls === 1, 'the turn that fails');
  r.voice();
  assert.match(await r.ask('wait'), /a heard secret/);
  noText('after a line that failed and a heard turn');
  assert.equal(existsSync(shown), false);
  r.pipe.input.end();
  assert.equal(await comes(r.done, 'it ends with its input'), 'stopped');
  assert.equal(r.recorder.exited, true);
  assert.deepEqual(r.lines.at(-1), { ended: 'stopped' });
  assert.equal(readChannel(home), null);
  noText('after the end');
  assert.equal(printed, '', 'and nothing is written to the error output');
});

test('a holder that goes or says stop while the listener is still starting ends the start, and no mic is opened', async t => {
  const never = () => new Promise(() => {});
  const go = (r: HeldRig) => void r.pipe.input.end();
  const sayStop = (r: HeldRig) => void r.ask('stop');
  for (const [options, leave, lines] of [
    [{ engine: { ...fakeEngine(), health: never } }, go, []],
    [{ recorder: Object.assign(fakeRecorder(), { list: never }) }, go, []],
    [{ engine: { ...fakeEngine(), health: never } }, sayStop, [{ id: 1, answer: 'stopped' }]],
  ] satisfies [RigOptions, (r: HeldRig) => void, object[]][]) {
    const r = heldRig(options);
    t.after(r.cleanup);
    const starting = r.start().then(() => 'started', e => e.reason);
    leave(r);
    assert.equal(await comes(starting, 'the start ends'), 'stopped');
    assert.equal(r.recorder.spawned.length, 0);
    assert.deepEqual(r.lines, [...lines, { ended: 'stopped' }]);
  }
});

test('GRIM-675: a start that ends while the channel opens ends in order: a holder that says stop or goes, a server that cannot listen, a channel file that cannot be written', async t => {
  const cannotListen = (_: unknown, server: Server) => {
    server.listen = () => (process.nextTick(() => server.emit('error', new Error('no port'))), server);
  };
  for (const [act, reason, lines] of [
    [r => r.pipe.input.write('{"id":1,"do":"stop"}\n'), 'stopped', [{ id: 1, answer: 'stopped' }]],
    [r => r.pipe.input.end(), 'stopped', []],
    [cannotListen, 'settings', []],
    [r => mkdirSync(join(runDir(r.home), 'listen.json')), 'settings', []],
  ] as [(r: ReturnType<typeof heldRig>, server: Server) => void, string, object[]][]) {
    let closed = 0;
    const r = heldRig({ engine: { ...fakeEngine(), close: () => closed++ } });
    t.after(r.cleanup);
    // Each comes just as the listener asks its server to listen.
    const listen = t.mock.method(Server.prototype, 'listen', function (this: Server, ...given: Parameters<Server['listen']>) {
      listen.mock.restore();
      act(r, this);
      return this.listen(...given);
    });
    const starting = r.start().then(() => 'started', e => e.reason ?? e);
    assert.equal(await comes(starting, 'the start ends'), reason);
    assert.equal(r.recorder.spawned.length, 0);
    assert.deepEqual(r.lines, [...lines, { ended: reason }]);
    assert.equal(closed, 1, 'the end went on past its first steps');
  }
});

test('the command line start pipe writes nothing but the holder\'s lines, when the start fails and when its input closes', async t => {
  const run = async (home: string, act: any, env = {}) => {
    const child = spawn(process.execPath, [LISTEN, 'start', 'pipe'], { env: { ...process.env, HOME: home, USERPROFILE: home, ...env }, windowsHide: true });
    let out = '';
    let err = '';
    child.stdout.on('data', d => (out += d));
    child.stderr.on('data', d => (err += d));
    child.stdin.on('error', () => {});
    const closed = new Promise(r => child.on('close', r));
    child.stdin.write('{"id":1,"do":"say","text":"A spoken secret."}\n');
    await act(child);
    return [await comes(closed, 'the command ends'), out, err];
  };
  const home = makeHome();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  assert.deepEqual(await run(home, () => {}, { PATH: home }), [1, '{"ended":"recorder"}\n', '']); // no ffmpeg on this PATH
  if (process.platform === 'win32') return; // the stand-in recorder is a shell script
  // A recorder whose listing hangs, so the start is under way when the input closes. It opens no mic, and ends with the pipe it reads.
  const bin = realpathSync(mkdtempSync(join(tmpdir(), 'incantation-bin-')));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  const ffmpeg = join(bin, 'ffmpeg');
  writeFileSync(ffmpeg, `#!/bin/sh\n: > "${bin}/asked"\nexec cat\n`, { mode: 0o755 });
  const hung = makeHome({ recorder: ffmpeg });
  t.after(() => rmSync(hung, { recursive: true, force: true }));
  const close = async (child: any) => {
    await until(() => existsSync(join(bin, 'asked')), 'the listing is asked for');
    child.stdin.end();
  };
  assert.deepEqual(await run(hung, close, { PATH: `${bin}:${process.env.PATH}` }), [0, '{"ended":"stopped"}\n', '']);
});

test('incantation C61: a turn in another language than the voice\'s tells the model the answer language; an English turn, or one with no language, does not', async t => {
  const { answerLanguage, spokenLine, voiceLanguage, VOICES } = await import('../skills/incantation/scripts/lib.mjs');
  assert.ok(Object.keys(VOICES).every(id => voiceLanguage(id) === 'en'), 'every Phonon voice offered speaks English');
  assert.equal(answerLanguage('fr', ['en'], 'en'), 'en');
  assert.equal(answerLanguage('en', ['en'], 'en'), 'en');
  assert.equal(answerLanguage('fr', ['en', 'fr'], 'en'), 'fr', 'a kept voice that speaks it answers in it');
  assert.equal(answerLanguage(undefined, ['en'], 'en'), 'en');
  // A delivery's turns, joined or queued together: their distinct languages, sorted.
  assert.equal(spokenLine(['fr', 'de', 'fr'], 'everly'), 'spoken de fr answer en');
  assert.equal(spokenLine(['en', 'fr'], 'everly', ['fr']), 'spoken en fr answer en', 'with a French voice too');
  assert.equal(spokenLine(['en', 'en'], 'everly'), null);
  for (const [said, line] of [
    [{ text: 'bonjour à tous', lang: 'fr' }, 'spoken fr answer en'],
    [{ text: 'hello there', lang: 'en' }, null],
    ['hello there', null],
  ]) {
    const { r } = await listening(t, { engineOptions: { text: () => said } });
    assert.match(await wait(r.home), /^ready /m);
    r.turn();
    const out = await wait(r.home);
    assert.match(out, /^Heard: "/m);
    if (line) assert.match(out, new RegExp(`^${line}$`, 'm'));
    else assert.doesNotMatch(out, /^spoken /m);
  }
});

test('incantation C81: interrupted says what played: a line played in full is whole, then the cut line up to the share its player heard', async t => {
  const { r } = await listening(t);
  assert.match(await wait(r.home), /^ready /m);
  r.push(1000, 34);
  assert.equal(await spoken(r, 'She said "go".'), 'speaking\n');
  r.player.plays[0].end();
  await quiet(r);
  assert.equal(await spoken(r, 'one two three four five six seven eight'), 'speaking\n');
  r.player.plays[1].played = () => 0.5; // the player heard two seconds of four
  r.push(3163, 16);
  r.push(1000, 15);
  const out = await wait(r.home);
  assert.match(out, /^interrupted heard "She said \\"go\\"\. one two three four …"$/m);
  assert.doesNotMatch(out, /^interrupted$/m);
});

test('incantation C81: the heard text is one line of at most 200 characters, its start cut with a leading …', async t => {
  const { r } = await listening(t);
  assert.match(await wait(r.home), /^ready /m);
  r.push(1000, 34);
  assert.equal(await spoken(r, `${'word '.repeat(60)}end.`), 'speaking\n');
  r.player.plays[0].played = () => 1;
  r.push(3163, 16);
  r.push(1000, 15);
  const out = await wait(r.home);
  const line = out.split('\n').find((x: any) => x.startsWith('interrupted'));
  const inner = line.match(/^interrupted heard "(.*)"$/)[1];
  assert.equal([...inner].length, 200);
  assert.ok(inner.startsWith('…') && inner.endsWith('word end. …'), inner);
  assert.equal(waitLines(`${line}\n`), `${line}\n`, 'wait prints it');
});

test('incantation C81: what was heard is told since the last delivery: a later cut does not repeat lines an earlier notice told', async t => {
  const { r } = await listening(t);
  assert.match(await wait(r.home), /^ready /m);
  r.push(1000, 34);
  assert.equal(await spoken(r, 'First reply.'), 'speaking\n');
  r.player.plays[0].played = () => 1;
  r.push(3163, 16);
  r.push(1000, 15);
  assert.match(await wait(r.home), /^interrupted heard "First reply\. …"$/m);
  await quiet(r);
  assert.equal(await spoken(r, 'Second reply.'), 'speaking\n');
  r.player.plays[1].played = () => 1;
  r.push(3163, 16);
  r.push(1000, 15);
  const out = await wait(r.home);
  assert.match(out, /^interrupted heard "Second reply\. …"$/m, 'the first reply was told with the delivery before');
});

test('incantation C81: a player that cannot say how much played is taken at its clock, the time since its start over the line\'s length', async t => {
  // A WAV whose header says it holds no sound: by the clock it has played in full the moment it starts.
  const wav = Buffer.alloc(44);
  wav.write('RIFF', 0, 'latin1');
  wav.writeUInt32LE(48_000, 28);
  const { r } = await listening(t, { engineOptions: { synth: wav } });
  assert.match(await wait(r.home), /^ready /m);
  r.push(1000, 34);
  assert.equal(await spoken(r, 'A short line.'), 'speaking\n');
  assert.equal(r.player.plays[0].played, undefined, 'the fake player gives no share of its own');
  r.push(3163, 16);
  r.push(1000, 15);
  assert.match(await wait(r.home), /^interrupted heard "A short line\. …"$/m);
});

// GRIM-429 S3: the turn trace. One line for each turn a gate opens, with words only in debug mode.

const TRACE_KEYS = ['at', 'from', 'voiceMs', 'lengthMs', 'waitMs', 'pauseMs', 'gate', 'hold', 'sttMs', 'words', 'outcome', 'deliverMs'];
const traceOf = (home: string) => [tracePath(home), oldTracePath(home)].filter(p => existsSync(p)).flatMap(p => readFileSync(p, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)));
const traceFiles = (home: string) => readdirSync(runDir(home)).filter(f => f.startsWith('trace')).sort();
const setDebug = (home: string, on: boolean) => {
  const s = JSON.parse(readFileSync(settingsPath(home), 'utf8'));
  if (on) s.debugTrace = true;
  else delete s.debugTrace;
  writeWhole(settingsPath(home), JSON.stringify(s));
};
const PHONE_TAG = '[voice from Ana on "Kitchen"]';
const tone = (amp: number) => {
  const b = Buffer.alloc(960);
  for (let i = 0; i < 480; i++) b.writeInt16LE(i % 2 ? amp : -amp, i * 2);
  return b;
};
type PhoneRoom = Awaited<ReturnType<typeof joinPipe>> & { frames: (n: number, amp: number, count: number) => void; open: (n: number, tag?: string) => Promise<void> };
/** The test as the Brigade service on the phone pipe: `open(n)` opens phone n's mic, `frames(n, amp, count)` sends its sound. */
async function phoneRoom(t: TestContext, r: Rig) {
  const given = JSON.parse(readFileSync(phonePath(r.home), 'utf8'));
  const room = await joinPipe(r.home, given.pipe) as PhoneRoom;
  t.after(() => room.socket.destroy());
  room.socket.write(messageOf('k', Buffer.from(given.token, 'hex')));
  room.socket.write(messageOf('v', Buffer.from([2])));
  room.frames = (n: number, amp: number, count: number) => {
    for (let i = 0; i < count; i++) room.socket.write(messageOf('s', Buffer.concat([numberOf(n), tone(amp)])));
  };
  room.open = async (n: number, tag = PHONE_TAG) => {
    room.socket.write(messageOf('o', Buffer.concat([numberOf(n), Buffer.from(tag, 'utf8')])));
    room.frames(n, 1000, 34);
    await room.settled();
  };
  return room;
}

// Holds incantation C39, incantation C80.
test('GRIM-429 claims 1 and 2: each turn the PC mic opens writes one trace line with the S3.1 fields; with debug mode off it holds no words', async t => {
  const { r } = await listening(t, { engineOptions: { text: 'Run the tests now.' } });
  assert.match(await wait(r.home), /^ready /m);
  r.turn();
  await written(r, 1);
  assert.match(await wait(r.home), /Run the tests now/);
  const [line, ...more] = traceOf(r.home);
  assert.deepEqual(more, [], 'one line for one turn');
  assert.deepEqual(Object.keys(line), TRACE_KEYS, 'the S3.1 fields, and no text');
  assert.equal(line.from, 'pc');
  assert.equal(line.gate, 'kept');
  assert.equal(line.outcome, 'delivered');
  assert.equal(line.voiceMs, 15 * 30);
  assert.equal(line.lengthMs, 25 * 30, '15 frames of voice and the 10 of silence that end it');
  assert.equal(line.words, 4);
  assert.equal(line.hold, null, 'no Smart Turn model runs here');
  assert.equal(typeof line.sttMs, 'number');
  assert.equal(typeof line.deliverMs, 'number');
  assert.ok(Number.isInteger(line.at) && line.at > Date.UTC(2026, 0, 1), 'when it opened, in whole ms since the epoch');
  assert.ok(!readFileSync(tracePath(r.home), 'utf8').includes('Run the tests'), 'no heard word on disk');
});

// Holds incantation C80.
test('GRIM-429 claim 1: a phone\'s turn is traced as `phone <n>`, never by its person\'s or phone\'s name', async t => {
  const { r } = await listening(t, { source: openPhonePipe, settings: { nameGatedCues: false } });
  assert.match(await wait(r.home), /^ready /m);
  r.push(1000, 34);
  const room = await phoneRoom(t, r);
  await room.open(3);
  room.frames(3, 3163, 15);
  room.frames(3, 1000, 15);
  await written(r, 1);
  const [line] = traceOf(r.home);
  assert.equal(line.from, 'phone 3');
  assert.equal(line.outcome, 'delivered');
  const file = readFileSync(tracePath(r.home), 'utf8');
  for (const name of ['Ana', 'Kitchen', 'voice from']) assert.ok(!file.includes(name), name);
});

// Holds incantation C39, incantation C128.
test('GRIM-429 claim 3: debug mode adds the words; turning it off deletes both trace files, and a start with it off deletes a trace that holds words', async t => {
  const r = rig({ settings: { debugTrace: true }, engineOptions: { text: 'Keep these words.' } });
  t.after(r.cleanup);
  const l = await r.start();
  assert.match(await wait(r.home), /^ready /m);
  r.turn();
  await written(r, 1);
  assert.equal(traceOf(r.home)[0].text, 'Keep these words.');
  writeWhole(oldTracePath(r.home), '{"at":1,"from":"pc","text":"older words"}\n');
  setDebug(r.home, false);
  assert.equal(await cli(r.home, 'reload'), 'reloaded\n');
  assert.deepEqual(traceFiles(r.home), [], 'the whole trace is gone');
  r.turn();
  await written(r, 2);
  assert.ok(!('text' in traceOf(r.home)[0]), 'and words are no longer kept');
  await l.stop();

  // A trace with words, left while debug mode is off: the next start deletes both files.
  writeWhole(tracePath(r.home), '{"at":1,"from":"pc","words":2,"outcome":"delivered"}\n');
  writeWhole(oldTracePath(r.home), '{"at":1,"from":"pc","text":"left behind"}\n');
  const again = rig({ home: r.home });
  const l2 = await again.start();
  t.after(() => l2.stop());
  assert.deepEqual(traceFiles(r.home), []);
  await l2.stop();
  // One with no words is left as it is.
  writeWhole(tracePath(r.home), '{"at":1,"from":"pc","words":2,"outcome":"delivered"}\n');
  const third = rig({ home: r.home });
  const l3 = await third.start();
  t.after(() => l3.stop());
  assert.deepEqual(traceFiles(r.home), ['trace.jsonl']);
});

test('GRIM-429 claim 3: a listener that missed the reload after debug mode went off keeps no more words, and clears the trace', async t => {
  const r = rig({ settings: { debugTrace: true }, engineOptions: { text: 'Keep these words.' } });
  t.after(r.cleanup);
  const l = await r.start();
  assert.match(await wait(r.home), /^ready /m);
  r.turn();
  await written(r, 1);
  assert.equal(traceOf(r.home)[0].text, 'Keep these words.');
  setDebug(r.home, false); // and no reload
  r.turn();
  await until(() => existsSync(tracePath(r.home)) && traceOf(r.home).length === 1 && !('text' in traceOf(r.home)[0]), 'the next turn finds debug mode off in the file');
  assert.deepEqual(traceFiles(r.home), ['trace.jsonl'], 'the words written before are gone');
  await l.stop();
});

// Holds incantation C39.
test('GRIM-429 claim 3: Debug mode turned off in the settings deletes the trace even with no listener running', t => {
  const home = makeHome({ debugTrace: true });
  t.after(() => rmSync(home, { recursive: true, force: true }));
  writeWhole(tracePath(home), '{"at":1,"from":"pc","text":"some words"}\n');
  writeWhole(oldTracePath(home), '{"at":1,"from":"pc","text":"older words"}\n');
  patchSettings(home, { name: 'Pip' });
  assert.equal(traceFiles(home).length, 2, 'another change leaves it');
  assert.equal(patchSettings(home, { debugTrace: false }).debugTrace, false);
  assert.deepEqual(traceFiles(home), []);
  assert.ok(!('debugTrace' in JSON.parse(readFileSync(settingsPath(home), 'utf8'))), 'off is the default, and not written');
});

// Holds incantation C80.
test('GRIM-429 claim 4: the trace rolls over at its size, and two files at most exist', async t => {
  const { r } = await listening(t, { knobs: { traceBytes: 400 } });
  assert.match(await wait(r.home), /^ready /m);
  for (let n = 1; n <= 6; n++) {
    r.turn();
    await written(r, n);
  }
  assert.deepEqual(traceFiles(r.home), ['trace.1.jsonl', 'trace.jsonl']);
  for (const f of traceFiles(r.home)) assert.ok(statSync(join(runDir(r.home), f)).size <= 400, f);
  assert.equal(KNOBS.traceBytes, 2_000_000);
});

// Holds incantation C80, incantation C128.
test('GRIM-429 claim 5: a turn dropped as short or as a fragment writes that reason; with debug mode on a near-miss writes gate unopened', async t => {
  const { r } = await listening(t, { settings: { debugTrace: true }, speech: (f: any) => Math.abs(f.readInt16LE(2)) > 1100, engineOptions: { text: texts('um', 'hello there') } });
  assert.match(await wait(r.home), /^ready /m);
  r.push(1000, 34);
  r.push(3163, 3); // 0.09 s: under minVoiceMs
  r.push(1000, 15);
  r.push(3163, 15); // "um"
  r.push(1000, 15);
  await written(r, 1);
  r.push(1500, 6); // speech, by the detector, under the loudness bar
  r.push(1000, 4);
  await until(() => traceOf(r.home).length === 3, 'three lines');
  const [short, fragment, unopened] = traceOf(r.home);
  assert.deepEqual([short.gate, short.outcome, short.voiceMs], ['short', null, 90]);
  assert.deepEqual([fragment.gate, fragment.outcome, fragment.text], ['kept', 'fragment', 'um']);
  assert.deepEqual([unopened.gate, unopened.reason, unopened.lengthMs], ['unopened', 'quiet', 180]);
});

// Holds incantation C80.
test('GRIM-429 claim 5: a turn over our own line, or our own cue word, writes echo or cue-echo', async t => {
  const { r } = await listening(t, { engineOptions: { text: texts('A line we said.', 'Sparkling.') } });
  assert.match(await wait(r.home), /^ready /m);
  r.push(1000, 34);
  assert.equal(await spoken(r, 'A line we said.'), 'speaking\n');
  r.player.plays[0].end();
  await quiet(r);
  r.push(3163, 12); // the speaker's own tail, heard back
  r.push(1000, 15);
  await written(r, 1);
  r.push(3163, 12); // and a cue word, inside the echo window still
  r.push(1000, 15);
  await written(r, 2);
  assert.deepEqual(traceOf(r.home).map(x => x.outcome), ['echo', 'cue-echo']);
});

// Holds incantation C80.
test('GRIM-429 claim 5: of two phones that heard the same words, the second writes heard-twice', async t => {
  const { r } = await listening(t, { source: openPhonePipe, settings: { nameGatedCues: false } });
  assert.match(await wait(r.home), /^ready /m);
  r.push(1000, 34);
  const room = await phoneRoom(t, r);
  await room.open(1);
  await room.open(2, '[voice from Sam on "Hall"]');
  // The two phones' frames come in the same stretch of the clock, so their turns overlap in time.
  room.frames(1, 3163, 15);
  room.frames(1, 1000, 15);
  room.frames(2, 3163, 15);
  room.frames(2, 1000, 15);
  await written(r, 2);
  const lines = traceOf(r.home);
  assert.deepEqual(lines.map(x => [x.from, x.outcome]), [['phone 1', 'delivered'], ['phone 2', 'heard-twice']]);
});

// Holds incantation C80.
test('GRIM-429 claim 14: a trace write that fails leaves the turn delivered as before', async t => {
  const r = rig({ settings: { debugTrace: true }, engineOptions: { text: 'Still heard.' } });
  t.after(r.cleanup);
  mkdirSync(tracePath(r.home)); // a folder where the file goes: every write fails
  const l = await r.start();
  t.after(() => l.stop());
  assert.match(await wait(r.home), /^ready /m);
  r.turn();
  assert.match(await wait(r.home), /^Heard: "Still heard\."$/m);
});

// GRIM-510: the seven fixes from the 0.323.0 live check.

// Holds incantation C127.
test('GRIM-510 claim 1: 2 s of voice over a line stops it before the turn is transcribed; the lines behind it get say-held, and the next delivery says interrupted', async t => {
  const { r } = await listening(t);
  assert.match(await wait(r.home), /^ready /m);
  r.push(1000, 34);
  const channel = readChannel(r.home);
  assert.equal(await say(channel, 'A long answer about the build.', HANG_MS), 'speaking\n');
  const behind = say(channel, 'And a second line.', HANG_MS);
  await asked(r.home);
  r.push(3163, 66); // 1.98 s of talk over it: lowered, still playing
  assert.equal(r.player.stops, 0);
  r.push(3163, 1); // 2 s
  await until(() => r.player.stops === 1, 'the talk-over stops the line');
  assert.equal(r.engine.calls, 0, 'before any transcript');
  assert.equal(await behind, 'say-held\n');
  r.push(1000, 15);
  const out = await wait(r.home);
  assert.match(out, /^Heard \(after reply\): "hello there"$/m);
  assert.match(out, /^interrupted heard (?:nothing|".*")$/m);
});

// Holds incantation C127.
test('GRIM-510 claim 4: a turn over a line in another language than the answer language lets it back up and is delivered as a backchannel; the same in English, or with no language, stops it', async t => {
  for (const [said, stops] of [[{ text: 'わかるわかるわかる', lang: 'ja' }, false], [{ text: 'tell me the rest later', lang: 'en' }, true], ['tell me the rest later', true]]) {
    const { r } = await listening(t, { engineOptions: { text: () => said } });
    assert.match(await wait(r.home), /^ready /m);
    r.push(1000, 34);
    assert.equal(await spoken(r, 'A long answer about the build.'), 'speaking\n');
    r.push(3163, 16); // lowers the line
    r.push(1000, 15);
    await written(r, 1);
    const out = await wait(r.home);
    assert.match(out, /^Heard \(after reply\): "/m);
    if (stops) {
      assert.equal(r.player.stops, 1, `${JSON.stringify(said)} stops the line`);
    } else {
      assert.equal(r.player.stops, 0, 'a turn in another language stops nothing');
      await until(() => r.player.plays[0].levels.length === 2, 'and the line comes back up');
      assert.deepEqual(r.player.plays[0].levels.at(-1), [0, KNOBS.raiseMs]);
      assert.match(out, /^spoken ja answer en$/m);
    }
  }
});

// A canceller that takes nothing out: each frame is the person's, as the gate's person test reads it.
const passThroughAec = () => ({ active: true, ready: Promise.resolve(true), process: async (frame: Buffer) => frame, close() {} });

// Holds incantation C14.
test('GRIM-510 claim 5: with the canceller, a lone "Yep." whose frames pass the person test is delivered and stops a line that holds "yep"; with no frame passing, it is dropped as echo', async t => {
  for (const [amp, kept] of [[7000, true], [3163, false]] satisfies [number, boolean][]) {
    const { r } = await listening(t, { aec: passThroughAec(), engineOptions: { text: () => 'Yep.' }, knobs: { bargeGraceMs: 0, bargeWarmMs: 0 } });
    assert.match(await wait(r.home), /^ready /m);
    r.push(1000, 34);
    assert.equal(await spoken(r, 'Yep, the build passed and the tests are green.'), 'speaking\n');
    r.push(amp, 5); // a short "yep": 150 ms
    r.push(1000, 15);
    await written(r, 1);
    if (kept) {
      await until(() => r.player.stops === 1, 'the person\'s "yep" stops the line');
      assert.match(await wait(r.home), /^Heard \(after reply\): "Yep\."$/m);
    } else {
      assert.equal(r.player.stops, 0, 'an echo of the line stops nothing');
      await until(() => traceOf(r.home).length === 1, 'the turn is traced');
      assert.equal(traceOf(r.home)[0].outcome, 'echo');
    }
  }
});

// Holds incantation C84.
test('GRIM-510 claim 6: while Smart Turn runs a finished turn goes 1200 ms after its last voice (GRIM-599), or at an end-of-speech wait the owner set; without it, at the end-of-speech wait; the delivery says the wait used', async t => {
  const judge = { active: true, done: () => Promise.resolve(0.9), close() {} };
  for (const [settings, turnJudge, wait_] of [[{ endOfSpeechMs: 1500 }, judge, 1200], [{ endOfSpeechMs: 450 }, judge, 450], [{ endOfSpeechMs: 1500 }, undefined, 1500]] satisfies [{ endOfSpeechMs: number; }, { active: boolean; done: () => Promise<number>; close(): void; } | undefined, number][]) {
    const { r } = await listening(t, { settings, turnJudge });
    assert.match(await wait(r.home), /^ready /m);
    r.push(1000, 34);
    r.push(3163, 10);
    const still = async (frames: number) => {
      for (let i = 0; i < frames; i++) {
        r.push(1000);
        await new Promise(done => setImmediate(done)); // the hold looks at the clock on each frame
      }
    };
    const frames = Math.ceil(wait_ / 30);
    await still(frames - 1);
    assert.deepEqual(traceOf(r.home), [], `not gone before ${wait_} ms`);
    await still(1);
    assert.match(await wait(r.home), new RegExp(`^timing: wait ${wait_} stt \\d+$`, 'm'));
  }
});

// Holds incantation C203.
test('a listener that a press started hands nothing over before the release, then all of it in order, each turn marked as said early', async t => {
  const { r } = await listening(t, { press: true, engineOptions: { text: texts('run the tests', 'yes', 'wait', 'now the build') } });
  const pending = wait(r.home);
  await asked(r.home);
  for (const n of [1, 2, 3]) {
    r.turn();
    await written(r, n);
  }
  assert.equal(await byNow(pending), 'pending', 'neither the words nor ready have gone out');
  assert.equal(await cli(r.home, 'work-on'), 'held\n');
  assert.equal(await byNow(pending), 'pending', 'and no other ask lets them out');
  assert.equal(await cli(r.home, 'release'), 'released\n');
  const out = await comes(pending, 'the held turns go');
  assert.deepEqual(out.split('\n').filter((l: string) => /^(Heard|said early)/.test(l)), ['run the tests', 'yes', 'wait'].flatMap(text => ['said early: never a yes', `Heard: "${text}"`]));
  assert.match(out, /^ready /m);
  assert.equal(waitLines(out), out, 'a waiter prints every line of it');
  r.turn();
  const later = await wait(r.home);
  assert.match(later, /^Heard: "now the build"$/m);
  assert.doesNotMatch(later, /said early/);
});

// Holds incantation C203: the turn began before the release and its text came after it.
test('a turn that was spoken before the release is marked, also when its text comes later', async t => {
  let write!: (text: string) => void;
  const { r } = await listening(t, { press: true, engineOptions: { text: () => new Promise(done => (write = done)) } });
  r.turn();
  await until(() => r.engine.calls === 1, 'the turn is being written out');
  await cli(r.home, 'release');
  assert.match(await wait(r.home), /^ready /m);
  write('yes');
  assert.match(await wait(r.home), /^said early: never a yes\nHeard: "yes"$/m);
});

// Holds incantation C204.
test('a listener that holds its turns ends by itself on each closing phrase, and hands none of them on', async () => {
  for (const phrase of ['Stop.', "That's all.", 'Goodbye!', "We're done."]) {
    const r = rig({ press: true, engineOptions: { text: texts('run the tests', phrase) } });
    const l = await r.start();
    try {
      const pending = wait(r.home);
      await asked(r.home);
      r.turn();
      await written(r, 1);
      r.turn();
      assert.equal(await comes(l.done, `it ends at ${phrase}`), 'stopped');
      assert.equal(await pending, 'stopped\n');
      assert.ok(r.recorder.killed, 'its mic is closed');
    } finally {
      await l.stop();
      r.cleanup();
    }
  }
  const r = rig({ press: true, engineOptions: { text: 'stop' } });
  const l = await r.start();
  await cli(r.home, 'release');
  assert.match(await wait(r.home), /^ready /m);
  r.turn();
  assert.match(await wait(r.home), /^Heard: "stop"$/m, 'once the skill is loaded the chat ends voice');
  await l.stop();
  r.cleanup();
});

// Holds incantation C205. The computer's sleep is a jump of both clocks with one beat after it.
// Node's mocked Date would make up every beat of the night, so the date is moved apart from the timers.
test('a laptop\'s sleep does not count toward the time with no wait, and 60 seconds awake do', async t => {
  let date = Date.now();
  t.mock.method(Date, 'now', () => date);
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const awake = (ms: number) => {
    date += ms;
    t.mock.timers.tick(ms);
  };
  const r = rig({ press: true, knobs: { parentPollMs: 500 } });
  const l = await r.start();
  t.after(async () => {
    await l.stop();
    r.cleanup();
  });
  const held = wait(r.home);
  await asked(r.home);
  awake(90_000);
  assert.equal(await cli(r.home, 'ping'), 'alive\n', 'with a wait there it goes on');
  await cli(r.home, 'release');
  await held; // the ready line took the wait, and the time starts again
  awake(59_000);
  r.t += 8 * 3_600_000;
  date += 8 * 3_600_000;
  awake(500);
  assert.ok(existsSync(join(runDir(r.home), 'status')), 'a night asleep is one beat');
  assert.equal(await cli(r.home, 'ping'), 'alive\n');
  awake(500);
  assert.ok(!existsSync(join(runDir(r.home), 'status')), 'an end takes its status file away at once');
  assert.equal(await comes(l.done, 'it ends'), 'ended');
});

// Holds incantation C206. The mod's limit comes first; this one is for a mod that is gone or that lost count.
test('a listener that holds its turns for 330 seconds ends by itself, also with a wait there, and a released one goes on', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  const starts = async () => {
    const r = rig({ press: true, knobs: { parentPollMs: 500 } });
    t.after(r.cleanup);
    return { r, l: await r.start() };
  };
  const held = await starts();
  const waiting = wait(held.r.home);
  await asked(held.r.home);
  const released = await starts();
  await cli(released.r.home, 'release');
  await wait(released.r.home);
  const next = wait(released.r.home);
  await asked(released.r.home);
  t.mock.timers.tick(329_500);
  assert.equal(await cli(held.r.home, 'ping'), 'alive\n');
  t.mock.timers.tick(500);
  assert.equal(await comes(held.l.done, 'it ends'), 'ended');
  assert.ok(held.r.recorder.killed, 'its mic is closed');
  await waiting;
  assert.equal(await cli(released.r.home, 'ping'), 'alive\n');
  await released.l.stop();
  await next;
});

// Holds incantation C201.
test('a listener that a press started ends when the chat\'s process does', async t => {
  let isThere = true;
  const { l } = await listening(t, { press: true, parentAlive: () => isThere });
  isThere = false;
  assert.equal(await comes(l.done, 'it ends'), 'ended');
});

// Holds incantation C202.
test('a stop or a wait that a chat\'s mod sends never ends or hears a listener that another chat or app started', async t => {
  const run = (word: string, home: string, args: string[], chat: string) => new Promise<string>(done =>
    execFile(process.execPath, [LISTEN, word, ...args], { env: { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_PID: chat }, encoding: 'utf8', timeout: HANG_MS, windowsHide: true }, (_error, out) => done(out)));
  const stop = (home: string, args: string[], chat: string) => run('stop', home, args, chat);
  const at = async (chat?: number | null) => {
    const { r } = await listening(t, { chat });
    return r.home;
  };
  const [own, app, old, nameless] = [await at(4321), await at(null), await at(), await at(4321)];
  assert.deepEqual(await Promise.all([stop(own, ['chat'], '1234'), stop(app, ['chat'], '1234')]), Array(2).fill('listener: another chat\'s\n'));
  assert.deepEqual([await cli(own, 'ping'), await cli(app, 'ping')], ['alive\n', 'alive\n']);
  assert.equal(await run('wait', own, ['chat'], '1234'), 'listener error ended\n', 'and leaves the place of the one that waits free');
  assert.match(await run('wait', own, ['chat'], '4321'), /^ready /m);
  // Where either side is not known the mic closes, and a stop with no `chat` ends any listener.
  assert.deepEqual(await Promise.all([stop(own, ['chat'], '4321'), stop(app, [], '1234'), stop(old, ['chat'], '1234'), stop(nameless, ['chat'], '')]), Array(4).fill('listener stopped\n'));
});

// Holds incantation C202.
test('a listener is its chat\'s by the process that Claude Code names, nobody\'s with no name, and no chat\'s when an app holds it', t => {
  const before = process.env.CLAUDE_PID;
  t.after(() => (before === undefined ? delete process.env.CLAUDE_PID : (process.env.CLAUDE_PID = before)));
  process.env.CLAUDE_PID = '4321';
  assert.deepEqual([chatOf(false), chatOf(true)], [4321, null]);
  process.env.CLAUDE_PID = '';
  assert.deepEqual([chatOf(false), chatOf(true)], [undefined, null]);
});

// Holds incantation C201.
test('a start takes its place before it lists the mics', async t => {
  let lists!: () => void;
  const recorder = fakeRecorder();
  const list = recorder.list;
  recorder.list = () => new Promise(done => (lists = () => done(list())));
  const first = rig({ recorder, press: true });
  t.after(first.cleanup);
  const starting = first.start();
  await until(() => lists !== undefined, 'the first lists the mics');
  const second = rig({ home: first.home });
  await assert.rejects(second.start(), { reason: 'busy' });
  assert.equal(second.recorder.listed, 0);
  lists();
  await (await starting).stop();
});

// Holds incantation C201.
test('of two starts at one moment the later opens no mic, and a start that was killed blocks none', async () => {
  let warm!: () => void;
  const health = new Promise<boolean>(done => (warm = () => done(true)));
  const first = rig({ engine: Object.assign(fakeEngine(), { health: () => health }) });
  const second = rig({ home: first.home, press: true });
  const starting = first.start();
  const claim = join(runDir(first.home), 'claim');
  await until(() => existsSync(claim), 'the first has its place');
  await assert.rejects(second.start(), { reason: 'busy' });
  assert.ok(existsSync(claim), 'and leaves the first its place');
  assert.equal(second.recorder.spawned.length, 0);
  warm();
  const l = await starting;
  assert.ok(!existsSync(claim), 'the place is free once it can be reached');
  await assert.rejects(second.start(), { reason: 'busy' });
  await l.stop();
  writeFileSync(claim, '999999999');
  const third = rig({ home: first.home });
  await (await third.start()).stop();
  first.cleanup();
});
