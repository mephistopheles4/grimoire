// The runtime and its installer (docs/spec/incantation/03-modules.md to S13.12). The
// runtime is one folder, ~/.grimoire/incantation/runtime/, held to the state
// folder's rules. Everything in it comes from the table in pins.mjs: fetched
// whole into runtime.partial/, checked against its size and sha256, and only
// then renamed into place. Nothing fetched is loaded or run before every pin of
// its part has passed. Node built-ins only; the one other program it runs is
// the person's own `uv`.
//
// Nothing here reads the environment: the home folder, the platform, the PATH
// value and the start folder come in from the caller, as does the transport, so
// a test runs it against a fake server.

import { createHash } from 'node:crypto';
import { closeSync, constants as fsConstants, copyFileSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, statfsSync, writeSync } from 'node:fs';
import { request as httpsRequest, Agent } from 'node:https';
import { release as osRelease } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { resolveRecorder } from '../capture/ffmpeg.mjs';
import { ensureFolder, stateDir, writeWhole } from '../lib.mjs';
import { ARCHIVES, FILES, GAPS, HOSTS, LOCKS, PYTHON, PYTHON_FLOOR, SOURCES } from './pins.mjs';

// The table a call reads; a test hands in a small one of its own.
const PINS = Object.freeze({ ARCHIVES, FILES, LOCKS, PYTHON_FLOOR, GAPS });

export const PARTS = Object.freeze(['addon', 'hearing', 'detector', 'python', 'turn', 'phonon']);
// The order the install fetches them: the voice before the hearing model, so the wizard's Play works
// early (incantation C58). The plan keeps PARTS' order.
export const INSTALL_ORDER = Object.freeze(['addon', 'detector', 'python', 'phonon', 'turn', 'hearing']);

// The hearing part's models (incantation C59). The first is the one a setup
// that names none hears with.
export const HEARING = Object.freeze(['parakeet', 'cohere']);
const modelOf = hearing => {
  if (!HEARING.includes(hearing)) throw new Error('hearing');
  return hearing;
};

// The estimated download of the Python layer: its wheels and uv's CPython. The
// wheels are pinned by hash in the lock files, not by size, so this is a figure
// for the plan only.
export const PYTHON_BYTES = 190_000_000;
export const RATE_BYTES_PER_S = 10_000_000; // the plan's expected time is at 10 MB/s
const MANIFEST = 'py.manifest.json';
const MAX_REDIRECTS = 4;

// What a worker or uv is given of the environment, by name. Nothing else
// passes: no UV_*, PIP_* or proxy variable, no token (S13.11).
const ENV_NAMES = ['PATH', 'SYSTEMROOT', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'LOCALAPPDATA'];

export const runtimeDir = home => join(stateDir(home), 'runtime');
export const partialDir = home => join(stateDir(home), 'runtime.partial');
export const platformKey = (platform, arch) => `${platform}-${arch}`;
export const pythonExe = (home, platform = process.platform) => join(runtimeDir(home), 'py', ...(platform === 'win32' ? ['Scripts', 'python.exe'] : ['bin', 'python']));

/** The environment a worker or uv runs with: the named list from `env`, matched
 *  without regard to case on Windows, plus `extra`. */
export function namedEnv(env, extra = {}, platform = process.platform) {
  const out = {};
  for (const name of ENV_NAMES) {
    const key = Object.keys(env).find(k => (platform === 'win32' ? k.toLowerCase() === name.toLowerCase() : k === name));
    if (key !== undefined && typeof env[key] === 'string') out[name] = env[key];
  }
  return { ...out, ...extra };
}

/** A worker's environment: the named list, offline Hugging Face, the runtime's own cache. */
export const workerEnv = (home, env = process.env, platform = process.platform) =>
  namedEnv(env, { HF_HUB_OFFLINE: '1', HF_HOME: join(runtimeDir(home), 'hf') }, platform);

// ---- the table, by part --------------------------------------------------

const encodePath = p => p.split('/').map(encodeURIComponent).join('/');

/** What a part holds on this platform: `units` (a folder renamed into place as
 *  one piece, with its files), each file as { rel, size, sha256 } under the
 *  runtime folder, and where it comes from. `supported` is false when no pinned
 *  build exists for the platform. */
export function specOf(part, key, pins = PINS, hearing = HEARING[0]) {
  if (part === 'addon') {
    const archives = pins.ARCHIVES.filter(a => a.platform === null || a.platform === key);
    const supported = archives.some(a => a.platform === key);
    const units = archives.map(a => ({
      dest: a.dest,
      archive: a,
      files: a.files.map(([f, size, sha256]) => ({ rel: `${a.dest}/${f}`, file: f, size, sha256 })),
    }));
    return { supported, units, bytes: archives.reduce((n, a) => n + a.size, 0) };
  }
  if (part === 'python') {
    return { supported: Object.hasOwn(pins.LOCKS, key), units: [], bytes: PYTHON_BYTES };
  }
  const model = part === 'hearing' ? modelOf(hearing) : null;
  const groups = pins.FILES.filter(g => g.part === part && (model === null || (g.model ?? HEARING[0]) === model));
  const units = groups.map(g => ({
    dest: g.dest.replace(/\/$/, ''),
    group: g,
    // A fourth element, true, makes a file optional: the guard and a part's state read only the required ones.
    files: g.files.map(([f, size, sha256, optional]) => ({ rel: `${g.dest}${f}`, file: f, size, sha256, optional: optional === true })),
  }));
  return { supported: true, units, bytes: units.reduce((n, u) => n + u.files.reduce((m, f) => m + f.size, 0), 0) };
}

/** Why the platform has no pinned addon, with the upstream reason. */
export function addonGap(key, pins = PINS) {
  if (pins.GAPS?.[key]?.addon) return pins.GAPS[key].addon;
  const node = pins.ARCHIVES.find(a => a.platform === null);
  const version = node?.url.match(/-(\d[^/]*)\.tgz$/)?.[1];
  return `${node ? [node.name, version].filter(Boolean).join(' ') : 'the addon'} publishes no addon for ${key}`;
}

/** Why the Python layer cannot install here, or null when it can: no lock for
 *  the platform, or an OS older than its wheels' floor. `release` is
 *  `os.release()`'s answer. */
export function pythonGap(key, release, pins = PINS) {
  if (!Object.hasOwn(pins.LOCKS, key)) return pins.GAPS?.[key]?.python ?? `no pinned wheels for ${key}`;
  const floor = pins.PYTHON_FLOOR?.[key];
  if (floor && !(Number.parseInt(String(release), 10) >= floor.release)) return `needs ${floor.name}: ${floor.why}`;
  return null;
}

export const mb = bytes => Math.max(1, Math.ceil(bytes / 1_000_000));

/** The bytes a missing part still fetches: a pinned file already on disk at its pinned size is kept, not
 *  fetched again (the install re-hashes it), so a part that gained files, such as Phonon's English voices,
 *  fetches only those. An archive and the Python layer are fetched whole. */
function fetchBytes(home, part, spec) {
  if (part === 'addon' || part === 'python') return spec.bytes;
  const root = runtimeDir(home);
  return spec.units.reduce((n, u) => n + u.files.reduce((m, f) => m + (sizeOf(join(root, ...f.rel.split('/'))) === f.size ? 0 : f.size), 0), 0);
}

// ---- state of a part on disk --------------------------------------------

export const sizeOf = p => {
  try {
    const st = lstatSync(p);
    return st.isFile() && !st.isSymbolicLink() ? st.size : -1;
  } catch {
    return -1;
  }
};

function readManifest(home) {
  try {
    const m = JSON.parse(readFileSync(join(runtimeDir(home), MANIFEST), 'utf8'));
    return Array.isArray(m?.files) ? m : null;
  } catch {
    return null;
  }
}

/** `absent`, `ok` or `damaged` for a part, by presence and pinned size alone
 *  (the guard's check; `verify` re-hashes). A file that is a link is damage. */
export function partState(home, part, key, pins = PINS, hearing = HEARING[0]) {
  const root = runtimeDir(home);
  if (part === 'python') {
    const m = readManifest(home);
    const exe = existsSync(join(root, 'py'));
    if (!m && !exe) return 'absent';
    if (!m) return 'damaged';
    return m.files.every(([rel, size]) => sizeOf(join(root, 'py', ...rel.split('/'))) === size) ? 'ok' : 'damaged';
  }
  const { units } = specOf(part, key, pins, hearing);
  let any = false;
  let bad = false;
  for (const u of units) {
    for (const f of u.files) {
      if (f.optional) continue;
      const got = sizeOf(join(root, ...f.rel.split('/')));
      if (got !== -1) any = true;
      if (got !== f.size) bad = true;
    }
  }
  return !any ? 'absent' : bad ? 'damaged' : 'ok';
}

/** The files of a part on disk at their pinned size, by their name in the table (`voices/<id>.safetensors`). */
export function filesHere(home, part, key, pins = PINS, hearing = HEARING[0]) {
  const root = runtimeDir(home);
  return new Set(specOf(part, key, pins, hearing).units.flatMap(u => u.files).filter(f => sizeOf(join(root, ...f.rel.split('/'))) === f.size).map(f => f.file));
}

/** The guard's check: each part that is installed but short or changed in
 *  size, and whether every required part of the runtime is there. */
export function checkRuntime(home, key, pins = PINS, hearing = HEARING[0]) {
  const states = Object.fromEntries(PARTS.map(p => [p, partState(home, p, key, pins, hearing)]));
  const damaged = PARTS.filter(p => states[p] === 'damaged');
  return { states, damaged, ok: PARTS.every(p => states[p] === 'ok') };
}

// ---- finding uv ----------------------------------------------------------

/** The person's own `uv`, found as the recorder is: absolute PATH entries only,
 *  never the working folder nor the folder Claude Code started in, unless
 *  that folder is the home folder or holds it. */
export function findUv({ platform, pathValue, startDir, home, fs }) {
  return resolveRecorder({ platform, pathValue, startDir, home, fs, name: platform === 'win32' ? 'uv.exe' : 'uv' });
}

// ---- the plan ------------------------------------------------------------

/** The plan, as lines: each part's state and download size, whether uv was
 *  found, whether the runtime can install here (`ok`), the total, the peak
 *  disk use and the time at 10 MB/s, and every host that will be contacted. */
export function planRuntime({ home, platform, arch, uv, release = osRelease(), pins = PINS, hearing = HEARING[0] }) {
  const key = platformKey(platform, arch);
  modelOf(hearing);
  const noPython = pythonGap(key, release, pins);
  const lines = [];
  let ok = true;
  let download = 0;
  let unpacked = 0;
  for (const part of PARTS) {
    const spec = specOf(part, key, pins, hearing);
    const state = partState(home, part, key, pins, hearing);
    if (part === 'addon' && !spec.supported) {
      ok = false;
      lines.push(`addon unavailable ${addonGap(key, pins)}`);
      continue;
    }
    if (part === 'python' && noPython) {
      ok = false;
      lines.push(`python unavailable ${noPython}`);
      continue;
    }
    if ((part === 'turn' || part === 'phonon') && noPython) {
      ok = false;
      lines.push(`${part} skipped no python layer`);
      continue;
    }
    if (['python', 'turn', 'phonon'].includes(part) && !uv) {
      ok = false;
      lines.push(`${part} skipped no uv`);
      continue;
    }
    if (state === 'ok') {
      lines.push(`${part} present ${mb(spec.bytes)} MB`);
      // Optional files not on disk (Phonon's other voices): an install fetches them, and nothing needs them.
      const root = runtimeDir(home);
      const more = spec.units.flatMap(u => u.files).filter(f => f.optional && sizeOf(join(root, ...f.rel.split('/'))) !== f.size).reduce((n, f) => n + f.size, 0);
      if (more) {
        lines.push(`${part} optional missing ${mb(more)} MB`);
        download += more;
      }
      continue;
    }
    const fetch = fetchBytes(home, part, spec);
    lines.push(`${part} missing ${mb(fetch)} MB`);
    download += fetch;
    // A kept file is copied into the part's staging folder before the part moves into place.
    if (part !== 'addon' && part !== 'python') unpacked += spec.bytes - fetch;
    if (part === 'python') unpacked += PYTHON_BYTES;
    if (part === 'addon') unpacked += spec.units.reduce((n, u) => n + u.files.reduce((m, f) => m + f.size, 0), 0);
  }
  lines.push(uv ? 'uv found' : 'uv not found');
  if (!uv) {
    ok = false;
    lines.push('uv is required to install and run incantation');
  }
  lines.push(`total download ${mb(download)} MB, peak disk ${mb(download + unpacked)} MB, about ${Math.max(1, Math.ceil(download / RATE_BYTES_PER_S / 60))} min at 10 MB/s`);
  lines.push(`hosts ${HOSTS.join(' ')}`);
  return { lines, peak: download + unpacked, download, ok };
}

// ---- download ------------------------------------------------------------

/** The transport: one request, no proxy, no cookie, no token. Each call makes
 *  its own agent, which reads no proxy variable even where Node can. */
export function makeTransport(https = { request: httpsRequest, Agent }) {
  return (url, headers) =>
    new Promise((resolve, reject) => {
      const req = https.request(url, { method: 'GET', headers, agent: new https.Agent({ keepAlive: false }), timeout: 60_000 }, res => resolve({ status: res.statusCode, headers: res.headers, body: res }));
      req.on('timeout', () => req.destroy(new Error('timeout')));
      req.on('error', reject);
      req.end();
    });
}

const HEADERS = Object.freeze({ 'accept-encoding': 'identity', 'user-agent': 'incantation-installer' });

/** Fetches one URL to `out` (an absolute path), checking size and sha256 as it
 *  streams. Redirects are followed only over https and only to the hosts the
 *  source names. Resolves { ok: true } or { ok: false, why }. Never a URL in
 *  the answer. */
export async function download({ src, urlPath, size, sha256, sha512, out, transport, origins = SOURCES }) {
  const source = origins[src];
  let url = new URL(`${source.origin}${urlPath}`);
  const allowed = new Set([new URL(source.origin).host, ...source.redirects]);
  let res;
  for (let hop = 0; ; hop++) {
    if (hop > MAX_REDIRECTS) return { ok: false, why: 'redirects' };
    try {
      res = await transport(url, HEADERS);
    } catch {
      return { ok: false, why: 'network' };
    }
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      res.body?.resume?.();
      const loc = res.headers.location;
      if (!loc) return { ok: false, why: 'redirect' };
      let next;
      try {
        next = new URL(loc, url);
      } catch {
        return { ok: false, why: 'redirect' };
      }
      if (next.protocol !== 'https:' && !(origins.allowHttp && next.protocol === 'http:')) return { ok: false, why: 'redirect' };
      if (!allowed.has(next.host)) return { ok: false, why: 'redirect host' };
      url = next;
      continue;
    }
    break;
  }
  if (res.status !== 200) {
    res.body?.resume?.();
    return { ok: false, why: `status ${res.status}` };
  }
  mkdirSync(dirname(out), { recursive: true, mode: 0o700 });
  const h256 = createHash('sha256');
  const h512 = sha512 ? createHash('sha512') : null;
  let n = 0;
  const fd = openSync(out, 'wx', 0o600);
  try {
    for await (const chunk of res.body) {
      n += chunk.length;
      if (n > size) {
        res.body.destroy?.();
        return { ok: false, why: 'size' };
      }
      h256.update(chunk);
      h512?.update(chunk);
      writeSync(fd, chunk);
    }
  } catch {
    return { ok: false, why: 'network' };
  } finally {
    closeSync(fd);
  }
  if (n !== size) return { ok: false, why: 'size' };
  if (h256.digest('hex') !== sha256) return { ok: false, why: 'sha256' };
  if (h512 && h512.digest('base64') !== sha512) return { ok: false, why: 'sha512' };
  return { ok: true };
}

// ---- archives ------------------------------------------------------------

const octal = (buf, from, to) => parseInt(buf.toString('latin1', from, to).replace(/\0.*$/, '').trim() || '0', 8);

/** The regular files of a gzipped tar, as { path, data }. Refuses at once any
 *  link, device, pax header, absolute path, drive, backslash or `..`: the
 *  archive is refused whole. Folders are skipped. */
export function readTgz(tgz, { maxBytes }) {
  const buf = gunzipSync(tgz, { maxOutputLength: maxBytes });
  const files = [];
  let off = 0;
  while (off + 512 <= buf.length) {
    const head = buf.subarray(off, off + 512);
    if (head.every(b => b === 0)) break;
    const name = head.toString('latin1', 0, 100).replace(/\0.*$/, '');
    const prefix = head.toString('latin1', 345, 500).replace(/\0.*$/, '');
    const path = prefix ? `${prefix}/${name}` : name;
    const size = octal(head, 124, 136);
    const type = String.fromCharCode(head[156] || 48);
    off += 512;
    if (type !== '0' && type !== '5') throw new Error('entry');
    const parts = path.split('/');
    if (!path || path.startsWith('/') || /[\\:\0]/.test(path) || parts.some(p => p === '..' || p === '')) {
      if (!(type === '5' && path.endsWith('/') && parts.slice(0, -1).every(p => p !== '..' && p !== ''))) throw new Error('entry');
    }
    if (type === '0') {
      if (off + size > buf.length) throw new Error('entry');
      files.push({ path, data: buf.subarray(off, off + size) });
    }
    off += Math.ceil(size / 512) * 512;
  }
  return files;
}

// ---- running uv ----------------------------------------------------------

/** The arguments of each uv call. Every call holds `--no-config`, the one index
 *  and `--python-preference only-managed` (S13.11, S13.12). */
export const uvArgs = {
  // --managed-python is the strict form of only-managed and uv refuses both together.
  venv: venv => ['venv', '--no-config', '--index-url', PYTHON.index, '--managed-python', '--python', PYTHON.version, venv],
  install: (python, lock) => ['pip', 'install', '--no-config', '--index-url', PYTHON.index, '--python-preference', 'only-managed', '--require-hashes', '--only-binary', ':all:', '--no-deps', '--python', python, '-r', lock],
  cacheDir: () => ['cache', 'dir', '--no-config'],
};

// ---- helpers for the install ---------------------------------------------

const sleepSync = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
export function renameWithRetry(from, to) {
  for (let i = 0; ; i++) {
    try {
      renameSync(from, to);
      return;
    } catch (e) {
      if (i >= 4 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      sleepSync(200);
    }
  }
}

export function walkFiles(dir, base = dir, skip = n => false) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (skip(e.name)) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...walkFiles(p, base, skip));
    else if (e.isFile()) out.push(p.slice(base.length + 1).replaceAll('\\', '/'));
  }
  return out;
}

export const hashFile = path => {
  const h = createHash('sha256');
  h.update(readFileSync(path));
  return h.digest('hex');
};

/** Free bytes on the volume that holds `path`, or Infinity when unknown. */
export function freeBytes(path) {
  try {
    const s = statfsSync(path);
    return s.bavail * s.bsize;
  } catch {
    return Infinity;
  }
}

const safeRel = rel => rel.split('/').every(p => p && p !== '..' && !/[\\:\0]/.test(p));

// ---- the install ---------------------------------------------------------

/** Installs the runtime. `o`: home, platform, arch, pathValue, startDir, env,
 *  transport, runUv (file, args, { cwd, env }) -> { code, stdout }, fs (for
 *  finding uv), free (bytes), log (a line at a time, as each part finishes).
 *  Returns { lines, code }. Fails early without downloading when the platform
 *  is unsupported, below its OS floor, `uv` is missing, or disk space is low;
 *  otherwise prints one line per part: ok, skipped <why> or failed <file>. */
export async function installRuntime(o) {
  const { home, platform, arch } = o;
  const key = platformKey(platform, arch);
  const lines = [];
  const say = l => {
    lines.push(l);
    o.log?.(l);
  };
  const pins = o.pins ?? PINS;
  const hearing = modelOf(o.hearing ?? HEARING[0]);
  const release = o.release ?? osRelease();
  if (!specOf('addon', key, pins).supported) {
    say(`addon failed ${addonGap(key, pins)}`);
    return { lines, code: 1 };
  }
  const noPython = pythonGap(key, release, pins);
  if (noPython) {
    say(`python failed ${noPython}`);
    return { lines, code: 1 };
  }
  const uv = findUv({ platform, pathValue: o.pathValue, startDir: o.startDir, home: o.home, fs: o.fs });
  if (!uv) {
    say('python failed no uv');
    return { lines, code: 1 };
  }
  const plan = planRuntime({ home, platform, arch, uv, release, pins, hearing });
  const free = (o.free ?? freeBytes)(home);
  if (free < plan.peak * 1.1) {
    say('install: not enough free disk space on the home drive');
    return { lines, code: 1 };
  }
  const root = runtimeDir(home);
  const partial = partialDir(home);
  const transport = o.transport ?? makeTransport();
  try {
    ensureFolder(stateDir(home));
    ensureFolder(root);
    rmSync(partial, { recursive: true, force: true });
    ensureFolder(partial);
  } catch {
    say("install: the ~/.grimoire/incantation folder cannot be used: part of it is missing or cannot be made or read, or a file and a folder stand in each other's place.");
    return { lines, code: 1 };
  }
  let failed = false;

  /** Keeps a pinned file already on disk: copies it into the stage and hashes the copy, which must match its
   *  pin as a download must. Anything else, and it is fetched. */
  const keep = (f, out) => {
    const was = join(root, ...f.rel.split('/'));
    if (sizeOf(was) !== f.size) return false;
    try {
      mkdirSync(dirname(out), { recursive: true, mode: 0o700 });
      copyFileSync(was, out, fsConstants.COPYFILE_EXCL);
      if (sizeOf(out) === f.size && hashFile(out) === f.sha256) return true;
    } catch {}
    rmSync(out, { force: true });
    return false;
  };

  const installPart = async part => {
    const spec = specOf(part, key, pins, hearing);
    const stage = join(partial, part);
    rmSync(stage, { recursive: true, force: true });
    mkdirSync(stage, { recursive: true, mode: 0o700 });
    for (const u of spec.units) {
      const want = new Map(u.files.map(f => [f.file, f]));
      if (u.archive) {
        const tmp = join(stage, `${u.archive.name}.tgz`);
        const r = await download({ src: 'npm', urlPath: u.archive.url, size: u.archive.size, sha256: u.archive.sha256, sha512: u.archive.sha512, out: tmp, transport, origins: o.origins });
        if (!r.ok) return `failed ${u.archive.name}`;
        let entries;
        try {
          entries = readTgz(readFileSync(tmp), { maxBytes: u.files.reduce((n, f) => n + f.size, 0) + 1_000_000 });
        } catch {
          return `failed ${u.archive.name}`;
        }
        const seen = new Set();
        for (const e of entries) {
          const rel = e.path.replace(/^package\//, '');
          if (!e.path.startsWith('package/') || !want.has(rel)) continue;
          const f = want.get(rel);
          if (e.data.length !== f.size || createHash('sha256').update(e.data).digest('hex') !== f.sha256) return `failed ${rel}`;
          const out = join(stage, u.dest, ...rel.split('/'));
          mkdirSync(dirname(out), { recursive: true, mode: 0o700 });
          const fd = openSync(out, 'wx', 0o600);
          try {
            writeSync(fd, e.data);
          } finally {
            closeSync(fd);
          }
          seen.add(rel);
        }
        for (const f of u.files) if (!seen.has(f.file)) return `failed ${f.file}`;
        rmSync(tmp, { force: true });
      } else {
        for (const f of u.files) {
          if (!safeRel(f.file)) return `failed ${f.file}`;
          const out = join(stage, ...u.dest.split('/'), ...f.file.split('/'));
          if (keep(f, out)) continue;
          const r = await download({ src: u.group.src, urlPath: `${u.group.base}${encodePath(f.file)}`, size: f.size, sha256: f.sha256, out, transport, origins: o.origins });
          if (!r.ok) return `failed ${f.file}`;
          o.log?.(`fetched ${part} ${f.file}`);
        }
      }
    }
    // Every pin of the part has passed: put each folder into place.
    for (const u of spec.units) {
      const to = join(root, ...u.dest.split('/'));
      mkdirSync(dirname(to), { recursive: true, mode: 0o700 });
      rmSync(to, { recursive: true, force: true });
      renameWithRetry(join(stage, ...u.dest.split('/')), to);
    }
    rmSync(stage, { recursive: true, force: true });
    return 'ok';
  };

  const lockPath = () => join(o.lockDir ?? dirname(fileURLToPath(import.meta.url)), pins.LOCKS[key] ?? '');
  const stampOf = () => {
    try {
      return createHash('sha256').update(PYTHON.version).update('\0').update(readFileSync(lockPath())).digest('hex');
    } catch {
      return null;
    }
  };
  const partCurrent = part => {
    if (part === 'python') return readManifest(home)?.stamp === stampOf();
    // Optional files too: an install fetches those not on disk, keeping the rest.
    return specOf(part, key, pins, hearing).units.flatMap(u => u.files).every(f => sizeOf(join(root, ...f.rel.split('/'))) === f.size && hashFile(join(root, ...f.rel.split('/'))) === f.sha256);
  };

  const installPython = async () => {
    const lock = lockPath();
    // uv's own cache, asked of uv and passed back explicitly, so no UV_* variable
    // of the person's environment ever reaches it.
    const bare = namedEnv(o.env ?? {}, {}, platform);
    const asked = await o.runUv(uv, uvArgs.cacheDir(), { cwd: root, env: bare });
    const cache = String(asked.stdout ?? '').trim();
    const env = asked.code === 0 && (platform === 'win32' ? /^[A-Za-z]:[\\/]/ : /^\//).test(cache) ? { ...bare, UV_CACHE_DIR: cache } : bare;
    // The venv is made in place, not in runtime.partial/: a venv does not move,
    // and nothing in runtime.partial/ is ever run. Its interpreter is uv's own
    // CPython, which uv checks; the wheels are checked by uv against the lock's
    // hashes before it unpacks any of them.
    const venv = join(root, 'py');
    rmSync(venv, { recursive: true, force: true });
    rmSync(join(root, MANIFEST), { force: true });
    const run = (args, cwd) => o.runUv(uv, args, { cwd, env });
    let r = await run(uvArgs.venv(venv), root);
    if (r.code !== 0) return 'failed venv';
    r = await run(uvArgs.install(pythonExe(home, platform), lock), root);
    if (r.code !== 0) return 'failed wheels';
    const files = walkFiles(venv, venv, n => n === '__pycache__').sort();
    const manifest = { python: PYTHON.version, stamp: stampOf(), files: files.map(f => [f, statSync(join(venv, ...f.split('/'))).size, hashFile(join(venv, ...f.split('/')))]) };
    writeWhole(join(root, MANIFEST), `${JSON.stringify(manifest)}\n`);
    return 'ok';
  };

  for (const part of INSTALL_ORDER) {
    if ((part === 'turn' || part === 'phonon') && partState(home, 'python', key, pins) !== 'ok') {
      say(`${part} skipped no python layer`);
      failed = true;
      continue;
    }
    // Installed and the right size is not enough here: a part is current only when
    // its files hash to this table's pins (python: the lock and the interpreter it
    // was built from), so a pin changed by a later release is applied, not skipped.
    if (partState(home, part, key, pins, hearing) === 'ok' && partCurrent(part)) {
      say(`${part} ok`);
      continue;
    }
    let result;
    try {
      if (part === 'python') {
        result = await installPython();
      } else {
        result = await installPart(part);
      }
    } catch {
      result = `failed ${part}`;
    }
    if (result !== 'ok') failed = true;
    say(`${part} ${result}`);
    if (result !== 'ok') rmSync(part === 'python' ? join(root, 'py') : join(partial, part), { recursive: true, force: true });
  }
  rmSync(partial, { recursive: true, force: true });
  return { lines, code: failed ? 1 : 0 };
}

// ---- one optional file ---------------------------------------------------

/** Fetches one optional file of a part whose required files are on disk, such as a Phonon voice that Play asks
 *  for (GRIM-388): from its pinned source, checked against its size and sha256 as any download, written beside
 *  its folder under a name of its own and renamed into place. Resolves true when the file is there. */
export async function fetchOptional({ home, platform, arch, part, file, pins = PINS, transport = makeTransport(), origins = SOURCES }) {
  const key = platformKey(platform, arch);
  if (partState(home, part, key, pins) !== 'ok') return false;
  const unit = specOf(part, key, pins).units.find(u => u.files.some(f => f.file === file && f.optional));
  const f = unit?.files.find(g => g.file === file);
  if (!f || !safeRel(f.file)) return false;
  const to = join(runtimeDir(home), ...f.rel.split('/'));
  if (sizeOf(to) === f.size && hashFile(to) === f.sha256) return true;
  const out = `${to}.${process.pid}.${Date.now()}.partial`;
  try {
    const r = await download({ src: unit.group.src, urlPath: `${unit.group.base}${encodePath(f.file)}`, size: f.size, sha256: f.sha256, out, transport, origins });
    if (!r.ok) return false;
    renameWithRetry(out, to);
    return true;
  } catch {
    return false;
  } finally {
    rmSync(out, { force: true });
  }
}

// ---- verify --------------------------------------------------------------

/** Re-hashes everything installed. One line per part: ok, failed <file>, or
 *  skipped not installed. */
export function verifyRuntime({ home, platform, arch, pins = PINS, hearing = HEARING[0] }) {
  const key = platformKey(platform, arch);
  modelOf(hearing);
  const root = runtimeDir(home);
  const lines = [];
  let code = 0;
  for (const part of PARTS) {
    let result = 'ok';
    if (part === 'python') {
      const m = readManifest(home);
      if (!m) {
        lines.push(`${part} skipped not installed`);
        continue;
      }
      const bad = m.files.find(([rel, size, sha]) => sizeOf(join(root, 'py', ...rel.split('/'))) !== size || hashFile(join(root, 'py', ...rel.split('/'))) !== sha);
      if (bad) result = `failed ${bad[0]}`;
    } else {
      const spec = specOf(part, key, pins, hearing);
      if (partState(home, part, key, pins, hearing) === 'absent') {
        lines.push(`${part} skipped not installed`);
        continue;
      }
      // An optional file not on disk is not a fault; one that is there is checked as any other.
      const bad = spec.units.flatMap(u => u.files).filter(f => !f.optional || sizeOf(join(root, ...f.rel.split('/'))) !== -1).find(f => sizeOf(join(root, ...f.rel.split('/'))) !== f.size || hashFile(join(root, ...f.rel.split('/'))) !== f.sha256);
      if (bad) result = `failed ${bad.file}`;
    }
    if (result !== 'ok') code = 1;
    lines.push(`${part} ${result}`);
  }
  return { lines, code };
}
