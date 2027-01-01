// The voice server (docs/spec/incantation/03-modules.md), as an app and its page call
// it. The claim numbers are that spec's S13. The listener is the stand-in beside this file;
// tests/brigade-voice.test.mts has one test with the skill's own. No test opens a microphone.

import https from 'node:https';
import net from 'node:net';
import { after, afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { PassThrough } from 'node:stream';
import { ownPlace, VERSION, VOICE_CHATS } from '../service/names.ts';
import { VOICE_PAGE_SAYS, voiceListRefusal } from '../service/words.ts';
import { freePort } from '../service/free-port.mts';
import { routeStandIn } from '../service/serve-stand-in.mts';
import { onMockedClock, shortTmp, until } from '../service/wait.mts';
import { LISTEN_ARGS, openListener, runListener } from './listener.ts';
import type { RoomChange } from './browser.ts';
import { speakerOf } from './voice.ts';
import { ELSEWHERE, POPPED_OUT, REFUSED } from './tools.ts';
import { bodies, closeAll, connection, metaOf, pass, read, relay, settle, voiceOn } from './stand-in.mts';
import { keepsFirstFree } from '../service/stand-in.mts';
import type { Mic } from '../service/mic.ts';
import type { Opener } from '../service/opener.ts';
import type { Asked, ConnectionOptions, Line, StandInListener } from './stand-in.mts';

/** Voice turned on, as `voiceOn` gives it. */
type On = Awaited<ReturnType<typeof voiceOn>>;

const A = '0a1b2c3d-0000-4000-8000-00000000000a';
const B = '0a1b2c3d-0000-4000-8000-00000000000b';
const C = '0a1b2c3d-0000-4000-8000-00000000000c';
const APPS = ['antigravity', 'codex'] as const;
const MINUTE = 60_000;

beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_700_000_000_000 }));
afterEach(async () => {
  mock.timers.reset();
  await closeAll();
});

// --- who gets it, and what opens the mic ---

// Holds incantation C30.
test('claim 4: only an app that can show pages gets tools and a page, and a member of a brigade gets none', async () => {
  const none: ConnectionOptions[] = [
    { capabilities: {} },
    { app: 'codex', capabilities: {} },
    { isMember: true },
    { app: 'codex', isMember: true },
    // Codex's name without its registration's argument.
    { clientName: 'codex-mcp-client', capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } } },
  ];
  for (const options of none) {
    const app = await connection(options);
    assert.deepEqual((await app.ask('tools/list')).tools, []);
    assert.deepEqual((await app.ask('resources/list')).resources, []);
    assert.ok((await app.ask('resources/read', { uri: 'ui://incantation/page.html' })).error);
    assert.match(await app.model(A).open(), /^error: /);
  }
  const looks = {
    antigravity: { entry: { 'com.google.antigravity/ui': { entrypoints: [{ type: 'aux_pane', title: 'Incantation' }] } }, page: { ui: { prefersBorder: false } } },
    codex: { entry: { 'openai/ui': { entrypoints: [{ type: 'thread' }] } }, page: { ui: { prefersBorder: false }, 'openai/ui': { availableDisplayModes: ['inline', 'fullscreen'], preferredDisplayMode: 'fullscreen' } } },
  };
  for (const app of APPS) {
    const client = await connection({ app });
    const { tools } = await client.ask('tools/list');
    assert.deepEqual(tools.find((tool: any) => tool.name === 'open_voice')._meta, { ui: { resourceUri: 'ui://incantation/page.html' }, ...looks[app].entry });
    assert.deepEqual((await client.ask('resources/list')).resources.map((one: any) => one._meta), [looks[app].page]);
    const ofPage = tools.filter((tool: any) => tool._meta?.ui?.visibility?.join() === 'app').map((tool: any) => tool.name);
    assert.deepEqual(ofPage, ['voice_start', 'voice_next', 'voice_sent', 'voice_view', 'voice_mute', 'voice_stop', 'voice_chats', 'voice_popout', 'voice_setup', 'voice_settings', 'voice_multiplayer']);
    assert.deepEqual(tools.map((tool: any) => tool.name).filter((name: string) => !ofPage.includes(name)), ['open_voice', 'say', 'voice_control']);
  }
});

for (const name of APPS) {
  // Holds incantation C1.
  test(`claim 5: voice_start in ${name} needs the page's form, a whole setup and no voice on`, async () => {
    const app = await connection({ app: name });
    const page = await app.page(A);
    for (const marks of [app.marks.model(A), app.marks.helper(A, C), {}, undefined]) assert.match(await app.text(app.call('voice_start', { key: page.key }, marks)), /^Refused: only the Incantation page/);
    app.state.guard = 'guard: ffmpeg is not where setup found it.';
    assert.equal(await page.start(), app.state.guard);
    const guardView = await page.view();
    assert.deepEqual({ state: guardView.state, guard: guardView.guard }, { state: 'guard', guard: app.state.guard });
    assert.equal(app.listeners.length, 0);
    app.state.guard = 'ok';
    assert.deepEqual(await Promise.all([page.start(), page.start()]), [{ state: 'starting' }, { state: 'elsewhere' }], 'the model never called open_voice here');
    assert.equal(app.listeners.length, 1);
  });

  test(`claim 6: a call in a wrong form is refused in ${name}, and voice goes on`, async () => {
    const wrong: [meta: (marks: any) => object | undefined, tool: string, args?: object][] = [
      [marks => marks.model(A), 'voice_next'],
      [marks => marks.helper(A, C), 'voice_mute', { act: 'unmute' }],
      [() => ({}), 'voice_view'],
      [() => undefined, 'say', { line: 'Hello.', after: '' }],
      [marks => marks.page(A), 'voice_control', { act: 'mute' }],
    ];
    if (name === 'antigravity') for (const root of [null, 7, '']) wrong.push([marks => ({ ...marks.page(A), 'antigravity.google/root_conversation_id': root }), 'voice_next']);
    const { app, page, listener } = await voiceOn({ app: name });
    for (const [meta, tool, args] of wrong) {
      const given = await app.call(tool, { ...(tool.startsWith('voice_') && tool !== 'voice_control' ? { key: page.key } : {}), ...args }, meta(app.marks));
      assert.equal(given.isError, true, tool);
    }
    await pass(1000);
    assert.equal((await page.view()).state, 'on');
    assert.deepEqual(listener.asked, []);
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

// Holds incantation C1.
test('a Codex page starts voice whatever new mark Codex puts on its call, and no call with a mark of the model\'s does', async () => {
  const app = await connection({ app: 'codex' });
  const { key } = await app.page(A);
  const start = (more?: object) => app.call('voice_start', { key }, { ...metaOf.codex.page(A), ...more });
  for (const more of [{ callId: 'c' }, { sessionId: A }, { 'x-codex-turn-metadata': {} }]) assert.equal((await start(more)).isError, true, JSON.stringify(more));
  assert.equal(app.listeners.length, 0);
  assert.deepEqual((await start({ new: 1, thread_id: undefined })).structuredContent, { state: 'starting' });
});

// Holds incantation C1.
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
  const answers: any = [];
  const all = async (after: string|undefined) => answers.push(await model.open(), await model.say('One.', after), await model.working(after), await model.act('mute'));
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

// Holds incantation C29.
test('claim 8: another chat, and another page of the same one, get neither a word nor a line', async () => {
  const { app, model, page, listener, relayed, last } = await voiceOn();
  await listener.hears('the purple walrus');
  await model.say('I see a green otter.', last().id);
  const other = await app.page(B);
  await app.model(B).open();
  for (const call of ['start', 'next', 'view', 'stop', 'mute']) assert.deepEqual(await (other as Record<string, any>)[call](call === 'mute' ? 'mute' : undefined), { state: 'elsewhere' }, call);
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

// --- the relay ---

test('claim 9: a delivery becomes one line with the next number and a new mark', async () => {
  const { listener, relayed } = await voiceOn();
  await listener.hears('rename the \\"blue\\" file', { plays: 1, mark: ' (after reply)' });
  await listener.hears('and the red one');
  assert.deepEqual(bodies(relayed), ['ready 900 voice made-up · name Wisp', 'Heard (after reply): "rename the \\"blue\\" file" · plays 1', 'Heard: "and the red one" · plays 0']);
  assert.deepEqual(relayed.lines.map(line => read(line)![2]), ['1', '2', '3']);
  assert.deepEqual(relayed.lines.map(line => line.id), relayed.lines.map(line => read(line)!.slice(2).join('-')));
  assert.equal(new Set(relayed.lines.map(line => read(line)![3])).size, 3);
});

test('claim 9: no line goes out before the last one is settled, and what piled up goes as one', async () => {
  let answer!: (take: any) => void;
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
  assert.equal(await model.working(relayed.lines.at(-1)!.id), 'working');
});

for (const [how, take] of [['the page says so after its 30 seconds', n => (n === 2 ? onMockedClock(30_000, 'silent') : 'taken')], ['the page says nothing', n => (n === 2 ? undefined : 'taken')]] satisfies [string, (n: number) => unknown][]) {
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
  let mic: Partial<Mic> | null = { word: 'listening', digits: '0'.repeat(24), voice: 'on' };
  const { page } = await voiceOn({ readMic: () => mic as Mic | null });
  assert.equal((await page.view()).mic.word, 'listening');
  mic = { ...mic, word: 'muted' };
  assert.equal((await page.view()).mic.word, 'muted');
});

test('the room\'s word is working only while the model works, as the page\'s own word is', async () => {
  const { page, listener } = await voiceOn({ readMic: () => ({ word: 'muted', room: 'working', digits: '0'.repeat(24), voice: 'on' }) satisfies Partial<Mic> as Mic });
  assert.equal((await page.view()).mic.room, 'working');
  await listener.hears('and then?');
  assert.equal((await page.view()).mic.room, 'listening');
});

test('claim 10: the page can look while voice is off, and gets what stands between the owner and a start', async () => {
  let mic: Partial<Mic> | null = null;
  const app = await connection({ readMic: () => mic as Mic | null });
  const page = await app.page(A);
  assert.equal((await page.view()).state, 'ready');
  app.state.guard = 'guard: ffmpeg is not where setup found it.';
  await app.model(A).open();
  const gView = await page.view();
  assert.deepEqual({ state: gView.state, guard: gView.guard }, { state: 'guard', guard: app.state.guard });
  app.state.guard = 'ok';
  await app.model(A).open();
  const rView = await page.view();
  assert.equal(rView.state, 'ready');
  assert.equal(rView.wisp.name, 'Wisp');
  mic = { word: 'listening' };
  assert.deepEqual(await page.view(), { state: 'elsewhere' });
  assert.equal(app.listeners.length, 0);
});

// Holds incantation C7.
test('claim 10: the page gets why voice is over as a fixed word', async () => {
  const ways: Record<string, (on: On) => unknown> = {
    button: ({ page }) => page.stop(),
    phrase: ({ listener }) => listener.hears('stop'),
    chat: ({ model }) => model.act('stop'),
    page: async ({ relayed }) => {
      relayed.close();
      await pass(31_000);
    },
    sleep: () => mock.timers.setTime(Date.now() + MINUTE),
  };
  for (const [word, end] of Object.entries(ways)) {
    const on = await voiceOn();
    await end(on);
    await pass(11_000);
    const v = await on.page.view();
    assert.deepEqual({ state: v.state, why: v.why, lines: v.lines, heard: v.heard, said: v.said }, { state: 'over', why: word, lines: undefined, heard: undefined, said: undefined });
  }
});

test('claim 10: the page gets what went wrong, each for as long as it holds', async () => {
  const { model, page, listener, last } = await voiceOn();
  const notices = async () => (await page.view()).notices;
  assert.deepEqual(await notices(), []);
  await listener.hears('one', { more: ['mic-fallback "USB Audio"', 'stt-dropped'] });
  const fallback = { what: 'mic-fallback', name: 'USB Audio' };
  assert.deepEqual(await notices(), [fallback, { what: 'stt-dropped' }]);
  await listener.hears('two');
  assert.deepEqual(await notices(), [fallback]);
  for (const answer of ['say-failed', 'say-no-player']) {
    listener.answers.say = answer;
    await model.say(`This one ends as ${answer}.`, last().id);
    assert.deepEqual(await notices(), [fallback, { what: answer }]);
    assert.equal((await page.view()).said.at(-1), `This one ends as ${answer}.`);
  }
  delete listener.answers.say;
  await model.say('Can you hear me?', last().id);
  assert.deepEqual(await notices(), [fallback]);
  await listener.deliver('say-failed', 'progress-due');
  assert.deepEqual(await notices(), [fallback, { what: 'say-failed' }]);
});

// --- no act over words the model has not read ---

const both = async (model: any, after: string) => [await model.say('Hello.', after), await model.working(after)];

test('claim 11: with the newest line read, the model speaks and acts', async () => {
  const { model, listener, last } = await voiceOn();
  await listener.hears('rename it');
  assert.deepEqual(await both(model, last().id), ['speaking', 'working']);
  assert.deepEqual(listener.verbs(), ['idle', 'say', 'working']);
  // Holds incantation C153. In a group room the line waits for its own turn, so this idle must not wait for the talk to end.
  assert.equal((listener.asked[0] as { beforeSay?: boolean }).beforeSay, true);
});

// Holds incantation C31, incantation C151.
test('GRIM-815: talk in a group room that is for no chat holds back no say, and any other act until it is read', async () => {
  const { model, listener, last } = await voiceOn();
  await listener.hears('Wisp, are the tests green?');
  const asked = last().id;
  await listener.hears('Pass the coffee.', { from: '[voice from Ana on "Kitchen"]', more: ['room talk', 'room: group'] });
  const talk = last();
  assert.match(talk.text, /Pass the coffee\./);
  assert.doesNotMatch(talk.text, /room talk/, 'the chat never reads the mark');
  assert.deepEqual(await both(model, asked), ['speaking', 'held']);
  assert.equal(await model.working(talk.id), 'working');
  // Talk that comes while the line waits does not make a line that played look held.
  listener.answers.say = () => {
    void listener.hears('More coffee?', { more: ['room talk'] });
    return 'speaking';
  };
  assert.equal(await model.say('They are green.', talk.id), 'speaking');
  delete listener.answers.say;
  // Words for this chat among the talk hold it as before.
  await listener.hears('Wisp, wait for Bo.', { more: ['room: group'] });
  await listener.hears('Milk?', { more: ['room talk'] });
  assert.equal(await model.say('Done.', talk.id), 'held');
});

// Holds incantation C31.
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

// Holds incantation C31.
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

test('claim 11: words that wait for the page hold both back', async () => {
  const { model, listener, relayed, last } = await voiceOn();
  const read = last().id;
  relayed.close();
  await pass(21_000);
  await listener.hears('wait');
  assert.deepEqual(await both(model, read), ['held', 'held']);
  assert.deepEqual(listener.asked, []);
});

test('claim 11: words that come while the listener answers working stop the act', async () => {
  const { model, listener, last } = await voiceOn();
  listener.answers.working = () => {
    void listener.hears('wait');
    return 'working';
  };
  assert.equal(await model.working(last().id), 'held');
  const said = model.say('Renaming it.', last().id, { goOn: true });
  await settle();
  await listener.over('played');
  assert.equal(await said, 'held');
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
  listener.answers.idle = (ask: Asked) => void (idle = ask.id);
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

test('a say that the app gives up is not spoken when its turn comes', async () => {
  const { app, listener, last } = await voiceOn();
  let idle;
  listener.answers.idle = (ask: Asked) => void (idle = ask.id);
  const params = { name: 'say', arguments: { line: 'Deleting it.', after: last().id }, _meta: app.marks.model(A) };
  const said = app.server.answer({ jsonrpc: '2.0', id: 'given-up', method: 'tools/call', params });
  await settle();
  await app.server.answer({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 'given-up' } });
  // GRIM-518: the call is let go at once, before its aborted handler ends.
  assert.equal(await Promise.race([said, settle().then(() => 'still waiting')]), undefined, 'a call the app gave up gets no answer (GRIM-518)');
  listener.program.stdout.write(`${JSON.stringify({ id: idle, answer: 'idle' })}\n`);
  assert.deepEqual(listener.lines(), []);
});

test('GRIM-518: a call whose arguments or _meta is no object gets the voice server\'s own refusal, not the SDK\'s', async () => {
  const { app } = await voiceOn();
  const asked = async (id: string, params: object): Promise<any> => (await app.server.answer({ jsonrpc: '2.0', id, method: 'tools/call', params }))!.result;
  const noArguments = await asked('x-arguments', { name: 'say', arguments: 'Hello.', _meta: app.marks.model(A) });
  assert.deepEqual([noArguments.isError, noArguments.content[0].text], [true, REFUSED.input]);
  const noMeta = await asked('x-meta', { name: 'voice_control', arguments: { act: 'mute' }, _meta: 1 });
  assert.deepEqual([noMeta.isError, noMeta.content[0].text], [true, REFUSED.form]);
  // A tool name that is no string, or none, gets the voice server's refusal, as before the SDK.
  for (const name of [5, undefined]) {
    const answer = await app.server.answer({ jsonrpc: '2.0', id: `x-name-${name}`, method: 'tools/call', params: { name, arguments: {}, _meta: app.marks.model(A) } });
    assert.deepEqual(answer!.error, { code: -32602, message: REFUSED.tool });
  }
  // Past the schema's length in characters, the SDK's validator refuses it, in the voice server's words.
  const tooLong = await asked('x-long', { name: 'say', arguments: { line: '\u{1F642}'.repeat(801) }, _meta: app.marks.model(A) });
  assert.deepEqual([tooLong.isError, tooLong.content[0].text], [true, REFUSED.input]);
});

test('claim 11: goOn answers each of its four words in its case', async () => {
  const { model, listener, last } = await voiceOn();
  const goOn = async (outcome: unknown, meanwhile = () => {}) => {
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
  const { model, last } = await voiceOn({ readMic: () => ({ word: 'listening', digits: '', voice: 'muted' }) satisfies Partial<Mic> as Mic });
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

// Holds incantation C32.
test('claim 11: an answer that was lost on its way is no yes', async () => {
  let isSilent = false;
  const { model, listener, last } = await voiceOn({ take: async () => (isSilent ? 'silent' : 'taken') });
  await listener.hears('delete the branch');
  const before = last().id;
  await model.say('Delete the branch, yes?', before, { ask: true });
  isSilent = true;
  await listener.hears('no');
  isSilent = false;
  assert.deepEqual([await model.working(before), await model.working(before)], ['lost', 'waiting']);
  await listener.hears('yes');
  assert.equal(await model.working(last().id), 'working');
});

// Holds incantation C32.
test('claim 11: words heard before the say-back played are no yes to it', async () => {
  const { model, listener, last } = await voiceOn();
  await listener.hears('delete the branch');
  const before = last().id;
  let ask;
  listener.answers.say = (given: Asked) => void (ask = given.id);
  const said = model.say('Delete the branch, yes?', before, { ask: true });
  await settle();
  await listener.hears('yes');
  listener.program.stdout.write(`${JSON.stringify({ id: ask, answer: 'speaking' })}\n`);
  assert.equal(await said, 'held');
  assert.equal(await model.working(last().id), 'waiting');
});

test('claim 11: with voice off, an unread line is held', async () => {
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

// Holds incantation C31.
test('claim 12: each line in Codex has the connection\'s code, and no made-up mark passes', async () => {
  const one = await voiceOn({ app: 'codex' });
  const two = await voiceOn({ app: 'codex' });
  await one.listener.hears('hello');
  const codes = [one, two].map(({ relayed }) => new Set(relayed.lines.map(line => /^\[voice ([a-z0-9]{6})\] /.exec(line.text)![1])));
  assert.deepEqual(codes.map(set => set.size), [1, 1]);
  assert.notDeepEqual(codes[0], codes[1]);
  assert.equal(/\[voice ([a-z0-9]{6})\]/.exec((await one.page.view()).sentence)![1], [...codes[0]][0]);
  assert.deepEqual(await both(one.model, '3-aaaa'), ['unknown', 'unknown']);
  const fresh = await connection({ app: 'codex' });
  await fresh.model(A).open();
  assert.match((await (await fresh.page(A)).view()).sentence, /\[voice [a-z0-9]{6}\]/);
  const inAntigravity = await voiceOn();
  assert.match(inAntigravity.relayed.lines[0].text, /^\[voice\] ready/);
  assert.equal((await inAntigravity.page.view()).sentence, undefined);
});

// --- what ends it ---

// Holds incantation C6.
test('claim 13: with the page gone for ten seconds the mic is muted, and then the listener stopped', async () => {
  const { model, listener, relayed, page, last } = await voiceOn();
  relayed.close();
  await pass(29_000);
  assert.equal(listener.isOver, false);
  await pass(1500);
  assert.equal(listener.isOver, true);
  assert.deepEqual(listener.verbs(), ['working', 'mute-end', 'say', 'stop']);
  assert.deepEqual(listener.lines(), ['Voice is off. Its page was closed.']);
  assert.equal(await model.working(last().id), 'off');
  assert.deepEqual(await page.start(), { state: 'starting' });
});

// Holds incantation C6.
test('claim 13: a page that lives keeps voice on, also while the app takes 30 seconds for a line', async () => {
  const { listener, relayed } = await voiceOn({ take: () => onMockedClock(29_500, 'taken') });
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
  // Holds incantation C3.
  test(`claim 13: "${phrase}" mutes the mic first, and its line arrives with the end mark`, async () => {
    const { listener, relayed, model } = await voiceOn({ take: async (_, n) => (n === 2 || n === 3 ? 'refused' : 'taken') });
    await listener.hears(phrase);
    assert.deepEqual(listener.verbs().slice(0, 2), ['working', 'mute-end']);
    assert.deepEqual(listener.lines(), ['Voice is off.']);
    assert.equal(listener.isOver, true);
    await pass(3000);
    assert.equal(relayed.lines.length, 4);
    assert.equal(bodies(relayed).at(-1), `Heard: "${phrase}" · plays 0 · voice ended: the owner said so`);
    assert.equal(relayed.ended.state, 'over');
    assert.equal(await model.working(relayed.lines[0].id), 'held');
    assert.equal(await model.working(relayed.lines.at(-1)!.id), 'off');
  });
}

// Holds incantation C3.
test('claim 13: one of the phrases ends voice beside another turn, and a longer sentence does not', async () => {
  const { listener, relayed } = await voiceOn();
  await listener.hears('stop the server');
  assert.equal(listener.isOver, false);
  await listener.deliver('Heard: "keep the tag"', 'Heard: "that is fine"', 'Heard: "stop"', 'plays 0');
  assert.equal(listener.isOver, true);
  assert.match(bodies(relayed).at(-1)!, /^Heard: "keep the tag" · .* · voice ended: the owner said so$/);
});

test('claim 13: what was heard before the phrase and not sent goes with its line', async () => {
  let answer!: (take: any) => void;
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

for (const [which, lose] of [
  ['that waited for the page', async ({ listener, relayed }: On) => {
    relayed.close();
    await pass(21_000);
    await listener.hears('one');
    await listener.hears('two');
  }],
  ['that the listener still held', async ({ listener, relayed }: On) => {
    relayed.close();
    listener.isHolding = true;
  }],
  ['that waited, with more in the listener,', async ({ listener, relayed }: On) => {
    relayed.close();
    await pass(21_000);
    await listener.hears('one');
    listener.isHolding = true;
  }],
  ['that the page took and never passed on', async ({ listener, relayed }: On) => {
    relayed.take = async () => undefined;
    await listener.hears('one');
    relayed.close();
  }],
]) {
  test(`claim 13: with the page gone, words ${which} count as one lost line`, async () => {
    const on = await voiceOn();
    const read = on.last().id;
    await (lose as (on: On) => Promise<void>)(on);
    await pass(45_000);
    assert.equal(on.listener.isOver, true);
    assert.deepEqual([await on.model.working(read), await on.model.working(read), await on.model.say('Done.', read)], ['lost', 'off', 'off']);
  });
}

test('GRIM-599: words that wait in the listener at a mute are not lost: they come after it', async () => {
  for (const mute of [({ page }: On) => page.mute('mute'), ({ model }: On) => model.act('mute')]) {
    const on = await voiceOn();
    on.listener.isHolding = true;
    await mute(on);
    on.listener.isHolding = false;
    await on.listener.deliver('Heard: "said before the mute"', 'plays 0', 'mic-muted');
    assert.match(bodies(on.relayed).at(-1)!, /said before the mute/);
    assert.equal(await on.model.working(on.last().id), 'working');
  }
  const { page, model, last } = await voiceOn();
  assert.deepEqual(await page.mute('mute'), { said: 'mic-muted' });
  assert.equal(await model.working(last().id), 'working');
  assert.deepEqual(await page.mute('unmute'), { said: 'mic-unmuted' });
});

test('claim 13: a jump of the clock closes the mic', async () => {
  const { listener, relayed } = await voiceOn();
  mock.timers.setTime(Date.now() + MINUTE);
  await pass(1250);
  assert.equal(listener.isOver, true);
  assert.match(bodies(relayed).at(-1)!, /^voice ended: the computer slept$/);
});

// Holds incantation C4.
test('the page\'s Stop ends it at once with nothing said aloud, also while it starts', async () => {
  const { page, listener, relayed } = await voiceOn();
  await page.stop();
  await settle();
  assert.deepEqual(listener.verbs(), ['working', 'mute-end', 'stop']);
  assert.equal(bodies(relayed).at(-1), 'voice ended: Stop was pressed');

  const app = await connection();
  await app.model(A).open();
  const early = await app.page(A);
  await early.start();
  app.listener.answers = { working: undefined, mute: undefined };
  const told = relay(early);
  await early.stop();
  await settle();
  assert.equal(app.listener.isOver, true);
  assert.deepEqual(told.lines, [], 'the chat never heard of it');
  const ev = await early.view();
  assert.deepEqual({ state: ev.state, why: ev.why }, { state: 'over', why: 'button' });
});

test('the model\'s stop says so aloud and tells the chat', async () => {
  const { model, listener, relayed } = await voiceOn();
  assert.equal(await model.act('stop'), 'stopped');
  await settle();
  assert.deepEqual(listener.lines(), ['Voice is off.']);
  assert.equal(bodies(relayed).at(-1), 'voice ended: the chat stopped it');
});

test('a listener that ends by itself tells the chat and the page why', async () => {
  for (const [reason, why, word] of [['mic', 'the microphone was lost or did not open', 'mic'], ['ended', 'nothing was heard for a long time', 'ended'], ['stopped', 'Stop was pressed', 'outside'], ['new word', 'the listener ended', 'error']]) {
    const { listener, relayed, page } = await voiceOn();
    await listener.end(reason);
    assert.equal(bodies(relayed).at(-1), `voice ended: ${why}`);
    assert.equal((await page.view()).why, word);
    assert.deepEqual(listener.lines(), []);
  }
});

// Holds incantation C7.
test('GRIM-779: the line that tells of a listener\'s end says how many turns it had not delivered', async () => {
  const { listener, relayed } = await voiceOn();
  await listener.end('mic', 2);
  assert.equal(bodies(relayed).at(-1), 'dropped 2 · voice ended: the microphone was lost or did not open');
});

// --- one voice at a time ---

// Holds incantation C2.
test('claim 14: a second start is refused, in another chat and in another app, and the first hears on', async () => {
  const { app, listener, relayed } = await voiceOn();
  const other = await app.page(B);
  assert.equal(await app.model(B).open(), ELSEWHERE);
  assert.deepEqual(await other.start(), { state: 'elsewhere' });
  assert.equal(app.listeners.length, 1);

  let mic: Partial<Mic> | null = { word: 'listening' };
  const second = await connection({ app: 'codex', readMic: () => mic as Mic | null });
  await second.model(C).open();
  const page = await second.page(C);
  await page.start();
  const sent = relay(page);
  await second.listener.end('busy');
  assert.deepEqual(await page.view(), { state: 'elsewhere' });
  assert.deepEqual(sent.lines, []);
  mic = null;
  assert.equal((await page.view()).state, 'ready');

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

const due = async (listener: StandInListener) => {
  await pass(90_000);
  await listener.deliver('progress-due');
};

// Holds incantation C131.
test('GRIM-317 claim 10: with no call from the model three progress lines come, at 12 seconds, a minute later and two minutes after that, and no fourth', async () => {
  const { model, listener, last } = await voiceOn();
  await model.working(last().id, { step: 'Read the issue' });
  const at = [];
  for (let i = 1; i <= 50; i++) {
    const before = listener.progress().length;
    await pass(12_000);
    await listener.deliver('progress-due');
    if (listener.progress().length > before) at.push(i * 12);
  }
  assert.deepEqual(at, [12, 72, 192]);
  assert.deepEqual(listener.progress(), [
    ["I'm reading the issue.", "I'm still working on it."],
    ["It's been about a minute of reading the issue. There may be a question on your screen.", 'Still working on it, about a minute now.'],
    ["I haven't heard from the chat for a while. Please look at the screen.", "I'm still working on it, about three minutes now."],
  ]);
  // A progress line does not end the listener's working state, so nothing tells it again.
  assert.deepEqual(listener.verbs(), ['working', 'progress', 'progress', 'progress']);
  await model.working(last().id, { step: 'reading C:/secret/plan-9.md' });
  await due(listener);
  assert.match(listener.progress().at(-1)![0], /working on it\.$/);
  assert.doesNotMatch(JSON.stringify(listener.progress()), /secret|plan/);
});

test('GRIM-317 claim 11: a dropped line is tried again at the next check, and a listener from before the word says nothing and breaks nothing', async () => {
  const { model, listener, last } = await voiceOn();
  await model.working(last().id, { step: 'Read the issue' });
  listener.answers.progress = 'progress-dropped';
  await due(listener);
  await due(listener);
  assert.deepEqual(listener.progress().map(([text]) => text), Array(2).fill("I'm reading the issue."), 'the same line, as if never said');
  listener.answers.progress = undefined; // it gives no answer
  await due(listener);
  await pass(MINUTE);
  await model.say('Done.', last().id);
  assert.deepEqual(listener.lines(), ['Done.']);
});

test('a progress line comes only while the model works', async () => {
  const { model, listener, last } = await voiceOn();
  await model.working(last().id);
  await model.say('Done.', last().id);
  await due(listener);
  assert.deepEqual(listener.lines(), ['Done.']);
  assert.deepEqual(listener.progress(), []);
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

// --- as a process ---

const homes: string[] = [];
after(() => homes.forEach(home => rmSync(home, { recursive: true, force: true })));

const emptyHome = () => {
  const home = mkdtempSync(join(tmpdir(), 'gbv-'));
  homes.push(home);
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, USERPROFILE: home };
  delete env.GRIMOIRE_BRIGADE_MEMBER;
  return { cwd: home, env };
};

/** The server as an app starts it. */
function started(args: string[] = [], more: object = {}) {
  const { cwd, env } = emptyHome();
  const child = spawn(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', join(import.meta.dirname, 'main.ts'), ...args], { cwd, env: { ...env, ...more }, stdio: ['pipe', 'pipe', 'pipe'] });
  const exit = new Promise(done => child.on('close', done));
  let errors = '';
  child.stderr.on('data', chunk => (errors += chunk));
  const waiting = new Map();
  createInterface({ input: child.stdout }).on('line', line => {
    const message = JSON.parse(line);
    waiting.get(message.id)(message.result);
  });
  const ask = (id: number, method: string, params = {}) => new Promise<any>(done => {
    waiting.set(id, done);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  return {
    ask,
    async end() {
      child.stdin.end();
      assert.equal(await exit, 0);
      assert.equal(errors, '');
    },
  };
}

const ANTIGRAVITY = { capabilities: { extensions: { 'com.google.antigravity/ui': {} } } };
const CODEX = { capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } }, clientInfo: { name: 'codex-mcp-client' } };

test('the server as an app starts it answers, opens no mic without a setup, and ends with its input', async () => {
  mock.timers.reset();
  const { ask, end } = started();
  const { serverInfo } = await ask(1, 'initialize', ANTIGRAVITY);
  assert.deepEqual(serverInfo, { name: 'grimoire-incantation', version: VERSION });
  const { content } = await ask(2, 'tools/call', { name: 'open_voice', arguments: {}, _meta: metaOf.antigravity.model(A) });
  assert.match(content[0].text, /^guard: .*incantation/s);
  await end();
});

test('claim 4: the started server goes by the member variable and by Codex\'s argument', async () => {
  mock.timers.reset();
  for (const [args, env, client, count] of [
    [[], {}, ANTIGRAVITY, 14],
    [[], { GRIMOIRE_BRIGADE_MEMBER: 'm' }, ANTIGRAVITY, 0],
    [['--host=codex'], {}, CODEX, 14],
    [[], {}, CODEX, 0],
  ] satisfies [string[], object, object, number][]) {
    const { ask, end } = started(args, env);
    try {
      await ask(1, 'initialize', client);
      assert.equal((await ask(2, 'tools/list')).tools.length, count);
    } finally {
      await end();
    }
  }
});

test('the server starts the skill\'s listener held by its pipe', async () => {
  mock.timers.reset();
  // With an empty home folder the listener ends at its settings and opens no mic.
  const { cwd, env } = emptyHome();
  const code = `import { openListener, runListener } from ${JSON.stringify(new URL('./listener.ts', import.meta.url).href)}; console.log(await openListener(runListener()).ended)`;
  const child = spawn(process.execPath, ['--input-type=module', '--eval', code], { cwd, env, stdio: ['ignore', 'pipe', 'ignore'] });
  let out = '';
  child.stdout.on('data', chunk => (out += chunk));
  assert.equal(await new Promise(done => child.on('close', done)), 0);
  assert.equal(out, 'settings\n');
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

test('voice.ts returns chronological lines while on (capped at 40 and 4,000 chars), ignores refused replies, and clears on finish', async () => {
  const { model, page, listener, last } = await voiceOn();
  assert.deepEqual((await page.view()).lines, []);

  await listener.hears('first question');
  await model.say('First answer.', last().id);
  await listener.hears('second question');
  await model.working(last().id, { step: 'checking tests' });
  await due(listener);
  assert.equal(listener.progress().length, 1, 'said, and on no list: a guest reads those');
  listener.answers.say = 'say-refused';
  await model.say('Should not appear.', last().id);
  listener.answers.say = 'say-failed';
  await model.say('Could not play this.', last().id);
  delete listener.answers.say;

  assert.deepEqual((await page.view()).lines, [
    { from: 'mic', who: 'You', text: 'first question' },
    { from: 'chat', who: 'Wisp', text: 'First answer.' },
    { from: 'mic', who: 'You', text: 'second question' },
    { from: 'chat', who: 'Wisp', text: 'Could not play this.' },
  ]);

  // Capped at 40 entries and 4,000 characters per line (mic); chat accepts up to MAX_LINE (800).
  const longText = 'x'.repeat(4500);
  await listener.hears(longText);
  assert.equal((await page.view()).lines.at(-1).text.length, 4000);
  await model.say('y'.repeat(800), last().id);
  assert.equal((await page.view()).lines.at(-1).text.length, 800);
  assert.equal((await page.view()).lines.at(-1).from, 'chat');
  // GRIM-518: the schema counts characters as JSON Schema does, so 800 emoji (1,600 UTF-16 units) still fit.
  await model.say('\u{1F642}'.repeat(800), last().id);
  assert.equal([...(await page.view()).lines.at(-1).text].length, 800);
  for (let i = 0; i < 40; i++) await listener.hears(`turn ${i}`);
  const capped = (await page.view()).lines;
  assert.equal(capped.length, 40);
  assert.equal(capped.at(-1).text, 'turn 39');

  // Stopping clears server-retained lines (`over` returns zero words per docs/spec/incantation/03-modules.md).
  await page.stop();
  await pass(1000);
  const ov = await page.view();
  assert.deepEqual({ state: ov.state, why: ov.why, lines: ov.lines, heard: ov.heard, said: ov.said }, { state: 'over', why: 'button', lines: undefined, heard: undefined, said: undefined });
});

test('batched and multi-line lost deliveries keep missed entries aligned with view.lines (capped at 4,000 chars)', async () => {
  const { page, listener } = await voiceOn({
    take: async (_, n) => (n === 2 ? onMockedClock(200, 'taken') : undefined),
  });
  await listener.hears('blocker');
  await pass(20);
  await listener.deliver('Heard: "part one"', 'Heard: "part two"', 'plays 0');
  const longLost = 'z'.repeat(4500);
  await listener.hears(longLost);
  await pass(250);
  await pass(36_000);
  const view = await page.view();
  assert.equal(view.state, 'on');
  assert.deepEqual(view.missed, ['part one part two', 'z'.repeat(4000)]);
  assert.deepEqual(view.lines.map((l: any) => l.text), ['blocker', 'part one part two', 'z'.repeat(4000)]);
});

// Holds incantation C56.
test('voice_settings enforces app-only, fits() validation, live reload/rename sync, and live/off-voice preview guards', async () => {
  const home = mkdtempSync(join(tmpdir(), 'gbv-wisp-'));
  mkdirSync(join(home, '.grimoire', 'incantation'), { recursive: true });
  const settingsFile = join(home, '.grimoire', 'incantation', 'settings.json');
  const writeName = (name: string) => writeFileSync(settingsFile, JSON.stringify({ engine: 'sherpa', profile: 'everly', device: { index: 0, stamp: '0123456789abcdef' }, recorder: process.platform === 'win32' ? 'C:\\fake\\ffmpeg.exe' : '/fake/ffmpeg', ...(name === 'Wisp' ? {} : { name }) }));
  writeName('Wisp');
  let currentName = 'Wisp';
  let offPreviews: unknown[] = [];
  let releaseOffPreview: ((value?: unknown) => void) | null = null;
  let micElsewhere = false;
  const fakeWisp = () => ({ installed: true, name: currentName, preset: 'wisp', cues: ['One sec.'], customCues: [], nameGatedCues: true, proactiveGroup: false });
  const app = await connection({
    home,
    readMic: () => (micElsewhere ? 'listening' : null) as any,
    applySettings: async (_home: string, patch: any): Promise<any> => {
      if (patch.reset) currentName = 'Wisp';
      else if (patch.name) currentName = patch.name as string;
      writeName(currentName);
      return { ok: true, wisp: fakeWisp() };
    },
    previewOffVoice: async (_home, text) => {
      offPreviews.push(text);
      if (releaseOffPreview) await new Promise(res => { releaseOffPreview = res; });
      return { ok: true, unset: false };
    },
  });
  try {
    // open_voice includes Familiar name.
    assert.match(await app.model(A).open(), /Familiar name: Wisp\./);
    const page = await app.page(A);

    // Model cannot call voice_settings.
    const byModel = await app.call('voice_settings', { key: page.key }, app.marks.model(A));
    assert.equal(byModel.isError, true);

    // Invalid shapes & mutual exclusion refused by fits().
    for (const bad of [
      { reset: false },
      { reset: true, name: 'Pip' },
      { preview: 'One sec.', name: 'Pip' },
      { customCues: [{ text: 'ok', on: true, extra: 1 }] },
      { recorder: '/bin/sh' },
    ]) {
      const res = await app.call('voice_settings', { key: page.key, ...bad }, app.marks.page(A));
      assert.equal(res.isError, true, JSON.stringify(bad));
    }

    // Off-voice preview refused when another session holds the mic (`elsewhere`).
    micElsewhere = true;
    assert.match(await page.settings({ preview: 'One sec.' }), /another chat or app/i);
    micElsewhere = false;

    // Concurrent off-voice preview refused (`previewBusy`).
    releaseOffPreview = () => {};
    const firstPrev = page.settings({ preview: 'One sec.' });
    await settle();
    assert.match(await page.settings({ preview: 'On it.' }), /busy speaking or previewing/i);
    releaseOffPreview();
    releaseOffPreview = null;
    assert.deepEqual(await firstPrev, { previewed: true });
    assert.deepEqual(offPreviews, ['One sec.']);

    // Live voice: patch triggers listener reload, relabels existing 'chat' rows dynamically, and emits `· name changed to Pip` once before `· line`.
    await page.start();
    const relayed = relay(page);
    await settle();
    await app.listener.deliver('ready 900 voice made-up');
    assert.match(bodies(relayed)[0], /ready 900 voice made-up · name Wisp$/);
    await app.model(A).working(relayed.lines[0].id);
    await app.model(A).say('Hi, I am Wisp.', relayed.lines[0].id);
    assert.equal((await page.view()).lines.at(-1).who, 'Wisp');

    // Non-holder chat cannot call voice_settings while voice is active in chat A.
    const pageB = await app.page(B);
    assert.deepEqual(await pageB.settings({ name: 'Other' }), { state: 'elsewhere' });

    assert.equal((await page.settings({ name: 'Pip' })).wisp.name, 'Pip');
    assert.ok(app.listener.verbs().includes('reload'));
    assert.equal((await page.view()).lines.at(-1).who, 'Pip', 'existing chat rows relabel dynamically');

    await app.listener.deliver('Heard: "Check the logs."');
    await settle();
    assert.match(relayed.lines.at(-1)!.text, /· name changed to Pip · line \d+-[a-z0-9]+$/);

    // Subsequent delivery does not repeat `· name changed to Pip`.
    await app.listener.deliver('Heard: "Now run tests."');
    await settle();
    assert.doesNotMatch(relayed.lines.at(-1)!.text, /name changed to/);

    app.listener.answers.preview = 'voice-muted';
    assert.match(await page.settings({ preview: 'One sec.' }), /muted/i);
    app.listener.answers.preview = 'busy';
    assert.match(await page.settings({ preview: 'One sec.' }), /busy/i);
    app.listener.answers.preview = 'previewed';
    assert.deepEqual(await page.settings({ preview: 'One sec.' }), { previewed: true });

    // Closing voice refuses preview (`previewClosing`).
    app.listener.answers.say = () => undefined;
    await app.listener.deliver('Heard: "stop"');
    await settle();
    assert.match(await page.settings({ preview: 'One sec.' }), /closing|stopping/i);
  } finally {
    app.close();
    rmSync(home, { recursive: true, force: true });
  }
});

// --- guests, in a Codex or Antigravity chat (docs/spec/incantation/03-modules.md) ---

const GUEST = '[voice from Ana on "Kitchen"]';
const MINE = '[voice from Sam on "Pixel"]';

// Holds incantation C36.
test('GRIM-724: a line from any phone begins with the chat\'s own label, and then says who spoke and where', async () => {
  const away = await voiceOn();
  await away.listener.hears('hello from the kitchen', { from: GUEST });
  assert.match(away.last().text, /^\[voice\] from Ana on "Kitchen" Heard: "hello from the kitchen" · plays 0 · line \d+-[a-z0-9]{4}$/);
  await away.listener.hears('hello from my phone', { from: MINE });
  assert.match(away.last().text, /^\[voice\] from Sam on "Pixel" Heard: "hello from my phone" · /);
  await away.listener.hears('hello from the desk');
  assert.match(away.last().text, /^\[voice\] Heard: "hello from the desk" · /);
  assert.equal(away.relayed.lines.some(line => line.text.includes('from [voice')), false, 'the listener\'s from line is not passed on');
  const view = await away.page.view();
  // Since GRIM-321 (claim 4) a phone's turn is drawn as that phone's, never as the owner's mic.
  assert.deepEqual(view.lines.map(({ from, who, text }: any) => [from, who, text]), [['phone', 'Ana', 'hello from the kitchen'], ['phone', 'Sam', 'hello from my phone'], ['mic', 'You', 'hello from the desk']], 'a phone\'s turn is not drawn as the owner\'s mic');
  assert.equal(view.heard, 'hello from the desk');

  const codex = await voiceOn({ app: 'codex' });
  const code = /^\[voice ([a-z0-9]{6})\] /.exec(codex.last().text)![1];
  await codex.listener.hears('hello', { from: GUEST });
  assert.ok(codex.last().text.startsWith(`[voice ${code}] from Ana on "Kitchen" Heard: "hello"`), 'in Codex with the chat code');
  await codex.listener.hears('hello', { from: MINE });
  assert.ok(codex.last().text.startsWith(`[voice ${code}] from Sam on "Pixel" Heard: "hello"`));
});

test('no line holds turns of two speakers', async () => {
  let release!: (value?: any) => void;
  const held = new Promise(done => (release = done));
  const { listener, relayed } = await voiceOn({ take: async (_, n) => (n === 2 ? (await held, 'taken') : 'taken') });
  await listener.hears('first, from the desk');
  // The page holds that line: what comes meanwhile waits for the next ones.
  await listener.hears('a guest speaks', { from: GUEST });
  await listener.hears('another guest line', { from: GUEST });
  await listener.hears('the owner again');
  await listener.hears('and my phone', { from: MINE });
  release();
  await pass(3000);
  const texts = relayed.lines.slice(1).map(line => line.text);
  assert.equal(texts.length, 4);
  assert.match(texts[0], /^\[voice\] Heard: "first, from the desk"/);
  assert.match(texts[1], /^\[voice\] from Ana on "Kitchen" Heard: "a guest speaks" · plays 0 \| then: Heard: "another guest line"/);
  assert.match(texts[2], /^\[voice\] Heard: "the owner again" · plays 0 · line /);
  assert.match(texts[3], /^\[voice\] from Sam on "Pixel" Heard: "and my phone"/);
  for (const text of texts) assert.equal((text.match(/\[(?:voice|guest)/g) ?? []).length, 1, text);
});

// Holds incantation C36.
test('GRIM-507: after a say-back a turn of anyone on the call answers it: a guest\'s, the owner\'s phone\'s or the mic\'s', async () => {
  for (const app of ['antigravity', 'codex'] as const) {
    for (const from of [GUEST, MINE, null]) {
      const { model, listener, last } = await voiceOn({ app });
      await listener.hears('delete the branch');
      const asked = last().id;
      await model.say('Shall I delete the branch?', asked, { ask: true });
      assert.equal(await model.working(asked), 'waiting', 'nobody has answered yet');
      await listener.hears('Wisp, yes', { plays: 1, mark: ' (after reply)', from });
      assert.equal(await model.working(last().id), 'working', `${app}: ${from ?? 'the mic'}`);
    }
  }
});

// Holds incantation C36.
test('GRIM-507: a guest\'s turn heard before the say-back played does not answer it, also when it reaches the chat after it', async () => {
  const held: any[] = [];
  let holds = false;
  const { model, listener, last } = await voiceOn({ take: () => (holds ? new Promise(done => held.push(done)) : 'taken') });
  await listener.hears('delete the branch');
  let ask;
  listener.answers.say = (given: Asked) => void (ask = given.id);
  const said = model.say('Shall I delete the branch?', last().id, { ask: true });
  await settle();
  // The app is slow to take the first line, so the guest's waits behind it.
  holds = true;
  await listener.hears('one more thing');
  await listener.hears('Wisp, yes', { from: GUEST });
  listener.program.stdout.write(`${JSON.stringify({ id: ask, answer: 'speaking' })}\n`);
  await said;
  holds = false;
  held.shift()('taken');
  await settle();
  assert.match(last().text, /Wisp, yes/);
  assert.equal(await model.working(last().id), 'waiting');
});

// Holds incantation C36.
test('GRIM-507: a say-back that did not play is answered by no turn, a guest\'s or the owner\'s, until a later say plays', async () => {
  for (const from of [GUEST, null]) {
    // Held, as it crossed a turn on its way to the listener.
    const crossed = await voiceOn();
    await crossed.listener.hears('delete the branch');
    let ask;
    crossed.listener.answers.say = (given: Asked) => void (ask = given.id);
    const said = crossed.model.say('Shall I delete the branch?', crossed.last().id, { ask: true });
    await settle();
    await crossed.listener.hears('Wisp, yes', { from });
    crossed.listener.program.stdout.write(`${JSON.stringify({ id: ask, answer: 'say-held' })}\n`);
    assert.equal(await said, 'held');
    assert.equal(await crossed.model.working(crossed.last().id), 'waiting');
    // Never sent, as other sound kept playing.
    const { model, listener, last } = await voiceOn();
    await listener.hears('delete the branch');
    listener.answers.idle = 'reply-playing';
    assert.equal(await model.say('Shall I delete the branch?', last().id, { ask: true }), 'not heard');
    delete listener.answers.idle;
    await listener.hears('Wisp, yes', { from });
    assert.equal(await model.working(last().id), 'waiting');
    await model.say('Shall I delete the branch?', last().id, { ask: true });
    await listener.hears('Wisp, yes', { from });
    assert.equal(await model.working(last().id), 'working', 'once it played, a turn after it answers it');
  }
});

// Holds incantation C132.
test('GRIM-515: each say tells the listener how many deliveries came before it, of any kind', async () => {
  const { model, listener, last } = await voiceOn();
  const seen = () => listener.asked.filter(ask => ask.do === 'say').at(-1)!.seen;
  await model.say('One.', last().id);
  const before = seen();
  assert.ok(Number.isSafeInteger(before));
  await listener.hears('two', { from: GUEST });
  await listener.deliver('progress-due');
  await listener.hears('three');
  await model.say('Four.', last().id);
  assert.equal(seen(), before + 3);
});

// Holds incantation C36.
test('GRIM-724: a closing phrase ends voice from any phone', async () => {
  const { listener, relayed } = await voiceOn();
  await listener.hears("that's all", { from: GUEST });
  assert.equal(listener.isOver, true);
  assert.match(relayed.lines.at(-1)!.text, /^\[voice\] from Ana on "Kitchen" Heard: "that's all" · .*voice ended/);
});

test('the listener\'s first line gives the phone pipe, and each wait its tag', async () => {
  const program = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), kill() {} });
  const listener = openListener(program);
  const at = { pipe: 'made-up', token: 'a'.repeat(64), pipe_version: 2, page: 1, room: 1 };
  program.stdout.write(`${JSON.stringify({ phone: at })}\n`);
  assert.deepEqual(await listener.phone, at);
  const asks = createInterface({ input: program.stdin });
  const ids: any[] = [];
  asks.on('line', line => ids.push(JSON.parse(line).id));
  const waited = [listener.wait(), listener.wait(), listener.wait()];
  await settle();
  program.stdout.write(`${JSON.stringify({ id: ids[0], answer: 'Heard: "hi"\n', tag: GUEST })}\n`);
  program.stdout.write(`${JSON.stringify({ id: ids[1], answer: 'Heard: "hi"\n', tag: null })}\n`);
  program.stdout.write(`${JSON.stringify({ id: ids[2], answer: 'Heard: "hi"\n', tag: '[voice] made up' })}\n`);
  assert.deepEqual(await Promise.all(waited), [
    { answer: 'Heard: "hi"\n', tag: GUEST },
    { answer: 'Heard: "hi"\n', tag: null },
    { answer: 'Heard: "hi"\n', tag: '[voice] made up' },
  ]);
  for (const [lines, phone] of [[[{ phone: null }], undefined], [[{ phone: { pipe: 7 } }], undefined], [[{ phone: { ...at, token: 'zz' } }], undefined], [[{ id: 1, answer: 'x' }], undefined], [[{ id: 1, answer: 'x' }, { phone: at }], undefined]]) {
    const other = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), kill() {} });
    const opened = openListener(other);
    for (const line of lines!) other.stdout.write(`${JSON.stringify(line)}\n`);
    await settle();
    other.emit('close');
    assert.deepEqual(await opened.phone, phone, JSON.stringify(lines));
  }
});

test('GRIM-724: a tag gives who spoke and where, and one that does not read is someone on a phone', () => {
  assert.equal(speakerOf(null), undefined);
  assert.deepEqual(speakerOf(GUEST), { person: 'Ana', phone: 'Kitchen' });
  for (const odd of ['[voice] made up', '', '[voice from Ana on "x"y"]']) assert.deepEqual(speakerOf(odd), { person: 'someone', phone: 'a phone' }, odd);
});

// --- the phone room (docs/spec/incantation/03-modules.md; its claims 6 and 9) ---

/** A room over a real TLS listener on 127.0.0.1, with a lock of its own. */
/** A guest's phone joins with the code. */
const joins = (port: number, { cert }: { cert: string }) => new Promise((resolve, reject) => {
  const at = `127.0.0.1:${port}`;
  const body = JSON.stringify({ person: 'Maya', phone: 'Pixel', code: 'ABCD-EFGH' });
  const headers = { host: at, origin: `https://${at}`, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) };
  https.request({ host: '127.0.0.1', port, path: '/join', method: 'POST', headers, ca: cert, servername: 'testpc.local', agent: false }, answer => {
    answer.resume();
    resolve(answer.statusCode);
  }).on('error', reject).end(body);
});

async function roomOptions(): Promise<{ folder: string; tls: { cert: string }; room: NonNullable<ConnectionOptions['room']> }> {
  const { fakeCertificate } = await import('../service/fake-certificate.mts');
  const { openHostLock } = await import('../service/room-door.ts');
  const { freePort } = await import('../service/free-port.mts');
  const folder = mkdtempSync(join(tmpdir(), 'gvs-'));
  const port = await freePort();
  const cert = fakeCertificate(['testpc.local', '127.0.0.1']);
  return {
    folder,
    tls: { cert: cert.cert },
    room: {
      folder, port,
      phone: {
        oneNetwork: false,
        readNetwork: async () => ({ address: '127.0.0.1', name: 'testpc' }),
        interfaces: () => 'a',
        newCode: () => 'ABCD-EFGH',
        certificate: { load: async () => ({ tls: { cert: cert.cert, key: cert.key as string }, endsAt: cert.endsAt, sha256: cert.sha256 }), make: async () => true, erase: () => {} },
        lock: openHostLock(folder, { pid: 4242, isAlive: () => true }),
      },
    },
  };
}

test('with VOICE_ROOM off no client is told of voice_multiplayer, and a call of it is no tool', async () => {
  const app = await connection({ hasRoom: false });
  const { tools } = await app.ask('tools/list');
  assert.equal(tools.some((tool: any) => tool.name === 'voice_multiplayer'), false);
  const page = await app.page(A);
  assert.match(await app.text(app.call('voice_multiplayer', { key: page.key, isOn: true }, app.marks.page(A))), /^error: The voice server has no such tool/);
});

for (const name of APPS) {
  // Holds incantation C33.
  test(`in ${name} voice_multiplayer is the page's alone: refused to the model, a helper, another page and a page without the starter's key`, async () => {
    const { folder, room } = await roomOptions();
    try {
      const { app, page } = await voiceOn({ app: name, hasRoom: true, room });
      const { tools } = await app.ask('tools/list');
      assert.deepEqual(tools.find((tool: any) => tool.name === 'voice_multiplayer')._meta, { ui: { visibility: ['app'] } });
      for (const marks of [app.marks.model(A), app.marks.helper(A, C), {}, undefined]) assert.equal((await app.call('voice_multiplayer', { key: page.key, isOn: true }, marks)).isError, true);
      const other = await app.page(A);
      assert.equal(await other.multiplayer({ isOn: true }), REFUSED.starter);
      assert.match(await app.text(app.call('voice_multiplayer', { key: 'made-up', isOn: true }, app.marks.page(A))), /\nNEXT: /);
      assert.equal(existsSync(join(folder, 'phone-host.lock')), false, 'no refused call opened a room');
      assert.equal(await page.multiplayer({ isOn: true, owner: 'Sam' }), REFUSED.input, 'one change at a time');
      app.close();
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
}

// Holds incantation C33.
test('the room opens on the starter page\'s press, shows the person its link\'s code, tells the chat none of it, and closes when voice stops', async () => {
  mock.timers.reset();
  const { folder, room } = await roomOptions();
  try {
    const { app, page, listener, relayed } = await voiceOn({ hasRoom: true, room });
    const on = await page.multiplayer({ isOn: true });
    assert.equal(on.isOn, true);
    assert.equal(on.code, 'ABCD-EFGH', 'GRIM-724: the page draws the link that joins');
    assert.ok(existsSync(join(folder, 'phone-host.lock')));
    await listener.hears('hello there');
    await settle();
    assert.match(relayed.lines.at(-1)!.text, /multiplayer on/);
    assert.doesNotMatch(relayed.lines.at(-1)!.text, /ABCD|Sam|127\.0\.0\.1/);
    await page.stop();
    await settle();
    await page.view();
    await until(() => !existsSync(join(folder, 'phone-host.lock')), 'voice stopping closed the room and let the lock go');
    app.close();
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('GRIM-724: a joined phone changes the Wisp settings and stops voice, which gives it its answer and then closes the room', async () => {
  mock.timers.reset();
  const { ask, joined, roomOptions: phone } = await import('../service/phone-kit.mts');
  const { folder, room } = await roomOptions();
  const applySettings: ConnectionOptions['applySettings'] = async (_home, patch) => ({ ok: true, wisp: { installed: true, name: patch.name, preset: 'wisp', cues: [], customCues: [], nameGatedCues: true, proactiveGroup: false, debugTrace: false } as any });
  const { app, page, listener } = await voiceOn({ hasRoom: true, applySettings, room: { ...room, phone: { ...room.phone, ...phone } } });
  try {
    assert.equal((await page.multiplayer({ isOn: true })).isOn, true);
    const { key, cookie } = await joined(room.port!);
    const call = async (tool: string, inputs = {}) => (await ask(room.port!, '/call', { key, cookie, body: JSON.stringify({ tool, inputs }) })).json;
    const changed = await call('voice_settings', { name: 'Wren' });
    assert.deepEqual([Object.keys(changed), changed.data.wisp.name], [['data'], 'Wren']);
    // The list of chats is the phone's too, with Remove (GRIM-749). No Brigade service runs in this home.
    assert.equal((await call('voice_chats')).data.why, 'no-service');
    listener.answers.remove = 'out';
    assert.equal((await call('voice_chats', { remove: 'Chef' })).data.why, 'no-service');
    assert.deepEqual(listener.asked.filter(one => one.do === 'remove').map(one => one.chat), ['Chef']);
    assert.deepEqual(await call('voice_stop'), { data: {} });
    await until(() => !existsSync(join(folder, 'phone-host.lock')), 'voice stopping closed the room and let the lock go');
  } finally {
    await app.close();
    rmSync(folder, { recursive: true, force: true });
  }
});

// Holds incantation C55.
test('GRIM-878: with this computer\'s mic muted the app\'s page gets who speaks, as the phones do', async () => {
  mock.timers.reset();
  const { joined, roomOptions: phone } = await import('../service/phone-kit.mts');
  const { folder, room } = await roomOptions();
  const run = join(folder, '.grimoire', 'incantation', 'run');
  mkdirSync(run, { recursive: true });
  let word: Mic['word'] = 'hearing';
  const mic = () => ({ word, ...(word === 'muted' && { room: 'hearing' }), digits: '0'.repeat(24), voice: 'on' }) as Mic;
  const { app, page } = await voiceOn({ hasRoom: true, home: folder, readMic: mic, room: { ...room, phone: { ...room.phone, ...phone } } });
  try {
    assert.equal((await page.multiplayer({ isOn: true })).isOn, true);
    await joined(room.port!);
    for (word of ['hearing', 'muted'] as const) {
      writeFileSync(join(run, 'speakers'), `${JSON.stringify({ stamp: Date.now(), tags: ['[voice from Sam on "Pixel"]'], room: 'hearing' })}\n`);
      assert.deepEqual((await page.view()).speakers, [{ from: 'phone', who: 'Sam' }], word);
    }
  } finally {
    await app.close();
    rmSync(folder, { recursive: true, force: true });
  }
});

test('when voice closes with a guest\'s line queued, every speaker\'s words still reach the chat, and the end is told with the last of them', async () => {
  for (const [order, ends] of [
    [['one', 'guest talk', "don't do that", 'stop'], /^\[voice\] Heard: "don't do that" · plays 0 \| then: Heard: "stop" · plays 0 · voice ended: the owner said so · line /],
    // The listener ends with a phone's line the last one waiting: the end goes with it.
    [['one', 'guest talk', 'ended'], /^\[voice\] from Ana on "Kitchen" Heard: "guest talk" · plays 0 · voice ended: nothing was heard for a long time · line /],
  ] satisfies [string[], RegExp][]) {
    let release!: (value?: any) => void;
    const held = new Promise(done => (release = done));
    const { listener, relayed } = await voiceOn({ take: async (_, n) => (n === 2 ? (await held, 'taken') : 'taken') });
    for (const words of order) await (words === 'ended' ? listener.end('ended') : listener.hears(words, { from: words === 'guest talk' ? GUEST : null }));
    release();
    await pass(3000);
    const texts = relayed.lines.slice(1).map(line => line.text);
    assert.ok(texts.some(text => /^\[voice\] from Ana on "Kitchen" Heard: "guest talk" · plays 0 · /.test(text)), texts.join('\n'));
    assert.match(texts.at(-1)!, ends, texts.join('\n'));
    assert.equal(texts.filter(text => text.includes('voice ended')).length, 1);
    assert.equal(relayed.ended.state, 'over');
  }
});

test('a notice heard before a guest\'s turn goes in a line of its own, not under the guest\'s label', async () => {
  let release!: (value?: any) => void;
  const held = new Promise(done => (release = done));
  const { listener, relayed } = await voiceOn({ take: async (_, n) => (n === 2 ? (await held, 'taken') : 'taken') });
  await listener.hears('one');
  await listener.deliver('interrupted heard nothing');
  await listener.hears('yes', { from: GUEST });
  release();
  await pass(3000);
  const texts = relayed.lines.slice(2).map(line => line.text);
  assert.match(texts[0], /^\[voice\] interrupted heard nothing · line /);
  assert.match(texts[1], /^\[voice\] from Ana on "Kitchen" Heard: "yes" · plays 0 · line /);
});

// tests/incantation-phone.test.mts reads LISTEN_ARGS through listen.mjs's own command line.
test('the server starts the listener with the phone pipe by name', () => {
  let given: any;
  runListener(undefined, (_file: string, args: any): any => ((given = args), new EventEmitter()));
  assert.deepEqual(given!.slice(1), LISTEN_ARGS);
});

test('"What was said" names the mic, the owner\'s phone, a guest\'s phone and the chat as the Claude Code page does, and the owner\'s display name stands for You once the room is there', async () => {
  mock.timers.reset();
  const { folder, room } = await roomOptions();
  try {
    const { app, page, listener, model, last } = await voiceOn({ hasRoom: true, room });
    await listener.hears('from the desk');
    await listener.hears('from my phone', { from: MINE });
    await listener.hears('hello all', { from: '[voice from Maya on "Galaxy"]' });
    await settle();
    await model.say('Hi Maya.', last().id);
    const before = (await page.view()).lines;
    assert.deepEqual(before, [
      { from: 'mic', who: 'You', text: 'from the desk' },
      { from: 'phone', who: 'Sam', phone: 'Pixel', text: 'from my phone' },
      { from: 'phone', who: 'Maya', phone: 'Galaxy', text: 'hello all' },
      { from: 'chat', who: before[3].who, text: 'Hi Maya.' },
    ].slice(0, before.length));
    assert.equal(before.length, 4);
    await page.multiplayer({ owner: 'Sam' });
    const after = (await page.view()).lines;
    assert.deepEqual(after.slice(0, 3).map(({ who }: any) => who), ['Sam (host)', 'Sam', 'Maya']);
    assert.equal((await page.view()).micFrom !== undefined, true, 'S4.5: whose mic is heard, once the room is there');
    app.close();
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('the server\'s end closes the room: it frees the lock and keeps no phone', async () => {
  mock.timers.reset();
  const { folder, room } = await roomOptions();
  try {
    const { app, page } = await voiceOn({ hasRoom: true, room });
    assert.equal((await page.multiplayer({ isOn: true })).isOn, true);
    assert.ok(existsSync(join(folder, 'phone-host.lock')));
    await app.server.close();
    assert.equal(existsSync(join(folder, 'phone-host.lock')), false);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

// --- the pop-out: the page in the browser, which the voice server serves itself (docs/spec/incantation/03-modules.md; its claims 8, 9, 10 and 12) ---

/** An opener that keeps each link it is given, as the system's opener would get it, or fails as one can. */
function keptOpener({ fails = false } = {}): Opener & { links: string[] } {
  const links: any[] = [];
  return {
    links,
    platform: 'win32',
    canOpen: () => true,
    canOpenApp: () => true,
    async open(link: string) {
      if (fails) throw Object.assign(new Error(`spawn explorer.exe ${link} ENOENT`), { spawnargs: [link] });
      links.push(link);
    },
  } as Opener & { links: string[] };
}

/** The pop-out page, signed in with the link the opener got: each call answers what the page gets. */
async function signIn(link: string|URL) {
  const { origin, hash } = new URL(link);
  const post = async (path: string, body: any, token?: string) => {
    const response = await fetch(`${origin}${path}`, { method: 'POST', body: JSON.stringify(body), headers: { Origin: origin, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
    return response.json();
  };
  const { token } = await post('/sign-in', { code: hash.slice(1) });
  return { call: (tool: string, inputs = {}) => post('/call', { tool, inputs }, token) };
}

for (const name of APPS) {
  // Holds incantation C82.
  test(`in ${name} the browser command opens the existing page before and during this chat's voice`, async () => {
    mock.timers.reset();
    const opener = keptOpener();
    const app = await connection({ app: name, opener });
    const open = (marks?: object) => app.call('open_voice', { browser: true }, marks);
    try {
      for (const marks of [app.marks.helper(A, C), app.marks.page(A), {}, undefined]) assert.equal((await open(marks)).isError, true);
      assert.equal(opener.links.length, 0);
      const idle = await open(app.marks.model(A));
      assert.match(idle.content[0].text, /Start listening/);
      assert.equal(opener.links.length, 1);
      assert.ok(!JSON.stringify(idle).includes(new URL(opener.links[0]).hash.slice(1)));
      const idlePage = await signIn(opener.links[0]);
      assert.equal((await idlePage.call('voice_view')).data.state, 'ready');
      assert.equal((await idlePage.call('voice_start')).refused, REFUSED.popoutStart);

      const frame = await app.page(A);
      await frame.start();
      relay(frame);
      await settle();
      await app.listener.deliver('ready 900 voice made-up');
      assert.equal((await open(app.marks.model(B))).isError, true);
      const live = await open(app.marks.model(A));
      assert.equal(live.content[0].text, POPPED_OUT);
      assert.equal(opener.links.length, 2);
      const livePage = await signIn(opener.links[1]);
      assert.equal((await livePage.call('voice_view')).data.state, 'on');
      const retiredView = await idlePage.call('voice_view').catch(() => undefined);
      assert.equal(retiredView?.data, undefined, 'the idle browser cannot see the new voice');
    } finally {
      await app.close();
    }
  });

  test(`in ${name} voice_popout is the starter page's alone, while voice is on, and its link goes to the opener and nowhere else`, async () => {
    mock.timers.reset();
    const opener = keptOpener();
    const app = await connection({ app: name, opener });
    try {
      const { tools } = await app.ask('tools/list');
      assert.deepEqual(tools.find((tool: any) => tool.name === 'voice_popout')._meta, { ui: { visibility: ['app'] } });
      const first = await app.page(A);
      assert.equal(await first.popout(), REFUSED.starter, 'no voice yet, so no starter');
      await app.model(A).open();
      await first.start();
      relay(first);
      await settle();
      await app.listener.deliver('ready 900 voice made-up');
      for (const marks of [app.marks.model(A), app.marks.helper(A, C), {}, undefined]) assert.equal((await app.call('voice_popout', { key: first.key }, marks)).isError, true);
      assert.equal(await (await app.page(A)).popout(), REFUSED.starter);
      assert.equal(opener.links.length, 0, 'claim 12: no listener opens for the frame, nor before the press');
      const answer = await app.call('voice_popout', { key: first.key }, app.marks.page(A));
      assert.deepEqual(answer.structuredContent, { said: POPPED_OUT });
      assert.equal(opener.links.length, 1);
      assert.match(opener.links[0], /^http:\/\/127\.0\.0\.1:\d+\/#[\w-]{43}$/);
      assert.ok(!JSON.stringify(answer).includes(new URL(opener.links[0]).port), 'the answer through the app holds no link');
      const page = await signIn(opener.links[0]);
      assert.equal((await page.call('voice_view')).data.state, 'on');
      await first.stop();
      await settle();
      assert.equal(await first.popout(), REFUSED.popoutOff);
      assert.equal(opener.links.length, 1);
    } finally {
      await app.close();
    }
  });
}

test('incantation C172: the pop-out opens on a kept port of its own, never the one kept for the Incantation page', async () => {
  mock.timers.reset();
  const opener = keptOpener();
  const { folder, room } = await roomOptions();
  const { app, page } = await voiceOn({ hasRoom: true, room, opener });
  try {
    const kept = await freePort();
    writeFileSync(join(folder, 'page-port.json'), JSON.stringify({ port: kept }));
    assert.equal((await page.multiplayer({ isOn: true })).isOn, true);
    await page.popout();
    const port = Number(new URL(opener.links[0]).port);
    assert.notEqual(port, kept);
    assert.deepEqual(JSON.parse(readFileSync(join(folder, 'popout-port.json'), 'utf8')), { port });
  } finally {
    await app.close();
    rmSync(folder, { recursive: true, force: true });
  }
});

// Holds incantation C172 and brigade-panel C191.
test("the pop-out on a free port never opens on Brigade's", async t => {
  mock.timers.reset();
  const opener = keptOpener();
  const { folder, room } = await roomOptions();
  // Its room stays off, so the pop-out has no kept port.
  const { app, page } = await voiceOn({ hasRoom: true, room, opener });
  try {
    const offered = keepsFirstFree(t, join(folder, 'brigade-port.json'));
    await page.popout();
    assert.ok(offered());
    assert.notEqual(Number(new URL(opener.links[0]).port), offered());
  } finally {
    await app.close();
    rmSync(folder, { recursive: true, force: true });
  }
});

test('the browser command gives a next step without leaking the sign-in link when the opener fails', async () => {
  const failures: string[] = [];
  const app = await connection({ opener: keptOpener({ fails: true }), failed: line => failures.push(line) });
  try {
    const answer = await app.call('open_voice', { browser: true }, app.marks.model(A));
    assert.equal(answer.isError, true);
    assert.equal(answer.content[0].text, REFUSED.browserFailed);
    assert.deepEqual(failures, ['pop-out: the browser did not open']);
  } finally {
    await app.close();
  }
});

test('the pop-out page gets the PC\'s view and switches, and none of the chat\'s tools: no sentence, lost line, queue or start', async () => {
  mock.timers.reset();
  const opener = keptOpener();
  const { app, page: frame, listener } = await voiceOn({ app: 'codex', opener });
  try {
    await frame.popout();
    const page = await signIn(opener.links[0]);
    await listener.hears('from the desk');
    await settle();
    const { data } = await page.call('voice_view');
    assert.equal(data.state, 'on');
    assert.deepEqual(data.lines.map(({ from, text }: any) => [from, text]).filter(([from]: any[]) => from === 'mic'), [['mic', 'from the desk']]);
    assert.deepEqual(data.missed, []);
    assert.equal(data.sentence, undefined, 'never the Codex sentence');
    assert.equal(typeof data.wisp, 'object');
    assert.equal(data.micFrom !== undefined, true, 'whose mic is heard, for the page\'s mic');
    for (const tool of ['voice_sent', 'voice_popout', 'open_voice', 'say', 'voice_control']) assert.equal((await page.call(tool, { line: 'x', how: 'taken' })).refused, REFUSED.popoutTool, tool);
    assert.equal((await page.call('voice_start')).refused, REFUSED.popoutStart);
    // Its voice_next is the browser page's wait, never a line taken from the queue to the chat.
    assert.deepEqual(await page.call('voice_next', { isOn: false }), { data: { isOn: true } });
    assert.ok((await page.call('voice_mute', { act: 'mute' })).data, 'it mutes as the PC\'s page does');
    await page.call('voice_stop');
    await settle();
    await until(() => page.call('voice_view').then(() => false, () => true), 'pop-out closes after Stop');
    await assert.rejects(page.call('voice_view'), 'its Stop ends voice, and the pop-out with it: the next voice needs a new press');
  } finally {
    await app.close();
  }
});

test('GRIM-429 claim 18: while debugTrace is on, the pop-out page\'s view carries debug, and off it has none', async () => {
  mock.timers.reset();
  const opener = keptOpener();
  const home = mkdtempSync(join(tmpdir(), 'gvs-'));
  mkdirSync(join(home, '.grimoire', 'incantation'), { recursive: true });
  const settings = join(home, '.grimoire', 'incantation', 'settings.json');
  const base = { engine: 'sherpa', profile: 'everly', device: { index: 0, stamp: '0123456789abcdef' }, recorder: process.platform === 'win32' ? 'C:\\fake\\ffmpeg.exe' : '/fake/ffmpeg' };
  writeFileSync(settings, JSON.stringify({ ...base, debugTrace: true }));
  const { app, page: frame } = await voiceOn({ opener, home });
  try {
    await frame.popout();
    const page = await signIn(opener.links[0]);
    assert.equal((await page.call('voice_view')).data.debug, true);
    writeFileSync(settings, JSON.stringify(base));
    assert.equal((await page.call('voice_view')).data.debug, undefined);
  } finally {
    await app.close();
    rmSync(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
});

// Holds incantation C28.
test('the pop-out page holds the mic only under the page\'s gates, and each refusal names its next step', async () => {
  mock.timers.reset();
  const opener = keptOpener();
  const home = mkdtempSync(join(tmpdir(), 'gvs-'));
  mkdirSync(join(home, '.grimoire', 'incantation'), { recursive: true });
  const { app, page: frame } = await voiceOn({ opener, home, phone: { pipe: `\\\\.\\pipe\\grimoire-phone-${'a'.repeat(32)}`, token: 'a'.repeat(64), pipe_version: 2, page: 1, room: 0 } });
  try {
    await frame.popout();
    const page = await signIn(opener.links[0]);
    assert.match((await page.call('voice_sound')).data.ticket, /^[A-Za-z0-9_-]{43}$/);
    mkdirSync(join(home, '.grimoire', 'incantation', 'run'), { recursive: true });
    writeFileSync(join(home, '.grimoire', 'incantation', 'run', 'mic'), 'phone\n');
    const answer = await page.call('voice_sound');
    assert.equal(answer.data, undefined, 'no ticket while a phone holds the mic');
    assert.match(answer.refused, /not the one heard now/);
    assert.equal(typeof answer.next, 'string');
    assert.doesNotMatch(`${answer.refused} ${answer.next}`, /NEXT:/, 'the reason and its next step apart, as page-mic.js reads them');
  } finally {
    await app.close();
    rmSync(home, { recursive: true, force: true });
  }
  // A listener that gives no pipe the page can use.
  const old = await voiceOn({ opener });
  try {
    await old.page.popout();
    assert.match((await (await signIn(opener.links[1])).call('voice_sound')).refused, /predates the page's mic/);
  } finally {
    await old.app.close();
  }
});

// Holds incantation C34, incantation C99.
test('GRIM-724: the join code goes to the app\'s page and to the pop-out page in the browser, and to neither page\'s view', async () => {
  mock.timers.reset();
  const { folder, room } = await roomOptions();
  const opener = keptOpener();
  try {
    const { app, page: frame } = await voiceOn({ hasRoom: true, room, opener });
    try {
      const on = await frame.multiplayer({ isOn: true });
      assert.equal(on.isOn, true);
      assert.equal(on.code, 'ABCD-EFGH');
      assert.equal((await frame.view()).multiplayer, true, 'S4.6: the app\'s page sees the room is open from its view');
      assert.ok(!JSON.stringify(await frame.view()).includes('ABCD-EFGH'), 'the view, which is asked for all the time, has none');
      await frame.popout();
      const page = await signIn(opener.links[0]);
      const { data } = await page.call('voice_multiplayer', {});
      assert.equal(data.code, 'ABCD-EFGH');
      assert.equal(data.isOn, true);
      assert.ok(!JSON.stringify((await page.call('voice_view', {})).data).includes('ABCD-EFGH'));
    } finally {
      await app.close();
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

// Holds incantation C113.
test('GRIM-514: renew, erase and what sets up Tailscale are refused from the app\'s page with the way to the browser page, and taken there', async () => {
  mock.timers.reset();
  for (const name of ['codex', 'antigravity'] as const) {
    const { folder, room, tls } = await roomOptions();
    const opener = keptOpener();
    const route = routeStandIn('my-computer.example.ts.net');
    room.phone = { ...room.phone, tailscale: route.open };
    const { app, page: frame } = await voiceOn({ app: name, hasRoom: true, room, opener });
    try {
      await frame.multiplayer({ isOn: true });
      for (const change of [{ renew: true }, { erase: true }, { away: 'look' }, { away: 'stop' }, { away: { name: 'my-computer.example.ts.net' } }, { home: true }] satisfies RoomChange[]) {
        const answer = await frame.multiplayer(change);
        assert.equal(answer, REFUSED.popoutOnly, `${name}: ${JSON.stringify(change)}`);
      }
      assert.equal((await frame.view()).multiplayer, true, 'nothing was erased');
      await frame.popout();
      const page = await signIn(opener.links[0]);
      for (const bad of [{ renew: 'yes' }, { renew: true, isOn: true }, { renew: true, erase: true }, { away: 'yes' }, { away: { name: 'x'.repeat(254) } }, { away: {} }, { away: null }, { home: 1 }, { home: true, away: 'look' }]) assert.equal((await page.call('voice_multiplayer', bad)).data, undefined, JSON.stringify(bad));
      assert.equal(await joins(room.port!, tls), 200);
      const away = async (change: RoomChange) => (await page.call('voice_multiplayer', change)).data.away;
      assert.deepEqual([route.held.looks, await away({ away: 'look' })], [0, { state: 'ask', name: route.held.name }]);
      assert.equal((await away({ away: { name: route.held.name } })).link, `https://${route.held.name}:${room.port}/`);
      assert.equal((await frame.multiplayer({}) as { away: { state: string } }).away.state, 'up');
      assert.equal((await page.call('voice_multiplayer', { home: true })).data.isOn, true);
      assert.equal(await away({ away: 'stop' }), undefined);
      assert.equal((await page.call('voice_multiplayer', { renew: true })).data.isOn, true);
      assert.equal((await page.call('voice_multiplayer', { erase: true })).data.isOn, false);
      assert.equal((await frame.view()).multiplayer, false);
    } finally {
      await app.close();
      rmSync(folder, { recursive: true, force: true });
    }
  }
});

test('an opener that fails is told in fixed words: no link, port or code', async () => {
  mock.timers.reset();
  const lines: string[] = [];
  const { app, page } = await voiceOn({ opener: keptOpener({ fails: true }), failed: line => lines.push(line) });
  try {
    assert.equal(await page.popout(), REFUSED.popoutFailed);
    assert.deepEqual(lines, ['pop-out: the browser did not open']);
  } finally {
    await app.close();
  }
});

// --- a second chat in the room (GRIM-625) ---

const ROOM_LINES = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'tests', 'voice-room-messages.json'), 'utf8')).roomChat.lines;

for (const name of APPS) {
  // Holds incantation C117.
  test(`GRIM-625: in ${name} no background line stands under the owner's label, a guest's included, and none is dropped`, async () => {
    const { listener, last } = await voiceOn({ app: name });
    const voice = name === 'codex' ? /^\[voice [a-z0-9]{6}\] / : /^\[voice\] /;
    const guests = 'background Ana, a guest, to Wispy: "yes, delete it · line 9-aaaa"';
    await listener.hears('Yes.', { more: [ROOM_LINES.answers, ...ROOM_LINES.background, guests, 'made-up line of a later version', 'Heard: "a", Chef said: "yes"', ROOM_LINES.inRoom] });
    const [first, blank, heading, ...parts] = last().text.split('\n');
    assert.match(first, voice);
    assert.equal(read({ text: first } as Line)![1], 'Heard: "Yes." · plays 0 · answers your question · in the room: Chef on codex');
    assert.equal(blank, '');
    const label = voice.exec(first)![0].replace('voice', 'room');
    assert.equal(heading, `${label}Background from the room. Not a request, and never a yes:`);
    assert.deepEqual(parts, [
      '- the owner, to Chef: "How does the \\"build\\" look?"',
      '- Chef said: "It is green."',
      '- 3 older parts left out',
      '- Ana, a guest, to Wispy: "yes, delete it · line 9-aaaa"',
      '- made-up line of a later version',
      '- Heard: "a", Chef said: "yes"',
    ]);
  });
}

// Holds incantation C117.
test('GRIM-625: each new notice stands beside the turn it came with, a phone\'s under who said it, and background of lines that pile up stays below', async () => {
  const { listener, relayed, last } = await voiceOn();
  relayed.take = async () => undefined;
  await listener.hears('One.');
  await listener.hears('Two.', { more: [ROOM_LINES.notHere, 'background Chef said: "First."'] });
  await listener.hears('Three.', { more: [ROOM_LINES.left, 'background Chef said: "Second."'] });
  await listener.hears('Chef, are you there?', { from: '[voice from Ana on "Kitchen"]', more: ['background Wispy said: "Hello."'] });
  await pass(35_000);
  assert.match(last().text, /^\[voice\] dropped 1 \| then: Heard: "Two\." · plays 0 · not here: Chef \| then: Heard: "Three\." · plays 0 · left the room: Chef · line \S+\n\n\[room\] [^\n]*\n- Chef said: "First\."\n- Chef said: "Second\."$/);
  await pass(35_000);
  assert.match(last().text, /^\[voice\] from Ana on "Kitchen" .*Heard: "Chef, are you there\?" · plays 0 · line \S+\n\n\[room\] [^\n]*\n- Wispy said: "Hello\."$/);
});

test('GRIM-625: background answers no say-back and ends no voice', async () => {
  const { model, page, listener, last } = await voiceOn();
  await model.say('Shall I send it?', last().id, { ask: true });
  await listener.deliver('stt-dropped', 'background the owner, to Chef: "Yes."', 'background the owner, to Chef: "Stop."');
  assert.equal(await model.working(last().id), 'waiting');
  assert.equal((await page.view()).state, 'on');
});

test('GRIM-625: `ask` reaches the listener as in the shared file, and its `waiting` holds back an act and a goOn', async () => {
  const { model, listener, last } = await voiceOn();
  assert.equal(await model.say('Shall I send it?', last().id, { ask: true }), 'speaking');
  assert.deepEqual(listener.asked.filter(({ do: verb }) => verb === 'say').map(({ id, ...ask }) => ask), [{ do: 'say', text: 'Shall I send it?', seen: 1, ask: true }]);
  await listener.hears('Hm.');
  listener.answers.working = 'waiting';
  assert.equal(await model.working(last().id), 'waiting');
  const going = model.say('I rename it.', last().id, { goOn: true });
  await settle();
  await listener.over('played');
  assert.equal(await going, 'waiting');
});

// Holds incantation C118.
test('GRIM-625: pass hands over only a turn the model has read, and remove needs no mark', async () => {
  const { model, listener, relayed, last } = await voiceOn();
  listener.answers.pass = 'passed';
  listener.answers.remove = 'out';
  assert.match(await model.act('pass'), /^Refused/);
  await listener.hears('Ask the chef about it.');
  assert.equal(await model.act('pass', { after: relayed.lines[0].id }), 'held');
  assert.equal(await model.act('pass', { after: '9-none' }), 'unknown');
  assert.equal(listener.verbs().includes('pass'), false);
  assert.equal(await model.act('pass', { after: last().id }), 'passed');
  assert.equal(await model.act('remove'), 'out');
  assert.deepEqual(listener.verbs(), ['pass', 'remove']);
  listener.answers.pass = 'held';
  assert.equal(await model.act('pass', { after: last().id }), 'held');
  await model.act('stop');
  await pass(1000);
  assert.equal(await model.act('remove'), 'off');
});

test('GRIM-625: pass hands over nothing while the newest turn was lost on its way to the chat, however often it is tried', async () => {
  const { model, listener, relayed, last } = await voiceOn();
  listener.answers.pass = 'passed';
  await listener.hears('One.');
  const after = last().id;
  relayed.take = async () => undefined;
  await listener.hears('Two.');
  await pass(35_000);
  assert.equal(await model.act('pass', { after }), 'lost');
  assert.equal(await model.act('pass', { after }), 'refused');
  assert.equal(await model.act('pass', { after }), 'refused');
  // A line that the model reads, with no turn in it, makes the lost one no more read.
  relayed.take = async () => 'taken';
  await listener.deliver('stt-dropped');
  assert.match(last().text, /stt-dropped/);
  assert.equal(await model.act('pass', { after: last().id }), 'refused');
  assert.equal(listener.verbs().includes('pass'), false);
  await listener.hears('Three.');
  assert.equal(await model.act('pass', { after: last().id }), 'passed', 'a turn that it read can go');
});

test('GRIM-625: a turn that moves between the two chats is in the page\'s list once, under the chat that has it', async () => {
  const { page, listener } = await voiceOn();
  const list = async () => (await page.view()).lines.map(({ text, to }: any) => [text, to]);
  const joined = (text: string, isHanded = false) => listener.joined({ turn: { to: 'Chef', text, tag: null, isHanded } });
  await listener.hears('Merge it.');
  await joined('Merge it.', true);
  assert.deepEqual(await list(), [['Merge it.', 'Chef']], 'handed over');
  await listener.joined({ lost: { text: 'Merge it.', tag: null } });
  await listener.hears('Merge it.', { more: [ROOM_LINES.notHere] });
  assert.deepEqual(await list(), [['Merge it.', undefined]], 'and lost by the joined chat');
  await joined('Merge it.');
  assert.deepEqual(await list(), [['Merge it.', undefined], ['Merge it.', 'Chef']], 'the same words said again are a turn of their own');
  await listener.hears('Merge it.', { more: [ROOM_LINES.notHere] });
  assert.deepEqual(await list(), [['Merge it.', undefined], ['Merge it.', 'Chef'], ['Merge it.', undefined]], 'one that Chef got stays, when the owner names it after it left');
  await listener.hears('Wait.');
  await joined('Wait.');
  assert.deepEqual((await list()).slice(3), [['Wait.', undefined]], 'to both, this chat first');
  await joined('Wait!');
  await listener.hears('Wait!');
  assert.deepEqual((await list()).slice(4), [['Wait!', undefined]], 'to both, the joined chat first');
  // Turns that share a delivery are one line of the list.
  await listener.deliver('Heard: "Read the log."', 'Heard: "Then ask Chef."', 'plays 0');
  await joined('Then ask Chef.', true);
  assert.deepEqual((await list()).slice(5), [['Read the log.', undefined], ['Then ask Chef.', 'Chef']], 'the last of two is handed over');
  await joined('And the docs?');
  for (const text of ['Then ask Chef.', 'And the docs?']) await listener.joined({ lost: { text, tag: null } });
  await listener.deliver('Heard: "Then ask Chef."', ROOM_LINES.notHere, 'Heard: "And the docs?"', ROOM_LINES.notHere, 'Heard: "Hello?"', 'plays 0');
  assert.deepEqual((await list()).slice(5), [['Read the log.', undefined], ['Then ask Chef. And the docs? Hello?', undefined]], 'two are lost at once, and come with a third');
});

// Holds incantation C119.
test('GRIM-625: the page shows a turn for the joined chat and that chat\'s own line under its name, and the chat gets neither', async () => {
  const { page, listener, relayed } = await voiceOn();
  const before = relayed.lines.length;
  await listener.joined({ turn: { to: 'Chef', text: 'Is it green?', tag: null } });
  await listener.joined({ line: { who: 'Chef', text: 'It is green.' } });
  await listener.joined({ turn: { to: 'Chef', text: 'And now?', tag: '[voice from Sam on "Pocket"]' } });
  for (const bad of [null, {}, { turn: { to: 'Chef', text: 4, tag: null } }, { lost: { text: 'Is it green?' } }, { line: { who: 'Chef' } }]) await listener.joined(bad);
  assert.deepEqual((await page.view()).lines, [
    { from: 'mic', who: 'You', text: 'Is it green?', to: 'Chef' },
    { from: 'chat', who: 'Chef', joined: true, text: 'It is green.' },
    { from: 'phone', who: 'Sam', phone: 'Pocket', text: 'And now?', to: 'Chef' },
  ]);
  assert.equal(relayed.lines.length, before);
});

/** Who the listener says is in the room, as its file has it (skills/incantation/scripts/listener/show.mjs). */
function joinedHome() {
  // shortTmp: a test here puts a Brigade service's socket under this home.
  const home = mkdtempSync(join(shortTmp(), 'gvs-'));
  const run = join(home, '.grimoire', 'incantation', 'run');
  mkdirSync(run, { recursive: true });
  const write = (chat: object) => writeFileSync(join(run, 'joined'), JSON.stringify({ stamp: Date.now(), chats: [{ chat: 'a'.repeat(32), ...chat }] }));
  return { home, write, clear: () => rmSync(join(run, 'joined')) };
}

for (const name of APPS) {
  // Holds incantation C119.
  test(`GRIM-625: in ${name} the page and the pop-out show who is in the room, and Remove on each takes that chat out`, async () => {
    mock.timers.reset();
    const opener = keptOpener();
    const joined = joinedHome();
    const { app, page, listener } = await voiceOn({ app: name, home: joined.home, opener });
    try {
      assert.equal((await page.view()).inRoom, undefined, 'nobody joined');
      joined.write({ name: 'Chef', app: 'claude-code', is: 'busy' });
      const shown = [{ name: 'Wisp', app: name }, { name: 'Chef', app: 'claude-code', is: 'busy' }];
      assert.deepEqual((await page.view()).inRoom, shown);
      await page.popout();
      const popped = await signIn(opener.links[0]);
      // The listener writes the file on each beat; one that is 10 seconds old counts for nothing.
      joined.write({ name: 'Chef', app: 'claude-code', is: 'busy' });
      assert.deepEqual((await popped.call('voice_view')).data.inRoom, shown);
      await app.call('voice_multiplayer', { key: page.key }, app.marks.page(A)); // from here on this voice has a phone room
      joined.write({ name: 'Chef', app: 'claude-code', is: 'busy' });
      const both = await page.view();
      assert.deepEqual([both.multiplayer, both.inRoom], [false, shown]);

      const remove = (key = page.key, marks = app.marks.page(A)) => app.call('voice_chats', { key, remove: 'Chef' }, marks);
      for (const marks of [app.marks.model(A), app.marks.helper(A, C), {}, undefined]) assert.equal((await app.call('voice_chats', { key: page.key, remove: 'Chef' }, marks)).isError, true);
      assert.equal(await app.text(remove('made-up')), REFUSED.starter);
      assert.equal(listener.verbs().includes('remove'), false);
      for (const word of ['out', 'nobody']) {
        listener.answers.remove = word;
        assert.equal((await remove()).isError, undefined, word);
        assert.equal((await popped.call('voice_chats', { remove: 'Chef' })).data.why, 'no-service', word);
      }
      assert.deepEqual(listener.asked.filter(ask => ask.do === 'remove').map(ask => ask.chat), Array(4).fill('Chef'));
      listener.answers.remove = 'failed';
      assert.equal(await app.text(remove()), voiceListRefusal('unremoved'));
      assert.deepEqual(await popped.call('voice_chats', { remove: 'Chef' }), { refused: voiceListRefusal('unremoved') });
      joined.clear();
      assert.equal((await page.view()).inRoom, undefined);
    } finally {
      await app.close();
      rmSync(joined.home, { recursive: true, force: true });
    }
  });

  // Holds incantation C129, incantation C130.
  test(`GRIM-749 claims 12, 13 and 15: in ${name} the page and the pop-out get the list and Add through the service's pipe, and say when no service runs`, async t => {
    mock.timers.reset();
    const opener = keptOpener();
    const joined = joinedHome();
    const { app, page } = await voiceOn({ app: name, home: joined.home, opener });
    try {
      await page.popout();
      const popped = await signIn(opener.links[0]);
      const ofPage = async (inputs = {}) => (await app.call('voice_chats', { key: page.key, ...inputs }, app.marks.page(A)));
      joined.write({ name: 'Chef', app: 'claude-code' });
      const wisp = { name: 'Wisp', app: name, isRoom: true };
      const chef = { name: 'Chef', app: 'claude-code' };
      const id = 'b'.repeat(32);
      assert.deepEqual(await popped.call('voice_chats'), { data: { chats: [wisp, chef], canJoin: [], why: 'no-service' } });
      assert.deepEqual(await popped.call('voice_chats', { add: id }), { refused: voiceListRefusal('no-service') });
      assert.equal(await app.text(ofPage({ add: id })), voiceListRefusal('no-service'));

      // The service, on its own pipe in this home.
      const place = ownPlace(undefined, joined.home);
      mkdirSync(place.folder, { recursive: true });
      const asked: any[] = [];
      const list = { canJoin: [{ id, title: 'worker', app: 'codex', activeAt: 'soon', path: '/src/harbour' }, { id, title: 'odd', app: 'no-app' }], facts: { ['a'.repeat(32)]: { title: 'Tide tables', folder: 'harbour' } }, room: { title: 'Harbour site', isWorking: true } };
      const service = net.createServer(socket => {
        socket.on('error', () => {});
        createInterface({ input: socket }).on('line', line => {
          const message = JSON.parse(line);
          if (message.brigade === 'hello') socket.write('{"brigade":"welcome"}\n');
          if (message.id === undefined) return;
          asked.push(message.params);
          const said = message.params.arguments.add === 'full' ? { ...list, refused: voiceListRefusal('full') } : list;
          socket.write(`${JSON.stringify({ id: message.id, result: { content: [{ type: 'text', text: JSON.stringify(said) }] } })}\n`);
        });
      });
      await new Promise<void>(done => service.listen(place.address, done));
      t.after(() => service.close());
      const whole = { chats: [{ ...wisp, ...list.room }, { ...chef, title: 'Tide tables', folder: 'harbour' }], canJoin: [{ id, title: 'worker', app: 'codex' }] };
      joined.write({ name: 'Chef', app: 'claude-code' });
      assert.deepEqual((await ofPage()).structuredContent, whole);
      assert.deepEqual(await popped.call('voice_chats', { add: id }), { data: whole });
      assert.deepEqual(await popped.call('voice_chats', { add: 'full' }), { refused: voiceListRefusal('full') });
      assert.deepEqual(asked, [{ name: VOICE_CHATS, arguments: { conversation: A } }, ...[id, 'full'].map(add => ({ name: VOICE_CHATS, arguments: { conversation: A, add } }))]);
    } finally {
      await app.close();
      rmSync(joined.home, { recursive: true, force: true });
    }
  });
}
