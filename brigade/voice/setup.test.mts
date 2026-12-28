// Tests of the setup wizard's page tool, `voice_setup` (incantation C57, C62, C66 and C67), on the
// voice server, with setup.mjs replaced by a fake that records each run and answers as the real one does.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openSetup, LEVEL_IDLE_MS, LEVEL_WAIT_MS, LISTED_MS, SETUP_INPUTS } from './setup.ts';
import type { StartSetup } from './setup.ts';
import { OPENED, PAGE_TOOLS, REFUSED } from './tools.ts';
import { connection } from './stand-in.mts';
import { passing, until } from '../service/wait.mts';

/** An answer of the setup that is no refusal. */
type Answered = { data: any };

const A = '0a1b2c3d-0000-4000-8000-00000000000a';
const STAMP = '0123456789abcdef';
const MICS = { stamp: STAMP, mics: [{ index: 0, name: 'Desk Mic One' }, { index: 1, name: 'Headset Mic Two' }], kept: 1 };

/** setup.mjs as a fake: each act's answer, and every run it was asked for. */
function fakeSetup(answers: Record<string, any> = {}) {
  const runs: string[][] = [];
  const starts: any[] = [];
  const run = async (args: any) => {
    runs.push(args);
    const key = args.slice(0, 2).join(' ');
    const got = answers[key] ?? { code: 0, stdout: '{}\n' };
    return typeof got === 'function' ? got(args) : got;
  };
  const start: StartSetup = (args, line, ended) => {
    const it = { args, line, ended, written: '', stdinEnded: false, stopped: false };
    starts.push(it);
    return { stdin: { write: (text: string) => (it.written += text), end: () => (it.stdinEnded = true) }, stop: () => (it.stopped = true) } as unknown as ReturnType<StartSetup>;
  };
  return { runs, starts, run, start };
}

test('incantation C62: voice_setup is the page\'s alone, and no answer\'s text holds a mic\'s name', async () => {
  const fake = fakeSetup({ 'wizard devices': { code: 0, stdout: `${JSON.stringify(MICS)}\n` } });
  for (const app of ['antigravity', 'codex'] as const) {
    const it = await connection({ app, setupRun: fake.run, setupStart: fake.start });
    const page = await it.page(A);
    assert.deepEqual(await page.setup({ act: 'devices' }), MICS);
    const raw = await it.call('voice_setup', { key: page.key, act: 'devices' }, it.marks.page(A));
    assert.equal(raw.content[0].text, 'ok', 'the names are in the data alone');
    const byModel = await it.call('voice_setup', { key: page.key, act: 'devices' }, it.marks.model(A));
    assert.equal(byModel.content[0].text, REFUSED.page);
    assert.equal(await page.setup({ act: 'devices', mic: '0' }), REFUSED.input, 'an input the act does not take');
    assert.equal(await page.setup({ act: 'level', mic: 'x', stamp: STAMP }), REFUSED.input);
    assert.equal(await page.setup({ act: 'plan', hearing: 'whisper' }), REFUSED.input);
    for (const voice of ['-everly', 'the--thing', 'Everly', 'a'.repeat(33)]) assert.equal(await page.setup({ act: 'play', voice }), REFUSED.input, voice);
    await it.close();
  }
  assert.ok(fake.runs.every(args => args.every((a: any) => !a.includes('Desk'))), 'no name on a command line');
});

test('incantation C62: a refusal comes with setup.mjs\'s own next step', async () => {
  const fake = fakeSetup({
    'wizard state': { code: 0, stdout: '{"set":false,"hearing":"parakeet","runtime":false}\n' },
    'wizard hear': { code: 1, stdout: 'setup: the hearing model is not on this computer.\nNEXT: Wait for the download to finish, then try again.\n' },
    'wizard voices': { code: 1, stdout: '/home/' + 'someone/secret path\n' },
  });
  const setup = openSetup({ home: '/nowhere', isVoiceOn: () => false, run: fake.run, start: fake.start });
  assert.deepEqual(await setup.answer({ act: 'state' }), { data: { set: false, hearing: 'parakeet', runtime: false, installing: false } });
  assert.deepEqual(await setup.answer({ act: 'hear', mic: '0', stamp: STAMP, hearing: 'cohere' }), { refused: 'setup: the hearing model is not on this computer.\nNEXT: Wait for the download to finish, then try again.' });
  assert.deepEqual(await setup.answer({ act: 'voices' }), { refused: REFUSED.setupFailed }, 'words with no next step are not passed on');
  setup.close();
});

test('incantation C67: install starts one runtime install with the model named, and progress follows its own lines to the end', async () => {
  const fake = fakeSetup();
  const setup = openSetup({ home: '/nowhere', isVoiceOn: () => false, run: fake.run, start: fake.start });
  assert.deepEqual(await setup.answer({ act: 'progress' }), { data: { running: false } });
  assert.deepEqual(await setup.answer({ act: 'install', hearing: 'cohere' }), { data: { started: true } });
  assert.deepEqual(fake.starts.map(s => s.args), [['runtime', 'install', 'cohere']]);
  assert.deepEqual(await setup.answer({ act: 'install', hearing: 'parakeet' }), { refused: REFUSED.setupInstalling });
  const [run] = fake.starts;
  run.line('addon ok');
  run.line('fetched phonon model.bin');
  run.line('phonon ok');
  run.line('hearing failed onnx/encoder_model_q4.onnx_data');
  assert.deepEqual(await setup.answer({ act: 'progress' }), { data: { running: true, hearing: 'cohere', done: { addon: 'ok', phonon: 'ok', hearing: 'failed' } } });
  assert.equal(((await setup.answer({ act: 'state' })) as Answered).data.installing, true);
  run.ended(1);
  assert.deepEqual(await setup.answer({ act: 'progress' }), { data: { running: false, hearing: 'cohere', done: { addon: 'ok', phonon: 'ok', hearing: 'failed' }, ended: true, ok: false } });
  // Try again: a new install, which fetches only what is not ok.
  assert.deepEqual(await setup.answer({ act: 'install', hearing: 'cohere' }), { data: { started: true } });
  assert.equal(fake.starts.length, 2);
  setup.close();
  assert.ok(fake.starts[1].stopped, 'the server ending ends the install');
});

test('incantation C62: level keeps one capture of the mic named while the page asks, answers digits alone, and ends it when the page stops asking', async () => {
  const fake = fakeSetup();
  let clock = 0;
  const setup = openSetup({ home: '/nowhere', isVoiceOn: () => false, run: fake.run, start: fake.start, now: () => clock });
  const ask = () => setup.answer({ act: 'level', mic: '1', stamp: STAMP });
  assert.deepEqual(await ask(), { data: { digits: '0'.repeat(24), seq: 0, live: false } });
  fake.starts[0].line('{"digits":"000000000000000000000358"}');
  fake.starts[0].line('not a level');
  assert.deepEqual(await ask(), { data: { digits: '000000000000000000000358', seq: 1, live: true } });
  assert.equal(fake.starts.length, 1, 'one capture while the page asks');
  assert.deepEqual(fake.starts[0].args, ['wizard', 'level', '1', STAMP]);
  clock += LEVEL_IDLE_MS + 1;
  await until(() => fake.starts[0].stdinEnded && fake.starts[0].stopped, 'the capture ended when the page stopped asking');
  // Another mic ends the first capture at once.
  await ask();
  await setup.answer({ act: 'level', mic: '0', stamp: STAMP });
  assert.ok(fake.starts[1].stopped);
  assert.deepEqual(fake.starts[2].args, ['wizard', 'level', '0', STAMP]);
  // hear ends the level capture before it records.
  await setup.answer({ act: 'hear', mic: '0', stamp: STAMP, hearing: 'cohere' });
  assert.ok(fake.starts[2].stopped);
  assert.deepEqual(fake.runs.at(-1), ['wizard', 'hear', '0', STAMP, 'cohere']);
  setup.close();
});

test('incantation C62: while voice is on, level, hear and play are refused, and nothing opens the mic or the speaker', async () => {
  const fake = fakeSetup();
  const setup = openSetup({ home: '/nowhere', isVoiceOn: () => true, run: fake.run, start: fake.start });
  for (const args of [{ act: 'level', mic: '0', stamp: STAMP }, { act: 'hear', mic: '0', stamp: STAMP, hearing: 'cohere' }, { act: 'play', voice: 'everly' }]) {
    assert.deepEqual(await setup.answer(args), { refused: REFUSED.setupVoiceOn }, args.act);
  }
  assert.deepEqual([fake.runs, fake.starts], [[], []]);
  // The rest of setup reads on.
  assert.ok('data' in (await setup.answer({ act: 'voices' })));
  setup.close();
  // The voice server asks its own mic: voice on in another chat holds it too.
  const served = fakeSetup();
  for (const app of ['antigravity', 'codex'] as const) {
    const it = await connection({ app, readMic: () => ({ voice: 'on' }) as any, setupRun: served.run, setupStart: served.start });
    const page = await it.page(A);
    assert.equal(await page.setup({ act: 'level', mic: '0', stamp: STAMP }), REFUSED.setupVoiceOn, app);
    await it.close();
  }
  assert.deepEqual(served.starts, [], 'no capture started');
});

test('incantation C57: choose runs setup.mjs choose with the mic, the voice and the model', async () => {
  const fake = fakeSetup({ 'choose 1': { code: 0, stdout: 'setup: saved. Run /incantation in a session.\n' } });
  const setup = openSetup({ home: '/nowhere', isVoiceOn: () => false, run: fake.run, start: fake.start });
  assert.deepEqual(await setup.answer({ act: 'choose', mic: '1', stamp: STAMP, voice: 'everly', hearing: 'cohere' }), { data: { chosen: true } });
  assert.deepEqual(fake.runs, [['choose', '1', STAMP, 'everly', 'cohere']]);
  // GRIM-388: a voice id is its name in lower case, its words joined by hyphens.
  assert.deepEqual(await setup.answer({ act: 'choose', mic: '1', stamp: STAMP, voice: 'the-thing-under-the-stairs', hearing: 'cohere' }), { data: { chosen: true } });
  assert.deepEqual(fake.runs.at(-1), ['choose', '1', STAMP, 'the-thing-under-the-stairs', 'cohere']);
  setup.close();
});

test('incantation C64: open_voice with setup opens the page on the setup, until an open without it; held while voice is on', async () => {
  for (const app of ['antigravity', 'codex'] as const) {
    let mic: any = null;
    const it = await connection({ app, readMic: () => mic });
    const page = await it.page(A);
    const open = (inputs: object) => it.text(it.call('open_voice', inputs, it.marks.model(A)));
    assert.equal((await page.view()).setup, undefined, 'a page nobody asked setup of');
    assert.equal(await open({ setup: true }), OPENED.setup[app]);
    assert.equal((await page.view()).setup, true);
    it.state.guard = 'guard: no settings.';
    assert.equal(await open({ setup: true }), OPENED.setup[app], 'nothing set up is what install is for');
    assert.deepEqual([(await page.view()).state, (await page.view()).setup], ['guard', true]);
    it.state.guard = 'ok';
    await open({});
    assert.equal((await page.view()).setup, undefined, 'a plain open is a plain page');
    assert.equal(await open({ setup: 'yes' }), REFUSED.input);
    mic = { voice: 'on' };
    assert.equal(await open({ setup: true }), OPENED.setupHeld);
    await it.close();
  }
});

test('GRIM-386: level with after answers the moment the capture measures a newer digit, says when the mic is live, and waits no longer than its limit', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fake = fakeSetup();
  const setup = openSetup({ home: '/nowhere', isVoiceOn: () => false, run: fake.run, start: fake.start });
  const ask = (after: string) => setup.answer({ act: 'level', mic: '1', stamp: STAMP, after });
  // Before the first digit the mic is still opening: the ask waits, then says it is not live.
  let early;
  const first = ask('0').then(got => (early = got));
  await until(() => fake.starts.length === 1, 'the capture starts');
  await new Promise(done => setImmediate(done));
  t.mock.timers.tick(LEVEL_WAIT_MS - 1);
  await new Promise(done => setImmediate(done));
  assert.equal(early, undefined, 'it waits for a digit');
  t.mock.timers.tick(1);
  assert.deepEqual(await first, { data: { digits: '0'.repeat(24), seq: 0, live: false } });
  // An ask waiting for the next digit is answered by it at once.
  const waiting = ask('0');
  let answered;
  void waiting.then(got => (answered = got));
  await new Promise(done => setImmediate(done));
  assert.equal(answered, undefined, 'no newer digit yet');
  fake.starts[0].line('{"digits":"000000000000000000000004"}');
  assert.deepEqual(await waiting, { data: { digits: '000000000000000000000004', seq: 1, live: true } });
  // An ask behind the capture is answered without waiting.
  fake.starts[0].line('{"digits":"000000000000000000000045"}');
  assert.deepEqual(await ask('0'), { data: { digits: '000000000000000000000045', seq: 2, live: true } });
  assert.equal(fake.starts.length, 1, 'one capture for every ask');
  // The capture ending wakes the ask that waits.
  const last = ask('2');
  fake.starts[0].ended(0);
  assert.equal(((await last) as Answered).data.seq, 2);
  assert.deepEqual(await setup.answer({ act: 'level', mic: '1', stamp: STAMP, after: 'x' }), { refused: REFUSED.input });
  assert.deepEqual(await setup.answer({ act: 'devices', after: '1' }), { refused: REFUSED.input }, 'after belongs to level alone');
  setup.close();
});

test('GRIM-422: the page\'s voice_setup takes level\'s after, and its schema names every input setup.ts reads', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const props = Object.keys(PAGE_TOOLS.find(t => t.name === 'voice_setup')!.inputSchema.properties).filter(k => k !== 'key' && k !== 'act');
  assert.deepEqual(props.sort(), [...SETUP_INPUTS].sort());
  const fake = fakeSetup();
  const it = await connection({ app: 'codex', setupRun: fake.run, setupStart: fake.start });
  const page = await it.page(A);
  const got = await passing(t.mock, page.setup({ act: 'level', mic: '1', stamp: STAMP, after: '0' }), 'the level', 100);
  assert.deepEqual(got, { digits: '0'.repeat(24), seq: 0, live: false });
  await it.close();
});

test('GRIM-386: the mic list devices made goes to the next level capture on its stdin, never to the page, and only while it is fresh and its stamp matches', async () => {
  const LISTING = { row: 0, devices: [{ name: 'Desk Mic One', id: 'desk-one' }, { name: 'Headset Mic Two', id: 'headset-two' }] };
  const fake = fakeSetup({ 'wizard devices': { code: 0, stdout: `${JSON.stringify({ ...MICS, listing: LISTING })}\n` } });
  let clock = 0;
  const setup = openSetup({ home: '/nowhere', isVoiceOn: () => false, run: fake.run, start: fake.start, now: () => clock });
  assert.deepEqual(await setup.answer({ act: 'devices' }), { data: MICS }, 'the page gets no ids');
  await setup.answer({ act: 'level', mic: '1', stamp: STAMP });
  assert.deepEqual(fake.starts[0].args, ['wizard', 'level', '1', STAMP, 'listed']);
  assert.deepEqual(JSON.parse(fake.starts[0].written), LISTING, 'the list, on stdin');
  assert.ok(fake.starts[0].written.endsWith('\n') && !fake.starts[0].args.some((a: any) => a.includes('desk-one')), 'never on a command line');
  // Another stamp lists the mics again.
  await setup.answer({ act: 'level', mic: '1', stamp: 'fedcba9876543210' });
  assert.deepEqual([fake.starts[1].args, fake.starts[1].written], [['wizard', 'level', '1', 'fedcba9876543210'], '']);
  // So does a list past its time.
  clock += LISTED_MS;
  await setup.answer({ act: 'level', mic: '0', stamp: STAMP });
  assert.deepEqual([fake.starts[2].args, fake.starts[2].written], [['wizard', 'level', '0', STAMP], '']);
  setup.close();
});

test('incantation C66: play answers when the sound starts, with how long it plays, one Play at a time; a run that ends first gives its refusal', async () => {
  const fake = fakeSetup();
  const setup = openSetup({ home: '/nowhere', isVoiceOn: () => false, run: fake.run, start: fake.start });
  const first = setup.answer({ act: 'play', voice: 'everly' });
  assert.deepEqual(fake.starts.map(s => s.args), [['wizard', 'play', 'everly', 'held']]);
  assert.deepEqual(await setup.answer({ act: 'play', voice: 'zoey' }), { refused: REFUSED.setupPlaying }, 'one Play at a time');
  let answered = false;
  void first.then(() => (answered = true));
  await new Promise(setImmediate);
  assert.equal(answered, false, 'no answer while the voice loads');
  fake.starts[0].line('{"sounding":true,"ms":2400}');
  assert.deepEqual(await first, { data: { sounding: true, ms: 2400 } });
  assert.deepEqual(await setup.answer({ act: 'play', voice: 'zoey' }), { refused: REFUSED.setupPlaying }, 'still one while the line plays');
  fake.starts[0].line('{"played":true}');
  fake.starts[0].ended(0);
  const failed = setup.answer({ act: 'play', voice: 'zoey' });
  fake.starts[1].line('setup: that voice could not play.');
  fake.starts[1].line('NEXT: Wait for the download to finish, then press Play again.');
  fake.starts[1].ended(1);
  assert.deepEqual(await failed, { refused: 'setup: that voice could not play.\nNEXT: Wait for the download to finish, then press Play again.' });
  const third = setup.answer({ act: 'play', voice: 'zoey' });
  fake.starts[2].line('{"sounding":true,"ms":"long"}');
  assert.deepEqual(await third, { data: { sounding: true, ms: 0 } }, 'a length that is not a whole number of ms reads as none');
  setup.close();
  assert.equal(fake.starts[2].stopped, true, 'closing ends a Play under way');
});

test('incantation C66: stop ends the Play under way through its stdin, and stops the run if it has not ended a second later', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fake = fakeSetup();
  const setup = openSetup({ home: '/nowhere', isVoiceOn: () => false, run: fake.run, start: fake.start });
  assert.deepEqual(await setup.answer({ act: 'stop' }), { data: { stopped: false } }, 'nothing to stop');
  const first = setup.answer({ act: 'play', voice: 'everly' });
  fake.starts[0].line('{"sounding":true,"ms":9000}');
  await first;
  assert.deepEqual(await setup.answer({ act: 'stop' }), { data: { stopped: true } });
  assert.equal(fake.starts[0].stdinEnded, true, 'the run hears the Stop');
  assert.equal(fake.starts[0].stopped, false);
  t.mock.timers.tick(1_000);
  assert.equal(fake.starts[0].stopped, true, 'a run that did not end is stopped');
  fake.starts[0].ended(0);
  const next = setup.answer({ act: 'play', voice: 'zoey' });
  assert.equal(fake.starts.length, 2, 'a new Play may start once it ended');
  fake.starts[1].ended(1);
  await next;
  setup.close();
});

test('incantation C162: add, remove, pick and a language\'s Play run setup.mjs with words from fixed forms, one at a time and never while voice is on, and no host reaches the page', async () => {
  let isRemoved = false;
  const fake = fakeSetup({
    'runtime remove': () => (isRemoved ? { code: 0, stdout: 'french removed\n' } : { code: 1, stdout: 'setup: French could not be deleted.\nNEXT: Stop voice, then try again.\n' }),
    'wizard pick': { code: 0, stdout: '{"picked":true}\n' },
  });
  let isOn = true;
  const setup = openSetup({ home: '/nowhere', isVoiceOn: () => isOn, run: fake.run, start: fake.start });
  const add = { act: 'add', language: 'french' };
  const remove = { act: 'remove', language: 'french' };
  const speak = { act: 'play', language: 'french', voice: 'caro_davy' };
  for (const asked of [add, remove, speak]) assert.deepEqual(await setup.answer(asked), { refused: REFUSED.setupVoiceOn }, asked.act);
  isOn = false;
  for (const language of ['--stdin', '../french', 'French', 'a'.repeat(17), 7]) assert.deepEqual(await setup.answer({ ...add, language }), { refused: REFUSED.input }, String(language));
  assert.deepEqual([fake.runs, fake.starts], [[], []]);

  assert.deepEqual(await setup.answer(add), { data: { started: true } });
  for (const asked of [add, remove, speak, { act: 'install', hearing: 'cohere' }]) assert.deepEqual(await setup.answer(asked), { refused: REFUSED.setupAdding }, asked.act);
  const [run] = fake.starts;
  for (const line of ['french missing 435 MB', 'total download 435 MB', 'hosts huggingface.co pypi.org', 'fetched french model/tokenizer.json']) run.line(line);
  assert.deepEqual(await setup.answer({ act: 'progress' }), { data: { running: false, adding: { language: 'french', running: true } } });
  run.line('french failed not enough free disk space on the home drive');
  run.line('NEXT: Fix what the line above names.');
  run.ended(1);
  assert.deepEqual(await setup.answer({ act: 'progress' }), { data: { running: false, adding: { language: 'french', running: false, ok: false, why: 'not enough free disk space on the home drive' } } });

  assert.deepEqual(await setup.answer(remove), { refused: 'setup: French could not be deleted.\nNEXT: Stop voice, then try again.' });
  assert.deepEqual(await setup.answer({ act: 'pick', language: 'french', voice: 'caro_davy' }), { data: { picked: true } });
  // How an add ended is forgotten once the language is removed.
  isRemoved = true;
  assert.deepEqual(await setup.answer(remove), { data: { removed: true } });
  assert.deepEqual(await setup.answer({ act: 'progress' }), { data: { running: false } });
  const playing = setup.answer(speak);
  fake.starts[1].line('{"sounding":true,"ms":2400,"madeMs":800}');
  assert.deepEqual(await playing, { data: { sounding: true, ms: 2400, madeMs: 800 } });
  assert.deepEqual(await setup.answer(remove), { refused: REFUSED.setupPlaying }, 'its files are open');
  fake.starts[1].ended(0);
  await setup.answer(add);
  assert.deepEqual([fake.runs, fake.starts.map(s => s.args)], [
    [['runtime', 'remove', 'french'], ['wizard', 'pick', 'french', 'caro_davy'], ['runtime', 'remove', 'french']],
    [['runtime', 'add', 'french', 'held'], ['wizard', 'speak', 'french', 'caro_davy', 'held'], ['runtime', 'add', 'french', 'held']],
  ]);
  setup.close();
  assert.ok(fake.starts[2].stdinEnded && !fake.starts[2].stopped, 'the server ending ends the add, which cleans up by itself');
});
