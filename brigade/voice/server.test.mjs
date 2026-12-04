// The voice server (docs/spec/0023-incantation-page.md, S5 and S8), as an app and its page call
// it. The claim numbers are that spec's S13. The listener is the stand-in beside this file, but
// for one test that runs the skill's own with a made-up mic. No test opens a microphone.

import { after, afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { PassThrough, Transform } from 'node:stream';
import { heldRig, texts, until } from '../../tests/incantation-listen-fixture.mjs';
import { VERSION } from '../service/names.ts';
import { openListener } from './listener.ts';
import { connection, metaOf, pass, relay, settle, voiceOn } from './stand-in.mjs';

const A = '0a1b2c3d-0000-4000-8000-00000000000a';
const B = '0a1b2c3d-0000-4000-8000-00000000000b';
const C = '0a1b2c3d-0000-4000-8000-00000000000c';
const APPS = ['antigravity', 'codex'];
const MINUTE = 60_000;

beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_700_000_000_000 }));
afterEach(() => mock.timers.reset());

const read = line => /^\[voice(?: [a-z0-9]{6})?\] (.*) · line (\d+)-([a-z0-9]{4})$/.exec(line.text);
const bodies = relayed => relayed.lines.map(line => read(line)[1]);

// --- who gets it, and what opens the mic ---

test('claim 4: only an app that can show pages gets tools and a page, and a member of a brigade gets none', async () => {
  const none = [
    { capabilities: {} },
    { app: 'codex', capabilities: {} },
    { isMember: true },
    { app: 'codex', isMember: true },
    // Codex's name without its registration's argument.
    { capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } } },
  ];
  for (const options of none) {
    const app = await connection(options);
    assert.deepEqual((await app.ask('tools/list')).tools, []);
    assert.deepEqual((await app.ask('resources/list')).resources, []);
    assert.ok((await app.ask('resources/read', { uri: 'ui://incantation/page.html' })).error);
    assert.match(await app.model(A).open(), /^error: /);
  }
  for (const app of APPS) {
    const { tools } = await (await connection({ app })).ask('tools/list');
    const ofPage = tools.filter(tool => tool._meta?.ui?.visibility?.join() === 'app').map(tool => tool.name);
    assert.deepEqual(ofPage, ['voice_start', 'voice_next', 'voice_sent', 'voice_view', 'voice_mute', 'voice_stop']);
    assert.deepEqual(tools.map(tool => tool.name).filter(name => !ofPage.includes(name)), ['open_voice', 'say', 'voice_control']);
  }
});

for (const name of APPS) {
  test(`claim 5: voice_start in ${name} needs the page's form, a key of the connection, the model's open_voice and no voice on`, async () => {
    const app = await connection({ app: name });
    const page = await app.page(A);
    assert.match(await page.start(), /Type \/incantation/);
    // By hand, by a helper and by another chat's model it is no open_voice of this chat's model.
    await app.call('open_voice', {}, app.marks.page(A));
    await app.call('open_voice', {}, app.marks.helper(A, C));
    await app.model(B).open();
    assert.match(await page.start(), /Type \/incantation/);
    app.state.guard = 'guard: ffmpeg is not where setup found it.';
    assert.match(await app.model(A).open(), /^guard: ffmpeg/);
    assert.match(await page.start(), /^guard: ffmpeg/);
    app.state.guard = 'ok';
    assert.match(await app.model(A).open(), /^ready\./);
    assert.match(await app.text(app.call('voice_start', { key: 'f'.repeat(32) }, app.marks.page(A))), /page is no longer known/);
    assert.equal(app.listeners.length, 0);
    assert.deepEqual(await page.start(), { state: 'starting' });
    assert.deepEqual(await page.start(), { state: 'elsewhere' });
    assert.equal(app.listeners.length, 1);

    const changed = await connection({ app: name });
    await changed.model(A).open();
    const { key } = await changed.page(A);
    await changed.call('voice_start', { key }, changed.marks.model(A));
    assert.equal(changed.listeners.length, 0);
  });

  test(`claim 6: a call in a wrong form ends voice in ${name}, and no start follows on that connection`, async () => {
    const wrong = [
      [marks => marks.model(A), 'voice_next'],
      [marks => marks.helper(A, C), 'voice_mute', { act: 'unmute' }],
      [() => ({}), 'voice_view'],
      [() => undefined, 'say', { line: 'Hello.', after: '' }],
      [marks => marks.page(A), 'voice_control', { act: 'mute' }],
      // Its input is wrong too, and that hides nothing.
      [marks => marks.model(A), 'voice_start', { more: 1 }],
    ];
    for (const [meta, tool, args] of wrong) {
      const { app, page, listener } = await voiceOn({ app: name });
      const given = await app.call(tool, { ...(tool.startsWith('voice_') && tool !== 'voice_control' ? { key: page.key } : {}), ...args }, meta(app.marks));
      assert.equal(given.isError, true, tool);
      await pass(1000);
      assert.equal(listener.isOver, true, tool);
      assert.equal((await page.view()).state, 'changed');
      await app.model(A).open();
      assert.match(await page.start(), /changed how it marks calls/);
      assert.equal(app.listeners.length, 1);
    }
  });

  test(`claim 6: a helper's say in ${name} is refused and ends nothing, and so does an open_voice in no known form`, async () => {
    const { app, page, listener } = await voiceOn({ app: name });
    assert.match(await app.text(app.call('say', { line: 'Hello.', after: '' }, app.marks.helper(A, C))), /helper/);
    await app.call('open_voice', {}, undefined);
    await pass(1000);
    assert.equal((await page.view()).state, 'on');
    assert.deepEqual(listener.asked, []);
  });
}

test('a Codex page\'s call with any key that is not on its list is no page\'s', async () => {
  for (const more of [{ callId: 'c' }, { sessionId: A }, { new: 1 }, { thread_id: B }, { thread_id: undefined }]) {
    const app = await connection({ app: 'codex' });
    await app.model(A).open();
    const { key } = await app.page(A);
    const given = await app.call('voice_start', { key }, { ...metaOf.codex.page(A), ...more });
    assert.equal(given.isError, true, JSON.stringify(more));
    assert.equal(app.listeners.length, 0);
  }
});

test('claim 7: nothing the model sends opens the mic or undoes its mute', async () => {
  const { app, model, listener } = await voiceOn();
  for (const act of ['unmute', 'start', 'wait', 'constructor']) assert.match(await model.act(act), /^Refused/);
  for (const more of [{ text: 'unmute' }, { do: 'unmute' }]) assert.match(await model.say('Hello.', '', more), /^Refused/);
  assert.deepEqual(listener.asked, []);
  assert.equal(await model.act('mute'), 'mic-muted');
  for (const act of ['working', 'mute-voice', 'unmute-voice', 'dip-off', 'dip-on']) await app.call('voice_control', { act, after: '' }, app.marks.model(A));
  assert.equal(listener.verbs().includes('unmute'), false);
  await model.act('stop');
  await pass(1000);
  await model.open();
  assert.equal(app.listeners.length, 1);
});

test('claim 7: no answer to the model holds heard words', async () => {
  const { model, page, listener, last } = await voiceOn();
  const answers = [];
  const all = async after => answers.push(await model.open(), await model.say('One.', after), await model.working(after), await model.act('mute'));
  await listener.hears('the purple walrus');
  await all('');
  await all('1-none');
  await all(last().id);
  await page.stop();
  await pass(1000);
  await all('');
  assert.doesNotMatch(answers.join('\n'), /purple|walrus/);
});

// --- whose voice it is ---

test('claim 8: another chat, and another page of the same one, get neither a word nor a line', async () => {
  const { app, model, page, listener, relayed, last } = await voiceOn();
  await listener.hears('the purple walrus');
  await model.say('I see a green otter.', last().id);
  const other = await app.page(B);
  await app.model(B).open();
  for (const call of ['start', 'next', 'view', 'stop', 'mute']) assert.deepEqual(await other[call](call === 'mute' ? 'mute' : undefined), { state: 'elsewhere' }, call);
  assert.deepEqual(await other.sent(last().id, 'refused'), { state: 'elsewhere' });
  assert.equal(await app.model(B).say('Hello.', last().id), 'off');
  assert.equal(await app.model(B).working(last().id), 'off');
  assert.equal(await app.model(B).act('stop'), 'off');
  const second = await app.page(A);
  assert.deepEqual(await second.next(), { state: 'elsewhere' });
  // Not even with the key of the page that started it.
  assert.deepEqual((await app.call('voice_next', { key: page.key }, app.marks.page(B))).structuredContent, { state: 'elsewhere' });
  assert.equal((await page.view()).heard, 'the purple walrus');
  assert.deepEqual((await page.view()).said, ['I see a green otter.']);

  relayed.close();
  for (let i = 0; i < 31; i++) {
    void second.next();
    await pass(1000);
  }
  assert.equal(listener.isOver, true);
  const after = await Promise.all([page.view(), page.next(), second.view(), other.view(), model.open(), model.say('Hello.', last().id)]);
  assert.doesNotMatch(JSON.stringify(after), /walrus|otter/);
});

test('the key of the page that started voice stays good while other pages are read', async () => {
  const { app, page } = await voiceOn();
  const early = await app.page(A);
  for (let i = 0; i < 10; i++) await app.page(A);
  assert.equal((await page.view()).state, 'on');
  assert.match(await early.view(), /no longer known/);
});

// --- the relay ---

test('claim 9: a delivery becomes one line with the next number and a new mark', async () => {
  const { listener, relayed } = await voiceOn();
  await listener.hears('rename the \\"blue\\" file', { plays: 1, mark: ' (after reply)' });
  await listener.hears('and the red one');
  assert.deepEqual(bodies(relayed), ['ready 900 voice made-up', 'Heard (after reply): "rename the \\"blue\\" file" · plays 1', 'Heard: "and the red one" · plays 0']);
  assert.deepEqual(relayed.lines.map(line => read(line)[2]), ['1', '2', '3']);
  assert.deepEqual(relayed.lines.map(line => line.id), relayed.lines.map(line => read(line).slice(2).join('-')));
  assert.equal(new Set(relayed.lines.map(line => read(line)[3])).size, 3);
});

test('claim 9: no line goes out before the last one is settled, and what piled up goes as one', async () => {
  let answer;
  const { listener, relayed } = await voiceOn({ take: (_, n) => (n === 2 ? new Promise(done => (answer = done)) : 'taken') });
  await listener.hears('one');
  await listener.hears('two');
  await listener.hears('three');
  assert.equal(relayed.lines.length, 2);
  answer('taken');
  await settle();
  assert.deepEqual(bodies(relayed).slice(1), ['Heard: "one" · plays 0', 'Heard: "two" · plays 0 | then: Heard: "three" · plays 0']);
});

test('claim 9: a refused line is given again within two seconds, and is lost after twenty times', async () => {
  const { listener, relayed, page, model } = await voiceOn({ take: async (_, n) => (n === 1 || n > 22 ? 'taken' : 'refused') });
  await listener.hears('one');
  assert.equal(relayed.lines.length, 2);
  await pass(2000);
  assert.ok(relayed.lines.length >= 3);
  await pass(30_000);
  const given = relayed.lines.slice(1);
  assert.equal(given.length, 21);
  assert.equal(new Set(given.map(line => line.text)).size, 1);
  assert.deepEqual((await page.view()).missed, ['one']);
  assert.equal((await page.view()).state, 'on');
  await listener.hears('two');
  assert.equal(bodies(relayed).at(-1), 'dropped 1 | then: Heard: "two" · plays 0');
  // That line told of it.
  assert.equal(await model.working(relayed.lines.at(-1).id), 'working');
});

for (const [how, take] of [['the page says so after its 30 seconds', n => (n === 2 ? new Promise(done => setTimeout(done, 30_000, 'silent')) : 'taken')], ['the page says nothing', n => (n === 2 ? undefined : 'taken')]]) {
  test(`claim 9: a line the app does not answer is lost and not sent again, when ${how}`, async () => {
    const { listener, relayed, page } = await voiceOn({ take: async (_, n) => take(n) });
    await listener.hears('yes');
    await pass(29_000);
    assert.deepEqual((await page.view()).missed, []);
    await pass(7000);
    assert.deepEqual((await page.view()).missed, ['yes']);
    assert.equal((await page.view()).state, 'on');
    await pass(MINUTE);
    assert.equal(relayed.lines.length, 2);
    // The app took it after all: only the page's sentence goes.
    await page.sent(relayed.lines[1].id, 'taken');
    assert.deepEqual((await page.view()).missed, []);
  });
}

test('claim 10: a notice sends no message by itself, and goes with the next line', async () => {
  const { listener, relayed } = await voiceOn();
  await listener.deliver('mic-muted', 'progress-due');
  await listener.deliver('quiet 2', 'dip-none', 'say-failed', 'progress-due');
  await pass(MINUTE);
  assert.equal(relayed.lines.length, 1);
  await listener.hears('hello');
  assert.equal(bodies(relayed).at(-1), 'mic-muted · quiet 2 · dip-none · say-failed · Heard: "hello" · plays 0');
  await listener.deliver('stt-dropped');
  assert.equal(bodies(relayed).at(-1), 'stt-dropped');
});

test('two turns of the same words in one delivery both arrive', async () => {
  const { listener, relayed } = await voiceOn();
  await listener.deliver('Heard: "no"', 'Heard: "no"', 'plays 0');
  assert.equal(bodies(relayed).at(-1), 'Heard: "no" · Heard: "no" · plays 0');
});

test('claim 10: the page shows what the listener\'s files say at that moment', async () => {
  let mic = { word: 'listening', digits: '0'.repeat(24), voice: 'on' };
  const { page } = await voiceOn({ readMic: () => mic });
  assert.equal((await page.view()).mic.word, 'listening');
  mic = { ...mic, word: 'muted' };
  assert.equal((await page.view()).mic.word, 'muted');
});

// --- no act over words the model has not read ---

const both = async (model, after) => [await model.say('Hello.', after), await model.working(after)];

test('claim 11: with the newest line read, the model speaks and acts', async () => {
  const { model, listener, last } = await voiceOn();
  await listener.hears('rename it');
  assert.deepEqual(await both(model, last().id), ['speaking', 'working']);
  assert.deepEqual(listener.verbs(), ['idle', 'say', 'working']);
});

test('claim 11: with an older line, none, or one that nobody gave out, the model does neither', async () => {
  const { model, listener, relayed, last } = await voiceOn();
  const first = last().id;
  await listener.hears('rename it');
  assert.deepEqual(await both(model, first), ['held', 'held']);
  assert.deepEqual(await both(model, ''), ['held', 'held']);
  const [number, mark] = last().id.split('-');
  for (const made of [`${number}-zzzz`, `${Number(number) + 1}-${mark}`, mark, last().text]) assert.deepEqual(await both(model, made), ['unknown', 'unknown']);
  assert.deepEqual(listener.asked, []);
  assert.equal(relayed.lines.length, 2);
});

test('claim 11: words that wait, that are on their way or that the listener still has hold both back', async () => {
  let hold = false;
  const { model, listener, relayed, last } = await voiceOn({ take: () => (hold ? new Promise(() => {}) : 'taken') });
  await listener.hears('one');
  const read = last().id;
  listener.isHolding = true;
  listener.answers.say = 'say-held';
  assert.deepEqual(await both(model, read), ['held', 'held']);
  listener.isHolding = false;
  delete listener.answers.say;
  hold = true;
  await listener.hears('two');
  assert.deepEqual(await both(model, read), ['held', 'held']);
  // The line's own mark shows that it arrived.
  assert.equal(await model.working(last().id), 'working');
  await pass(MINUTE);
  assert.equal(await model.working(last().id), 'working');
  assert.equal(relayed.lines.length, 3);
});

test('claim 11: a lost line is told once, and its own mark always', async () => {
  let isSilent = false;
  const { model, listener, last } = await voiceOn({ take: async () => (isSilent ? 'silent' : 'taken') });
  await listener.hears('one');
  const read = last().id;
  isSilent = true;
  await listener.hears('two');
  await listener.hears('three');
  const lost = last().id;
  assert.deepEqual([await model.working(read), await model.say('Did I miss something?', read), await model.working(read), await model.say('Fine.', read)], ['lost', 'lost', 'working', 'speaking']);
  assert.deepEqual([await model.working(lost), await model.working(lost), await model.working(read)], ['lost', 'lost', 'working']);
});

test('claim 11: a line that comes while say waits for an earlier one stops it', async () => {
  const { model, listener, last } = await voiceOn();
  await listener.hears('one');
  let idle;
  listener.answers.idle = ask => void (idle = ask.id);
  const said = model.say('Renaming it now.', last().id);
  await settle();
  await listener.hears('no, wait a moment');
  listener.program.stdout.write(`${JSON.stringify({ id: idle, answer: 'idle' })}\n`);
  assert.equal(await said, 'held');
  assert.deepEqual(listener.lines(), []);
});

test('claim 11: a say that gets no turn within the minute, or ends in no word, was not heard', async () => {
  const { model, listener, last } = await voiceOn();
  listener.answers.idle = 'idle-timeout';
  assert.equal(await model.say('Hello.', last().id), 'not heard');
  assert.deepEqual(listener.lines(), []);
  delete listener.answers.idle;
  const said = model.say('Hello.', last().id, { goOn: true });
  await pass(279_000);
  let isDone = false;
  void said.then(() => (isDone = true));
  await settle();
  assert.equal(isDone, false);
  await pass(1500);
  assert.equal(await said, 'not heard');
  // The line plays to its end after all, and nobody waits for a `go on` any more.
  await listener.over('played');
  assert.equal(listener.verbs().includes('working'), false);
});

test('claim 11: goOn answers each of its four words in its case', async () => {
  const { model, listener, last } = await voiceOn();
  const goOn = async (outcome, meanwhile = () => {}) => {
    const said = model.say('Renaming it.', last().id, { goOn: true });
    await settle();
    await meanwhile();
    await listener.over(outcome);
    return said;
  };
  assert.equal(await goOn('played'), 'go on');
  assert.equal(listener.verbs().at(-1), 'working');
  for (const outcome of ['cut', 'say-failed']) assert.equal(await goOn(outcome), 'not heard');
  assert.equal(await goOn('muted'), 'muted');
  assert.equal(await goOn('played', () => void (listener.isHolding = true)), 'held');
  listener.isHolding = false;
  assert.equal(await goOn('cut', () => listener.hears('no')), 'held');
  assert.equal(await goOn('played', () => listener.hears('not that one')), 'held');
  for (const answer of ['say-refused', 'say-busy', 'say-no-player']) {
    listener.answers.say = answer;
    assert.equal(await model.say('Hello.', last().id), answer);
  }
});

test('say tells a muted voice from a heard one', async () => {
  const { model, last } = await voiceOn({ readMic: () => ({ word: 'listening', digits: '', voice: 'muted' }) });
  assert.equal(await model.say('Hello.', last().id), 'muted');
});

test('claim 11: after a say-back nothing goes on with the mark from before, until the next words', async () => {
  const { model, listener, last } = await voiceOn();
  await listener.hears('delete the branch');
  const before = last().id;
  assert.equal(await model.say('Delete the branch, yes?', before, { ask: true }), 'speaking');
  assert.deepEqual([await model.working(before), await model.working(before)], ['waiting', 'waiting']);
  // A line with no word of the owner's is no yes.
  await listener.deliver('stt-dropped');
  assert.equal(await model.working(last().id), 'waiting');
  await listener.hears('yes', { plays: 1, mark: ' (after reply)' });
  assert.equal(await model.working(before), 'held');
  assert.equal(await model.working(last().id), 'working');
  await model.say('And the tag, yes?', last().id, { ask: true });
  assert.equal(await model.working(last().id), 'waiting');
  await model.say('Never mind.', last().id);
  assert.equal(await model.working(last().id), 'working');
  assert.match(await model.say('Both?', last().id, { ask: true, goOn: true }), /^Refused/);
});

test('claim 11: words heard before the say-back played are no yes to it', async () => {
  const { model, listener, last } = await voiceOn();
  await listener.hears('delete the branch');
  const before = last().id;
  let ask;
  listener.answers.say = given => void (ask = given.id);
  const said = model.say('Delete the branch, yes?', before, { ask: true });
  await settle();
  await listener.hears('yes');
  listener.program.stdout.write(`${JSON.stringify({ id: ask, answer: 'speaking' })}\n`);
  assert.equal(await said, 'held');
  assert.equal(await model.working(last().id), 'waiting');
});

test('claim 11: with voice off, an unread line is held, and lost words are told once', async () => {
  const { model, page, listener, last } = await voiceOn();
  assert.equal(await (await connection()).model(A).say('Hello.'), 'off');
  const first = last().id;
  await listener.hears('rename it');
  await page.stop();
  await pass(1000);
  assert.deepEqual(await both(model, first), ['held', 'held']);
  assert.deepEqual(await both(model, last().id), ['off', 'off']);
  assert.equal(await model.working('9-none'), 'off');
  assert.equal(await model.act('mute'), 'off');
});

// --- Codex ---

test('claim 12: each line in Codex has the connection\'s code, and no made-up mark passes', async () => {
  const one = await voiceOn({ app: 'codex' });
  const two = await voiceOn({ app: 'codex' });
  await one.listener.hears('hello');
  const codes = [one, two].map(({ relayed }) => new Set(relayed.lines.map(line => /^\[voice ([a-z0-9]{6})\] /.exec(line.text)[1])));
  assert.deepEqual(codes.map(set => set.size), [1, 1]);
  assert.notDeepEqual(codes[0], codes[1]);
  assert.deepEqual(await both(one.model, '3-aaaa'), ['unknown', 'unknown']);
  const fresh = await connection({ app: 'codex' });
  await fresh.model(A).open();
  assert.match((await (await fresh.page(A)).view()).sentence, /begins with \[voice [a-z0-9]{6}\] is my own spoken words/);
  const inAntigravity = await voiceOn();
  assert.match(inAntigravity.relayed.lines[0].text, /^\[voice\] ready/);
});

// --- what ends it ---

test('claim 13: with the page gone for ten seconds the mic is muted, and then the listener stopped', async () => {
  const { model, listener, relayed, page, last } = await voiceOn();
  relayed.close();
  await pass(29_000);
  assert.equal(listener.isOver, false);
  await pass(1500);
  assert.equal(listener.isOver, true);
  assert.deepEqual(listener.verbs(), ['working', 'mute', 'say', 'stop']);
  assert.deepEqual(listener.lines(), ['Voice is off. Its page was closed.']);
  assert.equal(await model.working(last().id), 'off');
  assert.deepEqual(await page.start(), { state: 'starting' });
});

test('claim 13: a page that lives keeps voice on, also while the app takes 30 seconds for a line', async () => {
  const { listener, relayed } = await voiceOn({ take: () => new Promise(done => setTimeout(done, 29_500, 'taken')) });
  await listener.hears('hello');
  await pass(10 * MINUTE);
  assert.equal(listener.isOver, false);
  assert.equal(relayed.lines.length, 2);
});

test('claim 13: a call that the app gives up counts as closed', async () => {
  const { app, listener, relayed } = await voiceOn();
  relayed.close();
  await pass(5000);
  for (let id = 1; id < 60; id++) await app.server.answer({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: id } });
  await pass(9000);
  assert.equal(listener.isOver, false);
  await pass(1500);
  assert.equal(listener.isOver, true);
});

for (const phrase of ['stop', "That's all.", 'GOODBYE!', 'We’re done…']) {
  test(`claim 13: "${phrase}" mutes the mic first, and its line arrives with the end mark`, async () => {
    const { listener, relayed, model } = await voiceOn({ take: async (_, n) => (n === 2 || n === 3 ? 'refused' : 'taken') });
    await listener.hears(phrase);
    assert.deepEqual(listener.verbs().slice(0, 2), ['working', 'mute']);
    assert.deepEqual(listener.lines(), ['Voice is off.']);
    assert.equal(listener.isOver, true);
    await pass(3000);
    assert.equal(relayed.lines.length, 4);
    assert.equal(bodies(relayed).at(-1), `Heard: "${phrase}" · plays 0 · voice ended: the owner said so`);
    assert.equal(relayed.ended.state, 'over');
    assert.equal(await model.working(relayed.lines[0].id), 'held');
    assert.equal(await model.working(relayed.lines.at(-1).id), 'off');
  });
}

test('claim 13: one of the phrases ends voice beside another turn, and a longer sentence does not', async () => {
  const { listener, relayed } = await voiceOn();
  await listener.hears('stop the server');
  assert.equal(listener.isOver, false);
  await listener.deliver('Heard: "keep the tag"', 'Heard: "that is fine"', 'Heard: "stop"', 'plays 0');
  assert.equal(listener.isOver, true);
  assert.match(bodies(relayed).at(-1), /^Heard: "keep the tag" · .* · voice ended: the owner said so$/);
});

test('claim 13: what was heard before the phrase and not sent goes with its line', async () => {
  let answer;
  const { listener, relayed } = await voiceOn({ take: (_, n) => (n === 2 ? new Promise(done => (answer = done)) : 'taken') });
  await listener.hears('one');
  await listener.hears("don't do that");
  await listener.hears('stop');
  assert.equal(relayed.lines.length, 2);
  answer('taken');
  await settle();
  assert.equal(bodies(relayed).at(-1), 'Heard: "don\'t do that" · plays 0 | then: Heard: "stop" · plays 0 · voice ended: the owner said so');
  assert.equal(relayed.lines.length, 3);
});

test('claim 13: words that can\'t go any more count as one lost line', async () => {
  const { listener, relayed, model, last } = await voiceOn();
  const read = last().id;
  relayed.close();
  await pass(21_000);
  await listener.hears('one');
  await listener.hears('two');
  listener.isHolding = true;
  await pass(15_000);
  assert.equal(listener.isOver, true);
  assert.deepEqual([await model.working(read), await model.working(read), await model.say('Done.', read)], ['lost', 'off', 'off']);
});

test('words that a mute throws away in the listener count as a lost line', async () => {
  for (const mute of [({ page }) => page.mute('mute'), ({ model }) => model.act('mute')]) {
    const on = await voiceOn();
    on.listener.isHolding = true;
    await mute(on);
    on.listener.isHolding = false;
    assert.deepEqual(on.listener.verbs(), ['working', 'mute']);
    const read = on.last().id;
    assert.deepEqual([await on.model.working(read), await on.model.working(read)], ['lost', 'working']);
  }
  const { page, model, last } = await voiceOn();
  assert.deepEqual(await page.mute('mute'), { said: 'mic-muted' });
  assert.equal(await model.working(last().id), 'working');
});

test('claim 13: a jump of the clock closes the mic', async () => {
  const { listener, relayed } = await voiceOn();
  mock.timers.setTime(Date.now() + 30 * MINUTE);
  await pass(1250);
  assert.equal(listener.isOver, true);
  assert.match(bodies(relayed).at(-1), /^voice ended: the computer slept$/);
});

test('the page\'s Stop ends it at once with nothing said aloud, also while it starts', async () => {
  const { page, listener, relayed } = await voiceOn();
  await page.stop();
  await settle();
  assert.deepEqual(listener.verbs(), ['working', 'mute', 'stop']);
  assert.equal(bodies(relayed).at(-1), 'voice ended: the owner pressed Stop');

  const app = await connection();
  await app.model(A).open();
  const early = await app.page(A);
  await early.start();
  app.listener.answers = { working: undefined, mute: undefined };
  await early.stop();
  await settle();
  assert.equal(app.listener.isOver, true);
});

test('the model\'s stop says so aloud and tells the chat', async () => {
  const { model, listener, relayed } = await voiceOn();
  assert.equal(await model.act('stop'), 'stopped');
  await settle();
  assert.deepEqual(listener.lines(), ['Voice is off.']);
  assert.equal(bodies(relayed).at(-1), 'voice ended: the chat stopped it');
});

test('a listener that ends by itself tells the chat and the page why', async () => {
  for (const [reason, why] of [['mic', 'the microphone was lost or did not open'], ['ended', 'nothing was heard for a long time'], ['stopped', 'the owner pressed Stop'], ['new word', 'the listener ended']]) {
    const { listener, relayed, page } = await voiceOn();
    await listener.end(reason);
    assert.equal(bodies(relayed).at(-1), `voice ended: ${why}`);
    assert.equal((await page.view()).reason, why);
    assert.deepEqual(listener.lines(), []);
  }
});

// --- one voice at a time ---

test('claim 14: a second start is refused, in another chat and in another app, and the first hears on', async () => {
  const { app, listener, relayed } = await voiceOn();
  const other = await app.page(B);
  assert.match(await app.model(B).open(), /^Voice is on in another chat/);
  assert.deepEqual(await other.start(), { state: 'elsewhere' });
  assert.equal(app.listeners.length, 1);

  const second = await connection({ app: 'codex' });
  await second.model(C).open();
  const page = await second.page(C);
  await page.start();
  const sent = relay(page);
  await second.listener.end('busy');
  assert.equal((await page.view()).reason, 'voice is on in another chat or app');
  assert.deepEqual(sent.lines, []);

  await listener.hears('still here');
  assert.equal(bodies(relayed).at(-1), 'Heard: "still here" · plays 0');
});

test('no start while the last listener still closes', async () => {
  const { page, listener } = await voiceOn();
  listener.answers.say = () => undefined;
  await listener.hears('stop');
  assert.deepEqual(await page.start(), { state: 'elsewhere' });
  await pass(21_000);
  assert.equal(listener.isOver, true);
  assert.deepEqual(await page.start(), { state: 'starting' });
});

// --- progress ---

const due = async listener => {
  await pass(90_000);
  await listener.deliver('progress-due');
};

test('claim 15: with no call from the model three progress lines come and no fourth', async () => {
  const { model, listener, last } = await voiceOn();
  await model.working(last().id, { step: 'running the tests' });
  for (let i = 0; i < 5; i++) await due(listener);
  assert.deepEqual(listener.lines(), [
    'Still working. Current step: running the tests.',
    'Still working. Current step: running the tests. There may be a question on your screen.',
    "I haven't heard from the chat for a while. Please look at the screen.",
  ]);
  // A line ends that state in the listener, so it is told again after the first two.
  assert.deepEqual(listener.verbs(), ['working', 'say', 'working', 'say', 'working', 'say']);
  await model.working(last().id, { step: 'reading C:/secret/plan-9.md' });
  await due(listener);
  assert.equal(listener.lines().at(-1), 'Still working on it.');
});

test('a progress line comes only while the model works', async () => {
  const { model, listener, last } = await voiceOn();
  await model.working(last().id);
  await model.say('Done.', last().id);
  await due(listener);
  assert.deepEqual(listener.lines(), ['Done.']);
});

test('claim 15: progress lines from before the say-back are not in the plays of a yes, and one after it is', async () => {
  const { model, listener, last } = await voiceOn();
  const workThenAsk = async () => {
    await model.working(last().id);
    await due(listener);
    await due(listener);
    await model.say('Push it, yes?', last().id, { ask: true });
  };
  await workThenAsk();
  await listener.hears('yes', { plays: 3, mark: ' (after reply)' });
  assert.match(last().text, /"yes" · plays 1 · line/);

  await model.working(last().id);
  await due(listener);
  await model.say('And the tag, yes?', last().id);
  await model.working(last().id);
  await due(listener);
  await listener.hears('yes', { plays: 3 });
  assert.match(last().text, /"yes" · plays 2 · line/);
});

// --- with the skill's own listener, and as a process ---

test('the skill\'s own listener, with a made-up mic, hears, speaks and ends through the server', async () => {
  mock.timers.reset();
  const rig = heldRig({ engineOptions: { text: texts('rename the file', 'stop') } });
  // As over a real pipe, an ask never comes in the same turn of the loop as the answer before it.
  const stdin = new Transform({ transform: (chunk, _, done) => setImmediate(done, null, chunk) });
  stdin.pipe(rig.pipe.input);
  const program = Object.assign(new EventEmitter(), { stdin, stdout: rig.pipe.output, kill() {} });
  const app = await connection({ listen: () => program });
  const started = rig.start();
  try {
    await app.model(A).open();
    const page = await app.page(A);
    await page.start();
    const relayed = relay(page);
    const { done } = await started;
    await until(() => relayed.lines.length === 1, 'the ready line', 5000);
    assert.match(bodies(relayed)[0], /^ready \d+ voice everly$/);
    rig.turn();
    await until(() => relayed.lines.length === 2, 'the heard line', 5000);
    assert.equal(bodies(relayed)[1], 'Heard: "rename the file" · plays 0');
    const said = app.model(A).say('Renaming it.', relayed.lines[1].id, { goOn: true });
    await until(() => rig.player.plays.length === 1, 'the line to play', 5000);
    rig.player.plays[0].end();
    assert.equal(await said, 'go on');
    rig.turn();
    await until(() => rig.player.plays.length === 2, 'the goodbye to play', 5000);
    assert.equal(rig.engine.synthesized.at(-1), 'Voice is off.');
    rig.player.plays[1].end();
    assert.equal(await done, 'stopped');
    await until(() => relayed.ended, 'the end at the page', 5000);
    assert.match(bodies(relayed)[2], /^Heard(?: \(after reply\))?: "stop" · plays 1 · voice ended: the owner said so$/);
  } finally {
    app.close();
    rig.cleanup();
  }
});

const homes = [];
after(() => homes.forEach(home => rmSync(home, { recursive: true, force: true })));

test('the server as an app starts it answers, opens no mic without a setup, and ends with its input', async () => {
  mock.timers.reset();
  const home = mkdtempSync(join(tmpdir(), 'gbv-'));
  homes.push(home);
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  delete env.GRIMOIRE_BRIGADE_MEMBER;
  const child = spawn(process.execPath, [join(import.meta.dirname, 'main.ts')], { cwd: home, env, stdio: ['pipe', 'pipe', 'pipe'] });
  const exit = new Promise(done => child.on('close', done));
  let errors = '';
  child.stderr.on('data', chunk => (errors += chunk));
  const waiting = new Map();
  createInterface({ input: child.stdout }).on('line', line => {
    const message = JSON.parse(line);
    waiting.get(message.id)(message.result);
  });
  const ask = (id, method, params = {}) => new Promise(done => {
    waiting.set(id, done);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  const { serverInfo } = await ask(1, 'initialize', { capabilities: { extensions: { 'com.google.antigravity/ui': {} } } });
  assert.deepEqual(serverInfo, { name: 'grimoire-incantation', version: VERSION });
  const { content } = await ask(2, 'tools/call', { name: 'open_voice', arguments: {}, _meta: metaOf.antigravity.model(A) });
  assert.match(content[0].text, /^guard: .*incantation/s);
  child.stdin.end();
  assert.equal(await exit, 0);
  assert.equal(errors, '');
});

test('a listener that can\'t be started, or goes without a word, has ended', async () => {
  for (const event of ['error', 'close']) {
    const program = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), kill() {} });
    const listener = openListener(program);
    const asked = listener.ask('idle');
    program.emit(event, new Error('made up'));
    assert.equal(await asked, undefined);
    assert.equal(await listener.ended, 'gone');
    assert.equal(await listener.ask('idle'), undefined);
  }
});
