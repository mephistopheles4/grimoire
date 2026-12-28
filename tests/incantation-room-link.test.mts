// The voice room's link and both voices (GRIM-622; docs/spec/incantation/04-claims.md), against the shared rig's fakes, with
// the test as the Brigade service on the link. The rules alone are in incantation-room.test.mts. Tones and silence only.
// Claim and S numbers in the test names are GRIM-622's own; the lasting claims are C104 to C112 of that page.

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { SPINNERS, ask, readChannel, say, waitLines } from '../skills/incantation/scripts/listen.mjs';
import { FAMILIAR_PRESETS, ROOM_VOICES, VOICES, freeVoices, observeDir, runDir, settingsPath, tracePath } from '../skills/incantation/scripts/lib.mjs';
import { messageOf, numberOf, openPhonePipe, phonePath } from '../skills/incantation/scripts/phone.mjs';
import { openRoom as openServiceRoom } from '../brigade/service/room.ts';
import { HANG_MS, LISTEN, asked, byNow, cli, comes, heldRig, joinPipe, quiet, rig, until, wait } from './incantation-listen-fixture.mts';
import { CHEF, MINUTE, SHARED, openRoom, roomRig, voicedEngine } from './incantation-room-fixture.mts';
import type { HeldRig } from './incantation-listen-fixture.mts';
import type { RoomRig } from './incantation-room-fixture.mts';

const lines = (out: any) => out.trim().split('\n').filter((l: string) => !/^(?:timing:|plays )/.test(l));

// --- the link ---

test('the link opens with the listener\'s version, and one of another version, with another token, or with a line that is no message closes', async t => {
  const r = await roomRig(t);
  const good = openRoom(r.home);
  await until(() => good.sent.length === 1, 'the listener answers');
  assert.deepEqual(good.sent, [SHARED.fromListener.room]);
  good.raw('{"type":"dance"}\n');
  await good.closes();
  for (const version of [SHARED.version - 1, SHARED.version + 1]) {
    const other = openRoom(r.home, { version });
    await other.closes();
    assert.deepEqual(other.sent, [{ type: 'out', why: 'version' }], `version ${version}`);
  }
  const stranger = openRoom(r.home, { token: 'f'.repeat(64) });
  await stranger.closes();
  assert.deepEqual(stranger.sent, []);
  const long = openRoom(r.home);
  long.raw('x'.repeat(SHARED.lineMax));
  await long.closes();
  assert.deepEqual(long.sent, [SHARED.fromListener.room]);
});

// Holds incantation C104.
test('a second chat joins on the settings that setup writes, with nothing else turned on', async t => {
  const r = await roomRig(t);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(settingsPath(r.home), 'utf8'))).sort(), ['device', 'endOfSpeechMs', 'engine', 'profile', 'recorder']);
  assert.equal(await openRoom(r.home).asks(CHEF), 'in Chef');
});

// Holds incantation C104.
test('voice starts with a setting left over from the closed room, and a second chat joins', async t => {
  const r = await roomRig(t, { settings: { voiceRoom: true } });
  assert.equal(await openRoom(r.home).asks(CHEF), 'in Chef');
});

test('a "Hi, Chef." right after the hello reaches Chef, though the mic may still hear the line', async t => {
  const r = await roomRig(t);
  const s = await r.join();
  await r.says('Hi, Chef.');
  assert.equal((await s.turn(1)).heard, 'Hi, Chef.');
});

// Holds incantation C104.
test('an invite is refused, and the link closed, before the voice is warm, for a taken name and for a voice that is not here', async t => {
  const refused = async (r: any, more = {}) => {
    const s = openRoom(r.home);
    const word = await s.asks({ ...CHEF, ...more });
    await s.closes();
    return word;
  };
  const cold = rig({ engine: voicedEngine({ warm: () => new Promise(() => {}) }) });
  t.after(cold.cleanup);
  const l = await cold.start();
  t.after(() => l.stop());
  assert.equal(await refused(cold), 'voice-off');
  const r = await roomRig(t);
  for (const name of ['wisp', 'You', 'owner']) assert.equal(await refused(r, { name }), 'name-taken', name);
  const plain = await roomRig(t, { engineOptions: { voices: ['everly'] } });
  assert.equal(await refused(plain), 'no-voice Preston Pippa Trevor');
  assert.deepEqual([r, plain].flatMap(one => one.played()), [], 'nobody says hello');
});

/** The voices of the chats that join a room whose first voice is `first`, in their order. */
function voicesAfter(first: string) {
  const taken = [first];
  while (taken.length < ROOM_VOICES.length) taken.push(freeVoices(taken)[0]!);
  return taken.slice(1);
}

// Holds incantation C110.
test("a chat that joins gets the voice furthest from Pocket TTS's English one, when that speaks for the room", async t => {
  const r = await roomRig(t);
  r.engine.ownPitch = () => 96; // Michael's
  await r.join({}, 'pippa');
});

// Holds incantation C110.
test('GRIM-749: beside each of the 37 voices three chats get three others of the room\'s, the furthest in pitch first', () => {
  assert.equal(Object.keys(VOICES).length, 37);
  for (const first of Object.keys(VOICES)) {
    const got = voicesAfter(first);
    assert.equal(new Set([first, ...got]).size, 4, first);
    assert.ok(got.every(id => (ROOM_VOICES as readonly string[]).includes(id)), first);
  }
  assert.deepEqual(voicesAfter('everly'), ['preston', 'pippa', 'trevor']);
  assert.deepEqual(voicesAfter('preston'), ['pippa', 'everly', 'trevor']);
  assert.deepEqual(voicesAfter('zoey'), ['preston', 'trevor', 'pippa']);
  assert.deepEqual(voicesAfter('morwenna-of-the-deep'), ['pippa', 'preston', 'everly']);
});

// --- a conversation ---

// Holds incantation C105.
test('claims 3, 5 and 11: a turn for Chef goes to Chef alone, Chef answers in its own voice, and Wisp reads it all with its next turn', async t => {
  const r = await roomRig(t);
  const s = await r.join();
  const waiting = wait(r.home);
  await asked(r.home, 2); // the link and the wait
  await r.says('Chef, how does the build look?');
  assert.deepEqual(await s.turn(1), { ...SHARED.fromListener.turn, n: 1, heard: 'Chef, how does the build look?', background: [] });
  assert.equal(await s.say('It is green.', 1), 'speaking');
  await r.plays('preston: It is green.');
  await r.ends();
  await r.says('Chef, and the tests?');
  await s.turn(2);
  assert.equal(await byNow(waiting), 'pending', 'Wisp is not woken');
  await r.says('Wisp, what is next?');
  assert.deepEqual(lines(waitLines(await waiting)), [
    'Heard (after reply): "Wisp, what is next?"',
    'background the owner, to Chef: "Chef, how does the build look?"',
    'background Chef said: "It is green."',
    'background the owner, to Chef: "Chef, and the tests?"',
    'in the room: Chef on codex',
  ]);
  assert.equal(await say(readChannel(r.home), 'Two reviews.', HANG_MS), 'speaking\n');
  await r.plays('everly: Two reviews.');
  await r.ends();
  await r.says('Chef, go on.');
  assert.deepEqual((await s.turn(3)).background, [
    { speaker: 'the owner', to: 'Wisp', text: 'Wisp, what is next?' },
    { speaker: 'Wisp', to: null, text: 'Two reviews.' },
  ]);
});

// Holds incantation C107.
test('claim 9: after 5 quiet minutes Chef has nothing to answer any more', async t => {
  const r = await roomRig(t);
  const s = await r.join();
  await r.says('Chef, look at it.');
  await s.turn(1);
  r.t += 5 * MINUTE;
  r.push(1000, 1);
  assert.equal(await s.say('Done.', 1), 'no-floor');
});

// Holds incantation C105.
test('GRIM-688: after a talk with Chef, the owner\'s words with no name go to Wisp, also when Wisp\'s late answer came last', async t => {
  const r = await roomRig(t);
  const s = await r.join();
  await r.says('What is on today?');
  assert.match(await wait(r.home), /What is on today/);
  await r.says('Hey, Chef, what are you up to?');
  await s.turn(1);
  const late = say(readChannel(r.home), 'Two reviews.', HANG_MS);
  assert.equal(await s.say('I look at the build.', 2), 'speaking');
  await r.plays('preston: I look at the build.');
  await r.ends();
  assert.equal(await late, 'speaking\n');
  await r.plays('everly: Two reviews.');
  await r.ends();
  await r.says('And how long will that take?');
  assert.match(await wait(r.home), /^Heard.*"And how long will that take\?"$/m);
  await r.says('Why is that?');
  assert.match(await wait(r.home), /^Heard.*"Why is that\?"$/m);
  await r.says('Chef, go on.');
  const { n } = await s.turn(2);
  assert.equal(await s.say('I go on.', n), 'speaking');
  await r.plays('preston: I go on.');
  await r.ends();
  await r.says('What is next?');
  assert.match(await wait(r.home), /^Heard.*"What is next\?"$/m, 'and when Chef spoke last');
  await s.read();
  assert.equal(s.of('turn').length, 2);
});

test('the room chat\'s lines pass wait\'s own grammar, and one that is only like them does not', () => {
  const { inRoom, left, background, answers, notHere } = SHARED.roomChat.lines;
  for (const line of [inRoom, left, ...background, answers, notHere]) assert.equal(waitLines(line), `${line}\n`);
  assert.equal(waitLines('background Ana Lee, on a phone, to Wispy: "Hi."'), 'background Ana Lee, on a phone, to Wispy: "Hi."\n');
  for (const stray of ['background Chef said: "a" and more', 'background: "a"', 'answers your question now', 'in the room: Chef on vim', 'not here: ']) assert.equal(waitLines(stray), '', stray);
});

// --- who may speak ---

// Holds incantation C107.
test('claim 9: Chef\'s owed line waits for Wisp\'s answer to a later turn, and with nothing to answer Chef can\'t speak', async t => {
  const r = await roomRig(t);
  const s = await r.join();
  await r.says('Chef, count the files.');
  await s.turn(1);
  await r.says('Wisp, what time is it?');
  assert.match(await wait(r.home), /what time is it/);
  const owed = s.say('There are twelve.', 1);
  await until(() => r.engine.synthesized.includes('There are twelve.'), 'its sound is made');
  assert.equal(await say(readChannel(r.home), 'It is noon.', HANG_MS), 'speaking\n');
  await r.plays('everly: It is noon.');
  assert.equal(await byNow(owed), 'pending');
  await r.ends();
  assert.equal(await owed, 'speaking');
  await r.plays('preston: There are twelve.');
  await r.ends();
  await r.says('Wisp, thanks a lot.');
  assert.equal(await s.say('And two folders.', 1), 'no-floor');
  assert.equal(r.played().at(-1), 'preston: There are twelve.');
});

// Holds incantation C107.
test('claim 9: Wisp\'s late line waits while Chef owes an answer, and plays after it', async t => {
  const r = await roomRig(t);
  const s = await r.join();
  await r.says('Chef, count the files.');
  await s.turn(1);
  const late = say(readChannel(r.home), 'One more thing.', HANG_MS);
  await until(() => r.engine.synthesized.includes('One more thing.'), 'its sound is made');
  assert.equal(await s.say('There are twelve.', 1), 'speaking');
  assert.equal(await byNow(late), 'pending');
  assert.equal(r.played().at(-1), 'preston: There are twelve.');
  await r.ends();
  assert.equal(await late, 'speaking\n');
  await r.plays('everly: One more thing.');
});

// Holds incantation C107.
test('claim 9: a line of Chef\'s waits 45 s for Wisp\'s answer and no longer', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  const r = await roomRig(t);
  const s = await r.join();
  await r.says('Chef, count the files.');
  await s.turn(1);
  await r.says('Wisp, what time is it?');
  await wait(r.home);
  const owed = s.say('There are twelve.', 1);
  await until(() => r.engine.synthesized.includes('There are twelve.'), 'its sound is made');
  await cli(r.home, 'ping');
  t.mock.timers.tick(44_000);
  await cli(r.home, 'ping');
  assert.equal(await byNow(owed), 'pending');
  t.mock.timers.tick(2000);
  assert.equal(await owed, 'say-failed');
});

test('claim 9: a line of Chef\'s that waits is dropped as held when a newer turn is for Chef', async t => {
  const r = await roomRig(t);
  const s = await r.join();
  await r.says('Chef, count the files.');
  await s.turn(1);
  await r.says('Wisp, what time is it?');
  await wait(r.home);
  const old = s.say('There are twelve.', 1);
  await until(() => r.engine.synthesized.includes('There are twelve.'), 'its sound is made');
  await r.says('Chef, never mind, list them.');
  assert.equal((await s.turn(2)).n, 3);
  assert.equal(await old, 'held');
  assert.equal(await s.say('A, B and C.', 3), 'speaking', 'and the newer turn is answered at once');
  assert.ok(!r.played().includes('preston: There are twelve.'));
});

// Holds incantation C107.
test('claim 8: a number that is old or was never Chef\'s plays nothing and allows nothing', async t => {
  const r = await roomRig(t);
  const s = await r.join();
  assert.equal(await s.say('Hello.', 1), 'unknown');
  await r.says('Chef, one.');
  await r.says('Chef, two.');
  await s.turn(2);
  assert.deepEqual([await s.say('Old.', 1), await s.working(1), await s.say('Made up.', 9), await s.working(9), await s.working(2)], ['held', 'held', 'unknown', 'unknown', 'go on']);
  assert.deepEqual(r.played(), ['preston: Chef here.']);
});

test('may Chef go on? The answer waits until words that are being heard are placed', async t => {
  const r = await roomRig(t);
  const s = await r.join();
  await r.says('Chef, delete the branch.');
  await s.turn(1);
  r.push(1000, 34);
  r.push(3163, 15); // the owner is talking
  const word = s.working(1);
  await s.read();
  assert.equal(await byNow(word), 'pending');
  r.words.push('Chef, no, keep it.');
  r.push(1000, 15);
  await s.turn(2);
  assert.equal(await word, 'held');
});

// --- whose yes counts ---

// Holds incantation C106, incantation C108.
test('claim 10: Chef\'s question takes the owner\'s bare yes, working waits for it, and Wisp\'s is no different', async t => {
  const r = await roomRig(t);
  const s = await r.join();
  await r.says('Chef, merge it.');
  await s.turn(1);
  assert.equal(await s.say('I merge it into main now', 1, true), 'speaking');
  assert.equal(await s.working(1), 'waiting');
  await r.plays('preston: I merge it into main now');
  await r.ends();
  await r.says('Yes.');
  const yes = await s.turn(2);
  assert.deepEqual([yes.heard, yes.answers], ['Yes.', true]);
  assert.equal(await s.working(yes.n), 'go on');

  await r.says('Wisp, send the mail.');
  await wait(r.home);
  assert.equal(await say(readChannel(r.home), 'I send it to Ana', HANG_MS, null, true), 'speaking\n');
  assert.equal(await cli(r.home, 'work-on'), 'waiting\n');
  await r.ends();
  await r.says('Chef, hold on a minute.');
  assert.equal((await s.turn(3)).answers, false);
  assert.equal(await cli(r.home, 'work-on'), 'waiting\n', 'a turn for Chef answers nothing of Wisp\'s');
  await r.says('Wisp, yes.');
  assert.doesNotMatch(await wait(r.home), /^answers your question$/m, 'the turn for Chef closed the question');
  assert.equal(await cli(r.home, 'work-on'), 'working\n');
  assert.equal(await say(readChannel(r.home), 'I send it to Ana', HANG_MS, null, true), 'speaking\n');
  await r.ends();
  await r.says('Yes, do it.');
  assert.match(await wait(r.home), /^Heard.*"Yes, do it\."\nanswers your question$/m);
});

/** The command line itself, as the session runs it. */
async function run(home: string, ...args: any) {
  const child = spawn(process.execPath, [LISTEN, ...args], { env: { ...process.env, HOME: home, USERPROFILE: home } });
  let out = '';
  child.stdout.on('data', d => (out += d));
  await new Promise(done => child.once('close', done));
  return out;
}

// Holds incantation C108.
test('claim 10: Wisp asks with the command `ask`, and the owner\'s next yes answers it', async t => {
  const r = await roomRig(t);
  await r.join();
  await r.says('Wisp, send the mail.');
  await wait(r.home);
  const file = join(observeDir(r.home), 'say-0a1b2c3d.txt');
  writeFileSync(file, 'I send it to Ana');
  const after = new Date(Date.now() + 1000); // a file's time is coarser than the clock
  utimesSync(file, after, after);
  assert.equal(await run(r.home, 'ask', '0a1b2c3d'), 'speaking\n');
  assert.equal(await cli(r.home, 'working'), 'waiting\n');
  await r.ends();
  await r.says('Yes.');
  assert.match(await wait(r.home), /^Heard.*"Yes\."\nanswers your question$/m);
  assert.equal(await run(r.home, 'pass'), 'passed\n');
  assert.match(await run(r.home, 'pass'), /^refused\nNEXT: [A-Z][^\n]*\.\n$/);
});

// Holds incantation C105.
test('claim 3: after a turn for Chef a closing phrase is for Wisp, and a turn in another language says which', async t => {
  const said = [{ text: 'Chef, o\u00f9 en est-on ?', lang: 'fr' }, 'That\'s all.'];
  const r = await roomRig(t, { engineOptions: { text: () => said.shift() } });
  const s = await r.join();
  r.t += 5000; // the hello is long over: over a line another language is no request
  await r.says('');
  assert.deepEqual((await s.turn(1)).language, SHARED.turns.language.language);
  await r.says('');
  assert.match(await wait(r.home), /^Heard.*"That's all\."$/m);
  await s.read();
  assert.equal(s.of('turn').length, 1);
});

// Holds incantation C105.
test('claim 3: the rest of a turn cut for length goes where its first part went, whoever it names', async t => {
  const r = await roomRig(t, { knobs: { softTurnMs: 900, maxTurnMs: 900 } });
  const s = await r.join();
  r.words.push('Chef, one', 'two', 'three', 'four', 'five', 'six', 'seven', 'Wisp, and eight.');
  r.push(1000, 34);
  r.push(3163, 30 * 7 + 15);
  r.push(1000, 15);
  const first = await s.turn(1);
  assert.deepEqual([first.heard, first.more], ['Chef, one two three four five six seven', true]);
  const rest = await s.turn(2);
  assert.deepEqual([rest.heard, rest.more], ['Wisp, and eight.', false]);
});

// --- talking over ---

test('a line of Chef\'s that is talked over stops, and Chef alone is told what was heard of it', async t => {
  const r = await roomRig(t);
  const s = await r.join();
  await r.says('Chef, how does the build look?');
  await s.turn(1);
  await s.say('The build is green and all is well.', 1);
  const line = await r.plays('preston: The build is green and all is well.');
  line.played = () => 0.5;
  await r.says('Chef, hold on, which one?');
  const turn = await s.turn(2);
  assert.equal(line.stopped, true);
  assert.equal(turn.interrupted, 'The build is …');
  await r.says('Wisp, are you there?');
  assert.doesNotMatch(await wait(r.home), /^interrupted/m);
  await r.says('Chef, say it again.');
  const again = await s.turn(3);
  await s.say('The build is green and all is well.', again.n);
  await until(() => r.player.plays.at(-1) !== line, 'Chef says it again');
  const second = r.player.plays.at(-1)!;
  second.played = () => 0.5;
  await r.says('Hold on, which one?');
  assert.doesNotMatch(await wait(r.home), /^interrupted/m, 'with no name Wisp gets the turn');
  assert.equal(second.stopped, true);
  await r.says('Chef, go on.');
  assert.equal((await s.turn(4)).interrupted, 'The build is …', 'and Chef is told with its next turn');
});

test('"Wait." goes to both, and Chef can\'t answer the turn before it any more', async t => {
  const r = await roomRig(t);
  const s = await r.join();
  await r.says('Chef, count the files.');
  await s.turn(1);
  await r.says('Wait.');
  assert.equal((await s.turn(2)).heard, 'Wait.');
  assert.match(await wait(r.home), /^Heard.*"Wait\."$/m);
  assert.equal(await s.say('There are twelve.', 1), 'held');
});

test('on a muted voice Chef\'s line counts as said and makes no sound', async t => {
  const r = await roomRig(t);
  const s = await r.join();
  await r.says('Chef, count the files.');
  await s.turn(1);
  await cli(r.home, 'mute-voice');
  assert.equal(await s.say('Shall I list them?', 1, true), 'muted');
  assert.ok(!r.engine.synthesized.includes('Shall I list them?'));
  await r.says('Yes.');
  assert.equal((await s.turn(2)).answers, true);
  await r.says('Wisp, send the mail.');
  await wait(r.home);
  assert.equal(await say(readChannel(r.home), 'I send it to Ana', HANG_MS, null, true), 'speaking\n');
  const other = s.say('I merge it now', 2, true);
  await s.read();
  assert.equal(await byNow(other), 'pending', 'one question is open at a time');
  await r.says('Yes.');
  assert.match(await wait(r.home), /^answers your question$/m, 'the yes is for the one who asked first');
});

// Holds incantation C107.
test('a line that waits its turn on a muted voice is spoken when the voice is on again by then', async t => {
  const r = await roomRig(t);
  const s = await r.join();
  await r.says('Chef, merge it.');
  await s.turn(1);
  await r.says('Wisp, send the mail.');
  await wait(r.home);
  await cli(r.home, 'mute-voice');
  const chefs = s.say('I merge it into main', 1, true);
  await s.read();
  await cli(r.home, 'unmute-voice');
  const wisps = say(readChannel(r.home), 'It is sent.', HANG_MS);
  await r.plays('everly: It is sent.');
  await r.ends();
  await wisps;
  await r.plays('preston: I merge it into main');
  assert.equal(await chefs, 'speaking');
  await r.ends();
  await r.says('Chef, yes.');
  assert.equal((await s.turn(2)).answers, true);

  await cli(r.home, 'mute-voice');
  await r.says('Wisp, what is next?');
  await wait(r.home);
  await r.says('Chef, wait for it.');
  await s.turn(3);
  const next = say(readChannel(r.home), 'Two reviews.', HANG_MS);
  await until(async () => /"kind":"turn","n":5/.test(readFileSync(tracePath(r.home), 'utf8')), 'the turn is placed');
  assert.equal(await byNow(next), 'pending', 'Chef answers the later turn first');
  await cli(r.home, 'unmute-voice');
  const answer = s.say('I wait.', 5);
  await r.plays('preston: I wait.');
  await r.ends();
  await answer;
  await r.plays('everly: Two reviews.');
  assert.equal(await next, 'speaking\n');
  await r.ends();
});

// --- handing over ---

test('the room chat hands its last turn over once, in the owner\'s own words, and not while newer ones wait', async t => {
  const r = await roomRig(t);
  assert.equal(await cli(r.home, 'pass'), 'refused\n', 'nobody is in');
  const s = await r.join();
  await r.says('Ask the chef about it.');
  await wait(r.home);
  await r.says('Quickly, please.');
  assert.equal(await cli(r.home, 'pass'), 'held\n');
  await wait(r.home);
  assert.equal(await cli(r.home, 'pass'), 'passed\n');
  const turn = await s.turn(1);
  assert.deepEqual([turn.heard, turn.handed, turn.background.map((p: any) => p.text)], ['Quickly, please.', 'Wisp', ['Ask the chef about it.']]);
  assert.equal(await cli(r.home, 'pass'), 'refused\n');
  assert.equal(await s.say('On it.', turn.n), 'speaking');
});

// --- leaving ---

// Holds incantation C111.
test('claim 16: a dropped link gives Wisp the turn that Chef had not taken, once and marked, and the rest is thrown away', async t => {
  const r = await roomRig(t);
  const s = await r.join();
  await r.says('Chef, one.');
  s.send({ type: 'state', turn: (await s.turn(1)).n, is: 'taken' });
  await r.says('Chef, two.');
  await s.turn(2);
  s.socket.destroy();
  const out = lines(await wait(r.home));
  assert.deepEqual(out.filter((l: string) => /^(?:Heard|not here|left|in the room)/.test(l)), ['Heard (after reply): "Chef, two."', 'not here: Chef', 'left the room: Chef']);
  await r.says('Chef, are you there?');
  assert.deepEqual(lines(await wait(r.home)).slice(-1), ['not here: Chef']);
  await r.join();
});

test('a turn that the service could not deliver goes to Wisp, marked, and Chef stays in', async t => {
  const r = await roomRig(t);
  const s = await r.join();
  await r.says('Chef, one.');
  s.send({ type: 'state', turn: (await s.turn(1)).n, is: 'lost' });
  const out = await wait(r.home);
  assert.match(out, /^Heard.*"Chef, one\."\nnot here: Chef$/m);
  assert.match(out, /^in the room: Chef on codex$/m);
  assert.equal(await s.say('Late.', 1), 'unknown');
});

// Holds incantation C111.
test('claims 2 and 16: removed, Chef stops mid-line, is told, and gets no more; and it can leave by itself', async t => {
  const r = await roomRig(t);
  assert.equal(await cli(r.home, 'remove'), 'nobody\n');
  const s = await r.join();
  await r.says('Chef, count the files.');
  await s.turn(1);
  await s.say('There are twelve.', 1);
  const line = await r.plays('preston: There are twelve.');
  assert.equal(await cli(r.home, 'remove'), 'out\n');
  assert.equal(line.stopped, true);
  await s.closes();
  assert.deepEqual(s.of('out'), [SHARED.fromListener.out]);
  const heard = (out: any) => out.split('\n').filter((l: string) => /^(?:Heard|not here|left)/.test(l)).map((l: string) => l.replace(/^Heard.*?:/, 'Heard:'));
  await r.says('What is next?');
  assert.deepEqual(heard(await wait(r.home)), ['Heard: "What is next?"', 'left the room: Chef'], 'the turn that Chef had not taken is thrown away');

  const again = await r.join({ name: 'Cook' });
  await r.says('Cook, count the doors.');
  await again.turn(1);
  assert.equal(await again.asks({ type: 'leave', id: '' }), 'out');
  await again.closes();
  assert.equal(await cli(r.home, 'remove'), 'nobody\n');
  await r.says('And now?');
  assert.deepEqual(heard(await wait(r.home)), ['Heard: "And now?"', 'left the room: Cook'], 'and so it is when the chat leaves by itself');
});

test('when voice ends Chef is told', async t => {
  const r = await roomRig(t);
  const s = await r.join();
  await r.listener.stop('stopped');
  await s.closes();
  assert.deepEqual(s.of('out'), [{ type: 'out', why: 'ended' }]);
});

// --- the wait ---

// Holds incantation C110.
test('the cue after a turn for Chef is in Chef\'s voice, and after one for Wisp in Wisp\'s', async t => {
  const r = await roomRig(t);
  await r.join();
  await until(() => r.engine.synthesized.filter((text: string) => SPINNERS.includes(text)).length === 2 * FAMILIAR_PRESETS.wisp.cues.length, 'both chats\' cues are made');
  await r.says('Chef, count the files.');
  r.push(1000, 70);
  await until(() => r.player.spinners.length === 1, 'a cue plays');
  await r.says('Wisp, what is next?');
  r.push(1000, 70);
  await until(() => r.player.spinners.length === 2, 'another plays');
  assert.deepEqual(r.player.spinners.map((p: any) => p.word), ['preston', 'everly']);
});

test('a turn that waits 4 s for Chef\'s work: Wisp\'s voice says so once, and not when Chef took it before', async t => {
  const r = await roomRig(t, { settings: { cues: [] } });
  const s = await r.join();
  await r.says('Chef, one.');
  const { n } = await s.turn(1);
  s.send({ type: 'state', turn: n, is: 'waits' });
  await s.read();
  r.push(1000, 135);
  await r.plays('everly: Chef is busy, and gets this next.');
  await until(() => joinedIn(r)[0].is === 'busy', 'the page and the band say so too');
  await r.ends();
  s.send({ type: 'state', turn: n, is: 'taken' });
  await r.says('Chef, two.');
  s.send({ type: 'state', turn: (await s.turn(2)).n, is: 'waits' });
  s.send({ type: 'state', turn: (await s.turn(2)).n, is: 'taken' });
  await s.read();
  r.push(1000, 200);
  await cli(r.home, 'ping');
  assert.equal(r.played().filter(l => /is busy/.test(l)).length, 1);
});

// Holds incantation C106.
test('GRIM-749: "Chef is busy" is not said behind another chat\'s question, so a yes to it is no yes to that question', async t => {
  const r = await roomRig(t, { settings: { cues: [] } });
  const chef = await r.join();
  const pippa = await r.join(PIPPA, 'pippa');
  await r.says('Chef, run the tests.');
  chef.send({ type: 'state', turn: (await chef.turn(1)).n, is: 'waits' });
  await chef.read();
  await r.says('Pippa, look at the pull request.');
  const { n } = await pippa.turn(1);
  assert.equal(await pippa.say('Shall I merge it?', n, true), 'speaking');
  r.push(1000, 135);
  await until(() => joinedIn(r)[0].is === 'busy', 'the page and the band say that Chef is busy');
  await r.ends();
  await r.says('Yes.');
  assert.equal((await pippa.turn(2)).answers, true);
  assert.equal(await pippa.say('Merged.', (await pippa.turn(2)).n), 'speaking');
  assert.deepEqual(r.played().filter(l => /is busy/.test(l)), []);
});

test('claim 20: a turn is on the link, and a line plays, with no wait on a clock; a line held for Wisp\'s plays within 0.5 s of its end', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  const r = await roomRig(t);
  const s = await r.join();
  await r.says('Chef, count the files.');
  await s.turn(1);
  assert.equal(await s.say('There are twelve.', 1), 'speaking');
  await r.ends();
  await r.says('Chef, and the folders?');
  await s.turn(2);
  await r.says('Wisp, what time is it?');
  await wait(r.home);
  const owed = s.say('There are two.', 2);
  assert.equal(await say(readChannel(r.home), 'It is noon.', HANG_MS), 'speaking\n');
  await until(() => r.engine.synthesized.includes('There are two.'), 'its sound is made');
  await cli(r.home, 'ping');
  await r.ends();
  t.mock.timers.tick(500);
  assert.equal(await owed, 'speaking');
});

// --- what is kept ---

// Holds incantation C112.
test('claim 16: no heard word is in a file, and the trace says which chat, which rule and when, in fixed words and numbers', async t => {
  const r = await roomRig(t);
  const s = await r.join();
  await r.says('Chef, count the zebras.');
  s.send({ type: 'state', turn: (await s.turn(1)).n, is: 'taken' });
  await s.say('Twelve zebras.', 1);
  await r.plays('preston: Twelve zebras.');
  await r.ends();
  await until(() => existsSync(tracePath(r.home)) && /"kind":"line"/.test(readFileSync(tracePath(r.home), 'utf8')), 'the line is traced');
  const files = readdirSync(runDir(r.home), { recursive: true, withFileTypes: true }).filter(f => f.isFile());
  // The lines said aloud are in run/spoken for the band and the page, as this chat's own are, and run/joined names who is in.
  const text = (f: any) => readFileSync(join(f.parentPath, f.name), 'utf8');
  for (const f of files) assert.doesNotMatch(text(f), /count the zebras/i, f.name);
  assert.deepEqual(shownIn(r, 'spoken').lines, ['Twelve zebras.']);
  for (const f of files.filter(({ name }) => name !== 'spoken')) assert.doesNotMatch(text(f), /zebra/i, f.name);
  for (const f of files.filter(({ name }) => name !== 'spoken' && name !== 'joined')) assert.doesNotMatch(text(f), /Chef/i, f.name);
  const traced = readFileSync(tracePath(r.home), 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(l => l.kind);
  assert.deepEqual(traced.map(({ at, waitMs, madeAt, playedAt, ...fixed }) => fixed), [
    { kind: 'turn', n: 1, for: 'joined 1', rule: 'name' },
    { kind: 'state', n: 1, by: 'joined 1', is: 'taken' },
    { kind: 'line', id: 1, by: 'joined 1', after: 1, outcome: 'played' },
  ]);
  const { at, madeAt, playedAt } = traced[2];
  assert.ok(at <= madeAt && madeAt <= playedAt);
});

// --- a phone ---

/** Ana's phone in the room. `frames` has it send one amplitude and this computer's mic hear another, frame by frame. */
async function anaJoins(t: TestContext, r: any, { others }: { others?: number } = {}) {
  const { pipe, token } = JSON.parse(readFileSync(phonePath(r.home), 'utf8'));
  const { socket, heard } = await joinPipe(r.home, pipe);
  t.after(() => socket.destroy());
  socket.write(messageOf('k', Buffer.from(token, 'hex')));
  socket.write(messageOf('v', Buffer.from([2])));
  socket.write(messageOf('o', Buffer.concat([numberOf(1), Buffer.from('[voice from Ana on "Kitchen"]')])));
  // How many people are here beside the person at the computer, as the service counts them.
  if (others !== undefined) socket.write(messageOf('u', numberOf(others)));
  const frame = (amp: number) => {
    const b = Buffer.alloc(960);
    for (let i = 0; i < 480; i++) b.writeInt16LE(i % 2 ? amp : -amp, i * 2);
    return Buffer.concat([numberOf(1), b]);
  };
  const frames = async (phone: number, mic: any, count: number) => {
    for (let i = 0; i < count; i++) {
      socket.write(messageOf('s', frame(phone)));
      await heard();
      r.push(mic);
    }
  };
  /** Ana's phone closes its mic. */
  frames.close = async () => {
    socket.write(messageOf('c', numberOf(1)));
    await heard();
  };
  return frames;
}

type Frames = { frames: (phone: number, mic: number, count: number) => Promise<void>; close: () => unknown };
const ANA = '[voice from Ana on "Kitchen"]';

for (const [how, text, ends, tag] of [
  ['understands them too', 'Chef, yes, go ahead please.', async ({ frames }: Frames) => frames(1000, 1000, 15), ANA],
  ['closes before it has the whole turn', null, async ({ close }: Frames) => close(), null],
  ['understands something else', 'Shift, guess, go a head fleece.', async ({ frames }: Frames) => frames(1000, 1000, 15), null],
  ['understands nothing', '', async ({ frames }: Frames) => frames(1000, 1000, 15), null],
] satisfies [string, string | null, (joined: Frames) => Promise<unknown>, string | null][]) {
  // Holds incantation C109.
  test(`GRIM-724: a yes to Chef that a phone and this computer hear reaches Chef once, and answers, when the phone ${how}`, async t => {
    const r = await roomRig(t, { source: openPhonePipe });
    const s = await r.join();
    await r.says('Chef, merge it.');
    await s.turn(1);
    assert.equal(await s.say('I merge it into main now', 1, true), 'speaking');
    await r.ends();
    r.t += 5000;
    const frames = await anaJoins(t, r);
    await frames(1000, 1000, 34);
    r.words.push('Chef, yes, go ahead please.', ...(text === null ? [] : [text]));
    await frames(3163, 3163, 15);
    await frames(3163, 1000, 15); // this computer's copy is whole, and the phone still hears Ana
    await ends({ frames, close: frames.close });
    const yes = await s.turn(2);
    assert.deepEqual([yes.heard, yes.answers, yes.tag], ['Chef, yes, go ahead please.', true, tag]);
    r.t += 5000;
    await r.says('Chef, and the tests?');
    assert.equal((await s.turn(3)).heard, 'Chef, and the tests?', 'nothing came between');
  });
}

test('GRIM-724: a bare yes that a phone of the person at the computer and this computer both hear answers Chef once', async t => {
  const r = await roomRig(t, { source: openPhonePipe });
  const s = await r.join();
  await r.says('Chef, merge it.');
  await s.turn(1);
  assert.equal(await s.say('I merge it into main now', 1, true), 'speaking');
  await r.ends();
  r.t += 5000;
  const frames = await anaJoins(t, r, { others: 0 });
  await frames(1000, 1000, 34);
  r.words.push('Yes.', 'Yes.');
  await frames(3163, 3163, 15);
  await frames(3163, 1000, 15);
  await frames(1000, 1000, 15);
  const yes = await s.turn(2);
  assert.deepEqual([yes.heard, yes.answers], ['Yes.', true]);
  r.t += 5000;
  await r.says('Chef, and the tests?');
  assert.equal((await s.turn(3)).heard, 'Chef, and the tests?', 'nothing came between');
});

// Holds incantation C105.
test('claim 3: a "wait" does not overtake the request that it stops', async t => {
  const r = await roomRig(t, { source: openPhonePipe });
  const s = await r.join();
  const frames = await anaJoins(t, r);
  await frames(1000, 1000, 34);
  r.words.push('Chef, merge it now.', 'Wait.');
  for (let turn = 0; turn < 2; turn++) {
    await frames(3163, 3163, 15);
    await frames(3163, 1000, 15); // the phone still hears Ana
  }
  assert.equal((await s.turn(1)).heard, 'Chef, merge it now.');
  assert.equal((await s.turn(2)).heard, 'Wait.');
  assert.match(await wait(r.home), /^Heard.*"Wait\."$/m);
});

// Holds incantation C106.
test('GRIM-749: in a group the first bare yes after Chef\'s question is Chef\'s, and a later one is Wisp\'s', async t => {
  const r = await roomRig(t, { source: openPhonePipe });
  const s = await r.join();
  await r.says('Chef, merge it.');
  await s.turn(1);
  assert.equal(await s.say('I merge it into main now', 1, true), 'speaking');
  await r.ends();
  r.t += 5000;
  const frames = await anaJoins(t, r);
  await frames(1000, 1000, 34);
  await r.says('Yes.');
  const yes = await s.turn(2);
  assert.deepEqual([yes.heard, yes.answers, await s.working(yes.n)], ['Yes.', true, 'go on']);
  assert.equal(await s.say('And the tag?', yes.n, true), 'speaking');
  await r.ends();
  await r.says('Wisp, what time is it?');
  await wait(r.home);
  await r.says('Yes.');
  assert.doesNotMatch(await wait(r.home), /^(?:answers your question|no name needed)$/m);
  assert.equal(await s.working(yes.n), 'waiting');
  assert.equal(s.of('turn').length, 2);
});

// Holds incantation C121.
test('GRIM-668: a yes at the PC needs the name when a phone spoke first, though the phone\'s turn is still held', async t => {
  const chances: number[] = [];
  const r = await roomRig(t, { source: openPhonePipe, knobs: { twiceMs: HANG_MS }, turnJudge: { active: true, close() {}, done: async () => chances.shift() ?? 0.92 } });
  await r.join();
  const frames = await anaJoins(t, r);
  await frames(1000, 1000, 34);
  const asks = async () => {
    assert.equal(await say(readChannel(r.home), 'I send it to Ana', HANG_MS, null, true), 'speaking\n');
    await r.ends();
    r.t += 5000;
  };
  const yesAtPc = async () => {
    r.words.push('Yes.');
    await frames(1000, 3163, 15);
    await frames(1000, 1000, 120); // past every hold
  };
  await asks();
  await yesAtPc();
  assert.match(await wait(r.home), /^Heard.*"Yes\."\nanswers your question\nno name needed$/m);
  await asks();
  r.words.push('Yes.');
  chances.push(0.1); // Ana's turn sounds unfinished
  await frames(3163, 1000, 15);
  await frames(1000, 1000, 15);
  await yesAtPc();
  const out = [await wait(r.home), await wait(r.home)];
  assert.deepEqual(out.map(one => one.startsWith('from ')), [false, true], 'the PC\'s comes while the phone\'s is held');
  for (const one of out) assert.doesNotMatch(one, /^(?:no name needed|answers your question)$/m);
});

// --- both halves ---

test('the Brigade service\'s own link and this listener run a room together, from the invite to a chat that is removed', async t => {
  const r = await roomRig(t, { settings: { name: 'Kit O\'Neil' } });
  const items: any[] = [];
  const outs: string[] = [];
  const service = openServiceRoom({ home: r.home, put: (chat, item) => items.push(item), clear: () => {}, out: chat => outs.push(chat) });
  t.after(() => service.close());
  const { chat } = CHEF;
  const delivered = async (count: number) => {
    await until(() => items.length >= count || outs.length > 0, `delivery ${count} for Chef`);
    assert.deepEqual(outs, [], 'the link holds');
    return items[count - 1];
  };
  assert.equal(await service.invite(CHEF), 'in Chef');
  await r.plays('preston: Chef here.');
  await r.ends();
  await r.says('Kit O\'Neil, what is next?');
  await wait(r.home);
  assert.equal(await say(readChannel(r.home), 'Two reviews.', HANG_MS), 'speaking\n');
  await r.ends();
  await r.says('Chef, delete the branch.');
  const first = await delivered(1);
  assert.match(first.text, /Heard: "Chef, delete the branch\." · line 2\n/);
  assert.match(first.text, /^- the owner, to Kit O'Neil: "Kit O'Neil, what is next\?"\n- Kit O'Neil said: "Two reviews\."$/m);
  first.taken();
  assert.equal(await service.say(chat, { line: 'I delete it now', after: 2, ask: true }), 'speaking');
  assert.equal(await service.working(chat, { after: 2 }), 'waiting');
  await r.ends();

  await r.says('Chef, no, keep it.');
  (await delivered(2)).lost();
  assert.match(await wait(r.home), /^not here: Chef$/m);
  assert.equal(await service.working(chat, { after: 2 }), 'held', 'the no got lost, and the older turn allows nothing');

  await r.says('Chef, yes, do it.');
  const yes = await delivered(3);
  yes.taken();
  assert.match(yes.text, / · line 4$/m);
  assert.match(yes.text, /^- the owner, to Chef: "Chef, no, keep it\."$/m);
  assert.equal(await service.working(chat, { after: 4 }), 'go on', 'the newest turn does');

  assert.equal(await cli(r.home, 'remove'), 'out\n');
  await until(() => outs.length > 0, 'the service hears of it');
  assert.equal(service.has(chat), false);
  assert.equal(await service.say(chat, { line: 'Still here.', after: 4 }), 'out');
});

// --- another app's room ---

test('the room run over a holder\'s pipe has the same words, and the channel\'s remove works beside it', async t => {
  const r = await roomRig(t, { make: heldRig }) as RoomRig & HeldRig;
  assert.match(await r.ask('wait'), /^ready /m);
  const s = await r.join();
  await r.says('Send the mail.');
  await r.ask('wait');
  assert.equal(await r.ask('say', { text: 'I send it to Ana', ask: true }), 'speaking');
  await r.ends();
  assert.equal(await r.ask('working'), 'waiting');
  await r.says('Yes.');
  assert.match(await r.ask('wait'), /^answers your question$/m);
  assert.equal(await r.ask('working'), 'working');
  assert.equal(await r.ask('pass'), 'passed');
  assert.equal((await s.turn(1)).handed, 'Wisp');
  assert.equal(await ask(readChannel(r.home), 'pass', HANG_MS), 'refused\n', 'only the holder hands over');
  assert.equal(await ask(readChannel(r.home), 'remove', HANG_MS), 'out\n');
  assert.equal(await r.ask('remove'), 'nobody');
  await comes(s.closes(), 'Chef is out');
});

// --- what the band and the page read (GRIM-624) ---

const shownIn = (r: any, name: string) => {
  try {
    return JSON.parse(readFileSync(join(runDir(r.home), name), 'utf8'));
  } catch {
    return null;
  }
};
const joinedIn = (r: any) => {
  const { stamp, chats } = shownIn(r, 'joined') ?? {};
  return stamp ? chats : null;
};
const { chat: CHAT } = CHEF;

// Holds incantation C114.
test('run/joined names the chat that is in and what it does, and holds nothing that is said', async t => {
  const r = await roomRig(t);
  assert.equal(joinedIn(r), null, 'with nobody in there is no file');
  const s = await r.join();
  assert.deepEqual(joinedIn(r), [{ chat: CHAT, name: 'Chef', app: 'codex', is: null }]);
  await r.says('Chef, count the files.');
  await s.turn(1);
  await until(() => joinedIn(r)[0].is === 'answering', 'it owes an answer');
  assert.equal(await s.say('There are twelve.', 1), 'speaking');
  await until(() => joinedIn(r)[0].is === null, 'it has answered');
  await r.ends();
  assert.equal(await cli(r.home, 'remove'), 'out\n');
  assert.equal(joinedIn(r), null);
});

test('run/joined stays fresh while nothing changes, or the page and the band would drop the chat after 10 s', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  const r = await roomRig(t);
  await r.join();
  const { stamp } = shownIn(r, 'joined');
  t.mock.timers.tick(5000);
  await cli(r.home, 'ping');
  assert.ok(shownIn(r, 'joined').stamp > stamp);
});

for (const file of ['command', 'command-room']) {
  // Holds incantation C115.
  test(`the band\'s word in run/${file} sends the joined chat away`, async t => {
    const r = await roomRig(t);
    const s = await r.join();
    writeFileSync(join(runDir(r.home), file), 'remove');
    await s.closes();
    assert.deepEqual(s.sent.at(-1), { type: 'out', why: 'removed' });
    await until(() => joinedIn(r) === null, 'nobody is in');
  });
}

// Holds incantation C114.
test('run/joined says gone when the link dropped, until another comes in, and goes with the listener', async t => {
  const r = await roomRig(t);
  const s = await r.join();
  s.socket.destroy();
  await until(() => joinedIn(r)?.[0].is === 'gone', 'it is gone');
  await r.join({ chat: 'c2', name: 'Sous' });
  assert.deepEqual(joinedIn(r), [{ chat: 'c2', name: 'Sous', app: 'codex', is: null }]);
  await r.listener.stop();
  assert.equal(shownIn(r, 'joined'), null);
});

// Holds incantation C115.
test('run/spoken holds each chat\'s lines and whose they are, and no name with one chat', async t => {
  const r = await roomRig(t);
  assert.equal(await say(readChannel(r.home), 'Hello.', HANG_MS), 'speaking\n');
  await r.ends();
  assert.deepEqual(shownIn(r, 'spoken'), { from: 0, lines: ['Hello.'] });
  const s = await r.join();
  await r.says('Chef, count the files.');
  await s.turn(1);
  assert.equal(await s.say('There are twelve.', 1), 'speaking');
  await r.ends();
  const { lines: said, by } = shownIn(r, 'spoken');
  assert.deepEqual([said, by, shownIn(r, 'spoken').own], [['Hello.', 'There are twelve.'], [null, 'Chef'], 'Wisp']);
  assert.equal(await cli(r.home, 'mute-voice'), 'voice-muted\n');
  await r.says('Chef, and folders?');
  await s.turn(2);
  assert.equal(await s.say('Two folders.', 2), 'muted');
  assert.deepEqual(shownIn(r, 'spoken').by, [null, 'Chef', 'Chef']);
});

// --- several chats (GRIM-749) ---

const PIPPA = { ...CHEF, chat: 'c2', name: null, app: 'claude-code' };
const TREVOR = { ...CHEF, chat: 'c3', name: null, app: 'antigravity' };
/** Chef, Pippa and Trevor join Wisp, each on a link of its own. */
async function fullRoom(t: TestContext, options: Parameters<typeof roomRig>[1] = {}) {
  const r = await roomRig(t, options);
  return { r, chef: await r.join(), pippa: await r.join(PIPPA, 'pippa'), trevor: await r.join(TREVOR, 'trevor') };
}
const inRoom = (out: string) => lines(out).filter((l: string) => /^(?:in|left) the room/.test(l));

// Holds incantation C104.
test('GRIM-749: three chats join, each in its own voice, a fourth finds it full, and they leave in any order while voice runs', async t => {
  const { r, chef, pippa, trevor } = await fullRoom(t);
  assert.equal(await openRoom(r.home).asks({ ...CHEF, chat: 'c4', name: 'Cook' }), 'full');
  await r.says('Wisp, who is here?');
  assert.deepEqual(inRoom(await wait(r.home)), ['in the room: Chef on codex', 'in the room: Pippa on claude-code', 'in the room: Trevor on antigravity']);
  await r.says('Pippa, count the files.');
  assert.equal((await pippa.turn(1)).heard, 'Pippa, count the files.');
  assert.equal(await pippa.say('Twelve.', 2), 'speaking');
  await r.plays('pippa: Twelve.');
  await r.ends();
  await Promise.all([chef.read(), trevor.read()]);
  assert.deepEqual([chef.of('turn'), trevor.of('turn')], [[], []], 'one turn wakes one chat');

  assert.equal(await pippa.asks({ type: 'leave', id: '' }), 'out');
  await r.says('Wisp, and now?');
  assert.deepEqual(inRoom(await wait(r.home)), ['left the room: Pippa', 'in the room: Chef on codex', 'in the room: Trevor on antigravity']);
  const cook = await r.join({ chat: 'c4', name: 'Cook' }, 'pippa');
  assert.equal(await ask(readChannel(r.home), 'remove', HANG_MS, 'chef'), 'out\n');
  await chef.closes();
  await r.says('Trevor, and you?');
  assert.deepEqual((await trevor.turn(1)).background.map((p: any) => p.text), ['Wisp, who is here?', 'Pippa, count the files.', 'Twelve.', 'Wisp, and now?']);
  await r.listener.stop('stopped');
  await Promise.all([cook.closes(), trevor.closes()]);
  assert.deepEqual([cook.sent.at(-1), trevor.sent.at(-1)], [{ type: 'out', why: 'ended' }, { type: 'out', why: 'ended' }]);
});

// Holds incantation C104.
test('GRIM-749: two invites that come together get two voices and two names, and with two in one of them finds it full', async t => {
  const r = await roomRig(t);
  const both = await Promise.all([PIPPA, TREVOR].map(chat => openRoom(r.home).asks(chat)));
  assert.deepEqual(both.toSorted(), ['in Pippa', 'in Preston']);
  await r.plays('preston: Preston here.');
  await r.ends();
  await r.plays('pippa: Pippa here.');
  await r.ends();
  const last = await Promise.all(['c4', 'c5'].map(chat => openRoom(r.home).asks({ ...PIPPA, chat })));
  assert.deepEqual(last.toSorted(), ['full', 'in Trevor']);
});

// Holds incantation C104.
test('GRIM-749: a chat with no name goes by its voice\'s, or by the next free voice\'s when somebody has it', async t => {
  const named = await roomRig(t, { settings: { name: 'Preston' } });
  await named.join(PIPPA, 'pippa');
  assert.equal(await openRoom(named.home).asks({ ...CHEF, name: 'PIPPA' }), 'name-taken', 'in any capitals');
  const missing = await roomRig(t, { engineOptions: { voices: ['everly', 'trevor'] } });
  await missing.join(PIPPA, 'trevor');
  assert.equal(await openRoom(missing.home).asks(TREVOR), 'no-voice Pippa Preston');
  const taken = await roomRig(t, { settings: { name: 'Trevor' }, engineOptions: { voices: ['everly', 'trevor'] } });
  assert.equal(await openRoom(taken.home).asks(PIPPA), 'name-taken');
  await taken.join(CHEF, 'trevor');
});

// Holds incantation C105.
test('GRIM-749: a whole-turn "wait" stops the line and reaches every chat, once on the page of an app that runs voice', async t => {
  const { r, chef, pippa, trevor } = await fullRoom(t);
  await r.says('Chef, count the files.');
  await chef.turn(1);
  await chef.say('One, two, three, four.', 1);
  const line = await r.plays('preston: One, two, three, four.');
  await r.says('Wait.');
  assert.equal(line.stopped, true);
  const got = [await chef.turn(2), await pippa.turn(1), await trevor.turn(1)];
  assert.deepEqual(got.map(turn => [turn.heard, turn.n]), [['Wait.', 2], ['Wait.', 2], ['Wait.', 2]]);
  assert.match(await wait(r.home), /^Heard.*"Wait\."$/m);
  assert.deepEqual([await pippa.say('Why?', 2), await trevor.say('Why?', 2)], ['no-floor', 'no-floor']);

  const held = await roomRig(t, { make: heldRig }) as RoomRig & HeldRig;
  await held.ask('wait');
  await held.join();
  await held.join(PIPPA, 'pippa');
  await held.says('Wait.');
  await held.ask('wait');
  assert.deepEqual(held.lines.filter((m: any) => m.joined?.turn).map((m: any) => m.joined.turn.text), ['Wait.']);
});

// Holds incantation C107.
test('GRIM-749: a line waits 45 s for any other chat\'s open question and no longer', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  const { r, chef, pippa } = await fullRoom(t);
  await r.says('Pippa, merge it.');
  await pippa.turn(1);
  await r.says('Chef, merge it.');
  await chef.turn(1);
  assert.equal(await chef.say('Shall I?', 2, true), 'speaking');
  await r.ends();
  const hers = pippa.say('Shall I too?', 1, true);
  await until(() => r.engine.synthesized.includes('Shall I too?'), 'its sound is made');
  await cli(r.home, 'ping');
  t.mock.timers.tick(44_000);
  await cli(r.home, 'ping');
  assert.equal(await byNow(hers), 'pending');
  t.mock.timers.tick(2000);
  assert.equal(await hers, 'say-failed');
});

// Holds incantation C106.
test('GRIM-749: a chat\'s hello, and a chat that left, leave no yes in a group without its name', async t => {
  for (const what of ['hello', 'leave', 'remove', 'drop']) {
    const r = await roomRig(t, { source: openPhonePipe });
    const s = await r.join();
    const frames = await anaJoins(t, r);
    await frames(1000, 1000, 34);
    if (what === 'hello') {
      assert.equal(await say(readChannel(r.home), 'I send it to Ana', HANG_MS, null, true), 'speaking\n');
      await r.ends();
      await r.join(PIPPA, 'pippa');
    } else {
      await r.says('Chef, count the files.');
      const { n } = await s.turn(1);
      await s.say('Twelve.', n);
      await r.ends();
      if (what === 'leave') await s.asks({ type: 'leave', id: '' });
      if (what === 'remove') await ask(readChannel(r.home), 'remove', HANG_MS, 'Chef');
      if (what === 'drop') s.socket.destroy();
      await until(() => joinedIn(r)?.[0].is === 'gone' || joinedIn(r) === null, 'Chef is out');
    }
    r.t += 5000;
    await frames(1000, 1000, 34);
    await r.says('Yes.');
    assert.doesNotMatch(await wait(r.home), /^(?:no name needed|answers your question)$/m, what);
  }
});

// Holds incantation C106.
test('GRIM-749: a "yeah, great" to a new chat\'s hello answers no question of another chat, with one person in the room', async t => {
  const r = await roomRig(t);
  const s = await r.join();
  await r.says('Chef, clean up.');
  await s.turn(1);
  assert.equal(await s.say('Shall I delete the branch?', 1, true), 'speaking');
  await r.ends();
  await r.join(PIPPA, 'pippa');
  await r.says('Yeah, great.');
  const out = await wait(r.home);
  assert.match(out, /"Yeah, great\."$/m);
  assert.doesNotMatch(out, /^answers your question$/m);
  assert.equal(await s.working(1), 'waiting');
  assert.equal(s.of('turn').length, 1);
  await r.says('Chef, yes.');
  const yes = await s.turn(2);
  assert.equal(await s.working(yes.n), 'go on', 'a yes by name still counts');
});

// Holds incantation C106.
test('GRIM-749: a "yeah, great" to a new chat\'s hello answers no question of Wisp\'s either', async t => {
  const r = await roomRig(t);
  await r.join();
  await r.says('Wisp, tidy up.');
  await wait(r.home);
  assert.equal(await say(readChannel(r.home), 'Shall I delete the branch?', HANG_MS, null, true), 'speaking\n');
  await r.ends();
  await r.join(PIPPA, 'pippa');
  await r.says('Yeah, great.');
  const out = await wait(r.home);
  assert.match(out, /"Yeah, great\."$/m);
  assert.doesNotMatch(out, /^answers your question$/m);
});

test('GRIM-749: in a group a joined chat\'s muted question, or one after which another mic hears speech, gets no yes without its name', async t => {
  for (const what of ['muted', 'busy']) {
    const r = await roomRig(t, { source: openPhonePipe });
    const s = await r.join();
    const frames = await anaJoins(t, r);
    await frames(1000, 1000, 34);
    await r.says('Chef, count the files.');
    const { n } = await s.turn(1);
    await s.say('Twelve.', n);
    await r.ends();
    if (what === 'muted') await cli(r.home, 'mute-voice');
    assert.equal(await s.say('Shall I list them?', n, true), what === 'muted' ? 'muted' : 'speaking');
    if (what === 'busy') {
      await r.ends();
      r.t += 5000;
      await frames(3163, 1000, 15); // Ana talks, and is not done
    }
    await r.says('Yes.');
    assert.match(await wait(r.home), /"Yes\."$/m, what);
    if (what === 'muted') assert.equal(await s.working(n), 'waiting');
    await s.read();
    assert.equal(s.of('turn').length, 1, what);
  }
});

test('GRIM-749: a turn that began before a chat joined goes to Wisp, though it names that chat', async t => {
  const r = await roomRig(t);
  r.push(1000, 34);
  r.push(3163, 15); // the owner is talking
  r.t += 1000;
  const pippa = openRoom(r.home);
  t.after(() => pippa.socket.destroy());
  assert.equal(await pippa.asks({ ...CHEF, name: 'Pippa' }), 'in Pippa');
  r.words.push('Pippa, are you there?');
  r.push(1000, 15);
  assert.match(await wait(r.home), /"Pippa, are you there\?"$/m);
  await pippa.read();
  assert.equal(pippa.of('turn').length, 0);
});

// Holds incantation C111.
test('GRIM-749: a dropped link takes one chat out, and its turn goes to Wisp once, while another keeps its question', async t => {
  const { r, chef, pippa } = await fullRoom(t);
  await r.says('Pippa, merge it.');
  await pippa.turn(1);
  await r.says('Chef, one.');
  await chef.turn(1);
  chef.socket.destroy();
  assert.match(await wait(r.home), /^Heard.*"Chef, one\."\nnot here: Chef$/m);
  assert.equal(await pippa.say('Shall I merge it?', 1, true), 'speaking');
  await r.ends();
  await r.says('Yes.');
  const yes = await pippa.turn(2);
  assert.deepEqual([yes.heard, yes.answers], ['Yes.', true]);
  assert.deepEqual(joinedIn(r).map(({ name, is }: any) => [name, is]), [['Pippa', 'answering'], ['Trevor', null], ['Chef', 'gone']]);
  await r.join(CHEF);
  assert.deepEqual(joinedIn(r).map(({ name, is }: any) => [name, is]), [['Pippa', 'answering'], ['Trevor', null], ['Chef', null]], 'it is back');
});

// Holds incantation C114.
test('GRIM-749: a chat that comes back under the name of another that is gone takes its place, so no name is there twice', async t => {
  const r = await roomRig(t);
  for (const one of [await r.join(CHEF), await r.join(PIPPA, 'pippa')]) one.socket.destroy();
  await until(() => joinedIn(r)?.filter(({ is }: any) => is === 'gone').length === 2, 'both are gone');
  await r.join({ ...PIPPA, name: 'Chef' });
  assert.deepEqual(joinedIn(r).map(({ name, is }: any) => [name, is]), [['Chef', null]]);
});

test('GRIM-749: a chat of another name takes the place of the one that has been gone longest', async t => {
  const r = await roomRig(t);
  const [chef, pippa] = [await r.join(CHEF), await r.join(PIPPA, 'pippa')];
  const gone = () => joinedIn(r)?.filter(({ is }: any) => is === 'gone').map(({ name }: any) => name);
  chef.socket.destroy();
  await until(() => gone().includes('Chef'), 'Chef is gone');
  pippa.socket.destroy();
  await until(() => gone().length === 2, 'Pippa is gone too');
  await r.join({ ...CHEF, chat: 'c3', name: 'Cook' });
  assert.deepEqual(gone(), ['Pippa']);
});

test('GRIM-749: Wisp still waits for an answer once the last joined chat is taken out', async t => {
  const r = await roomRig(t);
  const s = await r.join();
  await r.says('Wisp, send the mail.');
  await wait(r.home);
  assert.equal(await say(readChannel(r.home), 'I send it to Ana', HANG_MS, null, true), 'speaking\n');
  await r.ends();
  assert.equal(await run(r.home, 'remove'), 'out\n');
  await s.closes();
  assert.equal(await cli(r.home, 'work-on'), 'waiting\n');
});

test('GRIM-749: a turn that a dropped link gives back to Wisp ends the wait for an answer to Wisp', async t => {
  const r = await roomRig(t);
  const s = await r.join();
  await r.says('Wisp, send the mail.');
  await wait(r.home);
  assert.equal(await say(readChannel(r.home), 'I send it to Ana', HANG_MS, null, true), 'speaking\n');
  await r.ends();
  await r.says('Chef, one.');
  await s.turn(1);
  assert.equal(await cli(r.home, 'work-on'), 'waiting\n');
  s.socket.destroy();
  assert.match(await wait(r.home), /^Heard.*"Chef, one\."$/m);
  assert.equal(await cli(r.home, 'work-on'), 'working\n');
});

// Holds incantation C111.
test('GRIM-749: pass and remove act on the chat that is named, and answer `which` to no name with several in', async t => {
  const { r, chef, pippa, trevor } = await fullRoom(t);
  for (const command of ['pass', 'remove']) {
    assert.equal(await ask(readChannel(r.home), command, HANG_MS), 'which\n');
    assert.match(await run(r.home, command), /^which\nNEXT: [A-Z][^\n]*\.\n$/);
  }
  assert.equal(await run(r.home, 'remove', 'Cook'), 'nobody\n');
  await r.says('Ask her about it.');
  await wait(r.home);
  assert.equal(await run(r.home, 'pass', 'Pippa'), 'passed\n');
  assert.equal((await pippa.turn(1)).handed, 'Wisp');
  assert.equal(await run(r.home, 'remove', 'Pippa'), 'out\n');
  await pippa.closes();
  await Promise.all([chef.read(), trevor.read()]);
  assert.deepEqual([chef, trevor].map(s => [s.isClosed, s.of('turn').length]), [[false, 0], [false, 0]]);
});

// Holds incantation C115.
test('GRIM-749: the band\'s file takes out each chat that it names, a name of 24 letters with accents too', async t => {
  const r = await roomRig(t);
  const long = 'É'.repeat(24);
  const first = await r.join({ name: long });
  const second = await r.join(PIPPA, 'pippa');
  const third = await r.join(TREVOR, 'trevor');
  writeFileSync(join(runDir(r.home), 'command-room'), `remove ${long}\nremove Pippa\n`);
  await Promise.all([first.closes(), second.closes()]);
  await third.read();
  assert.deepEqual(joinedIn(r).map(({ name }: any) => name), ['Trevor']);
  assert.equal(await ask(readChannel(r.home), 'remove', HANG_MS, 'Trevor'), 'out\n');
});

for (const by of ['Wisp', 'Chef']) {
  // Holds incantation C106, incantation C108.
  test(`GRIM-779: a turn after ${by}'s next line answers that line, and no question before it`, async t => {
    const r = await roomRig(t);
    const s = await r.join();
    await r.says(`${by}, clean up.`);
    if (by === 'Wisp') await wait(r.home);
    else await s.turn(1);
    const says = async (text: string, isAsk: boolean) => {
      const said = by === 'Wisp' ? say(readChannel(r.home), text, HANG_MS, null, isAsk) : s.say(text, 1, isAsk);
      await r.plays(`${by === 'Wisp' ? 'everly' : 'preston'}: ${text}`);
      await said;
      await r.ends();
    };
    await says('Shall I tidy the list?', true);
    await says('I read the file first.', false);
    await r.says('Yes.');
    const out = await wait(r.home);
    assert.match(out, /^Heard.*"Yes\."$/m, 'with no name and no open question it is the room chat\'s');
    assert.doesNotMatch(out, /answers your question/);
    assert.equal(s.of('turn').length, by === 'Chef' ? 1 : 0);
  });
}

/** Holds the audio of the next line: `asked` once the engine is asked for it, and `made` gives it. */
function holdAudio(r: any) {
  const make = r.engine.synthesize;
  let made!: () => void;
  const asked = new Promise<void>(ask => {
    r.engine.synthesize = async (text: string, voice?: string) => {
      r.engine.synthesize = make;
      ask();
      await new Promise<void>(done => (made = done));
      return make(text, voice);
    };
  });
  return { asked, made: () => made() };
}

// Holds incantation C9, incantation C107.
test("GRIM-779: a joined chat's line counts as said, with no sound, when the voice is muted while its audio is made", async t => {
  const r = await roomRig(t);
  const s = await r.join();
  await r.says('Chef, count the files.');
  await s.turn(1);
  const before = r.played();
  const audio = holdAudio(r);
  const line = s.say('Two folders.', 1);
  await audio.asked;
  await cli(r.home, 'mute-voice');
  audio.made();
  assert.equal(await line, 'muted');
  assert.deepEqual(r.played(), before);
});

// Holds incantation C9.
test("GRIM-779: a line of the listener's own is dropped when the voice is muted while its audio is made", async t => {
  const r = await roomRig(t, { settings: { cues: [] } });
  const s = await r.join();
  await r.says('Chef, one.');
  s.send({ type: 'state', turn: (await s.turn(1)).n, is: 'waits' });
  await s.read();
  const before = r.played();
  const audio = holdAudio(r);
  r.push(1000, 135);
  await audio.asked;
  await cli(r.home, 'mute-voice');
  audio.made();
  assert.equal(await s.say('Done.', 1), 'muted', 'a later line has its turn');
  assert.deepEqual(r.played(), before);
});
