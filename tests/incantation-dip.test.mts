// Other sound goes down while a line plays (incantation C24). Claims 1 to 5 run the
// real worker's passes through tests/incantation-dip-worker.py; claims 6 to 9 are
// the Node side, with a fake worker, and the listener with a fake dip.

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { DIP_WORKER, liftWav, makeDip } from '../skills/incantation/scripts/dip.mjs';
import { main, readChannel, waitLines } from '../skills/incantation/scripts/listen.mjs';
import { FAMILIAR_PRESETS, readSettings, settingsPath } from '../skills/incantation/scripts/lib.mjs';
import { OUT_RATE, makeStreamPlayer, wavSamples } from '../skills/incantation/scripts/stream.mjs';
import { sidesAt } from '../brigade/service/stand-in.mts';
import { HANG_MS, asked, cli, passing, rig, spoken, texts, until, wait } from './incantation-listen-fixture.mts';
import type { RigOptions } from './incantation-listen-fixture.mts';


const python = ['python3', 'python'].find(p => spawnSync(p, ['-I', '-c', 'import sys; sys.exit(sys.version_info < (3, 10))'], { timeout: HANG_MS }).status === 0);
// Holds incantation C24.
test('the worker lowers once, keeps what the person moved, repairs after a kill, and follows the rules for what is lowered', { skip: python ? false : 'no Python 3.10 or later here' }, () => {
  const r = spawnSync(python!, ['-I', fileURLToPath(new URL('./incantation-dip-worker.py', import.meta.url)), DIP_WORKER], { encoding: 'utf8', timeout: 60_000 });
  assert.equal(r.status, 0, `${r.error ?? ''}${r.stdout}${r.stderr}`);
  assert.ok(Number(/^Ran (\d+) tests/m.exec(r.stderr)?.[1]) >= 25, r.stderr);
});

const HOME = join('fake', 'home');
const ENV = { PATH: 'p', HF_TOKEN: 'secret', XDG_RUNTIME_DIR: '/run/user/1', PULSE_SERVER: 'unix:/x', PULSE_COOKIE: '/c', DISPLAY: ':0' };

type FakeWorker = EventEmitter & { stdin: PassThrough; stdout: PassThrough; kills: string[]; kill: (signal: string) => unknown };

// A worker the test answers for: the words it was sent are in `sent`.
function fakeWorker(options = {}) {
  const child = new EventEmitter() as FakeWorker;
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.kills = [];
  child.kill = signal => child.kills.push(signal);
  const sent: any[] = [];
  child.stdin.on('data', (d: any) => sent.push(...d.toString().trim().split('\n')));
  const calls: any[] = [];
  const dip = makeDip({ home: HOME, platform: 'linux', env: ENV, dB: 6, python: 'PY', worker: 'D.py', exists: () => true, makeKey() {}, spawn: (file: string, args: string[], opts: object) => (calls.push({ file, args, opts }), child), ...options } as object);
  return { dip, child, sent, calls, say: (line: string) => child.stdout.write(`${line}\n`) };
}

test('the worker starts as the others do, and on Linux also with what finds the sound server', () => {
  for (const platform of ['linux', 'darwin', 'win32']) {
    const { calls: [{ file, args, opts }] } = fakeWorker({ platform });
    assert.equal(file, 'PY');
    assert.deepEqual(args, ['-I', 'D.py', '6']);
    assert.equal(opts.shell, false);
    assert.deepEqual(opts.stdio, ['pipe', 'pipe', 'ignore']);
    assert.equal(opts.cwd, join(HOME, '.grimoire', 'incantation'));
    assert.deepEqual(Object.keys(opts.env).sort(), ['HF_HOME', 'HF_HUB_OFFLINE', 'PATH', ...(platform === 'linux' ? ['PULSE_COOKIE', 'PULSE_SERVER', 'XDG_RUNTIME_DIR'] : [])]);
  }
});

test('a late answer lifts nothing and is not taken for the next one', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { dip, sent, say } = fakeWorker();
  const first = dip.down();
  t.mock.timers.tick(250);
  assert.equal(await first, 0);
  const second = dip.down();
  say('down 1 6');
  say('down 2 5.98');
  assert.equal(await second, 5.98);
  const third = dip.down();
  t.mock.timers.tick(249);
  say('down 3 6');
  assert.equal(await third, 6, 'it waits that long');
  assert.deepEqual(sent, ['down 1', 'up', 'down 2', 'down 3']);
  assert.equal(dip.missing, false);
});

test('lines said back to back keep one dip, which ends 600 ms after the last', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { dip, sent, say } = fakeWorker();
  for (const n of [1, 2]) {
    const down = dip.down();
    say(`down ${n} 0`);
    assert.equal(await down, 0);
    dip.up();
    t.mock.timers.tick(599);
  }
  await new Promise(setImmediate);
  assert.deepEqual(sent, ['down 1', 'down 2']);
  t.mock.timers.tick(1);
  await new Promise(setImmediate);
  assert.deepEqual(sent, ['down 1', 'down 2', 'up']);
});

test('close ends stdin at once, and kills only after a second', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const good = fakeWorker();
  const closed = good.dip.close();
  assert.equal(good.child.stdin.writableEnded, true);
  good.child.emit('exit', 0);
  await closed;
  t.mock.timers.tick(5000);
  assert.deepEqual(good.child.kills, []);

  const stuck = fakeWorker();
  const late = stuck.dip.close();
  t.mock.timers.tick(999);
  assert.deepEqual(stuck.child.kills, []);
  t.mock.timers.tick(1);
  await late;
  assert.deepEqual(stuck.child.kills, ['SIGKILL']);
});

test('a worker that says none, exits or cannot start is missing, and holds up no line', async () => {
  const no = fakeWorker();
  const down = no.dip.down();
  no.say('none 1');
  assert.equal(await down, 0);
  assert.equal(no.dip.missing, true);

  const died = fakeWorker();
  const waiting = died.dip.down();
  died.child.emit('exit', 1);
  assert.equal(await waiting, 0);
  assert.equal(died.dip.missing, true);
  await died.dip.close();

  for (const options of [{ exists: () => false }, { spawn: () => { throw new Error('spawn'); } }]) {
    const { dip } = fakeWorker(options);
    assert.equal(dip.missing, true);
    assert.equal(await dip.down(), 0);
    dip.up();
    await dip.close();
  }
});

const wav = (samples: number[]) => {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0, 'latin1');
  b.write('WAVE', 8, 'latin1');
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(OUT_RATE, 24);
  b.writeUInt16LE(16, 34);
  samples.forEach((s: any, i: number) => b.writeInt16LE(s, 44 + i * 2));
  return b;
};

test('the lift is exact below the knee and never reaches past full scale', () => {
  const plain = [0, 1000, -1000, 13000, -13000, 16000, 24000, -24000, 32767, -32768];
  const got = [...wavSamples(liftWav(wav(plain), 6))!.samples];
  const gain = 10 ** (6 / 20);
  for (const i of [0, 1, 2, 3, 4]) assert.equal(got[i], Math.round(plain[i] * gain));
  assert.ok(got[5] < 31500 && got[5] > 0.8 * 32768, 'above the knee it bends');
  assert.ok(got[6] > got[5] && got[8] >= got[6] && got[8] <= 32767);
  assert.ok(got[7] < got[4] && got[9] >= -32767);
  assert.equal(got.length, plain.length);
  const odd = Buffer.from('RIFF-made-up-audio');
  assert.equal(liftWav(odd, 6), odd, 'what is no plain WAV plays as it is');
});

test('the steady player plays the lifted line, and the canceller gets the plain one', () => {
  const written: Buffer[] = [];
  const reference: number[] = [];
  const child = new EventEmitter() as EventEmitter & { stdin: PassThrough; stderr: PassThrough; kill: () => void };
  child.stdin = new PassThrough();
  child.stdin.on('data', (d: any) => written.push(d));
  child.stderr = new PassThrough();
  child.kill = () => {};
  const player = makeStreamPlayer({ ffplay: 'f', exists: () => true, spawn: () => child, timers: false, leadMs: 300, onWrite: (s: Int16Array) => reference.push(...s) } as object);
  const plain = wav(new Array(2400).fill(1000));
  player!.play(plain, liftWav(plain, 6));
  for (let i = 0; i < 20; i++) player!.pump(30);
  const out = Buffer.concat(written);
  const heard = [];
  for (let i = 0; i < out.length; i += 2) if (out.readInt16LE(i)) heard.push(out.readInt16LE(i));
  assert.deepEqual([...new Set(heard)], [1995]);
  assert.equal(heard.length, 2400);
  assert.equal(reference.filter(s => s === 1000).length, 1600, 'the same 100 ms, at 16 kHz');
  assert.ok(reference.every(s => s <= 1000));
  player!.close();
});

// The dip a listener test drives: what was asked of it, in order.
function fakeDip({ lift = 0, missing = false, hold = () => {} }: { lift?: number; missing?: boolean; hold?: (n: number) => unknown } = {}) {
  const log: any[] = [];
  return {
    log,
    missing,
    down: async () => {
      log.push('down');
      await hold(log.length);
      return lift;
    },
    up: () => log.push('up'),
    close: async () => log.push('close'),
  };
}
const started = async (t: TestContext, options: RigOptions) => {
  const r = rig(options);
  const listener = await r.start();
  const { port } = readChannel(r.home);
  t.after(async () => {
    await listener.stop();
    // Each clears its own timer as it closes, which a later test's mocked clock would not do.
    await until(() => sidesAt(port).length === 0, 'every connection to the listener is closed');
    r.cleanup();
  });
  assert.match(await wait(r.home), /^ready /m);
  return { r, listener };
};

// Holds incantation C24.
test('the sound is down before a line starts, and comes up when it ends or fails', async t => {
  let playing = 0;
  const dip = fakeDip({ hold: () => (playing = r.player.plays.length) });
  const { r } = await started(t, { dip });
  for (const [i, outcome] of ['ended', 'failed'].entries()) {
    assert.equal(await spoken(r, 'A line.'), 'speaking\n');
    assert.equal(playing, i, 'nothing plays until the sound is down');
    assert.deepEqual(dip.log, i ? ['down', 'up', 'down'] : ['down']);
    r.player.plays[i].end(outcome);
    await until(() => dip.log.length === 2 * (i + 1), 'the sound comes up');
  }
  assert.deepEqual(dip.log, ['down', 'up', 'down', 'up']);
});

// Holds incantation C24.
test('the sound comes up after a barge-in\'s turn cut the line and after a line a kept turn cut', async t => {
  const barged = fakeDip();
  const { r } = await started(t, { dip: barged });
  r.push(1000, 34);
  await spoken(r, 'A line that is cut.');
  r.push(3163, 15); // lowers the line (GRIM-429 S6.1)
  r.push(1000, 15); // and the turn's words stop it
  await until(() => r.player.stops === 1, 'the barge-in');
  await until(() => barged.log.at(-1) === 'up', 'the sound comes up');
  assert.deepEqual(barged.log, ['down', 'up']);

  // A short "no" over the line is under the barge-in's length, and is kept.
  const kept = fakeDip();
  const { r: s } = await started(t, { dip: kept });
  s.push(1000, 34);
  await spoken(s, 'Another line.');
  s.push(3163, 8);
  s.push(1000, 15);
  await until(() => s.player.stops === 1, 'the kept turn');
  await until(() => kept.log.at(-1) === 'up', 'the sound comes up');
  assert.deepEqual(kept.log, ['down', 'up']);
});

test('a stop closes the dip after the player', async t => {
  const dip = fakeDip();
  const { r, listener } = await started(t, { dip });
  await spoken(r, 'A line.');
  let stops;
  (dip as { close: () => Promise<unknown> }).close = async () => {
    stops = r.player.stops;
    dip.log.push('close');
  };
  await listener.stop();
  assert.equal(stops, 1);
  assert.ok(dip.log.includes('close'));
});

test('a person who starts to speak while the sound goes down is not spoken over', async t => {
  let release!: (value?: unknown) => void;
  const held = new Promise(r => (release = r));
  const dip = fakeDip({ hold: (n: number) => (n === 1 ? held : undefined) });
  const { r } = await started(t, { dip, engineOptions: { text: texts('you') } }); // a fragment: dropped, so the line goes on
  r.push(1000, 34);
  const answer = spoken(r, 'A line.');
  await until(() => dip.log.length === 1, 'the sound goes down');
  r.push(3163, 15);
  await until(async () => (await cli(r.home, 'status')) === 'hearing\n', 'the person is heard');
  release();
  await until(() => dip.log.length === 2, 'the sound comes up again');
  assert.equal(r.player.plays.length, 0);
  r.push(1000, 15);
  assert.equal(await answer, 'speaking\n');
  assert.deepEqual(dip.log, ['down', 'up', 'down']);
});

// Holds incantation C9.
test('GRIM-779: a line makes no sound when the voice is muted while the sound goes down', async t => {
  let release!: (value?: unknown) => void;
  const held = new Promise(r => (release = r));
  const dip = fakeDip({ hold: () => held });
  const { r } = await started(t, { dip });
  const answer = spoken(r, 'A line.');
  await until(() => dip.log.length === 1, 'the sound goes down');
  await cli(r.home, 'mute-voice');
  release();
  assert.equal(await answer, 'speaking\n');
  assert.deepEqual(dip.log, ['down', 'up']);
  assert.equal(r.player.plays.length, 0);
});

// Holds incantation C24.
test('a spinner word and a muted voice make no dip', async t => {
  const dip = fakeDip();
  const { r } = await started(t, { dip });
  await until(() => r.engine.spun === FAMILIAR_PRESETS.wisp.cues.length, 'the spinner words are made');
  r.turn();
  assert.match(await wait(r.home), /Heard/);
  r.push(1000, 60); // the quiet a cue waits for
  await until(() => r.player.spinners.length === 1, 'a spinner word');
  await cli(r.home, 'mute-voice');
  assert.equal(await spoken(r, 'A silent line.'), 'speaking\n');
  assert.deepEqual(dip.log, []);
});

test('without the steady player the fallback gets the lifted line, and the canceller the plain one', async t => {
  const plain = wav(new Array(24_000).fill(1000));
  let top = 0;
  const aec = { active: true, close() {}, process: async (mic: Buffer, ref: Buffer) => ((top = Math.max(top, ref.readInt16LE(0))), mic) };
  const { r } = await started(t, { dip: fakeDip({ lift: 6 }), engineOptions: { synth: plain }, aec });
  await spoken(r, 'A line.');
  assert.deepEqual(r.player.plays[0].wav, liftWav(plain, 6));
  r.push(1000, 3);
  await until(() => top > 0, 'the canceller has the line');
  assert.equal(top, 1000);
});

const said = async (home: string, command: string) => {
  const out: any = [];
  const write = process.stdout.write;
  process.stdout.write = (text: any, ...rest: any[]) => (typeof text === 'string' ? (out.push(text), true) : write.call(process.stdout, text, ...rest));
  try {
    await main(['node', 'listen.mjs', command], home);
  } finally {
    process.stdout.write = write;
  }
  return out.join('');
};

// Holds incantation C25.
test('dip-off and dip-on hold from the next line, and leave no key in the file when on', async t => {
  // The reply's tail runs on the test's clock, moved on at each look (GRIM-532).
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  const dip = fakeDip();
  const { r } = await started(t, { dip });
  const line = async () => {
    await spoken(r, 'A line.');
    r.player.plays.at(-1)!.end();
    await passing(t.mock, cli(r.home, 'idle'), 'the listener is idle', 50);
  };
  const before = JSON.parse(readFileSync(settingsPath(r.home), 'utf8'));
  assert.equal(await said(r.home, 'dip-off'), 'dip-off\n');
  assert.equal((readSettings(r.home) as { dip?: boolean }).dip, false);
  await line();
  assert.deepEqual(dip.log, []);
  assert.equal(await said(r.home, 'dip-on'), 'dip-on\n');
  assert.deepEqual(JSON.parse(readFileSync(settingsPath(r.home), 'utf8')), before);
  await line();
  assert.deepEqual(dip.log, ['down', 'up']);
});

test('with no settings the commands say so and write nothing', async t => {
  const r = rig();
  t.after(r.cleanup);
  writeFileSync(settingsPath(r.home), '{"dip":"no"}');
  assert.equal(await said(r.home, 'dip-off'), 'listener error settings\n');
  assert.equal(readFileSync(settingsPath(r.home), 'utf8'), '{"dip":"no"}');
});

// Holds incantation C25.
test('dip-none comes once, with another delivery, and never with the dip off', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  assert.equal(waitLines('dip-none\n'), 'dip-none\n');
  const hear = async (r: any) => {
    r.turn();
    return passing(t.mock, wait(r.home), 'the turn is delivered', 50);
  };
  const line = async (r: any) => {
    await spoken(r, 'A line.');
    r.player.plays.at(-1)!.end();
    await passing(t.mock, cli(r.home, 'idle'), 'the listener is idle', 50);
  };
  const { r } = await started(t, { dip: fakeDip({ missing: true }), knobs: { echoHoldMs: 0 } });
  const pending = wait(r.home);
  await line(r);
  assert.equal(await cli(r.home, 'ping'), 'alive\n');
  assert.equal((await asked(r.home)).length, 1, 'it wakes nobody');
  r.turn();
  assert.match(await passing(t.mock, pending, 'the turn is delivered', 50), /Heard[^]*\ndip-none\n/);
  await line(r);
  assert.doesNotMatch(await hear(r), /dip-none/);

  const { r: s } = await started(t, { dip: fakeDip({ missing: true }), settings: { dip: false } });
  await line(s);
  assert.doesNotMatch(await hear(s), /dip-none/);
});
