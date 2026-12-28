// The phone room of voice in Codex or Antigravity (docs/spec/incantation/03-modules.md,
// S6.2 and S6.3), over a real TLS listener on 127.0.0.1, which stands in for the one private interface. The claim
// numbers are that spec's S8. The rules it shares with the service's room run again in phone-voice-host.test.mts.

import { after, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeCertificate } from '../service/fake-certificate.mts';
import { freePort } from '../service/free-port.mts';
import { HOST_LOCK, openHostLock } from '../service/room-door.ts';
import type { Network } from '../service/room-door.ts';
import { PHONE_HOST_SAYS } from '../service/words.ts';
import { until } from '../service/wait.mts';
import { openRoom } from './room.ts';
import type { RoomPress } from '../service/room-switch.ts';
import type { RoomChange } from './browser.ts';
import type { Room, RoomOptions, RoomVoice } from './room.ts';
import type { Line, Multiplayer } from './browser.ts';
import { loadBrigadeDeps } from '../service/deps.ts';

/** What a test changes of the room it opens. */
type Given = {
  make?: () => Promise<boolean>; erase?: () => unknown; voice?: ReturnType<typeof voiceOf>; pid?: number; alive?: () => boolean;
  load?: () => Promise<{ tls: { cert: string; key: string | Buffer }; endsAt: number; sha256: string }>;
  network?: () => Promise<Network>; oneNetwork?: boolean;
};
/** The room, each of whose presses and page asks a test expects to be answered and not refused. */
type Pressed = Omit<Room, 'multiplayer' | 'phonePage'> & {
  multiplayer: (change: RoomChange, press?: RoomPress) => Promise<Multiplayer>;
  phonePage: (ask: { tool: string; inputs: object }, tag?: string, after?: (act: () => Promise<unknown>) => void, phone?: string) => Promise<{ data: any }>;
};
type Opened = { room: Pressed; folder: string; home: string; port: number; told: { changed: boolean[]; failed: string[]; removed: unknown[]; stopped: number; settings: object[] }; voiceOff: () => boolean };


const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gvr-')));
after(() => rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
const rooms: Room[] = [];
afterEach(async () => Promise.all(rooms.splice(0).map(room => room.close())));
/** The folder of the pinned packages, and `ws`, which reads the phones' sockets. */
const { dir: DEPS, ws: WS } = await loadBrigadeDeps();

/** The room's recheck of the phone place, as room-door.ts has it. */
const RECHECK_MS = 30 * 1000;
const ADDRESS = '127.0.0.1';
const NAME = 'testpc';
const CODE = 'ABCD-EFGH';
const CERT = fakeCertificate([`${NAME}.local`, ADDRESS]);
let folders = 0;

/** A voice that the test holds: on or off, with what its page view says. */
const voiceOf = (view = {}) => {
  const it = { on: true, view: () => ({ mic: { word: 'hearing' }, said: ['Hello.'], lines: [{ from: 'mic', who: 'You', text: 'the purple walrus' }, { from: 'chat', who: 'Chat', text: 'Hello.' }], missed: ['lost words'], notices: [{ what: 'stt-dropped' }], sentence: 'Voice is on', wisp: {}, micFrom: 'pc', ...view }) };
  return { ...it, isOn: () => it.on, set: (on: boolean) => (it.on = on) };
};

/** A guest's phone joins with the code. */
const joins = (port: number) => new Promise((resolve, reject) => {
  const body = JSON.stringify({ person: 'Maya', phone: 'Pixel', code: CODE });
  const headers = { host: `${ADDRESS}:${port}`, origin: `https://${ADDRESS}:${port}`, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) };
  https.request({ host: ADDRESS, port, path: '/join', method: 'POST', headers, ca: CERT.cert, servername: `${NAME}.local`, agent: false }, answer => {
    answer.resume();
    resolve(answer.statusCode);
  }).on('error', reject).end(body);
});

async function room({ make = async () => true, erase = () => {}, voice = voiceOf(), load, pid = 777, alive = () => true, network = async () => ({ address: ADDRESS, name: NAME }), oneNetwork = false }: Given = {}): Promise<Opened> {
  const folder = join(work, String(folders++));
  const home = join(work, `home-${folders}`);
  mkdirSync(folder);
  mkdirSync(home);
  const port = await freePort();
  const told: Opened['told'] = { changed: [], failed: [], removed: [], stopped: 0, settings: [] };
  let isVoiceOn = true;
  const made = openRoom({
    ws: WS,
    depsDir: DEPS,
    home, folder, port,
    at: () => undefined,
    voice: () => ({ isOn: () => voice.isOn() && isVoiceOn, view: voice.view, chats: async (inputs: unknown) => (told.removed.push(inputs), { data: { chats: [], canJoin: [] } }),
      stop: () => { told.stopped++; isVoiceOn = false; },
      settings: async (inputs: object) => (told.settings.push(inputs), { data: { wisp: inputs } }) }) as unknown as RoomVoice,
    app: 'codex',
    chatName: () => 'Wisp',
    changed: isOn => told.changed.push(isOn),
    failed: line => told.failed.push(line),
    phone: {
      oneNetwork,
      readNetwork: network,
      interfaces: () => 'a',
      newCode: () => CODE,
      certificate: { load: load ?? (async () => ({ tls: { cert: CERT.cert, key: CERT.key }, endsAt: CERT.endsAt, sha256: CERT.sha256 })), make, erase } as unknown as NonNullable<NonNullable<RoomOptions['phone']>['certificate']>,
      lock: openHostLock(folder, { pid, isAlive: alive, settleMs: 5 }),
    },
  });
  rooms.push(made);
  return { room: made as unknown as Pressed, folder, home, port, told, voiceOff: () => (isVoiceOn = false) };
}

// Holds incantation C33.
test('the room is off at its start, opens on the owner\'s press while voice is on, and tells the chat each change', async () => {
  const { room: made, told, folder } = await room();
  assert.equal(made.isOn(), false);
  const on = await made.multiplayer({ isOn: true });
  assert.equal(on.isOn, true);
  assert.equal(on.link, `https://${ADDRESS}:${(made.access().listening())!.port}/`);
  assert.ok(existsSync(join(folder, HOST_LOCK)));
  assert.equal(existsSync(join(folder, 'phone.on')), false, 'the switch is in memory alone');
  const off = await made.multiplayer({ isOn: false });
  assert.equal(off.isOn, false);
  assert.deepEqual(told.changed, [true, false]);
  assert.equal(existsSync(join(folder, HOST_LOCK)), false);
});

test('with voice off the room does not open', async () => {
  const { room: made, voiceOff } = await room();
  voiceOff();
  assert.equal((await made.multiplayer({ isOn: true })).isOn, false);
  assert.equal(made.access().listening(), undefined);
});

test('GRIM-724: every answer to the popup has the code while the room is on, and the room\'s view has none', async () => {
  const { room: made } = await room();
  const answers = [await made.multiplayer({ isOn: true }), await made.multiplayer({}), await made.multiplayer({ owner: 'Sam' })];
  for (const answer of answers) assert.equal(answer.code, CODE, JSON.stringify(answer));
  assert.equal(answers[2].owner, 'Sam');
  assert.ok(!JSON.stringify(await made.phonePage({ tool: 'voice_view', inputs: {} })).includes(CODE));
});

test('GRIM-724: a phone presses the popup and takes the second chat out in this room too, and what ends its line waits for the answer', async () => {
  const made: string[] = [];
  const { room: it, port, told } = await room({ make: async () => (made.push('make'), true), erase: () => made.push('erase') });
  await it.multiplayer({ isOn: true });
  assert.equal(await joins(port), 200);
  const later: (() => Promise<unknown>)[] = [];
  const press = async (inputs: object) => (await it.phonePage({ tool: 'voice_multiplayer', inputs }, undefined, act => later.push(act))).data;
  const seen = await press({});
  assert.deepEqual([seen.isOn, seen.controls, seen.code, seen.joined.length], [true, true, CODE, 1]);
  assert.equal(later.length, 0, 'a look ends nothing');
  for (const [inputs, isOn, act] of [[{ renew: true }, true, 'make'], [{ isOn: false }, false, undefined], [{ erase: true }, false, 'erase']] satisfies [object, boolean, string | undefined][]) {
    made.length = 0;
    await it.multiplayer({ isOn: true });
    assert.deepEqual(await press(inputs), { isOn, controls: true, joined: [] });
    assert.deepEqual([it.isOn(), made], [true, []], 'nothing yet');
    await later.pop()!();
    assert.deepEqual([it.isOn(), made], [isOn, act === undefined ? [] : [act]]);
  }
  assert.deepEqual(await it.phonePage({ tool: 'voice_chats', inputs: { remove: 'Chef' } }), { data: { chats: [], canJoin: [] } });
  assert.deepEqual(told.removed, [{ remove: 'Chef' }]);
});

// Holds incantation C113.
test('GRIM-514: the page in a browser alone renews the certificate and erases', async () => {
  const made: any = [];
  let sha256 = CERT.sha256;
  let makes = false; // whether Windows makes the certificate this time
  const { room: it, port } = await room({
    make: async () => (made.push('make'), makes && (sha256 = `${CERT.sha256}, new`), makes),
    erase: () => made.push('erase'),
    load: async () => ({ tls: { cert: CERT.cert, key: CERT.key }, endsAt: CERT.endsAt, sha256 }),
  });
  await it.multiplayer({ isOn: true }, { hasControls: true });
  const joined = await joins(port);
  assert.equal(joined, 200);
  const first = await it.multiplayer({}, { hasControls: true });
  assert.equal(first.controls, true);
  // The app's own page asks for the same and changes nothing.
  for (const change of [{ renew: true }, { erase: true }] satisfies RoomChange[]) {
    const answer = await it.multiplayer(change);
    assert.equal(answer.controls, undefined);
    assert.equal(answer.joined.length, 1);
  }
  assert.deepEqual(made, []);
  assert.equal((await it.multiplayer({ renew: true }, { hasControls: true })).renewed, false, 'the old certificate goes on serving');
  makes = true;
  assert.equal((await it.multiplayer({ renew: true }, { hasControls: true })).renewed, true);
  assert.deepEqual(made, ['make', 'make']);
  const erased = await it.multiplayer({ erase: true }, { hasControls: true });
  assert.equal(erased.isOn, false);
  assert.deepEqual(erased.joined, []);
  assert.deepEqual(made, ['make', 'make', 'erase']);
});

// Holds incantation C164.
test('GRIM-833: a renewal that fails is told on the phone that pressed it, on the computer\'s page and on stderr, until one works', async () => {
  let sha256 = CERT.sha256;
  let makes = false; // whether Windows makes the certificate this time
  const { room: it, port, told } = await room({
    make: async () => (makes && (sha256 = `${CERT.sha256}, new`), makes),
    load: async () => ({ tls: { cert: CERT.cert, key: CERT.key }, endsAt: CERT.endsAt, sha256 }),
  });
  const notices = async (press: () => Promise<{ notices?: { text: string }[] }>) => (await press()).notices ?? [];
  const onComputer = () => notices(() => it.multiplayer({}, { hasControls: true }));
  const onPhone = () => notices(async () => (await it.phonePage({ tool: 'voice_multiplayer', inputs: {} })).data);
  const renew = async () => {
    const later: (() => Promise<unknown>)[] = [];
    await it.phonePage({ tool: 'voice_multiplayer', inputs: { renew: true } }, undefined, act => later.push(act));
    await later.pop()!();
  };
  await it.multiplayer({ isOn: true });
  assert.equal(await joins(port), 200);
  assert.deepEqual(await onComputer(), []);
  await renew();
  assert.equal(it.access().status().sha256, CERT.sha256, 'the old certificate goes on serving');
  for (const look of [onPhone, onComputer]) assert.deepEqual((await look()).map(({ text }) => text), ['The certificate was not renewed. The old one is still in use.']);
  assert.deepEqual(told.failed, ['phone room: the certificate was not renewed']);
  makes = true;
  await renew();
  for (const look of [onPhone, onComputer]) assert.deepEqual(await look(), []);
  assert.equal(told.failed.length, 1);
  makes = false;
  await renew();
  assert.equal((await onComputer()).length, 1);
  await it.multiplayer({ erase: true }, { hasControls: true });
  await it.multiplayer({ isOn: true });
  assert.deepEqual(await onComputer(), [], 'an erase ends it too');
});

// Holds incantation C164.
test('GRIM-833: a renewal that throws is told as one that fails, and one with the room off tells whoever typed it', async () => {
  const { room: it, told } = await room({ make: async () => { throw new Error('no answer'); } });
  const texts = ({ notices = [] }: { notices?: { text: string }[] }) => notices.map(({ text }) => text);
  assert.deepEqual(texts(await it.access().renew()), ['The certificate was not renewed.']);
  assert.deepEqual(texts(it.access().status()), [], 'a room that is off shows nothing to press');
  await it.multiplayer({ isOn: true });
  const answer = await it.multiplayer({ renew: true }, { hasControls: true });
  assert.equal(answer.renewed, false);
  assert.deepEqual(texts(answer), ['The certificate was not renewed. The old one is still in use.']);
  assert.deepEqual(told.failed, Array(2).fill('phone room: the certificate was not renewed'));
});

// Holds incantation C164.
test('GRIM-833: a renewal fails the same way with no usable network, and where the room holds to one network', async () => {
  let isRead = true;
  const place = { interface: 'en0', address: ADDRESS, prefix: 8, router: '192.0.2.1', hardware: '0a:1b:2c:3d:4e:5f' };
  const unread = await room({ network: async () => (isRead ? { address: ADDRESS, name: NAME } : { refused: 'unread' }) });
  const held = await room({ oneNetwork: true, make: async () => false, network: async () => ({ address: ADDRESS, place }) });
  for (const { room: it, told } of [unread, held]) {
    await it.multiplayer({ isOn: true });
    isRead = false;
    const { notices = [] } = await it.multiplayer({ renew: true }, { hasControls: true });
    assert.match(notices[0]?.text ?? '', /^The certificate was not renewed\./);
    assert.deepEqual(told.failed, ['phone room: the certificate was not renewed']);
    await it.close();
  }
});

// Holds incantation C165.
test('GRIM-833: with several phones joined, each phone\'s list marks its own row alone, and the computer\'s list marks none', async () => {
  const { room: it, port } = await room();
  await it.multiplayer({ isOn: true });
  for (let i = 0; i < 2; i++) assert.equal(await joins(port), 200);
  const { phones } = it.access().status();
  const marked = (joined: Multiplayer['joined']) => joined.filter(one => one.isYours).map(one => one.mark);
  for (const { id, mark } of phones) assert.deepEqual(marked((await it.phonePage({ tool: 'voice_multiplayer', inputs: {} }, undefined, undefined, id)).data.joined), [mark]);
  assert.deepEqual(marked((await it.multiplayer({}, { hasControls: true })).joined), []);
});

test('while another live process holds the lock the room opens nothing, and its switch is refused with its NEXT line', async () => {
  const { room: first, folder } = await room({ pid: 801 });
  await first.multiplayer({ isOn: true });
  const second = openRoom({
    ws: WS,
    depsDir: DEPS,
    home: work, folder, port: await freePort(), at: () => undefined,
    voice: () => ({ isOn: () => true, view: () => ({}), chats: async () => ({}), stop: () => {}, settings: async () => ({ data: {} }) }),
    app: 'codex',
    chatName: () => 'Wisp', changed: () => {}, failed: () => {},
    phone: { oneNetwork: false, readNetwork: async () => ({ address: ADDRESS, name: NAME }), interfaces: () => 'a', lock: openHostLock(folder, { pid: 802, isAlive: () => true }) },
  });
  rooms.push(second);
  assert.deepEqual(await second.multiplayer({ isOn: true }), { refused: PHONE_HOST_SAYS.service });
  assert.equal(second.access().listening(), undefined);
  assert.match(PHONE_HOST_SAYS.service, /\nNEXT: /);
});

test('closing the room frees its port, lets the lock go and tells the chat, and the next room starts off', async () => {
  const { room: made, folder, told } = await room();
  await made.multiplayer({ isOn: true });
  const { port } = made.access().listening()!;
  await made.close();
  assert.equal(existsSync(join(folder, HOST_LOCK)), false);
  assert.deepEqual(told.changed, [true, false]);
  const probe = net.createServer().listen(port, ADDRESS);
  await once(probe, 'listening');
  probe.close();
  const { room: next } = await room();
  assert.equal(next.isOn(), false);
});

test('a phone\'s view holds the lines, the speakers\' names, the host and the Wisp settings, and never the sentence, a label, missed, notices or micFrom', async () => {
  const { room: made } = await room();
  await made.access().setOwnerName('Sam');
  const { data } = await made.phonePage({ tool: 'voice_view', inputs: {} });
  for (const never of ['sentence', 'missed', 'notices', 'micFrom', 'label', 'line']) {
    if (never === 'missed' || never === 'notices') assert.deepEqual(data[never], [], never);
    else assert.equal(data[never], undefined, never);
  }
  assert.equal(data.host, 'Sam');
  assert.equal(data.wisp.name, 'Wisp', 'GRIM-724: what its Wisp settings button edits');
  assert.deepEqual(data.lines, [{ from: 'mic', who: 'Sam (host)', text: 'the purple walrus' }, { from: 'chat', who: 'Wisp', text: 'Hello.' }]);
  assert.doesNotMatch(JSON.stringify(data), /lost words|stt-dropped|Voice is on|\[voice/);
});

test('GRIM-429 claim 18: while debugTrace is on, a phone\'s view in this room carries debug, voice on or off, and off it has none', async () => {
  const { room: made, home, voiceOff } = await room();
  const settings = join(home, '.grimoire', 'incantation', 'settings.json');
  mkdirSync(join(home, '.grimoire', 'incantation'), { recursive: true });
  const base = { engine: 'sherpa', profile: 'everly', device: { index: 0, stamp: '0123456789abcdef' }, recorder: process.platform === 'win32' ? 'C:\\fake\\ffmpeg.exe' : '/fake/ffmpeg' };
  writeFileSync(settings, JSON.stringify({ ...base, debugTrace: true }));
  const on = (await made.phonePage({ tool: 'voice_view', inputs: {} })).data;
  assert.equal(on.debug, true, 'a guest\'s page is told their words are kept');
  voiceOff();
  assert.equal((await made.phonePage({ tool: 'voice_view', inputs: {} })).data.debug, true, 'and while voice is off too');
  writeFileSync(settings, JSON.stringify(base));
  assert.equal((await made.phonePage({ tool: 'voice_view', inputs: {} })).data.debug, undefined);
});

// Holds incantation C119.
test('GRIM-625: a phone\'s view says who is in the voice room, and names each speaker', async () => {
  const lines = [{ from: 'mic', who: 'You', to: 'Chef', text: 'Is it green?' }, { from: 'chat', who: 'Chef', joined: true, text: 'Yes.' }, { from: 'chat', who: 'Chat', text: 'Good.' }];
  const { room: made, home } = await room({ voice: voiceOf({ lines }) });
  const view = async () => (await made.phonePage({ tool: 'voice_view', inputs: {} })).data;
  assert.equal((await view()).inRoom, undefined);
  const run = join(home, '.grimoire', 'incantation', 'run');
  mkdirSync(run, { recursive: true });
  writeFileSync(join(run, 'joined'), JSON.stringify({ stamp: Date.now(), chats: [{ chat: 'a'.repeat(32), name: 'Chef', app: 'antigravity', is: 'answering' }] }));
  assert.deepEqual((await view()).inRoom, [{ name: 'Wisp', app: 'codex' }, { name: 'Chef', app: 'antigravity', is: 'answering' }]);
  assert.deepEqual((await view()).lines.map(({ who, to }: Line) => [who, to]), [['(host)', 'Chef'], ['Chef', undefined], ['Wisp', undefined]]);
});

test('a phone\'s wait answers whether voice is on and nothing else, and a call that is not a phone\'s is refused', async () => {
  const { room: made } = await room();
  assert.deepEqual(await made.phonePage({ tool: 'voice_next', inputs: { isOn: false } }), { data: { isOn: true } });
  for (const tool of ['voice_sent', 'voice_setup', 'voice_sound', 'phone_take']) {
    assert.deepEqual(await made.phonePage({ tool, inputs: {} }), { refused: PHONE_HOST_SAYS.service }, tool);
  }
});

// Holds incantation C37.
test('GRIM-724: a phone changes the Wisp settings and stops voice as the page at the computer does, and is answered before the room ends with voice', async () => {
  const { room: made, told } = await room();
  assert.deepEqual(await made.phonePage({ tool: 'voice_settings', inputs: { name: 'Pip' } }), { data: { wisp: { name: 'Pip' } } });
  assert.deepEqual(told.settings, [{ name: 'Pip' }]);
  assert.deepEqual(await made.phonePage({ tool: 'voice_start', inputs: {} }), { data: {} }, 'voice is on already');
  const later: (() => Promise<unknown>)[] = [];
  assert.deepEqual(await made.phonePage({ tool: 'voice_stop', inputs: {} }, undefined, act => later.push(act)), { data: {} });
  assert.equal(told.stopped, 0, 'the answer goes first');
  for (const act of later) await act();
  assert.equal(told.stopped, 1);
});

test('the room\'s errors are fixed words: no error text, address, port, path, name, code or ticket', async t => {
  // The recheck runs on the test's own clock, set before the room opens (GRIM-529).
  t.mock.timers.enable({ apis: ['setInterval'] });
  const secret = `D:/work/${CODE} 192.168.1.7:47613 ticket-abc`;
  const { room: made, told } = await room({ load: async () => { throw new Error(secret); } });
  // The owner's press fails; each recheck after it fails too, and goes to stderr in fixed words.
  await made.multiplayer({ isOn: true }).catch(() => {});
  t.mock.timers.tick(RECHECK_MS);
  await until(() => told.failed.length > 0, 'a failed recheck is told');
  made.access().close();
  for (const line of told.failed) {
    assert.match(line, /^phone room: (a call failed|a check failed|it did not close cleanly)$/, line);
  }
});

// Holds incantation C55.
test('while this computer is muted, a phone\'s view has the room\'s word', async () => {
  const { room: made } = await room({ voice: voiceOf({ mic: { word: 'muted', room: 'hearing' } }) });
  const { data } = await made.phonePage({ tool: 'voice_view', inputs: {} });
  assert.equal(data.mic.word, 'hearing');
});
