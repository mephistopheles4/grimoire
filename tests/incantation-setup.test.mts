// Tests of setup.mjs (docs/adr/0025-incantation-uses-one-local-speech-runtime.md),
// with a fake engine, a made-up listing and a fake recorder file system.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, posix, win32 } from 'node:path';
import { stampOf } from '../skills/incantation/scripts/capture/ffmpeg.mjs';
import { deviceDigest, observeDir, parseSettings, pickedVoicePath, readKey, ensureState, settingsPath, writeDip } from '../skills/incantation/scripts/lib.mjs';
import { ARCHIVES, FILES } from '../skills/incantation/scripts/runtime/pins.mjs';
import { PARTS, platformKey, runtimeDir } from '../skills/incantation/scripts/runtime/install.mjs';
import { LINES, RUNTIME_NEXT, runSetup } from '../skills/incantation/scripts/setup.mjs';

const win = process.platform === 'win32';
const BIN = win ? 'C:\\fake\\bin' : '/fake/bin';
const RECORDER = win ? win32.join(BIN, 'ffmpeg.exe') : posix.join(BIN, 'ffmpeg');
const fs = { isFile: (p: any) => p === RECORDER, realpath: (p: any) => p };
const LISTING = {
  win32: '[in#0 @ 0] "Desk Mic One" (audio)\n[in#0 @ 0] "Headset Mic Two" (audio)\n',
  darwin: '[AVFoundation indev @ 0x1] AVFoundation audio devices:\n[AVFoundation indev @ 0x1] [0] Desk Mic One\n[AVFoundation indev @ 0x1] [1] Headset Mic Two\n',
  linux: '* made_up.one [Desk Mic One]\n  made_up.two [Headset Mic Two]\n',
}[process.platform as string] ?? '* made_up.one [Desk Mic One]\n  made_up.two [Headset Mic Two]\n';
const DEVICES = {
  win32: [{ name: 'Desk Mic One', id: 'Desk Mic One' }, { name: 'Headset Mic Two', id: 'Headset Mic Two' }],
  darwin: [{ name: 'Desk Mic One', id: ':0' }, { name: 'Headset Mic Two', id: ':1' }],
}[process.platform as string] ?? [{ name: 'Desk Mic One', id: 'made_up.one' }, { name: 'Headset Mic Two', id: 'made_up.two' }];
const STAMP = stampOf(DEVICES);
const engine = { profiles: async () => [{ id: 'everly', name: 'Everly', engine: 'phonon' }, { id: 'bad id!', name: 'x', engine: '' }] };

function setup(argv: string[], over = {}) {
  const home = mkdtempSync(join(tmpdir(), 'incantation-setup-'));
  const done = runSetup(argv, { home, pathValue: BIN, startDir: home, fs, list: async () => LISTING, engine, ...over });
  return done.then(r => ({ ...r, home, remove: () => rmSync(home, { recursive: true, force: true }) }));
}

test('devices prints only the stamp and index-and-name lines, never an id or a path', async t => {
  const r = await setup(['devices']);
  t.after(r.remove);
  assert.equal(r.code, 0);
  assert.deepEqual(r.lines, [`stamp ${STAMP}`, '0 Desk Mic One', '1 Headset Mic Two']);
  assert.ok(!r.lines.join('\n').includes(BIN));
});

test('profiles prints id, name and engine, and leaves out an id outside the settings range', async t => {
  const r = await setup(['profiles']);
  t.after(r.remove);
  assert.deepEqual(r.lines, ['everly Everly (phonon)']);
});

// Holds incantation C45, incantation C46.
test('choose writes settings whose every key is in range, with the pinned recorder and the mic as keyed digests (S13.5)', async t => {
  const r = await setup(['choose', '1', STAMP, 'everly']);
  t.after(r.remove);
  assert.deepEqual(r.lines, [LINES.saved]);
  const text = readFileSync(settingsPath(r.home), 'utf8');
  const s = parseSettings(text);
  const key = readKey(r.home);
  assert.ok(key, 'the key is made at the first choose');
  assert.deepEqual((s as Record<string, any>).device, { index: 1, stamp: STAMP, id: deviceDigest(key, DEVICES[1].id), name: deviceDigest(key, DEVICES[1].name) });
  assert.deepEqual({ ...s, device: null }, { engine: 'sherpa', endOfSpeechMs: 1500, profile: 'everly', device: null, recorder: RECORDER });
  assert.ok(!text.includes(DEVICES[1].name) && !text.includes(DEVICES[1].id), 'no device name or id is kept in the file');
});

// Holds incantation C163.
test("a choose ends a pick of Pocket TTS's English, and no other language's", async t => {
  const r = await setup(['choose', '1', STAMP, 'everly']);
  t.after(r.remove);
  for (const code of ['en', 'fr']) writeFileSync(pickedVoicePath(r.home, code), 'fantine');
  await runSetup(['choose', '0', STAMP, 'everly'], { home: r.home, pathValue: BIN, startDir: r.home, fs, list: async () => LISTING, engine });
  assert.deepEqual(['en', 'fr'].map(code => existsSync(pickedVoicePath(r.home, code))), [false, true]);
});

test('a second choose keeps the key, so the digests stay comparable', async t => {
  const r = await setup(['choose', '1', STAMP, 'everly']);
  t.after(r.remove);
  const first = readKey(r.home);
  const again = await runSetup(['choose', '0', STAMP, 'everly'], { home: r.home, pathValue: BIN, startDir: r.home, fs, list: async () => LISTING, engine });
  assert.deepEqual(again.lines, [LINES.saved]);
  assert.deepEqual(readKey(r.home), first);
});

// Holds incantation C25, incantation C45.
test('a second choose keeps the dip turned off', async t => {
  const r = await setup(['choose', '1', STAMP, 'everly']);
  t.after(r.remove);
  const read = () => (parseSettings(readFileSync(settingsPath(r.home), 'utf8')) as Record<string, any>).dip;
  assert.equal(read(), undefined);
  writeDip(r.home, false);
  await runSetup(['choose', '0', STAMP, 'everly'], { home: r.home, pathValue: BIN, startDir: r.home, fs, list: async () => LISTING, engine });
  assert.equal(read(), false);
});

// Holds incantation C45.
test('settings with a mic id or name that is not a digest, or an extra key, are refused', () => {
  const base = { engine: 'sherpa', profile: 'everly', recorder: RECORDER };
  const device = (d: any) => JSON.stringify({ ...base, device: d });
  assert.doesNotThrow(() => parseSettings(device({ index: 0, stamp: STAMP })), 'settings from before');
  assert.doesNotThrow(() => parseSettings(device({ index: 0, stamp: STAMP, id: 'a'.repeat(64), name: 'b'.repeat(64) })));
  for (const bad of [{ id: 'Desk Mic One' }, { name: 'a'.repeat(63) }, { id: 'A'.repeat(64) }, { id: 5 }, { other: 'x' }]) assert.throws(() => parseSettings(device({ index: 0, stamp: STAMP, ...bad })), { message: 'settings' }, JSON.stringify(bad));
});

// Writes a new name file as the session does with its file tool, and gives its 8 hex digits.
function nameFile(home: string, text: string) {
  const hex = randomBytes(4).toString('hex');
  writeFileSync(join(observeDir(home), `name-${hex}.txt`), text);
  return hex;
}

// Holds incantation C45.
test('settings keep a valid name and refuse any other', () => {
  const base = { engine: 'sherpa', profile: 'everly', recorder: RECORDER, device: { index: 0, stamp: STAMP } };
  const named = (name: string) => JSON.stringify({ ...base, name });
  for (const good of ['Wisp', 'Ember', 'Little Ember', "O'Neil", 'Jean-Luc', 'Zoë', `Zoe${String.fromCharCode(0x308)}`, 'ミコ', 'a'.repeat(24)]) assert.equal((parseSettings(named(good)) as Record<string, any>).name, good, good);
  assert.equal((parseSettings(JSON.stringify(base)) as Record<string, any>).name, undefined, 'settings from before have no name');
  for (const bad of ['', 'R2D2', 'Ember!', ' Ember', 'Ember ', 'Little  Ember', 'Ember-', "'Ember", 'a'.repeat(25), 'Em\u200dber', 'Em\nber', 'Em\u0000ber', 5, null]) assert.throws(() => parseSettings(named(bad as string)), { message: 'settings' }, JSON.stringify(bad));
});

test('name sets the name, keeps the other keys, and with no name prints the current one', async t => {
  const r = await setup(['choose', '1', STAMP, 'everly']);
  t.after(r.remove);
  const run = (argv: string[]) => runSetup(argv, { home: r.home, pathValue: BIN, startDir: r.home, fs, list: async () => LISTING, engine });
  const before = parseSettings(readFileSync(settingsPath(r.home), 'utf8'));
  assert.deepEqual(await run(['name']), { lines: ['name Wisp'], code: 0 });
  const done = nameFile(r.home, 'Little Ember\n');
  assert.deepEqual(await run(['name', done]), { lines: ['name Little Ember'], code: 0 });
  assert.equal(existsSync(join(observeDir(r.home), `name-${done}.txt`)), false, 'the name file is deleted after a rename too');
  assert.deepEqual(parseSettings(readFileSync(settingsPath(r.home), 'utf8')), { ...before, name: 'Little Ember' });
  assert.deepEqual(await run(['name']), { lines: ['name Little Ember'], code: 0 });
  assert.deepEqual(await run(['name', nameFile(r.home, `${String.fromCharCode(0xfeff)}Ember\r\n\r\n`)]), { lines: ['name Ember'], code: 0 }, 'a byte-order mark and line breaks at the end are not part of the name');
  assert.deepEqual(await run(['name', nameFile(r.home, 'Little Ember')]), { lines: ['name Little Ember'], code: 0 });
  const bytes = readFileSync(settingsPath(r.home));
  for (const bad of ['R2D2', 'a'.repeat(25), 'Ember!', `Em${String.fromCharCode(0x200d)}ber`, 'Ember\n\nEmber', ' Ember']) {
    const hex = nameFile(r.home, bad);
    assert.deepEqual(await run(['name', hex]), { lines: [LINES.name], code: 1 }, JSON.stringify(bad));
    assert.deepEqual(readFileSync(settingsPath(r.home)), bytes, 'a refused name leaves the file byte for byte');
    assert.equal(existsSync(join(observeDir(r.home), `name-${hex}.txt`)), false, 'the name file is deleted whatever the result');
  }
  assert.deepEqual(await run(['name', 'deadbeef']), { lines: [LINES.name], code: 1 }, 'no file');
  for (const argv of [['name', 'Ember'], ['name', 'Little', 'Ember'], ['name', 'DEADBEEF'], ['name', '../x'], ['name', 'deadbeef0'], ['name', 'deadbee']]) assert.deepEqual(await run(argv), { lines: [LINES.usage], code: 2 }, argv.join(' '));
  assert.deepEqual(readFileSync(settingsPath(r.home)), bytes);
});

// Holds incantation C45.
test('a second choose keeps the name, and name before install refuses without writing', async t => {
  const r = await setup(['choose', '1', STAMP, 'everly']);
  t.after(r.remove);
  const run = (argv: string[], home = r.home) => runSetup(argv, { home, pathValue: BIN, startDir: home, fs, list: async () => LISTING, engine });
  await run(['name', nameFile(r.home, 'Ember')]);
  await run(['choose', '0', STAMP, 'everly']);
  assert.equal((parseSettings(readFileSync(settingsPath(r.home), 'utf8')) as Record<string, any>).name, 'Ember');
  const home = mkdtempSync(join(tmpdir(), 'incantation-setup-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  assert.deepEqual(await run(['name'], home), { lines: ['name Wisp'], code: 0 });
  assert.deepEqual(readdirSync(home), [], 'Start runs name on every start: before install it makes no folder');
  ensureState(home);
  const early = nameFile(home, 'Ember');
  assert.deepEqual(await run(['name', early], home), { lines: [LINES.unset], code: 1 });
  assert.throws(() => readFileSync(settingsPath(home)));
  assert.equal(existsSync(join(observeDir(home), `name-${early}.txt`)), false, 'the name file is deleted before install too');
});

test('choose refuses a stale stamp, an out-of-range index, an unknown profile and a malformed call, writing nothing', async t => {
  const cases = [
    [['choose', '0', '0123456789abcdef', 'everly'], LINES.stale],
    [['choose', '7', STAMP, 'everly'], LINES.index],
    [['choose', '0', STAMP, 'not-a-profile'], LINES.profile],
    [['choose', '0', STAMP, '../x'], LINES.profile],
    [['choose', '0', STAMP], LINES.usage],
    [['choose', '-1', STAMP, 'everly'], LINES.usage],
    [['runtime', 'plan', 'phonon'], LINES.usage],
    [['runtime', 'install', 'phonon'], LINES.usage],
    [['runtime', 'verify', 'phonon'], LINES.usage],
    [['runtime'], LINES.usage],
    [['runtime', 'plan', ''], LINES.usage],
  ] satisfies [string[], string][];
  for (const [argv, line] of cases) {
    const r = await setup(argv);
    assert.deepEqual(r.lines, [line], argv.join(' '));
    if (line === LINES.usage) assert.equal(r.code, 2, argv.join(' '));
    assert.throws(() => readFileSync(settingsPath(r.home)));
    r.remove();
  }
});

test('no trusted recorder, no microphone, or no installed voice each give a fixed line', async t => {
  for (const [argv, over, line] of [
    [['devices'], { pathValue: '' }, LINES.recorder],
    [['devices'], { list: async () => 'nothing here\n' }, LINES.devices],
    [['profiles'], { engine: { profiles: async () => [] } }, LINES.voices],
  ] satisfies [string[], { pathValue?: string; list?: () => Promise<string>; engine?: object }, string][]) {
    const r = await setup(argv, over);
    assert.deepEqual(r.lines, [line]);
    r.remove();
  }
  assert.equal((LINES as Record<string, string>).voicebox, undefined);
});

const UV = win ? win32.join(BIN, 'uv.exe') : posix.join(BIN, 'uv');
const fsUv = { ...fs, isFile: (p: any) => p === RECORDER || p === UV };
const ARCH = 'x64';
const basesOf = (part: string) => FILES.filter(g => g.part === part).map(g => g.base);
const notFound = (log: any[]) => async (url: URL) => (log.push(url.pathname), { status: 404, headers: {}, body: (async function* () {})() });
const failingUv = async () => ({ code: 1, stdout: '' });

function put(home: string, rel: string, size: number) {
  const p = join(runtimeDir(home), ...rel.split('/'));
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, '');
  truncateSync(p, size);
}
const lay = (home: string, part: string) => {
  if (part === 'addon') {
    const key = platformKey(process.platform, process.arch);
    for (const a of ARCHIVES.filter(a => a.platform === null || a.platform === key)) for (const [f, size] of a.files) put(home, `${a.dest}/${f}`, size as number);
    return;
  }
  if (part === 'python') {
    const py = win ? 'Scripts/python.exe' : 'bin/python';
    put(home, `py/${py}`, 0);
    writeFileSync(join(runtimeDir(home), 'py.manifest.json'), JSON.stringify({ files: [[py, 0]] }));
    return;
  }
  for (const g of FILES.filter(g => g.part === part)) for (const [f, size] of g.files) put(home, `${g.dest}${f}`, size as number);
};

test('runtime plan checks all six unified parts and exits 1 without uv', async () => {
  const bare = await setup(['runtime', 'plan'], { fs: fsUv, arch: ARCH });
  bare.remove();
  assert.equal(bare.code, 0);
  assert.ok(bare.lines.includes('uv found'), bare.lines.join('\n'));
  for (const part of PARTS) assert.ok(bare.lines.some((l: string) => l.startsWith(`${part} `) && !l.includes('skipped')), part);
  const noUv = await setup(['runtime', 'plan'], { fs: fsUv, arch: ARCH, pathValue: '' });
  noUv.remove();
  assert.equal(noUv.code, 1);
  assert.ok(noUv.lines.includes('uv not found') && noUv.lines.includes('uv is required to install and run incantation'), noUv.lines.join('\n'));
  assert.equal(noUv.lines.at(-1), RUNTIME_NEXT.plan, 'a plan that cannot install ends with its next step');
  assert.ok(!bare.lines.includes(RUNTIME_NEXT.plan));
});

test('runtime install fetches all shared parts with uv and refuses early without uv or disk', async () => {
  const install = async (over = {}) => {
    const log: any[] = [];
    const r = await setup(['runtime', 'install'], { fs: fsUv, arch: ARCH, transport: notFound(log), runUv: failingUv, free: () => Infinity, env: {}, ...over });
    r.remove();
    return { ...r, log };
  };
  const asked = (log: any[], part: string) => log.some((p: any) => basesOf(part).some(b => p.startsWith(b)));

  const withUv = await install();
  assert.ok(asked(withUv.log, 'hearing') && asked(withUv.log, 'detector'));
  assert.equal(withUv.code, 1, 'fake 404 transport refuses downloads');

  const noUv = await install({ pathValue: '' });
  assert.equal(noUv.code, 1);
  assert.deepEqual(noUv.lines, ['python failed no uv', RUNTIME_NEXT.install]);
  assert.deepEqual(noUv.log, [], 'nothing is fetched when uv is missing');

  const full = await install({ free: () => 0 });
  assert.equal(full.code, 1);
  assert.deepEqual(full.lines, ['install: not enough free disk space on the home drive', RUNTIME_NEXT.install]);
  assert.deepEqual(full.log, [], 'nothing is fetched when disk is full');
});

test('runtime verify reports every part as not installed on an empty home, and fails on a file whose bytes are not the pinned ones', async t => {
  const empty = await setup(['runtime', 'verify'], { arch: ARCH });
  empty.remove();
  assert.deepEqual([empty.lines, empty.code], [PARTS.map(p => `${p} skipped not installed`), 0]);
  const home = mkdtempSync(join(tmpdir(), 'incantation-setup-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  ensureState(home);
  lay(home, 'detector');
  const r = await runSetup(['runtime', 'verify'], { home, arch: ARCH });
  assert.equal(r.code, 1);
  const [[file]] = FILES.find(g => g.part === 'detector')!.files;
  assert.ok(r.lines.includes(`detector failed ${file}`), r.lines.join('\n'));
  assert.equal(r.lines.at(-1), RUNTIME_NEXT.verify);
});

// profiles with the real sherpa engine, on the home it is handed.
test('profiles with the sherpa engine lists every English voice, Everly first, when all six runtime parts are present, and says so when not', async t => {
  const none = await setup(['profiles'], { engine: undefined });
  none.remove();
  assert.deepEqual([none.lines, none.code], [[LINES.voices], 1]);
  const home = mkdtempSync(join(tmpdir(), 'incantation-setup-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  ensureState(home);
  for (const part of PARTS) lay(home, part);
  const r = await runSetup(['profiles'], { home, pathValue: BIN, startDir: home, fs });
  assert.equal(r.code, 0);
  assert.equal(r.lines.length, 37);
  assert.equal(r.lines[0], 'everly Everly (phonon)');
  assert.ok(r.lines.includes('captain-silas-blackwater Captain Silas Blackwater (phonon)'));
});

test('setup settings --stdin enforces 7-key allowlist, omits defaults on write/reset, refuses pre-install without mkdir, and kept() preserves Wisp keys on choose', async t => {
  // Pre-install: refuses without creating ~/.grimoire/incantation.
  const emptyHome = mkdtempSync(join(tmpdir(), 'incantation-setup-pre-'));
  t.after(() => rmSync(emptyHome, { recursive: true, force: true }));
  const pre = await runSetup(['settings', '--stdin'], { home: emptyHome, stdinText: JSON.stringify({ name: 'Pip' }) });
  assert.equal(pre.code, 1);
  assert.equal(existsSync(join(emptyHome, '.grimoire')), false, 'pre-install settings patch creates no folder');

  // Install via choose, then patch valid Wisp keys.
  const r = await setup(['choose', '1', STAMP, 'everly']);
  t.after(r.remove);
  const patched = await runSetup(['settings', '--stdin'], {
    home: r.home,
    stdinText: JSON.stringify({
      name: 'Pip',
      preset: 'playful',
      cues: ['Percolating.', 'Right away!'],
      customCues: [{ text: '  On\u200B  it now!  ', on: true }],
      nameGatedCues: false,
      proactiveGroup: true,
      debugTrace: true,
    }),
  });
  assert.equal(patched.code, 0);
  const saved = JSON.parse(readFileSync(settingsPath(r.home), 'utf8'));
  assert.equal(saved.name, 'Pip');
  assert.equal(saved.preset, 'playful');
  assert.deepEqual(saved.cues, ['Percolating.', 'Right away!']);
  assert.deepEqual(saved.customCues, [{ text: 'On it now!', on: true }]);
  assert.equal(saved.nameGatedCues, false);
  assert.equal(saved.proactiveGroup, true);
  assert.equal(saved.debugTrace, true);

  // Reject disallowed keys (recorder, pageMic, engine, profile, device, endOfSpeechMs, dip, __proto__).
  for (const bad of [
    { recorder: RECORDER },
    { pageMic: false },
    { engine: 'sherpa' },
    { profile: 'everly' },
    { device: { index: 0, stamp: STAMP } },
    { endOfSpeechMs: 1000 },
    { dip: false },
    { reset: false },
    { reset: true, name: 'Pip' },
    { customCues: [{ text: 'x'.repeat(129), on: true }] },
    { customCues: [{ text: 'x'.repeat(29), on: true }] },
    { customCues: [{ text: 'Same', on: true }, { text: 'same', on: false }] },
    { cues: ['Combobulating.'] },
  ]) {
    const res = await runSetup(['settings', '--stdin'], { home: r.home, stdinText: JSON.stringify(bad) });
    assert.equal(res.code, 1, `should refuse ${JSON.stringify(bad)}`);
  }
  const protoRes = await runSetup(['settings', '--stdin'], { home: r.home, stdinText: '{"__proto__":{"x":1}}' });
  assert.equal(protoRes.code, 1, 'should refuse raw JSON __proto__ key');

  // A second choose preserves all explicit Wisp keys via kept(home).
  const again = await runSetup(['choose', '0', STAMP, 'everly'], { home: r.home, pathValue: BIN, startDir: r.home, fs, list: async () => LISTING, engine });
  assert.equal(again.code, 0);
  const afterChoose = JSON.parse(readFileSync(settingsPath(r.home), 'utf8'));
  assert.equal(afterChoose.name, 'Pip');
  assert.equal(afterChoose.preset, 'playful');
  assert.deepEqual(afterChoose.customCues, [{ text: 'On it now!', on: true }]);
  assert.equal(afterChoose.nameGatedCues, false);
  assert.equal(afterChoose.proactiveGroup, true);
  assert.equal(afterChoose.debugTrace, true, 'GRIM-429 claim 12: a reinstall keeps debug mode');

  // Reset to Wisp omits default optional keys so older main listeners can still read settings.json.
  const reset = await runSetup(['settings', '--stdin'], { home: r.home, stdinText: JSON.stringify({ reset: true }) });
  assert.equal(reset.code, 0);
  const afterReset = JSON.parse(readFileSync(settingsPath(r.home), 'utf8'));
  for (const k of ['name', 'preset', 'cues', 'customCues', 'nameGatedCues', 'proactiveGroup', 'debugTrace']) {
    assert.equal(Object.hasOwn(afterReset, k), false, `default key ${k} omitted after reset`);
  }
});

test('setup preview --stdin refuses pre-install without mkdir and synthesizes+plays off-voice via ttsOnly closing engine', async t => {
  const emptyHome = mkdtempSync(join(tmpdir(), 'incantation-preview-pre-'));
  t.after(() => rmSync(emptyHome, { recursive: true, force: true }));
  const pre = await runSetup(['preview', '--stdin'], { home: emptyHome, stdinText: JSON.stringify({ text: 'One sec.' }) });
  assert.equal(pre.code, 1);
  assert.equal(existsSync(join(emptyHome, '.grimoire')), false);

  const r = await setup(['choose', '1', STAMP, 'everly']);
  t.after(r.remove);
  let closed = false;
  let played = 0;
  let gotTtsOnly = false;
  const res = await runSetup(['preview', '--stdin'], {
    home: r.home,
    stdinText: JSON.stringify({ text: 'One sec.' }),
    loadEngine: async (_name: string, opts: any) => {
      gotTtsOnly = opts.ttsOnly === true;
      return {
        synthesize: async (text: string) => Buffer.from(`RIFF${text}`),
        close: () => { closed = true; },
      };
    },
    player: {
      play: () => {
        played++;
        return { done: Promise.resolve(true), stop: () => {} };
      },
    },
  });
  assert.equal(res.code, 0);
  assert.equal(gotTtsOnly, true);
  assert.equal(played, 1);
  assert.equal(closed, true);
});

// ---- the hearing model (incantation C59) -------------------------------

test('incantation C59: hearing is a known settings key whose only value is cohere', () => {
  const base = { engine: 'sherpa', profile: 'everly', device: { index: 0, stamp: STAMP }, recorder: RECORDER };
  assert.equal((parseSettings(JSON.stringify({ ...base, hearing: 'cohere' })) as Record<string, any>).hearing, 'cohere');
  for (const bad of ['parakeet', 'whisper', '', 1, null]) assert.throws(() => parseSettings(JSON.stringify({ ...base, hearing: bad })), /settings/, String(bad));
});

test('incantation C59: choose writes cohere when named, keeps it, and removes it on parakeet', async t => {
  const r = await setup(['choose', '1', STAMP, 'everly', 'cohere']);
  t.after(r.remove);
  assert.deepEqual(r.lines, [LINES.saved]);
  const read = () => JSON.parse(readFileSync(settingsPath(r.home), 'utf8'));
  assert.equal(read().hearing, 'cohere');
  const again = (...extra: (string|undefined)[]) => runSetup(['choose', '0', STAMP, 'everly', ...extra], { home: r.home, pathValue: BIN, startDir: r.home, fs, list: async () => LISTING, engine });
  await again();
  assert.equal(read().hearing, 'cohere', 'kept');
  await again('parakeet');
  assert.equal(Object.hasOwn(read(), 'hearing'), false, 'Parakeet is written as no key');
  await again();
  assert.equal(Object.hasOwn(read(), 'hearing'), false);
});

test('incantation C59: choose loads the engine with the model being chosen', async t => {
  const asked: any[] = [];
  const loadEngine = async (_name: string, opts: any) => (asked.push(opts.hearing), engine);
  const r = await setup(['choose', '1', STAMP, 'everly', 'cohere'], { engine: undefined, loadEngine });
  t.after(r.remove);
  assert.deepEqual(r.lines, [LINES.saved]);
  await runSetup(['choose', '1', STAMP, 'everly'], { home: r.home, pathValue: BIN, startDir: r.home, fs, list: async () => LISTING, loadEngine });
  await runSetup(['choose', '1', STAMP, 'everly', 'parakeet'], { home: r.home, pathValue: BIN, startDir: r.home, fs, list: async () => LISTING, loadEngine });
  assert.deepEqual(asked, ['cohere', 'cohere', 'parakeet']);
});

test('incantation C59: runtime and choose refuse another model word with the usage line and its next step', async () => {
  for (const argv of [['runtime', 'plan', 'whisper'], ['runtime', 'install', 'Cohere'], ['runtime', 'verify', 'cohere', 'x'], ['choose', '1', STAMP, 'everly', 'whisper'], ['choose', '1', STAMP, 'everly', 'cohere', 'x']]) {
    const r = await setup(argv, { fs: fsUv, arch: ARCH });
    r.remove();
    assert.deepEqual(r.lines, [LINES.usage], argv.join(' '));
    assert.equal(r.code, 2);
  }
  assert.match(LINES.usage, /runtime plan \| install \| verify \[parakeet \| cohere\]/);
  assert.match(LINES.usage, /choose <index> <stamp> <profile id> \[parakeet \| cohere\]/);
  assert.match(LINES.usage, /\nNEXT: /);
});

test('incantation C59: runtime plan takes the model named, else the settings\' model, else Parakeet', async t => {
  const size = (model: any) => {
    const g = FILES.find(g => g.part === 'hearing' && g.model === model);
    return `hearing missing ${Math.ceil(g!.files.reduce((n, [, b]) => n + (b as number), 0) / 1e6)} MB`;
  };
  const bare = await setup(['runtime', 'plan'], { fs: fsUv, arch: ARCH });
  t.after(bare.remove);
  assert.ok(bare.lines.includes(size('parakeet')), bare.lines.join('\n'));
  const named = await runSetup(['runtime', 'plan', 'cohere'], { home: bare.home, pathValue: BIN, startDir: bare.home, fs: fsUv, arch: ARCH });
  assert.ok(named.lines.includes(size('cohere')), named.lines.join('\n'));
  assert.ok(size('cohere').endsWith(' 546 MB'));
  // Settings that hold Cohere plan it; settings out of range plan Parakeet.
  const chose = await runSetup(['choose', '1', STAMP, 'everly', 'cohere'], { home: bare.home, pathValue: BIN, startDir: bare.home, fs, list: async () => LISTING, engine });
  assert.deepEqual(chose.lines, [LINES.saved]);
  const fromSettings = await runSetup(['runtime', 'plan'], { home: bare.home, pathValue: BIN, startDir: bare.home, fs: fsUv, arch: ARCH });
  assert.ok(fromSettings.lines.includes(size('cohere')), fromSettings.lines.join('\n'));
  writeFileSync(settingsPath(bare.home), JSON.stringify({ ...JSON.parse(readFileSync(settingsPath(bare.home), 'utf8')), hearing: 'whisper' }));
  const outOfRange = await runSetup(['runtime', 'plan'], { home: bare.home, pathValue: BIN, startDir: bare.home, fs: fsUv, arch: ARCH });
  assert.ok(outOfRange.lines.includes(size('parakeet')), outOfRange.lines.join('\n'));
});

test('incantation C101: phone-link prints the plain address and nothing else the file holds, and refuses with a next step', async t => {
  const off = await setup(['phone-link']);
  t.after(off.remove);
  assert.deepEqual([off.code, off.lines], [1, [LINES.phoneOff]]);
  mkdirSync(join(off.home, '.grimoire', 'incantation', 'run'), { recursive: true });
  const ask = async (written: string|NodeJS.ArrayBufferView<ArrayBufferLike>) => {
    writeFileSync(join(off.home, '.grimoire', 'incantation', 'run', 'network'), written);
    return (await runSetup(['phone-link'], { home: off.home })).lines;
  };
  assert.deepEqual(await ask('{"link":"https://192.168.1.23:47613/"}'), ['https://192.168.1.23:47613/']);
  assert.deepEqual(await ask('{"link":"https://192.168.1.23:47613/#join=ABCD-EFGH"}'), [LINES.phoneOff]);
  assert.deepEqual(await ask('{"away":true}'), [LINES.phoneAway]);
  assert.deepEqual(await ask('{"away":"https://my-computer.example.ts.net:47613/"}'), [LINES.phoneOff]);
});
