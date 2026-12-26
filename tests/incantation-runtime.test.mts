// Tests of the runtime installer and its checks (docs/spec/incantation/03-modules.md; claims
// 14 and 15), against a fake transport and a fake uv, in a fixture home. No
// network, no real model, no real uv.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix, win32 } from 'node:path';
import { gzipSync } from 'node:zlib';
import { ARCHIVES, FILES, HOSTS, LOCKS, SOURCES } from '../skills/incantation/scripts/runtime/pins.mjs';
import { checkRuntime, download, findUv, installRuntime, namedEnv, partState, partialDir, planRuntime, pythonExe, readTgz, runtimeDir, uvArgs, verifyRuntime } from '../skills/incantation/scripts/runtime/install.mjs';
import { VOICES, ensureState, phononVoiceId } from '../skills/incantation/scripts/lib.mjs';
import { fetchOptional, specOf } from '../skills/incantation/scripts/runtime/install.mjs';

const sha256 = (b: any) => createHash('sha256').update(b).digest('hex');
const sha512 = (b: any) => createHash('sha512').update(b).digest('base64');
// The install runs for the platform the test runs on (Windows or Linux), x64, so
// the fake uv's path, the interpreter's path and the pinned key all agree.
const platform = process.platform;
const arch = 'x64';
const KEY = `${platform}-${arch}`;

/** The tables an install goes by, as `pins.mjs` holds the real ones. */
type Pins = NonNullable<Parameters<typeof partState>[3]>;
/** One request that the fake origins got. */
type Asked = { host: string; path: string; headers: Record<string, string> };

// A tar entry: 512-byte header, then the data padded to 512.
function tar(entries: { name: string; data?: Buffer; type?: string }[]) {
  const blocks = [];
  for (const { name, data = Buffer.alloc(0), type = '0' } of entries) {
    const h = Buffer.alloc(512);
    h.write(name, 0, 'latin1');
    h.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124, 'latin1');
    h.write(type, 156, 'latin1');
    blocks.push(h, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(blocks));
}

const rows = (map: Record<string, Buffer>) => Object.entries(map).map(([f, d]) => [f, d.length, sha256(d)]);
const DATA = {
  parakeet: { 'enc.bin': Buffer.from('encoder bytes'), 'tokens.txt': Buffer.from('a b c') },
  vad: { 'v.onnx': Buffer.from('vad') },
  turn: { 't.onnx': Buffer.from('turn') },
  phonon: { 'model.safetensors': Buffer.from('phonon') },
};
const NODE_TGZ = tar([
  { name: 'package/', type: '5' },
  { name: 'package/index.js', data: Buffer.from('module.exports = 1;') },
  { name: 'package/extra.txt', data: Buffer.from('not in the table') },
]);
const WIN_TGZ = tar([{ name: 'package/addon.node', data: Buffer.from('native') }]);
const archive = (name: string, platformKey: string | null, dest: string, tgz: Buffer, files: ReturnType<typeof rows>) => ({ name, url: `/${name}/-/${name}.tgz`, platform: platformKey, dest, size: tgz.length, sha256: sha256(tgz), sha512: sha512(tgz), files });
const PINS = {
  ARCHIVES: [
    archive('node-pkg', null, 'node_modules/node-pkg', NODE_TGZ, rows({ 'index.js': Buffer.from('module.exports = 1;') })),
    archive('win-pkg', KEY, 'node_modules/win-pkg', WIN_TGZ, rows({ 'addon.node': Buffer.from('native') })),
  ],
  FILES: [
    { part: 'hearing', src: 'hf', base: '/o/p/resolve/abc/', dest: 'parakeet/', files: rows(DATA.parakeet) },
    { part: 'detector', src: 'github', base: '/g/r/releases/download/x/', dest: 'vad/', files: rows(DATA.vad) },
    { part: 'turn', src: 'hf', base: '/o/t/resolve/abc/', dest: 'smart-turn/', files: rows(DATA.turn) },
    { part: 'phonon', src: 'hf', base: '/o/ph/resolve/abc/', dest: 'hf/hub/m/snapshots/abc/', files: rows(DATA.phonon) },
  ],
  LOCKS: { [KEY]: 'lock-test.txt' },
} as unknown as Pins;

// What the fake origins serve, by `host + path`.
function served() {
  const m = new Map();
  m.set('registry.npmjs.org/node-pkg/-/node-pkg.tgz', NODE_TGZ);
  m.set('registry.npmjs.org/win-pkg/-/win-pkg.tgz', WIN_TGZ);
  for (const g of PINS.FILES) for (const [f] of g.files) m.set(`${g.src === 'hf' ? 'huggingface.co' : 'github.com'}${g.base}${f}`, Object.values(DATA).map(d => (d as Record<string, Buffer>)[f as string]).find(Boolean));
  return m;
}
const reply = (status: number, body: any, headers = {}) => ({ status, headers, body: (async function* () { if (body) yield body; })() });
const fakeTransport = (map: Map<string, any>, log: Asked[] = []) => async (url: URL, headers: any) => {
  log.push({ host: url.host, path: url.pathname, headers });
  const b = map.get(`${url.host}${url.pathname}`);
  return b ? reply(200, b) : reply(404, null);
};

const win = process.platform === 'win32';
const BIN = win ? 'C:\\fake\\bin' : '/fake/bin';
const UV = win ? win32.join(BIN, 'uv.exe') : posix.join(BIN, 'uv');
const fakeFs = { isFile: (p: any) => p === UV, realpath: (p: any) => p };
const pathValue = BIN;

function fixture() {
  const home = mkdtempSync(join(tmpdir(), 'incantation-runtime-'));
  ensureState(home);
  return { home, remove: () => rmSync(home, { recursive: true, force: true }) };
}

// A fake uv: `venv` makes the folder and an interpreter file; `pip install`
// puts one package file in it; `cache dir` answers a folder.
const fakeUv = (calls: any[]) => async (file: string, args: any, opts: any) => {
  calls.push({ file, args, opts });
  if (args[0] === 'cache') return { code: 0, stdout: win ? 'C:\\fake\\uvcache\n' : '/fake/uvcache\n' };
  if (args[0] === 'venv') {
    const venv = args[args.length - 1];
    const py = join(venv, ...(win ? ['Scripts', 'python.exe'] : ['bin', 'python']));
    mkdirSync(join(py, '..'), { recursive: true });
    writeFileSync(py, 'interpreter');
    return { code: 0, stdout: '' };
  }
  const site = join(args[args.indexOf('--python') + 1], '..', '..', 'Lib', 'site-packages');
  mkdirSync(site, { recursive: true });
  writeFileSync(join(site, 'pkg.py'), 'x = 1');
  return { code: 0, stdout: '' };
};

/** What a test changes of an install. A closed list: a misspelt name would leave the default in, and an empty log would prove nothing. */
type InstallOptions = {
  pins?: object; lockDir?: string; runUv?: ReturnType<typeof fakeUv>; transport?: ReturnType<typeof fakeTransport>; env?: NodeJS.ProcessEnv; pathValue?: string; release?: string;
  free?: () => number; log?: (line: string) => void; platform?: string; arch?: string; hearing?: string;
};
const install = (f: ReturnType<typeof fixture>, over: InstallOptions = {}) =>
  installRuntime({ home: f.home, platform, arch, pathValue, startDir: join(tmpdir(), 'elsewhere'), fs: fakeFs, env: {}, pins: PINS, lockDir: tmpdir(), free: () => Infinity, runUv: fakeUv([]), transport: fakeTransport(served()), ...over });

test('claim 14: every part is fetched, checked and renamed into place; verify then reports ok', async () => {
  const f = fixture();
  try {
    const { lines, code } = await install(f);
    assert.equal(code, 0);
    for (const p of ['addon', 'hearing', 'detector', 'python', 'turn', 'phonon']) assert.ok(lines.includes(`${p} ok`), `${p}: ${lines.join(' | ')}`);
    assert.equal(existsSync(partialDir(f.home)), false, 'runtime.partial is gone');
    assert.deepEqual(verifyRuntime({ home: f.home, platform, arch, pins: PINS }).lines.every(l => l.endsWith(' ok')), true);
    assert.equal(checkRuntime(f.home, KEY, PINS).ok, true);
  } finally {
    f.remove();
  }
});

test('claim 14: a rerun skips what is current, and fetches again a file changed to the same size and a python layer whose lock changed', async () => {
  const f = fixture();
  const locks = mkdtempSync(join(tmpdir(), 'incantation-locks-'));
  try {
    writeFileSync(join(locks, 'lock-test.txt'), 'wheel-a --hash=sha256:aa\n');
    const calls: any[] = [];
    const log: Asked[] = [];
    const again = () => install(f, { lockDir: locks, runUv: fakeUv(calls), transport: fakeTransport(served(), log) });
    await again();
    calls.length = 0;
    log.length = 0;
    const rerun = await again();
    assert.deepEqual([calls.length, log.length], [0, 0], 'nothing current is fetched or rebuilt');
    assert.ok(rerun.lines.includes('python ok') && rerun.lines.includes('hearing ok'));

    // The same size, other bytes: the size check passes, the hash does not.
    writeFileSync(join(runtimeDir(f.home), 'parakeet', 'enc.bin'), 'ENCODER BYTES');
    assert.equal(partState(f.home, 'hearing', KEY, PINS), 'ok', 'the start check reads sizes only');
    await again();
    assert.ok(log.some(l => l.path.endsWith('/enc.bin')), 'the changed file was fetched again');
    assert.equal(readFileSync(join(runtimeDir(f.home), 'parakeet', 'enc.bin'), 'utf8'), 'encoder bytes');

    // A later release changes the lock: the layer is built again.
    calls.length = 0;
    writeFileSync(join(locks, 'lock-test.txt'), 'wheel-a --hash=sha256:bb\n');
    await again();
    assert.ok(calls.some(c => c.args[0] === 'venv') && calls.some(c => c.args[0] === 'pip'), 'uv ran again for the new lock');
  } finally {
    rmSync(locks, { recursive: true, force: true });
    f.remove();
  }
});

// Holds incantation C43.
test('claim 14: a file whose size or sha256 differs from its pin is not kept, and the part fails naming that file', async () => {
  for (const [label, mutate] of [['sha256', b => Buffer.from(b.toString().toUpperCase())], ['size', b => Buffer.concat([b, Buffer.from('+')])]] satisfies [string, (b: any) => unknown][]) {
    const f = fixture();
    try {
      const map = served();
      const key = [...map.keys()].find(k => k.endsWith('/enc.bin'));
      map.set(key, mutate(map.get(key)));
      const { lines, code } = await install(f, { transport: fakeTransport(map) });
      assert.equal(code, 1, label);
      assert.ok(lines.includes('hearing failed enc.bin'), `${label}: ${lines.join(' | ')}`);
      assert.equal(existsSync(join(runtimeDir(f.home), 'parakeet')), false, `${label}: nothing of the failed part is kept`);
      assert.ok(lines.includes('detector ok'), 'the next part still goes on');
    } finally {
      f.remove();
    }
  }
});

test('claim 14: an archive is checked whole before it is opened, and a file the table does not name is not kept', async () => {
  const f = fixture();
  try {
    const map = served();
    const bad = Buffer.from(NODE_TGZ);
    bad[bad.length - 1] ^= 1; // same size, other bytes: the archive's sha256 no longer matches
    map.set('registry.npmjs.org/node-pkg/-/node-pkg.tgz', bad);
    const { lines } = await install(f, { transport: fakeTransport(map) });
    assert.ok(lines.includes('addon failed node-pkg'), lines.join(' | '));
  } finally {
    f.remove();
  }
  const g = fixture();
  try {
    const { code } = await install(g);
    assert.equal(code, 0);
    assert.equal(existsSync(join(runtimeDir(g.home), 'node_modules', 'node-pkg', 'extra.txt')), false);
    assert.equal(existsSync(join(runtimeDir(g.home), 'node_modules', 'node-pkg', 'index.js')), true);
  } finally {
    g.remove();
  }
});

test('claim 14: an archive entry that is a link, absolute, has a drive, a backslash or .. is refused', () => {
  const data = Buffer.from('x');
  for (const entry of [{ name: 'package/l', type: '2' }, { name: 'package/h', type: '1' }, { name: '/etc/x', data }, { name: 'package/../x', data }, { name: 'C:/x', data }, { name: 'package\\x', data }, { name: 'package/dev', type: '3' }]) {
    assert.throws(() => readTgz(tar([entry]), { maxBytes: 1_000_000 }), /entry/, entry.name);
  }
  assert.deepEqual(readTgz(tar([{ name: 'package/', type: '5' }, { name: 'package/a.js', data }]), { maxBytes: 1_000_000 }).map(e => e.path), ['package/a.js']);
});

// Holds incantation C43.
test('claim 14: a redirect to a host the table does not name, or over http, is refused; a named one is followed', async () => {
  const body = Buffer.from('payload');
  const run = (location: string, origins?: string[]) =>
    download({
      src: 'hf',
      urlPath: '/o/r/resolve/abc/f',
      size: body.length,
      sha256: sha256(body),
      out: join(tmpdir(), `incantation-dl-${process.pid}-${Math.random().toString(16).slice(2)}`),
      origins,
      transport: async (url: URL) => (url.host === 'huggingface.co' ? reply(302, null, { location }) : reply(200, body)),
    } as any);
  assert.deepEqual(await run('https://evil.example/f'), { ok: false, why: 'redirect host' });
  assert.deepEqual(await run('http://us.aws.cdn.hf.co/f'), { ok: false, why: 'redirect' });
  assert.deepEqual(await run('https://us.aws.cdn.hf.co/f'), { ok: true });
});

test('claim 14: with HTTPS_PROXY and NODE_USE_ENV_PROXY set at start, the fake proxy receives nothing from the installer', async () => {
  // Node reads the env proxy switch at start-up, so the request runs in a child.
  // The control request (the global agent) must reach the proxy, or the set-up proves nothing.
  const hits = [];
  const proxy = createServer(sock => {
    hits.push(1);
    sock.destroy();
  });
  await new Promise<void>(res => proxy.listen(0, '127.0.0.1', res));
  const child = (label: string) =>
    new Promise(res => {
      const code = `import { request } from 'node:https'; import { makeTransport } from ${JSON.stringify(new URL('../skills/incantation/scripts/runtime/install.mjs', import.meta.url).href)};
        const url = new URL('https://example.invalid/x');
        if (process.argv[1] === 'control') { const r = request(url); r.on('error', () => process.exit(0)); r.end(); }
        else makeTransport()(url, {}).catch(() => process.exit(0));`;
      const p = spawn(process.execPath, ['--input-type=module', '-e', code, label], { env: { ...process.env, HTTPS_PROXY: `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`, HTTP_PROXY: `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`, NODE_USE_ENV_PROXY: '1' }, stdio: 'ignore' });
      p.on('exit', res);
    });
  try {
    await child('control');
    assert.ok(hits.length >= 1, 'the control request reached the fake proxy');
    const before = hits.length;
    await child('installer');
    assert.equal(hits.length, before, 'the installer\x27s transport did not');
  } finally {
    proxy.close();
  }
});

test('claim 14: no request carries a cookie, a token or an authorization header', async () => {
  const f = fixture();
  try {
    const log: Asked[] = [];
    await install(f, { transport: fakeTransport(served(), log) });
    assert.ok(log.length > 5);
    for (const l of log) assert.deepEqual(Object.keys(l.headers).sort(), ['accept-encoding', 'user-agent']);
  } finally {
    f.remove();
  }
});

test('claim 14: nothing in runtime.partial is run; uv runs from the runtime folder with the fixed flags and a named environment', async () => {
  const f = fixture();
  try {
    const calls: any[] = [];
    const env = { PATH: BIN, SystemRoot: 'C:\\Windows', TEMP: 'T', UV_INDEX_URL: 'https://evil.example', PIP_INDEX_URL: 'https://evil.example', HTTPS_PROXY: 'http://evil.example', HF_TOKEN: 'hf_secret', USERPROFILE: f.home };
    await install(f, { runUv: fakeUv(calls), env });
    const pip = calls.find(c => c.args[0] === 'pip');
    assert.equal(pip.file, UV);
    for (const flag of ['--require-hashes', '--no-deps', '--no-config']) assert.ok(pip.args.includes(flag), flag);
    assert.equal(pip.args[pip.args.indexOf('--only-binary') + 1], ':all:');
    assert.equal(pip.args[pip.args.indexOf('--index-url') + 1], 'https://pypi.org/simple');
    assert.equal(pip.args[pip.args.indexOf('--python-preference') + 1], 'only-managed');
    assert.equal(pip.args[pip.args.indexOf('--python') + 1], pythonExe(f.home, platform));
    assert.ok(calls.find(c => c.args[0] === 'venv').args.includes('--managed-python'));
    assert.equal(pip.opts.cwd, runtimeDir(f.home));
    assert.deepEqual(Object.keys(pip.opts.env).sort(), ['PATH', ...(win ? ['SYSTEMROOT'] : []), 'TEMP', 'USERPROFILE', 'UV_CACHE_DIR'].sort());
    for (const c of calls) assert.ok(!c.args.some((a: any) => String(a).includes('runtime.partial')), 'uv never touches runtime.partial');
  } finally {
    f.remove();
  }
});

test('claim 14: uv from a relative PATH entry or the working folder is never run', () => {
  const start = win ? 'C:\\work' : '/work';
  const fsAt = (place: string) => ({ isFile: (p: any) => p === place, realpath: (p: any) => p });
  const inWork = win ? win32.join(start, 'uv.exe') : posix.join(start, 'uv');
  assert.equal(findUv({ platform: process.platform, pathValue: `${start}${win ? ';' : ':'}.${win ? ';' : ':'}bin`, startDir: start, fs: fsAt(inWork) } as any), null);
  assert.equal(findUv({ platform: process.platform, pathValue: 'relative', startDir: start, fs: fsAt(win ? 'relative\\uv.exe' : 'relative/uv') } as any), null);
  assert.equal(findUv({ platform: process.platform, pathValue: BIN, startDir: start, fs: fsAt(UV) } as any), UV);
});

test('claim 14: namedEnv passes the named list and nothing else', () => {
  assert.deepEqual(namedEnv({ Path: 'p', UV_INDEX_URL: 'x', pip_index_url: 'y', HTTP_PROXY: 'z', SystemRoot: 'r' }, { HF_HUB_OFFLINE: '1' }, 'win32'), { PATH: 'p', SYSTEMROOT: 'r', HF_HUB_OFFLINE: '1' });
});

test('claim 14: uvArgs holds the isolation flags on every call that reads an index', () => {
  for (const args of [uvArgs.venv('v'), uvArgs.install('p', 'l'), uvArgs.cacheDir()]) assert.ok(args.includes('--no-config'));
  for (const args of [uvArgs.venv('v'), uvArgs.install('p', 'l')]) assert.ok(args.includes('--index-url'));
  // uv refuses --managed-python with --python-preference, so each call holds one of the two, never neither.
  assert.ok(uvArgs.venv('v').includes('--managed-python') && !uvArgs.venv('v').includes('--python-preference'));
  assert.ok(uvArgs.install('p', 'l').includes('only-managed'));
  assert.ok(uvArgs.venv('v').includes('3.12.12'));
});

test('claim 14: the hosts the plan shows include every origin and every redirect host a download may touch', () => {
  const shown = new Set(HOSTS);
  for (const s of Object.values(SOURCES)) for (const h of [new URL(s.origin).hostname, ...(s.redirects ?? [])]) assert.ok(shown.has(h), h);
});

test('claim 14: the real table holds no .bz2, only https sources, full commits and 64-hex hashes', () => {
  for (const g of FILES) {
    assert.ok(Object.hasOwn(SOURCES, g.src));
    if (g.src === 'hf') assert.match(g.base, /\/resolve\/[0-9a-f]{40}\/$/);
    for (const [file, size, hash] of g.files as [string, number, string][]) {
      assert.ok(!file.endsWith('.bz2'));
      assert.ok(Number.isInteger(size) && size >= 0);
      assert.match(hash, /^[0-9a-f]{64}$/);
    }
  }
  for (const a of ARCHIVES) {
    assert.ok(a.url.endsWith('.tgz') && !a.url.endsWith('.bz2'));
    assert.match(a.sha256, /^[0-9a-f]{64}$/);
    assert.ok(a.sha512.length === 88);
  }
  for (const s of Object.values(SOURCES)) assert.ok(s.origin.startsWith('https://') && s.redirects.every(h => /^[a-z0-9.-]+$/.test(h)));
  for (const lock of Object.values(LOCKS)) assert.ok(readFileSync(new URL(`../skills/incantation/scripts/runtime/${lock}`, import.meta.url), 'utf8').includes('--hash=sha256:'));
});

test('claim 15: plan prints each part\'s state and size and whether uv was found, and sets ok false without uv', async () => {
  const f = fixture();
  try {
    const withUv = planRuntime({ home: f.home, platform, arch, uv: UV, pins: PINS });
    assert.equal(withUv.ok, true);
    assert.ok(withUv.lines.some(l => /^addon missing \d+ MB$/.test(l)));
    assert.ok(withUv.lines.includes('uv found'));
    assert.ok(withUv.lines.some(l => l.startsWith('total download ') && l.includes('peak disk') && l.includes('at 10 MB/s')));
    // The plan names exactly the table's hosts, as whole words and in order.
    assert.deepEqual(withUv.lines.find(l => l.startsWith('hosts '))?.split(' ').slice(1), [...HOSTS]);
    const without = planRuntime({ home: f.home, platform, arch, uv: null, pins: PINS });
    assert.equal(without.ok, false);
    assert.ok(without.lines.includes('uv not found') && without.lines.includes('python skipped no uv') && without.lines.includes('turn skipped no uv') && without.lines.includes('phonon skipped no uv'));
    assert.ok(without.lines.some(l => /uv is required/.test(l)));
    await install(f);
    assert.ok(planRuntime({ home: f.home, platform, arch, uv: UV, pins: PINS }).lines.some(l => /^hearing present \d+ MB$/.test(l)));
  } finally {
    f.remove();
  }
});

// Holds incantation C43.
test('claim 15: with no uv or too little disk, install refuses early via log with code 1 and downloads nothing', async () => {
  const f = fixture();
  try {
    const log: Asked[] = [];
    const logged: string[] = [];
    const { lines, code } = await install(f, { pathValue: '', transport: fakeTransport(served(), log), log: (l: string) => logged.push(l) });
    assert.equal(code, 1);
    assert.deepEqual(lines, ['python failed no uv']);
    assert.deepEqual(logged, ['python failed no uv']);
    assert.equal(log.length, 0, 'nothing downloaded when uv is missing');
    assert.equal(existsSync(partialDir(f.home)), false, 'runtime.partial not created');
    assert.equal(existsSync(join(runtimeDir(f.home), 'parakeet')), false);
    const g = fixture();
    try {
      const shortLog: string[] = [];
      const short = await install(g, { free: () => 10, transport: fakeTransport(served(), log), log: (l: string) => shortLog.push(l) });
      assert.equal(short.code, 1);
      assert.match(short.lines[0], /not enough free disk space/);
      assert.deepEqual(shortLog, short.lines);
      assert.equal(existsSync(join(runtimeDir(g.home), 'parakeet')), false);
    } finally {
      g.remove();
    }
  } finally {
    f.remove();
  }
});

test('claim 15: verify re-hashes (a same-size change is caught); the guard check sees a missing or short file but not a same-size change', async () => {
  const f = fixture();
  try {
    await install(f);
    const target = join(runtimeDir(f.home), 'parakeet', 'enc.bin');
    writeFileSync(target, Buffer.from('ENCODER BYTES'));
    assert.equal(partState(f.home, 'hearing', KEY, PINS), 'ok', 'the start check reads sizes only');
    const v = verifyRuntime({ home: f.home, platform, arch, pins: PINS });
    assert.ok(v.lines.includes('hearing failed enc.bin'), v.lines.join(' | '));
    assert.equal(v.code, 1);
    writeFileSync(target, Buffer.from('short'));
    assert.equal(partState(f.home, 'hearing', KEY, PINS), 'damaged');
    rmSync(target);
    assert.deepEqual(checkRuntime(f.home, KEY, PINS).damaged, ['hearing']);
    assert.equal(checkRuntime(f.home, KEY, PINS).ok, false);
  } finally {
    f.remove();
  }
});

test('claim 15: all six runtime parts are required by checkRuntime', async () => {
  const f = fixture();
  try {
    for (const [part, folder] of [['addon', 'node_modules'], ['hearing', 'parakeet'], ['detector', 'vad'], ['python', 'py'], ['turn', 'smart-turn'], ['phonon', 'hf']]) {
      await install(f);
      assert.equal(checkRuntime(f.home, KEY, PINS).ok, true, `${part}: the whole runtime is there`);
      rmSync(join(runtimeDir(f.home), folder), { recursive: true });
      assert.equal(checkRuntime(f.home, KEY, PINS).states[part], part === 'python' ? 'damaged' : 'absent');
      assert.equal(checkRuntime(f.home, KEY, PINS).ok, false, `runtime requires ${part}`);
    }
  } finally {
    f.remove();
  }
});

test('claim 15: nothing installed reads as absent for every part, and nothing is damaged', () => {
  const f = fixture();
  try {
    const c = checkRuntime(f.home, KEY, PINS);
    assert.deepEqual(c.damaged, []);
    assert.ok(Object.values(c.states).every(s => s === 'absent'));
    assert.equal(c.ok, false);
    assert.equal(readdirSync(join(f.home, '.grimoire', 'incantation')).includes('runtime'), false);
  } finally {
    f.remove();
  }
});

// ---- platforms (GRIM-56) -------------------------------------------------

const LOCK_TEXT = (name: string) => readFileSync(new URL(`../skills/incantation/scripts/runtime/${name}`, import.meta.url), 'utf8');
const pinned = (text: string) => [...text.matchAll(/^([a-z0-9-]+)==(\S+) \\$/gm)].map(m => `${m[1]}==${m[2]}`);
// A lock's pins and hashes, by package, with uv's "via" comments dropped.
const lockBody = (text: string) => {
  const out = new Map();
  let pkg = null;
  for (const line of text.split('\n')) {
    const head = line.match(/^([a-z0-9-]+==\S+) \\$/);
    if (head) out.set((pkg = head[1]), []);
    else if (pkg && /--hash=sha256:/.test(line)) out.get(pkg).push(line.trim().replace(/ \\$/, ''));
  }
  return out;
};

test('GRIM-56: every platform with a lock has a pinned addon, and the locks pin the same packages bar the Intel Mac onnxruntime', () => {
  assert.deepEqual(Object.keys(LOCKS).sort(), ['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64', 'win32-x64']);
  for (const key of Object.keys(LOCKS)) assert.ok(ARCHIVES.some(a => a.platform === key), `no addon pinned for ${key}`);
  const base = lockBody(LOCK_TEXT(LOCKS['linux-x64']));
  assert.ok(base.has('onnxruntime==1.32.0'));
  for (const key of ['win32-x64', 'linux-arm64', 'darwin-arm64']) assert.deepEqual(lockBody(LOCK_TEXT(LOCKS[key as keyof typeof LOCKS])), base, key);
  const intel = lockBody(LOCK_TEXT(LOCKS['darwin-x64']));
  for (const [p, hashes] of base) if (!p.startsWith('onnxruntime==')) assert.deepEqual(intel.get(p), hashes, p);
  const name = (p: any) => p.split('==')[0];
  const added = pinned(LOCK_TEXT(LOCKS['darwin-x64'])).filter(p => !base.has(p)).map(name).sort();
  assert.deepEqual(added, ['coloredlogs', 'humanfriendly', 'mpmath', 'onnxruntime', 'sympy']);
  assert.ok(intel.has('onnxruntime==1.23.2'));
});

test('GRIM-56: on Apple Silicon, Intel macOS and Linux ARM the plan holds the whole 6-part runtime', () => {
  const f = fixture();
  try {
    for (const [p, a, release] of [['darwin', 'arm64', '23.0.0'], ['darwin', 'x64', '22.6.0'], ['linux', 'arm64', '6.8.0']]) {
      const plan = planRuntime({ home: f.home, platform: p, arch: a, release, uv: UV });
      assert.equal(plan.ok, true, `${p}-${a}`);
      for (const part of ['addon', 'hearing', 'detector', 'python', 'turn', 'phonon']) assert.ok(plan.lines.some(l => new RegExp(`^${part} missing \\d+ MB$`).test(l)), `${p}-${a} ${part}: ${plan.lines.join(' | ')}`);
    }
  } finally {
    f.remove();
  }
});

test('GRIM-56: below the wheels\' macOS floor the plan marks ok false, names the floor and its upstream reason, and plans no turn or Phonon model', () => {
  const f = fixture();
  try {
    for (const [a, release, floor, why] of [['arm64', '22.6.0', 'macOS 14', /onnxruntime 1\.32\.0/], ['x64', '21.6.0', 'macOS 13', /onnxruntime 1\.23\.2/]] satisfies [string, string, string, RegExp][]) {
      const plan = planRuntime({ home: f.home, platform: 'darwin', arch: a, release, uv: UV });
      assert.equal(plan.ok, false);
      const py = plan.lines.find(l => l.startsWith('python '));
      assert.ok(py!.startsWith(`python unavailable needs ${floor}: `) && why.test(py!), py);
      assert.ok(plan.lines.includes('turn skipped no python layer') && plan.lines.includes('phonon skipped no python layer'), plan.lines.join(' | '));
      assert.ok(plan.lines.some(l => /^addon missing \d+ MB$/.test(l)));
    }
  } finally {
    f.remove();
  }
});

test('GRIM-56: Windows on ARM and unsupported platforms set ok false and say why the addon or Python is missing without suggesting Voicebox', () => {
  const f = fixture();
  try {
    const arm = planRuntime({ home: f.home, platform: 'win32', arch: 'arm64', uv: UV });
    assert.equal(arm.ok, false);
    assert.ok(arm.lines.some(l => /^addon unavailable sherpa-onnx-node \S+ publishes no Windows on ARM addon$/.test(l)), arm.lines.join(' | '));
    const bsd = planRuntime({ home: f.home, platform: 'freebsd', arch: 'x64', uv: UV });
    assert.equal(bsd.ok, false);
    assert.ok(bsd.lines.some(l => /^addon unavailable sherpa-onnx-node \d\S* publishes no addon for freebsd-x64$/.test(l)), bsd.lines.join(' | '));
    assert.ok(bsd.lines.includes('python unavailable no pinned wheels for freebsd-x64'), bsd.lines.join(' | '));
  } finally {
    f.remove();
  }
});

// Holds incantation C43.
test('GRIM-56: install below the floor or on an unsupported platform refuses early via log without downloading anything', async () => {
  const f = fixture();
  try {
    const calls: any[] = [];
    const log: Asked[] = [];
    const logged: string[] = [];
    const floor = { [KEY]: { release: 99, name: 'Test OS 99', why: 'the test wheel needs it' } };
    const { lines, code } = await install(f, { pins: { ...PINS, PYTHON_FLOOR: floor }, release: '20.1.0', runUv: fakeUv(calls), transport: fakeTransport(served(), log), log: (l: string) => logged.push(l) });
    assert.equal(code, 1);
    assert.deepEqual(lines, ['python failed needs Test OS 99: the test wheel needs it']);
    assert.deepEqual(logged, lines);
    assert.equal(log.length, 0);
    assert.equal(calls.length, 0);
    // With no uv as well, the floor is still the reason given.
    const h = fixture();
    try {
      const noUv = await install(h, { pins: { ...PINS, PYTHON_FLOOR: floor }, release: '20.1.0', pathValue: '' });
      assert.equal(noUv.code, 1);
      assert.deepEqual(noUv.lines, ['python failed needs Test OS 99: the test wheel needs it']);
    } finally {
      h.remove();
    }
    // Unsupported addon platform refuses with addon failed before anything downloads.
    const arm = fixture();
    try {
      const armRes = await install(arm, { platform: 'win32', arch: 'arm64', transport: fakeTransport(served(), log) });
      assert.equal(armRes.code, 1);
      assert.ok(armRes.lines[0].startsWith('addon failed '));
      assert.equal(log.length, 0);
    } finally {
      arm.remove();
    }
    // At the floor, the same table installs the Python layer and full runtime.
    const g = fixture();
    try {
      const at = await install(g, { pins: { ...PINS, PYTHON_FLOOR: floor }, release: '99.0.0', runUv: fakeUv(calls) });
      assert.equal(at.code, 0);
      assert.ok(at.lines.includes('python ok'), at.lines.join(' | '));
      assert.ok(calls.some(c => c.args[0] === 'pip'));
    } finally {
      g.remove();
    }
  } finally {
    f.remove();
  }
});

// ---- the hearing model (incantation C59) -------------------------------

const COHERE = { 'tokenizer.json': Buffer.from('{"model":{}}'), 'onnx/enc.onnx': Buffer.from('cohere encoder') };
const PINS_BOTH = { ...PINS, FILES: [...PINS.FILES, { part: 'hearing', model: 'cohere', src: 'hf', base: '/o/c/resolve/abc/', dest: 'cohere-nano/', files: rows(COHERE) }] } as unknown as Pins;
function servedBoth() {
  const m = served();
  for (const [f, d] of Object.entries(COHERE)) m.set(`huggingface.co/o/c/resolve/abc/${f}`, d);
  return m;
}

test('incantation C59: the real table holds one hearing group per model, Cohere\'s at a full commit with its five files', () => {
  const hearing = FILES.filter(g => g.part === 'hearing');
  assert.deepEqual(hearing.map(g => g.model).sort(), ['cohere', 'parakeet']);
  const cohere = hearing.find(g => g.model === 'cohere');
  assert.equal(cohere!.base, '/onnx-community/cohere-transcribe-2.0-nano-ONNX/resolve/772ddbc4c50b683b944afd58dc48e1bbc9040797/');
  assert.equal(cohere!.dest, 'cohere-nano/');
  assert.deepEqual(cohere!.files, [
    ['tokenizer.json', 1816684, 'e1d0e811976d86979b8d4320d26b52c626b45588b1d9bb39846613bdb054fee5'],
    ['onnx/encoder_model_q4.onnx', 963817, '785079b9d128be0c60875457f9d532d54a3877f9872a508618951c5806341030'],
    ['onnx/encoder_model_q4.onnx_data', 423022036, '455bd3e0856f847048a851f46bdbd1ae1b4e270ba2b1f0e9268bfc94a5e4cfaa'],
    ['onnx/decoder_model_merged_q4.onnx', 231730, '4cfefda868de8c21a6dc61f1b02866fa9a6a2a6adc665f3fa2ed7d7d4aae2a87'],
    ['onnx/decoder_model_merged_q4.onnx_data', 119590912, 'f16753ba8f7be5743b85430768d2f956aee6cf88bd16ca858e2234488a385a67'],
  ]);
});

test('incantation C59: with no model named, a table holding both models installs, plans and checks Parakeet alone', async () => {
  const f = fixture();
  try {
    const { code } = await install(f, { pins: PINS_BOTH, transport: fakeTransport(servedBoth()) });
    assert.equal(code, 0);
    assert.ok(existsSync(join(runtimeDir(f.home), 'parakeet', 'enc.bin')));
    assert.equal(existsSync(join(runtimeDir(f.home), 'cohere-nano')), false);
    assert.equal(checkRuntime(f.home, KEY, PINS_BOTH).ok, true);
    assert.ok(planRuntime({ home: f.home, platform, arch, uv: UV, pins: PINS_BOTH }).lines.some(l => /^hearing present \d+ MB$/.test(l)));
  } finally {
    f.remove();
  }
});

test('incantation C59: with Cohere named, the hearing part is Cohere\'s files alone, and Parakeet\'s are neither needed nor touched', async () => {
  const f = fixture();
  try {
    const log: Asked[] = [];
    const plan = planRuntime({ home: f.home, platform, arch, uv: UV, pins: PINS_BOTH, hearing: 'cohere' });
    const bytes = Object.values(COHERE).reduce((n, d) => n + d.length, 0);
    assert.ok(plan.lines.includes(`hearing missing ${Math.max(1, Math.ceil(bytes / 1e6))} MB`));
    const { code } = await install(f, { pins: PINS_BOTH, hearing: 'cohere', transport: fakeTransport(servedBoth(), log) });
    assert.equal(code, 0);
    assert.ok(existsSync(join(runtimeDir(f.home), 'cohere-nano', 'onnx', 'enc.onnx')));
    assert.equal(existsSync(join(runtimeDir(f.home), 'parakeet')), false, 'Parakeet is not fetched');
    assert.ok(!log.some(r => r.path.startsWith('/o/p/')), 'no request for Parakeet');
    assert.equal(checkRuntime(f.home, KEY, PINS_BOTH, 'cohere').ok, true);
    assert.equal(checkRuntime(f.home, KEY, PINS_BOTH).ok, false, 'Parakeet is still absent');
    assert.ok(verifyRuntime({ home: f.home, platform, arch, pins: PINS_BOTH, hearing: 'cohere' }).lines.includes('hearing ok'));
    // Back to Parakeet: Cohere's files stay as they were.
    await install(f, { pins: PINS_BOTH, transport: fakeTransport(servedBoth()) });
    assert.equal(checkRuntime(f.home, KEY, PINS_BOTH).ok, true);
    assert.equal(checkRuntime(f.home, KEY, PINS_BOTH, 'cohere').ok, true, 'Cohere is kept');
    // A Cohere file short on disk is damage to the hearing part only when Cohere is the model.
    writeFileSync(join(runtimeDir(f.home), 'cohere-nano', 'tokenizer.json'), '{');
    assert.equal(partState(f.home, 'hearing', KEY, PINS_BOTH, 'cohere'), 'damaged');
    assert.equal(partState(f.home, 'hearing', KEY, PINS_BOTH), 'ok');
  } finally {
    f.remove();
  }
});

test('incantation C58: the install fetches the voice before the hearing model, and the plan keeps its order', async () => {
  const f = fixture();
  try {
    const { lines, code } = await install(f);
    assert.equal(code, 0);
    const done = lines.filter(l => / ok$/.test(l)).map(l => l.split(' ')[0]);
    assert.deepEqual(done, ['addon', 'detector', 'python', 'phonon', 'turn', 'hearing']);
    const planned = planRuntime({ home: f.home, platform, arch, uv: UV, pins: PINS }).lines.filter(l => / present /.test(l)).map(l => l.split(' ')[0]);
    assert.deepEqual(planned, ['addon', 'hearing', 'detector', 'python', 'turn', 'phonon']);
  } finally {
    f.remove();
  }
});

test('incantation C65: a part that gained a pinned file fetches that file alone, keeps the ones on disk after hashing them again, and the plan sizes it by what it fetches', async () => {
  const f = fixture();
  try {
    await install(f);
    const voice = Buffer.alloc(2_000_000, 7);
    const phonon = PINS.FILES.find(g => g.part === 'phonon');
    const grown = { ...PINS, FILES: PINS.FILES.map(g => (g === phonon ? { ...g, files: [...g.files, ['voices/b.safetensors', voice.length, sha256(voice)]] } : g)) } as unknown as Pins;
    assert.equal(partState(f.home, 'phonon', KEY, grown), 'damaged', 'the guard sees the part as incomplete');
    const plan = planRuntime({ home: f.home, platform, arch, uv: UV, pins: grown });
    assert.ok(plan.lines.includes('phonon missing 2 MB'), plan.lines.join('\n'));
    assert.ok(plan.lines.includes('hearing present 1 MB'));
    assert.match(plan.lines.find(l => l.startsWith('total download '))!, /^total download 2 MB, /);
    const map = served();
    map.set(`huggingface.co${phonon!.base}voices/b.safetensors`, voice);
    const log: Asked[] = [];
    const { code, lines } = await install(f, { pins: grown, transport: fakeTransport(map, log) });
    assert.equal(code, 0, lines.join('\n'));
    assert.deepEqual(log.map(l => l.path), [`${phonon!.base}voices/b.safetensors`], 'only the new file is fetched');
    const dest = join(runtimeDir(f.home), ...phonon!.dest.split('/'));
    assert.equal(readFileSync(join(dest, 'model.safetensors'), 'utf8'), 'phonon', 'the kept file is in place');
    assert.equal(readFileSync(join(dest, 'voices', 'b.safetensors')).length, voice.length);
    assert.equal(checkRuntime(f.home, KEY, grown).ok, true);
  } finally {
    f.remove();
  }
});

test('incantation C65: the real table pins the file of every English voice offered, from Phonon\'s voice catalog at its full commit, and the Phonon part is about 113 MB', () => {
  const catalog = FILES.find(g => g.part === 'phonon' && g.base.startsWith('/gradium/phonon-voices/'));
  assert.equal(catalog!.base, '/gradium/phonon-voices/resolve/da6c9ec0d47be8df5c87c730a3aa97187f3229c3/');
  const pinned = new Set(catalog!.files.map(([file]) => file));
  assert.ok(pinned.has('voices.jsonl'));
  assert.equal(Object.keys(VOICES).length, 37);
  for (const id of Object.keys(VOICES)) assert.ok(pinned.has(`voices/${phononVoiceId(id)}.safetensors`), id);
  assert.equal(catalog!.files.length, 38, 'the catalog and one file per voice offered, nothing more');
  // Everly's file is required with the catalog; every other voice's is optional, so an install with Everly alone works.
  assert.deepEqual(catalog!.files.filter(r => r[3] !== true).map(([file]) => file), ['voices.jsonl', `voices/${phononVoiceId('everly')}.safetensors`]);
  assert.ok(catalog!.files.filter(r => r[3] === true).length === 36);
  assert.equal(Math.ceil(specOf('phonon', 'win32-x64').bytes / 1_000_000), 113);
});

// GRIM-388: the test table with Phonon's other voices as optional files, served beside the required ones.
const OPTIONAL = { 'voices/z.safetensors': Buffer.alloc(1_500_000, 3), 'voices/y.safetensors': Buffer.from('y voice') };
const PHONON = PINS.FILES.find(g => g.part === 'phonon');
const PINS_OPT = { ...PINS, FILES: PINS.FILES.map(g => (g === PHONON ? { ...g, files: [...g.files, ...Object.entries(OPTIONAL).map(([f, d]) => [f, d.length, sha256(d), true])] } : g)) } as unknown as Pins;
function servedOpt() {
  const m = served();
  for (const [f, d] of Object.entries(OPTIONAL)) m.set(`huggingface.co${PHONON!.base}${f}`, d);
  return m;
}

test('incantation C65: an install with no optional voice works as before; the plan says what the voices would add, and an install fetches them alone', async () => {
  const f = fixture();
  try {
    await install(f); // today's install: the table had no optional file
    assert.equal(checkRuntime(f.home, KEY, PINS_OPT).ok, true, 'the guard needs no optional voice');
    assert.equal(partState(f.home, 'phonon', KEY, PINS_OPT), 'ok');
    assert.deepEqual(verifyRuntime({ home: f.home, platform, arch, pins: PINS_OPT }).code, 0, 'an optional file not on disk is not a fault');
    const plan = planRuntime({ home: f.home, platform, arch, uv: UV, pins: PINS_OPT });
    assert.ok(plan.lines.includes('phonon present 2 MB') && plan.lines.includes('phonon optional missing 2 MB'), plan.lines.join('\n'));
    assert.match(plan.lines.find(l => l.startsWith('total download '))!, /^total download 2 MB, /);
    const log: Asked[] = [];
    const { code } = await install(f, { pins: PINS_OPT, transport: fakeTransport(servedOpt(), log) });
    assert.equal(code, 0);
    assert.deepEqual(log.map(l => l.path).sort(), Object.keys(OPTIONAL).map(n => `${PHONON!.base}${n}`).sort(), 'only the optional voices are fetched');
    assert.ok(!planRuntime({ home: f.home, platform, arch, uv: UV, pins: PINS_OPT }).lines.some(l => l.includes('optional')));
    // A voice file that is there is checked as any other.
    writeFileSync(join(runtimeDir(f.home), ...PHONON!.dest.split('/'), 'voices', 'y.safetensors'), 'Y VOICE');
    assert.deepEqual(verifyRuntime({ home: f.home, platform, arch, pins: PINS_OPT }).lines.find(l => l.startsWith('phonon')), 'phonon failed voices/y.safetensors');
  } finally {
    f.remove();
  }
});

test('incantation C65: fetchOptional brings one optional voice, checked, and nothing else; it refuses a required file and a part not on disk', async () => {
  const f = fixture();
  try {
    const log: Asked[] = [];
    const one = (file: string) => fetchOptional({ home: f.home, platform, arch, part: 'phonon', file, pins: PINS_OPT, transport: fakeTransport(servedOpt(), log) });
    assert.equal(await one('voices/y.safetensors'), false, 'Phonon is not on disk');
    assert.deepEqual(log, []);
    await install(f);
    assert.equal(await one('model.safetensors'), false, 'a required file is the install\'s');
    assert.equal(await one('voices/../model.safetensors'), false);
    assert.deepEqual(log, []);
    assert.equal(await one('voices/y.safetensors'), true);
    assert.deepEqual((log as Asked[]).map(l => l.path), [`${PHONON!.base}voices/y.safetensors`]);
    const dir = join(runtimeDir(f.home), ...PHONON!.dest.split('/'), 'voices');
    assert.deepEqual(readdirSync(dir), ['y.safetensors'], 'in place, and no partial file left');
    assert.equal(await one('voices/y.safetensors'), true, 'one already there');
    assert.equal(log.length, 1, 'is not fetched again');
    const bad = servedOpt();
    bad.set(`huggingface.co${PHONON!.base}voices/z.safetensors`, Buffer.alloc(1_500_000, 4));
    assert.equal(await fetchOptional({ home: f.home, platform, arch, part: 'phonon', file: 'voices/z.safetensors', pins: PINS_OPT, transport: fakeTransport(bad) }), false, 'bytes that miss the pin are refused');
    assert.deepEqual(readdirSync(dir), ['y.safetensors'], 'and leave nothing behind');
  } finally {
    f.remove();
  }
});
