// The mic's state and the panel's line (GRIM-111, S5 and claim 11; docs/spec/incantation/03-modules.md): what the
// service reads from Incantation's run folder, the word it writes there, and the stop it sends.

import { after, beforeEach, test } from 'node:test';
import type { AddressInfo } from 'node:net';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FRESH_MS } from '../mic-view.ts';
import { parseStart } from '../mic-view.ts';
import { askStart, previewMic, readJoined, readMic, readSpeakers, readSpoken, readStarting, reloadMic, stopMic, writeMicCommand } from './mic.ts';

const NOW = 1_700_000_000_000;
const DIGITS = '000012345678765432100000';

const work = mkdtempSync(join(tmpdir(), 'gbm-'));
let home: string, run: any, count = 0;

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
  assert.equal(readMic(home, NOW + FRESH_MS)!.voice, 'muted');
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
  assert.equal(readMic(home, NOW)!.voice, 'on');
  writeFileSync(join(run, 'voice'), 'on'.padEnd(17));
  assert.equal(readMic(home, NOW), null);
});

test('each of the four words is written whole, over one of the same switch that the listener has not read yet, and beside one of the other', () => {
  for (const [word, file] of [['unmute', 'command'], ['mute', 'command'], ['unmute-voice', 'command-voice'], ['mute-voice', 'command-voice']]) {
    assert.deepEqual(writeMicCommand(word, home), { written: word });
    assert.equal(readFileSync(join(run, file), 'utf8'), word);
  }
  assert.equal(readFileSync(join(run, 'command'), 'utf8'), 'mute');
  rmSync(join(run, 'command'));
  assert.deepEqual(writeMicCommand('unmute-voice', home), { written: 'unmute-voice' });
  assert.equal(readFileSync(join(run, 'command'), 'utf8'), 'unmute-voice', 'the first file, once it is read');
});

test('GRIM-749: a Remove of the longest name that the listener has not read yet stays, and a mute goes beside it', () => {
  const waiting = `remove ${'É'.repeat(24)}`;
  writeFileSync(join(run, 'command'), waiting);
  assert.deepEqual(writeMicCommand('mute', home), { written: 'mute' });
  assert.deepEqual(['command', 'command-mic'].map(file => readFileSync(join(run, file), 'utf8')), [waiting, 'mute']);
});

test('any other command is refused and nothing is written', () => {
  for (const command of ['', 'stop', 'MUTE', 'mute\n', ['mute'], null, undefined]) {
    assert.match((writeMicCommand(command, home) as { refused: string }).refused, /^command: /, JSON.stringify(command));
  }
  assert.equal(existsSync(join(run, 'command')), false);
});

test('without the run folder a command is refused, and no folder is made', () => {
  rmSync(join(home, '.grimoire'), { recursive: true });
  assert.match((writeMicCommand('mute', home) as { refused: string }).refused, /has not run/);
  assert.deepEqual(readdirSync(home), []);
});

test('a command path that is no plain file is refused and left as it was', () => {
  mkdirSync(join(run, 'command'));
  assert.match((writeMicCommand('mute', home) as { refused: string }).refused, /could not be written/);
  assert.deepEqual(readdirSync(join(run, 'command')), []);
  if (process.platform === 'win32') return;
  // A folder fails the write by itself. This device would take it.
  rmSync(join(run, 'command'), { recursive: true });
  symlinkSync('/dev/null', join(run, 'command'));
  assert.match((writeMicCommand('mute', home) as { refused: string }).refused, /could not be written/);
});

test('the newest lines said are read, and a file that is absent, too long or not in its one shape is no lines', () => {
  const path = join(run, 'spoken');
  assert.deepEqual(readSpoken(home), []);
  const lines = Array.from({ length: 20 }, (_, n) => `${n} ${'é'.repeat(798)}`);
  writeFileSync(path, JSON.stringify({ from: 2, lines }));
  assert.deepEqual(readSpoken(home), lines.map(text => ({ text })));
  writeFileSync(path, JSON.stringify({ from: 0, lines: ['a', 'b'], own: 'Wisp', by: [null, 'Chef'] }));
  assert.deepEqual(readSpoken(home), [{ text: 'a' }, { text: 'b', by: 'Chef' }]);
  writeFileSync(path, JSON.stringify({ from: 0, lines: ['a', 'b'], own: 'Wisp', by: ['Chef'] }));
  assert.deepEqual(readSpoken(home), [{ text: 'a' }, { text: 'b' }], 'names that do not match the lines name nobody');
  for (const text of ['{', '{"lines":[1]}', JSON.stringify({ from: 0, lines: ['x'.repeat(200_000)] })]) {
    writeFileSync(path, text);
    assert.deepEqual(readSpoken(home), [], text.slice(0, 20));
  }
});

// Holds incantation C114.
test('the chats that are in the room are read, and a file that is absent, old or not in its one shape names nobody', () => {
  const path = join(run, 'joined');
  assert.deepEqual(readJoined(home, NOW), []);
  const kept = { chat: 'a'.repeat(32), name: 'Chef', app: 'codex' };
  const read = (file: object) => (writeFileSync(path, JSON.stringify({ stamp: NOW, ...file })), readJoined(home, NOW));
  assert.deepEqual(read({ chats: [{ ...kept, is: null }] }), [kept]);
  for (const is of ['answering', 'busy', 'gone']) assert.deepEqual(read({ chats: [{ ...kept, is }] }), [{ ...kept, is }]);
  const scout = { chat: 'b'.repeat(32), name: 'Scout', app: 'antigravity' };
  for (const bad of [{ app: 'vim' }, { app: 'toString' }, { name: 'Chef: "yes"' }, { name: 'x'.repeat(25) }, { chat: 7 }]) assert.deepEqual(read({ chats: [{ ...kept, ...bad }, scout] }), [scout], JSON.stringify(bad));
  for (const bad of [{ stamp: NOW - 60_000 }, { stamp: 'now' }, { chats: 'Chef' }, { chats: undefined }, { more: 'x'.repeat(1100) }]) assert.deepEqual(read({ chats: [scout], ...bad }), [], JSON.stringify(bad));
  // The largest file the listener writes: three chats, each with the longest id, and a name of 24 letters of three bytes.
  const longest = ['a', 'b', 'c'].map(one => ({ chat: one.repeat(64), name: 'न'.repeat(24), app: 'antigravity', is: 'answering' }));
  assert.deepEqual(read({ chats: longest }), longest);
  rmSync(path);
});

const CHAT = '0b8f2c1e-0000-4000-8000-000000000001';

test('a request to start voice names its chat, and holds for ten seconds', () => {
  assert.equal(askStart(CHAT, home, NOW), NOW);
  const text = readFileSync(join(run, 'start'), 'utf8');
  assert.deepEqual(parseStart(text, NOW + 10_000), { stamp: NOW, chat: CHAT });
  assert.equal(parseStart(text, NOW + 10_001), null);
  for (const bad of ['', `${NOW}`, `${NOW} me`, `${NOW} ${CHAT} more`, undefined]) assert.equal(parseStart(bad, NOW), null, bad);
});

test('without the run folder no start is asked for, and no folder is made', () => {
  rmSync(join(home, '.grimoire'), { recursive: true });
  assert.equal(askStart(CHAT, home, NOW), undefined);
  assert.deepEqual(readdirSync(home), []);
});

// The skill's own listener takes this stop in tests/brigade-voice.test.mts.
const TOKEN = 'ab'.repeat(32);

/** A made-up listener on a port of its own, which answers everything with `answer`. */
async function channel(t: TestContext, answer: string) {
  const got: string[] = [];
  const server = createServer(socket => socket.on('error', () => {}).on('data', data => {
    got.push(String(data));
    socket.end(answer);
  }));
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  return { got, port: (server.address() as AddressInfo).port };
}

test('a stop goes to the listener with the token of its file, and only its own answer counts', async t => {
  for (const [answer, isStopped] of [['stopped\n', true], ['alive\n', false], ['', false]] satisfies [string, boolean][]) {
    const { got, port } = await channel(t, answer);
    writeFileSync(join(run, 'listen.json'), JSON.stringify({ port, token: TOKEN }));
    const given = await stopMic(home);
    if (isStopped) assert.deepEqual(given, { stopped: true });
    else assert.match((given as { refused: string }).refused, /may still be open/, JSON.stringify(answer));
    assert.deepEqual(got, [`stop ${TOKEN}\n`]);
  }
});

test('with no listener, or a file that is not its own, a stop is refused and nothing is sent', async t => {
  const { got, port } = await channel(t, 'stopped\n');
  const path = join(run, 'listen.json');
  assert.match((await stopMic(home) as { refused: string }).refused, /did not answer/, 'no file');
  const good = JSON.stringify({ port, token: TOKEN });
  const bad = [{ port }, { port, token: `${TOKEN}\nstop` }, { port: String(port), token: TOKEN }, { port: 70_000, token: TOKEN }].map(given => JSON.stringify(given));
  for (const text of ['{', 'null', '[]', ...bad, good.padEnd(300)]) {
    writeFileSync(path, text);
    assert.match((await stopMic(home) as { refused: string }).refused, /did not answer/, text);
  }
  assert.deepEqual(got, []);
});

test('reloadMic and previewMic talk to the listener channel and detect older listeners via ping', async t => {
  const { got, port } = await channel(t, 'reloaded\n');
  writeFileSync(join(run, 'listen.json'), JSON.stringify({ port, token: TOKEN }));
  assert.equal(await reloadMic(home), true);
  assert.deepEqual(got, [`reload ${TOKEN}\n`]);

  // Preview replies: previewed, voice-muted, busy.
  for (const [ans, want] of [
    ['previewed\n', { ok: true }],
    ['voice-muted\n', { status: 'voice-muted' }],
    ['busy\n', { status: 'busy' }],
  ] satisfies [string, { ok: boolean; } | { status: string; }][]) {
    const ch = await channel(t, ans);
    writeFileSync(join(run, 'listen.json'), JSON.stringify({ port: ch.port, token: TOKEN }));
    assert.deepEqual(await previewMic('One sec.', home), want);
    assert.deepEqual(JSON.parse(ch.got[0]), { preview: 'One sec.', token: TOKEN });
  }

  // Older listener: closes socket on unknown JSON line, but responds `alive\n` to `ping`.
  const old = createServer(socket => socket.once('data', data => {
    const line = data.toString('utf8');
    if (line === `ping ${TOKEN}\n`) socket.end('alive\n');
    else socket.destroy();
  }));
  await new Promise<void>(done => old.listen(0, '127.0.0.1', done));
  t.after(() => old.close());
  writeFileSync(join(run, 'listen.json'), JSON.stringify({ port: (old.address() as AddressInfo).port, token: TOKEN }));
  assert.deepEqual(await previewMic('One sec.', home), { status: 'older-listener' });
});

// incantation C55 and claim 5: who the listener hears now, read only in its one shape.
const SAM = '[voice from Sam on "Pixel"]';
const LEES = '[voice from Lee on "Lee phone"]';
const speakers = (tags: unknown, stamp: unknown = NOW) => writeFileSync(join(run, 'speakers'), `${JSON.stringify({ stamp, tags })}\n`);

test('a fresh speakers file gives its tags, the PC mic as an empty one, in their order', () => {
  speakers(['', SAM, LEES]);
  assert.deepEqual(readSpeakers(home, NOW), ['', SAM, LEES]);
  assert.deepEqual(readSpeakers(home, NOW + FRESH_MS), ['', SAM, LEES]);
  speakers([]);
  assert.deepEqual(readSpeakers(home, NOW), []);
});

// Holds incantation C173.
test('a speakers file says that the voice is starting only while it is fresh and says so itself', () => {
  assert.equal(readStarting(home, NOW), false, 'absent');
  const says = (starting: unknown) => writeFileSync(join(run, 'speakers'), JSON.stringify({ stamp: NOW, tags: [], starting }));
  says(true);
  assert.equal(readStarting(home, NOW), true);
  assert.deepEqual(readSpeakers(home, NOW), []);
  assert.equal(readStarting(home, NOW + FRESH_MS + 1), false, 'stale');
  says('true');
  assert.equal(readStarting(home, NOW), false);
  speakers([]);
  assert.equal(readStarting(home, NOW), false, 'ready, or an older listener');
});

test('a stale, absent, oversized or misshapen speakers file gives no one', () => {
  assert.deepEqual(readSpeakers(home, NOW), [], 'absent');
  speakers([SAM]);
  assert.deepEqual(readSpeakers(home, NOW + FRESH_MS + 1), [], 'stale');
  assert.deepEqual(readSpeakers(home, NOW - FRESH_MS - 1), [], 'stamped too far ahead');
  speakers([SAM], String(NOW));
  assert.deepEqual(readSpeakers(home, NOW), [], 'a stamp that is no number');
  for (const [tags, why] of [
    [[SAM, 'Sam said hello'], 'a heard word'],
    [['[voice] hello'], 'a line, not a tag'],
    [[`${SAM} and more`], 'text after the tag'],
    [[`x${SAM}`], 'text before the tag'],
    [['[voice from -Sam on "Pixel"]'], 'a name no join takes'],
    [[1], 'not a string'],
    [Array(8).fill(SAM), 'more than seven'],
  ] satisfies [unknown[], string][]) {
    speakers(tags);
    assert.deepEqual(readSpeakers(home, NOW), [], why);
  }
  writeFileSync(join(run, 'speakers'), 'not json\n');
  assert.deepEqual(readSpeakers(home, NOW), [], 'not JSON');
  writeFileSync(join(run, 'speakers'), JSON.stringify({ stamp: NOW, tags: [''], pad: 'x'.repeat(4096) }));
  assert.deepEqual(readSpeakers(home, NOW), [], 'over 4 KB');
  rmSync(join(run, 'speakers'));
  mkdirSync(join(run, 'speakers'));
  assert.deepEqual(readSpeakers(home, NOW), [], 'a folder');
});

// incantation C55: the word joined devices show while this computer is muted.
test('the room\'s word comes with a muted mic alone, and only as a fresh word the listener writes', () => {
  const write = (word: string, body?: { stamp: number; tags: string[]; room?: string }) => {
    writeFileSync(join(run, 'voice'), 'on\n');
    writeFileSync(join(run, 'levels'), `${NOW} ${word} ${DIGITS}\n`);
    rmSync(join(run, 'speakers'), { recursive: true, force: true });
    if (body) writeFileSync(join(run, 'speakers'), JSON.stringify(body));
  };
  const room = () => readMic(home, NOW)!.room;
  write('muted', { stamp: NOW, tags: [SAM], room: 'hearing' });
  assert.equal(room(), 'hearing');
  assert.deepEqual(readSpeakers(home, NOW), [SAM]);
  write('listening', { stamp: NOW, tags: [], room: 'hearing' });
  assert.equal(room(), undefined, 'not muted');
  write('muted', { stamp: NOW, tags: [] });
  assert.equal(room(), undefined, 'an older listener');
  write('muted', { stamp: NOW, tags: [], room: 'Sam said hello' });
  assert.equal(room(), undefined, 'no state word');
  write('muted', { stamp: NOW - FRESH_MS - 1, tags: [], room: 'hearing' });
  assert.equal(room(), undefined, 'stale');
  write('muted');
  assert.equal(room(), undefined, 'absent');
});
