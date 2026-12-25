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
import { PHONE_HOST_SAYS } from '../service/words.ts';
import { until } from '../service/wait.mts';
import { openRoom } from './room.ts';
import type { Room, RoomChange, RoomOptions, RoomVoice } from './room.ts';
import type { Line, Multiplayer } from './browser.ts';
import { loadBrigadeDeps } from '../service/deps.ts';

/** What a test changes of the room it opens. */
type Given = {
  make?: () => Promise<boolean>; erase?: () => unknown; voice?: ReturnType<typeof voiceOf>; pid?: number; alive?: () => boolean;
  load?: () => Promise<{ tls: { cert: string; key: string | Buffer }; endsAt: number; sha256: string }>;
};
/** The room, each of whose presses and page asks a test expects to be answered and not refused. */
type Pressed = Omit<Room, 'multiplayer' | 'phonePage'> & {
  multiplayer: (change: RoomChange, isPopOut?: boolean) => Promise<Multiplayer>;
  phonePage: (ask: { tool: string; inputs: object }) => Promise<{ data: any }>;
};
type Opened = { room: Pressed; folder: string; home: string; port: number; told: { changed: boolean[]; failed: string[] }; voiceOff: () => boolean };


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

async function room({ make = async () => true, erase = () => {}, voice = voiceOf(), load, pid = 777, alive = () => true }: Given = {}): Promise<Opened> {
  const folder = join(work, String(folders++));
  const home = join(work, `home-${folders}`);
  mkdirSync(folder);
  mkdirSync(home);
  const port = await freePort();
  const told: Opened['told'] = { changed: [], failed: [] };
  let isVoiceOn = true;
  const made = openRoom({
    ws: WS,
    depsDir: DEPS,
    home, folder, port,
    at: () => undefined,
    voice: () => ({ isOn: () => voice.isOn() && isVoiceOn, view: voice.view }) as unknown as RoomVoice,
    app: 'codex',
    chatName: () => 'Wisp',
    changed: isOn => told.changed.push(isOn),
    failed: line => told.failed.push(line),
    phone: {
      oneNetwork: false,
      readNetwork: async () => ({ address: ADDRESS, name: NAME }),
      interfaces: () => 'a',
      newCode: () => CODE,
      certificate: { load: load ?? (async () => ({ tls: { cert: CERT.cert, key: CERT.key }, endsAt: CERT.endsAt, sha256: CERT.sha256 })), make, erase } as unknown as NonNullable<NonNullable<RoomOptions['phone']>['certificate']>,
      lock: openHostLock(folder, { pid, isAlive: alive, settleMs: 5 }),
    },
  });
  rooms.push(made);
  return { room: made as unknown as Pressed, folder, home, port, told, voiceOff: () => (isVoiceOn = false) };
}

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

test('the join code is in no page answer while the safe form of S6.2 stands', async () => {
  const { room: made } = await room();
  const answers = [await made.multiplayer({ isOn: true }), await made.multiplayer({}), await made.multiplayer({ owner: 'Sam' })];
  for (const answer of answers) assert.ok(!JSON.stringify(answer).includes(CODE), JSON.stringify(answer));
  assert.equal(answers[2].owner, 'Sam');
});

test('GRIM-514: the pop-out page alone marks a phone as the owner\'s and undoes it, renews the certificate, and erases', async () => {
  const made: any = [];
  let sha256 = CERT.sha256;
  let makes = false; // whether Windows makes the certificate this time
  const { room: it, port } = await room({
    make: async () => (made.push('make'), makes && (sha256 = `${CERT.sha256}, new`), makes),
    erase: () => made.push('erase'),
    load: async () => ({ tls: { cert: CERT.cert, key: CERT.key }, endsAt: CERT.endsAt, sha256 }),
  });
  await it.multiplayer({ isOn: true }, true);
  const joined = await joins(port);
  assert.equal(joined, 200);
  const first = await it.multiplayer({}, true);
  assert.equal(first.controls, true);
  const [{ ref, mine }] = first.joined;
  assert.equal(mine, undefined, 'a phone joins as a guest');
  // The app's own page asks for the same and changes nothing.
  for (const change of [{ mark: ref, mine: true }, { renew: true }, { erase: true }, { link: true }] satisfies RoomChange[]) {
    const answer = await it.multiplayer(change);
    assert.equal(answer.controls, undefined);
    assert.equal(answer.once, undefined);
    assert.equal(answer.joined.length, 1);
  }
  assert.deepEqual(made, []);
  assert.equal(it.access().status().phones[0].mine, false);
  assert.equal((await it.multiplayer({ mark: ref, mine: true }, true)).joined[0].mine, true);
  assert.match(it.access().tagOf(it.access().status().phones[0].id)!, /^\[voice from the owner on /);
  assert.equal((await it.multiplayer({ mark: ref, mine: false }, true)).joined[0].mine, undefined);
  assert.equal((await it.multiplayer({ renew: true }, true)).renewed, false, 'the old certificate goes on serving');
  const { once } = await it.multiplayer({ link: true }, true);
  assert.match(once!, /^[A-Za-z0-9_-]{22}$/);
  assert.equal((await it.multiplayer({}, true)).once, undefined, 'the press that asked alone has it');
  makes = true;
  assert.equal((await it.multiplayer({ renew: true }, true)).renewed, true);
  assert.deepEqual(made, ['make', 'make']);
  const erased = await it.multiplayer({ erase: true }, true);
  assert.equal(erased.isOn, false);
  assert.deepEqual(erased.joined, []);
  assert.deepEqual(made, ['make', 'make', 'erase']);
});

test('while another live process holds the lock the room opens nothing, and its switch is refused with its NEXT line', async () => {
  const { room: first, folder } = await room({ pid: 801 });
  await first.multiplayer({ isOn: true });
  const second = openRoom({
    ws: WS,
    depsDir: DEPS,
    home: work, folder, port: await freePort(), at: () => undefined,
    voice: () => ({ isOn: () => true, view: () => ({}) }),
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

test('a phone\'s view holds the lines, the speakers\' names and the host, and never the sentence, a label, missed, notices, wisp or micFrom', async () => {
  const { room: made } = await room();
  await made.access().setOwnerName('Sam');
  const { data } = await made.phonePage({ tool: 'voice_view', inputs: {} });
  for (const never of ['sentence', 'missed', 'notices', 'wisp', 'micFrom', 'label', 'line']) {
    if (never === 'missed' || never === 'notices') assert.deepEqual(data[never], [], never);
    else assert.equal(data[never], undefined, never);
  }
  assert.equal(data.host, 'Sam');
  assert.deepEqual(data.lines, [{ from: 'mic', who: 'Sam (host)', text: 'the purple walrus' }, { from: 'chat', who: 'Wisp', text: 'Hello.' }]);
  assert.doesNotMatch(JSON.stringify(data), /lost words|stt-dropped|Voice is on|\[voice/);
});

test('GRIM-429 claim 18: while debugTrace is on, a phone\'s view in this room carries debug alone, voice on or off, and off it has none', async () => {
  const { room: made, home, voiceOff } = await room();
  const settings = join(home, '.grimoire', 'incantation', 'settings.json');
  mkdirSync(join(home, '.grimoire', 'incantation'), { recursive: true });
  const base = { engine: 'sherpa', profile: 'everly', device: { index: 0, stamp: '0123456789abcdef' }, recorder: process.platform === 'win32' ? 'C:\\fake\\ffmpeg.exe' : '/fake/ffmpeg' };
  writeFileSync(settings, JSON.stringify({ ...base, debugTrace: true }));
  const on = (await made.phonePage({ tool: 'voice_view', inputs: {} })).data;
  assert.equal(on.debug, true, 'a guest\'s page is told their words are kept');
  assert.equal(on.wisp, undefined, 'and learns none of the settings beside it');
  voiceOff();
  assert.equal((await made.phonePage({ tool: 'voice_view', inputs: {} })).data.debug, true, 'and while voice is off too');
  writeFileSync(settings, JSON.stringify(base));
  assert.equal((await made.phonePage({ tool: 'voice_view', inputs: {} })).data.debug, undefined);
});

test('GRIM-625: a phone\'s view says who is in the voice room, and names each speaker', async () => {
  const lines = [{ from: 'mic', who: 'You', to: 'Chef', text: 'Is it green?' }, { from: 'chat', who: 'Chef', joined: true, text: 'Yes.' }, { from: 'chat', who: 'Chat', text: 'Good.' }];
  const { room: made, home } = await room({ voice: voiceOf({ lines }) });
  const view = async () => (await made.phonePage({ tool: 'voice_view', inputs: {} })).data;
  assert.equal((await view()).inRoom, undefined);
  const run = join(home, '.grimoire', 'incantation', 'run');
  mkdirSync(run, { recursive: true });
  writeFileSync(join(run, 'joined'), JSON.stringify({ stamp: Date.now(), name: 'Chef', app: 'antigravity', is: 'answering' }));
  assert.deepEqual((await view()).inRoom, [{ name: 'Wisp', app: 'codex' }, { name: 'Chef', app: 'antigravity', is: 'answering', isJoined: true }]);
  assert.deepEqual((await view()).lines.map(({ who, to }: Line) => [who, to]), [['(host)', 'Chef'], ['Chef', undefined], ['Wisp', undefined]]);
});

test('a phone\'s wait answers whether voice is on and nothing else, and every other call is refused', async () => {
  const { room: made } = await room();
  assert.deepEqual(await made.phonePage({ tool: 'voice_next', inputs: { isOn: false } }), { data: { isOn: true } });
  for (const tool of ['voice_multiplayer', 'voice_remove', 'voice_sent', 'voice_start', 'voice_stop', 'voice_settings', 'phone_take']) {
    assert.deepEqual(await made.phonePage({ tool, inputs: {} }), { refused: PHONE_HOST_SAYS.service }, tool);
  }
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

test('while this computer is muted, a phone\'s view has the room\'s word', async () => {
  const { room: made } = await room({ voice: voiceOf({ mic: { word: 'muted', room: 'hearing' } }) });
  const { data } = await made.phonePage({ tool: 'voice_view', inputs: {} });
  assert.equal(data.mic.word, 'hearing');
});
