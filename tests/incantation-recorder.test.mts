// Tests of how the listener and the setup wizard open the recorder, and how it ends (incantation C5 and C62), with real processes. CI runs this file
// on Linux, macOS and Windows.

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import { createServer } from 'node:net';
import type { AddressInfo, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { openWith } from '../skills/incantation/scripts/listen.mjs';
import { isRunning } from '../brigade/service/wait.mts';
import { cli, comes, makeHome, until } from './incantation-listen-fixture.mts';

const urlOf = (path: string) => JSON.stringify(pathToFileURL(join(import.meta.dirname, path)).href);

// It ends as the command line does. Windows runs no script by its first line, so there Node opens the recorder.
const LISTENER = `
  import { openWith } from ${urlOf('../skills/incantation/scripts/listen.mjs')};
  import { fakeRecorder, rig } from ${urlOf('incantation-listen-fixture.mts')};
  const recorder = fakeRecorder({ path: process.env.TEST_RECORDER });
  if (process.platform !== 'win32') delete recorder.spawn;
  else recorder.spawn = file => openWith(process.execPath, [file], { cwd: process.env.TEST_HOME, platform: 'win32' });
  const listener = await rig({ home: process.env.TEST_HOME, recorder }).start();
  process.on('SIGINT', () => listener.stop('ended'));
  process.stdout.write('ready');
  await listener.done;
  process.exit();`;

// The wizard at the mic's level, for the first mic of its own list. A SIGINT stands for the page's end of asking, and the
// program goes on after it.
const WIZARD = `
  import { dirname } from 'node:path';
  import { stayOpen } from ${urlOf('../brigade/service/wait.mts')};
  import { runSetup } from ${urlOf('../skills/incantation/scripts/setup.mjs')};
  import { fakeRecorder } from ${urlOf('incantation-listen-fixture.mts')};
  const [home, recorder] = [process.env.TEST_HOME, process.env.TEST_RECORDER];
  const options = { home, startDir: home, pathValue: dirname(recorder), fs: { isFile: p => p === recorder, realpath: p => p }, list: fakeRecorder().list, stdinEnded: () => new Promise(done => process.on('SIGINT', done)) };
  const { stamp } = JSON.parse((await runSetup(['wizard', 'devices'], options)).lines.at(-1));
  void runSetup(['wizard', 'level', '0', stamp], options);
  stayOpen();
  process.stdout.write('ready');`;

// The signal the listener stops its recorder with.
const STOP = process.platform === 'darwin' ? 'SIGINT' : 'SIGTERM';

/**
 * Runs `code` as a program of its own, and lets `end` end it once its recorder is on. The recorder gives one sound and no
 * more, and holds a connection to this test, which closes with it. Gives the signal that the recorder was told to stop with, or ''.
 * With `ignores`, the recorder goes on after such a signal.
 */
async function toldAtEnd(t: TestContext, code: string, end: (program: ChildProcess, home: string) => unknown, { ignores = false } = {}) {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const connected = once(server, 'connection');
  const home = makeHome();
  const folder = join(home, 'a $(exit 9); folder'); // sh reads none of its name as script
  mkdirSync(folder);
  const recorder = join(folder, 'ffmpeg');
  writeFileSync(recorder, `#!${process.execPath}
    process.stdout.on('error', () => {});
    process.stdout.write('.');
    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => test.${ignores ? 'write' : 'end'}(signal));
    const test = require('node:net').connect(${(server.address() as AddressInfo).port}, '127.0.0.1').on('close', () => process.exit());`, { mode: 0o755 });
  const program = spawn(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, TEST_HOME: home, TEST_RECORDER: recorder }, stdio: ['ignore', 'pipe', 'ignore'], detached: process.platform !== 'win32', windowsHide: true });
  const ready = once(program.stdout!, 'data');
  let recorderSide: Socket | undefined;
  t.after(() => {
    program.kill('SIGKILL');
    recorderSide?.destroy(); // which ends the stand-in too
    server.close();
    rmSync(home, { recursive: true, force: true });
  });
  [recorderSide] = (await comes(connected, 'the recorder is on')) as [Socket];
  await comes(ready, 'the program is up');
  let told = '';
  recorderSide.on('error', () => {});
  recorderSide.on('data', d => (told += d));
  // Not `once` of node:events, which fails on an error: Windows ends the connection of a killed program with a reset.
  const gone = new Promise(done => recorderSide!.once('close', done));
  await end(program, home);
  await comes(gone, 'the recorder ends');
  return told;
}

// Holds incantation C5.
test('GRIM-697: the recorder ends when its program is gone', async t => {
  assert.equal(await toldAtEnd(t, LISTENER, program => program.kill('SIGKILL')), '');
});

// Holds incantation C62.
test('GRIM-698: the setup wizard\'s recorder ends when its program is gone', { skip: process.platform === 'win32' && 'the wizard finds only an ffmpeg.exe there' }, async t => {
  assert.equal(await toldAtEnd(t, WIZARD, program => program.kill('SIGKILL')), '');
});

// Holds incantation C62.
test('GRIM-699: the setup wizard stops its recorder as the listener does', { skip: process.platform === 'win32' && 'the wizard finds only an ffmpeg.exe there' }, async t => {
  assert.equal(await toldAtEnd(t, WIZARD, program => program.kill('SIGINT'), { ignores: true }), STOP);
});

test('GRIM-697: a stop and a Ctrl+C in the terminal tell the recorder to stop', { skip: process.platform === 'win32' && 'Windows has no such signals' }, async t => {
  assert.equal(await toldAtEnd(t, LISTENER, (_, home) => cli(home, 'stop')), STOP);
  // A terminal sends its Ctrl+C to the whole group of the program.
  assert.equal(await toldAtEnd(t, LISTENER, program => process.kill(-program.pid!, 'SIGINT')), STOP);
});

// Holds incantation C5.
test('GRIM-697: nothing of a recorder is left once it has ended', { skip: process.platform === 'win32' && 'Windows has no process groups' }, async t => {
  const recorder = openWith(process.execPath, ['-e', 'require("node:net").createServer().listen(0, "127.0.0.1"); process.stdout.write(".");'], { cwd: tmpdir(), platform: process.platform });
  t.after(() => recorder.kill('SIGKILL'));
  await comes(once(recorder.stdout!, 'data'), 'the recorder is on');
  const group = -recorder.pid!;
  assert.ok(isRunning(group));
  const exited = once(recorder, 'exit');
  recorder.kill('SIGTERM');
  assert.deepEqual(await comes(exited, 'the recorder ends'), [null, 'SIGTERM']);
  await until(() => !isRunning(group), 'its group is gone');
});
