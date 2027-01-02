// Tests of press.mjs, which starts the listener for a press on Start listening (incantation C201, C202).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LINES, keyOf } from '../skills/incantation/scripts/guard.mjs';
import { PRESS_CODE, REASONS, claimStart, startOf } from '../skills/incantation/scripts/listen.mjs';
import { runDir } from '../skills/incantation/scripts/lib.mjs';
import { checkPressed, startPressed } from '../skills/incantation/scripts/press.mjs';
import { listening, makeHome, rig } from './incantation-listen-fixture.mts';

const PRESS = fileURLToPath(new URL('../skills/incantation/scripts/press.mjs', import.meta.url));

const child = (pid: number) => Object.assign(new EventEmitter(), { pid, isFree: false, isKilled: false, unref() { this.isFree = true; }, kill() { this.isKilled = true; } });
const runs = (one: ReturnType<typeof child>) => (() => one) as any;

test('it says listening once its own listener can be reached, and leaves it running', async t => {
  const { r } = await listening(t, { press: true });
  const own = child(process.pid);
  assert.equal(await startPressed({ home: r.home, run: runs(own) }), 'listening');
  assert.ok(own.isFree && !own.isKilled);
});

test('it gives the reason of a listener that did not start, and never takes another one for its own', async t => {
  const { r } = await listening(t);
  const other = child(process.pid + 1);
  const said = startPressed({ home: r.home, run: runs(other) });
  other.emit('exit', PRESS_CODE + REASONS.indexOf('busy'));
  assert.equal(await said, 'listener error busy');
  const broken = child(1);
  const ended = startPressed({ home: r.home, run: runs(broken) });
  broken.emit('exit', 1);
  assert.equal(await ended, 'listener error ended');
});

test('one that never answers is ended', async t => {
  const r = rig();
  t.after(r.cleanup);
  const silent = child(process.pid);
  assert.ok(claimStart(r.home));
  assert.equal(await startPressed({ home: r.home, run: runs(silent), startMs: 0 }), 'listener error ended');
  assert.ok(silent.isKilled);
  assert.ok(!existsSync(join(runDir(r.home), 'claim')), 'and keeps no place from the next start');
});

const press = (home: string, word: string, chat: string) => new Promise<string>(done =>
  execFile(process.execPath, [PRESS, word], { env: { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_PID: chat }, windowsHide: true }, (_error, out) => done(out)));

test('the real one starts a listener, whose reason comes back with no path and no setting in it', async t => {
  const home = makeHome({ engine: 'no such engine' }); // settings that are out of range
  t.after(() => rig({ home }).cleanup());
  const [checked, started, noChat] = await Promise.all([press(home, 'check', '1234'), press(home, 'start', String(process.pid)), press(home, 'start', 'none')]);
  assert.equal(checked, 'guard settings\n');
  assert.equal(started, 'listener error settings\n');
  assert.equal(noChat, 'listener error session\n');
});

test('each line of the setup check has its key, and the listen file names the listener\'s process', async t => {
  for (const [key, line] of Object.entries(LINES)) assert.equal(keyOf(line), key);
  assert.equal(keyOf('anything else'), 'settings');
  const { r } = await listening(t);
  assert.equal(JSON.parse(readFileSync(join(runDir(r.home), 'listen.json'), 'utf8')).pid, process.pid);
  assert.deepEqual(startOf(['node', 'listen.mjs', 'start', 'press']), { isHeld: false, phone: false, isPressed: true });
});
