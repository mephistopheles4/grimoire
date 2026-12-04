// The mic's state and the panel's line (GRIM-111, S5 and claim 11; docs/spec/0023-incantation-page.md, S8): what the
// service reads from Incantation's run folder, the word it writes there, and the stop it sends.

import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FRESH_MS } from '../mic-view.ts';
import { readMic, stopMic, writeMicCommand } from './mic.ts';

const NOW = 1_700_000_000_000;
const DIGITS = '000012345678765432100000';

const work = mkdtempSync(join(tmpdir(), 'gbm-'));
let home, run, count = 0;

beforeEach(() => {
  home = join(work, `home-${count++}`);
  run = join(home, '.grimoire', 'incantation', 'run');
  mkdirSync(run, { recursive: true });
  writeFileSync(join(run, 'levels'), `${NOW} hearing ${DIGITS}\n`);
  writeFileSync(join(run, 'voice'), 'on\n');
});

after(() => rmSync(work, { recursive: true, force: true }));

test('a fresh reading gives the frame and whether the voice is muted', () => {
  assert.deepEqual(readMic(home, NOW), { stamp: NOW, word: 'hearing', digits: DIGITS, voice: 'on' });
  writeFileSync(join(run, 'voice'), 'muted\n');
  assert.equal(readMic(home, NOW + FRESH_MS).voice, 'muted');
});

test('a stale reading is none', () => {
  assert.equal(readMic(home, NOW + FRESH_MS + 1), null);
});

test('with either file absent, not a plain file or not in its one shape, there is no reading', () => {
  for (const file of ['levels', 'voice']) {
    const path = join(run, file);
    const good = readFileSync(path);
    rmSync(path);
    assert.equal(readMic(home, NOW), null, `no ${file}`);
    mkdirSync(path);
    assert.equal(readMic(home, NOW), null, `${file} is a folder`);
    rmSync(path, { recursive: true });
    writeFileSync(path, 'loud\n');
    assert.equal(readMic(home, NOW), null, `${file} says something else`);
    writeFileSync(path, good);
    assert.ok(readMic(home, NOW), `${file} is back`);
  }
});

test('a voice file over 16 bytes gives no reading, though its word is a good one', () => {
  writeFileSync(join(run, 'voice'), 'on'.padEnd(16));
  assert.equal(readMic(home, NOW).voice, 'on');
  writeFileSync(join(run, 'voice'), 'on'.padEnd(17));
  assert.equal(readMic(home, NOW), null);
});

test('each of the two words is written whole, over one the listener has not read yet', () => {
  for (const word of ['unmute', 'mute']) {
    assert.deepEqual(writeMicCommand(word, home), { written: word });
    assert.equal(readFileSync(join(run, 'command'), 'utf8'), word);
  }
});

test('any other command is refused and nothing is written', () => {
  for (const command of ['', 'stop', 'mute-voice', 'MUTE', 'mute\n', ['mute'], null, undefined]) {
    assert.match(writeMicCommand(command, home).refused, /^command: /, JSON.stringify(command));
  }
  assert.equal(existsSync(join(run, 'command')), false);
});

test('without the run folder a command is refused, and no folder is made', () => {
  rmSync(join(home, '.grimoire'), { recursive: true });
  assert.match(writeMicCommand('mute', home).refused, /has not run/);
  assert.deepEqual(readdirSync(home), []);
});

test('a command path that is no plain file is refused and left as it was', () => {
  mkdirSync(join(run, 'command'));
  assert.match(writeMicCommand('mute', home).refused, /could not be written/);
  assert.deepEqual(readdirSync(join(run, 'command')), []);
  if (process.platform === 'win32') return;
  // A folder fails the write by itself. This device would take it.
  rmSync(join(run, 'command'), { recursive: true });
  symlinkSync('/dev/null', join(run, 'command'));
  assert.match(writeMicCommand('mute', home).refused, /could not be written/);
});

// The skill's own listener takes this stop in tests/brigade-voice.test.mjs.
const TOKEN = 'ab'.repeat(32);

/** A made-up listener on a port of its own, which answers everything with `answer`. */
async function channel(t, answer) {
  const got = [];
  const server = createServer(socket => socket.on('error', () => {}).on('data', data => {
    got.push(String(data));
    socket.end(answer);
  }));
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  return { got, port: server.address().port };
}

test('a stop goes to the listener with the token of its file, and only its own answer counts', async t => {
  for (const [answer, isStopped] of [['stopped\n', true], ['alive\n', false], ['', false]]) {
    const { got, port } = await channel(t, answer);
    writeFileSync(join(run, 'listen.json'), JSON.stringify({ port, token: TOKEN }));
    const given = await stopMic(home);
    if (isStopped) assert.deepEqual(given, { stopped: true });
    else assert.match(given.refused, /may still be open/, JSON.stringify(answer));
    assert.deepEqual(got, [`stop ${TOKEN}\n`]);
  }
});

test('with no listener, or a file that is not its own, a stop is refused and nothing is sent', async t => {
  const { got, port } = await channel(t, 'stopped\n');
  const path = join(run, 'listen.json');
  assert.match((await stopMic(home)).refused, /did not answer/, 'no file');
  const good = JSON.stringify({ port, token: TOKEN });
  const bad = [{ port }, { port, token: `${TOKEN}\nstop` }, { port: String(port), token: TOKEN }, { port: 70_000, token: TOKEN }].map(given => JSON.stringify(given));
  for (const text of ['{', 'null', '[]', ...bad, good.padEnd(300)]) {
    writeFileSync(path, text);
    assert.match((await stopMic(home)).refused, /did not answer/, text);
  }
  assert.deepEqual(got, []);
});
