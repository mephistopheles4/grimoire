// Tests of `setup.mjs wizard` (incantation C58, C62, C65 and C66): what the voice page's
// setup wizard asks of this computer, with a made-up listing, a fake mic, a fake engine and player.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { PassThrough } from 'node:stream';
import { tmpdir } from 'node:os';
import { join, posix, win32 } from 'node:path';
import { stampOf } from '../skills/incantation/scripts/capture/ffmpeg.mjs';
import { PARTS, runtimeDir } from '../skills/incantation/scripts/runtime/install.mjs';
import { HOSTS } from '../skills/incantation/scripts/runtime/pins.mjs';
import { runSetup } from '../skills/incantation/scripts/setup.mjs';
import { LEVEL_METER, PLAY_ASKS, PLAY_GREETINGS, WIZARD_LINES, playLine } from '../skills/incantation/scripts/wizard.mjs';
import { passing, until } from '../brigade/service/wait.mts';

const win = process.platform === 'win32';
const BIN = win ? 'C:\\fake\\bin' : '/fake/bin';
const RECORDER = win ? win32.join(BIN, 'ffmpeg.exe') : posix.join(BIN, 'ffmpeg');
const UV = win ? win32.join(BIN, 'uv.exe') : posix.join(BIN, 'uv');
const fs = { isFile: (p: any) => p === RECORDER || p === UV, realpath: (p: any) => p };
const LISTING = {
  win32: '[in#0 @ 0] "Desk Mic One" (audio)\n[in#0 @ 0] "Headset Mic Two" (audio)\n',
  darwin: '[AVFoundation indev @ 0x1] AVFoundation audio devices:\n[AVFoundation indev @ 0x1] [0] Desk Mic One\n[AVFoundation indev @ 0x1] [1] Headset Mic Two\n',
}[process.platform as string] ?? '* made_up.one [Desk Mic One]\n  made_up.two [Headset Mic Two]\n';
const DEVICES = {
  win32: [{ name: 'Desk Mic One', id: 'Desk Mic One' }, { name: 'Headset Mic Two', id: 'Headset Mic Two' }],
  darwin: [{ name: 'Desk Mic One', id: ':0' }, { name: 'Headset Mic Two', id: ':1' }],
}[process.platform as string] ?? [{ name: 'Desk Mic One', id: 'made_up.one' }, { name: 'Headset Mic Two', id: 'made_up.two' }];
const STAMP = stampOf(DEVICES);
const engine = { profiles: async () => [{ id: 'everly', name: 'Everly', engine: 'phonon' }] };

type Mic = { name: string; id: string };
type FakeMic = { stopped: boolean; device?: Mic; read: Promise<unknown>; isRead: (value?: unknown) => void; capture: (device: Mic) => { stdout: PassThrough; stop: () => unknown } };

// A mic that gives `frames` 30 ms frames at `amp`, then ends unless `ends` is false; it says whether it was stopped. `read`
// resolves once they have all been read. Its stop never settles, so a wizard that waits for it hangs.
function fakeMic(frames: number, amp = 8000, ends = true) {
  const mic = { stopped: false, device: undefined } as FakeMic;
  mic.read = new Promise(done => (mic.isRead = done));
  mic.capture = (device: Mic) => {
    mic.device = device;
    const stdout = new PassThrough();
    const frame = Buffer.alloc(960);
    for (let i = 0; i < 480; i++) frame.writeInt16LE(i % 2 ? amp : -amp, i * 2);
    setImmediate(() => {
      for (let i = 0; i < frames; i++) stdout.write(frame, i === frames - 1 ? mic.isRead : undefined);
      if (ends) stdout.end();
    });
    return { stdout, stop: () => { mic.stopped = true; return new Promise(() => {}); } };
  };
  return mic;
}

/** What a test puts in place of the wizard's own parts. A closed list: a misspelt name would run the real part. */
type WizardOptions = {
  home?: string; startDir?: string; pathValue?: string; fs?: typeof fs; list?: () => Promise<string>; capture?: FakeMic['capture'];
  stdinEnded?: () => Promise<unknown>; stdinFirst?: () => Promise<string>; clock?: () => number; levelMs?: number; hearMs?: number;
  loadEngine?: (...given: any[]) => unknown; runtimeOk?: (model: string) => boolean; player?: { play: (...given: any[]) => unknown }; fetchOptional?: (...given: any[]) => unknown; random?: () => number;
};
async function wizard(args: string[], over: WizardOptions = {}) {
  const home = over.home ?? mkdtempSync(join(tmpdir(), 'incantation-wizard-'));
  const emitted: any[] = [];
  const r = await runSetup(['wizard', ...args], { home, pathValue: BIN, startDir: home, fs, list: async () => LISTING, engine, emit: (v: any) => emitted.push(v), ...over });
  return { ...r, home, emitted, json: r.code === 0 && r.lines.length ? JSON.parse(r.lines.at(-1)!) : undefined, remove: () => rmSync(home, { recursive: true, force: true }) };
}

test('incantation C58: wizard plan answers each part, its state and size, the total and the minutes, and no host', async t => {
  const r = await wizard(['plan', 'cohere']);
  t.after(r.remove);
  assert.equal(r.code, 0);
  assert.equal(r.json.ok, true);
  assert.deepEqual(r.json.parts.map((p: any) => [p.part, p.state]), PARTS.map(p => [p, 'missing']));
  assert.equal(r.json.parts.find((p: any) => p.part === 'hearing').mb, 546, "Cohere's hearing part");
  assert.equal(r.json.mb, r.json.parts.reduce((n: number, p: any) => n + p.mb, 0));
  assert.ok(r.json.minutes >= 1);
  assert.deepEqual(r.json.order, ['addon', 'detector', 'python', 'phonon', 'turn', 'hearing']);
  for (const host of HOSTS) assert.ok(!r.lines.join('\n').includes(host), host);
  const parakeet = await wizard(['plan', 'parakeet'], { home: r.home });
  assert.equal(parakeet.json.parts.find((p: any) => p.part === 'hearing').mb, 662, "Parakeet's");
});

test('wizard plan run from the home folder finds a uv on a PATH entry inside home', async t => {
  const r = await wizard(['plan', 'cohere']);
  t.after(r.remove);
  const local = join(r.home, '.local', 'bin');
  const uv = join(local, win ? 'uv.exe' : 'uv');
  const atHome = await wizard(['plan', 'cohere'], { home: r.home, startDir: r.home, pathValue: [local, BIN].join(win ? ';' : ':'), fs: { isFile: (p: any) => p === RECORDER || p === uv, realpath: (p: any) => p } });
  assert.equal(atHome.json.ok, true, atHome.json.why);
});

test('incantation C58: with no uv the plan is not ok and says why with the plan\'s own line', async t => {
  const r = await wizard(['plan', 'cohere'], { fs: { isFile: (p: any) => p === RECORDER, realpath: (p: any) => p } });
  t.after(r.remove);
  assert.equal(r.json.ok, false);
  assert.equal(r.json.why, 'uv is required to install and run incantation');
  assert.deepEqual(r.json.parts.filter((p: any) => p.state === 'skipped').map((p: any) => p.part), ['python', 'turn', 'phonon']);
  const bad = await wizard(['plan', 'whisper'], { home: r.home });
  assert.equal(bad.code, 2);
  assert.deepEqual(bad.lines, [WIZARD_LINES.usage]);
});

test('incantation C62: devices lists the mics by name with the stamp, and marks the kept one once chosen', async t => {
  const r = await wizard(['devices']);
  t.after(r.remove);
  // `listing` is for the voice server, which strips it before the page (GRIM-386): the list with its ids.
  assert.deepEqual(r.json, { stamp: STAMP, mics: [{ index: 0, name: 'Desk Mic One' }, { index: 1, name: 'Headset Mic Two' }], kept: null, listing: { row: 0, devices: DEVICES } });
  assert.ok(!r.lines.join('').includes(BIN), 'no path');
  const chosen = await runSetup(['choose', '1', STAMP, 'everly', 'cohere'], { home: r.home, pathValue: BIN, startDir: r.home, fs, list: async () => LISTING, engine });
  assert.equal(chosen.code, 0);
  assert.equal((await wizard(['devices'], { home: r.home })).json.kept, 1);
  const state = await wizard(['state'], { home: r.home, runtimeOk: (model: any) => model === 'cohere' });
  assert.deepEqual(state.json, { set: true, hearing: 'cohere', runtime: true, voice: 'everly', mic: 'Headset Mic Two', languages: [] });
});

test('incantation C62: level answers digits alone while the page asks, and ends its capture when it stops asking', async t => {
  // The clock stands still, so only the page can end it, and not its most.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const mic = fakeMic(40, 8000, false);
  const r = await wizard(['level', '1', STAMP], { capture: mic.capture, stdinEnded: () => mic.read, clock: (() => { let t = 0; return () => (t += 30); })() });
  t.after(r.remove);
  assert.equal(r.code, 0);
  assert.equal(mic.device!.name, 'Headset Mic Two');
  assert.ok(mic.stopped, 'the capture ended');
  assert.ok(r.emitted.length > 0);
  for (const v of r.emitted) {
    assert.deepEqual(Object.keys(v), ['digits']);
    assert.match(v.digits, /^[0-8]{24}$/);
  }
  assert.ok(r.emitted.at(-1).digits.endsWith('8'), 'a loud mic reads high');
  // GRIM-386: a digit with every 30 ms frame, for the page's meter to follow the mic: 40 frames make 39 closed buckets.
  assert.equal(LEVEL_METER.bucketMs, 30);
  assert.equal(r.emitted.length, 39);
  const stale = await wizard(['level', '1', '0123456789abcdef'], { home: r.home, capture: fakeMic(1).capture });
  assert.deepEqual([stale.code, stale.lines], [1, [WIZARD_LINES.stale]]);
  const silent = await passing(t.mock, wizard(['level', '0', STAMP], { home: r.home, capture: fakeMic(0).capture }), 'a level with no sound ends at its most');
  assert.deepEqual([silent.code, silent.lines], [1, [WIZARD_LINES.capture]]);
});

test('GRIM-386: level listed takes the list the voice server sends on stdin when its stamp matches, and lists the mics itself when not', async t => {
  let listings = 0;
  const list = async () => (listings++, LISTING);
  const listed = (line: string, mic: any) => wizard(['level', '1', STAMP, 'listed'], { capture: mic.capture, list, stdinFirst: async () => line, stdinEnded: () => mic.read, clock: (() => { let at = 0; return () => (at += 30); })() });
  const good = fakeMic(20, 8000, false);
  const r = await listed(JSON.stringify({ row: 0, devices: DEVICES }), good);
  t.after(r.remove);
  assert.deepEqual([r.code, good.device?.name, listings], [0, 'Headset Mic Two', 0], 'no listing: the list sent was the one the stamp names');
  for (const [line, why] of [[JSON.stringify({ row: 0, devices: DEVICES.slice(0, 1) }), 'another stamp'], ['not json', 'not a list'], [JSON.stringify({ row: 0, devices: [{ name: 1, id: 2 }] }), 'not whole'], [undefined, 'none came']] satisfies [string | undefined, string][]) {
    const before = listings;
    const mic = fakeMic(20, 8000, false);
    const again = await listed(line!, mic);
    t.after(again.remove);
    assert.deepEqual([again.code, mic.device?.name, listings - before], [0, 'Headset Mic Two', 1], `${why}: listed here`);
  }
  // A list that is out of date, whose mic gives no sound, is checked by listing: here the list changed, so it is stale.
  const gone = await wizard(['level', '0', stampOf(DEVICES.slice(0, 1)), 'listed'], { capture: fakeMic(0).capture, list, stdinFirst: async () => JSON.stringify({ row: 0, devices: DEVICES.slice(0, 1) }), levelMs: 50 });
  t.after(gone.remove);
  assert.deepEqual([gone.code, gone.lines], [1, [WIZARD_LINES.stale]]);
});

test('incantation C62: hear records one line into the named mic and answers its words and language', async t => {
  const mic = fakeMic(200);
  let heard!: Buffer;
  let stoppedFirst!: boolean;
  let loaded;
  const loadEngine = async (name: string, settings: any) => {
    loaded = settings;
    return { transcribe: async (pcm: Buffer) => ((heard = pcm), (stoppedFirst = mic.stopped), { text: 'bonjour', lang: 'fr' }), close() {} };
  };
  const r = await wizard(['hear', '0', STAMP, 'cohere'], { capture: mic.capture, loadEngine, runtimeOk: () => true, hearMs: 1_000 });
  t.after(r.remove);
  assert.deepEqual(r.json, { text: 'bonjour', lang: 'fr' });
  assert.equal(loaded!.hearing, 'cohere');
  assert.equal(heard.length, 32_000, 'one second at 16 kHz, no more');
  assert.ok(stoppedFirst, 'the recorder is stopped before the line is written out');
  const missing = await wizard(['hear', '0', STAMP, 'cohere'], { home: r.home, capture: fakeMic(1).capture, loadEngine, runtimeOk: () => false });
  assert.deepEqual([missing.code, missing.lines], [1, [WIZARD_LINES.hearing]]);
});

test('incantation C65 and incantation C66: play says Wisp\'s hello in the named voice and tells when it sounds, fetches a voice not on disk first, and refuses a voice that is not offered', async t => {
  const said: any[] = [];
  // A WAV of one second at 24 kHz: the 44-byte header, its rate at byte 24, and 48,000 bytes of samples.
  const wav = Buffer.alloc(44 + 48_000);
  wav.write('RIFF', 0, 'latin1');
  wav.writeUInt32LE(24_000, 24);
  const loadEngine = async (name: string, settings: any) => ({ synthesize: async (text: string) => (said.push([settings.profile, settings.ttsOnly, text]), wav), close() {} });
  const player = { play: () => ({ done: Promise.resolve(true), stop() {} }) };
  // GRIM-388: a voice not on this computer is fetched first, alone, and a fetch that fails plays nothing.
  const fetched: any[] = [];
  const fetchOptional = async (a: any) => (fetched.push(a.file), true);
  const r = await wizard(['play', 'everly'], { loadEngine, player, fetchOptional, random: () => 0 });
  t.after(r.remove);
  assert.deepEqual(r.json, { played: true });
  // GRIM-388: Wisp says hello in the voice, by its default name with no settings, and the page hears when it sounds.
  assert.deepEqual(said, [['everly', true, "Hello there, I'm Wisp. Do you want to pair up?"]]);
  assert.deepEqual(r.emitted, [{ sounding: true, ms: 1000 }]);
  assert.deepEqual(fetched, ['voices/vjFyp2BcCyTlUmYb.safetensors']);
  const failed = await wizard(['play', 'zoey'], { home: r.home, loadEngine, player, fetchOptional: async () => false });
  assert.deepEqual([failed.code, failed.lines], [1, [WIZARD_LINES.play]]);
  assert.equal(said.length, 1, 'nothing is said when the voice did not come');
  const dest = join(runtimeDir(r.home), 'hf', 'hub', 'models--gradium--phonon-voices', 'snapshots', 'da6c9ec0d47be8df5c87c730a3aa97187f3229c3', 'voices');
  mkdirSync(dest, { recursive: true });
  writeFileSync(join(dest, 'NbpkqMVS3CJeq2j8.safetensors'), Buffer.alloc(256136));
  fetched.length = 0;
  await runSetup(['choose', '0', STAMP, 'everly', 'cohere'], { home: r.home, pathValue: BIN, startDir: r.home, fs, list: async () => LISTING, engine });
  // The name the person gave Wisp, as Wisp settings keep it beside the setup.
  const kept = join(r.home, '.grimoire', 'incantation', 'settings.json');
  writeFileSync(kept, JSON.stringify({ ...JSON.parse(readFileSync(kept, 'utf8')), name: 'Juno' }));
  const onDisk = await wizard(['play', 'zoey'], { home: r.home, loadEngine, player, fetchOptional, random: () => 0.99 });
  assert.deepEqual([onDisk.json, fetched], [{ played: true }, []], 'a voice on disk plays with no fetch');
  assert.equal(said.at(-1)![2], `${PLAY_GREETINGS.at(-1)}, I'm Juno. ${PLAY_ASKS.at(-1)}`, 'the name the person gave Wisp, and the greeting and ask picked');
  assert.ok(PLAY_ASKS.length >= 3 && PLAY_ASKS.every(a => a.length <= 40 && /[.?!]$/.test(a)));
  assert.ok(PLAY_GREETINGS.length >= 3 && PLAY_GREETINGS.every(g => g.length <= 12 && /^[A-Z][a-z ]+$/.test(g)));
  // The greeting and the ask are drawn one after the other: each of either can come.
  for (const [i, greeting] of PLAY_GREETINGS.entries()) {
    const draws = [i / PLAY_GREETINGS.length, 0];
    assert.equal(playLine('Wisp', () => draws.shift()!), `${greeting}, I'm Wisp. ${PLAY_ASKS[0]}`);
  }
  for (const [i, ask] of PLAY_ASKS.entries()) {
    const draws = [0, i / PLAY_ASKS.length];
    assert.equal(playLine('Wisp', () => draws.shift()!), `Hello there, I'm Wisp. ${ask}`);
  }
  // GRIM-388: `held`, the voice server's run, stops at the end of its stdin: mid-line, the player is stopped at once.
  let stopNow!: (value?: unknown) => void;
  let playing = false;
  let stoppedPlayer = false;
  const longPlayer = { play: () => ((playing = true), { done: new Promise(() => {}), stop() { stoppedPlayer = true; } }) };
  const midLine = wizard(['play', 'everly', 'held'], { home: r.home, loadEngine, player: longPlayer, fetchOptional, stdinEnded: () => new Promise(done => (stopNow = done)) });
  await until(() => playing && Boolean(stopNow), 'wizard started playing before stdin ended');
  stopNow();
  const stoppedRun = await midLine;
  assert.deepEqual([stoppedRun.json, stoppedPlayer], [{ stopped: true }, true]);
  // Stopped while it loads, nothing plays.
  const spoken = said.length;
  const early = await wizard(['play', 'everly', 'held'], { home: r.home, loadEngine, player: longPlayer, fetchOptional, stdinEnded: () => Promise.resolve() });
  assert.deepEqual([early.json, said.length], [{ stopped: true }, spoken]);
  assert.equal((await wizard(['play', 'everly', 'loud'], { home: r.home, loadEngine, player })).code, 2, 'held is the one word after the voice');
  const other = await wizard(['play', 'nobody'], { home: r.home, loadEngine, player });
  assert.deepEqual([other.code, other.lines], [1, [WIZARD_LINES.voice]]);
});

test('incantation C65: voices lists all 37 of Phonon\'s English voices, Everly first, each with its language, and every wizard refusal names its next step', async t => {
  const r = await wizard(['voices']);
  t.after(r.remove);
  assert.equal(r.json.kept, null);
  assert.equal(r.json.voices.length, 37);
  assert.deepEqual(r.json.voices[0], { id: 'everly', name: 'Everly', lang: 'en', here: false });
  assert.ok(r.json.voices.every((v: any) => v.lang === 'en'));
  assert.deepEqual(r.json.voices.find((v: any) => v.id === 'the-thing-under-the-stairs'), { id: 'the-thing-under-the-stairs', name: 'The Thing Under the Stairs', lang: 'en', here: false });
  for (const [name, line] of Object.entries(WIZARD_LINES)) assert.match(line, /^[^\n]+\nNEXT: [A-Z][^\n]*\.$/, name);
});
