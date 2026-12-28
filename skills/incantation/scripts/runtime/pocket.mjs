// The languages beside English, and Pocket TTS's own English (docs/spec/incantation/03-modules.md, GRIM-823), all in runtime/pocket/: one Python layer, in
// py/, and a folder for each language, with its model and its voices. The guard and the English install never look at them,
// and they touch nothing of theirs: they only run the CPython that uv already keeps for the English layer.
//
// **Three folders for each.** A part is built whole in <part>.next/, takes the place of <part>/, and what stood there waits
// in <part>.old/ until that is done. Cut off between the two renames, <part>/ is missing and <part>.old/ is whole: `settle`
// puts it back, and everything here that reads a part settles it first.
//
// **parts.json** is written last in each and lists every file with its size, and what the part was built from. A part is
// damaged when a file differs from that list, and outdated when the list differs from this release's pins. An outdated one
// speaks. A language is what the worse of its own folder and the layer is.
//
// The layer comes with the first language and goes with the last. uv gets a cache inside py.next/, which goes before the
// folder takes its name: the layer is over 1 GB, and a copy left in the person's own cache would stay after a remove.
import { createHash, randomUUID } from 'node:crypto';
import { constants as fsConstants, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { release as osRelease } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureFolder, pickedVoicePath, stateDir, writeWhole } from '../lib.mjs';
import { RATE_BYTES_PER_S, download, findUv, freeBytes, hashFile, makeTransport, mb, namedEnv, platformKey, pythonGap, renameWithRetry, runtimeDir, sizeOf, uvArgs, walkFiles } from './install.mjs';
import { PYTHON, SOURCES } from './pins.mjs';
import { POCKET_PINS } from './pocket-pins.mjs';

/** @typedef {typeof import('../languages/index.mjs').LANGUAGES[number]} Language */

const LIST = 'parts.json';
const LAYER = 'py';
export const pocketDir = home => join(runtimeDir(home), 'pocket');
const dirOf = (home, part) => join(pocketDir(home), part);
const foldersOf = (home, part) => [`${part}.next`, `${part}.old`, part].map(name => dirOf(home, name));
const pythonIn = (folder, platform) => join(folder, 'env', ...(platform === 'win32' ? ['Scripts', 'python.exe'] : ['bin', 'python']));
export const pocketPython = (home, platform = process.platform) => pythonIn(dirOf(home, LAYER), platform);

const at = (folder, rel) => join(folder, ...rel.split('/'));
// A folder of ours, or nothing: a link or a file there is never followed, renamed or deleted.
const isOurs = folder => {
  const st = lstatSync(folder, { throwIfNoEntry: false });
  return !st || st.isDirectory();
};
const isAllOurs = (home, ...parts) => [runtimeDir(home), pocketDir(home), ...parts.flatMap(part => foldersOf(home, part))].every(isOurs);
const remove = folder => rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });

function settle(home, part) {
  const old = dirOf(home, `${part}.old`);
  if (existsSync(dirOf(home, part)) || !existsSync(join(old, LIST)) || !isAllOurs(home, part)) return;
  try {
    renameWithRetry(old, dirOf(home, part));
  } catch {}
}

function readList(home, part) {
  try {
    const list = JSON.parse(readFileSync(join(dirOf(home, part), LIST), 'utf8'));
    return Array.isArray(list?.files) && typeof list.stamp === 'string' ? list : null;
  } catch {
    return null;
  }
}

/** The files of a language's voices, as `model` has them. */
export const voicePins = language => language.voices.map(v => [`voices/${v.id}.safetensors`, `${language.voicesAt}/${v.id}.safetensors`, v.size, v.sha256]);

const lockOf = (key, pins, lockDir) => join(lockDir ?? dirname(fileURLToPath(import.meta.url)), pins.LOCKS[key].file);
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
// What each part is built from: the interpreter and the lock, or the model. The voices are looked at one by one.
const layerStamp = (key, pins, lockDir) => (Object.hasOwn(pins.LOCKS, key) ? digest([PYTHON.version, readFileSync(lockOf(key, pins, lockDir), 'utf8')]) : null);
const modelStamp = language => digest(language.model.map(f => f[3]));

/** Why no language can be added here, or null when one can. */
export const pocketGap = (key, release = osRelease(), pins = POCKET_PINS) => pins.GAPS[key] ?? (Object.hasOwn(pins.LOCKS, key) ? pythonGap(key, release) : `no pinned packages for ${key}`);

// `absent`, `damaged`, `outdated` or `ok`, by sizes alone, as the guard reads the other parts. `isOld` looks at its files.
function partState(home, part, stamp, isOld = _files => false) {
  settle(home, part);
  if (!existsSync(dirOf(home, part))) return 'absent';
  const list = readList(home, part);
  if (!list || !isAllOurs(home, part) || !list.files.every(([rel, size]) => sizeOf(at(dirOf(home, part), rel)) === size)) return 'damaged';
  return list.stamp !== stamp || isOld(list.files) ? 'outdated' : 'ok';
}
const layerState = (home, key, { pins = POCKET_PINS, lockDir } = {}) => partState(home, LAYER, layerStamp(key, pins, lockDir));
const ownState = (home, language) => {
  const pinned = new Map(voicePins(language).map(([rel, , , sha256]) => [rel, sha256]));
  const [first] = pinned.keys();
  return partState(home, language.id, modelStamp(language), files => !files.some(([rel]) => rel === first) || files.some(([rel, , sha256]) => pinned.has(rel) && pinned.get(rel) !== sha256));
};
const worse = (own, layer) => (own === 'absent' ? own : ['damaged', 'outdated'].find(state => [own, layer === 'absent' ? 'damaged' : layer].includes(state)) ?? 'ok');

/** `absent`, `damaged`, `outdated` or `ok`, for a language and the layer it runs on.
 *  @param {string} home @param {string} key @param {Language} language @param {{ pins?: typeof POCKET_PINS, lockDir?: string }} [o] */
export const languageState = (home, key, language, o) => worse(ownState(home, language), layerState(home, key, o));

/** The ids of a language's voices on disk that this release still offers, in the list's order. */
export function voicesHere(home, language) {
  settle(home, language.id);
  const here = new Map((readList(home, language.id)?.files ?? []).map(([rel, size]) => [rel, size]));
  return language.voices.map(v => v.id).filter(id => {
    const rel = `voices/${id}.safetensors`;
    return here.has(rel) && sizeOf(at(dirOf(home, language.id), rel)) === here.get(rel);
  });
}

/** The voice a language speaks with: the picked one when it is on disk, else the first that is. English has none without a
 *  pick: Phonon speaks it.
 *  @param {string} home @param {{ code: string }} language @param {string[]} here */
export function pickedVoice(home, { code }, here) {
  try {
    const picked = readFileSync(pickedVoicePath(home, code), 'utf8').trim();
    if (here.includes(picked)) return picked;
  } catch {}
  return code === 'en' ? undefined : here[0];
}

// The files an add puts there for a language: the model, its first voice, and each voice already here.
const filesOf = (home, language) => {
  const here = voicesHere(home, language);
  return [...language.model, ...voicePins(language).filter(([rel], i) => i === 0 || here.some(id => rel === `voices/${id}.safetensors`))];
};
// Whether a pinned file is already here, whole: an add copies it in place of fetching it.
const isKept = (home, language, [rel, , size, sha256]) => sizeOf(at(dirOf(home, language.id), rel)) === size && hashFile(at(dirOf(home, language.id), rel)) === sha256;

// The first file of a part that is not as its list has it, or null: the pinned files by hash, the layer's by size.
function badFile(home, part) {
  const list = readList(home, part);
  if (!list) return LIST;
  return list.files.find(([rel, size, sha256]) => sizeOf(at(dirOf(home, part), rel)) !== size || (sha256 && hashFile(at(dirOf(home, part), rel)) !== sha256))?.[0] ?? null;
}
// Both states, with the hashes read too: an add repairs what only they show.
const checkedStates = (home, key, language, o) => {
  const own = ownState(home, language);
  return { own: own === 'ok' && badFile(home, language.id) ? 'damaged' : own, layer: layerState(home, key, o) };
};

/** What an add costs, as lines like the runtime's plan: its state and download, the total, and every host it asks.
 *  @param {{ language: Language, [option: string]: any }} o */
export function planLanguage({ home, platform, arch, language, uv, release = osRelease(), pins = POCKET_PINS, lockDir }) {
  const key = platformKey(platform, arch);
  const { id } = language;
  const gap = pocketGap(key, release, pins);
  if (gap) return { ok: false, lines: [`${id} unavailable ${gap}`], download: 0, disk: 0, needs: [] };
  const { own, layer } = checkedStates(home, key, language, { pins, lockDir });
  const lock = pins.LOCKS[key];
  const files = filesOf(home, language);
  const total = files.reduce((n, f) => n + f[2], 0);
  const needsLayer = layer !== 'ok';
  const needsOwn = own !== 'ok';
  const needs = [...(needsOwn ? [id] : []), ...(needsLayer ? [LAYER] : [])];
  if (!needs.length) return { ok: true, lines: [`${id} present ${mb(total)} MB`], download: 0, disk: 0, needs };
  const fetched = (needsLayer ? lock.download : 0) + (needsOwn ? files.reduce((n, f) => n + (isKept(home, language, f) ? 0 : f[2]), 0) : 0);
  const disk = (needsLayer ? lock.disk : 0) + (needsOwn ? total : 0);
  return {
    ok: Boolean(uv) || !needsLayer,
    lines: [
      `${id} ${own === 'absent' ? 'missing' : worse(own, layer)} ${mb(fetched)} MB`,
      ...(needsLayer ? [uv ? 'uv found' : 'uv not found'] : []),
      `total download ${mb(fetched)} MB, on disk about ${mb(disk)} MB, about ${Math.max(1, Math.ceil(fetched / RATE_BYTES_PER_S / 60))} min at 10 MB/s`,
      `hosts ${[...(needsOwn ? pins.MODEL_HOSTS : []), ...(needsLayer ? [...pins.HOSTS, ...lock.hosts] : [])].join(' ')}`,
    ],
    download: fetched,
    disk,
    needs,
  };
}

// Is any language here? One that this release does not know counts too: it may be a newer one's. So does one that an update
// cut off left as `.old` alone.
const hasLanguages = home => existsSync(pocketDir(home)) && readdirSync(pocketDir(home)).some(name => /^[^.]+(\.old)?$/.test(name) && name !== LAYER && name !== `${LAYER}.old`);
/** The layer alone is of no use. */
const tidy = home => {
  if (isAllOurs(home, LAYER) && !hasLanguages(home)) remove(pocketDir(home));
};

/** Holds the languages' folders for one add or remove: two at once would build in the same ones. Returns what lets them go,
 *  or null while another live process has them. */
export function holdLanguages(home) {
  const lock = join(stateDir(home), 'languages.lock');
  for (let tries = 0; tries < 2; tries++) {
    try {
      writeFileSync(lock, String(process.pid), { flag: 'wx', mode: 0o600 });
      return () => rmSync(lock, { force: true });
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      if (isAlive(Number(readFileSync(lock, 'utf8')))) return null;
      rmSync(lock, { force: true }); // its process was ended before it let go
    }
  }
  return null;
}
function isAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    return process.kill(pid, 0);
  } catch (e) {
    return e.code === 'EPERM';
  }
}

// The downloads of an add that `signal` can end.
const endable = (transport, signal) => async (...asked) => {
  if (signal?.aborted) throw new Error('ended');
  const res = await transport(...asked);
  if (signal?.aborted) res.body?.destroy?.();
  else signal?.addEventListener('abort', () => res.body?.destroy?.(), { once: true });
  return res;
};

/** Adds a language, or builds it anew when it or the layer is damaged or outdated. `o` is what installRuntime takes, and
 *  `language`. Returns { lines, code }: one line, `<id> ok` or `<id> failed <why>`. A failure leaves what was there as it was.
 *  @param {{ language: Language, [option: string]: any }} o */
export async function addLanguage(o) {
  const { home, platform, arch, language } = o;
  const { id } = language;
  const pins = o.pins ?? POCKET_PINS;
  const key = platformKey(platform, arch);
  const end = (why = null) => {
    const line = why ? `${id} failed ${why}` : `${id} ok`;
    o.log?.(line);
    return { lines: [line], code: why ? 1 : 0 };
  };
  const gap = pocketGap(key, o.release, pins);
  if (gap) return end(gap);
  if (!isAllOurs(home, LAYER, id)) return end('a link stands where a folder of the runtime belongs');
  const uv = findUv({ platform, pathValue: o.pathValue, startDir: o.startDir, home, fs: o.fs });
  const plan = planLanguage({ home, platform, arch, language, uv, release: o.release, pins, lockDir: o.lockDir });
  if (!plan.ok) return end('no uv');
  const nextOf = part => dirOf(home, `${part}.next`);
  const oldOf = part => dirOf(home, `${part}.old`);
  const removeOld = part => {
    try { remove(oldOf(part)); } catch {}
  };
  if (!plan.needs.length) {
    [LAYER, id].forEach(removeOld);
    return end();
  }
  const build = {
    async [id](next) {
      const files = filesOf(home, language);
      const transport = endable(o.transport ?? makeTransport(), o.signal);
      for (const file of files) {
        const [rel, urlPath, size, sha256] = file;
        const out = at(next, rel);
        mkdirSync(dirname(out), { recursive: true, mode: 0o700 });
        if (isKept(home, language, file)) {
          copyFileSync(at(dirOf(home, id), rel), out, fsConstants.COPYFILE_EXCL);
          continue;
        }
        const got = await download({ src: 'hf', urlPath, size, sha256, out, transport, origins: o.origins ?? SOURCES });
        if (!got.ok) return { why: `${rel}: ${got.why}` };
        o.log?.(`fetched ${id} ${rel}`);
      }
      return { stamp: modelStamp(language), files: files.map(([rel, , size, sha256]) => [rel, size, sha256]) };
    },
    async [LAYER](next) {
      const cache = join(next, 'cache');
      const env = namedEnv(o.env ?? {}, { UV_CACHE_DIR: cache }, platform);
      const run = args => o.runUv(uv, args, { cwd: next, env, signal: o.signal });
      // No Python is fetched: the plan names no host for one, and the English layer already brought it.
      if ((await run([...uvArgs.venv(join(next, 'env')), '--relocatable', '--no-python-downloads'])).code !== 0) return { why: `venv: when uv has no Python ${PYTHON.version} of its own, run setup.mjs runtime install first` };
      // Compiled now: a load takes 10 s without it and 5 s with it, and nothing writes there later.
      if ((await run([...uvArgs.install(pythonIn(next, platform), lockOf(key, pins, o.lockDir)), '--compile-bytecode'])).code !== 0) return { why: 'wheels' };
      remove(cache);
      return { stamp: layerStamp(key, pins, o.lockDir), files: walkFiles(join(next, 'env')).sort().map(rel => [`env/${rel}`, statSync(at(join(next, 'env'), rel)).size]) };
    },
  };
  const swapped = [];
  try {
    for (const folder of [stateDir(home), runtimeDir(home), pocketDir(home)]) ensureFolder(folder);
    for (const part of plan.needs) {
      remove(nextOf(part));
      if (existsSync(dirOf(home, part))) remove(oldOf(part));
    }
    if ((o.free ?? freeBytes)(home) < plan.disk * 1.1) return end('not enough free disk space on the home drive');
    for (const part of plan.needs) {
      ensureFolder(nextOf(part));
      const { why, ...list } = await build[part](nextOf(part));
      if (o.signal?.aborted) return end('it was stopped');
      if (why) return end(why);
      writeWhole(join(nextOf(part), LIST), `${JSON.stringify(list)}\n`);
    }
    // Voice may have started since, and it holds what is replaced here open. A first add replaces nothing.
    if (plan.needs.some(part => existsSync(dirOf(home, part))) && (await o.isVoiceOn?.())) return end('voice was started meanwhile');
    // Both are whole before either takes its place, the layer first: cut off there, a first add leaves no language.
    for (const part of [...plan.needs].reverse()) {
      if (existsSync(dirOf(home, part))) renameWithRetry(dirOf(home, part), oldOf(part));
      renameWithRetry(nextOf(part), dirOf(home, part));
      swapped.push(part);
    }
    // An old one that cannot go yet, for a file still open, goes at the next add or remove.
    plan.needs.forEach(removeOld);
    return end();
  } catch {
    // The one that took its place already goes again, and `settle` puts the old one back.
    for (const part of swapped) {
      try { remove(dirOf(home, part)); } catch {}
    }
    return end('a folder could not be written, or a file in it is in use');
  } finally {
    for (const part of plan.needs) {
      settle(home, part);
      try { remove(nextOf(part)); } catch {}
    }
    try { tidy(home); } catch {}
  }
}

/** Deletes a language's three folders, and with the last language the layer. `ok`, `absent`, or `failed` when a link stands
 *  there or a file is in use. */
export function removeLanguage(home, { id, code }) {
  const folders = foldersOf(home, id);
  try {
    if (!isAllOurs(home, LAYER, id)) return 'failed';
    // The layer alone counts too: it is what a remove leaves when it fails after the language's own folders.
    const isHere = folders.some(f => existsSync(f));
    const hadAny = existsSync(pocketDir(home));
    for (const folder of folders) remove(folder);
    rmSync(pickedVoicePath(home, code), { force: true }); // added again, it starts with its own first voice
    tidy(home);
    return isHere || (hadAny && !existsSync(pocketDir(home))) ? 'ok' : 'absent';
  } catch {
    return 'failed';
  }
}

/** Fetches one more voice of an installed language, when it is first played. True when it is there.
 *  @param {{ home: string, language: Language, id: string, transport?: any, origins?: any }} o */
export async function fetchVoice({ home, language, id, transport = makeTransport(), origins = SOURCES }) {
  if (voicesHere(home, language).includes(id)) return true;
  const list = readList(home, language.id);
  const pin = voicePins(language).find(([rel]) => rel === `voices/${id}.safetensors`);
  if (!list || !pin || !isAllOurs(home, language.id)) return false;
  const [rel, urlPath, size, sha256] = pin;
  const to = at(dirOf(home, language.id), rel);
  const out = `${to}.${randomUUID()}.partial`;
  try {
    // What a Play that was ended left: none runs this long.
    for (const name of readdirSync(dirname(to)).filter(n => n.endsWith('.partial'))) {
      const left = join(dirname(to), name);
      if (Date.now() - (statSync(left, { throwIfNoEntry: false })?.mtimeMs ?? Infinity) > 600_000) rmSync(left, { force: true });
    }
    if (!(await download({ src: 'hf', urlPath, size, sha256, out, transport, origins })).ok) return false;
    renameWithRetry(out, to);
    // Read again: another voice may have come in meanwhile.
    const now = readList(home, language.id) ?? list;
    writeWhole(join(dirOf(home, language.id), LIST), `${JSON.stringify({ ...now, files: [...now.files.filter(f => f[0] !== rel), [rel, size, sha256]] })}\n`);
    return true;
  } catch {
    return false;
  } finally {
    rmSync(out, { force: true });
  }
}

/** A language checked again, with the layer: the model and the voices by hash, the layer by size. Null when it is not here. */
export function verifyLanguage(home, { id }) {
  [LAYER, id].forEach(part => settle(home, part));
  if (!existsSync(dirOf(home, id))) return null;
  const bad = badFile(home, id) ?? badFile(home, LAYER);
  return bad ? { line: `${id} failed ${bad}`, code: 1 } : { line: `${id} ok`, code: 0 };
}
