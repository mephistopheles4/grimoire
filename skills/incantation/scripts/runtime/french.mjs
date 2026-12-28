// The French part (docs/spec/incantation/03-modules.md, GRIM-823): a Python layer of its own, the model and the voices, all in
// runtime/french/. The guard and the English install never look at it, and it touches nothing of theirs: it only runs the
// CPython that uv already keeps for the English layer.
//
// **Three folders.** An add is built whole in french.next/, takes the place of french/, and what stood there waits in
// french.old/ until that is done. Cut off between the two renames, french/ is missing and french.old/ is whole: `settle`
// puts it back, and everything here that reads the part settles first.
//
// **parts.json** is written last and lists every file with its size, and what the part was built from. The part is damaged
// when a file differs from that list, and outdated when the list differs from this release's pins. An outdated one speaks.
//
// uv gets a cache inside french.next/, which goes before the folder takes its name: the layer is over 1 GB, and a copy left
// in the person's own cache would stay after a remove.
import { createHash, randomUUID } from 'node:crypto';
import { constants as fsConstants, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { release as osRelease } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureFolder, stateDir, writeWhole } from '../lib.mjs';
import { FRENCH_PINS } from './french-pins.mjs';
import { RATE_BYTES_PER_S, download, findUv, freeBytes, hashFile, makeTransport, mb, namedEnv, platformKey, pythonGap, renameWithRetry, runtimeDir, sizeOf, uvArgs, walkFiles } from './install.mjs';
import { PYTHON, SOURCES } from './pins.mjs';

const LIST = 'parts.json';
export const frenchDir = home => join(runtimeDir(home), 'french');
const nextDir = home => join(runtimeDir(home), 'french.next');
const oldDir = home => join(runtimeDir(home), 'french.old');
const pythonIn = (folder, platform) => join(folder, 'py', ...(platform === 'win32' ? ['Scripts', 'python.exe'] : ['bin', 'python']));
export const frenchPython = (home, platform = process.platform) => pythonIn(frenchDir(home), platform);

const at = (folder, rel) => join(folder, ...rel.split('/'));
// A folder of ours, or nothing: a link or a file there is never followed, renamed or deleted.
const isOurs = folder => {
  const st = lstatSync(folder, { throwIfNoEntry: false });
  return !st || st.isDirectory();
};
const isAllOurs = home => [runtimeDir(home), frenchDir(home), nextDir(home), oldDir(home)].every(isOurs);
const remove = folder => rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });

function settle(home) {
  if (existsSync(frenchDir(home)) || !existsSync(join(oldDir(home), LIST)) || !isAllOurs(home)) return;
  try {
    renameWithRetry(oldDir(home), frenchDir(home));
  } catch {}
}

function readList(home) {
  try {
    const list = JSON.parse(readFileSync(join(frenchDir(home), LIST), 'utf8'));
    return Array.isArray(list?.files) && typeof list.stamp === 'string' ? list : null;
  } catch {
    return null;
  }
}

const lockOf = (key, pins, lockDir) => join(lockDir ?? dirname(fileURLToPath(import.meta.url)), pins.LOCKS[key].file);
// What the part is built from, its voices apart: the interpreter, the lock and the model's pins.
const stampOf = (key, pins, lockDir) =>
  createHash('sha256').update(JSON.stringify([PYTHON.version, readFileSync(lockOf(key, pins, lockDir), 'utf8'), pins.MODEL.map(f => f[3])])).digest('hex');

/** Why French cannot install here, or null when it can. */
export const frenchGap = (key, release = osRelease(), pins = FRENCH_PINS) => pins.GAPS[key] ?? (Object.hasOwn(pins.LOCKS, key) ? pythonGap(key, release) : `no pinned packages for ${key}`);

/** `absent`, `damaged`, `outdated` or `ok`. By sizes alone, as the guard reads the other parts.
 *  @param {string} home @param {string} key @param {{ pins?: typeof FRENCH_PINS, lockDir?: string }} [o] */
export function frenchState(home, key, { pins = FRENCH_PINS, lockDir } = {}) {
  settle(home);
  if (!existsSync(frenchDir(home))) return 'absent';
  const list = readList(home);
  if (!list || !isAllOurs(home) || !list.files.every(([rel, size]) => sizeOf(at(frenchDir(home), rel)) === size)) return 'damaged';
  const pinned = new Map(pins.VOICES.map(([rel, , , sha]) => [rel, sha]));
  const isVoiceOld = ([rel, , sha]) => rel.startsWith('voices/') && pinned.has(rel) && pinned.get(rel) !== sha;
  const hasDefault = list.files.some(([rel]) => rel === pins.VOICES[0][0]);
  return !hasDefault || !Object.hasOwn(pins.LOCKS, key) || list.stamp !== stampOf(key, pins, lockDir) || list.files.some(isVoiceOld) ? 'outdated' : 'ok';
}

/** The ids of the French voices on disk that this release still offers, in the list's order. */
export function frenchVoices(home, pins = FRENCH_PINS) {
  settle(home);
  const here = new Map((readList(home)?.files ?? []).map(([rel, size]) => [rel, size]));
  return pins.VOICES.filter(([rel]) => here.has(rel) && sizeOf(at(frenchDir(home), rel)) === here.get(rel)).map(([rel]) => rel.slice('voices/'.length, -'.safetensors'.length));
}

// The files an add puts there besides the Python layer: the model, the default voice, and each voice already here.
const filesOf = (home, pins) => {
  const here = frenchVoices(home, pins);
  return [...pins.MODEL, ...pins.VOICES.filter(([rel], i) => i === 0 || here.some(id => rel === `voices/${id}.safetensors`))];
};

// Whether a pinned file is already here, whole: an add copies it in place of fetching it.
const isKept = (home, [rel, , size, sha256]) => sizeOf(at(frenchDir(home), rel)) === size && hashFile(at(frenchDir(home), rel)) === sha256;

// `frenchState`, with the hashes read too: an add repairs what only they show.
const checkedState = (home, key, o) => {
  const state = frenchState(home, key, o);
  return state === 'ok' && verifyFrench(home).code ? 'damaged' : state;
};

/** What an add costs, as lines like the runtime's plan: its state and download, the total, and every host it asks. */
export function planFrench({ home, platform, arch, uv, release = osRelease(), pins = FRENCH_PINS, lockDir }) {
  const key = platformKey(platform, arch);
  const gap = frenchGap(key, release, pins);
  if (gap) return { ok: false, lines: [`french unavailable ${gap}`], download: 0, disk: 0 };
  const state = checkedState(home, key, { pins, lockDir });
  const lock = pins.LOCKS[key];
  const files = filesOf(home, pins);
  const total = files.reduce((n, f) => n + f[2], 0);
  const disk = lock.disk + total;
  if (state === 'ok') return { ok: true, lines: [`french present ${mb(lock.download + total)} MB`], download: 0, disk };
  const fetched = lock.download + files.reduce((n, f) => n + (isKept(home, f) ? 0 : f[2]), 0);
  return {
    ok: Boolean(uv),
    lines: [
      `french ${state === 'absent' ? 'missing' : state} ${mb(fetched)} MB`,
      uv ? 'uv found' : 'uv not found',
      `total download ${mb(fetched)} MB, on disk about ${mb(disk)} MB, about ${Math.max(1, Math.ceil(fetched / RATE_BYTES_PER_S / 60))} min at 10 MB/s`,
      `hosts ${[...pins.HOSTS, ...lock.hosts].join(' ')}`,
    ],
    download: fetched,
    disk,
  };
}

/** Adds French, or builds it anew when it is damaged or outdated. `o` is what installRuntime takes. Returns { lines, code }:
 *  one line, `french ok` or `french failed <why>`. A failure leaves what was there as it was. */
export async function addFrench(o) {
  const { home, platform, arch } = o;
  const pins = o.pins ?? FRENCH_PINS;
  const key = platformKey(platform, arch);
  const end = (why = null) => {
    const line = why ? `french failed ${why}` : 'french ok';
    o.log?.(line);
    return { lines: [line], code: why ? 1 : 0 };
  };
  const gap = frenchGap(key, o.release, pins);
  if (gap) return end(gap);
  if (!isAllOurs(home)) return end('a link stands where a folder of the runtime belongs');
  const uv = findUv({ platform, pathValue: o.pathValue, startDir: o.startDir, home, fs: o.fs });
  if (!uv) return end('no uv');
  if (checkedState(home, key, { pins, lockDir: o.lockDir }) === 'ok') {
    try { remove(oldDir(home)); } catch {}
    return end();
  }
  const plan = planFrench({ home, platform, arch, uv, release: o.release, pins, lockDir: o.lockDir });
  const next = nextDir(home);
  const files = filesOf(home, pins);
  try {
    ensureFolder(stateDir(home));
    ensureFolder(runtimeDir(home));
    remove(next);
    if (existsSync(frenchDir(home))) remove(oldDir(home));
    if ((o.free ?? freeBytes)(home) < plan.disk * 1.1) return end('not enough free disk space on the home drive');
    ensureFolder(next);
    const done = [];
    const transport = o.transport ?? makeTransport();
    for (const file of files) {
      const [rel, urlPath, size, sha256] = file;
      const out = at(next, rel);
      mkdirSync(dirname(out), { recursive: true, mode: 0o700 });
      if (isKept(home, file)) {
        copyFileSync(at(frenchDir(home), rel), out, fsConstants.COPYFILE_EXCL);
      } else {
        const got = await download({ src: 'hf', urlPath, size, sha256, out, transport, origins: o.origins ?? SOURCES });
        if (!got.ok) return end(`${rel}: ${got.why}`);
        o.log?.(`fetched french ${rel}`);
      }
      done.push([rel, size, sha256]);
    }
    const cache = join(next, 'cache');
    const env = namedEnv(o.env ?? {}, { UV_CACHE_DIR: cache }, platform);
    const run = args => o.runUv(uv, args, { cwd: next, env });
    // No Python is fetched: the plan names no host for one, and the English layer already brought it.
    if ((await run([...uvArgs.venv(join(next, 'py')), '--relocatable', '--no-python-downloads'])).code !== 0) return end(`venv: when uv has no Python ${PYTHON.version} of its own, run setup.mjs runtime install first`);
    // Compiled now: a load takes 10 s without it and 5 s with it, and nothing writes there later.
    if ((await run([...uvArgs.install(pythonIn(next, platform), lockOf(key, pins, o.lockDir)), '--compile-bytecode'])).code !== 0) return end('wheels');
    remove(cache);
    const layer = walkFiles(join(next, 'py')).sort().map(rel => [`py/${rel}`, statSync(at(join(next, 'py'), rel)).size]);
    writeWhole(join(next, LIST), `${JSON.stringify({ stamp: stampOf(key, pins, o.lockDir), files: [...done, ...layer] })}\n`);
    if (existsSync(frenchDir(home))) renameWithRetry(frenchDir(home), oldDir(home));
    renameWithRetry(next, frenchDir(home));
    // The new one is in place: an old one that cannot go yet, for a file still open, goes at the next add or remove.
    try { remove(oldDir(home)); } catch {}
    return end();
  } catch {
    return end('a folder could not be written, or a file in it is in use');
  } finally {
    settle(home);
    try { remove(next); } catch {}
  }
}

/** Deletes the three French folders and nothing else. `ok`, `absent`, or `failed` when a link stands there or a file is in use. */
export function removeFrench(home) {
  const folders = [nextDir(home), oldDir(home), frenchDir(home)];
  try {
    if (!isAllOurs(home)) return 'failed';
    if (!folders.some(f => existsSync(f))) return 'absent';
    for (const folder of folders) remove(folder);
    return 'ok';
  } catch {
    return 'failed';
  }
}

/** Fetches one more French voice into an installed part, when it is first played. True when it is there. */
export async function fetchFrenchVoice({ home, id, pins = FRENCH_PINS, transport = makeTransport(), origins = SOURCES }) {
  if (frenchVoices(home, pins).includes(id)) return true;
  const list = readList(home);
  const pin = pins.VOICES.find(([rel]) => rel === `voices/${id}.safetensors`);
  if (!list || !pin || !isAllOurs(home)) return false;
  const [rel, urlPath, size, sha256] = pin;
  const to = at(frenchDir(home), rel);
  const out = `${to}.${randomUUID()}.partial`;
  try {
    if (!(await download({ src: 'hf', urlPath, size, sha256, out, transport, origins })).ok) return false;
    renameWithRetry(out, to);
    // Read again: another voice may have come in meanwhile.
    const now = readList(home) ?? list;
    writeWhole(join(frenchDir(home), LIST), `${JSON.stringify({ ...now, files: [...now.files.filter(f => f[0] !== rel), [rel, size, sha256]] })}\n`);
    return true;
  } catch {
    return false;
  } finally {
    rmSync(out, { force: true });
  }
}

/** The part checked again: the model and the voices by hash, the Python layer by size. Null when French is not here. */
export function verifyFrench(home) {
  settle(home);
  if (!existsSync(frenchDir(home))) return null;
  const list = readList(home);
  const bad = list ? list.files.find(([rel, size, sha256]) => sizeOf(at(frenchDir(home), rel)) !== size || (sha256 && hashFile(at(frenchDir(home), rel)) !== sha256)) : [LIST];
  return bad ? { line: `french failed ${bad[0]}`, code: 1 } : { line: 'french ok', code: 0 };
}
