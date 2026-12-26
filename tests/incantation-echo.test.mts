// Tests of the echo stack's modules (docs/spec/incantation/03-modules.md; claim 9), with fake
// workers. Each layer is used when present and passed through when missing or
// failing, and every worker is started the one way the spec names.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { join, win32 } from 'node:path';
import { RefFeed, isEcho, isHeldIn, makeAec, makeLoopback, wavTo16k, windowsPowerShell } from '../skills/incantation/scripts/echo.mjs';
import { OUT_RATE, makeOutput, makeOutputWatch, makeSpeech, makeStreamPlayer, wavSamples } from '../skills/incantation/scripts/stream.mjs';
import { TurnHold, makeTurnJudge } from '../skills/incantation/scripts/turn.mjs';

const HOME = join('fake', 'home');
const ENV = { PATH: 'p', SystemRoot: 'C:\\Windows', HF_TOKEN: 'secret', UV_INDEX_URL: 'x', HTTPS_PROXY: 'y' };

type FakeChild = EventEmitter & { stdin: PassThrough; stdout: PassThrough; stderr: PassThrough; kill: () => unknown; exitCode: number | null };

// A fake child process: its stdin is read by `onIn`, its stdout is written by the test.
function fakeChild(onIn: (d: Buffer, child: FakeChild) => unknown = () => {}) {
  const child = new EventEmitter() as FakeChild;
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.stdin.on('data', d => onIn(d, child));
  child.kill = () => {};
  child.exitCode = null;
  return child;
}
const spawnOf = (calls: any[], child: unknown) => (file: string, args: any, opts: any): any => {
  calls.push({ file, args, opts });
  return child;
};
const always = () => true;
const wav = (samples: number[], rate: number) => {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0, 'latin1');
  b.write('WAVE', 8, 'latin1');
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt16LE(16, 34);
  samples.forEach((s: any, i: number) => b.writeInt16LE(s, 44 + i * 2));
  return b;
};

test('claim 9: the text guard drops a turn that mostly repeats a line just spoken, and never on nothing', () => {
  const spoken = ['I will run the tests now and tell you what they say.'];
  assert.equal(isEcho('run the tests now and tell you what they say', spoken), true);
  assert.equal(isEcho('please open the settings file instead', spoken), false);
  assert.equal(isEcho('', spoken), false);
  assert.equal(isEcho('run the tests', []), false);
});

for (const [text, texts, isHeld] of [
  ['one two three four five six seven eight nine ten', ['one two three four five six seven zero'], true],
  ['one two three four five six seven eight nine ten', ['one two three four five six zero'], false],
  ['one two three four five six seven eight nine ten', ['one two three four', 'five six seven zero'], true],
  ['one two three four five six seven eight nine ten', ['one two three four five six seven eight nine'], false],
  ['one two three four five', ['one two', 'three four'], false],
  ['yes yes yes', ['yes'], false],
  ['yes', ['yes yes yes'], true],
  ['', ['yes'], false],
  ['yes', [], false],
] satisfies [string, string[], boolean][]) test(`GRIM-707: "${text}" is ${isHeld ? '' : 'not '}held in ${JSON.stringify(texts)}`, () => {
  assert.equal(isHeldIn(text, texts), isHeld);
});

// A sentence, one that says all of it and more, and one that says a word of it otherwise.
for (const [language, one, more, other] of [
  ['French', 'Ouvre la page et lis le rapport.', 'J’ouvre la page et lis le rapport.', 'Ouvre la page et lis le report.'],
  ['Chinese', '现在检查新版本，然后通知客户，再更新文档。', '今天现在检查新版本，然后通知客户，再更新文档。', '现在检查新版本，然后通知客户，再更新文件。'],
  ['Japanese', '今日レポートを読んで、客に連絡して、文書を直して。', 'まだ今日レポートを読んで、客に連絡して、文書を直して。', '今日レポートを読んで、客に連絡して、文章を直して。'],
  ['Thai', 'ส่งงานให้ลูกค้าที่บริษัทวันนี้', 'ช่วยส่งงานให้ลูกค้าที่บริษัทวันนี้', 'ส่งงานให้ลูกค้าที่บ้านวันนี้'],
  ['Hindi', 'रिपोर्ट अभी टीम को भेजो', 'रिपोर्ट अभी पूरी टीम को भेजो', 'रिपोर्ट अभी टीम को भेजा'],
  ['Arabic with English', 'راجع الـ deploy على staging ثم افتح التقرير', 'راجع الـ deploy على staging ثم افتح التقرير اليوم', 'راجع الـ deploy على staging ثم افتح التقارير'],
  ['Chinese with English', '请检查 deploy 然后打开 staging 的日志', '今天请检查 deploy 然后打开 staging 的日志', '请检查 deploy 然后打开 staging 的日记'],
  ['Chinese, where the added word joins its neighbour', '这个文件是给客户的', '这个文件也是给客户的', '那个文件是给客户的'],
  ['Chinese with English, where the added word joins its neighbour', '我同意 deploy 到 staging', '我也同意 deploy 到 staging', '他同意 deploy 到 staging'],
  ['Japanese, where the added word joins its neighbour', '日本の会社に連絡してください', '今日本の会社に連絡してください', '日本の会社に連絡しください'],
  ['Japanese in kana, where the added word joins its neighbour', 'ここでみんなとはなします', 'ここでもみんなとはなします', 'ここでみんなとはなしまして'],
  ['French, with two letters after the apostrophe', 'Il en parle avec le client demain.', 'Il m\'en parle avec le client demain.', 'Il en parle avec le client demande.'],
// Holds incantation C35.
]) test(`GRIM-710: in ${language}, a sentence that says more is not held in the shorter one, and one with a word changed is`, () => {
  assert.equal(isHeldIn(more, [one]), false);
  assert.equal(isHeldIn(one, [more]), true);
  assert.equal(isHeldIn(other, [one]), true);
});

for (const [text, said, isHeld] of [
  ['don’t we\'re', 'dont were', true],
  ['five o\'clock', 'three o\'clock', false],
  ['l’été à Montréal', 'l’été à Montréal'.normalize('NFD'), true],
  ['We meet at five o clock today.', 'We meet at five o\'clock today.', true],
  ['We meet at five o\'clock today.', 'We meet at five o clock today.', true],
  ['他说：明天下午和客户在公司开会', '他说明天下午和客户在公司开会', true],
  ['run tests', 'run_tests', true],
  ['दिन दो', 'दान दे', false],
  ['蜂蜜', '蜜蜂', false],
// Holds incantation C35.
] satisfies [string, string, boolean][]) test(`GRIM-710: "${text}" is ${isHeld ? '' : 'not '}held in "${said}"`, () => {
  assert.equal(isHeldIn(text, [said]), isHeld);
});

test('claim 9: the reference feed hands out one frame at a time, stays near now, and a clear empties it', () => {
  const feed = new RefFeed();
  assert.equal(feed.empty, true);
  feed.add(Int16Array.from([1, 2, 3]));
  feed.add(Int16Array.from([10, 10, 10, 10]));
  assert.deepEqual([...feed.buf], [11, 12, 13, 10]);
  assert.equal(feed.take(2).readInt16LE(2), 12);
  feed.append(new Int16Array(40_000));
  assert.equal(feed.buf.length, 32_000, 'kept to two seconds');
  feed.trim(1600);
  assert.equal(feed.buf.length, 1600);
  feed.clear();
  assert.equal(feed.empty, true);
  assert.deepEqual([...wavTo16k(wav([0, 100, 200, 300], 8000))].length, 8);
  assert.equal(wavTo16k(Buffer.from('nope')).length, 0);
});

test('claim 9: the canceller is used when present, and is passed through when it is missing, wrong or gone', async () => {
  const mic = Buffer.alloc(960, 1);
  const ref = Buffer.alloc(960, 2);
  const missing = makeAec({ home: HOME, python: 'x', worker: 'y', exists: () => false } as object);
  assert.equal(missing.active, false);
  assert.equal(await missing.process(mic, ref), mic);

  const calls: any[] = [];
  const child = fakeChild((d: any, c: any) => c.stdout.write(Buffer.alloc(960, 9)));
  const aec = makeAec({ home: HOME, platform: 'win32', env: ENV, python: 'py', worker: 'w.py', exists: always, spawn: spawnOf(calls, child) } as object);
  child.stdout.write('AEC1');
  assert.equal(await aec.ready, true);
  const cleaned = await aec.process(mic, ref);
  assert.equal(cleaned[0], 9, 'the cleaned frame came back');
  assert.equal(await aec.process(Buffer.alloc(10), ref).then(b => b.length), 10, 'a wrong-sized frame passes through');

  child.emit('exit');
  assert.equal(aec.active, false);
  assert.equal(await aec.process(mic, ref), mic, 'a worker that exited passes frames through');

  const wrong = fakeChild();
  const bad = makeAec({ home: HOME, python: 'py', worker: 'w.py', exists: always, spawn: spawnOf([], wrong) } as object);
  wrong.stdout.write('NOPE');
  assert.equal(await bad.ready, false);

  const thrower = makeAec({ home: HOME, python: 'py', worker: 'w.py', exists: always, spawn: () => { throw new Error('spawn'); } } as object);
  assert.equal(thrower.active, false);
});

test('claim 9: every Python worker starts with no shell, -I, the given interpreter, pipes only, the state folder and a named environment', () => {
  const aecCalls: any[] = [];
  makeAec({ home: HOME, platform: 'win32', env: ENV, python: 'PY', worker: 'W.py', exists: always, spawn: spawnOf(aecCalls, fakeChild()) } as object);
  const turnCalls: any[] = [];
  makeTurnJudge({ home: HOME, platform: 'win32', env: ENV, python: 'PY', worker: 'T.py', model: 'M.onnx', exists: always, spawn: spawnOf(turnCalls, fakeChild()) } as object);
  const watchCalls: any[] = [];
  for (const platform of ['win32', 'linux', 'darwin']) makeOutputWatch({ home: HOME, platform, env: ENV, python: 'PY', worker: 'O.py', exists: always, spawn: spawnOf(watchCalls, fakeChild()) } as object);
  assert.equal(watchCalls.length, 1, 'incantation C23: the output watcher starts on macOS only');
  // SystemRoot is matched without regard to case on Windows only.
  for (const [{ file, args, opts }, tail, root] of [[aecCalls[0], ['W.py'], ['SYSTEMROOT']], [turnCalls[0], ['T.py', 'M.onnx'], ['SYSTEMROOT']], [watchCalls[0], ['O.py'], []]]) {
    assert.equal(file, 'PY');
    assert.deepEqual(args, ['-I', ...tail]);
    assert.equal(opts.shell, false);
    assert.deepEqual(opts.stdio, ['pipe', 'pipe', 'ignore']);
    assert.equal(opts.cwd, join(HOME, '.grimoire', 'incantation'));
    assert.deepEqual(Object.keys(opts.env).sort(), ['HF_HOME', 'HF_HUB_OFFLINE', 'PATH', ...root]);
  }
});

test('claim 9: the loopback runs Windows PowerShell by its absolute system path, and only on Windows', async () => {
  assert.equal(windowsPowerShell(ENV), win32.join('C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'));
  assert.equal(makeLoopback({ platform: 'linux', exists: always, onSamples() {} } as object).active, false);
  assert.equal(makeLoopback({ platform: 'win32', exists: () => false, onSamples() {} } as object).active, false);
  const calls: any[] = [];
  const child = fakeChild();
  const got: number[] = [];
  const lb = makeLoopback({ home: HOME, platform: 'win32', env: ENV, script: 'loop.ps1', exists: always, spawn: spawnOf(calls, child), onSamples: (s: any) => got.push(...s) } as object);
  const { file, args, opts } = calls[0];
  assert.equal(file, windowsPowerShell(ENV));
  assert.deepEqual(args, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', 'loop.ps1']);
  assert.equal(opts.shell, false);
  assert.deepEqual(opts.stdio, ['ignore', 'pipe', 'pipe']);
  assert.equal(opts.cwd, join(HOME, '.grimoire', 'incantation'));
  assert.deepEqual(Object.keys(opts.env).sort(), ['PATH', 'SYSTEMROOT']);
  child.stdout.write(Buffer.concat([Buffer.from('LBK1'), Buffer.from([1, 0, 2, 0])]));
  await new Promise(r => setImmediate(r));
  assert.equal(lb.active, true);
  assert.deepEqual(got, [1, 2]);
  child.emit('exit');
  assert.equal(lb.active, false, 'a failed loopback hands back to the player\'s own samples');
});

test('claim 9: the steady player writes what is due, hands the reference out at 16 kHz, and settles a line ended or killed', async () => {
  assert.equal(makeStreamPlayer({ ffplay: undefined } as object), null);
  assert.equal(makeStreamPlayer({ ffplay: 'nowhere', exists: () => false } as object), null);
  const written: any[] = [];
  const child = fakeChild();
  child.stdin.on('data', d => written.push(d));
  const ref: any[] = [];
  const started: any[] = [];
  // The clock moves with the mic, as a sound card's does. On the wall clock, six pumps in one
  // millisecond read as a burst, and the sixth frame passed as silence never written (GRIM-391).
  let t = 0;
  const player = makeStreamPlayer({ ffplay: 'ffplay', cwd: 'STATE', exists: always, spawn: (file: string, args: string[], opts: object) => (started.push(opts), child), onWrite: (s: any) => ref.push(...s), timers: false, latencyMs: 0, leadMs: 0, now: () => t } as object);
  const line = player!.play(wav(new Array(2400).fill(1000), OUT_RATE)); // 100 ms
  for (let i = 0; i < 6; i++) (t += 30), player!.pump(30);
  child.stderr.write('   0.10 M-A:  0.000 fd=   0 aq=    0KB vq=    0KB sq=    0B \r');
  assert.equal(started[0].cwd, 'STATE', 'ffplay starts in the state folder, not the session\'s');
  assert.equal(started[0].shell, false);
  assert.equal(await line!.done, 'ended');
  assert.ok(written.length > 0);
  assert.equal(ref.length, 2880, 'six 30 ms frames of reference at 16 kHz, silence between lines included');
  const voiced = ref.filter(s => s === 1000).length;
  assert.ok(voiced >= 1500 && voiced <= 1700, `the 100 ms line is in the reference, got ${voiced} samples`);
  const second = player!.play(wav(new Array(24000).fill(5), OUT_RATE));
  second!.stop();
  assert.equal(await second!.done, 'killed');
  assert.equal(player!.play(Buffer.from('not a wav')), null);
  player!.close();
  assert.equal(wavSamples(Buffer.from('x')), null);
});

// GRIM-57, macOS: every line was silent. A copy of this player was heard when
// ffplay started with the mic already open and the stream ran 300 ms ahead.
// The listener started ffplay before the mic, and its first mic frame put the
// stream only one frame ahead, where it stayed.
test('claim 9: the pumped player starts ffplay on the first mic frame', () => {
  const spawned = [];
  const player = makeStreamPlayer({ ffplay: 'ffplay', exists: always, spawn: (...a: any[]) => (spawned.push(a), fakeChild()), timers: false } as object);
  assert.ok(player!.play(wav(new Array(2400).fill(1000), OUT_RATE)), 'a line is accepted before the mic has started');
  assert.equal(spawned.length, 0, 'ffplay waits for the mic, so it opens the output device the open mic leaves');
  player!.pump(30);
  player!.pump(30);
  assert.equal(spawned.length, 1, 'one ffplay, started by the first frame');
  player!.close();
});

test('claim 9: the pumped player runs the lead ahead of the mic from the first frame on', async () => {
  const written: any[] = [];
  const child = fakeChild(d => written.push(d));
  // A mic's frames come 30 ms apart; all at one moment they are a burst, whose excess is not written (GRIM-294).
  let t = 0;
  const player = makeStreamPlayer({ ffplay: 'ffplay', exists: always, spawn: () => child, timers: false, leadMs: 300, now: () => t } as object);
  player!.play(wav(new Array(24000).fill(1000), OUT_RATE));
  player!.pump(30);
  const bytes = () => written.reduce((n, d) => n + d.length, 0);
  await new Promise(r => setImmediate(r));
  assert.equal(bytes(), ((330 * OUT_RATE) / 1000) * 2, 'the first frame writes the frame and the 300 ms lead');
  for (let i = 0; i < 10; i++) (t += 30), player!.pump(30);
  await new Promise(r => setImmediate(r));
  assert.equal(bytes(), ((630 * OUT_RATE) / 1000) * 2, 'each frame after adds exactly its length, so the lead holds');
  player!.close();
});

test('claim 9: a player closed before the mic started never starts ffplay', () => {
  const spawned = [];
  const player = makeStreamPlayer({ ffplay: 'ffplay', exists: always, spawn: (...a: any[]) => (spawned.push(a), fakeChild()), timers: false } as object);
  player!.close();
  player!.pump(30);
  assert.equal(spawned.length, 0);
});

// The player follows the output (incantation C23). Each ffplay started is a fake
// child that keeps the samples it was given and whether it was killed. It prints
// what ffplay -stats prints, once a frame: its clock, `nan` until its output
// takes audio, and the KB waiting to be played. A test sets `clock` and `kb`, or
// `mute` for an ffplay that prints nothing.
const statsLine = (clock: string, kb: number) => `   ${clock} M-A:  0.000 fd=   0 aq=${String(kb).padStart(5)}KB vq=    0KB sq=    0B \r`;
/** An ffplay that a test drives: what it was given, and what its status line says next. */
type Kid = FakeChild & { args: string[]; got: number[]; clock: string; kb: number; killed: boolean; mute?: boolean };
type OutputRig = {
  kids: Kid[]; ref: number[]; t: number; player: NonNullable<ReturnType<typeof makeStreamPlayer>>; pump: (ms: number, each?: (kid: Kid, at: number) => void) => Promise<void>;
  say: (value: number, ms?: number) => any; until: (line: any, each?: (kid: Kid, at: number) => void) => Promise<number>; count: (kid: Kid, value: number) => number;
};
function outputRig(kidIs: (n: number) => Partial<Kid> = () => ({})) {
  const r = { kids: [], ref: [], t: 0 } as unknown as OutputRig;
  r.player = makeStreamPlayer({
    ffplay: 'ffplay',
    exists: always,
    timers: false,
    leadMs: 300,
    now: () => r.t,
    onWrite: (s: any) => r.ref.push(...s),
    spawn: (file: string, args: string[]) => {
      const kid = fakeChild(d => {
        for (let i = 0; i < d.length; i += 2) kid.got.push(d.readInt16LE(i));
      }) as Kid;
      Object.assign(kid, { args, got: [], clock: '1.00', kb: 0, killed: false }, kidIs(r.kids.length));
      // As with a real process, the exit comes a moment after the kill, and once.
      kid.kill = () => {
        if (!kid.killed) setImmediate(() => kid.emit('exit', null, 'SIGKILL'));
        kid.killed = true;
      };
      r.kids.push(kid);
      return kid;
    },
  } as object)!;
  // Frames of 30 ms; `each` runs before each one's reading is printed.
  r.pump = async (ms: number, each: (kid: Kid, at: number) => void = () => {}) => {
    for (let at = 0; at < ms; at += 30) {
      r.t += 30;
      r.player.pump(30);
      const kid = r.kids.at(-1)!;
      each(kid, at);
      if (kid && !kid.mute && !kid.killed) kid.stderr.write(statsLine(kid.clock, kid.kb));
      await new Promise(done => setImmediate(done));
    }
  };
  r.say = (value: number, ms = 300) => r.player.play(wav(new Array((OUT_RATE * ms) / 1000).fill(value), OUT_RATE));
  // Pumps until the line settles, and gives the time that took.
  r.until = async (line: any, each?: (kid: Kid, at: number) => void) => {
    const from = r.t;
    while ((await settledAs(line)) === 'playing' && r.t - from < 10_000) await r.pump(30, each);
    return r.t - from;
  };
  r.count = (kid: Kid, value: number) => kid.got.filter(s => s === value).length;
  return r;
}
const settledAs = async (line: { done: Promise<unknown> }) => Promise.race([line.done, new Promise(r => setImmediate(() => r('playing')))]);
const LEAD = (300 * OUT_RATE) / 1000;

// Holds incantation C23.
test('a change of output starts one new ffplay, and the next lines play there', async () => {
  const r = outputRig();
  r.player.changed();
  r.player.lost();
  assert.equal(r.kids.length, 0, 'a change before the first mic frame starts nothing');
  await r.pump(300);
  assert.equal(r.kids.length, 1, 'that frame starts one');
  assert.equal(r.kids[0].got.length, (600 * OUT_RATE) / 1000, 'fed from its start, as the first ffplay is');
  r.player.changed();
  await r.pump(60);
  assert.equal(r.kids.length, 2, 'the new ffplay starts with no line waiting for it');
  assert.equal(r.kids[0].killed, true);
  for (const value of [5, 6]) {
    const line = r.say(value);
    await r.until(line);
    assert.equal(await settledAs(line), 'ended');
    assert.deepEqual([r.count(r.kids[0], value), r.count(r.kids[1], value)], [0, 7200]);
  }
  assert.equal(r.kids.length, 2, 'the lines after a change start no ffplay');
  r.player.close();
});

// Holds incantation C23.
test('a line playing when the output changes ends where it is, and the one behind it goes whole to the new ffplay', async () => {
  const r = outputRig();
  await r.pump(30);
  const first = r.say(5, 600);
  const second = r.say(6);
  await r.pump(90);
  r.player.changed();
  await r.pump(600);
  assert.deepEqual([r.kids.length, r.kids[0].killed], [1, false], 'the first line is still sounding');
  await r.until(second);
  assert.equal(await settledAs(first), 'ended');
  assert.equal(await settledAs(second), 'ended');
  assert.deepEqual([r.count(r.kids[0], 5), r.count(r.kids[0], 6)], [14400, 0]);
  assert.deepEqual([r.count(r.kids[1], 5), r.count(r.kids[1], 6)], [0, 7200]);
  r.player.close();
});

test('a new ffplay gets the lead and nothing more until its output opens, and a line then runs the lead ahead', async () => {
  const r = outputRig((n: number) => (n ? { clock: 'nan' } : {}));
  await r.pump(300);
  r.player.changed();
  const line = r.say(5);
  await r.pump(2100);
  const kid = r.kids[1];
  assert.deepEqual([kid.got.length, r.count(kid, 5)], [LEAD, 0], 'however late the first pull comes');
  assert.equal(await settledAs(line), 'playing');
  kid.clock = '0.00';
  await r.pump(30); // the first pull is read after this frame
  const before = r.ref.length;
  await r.pump(30);
  assert.equal(kid.got.indexOf(5), LEAD, 'the line follows the lead with nothing between');
  await r.until(line);
  assert.equal(await settledAs(line), 'ended');
  assert.equal(r.ref.indexOf(5) - before, 300 * 16, 'and is due in the reference a lead after it was written');
  assert.equal(r.ref.length, r.t * 16, 'the reference ran on, sample for sample');
  r.player.close();
});

// Holds incantation C22.
test('a line on an output that is gone settles failed, and the next one plays on a new ffplay', async () => {
  const r = outputRig();
  await r.pump(30);
  const cut = r.say(5, 900);
  await r.pump(90);
  r.player.changed();
  r.player.lost();
  assert.equal(await settledAs(cut), 'failed');
  const refAt = r.ref.length;
  const next = r.say(6);
  await r.until(next);
  assert.equal(await settledAs(next), 'ended');
  assert.deepEqual([r.kids.length, r.count(r.kids[1], 5), r.count(r.kids[1], 6)], [2, 0, 7200]);
  assert.equal(r.ref.slice(refAt).includes(5), false, 'the reference holds nothing of a line that will not sound');
  // The word comes late, when the player has moved: the line on the new output goes on.
  r.player.changed();
  await r.pump(60);
  const after = r.say(7, 600);
  await r.pump(90);
  r.player.lost();
  await r.until(after);
  assert.equal(await settledAs(after), 'ended');
  assert.equal(r.kids.length, 3);
  r.player.close();
});

// Holds incantation C22.
test('a line the output stops taking settles failed within a second, and the next one starts a new ffplay', async () => {
  const r = outputRig();
  await r.pump(300);
  assert.ok(r.kids[0].args.includes('-stats'));
  const line = r.say(5, 4000);
  // Audio that waits and still drains is no stall: a burst that climbs for 210 ms
  // and falls, a small one that climbs for longer, and one that comes in one step
  // and then waits at one level.
  const level = (kb: number, n: number) => new Array(n).fill(kb);
  const burst = [0, 4, 8, 12, 16, 20, 24, 28, 20, 0, ...level(4, 7), ...level(8, 12), 0, ...level(20, 30), 0];
  await r.pump(burst.length * 30, (kid: any, at: number) => (kid.kb = burst[at / 30]));
  assert.equal(await settledAs(line), 'playing');
  const from = r.t;
  // In steps that each stay for 210 ms, which is too short to be a level.
  const ms = await r.until(line, kid => (kid.kb = 10 * Math.floor((r.t - from) / 210)));
  assert.equal(await settledAs(line!), 'failed');
  assert.ok(ms <= 1000, `found after ${ms} ms`);
  assert.equal(r.kids[0].killed, true);
  await r.pump(600);
  assert.equal(r.kids.length, 1, 'nothing starts until a line or a change asks for it');
  const next = r.say(6);
  await r.until(next);
  assert.equal(await settledAs(next), 'ended');
  assert.deepEqual([r.kids.length, r.count(r.kids[1], 6)], [2, 7200]);
  r.player.close();
});

test('a stall in the last 200 ms of a line settles it failed, not ended', async () => {
  const r = outputRig();
  await r.pump(300);
  const line = r.say(5, 600);
  // Its last sample is heard 300 + 600 + 400 ms from here at the latest, and 200 ms before that the output stops.
  await r.pump(1080);
  assert.equal(await settledAs(line), 'playing');
  const from = r.t;
  await r.until(line, kid => (kid.kb = Math.floor((r.t - from) * 0.048)));
  assert.equal(await settledAs(line!), 'failed');
  r.player.close();
});

test('a stall is found with the listener frozen just after it, and with the queue of ffplay full', async () => {
  const frozen = outputRig();
  await frozen.pump(300);
  const line = frozen.say(5, 300);
  await frozen.pump(300);
  const [kid] = frozen.kids;
  kid.kb = 4;
  await frozen.pump(30);
  // The listener freezes for 1200 ms. What ffplay printed meanwhile is read at one
  // moment, and the missed frames are then written in one burst.
  frozen.t += 1200;
  for (let i = 0; i < 40; i++) kid.stderr.write(statsLine('1.00', 4));
  await new Promise(done => setImmediate(done));
  for (let i = 0; i < 40; i++) frozen.player.pump(30);
  const from = frozen.t;
  await frozen.until(line, (k: Kid) => (k.kb = 62 + Math.floor((frozen.t - from) * 0.048)));
  assert.equal(await settledAs(line!), 'failed');
  frozen.player.close();

  // ffplay reads no more than about 104 KB ahead, so a stall stays level there.
  const full = outputRig(() => ({ kb: 100 }));
  await full.pump(300);
  const late = full.say(5);
  await full.until(late, (k: Kid) => (k.kb = 104));
  assert.equal(await settledAs(late), 'failed');
  full.player.close();
});

test('a line on an output that never opens settles failed at three seconds, on the first ffplay and on a later one', async () => {
  const r = outputRig(() => ({ clock: 'nan' }));
  const first = r.say(5, 500);
  const ms = await r.until(first);
  assert.equal(await settledAs(first), 'failed');
  assert.ok(ms >= 3000 && ms <= 3100, `the first settled at ${ms} ms`);
  const second = r.say(6, 500);
  const behind = r.say(7, 500);
  const later = await r.until(second);
  assert.equal(await settledAs(second), 'failed');
  assert.ok(later >= 3000 && later <= 3100, `the second settled at ${later} ms`);
  await r.pump(60);
  assert.equal(await settledAs(behind), 'playing', 'the line behind it gets a new ffplay');
  assert.equal(r.kids.length, 3);
  r.player.close();
});

test('a line with no verdict three seconds after its end settles failed', async () => {
  const r = outputRig();
  await r.pump(300);
  const line = r.say(5);
  await r.pump(300);
  r.kids[0].kb = 1; // one reading above the last fall, and then no more
  await r.pump(30);
  r.kids[0].mute = true;
  const ms = 330 + (await r.until(line));
  assert.equal(await settledAs(line!), 'failed');
  assert.ok(ms >= 3700 && ms <= 4200, `due at about 1000 ms, settled at ${ms} ms`);
  const next = r.say(6);
  await r.until(next);
  assert.equal(await settledAs(next), 'ended');
  assert.equal(r.kids.length, 2);
  r.player.close();
});

test('a backlog that stays, level or rising and falling, does not hold a line from ended', async () => {
  const r = outputRig();
  await r.pump(300);
  const line = r.say(5);
  const ms = await r.until(line, kid => (kid.kb = r.t % 60 ? 45 : 43));
  assert.equal(await settledAs(line), 'ended');
  assert.ok(ms <= 1200, `settled at ${ms} ms`);
  const second = r.say(6);
  const later = await r.until(second, kid => (kid.kb = 49));
  assert.equal(await settledAs(second), 'ended');
  assert.ok(later <= 1200, `settled at ${later} ms`);
  r.player.close();
});

test('an ffplay that prints no numbers is taken as open after three seconds and never judged', async () => {
  const r = outputRig(() => ({ mute: true }));
  await r.pump(30);
  r.player.changed();
  const line = r.say(5);
  await r.pump(2700);
  assert.equal(r.count(r.kids[1], 5), 0);
  await r.until(line);
  assert.equal(await settledAs(line), 'ended');
  const second = r.say(6);
  assert.ok((await r.until(second)) <= 1200, 'the next one settles on time alone');
  assert.equal(await settledAs(second), 'ended');
  assert.equal(r.kids.length, 2);
  r.player.close();
});

test('when ffplay exits its line settles failed, and only a line or a change starts another', async () => {
  const r = outputRig();
  await r.pump(30);
  const line = r.say(5);
  await r.pump(30);
  r.kids[0].emit('exit', 1);
  assert.equal(await settledAs(line!), 'failed');
  await r.pump(600);
  assert.equal(r.kids.length, 1);
  const next = r.say(6);
  await r.until(next);
  assert.equal(await settledAs(next), 'ended');
  assert.equal(r.kids.length, 2);
  r.kids[1].emit('exit', 1);
  r.player.changed();
  await r.pump(30);
  assert.equal(r.kids.length, 3);
  r.player.close();
  r.player.changed();
  await r.pump(30);
  assert.equal(r.kids.length, 3, 'a closed player starts nothing');
  assert.equal(r.say(7), null);
});

test('with no output at all each line settles failed once', async () => {
  const r = outputRig(() => ({ clock: 'nan' }));
  const lines = [5, 6, 7].map(v => r.say(v, 600));
  const settled: string[] = [];
  for (const l of lines) l.done.then((how: string) => settled.push(how));
  await r.pump(600, kid => kid.emit('exit', 1));
  assert.deepEqual(settled, ['failed', 'failed', 'failed']);
  assert.equal(r.kids.length, 3, 'one ffplay a line, and none after');
  r.player.close();
});

test('the Windows watcher\'s words reach the player, and the reference is the capture\'s only while it holds what is sounding', async () => {
  const feed = new RefFeed();
  const kids: any[] = [];
  let t = 0; // each frame moves it 30 ms, as a mic does
  const output = makeOutput({
    refFeed: feed,
    ffplay: 'ffplay',
    now: () => t,
    home: HOME,
    platform: 'win32',
    env: ENV,
    exists: always,
    spawn: (file: string) => {
      const kid = Object.assign(fakeChild(), { file });
      kids.push(kid);
      return kid;
    },
  } as any);
  const [script] = kids;
  const settle = () => new Promise(r => setImmediate(r));
  const word = async (text: string) => (script.stderr.write(`${text}\r\n`), await settle());
  // One frame: ffplay says it pulls, the capture sends 9s, and the player's line is 5s.
  const frame = async () => {
    feed.clear();
    t += 30;
    output.stream!.pump(30);
    kids.at(-1).stderr.write(statsLine('1.00', 0));
    script.stdout.write(Buffer.from(new Int16Array(480).fill(9).buffer));
    await settle();
    return [...new Set(feed.buf)].filter(Boolean);
  };
  script.stdout.write('LBK1');
  await settle();
  assert.deepEqual(await frame(), [9]);
  const line = output.stream!.play(wav(new Array(OUT_RATE).fill(5), OUT_RATE));
  for (let i = 0; i < 11; i++) assert.deepEqual(await frame(), [9], 'the capture is the reference');
  await word('closed');
  assert.equal(output.loopback.active, false);
  feed.clear();
  t += 30;
  output.stream!.pump(30);
  assert.deepEqual([...new Set(feed.buf)], [5], 'the player\'s samples while nothing is captured');
  await word('open');
  assert.deepEqual(await frame(), [9]);
  await word('anything else');
  assert.equal(output.stream!.stale, false);
  await word('changed');
  assert.deepEqual(await frame(), [5], 'the line still sounds on the old output');
  await word('lost');
  assert.equal(await settledAs(line!), 'failed');
  await frame();
  assert.equal(kids.length, 3, 'the script, the first ffplay and the one on the new output');
  assert.deepEqual(await frame(), [9]);
  output.close();
});

test('the macOS watcher\'s words reach the player, and closing ends it', async () => {
  const kids: any[] = [];
  const output = makeOutput({ refFeed: new RefFeed(), ffplay: 'ffplay', home: HOME, platform: 'darwin', env: ENV, exists: always, spawn: () => (kids.push(fakeChild()), kids.at(-1)) } as any);
  const [watcher] = kids;
  output.stream!.pump(30);
  watcher.stdout.write('chan');
  watcher.stdout.write('ged\n');
  await new Promise(r => setImmediate(r));
  assert.equal(output.stream!.stale, true);
  output.stream!.pump(30);
  const line = output.stream!.play(wav(new Array(OUT_RATE).fill(5), OUT_RATE));
  kids.at(-1).stderr.write(statsLine('1.00', 0));
  await new Promise(r => setImmediate(r));
  output.stream!.pump(30);
  watcher.stdout.write('changed\nlost\n');
  assert.equal(await settledAs(line!), 'failed');
  output.close();
  assert.equal(watcher.stdin.writableEnded, true);
});

test('claim 9: the speech detector is off with no model, and answers per frame with one', () => {
  assert.equal(makeSpeech({ model: 'm', exists: () => false } as object), null);
  assert.equal(makeSpeech({ model: 'm', exists: always, load: () => { throw new Error('no addon'); } } as object), null);
  let detected = false;
  const sherpa = { Vad: class { acceptWaveform() {} isEmpty() { return true; } isDetected() { return detected; } } };
  const speech = makeSpeech({ model: 'm', exists: always, load: () => sherpa } as object);
  assert.equal(speech!(Buffer.alloc(960)), false);
  detected = true;
  assert.equal(speech!(Buffer.alloc(960)), true);
});

test('claim 9: the turn judge answers a chance, and is off or null when the model or worker is missing or gone', async () => {
  const off = makeTurnJudge({ home: HOME, python: 'p', worker: 'w', model: 'm', exists: () => false } as object);
  assert.equal(off.active, false);
  assert.equal(await off.done(Buffer.alloc(100)), null);
  const child = fakeChild((d: any, c: any) => {
    const p = Buffer.alloc(4);
    p.writeFloatLE(0.25, 0);
    c.stdout.write(p);
  });
  const judge = makeTurnJudge({ home: HOME, python: 'p', worker: 'w', model: 'm', exists: always, spawn: () => child } as object);
  child.stdout.write('TRN1');
  await new Promise(r => setImmediate(r));
  assert.equal(judge.active, true);
  assert.equal(await judge.done(Buffer.alloc(3200)), 0.25);
  child.emit('exit');
  assert.equal(await judge.done(Buffer.alloc(3200)), null);
});

test('claim 9: the turn hold joins a turn judged unfinished with what follows, and never ends a turn sooner', async () => {
  const released: any[] = [];
  const verdicts = [0.1, 0.1, 0.9];
  const judge = { done: async () => verdicts.shift() ?? null };
  const hold = new TurnHold({ judge, release: (t: any) => released.push(t), holdMs: 2500, threshold: 0.5, maxJoins: 3 });
  await hold.offer({ pcm: Buffer.from('aa'), overlap: false }, 0);
  assert.equal(hold.holding, true, 'an unfinished turn is held, not released');
  assert.equal(released.length, 0);
  hold.tick(1000, false);
  assert.equal(released.length, 0, 'still waiting under holdMs');
  hold.tick(1500, true);
  hold.tick(3000, false);
  assert.equal(released.length, 0, 'speech heard restarts the quiet');
  await hold.offer({ pcm: Buffer.from('bb'), overlap: true, nearLine: true }, 3100);
  assert.equal(hold.holding, true);
  await hold.offer({ pcm: Buffer.from('cc'), nearLine: false }, 3200);
  assert.equal(released.length, 1);
  assert.equal(released[0].pcm.toString(), 'aabbcc', 'the three joined');
  assert.equal(released[0].overlap, true);
  assert.equal(released[0].nearLine, true, 'with one part near a line, all of it is (docs/spec/incantation/03-modules.md)');
  assert.equal(released[0].joins, 2);
  // Quiet long enough lets a held turn go.
  const quiet = [];
  const h2 = new TurnHold({ judge: { done: async () => 0.1 }, release: (t: any) => quiet.push(t), holdMs: 2500 });
  await h2.offer({ pcm: Buffer.from('x') }, 0);
  h2.tick(2499, false);
  assert.equal(quiet.length, 0);
  h2.tick(2500, false);
  assert.equal(quiet.length, 1);
  // No verdict (model not running): the turn goes straight through, as before.
  const direct = [];
  await new TurnHold({ judge: { done: async () => null }, release: (t: any) => direct.push(t) }).offer({ pcm: Buffer.from('y') }, 0);
  assert.equal(direct.length, 1);
  // After maxJoins joins it goes without asking again.
  const capped = [];
  const asked = [];
  const h3 = new TurnHold({ judge: { done: async () => (asked.push(1), 0.1) }, release: (t: any) => capped.push(t), maxJoins: 1 });
  await h3.offer({ pcm: Buffer.from('1') }, 0);
  await h3.offer({ pcm: Buffer.from('2') }, 1);
  assert.equal(capped.length, 1);
  assert.equal(asked.length, 1, 'the second offer reached maxJoins and was not judged again');
});
