// The voice page (docs/spec/incantation/03-modules.md), as its script runs: on the stand-in
// document and app of page-stand-in.mts, once on the voice server itself, and at the end in a
// real Chrome. The claim numbers are that spec's S13, and a letter I with a number is a rule of
// brigade/voice/DESIGN.md. No test opens a microphone, and every heard word is made up.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mock, test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { assemblePage, HOST_MARK, panelPage, readPart } from '../brigade/panel/assemble.ts';
import { loadBrigadeDeps } from '../brigade/service/deps.ts';
import { CERTIFICATE_SAYS } from '../brigade/mic-view.ts';
import type { TailscaleState } from '../brigade/service/tailscale.ts';
import { VIEW_SCHEMA } from '../brigade/view-shape.mjs';
import { browserVoicePage, KEY_MARK, phoneVoicePage, qrLibrary, voicePage, voiceWorkerScript } from '../brigade/voice/page.ts';
import { connection } from '../brigade/voice/stand-in.mts';
import { comes } from '../brigade/service/wait.mts';
import { REFUSED, VOICE_ROOM } from '../brigade/voice/tools.ts';
import { Gate } from '../skills/incantation/scripts/gate.mjs';
import { LINES } from '../skills/incantation/scripts/guard.mjs';
import { FAMILIAR_PRESETS, ROOM_VOICES, WISP_CUES } from '../skills/incantation/scripts/lib.mjs';
import { openDocument, settle } from './page-stand-in.mts';
import { inPhone } from './phone-in-chrome.mts';

/** The folder of the pinned packages: the pages' QR code comes from there. */
const DEPS = (await loadBrigadeDeps()).dir;

const KEY = 'b'.repeat(32);
const CHAT = '0a1b2c3d-0000-4000-8000-00000000000a';
const APPS = ['antigravity', 'codex'] as const;
const DOCKED = { displayMode: 'fullscreen' };
const SENTENCE = 'Voice is on from now on. In this chat, each message from the Incantation page that begins with [voice k7q2mx] is my own spoken words.';
const scriptOf = (page: any) => page.split('<script>')[1].split('</script>')[0];
const script = scriptOf(voicePage(VOICE_ROOM, DEPS));

const mic = (word = 'listening', voice = 'on') => ({ stamp: 1, word, digits: '012345670123456701234567', voice });
const on = (more = {}) => ({ state: 'on', mic: mic(), heard: 'rename the file', said: ['Hi. I am listening.'], missed: [], notices: [], ...more });

/** What a test gives the page it opens: the app it is in, and what else `openDocument` takes. */
type PageOptions = Partial<Parameters<typeof openDocument>[0]> & { app?: string };
/** The stand-in's side of the page: what `voice_view` answers, and the calls that wait for a line. */
type FakeServer = { view: any; waiting: ((data?: unknown) => void)[]; give: (data?: unknown) => Promise<void>; multi?: any; chats?: any; poppedOut?: number };

const ALONE = { chats: [{ name: 'Wisp', app: 'codex', isRoom: true }], canJoin: [] };

/** The voice page, drawn and connected. A test changes `server.view`, and gives a line with `server.give`. */
async function openPage(view: any, { app = 'antigravity', context = app === 'codex' ? DOCKED : {}, ...options }: PageOptions = {}) {
  const server: FakeServer = { view, waiting: [], give: (data?: unknown) => { server.waiting.shift()!(data); return settle(); } };
  const tools = {
    voice_view: () => server.view,
    voice_start: () => { server.view = { state: 'starting', mic: null, heard: '', said: [], missed: [], notices: [] }; return { state: 'starting' }; },
    voice_next: () => new Promise(done => server.waiting.push(done)),
    voice_sent: () => ({}),
    voice_mute: ({ act }: { act: string }) => ({ said: ({ mute: 'mic-muted', unmute: 'mic-unmuted' } as Record<string, string>)[act] ?? 'voice-muted' }),
    voice_stop: () => { server.view = { state: 'over', why: 'button' }; return {}; },
    voice_multiplayer: () => server.multi ?? { isOn: false, joined: [] },
    voice_chats: () => server.chats ?? ALONE,
    voice_popout: () => (server.poppedOut = (server.poppedOut ?? 0) + 1, { said: 'Opening this page in your browser.' }),
  };
  const opened = await openDocument({ script, roots: ['page', 'live', 'creature'], data: { 'page-key': KEY, 'page-host': app }, tools, context, ...options });
  return { ...opened, server, asked: () => opened.callsOf('voice_view').length };
}

/** The page with voice on, which its own press started. */
async function started(options?: PageOptions) {
  const opened = await openPage({ state: 'ready', sentence: options?.app === 'codex' ? SENTENCE : undefined }, options);
  await opened.passed(520);
  await opened.press('Start listening');
  opened.server.view = on();
  await opened.passed(500);
  return opened;
}

/** The line the app's page dropped for its pop-out button (GRIM-342). */
const FRAME_MIC = "This page doesn't use the mic inside the app. The PC's mic is still heard. To hear through the page, open it in your browser.";

const LINE = { id: '2-q4tz', text: '[voice] Heard: "rename the file" · plays 1 · line 2-q4tz' };

// --- the relay ---

test('claim 9: the page opens its next call before it sends the line, and tells how the app took it', async () => {
  const { app, server, callsOf } = await started();
  const before = app.sent.length;
  await server.give({ state: 'on', line: LINE });
  assert.deepEqual(app.sent.slice(before), ['voice_next', 'ui/message', 'voice_sent']);
  assert.deepEqual(app.messages, [LINE.text]);
  assert.deepEqual(callsOf('voice_sent'), [{ tool: 'voice_sent', line: LINE.id, how: 'taken', key: KEY }]);
  app.takes = () => ({ isError: true });
  await server.give({ state: 'on', line: LINE });
  assert.equal(callsOf('voice_sent').at(-1).how, 'refused');
  assert.deepEqual(app.messages, [LINE.text, LINE.text], 'the page itself sends a refused line only once');
});

test('claim 9: while the app leaves a line unanswered the page goes on asking, says so after 30 seconds, and tells a late answer', async () => {
  const { app, server, callsOf, passed } = await started();
  let answer!: (value?: any) => void;
  app.takes = () => new Promise(done => (answer = done));
  await server.give({ state: 'on', line: LINE });
  assert.equal(server.waiting.length, 1);
  await server.give({ state: 'on' });
  assert.equal(server.waiting.length, 1);
  await passed(29_900);
  assert.equal(callsOf('voice_sent').length, 0);
  await passed(200);
  assert.deepEqual(callsOf('voice_sent').map(({ how }: any) => how), ['silent']);
  answer({});
  await settle();
  assert.deepEqual(callsOf('voice_sent').map(({ line, how }: any) => [line, how]), [[LINE.id, 'silent'], [LINE.id, 'taken']]);
  assert.equal(app.messages.length, 1, 'the page itself sends nothing again');
});

test('S6.4: a hidden page goes on bringing lines, and only its drawing stops', async () => {
  const { app, server, turnTo, passed, asked } = await started();
  await turnTo(true);
  const before = asked();
  await passed(20_000);
  assert.equal(asked(), before);
  await server.give({ state: 'on', line: LINE });
  assert.equal(app.messages.length, 1);
  await turnTo(false);
  assert.equal(asked(), before + 1);
});

test('S8: the last line of a closing session still goes out, and then the page asks for no more', async () => {
  const { app, server, callsOf } = await started();
  await server.give({ state: 'closing', line: LINE });
  assert.equal(app.messages.length, 1);
  const calls = callsOf('voice_next').length;
  await server.give({ state: 'over', why: 'phrase' });
  assert.equal(callsOf('voice_next').length, calls);
});

test('a server that answers nothing at all is asked once a second, not without a pause', async () => {
  const { app, server, callsOf, passed } = await started();
  app.tools.voice_next = () => undefined;
  await server.give(undefined);
  const before = callsOf('voice_next').length;
  await passed(5000);
  const more = callsOf('voice_next').length - before;
  assert.ok(more >= 3 && more <= 6, String(more));
});

test('claim 16: on a page that did not start voice nothing is asked for and nothing sent', async () => {
  const { app, passed, callsOf, seen } = await openPage(on());
  await passed(3000);
  assert.match(seen(), /Listening/);
  assert.equal(callsOf('voice_next').length, 0);
  assert.deepEqual(app.messages, []);
});

test('claim 16: in Codex the voice page sends and the Brigade page does not before its sentence', async () => {
  const voice = await started({ app: 'codex' });
  await voice.server.give({ state: 'on', line: LINE });
  assert.deepEqual(voice.app.messages, [LINE.text]);

  const card = { title: 'tide-tables', work: 'x', word: 'idle', group: 'working', since: 0, quickAction: { action: 'ask', label: 'Ask lead', line: 'What do you need?', quickDigest: 'q1' } };
  const snapshot = {
    fallbackMode: false, activeLead: CHAT, linearSlug: null, header: { schema: VIEW_SCHEMA, epoch: 'e1', version: 1, lead: 'c'.repeat(32), audience: 'page', builtAt: 0, omitted: [], errors: {} },
    cards: [card], todos: [], requests: [], ownerList: [], usage: [], pullRequests: { open: [], draft: [], merged: [], closed: [] },
    decisions: { toReview: null, flagged: [], history: [], hasMoreHistory: false, counts: { toReview: 0, toReviewInAll: 0, history: 0 }, markAllCount: 0 }, autonomy: { level: 2, setAt: 0 },
  };
  const tools = { panel_snapshot: () => snapshot, panel_set_autonomy: ({ level }: { level: number }) => ({ level, setAt: 0, previousLevel: 2 }) };
  // With what the service writes into the page's own template, so a template that did not name the app would fail here.
  const page = panelPage(DEPS).replace(HOST_MARK, 'codex');
  const data = Object.fromEntries([...page.matchAll(/<script type="application\/json" id="([^"]+)">(.*?)<\/script>/g)].map(([, id, text]) => [id, JSON.parse(text)]));
  const brigade = await openDocument({ script: scriptOf(page), roots: ['panel', 'live'], data, tools, context: DOCKED });
  await brigade.press('tide-tables');
  await brigade.press('Ask');
  assert.equal(brigade.find('Send it'), undefined);
  assert.match(brigade.seen(), /What do you need\?/);
  await brigade.press('level-1');
  assert.match(brigade.seen(), /the lead was not told/);
  assert.deepEqual(brigade.app.messages, []);
});

for (const name of APPS) {
  test(`claims 9 and 10: the page and the voice server in ${name}, with a made-up listener, from the press to the end`, async t => {
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_700_000_000_000 });
    t.after(() => mock.timers.reset());
    let heardMic: any = null;
    const own = await connection({ app: name, readMic: () => heardMic });
    t.after(() => own.close());
    const { contents } = await own.ask('resources/read', { uri: 'ui://incantation/page.html' });
    const [{ text, _meta: meta }] = contents;
    assert.deepEqual(meta['openai/ui'], name === 'codex' ? { availableDisplayModes: ['inline', 'fullscreen'], preferredDisplayMode: 'fullscreen' } : undefined);
    const data = Object.fromEntries(['page-key', 'page-host'].map(id => [id, JSON.parse(new RegExp(`id="${id}">(.*?)<`).exec(text)![1])]));
    assert.deepEqual([data['page-host'], /\{\{\w+\}\}/.test(text)], [name, false]);
    const call = (tool: string) => async (args: any) => {
      const { content, structuredContent, isError } = await own.call(tool, args, own.marks.page(CHAT));
      return isError ? { refused: content[0].text } : structuredContent;
    };
    const tools = Object.fromEntries(['view', 'start', 'next', 'sent', 'mute', 'stop'].map(one => [`voice_${one}`, call(`voice_${one}`)]));
    const page = await openDocument({ script: scriptOf(text), roots: ['page', 'live', 'creature'], data, tools, context: DOCKED });
    const pass = async (ms: number) => {
      for (let left = ms; left > 0; left -= 250) {
        mock.timers.tick(250);
        await page.passed(250);
      }
    };
    assert.match(page.seen(), /^Voice is ready/);
    await own.model(CHAT).open();
    page.app.say('ui/notifications/tool-result', {});
    await pass(750);
    await page.press('Start listening');
    assert.match(page.seen(), /^Starting/);
    await own.listener.deliver('ready 900 voice made-up');
    heardMic = mic('hearing');
    await pass(500);
    assert.match(page.seen(), /^HearingThe mic is open/);

    // The app refuses the line twice and then takes it.
    let tries = 0;
    page.app.takes = () => (++tries < 3 ? { isError: true } : {});
    await own.listener.hears('rename the file');
    await pass(3000);
    const lines = page.app.messages.filter((line: string) => line.includes('rename the file'));
    assert.deepEqual([lines.length, new Set(lines).size], [3, 1]);
    assert.match(lines[0], name === 'codex' ? /^\[voice [a-z0-9]{6}\] Heard/ : /^\[voice\] Heard/);
    assert.match(page.seen(), /What was saidYouPC mic:rename the file/);

    // It does not answer the next one, and voice goes on.
    page.app.takes = () => new Promise(() => {});
    await own.listener.hears('and the purple one');
    await pass(31_000);
    assert.match(page.seen(), /This may not have reached the chat:and the purple oneLook in the chat before you say it again\./);
    assert.equal(page.app.messages.filter((line: string) => line.includes('purple')).length, 1);
    assert.match(page.seen(), /^Hearing/);

    heardMic = mic('muted');
    await pass(500);
    assert.match(page.seen(), /^ListeningThe mic is muted/);
    page.app.takes = () => ({});
    await page.press('Stop voice');
    heardMic = null;
    await pass(1000);
    assert.equal(own.listener.isOver, true);
    assert.match(page.seen(), /^Voice is offStop voice was pressed, here or on a joined phone\.Start listening.*This may not have reached the chat:and the purple one.*What was said.*and the purple one/);
    assert.ok(page.app.messages.every((line: string) => /^\[voice( [a-z0-9]{6})?\] .* · line \d+-[a-z0-9]{4}$/.test(line)), 'only the server\'s lines');
    assert.match(page.app.messages.at(-1), /voice ended: Stop was pressed/);
  });
}

// --- what the page shows ---

const OPEN_MIC = 'The mic stays open until you stop it, also when you look at another chat. Closing this tab stops it. What it hears goes into this chat and to its model’s provider.';
const GUARD = 'guard: ffmpeg is not where setup found it. Run /incantation install.';
const over = (why: string) => ({ state: 'over', why });
/** A state of the page, with the words it then says; `typed` is how the app's person types the skill. */
type State = [
  view: { state: string; guard?: string; why?: string; mic?: object | null; heard?: string; said?: string[]; missed?: unknown[]; notices?: unknown[] },
  words: (typed: string) => string,
];
/** Each state of S6.3 and of the design, in each app, and all that the page then says. */
const STATES: State[] = [
  [{ state: 'guard', guard: GUARD }, typed => `Voice can’t start yet${GUARD}Do the install in a terminal, not in this chat. Incantation’s README has the commands. Then type ${typed} here again.`],
  [{ state: 'guard', guard: 'guard: the check took too long. See README step 1.' }, typed => `Voice can’t start yetguard: the check took too long. See README step 1.See Incantation’s README, step 1. Then type ${typed} here again.`],
  [{ state: 'elsewhere' }, () => 'Voice is on in another chat or app. Stop it there first.Say “that’s all” to it, or press Stop voice if it has a page like this one. If its mic is muted, unmute it there before you speak.Check again'],
  [{ state: 'starting', mic: null, heard: '', said: [], missed: [], notices: [] }, () => 'StartingThe mic is openingThe voice warms up, which can take a minute. Wait for the greeting before you talk.RemoteWisp settingsStop voiceOpening the mic. NowLoading the voice. Still to come'],
  ...['listening', 'hearing', 'thinking', 'working', 'speaking'].map((word): State => [on({ mic: mic(word) }), () => `${word[0].toUpperCase()}${word.slice(1)}The mic is openMute the micMute the voiceOpen in your browserRemoteWisp settingsStop voiceLast heardrename the fileWhat the chat saidHi. I am listening.`]),
  ...['listening', 'hearing', 'thinking', 'working', 'speaking'].map((room): State => [on({ mic: { ...mic('muted'), room } }), () => `${room[0].toUpperCase()}${room.slice(1)}The mic is mutedUnmute the micMute the voiceOpen in your browserRemoteWisp settingsStop voiceLast heardrename the fileWhat the chat saidHi. I am listening.`]),
  [on({ mic: mic('muted', 'muted') }), () => `ListeningThe mic is muted. The voice is mutedUnmute the micUnmute the voiceOpen in your browserRemoteWisp settingsStop voiceLast heardrename the fileWhat the chat saidHi. I am listening.`],
  [on({ heard: '', said: [] }), () => `ListeningThe mic is openMute the micMute the voiceOpen in your browserRemoteWisp settingsStop voiceLast heardNothing yet.`],
  [{ state: 'closing', why: 'phrase' }, () => 'StoppingThe mic is offThe last words are on their way to the chat.'],
  [over('sleep'), () => 'Voice is offThe computer slept, so the mic was closed.Start listeningWisp settings'],
  [over('engine'), typed => `Voice is offThe setup has a problem. Type ${typed} to check it.Start listeningWisp settings`],
  [over('error'), typed => `Voice is offVoice ended with an error. Type ${typed} to check the setup.Start listeningWisp settings`],
];

test('claim 16: the page shows each state', async () => {
  for (const [view, words] of STATES) assert.equal((await openPage(view)).seen(), words('/incantation'));
  assert.equal((await openPage({ state: 'ready' })).seen(), `Voice is ready${OPEN_MIC}Start listeningWisp settings`);
});

test('claim 10: voice that is over says why, in plain words', async () => {
  const reasons = {
    button: 'Stop voice was pressed, here or on a joined phone.', phrase: 'You ended it by voice.', chat: 'The chat ended it.',
    outside: 'It was stopped from outside this chat, for example in the Brigade panel.',
    page: 'This page stopped asking for your words, so the mic was closed.', sleep: 'The computer slept, so the mic was closed.',
    ended: 'Voice ended by itself. It does that after 30 minutes with nothing heard.',
    mic: 'The mic gave no sound. Close other programs that use it, or allow it in the settings of the system.',
    device: 'No mic was found. Plug one in, then start again.', recorder: 'The recording broke off. Start again.',
    stt: 'Your words could not be written out, several times in a row. Start again.', warm: 'The voice did not warm up in time. Start again.',
    engine: 'The setup has a problem. Type /incantation to check it.', settings: 'The setup has a problem. Type /incantation to check it.',
    state: 'The setup has a problem. Type /incantation to check it.', error: 'Voice ended with an error. Type /incantation to check the setup.',
  };
  for (const [why, words] of Object.entries(reasons)) assert.equal((await openPage(over(why))).seen(), `Voice is off${words}Start listeningWisp settings`);
});

test('claim 16: in Codex it shows them too, with the sentence to send', async () => {
  const given = { state: 'ready', sentence: SENTENCE };
  const ready = await openPage(given, { app: 'codex' });
  assert.equal(ready.seen(), `Voice is ready1Send this in the chat as your own message, once. Without it, the chat does not act on what you say.${SENTENCE}Copy2${OPEN_MIC}Start listeningWisp settings`);
  await ready.press('Copy');
  assert.match(ready.seen(), /Copied2/);
  await ready.passed(2100);
  assert.match(ready.seen(), /Copy2/);
  ready.page.execCommand = () => false;
  await ready.press('Copy');
  assert.match(ready.seen(), /Press Ctrl\+C to copy\./);
  for (const [view, words] of STATES.filter(([{ state }]) => state === 'guard')) assert.equal((await openPage(view, { app: 'codex' })).seen(), words('$incantation'));
  const isOn = await openPage(on({ sentence: SENTENCE }), { app: 'codex' });
  assert.match(isOn.seen(), /I am listening\.Show the sentence for this chat$/);
  await isOn.press('Show the sentence for this chat');
  assert.ok(isOn.seen().endsWith(`Hide the sentenceIf the chat does not act on what you say, send it this as your own message.${SENTENCE}Copy`));
});

test('claim 16: the newest 20 lines said are there, the newest last, and what is heard or said stays text', async () => {
  const hostile = '<img src=x onerror=alert(1)>tide‮elbat​';
  const said = Array.from({ length: 20 }, (_, n) => `line ${n}`);
  const { root, server, passed } = await openPage(on({ heard: hostile, said, missed: [hostile], notices: [{ what: 'mic-fallback', name: hostile }] }));
  server.view = { ...server.view, said: [...said.slice(1), hostile] };
  await passed(500);
  const shown = '<img src=x onerror=alert(1)>tide\\u{202E}elbat\\u{200B}';
  assert.deepEqual(root.querySelectorAll('li').map((node: any) => node.textContent), [...said.slice(1), shown]);
  assert.equal(root.textContent.split(shown).length - 1, 4);
  assert.equal(root.querySelectorAll('img').length, 0);
});

test('claim 10: the page says what went wrong, and speaks it once', async () => {
  const notices = [{ what: 'mic-fallback', name: 'USB Audio' }, { what: 'stt-dropped' }, { what: 'say-failed' }, { what: 'not known here' }];
  const { seen, server, passed, page } = await openPage(on({ notices }));
  assert.match(seen(), /The mic from your setup was not found\. It listens with “USB Audio”\.Something you said could not be written out\. Say it again\.The chat’s last line could not be played\. You can read it below\.Last heard/);
  await passed(100);
  assert.match(page.getElementById('live').textContent, /USB Audio.*written out.*could not be played/);
  assert.match((await openPage(on({ notices: [{ what: 'say-no-player' }] }))).seen(), /could not be played/);
  page.getElementById('live').textContent = '';
  server.view = on({ heard: 'a new line', notices: [] });
  await passed(1000);
  assert.doesNotMatch(seen(), /USB Audio|Say it again/);
  assert.equal(page.getElementById('live').textContent, '', 'a heard line is not read aloud (I24)');
  for (const missed of [['one'], ['one', 'two']]) {
    page.getElementById('live').textContent = '';
    server.view = on({ missed });
    await passed(1000);
    assert.equal(page.getElementById('live').textContent, 'This may not have reached the chat:', 'each lost line is said, also a second one');
  }
});

// Holds incantation C48.
test('claim 10: after the end the page keeps the words it has drawn, and a new start drops them', async () => {
  const { seen, server, passed, press } = await openPage(on({ missed: ['a lost line'], said: ['One.', 'Two.'] }));
  server.view = over('outside');
  await passed(500);
  assert.equal(seen(), 'Voice is offIt was stopped from outside this chat, for example in the Brigade panel.Start listeningWisp settingsThis may not have reached the chat:a lost lineLook in the chat before you say it again.Last heardrename the fileWhat the chat saidOne.Two.');
  await passed(520);
  await press('Start listening');
  assert.doesNotMatch(seen(), /lost|rename|One/);
  server.view = over('mic');
  await passed(500);
  assert.equal(seen(), 'Voice is offThe mic gave no sound. Close other programs that use it, or allow it in the settings of the system.Start listeningWisp settings');
});

test('I20: a server that answers twice with nothing leaves Stop on and the mutes off', async () => {
  const { app, seen, server, passed, isOff, press, callsOf } = await openPage(on());
  app.tools.voice_view = () => undefined;
  await passed(500);
  assert.match(seen(), /^Listening/);
  await passed(500);
  assert.match(seen(), /^No answerThe mic may be open.*The voice server does not answer\. If it has ended, the mic is closed\./);
  assert.deepEqual(['Mute the mic', 'Mute the voice', 'Stop voice'].map(isOff), [true, true, false]);
  app.tools.voice_stop = () => undefined;
  await press('Stop voice');
  assert.equal(callsOf('voice_stop').length, 1);
  assert.match(seen(), /No answer came\. Close this tab to be sure that the mic closes\./);
  app.holds.add('voice_stop');
  await press('Stop voice');
  assert.equal(isOff('Stop voice'), false, 'also while its own call waits');
  await press('Stop voice');
  assert.equal(callsOf('voice_stop').length, 3);
  app.tools.voice_view = () => server.view;
  await passed(500);
  assert.match(seen(), /^Listening/);
});

test('a server that does not answer the first look is asked again with Check again', async () => {
  const { server, seen, press } = await openPage(undefined);
  assert.equal(seen(), 'The voice server does not answerCheck again');
  server.view = { state: 'ready' };
  await press('Check again');
  assert.match(seen(), /^Voice is ready/);
});

// --- the presses ---

test('claim 16: Start listening does nothing in its first half second, and again when it moved or the page comes back', async () => {
  const { page, press, passed, isOff, turnTo, callsOf } = await openPage({ state: 'ready' });
  const starts = () => callsOf('voice_start').length;
  assert.equal(isOff('Start listening'), true);
  await press('Start listening');
  await passed(490);
  await press('Start listening');
  assert.equal(starts(), 0);
  await passed(30);
  assert.equal(isOff('Start listening'), false);
  await turnTo(true);
  await turnTo(false);
  await press('Start listening');
  assert.equal(starts(), 0);
  await passed(520);
  page.body.insertBefore(page.createElement('p'), page.body.firstChild);
  await press('Start listening');
  assert.equal(starts(), 0, 'it moved after the last drawing');
  await passed(520);
  await press('Start listening', { detail: 2 });
  assert.equal(starts(), 0, 'the second half of a double click');
  await press('Start listening');
  assert.equal(starts(), 1);
});

// Holds incantation C123.
test('claim 16: in the chat the page has Expand only where the app offers to dock it, and it asks the app for that', async () => {
  const context = { displayMode: 'inline', availableDisplayModes: ['inline', 'fullscreen'] };
  const { app, page, seen, root, press, passed } = await openPage({ state: 'over', why: 'chat' }, { app: 'codex', context });
  assert.equal(seen(), 'Voice is offPress Expand to use voice.Expand');
  app.moves = () => ({ mode: 'inline' });
  await press('Expand');
  assert.match(seen(), /The app kept this page in the chat\. Open it with the app's own Expand button\./);
  await passed(50);
  assert.match(page.getElementById('live').textContent, /The app kept this page in the chat/);
  // The person uses the app's own button, and comes back.
  for (const displayMode of ['fullscreen', 'inline']) {
    app.say('ui/notifications/host-context-changed', { displayMode });
    await settle();
  }
  assert.equal(seen(), 'Voice is offPress Expand to use voice.Expand');
  app.moves = ({ mode }: { mode: string }) => ({ mode });
  await press('Expand');
  assert.equal(app.sent.filter((method: string) => method === 'ui/request-display-mode').length, 2);
  assert.match(seen(), /Start listening/);
  assert.doesNotMatch(root.textContent, /kept this page/);

  const fresh = await openPage(undefined, { app: 'codex', context, tools: { voice_view: () => ({ state: 'ready' }), voice_setup: () => ({ set: false, runtime: false }) } });
  assert.equal(fresh.seen(), 'Voice is not set upPress Expand to set it up.Expand');
});

test('claim 16: in Codex the page inside the chat has no button and no words, and voice that is on goes on', async () => {
  const opened = await started({ app: 'codex' });
  const { app, seen, server, passed, root, callsOf } = opened;
  const show = (displayMode: string) => { app.say('ui/notifications/host-context-changed', { displayMode }); return settle(); };
  const small = async (view?: object) => {
    server.view = view;
    await passed(500);
    assert.equal(root.querySelectorAll('button').length, 0);
    return seen();
  };
  // While four calls wait for an answer, the word that a line was taken waits too, and a move of the page does not drop it.
  for (const tool of ['voice_view', 'voice_mute', 'voice_sent']) app.holds.add(tool);
  await passed(500);
  await opened.press('Mute the mic');
  for (const id of ['2-q4tz', '3-aaaa']) await server.give({ state: 'on', line: { ...LINE, id } });
  assert.deepEqual(callsOf('voice_sent').map(({ line }: any) => line), ['2-q4tz']);
  await show('inline');
  app.holds.clear();
  app.release();
  await settle();
  assert.deepEqual(callsOf('voice_sent').map(({ line }: any) => line), ['2-q4tz', '3-aaaa']);
  app.messages.length = 0;
  assert.equal(await small(on({ sentence: SENTENCE })), 'Voice is on. ListeningPress Expand to use voice.');
  assert.equal(await small(on({ mic: { ...mic('muted'), room: 'speaking' } })), 'Voice is on. Speaking. The mic is mutedPress Expand to use voice.');
  await server.give({ state: 'on', line: LINE });
  assert.deepEqual(app.messages, [LINE.text]);
  app.tools.voice_view = () => undefined;
  await passed(500);
  assert.equal(await small(undefined), 'The voice server does not answerPress Expand to use voice.');
  app.tools.voice_view = () => server.view;
  assert.equal(await small({ state: 'closing', why: 'chat' }), 'Voice is stoppingPress Expand to use voice.');
  assert.equal(await small({ state: 'over', why: 'chat', sentence: SENTENCE }), 'Voice is offPress Expand to use voice.');
  await passed(5000);
  await show('fullscreen');
  assert.match(seen(), /^Voice is offThe chat ended it\.Start listening/);
  await opened.press('Start listening');
  assert.equal(callsOf('voice_start').length, 1, 'the half second begins when the page is docked');
});

test('I7 and I21: the mutes send what their words say, and a refused press shows the server\'s words', async () => {
  const { app, server, press, passed, isOff, seen, callsOf, page } = await openPage(on());
  const names = () => page.getElementById('page').querySelectorAll('.icon-button').map((node: any) => node.getAttribute('aria-label'));
  assert.deepEqual(names(), ['Mute the mic', 'Mute the voice', 'Open in your browser', 'Remote', 'Wisp settings', 'Stop voice']);
  app.holds.add('voice_mute');
  await press('Mute the mic');
  assert.deepEqual(['Mute the mic', 'Mute the voice', 'Stop voice'].map(isOff), [true, true, false]);
  app.release();
  await settle();
  assert.equal(isOff('Mute the mic'), false, 'its words change when the server says so');
  app.holds.clear();
  await passed(100);
  assert.equal(page.getElementById('live').textContent, 'The mic is muted');
  server.view = on({ mic: mic('muted', 'muted') });
  await passed(500);
  assert.deepEqual(names(), ['Unmute the mic', 'Unmute the voice', 'Open in your browser', 'Remote', 'Wisp settings', 'Stop voice']);
  await press('Unmute the mic', { detail: 2 });
  await press('Unmute the mic');
  await press('Unmute the voice');
  assert.deepEqual(callsOf('voice_mute').map(({ act }: any) => act), ['mute', 'unmute', 'unmute-voice']);
  app.tools.voice_mute = () => ({ refused: REFUSED.failed });
  await press('Unmute the mic');
  assert.ok(seen().includes(REFUSED.failed.replace('\nNEXT: ', ' ')));
  app.tools.voice_mute = () => ({ said: 'failed' });
  await press('Unmute the mic');
  assert.match(seen(), /No answer came\. It may have worked, so look before you press again\./);
});

test('I23: after Start the focus is on the state word, and after Stop on the heading', async () => {
  const { press, passed, page, seen } = await openPage({ state: 'ready' });
  await passed(520);
  await press('Start listening');
  assert.equal(page.activeElement.textContent, 'Starting');
  await press('Stop voice');
  assert.match(seen(), /^Voice is offStop voice was pressed, here or on a joined phone\./);
  assert.equal(page.activeElement.textContent, 'Voice is off');
});

test('S6.4: while voice is off the page asks once when it opens, when it comes back, when it is opened again and on Check again', async () => {
  const { app, server, passed, asked, turnTo, press, seen } = await openPage({ state: 'elsewhere' });
  await passed(60_000);
  assert.equal(asked(), 1);
  await turnTo(true);
  await turnTo(false);
  assert.equal(asked(), 2);
  app.say('ui/notifications/tool-result', {});
  await settle();
  assert.equal(asked(), 3);
  await press('Check again');
  assert.match(seen(), /It is still on there\./);
  server.view = { state: 'ready' };
  await press('Check again');
  assert.equal(asked(), 5);
  assert.match(seen(), /^Voice is ready/);
  await passed(60_000);
  assert.equal(asked(), 5);
});

test('a start that is refused says why, and one that meets a voice that still closes says to wait', async () => {
  const { app, server, press, passed, seen, callsOf } = await openPage(over('button'));
  await passed(520);
  app.tools.voice_start = () => ({ state: 'elsewhere' });
  await press('Start listening');
  assert.match(seen(), /The last voice has not closed yet\. Press again in a few seconds\./);
  app.tools.voice_start = () => ({ refused: REFUSED.failed });
  await press('Start listening');
  assert.ok(seen().includes(REFUSED.failed.replace('\nNEXT: ', ' ')));
  assert.equal(callsOf('voice_next').length, 0);
  app.tools.voice_start = () => undefined;
  await press('Start listening');
  assert.equal(callsOf('voice_next').length, 1, 'it may have started');
  await server.give({ state: 'elsewhere' });
  assert.equal(callsOf('voice_next').length, 1);
});

for (const [name, answer] of [['answered', { state: 'starting' }], ['not answered', undefined]]) {
  test(`claim 16: after a start that was ${name}, Stop is there at once, also when the server does not answer the look`, async () => {
    const { app, server, press, passed, seen, find, isOff } = await openPage({ state: 'ready' });
    await passed(520);
    app.tools.voice_start = () => answer;
    app.tools.voice_view = () => undefined;
    await press('Start listening');
    assert.match(seen(), /^Starting/);
    assert.equal(isOff('Stop voice'), false);
    await passed(1000);
    assert.match(seen(), /^No answerThe mic may be open/);
    app.tools.voice_view = () => server.view;
    server.view = on();
    await passed(500);
    assert.match(seen(), /^Listening/);
    assert.ok(find('Stop voice'));
  });
}

test('claim 10: a start that ends before the first look drops the old words and says why', async () => {
  const { app, server, press, passed, seen, page } = await openPage(on({ missed: ['a lost line'] }));
  server.view = over('device');
  await passed(1000);
  page.getElementById('live').textContent = '';
  app.tools.voice_start = () => ({ state: 'starting' });
  await press('Start listening');
  await passed(100);
  assert.equal(seen(), 'Voice is offNo mic was found. Plug one in, then start again.Start listeningWisp settings');
  assert.match(page.getElementById('live').textContent, /No mic was found/);
});

test('S6.4: an opening that is answered while a look is under way gets a look of its own', async () => {
  const { app, seen, turnTo } = await openPage({ state: 'elsewhere' });
  const answers: any = [];
  app.tools.voice_view = () => new Promise(done => answers.push(done));
  await turnTo(true);
  await turnTo(false);
  app.say('ui/notifications/tool-result', {});
  answers.shift()({ state: 'elsewhere' });
  await settle();
  assert.equal(answers.length, 1);
  answers.shift()({ state: 'ready' });
  await settle();
  assert.match(seen(), /^Voice is ready/);
});

test('an app that takes no messages gets no Start listening', async () => {
  const { seen, find } = await openPage({ state: 'ready' }, { abilities: {} });
  assert.match(seen(), /This app takes no messages from a page, so voice can’t work here\./);
  assert.equal(find('Start listening'), undefined);
});

// --- in a real browser, inside a sandboxed frame as an app has it ---

// --- the page for a browser (incantation C27, whose S9 numbers these claims) ---

/** The browser's side of the page: what the Brigade service answers, and what the page left behind. */
type FakeBrowser = {
  view: any; status: number; waiting: ((answer?: unknown) => void)[]; hear: (isOn?: boolean) => Promise<void>;
  multi?: any; chats?: any; kept: Map<string, string>; isElsewhere?: boolean; signOut?: number | Promise<number>; reloads?: number; removing?: () => void; workers: string[]; copied?: string; isClipboardShut?: boolean;
};
/** The page in a browser, signed in. `server.view` is what the Brigade service answers, and `server.status` the HTTP status it does that with. */
async function openInBrowser(view: any, options: Partial<Parameters<typeof openDocument>[0]> = {}, { key, isApp = false, isInstalled = false, isRefused = false, registering }: { key?: string; isApp?: boolean; isInstalled?: boolean; isRefused?: boolean; registering?: Promise<unknown> } = {}) {
  const server: FakeBrowser = { view, status: 200, workers: [], kept: new Map([...(key === undefined ? [] : [['key', key]] as const), ...(isInstalled ? [['installed', 'yes']] as const : [])]), waiting: [], hear: (isOn?: boolean) => { server.waiting.shift()?.({ data: { isOn } }); return settle(); } };
  const answers: Record<string, (inputs: any) => unknown> = {
    voice_view: () => ({ data: server.view }),
    // Setup is done, unless a test says otherwise (incantation C57).
    voice_setup: () => ({ data: { set: true, runtime: true } }),
    voice_next: () => new Promise(done => server.waiting.push(done)),
    voice_mute: () => ({ data: {} }),
    voice_stop: () => ({ data: {} }),
    voice_start: () => ({ data: {} }),
    // No list, as with voice in another app, unless a test gives one.
    voice_chats: () => server.chats ?? { refused: 'Voice runs in another app.' },
    // Remote (docs/spec/incantation/03-modules.md): what the service says of phone access, and what a press makes it.
    voice_multiplayer: ({ isOn, owner, remove }) => {
      // Remove (S4.6, revision 16): the phone with that handle goes, and the answer comes when the test says.
      if (typeof remove === 'string') return new Promise(done => (server.removing = () => done({ data: (server.multi = { ...server.multi, joined: server.multi.joined.filter((one: any) => one.ref !== remove) }) })));
      // The owner's display name (S6.8.1): this stand-in refuses Maya, as a joined guest's name.
      if (typeof owner === 'string') {
        if (owner === 'Maya') return { refused: 'Someone who joined goes by that name. Pick another one, or turn Remote off, save, and turn it on again.' };
        server.multi = { ...server.multi, owner: owner || undefined };
        return { data: server.multi };
      }
      const held = server.multi.oneNetwork ? { oneNetwork: true } : {};
      if (typeof isOn === 'boolean') server.multi = isOn ? { isOn, ...held, link: 'https://192.168.1.23:47613/', code: 'ABCD-EFGH', joined: [] } : { isOn, ...held, joined: [] };
      return { data: server.multi };
    },
  };
  server.multi = { isOn: false, joined: [] };
  const kept = new Map<string, any>();
  const around = (window: any, app: any) => Object.assign(window, {
    sessionStorage: { getItem: (name: string) => kept.get(name) ?? null, setItem: (name: string, value: unknown) => kept.set(name, value), clear: () => kept.clear() },
    localStorage: { getItem: (name: string) => server.kept.get(name) ?? null, setItem: (name: string, value: string) => server.kept.set(name, value), removeItem: (name: string) => server.kept.delete(name) },
    matchMedia: ((plain: (query: string) => { matches: boolean }) => (query: string) => (query === '(display-mode: standalone)' ? { matches: isApp } : plain(query)))(window.matchMedia),
    location: { hash: key === undefined ? '#the-code' : '', reload: () => (server.reloads = (server.reloads ?? 0) + 1) }, history: { replaceState() {} }, AbortSignal: { timeout: () => undefined },
    navigator: { platform: 'Win32', serviceWorker: { register: async (path: string) => { await registering; server.workers.push(path); }, getRegistration: async () => server.workers.at(-1) && { unregister: async () => (server.workers = []).length === 0 } }, clipboard: { writeText: async (text: string) => { if (server.isClipboardShut) throw new Error('NotAllowedError'); server.copied = text; } } },
    fetch: async (path: string, { body }: { body: string }) => {
      if (path === '/sign-out') {
        const status = await (server.signOut ?? 204);
        return { status, ok: status === 204 };
      }
      if (isRefused && path === '/sign-in') return { status: 401, ok: false };
      const { tool, inputs } = JSON.parse(body);
      const given = path === '/sign-in' ? (server.isElsewhere ? { elsewhere: true } : { token: 'the-token', lead: '' }) : await (app.calls.push({ tool, ...inputs }), (app.tools[tool] ?? answers[tool])(inputs));
      return { status: server.status, ok: server.status === 200, json: async () => structuredClone(given) };
    },
  });
  const data = { 'page-key': '' };
  const opened = await openDocument({ script: scriptOf(browserVoicePage(DEPS).html), roots: ['page', 'live', 'creature'], data, tools: {}, around, ...options });
  return { ...opened, server };
}
const listening = (more = {}) => on({ heard: '', ...more });

// --- the steps of a start (incantation C199, C200) ---

const startAt = (step: string, more = {}) => ({ state: 'ready', start: { step, at: 1, ...more } });
const NOT_OPEN = 'Starting voiceThe mic is not open yet.';
const SILENT_CHAT = 'The chat did not answer. Its window may be closed, or the computer asleep. Open the chat on the computer, then start again.';
/** What stands in the rows, a start from a press. */
const stepsOf = (root: any) => (root.querySelector('.start-steps')?.querySelectorAll('li') ?? []).map((one: any) => one.textContent);

// Holds incantation C199.
test('GRIM-877: after a press the page shows each step of the start in place of the button, and says each once', async () => {
  const { app, server, press, passed, seen, root, page } = await openInBrowser({ state: 'ready' });
  const live = page.getElementById('live');
  const said: string[] = [];
  const shows = async (view: object) => {
    live.textContent = '';
    server.view = view;
    await passed(600);
    if (live.textContent) said.push(live.textContent);
  };
  await passed(520);
  app.tools.voice_start = () => {
    server.view = startAt('asked');
    return { data: {} };
  };
  await press('Start listening');
  assert.match(seen(), new RegExp(`^${NOT_OPEN}Reaching the chat\\. NowOpening the mic\\. Still to comeLoading the voice\\. Still to comeGetting the chat ready\\. Still to come`));
  assert.doesNotMatch(seen(), /Start listening|was asked/);
  await passed(60);
  assert.equal(live.textContent, 'Reaching the chat');
  await shows(startAt('busy'));
  assert.deepEqual(stepsOf(root).slice(0, 2), ['Reaching the chat. Done', 'Getting the chat ready. NowThe chat is busy with other work. It starts voice when that is done.']);
  await shows(startAt('busy'));
  await shows(startAt('taken'));
  assert.equal(stepsOf(root)[1], 'Getting the chat ready. Now');
  await shows(startAt('asking'));
  assert.equal(stepsOf(root)[1], 'Getting the chat ready. NowThe chat asks for an OK. Answer it in the chat.');
  await shows(startAt('taken'));
  await shows(startAt('starting'));
  assert.deepEqual(stepsOf(root), ['Reaching the chat. Done', 'Getting the chat ready. Done', 'Opening the mic. Now', 'Loading the voice. Still to come']);
  await shows(listening({ starting: true }));
  assert.deepEqual(stepsOf(root), ['Reaching the chat. Done', 'Getting the chat ready. Done', 'Opening the mic. Done', 'Loading the voice. Now']);
  assert.match(seen(), /^Voice is startingThe mic is open/);
  await shows(listening({ starting: true }));
  await shows(listening());
  assert.deepEqual(stepsOf(root), []);
  assert.deepEqual(said, ['The chat is busy with other work. It starts voice when that is done.', 'Getting the chat ready', 'The chat asks for an OK. Answer it in the chat.', 'Opening the mic', 'Loading the voice']);
});

// Holds incantation C203.
test('GRIM-877: a press that opens the mic shows the chat getting ready beside the voice, until both are done', async () => {
  const { server, passed, seen, root, page } = await openInBrowser(startAt('asked', { isDirect: true }));
  const live = page.getElementById('live');
  const shows = async (view: object) => {
    live.textContent = '';
    server.view = view;
    await passed(600);
    return live.textContent;
  };
  await passed(600);
  assert.equal(await shows(startAt('opening', { isDirect: true })), 'Opening the mic');
  assert.deepEqual(stepsOf(root), ['Reaching the chat. Done', 'Opening the mic. Now', 'Loading the voice. Still to come', 'Getting the chat ready. Still to come']);
  const open = (step: string, more = {}) => listening({ start: { step, at: 1, isDirect: true, isOpen: true }, ...more });
  await shows(open('taken', { starting: true }));
  assert.deepEqual(stepsOf(root), ['Reaching the chat. Done', 'Opening the mic. Done', 'Loading the voice. Now', 'Getting the chat ready. Now']);
  assert.match(seen(), /You can talk already\. The chat gets your words as soon as it is ready\./);
  const BUSY = 'The chat is busy with other work. It gets your words when that is done. After 5 minutes the mic closes.';
  assert.equal(await shows(open('busy')), BUSY);
  assert.deepEqual(stepsOf(root).slice(2), ['Loading the voice. Done', `Getting the chat ready. Now${BUSY}`]);
  await shows(listening({ starting: true }));
  assert.deepEqual(stepsOf(root).slice(2), ['Loading the voice. Now', 'Getting the chat ready. Done']);
  await shows(listening());
  assert.deepEqual(stepsOf(root), []);
});

// Holds incantation C202.
test('GRIM-877: Cancel takes the press back', async () => {
  const { server, app, press, seen, callsOf } = await openInBrowser(startAt('opening', { isDirect: true, canCancel: true }));
  app.tools.voice_stop = () => {
    server.view = { state: 'ready' };
    return { data: {} };
  };
  await press('Cancel');
  assert.equal(callsOf('voice_stop').length, 1);
  assert.match(seen(), /Start listening/);
  const older = await openInBrowser(startAt('busy'));
  assert.doesNotMatch(older.seen(), /Cancel/, 'a chat with an older mod would open its mic all the same');
});

// Holds incantation C202, C206: the page has words of its own for each key of the setup check, and never shows one that it does not know.
test('GRIM-877: a start that failed by a press says why in words', async () => {
  const PLAIN = 'Voice did not start, and no reason came. Start again.';
  for (const why of ['rule', 'ended', 'stopped', 'late', 'busy-limit', 'busy', 'mic', ...Object.keys(LINES).map(key => `guard-${key}`)]) {
    const { root, passed } = await openInBrowser(startAt('failed', { isDirect: true, why }));
    await passed(600);
    const row = stepsOf(root)[1];
    assert.match(row, /^Opening the mic\. Stopped here[A-Zf].{20,}\.$/, why);
    assert.ok(!row.includes(PLAIN), why);
    const telling = ({ ended: /did not open/, late: /in time/, 'busy-limit': /5 minutes/ } as Record<string, RegExp>)[why];
    if (telling) assert.match(row, telling);
  }
  for (const why of ['unheard-of', 'constructor']) {
    const { root, passed } = await openInBrowser(startAt('failed', { isDirect: true, isOpen: true, why }));
    await passed(600);
    assert.ok(stepsOf(root)[3]!.startsWith(`Getting the chat ready. Stopped here${PLAIN}`), why);
  }
});

// Holds incantation C199.
test('GRIM-877: a start that ended says why at the step it reached, and Start listening asks again', async () => {
  const ends = [
    ['silent', {}, 'Voice did not start', 0, SILENT_CHAT],
    ['failed', {}, 'Voice did not start', 1, 'The chat did not start voice. Look in the chat for the reason, then start again.'],
    ['failed', { isOpening: true }, 'Voice did not start', 2, 'The chat did not start voice. Look in the chat for the reason, then start again.'],
    ['lost', {}, 'Voice may still start', 1, 'The chat’s connection was lost. Voice may still start, and this page will show it.'],
  ] as const;
  for (const [step, more, title, at, why] of ends) {
    const { server, app, seen, root, page, passed, press, callsOf } = await openInBrowser(startAt(step, more));
    await passed(600);
    assert.equal(page.getElementById('live').textContent, why, `${step} is said`);
    assert.ok(seen().startsWith(`${title}The mic is not open.`), step);
    assert.ok(stepsOf(root)[at].endsWith(`. Stopped here${why}`), `${step}: ${stepsOf(root)[at]}`);
    app.tools.voice_start = () => {
      server.view = { ...startAt('asked'), start: { step: 'asked', at: 2 } };
      return { data: {} };
    };
    await press('Start listening');
    assert.equal(callsOf('voice_start').length, 1);
    assert.ok(seen().startsWith(NOT_OPEN));
  }
});

// Holds incantation C199.
test('GRIM-877: another page hears of a press by its open call, and of a chat that answers late', async () => {
  const { server, seen, passed, root } = await openInBrowser({ state: 'ready' });
  const hears = async (view: object) => {
    server.view = view;
    server.waiting.shift()!({ data: { isOn: false, isStarting: true } });
    await settle();
  };
  await server.hear(false);
  await passed(1100);
  await hears(startAt('silent'));
  assert.match(seen(), /^Voice did not start/);
  await passed(1100);
  await hears(startAt('taken'));
  assert.ok(seen().startsWith(NOT_OPEN));
  assert.equal(stepsOf(root)[1], 'Getting the chat ready. Now');
});

// Holds incantation C199.
test('GRIM-877: the app offers its chats again while the one pressed for is busy', async () => {
  const { server, passed, root } = await openApp({ ...appReady([HARBOUR, TIDES]), ...startAt('asked') });
  await passed(1000);
  const buttons = () => root.querySelectorAll('.chat-start').length;
  assert.equal(buttons(), 0);
  server.view = { ...appReady([HARBOUR, TIDES]), ...startAt('busy') };
  await passed(600);
  assert.equal(buttons(), 2);
});

// Holds incantation C200.
test('GRIM-877: while the voice loads a page that saw no press shows the last two steps, in every app', async () => {
  const LOADS = ['Opening the mic. Done', 'Loading the voice. Now'];
  assert.deepEqual(stepsOf((await openInBrowser(listening({ starting: true }))).root), LOADS);
  for (const app of ['codex', 'antigravity']) {
    const opened = await openPage({ state: 'starting', mic: mic(), heard: '', said: [], missed: [], notices: [] }, { app });
    assert.deepEqual(stepsOf(opened.root), LOADS, app);
  }
});

// --- the page as an app that the browser installs (incantation C173) ---

const APP_KEY = 'k'.repeat(43);
const HARBOUR = { chat: '0b8f2c1e-0000-4000-8000-000000000001', title: 'Tide tables', folder: 'harbour', isWorking: true };
const TIDES = { chat: '0b8f2c1e-0000-4000-8000-000000000002', folder: 'tides' };
const appReady = (chats: object[], more = {}) => ({ state: 'ready', byKey: true, chats, ...more });
/** The page in the installed app's window, signed in by the key this browser keeps. */
const openApp = (view: any, options = {}) => openInBrowser(view, options, { key: APP_KEY, isApp: true });

// Holds brigade-service C202.
test('GRIM-858: a chat on a list says when it was last active or started, and the start of its id when it has one', async () => {
  const [minute, hour, day] = [60_000, 3_600_000, 86_400_000];
  const now = Date.parse('2026-12-03T14:20:00Z'); // the stand-in page's clock
  const rows = [
    [{ title: 'Tide tables', folder: 'harbour', activeAt: now }, 'Tide tablesharbour · just now'],
    [{ title: 'Tide tables', activeAt: now - 12 * minute, startedAt: now - day }, 'Tide tables12 min ago'],
    [{ title: 'Tide tables', startedAt: now - 3 * hour, shortId: '0b8f2c1e' }, 'Tide tablesstarted 3 h ago · 0b8f2c1e'],
    [{ folder: 'harbour', activeAt: now - minute, startedAt: now - 2 * day }, 'Untitled chatharbour · started 2 d ago'],
    [{}, 'Untitled chat'],
  ] as const;
  const { root } = await openApp(appReady(rows.map(([facts], n) => ({ chat: `0b8f2c1e-0000-4000-8000-00000000000${n}`, ...facts }))));
  assert.deepEqual(root.querySelectorAll('li').map((one: any) => one.textContent), rows.map(([, says]) => `${says}Start listening`));
});

test('incantation C173: the app lists the chats, and Start listening on one asks for voice in that chat alone', async () => {
  const { server, app, seen, passed, root } = await openApp(appReady([HARBOUR, TIDES]));
  assert.match(seen(), /^Start voice in a chatThe mic stays open until you stop it, also when you close this window\..*Tide tablesharbour · working nowStart listeningUntitled chattidesStart listening.*Codex and Antigravity chats start voice in their own page\./);
  assert.match(seen(), /Sign out$/);
  assert.equal(app.calls.filter(({ tool }: any) => tool === 'voice_start').length, 0, 'opening the app starts nothing');
  const starts = () => root.querySelectorAll('button').filter((one: any) => one.textContent === 'Start listening');
  assert.deepEqual(starts().map((one: any) => one.getAttribute('aria-label')), ['Start listening in Tide tables, harbour · working now', 'Start listening in Untitled chat, tides']);
  starts()[1].onclick({ detail: 1 });
  await settle();
  assert.equal(app.calls.filter(({ tool }: any) => tool === 'voice_start').length, 0, 'a press in the first half second');
  await passed(1000);
  starts()[1].onclick({ detail: 1 });
  await settle();
  assert.deepEqual(app.calls.filter(({ tool }: any) => tool === 'voice_start'), [{ tool: 'voice_start', chat: TIDES.chat }]);
  assert.match(seen(), /Asked/i);
  // The list is another one now, and the page hears of it by the call that is always open.
  server.view = appReady([]);
  await server.hear(false);
  await passed(1000);
  assert.match(seen(), /^No chat is openStart one in Claude Code; it shows up here\./);
});

test('incantation C175: with no chat known, Start listening on a page opened by a link opens the list, and voice starts in the one picked', async () => {
  const { server, seen, passed, press, callsOf, root } = await openInBrowser({ state: 'ready', chats: [HARBOUR, TIDES] });
  await passed(1000);
  assert.match(seen(), /^Voice is ready/);
  assert.ok(!seen().includes('harbour'), 'no list before the press');
  await press('Start listening');
  assert.equal(callsOf('voice_start').length, 0);
  assert.match(seen(), /^Start voice in a chatThe mic stays open until you stop it, also when you look at another chat\..*Tide tablesharbour · working nowStart listeningUntitled chattidesStart listening.*Codex and Antigravity chats start voice in their own page\.Wisp settings/);
  const starts = () => root.querySelectorAll('button').filter((one: any) => one.textContent === 'Start listening');
  await starts()[1].onclick({ detail: 1 });
  assert.equal(callsOf('voice_start').length, 0, 'the press that opened the list is not one on a row');
  await passed(1000);
  await starts()[1].onclick({ detail: 1 });
  await settle();
  assert.deepEqual(callsOf('voice_start'), [{ tool: 'voice_start', chat: TIDES.chat }]);

  server.view = { state: 'ready', chats: [] };
  await server.hear(false);
  assert.match(seen(), /^No chat is openStart one in Claude Code; it shows up here\./);
  // Its chat is known again.
  server.view = { state: 'ready' };
  await passed(1000);
  await server.hear(false);
  await settle();
  assert.match(seen(), /^Voice is ready/);
  await passed(1000);
  await press('Start listening');
  assert.deepEqual(callsOf('voice_start').at(-1), { tool: 'voice_start' }, 'nothing changes there');
});

test('incantation C175: a page whose chat has closed since its last look opens the list at the same press', async () => {
  const { server, app, seen, passed, press, callsOf } = await openInBrowser({ state: 'ready' });
  await passed(1000);
  app.tools.voice_start = () => {
    server.view = { state: 'ready', chats: [HARBOUR] };
    return { refused: 'The computer does not know which chat to start voice in.' };
  };
  await press('Start listening');
  assert.equal(callsOf('voice_start').length, 1);
  assert.match(seen(), /^Start voice in a chat.*harbour · working nowStart listening/);
  assert.ok(!seen().includes('does not know'));
});

for (const [where, ready, open] of [
  ['the installed app', appReady, openApp],
  ['a page opened by a link', (chats: object[]) => ({ state: 'ready', chats }), openInBrowser],
] as const) {
  test(`incantation C175: a second change of the list right after the first one shows within a second in ${where}`, async () => {
    const { server, seen, passed, press } = await open(ready([HARBOUR]));
    await passed(1000);
    if (open === openInBrowser) await press('Start listening');
    await server.hear(false);
    server.view = ready([HARBOUR, TIDES]);
    await server.hear(false);
    assert.match(seen(), /tides/);
    // The page waits out the second, so no call of its is open and nothing tells it of this one.
    assert.equal(server.waiting.length, 0);
    server.view = ready([TIDES]);
    await passed(1000);
    await settle();
    assert.match(seen(), /tides/);
    assert.ok(!seen().includes('harbour'));
  });
}

test('incantation C176: a page that lost the chat picked on it says so, and Show it again brings what is said back', async () => {
  const { server, app, seen, passed, press, callsOf, page } = await openInBrowser(listening({ lines: [{ from: 'mic', who: 'You', text: 'Look at the tide table.' }] }));
  assert.match(seen(), /What was said.*Look at the tide table\./);
  server.view = listening({ lost: TIDES.chat });
  await passed(500);
  assert.match(seen(), /What was saidThis page lost the chat you picked, so what is said does not show here\.Show it again/);
  assert.ok(!seen().includes('Nothing yet'));
  await passed(100);
  assert.match(page.getElementById('live').textContent, /This page lost the chat you picked/);
  app.tools.voice_start = () => {
    server.view = listening({ lines: [] });
    return { data: {} };
  };
  await press('Show it again');
  assert.deepEqual(callsOf('voice_start'), [{ tool: 'voice_start', chat: TIDES.chat, isAgain: true }]);
  assert.match(seen(), /What was saidNothing yet\./);
});

test('incantation C175: on the setup summary with no chat open, Start listening says so', async () => {
  const { seen, passed, press } = await openInBrowser({ state: 'ready', setup: true, chats: [] }, { tools: { voice_setup: doneSetup().tool } });
  await passed(1000);
  assert.match(seen(), /Voice setup/);
  await press('Start listening');
  assert.match(seen(), /Voice setup.*No chat is open\. Start one in Claude Code; it shows up here\./);
});

test('incantation C175: with no chat known, Start listening on a joined phone opens the list', async () => {
  const sentOf = (sent: any[]) => sent.filter(one => one.body?.tool === 'voice_start').map(one => one.body.inputs);
  const { sent, submit, seen, find, passed, press } = await openOnPhone('#join=ABCD-EFGH', { state: 'ready', host: 'the owner', chats: [HARBOUR, TIDES] }, { voice_start: { data: {} } });
  await submit();
  await passed(1000);
  await press('Start listening');
  assert.deepEqual(sentOf(sent), []);
  assert.match(seen(), /Start voice in a chatVoice starts on the computer, for everyone in the room, and this phone’s mic opens with it\. They stay open until someone stops voice\. The computer’s mic hears whoever is near it\. What they hear goes into the chat you pick.*harbour · working nowStart listeningUntitled chattidesStart listening.*Codex and Antigravity chats start voice in their own page\.Wisp settings/);
  assert.ok(find('Remote'));
  await passed(1000);
  await press('Start listening');
  assert.deepEqual(sentOf(sent), [{ chat: HARBOUR.chat }]);
});

test('incantation C173: a chat that takes another one\'s place on the list gets no start from a press meant for that one', async () => {
  const { server, callsOf, passed, root } = await openApp(appReady([HARBOUR, TIDES]));
  const pressFirst = async () => {
    root.querySelectorAll('button').find((one: any) => one.textContent === 'Start listening').onclick({ detail: 1 });
    await settle();
  };
  await passed(1000);
  server.view = appReady([TIDES, HARBOUR]);
  await server.hear(false);
  await pressFirst();
  assert.equal(callsOf('voice_start').length, 0);
  await passed(1000);
  await pressFirst();
  assert.deepEqual(callsOf('voice_start'), [{ tool: 'voice_start', chat: TIDES.chat }]);
});

test('incantation C173: a chat that has gone since is told with what to do next', async () => {
  const { app, seen, passed, press } = await openApp(appReady([HARBOUR]));
  app.tools.voice_start = () => ({ refused: 'That chat is not open any more.\nNEXT: Pick one that is on the list.' });
  await passed(1000);
  await press('Start listening');
  assert.match(seen(), /That chat is not open any more\. Pick one that is on the list\./);
});

test('incantation C173: the app says Voice is starting until the voice is ready, with its mic muted too', async () => {
  const { server, seen, passed } = await openApp(listening({ byKey: true, starting: true }));
  assert.match(seen(), /^Voice is startingThe mic is openThe voice warms up, which can take a minute\. What you say already goes to the chat\.Mute the micMute the voice/);
  server.view = listening({ byKey: true, starting: true, mic: mic('muted') });
  await passed(1000);
  assert.match(seen(), /^Voice is startingThe mic is mutedThe voice warms up, which can take a minute\.Unmute the micMute the voice/, 'and not that what is said goes to the chat');
  server.view = listening({ byKey: true });
  await passed(1000);
  assert.match(seen(), /^Listening/);
});

test('incantation C173: a page opened later offers to keep the installed app signed in', async () => {
  const { server, app, press, find } = await openInBrowser({ state: 'ready' }, {}, { isInstalled: true });
  assert.equal(find('Install Incantation'), undefined);
  app.tools.voice_keep = () => ({ data: { key: APP_KEY } });
  await press('Keep the app signed in');
  assert.equal(server.kept.get('key'), APP_KEY);
});

test('incantation C173: the app says that Brigade is not running once nothing answers, and goes on when it is back', async () => {
  const { server, app, seen, passed } = await openApp(appReady([HARBOUR]));
  const { voice_next: next } = app.tools;
  app.tools.voice_next = () => { throw new TypeError('no answer'); };
  app.tools.voice_view = app.tools.voice_next;
  server.waiting.shift()?.({ data: { isOn: false } });
  await settle();
  await passed(5000);
  assert.match(seen(), /^Brigade is not runningIt starts with your next chat, and this page goes on by itself\.If a chat is open and this stays, type \/incantation browser default there, then press Keep the app signed in\.$/);
  assert.ok(!seen().includes('Start listening'));
  app.tools.voice_next = next ?? (() => ({ data: { isOn: false } }));
  delete app.tools.voice_view;
  await passed(5000);
  assert.match(seen(), /^Start voice in a chat/);
});

test('incantation C171: Sign out in the app ends it, and says so when the service did not confirm', async () => {
  const { server, seen, press, send } = await openApp(appReady([HARBOUR]));
  server.signOut = 500;
  await press('Sign out');
  assert.match(seen(), /did not confirm the sign-out, so this sign-in may still count\. Type \/incantation browser sign-out in a chat\./);
  assert.equal(server.kept.get('key'), APP_KEY);
  server.signOut = 204;
  await press('Sign out');
  assert.equal(server.kept.has('key'), false);
  assert.match(seen(), /^This app is signed outType \/incantation browser default in a chat, then press Keep the app signed in on the page that opens\.$/);
  await send('storage', { key: 'key', newValue: APP_KEY });
  assert.equal(server.reloads, 1, 'another window of this browser signed in again');
});

// Holds incantation C171.
test('GRIM-897: a Sign out of the app that gets no answer says so after half a minute, wherever the page is then, and ends it when its answer comes late', async () => {
  const { promise, resolve } = Promise.withResolvers<number>();
  const { server, app, seen, press, passed } = await openApp(appReady([HARBOUR]));
  server.signOut = promise;
  await press('Sign out');
  await passed(29_000);
  assert.equal(seen(), 'Signing outThis takes half a minute at most.');
  await passed(2_000);
  const UNCONFIRMED = /this sign-in may still count\. Type \/incantation browser sign-out in a chat\.$/;
  assert.match(seen(), /^Start voice in a chat/);
  assert.match(seen(), UNCONFIRMED);
  app.tools.voice_view = app.tools.voice_next = () => { throw new TypeError('no answer'); };
  await server.hear(false);
  await passed(5_000);
  assert.match(seen(), /^Brigade is not running/);
  assert.match(seen(), UNCONFIRMED);
  assert.equal(server.kept.get('key'), APP_KEY);
  resolve(204);
  await settle();
  assert.match(seen(), /^This app is signed out/);
  assert.equal(server.kept.has('key'), false);
});

// Holds incantation C171.
test('GRIM-897: the page says that its Sign out was not confirmed also where voice is open in another window', async () => {
  const { server, seen, press, passed } = await openApp(appReady([HARBOUR]));
  Object.assign(server, { signOut: 500, isElsewhere: true });
  await press('Sign out');
  await server.hear(false);
  await passed(5_000);
  assert.match(seen(), /^Voice is open in another window\.Use it here.*this sign-in may still count\./);
});

test('incantation C173: Install shows once the browser can, asks it at the press, and the installed app is then signed in', async () => {
  const { server, app, seen, find, press, send } = await openInBrowser({ state: 'ready' });
  assert.equal(find('Install Incantation'), undefined, 'the browser has not said that it can');
  let prompts = 0;
  let held = 0;
  await send('beforeinstallprompt', { preventDefault: () => held++, prompt: () => prompts++, userChoice: Promise.resolve({ outcome: 'accepted' }) });
  assert.equal(held, 1, "the browser's own banner stays away");
  await press('Install Incantation');
  assert.equal(prompts, 1);
  assert.equal(find('Install Incantation'), undefined, 'one question, one answer');
  assert.equal(server.kept.has('key'), false, 'a question is no install');
  app.tools.voice_keep = () => ({ refused: 'The port is busy.', next: 'Try again later.' });
  await send('appinstalled');
  assert.match(seen(), /Keep the app signed in.*The port is busy\. Try again later\./);
  app.tools.voice_keep = () => ({ data: { key: APP_KEY } });
  await press('Keep the app signed in');
  assert.equal(server.kept.get('key'), APP_KEY);
  assert.equal(find('Keep the app signed in'), undefined);
  assert.ok(find('Sign out'));
});

test('incantation C174: the browser gets the worker with its sign-in and not before, and loses it at Sign out and when the key is refused', async () => {
  const linked = await openInBrowser({ state: 'ready' }, {}, { isInstalled: true });
  assert.deepEqual(linked.server.workers, [], 'no sign-in is kept');
  linked.app.tools.voice_keep = () => ({ data: { key: APP_KEY } });
  await linked.press('Keep the app signed in');
  assert.deepEqual(linked.server.workers, ['/worker.js']);

  const { server, press } = await openApp(appReady([HARBOUR]));
  assert.deepEqual(server.workers, ['/worker.js'], 'also for a sign-in from before there was a worker');
  server.signOut = 500;
  await press('Sign out');
  assert.deepEqual(server.workers, ['/worker.js'], 'the sign-in may still count');
  server.signOut = 204;
  await press('Sign out');
  assert.deepEqual(server.workers, []);

  // The refusal comes while the browser is still taking the worker in.
  const registering = Promise.withResolvers<void>();
  const refused = await openInBrowser(appReady([HARBOUR]), {}, { key: APP_KEY, isApp: true, isRefused: true, registering: registering.promise });
  assert.equal(refused.server.kept.has('key'), false);
  registering.resolve();
  await settle();
  assert.deepEqual(refused.server.workers, []);
});

/** The worker alone: what it answers a request with, or undefined when it leaves the request to the browser. */
function workerAlone(fetch: (request: object) => Promise<unknown>) {
  const acts = new Map<string, (event: object) => void>();
  runInNewContext(voiceWorkerScript(), { addEventListener: (name: string, act: (event: object) => void) => acts.set(name, act), fetch, Response, skipWaiting() {} });
  return async (request: object) => {
    let answer: Promise<Response> | undefined;
    acts.get('fetch')!({ request, respondWith: (given: Promise<Response>) => (answer = given) });
    return answer;
  };
}

test('incantation C174: the worker answers only a page load that failed, with its own page and policy', async () => {
  const page = {};
  assert.equal(await workerAlone(async () => page)({ mode: 'navigate', method: 'GET' }), page, 'the real page goes through as it is');
  const ask = workerAlone(async () => { throw new TypeError('no answer'); });
  for (const mode of ['same-origin', 'cors', 'no-cors', 'websocket']) assert.equal(await ask({ mode, method: 'GET' }), undefined, mode);
  assert.equal(await ask({ mode: 'navigate', method: 'POST' }), undefined, 'a form of another website');
  const answer = await ask({ mode: 'navigate', method: 'GET' });
  const policy = answer!.headers.get('content-security-policy')!;
  assert.match(policy, /^default-src 'none'; script-src 'sha256-[^']+'; style-src 'sha256-[^']+'; connect-src 'self';/);
  assert.match(policy, /frame-ancestors 'none'/);
  // The same words as the app's own page has when the service goes.
  const words = [...(await answer!.text()).matchAll(/<(?:h2|p)[^>]*>([^<]+)</g)].map(([, text]) => text).join('');
  const { server, app, seen, passed } = await openApp(appReady([HARBOUR]));
  app.tools.voice_next = app.tools.voice_view = () => { throw new TypeError('no answer'); };
  server.waiting.shift()?.({ data: { isOn: false } });
  await settle();
  await passed(5000);
  assert.equal(seen(), words);
});

test('incantation C173: the Browser pane and a page on a free port show no Install, as an app could not be installed or would open nothing', async () => {
  for (const where of [{ inPane: true }, { isOffKeptPort: true }]) {
    const { find, send } = await openInBrowser({ state: 'ready', ...where });
    await send('beforeinstallprompt', { preventDefault() {}, prompt() {}, userChoice: Promise.resolve({}) });
    // Not a comparison with the button itself: a failure would print the whole page.
    assert.ok(!find('Install Incantation'), JSON.stringify(where));
  }
});

test('claim 1: in a browser the page shows the state, the loudness and what the chat said, and no place for a heard word', async () => {
  const { server, seen, passed, find } = await openInBrowser(listening());
  assert.match(browserVoicePage(DEPS).html, /<canvas id="creature"/, 'brigade/voice/DESIGN.md: the creature has its canvas here too');
  assert.equal(seen(), 'ListeningThe mic is openMute the micMute the voiceRemoteWisp settingsStop voiceWhat the chat saidHi. I am listening.');
  server.view = listening({ mic: mic('hearing', 'muted'), said: ['Hi. I am listening.', 'Two tests failed.'] });
  await passed(500);
  assert.equal(seen(), 'HearingThe mic is open. The voice is mutedMute the micUnmute the voiceRemoteWisp settingsStop voiceWhat the chat saidHi. I am listening.Two tests failed.');
  assert.ok(find('Stop voice'));
});

// --- what was said, by whom and from where (incantation C48, whose S7 numbers these claims) ---

const chatSaid = (text: string) => ({ from: 'chat', who: 'Chat', text });
const youSaid = (text: string) => ({ from: 'mic', who: 'You', text });
const phoneSaid = (who: string, text: string, phone = 'Pixel') => ({ from: 'phone', who, phone, text });
const TALK = [
  chatSaid('Hi. I am listening.'),
  youSaid('Look at the tide table.'),
  phoneSaid('Sam', 'Fix it where the page reads it.'),
  phoneSaid('Lina', 'Check the berth planner too.'),
  youSaid('Open a pull request.'),
  chatSaid('It is open.'),
];

test('in a browser one list says who said each line and where, the newest last', async () => {
  const { seen, root } = await openInBrowser(listening({ lines: TALK }));
  assert.equal(seen(), 'ListeningThe mic is openMute the micMute the voiceRemoteWisp settingsStop voiceWhat was said'
    + 'Chat:Hi. I am listening.YouPC mic:Look at the tide table.Samphone:Fix it where the page reads it.Linaphone:Check the berth planner too.YouPC mic:Open a pull request.Chat:It is open.');
  assert.deepEqual(root.querySelectorAll('.lines').map((node: any) => node.getAttribute('aria-label')), ['What was said']);
  assert.deepEqual(root.querySelectorAll('path').filter((node: any) => node.closest('.who')).map((node: any) => node.getAttribute('d').slice(0, 6)), ['M2.4 3', 'M8 1.8', 'M5.2 1', 'M5.2 1', 'M8 1.8', 'M2.4 3']);
});

test('the newest line of each speaker is in full text, and two people on phones are two speakers', async () => {
  const { root } = await openInBrowser(listening({ lines: [...TALK, phoneSaid('You', 'From my phone.', 'Mine'), phoneSaid('Sam Lee', 'One.', 'x'), phoneSaid('Sam', 'Two.', 'Lee x')] }));
  assert.deepEqual(root.querySelectorAll('li').filter((node: any) => node.closest('.talk')).map((node: any) => node.getAttribute('class')), ['', '', 'newest', 'newest', 'newest', 'newest', 'newest', 'newest', 'newest']);
});

test('a new heard line is followed like a spoken one, also when the list is full', async () => {
  const { server, passed, seen, page } = await openInBrowser(listening({ lines: TALK }));
  page.window.innerHeight = -100; // the newest line is out of sight
  server.view = listening({ lines: [...TALK, youSaid('One more.')] });
  await passed(500);
  assert.match(seen(), /One more\.1 newer line$/);
  const full = Array.from({ length: 40 }, (_, n) => youSaid(`line ${n}`));
  server.view = listening({ lines: full });
  await passed(500);
  server.view = listening({ lines: [...full.slice(1), youSaid('line 40')] });
  await passed(500);
  assert.match(seen(), /line 40\.?42 newer lines$/);
});

test('a view with no list draws what it drew before', async () => {
  const { seen } = await openInBrowser(listening({ said: ['Hi. I am listening.'] }));
  assert.equal(seen(), 'ListeningThe mic is openMute the micMute the voiceRemoteWisp settingsStop voiceWhat the chat saidHi. I am listening.');
});

test('MCP App hides Last heard whenever server supports lines, keeps starting clean, preserves talk() on closing/over, and ignores begin() empty lines on legacy fixtures', async () => {
  // Starting with empty `lines` stays clean (no empty What was said box).
  const app = await openPage({ state: 'starting', mic: null, heard: '', said: [], lines: [], missed: [], notices: [] });
  assert.doesNotMatch(app.seen(), /Last heard|What was said/);

  // An empty `lines` list from the server while on renders unified What was said without flashing Last heard.
  app.server.view = on({ heard: '', said: [], lines: [] });
  await app.passed(500);
  assert.doesNotMatch(app.seen(), /Last heard/);
  assert.match(app.seen(), /What was saidNothing yet\./);
  assert.equal(app.root.querySelector('.lines')?.getAttribute('aria-label'), 'What was said');

  // Live turns and spoken replies populate What was said and survive closing -> over with .lost highlights.
  app.server.view = on({ heard: 'drop it', said: ['Hi.'], lines: [chatSaid('Hi.'), youSaid('drop it')], missed: ['drop it'] });
  await app.passed(500);
  assert.doesNotMatch(app.seen(), /Last heard/);
  assert.match(app.seen(), /What was saidChat:Hi\.YouPC mic:drop it/);
  app.server.view = { state: 'closing', why: 'phrase' };
  await app.passed(500);
  assert.doesNotMatch(app.seen(), /Last heard/);
  assert.match(app.seen(), /What was saidChat:Hi\.YouPC mic:drop it/);
  app.server.view = over('outside');
  await app.passed(500);
  assert.doesNotMatch(app.seen(), /Last heard/);
  assert.match(app.seen(), /What was saidChat:Hi\.YouPC mic:drop itMay not have reached the chat/);
  const lostItems = app.root.querySelectorAll('.lost');
  assert.equal(lostItems.length, 1);
  assert.equal(lostItems[0].tagName, 'LI');

  // A fresh Start listening after over clears retained lines.
  await app.passed(550);
  app.server.view = { state: 'starting', mic: null, heard: '', said: [], lines: [], missed: [], notices: [] };
  await app.press('Start listening');
  assert.doesNotMatch(app.seen(), /drop it|What was said/);

  // Starting on a legacy fixture omitting `lines` does not let begin() flip usesTalk to true.
  const legacy = await openPage({ state: 'ready' });
  await legacy.passed(550);
  await legacy.press('Start listening');
  legacy.server.view = on({ heard: 'rename the file', said: ['Hi.'] });
  await legacy.passed(500);
  assert.match(legacy.seen(), /Last heardrename the fileWhat the chat saidHi\./);
});

test('claim 2: the presses in a browser call for what they say, and none of them says that closing the page stops the mic', async () => {
  const { app, server, press, seen, callsOf } = await openInBrowser(listening());
  await press('Mute the mic');
  await press('Mute the voice');
  assert.deepEqual(callsOf('voice_mute').map(({ act }: any) => act), ['mute', 'mute-voice']);
  app.tools.voice_stop = () => ({});
  await press('Stop voice');
  assert.match(seen(), /No answer came\. Look in the chat to be sure that the mic closes\./);
  app.tools.voice_stop = () => ({ refused: 'It may still be open.' });
  await press('Stop voice');
  assert.match(seen(), /It may still be open\./);
  server.view = { state: 'ready' };
  delete app.tools.voice_stop;
  await press('Stop voice');
  assert.match(seen(), /^Voice is ready.*Closing this page does not stop the mic\..*Start listeningWisp settings$/);
});

test('claim 3: Start listening in a browser says that the chat was asked, until voice is on', async () => {
  const { server, press, passed, seen, callsOf } = await openInBrowser({ state: 'ready' });
  await passed(520);
  await press('Start listening');
  const ASKED = /Start listeningWisp settingsThe chat was asked to start voice\. It starts when the chat is free\. If nothing happens, look in the chat\.$/;
  assert.match(seen(), ASKED);
  assert.equal(callsOf('voice_start').length, 1);
  await server.hear(false);
  assert.match(seen(), ASKED);
  server.view = listening();
  await server.hear(true);
  assert.match(seen(), /^Listening/);
  server.view = { state: 'ready' };
  await passed(500);
  assert.match(seen(), /^Voice is ready.*Start listeningWisp settings$/);
});

test('claim 4: a page in a browser always has one call open, also when it is hidden, and draws voice as it starts', async () => {
  const { page, server, callsOf, passed, seen } = await openInBrowser({ state: 'ready' });
  const open = () => callsOf('voice_next').length;
  assert.deepEqual([open(), server.waiting.length], [1, 1]);
  await server.hear(false);
  page.hidden = true;
  await server.hear(false);
  await passed(1000);
  assert.deepEqual([open(), server.waiting.length], [3, 1], 'an answer with nothing new is asked again after a second');
  assert.deepEqual(callsOf('voice_next').map(({ isOn }: any) => isOn), [undefined, false, false]);
  page.hidden = false;
  server.view = listening();
  await server.hear(true);
  assert.match(seen(), /^Listening/);
  assert.equal(server.waiting.length, 1);
});

test('S3.5: a page in a browser whose sign-in is over says so, and asks for nothing more', async () => {
  const { app, server, passed, seen } = await openInBrowser(listening());
  server.status = 401;
  await passed(500);
  assert.equal(seen(), 'This page has endedPress Open page in the chat’s mic band, or type /incantation browser default. If voice is on, it stays on.');
  await server.hear(true);
  const asked = app.calls.length;
  await passed(5000);
  assert.equal(app.calls.length, asked);
});

test('a service that does not answer leaves the page saying that the mic may be open', async () => {
  const { app, passed, seen } = await openInBrowser(listening());
  app.tools.voice_view = () => ({});
  await passed(1500);
  assert.match(seen(), /^No answerThe mic may be open.*The Brigade service does not answer\. The mic may still be open\. To be sure, look at the mic band in the chat\./);
});

const CHROMES = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'];
const chrome = CHROMES.find(path => path && existsSync(path));

/**
 * Runs in the frame before the page's own script: a clock that stands still until the app sends `pass`. A browser's virtual
 * time does not hold for a sandboxed frame. After each timer it waits until the app has answered what the timer asked.
 */
const CLOCK = `
  const timers = new Map();
  let [at, last] = [Date.now(), 0];
  Date.now = performance.now = () => at;
  const later = (act, ms = 0) => (timers.set(++last, { act, due: at + ms }), last);
  window.setTimeout = later;
  window.clearTimeout = window.cancelAnimationFrame = id => void timers.delete(id);
  window.requestAnimationFrame = act => later(() => act(at), 16);
  let heard;
  const answered = () => new Promise(done => ((heard = done), parent.postMessage({ ping: true }, '*')));
  addEventListener('message', async ({ data }) => {
    if (data.pong) heard();
    if (!data.pass) return;
    const end = at + data.pass;
    for (;;) {
      await answered();
      const next = [...timers].sort(([, a], [, b]) => a.due - b.due)[0];
      if (!next || next[1].due > end) break;
      timers.delete(next[0]);
      at = Math.max(at, next[1].due);
      next[1].act();
    }
    at = end;
    parent.postMessage({ passed: true }, '*');
  });
`;

/** Runs in the frame, added to the page's own script: it tries to leave the policy, and says what the page shows. */
const PROBE = `
  const tried = {};
  try { document.createElement('p').innerHTML = '<img src=x>'; tried.markup = 'made'; } catch (problem) { tried.markup = problem.name; }
  try { const other = document.createElement('script'); other.append("document.body.dataset.other = 'ran'"); document.body.append(other); } catch {}
  const loading = fetch('/loaded').then(() => (tried.load = 'came'), problem => (tried.load = problem.name));
  addEventListener('message', async ({ data }) => {
    if (data.press) [...document.querySelectorAll('button')].find(node => node.textContent === data.press)?.click();
    if (!data.look) return;
    await loading;
    const canvas = document.getElementById('creature');
    const drawn = canvas.hidden ? undefined : canvas.toDataURL();
    const root = document.getElementById('page');
    const shown = node => node.getBoundingClientRect().height > 0;
    parent.postMessage({ shown: {
      ...tried, other: document.body.dataset.other, text: root.textContent, made: root.querySelectorAll('img').length,
      hidden: [...root.querySelectorAll('.hidden-char')].filter(shown).map(node => node.textContent),
      buttons: [...root.querySelectorAll('button')].filter(shown).map(node => node.textContent),
      drawn, home: root.querySelectorAll('.home').length,
    } }, '*');
  });
`;

/** Runs around the frame: a stand-in app that takes the steps it is given. */
async function beTheApp(html: string, steps: any[]) {
  const frame: any = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.width = 420;
  frame.height = 900;
  const seen: { messages: string[]; calls: string[]; shown: unknown[] } = { messages: [], calls: [], shown: [] };
  let view = steps[0].view;
  let give!: (answer: unknown) => void;
  let show!: (shown: unknown) => void;
  let passed!: (value?: unknown) => void;
  const say = (message: any) => frame.contentWindow!.postMessage(message, '*');
  const tools = new Map([['voice_view', () => view], ['voice_setup', () => ({ set: true, runtime: true })], ['voice_start', () => ({ state: 'starting' })], ['voice_next', () => new Promise(done => (give = done))]]);
  addEventListener('message', async ({ data }) => {
    if (data.shown) return show(data.shown);
    if (data.ping) return say({ pong: true });
    if (data.passed) return passed();
    const { id, method, params } = data;
    const answer = (result: unknown) => say({ jsonrpc: '2.0', id, result });
    if (method === 'ui/initialize') answer({ protocolVersion: '2026-01-26', hostInfo: { name: 'stand-in', version: '1' }, hostCapabilities: { message: {} }, hostContext: { displayMode: 'fullscreen', theme: 'light' } });
    if (method === 'ui/message') {
      seen.messages.push(params.content[0].text);
      answer({});
    }
    if (method !== 'tools/call') return;
    if (params.name !== 'voice_view' && params.name !== 'voice_setup') seen.calls.push(params.name);
    const tool = tools.get(params.name);
    answer({ content: [], structuredContent: typeof tool === 'function' ? await tool() : {} });
  });
  frame.srcdoc = html;
  const loaded = new Promise(done => (frame.onload = done));
  document.body.append(frame);
  await loaded;
  for (const step of steps) {
    if (step.height) frame.height = step.height;
    if (step.view) {
      view = step.view;
      say({ jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: {} });
    }
    if (step.press) say({ press: step.press });
    if (step.line) give({ state: 'on', line: step.line });
    await new Promise(done => {
      passed = done;
      say({ pass: step.wait ?? 650 });
    });
    seen.shown.push(await new Promise(done => {
      show = done;
      say({ look: true });
    }));
  }
  await fetch('/seen', { method: 'POST', body: JSON.stringify(seen) });
}

async function runInChrome(html: string, steps: object[], flags: string[]) {
  const inputs = JSON.stringify([html, steps]).replaceAll('<', '\\u003c');
  const seen = Promise.withResolvers<any>();
  const server = createServer(async (request, response) => {
    if (request.url === '/loaded') return response.setHeader('Access-Control-Allow-Origin', '*').end();
    if (request.method !== 'POST') return response.setHeader('Content-Type', 'text/html; charset=utf-8').end(`<!doctype html><body><script>(${beTheApp})(...${inputs})</script>`);
    seen.resolve(JSON.parse(Buffer.concat(await request.toArray()).toString()));
    response.end();
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const folder = mkdtempSync(join(tmpdir(), 'incantation-page-'));
  const browser = spawn(chrome!, ['--headless=new', ...flags, '--no-sandbox', `--user-data-dir=${folder}`, `http://127.0.0.1:${(server.address() as AddressInfo).port}/`], { stdio: 'ignore' });
  const isOver = once(browser, 'exit');
  isOver.then(() => seen.reject(new Error('Chrome ended before the page was done')));
  try {
    return await comes(seen.promise, 'the page is done');
  } finally {
    browser.kill();
    server.close();
    server.closeAllConnections();
    await isOver;
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

test('claim 16: in a real Chrome, in a sandboxed frame, the page runs under its policy, draws each state and sends the server\'s line', { skip: chrome === undefined && !process.env.GITHUB_ACTIONS && 'no Chrome here' }, async t => {
  assert.ok(chrome, 'the runner has a Chrome');
  const [style] = /(?<=<style>)[^]*?(?=<\/style>)/.exec(voicePage(VOICE_ROOM, DEPS))!;
  const probed = assemblePage(style, CLOCK + script + PROBE, readPart(join(import.meta.dirname, '../brigade/voice'), 'page.html')).replace(KEY_MARK, KEY);
  const run = (html: string, steps: object[]) => runInChrome(html, steps, ['--disable-gpu']);
  const hostile = '<img src=x onerror=alert(1)> tide\u202Eelbat\u200B';
  await Promise.all(APPS.map(async name => {
    const ready = { state: 'ready', ...(name === 'codex' ? { sentence: SENTENCE } : {}) };
    const { shown, messages, calls } = await run(probed.replace(HOST_MARK, name), [
      ...STATES.map(([view]) => ({ view })),
      { view: { state: 'elsewhere' } },
      { view: ready, wait: 100 },
      { press: 'Start listening', wait: 900 },
      { view: on({ heard: hostile }), press: 'Start listening' },
      { line: LINE },
    ]);
    // Voice that is over keeps the words of the states before it, so only a state's beginning is its own.
    STATES.forEach(([, words], n) => assert.equal(shown[n].text.slice(0, 40), words(name === 'codex' ? '$incantation' : '/incantation').slice(0, 40)));
    const [, early, , , last] = shown.slice(STATES.length);
    assert.deepEqual([early.markup, early.other, early.load, early.buttons.includes('Start listening')], ['TypeError', undefined, 'TypeError', true]);
    assert.deepEqual([last.made, last.hidden, last.text.includes('<img src=x onerror=alert(1)> tide\\u{202E}elbat\\u{200B}')], [0, ['\\u{202E}', '\\u{200B}'], true]);
    assert.deepEqual([last.drawn, last.home], [undefined, 0], 'brigade/voice/DESIGN.md: with no graphics card there is no picture and no empty place');
    assert.deepEqual([messages, calls], [[LINE.text], ['voice_start', 'voice_next', 'voice_next', 'voice_sent']], 'one start: the press in the first half second did nothing');
  }));
  // The runner has no graphics card, so here the processor may draw, which the page itself refuses.
  const picture = assemblePage(style, (CLOCK + script + PROBE).replace('failIfMajorPerformanceCaveat: true', 'preserveDrawingBuffer: true').replace('SwiftShader|', ''), readPart(join(import.meta.dirname, '../brigade/voice'), 'page.html')).replace(KEY_MARK, KEY).replace(HOST_MARK, 'codex');
  const moments = await runInChrome(picture, ['hearing', 'hearing', 'speaking'].map(word => ({ view: on({ mic: mic(word) }), height: 500, wait: 2000 })), ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']);
  const pictures = moments.shown.map(({ drawn }: any) => drawn);
  assert.ok(pictures.every((drawn: any) => drawn?.length > 20_000), `brigade/voice/DESIGN.md: there is a picture, and not one colour alone: ${pictures.map((drawn: any) => drawn?.length)}`);
  assert.equal(new Set(pictures).size, 3, 'brigade/voice/DESIGN.md: the picture moves');
  const { shown: [bare] } = await run(probed.replace(HOST_MARK, 'codex').replace(/<meta http-equiv[^>]*>/, ''), [{ view: { state: 'elsewhere' } }]);
  assert.deepEqual([bare.markup, bare.other, bare.load], ['made', 'ran', 'came'], 'the control: the policy is what stops them');
});

const NEEDS_CHROME = { skip: chrome === undefined && !process.env.GITHUB_ACTIONS && 'no Chrome here' };
const PHONE_ROOM = { isOn: true, link: 'https://192.0.2.1:47613/', code: 'ABCD-EFGH', joined: [] };
const phoneAnswer = (path: string, { tool }: { tool?: string }) =>
  path === '/join' ? { key: 'k'.repeat(22), person: 'Guest 1', phone: 'Phone 1', isGuest: true } : { data: tool === 'voice_multiplayer' ? PHONE_ROOM : on() };

// Holds incantation C168.
test('GRIM-846: in Chrome a phone that cannot open its mic opens its page with no popup, and a press on the mic says why in one, inside the screen', NEEDS_CHROME, async () => {
  assert.ok(chrome, 'the runner has a Chrome');
  const seen = await inPhone(chrome, phoneVoicePage(DEPS).html, phoneAnswer, async ({ until, press }) => {
    await until(() => document.querySelector('form.join'));
    press('Join');
    await until(() => document.querySelector('#page.on .mute-mic:not([aria-disabled])'));
    const line = document.querySelector('.band .row')!.textContent;
    const opened = () => [...document.querySelectorAll(':popover-open')].map(node => node.id);
    const before = opened();
    press("Use this phone's mic");
    const pop = document.getElementById('phone-pop')!;
    await until(() => pop.matches(':popover-open'));
    const at = pop.getBoundingClientRect();
    return { line, before, after: opened(), says: pop.textContent!.includes('could not open its mic. Allow the mic for this page'), isInside: at.left >= 0 && at.right <= innerWidth && at.top >= 0 && at.bottom <= innerHeight };
  });
  assert.deepEqual(seen, { line: "ListeningMic off: it did not open", before: [], after: ['phone-pop'], says: true, isInside: true });
});

// --- multiplayer voice on the PC's page (docs/spec/incantation/03-modules.md) ---

const popOf = (page: any) => page.getElementById('multiplayer');
const pressIn = async (node: any, label: string) => {
  const button = node.all().find((one: any) => one.tag === 'button' && (one.textContent === label || one.getAttribute('aria-label') === label || one.getAttribute('class') === label));
  assert.ok(button, `no "${label}" in: ${node.textContent}`);
  button.onclick({ detail: 1, preventDefault() {} });
  await settle();
};

// Holds incantation C194.
test('GRIM-866: the popup takes the keyboard when it opens and gives it back to its button when it closes, and a refusal in it reads as sentences', async () => {
  const { server, page, press, find, app } = await openInBrowser(listening());
  await press('Remote');
  const pop = popOf(page);
  assert.equal(page.activeElement, pop);
  app.tools.voice_multiplayer = ({ isOn }: any) => (isOn ? { refused: 'Refused: the port is taken.\nNEXT: Close the other program.' } : { data: { isOn: false, joined: [] } });
  await pressIn(pop, 'switch');
  assert.match(pop.textContent, /Refused: the port is taken\. Close the other program\./);
  assert.doesNotMatch(pop.textContent, /NEXT/);
  pop.focus();
  pop.hidePopover();
  assert.equal(page.activeElement, find('Remote'), 'the keyboard is back on the button');
  pop.showPopover();
  const elsewhere = find('Stop voice');
  elsewhere.focus();
  pop.hidePopover();
  assert.equal(page.activeElement, elsewhere, 'a press elsewhere keeps the focus it took');
  server.multi = { isOn: true, link: 'https://192.168.1.23:47613/', code: 'ABCD-EFGH', joined: [] };
  delete app.tools.voice_multiplayer;
  await press('Remote');
  assert.match(pop.textContent, /ABCD-EFGH/);
  assert.equal(page.activeElement, pop, 'with the room on too, the title and the switch come before the code');
});

// Holds incantation C49, incantation C85, incantation C100.
test('S4.1: the QR button opens the popup with the warning and the switch off, and one press turns multiplayer on and shows the code, the address and who has joined', async () => {
  const { server, page, press, find, seen, callsOf } = await openInBrowser(listening());
  assert.ok(find('Remote'));
  await press('Remote');
  const pop = popOf(page);
  assert.equal(pop.isOpen, true);
  assert.equal(find('Remote').getAttribute('aria-expanded'), 'true');
  assert.match(pop.textContent, /^RemoteAnyone with the link can join and do everything you can, commands on the computer included\.Join from/);
  const toggle = pop.all().find((node: any) => node.getAttribute('role') === 'switch');
  assert.equal(toggle.getAttribute('aria-checked'), 'false');
  assert.ok(!pop.all().some((node: any) => node.tag === 'svg'), 'no code while it is off');
  await pressIn(pop, 'switch');
  assert.deepEqual(callsOf('voice_multiplayer').at(-1), { tool: 'voice_multiplayer', isOn: true });
  assert.equal(toggle.getAttribute('aria-checked'), 'true');
  const code = pop.all().find((node: any) => node.tag === 'svg');
  assert.equal(code.getAttribute('viewBox'), '0 0 41 41', 'version 4, with its quiet zone');
  const qr = new Function(`${qrLibrary(DEPS)}; return { qrModules, qrPath };`)();
  assert.equal(code.kids[0].getAttribute('d'), qr.qrPath(qr.qrModules('https://192.168.1.23:47613/voice#join=ABCD-EFGH')), 'S6.1: the QR code carries the code after #');
  await pressIn(pop, 'Copy');
  assert.equal(server.copied, 'https://192.168.1.23:47613/voice#join=ABCD-EFGH', 'GRIM-724: the link that joins');
  assert.match(pop.textContent, /Go past the browser's warning only on your home network or its VPN\.CopiedOr type the code: ABCD-EFGH.*JoinedNobody yet\./);
  assert.doesNotMatch(pop.textContent, /until you clear it/);
  const says = `${CERTIFICATE_SAYS.usual} ${CERTIFICATE_SAYS.goPast}`;
  assert.ok(!pop.textContent.includes(says), 'the rest of it is one press away');
  await pressIn(pop, 'About this room');
  assert.ok(pop.textContent.includes(`${says}Phones stay paired`), 'no word of the SHA-256 where no command gives it');
  assert.match(pop.textContent, /People who join see your name until you clear it\./);
  server.multi = { ...server.multi, steers: true };
  await press('Remote');
  await press('Remote');
  assert.doesNotMatch(pop.textContent, /Phones stay paired/, 'opened again, it is closed');
  await pressIn(pop, 'About this room');
  assert.ok(pop.textContent.includes(`${says} ${CERTIFICATE_SAYS.compare}`), 'the Brigade service has the command');
  const firewall = /If Windows asks about Node, allow Private networks only\./;
  assert.match(pop.textContent, firewall, 'GRIM-283: before anyone joins, the popup says what to allow');
  assert.doesNotMatch(seen(), /Remote is on/, 'revision 16: the lit button says so, and the page has no notice of its own');
  assert.match(find('Remote').getAttribute('class'), /\blive\b/);
  server.multi = { ...server.multi, joined: [{ person: 'Maya', phone: 'Pixel 8', ref: '0123456789abcdef' }, { person: '\u202eevil', phone: 'x', ref: 'fedcba9876543210' }] };
  pop.hidePopover();
  pop.showPopover();
  await settle();
  assert.match(pop.textContent, /Joined2MayaPixel 8Remove/);
  assert.doesNotMatch(pop.textContent, firewall, 'GRIM-283: once someone joined, the firewall let them in');
  const removes = pop.all().filter((node: any) => node.tag === 'button' && node.textContent === 'Remove');
  assert.equal(removes.length, 2);
  assert.equal(removes[0].getAttribute('aria-label'), 'Remove Maya on “Pixel 8”');
  removes[0].onclick({ detail: 1, preventDefault() {} });
  await settle();
  assert.deepEqual(callsOf('voice_multiplayer').at(-1), { tool: 'voice_multiplayer', remove: '0123456789abcdef' }, 'the handle alone');
  assert.match(pop.textContent, /MayaPixel 8Removing/, 'the row says so until the answer comes');
  server.removing!();
  await settle();
  assert.doesNotMatch(pop.textContent, /Maya/);
  assert.match(pop.textContent, /Joined1/);
  assert.match(pop.textContent, /They can join again with the new link./, 'Remove makes a new code, and the popup says so');
  await pressIn(pop, 'switch');
  assert.deepEqual(callsOf('voice_multiplayer').at(-1), { tool: 'voice_multiplayer', isOn: false });
  assert.doesNotMatch(seen(), /Remote is on/);
});

// Holds incantation C178.
test('GRIM-853: a removal that could not be saved keeps its row, which says so and what to do, and Remove tries again', async () => {
  const { app, server, page, press, callsOf } = await openInBrowser(listening());
  server.multi = { isOn: true, link: 'https://192.168.1.23:47613/', code: 'ABCD-EFGH', joined: [{ person: 'Maya', phone: 'Pixel 8', ref: '0123456789abcdef', isUnsaved: true }, { person: 'Bo', phone: 'Slate', ref: 'fedcba9876543210' }] };
  await press('Remote');
  const pop = popOf(page);
  assert.match(pop.textContent, /Joined1MayaPixel 8Removed, but the list of phones could not be saved\. Press Remove again, or this phone can come back\.RemoveBoSlateRemove/);
  const remove = async () => {
    pop.all().find((node: any) => node.tag === 'button' && node.textContent === 'Remove').onclick({ detail: 1, preventDefault() {} });
    await settle();
    assert.deepEqual(callsOf('voice_multiplayer').at(-1), { tool: 'voice_multiplayer', remove: '0123456789abcdef' });
  };
  // Not saved this time either: the answer has the row again, and its button is ready for the next press.
  const { voice_multiplayer: answers } = app.tools;
  app.tools.voice_multiplayer = () => ({ data: server.multi });
  await remove();
  assert.match(pop.textContent, /could not be saved.*back\.RemoveBo/);
  app.tools.voice_multiplayer = answers;
  await remove();
  server.removing!();
  await settle();
  assert.doesNotMatch(pop.textContent, /Maya|could not be saved/);
});

test('GRIM-724: when the clipboard takes nothing, Copy does not say Copied, and the link stands there to select', async () => {
  const { server, page, press } = await openInBrowser(listening());
  await press('Remote');
  const pop = popOf(page);
  await pressIn(pop, 'switch');
  server.isClipboardShut = true;
  await pressIn(pop, 'Copy');
  assert.doesNotMatch(pop.textContent, /Copied/);
  // The whole link is there to select: a tap or the focus takes it all, and typing changes nothing.
  const box = pop.all().find((node: any) => node.getAttribute('aria-label') === 'The link that joins');
  assert.equal(box.value, 'https://192.168.1.23:47613/voice#join=ABCD-EFGH');
  assert.equal(box.getAttribute('readonly'), '');
  for (const act of ['onfocus', 'onclick']) {
    let selected = 0;
    box[act]({ target: { select: () => selected++ } });
    assert.equal(selected, 1, act);
  }
});

test("the popup's Your name opens with the saved name, saves the name alone, and says why one was not saved", async () => {
  const { server, page, press, callsOf } = await openInBrowser(listening());
  server.multi = { isOn: true, link: 'https://192.168.1.23:47613/', code: 'ABCD-EFGH', owner: 'Ali', joined: [{ person: 'Ali', phone: 'Pixel 8', ref: '0123456789abcdef' }] };
  await press('Remote');
  const pop = popOf(page);
  const field = page.getElementById('owner-name');
  assert.equal(field.value, 'Ali', 'the field opens with the saved name');
  assert.equal(field.getAttribute('placeholder'), 'the owner');
  assert.match(pop.textContent, /Your nameSave/);
  field.value = 'Maya';
  field.oninput({ target: field });
  await pressIn(pop, 'Save');
  assert.deepEqual(callsOf('voice_multiplayer').at(-1), { tool: 'voice_multiplayer', owner: 'Maya' }, 'the name alone, with no isOn');
  assert.match(pop.textContent, /Someone who joined goes by that name\./);
  assert.equal(field.value, 'Maya', 'what was typed stays');
  field.value = ' Sam ';
  field.oninput({ target: field });
  await pressIn(pop, 'Save');
  assert.deepEqual(callsOf('voice_multiplayer').at(-1), { tool: 'voice_multiplayer', owner: 'Sam' });
  assert.equal(field.value, 'Sam');
  assert.doesNotMatch(pop.textContent, /Someone who joined/);
});

// Holds incantation C113.
test('GRIM-514: with the server\'s controls the popup renews, and erases only at a second press; without them it has neither', async () => {
  const { server, page, press, app, passed } = await openInBrowser(listening(), { hasIntervals: true });
  const ref = '0123456789abcdef';
  let renews = false;
  const room = { isOn: true, link: 'https://192.168.1.23:47613/', code: 'ABCD-EFGH', joined: [{ person: 'Maya', phone: 'Pixel 8', ref }] };
  server.multi = room;
  await press('Remote');
  const pop = popOf(page);
  await pressIn(pop, 'About this room');
  assert.doesNotMatch(pop.textContent, /Renew certificate|Erase/, 'an app\'s frame has neither');
  const asked: any[] = [];
  app.tools.voice_multiplayer = ({ renew, erase }: any) => {
    if (erase) server.multi = { isOn: false, controls: true, joined: [] };
    if (renew || erase) asked.push({ ...(renew && { renew }), ...(erase && { erase }) });
    return { data: { ...server.multi, ...(renew ? { renewed: renews } : {}) } };
  };
  server.multi = { ...room, controls: true };
  pop.hidePopover();
  await press('Remote');
  assert.doesNotMatch(pop.textContent, /This is me|Not me|Renew certificate|Erase/, 'both wait behind About this room');
  // With the room off a phone stays paired, and is still there to remove.
  server.multi = { ...server.multi, isOn: false };
  pop.hidePopover();
  await press('Remote');
  assert.match(pop.textContent, /Pixel 8Remove/);
  server.multi = { ...server.multi, isOn: true, isListLost: true };
  pop.hidePopover();
  await press('Remote');
  assert.match(pop.textContent, /The list of phones could not be read\. Join again on each phone, with the link\./);
  await pressIn(pop, 'About this room');
  await pressIn(pop, 'Renew certificate');
  assert.deepEqual(asked.at(-1), { renew: true });
  assert.match(pop.textContent, /Not renewed\./);
  assert.doesNotMatch(pop.textContent, /Renewed\./);
  // GRIM-833: the server's notice alone has the next step, and the press's own line goes with it.
  server.multi = { ...server.multi, notices: [{ text: 'It failed.', next: 'Renew again.' }] };
  await pressIn(pop, 'Renew certificate');
  assert.match(pop.textContent, /It failed\.Renew again\..*Not renewed\. The top of this window says what to do\./);
  server.multi = { ...server.multi, notices: undefined };
  await passed(5000);
  assert.doesNotMatch(pop.textContent, /Not renewed/);
  renews = true;
  await pressIn(pop, 'Renew certificate');
  assert.match(pop.textContent, /Renewed\./);
  await pressIn(pop, 'Erase phones, names and certificate');
  await pressIn(pop, 'Keep it');
  await pressIn(pop, 'Erase phones, names and certificate');
  assert.equal(asked.length, 3, 'the first press only asks, and Keep it keeps');
  await pressIn(pop, 'Erase it');
  assert.deepEqual(asked.at(-1), { erase: true });
  assert.match(pop.textContent, /Erased\./);
  server.multi = { isOn: true, why: 'expired', controls: true, joined: [] };
  pop.hidePopover();
  await press('Remote');
  assert.match(pop.textContent, /Nobody can join\. The certificate has ended\.Renew certificate/, 'the press stands beside the reason');
  assert.doesNotMatch(pop.textContent, /Anyone with the link can join/);
  await pressIn(pop, 'Renew certificate');
  assert.deepEqual(asked.at(-1), { renew: true });
  assert.equal(pop.textContent.split('Renew certificate').length, 2);
  await pressIn(pop, 'About this room');
  assert.equal(pop.textContent.split('Renew certificate').length, 2, 'and is not there a second time');
});

// Holds incantation C143.
test("C143: with the owner's own name the popup draws each notice with its next step, how each phone joined, and the certificate's words for the link of now", async () => {
  const { server, page, press } = await openInBrowser(listening());
  const pop = popOf(page);
  const reopen = async (multi: object) => {
    if (pop.isOpen) await press('Remote');
    server.multi = multi;
    await press('Remote');
    await pressIn(pop, 'About this room');
  };
  const base = { isOn: true, steers: true, controls: true, hasName: true, code: 'ABCD-EFGH', joined: [{ person: 'Maya', phone: 'Pixel 8', ref: '0123456789abcdef', way: 'name' }, { person: 'Ali', phone: 'Old', ref: 'fedcba9876543210', way: 'address' }] };
  await reopen({ ...base, link: 'https://brigade.example.com:47613/', certificate: 'name' });
  assert.ok(pop.textContent.includes(`Scan it, or open the link on the phone. ${CERTIFICATE_SAYS.byName}`), 'under the code');
  assert.equal(pop.textContent.split(CERTIFICATE_SAYS.byName).length, 3, 'and in About this room');
  assert.doesNotMatch(pop.textContent, /SHA-256|Go past/);
  assert.match(pop.textContent, /Pixel 8, by name.*Old, by address/);
  await pressIn(pop, 'Renew certificate');
  assert.doesNotMatch(pop.textContent, /Each phone goes past/, 'by name no phone goes past a warning');
  await pressIn(pop, 'Erase phones, names and certificate');
  await pressIn(pop, 'Erase it');
  assert.match(pop.textContent, /Your own name's certificate files and settings entry stay\./);
  await reopen({ ...base, link: 'https://192.168.1.23:47613/', certificate: 'fallback', notices: [{ text: 'The certificate for brigade.example.com has ended.', next: 'Run your certificate tool.' }] });
  assert.ok(pop.textContent.includes(`Scan it, or open the link on the phone. ${CERTIFICATE_SAYS.fallback}`));
  assert.ok(pop.textContent.includes(`${CERTIFICATE_SAYS.fallback} ${CERTIFICATE_SAYS.compare}`));
  assert.match(pop.textContent, /The certificate for brigade\.example\.com has ended\.Run your certificate tool\./);
  await reopen({ ...base, link: 'https://192.168.1.23:47613/', certificate: 'elsewhere' });
  assert.ok(pop.textContent.includes(`Scan it, or open the link on the phone. ${CERTIFICATE_SAYS.elsewhere}`));
  assert.ok(pop.textContent.includes(`${CERTIFICATE_SAYS.elsewhere} ${CERTIFICATE_SAYS.compare}`));
});

test('S4.4: on a network that is not Private the popup says why nothing listens, and shows no code', async () => {
  const { server, page, press } = await openInBrowser(listening());
  server.multi = { isOn: true, why: 'public', joined: [] };
  await press('Remote');
  const pop = popOf(page);
  assert.match(pop.textContent, /Nobody can join\. Mark this network Private in Windows settings, or use another network\./);
  assert.ok(!pop.all().some((node: any) => node.tag === 'svg'));
});

// Holds incantation C73, incantation C100.
test('M9: where the room holds to one network the popup warns before the press, which a screen reader hears too, and says why it is closed elsewhere; with no such answer it warns of neither', async () => {
  const { server, page, press } = await openInBrowser(listening());
  const pop = popOf(page);
  const toggle = () => pop.all().find((node: any) => node.getAttribute('role') === 'switch');
  const warning = /Turn it on only on a network you trust, such as your home Wi-Fi\./;
  const reopen = async (multi: object) => {
    if (pop.isOpen) await press('Remote');
    server.multi = multi;
    await press('Remote');
  };
  await reopen({ isOn: false, joined: [] });
  assert.doesNotMatch(pop.textContent, warning);
  assert.equal(toggle().getAttribute('aria-describedby'), 'multiplayer-caution');
  await pressIn(pop, 'switch');
  await pressIn(pop, 'About this room');
  assert.ok(pop.textContent.includes(CERTIFICATE_SAYS.usual));
  await reopen({ isOn: false, oneNetwork: true, joined: [] });
  assert.match(pop.textContent, warning);
  assert.equal(toggle().getAttribute('aria-describedby'), 'multiplayer-caution multiplayer-network');
  assert.match(page.getElementById('multiplayer-network').textContent, warning);
  await pressIn(pop, 'switch');
  assert.doesNotMatch(pop.textContent, warning, 'once it is on');
  assert.equal(toggle().getAttribute('aria-describedby'), 'multiplayer-caution');
  assert.match(pop.textContent, /If a Mac asks about Node, allow it\. That lets every Node program accept connections\./);
  await pressIn(pop, 'About this room');
  assert.ok(pop.textContent.includes(`${CERTIFICATE_SAYS.oneNetwork} ${CERTIFICATE_SAYS.goPast}The room stops when this computer leaves the network or Grimoire restarts.`));
  assert.doesNotMatch(pop.textContent, /stay paired/);
  await reopen({ isOn: true, oneNetwork: true, hasName: true, joined: [] });
  await pressIn(pop, 'About this room');
  assert.match(pop.textContent, /Phones that joined by name stay paired, for up to 90 days unused, until you press Remove\./);
  await reopen({ isOn: true, oneNetwork: true, why: 'moved', joined: [] });
  assert.match(pop.textContent, /Nobody can join\. Go back to the network you turned the room on for, or turn it off and on to use this one\./);
  assert.equal(toggle().getAttribute('aria-describedby'), null, 'nobody can join, so there is no warning to name');
});

// --- the way in over Tailscale (GRIM-505) ---

const AT_HOME = { isOn: true, controls: true, steers: true, link: 'https://192.168.1.23:47613/', code: 'ABCD-EFGH', joined: [] as object[] };
const AWAY_NAME = 'my-computer.example.ts.net';
const AWAY_LINK = { name: AWAY_NAME, link: `https://${AWAY_NAME}:47613/`, code: 'ABCD-EFGH' };
const NO_TAILSCALE = 'Someone here without Tailscale?';
const buttonsOf = (pop: any) => pop.all().filter((node: any) => node.tag === 'button' || node.tag === 'a').map((node: any) => node.textContent);
const linksOf = (pop: any) => pop.all().filter((node: any) => /^The (?:|Tailscale |home )link that joins$/.test(node.getAttribute('aria-label') ?? ''));
const linkIn = (pop: any) => linksOf(pop)[0]?.value;

/** The popup on the computer, open, with this answer. `then` answers the next change, and `asked` holds each. */
async function openAway(multi: object, then?: (inputs: any) => object) {
  const opened = await openInBrowser(listening(), { hasIntervals: true });
  const { server, app, press, page } = opened;
  const asked: any[] = [];
  server.multi = multi;
  app.tools.voice_multiplayer = (inputs: any) => {
    if (Object.keys(inputs).length > 0) {
      asked.push(inputs);
      if (then) server.multi = then(inputs);
    }
    return { data: server.multi };
  };
  await press('Remote');
  return { ...opened, pop: popOf(page), asked };
}

const CONSENT = 'https://login.tailscale.com/f/serve?node=n1';
const COMMAND = 'sudo tailscale set --operator=me';
const DOWNLOAD = 'https://tailscale.com/download';
/** Some words that each state alone says, and its steps: a button, or a link with where it leads. */
const AWAY_STATES: { [state in TailscaleState]: { says: RegExp; steps?: (string | [string, string])[] } } = {
  missing: { says: /isn't on this computer/, steps: [['Get Tailscale', DOWNLOAD], 'Not now'] },
  signedOut: { says: /signed out on this computer/ },
  stopped: { says: /is off on this computer/ },
  approval: { says: /isn't approved in your Tailscale network/, steps: [["Open Tailscale's site", 'https://login.tailscale.com/admin/machines']] },
  otherUser: { says: /Another account on this computer/ },
  old: { says: /is too old/, steps: [['Get the update', DOWNLOAD]] },
  ask: { says: /will open this computer as my-computer\.example\.ts\.net\./, steps: ['Use this name', 'Not now'] },
  enable: { says: /wants your OK for secure pages/, steps: [["Open Tailscale's page", CONSENT]] },
  rights: { says: /administrator of this computer runs this once/ },
  port: { says: /Another Tailscale route/ },
  funnelPort: { says: /can open the room's port to the internet/ },
  starting: { says: /Getting the certificate/ },
  up: { says: /then scan this or open the link\./ },
  unseen: { says: /doesn't open from this computer/ },
  silent: { says: /isn't answering/ },
  refused: { says: /refused this/, steps: ['Try again'] },
};
const PIXEL = { person: 'Maya', phone: 'Pixel 8', ref: '0123456789abcdef', way: 'tailscale' };
const awayIn = (state: string) => ({ state, ...(state === 'up' || state === 'unseen' ? AWAY_LINK : { name: AWAY_NAME }), ...(state === 'enable' && { enable: CONSENT }), ...(state === 'rights' && { command: COMMAND }) });
const switchIn = (pop: any) => pop.all().find((node: any) => node.getAttribute('role') === 'switch');
/** What a screen reader is told: the line that is always there. */
const heardIn = (pop: any) => pop.all().find((node: any) => node.getAttribute('class') === 'pop-heard').textContent;

for (const [state, { says, steps = ['Stop using Tailscale'] }] of Object.entries(AWAY_STATES)) {
  // Holds brigade-panel C200.
  test(`GRIM-505: the popup says the state ${state}, with its next step`, async () => {
    const isUp = state === 'up' || state === 'unseen';
    const { pop, asked, passed } = await openAway({ ...AT_HOME, away: awayIn(state) });
    for (const [other, { says: words }] of Object.entries(AWAY_STATES)) assert.equal(words.test(pop.textContent), other === state, `${other}: ${pop.textContent}`);
    assert.match(pop.textContent, says);
    assert.equal(linkIn(pop), isUp ? `https://${AWAY_NAME}:47613/voice#join=ABCD-EFGH` : undefined);
    await pressIn(pop, NO_TAILSCALE);
    assert.equal(linksOf(pop).at(-1)?.value, 'https://192.168.1.23:47613/voice#join=ABCD-EFGH', 'the link at home is one press away');
    if (isUp) await pressIn(pop, 'About this room');
    for (const step of steps) {
      const [label, leads] = [step].flat();
      const drawn = pop.all().find((node: any) => ['button', 'a'].includes(node.tag) && node.textContent === label);
      assert.ok(drawn, `${label} in ${buttonsOf(pop)}`);
      if (leads) assert.equal(drawn.getAttribute('href'), leads);
    }
    assert.equal(heardIn(pop), isUp ? 'The Tailscale link is ready.' : '');
    await passed(5000);
    assert.deepEqual(asked, isUp || state === 'starting' ? [] : [{ away: 'again' }], 'Tailscale is asked afresh only while a step is due');
    await pressIn(pop, state === 'missing' || state === 'ask' ? 'Not now' : 'Stop using Tailscale');
    assert.deepEqual(asked.at(-1), { away: 'stop' });
  });
}

test('GRIM-505: a press asks for the way in over Tailscale, the yes to the name says what it costs and sends that name, and that link is then the only one until a press on the line for the other', async () => {
  const { pop, page, asked, server } = await openAway(AT_HOME, inputs => (inputs.away?.name ? { ...AT_HOME, away: awayIn('up') } : { ...AT_HOME, away: awayIn('ask') }));
  assert.equal(linkIn(pop), 'https://192.168.1.23:47613/voice#join=ABCD-EFGH');
  assert.ok(!buttonsOf(pop).includes(NO_TAILSCALE), 'one link, so no line for another');
  pop.all().find((node: any) => node.textContent === 'Use away from home').focus();
  await pressIn(pop, 'Use away from home');
  assert.deepEqual(asked, [{ away: 'look' }]);
  assert.match(page.activeElement.textContent, /^Phones will open this computer as/, 'the keyboard is at the new step');
  assert.match(pop.textContent, /The name goes on a public list for good/);
  assert.match(pop.textContent, /stop opening for 90 days/);
  assert.match(pop.textContent, /Every device in your Tailscale network can then open the join page\. The yes counts for Claude Code, Codex and Antigravity/);
  pop.all().find((node: any) => node.textContent === 'Use this name').focus();
  await pressIn(pop, 'Use this name');
  assert.deepEqual(asked.at(-1), { away: { name: AWAY_NAME } });
  assert.equal(linkIn(pop), `https://${AWAY_NAME}:47613/voice#join=ABCD-EFGH`);
  assert.match(page.activeElement.textContent, /^Turn on Tailscale on the phone, then scan this or open the link\. It works at home too\./);
  const linksIn = () => linksOf(pop).map((node: any) => node.value);
  assert.equal(linksIn().length, 1);
  await pressIn(pop, 'Copy the Tailscale link');
  assert.equal(server.copied, `https://${AWAY_NAME}:47613/voice#join=ABCD-EFGH`);
  await pressIn(pop, NO_TAILSCALE);
  assert.deepEqual(linksIn(), [`https://${AWAY_NAME}:47613/voice#join=ABCD-EFGH`, 'https://192.168.1.23:47613/voice#join=ABCD-EFGH']);
  assert.match(pop.textContent, /This link needs no app\. It works only on your home network or its VPN\.Scan it, or open the link on the phone\. This link shows a certificate warning\. Go past it only on/);
  for (const kind of ['link that joins', 'link below']) {
    const told = pop.all().map((node: any) => node.getAttribute('aria-label')).filter((label: any) => label?.endsWith(kind));
    assert.equal(new Set(told).size, 2, `a screen reader hears two names: ${told}`);
  }
  const drawn = pop.all().filter((node: any) => node.tag === 'path' && node.getAttribute('fill') === '#000').map((node: any) => node.getAttribute('d'));
  assert.equal(new Set(drawn).size, 2, 'each link has its own code to scan');
  pop.hidePopover();
  pop.showPopover();
  await settle();
  assert.deepEqual(linksIn(), [`https://${AWAY_NAME}:47613/voice#join=ABCD-EFGH`], 'opened again, there is one');
});

test('GRIM-505: with the link at home closed, why it is closed stands behind its own line once the way over Tailscale is picked', async () => {
  const shut = { isOn: true, controls: true, why: 'adapter', joined: [] };
  const closed = /needs one Wi-Fi or Ethernet network/;
  let now = 'ask';
  const { pop, passed } = await openAway({ isOn: false, joined: [] }, inputs => (inputs.isOn ? shut : { ...shut, away: awayIn(now) }));
  await pressIn(pop, 'switch');
  assert.match(heardIn(pop), closed);
  await pressIn(pop, 'Use away from home');
  assert.match(pop.textContent, AWAY_STATES.ask.says);
  assert.doesNotMatch(pop.textContent, closed, 'nor in the line for a screen reader');
  for (const state of ['enable', 'starting']) {
    now = state;
    await passed(5000);
    assert.match(pop.textContent, AWAY_STATES[state as TailscaleState].says);
    assert.doesNotMatch(pop.textContent, closed, state);
  }
  await pressIn(pop, NO_TAILSCALE);
  assert.match(pop.textContent, closed);
  await pressIn(pop, NO_TAILSCALE);
  assert.doesNotMatch(pop.textContent, closed);
});

test('GRIM-505: Stop using Tailscale says that the name stays public, unless nobody can have said yes', async () => {
  for (const [state, joined, says] of [['up', [], /Stopped\. The name in this computer's Tailscale links stays public\. Phones/], ['missing', [PIXEL], /links stays public/], ['signedOut', [], /If this computer had a Tailscale link, the name in it stays public\./], ['ask', [], undefined]] as const) {
    const { pop } = await openAway({ ...AT_HOME, joined, away: awayIn(state) }, () => ({ ...AT_HOME, joined }));
    if (state === 'up') await pressIn(pop, 'About this room');
    await pressIn(pop, state === 'missing' || state === 'ask' ? 'Not now' : 'Stop using Tailscale');
    if (says) assert.match(pop.textContent, says);
    else assert.doesNotMatch(pop.textContent, /Stopped|stays public/);
  }
});

test('GRIM-505: a press that is refused says why', async () => {
  const { pop, app } = await openAway({ ...AT_HOME, away: awayIn('ask') });
  app.tools.voice_multiplayer = () => ({ refused: 'That name has changed.' });
  await pressIn(pop, 'Use this name');
  assert.equal(pop.all().find((node: any) => node.getAttribute('role') === 'alert').textContent, 'That name has changed.');
});

test('GRIM-505: the administrator\'s command stands whole, with what it allows and the command that undoes it, and each has its own Copy', async () => {
  const { pop, server } = await openAway({ ...AT_HOME, away: awayIn('rights') });
  assert.deepEqual(pop.all().filter((node: any) => node.tag === 'code').map((node: any) => node.textContent), [COMMAND, 'sudo tailscale set --operator=']);
  assert.match(pop.textContent, /every program you run can change Tailscale's settings/);
  await pressIn(pop, 'Copy the command that undoes it');
  assert.equal(server.copied, 'sudo tailscale set --operator=');
  await pressIn(pop, 'Copy the command');
  assert.equal(server.copied, COMMAND);
});

test('GRIM-505: an open popup asks Tailscale afresh while a step is due, stops after 5 minutes, and Try again starts it again', async () => {
  const { pop, asked, passed, server } = await openAway({ ...AT_HOME, away: awayIn('signedOut') });
  await passed(5000);
  assert.deepEqual(asked, [{ away: 'again' }]);
  assert.ok(!buttonsOf(pop).includes('Try again'), 'the looks still go');
  for (let looks = 1; looks < 70; looks++) await passed(5000);
  assert.equal(asked.length, 60, '5 minutes of looks');
  server.multi = { ...AT_HOME, away: awayIn('stopped') };
  await passed(5000);
  assert.match(pop.textContent, AWAY_STATES.stopped.says, 'the plain looks go on');
  await pressIn(pop, 'Try again');
  assert.equal(asked.length, 61);
  assert.deepEqual(asked.at(-1), { away: 'look' });
  await passed(5000);
  assert.equal(asked.length, 62);
  pop.hidePopover();
  await passed(5000);
  assert.equal(asked.length, 62, 'a closed popup asks nothing of Tailscale');
});

// Holds brigade-panel C200.
test('GRIM-505: an open popup goes on by itself when the state changes, and takes a state it doesn\'t know, or a link that isn\'t there, as a refusal', async () => {
  const { pop, page, server, passed } = await openAway({ ...AT_HOME, away: { state: 'dreaming' } });
  assert.match(pop.textContent, AWAY_STATES.refused.says);
  assert.ok(buttonsOf(pop).includes('Try again'));
  server.multi = { ...AT_HOME, away: { state: 'up', name: AWAY_NAME } };
  await passed(5000);
  assert.match(pop.textContent, AWAY_STATES.refused.says);
  server.multi = { ...AT_HOME, away: awayIn('up') };
  page.getElementById('multiplayer-step').focus();
  await passed(5000);
  assert.match(page.activeElement.textContent, /then scan this or open the link/, 'the keyboard goes on with it');
  assert.equal(linkIn(pop), `https://${AWAY_NAME}:47613/voice#join=ABCD-EFGH`);
  assert.equal(heardIn(pop), 'The Tailscale link is ready.');
});

test('GRIM-505: the answer of a look that was under way at a press does not undo the press', async () => {
  const { pop, app, passed } = await openAway({ ...AT_HOME, away: awayIn('signedOut') });
  const late = Promise.withResolvers<object>();
  app.tools.voice_multiplayer = (inputs: any) => (inputs.away === 'stop' ? { data: AT_HOME } : late.promise);
  await passed(5000);
  await pressIn(pop, 'Stop using Tailscale');
  assert.ok(buttonsOf(pop).includes('Use away from home'));
  late.resolve({ data: { ...AT_HOME, away: awayIn('signedOut') } });
  await settle();
  assert.ok(buttonsOf(pop).includes('Use away from home'), pop.textContent);
});

test('GRIM-505: with the link away from home up, a closed link at home says so of itself alone, and Open at home opens it', async () => {
  const away = awayIn('up');
  const { pop, page, asked } = await openAway({ isOn: true, controls: true, isHomeWaiting: true, away, joined: [] }, () => ({ isOn: true, controls: true, why: 'public', away, joined: [] }));
  assert.match(pop.textContent, /Anyone with the link can join/);
  await pressIn(pop, NO_TAILSCALE);
  assert.match(pop.textContent, /The link at home is closed since the restart\./);
  pop.all().find((node: any) => node.textContent === 'Open at home').focus();
  await pressIn(pop, 'Open at home');
  assert.deepEqual(asked, [{ home: true }]);
  assert.match(page.activeElement.textContent, /^The link at home is closed\./);
  assert.match(pop.textContent, /The link at home is closed\. Mark this network Private/);
  assert.doesNotMatch(pop.textContent, /Nobody can join/);
  const unread = await openAway({ isOn: true, controls: true, why: 'unread', away, joined: [] });
  await pressIn(unread.pop, NO_TAILSCALE);
  assert.match(unread.pop.textContent, /The link at home is closed\. This computer did not say/);
});

// Holds incantation C73.
test('GRIM-505: Open at home warns of the network beside the button where no system marks one, and who can join is said while the way over Tailscale is on offer', async () => {
  const waiting = { isOn: true, controls: true, isHomeWaiting: true, away: awayIn('signedOut'), joined: [] };
  const { pop, page } = await openAway({ ...waiting, oneNetwork: true });
  assert.match(pop.textContent, /Anyone with the link can join/);
  await pressIn(pop, NO_TAILSCALE);
  const press = pop.all().find((node: any) => node.textContent === 'Open at home');
  assert.match(page.getElementById(press.getAttribute('aria-describedby')).textContent, /on the network the computer is on now\. Do that only on a network you trust\./);
  const marked = await openAway(waiting);
  await pressIn(marked.pop, NO_TAILSCALE);
  assert.doesNotMatch(marked.pop.textContent, /a network you trust/);
});

test('GRIM-505: when Open at home can\'t open, the popup says why until the next press, keeps the button, and never says to turn the room off', async () => {
  const waiting = { isOn: true, controls: true, isHomeWaiting: true, away: awayIn('up'), joined: [] };
  let why: string | undefined = 'moved';
  const { pop, app, passed } = await openAway(waiting);
  app.tools.voice_multiplayer = (inputs: any) => ({ data: inputs.home ? { ...waiting, why } : waiting });
  await pressIn(pop, NO_TAILSCALE);
  for (const [given, says] of [['moved', /did not open\. This computer may have changed networks\./], ['public', /did not open\. Mark this network Private/], ['unread', /did not open\. This computer did not say which network/]] as const) {
    why = given;
    await pressIn(pop, 'Open at home');
    assert.match(pop.textContent, says);
    await passed(5000);
    assert.match(pop.textContent, says, 'also after a look, whose answer has no reason');
    assert.doesNotMatch(pop.textContent, /turn it off and on|every 30 seconds|Nobody can join/);
    assert.ok(buttonsOf(pop).includes('Open at home'));
  }
});

test('GRIM-505: with no way over Tailscale, a link at home that waits or is closed still offers both next steps', async () => {
  const waiting = await openAway({ isOn: true, controls: true, isHomeWaiting: true, joined: [] });
  assert.ok(['Open at home', 'Use away from home'].every(step => buttonsOf(waiting.pop).includes(step)), String(buttonsOf(waiting.pop)));
  assert.doesNotMatch(waiting.pop.textContent, /Anyone with the link can join/, 'nobody can, yet');
  const shut = await openAway({ isOn: true, controls: true, why: 'public', joined: [] });
  await pressIn(shut.pop, 'Use away from home');
  assert.deepEqual(shut.asked, [{ away: 'look' }]);
});

test('GRIM-505: a phone\'s row says the way it came, by address only beside a name of the owner\'s own', async () => {
  const home = { ...PIXEL, ref: 'fedcba9876543210', way: 'address' };
  const rowsOf = async (more: object, ...joined: object[]) => (await openAway({ ...AT_HOME, away: awayIn('up'), ...more, joined })).pop.all().filter((node: any) => node.tag === 'li').map((node: any) => node.textContent.match(/, .*?(?=Remove)/)?.[0]);
  assert.deepEqual(await rowsOf({}, PIXEL), [undefined], 'with everyone over Tailscale it says nothing');
  assert.deepEqual(await rowsOf({ away: undefined }, PIXEL), [', over Tailscale'], 'once Tailscale is stopped it says so again');
  assert.deepEqual(await rowsOf({}, PIXEL, home), [', over Tailscale', ', at home']);
  assert.deepEqual(await rowsOf({ hasName: true }, PIXEL, home), [', over Tailscale', ', by address']);
  assert.deepEqual(await rowsOf({}, PIXEL, home, { ...home, ref: 'a'.repeat(16), way: 'name' }), [', over Tailscale', ', by address', ', by name']);
});

test('GRIM-505: what Tailscale keeps, and who goes past the warning again, is said once the name was accepted, and not before', async () => {
  for (const [state, isTaken] of [['ask', false], ['up', true]] as const) {
    const { pop } = await openAway({ ...AT_HOME, oneNetwork: true, away: awayIn(state) }, () => ({ ...AT_HOME, renewed: true, away: awayIn(state) }));
    await pressIn(pop, 'About this room');
    assert.equal(/comes back by itself/.test(pop.textContent), isTaken, state);
    await pressIn(pop, 'Renew certificate');
    assert.match(pop.textContent, isTaken ? /Each phone that joined at home goes past the warning once more/ : /Each phone goes past the warning once more/);
    await pressIn(pop, 'Erase phones, names and certificate');
    assert.equal(/the name stays public/.test(pop.textContent), isTaken, state);
  }
  const signedOut = await openAway({ ...AT_HOME, oneNetwork: true, away: awayIn('signedOut') });
  await pressIn(signedOut.pop, 'About this room');
  assert.match(signedOut.pop.textContent, /If you said yes to the Tailscale link, it comes back by itself\./, 'the answer does not say whether a yes is kept');
  const stopped = await openAway({ ...AT_HOME, oneNetwork: true, joined: [PIXEL] });
  await pressIn(stopped.pop, 'About this room');
  assert.match(stopped.pop.textContent, /Phones that joined over Tailscale stay paired/);
  assert.doesNotMatch(stopped.pop.textContent, /comes back by itself/, 'a Stop ends the choice');
});

test('GRIM-505: a consent link that is not Tailscale\'s own is not drawn', async () => {
  for (const enable of ['https://example.com/f/serve', 'https://login.tailscale.com.example.net/f', 'http://login.tailscale.com/f', 'https://example.com/?https://login.tailscale.com/', 'javascript:alert(1)']) {
    const { pop } = await openAway({ ...AT_HOME, away: { state: 'enable', enable } });
    assert.ok(!pop.all().some((node: any) => node.tag === 'a'), enable);
  }
});

/** The popup in an app's frame, open: its answers hold no `controls`. */
async function openAwayInFrame(more: object) {
  const opened = await started({ app: APPS[0], hasIntervals: true });
  const { controls, ...frame } = AT_HOME;
  opened.server.view = { ...opened.server.view, multiplayer: true };
  opened.server.multi = { ...frame, ...more };
  opened.find('Remote').onclick({ detail: 1 });
  await settle();
  return { ...opened, pop: popOf(opened.page) };
}

test('GRIM-505: in an app\'s frame the steps are left to the browser, and nothing is asked of Tailscale', async () => {
  const first = await openAwayInFrame({});
  await pressIn(first.pop, 'Use away from home: set it up in your browser');
  assert.equal(first.callsOf('voice_popout').length, 1);
  for (const state of ['ask', 'enable', 'rights']) {
    const { pop, callsOf, passed } = await openAwayInFrame({ away: { state } });
    assert.match(pop.textContent, /There is one more step\./);
    assert.ok(!['Use this name', "Open Tailscale's page", 'Stop using Tailscale'].some(step => buttonsOf(pop).includes(step)), String(buttonsOf(pop)));
    const before = callsOf('voice_multiplayer').length;
    await passed(5000);
    assert.ok(callsOf('voice_multiplayer').length > before, 'it looks');
    assert.ok(callsOf('voice_multiplayer').every(({ away }: any) => away === undefined));
    await pressIn(pop, 'Set it up in your browser');
    assert.equal(callsOf('voice_popout').length, 1);
  }
});

// Holds brigade-panel C200.
test('GRIM-858: while the Tailscale link is open its Stop and what its certificate means are under About this room, with what a stop does to a phone that came that way', async () => {
  const { pop } = await openAway({ ...AT_HOME, away: awayIn('up') });
  assert.ok(!buttonsOf(pop).includes('Stop using Tailscale'));
  assert.doesNotMatch(pop.textContent, /certificate warning/);
  await pressIn(pop, 'About this room');
  assert.ok(buttonsOf(pop).includes('Stop using Tailscale'));
  assert.match(pop.textContent, /The Tailscale link never shows a certificate warning\. If one comes, close it and turn on Tailscale\./);
  assert.doesNotMatch(pop.textContent, /stopping disconnects it/);
  const { page, submit } = await openOnPhone('#join=ABCD-EFGH', listening(), { voice_multiplayer: { data: { ...AT_HOME, away: awayIn('up'), joined: [{ ...PIXEL, isYours: true }] } } });
  await submit();
  page.getElementById('multiplayer-button').onclick({});
  await settle();
  await pressIn(popOf(page), 'About this room');
  assert.match(popOf(page).textContent, /This phone came over Tailscale, so stopping disconnects it\.Stop using Tailscale/);
});

test('GRIM-505: a phone can start the way over Tailscale, also while the link at home is closed', async () => {
  const { page, sent, submit } = await openOnPhone('#join=ABCD-EFGH', listening(), { voice_multiplayer: { data: { isOn: true, controls: true, why: 'public', joined: [] } } });
  await submit();
  page.getElementById('multiplayer-button').onclick({});
  await settle();
  const pop = popOf(page);
  await pressIn(pop, 'Share this room');
  await pressIn(pop, 'Use away from home');
  assert.deepEqual(sent.filter(one => one.body?.tool === 'voice_multiplayer').at(-1).body.inputs, { away: 'look' });
});

// --- the wait for the switch (GRIM-856) ---

// Holds incantation C193.
test('GRIM-856: from the press until the answer the switch shows and says that it works, takes no second press, and then says how it ended', async () => {
  const { pop, app, passed } = await openAway({ isOn: false, joined: [] });
  const waits: { inputs: any; answer: PromiseWithResolvers<object> }[] = [];
  app.tools.voice_multiplayer = (inputs: any) => {
    const answer = Promise.withResolvers<object>();
    waits.push({ inputs, answer });
    return answer.promise;
  };
  const isWaiting = () => [switchIn(pop).getAttribute('aria-busy'), switchIn(pop).all().some((node: any) => node.getAttribute('class') === 'spinner'), switchIn(pop).getAttribute('aria-disabled')];
  const ends = async (answer: object) => {
    waits.at(-1)!.answer.resolve(answer);
    await settle();
    assert.deepEqual(isWaiting(), [null, false, null]);
  };
  await pressIn(pop, 'switch');
  assert.deepEqual(isWaiting(), ['true', true, 'true']);
  assert.equal(heardIn(pop), 'Turning on');
  assert.equal(switchIn(pop).getAttribute('aria-checked'), 'false', 'not on yet');
  await pressIn(pop, 'switch');
  await passed(5000);
  assert.deepEqual(waits.map(({ inputs }) => inputs), [{ isOn: true }], 'no second press and no look meanwhile');
  await ends({ data: AT_HOME });
  assert.equal(heardIn(pop), 'It is on.');
  assert.equal(switchIn(pop).getAttribute('aria-checked'), 'true');
  await pressIn(pop, 'switch');
  assert.equal(heardIn(pop), 'Turning off');
  assert.deepEqual(isWaiting(), ['true', true, 'true']);
  await ends({ data: { isOn: false, joined: [] } });
  assert.equal(heardIn(pop), 'It is off.');
  await pressIn(pop, 'switch');
  await ends({ data: { isOn: true, why: 'unread', joined: [] } });
  assert.match(heardIn(pop), /^Nobody can join yet\./, 'on, and still nobody can join');
  await pressIn(pop, 'switch');
  await ends({ refused: 'Another program holds the room.' });
  assert.equal(pop.all().find((node: any) => node.getAttribute('role') === 'alert').textContent, 'Another program holds the room.');
});

test('S4.1: the app\'s page has no multiplayer at all while the voice server hosts no room', async () => {
  assert.doesNotMatch(scriptOf(voicePage(false, DEPS)), /function createMultiplayer|voice_multiplayer/);
  const { find } = await openPage(on(), { script: scriptOf(voicePage(false, DEPS)) });
  assert.equal(find('Remote'), undefined);
});

// --- the app's page of Codex and Antigravity (docs/spec/incantation/03-modules.md) ---

test('the app\'s page is assembled with the QR, the popup and their style, and without the page\'s mic', () => {
  const html = voicePage(true, DEPS);
  assert.match(scriptOf(html), /function createMultiplayer/);
  assert.match(scriptOf(html), /function qrModules/);
  assert.match(html.split('<style>')[1], /\.joined h3/, 'multiplayer.css, which page.css does not hold');
  assert.doesNotMatch(html, /function createPageMic|function micAndSpeaker|voice_sound|getUserMedia/, 'no frame asks for the mic (S3)');
});

for (const app of APPS) {
  test(`in ${app} an icon button right after the mic and the voice, with no line of explanation, asks the voice server for the page in the browser`, async () => {
    const { server, seen, find, callsOf } = await started({ app });
    assert.ok(!seen().includes(FRAME_MIC), seen());
    assert.match(seen(), /Mute the voiceOpen in your browserRemote/, 'mic, voice, then the pop-out (GRIM-342)');
    assert.equal(callsOf('voice_sound').length, 0);
    find('Open in your browser').onclick({ detail: 1 });
    await settle();
    assert.equal(server.poppedOut, 1);
    assert.deepEqual(callsOf('voice_popout').at(-1), { tool: 'voice_popout', key: KEY }, 'no input of its own: the link goes to the opener alone');
    assert.ok(seen().includes('Opening this page in your browser.'));
  });

  test(`in ${app} the popup shows the QR code and the link that joins, to select with no Copy, and sends the owner to the browser to renew and erase`, async () => {
    const { server, page, find, callsOf, passed } = await started({ app });
    await passed(5000);
    assert.equal(callsOf('voice_multiplayer').length, 0, 'C6: a closed popup in a frame asks nothing through the app');
    assert.doesNotMatch(find('Remote').getAttribute('class'), /\blive\b/);
    server.view = { ...server.view, multiplayer: true };
    await passed(600);
    assert.match(find('Remote').getAttribute('class'), /\blive\b/, 'C6: lit from the page\'s own view');
    assert.equal(callsOf('voice_multiplayer').length, 0);
    server.multi = { isOn: true, link: 'https://192.168.1.23:47613/', code: 'ABCD-EFGH', joined: [] };
    find('Remote').onclick({ detail: 1 });
    await settle();
    const pop = popOf(page);
    assert.equal(pop.isOpen, true);
    assert.equal(pop.all().find((node: any) => node.getAttribute('aria-label') === 'The link that joins').value, 'https://192.168.1.23:47613/voice#join=ABCD-EFGH');
    assert.match(pop.textContent, /Or type the code: ABCD-EFGH/);
    const qr = new Function(`${qrLibrary(DEPS)}; return { qrModules, qrPath };`)();
    assert.equal(pop.all().find((node: any) => node.tag === 'svg').kids[0].getAttribute('d'), qr.qrPath(qr.qrModules('https://192.168.1.23:47613/voice#join=ABCD-EFGH')));
    assert.ok(!pop.all().some((node: any) => node.tag === 'button' && node.textContent === 'Copy'), 'no Copy: the frame\'s clipboard is refused (P3)');
    await pressIn(pop, 'About this room');
    await pressIn(pop, 'Renew or erase in your browser');
    assert.equal(callsOf('voice_popout').length, 1);
    server.multi = { isOn: true, why: 'expired', joined: [] };
    pop.hidePopover();
    find('Remote').onclick({ detail: 1 });
    await settle();
    await pressIn(pop, 'Renew in your browser');
    assert.equal(callsOf('voice_popout').length, 2, 'the way stands beside the reason');
  });
}

// --- the phone's Join (docs/spec/incantation/03-modules.md) ---

/** The phone's page, not joined: `hash` is what its address holds after '#'. */
async function openOnPhone(hash: string, view: object = { state: 'ready' }, answers: Record<string, any> = {}, forgotten: string | undefined = undefined) {
  const sent: any[] = [];
  // `forgotten` is a key the phone still holds and the computer no longer takes.
  const kept = new Map<string, any>(forgotten ? [['key', forgotten]] : []);
  const address = { hash, pathname: '/voice', search: '', host: '192.168.1.23:47613', origin: 'https://192.168.1.23:47613' };
  const around = (window: any) => Object.assign(window, {
    localStorage: { getItem: (name: string) => kept.get(name) ?? null, setItem: (name: string, value: unknown) => kept.set(name, value), removeItem: (name: string) => kept.delete(name) },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: address,
    history: { replaceState: (_: unknown, __: unknown, path: string) => { address.hash = ''; sent.push({ replaced: path }); } },
    AbortSignal: { timeout: () => undefined },
    // Join takes the mic at once (S8.1); these tests have no mic, so that stops at the mic.
    AudioContext: class { async close() {} },
    fetch: async (path: string, { body }: { body: string }) => {
      sent.push({ path, body: JSON.parse(body) });
      const given = path === '/join' ? answers.join ?? { key: 'k'.repeat(22), person: 'Maya', phone: 'Pixel', isGuest: false } : answers[JSON.parse(body).tool] ?? { data: view };
      const status = forgotten && path === '/call' && kept.get('key') === forgotten ? 401 : 200;
      return { status, ok: status === 200, json: async () => given };
    },
  });
  const opened = await openDocument({ script: scriptOf(phoneVoicePage(DEPS).html), roots: ['page', 'live', 'creature'], data: { 'page-key': '' }, tools: {}, around, hasForms: true });
  const form = opened.page.body.all().find((node: any) => node.tag === 'form');
  const field = (id: string) => opened.page.getElementById(id);
  const submit = async () => {
    for (const act of form.listeners.get('submit')) await act({ preventDefault() {} });
    await settle();
  };
  return { ...opened, sent, address, form, field, submit };
}

// Holds incantation C98.
test('S6.1: the code in the QR code\'s link joins with no typing, and leaves the address at once', async () => {
  const { sent, address, form, field, submit } = await openOnPhone('#join=ABCD-EFGH');
  assert.equal(address.hash, '', 'taken off the address before anything is sent');
  assert.deepEqual(sent[0], { replaced: '/voice' });
  assert.notEqual(field('join-code').parent.getAttribute('hidden'), null, 'no box for a code the link gave');
  field('join-person').value = 'Maya';
  field('join-phone').value = 'Pixel';
  await submit();
  assert.deepEqual(sent.find(one => one.path === '/join').body, { person: 'Maya', phone: 'Pixel', code: 'ABCD-EFGH' });
  assert.equal(form.parent, undefined, 'joined: the form is gone');
});

// Holds incantation C98.
test('GRIM-724: a link joins with one press and no names, also on a phone that the computer forgot', async () => {
  const { sent, submit } = await openOnPhone('#join=ABCD-EFGH');
  await submit();
  assert.deepEqual(sent.find(one => one.path === '/join').body, { person: '', phone: '', code: 'ABCD-EFGH' });
  const back = await openOnPhone('#join=ABCD-EFGH', { state: 'ready' }, {}, 'o'.repeat(22));
  await settle();
  const form = back.page.body.all().find((node: any) => node.tag === 'form');
  for (const act of form.listeners.get('submit')) await act({ preventDefault() {} });
  await settle();
  assert.equal(back.sent.find(one => one.path === '/join').body.code, 'ABCD-EFGH');
});

test('GRIM-724: the voice page\'s code field shows only once the link\'s code is refused, and then the typed code goes', async () => {
  const { page, sent, field, submit } = await openOnPhone('#join=ABCD-EFGH', { state: 'ready' }, { join: { refused: 'That is not the code.' } });
  const isShown = () => field('join-code').parent.getAttribute('hidden') === null;
  assert.equal(isShown(), false);
  await submit();
  await settle();
  assert.match(page.body.textContent, /That is not the code\./);
  assert.equal(isShown(), true);
  field('join-code').value = 'JKLM-NPQR';
  await submit();
  assert.deepEqual(sent.filter(one => one.path === '/join').map(one => one.body.code), ['ABCD-EFGH', 'JKLM-NPQR']);
});

test('a joined phone shows who hosts the session in its settings, from its view', async () => {
  const { page, field, submit, press } = await openOnPhone('#join=ABCD-EFGH', { state: 'ready', host: 'Ali' });
  field('join-person').value = 'Maya';
  await submit();
  await settle();
  await press('Wisp settings');
  assert.match(page.getElementById('phone-settings').textContent, /Hosted by Ali/);
});

// Holds incantation C113.
test('GRIM-724: a phone\'s page has the computer\'s popup: the QR code and the link, Remove, off, renew and erase, and says what each does to this phone', async () => {
  const asked: any[] = [];
  const room = { isOn: true, controls: true, link: 'https://192.168.1.23:47613/', code: 'WXYZ-2345', joined: [{ person: 'Maya', phone: 'Pixel', ref: '0123456789abcdef' }] };
  const answers: Record<string, any> = { get voice_multiplayer() { return { data: room }; } };
  const { page, sent, submit } = await openOnPhone('#join=ABCD-EFGH', listening(), answers);
  await submit();
  const button = page.getElementById('multiplayer-button');
  button.onclick({});
  await settle();
  const pop = popOf(page);
  assert.match(pop.textContent, /Turning it off disconnects this phone too\.Joined1MayaPixelRemoveAnyone with the link can join.*Share this room.*About this room/);
  assert.doesNotMatch(pop.textContent, /WXYZ-2345|Renew certificate/);
  const described = () => pop.all().find((node: any) => node.getAttribute('role') === 'switch').getAttribute('aria-describedby');
  assert.equal(described(), 'multiplayer-caution multiplayer-off');
  await pressIn(pop, 'Share this room');
  await pressIn(pop, 'About this room');
  const qr = new Function(`${qrLibrary(DEPS)}; return { qrModules, qrPath };`)();
  assert.equal(pop.all().find((node: any) => node.tag === 'svg' && node.kids[0].getAttribute('fill') === '#000').kids[0].getAttribute('d'), qr.qrPath(qr.qrModules('https://192.168.1.23:47613/voice#join=WXYZ-2345')));
  assert.match(pop.textContent, /Renewing cuts this page off/);
  assert.match(pop.textContent, /Group rooms/);
  await pressIn(pop, 'Renew certificate');
  assert.match(pop.textContent, /The computer is renewing it\. Load this page again/);
  await pressIn(pop, 'Erase phones, names and certificate');
  assert.match(pop.textContent, /each phone joins again, this one too\./);
  Object.assign(room, { isOn: false, link: undefined, code: undefined, joined: [] });
  await pressIn(pop, 'switch');
  assert.match(pop.textContent, /The room is off\. Turn it on at the computer or over Claude's Remote Control\./);
  assert.equal(described(), null);
  await pressIn(pop, 'switch');
  asked.push(...sent.filter(one => one.body?.tool === 'voice_multiplayer').map(one => one.body.inputs).filter(inputs => Object.keys(inputs).length > 0));
  assert.deepEqual(asked, [{ renew: true }, { isOn: false }], 'a room that is off is out of this phone\'s reach');
});

// Holds incantation C165.
test('GRIM-833: on a phone its own row alone says that removing it means joining again, and Remove still removes it at one press', async () => {
  const rows = [{ person: 'Maya', phone: 'Pixel', ref: '0123456789abcdef', isYours: true }, { person: 'Ali', phone: 'iPhone', ref: 'fedcba9876543210' }];
  const { page, sent, submit } = await openOnPhone('#join=ABCD-EFGH', listening(), { voice_multiplayer: { data: { isOn: true, controls: true, joined: rows } } });
  await submit();
  page.getElementById('multiplayer-button').onclick({});
  await settle();
  const pop = popOf(page);
  const warns = /This is your phone\. If you remove it, you have to join again with the new link\./;
  const [mine, other] = pop.all().filter((node: any) => node.tag === 'li');
  assert.match(mine.textContent, warns);
  assert.doesNotMatch(other.textContent, warns);
  const remove = (row: any) => row.all().find((node: any) => node.tag === 'button');
  assert.equal(page.getElementById(remove(mine).getAttribute('aria-describedby')).textContent.match(warns)?.length, 1);
  assert.equal(remove(other).getAttribute('aria-describedby'), null);
  remove(mine).onclick({});
  await settle();
  assert.deepEqual(sent.filter(one => one.body?.tool === 'voice_multiplayer').at(-1).body.inputs, { remove: '0123456789abcdef' });
});

test('S6.1: with no code in the address the phone asks for it, and sends what was typed', async () => {
  const { sent, field, submit, form } = await openOnPhone('');
  assert.equal(field('join-code').parent.getAttribute('hidden'), null);
  assert.match(form.textContent, /The code on the computer/);
  field('join-code').value = ' abcd-efgh ';
  await submit();
  assert.equal(sent.find(one => one.path === '/join').body.code, 'abcd-efgh');
});

// --- the phone's mic and speaker (docs/spec/incantation/03-modules.md; claims 6 and 7) ---

/** The computer, as the phone's page reaches it. */
type FakeRoom = {
  mark: string; isDown: boolean; isUnjoined: boolean; knows?: string; isOff?: boolean; holds?: boolean; fails: string[]; hangs: string[]; open: number; most: number;
  held: ((value?: unknown) => void)[]; failsOnce?: string;
};
/** What the page did with the made-up mic, and with the sound it plays. */
type FakeMic = { allowed: boolean; allowing?: Promise<unknown>; asked: any[]; stopped: number; log: string[]; heard?: any; open: Set<unknown>; answer?: Promise<unknown> };
type FakeAudio = {
  contexts: any[]; modules: string[]; sources: any[]; gains: any[]; closed: number; resumed: number; resumes: boolean | 'reject' | Promise<unknown>; skew: number; worklet?: any;
};
type MicOptions = { guest?: boolean; answers?: Record<string, any>; joined?: boolean; isUnjoined?: boolean; applied?: (asked: any) => unknown; around?: (window: any) => void; had?: string; hadAgo?: number; allowed?: boolean; suspended?: boolean; hidden?: boolean };

/**
 * The phone's page, joined, with a made-up mic, audio graph and socket around it: no sound is made or
 * heard. `guest` joins it as a guest; `answers` gives the call's answer for a tool; `joined: false` opens it at Join.
 * `had` is the room's mark of the mic this tab had open before a reload, `hadAgo` ms ago, and `allowed` whether the browser opens the mic without asking.
 * `suspended` is a browser that runs no sound without a press, and `hidden` opens the page behind another.
 * `isUnjoined` opens it with a key the computer refuses. `applied` gives the echo canceller the browser says it applied, for what it was asked.
 */
/** Voice is on, as a phone that holds no mic sees it. The page writes in the answer it gets, so each look has a new one. */
const voiceOn = (): any => ({ state: 'on', mic: { word: 'listening', voice: 'on', digits: '0'.repeat(24) }, heard: '', said: [], missed: [], notices: [] });

async function openWithMic({ guest = false, answers = {}, joined = true, isUnjoined = false, applied = asked => asked, around: more = () => {}, had, allowed = false, suspended = false, hidden = false, hadAgo = 0 }: MicOptions = {}) {
  const sent: any[] = [];
  // The computer: its room's mark, whether it can be reached, whether it knows this phone, and calls it holds back.
  const server: FakeRoom = { mark: 'room.voice', isDown: false, isUnjoined, holds: undefined, fails: [], hangs: [], open: 0, most: 0, held: [] };
  // The wake locks asked for, and the page's `online` listeners.
  const locks: any[] = [];
  const online: any[] = [];
  // Its `storage` listeners, and how often it loaded itself again.
  const stored: any[] = [];
  const loads = { again: 0 };
  const kept = new Map<string, any>([...(joined ? [['key', 'k'.repeat(22)] as const] : []), ...(guest ? [['guest', 'yes'] as const] : [])]);
  // `log` holds each ask and each stop in order, and `heard` the stream the page last listened to.
  // `open` holds each mic still open, and an ask is answered once `answer` is in.
  const mic: FakeMic = { asked: [], stopped: 0, log: [], heard: undefined, open: new Set(), answer: undefined, allowed };
  // The time at which the stand-in page's clock starts.
  const tab = new Map<string, any>(had === undefined ? [] : [['mic', `${Date.parse('2026-12-03T14:20:00Z') - hadAgo} ${had}`]]);
  const audio: FakeAudio = { contexts: [], modules: [], sources: [], gains: [], closed: 0, resumed: 0, resumes: !suspended, skew: 0 };
  const sockets: any[] = [];
  class FakeSocket {
    static OPEN = 1;
    declare sent: unknown[];
    declare closed: boolean;
    declare readyState: number;
    declare onopen?: () => void;
    constructor(url: string, protocols: string[]) {
      Object.assign(this, { url, protocols, readyState: 1, sent: [], closed: false });
      sockets.push(this);
      setImmediate(() => this.onopen?.());
    }
    send(data: unknown) { this.sent.push(data); }
    close() { this.closed = true; this.readyState = 3; }
  }
  class FakeContext {
    declare destination: object;
    declare audioWorklet: object;
    declare state: string;
    declare onstatechange?: (event: object) => void;
    declare onerror?: (event: object) => void;
    constructor() {
      audio.contexts.push(this);
      this.destination = { node: 'speaker' };
      this.audioWorklet = { addModule: async (path: string) => audio.modules.push(path) };
      this.state = suspended ? 'suspended' : 'running';
    }
    /** Runs again when `audio.resumes` is true, as a context that only paused does; with `false` it stays as it is, and with `'reject'` it throws, as Android may on a lost device. */
    async resume() {
      audio.resumed++;
      if (audio.resumes === 'reject') throw new Error('the device is gone');
      if (await audio.resumes) {
        this.state = 'running';
        this.onstatechange?.({});
      }
    }
    /** As the browser does when the audio device fails under it (GRIM-327): the error, then the state; a pause alone with `isError` false. */
    fail(state = 'suspended', isError = true) {
      this.state = state;
      if (isError) this.onerror?.({});
      this.onstatechange?.({});
    }
    /** A gain node, as a line plays through (GRIM-429 S6.1): its ramps kept to read. */
    createGain() {
      const ramps: any[] = [];
      const node = { context: this, ramps, connect: (next: unknown) => next, gain: { value: 1, cancelScheduledValues: (at: number) => ramps.push(['cancel', at]), setValueAtTime: (value: unknown, at: number) => ramps.push(['set', value, at]), linearRampToValueAtTime: (value: unknown, at: number) => ramps.push(['ramp', value, at]) } };
      audio.gains.push(node);
      return node;
    }
    createMediaStreamSource(stream: unknown) { mic.heard = stream; return { connect: (next: unknown) => next }; }
    currentTime = 0;
    /** A buffer for a voice frame (S8.7.2): its samples and rate kept to read. */
    createBuffer(_: unknown, length: number, rate: number) {
      const channel = new Float32Array(length);
      return { voice: true, rate, channel, getChannelData: () => channel };
    }
    createBufferSource() {
      const source: any = { connect: (next: unknown) => next, start(at: number) { source.started = true; source.at = at; }, stop() { source.stopped = true; source.onended?.(); } };
      audio.sources.push(source);
      return source;
    }
    async decodeAudioData(data: ArrayBuffer|ArrayBufferView<ArrayBufferLike>|undefined) {
      if (new TextDecoder().decode(data) === 'bad') throw new Error('not a WAV');
      return { decoded: data!.byteLength };
    }
    async close() { audio.closed++; this.state = 'closed'; this.onstatechange?.({}); }
  }
  class FakeWorklet {
    declare name: string;
    declare port: object;
    declare options?: object;
    constructor(_: unknown, name: string, options?: object) {
      this.name = name;
      this.port = {};
      this.options = options;
      audio.worklet = this;
    }
    connect(next: unknown) { return next; }
  }
  // The page's clock is the test's, `audio.skew` ms ahead, for the 10 seconds between two mends of its sound (GRIM-327).
  const shifted = (Clock: DateConstructor) => class extends Clock {
    static now() { return Clock.now() + audio.skew; }
  };
  const listening = (window: any) => {
    const listen = window.addEventListener;
    return (name: string, act: any) => (name === 'online' ? online.push(act) : name === 'storage' ? stored.push(act) : listen(name, act));
  };
  const around = (window: any) => more(Object.assign(window, {
    addEventListener: listening(window),
    localStorage: { getItem: (name: string) => kept.get(name) ?? null, setItem: (name: string, value: unknown) => kept.set(name, value), removeItem: (name: string) => kept.delete(name) },
    sessionStorage: { getItem: (name: string) => tab.get(name) ?? null, setItem: (name: string, value: unknown) => tab.set(name, value), removeItem: (name: string) => tab.delete(name) },
    location: { hash: '', pathname: '/voice', search: '', host: '192.168.1.23:47613', reload: () => void loads.again++ },
    history: { replaceState() {} },
    AbortSignal: { timeout: () => undefined },
    navigator: { platform: 'Linux', permissions: { query: async () => { await mic.allowing; return { state: mic.allowed ? 'granted' : 'prompt' }; } }, wakeLock: { request: async (type: string) => { const lock = { type, released: false, release: async () => void (lock.released = true) }; locks.push(lock); return lock; } }, mediaDevices: { getUserMedia: async (constraints: any) => {
      const one = mic.asked.push(constraints);
      mic.log.push(`ask ${constraints.audio.echoCancellation}`);
      mic.open.add(one);
      await mic.answer;
      return { of: constraints.audio.echoCancellation, getTracks: () => [{ stop: () => (mic.log.push('stop'), mic.open.delete(one), mic.stopped++), getSettings: () => ({ echoCancellation: applied(constraints.audio.echoCancellation) }) }] };
    } } },
    AudioContext: FakeContext,
    AudioWorkletNode: FakeWorklet,
    Date: shifted(window.Date),
    WebSocket: FakeSocket,
    ArrayBuffer,
    DataView,
    TextDecoder,
    AbortController,
    fetch: async (path: string, { body, signal, headers }: { body: string; signal: AbortSignal; headers: Record<string, string> }) => {
      const asked = JSON.parse(body);
      sent.push({ path, body: asked });
      server.most = Math.max(server.most, ++server.open);
      try {
        if (server.holds) await new Promise(done => server.held.push(done));
        const what = asked.tool ?? path;
        // A call on a dead connection: it answers only when the page cuts it.
        if (server.hangs.includes(what)) await new Promise((_, failed) => signal.addEventListener('abort', () => failed(Object.assign(new Error('cut'), { name: 'AbortError' }))));
        if (server.isDown || server.fails.includes(what)) throw new TypeError('Failed to fetch');
        // Fails this once.
        if (server.failsOnce === what) {
          server.failsOnce = undefined;
          throw new TypeError('Failed to fetch');
        }
        if (server.isUnjoined || (server.knows && path !== '/join' && headers['X-Grimoire-Phone'] !== server.knows)) return { status: 401, ok: false, json: async () => ({}) };
        if (server.isOff) return { status: 403, ok: false, json: async () => ({}) };
        const given = path === '/join' ? answers.join ?? { key: 'k'.repeat(22), person: 'Maya', phone: 'Pixel', isGuest: false } : path === '/ticket' ? { ticket: 't'.repeat(43), mark: server.mark } : answers[asked.tool] ?? (asked.tool === 'phone_take' ? { data: { person: asked.inputs?.person ?? 'Guest 1', isGuest: !asked.inputs?.person && guest } } : { data: voiceOn() });
        return { status: 200, ok: true, json: async () => given };
      } finally {
        server.open--;
      }
    },
  }));
  const opened = await openDocument({ script: scriptOf(phoneVoicePage(DEPS).html), roots: ['page', 'live', 'creature'], data: { 'page-key': '' }, tools: {}, around, hasForms: true, isHidden: hidden });
  await settle();
  const button = (label: string) => opened.page.body.all().find((node: any) => node.tag === 'button' && node.textContent === label && !node.closest('[hidden]'));
  const click = async (label: string) => {
    await opened.press(label);
    for (let i = 0; i < 4; i++) await settle();
  };
  /** The button of this phone's mic, there while none is open. */
  const micButton = () => opened.page.body.all().find((node: any) => node.tag === 'button' && node.getAttribute('aria-label') === "Use this phone's mic");
  /** What the phone's popup says, or undefined while it is closed. */
  const popup = (): string | undefined => {
    const pop = opened.page.getElementById('phone-pop');
    return pop.matches(':popover-open') ? pop.textContent : undefined;
  };
  /** Opens Wisp settings and hands back this phone's part of them. */
  const settings = async () => {
    if (!opened.page.getElementById('wisp-settings').matches(':popover-open')) await opened.press('Wisp settings');
    return opened.page.getElementById('phone-settings');
  };
  const calls = (tool: string) => sent.filter(one => one.path === '/call' && one.body.tool === tool);
  const join = async () => {
    const form = opened.page.body.all().find((node: any) => node.tag === 'form');
    opened.page.getElementById('join-code').value = 'ABCD-EFGH';
    for (const act of form.listeners.get('submit')) await act({ preventDefault() {} });
    for (let i = 0; i < 6; i++) await settle();
  };
  /** Joins again from the choice of a name that the door shows. */
  const comeBack = async (person = '') => {
    const form = opened.page.body.all().find((node: any) => node.tag === 'form');
    opened.page.getElementById('join-person').value = person;
    for (const act of form.listeners.get('submit')) await act({ preventDefault() {} });
    for (let i = 0; i < 6; i++) await settle();
  };
  /** The newest socket closes with no word, as when the network goes. */
  const drop = async () => {
    const socket = sockets.at(-1);
    socket.readyState = 3;
    socket.onclose();
    await settle();
  };
  const backOnline = async () => {
    for (const act of online) act();
    for (let i = 0; i < 4; i++) await settle();
  };
  /** Another tab of this phone joined, and keeps `key`. */
  const joinElsewhere = async (key: string) => {
    server.knows = key;
    kept.set('key', key);
    for (const act of stored) act({ key: 'key' });
    await settle();
  };
  /** The mark of the room in which the page keeps that its mic is open. */
  const keptMic = () => tab.get('mic')?.split(' ')[1];
  const tickets = () => sent.filter(one => one.path === '/ticket').length;
  /** A frame from the phone's mic, as the worklet posts one. */
  const frame = () => audio.worklet.port.onmessage({ data: new ArrayBuffer(4) });
  return { ...opened, sent, kept, keptMic, mic, audio, sockets, button, click, micButton, settings, popup, calls, join, comeBack, server, locks, drop, backOnline, joinElsewhere, loads, tickets, frame };
}

/** The worklet of /worklet.js, run at `rate` with the frames it posts kept. */
function worklet(rate: number, processorOptions?: object) {
  const posted: any[] = [];
  const scope: any = { sampleRate: rate };
  scope.AudioWorkletProcessor = class { declare port: object; constructor() { this.port = { postMessage: (data: ArrayBuffer | string) => posted.push(typeof data === 'string' ? data : new Int16Array(data)) }; } };
  scope.registerProcessor = (name: string, made: any) => Object.assign(scope, { name, made });
  runInNewContext(phoneVoicePage(DEPS).worklet, scope);
  return { processor: new scope.made({ processorOptions }), posted, name: scope.name };
}

test('S8.1: the worklet turns the phone\'s mic into 16 kHz 16-bit samples in frames of 100 ms, averaging each span', () => {
  const { processor, posted, name } = worklet(48_000);
  assert.equal(name, 'grimoire-mic');
  // 100 ms at 48 kHz, in the 128-sample blocks a browser gives: a level of a half, then a ramp of three.
  const input = new Float32Array(4800).fill(0.5);
  input.set([0.1, 0.2, 0.3], 0);
  for (let at = 0; at < input.length; at += 128) processor.process([[input.subarray(at, at + 128)]]);
  assert.equal(posted.length, 1, 'one frame of 1600 samples');
  assert.equal(posted[0].length, 1600);
  assert.equal(posted[0][0], 6553, 'the first sample is the mean of the first three');
  assert.equal(posted[0][1], 16383);
  // A rate that is not a whole multiple still gives 16 000 samples a second: 4500 samples at 44.1 kHz are one frame and a little.
  const odd = worklet(44_100);
  odd.processor.process([[new Float32Array(4500).fill(-1)]]);
  assert.equal(odd.posted.length, 1);
  assert.equal(odd.posted[0][5], -0x8000, 'full scale down is the lowest sample');
  assert.equal(processor.process([[]]), true, 'no input keeps it running');
});

/** A line as the computer sends it down: the line number in 4 bytes, then the WAV. */
/** A line down the socket: kind 1, its 4-byte number, then its WAV (docs/spec/incantation/03-modules.md). */
const lineDown = (line: number, wav: string) => {
  const bytes = new Uint8Array(5 + wav.length);
  bytes[0] = 1;
  new DataView(bytes.buffer).setUint32(1, line);
  bytes.set(new TextEncoder().encode(wav), 5);
  return bytes.buffer;
};

test('S8.1, claim 6: the mic opens on the press of its button alone, with the echo canceller, and its frames go up the socket', async () => {
  const page = await openWithMic();
  assert.equal(page.mic.asked.length, 0, 'no mic before the press');
  await page.click("Use this phone's mic");
  assert.equal(page.mic.asked.length, 1);
  assert.deepEqual({ ...page.mic.asked[0].audio }, { echoCancellation: 'all', noiseSuppression: true, autoGainControl: true, channelCount: 1 });
  assert.deepEqual(page.audio.modules, ['/worklet.js']);
  assert.equal(page.audio.worklet.name, 'grimoire-mic');
  const [socket] = page.sockets;
  assert.equal(socket.url, 'wss://192.168.1.23:47613/socket');
  assert.deepEqual([...socket.protocols], ['t'.repeat(43)], 'the ticket goes as the protocol, not in the address');
  assert.equal(page.calls('phone_take').length, 1);
  assert.equal(page.micButton(), undefined, 'the phone holds the mic, so its press is gone');
  assert.match(page.seen(), /The mic is open/, 'and it says so');
  const frame = new Int16Array([1200, -1200]).buffer;
  page.audio.worklet.port.onmessage({ data: frame });
  assert.equal(socket.sent.at(-1), frame);
});

test('S8.1, claim 6: Join takes the mic at once, in the sound its own press made', async () => {
  const page = await openWithMic({ joined: false });
  assert.equal(page.mic.asked.length, 0, 'no mic before Join');
  await page.join();
  assert.equal(page.sent.find(one => one.path === '/join').body.code, 'ABCD-EFGH');
  assert.equal(page.mic.asked.length, 1, 'the mic opened with no press of its button');
  assert.equal(page.audio.contexts.length, 1, 'the sound made in the press of Join is the one used');
  assert.equal(page.calls('phone_take').length, 1);
  assert.equal(page.micButton(), undefined, 'the phone holds the mic');
  assert.match(page.seen(), /The mic is open/, 'and it says so');
  const frame = new Int16Array([1200, -1200]).buffer;
  page.audio.worklet.port.onmessage({ data: frame });
  assert.equal(page.sockets[0].sent.at(-1), frame);
  // A refused Join closes the sound it made, and opens no mic.
  const refused = await openWithMic({ joined: false, answers: { join: { refused: 'That is not the code.' } } });
  await refused.join();
  assert.equal(refused.audio.closed, 1);
  assert.equal(refused.mic.asked.length, 0);
});

test('the mic is asked to cancel all the speakers play, and again for the usual canceller only where the browser says it applied none that covers the page', async () => {
  for (const [says, applied, wanted] of [
    ['all', (asked: any) => asked, ['ask all']],
    ['true, as a browser that knows only true and false', Boolean, ['ask all']],
    ['nothing', () => undefined, ['ask all']],
    ['false for a word it does not know', (asked: any) => asked === true, ['ask all', 'stop', 'ask true']],
    ['the far side of a call alone', (asked: any) => (asked === 'all' ? 'remote-only' : asked), ['ask all', 'stop', 'ask true']],
  ] satisfies [string, ((asked: any) => unknown) | BooleanConstructor, string[]][]) {
    const page = await openWithMic({ applied });
    await page.click("Use this phone's mic");
    assert.deepEqual(page.mic.log, wanted, `${says}: the first mic is let go before the second opens`);
    assert.equal(`ask ${page.mic.heard!.of}`, wanted.at(-1), `${says}: the page listens to the mic it opened last`);
    assert.equal(page.sockets.length, 1, says);
  }
});

// Holds incantation C37.
test('S8.3: the phone\'s mute is its own: it sends silence, and the computer is not asked', async () => {
  // The computer's own mute is the computer's: the phone shows its own.
  const on = { data: { state: 'on', mic: { word: 'muted', voice: 'on', digits: '0'.repeat(24) }, heard: '', said: [], missed: [], notices: [] } };
  const page = await openWithMic({ answers: { voice_view: on } });
  await page.click("Use this phone's mic");
  await page.passed(3000);
  assert.ok(page.find('Mute the mic'), 'the computer\'s mute is not shown as this phone\'s');
  await page.press('Mute the mic');
  assert.equal(page.calls('voice_mute').length, 0, 'no mute call reached the computer');
  page.audio.worklet.port.onmessage({ data: new Int16Array([1200, -1200]).buffer });
  assert.deepEqual([...new Int16Array(page.sockets[0].sent.at(-1))], [0, 0]);
  await page.press('Leave the room');
  for (let i = 0; i < 4; i++) await settle();
  await page.comeBack();
  page.audio.worklet.port.onmessage({ data: new Int16Array([1200, -1200]).buffer });
  assert.deepEqual([...new Int16Array(page.sockets[1].sent.at(-1))], [0, 0], 'and holds after letting go and taking the mic again');
  await page.press('Unmute the mic');
  await page.passed(3000);
  await page.press('Mute the mic');
  assert.equal(page.calls('voice_mute').length, 0, 'no mute call reached the computer');
  const socket = page.sockets.at(-1);
  page.audio.worklet.port.onmessage({ data: new Int16Array([1200, -1200]).buffer });
  assert.deepEqual([...new Int16Array(socket.sent.at(-1))], [0, 0], 'silence goes up while muted');
  await page.passed(3000);
  assert.ok(page.find('Unmute the mic'), 'the page shows this phone muted');
  await page.press('Unmute the mic');
  page.audio.worklet.port.onmessage({ data: new Int16Array([1200, -1200]).buffer });
  assert.deepEqual([...new Int16Array(socket.sent.at(-1))], [1200, -1200]);
  assert.equal(page.calls('voice_mute').length, 0);
});

// Holds incantation C168.
test('GRIM-846: a phone says how its own mic is, and never that it is open while the room does not hear it', async () => {
  const view = (word: string, phoneMic: { isMine: boolean }) => ({ state: 'on', mic: { word, voice: 'on', digits: '0'.repeat(24) }, phoneMic, heard: '', said: [], missed: [], notices: [] });
  const on = { data: view('muted', { isMine: false }) };
  const page = await openWithMic({ answers: { voice_view: on } });
  const told = async (word: string, phoneMic: { isMine: boolean }) => {
    on.data = view(word, phoneMic); // The page writes in the answer it gets, so each look has a new one.
    await page.passed(3000);
    return page.seen();
  };
  assert.match(await told('muted', { isMine: false }), /^ListeningThis phone's mic and sound are offUse this phone's mic/, 'none is open, with the computer muted');
  assert.match(await told('listening', { isMine: false }), /^ListeningThis phone's mic and sound are off/, 'nor with the computer\'s mic open');
  await page.click("Use this phone's mic");
  assert.match(await told('listening', { isMine: true }), /^ListeningThe mic is openMute the mic/);
  assert.match(await told('muted', { isMine: true }), /^ListeningThe mic is openMute the mic/, 'the computer\'s mute is not the phone\'s');
  await page.press('Mute the mic');
  for (const word of ['listening', 'hearing', 'thinking', 'working', 'speaking']) {
    assert.match(await told(word, { isMine: true }), new RegExp(`^${word[0]!.toUpperCase()}${word.slice(1)}The mic is mutedUnmute the mic`), 'the word goes on with the room (GRIM-878)');
    assert.equal(page.page.getElementById('creature').getAttribute('data-look'), word, 'and the creature too');
  }
  await page.press('Unmute the mic');
  assert.match(await told('listening', { isMine: true }), /^ListeningThe mic is openMute the mic/);
  await page.settings();
  const sound = () => page.page.getElementById('phone-sound').onclick({});
  sound();
  assert.match(page.seen(), /The mic is muted/, 'Sound off mutes the mic, and the line says so before the next look');
  sound();
  await told('listening', { isMine: true });
  page.server.isDown = true;
  await page.drop();
  assert.match(page.seen(), /This phone is reconnecting/);
  await page.passed(20_000);
  assert.match(page.seen(), /^No answerThis phone is reconnectingMute the mic/, 'and goes on saying so while nothing answers');
  await page.press('Mute the mic');
  assert.match(page.seen(), /^No answerThe mic is mutedUnmute the mic/, 'its mute works with no line');
});

// Holds incantation C168.
test('GRIM-846: a phone with no mic open says so while voice starts and while the computer gives no answer, and the button is still there to press', async () => {
  const on = { data: { state: 'starting', mic: null, heard: '', said: [], missed: [], notices: [] } as any };
  const page = await openWithMic({ answers: { voice_view: on } });
  await page.passed(3000);
  assert.match(page.seen(), /^StartingThis phone's mic is off/);
  on.data = { state: 'on', mic: { word: 'listening', voice: 'on', digits: '0'.repeat(24) }, heard: '', said: [], missed: [], notices: [] };
  await page.passed(3000);
  page.server.isDown = true;
  await page.passed(20_000);
  assert.match(page.seen(), /^No answerThis phone's mic is offUse this phone's mic/);
  assert.equal(page.find("Use this phone's mic").getAttribute('aria-disabled'), null);
});

test('GRIM-327, S8.3: a joined page\'s Mute the voice is its own speaker: it plays nothing there, lines or voices, and the computer is not asked', async () => {
  // The owner, testing as a guest: "It's supposed to mute the speaker, not you."
  const on = { data: { state: 'on', mic: { word: 'listening', voice: 'on', digits: '0'.repeat(24) }, heard: '', said: [], missed: [], notices: [] } };
  const page = await openWithMic({ answers: { voice_view: on } });
  await page.click("Use this phone's mic");
  const [socket] = page.sockets;
  socket.onmessage({ data: lineDown(6, 'RIFF') });
  await settle();
  const playing = page.audio.sources.at(-1);
  await page.passed(3000);
  await page.press('Mute the voice');
  await page.passed(3000);
  assert.equal(page.calls('voice_mute').length, 0, 'no mute call reached the computer, so the voice goes on for everyone else');
  assert.ok(playing!.stopped, 'the line playing stops');
  assert.ok(page.find('Unmute the voice'), 'the page shows this device\'s speaker muted, whatever the computer\'s voice is');
  const before = page.audio.sources.length;
  socket.onmessage({ data: lineDown(7, 'RIFF') });
  socket.onmessage({ data: voiceDown(0, [1, 2]) });
  await settle();
  assert.equal(page.audio.sources.length, before, 'no line and no voice plays');
  assert.equal(page.kept.get('sound'), 'off', 'it is the Sound switch, kept');
  await page.press('Unmute the voice');
  await page.passed(3000);
  assert.equal(page.calls('voice_mute').length, 0);
  assert.ok(page.find('Mute the voice'));
  socket.onmessage({ data: voiceDown(0, [1, 2]) });
  await settle();
  assert.equal(page.audio.sources.length, before + 1, 'unmuted, it plays again');
});

test('GRIM-327: on a joined page the creature sleeps when the speaker is muted, and stays awake when only the mic is', async () => {
  // The owner: "when I mute the speaker, I cannot hear you or anyone else, so I think it's valid to go into sleeping mode."
  const on = { data: { state: 'on', mic: { word: 'listening', voice: 'on', digits: '0'.repeat(24) }, heard: '', said: [], missed: [], notices: [] } };
  const page = await openWithMic({ answers: { voice_view: on } });
  await page.click("Use this phone's mic");
  const look = () => page.page.getElementById('creature').getAttribute('data-look');
  await page.passed(3000);
  assert.equal(look(), 'listening');
  await page.press('Mute the mic');
  await page.passed(3000);
  assert.ok(page.find('Unmute the mic'));
  assert.equal(look(), 'listening', 'the mic muted alone leaves it awake');
  await page.press('Mute the voice');
  await page.passed(3000);
  assert.equal(look(), 'muted', 'the speaker muted puts it to sleep');
  await page.press('Unmute the voice');
  await page.passed(3000);
  assert.equal(look(), 'listening', 'awake again, with its mic still muted');
});

test('GRIM-327: muting a joined page\'s speaker mutes its mic too, and unmuting it gives the mic back as it was', async () => {
  // The owner: "when we mute the speaker, we should automatically mute the mic too? Discord does that."
  const on = { data: { state: 'on', mic: { word: 'listening', voice: 'on', digits: '0'.repeat(24) }, heard: '', said: [], missed: [], notices: [] } };
  const page = await openWithMic({ answers: { voice_view: on } });
  await page.click("Use this phone's mic");
  const sent = () => {
    page.audio.worklet.port.onmessage({ data: new Int16Array([1200, -1200]).buffer });
    return [...new Int16Array(page.sockets.at(-1).sent.at(-1))];
  };
  const step = async (label: string) => {
    await page.press(label);
    await page.passed(3000);
  };
  await page.passed(3000);
  await step('Mute the voice');
  assert.deepEqual(sent(), [0, 0], 'the speaker muted sends silence');
  assert.ok(page.find('Unmute the mic'), 'and shows the mic muted');
  await step('Unmute the voice');
  assert.deepEqual(sent(), [1200, -1200], 'the speaker back on gives the mic back');
  assert.ok(page.find('Mute the mic'));
  // A mic the person muted first stays muted when the speaker comes back.
  await step('Mute the mic');
  await step('Mute the voice');
  await step('Unmute the voice');
  assert.deepEqual(sent(), [0, 0]);
  assert.ok(page.find('Unmute the mic'));
  assert.equal(page.kept.has('sound'), false, 'muting the mic alone leaves the speaker on');
  // Unmuting the mic while the speaker is muted turns both back on.
  await step('Mute the voice');
  await step('Unmute the mic');
  assert.deepEqual(sent(), [1200, -1200]);
  assert.equal(page.kept.has('sound'), false, 'the speaker is on again');
  assert.equal(page.calls('voice_mute').length, 0, 'none of it asked the computer');
});

test('GRIM-327: a context the device paused is resumed, and the mic goes on up the same socket', async () => {
  const page = await openWithMic();
  await page.click("Use this phone's mic");
  const [ctx] = page.audio.contexts;
  ctx.fail();
  for (let i = 0; i < 4; i++) await settle();
  assert.equal(page.audio.resumed, 1);
  assert.equal(page.audio.contexts.length, 1, 'no new sound');
  assert.equal(page.mic.asked.length, 1, 'no new mic');
  assert.equal(page.sockets.length, 1);
  page.audio.worklet.port.onmessage({ data: new Int16Array([1200, -1200]).buffer });
  assert.deepEqual([...new Int16Array(page.sockets[0].sent.at(-1))], [1200, -1200]);
});

// Holds incantation C120.
test('GRIM-327: a context the audio device dropped is made again with the mic, and the frames go on up the same socket', async () => {
  // Seen on a Pixel: "The AudioContext encountered an error from the audio device", the context suspended, and no frame went up.
  const page = await openWithMic();
  await page.click("Use this phone's mic");
  const [socket] = page.sockets;
  const [dropped] = page.audio.contexts;
  const first = page.audio.worklet;
  page.audio.resumes = 'reject';
  dropped.fail();
  for (let i = 0; i < 6; i++) await settle();
  assert.equal(page.audio.contexts.length, 2, 'a new sound');
  assert.equal(dropped.state, 'closed', 'the old one is let go');
  assert.equal(page.mic.stopped, 1, 'the old mic is let go');
  assert.equal(page.mic.asked.length, 2, 'and the mic opened again in the new sound');
  assert.notEqual(page.audio.worklet, first);
  assert.equal(page.sockets.length, 1, 'on the same socket, so the computer goes on hearing this phone under its take');
  assert.equal(page.calls('phone_take').length, 1);
  page.audio.worklet.port.onmessage({ data: new Int16Array([1200, -1200]).buffer });
  assert.deepEqual([...new Int16Array(socket.sent.at(-1))], [1200, -1200]);
  assert.match(page.seen(), /The mic is open/);
  // A drop more than 10 seconds later is mended again.
  page.audio.skew += 10_001;
  page.audio.contexts[1].fail();
  for (let i = 0; i < 6; i++) await settle();
  assert.equal(page.audio.contexts.length, 3, 'mended again after 10 seconds');
  assert.equal(page.mic.asked.length, 3);
  // A second drop soon after is not mended again: the page lets go and says to press again.
  page.audio.contexts[2].fail();
  for (let i = 0; i < 6; i++) await settle();
  assert.equal(page.audio.contexts.length, 3);
  assert.match(page.seen(), /Mic off: the sound stopped/);
  assert.equal(page.popup(), undefined, 'no popup comes by itself');
  assert.match((await page.settings()).textContent, /This phone's sound stopped\./);
  await page.click("Use this phone's mic");
  assert.match(page.seen(), /The mic is open/);
  assert.equal(page.popup(), undefined, 'nor at a press that works');
  assert.doesNotMatch((await page.settings()).textContent, /sound stopped/);
});

for (const waits of ['mic', 'sound']) {
  test(`GRIM-663: a phone dropped while its repair waits for its ${waits}, and pressed again, leaves no mic open once voice ends`, async () => {
    const page = await openWithMic();
    const rest = async () => { for (let i = 0; i < 8; i++) await settle(); };
    await page.click("Use this phone's mic");
    let allow!: (value?: unknown) => void;
    const held = new Promise(done => (allow = () => done(true)));
    page.audio.resumes = 'reject';
    if (waits === 'mic') page.mic.answer = held;
    page.audio.contexts[0].fail();
    // The old sound is given up at once, and the new one starts only when it is let.
    page.audio.resumes = waits === 'sound' ? held : true;
    await rest();
    assert.equal(page.mic.asked.length, 2, 'the repair asks for the mic');
    page.sockets[0].onmessage({ data: JSON.stringify({ dropped: true }) });
    await rest();
    if (waits === 'sound') assert.equal(page.mic.open.size, 0, 'the drop closes the mic of the repair');
    page.mic.answer = undefined;
    await page.click("Use this phone's mic");
    allow();
    await rest();
    assert.deepEqual([...page.mic.open], [3], 'only the mic of the press is open');
    page.sockets.at(-1).onmessage({ data: JSON.stringify({ ended: true }) });
    await rest();
    assert.equal(page.mic.open.size, 0);
  });
}

test('GRIM-327: a page that only listens gets a new sound when its own drops, with no mic', async () => {
  const page = await openWithMic();
  await page.click('Unmute the voice');
  const sockets = page.sockets.length;
  page.audio.resumes = false;
  // A pause the page did not make, with no error, is mended too.
  page.audio.contexts[0].fail('suspended', false);
  for (let i = 0; i < 6; i++) await settle();
  assert.equal(page.audio.contexts.length, 2);
  assert.equal(page.audio.contexts[0].state, 'closed', 'the old sound is let go');
  assert.equal(page.sockets.length, sockets, 'on the same socket');
  assert.equal(page.mic.asked.length, 0, 'no mic');
  page.sockets.at(-1).onmessage({ data: lineDown(7, 'RIFF') });
  await settle();
  assert.equal(page.audio.sources.length, 1, 'it plays in the new sound');
});

test('claim 6: a line from the computer plays on the phone and is reported played; a stopped one is not; a bad one is reported failed', async () => {
  const page = await openWithMic();
  await page.click("Use this phone's mic");
  const [socket] = page.sockets;
  socket.onmessage({ data: lineDown(7, 'RIFF') });
  await settle();
  const [first] = page.audio.sources;
  assert.equal(first.started, true);
  first.onended();
  assert.deepEqual(JSON.parse(socket.sent.at(-1)), { played: 7 });
  socket.onmessage({ data: lineDown(8, 'RIFF') });
  await settle();
  const count = socket.sent.length;
  socket.onmessage({ data: JSON.stringify({ stop: 8 }) });
  assert.equal(page.audio.sources[1].stopped, true);
  assert.equal(socket.sent.length, count, 'a line the computer stopped is not reported');
  socket.onmessage({ data: lineDown(9, 'bad') });
  await settle();
  assert.deepEqual(JSON.parse(socket.sent.at(-1)), { failed: 9 });
});

// Holds incantation C17.
test('GRIM-429 claim 15: a phone plays each line through its own gain, and a level from the computer ramps that line alone', async () => {
  const page = await openWithMic();
  await page.click("Use this phone's mic");
  const [socket] = page.sockets;
  const before = page.audio.gains.length;
  socket.onmessage({ data: lineDown(7, 'RIFF') });
  socket.onmessage({ data: lineDown(8, 'RIFF') });
  await settle();
  const [seven, eight] = page.audio.gains.slice(before);
  assert.ok(seven && eight, 'one gain for each line');
  socket.onmessage({ data: JSON.stringify({ level: 7, db: -12, ms: 50 }) });
  assert.deepEqual(seven.ramps, [['cancel', 0], ['set', 1, 0], ['ramp', 10 ** (-12 / 20), 0.05]], 'lowered 12 dB over 50 ms');
  assert.deepEqual(eight.ramps, [], 'the other line is untouched');
  socket.onmessage({ data: JSON.stringify({ level: 9, db: -12, ms: 50 }) });
  assert.equal(page.audio.sources[0].stopped, undefined, 'a level stops nothing');
  socket.onmessage({ data: JSON.stringify({ stop: 7 }) });
  assert.equal(page.audio.sources[0].stopped, true, 'and a stop still does');
});

test('S8.5, claim 7: voice ending at the PC closes the mic here, and no popup comes', async () => {
  const page = await openWithMic();
  await page.click("Use this phone's mic");
  page.sockets[0].onmessage({ data: JSON.stringify({ ended: true }) });
  assert.match(page.seen(), /This phone's mic and sound are off/);
  assert.equal(page.mic.stopped, 1, 'the phone\'s mic is closed');
  assert.equal(page.sockets[0].closed, true);
  assert.ok(page.micButton());
  assert.equal(page.popup(), undefined);
});

const voiceDown = (speaker: number, samples: number[]) => {
  const bytes = new Uint8Array(2 + samples.length * 2);
  bytes[0] = 2;
  bytes[1] = speaker;
  new Int16Array(bytes.buffer, 2).set(samples);
  return bytes.buffer;
};

test('docs/spec/incantation/03-modules.md, S8.7.4: a page that opened with no press plays nothing and shows its voice as off, and the press on it opens /listen and no mic, and then plays the lines', async () => {
  const on = { data: { state: 'on', mic: { word: 'listening', voice: 'on', digits: '0'.repeat(24) }, heard: '', said: [], missed: [], notices: [] } };
  const page = await openWithMic({ answers: { voice_view: on } });
  await page.passed(3000);
  assert.equal(page.audio.contexts.length, 0, 'no sound before a press');
  assert.equal(page.sockets.length, 0);
  await page.click('Unmute the voice');
  assert.equal(page.mic.asked.length, 0, 'it opens no mic');
  assert.equal(page.audio.contexts.length, 1, 'the sound is made in the press');
  const [socket] = page.sockets;
  assert.equal(socket.url, 'wss://192.168.1.23:47613/listen');
  assert.equal(page.calls('phone_take').length, 0);
  assert.match(page.seen(), /This phone's mic is off.*Mute the voice/, 'hearing now, so the speaker shows as on');
  assert.ok(page.micButton(), 'and the mic is a press away');
  socket.onmessage({ data: lineDown(7, 'RIFF') });
  await settle();
  assert.equal(page.audio.sources[0].started, true, 'a line plays');
  // Hearing is being in the room; the door leaves it, and the sound goes too (revision 16).
  await page.passed(3000);
  await page.press('Leave the room');
  for (let i = 0; i < 4; i++) await settle();
  assert.equal(socket.closed, true);
  assert.ok(page.button('Join'));
});

// Holds incantation C38.
test('docs/spec/incantation/03-modules.md, S8.7.2: each other speaker\'s voice plays here one frame after another, a speaker at a time, and a frame held over 200 ms is dropped', async () => {
  const page = await openWithMic();
  await page.click("Use this phone's mic");
  const [socket] = page.sockets;
  const ctx = page.audio.contexts[0];
  ctx.currentTime = 10;
  socket.onmessage({ data: voiceDown(0, [16384, -16384]) });
  socket.onmessage({ data: voiceDown(0, new Array(1600).fill(0)) });
  socket.onmessage({ data: voiceDown(1, [1, 2]) });
  const voices = page.audio.sources.filter(source => source.buffer?.voice);
  assert.equal(voices.length, 3);
  assert.deepEqual([...voices[0].buffer.channel], [0.5, -0.5], 'the samples, as 16-bit');
  assert.equal(voices[0].buffer.rate, 16000);
  assert.ok(voices[0].at > 10 && voices[0].at <= 10.2, 'held a little against jitter');
  assert.equal(voices[1].at, voices[0].at + 2 / 16000, 'the next frame of the same speaker follows on');
  assert.equal(voices[2].at, voices[0].at, 'another speaker plays beside it');
  // Speaker 0 is now 100 ms ahead; one more such frame stays under 200 ms, the next would not.
  socket.onmessage({ data: voiceDown(0, new Array(1600).fill(0)) });
  socket.onmessage({ data: voiceDown(0, new Array(1600).fill(0)) });
  assert.equal(page.audio.sources.filter(source => source.buffer?.voice).length, 4, 'a frame past 200 ms is dropped');
});

// Holds incantation C38.
test('docs/spec/incantation/03-modules.md, S8.7.5: with Sound off the phone plays nothing, lines or voices, keeps it, and asks nothing of the computer', async () => {
  const page = await openWithMic();
  await page.click("Use this phone's mic");
  const [socket] = page.sockets;
  const shown = await page.settings();
  const switchOf = () => page.page.getElementById('phone-sound');
  assert.equal(switchOf().getAttribute('aria-checked'), 'true', 'on by default');
  const brigade = shown.all().find((node: any) => node.tag === 'a');
  assert.deepEqual([brigade.textContent, brigade.getAttribute('href')], ['Open Brigade', '/brigade']);
  assert.match(shown.textContent, /sends it to its AI provider/);
  assert.match(shown.textContent, /In the same room as another device\? Turn Sound off on one of them\./);
  const before = page.sent.length;
  switchOf().onclick({});
  assert.equal(switchOf().getAttribute('aria-checked'), 'false');
  assert.equal(page.kept.get('sound'), 'off');
  assert.equal(page.sent.length, before, 'nothing asked of the computer');
  const sentBefore = socket.sent.length;
  socket.onmessage({ data: lineDown(7, 'RIFF') });
  socket.onmessage({ data: voiceDown(0, [1, 2]) });
  await settle();
  assert.equal(page.audio.sources.length, 0, 'nothing plays');
  assert.equal(socket.sent.length, sentBefore, 'and nothing is told of a line it did not play');
  switchOf().onclick({});
  assert.equal(page.kept.has('sound'), false);
  socket.onmessage({ data: lineDown(8, 'RIFF') });
  await settle();
  assert.equal(page.audio.sources.length, 1, 'on again, it plays');
});

test('docs/spec/incantation/03-modules.md, S8.3, S8.7.4: a seventh mic refused, or a phone the computer stopped hearing, goes on hearing on /listen in the same sound with no new press', async () => {
  const talking = 'Six phones are talking already. Wait for one to close its mic, then press again.';
  const page = await openWithMic({ answers: { phone_take: { refused: talking } } });
  await page.click("Use this phone's mic");
  for (let i = 0; i < 4; i++) await settle();
  assert.match(page.popup()!, /Six phones are talking already/);
  assert.equal(page.mic.stopped, 1, 'the mic closes');
  assert.equal(page.audio.contexts.length, 1, 'in the same sound');
  assert.equal(page.audio.closed, 0);
  assert.equal(page.sockets[0].closed, true);
  assert.equal(page.sockets[1].url, 'wss://192.168.1.23:47613/listen');
  page.sockets[1].onmessage({ data: lineDown(7, 'RIFF') });
  await settle();
  assert.equal(page.audio.sources[0].started, true, 'and it hears');
  const dropped = await openWithMic();
  await dropped.click("Use this phone's mic");
  dropped.sockets[0].onmessage({ data: JSON.stringify({ dropped: true }) });
  for (let i = 0; i < 4; i++) await settle();
  assert.match(dropped.seen(), /Mic off: its sound got lost/);
  assert.match((await dropped.settings()).textContent, /The computer stopped hearing this phone for 5 seconds\./);
  assert.equal(dropped.sockets[1].url, 'wss://192.168.1.23:47613/listen');
  assert.equal(dropped.audio.closed, 0);
  // The mic's button from /listen keeps the sound it has.
  await dropped.click("Use this phone's mic");
  assert.equal(dropped.audio.contexts.length, 1);
  assert.match(dropped.seen(), /The mic is open/);
  assert.equal(dropped.popup(), undefined, 'a press that works says nothing');
  assert.equal(dropped.sockets[2].url, 'wss://192.168.1.23:47613/socket');
  assert.equal(dropped.sockets[1].closed, true, '/listen gives way to the mic\'s socket');
});

test('the computer closing the old socket before the new one opens neither loses the phone its line nor closes its sound', async () => {
  const page = await openWithMic();
  await page.click('Unmute the voice');
  // The computer drops the /listen socket as the mic's socket comes, and its close is heard first.
  const push = page.sockets.push.bind(page.sockets);
  page.sockets.push = socket => {
    const old = page.sockets.at(-1);
    old.readyState = 3;
    old.onclose?.();
    return push(socket);
  };
  await page.click("Use this phone's mic");
  assert.doesNotMatch(page.seen(), /reconnecting/);
  assert.equal(page.audio.closed, 0, 'the sound stays open');
  assert.equal(page.sockets[1].url, 'wss://192.168.1.23:47613/socket');
  assert.match(page.seen(), /The mic is open/);
  // A close with no new socket opening is a line lost.
  page.sockets[1].onclose();
  assert.match(page.seen(), /This phone is reconnecting/);
});

test('docs/spec/incantation/03-modules.md, revision 15: the phone names no device that has the mic', async () => {
  const on = { data: { state: 'on', mic: { word: 'listening', voice: 'on', digits: '0'.repeat(24) }, heard: '', said: [], missed: [], notices: [], phoneMic: { isMine: false, who: 'Omar on "Galaxy"' } } };
  const page = await openWithMic({ answers: { voice_view: on } });
  await page.passed(3000);
  assert.doesNotMatch(page.seen(), /has the mic/);
  await page.click("Use this phone's mic");
  assert.match(page.seen(), /The mic is open/);
  assert.doesNotMatch(page.seen(), /has the mic/);
});

// Holds incantation C37.
test("S8.3, revision 16: on a phone the door stands beside Stop: it leaves the room and lets go of the mic, voice goes on at the PC, and a refused take closes what it opened", async () => {
  const on = { data: { state: 'on', mic: { word: 'listening', voice: 'on', digits: '0'.repeat(24) }, heard: '', said: [], missed: [], notices: [] } };
  const page = await openWithMic({ answers: { voice_view: on } });
  await page.passed(3000);
  await page.click("Use this phone's mic");
  assert.ok(page.find('Stop voice for everyone'));
  await page.press('Leave the room');
  for (let i = 0; i < 4; i++) await settle();
  assert.equal(page.calls('phone_leave').length, 1);
  assert.equal(page.calls('voice_stop').length, 0, 'the computer is not asked to stop voice');
  assert.equal(page.mic.stopped, 1);
  assert.ok(page.button('Join'), 'and can come back in');
  const off = await openWithMic({ answers: { phone_take: { refused: 'Voice is off. Press Start listening first.' } } });
  await off.click("Use this phone's mic");
  assert.match(off.popup()!, /Voice is off\. Press Start listening first\./);
  assert.equal(off.mic.stopped, 1);
  assert.equal(off.sockets[0].closed, true);
});

const WISP = { installed: true, name: 'Pip', preset: 'wisp', cues: ['One sec.'], customCues: [], nameGatedCues: true, proactiveGroup: false };
const ON_WITH_WISP = { data: { state: 'on', mic: { word: 'listening', voice: 'on', digits: '0'.repeat(24) }, heard: '', said: [], missed: [], notices: [], wisp: WISP } };

// Holds incantation C37.
test('GRIM-724: a phone starts voice, stops it for everyone and opens the Wisp settings', async () => {
  const page = await openWithMic({ answers: { voice_view: { data: { state: 'ready', wisp: WISP } }, voice_start: { data: {} } } });
  assert.ok(page.find('Wisp settings'), 'before voice starts too');
  // A press counts once the button has stood still.
  await page.passed(500);
  await page.press('Start listening');
  assert.equal(page.calls('voice_start').length, 1);
  const on = await openWithMic({ answers: { voice_view: ON_WITH_WISP, voice_stop: { data: {} } } });
  await on.passed(3000);
  assert.ok(on.find('Wisp settings'));
  await on.press('Stop voice for everyone');
  assert.equal(on.calls('voice_stop').length, 1);
  assert.equal(on.calls('phone_leave').length, 0, 'the door is another button');
});

// Holds incantation C37.
test('GRIM-589: the door works with the sound line lost or still opening: it shows the choice of a name, and Join there takes the mic again under that name with the key the phone has', async () => {
  const on = { data: { state: 'on', mic: { word: 'listening', voice: 'on', digits: '0'.repeat(24) }, heard: '', said: [], missed: [], notices: [] } };
  const page = await openWithMic({ answers: { voice_view: on } });
  await page.passed(3000);
  page.server.fails = ['/ticket'];
  await page.click("Use this phone's mic");
  assert.match(page.popup()!, /lost its line to the computer\. Press again to try again\./);
  assert.equal(page.find('Leave the room').getAttribute('aria-disabled'), null);
  await page.press('Leave the room');
  for (let i = 0; i < 4; i++) await settle();
  assert.ok(page.page.getElementById('join-person'), 'the choice of a name');
  assert.equal(page.popup(), undefined, 'nothing lies over it');
  assert.equal(page.page.getElementById('join-code'), null, 'and no code: the phone is still joined');
  page.server.fails = [];
  await page.comeBack('Ana');
  assert.equal(page.sent.filter(({ path }) => path === '/join').length, 0, 'no second join');
  assert.deepEqual({ ...page.calls('phone_take').at(-1).body.inputs }, { person: 'Ana' });
  assert.match(page.seen(), /The mic is open/);

  // Left while the line is still opening: the press that was under way opens nothing.
  const slow = await openWithMic({ answers: { voice_view: on } });
  await slow.passed(3000);
  slow.server.holds = true;
  await slow.click("Use this phone's mic");
  await slow.press('Leave the room');
  for (let i = 0; i < 4; i++) await settle();
  assert.equal(slow.mic.stopped, 1, 'the mic is off at once, while the line is still opening');
  slow.server.holds = false;
  for (const go of slow.server.held.splice(0)) go();
  for (let i = 0; i < 8; i++) await settle();
  assert.ok(slow.page.getElementById('join-person'));
  assert.equal(slow.calls('phone_take').length, 0);
  assert.equal(slow.sockets.length, 0);
});

test('GRIM-589: what the mic hears before its line is open is dropped, not kept to go up all at once', async () => {
  const page = await openWithMic();
  page.server.holds = true;
  await page.click("Use this phone's mic");
  assert.equal(page.sockets.length, 0, 'the line is still opening');
  assert.match(page.seen(), /This phone's mic is opening/);
  // A port with no reader keeps its frames for the first one it gets.
  assert.equal(typeof page.audio.worklet.port.onmessage, 'function');
  page.frame();
  page.server.holds = false;
  for (const go of page.server.held.splice(0)) go();
  for (let i = 0; i < 8; i++) await settle();
  assert.equal(page.sockets[0].sent.length, 0);
  page.frame();
  assert.equal(page.sockets[0].sent.length, 1, 'and from then on it goes up');
});

test('S6.1, claim 13: a guest writes their name in the settings, and the name goes with the next take', async () => {
  const page = await openWithMic({ guest: true });
  assert.match((await page.settings()).textContent, /Your name/);
  page.page.getElementById('phone-person').oninput({ target: { value: ' Ana ' } });
  await page.click("Use this phone's mic");
  assert.deepEqual({ ...page.calls('phone_take')[0].body.inputs }, { person: 'Ana' });
  assert.equal(page.kept.has('guest'), false, 'named now, so not asked again');
  assert.equal(page.page.getElementById('phone-person'), null, 'and the open settings follow');
  const named = await openWithMic();
  assert.doesNotMatch((await named.settings()).textContent, /Your name/, 'a named person is not asked');
});

// Holds incantation C168.
test('GRIM-881: a joined phone opens its page with no popup, with voice off and on, and one press opens its mic', async () => {
  const open = (page: any) => page.page.body.all().filter((node: any) => node.matches?.(':popover-open')).length;
  for (const guest of [false, true]) {
    const off = await openWithMic({ guest, answers: { voice_view: { data: { state: 'ready' } } } });
    assert.ok(off.button('Start listening'));
    assert.deepEqual([open(off), off.micButton()], [0, undefined]);
    const on = await openWithMic({ guest });
    assert.deepEqual([open(on), on.sockets.length, on.mic.asked.length], [0, 0, 0]);
    await on.passed(1000);
    assert.equal(on.page.getElementById('creature').getAttribute('data-look'), 'listening', 'nobody muted the voice, so the creature is awake');
    await on.click("Use this phone's mic");
    assert.deepEqual([open(on), on.mic.asked.length, on.calls('phone_take').length], [0, 1, 1]);
    assert.match(on.seen(), /The mic is open/);
  }
});

// Holds incantation C168.
test('GRIM-881: with Sound kept off, one press on the speaker turns it on and plays the room, and a press that gets no line says so', async () => {
  const page = await openWithMic({ around: (window: any) => window.localStorage.setItem('sound', 'off') });
  await page.click('Unmute the voice');
  assert.deepEqual(page.sockets.map((socket: any) => socket.url), ['wss://192.168.1.23:47613/listen']);
  assert.match(page.seen(), /Mute the voice/);
  const cut = await openWithMic();
  cut.server.fails = ['/ticket'];
  await cut.click('Unmute the voice');
  assert.match(cut.popup()!, /lost its line to the computer\. Press again to try again\./);
  assert.match(cut.seen(), /Unmute the voice/);
});

/** Voice is on in the chat that this phone asked for. */
const voiceAsked = () => ({ ...voiceOn(), isAsked: true });

/** A phone on which Start listening was pressed, with `voice_start`'s answer; `shows` gives the page its next view. */
async function startedOnPhone(voice_start: object, isBlocked = false, { allowed = false, answer }: { allowed?: boolean; answer?: Promise<unknown> } = {}) {
  const view = { data: { state: 'ready' } as any };
  const page = await openWithMic({ allowed, answers: { voice_view: view, voice_start } });
  page.mic.answer = answer;
  if (isBlocked) {
    page.mic.answer = Promise.reject(new Error('NotAllowedError'));
    page.mic.answer.catch(() => {});
  }
  assert.match(page.seen(), /this phone’s mic opens with it/);
  await page.passed(500);
  await page.press('Start listening');
  for (let i = 0; i < 4; i++) await settle();
  const shows = async (data: any) => {
    view.data = data;
    await page.turnTo(true);
    await page.turnTo(false);
    for (let i = 0; i < 8; i++) await settle();
  };
  return { page, shows };
}

// Holds incantation C197.
test('GRIM-881: Start listening on a phone asks for its mic in that press, and opens it once voice is on', async () => {
  for (const allowed of [false, true]) {
    const { page, shows } = await startedOnPhone({ data: {} }, false, { allowed });
    const first = allowed ? 0 : 1;
    assert.deepEqual([page.mic.asked.length, page.mic.open.size, page.sockets.length], [first, 0, 0], 'asked in the press where the phone has to ask, and no mic is open while voice starts');
    page.audio.skew += 290_000;
    await shows({ state: 'ready' });
    assert.deepEqual([page.mic.open.size, page.sockets.length], [0, 0], 'nothing is heard or sent before voice is on');
    await shows(voiceAsked());
    assert.deepEqual([page.mic.asked.length, page.mic.open.size, page.calls('phone_take').length, page.audio.contexts.length], [first + 1, 1, 1, 1], 'in the sound made in the press');
    assert.match(page.seen(), /The mic is open/);
  }
});

// Holds incantation C199, C200.
test('GRIM-877: a phone shows the steps too, and while the voice loads with its own mic off says to press the mic button', async () => {
  const { page, shows } = await startedOnPhone({ data: {} });
  await shows({ state: 'ready', start: { step: 'taken', at: 1 } });
  assert.match(page.seen(), /Starting voiceThe mic is not open yet\.Reaching the chat\. DoneGetting the chat ready\. Now/);
  await shows({ ...voiceOn(), starting: true });
  assert.match(page.seen(), /To talk from this phone, press its mic button\./);
  assert.match(page.seen(), /Opening the mic\. DoneLoading the voice\. Now/);
});

// Holds incantation C197.
test('GRIM-881: the press on Start listening opens no mic when the start was refused, in the voice of another chat, after 5 minutes, after leaving, or where the phone blocks the mic', async () => {
  const took = (page: any) => [page.mic.open.size, page.calls('phone_take').length];
  const refused = await startedOnPhone({ refused: 'The chat is gone.' });
  await refused.shows(voiceAsked());
  assert.deepEqual(took(refused.page), [0, 0], 'refused');
  const other = await startedOnPhone({ data: {} });
  await other.shows(voiceOn());
  assert.deepEqual(took(other.page), [0, 0], 'not the voice that this phone asked for');
  const late = await startedOnPhone({ data: {} });
  late.page.audio.skew += 300_001;
  await late.shows(voiceAsked());
  assert.deepEqual(took(late.page), [0, 0], 'too late');
  const left = await startedOnPhone({ data: {} });
  await left.shows(voiceOn());
  await left.page.press('Leave the room');
  await left.shows(voiceAsked());
  await left.page.passed(5000);
  assert.deepEqual(took(left.page), [0, 0], 'behind Join');
  const blocked = await startedOnPhone({ data: {} }, true);
  assert.match(blocked.page.popup()!, /could not open its mic, so voice starts without it\./);
  await blocked.shows(voiceAsked());
  assert.deepEqual([blocked.page.mic.asked.length, blocked.page.calls('phone_take').length], [1, 0], 'blocked, and not asked again');
});

// Holds incantation C197, C198.
test('GRIM-881: a mic opened by hand ends the press on Start listening, so once it stops it waits for a press', async () => {
  const { page, shows } = await startedOnPhone({ data: {} }, false, { allowed: true });
  await shows(voiceOn());
  await page.click("Use this phone's mic");
  await shows(voiceAsked());
  assert.equal(page.mic.open.size, 1);
  page.sockets[0].onmessage({ data: JSON.stringify({ dropped: true }) });
  await page.passed(8000);
  assert.deepEqual([page.mic.asked.length, page.mic.open.size], [1, 0]);
});

// Holds incantation C197.
test('GRIM-881: while the phone still asks about its mic, voice that comes on asks no second time', async () => {
  const answered = Promise.withResolvers<void>();
  const { page, shows } = await startedOnPhone({ data: {} }, false, { answer: answered.promise });
  await shows(voiceAsked());
  assert.equal(page.mic.asked.length, 1);
  answered.resolve();
  await shows(voiceAsked());
  assert.deepEqual([page.mic.asked.length, page.mic.open.size, page.calls('phone_take').length], [2, 1, 1]);
});

// Holds incantation C198.
test('GRIM-881: after a reload the mic comes back by itself, into the same voice alone, and only where the phone opens it without asking', async () => {
  const after = async (options: MicOptions) => {
    const page = await openWithMic(options);
    await page.passed(3000);
    for (let i = 0; i < 4; i++) await settle();
    return page;
  };
  const back = await after({ had: 'room.voice', hadAgo: 290_000, allowed: true });
  assert.deepEqual([back.mic.open.size, back.calls('phone_take').length], [1, 1]);
  assert.match(back.seen(), /The mic is open/);
  assert.equal(back.popup(), undefined);
  for (const [what, options] of [
    ['it only looks', { allowed: true }],
    ['the phone would ask', { had: 'room.voice' }],
    ['another voice', { had: 'room.before', allowed: true }],
    ['its mic was last open more than 5 minutes ago', { had: 'room.voice', hadAgo: 300_001, allowed: true }],
    ['voice is off', { had: 'room.voice', allowed: true, answers: { voice_view: { data: { state: 'ready' } } } }],
  ] satisfies [string, MicOptions][]) {
    const page = await after(options);
    assert.deepEqual([page.mic.asked.length, page.calls('phone_take').length, page.popup()], [0, 0, undefined], what);
  }
});

// Holds incantation C198.
test('GRIM-881: a mic that returns needs its page in front and its sound running, and is let go whole where the browser plays nothing without a press', async () => {
  const quiet = await openWithMic({ had: 'room.voice', allowed: true, suspended: true });
  await quiet.passed(3000);
  for (let i = 0; i < 4; i++) await settle();
  await quiet.passed(3000);
  for (let i = 0; i < 4; i++) await settle();
  assert.deepEqual([quiet.mic.asked.length, quiet.mic.open.size, quiet.calls('phone_take').length], [1, 0, 0], 'the mic it opened is closed');
  assert.match(quiet.seen(), /This phone's mic and sound are off/);
  assert.equal(quiet.popup(), undefined);

  const away = await openWithMic({ had: 'room.voice', allowed: true, hidden: true });
  await away.passed(3000);
  assert.equal(away.mic.asked.length, 0, 'not behind another page');
  await away.turnTo(false);
  await away.passed(3000);
  for (let i = 0; i < 4; i++) await settle();
  assert.equal(away.mic.open.size, 1, 'back in front it comes');
});

// Holds incantation C198.
test('GRIM-881: a mic that stopped while its page stayed in front waits for a press, and comes back once the page was away', async () => {
  for (const isBack of [false, true]) {
    const page = await openWithMic({ allowed: true });
    await page.passed(1000);
    await page.click("Use this phone's mic");
    // Away and back with the mic open gives no return to use later.
    if (isBack) for (const isAway of [true, false]) await page.turnTo(isAway);
    page.sockets[0].onmessage({ data: JSON.stringify({ dropped: true }) });
    await page.passed(8000);
    assert.deepEqual([page.mic.asked.length, page.mic.open.size], [1, 0]);
    assert.match(page.seen(), /Mic off: its sound got lost/);
    await page.turnTo(true);
    await page.turnTo(false);
    await page.passed(3000);
    assert.deepEqual([page.mic.asked.length, page.mic.open.size, page.calls('phone_take').length], [2, 1, 2]);
  }
  const muted = await openWithMic({ allowed: true });
  await muted.click("Use this phone's mic");
  muted.sockets[0].onmessage({ data: JSON.stringify({ dropped: true }) });
  for (let i = 0; i < 4; i++) await settle();
  await muted.click('Mute the voice');
  await muted.turnTo(true);
  await muted.turnTo(false);
  await muted.passed(3000);
  assert.equal(muted.mic.asked.length, 1, 'a mute ends the return, also with no mic open');
  const lost = await openWithMic({ allowed: true });
  await lost.click("Use this phone's mic");
  lost.server.isDown = true;
  await lost.drop();
  await lost.passed(130_000);
  lost.server.isDown = false;
  await lost.backOnline();
  await lost.passed(20_000);
  assert.equal(lost.sockets.at(-1).url, 'wss://192.168.1.23:47613/listen');
  assert.deepEqual([lost.mic.asked.length, lost.mic.open.size], [1, 0], 'after two minutes with no line');
  assert.match(lost.seen(), /Mic off: the line was lost/);
});

// Holds incantation C198.
test('GRIM-881: leaving the room, or another page in front, stops a mic that is on its way back', async () => {
  const left = await openWithMic({ had: 'room.voice', allowed: true, hidden: true });
  const answered = Promise.withResolvers<void>();
  left.mic.allowing = answered.promise;
  await left.turnTo(false);
  await left.passed(1000);
  await left.press('Leave the room');
  answered.resolve();
  for (let i = 0; i < 8; i++) await settle();
  assert.deepEqual([left.mic.asked.length, left.sockets.length], [0, 0]);

  const away = await openWithMic({ had: 'room.voice', allowed: true, hidden: true });
  const allowed = Promise.withResolvers<void>();
  away.mic.allowing = allowed.promise;
  await away.turnTo(false);
  await away.passed(1000);
  away.server.holds = true;
  allowed.resolve();
  for (let i = 0; i < 4; i++) await settle();
  await away.turnTo(true);
  away.server.holds = false;
  for (const go of away.server.held.splice(0)) go();
  for (let i = 0; i < 8; i++) await settle();
  assert.equal(away.mic.asked.length, 0, 'its line opened once the page was away');
});

// Holds incantation C168.
test('GRIM-881: the voice muted and unmuted while the line is down leaves the mic to come back with the line', async () => {
  const page = await openWithMic();
  await page.click("Use this phone's mic");
  await page.drop();
  await page.click('Mute the voice');
  await page.click('Unmute the voice');
  assert.match(page.seen(), /This phone is reconnecting/);
  await page.passed(1000);
  assert.deepEqual(page.sockets.map((socket: any) => socket.url.split('/').at(-1)), ['socket', 'socket']);
  assert.deepEqual([page.audio.contexts.length, page.mic.open.size], [1, 1]);
  assert.match(page.seen(), /The mic is open/);
});

// Holds incantation C198.
test('GRIM-881: the page keeps that its mic is open only while it is, and not muted', async () => {
  const page = await openWithMic();
  assert.equal(page.keptMic(), undefined);
  await page.click("Use this phone's mic");
  assert.equal(page.keptMic(), 'room.voice');
  await page.press('Mute the mic');
  assert.equal(page.keptMic(), undefined, 'muted');
  await page.press('Unmute the mic');
  assert.equal(page.keptMic(), 'room.voice');
  await page.click('Mute the voice');
  assert.equal(page.keptMic(), undefined, 'its speaker off mutes the mic too');
  await page.click('Unmute the voice');
  const refused = await openWithMic({ had: 'room.voice' });
  refused.mic.answer = Promise.reject(new Error('NotAllowedError'));
  refused.mic.answer.catch(() => {});
  await refused.click('Unmute the voice');
  await refused.click("Use this phone's mic");
  assert.equal(refused.keptMic(), undefined, 'a mic the phone refused');
  for (const end of ['leave', 'ended', 'replaced']) {
    const other = await openWithMic();
    await other.click("Use this phone's mic");
    if (end === 'leave') await other.press('Leave the room');
    else other.sockets[0].onmessage({ data: JSON.stringify({ [end]: true }) });
    for (let i = 0; i < 4; i++) await settle();
    assert.equal(other.keptMic(), undefined, end);
  }
});

// Holds incantation C56.
test('GRIM-814: Wisp settings offers every starter cue that the listener knows, and a press on a preset saves the cues that the listener has for it', async () => {
  const wisp = { installed: true, name: 'Wisp', preset: 'quiet', cues: [], customCues: [], nameGatedCues: true, proactiveGroup: false };
  const saved: any[] = [];
  const { page, app, press } = await openInBrowser(listening({ wisp }));
  app.tools.voice_settings = (inputs: any) => (saved.push(inputs), { data: { wisp: { ...wisp, ...inputs } } });
  await press('Wisp settings');
  const pop = page.getElementById('wisp-settings');
  assert.deepEqual([...pop.querySelectorAll('.cue-chip')].map((chip: any) => chip.textContent), [...WISP_CUES]);
  for (const [preset, { cues }] of Object.entries(FAMILIAR_PRESETS)) {
    pop.all().find((el: any) => el.getAttribute('data-preset') === preset).onclick();
    await settle();
    assert.deepEqual(JSON.parse(JSON.stringify(saved.at(-1))), { preset, cues: [...cues] });
  }
});

test('Wisp settings popover edits name/presets/custom cues (sibling buttons), previews, resets, and Multiplayer puts Your name above QR', async () => {
  let wispState: any = { installed: true, name: 'Wisp', preset: 'wisp', cues: ['Mm-hmm.', 'One sec.'], customCues: [], nameGatedCues: true, proactiveGroup: false };
  const calls: any[] = [];
  const { page, server, app, find, press } = await openInBrowser(listening({ wisp: wispState }));
  app.tools.voice_settings = (inputs: any) => {
    calls.push(inputs);
    if (inputs.preview) return { data: { previewed: true } };
    if (inputs.reset) wispState = { installed: true, name: 'Wisp', preset: 'wisp', cues: ['Mm-hmm.', 'Listening.', 'One sec.', 'Let me see.', 'On it.', 'Pondering.'], customCues: [], nameGatedCues: true, proactiveGroup: false };
    else wispState = { ...wispState, ...inputs };
    return { data: { wisp: wispState } };
  };

  // Open Wisp settings popover.
  assert.ok(find('Wisp settings'), 'Wisp settings trigger present on PC browser');
  await press('Wisp settings');
  const pop = page.getElementById('wisp-settings');
  assert.ok(pop.matches(':popover-open'));
  assert.ok(pop.style.top, 'popover.placeBy placed it');

  // Name Save updates familiar name.
  const nameInput = page.getElementById('wisp-name');
  // GRIM-342: a field's key handler cancels no key; `false` from an on-property would drop each letter and Backspace.
  for (const id of ['wisp-name', 'wisp-custom-cue']) {
    for (const key of ['a', 'Backspace']) assert.notEqual(page.getElementById(id).onkeydown({ key, preventDefault() {} }), false, `${id}: ${key}`);
  }
  nameInput.value = 'Nova';
  nameInput.oninput({ target: nameInput });
  await pressIn(pop, 'Save');
  assert.equal(wispState.name, 'Nova');

  // Add a custom cue (including a hidden char rendered via showHidden) and verify sibling toggle + remove buttons (never nested).
  const cueInput = page.getElementById('wisp-custom-cue');
  cueInput.value = 'On it\u200B now!';
  cueInput.oninput({ target: cueInput });
  await pressIn(pop, 'Add');
  const customWrap = pop.querySelector('.custom-cue');
  assert.ok(customWrap);
  const toggles = customWrap.querySelectorAll('.cue-toggle');
  const dels = customWrap.querySelectorAll('.cue-del');
  assert.equal(toggles.length, 1);
  assert.equal(dels.length, 1);
  assert.equal(toggles[0].querySelector('.cue-del'), null, 'remove button is a sibling, never nested');
  assert.match(toggles[0].textContent, /\\u\{200B\}/, 'hidden chars rendered via showHidden()');

  // Toggle and remove custom cue, then verify 8-custom-cue cap.
  toggles[0].onclick();
  await settle();
  assert.equal(wispState.customCues[0].on, false);
  dels[0].onclick();
  await settle();
  assert.deepEqual(wispState.customCues, []);
  for (let i = 1; i <= 8; i++) {
    const ci = page.getElementById('wisp-custom-cue');
    ci.value = `Cue ${i}`;
    ci.oninput({ target: ci });
    await pressIn(pop, 'Add');
  }
  assert.equal(wispState.customCues.length, 8);
  const ci9 = page.getElementById('wisp-custom-cue');
  ci9.value = 'Cue 9';
  ci9.oninput({ target: ci9 });
  await pressIn(pop, 'Add');
  assert.equal(wispState.customCues.length, 8, 'enforces 8 custom cue max');
  assert.match(pop.textContent, /8 custom cues/i);

  // Keyboard radiogroup ArrowRight moves preset from Wisp -> Crisp while keeping customCues untouched.
  pop.all().find((el: any) => el.getAttribute('data-preset') === 'wisp').onkeydown({ key: 'ArrowRight', preventDefault() {} });
  await settle();
  assert.deepEqual(wispState.preset, 'crisp');
  assert.deepEqual(wispState.cues, ['One sec.', 'On it.', 'Checking.']);
  assert.equal(wispState.customCues.length, 8);

  // Preview cue & Reset to Wisp.
  await pressIn(pop, 'Preview cue');
  assert.ok(calls.some(c => c.preview === 'One sec.'));
  await pressIn(pop, 'Reset to Wisp');
  assert.equal(wispState.preset, 'wisp');
  assert.deepEqual(wispState.customCues, []);

  // Escape closes popover and restores focus to trigger button.
  for (const fn of pop.listeners.get('keydown') ?? []) fn({ key: 'Escape', preventDefault() {} });
  assert.equal(pop.matches(':popover-open'), false, 'Escape closes Wisp settings');
  assert.equal(page.activeElement, page.getElementById('wisp-settings-button'), 'Escape restores focus to trigger');

  // Re-open, then verify pre-install notice & disabled radiogroup arrow key does not fire voice_settings.
  await press('Wisp settings');
  server.view = listening({ wisp: { ...wispState, installed: false } });
  await settle();
  // Trigger a view refresh by toggling or checking pre-install directly on a fresh pre-install page.
  const pre = await openInBrowser(listening({ wisp: { installed: false, name: 'Wisp', preset: 'wisp', cues: [], customCues: [], nameGatedCues: true, proactiveGroup: false } }));
  const preCalls = [];
  pre.app.tools.voice_settings = (inputs: any) => (preCalls.push(inputs), { data: { wisp: pre.server.view.wisp } });
  await pre.press('Wisp settings');
  const prePop = pre.page.getElementById('wisp-settings');
  assert.match(prePop.textContent, /not set up\./i);
  const preCount = preCalls.length;
  prePop.all().find((el: any) => el.getAttribute('data-preset') === 'wisp').onkeydown({ key: 'ArrowRight', preventDefault() {} });
  await settle();
  assert.equal(preCalls.length, preCount, 'ArrowRight ignored when installed: false');

  // C8: Renaming 'chat' speaker label adds 0 newer lines in page.js isSameLine.
  const renamePage = await openInBrowser(listening({ lines: [{ from: 'chat', who: 'Wisp', text: 'Hello.' }] }));
  renamePage.page.window.innerHeight = -100;
  renamePage.server.view = listening({ lines: [{ from: 'chat', who: 'Pip', text: 'Hello.' }] });
  await renamePage.passed(500);
  assert.doesNotMatch(renamePage.seen(), /newer line/, 'chat label rename does not count as newer unread line');
  // The same words from the joined chat are a line of its own (GRIM-624).
  renamePage.server.view = listening({ lines: [{ from: 'chat', who: 'Chef', joined: true, text: 'Hello.' }] });
  await renamePage.passed(500);
  assert.match(renamePage.seen(), /newer line/);

  // A turn that the joined chat did not get leaves the list, and no old line counts as new.
  const said = ['One.', 'Two.', 'Three.'].map(text => ({ from: 'mic', who: 'You', text }));
  const shorter = await openInBrowser(listening({ lines: said }));
  shorter.page.window.innerHeight = -100;
  shorter.server.view = listening({ lines: [said[0], said[2]] });
  await shorter.passed(500);
  assert.doesNotMatch(shorter.seen(), /newer line/);

  // Compact Your name (.owner) sits inside .pop-body directly above .code in Multiplayer popover (and stays visible when off).
  await press('Remote');
  assert.equal(pop.matches(':popover-open'), false, 'opening Multiplayer closes Wisp settings');
  const multiPop = page.getElementById('multiplayer');
  assert.ok(multiPop.querySelector('.owner'), '.owner visible even when Multiplayer is off');
  server.multi = { isOn: true, link: 'https://192.168.1.5:23456', code: 'ABCD-1234', owner: 'Ayman', joined: [] };
  await press('Remote');
  await press('Remote');
  const bodyKids = multiPop.querySelector('.pop-body').kids;
  const ownerIdx = bodyKids.findIndex((el: any) => el.getAttribute('class')?.includes('owner'));
  const codeIdx = bodyKids.findIndex((el: any) => el.getAttribute('class')?.includes('code'));
  assert.ok(ownerIdx >= 0 && codeIdx === ownerIdx + 1, '.owner sits inside .pop-body immediately above .code');
});

test('Multiplayer popover reads live view.wisp, toggles group switches via voice_settings', async () => {
  let wispState = { installed: true, name: 'Pip', preset: 'wisp', cues: ['One sec.'], customCues: [], nameGatedCues: true, proactiveGroup: false };
  const calls: any[] = [];
  const { page, app, press } = await openInBrowser(listening({ wisp: wispState }));
  app.tools.voice_settings = (inputs: any) => {
    calls.push(inputs);
    wispState = { ...wispState, ...inputs };
    return { data: { wisp: wispState } };
  };
  await press('Remote');
  const pop = popOf(page);

  const switches = pop.all().filter((n: any) => n.getAttribute('role') === 'switch');
  const nameGatedSw = switches.find((n: any) => n.getAttribute('aria-labelledby') === 'group-name-gated-label');
  const proactiveSw = switches.find((n: any) => n.getAttribute('aria-labelledby') === 'group-proactive-label');
  assert.equal(nameGatedSw.getAttribute('aria-checked'), 'true');
  assert.equal(proactiveSw.getAttribute('aria-checked'), 'false');

  nameGatedSw.onclick();
  await settle();
  assert.deepEqual(calls.at(-1), { nameGatedCues: false });
  assert.equal(pop.all().find((n: any) => n.getAttribute('aria-labelledby') === 'group-name-gated-label').getAttribute('aria-checked'), 'false');

  proactiveSw.onclick();
  await settle();
  assert.deepEqual(calls.at(-1), { proactiveGroup: true });
  assert.equal(pop.all().find((n: any) => n.getAttribute('aria-labelledby') === 'group-proactive-label').getAttribute('aria-checked'), 'true');
});

// --- who is speaking (incantation C55, whose S6 numbers these claims) ---

const chips = (root: any) => root.querySelectorAll('.speaker').map((node: any) => (node.querySelector('path') ? `<${node.querySelector('path').getAttribute('d').slice(0, 6)}>` : '') + node.textContent);
const groupOf = (root: any) => root.querySelectorAll('.speakers').map((node: any) => node.getAttribute('aria-label'));
const MIC_SIGN = '<M5.25 >';
const PHONE_SIGN = '<M7.5 2>';

// Holds incantation C55.
test('under Hearing, a chip for each person heard, in the order given, with letters from each name', async () => {
  const { server, passed, root } = await openInBrowser(listening({ mic: mic('hearing'), speakers: [{ from: 'phone', who: 'Noor Haddad' }, { from: 'mic', host: true }, { from: 'phone', who: 'jo-ann o’neil' }] }));
  assert.deepEqual(chips(root), ['NH', MIC_SIGN, 'JO']);
  assert.deepEqual(groupOf(root), ['Hearing Noor Haddad, on a phone; you, on the PC mic and jo-ann o’neil, on a phone.']);
  assert.ok(root.querySelectorAll('.speaker').every((node: any) => node.getAttribute('aria-hidden') === 'true'), 'a screen reader reads the group, not the letters');
  // Letters are whole graphemes, in any script; two with the same letters show their first names, cut at 8.
  // (The stand-in draws no creature, so its row shows three at most.)
  const heard = (...names: string[]) => listening({ mic: mic('hearing'), speakers: names.map(who => ({ from: 'phone', who })) });
  server.view = heard('ليلى', 'Sam', 'Samantha-Jane Okafor');
  await passed(500);
  assert.deepEqual(chips(root), ['ل', 'S', 'SO']);
  // A hyphen splits words, and a letter with a combining mark is one grapheme.
  server.view = heard('Jo-Ann', 'Émile Zola', 'Zoë');
  await passed(500);
  assert.deepEqual(chips(root), ['JA', 'ÉZ', 'Z']);
  server.view = heard('Sam', 'Sara');
  await passed(500);
  assert.deepEqual(chips(root), ['Sam', 'Sara']);
  server.view = heard('Bartholomew Smith', 'Bartholomew Stone', 'Sam');
  await passed(500);
  assert.deepEqual(chips(root), ['Bartholo', 'Bartholo', 'S']);
  // The host by name: the PC's mic and the owner's phone get the name's letters, and the unnamed owner's phone its sign.
  server.view = listening({ mic: mic('hearing'), speakers: [{ from: 'mic', who: 'Ali Reza', host: true }, { from: 'phone', host: true }] });
  await passed(500);
  assert.deepEqual(chips(root), ['AR', PHONE_SIGN]);
  assert.deepEqual(groupOf(root), ['Hearing Ali Reza, on the PC mic and someone, on a phone.']);
});

// Holds incantation C55.
test('no chip with no speakers, an empty list, or a word other than Hearing', async () => {
  const { server, passed, root } = await openInBrowser(listening({ mic: mic('hearing') }));
  assert.deepEqual(groupOf(root), []);
  server.view = listening({ mic: mic('hearing'), speakers: [] });
  await passed(500);
  assert.deepEqual(groupOf(root), []);
  server.view = listening({ mic: mic('thinking'), speakers: [{ from: 'phone', who: 'Sam' }] });
  await passed(500);
  assert.deepEqual(chips(root), []);
});

test('incantation C55, S2.2: with no place for the creature the chips stand in the row after the word, three at most, the rest one count', async () => {
  // The stand-in draws no creature, as a machine that cannot draw it: so there is no place, and the row holds them.
  const seven = ['Ana', 'Bo', 'Cy', 'Di', 'Ed', 'Flo', 'Gus'].map(who => ({ from: 'phone', who }));
  const { server, passed, root } = await openInBrowser(listening({ mic: mic('hearing'), speakers: seven.slice(0, 3) }));
  assert.deepEqual(chips(root), ['A', 'B', 'C']);
  assert.equal(root.querySelector('.speakers').closest('.row') !== null, true, 'in the row');
  server.view = listening({ mic: mic('hearing'), speakers: seven });
  await passed(500);
  assert.deepEqual(chips(root), ['A', 'B', '+5']);
  assert.equal(root.querySelectorAll('.speaker').at(-1).getAttribute('class'), 'speaker more');
  assert.equal(groupOf(root)[0].startsWith('Hearing Ana, on a phone; Bo'), true, 'the group still names all seven');
  // The twin rule is for chips shown at once: one behind the count changes no shown chip.
  server.view = listening({ mic: mic('hearing'), speakers: ['Sam', 'Bo', 'Cy', 'Sara'].map(who => ({ from: 'phone', who })) });
  await passed(500);
  assert.deepEqual(chips(root), ['S', 'B', '+2']);
});

test('on a phone its own person is you, and the PC\'s mic is the PC mic', async () => {
  const view = { ...on({ heard: '', mic: mic('hearing') }), host: 'the owner', speakers: [{ from: 'phone', who: 'Maya', me: true }, { from: 'mic', host: true }, { from: 'phone', who: 'Sam' }] };
  const { page, field, submit } = await openOnPhone('#join=ABCD-EFGH', view);
  field('join-person').value = 'Maya';
  await submit();
  await settle();
  const root = page.getElementById('page');
  assert.deepEqual(chips(root), ['M', MIC_SIGN, 'S']);
  assert.deepEqual(groupOf(root), ['Hearing you; the PC mic and Sam, on a phone.']);
});

// GRIM-326: a second press on a popover's own button closes it. A real click on that button first light-dismisses
// the popover at pointerdown, then fires click; the stand-in has no light dismiss, so the test plays it.
const pressAgain = async (button: any, pop: any) => {
  button.onpointerdown?.({});
  pop.hidePopover();
  button.onclick({ detail: 1, preventDefault() {} });
  await settle();
};

/** A setup that is done, as voice_setup answers it, with what each act was asked (incantation C63). */
function doneSetup() {
  const acts: any[] = [];
  const PARTS = ['addon', 'detector', 'python', 'phonon', 'turn', 'hearing'];
  const answers: Record<string, (inputs: any) => object> = {
    state: () => ({ set: true, runtime: true, hearing: 'parakeet', voice: 'everly', mic: 'Desk Mic One', installing: false }),
    plan: ({ hearing }: { hearing?: string }) => ({ ok: true, order: PARTS, mb: hearing === 'cohere' ? 300 : 0, minutes: hearing === 'cohere' ? 2 : 0, parts: PARTS.map(part => ({ part, mb: 50, state: part === 'hearing' && hearing === 'cohere' ? 'missing' : 'present' })) }),
    progress: () => ({ running: false }),
    devices: () => ({ stamp: '0123456789abcdef', mics: [{ index: 0, name: 'Headset Mic Two' }, { index: 1, name: 'Desk Mic One' }], kept: 1 }),
    voices: () => ({ voices: [{ id: 'everly', name: 'Everly', lang: 'en' }, { id: 'maple', name: 'Maple', lang: 'en' }], kept: 'everly' }),
    level: () => ({ digits: '0'.repeat(24) }),
    play: () => ({ played: true }),
    choose: () => ({ chosen: true }),
    install: () => ({ started: true }),
  };
  return { acts, tool: (inputs: any) => (acts.push(inputs), { data: answers[inputs.act](inputs) }) };
}

test('incantation C63: Wisp settings shows the kept hearing, voice and mic, and each Change opens that step of the wizard', async () => {
  const setup = doneSetup();
  const { page, app, press, seen } = await openInBrowser({ state: 'ready' });
  app.tools.voice_setup = setup.tool;
  app.tools.voice_settings = () => ({ data: { wisp: { installed: true, name: 'Wisp', preset: 'wisp', cues: [], customCues: [], nameGatedCues: true, proactiveGroup: false } } });
  const pop = page.getElementById('wisp-settings');
  const change = (title: string) => pop.all().find((el: any) => el.getAttribute('aria-label') === `Change ${title}`);
  const rules = (text: string) => assert.doesNotMatch(text, /\bfor now\b|\byet\b|coming soon|other (voice )?languages|https?:|huggingface|\bhf\.co\b/i);
  const radios = (name: string) => page.getElementById('page').all().filter((el: any) => el.getAttribute('name') === name);
  const chose = () => setup.acts.filter(a => a.act === 'choose').at(-1);

  // Claim 20: the rows say what the wizard's summary says.
  await press('Wisp settings');
  assert.match(pop.textContent, /Voice setup/);
  assert.match(pop.textContent, /English, with Parakeet/);
  assert.match(pop.textContent, /Everly/);
  assert.match(pop.textContent, /Desk Mic One/);
  rules(pop.textContent);

  // Claim 21: Voice opens that step in place, downloads nothing, and Finish writes the voice picked with the kept mic and model.
  change('Voice').onclick({ detail: 1 });
  await settle();
  assert.ok(!pop.matches(':popover-open'), 'the popover closes');
  assert.match(seen(), /Choose Wisp’s voice/);
  radios('voice')[1].onchange();
  await settle();
  await press('Finish');
  assert.deepEqual(chose(), { act: 'choose', mic: '1', stamp: '0123456789abcdef', voice: 'maple', hearing: 'parakeet' });
  assert.match(seen(), /Voice is ready/);

  // Mic: the mic picked, with the kept voice and model.
  await press('Wisp settings');
  change('Mic').onclick({ detail: 1 });
  await settle();
  assert.match(seen(), /Which mic should Wisp use\?/);
  radios('mic')[0].onchange();
  await settle();
  await press('Continue');
  await press('Finish');
  assert.deepEqual(chose(), { act: 'choose', mic: '0', stamp: '0123456789abcdef', voice: 'everly', hearing: 'parakeet' });

  // Back goes to the summary, and drops a model picked and backed out of.
  await press('Wisp settings');
  change('Mic').onclick({ detail: 1 });
  await settle();
  await press('Back');
  assert.match(seen(), /Voice setup/);
  await press('Wisp settings');
  change('Hears').onclick({ detail: 1 });
  await settle();
  radios('hearing')[0].onchange();
  await settle();
  await press('Back');
  assert.match(seen(), /Voice setup/);
  page.getElementById('page').all().filter((el: any) => el.textContent === 'Change')[1].onclick({ detail: 1 });
  await settle();
  await press('Finish');
  assert.equal(chose().hearing, 'parakeet', 'the kept model, not the one backed out of');

  // Hearing goes on through Download, where the new model is its own part with its own Install.
  await press('Wisp settings');
  change('Hears').onclick({ detail: 1 });
  await settle();
  assert.match(seen(), /How should Wisp hear you\?/);
  radios('hearing')[0].onchange();
  await settle();
  await press('Continue');
  assert.match(seen(), /One part\./);
  assert.equal(setup.acts.filter(a => a.act === 'install').length, 0, 'nothing downloads before Install');
  await press('Install');
  assert.deepEqual(setup.acts.filter(a => a.act === 'install'), [{ act: 'install', hearing: 'cohere' }]);
  rules(seen());
});

// GRIM-495: a press on Change is never dead. Each test presses it in one state that the page can be in.
const CHANGES = { Hears: /How should Wisp hear you\?/, Voice: /Choose Wisp’s voice/, Mic: /Which mic should Wisp use\?/ };
const STOP_FIRST = /Voice has to stop first: it holds the mic and the speaker\./;
const wispData = { installed: true, name: 'Wisp', preset: 'wisp', cues: [], customCues: [], nameGatedCues: true, proactiveGroup: false };

/** The browser's page with Wisp settings open, and a setup that is done. `offer` is the button that stops voice at a row. */
async function openSettings(view: object, tools: object = {}) {
  const setup = doneSetup();
  const opened = await openInBrowser(view, { tools: { voice_setup: setup.tool, voice_settings: () => ({ data: { wisp: wispData } }), ...tools } });
  await opened.press('Wisp settings');
  const pop = opened.page.getElementById('wisp-settings');
  const named = (name: string) => pop.all().find((el: any) => el.tag === 'button' && (el.getAttribute('aria-label') ?? el.textContent) === name);
  const tap = async (name: string) => {
    const button = named(name);
    assert.ok(button, `${name} is there`);
    button.onclick({ detail: 1 });
    await settle();
  };
  return { ...opened, setup, pop, named, tap, change: (title: string) => tap(`Change ${title}`), stops: () => opened.callsOf('voice_stop').length, isOpen: () => pop.matches(':popover-open') };
}

for (const [title, step] of Object.entries(CHANGES)) {
  test(`incantation C63: while voice is on, Change ${title} says at its row that voice stops first, and a second press stops it and opens the step`, async () => {
    const page = await openSettings(listening());
    page.app.tools.voice_stop = () => { page.server.view = { state: 'ready' }; return { data: {} }; };
    await page.change(title);
    assert.match(page.pop.textContent, STOP_FIRST);
    const row = page.named(`Change ${title}`);
    assert.equal(row.nextSibling.getAttribute('role'), 'alert', 'the words stand right under the row that was pressed');
    assert.equal(page.stops(), 0, 'the first press stops nothing');
    assert.ok(page.isOpen());
    await page.tap('Stop voice and change');
    await settle();
    assert.equal(page.stops(), 1);
    assert.ok(!page.isOpen());
    assert.match(page.seen(), step);
  });
}

for (const [name, view] of Object.entries({
  starting: { state: 'starting', mic: null, heard: '', said: [], missed: [], notices: [] },
  muted: listening({ mic: mic('muted', 'muted') }),
})) {
  test(`incantation C63: a press on Change while voice is ${name} offers the stop`, async () => {
    const page = await openSettings(view);
    await page.change('Mic');
    assert.match(page.pop.textContent, STOP_FIRST);
    assert.ok(page.named('Stop voice and change'));
  });
}

test('incantation C63: the step waits until voice has closed, and closing the settings before that drops it', async () => {
  for (const isDropped of [false, true]) {
    const page = await openSettings(listening());
    page.app.tools.voice_stop = () => { page.server.view = listening({ state: 'closing' }); return { data: {} }; };
    await page.change('Mic');
    await page.tap('Stop voice and change');
    assert.ok(page.isOpen(), 'not before voice has closed');
    assert.equal(page.named('Stopping voice').getAttribute('aria-disabled'), 'true');
    if (isDropped) page.pop.hidePopover();
    page.server.view = { state: 'ready' };
    await page.passed(500);
    await settle();
    if (isDropped) assert.doesNotMatch(page.seen(), CHANGES.Mic);
    else assert.match(page.seen(), CHANGES.Mic);
  }
});

test('incantation C63: a stop that is refused says so at the row, and opens no step', async () => {
  const page = await openSettings(listening(), { voice_stop: () => ({ refused: 'Voice could not be stopped. Try again.' }) });
  await page.change('Voice');
  await page.tap('Stop voice and change');
  assert.ok(page.isOpen());
  assert.match(page.pop.textContent, /Voice could not be stopped\. Try again\./);
  assert.ok(page.named('Stop voice and change'), 'it can be pressed again');
  page.server.view = { state: 'ready' };
  await page.passed(500);
  assert.ok(page.isOpen(), 'voice that ends later, by itself, opens nothing');
});

test('incantation C63: Change follows voice that starts or ends while the settings are open', async () => {
  // The view with no `wisp`, as of an older service: the settings still hear of the new state.
  const starts = await openSettings({ state: 'ready' });
  starts.server.view = listening();
  await starts.server.hear(true);
  await starts.change('Mic');
  assert.ok(starts.isOpen());
  assert.match(starts.pop.textContent, STOP_FIRST);
  const ends = await openSettings(listening());
  await ends.change('Mic');
  ends.server.view = { state: 'ready' };
  await ends.passed(500);
  assert.doesNotMatch(ends.pop.textContent, STOP_FIRST, 'the offer goes with the voice');
  await ends.change('Mic');
  assert.equal(ends.stops(), 0);
  assert.match(ends.seen(), CHANGES.Mic);
});

test('incantation C63: while voice is on in another chat or app, Change says at its row where to stop it, and offers no stop', async () => {
  const page = await openSettings(listening());
  page.server.view = { state: 'elsewhere' };
  await page.passed(500);
  await page.change('Mic');
  assert.ok(page.isOpen());
  assert.match(page.pop.textContent, /Voice is on in another chat or app, and this page can’t stop it\. Stop it there, then press Change again\./);
  assert.equal(page.named('Stop voice and change'), undefined);
  assert.equal(page.stops(), 0);
});

test('incantation C63: on a page that has ended, Change says so at its row', async () => {
  const page = await openSettings(listening());
  page.server.status = 401;
  await page.passed(500);
  assert.match(page.seen(), /This page has ended/);
  await page.change('Mic');
  assert.ok(page.isOpen());
  assert.match(page.pop.textContent, /This page has ended\. Open it again from the chat\./);
});

test('incantation C63: Change shows at once that its step is coming, however long the setup takes to answer', async () => {
  const page = await openSettings({ state: 'ready' });
  let release!: (value?: unknown) => void;
  const held = new Promise(go => (release = go));
  page.app.tools.voice_setup = async (inputs: any) => (await held, page.setup.tool(inputs));
  await page.change('Voice');
  assert.doesNotMatch(page.seen(), /Voice is ready/);
  assert.match(page.seen(), /Looking at what this computer has\./);
  release();
  await settle();
  await settle();
  assert.match(page.seen(), CHANGES.Voice);
});

test('incantation C63: after voice is over, and with the runtime gone, Change still opens its own step', async () => {
  const over = await openSettings({ state: 'over', why: 'button' });
  await over.change('Hears');
  assert.match(over.seen(), CHANGES.Hears);
  const gone = await openSettings({ state: 'ready' });
  gone.app.tools.voice_setup = (inputs: any) => (inputs.act === 'state' ? { data: { ...gone.setup.tool(inputs).data, runtime: false } } : gone.setup.tool(inputs));
  await gone.change('Mic');
  assert.match(gone.seen(), CHANGES.Mic);
});

test('incantation C64: a page opened by /incantation install opens on the setup summary, or on Welcome when setup is not done', async () => {
  const done = doneSetup();
  const later = await openInBrowser({ state: 'ready', setup: true }, { tools: { voice_setup: done.tool } });
  await settle();
  assert.match(later.seen(), /Voice setup/);
  assert.match(later.seen(), /English, with Parakeet/);
  const plain = await openInBrowser({ state: 'ready' }, { tools: { voice_setup: doneSetup().tool } });
  await settle();
  assert.doesNotMatch(plain.seen(), /Voice setup/, 'a plain open with setup done is the page as before');
  const first = await openInBrowser({ state: 'ready', setup: true }, { tools: { voice_setup: () => ({ data: { set: false, runtime: false, installing: false } }) } });
  await settle();
  assert.match(first.seen(), /Set up voice/);
});

test('GRIM-386: a page opened by /incantation install shows no Voice is ready while the setup summary is on its way', async () => {
  const done = doneSetup();
  let release!: (value?: unknown) => void;
  const held = new Promise(go => (release = go));
  const page = await openInBrowser({ state: 'ready', setup: true }, { tools: { voice_setup: async (inputs: any) => (inputs.act === 'state' && (await held), done.tool(inputs)) } });
  await settle();
  assert.doesNotMatch(page.seen(), /Voice is ready/, 'the ready page does not flash before the summary');
  release();
  await settle();
  await settle();
  assert.match(page.seen(), /Voice setup/);
  assert.doesNotMatch(page.seen(), /Voice is ready/);
});

test('GRIM-326: the QR and Wisp settings buttons each close their popover on a second press', async () => {
  const pc = await openInBrowser(listening());
  for (const [label, id] of [['Remote', 'multiplayer'], ['Wisp settings', 'wisp-settings']]) {
    await pc.press(label);
    const pop = pc.page.getElementById(id);
    assert.equal(pop.matches(':popover-open'), true, `${label} opens`);
    await pressAgain(pc.find(label), pop);
    assert.equal(pop.matches(':popover-open'), false, `${label} closes on a second press`);
    pc.find(label).onclick({ detail: 1, preventDefault() {} });
    await settle();
    assert.equal(pop.matches(':popover-open'), true, `${label} opens again on a third`);
    pop.hidePopover();
  }
});

test("incantation C28, GRIM-326: the pop-out link sits in the band beside the mic's state, on the page in the Browser pane alone, and its press calls voice_popout", async () => {
  const plain = await openInBrowser(listening());
  assert.equal(plain.page.body.all().some((node: any) => node.getAttribute?.('class') === 'popout'), false, 'none outside the pane');
  const pane = await openInBrowser(listening({ inPane: true }));
  const calls: any[] = [];
  pane.app.tools.voice_popout = (inputs: any) => (calls.push(inputs), { data: { said: 'Opening this page in your browser.' } });
  const link = pane.page.body.all().find((node: any) => node.getAttribute?.('class') === 'popout');
  assert.equal(link.getAttribute('aria-label'), 'Open in your browser');
  assert.equal(link.getAttribute('title'), 'Open in your browser', 'its tip');
  assert.ok(link.kids.some((node: any) => node.tag === 'svg'), 'the box-and-arrow sign, no words');
  assert.equal(link.parent.kids.at(-1), link, 'inline, right after the mic text');
  assert.match(link.parent.textContent, /^The mic is open $/);
  link.onclick({ detail: 1, preventDefault() {} });
  await settle();
  assert.deepEqual(calls, [{}]);
});

// Holds incantation C55.
test('GRIM-342, GRIM-878: on the PC\'s page the creature sleeps when the voice is muted, and goes on with the room when only the mic is', async () => {
  const lookOf = async (given: any) => (await openPage(on({ mic: given }))).page.getElementById('creature').getAttribute('data-look');
  assert.equal(await lookOf(mic('muted')), 'listening', 'an older listener gives no word of the room\'s');
  for (const room of ['listening', 'hearing', 'thinking', 'working', 'speaking']) assert.equal(await lookOf({ ...mic('muted'), room }), room);
  assert.equal(await lookOf({ ...mic('muted', 'muted'), room: 'speaking' }), 'muted', 'both muted');
  const asleep = await openPage(on({ mic: mic('listening', 'muted') }));
  assert.equal(asleep.page.getElementById('creature').getAttribute('data-look'), 'muted', 'the voice muted puts it to sleep');
});

// GRIM-429 S3.3 and S3.3a: Debug mode, a switch in Wisp settings and a badge, on every page.

// Holds incantation C128.
test('GRIM-429 claim 12: the Debug mode switch reads and writes debugTrace in Wisp settings on the PC, with its line and, while on, a banner', async () => {
  let wispState = { installed: true, name: 'Wisp', preset: 'wisp', cues: ['One sec.'], customCues: [], nameGatedCues: true, proactiveGroup: false, debugTrace: false };
  const calls: any[] = [];
  const { page, app, press } = await openInBrowser(listening({ wisp: wispState }));
  app.tools.voice_settings = (inputs: any) => {
    calls.push(inputs);
    wispState = { ...wispState, ...inputs };
    return { data: { wisp: wispState } };
  };
  await press('Wisp settings');
  const pop = page.getElementById('wisp-settings');
  const debugSwitch = () => pop.all().find((n: any) => n.getAttribute('role') === 'switch' && n.getAttribute('aria-labelledby') === 'wisp-debug-label');
  assert.equal(page.getElementById('wisp-debug-label').textContent, 'Debug mode');
  assert.match(pop.textContent, /Keeps the words heard, guests’ words included, on this computer\./);
  assert.equal(debugSwitch().getAttribute('aria-checked'), 'false');
  assert.equal(pop.querySelector('.debug-on'), null, 'no banner while it is off');
  debugSwitch().onclick();
  await settle();
  assert.deepEqual(calls.at(-1), { debugTrace: true });
  assert.equal(debugSwitch().getAttribute('aria-checked'), 'true');
  assert.equal(pop.querySelector('.debug-on').textContent, 'Debug mode is on: the words heard in this room are being kept on this computer.');
  debugSwitch().onclick();
  await settle();
  assert.deepEqual(calls.at(-1), { debugTrace: false });
  assert.equal(pop.querySelector('.debug-on'), null);
});

// Holds incantation C128.
test('GRIM-724: a phone opens the Wisp settings, previews a cue and switches Debug mode and the group rules, which name the host\'s computer', async () => {
  const page = await openWithMic({ answers: { voice_view: ON_WITH_WISP, voice_settings: { data: { wisp: WISP, previewed: true } }, voice_multiplayer: { data: { isOn: true, controls: true, link: 'https://192.168.1.23:47613/', code: 'ABCD-EFGH', joined: [] } } } });
  await page.passed(3000);
  await page.press('Wisp settings');
  await settle();
  const pop = page.page.getElementById('wisp-settings');
  assert.equal(pop.isOpen, true);
  await pressIn(pop, 'Preview cue');
  assert.deepEqual({ ...page.calls('voice_settings').at(-1).body.inputs }, { preview: 'One sec.' });
  assert.match(pop.textContent, /Previewed “One sec\.” at the computer\./);
  assert.match(pop.textContent, /guests’ words included, on the host’s computer\./);
  const switchOf = (root: any, label: string) => root.all().find((n: any) => n.getAttribute('role') === 'switch' && n.getAttribute('aria-labelledby') === label);
  switchOf(pop, 'wisp-debug-label').onclick();
  await settle();
  assert.deepEqual({ ...page.calls('voice_settings').at(-1).body.inputs }, { debugTrace: true });
  await page.press('Remote');
  await settle();
  switchOf(popOf(page.page), 'group-proactive-label').onclick();
  await settle();
  assert.deepEqual({ ...page.calls('voice_settings').at(-1).body.inputs }, { proactiveGroup: true });
});

// Holds incantation C128.
test('GRIM-429 claim 18: while debug mode is on, a phone\'s page shows a Debug mode badge beside the status word, and none while it is off', async () => {
  for (const debug of [true, false]) {
    const view = { ...on({ heard: '', mic: mic('listening') }), host: 'the owner', ...(debug && { debug: true }) };
    const { page, field, submit } = await openOnPhone('#join=ABCD-EFGH', view);
    field('join-person').value = 'Maya';
    await submit();
    await settle();
    const badge = page.getElementById('page').querySelector('.debug-badge');
    if (!debug) {
      assert.equal(badge, null);
      continue;
    }
    assert.equal(badge.textContent, 'Debug mode');
    assert.equal(badge.parent.getAttribute('class'), 'row', 'in the status word\'s row');
    assert.match(badge.getAttribute('title'), /words heard are being kept/);
  }
});

test('GRIM-429 claim 18: the PC\'s page in the browser shows the badge too while debug mode is on', async () => {
  const { page } = await openInBrowser(listening({ debug: true }));
  assert.equal(page.getElementById('page').querySelector('.debug-badge').textContent, 'Debug mode');
});

// Holds incantation C115.
test('GRIM-624 claim 14: the page shows who is in the room with app and state, and each line under its speaker, on a phone too', async () => {
  const inRoom = [{ name: 'Wispy', app: 'claude-code' }, { name: 'Chef', app: 'codex', is: 'answering' }];
  const lines = [{ from: 'mic', who: 'You', to: 'Chef', text: 'How is the build?' }, { from: 'chat', who: 'Chef', joined: true, text: 'It is green.' }];
  const rows = (page: any) => page.getElementById('page').querySelector('.in-room');
  const plain = await openInBrowser(listening());
  assert.equal(rows(plain.page), null, 'claim 1: nothing with one chat');
  const { page } = await openInBrowser(listening({ inRoom, lines }));
  assert.match(rows(page).textContent, /^Wispy · Claude CodeChef · Codex · answering$/);
  assert.match(page.getElementById('said').textContent, /You.*to Chef.*How is the build\?.*Chef.*It is green\./);
  const gone = await openInBrowser(listening({ inRoom: [inRoom[0], { ...inRoom[1], is: 'gone' }] }));
  assert.match(rows(gone.page).textContent, /Chef · Codex · can’t be reached$/);
  const busy = await openInBrowser(listening({ inRoom: [inRoom[0], { ...inRoom[1], is: 'busy' }] }));
  assert.match(rows(busy.page).textContent, /Chef · Codex · busy$/);

  const others = [...inRoom, { name: 'Sous', app: 'antigravity' }, { name: 'Zed', app: 'another-app' }];
  const phone = await openOnPhone('#join=ABCD-EFGH', { ...on({ heard: '', mic: mic('listening') }), host: 'the owner', inRoom: others, lines });
  phone.field('join-person').value = 'Maya';
  await phone.submit();
  await settle();
  assert.match(rows(phone.page).textContent, /^Wispy · Claude CodeChef · Codex · answeringSous · AntigravityZed · another app$/);
});

// --- the list of chats in the popup (GRIM-749) ---

const WISPY = { name: 'Wispy', app: 'claude-code', isRoom: true, title: 'Harbour site', folder: 'harbour' };
const CHEF = { name: 'Chef', app: 'codex', is: 'busy', title: '<b>docs</b>', folder: 'harbour' };
const WORKER = { id: 'b'.repeat(32), title: 'build-12', app: 'antigravity' };
const chatsOf = (page: any) => popOf(page).querySelector('.chats');
const buttonIn = (page: any, label: string) => popOf(page).all().find((node: any) => node.tag === 'button' && node.getAttribute('aria-label') === label);
const HEARS = "What is said here goes to each chat's AI provider, and may also reach devices and browsers signed in to that account.";

// Holds incantation C124, incantation C129.
test('GRIM-749 claims 12 and 17: the popup lists who is in and who can join, as text, whether the phone room is on or off, and asks only while it is open', async () => {
  const { server, page, press, passed, callsOf } = await openInBrowser(listening(), { hasIntervals: true });
  server.chats = { data: { chats: [WISPY, CHEF, { name: 'Pippa', app: 'claude-code', is: 'gone' }], canJoin: [WORKER] } };
  await passed(11_000);
  assert.equal(callsOf('voice_chats').length, 0);
  await press('Remote');
  await settle();
  const seen = `Chats3Harbour siteWispy · this chat · Claude Code · harbour<b>docs</b>Chef · Codex · busy · harbourRemovePippaClaude Code · can’t be reached${HEARS}Can joinbuild-12AntigravityAdd`;
  assert.equal(chatsOf(page).textContent, seen);
  assert.ok(!popOf(page).all().some((node: any) => node.tag === 'b'), 'a name is no markup');
  assert.equal(callsOf('voice_chats').length, 1);
  await passed(5000);
  assert.equal(callsOf('voice_chats').length, 2);
  await pressIn(popOf(page), 'switch');
  assert.equal(chatsOf(page).textContent, seen, 'the same with the phone room on');
  popOf(page).hidePopover();
  const before = callsOf('voice_chats').length;
  await passed(11_000);
  assert.equal(callsOf('voice_chats').length, before);
  server.view = { state: 'ready' };
  popOf(page).showPopover();
  await passed(5000);
  assert.ok(!chatsOf(page), 'voice is off');
});

test('GRIM-749: Add and Remove send the id and the name, one press at a time, their answer is the new list, and a look from before the press changes nothing', async () => {
  const { server, page, press, passed, callsOf, app } = await openInBrowser(listening(), { hasIntervals: true });
  server.chats = { data: { chats: [WISPY], canJoin: [WORKER] } };
  await press('Remote');
  await settle();
  const held: { inputs: any; done: (answer: unknown) => void }[] = [];
  app.tools.voice_chats = (inputs: any) => new Promise(done => held.push({ inputs, done }));
  await passed(5000);
  const look = held.shift()!;
  buttonIn(page, 'Add build-12, Antigravity, to the voice room').onclick({ detail: 1 });
  await settle();
  assert.match(chatsOf(page).textContent, /build-12AntigravityAdding$/);
  buttonIn(page, 'Add build-12, Antigravity, to the voice room').onclick({ detail: 1 });
  await settle();
  assert.deepEqual(held.map(one => one.inputs), [{ add: WORKER.id }], 'a second press waits for the first');
  held.shift()!.done({ data: { chats: [WISPY, CHEF], canJoin: [] } });
  await settle();
  look.done({ data: { chats: [WISPY], canJoin: [WORKER] } });
  await settle();
  assert.match(chatsOf(page).textContent, /^Chats2.*Can joinNo other chat can join now\.$/);
  buttonIn(page, 'Remove Chef from the voice room').onclick({ detail: 1 });
  await settle();
  assert.match(chatsOf(page).textContent, /busy · harbourRemoving/);
  assert.deepEqual(held[0].inputs, { remove: 'Chef' });
  held.shift()!.done({ refused: 'Refused: it did not go.\nNEXT: Stop voice.' });
  await settle();
  assert.match(chatsOf(page).textContent, /it did not go\. Stop voice\.$/);
  assert.deepEqual(held.map(one => one.inputs), [{}], 'and it looks again at once');
  assert.ok(callsOf('voice_chats').length > 0);
});

// Holds incantation C124, incantation C130.
test('GRIM-749: with three chats in, or no service that can add one, the list says why and what to do, and Add sends nothing', async () => {
  const { server, page, press, passed, callsOf } = await openInBrowser(listening(), { hasIntervals: true });
  const three = ['Chef', 'Pippa', 'Trevor'].map(name => ({ name, app: 'codex', title: name.toLowerCase() }));
  server.chats = { data: { chats: [WISPY, ...three], canJoin: [WORKER] } };
  await press('Remote');
  await settle();
  // One name twice, as a listener could report it: each look draws each chat once.
  const others = server.chats;
  server.chats = { data: { chats: [WISPY, CHEF, { ...CHEF, is: 'gone' }], canJoin: [] } };
  for (let looks = 0; looks < 3; looks++) await passed(5000);
  assert.equal(chatsOf(page).textContent.match(/Chef/g).length, 2);
  server.chats = others;
  await passed(5000);
  assert.match(chatsOf(page).textContent, /AddThree chats are in\. Remove one to add another\.$/);
  const add = buttonIn(page, 'Add build-12, Antigravity, to the voice room');
  assert.equal(add.getAttribute('aria-disabled'), 'true');
  add.onclick({ detail: 1 });
  await settle();
  assert.ok(callsOf('voice_chats').every(({ add: id }: any) => id === undefined));
  // One that can't be reached leaves its place free. The page has room for as many as there are voices.
  server.chats = { data: { chats: [WISPY, ...ROOM_VOICES.slice(1).map((name, n) => ({ name, app: 'codex', ...(n === 0 && { is: 'gone' }) }))], canJoin: [WORKER] } };
  await passed(5000);
  assert.equal(buttonIn(page, 'Add build-12, Antigravity, to the voice room').getAttribute('aria-disabled'), null);
  for (const [why, says] of [['no-service', /Can joinBrigade is not running, so no chat can be added\. Open a chat that has the grimoire plugin\.$/], ['version', /Restart Brigade: ask for it in a chat that has the grimoire plugin\.$/], ['late', /looks again by itself\.$/]] satisfies [string, RegExp][]) {
    server.chats = { data: { chats: [WISPY], canJoin: [], why } };
    await passed(5000);
    assert.match(chatsOf(page).textContent, says);
  }
  server.chats = { refused: 'Voice runs in another app.' };
  await passed(5000);
  assert.ok(!chatsOf(page), 'claim 16: no list while another app runs voice');
});

// Holds incantation C124.
test('GRIM-749 claims 12 and 13: a phone and the page in an app have the same list, with Add and Remove', async () => {
  const list = { chats: [WISPY, CHEF], canJoin: [WORKER] };
  const phone = await openOnPhone('#join=ABCD-EFGH', { ...on({ heard: '', mic: mic('listening') }), host: 'the owner' }, { voice_multiplayer: { data: { isOn: true, joined: [] } }, voice_chats: { data: list } });
  phone.field('join-person').value = 'Maya';
  await phone.submit();
  await settle();
  phone.page.getElementById('multiplayer-button').onclick({});
  await settle();
  buttonIn(phone.page, 'Add build-12, Antigravity, to the voice room').onclick({ detail: 1 });
  await settle();
  buttonIn(phone.page, 'Remove Chef from the voice room').onclick({ detail: 1 });
  await settle();
  assert.deepEqual(phone.sent.filter(one => one.body?.tool === 'voice_chats').map(one => one.body.inputs).filter(inputs => Object.keys(inputs).length > 0), [{ add: WORKER.id }, { remove: 'Chef' }]);

  const frame = await started({ hasIntervals: true });
  frame.server.chats = list;
  await frame.passed(5000);
  assert.equal(frame.callsOf('voice_chats').length, 0);
  frame.find('Remote').onclick({ detail: 1 });
  await settle();
  assert.match(chatsOf(frame.page).textContent, /^Chats2Harbour siteWispy.*build-12AntigravityAdd$/);
  buttonIn(frame.page, 'Add build-12, Antigravity, to the voice room').onclick({ detail: 1 });
  await settle();
  assert.deepEqual(frame.callsOf('voice_chats').at(-1), { tool: 'voice_chats', key: KEY, add: WORKER.id });
});

// --- the drops (GRIM-587; the claims are those of the GRIM-575 spec) ---

// Holds incantation C86.
test('GRIM-575 claim 9: after its socket closes the phone is hearing again with no press, the same take goes on and sends nothing it heard between, and after 2 minutes without a line the mic is closed', async () => {
  const page = await openWithMic();
  await page.click("Use this phone's mic");
  page.frame();
  assert.equal(page.sockets[0].sent.length, 1);
  await page.drop();
  assert.match(page.seen(), /This phone is reconnecting/);
  page.frame();
  await page.passed(999);
  assert.equal(page.sockets.length, 1);
  await page.passed(1);
  assert.equal(page.sockets[1].url, 'wss://192.168.1.23:47613/socket');
  assert.deepEqual([page.mic.asked.length, page.mic.stopped, page.calls('phone_take').length], [1, 0, 2], 'the same stream, taken again');
  assert.equal(page.sockets[1].sent.length, 0, 'nothing from while the line was down');
  page.frame();
  assert.equal(page.sockets[1].sent.length, 1);
  assert.doesNotMatch(page.seen(), /reconnecting/);

  page.server.isDown = true;
  await page.drop();
  assert.match(page.seen(), /This phone is reconnectingMute the mic/);
  // Each try after 1, 2, 4 and 8 seconds, then every 15; each is sent twice.
  const from = page.tickets();
  for (const [wait, tried] of [[1000, 1], [2000, 2], [4000, 3], [8000, 4], [15_000, 5], [15_000, 6]]) {
    await page.passed(wait - 1);
    assert.equal(page.tickets() - from, (tried - 1) * 2);
    await page.passed(1);
    assert.equal(page.tickets() - from, tried * 2);
  }
  await page.turnTo(true);
  await page.turnTo(false);
  assert.equal(page.tickets() - from, 14, 'back in front it tries at once');
  await page.passed(74_000);
  assert.equal(page.mic.stopped, 0);
  await page.passed(1000);
  assert.equal(page.mic.stopped, 1);
  assert.equal(page.locks.at(-1).released, true, 'the screen may sleep again');
  assert.ok(page.micButton(), 'talking again takes a press');
  page.server.isDown = false;
  await page.backOnline();
  assert.equal(page.sockets.at(-1).url, 'wss://192.168.1.23:47613/listen', 'it hears again at once, online, with no mic');
  assert.equal(page.calls('phone_take').length, 2);
});

// Holds incantation C86.
test('GRIM-575 claim 9: a take that gets no answer, or a line lost again while it is out, is tried again, and back online a hung call is not waited for', async () => {
  const page = await openWithMic();
  await page.click("Use this phone's mic");
  page.server.fails = ['phone_take'];
  await page.drop();
  await page.passed(1000);
  assert.equal(page.mic.stopped, 0, 'the mic stays');
  page.server.fails = [];
  page.server.hangs = ['phone_take'];
  await page.passed(2000);
  const sockets = page.sockets.length;
  await page.drop();
  await page.passed(5000);
  page.server.hangs = [];
  // With no `online` and no return to the front: the try that found the page busy is still due.
  await page.passed(45_000);
  assert.ok(page.sockets.length > sockets, 'it tried again');
  assert.equal(page.mic.stopped, 0);
  assert.doesNotMatch(page.seen(), /reconnecting/);

  page.server.hangs = ['/ticket'];
  await page.drop();
  await page.passed(1000);
  page.server.hangs = [];
  const before = page.sockets.length;
  await page.backOnline();
  assert.equal(page.sockets.length, before + 1, 'the hung ticket was sent again at once');
});

// Holds incantation C87.
test('GRIM-575 claim 10: after the room closed or voice ended, also one the phone missed, neither its sound nor its mic comes back without a press', async () => {
  // The word of the computer, then a line missed: another mark than before. A second page's takeover is the same.
  const ended = (page: any) => page.sockets[0].onmessage({ data: JSON.stringify({ ended: true }) });
  for (const miss of [
    ended,
    (page: any) => page.sockets[0].onmessage({ data: JSON.stringify({ replaced: true }) }),
    async (page: any) => {
      page.server.mark = 'room.';
      await page.drop();
    },
    async (page: any) => {
      page.server.mark = 'another.voice';
      await page.drop();
    },
  ]) {
    const page = await openWithMic();
    await page.click("Use this phone's mic");
    await miss(page);
    await page.passed(60_000);
    assert.equal(page.sockets.length, 1, 'no new socket');
    assert.equal(page.mic.stopped, 1);
    assert.ok(page.micButton());
    assert.doesNotMatch(page.seen(), /reconnecting/);
    if (miss !== ended) assert.match(page.seen(), /Mic off: the line was lost/);
    assert.equal(page.popup(), undefined);
  }
  // The computer stopped hearing the phone, and the voice is another: going on to hear takes a press too.
  const page = await openWithMic();
  await page.click("Use this phone's mic");
  page.server.mark = 'another.voice';
  page.sockets[0].onmessage({ data: JSON.stringify({ dropped: true }) });
  for (let i = 0; i < 6; i++) await settle();
  assert.equal(page.sockets.length, 1);
});

// Holds incantation C88.
test('GRIM-575 claim 11: failed calls never end the phone\'s page, and come further apart', async () => {
  const page = await openWithMic({ answers: { voice_view: { data: { state: 'on', mic: { word: 'listening', voice: 'on', digits: '0'.repeat(24) }, heard: '', said: [], missed: [], notices: [] } } } });
  await page.passed(2000);
  page.server.isDown = true;
  await page.passed(10_000);
  const looks = () => page.calls('voice_view').length + page.calls('voice_next').length;
  const before = looks();
  await page.passed(60_000);
  // One every 5 seconds, each tried once more.
  assert.ok(looks() - before >= 20 && looks() - before <= 26, String(looks() - before));
  assert.doesNotMatch(page.seen(), /This page has ended/);
});

// Holds incantation C88.
test('GRIM-711: a phone whose key the computer refuses gets Join in place of the page, just opened or in the room, and goes on once it joined', async () => {
  const on = { data: { state: 'on', mic: { word: 'listening', voice: 'on', digits: '0'.repeat(24) }, heard: '', said: [], missed: [], notices: [] } };
  const leaves = async (page: any) => { await page.press('Leave the room'); for (let i = 0; i < 4; i++) await settle(); };
  // `before` is what the phone did while it was still joined, or missing for one whose first call is refused.
  for (const before of [
    undefined,
    (page: any) => page.click("Use this phone's mic"),
    // The door's own Join asks for a name alone, as the key was still good.
    leaves,
  ]) {
    const page = await openWithMic({ answers: { voice_view: on, join: { key: 'n'.repeat(22), isGuest: false } }, isUnjoined: !before });
    if (before) {
      await page.passed(3000);
      await before(page);
    }
    if (before && before !== leaves) await page.settings();
    page.server.isUnjoined = true;
    await page.passed(10_000);
    const forms = page.page.body.all().filter((node: any) => node.tag === 'form');
    assert.equal(forms.length, 1, 'one Join, however many calls were refused');
    assert.ok(page.page.getElementById('join-code'), 'it asks for the code');
    assert.doesNotMatch(page.page.body.textContent, /This page has ended|incantation browser|lost its line/);
    assert.equal(page.page.getElementById('wisp-settings').matches(':popover-open'), false, 'nothing lies over Join');
    assert.equal(page.mic.open.size, 0);
    assert.equal(page.kept.has('key'), false);
    const asked = page.sent.length;
    await page.passed(60_000);
    assert.equal(page.sent.length, asked, 'nothing is asked before it joined');
    page.server.isUnjoined = false;
    await page.join();
    assert.equal(page.page.body.all().some((node: any) => node.tag === 'form'), false);
    assert.equal(page.kept.get('key'), 'n'.repeat(22));
    assert.equal(page.mic.open.size, 1, 'Join took the mic');
    assert.match(page.seen(), /The mic is open/);
    const looks = page.calls('voice_view').length;
    await page.passed(3000);
    assert.ok(page.calls('voice_view').length > looks, 'the page looks again');
  }
});

test('GRIM-711: calls refused together show one Join, and one refused after the phone joined again leaves its new key', async () => {
  const on = { data: { state: 'on', mic: { word: 'listening', voice: 'on', digits: '0'.repeat(24) }, heard: '', said: [], missed: [], notices: [] } };
  const page = await openWithMic({ answers: { voice_view: on, join: { key: 'n'.repeat(22), isGuest: false } } });
  await page.passed(3000);
  const forms = () => page.page.body.all().filter((node: any) => node.tag === 'form').length;
  page.server.holds = true;
  await page.passed(3000);
  assert.equal(page.server.held.length, 2, 'the page has its two calls out');
  const [first, late] = page.server.held.splice(0);
  page.server.holds = false;
  page.server.isUnjoined = true;
  first();
  await settle();
  assert.equal(forms(), 1);
  page.server.isUnjoined = false;
  await page.join();
  page.server.isUnjoined = true;
  late();
  await Promise.resolve();
  await Promise.resolve();
  page.server.isUnjoined = false;
  await settle();
  assert.equal(forms(), 0);
  assert.equal(page.kept.get('key'), 'n'.repeat(22));
  const asked = ['voice_view', 'voice_next'].map(tool => page.calls(tool).length);
  await page.passed(5000);
  for (const [n, tool] of ['voice_view', 'voice_next'].entries()) assert.ok(page.calls(tool).length > asked[n], `${tool} goes on`);
});

// Holds incantation C88.
test('GRIM-711: a phone whose ticket is refused gets Join too, and a room that is off takes no key and shows no Join', async () => {
  const page = await openWithMic();
  await page.passed(3000);
  page.server.isUnjoined = true;
  await page.click("Use this phone's mic");
  assert.ok(page.page.getElementById('join-code'));
  assert.equal(page.popup(), undefined);
  assert.equal(page.mic.open.size, 0);
  assert.equal(page.page.getElementById('wisp-settings').matches(':popover-open'), false, 'nothing lies over Join');
  const off = await openWithMic();
  await off.passed(3000);
  off.server.isOff = true;
  await off.passed(10_000);
  assert.ok(!off.page.getElementById('join-code'), 'no Join');
  assert.equal(off.kept.get('key'), 'k'.repeat(22));
});

// Holds incantation C88.
test('GRIM-711: a tab whose phone joined in another tab takes that key, with no second Join', async () => {
  const on = { data: { state: 'on', mic: { word: 'listening', voice: 'on', digits: '0'.repeat(24) }, heard: '', said: [], missed: [], notices: [] } };
  const page = await openWithMic({ answers: { voice_view: on } });
  await page.passed(3000);
  await page.joinElsewhere('n'.repeat(22));
  assert.equal(page.loads.again, 0, 'a page in use is not loaded again');
  await page.click("Use this phone's mic");
  await page.passed(3000);
  assert.ok(!page.page.getElementById('join-code'), 'no Join');
  assert.equal(page.kept.get('key'), 'n'.repeat(22));
  assert.match(page.seen(), /The mic is open/, 'the press went on with the new key');
  const waiting = await openWithMic({ isUnjoined: true });
  await waiting.passed(3000);
  assert.ok(waiting.page.getElementById('join-code'));
  assert.equal(waiting.loads.again, 0);
  await waiting.joinElsewhere('n'.repeat(22));
  assert.equal(waiting.loads.again, 1, 'its Join gives way to the page');
});

test('GRIM-724: a joined phone\'s page has the room\'s button while voice is off too, whatever kept it off', async () => {
  for (const state of ['ready', 'over', 'elsewhere', 'guard']) {
    const { page, submit } = await openOnPhone('#join=ABCD-EFGH', { state, guard: 'Not set up.' }, { voice_multiplayer: { data: { isOn: true, controls: true, joined: [{ person: 'Maya', phone: 'Pixel', ref: '0123456789abcdef' }] } } });
    await submit();
    await settle();
    page.getElementById('multiplayer-button').onclick({});
    await settle();
    assert.match(popOf(page).textContent, /MayaPixelRemove/, state);
  }
});

// Holds incantation C88.
test('GRIM-711: with the room off or the computer silent, a phone says so in its own words', async () => {
  const on = { data: { state: 'on', mic: { word: 'listening', voice: 'on', digits: '0'.repeat(24) }, heard: '', said: [], missed: [], notices: [] } };
  for (const [fails, says] of [['isOff', /The room is off\./], ['isDown', /The computer does not answer\./]] as const) {
    const page = await openWithMic({ answers: { voice_view: on } });
    await page.passed(3000);
    page.server[fails] = true;
    await page.passed(30_000);
    assert.match(page.seen(), says);
    assert.doesNotMatch(page.seen(), /Brigade service|mic band|in the chat/);
    page.server[fails] = false;
    await page.passed(30_000);
    assert.doesNotMatch(page.seen(), says, 'it goes on by itself');
  }
});

// Holds incantation C89.
test('GRIM-575 claim 12: the page never has more than two calls open at once, a ticket included', async () => {
  const page = await openWithMic({ answers: { voice_view: { data: on({ heard: '', mic: mic('listening') }) } } });
  page.server.holds = true;
  await page.passed(3000);
  await page.click("Use this phone's mic");
  page.page.getElementById('multiplayer-button').onclick({});
  assert.equal(page.server.most, 2);
  page.server.holds = false;
  for (let i = 0; i < 10; i++) {
    for (const go of page.server.held.splice(0)) go();
    await settle();
  }
  assert.equal(page.tickets(), 1, 'the ticket waited its turn and went');
  assert.equal(page.server.most, 2);
  const joining = await openWithMic({ joined: false });
  joining.server.failsOnce = '/join';
  await joining.join();
  assert.equal(joining.sent.filter(one => one.path === '/join').length, 1, 'a join is not');
});

// Holds incantation C90.
test('GRIM-575 claim 13: while the phone is in the room and in front the page holds a wake lock, and asks again when it comes back', async () => {
  const page = await openWithMic();
  assert.equal(page.locks.length, 0);
  await page.click("Use this phone's mic");
  assert.deepEqual(page.locks.map(lock => [lock.type, lock.released]), [['screen', false]]);
  await page.turnTo(true);
  page.locks[0].released = true; // The browser lets it go as the page leaves the front.
  await page.turnTo(false);
  assert.equal(page.locks.at(-1).released, false);
  assert.equal(page.locks.length, 2);
  page.sockets[0].onmessage({ data: JSON.stringify({ ended: true }) });
  await settle();
  assert.equal(page.locks.at(-1).released, true);
});

// Holds incantation C17.
test('GRIM-779: a line that the computer stops or lowers before the page has decoded it stays silent, or starts low', async () => {
  const page = await openWithMic();
  await page.click("Use this phone's mic");
  const [socket] = page.sockets;
  const before = page.audio.gains.length;
  socket.onmessage({ data: lineDown(7, 'RIFF') });
  socket.onmessage({ data: JSON.stringify({ stop: 7 }) });
  socket.onmessage({ data: lineDown(9, 'bad') });
  socket.onmessage({ data: JSON.stringify({ stop: 9 }) });
  socket.onmessage({ data: lineDown(8, 'RIFF') });
  socket.onmessage({ data: JSON.stringify({ level: 8, db: -12, ms: 50 }) });
  await settle();
  assert.equal(page.audio.sources.filter((source: any) => source.started).length, 1, 'only the line that was not stopped');
  assert.ok(!socket.sent.some((sent: unknown) => String(sent).includes('failed')), 'and a stopped line that could not be decoded is not reported');
  assert.ok(page.audio.gains.slice(before).some(({ ramps }: any) => ramps.some(([kind, value]: any) => kind === 'ramp' && value === 10 ** (-12 / 20))), 'lowered');
});

// --- the creature over other apps, and a mic that gives only silence (GRIM-805) ---

const viewOn = (word: string, more = {}) => ({ data: { state: 'on', mic: { word, voice: 'on', digits: '0'.repeat(24) }, heard: '', said: [], missed: [], notices: [], ...more } });

/** What Wisp settings has to float the creature: the button, or undefined. They stand beside the page, not in it. */
const floatButton = (page: any) => page.page.getElementById('float-button');
/** What that button says in Wisp settings, opened for a look. */
async function floatSays(page: any) {
  await page.press('Wisp settings');
  await settle();
  const says = floatButton(page).textContent;
  page.page.getElementById('wisp-settings').hidePopover();
  return says;
}
/** Opens Wisp settings and presses that button, which closes them again. */
async function pressFloat(page: any) {
  await page.press('Wisp settings');
  const pop = page.page.getElementById('wisp-settings');
  assert.ok(pop.matches(':popover-open'));
  floatButton(page).onclick({ detail: 1, preventDefault() {} });
  for (let i = 0; i < 4; i++) await settle();
  assert.equal(pop.matches(':popover-open'), false, 'a press closes the settings');
}
/** A browser that can float a video, with a graphics card or none: what the window shows is kept as the words drawn, newest last. */
function floatingBrowser(hasCard = false) {
  const seen = { words: [] as string[], parts: 0, pictures: 0, asked: 0, actions: new Map<string, any>(), isMicOn: undefined as boolean | undefined, tracks: [] as any[], refuses: false, video: undefined as any };
  const gl = new Proxy({ isContextLost: () => false, getParameter: () => 'a graphics card' }, { get: (card: any, name) => card[name] ?? (() => ({})) });
  const around = (window: any) => {
    const { document } = window;
    const make = document.createElement;
    const board = () => ({
      fillRect() {}, clearRect() {}, drawImage: (source: any) => source.hasCard && seen.pictures++, save() {}, restore() {}, scale() {}, translate() {}, beginPath() {}, arc() {}, fill: () => seen.parts++,
      createRadialGradient: () => ({ addColorStop() {} }), getImageData: () => ({ data: [250, 250, 250, 255] }), fillText: (word: string) => seen.words.push(word),
    });
    const leave = async () => {
      document.pictureInPictureElement = null;
      for (const act of seen.video.listeners.get('leavepictureinpicture')) act({});
    };
    document.pictureInPictureEnabled = true;
    document.exitPictureInPicture = leave;
    document.createElement = (tag: string) => {
      const node = make(tag);
      if (tag === 'canvas') {
        Object.assign(node, {
          getContext: (kind: string) => (kind === '2d' ? board() : hasCard ? (node.hasCard = true, gl) : null), getBoundingClientRect: () => ({ left: 0, top: 0, width: 360, height: 270 }),
          captureStream: () => { const track = { isStopped: false, stop() { track.isStopped = true; } }; seen.tracks.push(track); return { getTracks: () => [track] }; },
        });
      }
      if (tag === 'video') {
        seen.video = Object.assign(node, {
          play: async () => {},
          requestPictureInPicture: async () => {
            seen.asked++;
            if (seen.refuses) throw new Error('NotAllowedError');
            document.pictureInPictureElement = node;
          },
        });
      }
      return node;
    };
    Object.assign(window, {
      HTMLVideoElement: class { requestPictureInPicture() {} }, HTMLCanvasElement: class { captureStream() {} },
      devicePixelRatio: 2, performance: { now: () => window.Date.now() },
      matchMedia: () => ({ matches: false, addEventListener() {} }),
      getComputedStyle: () => ({ lineHeight: '19px', backgroundColor: 'white', color: 'black', fontFamily: 'sans-serif' }),
    });
    window.navigator.mediaSession = { setActionHandler: (name: string, act: any) => seen.actions.set(name, act), setMicrophoneActive: (isOn: boolean) => (seen.isMicOn = isOn) };
  };
  return { seen, around, leave: () => seen.video.page.exitPictureInPicture() };
}
const say = async (page: any, ...words: unknown[]) => {
  for (const data of words) page.audio.worklet.port.onmessage({ data });
  for (let i = 0; i < 4; i++) await settle();
};
const silence = (seconds: number) => Array<string>(seconds).fill('silent');
const loud = (level: number) => Int16Array.from({ length: 1600 }, (_, n) => (n % 2 ? level : -level)).buffer;
const sentSamples = (socket: any) => socket.sent.filter((one: unknown) => typeof one !== 'string').map((one: ArrayBuffer) => new Int16Array(one));

// Holds incantation C147.
test('GRIM-805: the worklet says silent after each second of exact zeros and sound at the first other sample, beats 24 times a second, and says none of it unasked', () => {
  const run = (options?: object) => {
    const { processor, posted } = worklet(48_000, options);
    const give = (value: number, samples: number) => { for (let at = 0; at < samples; at += 128) processor.process([[new Float32Array(128).fill(value)]]); };
    const words = () => posted.splice(0).filter(one => typeof one === 'string');
    return { give, words };
  };
  const { give, words } = run({ tells: true });
  give(0.0001, 48_000);
  const first = words();
  assert.equal(first[0], 'sound', 'a mic that works says so at its first sample');
  assert.deepEqual([first.filter(one => one === 'beat').length, first.length], [24, 25], 'the quietest room is no silence');
  give(0, 48_000 * 2);
  assert.equal(words().filter(one => one === 'silent').length, 2);
  give(0, 24_000);
  give(0.0001, 128);
  give(0, 47_000);
  assert.deepEqual(words().filter(one => one !== 'beat'), ['sound'], 'less than a second of zeros is no silence');
  const pc = run();
  pc.give(0, 96_000);
  assert.deepEqual(pc.words(), [], "the computer's page gets frames alone");
});

// Holds incantation C146.
test('GRIM-805: the button to float Wisp is there only where the browser can and while this phone holds the mic, and a press opens and closes the window', async () => {
  const cannot = await openWithMic({ answers: { voice_view: viewOn('listening') } });
  await cannot.click("Use this phone's mic");
  await cannot.passed(1000);
  await cannot.press('Wisp settings');
  assert.ok(!floatButton(cannot), 'no button where the browser cannot');
  const { seen, around, leave } = floatingBrowser();
  const page = await openWithMic({ answers: { voice_view: viewOn('listening', { wisp: { name: 'Pip' } }) }, around });
  await page.passed(1000);
  const pop = page.page.getElementById('wisp-settings');
  await page.press('Wisp settings');
  assert.ok(!floatButton(page), 'no button without the mic');
  await page.click("Use this phone's mic");
  await page.passed(1000);
  assert.ok(pop.matches(':popover-open'));
  assert.match(pop.textContent, /Float PipPip goes on hearing you.*stops when the phone is locked/, 'open settings follow the mic');
  pop.hidePopover();
  assert.doesNotMatch(page.seen(), /Float|goes on hearing/, 'nothing of it on the page');
  await pressFloat(page);
  await page.passed(300);
  assert.equal(seen.asked, 1);
  assert.equal(await floatSays(page), 'Close the window');
  await pressFloat(page);
  assert.equal(await floatSays(page), 'Float Pip');
  assert.ok(seen.tracks[0].isStopped);
  await pressFloat(page);
  await leave();
  await settle();
  assert.equal(await floatSays(page), 'Float Pip', 'closed from the window itself');
  seen.refuses = true;
  await pressFloat(page);
  assert.match(page.seen(), /did not open the window/, 'seen with the settings closed');
  seen.refuses = false;
  await pressFloat(page);
  assert.doesNotMatch(page.seen(), /did not open the window/);
  assert.equal(await floatSays(page), 'Close the window');
  page.sockets.at(-1).onmessage({ data: JSON.stringify({ ended: true }) });
  await settle();
  assert.equal(page.page.pictureInPictureElement, null, 'the window goes with the mic');
});

// Holds incantation C146.
test('GRIM-805: with the page hidden the window shows each state, drawn and asked for at the beat of the mic with no timer, and with no window the page asks for nothing', async () => {
  for (const hasCard of [true, false]) {
    const { seen, around, leave } = floatingBrowser(hasCard);
    const answers: Record<string, any> = { voice_view: viewOn('listening') };
    const page = await openWithMic({ answers, around });
    await page.click("Use this phone's mic");
    await page.passed(1000);
    await pressFloat(page);
    await page.turnTo(true);
    for (const word of ['hearing', 'thinking', 'working', 'speaking', 'listening']) {
      answers.voice_view = viewOn(word);
      page.audio.skew += 1000; // The clock goes on, and no timer runs.
      await say(page, 'beat');
      const before = [seen.pictures, seen.parts];
      page.audio.skew += 100;
      await say(page, 'beat');
      assert.equal(seen.words.at(-1), word[0]!.toUpperCase() + word.slice(1));
      assert.deepEqual([seen.pictures > before[0]!, seen.parts > before[1]!], [hasCard, !hasCard], `${word}: the creature is drawn, plainly where no card draws it`);
    }
    // The window's own mic button is this phone's mute, and its word goes on with the room.
    answers.voice_view = viewOn('speaking');
    assert.equal(seen.isMicOn, true);
    seen.actions.get('togglemicrophone')();
    for (let i = 0; i < 4; i++) await settle();
    await say(page, 'beat', loud(900));
    assert.equal(seen.words.at(-1), 'Speaking');
    assert.equal(seen.isMicOn, false);
    answers.voice_view = viewOn('listening');
    assert.ok(sentSamples(page.sockets[0]).at(-1).every((one: number) => one === 0));
    seen.actions.get('togglemicrophone')();
    for (let i = 0; i < 4; i++) await settle();
    await say(page, 'beat', loud(900));
    assert.deepEqual([seen.words.at(-1), seen.isMicOn, sentSamples(page.sockets[0]).at(-1)[1]], ['Listening', true, 900], 'and a second press unmutes');
    page.server.isDown = true;
    await page.drop();
    await say(page, 'beat');
    assert.equal(seen.words.at(-1), 'Reconnecting');
    await leave();
    const looks = page.calls('voice_view').length;
    page.audio.skew += 5000;
    await say(page, 'beat', 'beat');
    assert.equal(page.calls('voice_view').length, looks, 'closed, the hidden page looks at nothing');
  }
});

/** A phone that holds its mic, on a computer whose view says whether it hears it, as the real one does. */
async function holding(around?: (window: any) => void) {
  const it = { word: 'listening', page: undefined as any };
  const answers = {
    get voice_view() {
      const isMine = it.page !== undefined && it.page.calls('phone_take').length > it.page.calls('phone_leave').length;
      const view = viewOn(it.word);
      return { data: { ...view.data, phoneMic: { isMine } } };
    },
  };
  it.page = await openWithMic({ answers, ...(around && { around }) });
  await it.page.click("Use this phone's mic");
  await it.page.passed(1000);
  return it;
}
/** The mic gives `levels`, a frame each 100 ms, with the page's clock. Answers the levels of voice that went up, and the most frames in any second. */
async function talks(page: any, socket: any, levels: number[]) {
  const times: number[] = [];
  const send = socket.send;
  socket.send = (data: unknown) => { if (typeof data !== 'string') times.push(page.audio.skew); send.call(socket, data); };
  const before = sentSamples(socket).length;
  for (const level of levels) {
    page.audio.skew += 100;
    await say(page, loud(level));
  }
  socket.send = send;
  return { words: voiceOf(sentSamples(socket).slice(before)), most: Math.max(...times.map(from => times.filter(at => at >= from && at < from + 1000).length)) };
}
const voiceOf = (frames: Int16Array[]) => frames.map(one => Math.abs(one[0]!)).filter(level => level > 1);
const from = (first: number, count: number) => Array.from({ length: count }, (_, n) => first + n);

// Holds incantation C147.
test('GRIM-805: a hidden phone whose mic gives only zeros leaves after 5 seconds, 30 with the window open, and is heard again at the first sound with its first word whole', async () => {
  const { seen, around } = floatingBrowser();
  const { page } = await holding(around);
  const [socket] = page.sockets;
  assert.equal(page.audio.worklet.options.processorOptions.tells, true, 'the page asks its mic for the words');
  await say(page, ...silence(40));
  assert.equal(page.calls('phone_leave').length, 0, 'in front, a silent room is a silent room');
  await pressFloat(page);
  await page.turnTo(true);
  await say(page, ...silence(29), 'sound', ...silence(29));
  assert.equal(page.calls('phone_leave').length, 0, 'with the window open a filter that gives zeros in a quiet room does not make it leave');
  page.server.holds = true;
  await say(page, 'silent', 'sound');
  assert.deepEqual([page.calls('phone_leave').length, page.calls('phone_take').length], [1, 1], 'the take waits for the answer to the leave');
  await say(page, 'silent');
  page.server.holds = false;
  for (const answer of page.server.held.splice(0)) answer();
  for (let i = 0; i < 8; i++) await settle();
  await talks(page, socket, Array(40).fill(0)); // What waited has gone up.
  await say(page, 'sound', ...silence(30));
  const leaves = page.calls('phone_leave').length;
  page.audio.skew += 1000;
  await say(page, 'beat');
  await say(page, 'beat');
  assert.equal(seen.words.at(-1), 'No sound');
  // The computer's own words on the quiet, here and in its view, come too late to close the mic.
  socket.onmessage({ data: JSON.stringify({ dropped: true }) });
  const before = sentSamples(socket).length;
  await say(page, new ArrayBuffer(3200));
  assert.equal(page.mic.stopped, 0);
  assert.equal(sentSamples(socket).length, before, 'nothing goes up while the computer does not hear it');
  // Ten seconds and more are said while the computer is slow to answer the take.
  const takes = page.calls('phone_take').length;
  page.server.holds = true;
  await say(page, 'sound');
  await talks(page, socket, from(1001, 110));
  assert.equal(page.calls('phone_take').length, takes + 1);
  assert.equal(sentSamples(socket).length, before);
  page.server.holds = false;
  for (const answer of page.server.held.splice(0)) answer();
  for (let i = 0; i < 4; i++) await settle();
  const { words, most } = await talks(page, socket, from(2001, 260));
  assert.deepEqual(words, [...from(1001, 100), ...from(2001, 260)], 'the first ten seconds and all that follows, in order');
  assert.ok(most * 3200 < 64 * 1024, `${most} frames in one second`);
  // The listener skips frames of zeros, and its own gate has measured the room in the others before the first word comes.
  const sent = sentSamples(socket).slice(before);
  const gate = new Gate();
  const lead = Buffer.concat(sent.slice(0, sent.findIndex((one: Int16Array) => Math.abs(one[0]!) > 1)).map((one: Int16Array) => Buffer.from(one.buffer)));
  for (let at = 0; at + 960 <= lead.length; at += 960) {
    const frame = lead.subarray(at, at + 960);
    if (frame.some(byte => byte !== 0)) gate.frame(frame, at, null, false);
  }
  assert.notEqual(gate.floor, null, 'the lead-in is as long as the listener measures');
  // With no window the phone takes the mic away for good, so 5 seconds are enough, from when the page is left.
  await pressFloat(page);
  await say(page, ...silence(4));
  assert.equal(page.calls('phone_leave').length, leaves);
  await page.turnTo(false);
  await say(page, ...silence(4));
  await page.turnTo(true);
  await say(page, ...silence(4));
  assert.equal(page.calls('phone_leave').length, leaves, 'silence in front does not count');
  await say(page, 'silent');
  assert.equal(page.calls('phone_leave').length, leaves + 1);
});

// Holds incantation C147.
test('GRIM-805: a short word is kept when silence follows it before the computer hears the phone again, and the page shows what the chat does meanwhile', async () => {
  const it = await holding();
  const { page } = it;
  await page.turnTo(true);
  await say(page, ...silence(5));
  await page.turnTo(false);
  it.word = 'speaking';
  await page.passed(1000);
  assert.match(page.seen(), /^SpeakingThe mic gives no sound/);
  page.server.holds = true;
  await say(page, 'sound', loud(1001), loud(1002), 'silent');
  page.server.holds = false;
  for (const answer of page.server.held.splice(0)) answer();
  for (let i = 0; i < 4; i++) await settle();
  assert.deepEqual((await talks(page, page.sockets[0], from(2001, 40))).words.slice(0, 2), [1001, 1002]);
});

// Holds incantation C86.
// Holds incantation C147.
test('GRIM-805: a line lost while the mic is silent comes back with the phone still not listening, and what it heard with no line is not sent', async () => {
  const { page } = await holding();
  await page.turnTo(true);
  await say(page, ...silence(7));
  assert.equal(page.calls('phone_leave').length, 1);
  await page.drop();
  await say(page, 'silent');
  await page.turnTo(false);
  for (let i = 0; i < 4; i++) await settle();
  assert.equal(page.sockets.length, 2, 'the line is back');
  await page.passed(1000);
  assert.equal(page.calls('phone_take').length, 1, 'and the mic is not taken while it gives nothing');
  assert.match(page.seen(), /^No sound/);
  await page.passed(2000);
  assert.equal(page.mic.asked.length, 2, 'it is opened again as with no loss');
  // The same with sound coming back before the line does.
  await page.turnTo(true);
  await page.drop();
  await say(page, 'sound', loud(1001), loud(1002));
  await page.passed(1000);
  for (let i = 0; i < 4; i++) await settle();
  assert.equal(page.calls('phone_take').length, 2);
  assert.deepEqual((await talks(page, page.sockets.at(-1), from(2001, 40))).words[0], 2001);
  // And with the phone's sound made again meanwhile, so that another mic brings the first sound.
  await page.turnTo(true);
  await say(page, ...silence(5));
  assert.equal(page.calls('phone_leave').length, 2);
  page.server.isDown = true;
  await page.drop();
  const { worklet } = page.audio;
  page.audio.resumes = 'reject';
  page.audio.contexts.at(-1).fail();
  for (let i = 0; i < 8; i++) await settle();
  assert.notEqual(page.audio.worklet, worklet, 'the mic is another one');
  await say(page, 'sound');
  page.server.isDown = false;
  await page.backOnline();
  assert.equal(page.calls('phone_take').length, 3);
  assert.deepEqual((await talks(page, page.sockets.at(-1), from(3001, 40))).words[0], 3001);
});

// Holds incantation C147.
test('GRIM-805: back in front a phone that went silent opens its mic again with no press, and says what to do when the browser refuses or the new mic is silent too', async () => {
  for (const [away, isFloating, isRefused] of [[5, false, false], [5, false, true], [20, true, false]] as const) {
    const { around } = floatingBrowser();
    const { page } = await holding(around);
    if (isFloating) await pressFloat(page);
    await page.turnTo(true);
    await say(page, ...silence(away));
    assert.equal(page.calls('phone_leave').length, isFloating ? 0 : 1);
    // Two returns, one right after the other, open one mic.
    await page.turnTo(false);
    await page.passed(1000);
    await page.turnTo(true);
    await page.turnTo(false);
    if (!isFloating) assert.match(page.seen(), /^No soundThe mic gives no sound.*leave this page and come back/);
    if (isRefused) {
      page.mic.answer = Promise.reject(new Error('NotAllowedError'));
      page.mic.answer.catch(() => {});
    }
    await page.passed(2900);
    await say(page, ...silence(2));
    assert.equal(page.mic.asked.length, 1);
    await page.passed(100);
    for (let i = 0; i < 4; i++) await settle();
    assert.equal(page.mic.asked.length, 2, 'the mic is opened again');
    if (isRefused) {
      assert.match(page.seen(), /Mic off: it did not open/);
      assert.equal(page.popup(), undefined);
      assert.ok(page.micButton());
      continue;
    }
    assert.equal(page.mic.open.size, 1, 'and the old one is let go');
    await say(page, ...silence(3));
    await page.passed(3000);
    assert.match(page.seen(), /^No sound.*leave this page and come back/, 'the new one gives nothing either');
    await say(page, 'sound');
    assert.equal(page.calls('phone_take').length, 2, 'the computer hears it again');
    await page.passed(1000);
    assert.match(page.seen(), /^ListeningThe mic is open/);
  }
});
