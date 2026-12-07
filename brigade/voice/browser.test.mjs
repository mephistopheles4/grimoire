// The Incantation page of a Claude Code chat as the Brigade service answers it
// (docs/spec/0028-voice-page-in-a-browser.md), on a service of its own and over real connections.
// The listener is the files that it would write. The claim numbers are the spec's S9. What the page
// draws of these answers is in tests/incantation-page.test.mjs.

import { after, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { DEFAULTS } from '../service/names.ts';
import { startService } from '../service/service.ts';
import { browser, connect } from '../service/stand-in.mjs';
import { SEAT_REFUSALS, VOICE_PAGE_SAYS } from '../service/words.ts';
import { addedTo } from './browser.ts';
import { browserAnswer } from '../start-run.ts';
import { NO_HOLDER, sendHeard, toldOf } from '../voice-relay.ts';

const CHAT = '0b8f2c1e-0000-4000-8000-000000000001';
const OTHER = '0b8f2c1e-0000-4000-8000-000000000002';
const DIGITS = '000012345678765432100000';
const ON = { isOn: true };
const OFF = { isOn: false };

const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbv-')));
const config = process.env.CLAUDE_CONFIG_DIR;
process.env.CLAUDE_CONFIG_DIR = work;
const open = [];
let places = 0;

afterEach(() => Promise.all(open.splice(0).map(close => close())));
after(() => {
  if (config === undefined) delete process.env.CLAUDE_CONFIG_DIR;
  else process.env.CLAUDE_CONFIG_DIR = config;
  rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

/** A service, the mod of one chat on it, and a listener's files. */
async function serve({ platform } = {}) {
  const folder = join(work, String(places++));
  const run = join(folder, '.grimoire', 'incantation', 'run');
  mkdirSync(run, { recursive: true });
  const place = { folder, address: process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-voice-page-${process.pid}-${places}` : join(folder, 's') };
  const inBrowser = browser(platform);
  const service = await startService({ place, version: '0.0.1', settings: DEFAULTS, web: inBrowser.web, home: folder });
  const who = await connect(place, { folder: work });
  open.push(() => (who.close?.(), service.close()));
  return {
    ...inBrowser, service, place, who, run,
    /** One call of the mod's. */
    mod: async (voice, engine = {}) => {
      const text = await who.call('status', { engine: { config: work, voice, ...engine } });
      return text.startsWith('{') ? JSON.parse(text) : text;
    },
    on: (word = 'listening', voice = 'on') => {
      writeFileSync(join(run, 'voice'), `${voice}\n`);
      writeFileSync(join(run, 'levels'), `${Date.now()} ${word} ${DIGITS}\n`);
    },
    off: () => rmSync(join(run, 'levels')),
    files: () => readdirSync(run).sort(),
  };
}

/** How long `asked` took, with its answer. */
async function timed(asked) {
  const from = Date.now();
  return [await asked, Date.now() - from];
}

test('claim 1: the page gets what the listener\'s files say, and nothing with no listener', async () => {
  const { mod, signIn, run, on, off } = await serve();
  assert.deepEqual(await mod({ open: { session: CHAT } }), { said: VOICE_PAGE_SAYS.opened });
  const { call } = await signIn();
  assert.deepEqual(await call('voice_view'), { data: { state: 'ready' } });
  on('hearing', 'muted');
  writeFileSync(join(run, 'spoken'), JSON.stringify({ from: 0, lines: ['Two tests failed.'] }));
  const { data } = await call('voice_view');
  assert.ok(Math.abs(data.mic.stamp - Date.now()) < 5000);
  assert.deepEqual({ ...data, mic: { ...data.mic, stamp: 0 } }, { state: 'on', mic: { stamp: 0, word: 'hearing', digits: DIGITS, voice: 'muted' }, heard: '', said: ['Two tests failed.'], missed: [], notices: [], micFrom: 'pc' });
  off();
  assert.deepEqual(await call('voice_view'), { data: { state: 'ready' } });
});

test('claim 2: a mute press leaves its word for the listener, and Stop says when no listener takes it', async () => {
  const { mod, signIn, run, on } = await serve();
  await mod({ open: { session: CHAT } });
  const { call } = await signIn();
  on();
  for (const act of ['mute', 'unmute', 'mute-voice', 'unmute-voice']) {
    assert.deepEqual(await call('voice_mute', { act }), { data: {} });
    assert.equal(readFileSync(join(run, 'command'), 'utf8'), act);
  }
  assert.deepEqual(await call('voice_mute', { act: 'stop' }), { refused: VOICE_PAGE_SAYS.unmuted });
  assert.deepEqual(await call('voice_stop'), { refused: VOICE_PAGE_SAYS.unstopped });
});

test('claim 3: Start listening asks the chat that opened the page, or the one that has started voice since, and no other', async () => {
  const { mod, signIn, run, on, files } = await serve();
  await mod({ open: { session: CHAT } });
  const { call } = await signIn();
  const asked = () => readFileSync(join(run, 'start'), 'utf8').trim().split(' ')[1];
  assert.deepEqual(await call('voice_start', { session: OTHER, chat: OTHER }), { data: {} });
  assert.equal(asked(), CHAT);
  await mod({ started: { session: OTHER } });
  assert.deepEqual(await mod({ isThere: { session: CHAT } }), { isThere: true });
  await call('voice_start');
  assert.equal(asked(), OTHER);
  rmSync(join(run, 'start'));
  on();
  assert.deepEqual(await call('voice_start'), { data: {} });
  assert.ok(!files().includes('start'), 'voice is on already');
  rmSync(run, { recursive: true });
  assert.deepEqual(await call('voice_start'), { refused: VOICE_PAGE_SAYS.notSetUp });
});

test('claim 4: the page hears within a second that voice started and ended, and the mod that a page is there', async () => {
  const { mod, signIn, on, off } = await serve();
  assert.deepEqual(await mod({ started: { session: CHAT } }), { isThere: false });
  await mod({ open: { session: CHAT } });
  const { call, leave } = await signIn();
  const waits = timed(call('voice_next', OFF));
  await sleep(300);
  on();
  const [started, ms] = await waits;
  assert.deepEqual(started, { data: ON });
  assert.ok(ms < 1300, `${ms} ms`);
  assert.deepEqual(await mod({ started: { session: OTHER } }), { isThere: true });
  const ends = timed(call('voice_next', ON));
  off();
  assert.deepEqual((await ends)[0], { data: OFF });
  assert.deepEqual(await call('voice_next', {}), { data: OFF }, 'a page that knows nothing yet is told at once');
  await leave();
  assert.deepEqual(await mod({ started: { session: CHAT } }), { isThere: false });
});

test('claim 4: a page that has not asked for ten seconds has gone', async t => {
  const { mod, signIn } = await serve();
  await mod({ open: { session: CHAT } });
  const { call } = await signIn();
  await call('voice_next', {});
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 9000);
  assert.deepEqual(await mod({ started: { session: CHAT } }), { isThere: true });
  Date.now.mock.mockImplementation(() => now + 11_000);
  assert.deepEqual(await mod({ started: { session: CHAT } }), { isThere: false });
});

test('claim 5: for the Browser pane the mod gets the link and no browser opens, and else no answer holds one', async () => {
  const { mod, links } = await serve();
  const { link, ...more } = await mod({ open: { session: CHAT, isInPane: true } });
  assert.match(link, /^http:\/\/127\.0\.0\.1:\d+\/#[\w-]{43}$/);
  assert.deepEqual([more, links], [{}, []]);
  const [first, second] = await Promise.all([mod({ open: { session: CHAT, isInPane: true } }), mod({ open: { session: CHAT } })]);
  assert.deepEqual([Object.keys(first), second, links.length], [['link'], { said: VOICE_PAGE_SAYS.opened }, 1]);
  assert.notEqual(first.link, links[0].href);
});

test('0044 S8.2: the page opens on macOS as on Windows, and where no opener is yet (Linux, until ticket 3) nothing opens and the answer says so', async () => {
  const mac = await serve({ platform: 'darwin' });
  assert.deepEqual(await mac.mod({ open: { session: CHAT } }), { said: VOICE_PAGE_SAYS.opened });
  assert.equal(mac.links.length, 1);
  const { mod, links } = await serve({ platform: 'linux' });
  for (const isInPane of [true, false]) assert.deepEqual(await mod({ open: { session: CHAT, isInPane } }), { said: VOICE_PAGE_SAYS.unsupported });
  assert.deepEqual(links, []);
});

test('claim 6: the Brigade panel and this page are open together, and neither takes the other\'s token or calls', async () => {
  const { mod, signIn, service } = await serve();
  await mod({ open: { session: CHAT } });
  const voice = await signIn();
  assert.equal(await service.web.open(CHAT), 'opened');
  const panel = await signIn();
  assert.notEqual(voice.origin, panel.origin);
  assert.deepEqual(await voice.call('voice_view'), { data: { state: 'ready' } });
  assert.ok(await panel.snapshot({}));
  for (const tool of ['panel_snapshot', 'panel_set_autonomy', 'voice_sent', 'open_voice', 'say', 'voice_control', 'status', 'toString', undefined]) {
    assert.deepEqual(await voice.call(tool), { refused: VOICE_PAGE_SAYS.tool }, String(tool));
  }
  assert.match((await panel.call('voice_start')).refused, /has no such tool/);
  // A page's token is in its own `call` alone, so the swap is made by hand.
  const token = await tokenOf(voice);
  const swapped = await fetch(`${panel.origin}/call`, { method: 'POST', body: '{"tool":"panel_snapshot"}', headers: { Origin: panel.origin, 'Content-Type': 'application/json', Authorization: token } });
  assert.equal(swapped.status, 401);
});

/** What one page sends to say who it is. */
async function tokenOf({ call }) {
  const real = globalThis.fetch;
  let token;
  globalThis.fetch = (address, options) => ((token = options.headers.Authorization), real(address, options));
  try {
    await call('voice_view');
  } finally {
    globalThis.fetch = real;
  }
  assert.match(token, /^Bearer .{43}$/);
  return token;
}

test('S7: a call in no mod\'s form opens nothing', async () => {
  const { mod, links } = await serve();
  assert.match((await mod({ open: { session: CHAT } }, { config: join(work, 'another') })).refused, /^service: /);
  for (const voice of [{}, null, { open: {} }, { open: { session: 'me' } }, { started: { session: `${CHAT} x` } }]) assert.match((await mod(voice)).refused, /^session: /, JSON.stringify(voice));
  assert.deepEqual(links, []);
});

test('S3.4: a page that waits for voice does not hold up a restart', async () => {
  const { mod, signIn, service, place } = await serve();
  await mod({ open: { session: CHAT } });
  const { call } = await signIn();
  const waits = call('voice_next', OFF).catch(() => 'cut');
  await sleep(100);
  const newer = await connect(place, { folder: work });
  const [why, ms] = await timed((newer.restart(), service.done));
  assert.equal(why, 'restart');
  assert.ok(ms < 4000, `${ms} ms`);
  await waits;
});

// --- Spec 0035: the heard lines of the chat that holds voice (S3). Its claims are 0035's S7. ---

const SPOKEN = lines => JSON.stringify({ from: 0, lines });
const chatLine = text => ({ from: 'chat', who: 'Chat', text });
const micLine = text => ({ from: 'mic', who: 'You', text });

/** A service whose mod holds voice in CHAT, with a page that mod opened and a listener on. */
async function holding() {
  const served = await serve();
  const { mod, signIn, on, run } = served;
  on();
  await mod({ started: { session: CHAT } });
  await mod({ open: { session: CHAT } });
  const page = await signIn();
  const spoken = lines => writeFileSync(join(run, 'spoken'), SPOKEN(lines));
  const heard = (text, session = CHAT) => mod({ heard: { session, text } });
  const lines = async () => (await page.call('voice_view')).data.lines;
  /** The mod of another chat, on a connection of its own. */
  const stranger = async () => {
    const other = await connect(served.place, { folder: work });
    open.push(() => other.close?.());
    return async voice => JSON.parse(await other.call('status', { engine: { config: work, voice } }));
  };
  return { ...served, page, spoken, heard, lines, stranger };
}

test('0035 claim 1: heard and spoken lines are in the order they were said, the newest last', async () => {
  const { spoken, heard, lines } = await holding();
  spoken(['Hi. I am listening.']);
  assert.deepEqual(await heard('[voice] Look at the tide table.'), {});
  spoken(['Hi. I am listening.', 'It is off by an hour.']);
  assert.deepEqual(await heard('[voice] Fix it where the page reads it.'), {});
  spoken(['Hi. I am listening.', 'It is off by an hour.', 'Fixed.']);
  assert.deepEqual(await lines(), [chatLine('Hi. I am listening.'), micLine('Look at the tide table.'), chatLine('It is off by an hour.'), micLine('Fix it where the page reads it.'), chatLine('Fixed.')]);
});

test('0035 claim 1: a full list of spoken lines that drops its first one adds only the new one', async () => {
  const { spoken, heard, lines } = await holding();
  const twenty = Array.from({ length: 20 }, (_, n) => `Line ${n}.`);
  spoken(twenty);
  await heard('[voice] next');
  spoken([...twenty.slice(1), 'Line 20.']);
  const got = await lines();
  assert.equal(got.length, 22);
  assert.deepEqual(got.slice(-2), [micLine('next'), chatLine('Line 20.')]);
});

test('0035 claim 1: what was said before this voice started is not in the list', async () => {
  const { spoken, run, mod, lines } = await holding();
  spoken(['From an earlier voice.']);
  await mod({ started: { session: CHAT } });
  writeFileSync(join(run, 'spoken'), SPOKEN(['From an earlier voice.', 'Hello again.']));
  assert.deepEqual(await lines(), [chatLine('Hello again.')]);
});

test('0035 claim 2: the tag says who said a line and where, and a broken tag is a mic line with its whole text', async () => {
  const { heard, lines } = await holding();
  await heard('[voice] from the room');
  await heard('[voice from the owner on "Pixel 8"] from my phone');
  await heard('[voice from Sam Lee-Ward on "Sam 2"] the table comes from the office');
  await heard('[voice from <b>x</b> on "p"] broken');
  await heard('no tag at all');
  assert.deepEqual(await lines(), [
    micLine('from the room'),
    { from: 'phone', who: 'You', phone: 'Pixel 8', text: 'from my phone' },
    { from: 'phone', who: 'Sam Lee-Ward', phone: 'Sam 2', text: 'the table comes from the office' },
    micLine('[voice from <b>x</b> on "p"] broken'),
    micLine('no tag at all'),
  ]);
});

test('0034 claim 14: with the owner\'s display name set, the owner\'s lines show it marked (host) in place of You, and no one else\'s change', async () => {
  const { heard, lines, page } = await holding();
  await heard('[voice] from the room');
  await heard('[voice from the owner on "Pixel 8"] from my phone');
  await heard('[voice from Sam on "Sam 2"] from the office');
  await heard('[voice from -Maya on "P"] a tag the page cannot read');
  assert.equal((await page.call('voice_multiplayer', { owner: 'Ali' })).data.owner, 'Ali');
  assert.deepEqual(await lines(), [
    { from: 'mic', who: 'Ali (host)', text: 'from the room' },
    { from: 'phone', who: 'Ali (host)', phone: 'Pixel 8', text: 'from my phone' },
    { from: 'phone', who: 'Sam', phone: 'Sam 2', text: 'from the office' },
    { from: 'mic', who: 'You', text: '[voice from -Maya on "P"] a tag the page cannot read' },
  ], 'a guest\'s tag that does not parse never shows as (host)');
  await page.call('voice_multiplayer', { owner: '' });
  assert.deepEqual((await lines()).map(line => line.who), ['You', 'You', 'Sam', 'You'], 'with none set, as before');
});

test('0035 S3.4: the list keeps the newest 40 lines, each cut at 4,000 characters', async () => {
  const { heard, lines } = await holding();
  for (let n = 0; n < 45; n++) await heard(`[voice] ${n}`);
  await heard(`[voice] ${'x'.repeat(5000)}`);
  const got = await lines();
  assert.equal(got.length, 40);
  assert.equal(got[0].text, '6');
  assert.equal(got.at(-1).text.length, 4000);
});

test('0035 claim 5: a heard call from another connection that names the holder\'s chat is refused, and its words reach no list', async () => {
  const { heard, lines, service, stranger } = await holding();
  await heard('[voice] mine');
  const other = await stranger();
  const refused = await other({ heard: { session: CHAT, text: '[voice] planted' } });
  assert.deepEqual(refused, { refused: SEAT_REFUSALS.holder });
  assert.deepEqual(await other({ heard: { session: CHAT, ended: true } }), { refused: SEAT_REFUSALS.holder });
  assert.deepEqual(await heard('[voice] also planted', OTHER), { refused: SEAT_REFUSALS.holder });
  assert.deepEqual(await lines(), [micLine('mine')]);
  assert.equal(service.voice.heardCount(), 1);
});

test('0035 S3.9, claim 11: with no holder a heard line gets no holder, the holder\'s started takes it, and each refusal logs one line with no word or chat', async () => {
  const served = await serve();
  const { mod, signIn, on, place } = served;
  on();
  // A service that has started again: a page is open, and nobody holds voice.
  await mod({ open: { session: CHAT } });
  const page = await signIn();
  assert.deepEqual(await mod({ heard: { session: CHAT, text: '[voice] SAID-BEFORE-STARTED' } }), { refused: SEAT_REFUSALS.noHolder });
  assert.equal(NO_HOLDER, SEAT_REFUSALS.noHolder, "the relay's copy, which it compares the answer with");
  assert.equal((await page.call('voice_view')).data.lines, undefined);
  assert.deepEqual(await mod({ started: { session: CHAT } }), { isThere: true });
  assert.deepEqual(await mod({ heard: { session: CHAT, text: '[voice] again' } }), {});
  assert.deepEqual((await page.call('voice_view')).data.lines, [micLine('again')]);
  // The other order: a page the holder opens after its `started`.
  await mod({ open: { session: CHAT } });
  assert.deepEqual((await (await signIn()).call('voice_view')).data.lines, [micLine('again')]);
  assert.deepEqual(await mod({ heard: { session: OTHER, text: '[voice] SAID-BY-ANOTHER' } }), { refused: SEAT_REFUSALS.holder });
  const log = readFileSync(join(place.folder, 'service.log'), 'utf8');
  assert.equal(log.match(/voice heard/g)?.length, 2, 'one line for each refusal');
  for (const kept of ['SAID-', CHAT, OTHER]) assert.ok(!log.includes(kept), kept);
});

test('0035 S6, the restart check: a real service restarts on its address, the relay takes voice back, and a page opened again shows the next line', async () => {
  const served = await serve();
  const { place, signIn, on, web } = served;
  on();
  /** The relay's own decision (sendHeard) over a real connection, each answer read as the mod reads it (browserAnswer). */
  let who = served.who;
  const order = [];
  const ask = async voice => {
    order.push(voice === 'started' ? 'started' : `heard ${voice.text}`);
    const engine = { config: work, voice: voice === 'started' ? { started: { session: CHAT } } : { heard: { session: CHAT, ...voice } } };
    return toldOf(browserAnswer({ content: [{ type: 'text', text: await who.call('status', { engine }) }] }));
  };
  const relay = text => sendHeard(ask, text, () => true);
  assert.equal(await ask('started'), true);
  assert.deepEqual(await served.mod({ open: { session: CHAT } }), { said: VOICE_PAGE_SAYS.opened });
  const before = await signIn();
  await relay('[voice] before the restart');
  assert.deepEqual((await before.call('voice_view')).data.lines, [micLine('before the restart')]);

  // The restart: the service ends, and a new one takes the same address. The mod connects again.
  who.close?.();
  await served.service.close();
  const service = await startService({ place, version: '0.0.2', settings: DEFAULTS, web, home: place.folder });
  who = await connect(place, { folder: work });
  open.push(() => (who.close?.(), service.close()));
  await assert.rejects(before.call('voice_view'), 'the page that was open has ended with the service');

  order.length = 0;
  await relay('[voice] after the restart');
  assert.deepEqual(order, ['heard [voice] after the restart', 'started', 'heard [voice] after the restart']);
  // The owner opens the page again from the chat.
  assert.deepEqual(JSON.parse(await who.call('status', { engine: { config: work, voice: { open: { session: CHAT } } } })), { said: VOICE_PAGE_SAYS.opened });
  const again = await signIn();
  assert.deepEqual((await again.call('voice_view')).data.lines, [micLine('after the restart')], 'lines from before the restart are gone with its memory');
  order.length = 0;
  await relay('[voice] and the next');
  assert.deepEqual(order, ['heard [voice] and the next'], 'once voice is held, a line goes once');
  assert.deepEqual((await again.call('voice_view')).data.lines, [micLine('after the restart'), micLine('and the next')]);
  const log = readFileSync(join(place.folder, 'service.log'), 'utf8');
  assert.equal(log.match(/voice heard/g)?.length, 1, 'the one refused line');
  for (const kept of ['before the restart', 'after the restart', 'and the next', CHAT]) assert.ok(!log.includes(kept), kept);
});

test('0035 claim 5: a page opened by the holder gets no lines once another chat has started voice', async () => {
  const { heard, lines, page, stranger, service } = await holding();
  await heard('[voice] before');
  assert.equal((await lines()).length, 1);
  await (await stranger())({ started: { session: OTHER } });
  const { data } = await page.call('voice_view');
  assert.equal(data.lines, undefined);
  assert.equal(data.heard, '');
  assert.equal(service.voice.heardCount(), 0, 'a new holder empties the list');
});

test('0035 claim 5: a page that another chat opened gets no lines, and one the holder opens again does', async () => {
  const { heard, signIn, mod, stranger } = await holding();
  await heard('[voice] words');
  const other = await stranger();
  await other({ open: { session: OTHER } });
  const theirs = await signIn();
  assert.equal((await theirs.call('voice_view')).data.lines, undefined);
  await other({ open: { session: CHAT } });
  const named = await signIn();
  assert.equal((await named.call('voice_view')).data.lines, undefined, 'a page asked for on another connection, in the holder\'s name');
  await mod({ open: { session: CHAT } });
  const mine = await signIn();
  assert.deepEqual((await mine.call('voice_view')).data.lines, [micLine('words')]);
});

test('0035 claim 6: the list is empty after ended, after a new start in the same chat, and when no listener is found', async () => {
  const { heard, mod, on, off, page, service } = await holding();
  await heard('[voice] one');
  assert.equal(service.voice.heardCount(), 1);
  assert.deepEqual(await mod({ heard: { session: CHAT, ended: true } }), {});
  assert.equal(service.voice.heardCount(), 0);
  await heard('[voice] stop');
  assert.equal(service.voice.heardCount(), 0, 'a line the relay sends after its end, while the mic is still there, is kept nowhere');
  await mod({ started: { session: CHAT } });
  await heard('[voice] two');
  assert.equal(service.voice.heardCount(), 1);
  await mod({ started: { session: CHAT } });
  assert.equal(service.voice.heardCount(), 0);
  await heard('[voice] three');
  off();
  await page.call('voice_view');
  assert.equal(service.voice.heardCount(), 0);
  on();
  await heard('[voice] four');
  off();
  await heard('[voice] five');
  assert.equal(service.voice.heardCount(), 0, 'a heard call with no listener keeps nothing');
});

test('0035 S3.4: no engine.voice answer holds a heard word', async () => {
  const { heard, mod, service } = await holding();
  // Each call is made while the list holds the word, `started` (which empties it) last.
  for (const voice of [{ isThere: { session: CHAT } }, { open: { session: CHAT, isInPane: true } }, { heard: { session: CHAT, text: 7 } }, { heard: { session: CHAT } }, { heard: { session: CHAT, text: '[voice] again' } }, { started: { session: CHAT } }]) {
    assert.deepEqual(await heard('[voice] the word is marmalade'), {});
    assert.ok(service.voice.heardCount() > 0);
    assert.ok(!JSON.stringify(await mod(voice)).includes('marmalade'), JSON.stringify(voice));
  }
});

test('0035 claim 4: an error inside the heard path leaves no heard word in any file the service writes', async t => {
  const { heard, place } = await holding();
  const marker = 'MARKER-ON-A-HEARD-LINE';
  const slice = String.prototype.slice;
  t.mock.method(String.prototype, 'slice', function (...args) {
    if (args[0] === 0 && args[1] === 4000 && slice.call(this, 0).includes(marker)) throw new Error(`could not cut ${this}`);
    return slice.apply(this, args);
  });
  let answer;
  try {
    answer = await heard(`[voice] ${marker}`);
  } finally {
    t.mock.restoreAll();
  }
  assert.ok(answer.refused, 'the error was forced');
  assert.ok(!JSON.stringify(answer).includes(marker));
  const found = [];
  const look = folder => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) look(path);
      else if (entry.isFile() && readFileSync(path, 'latin1').includes(marker)) found.push(path);
    }
  };
  look(place.folder);
  assert.match(readFileSync(join(place.folder, 'service.log'), 'utf8'), /voice heard/, 'the failure itself is logged');
  assert.deepEqual(found, []);
});

test('0035 S3.5: the service\'s copy of addedTo counts as the page does', () => {
  const full = Array.from({ length: 20 }, (_, n) => String(n));
  const cases = [
    [[], [], 0],
    [[], ['a'], 1],
    [['a'], ['a'], 0],
    [['a'], ['a', 'b'], 1],
    [['a', 'b'], ['a', 'b', 'c', 'd'], 2],
    [full, [...full.slice(1), '20'], 1],
    [full, [...full.slice(3), 'x', 'y', 'z'], 3],
    [['a', 'b', 'c'], ['z'], 1],
    [['a', 'a'], ['a', 'a', 'a'], 1],
  ];
  for (const [before, after, added] of cases) assert.equal(addedTo(before, after), added, `${before} -> ${after}`);
});
