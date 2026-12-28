// The French part of the voice runtime (GRIM-823): its installer, against a fake
// transport and a fake uv in a home of its own, and how its worker cuts a long line. The real packages, model and voices
// run in CI, through tests/incantation-french-live.mts.

import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, posix, win32 } from 'node:path';
import { ensureState, frenchVoicePath, runDir, writeWhole } from '../skills/incantation/scripts/lib.mjs';
import { FRENCH_VOICES } from '../skills/incantation/scripts/french-voices.mjs';
import { FRENCH_PINS } from '../skills/incantation/scripts/runtime/french-pins.mjs';
import { addFrench, fetchFrenchVoice, frenchDir, frenchState, frenchVoices, planFrench, verifyFrench } from '../skills/incantation/scripts/runtime/french.mjs';
import { runtimeDir } from '../skills/incantation/scripts/runtime/install.mjs';
import { LINES, runSetup } from '../skills/incantation/scripts/setup.mjs';
import { makeEngine } from '../skills/incantation/scripts/engines/sherpa.mjs';
import { missing, wanted } from '../scripts/voice-pins-audit.mts';

const sha256 = (b: string) => createHash('sha256').update(b).digest('hex');
const platform = process.platform;
const arch = 'x64';
const KEY = `${platform}-${arch}`;
const win = platform === 'win32';
const BIN = win ? 'C:\\fake\\bin' : '/fake/bin';
const UV = win ? win32.join(BIN, 'uv.exe') : posix.join(BIN, 'uv');
const fs = { isFile: (p: any) => p === UV, realpath: (p: any) => p };

type Pins = typeof FRENCH_PINS;
const file = (rel: string, text: string) => [rel, `/${rel}@${sha256(text).slice(0, 6)}`, text.length, sha256(text)];
const pinsOf = (texts: { model: string; one: string; two: string }) => ({
  LOCKS: { [KEY]: { file: 'lock.txt', download: 5_000_000, disk: 9_000_000, hosts: ['wheels.example'] } },
  HOSTS: ['models.example'],
  GAPS: {},
  MODEL: [file('model/model.safetensors', texts.model)],
  VOICES: [file('voices/one.safetensors', texts.one), file('voices/two.safetensors', texts.two)],
}) as unknown as Pins;
const TEXTS = { model: 'a model', one: 'voice one', two: 'voice two' };
const PINS = pinsOf(TEXTS);

const sends = (text: string) => async () => ({ status: 200, headers: {}, body: (async function* () { yield Buffer.from(text); })() });

function bench(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'incantation-french-'));
  const lockDir = mkdtempSync(join(tmpdir(), 'incantation-locks-'));
  t.after(() => [home, lockDir].forEach(d => rmSync(d, { recursive: true, force: true })));
  ensureState(home);
  mkdirSync(join(runtimeDir(home), 'py'), { recursive: true });
  writeFileSync(join(runtimeDir(home), 'py', 'english'), 'as it was');
  writeFileSync(join(lockDir, 'lock.txt'), 'wheel==1\n');
  const asked: string[] = [];
  const uv: { args: string[]; env: Record<string, string> }[] = [];
  const serve = (texts: Record<string, string>) => async (url: URL) => {
    asked.push(url.pathname);
    const text = Object.values(texts).find(x => url.pathname.endsWith(sha256(x).slice(0, 6)));
    return { status: text ? 200 : 404, headers: {}, body: (async function* () { if (text) yield Buffer.from(text); })() };
  };
  const runUv = async (_: string, args: string[], { env }: any) => {
    uv.push({ args, env });
    const py = args[0] === 'venv' ? join(args.find(a => /[\\/]py$/.test(a))!, win ? 'Scripts' : 'bin') : join(args[args.indexOf('--python') + 1], '..', '..', 'lib');
    mkdirSync(py, { recursive: true });
    writeFileSync(join(py, args[0] === 'venv' ? (win ? 'python.exe' : 'python') : 'torch.py'), 'x');
    mkdirSync(env.UV_CACHE_DIR, { recursive: true });
    writeFileSync(join(env.UV_CACHE_DIR, 'wheel'), 'x');
    return { code: 0, stdout: '' };
  };
  const base = { home, platform, arch, pins: PINS, lockDir, release: '99.0.0', pathValue: BIN, startDir: join(tmpdir(), 'elsewhere'), fs, env: { UV_INDEX_URL: 'https://elsewhere.example' }, free: () => Infinity, runUv, transport: serve(TEXTS) };
  const state = (pins = PINS) => frenchState(home, KEY, { pins, lockDir });
  const english = () => readFileSync(join(runtimeDir(home), 'py', 'english'), 'utf8');
  const folders = () => readdirSync(runtimeDir(home)).filter(n => n.startsWith('french'));
  return { home, lockDir, asked, uv, serve, base, state, folders, english, add: (over = {}) => addFrench({ ...base, ...over }) };
}

// Holds incantation C154.
test('French is added whole in its own folder, one more voice is fetched alone, and remove takes only French', async t => {
  const b = bench(t);
  assert.equal(b.state(), 'absent');
  const plan = planFrench({ ...b.base, uv: UV });
  assert.ok(plan.ok);
  assert.ok(plan.lines.includes('hosts models.example wheels.example'), 'the plan names every host');
  assert.equal(plan.download, 5_000_000 + TEXTS.model.length + TEXTS.one.length);
  assert.deepEqual(await b.add(), { lines: ['french ok'], code: 0 });
  assert.equal(b.state(), 'ok');
  assert.deepEqual(frenchVoices(b.home, PINS), ['one'], 'the default voice alone comes with it');
  assert.ok(b.uv.every(c => c.env.UV_CACHE_DIR.startsWith(join(runtimeDir(b.home), 'french.next')) && !('UV_INDEX_URL' in c.env)));
  assert.deepEqual(readdirSync(frenchDir(b.home)).sort(), ['model', 'parts.json', 'py', 'voices'], "uv's cache is gone");

  b.asked.length = 0;
  const voice = (id: string, over = {}) => fetchFrenchVoice({ home: b.home, id, pins: PINS, transport: b.serve(TEXTS), ...over });
  assert.equal(await voice('three'), false, 'a voice that is not listed is never asked for');
  assert.equal(b.asked.length, 0);
  assert.equal(await voice('two', { transport: b.serve({}) }), false);
  assert.equal(await voice('two', { transport: sends('voice 2wo') }), false, 'other bytes of the same size');
  assert.deepEqual(frenchVoices(b.home, PINS), ['one']);
  assert.deepEqual(await Promise.all([voice('two'), voice('two')]), [true, true], 'asked for twice at once');
  assert.deepEqual(frenchVoices(b.home, PINS), ['one', 'two']);
  assert.deepEqual(verifyFrench(b.home), { line: 'french ok', code: 0 });

  const removed = await runSetup(['runtime', 'remove', 'french'], { ...b.base, isVoiceOn: async () => false });
  assert.deepEqual([removed.lines, removed.code, b.folders()], [['french removed'], 0, []]);
  assert.equal(b.english(), 'as it was');
});

test('an update that fails leaves the French that was there, and one that passes keeps the voices already fetched', async t => {
  const b = bench(t);
  await b.add();
  await fetchFrenchVoice({ home: b.home, id: 'two', pins: PINS, transport: b.serve(TEXTS) });
  const newer = { ...TEXTS, model: 'b model' };
  const pins = pinsOf(newer);
  assert.equal(b.state(pins), 'outdated');
  assert.equal(b.state(pinsOf({ ...TEXTS, one: 'voice 1ne' })), 'outdated', 'a voice pinned anew');
  assert.equal(b.state({ ...PINS, VOICES: [file('voices/zero.safetensors', 'voice zero'), ...PINS.VOICES] } as unknown as Pins), 'outdated', 'a new default voice');
  const failures: [string, object, string][] = [
    ['the model is gone', { transport: b.serve({}) }, 'model/model.safetensors: status 404'],
    ['other bytes of the same size', { transport: sends('c model') }, 'model/model.safetensors: sha256'],
    ['the packages do not install', { transport: b.serve(newer), runUv: async (f: string, args: string[], o: any) => (args[0] === 'pip' ? { code: 1, stdout: '' } : b.base.runUv(f, args, o)) }, 'wheels'],
    ['the disk is full', { free: () => 0 }, 'not enough free disk space on the home drive'],
  ];
  for (const [what, over, why] of failures) {
    assert.deepEqual(await b.add({ pins, ...over }), { lines: [`french failed ${why}`], code: 1 }, what);
    assert.deepEqual([b.state(), b.folders(), b.english()], ['ok', ['french'], 'as it was'], what);
  }
  b.asked.length = 0;
  assert.equal((await b.add({ pins, transport: b.serve(newer) })).code, 0);
  assert.equal(b.asked.length, 1, 'only the model that changed is fetched');
  assert.deepEqual([b.state(pins), frenchVoices(b.home, pins), b.folders()], ['ok', ['one', 'two'], ['french']]);

  // Cut off between the two renames: the old one comes back.
  renameSync(frenchDir(b.home), join(runtimeDir(b.home), 'french.old'));
  assert.equal(b.state(pins), 'ok');
  assert.deepEqual(b.folders(), ['french']);

  // Cut off after them: the old one goes at the next add.
  mkdirSync(join(runtimeDir(b.home), 'french.old'));
  assert.equal((await b.add({ pins })).code, 0);
  assert.deepEqual(b.folders(), ['french']);

  // Damage of the same size is seen by verify, and an add repairs it.
  writeFileSync(join(frenchDir(b.home), 'model', 'model.safetensors'), 'B MODEL');
  assert.equal(verifyFrench(b.home)?.code, 1);
  assert.equal((await runSetup(['runtime', 'verify'], b.base)).lines.at(-1), LINES.frenchDue, 'verify names the command that repairs it');
  assert.equal((await b.add({ pins, transport: b.serve(newer) })).code, 0);
  assert.equal(verifyFrench(b.home)?.code, 0);
  writeFileSync(join(b.lockDir, 'lock.txt'), 'wheel==2\n');
  assert.equal(b.state(pins), 'outdated', 'a new lock is a new layer');
  rmSync(join(frenchDir(b.home), 'py'), { recursive: true });
  assert.equal(b.state(pins), 'damaged');
});

test('French is refused where it cannot run, while voice is on, and through a link', async t => {
  const b = bench(t);
  const intel = planFrench({ ...b.base, platform: 'darwin', arch: 'x64', uv: UV, pins: FRENCH_PINS });
  assert.equal(intel.ok, false);
  assert.match(intel.lines[0], /^french unavailable .*Intel Macs$/);
  assert.equal(planFrench({ ...b.base, platform: 'darwin', arch: 'arm64', release: '22.0.0', uv: UV, pins: FRENCH_PINS }).ok, false, 'macOS 13');

  const setup = (act: string, on: boolean) => runSetup(['runtime', act, 'french'], { ...b.base, pins: undefined, frenchPins: PINS, isVoiceOn: async () => on });
  // Here the listener is asked for real, on its own channel.
  const token = 'a'.repeat(64);
  const listener = createServer(socket => void socket.once('data', d => socket.end(String(d).trim() === `ping ${token}` ? 'alive\n' : '')));
  await new Promise<void>(up => listener.listen(0, '127.0.0.1', up));
  t.after(() => void listener.close());
  writeWhole(join(runDir(b.home), 'listen.json'), JSON.stringify({ port: (listener.address() as AddressInfo).port, token }));
  assert.deepEqual((await runSetup(['runtime', 'add', 'french'], { ...b.base, pins: undefined, frenchPins: PINS })).lines, [LINES.voiceOn]);
  assert.deepEqual((await setup('remove', true)).lines, [LINES.voiceOn]);
  assert.deepEqual((await setup('remove', false)).lines, [LINES.frenchAbsent]);
  assert.deepEqual((await setup('add', false)).lines, [LINES.runtime], 'English comes first');

  const elsewhere = join(b.lockDir, 'elsewhere');
  mkdirSync(elsewhere);
  writeFileSync(join(elsewhere, 'mine.txt'), 'mine');
  symlinkSync(elsewhere, frenchDir(b.home), 'junction');
  assert.equal((await b.add()).code, 1);
  assert.deepEqual((await setup('remove', false)).lines, [LINES.frenchStays]);
  assert.ok(existsSync(join(elsewhere, 'mine.txt')));
  assert.equal(b.asked.length, 0);
});

test('an install fetches nothing for French, and says when it is due; an add takes either hearing model', async t => {
  const b = bench(t);
  await b.add();
  const parts = ['hearing', 'detector', 'turn', 'phonon'];
  const english = {
    ARCHIVES: [{ name: 'addon', platform: KEY, dest: 'node_modules/a', size: 1, files: [['a.js', 1, sha256('a')]] }],
    FILES: parts.map(part => ({ part, src: 'hf', base: '/', dest: `${part}/`, files: [['f', 1, sha256('f')]] })),
    LOCKS: { [KEY]: 'lock.txt' },
  };
  for (const [folder, name, text] of [['node_modules/a', 'a.js', 'a'], ...parts.map(p => [p, 'f', 'f'])]) {
    mkdirSync(join(runtimeDir(b.home), folder), { recursive: true });
    writeFileSync(join(runtimeDir(b.home), folder, name), text);
  }
  const install = (frenchPins: Pins) => runSetup(['runtime', 'install'], { ...b.base, pins: english, frenchPins, runUv: async (f: string, args: string[], o: any) => (args[0] === 'cache' ? { code: 1, stdout: '' } : b.base.runUv(f, args, { ...o, env: { UV_CACHE_DIR: join(b.lockDir, 'cache'), ...o.env } })) });
  b.asked.length = 0;
  const due = await install(pinsOf({ ...TEXTS, model: 'b model' }));
  assert.deepEqual([due.lines.at(-1), due.code, b.state()], [LINES.frenchDue, 0, 'ok']);
  await runSetup(['runtime', 'remove', 'french'], { ...b.base, isVoiceOn: async () => false });
  const without = await install(PINS);
  assert.deepEqual([without.lines.filter((l: string) => l.includes('french')), without.code, b.folders(), b.asked], [[], 0, [], []]);

  // The hearing on disk is Cohere's alone, and no choice is kept yet: that is an English runtime too.
  const cohere = { ...english, FILES: [{ part: 'hearing', model: 'cohere', src: 'hf', base: '/', dest: 'hearing/', files: english.FILES[0].files }, { ...english.FILES[0], model: 'parakeet', dest: 'parakeet/' }, ...english.FILES.slice(1)] };
  const added = await runSetup(['runtime', 'add', 'french'], { ...b.base, pins: cohere, frenchPins: PINS, isVoiceOn: async () => false });
  assert.deepEqual([added.lines.at(-1), added.code], ['french ok', 0]);
});

test('the weekly look names a pinned file that is gone or changed, French ones included', async () => {
  const files = wanted();
  assert.deepEqual(files.filter(f => f.what.startsWith('french voices/')).map(f => f.what), FRENCH_VOICES.map(v => `french voices/${v.id}.safetensors`));
  assert.equal(files.filter(f => f.url.startsWith('https://download-r2.pytorch.org/')).length, 2, 'PyTorch for the two Linux systems');
  const gone = files.find(f => f.what.startsWith('lock-french-linux-x64'))!;
  const grown = files.find(f => f.what === 'french model/tokenizer.json')!;
  const bad = await missing(files, async url => ({ status: url === gone.url ? 404 : 200, size: (files.find(f => f.url === url)!.size ?? 0) + (url === grown.url ? 1 : 0) }), async () => {});
  assert.deepEqual(bad, [`${grown.what} is ${grown.size! + 1} bytes, pinned at ${grown.size}`, `${gone.what} answers 404`].sort());
});

const python = ['python3', 'python'].find(p => spawnSync(p, ['-I', '-c', 'import sys; sys.exit(sys.version_info < (3, 10))'], { timeout: 60_000 }).status === 0);
// Holds incantation C155.
test("the worker's cuts of a long line", { skip: python ? false : 'no python 3.10 or newer' }, () => {
  const at = (p: string) => join(import.meta.dirname, '..', p);
  const r = spawnSync(python!, ['-I', at('tests/incantation-french-worker.py'), at('skills/incantation/scripts/engines/french-worker.py')], { encoding: 'utf8', timeout: 60_000 });
  assert.equal(r.status, 0, r.stderr);
});

/** The engine over a bench's French, with a stand-in for its worker: `answer` gives its reply to a request, or null for none. */
function engineOf(b: ReturnType<typeof bench>, { answer = () => ({ ok: true }), isReady = true, pins = PINS, ms = {} }: { answer?: (asked: any) => object | null; isReady?: boolean; pins?: Pins; ms?: object } = {}) {
  const calls: { file: string; args: string[]; opts: any }[] = [];
  const ended: number[] = [];
  const children: any[] = [];
  const spawn = (file: string, args: string[], opts: any) => {
    calls.push({ file, args, opts });
    const child: any = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), exitCode: null, kill: () => ended.push(1) });
    children.push(child);
    child.stdin.on('data', (d: Buffer) => {
      const reply = answer(JSON.parse(d.toString('utf8')));
      if (reply) child.stdout.write(`${JSON.stringify(reply)}\n`);
    });
    if (isReady) setImmediate(() => child.stdout.write('{"ready":true}\n'));
    return child;
  };
  const engine = makeEngine({ profile: 'everly', hearing: 'cohere', home: b.home, platform, arch, spawn, frenchOf: { pins, lockDir: b.lockDir }, frenchMs: ms } as object);
  return { engine, calls, children, ended, french: () => engine.french() as any };
}

// Holds incantation C158.
test('the engine speaks French from its own folder, in the picked voice, and in the first one when the pick is not there', async t => {
  const b = bench(t);
  assert.equal(engineOf(b).french(), null, 'none on disk');
  await b.add();
  await fetchFrenchVoice({ home: b.home, id: 'two', pins: PINS, transport: b.serve(TEXTS) } as any);
  const voiceOf = (picked: string) => (writeWhole(frenchVoicePath(b.home), picked), engineOf(b).french().voice);
  assert.deepEqual(['two\n', 'three', '../one', ''].map(voiceOf), ['two', 'one', 'one', 'one']);

  const asked: any[] = [];
  const e = engineOf(b, { answer: r => (asked.push(r), 'which' in r ? { ok: true, lang: 'fr' } : { ok: true, rate: 24_000, pcm: Buffer.alloc(8).toString('base64'), ms: 5 }) });
  assert.equal(e.calls.length, 0, 'nothing starts before `load`');
  assert.equal(await e.french().load(), true);
  assert.deepEqual(e.calls.map(c => [c.file.startsWith(frenchDir(b.home)), c.args[0], c.args.slice(2), c.opts.shell]), [[true, '-I', [frenchDir(b.home), 'one'], false]]);
  assert.equal(await e.french().which('Bonjour à tous'), 'fr');
  const wav = await e.french().say('Bonjour — à tous.', 'two');
  assert.deepEqual([wav.toString('latin1', 0, 4), wav.readUInt32LE(24), wav.length], ['RIFF', 24_000, 52]);
  assert.deepEqual(asked, [{ which: 'Bonjour à tous' }, { text: 'Bonjour, à tous.', voice: 'two' }]);
  const parakeet = makeEngine({ profile: 'everly', home: b.home, platform, arch, frenchOf: { pins: PINS, lockDir: b.lockDir } } as object);
  assert.equal(parakeet.french(), null, 'the other model hears English alone');
});

// Holds incantation C157.
test('French of an older release speaks, a damaged one does not, and a worker that does not answer in time is ended', async t => {
  const b = bench(t);
  await b.add();
  const newer = pinsOf({ ...TEXTS, model: 'a newer model' });
  assert.equal(b.state(newer), 'outdated');
  assert.equal(engineOf(b, { pins: newer }).french().isWhole, true);
  // A line that fails ends nothing.
  const failing = engineOf(b, { answer: () => ({ ok: false }) });
  await failing.french().load();
  assert.equal(await failing.french().say('Bonjour.'), null);
  assert.equal(failing.french().isOver(), false);
  for (const o of [{ isReady: false, ms: { load: 20 } }, { answer: () => null, ms: { ask: 20 } }]) {
    const e = engineOf(b, o);
    assert.equal(await e.french().load(), !('isReady' in o));
    if (!('isReady' in o)) assert.equal(await e.french().say('Bonjour.'), null);
    assert.deepEqual([e.french().isOver(), e.ended.length], [true, 1]);
  }
  const crashed = engineOf(b);
  await crashed.french().load();
  crashed.children[0].emit('exit', 1);
  assert.deepEqual([await crashed.french().say('Bonjour.'), crashed.french().isOver()], [null, true]);
  writeFileSync(join(frenchDir(b.home), 'model', 'model.safetensors'), 'cut');
  assert.equal(engineOf(b).french().isWhole, false);
  writeWhole(join(frenchDir(b.home), 'parts.json'), '{"stamp":"","files":[null]}');
  assert.equal(engineOf(b).french().isWhole, false, 'and a list that nobody can read stops nothing');
});
