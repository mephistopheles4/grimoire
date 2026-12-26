// Tests of scripts/player.mjs (docs/spec/incantation/03-modules.md, T18): the player the
// listener owns. Everything runs on a fake spawn and made-up paths; nothing here
// opens an audio device or plays a sound. The same tests run on every platform.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { findPlayer, makePlayer } from '../skills/incantation/scripts/player.mjs';
import { OUT_RATE, makeStreamPlayer } from '../skills/incantation/scripts/stream.mjs';
import { heardNotice, playedPart } from '../skills/incantation/scripts/gate.mjs';

const WIN_REC = 'C:\\tools\\ffmpeg\\bin\\ffmpeg.exe';
const NIX_REC = '/opt/ffmpeg/bin/ffmpeg';
const only = (...paths: string[]) => (p: any) => paths.includes(p);

test('ffplay beside the pinned recorder is the player, reading the WAV on stdin, with no window', () => {
  const win = findPlayer({ platform: 'win32', recorder: WIN_REC, exists: only('C:\\tools\\ffmpeg\\bin\\ffplay.exe') } as object);
  assert.equal(win!.file, 'C:\\tools\\ffmpeg\\bin\\ffplay.exe');
  assert.deepEqual(win!.args, ['-nodisp', '-autoexit', '-loglevel', 'quiet', '-i', 'pipe:0']);
  assert.equal(win!.via, 'stdin');
  const nix = findPlayer({ platform: 'linux', recorder: NIX_REC, exists: only('/opt/ffmpeg/bin/ffplay', '/usr/bin/paplay') } as object);
  assert.equal(nix!.file, '/opt/ffmpeg/bin/ffplay', 'ffplay first, a system player only when it is missing');
  assert.equal(nix!.via, 'stdin');
});

// Holds incantation C46.
test('ffplay is found beside the recorder and nowhere else: a PATH entry never stands in for it', () => {
  const seen: string[] = [];
  findPlayer({ platform: 'linux', recorder: NIX_REC, exists: (p: string) => (seen.push(p), false) } as object);
  assert.ok(seen.includes('/opt/ffmpeg/bin/ffplay'));
  assert.ok(seen.every(p => p.startsWith('/opt/ffmpeg/') || p.startsWith('/usr/bin/')), `looked only beside the recorder and in /usr/bin: ${seen.join(', ')}`);
});

// Holds incantation C46.
test('without ffplay each platform falls back to its own system player, on a file', () => {
  const mac = findPlayer({ platform: 'darwin', recorder: NIX_REC, exists: only('/usr/bin/afplay') } as object);
  assert.equal(mac!.file, '/usr/bin/afplay');
  assert.equal(mac!.via, 'file');
  const pulse = findPlayer({ platform: 'linux', recorder: NIX_REC, exists: only('/usr/bin/paplay', '/usr/bin/aplay') } as object);
  assert.equal(pulse!.file, '/usr/bin/paplay');
  const alsa = findPlayer({ platform: 'linux', recorder: NIX_REC, exists: only('/usr/bin/aplay') } as object);
  assert.equal(alsa!.file, '/usr/bin/aplay');
  assert.ok(alsa!.args.includes('-q'));
  const win = findPlayer({ platform: 'win32', recorder: WIN_REC, exists: (p: string) => /WindowsPowerShell\\v1\.0\\powershell\.exe$/i.test(p), env: { SystemRoot: 'C:\\Windows' } } as object);
  assert.match(win!.file, /^C:\\Windows\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe$/i);
  assert.equal(win!.via, 'file');
  assert.ok(win!.args.includes('-NoProfile') && win!.args.includes('-NonInteractive'));
  assert.ok(win!.args.every(a => !/[A-Za-z]:\\|\.wav/.test(a)), 'the file name is passed in the environment, never inside the command text');
  assert.equal(win!.fileEnv, 'INCANTATION_WAV');
});

test('no player at all is null, so the listener can say so instead of failing mid-reply', () => {
  assert.equal(findPlayer({ platform: 'linux', recorder: NIX_REC, exists: () => false } as object), null);
  assert.equal(findPlayer({ platform: 'win32', recorder: WIN_REC, exists: () => false, env: {} } as object), null);
  assert.equal(findPlayer({ platform: 'linux', recorder: '', exists: () => true } as object)?.file, '/usr/bin/paplay', 'a missing recorder path only drops the ffplay row');
});

function fakeSpawn() {
  const calls: any[] = [];
  const spawn = (file: string, args: any, options: any): any => {
    const child = new EventEmitter() as EventEmitter & { stdin: PassThrough; received: Buffer[]; killed: number; kill: () => void };
    child.stdin = new PassThrough();
    child.received = [];
    child.stdin.on('data', d => child.received.push(d));
    child.killed = 0;
    child.kill = () => {
      child.killed++;
      setImmediate(() => child.emit('exit', null, 'SIGTERM'));
    };
    calls.push({ file, args, options, child });
    return child;
  };
  return { spawn, calls };
}

const WAV = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(40, 1)]);

// Holds incantation C40.
test('a play spawns the player with no shell, the WAV on its stdin, and none of the reply text anywhere in the command', async () => {
  const s = fakeSpawn();
  const player = makePlayer({ platform: 'linux', recorder: NIX_REC, exists: only('/opt/ffmpeg/bin/ffplay'), spawn: s.spawn } as object);
  const h = player.play(WAV);
  assert.equal(s.calls.length, 1);
  const { file, args, options, child } = s.calls[0];
  assert.equal(file, '/opt/ffmpeg/bin/ffplay');
  assert.equal(options.shell, false);
  assert.equal(options.windowsHide, true);
  assert.deepEqual(args, ['-nodisp', '-autoexit', '-loglevel', 'quiet', '-i', 'pipe:0']);
  assert.deepEqual(Buffer.concat(child.received), WAV);
  child.emit('exit', 0, null);
  assert.equal(await h!.done, 'ended');
});

test('stop kills the player and says it was killed; a second stop does nothing more', async () => {
  const s = fakeSpawn();
  const player = makePlayer({ platform: 'linux', recorder: NIX_REC, exists: only('/opt/ffmpeg/bin/ffplay'), spawn: s.spawn } as object);
  const h = player.play(WAV);
  h!.stop();
  h!.stop();
  assert.equal(await h!.done, 'killed');
  assert.equal(s.calls[0].child.killed, 1);
});

test('a player that cannot start, or that exits with a failure, says failed', async () => {
  const s = fakeSpawn();
  const player = makePlayer({ platform: 'linux', recorder: NIX_REC, exists: only('/opt/ffmpeg/bin/ffplay'), spawn: s.spawn } as object);
  const a = player.play(WAV);
  s.calls[0].child.emit('error', new Error('ENOENT'));
  assert.equal(await a!.done, 'failed');
  const b = player.play(WAV);
  s.calls[1].child.emit('exit', 1, null);
  assert.equal(await b!.done, 'failed');
});

test('a player whose stdin breaks mid-write says failed and never throws', async () => {
  const s = fakeSpawn();
  const player = makePlayer({ platform: 'linux', recorder: NIX_REC, exists: only('/opt/ffmpeg/bin/ffplay'), spawn: s.spawn } as object);
  const h = player.play(WAV);
  s.calls[0].child.stdin.emit('error', new Error('EPIPE'));
  s.calls[0].child.emit('exit', 1, null);
  assert.equal(await h!.done, 'failed');
});

// Holds incantation C39, incantation C40.
test('a file player gets a private temp file that is gone once it ends, is killed or fails', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'incantation-play-'));
  try {
    const s = fakeSpawn();
    const player = makePlayer({ platform: 'darwin', recorder: NIX_REC, exists: only('/usr/bin/afplay'), spawn: s.spawn, tempDir: dir } as object);
    const h = player.play(WAV);
    const path = s.calls[0].args.at(-1);
    assert.ok(path.startsWith(dir), 'in the private run folder');
    assert.match(path, /play-[0-9a-f]{8,}\.wav$/);
    assert.deepEqual(readFileSync(path), WAV);
    if (process.platform !== 'win32') assert.equal(statSync(path).mode & 0o777, 0o600);
    s.calls[0].child.emit('exit', 0, null);
    assert.equal(await h!.done, 'ended');
    assert.equal(existsSync(path), false);

    const k = player.play(WAV);
    const kpath = s.calls[1].args.at(-1);
    k!.stop();
    assert.equal(await k!.done, 'killed');
    assert.equal(existsSync(kpath), false, 'removed after a kill');

    const f = player.play(WAV);
    const fpath = s.calls[2].args.at(-1);
    s.calls[2].child.emit('error', new Error('x'));
    assert.equal(await f!.done, 'failed');
    assert.equal(existsSync(fpath), false, 'removed after a failure');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('GRIM-692: a line played from a file is over when its file cannot be deleted', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'incantation-play-'));
  try {
    const s = fakeSpawn();
    const rm = () => {
      throw new Error('EBUSY');
    };
    const player = makePlayer({ platform: 'darwin', recorder: NIX_REC, exists: only('/usr/bin/afplay'), spawn: s.spawn, tempDir: dir, rm } as object);
    const h = player.play(WAV);
    s.calls[0].child.emit('exit', 0, null);
    assert.equal(await h!.done, 'ended');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('on Windows the file name goes to the player in the environment, not in the command text', () => {
  const dir = mkdtempSync(join(tmpdir(), 'incantation-play-'));
  try {
    const s = fakeSpawn();
    const player = makePlayer({ platform: 'win32', recorder: WIN_REC, exists: (p: any) => /powershell\.exe$/i.test(p), spawn: s.spawn, tempDir: dir, env: { SystemRoot: 'C:\\Windows' } } as object);
    player.play(WAV);
    const { args, options } = s.calls[0];
    assert.ok(options.env.INCANTATION_WAV.startsWith(dir));
    assert.ok(args.every((a: any) => !a.includes(dir)));
    assert.equal(options.shell, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('with no player the maker says so and a play never spawns', () => {
  const s = fakeSpawn();
  const player = makePlayer({ platform: 'linux', recorder: NIX_REC, exists: () => false, spawn: s.spawn } as object);
  assert.equal(player.available, false);
  assert.equal(player.play(WAV), null);
  assert.equal(s.calls.length, 0);
});

// GRIM-429 S4: how far a cut line got. Each player says what share of the line was heard, and the
// estimate keeps the whole words of the line's text up to that share. No player and no estimate
// reads which voice engine made the line: the audio here comes from a made-up engine, a tone.

// A 16-bit mono WAV of a tone, `seconds` long, at OUT_RATE: what a made-up engine gives.
function toneWav(seconds: number) {
  const n = Math.round(OUT_RATE * seconds);
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0, 'latin1');
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(OUT_RATE, 24);
  b.writeUInt32LE(OUT_RATE * 2, 28);
  b.writeUInt16LE(16, 34);
  for (let i = 0; i < n; i++) b.writeInt16LE(i % 2 ? 4000 : -4000, 44 + i * 2);
  return b;
}

test('incantation C81: the estimate keeps the whole words up to the share that played, and drops the word the share falls inside', () => {
  const text = 'one two three four five six seven eight';
  assert.equal(playedPart(text, 0.5), 'one two three four', 'half of 39 characters falls inside "five"');
  assert.equal(playedPart(text, 1), text, 'a line played in full is whole');
  assert.equal(playedPart(text, 0), '');
  assert.equal(playedPart(text, 0.02), '', 'a share inside the first word keeps nothing');
  assert.equal(playedPart(text, Number.NaN), '', 'a share that is not a number keeps nothing');
  assert.equal(playedPart(text, 7), text, 'a share past the end is the whole line');
});

test("incantation C81: the stream player's share is the samples written up to the cut, less its latency, over the line's samples", () => {
  let clock = 0;
  const spawn = (): any => {
    const kid: any = new EventEmitter();
    kid.stderr = new EventEmitter();
    kid.stdin = new EventEmitter();
    // As ffplay -stats prints: its output has taken audio.
    kid.stdin.write = () => (kid.stderr.emit('data', Buffer.from('   1.00 M-A:  0.000 fd=   0 aq=   10KB vq=    0KB sq=    0B \r', 'latin1')), true);
    kid.stdin.end = () => {};
    kid.kill = () => {};
    return kid;
  };
  const stream = makeStreamPlayer({ ffplay: 'ffplay', exists: () => true, spawn, now: () => clock, timers: false, latencyMs: 400, leadMs: 100 } as object);
  stream!.tick(); // the output opens and takes its first audio
  const h = stream!.play(toneWav(4));
  assert.equal(h!.played(), 0, 'nothing heard before its first sample is written');
  const step = (until: number) => {
    while (clock < until) {
      clock += 20;
      stream!.tick();
    }
  };
  step(300);
  const before = h!.played();
  assert.ok(before < 0.01, `written ahead and inside the latency, nothing is heard yet: ${before}`);
  step(2600);
  const half = h!.played();
  assert.ok(half > 0.42 && half < 0.55, `about two of four seconds heard: ${half}`);
  h!.stop();
  stream!.close();
});

// Holds incantation C17.
test('GRIM-429 claim 9: a lowered line scales the samples the stream player writes and the canceller\'s reference alike, and a raise brings both back', () => {
  let clock = 0;
  const writes: Int16Array[] = [];
  const spawn = (): any => {
    const kid: any = new EventEmitter();
    kid.stderr = new EventEmitter();
    kid.stdin = new EventEmitter();
    kid.stdin.write = (b: any) => (writes.push(new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))), kid.stderr.emit('data', Buffer.from('   1.00 M-A:  0.000 fd=   0 aq=   10KB vq=    0KB sq=    0B \r', 'latin1')), true);
    kid.stdin.end = () => {};
    kid.kill = () => {};
    return kid;
  };
  const refs: Int16Array[] = [];
  const stream = makeStreamPlayer({ ffplay: 'ffplay', exists: () => true, spawn, now: () => clock, timers: false, latencyMs: 400, leadMs: 100, onWrite: (s: any) => refs.push(s) } as object);
  stream!.tick();
  const h = stream!.play(toneWav(4));
  const step = (ms: number) => {
    for (const end = clock + ms; clock < end; ) {
      clock += 20;
      stream!.tick();
    }
  };
  const peak = (list: Int16Array[]) => Math.max(...list.flatMap(a => [...a].map(Math.abs)));
  step(1000);
  const full = peak(writes.splice(0));
  refs.splice(0);
  h!.level(-12, 50);
  step(200); // the ramp and the lead pass
  writes.splice(0);
  refs.splice(0);
  step(500);
  const low = peak(writes.splice(0));
  const ref = peak(refs.splice(0));
  const want = full * 10 ** (-12 / 20);
  assert.ok(Math.abs(low - want) < full * 0.02, `written 12 dB down: ${low} of ${full}`);
  assert.ok(Math.abs(ref - low) < full * 0.05, `the reference as low as what is written: ${ref} and ${low}`);
  h!.level(0, 200);
  step(400);
  writes.splice(0);
  step(300);
  assert.ok(Math.abs(peak(writes.splice(0)) - full) < full * 0.02, 'back at its level once the raise is over');
  h!.stop();
  stream!.close();
});

test('incantation C81: the heard text is escaped on one line, shows a cut with no whole word heard, and says nothing when nothing played', () => {
  assert.equal(heardNotice([]), 'interrupted heard nothing');
  assert.equal(heardNotice(['', '']), 'interrupted heard nothing');
  assert.equal(heardNotice(['Got it.', 'I will check']), 'interrupted heard "Got it. I will check …"');
  assert.equal(heardNotice(['Got it.', '']), 'interrupted heard "Got it. …"', 'a cut line with no whole word heard still shows the cut');
  assert.equal(heardNotice(['She said "go"\nand then\r\nleft', 'a \\ b']), 'interrupted heard "She said \\"go\\" and then left a \\\\ b …"');
});
