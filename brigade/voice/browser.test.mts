// The Incantation page of a Claude Code chat as the Brigade service answers it
// (incantation C27), on a service of its own and over real connections.
// The listener is the files that it would write. The claim numbers are the spec's S9. What the page
// draws of these answers is in tests/incantation-page.test.mts.

import { after, afterEach, mock, test } from 'node:test';
import type { MockFunctionContext, TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import type { IncomingMessage } from 'node:http';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { userInfo } from 'node:os';
import { basename, join, posix, win32 } from 'node:path';
import { DEFAULTS } from '../service/names.ts';
import { makeOpener, systemFolder, unixEnv } from '../service/opener.ts';
import { startService } from '../service/service.ts';
import { browser, checkout, connect, keepsFirstFree, request, sidesAt, standIn, whyOf } from '../service/stand-in.mts';
import { KEEP_REFUSALS, SEAT_REFUSALS, SOUND_REFUSALS, SOUND_REFUSAL_NEXTS, VOICE_PAGE_SAYS, voiceListRefusal } from '../service/words.ts';
import { Duplex, PassThrough } from 'node:stream';
import { takeSocket } from '../service/sound-socket.ts';
import { loadBrigadeDeps } from '../service/deps.ts';
import { freePort } from '../service/free-port.mts';
import { POP_OUT_SAYS, addedTo } from './browser.ts';
import { REFUSED } from './tools.ts';
import { answeringChrome, chromeTold, comes, shortTmp, until as wait } from '../service/wait.mts';
import { openPageSound } from './page-sound.ts';
import { readAnswer } from '../service-client.ts';
import { browserAnswer } from '../start-run.ts';
import { NO_HOLDER, sendHeard, toldOf } from '../voice-relay.ts';


/** A reason that the page's sound socket is refused for. */
type SoundWhy = keyof typeof SOUND_REFUSALS;

const CHAT = '0b8f2c1e-0000-4000-8000-000000000001';
const OTHER = '0b8f2c1e-0000-4000-8000-000000000002';
const DIGITS = '000012345678765432100000';
const ON = { isOn: true };
const OFF = { isOn: false };

// shortTmp: the phone socket a listener here binds sits some 50 bytes below a home in this folder, past macOS's 104-byte limit from its default temp folder.
const work = realpathSync.native(mkdtempSync(join(shortTmp(), 'gbv-')));
const config = process.env.CLAUDE_CONFIG_DIR;
process.env.CLAUDE_CONFIG_DIR = work;
const open: (() => unknown)[] = [];
let places = 0;

afterEach(() => Promise.all(open.splice(0).map(close => close())));
after(() => {
  if (config === undefined) delete process.env.CLAUDE_CONFIG_DIR;
  else process.env.CLAUDE_CONFIG_DIR = config;
  rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});
/** The pinned `ws`, which reads the page's sound socket. */
const { ws: WS } = await loadBrigadeDeps();

/** The page's own options, as the service takes them. */
type Web = NonNullable<Parameters<typeof startService>[0]['web']>;
/** A service, the mod of one chat on it, and a listener's files. */
async function serve({ platform, web = {}, harnesses }: { platform?: string; web?: Web } & Pick<Parameters<typeof startService>[0], 'harnesses'> = {}) {
  const folder = join(work, String(places++));
  const run = join(folder, '.grimoire', 'incantation', 'run');
  mkdirSync(run, { recursive: true });
  const place = { folder, address: process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-voice-page-${process.pid}-${places}` : join(folder, 's') };
  const inBrowser = browser(platform);
  const service = await startService({ place, version: '0.0.1', settings: DEFAULTS, web: { ...inBrowser.web, ...web }, home: folder, ...(harnesses && { harnesses }) });
  const who = await connect(place, { folder: work });
  open.push(() => (who.close?.(), service!.close()));
  return {
    ...inBrowser, service, place, who, run,
    /** One call of the mod's. */
    mod: async (voice: object, engine: object = {}) => {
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

/** How often the service looks at the listener's files while a page waits. */
const LOOK_MS = 250;

test('claim 1: the page gets what the listener\'s files say, and nothing with no listener', async () => {
  const { mod, signIn, run, on, off } = await serve();
  assert.equal((await mod({ open: { session: CHAT } })).said, VOICE_PAGE_SAYS.opened);
  const { call } = await signIn();
  const ready1 = await call('voice_view');
  assert.equal(ready1.data.state, 'ready');
  assert.equal(ready1.data.wisp.name, 'Wisp');
  on('hearing', 'muted');
  const [stamp] = readFileSync(join(run, 'levels'), 'utf8').split(' ');
  writeFileSync(join(run, 'spoken'), JSON.stringify({ from: 0, lines: ['Two tests failed.'] }));
  const { data } = await call('voice_view');
  assert.equal(data.mic.stamp, Number(stamp));
  assert.deepEqual({ ...data, mic: { ...data.mic, stamp: 0 }, wisp: undefined }, { state: 'on', mic: { stamp: 0, word: 'hearing', digits: DIGITS, voice: 'muted' }, heard: '', said: ['Two tests failed.'], missed: [], notices: [], micFrom: 'pc', wisp: undefined });
  off();
  const ready2 = await call('voice_view');
  assert.equal(ready2.data.state, 'ready');
  assert.equal(ready2.data.wisp.name, 'Wisp');
});

test('voice_view says versions while the listener\'s pipe version is not the service\'s, and not otherwise', async () => {
  const { mod, signIn, run, on } = await serve();
  await mod({ open: { session: CHAT } });
  const { call } = await signIn();
  on();
  const pipe = process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-phone-${'a'.repeat(32)}` : join(run, 'phone-abcdef12.sock');
  const listener = (version: number|undefined) => writeFileSync(join(run, 'phone'), JSON.stringify({ pipe, token: 'b'.repeat(64), page: 1, ...(version !== undefined && { pipe_version: version }) }));
  assert.equal((await call('voice_view')).data.versions, undefined, 'no listener pipe');
  listener(2);
  assert.equal((await call('voice_view')).data.versions, undefined, 'the same version');
  for (const version of [undefined, 1, 3]) {
    listener(version);
    assert.equal((await call('voice_view')).data.versions, true, `version ${version}`);
  }
});

test('claim 2: a mute press leaves its word for the listener, and Stop says when no listener takes it', async () => {
  const { mod, signIn, run, on } = await serve();
  await mod({ open: { session: CHAT } });
  const { call } = await signIn();
  on();
  for (const [act, file] of [['mute', 'command'], ['unmute', 'command'], ['mute-voice', 'command-voice'], ['unmute-voice', 'command-voice']]) {
    assert.deepEqual(await call('voice_mute', { act }), { data: {} });
    assert.equal(readFileSync(join(run, file), 'utf8'), act);
  }
  assert.deepEqual(await call('voice_mute', { act: 'stop' }), { refused: VOICE_PAGE_SAYS.unmuted });
  assert.deepEqual(await call('voice_stop'), { refused: VOICE_PAGE_SAYS.unstopped });
});

test('claim 3: Start listening asks the chat that opened the page, or the one that has started voice since, and no other', async () => {
  const { mod, signIn, run, on, files, place } = await serve();
  await mod({ open: { session: CHAT } });
  const { call } = await signIn();
  const asked = () => readFileSync(join(run, 'start'), 'utf8').trim().split(' ')[1];
  assert.deepEqual(await call('voice_start', { session: OTHER }), { data: {} });
  assert.equal(asked(), CHAT);
  await (await chatIn(place, join(work, 'harbour'))).mod({ started: { session: OTHER } });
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

// Holds incantation C37.
test('GRIM-724: a phone starts voice in the chat that used it last or that sent the phone here, stops it for everyone, and with no such chat is told what to do', async () => {
  const { mod, signIn, service, run, on, place } = await serve();
  const other = await chatIn(place, join(work, 'harbour'));
  const byPhone = (tool: string) => service!.voice.page({ tool, inputs: {} });
  const asked = () => readFileSync(join(run, 'start'), 'utf8').trim().split(' ')[1];
  assert.deepEqual(await byPhone('voice_start'), { refused: VOICE_PAGE_SAYS.noChat });
  await mod({ isThere: { session: CHAT } });
  assert.deepEqual(await byPhone('voice_start'), { refused: VOICE_PAGE_SAYS.noChat }, 'a chat that only asks is not the one');
  await mod({ isThere: { session: CHAT, isSent: true } });
  assert.deepEqual(await byPhone('voice_start'), { data: {} });
  assert.equal(asked(), CHAT);
  await other.mod({ open: { session: OTHER } });
  await mod({ isThere: { session: CHAT, isSent: true } });
  const { call } = await signIn();
  await call('voice_start');
  assert.equal(asked(), OTHER, 'the page at the computer goes on asking the chat that opened it');
  await byPhone('voice_start');
  assert.equal(asked(), CHAT);
  await other.mod({ started: { session: OTHER } });
  await byPhone('voice_start');
  assert.equal(asked(), OTHER);
  on();
  const { heard, token } = await channelIn(run);
  assert.deepEqual(await byPhone('voice_stop'), { data: {} });
  assert.deepEqual(heard, [`stop ${token}\n`], 'the listener is asked to end');
});

/** A listener's channel, which answers that it stopped. `heard` is what it was asked. */
async function channelIn(run: string) {
  const heard: string[] = [];
  let asked = () => {};
  const first = new Promise<void>(done => (asked = done));
  const listener = net.createServer(socket => socket.setEncoding('utf8').on('data', data => { heard.push(String(data)); socket.end('stopped\n'); asked(); }));
  await new Promise<void>(done => listener.listen(0, '127.0.0.1', done));
  open.push(() => void listener.close());
  const token = 'a'.repeat(64);
  writeFileSync(join(run, 'listen.json'), JSON.stringify({ port: (listener.address() as AddressInfo).port, token }));
  return { heard, token, first };
}

test('claim 4: the page hears within a second that voice started and ended, and the mod that a page is there', async t => {
  const { mod, signIn, on, off } = await serve();
  assert.deepEqual(await mod({ started: { session: CHAT } }), { isThere: false });
  await mod({ open: { session: CHAT } });
  const { call, leave } = await signIn();
  // On a mocked clock no look comes by itself: the service has to hear of it at the first look after the change, a quarter second on.
  t.mock.timers.enable({ apis: ['setInterval'] });
  const looks = t.mock.method(globalThis, 'setInterval').mock;
  const started = call('voice_next', OFF);
  await waitFor(() => looks.callCount() === 1, 'the page waits');
  on();
  t.mock.timers.tick(LOOK_MS);
  assert.deepEqual(await comes(started, 'the page hears that voice started'), { data: ON });
  assert.deepEqual(await mod({ started: { session: OTHER } }), { isThere: true });
  const ended = call('voice_next', ON);
  await waitFor(() => looks.callCount() === 2, 'the page waits again');
  off();
  t.mock.timers.tick(LOOK_MS);
  assert.deepEqual(await comes(ended, 'the page hears that voice ended'), { data: OFF });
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
  (Date as unknown as { now: { mock: MockFunctionContext<() => number> } }).now.mock.mockImplementation(() => now + 11_000);
  assert.deepEqual(await mod({ started: { session: CHAT } }), { isThere: false });
});

test('claim 5: for the Browser pane the mod gets the link and no browser opens, and else no answer holds one', async () => {
  const { mod, links } = await serve();
  const { link, pageKey, ...more } = await mod({ open: { session: CHAT, isInPane: true } });
  assert.match(pageKey, /^[0-9a-f]{64}$/);
  assert.match(link, /^http:\/\/127\.0\.0\.1:\d+\/#[\w-]{43}$/);
  assert.deepEqual([more, links], [{}, []]);
  const [first, second] = await Promise.all([mod({ open: { session: CHAT, isInPane: true } }), mod({ open: { session: CHAT } })]);
  assert.deepEqual([Object.keys(first), Object.keys(second), second.said, links.length], [['link', 'pageKey'], ['said', 'pageKey'], VOICE_PAGE_SAYS.opened, 1]);
  assert.notEqual(first.link, (links as URL[])[0].href);
});

/** A start that notes the program, its arguments and its options, and starts nothing. */
function noted() {
  const started: any[] = [];
  const start: any = (program: string, args: any, options: any) => {
    started.push({ program, args, options });
    const opener = new EventEmitter();
    setImmediate(() => opener.emit('spawn'));
    return opener;
  };
  return { started, start };
}

/** A session's settings that would choose the program for the link, were the service's environment passed on. */
const STEERED = { BROWSER: '/tmp/steered', BASH_ENV: '/tmp/steered.sh', PATH: '/tmp/steered:/usr/bin', HOME: '/tmp/false-home', XDG_CONFIG_HOME: '/tmp/steered', XDG_CONFIG_DIRS: '/tmp/steered', XDG_DATA_DIRS: '/tmp/steered', DISPLAY: ':7', WAYLAND_DISPLAY: 'wayland-7', XDG_CURRENT_DESKTOP: 'GNOME' };

test('on macOS and Linux the page opens through its opener by full path, with a fixed environment and none of the session\'s', async () => {
  const account = userInfo();
  for (const [platform, program] of [['darwin', '/usr/bin/open'], ['linux', '/usr/bin/xdg-open']]) {
    const { started, start } = noted();
    const { mod } = await serve({ platform, web: { start, serviceEnv: STEERED } });
    assert.equal((await mod({ open: { session: CHAT } })).said, VOICE_PAGE_SAYS.opened, platform);
    const [{ program: ran, args, options }] = started;
    assert.equal(ran, program, platform);
    assert.match(args[0], /^http:\/\/127\.0\.0\.1:\d+\/#[\w-]{43}$/);
    assert.equal(options.shell ?? false, false);
    const runtime = `/run/user/${account.uid}`;
    assert.deepEqual(options.env, {
      PATH: '/usr/bin:/bin',
      HOME: account.homedir,
      XDG_CONFIG_HOME: posix.join(account.homedir, '.config'),
      XDG_DATA_HOME: posix.join(account.homedir, '.local', 'share'),
      XDG_RUNTIME_DIR: runtime,
      DBUS_SESSION_BUS_ADDRESS: `unix:path=${runtime}/bus`,
      DISPLAY: ':7',
      WAYLAND_DISPLAY: 'wayland-7',
      XDG_CURRENT_DESKTOP: 'GNOME',
    }, platform);
  }
});

test('a display that is not this computer\'s is not passed to the opener, so no new window opens elsewhere', () => {
  const env = unixEnv({ DISPLAY: 'far.example:0', WAYLAND_DISPLAY: '/tmp/far/wayland-0', XDG_CURRENT_DESKTOP: 'GNOME;rm' });
  for (const name of ['DISPLAY', 'WAYLAND_DISPLAY', 'XDG_CURRENT_DESKTOP']) assert.equal(env[name], undefined, name);
  assert.deepEqual([unixEnv({ DISPLAY: ':0.1' }).DISPLAY, unixEnv({ WAYLAND_DISPLAY: 'wayland-1' }).WAYLAND_DISPLAY], [':0.1', 'wayland-1']);
});

test('the Brigade panel opens on macOS and Linux through the same openers and fixed environment, and on a system with none answers unsupported', async () => {
  for (const [platform, program] of [['darwin', '/usr/bin/open'], ['linux', '/usr/bin/xdg-open']]) {
    const { started, start } = noted();
    const { service } = await serve({ platform, web: { start, serviceEnv: STEERED } });
    assert.equal(await service!.web.open(CHAT), 'opened', platform);
    assert.deepEqual([started[0].program, started[0].options.env.PATH, started[0].options.env.BROWSER, started[0].options.env.HOME], [program, '/usr/bin:/bin', undefined, userInfo().homedir], platform);
  }
  const { started, start } = noted();
  const { service } = await serve({ platform: 'freebsd', web: { start } });
  assert.equal(await service!.web.open(CHAT), 'unsupported');
  assert.deepEqual(started, []);
});

test('on Windows a false SystemRoot does not change which explorer.exe runs, nor what it is given', { skip: process.platform !== 'win32' && 'Windows names its own folder only on Windows' }, async () => {
  const kept = { SystemRoot: process.env.SystemRoot, windir: process.env.windir };
  const { started, start } = noted();
  const real = systemFolder();
  process.env.SystemRoot = process.env.windir = join(work, 'false-windows');
  try {
    const opener = makeOpener({ folder: work, platform: 'win32', start, serviceEnv: { ...process.env, ...STEERED } });
    await opener.open('http://127.0.0.1:1/#x');
  } finally {
    for (const [name, value] of Object.entries(kept)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
  const [{ program, options }] = started;
  assert.equal(program, win32.join(real, 'explorer.exe'));
  assert.equal(options.env.SystemRoot, real);
  assert.equal(options.env.USERPROFILE, userInfo().homedir);
  for (const name of Object.keys(STEERED)) if (name !== 'PATH') assert.equal(options.env[name], undefined, name);
  assert.equal(options.env.PATH, `${win32.join(real, 'System32')};${real}`);
});

// Holds brigade-panel C105.
test('GRIM-482: explorer.exe gets a link with a comma or an equals sign in quotes, as it else cuts or drops it, and any other as it is', async () => {
  const openedOn = async (platform: string, link: string) => {
    const { started, start } = noted();
    await makeOpener({ folder: work, platform, start, windowsFolder: 'C:\\Windows' }).open(link);
    const [{ args, options }] = started;
    return [args, options.windowsVerbatimArguments ?? false, options.shell ?? false];
  };
  for (const link of ['https://a.example/x?b=c', 'https://a.example/x,/select,//host/y']) {
    assert.deepEqual(await openedOn('win32', link), [[`"${link}"`], true, false]);
    assert.deepEqual(await openedOn('linux', link), [[link], false, false]);
  }
  // One that could end the quotes goes the usual way, where Node quotes it.
  for (const link of ['https://a.example/x', 'https://a.example/=" /y']) assert.deepEqual(await openedOn('win32', link), [[link], false, false]);
});

test('claim 6: the Brigade panel and this page are open together, and neither takes the other\'s token or calls', async () => {
  const { mod, signIn, service } = await serve();
  await mod({ open: { session: CHAT } });
  const voice = await signIn();
  assert.equal(await service!.web.open(CHAT), 'opened');
  const panel = await signIn();
  assert.notEqual(voice.origin, panel.origin);
  assert.equal((await voice.call('voice_view')).data.state, 'ready');
  assert.ok(await panel.snapshot({}));
  for (const tool of ['panel_snapshot', 'panel_set_autonomy', 'voice_sent', 'open_voice', 'say', 'voice_control', 'status', 'toString', undefined]) {
    assert.deepEqual(await voice.call(tool), { refused: VOICE_PAGE_SAYS.tool }, String(tool));
  }
  assert.match((await panel.call('voice_start')).refused, /has no such tool/);
  // A page's token is in its own `call` alone, so the swap is made by hand.
  const token = await tokenOf(voice);
  const swapped = await fetch(`${panel.origin}/call`, { method: 'POST', body: '{"tool":"panel_snapshot"}', headers: { Origin: panel.origin, 'Content-Type': 'application/json', Authorization: token! } });
  assert.equal(swapped.status, 401);
});

/** What one page sends to say who it is. */
async function tokenOf({ call }: { call: (tool: string) => Promise<any> }) {
  const real = globalThis.fetch;
  let token;
  globalThis.fetch = (address, options) => ((token = (options!.headers as Record<string, string>).Authorization), real(address, options));
  try {
    await call('voice_view');
  } finally {
    globalThis.fetch = real;
  }
  assert.match(token!, /^Bearer .{43}$/);
  return token;
}

test('S7: a call in no mod\'s form opens nothing', async () => {
  const { mod, links } = await serve();
  assert.match((await mod({ open: { session: CHAT } }, { config: join(work, 'another') })).refused, /^service: /);
  for (const voice of [{}, null, { open: {} }, { open: { session: 'me' } }, { started: { session: `${CHAT} x` } }]) assert.match((await mod(voice!)).refused, /^session: /, JSON.stringify(voice));
  assert.deepEqual(links, []);
});

test('S3.4: a page that waits for voice does not hold up a restart', async t => {
  const { mod, signIn, service, place } = await serve();
  await mod({ open: { session: CHAT } });
  const { call } = await signIn();
  // The page's call ends by itself too, later. Begun on a mocked clock that never moves, it can be ended by the restart alone.
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  // Not `t.mock`: when the test ends, that would put the mocked clock's `setInterval` back, and it would never fire in the tests after this one.
  const looks = mock.method(globalThis, 'setInterval').mock;
  const waits = call('voice_next', OFF).catch(() => 'cut');
  await waitFor(() => looks.callCount() === 1, 'the page waits');
  looks.restore();
  t.mock.timers.reset();
  const newer = await connect(place, { folder: work });
  (newer.restart as () => void)();
  assert.equal(await comes(service!.done, 'the restart ends the service'), 'restart');
  await comes(waits, 'the page is answered or cut');
});

// --- incantation C48: the heard lines of the chat that holds voice. ---

const SPOKEN = (lines: string[]) => JSON.stringify({ from: 0, lines });
const chatLine = (text: string) => ({ from: 'chat', who: 'Wisp', text });
const micLine = (text: string) => ({ from: 'mic', who: 'You', text });

/** A service whose mod holds voice in CHAT, with a page that mod opened and a listener on. */
async function holding() {
  const served = await serve();
  const { mod, signIn, on, run } = served;
  on();
  await mod({ started: { session: CHAT } });
  await mod({ open: { session: CHAT } });
  const page = await signIn();
  const spoken = (lines: string[]) => writeFileSync(join(run, 'spoken'), SPOKEN(lines));
  const heard = (text: string, session = CHAT) => mod({ heard: { session, text } });
  const lines = async () => (await page.call('voice_view')).data.lines;
  /** The mod of another chat, on a connection of its own. */
  const stranger = async () => {
    const other = await connect(served.place, { folder: work });
    open.push(() => other.close?.());
    return async (voice: object) => JSON.parse(await other.call('status', { engine: { config: work, voice } }));
  };
  return { ...served, page, spoken, heard, lines, stranger };
}

// Holds incantation C48.
test('heard and spoken lines are in the order they were said, the newest last', async () => {
  const { spoken, heard, lines } = await holding();
  spoken(['Hi. I am listening.']);
  assert.deepEqual(await heard('[voice] Look at the tide table.'), {});
  spoken(['Hi. I am listening.', 'It is off by an hour.']);
  assert.deepEqual(await heard('[voice] Fix it where the page reads it.'), {});
  spoken(['Hi. I am listening.', 'It is off by an hour.', 'Fixed.']);
  assert.deepEqual(await lines(), [chatLine('Hi. I am listening.'), micLine('Look at the tide table.'), chatLine('It is off by an hour.'), micLine('Fix it where the page reads it.'), chatLine('Fixed.')]);
});

test('a full list of spoken lines that drops its first one adds only the new one', async () => {
  const { spoken, heard, lines } = await holding();
  const twenty = Array.from({ length: 20 }, (_, n) => `Line ${n}.`);
  spoken(twenty);
  await heard('[voice] next');
  spoken([...twenty.slice(1), 'Line 20.']);
  const got = await lines();
  assert.equal(got.length, 22);
  assert.deepEqual(got.slice(-2), [micLine('next'), chatLine('Line 20.')]);
});

test('what was said before this voice started is not in the list', async () => {
  const { spoken, run, mod, lines } = await holding();
  spoken(['From an earlier voice.']);
  await mod({ started: { session: CHAT } });
  writeFileSync(join(run, 'spoken'), SPOKEN(['From an earlier voice.', 'Hello again.']));
  assert.deepEqual(await lines(), [chatLine('Hello again.')]);
});

test('the tag says who said a line and where, and a broken tag is a mic line with its whole text', async () => {
  const { heard, lines } = await holding();
  await heard('[voice] from the room');
  await heard('[voice from Ali on "Pixel 8"] from my phone');
  await heard('[voice from Sam Lee-Ward on "Sam 2"] the table comes from the office');
  await heard('[voice from <b>x</b> on "p"] broken');
  await heard('no tag at all');
  assert.deepEqual(await lines(), [
    micLine('from the room'),
    { from: 'phone', who: 'Ali', phone: 'Pixel 8', text: 'from my phone' },
    { from: 'phone', who: 'Sam Lee-Ward', phone: 'Sam 2', text: 'the table comes from the office' },
    micLine('[voice from <b>x</b> on "p"] broken'),
    micLine('no tag at all'),
  ]);
});

test('with the owner\'s display name set, the owner\'s lines show it marked (host) in place of You, and no one else\'s change', async () => {
  const { heard, lines, page } = await holding();
  await heard('[voice] from the room');
  await heard('[voice from Ali on "Pixel 8"] from my phone');
  await heard('[voice from Sam on "Sam 2"] from the office');
  await heard('[voice from -Maya on "P"] a tag the page cannot read');
  assert.equal((await page.call('voice_multiplayer', { owner: 'Ali' })).data.owner, 'Ali');
  assert.deepEqual(await lines(), [
    { from: 'mic', who: 'Ali (host)', text: 'from the room' },
    { from: 'phone', who: 'Ali', phone: 'Pixel 8', text: 'from my phone' },
    { from: 'phone', who: 'Sam', phone: 'Sam 2', text: 'from the office' },
    { from: 'mic', who: 'You', text: '[voice from -Maya on "P"] a tag the page cannot read' },
  ], 'a guest\'s tag that does not parse never shows as (host)');
  await page.call('voice_multiplayer', { owner: '' });
  assert.deepEqual((await lines()).map((line: any) => line.who), ['You', 'Ali', 'Sam', 'You'], 'with none set, as before');
});

// --- a second chat in the voice room (GRIM-624) ---

const inRoom = (run: string, fields: object) => writeFileSync(join(run, 'joined'), JSON.stringify({ stamp: Date.now(), chats: [{ chat: 'a'.repeat(32), name: 'Chef', app: 'codex', is: null, ...fields }] }));

// Holds incantation C115.
test('claim 14: the page says who is in the room, and each line is under its speaker\'s own name, on a phone too', async () => {
  const { run, page, heard, lines, service } = await holding();
  assert.equal('inRoom' in (await page.call('voice_view')).data, false, 'claim 1: with nobody joined the answer is unchanged');
  inRoom(run, { is: 'answering' });
  service!.voice.heardForJoined({ n: 1, to: 'Chef', text: 'Chef, how is the build?', tag: null, isHanded: false });
  writeFileSync(join(run, 'spoken'), JSON.stringify({ from: 0, lines: ['Hi there.', 'It is green.'], own: 'Wisp', by: [null, 'Chef'] }));
  await heard('[voice] Wisp, what is next?');
  const { data } = await page.call('voice_view');
  assert.deepEqual(data.inRoom, [{ name: 'Wisp', app: 'claude-code' }, { name: 'Chef', app: 'codex', is: 'answering' }]);
  const all = [{ from: 'mic', who: 'You', to: 'Chef', text: 'Chef, how is the build?' }, chatLine('Hi there.'), { from: 'chat', who: 'Chef', joined: true, text: 'It is green.' }, micLine('Wisp, what is next?')];
  assert.deepEqual(await lines(), all);
  const phone = (await service!.voice.page({ tool: 'voice_view', inputs: {} }) as { data: any }).data;
  assert.deepEqual(phone.inRoom, data.inRoom);
  assert.equal(phone.lines[2].who, 'Chef');
});

// Holds incantation C115.
test('claim 14: a turn that both chats got or that was handed over is one line, and one that Chef did not get leaves the list', async () => {
  const { heard, lines, service } = await holding();
  const toChef = (n: number, text: string, isHanded = false) => service!.voice.heardForJoined({ n, to: 'Chef', text, tag: null, isHanded });
  const got = async () => (await lines()).map(({ to, text }: any) => [text, to]);
  toChef(1, 'Wait.');
  await heard('[voice] Wait.');
  await heard('[voice] Wait!');
  toChef(2, 'Wait!');
  assert.deepEqual(await got(), [['Wait.', undefined], ['Wait!', undefined]]);
  await heard('[voice] Count the files.');
  toChef(3, 'Count the files.', true);
  toChef(4, 'Yes.');
  await heard('[voice] Yes.');
  toChef(5, 'Are you there?');
  service!.voice.lostForJoined(5);
  assert.deepEqual((await got()).slice(2), [['Count the files.', 'Chef'], ['Yes.', 'Chef'], ['Yes.', undefined]], 'two yeses are two lines');
});

test('GRIM-749: a "wait" that went to two joined chats is one line, whenever the room chat\'s own copy comes', async () => {
  const { heard, lines, service } = await holding();
  const gets = (n: number, to: string, text: string) => service!.voice.heardForJoined({ n, to, text, tag: null, isHanded: false });
  await heard('[voice] Wait.');
  gets(1, 'Chef', 'Wait.');
  gets(1, 'Scout', 'Wait.');
  gets(2, 'Chef', 'Wait!');
  await heard('[voice] Wait!');
  gets(2, 'Scout', 'Wait!');
  gets(3, 'Chef', 'Wait …');
  gets(3, 'Scout', 'Wait …');
  await heard('[voice] Wait …');
  assert.deepEqual((await lines()).map(({ to, text }: any) => [text, to]), [['Wait.', undefined], ['Wait!', undefined], ['Wait …', undefined]]);
});

test('GRIM-724: a phone\'s turn for the joined chat stands under the name of who spoke, also one that was handed over', async () => {
  const { heard, lines, service } = await holding();
  const tag = '[voice from Sam on "Sam 2"]';
  const sams = (text: string) => ({ from: 'phone', who: 'Sam', phone: 'Sam 2', text, to: 'Chef' });
  service!.voice.heardForJoined({ n: 1, to: 'Chef', text: 'Chef, is it green?', tag, isHanded: false });
  await heard(`${tag} and the docs?`);
  service!.voice.heardForJoined({ n: 2, to: 'Chef', text: 'and the docs?', tag, isHanded: true });
  assert.deepEqual(await lines(), [sams('Chef, is it green?'), sams('and the docs?')]);
});

// Holds incantation C115.
test('claim 14: a turn that Chef did not get after all is on the list once: a wait stays, and one handed over leaves until it is heard again', async () => {
  const { heard, lines, service } = await holding();
  const toChef = (n: number, text: string, isHanded = false) => service!.voice.heardForJoined({ n, to: 'Chef', text, tag: null, isHanded });
  const got = async () => (await lines()).map(({ to, text }: any) => [text, to]);
  toChef(1, 'Wait.');
  await heard('[voice] Wait.');
  service!.voice.lostForJoined(1);
  assert.deepEqual(await got(), [['Wait.', undefined]], 'the room chat has it');
  const [one, two] = ['a '.repeat(249).trim(), 'and the rest.'];
  await heard(`[voice] ${one}`);
  await heard(`[voice] ${two}`);
  toChef(2, 'Chef, hold on.');
  toChef(3, `${one} ${two}`, true);
  assert.deepEqual((await got()).slice(1), [[one, 'Chef'], [two, 'Chef'], ['Chef, hold on.', 'Chef']], 'its pieces, with another turn since');
  service!.voice.lostForJoined(3);
  await heard(`[voice] ${two}`);
  assert.deepEqual((await got()).slice(1), [['Chef, hold on.', 'Chef'], [two, undefined]]);
});

// Holds incantation C115.
test('claim 14: a turn for the joined chat that comes after voice ended is kept nowhere', async () => {
  const { mod, service } = await holding();
  await mod({ heard: { session: CHAT, ended: true } });
  service!.voice.heardForJoined({ n: 1, to: 'Chef', text: 'Too late.', tag: null, isHanded: false });
  assert.equal(service!.voice.heardCount(), 0);
});

// Holds incantation C115, incantation C124.
test('claim 14, GRIM-749 claim 13: Remove asks the listener, from a phone too (GRIM-724), and says so when no listener takes it', async t => {
  const { run, page, service } = await holding();
  const asked: any[] = [];
  const listener = net.createServer(socket => socket.once('data', data => (asked.push(String(data)), socket.end('out\n'))));
  t.after(() => listener.close());
  await once(listener.listen(0, '127.0.0.1'), 'listening');
  const token = 'c'.repeat(64);
  assert.deepEqual(await page.call('voice_chats', { remove: 'Chef' }), { refused: voiceListRefusal('unremoved') });
  writeFileSync(join(run, 'listen.json'), JSON.stringify({ port: (listener.address() as AddressInfo).port, token }));
  const alone = { data: { chats: [{ name: 'Wisp', app: 'claude-code', isRoom: true }], canJoin: [] } };
  assert.deepEqual(await service!.voice.page({ tool: 'voice_chats', inputs: { remove: 'Chef' } }), alone);
  assert.deepEqual(await page.call('voice_chats', { remove: 'Chef' }), alone);
  for (const remove of ['', 'Chef\nstop', 4]) assert.deepEqual(await page.call('voice_chats', { remove }), { refused: voiceListRefusal('unremoved') }, 'no name');
  assert.deepEqual(await page.call('voice_remove', { name: 'Chef' }), { refused: VOICE_PAGE_SAYS.tool }, 'the call before this one');
  assert.deepEqual(asked, [`remove ${token} Chef\n`, `remove ${token} Chef\n`]);
  assert.deepEqual(await page.call('voice_mute', { act: 'remove' }), { refused: VOICE_PAGE_SAYS.unmuted }, 'the mute tool, which a phone has, removes nobody');
});

// Holds incantation C124.
test('GRIM-749 claims 13 and 16: the list is for the page of the chat that holds voice, and not while another app or another chat runs it', async () => {
  const { mod, signIn, on, run, who, place } = await serve();
  const opened = await mod({ open: { session: CHAT } });
  const page = await signIn();
  assert.deepEqual(await page.call('voice_chats'), { refused: voiceListRefusal('voice-off') });
  on();
  // A listener that Codex or Antigravity started: no chat's mod said so here.
  for (const inputs of [{}, { add: 'a'.repeat(32) }, { remove: 'Chef' }]) assert.deepEqual(await page.call('voice_chats', inputs), { refused: voiceListRefusal('elsewhere') });
  await mod({ started: { session: OTHER } });
  assert.deepEqual(await page.call('voice_chats'), { refused: voiceListRefusal('elsewhere') }, "another chat's page");
  await mod({ started: { session: CHAT } });
  writeFileSync(join(run, 'joined'), JSON.stringify({ stamp: Date.now(), chats: [{ chat: 'a'.repeat(32), name: 'Chef', app: 'codex', is: 'gone' }] }));
  assert.deepEqual((await page.call('voice_chats')).data.chats, [{ name: 'Wisp', app: 'claude-code', isRoom: true }, { name: 'Chef', app: 'codex', is: 'gone' }]);
  await mod({ heard: { session: CHAT, ended: true } });
  for (const inputs of [{}, { add: 'a'.repeat(32) }, { remove: 'Chef' }]) assert.deepEqual(await page.call('voice_chats', inputs), { refused: voiceListRefusal('elsewhere') }, 'its voice ended, and another app runs voice');
  await mod({ started: { session: CHAT } });
  assert.ok((await page.call('voice_chats')).data);
  const passing = await connect(place, { folder: work });
  await passing.close!();
  on();
  assert.ok((await page.call('voice_chats')).data, 'another connection that closes takes no list away');
  await who.close!();
  await wait(async () => (await page.call('voice_chats')).refused === voiceListRefusal('elsewhere'), 'the chat is gone with no word that its voice ended');
  assert.deepEqual(await page.call('voice_chats', { remove: 'Chef' }), { refused: voiceListRefusal('elsewhere') });
  // It comes back on another connection: its mod is told to start again, and then the list is there.
  const back = await connect(place, { folder: work });
  open.push(() => back.close?.());
  const again = async (voice: object) => JSON.parse(await back.call('status', { engine: { config: work, voice } }));
  assert.deepEqual(await again({ heard: { session: CHAT, text: '[voice] Hi.' } }), { refused: SEAT_REFUSALS.noHolder });
  await again({ started: { session: CHAT, pageKey: opened.pageKey } });
  assert.ok((await page.call('voice_chats')).data);
});

// Holds incantation C48.
test('the list keeps the newest 40 lines, each cut at 4,000 characters', async () => {
  const { heard, lines } = await holding();
  for (let n = 0; n < 45; n++) await heard(`[voice] ${n}`);
  await heard(`[voice] ${'x'.repeat(5000)}`);
  const got = await lines();
  assert.equal(got.length, 40);
  assert.equal(got[0].text, '6');
  assert.equal(got.at(-1).text.length, 4000);
});

test('a heard call from another connection that names the holder\'s chat is refused, and its words reach no list', async () => {
  const { heard, lines, service, stranger } = await holding();
  await heard('[voice] mine');
  const other = await stranger();
  const refused = await other({ heard: { session: CHAT, text: '[voice] planted' } });
  assert.deepEqual(refused, { refused: SEAT_REFUSALS.holder });
  assert.deepEqual(await other({ heard: { session: CHAT, ended: true } }), { refused: SEAT_REFUSALS.holder });
  assert.deepEqual(await heard('[voice] also planted', OTHER), { refused: SEAT_REFUSALS.holder });
  assert.deepEqual(await lines(), [micLine('mine')]);
  assert.equal(service!.voice.heardCount(), 1);
});

test('with no holder a heard line gets no holder, the holder\'s started takes it, and each refusal logs one line with no word or chat', async () => {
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

test('incantation C48, the restart check: a real service restarts on its address, the relay takes voice back, and a page opened again shows the next line', async () => {
  const served = await serve();
  const { place, signIn, on, web } = served;
  on();
  /** The relay's own decision (sendHeard) over a real connection, each answer read as the mod reads it (browserAnswer). */
  let who = served.who;
  const order: string[] = [];
  const ask = async (voice: Parameters<Parameters<typeof sendHeard>[0]>[0]) => {
    order.push(voice === 'started' ? 'started' : `heard ${voice.text}`);
    const engine = { config: work, voice: voice === 'started' ? { started: { session: CHAT } } : { heard: { session: CHAT, ...voice } } };
    return toldOf(browserAnswer(readAnswer({ content: [{ type: 'text', text: await who.call('status', { engine }) }] })));
  };
  const relay = (text: string) => sendHeard(ask, text, () => true);
  assert.equal(await ask('started'), true);
  assert.equal((await served.mod({ open: { session: CHAT } })).said, VOICE_PAGE_SAYS.opened);
  const before = await signIn();
  await relay('[voice] before the restart');
  assert.deepEqual((await before.call('voice_view')).data.lines, [micLine('before the restart')]);

  // The restart: the service ends, and a new one takes the same address. The mod connects again.
  who.close?.();
  await served.service!.close();
  const service = await startService({ place, version: '0.0.2', settings: DEFAULTS, web, home: place.folder });
  who = await connect(place, { folder: work });
  open.push(() => (who.close?.(), service!.close()));
  await assert.rejects(before.call('voice_view'), 'the page that was open has ended with the service');

  order.length = 0;
  await relay('[voice] after the restart');
  assert.deepEqual(order, ['heard [voice] after the restart', 'started', 'heard [voice] after the restart']);
  // The owner opens the page again from the chat.
  assert.equal(JSON.parse(await who.call('status', { engine: { config: work, voice: { open: { session: CHAT } } } })).said, VOICE_PAGE_SAYS.opened);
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

test('a page opened by the holder gets no lines once another chat has started voice', async () => {
  const { heard, lines, page, stranger, service } = await holding();
  await heard('[voice] before');
  assert.equal((await lines()).length, 1);
  await (await stranger())({ started: { session: OTHER } });
  const { data } = await page.call('voice_view');
  assert.equal(data.lines, undefined);
  assert.equal(data.heard, '');
  assert.equal(service!.voice.heardCount(), 0, 'a new holder empties the list');
});

// Holds incantation C29.
test('a page that another chat opened gets no lines, and one the holder opens again does', async () => {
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

// Holds incantation C48.
test('GRIM-619: a page left open shows the words again once its chat, on a new connection, starts voice with the page\'s key', async () => {
  const { mod, signIn, on, place, who } = await serve();
  on();
  await mod({ started: { session: CHAT } });
  const { pageKey } = await mod({ open: { session: CHAT } });
  const page = await signIn();
  const again = await connect(place, { folder: work });
  open.push(() => again.close?.());
  who.close?.();
  const renewed = async (voice: object) => JSON.parse(await again.call('status', { engine: { config: work, voice } }));
  const said = async (text: string) => {
    assert.deepEqual(await renewed({ heard: { session: CHAT, text: `[voice] ${text}` } }), {});
    return (await page.call('voice_view')).data.lines;
  };
  // A chat's id is no secret: without the key, or with another, the page stays the old connection's.
  for (const wrong of [{}, { pageKey: '0'.repeat(64) }]) {
    await renewed({ started: { session: CHAT, ...wrong } });
    assert.equal(await said('hidden'), undefined);
  }
  assert.deepEqual(await renewed({ started: { session: CHAT, pageKey } }), { isThere: true });
  assert.deepEqual(await said('still here'), [micLine('still here')]);
});

test('GRIM-619: a page that another chat opened in the holder\'s name stays without lines when the holder starts voice with its own page\'s key', async () => {
  const { mod, signIn, heard, stranger } = await holding();
  const { pageKey } = await mod({ open: { session: CHAT } });
  const other = await stranger();
  const theirs = (await other({ open: { session: CHAT } })).pageKey;
  assert.notEqual(theirs, pageKey);
  const named = await signIn();
  await mod({ started: { session: CHAT, pageKey } });
  await heard('[voice] words');
  assert.equal((await named.call('voice_view')).data.lines, undefined);
  // Nor does a key carry a page over to a chat of another id.
  await other({ started: { session: OTHER, pageKey: theirs } });
  await other({ heard: { session: OTHER, text: '[voice] others' } });
  assert.equal((await named.call('voice_view')).data.lines, undefined);
});

// Holds incantation C48.
test('the list is empty after ended, after a new start in the same chat, and when no listener is found', async () => {
  const { heard, mod, on, off, page, service } = await holding();
  await heard('[voice] one');
  assert.equal(service!.voice.heardCount(), 1);
  assert.deepEqual(await mod({ heard: { session: CHAT, ended: true } }), {});
  assert.equal(service!.voice.heardCount(), 0);
  await heard('[voice] stop');
  assert.equal(service!.voice.heardCount(), 0, 'a line the relay sends after its end, while the mic is still there, is kept nowhere');
  await mod({ started: { session: CHAT } });
  await heard('[voice] two');
  assert.equal(service!.voice.heardCount(), 1);
  await mod({ started: { session: CHAT } });
  assert.equal(service!.voice.heardCount(), 0);
  await heard('[voice] three');
  off();
  await page.call('voice_view');
  assert.equal(service!.voice.heardCount(), 0);
  on();
  await heard('[voice] four');
  off();
  await heard('[voice] five');
  assert.equal(service!.voice.heardCount(), 0, 'a heard call with no listener keeps nothing');
});

test('no engine.voice answer holds a heard word', async () => {
  const { heard, mod, service } = await holding();
  // Each call is made while the list holds the word, `started` (which empties it) last.
  for (const voice of [{ isThere: { session: CHAT } }, { open: { session: CHAT, isInPane: true } }, { heard: { session: CHAT, text: 7 } }, { heard: { session: CHAT } }, { heard: { session: CHAT, text: '[voice] again' } }, { started: { session: CHAT } }]) {
    assert.deepEqual(await heard('[voice] the word is marmalade'), {});
    assert.ok(service!.voice.heardCount() > 0);
    assert.ok(!JSON.stringify(await mod(voice)).includes('marmalade'), JSON.stringify(voice));
  }
});

// Holds incantation C39.
test('an error inside the heard path leaves no heard word in any file the service writes', async t => {
  const { heard, place } = await holding();
  const marker = 'MARKER-ON-A-HEARD-LINE';
  const slice = String.prototype.slice;
  t.mock.method(String.prototype, 'slice', function (this: string, ...args: any) {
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
  const found: string[] = [];
  const look = (folder: string) => {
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

test('the service\'s copy of addedTo counts as the page does', () => {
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
  ] satisfies [never[] | string[], never[] | string[], number][];
  for (const [before, after, added] of cases) assert.equal(addedTo(before, after), added, `${before} -> ${after}`);
});

// --- the page as a holder of the mic (incantation C28); the claim numbers are its S12 ---

/**
 * A listener's end of the pipe, version 2 (docs/spec/incantation/03-modules.md): `run/phone` with `"page": 1` (unless `page` is false)
 * and `"pipe_version": 2`, the token first and `v` 2 second, then `g` (the page's take), `s` (with the page's number, 0),
 * `l`, `p` and `f` up; `w`, `a`, `r` and `d` down. What it heard is kept.
 */
async function pageListener(home: string, { page = true } = {}) {
  const run = join(home, '.grimoire', 'incantation', 'run');
  mkdirSync(run, { recursive: true });
  const token = randomBytes(32);
  const path = process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-phone-${randomBytes(16).toString('hex')}` : join(run, `phone-${randomBytes(4).toString('hex')}.sock`);
  const heard = { types: [] as string[], samples: [] as Buffer[], played: [] as [string, number][], auto: true };
  let client: any;
  const server = net.createServer(socket => {
    let held = Buffer.alloc(0);
    let step = 0;
    socket.on('error', () => {});
    socket.on('data', chunk => {
      held = Buffer.concat([held, chunk]);
      while (held.length >= 5) {
        const length = held.readUInt32BE(1);
        if (held.length < 5 + length) return;
        const [type, body] = [String.fromCharCode(held[0]), Buffer.from(held.subarray(5, 5 + length))];
        held = held.subarray(5 + length);
        if (step === 0) {
          if (type !== 'k' || !body.equals(token)) return void socket.destroy();
          step = 1;
          continue;
        }
        if (step === 1) {
          if (type !== 'v' || body.length !== 1 || body[0] !== 2) return void socket.destroy();
          [step, client] = [2, socket];
          continue;
        }
        heard.types.push(type);
        if (type === 'g' && heard.auto) client.write(message('a'));
        if (type === 's' && body.readUInt32BE(0) === 0) heard.samples.push(body.subarray(4));
        if (type === 'p' || type === 'f') heard.played.push([type, body.readUInt32BE(0)]);
      }
    });
  });
  server.listen(path);
  await once(server, 'listening');
  writeFileSync(join(run, 'phone'), JSON.stringify({ pipe: path, token: token.toString('hex'), ...(page && { page: 1 }), pipe_version: 2 }));
  const id = (n: number) => {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(n);
    return b;
  };
  const message = (type: string, body = Buffer.alloc(0)) => Buffer.concat([Buffer.from(type, 'latin1'), id(body.length), body]);
  const close = () => {
    client?.destroy();
    server.close();
    rmSync(join(run, 'phone'), { force: true });
  };
  open.push(async () => close());
  return {
    heard,
    takes: () => heard.types.filter(type => type === 'g').length,
    line: (n: number, wav: Uint8Array<ArrayBufferLike>) => client.write(message('w', Buffer.concat([id(n), wav]))),
    voice: (n: number, samples: Uint8Array<ArrayBufferLike>) => client.write(message('y', Buffer.concat([id(n), samples]))),
    refuse: () => client.write(message('r')),
    accept: () => client.write(message('a')),
    drop: (n = 0) => client.write(message('d', id(n))),
    close,
  };
}

/** A frame from a browser: masked unless `unmasked`. */
function clientFrame(opcode: number, payload: Buffer, { fin = true, unmasked = false, length }: { fin?: boolean; unmasked?: boolean; length?: number } = {}) {
  const n = length ?? payload.length;
  const head = n < 126 ? Buffer.from([opcode | (fin ? 0x80 : 0), n | (unmasked ? 0 : 0x80)]) : Buffer.alloc(n < 65536 ? 4 : 10);
  if (n >= 126) {
    head[0] = opcode | (fin ? 0x80 : 0);
    head[1] = (n < 65536 ? 126 : 127) | (unmasked ? 0 : 0x80);
    if (n < 65536) head.writeUInt16BE(n, 2);
    else head.writeBigUInt64BE(BigInt(n), 2);
  }
  if (unmasked) return Buffer.concat([head, payload]);
  const mask = randomBytes(4);
  const body = Buffer.from(payload);
  for (let i = 0; i < body.length; i++) body[i] ^= mask[i % 4];
  return Buffer.concat([head, mask, body]);
}

/** What `upgrade` answers. */
type Answered = {
  status: number; text: string; socket: net.Socket; frames: { opcode: number; payload: Buffer }[]; closes: (what: string) => Promise<unknown>;
};
/** What a test changes of the ask for a socket. */
type Asked = { ticket?: string; path?: string; host?: string; from?: string | URL; key?: string; halfOpen?: boolean };

/**
 * Asks for the socket at `path` on the page's server at `origin`, as a browser would, with what a test changes.
 * Answers the status, a refusal's text, the socket, the frames that come down ({ opcode, payload }), and `closes(what)`, which waits for its close.
 */
function upgrade(origin: string|URL, { ticket, path = '/sound', host, from = origin, key = randomBytes(16).toString('base64'), halfOpen = false }: Asked = {}) {
  const { hostname, port } = new URL(origin);
  return new Promise<Answered>(done => {
    const socket = net.connect({ port: Number(port), host: hostname, allowHalfOpen: halfOpen });
    let isClosed = false;
    socket.once('close', () => (isClosed = true));
    // Waits for the close at the shared deadline, so a socket left open fails with `what` and does not hang the run (GRIM-334).
    const closes = (what: string) => wait(() => isClosed, `the socket closes ${what}`);
    let text = '';
    let held = Buffer.alloc(0);
    const frames: any[] = [];
    let isAnswered = false;
    const answer = () => {
      if (isAnswered) return;
      isAnswered = true;
      const end = text.indexOf('\r\n\r\n');
      done({ status: Number(text.split(' ')[1]) || 0, text: end < 0 ? '' : text.slice(end + 4), socket, frames, closes });
    };
    socket.on('error', () => {});
    socket.on('data', chunk => {
      if (!isAnswered) {
        text += chunk.toString('latin1');
        const end = text.indexOf('\r\n\r\n');
        if (end < 0 || Number(text.split(' ')[1]) !== 101) return;
        held = Buffer.from(text.slice(end + 4), 'latin1');
        text = text.slice(0, end + 4);
        answer();
      } else held = Buffer.concat([held, chunk]);
      while (held.length >= 2) {
        let length = held[1] & 0x7f;
        let at = 2;
        if (length === 126) [length, at] = [held.readUInt16BE(2), 4];
        else if (length === 127) [length, at] = [Number(held.readBigUInt64BE(2)), 10];
        if (held.length < at + length) return;
        frames.push({ opcode: held[0] & 0x0f, payload: Buffer.from(held.subarray(at, at + length)) });
        held = held.subarray(at + length);
      }
    });
    socket.on('close', answer);
    const headers = [
      `GET ${path} HTTP/1.1`, `Host: ${host ?? `${hostname}:${port}`}`, 'Upgrade: websocket', 'Connection: Upgrade',
      `Sec-WebSocket-Key: ${key}`, 'Sec-WebSocket-Version: 13', ...(from ? [`Origin: ${from}`] : []), ...(ticket ? [`Sec-WebSocket-Protocol: ${ticket}`] : []),
    ];
    socket.write(`${headers.join('\r\n')}\r\n\r\n`);
  });
}

const texts = (frames: any[]) => frames.filter(f => f.opcode === 0x1).map(f => JSON.parse(f.payload.toString('utf8')));
const waitFor = (check: () => unknown, what: string) => wait(check, what);
/** Waits until the service has taken every frame sent on this socket before: it answers a ping in its turn. */
async function taken({ socket, frames }: Answered) {
  const mark = randomBytes(8);
  socket.write(clientFrame(0x9, mark));
  await waitFor(() => frames.some(({ opcode, payload }) => opcode === 0xa && payload.equals(mark)), 'the service answers the ping');
}

/** A service with voice on in a Claude Code chat, its page signed in, and a listener that knows the page. */
async function servePageMic() {
  const served = await serve();
  const { mod, signIn, on, place } = served;
  await mod({ open: { session: CHAT } });
  const page = await signIn();
  on();
  await mod({ started: { session: CHAT } });
  const pipe = await pageListener(place.folder);
  const ticketOf = async (signedIn: { call: (tool: string) => Promise<any> }) => (await signedIn.call('voice_sound')).data?.ticket;
  return { ...served, page, pipe, ticketOf, ticket: () => ticketOf(page) };
}

const soundRefused = (why: SoundWhy) => ({ refused: SOUND_REFUSALS[why], next: SOUND_REFUSAL_NEXTS[why] });

// Holds incantation C28.
test('claims 2, 13 and 14: voice_sound gives a ticket only while voice is on in a Claude Code chat, the listener knows the page and ffmpeg holds the mic, whatever an old settings file says', async () => {
  const { mod, signIn, on, off, place, run } = await serve();
  await mod({ open: { session: CHAT } });
  const { call } = await signIn();
  const asked = () => call('voice_sound');
  assert.deepEqual(await asked(), soundRefused('voiceOff'));
  on();
  // A listener another app holds: no chat's mod has started voice.
  assert.deepEqual(await asked(), soundRefused('app'));
  await mod({ started: { session: CHAT } });
  // Claim 14: no pipe, or one from a listener that predates `"page": 1`.
  assert.deepEqual(await asked(), soundRefused('predates'));
  const old = await pageListener(place.folder, { page: false });
  assert.deepEqual(await asked(), soundRefused('predates'));
  old.close();
  await pageListener(place.folder);
  const settings = join(place.folder, '.grimoire', 'incantation', 'settings.json');
  // GRIM-826: the switch is gone, and an "off" kept from before counts for nothing.
  writeFileSync(settings, JSON.stringify({ pageMic: false }));
  const { data } = await asked();
  assert.match(data.ticket, /^[A-Za-z0-9_-]{43}$/, '256 bits');
  // Claim 2: a phone holds the mic, or it left and the PC's mic stays closed.
  for (const word of ['phone', 'left']) {
    writeFileSync(join(run, 'mic'), `${word}\n`);
    assert.deepEqual(await asked(), soundRefused('notPc'), word);
  }
  // The page let go, and ffmpeg holds the mic again.
  writeFileSync(join(run, 'mic'), 'page-left\n');
  assert.ok((await asked()).data.ticket);
  assert.equal((await call('voice_view')).data.micFrom, 'pc');
  writeFileSync(join(run, 'mic'), 'page\n');
  assert.equal((await call('voice_view')).data.micFrom, 'page');
  off();
  assert.deepEqual(await asked(), soundRefused('voiceOff'));
});

// Holds incantation C28.
test('claim 2: a page opened in the Browser pane gets a voice_sound ticket as a page in any browser does', async () => {
  const { mod, on, place } = await serve();
  const { link } = await mod({ open: { session: CHAT, isInPane: true } });
  const { origin, hash } = new URL(link);
  const post = async (path: string, body: any, token?: string) => (await fetch(origin + path, { method: 'POST', body: JSON.stringify(body), headers: { Origin: origin, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } })).json();
  const { token } = await post('/sign-in', { code: hash.slice(1) });
  on();
  await mod({ started: { session: CHAT } });
  await pageListener(place.folder);
  assert.match((await post('/call', { tool: 'voice_sound', inputs: {} }, token)).data.ticket, /^[A-Za-z0-9_-]{43}$/);
});

test('claim 1, the page\'s half: the socket takes the mic with g, its samples go up the pipe, the chat\'s lines come down to it, and how each ended goes back', async () => {
  const { page, pipe, ticket, links } = await servePageMic();
  const given = await ticket();
  // F1: a ticket, or a refused socket, sends no g; only the open socket does.
  await upgrade(links.at(-1)!.origin, { ticket: 'x'.repeat(43) });
  const socket = await upgrade(links.at(-1)!.origin, { ticket: given });
  assert.equal(socket.status, 101);
  await waitFor(() => pipe.takes() > 0, 'the take');
  const samples = Buffer.alloc(640, 7);
  socket.socket.write(clientFrame(0x2, samples));
  await waitFor(() => pipe.heard.samples.length === 1, 'the samples');
  // The samples come down the same pipe after every g, so there was one, for the open socket.
  assert.equal(pipe.takes(), 1, 'a ticket and a refused socket send no g');
  assert.deepEqual(pipe.heard.samples[0], samples);
  pipe.line(4, Buffer.from('RIFF a line'));
  await waitFor(() => socket.frames.some(f => f.opcode === 0x2), 'the line');
  // Its first byte is its kind, 1 a line, as on a phone's socket (docs/spec/incantation/03-modules.md).
  const sent = socket.frames.find(f => f.opcode === 0x2)!.payload;
  assert.equal(sent[0], 1);
  const line = sent.subarray(1);
  assert.equal(line.readUInt32BE(0), 4);
  assert.equal(line.subarray(4).toString(), 'RIFF a line');
  socket.socket.write(clientFrame(0x1, Buffer.from(JSON.stringify({ played: 4 }))));
  await waitFor(() => pipe.heard.played.length === 1, 'played');
  assert.deepEqual(pipe.heard.played, [['p', 4]]);
  // The page leaves: the listener hears `l`, and the socket closes.
  socket.socket.write(clientFrame(0x1, Buffer.from(JSON.stringify({ leave: true }))));
  await socket.closes('after the page leaves');
  await waitFor(() => pipe.heard.types.includes('l'), 'the leave');
  assert.deepEqual(texts(socket.frames), [{ letGo: true }]);
  assert.equal((await page.call('voice_view')).data.micFrom, 'pc', 'the listener writes page into run/mic, not the service');
});

test('docs/spec/incantation/03-modules.md, the page\'s half: the PC\'s page, while it is the PC\'s mic and output, gets every phone\'s voice as kind 2, and never the PC mic\'s own', async () => {
  const { pipe, ticket, links } = await servePageMic();
  const socket = await upgrade(links.at(-1)!.origin, { ticket: await ticket() });
  assert.equal(socket.status, 101);
  await waitFor(() => pipe.takes() === 1, 'the take');
  pipe.voice(0, Buffer.alloc(960, 9));
  pipe.voice(3, Buffer.alloc(3200, 1));
  pipe.voice(5, Buffer.alloc(3200, 2));
  pipe.voice(3, Buffer.alloc(3200, 4));
  // A line sent after them all has come, so every voice that comes is here.
  pipe.line(4, Buffer.from('RIFF a line'));
  const down = () => socket.frames.filter(f => f.opcode === 0x2).map(f => f.payload);
  await waitFor(() => down().some(payload => payload[0] === 1), 'the line after the voices');
  const voices = down().filter(payload => payload[0] !== 1);
  assert.deepEqual(voices.map(v => v[0]), [2, 2, 2], 'each of kind 2');
  assert.deepEqual(voices.map(v => v[2]), [1, 2, 4], 'the phones\' samples, and none of the PC mic\'s');
  assert.equal(voices[0][1], voices[2][1], 'one speaker keeps its byte');
  assert.notEqual(voices[0][1], voices[1][1]);
  assert.equal(voices[0].length, 2 + 3200);
});

test('claim 2: the listener\'s r, its d after 5 seconds of quiet, and a closed socket each let go of the page; the listener ending tells it voice ended', async () => {
  const { pipe, ticket, links } = await servePageMic();
  const { origin } = links.at(-1)!;
  let gs = 0; // the g messages so far
  const takeIt = async (options = {}) => {
    const socket = await upgrade(origin, { ticket: await ticket(), ...options });
    assert.equal(socket.status, 101);
    await waitFor(() => pipe.takes() === gs + 1, 'a take');
    gs++;
    return socket;
  };
  const leaves = () => pipe.heard.types.filter(type => type === 'l').length;
  // The listener's r answers the page's g: the page lets go, and its frames before the answer never reach the pipe (amendment 2).
  pipe.heard.auto = false;
  let socket = await takeIt();
  socket.socket.write(clientFrame(0x2, Buffer.alloc(640, 5)));
  await taken(socket);
  assert.equal(socket.socket.destroyed, false, 'nothing before the answer');
  pipe.refuse();
  await socket.closes('after the listener\'s r');
  assert.deepEqual(texts(socket.frames), [{ letGo: true, refused: true }]);
  assert.deepEqual(pipe.heard.samples, [], 'no frame of a refused take');
  pipe.heard.auto = true;
  // F1: a frame from a socket that was let go goes nowhere, even once a newer socket holds the mic.
  const old = await takeIt({ halfOpen: true });
  pipe.drop(0);
  await waitFor(() => texts(old.frames).length === 1, 'the let-go after the quiet time');
  assert.deepEqual(texts(old.frames), [{ letGo: true }]);
  socket = await takeIt();
  const [side] = sidesAt(Number(new URL(origin).port)).filter(({ from }) => from === old.socket.localPort);
  old.socket.write(clientFrame(0x2, Buffer.alloc(640, 3)));
  // The server has closed its side of it or has read the frame, and then the new socket's samples come down the same pipe.
  await waitFor(() => !side || side.socket.destroyed || side.socket.bytesRead >= old.socket.bytesWritten, 'the old socket\'s frame has come to the server');
  socket.socket.write(clientFrame(0x2, Buffer.alloc(640, 4)));
  await waitFor(() => pipe.heard.samples.some(frame => frame[0] === 4), 'the new socket\'s samples');
  assert.deepEqual(pipe.heard.samples.map(frame => frame[0]), [4], 'no frame from the socket let go');
  old.socket.destroy();
  pipe.drop(0);
  await socket.closes('after the listener\'s d');
  assert.deepEqual(texts(socket.frames), [{ letGo: true }]);
  // A closed socket: the listener hears the page leave.
  socket = await takeIt();
  await taken(socket);
  const before = leaves();
  socket.socket.destroy();
  await waitFor(() => leaves() === before + 1, 'the leave of a closed socket');
  // The listener goes: voice ended.
  socket = await takeIt();
  await taken(socket);
  pipe.close();
  await socket.closes('after the listener ends');
  assert.deepEqual(texts(socket.frames), [{ ended: true }]);
});

// Holds incantation C41.
test('claim 6: a socket is refused, with a line and its next step, for a wrong Host or Origin, a missing, used, replaced or foreign ticket, a second socket, and on the Brigade panel\'s server; a new link closes the old one', async () => {
  const { mod, signIn, ticket, ticketOf, links, service } = await servePageMic();
  const { origin, port } = links.at(-1)!;
  const refusedAs = async (asked: Promise<Answered>, status: number, why: SoundWhy) => {
    const { status: got, text, closes } = await asked;
    assert.equal(got, status, why);
    assert.equal(whyOf(text), `Refused: ${SOUND_REFUSALS[why]}`, why);
    await closes(`after its refusal for ${why}`);
  };
  await refusedAs(upgrade(origin, { ticket: await ticket(), host: `localhost:${port}` }), 403, 'host');
  await refusedAs(upgrade(origin, { ticket: await ticket(), from: `http://localhost:${port}` }), 403, 'origin');
  await refusedAs(upgrade(origin, { ticket: await ticket(), from: '' }), 403, 'origin');
  await refusedAs(upgrade(origin, { ticket: await ticket(), path: '/socket' }), 404, 'path');
  await refusedAs(upgrade(origin, {}), 401, 'ticket');
  await refusedAs(upgrade(origin, { ticket: 'x'.repeat(43) }), 401, 'ticket');
  await refusedAs(upgrade(origin, { ticket: await ticket(), key: 'short' }), 400, 'upgrade');
  // Asking again ends the ticket before.
  const replaced = await ticket();
  await ticket();
  await refusedAs(upgrade(origin, { ticket: replaced }), 401, 'ticket');
  // Good once.
  const given = await ticket();
  const held = await upgrade(origin, { ticket: given });
  assert.equal(held.status, 101);
  await refusedAs(upgrade(origin, { ticket: given }), 401, 'ticket');
  // One socket at a time.
  await refusedAs(upgrade(origin, { ticket: await ticket() }), 409, 'busy');
  // The Brigade panel's server answers no upgrade.
  assert.equal(await service!.web.open(CHAT), 'opened');
  await refusedAs(upgrade(links.at(-1)!.origin, { ticket: await ticket() }), 404, 'path');
  // A new link ends the old page, and its socket closes with it; a ticket of the old page is no good on the new one.
  const old = await ticket();
  await mod({ open: { session: CHAT } });
  await held.closes('when a new link ends its page');
  const next = await signIn();
  await refusedAs(upgrade(next.origin, { ticket: old }), 401, 'ticket');
  const fresh = await upgrade(next.origin, { ticket: await ticketOf(next) });
  assert.equal(fresh.status, 101);
  fresh.socket.destroy();
});

// Holds incantation C41.
test('claim 6: a frame unmasked or over 64 KiB, a message whose fragments add up past 64 KiB, a stray continuation or a control frame over 125 bytes closes the socket, as does more than 64 KiB a second; no malformed request stops the service', async () => {
  const { page, ticket, links, place } = await servePageMic();
  const { origin, port } = links.at(-1)!;
  // Each close is read back by its reason in the service's log, so a cut for another reason, such as
  // the unread pongs of the pings, cannot stand in for the one claimed.
  const log = join(place.folder, 'service.log');
  const refusals = (why: string) => (existsSync(log) ? readFileSync(log, 'utf8').split(`page sound refused: ${why}`).length - 1 : 0);
  for (const [frame, why] of [
    [clientFrame(0x2, Buffer.alloc(10), { unmasked: true }), 'unmasked'],
    // ws joins a message's fragments, and holds the whole message to 64 KiB.
    [Buffer.concat([clientFrame(0x2, Buffer.alloc(40 * 1024), { fin: false }), clientFrame(0x0, Buffer.alloc(40 * 1024))]), 'frame size'],
    [clientFrame(0x0, Buffer.alloc(10)), 'frame'],
    [clientFrame(0x2, Buffer.alloc(0), { length: 64 * 1024 + 1 }), 'frame size'],
    [clientFrame(0x9, Buffer.alloc(126)), 'control size'],
    // The service counts the rate in clock seconds, so a write that lands across the turn of a second is
    // counted in two. Each of the next two is over twice 64 KiB, so one of the two seconds is always over (GRIM-334).
    [Buffer.concat(Array.from({ length: 42 }, () => clientFrame(0x2, Buffer.alloc(3200)))), 'rate'],
    // Pings count toward the rate (S6.4): 1,100 of 125 bytes.
    [Buffer.concat(Array.from({ length: 1100 }, () => clientFrame(0x9, Buffer.alloc(125)))), 'rate'],
  ] satisfies [Buffer<ArrayBuffer>, string][]) {
    const before = refusals(why);
    const socket = await upgrade(origin, { ticket: await ticket() });
    assert.equal(socket.status, 101);
    socket.socket.write(frame);
    await socket.closes(`after ${frame.length} bytes of frame ${frame[0] & 0x0f}`);
    await waitFor(() => refusals(why) === before + 1, `the log notes the refusal for ${why}`);
  }
  // Requests that are no request at all.
  for (const junk of ['GET /sound HTTP/1.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n', 'GARBAGE\r\n\r\n', '\x16\x03\x01\x00']) {
    const socket = net.connect(port as unknown as number, '127.0.0.1');
    socket.on('error', () => {});
    // Its answer has to be read, or the end of the connection never comes.
    socket.resume();
    socket.write(junk);
    await comes(once(socket, 'close'), `the service closes a connection that sent ${JSON.stringify(junk.slice(0, 12))}`);
  }
  assert.ok((await page.call('voice_view')).data, 'the service still answers');
});

test('claim 6, S6.4, at its edge: 64 KiB in one clock second is taken and a byte more closes the socket, pings count, and the next second starts again (GRIM-334)', t => {
  // takeSocket on a socket of its own with a clock that does not move: the claim-6 test above shows the
  // socket closes, but sends over twice the limit; this pins the limit itself at 64 KiB.
  const reader = () => {
    const seen = { binary: 0, refused: [] as string[] };
    let clock = 1_000_000;
    const socket = new Duplex({ read() {}, write: (_chunk, _how, done) => done() });
    socket.on('error', () => {});
    // No other end closes it, and ws would wait 30 s for one.
    t.after(() => socket.destroy());
    // What ws asks of a net socket.
    Object.assign(socket, { setTimeout: () => socket, setNoDelay: () => socket });
    const request = { method: 'GET', headers: { upgrade: 'websocket', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', 'sec-websocket-version': '13' } };
    takeSocket(WS, request as unknown as IncomingMessage, socket, Buffer.alloc(0), 'ticket', { binary: () => seen.binary++, text: () => {}, counted: what => seen.refused.push(what), now: () => clock });
    return { seen, send: (opcode: number, bytes: number) => socket.emit('data', clientFrame(opcode, Buffer.alloc(bytes))), tick: (ms: number) => (clock += ms) };
  };
  // 16 frames of 4 KiB are 64 KiB exactly: all taken. One byte more in the same second is refused.
  const samples = reader();
  for (let i = 0; i < 16; i++) samples.send(0x2, 4096);
  assert.deepEqual(samples.seen, { binary: 16, refused: [] }, '64 KiB in a second is taken');
  samples.send(0x2, 1);
  assert.deepEqual(samples.seen, { binary: 16, refused: ['refused: rate'] }, 'a byte over 64 KiB closes the socket');
  // Pings count: 524 of 125 bytes and one of 36 are 64 KiB; one more byte is over.
  const pings = reader();
  for (let i = 0; i < 524; i++) pings.send(0x9, 125);
  pings.send(0x9, 36);
  assert.deepEqual(pings.seen.refused, [], '64 KiB of pings is taken');
  pings.send(0x9, 1);
  assert.deepEqual(pings.seen.refused, ['refused: rate'], 'a ping byte over 64 KiB closes the socket');
  // The count starts again with the next clock second.
  const next = reader();
  for (let i = 0; i < 16; i++) next.send(0x2, 4096);
  next.tick(1000);
  next.send(0x2, 4096);
  assert.deepEqual(next.seen, { binary: 17, refused: [] }, 'a new second has its own 64 KiB');
});

test('claim 7: no sound or ticket is in a file, a log or a run file, and a malformed text frame leaves only a count', async () => {
  const { mod, pipe, ticket, links, place } = await servePageMic();
  const given = await ticket();
  const socket = await upgrade(links.at(-1)!.origin, { ticket: given });
  const marker = Buffer.from('a sound no file holds'.padEnd(640, '!'));
  socket.socket.write(clientFrame(0x2, marker));
  socket.socket.write(clientFrame(0x1, Buffer.from('not json {')));
  await waitFor(() => pipe.heard.samples.length === 1, 'the samples');
  socket.socket.destroy();
  // A status answer, as the mod reads it, holds no ticket.
  assert.ok(!JSON.stringify(await mod({ started: { session: CHAT } })).includes(given));
  const log = join(place.folder, 'service.log');
  await waitFor(() => readFileSync(log, 'utf8').includes('page sound refused: text'), 'the count of the malformed frame');
  const found: string[] = [];
  const look = (folder: string) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) look(path);
      else if (entry.isFile()) {
        const text = readFileSync(path, 'latin1');
        if (text.includes(given) || text.includes('a sound no file holds') || text.includes('not json {')) found.push(path);
      }
    }
  };
  look(place.folder);
  assert.deepEqual(found, []);
});

test("GRIM-479: a new Incantation link ends the page before it, also another chat's, and takes the kept port", async () => {
  const { mod, signIn, links, place } = await serve();
  const port = await freePort();
  writeFileSync(join(place.folder, 'page-port.json'), JSON.stringify({ port }));
  await mod({ open: { session: CHAT } });
  const first = await signIn();
  assert.ok((await first.call('voice_view')).data);
  await mod({ open: { session: OTHER } });
  assert.deepEqual(links.map(link => Number(link.port)), [port, port]);
  const second = await signIn();
  assert.ok((await second.call('voice_view')).data);
  assert.equal(await first.call('voice_view'), '', "the first page's token gets nothing on that port");
});

test('claim 8: the page listens on the port kept in page-port.json, at each link, picks and writes one when the file is gone, and says so when another program holds it', async () => {
  const { mod, links, place, signIn, on } = await serve();
  await mod({ open: { session: CHAT } });
  const kept = () => JSON.parse(readFileSync(join(place.folder, 'page-port.json'), 'utf8')).port;
  const first = kept();
  assert.ok(Number.isInteger(first) && first >= 20000 && first <= 29999, String(first));
  assert.equal(Number(links.at(-1)!.port), first);
  await mod({ open: { session: CHAT } });
  assert.equal(kept(), first, 'a second link picks no other');
  const port = await freePort();
  writeFileSync(join(place.folder, 'page-port.json'), JSON.stringify({ port }));
  for (const at of ['at a link', 'after a second link']) {
    await mod({ open: { session: CHAT } });
    assert.equal(Number(links.at(-1)!.port), port, at);
  }
  rmSync(join(place.folder, 'page-port.json'));
  await mod({ open: { session: CHAT } });
  assert.equal(Number(links.at(-1)!.port), kept());
  // Another program holds the port the owner set there.
  const other = net.createServer().listen(0, '127.0.0.1');
  await once(other, 'listening');
  const held = (other.address() as AddressInfo).port;
  writeFileSync(join(place.folder, 'page-port.json'), JSON.stringify({ port: held }));
  try {
    await mod({ open: { session: CHAT } });
    assert.notEqual(Number(links.at(-1)!.port), held);
    assert.equal(kept(), held, 'the kept port stays as the owner set it');
    const { call } = await signIn();
    on();
    assert.equal((await call('voice_view')).data.isOffKeptPort, true, 'the page says the browser may ask again');
  } finally {
    other.close();
  }
});

test('claim 6: a ticket older than 30 seconds, or of another page, is refused; a fresh one of this page is taken', async () => {
  let at = 1_000_000;
  const sound = openPageSound({ ws: WS, now: () => at });
  open.push(async () => sound.close());
  const page = {};
  const ask = (ticket: string, caller = page) => {
    const socket = new PassThrough();
    const said: any[] = [];
    socket.on('data', chunk => said.push(chunk));
    const taken = sound.upgrade({ method: 'GET', headers: { upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-protocol': ticket, 'sec-websocket-key': randomBytes(16).toString('base64') } } as unknown as IncomingMessage, socket, caller);
    return { taken, said: () => Buffer.concat(said).toString('latin1'), socket };
  };
  const late = sound.ticket(page);
  at += 30_001;
  const refused = ask(late);
  assert.equal(refused.taken, false);
  assert.match(refused.said(), /^HTTP\/1\.1 401 /);
  assert.equal(ask(sound.ticket({})).taken, false, 'a ticket of another page');
  const fresh = sound.ticket(page);
  at += 29_000;
  const taken = ask(fresh);
  assert.equal(taken.taken, true);
  assert.match(taken.said(), /^HTTP\/1\.1 101 /);
  taken.socket.destroy();
});

// --- the sign-in that a browser keeps (ADR 0101) ---

/** One request to the page's server, as the page makes it but for what is given. */
async function ask(origin: string, path: string, body: unknown = {}, { token, headers = {} }: { token?: string; headers?: Record<string, string> } = {}) {
  const answer = await fetch(origin + path, { method: 'POST', body: JSON.stringify(body), headers: { Origin: origin, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers } });
  const text = await answer.text();
  return { status: answer.status, given: text ? JSON.parse(text) : undefined };
}
const callAs = async (origin: string, token: string, tool: string, inputs = {}) => (await ask(origin, '/call', { tool, inputs }, { token }));
const isUp = (origin: string) => fetch(origin).then(({ status }) => status === 200, () => false);

/** A service whose page, opened by a link, has its sign-in kept. */
async function serveKept(given?: Parameters<typeof serve>[0]) {
  const served = await serve(given);
  writeFileSync(join(served.place.folder, 'page-port.json'), JSON.stringify({ port: await freePort() }));
  await served.mod({ open: { session: CHAT } });
  const page = await served.signIn();
  const { key } = (await page.call('voice_keep')).data;
  /** A sign-in with a key, as the app makes it. */
  const byKey = (more = {}, with_ = key) => ask(page.origin, '/sign-in', { key: with_, ...more });
  return { ...served, page, key: key as string, origin: page.origin, byKey };
}

test('incantation C170: with no kept key the port closes with its page, and with one it stays and the key signs in', async () => {
  const { mod, signIn } = await serve();
  await mod({ open: { session: CHAT } });
  const plain = await signIn();
  await plain.leave();
  await waitFor(async () => !(await isUp(plain.origin)), 'the port is closed');

  const { page, origin, byKey, key, place } = await serveKept();
  await ask(origin, '/sign-out', {}, { token: 'none' });
  assert.deepEqual((await byKey()).given, { elsewhere: true }, 'a page is signed in, so the key alone gets no token');
  assert.ok((await page.call('voice_view')).data, 'and that page goes on');
  const taken = await byKey({ take: true });
  assert.equal(taken.status, 200);
  assert.equal(await page.call('voice_view'), '', 'the press ended the page before');
  const { given } = await callAs(origin, taken.given.token, 'voice_view');
  assert.equal(given.data.byKey, true);
  // A window that loads again goes on with its token. One that has closed gives its place to a key at once.
  assert.equal((await ask(origin, '/leave', {}, { token: taken.given.token })).status, 204);
  assert.equal((await callAs(origin, taken.given.token, 'voice_view')).status, 200);
  assert.deepEqual((await byKey()).given, { elsewhere: true }, 'it is back');
  assert.equal((await ask(origin, '/leave', {}, { token: taken.given.token })).status, 204);
  assert.ok(typeof (await byKey()).given.token === 'string');
  for (const wrong of [`${key.slice(1)}A`, '', 7]) assert.equal((await byKey({}, wrong as string)).status, 401);
  const found = readdirSync(place.folder).filter(name => /\.(json|log|bad)$/.test(name)).filter(name => readFileSync(join(place.folder, name), 'utf8').includes(key));
  assert.deepEqual(found, [], 'the key is in no file and no log');
});

test('incantation C170: after a restart of the service the key signs in with no chat and no link', async () => {
  const { service, place, origin, byKey, web } = { ...(await serveKept()), web: browser().web };
  await service!.close();
  assert.equal(await isUp(origin), false);
  const next = await startService({ place, version: '0.0.1', settings: DEFAULTS, web, home: place.folder });
  open.push(() => next!.close());
  await waitFor(() => isUp(origin), 'the port is open again');
  assert.ok(typeof (await byKey()).given.token === 'string');
});

test('incantation C171: Sign out ends the key, also on a page opened by a link, and the last one closes the port', async () => {
  const { mod, signIn, origin, byKey, key, links } = await serveKept();
  await mod({ open: { session: OTHER } });
  assert.equal(new URL(links.at(-1)!.href).origin, origin, 'a link is a second way in to the same server');
  const { token } = (await ask(origin, '/sign-in', { code: links.at(-1)!.hash.slice(1) })).given;
  assert.equal((await ask(origin, '/sign-in', { code: links.at(-1)!.hash.slice(1) })).status, 401, 'once');
  assert.deepEqual((await byKey()).given, { elsewhere: true });
  assert.equal((await ask(origin, '/sign-out', { key }, { token })).status, 204);
  await waitFor(async () => !(await isUp(origin)), 'the port is closed');
  await mod({ open: { session: CHAT } });
  await signIn();
  assert.equal((await byKey()).status, 401);
});

test('incantation C171: Sign out ends its own key alone, also with a token that has ended, and the typed command ends all and a page that keeps none', async () => {
  const { origin, byKey, key, mod, signIn } = await serveKept();
  await mod({ open: { session: CHAT } });
  const { key: other } = (await (await signIn()).call('voice_keep')).data;
  assert.equal((await ask(origin, '/sign-out', { key }, { token: 'ended' })).status, 204);
  assert.equal((await byKey()).status, 401);
  assert.deepEqual((await byKey({}, other)).given, { elsewhere: true }, 'the other one still counts');

  await mod({ open: { session: CHAT } });
  const third = (await (await signIn()).call('voice_keep')).data.key;
  await mod({ open: { session: CHAT } });
  const keepsNone = await signIn();
  assert.deepEqual(await mod({ signOut: { session: CHAT } }), { said: VOICE_PAGE_SAYS.signedOut });
  await waitFor(async () => !(await isUp(origin)), 'the port is closed');
  await assert.rejects(keepsNone.call('voice_view'), 'the open page ended too');
  await mod({ open: { session: CHAT } });
  await signIn();
  for (const ended of [other, third]) assert.equal((await byKey({}, ended)).status, 401);
});

test('incantation C48: a page goes on with its lines when its chat comes back, also while another chat\'s link waits', async () => {
  const { mod, on, page, place, links } = await serveKept();
  const { pageKey } = await mod({ open: { session: CHAT } });
  const { origin, hash } = links.at(-1)!;
  const { token } = (await ask(origin, '/sign-in', { code: hash.slice(1) })).given;
  assert.equal(await page.call('voice_view'), '', 'the link that signed in ended the page before');
  await mod({ open: { session: OTHER } });
  const back = await connect(place, { folder: work });
  open.push(async () => back.close?.());
  const again = (voice: object) => back.call('status', { engine: { config: work, voice } });
  await again({ started: { session: CHAT, pageKey } });
  on();
  await again({ heard: { session: CHAT, text: '[voice] still here' } });
  assert.deepEqual((await callAs(origin, token, 'voice_view')).given.data.lines.map(({ text }: { text: string }) => text), ['still here']);
});

test('incantation C171: a typed sign-out that could not be saved says so', async () => {
  const { place, mod } = await serveKept();
  const file = join(place.folder, 'page-keys.json');
  rmSync(file);
  mkdirSync(join(file, 'in the way'), { recursive: true });
  assert.deepEqual(await mod({ signOut: { session: CHAT } }), { said: VOICE_PAGE_SAYS.signOutUnsaved });
});

test('incantation C171: a key whose end is not saved is not called ended until it is', async () => {
  const { place, origin, key, mod, signIn } = await serveKept();
  // Another browser's key keeps the port open.
  await mod({ open: { session: CHAT } });
  await (await signIn()).call('voice_keep');
  const file = join(place.folder, 'page-keys.json');
  rmSync(file);
  mkdirSync(join(file, 'in the way'), { recursive: true });
  const signOut = async () => (await ask(origin, '/sign-out', { key })).status;
  assert.equal(await signOut(), 500);
  assert.equal(await signOut(), 500, 'the second press');
  assert.equal((await ask(origin, '/sign-in', { key })).status, 500);
  rmSync(file, { recursive: true });
  assert.equal(await signOut(), 401);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).keys.length, 1);
});

test('incantation C171: a page that closed goes with the last key', async () => {
  const { mod, links, origin, key } = await serveKept();
  await mod({ open: { session: CHAT } });
  const { token } = (await ask(origin, '/sign-in', { code: links.at(-1)!.hash.slice(1) })).given;
  assert.equal((await ask(origin, '/leave', {}, { token })).status, 204);
  assert.equal((await ask(origin, '/sign-out', { key })).status, 204);
  await waitFor(async () => !(await isUp(origin)), 'the port is closed');
});

test('incantation C170: a page whose browser has gone silent keeps no key out', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const { page, origin, byKey, on } = await serveKept();
  const held = page.call('voice_next', OFF).catch(() => undefined);
  await waitFor(async () => (await byKey()).given.elsewhere === true, 'the page is there');
  now += 11_000;
  assert.deepEqual((await byKey()).given, { elsewhere: true }, 'its look is still held, so it is there');
  on();
  assert.deepEqual(await held, { data: { isOn: true } });
  assert.deepEqual((await byKey()).given, { elsewhere: true }, 'its last answer came just now');
  now += 11_000;
  const { given } = await byKey();
  assert.ok(typeof given.token === 'string');
  assert.equal((await callAs(origin, given.token, 'voice_view')).status, 200);
});

test('incantation C170: a page signed in by its key has nothing of the last link, and no phone may keep one', async () => {
  const { mod, origin, byKey, on, service, signIn } = await serveKept();
  await mod({ open: { session: CHAT, isInPane: true, setup: true } });
  await mod({ started: { session: CHAT } });
  on();
  await mod({ heard: { session: CHAT, text: '[voice] a line of this chat' } });
  const { token } = (await byKey({ take: true })).given;
  const { data } = (await callAs(origin, token, 'voice_view')).given;
  assert.deepEqual([data.state, data.byKey, data.inPane, data.setup], ['on', true, undefined, undefined]);
  assert.deepEqual((await callAs(origin, token, 'voice_popout')).given, { refused: VOICE_PAGE_SAYS.tool });
  assert.deepEqual(await service!.voice.page({ tool: 'voice_keep' }), { refused: VOICE_PAGE_SAYS.tool }, 'a phone');
  // The link's own page still has them.
  await mod({ open: { session: CHAT } });
  const page = await signIn();
  assert.deepEqual((await page.call('voice_view')).data.lines.map(({ text }: { text: string }) => text), ['a line of this chat']);
});

test('incantation C170: before a sign-in the standing port gives the same page to all, and refuses what no page of it asks', async () => {
  const { origin, key, page } = await serveKept();
  await ask(origin, '/leave', {}, { token: 'none' });
  const answer = await fetch(origin);
  for (const { headers } of [answer, await fetch(`${origin}/worklet.js`)]) assert.equal(headers.get('cross-origin-resource-policy'), 'same-origin');
  const html = await answer.text();
  assert.ok(!html.includes(key) && !html.includes(CHAT));
  for (const headers of [{ Origin: 'https://example.com' }, { 'Sec-Fetch-Site': 'cross-site' }, { 'Sec-Fetch-Site': 'same-site' }] as Record<string, string>[]) {
    for (const path of ['/sign-in', '/call', '/leave', '/sign-out']) assert.equal((await ask(origin, path, { key }, { headers })).status, 403, `${path} ${JSON.stringify(headers)}`);
  }
  for (const path of ['/call', '/leave']) assert.equal((await ask(origin, path, { key })).status, 401, path);
  assert.equal((await ask(origin, '/sign-out', { key: 'none' })).status, 401);
  assert.ok((await page.call('voice_view')).data, 'none of it ended the page');
});

// --- the page as an app that the browser installs ---

/** A second chat on the service, in a folder of its own. */
async function chatIn(place: Awaited<ReturnType<typeof serve>>['place'], folder: string) {
  const who = await connect(place, { folder });
  // A connection closes once: a second wait for it would not end.
  let ended: Promise<unknown> | undefined;
  const end = () => (ended ??= who.close());
  open.push(end);
  return { end, mod: async (voice: object) => JSON.parse(await who.call('status', { engine: { config: work, voice } })) };
}
const THIRD = '3f2504e0-4f89-41d3-9a0c-0305e82c3303';

test('incantation C173: the app lists the chats that can take a start, hears of each that comes or goes, and starts voice in the one picked', async () => {
  const { mod, service, origin, byKey, place, run, on, off, page } = await serveKept();
  const { token } = (await byKey({ take: true })).given;
  const view = async () => (await callAs(origin, token, 'voice_view')).given.data;
  const start = async (inputs: object) => (await callAs(origin, token, 'voice_start', inputs)).given;
  const asked = () => readFileSync(join(run, 'start'), 'utf8').trim().split(' ')[1];
  const own = { chat: CHAT, folder: basename(work) };
  assert.deepEqual((await view()).chats, [own]);

  // The page's open call answers at once, not at the end of its wait: a phone's, which began before it, is still open then.
  const phones: Promise<unknown>[] = [];
  const wait = async () => {
    const order: string[] = [];
    phones.push(service!.voice.page({ tool: 'voice_next', inputs: OFF }).then(() => order.push('phone')));
    const held = callAs(origin, token, 'voice_next', OFF).then(answer => (order.push('page'), answer));
    // Answered after the call above has come in.
    await view();
    return { held, order };
  };
  const { held, order } = await wait();
  const harbour = await chatIn(place, join(work, 'harbour'));
  assert.deepEqual(await harbour.mod({ here: { session: OTHER } }), {});
  assert.deepEqual((await comes(held, 'the wait ends')).given, { data: { isOn: false } });
  assert.deepEqual(order, ['page']);
  assert.deepEqual((await view()).chats, [own, { chat: OTHER, folder: 'harbour' }]);

  assert.deepEqual(await start({ chat: OTHER }), { data: {} });
  assert.equal(asked(), OTHER);
  assert.deepEqual(await start({ chat: CHAT }), { data: {} });
  assert.equal(asked(), CHAT);
  rmSync(join(run, 'start'));
  for (const inputs of [{}, { chat: THIRD }, { chat: 5 }]) assert.deepEqual(await start(inputs), { refused: VOICE_PAGE_SAYS.notListed }, JSON.stringify(inputs));
  assert.ok(!existsSync(join(run, 'start')), 'no chat is asked');

  // Two chats that read alike are told apart, and a new session in the same window takes the place of the one before.
  const twin = await chatIn(place, join(work, 'other', 'harbour'));
  await twin.mod({ here: { session: THIRD } });
  assert.deepEqual((await view()).chats.slice(1), [{ chat: OTHER, folder: 'harbour', shortId: OTHER.slice(0, 8) }, { chat: THIRD, folder: 'harbour', shortId: THIRD.slice(0, 8) }]);
  await harbour.mod({ here: { session: THIRD } });
  assert.deepEqual((await view()).chats.slice(1), [{ chat: THIRD, folder: 'harbour' }]);

  const leaving = await wait();
  await harbour.end();
  assert.deepEqual((await comes(leaving.held, 'the wait ends')).given, { data: { isOn: false } });
  assert.deepEqual(leaving.order, ['page']);
  await twin.end();
  await waitFor(async () => (await view()).chats.length === 1, 'the chats that ended are off the list');
  assert.deepEqual(await start({ chat: THIRD }), { refused: VOICE_PAGE_SAYS.notListed });

  on();
  assert.equal((await view()).chats, undefined, 'voice is on');
  await comes(Promise.all(phones), "the phones' calls end");
  off();
  // The page of a link has no list.
  await mod({ open: { session: CHAT } });
  assert.equal(page.origin, origin);
  const linked = (await ask(origin, '/sign-in', { code: new URL((await mod({ open: { session: CHAT, isInPane: true } })).link).hash.slice(1) })).given.token;
  assert.equal((await callAs(origin, linked, 'voice_view')).given.data.chats, undefined);
});

test('incantation C175: a joined phone gets the list while no chat is known for it, hears of a change at once, and starts voice in the one picked', async t => {
  const { service, place, run } = await serve();
  const byPhone = (tool: string, inputs: object = {}) => service!.voice.page({ tool, inputs }) as Promise<any>;
  const chats = async () => (await byPhone('voice_view')).data.chats;
  const asked = () => readFileSync(join(run, 'start'), 'utf8').trim().split(' ')[1];
  assert.deepEqual(await chats(), []);
  // The call also ends by itself, after a while. Begun on a mocked clock that never moves, it can be ended by the list alone.
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const held = byPhone('voice_next', OFF);
  t.mock.timers.reset();
  const harbour = await chatIn(place, join(work, 'harbour'));
  await harbour.mod({ here: { session: OTHER } });
  assert.deepEqual(await comes(held, 'the wait ends'), { data: { isOn: false } });
  assert.deepEqual(await chats(), [{ chat: OTHER, folder: 'harbour' }]);
  assert.deepEqual(await byPhone('voice_start'), { refused: VOICE_PAGE_SAYS.noChat }, 'one chat alone is still the person\'s pick');
  assert.deepEqual(await byPhone('voice_start', { chat: THIRD }), { refused: VOICE_PAGE_SAYS.notListed });
  assert.ok(!existsSync(join(run, 'start')), 'no chat is asked');
  assert.deepEqual(await byPhone('voice_start', { chat: OTHER }), { data: {} });
  assert.equal(asked(), OTHER);

  // Once a chat has started voice, it is the known one, also under a new id or on a new connection.
  await harbour.mod({ started: { session: OTHER } });
  assert.equal(await chats(), undefined);
  await harbour.mod({ here: { session: THIRD } });
  assert.equal(await chats(), undefined);
  const tides = await chatIn(place, join(work, 'tides'));
  await tides.mod({ here: { session: OTHER } });
  await harbour.end();
  await waitFor(async () => 'refused' in (await byPhone('voice_start', { chat: THIRD })), 'its old connection has closed');
  assert.equal(await chats(), undefined, 'it came back');
  assert.deepEqual(await byPhone('voice_start'), { data: {} });
  assert.equal(asked(), OTHER);
  await tides.end();
  await waitFor(async () => (await chats())?.length === 0, 'it has closed');
});

// Holds incantation C197.
test('GRIM-881: a phone hears that the voice which is on is the one its press asked for, and no other phone and no other voice gets that word', async () => {
  const { mod, service, place, on, off } = await serve();
  const other = await chatIn(place, join(work, 'harbour'));
  await mod({ here: { session: CHAT } });
  await other.mod({ here: { session: OTHER } });
  const byPhone = (phone: string, tool: string, inputs: object = {}) => service!.voice.page({ tool, inputs }, '[voice from Ali on "Pixel"]', undefined, phone) as Promise<any>;
  const isAsked = async (phone: string) => (await byPhone(phone, 'voice_view')).data.isAsked;
  const starts = async (by: typeof mod, session: string) => { on(); await by({ started: { session } }); };
  const ends = async (by: typeof mod, session: string) => { await by({ heard: { session, ended: true } }); off(); };

  await byPhone('maya', 'voice_start', { chat: CHAT });
  on();
  assert.equal(await isAsked('maya'), undefined, 'not before the chat says that it is its voice');
  await starts(mod, CHAT);
  assert.deepEqual([await isAsked('maya'), await isAsked('omar')], [true, undefined]);
  await byPhone('omar', 'voice_start', { chat: OTHER });
  assert.equal(await isAsked('omar'), undefined, 'a press for another chat starts nothing');
  await byPhone('omar', 'voice_start', { chat: CHAT });
  assert.equal(await isAsked('omar'), true, 'a second press for the same chat');
  await ends(mod, CHAT);
  await starts(mod, CHAT);
  assert.equal(await isAsked('maya'), undefined, 'a later voice of the same chat');
  await ends(mod, CHAT);

  await byPhone('maya', 'voice_start', { chat: CHAT });
  await starts(other.mod, OTHER);
  assert.equal(await isAsked('maya'), undefined, 'another chat came first');
  await ends(other.mod, OTHER);
  await starts(mod, CHAT);
  assert.equal(await isAsked('maya'), undefined, 'and the press is over');
  await ends(mod, CHAT);

  // The chat closes with no word that its voice ended, and another voice comes on.
  await byPhone('maya', 'voice_start', { chat: OTHER });
  await starts(other.mod, OTHER);
  assert.equal(await isAsked('maya'), true);
  await other.end();
  await waitFor(async () => (await isAsked('maya')) === undefined, 'its connection has closed');
});

test('incantation C175: a page opened by a link gets the list once the chats it knows have closed, and a pick is never swapped for another chat', async () => {
  const { place, run } = await serve();
  const harbour = await chatIn(place, join(work, 'harbour'));
  const tides = await chatIn(place, join(work, 'tides'));
  await tides.mod({ here: { session: OTHER } });
  const { link } = await harbour.mod({ open: { session: CHAT, isInPane: true } });
  const { origin, hash } = new URL(link);
  const { token } = (await ask(origin, '/sign-in', { code: hash.slice(1) })).given;
  const call = async (tool: string, inputs: object = {}) => (await callAs(origin, token, tool, inputs)).given;
  const asked = () => readFileSync(join(run, 'start'), 'utf8').trim().split(' ')[1];
  assert.equal((await call('voice_view')).data.chats, undefined, 'its chat is known');
  assert.deepEqual(await call('voice_start', { chat: OTHER }), { data: {} });
  assert.equal(asked(), OTHER, 'not its own chat');
  await harbour.end();
  await waitFor(async () => 'refused' in (await call('voice_start', { chat: CHAT })), 'its chat has closed');
  assert.equal((await call('voice_view')).data.chats, undefined, 'the one picked is known');
  const desk = await chatIn(place, join(work, 'desk'));
  await desk.mod({ here: { session: THIRD } });
  await tides.end();
  await waitFor(async () => (await call('voice_view')).data.chats !== undefined, 'that one has closed too');
  assert.deepEqual((await call('voice_view')).data.chats, [{ chat: THIRD, folder: 'desk' }]);
  assert.deepEqual(await call('voice_start'), { refused: VOICE_PAGE_SAYS.noChat });
});

test('incantation C175: a page of a link whose own chat is open knows that one, also once another chat used voice last and closed', async () => {
  const { place, run } = await serve();
  const [harbour, tides] = [await chatIn(place, join(work, 'harbour')), await chatIn(place, join(work, 'tides'))];
  const { link } = await harbour.mod({ open: { session: CHAT, isInPane: true } });
  const { origin, hash } = new URL(link);
  const { token } = (await ask(origin, '/sign-in', { code: hash.slice(1) })).given;
  const call = async (tool: string, inputs: object = {}) => (await callAs(origin, token, tool, inputs)).given;
  await tides.mod({ started: { session: OTHER } });
  await tides.end();
  await waitFor(async () => 'refused' in (await call('voice_start', { chat: OTHER })), 'the other chat has closed');
  assert.equal((await call('voice_view')).data.chats, undefined);
  assert.deepEqual(await call('voice_start'), { data: {} });
  assert.equal(readFileSync(join(run, 'start'), 'utf8').trim().split(' ')[1], CHAT);
});

test('incantation C175: a page opened by a link has the lines and the room of the chat picked on it, from the pick on, and of no other', async () => {
  const { place, on, off } = await serve();
  const [harbour, tides, desk] = [await chatIn(place, join(work, 'harbour')), await chatIn(place, join(work, 'tides')), await chatIn(place, join(work, 'desk'))];
  await tides.mod({ here: { session: OTHER } });
  await desk.mod({ here: { session: THIRD } });
  const { link, pageKey } = await harbour.mod({ open: { session: CHAT, isInPane: true } });
  const { origin, hash } = new URL(link);
  const { token } = (await ask(origin, '/sign-in', { code: hash.slice(1) })).given;
  const call = async (tool: string, inputs: object = {}) => (await callAs(origin, token, tool, inputs)).given;
  const linesOf = async (chat: typeof tides, session: string, more: object = {}, pressed?: string) => {
    on();
    await chat.mod({ started: { session, ...more } });
    await chat.mod({ heard: { session, text: '[voice] Look at the tide table.' } });
    if (pressed) assert.deepEqual(await call('voice_start', { chat: pressed }), { data: {} });
    const { lines } = (await call('voice_view')).data;
    const room = await call('voice_chats');
    off();
    await call('voice_view');
    return [lines?.length, 'data' in room];
  };
  assert.deepEqual(await linesOf(tides, OTHER), [undefined, false], 'before the pick');
  assert.deepEqual(await linesOf(tides, OTHER, {}, OTHER), [undefined, false], 'a press while voice is on picks nothing');
  assert.deepEqual(await call('voice_start', { chat: OTHER }), { data: {} });
  assert.deepEqual(await linesOf(desk, THIRD), [undefined, false], 'another chat than the one picked');
  assert.deepEqual(await linesOf(harbour, CHAT, { pageKey }), [undefined, false], 'nor the chat that opened the page');
  assert.deepEqual(await linesOf(tides, OTHER), [1, true]);
});

test('incantation C176: a page that lost the chat picked on it while voice is on is told so, and gets that chat back by a press, and no other', async () => {
  const { place, on, off, run } = await serve();
  const [harbour, tides, desk] = [await chatIn(place, join(work, 'harbour')), await chatIn(place, join(work, 'tides')), await chatIn(place, join(work, 'desk'))];
  await tides.mod({ here: { session: OTHER } });
  const { link } = await harbour.mod({ open: { session: CHAT, isInPane: true } });
  const { origin, hash } = new URL(link);
  const { token } = (await ask(origin, '/sign-in', { code: hash.slice(1) })).given;
  const call = async (tool: string, inputs: object = {}) => (await callAs(origin, token, tool, inputs)).given;
  const seen = async () => {
    const { lost, lines } = (await call('voice_view')).data;
    return { lost, hasLines: lines !== undefined, hasRoom: 'data' in (await call('voice_chats')) };
  };
  const NONE = { lost: undefined, hasLines: false, hasRoom: false };
  const ALL = { lost: undefined, hasLines: true, hasRoom: true };
  await call('voice_start', { chat: OTHER });
  on();
  await tides.mod({ started: { session: OTHER } });
  assert.deepEqual(await seen(), ALL);

  // The chat is back on a new connection.
  const again = await chatIn(place, join(work, 'tides'));
  await again.mod({ started: { session: OTHER } });
  assert.deepEqual(await seen(), { ...NONE, lost: OTHER });
  for (const inputs of [{}, { chat: CHAT }, { chat: 5 }]) assert.deepEqual(await call('voice_start', inputs), { data: {} });
  assert.deepEqual(await seen(), { ...NONE, lost: OTHER }, 'no other press brings it back');
  await call('voice_start', { chat: OTHER });
  assert.deepEqual(await seen(), ALL);

  // It has a new session id on the same connection.
  await again.mod({ started: { session: THIRD } });
  assert.deepEqual(await seen(), { ...NONE, lost: THIRD });
  await call('voice_start', { chat: THIRD });
  assert.deepEqual(await seen(), ALL);

  // It changes twice before the press.
  const third = await chatIn(place, join(work, 'tides'));
  await third.mod({ started: { session: THIRD } });
  await third.mod({ started: { session: OTHER } });
  assert.deepEqual(await seen(), { ...NONE, lost: OTHER });
  // Pressed as voice ends, it starts nothing.
  rmSync(join(run, 'start'), { force: true });
  off();
  assert.deepEqual(await call('voice_start', { chat: OTHER, isAgain: true }), { data: {} });
  assert.ok(!existsSync(join(run, 'start')), 'no chat is asked');
  on();
  await call('voice_start', { chat: OTHER, isAgain: true });
  assert.deepEqual(await seen(), ALL);

  // Another chat that starts voice is not the one that was lost, and a press for it gives nothing.
  await desk.mod({ started: { session: CHAT } });
  assert.deepEqual(await seen(), NONE);
  await call('voice_start', { chat: CHAT });
  assert.deepEqual(await seen(), NONE);
  off();
});

test('incantation C176: a chat that reconnected or got a new session id while voice was off is not lost to the page that starts voice in it', async () => {
  const { place, on, off, run } = await serve();
  const harbour = await chatIn(place, join(work, 'harbour'));
  let tides = await chatIn(place, join(work, 'tides'));
  await tides.mod({ here: { session: OTHER } });
  const { link } = await harbour.mod({ open: { session: CHAT, isInPane: true } });
  const { origin, hash } = new URL(link);
  const { token } = (await ask(origin, '/sign-in', { code: hash.slice(1) })).given;
  const call = async (tool: string, inputs: object = {}) => (await callAs(origin, token, tool, inputs)).given;
  const asked = () => readFileSync(join(run, 'start'), 'utf8').trim().split(' ')[1];
  const voice = async (session: string) => {
    on();
    await tides.mod({ started: { session } });
    const { lost, lines } = (await call('voice_view')).data;
    off();
    await call('voice_view');
    return { lost, hasLines: lines !== undefined };
  };
  const SHOWN = { lost: undefined, hasLines: true };
  await call('voice_start', { chat: OTHER });
  assert.deepEqual(await voice(OTHER), SHOWN);

  await tides.end();
  tides = await chatIn(place, join(work, 'tides'));
  await tides.mod({ here: { session: OTHER } });
  assert.deepEqual(await call('voice_start'), { data: {} });
  assert.equal(asked(), OTHER);
  assert.deepEqual(await voice(OTHER), SHOWN);

  await tides.mod({ here: { session: THIRD } });
  assert.deepEqual(await call('voice_start'), { data: {} });
  assert.deepEqual(await voice(THIRD), SHOWN);

  // Its window holds another chat now, and the chat itself is open in a second one: that one is asked and followed.
  const first = tides;
  await first.mod({ here: { session: OTHER } });
  tides = await chatIn(place, join(work, 'desk'));
  await tides.mod({ here: { session: THIRD } });
  assert.deepEqual(await call('voice_start'), { data: {} });
  assert.equal(asked(), THIRD);
  assert.deepEqual(await voice(THIRD), SHOWN);
  on();
  await first.mod({ started: { session: OTHER } });
  assert.equal((await call('voice_view')).data.lines, undefined, 'the chat in the first window is not followed');
  off();
  await call('voice_view');

  // Voice that another chat had last is no pick of this page's.
  await harbour.mod({ started: { session: CHAT } });
  assert.deepEqual(await call('voice_start'), { data: {} });
  assert.equal(asked(), CHAT);
  on();
  await harbour.mod({ started: { session: CHAT } });
  assert.equal((await call('voice_view')).data.lines, undefined);
});

for (const isLinkWaiting of [false, true]) {
  test(`incantation C176: the page that a pop-out opens knows the chat picked before it${isLinkWaiting ? ', also while another link waits' : ''}`, async () => {
    // A kept sign-in lets the page go on while a newer link waits.
    const { place, on, links, origin, mod } = await serveKept();
    const tides = await chatIn(place, join(work, 'tides'));
    await tides.mod({ here: { session: OTHER } });
    const signIn = async (link: string) => (await ask(origin, '/sign-in', { code: new URL(link).hash.slice(1) })).given.token;
    const token = await signIn((await mod({ open: { session: CHAT, isInPane: true } })).link);
    await callAs(origin, token, 'voice_start', { chat: OTHER });
    on();
    await tides.mod({ started: { session: OTHER } });
    if (isLinkWaiting) await mod({ open: { session: CHAT } });
    const before = links.length;
    assert.deepEqual((await callAs(origin, token, 'voice_popout')).given, { data: { said: POP_OUT_SAYS } });
    await waitFor(() => links.length > before, 'the page opens in the browser');
    const out = await signIn(String((links as URL[]).at(-1)));
    const again = await chatIn(place, join(work, 'tides'));
    await again.mod({ started: { session: OTHER } });
    assert.equal((await callAs(origin, out, 'voice_view')).given.data.lost, OTHER);
  });
}

test('incantation C177: a press asks for the chat that its window holds now, or for the chat itself where it is open in another window', async () => {
  const { mod, service, run, place } = await serve();
  const press = async () => {
    assert.deepEqual(await service!.voice.page({ tool: 'voice_start', inputs: {} }), { data: {} });
    return readFileSync(join(run, 'start'), 'utf8').trim().split(' ')[1];
  };
  await mod({ isThere: { session: CHAT, isSent: true } });
  assert.equal(await press(), CHAT);
  // A clear, or another chat opened there.
  await mod({ here: { session: OTHER } });
  assert.equal(await press(), OTHER);
  await (await chatIn(place, join(work, 'harbour'))).mod({ here: { session: CHAT } });
  assert.equal(await press(), CHAT);
});

test('incantation C173: a chat goes by its session title and with none by the name that Brigade shows, and a Claude Code member is on the list where another app\'s is not', async t => {
  const file = join(work, 'sessions', '1.json');
  mkdirSync(join(work, 'sessions'), { recursive: true });
  t.after(() => rmSync(file, { force: true }));
  writeFileSync(file, JSON.stringify({ sessionId: CHAT, name: 'Harbour site' }));
  const { who, origin, byKey, place, run } = await serveKept({ harnesses: new Map([['stand-in', standIn()]]) });
  const { token } = (await byKey({ take: true })).given;
  const folder = checkout(join(work, 'berth'));
  assert.match(await who.call('start', request({ folder, name: 'worker' })), /worker/);
  const records = join(place.folder, 'records');
  const [{ id }] = readdirSync(records).map(file => JSON.parse(readFileSync(join(records, file), 'utf8'))).filter(record => record.name === 'worker');
  const member = await connect(place, { folder, member: id });
  open.push(() => member.close());
  const here = async () => JSON.parse(await member.call('status', { engine: { config: work, voice: { here: { session: OTHER } } } }));
  member.client({ ui: false, page: true, name: 'codex' });
  assert.match((await here()).refused, new RegExp(SEAT_REFUSALS.client));
  member.client({ ui: false, page: true, name: 'claude-code' });
  assert.deepEqual(await here(), {});
  const { chats } = (await callAs(origin, token, 'voice_view')).given.data;
  assert.deepEqual(chats, [{ chat: CHAT, title: 'Harbour site', folder: basename(work) }, { chat: OTHER, title: 'worker', folder: 'berth' }], 'the first answer has the title');
  writeFileSync(file, JSON.stringify({ sessionId: OTHER, name: 'Tide tables' }));
  // The names are read again at most every 5 seconds.
  const later = Date.now() + 5000;
  t.mock.method(Date, 'now', () => later);
  await wait(async () => (await callAs(origin, token, 'voice_view')).given.data.chats[1].title === 'Tide tables', 'the title takes the place of the name');
  assert.deepEqual((await callAs(origin, token, 'voice_start', { chat: OTHER })).given, { data: {} });
  assert.equal(readFileSync(join(run, 'start'), 'utf8').trim().split(' ')[1], OTHER);
});

// Holds incantation C197, C199.
test('GRIM-877: a start that failed, or that the chat never answered, opens no phone\'s mic in a later voice of that chat', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const { mod, service, run, on, off } = await serve();
  await mod({ here: { session: CHAT, canTell: true } });
  const byPhone = (tool: string, inputs: object = {}) => service!.voice.page({ tool, inputs }, '[voice from Ali on "Pixel"]', undefined, 'maya') as Promise<any>;
  const press = async () => {
    await byPhone('voice_start', { chat: CHAT });
    return Number(readFileSync(join(run, 'start'), 'utf8').split(' ')[0]);
  };
  const isAskedLater = async () => {
    on();
    await mod({ started: { session: CHAT } });
    const { isAsked } = (await byPhone('voice_view')).data;
    await mod({ heard: { session: CHAT, ended: true } });
    off();
    return isAsked;
  };
  for (const [is, isAsked] of [['starting', true], ['failed', undefined]] as const) {
    await mod({ step: { session: CHAT, at: await press(), is } });
    assert.equal(await isAskedLater(), isAsked, is);
  }
  const at = await press();
  await mod({ started: { session: CHAT } });
  await mod({ step: { session: CHAT, at, is: 'failed' } });
  on();
  assert.equal((await byPhone('voice_view')).data.isAsked, undefined, 'failed after the chat said that it holds voice');
  await mod({ heard: { session: CHAT, ended: true } });
  off();
  await press();
  t.mock.timers.tick(11_000);
  assert.equal(await isAskedLater(), undefined, 'silent');
});

// Holds incantation C199.
test('GRIM-877: a press is followed by the steps that its own chat tells, on the pages that may start voice there, until voice is on', async t => {
  const { mod, service, origin, byKey, run, on, off, place } = await serveKept();
  t.mock.timers.enable({ apis: ['setTimeout'] }); // a page's wait ends at news alone, never at its own limit
  const harbour = await chatIn(place, join(work, 'harbour'));
  const { token } = (await byKey({ take: true })).given;
  const phone = async () => (await service!.voice.page({ tool: 'voice_view', inputs: {} }) as any).data.start;
  const app = async () => (await callAs(origin, token, 'voice_view')).given.data.start;
  const press = async (chat: string) => {
    assert.deepEqual((await callAs(origin, token, 'voice_start', { chat })).given, { data: {} });
    return Number(readFileSync(join(run, 'start'), 'utf8').split(' ')[0]);
  };

  // A mod from before the steps says nothing of them, and no silence is taken for a failure.
  await mod({ here: { session: CHAT } });
  await press(CHAT);
  assert.equal(await app(), undefined);

  await mod({ here: { session: CHAT, canTell: true } });
  await harbour.mod({ here: { session: OTHER, canTell: true } });
  const held = callAs(origin, token, 'voice_next', OFF);
  const heldPhone = service!.voice.page({ tool: 'voice_next', inputs: OFF });
  await app();
  const at = await press(CHAT);
  assert.deepEqual((await comes(held, 'the page hears of the press')).given, { data: { isOn: false, isStarting: true } });
  assert.deepEqual(await comes(heldPhone, 'and so does a phone'), { data: { isOn: false, isStarting: true } });
  assert.deepEqual([await app(), await phone()], [{ step: 'asked', at, canCancel: true }, { step: 'asked', at, canCancel: true }]);

  const heldOn = callAs(origin, token, 'voice_next', OFF);
  await app();

  const step = (is: unknown, more = {}) => ({ step: { session: CHAT, at, is, ...more } });
  await harbour.mod(step('taken', { session: OTHER }));
  await mod(step('taken', { at: at - 1 }));
  await mod(step('opened'));
  await mod(step(['taken']));
  assert.deepEqual(await app(), { step: 'asked', at, canCancel: true }, 'another chat, an older press and an unknown word change nothing');
  for (const is of ['taken', 'busy', 'asking', 'taken', 'starting']) {
    assert.deepEqual(await mod(step(is)), {});
    assert.deepEqual(await app(), { step: is, at });
  }
  assert.deepEqual((await comes(heldOn, 'the page hears of a step')).given, { data: { isOn: false, isStarting: true } });
  await harbour.mod(step('failed'));
  assert.deepEqual(await app(), { step: 'starting', at }, 'a second window that holds the chat did not take the press');

  on();
  assert.equal(await app(), undefined);
  off();
  assert.equal(await app(), undefined, 'voice that came on ended the start');
  // The chat holds voice from when its listener's command went through, and the mic is not open yet.
  const opens = async () => {
    const at = await press(CHAT);
    await mod({ step: { session: CHAT, at, is: 'starting' } });
    await mod({ started: { session: CHAT } });
    assert.deepEqual(await app(), { step: 'starting', at });
    return at;
  };
  const failedAt = await opens();
  await mod({ step: { session: CHAT, at: failedAt, is: 'failed' } });
  await mod({ heard: { session: CHAT, ended: true } });
  assert.deepEqual(await app(), { step: 'failed', at: failedAt, isOpening: true }, 'a listener that died first is said');
  await opens();
  await mod({ heard: { session: CHAT, ended: true } });
  assert.equal(await app(), undefined, 'a voice that ended with no page looking leaves no step');
  await press(CHAT);
  const old = await chatIn(place, join(work, 'old'));
  await old.mod({ here: { session: THIRD } });
  await press(THIRD);
  assert.equal(await app(), undefined, 'a press for a chat with an older mod ends the start before it');
});

// Holds incantation C202, C203.
test('GRIM-877: a press is handed out once, to its own chat, and a Cancel, a Stop and the removal of its phone take it back', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] }); // a page's wait ends at news alone, never at its own limit
  const { mod, service, origin, byKey, run, on, off, place } = await serveKept();
  const harbour = await chatIn(place, join(work, 'harbour'));
  const { token } = (await byKey({ take: true })).given;
  const view = async () => (await callAs(origin, token, 'voice_view')).given.data;
  const pressedAt = () => Number(readFileSync(join(run, 'start'), 'utf8').split(' ')[0]);
  const press = async () => (await callAs(origin, token, 'voice_start', { chat: CHAT }), pressedAt());
  const stands = async (at: number, more = {}, from = mod) => (await from({ press: { session: CHAT, at, ...more } }) as any).stands;
  await mod({ here: { session: CHAT, canTell: true } });
  await harbour.mod({ here: { session: OTHER, canTell: true } });

  const at = await press();
  assert.equal(await stands(at), false, 'nobody took it yet');
  assert.equal(await stands(at - 1, { take: true }), false);
  assert.equal((await harbour.mod({ press: { session: OTHER, at, take: true } }) as any).stands, false, 'another chat has none');
  assert.equal(await stands(at, { take: true }), true);
  assert.equal(await stands(at, { take: true }), false, 'once');
  assert.equal(await stands(at, {}, harbour.mod), false, 'a second window did not take it');
  assert.equal(await stands(at), true);
  assert.deepEqual((await callAs(origin, token, 'voice_stop')).given, { data: {} }, 'Cancel, with no mic open yet');
  assert.equal(await stands(at), false);
  assert.equal((await view()).start, undefined);

  // The press opened the mic: the steps go on beside a voice that is on, until the chat is ready.
  const open = await press();
  const step = (is: string, more = {}) => mod({ step: { session: CHAT, at: open, is, ...more } });
  await stands(open, { take: true });
  await step('opening');
  on();
  assert.deepEqual((await view()).start, { step: 'opening', at: open, isDirect: true, canCancel: true });
  await step('busy', { isOpen: true });
  assert.deepEqual((await view()).start, { step: 'busy', at: open, isDirect: true, isOpen: true, canCancel: true });
  await step('ready', { isOpen: true });
  assert.deepEqual([(await view()).state, (await view()).start], ['on', undefined]);
  off();
  const failed = await press();
  for (const [why, shown] of [['guard-runtime', { why: 'guard-runtime' }], ['some/path here', {}]] as const) {
    const again = why === 'guard-runtime' ? failed : await press();
    await mod({ step: { session: CHAT, at: again, is: 'failed', why } });
    assert.deepEqual((await view()).start, { step: 'failed', at: again, ...shown }, 'a word that is no key goes nowhere');
  }

  const byPhone = async () => {
    await service!.voice.page({ tool: 'voice_start', inputs: { chat: CHAT } }, 'phone', undefined, 'phone-1');
    const at = pressedAt();
    await stands(at, { take: true });
    return at;
  };
  const first = await byPhone();
  service!.voice.phonesGone(['phone-2']);
  assert.equal(await stands(first), true);
  service!.voice.phonesGone(['phone-1']);
  assert.equal(await stands(first), false);
  const second = await byPhone();
  service!.voice.phonesGone();
  assert.equal(await stands(second), false, 'the room was turned off');

  // A listener that can be reached and shows nothing yet is not on, and is asked to end all the same.
  const { heard, token: key } = await channelIn(run);
  await press();
  assert.deepEqual((await callAs(origin, token, 'voice_stop')).given, { data: {} });
  assert.deepEqual(heard, [`stop ${key}\n`]);
  const third = await byPhone();
  await mod({ step: { session: CHAT, at: third, is: 'busy', isOpen: true } });
  const again = await channelIn(run);
  service!.voice.phonesGone(['phone-1']);
  await comes(again.first, 'the mic that the phone opened closes with its removal');
});

// Holds incantation C199.
test('GRIM-877: a page of a link sees the steps of its own chat alone', async () => {
  const { mod, signIn, service, place } = await serve();
  const harbour = await chatIn(place, join(work, 'harbour'));
  await mod({ here: { session: CHAT, canTell: true } });
  await harbour.mod({ here: { session: OTHER, canTell: true } });
  await mod({ open: { session: CHAT } });
  const { call } = await signIn();
  const starts = async () => (await call('voice_view')).data.start?.step;
  await harbour.mod({ isThere: { session: OTHER, isSent: true } });
  await service!.voice.page({ tool: 'voice_start', inputs: {} });
  assert.equal(await starts(), undefined);
  assert.deepEqual(await call('voice_start'), { data: {} });
  assert.equal(await starts(), 'asked');
});

// Holds incantation C199.
test('GRIM-877: a chat that leaves during a start is lost, not failed', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] }); // a page's wait ends at news alone, never at its own limit
  const { mod, service, place } = await serve();
  const harbour = await chatIn(place, join(work, 'harbour'));
  await harbour.mod({ here: { session: OTHER, canTell: true } });
  await mod({ here: { session: CHAT, canTell: true } });
  const phone = async () => (await service!.voice.page({ tool: 'voice_view', inputs: {} }) as any).data.start;
  assert.deepEqual(await service!.voice.page({ tool: 'voice_start', inputs: { chat: OTHER } }), { data: {} });
  const { at } = await phone();
  await harbour.mod({ step: { session: OTHER, at, is: 'starting' } });
  const held = service!.voice.page({ tool: 'voice_next', inputs: OFF });
  await harbour.end();
  await comes(held, 'the phone hears that the chat left');
  assert.deepEqual(await phone(), { step: 'lost', at, isOpening: true });
});

// Holds incantation C199, C202.
test('GRIM-877: a chat that died with its mic open keeps its step until another chat\'s voice starts', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] }); // a page's wait ends at news alone, never at its own limit
  const { mod, service, place, on } = await serve();
  const harbour = await chatIn(place, join(work, 'harbour'));
  await harbour.mod({ here: { session: OTHER, canTell: true } });
  await mod({ here: { session: CHAT, canTell: true } });
  const phone = async () => (await service!.voice.page({ tool: 'voice_view', inputs: {} }) as any).data.start;
  await service!.voice.page({ tool: 'voice_start', inputs: { chat: OTHER } });
  const { at } = await phone();
  await harbour.mod({ step: { session: OTHER, at, is: 'busy', isOpen: true } });
  const held = service!.voice.page({ tool: 'voice_next', inputs: OFF });
  await harbour.end();
  await comes(held, 'the phone hears that the chat left');
  on();
  assert.deepEqual(await phone(), { step: 'lost', at, isDirect: true, isOpen: true }, 'the mic may still be open');
  await mod({ started: { session: CHAT } });
  assert.equal(await phone(), undefined);
});

// Holds incantation C200.
test('GRIM-877: every page hears that the voice is still loading, and that it is ready', async () => {
  const { mod, page, service, origin, byKey, run, on } = await serveKept();
  const phone = async () => (await service!.voice.page({ tool: 'voice_view', inputs: {} }) as any).data.starting;
  await mod({ started: { session: CHAT } });
  on();
  writeFileSync(join(run, 'speakers'), JSON.stringify({ stamp: Date.now(), tags: [], starting: true }));
  assert.deepEqual([(await page.call('voice_view')).data.starting, await phone()], [true, true]);
  const { token } = (await byKey({ take: true })).given;
  assert.equal((await callAs(origin, token, 'voice_view')).given.data.starting, true);
  writeFileSync(join(run, 'speakers'), JSON.stringify({ stamp: Date.now(), tags: [] }));
  assert.deepEqual([(await callAs(origin, token, 'voice_view')).given.data.starting, await phone()], [undefined, undefined]);
});

test('incantation C173: the app has the lines of the chat that voice is on in, whichever it is, and its room', async () => {
  const { mod, origin, byKey, on, off } = await serveKept();
  const { token } = (await byKey({ take: true })).given;
  const lines = async () => (await callAs(origin, token, 'voice_view')).given.data.lines;
  const room = async () => (await callAs(origin, token, 'voice_chats')).given;
  assert.deepEqual(await room(), { refused: voiceListRefusal('voice-off') });
  on();
  await mod({ started: { session: OTHER } });
  await mod({ heard: { session: OTHER, text: '[voice] a line of that chat' } });
  assert.deepEqual(await lines(), [{ from: 'mic', who: 'You', text: 'a line of that chat' }]);
  assert.ok(Array.isArray((await room()).data.chats));
  off();
  assert.equal(await lines(), undefined, 'voice is off');
});

test('incantation C173: the port serves the manifest and the icons under the page\'s own headers, and they hold nothing of this computer', async () => {
  const { origin } = await serveKept();
  const home = await fetch(origin);
  assert.match(await home.text(), /<link rel="manifest" href="\/manifest\.webmanifest">/);
  assert.equal(home.headers.get('content-security-policy')!.match(/worker-src [^;]*/)?.[0], `worker-src ${origin}/worker.js`, 'the one worker (C174)');
  const answer = await fetch(`${origin}/manifest.webmanifest`);
  assert.deepEqual([answer.status, answer.headers.get('content-type'), answer.headers.get('cross-origin-resource-policy')], [200, 'application/manifest+json', 'same-origin']);
  const text = await answer.text();
  const manifest = JSON.parse(text);
  assert.deepEqual([manifest.name, manifest.id, manifest.start_url, manifest.scope, manifest.display, manifest.launch_handler], ['Incantation', '/', '/', '/', 'standalone', { client_mode: 'focus-existing' }]);
  for (const own of [new URL(origin).port, work, CHAT]) assert.ok(!text.includes(own));
  assert.ok(manifest.icons.length >= 3);
  for (const { src } of manifest.icons) {
    const icon = await fetch(origin + src);
    assert.deepEqual([icon.status, icon.headers.get('content-type'), icon.headers.get('cross-origin-resource-policy')], [200, 'image/png', 'same-origin'], src);
    assert.equal(Buffer.from(await icon.arrayBuffer()).subarray(1, 4).toString('latin1'), 'PNG', src);
  }
  assert.equal((await ask(origin, '/manifest.webmanifest')).status, 405);
});

test('incantation C172: with the port busy no key is made, and the command says so; with the port changed every key ends', async () => {
  const { service, place, origin } = await serveKept();
  await service!.close();
  const other = net.createServer().listen(Number(new URL(origin).port), '127.0.0.1');
  await once(other, 'listening');
  open.push(() => new Promise(done => other.close(done)));
  const again = browser();
  const next = await startService({ place, version: '0.0.1', settings: DEFAULTS, web: again.web, home: place.folder });
  const who = await connect(place, { folder: work });
  open.push(() => (who.close?.(), next!.close()));
  const mod = async (voice: object) => JSON.parse(await who.call('status', { engine: { config: work, voice } }));
  assert.equal((await mod({ open: { session: CHAT } })).said, `${VOICE_PAGE_SAYS.opened} ${VOICE_PAGE_SAYS.busyPort}`);
  const page = await again.signIn();
  assert.notEqual(page.origin, origin);
  assert.equal((await page.call('voice_keep')).refused, KEEP_REFUSALS.offPort);
  assert.equal((await page.call('voice_view')).data.isOffKeptPort, true, 'so the page offers no install');

  writeFileSync(join(place.folder, 'page-port.json'), 'not a port');
  assert.equal((await mod({ open: { session: CHAT } })).said, `${VOICE_PAGE_SAYS.opened} ${VOICE_PAGE_SAYS.movedPort}`);
  assert.equal((await mod({ open: { session: CHAT } })).said, VOICE_PAGE_SAYS.opened, 'said once');
  assert.deepEqual(JSON.parse(readFileSync(join(place.folder, 'page-keys.json'), 'utf8')).keys, []);
});

// Holds incantation C172 and brigade-panel C191.
test("the Incantation page, with its own port busy, never opens on Brigade's", async t => {
  const { service, place, origin } = await serveKept();
  await service!.close();
  const other = net.createServer().listen(Number(new URL(origin).port), '127.0.0.1');
  await once(other, 'listening');
  open.push(() => new Promise(done => other.close(done)));
  const again = browser();
  const next = await startService({ place, version: '0.0.1', settings: DEFAULTS, web: again.web, home: place.folder });
  const who = await connect(place, { folder: work });
  open.push(() => (who.close?.(), next!.close()));
  const offered = keepsFirstFree(t, join(place.folder, 'brigade-port.json'));
  await who.call('status', { engine: { config: work, voice: { open: { session: CHAT } } } });
  const page = await again.signIn();
  assert.ok(offered());
  assert.notEqual(Number(new URL(page.origin).port), offered());
});

test("incantation C172: a port that another program let go of is the page's again, with no chat asking", async t => {
  const { service, place, origin } = await serveKept();
  await service!.close();
  const other = net.createServer().listen(Number(new URL(origin).port), '127.0.0.1');
  await once(other, 'listening');
  t.mock.timers.enable({ apis: ['setInterval'] });
  const next = await startService({ place, version: '0.0.1', settings: DEFAULTS, web: browser().web, home: place.folder });
  const who = await connect(place, { folder: work });
  open.push(() => (who.close?.(), next!.close()));
  const { said } = JSON.parse(await who.call('status', { engine: { config: work, voice: { open: { session: CHAT } } } }));
  assert.equal(said, `${VOICE_PAGE_SAYS.opened} ${VOICE_PAGE_SAYS.busyPort}`);
  await new Promise(done => other.close(done));
  t.mock.timers.tick(30_000);
  await waitFor(() => isUp(origin), 'the page is served');
});

// --- the page's take and let-go in a real Chrome, with a made-up mic (incantation C28 ticket 2): on CI, where Chrome is installed, this fails rather than skips when it finds none ---

const CHROMES = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'];
const chrome = CHROMES.find(path => path && existsSync(path));
// Room for a second Chrome where the first gives no answer (GRIM-694): two silences of 95 s, and the slowest pass seen on CI is 3 s.
const IN_CHROME = { timeout: 280_000, skip: chrome === undefined && !process.env.GITHUB_ACTIONS && 'no Chrome here' };

/**
 * The page's own timers of a quarter second and more, each a wait before its next look: `window.pass()` ends all that are
 * set, and nothing else does. A wait of 10 seconds is a limit on the page's sound: it is held and never ends, so a slow Chrome is not cut off. The mic, its tracks and its audio stay on Chrome's clock.
 */
const HELD_LOOKS = `{
  const { setTimeout: later, clearTimeout: drop } = window;
  const waits = new Map();
  let last = 1e9;
  window.setTimeout = (then, ms, ...given) => (ms >= 10_000 ? ++last : ms >= 250 ? (waits.set(++last, () => then(...given)), last) : later(then, ms, ...given));
  window.clearTimeout = id => void (waits.delete(id) || drop(id));
  window.pass = () => {
    const ended = [...waits.values()];
    waits.clear();
    for (const then of ended) then();
  };
}`;

/** Starts a headless Chrome with a made-up mic that it grants with no question, driven over its own debugging connection. */
async function startChromeWithMic(t: TestContext, browser = chrome) {
  assert.ok(browser, 'the runner has this browser');
  // One of its own, for Chrome leaves the file with its port behind.
  const profile = mkdtempSync(join(work, 'profile-'));
  // On a Mac, `--use-mock-keychain` keeps Chrome from waiting on a keychain dialog that nobody sees. That this is what silenced one is not shown (GRIM-694).
  const child = spawn(browser, ['--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--use-mock-keychain', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  // A Chrome that never started sends no exit, and waiting for one would hang the run (GRIM-491).
  await once(child, 'spawn');
  const gone = new Promise(done => child.once('exit', done));
  const end = () => (child.kill('SIGKILL'), comes(gone, 'Chrome has ended'));
  t.after(end);
  // Chrome writes its port, then the path, a moment after it starts; a read that throws is a file not there yet or half-written.
  const lines: any = await waitFor(() => {
    const read = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n');
    return read[1] && read;
  }, 'Chrome has written its DevToolsActivePort');
  const socket = new WebSocket(`ws://127.0.0.1:${lines[0]}${lines[1]}`);
  await comes(new Promise((done, failed) => ((socket.onopen = done), (socket.onerror = failed))), 'Chrome takes the debugging connection');
  // The page's console and its uncaught errors, for a failure's message.
  const logs: string[] = [];
  socket.addEventListener('message', ({ data }) => {
    const { method, params } = JSON.parse(data);
    if (method === 'Runtime.consoleAPICalled') logs.push(params.args.map((arg: any) => arg.value ?? arg.description).join(' '));
    if (method === 'Runtime.exceptionThrown') logs.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    // Chrome's own words on a socket it refused: the address only, which carries no ticket.
    if (method === 'Log.entryAdded') logs.push(`log: ${params.entry.text}`);
    if (method === 'Network.webSocketHandshakeResponseReceived') logs.push(`101: ${params.response.status} ${Object.keys(params.response.headers).join(',')}`);
    if (method === 'Network.webSocketFrameError') logs.push(`frame error: ${params.errorMessage}`);
    if (method === 'Network.webSocketClosed') logs.push('socket closed');
  });
  return { tell: chromeTold(socket, t), end, logs };
}

/** A headless Chrome with a made-up mic, that answers. Gives what opens a tab. */
async function chromeWithMic(t: TestContext, browser?: string) {
  const { tell, logs } = await answeringChrome(() => startChromeWithMic(t, browser), t);
  return async (url: string) => {
    const { targetId } = await tell('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await tell('Target.attachToTarget', { targetId, flatten: true });
    await tell('Page.enable', {}, sessionId);
    await tell('Runtime.enable', {}, sessionId);
    await tell('Log.enable', {}, sessionId);
    await tell('Network.enable', {}, sessionId);
    // Voice counts as set up on this computer: nothing is in a test's home, and the wizard would open over the page once setup.mjs has said so (GRIM-854).
    // Keeps each mic track the page is given, to read whether it was stopped. DevTools' own script runs outside the page's policy.
    await tell('Page.addScriptToEvaluateOnNewDocument', { source: 'window.tracks = []; window.contexts = []; const Made = window.AudioContext; window.AudioContext = class extends Made { constructor(...a) { super(...a); window.contexts.push(this); } }; const asked = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia = async c => { const s = await asked(c); window.tracks.push(...s.getTracks()); return s; }; window.looks = 0; const sent = window.fetch; window.fetch = async (...a) => { if (String(a[1]?.body).includes("voice_setup")) return new Response(JSON.stringify({ data: { set: true, runtime: true } })); const r = await sent(...a); if (String(a[1]?.body).includes("voice_view")) window.looks++; return r; };' }, sessionId);
    await tell('Page.addScriptToEvaluateOnNewDocument', { source: HELD_LOOKS }, sessionId);
    await tell('Page.navigate', { url }, sessionId);
    const run = async (expression: string) => (await tell('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId)).result?.value;
    /** What keeps the browser from installing the page as an app, as the browser itself says. */
    const installErrors = async () => (await tell('Page.getInstallabilityErrors', {}, sessionId)).installabilityErrors.map(({ errorId }: { errorId: string }) => errorId);
    return { run, logs, installErrors, close: () => tell('Target.closeTarget', { targetId }) };
  };
}

test('claims 1 and 2, the page\'s half, in Chrome: the page opens the mic by itself, sends 20 ms frames, plays a line, and stops every track after a phone\'s take and after voice ending', IN_CHROME, async t => {
  const { mod, pipe, links, run, on, off } = await servePageMic();
  // The service's clock moves by the audio that came, 20 ms a frame, and the listener's file is written again as it does: so
  // that file is always fresh, and the limit on samples a second counts seconds of audio, however slow the Chrome is.
  const began = Date.now();
  let now = began;
  t.mock.method(Date, 'now', () => now);
  // Ends the page's held waits before each look. What one of them throws fails the wait, though a later look may go well.
  const passing = async (check: () => unknown, what: string) => {
    let threw: unknown;
    await waitFor(async () => {
      await tab.run('window.pass()').catch(problem => { threw ??= problem; });
      return check();
    }, what).catch(problem => { throw threw ?? problem; });
    if (threw) throw threw;
  };
  const waitOn = (check: () => unknown, what: string) => passing(() => {
    now = began + 20 * pipe.heard.samples.length;
    on();
    return check();
  }, what);
  const openTab = await chromeWithMic(t);
  // The page signed in by servePageMic is not Chrome's: a new link for Chrome's own.
  await mod({ open: { session: CHAT } });
  const tab = await openTab(links.at(-1)!.href);
  const tracks = () => tab.run('window.tracks.map(track => track.readyState)');
  await waitOn(() => pipe.takes() === 1, 'the page takes the mic');
  await waitOn(() => pipe.heard.samples.length >= 5, 'frames from the made-up mic').catch(async problem => {
    // What the page's audio was doing, for the run's log: its contexts' states, its tracks, and the page's own line.
    const state = await tab.run('JSON.stringify({ contexts: window.contexts.map(c => c.state), tracks: window.tracks.map(t => t.readyState), text: document.body.innerText.slice(0, 300) })').catch(silent => silent.message);
    throw new Error(`${problem.message}; ${state}; types ${pipe.heard.types.join('')}; console ${JSON.stringify(tab.logs.slice(-10))}`);
  });
  assert.ok(pipe.heard.samples.every(frame => frame.length === 640), '20 ms of 16 kHz 16-bit samples each');
  // A browser without the wider canceller is asked twice, and the first mic is let go.
  const opened = await tracks();
  assert.deepEqual([...new Set(opened.slice(0, -1)), opened.at(-1)], [...(opened.length > 1 ? ['ended'] : []), 'live']);
  assert.ok(['all', true].includes(await tab.run('window.tracks.at(-1).getSettings().echoCancellation')), 'the canceller is on, by what the browser applied');
  assert.doesNotMatch(await tab.run('document.body.innerText'), /The mic is this page|the PC's mic is used|port was busy/, 'no line while the page holds the mic');
  // A line plays in the page with no press, as it holds the mic (GRIM-266); a short silent WAV.
  const wav = Buffer.alloc(44 + 3200);
  wav.write('RIFF', 0, 'latin1');
  wav.writeUInt32LE(36 + 3200, 4);
  wav.write('WAVEfmt ', 8, 'latin1');
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16000, 24);
  wav.writeUInt32LE(32000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36, 'latin1');
  wav.writeUInt32LE(3200, 40);
  pipe.line(1, wav);
  await waitOn(() => pipe.heard.played.length === 1, 'the line is reported');
  assert.deepEqual(pipe.heard.played, [['p', 1]]);

  // A phone takes the mic: the listener writes `phone`, and the page is told to let go.
  writeFileSync(join(run, 'mic'), 'phone\n');
  await waitOn(async () => (await tracks()).every((state: string) => state === 'ended'), 'every track stopped after a phone\'s take');
  await waitOn(() => pipe.heard.types.includes('l'), 'the listener hears the page leave');

  // While the phone holds it the page looks again and again, and asks for nothing.
  const looked = await tab.run('window.looks');
  await waitOn(async () => (await tab.run('window.looks')) >= looked + 3, 'the page looks while the phone holds the mic');
  assert.equal(pipe.takes(), 1, 'no take while a phone holds the mic');

  // ffmpeg holds it again: the page takes it back by itself (S4.4), and lets go when voice ends.
  rmSync(join(run, 'mic'));
  await waitOn(() => pipe.takes() > 1, 'the page takes the mic again');
  // All of it comes down the one pipe in order: what came between the leave and the second take is all there was.
  const { types } = pipe.heard;
  assert.deepEqual(types.slice(types.indexOf('l') + 1, types.indexOf('g', types.indexOf('l'))).filter(type => type === 's'), [], 'nothing more goes up');
  assert.equal(pipe.takes(), 2, 'it asks once');
  await waitOn(async () => (await tracks()).at(-1) === 'live', 'a new live track');
  off();
  await passing(async () => (await tracks()).every((state: string) => state === 'ended'), 'every track stopped after voice ended');
  await waitFor(() => pipe.heard.types.at(-1) === 'l', 'the page left');
  await tab.close();
});

test('incantation C170: in Chrome a page that a website opens signs in by its key, and takes no mic and ends no other page before a press', IN_CHROME, async t => {
  const { mod, pipe, on, links } = await servePageMic();
  await mod({ open: { session: CHAT } });
  const { origin } = links.at(-1)!;
  const openTab = await chromeWithMic(t);
  const text = (tab: Awaited<ReturnType<typeof openTab>>) => tab.run('document.body.innerText') as Promise<string>;
  const passing = (tab: Awaited<ReturnType<typeof openTab>>, check: () => unknown, what: string) => waitFor(async () => (on(), await tab.run('window.pass()'), check()), what);
  const press = (tab: Awaited<ReturnType<typeof openTab>>, words: string) => tab.run(`[...document.querySelectorAll('button')].find(one => one.textContent === ${JSON.stringify(words)}).click()`);

  // The page of the link takes the mic by itself, and its browser keeps a key.
  const first = await openTab(links.at(-1)!.href);
  await passing(first, () => pipe.takes() === 1, 'the page of the link takes the mic');
  await first.run("dispatchEvent(new Event('appinstalled'))");
  await waitFor(() => first.run("navigator.serviceWorker.getRegistration().then(one => one?.active?.state === 'activated')"), 'the browser has the key and the worker');

  // Another address links here, as a website can.
  const website = createHttpServer((_request, response) => response.setHeader('Content-Type', 'text/html').end(`<!doctype html><a href="${origin}/">open</a>`)).listen(0, '127.0.0.1');
  await once(website, 'listening');
  t.after(() => (website.close(), website.closeAllConnections()));
  const second = await openTab(`http://127.0.0.1:${(website.address() as AddressInfo).port}/`);
  await waitFor(() => second.run("document.querySelector('a') !== null"), 'the website is there');
  await second.run("document.querySelector('a').click()");
  await waitFor(async () => /Voice is open in another window/.test(await text(second)), 'it says that voice is open elsewhere');
  assert.equal(await second.run('navigator.serviceWorker.controller !== null'), true, 'the worker is in front of it (C174)');
  assert.equal(pipe.takes(), 1);
  assert.equal(await first.run('window.tracks.at(-1).readyState'), 'live', 'the first page goes on');

  // The press ends the first page. The mic takes a press of its own.
  // Past the half second in which the page counts no press.
  await second.run('{ const { now } = Date; Date.now = () => now() + 600; }');
  await press(second, 'Use it here');
  await passing(second, async () => /Use this app's mic/.test(await text(second)), 'it offers to take the mic');
  assert.equal(pipe.takes(), 1);
  assert.equal(await second.run('window.tracks.length'), 0, 'no mic was opened');
  await press(second, "Use this app's mic");
  await passing(second, () => pipe.takes() === 2, 'the press takes the mic');
  await waitFor(async () => /Voice is open in another window/.test(await text(first).then(async said => (await first.run('window.pass()'), said))), 'the first page says where voice is');
});

const EDGES = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/usr/bin/microsoft-edge'];
for (const [name, path] of [['Chrome', chrome], ['Edge', EDGES.find(path => existsSync(path))]] as const) {
  test(`incantation C173: ${name} finds nothing that keeps the page from being installed as an app`, { timeout: 280_000, skip: path === undefined && !process.env.GITHUB_ACTIONS && `no ${name} here` }, async t => {
    const { mod, links } = await serve();
    await mod({ open: { session: CHAT } });
    assert.ok(path, `the runner has ${name}`);
    const tab = await (await chromeWithMic(t, path))(links.at(-1)!.href);
    await waitFor(async () => /Voice is ready/.test(await tab.run('document.body.innerText') as string), 'the page is signed in');
    assert.deepEqual(await tab.installErrors(), []);
    assert.deepEqual(tab.logs.filter(line => /manifest|Content Security Policy/i.test(line)), [], "the page's own policy lets its manifest and icons load");
  });

  test(`incantation C174: with the service gone ${name} shows the page for it, which goes on by itself, and Sign out takes the worker away`, { timeout: 280_000, skip: path === undefined && !process.env.GITHUB_ACTIONS && `no ${name} here` }, async t => {
    assert.ok(path, `the runner has ${name}`);
    const { service, place, mod, links } = await serve();
    writeFileSync(join(place.folder, 'page-port.json'), JSON.stringify({ port: await freePort() }));
    await mod({ open: { session: CHAT } });
    const { origin } = new URL(links.at(-1)!.href);
    const tab = await (await chromeWithMic(t, path))(links.at(-1)!.href);
    const shows = (words: RegExp, what: string) => waitFor(async () => words.test(String(await tab.run('window.pass?.(); document.body?.innerText').catch(() => ''))), what);
    await shows(/Voice is ready/, 'the page is signed in');
    assert.equal(await tab.run('navigator.serviceWorker.getRegistration().then(one => one === undefined)'), true, 'no sign-in is kept');
    // The app is installed: the browser says so, and the page keeps its sign-in.
    await tab.run("dispatchEvent(new Event('appinstalled'))");
    await waitFor(() => tab.run("navigator.serviceWorker.getRegistration().then(one => one?.active?.state === 'activated')"), 'the worker is there');
    assert.equal(await tab.run('caches.keys().then(names => names.length)'), 0);

    await service!.close();
    assert.equal(await isUp(origin), false);
    // The page that is open comes to the same words by itself, so it is marked: only the next one counts.
    await tab.run(`window.isOld = true; void (location.href = '${origin}/')`);
    await waitFor(() => tab.run("window.isOld === undefined && /Brigade is not running/.test(document.body?.innerText)").catch(() => false), 'the page for when nothing answers');
    assert.equal(await tab.run('getComputedStyle(document.querySelector("h2")).fontWeight'), '600', 'its policy lets its own style in');
    const next = await startService({ place, version: '0.0.1', settings: DEFAULTS, web: browser().web, home: place.folder });
    open.push(() => next!.close());
    await shows(/No chat is open/, 'it went on by itself, signed in by its key, with the worker in front');
    assert.equal(await tab.run('caches.keys().then(names => names.length)'), 0, 'nothing is stored');
    await tab.run('[...document.querySelectorAll("button")].find(one => one.textContent === "Sign out").click()');
    await shows(/This app is signed out/, 'signed out');
    await waitFor(() => tab.run('navigator.serviceWorker.getRegistration().then(one => one === undefined)'), 'the worker is gone');
  });
}

/** What the page's mic did: what it asked for, and what it let go of. */
type Seen = { mics: number; calls: string[]; sockets: number; tickets: string[]; stopped: number; played: number; lines: unknown[][]; sound: (...given: any[]) => unknown };
type MicAlone = { answers: Record<string, any>; onOpen?: (socket: any) => void; permission?: string; refuses?: boolean; question?: Promise<unknown> };

/**
 * page-mic.js alone, with the browser's parts made up: what it asks the browser for, the calls it makes and the sockets it opens.
 * `answers` gives the answer of each tool; `permission` what the browser says of the mic when it can tell, and `refuses` whether it then gives none,
 * once `question`, the person's answer, is in; an answer that is a function is called at each ask; `onOpen(socket)` answers what the socket hears once it is open.
 */
function pageMicAlone({ answers, onOpen = () => {}, permission, refuses = false, question }: MicAlone) {
  const seen = { mics: 0, calls: [], sockets: 0, tickets: [], stopped: 0, played: 0, lines: [], sound: () => {} } as Seen;
  class FakeSocket {
    static OPEN = 1;
    declare readyState: number;
    declare onopen?: () => void;
    declare onmessage?: (message: { data: string }) => void;
    constructor(_: unknown, [ticket]: string[]) {
      seen.sockets++;
      seen.tickets.push(ticket);
      this.readyState = 1;
      setImmediate(() => {
        this.onopen?.();
        setImmediate(() => onOpen(this));
      });
    }
    send() {}
    close() {
      this.readyState = 3;
    }
    hear(value: unknown) {
      this.onmessage?.({ data: JSON.stringify(value) });
    }
  }
  const stream = { getTracks: () => [{ stop: () => seen.stopped++ }] };
  const parts = {
    askMic: async () => {
      seen.mics++;
      await question;
      if (refuses) throw new Error('NotAllowedError');
      return stream;
    },
    hear: async () => ({ port: {} }),
    starts: async () => true,
    keeper: () => ({ keep() {}, mend() {}, mendingSince: () => undefined }),
    play: () => seen.played++,
    sound: (...given: any[]) => seen.sound(...given),
    stopLine: (_: unknown, line: string) => seen.lines.push(['stop', line]),
    levelLine: (_: unknown, line: string, db: number, ms: number) => seen.lines.push(['level', line, db, ms]),
    close: ({ stream: given, socket }: { stream?: any; socket?: FakeSocket }) => (given?.getTracks().forEach((track: any) => track.stop()), socket?.close()),
  };
  const globals = {
    micAndSpeaker: () => parts,
    WebSocket: FakeSocket,
    AudioContext: class {
      resume = async () => {};
    },
    window: { addEventListener() {} },
    navigator: permission === undefined ? {} : { permissions: { query: async () => ({ state: permission }) } },
    location: { host: '127.0.0.1:20000' },
  };
  const source = readFileSync(new URL('./page-mic.js', import.meta.url), 'utf8');
  const make = new Function(...Object.keys(globals), `${source}\nreturn createPageMic;`)(...Object.values(globals));
  const mic = make({
    call: async (tool: string) => (seen.calls.push(tool), typeof answers[tool] === 'function' ? answers[tool]() : answers[tool]),
    changed() {},
  });
  open.push(async () => mic.voiceIs(false));
  return { mic, seen };
}

test('claim 2, the page\'s half: a page voice_sound refuses never asks the browser for the mic, and a take the listener refuses is not tried again each second', { timeout: 120_000 }, async t => {
  t.mock.timers.enable({ apis: ['Date'] });
  for (const why of ['predates', 'app'] as const) {
    const { mic, seen } = pageMicAlone({ answers: { voice_view: { data: { state: 'on', micFrom: 'pc' } }, voice_sound: soundRefused(why) } });
    mic.voiceIs(true);
    await waitFor(() => seen.calls.includes('voice_sound'), `the ask, ${why}`);
    await new Promise(done => setImmediate(done));
    assert.equal(seen.mics, 0, why);
    assert.deepEqual(mic.line(), { text: SOUND_REFUSALS[why], next: SOUND_REFUSAL_NEXTS[why] });
    mic.voiceIs(false);
  }
  // The listener refuses each take: the page lets go, and asks again only after 5 seconds, then 10.
  const { mic, seen } = pageMicAlone({
    answers: { voice_view: { data: { state: 'on', micFrom: 'pc' } }, voice_sound: { data: { ticket: 't'.repeat(43) } } },
    onOpen: socket => socket.hear({ letGo: true, refused: true }),
  });
  mic.see({ state: 'on', micFrom: 'pc' });
  await waitFor(() => seen.stopped === 1, 'the first take let go');
  for (let i = 0; i < 5; i++) mic.see({ state: 'on', micFrom: 'pc' });
  await new Promise(done => setImmediate(done));
  assert.deepEqual([seen.mics, seen.sockets], [1, 1], 'no take in the 5 seconds after a refusal');
  t.mock.timers.tick(5000);
  mic.see({ state: 'on', micFrom: 'pc' });
  await waitFor(() => seen.stopped === 2, 'the second take let go');
  t.mock.timers.tick(5000);
  mic.see({ state: 'on', micFrom: 'pc' });
  await new Promise(done => setImmediate(done));
  assert.equal(seen.mics, 2, 'the second refusal waits 10 seconds');
  mic.voiceIs(false);
});

// Holds incantation C28.
test('in the Browser pane a page that the app denies the mic asks for none, says nothing of it and does not ask again; any other page is asked as before', async () => {
  for (const [inPane, permission, refuses, mics, says] of [
    [true, 'denied', true, 0, undefined],
    [true, 'prompt', true, 1, undefined],
    [true, undefined, true, 1, undefined],
    [true, 'granted', false, 1, undefined],
    [false, 'denied', true, 1, /^This browser can't use the mic/],
  ] satisfies [boolean, string | undefined, boolean, number, undefined | RegExp][]) {
    const view = { state: 'on', micFrom: 'pc', ...(inPane && { inPane }) };
    const { mic, seen } = pageMicAlone({ answers: { voice_view: { data: view }, voice_sound: { data: { ticket: 't'.repeat(43) } } }, permission, refuses });
    mic.see(view);
    await waitFor(() => seen.calls.includes('voice_sound'), 'the take');
    for (let i = 0; i < 10; i++) await new Promise(done => setImmediate(done));
    // Another look takes nothing more.
    mic.see(view);
    for (let i = 0; i < 10; i++) await new Promise(done => setImmediate(done));
    const what = JSON.stringify({ inPane, permission, refuses });
    assert.equal(seen.mics, mics, what);
    if (says === undefined) assert.equal(mic.line(), undefined, what);
    else assert.match(mic.line().text, says, what);
    mic.voiceIs(false);
  }
});

// Holds incantation C28.
test('a person who takes long over the browser\'s question still gives the page the mic: the socket opens with a ticket from after the answer, or the mic is let go', async () => {
  for (const isPhoneNow of [false, true]) {
    const view = { state: 'on', micFrom: 'pc' };
    let allow!: (value?: unknown) => void;
    let given = 0;
    let isAllowed = false;
    const { mic, seen } = pageMicAlone({
      question: new Promise(done => (allow = done)),
      answers: { voice_view: () => ({ data: view }), voice_sound: () => (isAllowed && isPhoneNow ? soundRefused('notPc') : { data: { ticket: `ticket ${++given}` } }) },
    });
    mic.see(view);
    await waitFor(() => seen.mics === 1, 'the question');
    assert.equal(seen.sockets, 0, 'no socket before the answer');
    const before = given;
    isAllowed = true;
    if (isPhoneNow) view.micFrom = 'phone';
    allow();
    await waitFor(() => mic.isHolding() || seen.stopped > 0, 'the take is over');
    if (isPhoneNow) assert.deepEqual([seen.sockets, seen.stopped, mic.line()], [0, 1, undefined], 'let go, and free to try again');
    else assert.deepEqual([seen.tickets, seen.stopped], [[`ticket ${before + 1}`], 0]);
    mic.voiceIs(false);
  }
});

test('docs/spec/incantation/03-modules.md, S8.7.3, the page\'s client: the PC\'s page hands each binary message, a line or a phone\'s voice, to the reader of kinds with its lines and voices, and never reads it as a bare line; a level and a stop go to their line (GRIM-429 claim 15)', async () => {
  const kinds: any[] = [];
  const { mic, seen } = pageMicAlone({
    answers: { voice_view: { data: { state: 'on', micFrom: 'pc' } }, voice_sound: { data: { ticket: 't'.repeat(43) } } },
    onOpen: socket => {
      const line = new Uint8Array([1, 0, 0, 0, 7, 82]).buffer;
      const voice = new Uint8Array([2, 0, 1, 0]).buffer;
      socket.onmessage({ data: line });
      socket.onmessage({ data: voice });
      socket.hear({ level: 7, db: -12, ms: 50 });
      socket.hear({ stop: 7 });
    },
  });
  seen.sound = (ctx: unknown, data: ArrayBuffer, state: any) => kinds.push({ kind: new Uint8Array(data)[0], state });
  mic.see({ state: 'on', micFrom: 'pc' });
  await waitFor(() => kinds.length === 2, 'both messages read');
  assert.deepEqual(kinds.map(k => k.kind), [1, 2]);
  assert.ok(kinds[0].state.plays instanceof Map && kinds[0].state.voices instanceof Map, 'with the page\'s lines and voices');
  assert.equal(typeof kinds[0].state.tell, 'function');
  assert.equal(seen.played, 0, 'no message goes to the bare line reader');
  await waitFor(() => seen.lines.length === 2, 'the level and the stop read');
  assert.deepEqual(seen.lines, [['level', 7, -12, 50], ['stop', 7]], 'the line is lowered, then stopped, and a level stops nothing');
  mic.voiceIs(false);
});

// Holds incantation C56.
test('browser voice_settings writes in the Browser pane and the default browser, relabels chat lines, and does the same for a phone', async () => {
  const { mod, signIn, service, on, run } = await serve();
  const settingsFile = join(run, '..', 'settings.json');
  writeFileSync(settingsFile, JSON.stringify({ engine: 'sherpa', profile: 'everly', device: { index: 0, stamp: '0123456789abcdef' }, recorder: process.platform === 'win32' ? 'C:\\fake\\ffmpeg.exe' : '/fake/ffmpeg', name: 'Pip' }));
  // Browser pane open: read and write succeed.
  const { link } = await mod({ open: { session: CHAT, isInPane: true } });
  assert.ok(link);
  const { origin, hash } = new URL(link);
  const post = async (path: string, body: any, token?: string) => (await fetch(origin + path, { method: 'POST', body: JSON.stringify(body), headers: { Origin: origin, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } })).json();
  const { token } = await post('/sign-in', { code: hash.slice(1) });
  assert.equal((await post('/call', { tool: 'voice_settings', inputs: {} }, token)).data.wisp.name, 'Pip');
  assert.equal((await post('/call', { tool: 'voice_settings', inputs: { name: 'Wren' } }, token)).data.wisp.name, 'Wren');
  // Default browser (isInPane: false): writes succeed and chat lines use the updated familiar name.
  await mod({ open: { session: CHAT, isInPane: false } });
  const { call } = await signIn();
  const saved = await call('voice_settings', { name: 'Nova' });
  assert.equal(saved.data.wisp.name, 'Nova');
  on('listening', 'on');
  await mod({ started: { session: CHAT } });
  writeFileSync(join(run, 'spoken'), JSON.stringify({ from: 0, lines: ['Hello there.'] }));
  const bView = await call('voice_view');
  assert.equal(bView.data.wisp.name, 'Nova');
  assert.equal(bView.data.lines.find((l: any) => l.from === 'chat')?.who, 'Nova', 'browser view relabels chat lines dynamically');
  // GRIM-724: a joined phone edits them too, and its view shows them.
  const byPhone = async (tool: string, inputs = {}) => (await service!.voice.page({ tool, inputs }) as { data: any }).data;
  assert.equal((await byPhone('voice_settings', { name: 'Robin' })).wisp.name, 'Robin');
  assert.equal((await byPhone('voice_view')).wisp.name, 'Robin');
  assert.equal(JSON.parse(readFileSync(settingsFile, 'utf8')).name, 'Robin');
});

test('incantation C28, GRIM-326: the page in the Browser pane shows the pop-out button, and its press opens the default browser and ends the pane\'s copy', async () => {
  const { mod, links, on, place } = await serve();
  const { link, pageKey } = await mod({ open: { session: CHAT, isInPane: true } });
  const { origin, hash } = new URL(link);
  const post = async (path: string, body: any, token?: string) => (await fetch(origin + path, { method: 'POST', body: JSON.stringify(body), headers: { Origin: origin, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } })).json();
  const { token } = await post('/sign-in', { code: hash.slice(1) });
  assert.equal((await post('/call', { tool: 'voice_view' }, token)).data.inPane, true);
  assert.deepEqual(links, [], 'no browser yet');
  on();
  const again = await connect(place, { folder: work });
  open.push(() => again.close?.());
  const renewed = (voice: object) => again.call('status', { engine: { config: work, voice } });
  assert.deepEqual(await post('/call', { tool: 'voice_popout' }, token), { data: { said: POP_OUT_SAYS } });
  // The chat comes back on a new connection between the press and the new page (GRIM-619).
  await renewed({ started: { session: CHAT, pageKey } });
  await waitFor(() => links.length === 1, 'the default browser opened once');
  await assert.rejects(post('/call', { tool: 'voice_view' }, token), "the pane's copy is over");
  // The owner's ask: it pops out the host's page, as /incantation browser opens it, never a phone's join page.
  const opened = new URL((links as URL[])[0].href);
  assert.equal(opened.protocol, 'http:', "the PC's page, not the https address phones join at");
  assert.equal(opened.hostname, '127.0.0.1');
  assert.equal(opened.port, origin.split(':').at(-1), 'the same server as the host page');
  assert.match(opened.hash, /^#[\w-]{43}$/, 'a host sign-in link, not #join=');
  const host = await (await fetch(`${opened.origin}/sign-in`, { method: 'POST', body: JSON.stringify({ code: opened.hash.slice(1) }), headers: { Origin: opened.origin, 'Content-Type': 'application/json' } })).json();
  const view = (await (await fetch(`${opened.origin}/call`, { method: 'POST', body: JSON.stringify({ tool: 'voice_view' }), headers: { Origin: opened.origin, 'Content-Type': 'application/json', Authorization: `Bearer ${host.token}` } })).json()).data;
  assert.ok(view.wisp, "the host page has the owner's settings");
  assert.equal(view.host, undefined, "and is no phone's page, which names whose session it is");
  assert.equal(view.inPane, undefined, 'and is out of the pane');
  const lines = async () => (await (await fetch(`${opened.origin}/call`, { method: 'POST', body: JSON.stringify({ tool: 'voice_view' }), headers: { Origin: opened.origin, 'Content-Type': 'application/json', Authorization: `Bearer ${host.token}` } })).json()).data.lines;
  await renewed({ heard: { session: CHAT, text: '[voice] popped out' } });
  assert.deepEqual(await lines(), [micLine('popped out')]);
});

test('GRIM-326: a page outside the pane has no pop-out button, and its press is refused', async () => {
  const { mod, links } = await serve();
  await mod({ open: { session: CHAT } });
  const page = new URL((links as URL[])[0].href);
  const post = async (path: string, body: any, token?: string) => (await fetch(page.origin + path, { method: 'POST', body: JSON.stringify(body), headers: { Origin: page.origin, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } })).json();
  const { token } = await post('/sign-in', { code: page.hash.slice(1) });
  assert.equal((await post('/call', { tool: 'voice_view' }, token)).data.inPane, undefined);
  assert.deepEqual(await post('/call', { tool: 'voice_popout' }, token), { refused: VOICE_PAGE_SAYS.tool });
  assert.equal(links.length, 1);
});

test('incantation C64: a page the mod opens for /incantation install says so in its view, and the next plain open does not', async () => {
  const { mod, signIn } = await serve();
  await mod({ open: { session: CHAT, setup: true } });
  const first = await signIn();
  assert.equal((await first.call('voice_view')).data.setup, true);
  await mod({ open: { session: CHAT } });
  const second = await signIn();
  assert.equal((await second.call('voice_view')).data.setup, undefined);
});

test('incantation C62: the Brigade page answers voice_setup, in the Browser pane too, and never to a phone', async () => {
  const { mod, service } = await serve();
  const { link } = await mod({ open: { session: CHAT, isInPane: true } });
  const { origin, hash } = new URL(link);
  const post = async (path: string, body: any, token?: string) => (await fetch(origin + path, { method: 'POST', body: JSON.stringify(body), headers: { Origin: origin, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } })).json();
  const { token } = await post('/sign-in', { code: hash.slice(1) });
  // setup.mjs itself, in this test's own home: nothing is set up there.
  const state = await post('/call', { tool: 'voice_setup', inputs: { act: 'state' } }, token);
  assert.equal(state.data.set, false);
  assert.equal(state.data.installing, false);
  // Every act answers in the pane as in any browser: the plan too, which the pane once refused.
  const plan = await post('/call', { tool: 'voice_setup', inputs: { act: 'plan', hearing: 'cohere' } }, token);
  assert.ok(Array.isArray(plan.data?.parts) && plan.data.parts.length, JSON.stringify(plan));
  assert.deepEqual(await service!.voice.page({ tool: 'voice_setup', inputs: { act: 'state' } }), { refused: VOICE_PAGE_SAYS.tool });
  // Voice on, read from the run folder, holds the mic from the wizard.
  const own = await serve();
  await own.mod({ open: { session: CHAT } });
  const { call } = await own.signIn();
  own.on();
  const level = await call('voice_setup', { act: 'level', mic: '0', stamp: '0123456789abcdef' });
  // The stand-in's call keeps a refusal's why, and fails one with no next step.
  assert.deepEqual(level, { refused: REFUSED.setupVoiceOn.split('\nNEXT:')[0] });
});

// Holds incantation C55.
test('while this computer is muted, a joined device gets the room\'s word, and the PC\'s page gets it beside its own mute', async () => {
  const { service, mod, signIn, run, on } = await serve();
  await mod({ open: { session: CHAT } });
  const { call } = await signIn();
  const device = async () => (await service!.voice.page({ tool: 'voice_view', inputs: {} }) as { data: any }).data.mic.word;
  on('muted');
  assert.equal(await device(), 'muted', 'an older listener gives no word of the room\'s');
  for (const room of ['hearing', 'speaking', 'working', 'thinking', 'listening']) {
    writeFileSync(join(run, 'speakers'), JSON.stringify({ stamp: Date.now(), tags: [], room }));
    assert.equal(await device(), room);
    const own = (await call('voice_view')).data.mic;
    assert.deepEqual([own.word, own.room], ['muted', room]);
  }
});

test('GRIM-429 claims 12 and 18: while debugTrace is on, a phone\'s view and the PC page\'s each carry debug, a phone turns it off, and off neither has it', async () => {
  const { service, mod, signIn, on, run } = await serve();
  const settings = join(run, '..', 'settings.json');
  const base = { engine: 'sherpa', profile: 'everly', device: { index: 0, stamp: '0123456789abcdef' }, recorder: process.platform === 'win32' ? 'C:\\fake\\ffmpeg.exe' : '/fake/ffmpeg' };
  writeFileSync(settings, JSON.stringify({ ...base, debugTrace: true }));
  await mod({ open: { session: CHAT, isInPane: false } });
  const { call } = await signIn();
  on('listening', 'on');
  await mod({ started: { session: CHAT } });
  const phone = await service!.voice.page({ tool: 'voice_view', inputs: {} });
  assert.equal((phone as { data: any }).data.debug, true, 'a phone\'s view says debug mode is on');
  assert.equal((await call('voice_view')).data.debug, true, 'and so does the PC page\'s');
  await service!.voice.page({ tool: 'voice_settings', inputs: { debugTrace: false } });
  assert.notEqual(JSON.parse(readFileSync(settings, 'utf8')).debugTrace, true, 'GRIM-724: whoever joined may switch it');
  assert.equal((await service!.voice.page({ tool: 'voice_view', inputs: {} }) as { data: any }).data.debug, undefined);
  assert.equal((await call('voice_view')).data.debug, undefined);
});
