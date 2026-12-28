// The languages beside English in the voice runtime (GRIM-823): their installer, against a fake
// transport and a fake uv in a home of its own, and how their worker cuts a long line. The real packages, models and voices
// run in CI, through tests/incantation-pocket-live.mts.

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
import { ensureState, runDir, pickedVoicePath, settingsPath, writeWhole } from '../skills/incantation/scripts/lib.mjs';
import { FRENCH } from '../skills/incantation/scripts/languages/french.mjs';
import { POCKET_PINS } from '../skills/incantation/scripts/runtime/pocket-pins.mjs';
import { addLanguage, fetchVoice, holdLanguages, languageState, planLanguage, pocketDir, removeLanguage, verifyLanguage, voicesHere } from '../skills/incantation/scripts/runtime/pocket.mjs';
import { runtimeDir } from '../skills/incantation/scripts/runtime/install.mjs';
import { LINES, languageLines, runSetup } from '../skills/incantation/scripts/setup.mjs';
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

type Pins = typeof POCKET_PINS;
type Language = typeof FRENCH;
const file = (rel: string, text: string) => [rel, `/${rel}@${sha256(text).slice(0, 6)}`, text.length, sha256(text)];
const languageOf = (texts: { model: string; one: string; two: string }, more: object = {}) => ({
  ...FRENCH, id: 'french', voicesAt: '/voices', model: [file('model/model.safetensors', texts.model)],
  voices: [['one', texts.one], ['two', texts.two]].map(([id, text], i) => ({ id, name: id, pitch: 100 + i, size: text.length, sha256: sha256(text) })),
  ...more,
}) as unknown as Language;
const TEXTS = { model: 'a model', one: 'voice one', two: 'voice two' };
const LANGUAGE = languageOf(TEXTS);
const OTHER = languageOf(TEXTS, { id: 'other', code: 'xx', name: 'Other' });
const PINS = {
  LOCKS: { [KEY]: { file: 'lock.txt', download: 5_000_000, disk: 9_000_000, hosts: ['wheels.example'] } },
  HOSTS: ['packages.example'],
  MODEL_HOSTS: ['models.example'],
  GAPS: {},
} as unknown as Pins;
const LINE = languageLines(LANGUAGE);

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
    const [, voice] = /^\/voices\/(\w+)\.safetensors$/.exec(url.pathname) ?? [];
    const text = voice ? texts[voice] : Object.values(texts).find(x => url.pathname.endsWith(sha256(x).slice(0, 6)));
    return { status: text ? 200 : 404, headers: {}, body: (async function* () { if (text) yield Buffer.from(text); })() };
  };
  const runUv = async (_: string, args: string[], { env }: any) => {
    uv.push({ args, env });
    const py = args[0] === 'venv' ? join(args.find(a => /[\\/](env|py)$/.test(a))!, win ? 'Scripts' : 'bin') : join(args[args.indexOf('--python') + 1], '..', '..', 'lib');
    mkdirSync(py, { recursive: true });
    writeFileSync(join(py, args[0] === 'venv' ? (win ? 'python.exe' : 'python') : 'torch.py'), 'x');
    mkdirSync(env.UV_CACHE_DIR, { recursive: true });
    writeFileSync(join(env.UV_CACHE_DIR, 'wheel'), 'x');
    return { code: 0, stdout: '' };
  };
  const base = { home, platform, arch, language: LANGUAGE, pins: PINS, lockDir, release: '99.0.0', pathValue: BIN, startDir: join(tmpdir(), 'elsewhere'), fs, env: { UV_INDEX_URL: 'https://elsewhere.example' }, free: () => Infinity, runUv, transport: serve(TEXTS) };
  const state = (language = LANGUAGE) => languageState(home, KEY, language, { pins: PINS, lockDir });
  const english = () => readFileSync(join(runtimeDir(home), 'py', 'english'), 'utf8');
  const folders = () => (existsSync(pocketDir(home)) ? readdirSync(pocketDir(home)).sort() : []);
  return { home, lockDir, asked, uv, serve, base, state, folders, english, add: (over = {}) => addLanguage({ ...base, ...over }) };
}

// Holds incantation C154.
test('a language is added whole in its own folder, one more voice is fetched alone, and remove takes only it', async t => {
  const b = bench(t);
  assert.equal(b.state(), 'absent');
  const plan = planLanguage({ ...b.base, uv: UV });
  assert.ok(plan.ok);
  assert.ok(plan.lines.includes('hosts models.example packages.example wheels.example'), 'the plan names every host');
  assert.equal(plan.download, 5_000_000 + TEXTS.model.length + TEXTS.one.length);
  assert.deepEqual(await b.add(), { lines: ['french ok'], code: 0 });
  assert.equal(b.state(), 'ok');
  assert.deepEqual(voicesHere(b.home, LANGUAGE), ['one'], 'the default voice alone comes with it');
  assert.ok(b.uv.every(c => c.env.UV_CACHE_DIR.startsWith(join(pocketDir(b.home), 'py.next')) && !('UV_INDEX_URL' in c.env)));
  assert.deepEqual([b.folders(), readdirSync(join(pocketDir(b.home), 'py')).sort()], [['french', 'py'], ['env', 'parts.json']], "uv's cache is gone");

  b.asked.length = 0;
  const voice = (id: string, over = {}) => fetchVoice({ home: b.home, language: LANGUAGE, id, transport: b.serve(TEXTS), ...over });
  assert.equal(await voice('three'), false, 'a voice that is not listed is never asked for');
  assert.equal(b.asked.length, 0);
  assert.equal(await voice('two', { transport: b.serve({}) }), false);
  assert.equal(await voice('two', { transport: sends('voice 2wo') }), false, 'other bytes of the same size');
  assert.deepEqual(voicesHere(b.home, LANGUAGE), ['one']);
  assert.deepEqual(await Promise.all([voice('two'), voice('two')]), [true, true], 'asked for twice at once');
  assert.deepEqual(voicesHere(b.home, LANGUAGE), ['one', 'two']);
  assert.deepEqual(verifyLanguage(b.home, LANGUAGE), { line: 'french ok', code: 0 });

  const removed = await runSetup(['runtime', 'remove', 'french'], { ...b.base, isVoiceOn: async () => false });
  assert.deepEqual([removed.lines, removed.code, b.folders()], [['french removed'], 0, []]);
  assert.equal(b.english(), 'as it was');
});

// Holds incantation C154.
test('a second language brings no package, each is removed alone, and the Python layer goes with the last', async t => {
  const b = bench(t);
  await b.add();
  const uvRuns = b.uv.length;
  const plan = planLanguage({ ...b.base, language: OTHER, uv: null });
  assert.deepEqual([plan.ok, plan.download, plan.lines.at(-1)], [true, TEXTS.model.length + TEXTS.one.length, 'hosts models.example']);
  assert.deepEqual(await b.add({ language: OTHER }), { lines: ['other ok'], code: 0 });
  assert.deepEqual([b.uv.length, b.folders(), b.state(), b.state(OTHER)], [uvRuns, ['french', 'other', 'py'], 'ok', 'ok']);
  // A new layer is built once, for both, and fetches no model again.
  writeFileSync(join(b.lockDir, 'lock.txt'), 'wheel==2\n');
  assert.deepEqual([b.state(), b.state(OTHER)], ['outdated', 'outdated']);
  b.asked.length = 0;
  assert.equal((await b.add()).code, 0);
  assert.deepEqual([b.state(), b.state(OTHER), b.asked], ['ok', 'ok', []]);
  // One that fails takes nothing of the other's.
  writeFileSync(join(pocketDir(b.home), 'other', 'model', 'model.safetensors'), 'cut');
  assert.equal((await b.add({ language: OTHER, transport: b.serve({}) })).code, 1);
  assert.deepEqual([b.state(), b.state(OTHER)], ['ok', 'damaged']);
  assert.equal(removeLanguage(b.home, LANGUAGE), 'ok');
  assert.deepEqual(b.folders(), ['other', 'py']);
  assert.equal(removeLanguage(b.home, LANGUAGE), 'absent');
  // An update cut off between its two renames left the other one as `.old` alone: it is still a language.
  await b.add();
  await b.add({ language: OTHER });
  renameSync(join(pocketDir(b.home), 'other'), join(pocketDir(b.home), 'other.old'));
  assert.equal(removeLanguage(b.home, LANGUAGE), 'ok');
  assert.equal(b.state(OTHER), 'ok');
  assert.equal(removeLanguage(b.home, OTHER), 'ok');
  assert.ok(!existsSync(pocketDir(b.home)));
});

test('an update that fails leaves the language that was there, and one that passes keeps the voices already fetched', async t => {
  const b = bench(t);
  await b.add();
  await fetchVoice({ home: b.home, language: LANGUAGE, id: 'two', transport: b.serve(TEXTS) });
  const texts = { ...TEXTS, model: 'b model' };
  const newer = languageOf(texts);
  assert.equal(b.state(newer), 'outdated');
  assert.equal(b.state(languageOf({ ...TEXTS, one: 'voice 1ne' })), 'outdated', 'a voice pinned anew');
  assert.equal(b.state({ ...LANGUAGE, voices: [{ ...LANGUAGE.voices[0], id: 'zero' }, ...LANGUAGE.voices] }), 'outdated', 'a new default voice');
  const newLock = mkdtempSync(join(tmpdir(), 'incantation-locks-'));
  t.after(() => rmSync(newLock, { recursive: true, force: true }));
  writeFileSync(join(newLock, 'lock.txt'), 'wheel==3\n');
  const failures: [string, object, string][] = [
    ['the model is gone', { transport: b.serve({}) }, 'model/model.safetensors: status 404'],
    ['other bytes of the same size', { transport: sends('c model') }, 'model/model.safetensors: sha256'],
    ['the packages do not install', { lockDir: newLock, transport: b.serve(texts), runUv: async (f: string, args: string[], o: any) => (args[0] === 'pip' ? { code: 1, stdout: '' } : b.base.runUv(f, args, o)) }, 'wheels'],
    ['the disk is full', { free: () => 0 }, 'not enough free disk space on the home drive'],
  ];
  for (const [what, over, why] of failures) {
    assert.deepEqual(await b.add({ language: newer, ...over }), { lines: [`french failed ${why}`], code: 1 }, what);
    assert.deepEqual([b.state(), b.folders(), b.english()], ['ok', ['french', 'py'], 'as it was'], what);
  }
  assert.deepEqual((await b.add({ language: newer, transport: b.serve(texts), isVoiceOn: async () => true })).lines, ['french failed voice was started meanwhile']);
  assert.equal(b.state(), 'ok');
  // The layer has taken its place, and then the model's folder can't be renamed: both are the old ones again.
  const blocks = async (f: string, args: string[], o: any) => {
    mkdirSync(join(pocketDir(b.home), 'french.old', 'in the way'), { recursive: true });
    return b.base.runUv(f, args, o);
  };
  assert.deepEqual(await b.add({ language: newer, lockDir: newLock, transport: b.serve(texts), runUv: blocks }), { lines: ['french failed a folder could not be written, or a file in it is in use'], code: 1 });
  assert.deepEqual([b.state(), b.folders()], ['ok', ['french', 'french.old', 'py']]);
  b.asked.length = 0;
  assert.equal((await b.add({ language: newer, transport: b.serve(texts) })).code, 0);
  assert.equal(b.asked.length, 1, 'only the model that changed is fetched');
  assert.deepEqual([b.state(newer), voicesHere(b.home, newer), b.folders()], ['ok', ['one', 'two'], ['french', 'py']]);

  // Cut off between the two renames: the old one comes back.
  renameSync(join(pocketDir(b.home), 'french'), join(pocketDir(b.home), 'french.old'));
  assert.equal(b.state(newer), 'ok');
  assert.deepEqual(b.folders(), ['french', 'py']);

  // Cut off after them: the old one goes at the next add.
  mkdirSync(join(pocketDir(b.home), 'french.old'));
  assert.equal((await b.add({ language: newer })).code, 0);
  assert.deepEqual(b.folders(), ['french', 'py']);

  // Damage of the same size is seen by verify, and an add repairs it.
  writeFileSync(join(pocketDir(b.home), 'french', 'model', 'model.safetensors'), 'B MODEL');
  assert.equal(verifyLanguage(b.home, LANGUAGE)?.code, 1);
  assert.equal((await runSetup(['runtime', 'verify'], b.base)).lines.at(-1), LINE.due, 'verify names the command that repairs it');
  assert.equal((await b.add({ language: newer, transport: b.serve(texts) })).code, 0);
  assert.equal(verifyLanguage(b.home, LANGUAGE)?.code, 0);
  writeFileSync(join(b.lockDir, 'lock.txt'), 'wheel==2\n');
  assert.equal(b.state(newer), 'outdated', 'a new lock is a new layer');
  rmSync(join(pocketDir(b.home), 'py', 'env'), { recursive: true });
  assert.equal(b.state(newer), 'damaged');
});

test('a language is refused where it cannot run, while voice is on, and through a link', async t => {
  const b = bench(t);
  const intel = planLanguage({ ...b.base, platform: 'darwin', arch: 'x64', uv: UV, pins: POCKET_PINS });
  assert.equal(intel.ok, false);
  assert.match(intel.lines[0], /^french unavailable .*Intel Macs$/);
  assert.equal(planLanguage({ ...b.base, platform: 'darwin', arch: 'arm64', release: '22.0.0', uv: UV, pins: POCKET_PINS }).ok, false, 'macOS 13');

  const setup = (act: string, on: boolean) => runSetup(['runtime', act, 'french'], { ...b.base, pins: undefined, pocketPins: PINS, isVoiceOn: async () => on });
  // Here the listener is asked for real, on its own channel.
  const token = 'a'.repeat(64);
  const listener = createServer(socket => void socket.once('data', d => socket.end(String(d).trim() === `ping ${token}` ? 'alive\n' : '')));
  await new Promise<void>(up => listener.listen(0, '127.0.0.1', up));
  t.after(() => void listener.close());
  writeWhole(join(runDir(b.home), 'listen.json'), JSON.stringify({ port: (listener.address() as AddressInfo).port, token }));
  assert.deepEqual((await runSetup(['runtime', 'add', 'french'], { ...b.base, pins: undefined, pocketPins: PINS })).lines, [LINE.voiceOn]);
  assert.deepEqual((await setup('remove', true)).lines, [LINE.voiceOn]);
  assert.deepEqual((await setup('remove', false)).lines, [LINE.absent]);
  const letGo = holdLanguages(b.home)!;
  assert.deepEqual([(await setup('add', false)).lines, (await setup('remove', false)).lines], [[LINE.busy], [LINE.busy]], 'one at a time');
  letGo();
  const ended = spawnSync(process.execPath, ['-e', ''], { timeout: 60_000 }).pid;
  writeFileSync(join(runtimeDir(b.home), '..', 'languages.lock'), String(ended));
  assert.deepEqual((await setup('add', false)).lines, [LINES.runtime], 'English comes first');

  const elsewhere = join(b.lockDir, 'elsewhere');
  mkdirSync(elsewhere);
  writeFileSync(join(elsewhere, 'mine.txt'), 'mine');
  mkdirSync(pocketDir(b.home));
  symlinkSync(elsewhere, join(pocketDir(b.home), 'french'), 'junction');
  assert.equal((await b.add()).code, 1);
  assert.deepEqual((await setup('remove', false)).lines, [LINE.stays]);
  assert.ok(existsSync(join(elsewhere, 'mine.txt')));
  assert.equal(b.asked.length, 0);
});

test('an install fetches nothing for a language, and says when it is due; an add takes either hearing model', async t => {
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
  const install = (language: Language) => runSetup(['runtime', 'install'], { ...b.base, pins: english, pocketPins: PINS, languages: [language], runUv: async (f: string, args: string[], o: any) => (args[0] === 'cache' ? { code: 1, stdout: '' } : b.base.runUv(f, args, { ...o, env: { UV_CACHE_DIR: join(b.lockDir, 'cache'), ...o.env } })) });
  b.asked.length = 0;
  const due = await install(languageOf({ ...TEXTS, model: 'b model' }));
  assert.deepEqual([due.lines.at(-1), due.code, b.state()], [LINE.due, 0, 'ok']);
  await runSetup(['runtime', 'remove', 'french'], { ...b.base, isVoiceOn: async () => false });
  const without = await install(LANGUAGE);
  assert.deepEqual([without.lines.filter((l: string) => l.includes('french')), without.code, b.folders(), b.asked], [[], 0, [], []]);

  // The hearing on disk is Cohere's alone, and no choice is kept yet: that is an English runtime too.
  const cohere = { ...english, FILES: [{ part: 'hearing', model: 'cohere', src: 'hf', base: '/', dest: 'hearing/', files: english.FILES[0].files }, { ...english.FILES[0], model: 'parakeet', dest: 'parakeet/' }, ...english.FILES.slice(1)] };
  const added = await runSetup(['runtime', 'add', 'french'], { ...b.base, pins: cohere, pocketPins: PINS, languages: [LANGUAGE], isVoiceOn: async () => false });
  assert.deepEqual([added.lines.at(-1), added.code], ['french ok', 0]);

  // `held`: the voice server that runs an add ends, while a file comes in or while uv runs. The add ends too, and nothing of it stays.
  const texts = { ...TEXTS, model: 'b model' };
  const newLock = mkdtempSync(join(tmpdir(), 'incantation-locks-'));
  t.after(() => rmSync(newLock, { recursive: true, force: true }));
  writeFileSync(join(newLock, 'lock.txt'), 'wheel==3\n');
  let ends!: () => void;
  const stops: Record<string, object> = {
    'a download': { transport: async () => (setImmediate(ends), { status: 200, headers: {}, body: new PassThrough().on('error', () => {}) }) }, // never sends a byte
    uv: { transport: b.serve(texts), runUv: (_: string, __: string[], { signal }: any) => new Promise(res => (signal.addEventListener('abort', () => res({ code: 1, stdout: '' })), setImmediate(ends))) },
  };
  for (const [what, over] of Object.entries(stops)) {
    const stopped = await runSetup(['runtime', 'add', 'french', 'held'], { ...b.base, pins: cohere, pocketPins: PINS, languages: [languageOf(texts)], lockDir: newLock, isVoiceOn: async () => false, stdinEnded: () => new Promise<void>(res => (ends = res)), ...over } as any);
    assert.deepEqual([stopped.lines.at(-2), stopped.code], ['french failed it was stopped', 1], what);
    assert.deepEqual([b.state(), b.folders()], ['ok', ['french', 'py']], what);
  }
});

test('the weekly look names a pinned file that is gone or changed, the added languages\' included', async () => {
  const files = wanted();
  assert.deepEqual(files.filter(f => f.what.startsWith('french voices/')).map(f => f.what), FRENCH.voices.map(v => `french voices/${v.id}.safetensors`));
  assert.ok(files.some(f => f.what === 'english model/model.safetensors'));
  assert.equal(files.filter(f => f.url.startsWith('https://download-r2.pytorch.org/')).length, 2, 'PyTorch for the two Linux systems');
  const gone = files.find(f => f.what.startsWith('lock-pocket-linux-x64'))!;
  const grown = files.find(f => f.what === 'french model/tokenizer.json')!;
  const bad = await missing(files, async url => ({ status: url === gone.url ? 404 : 200, size: (files.find(f => f.url === url)!.size ?? 0) + (url === grown.url ? 1 : 0) }), async () => {});
  assert.deepEqual(bad, [`${grown.what} is ${grown.size! + 1} bytes, pinned at ${grown.size}`, `${gone.what} answers 404`].sort());
});

const python = ['python3', 'python'].find(p => spawnSync(p, ['-I', '-c', 'import sys; sys.exit(sys.version_info < (3, 10))'], { timeout: 60_000 }).status === 0);
// Holds incantation C155.
test("the worker's cuts of a long line, and the languages it keeps", { skip: python ? false : 'no python 3.10 or newer' }, () => {
  const at = (p: string) => join(import.meta.dirname, '..', p);
  const r = spawnSync(python!, ['-I', at('tests/incantation-pocket-worker.py'), at('skills/incantation/scripts/engines/pocket-worker.py')], { encoding: 'utf8', timeout: 60_000 });
  assert.equal(r.status, 0, r.stderr);
});

/** The engine over a bench's languages, with a stand-in for its worker: `answer` gives its reply to a request, or null for none. */
function engineOf(b: ReturnType<typeof bench>, { answer = () => ({ ok: true }), isReady = true, languages = [LANGUAGE], hearing = 'cohere', ttsOnly = false }: { hearing?: string; ttsOnly?: boolean;  answer?: (asked: any) => object | null; isReady?: boolean; languages?: Language[] } = {}) {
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
  const engine = makeEngine({ profile: 'everly', hearing, ttsOnly, home: b.home, platform, arch, spawn, load: () => ({ OfflineRecognizer: class {} }), pocketOf: { languages, pins: PINS, lockDir: b.lockDir } } as object);
  return { engine, calls, children, ended, pocket: () => engine.pocket() as any };
}

// Holds incantation C158.
test('the engine speaks a language from its own folder, in the picked voice, and in the first one when the pick is not there', async t => {
  const b = bench(t);
  assert.equal(engineOf(b).pocket(), null, 'none on disk');
  await b.add();
  await fetchVoice({ home: b.home, language: LANGUAGE, id: 'two', transport: b.serve(TEXTS) });
  const voiceOf = (picked: string) => (writeWhole(pickedVoicePath(b.home, 'fr'), picked), engineOf(b).pocket().languages[0].voice);
  assert.deepEqual(['two\n', 'three', '../one', ''].map(voiceOf), ['two', 'one', 'one', 'one']);

  const asked: any[] = [];
  const e = engineOf(b, { answer: r => (asked.push(r), 'which' in r ? { ok: true, lang: 'fr' } : { ok: true, rate: 24_000, pcm: Buffer.alloc(8).toString('base64'), ms: 5 }) });
  assert.equal(e.calls.length, 0, 'nothing starts before `load`');
  assert.equal(await e.pocket().load('fr'), true);
  assert.deepEqual(e.calls.map(c => [c.file.startsWith(join(pocketDir(b.home), 'py')), c.args[0], c.args.slice(2), c.opts.shell]), [[true, '-I', [pocketDir(b.home), JSON.stringify([{ id: 'french', code: 'fr', voice: 'one' }])], false]]);
  assert.equal(await e.pocket().which('Bonjour à tous'), 'fr');
  const wav = await e.pocket().say('Bonjour — à tous.', 'fr', 'two');
  assert.deepEqual([wav.toString('latin1', 0, 4), wav.readUInt32LE(24), wav.length], ['RIFF', 24_000, 52]);
  assert.deepEqual(asked, [{ load: 'fr' }, { which: 'Bonjour à tous' }, { text: 'Bonjour, à tous.', lang: 'fr', voice: 'two' }]);
  // Two languages, one worker: each with its own pick, and one that does not load takes nothing of the other's.
  await b.add({ language: OTHER });
  await fetchVoice({ home: b.home, language: OTHER, id: 'two', transport: b.serve(TEXTS) });
  writeWhole(pickedVoicePath(b.home, 'xx'), 'two');
  asked.length = 0;
  const two = engineOf(b, { languages: [LANGUAGE, OTHER], answer: r => (asked.push(r), { ok: r.load !== 'fr', rate: 24_000, pcm: 'AAAA' }) });
  assert.deepEqual([await two.pocket().load('xx'), await two.pocket().load('fr'), two.pocket().isOver()], [true, false, false]);
  assert.ok(await two.pocket().say('Bonjour.', 'xx'));
  assert.deepEqual([asked.at(-1), two.calls.length], [{ text: 'Bonjour.', lang: 'xx', voice: 'two' }, 1]);
  assert.deepEqual(JSON.parse(two.calls[0].args.at(-1)!), [{ id: 'french', code: 'fr', voice: 'one' }, { id: 'other', code: 'xx', voice: 'two' }]);
  writeFileSync(join(pocketDir(b.home), 'french', 'model', 'model.safetensors'), 'cut');
  const one = engineOf(b, { languages: [LANGUAGE, OTHER] });
  await one.pocket().load('xx');
  assert.deepEqual(JSON.parse(one.calls[0].args.at(-1)!).map((l: any) => l.code), ['xx'], 'the worker is never given a damaged one');

  const parakeet = makeEngine({ profile: 'everly', home: b.home, platform, arch, pocketOf: { languages: [LANGUAGE], pins: PINS, lockDir: b.lockDir } } as object);
  assert.equal(parakeet.pocket(), null, 'the other model hears English alone');
});

// Holds incantation C163.
test("Pocket TTS's English speaks in the room's own voice only when it is picked and has loaded, else Phonon does", async t => {
  const b = bench(t);
  const own = { ...LANGUAGE, id: 'english', code: 'en' } as unknown as Language;
  await b.add({ language: own });
  const asked: any[] = [];
  const pcm = Buffer.alloc(8).toString('base64');
  let isSpeaking = true;
  let loadsWell = true;
  const engineWith = (hearing: string) => engineOf(b, { languages: [own, LANGUAGE], hearing, answer: r => (asked.push(r), 'load' in r ? { ok: loadsWell } : r.lang === 'en' && !isSpeaking ? { ok: false } : { ok: true, rate: r.lang ? 24_000 : 48_000, pcm }) });
  const spokenBy = async (e: ReturnType<typeof engineOf>, other?: string) => ({ 24_000: 'pocket', 48_000: 'phonon' })[(await e.engine.synthesize('The build is done.', other))!.readUInt32LE(24) as 24_000 | 48_000];
  const unpicked = engineWith('parakeet');
  assert.deepEqual([await unpicked.engine.loadEnglish(), await spokenBy(unpicked), unpicked.calls.length], [false, 'phonon', 1], 'installed alone, it starts nothing');
  // The setup page's Play comes before any pick.
  const page = engineOf(b, { languages: [own], ttsOnly: true, answer: () => ({ ok: true, rate: 24_000, pcm }) });
  assert.deepEqual([page.pocket().languages.map((l: any) => l.code), await page.pocket().load('en')], [['en'], true]);
  assert.ok(await page.pocket().say('Hi.', 'en', 'one'));

  writeWhole(pickedVoicePath(b.home, 'en'), 'one');
  for (const hearing of ['parakeet', 'cohere']) {
    asked.length = 0;
    isSpeaking = true;
    const e = engineWith(hearing);
    assert.equal(e.pocket(), null, 'it is no language beside English');
    assert.equal(e.engine.ownPitch(), 100);
    assert.equal(await spokenBy(e), 'phonon', 'until it has loaded');
    const isLoaded = e.engine.loadEnglish();
    assert.equal(await Promise.race([spokenBy(e), isLoaded.then(() => 'loaded first')]), 'phonon', 'a line does not wait for the load');
    assert.equal(e.engine.ownVoice(), undefined);
    assert.equal(await isLoaded, true);
    assert.equal(e.engine.ownVoice(), 'one');
    assert.equal(await spokenBy(e), 'pocket');
    assert.deepEqual(asked.at(-1), { text: 'The build is done.', lang: 'en', voice: 'one' });
    assert.equal(await spokenBy(e, 'preston'), 'phonon', 'a joined chat keeps its own');
    isSpeaking = false;
    assert.equal(await spokenBy(e), 'phonon', 'a line that fails');
    isSpeaking = true;
    e.children.find((_, i) => e.calls[i].args[1].includes('pocket-worker'))!.emit('exit', 1);
    assert.equal(await spokenBy(e), 'phonon', 'and a worker that is gone');
    assert.deepEqual([e.engine.ownPitch(), e.engine.ownVoice()], [undefined, undefined]);
  }
  // A worker that hangs: Phonon says the line after 20 s.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const hung = engineOf(b, { languages: [own], answer: r => ('load' in r ? { ok: true } : r.lang ? null : { ok: true, rate: 48_000, pcm }) });
  assert.equal(await hung.engine.loadEnglish(), true);
  const late = spokenBy(hung);
  await new Promise(setImmediate);
  t.mock.timers.tick(20_000);
  assert.equal(await late, 'phonon');
  t.mock.timers.reset();
  loadsWell = false;
  const unloaded = engineWith('parakeet');
  assert.deepEqual([await unloaded.engine.loadEnglish(), await spokenBy(unloaded)], [false, 'phonon']);
  // A damaged one is Phonon's too, and so is one that is removed.
  writeFileSync(join(pocketDir(b.home), 'english', 'model', 'model.safetensors'), 'cut');
  const damaged = engineWith('parakeet');
  assert.deepEqual([await damaged.engine.loadEnglish(), await spokenBy(damaged)], [false, 'phonon']);
  removeLanguage(b.home, own);
  const removed = engineWith('parakeet');
  assert.deepEqual([await removed.engine.loadEnglish(), await spokenBy(removed)], [false, 'phonon']);
});

// Holds incantation C157.
test('a language of an older release speaks, a damaged one does not, and a worker that does not answer in time is ended', async t => {
  const b = bench(t);
  await b.add();
  const newer = languageOf({ ...TEXTS, model: 'a newer model' });
  assert.equal(b.state(newer), 'outdated');
  assert.equal(engineOf(b, { languages: [newer] }).pocket().languages[0].isWhole, true);
  // A line that fails ends nothing.
  const failing = engineOf(b, { answer: r => ({ ok: 'load' in r }) });
  await failing.pocket().load('fr');
  assert.equal(await failing.pocket().say('Bonjour.', 'fr'), null);
  assert.equal(failing.pocket().isOver(), false);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const passes = async (ms: number) => (await new Promise(setImmediate), t.mock.timers.tick(ms));
  const stuck = engineOf(b, { isReady: false });
  const isLoaded = stuck.pocket().load('fr');
  await passes(60_000);
  assert.deepEqual([await isLoaded, stuck.pocket().isOver(), stuck.ended.length], [false, true, 1]);
  const slow = engineOf(b, { answer: r => ('load' in r ? { ok: true } : null) });
  await slow.pocket().load('fr');
  const said = [1, 2, 3].map(() => slow.pocket().say('Bonjour.', 'fr'));
  for (let i = 0; i < 2; i++) {
    await passes(79_999);
    slow.children[0].stdout.write('{"ok":true,"rate":24000,"pcm":"AAAA"}\n');
    assert.ok(await said[i], 'its time starts when the line before it is made');
  }
  assert.equal(slow.pocket().isOver(), false);
  await passes(80_000);
  assert.deepEqual([await said[2], slow.pocket().isOver(), slow.ended.length], [null, true, 1]);
  const crashed = engineOf(b);
  await crashed.pocket().load('fr');
  crashed.children[0].emit('exit', 1);
  assert.deepEqual([await crashed.pocket().say('Bonjour.', 'fr'), crashed.pocket().isOver()], [null, true]);
  writeFileSync(join(pocketDir(b.home), 'french', 'model', 'model.safetensors'), 'cut');
  assert.equal(engineOf(b).pocket().languages[0].isWhole, false);
  writeWhole(join(pocketDir(b.home), 'french', 'parts.json'), '{"stamp":"","files":[null]}');
  assert.equal(engineOf(b).pocket().languages[0].isWhole, false, 'and a list that nobody can read stops nothing');
});

// Holds incantation C160 and C161.
test('the setup page hears what each language costs and has, and Play and a pick use its voices', async t => {
  const b = bench(t);
  const FFMPEG = win ? win32.join(BIN, 'ffmpeg.exe') : posix.join(BIN, 'ffmpeg');
  const emitted: any[] = [];
  const asked: any[] = [];
  const wav = Buffer.alloc(44 + 48_000);
  wav.writeUInt32LE(24_000, 24);
  const loadEngine = async (_: string, settings: any) => ({
    pocket: () => ({ languages: [{ code: 'fr', isWhole: true }], load: async (code: string) => (asked.push([settings.ttsOnly, code]), true), say: async (...said: string[]) => (asked.push(said), wav) }),
    close: () => asked.push('closed'),
  });
  const languages: Language[] = [LANGUAGE];
  const wizard = async (...args: string[]) => {
    const r = await runSetup(['wizard', ...args], { ...b.base, pins: undefined, pocketPins: PINS, languages, loadEngine, fs: { isFile: (p: any) => p === UV || p === FFMPEG, realpath: (p: any) => p }, player: { play: () => ({ done: Promise.resolve(true), stop() {} }) }, emit: (v: any) => emitted.push(v) } as any);
    return r.code ? r.lines[0] : JSON.parse(r.lines.at(-1)!);
  };
  const row = async () => (await wizard('voices')).languages[0];
  assert.deepEqual(await row(), { id: 'french', name: 'French', isChecked: true, voices: [{ id: 'one', name: 'one', here: false }, { id: 'two', name: 'two', here: false }], kept: null, state: 'absent', mb: 6, diskMb: 10, minutes: 1 });
  assert.match(await wizard('speak', 'french', 'one'), /could not play/, 'Play fetches no language');
  await b.add();
  assert.equal((await row()).state, 'ok');
  assert.match(await wizard('pick', 'french', 'two'), /not on this computer/);
  assert.deepEqual(await wizard('speak', 'french', 'two'), { played: true }, 'its one file came first');
  assert.deepEqual(asked, [[true, 'fr'], ["Bonjour, moi, c'est Wisp. On commence ?", 'fr', 'two'], 'closed']);
  assert.deepEqual([emitted.length, emitted[0].ms, Number.isInteger(emitted[0].madeMs)], [1, 1000, true]);
  assert.deepEqual(await wizard('pick', 'french', 'two'), { picked: true });
  const now = await row();
  assert.deepEqual([now.kept, now.voices.map((v: any) => v.here)], ['two', [true, true]]);
  removeLanguage(b.home, LANGUAGE);
  await b.add();
  assert.equal((await row()).kept, 'one', 'added again, it starts with its first voice');
  // English has a place of its own, and no voice until one is picked.
  const own = { ...LANGUAGE, id: 'english', code: 'en' } as unknown as Language;
  await b.add({ language: own });
  languages.push(own);
  const all = await wizard('voices');
  assert.deepEqual([all.languages.map((l: any) => l.id), all.english.state, all.english.kept], [['french'], 'ok', null]);
  assert.deepEqual(await wizard('pick', 'english', 'one'), { picked: true });
  assert.equal((await wizard('voices')).english.kept, 'one');
  writeWhole(settingsPath(b.home), JSON.stringify({ engine: 'sherpa', profile: 'everly', device: { index: 0, stamp: '0'.repeat(16) }, recorder: FFMPEG, endOfSpeechMs: 300 }));
  assert.deepEqual(['everly', 'one'], await wizard('state').then(({ voice, english }) => [voice, english]));
  removeLanguage(b.home, own);
  assert.equal('english' in (await wizard('state')), false);
  await b.add({ language: own });
  assert.equal((await wizard('voices')).english.kept, null, 'added again, it is not picked');
  languages.pop();
  for (const args of [['speak', 'french', 'three'], ['speak', 'other', 'one'], ['pick', 'other', 'one']]) assert.match(await wizard(...args), /no voice with that id/);
});
