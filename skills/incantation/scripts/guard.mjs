// The setup check (docs/adr/0025-incantation-uses-one-local-speech-runtime.md). Node built-ins only.
//
//   node guard.mjs   prints `ok`, or the first failure and the README step that fixes it
//
// It runs before the listener at each start. It never prints an address, a
// path or a setting's value: every line it prints is one of LINES.

import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { resolveRecorder } from './capture/ffmpeg.mjs';
import { isEngine, loadEngine } from './engines/index.mjs';
import { ensureState, hearingOf, readSettings } from './lib.mjs';
import { checkRuntime, platformKey } from './runtime/install.mjs';

const DEADLINE_MS = 2000;

export const LINES = {
  node: 'guard: Node 24 or later is needed. See README step 1.',
  settings: 'guard: the settings are missing or out of range. Run /incantation install.',
  engine: 'guard: the speech engine in the settings is not one Incantation knows. Run /incantation install.',
  state: "guard: the ~/.grimoire/incantation folder cannot be used: part of it is missing or cannot be made or read, or a file and a folder stand in each other's place. Run /incantation install.",
  runtime: 'guard: the speech runtime is not installed, or a file of it is missing or the wrong size. Run /incantation install.',
  recorder: 'guard: ffmpeg was not found on an absolute PATH entry outside this folder. See README step 1.',
  late: 'guard: the check took too long. See README step 1.',
};

class Fail extends Error {
  constructor(key) {
    super(key);
    this.line = LINES[key];
  }
}
const fail = key => {
  throw new Fail(key);
};

async function check(o) {
  const platform = o.platform ?? process.platform;
  const major = Number(String(o.nodeVersion ?? process.versions.node).split('.')[0]);
  if (!(major >= 24)) fail('node');
  let settings;
  try {
    settings = readSettings(o.home);
  } catch (e) {
    return fail(e.message === 'state' ? 'state' : 'settings');
  }
  if (!isEngine(settings.engine)) fail('engine');
  try {
    ensureState(o.home, { create: false });
  } catch {
    fail('state');
  }
  let engine;
  try {
    engine = o.engine ?? (await loadEngine(settings.engine, { ...settings, home: o.home, platform, arch: o.arch ?? process.arch }));
  } catch {
    return fail('engine');
  }
  // An installed part with a missing or short file is a fault (sizes only;
  // `setup.mjs runtime verify` re-hashes); engine.health checks every required
  // part and the runtime interpreter.
  const runtime = (o.checkRuntime ?? checkRuntime)(o.home, platformKey(platform, o.arch ?? process.arch), undefined, hearingOf(settings));
  if (runtime.damaged.length) fail('runtime');
  if (!(await engine.health())) fail('runtime');
  if (!resolveRecorder({ platform, pathValue: o.pathValue, startDir: o.startDir, home: o.home, fs: o.fs })) fail('recorder');
  return 'ok';
}

/** Which of LINES a line is, for the page, which has its own words for each. Any other line is `settings`. */
export const keyOf = line => Object.keys(LINES).find(key => LINES[key] === line) ?? 'settings';

// The one line the guard prints. Every error, a parse error included, becomes a fixed line.
export async function runGuard(options = {}) {
  let timer;
  const late = new Promise(resolve => {
    timer = setTimeout(() => resolve(LINES.late), DEADLINE_MS);
    timer.unref?.();
  });
  try {
    return await Promise.race([check(options), late]);
  } catch (e) {
    return e instanceof Fail ? e.line : LINES.settings;
  } finally {
    clearTimeout(timer);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let line;
  try {
    line = await runGuard({ home: homedir(), projectDir: process.cwd(), pathValue: process.env.PATH ?? process.env.Path, startDir: process.cwd() });
  } catch {
    line = LINES.settings;
  }
  process.stdout.write(`${line}\n`, () => process.exit(line === 'ok' ? 0 : 1));
}
