// Tests of how listen.mjs opens the recorder and how the recorder ends (incantation C5), with real processes. CI runs this file
// on Linux, macOS and Windows.

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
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
import { LISTEN, cli, comes, makeHome, until } from './incantation-listen-fixture.mts';

/**
 * Runs a listener as a program of its own, and lets `end` end it once its recorder is on. The recorder gives one sound and no
 * more, and holds a connection to this test, which closes with it. Gives the signal that the recorder was told to stop with, or ''.
 */
async function toldAtEnd(t: TestContext, end: (program: ChildProcess, home: string) => unknown) {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const connected = once(server, 'connection');
  const home = makeHome();
  const recorder = join(home, 'a $(exit 9); recorder.cjs'); // sh reads none of its name as script
  writeFileSync(recorder, `#!${process.execPath}
    process.stdout.on('error', () => {});
    process.stdout.write('.');
    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => test.end(signal));
    const test = require('node:net').connect(${(server.address() as AddressInfo).port}, '127.0.0.1').on('close', () => process.exit());`, { mode: 0o755 });
  // It ends as the command line does. Windows runs no script by its first line, so there Node opens the recorder.
  const code = `
    import { openWith } from ${JSON.stringify(pathToFileURL(LISTEN).href)};
    import { fakeRecorder, rig } from ${JSON.stringify(pathToFileURL(join(import.meta.dirname, 'incantation-listen-fixture.mts')).href)};
    const recorder = fakeRecorder({ path: process.env.TEST_RECORDER });
    if (process.platform !== 'win32') delete recorder.spawn;
    else recorder.spawn = file => openWith(process.execPath, [file], { cwd: process.env.TEST_HOME, platform: 'win32' });
    const listener = await rig({ home: process.env.TEST_HOME, recorder }).start();
    process.on('SIGINT', () => listener.stop('ended'));
    process.stdout.write('ready');
    await listener.done;
    process.exit();`;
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
  await comes(ready, 'the listener is up');
  let told = '';
  recorderSide.on('error', () => {});
  recorderSide.on('data', d => (told += d));
  // Not `once` of node:events, which fails on an error: Windows ends the connection of a killed program with a reset.
  const gone = new Promise(done => recorderSide!.once('close', done));
  await end(program, home);
  await comes(gone, 'the recorder ends');
  return told;
}

test('GRIM-697: the recorder ends when its program is gone', async t => {
  assert.equal(await toldAtEnd(t, program => program.kill('SIGKILL')), '');
});

test('GRIM-697: a stop and a Ctrl+C in the terminal tell the recorder to stop', { skip: process.platform === 'win32' && 'Windows has no such signals' }, async t => {
  const signal = process.platform === 'darwin' ? 'SIGINT' : 'SIGTERM';
  assert.equal(await toldAtEnd(t, (_, home) => cli(home, 'stop')), signal);
  // A terminal sends its Ctrl+C to the whole group of the program.
  assert.equal(await toldAtEnd(t, program => process.kill(-program.pid!, 'SIGINT')), signal);
});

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
