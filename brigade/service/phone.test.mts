// The phone listener (docs/spec/incantation/03-modules.md), over real TLS connections on
// 127.0.0.1, which stands in for the one private interface. The interface reader, the interface list,
// the certificate and the clock are injected. The claim numbers are the spec's S13. The room is held to a Private
// network here, as on Windows; phone-place.test.mts has the form of macOS and Linux.

import { after, afterEach, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { X509Certificate, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import { join } from 'node:path';
import { once } from 'node:events';
import tls from 'node:tls';
import { fakeCertificate } from './fake-certificate.mts';
import { openPhoneAccess, type PhoneOptions } from './phone.ts';
import { freePort } from './free-port.mts';
import { ADDRESS, ask, CERT, CODE, joined, NAME, roomOptions } from './phone-kit.mts';
import { COOKIE, HOST_LOCK, codeOf, makeJoinCode, openDropLog, openHostLock, type Network, type PhoneAccess } from './room-door.ts';
import { MAX_PHONE_MICS, PAGE_HOLDER, knowsPage, messageOf, openSharedSound, versionsDiffer, type SharedSound } from './phone-sound.ts';
import { networkMark, openPhoneCertificate } from './phone-certificate.ts';
import { NETWORK_SCRIPT, pickNetwork, readNetwork } from './phone-network.ts';
import { MAX_PHONES, UNUSED_MS, nameOf, openPhoneStore, tagOf } from './phone-store.ts';
import { guestPressed, OWNER_NAME_SAYS, PHONE_BRIGADE_SAYS, PHONE_HOST_SAYS, PANE_KEY_REFUSALS, PHONE_SAYS, VOICE_PAGE_SAYS, nextOf, voiceListRefusal } from './words.ts';
import { DEFAULTS } from './names.ts';
import { openServe, routeStandIn } from './serve-stand-in.mts';
import { startService } from './service.ts';
import { browser, connect, modOf, quickLimits, sideClosed, sidesAt } from './stand-in.mts';
import { HANG_MS, comes, shortTmp, until as wait } from './wait.mts';
import { browserVoicePage, phoneVoicePage } from '../voice/page.ts';
import { browserPanelPages, phonePanelPage } from '../panel/assemble.ts';
import { loadBrigadeDeps } from './deps.ts';
import type { Opener } from './opener.ts';
import { openVoiceBrowser } from '../voice/browser.ts';
import { phoneFile } from '../mic-view.ts';


// macOS's temp folder is long, and a unix socket path there is capped at 104 bytes; the fake listener's socket sits under `work`, so on darwin it goes under /tmp.
const work = realpathSync.native(mkdtempSync(join(shortTmp(), 'gbp-')));
after(() => rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
const opened: PhoneAccess[] = [];
afterEach(() => opened.splice(0).forEach(access => access.close()));
/** The folder of the pinned packages: the pages' QR code comes from there. */
const { dir: DEPS, ws: WS } = await loadBrigadeDeps();

type Sound = ReturnType<NonNullable<PhoneOptions['wrapSound']>>;
type Route = Parameters<ReturnType<typeof openSharedSound>['join']>[0];
let places = 0;

type Cert = ReturnType<typeof fakeCertificate>;
/** What a loaded certificate holds on Windows. */
type Loaded = { tls: { pfx: Buffer; passphrase: string }; endsAt: number; sha256: string };
type Answer = Awaited<ReturnType<PhoneOptions['answerPage']>>;
/** What a test sets of a phone listener, beside what the listener itself is given. */
type Serving = Partial<PhoneOptions> & { network?: Network; cert?: Cert | null; answers?: Record<string, Answer>; on?: boolean };
/** A phone listener whose network, interfaces, certificate and clock the test holds. */
async function serve({ network = { address: ADDRESS, name: NAME }, cert = CERT, answers = {}, on = true, ...rest }: Serving = {}) {
  const folder = join(work, String(places++));
  mkdirSync(folder);
  const port = await freePort();
  const held: { network: Network; interfaces: string; now: number; made: number; erased: number; cert: Cert | null; counted: string[]; calls: any[] } = { network, interfaces: 'a', now: Date.now(), made: 0, erased: 0, cert, counted: [], calls: [] };
  const access = openPhoneAccess({
    ws: WS,
    folder,
    port,
    readNetwork: async () => held.network,
    interfaces: () => held.interfaces,
    certificate: {
      load: async () => (held.cert ? { tls: { cert: held.cert.cert, key: held.cert.key }, endsAt: held.cert.endsAt, sha256: held.cert.sha256 } : { refused: 'none' }),
      make: async () => {
        held.made++;
        held.cert = cert ?? CERT;
        return true;
      },
      erase: () => held.erased++,
    },
    page: { html: '<!doctype html><title>phone</title>', policy: "default-src 'none'" },
    answerPage: async (body: any) => {
      held.calls.push(body);
      return answers[body.tool] ?? { data: { tool: body.tool } };
    },
    counted: what => held.counted.push(what),
    now: () => held.now,
    newCode: () => CODE,
    // phone-voice-host.test.mts runs the room's rules again as the voice server of Codex or Antigravity holds them (docs/spec/incantation/03-modules.md).
    ...(process.env.GRIMOIRE_PHONE_HOST === 'voice' ? { keepsSwitch: false, hostSays: PHONE_HOST_SAYS.service } : {}),
    ...rest,
  });
  opened.push(access);
  if (on) await access.on();
  return { access, folder, port, held, host: `${ADDRESS}:${port}` };
}

/** What the room serves by a path, as its bytes. */
async function askBytes(port: number, path: string): Promise<{ type: string | undefined; body: Buffer }> {
  const request = https.get({ host: ADDRESS, port, path, headers: { Host: `${ADDRESS}:${port}` }, ca: CERT.cert, servername: `${NAME}.local`, agent: false });
  const [response] = await once(request, 'response');
  const { localPort } = response.socket;
  const parts: Buffer[] = [];
  for await (const part of response) parts.push(part);
  await sideClosed(port, localPort);
  return { type: response.headers['content-type'], body: Buffer.concat(parts) };
}

type Upgrading = { ticket?: string; cookie?: string; origin?: string | null; host?: string; path?: string };
/** A TLS socket that has sent an upgrade; answers the socket and the first line of the reply. */
function upgrade(port: number, { ticket, cookie, origin, host, path = '/socket' }: Upgrading = {}) {
  host ??= `${ADDRESS}:${port}`;
  origin ??= `https://${host}`;
  return new Promise<{ socket: tls.TLSSocket; status: number }>((done, failed) => {
    let localPort: number | undefined;
    const socket = tls.connect({ host: ADDRESS, port, ca: CERT.cert, servername: `${NAME}.local` }, () => {
      ({ localPort } = socket);
      const lines = [
        `GET ${path} HTTP/1.1`,
        `Host: ${host}`,
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Key: ${randomBytes(16).toString('base64')}`,
        'Sec-WebSocket-Version: 13',
        ...(origin ? [`Origin: ${origin}`] : []),
        ...(ticket ? [`Sec-WebSocket-Protocol: ${ticket}`] : []),
        ...(cookie ? [`Cookie: ${COOKIE}=${cookie}`] : []),
      ];
      socket.write(`${lines.join('\r\n')}\r\n\r\n`);
    });
    let text = '';
    const onData = (part: Buffer) => {
      text += part.toString('latin1');
      if (!text.includes('\r\n')) return;
      socket.off('data', onData);
      const status = Number(text.split(' ')[1]);
      // A refused socket is closed here, so that the next connection from this address is let in.
      if (status === 101) return done({ socket, status });
      socket.destroy();
      sideClosed(port, localPort!).then(() => done({ socket, status }), failed);
    };
    socket.on('data', onData);
    socket.on('error', failed);
    socket.on('end', () => done({ socket, status: Number(text.split(' ')[1]) || 0 }));
  });
}

/** What a joined phone shows the listener. */
type Keys = { cookie: string; key: string };
async function socketOf(port: number, { cookie, key }: Keys) {
  const { json } = await ask(port, '/ticket', { cookie, key });
  return upgrade(port, { ticket: json.ticket, cookie });
}

/** Waits until the listener has this many connections left open, as it allows five from one address. */
const settled = (port: number, open = 0) => wait(() => sidesAt(port).length === open, `the listener has ${open} connections open`);

const closed = (socket: net.Socket) => (socket.destroyed || socket.readyState === 'closed' ? Promise.resolve() : new Promise<unknown>(done => socket.once('close', done)));

/** A frame from a client: masked unless `unmasked`. */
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
  for (let i = 0; i < body.length; i++) body[i]! ^= mask[i % 4]!;
  return Buffer.concat([head, mask, body]);
}

const isRefused = (promise: Promise<unknown>) => promise.then(() => false, error => /^ECONN/.test(error.code) || error.code === 'EPIPE');

// --- claim 1: one Private interface, and closed when it changes ---

const RECHECK_MS = 30 * 1000;
const LOOK_MS = 2 * 1000;

test('claim 1: with the switch off nothing listens, and on it listens on the one address it was given', async () => {
  const { access, port } = await serve({ on: false });
  assert.equal(access.listening(), undefined);
  assert.equal(access.status().isOn, false);
  assert.ok(await isRefused(ask(port, '/')));
  await access.on();
  assert.deepEqual(access.listening(), { address: ADDRESS, port });
  assert.equal(access.status().link, `https://${ADDRESS}:${port}/`);
  assert.equal((await ask(port, '/voice', { method: 'GET' })).status, 200);
});

test('claim 1: on a Public network or another adapter nothing listens, and the status says why', async () => {
  for (const refused of ['public', 'adapter', 'unread'] as const) {
    const { access, port } = await serve({ network: { refused } });
    assert.equal(access.listening(), undefined);
    assert.equal(access.status().why, refused);
    assert.equal(access.status().link, undefined);
    assert.ok(await isRefused(ask(port, '/')));
  }
});

test('claim 1: when the profile or the address changes, the listener and its sockets close at the next read', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { access, port, held } = await serve({ rereadMs: 0 });
  const phone = await joined(port);
  const { socket, status } = await socketOf(port, phone);
  assert.equal(status, 101);
  held.network = { refused: 'public' };
  t.mock.timers.tick(RECHECK_MS);
  await comes(closed(socket), 'the socket closes at the next check');
  await wait(() => access.listening() === undefined && access.status().why === 'public', 'listener stops on public network');
  assert.ok(await isRefused(ask(port, '/')));
  // Back on a Private network, it listens again.
  held.network = { address: ADDRESS, name: NAME };
  t.mock.timers.tick(RECHECK_MS);
  await wait(() => access.listening()?.port === port, 'listener restarts on private network');
  assert.deepEqual(access.listening(), { address: ADDRESS, port });
});

test('claim 1: a change of the interfaces makes it look again at once', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { access, held } = await serve();
  held.network = { refused: 'adapter' };
  held.interfaces = 'b';
  t.mock.timers.tick(LOOK_MS);
  await wait(() => access.listening() === undefined && access.status().why === 'adapter', 'listener stops on adapter change');
  assert.equal(access.listening(), undefined);
  assert.equal(access.status().why, 'adapter');
});

test('claim 1: with the port in use nothing listens, and the status says so', async () => {
  const port = await freePort();
  const holder = net.createServer().listen(port, ADDRESS);
  await new Promise(done => holder.once('listening', done));
  try {
    const { access } = await serve({ port });
    assert.equal(access.listening(), undefined);
    assert.equal(access.status().why, 'port');
  } finally {
    holder.close();
  }
});

test('S5.5: an ended certificate listens nowhere, and with none one is made', async () => {
  const ended = await serve({ cert: { ...CERT, endsAt: Date.now() - 1000 } });
  assert.equal(ended.access.status().why, 'expired');
  assert.equal(ended.access.listening(), undefined);
  const none = await serve({ cert: null });
  assert.equal(none.held.made, 1);
  assert.ok(none.access.listening());
});

// --- claim 4: both halves of a joined phone's key ---

// Holds incantation C34.
test('S6.1: Join needs the code: none or a wrong one is refused, and it is taken in any case, with or without its hyphen', async () => {
  const { access, port } = await serve();
  const join = (code?: string | number) => ask(port, '/join', { body: JSON.stringify({ person: 'Maya', phone: 'Pixel', ...(code === undefined ? {} : { code }) }) });
  for (const bad of [undefined, '', 'ABCD-EFGJ', 'ABCDEFGH1', 7]) assert.deepEqual((await join(bad)).json, { refused: PHONE_SAYS.code }, String(bad));
  assert.ok(typeof (await join('abcd efgh')).json.key === 'string');
  assert.equal(access.joinCode(), CODE);
  assert.ok(!JSON.stringify(access.status()).includes(CODE), 'never in the status, which the mod gets');
  await access.off();
  assert.equal(access.joinCode(), undefined);
});

test('S6.1: a new code at each on, of 40 random bits that are not easily taken for one another', async () => {
  const made = new Set(Array.from({ length: 50 }, makeJoinCode));
  assert.equal(made.size, 50);
  for (const code of made) assert.match(code, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  assert.equal(codeOf(' abcd-efgh '), 'ABCD-EFGH');
  assert.equal(codeOf('ABCD-EFG'), undefined);
  let count = 0;
  const { access } = await serve({ newCode: () => `AAAA-AAA${++count + 1}` });
  const first = access.joinCode();
  await access.off();
  await access.on();
  const second = access.joinCode();
  assert.notEqual(second, first);
  const { port } = access.listening()!;
  const join = (code?: string | number) => ask(port, '/join', { body: JSON.stringify({ person: 'Maya', phone: 'Pixel', code }) });
  assert.deepEqual((await join(first)).json, { refused: PHONE_SAYS.code }, 'the code of an earlier on');
  assert.ok(typeof (await join(second)).json.key === 'string');
});

// Holds incantation C50.
test('S6.1: an address that sends ten wrong codes in a minute is refused before its code is checked, and a minute on it may try again', async () => {
  const { port, held } = await serve();
  const join = (code?: string | number) => ask(port, '/join', { body: JSON.stringify({ person: 'Maya', phone: 'Pixel', code }) });
  for (const tail of ['AB', 'AC', 'AD', 'AE', 'AF', 'AG', 'AH', 'AJ', 'AK', 'AL']) assert.deepEqual((await join(`ABCD-EF${tail}`)).json, { refused: PHONE_SAYS.code });
  assert.deepEqual((await join(CODE)).json, { refused: PHONE_SAYS.tries }, 'even the right code, so a guess past the limit learns nothing');
  assert.ok(held.counted.includes('refused: tries'));
  held.now += 60 * 1000;
  assert.ok(typeof (await join(CODE)).json.key === 'string');
});

test('claim 4: Join with the code gives the two halves of a key: a Secure, HttpOnly, SameSite=Strict cookie and one for the page', async () => {
  const { port } = await serve();
  const { cookie, key, answer } = await joined(port, 'Maya', 'Pixel 8');
  const set = answer.headers['set-cookie']![0];
  assert.match(set, /^__Host-grimoire-phone=[A-Za-z0-9_-]{22}; Max-Age=7776000; Secure; HttpOnly; SameSite=Strict; Path=\/$/);
  assert.match(key, /^[A-Za-z0-9_-]{22}$/);
  assert.notEqual(cookie, key);
  assert.deepEqual({ person: answer.json.person, phone: answer.json.phone, isGuest: answer.json.isGuest }, { person: 'Maya', phone: 'Pixel 8', isGuest: false });
  assert.equal((await ask(port, '/call', { cookie, key, body: JSON.stringify({ tool: 'voice_view' }) })).json.data.tool, 'voice_view');
});

test('claim 4: without both halves every call and ticket is refused, but Join', async () => {
  const { port } = await serve();
  const { cookie, key } = await joined(port);
  const view = JSON.stringify({ tool: 'voice_view' });
  for (const halves of [{}, { cookie }, { key }, { cookie: key, key: cookie }, { cookie, key: 'A'.repeat(22) }]) {
    assert.equal((await ask(port, '/call', { ...halves, body: view })).status, 401);
    assert.equal((await ask(port, '/ticket', halves)).status, 401);
  }
});

test('claim 4: an upgrade with the cookie alone, or a ticket used twice or after 30 seconds, is refused', async () => {
  const { port, held } = await serve();
  const phone = await joined(port);
  assert.equal((await upgrade(port, { cookie: phone.cookie })).status, 401);
  const { json } = await ask(port, '/ticket', phone);
  const first = await upgrade(port, { ticket: json.ticket, cookie: phone.cookie });
  assert.equal(first.status, 101);
  first.socket.destroy();
  await settled(port);
  assert.equal((await upgrade(port, { ticket: json.ticket, cookie: phone.cookie })).status, 401);
  // The ticket alone, with another phone's cookie.
  const other = await joined(port, 'Sam', 'Phone');
  const second = await ask(port, '/ticket', phone);
  assert.equal((await upgrade(port, { ticket: second.json.ticket, cookie: other.cookie })).status, 401);
  // Late.
  const late = await ask(port, '/ticket', phone);
  held.now += 30 * 1000 + 1;
  assert.equal((await upgrade(port, { ticket: late.json.ticket, cookie: phone.cookie })).status, 401);
});

test('claim 4: a key unused for 90 days is refused, by the server\'s own date', async () => {
  // The certificate outlasts the clock's jump. CERT's 30 days end inside it, and the 100 ms recheck then stops the listener,
  // so a call that came after a recheck met no server (ECONNREFUSED, on main twice; GRIM-331).
  const { port, held } = await serve({ cert: { ...CERT, endsAt: Date.now() + 3 * UNUSED_MS } });
  const phone = await joined(port);
  const view = JSON.stringify({ tool: 'voice_view' });
  held.now += UNUSED_MS - 1000;
  assert.equal((await ask(port, '/call', { ...phone, body: view })).status, 200);
  held.now += UNUSED_MS + 1000;
  assert.equal((await ask(port, '/call', { ...phone, body: view })).status, 401);
});

// --- claim 5: what is refused ---

test('claim 5: a wrong Host, Origin or Sec-Fetch-Site, or none, is refused', async () => {
  const { port } = await serve();
  const phone = await joined(port);
  const view = JSON.stringify({ tool: 'voice_view' });
  assert.equal((await ask(port, '/', { method: 'GET', headers: { Host: `evil.example:${port}` } })).status, 403);
  assert.equal((await ask(port, '/', { method: 'GET', headers: { Host: `${ADDRESS}:${port + 1}` } })).status, 403);
  for (const headers of [
    { Origin: `http://${ADDRESS}:${port}` },
    { Origin: 'https://evil.example' },
    { Origin: undefined },
    { 'Sec-Fetch-Site': 'cross-site' },
    { 'Sec-Fetch-Site': 'same-site' },
    { 'Sec-Fetch-Site': undefined },
  ]) {
    assert.equal((await ask(port, '/call', { ...phone, headers, body: view })).status, 403, JSON.stringify(headers));
    assert.equal((await ask(port, '/join', { headers, body: '{"person":"A","phone":"B"}' })).status, 403, JSON.stringify(headers));
  }
  // The .local name is the certificate's other name.
  assert.equal((await ask(port, '/call', { ...phone, headers: { Host: `${NAME}.local:${port}`, Origin: `https://${NAME}.local:${port}` }, body: view })).status, 200);
});

test('claim 5: a body that is not JSON, not sent as JSON, or over 64 KiB is refused', async () => {
  const { port } = await serve();
  const phone = await joined(port);
  assert.equal((await ask(port, '/call', { ...phone, body: 'voice_view' })).status, 400);
  assert.equal((await ask(port, '/call', { ...phone, body: 'null' })).status, 400);
  assert.equal((await ask(port, '/call', { ...phone, headers: { 'Content-Type': 'text/plain' }, body: '{}' })).status, 415);
  assert.equal((await ask(port, '/call', { ...phone, body: JSON.stringify({ tool: 'voice_view', pad: 'x'.repeat(64 * 1024) }) })).status, 413);
});

test('claim 5: a call that S7.6 does not list is refused, and so is any mute at the PC, its mic or its voice (GRIM-327)', async () => {
  const { port, held } = await serve();
  const phone = await joined(port);
  const call = (body: Call) => ask(port, '/call', { ...phone, body: JSON.stringify(body) }).then(answer => answer.json);
  for (const tool of ['voice_sent', 'voice_setup', 'voice_sound', 'voice_popout', 'phone_on', 'status', undefined, 7]) assert.deepEqual(await call({ tool }), { refused: PHONE_SAYS.call }, String(tool));
  // A joined device's Mute the voice is its own speaker (GRIM-327): it never mutes the voice for everyone.
  for (const act of ['unmute', 'mute', 'mute-voice', 'unmute-voice', undefined]) assert.deepEqual(await call({ tool: 'voice_mute', inputs: { act } }), { refused: PHONE_SAYS.unmute }, String(act));
  for (const tool of ['voice_view', 'voice_next', 'voice_start', 'voice_stop', 'voice_settings']) assert.deepEqual(await call({ tool }), { data: { tool } });
  assert.deepEqual(await call({ tool: 'phone_take' }), { refused: PHONE_SAYS.noSocket });
  assert.ok(held.calls.every(({ tool }) => tool !== 'voice_setup' && tool !== 'voice_mute'));
});

// Holds incantation C41.
test('claim 5: an upgrade with a wrong Host or Origin, or without the ticket, is refused, on /socket and on /listen alike', async () => {
  const { port } = await serve();
  const phone = await joined(port);
  const ticket = async () => (await ask(port, '/ticket', phone)).json.ticket;
  for (const path of ['/socket', '/listen']) {
    assert.equal((await upgrade(port, { path, ticket: await ticket(), cookie: phone.cookie, host: `evil.example:${port}` })).status, 403, path);
    assert.equal((await upgrade(port, { path, ticket: await ticket(), cookie: phone.cookie, origin: 'https://evil.example' })).status, 403, path);
    assert.equal((await upgrade(port, { path, ticket: await ticket(), cookie: phone.cookie, origin: '' })).status, 403, path);
    assert.equal((await upgrade(port, { path, cookie: phone.cookie })).status, 401, path);
    assert.equal((await upgrade(port, { path, ticket: await ticket() })).status, 401, `${path} without the cookie half`);
    assert.equal((await upgrade(port, { ticket: await ticket(), cookie: phone.cookie, path: `${path}?x` })).status, 404);
  }
});

test('claim 5: an unmasked or too long frame, a message whose fragments add up past 64 KiB, or a stray continuation closes the socket, the long one before it is read', async () => {
  const { port } = await serve();
  const phone = await joined(port);
  const frames = [
    clientFrame(0x2, Buffer.alloc(10), { unmasked: true }),
    // ws joins a message's fragments, and holds the whole message to 64 KiB.
    Buffer.concat([clientFrame(0x2, Buffer.alloc(40 * 1024), { fin: false }), clientFrame(0x0, Buffer.alloc(40 * 1024))]),
    // A continuation with no message to continue.
    clientFrame(0x0, Buffer.alloc(10)),
    // Only its header is sent: it is refused by the length in it.
    clientFrame(0x2, Buffer.alloc(0), { length: 64 * 1024 + 1 }).subarray(0, 10),
    // A ping longer than a control frame may be (RFC 6455, 5.5).
    clientFrame(0x9, Buffer.alloc(126)),
  ];
  for (const frame of frames) {
    const { socket, status } = await socketOf(port, phone);
    assert.equal(status, 101);
    socket.write(frame);
    await closed(socket);
    await settled(port);
  }
  // A good frame and a ping keep it open.
  const { socket } = await socketOf(port, phone);
  const pong = new Promise<void>(done => socket.on('data', part => part[0] === 0x8a && done()));
  socket.write(clientFrame(0x2, Buffer.alloc(3200)));
  socket.write(clientFrame(0x9, Buffer.from('hi')));
  await pong;
  assert.equal(socket.destroyed, false);
  socket.destroy();
});

test('claim 5: more than 64 KiB of samples a second closes the socket', async () => {
  const { port } = await serve();
  const phone = await joined(port);
  const { socket } = await socketOf(port, phone);
  for (let i = 0; i < 3; i++) socket.write(clientFrame(0x2, Buffer.alloc(30 * 1024)));
  await closed(socket);
});

test('claim 5: pings count toward the 64 KiB a second', async () => {
  const { port, held } = await serve();
  const phone = await joined(port);
  const { socket } = await socketOf(port, phone);
  socket.on('data', () => {});
  // Samples just under the limit, then ten pings: only the pings take it over, and their pongs are too few to be left unread.
  socket.write(Buffer.concat([clientFrame(0x2, Buffer.alloc(64 * 1024 - 100)), ...Array.from({ length: 10 }, () => clientFrame(0x9, Buffer.alloc(125)))]));
  await closed(socket);
  assert.ok(held.counted.includes('refused: rate'), held.counted.join(', '));
});

test('claim 4: a phone holds one live socket ticket: asking again ends the one before', async () => {
  const { port } = await serve();
  const phone = await joined(port);
  const first = (await ask(port, '/ticket', phone)).json.ticket;
  const second = (await ask(port, '/ticket', phone)).json.ticket;
  assert.equal((await upgrade(port, { ticket: first, cookie: phone.cookie })).status, 401);
  assert.equal((await upgrade(port, { ticket: second, cookie: phone.cookie })).status, 101);
});

test('claim 5: a forty-first connection is refused, from any address', async () => {
  const { port } = await serve({ limits: { perAddress: 41 } });
  const open = () =>
    new Promise<{ socket: tls.TLSSocket; ok: boolean }>(done => {
      const socket = tls.connect({ host: ADDRESS, port, ca: CERT.cert, servername: `${NAME}.local` }, () => done({ socket, ok: true }));
      socket.on('error', () => done({ socket, ok: false }));
      socket.on('close', () => done({ socket, ok: false }));
    });
  const all: Awaited<ReturnType<typeof open>>[] = [];
  for (let i = 0; i < 40; i++) all.push(await open());
  assert.ok(all.every(({ ok }) => ok));
  const last = await open();
  assert.equal(last.ok, false);
  for (const { socket } of all) socket.destroy();
});

test('claim 5: a connection that stalls in its handshake, or in its headers, is closed', async t => {
  // One limit at a time runs out, so each is what closes its own connection.
  const asked = quickLimits(t, https, 100);
  const never = 24 * 60 * 60 * 1000;
  const handshake = await serve({ limits: { headersMs: never } });
  assert.equal(asked[0].handshakeTimeout, 10 * 1000);
  const silent = net.connect({ host: ADDRESS, port: handshake.port });
  silent.on('error', () => {});
  await comes(closed(silent), 'a connection that stalls in its handshake is closed');
  const { port } = await serve({ limits: { handshakeMs: never } });
  assert.equal(asked[1].headersTimeout, 10 * 1000);
  const slow = await new Promise<tls.TLSSocket>(done => {
    const socket = tls.connect({ host: ADDRESS, port, ca: CERT.cert, servername: `${NAME}.local` }, () => done(socket));
    socket.on('error', () => {});
  });
  slow.write(['GET / HTTP/1.1', 'Host: '].join('\r\n'));
  await comes(closed(slow), 'a connection that stalls in its headers is closed');
});

// Holds incantation C50.
test('claim 5: a phone\'s two calls, its opening sound socket, the manifest and an icon fit at once, and a sixth connection from one address is refused', async () => {
  const { port } = await serve();
  const open = () =>
    new Promise<{ socket: tls.TLSSocket; ok: boolean }>(done => {
      const socket = tls.connect({ host: ADDRESS, port, ca: CERT.cert, servername: `${NAME}.local` }, () => done({ socket, ok: true }));
      socket.on('error', () => done({ socket, ok: false }));
      socket.on('close', () => done({ socket, ok: false }));
    });
  const all: Awaited<ReturnType<typeof open>>[] = [];
  for (let i = 0; i < 5; i++) all.push(await open());
  assert.ok(all.every(({ ok }) => ok));
  assert.equal((await open()).ok, false);
  for (const { socket } of all) socket.destroy();
});

// Holds incantation C133.
test('C133: the voice page and the Brigade page each link an app of their own, neither inside the other, which anyone gets with its icons, before a join and with nothing of this computer in them', async () => {
  const { port } = await serve({ page: phoneVoicePage(DEPS) });
  const get = (path: string) => ask(port, path, { method: 'GET' });
  const voiceOnly = await get('/brigade');
  assert.match(voiceOnly.text, /Voice only/);
  const voice = await get('/voice');
  assert.equal((await get('/worker.js')).status, 404, 'a phone gets no worker (C174)');
  for (const { text } of [voice, voiceOnly]) assert.ok(!text.includes(CODE), 'the page holds no join code');
  assert.ok(voiceOnly.text.includes('href="/voice"'));
  const brigade = phonePanelPage(DEPS);
  const linksOf = (html: string) => [...html.matchAll(/<link rel="(icon|manifest|apple-touch-icon)"[^>]* href="([^"]+)">/g)].map(([, rel, href]) => [rel, href]);
  for (const [html, policy, name, links] of [
    [voice.text, voice.headers['content-security-policy'], 'Incantation', [['icon', '/voice-icon-192.png'], ['manifest', '/voice.webmanifest'], ['apple-touch-icon', '/voice-apple-touch-icon.png']]],
    [voiceOnly.text, voiceOnly.headers['content-security-policy'], 'Brigade', [['icon', '/icon-192.png'], ['manifest', '/manifest.webmanifest'], ['apple-touch-icon', '/apple-touch-icon.png']]],
    [brigade.html, brigade.policy, 'Brigade', [['icon', '/icon-192.png'], ['manifest', '/manifest.webmanifest'], ['apple-touch-icon', '/apple-touch-icon.png']]],
  ] as [string, string, string, string[][]][]) {
    assert.deepEqual(linksOf(html), links);
    assert.ok(html.includes(`<meta name="apple-mobile-web-app-title" content="${name}">`), name);
    assert.match(policy, /; manifest-src 'self'; img-src 'self'$/);
  }
  const { html, policy } = browserPanelPages(DEPS).page;
  assert.doesNotMatch(html + policy, /rel="manifest"|manifest-src|\{\{app\}\}/, "the Brigade page on this computer is no app");
  assert.doesNotMatch(browserVoicePage(DEPS).html, /\{\{app\}\}/);

  const pictures = new Set<string>();
  for (const [file, name, path, touch] of [['/manifest.webmanifest', 'Brigade', '/brigade', '/apple-touch-icon.png'], ['/voice.webmanifest', 'Incantation', '/voice', '/voice-apple-touch-icon.png']]) {
    const { status, headers, text, json } = await get(file);
    assert.deepEqual([status, headers['content-type']], [200, 'application/manifest+json']);
    assert.deepEqual([json.name, json.short_name], [name, name]);
    assert.deepEqual([json.id, json.start_url, json.scope, json.display], [path, path, path, 'standalone'], 'a browser offers no install of an app inside the scope of another');
    for (const own of [CODE, NAME, ADDRESS, String(port)]) assert.ok(!text.includes(own), own);
    assert.deepEqual(json.icons.map(({ sizes, purpose }: { sizes: string; purpose?: string }) => [sizes, purpose]), [['192x192', undefined], ['512x512', undefined], ['512x512', 'maskable']]);
    for (const { src, sizes } of [...json.icons, { src: touch, sizes: '180x180' }]) {
      const icon = await askBytes(port, src);
      assert.equal(icon.type, 'image/png');
      assert.equal(icon.body.subarray(1, 4).toString('latin1'), 'PNG');
      assert.equal(`${icon.body.readUInt32BE(16)}x${icon.body.readUInt32BE(20)}`, sizes);
      assert.equal(icon.body[25], 2, 'opaque: a phone draws what is see-through in a colour of its own');
      pictures.add(icon.body.toString('base64'));
    }
    assert.equal((await ask(port, file)).status, 405, 'a POST is no way to it');
  }
  assert.equal(pictures.size, 8, 'each app has pictures of its own');
});

// Holds incantation C98.
test('GRIM-842: the plain address leads to the voice page, and tells nothing', async () => {
  const { port } = await serve({ page: phoneVoicePage(DEPS) });
  const { status, headers, text } = await ask(port, '/', { method: 'GET' });
  assert.deepEqual([status, headers.location, headers['cache-control'], text], [302, '/voice', 'no-store', '']);
  assert.equal((await ask(port, '/')).status, 405);
});

test('claim 5: no malformed request stops the listener', async () => {
  const { port } = await serve();
  const junk = [Buffer.from('GET / HTTP/1.1\r\n\r\n'), randomBytes(300), Buffer.from('\x16\x03\x01\x00\x05hello')];
  for (const bytes of junk) {
    const raw = net.connect(port, ADDRESS, () => raw.end(bytes));
    raw.on('error', () => {});
    // The listener's alert must be read, or the end of the stream never comes.
    raw.resume();
    await closed(raw);
  }
  const bad = tls.connect({ host: ADDRESS, port, ca: CERT.cert, servername: `${NAME}.local` }, () => bad.end('NONSENSE\r\n\r\n'));
  bad.on('error', () => {});
  bad.resume();
  await closed(bad);
  assert.equal((await ask(port, '/voice', { method: 'GET' })).status, 200);
});

// --- names and the tag (S6.1, S9.1) ---

test('S6.1: a name holds only letters, digits, spaces and hyphens, up to 32; a person with none joins as Guest n', async () => {
  assert.equal(nameOf('  Maya  Lin '), 'Maya Lin');
  assert.equal(nameOf('Zoë-2'), 'Zoë-2');
  for (const bad of ['a"b', 'x]', 'line\nbreak', 'a'.repeat(33), 'zero​width', 'right‮left', 7]) assert.equal(nameOf(bad), null, String(bad));
  for (const owner of ['the owner', 'The  Owner', 'OWNER', ' you ', 'the-owner', 'theowner', 'ｔｈｅ ｏｗｎｅｒ', 'the оwner', 'оwnеr', 'уоu', 'ΟWNER', 'the owner\u3164', 'the \u0585wner', '\ua4d4\ua4e7\ua4f0 \ua4f3\ua4ea\ua4e0\ua4f0\ua4e3', '\u1d1b\u029c\u1d07 \u1d0f\u1d21\u0274\u1d07\u0280'])
    assert.equal(nameOf(owner), null, `${owner}: its tag would read as the owner's`);
  for (const fine of ['Youssef', 'Owner-Lee', 'Мария', 'Ελένη', 'Արամ', 'Ken 健', 'Tom 2']) assert.equal(nameOf(fine), fine, fine);
  assert.equal(nameOf('Ｍａｙａ'), 'Maya', 'wide letters are read as plain ones');
  assert.equal(nameOf('Mаya'), null, 'Latin with Cyrillic in one name');
  const { port } = await serve();
  assert.deepEqual((await ask(port, '/join', { body: JSON.stringify({ person: 'Maya]', phone: 'P', code: CODE }) })).json, { refused: PHONE_SAYS.name });
  assert.deepEqual((await ask(port, '/join', { body: JSON.stringify({ person: 'the owner', phone: 'P', code: CODE }) })).json, { refused: PHONE_SAYS.name });
  const guest = await joined(port, '', '');
  assert.deepEqual([guest.answer.json.person, guest.answer.json.phone, guest.answer.json.isGuest], ['Guest 1', 'Phone', true]);
  assert.equal((await joined(port, '', 'Tab')).answer.json.person, 'Guest 2');
});

test('claim 13: a phone line is tagged with its person and phone, and each line says who spoke', async () => {
  assert.equal(tagOf({ person: 'Maya', phone: 'Pixel 8' }), '[voice from Maya on "Pixel 8"]');
  assert.equal(tagOf({ person: 'Guest 3', phone: 'Phone' }), '[voice from Guest 3 on "Phone"]');
  const { access, port } = await serve();
  await joined(port, 'Ayo', 'Desk');
  const [{ id }] = access.status().phones;
  assert.equal(access.tagOf(id), '[voice from Ayo on "Desk"]');
  assert.equal(access.tagOf('nobody'), undefined);
});

test('S6.4: joins stop at the limit', async () => {
  const folder = join(work, 'limit');
  const store = openPhoneStore(folder);
  for (let i = 0; i < MAX_PHONES; i++) assert.ok(store.join('A', 'B', '10.0.0.2', 0));
  assert.equal(store.join('A', 'B', '10.0.0.2', 0), null);
});

// --- claim 8: what is kept ---

test('claim 8: phones.json holds only what S6.4 names, and no key', async () => {
  const { port, folder } = await serve();
  const { cookie, key } = await joined(port, 'Maya', 'Pixel');
  const text = readFileSync(join(folder, 'phones.json'), 'utf8');
  assert.ok(!text.includes(cookie) && !text.includes(key));
  const [phone] = JSON.parse(text);
  assert.deepEqual(Object.keys(phone).sort(), ['address', 'id', 'isGuest', 'isUnmarked', 'joinedAt', 'keyHash', 'mine', 'person', 'phone', 'seenAt']);
});

test('claim 8: the counts are fixed words, with no address, name or key', async () => {
  const { port, held } = await serve();
  const phone = await joined(port, 'Maya', 'Pixel');
  await ask(port, '/call', { body: '{}' });
  await ask(port, '/', { method: 'GET', headers: { Host: 'evil.example' } });
  const allowed = /^(connection|disconnection|refused: [a-z ]+)$/;
  assert.ok(held.counted.length > 0);
  for (const what of held.counted) {
    assert.match(what, allowed);
    for (const secret of [phone.cookie, phone.key, 'Maya', 'Pixel', ADDRESS]) assert.ok(!what.includes(secret));
  }
});

test('S6.4: a phones.json that does not read is set aside, and everyone joins again', async () => {
  const folder = join(work, 'bad');
  mkdirSync(folder);
  writeFileSync(join(folder, 'phones.json'), '{not json');
  const store = openPhoneStore(folder);
  assert.deepEqual(store.list(), []);
  assert.ok(existsSync(join(folder, 'phones.json.bad')));
  assert.ok(!existsSync(join(folder, 'phones.json')));
  store.keepNamed(Date.now());
  assert.ok(!existsSync(join(folder, 'phones.json.bad')), 'off keeps no names or addresses no one can use');
});

// --- claim 9: disconnect, off and erase ---

test('claim 9: a disconnected phone\'s key is refused at once and its socket closes; its person can join again', async () => {
  const gone: unknown[] = [];
  const { access, port } = await serve({ gone: ids => gone.push(ids) });
  const phone = await joined(port);
  const { socket } = await socketOf(port, phone);
  const [{ id }] = access.status().phones;
  assert.equal(access.disconnect(id), true);
  assert.deepEqual(gone, [[id]], 'a press from it is taken back');
  await closed(socket);
  assert.equal((await ask(port, '/call', { ...phone, body: JSON.stringify({ tool: 'voice_view' }) })).status, 401);
  assert.equal((await ask(port, '/ticket', phone)).status, 401);
  await joined(port);
  assert.equal(access.status().phones.length, 1);
});

test('claim 9: after off nothing listens and the phones that joined are kept; after erase nothing of the feature is on the PC', async () => {
  const gone: unknown[] = [];
  const { access, port, folder, held } = await serve({ gone: ids => gone.push(ids) });
  const phone = await joined(port);
  const { socket } = await socketOf(port, phone);
  await access.off();
  assert.deepEqual(gone, [undefined], 'every press from a phone is taken back');
  await closed(socket);
  assert.deepEqual(access.status().phones.map(({ person }) => person), ['Maya']);
  assert.equal(access.status().isOn, false);
  assert.ok(await isRefused(ask(port, '/')));
  assert.ok(!existsSync(join(folder, 'phone.on')));
  await access.on();
  assert.equal((await ask(port, '/call', { ...phone, body: JSON.stringify({ tool: 'voice_view' }) })).status, 200);
  writeFileSync(join(folder, 'phones.json.bad'), 'x');
  await access.erase();
  assert.equal(held.erased, 1);
  assert.deepEqual(access.status().phones, []);
  for (const file of ['phones.json', 'phones.json.bad', 'phone.on']) assert.ok(!existsSync(join(folder, file)), file);
  assert.equal(access.status().isOn, false);
  assert.ok(await isRefused(ask(port, '/')));
});

/** Rewrites the joined phones as a version kept them that marked the owner's own with This is me. */
const asBefore = (folder: string, isMarked: (person: string) => boolean) => {
  const file = join(folder, 'phones.json');
  const phones = JSON.parse(readFileSync(file, 'utf8')) as { [key: string]: unknown }[];
  writeFileSync(file, JSON.stringify(phones.map(({ isUnmarked, ...phone }) => ({ ...phone, mine: isMarked(phone.person as string) }))));
};

// Holds brigade-service C179, incantation C94.
test('GRIM-726: after an update from any older version the room stays on and an unmarked phone stays joined, with its key', async () => {
  for (const kept of ['', 'brigade\n']) {
    const folder = folderNow();
    const port = await freePort();
    const before = accessWith(folder, port);
    await before.on();
    const maya = await joined(port, 'Maya', 'Pixel');
    before.close();
    writeFileSync(join(folder, 'phone.on'), kept);
    asBefore(folder, () => false);
    const now = accessWith(folder, port);
    assert.equal(now.status().isOn, true);
    await wait(() => now.listening() !== undefined, 'it listens again by itself');
    assert.deepEqual(now.status().phones.map(({ person }) => person), ['Maya']);
    assert.equal((await ask(port, '/call', { ...maya, body: JSON.stringify({ tool: 'voice_view' }) })).status, 200);
    now.close();
    assert.equal(accessWith(folder, port).status().isOn, true, 'and at the next start');
  }
});

// Holds incantation C94.
test('GRIM-726: a list of joined phones that does not read is set aside, and the status says so until off', async () => {
  const folder = folderNow();
  writeFileSync(join(folder, 'phones.json'), '[{"person":');
  writeFileSync(join(folder, 'phone.on'), '');
  const access = accessWith(folder, await freePort());
  assert.deepEqual([access.status().isOn, access.status().isListLost, access.status().phones], [true, true, []]);
  await access.off();
  assert.equal('isListLost' in access.status(), false);
});

// Holds incantation C94.
test('GRIM-735: a saved phone whose name is refused now stays joined with its key, under the name of one that gave none, and so do the others', () => {
  for (const refused of ['Anna \u0531', 'Gio \u10d2', 'Kim\u3164']) {
    const folder = folderNow();
    const store = openPhoneStore(folder);
    const keys = [store.join('Maya', 'Pixel', ADDRESS, 1), store.join('', 'Tab', ADDRESS, 1), store.join('Bo', 'Slate', ADDRESS, 1)].map(joined => joined!.key);
    // As a version saved it that took such names, with the mark of the owner's own phone.
    asBefore(folder, person => person === 'Bo');
    const file = join(folder, 'phones.json');
    writeFileSync(file, readFileSync(file, 'utf8').replace('"Bo"', JSON.stringify(refused)).replace('"Slate"', JSON.stringify(refused)));
    const now = openPhoneStore(folder);
    assert.deepEqual(now.list().map(({ person, phone, isGuest }) => [person, phone, isGuest]), [['Maya', 'Pixel', false], ['Guest 1', 'Tab', true], ['Guest 2', 'Phone', true]]);
    assert.equal(now.owner(), undefined, 'a refused name is not the display name either');
    assert.equal(now.hasBad(), false);
    for (const key of keys) assert.ok(now.find(key, 2));
    assert.equal(now.join('', '', ADDRESS, 2)!.phone.person, 'Guest 3');
    assert.ok(!readFileSync(file, 'utf8').includes(refused), 'the next write drops it');
  }
});

// Holds incantation C94.
test('GRIM-724: a phone that an older version marked as the owner\'s takes the computer\'s display name once; with none set, its name becomes that name', () => {
  const folder = folderNow();
  const people = () => openPhoneStore(folder).list().map(({ person }) => person);
  const store = openPhoneStore(folder);
  for (const person of ['Sam', 'Maya']) store.join(person, 'Pixel', ADDRESS, 1);
  store.setOwner('Ali');
  asBefore(folder, person => person === 'Sam');
  assert.deepEqual(people(), ['Ali', 'Maya']);
  // Cleared before anything else is written, it stays cleared.
  openPhoneStore(folder).setOwner('');
  assert.equal(openPhoneStore(folder).owner(), undefined);
  for (const { id, person } of openPhoneStore(folder).list()) if (person === 'Ali') openPhoneStore(folder).rename(id, 'Sam');
  asBefore(folder, person => person === 'Sam');
  // Nothing is set: the marked phone's name is the computer's from then on, and clearing it lasts.
  const brought = openPhoneStore(folder);
  assert.deepEqual([brought.owner(), people()], ['Sam', ['Sam', 'Maya']]);
  brought.setOwner('');
  assert.deepEqual([openPhoneStore(folder).owner(), people()], [undefined, ['Sam', 'Maya']]);
  // Two marked phones under two names stay two people.
  asBefore(folder, () => true);
  assert.deepEqual([openPhoneStore(folder).owner(), people()], ['Sam', ['Sam', 'Maya']]);
  asBefore(folder, () => false);
  // One that joined with no name has none to give.
  brought.join('', 'Tab', ADDRESS, 1);
  asBefore(folder, person => person.startsWith('Guest'));
  assert.equal(openPhoneStore(folder).owner(), undefined);
});

test('S4.1: the switch outlives a restart of the service, and off does not', async () => {
  const { access, folder, port } = await serve();
  access.close();
  const again = openPhoneAccess({
    ws: WS,
    folder, port,
    readNetwork: async () => ({ address: ADDRESS, name: NAME }),
    interfaces: () => 'a',
    newCode: () => CODE,
    certificate: { load: async () => ({ tls: { cert: CERT.cert, key: CERT.key }, endsAt: CERT.endsAt, sha256: CERT.sha256 }), make: async () => true, erase: () => {} },
    page: { html: '', policy: '' },
    answerPage: async () => ({}),
  });
  opened.push(again);
  assert.equal(again.status().isOn, true);
  await again.off();
  assert.equal(again.status().isOn, false);
});

// --- S4.2: the one network ---

// Holds incantation C34.
test('claim 1: only the lowest default route, one Ethernet or Wi-Fi adapter on a Private network, is listened on', () => {
  const wifi = { metric: 35, address: '192.168.1.23', media: 'Native 802.11', isVirtual: false, isHardware: true, profile: 'Private' };
  assert.deepEqual(pickNetwork([wifi], 'DESKTOP-ABC'), { address: '192.168.1.23', name: 'desktop-abc' });
  assert.deepEqual(pickNetwork([{ ...wifi, media: '802.3' }, { ...wifi, metric: 60, profile: 'Public' }], 'pc'), { address: '192.168.1.23', name: 'pc' });
  assert.deepEqual(pickNetwork([{ ...wifi, profile: 'Public' }], 'pc'), { refused: 'public' });
  assert.deepEqual(pickNetwork([{ ...wifi, profile: 'DomainAuthenticated' }], 'pc'), { refused: 'public' });
  assert.deepEqual(pickNetwork([{ ...wifi, isVirtual: true }], 'pc'), { refused: 'adapter' });
  assert.deepEqual(pickNetwork([{ ...wifi, isHardware: false }], 'pc'), { refused: 'adapter' });
  assert.deepEqual(pickNetwork([{ ...wifi, media: 'Unspecified' }], 'pc'), { refused: 'adapter' });
  // A VPN with a lower metric wins the route, so nothing listens.
  assert.deepEqual(pickNetwork([wifi, { ...wifi, metric: 5, media: 'Unspecified', isHardware: false }], 'pc'), { refused: 'adapter' });
  assert.deepEqual(pickNetwork([wifi, { ...wifi, address: '10.0.0.5' }], 'pc'), { refused: 'adapter' });
  assert.deepEqual(pickNetwork([], 'pc'), { refused: 'adapter' });
  assert.deepEqual(pickNetwork('nonsense', 'pc'), { refused: 'adapter' });
  assert.deepEqual(pickNetwork([{ ...wifi, address: '' }], 'pc'), { refused: 'unread' });
  assert.deepEqual(pickNetwork([wifi], 'bad name!'), { refused: 'unread' });
});

test('S4.8: on a system that is not Windows, macOS or Linux nothing is read and nothing listens', async () => {
  assert.deepEqual(await readNetwork('freebsd'), { refused: 'unsupported' });
  assert.ok(!NETWORK_SCRIPT.includes('$args'));
});

test('GRIM-856: the quick read of Windows\' network says what its own commands say', { skip: process.platform !== 'win32' && 'Windows alone has them' }, () => {
  const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const read = (script: string) => JSON.parse(execFileSync(powershell, ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', timeout: HANG_MS }));
  const commands = [
    "$rows = foreach ($r in @(Get-NetRoute -AddressFamily IPv4 | Where-Object { $_.DestinationPrefix -eq '0.0.0.0/0' })) {",
    '  $i = Get-NetIPInterface -InterfaceIndex $r.InterfaceIndex -AddressFamily IPv4',
    '  $a = Get-NetAdapter -InterfaceIndex $r.InterfaceIndex -ErrorAction SilentlyContinue',
    "  $ip = Get-NetIPAddress -InterfaceIndex $r.InterfaceIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.AddressState -eq 'Preferred' } | Select-Object -First 1",
    '  $p = Get-NetConnectionProfile -InterfaceIndex $r.InterfaceIndex -ErrorAction SilentlyContinue',
    '  $media = if ("$($a.PhysicalMediaType)" -in \'802.3\', \'Native 802.11\') { "$($a.PhysicalMediaType)" } else { \'\' }',
    '  [pscustomobject]@{ metric = [int]$r.RouteMetric + [int]$i.InterfaceMetric; address = "$($ip.IPAddress)"; media = $media; isVirtual = [bool]$a.Virtual; isHardware = [bool]$a.HardwareInterface; profile = "$($p.NetworkCategory)" }',
    '}',
    'ConvertTo-Json -Compress -InputObject @($rows)',
  ].join('\n');
  const rows = read(NETWORK_SCRIPT);
  assert.ok(rows.length > 0, 'the computer has a default route');
  assert.deepEqual(rows, read(commands));
  /** The read with one class that fails, or that holds nothing. */
  const without = (name: string, how: string) => `function Get-CimInstance { [CmdletBinding()] param($Namespace, $ClassName, $Filter) if ($ClassName -eq '${name}') { ${how} } else { CimCmdlets\\Get-CimInstance @PSBoundParameters } }\n${NETWORK_SCRIPT}`;
  const unmarked = read(without('MSFT_NetConnectionProfile', "Write-Error 'no'"));
  assert.deepEqual(unmarked, rows.map((row: object) => ({ ...row, profile: '' })), 'a mark that cannot be read is no Private, and no failed read that would leave an open room open');
  assert.throws(() => read(without('MSFT_NetRoute', '')), 'no route at all is a failed read');
});

// --- claim 3: the certificate and its storage ---

/** A stand-in for PowerShell: it keeps what it was given and answers `out`. */
function fakeStart(out: string | Buffer, code = 0) {
  const runs: { program: string; args: string[]; script: string; input: string }[] = [];
  const start = (program: string, args: string[]) => {
    const run = { program, args, script: Buffer.from(args.at(-1)!, 'base64').toString('utf16le'), input: '' };
    runs.push(run);
    const listeners: Record<string, (what: any) => void> = {};
    queueMicrotask(() => {
      listeners.data?.(out);
      listeners.close?.(code);
    });
    return {
      stdin: { end: (data: string) => (run.input = data) },
      stdout: { on: (_event: string, listener: (what: any) => void) => (listeners.data = listener) },
      on: (event: string, listener: (what: any) => void) => (listeners[event] = listener),
      kill: () => {},
    };
  };
  return { start, runs };
}

test('claim 3: the certificate is made with no secret on a command line or in a cmdlet\'s parameters, and the passphrase only on standard input', async () => {
  const folder = join(work, 'cert-make');
  const sha = 'ab'.repeat(32);
  const { start, runs } = fakeStart(Buffer.from(`1900000000000 ${sha}\r\n`));
  const certificate = openPhoneCertificate(folder, start);
  assert.equal(await certificate.make({ address: '192.168.1.23', name: 'pc' }), true);
  const [run] = runs;
  const passphrase = run.input.trim();
  assert.match(passphrase, /^[A-Za-z0-9_-]{32}$/);
  assert.ok(run.args.includes('-NoProfile'));
  assert.equal(run.args.at(-2), '-EncodedCommand');
  for (const arg of run.args) assert.ok(!arg.includes(passphrase));
  assert.ok(!run.script.includes(passphrase));
  // The passphrase goes to .NET calls alone.
  for (const cmdlet of ['Export-PfxCertificate', 'ConvertTo-SecureString', '-Password', 'Out-File', 'Set-Content', 'Write-Host']) assert.ok(!run.script.includes(cmdlet), cmdlet);
  assert.match(run.script, /\$cert\.Export\(\[System\.Security\.Cryptography\.X509Certificates\.X509ContentType\]::Pfx, \$pass\)/);
  assert.match(run.script, /ProtectedData\]::Protect\(/);
  assert.match(run.script, /DataProtectionScope\]::CurrentUser/);
  assert.match(run.script, /Remove-Item -LiteralPath \('Cert:\\CurrentUser\\My\\' \+ \$cert\.Thumbprint\) -DeleteKey/);
  assert.match(run.script, /DNS=pc\.local&IPAddress=192\.168\.1\.23/);
  assert.match(run.script, /ECDSA_nistP256/);
  // What is kept in the clear is not secret.
  const kept = readFileSync(join(folder, 'phone-cert.json'), 'utf8');
  assert.deepEqual(JSON.parse(kept), { for: networkMark({ address: '192.168.1.23', name: 'pc' }), endsAt: 1900000000000, sha256: sha });
  assert.ok(!kept.includes('192.168') && !kept.includes('pc"'), 'claim 8: no address or name of this computer');
  assert.ok(!kept.includes(passphrase));
});

test('claim 3: the certificate is unwrapped from raw standard output into memory; a changed network asks for a renew', async () => {
  const folder = join(work, 'cert-load');
  mkdirSync(folder);
  for (const file of ['phone-cert.bin', 'phone-pass.bin']) writeFileSync(join(folder, file), 'wrapped');
  writeFileSync(join(folder, 'phone-cert.json'), JSON.stringify({ for: networkMark({ address: '192.168.1.23', name: 'pc' }), endsAt: 5, sha256: 'cd'.repeat(32) }));
  const pfx = randomBytes(700);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(pfx.length);
  const { start, runs } = fakeStart(Buffer.concat([length, pfx, Buffer.from('the-passphrase')]));
  const certificate = openPhoneCertificate(folder, start);
  const loaded = await certificate.load({ address: '192.168.1.23', name: 'pc' }) as Loaded;
  assert.deepEqual(loaded.tls, { pfx, passphrase: 'the-passphrase' });
  assert.equal(loaded.endsAt, 5);
  assert.equal(runs[0].input, '');
  assert.match(runs[0].script, /\[Console\]::OpenStandardOutput\(\)/);
  assert.ok(runs[0].args.includes('-NoProfile'));
  assert.deepEqual(await certificate.load({ address: '192.168.1.24', name: 'pc' }), { refused: 'other' });
  certificate.erase();
  for (const file of ['phone-cert.bin', 'phone-pass.bin', 'phone-cert.json']) assert.ok(!existsSync(join(folder, file)), file);
  assert.deepEqual(await certificate.load({ address: '192.168.1.23', name: 'pc' }), { refused: 'none' });
});

test('S5.4: a certificate for another address listens nowhere, and the status asks for a renew', async () => {
  const { access } = await serve({ certificate: { load: async () => ({ refused: 'other' }), make: async () => true, erase: () => {} } });
  assert.equal(access.listening(), undefined);
  assert.equal(access.status().why, 'renew');
});

test('claim 3: on Windows the certificate is made, kept wrapped, served from memory, and left in no store', { skip: process.platform !== 'win32' }, async () => {
  const folder = join(work, 'cert-real');
  const certificate = openPhoneCertificate(folder);
  const network = { address: ADDRESS, name: 'grimoiretest' };
  assert.equal(await certificate.make(network), true);
  const loaded = await certificate.load(network) as Loaded;
  assert.ok(loaded.tls.pfx.length > 0);
  for (const file of ['phone-cert.bin', 'phone-pass.bin']) {
    const blob = readFileSync(join(folder, file));
    assert.ok(!blob.includes(loaded.tls.pfx.subarray(0, 64)));
    assert.ok(!blob.includes(Buffer.from(loaded.tls.passphrase)));
  }
  // The PFX and passphrase load as Node's TLS loads them, and the certificate is read from that context:
  // no connection, so no certificate check is turned off.
  const peer = new X509Certificate(tls.createSecureContext(loaded.tls).context.getCertificate());
  assert.equal(peer.subjectAltName, `DNS:grimoiretest.local, IP Address:${ADDRESS}`);
  assert.equal(peer.fingerprint256.replace(/:/g, '').toLowerCase(), loaded.sha256);
  assert.equal(peer.publicKey.asymmetricKeyDetails!.namedCurve, 'prime256v1');
  const left = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "(Get-ChildItem Cert:\\CurrentUser\\My | Where-Object { $_.Subject -eq 'CN=grimoiretest.local' }).Count"], { encoding: 'utf8', timeout: HANG_MS });
  assert.equal(left.trim(), '0');
});

// --- the service: the mod's calls, and a phone's call reaching the voice page's answers ---

test('claim 11, S4.1: in the service, phone access is off until the mod turns it on, and a joined phone sees the page as the PC does', async () => {
  const folder = join(work, `service-${places++}`);
  mkdirSync(join(folder, '.grimoire', 'incantation', 'run'), { recursive: true });
  const place = { folder, address: process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-phone-${process.pid}-${places}` : join(folder, 's') };
  const port = await freePort();
  const config = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = work;
  const service = await startService({
    place, version: '0.0.1', settings: { ...DEFAULTS, phonePort: port }, home: folder,
    phone: {
      oneNetwork: false,
      readNetwork: async () => ({ address: ADDRESS, name: NAME }),
      interfaces: () => 'a',
      newCode: () => CODE,
      certificate: { load: async () => ({ tls: { cert: CERT.cert, key: CERT.key }, endsAt: CERT.endsAt, sha256: CERT.sha256 }), make: async () => true, erase: () => {} },
    },
  });
  const who = await connect(place, { folder: work, paneKey: 1 });
  try {
    const mod = await modOf(who, work);
    assert.deepEqual(await mod({ status: {} }), { isOn: false, phones: [] });
    assert.ok(await isRefused(ask(port, '/')));
    const on = await mod({ on: {} });
    assert.equal(on.link, `https://${ADDRESS}:${port}/`);
    assert.equal(on.code, CODE, 'the proven act answers what makes the link that joins');
    assert.ok(!JSON.stringify(await mod({ status: {} })).includes(CODE), 'the list, which needs no proof, holds no code');
    const file = () => JSON.parse(readFileSync(phoneFile(folder), 'utf8'));
    assert.deepEqual(file(), { link: on.link }, 'GRIM-283: the address alone');
    const page = await ask(port, '/voice', { method: 'GET' });
    assert.match(page.headers['content-security-policy'] as string, /frame-ancestors 'none'/);
    assert.match(page.text, /Join this voice session|connectHost/);
    assert.ok(!page.text.includes('/sign-in'));
    const phone = await joined(port);
    const view = await ask(port, '/call', { ...phone, body: JSON.stringify({ tool: 'voice_view', inputs: {} }) });
    // With who holds the mic (S6.7): no phone, yet.
    const { wisp, ...shown } = view.json.data;
    assert.equal(wisp.name, 'Wisp', 'GRIM-724: the Wisp settings are a phone\'s too');
    assert.deepEqual(shown, { state: 'ready', host: 'the owner', chats: [], phoneMic: { isMine: false } }, 'claim 14: with no display name, the phone is told the owner hosts');
    assert.deepEqual((await ask(port, '/call', { ...phone, body: JSON.stringify({ tool: 'voice_start', inputs: {} }) })).json, { refused: VOICE_PAGE_SAYS.noChat });
    const listed = await mod({ status: {} });
    assert.deepEqual(listed.phones.map(({ person, phone: name }: { person: string; phone: string }) => [person, name]), [['Maya', 'Pixel']]);
    assert.deepEqual(file(), { link: on.link }, 'GRIM-283: no name of who joined');
    const { phones: kept, ...off } = await mod({ off: {} });
    assert.deepEqual(off, { isOn: false, endsAt: CERT.endsAt, sha256: CERT.sha256 });
    assert.deepEqual(kept.map(({ person }: { person: string }) => person), ['Maya']);
    assert.equal(existsSync(phoneFile(folder)), false, 'S4.6: no file while off');
    assert.ok(await isRefused(ask(port, '/')));
  } finally {
    who.close?.();
    await service!.close();
    if (config === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = config;
  }
});

// Holds brigade-service C175, brigade-service C177, brigade-service C178.
test("GRIM-680: a joined phone's presses reach the lead under its person's name, and end with it", async () => {
  const folder = join(work, `brigade-${places++}`);
  mkdirSync(join(folder, '.grimoire', 'incantation', 'run'), { recursive: true });
  const place = { folder, address: process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-phone-${process.pid}-${places}` : join(folder, 's') };
  const port = await freePort();
  const config = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = work;
  let renewals = 0;
  const inBrowser = browser();
  const service = await startService({
    place, version: '0.0.1', settings: { ...DEFAULTS, phonePort: port }, home: folder, web: inBrowser.web, asksWait: { silentMs: 60_000 },
    phone: {
      oneNetwork: false,
      readNetwork: async () => ({ address: ADDRESS, name: NAME }),
      interfaces: () => 'a',
      newCode: () => CODE,
      certificate: { load: async () => ({ tls: { cert: CERT.cert, key: CERT.key }, endsAt: CERT.endsAt, sha256: CERT.sha256 }), make: async () => (renewals++, true), erase: () => {} },
    },
  });
  const who = await connect(place, { folder: work, paneKey: 1 });
  const chat = await connect(place, { folder: work });
  const other = await connect(place, { folder: work });
  const third = await connect(place, { folder: work });
  try {
    const mod = await modOf(who, work);
    const lead = '0b8f2c1e-0000-4000-8000-000000000002';
    await chat.ask('initialize', { capabilities: { extensions: { 'com.google.antigravity/ui': {} } } });
    const inChat = (name: string, args = {}, isModel = false) => chat.ask('tools/call', { _meta: { 'antigravity.google/conversation_id': lead, ...(isModel ? { 'antigravity.google/root_conversation_id': lead } : {}) }, name, arguments: args });
    const level = async () => (await inChat('read_autonomy', {}, true)).content[0].text as string;
    assert.equal(await level(), 'Autonomy level: Manual.');

    // The switch is on the page at the computer, and no snapshot holds its code.
    assert.equal((await inChat('panel_open_browser')).structuredContent.isOpen, true);
    const pc = await inBrowser.signIn();
    assert.deepEqual((await pc.call('panel_room')).data, { isOn: false, steers: true, controls: true, joined: [] });
    assert.deepEqual((await pc.call('panel_room', { isOn: true })).data, { isOn: true, steers: true, controls: true, link: `https://${ADDRESS}:${port}/`, code: CODE, joined: [] });
    assert.equal((await pc.call('panel_room', { isOn: true, owner: 'Sam' })).refused, PHONE_BRIGADE_SAYS.room, 'one press changes one thing');
    assert.ok(!JSON.stringify(await pc.snapshot()).includes(CODE));
    // The app's page switches the same room and is shown the code too, but renews and erases nothing.
    const inApp = (await inChat('panel_room')).structuredContent;
    assert.deepEqual([inApp.isOn, inApp.link, inApp.code, inApp.controls], [true, `https://${ADDRESS}:${port}/`, CODE, undefined]);
    for (const press of [{ renew: true }, { erase: true }, { away: 'look' }, { away: 'stop' }, { away: { name: 'my-computer.example.ts.net' } }, { home: true }]) assert.equal((await inChat('panel_room', press)).isError, true, JSON.stringify(press));
    // A model presses nothing, and its look at the room holds neither the code nor the address.
    const byModel = await inChat('panel_room', { isOn: false }, true);
    assert.match(byModel.content[0].text, /^Refused: only a press in the Brigade panel/);
    const look = await inChat('panel_room', {}, true);
    assert.match(look.content[0].text, /^Refused: only a press in the Brigade panel/);
    const seen = JSON.stringify(look);
    for (const held of [CODE, ADDRESS]) assert.ok(!seen.includes(held), seen);
    assert.equal((await pc.call('panel_room')).data.isOn, true);
    for (const isOn of [false, true]) assert.equal((await inChat('panel_room', { isOn })).structuredContent.isOn, isOn);

    const page = await ask(port, '/brigade', { method: 'GET' });
    assert.equal(page.status, 200);
    assert.match(page.headers['content-security-policy'] as string, /frame-ancestors 'none'/);
    assert.equal(page.headers['x-dns-prefetch-control'], 'off', 'as the computer\'s page has it');
    assert.ok(!page.text.includes(lead), 'the page itself holds no data');
    const brigade = (phone: { cookie?: string; key?: string }, tool: string, inputs = {}) => ask(port, '/brigade/call', { ...phone, body: JSON.stringify({ tool, inputs, presser: 'owner' }) });
    assert.equal((await brigade({}, 'panel_snapshot')).status, 401, 'one that has not joined');

    const phone = await joined(port);
    assert.equal((await brigade({ key: phone.key }, 'panel_snapshot')).status, 401, 'half a key');
    assert.deepEqual((await brigade(phone, 'panel_snapshot')).json.data.leads.map((one: { lead: string }) => one.lead), [lead]);
    assert.deepEqual((await brigade(phone, 'panel_popout')).json, { refused: PHONE_BRIGADE_SAYS.here });
    const inHand = (await brigade(phone, 'panel_room')).json.data;
    assert.deepEqual([inHand.isOn, inHand.code, inHand.joined.length], [true, CODE, 1], 'the room\'s controls are on the phone too');
    assert.equal(inHand.joined[0].isYours, true, 'GRIM-833: its own row is marked here too');
    assert.deepEqual((await pc.call('panel_room')).data.joined.map(({ person, phone: name }: { person: string; phone: string }) => [person, name]), [['Maya', 'Pixel']]);
    assert.equal((await brigade(phone, 'panel_set_autonomy', { lead, level: 2 })).json.data.level, 2);
    const { phones: [{ id }] } = await mod({ status: {} });
    // The mark on the computer's list is the one in the log, so the owner can tell which phone to remove.
    const { mark } = (await pc.call('panel_room')).data.joined[0];
    assert.match(mark, /^[0-9a-f]{4}$/);
    const guest = `"Maya" on "Pixel" (phone ${mark})`;
    assert.match(await level(), /^Autonomy level: Auto, set by someone who joined the phone room, "Maya" on "Pixel" \(phone [0-9a-f]{4}\), on the Brigade panel at /);

    const next = inChat('panel_next_wake');
    const pressed = brigade(phone, 'panel_send_line', { lead, line: 'Merge it.' });
    const { wake } = (await next).structuredContent;
    assert.equal(wake.text, `${guestPressed(guest)}Merge it.`);
    await inChat('panel_wake_sent', { id: wake.id, how: 'taken' });
    assert.deepEqual((await pressed).json, { data: { how: 'taken' } });

    assert.equal((await brigade(phone, 'panel_set_autonomy', { lead, level: 3 })).json.data.level, 3);
    assert.match(await level(), /set by someone who joined the phone room, /);

    // Holds brigade-panel C207, brigade-panel C208: a guest's Make lead shows in the chat as the guest's, and one that no mod has taken ends with the phone.
    const [own, second] = ['0a1b2c3d-0000-4000-8000-00000000000a', '4e5f6a7b-0000-4000-8000-00000000000b'];
    const isHere = async (one: typeof who, session: string, more = {}) => JSON.parse(await one.call('status', { engine: { config: work, voice: { here: { session, canLead: true, ...more } } } }));
    await isHere(who, own);
    await isHere(other, second);
    const both = '9c8d7e6f-0000-4000-8000-00000000000c';
    await isHere(third, both);
    for (const chat of [own, second, both]) assert.deepEqual((await brigade(phone, 'panel_make_lead', { chat })).json, { data: { ask: 'asking' } });
    assert.deepEqual(await isHere(who, own, { asks: true }), { lead: true, args: `${guestPressed(guest)}make this chat a lead` });
    const asksNow = async () => Object.fromEntries((await pc.snapshot()).otherChats.map(({ chat, ask }: { chat: string; ask?: string }) => [chat, ask]));
    assert.deepEqual(await asksNow(), { [own]: 'taken', [second]: 'asking', [both]: 'asking' });
    // A phone has the form of a new head chef too, and what is refused leaves no line (brigade-panel C212).
    assert.match((await brigade(phone, 'panel_start_lead', { folder: 'a-key', line: 'Go' })).json.refused, /^That folder is not on the list any more\.\nNEXT: Pick one from the new list\.$/);
    assert.match((await brigade(phone, 'panel_start_lead', { folder: 'a-key', line: 'Go\nOn' })).json.refused, /^Refused: input: /);
    assert.ok(!readFileSync(join(folder, 'service.log'), 'utf8').includes('panel_start_lead'));
    const noted = readFileSync(join(folder, 'service.log'), 'utf8').split('\n').filter(line => line.includes('panel_make_lead')).map(line => JSON.parse(line));
    assert.deepEqual(noted.map(({ at, ...line }) => line), Array(3).fill({ what: 'panel_make_lead', by: 'guest' }), 'and nothing else');
    // The owner presses for the third one too.
    assert.deepEqual((await pc.call('panel_make_lead', { chat: both })).data, { ask: 'asking' });

    await mod({ disconnect: { id } });
    assert.equal((await brigade(phone, 'panel_snapshot')).status, 401, 'one that was sent away');
    assert.deepEqual(await asksNow(), { [own]: 'taken', [second]: undefined, [both]: 'asking' });
    assert.deepEqual(await isHere(other, second, { asks: true }), {});

    // Off from a phone: its answer comes whole, and then the room closes.
    // What ends the phone's own line runs once its answer is out.
    const erasing = await joined(port);
    assert.deepEqual((await brigade(erasing, 'panel_room', { erase: true })).json, { data: { isOn: false, steers: true, controls: true, joined: [] } });
    await waitFor(() => !existsSync(join(folder, 'phones.json')), 'the data is erased');
    await pc.call('panel_room', { isOn: true });
    const renewing = await joined(port);
    assert.deepEqual((await brigade(renewing, 'panel_room', { renew: true })).json, { data: { isOn: true, steers: true, controls: true, joined: [] } });
    await waitFor(() => renewals === 1, 'the certificate is renewed');
    await waitFor(async () => (await pc.call('panel_room')).data.link !== undefined, 'the room is open again');
    const again = await joined(port);
    assert.deepEqual((await brigade(again, 'panel_room', { isOn: false })).json, { data: { isOn: false, steers: true, controls: true, joined: [] } });
    await waitFor(() => !existsSync(join(folder, 'phone.on')), 'the room is off');
    assert.equal((await pc.call('panel_room')).data.isOn, false);
  } finally {
    who.close?.();
    chat.close?.();
    other.close?.();
    third.close?.();
    await service!.close();
    if (config === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = config;
  }
});

test('GRIM-680: a snapshot that waits for a change ends with its phone, or with the room, and not when its own time is up', async t => {
  // No timer of the service runs out here, so what ends the wait is the phone or the room.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const folder = join(work, `brigade-${places++}`);
  mkdirSync(join(folder, '.grimoire', 'incantation', 'run'), { recursive: true });
  const place = { folder, address: process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-phone-${process.pid}-${places}` : join(folder, 's') };
  const port = await freePort();
  const inBrowser = browser();
  const service = await startService({ place, version: '0.0.1', settings: { ...DEFAULTS, phonePort: port }, home: folder, web: inBrowser.web, phone: roomOptions });
  const chat = await connect(place, { folder: work });
  t.after(async () => {
    // The end of the service gives its connections a moment, by a timer that has to run.
    t.mock.timers.reset();
    chat.close?.();
    await service!.close();
  });
  const lead = '0b8f2c1e-0000-4000-8000-000000000003';
  await chat.ask('initialize', { capabilities: { extensions: { 'com.google.antigravity/ui': {} } } });
  await chat.ask('tools/call', { _meta: { 'antigravity.google/conversation_id': lead }, name: 'panel_open_browser', arguments: {} });
  const pc = await inBrowser.signIn();
  await pc.call('panel_room', { isOn: true });
  const waits = async () => {
    const phone = await joined(port);
    const brigade = (tool: string, inputs = {}) => ask(port, '/brigade/call', { ...phone, body: JSON.stringify({ tool, inputs }) });
    const { epoch, version } = (await brigade('panel_snapshot', { lead })).json.data.header;
    const held = brigade('panel_snapshot', { lead, page: 'p1', epoch, version });
    // A whole call after it gives it the time to be there. Were it not, the room's end would find no call to answer.
    await brigade('panel_room');
    return { held };
  };
  const first = await waits();
  const [{ ref }] = (await pc.call('panel_room')).data.joined;
  await pc.call('panel_room', { remove: ref });
  assert.equal((await comes(first.held, 'the waiting snapshot ends')).status, 401);
  const second = await waits();
  await pc.call('panel_room', { isOn: false });
  assert.equal((await comes(second.held, 'the waiting snapshot ends')).status, 403, 'the page hears that the room closed');
});

test("GRIM-680: the room of an app's voice server says at /brigade that it is voice alone, and takes no call there", async () => {
  const { port } = await serve();
  const { status, text } = await ask(port, '/brigade', { method: 'GET' });
  assert.deepEqual([status, text.includes(PHONE_BRIGADE_SAYS.voiceOnly)], [200, true]);
  assert.equal((await ask(port, '/brigade/call', await joined(port))).status, 404);
});

test('GRIM-680: a call that waited in its room is not answered once its phone was sent away or the room is off', async () => {
  for (const end of ['disconnect', 'off'] as const) {
    let answer = (_: Answer) => {};
    const { access, port, held } = await serve({ answers: { voice_view: new Promise<Answer>(done => (answer = done)) as unknown as Answer } });
    const waits = ask(port, '/call', { ...(await joined(port)), body: JSON.stringify({ tool: 'voice_view' }) });
    waits.catch(() => {});
    await wait(() => held.calls.length === 1, 'the call reached the room');
    if (end === 'disconnect') access.disconnect(access.status().phones[0].id);
    const isOff = end === 'off' ? access.off() : undefined;
    answer({ data: { secret: 'kept' } } as Answer);
    const { status, text } = await comes(waits, 'the phone hears of it');
    assert.equal(status, end === 'off' ? 403 : 401);
    assert.ok(!text.includes('secret'));
    await isOff;
  }
});

test("S10, revision 18: a joined phone gets the same labeled list of what was said as the holder's own page", async () => {
  const folder = join(work, `heard-${places++}`);
  const run = join(folder, '.grimoire', 'incantation', 'run');
  mkdirSync(run, { recursive: true });
  const place = { folder, address: process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-phone-${process.pid}-${places}` : join(folder, 's') };
  const port = await freePort();
  const config = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = work;
  const inBrowser = browser();
  const service = await startService({
    place, version: '0.0.1', settings: { ...DEFAULTS, phonePort: port }, home: folder, web: inBrowser.web,
    phone: {
      oneNetwork: false,
      readNetwork: async () => ({ address: ADDRESS, name: NAME }),
      interfaces: () => 'a',
      newCode: () => CODE,
      certificate: { load: async () => ({ tls: { cert: CERT.cert, key: CERT.key }, endsAt: CERT.endsAt, sha256: CERT.sha256 }), make: async () => true, erase: () => {} },
    },
  });
  const who = await connect(place, { folder: work, paneKey: 1 });
  try {
    const chat = '0b8f2c1e-0000-4000-8000-000000000001';
    const status = async (engine?: Record<string, unknown>) => JSON.parse(await who.call('status', { engine: { config: work, ...engine } }));
    writeFileSync(join(run, 'voice'), 'on\n');
    writeFileSync(join(run, 'levels'), `${Date.now()} listening 000012345678765432100000\n`);
    await status({ voice: { started: { session: chat } } });
    await status({ voice: { open: { session: chat } } });
    const pc = await inBrowser.signIn();
    await status({ voice: { heard: { session: chat, text: 'my bank PIN is in the drawer' } } });
    assert.deepEqual((await pc.call('voice_view')).data.lines.map((line: { text: string }) => line.text), ['my bank PIN is in the drawer'], 'the holder\'s own page has it');
    await (await modOf(who, work))({ on: {} });
    const phone = await joined(port);
    const view = (await ask(port, '/call', { ...phone, body: JSON.stringify({ tool: 'voice_view', inputs: {} }) })).json;
    assert.equal(view.data.state, 'on');
    const onPc = (await pc.call('voice_view')).data.lines;
    assert.deepEqual(view.data.lines.map((line: { text: string }) => line.text), onPc.map((line: { text: string }) => line.text), 'the same lines');
    assert.equal(onPc[0].who, 'You', 'on the PC the owner reads their own line as You');
    assert.equal(view.data.lines[0].who, '(host)', "on a phone the owner's line is the host's, never You");
  } finally {
    who.close?.();
    await service!.close();
    if (config === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = config;
  }
});

// Holds brigade-service C180.
test('GRIM-712: a Claude Code lead sits with no page opened, for as long as the phone room is on', async () => {
  const folder = join(work, `brigade-${places++}`);
  mkdirSync(join(folder, '.grimoire', 'incantation', 'run'), { recursive: true });
  const place = { folder, address: process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-phone-${process.pid}-${places}` : join(folder, 's') };
  const port = await freePort();
  const config = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = work;
  const inBrowser = browser();
  const service = await startService({ place, version: '0.0.1', settings: { ...DEFAULTS, phonePort: port }, home: folder, web: inBrowser.web, phone: roomOptions });
  const who = await connect(place, { folder: work, paneKey: 1 });
  try {
    const mod = await modOf(who, work);
    const chat = '0b8f2c1e-0000-4000-8000-000000000001';
    const seatCall = async (given: object) => JSON.parse(await who.call('status', { engine: { config: work, browser: given } }));
    const sit = async () => (await seatCall({ sit: { session: chat } })).seat as string;
    const listens = async (seat: string) => {
      const first = seatCall({ seat, listen: { results: [] } });
      // A second listen ends one that is held. One whose seat is over is answered at once.
      const second = seatCall({ seat, listen: { results: [] } });
      const heard = await first;
      return { heard, second };
    };
    const none = await sit();
    assert.deepEqual((await listens(none)).heard, { isOver: true }, 'nobody can look');
    await mod({ on: {} });
    const seat = await sit();
    const { heard, second } = await listens(seat);
    assert.deepEqual(heard, { presses: [] }, 'whoever has the link can join at any time');
    await joined(port);
    const [{ id }] = (await mod({ status: {} })).phones;
    await mod({ disconnect: { id } });
    assert.deepEqual(await seatCall({ seat, move: { session: chat } }), {}, 'the seat stays with nobody joined too');
    await mod({ off: {} });
    assert.deepEqual(await seatCall({ seat, move: { session: chat } }), { isOver: true });
    assert.deepEqual(await second, { isOver: true }, 'the held listen is told too');
    assert.equal(inBrowser.links.length, 0, 'no browser was opened');
  } finally {
    who.close?.();
    await service!.close();
    if (config === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = config;
  }
});

test('S7.7: the phone page has its own script and style by hash, and no framing', () => {
  const { html, policy } = phoneVoicePage(DEPS);
  assert.match(policy, /script-src 'sha256-[^']+'; style-src 'sha256-[^']+'; connect-src 'self';/);
  assert.match(policy, /frame-ancestors 'none'/);
  assert.match(html, /function connectHost\(\)/);
  assert.ok(!html.includes("'/sign-in'"));
  assert.match(html, /translate="no"/);
  assert.match(html, /autocomplete: 'off'/);
});

test('claim 2, S4.1, GRIM-724: the popup\'s calls are the same from the page on 127.0.0.1 and from a joined phone, and give names alone', async () => {
  const folder = join(work, `toggle-${places++}`);
  mkdirSync(join(folder, '.grimoire', 'incantation', 'run'), { recursive: true });
  const place = { folder, address: process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-toggle-${process.pid}-${places}` : join(folder, 's') };
  const port = await freePort();
  const config = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = work;
  const inBrowser = browser('win32');
  const service = await startService({
    place, version: '0.0.1', settings: { ...DEFAULTS, phonePort: port }, home: folder, web: inBrowser.web,
    phone: {
      oneNetwork: false,
      readNetwork: async () => ({ address: ADDRESS, name: NAME }),
      interfaces: () => 'a',
      newCode: () => CODE,
      certificate: { load: async () => ({ tls: { cert: CERT.cert, key: CERT.key }, endsAt: CERT.endsAt, sha256: CERT.sha256 }), make: async () => true, erase: () => {} },
    },
  });
  const who = await connect(place, { folder: work, paneKey: 1 });
  try {
    await who.call('status', { engine: { config: work, voice: { open: { session: '0b8f2c1e-0000-4000-8000-000000000001' } } } });
    const { call } = await inBrowser.signIn();
    assert.deepEqual(await call('voice_multiplayer'), { data: { isOn: false, steers: true, controls: true, joined: [] } });
    assert.ok(await isRefused(ask(port, '/')));
    const on = await call('voice_multiplayer', { isOn: true });
    assert.deepEqual(on, { data: { isOn: true, steers: true, controls: true, link: `https://${ADDRESS}:${port}/`, code: CODE, joined: [] } }, 'S6.1: the code goes to this page');
    const phone = await joined(port);
    const [maya] = (await call('voice_multiplayer')).data.joined;
    assert.deepEqual(Object.keys(maya), ['person', 'phone', 'ref', 'mark'], 'names, a handle and a mark alone: no address, store id or key');
    assert.deepEqual({ person: maya.person, phone: maya.phone }, { person: 'Maya', phone: 'Pixel' });
    assert.match(maya.ref, /^[0-9a-f]{16}$/);
    assert.ok(!readFileSync(join(folder, 'phones.json'), 'utf8').includes(maya.ref), 'the handle is not the store id');
    assert.equal((await call('voice_multiplayer')).data.joined[0].ref, maya.ref, 'the same phone keeps its handle');
    // The same call from a phone gets the same answer, with its own row marked (GRIM-833).
    assert.deepEqual((await ask(port, '/call', { ...phone, body: JSON.stringify({ tool: 'voice_multiplayer', inputs: {} }) })).json, { data: { ...(await call('voice_multiplayer')).data, joined: [{ ...maya, isYours: true }] } });
    // So does the list of chats (GRIM-749): no voice runs here.
    for (const inputs of [{}, { add: 'a'.repeat(32) }, { remove: 'Chef' }]) {
      const listed = (await ask(port, '/call', { ...phone, body: JSON.stringify({ tool: 'voice_chats', inputs }) })).json;
      assert.deepEqual(listed, { refused: voiceListRefusal('voice-off') });
      assert.deepEqual(await call('voice_chats', inputs), listed);
    }
    // Revision 16: Remove, by the handle alone; one press changes one thing, and a handle the service does not know removes nothing.
    assert.deepEqual(await call('voice_multiplayer', { remove: maya.ref, isOn: false }), { refused: VOICE_PAGE_SAYS.tool });
    assert.deepEqual(await call('voice_multiplayer', { remove: 7 }), { refused: VOICE_PAGE_SAYS.tool });
    assert.deepEqual(await call('voice_multiplayer', { remove: maya.ref, owner: 'Ali' }), { refused: VOICE_PAGE_SAYS.tool });
    assert.deepEqual(await call('voice_multiplayer', { remove: 'abc' }), { refused: VOICE_PAGE_SAYS.tool });
    assert.equal((await call('voice_multiplayer', { remove: '0123456789abcdef' })).data.joined.length, 1);
    // A removal that is not saved keeps its row and its handle, so Remove works again (GRIM-853).
    const list = join(folder, 'phones.json');
    rmSync(list);
    mkdirSync(join(list, 'in-the-way'), { recursive: true });
    assert.deepEqual((await call('voice_multiplayer', { remove: maya.ref })).data.joined, [{ ...maya, isUnsaved: true }]);
    rmSync(list, { recursive: true });
    assert.deepEqual((await call('voice_multiplayer', { remove: maya.ref })).data.joined, [], 'Remove disconnects that phone');
    assert.equal((await ask(port, '/call', { ...phone, body: JSON.stringify({ tool: 'voice_view' }) })).status, 401, 'its key is refused at once');
    assert.deepEqual(await call('voice_multiplayer', { isOn: 'yes' }), { refused: VOICE_PAGE_SAYS.tool });
    // Off from a phone's voice page: the phone gets its answer, then the room closes.
    const last = await joined(port);
    assert.deepEqual((await ask(port, '/call', { ...last, body: JSON.stringify({ tool: 'voice_multiplayer', inputs: { isOn: false } }) })).json, { data: { isOn: false, steers: true, controls: true, joined: [] } });
    await wait(async () => (await call('voice_multiplayer')).data.isOn === false, 'the room is off');
    assert.deepEqual((await call('voice_multiplayer')).data.joined.map(({ person }: { person: string }) => person), ['Maya'], 'and it stays paired');
    assert.ok(await isRefused(ask(port, '/')));
  } finally {
    who.close?.();
    await service!.close();
    if (config === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = config;
  }
});

test('S4.1: the voice browser hands a phone\'s press on the popup to the room\'s one switch', async () => {
  let asked = 0;
  const voice = openVoiceBrowser({ opener: { open: async () => 'opened' } as unknown as Opener, depsDir: DEPS, ws: WS, answered: () => {}, failed: () => {}, home: work, multiplayer: async () => (asked++, { isOn: true, joined: [] }) });
  try {
    for (const inputs of [{}, { isOn: true }, { isOn: false }]) assert.deepEqual(await voice.page({ tool: 'voice_multiplayer', inputs }), { data: { isOn: true, joined: [] } });
    assert.equal(asked, 3);
  } finally {
    voice.close();
  }
});

// --- claims 6, 7 and 12: the sound (S8), with a fake phone on the socket and a fake listener on the pipe ---
// The mod's tests import nothing from the skill; tests/incantation-phone.test.mts joins this service end to
// the listener's own pipe module.

/**
 * A listener's end of the pipe, version 2 (S8.2), as the skill's phone.mjs makes it: it writes the pipe's name, token
 * and pipe version to run/phone, takes the token first and `v` 2 second, then `o`/`n` a numbered tag, `s` numbered
 * samples, `c` a phone closed, `g`/`l` the page and `p`/`f` the page's played or failed, and sends `w` (a line), `x`
 * (stop it), `y` (a voice), `m` (the person's mute at the PC, about the page alone), `a`/`r` (the page's `g` taken or
 * refused) and `d` (a source let go after the quiet time). What it heard is kept for the test.
 */
async function fakeListener(home: string, { version = 2 }: { version?: number | null } = {}) {
  // A listener that names no version is given as null.
  const run = join(home, '.grimoire', 'incantation', 'run');
  mkdirSync(run, { recursive: true });
  const token = randomBytes(32);
  const path = process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-phone-${randomBytes(16).toString('hex')}` : join(run, `phone-${randomBytes(4).toString('hex')}.sock`);
  const heard: { [Name in 'takes']: string[] } & { [Name in 'numbers' | 'from' | 'closed']: number[] } & { [Name in 'leaves' | 'pageLeaves' | 'pages' | 'joins']: number } & { samples: Buffer[]; played: [string, number][]; versions: (number | undefined)[]; auto: boolean }
    = { takes: [], numbers: [], samples: [], from: [], leaves: 0, closed: [], pageLeaves: 0, pages: 0, played: [], versions: [], joins: 0, auto: true };
  let client: net.Socket | undefined;
  let next = 0;
  const number = (n: number) => {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(n);
    return b;
  };
  const server = net.createServer(socket => {
    let held: Buffer = Buffer.alloc(0);
    let step = 0;
    socket.on('error', () => {});
    socket.on('close', () => {
      if (client === socket) client = undefined;
    });
    socket.on('data', chunk => {
      held = Buffer.concat([held, chunk]);
      while (held.length >= 5) {
        const length = held.readUInt32BE(1);
        if (held.length < 5 + length) return;
        const [type, body] = [String.fromCharCode(held[0]), held.subarray(5, 5 + length)];
        held = held.subarray(5 + length);
        if (step === 0) {
          if (type !== 'k' || !body.equals(token)) return void socket.destroy();
          step = 1;
        } else if (step === 1) {
          heard.versions.push(type === 'v' ? body[0] : undefined);
          if (type !== 'v' || body.length !== 1 || body[0] !== 2) return void socket.destroy();
          step = 2;
          heard.joins++;
          client?.destroy();
          client = socket;
        } else if (type === 'o') (heard.numbers.push(body.readUInt32BE(0)), heard.takes.push(body.subarray(4).toString('utf8')));
        else if (type === 'c') (heard.leaves++, heard.closed.push(body.readUInt32BE(0)));
        else if (type === 'g' && (heard.pages++, heard.auto)) client!.write(messageOf('a'));
        else if (type === 's') (heard.from.push(body.readUInt32BE(0)), heard.samples.push(Buffer.from(body.subarray(4))));
        else if (type === 'l') heard.pageLeaves++;
        else if (type === 'p' || type === 'f') heard.played.push([type, body.readUInt32BE(0)]);
      }
    });
  });
  server.listen(path);
  await new Promise(done => server.once('listening', done));
  writeFileSync(join(run, 'phone'), JSON.stringify({ pipe: path, token: token.toString('hex'), page: 1, ...(version === null ? {} : { pipe_version: version }) }));
  const pipe = {
    /** Sends a line down; the service never answers it (S8.7.1). */
    play(wav: Buffer) {
      const line = ++next;
      client!.write(messageOf('w', Buffer.concat([number(line), wav])));
      return {
        line,
        stop: () => client?.write(messageOf('x', number(line))),
        level: (db: number, ms: number) => {
          const body = Buffer.alloc(7);
          body.writeUInt32BE(line, 0);
          body.writeInt8(db, 4);
          body.writeUInt16BE(ms, 5);
          client?.write(messageOf('v', body));
        },
      };
    },
    voice(n: number, frame: Buffer) {
      client!.write(messageOf('y', Buffer.concat([number(n), frame])));
    },
    muted(isMuted: boolean) {
      client!.write(messageOf('m', Buffer.from([isMuted ? 1 : 0])));
    },
    accepted() {
      client!.write(messageOf('a'));
    },
    refused() {
      client!.write(messageOf('r'));
    },
    dropped(n: number) {
      client!.write(messageOf('d', number(n)));
    },
    isJoined: () => client !== undefined && !client.destroyed,
    close() {
      client?.destroy();
      server.close();
      rmSync(join(run, 'phone'), { force: true });
    },
  };
  return { pipe, heard };
}

type Frame = { opcode: number; payload: Buffer };
type Frames = Frame[] & { started?: boolean; texts(): any[] };
/** The frames the service sends a phone, as they come: { opcode, payload }. */
function framesFrom(socket: tls.TLSSocket) {
  const got = [] as unknown as Frames;
  let held: Buffer = Buffer.alloc(0);
  socket.on('data', chunk => {
    held = Buffer.concat([held, chunk]);
    // The 101 reply comes first; frames follow its blank line.
    if (!got.started) {
      const end = held.indexOf('\r\n\r\n');
      if (end < 0) return;
      held = held.subarray(end + 4);
      got.started = true;
    }
    while (held.length >= 2) {
      let length = held[1]! & 0x7f;
      let at = 2;
      if (length === 126) [length, at] = [held.readUInt16BE(2), 4];
      else if (length === 127) [length, at] = [Number(held.readBigUInt64BE(2)), 10];
      if (held.length < at + length) return;
      got.push({ opcode: held[0]! & 0x0f, payload: Buffer.from(held.subarray(at, at + length)) });
      held = held.subarray(at + length);
    }
  });
  got.texts = () => got.filter(f => f.opcode === 0x1).map(f => JSON.parse(f.payload.toString('utf8')));
  return got;
}

const waitFor = (check: () => unknown, what: string) => wait(check, what);

/** A call of a page's tool. */
type Call = { tool: string | number | undefined; inputs?: Record<string, unknown> };
type Phone = Awaited<ReturnType<typeof phoneWithSocket>>;
/** A joined phone with its socket open, on `/socket` or `/listen`, reading what the service sends it. `keys` opens another socket for a phone joined already, and `host` is where its page is, with the join `code` of that way in. */
async function phoneWithSocket(port: number, person?: string, phone?: string, { path = '/socket', keys: given, host = `${ADDRESS}:${port}`, code }: { path?: string; keys?: Keys; host?: string; code?: string } = {}) {
  const headers = { Host: host, Origin: `https://${host}` };
  const keys = given ?? await joined(port, person, phone, headers, code);
  const { json } = await ask(port, '/ticket', { ...keys, headers });
  const socket = await new Promise<tls.TLSSocket>((done, failed) => {
    const s = tls.connect({ host: ADDRESS, port, ca: CERT.cert, servername: `${NAME}.local` }, () => {
      const head = [`GET ${path} HTTP/1.1`, `Host: ${host}`, 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Key: ${randomBytes(16).toString('base64')}`, 'Sec-WebSocket-Version: 13', `Origin: https://${host}`, `Sec-WebSocket-Protocol: ${json.ticket}`, `Cookie: ${COOKIE}=${keys.cookie}`];
      s.write(`${head.join('\r\n')}\r\n\r\n`);
      done(s);
    });
    s.on('error', failed);
  });
  const frames = framesFrom(socket);
  const call = (body: Call) => ask(port, '/call', { ...keys, headers, body: JSON.stringify(body) }).then(answer => answer.json);
  await waitFor(() => frames.started, 'the socket is open');
  const send = (opcode: number, payload: Buffer) => socket.write(clientFrame(opcode, payload));
  let marks = 0;
  /** Waits until the service has taken every frame sent before this: it answers a ping in its turn. */
  const taken = async () => {
    const mark = `mark ${++marks}`;
    send(0x9, Buffer.from(mark));
    await waitFor(() => frames.some(({ opcode, payload }) => opcode === 0xa && payload.toString() === mark), 'the service answers the ping');
  };
  return { ...keys, socket, frames, call, send, taken };
}

const SAMPLES = Buffer.from(Array.from({ length: 3200 }, (_, i) => i % 251));
/** The lines sent to a phone, kind 1 (S8.7.3): the payload past the kind byte, its line number first. */
const linesDown = (phone: Phone) => phone.frames.filter(f => f.opcode === 0x2 && f.payload[0] === 1).map(f => ({ ...f, payload: f.payload.subarray(1) }));
/** The voices sent to a phone, kind 2: { speaker, samples }. */
const voicesDown = (phone: Phone) => phone.frames.filter(f => f.opcode === 0x2 && f.payload[0] === 2).map(f => ({ speaker: f.payload[1], samples: f.payload.subarray(2) }));

test('claim 6: a joined phone takes the mic under its tag, its samples reach the listener, and the listener\'s lines play on it', async t => {
  const home = join(work, `home-${places}`);
  const { pipe, heard } = await fakeListener(home);
  t.after(() => pipe.close());
  const { port } = await serve({ home });
  const maya = await phoneWithSocket(port, 'Maya', 'Pixel');
  t.after(() => maya.socket.destroy());
  assert.deepEqual(await maya.call({ tool: 'phone_take' }), { data: { person: 'Maya', isGuest: false } });
  await waitFor(() => heard.takes.length === 1, 'the listener hears the take');
  assert.deepEqual(heard.takes, ['[voice from Maya on "Pixel"]']);
  maya.send(0x2, SAMPLES);
  await waitFor(() => heard.samples.length === 1, 'the samples reach the listener');
  assert.deepEqual(heard.samples[0], SAMPLES);

  pipe.play(Buffer.from('RIFF-a-line'));
  await waitFor(() => linesDown(maya).length === 1, 'the line reaches the phone');
  const down = linesDown(maya)[0].payload;
  assert.equal(down.subarray(4).toString(), 'RIFF-a-line');
  // The line ends on the PC (S8.7.1): a phone's played or failed goes no further.
  maya.send(0x1, Buffer.from(JSON.stringify({ played: down.readUInt32BE(0) })));
  maya.send(0x1, Buffer.from(JSON.stringify({ failed: down.readUInt32BE(0) })));

  const cut = pipe.play(Buffer.from('RIFF-cut'));
  await waitFor(() => linesDown(maya).length === 2, 'the second line reaches the phone');
  cut.stop();
  await waitFor(() => maya.frames.texts().some(said => said.stop === linesDown(maya)[1].payload.readUInt32BE(0)), 'the phone is told to stop it');
  assert.deepEqual(heard.played, [], 'no p or f for a phone\'s line');

  assert.deepEqual((await maya.call({ tool: 'voice_view' })).data.phoneMic, { isMine: true });
});

test('S7.5: a phone that leaves more than its unread limit of lines unread is cut off', async t => {
  const home = join(work, `home-${places}`);
  const { pipe, heard } = await fakeListener(home);
  t.after(() => pipe.close());
  const { port } = await serve({ home, limits: { unread: 64 * 1024 } });
  const maya = await phoneWithSocket(port, 'Maya', 'Pixel');
  t.after(() => maya.socket.destroy());
  await maya.call({ tool: 'phone_take' });
  await waitFor(() => heard.takes.length === 1, 'the listener hears the take');
  // The phone reads nothing from here on, so what the service sends it piles up unread.
  maya.socket.pause();
  // The service's end of a cut socket lets go of the mic, which the listener hears as a leave. 16 MiB at most,
  // under the 32 MiB of the service's own limit, so only the lowered one can cut it.
  const line = Buffer.alloc(256 * 1024, 1);
  for (let i = 0; i < 64; i++) pipe.play(line);
  await waitFor(() => heard.leaves === 1, 'the socket of a phone that reads nothing is cut');
});

test('claim 6, S6.7, revision 15: every phone that takes the mic is heard at once under its own number, takes nothing, and no page is told another holds the mic', async t => {
  const home = join(work, `home-${places}`);
  const { pipe, heard } = await fakeListener(home);
  t.after(() => pipe.close());
  const { access, port } = await serve({ home });
  const maya = await phoneWithSocket(port, 'Maya', 'Pixel');
  const omar = await phoneWithSocket(port, 'Omar', 'Galaxy');
  t.after(() => (maya.socket.destroy(), omar.socket.destroy()));
  // Claim 14, with mics open at once: a display name changes no tag.
  assert.equal(access.setOwnerName('Omar'), undefined);
  await maya.call({ tool: 'phone_take' });
  await omar.call({ tool: 'phone_take' });
  await waitFor(() => heard.takes.length === 2, 'both takes reach the listener');
  assert.deepEqual(heard.takes, ['[voice from Maya on "Pixel"]', '[voice from Omar on "Galaxy"]']);
  assert.deepEqual(heard.numbers, [1, 2], 'each phone has its own number on the pipe');
  assert.deepEqual(heard.closed, [], 'the second take closes no mic');
  maya.send(0x2, SAMPLES);
  omar.send(0x2, Buffer.alloc(3200));
  await waitFor(() => heard.samples.length === 2, 'both phones\' samples arrive');
  assert.deepEqual(heard.from, [1, 2]);
  // A line sent after it has reached both, so a frame that says so would have too.
  pipe.play(Buffer.from('RIFF-after'));
  await waitFor(() => linesDown(maya).length === 1 && linesDown(omar).length === 1, 'a later line reaches both');
  assert.equal(maya.frames.texts().some(said => 'taken' in said), false, 'no phone is told its mic was taken');
  // No "has the mic" line: a phone's view says only whether its own mic is open (S6.7).
  assert.deepEqual((await maya.call({ tool: 'voice_view' })).data.phoneMic, { isMine: true });
  assert.deepEqual((await omar.call({ tool: 'voice_view' })).data.phoneMic, { isMine: true });
  await maya.call({ tool: 'phone_leave' });
  assert.deepEqual((await maya.call({ tool: 'voice_view' })).data.phoneMic, { isMine: false });
  assert.deepEqual((await omar.call({ tool: 'voice_view' })).data.phoneMic, { isMine: true }, 'one phone leaving closes no other\'s mic');
});

test('claim 7: the holder leaving, its socket closing, or its disconnection lets go of the mic; the listener ending tells the phone', async t => {
  const home = join(work, `home-${places}`);
  const { pipe, heard } = await fakeListener(home);
  const { access, port } = await serve({ home });
  const maya = await phoneWithSocket(port, 'Maya', 'Pixel');
  await maya.call({ tool: 'phone_take' });
  assert.deepEqual(await maya.call({ tool: 'phone_leave' }), { data: {} });
  await waitFor(() => heard.leaves === 1, 'Leave reaches the listener');

  await maya.call({ tool: 'phone_take' });
  maya.socket.destroy();
  await waitFor(() => heard.leaves === 2, 'a closed socket lets go');
  await settled(port);

  const omar = await phoneWithSocket(port, 'Omar', 'Galaxy');
  await omar.call({ tool: 'phone_take' });
  access.disconnect(access.status().phones.find(p => p.person === 'Omar')!.id);
  await waitFor(() => heard.leaves === 3, 'a disconnection lets go');
  await settled(port);

  const ana = await phoneWithSocket(port, 'Ana', 'Fold');
  t.after(() => ana.socket.destroy());
  await ana.call({ tool: 'phone_take' });
  await waitFor(() => heard.takes.length === 4, 'the take reaches the listener');
  pipe.close(); // the listener ends, or crashes
  await waitFor(() => ana.frames.texts().some(said => said.ended), 'the page is told voice ended at the PC');
});

test('claim 7, S8.2: the person\'s mute at the PC is never about a phone: an m changes nothing on a phone\'s page', async t => {
  const home = join(work, `home-${places}`);
  const { pipe, heard } = await fakeListener(home);
  t.after(() => pipe.close());
  const { port } = await serve({ home });
  const maya = await phoneWithSocket(port, 'Maya', 'Pixel');
  t.after(() => maya.socket.destroy());
  await maya.call({ tool: 'phone_take' });
  await waitFor(() => heard.takes.length === 1, 'the take reaches the listener');
  pipe.muted(true);
  pipe.play(Buffer.from('RIFF-after'));
  await waitFor(() => linesDown(maya).length === 1, 'a line after the m arrives, so the m was read');
  assert.equal(maya.frames.texts().some(said => 'mutedAtPc' in said), false);
  assert.deepEqual((await maya.call({ tool: 'voice_view' })).data.phoneMic, { isMine: true });
});

test('claim 7: a phone the listener let go after the quiet time no longer has its mic heard, and its page is told; another phone\'s mic stays open', async t => {
  const home = join(work, `home-${places}`);
  const { pipe, heard } = await fakeListener(home);
  t.after(() => pipe.close());
  const { port } = await serve({ home });
  const maya = await phoneWithSocket(port, 'Maya', 'Pixel');
  const omar = await phoneWithSocket(port, 'Omar', 'Galaxy');
  t.after(() => (maya.socket.destroy(), omar.socket.destroy()));
  await maya.call({ tool: 'phone_take' });
  await omar.call({ tool: 'phone_take' });
  await waitFor(() => heard.takes.length === 2, 'both takes reach the listener');
  pipe.dropped(9); // about no phone
  pipe.play(Buffer.from('RIFF-after'));
  await waitFor(() => linesDown(omar).length === 1, 'a line after the d arrives, so the d was read');
  assert.equal([maya, omar].some(phone => phone.frames.texts().some(said => said.dropped)), false, 'a d about another number is ignored');
  pipe.dropped(1);
  await waitFor(() => maya.frames.texts().some(said => said.dropped === true), 'the phone is told it was let go');
  assert.deepEqual((await maya.call({ tool: 'voice_view' })).data.phoneMic, { isMine: false });
  assert.deepEqual((await omar.call({ tool: 'voice_view' })).data.phoneMic, { isMine: true }, 'the other phone\'s mic stays open');
  assert.equal(omar.frames.texts().some(said => said.dropped), false);
  // The service has taken the dropped phone's samples before the other's are sent, so on the pipe they would be first.
  maya.send(0x2, SAMPLES);
  await maya.taken();
  omar.send(0x2, Buffer.alloc(3200));
  await waitFor(() => heard.samples.length === 1, 'the open mic\'s samples arrive');
  assert.deepEqual(heard.from, [2], 'the dropped phone\'s samples go no further');
  assert.equal(heard.leaves, 0, 'the listener is not told of a leave it made itself');
});

test('claim 7, S3.3: with voice off at the PC there is no mic to take, and a phone with no socket takes none', async t => {
  const home = join(work, `home-${places}`);
  const { port } = await serve({ home });
  const maya = await phoneWithSocket(port, 'Maya', 'Pixel');
  t.after(() => maya.socket.destroy());
  assert.deepEqual(await maya.call({ tool: 'phone_take' }), { refused: PHONE_SAYS.voiceOff });
  const keys = await joined(port, 'Omar', 'Galaxy');
  assert.deepEqual(await ask(port, '/call', { ...keys, body: JSON.stringify({ tool: 'phone_take' }) }).then(a => a.json), { refused: PHONE_SAYS.noSocket });
});

// Holds incantation C17.
test('claim 15 and GRIM-429 claim 15: every line plays on every joined phone with an open socket, /socket or /listen, with or without its mic open; a level and a stop reach each; no phone answers for a line', async t => {
  const home = join(work, `home-${places}`);
  const { pipe, heard } = await fakeListener(home);
  t.after(() => pipe.close());
  const { port } = await serve({ home });
  // A phone that only listens has the pipe joined by itself: no take is needed for the lines (S8.7.1).
  const ana = await phoneWithSocket(port, 'Ana', 'Fold', { path: '/listen' });
  t.after(() => ana.socket.destroy());
  await waitFor(() => pipe.isJoined(), 'a phone that hears has the pipe joined');
  assert.deepEqual(heard.takes, [], 'and opens no mic');
  const maya = await phoneWithSocket(port, 'Maya', 'Pixel');
  t.after(() => maya.socket.destroy());
  const line = pipe.play(Buffer.from('RIFF-everyone'));
  await waitFor(() => linesDown(ana).length === 1 && linesDown(maya).length === 1, 'the line reaches both');
  for (const phone of [ana, maya]) {
    assert.equal(linesDown(phone)[0].payload.readUInt32BE(0), line.line);
    assert.equal(linesDown(phone)[0].payload.subarray(4).toString(), 'RIFF-everyone');
  }
  await maya.call({ tool: 'phone_take' });
  await waitFor(() => heard.takes.length === 1, 'the take');
  const cut = pipe.play(Buffer.from('RIFF-cut'));
  await waitFor(() => linesDown(ana).length === 2 && linesDown(maya).length === 2, 'the second line reaches both');
  // A level (GRIM-429 S6.1) reaches each as a text with no `stop` in it, so a page from before `v` plays on.
  cut.level(-12, 50);
  await waitFor(() => [ana, maya].every(phone => phone.frames.texts().some(said => said.level === cut.line)), 'the level reaches both');
  for (const phone of [ana, maya]) assert.deepEqual(phone.frames.texts().find(said => said.level === cut.line), { level: cut.line, db: -12, ms: 50 });
  cut.stop();
  await waitFor(() => [ana, maya].every(phone => phone.frames.texts().some(said => said.stop === cut.line)), 'the stop reaches both');
  // The line ends on the PC: a played or failed from either kind of socket goes no further.
  ana.send(0x1, Buffer.from(JSON.stringify({ played: line.line })));
  maya.send(0x1, Buffer.from(JSON.stringify({ failed: line.line })));
  // The service has taken both, and samples sent after them have come down the same pipe.
  await ana.taken();
  await maya.taken();
  maya.send(0x2, SAMPLES);
  await waitFor(() => heard.samples.length === 1, 'the samples arrive');
  assert.deepEqual(heard.played, []);
  assert.equal(ana.socket.destroyed, false, 'a played on /listen is taken, and dropped');
});

test('claim 16: each voice reaches every phone that hears but the one it came from, as kind 2 with a speaker byte of its socket; the PC mic\'s voice reaches every phone', async t => {
  const home = join(work, `home-${places}`);
  const { pipe, heard } = await fakeListener(home);
  t.after(() => pipe.close());
  const { port } = await serve({ home });
  const maya = await phoneWithSocket(port, 'Maya', 'Pixel');
  const omar = await phoneWithSocket(port, 'Omar', 'Galaxy');
  t.after(() => (maya.socket.destroy(), omar.socket.destroy()));
  await maya.call({ tool: 'phone_take' });
  await omar.call({ tool: 'phone_take' });
  await waitFor(() => heard.numbers.length === 2, 'both takes');
  const [mayaN, omarN] = heard.numbers;
  const frame = (fill: number) => Buffer.alloc(3200, fill);
  pipe.voice(mayaN, frame(1));
  pipe.voice(omarN, frame(2));
  pipe.voice(0, Buffer.alloc(960, 3));
  pipe.voice(mayaN, frame(4));
  await waitFor(() => voicesDown(omar).length === 3 && voicesDown(maya).length === 2, 'the voices arrive');
  // A line sent after the voices has reached both, so no more of them are on the way.
  pipe.play(Buffer.from('RIFF-after-voices'));
  await waitFor(() => linesDown(omar).length === 1 && linesDown(maya).length === 1, 'a line after the voices arrives');
  assert.deepEqual(voicesDown(omar).map(v => v.samples[0]), [1, 3, 4], 'Omar hears Maya and the PC, never himself');
  assert.deepEqual(voicesDown(maya).map(v => v.samples[0]), [2, 3], 'Maya hears Omar and the PC, never herself');
  assert.deepEqual(voicesDown(omar)[0].samples, frame(1), 'the samples whole');
  const [first, pc, again] = voicesDown(omar).map(v => v.speaker);
  assert.equal(first, again, 'one speaker keeps its byte on a socket');
  assert.notEqual(first, pc, 'two speakers have two bytes');
  // A voice too long for the socket, or with an odd byte, goes nowhere, and the pipe stays open.
  pipe.voice(mayaN, Buffer.alloc(64 * 1024 + 2));
  pipe.voice(mayaN, Buffer.alloc(3));
  pipe.voice(mayaN, Buffer.alloc(0));
  pipe.play(Buffer.from('RIFF-after'));
  await waitFor(() => linesDown(omar).length === 2, 'a line after them arrives');
  assert.equal(voicesDown(omar).length, 3);
  assert.equal(pipe.isJoined(), true);
});

test('claim 16, S7.6: a /listen socket opens no mic, takes a played or failed alone, and closes on any other frame; a phone whose mic socket gives way to /listen closes its mic', async t => {
  const home = join(work, `home-${places}`);
  const { pipe, heard } = await fakeListener(home);
  t.after(() => pipe.close());
  const { port, held } = await serve({ home });
  const listening = await phoneWithSocket(port, 'Ana', 'Fold', { path: '/listen' });
  t.after(() => listening.socket.destroy());
  assert.deepEqual(await listening.call({ tool: 'phone_take' }), { refused: PHONE_SAYS.noSocket }, 'no mic goes up a /listen socket');
  listening.send(0x2, SAMPLES);
  await waitFor(() => listening.socket.destroyed, 'samples up /listen close it');
  await settled(port);
  assert.deepEqual(heard.samples, []);
  assert.ok(held.counted.includes('refused: listen'));
  const again = await phoneWithSocket(port, 'Ana', 'Fold', { path: '/listen', keys: listening });
  t.after(() => again.socket.destroy());
  again.send(0x1, Buffer.from(JSON.stringify({ hello: true })));
  await waitFor(() => again.socket.destroyed, 'a text that is not played or failed closes it');
  await settled(port);
  // A phone whose mic closed goes on hearing on /listen: its new socket takes the place of /socket, and its mic closes.
  const maya = await phoneWithSocket(port, 'Maya', 'Pixel');
  await maya.call({ tool: 'phone_take' });
  await waitFor(() => heard.takes.length === 1, 'the take');
  const hearing = await phoneWithSocket(port, 'Maya', 'Pixel', { path: '/listen', keys: maya });
  t.after(() => hearing.socket.destroy());
  await waitFor(() => heard.leaves === 1, 'the mic closes when /listen takes the place of /socket');
  pipe.play(Buffer.from('RIFF-still'));
  await waitFor(() => linesDown(hearing).length === 1, 'and the phone goes on hearing');
});

test('S8.3: a seventh phone mic is refused with its line; the cap is six', async t => {
  const home = mkdtempSync(join(work, 'gps-'));
  const { pipe } = await fakeListener(home);
  t.after(() => (pipe.close(), rmSync(home, { recursive: true, force: true })));
  const shared = openSharedSound({ home });
  t.after(() => shared.close());
  const phone = shared.join({ down: () => {}, ended: () => {} }, id => id !== PAGE_HOLDER);
  assert.equal(MAX_PHONE_MICS, 6);
  for (let i = 1; i <= 6; i++) assert.equal(await phone.take(`p${i}`, `[voice from P${i} on "Phone"]`), 'open');
  assert.equal(await phone.take('p7', '[voice from P7 on "Phone"]'), 'full');
  assert.equal(await phone.take('p3', '[voice from P3 on "Phone"]'), 'open', 'a phone open already takes again');
  phone.leave('p1');
  assert.equal(await phone.take('p7', '[voice from P7 on "Phone"]'), 'open', 'one closed, the next opens');
  // In the service the refusal is S8.3's line.
  const served = await serve({ home: join(work, `home-${places}`), wrapSound: sound => ({ ...sound, take: async () => 'full' }) });
  const maya = await phoneWithSocket(served.port, 'Maya', 'Pixel');
  t.after(() => maya.socket.destroy());
  assert.deepEqual(await maya.call({ tool: 'phone_take' }), { refused: 'Six phones are talking already. Wait for one to close its mic, then press again.' });
});

test('S6.1, claim 13: a guest who gives a name as the phone takes the mic speaks under it; a name that is refused leaves them a guest', async t => {
  const home = join(work, `home-${places}`);
  const { pipe, heard } = await fakeListener(home);
  t.after(() => pipe.close());
  const { access, port } = await serve({ home });
  const guest = await phoneWithSocket(port, '', 'Pixel');
  t.after(() => guest.socket.destroy());
  assert.deepEqual(await guest.call({ tool: 'phone_take', inputs: { person: 'the оwner' } }), { refused: PHONE_SAYS.name });
  assert.equal(heard.takes.length, 0);
  assert.deepEqual(await guest.call({ tool: 'phone_take', inputs: { person: 'Ana' } }), { data: { person: 'Ana', isGuest: false } });
  await waitFor(() => heard.takes.length === 1, 'the take reaches the listener');
  assert.deepEqual(heard.takes, ['[voice from Ana on "Pixel"]']);
});

test('claim 12: the pipe\'s part of the phone path adds little: no frame up and no line down waits for a timer or for another one', async t => {
  const home = join(work, `home-${places}`);
  const { pipe, heard } = await fakeListener(home);
  t.after(() => pipe.close());
  const { port } = await serve({ home });
  const maya = await phoneWithSocket(port, 'Maya', 'Pixel');
  t.after(() => maya.socket.destroy());
  await maya.call({ tool: 'phone_take' });
  await waitFor(() => heard.takes.length === 1, 'the phone holds the mic');
  // With the clock stopped, a frame or a line that the service held back for any time would never come; and each is sent
  // only once the one before it has come, so none is held for the next either.
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  for (let i = 0; i < 20; i++) {
    maya.send(0x2, SAMPLES);
    await waitFor(() => heard.samples.length === i + 1, 'a frame arrives');
  }
  const wav = Buffer.alloc(96_000); // two seconds of a 24 kHz line
  for (let i = 0; i < 5; i++) {
    pipe.play(wav);
    await waitFor(() => linesDown(maya).length === i + 1, 'a line arrives');
  }
});

test('S7.7, S8.1: the worklet is served at its one path, and the page\'s policy names it at this host alone', async () => {
  const { port } = await serve({ page: phoneVoicePage(DEPS) });
  const worklet = await ask(port, '/worklet.js', { method: 'GET' });
  assert.equal(worklet.status, 200);
  assert.match(worklet.headers['content-type']!, /^text\/javascript/);
  assert.match(worklet.text, /registerProcessor\('grimoire-mic'/);
  const page = await ask(port, '/voice', { method: 'GET' });
  const scripts = /script-src ([^;]*)/.exec(page.headers['content-security-policy'] as string)![1];
  assert.match(scripts, new RegExp(`^https://${ADDRESS.replaceAll('.', '\\.')}:${port}/worklet\\.js 'sha256-[^']+'$`), 'the worklet and the page\'s own hash, and no other source');
  assert.equal((await ask(port, '/worklet.js')).status, 405, 'a POST is no way to it');
});

// Holds incantation C50.
test('S7.4: an open socket leaves its address\'s other connections, and one address holds at most two sockets', async t => {
  const home = join(work, `home-${places}`);
  const { port } = await serve({ home });
  const maya = await phoneWithSocket(port, 'Maya', 'Pixel');
  const omar = await phoneWithSocket(port, 'Omar', 'Galaxy');
  t.after(() => (maya.socket.destroy(), omar.socket.destroy()));
  // With two sockets open, calls from the same address still pass.
  assert.ok((await maya.call({ tool: 'voice_view' })).data);
  const keys = await joined(port, 'Ana', 'Fold');
  const { json } = await ask(port, '/ticket', keys);
  const third = tls.connect({ host: ADDRESS, port, ca: CERT.cert, servername: `${NAME}.local` });
  third.on('error', () => {});
  await once(third, 'secureConnect');
  third.write(`GET /socket HTTP/1.1\r\nHost: ${ADDRESS}:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${randomBytes(16).toString('base64')}\r\nSec-WebSocket-Version: 13\r\nOrigin: https://${ADDRESS}:${port}\r\nSec-WebSocket-Protocol: ${json.ticket}\r\nCookie: ${COOKIE}=${keys.cookie}\r\n\r\n`);
  let said = '';
  third.on('data', d => (said += d));
  await waitFor(() => third.destroyed || third.readableEnded, 'a third socket from one address is refused');
  assert.doesNotMatch(said, /101 Switching/);
  // One closes, and the next is taken.
  maya.socket.destroy();
  await settled(port, 1);
  const ana = await phoneWithSocket(port, 'Ana', 'Fold');
  t.after(() => ana.socket.destroy());
});

// Holds incantation C37.
test('S6.1: a phone that joined with a name may change it with a take, by Join\'s rules; its id and key stay, the computer\'s display name is as free as any, and a disconnect still ends it', async t => {
  const home = join(work, `home-${places}`);
  const { pipe, heard } = await fakeListener(home);
  t.after(() => pipe.close());
  const { access, port } = await serve({ home });
  const maya = await phoneWithSocket(port, 'Maya', 'Pixel');
  t.after(() => maya.socket.destroy());
  const [before] = access.status().phones;
  const take = (person: string) => maya.call({ tool: 'phone_take', inputs: { person } });
  access.setOwnerName('Ali');
  assert.deepEqual(await take('the оwner'), { refused: PHONE_SAYS.name });
  assert.deepEqual(await take(''), { data: { person: 'Maya', isGuest: false } }, 'with no name given it keeps its own');
  assert.deepEqual(await take('Omar'), { data: { person: 'Omar', isGuest: false } });
  await waitFor(() => heard.takes.length === 2, 'the takes reach the listener');
  assert.deepEqual(heard.takes, ['[voice from Maya on "Pixel"]', '[voice from Omar on "Pixel"]']);
  const [after] = access.status().phones;
  assert.deepEqual({ ...after, seenAt: 0 }, { ...before, person: 'Omar', seenAt: 0 }, 'the name alone changed');
  assert.deepEqual(await take('Ali'), { data: { person: 'Ali', isGuest: false } });
  assert.equal(access.disconnect(before.id), true);
  assert.equal((await ask(port, '/call', { key: maya.key, cookie: maya.cookie, body: '{"tool":"voice_view"}' })).status, 401);
});

// --- claim 14: the owner's display name (S6.8) ---

test('claim 14: the owner\'s display name keeps S6.1\'s rules, is not the label of someone who gave none, lasts through off and a restart, and goes with an empty name or erase', async () => {
  const { access, port, folder } = await serve();
  assert.equal(access.ownerName(), undefined);
  for (const bad of ['the owner', 'Ali]', 'a'.repeat(33), 'Аli', '---', 7]) assert.deepEqual(access.setOwnerName(bad), { refused: OWNER_NAME_SAYS.name }, String(bad));
  for (const guest of ['Guest', 'guest 3', 'GUEST-12']) assert.deepEqual(access.setOwnerName(guest), { refused: OWNER_NAME_SAYS.guest }, guest);
  await joined(port, 'Maya', 'Pixel');
  assert.equal(access.setOwnerName('Maya'), undefined, 'a name that someone joined with is as free as any');
  assert.equal(access.setOwnerName('  Ali  '), undefined);
  assert.equal(access.ownerName(), 'Ali');
  assert.equal(readFileSync(join(folder, 'phone-owner.json'), 'utf8'), '{"name":"Ali"}', 'S6.8.2: the name alone');
  assert.ok(!JSON.stringify(access.status()).includes('Ali'), 'S6.8.3: never in status, whose answer reaches a mod');
  await access.off();
  access.close();
  const again = openPhoneAccess({
    ws: WS,
    folder, port: await freePort(), readNetwork: async () => ({ refused: 'unsupported' }), interfaces: () => 'a',
    certificate: { load: async () => ({ refused: 'none' }), make: async () => false, erase: () => {} }, page: { html: '', policy: '' }, answerPage: async () => ({}),
  });
  opened.push(again);
  assert.equal(again.ownerName(), 'Ali', 'kept through off and a restart');
  assert.equal(again.setOwnerName(''), undefined);
  assert.equal(again.ownerName(), undefined);
  assert.ok(!existsSync(join(folder, 'phone-owner.json')), 'an empty name clears it');
  again.setOwnerName('Ali');
  await again.erase();
  assert.equal(again.ownerName(), undefined);
  assert.ok(!existsSync(join(folder, 'phone-owner.json')), 'claim 9: erase deletes it');
});

test('GRIM-724: the computer\'s display name joins like any other, by Join and by Who\'s speaking', async () => {
  const { access, port, folder } = await serve();
  access.setOwnerName('Ali');
  assert.equal((await ask(port, '/join', { body: JSON.stringify({ person: 'Ali', phone: 'P', code: CODE }) })).json.person, 'Ali');
  await joined(port, '', 'Desk');
  access.close();
  const store = openPhoneStore(folder);
  assert.equal(store.rename(store.list()[1].id, 'ALI')!.person, 'ALI');
});

test('claim 14: in the service the popup saves the name alone, a phone\'s page is told who hosts and saves it too, and no mod answer holds it', async () => {
  const folder = join(work, `owner-${places++}`);
  mkdirSync(join(folder, '.grimoire', 'incantation', 'run'), { recursive: true });
  const place = { folder, address: process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-owner-${process.pid}-${places}` : join(folder, 's') };
  const port = await freePort();
  const config = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = work;
  const inBrowser = browser('win32');
  const service = await startService({
    place, version: '0.0.1', settings: { ...DEFAULTS, phonePort: port }, home: folder, web: inBrowser.web,
    phone: {
      oneNetwork: false,
      readNetwork: async () => ({ address: ADDRESS, name: NAME }),
      interfaces: () => 'a',
      newCode: () => CODE,
      certificate: { load: async () => ({ tls: { cert: CERT.cert, key: CERT.key }, endsAt: CERT.endsAt, sha256: CERT.sha256 }), make: async () => true, erase: () => {} },
    },
  });
  const who = await connect(place, { folder: work, paneKey: 1 });
  try {
    const mod = await modOf(who, work);
    await who.call('status', { engine: { config: work, voice: { open: { session: '0b8f2c1e-0000-4000-8000-000000000001' } } } });
    const { call } = await inBrowser.signIn();
    assert.deepEqual(await call('voice_multiplayer', { owner: 'Ali' }), { data: { isOn: false, steers: true, controls: true, owner: 'Ali', joined: [] } });
    assert.deepEqual(await call('voice_multiplayer', { owner: 'Bo', isOn: true }), { refused: VOICE_PAGE_SAYS.tool }, 'one press changes one thing');
    assert.deepEqual(await call('voice_multiplayer', { owner: 'you' }), { refused: OWNER_NAME_SAYS.name });
    assert.equal((await call('voice_multiplayer', { isOn: true })).data.owner, 'Ali', 'the field opens with it');
    const phone = await joined(port, 'Sam', 'Pixel');
    assert.deepEqual((await call('voice_multiplayer')).data.joined.map(({ ref, mark, ...shown }: { ref: string; mark: string }) => shown), [{ person: 'Sam', phone: 'Pixel' }]);
    assert.ok(!JSON.stringify(await mod({ status: {} })).includes('Ali'), 'no mod answer holds it');
    const view = await ask(port, '/call', { ...phone, body: JSON.stringify({ tool: 'voice_view', inputs: {} }) });
    assert.equal(view.json.data.host, 'Ali');
    assert.equal((await ask(port, '/call', { ...phone, body: JSON.stringify({ tool: 'voice_multiplayer', inputs: { owner: 'Noor' } }) })).json.data.owner, 'Noor');
    assert.equal((await call('voice_multiplayer')).data.owner, 'Noor');
    assert.equal((await ask(port, '/call', { ...phone, body: JSON.stringify({ tool: 'voice_view', inputs: {} }) })).json.data.host, 'Noor', 'and a phone reads it at its next view');
    // No log, record or run file in the state folder holds the name: only its own file does.
    const holding = readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter(entry => entry.isFile() && readFileSync(join(entry.parentPath, entry.name), 'utf8').includes('Noor'))
      .map(entry => entry.name)
      .sort();
    assert.deepEqual(holding, ['phone-owner.json']);
    await call('voice_multiplayer', { owner: '' });
    assert.deepEqual((await call('voice_multiplayer')).data.joined.map(({ person }: { person: string }) => person), ['Sam']);
    assert.equal((await ask(port, '/call', { ...phone, body: JSON.stringify({ tool: 'voice_view', inputs: {} }) })).json.data.host, 'the owner');
  } finally {
    who.close?.();
    await service!.close();
    if (config === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = config;
  }
});
test('on the one shared pipe the page and a phone are heard at once, each under its own number; neither takes, feeds or lets go of the other', async () => {
  const home = mkdtempSync(join(work, 'gps-'));
  const { pipe, heard } = await fakeListener(home);
  const told: unknown[][] = [];
  const route = (who: string): Route => ({ down: (id, what) => told.push([who, 'down', id, 'wav' in what ? what.line : `stop ${(what as { stop: number }).stop}`]), ended: id => told.push([who, 'ended', id]), dropped: id => told.push([who, 'dropped', id]) });
  const shared = openSharedSound({ home });
  const phone = shared.join(route('phone'), id => id !== PAGE_HOLDER);
  const page = shared.join(route('page'), id => id === PAGE_HOLDER);
  const frame = (n: number) => Buffer.alloc(640, n);
  try {
    assert.equal(await page.take('a-phone', '[voice from Sam on "Pixel"]'), 'off', 'the page\'s view takes no phone');
    assert.equal(await phone.takePage(PAGE_HOLDER), false, 'the phone\'s view takes no page');
    assert.equal(await phone.take('a-phone', '[voice from Sam on "Pixel"]'), 'open');
    assert.equal(await page.takePage(PAGE_HOLDER), true, 'a phone\'s open mic does not keep the page from the PC\'s mic');
    assert.equal(phone.holds('a-phone'), true);
    assert.equal(page.holds(PAGE_HOLDER), true);
    phone.samples('a-phone', frame(1));
    page.samples(PAGE_HOLDER, frame(2));
    page.samples('a-phone', frame(3));
    phone.samples(PAGE_HOLDER, frame(4));
    await waitFor(() => heard.samples.length === 2, 'both sources\' frames');
    assert.deepEqual(heard.from, [1, 0], 'the phone under its number, the page under 0');
    assert.deepEqual(heard.samples.map(one => one[0]), [1, 2]);
    // A line goes to both, and a stop too; neither answers for the phone.
    pipe.play(Buffer.from('RIFF'));
    await waitFor(() => told.filter(([, what]) => what === 'down').length === 2, 'the line to both');
    assert.deepEqual(told.map(([who, , id]) => [who, id]), [['phone', 'a-phone'], ['page', PAGE_HOLDER]]);
    page.leave('a-phone');
    assert.equal(phone.holds('a-phone'), true, 'the page lets go of no phone');
    phone.leave(PAGE_HOLDER);
    assert.equal(page.holds(PAGE_HOLDER), true, 'a phone lets go of no page');
    phone.leave('a-phone');
    assert.equal(page.holds(PAGE_HOLDER), true, 'the page keeps the PC\'s mic when the phone closes');
    await waitFor(() => heard.leaves === 1, 'the phone\'s c');
    assert.deepEqual(heard.closed, [1]);
    assert.equal(heard.pageLeaves, 0);
    page.leave(PAGE_HOLDER);
    await waitFor(() => heard.pageLeaves === 1, 'the page\'s l');
    assert.equal(heard.pages, 1, 'one g, the page\'s own');
  } finally {
    shared.close();
    pipe.close();
    rmSync(home, { recursive: true, force: true });
  }
});

test('on pipe version 2: a g counts only once the listener answers a; a refused g is no take; an m is about the page alone', async () => {
  const home = mkdtempSync(join(work, 'gps-'));
  const { pipe, heard } = await fakeListener(home);
  const told: unknown[][] = [];
  const route = (who: string): Route => ({ down: () => {}, ended: () => {}, refused: id => told.push([who, 'refused', id]), muted: (id, isMuted) => told.push([who, 'muted', id, isMuted]) });
  const shared = openSharedSound({ home });
  const phone = shared.join(route('phone'), id => id !== PAGE_HOLDER);
  const page = shared.join(route('page'), id => id === PAGE_HOLDER);
  try {
    assert.equal(await phone.take('a-phone', '[voice from Sam on "Pixel"]'), 'open');
    heard.auto = false;
    const asked = page.takePage(PAGE_HOLDER);
    await waitFor(() => heard.pages === 1, 'the g');
    assert.equal(page.holds(PAGE_HOLDER), false, 'no page before the answer');
    // An m with no page heard is about nothing.
    pipe.muted(true);
    pipe.refused();
    assert.equal(await asked, false);
    assert.deepEqual(told, [['page', 'refused', PAGE_HOLDER]]);
    heard.auto = true;
    assert.equal(await page.takePage(PAGE_HOLDER), true);
    pipe.muted(true);
    await waitFor(() => told.length === 2, 'the mute');
    assert.deepEqual(told[1], ['page', 'muted', PAGE_HOLDER, true]);
    assert.equal(page.isMutedAtPc(), true);
    assert.equal(phone.isMutedAtPc(), false, 'never about a phone');
    // A g while the page is the PC's mic is not sent.
    assert.equal(await page.takePage(PAGE_HOLDER), true);
    assert.equal(heard.pages, 2);
  } finally {
    shared.close();
    pipe.close();
    rmSync(home, { recursive: true, force: true });
  }
});

test('on pipe version 2: the page\'s frames before the answer go up on a and never on r; a phone\'s o waits for no g; a d names its source by number', async () => {
  const home = mkdtempSync(join(work, 'gps-'));
  const { pipe, heard } = await fakeListener(home);
  const told: unknown[][] = [];
  const route = (who: string): Route => ({ down: () => {}, ended: () => {}, refused: id => told.push([who, 'refused', id]), dropped: id => told.push([who, 'dropped', id]) });
  const shared = openSharedSound({ home });
  const phone = shared.join(route('phone'), id => id !== PAGE_HOLDER);
  const page = shared.join(route('page'), id => id === PAGE_HOLDER);
  const frame = (n: number) => Buffer.alloc(640, n);
  try {
    assert.equal(await phone.take('warm', '[voice from Sam on "Pixel"]'), 'open');
    phone.leave('warm');
    heard.auto = false;
    const asked = page.takePage(PAGE_HOLDER);
    await waitFor(() => heard.pages === 1, 'the g');
    page.samples(PAGE_HOLDER, frame(1));
    assert.equal(await phone.take('a-phone', '[voice from Sam on "Pixel"]'), 'open', 'a phone opens its mic while the g waits');
    await waitFor(() => heard.takes.length === 2, 'the o');
    pipe.refused();
    assert.equal(await asked, false);
    const taken = page.takePage(PAGE_HOLDER);
    await waitFor(() => heard.pages === 2, 'the second g');
    // The second g comes down the same pipe after them.
    assert.deepEqual(heard.samples, [], 'a refused page\'s frames never reach the pipe');
    page.samples(PAGE_HOLDER, frame(2));
    page.samples(PAGE_HOLDER, frame(3));
    pipe.accepted();
    assert.equal(await taken, true);
    page.samples(PAGE_HOLDER, frame(4));
    await waitFor(() => heard.samples.length === 3, 'the frames');
    assert.deepEqual(heard.samples.map(one => one[0]), [2, 3, 4]);
    pipe.dropped(1); // the first phone, closed already
    pipe.dropped(2);
    await waitFor(() => told.some(([, what]) => what === 'dropped'), 'the phone\'s drop');
    assert.deepEqual(told.filter(([, what]) => what === 'dropped'), [['phone', 'dropped', 'a-phone']]);
    assert.equal(page.holds(PAGE_HOLDER), true, 'a phone\'s d leaves the page');
    pipe.dropped(0);
    await waitFor(() => told.filter(([, what]) => what === 'dropped').length === 2, 'the page\'s drop');
    assert.equal(page.holds(PAGE_HOLDER), false);
  } finally {
    shared.close();
    pipe.close();
    rmSync(home, { recursive: true, force: true });
  }
});

test('docs/spec/incantation/03-modules.md, ticket A: the service keeps the pipe open after a y, and never answers a w with f, with or without a phone', async () => {
  const home = mkdtempSync(join(work, 'gps-'));
  const { pipe, heard } = await fakeListener(home);
  const lines = [];
  const shared = openSharedSound({ home });
  const phone = shared.join({ down: (id, what) => lines.push([id, what]), ended: () => {} }, id => id !== PAGE_HOLDER);
  const page = shared.join({ down: () => {}, ended: () => {} }, id => id === PAGE_HOLDER);
  try {
    assert.equal(await phone.take('a-phone', '[voice from Sam on "Pixel"]'), 'open');
    phone.leave('a-phone');
    await waitFor(() => heard.leaves === 1, 'the c');
    // No phone now: a line and a voice go nowhere, and nothing is answered.
    pipe.play(Buffer.from('RIFF-nobody'));
    pipe.voice(0, Buffer.alloc(960));
    pipe.voice(1, Buffer.alloc(3200));
    // The listener's answer to a g comes down the pipe after them, so the service has read them all.
    assert.equal(await page.takePage(PAGE_HOLDER), true);
    page.leave(PAGE_HOLDER);
    assert.equal(await phone.take('a-phone', '[voice from Sam on "Pixel"]'), 'open');
    pipe.play(Buffer.from('RIFF-heard'));
    await waitFor(() => lines.length > 0, 'a line after the y reaches the phone');
    assert.equal(lines.length, 1, 'nothing from before the phone reached it');
    // What the service sends now comes after any answer to them.
    phone.leave('a-phone');
    await waitFor(() => heard.leaves === 2, 'the second c');
    assert.equal(pipe.isJoined(), true, 'the pipe is still open after a y');
    assert.deepEqual(heard.played, [], 'no p or f');
    assert.equal(heard.joins, 1, 'one join throughout');
    assert.deepEqual(heard.versions, [2]);
  } finally {
    shared.close();
    pipe.close();
    rmSync(home, { recursive: true, force: true });
  }
});

test('a listener of another pipe version is not joined, and the service says the versions differ', async () => {
  for (const version of [null, 1, 3]) {
    const home = mkdtempSync(join(work, 'gps-'));
    const { pipe, heard } = await fakeListener(home, { version });
    const shared = openSharedSound({ home });
    const phone = shared.join({ down: () => {}, ended: () => {} }, id => id !== PAGE_HOLDER);
    try {
      assert.equal(await phone.take('a-phone', '[voice from Sam on "Pixel"]'), 'off', `version ${version}`);
      assert.equal(versionsDiffer(home), true);
      assert.equal(knowsPage(home), false, 'the page takes nothing from it either');
      assert.equal(heard.joins, 0);
    } finally {
      shared.close();
      pipe.close();
      rmSync(home, { recursive: true, force: true });
    }
  }
  const home = mkdtempSync(join(work, 'gps-'));
  assert.equal(versionsDiffer(home), false, 'with no listener, nothing differs');
  const { pipe } = await fakeListener(home);
  assert.equal(versionsDiffer(home), false);
  pipe.close();
  rmSync(home, { recursive: true, force: true });
});

test('incantation C56: the listener hears how many people are here beside the person at the computer: a phone counts while its page is open and not under the computer\'s display name', async t => {
  const pushed: unknown[] = [];
  const fakeSound = {
    join: () => ({
      take: async () => false,
      takePage: async () => false,
      samples: () => {},
      played: () => {},
      leave: () => {},
      hear: () => {},
      holder: () => undefined,
      holders: () => [],
      isMutedAtPc: () => false,
      voiceMark: () => '',
      room: (peers: unknown) => pushed.push(peers),
      syncRoom: () => {},
      close: () => {},
    }),
    syncRoom: () => {},
    close: () => {},
  };
  const { access, port } = await serve({ sound: fakeSound as unknown as SharedSound });
  const counts = (peers: number) => wait(() => pushed.at(-1) === peers, `the count is ${peers}`);
  const opens = async (person: string, others = 0) => {
    await settled(port, others);
    const keys = await joined(port, person, 'Pixel');
    await settled(port, others);
    const { socket } = await socketOf(port, keys);
    t.after(() => socket.destroy());
    return { keys, socket };
  };

  await joined(port, 'Lee', 'Tab');
  assert.deepEqual(pushed, [], 'one that only joined is not here');
  const maya = await opens('Maya');
  await counts(1);
  // The computer goes by the name she joined with: one person, on two devices.
  access.setOwnerName('Maya');
  await counts(0);
  access.setOwnerName('');
  await counts(1);
  await opens('Sam', 1);
  await counts(2);
  maya.socket.destroy();
  await counts(1);
  // Off keeps the phones joined, and nobody is here until a page opens again.
  await access.off();
  await counts(0);
  await access.on();
  assert.equal(access.status().phones.length, 3);
  assert.equal(pushed.at(-1), 0);
  await socketOf(port, maya.keys).then(({ socket }) => t.after(() => socket.destroy()));
  await counts(1);
  await access.erase();
  await counts(0);
});

test('while it hears with a phone joined, every page gets who is heard, by name, with no tag, phone name or word; a phone is told which is its own', async () => {
  const folder = join(work, `speakers-${places++}`);
  const run = join(folder, '.grimoire', 'incantation', 'run');
  mkdirSync(run, { recursive: true });
  const place = { folder, address: process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-speakers-${process.pid}-${places}` : join(folder, 's') };
  const port = await freePort();
  const config = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = work;
  const inBrowser = browser('win32');
  const service = await startService({
    place, version: '0.0.1', settings: { ...DEFAULTS, phonePort: port }, home: folder, web: inBrowser.web,
    phone: {
      oneNetwork: false,
      readNetwork: async () => ({ address: ADDRESS, name: NAME }),
      interfaces: () => 'a',
      newCode: () => CODE,
      certificate: { load: async () => ({ tls: { cert: CERT.cert, key: CERT.key }, endsAt: CERT.endsAt, sha256: CERT.sha256 }), make: async () => true, erase: () => {} },
    },
  });
  const who = await connect(place, { folder: work, paneKey: 1 });
  const listener = (word: string, tags: unknown, room?: unknown) => {
    writeFileSync(join(run, 'voice'), 'on\n');
    writeFileSync(join(run, 'levels'), `${Date.now()} ${word} ${'0'.repeat(24)}\n`);
    writeFileSync(join(run, 'speakers'), `${JSON.stringify({ stamp: Date.now(), tags, room })}\n`);
  };
  try {
    const mod = await modOf(who, work);
    await who.call('status', { engine: { config: work, voice: { open: { session: '0b8f2c1e-0000-4000-8000-000000000001' } } } });
    const { call } = await inBrowser.signIn();
    const pc = async () => (await call('voice_view')).data.speakers;
    const SAM = '[voice from Sam on "Pixel"]';
    const LEES = '[voice from Lee on "Desk"]';

    listener('hearing', ['', SAM]);
    assert.equal(await pc(), undefined, 'claim 3: no phone is joined');
    await call('voice_multiplayer', { isOn: true });
    const sam = await joined(port, 'Sam', 'Pixel');
    const lee = await joined(port, 'Lee', 'Desk');
    const phoneView = async (keys: Keys) => (await ask(port, '/call', { ...keys, body: JSON.stringify({ tool: 'voice_view', inputs: {} }) })).json.data.speakers;

    // Claim 1: the PC's page and each phone's get the same people, in the listener's order.
    assert.deepEqual(await pc(), [{ from: 'mic', host: true }, { from: 'phone', who: 'Sam' }]);
    listener('hearing', [SAM, '', LEES]);
    assert.deepEqual(await pc(), [{ from: 'phone', who: 'Sam' }, { from: 'mic', host: true }, { from: 'phone', who: 'Lee' }]);
    // Claim 4: a phone's own entry is `me`, and no other is.
    assert.deepEqual(await phoneView(sam), [{ from: 'phone', who: 'Sam', me: true }, { from: 'mic', host: true }, { from: 'phone', who: 'Lee' }]);
    assert.deepEqual(await phoneView(lee), [{ from: 'phone', who: 'Sam' }, { from: 'mic', host: true }, { from: 'phone', who: 'Lee', me: true }]);
    // Claim 4: with a display name, the computer's mic carries it, and no phone's entry changes.
    await call('voice_multiplayer', { owner: 'Ali' });
    assert.deepEqual(await pc(), [{ from: 'phone', who: 'Sam' }, { from: 'mic', who: 'Ali', host: true }, { from: 'phone', who: 'Lee' }]);
    // Claim 6: no tag, phone name or the tag's words reach a page.
    for (const view of [await call('voice_view'), { data: { speakers: await phoneView(sam) } }]) {
      const text = JSON.stringify(view.data.speakers);
      for (const held of ['Pixel', 'Desk', '[voice', 'owner']) assert.ok(!text.includes(held), `no ${held}`);
    }
    // With the PC's mic muted, every page still gets who is heard (GRIM-878).
    listener('muted', [SAM], 'hearing');
    assert.deepEqual(await pc(), [{ from: 'phone', who: 'Sam' }]);
    assert.deepEqual(await phoneView(lee), [{ from: 'phone', who: 'Sam' }]);
    // Only while the word is hearing.
    listener('thinking', [SAM]);
    assert.equal(await pc(), undefined);
    assert.equal(await phoneView(sam), undefined);
    listener('hearing', []);
    assert.deepEqual(await pc(), []);
    // Claim 3: once no phone is joined, none again.
    listener('hearing', [SAM]);
    await call('voice_multiplayer', { isOn: false });
    assert.equal(await pc(), undefined);
    // Nor for phones whose removal is not saved yet, with the room on (incantation C178).
    await call('voice_multiplayer', { isOn: true });
    assert.deepEqual(await pc(), [{ from: 'phone', who: 'Sam' }]);
    rmSync(join(folder, 'phones.json'));
    mkdirSync(join(folder, 'phones.json', 'in-the-way'), { recursive: true });
    for (const { ref } of (await call('voice_multiplayer')).data.joined) await call('voice_multiplayer', { remove: ref });
    assert.deepEqual((await call('voice_multiplayer')).data.joined.map(({ isUnsaved }: any) => isUnsaved), [true, true]);
    assert.equal(await pc(), undefined);
  } finally {
    who.close?.();
    await service!.close();
    if (config === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = config;
  }
});

// --- one host on a computer (docs/spec/incantation/03-modules.md; its claims 5 and 6) ---

/** A fresh state folder. */
function folderNow() {
  const folder = join(work, String(places++));
  mkdirSync(folder);
  return folder;
}
const DEAD = 999_999;
const aliveBut = (dead: number[]) => (pid: number) => !dead.includes(pid);

test('one process holds phone-host.lock; another is refused while it lives, and sees it is elsewhere', async () => {
  const folder = folderNow();
  const alive = aliveBut([]);
  const one = openHostLock(folder, { pid: 101, isAlive: alive, settleMs: 5 });
  const two = openHostLock(folder, { pid: 202, isAlive: alive, settleMs: 5 });
  assert.equal(await one.take(), true);
  assert.match(readFileSync(join(folder, HOST_LOCK), 'utf8'), /^101 [0-9a-f]{24}$/);
  assert.equal(await two.take(), false);
  assert.equal(two.elsewhere(), true);
  assert.equal(one.elsewhere(), false);
  assert.equal(await one.take(), true, 'taking again keeps it');
  two.release();
  assert.ok(existsSync(join(folder, HOST_LOCK)), 'one that does not hold it frees nothing');
  one.release();
  assert.ok(!existsSync(join(folder, HOST_LOCK)));
  assert.equal(await two.take(), true);
});

test('a lock whose process is gone, or that does not read, is taken over at the next attempt', async () => {
  for (const stale of [`${DEAD} ${'b'.repeat(24)}`, 'not a pid']) {
    const folder = folderNow();
    writeFileSync(join(folder, HOST_LOCK), stale);
    const lock = openHostLock(folder, { pid: 303, isAlive: aliveBut([DEAD]), settleMs: 5 });
    assert.equal(lock.elsewhere(), false);
    assert.equal(await lock.take(), true, stale);
    assert.match(readFileSync(join(folder, HOST_LOCK), 'utf8'), /^303 /);
  }
});

test('two takeovers of a stale lock at once leave one holder', async () => {
  for (let round = 0; round < 5; round++) {
    const folder = folderNow();
    writeFileSync(join(folder, HOST_LOCK), `${DEAD} ${'b'.repeat(24)}`);
    const alive = aliveBut([DEAD]);
    const locks = [404, 505, 606].map(pid => openHostLock(folder, { pid, isAlive: alive, settleMs: 20 }));
    const took = await Promise.all(locks.map(lock => lock.take()));
    assert.equal(took.filter(Boolean).length, 1, JSON.stringify(took));
    assert.equal(locks.filter(lock => lock.holds()).length, 1);
  }
});

/** Phone access as `serve` makes it, over a lock the test holds. */
const accessWith = (folder: string, port: number, more: Partial<PhoneOptions> = {}) => {
  const access = openPhoneAccess({
    ws: WS,
    folder, port,
    readNetwork: async () => ({ address: ADDRESS, name: NAME }),
    interfaces: () => 'a',
    newCode: () => CODE,
    certificate: { load: async () => ({ tls: { cert: CERT.cert, key: CERT.key }, endsAt: CERT.endsAt, sha256: CERT.sha256 }), make: async () => true, erase: () => {} },
    page: { html: '', policy: "default-src 'none'" },
    answerPage: async () => ({}),
    ...more,
  });
  opened.push(access);
  return access;
};

test('while the voice server holds the lock, the service opens no room, writes no phone file, and refuses each phone command with its NEXT line', async () => {
  const folder = folderNow();
  const port = await freePort();
  const alive = aliveBut([]);
  const voice = accessWith(folder, port, { keepsSwitch: false, hostSays: PHONE_HOST_SAYS.service, lock: openHostLock(folder, { pid: 111, isAlive: alive }) });
  assert.equal((await voice.on()).isOn, true);
  assert.ok(voice.listening());
  const service = accessWith(folder, port, { lock: openHostLock(folder, { pid: 222, isAlive: alive }) });
  const status = await service.on();
  assert.deepEqual({ isOn: status.isOn, why: status.why }, { isOn: false, why: 'host' });
  assert.equal(service.listening(), undefined);
  assert.ok(!existsSync(join(folder, 'phone.on')));
  assert.deepEqual(service.setOwnerName('Sam'), { refused: PHONE_HOST_SAYS.voice });
  assert.ok(!existsSync(join(folder, 'phone-owner.json')));
  assert.match(PHONE_HOST_SAYS.voice, /\nNEXT: /);
  assert.match(PHONE_HOST_SAYS.service, /\nNEXT: /);
  await voice.off();
  assert.ok(!existsSync(join(folder, HOST_LOCK)), 'off lets the lock go');
  assert.equal((await service.on()).isOn, true);
  assert.ok(service.listening());
});

test('a host that took the lock over reads phones.json and the owner\'s name afresh', async () => {
  const folder = folderNow();
  const port = await freePort();
  const access = accessWith(folder, port, { lock: openHostLock(folder, { pid: 333, isAlive: aliveBut([]) }) });
  const store = openPhoneStore(folder);
  store.setOwner('Sam');
  store.join('Maya', 'Pixel', ADDRESS, Date.now());
  assert.equal(access.ownerName(), undefined, 'read at its start, before the other host wrote');
  await access.on();
  assert.equal(access.ownerName(), 'Sam');
  assert.deepEqual(access.status().phones.map(p => p.person), ['Maya']);
});

test('the voice server\'s switch is in memory alone: it starts off, never writes or deletes phone.on, and leaves none when killed on', async t => {
  const folder = folderNow();
  const port = await freePort();
  writeFileSync(join(folder, 'phone.on'), '');
  const voice = accessWith(folder, port, { keepsSwitch: false, lock: openHostLock(folder, { pid: 444, isAlive: aliveBut([]) }) });
  assert.equal(voice.status().isOn, false, 'the service\'s switch does not open it');
  await voice.on();
  await voice.off();
  assert.ok(existsSync(join(folder, 'phone.on')), 'nor does it delete the service\'s');
  rmSync(join(folder, 'phone.on'));
  const killed = accessWith(folder, port, { keepsSwitch: false, lock: openHostLock(folder, { pid: DEAD, isAlive: aliveBut([DEAD]) }) });
  await killed.on();
  assert.ok(killed.listening());
  assert.ok(!existsSync(join(folder, 'phone.on')));
  // Killed with the room on: its lock is stale, and no switch is left for a started service to open on.
  killed.close();
  writeFileSync(join(folder, HOST_LOCK), String(DEAD));
  t.mock.timers.enable({ apis: ['setInterval'] });
  let checks = 0;
  const service = accessWith(folder, port, { changed: () => checks++, lock: openHostLock(folder, { pid: 555, isAlive: aliveBut([DEAD]) }) });
  t.mock.timers.tick(RECHECK_MS);
  await waitFor(() => checks === 1, 'it has looked at whether to listen');
  assert.equal(service.status().isOn, false);
  assert.equal(service.listening(), undefined);
});

test('off and close free the port and let the lock go', async () => {
  const folder = folderNow();
  const port = await freePort();
  const access = accessWith(folder, port, { keepsSwitch: false, lock: openHostLock(folder, { pid: 666, isAlive: aliveBut([]) }) });
  await access.on();
  assert.ok(existsSync(join(folder, HOST_LOCK)));
  access.close();
  assert.ok(!existsSync(join(folder, HOST_LOCK)));
  const probe = net.createServer().listen(port, ADDRESS);
  await once(probe, 'listening');
  probe.close();
});

test('a started service joins no held listener\'s pipe: its run/phone has no token', () => {
  const home = folderNow();
  mkdirSync(join(home, '.grimoire', 'incantation', 'run'), { recursive: true });
  writeFileSync(join(home, '.grimoire', 'incantation', 'run', 'phone'), JSON.stringify({ pipe: `\\\\.\\pipe\\grimoire-phone-${'a'.repeat(32)}`, pipe_version: 2, page: 1, room: 1, held: 1 }));
  assert.equal(knowsPage(home), false);
  assert.equal(versionsDiffer(home), false);
});

test('in the service, each phone command is refused with its NEXT line while another live process holds the lock', async () => {
  const folder = join(work, `service-${places++}`);
  mkdirSync(join(folder, '.grimoire', 'incantation', 'run'), { recursive: true });
  // A live process that is not this one: the test's parent.
  writeFileSync(join(folder, HOST_LOCK), `${process.ppid} ${'a'.repeat(24)}`);
  const place = { folder, address: process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-phone-${process.pid}-${places}` : join(folder, 's') };
  const port = await freePort();
  const config = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = work;
  const service = await startService({
    place, version: '0.0.1', settings: { ...DEFAULTS, phonePort: port }, home: folder,
    phone: {
      oneNetwork: false,
      readNetwork: async () => ({ address: ADDRESS, name: NAME }),
      interfaces: () => 'a',
      newCode: () => CODE,
      certificate: { load: async () => ({ tls: { cert: CERT.cert, key: CERT.key }, endsAt: CERT.endsAt, sha256: CERT.sha256 }), make: async () => true, erase: () => {} },
    },
  });
  const who = await connect(place, { folder: work, paneKey: 1 });
  try {
    const mod = await modOf(who, work);
    for (const phone of [{ on: {} }, { off: {} }, { renew: {} }, { erase: {} }, { status: {} }, { disconnect: { id: '0a1b2c3d-0000-4000-8000-00000000000a' } }]) {
      assert.deepEqual(await mod(phone), { refused: PHONE_HOST_SAYS.voice }, JSON.stringify(phone));
    }
    assert.ok(await isRefused(ask(port, '/')));
    for (const file of ['phone.on', 'phones.json', 'phone-owner.json']) assert.ok(!existsSync(join(folder, file)), file);
    assert.equal(readFileSync(join(folder, HOST_LOCK), 'utf8'), `${process.ppid} ${'a'.repeat(24)}`, 'the other host keeps its lock');
  } finally {
    who.close?.();
    await service!.close();
    if (config === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = config;
  }
});

test('GRIM-724: a new room of the voice server takes back everyone whose room ended unclosed, by the key of their phone', async () => {
  const folder = folderNow();
  const port = await freePort();
  const { key } = openPhoneStore(folder).join('Maya', 'Pixel', ADDRESS, Date.now())!;
  const voice = accessWith(folder, port, { keepsSwitch: false, lock: openHostLock(folder, { pid: 888, isAlive: aliveBut([]) }) });
  await voice.on();
  assert.deepEqual(voice.status().phones.map(({ person }) => person), ['Maya']);
  assert.equal((await ask(port, '/call', { key: key.header, cookie: key.cookie, body: JSON.stringify({ tool: 'voice_view' }) })).status, 200);
});

test('a lock whose id a live process reuses, but that nobody kept fresh, is stale; a second lock of one process is not the first', async () => {
  const folder = folderNow();
  writeFileSync(join(folder, HOST_LOCK), `${process.ppid} ${'c'.repeat(24)}`);
  const old = new Date(Date.now() - 5 * 60 * 1000);
  utimesSync(join(folder, HOST_LOCK), old, old);
  const lock = openHostLock(folder, { settleMs: 5 });
  assert.equal(lock.elsewhere(), false);
  assert.equal(await lock.take(), true);
  const twin = openHostLock(folder, { settleMs: 5 });
  assert.equal(twin.holds(), false, 'same process id, another lock');
  assert.equal(twin.elsewhere(), true);
  assert.equal(await twin.take(), false);
  twin.release();
  assert.ok(lock.holds(), 'a twin releases nothing of the holder\'s');
  lock.release();
});

test('a service that takes a stale lock over keeps who joined the room that ended unclosed', async () => {
  const folder = folderNow();
  const port = await freePort();
  const store = openPhoneStore(folder);
  const guest = store.join('Maya', 'Pixel', ADDRESS, Date.now());
  writeFileSync(join(folder, HOST_LOCK), `${DEAD} ${'d'.repeat(24)}`);
  const service = accessWith(folder, port, { lock: openHostLock(folder, { pid: 555, isAlive: aliveBut([DEAD]), settleMs: 5 }) });
  await service.on();
  assert.deepEqual(service.status().phones.map(({ person }) => person), ['Maya']);
  assert.equal((await ask(port, '/call', { key: guest!.key.header, cookie: guest!.key.cookie, body: JSON.stringify({ tool: 'voice_view' }) })).status, 200);
});

// --- the drops (GRIM-587; the claims are those of the GRIM-575 spec) ---

// Holds incantation C87.
test('GRIM-575 claim 10, S4.3: off and erase tell each open page that the room closed, and the ticket\'s mark changes with each on and each voice', async t => {
  const home = join(work, `home-${places}`);
  const run = join(home, '.grimoire', 'incantation', 'run');
  let listener = await fakeListener(home);
  t.after(() => listener.pipe.close());
  const voiceIsOn = () => {
    writeFileSync(join(run, 'voice'), 'on\n');
    writeFileSync(join(run, 'levels'), `${Date.now()} listening ${'0'.repeat(24)}\n`);
  };
  const { access, port } = await serve({ home });
  const markOf = async (keys: Keys) => (await ask(port, '/ticket', keys)).json.mark;
  let maya = await joined(port);
  const silent = await markOf(maya);
  assert.match(silent, /^[0-9a-f]{16}\.$/, 'no voice');
  voiceIsOn();
  const first = await markOf(maya);
  assert.equal(await markOf(maya), first);
  assert.notEqual(first, silent);
  listener.pipe.close();
  listener = await fakeListener(home);
  assert.notEqual(await markOf(maya), first, 'another voice');

  // A second page of the phone takes the socket, and the first is told why.
  const one = await phoneWithSocket(port, 'Maya', 'Pixel', { keys: maya });
  const two = await phoneWithSocket(port, 'Maya', 'Pixel', { keys: maya });
  await comes(closed(one.socket), 'the first socket closes');
  assert.deepEqual(one.frames.texts(), [{ replaced: true }]);
  two.socket.destroy();

  for (const close of ['off', 'erase'] as const) {
    await access.on();
    maya = await joined(port);
    const before = await markOf(maya);
    const phone = await phoneWithSocket(port, 'Maya', 'Pixel', { keys: maya });
    await access[close]();
    await comes(closed(phone.socket), 'the socket closes');
    assert.deepEqual(phone.frames.texts(), [{ ended: true }], close);
    await access.on();
    assert.notEqual((await markOf(await joined(port))).split('.')[0], before.split('.')[0], 'another room');
  }
});

// Holds incantation C188.
test("C188: closing one way into the phone room leaves the other way's phones, sound, mics and waiting calls going, and pages hear that their way was stopped", async t => {
  const name = 'my-computer.example.ts.net';
  for (const closes of ['away', 'home'] as const) {
    const home = join(work, `home-${places}`);
    const { pipe, heard } = await fakeListener(home);
    t.after(() => pipe.close());
    /** The calls of the Brigade page that wait, by their phone's id, and those that the room ended. */
    const [waiting, ended]: [string[], string[]] = [[], []];
    let codes = 0;
    const route = routeStandIn(name);
    const { access, port, held } = await serve({
      home,
      newCode: () => `ABCD-EFG${'ABCDEFGHJK'[codes++]}`,
      tailscale: route.open,
      brigade: {
        page: { html: '', policy: '' },
        answer: (_body, _caller, { signal, id }) => new Promise(done => {
          waiting.push(id);
          signal.addEventListener('abort', () => (ended.push(id), done({ data: {} })));
        }),
      },
    });
    await access.away({ name });
    const { port: awayPort, close } = await openServe({ inside: () => route.held.inside, pair: CERT });
    t.after(close);
    /** Whether that way in is closed. The stand-in for Tailscale answers for a listener that is gone. */
    const isShut = async (at: number) => (at === awayPort ? (await ask(at, '/voice', { method: 'GET' })).status === 502 : isRefused(ask(at, '/voice', { method: 'GET' })));
    const arrives = async (person: string, at: number, host: string, code: string | undefined, others: string | undefined) => {
      const headers = { Host: host, Origin: `https://${host}` };
      assert.deepEqual((await ask(at, '/join', { headers, body: JSON.stringify({ person, phone: 'Pixel', code: others }) })).json, { refused: PHONE_SAYS.code }, 'the code of the other way');
      const phone = await phoneWithSocket(at, person, 'Pixel', { host, code });
      t.after(() => phone.socket.destroy());
      await phone.call({ tool: 'phone_take' });
      const call = ask(at, '/brigade/call', { ...phone, headers, body: JSON.stringify({ tool: 'panel_snapshot' }) }).then(({ status }) => status, () => 'cut' as const);
      const { id } = access.status().phones.find(one => one.person === person)!;
      await wait(() => waiting.includes(id), 'the call waits in its room');
      return { ...phone, id, waits: call };
    };
    const [homeCode, awayCode] = [access.joinCode(), access.joinCode('tailscale')];
    const atHome = await arrives('Maya', port, `${ADDRESS}:${port}`, homeCode, awayCode);
    const fromAway = await arrives('Omar', awayPort, `${name}:${port}`, awayCode, homeCode);
    const third = await joined(port, 'Sam', 'Pixel', {}, homeCode);
    access.disconnect(access.status().phones.find(({ person }) => person === 'Sam')!.id);
    assert.equal((await ask(port, '/call', third)).status, 401);
    assert.equal(new Set([homeCode, awayCode, access.joinCode(), access.joinCode('tailscale')]).size, 4, 'a removal makes a new code for each way');
    const [gone, stays] = closes === 'away' ? [fromAway, atHome] : [atHome, fromAway];

    if (closes === 'away') await access.away('stop');
    else {
      held.network = { refused: 'public' };
      await access.on();
    }
    await comes(closed(gone.socket), 'the socket of the closed way closes');
    assert.equal(await comes(gone.waits, 'the call of the closed way ends'), closes === 'away' ? 403 : 'cut');
    assert.deepEqual(gone.frames.texts(), closes === 'away' ? [{ ended: true }] : [], 'a page whose way was stopped does not come back');
    assert.ok(await isShut(closes === 'away' ? awayPort : port));
    assert.deepEqual([access.joinCode() !== undefined, access.joinCode('tailscale') !== undefined], closes === 'away' ? [true, false] : [false, true]);

    assert.deepEqual((await stays.call({ tool: 'voice_view' })).data.phoneMic, { isMine: true });
    stays.send(0x2, SAMPLES);
    await wait(() => heard.samples.length === 1, 'the samples of the other way reach the listener');
    pipe.play(Buffer.from('RIFF-a-line'));
    await wait(() => linesDown(stays).length === 1, 'a line plays on the phone of the other way');
    assert.equal(heard.leaves, 1, 'one mic was let go');
    assert.deepEqual(ended, [gone.id], 'the other call still waits');

    await access.off();
    assert.equal(await comes(stays.waits, 'off ends the call that waited'), 403);
    assert.deepEqual(stays.frames.texts(), [{ ended: true }]);
    assert.ok(await isShut(closes === 'away' ? port : awayPort), 'off closes both ways');
  }
});

// Holds incantation C91.
test('GRIM-830: on Windows no slow or failed read closes an open room, but for one after a sleep or a change of address, and any other refusal closes it at once', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const good = { address: ADDRESS, name: NAME };
  let network: Network = good;
  let reads = 0;
  const { access, held } = await serve({ rereadMs: 0, readNetwork: async () => (reads++, network) });
  const check = async () => {
    const before = reads;
    t.mock.timers.tick(RECHECK_MS);
    await wait(() => reads > before, 'the network is read');
    await new Promise(setImmediate);
  };
  const closes = async (why: string) => wait(() => access.listening() === undefined && access.status().why === why, `closed: ${why}`);
  const reopen = async () => {
    network = good;
    await check();
    await wait(() => access.listening() !== undefined, 'open again');
  };
  network = { refused: 'unread' };
  for (let i = 0; i < 10; i++) await check();
  assert.ok(access.listening(), 'still open');
  for (const refused of ['public', 'adapter'] as const) {
    network = { refused };
    await check();
    await closes(refused);
    await reopen();
  }
  held.now += 60 * 1000;
  network = { refused: 'unread' };
  await check();
  await closes('unread');
  await reopen();
  network = { refused: 'unread' };
  for (let i = 0; i < 3; i++) await check();
  assert.ok(access.listening(), 'a good read after the sleep makes up for it');
  held.interfaces = 'b';
  network = { refused: 'unread' };
  await check();
  await closes('unread');
  await reopen();
  // An address that went and came back counts too: the look between saw it.
  network = { refused: 'unread' };
  const before = reads;
  held.interfaces = 'c';
  t.mock.timers.tick(LOOK_MS);
  held.interfaces = 'b';
  await wait(() => reads > before, 'the network is read');
  await closes('unread');
});

/** Time that passes as usual, a look at a time, so that no gap in it reads as a sleep. */
const passing = (t: TestContext, held: { now: number }) => async (ms: number) => {
  for (let gone = 0; gone < ms; gone += LOOK_MS) {
    held.now += LOOK_MS;
    t.mock.timers.tick(LOOK_MS);
    await new Promise(setImmediate);
  }
};

// Holds incantation C91.
test('GRIM-830: between two reads of the network a check still closes the room when another host took the lock or the certificate ended', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let isMine = true;
  let reads = 0;
  const readNetwork = async () => (reads++, { address: ADDRESS, name: NAME });
  const locked = await serve({ readNetwork, lock: { take: async () => isMine, release: () => {}, holds: () => isMine, elsewhere: () => !isMine } });
  isMine = false;
  await passing(t, locked.held)(RECHECK_MS);
  await wait(() => locked.access.listening() === undefined, 'the other host has the room');
  assert.equal(reads, 1);
  reads = 0;
  const ended = await serve({ readNetwork, cert: { ...CERT, endsAt: Date.now() + 60 * 1000 } });
  assert.ok(ended.access.listening());
  await passing(t, ended.held)(2 * 60 * 1000);
  await wait(() => ended.access.status().why === 'expired', 'the certificate has ended');
  assert.equal(ended.access.listening(), undefined);
});

// Holds incantation C91.
test('GRIM-830: a slow read keeps no room open whose certificate has ended', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let network: Network = { address: ADDRESS, name: NAME };
  const { access, held } = await serve({ rereadMs: 0, readNetwork: async () => network, cert: { ...CERT, endsAt: Date.now() + 45 * 1000 } });
  network = { refused: 'unread' };
  await passing(t, held)(60 * 1000);
  await wait(() => access.listening() === undefined && access.status().why === 'expired', 'closed');
});

// Holds incantation C91.
test('GRIM-830: on Windows a read begun before a sleep does not vouch for the network after it', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const good = { address: ADDRESS, name: NAME };
  let answer = async (): Promise<Network> => good;
  const { access, held } = await serve({ rereadMs: 0, readNetwork: () => answer() });
  let goes: (() => void) | undefined;
  answer = () => new Promise(done => (goes = () => done(good)));
  t.mock.timers.tick(RECHECK_MS);
  await wait(() => goes !== undefined, 'a read is under way');
  held.now += 60 * 1000;
  t.mock.timers.tick(LOOK_MS);
  answer = async () => ({ refused: 'unread' });
  goes!();
  await new Promise(setImmediate);
  t.mock.timers.tick(RECHECK_MS);
  await wait(() => access.listening() === undefined && access.status().why === 'unread', 'closed');
});

// Holds incantation C91.
test('GRIM-830: on Windows an open room reads the network again after five minutes, and sooner after a sleep or a change of address', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let network: Network = { address: ADDRESS, name: NAME };
  let reads = 0;
  const { access, held } = await serve({ readNetwork: async () => (reads++, network) });
  const passes = passing(t, held);
  assert.equal(reads, 1, 'read as it opens');
  await passes(4.5 * 60 * 1000);
  assert.equal(reads, 1, 'and not at each check');
  held.now += 60 * 1000;
  t.mock.timers.tick(RECHECK_MS);
  await wait(() => reads === 2, 'read after a sleep');
  await access.on();
  assert.equal(reads, 3, 'read at each press of on');
  held.interfaces = 'b';
  t.mock.timers.tick(LOOK_MS);
  await wait(() => reads === 4, 'read after a change of address');
  network = { refused: 'unread' };
  await passes(6.5 * 60 * 1000);
  assert.ok(reads >= 6, 'a read that failed is tried again at the next check');
  assert.ok(access.listening(), 'and leaves the room open');
  network = { address: ADDRESS, name: NAME };
  await passes(RECHECK_MS);
  network = { refused: 'public' };
  await passes(5.5 * 60 * 1000);
  await wait(() => access.listening() === undefined && access.status().why === 'public', 'a network turned Public closes it by then');
});

// Holds incantation C92.
test('GRIM-575 claim 15: the service\'s log names each kind of drop with a count, and no address, name or word', async t => {
  // One line a reason a minute at most.
  t.mock.timers.enable({ apis: ['setInterval'] });
  const written: unknown[] = [];
  const log = openDropLog(line => written.push(line));
  log.count('refused: code');
  log.count('refused: code');
  log.count('connection');
  t.mock.timers.tick(59_999);
  assert.deepEqual(written, []);
  t.mock.timers.tick(1);
  t.mock.timers.tick(60_000);
  assert.deepEqual(written, ['phone refused: code, 2']);
  log.close();
  t.mock.timers.reset();

  const folder = join(work, `drops-${places++}`);
  mkdirSync(join(folder, '.grimoire', 'incantation', 'run'), { recursive: true });
  const place = { folder, address: process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-drops-${process.pid}-${places}` : join(folder, 's') };
  const port = await freePort();
  const config = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = work;
  const service = await startService({
    place, version: '0.0.1', settings: { ...DEFAULTS, phonePort: port }, home: folder,
    phone: {
      oneNetwork: false,
      readNetwork: async () => ({ address: ADDRESS, name: NAME }),
      interfaces: () => 'a',
      newCode: () => CODE,
      certificate: { load: async () => ({ tls: { cert: CERT.cert, key: CERT.key }, endsAt: CERT.endsAt, sha256: CERT.sha256 }), make: async () => true, erase: () => {} },
    },
  });
  const who = await connect(place, { folder: work, paneKey: 1 });
  t.after(() => {
    if (config === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = config;
  });
  const mod = await modOf(who, work);
  await mod({ on: {} });
  for (let i = 0; i < 2; i++) await ask(port, '/join', { body: JSON.stringify({ person: 'Maya', phone: 'Pixel', code: 'ZZZZ-ZZZZ' }) });
  const phone = await phoneWithSocket(port, 'Maya', 'Pixel');
  const { localPort } = phone.socket;
  phone.socket.destroy();
  await sideClosed(port, localPort!);
  await mod({ off: {} });
  service!.close();
  await service!.done;
  const lines = readFileSync(join(folder, 'service.log'), 'utf8').trim().split('\n').map(line => JSON.parse(line).what).filter(what => what?.startsWith('phone '));
  assert.deepEqual(lines.sort(), ['phone closed: socket, 1', 'phone refused: code, 2', 'phone room: off, 1']);
});

// --- who may ask, and what stays paired (the claims are those of the GRIM-575 spec) ---

// Holds incantation C93.
test('GRIM-575 claim 3: the service takes on, link, renew and erase only with the mod\'s proof, and off and disconnect without one', async t => {
  const folder = join(work, `proof-${places++}`);
  mkdirSync(join(folder, '.grimoire', 'incantation', 'run'), { recursive: true });
  const place = { folder, address: process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-proof-${process.pid}-${places}` : join(folder, 's') };
  const port = await freePort();
  const config = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = work;
  const service = await startService({
    place, version: '0.0.1', settings: { ...DEFAULTS, phonePort: port }, home: folder,
    phone: {
      oneNetwork: false,
      readNetwork: async () => ({ address: ADDRESS, name: NAME }),
      interfaces: () => 'a',
      newCode: () => CODE,
      certificate: { load: async () => ({ tls: { cert: CERT.cert, key: CERT.key }, endsAt: CERT.endsAt, sha256: CERT.sha256 }), make: async () => true, erase: () => {} },
    },
  });
  const who = await connect(place, { folder: work, paneKey: 1 });
  const member = await connect(place, { folder: work, member: 'f'.repeat(32) });
  t.after(async () => {
    await service!.close();
    if (config === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = config;
  });
  const mod = await modOf(who, work);
  const unproven = { refused: PANE_KEY_REFUSALS.phone, next: nextOf(PANE_KEY_REFUSALS.phone) };
  for (const phone of [{ on: {} }, { link: {} }, { renew: {} }, { erase: {} }, { on: {}, proof: { nonce: '0'.repeat(32), mac: '0'.repeat(64) } }]) {
    assert.deepEqual(await mod.send(phone), unproven, JSON.stringify(phone));
  }
  assert.ok(await isRefused(ask(port, '/')), 'nothing listens');
  // A proof holds for the act it signed, once.
  const proof = await mod.proofOf('on');
  assert.deepEqual(await mod.send({ erase: {}, proof }), unproven);
  assert.equal((await mod.send({ on: {}, proof })).isOn, true);
  assert.deepEqual(await mod.send({ on: {}, proof }), unproven);
  assert.equal((await mod.send({ link: {}, proof: await mod.proofOf('link') })).code, CODE);
  assert.ok(!JSON.stringify(await mod.send({ status: {} })).includes(CODE), 'no answer without a proof holds the code');
  await joined(port);
  const [{ id: joinedId }] = (await mod({ status: {} })).phones;
  assert.deepEqual((await mod.send({ disconnect: { id: joinedId } })).phones, []);
  assert.equal((await mod.send({ off: {} })).isOn, false);
  // A session that says it is a member is refused whatever it sends.
  assert.match(await member.call('status', { engine: { config: work, phone: { off: {} } } }), /^Refused: /);
});

// Holds incantation C94.
test('GRIM-575 claim 4, GRIM-724: every phone is still joined after off and on, until 90 days unused', async () => {
  for (const host of [{}, { keepsSwitch: false }]) {
    const { access, port, folder, held } = await serve(host);
    const phones = [await joined(port, 'Ali', 'Desk'), await joined(port, 'Maya', 'Pixel')];
    writeFileSync(join(folder, 'phones.json.bad'), 'x');
    await access.off();
    assert.ok(!existsSync(join(folder, 'phones.json.bad')));
    assert.deepEqual(access.status().phones.map(phone => phone.person), ['Ali', 'Maya']);
    await access.on();
    const view = (keys: Keys) => ask(port, '/call', { ...keys, body: JSON.stringify({ tool: 'voice_view' }) });
    for (const phone of phones) assert.equal((await view(phone)).status, 200);
    // A record that was not used for 90 days goes at off.
    held.now += UNUSED_MS + 1;
    await access.off();
    assert.deepEqual(access.status().phones, []);
  }
});

// Holds incantation C94.
test('GRIM-575 claim 5: the key\'s cookie lasts 90 days and is sent again with each ticket', async () => {
  const { port } = await serve();
  const phone = await joined(port);
  const set = `${COOKIE}=${phone.cookie}; Max-Age=${UNUSED_MS / 1000}; Secure; HttpOnly; SameSite=Strict; Path=/`;
  assert.deepEqual(phone.answer.headers['set-cookie'], [set]);
  assert.deepEqual((await ask(port, '/ticket', phone)).headers['set-cookie'], [set]);
});

// Holds incantation C98.
test('GRIM-575 claim 7: disconnect makes a new join code, so neither the phone\'s key nor the code from before lets it in', async () => {
  let made = 0;
  const codes = ['ABCD-EFGH', 'JKLM-NPQR'];
  const { access, port } = await serve({ newCode: () => codes[made++] });
  const phone = await joined(port);
  access.disconnect(access.status().phones[0].id);
  assert.equal(access.joinCode(), codes[1]);
  assert.equal((await ask(port, '/ticket', phone)).status, 401);
  const again = await ask(port, '/join', { body: JSON.stringify({ person: 'Maya', phone: 'Pixel', code: codes[0] }) });
  assert.deepEqual(again.json, { refused: PHONE_SAYS.code });
});

// Holds incantation C178.
test('GRIM-853: a removal whose list cannot be saved still ends the phone\'s connections and makes a new code, is listed as unsaved, and the next Remove saves it', async () => {
  const codes = ['ABCD-EFGH', 'JKLM-NPQR', 'STUV-WXYZ'];
  const { access, port, folder } = await serve({ newCode: () => codes.shift()! });
  const phone = await joined(port);
  const { socket } = await socketOf(port, phone);
  const { json: { ticket } } = await ask(port, '/ticket', phone);
  const [{ id }] = access.status().phones;
  // A folder that holds something stands where the list goes, so no save can take its place.
  const file = join(folder, 'phones.json');
  rmSync(file);
  mkdirSync(join(file, 'in-the-way'), { recursive: true });
  assert.equal(access.disconnect(id), true);
  await comes(closed(socket), 'its socket closes');
  assert.equal(access.joinCode(), 'JKLM-NPQR');
  assert.equal((await ask(port, '/ticket', phone)).status, 401, 'its key is refused');
  assert.equal((await upgrade(port, { ticket, cookie: phone.cookie })).status, 401, 'and a ticket from before');
  assert.deepEqual(access.status().phones.map(({ id, isUnsaved }) => ({ id, isUnsaved })), [{ id, isUnsaved: true }]);
  assert.equal(access.disconnect(id), true);
  assert.equal(access.status().phones.length, 1, 'still not saved');
  rmSync(file, { recursive: true });
  assert.equal(access.disconnect(id), true);
  assert.deepEqual(access.status().phones, []);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), []);
  assert.equal(access.disconnect(id), false, 'nothing is left to remove');
});

// Holds incantation C178.
test('GRIM-853: a phone whose removal is not saved stays removed when the list is read again, and any later save drops it', () => {
  const folder = folderNow();
  const store = openPhoneStore(folder);
  const { phone, key } = store.join('Maya', 'Pixel', ADDRESS, 1)!;
  const file = join(folder, 'phones.json');
  const saved = readFileSync(file);
  rmSync(file);
  mkdirSync(join(file, 'in-the-way'), { recursive: true });
  assert.throws(() => store.disconnect(phone.id));
  rmSync(file, { recursive: true });
  writeFileSync(file, saved);
  store.reload();
  assert.equal(store.find(key, 2), undefined);
  assert.deepEqual([store.list(), store.unsaved().map(({ id }) => id)], [[], [phone.id]]);
  store.join('Bo', 'Slate', ADDRESS, 2);
  assert.deepEqual([store.unsaved(), openPhoneStore(folder).list().map(({ person }) => person)], [[], ['Bo']]);
});

// Holds incantation C178.
test('GRIM-853: with the room off, a removal whose list cannot be read again still refuses the phone, saves nothing over that list, and is listed as unsaved', async () => {
  const { access, port, folder } = await serve();
  const phone = await joined(port);
  await access.off();
  const [{ id }] = access.status().phones;
  // The list doesn't read, and it can't be set aside.
  const [file, bad] = [join(folder, 'phones.json'), join(folder, 'phones.json.bad')];
  const saved = readFileSync(file);
  writeFileSync(file, '[{"person":');
  mkdirSync(join(bad, 'in-the-way'), { recursive: true });
  assert.equal(access.disconnect(id), true);
  assert.equal(readFileSync(file, 'utf8'), '[{"person":');
  assert.deepEqual(access.status().phones.map(({ id, isUnsaved }) => ({ id, isUnsaved })), [{ id, isUnsaved: true }]);
  rmSync(bad, { recursive: true });
  writeFileSync(file, saved);
  assert.equal(access.disconnect(id), true);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), []);
  await access.on();
  assert.equal((await ask(port, '/ticket', phone)).status, 401);
  assert.deepEqual(access.status().phones, []);
});

// Holds incantation C99.
test('GRIM-575 claim 8: no file or log holds the join code', async t => {
  const folder = join(work, `secrets-${places++}`);
  mkdirSync(join(folder, '.grimoire', 'incantation', 'run'), { recursive: true });
  const place = { folder, address: process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-secrets-${process.pid}-${places}` : join(folder, 's') };
  const port = await freePort();
  const config = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = work;
  const service = await startService({
    place, version: '0.0.1', settings: { ...DEFAULTS, phonePort: port }, home: folder,
    phone: {
      oneNetwork: false,
      readNetwork: async () => ({ address: ADDRESS, name: NAME }),
      interfaces: () => 'a',
      newCode: () => CODE,
      certificate: { load: async () => ({ tls: { cert: CERT.cert, key: CERT.key }, endsAt: CERT.endsAt, sha256: CERT.sha256 }), make: async () => true, erase: () => {} },
    },
  });
  const who = await connect(place, { folder: work, paneKey: 1 });
  t.after(async () => {
    await service!.close();
    if (config === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = config;
  });
  const mod = await modOf(who, work);
  await mod({ on: {} });
  await joined(port);
  assert.equal((await mod({ link: {} })).code, CODE);
  service!.close();
  await service!.done;
  const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter(one => one.isFile());
  assert.ok(files.some(one => one.name === 'service.log'));
  for (const name of files) {
    const text = readFileSync(join(name.parentPath, name.name), 'latin1');
    assert.ok(!text.includes(CODE), name.name);
  }
});

test('GRIM-575 claim 7: a host that holds no room writes over nothing the other host changed', async () => {
  const { access, port, folder } = await serve();
  await joined(port, 'Ali', 'Desk');
  const [{ id }] = access.status().phones;
  await access.off();
  const other = openPhoneAccess({
    ws: WS, folder, port: await freePort(), keepsSwitch: false,
    readNetwork: async () => ({ address: ADDRESS, name: NAME }),
    interfaces: () => 'a',
    certificate: { load: async () => ({ refused: 'none' }), make: async () => false, erase: () => {} },
    page: { html: '', policy: '' },
    answerPage: async () => ({}),
  });
  opened.push(other);
  assert.equal(access.disconnect(id), true);
  // The other host still has the phone in memory: a saved display name does not bring it back.
  assert.equal(other.setOwnerName('Sam'), undefined);
  assert.deepEqual([openPhoneStore(folder).list(), openPhoneStore(folder).owner()], [[], 'Sam']);
  await other.off();
  assert.deepEqual(openPhoneStore(folder).list(), []);
});

