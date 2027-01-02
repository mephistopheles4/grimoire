// Tests of guard.mjs (docs/adr/0025-incantation-uses-one-local-speech-runtime.md),
// on a fake engine, a fake recorder file system and a fixture home.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs, { chmodSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join, posix, win32 } from 'node:path';
import { LINES, runGuard } from '../skills/incantation/scripts/guard.mjs';
import { checkPressed } from '../skills/incantation/scripts/press.mjs';
import { ensureState, settingsPath, writeWhole } from '../skills/incantation/scripts/lib.mjs';
import { ARCHIVES, FILES } from '../skills/incantation/scripts/runtime/pins.mjs';
import { HANG_MS } from '../brigade/service/wait.mts';
import { platformKey, pythonExe, runtimeDir } from '../skills/incantation/scripts/runtime/install.mjs';

const win = process.platform === 'win32';
const BIN = win ? 'C:\\fake\\bin' : '/fake/bin';
const RECORDER = win ? win32.join(BIN, 'ffmpeg.exe') : posix.join(BIN, 'ffmpeg');
const PLANTED = 'sk-planted-fake-key-0123456789abcdef';

const fakeFs = {
  isFile: (p: any) => p === RECORDER,
  realpath: (p: any) => p,
};

function fixture({ settings = {}, claude, project }: { settings?: object; claude?: unknown; project?: unknown } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'incantation-guard-'));
  ensureState(home);
  writeWhole(settingsPath(home), JSON.stringify({ engine: 'sherpa', profile: 'everly', device: { index: 0, stamp: '0123456789abcdef' }, recorder: RECORDER, endOfSpeechMs: 1000, ...settings }));
  const claudeJson = claude ?? { mcpServers: {}, projects: {} };
  writeFileSync(join(home, '.claude.json'), typeof claudeJson === 'string' ? claudeJson : JSON.stringify(claudeJson));
  const projectDir = mkdtempSync(join(tmpdir(), 'incantation-project-'));
  if (project) writeFileSync(join(projectDir, '.mcp.json'), JSON.stringify(project));
  return { home, projectDir, remove: () => (rmSync(home, { recursive: true, force: true }), rmSync(projectDir, { recursive: true, force: true })) };
}

const engine = (over = {}) => ({ name: 'sherpa', health: async () => true, ...over });

const guard = (f: any, over = {}) =>
  runGuard({ home: f.home, projectDir: f.projectDir, pathValue: BIN, startDir: f.projectDir, fs: fakeFs, engine: engine(), checkRuntime: () => ({ damaged: [], ok: true, states: {} }), ...over });

const noValues = (line: string) => {
  assert.ok(!/127\.0\.0\.1|17493|fake|[\\/]Users|[\\/]home|sk-/.test(line), line);
  assert.ok(Object.values(LINES).includes(line) || line === 'ok', line);
};

test('ok with valid settings, a healthy sherpa engine and a fake recorder', async t => {
  const f = fixture();
  t.after(f.remove);
  assert.equal(await guard(f), 'ok');
  const given = { home: f.home, projectDir: f.projectDir, pathValue: BIN, startDir: f.projectDir, fs: fakeFs, engine: engine(), checkRuntime: () => ({ damaged: [], ok: true, states: {} }) };
  assert.equal(await checkPressed(given), 'ok', 'and for a press');
});

// Holds incantation C46.
test('ok when ffmpeg has moved since setup, with the settings left as they are', async t => {
  const f = fixture({ settings: { recorder: win ? 'C:\\elsewhere\\ffmpeg.exe' : '/elsewhere/ffmpeg' } });
  t.after(f.remove);
  assert.equal(await guard(f), 'ok');
});

test('each check fails with its fixed line and no value, including pre-retirement settings', async t => {
  const cases = [
    [{}, { nodeVersion: '22.11.0' }, 'node'],
    [{}, { nodeVersion: '23.9.0' }, 'node'],
    [{ settings: { port: 17493 } }, {}, 'settings'],
    [{ settings: { engine: undefined } }, {}, 'settings'],
    [{ settings: { profile: 'bella' } }, {}, 'settings'],
    [{ settings: { engine: 'voicebox' } }, {}, 'engine'],
    [{ settings: { engine: 'elsewhere' } }, {}, 'engine'],
    [{ settings: { engine: '../../evil' } }, {}, 'settings'],
    [{}, { pathValue: '' }, 'recorder'],
    [{}, { checkRuntime: () => ({ damaged: ['hearing'], ok: false, states: {} }) }, 'runtime'],
    [{}, { engine: engine({ health: async () => false }) }, 'runtime'],
  ] satisfies [{ settings?: object }, { nodeVersion?: string; pathValue?: string; checkRuntime?: () => object; engine?: object }, keyof typeof LINES][];
  for (const [fx, over, key] of cases) {
    const f = fixture(fx);
    const line = await guard(f, over);
    f.remove();
    assert.equal(line, LINES[key], `${key}: ${line}`);
    noValues(line);
  }
  assert.equal((LINES as Record<string, string>).health, undefined);
  assert.equal((LINES as Record<string, string>).reach, undefined);
});

test('it gives the late line when a check is still running at its deadline', async t => {
  const f = fixture();
  t.after(f.remove);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let settled = false;
  let line;
  guard(f, { engine: engine({ health: () => new Promise(() => {}) }) }).then(value => {
    settled = true;
    line = value;
  });
  // 1999 + 1 is DEADLINE_MS in guard.mjs, which is not exported.
  t.mock.timers.tick(1999);
  await new Promise(setImmediate);
  assert.equal(settled, false, 'nothing before the deadline');
  t.mock.timers.tick(1);
  await new Promise(setImmediate);
  assert.equal(settled, true, 'settled at the deadline');
  assert.equal(line, LINES.late);
  noValues(line);
});

// The real sherpa engine and the real runtime check, on files of the real table
// laid at their pinned sizes in the fixture home.
// Holds incantation C7, incantation C44.
test('with the real sherpa engine, all six runtime parts pass and any missing or short part fails with runtime', async t => {
  const f = fixture();
  t.after(f.remove);
  const root = runtimeDir(f.home);
  const put = (rel: string, size: number) => {
    const p = join(root, ...rel.split('/'));
    mkdirSync(join(p, '..'), { recursive: true });
    writeFileSync(p, '');
    truncateSync(p, size);
  };
  const key = platformKey(process.platform, process.arch);
  for (const a of ARCHIVES.filter(a => a.platform === null || a.platform === key)) for (const [file, size] of a.files) put(`${a.dest}/${file}`, size as number);
  for (const g of FILES) for (const [file, size] of g.files) put(`${g.dest}${file}`, size as number);
  const python = win ? 'Scripts/python.exe' : 'bin/python';
  put(`py/${python}`, 0);
  assert.equal(join(root, 'py', ...python.split('/')), pythonExe(f.home));
  writeWhole(join(root, 'py.manifest.json'), JSON.stringify({ files: [[python, 0]] }));
  const run = () => runGuard({ home: f.home, projectDir: f.projectDir, pathValue: BIN, startDir: f.projectDir, fs: fakeFs });
  assert.equal(await run(), 'ok');
  put(`${FILES[0].dest}${FILES[0].files[0][0]}`, 1);
  assert.equal(await run(), LINES.runtime, 'a short runtime file fails');
});

test('never reads Claude Code\'s own config', async t => {
  const fixtures = [{ mcpServers: {} }, 'not json at all ' + PLANTED, { mcpServers: { voicebox: { type: 'stdio', command: '/usr/bin/bridge' } } }].map(claude => fixture({ claude }));
  // The calls of node:fs that read a file are watched, also in the modules that imported them by name.
  const watched = [
    ...(['readFileSync', 'openSync', 'readFile', 'open', 'createReadStream'] as const).map(name => t.mock.method(fs, name)),
    ...(['readFile', 'open'] as const).map(name => t.mock.method(fs.promises, name)),
  ];
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
    for (const f of fixtures) f.remove();
  });
  for (const f of fixtures) assert.equal(await guard(f), 'ok');
  const read = watched.flatMap(({ mock }) => mock.calls.map(call => String(call.arguments[0])));
  for (const f of fixtures) {
    assert.ok(read.includes(settingsPath(f.home)), 'the watch sees the reads that the guard does make');
    assert.deepEqual(read.filter(path => path.startsWith(join(f.home, '.claude')) || path === join(f.projectDir, '.mcp.json')), []);
  }
  assert.equal((LINES as Record<string, string>).mcp, undefined);
});

// A link in place of a folder: a junction on Windows, a symlink elsewhere.
const linkFolder = (target: string, path: string) => symlinkSync(target, path, win ? 'junction' : 'dir');

test('the state check follows a link or junction in place of the folder, takes any mode, and still fails on a file in its place', async t => {
  const outside = mkdtempSync(join(tmpdir(), 'incantation-outside-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  const moved = fixture();
  t.after(moved.remove);
  renameSync(join(moved.home, '.grimoire', 'incantation'), join(outside, 'incantation'));
  linkFolder(join(outside, 'incantation'), join(moved.home, '.grimoire', 'incantation'));
  assert.equal(await guard(moved), 'ok', 'a link to a folder outside home');
  if (!win) {
    const f = fixture();
    t.after(f.remove);
    for (const [path, mode] of [[join('.grimoire', 'incantation'), 0o755], [join('.grimoire', 'incantation', 'run'), 0o750], [join('.grimoire', 'incantation', 'settings.json'), 0o644]] satisfies [string, number][]) chmodSync(join(f.home, path), mode);
    assert.equal(await guard(f), 'ok', 'looser modes');
  }
  const file = fixture();
  t.after(file.remove);
  rmSync(join(file.home, '.grimoire', 'incantation', 'run'), { recursive: true });
  writeFileSync(join(file.home, '.grimoire', 'incantation', 'run'), 'x');
  assert.equal(await guard(file), LINES.state, 'a file where a folder belongs');
});

test('the command line exits 1 on a failed check, and prints only its fixed line', async t => {
  const home = mkdtempSync(join(tmpdir(), 'incantation-guard-cli-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const GUARD = fileURLToPath(new URL('../skills/incantation/scripts/guard.mjs', import.meta.url));
  const r = await new Promise<{ code: unknown; stdout: string }>(res => execFile(process.execPath, [GUARD], { cwd: home, env: { HOME: home, USERPROFILE: home, PATH: '' }, encoding: 'utf8', timeout: HANG_MS }, (e, stdout) => res({ code: e ? e.code : 0, stdout })));
  assert.equal(r.code, 1);
  assert.ok(Object.values(LINES).includes(r.stdout.trimEnd()), r.stdout);
});

test('a machine where setup has not run is missing its settings, not an unsafe folder', async t => {
  const f = fixture();
  t.after(f.remove);
  rmSync(join(f.home, '.grimoire'), { recursive: true, force: true });
  assert.equal(await guard(f), LINES.settings);
});

test('incantation C59: with hearing cohere, the guard checks the runtime for Cohere\'s files, and refuses a hearing value out of range', async t => {
  const f = fixture({ settings: { hearing: 'cohere' } });
  t.after(f.remove);
  const root = runtimeDir(f.home);
  const put = (rel: string, size: number) => {
    const p = join(root, ...rel.split('/'));
    mkdirSync(join(p, '..'), { recursive: true });
    writeFileSync(p, '');
    truncateSync(p, size);
  };
  const key = platformKey(process.platform, process.arch);
  for (const a of ARCHIVES.filter(a => a.platform === null || a.platform === key)) for (const [file, size] of a.files) put(`${a.dest}/${file}`, size as number);
  for (const g of FILES.filter(g => g.model !== 'parakeet')) for (const [file, size] of g.files) put(`${g.dest}${file}`, size as number);
  const python = win ? 'Scripts/python.exe' : 'bin/python';
  put(`py/${python}`, 0);
  writeWhole(join(root, 'py.manifest.json'), JSON.stringify({ files: [[python, 0]] }));
  const run = () => runGuard({ home: f.home, projectDir: f.projectDir, pathValue: BIN, startDir: f.projectDir, fs: fakeFs });
  assert.equal(await run(), 'ok', 'Cohere\'s files alone are a whole runtime when Cohere is the model');
  const parakeet = FILES.find(g => g.model === 'parakeet');
  put(`${parakeet!.dest}${parakeet!.files[0][0]}`, 1);
  assert.equal(await run(), 'ok', 'a short Parakeet file left on disk is not damage while Cohere is the model');
  const cohere = FILES.find(g => g.model === 'cohere');
  put(`${cohere!.dest}${cohere!.files[0][0]}`, 1);
  assert.equal(await run(), LINES.runtime, 'a short Cohere file fails');
  const g = fixture({ settings: { hearing: 'whisper' } });
  t.after(g.remove);
  assert.equal(await guard(g), LINES.settings);
});
