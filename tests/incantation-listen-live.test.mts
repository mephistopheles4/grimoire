// More tests of listen.mjs, from the listener the prototype proved onward
// (S5.1 to S5.7 and what followed); its "claim N" titles are numbered apart
// from S6's claims. "live" names the live() helper below, a started rig that
// has answered ready: every test here runs on fakes. The rest are in
// incantation-listen.test.mts. A new test goes in whichever file keeps their
// run times close.

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { SPINNERS, ask, leadSilence, pickSpinner, readChannel, say, sendProgress, stopRecorder, waitLines } from '../skills/incantation/scripts/listen.mjs';
import { KNOBS } from '../skills/incantation/scripts/gate.mjs';
import { LINE as NUDGE } from '../skills/incantation/scripts/nudge.mjs';
import { FAMILIAR_PRESETS, deviceDigest, ensureKey, observeDir, runDir, settingsPath, writeWhole } from '../skills/incantation/scripts/lib.mjs';
import { previewMic } from '../brigade/service/mic.ts';
import { LISTEN, RECORDER, PARSED, byNow, fakePlayer, makeHome, rig, HANG_MS, asked, heldBack, passing, quiet, wait, until, written, statusOf, texts, cli, spoken } from './incantation-listen-fixture.mts';
import type { AddressInfo } from 'node:net';
import type { RigOptions } from './incantation-listen-fixture.mts';

// ---- GRIM-36 ticket 2 (S5.1 to S5.7): the listener the prototype proved ----

const voiceOf = (home: string) => readFileSync(join(runDir(home), 'voice'), 'utf8').trim();
// The listener makes the active Wisp preset cues after ready; until then no turn gets one.
const wordsMade = (r: any) => until(() => r.engine.spun === FAMILIAR_PRESETS.wisp.cues.length, 'the default Wisp cues are made');
// The listener plays the cue in the same turn of the event loop as the frame that makes cueMs of quiet. So one turn of the
// loop after the frames, the cue is there on any machine, and one put behind a timer or the transcript is not (GRIM-488).
const loopTurn = () => new Promise(done => setImmediate(done));
/** The rest of the quiet after a turn, past the time a cue plays (GRIM-599). */
const quietForCue = async (r: any) => {
  await loopTurn();
  r.push(1000, Math.ceil(KNOBS.cueMs / 30));
  await loopTurn();
};
const live = async (t: TestContext, options?: RigOptions) => {
  const r = rig(options);
  t.after(r.cleanup);
  const l = await r.start();
  t.after(() => l.stop());
  assert.match(await wait(r.home), /^ready /m);
  return r;
};

test('claim 3: working, mute-voice and unmute-voice answer fixed lines, and the status word and the voice file follow', async t => {
  const r = await live(t);
  assert.equal(voiceOf(r.home), 'on');
  assert.equal(await cli(r.home, 'working'), 'working\n');
  assert.equal(await cli(r.home, 'status'), 'working\n');
  assert.equal(statusOf(r.home), 'working');
  assert.equal(await cli(r.home, 'mute-voice'), 'voice-muted\n');
  assert.equal(voiceOf(r.home), 'muted');
  assert.equal(await cli(r.home, 'unmute-voice'), 'voice-unmuted\n');
  assert.equal(voiceOf(r.home), 'on');
  assert.equal(await ask({ ...readChannel(r.home), token: '0'.repeat(64) }, 'mute-voice', HANG_MS), null, 'no voice mute without the token');
});

test('claim 3: a working word lapses after workingMs, ends on a line spoken, and ends on a turn heard', async t => {
  const r = await live(t, { knobs: { workingMs: 300 } });
  assert.equal(await cli(r.home, 'working'), 'working\n');
  r.push(1000, 34); // 1 s on the fake clock: past workingMs
  assert.equal(await cli(r.home, 'status'), 'listening\n', 'lapsed');
  assert.equal(await cli(r.home, 'working'), 'working\n');
  assert.equal(await spoken(r, 'A line.'), 'speaking\n');
  r.player.plays[0].end();
  await quiet(r);
  assert.notEqual(await cli(r.home, 'status'), 'working\n', 'a spoken line ends it');
  const again = await live(t);
  assert.equal(await cli(again.home, 'working'), 'working\n');
  again.turn();
  await written(again, 1);
  assert.notEqual(await cli(again.home, 'status'), 'working\n', 'a heard turn ends it');
});

// Holds incantation C9.
test('claim 3: a muted voice makes no synthesis call and plays nothing, and the say still counts as played', async t => {
  const r = await live(t, { engineOptions: { text: 'Yes.' } });
  await wordsMade(r); // count only what comes after
  const before = r.engine.synthesized.length;
  assert.equal(await cli(r.home, 'mute-voice'), 'voice-muted\n');
  assert.equal(await spoken(r, 'Shall I go on?'), 'speaking\n');
  assert.equal(r.engine.synthesized.length, before, 'no generation for a muted line');
  assert.equal(r.player.plays.length, 0, 'nothing played');
  r.player.spinners.length = 0;
  r.turn(); // the person says yes
  const out = await wait(r.home);
  assert.match(out, /^Heard \(after reply\): "Yes\."$/m, 'a reply, though nobody heard the line');
  assert.match(out, /^plays 1$/m, 'the say is counted');
  await quietForCue(r);
  assert.equal(r.player.spinners.length, 0, 'and no spinner word plays on a muted voice');
  assert.equal(await cli(r.home, 'unmute-voice'), 'voice-unmuted\n');
});

test('claim 3: a listener older than a command closes the connection, and the client says a restart is needed; with none running it says so', async t => {
  const home = makeHome();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const token = '1'.repeat(64);
  const server = (await import('node:net')).createServer(socket => {
    socket.on('error', () => {});
    socket.once('data', d => {
      if (String(d).startsWith('ping ')) return void socket.end('alive\n');
      socket.destroy(); // a command this older listener does not know
    });
  });
  await new Promise<void>(res => server.listen(0, '127.0.0.1', res));
  t.after(() => server.close());
  writeWhole(join(runDir(home), 'listen.json'), JSON.stringify({ port: (server.address() as AddressInfo).port, token }));
  const run = (h: any, command: string) =>
    new Promise(res => execFile(process.execPath, [LISTEN, command], { env: { ...process.env, HOME: h, USERPROFILE: h }, encoding: 'utf8', timeout: HANG_MS }, (e, stdout) => res(stdout)));
  for (const command of ['working', 'mute-voice', 'unmute-voice']) assert.equal(await run(home, command), 'listener: restart needed for this command\n', command);
  const none = makeHome();
  t.after(() => rmSync(none, { recursive: true, force: true }));
  assert.equal(await run(none, 'working'), 'listener: not running\n');
});

// Holds incantation C19.
test('claim 4: a kept turn plays one spinner word after 2 s of quiet, never the same twice running over 50 turns, and it is not counted in plays', async t => {
  const r = await live(t, { engineOptions: { text: 'Run the tests.' } });
  await wordsMade(r);
  const seen = [];
  for (let i = 0; i < 50; i++) {
    r.t += 1600; // a person's next sentence comes more than echoHoldMs after the last cue
    r.turn();
    await loopTurn();
    assert.equal(r.player.spinners.length, i, `turn ${i}: none at the end of speech`);
    await quietForCue(r);
    assert.equal(r.player.spinners.length, i + 1, `turn ${i}: one word`);
    // Not the claim, only the order: the next turn waits for this word's end. The shared deadline bounds a hang here.
    await until(() => r.player.spinners[i].ended, `turn ${i}: the word ends, so the next turn can have one`);
    assert.equal(r.player.spinners.length, i + 1, `turn ${i}: still one word`);
    seen.push(r.player.spinners[i].word!);
  }
  // Every turn has been written out and delivered, so no word of theirs is still to come.
  await written(r, 50);
  const out = await wait(r.home);
  assert.equal(r.player.spinners.length, 50, 'one word for each turn');
  for (let i = 1; i < seen.length; i++) assert.notEqual(seen[i], seen[i - 1], 'never the same twice running');
  assert.equal(new Set(seen).size >= 4, true, 'a spread of the default Wisp cues');
  assert.ok(seen.every(w => SPINNERS.includes(w)));
  assert.equal(r.player.plays.length, 0, 'a spinner is not a reply');
  assert.match(out, /^plays 0$/m);
});

// Holds incantation C19.
test('follow-up 1: the spinner word waits for the quiet, not for a slow transcript', async t => {
  let transcribed!: (text: string) => void;
  const r = await live(t, { engineOptions: { text: () => new Promise(done => (transcribed = done)) } });
  await wordsMade(r);
  r.turn();
  await quietForCue(r); // the transcript comes only when this test gives it
  assert.equal(r.player.spinners.length, 1, 'the cue came with the quiet, not after the text');
  assert.equal(r.engine.calls, 1, 'and the engine is still working on the turn');
  const pending = wait(r.home);
  const [{ socket: waits }] = await asked(r.home);
  assert.equal(await cli(r.home, 'ping'), 'alive\n');
  assert.equal(waits.writableEnded, false, 'nothing delivered yet');
  transcribed('Run the tests.');
  assert.match(await pending, /^Heard: "Run the tests\."$/m);
  assert.equal(r.player.spinners.length, 1, 'and no second word by then');
});

test('follow-up 1: a cue that turns out to be for a stop word, a mute word or a fragment is cut short; none for a muted mic or a muted voice, and one for a turn over a line', async t => {
  // Each text comes only when this test gives it, after the quiet in which a cue plays.
  // A cue here ends only when it is stopped, so one that is not cut short still plays.
  let give!: ((text: string) => void) | null;
  const r = await live(t, { player: fakePlayer({ spins: 'held' }), engineOptions: { text: () => new Promise(done => (give = done)) } });
  await wordsMade(r);
  const turn = async () => {
    r.t += 1600; // each sentence comes more than echoHoldMs after the last sound
    give = null;
    r.turn();
    await quietForCue(r);
    await until(() => give, 'the engine has the turn');
  };
  const stopped = (i: number, why: string) => until(() => r.player.spinners[i].stopped, why);
  await turn();
  assert.equal(r.player.spinners.length, 1);
  assert.equal(r.player.spinners[0].stopped, false);
  give!('stop');
  await stopped(0, 'a stop word: the stray cue is stopped as soon as the text says so');
  assert.match(await wait(r.home), /"stop"/);
  await turn();
  assert.equal(r.player.spinners.length, 2);
  give!('Mute.');
  await stopped(1, 'a mute word: stopped');
  await until(() => statusOf(r.home) === 'muted', 'the mic is muted');
  await turn(); // unmute, said while the mic is muted: heard for that word only, so no cue
  assert.equal(r.player.spinners.length, 2, 'none while the mic is muted');
  give!('Unmute.');
  await until(() => statusOf(r.home) !== 'muted', 'the mic is open again');
  await turn();
  assert.equal(r.player.spinners.length, 3);
  give!('you');
  await stopped(2, 'a fragment: stopped');
  // A person who talks over a line still gets the cue.
  assert.equal(await spoken(r, 'First line.'), 'speaking\n');
  await turn();
  assert.equal(r.player.spinners.length, 4, 'a cue over a line');
  give!('Run the tests.');
  assert.match(await wait(r.home), /Run the tests/);
  // A muted voice plays nothing.
  assert.equal(await cli(r.home, 'mute-voice'), 'voice-muted\n');
  await turn();
  assert.equal(r.player.spinners.length, 4, 'none while the voice is muted');
  give!('Run them again.');
});

test('follow-up 1: a quick turn inside the echo window still gets a cue, and our own sound heard back is stopped and not delivered', async t => {
  const r = await live(t, { engineOptions: { text: texts('Run the tests.', 'Sparkling.') } });
  await wordsMade(r);
  r.turn();
  await quietForCue(r);
  await until(() => r.player.spinners[0]?.ended, 'the cue has played');
  r.push(3163, 12); // the mic hears the spinner word's own tail, within echoHoldMs of its end
  r.push(1000, 15);
  await written(r, 2); // the echo is heard and judged before the delivery is asked for
  const out = await wait(r.home);
  assert.match(out, /^Heard: "Run the tests."$/m);
  assert.doesNotMatch(out, /Sparkling/, 'our own word is not a turn');
});

test('follow-up 2: a say queued behind a playing line holds while a new turn is being heard, and plays when it is dropped or is held when a turn lands', async t => {
  const r = await live(t, { engineOptions: { text: texts('you', 'Hold on.') } });
  r.push(1000, 34);
  const channel = readChannel(r.home);
  assert.equal(await say(channel, 'First line.', HANG_MS), 'speaking\n');
  const queued = say(channel, 'Second line.', HANG_MS);
  await asked(r.home);
  r.push(3163, 5); // the person begins a new turn, short of a barge-in
  assert.equal(r.player.stops, 0);
  r.player.plays[0].end(); // the first line ends: the queued one would start now
  assert.ok(await heldBack(r, 'Second line.'), 'held while they talk');
  assert.equal(r.player.plays.length, 1, 'and not started');
  r.push(1000, 15); // a fragment: dropped
  assert.equal(await queued, 'speaking\n', 'played once they stopped');
  assert.equal(r.player.plays.length, 2);
  r.player.plays[1].end();
  await quiet(r);
  // The same again, with a turn that lands.
  assert.equal(await say(channel, 'Third line.', HANG_MS), 'speaking\n');
  const fourth = say(channel, 'Fourth line.', HANG_MS);
  await asked(r.home);
  r.push(1000, 34);
  r.push(3163, 5);
  r.player.plays[2].end();
  assert.ok(await heldBack(r, 'Fourth line.'), 'held');
  assert.equal(r.player.plays.length, 3);
  r.push(3163, 5);
  r.push(1000, 15);
  assert.equal(await fourth, 'say-held\n', 'a turn landed: the line is stale');
  assert.equal(r.player.plays.length, 3);
});

test('claim 4: the 150 ms of silence in front of a spinner word keeps the WAV valid, and anything else is returned as it came', () => {
  const rate = 24000;
  const data = Buffer.alloc(2000, 5);
  const wav = Buffer.alloc(44);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + data.length, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(data.length, 40);
  const whole = Buffer.concat([wav, data]);
  const led = leadSilence(whole);
  const pad = Math.round(rate * 0.15) * 2;
  assert.equal(led.length, whole.length + pad);
  assert.equal(led.readUInt32LE(40), data.length + pad);
  assert.equal(led.readUInt32LE(4), 36 + data.length + pad);
  assert.ok(led.subarray(44, 44 + pad).every((b: any) => b === 0), 'silence first');
  assert.ok(led.subarray(44 + pad).equals(data), 'then the word');
  const odd = Buffer.from('RIFF-made-up-audio');
  assert.equal(leadSilence(odd), odd);
  assert.equal(pickSpinner(10, 3, () => 0.999) !== 3, true);
  for (let i = 0; i < 200; i++) assert.notEqual(pickSpinner(10, 7), 7);
  assert.equal(pickSpinner(1, 0), 0, 'one word has no other to pick');
});

test('claim 5: with the status working and no line or turn for progressMs, a wait ends with progress-due, again after another progressMs, and not after a line or a turn', async t => {
  const r = await live(t, { knobs: { progressMs: 600 } });
  r.push(1000, 34);
  assert.equal(await cli(r.home, 'working'), 'working\n');
  // The listener answers in the same turn of the loop as the frame that ends the time.
  const isWaiting = async () => (await asked(r.home))[0].socket;
  const first = wait(r.home);
  let waits = await isWaiting();
  r.push(1000, 19); // 570 ms on the fake clock
  assert.equal(waits.writableEnded, false, 'not yet');
  r.push(1000, 2);
  assert.equal(await first, 'progress-due\n', 'a notice the session acts on ends the wait');
  const second = wait(r.home);
  await isWaiting();
  r.push(1000, 21);
  assert.equal(await second, 'progress-due\n', 'and again after another beat');
  // A line spoken ends the working state: no more beats until the session says working again.
  assert.equal(await spoken(r, 'Still on it.'), 'speaking\n');
  r.player.plays[0].end();
  await quiet(r);
  const third = wait(r.home);
  waits = await isWaiting();
  r.push(1000, 60);
  assert.equal(waits.writableEnded, false);
  // Working again, then a heard turn: it ends the state and the turn is what the wait gets.
  assert.equal(await cli(r.home, 'working'), 'working\n');
  r.push(3163, 12);
  r.push(1000, 15);
  const out = await third;
  assert.match(out, /^Heard \(after reply\): "hello there"$/m, 'after the progress line the session spoke');
  assert.doesNotMatch(out, /progress-due/);
  wait(r.home);
  waits = await isWaiting();
  r.push(1000, 80);
  assert.equal(waits.writableEnded, false, 'no beat after a turn was heard');
});

test('claim 5: a repeat of working does not push the beat back', async t => {
  const r = await live(t, { knobs: { progressMs: 600 } });
  r.push(1000, 34);
  assert.equal(await cli(r.home, 'working'), 'working\n');
  const pending = wait(r.home);
  await asked(r.home);
  for (let i = 0; i < 4; i++) {
    r.push(1000, 6);
    assert.equal(await cli(r.home, 'working'), 'working\n');
  }
  r.push(1000, 2);
  assert.equal(await pending, 'progress-due\n');
});

// Holds incantation C17.
test('claim 6: a kept turn during a line stops it, drops the lines queued behind it with say-held, and the next delivery says interrupted', async t => {
  const r = await live(t, { engineOptions: { text: 'Hold on.' } });
  r.push(1000, 34);
  const channel = readChannel(r.home);
  assert.equal(await say(channel, 'First line.', HANG_MS), 'speaking\n');
  const queued = say(channel, 'Second line.', HANG_MS);
  await asked(r.home);
  r.push(3163, 11); // a short turn: under the barge-in, so the kept turn itself is what moves on
  assert.equal(r.player.stops, 0, 'no barge-in yet');
  r.push(1000, 15);
  await until(() => r.player.stops === 1, 'the line in the player is stopped');
  assert.equal(await queued, 'say-held\n', 'the queued line never plays');
  assert.equal(r.player.plays.length, 1);
  const out = await wait(r.home);
  assert.match(out, /^Heard \(after reply\): "Hold on\."$/m);
  assert.match(out, /^interrupted heard (?:nothing|".*")$/m);
});

// ---- GRIM-429 S6 (ticket T4): voice over a line lowers it, and the turn decides ----

const LOWER = [-KNOBS.lowerDb, KNOBS.lowerRampMs];
const RAISE = [0, KNOBS.raiseMs];

// Holds incantation C17.
test('GRIM-429 claim 9: 360 ms of voice over a line lowers it on the player and sets no interrupted', async t => {
  const r = await live(t, { engineOptions: { text: 'Mhm.' } });
  r.push(1000, 34);
  assert.equal(await say(readChannel(r.home), 'First line.', HANG_MS), 'speaking\n');
  r.push(3163, 11);
  assert.deepEqual(r.player.plays[0].levels, [], 'under bargeMs nothing lowers');
  r.push(3163, 1);
  assert.deepEqual(r.player.plays[0].levels, [LOWER], 'the frame that makes bargeMs lowers the line by lowerDb');
  r.push(3163, 10);
  assert.deepEqual(r.player.plays[0].levels, [LOWER], 'once');
  assert.equal(r.player.stops, 0, 'the line plays on');
  r.push(1000, 15);
  const out = await wait(r.home);
  assert.doesNotMatch(out, /^interrupted/m, 'a lowered line that comes back up was not cut');
});

// Holds incantation C17.
test('GRIM-429 claim 10: a kept turn with a word beyond the backchannels, "yeah" included, stops a lowered line and drops the lines behind it', async t => {
  for (const word of ['Yeah.', 'Yep.', 'Wait, use the other file.']) {
    const r = await live(t, { engineOptions: { text: word } });
    r.push(1000, 34);
    const channel = readChannel(r.home);
    assert.equal(await say(channel, 'First line.', HANG_MS), 'speaking\n');
    const queued = say(channel, 'Second line.', HANG_MS);
    await asked(r.home);
    r.push(3163, 16);
    assert.deepEqual(r.player.plays[0].levels, [LOWER], `${word} lowers first`);
    r.push(1000, 15);
    await until(() => r.player.stops === 1, `${word} stops the line`);
    assert.equal(await queued, 'say-held\n', `${word}: the line behind it is dropped`);
    assert.deepEqual(r.player.plays[0].levels, [LOWER], `${word}: never raised`);
    assert.match(await wait(r.home), /^interrupted heard /m);
  }
});

// Holds incantation C17.
test('GRIM-429 claim 11: a cough heard as nothing, a fragment, or "mhm" alone raises the line over raiseMs and drops no line', async t => {
  for (const text of ['', '[coughs]', 'Um.', 'Mhm.', 'Uh huh, okay.']) {
    const r = await live(t, { engineOptions: { text } });
    r.push(1000, 34);
    const channel = readChannel(r.home);
    assert.equal(await say(channel, 'First line.', HANG_MS), 'speaking\n');
    const queued = say(channel, 'Second line.', HANG_MS);
    await asked(r.home);
    r.push(3163, 16);
    r.push(1000, 15);
    await until(() => r.player.plays[0].levels.length === 2, `${JSON.stringify(text)} brings the line back up`);
    assert.deepEqual(r.player.plays[0].levels, [LOWER, RAISE]);
    assert.equal(r.player.stops, 0, `${JSON.stringify(text)} stops nothing`);
    r.player.plays[0].end();
    await until(() => r.player.plays.length === 2, 'the line behind it plays');
    assert.equal(await queued, 'speaking\n');
    assert.deepEqual(r.player.plays[1].levels, [], 'at its own level');
  }
});

// Holds incantation C17.
test('GRIM-429 claim 11, S6.4: a line that ends while lowered leaves the next at its level, and the turn still decides', async t => {
  const r = await live(t, { engineOptions: { text: 'Mhm.' } });
  r.push(1000, 34);
  const channel = readChannel(r.home);
  assert.equal(await say(channel, 'First line.', HANG_MS), 'speaking\n');
  const queued = say(channel, 'Second line.', HANG_MS);
  await asked(r.home);
  r.push(3163, 16);
  r.player.plays[0].end(); // the line ends under the voice
  r.push(1000, 15);
  assert.equal(await queued, 'speaking\n', 'a backchannel drops no line');
  assert.deepEqual(r.player.plays[0].levels, [LOWER], 'the ended line is not raised');
  assert.deepEqual(r.player.plays[1].levels, [], 'the next plays at its level');
  assert.match(await wait(r.home), /^Heard \(after reply\): "Mhm\."$/m, 'and the backchannel is delivered');
});

test('GRIM-429 S4.3: the interrupted text of a lowered line that is then stopped ends where it was lowered', async t => {
  const r = await live(t, { engineOptions: { text: 'Hold on.' } });
  r.push(1000, 34);
  assert.equal(await say(readChannel(r.home), 'First second third fourth.', HANG_MS), 'speaking\n');
  r.player.plays[0].played = () => 0.5;
  r.push(3163, 16);
  r.player.plays[0].played = () => 1;
  r.push(1000, 15);
  assert.match(await wait(r.home), /^interrupted heard "First second …"$/m, 'what played up to the lowering, not up to the stop');
});

// Holds incantation C10.
test('claim 7: the saved mic is found by its digests, a changed list falls back to a mic that is not a loopback and names it before ready, and nothing is named otherwise', async t => {
  const dev = PARSED[process.platform] ?? PARSED.linux;
  // The saved mic, by the digest of its id.
  const home = makeHome({ device: { index: 5, stamp: '0123456789abcdef' } });
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const key = ensureKey(home);
  writeWhole(settingsPath(home), JSON.stringify({ engine: 'sherpa', profile: 'everly', device: { index: 5, stamp: '0123456789abcdef', id: deviceDigest(key, dev[0].id), name: deviceDigest(key, 'another name') }, recorder: RECORDER, endOfSpeechMs: 300 }));
  const saved = rig({ home });
  const sl = await saved.start();
  assert.doesNotMatch(await wait(home), /mic-fallback/);
  await sl.stop();
  // Settings from before (no id or name): by stamp and index.
  const old = rig({ settings: {} });
  t.after(old.cleanup);
  const ol = await old.start();
  assert.doesNotMatch(await wait(old.home), /mic-fallback/);
  await ol.stop();
  // The saved mic is gone: the first mic that is not a loopback, said before ready.
  const gone = rig({ settings: { device: { index: 0, stamp: '0123456789abcdef' } } });
  t.after(gone.cleanup);
  const gl = await gone.start();
  const out = await wait(gone.home);
  const lines = out.trim().split('\n');
  assert.equal(lines[lines.indexOf(`mic-fallback "${dev[0].name}"`) + 1].startsWith('ready '), true, 'named just before ready');
  assert.equal(gone.recorder.spawned.length, 1);
  await gl.stop();
  // Said once: the first delivery only.
  const again = rig({ settings: { device: { index: 0, stamp: '0123456789abcdef' } }, engineOptions: { text: 'hello there' } });
  t.after(again.cleanup);
  const al = await again.start();
  assert.match(await wait(again.home), /^mic-fallback /m);
  again.turn();
  assert.doesNotMatch(await wait(again.home), /mic-fallback/);
  await al.stop();
});

test('claim 7: a fallback name is printed cleaned (letters, digits, spaces and ()-_.), and wait lets the line through', () => {
  assert.equal(waitLines('mic-fallback "Desk Mic One (USB)"\n'), 'mic-fallback "Desk Mic One (USB)"\n');
  assert.equal(waitLines('mic-fallback "bad\\"quote"\nmic-fallback ""\n'), '', 'quotes and backslashes never pass, nor an empty name');
  assert.equal(waitLines('progress-due\n'), 'progress-due\n');
});

test('S5.7: a turn begun over a reply is flagged overlap, so a spinner word heard back by the mic is not delivered', async t => {
  const r = await live(t, { engineOptions: { text: texts('Sparkling.', 'Run the tests.') } });
  await wordsMade(r);
  r.push(1000, 34);
  assert.equal(await spoken(r, 'A line.'), 'speaking\n');
  r.player.plays[0].end();
  await quiet(r);
  r.push(3163, 12); // the mic hears the speaker's own tail: a turn over the end of a reply
  r.push(1000, 15);
  await written(r, 1);
  r.push(1000, 60); // past the echo of the line
  r.turn();
  const out = await wait(r.home);
  assert.match(out, /"Run the tests\."$/m);
  assert.doesNotMatch(out, /Sparkling/, 'our own spinner word, heard back, is not a turn');
});

// The two bugs the owner hit (idle and say over a person mid-sentence; a long turn cut and its rest lost).

test('bug b: idle holds while a turn is being heard and returns once it has been settled', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  const r = await live(t, { engineOptions: { text: 'Run the tests.' } });
  r.push(1000, 34);
  r.push(3163, 5); // the person is mid-sentence
  assert.equal(statusOf(r.home), 'hearing');
  const pending = cli(r.home, 'idle');
  const [{ socket: asks }] = await asked(r.home);
  t.mock.timers.tick(2000);
  assert.equal(asks.writableEnded, false, 'held while a turn is being heard');
  r.push(3163, 10);
  t.mock.timers.tick(2000);
  assert.equal(asks.writableEnded, false, 'and while the voice goes on');
  r.push(1000, 15); // the turn ends: its text must settle first
  assert.equal(await passing(t.mock, pending, 'the listener is idle', 50), 'idle\n');
  assert.equal(r.engine.calls, 1, 'idle came back after the text was settled, not before');
});

// Holds incantation C18.
test('bug b: a say waits while the person is mid-sentence and then speaks when that turn was a fragment; when the turn is kept the line is stale and is held', async t => {
  const r = await live(t, { engineOptions: { text: texts('you', 'Hold on.') } });
  r.push(1000, 34);
  const channel = readChannel(r.home);
  r.push(3163, 5); // mid-sentence
  const line = say(channel, 'A reply that must not talk over them.', HANG_MS);
  assert.ok(await heldBack(r, 'A reply that must not talk over them.'), 'not answered while they talk');
  assert.equal(r.player.plays.length, 0, 'and nothing plays over them');
  r.push(1000, 15); // the turn is a fragment: dropped
  assert.equal(await line, 'speaking\n', 'the line goes on once the turn is settled and dropped');
  assert.equal(r.player.plays.length, 1);
  r.player.plays[0].end();
  await quiet(r);
  // A turn that is kept: the line waiting is stale.
  r.push(1000, 34);
  r.push(3163, 5);
  const stale = say(channel, 'A second reply.', HANG_MS);
  assert.ok(await heldBack(r, 'A second reply.'));
  assert.equal(r.player.plays.length, 1);
  r.push(3163, 5);
  r.push(1000, 15);
  assert.equal(await stale, 'say-held\n', 'what they said is newer than the line');
  assert.equal(r.player.plays.length, 1, 'never played');
});

// Holds incantation C18.
test('bug b: a line waits at most holdSayMs for the person to finish, then fails rather than speak over them', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  const r = await live(t, { knobs: { holdSayMs: 200 } });
  r.push(1000, 34);
  r.push(3163, 5);
  const line = say(readChannel(r.home), 'Too late.', HANG_MS);
  assert.ok(await heldBack(r, 'Too late.'), 'held at first');
  const [{ socket: asks }] = await asked(r.home);
  // Each step lets the listener look once: it answers an ask of its own in between.
  const steps = async (n: number) => {
    for (let i = 0; i < n; i++) {
      t.mock.timers.tick(50);
      assert.equal(await cli(r.home, 'ping'), 'alive\n');
    }
  };
  await steps(3);
  assert.equal(asks.writableEnded, false, 'held for its time');
  await steps(4);
  assert.equal(asks.writableEnded, true, 'and no longer');
  assert.equal(await line, 'say-failed\n');
  assert.equal(r.player.plays.length, 0);
});

test('GRIM-67: with the mic muted the session still speaks: talk at the muted mic holds no line and no idle wait', async t => {
  const r = await live(t, { knobs: { holdSayMs: 200 } });
  r.push(1000, 34);
  assert.equal(await cli(r.home, 'mute'), 'mic-muted\n');
  r.push(3163, 5); // a turn is open: the person is talking to someone else
  assert.equal(await cli(r.home, 'idle'), 'idle\n');
  assert.equal(await say(readChannel(r.home), 'Still here.', HANG_MS), 'speaking\n');
  assert.equal(r.player.plays.length, 1);
});

test('GRIM-67: with the mic muted the progress beat still runs, through talk at the muted mic', async t => {
  const r = await live(t, { knobs: { progressMs: 600 } });
  r.push(1000, 34);
  assert.equal(await cli(r.home, 'mute'), 'mic-muted\n');
  assert.equal(await cli(r.home, 'working'), 'working\n');
  const pending = wait(r.home);
  r.push(3163, 21);
  assert.match(await pending, /^progress-due$/m);
});

// ---- GRIM-317: the progress line ----

const LINE = { text: "I'm reading the issue.", plain: "I'm still working on it." };
const progress = (r: any, given: any = LINE) => sendProgress(readChannel(r.home), given, HANG_MS);
/** Quiet work: the room's level is known, the session works, and progressMs have gone by. */
const quietWork = async (r: any) => {
  r.push(1000, 34);
  assert.equal(await cli(r.home, 'working'), 'working\n');
  r.push(1000, 401);
};
/** That many frames of quiet with a wait open: whether a progress-due ended it. */
const dueIn = async (r: any, frames: number) => {
  const pending = wait(r.home);
  const [{ socket }] = await asked(r.home);
  r.push(1000, frames);
  await loopTurn();
  return { isDue: socket.writableEnded, pending };
};

// Holds incantation C20, incantation C131.
test('GRIM-317 claim 2: a progress line leaves the session working, the next check comes 12 seconds after its end, and it goes on no list', async t => {
  const r = await live(t);
  await quietWork(r);
  assert.equal(await wait(r.home), 'progress-due\n');
  assert.equal(await progress(r), 'speaking');
  assert.deepEqual(r.engine.synthesized, [LINE.text]);
  r.push(1000, 100); // it plays for 3 seconds
  r.player.plays[0].end();
  await quiet(r);
  assert.equal(statusOf(r.home), 'working');
  const { isDue, pending } = await dueIn(r, 399);
  assert.equal(isDue, false, 'not before 12 seconds from the end');
  r.push(1000, 2);
  assert.equal(await pending, 'progress-due\n');
  const shown = join(runDir(r.home), 'spoken');
  assert.doesNotMatch(existsSync(shown) ? readFileSync(shown, 'utf8') : '', /reading the issue/);
});

// Holds incantation C131.
test('GRIM-317 (decision 1070): after a line of 23 seconds, with work from its first second, no check comes before 12 seconds from its end', async t => {
  const r = await live(t);
  r.push(1000, 34);
  assert.equal(await spoken(r, 'A long answer.'), 'speaking\n');
  r.push(1000, 34);
  assert.equal(await cli(r.home, 'work-on'), 'working\n');
  const first = await dueIn(r, 733);
  assert.equal(first.isDue, false, 'none while it plays');
  r.player.plays[0].end();
  await quiet(r);
  assert.equal(await progress(r), 'progress-dropped', 'and no progress line right on its heels');
  r.push(1000, 399);
  await loopTurn();
  assert.equal(await byNow(first.pending), 'pending');
  r.push(1000, 2);
  assert.equal(await first.pending, 'progress-due\n');
});

test('GRIM-317 claim 9: work-on starts the check, but not over words that wait, nor while a question waits for its answer', async t => {
  const r = await live(t);
  r.push(1000, 34);
  for (const [line, answer] of [['All done.', 'working\n'], ['Shall I push it?', 'waiting\n'], ['Is it "yes?"', 'waiting\n']]) {
    assert.equal(await spoken(r, line), 'speaking\n');
    r.player.plays.at(-1)!.end();
    await quiet(r);
    assert.equal(await cli(r.home, 'work-on'), answer, line);
  }
  assert.equal(await cli(r.home, 'status'), 'listening\n');
  r.turn();
  await written(r, 1);
  assert.equal(await cli(r.home, 'work-on'), 'held\n');
  assert.match(await wait(r.home), /^Heard/m);
  assert.equal(await cli(r.home, 'work-on'), 'working\n', 'someone has spoken since the question');
  // The session's own word starts it after a question too.
  assert.equal(await spoken(r, 'And the tag?'), 'speaking\n');
  r.player.plays.at(-1)!.end();
  await quiet(r);
  assert.equal(await cli(r.home, 'working'), 'working\n');
  assert.equal(await cli(r.home, 'work-on'), 'working\n');
});

test('GRIM-317 claim 3: the permission nudge ends the working state, and work-on after it brings the next check', async t => {
  const r = await live(t);
  r.push(1000, 34);
  assert.equal(await cli(r.home, 'work-on'), 'working\n');
  assert.equal(await spoken(r, NUDGE), 'speaking\n');
  r.player.plays[0].end();
  await quiet(r);
  assert.equal(await cli(r.home, 'status'), 'listening\n');
  assert.equal(await cli(r.home, 'work-on'), 'working\n');
  r.push(1000, 401);
  assert.equal(await wait(r.home), 'progress-due\n');
});

// Holds incantation C131.
test('GRIM-317 claim 7: a progress line plays nothing when the session does not work, someone speaks or has spoken, or the voice is muted', async t => {
  const r = await live(t);
  r.push(1000, 434);
  assert.equal(await progress(r), 'progress-dropped', 'no work');
  await quietWork(r);
  assert.equal(await cli(r.home, 'mute-voice'), 'voice-muted\n');
  assert.equal(await progress(r), 'progress-dropped', 'muted');
  assert.equal(await cli(r.home, 'unmute-voice'), 'voice-unmuted\n');
  r.push(3163, 15);
  assert.equal(await cli(r.home, 'ping'), 'alive\n');
  assert.equal(await progress(r), 'progress-dropped', 'someone is being heard');
  r.push(1000, 15);
  await written(r, 1);
  assert.equal(await progress(r), 'progress-dropped', 'their words wait');
  assert.deepEqual(r.engine.synthesized, [], 'dropped before any audio is made');
  assert.equal(r.player.plays.length, 0);
});

test('GRIM-317 claims 7 and 11: a line is dropped when someone begins to speak or a say comes while its audio is made, and when that fails; none leaves a notice', async t => {
  let made: any;
  const r = await live(t, { engineOptions: { synth: (text: string) => (text === LINE.text ? new Promise(done => (made = done)) : Buffer.from('RIFF-made-up-audio')), text: 'you' } });
  const start = async () => {
    made = undefined;
    const answer = progress(r);
    await until(() => made, 'the audio is being made');
    return { answer };
  };
  await quietWork(r);
  const failed = await start();
  made(null);
  assert.equal(await failed.answer, 'progress-dropped', 'no audio');
  const spokenOver = await start();
  r.push(3163, 5);
  assert.equal(await cli(r.home, 'ping'), 'alive\n');
  made(Buffer.from('RIFF-made-up-audio'));
  assert.equal(await spokenOver.answer, 'progress-dropped', 'someone began to speak');
  r.push(1000, 15); // a fragment
  await written(r, 1);
  assert.equal(r.player.plays.length, 0);
  const overtaken = await start();
  assert.equal(await spoken(r, 'Done.'), 'speaking\n');
  made(Buffer.from('RIFF-made-up-audio'));
  assert.equal(await overtaken.answer, 'progress-dropped', 'a say goes first');
  assert.equal(r.player.plays.length, 1);
  r.player.plays[0].end();
  await quiet(r);
  await quietWork(r);
  assert.equal(await wait(r.home), 'progress-due\n', 'no say-failed with it');
});

test('GRIM-317 claim 7: a progress line is dropped while a cue plays, and when someone begins to speak in the last moment before it, as other sound goes down', async t => {
  let lowered!: () => void;
  const dips: string[] = [];
  const dip = { missing: false, down: () => (dips.push('down'), new Promise(done => (lowered = () => done(0)))), up: () => dips.push('up'), close: async () => {} };
  const r = await live(t, { player: fakePlayer({ spins: 'held' }), dip });
  await wordsMade(r);
  r.turn();
  await quietForCue(r);
  await until(() => r.player.spinners.length === 1, 'the cue plays');
  assert.match(await wait(r.home), /^Heard/m);
  assert.equal(await cli(r.home, 'working'), 'working\n');
  assert.equal(await progress(r), 'progress-dropped', 'a cue plays');
  assert.deepEqual(r.engine.synthesized, []);
  r.player.spinners[0].end();
  await loopTurn();
  dips.length = 0;
  lowered = undefined!;
  const late = progress(r);
  await until(() => lowered, 'other sound goes down');
  r.push(3163, 5);
  assert.equal(await cli(r.home, 'ping'), 'alive\n');
  lowered();
  assert.equal(await late, 'progress-dropped', 'someone began to speak');
  assert.equal(r.player.plays.length, 0);
  assert.deepEqual(dips, ['down', 'up']);
});

test('GRIM-317 claim 7: a say that comes while a progress line plays follows it, and a line that fails to play raises no say-failed', async t => {
  const r = await live(t);
  await quietWork(r);
  assert.equal(await wait(r.home), 'progress-due\n');
  assert.equal(await progress(r), 'speaking');
  const next = say(readChannel(r.home), 'Done.', HANG_MS);
  await asked(r.home);
  assert.equal(r.player.plays.length, 1, 'never two at once');
  r.player.plays[0].end();
  assert.equal(await next, 'speaking\n');
  r.player.plays[1].end();
  await quiet(r);
  await quietWork(r);
  assert.equal(await wait(r.home), 'progress-due\n');
  assert.equal(await progress(r), 'speaking');
  r.player.plays[2].end('failed');
  await quiet(r);
  r.push(1000, 402);
  assert.equal(await wait(r.home), 'progress-due\n');
});

test('GRIM-317: a progress line needs both versions, each of at most 200 characters, and the token', async t => {
  const r = await live(t);
  await quietWork(r);
  const long = 'a'.repeat(201);
  for (const given of [{ text: 'One.' }, { plain: 'One.' }, { ...LINE, text: long }, { ...LINE, plain: long }, { ...LINE, text: 7 }, null]) assert.equal(await progress(r, given), 'progress-dropped', JSON.stringify(given)?.slice(0, 40));
  assert.equal(await sendProgress({ ...readChannel(r.home), token: '0'.repeat(64) }, LINE, HANG_MS), 'progress-dropped');
  assert.equal(await sendProgress(null, LINE, HANG_MS), 'progress-dropped');
  assert.deepEqual(r.engine.synthesized, []);
  assert.equal(await progress(r, { ...LINE, text: long.slice(1) }), 'speaking');
});

const longTurn = (r: any) => {
  r.push(1000, 34);
  r.push(3163, 1010); // more than 30 s: cut at the limit, the rest goes on as the next turn
  r.push(1000, 15);
};

test('bug a: a turn cut at 30 s and its rest reach the session as one turn, in order, with nothing lost', async t => {
  const r = await live(t, { engineOptions: { text: texts('This is the first part of a long turn.', 'And this is the rest of it.') } });
  longTurn(r);
  await written(r, 2);
  const out = await wait(r.home);
  assert.match(out, /^Heard: "This is the first part of a long turn\. And this is the rest of it\."$/m);
  assert.equal(r.engine.calls, 2);
  await quietForCue(r);
  assert.equal(r.player.spinners.length, 1, 'one cue for the whole turn, at its end, not one at the cut');
  assert.doesNotMatch(out, /stt-dropped/);
});

// GRIM-51: the cue means "you stopped". A cut for length is not a stop. The waits
// let a spinner word that did play end, so a second one could not hide behind it.
// Holds incantation C19.
test('GRIM-51: no spinner word plays at a cut for length; one plays when the person stops', async t => {
  const r = await live(t, { engineOptions: { text: texts('This is the first part.', 'And the rest.') } });
  await wordsMade(r);
  r.push(1000, 34);
  r.push(3163, 1010); // past the limit, and still talking
  await written(r, 1);
  assert.equal(r.player.spinners.length, 0, 'nothing while they talk');
  r.push(1000, 15);
  await quietForCue(r);
  await until(() => r.player.spinners[0]?.ended, 'the cue has played');
  await written(r, 2);
  assert.equal(r.player.spinners.length, 1, 'one at the end');
});

test('GRIM-51: a person who stops right at the cut still gets one spinner word, whether silence follows or only a click', async t => {
  for (const click of [false, true]) {
    const r = await live(t, { engineOptions: { text: 'a lone part with no rest' } });
    await wordsMade(r);
    r.push(1000, 34);
    r.push(3163, 1000); // exactly the limit
    await written(r, 1);
    assert.equal(r.player.spinners.length, 0, 'none at the cut itself');
    if (click) r.push(3163, 2); // too short to be a turn
    r.push(1000, 15);
    await quietForCue(r);
    await until(() => r.player.spinners[0]?.ended, 'the cue has played');
    assert.match(await wait(r.home), /^Heard: "a lone part with no rest"$/m);
    assert.equal(r.player.spinners.length, 1, click ? 'after a click' : 'after silence');
  }
});

test('GRIM-51: a cut part that was lost or was only noise, with no rest, gets no spinner word', async t => {
  for (const text of [null, 'you']) {
    const r = await live(t, { engineOptions: { text: () => text } });
    await wordsMade(r);
    r.push(1000, 34);
    r.push(3163, 1000); // exactly the limit
    await written(r, 1); // its text has settled before the chain ends
    r.push(1000, 15);
    await quietForCue(r);
    assert.equal(await cli(r.home, 'ping'), 'alive\n');
    assert.equal(r.player.spinners.length, 0, String(text));
  }
});

test('bug a: a cut turn that ends on no sentence mark still waits for its rest, and its rest that is lost is said at once', async t => {
  let calls = 0;
  const r = await live(t, { engineOptions: { text: () => (calls++ === 0 ? 'first part with no end' : null) } });
  longTurn(r);
  const out = await wait(r.home);
  assert.match(out, /^Heard: "first part with no end"$/m, 'the part we have is delivered, not held for ever');
  assert.match(out, /^stt-dropped$/m, 'and the loss is named in the same delivery, which ended the wait');
});

test('bug a: a cut turn whose rest is a fragment delivers the first part at once, and one with no rest at all is not held for the long bound', async t => {
  const r = await live(t, { engineOptions: { text: texts('only the first part', 'you') } });
  longTurn(r);
  assert.match(await wait(r.home), /^Heard: "only the first part"$/m);
  const lone = await live(t, { engineOptions: { text: 'a lone part with no rest' } });
  lone.push(1000, 34);
  lone.push(3163, 1000); // exactly the limit, then silence: nothing continues it
  lone.push(1000, 20);
  const out = await wait(lone.home);
  assert.match(out, /^Heard: "a lone part with no rest"$/m, 'the gate said no rest came');
});

test('bug a: a long heard text is split into several lines at word ends and none of it is cut', async t => {
  const words = Array.from({ length: 220 }, (_, i) => `word${i}`).join(' ');
  const r = await live(t, { engineOptions: { text: words } });
  r.turn();
  await until(() => r.engine.calls === 1, 'the turn is transcribed');
  const out = await wait(r.home);
  const lines = out.split('\n').filter((l: string) => l.startsWith('Heard'));
  assert.ok(lines.length >= 3);
  assert.equal(lines.map((l: string) => l.replace(/^Heard(?: \(after reply\))?: "/, '').replace(/"$/, '')).join(' '), words);
});

test('S5.6: the voice file reads on or muted while a listener runs, and goes with it', async t => {
  const r = rig();
  t.after(r.cleanup);
  const l = await r.start();
  assert.equal(voiceOf(r.home), 'on');
  await cli(r.home, 'mute-voice');
  assert.equal(voiceOf(r.home), 'muted');
  await l.stop();
  assert.equal(existsSync(join(runDir(r.home), 'voice')), false);
});

const shownFile = (home: string) => (existsSync(join(runDir(home), 'spoken')) ? JSON.parse(readFileSync(join(runDir(home), 'spoken'), 'utf8')) : { from: 0, lines: [] });
const shownOf = (home: string) => shownFile(home).lines;

// Holds incantation C26, incantation C39.
test('GRIM-103: each line said is kept for the band in order, from when it starts, with the voice muted too, and goes with the listener', async t => {
  const home = makeHome();
  writeFileSync(join(runDir(home), 'spoken'), '["left by a killed listener"]');
  const r = rig({ home });
  t.after(r.cleanup);
  const l = await r.start();
  assert.deepEqual(shownOf(home), []);
  assert.equal(await spoken(r, 'The first "line".'), 'speaking\n');
  assert.deepEqual(shownOf(home), ['The first "line".'], 'while it plays');
  r.player.plays[0].end();
  await quiet(r);
  assert.equal(await cli(home, 'mute-voice'), 'voice-muted\n');
  assert.equal(await spoken(r, 'The second line.'), 'speaking\n');
  assert.deepEqual(shownOf(home), ['The first "line".', 'The second line.']);
  await l.stop();
  assert.equal(existsSync(join(runDir(home), 'spoken')), false);
});

test('GRIM-103: a line that is refused, held, not made or failed by the player is not kept', async t => {
  const r = await live(t, { engineOptions: { synth: (text: string) => (text === 'No audio.' ? null : Buffer.from('RIFF-made-up-audio')) } });
  assert.equal(await say(readChannel(r.home), 'x'.repeat(801), HANG_MS), 'say-refused\n');
  assert.equal(await spoken(r, 'No audio.'), 'say-failed\n');
  assert.equal(await spoken(r, 'The player fails.'), 'speaking\n');
  r.player.plays[0].end('failed');
  await until(() => shownOf(r.home).length === 0, 'the failed line goes');
  r.turn();
  await written(r, 1);
  assert.equal(await say(readChannel(r.home), 'Held.', HANG_MS), 'say-held\n');
  assert.deepEqual(shownOf(r.home), []);
});

test('GRIM-103: a heard turn or a typed message changes nothing until the next line, which begins a new group; a spinner word is never a line', async t => {
  const r = await live(t, { knobs: { commandPollMs: 20 } });
  await wordsMade(r);
  assert.equal(await spoken(r, 'One.'), 'speaking\n');
  r.player.plays[0].end();
  await quiet(r);
  r.turn();
  assert.match(await wait(r.home), /^Heard/m);
  await quietForCue(r);
  assert.ok(r.player.spinners.length > 0);
  assert.deepEqual(shownFile(r.home), { from: 0, lines: ['One.'] });
  assert.equal(await spoken(r, 'Two.'), 'speaking\n');
  assert.deepEqual(shownFile(r.home), { from: 1, lines: ['One.', 'Two.'] });
  r.player.plays[1].end();
  await quiet(r);
  const mark = join(runDir(r.home), 'typed');
  writeFileSync(mark, 'typed');
  await until(() => !existsSync(mark), 'the typed mark is read');
  assert.deepEqual(shownFile(r.home), { from: 1, lines: ['One.', 'Two.'] });
  await spoken(r, 'Three.');
  assert.deepEqual(shownFile(r.home), { from: 2, lines: ['One.', 'Two.', 'Three.'] });
});

// Holds incantation C26.
test('GRIM-103: the newest 20 lines are kept', async t => {
  const r = await live(t);
  await cli(r.home, 'mute-voice');
  for (let i = 1; i <= 22; i++) assert.equal(await spoken(r, `Line ${i}.`), 'speaking\n');
  assert.deepEqual(shownOf(r.home), Array.from({ length: 20 }, (_, i) => `Line ${i + 3}.`));
});

test('claim 12 (listener side): the click file accepts mute-voice and unmute-voice, read once and removed', async t => {
  const r = await live(t);
  const click = join(runDir(r.home), 'command');
  writeFileSync(click, 'mute-voice');
  await until(() => voiceOf(r.home) === 'muted' && !existsSync(click), 'the mute-voice click is read and removed');
  assert.equal(voiceOf(r.home), 'muted');
  assert.equal(existsSync(click), false);
  writeFileSync(click, 'unmute-voice');
  await until(() => voiceOf(r.home) === 'on', 'the unmute-voice click is read');
  assert.equal(voiceOf(r.home), 'on');
});

// GRIM-53: a line written before the session has seen a heard turn is not played over it.

test('GRIM-53: a say that lands while a kept turn is undelivered is held and plays nothing; once a wait delivers the turn, a say plays', async t => {
  const r = await live(t, { engineOptions: { text: 'Actually, make it the other file.' } });
  r.turn(); // kept and queued; no wait has delivered it
  await written(r, 1);
  const channel = readChannel(r.home);
  assert.equal(await say(channel, 'Running the tests now.', HANG_MS), 'say-held\n', 'the line was written without the turn in hand');
  assert.equal(r.player.plays.length, 0, 'nothing plays');
  assert.equal(r.engine.synthesized.length, 0, 'and no audio is made');
  const out = await wait(r.home);
  assert.match(out, /^Heard: "Actually, make it the other file\."$/m, 'the turn is still delivered');
  assert.match(out, /^plays 0$/m, 'a held line is no play');
  assert.equal(await say(channel, 'Switching to the other file.', HANG_MS), 'speaking\n', 'with the turn seen, the session may speak');
  assert.equal(r.player.plays.length, 1);
});

test('GRIM-53: a line already waiting when a kept turn lands is held, and a held line counts no play', async t => {
  const r = await live(t, { engineOptions: { text: 'Hold on, wrong branch.' } });
  const channel = readChannel(r.home);
  r.push(1000, 34);
  r.push(3163, 5); // the person is mid-sentence
  const line = say(channel, 'Merging it now.', HANG_MS);
  assert.ok(await heldBack(r, 'Merging it now.'));
  assert.equal(r.player.plays.length, 0, 'nothing plays over them');
  r.push(3163, 5);
  r.push(1000, 15); // the turn is kept
  assert.equal(await line, 'say-held\n', 'the session is told the line was held');
  assert.equal(r.player.plays.length, 0);
  assert.match(await wait(r.home), /^plays 0$/m, 'a held line is no play');
});

test('GRIM-53: a line whose audio is still being made when a kept turn lands is held, and nothing plays', async t => {
  let made: any;
  const slow = () => new Promise(res => (made = () => res(Buffer.from('RIFF-slow-audio'))));
  const r = await live(t, { engineOptions: { text: 'Wait, not that one.', synth: slow } });
  const line = say(readChannel(r.home), 'Deleting it now.', HANG_MS);
  await until(() => made, 'the engine is making the audio');
  r.turn(); // a turn is kept meanwhile
  await written(r, 1);
  made();
  assert.equal(await line, 'say-held\n');
  assert.equal(r.player.plays.length, 0);
});

test('GRIM-53: a say that lands while the first part of a turn waits for its rest is held at once', async t => {
  const r = await live(t, { engineOptions: { text: 'the first part with no end' }, knobs: { joinMs: 60 * 60_000 } });
  r.turn(); // kept, but it ends on no sentence mark: held for its rest, so not yet queued
  await until(() => r.engine.calls === 1, 'the first part is transcribed');
  // The rest would be waited for an hour, so a line that waited for it has no answer when the client gives up.
  assert.equal(await say(readChannel(r.home), 'Running it now.', HANG_MS), 'say-held\n', 'held at once, not waiting for the rest');
  assert.equal(r.player.plays.length, 0);
});

test('GRIM-53: the say command prints say-held for a held line, and deletes its file', async t => {
  const r = await live(t, { engineOptions: { text: 'Actually, stop.' } });
  r.turn();
  await written(r, 1);
  const file = join(observeDir(r.home), 'say-abcd1236.txt');
  writeFileSync(file, 'A line the turn overtook.');
  const out = await new Promise(res => {
    const env = { ...process.env, HOME: r.home, USERPROFILE: r.home };
    execFile(process.execPath, [LISTEN, 'say', 'abcd1236'], { env, encoding: 'utf8', timeout: HANG_MS }, (e, stdout) => res(stdout));
  });
  assert.equal(out, 'say-held\n', 'not "listener: not running"');
  assert.equal(existsSync(file), false);
  assert.equal(r.player.plays.length, 0);
});

// GRIM-57: on macOS, `listen.mjs stop` left the avfoundation recorder running
// with parent PID 1. It ignored SIGTERM and ended on SIGINT.
const stubbornRecorder = (endsOn: string|string[]) => {
  const child = new EventEmitter() as EventEmitter & { signals: string[]; kill: (signal?: string) => boolean };
  child.signals = [];
  child.kill = (signal = 'SIGTERM') => {
    child.signals.push(signal);
    if (endsOn.includes(signal)) setImmediate(() => child.emit('exit', null, signal));
    return true;
  };
  return child;
};

test('GRIM-57: stop ends the macOS recorder with SIGINT, the signal it answers', async () => {
  const child = stubbornRecorder(['SIGINT']);
  const exited = new Promise(r => child.once('exit', r));
  await stopRecorder(child, exited, { platform: 'darwin', graceMs: HANG_MS });
  assert.deepEqual(child.signals, ['SIGINT']);
});

test('GRIM-57: a recorder that ignores the stop signal is killed once the grace is over, so it outlives no listener', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const child = stubbornRecorder(['SIGKILL']);
  let gone = false;
  const exited = new Promise(r => child.once('exit', () => r((gone = true))));
  const stopped = stopRecorder(child, exited, { platform: 'linux', graceMs: 50 });
  t.mock.timers.tick(49);
  assert.deepEqual(child.signals, ['SIGTERM']);
  t.mock.timers.tick(1);
  await stopped;
  assert.deepEqual(child.signals, ['SIGTERM', 'SIGKILL']);
  assert.equal(gone, true, 'stop returns once the recorder has exited');
});

for (const [when, hold] of [['its audio is made', true], ['it waits for the person to finish', false]] as [string, boolean][]) {
  // Holds incantation C9.
  test(`GRIM-779: a line makes no sound when the voice is muted while ${when}`, async t => {
    let made!: (wav: Buffer) => void;
    const r = await live(t, { engineOptions: { text: () => 'you', ...(hold && { synth: () => new Promise(done => (made = done)) }) } });
    r.push(1000, 34);
    if (!hold) r.push(3163, 5);
    const line = spoken(r, 'A line.');
    await until(() => r.engine.synthesized.includes('A line.'), 'the audio of the line is asked for');
    if (!hold) assert.ok(await heldBack(r, 'A line.'));
    assert.equal(await cli(r.home, 'mute-voice'), 'voice-muted\n');
    if (hold) made(Buffer.from('RIFF-late'));
    else r.push(1000, 15);
    assert.equal(await line, 'speaking\n', 'it counts as played, as on a voice that was muted before');
    assert.equal(r.player.plays.length, 0);
  });
}

// Holds incantation C18.
test('GRIM-779: on a muted voice too, a line that comes while the person is speaking is held', async t => {
  const r = await live(t, { engineOptions: { text: 'Yes.' } });
  assert.equal(await cli(r.home, 'mute-voice'), 'voice-muted\n');
  r.push(1000, 34);
  r.push(3163, 10);
  const line = spoken(r, 'Shall I tidy the list?');
  await cli(r.home, 'ping');
  r.push(3163, 5);
  r.push(1000, 15);
  await written(r, 1);
  assert.match(await wait(r.home), /"Yes\."\n(?:.*\n)*plays 0\n/, 'the words began before the line, so no line came before them');
  assert.equal(await line, 'say-held\n');
});

// Holds incantation C14.
test('GRIM-779: a voice muted during a spinner word leaves no later turn counted as said over sound', async t => {
  const r = await live(t, { player: fakePlayer({ spins: 'held' }), engineOptions: { text: texts('Run the tests.', 'First line.') } });
  await wordsMade(r);
  assert.equal(await spoken(r, 'First line.'), 'speaking\n');
  r.player.plays[0].end();
  await quiet(r);
  r.t += 1600; // past the echo of the line
  r.turn();
  await quietForCue(r);
  await until(() => r.player.spinners.length === 1, 'the cue plays');
  assert.match(await wait(r.home), /Run the tests/);
  assert.equal(await cli(r.home, 'mute-voice'), 'voice-muted\n');
  assert.equal(r.player.spinners[0].stopped, true);
  r.t += 5000; // long past the cue's echo
  const next = wait(r.home);
  r.turn(); // the person says the words of the last line, in a quiet room
  await until(() => r.engine.answered >= 2, 'the turn is written out');
  await cli(r.home, 'status');
  assert.match(String(await byNow(next)), /^Heard.*"First line\."$/m, 'their own words, and no echo');
});

// Holds incantation C19.
test('GRIM-779: a spinner word waits for a cue that is tried out', async t => {
  const r = await live(t);
  await wordsMade(r);
  const preview = previewMic('Nearly there now', r.home);
  await until(() => r.player.plays.length === 1, 'the cue plays');
  r.turn();
  await quietForCue(r);
  assert.match(await wait(r.home), /^Heard/m);
  assert.equal(r.player.spinners.length, 0, 'one sound at a time');
  r.player.plays[0].end();
  assert.deepEqual(await preview, { ok: true });
  r.push(1000, 1);
  await until(() => r.player.spinners.length === 1, 'then the spinner word');
});

// Holds incantation C19.
test('GRIM-779: a line waits for a cue that is tried out', async t => {
  const r = await live(t);
  await wordsMade(r);
  const preview = previewMic('Nearly there now', r.home);
  await until(() => r.player.plays.length === 1, 'the cue plays');
  const line = spoken(r, 'A line.');
  await until(() => r.engine.synthesized.includes('A line.'), 'the audio of the line is made');
  assert.equal(await cli(r.home, 'ping'), 'alive\n');
  assert.equal(r.player.plays.length, 1, 'one sound at a time');
  r.player.plays[0].end();
  assert.deepEqual(await preview, { ok: true });
  assert.equal(await line, 'speaking\n');
});

// Holds incantation C7.
test('GRIM-779: a listener that ends by itself says how many turns it had not delivered', async t => {
  const list = ['Run the tests.', 'And the lint.'];
  const r = await live(t, { engineOptions: { text: () => list.shift() ?? null }, knobs: { perMinute: 1, sttFailures: 1 } });
  r.turn();
  await written(r, 1);
  assert.match(await wait(r.home), /Run the tests/);
  r.turn();
  await written(r, 2); // held back by the limit of deliveries
  const next = wait(r.home);
  await asked(r.home);
  r.turn();
  assert.equal(await next, 'listener error stt\ndropped 1\n');
});
