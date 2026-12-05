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
import { VOICE_PAGE_SAYS } from '../service/words.ts';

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
  assert.deepEqual({ ...data, mic: { ...data.mic, stamp: 0 } }, { state: 'on', mic: { stamp: 0, word: 'hearing', digits: DIGITS, voice: 'muted' }, heard: '', said: ['Two tests failed.'], missed: [], notices: [] });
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

test('S5: off Windows nothing opens, and the answer says so', async () => {
  const { mod, links } = await serve({ platform: 'darwin' });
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
