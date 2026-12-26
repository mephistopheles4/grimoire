// Tests of engines/sherpa.mjs and the engine table
// (docs/adr/0025-incantation-uses-one-local-speech-runtime.md), with a fake addon
// and a fake worker. No model, no Python, no real runtime.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEngine, loadEngine } from '../skills/incantation/scripts/engines/index.mjs';
import { makeEngine, normalizeSpeech } from '../skills/incantation/scripts/engines/sherpa.mjs';
import { SETTINGS_DEFAULTS, isProfile, parseSettings, phononVoiceId, ensureState } from '../skills/incantation/scripts/lib.mjs';
import { HANG_MS, byNow } from './incantation-listen-fixture.mts';
import { PARTS, platformKey, pythonExe, runtimeDir } from '../skills/incantation/scripts/runtime/install.mjs';

const KEY = platformKey(process.platform, process.arch);

type FakeWorker = EventEmitter & { stdin: PassThrough; stdout: PassThrough; exitCode: number | null; kill: () => unknown };

// A fake addon that records what it is asked, and returns fixed answers.
function fakeAddon(log: any[]) {
  return {
    OfflineRecognizer: class {
      constructor(cfg: unknown) {
        log.push(['asr', cfg]);
      }
      createStream() {
        return { acceptWaveform: (a: any) => log.push(['wave', a.samples.length]) };
      }
      decode() {
        log.push(['decode']);
      }
      getResult() {
        return { text: '  hello there ' };
      }
    },
  };
}

function fakeSpawn(calls: any[] = [], sent: string[] = []): (...asked: any[]) => any {
  return (file: string, args: any, opts: any) => {
    calls.push({ file, args, opts });
    const child = new EventEmitter() as FakeWorker;
    child.stdout = new PassThrough();
    child.stdin = new PassThrough();
    child.exitCode = null;
    child.kill = () => {};
    const pcm = Buffer.alloc(4);
    child.stdin.on('data', (chunk: Buffer) => {
      sent.push(chunk.toString('utf8'));
      child.stdout.write(`${JSON.stringify({ ok: true, rate: 24000, pcm: pcm.toString('base64') })}\n`);
    });
    setImmediate(() => child.stdout.write(`${JSON.stringify({ ready: true, rate: 24000 })}\n`));
    return child;
  };
}

// A small table of the same shape as the real one: each part has one file, so
// a fixture can write every file at its pinned size.
const PINS = {
  ARCHIVES: [{ name: 'win', url: '/w', platform: KEY, dest: 'node_modules/w', size: 1, sha256: '0'.repeat(64), sha512: '', files: [['a.node', 3, '0'.repeat(64)]] }],
  FILES: ['hearing', 'detector', 'turn', 'phonon'].map(part => ({ part, src: 'hf', base: '/o/r/resolve/abc/', dest: `${part}/`, files: [['f.bin', 4, '0'.repeat(64)]] as (string | number | boolean)[][] })),
  LOCKS: { [KEY]: 'lock-test.txt' },
};
// Phonon's voices as the real table holds them: Everly's file required, another voice's optional (GRIM-388).
PINS.FILES.find(g => g.part === 'phonon')!.files.push(['voices/vjFyp2BcCyTlUmYb.safetensors', 4, '0'.repeat(64)], ['voices/GXaSqMEmOg12OIYb.safetensors', 4, '0'.repeat(64), true]);

function installFake(home: string, parts: readonly string[], platform = process.platform) {
  const put = (rel: string, size: number) => {
    const p = join(runtimeDir(home), ...rel.split('/'));
    mkdirSync(join(p, '..'), { recursive: true });
    writeFileSync(p, Buffer.alloc(size));
  };
  if (parts.includes('addon')) put('node_modules/w/a.node', 3);
  if (parts.includes('python')) {
    const py = platform === 'win32' ? 'Scripts/python.exe' : 'bin/python';
    put(`py/${py}`, 0);
    writeFileSync(join(runtimeDir(home), 'py.manifest.json'), JSON.stringify({ files: [[py, 0]] }));
  }
  for (const part of parts.filter((p: any) => p !== 'addon' && p !== 'python')) put(`${part}/f.bin`, 4);
  if (parts.includes('phonon')) put('phonon/voices/vjFyp2BcCyTlUmYb.safetensors', 4);
}

const fixture = () => {
  const home = mkdtempSync(join(tmpdir(), 'incantation-sherpa-'));
  ensureState(home);
  return { home, remove: () => rmSync(home, { recursive: true, force: true }) };
};

// Holds incantation C44.
test('claim 16: warm loads Parakeet and the Phonon worker once; transcribe and synthesize return text and a WAV', async () => {
  const f = fixture();
  try {
    const log: any[] = [];
    const calls: any[] = [];
    const engine = makeEngine({ profile: 'everly', home: f.home, load: () => fakeAddon(log), spawn: fakeSpawn(calls) } as object);
    const ms = await engine.warm();
    assert.ok(Number.isInteger(ms));
    // One recognizer in each of the two workers, each warmed once (docs/spec/incantation/03-modules.md).
    assert.equal(log.filter(l => l[0] === 'asr').length, 2);
    assert.equal(log.filter(l => l[0] === 'decode').length, 2);
    assert.equal(calls.length, 1);
    assert.equal(await engine.transcribe(Buffer.alloc(3200)), 'hello there');
    const wav = await engine.synthesize('Okay.');
    assert.equal(wav!.toString('latin1', 0, 4), 'RIFF');
    assert.equal(wav!.readUInt32LE(24), 24000);
    assert.equal(calls.length, 1, 'the worker was started once');
    assert.equal(await engine.synthesize(''), null);
  } finally {
    f.remove();
  }
});

// Holds incantation C44.
test('claim 16: no provider but cpu is ever passed, and no PATH is changed', async () => {
  const f = fixture();
  const before = process.env.PATH;
  try {
    const log: any[] = [];
    const engine = makeEngine({ profile: 'everly', home: f.home, load: () => fakeAddon(log), spawn: fakeSpawn() } as object);
    await engine.warm();
    const providers = JSON.stringify(log.filter(l => l[0] === 'asr'), (k, v) => v);
    assert.deepEqual([...providers.matchAll(/"provider":"([a-z]+)"/g)].map(m => m[1]), ['cpu', 'cpu'], 'one recognizer in each worker');
    assert.equal(process.env.PATH, before);
    for (const name of ['cuda', 'CUDA', 'Ollama']) assert.ok(!providers.includes(name));
  } finally {
    f.remove();
  }
});

test('claim 16: a Phonon voice runs in a worker started with no shell, -I, the runtime interpreter, the state folder and a named environment', async () => {
  const f = fixture();
  try {
    const calls: any[] = [];
    const env = { PATH: 'p', HF_TOKEN: 'secret', UV_INDEX_URL: 'x', SystemRoot: 'r' };
    const engine = makeEngine({ profile: 'everly', home: f.home, load: () => fakeAddon([]), spawn: fakeSpawn(calls), env, platform: 'win32', pins: PINS } as object);
    await engine.warm();
    const wav = await engine.synthesize('Hello.');
    assert.equal(wav!.toString('latin1', 0, 4), 'RIFF');
    const [{ file, args, opts }] = calls;
    assert.ok(file.startsWith(runtimeDir(f.home)) && /python/i.test(file));
    assert.equal(args[0], '-I');
    assert.equal(args[2], 'vjFyp2BcCyTlUmYb', 'the worker names Everly by its catalog voice_id');
    assert.equal(opts.shell, false);
    assert.deepEqual(opts.stdio, ['pipe', 'pipe', 'ignore']);
    assert.equal(opts.cwd, join(f.home, '.grimoire', 'incantation'));
    assert.deepEqual(Object.keys(opts.env).sort(), ['HF_HOME', 'HF_HUB_OFFLINE', 'PATH', 'SYSTEMROOT']);
    assert.equal(opts.env.HF_HUB_OFFLINE, '1');
    assert.equal(opts.env.HF_HOME, join(runtimeDir(f.home), 'hf'));
  } finally {
    f.remove();
  }
});

test('claim 16 and incantation C65: health and profiles require all six runtime parts, the runtime interpreter and the voice\'s own file', async () => {
  const f = fixture();
  try {
    const engine = (exists = () => true) => makeEngine({ profile: 'everly', home: f.home, pins: PINS, exists } as object);
    assert.equal(await engine().health(), false);
    assert.deepEqual(await engine().profiles(), []);
    installFake(f.home, ['addon', 'hearing', 'detector', 'python', 'turn']);
    assert.equal(await engine().health(), false, 'phonon is still missing');
    assert.deepEqual(await engine().profiles(), []);
    installFake(f.home, ['phonon']);
    assert.equal(await engine().health(), true);
    assert.equal(await engine(() => false).health(), false, 'requires the runtime interpreter');
    assert.deepEqual(await engine().profiles(), [{ id: 'everly', name: 'Everly', engine: 'phonon' }], 'a voice whose optional file is not on disk is not offered');
    writeFileSync(join(runtimeDir(f.home), 'phonon', 'voices', 'GXaSqMEmOg12OIYb.safetensors'), Buffer.alloc(4));
    assert.deepEqual((await engine().profiles()).map(p => p.id), ['everly', 'the-thing-under-the-stairs'], 'it is once its file is');
    rmSync(join(runtimeDir(f.home), 'phonon', 'voices', 'vjFyp2BcCyTlUmYb.safetensors'));
    assert.equal(await engine().health(), false, 'the kept voice\'s own file is required');
    installFake(f.home, ['phonon']);
    assert.deepEqual(await engine(() => false).profiles(), []);
    writeFileSync(join(runtimeDir(f.home), 'hearing', 'f.bin'), 'x');
    assert.equal(await engine().health(), false, 'a short file fails health');
    assert.deepEqual(await engine().profiles(), [], 'a short file hides profiles');
  } finally {
    f.remove();
  }
});

test('claim 16: missing any single runtime part fails health', async () => {
  for (const missing of PARTS) {
    const f = fixture();
    try {
      installFake(f.home, PARTS.filter(p => p !== missing));
      const engine = makeEngine({ profile: 'everly', home: f.home, pins: PINS, exists: () => true } as object);
      assert.equal(await engine.health(), false, `runtime needs ${missing}`);
    } finally {
      f.remove();
    }
  }
});

test('claim 16: health asks for the runtime interpreter of the platform it runs on', async () => {
  const f = fixture();
  try {
    const other = process.platform === 'win32' ? 'linux' : 'win32';
    const key = platformKey(other, process.arch);
    const pins = { ...PINS, ARCHIVES: PINS.ARCHIVES.map(a => ({ ...a, platform: key })), LOCKS: { [key]: 'lock-test.txt' } };
    installFake(f.home, PARTS, other);
    const asked: any[] = [];
    const engine = makeEngine({ profile: 'everly', home: f.home, platform: other, pins, exists: (p: string) => (asked.push(p), true) } as object);
    assert.equal(await engine.health(), true);
    assert.deepEqual(asked, [pythonExe(f.home, other)]);
  } finally {
    f.remove();
  }
});

test('claim 16: retired or prototype profiles (bella, toString) never load or synthesize', async () => {
  const f = fixture();
  try {
    assert.equal(isProfile('everly'), true);
    assert.equal(isProfile('bella'), false);
    assert.equal(isProfile('toString'), false);
    for (const profile of ['bella', 'toString', undefined]) {
      const spawned = [];
      const engine = makeEngine({ profile, home: f.home, load: () => fakeAddon([]), spawn: (...a: unknown[]) => spawned.push(a) } as object);
      await assert.rejects(engine.warm(), /profile/);
      assert.equal(await engine.synthesize('Okay.'), null);
      assert.equal(spawned.length, 0);
    }
  } finally {
    f.remove();
  }
});

test('claim 17: the engine table holds sherpa and nothing else', async () => {
  assert.ok(isEngine('sherpa'));
  assert.ok(!isEngine('voicebox') && !isEngine('whisper') && !isEngine('__proto__') && !isEngine(undefined));
  const e = await loadEngine('sherpa', { profile: 'everly' });
  assert.equal(e.name, 'sherpa');
  assert.equal(e.port, undefined);
  assert.equal(e.playback, undefined);
  await assert.rejects(loadEngine('voicebox', {}), /engine/);
});

test('claim 17: parseSettings requires engine, profile (Phonon), device, and recorder, and refuses pre-retirement Voicebox/Kokoro settings', () => {
  assert.deepEqual(SETTINGS_DEFAULTS, { endOfSpeechMs: 1500 });
  const rec = process.platform === 'win32' ? 'C:\\bin\\ffmpeg.exe' : '/bin/ffmpeg';
  const base = { engine: 'sherpa', profile: 'everly', device: { index: 0, stamp: '0123456789abcdef' }, recorder: rec };
  assert.equal((parseSettings(JSON.stringify(base)) as Record<string, any>).engine, 'sherpa');
  // Pre-retirement files: missing engine, unknown key port, Kokoro profile bella.
  assert.throws(() => parseSettings(JSON.stringify({ profile: 'everly', device: base.device, recorder: rec })), /settings/);
  assert.throws(() => parseSettings(JSON.stringify({ ...base, port: 17493 })), /settings/);
  assert.throws(() => parseSettings(JSON.stringify({ ...base, profile: 'bella' })), /settings/);
  assert.equal((parseSettings(JSON.stringify({ ...base, engine: 'voicebox' })) as Record<string, any>).engine, 'voicebox');
});

const SPEECH_CASES = [
  ['Okay.', 'Okay.'],
  ['one-on-one lines 1-2 and 2–4', 'one-on-one lines 1-2 and 2–4'],
  ['Hello — world', 'Hello, world'],
  ['one—two ― three', 'one, two, three'],
  ['alpha – beta', 'alpha, beta'],
  ['First, — second. — Done.', 'First, second. Done.'],
  ['Wait —, really? Wait —!', 'Wait, really? Wait!'],
  ['"Wait—" and “Hold—” and \'Stay—\' and ’Stay—’', '"Wait" and “Hold” and \'Stay\' and ’Stay’'],
  ['"Wait,—" and "Really?—"', '"Wait," and "Really?"'],
  ['Wait—"really?" and It was—\'twas—wild', 'Wait, "really?" and It was, \'twas, wild'],
  ['— First line.\n—Second line—', 'First line.\nSecond line'],
  ['Hello—\r\nworld', 'Hello\nworld'],
  ['foo\t  —   bar', 'foo, bar'],
  ['—', ''],
  [' – ', ''],
];

test('normalizeSpeech replaces em dashes, horizontal bars, and spaced en dashes while keeping compounds and newlines', () => {
  for (const [input, expected] of SPEECH_CASES) assert.equal(normalizeSpeech(input), expected, input);
  assert.equal(normalizeSpeech(123), '');
});

test('synthesize normalizes speech before Phonon, returns silent WAV for dash-only input, and keeps retired profiles null', async () => {
  const f = fixture();
  try {
    const calls: any[] = [];
    const sent: any[] = [];
    const engine = makeEngine({ profile: 'everly', home: f.home, load: () => fakeAddon([]), spawn: fakeSpawn(calls, sent) } as object);
    await engine.warm();
    const wav = await engine.synthesize('Ready — let us go.');
    assert.equal(wav!.toString('latin1', 0, 4), 'RIFF');
    assert.deepEqual(sent.map(s => JSON.parse(s).text), ['Ready, let us go.']);
    const silent = await engine.synthesize('—');
    assert.equal(silent!.toString('latin1', 0, 4), 'RIFF');
    assert.equal(silent!.readUInt32LE(24), 16000);
    assert.equal(silent!.length, 44 + 320);
    assert.ok(silent!.subarray(44).every(b => b === 0));
    assert.equal(sent.length, 1, 'dash-only text does not invoke phonon.say');
    // GRIM-622: a line in another voice goes to the same worker, which is told the voice's catalog id.
    await engine.synthesize('Hi.', 'preston');
    assert.deepEqual(JSON.parse(sent[1]), { text: 'Hi.', voice: phononVoiceId('preston') });
    assert.equal(calls.length, 1);
    assert.equal(await engine.synthesize('Hi.', 'bella'), null);
    const retired = makeEngine({ profile: 'bella', home: f.home, load: () => fakeAddon([]), spawn: fakeSpawn() } as object);
    assert.equal(await engine.synthesize(123), null);
    assert.equal(await retired.synthesize('—'), null);
  } finally {
    f.remove();
  }
});

test('phonon-worker.py runtime loop normalizes spoken text and short-circuits empty/non-string input without calling tts.synth', t => {
  const here = dirname(fileURLToPath(import.meta.url));
  const workerPath = join(here, '..', 'skills', 'incantation', 'scripts', 'engines', 'phonon-worker.py');
  const py = ['python3', 'python'].find(cmd => {
    try {
      return execFileSync(cmd, ['--version'], { stdio: 'pipe', timeout: HANG_MS }) !== null;
    } catch {
      return false;
    }
  });
  if (!py) {
    t.skip('python not on PATH');
    return;
  }
  const cases = SPEECH_CASES.filter(([input]) => typeof input === 'string');
  const runner = [
    'import io, json, sys, types',
    'calls = []',
    'onnx = types.ModuleType("onnxruntime")',
    'onnx.disable_telemetry_events = lambda: None',
    'class FakeArr:',
    '    def __init__(self, vals): self.vals = vals',
    '    def __mul__(self, k): return FakeArr([v * k for v in self.vals])',
    '    def astype(self, _): return self',
    '    def tobytes(self): return b"\\x00\\x00" * len(self.vals)',
    'np = types.ModuleType("numpy")',
    'np.clip = lambda a, lo, hi: FakeArr(a)',
    'class FakeTTS:',
    '    def __init__(self, lang="en"): self.sample_rate = 24000',
    '    def synth(self, text, voice=None):',
    '        calls.append(text if voice == "Everly" else [text, voice])',
    '        if not text: raise AssertionError("empty text synthesized")',
    '        return [0.25]',
    'ptts = types.ModuleType("ptts")',
    'ptts.TTS = FakeTTS',
    'sys.modules["onnxruntime"] = onnx',
    'sys.modules["numpy"] = np',
    'sys.modules["ptts"] = ptts',
    'stdin_lines = [{"text": "Hello — world"}, {"text": "—"}, {"text": "   "}, {"text": 123}, {"text": "Hi.", "voice": "Preston"}]',
    'sys.stdin = io.StringIO("\\n".join(json.dumps(x) for x in stdin_lines) + "\\n{not json\\n")',
    'orig_out = sys.stdout',
    'buf = io.StringIO()',
    'sys.stdout = buf',
    'sys.argv = ["phonon-worker.py", "Everly"]',
    `worker_path = ${JSON.stringify(workerPath)}`,
    'ns = {"__name__": "__main__"}',
    'exec(compile(open(worker_path, encoding="utf-8").read(), worker_path, "exec"), ns)',
    'sys.stdout = orig_out',
    'out_lines = [json.loads(l) for l in buf.getvalue().strip().splitlines()]',
    'assert calls == ["Okay.", "Hello, world", ["Hi.", "Preston"]], f"calls={calls}"',
    'assert out_lines[0] == {"ready": True, "rate": 24000}',
    'assert out_lines[1]["ok"] is True and len(out_lines[1]["pcm"]) > 0',
    'assert out_lines[2] == {"ok": True, "rate": 24000, "pcm": ""}',
    'assert out_lines[3] == {"ok": True, "rate": 24000, "pcm": ""}',
    'assert out_lines[4] == {"ok": True, "rate": 24000, "pcm": ""}',
    'assert out_lines[5]["ok"] is True',
    'assert out_lines[6] == {"ok": False}',
    'fn = ns["normalize_spoken_text"]',
    `for raw, want in ${JSON.stringify(cases)}:`,
    '    assert fn(raw) == want, f"{raw!r} -> {fn(raw)!r} != {want!r}"',
    'assert fn(123) == ""',
    'print("ok")',
  ].join('\n');
  const out = execFileSync(py, ['-c', runner], { encoding: 'utf8', timeout: HANG_MS });
  assert.equal(out.trim(), 'ok');
});

test('makeEngine({ ttsOnly: true }) skips ASR addon load and close() closes phononWorker cleanly', async () => {
  const f = fixture();
  try {
    let addonLoaded = false;
    let stdinEnded = false;
    let killed = false;
    const spawn = (...args: any) => {
      const child = fakeSpawn()(...args);
      const origEnd = child.stdin.end.bind(child.stdin);
      child.stdin.end = (...a: any) => {
        stdinEnded = true;
        return origEnd(...a);
      };
      child.kill = () => {
        killed = true;
        child.exitCode = 0;
        return true;
      };
      return child;
    };
    const engine = makeEngine({
      profile: 'everly',
      home: f.home,
      ttsOnly: true,
      load: () => {
        addonLoaded = true;
        return fakeAddon([]);
      },
      spawn,
    } as object);
    const wav = await engine.synthesize('One sec.');
    assert.equal(wav!.toString('latin1', 0, 4), 'RIFF');
    assert.equal(addonLoaded, false, 'ttsOnly does not load sherpa-onnx ASR addon');
    engine.close();
    assert.equal(stdinEnded, true, 'close() ends phonon worker stdin');
    assert.equal(killed, true, 'close() kills phonon worker child');
  } finally {
    f.remove();
  }
});

// ---- Cohere hears (incantation C60 and C61) ------------------------------

// A fake spawn for both workers: Phonon answers a line of sound, Cohere the reply `answer` gives
// (null: no reply, the worker dies). `ready` false: Cohere never says it is ready.
function twoWorkers({ calls = [], sent = [], answer = () => ({ ok: true, text: 'bonjour', lang: 'fr' }), ready = true }: { calls?: any[]; sent?: string[]; answer?: (asked: any) => unknown; ready?: boolean } = {}): (...asked: any[]) => any {
  return (file: string, args: any, opts: any) => {
    calls.push({ file, args, opts });
    const cohere = String(args[1]).endsWith('cohere-worker.py');
    const child = new EventEmitter() as FakeWorker;
    child.stdout = new PassThrough();
    child.stdin = new PassThrough();
    child.exitCode = null;
    child.kill = () => {};
    child.stdin.on('data', (chunk: Buffer) => {
      const line = chunk.toString('utf8');
      if (!cohere) return void child.stdout.write(`${JSON.stringify({ ok: true, rate: 24000, pcm: Buffer.alloc(4).toString('base64') })}\n`);
      sent.push(line);
      const reply = answer(JSON.parse(line));
      if (reply === null) {
        child.exitCode = 1;
        return void child.emit('exit', 1);
      }
      child.stdout.write(`${JSON.stringify(reply)}\n`);
    });
    if (!cohere || ready) setImmediate(() => child.stdout.write(`${JSON.stringify({ ready: true })}\n`));
    return child;
  };
}

test('incantation C60: with Cohere, the worker starts with no shell, -I, the runtime interpreter, its model folder, the state folder and a named environment', async () => {
  const f = fixture();
  try {
    const calls: any[] = [];
    const sent: any[] = [];
    let loaded = 0;
    const env = { PATH: 'p', HF_TOKEN: 'secret', SystemRoot: 'r' };
    const engine = makeEngine({ profile: 'everly', hearing: 'cohere', home: f.home, load: () => (loaded++, fakeAddon([])), spawn: twoWorkers({ calls, sent }), env, platform: 'win32' } as object);
    await engine.warm();
    const cohere = calls.find(c => String(c.args[1]).endsWith('cohere-worker.py'));
    assert.ok(cohere, 'the Cohere worker was started');
    assert.ok(cohere.file.startsWith(runtimeDir(f.home)) && /python/i.test(cohere.file));
    assert.deepEqual([cohere.args[0], cohere.args[2], cohere.args.length], ['-I', join(runtimeDir(f.home), 'cohere-nano'), 3]);
    assert.equal(cohere.opts.shell, false);
    assert.deepEqual(cohere.opts.stdio, ['pipe', 'pipe', 'ignore']);
    assert.equal(cohere.opts.cwd, join(f.home, '.grimoire', 'incantation'));
    assert.deepEqual(Object.keys(cohere.opts.env).sort(), ['HF_HOME', 'HF_HUB_OFFLINE', 'PATH', 'SYSTEMROOT']);
    assert.equal(loaded, 0, 'Parakeet\'s addon is not loaded to hear with Cohere');
    // One pcm line per turn: the turn's 16-bit samples, as sent.
    const pcm = Buffer.alloc(3200);
    pcm.writeInt16LE(1234, 0);
    assert.deepEqual(await engine.transcribe(pcm), { text: 'bonjour', lang: 'fr' });
    assert.equal(sent.length, 1);
    const got = Buffer.from(JSON.parse(sent[0]).pcm, 'base64');
    assert.equal(got.length, 3200);
    assert.equal(got.readInt16LE(0), 1234);
  } finally {
    f.remove();
  }
});

test('incantation C60: a failed turn or a dead worker resolves to null, warm waits for a worker never ready, and a language out of shape is dropped', async () => {
  const f = fixture();
  try {
    const make = (o: any) => makeEngine({ profile: 'everly', hearing: 'cohere', home: f.home, spawn: twoWorkers(o) } as object);
    const answers = [{ ok: true, text: 'hello', lang: 'EN!' }, { ok: false }, null];
    const engine = make({ answer: () => answers.shift() });
    assert.deepEqual(await engine.transcribe(Buffer.alloc(3200)), { text: 'hello' });
    assert.equal(await engine.transcribe(Buffer.alloc(3200)), null);
    assert.equal(await engine.transcribe(Buffer.alloc(3200)), null, 'the worker died on this turn');
    assert.equal(await engine.transcribe(Buffer.alloc(3200)), null, 'and is not there for the next');
    engine.close();
    const never = make({ ready: false });
    const warm = never.warm();
    // The workers say nothing more, so a warm that did not wait for ready would have come by now.
    assert.equal(await byNow(warm.then(() => 'warm', () => 'failed')), 'pending', 'warm waits for ready; the listener times it out with warmMs');
    never.close();
  } finally {
    f.remove();
  }
});

test('incantation C59: health with Cohere checks Cohere\'s files, not Parakeet\'s', async () => {
  const f = fixture();
  try {
    const pins = { ...PINS, FILES: [...PINS.FILES.map(g => (g.part === 'hearing' ? { ...g, model: 'parakeet' } : g)), { part: 'hearing', model: 'cohere', src: 'hf', base: '/o/c/resolve/abc/', dest: 'cohere-nano/', files: [['c.bin', 4, '0'.repeat(64)]] }] };
    const engine = (hearing: string|undefined) => makeEngine({ profile: 'everly', hearing, home: f.home, pins, exists: () => true } as object);
    installFake(f.home, ['addon', 'detector', 'python', 'turn', 'phonon']);
    mkdirSync(join(runtimeDir(f.home), 'cohere-nano'), { recursive: true });
    writeFileSync(join(runtimeDir(f.home), 'cohere-nano', 'c.bin'), Buffer.alloc(4));
    assert.equal(await engine('cohere').health(), true);
    assert.equal(await engine(undefined).health(), false, 'Parakeet is not there');
    assert.deepEqual((await engine('cohere').profiles()).map(p => p.id).includes('everly'), true);
  } finally {
    f.remove();
  }
});

const python = ['python3', 'python'].find(p => spawnSync(p, ['-I', '-c', 'import sys; sys.exit(sys.version_info < (3, 10))'], { timeout: HANG_MS }).status === 0);
test('incantation C61: the worker\'s decode loop takes the language from the slot, feeds it, and decodes to the end', { skip: python ? false : 'no Python 3.10 or later here' }, () => {
  const worker = fileURLToPath(new URL('../skills/incantation/scripts/engines/cohere-worker.py', import.meta.url));
  const r = spawnSync(python!, ['-I', fileURLToPath(new URL('./incantation-cohere-worker.py', import.meta.url)), worker], { encoding: 'utf8', timeout: 60_000 });
  assert.equal(r.status, 0, `${r.error ?? ''}${r.stdout}${r.stderr}`);
  assert.ok(Number(/^Ran (\d+) tests/m.exec(r.stderr)?.[1]) >= 3, r.stderr);
});
