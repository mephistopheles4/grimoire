// Tests of the setup wizard's page (incantation C57 and C58): wizard.js, drawn with the page's own
// drawing helpers and a fake `voice_setup`, walked press by press as a person would.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { voicePage, browserVoicePage, phoneVoicePage } from './page.ts';
import { loadBrigadeDeps } from '../service/deps.ts';
import { REFUSED, VOICE_ROOM } from './tools.ts';

/** The folder of the pinned packages: the pages' QR code comes from there. */
const DEPS = (await loadBrigadeDeps()).dir;

const here = import.meta.dirname;
const source = readFileSync(join(here, 'wizard.js'), 'utf8');
// The installer's hosts, read as text: a test here imports nothing outside brigade/ (scripts/check.mjs, rule 6b).
const PINS = readFileSync(join(here, '..', '..', 'skills', 'incantation', 'scripts', 'runtime', 'pins.mjs'), 'utf8');
// setup.mjs's own refusal lines, which the page draws as they come.
const WIZARD_LINES = /export const WIZARD_LINES = \{[\s\S]*?\n\};/.exec(readFileSync(join(here, '..', '..', 'skills', 'incantation', 'scripts', 'wizard.mjs'), 'utf8'))![0];
const HOSTS = JSON.parse(/export const HOSTS = Object\.freeze\((\[[^\]]*\])\)/.exec(PINS)![1].replaceAll("'", '"'));
const { h } = new Function(`${readFileSync(join(here, '..', 'panel', 'draw.js'), 'utf8')}\nreturn drawing();`)();

const STAMP = '0123456789abcdef';
const PLAN = {
  ok: true, mb: 1035, minutes: 2, order: ['addon', 'detector', 'python', 'phonon', 'turn', 'hearing'],
  parts: [['addon', 9], ['hearing', 546], ['detector', 1], ['python', 190], ['turn', 9], ['phonon', 104]].map(([part, mb]) => ({ part, state: 'missing', mb })),
};

/** The wizard with a fake `voice_setup` that answers as `answers` say, and a hand-run clock. */
function wizard(answers: any) {
  const calls: any[] = [];
  const timers: any[] = [];
  const delays: number[] = [];
  const call = async (name: string, inputs: any) => {
    calls.push(inputs);
    const got = answers[inputs.act];
    return typeof got === 'function' ? got(inputs) : got ?? { data: {} };
  };
  const document = { hidden: false, addEventListener() {} };
  const make = new Function('document', 'setTimeout', 'clearTimeout', `${source}\nreturn createSetupWizard;`);
  const create = make(document, (fn: () => unknown, ms: number) => (timers.push(fn), delays.push(ms), timers.length), () => {});
  // What the page last drew: a step that waits on an answer shows it only once it redraws.
  let shown: any;
  const frames: any[] = [];
  const it = create({ h, call, render: () => (shown = it?.draw()), typed: '/incantation', startButton: () => h('button', { class: 'button main', key: 'main' }, 'Start listening'), nextFrame: (fn: (at: number) => void) => frames.push(fn), dropFrame: () => frames.splice(0) });
  const tick = async () => {
    for (const fn of timers.splice(0)) await fn();
    await settle();
  };
  const frame = async (at: number) => {
    for (const fn of frames.splice(0)) fn(at);
    await settle();
  };
  return { it, calls, delays, tick, frame, shown: () => textOf(shown) };
}
const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise(done => setImmediate(done));
};

/** All the words a drawing holds, and its nodes, as a person would see and press them. */
const textOf = (node: any): string => (typeof node === 'string' ? node : node ? node.kids.map(textOf).join(' ') : '');
function nodes(node: any, out: any[] = []): any[] {
  if (node && typeof node === 'object') {
    out.push(node);
    node.kids.forEach((kid: any) => nodes(kid, out));
  }
  return out;
}
const buttonOf = (tree: any, label: string) => nodes(tree).find(n => n.tag === 'button' && textOf(n).trim() === label);
const buttonsOf = (tree: any, label: string) => nodes(tree).filter(n => n.tag === 'button' && textOf(n).trim() === label);
async function press(w: any, label: string) {
  const b = buttonOf(w.it.draw(), label);
  assert.ok(b, `a button "${label}" in: ${textOf(w.it.draw())}`);
  assert.equal(b.props['aria-disabled'], undefined, `"${label}" can be pressed`);
  b.props.onclick({ detail: 1 });
  await settle();
}

/** The words that the owner's rules keep off every screen. */
function keepsTheRules(text: string) {
  for (const host of HOSTS) assert.ok(!text.includes(host), `no host: ${host}`);
  assert.doesNotMatch(text, /\bfor now\b|\byet\b|coming soon/i);
}

test('incantation C57 and incantation C58: a first setup walks Welcome, Hearing, Download, Mic, Voice and Done, with Cohere chosen and Install as the yes', async () => {
  let progress: { data: Record<string, unknown> } = { data: { running: false } };
  let state: { data: Record<string, unknown> } = { data: { set: false, hearing: 'parakeet', runtime: false, installing: false } };
  const w = wizard({
    state: () => state,
    plan: () => ({ data: PLAN }),
    install: () => ((progress = { data: { running: true, hearing: 'cohere', done: {} } }), { data: { started: true } }),
    progress: () => progress,
    devices: { data: { stamp: STAMP, mics: [{ index: 0, name: 'Desk Mic One' }, { index: 1, name: 'Headset Mic Two (USB)' }], kept: null } },
    level: { data: { digits: '000000000000000000000045' } },
    hear: { data: { text: 'Bonjour, ça marche.', lang: 'fr' } },
    voices: { data: { voices: [{ id: 'everly', name: 'Everly', lang: 'en' }], kept: null } },
    play: { data: { played: true } },
    choose: () => ((state = { data: { set: true, hearing: 'cohere', runtime: true, voice: 'everly', mic: 'Headset Mic Two (USB)', installing: false } }), { data: { chosen: true } }),
  });
  const seen: any[] = [];
  const drawn: any[] = [];
  const look = () => {
    const tree = w.it.draw();
    drawn.push(tree);
    const text = textOf(tree);
    seen.push(text);
    return text;
  };
  assert.equal(await w.it.check(), true, 'shown when nothing is set up');
  assert.match(look(), /Set up voice/);
  await press(w, 'Begin');
  assert.match(look(), /How should Wisp hear you\?/);
  const radios = nodes(w.it.draw()).filter(n => n.tag === 'input');
  assert.deepEqual(radios.map(r => r.props.checked), [true, false], 'Cohere, the first row, is chosen');
  assert.match(look(), /Cohere Transcribe 2\.0 nano/);
  await press(w, 'Continue');
  await settle();
  const download = look();
  assert.match(download, /Ready to download/);
  assert.match(download, /1,035 MB · about 2 minutes/);
  assert.match(download, /Pressing Install is your yes\. Nothing downloads before it\./);
  assert.deepEqual(w.calls.filter(c => c.act === 'install'), [], 'nothing downloads before the press');
  await press(w, 'Install');
  assert.deepEqual(w.calls.filter(c => c.act === 'install'), [{ act: 'install', hearing: 'cohere' }]);
  progress = { data: { running: true, hearing: 'cohere', done: { addon: 'ok', detector: 'ok', python: 'ok', phonon: 'ok' } } };
  await w.tick();
  assert.match(look(), /Downloading/);
  // GRIM-386: the bar is a native progress, its bytes in attributes: the page's policy blocks every inline style.
  const bars = nodes(w.it.draw()).filter(n => n.tag === 'progress');
  assert.deepEqual(bars.map(b => [b.props.value, b.props.max]), [['304', '1035']], 'the four parts that arrived, of the plan');
  await press(w, 'Set up the mic');
  await settle();
  await w.tick();
  const mic = look();
  assert.match(mic, /Which mic should Wisp use\?/);
  assert.match(mic, /Headset Mic Two \(USB\)/);
  assert.match(mic, /Downloading · /, 'the strip follows the download');
  assert.ok(w.calls.some(c => c.act === 'level' && c.mic === '0' && c.stamp === STAMP), 'the level of the chosen mic');
  assert.equal(buttonOf(w.it.draw(), 'Say a line')!.props['aria-disabled'], 'true', 'Say a line waits for the hearing model');
  progress = { data: { running: false, hearing: 'cohere', done: { addon: 'ok', detector: 'ok', python: 'ok', phonon: 'ok', turn: 'ok', hearing: 'ok' }, ended: true, ok: true } };
  await w.tick();
  await press(w, 'Say a line');
  assert.match(look(), /You · Desk Mic One/);
  assert.match(look(), /Bonjour, ça marche\./);
  await press(w, 'Continue');
  await settle();
  const voice = look();
  assert.match(voice, /Choose Wisp’s voice/);
  assert.match(w.shown(), /Everly/, 'the page redraws once the voices come');
  assert.match(voice, /Wisp answers in the language you speak when you have added it here, and in English when not\./);
  await press(w, 'Finish');
  await settle();
  assert.deepEqual(w.calls.filter(c => c.act === 'choose'), [{ act: 'choose', mic: '0', stamp: STAMP, voice: 'everly', hearing: 'cohere' }]);
  const done = look();
  assert.match(done, /Voice is ready/);
  assert.match(done, /Every language of Cohere Transcribe 2\.0 nano/);
  assert.match(done, /Start listening/);
  assert.match(done, /Everly/);
  for (const text of seen) keepsTheRules(text);
  // GRIM-386: no step draws a style attribute, which the page's policy (style-src with a hash alone) would block.
  const styled = drawn.flatMap(tree => nodes(tree)).filter(n => n.props?.style !== undefined);
  assert.deepEqual(styled.map(n => `${n.tag}: ${n.props.style}`), []);
});

test('incantation C57: a later visit opens on the summary, and a change of model downloads that part alone after its own Install', async () => {
  const w = wizard({
    state: { data: { set: true, hearing: 'parakeet', runtime: true, voice: 'everly', mic: 'Desk Mic One', installing: false } },
    plan: ({ hearing }: { hearing: string }) => ({ data: { ...PLAN, mb: 546, parts: PLAN.parts.map(p => ({ ...p, state: p.part === 'hearing' && hearing === 'cohere' ? 'missing' : 'present' })) } }),
    progress: { data: { running: false } },
    devices: { data: { stamp: STAMP, mics: [{ index: 0, name: 'Headset Mic Two' }, { index: 1, name: 'Desk Mic One' }], kept: 1 } },
    voices: { data: { voices: [{ id: 'everly', name: 'Everly', lang: 'en' }], kept: 'everly' } },
    choose: { data: { chosen: true } },
  });
  assert.equal(await w.it.check(), false, 'not shown when setup is done');
  await w.it.openSummary();
  const summary = textOf(w.it.draw());
  assert.match(summary, /Voice setup/);
  assert.match(summary, /English, with Parakeet/);
  assert.match(summary, /Desk Mic One/);
  await press(w, 'Change');
  const radios = nodes(w.it.draw()).filter(n => n.tag === 'input');
  assert.deepEqual(radios.map(r => r.props.checked), [false, true], 'the kept model, Parakeet');
  radios[0].props.onchange();
  await press(w, 'Continue');
  await settle();
  const download = textOf(w.it.draw());
  assert.match(download, /One part\./);
  assert.match(download, /Hearing: Cohere Transcribe 2\.0 nano/);
  assert.doesNotMatch(download, /Phonon|Python/, 'what is on disk is not offered again');
  keepsTheRules(download);
  // A change of voice alone: Play and Finish work at once, and the kept mic goes with it.
  await w.it.openSummary();
  buttonsOf(w.it.draw(), 'Change')[1].props.onclick({ detail: 1 });
  await settle();
  assert.equal(nodes(w.it.draw()).find(n => n.props?.['aria-label'] === 'Play Everly')!.props['aria-disabled'], undefined, 'Play works');
  await press(w, 'Finish');
  assert.deepEqual(w.calls.filter(c => c.act === 'choose'), [{ act: 'choose', mic: '1', stamp: STAMP, voice: 'everly', hearing: 'parakeet' }]);
  // Back from the mic goes to the summary it came from.
  await w.it.openSummary();
  buttonsOf(w.it.draw(), 'Change')[2].props.onclick({ detail: 1 });
  await settle();
  await press(w, 'Back');
  assert.match(textOf(w.it.draw()), /Voice setup/);
});

test('incantation C58: no word of the wizard names a host or a limit for a time, and the pages that hold it', async () => {
  assert.ok(HOSTS.length >= 8 && HOSTS.includes('huggingface.co'), 'the host list is read whole');
  keepsTheRules(source.replace(/^\s*\/\/.*$/gm, ''));
  keepsTheRules(WIZARD_LINES);
  const setupRefusals = Object.entries(REFUSED).filter(([key]) => key.startsWith('setup')).map(([, line]) => line);
  assert.ok(setupRefusals.length >= 3, 'the server\'s setup refusals are read');
  for (const line of setupRefusals) keepsTheRules(line);
  for (const page of [voicePage(VOICE_ROOM, DEPS), browserVoicePage(DEPS).html ?? JSON.stringify(browserVoicePage(DEPS))]) assert.ok(String(page).includes('function createSetupWizard('), 'the PC pages have it');
  assert.ok(!JSON.stringify(phoneVoicePage(DEPS)).includes('function createSetupWizard('), "a phone's page has no wizard");
});

test('GRIM-386: the mic says it is opening until the capture is live, then its steps rise at once and fall slowly, frame by frame, and its word holds', async () => {
  let level = { digits: '0'.repeat(24), seq: 0, live: false };
  const w = wizard({
    state: { data: { set: true, hearing: 'parakeet', runtime: true, voice: 'everly', mic: 'Desk Mic One', installing: false } },
    plan: { data: { ...PLAN, parts: PLAN.parts.map(p => ({ ...p, state: 'present' })) } },
    progress: { data: { running: false } },
    devices: { data: { stamp: STAMP, mics: [{ index: 0, name: 'Desk Mic One' }], kept: 0 } },
    level: () => ({ data: level }),
  });
  await w.it.openAt('mic');
  await settle();
  const lit = () => nodes(w.it.draw()).filter(n => n.tag === 'i' && n.props.class).length;
  const word = () => textOf(nodes(w.it.draw()).find(n => n.tag === 'span' && /^small /.test(n.props.class ?? '')));
  assert.match(textOf(w.it.draw()), /Opening the mic/, 'not live yet');
  assert.deepEqual(w.calls.filter(c => c.act === 'level').at(-1), { act: 'level', mic: '0', stamp: STAMP, after: '0' });
  level = { digits: '000000000000000000000006', seq: 1, live: true };
  await w.tick();
  assert.doesNotMatch(textOf(w.it.draw()), /Opening the mic/);
  await w.frame(0);
  assert.deepEqual([lit(), word()], [18, 'Good'], 'the steps rise at once');
  level = { digits: '000000000000000000000060', seq: 2, live: true };
  await w.tick();
  assert.equal(w.calls.filter(c => c.act === 'level').at(-1).after, '1', 'each ask waits for a digit after the last it got');
  await w.frame(100);
  assert.deepEqual([lit(), word()], [14, 'Good'], 'a tenth of a second later the steps have fallen 1.4 digits, and the word holds');
  for (const at of [200, 300, 400, 500, 600]) await w.frame(at);
  assert.equal(lit(), 0, 'half a second later they are down');
  level = { digits: '000000600000000000000000', seq: 3, live: true };
  await w.tick();
  await w.frame(700);
  assert.equal(word(), 'Silent', 'half a second of quiet is Silent');
});

test('GRIM-386: Finish reads Finishing and stays off until Done shows, and a second press keeps one choice', async () => {
  let chosen!: (answer: object) => void;
  const w = wizard({
    state: { data: { set: true, hearing: 'parakeet', runtime: true, voice: 'everly', mic: 'Desk Mic One', installing: false } },
    plan: { data: { ...PLAN, parts: PLAN.parts.map(p => ({ ...p, state: 'present' })) } },
    progress: { data: { running: false } },
    devices: { data: { stamp: STAMP, mics: [{ index: 0, name: 'Desk Mic One' }], kept: 0 } },
    voices: { data: { voices: [{ id: 'everly', name: 'Everly', lang: 'en' }], kept: 'everly' } },
    choose: () => new Promise(done => (chosen = done)),
  });
  await w.it.openAt('voice');
  await settle();
  await press(w, 'Finish');
  const busy = buttonOf(w.it.draw(), 'Finishing');
  assert.ok(busy, `Finishing in: ${textOf(w.it.draw())}`);
  assert.deepEqual([busy.props['aria-disabled'], busy.props['aria-busy']], ['true', 'true']);
  busy.props.onclick({ detail: 1 });
  await settle();
  assert.equal(w.calls.filter(c => c.act === 'choose').length, 1, 'the second press asks nothing');
  chosen({ data: { chosen: true } });
  await settle();
  assert.match(textOf(w.it.draw()), /Voice is ready/);
  assert.equal(buttonOf(w.it.draw(), 'Finishing'), undefined);
});

// GRIM-388: Phonon's English voices, as `voices` answers them: Everly first, then 36 more.
const VOICES_37 = [{ id: 'everly', name: 'Everly', lang: 'en' }, ...Array.from({ length: 36 }, (_, i) => ({ id: `voice-${i + 1}`, name: `Voice ${i + 1}`, lang: 'en' }))];

test('incantation C65: the Voice step shows six voices, Everly first and kept, and Show all 37 opens the rest; Play is dashed with how far the download has to go until Phonon arrives', async () => {
  let progress: { data: Record<string, unknown> } = { data: { running: false } };
  const w = wizard({
    state: { data: { set: false, hearing: 'parakeet', runtime: false, installing: false } },
    plan: () => ({ data: PLAN }),
    install: () => ((progress = { data: { running: true, hearing: 'cohere', done: {} } }), { data: { started: true } }),
    progress: () => progress,
    devices: { data: { stamp: STAMP, mics: [{ index: 0, name: 'Desk Mic One' }], kept: null } },
    level: { data: { digits: '0' } },
    voices: { data: { voices: VOICES_37, kept: null } },
  });
  await w.it.check();
  await press(w, 'Begin');
  await press(w, 'Continue');
  await settle();
  await press(w, 'Install');
  progress = { data: { running: true, hearing: 'cohere', done: { addon: 'ok', detector: 'ok' } } };
  await w.tick();
  await press(w, 'Set up the mic');
  await settle();
  await press(w, 'Continue');
  await settle();
  const radios = () => nodes(w.it.draw()).filter(n => n.tag === 'input' && n.props.name === 'voice');
  assert.deepEqual(radios().map(r => r.props.checked), [true, false, false, false, false, false], 'six voices, Everly first and chosen');
  assert.match(textOf(w.it.draw()), /Everly .*the default voice/);
  const plays = () => nodes(w.it.draw()).filter(n => n.tag === 'button' && /^Play /.test(n.props['aria-label'] ?? ''));
  assert.ok(plays().every(b => b.props['aria-disabled'] === 'true'), 'Play is dashed before Phonon is here');
  // The parts up to Phonon, in download order: addon 9, detector 1, python 190 and Phonon 104 MB.
  assert.match(textOf(w.it.draw()), /The voices play once Phonon is on this computer: 10 of 304 MB\./);
  keepsTheRules(textOf(w.it.draw()));
  await press(w, 'Show all 37');
  assert.equal(radios().length, 37);
  assert.equal(buttonOf(w.it.draw(), 'Show all 37'), undefined, 'Show all is gone once the rest is open');
  progress = { data: { running: true, hearing: 'cohere', done: { addon: 'ok', detector: 'ok', python: 'ok', phonon: 'ok' } } };
  await w.tick();
  assert.ok(plays().every(b => b.props['aria-disabled'] === undefined), 'every Play works once Phonon is here');
  assert.doesNotMatch(textOf(w.it.draw()), /The voices play once/);
});

test('incantation C65: a kept voice past the first six opens the whole list, so the chosen row is always on screen', async () => {
  const w = wizard({
    state: { data: { set: true, hearing: 'parakeet', runtime: true, voice: 'voice-20', mic: 'Desk Mic One', installing: false } },
    plan: { data: { ...PLAN, parts: PLAN.parts.map(p => ({ ...p, state: 'present' })) } },
    progress: { data: { running: false } },
    devices: { data: { stamp: STAMP, mics: [{ index: 0, name: 'Desk Mic One' }], kept: 0 } },
    voices: { data: { voices: VOICES_37, kept: 'voice-20' } },
  });
  await w.it.openAt('voice');
  await settle();
  const radios = nodes(w.it.draw()).filter(n => n.tag === 'input' && n.props.name === 'voice');
  assert.equal(radios.length, 37);
  assert.equal(radios.findIndex(r => r.props.checked), 20);
  assert.equal(buttonOf(w.it.draw(), 'Show all 37'), undefined);
  assert.doesNotMatch(textOf(w.it.draw()), /The voices play once/, 'Phonon is here');
});

test('incantation C65: a voice not on this computer plays through its own Play, and Finish keeps it only once it is here', async () => {
  const offered = VOICES_37.map(v => ({ ...v, here: v.id === 'everly' }));
  const w = wizard({
    state: { data: { set: true, hearing: 'parakeet', runtime: true, voice: 'everly', mic: 'Desk Mic One', installing: false } },
    plan: { data: { ...PLAN, parts: PLAN.parts.map(p => ({ ...p, state: 'present' })) } },
    progress: { data: { running: false } },
    devices: { data: { stamp: STAMP, mics: [{ index: 0, name: 'Desk Mic One' }], kept: 0 } },
    voices: { data: { voices: offered, kept: 'everly' } },
    play: { data: { played: true } },
    choose: { data: { chosen: true } },
  });
  await w.it.openAt('voice');
  await settle();
  const playOf = (name: string) => nodes(w.it.draw()).find(n => n.tag === 'button' && n.props['aria-label'] === `Play ${name}`);
  assert.equal(playOf('Voice 1')!.props['aria-disabled'], undefined, 'Play works on a voice not on disk once Phonon is');
  nodes(w.it.draw()).filter(n => n.tag === 'input' && n.props.name === 'voice')[1].props.onchange(); // Voice 1
  assert.equal(buttonOf(w.it.draw(), 'Finish')!.props['aria-disabled'], 'true', 'Finish waits for the voice');
  assert.match(textOf(w.it.draw()), /Press Play to bring this voice here\./);
  playOf('Voice 1')!.props.onclick();
  await settle();
  assert.deepEqual(w.calls.filter(c => c.act === 'play'), [{ act: 'play', voice: 'voice-1' }]);
  assert.equal(buttonOf(w.it.draw(), 'Finish')!.props['aria-disabled'], undefined, 'it is here once it played');
  assert.doesNotMatch(textOf(w.it.draw()), /Press Play to bring/);
  await press(w, 'Finish');
  assert.equal(w.calls.find(c => c.act === 'choose').voice, 'voice-1');
});

test('incantation C66: Play shows a spinner, labelled Loading, from the press until the sound starts, then plays for the line\'s length; one Play at a time', async () => {
  let sound!: (answer: object) => void;
  const w = wizard({
    state: { data: { set: true, hearing: 'parakeet', runtime: true, voice: 'everly', mic: 'Desk Mic One', installing: false } },
    plan: { data: { ...PLAN, parts: PLAN.parts.map(p => ({ ...p, state: 'present' })) } },
    progress: { data: { running: false } },
    devices: { data: { stamp: STAMP, mics: [{ index: 0, name: 'Desk Mic One' }], kept: 0 } },
    voices: { data: { voices: VOICES_37.map(v => ({ ...v, here: true })), kept: 'everly' } },
    play: () => new Promise(done => (sound = done)),
  });
  await w.it.openAt('voice');
  await settle();
  const button = (label: string) => nodes(w.it.draw()).find(n => n.tag === 'button' && n.props['aria-label'] === label);
  button('Play Everly')!.props.onclick();
  await settle();
  const loading = button('Loading Everly');
  assert.ok(loading, 'the label says it loads');
  assert.equal(loading.props['aria-busy'], 'true');
  assert.ok(nodes(loading).some(n => n.props?.class === 'spinner'), 'a spinner in place of the play sign');
  assert.equal(button('Play Voice 1')!.props['aria-disabled'], 'true', 'one Play at a time');
  button('Play Voice 1')!.props.onclick();
  assert.equal(w.calls.filter(c => c.act === 'play').length, 1);
  sound({ data: { sounding: true, ms: 2400 } });
  await settle();
  assert.ok(button('Stop Everly'), 'it plays, as Stop, once the sound starts');
  assert.ok(!nodes(button('Stop Everly')).some(n => n.props?.class === 'spinner'));
  await w.tick();
  assert.deepEqual(w.delays.at(-1), 2400, 'for the line\'s length');
  assert.ok(button('Play Everly') && button('Play Everly')!.props['aria-disabled'] === undefined, 'then Play again');
  assert.equal(button('Play Voice 1')!.props['aria-disabled'], undefined);
});

test('incantation C66: Stop, pressed while a line plays or loads, stops it at once and brings Play back; the other Plays are held, dimmed', async () => {
  const sounds: any[] = [];
  const w = wizard({
    state: { data: { set: true, hearing: 'parakeet', runtime: true, voice: 'everly', mic: 'Desk Mic One', installing: false } },
    plan: { data: { ...PLAN, parts: PLAN.parts.map(p => ({ ...p, state: 'present' })) } },
    progress: { data: { running: false } },
    devices: { data: { stamp: STAMP, mics: [{ index: 0, name: 'Desk Mic One' }], kept: 0 } },
    voices: { data: { voices: VOICES_37.map(v => ({ ...v, here: true })), kept: 'everly' } },
    play: () => new Promise(done => sounds.push(done)),
    stop: () => (sounds.shift()?.({ data: { stopped: true } }), { data: { stopped: true } }),
  });
  await w.it.openAt('voice');
  await settle();
  const button = (label: string) => nodes(w.it.draw()).find(n => n.tag === 'button' && n.props['aria-label'] === label);
  button('Play Everly')!.props.onclick();
  await settle();
  // The line sounds: its button is Stop, pressable, and the others are held and dimmed.
  const sounding = sounds.shift();
  sounds.unshift(() => {});
  sounding({ data: { sounding: true, ms: 9000 } });
  await settle();
  const stop = button('Stop Everly');
  assert.ok(stop, 'Stop in place of Play');
  assert.equal(stop.props['aria-disabled'], undefined, 'and it can be pressed');
  assert.match(stop.props.class, /\bplaying\b/);
  const other = button('Play Voice 1');
  assert.equal(other!.props['aria-disabled'], 'true');
  assert.match(other!.props.class, /\bheld\b/, 'held, which the page dims');
  stop.props.onclick();
  await settle();
  assert.deepEqual(w.calls.filter(c => c.act === 'stop'), [{ act: 'stop' }]);
  assert.ok(button('Play Everly') && button('Play Everly')!.props['aria-disabled'] === undefined, 'Play is back at once');
  assert.equal(button('Play Voice 1')!.props['aria-disabled'], undefined);
  // Stop while it loads: the line never plays.
  button('Play Voice 1')!.props.onclick();
  await settle();
  button('Loading Voice 1')!.props.onclick();
  await settle();
  assert.equal(w.calls.filter(c => c.act === 'stop').length, 2);
  assert.ok(button('Play Voice 1') && !button('Stop Voice 1'), 'no line plays after a Stop');
});

const MODEL_IDS = ['cohere', 'parakeet'];
/** A computer whose English setup is done, or not begun (`isNew`), that can add French and Portuguese, as setup.mjs answers for it. */
function speaking({ hearing = 'cohere', isNew = false, uv = true, french = 'absent', portuguese = 'absent', english, addFails = false, madeMs = 1100 }: { hearing?: string; isNew?: boolean; uv?: boolean; french?: string; portuguese?: string; english?: string; addFails?: boolean; madeMs?: number } = {}) {
  const languages: any[] = [
    { id: 'french', name: 'French', isChecked: true, state: french, mb: 435, diskMb: 1210, minutes: 1, voices: [{ id: 'estelle', name: 'Estelle', here: false }, { id: 'caro_davy', name: 'Caro Davy', here: false }] },
    { id: 'portuguese', name: 'Portuguese', isChecked: false, state: portuguese, mb: 230, diskMb: 240, minutes: 1, voices: [{ id: 'lola', name: 'Lola', here: false, from: 'Spanish' }] },
  ].map(l => ({ ...l, kept: null, ...(uv ? {} : { why: 'no uv' }) }));
  const arrived = (l: any) => Object.assign(l, { state: 'ok', kept: l.voices[0].id, voices: l.voices.map((v: any, i: number) => ({ ...v, here: i === 0 })) });
  languages.filter(l => ['ok', 'outdated'].includes(l.state)).forEach(l => Object.assign(arrived(l), { state: l.id === 'french' ? french : portuguese }));
  const own: any = english && { id: 'english', name: 'English by Pocket TTS', isChecked: true, state: english, mb: 230, diskMb: 240, minutes: 1, kept: null, voices: ['alba', 'michael'].map(id => ({ id, name: id === 'alba' ? 'Alba' : 'Michael', here: english === 'ok' && id === 'alba' })) };
  const of = (id: string) => (id === 'english' ? own : languages.find(l => l.id === id));
  const kept = { hearing };
  const kinds = new Set(isNew ? [] : [hearing]); // the hearing models on disk
  let isEnglishHere = !isNew;
  let progress: Record<string, unknown> = { running: false };
  const w = wizard({
    state: () => ({ data: { set: isEnglishHere, hearing: kept.hearing, runtime: isEnglishHere, voice: 'everly', ...(own?.kept ? { english: own.voices.find((v: any) => v.id === own.kept).name } : {}), mic: 'Desk Mic One', installing: false, languages: languages.filter(l => l.kept).map(l => ({ id: l.id, name: l.name, voice: l.voices.find((v: any) => v.id === l.kept).name })) } }),
    plan: ({ hearing: model }: { hearing: string }) => ({ data: { ...PLAN, mb: 546, parts: PLAN.parts.map(p => ({ ...p, state: (p.part === 'hearing' ? kinds.has(model) : isEnglishHere) ? 'present' : 'missing' })) } }),
    install: ({ hearing: model }: { hearing: string }) => (kinds.add(model), (isEnglishHere = true), (progress = { ...progress, running: false, hearing: model, done: Object.fromEntries(PLAN.parts.map(p => [p.part, 'ok'])), ended: true, ok: true }), { data: { started: true } }),
    progress: () => ({ data: progress }),
    devices: { data: { stamp: STAMP, mics: [{ index: 0, name: 'Desk Mic One' }], kept: 0 } },
    voices: () => ({ data: structuredClone({ voices: [{ id: 'everly', name: 'Everly', lang: 'en', here: true }], kept: 'everly', ...(own ? { english: own } : {}), languages }) }),
    add: ({ language }: { language: string }) => {
      progress = { ...progress, adding: { language, running: true } };
      return { data: { started: true } };
    },
    remove: ({ language }: { language: string }) => (Object.assign(of(language), { state: 'absent', kept: null }), { data: { removed: true } }),
    play: ({ language, voice }: any) => ((of(language).voices.find((v: any) => v.id === voice).here = true), { data: { sounding: true, ms: 3000, madeMs } }),
    pick: ({ language, voice }: any) => ((of(language).kept = voice), { data: { picked: true } }),
    choose: ({ hearing: model }: any) => ((kept.hearing = model), own && (own.kept = null), { data: { chosen: true } }),
  });
  const choose = (model: number) => nodes(w.it.draw()).filter(n => n.tag === 'input')[model].props.onchange();
  /** The add under way ends, as the next look at the progress says. */
  const lands = (language: string) => {
    progress = { ...progress, adding: { language, running: false, ...(addFails ? { ok: false, why: 'not enough free disk space on the home drive' } : { ok: true }) } };
    if (!addFails) Object.assign(arrived(of(language)), language === 'english' ? { kept: null } : {});
  };
  const arrives = async (language: string) => (lands(language), w.tick());
  const labelled = (label: string) => nodes(w.it.draw()).find(n => n.tag === 'button' && n.props['aria-label'] === label);
  const click = async (label: string) => {
    const b = labelled(label);
    assert.ok(b && b.props['aria-disabled'] === undefined, `"${label}" can be pressed in: ${textOf(w.it.draw())}`);
    b.props.onclick({ detail: 1 });
    await settle();
  };
  const acts = (...names: string[]) => w.calls.filter(c => names.includes(c.act));
  return { ...w, text: () => textOf(w.it.draw()), choose, lands, arrives, labelled, click, acts };
}

test('incantation C160 and incantation C161: from Parakeet to a voice in French on the page alone: Choose hearing and back, Cohere, Add with its size, Play, a pick, Finish and the summary', async () => {
  const w = speaking({ hearing: 'parakeet' });
  await w.it.openAt('voice');
  await settle();
  assert.match(w.text(), /Wisp has to hear French to answer in it, and Parakeet hears English alone\./);
  assert.equal(w.labelled('Add French'), undefined, 'not offered while it could not be heard');
  await w.click('Choose hearing, for French');
  assert.match(w.text(), /How should Wisp hear you\?/);
  nodes(w.it.draw()).filter(n => n.tag === 'input')[0].props.onchange();
  await press(w, 'Back');
  assert.match(w.text(), /Parakeet hears English alone/, 'Back changes nothing');
  await w.click('Choose hearing, for French');
  nodes(w.it.draw()).filter(n => n.tag === 'input')[0].props.onchange();
  assert.match(w.text(), /546 MB/, 'its size, before any press that fetches it');
  await press(w, 'Continue');
  await press(w, 'Install');
  await w.tick();
  await press(w, 'Continue');
  assert.match(w.text(), /Choose Wisp’s voice/, 'back at the voices, not at the mic');
  assert.match(w.text(), /435 MB to download, 1,210 MB on disk · about 1 minute/);
  assert.deepEqual(w.acts('add'), [], 'nothing downloads before the press');
  await w.click('Add French');
  assert.match(w.text(), /Downloading French · 435 MB/);
  assert.equal(w.labelled('Add Portuguese')!.props['aria-disabled'], 'true', 'one at a time');
  await w.arrives('french');
  await w.click('Play Caro Davy');
  assert.match(w.text(), /Ready in 1 second on this computer\./);
  assert.doesNotMatch(w.text(), /slow here/);
  nodes(w.it.draw()).filter(n => n.props?.name === 'voice french')[1].props.onchange();
  assert.deepEqual(w.acts('pick'), [], 'Finish keeps it');
  await press(w, 'Finish');
  assert.deepEqual(w.acts('add', 'play', 'pick', 'choose'), [
    { act: 'add', language: 'french' }, { act: 'play', voice: 'caro_davy', language: 'french' },
    { act: 'pick', language: 'french', voice: 'caro_davy' }, { act: 'choose', mic: '0', stamp: STAMP, voice: 'everly', hearing: 'cohere' },
  ]);
  assert.match(w.text(), /Voice in French Caro Davy/);
  assert.equal(buttonsOf(w.it.draw(), 'Change').length, 4, 'a Change of its own');
  keepsTheRules(w.text());
});

test('incantation C160: a language that is older, damaged, not for this computer, slow, unchecked or not heard says so, and Remove takes a second press', async () => {
  const w = speaking({ french: 'outdated', portuguese: 'damaged', madeMs: 2600 });
  await w.it.openAt('voice');
  await settle();
  assert.match(w.text(), /An update of French is here: 435 MB to download\. It keeps speaking as it is until then\./);
  assert.match(w.text(), /Some of Portuguese’s files are damaged, so Wisp answers in English\./);
  assert.ok(w.labelled('Add again Portuguese') && w.labelled('Remove Portuguese'));
  await w.click('Play Estelle');
  assert.match(w.text(), /Ready in 3 seconds on this computer\. French will be slow here: expect a pause before each answer\./);
  await w.tick();
  await w.click('Update French');
  assert.deepEqual(w.acts('add'), [{ act: 'add', language: 'french' }]);
  await w.arrives('french');
  await w.click('Remove French');
  await w.click('Keep French');
  await w.click('Remove French');
  assert.deepEqual(w.acts('remove'), [], 'the first press asks');
  await w.click('Remove French now');
  assert.deepEqual(w.acts('remove'), [{ act: 'remove', language: 'french' }]);
  assert.ok(w.labelled('Add French'));
  keepsTheRules(w.text());

  const heardNoMore = speaking({ french: 'ok', portuguese: 'ok' });
  await heardNoMore.it.openAt('voice');
  await settle();
  assert.match(heardNoMore.text(), /Nobody who speaks this language has checked these words\..*Lola Recorded in Spanish\. We found no Portuguese voice we may use\./);
  await heardNoMore.it.openAt('hearing');
  nodes(heardNoMore.it.draw()).filter(n => n.tag === 'input')[1].props.onchange();
  assert.match(heardNoMore.text(), /Wisp won’t hear French and Portuguese until you switch to Cohere\. What you added stays on this computer\./);

  const failing = speaking({ addFails: true });
  await failing.it.openAt('voice');
  await settle();
  await failing.click('Add French');
  await failing.arrives('french');
  assert.match(failing.text(), /French was not added\. not enough free disk space/);
  await failing.click('Add French');

  const none = wizard({ state: { data: { set: true, hearing: 'cohere', runtime: true, voice: 'everly', mic: null } }, plan: { data: PLAN }, voices: { data: { voices: [], kept: null, languages: [{ id: 'french', name: 'French', isChecked: true, voices: [], kept: null, state: 'unavailable', why: 'no build for Intel Macs' }] } } });
  await none.it.openAt('voice');
  await settle();
  assert.match(textOf(none.it.draw()), /Not available on this computer: no build for Intel Macs\. English works here all the same\./);
  assert.equal(buttonOf(none.it.draw(), 'Add'), undefined);
});

test('incantation C160 and incantation C161: a first setup with one hearing model can download the other in the same sitting, and Back keeps the choice', async () => {
  for (const [first, second] of [[1, 0], [0, 1]]) {
    const w = speaking({ hearing: MODEL_IDS[first], isNew: true });
    await w.it.openSummary();
    await press(w, 'Begin');
    w.choose(first);
    await press(w, 'Continue');
    await press(w, 'Install');
    await w.tick();
    await press(w, 'Continue');
    await press(w, 'Continue');
    if (first === 1) await w.click('Choose hearing, for French');
    else await w.it.openAt('hearing');
    w.choose(second);
    await press(w, 'Continue');
    assert.match(w.text(), /Ready to download/, `${MODEL_IDS[second]} did not come with ${MODEL_IDS[first]}`);
    await press(w, 'Install');
    await w.tick();
    assert.deepEqual(w.acts('install').map(c => c.hearing), [MODEL_IDS[first], MODEL_IDS[second]]);
    if (first === 1) {
      await press(w, 'Continue');
      assert.ok(w.labelled('Add French')!.props['aria-disabled'] === undefined);
    }
  }
  // Parakeet chosen here and not kept: Choose hearing and Back leave it chosen.
  const w = speaking();
  await w.it.openAt('hearing');
  w.choose(1);
  await press(w, 'Continue');
  await press(w, 'Install');
  await w.tick();
  await w.it.openAt('voice');
  await settle();
  await w.it.openAt('hearing');
  w.choose(1);
  await press(w, 'Continue');
  await press(w, 'Continue');
  await press(w, 'Continue');
  await w.click('Choose hearing, for French');
  await press(w, 'Back');
  assert.match(w.text(), /Parakeet hears English alone/);
});

test('incantation C160 and incantation C161: a language that comes while another step is open is on the summary and in its row; a missing uv says why Update is off', async () => {
  const w = speaking();
  await w.it.openAt('voice');
  await settle();
  await w.click('Add French');
  await press(w, 'Finish');
  assert.match(w.text(), /French is still downloading/);
  assert.doesNotMatch(w.text(), /Voice in French/);
  await w.arrives('french');
  assert.match(w.text(), /Voice in French Estelle/, 'with no press');

  // It ends while the Download step asks for the plan: the list still learns of it.
  const away = speaking();
  await away.it.openAt('voice');
  await settle();
  await away.click('Add French');
  await away.it.openAt('hearing');
  away.lands('french');
  await press(away, 'Continue');
  await away.tick();
  await press(away, 'Continue');
  await press(away, 'Continue');
  assert.equal(away.labelled('Add French'), undefined);
  assert.ok(away.labelled('Play Estelle'));

  const old = speaking({ french: 'outdated', portuguese: 'ok', uv: false });
  await old.it.openAt('voice');
  await settle();
  assert.equal(old.labelled('Update French')!.props['aria-disabled'], 'true');
  assert.match(old.text(), /It needs uv, which this computer does not have\./);
});

test('incantation C160 and incantation C161: Pocket TTS\'s English has its own Add under the English list, needs no Cohere, and a pick there and one of the list above take each other\'s place', async () => {
  const w = speaking({ hearing: 'parakeet', english: 'absent' });
  await w.it.openAt('voice');
  await settle();
  const picks = () => nodes(w.it.draw()).filter(n => n.props?.name === 'voice');
  assert.match(w.text(), /English by Pocket TTS 2 more English voices\. The one you pick speaks in place of the voice above\. 230 MB to download, 240 MB on disk/);
  assert.deepEqual(picks().map(n => n.props.checked), [true], 'Everly');
  await w.click('Add English by Pocket TTS');
  await w.arrives('english');
  assert.deepEqual(picks().map(n => n.props.checked), [true, false, false], 'an add picks nothing');
  picks()[2].props.onchange();
  assert.equal(buttonsOf(w.it.draw(), 'Finish')[0].props['aria-disabled'], 'true', 'its file is not here yet');
  await w.click('Play Michael');
  assert.deepEqual(picks().map(n => n.props.checked), [false, false, true]);
  await press(w, 'Finish');
  const choice = { act: 'choose', mic: '0', stamp: STAMP, voice: 'everly', hearing: 'parakeet' };
  assert.deepEqual(w.acts('pick', 'choose'), [choice, { act: 'pick', language: 'english', voice: 'michael' }], 'the pick comes last: the choice ends one');
  assert.match(w.text(), /Voice Michael/);
  keepsTheRules(w.text());

  await w.it.openAt('voice');
  await settle();
  assert.deepEqual(picks().map(n => n.props.checked), [false, false, true], 'it is still the kept one');
  await press(w, 'Finish');
  assert.deepEqual(w.acts('pick', 'choose').slice(2), [choice, { act: 'pick', language: 'english', voice: 'michael' }], 'and another Finish keeps it');
  await w.it.openAt('voice');
  await settle();
  picks()[0].props.onchange();
  assert.deepEqual(picks().map(n => n.props.checked), [true, false, false]);
  await press(w, 'Finish');
  assert.deepEqual(w.acts('pick', 'choose').slice(4), [choice]);
  assert.match(w.text(), /Voice Everly/);

  // Removed while it is the kept one, it is on the summary no longer.
  await w.it.openAt('voice');
  await settle();
  picks()[2].props.onchange();
  await press(w, 'Finish');
  assert.match(w.text(), /Voice Michael/);
  await w.it.openAt('voice');
  await settle();
  await w.click('Remove English by Pocket TTS');
  await w.click('Remove English by Pocket TTS now');
  assert.deepEqual(picks().map(n => n.props.checked), [true], 'Everly is the voice again');
  await press(w, 'Back');
  assert.match(w.text(), /Voice Everly/);
});
