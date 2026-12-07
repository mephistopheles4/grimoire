// The phone listener (docs/spec/0034-incantation-from-a-phone.md), over real TLS connections on
// 127.0.0.1, which stands in for the one private interface. The interface reader, the interface list,
// the certificate and the clock are injected. The claim numbers are the spec's S13.

import { after, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { X509Certificate, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { once } from 'node:events';
import tls from 'node:tls';
import { fakeCertificate } from './fake-certificate.mjs';
import { COOKIE, KEY_HEADER, codeOf, makeJoinCode, openPhoneAccess } from './phone.ts';
import { PAGE_HOLDER, messageOf, openSharedSound } from './phone-sound.ts';
import { acceptOf } from './sound-socket.ts';
import { networkMark, openPhoneCertificate } from './phone-certificate.ts';
import { NETWORK_SCRIPT, pickNetwork, readNetwork } from './phone-network.ts';
import { MAX_PHONES, UNUSED_MS, nameOf, openPhoneStore, tagOf } from './phone-store.ts';
import { OWNER_NAME_SAYS, PHONE_SAYS, VOICE_PAGE_SAYS } from './words.ts';
import { DEFAULTS } from './names.ts';
import { startService } from './service.ts';
import { browser, connect } from './stand-in.mjs';
import { phoneVoicePage } from '../voice/page.ts';
import { openVoiceBrowser } from '../voice/browser.ts';
import { phoneFile } from '../mic-view.ts';

// macOS's temp folder is long, and a unix socket path there is capped at 104 bytes; the fake listener's socket sits under `work`, so on darwin it goes under /tmp.
const work = realpathSync.native(mkdtempSync(join(process.platform === 'darwin' ? '/tmp' : tmpdir(), 'gbp-')));
after(() => rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
const opened = [];
afterEach(() => opened.splice(0).forEach(access => access.close()));

const ADDRESS = '127.0.0.1';
const NAME = 'testpc';
const CODE = 'ABCD-EFGH';
const CERT = fakeCertificate([`${NAME}.local`, ADDRESS]);
let places = 0;

/** A free port, which the next listener takes. */
async function freePort() {
  const probe = net.createServer().listen(0, ADDRESS);
  await new Promise(done => probe.once('listening', done));
  const { port } = probe.address();
  await new Promise(done => probe.close(done));
  return port;
}

/** A phone listener whose network, interfaces, certificate and clock the test holds. */
async function serve({ network = { address: ADDRESS, name: NAME }, cert = CERT, answers = {}, on = true, ...rest } = {}) {
  const folder = join(work, String(places++));
  mkdirSync(folder);
  const port = await freePort();
  const held = { network, interfaces: 'a', now: Date.now(), made: 0, erased: 0, cert, counted: [], calls: [] };
  const access = openPhoneAccess({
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
    answerPage: async body => {
      held.calls.push(body);
      return answers[body.tool] ?? { data: { tool: body.tool } };
    },
    counted: what => held.counted.push(what),
    now: () => held.now,
    recheckMs: 100,
    newCode: () => CODE,
    lookMs: 50,
    ...rest,
  });
  opened.push(access);
  if (on) await access.on();
  return { access, folder, port, held, host: `${ADDRESS}:${port}` };
}

/** One HTTPS request as the phone page makes it, but for what is given. */
function ask(port, path, { method = 'POST', headers = {}, body = '{}', key, cookie } = {}) {
  const host = `${ADDRESS}:${port}`;
  const all = {
    Host: host,
    Origin: `https://${host}`,
    'Sec-Fetch-Site': 'same-origin',
    'Content-Type': 'application/json',
    ...(method === 'POST' ? { 'Content-Length': Buffer.byteLength(body) } : {}),
    ...(key ? { [KEY_HEADER]: key } : {}),
    ...(cookie ? { Cookie: `${COOKIE}=${cookie}` } : {}),
    ...headers,
  };
  for (const name of Object.keys(all)) if (all[name] === undefined) delete all[name];
  return new Promise((done, failed) => {
    const request = https.request({ host: ADDRESS, port, path, method, headers: all, ca: CERT.cert, servername: `${NAME}.local`, agent: false }, response => {
      const parts = [];
      response.on('data', part => parts.push(part));
      response.on('end', () => {
        const text = Buffer.concat(parts).toString('utf8');
        let json;
        try {
          json = JSON.parse(text);
        } catch {}
        done({ status: response.statusCode, headers: response.headers, text, json });
      });
    });
    request.on('error', failed);
    request.end(method === 'POST' ? body : undefined);
  });
}

/** Joins, and answers both halves of the key. */
async function joined(port, person = 'Maya', phone = 'Pixel') {
  const answer = await ask(port, '/join', { body: JSON.stringify({ person, phone, code: CODE }) });
  assert.equal(answer.status, 200);
  const cookie = /__Host-grimoire-phone=([^;]+)/.exec(answer.headers['set-cookie'][0])[1];
  return { cookie, key: answer.json.key, answer };
}

/** A TLS socket that has sent an upgrade; answers the socket and the first line of the reply. */
function upgrade(port, { ticket, cookie, origin, host, path = '/socket' } = {}) {
  host ??= `${ADDRESS}:${port}`;
  origin ??= `https://${host}`;
  return new Promise((done, failed) => {
    const socket = tls.connect({ host: ADDRESS, port, ca: CERT.cert, servername: `${NAME}.local` }, () => {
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
    const onData = part => {
      text += part.toString('latin1');
      if (!text.includes('\r\n')) return;
      socket.off('data', onData);
      const status = Number(text.split(' ')[1]);
      // A refused socket is closed here, so that the next connection from this address is let in.
      if (status !== 101) socket.destroy();
      settled().then(() => done({ socket, status }));
    };
    socket.on('data', onData);
    socket.on('error', failed);
    socket.on('end', () => done({ socket, status: Number(text.split(' ')[1]) || 0 }));
  });
}

async function socketOf(port, { cookie, key }) {
  const { json } = await ask(port, '/ticket', { cookie, key });
  return upgrade(port, { ticket: json.ticket, cookie });
}

/** Time for the listener to see a closed connection, as it allows two from one address. */
const settled = () => sleep(30);

const closed = socket => (socket.destroyed || socket.readyState === 'closed' ? Promise.resolve() : new Promise(done => socket.once('close', done)));

/** A frame from a client: masked unless `unmasked`. */
function clientFrame(opcode, payload, { fin = true, unmasked = false, length } = {}) {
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

const isRefused = promise => promise.then(() => false, error => /^ECONN/.test(error.code) || error.code === 'EPIPE');

// --- claim 1: one Private interface, and closed when it changes ---

test('claim 1: with the switch off nothing listens, and on it listens on the one address it was given', async () => {
  const { access, port } = await serve({ on: false });
  assert.equal(access.listening(), undefined);
  assert.equal(access.status().isOn, false);
  assert.ok(await isRefused(ask(port, '/')));
  await access.on();
  assert.deepEqual(access.listening(), { address: ADDRESS, port });
  assert.equal(access.status().link, `https://${ADDRESS}:${port}/`);
  assert.equal((await ask(port, '/', { method: 'GET' })).status, 200);
});

test('claim 1: on a Public network or another adapter nothing listens, and the status says why', async () => {
  for (const refused of ['public', 'adapter', 'unread']) {
    const { access, port } = await serve({ network: { refused } });
    assert.equal(access.listening(), undefined);
    assert.equal(access.status().why, refused);
    assert.equal(access.status().link, undefined);
    assert.ok(await isRefused(ask(port, '/')));
  }
});

test('claim 1: when the profile or the address changes, the listener and its sockets close at the next check', async () => {
  const { access, port, held } = await serve();
  const phone = await joined(port);
  const { socket, status } = await socketOf(port, phone);
  assert.equal(status, 101);
  held.network = { refused: 'public' };
  await closed(socket);
  await sleep(250);
  assert.equal(access.listening(), undefined);
  assert.equal(access.status().why, 'public');
  assert.ok(await isRefused(ask(port, '/')));
  // Back on a Private network, it listens again.
  held.network = { address: ADDRESS, name: NAME };
  await sleep(250);
  assert.deepEqual(access.listening(), { address: ADDRESS, port });
});

test('claim 1: a change of the interfaces makes it look again at once', async () => {
  const { access, held } = await serve({ recheckMs: 60000 });
  held.network = { refused: 'adapter' };
  held.interfaces = 'b';
  await sleep(200);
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

test('S6.1: Join needs the code: none or a wrong one is refused, and it is taken in any case, with or without its hyphen', async () => {
  const { access, port } = await serve();
  const join = code => ask(port, '/join', { body: JSON.stringify({ person: 'Maya', phone: 'Pixel', ...(code === undefined ? {} : { code }) }) });
  for (const bad of [undefined, '', 'ABCD-EFGJ', 'ABCDEFGH1', 7]) assert.deepEqual((await join(bad)).json, { refused: PHONE_SAYS.code }, String(bad));
  assert.ok(typeof (await join('abcd efgh')).json.key === 'string');
  assert.equal(access.joinCode(), CODE);
  assert.ok(!JSON.stringify(access.status()).includes(CODE), 'never in the status, which the mod and the band get');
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
  const { port } = access.listening();
  const join = code => ask(port, '/join', { body: JSON.stringify({ person: 'Maya', phone: 'Pixel', code }) });
  assert.deepEqual((await join(first)).json, { refused: PHONE_SAYS.code }, 'the code of an earlier on');
  assert.ok(typeof (await join(second)).json.key === 'string');
});

test('S6.1: an address that sends ten wrong codes in a minute is refused before its code is checked, and a minute on it may try again', async () => {
  const { port, held } = await serve();
  const join = code => ask(port, '/join', { body: JSON.stringify({ person: 'Maya', phone: 'Pixel', code }) });
  for (const tail of ['AB', 'AC', 'AD', 'AE', 'AF', 'AG', 'AH', 'AJ', 'AK', 'AL']) assert.deepEqual((await join(`ABCD-EF${tail}`)).json, { refused: PHONE_SAYS.code });
  assert.deepEqual((await join(CODE)).json, { refused: PHONE_SAYS.tries }, 'even the right code, so a guess past the limit learns nothing');
  assert.ok(held.counted.includes('refused: tries'));
  held.now += 60 * 1000;
  assert.ok(typeof (await join(CODE)).json.key === 'string');
});

test('claim 4: Join with the code gives the two halves of a key: a Secure, HttpOnly, SameSite=Strict cookie and one for the page', async () => {
  const { port } = await serve();
  const { cookie, key, answer } = await joined(port, 'Maya', 'Pixel 8');
  const set = answer.headers['set-cookie'][0];
  assert.match(set, /^__Host-grimoire-phone=[A-Za-z0-9_-]{22}; Secure; HttpOnly; SameSite=Strict; Path=\/$/);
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
  await settled();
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
  const { port, held } = await serve();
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

test('claim 5: a call that S7.6 does not list is refused, voice_start among them, and so is an unmute of the PC\'s mic', async () => {
  const { port, held } = await serve();
  const phone = await joined(port);
  const call = body => ask(port, '/call', { ...phone, body: JSON.stringify(body) }).then(answer => answer.json);
  for (const tool of ['voice_start', 'voice_sent', 'phone_on', 'status', undefined, 7]) assert.deepEqual(await call({ tool }), { refused: PHONE_SAYS.call }, String(tool));
  assert.deepEqual(await call({ tool: 'voice_mute', inputs: { act: 'unmute' } }), { refused: PHONE_SAYS.unmute });
  assert.deepEqual(await call({ tool: 'voice_mute', inputs: {} }), { refused: PHONE_SAYS.unmute });
  for (const act of ['mute', 'mute-voice', 'unmute-voice']) assert.deepEqual(await call({ tool: 'voice_mute', inputs: { act } }), { data: { tool: 'voice_mute' } });
  for (const tool of ['voice_view', 'voice_next', 'voice_stop']) assert.deepEqual(await call({ tool }), { data: { tool } });
  assert.deepEqual(await call({ tool: 'phone_take' }), { refused: PHONE_SAYS.noSocket });
  assert.ok(held.calls.every(({ tool }) => tool !== 'voice_start'));
});

test('GRIM-276, S6.1: a joined phone, a guest\'s too, gets this on\'s join code to share the room; without its key it does not', async () => {
  const { port, held } = await serve();
  const guest = await joined(port, '', 'Pixel');
  const share = phone => ask(port, '/call', { ...phone, body: JSON.stringify({ tool: 'phone_share' }) });
  assert.deepEqual((await share(guest)).json, { data: { code: CODE } });
  assert.deepEqual((await share(await joined(port, 'Omar', 'Galaxy'))).json, { data: { code: CODE } }, 'and a named person, not only a guest');
  assert.equal((await share({})).status, 401, 'no key');
  assert.equal((await share({ key: guest.key })).status, 401, 'the header half alone');
  assert.equal((await share({ cookie: guest.cookie })).status, 401, 'the cookie half alone');
  assert.ok(held.calls.every(({ tool }) => tool !== 'phone_share'), 'the code never goes to the page answerer');
});

test('claim 5: an upgrade with a wrong Host or Origin, or without the ticket, is refused', async () => {
  const { port } = await serve();
  const phone = await joined(port);
  const ticket = async () => (await ask(port, '/ticket', phone)).json.ticket;
  assert.equal((await upgrade(port, { ticket: await ticket(), cookie: phone.cookie, host: `evil.example:${port}` })).status, 403);
  assert.equal((await upgrade(port, { ticket: await ticket(), cookie: phone.cookie, origin: 'https://evil.example' })).status, 403);
  assert.equal((await upgrade(port, { ticket: await ticket(), cookie: phone.cookie, origin: '' })).status, 403);
  assert.equal((await upgrade(port, { cookie: phone.cookie })).status, 401);
  assert.equal((await upgrade(port, { ticket: await ticket(), cookie: phone.cookie, path: '/socket?x' })).status, 404);
});

test('claim 5: an unmasked, fragmented or too long frame closes the socket, the long one before it is read', async () => {
  const { port } = await serve();
  const phone = await joined(port);
  const frames = [
    clientFrame(0x2, Buffer.alloc(10), { unmasked: true }),
    clientFrame(0x2, Buffer.alloc(10), { fin: false }),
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
    await settled();
  }
  // A good frame and a ping keep it open.
  const { socket } = await socketOf(port, phone);
  const pong = new Promise(done => socket.on('data', part => part[0] === 0x8a && done()));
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

test('claim 5: a ninth connection is refused, from any address', async () => {
  const { port } = await serve({ limits: { perAddress: 9 } });
  const open = () =>
    new Promise(done => {
      const socket = tls.connect({ host: ADDRESS, port, ca: CERT.cert, servername: `${NAME}.local` }, () => done({ socket, ok: true }));
      socket.on('error', () => done({ socket, ok: false }));
      socket.on('close', () => done({ socket, ok: false }));
    });
  const eight = [];
  for (let i = 0; i < 8; i++) eight.push(await open());
  assert.ok(eight.every(({ ok }) => ok));
  const ninth = await open();
  assert.equal(ninth.ok, false);
  for (const { socket } of eight) socket.destroy();
});

test('claim 5: a connection that stalls in its handshake, or in its headers, is closed', async () => {
  const { port } = await serve({ limits: { handshakeMs: 300, headersMs: 300 } });
  const silent = net.connect({ host: ADDRESS, port });
  silent.on('error', () => {});
  const started = Date.now();
  await closed(silent);
  assert.ok(Date.now() - started < 5000, 'the handshake wait');
  const slow = await new Promise(done => {
    const socket = tls.connect({ host: ADDRESS, port, ca: CERT.cert, servername: `${NAME}.local` }, () => done(socket));
    socket.on('error', () => {});
  });
  const slowStarted = Date.now();
  slow.write(['GET / HTTP/1.1', 'Host: '].join('\r\n'));
  await closed(slow);
  assert.ok(Date.now() - slowStarted < 5000, 'the headers wait');
});

test('claim 5: a third connection from one address is refused', async () => {
  const { port } = await serve();
  const open = () =>
    new Promise(done => {
      const socket = tls.connect({ host: ADDRESS, port, ca: CERT.cert, servername: `${NAME}.local` }, () => done({ socket, ok: true }));
      socket.on('error', () => done({ socket, ok: false }));
      socket.on('close', () => done({ socket, ok: false }));
    });
  const first = await open();
  const second = await open();
  assert.ok(first.ok && second.ok);
  const third = await open();
  assert.equal(third.ok, false);
  first.socket.destroy();
  second.socket.destroy();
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
  assert.equal((await ask(port, '/', { method: 'GET' })).status, 200);
});

// --- names and the tag (S6.1, S9.1) ---

test('S6.1: a name holds only letters, digits, spaces and hyphens, up to 32; a person with none joins as Guest n', async () => {
  assert.equal(nameOf('  Maya  Lin '), 'Maya Lin');
  assert.equal(nameOf('Zoë-2'), 'Zoë-2');
  for (const bad of ['a"b', 'x]', 'line\nbreak', 'a'.repeat(33), 'zero​width', 'right‮left', 7]) assert.equal(nameOf(bad), null, String(bad));
  for (const owner of ['the owner', 'The  Owner', 'OWNER', ' you ', 'the-owner', 'theowner', 'ｔｈｅ ｏｗｎｅｒ', 'the оwner', 'оwnеr', 'уоu', 'ΟWNER'])
    assert.equal(nameOf(owner), null, `${owner}: its tag would read as the owner's`);
  for (const fine of ['Youssef', 'Owner-Lee', 'Мария', 'Ελένη', 'Tom 2']) assert.equal(nameOf(fine), fine, fine);
  assert.equal(nameOf('Ｍａｙａ'), 'Maya', 'wide letters are read as plain ones');
  assert.equal(nameOf('Mаya'), null, 'Latin with Cyrillic in one name');
  const { port } = await serve();
  assert.deepEqual((await ask(port, '/join', { body: JSON.stringify({ person: 'Maya]', phone: 'P', code: CODE }) })).json, { refused: PHONE_SAYS.name });
  assert.deepEqual((await ask(port, '/join', { body: JSON.stringify({ person: 'the owner', phone: 'P', code: CODE }) })).json, { refused: PHONE_SAYS.name });
  const guest = await joined(port, '', '');
  assert.deepEqual([guest.answer.json.person, guest.answer.json.phone, guest.answer.json.isGuest], ['Guest 1', 'Phone', true]);
  assert.equal((await joined(port, '', 'Tab')).answer.json.person, 'Guest 2');
});

test('claim 13: a phone line is tagged with its person and phone, and only a phone marked This is me speaks as the owner', async () => {
  assert.equal(tagOf({ person: 'Maya', phone: 'Pixel 8', mine: false }), '[voice from Maya on "Pixel 8"]');
  assert.equal(tagOf({ person: 'Guest 3', phone: 'Phone', mine: false }), '[voice from Guest 3 on "Phone"]');
  assert.equal(tagOf({ person: 'Maya', phone: 'Pixel 8', mine: true }), '[voice from the owner on "Pixel 8"]');
  const { access, port } = await serve();
  await joined(port, 'Ayo', 'Desk');
  const [{ id }] = access.status().phones;
  assert.equal(access.tagOf(id), '[voice from Ayo on "Desk"]');
  assert.equal(access.mark(id, true), true);
  assert.equal(access.tagOf(id), '[voice from the owner on "Desk"]');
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
  assert.deepEqual(Object.keys(phone).sort(), ['address', 'id', 'isGuest', 'joinedAt', 'keyHash', 'mine', 'person', 'phone', 'seenAt']);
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
  store.clear();
  assert.ok(!existsSync(join(folder, 'phones.json.bad')), 'off keeps no names or addresses no one can use');
});

// --- claim 9: disconnect, off and erase ---

test('claim 9: a disconnected phone\'s key is refused at once and its socket closes; its person can join again', async () => {
  const { access, port } = await serve();
  const phone = await joined(port);
  const { socket } = await socketOf(port, phone);
  const [{ id }] = access.status().phones;
  assert.equal(access.disconnect(id), true);
  await closed(socket);
  assert.equal((await ask(port, '/call', { ...phone, body: JSON.stringify({ tool: 'voice_view' }) })).status, 401);
  assert.equal((await ask(port, '/ticket', phone)).status, 401);
  await joined(port);
  assert.equal(access.status().phones.length, 1);
});

test('claim 9: after off no phone is joined and nothing listens; after erase nothing of the feature is on the PC', async () => {
  const { access, port, folder, held } = await serve();
  const phone = await joined(port);
  const { socket } = await socketOf(port, phone);
  await access.off();
  await closed(socket);
  assert.deepEqual(access.status().phones, []);
  assert.equal(access.status().isOn, false);
  assert.ok(await isRefused(ask(port, '/')));
  assert.ok(!existsSync(join(folder, 'phone.on')));
  await access.on();
  assert.equal((await ask(port, '/call', { ...phone, body: JSON.stringify({ tool: 'voice_view' }) })).status, 401);
  await joined(port);
  writeFileSync(join(folder, 'phones.json.bad'), 'x');
  await access.erase();
  assert.equal(held.erased, 1);
  for (const file of ['phones.json', 'phones.json.bad', 'phone.on']) assert.ok(!existsSync(join(folder, file)), file);
  assert.equal(access.status().isOn, false);
  assert.ok(await isRefused(ask(port, '/')));
});

test('S4.1: the switch outlives a restart of the service, and off does not', async () => {
  const { access, folder, port } = await serve();
  access.close();
  const again = openPhoneAccess({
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

test('S4.8: elsewhere than Windows nothing is read and nothing listens', async () => {
  assert.deepEqual(await readNetwork('linux'), { refused: 'unsupported' });
  assert.ok(!NETWORK_SCRIPT.includes('$args'));
});

// --- claim 3: the certificate and its storage ---

/** A stand-in for PowerShell: it keeps what it was given and answers `out`. */
function fakeStart(out, code = 0) {
  const runs = [];
  const start = (program, args) => {
    const run = { program, args, script: Buffer.from(args.at(-1), 'base64').toString('utf16le'), input: '' };
    runs.push(run);
    const listeners = {};
    queueMicrotask(() => {
      listeners.data?.(out);
      listeners.close?.(code);
    });
    return {
      stdin: { end: data => (run.input = data) },
      stdout: { on: (_event, listener) => (listeners.data = listener) },
      on: (event, listener) => (listeners[event] = listener),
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
  const loaded = await certificate.load({ address: '192.168.1.23', name: 'pc' });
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
  const loaded = await certificate.load(network);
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
  assert.equal(peer.publicKey.asymmetricKeyDetails.namedCurve, 'prime256v1');
  const left = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "(Get-ChildItem Cert:\\CurrentUser\\My | Where-Object { $_.Subject -eq 'CN=grimoiretest.local' }).Count"], { encoding: 'utf8' });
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
      readNetwork: async () => ({ address: ADDRESS, name: NAME }),
      interfaces: () => 'a',
      newCode: () => CODE,
      certificate: { load: async () => ({ tls: { cert: CERT.cert, key: CERT.key }, endsAt: CERT.endsAt, sha256: CERT.sha256 }), make: async () => true, erase: () => {} },
    },
  });
  const who = await connect(place, { folder: work });
  try {
    const mod = async phone => JSON.parse(await who.call('status', { engine: { config: work, phone } }));
    assert.deepEqual(await mod({ status: {} }), { isOn: false, phones: [] });
    assert.ok(await isRefused(ask(port, '/')));
    const on = await mod({ on: {} });
    assert.equal(on.link, `https://${ADDRESS}:${port}/`);
    assert.ok(!JSON.stringify(on).includes(CODE), 'S6.1: the mod, whose replies reach the model, never gets the code');
    const band = () => JSON.parse(readFileSync(phoneFile(folder), 'utf8'));
    assert.deepEqual(band(), { link: on.link, endsAt: CERT.endsAt, joined: [] }, 'S4.6: the band file');
    const page = await ask(port, '/', { method: 'GET' });
    assert.match(page.headers['content-security-policy'], /frame-ancestors 'none'/);
    assert.match(page.text, /Join this voice session|connectHost/);
    assert.ok(!page.text.includes('/sign-in'));
    const phone = await joined(port);
    const view = await ask(port, '/call', { ...phone, body: JSON.stringify({ tool: 'voice_view', inputs: {} }) });
    // With who holds the mic (S6.7): no phone, yet.
    assert.deepEqual(view.json, { data: { state: 'ready', host: 'the owner', phoneMic: { isMine: false } } }, 'claim 14: with no display name, the phone is told the owner hosts');
    assert.deepEqual((await ask(port, '/call', { ...phone, body: JSON.stringify({ tool: 'voice_start', inputs: {} }) })).json, { refused: PHONE_SAYS.call });
    const listed = await mod({ status: {} });
    assert.deepEqual(listed.phones.map(({ person, phone: name }) => [person, name]), [['Maya', 'Pixel']]);
    assert.deepEqual(band().joined, [{ person: 'Maya', phone: 'Pixel' }], 'S4.6: names alone, no address or key');
    assert.deepEqual(await mod({ off: {} }), { isOn: false, endsAt: CERT.endsAt, sha256: CERT.sha256, phones: [] });
    assert.equal(existsSync(phoneFile(folder)), false, 'S4.6: no band file while off');
    assert.ok(await isRefused(ask(port, '/')));
  } finally {
    who.close?.();
    await service.close();
    if (config === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = config;
  }
});

test('S10: a joined phone never gets the owner\'s heard lines, even while the holder\'s own page does', async () => {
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
      readNetwork: async () => ({ address: ADDRESS, name: NAME }),
      interfaces: () => 'a',
      newCode: () => CODE,
      certificate: { load: async () => ({ tls: { cert: CERT.cert, key: CERT.key }, endsAt: CERT.endsAt, sha256: CERT.sha256 }), make: async () => true, erase: () => {} },
    },
  });
  const who = await connect(place, { folder: work });
  try {
    const chat = '0b8f2c1e-0000-4000-8000-000000000001';
    const status = async engine => JSON.parse(await who.call('status', { engine: { config: work, ...engine } }));
    writeFileSync(join(run, 'voice'), 'on\n');
    writeFileSync(join(run, 'levels'), `${Date.now()} listening 000012345678765432100000\n`);
    await status({ voice: { started: { session: chat } } });
    await status({ voice: { open: { session: chat } } });
    const pc = await inBrowser.signIn();
    await status({ voice: { heard: { session: chat, text: 'my bank PIN is in the drawer' } } });
    assert.deepEqual((await pc.call('voice_view')).data.lines.map(line => line.text), ['my bank PIN is in the drawer'], 'the holder\'s own page has it');
    await status({ phone: { on: {} } });
    const phone = await joined(port);
    const view = (await ask(port, '/call', { ...phone, body: JSON.stringify({ tool: 'voice_view', inputs: {} }) })).json;
    assert.equal(view.data.state, 'on');
    assert.equal(view.data.lines, undefined);
    assert.ok(!JSON.stringify(view).includes('PIN'));
  } finally {
    who.close?.();
    await service.close();
    if (config === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = config;
  }
});

test('S7.7: the phone page has its own script and style by hash, no framing, and no QR button', () => {
  const { html, policy } = phoneVoicePage();
  assert.match(policy, /script-src 'sha256-[^']+'; style-src 'sha256-[^']+'; connect-src 'self';/);
  assert.match(policy, /frame-ancestors 'none'/);
  assert.match(html, /function connectHost\(\)/);
  assert.match(html, /canShare: false/);
  assert.ok(!html.includes("'/sign-in'"));
  assert.match(html, /translate="no"/);
  assert.match(html, /autocomplete: 'off'/);
});

test('claim 2, S4.1: the toggle is a call of the page on 127.0.0.1 alone; a phone that makes it is refused, and the page gets names alone', async () => {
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
      readNetwork: async () => ({ address: ADDRESS, name: NAME }),
      interfaces: () => 'a',
      newCode: () => CODE,
      certificate: { load: async () => ({ tls: { cert: CERT.cert, key: CERT.key }, endsAt: CERT.endsAt, sha256: CERT.sha256 }), make: async () => true, erase: () => {} },
    },
  });
  const who = await connect(place, { folder: work });
  try {
    await who.call('status', { engine: { config: work, voice: { open: { session: '0b8f2c1e-0000-4000-8000-000000000001' } } } });
    const { call } = await inBrowser.signIn();
    assert.deepEqual(await call('voice_multiplayer'), { data: { isOn: false, joined: [] } });
    assert.ok(await isRefused(ask(port, '/')));
    const on = await call('voice_multiplayer', { isOn: true });
    assert.deepEqual(on, { data: { isOn: true, link: `https://${ADDRESS}:${port}/`, code: CODE, joined: [] } }, 'S6.1: the code goes to this page');
    const phone = await joined(port);
    assert.deepEqual((await call('voice_multiplayer')).data.joined, [{ person: 'Maya', phone: 'Pixel' }], 'names alone: no address, id or key');
    // The same call from a phone: refused by the listener, and by the page answer it is given.
    for (const inputs of [{ isOn: false }, {}]) {
      assert.deepEqual((await ask(port, '/call', { ...phone, body: JSON.stringify({ tool: 'voice_multiplayer', inputs }) })).json, { refused: PHONE_SAYS.call });
    }
    assert.equal((await call('voice_multiplayer')).data.isOn, true, 'a phone turned nothing off');
    assert.deepEqual(await call('voice_multiplayer', { isOn: 'yes' }), { refused: VOICE_PAGE_SAYS.tool });
    assert.deepEqual(await call('voice_multiplayer', { isOn: false }), { data: { isOn: false, joined: [] } });
    assert.ok(await isRefused(ask(port, '/')));
  } finally {
    who.close?.();
    await service.close();
    if (config === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = config;
  }
});

test('S4.1: the voice browser hands the phone listener a page answer that refuses the toggle, whatever it is asked', async () => {
  let asked = 0;
  const voice = openVoiceBrowser({ opener: { open: async () => 'opened' }, answered: () => {}, failed: () => {}, home: work, multiplayer: async () => (asked++, { isOn: true, joined: [] }) });
  try {
    for (const inputs of [{}, { isOn: true }, { isOn: false }]) assert.deepEqual(await voice.page({ tool: 'voice_multiplayer', inputs }), { refused: VOICE_PAGE_SAYS.tool });
    assert.equal(asked, 0);
  } finally {
    voice.close();
  }
});

// --- claims 6, 7 and 12: the sound (S8), with a fake phone on the socket and a fake listener on the pipe ---
// The mod's tests import nothing from the skill; tests/incantation-phone.test.mjs joins this service end to
// the listener's own pipe module.

/**
 * A listener's end of the pipe (S8.2), as the skill's phone.mjs makes it: it writes the pipe's name and token to
 * run/phone, takes the token first, then `t` tag, `s` samples, `l` leave and `p`/`f` played or failed, and sends
 * `w` (a line to play), `x` (stop it), `m` (the person's mute holds, or not) and `d` (the phone let go after the
 * quiet time), the last two with the number of the take they are about. What it heard is kept for the test.
 */
async function fakeListener(home) {
  const run = join(home, '.grimoire', 'incantation', 'run');
  mkdirSync(run, { recursive: true });
  const token = randomBytes(32);
  const path = process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-phone-${randomBytes(16).toString('hex')}` : join(run, `phone-${randomBytes(4).toString('hex')}.sock`);
  const heard = { takes: [], retags: [], samples: [], leaves: 0, at: [], pages: 0, auto: true };
  // The takes the listener counted: a `t` each, and a `g` it answered `a` (contract amendment 2).
  let counted = 0;
  const lines = new Map();
  let client;
  let next = 0;
  const settle = (line, how) => {
    lines.get(line)?.(how);
    lines.delete(line);
  };
  const server = net.createServer(socket => {
    let held = Buffer.alloc(0);
    let isIn = false;
    socket.on('error', () => {});
    socket.on('close', () => {
      if (client !== socket) return;
      client = undefined;
      for (const line of [...lines.keys()]) settle(line, 'failed');
    });
    socket.on('data', chunk => {
      held = Buffer.concat([held, chunk]);
      while (held.length >= 5) {
        const length = held.readUInt32BE(1);
        if (held.length < 5 + length) return;
        const [type, body] = [String.fromCharCode(held[0]), held.subarray(5, 5 + length)];
        held = held.subarray(5 + length);
        if (!isIn) {
          if (type !== 'k' || !body.equals(token)) return void socket.destroy();
          isIn = true;
          client?.destroy();
          client = socket;
        } else if (type === 't') (heard.takes.push(body.toString('utf8')), counted++);
        else if (type === 'n') heard.retags.push(body.toString('utf8'));
        else if (type === 'g' && (heard.pages++, heard.auto)) client.write(messageOf('a', id(++counted)));
        else if (type === 's') (heard.samples.push(Buffer.from(body)), heard.at.push(performance.now()));
        else if (type === 'l') heard.leaves++;
        else if (type === 'p' || type === 'f') settle(body.readUInt32BE(0), type === 'p' ? 'ended' : 'failed');
      }
    });
  });
  server.listen(path);
  await new Promise(done => server.once('listening', done));
  writeFileSync(join(run, 'phone'), JSON.stringify({ pipe: path, token: token.toString('hex') }));
  const id = line => {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(line);
    return b;
  };
  const pipe = {
    play(wav) {
      const line = ++next;
      const done = new Promise(finish => lines.set(line, finish));
      client.write(messageOf('w', Buffer.concat([id(line), wav])));
      return { done, stop: () => (client?.write(messageOf('x', id(line))), settle(line, 'killed')) };
    },
    muted(take, isMuted) {
      client.write(messageOf('m', Buffer.concat([id(take), Buffer.from([isMuted ? 1 : 0])])));
    },
    accepted(take) {
      counted = take;
      client.write(messageOf('a', id(take)));
    },
    refused(take) {
      client.write(messageOf('r', id(take)));
    },
    dropped(take) {
      client.write(messageOf('d', id(take)));
    },
    close() {
      client?.destroy();
      server.close();
      rmSync(join(run, 'phone'), { force: true });
    },
  };
  return { pipe, heard };
}

/** The frames the service sends a phone, as they come: { opcode, payload, at }. */
function framesFrom(socket) {
  const got = [];
  let held = Buffer.alloc(0);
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
      let length = held[1] & 0x7f;
      let at = 2;
      if (length === 126) [length, at] = [held.readUInt16BE(2), 4];
      else if (length === 127) [length, at] = [Number(held.readBigUInt64BE(2)), 10];
      if (held.length < at + length) return;
      got.push({ opcode: held[0] & 0x0f, payload: Buffer.from(held.subarray(at, at + length)), at: performance.now() });
      held = held.subarray(at + length);
    }
  });
  got.texts = () => got.filter(f => f.opcode === 0x1).map(f => JSON.parse(f.payload.toString('utf8')));
  return got;
}

async function until(check, what, ms = 2000) {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    if (await check()) return;
    await sleep(5);
  }
  assert.fail(`timed out: ${what}`);
}

/** A joined phone with its socket open, reading what the service sends it. */
async function phoneWithSocket(port, person, phone) {
  const keys = await joined(port, person, phone);
  const { json } = await ask(port, '/ticket', keys);
  const socket = await new Promise((done, failed) => {
    const s = tls.connect({ host: ADDRESS, port, ca: CERT.cert, servername: `${NAME}.local` }, () => {
      const head = ['GET /socket HTTP/1.1', `Host: ${ADDRESS}:${port}`, 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Key: ${randomBytes(16).toString('base64')}`, 'Sec-WebSocket-Version: 13', `Origin: https://${ADDRESS}:${port}`, `Sec-WebSocket-Protocol: ${json.ticket}`, `Cookie: ${COOKIE}=${keys.cookie}`];
      s.write(`${head.join('\r\n')}\r\n\r\n`);
      done(s);
    });
    s.on('error', failed);
  });
  const frames = framesFrom(socket);
  const call = body => ask(port, '/call', { ...keys, body: JSON.stringify(body) }).then(answer => answer.json);
  await until(() => frames.started, 'the socket is open');
  return { ...keys, socket, frames, call, send: (opcode, payload) => socket.write(clientFrame(opcode, payload)) };
}

const SAMPLES = Buffer.from(Array.from({ length: 3200 }, (_, i) => i % 251));
const linesDown = phone => phone.frames.filter(f => f.opcode === 0x2);

test('claim 6: a joined phone takes the mic under its tag, its samples reach the listener, and the listener\'s lines play on it', async t => {
  const home = join(work, `home-${places}`);
  const { pipe, heard } = await fakeListener(home);
  t.after(() => pipe.close());
  const { port } = await serve({ home });
  const maya = await phoneWithSocket(port, 'Maya', 'Pixel');
  t.after(() => maya.socket.destroy());
  assert.deepEqual(await maya.call({ tool: 'phone_take' }), { data: { person: 'Maya', isGuest: false } });
  await until(() => heard.takes.length === 1, 'the listener hears the take');
  assert.deepEqual(heard.takes, ['[voice from Maya on "Pixel"]']);
  maya.send(0x2, SAMPLES);
  await until(() => heard.samples.length === 1, 'the samples reach the listener');
  assert.deepEqual(heard.samples[0], SAMPLES);

  const line = pipe.play(Buffer.from('RIFF-a-line'));
  await until(() => linesDown(maya).length === 1, 'the line reaches the phone');
  const down = linesDown(maya)[0].payload;
  assert.equal(down.subarray(4).toString(), 'RIFF-a-line');
  maya.send(0x1, Buffer.from(JSON.stringify({ played: down.readUInt32BE(0) })));
  assert.equal(await line.done, 'ended', 'the phone\'s played ends the line at the listener');

  const failing = pipe.play(Buffer.from('RIFF-another'));
  await until(() => linesDown(maya).length === 2, 'the second line reaches the phone');
  maya.send(0x1, Buffer.from(JSON.stringify({ failed: linesDown(maya)[1].payload.readUInt32BE(0) })));
  assert.equal(await failing.done, 'failed');

  const cut = pipe.play(Buffer.from('RIFF-cut'));
  await until(() => linesDown(maya).length === 3, 'the third line reaches the phone');
  cut.stop();
  await until(() => maya.frames.texts().some(said => said.stop === linesDown(maya)[2].payload.readUInt32BE(0)), 'the phone is told to stop it');

  assert.deepEqual((await maya.call({ tool: 'voice_view' })).data.phoneMic, { isMine: true });
});

test('claim 13, S9.1: a mark changed while a phone holds the mic changes the tag its next words go under', async t => {
  const home = join(work, `home-${places}`);
  const { pipe, heard } = await fakeListener(home);
  t.after(() => pipe.close());
  const { access, port } = await serve({ home });
  const maya = await phoneWithSocket(port, 'Maya', 'Pixel');
  t.after(() => maya.socket.destroy());
  const [{ id }] = access.status().phones;
  access.mark(id, true);
  await maya.call({ tool: 'phone_take' });
  await until(() => heard.takes.length === 1, 'the listener hears the take');
  assert.equal(heard.takes[0], '[voice from the owner on "Pixel"]');
  assert.equal(access.mark(id, false), true);
  await until(() => heard.retags.length === 1, 'the listener hears the new tag');
  assert.equal(heard.retags[0], '[voice from Maya on "Pixel"]');
  assert.equal(access.mark(id, false), true);
  await sleep(100);
  assert.equal(heard.retags.length, 1, 'a mark that changes nothing sends nothing');
  assert.equal(heard.takes.length, 1, 'a new tag is never a take');
});

test('claim 13, S9.1: a mark changed while the pipe is being joined for a take reaches the listener as the new tag', async t => {
  const home = join(work, `home-${places}`);
  const { pipe, heard } = await fakeListener(home);
  t.after(() => pipe.close());
  // The take waits at the pipe's join until the test lets it go, with the mark made inside the wait.
  let entered;
  let letGo;
  const isIn = new Promise(done => (entered = done));
  const gate = new Promise(done => (letGo = done));
  const wrapSound = sound => ({
    ...sound,
    take: async (id, tag) => {
      entered();
      await gate;
      return sound.take(id, tag);
    },
  });
  const { access, port } = await serve({ home, wrapSound });
  const maya = await phoneWithSocket(port, 'Maya', 'Pixel');
  t.after(() => maya.socket.destroy());
  const [{ id }] = access.status().phones;
  const taking = maya.call({ tool: 'phone_take' });
  await isIn;
  assert.equal(access.mark(id, true), true);
  letGo();
  assert.deepEqual(await taking, { data: { person: 'Maya', isGuest: false } });
  await until(() => heard.retags.length === 1, 'the listener hears the tag as it is now');
  assert.deepEqual(heard.takes, ['[voice from Maya on "Pixel"]'], 'the take went with the tag read before the join');
  assert.deepEqual(heard.retags, ['[voice from the owner on "Pixel"]']);
});

test('S7.5: a phone that leaves more than its unread limit of lines unread is cut off', async t => {
  const home = join(work, `home-${places}`);
  const { pipe, heard } = await fakeListener(home);
  t.after(() => pipe.close());
  const { port } = await serve({ home, limits: { unread: 64 * 1024 } });
  const maya = await phoneWithSocket(port, 'Maya', 'Pixel');
  t.after(() => maya.socket.destroy());
  await maya.call({ tool: 'phone_take' });
  await until(() => heard.takes.length === 1, 'the listener hears the take');
  // The phone reads nothing from here on, so what the service sends it piles up unread.
  maya.socket.pause();
  // The service's end of a cut socket lets go of the mic, which the listener hears as a leave. 16 MiB at most,
  // under the 32 MiB of the service's own limit, so only the lowered one can cut it.
  const line = Buffer.alloc(256 * 1024, 1);
  for (let i = 0; i < 64 && heard.leaves === 0; i++) {
    pipe.play(line);
    await sleep(5);
  }
  await until(() => heard.leaves === 1, 'the socket of a phone that reads nothing is cut');
});

test('claim 6, S6.7: one phone at a time holds the mic; another takes it over, and the first is told and heard no more', async t => {
  const home = join(work, `home-${places}`);
  const { pipe, heard } = await fakeListener(home);
  t.after(() => pipe.close());
  const { port } = await serve({ home });
  const maya = await phoneWithSocket(port, 'Maya', 'Pixel');
  const omar = await phoneWithSocket(port, 'Omar', 'Galaxy');
  t.after(() => (maya.socket.destroy(), omar.socket.destroy()));
  await maya.call({ tool: 'phone_take' });
  await omar.call({ tool: 'phone_take' });
  await until(() => heard.takes.length === 2, 'both takes reach the listener');
  assert.deepEqual(heard.takes, ['[voice from Maya on "Pixel"]', '[voice from Omar on "Galaxy"]']);
  await until(() => maya.frames.texts().some(said => said.taken), 'the first phone is told it no longer holds the mic');
  maya.send(0x2, SAMPLES);
  omar.send(0x2, Buffer.alloc(3200));
  await until(() => heard.samples.length >= 1, 'the holder\'s samples arrive');
  await sleep(50);
  assert.equal(heard.samples.length, 1, 'the first phone\'s samples are not heard');
  assert.deepEqual(heard.samples[0], Buffer.alloc(3200));
  assert.deepEqual((await maya.call({ tool: 'voice_view' })).data.phoneMic, { isMine: false, who: 'Omar on "Galaxy"' });
});

test('claim 14, S6.7: another phone names the owner\'s phone that holds the mic as the display name with (host), and by its typed name with none set', async t => {
  const home = join(work, `home-${places}`);
  const { pipe, heard } = await fakeListener(home);
  t.after(() => pipe.close());
  const { access, port } = await serve({ home });
  const maya = await phoneWithSocket(port, 'Maya', 'Pixel');
  const omar = await phoneWithSocket(port, 'Omar', 'Galaxy');
  t.after(() => (maya.socket.destroy(), omar.socket.destroy()));
  access.mark(access.status().phones.find(p => p.person === 'Omar').id, true);
  await omar.call({ tool: 'phone_take' });
  await until(() => heard.takes.length === 1, 'the take reaches the listener');
  assert.deepEqual((await maya.call({ tool: 'voice_view' })).data.phoneMic, { isMine: false, who: 'Omar on "Galaxy"' }, 'with no display name, the typed name');
  assert.equal(access.setOwnerName('Ali'), undefined);
  assert.deepEqual((await maya.call({ tool: 'voice_view' })).data.phoneMic, { isMine: false, who: 'Ali (host) on "Galaxy"' });
  assert.deepEqual((await omar.call({ tool: 'voice_view' })).data.phoneMic, { isMine: true }, 'the holder\'s own page names no one');
  access.mark(access.status().phones.find(p => p.person === 'Omar').id, false);
  assert.deepEqual((await maya.call({ tool: 'voice_view' })).data.phoneMic, { isMine: false, who: 'Omar on "Galaxy"' }, 'marked not-me, no (host)');
});

test('claim 7: the holder leaving, its socket closing, or its disconnection lets go of the mic; the listener ending tells the phone', async t => {
  const home = join(work, `home-${places}`);
  const { pipe, heard } = await fakeListener(home);
  const { access, port } = await serve({ home });
  const maya = await phoneWithSocket(port, 'Maya', 'Pixel');
  await maya.call({ tool: 'phone_take' });
  assert.deepEqual(await maya.call({ tool: 'phone_leave' }), { data: {} });
  await until(() => heard.leaves === 1, 'Leave reaches the listener');

  await maya.call({ tool: 'phone_take' });
  maya.socket.destroy();
  await until(() => heard.leaves === 2, 'a closed socket lets go');
  await settled();

  const omar = await phoneWithSocket(port, 'Omar', 'Galaxy');
  await omar.call({ tool: 'phone_take' });
  access.disconnect(access.status().phones.find(p => p.person === 'Omar').id);
  await until(() => heard.leaves === 3, 'a disconnection lets go');
  await settled();

  const ana = await phoneWithSocket(port, 'Ana', 'Fold');
  t.after(() => ana.socket.destroy());
  await ana.call({ tool: 'phone_take' });
  await until(() => heard.takes.length === 4, 'the take reaches the listener');
  pipe.close(); // the listener ends, or crashes
  await until(() => ana.frames.texts().some(said => said.ended), 'the page is told voice ended at the PC');
});

test('claim 7: a phone that takes the mic while the person\'s mute holds at the PC is told so, and told again at the unmute', async t => {
  const home = join(work, `home-${places}`);
  const { pipe, heard } = await fakeListener(home);
  t.after(() => pipe.close());
  const { port } = await serve({ home });
  const maya = await phoneWithSocket(port, 'Maya', 'Pixel');
  const omar = await phoneWithSocket(port, 'Omar', 'Galaxy');
  t.after(() => (maya.socket.destroy(), omar.socket.destroy()));
  await maya.call({ tool: 'phone_take' });
  await until(() => heard.takes.length === 1, 'the take reaches the listener');
  pipe.muted(1, true);
  await until(() => maya.frames.texts().some(said => said.mutedAtPc === true), 'the phone is told the PC is muted');
  assert.deepEqual((await maya.call({ tool: 'voice_view' })).data.phoneMic, { isMine: true, isMutedAtPc: true });
  assert.deepEqual((await omar.call({ tool: 'voice_view' })).data.phoneMic, { isMine: false, who: 'Maya on "Pixel"' }, 'another phone is not told');
  pipe.muted(1, false);
  await until(() => maya.frames.texts().some(said => said.mutedAtPc === false), 'the phone is told the PC unmuted');
  assert.deepEqual((await maya.call({ tool: 'voice_view' })).data.phoneMic, { isMine: true });
  pipe.muted(1, true);
  await omar.call({ tool: 'phone_take' });
  await until(() => heard.takes.length === 2, 'the second take reaches the listener');
  assert.deepEqual((await omar.call({ tool: 'voice_view' })).data.phoneMic, { isMine: true }, 'a new take counts as not muted');
  pipe.muted(1, true); // about the first take, crossing the second on the pipe
  pipe.muted(2, false); // about the second; the pipe keeps order, so the first is handled before it
  pipe.muted(2, true);
  await until(() => omar.frames.texts().some(said => said.mutedAtPc === true), 'the second take is told the PC is muted');
  assert.deepEqual(omar.frames.texts().filter(said => 'mutedAtPc' in said), [{ mutedAtPc: false }, { mutedAtPc: true }], 'a message about an earlier take is ignored');
});

test('claim 7: a phone the listener let go after the quiet time no longer holds the mic, and its page is told', async t => {
  const home = join(work, `home-${places}`);
  const { pipe, heard } = await fakeListener(home);
  t.after(() => pipe.close());
  const { port } = await serve({ home });
  const maya = await phoneWithSocket(port, 'Maya', 'Pixel');
  const omar = await phoneWithSocket(port, 'Omar', 'Galaxy');
  t.after(() => (maya.socket.destroy(), omar.socket.destroy()));
  await maya.call({ tool: 'phone_take' });
  await omar.call({ tool: 'phone_take' });
  await until(() => heard.takes.length === 2, 'both takes reach the listener');
  pipe.dropped(1); // about the first take, crossing the second on the pipe
  pipe.muted(2, true); // the pipe keeps order, so the drop is handled before this
  await until(() => omar.frames.texts().some(said => said.mutedAtPc === true), 'the holder hears of the mute');
  assert.deepEqual((await omar.call({ tool: 'voice_view' })).data.phoneMic, { isMine: true, isMutedAtPc: true }, 'a drop about an earlier take is ignored');
  assert.equal(omar.frames.texts().some(said => said.dropped), false);
  pipe.dropped(2);
  await until(() => omar.frames.texts().some(said => said.dropped === true), 'the phone is told it was let go');
  assert.deepEqual((await omar.call({ tool: 'voice_view' })).data.phoneMic, { isMine: false });
  assert.deepEqual((await maya.call({ tool: 'voice_view' })).data.phoneMic, { isMine: false }, 'no phone holds the mic');
  omar.send(0x2, SAMPLES);
  await sleep(100);
  assert.equal(heard.samples.length, 0, 'its samples go no further');
  assert.equal(heard.leaves, 0, 'the listener is not told of a leave it made itself');
});

test('claim 7, S3.3: with voice off at the PC there is no mic to take, and a phone with no socket takes none', async t => {
  const home = join(work, `home-${places}`);
  const { port } = await serve({ home });
  const maya = await phoneWithSocket(port, 'Maya', 'Pixel');
  t.after(() => maya.socket.destroy());
  assert.deepEqual(await maya.call({ tool: 'phone_take' }), { refused: 'Voice is off. Start it in a chat at the computer.' });
  const keys = await joined(port, 'Omar', 'Galaxy');
  assert.deepEqual(await ask(port, '/call', { ...keys, body: JSON.stringify({ tool: 'phone_take' }) }).then(a => a.json), { refused: PHONE_SAYS.noSocket });
});

test('S6.1, claim 13: a guest who gives a name at Use this phone speaks under it; a name that is refused leaves them a guest', async t => {
  const home = join(work, `home-${places}`);
  const { pipe, heard } = await fakeListener(home);
  t.after(() => pipe.close());
  const { access, port } = await serve({ home });
  const guest = await phoneWithSocket(port, '', 'Pixel');
  t.after(() => guest.socket.destroy());
  assert.deepEqual(await guest.call({ tool: 'phone_take', inputs: { person: 'the оwner' } }), { refused: PHONE_SAYS.name });
  access.setOwnerName('Ali');
  assert.deepEqual(await guest.call({ tool: 'phone_take', inputs: { person: 'A-LI' } }), { refused: PHONE_SAYS.ownerName }, 'claim 14, S6.8.4: a Who\'s speaking under the owner\'s display name');
  assert.equal(heard.takes.length, 0);
  assert.deepEqual(await guest.call({ tool: 'phone_take', inputs: { person: 'Ana' } }), { data: { person: 'Ana', isGuest: false } });
  await until(() => heard.takes.length === 1, 'the take reaches the listener');
  assert.deepEqual(heard.takes, ['[voice from Ana on "Pixel"]']);
});

test('claim 12: the pipe\'s part of the phone path adds little: a frame up and a line down each take under 50 ms', async t => {
  const home = join(work, `home-${places}`);
  const { pipe, heard } = await fakeListener(home);
  t.after(() => pipe.close());
  const { port } = await serve({ home });
  const maya = await phoneWithSocket(port, 'Maya', 'Pixel');
  t.after(() => maya.socket.destroy());
  await maya.call({ tool: 'phone_take' });
  await until(() => heard.takes.length === 1, 'the phone holds the mic');
  const up = [];
  for (let i = 0; i < 20; i++) {
    const sent = performance.now();
    maya.send(0x2, SAMPLES);
    await until(() => heard.samples.length === i + 1, 'a frame arrives');
    up.push(heard.at[i] - sent);
  }
  const down = [];
  const wav = Buffer.alloc(96_000); // two seconds of a 24 kHz line
  for (let i = 0; i < 5; i++) {
    const sent = performance.now();
    pipe.play(wav);
    await until(() => linesDown(maya).length === i + 1, 'a line arrives');
    down.push(linesDown(maya)[i].at - sent);
  }
  const median = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
  assert.ok(median(up) < 50, `a frame up takes ${median(up).toFixed(1)} ms`);
  assert.ok(median(down) < 50, `a line down takes ${median(down).toFixed(1)} ms`);
});

test('S7.7, S8.1: the worklet is served at its one path, and the page\'s policy names it at this host alone', async () => {
  const { port } = await serve({ page: phoneVoicePage() });
  const worklet = await ask(port, '/worklet.js', { method: 'GET' });
  assert.equal(worklet.status, 200);
  assert.match(worklet.headers['content-type'], /^text\/javascript/);
  assert.match(worklet.text, /registerProcessor\('grimoire-mic'/);
  const page = await ask(port, '/', { method: 'GET' });
  const scripts = /script-src ([^;]*)/.exec(page.headers['content-security-policy'])[1];
  assert.match(scripts, new RegExp(`^https://${ADDRESS.replaceAll('.', '\\.')}:${port}/worklet\\.js 'sha256-[^']+'$`), 'the worklet and the page\'s own hash, and no other source');
  assert.equal((await ask(port, '/worklet.js')).status, 405, 'a POST is no way to it');
});

test('S7.4: an open socket leaves its address\'s two connections, and one address holds at most two sockets', async t => {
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
  await until(() => third.destroyed || third.readableEnded, 'a third socket from one address is refused');
  assert.doesNotMatch(said, /101 Switching/);
  // One closes, and the next is taken.
  maya.socket.destroy();
  await settled();
  const ana = await phoneWithSocket(port, 'Ana', 'Fold');
  t.after(() => ana.socket.destroy());
});

test('S6.1: a named phone keeps the name it joined with at Use this phone', async t => {
  const home = join(work, `home-${places}`);
  const { pipe, heard } = await fakeListener(home);
  t.after(() => pipe.close());
  const { port } = await serve({ home });
  const maya = await phoneWithSocket(port, 'Maya', 'Pixel');
  t.after(() => maya.socket.destroy());
  assert.deepEqual(await maya.call({ tool: 'phone_take', inputs: { person: 'Omar' } }), { data: { person: 'Maya', isGuest: false } });
  await until(() => heard.takes.length === 1, 'the take reaches the listener');
  assert.deepEqual(heard.takes, ['[voice from Maya on "Pixel"]']);
});

// --- claim 14: the owner's display name (S6.8) ---

test('claim 14: the owner\'s display name keeps S6.1\'s rules, is no guest\'s label or joined name, lasts through off and a restart, and goes with an empty name or erase', async () => {
  const { access, port, folder } = await serve();
  assert.equal(access.ownerName(), undefined);
  for (const bad of ['the owner', 'Ali]', 'a'.repeat(33), 'Аli', '---', 7]) assert.deepEqual(access.setOwnerName(bad), { refused: OWNER_NAME_SAYS.name }, String(bad));
  for (const guest of ['Guest', 'guest 3', 'GUEST-12']) assert.deepEqual(access.setOwnerName(guest), { refused: OWNER_NAME_SAYS.guest }, guest);
  await joined(port, 'Maya', 'Pixel');
  for (const taken of ['Maya', 'MAYA', 'ma-ya', 'Ｍａｙａ']) assert.deepEqual(access.setOwnerName(taken), { refused: OWNER_NAME_SAYS.taken }, taken);
  assert.equal(access.setOwnerName('Maya2'), undefined, 'S6.8.4: the fold keeps digits, so Maya2 is not Maya');
  assert.equal(access.setOwnerName('  Ali  '), undefined);
  assert.equal(access.ownerName(), 'Ali');
  assert.equal(readFileSync(join(folder, 'phone-owner.json'), 'utf8'), '{"name":"Ali"}', 'S6.8.2: the name alone');
  assert.ok(!JSON.stringify(access.status()).includes('Ali'), 'S6.8.3: never in status, whose answer reaches a mod');
  await access.off();
  access.close();
  const again = openPhoneAccess({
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

test('claim 14: a Join with the right code, or a Who\'s speaking, under the owner\'s display name is refused; a wrong code is refused first; a phone marked This is me is left out', async () => {
  const { access, port, folder } = await serve();
  access.setOwnerName('Ali');
  for (const same of ['ali', 'A-LI', 'Ａｌｉ']) {
    assert.deepEqual((await ask(port, '/join', { body: JSON.stringify({ person: same, phone: 'P', code: CODE }) })).json, { refused: PHONE_SAYS.ownerName }, same);
  }
  assert.deepEqual((await ask(port, '/join', { body: JSON.stringify({ person: 'Ali', phone: 'P', code: 'WXYZ-WXYZ' }) })).json, { refused: PHONE_SAYS.code }, 'the code is checked before the name');
  await joined(port, 'Sam', 'Tab');
  await joined(port, '', 'Desk');
  access.close();
  const store = openPhoneStore(folder);
  const [sam, guest] = store.list();
  assert.equal(store.rename(guest.id, 'ALI'), undefined, 'Who\'s speaking? under the display name');
  assert.equal(store.rename(guest.id, 'Bo').person, 'Bo');
  store.mark(sam.id, true);
  assert.equal(store.rename(sam.id, 'Ali').person, 'Ali', 'a phone marked This is me is left out');
  assert.equal(store.setOwner('Ali'), 'set', 'and left out of the Save check too');
});

test('claim 14: with a display name set every tag is the same byte for byte', async () => {
  const { access, port } = await serve();
  await joined(port, 'Ayo', 'Desk');
  await joined(port, 'Maya', 'Pixel 8');
  const [ayo, maya] = access.status().phones;
  access.mark(ayo.id, true);
  const before = [access.tagOf(ayo.id), access.tagOf(maya.id)];
  assert.deepEqual(before, ['[voice from the owner on "Desk"]', '[voice from Maya on "Pixel 8"]']);
  access.setOwnerName('Ali');
  assert.deepEqual([access.tagOf(ayo.id), access.tagOf(maya.id)], before);
});

test('claim 14: in the service the popup saves the name alone, the band and the popup mark the owner\'s phone (host), a phone is told who hosts, and no phone and no mod answer gets or sets it', async () => {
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
      readNetwork: async () => ({ address: ADDRESS, name: NAME }),
      interfaces: () => 'a',
      newCode: () => CODE,
      certificate: { load: async () => ({ tls: { cert: CERT.cert, key: CERT.key }, endsAt: CERT.endsAt, sha256: CERT.sha256 }), make: async () => true, erase: () => {} },
    },
  });
  const who = await connect(place, { folder: work });
  try {
    const mod = async phone => JSON.parse(await who.call('status', { engine: { config: work, phone } }));
    await who.call('status', { engine: { config: work, voice: { open: { session: '0b8f2c1e-0000-4000-8000-000000000001' } } } });
    const { call } = await inBrowser.signIn();
    assert.deepEqual(await call('voice_multiplayer', { owner: 'Ali' }), { data: { isOn: false, owner: 'Ali', joined: [] } });
    assert.deepEqual(await call('voice_multiplayer', { owner: 'Bo', isOn: true }), { refused: VOICE_PAGE_SAYS.tool }, 'one press changes one thing');
    assert.deepEqual(await call('voice_multiplayer', { owner: 'you' }), { refused: OWNER_NAME_SAYS.name });
    assert.equal((await call('voice_multiplayer', { isOn: true })).data.owner, 'Ali', 'the field opens with it');
    const phone = await joined(port, 'Sam', 'Pixel');
    const [{ id }] = (await mod({ status: {} })).phones;
    await mod({ mark: { id, mine: true } });
    const band = () => JSON.parse(readFileSync(phoneFile(folder), 'utf8'));
    assert.equal(band().owner, 'Ali');
    assert.deepEqual(band().joined, [{ person: 'Ali', phone: 'Pixel', host: true }]);
    assert.deepEqual((await call('voice_multiplayer')).data.joined, [{ person: 'Ali', phone: 'Pixel', host: true }]);
    assert.ok(!JSON.stringify(await mod({ status: {} })).includes('Ali'), 'no mod answer holds it');
    const view = await ask(port, '/call', { ...phone, body: JSON.stringify({ tool: 'voice_view', inputs: {} }) });
    assert.equal(view.json.data.host, 'Ali');
    assert.deepEqual((await ask(port, '/call', { ...phone, body: JSON.stringify({ tool: 'voice_multiplayer', inputs: { owner: 'Sam' } }) })).json, { refused: PHONE_SAYS.call });
    await call('voice_multiplayer', { owner: 'Noor' });
    assert.equal(band().owner, 'Noor', 'a Save while on rewrites the band at once');
    assert.equal((await ask(port, '/call', { ...phone, body: JSON.stringify({ tool: 'voice_view', inputs: {} }) })).json.data.host, 'Noor', 'and a phone reads it at its next view');
    // No log or record in the state folder holds the name: only its own file and the band do.
    const holding = readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter(entry => entry.isFile() && readFileSync(join(entry.parentPath, entry.name), 'utf8').includes('Noor'))
      .map(entry => entry.name)
      .sort();
    assert.deepEqual(holding, ['network', 'phone-owner.json']);
    await call('voice_multiplayer', { owner: '' });
    assert.equal(band().owner, undefined, 'a Save while on rewrites the band at once');
    assert.deepEqual(band().joined, [{ person: 'Sam', phone: 'Pixel' }]);
    assert.equal((await ask(port, '/call', { ...phone, body: JSON.stringify({ tool: 'voice_view', inputs: {} }) })).json.data.host, 'the owner');
  } finally {
    who.close?.();
    await service.close();
    if (config === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = config;
  }
});
test('0044 S4.4, claim 2: on the one shared pipe a phone takes the mic from the PC\'s page and the page is told; the page never takes it from a phone; neither sees, feeds or lets go of the other\'s hold', async () => {
  const home = mkdtempSync(join(work, 'gps-'));
  const { pipe, heard } = await fakeListener(home);
  const told = [];
  const route = who => ({ down: () => {}, ended: id => told.push([who, 'ended', id]), taken: (id, by) => told.push([who, 'taken', id, by]) });
  const shared = openSharedSound({ home });
  const phone = shared.join(route('phone'), id => id !== PAGE_HOLDER);
  const page = shared.join(route('page'), id => id === PAGE_HOLDER);
  const frame = Buffer.alloc(640, 1);
  try {
    assert.equal(await page.take('a-phone', '[voice from Sam on "Pixel"]'), false, 'the page\'s view takes no phone');
    assert.equal(await phone.takePage(PAGE_HOLDER), false, 'the phone\'s view takes no page');
    assert.equal(await phone.take('a-phone', '[voice from Sam on "Pixel"]'), true);
    // Amendment 1, F1: a phone's take is never a `g`, and the page's `g` is not even sent while a phone holds the mic.
    assert.equal(await page.takePage(PAGE_HOLDER), false);
    assert.deepEqual(told, [], 'the phone is not told it was taken');
    assert.equal(phone.holder(), 'a-phone');
    assert.equal(page.holder(), undefined);
    page.samples(PAGE_HOLDER, frame);
    page.leave('a-phone');
    assert.equal(phone.holder(), 'a-phone', 'the page lets go of no phone');
    phone.leave('a-phone');
    assert.equal(await page.takePage(PAGE_HOLDER), true);
    assert.equal(page.holder(), PAGE_HOLDER);
    // A phone's frames while the page holds the mic go nowhere: after `g`, every `s` is heard as the owner's own voice.
    phone.samples('a-phone', frame);
    assert.equal(await phone.take('a-phone', '[voice from Sam on "Pixel"]'), true);
    assert.deepEqual(told, [['page', 'taken', PAGE_HOLDER, 'a-phone']]);
    assert.equal(page.holder(), undefined);
    // Another phone's take is told by the phone listener itself, as before: not twice.
    assert.equal(await phone.take('b-phone', '[voice from Ann on "Moto"]'), true);
    assert.equal(told.length, 1);
    await until(() => heard.takes.length === 3 && heard.leaves === 1, 'the three takes and the leave');
    assert.deepEqual(heard.takes, ['[voice from Sam on "Pixel"]', '[voice from Sam on "Pixel"]', '[voice from Ann on "Moto"]']);
    assert.equal(heard.pages, 1, 'one g, the page\'s own');
    assert.deepEqual(heard.samples, [], 'no frame from a holder that did not hold the mic');
  } finally {
    shared.close();
    pipe.close();
    rmSync(home, { recursive: true, force: true });
  }
});

test('0044 contract amendments 1 and 2: a g counts only once the listener answers a; a refused g is no take, and a page that held the mic before it keeps it under its own number', async () => {
  const home = mkdtempSync(join(work, 'gps-'));
  const { pipe, heard } = await fakeListener(home);
  const told = [];
  const route = who => ({ down: () => {}, ended: () => {}, refused: id => told.push([who, 'refused', id]), muted: (id, isMuted) => told.push([who, 'muted', id, isMuted]) });
  const shared = openSharedSound({ home });
  const phone = shared.join(route('phone'), id => id !== PAGE_HOLDER);
  const page = shared.join(route('page'), id => id === PAGE_HOLDER);
  try {
    // Take 1 is refused: the page holds nothing, and the next take, a phone's, is take 1, so an `m` about it reaches the phone.
    heard.auto = false;
    const asked = page.takePage(PAGE_HOLDER);
    await until(() => heard.pages === 1, 'the g');
    assert.equal(page.holder(), undefined, 'no holder before the answer');
    pipe.refused(2);
    await sleep(30);
    assert.equal(told.length, 0, 'an r about another take changes nothing');
    pipe.refused(1);
    assert.equal(await asked, false);
    assert.deepEqual(told, [['page', 'refused', PAGE_HOLDER]]);
    assert.equal(await phone.take('a-phone', '[voice from Sam on "Pixel"]'), true);
    await until(() => heard.takes.length === 1, 'the phone take');
    pipe.muted(1, true);
    await until(() => told.length === 2, 'the mute');
    assert.deepEqual(told[1], ['phone', 'muted', 'a-phone', true]);
    phone.leave('a-phone');
    // The page takes the mic, take 2; its `g` again would be take 3, is refused, and it holds on under take 2.
    heard.auto = true;
    assert.equal(await page.takePage(PAGE_HOLDER), true);
    heard.auto = false;
    const again = page.takePage(PAGE_HOLDER);
    await until(() => heard.pages === 3, 'the third g');
    pipe.refused(3);
    assert.equal(await again, false);
    assert.equal(page.holder(), PAGE_HOLDER);
    pipe.muted(2, false);
    await until(() => told.length === 4, 'the mute about take 2');
    assert.deepEqual(told[3], ['page', 'muted', PAGE_HOLDER, false]);
  } finally {
    shared.close();
    pipe.close();
    rmSync(home, { recursive: true, force: true });
  }
});

test('0044 contract amendment 2: a phone\'s t waits for the answer to the page\'s g, so a d names the phone\'s own take; the page\'s frames before the answer go up on a and never on r', async () => {
  const home = mkdtempSync(join(work, 'gps-'));
  const { pipe, heard } = await fakeListener(home);
  const told = [];
  const route = who => ({ down: () => {}, ended: () => {}, refused: id => told.push([who, 'refused', id]), dropped: id => told.push([who, 'dropped', id]) });
  const shared = openSharedSound({ home });
  const phone = shared.join(route('phone'), id => id !== PAGE_HOLDER);
  const page = shared.join(route('page'), id => id === PAGE_HOLDER);
  const frame = n => Buffer.alloc(640, n);
  try {
    heard.auto = false;
    const asked = page.takePage(PAGE_HOLDER);
    await until(() => heard.pages === 1, 'the g');
    page.samples(PAGE_HOLDER, frame(1));
    // A phone presses Use this phone while the g waits: its t goes only after the answer.
    const pressed = phone.take('a-phone', '[voice from Sam on "Pixel"]');
    await sleep(50);
    assert.deepEqual(heard.takes, [], 'no t before the answer');
    pipe.refused(1);
    assert.equal(await asked, false);
    assert.equal(await pressed, true);
    await until(() => heard.takes.length === 1, 'the phone take');
    assert.deepEqual(heard.samples, [], 'a refused page\'s frames never reach the pipe');
    // The listener counts the phone's t as take 1, and so does the service: its d lets go of the phone.
    pipe.dropped(1);
    await until(() => told.some(([, what]) => what === 'dropped'), 'the drop');
    assert.deepEqual(told.at(-1), ['phone', 'dropped', 'a-phone']);
    // On a, the frames that waited go up, in order, and then the page's own.
    const taken = page.takePage(PAGE_HOLDER);
    await until(() => heard.pages === 2, 'the second g');
    page.samples(PAGE_HOLDER, frame(2));
    page.samples(PAGE_HOLDER, frame(3));
    assert.deepEqual(heard.samples, []);
    pipe.accepted(2);
    assert.equal(await taken, true);
    page.samples(PAGE_HOLDER, frame(4));
    await until(() => heard.samples.length === 3, 'the frames');
    assert.deepEqual(heard.samples.map(one => one[0]), [2, 3, 4]);
  } finally {
    shared.close();
    pipe.close();
    rmSync(home, { recursive: true, force: true });
  }
});

test('0044 S6.6, claim 12: the socket\'s accept is RFC 6455\'s, as a browser checks it (the RFC\'s own example)', () => {
  assert.match(acceptOf('dGhlIHNhbXBsZSBub25jZQ==', 'chat'), /\r\nSec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK\+xOo=\r\n/);
});
