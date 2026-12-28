// The room that holds to the network it was turned on for, as on macOS and Linux (docs/adr/0086): the two readers, over
// made-up outputs in the real shape, and the rule, over real TLS connections on 127.0.0.1 with a network, an interface
// list and a clock that the test holds. Every address here is made up, and no failure says what the real reader read.

import { after, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import { endianness } from 'node:os';
import { dirname, join } from 'node:path';
import tls from 'node:tls';
import { phoneFile } from '../mic-view.ts';
import { openRoom } from '../voice/room.ts';
import { DEFAULTS } from './names.ts';
import { openMemoryCertificate } from './phone-memory-certificate.ts';
import { readNetwork } from './phone-network.ts';
import { isWithin, readLinuxNetwork, readMacNetwork } from './phone-place.ts';
import { PASS_BLOB } from './phone-certificate.ts';
import { BAD_FILE, PHONES_FILE, openPhoneStore } from './phone-store.ts';
import { openPhoneAccess } from './phone.ts';
import { COOKIE, HOST_LOCK, type PhoneAccess } from './room-door.ts';
import { startService } from './service.ts';
import { connect, modOf } from './stand-in.mts';
import { OWN_NAME_SAYS, PHONE_SAYS } from './words.ts';
import { comes, passing, shortTmp, until } from './wait.mts';
import { loadBrigadeDeps } from './deps.ts';
import { freePort } from './free-port.mts';
import type { networkInterfaces } from 'node:os';
import type { Certificate, Network } from './room-door.ts';
import type { Made } from './x509.ts';


const work = realpathSync.native(mkdtempSync(join(shortTmp(), 'gpp-')));
after(() => rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
const opened: PhoneAccess[] = [];
afterEach(() => opened.splice(0).forEach(access => access.close()));
/** The folder of the pinned packages: the phone page's QR code comes from there. */
const { dir: DEPS, ws: WS } = await loadBrigadeDeps();

const ROUTER = '192.0.2.1';
const MAC = '0a:1b:2c:3d:4e:5f';
const CODE = 'ABCD-EFGH';

// --- M1: the two readers ---

const SERVICE = '01234567-89AB-CDEF-0123-456789ABCDEF';
const GLOBAL = { PrimaryInterface: 'en0', PrimaryService: SERVICE, Router: ROUTER };
const STATE = { ARPResolvedHardwareAddress: MAC, ARPResolvedIPAddress: ROUTER, InterfaceName: 'en0', Router: ROUTER };
const own = (address = '192.0.2.23', prefix = 24) => ({ address, family: 'IPv4', internal: false, cidr: `${address}/${prefix}` });
const V6 = { address: 'fe80::1', family: 'IPv6', internal: false, cidr: 'fe80::1/64' };

/** A network that was found, and a certificate that is there. */
type Found = Extract<Network, { address: string }>;
type Loaded = Extract<Awaited<ReturnType<Certificate['load']>>, { sha256: string }> & { tls: Made };

/** What `scutil` shows of these keys, with the arrays that a real state has among them. */
const state = (keys: object) => ['<dictionary> {', '  AdditionalRoutes : <array> {', '    0 : <dictionary> {', '      DestinationAddress : 192.0.2.23', '      Router : 198.51.100.9', '    }', '  }',
  ...Object.entries(keys).map(([key, value]) => `  ${key} : ${value}`), '}', ''].join('\n');

function mac({ main = state(GLOBAL), service = state(STATE), interfaces = { en0: [V6, own()] } }: { main?: string | Error; service?: string | Error; interfaces?: object } = {}) {
  const asked: any[] = [];
  const run = async (command: string) => {
    asked.push(command);
    const out = asked.length === 1 ? main : service;
    if (out instanceof Error) throw out;
    return out;
  };
  return readMacNetwork({ run, interfaces: () => interfaces as ReturnType<typeof networkInterfaces> }).then(network => ({ network: network as Found, asked }));
}

const place = (more = {}) => ({ interface: 'en0', address: '192.0.2.23', prefix: 24, router: ROUTER, hardware: MAC, ...more });

// Holds incantation C69.
test('M1: on macOS one Wi-Fi or Ethernet default route gives its address and its place', async () => {
  const { network, asked } = await mac();
  assert.deepEqual(network, { address: '192.0.2.23', place: place() });
  assert.deepEqual(asked, ['show State:/Network/Global/IPv4', `show State:/Network/Service/${SERVICE}/IPv4`]);
  // One form, however the octets are written, and the address in the router's range where there are two.
  assert.deepEqual((await mac({ service: state({ ...STATE, ARPResolvedHardwareAddress: 'A:1B:2C:3D:4E:5F' }) })).network.place, place());
  assert.equal((await mac({ interfaces: { en0: [own('198.51.100.7'), own()] } })).network.address, '192.0.2.23');
});

// Holds incantation C69.
test('M1: on macOS no route, a VPN or a bridge is no adapter, and what does not parse is unread', async () => {
  for (const main of ['No such key\n', '  No such key\n', state({ ...GLOBAL, PrimaryInterface: 'utun3' }), state({ ...GLOBAL, PrimaryInterface: 'bridge100' }), state({ PrimaryInterface: 'en0', PrimaryService: SERVICE })]) {
    const { network, asked } = await mac({ main });
    assert.deepEqual(network, { refused: 'adapter' }, main);
    assert.equal(asked.length, 1);
  }
  const twice = (text: string, key: string, value: string) => text.replace(`  ${key} : ${value}`, `  ${key} : ${value}\n  ${key} : ${value}`);
  for (const given of [
    { main: new Error(`${ROUTER} ${MAC}`) }, { service: new Error('killed') }, { main: '' }, { main: 'nonsense' }, { main: state(GLOBAL).replace(/\}\s*$/, '') },
    { main: twice(state(GLOBAL), 'Router', ROUTER) }, { service: twice(state(STATE), 'InterfaceName', 'en0') },
    { main: state({ ...GLOBAL, Router: '192.0.2.300' }) }, { main: state({ ...GLOBAL, PrimaryService: 'a/b' }) }, { main: state({ ...GLOBAL, PrimaryService: 'x'.repeat(65) }) },
    { main: state({ ...GLOBAL, PrimaryService: 'a b' }) }, { service: 'No such key\n' }, { service: state({ ...STATE, ARPResolvedHardwareAddress: 'incomplete' }) },
    { interfaces: {} }, { interfaces: { en0: [V6] } }, { interfaces: { en0: [{ ...own(), cidr: null }] } },
  ]) assert.deepEqual((await mac(given)).network, { refused: 'unread' }, JSON.stringify(given));
});

test('M1: on macOS a hardware address that is missing, a placeholder, another router\'s or another interface\'s is left out', async () => {
  const bare: Partial<ReturnType<typeof place>> = place();
  delete bare.hardware;
  const none: Partial<typeof STATE> = { ...STATE };
  delete none.ARPResolvedHardwareAddress;
  for (const service of [none, { ...STATE, ARPResolvedHardwareAddress: '00:00:00:00:00:00' }, { ...STATE, ARPResolvedHardwareAddress: 'ff:ff:ff:ff:ff:ff' }, { ...STATE, ARPResolvedHardwareAddress: '2:0:0:0:0:0' },
    { ...STATE, ARPResolvedIPAddress: '192.0.2.2' }, { ...STATE, InterfaceName: 'en1' }]) {
    assert.deepEqual((await mac({ service: state(service) })).network, { address: '192.0.2.23', place: bare }, JSON.stringify(service));
  }
});

/** An address as `/proc/net/route` writes it: a number in this computer's own byte order. */
const hex = (address: string) => {
  const bytes = Buffer.from(address.split('.').map(Number));
  return (endianness() === 'LE' ? bytes.reverse() : bytes).toString('hex').toUpperCase();
};
const route = ({ name = 'wlan0', to = '0.0.0.0', gateway = ROUTER, flags = '0003', metric = 600, mask = '0.0.0.0' } = {}) => [name, hex(to), hex(gateway), flags, 0, 0, metric, hex(mask), 0, 0, 0].join('\t');
const HEADING = 'Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT';
const LOCAL = route({ to: '192.0.2.0', gateway: '0.0.0.0', flags: '0001', mask: '255.255.255.0' });
const arpRow = ({ address = ROUTER, flags = '0x2', hardware = MAC, name = 'wlan0' } = {}) => `${address.padEnd(16)} 0x1         ${flags}         ${hardware}     *        ${name}`;
const ARP = 'IP address       HW type     Flags       HW address            Mask     Device';

/** What a test puts in the kernel's files. */
type Tables = { routes?: string[]; arp?: string[]; type?: string; device?: boolean; interfaces?: object; table?: string };

function linux({ routes = [route(), LOCAL], arp = [arpRow({ address: '192.0.2.77', hardware: '0a:00:00:00:00:77' }), arpRow()], type = '1\n', device = true, interfaces = { wlan0: [own()] }, table }: Tables = {}) {
  const files: Record<string, string> = {
    '/proc/net/route': table ?? `${[HEADING, ...routes].join('\n')}\n`, '/proc/net/arp': `${[ARP, ...arp].join('\n')}\n`,
    ...Object.fromEntries(['wlan0', 'tun0', 'eth0'].map(name => [`/sys/class/net/${name}/type`, type])),
  };
  return readLinuxNetwork({
    files: { read: async path => files[path] ?? Promise.reject(new Error(`${path} ${ROUTER}`)), isThere: async path => device && path === '/sys/class/net/wlan0/device' },
    interfaces: () => interfaces as ReturnType<typeof networkInterfaces>,
  });
}

// Holds incantation C69.
test('M1: on Linux one Wi-Fi or Ethernet default route gives its address and its place, with no program', async () => {
  const home = { address: '192.0.2.23', place: place({ interface: 'wlan0' }) };
  assert.deepEqual(await linux(), home);
  assert.deepEqual(await linux({ routes: [route({ metric: 900, name: 'eth0' }), LOCAL, route()] }), home, 'the lowest metric');
  assert.deepEqual(await linux({ routes: [route({ name: '*', flags: '0201', metric: 0 }), route()] }), home, 'a route that only refuses is none');
});

// Holds incantation C69.
test('M1: on Linux no route, two at one metric, a VPN, a bridge and a container are no adapter, and what does not parse is unread', async () => {
  for (const given of [{ routes: [LOCAL] }, { routes: [] }, { routes: [route(), route({ name: 'eth0' })] }, { routes: [route({ name: 'tun0', metric: 50 }), route()], type: '65534\n' },
    { type: '65534\n' }, { device: false }, { routes: [route({ gateway: '0.0.0.0', flags: '0001' })] }]) {
    assert.deepEqual(await linux(given), { refused: 'adapter' }, JSON.stringify(given));
  }
  for (const given of [{ table: '' }, { table: 'nonsense\n' }, { routes: ['wlan0\tzz'] }, { routes: [route({ name: '..' })] }, { routes: [route({ name: 'a/b' })] }, { routes: [route({ name: 'gone0' })] },
    { arp: [arpRow({ hardware: 'what' })] }, { interfaces: {} }]) {
    assert.deepEqual(await linux(given), { refused: 'unread' }, JSON.stringify(given));
  }
});

test('M1: on Linux a hardware address that is missing, not resolved, a placeholder, another router\'s or another interface\'s is left out', async () => {
  const bare: Partial<ReturnType<typeof place>> = place({ interface: 'wlan0' });
  delete bare.hardware;
  for (const arp of [[], [arpRow({ flags: '0x0' })], [arpRow({ hardware: '00:00:00:00:00:00' })], [arpRow({ address: '192.0.2.2' })], [arpRow({ name: 'eth0' })]]) {
    assert.deepEqual(await linux({ arp }), { address: '192.0.2.23', place: bare }, JSON.stringify(arp));
  }
});

// Holds incantation C69.
test('M2: the real reader of this system answers a network or a listed reason, and throws nothing', async () => {
  const network = await comes(readNetwork(), 'the reader answers');
  const isOff = process.platform !== 'win32';
  if ('refused' in network) assert.ok(['adapter', 'unread', ...(isOff ? [] : ['public'])].includes(network.refused), 'a reason that is not listed');
  else {
    // Fixed words: what was read is this computer's.
    assert.ok(net.isIPv4(network.address), 'the address is no address');
    if (isOff) assert.ok(network.place!.address === network.address && isWithin(network.address, network.place!) && net.isIPv4(network.place!.router), 'the place is not whole');
  }
});

// --- the rule ---

const ADDRESS = '127.0.0.1';
const HOME = { interface: 'en0', address: ADDRESS, prefix: 8, router: ROUTER, hardware: MAC };
const { hardware: _, ...VAGUE } = HOME;
const at = (given: Found['place']) => ({ address: ADDRESS, place: given });
const RECHECK_MS = 30 * 1000;
const LOOK_MS = 2 * 1000;
let folders = 0;
const folderNow = () => {
  const folder = join(work, String(folders++));
  mkdirSync(folder);
  return folder;
};

/** What a test changes under an open listener, and reads of it. */
type Held = { network: Network; interfaces: string; now: number; reads: number; counted: string[]; codes: number; gate: (() => Promise<unknown>) | undefined };

/** The room's listener, held to one network, with a certificate made in memory. `held.reads` counts the reads of the network. */
async function serve({ network = at(HOME), on = true, folder = folderNow(), ...rest }: Partial<Parameters<typeof openPhoneAccess>[0]> & { network?: Network; on?: boolean } = {}) {
  const port = await freePort();
  const held: Held = { network, interfaces: 'a', now: Date.now(), reads: 0, counted: [], codes: 0, gate: undefined };
  const certificate = openMemoryCertificate({ depsDir: DEPS });
  const access = openPhoneAccess({
    ws: WS,
    folder, port, certificate, oneNetwork: true,
    readNetwork: async () => {
      held.reads++;
      await held.gate?.();
      return held.network;
    },
    interfaces: () => held.interfaces,
    page: { html: '<!doctype html><title>phone</title>', policy: "default-src 'none'" },
    answerPage: async () => ({ data: {} }),
    counted: what => held.counted.push(what),
    now: () => held.now,
    newCode: () => `ABCD-EFG${'HJKLMN'[held.codes++]}`,
    ...rest,
  });
  opened.push(access);
  if (on) await access.on();
  return { access, port, held, folder, certificate };
}

/** The certificate that the room serves now, for a client that trusts it alone. */
const caOf = async (certificate: Certificate) => (await certificate.load({ address: ADDRESS }) as Loaded).tls.cert;

/** A connection to the listener: whether TLS came about. It trusts nothing, so a listener that answers shows the one certificate it made for itself. */
const reaches = (port: number) => new Promise(done => {
  const socket = tls.connect({ host: ADDRESS, port });
  socket.once('error', (problem: NodeJS.ErrnoException) => done(problem.code === 'DEPTH_ZERO_SELF_SIGNED_CERT'));
  socket.once('close', () => done(false));
});

/** Joins a phone, and answers its key. */
const joinPhone = async (port: number, certificate: Certificate, code = CODE, person = 'Maya') => {
  const ca = await caOf(certificate);
  return new Promise<{ status?: number; cookie?: string; refused?: string }>((done, failed) => {
    const body = JSON.stringify({ person, phone: 'Pixel', code });
    const host = `${ADDRESS}:${port}`;
    const request = https.request({ host: ADDRESS, port, path: '/join', method: 'POST', ca, agent: false,
      headers: { Host: host, Origin: `https://${host}`, 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, response => {
      let text = '';
      response.setEncoding('utf8').on('data', part => (text += part)).on('end', () => done({ status: response.statusCode, cookie: response.headers['set-cookie']?.[0], refused: JSON.parse(text).refused }));
    });
    request.on('error', failed);
    request.end(body);
  });
};

/** A phone's open connection, and the promise of its end: a reset is an end as a close is. */
async function connected(port: number, certificate: Certificate) {
  const socket = tls.connect({ host: ADDRESS, port, ca: await caOf(certificate) });
  const gone = new Promise(done => socket.once('close', done));
  await comes(once(socket, 'secureConnect'), 'a phone is connected');
  socket.on('error', () => {});
  return { socket, gone };
}

const isClosedFor = (access: PhoneAccess, why: string) => access.listening() === undefined && access.status().why === why;

// Holds incantation C70.
test('M3: only on opens the room: a network that comes after an on with none opens nothing, and a phone.on file does nothing', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const folder = folderNow();
  writeFileSync(join(folder, 'phone.on'), 'x');
  const { access, held } = await serve({ network: { refused: 'adapter' }, on: false, folder });
  t.mock.timers.tick(RECHECK_MS);
  assert.deepEqual(access.status(), { isOn: false, oneNetwork: true, phones: [] });
  await access.on();
  assert.ok(isClosedFor(access, 'adapter'), access.status().why);
  held.network = at(HOME);
  t.mock.timers.tick(RECHECK_MS);
  await until(() => isClosedFor(access, 'moved'), 'the network that came later opens nothing');
  // Nor does a new certificate, or a change of address.
  await access.renew();
  assert.ok(isClosedFor(access, 'moved'));
  assert.equal(access.status().sha256, undefined, 'M8: renew with no place makes nothing');
  assert.deepEqual(access.status().notices, [OWN_NAME_SAYS.placeless], 'GRIM-833: and says so');
  held.interfaces = 'b';
  const { reads } = held;
  t.mock.timers.tick(LOOK_MS);
  await until(() => held.reads > reads, 'it looks again');
  await access.renew();
  assert.ok(isClosedFor(access, 'moved'));
  await access.on();
  assert.ok(access.listening());
  assert.equal(access.status().notices, undefined, 'on made a new one');
  await access.off();
  assert.deepEqual((await access.renew()).notices, [OWN_NAME_SAYS.none], 'GRIM-833: whoever types renew with the room off hears that nothing was renewed');
  assert.equal(readFileSync(join(folder, 'phone.on'), 'utf8'), 'x', 'neither read, written nor deleted');
});

// Holds incantation C70.
test('M4: when any part of the place changes, the listener and its sockets close at the next check; back there, it goes on with the same code and certificate', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { access, port, held, certificate } = await serve();
  const code = access.joinCode();
  const { sha256 } = access.status();
  assert.match(sha256!, /^[0-9a-f]{64}$/);
  const changes = [{ interface: 'en1' }, { address: '127.0.0.9' }, { prefix: 24 }, { router: '192.0.2.2' }, { hardware: '0a:1b:2c:3d:4e:60' }, { hardware: undefined }];
  for (const change of changes) {
    const { gone } = await connected(port, certificate);
    held.network = { address: change.address ?? ADDRESS, place: { ...HOME, ...change } };
    t.mock.timers.tick(RECHECK_MS);
    await comes(gone, 'its socket closes');
    await until(() => isClosedFor(access, 'moved'), `closed after ${Object.keys(change)}`);
    assert.equal(access.joinCode(), undefined);
    held.network = at(HOME);
    t.mock.timers.tick(RECHECK_MS);
    await until(() => access.listening(), 'it listens again');
    assert.equal(access.joinCode(), code);
    assert.equal(access.status().sha256, sha256);
  }
  // The same address on another network: an on there takes that place, with a certificate of its own and nobody joined.
  await joinPhone(port, certificate, code);
  assert.equal(access.status().phones.length, 1);
  held.network = at({ ...HOME, hardware: '0a:1b:2c:3d:4e:60' });
  await access.on();
  assert.ok(access.listening());
  assert.deepEqual(access.status().phones, [], 'who joined on the first network joins again with the new code');
  const second = access.status().sha256;
  assert.match(second!, /^[0-9a-f]{64}$/);
  assert.notEqual(second, sha256);
  await access.on();
  assert.equal(access.status().sha256, second, 'an on at the same place keeps it');
  await access.off();
  await access.on();
  assert.notEqual(access.status().sha256, second, 'off and on makes a new one, for the same address too');
});

/** Holds each read of the network until the test lets it go. */
function gates(held: Held) {
  const waiting: any[] = [];
  held.gate = () => new Promise(done => waiting.push(done));
  return { next: async () => (await until(() => waiting.length > 0, 'a read begins'), waiting.shift()) };
}

// Holds incantation C70.
test('M5: a read held while the computer sleeps opens nothing; a fresh read does', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { access, held } = await serve();
  held.network = { refused: 'adapter' };
  t.mock.timers.tick(RECHECK_MS);
  await until(() => isClosedFor(access, 'adapter'), 'closed with no network');
  held.network = at(HOME);
  const { next } = gates(held);
  t.mock.timers.tick(RECHECK_MS);
  const before = await next();
  held.now += 60 * 1000;
  before();
  // The fresh read is asked for, and until it answers nothing listens.
  const fresh = await next();
  assert.equal(access.listening(), undefined);
  fresh();
  await until(() => access.listening(), 'the fresh read opens it');
});

test('M5: a sleep while an on takes the lock, or while the certificate is made, opens nothing until a fresh read', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  // The look comes first after the wake, and sets the clock of the last look.
  const sleep = (held: Held) => {
    held.now += 60 * 1000;
    t.mock.timers.tick(LOOK_MS);
  };
  let onTake: any, onMake: any;
  const made = openMemoryCertificate({ depsDir: DEPS });
  const { access, held } = await serve({
    on: false,
    lock: { take: async () => (onTake?.(), true), holds: () => true, elsewhere: () => false, release() {} } as unknown as NonNullable<Parameters<typeof openPhoneAccess>[0]['lock']>,
    certificate: { ...made, make: async (network: any) => (onMake?.(), made.make(network)) },
  });
  for (const during of ['the lock', 'the certificate']) {
    const { next } = gates(held);
    const sleepOnce = () => {
      onTake = onMake = undefined;
      sleep(held);
    };
    if (during === 'the lock') onTake = sleepOnce;
    else onMake = sleepOnce;
    const on = access.on();
    (await next())();
    await on;
    assert.equal(access.listening(), undefined, during);
    (await next())();
    await until(() => access.listening(), 'the fresh read opens it');
    held.gate = undefined;
    await access.off();
  }
});

test('M5: an on whose read was held through a sleep keeps no place', async () => {
  const { access, held } = await serve({ on: false });
  const { next } = gates(held);
  const on = access.on();
  const read = await next();
  held.now += 60 * 1000;
  held.gate = undefined;
  read();
  const status = await on;
  assert.equal(status.isOn, true);
  assert.ok(isClosedFor(access, 'moved'), 'nobody knows on which network it was pressed');
});

// Holds incantation C70.
test('M5: after a sleep a connection that comes before the look is closed before TLS; the same network opens the room again', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { access, port, held } = await serve();
  assert.equal(await reaches(port), true);
  const { next } = gates(held);
  held.now += 60 * 1000;
  assert.equal(await reaches(port), false);
  assert.ok(held.counted.includes('refused: sleep'));
  const fresh = await next();
  assert.equal(access.listening(), undefined);
  fresh();
  await until(() => access.listening(), 'the same network opens it again');
});

// Holds incantation C70.
test('M5: the 2-second look notices a sleep and closes the room at once, and takes time that passes as usual for none', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { access, port, held, certificate } = await serve();
  const { socket } = await connected(port, certificate);
  for (let passed = 0; passed < RECHECK_MS + LOOK_MS; passed += LOOK_MS) {
    held.now += LOOK_MS;
    t.mock.timers.tick(LOOK_MS);
    assert.ok(access.listening(), 'it goes on');
  }
  assert.equal(await reaches(port), true);
  assert.equal(socket.destroyed, false, 'and so does who is connected');
  const { next } = gates(held);
  held.now += 11 * 1000;
  t.mock.timers.tick(LOOK_MS);
  assert.equal(access.listening(), undefined, 'before any read');
  held.network = at({ ...HOME, router: '192.0.2.2' });
  (await next())();
  await until(() => isClosedFor(access, 'moved'), 'it woke on another network');
});

// Holds incantation C70.
test('M5: with no hardware address on reads for 3 seconds, then opens; a refusal, a sleep or another place keeps it closed until the next on', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const { access, held } = await serve({ network: at(VAGUE), on: false });
  const turnOn = () => passing(t.mock, access.on(), 'on gives up on the hardware address', 500);
  const looks = async () => {
    const { reads } = held;
    t.mock.timers.tick(RECHECK_MS);
    await until(() => held.reads > reads, 'a check reads the network');
    // A renew waits its turn behind that check.
    await access.renew();
  };
  const ends = [
    ['a refusal', async () => void (held.network = { refused: 'unread' })],
    ['a sleep', async () => void (held.now += 60 * 1000)],
    ['another place', async () => void (held.network = at({ ...VAGUE, router: '192.0.2.2' }))],
  ] satisfies [string, () => unknown][];
  for (const [what, end] of ends) {
    const { reads } = held;
    await turnOn();
    assert.ok(held.reads - reads > 2, 'it asks again while the hardware address is missing');
    assert.ok(access.listening(), what);
    const first = access.status().sha256;
    await turnOn();
    assert.notEqual(access.status().sha256, first, 'nobody can tell that it is the same network');
    await looks();
    assert.ok(access.listening(), 'while the place is the same it goes on');
    await end();
    await looks();
    assert.equal(access.listening(), undefined, what);
    held.network = at(VAGUE);
    await looks();
    assert.ok(isClosedFor(access, 'moved'), `${what}, and the same place again`);
  }
  // An address that comes while on waits is taken.
  let count = 0;
  held.gate = async () => void (++count === 2 && (held.network = at(HOME)));
  await turnOn();
  held.gate = undefined;
  held.network = { refused: 'unread' };
  await looks();
  assert.ok(isClosedFor(access, 'unread'));
  held.network = at(HOME);
  await looks();
  assert.ok(access.listening(), 'with one, the same network opens it again');
});

// Holds incantation C69.
test('M1: an address counts as in a network\'s range by its prefix, and one that does not parse is in none', () => {
  const home = { address: '192.0.2.23', prefix: 26 };
  for (const inside of ['192.0.2.1', '192.0.2.63']) assert.equal(isWithin(inside, home), true, inside);
  for (const outside of ['192.0.2.64', '192.0.3.1', '10.0.0.1', 'fe80::1', '192.0.2', '192.0.2.1.1', '', 'x']) assert.equal(isWithin(outside, home), false, outside);
  for (const prefix of [-1, 33, NaN, 1.5]) assert.equal(isWithin('192.0.2.23', { address: '192.0.2.23', prefix }), false, String(prefix));
  assert.equal(isWithin('192.0.2.23', { address: '192.0.2.23', prefix: 32 }), true);
  assert.equal(isWithin('192.0.2.22', { address: '192.0.2.23', prefix: 32 }), false);
});

// Holds incantation C71.
test('M6: a phone from outside the network\'s range, as over a VPN, reaches the page and joins with the code, and without the code it is turned away', async () => {
  // The network that the room was turned on for is a range that 127.0.0.1, where this phone comes from, is not in.
  const { access, port, certificate } = await serve({ network: at({ ...HOME, address: '192.0.2.23', prefix: 24 }) });
  assert.ok(access.listening());
  const page = https.get({ host: ADDRESS, port, path: '/voice', ca: await caOf(certificate), agent: false, headers: { Host: `${ADDRESS}:${port}` } });
  const [response] = await once(page, 'response');
  response.resume();
  assert.equal(response.statusCode, 200);
  const stranger = await joinPhone(port, certificate, 'WXYZ-WXYZ');
  assert.equal(stranger.refused, PHONE_SAYS.code);
  assert.equal(stranger.cookie, undefined);
  assert.deepEqual(access.status().phones, []);
  assert.match((await joinPhone(port, certificate)).cookie!, new RegExp(`^${COOKIE}=`));
  assert.equal(access.status().phones.length, 1);
});

/** Every file under a folder, as one text. */
const textOf = (folder: string) => readdirSync(folder, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile()).map(entry => readFileSync(join(entry.parentPath, entry.name), 'utf8')).join('\n');

// Holds incantation C72.
test('M8: no file holds the key, the certificate or a detail of the router, through on, a join, renew, off and erase', async () => {
  const { access, port, folder, certificate } = await serve();
  const secrets = new Set([ROUTER, MAC]);
  const note = async () => {
    const { tls: made } = await certificate.load({ address: ADDRESS }) as Loaded;
    for (const pem of [made.cert, made.key]) for (const line of pem.split('\n')) if (line.length > 20 && !line.startsWith('-----')) secrets.add(line);
  };
  const isClean = (step: string) => {
    const text = textOf(folder);
    for (const secret of secrets) assert.ok(!text.includes(secret), `a file holds one after ${step}`);
  };
  await note();
  isClean('on');
  assert.match((await joinPhone(port, certificate)).cookie!, new RegExp(`^${COOKIE}=`));
  assert.ok(textOf(folder).includes('Maya'));
  isClean('a join');
  // Where the room holds to one network, off keeps no pairing.
  const first = access.status().sha256;
  await access.renew();
  assert.ok(access.listening());
  assert.notEqual(access.status().sha256, first);
  await note();
  isClean('renew');
  await access.off();
  isClean('off');
  assert.deepEqual(access.status(), { isOn: false, oneNetwork: true, phones: [] }, 'after off no fingerprint and no date');
  assert.deepEqual(await certificate.load({ address: ADDRESS }), { refused: 'none' });
  await access.on();
  await note();
  await access.erase();
  assert.deepEqual(await certificate.load({ address: ADDRESS }), { refused: 'none' });
  isClean('erase');
});

// Holds incantation C72.
test('M8: the end of the room\'s host leaves no joined phone, and neither does its start after a crash, unless another host holds the lock', async () => {
  const { access, port, folder, certificate } = await serve();
  await joinPhone(port, certificate);
  access.close();
  assert.deepEqual(openPhoneStore(folder).list(), []);
  assert.deepEqual(await certificate.load({ address: ADDRESS }), { refused: 'none' });
  // A crash leaves the file; another host's lock keeps it.
  openPhoneStore(folder).join('Sam', 'Pixel', ADDRESS, Date.now());
  writeFileSync(join(folder, HOST_LOCK), `${process.ppid} ${'a'.repeat(24)}`);
  const other = await serve({ folder, on: false });
  assert.equal(openPhoneStore(folder).list().length, 1, 'the other host\'s phone stays');
  other.access.close();
  assert.equal(openPhoneStore(folder).list().length, 1);
  rmSync(join(folder, HOST_LOCK));
  (await serve({ folder, on: false })).access.close();
  assert.deepEqual(openPhoneStore(folder).list(), []);
  // A list that could not be read was set aside, with its names and addresses: it goes too.
  rmSync(join(folder, PHONES_FILE), { force: true });
  writeFileSync(join(folder, BAD_FILE), 'Sam');
  await serve({ folder, on: false });
  assert.equal(existsSync(join(folder, BAD_FILE)), false);
});

// --- both hosts ---

async function service({ folder = folderNow(), phone = {} }: { folder?: string; phone?: NonNullable<Parameters<typeof startService>[0]['phone']> } = {}) {
  mkdirSync(dirname(phoneFile(folder)), { recursive: true });
  const held = { network: at(HOME) };
  const port = await freePort();
  const pipe = process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-place-${process.pid}-${folders++}` : join(folder, 's');
  const was = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = work;
  const made = await startService({
    place: { folder, address: pipe }, version: '0.0.1', settings: { ...DEFAULTS, phonePort: port }, home: folder,
    phone: { readNetwork: async () => held.network, interfaces: () => 'a', newCode: () => CODE, ...phone },
  });
  const who = await connect({ folder, address: pipe }, { folder: work, paneKey: 1 });
  const signed = await modOf(who, work);
  return {
    folder, held, port,
    mod: signed,
    async close() {
      who.close?.();
      await made!.close();
      if (was === undefined) delete process.env.CLAUDE_CONFIG_DIR;
      else process.env.CLAUDE_CONFIG_DIR = was;
    },
  };
}

// Holds incantation C73.
test('M9: in the Brigade service the room opens with the certificate made in memory, says it holds to one network, and no answer or log names the router', async () => {
  const { folder, held, port, mod, close } = await service({ phone: { oneNetwork: true } });
  const answers = [];
  try {
    answers.push(await mod({ status: {} }), await mod({ on: {} }));
    assert.equal(answers[0].oneNetwork, true);
    assert.equal(answers[1].link, `https://${ADDRESS}:${port}/`);
    assert.equal(await reaches(port), true);
    assert.ok(existsSync(phoneFile(folder)));
    held.network = at({ ...HOME, router: '192.0.2.2' });
    answers.push(await mod({ renew: {} }));
    assert.equal(answers[2].why, 'moved');
    assert.deepEqual(JSON.parse(readFileSync(phoneFile(folder), 'utf8')), {}, 'still on, with no address');
    for (const word of ['en0', ROUTER, '192.0.2.2', MAC]) assert.ok(!JSON.stringify(answers).includes(word) && !textOf(folder).includes(word), 'a detail of the network got out');
  } finally {
    await close();
  }
  assert.ok(!existsSync(join(folder, 'phone.on')));
});

test('M8: the end of the service takes run/network and who joined with it', async () => {
  const certificate = openMemoryCertificate({ depsDir: DEPS });
  const { folder, port, mod, close } = await service({ phone: { oneNetwork: true, certificate } });
  try {
    await mod({ on: {} });
    await joinPhone(port, certificate);
    assert.equal(openPhoneStore(folder).list().length, 1);
    assert.ok(existsSync(phoneFile(folder)));
  } finally {
    await close();
  }
  assert.equal(existsSync(phoneFile(folder)), false);
  assert.deepEqual(openPhoneStore(folder).list(), []);
});

// Holds incantation C72.
test('M8: a service\'s start clears the run/network that a crash left, but not while another host holds the lock; one whose switch is off leaves another\'s file', async () => {
  const folder = folderNow();
  mkdirSync(dirname(phoneFile(folder)), { recursive: true });
  const left = JSON.stringify({});
  writeFileSync(phoneFile(folder), left);
  const first = await service({ folder, phone: { oneNetwork: true } });
  try {
    assert.equal(existsSync(phoneFile(folder)), false);
    writeFileSync(phoneFile(folder), left);
  } finally {
    await first.close();
  }
  assert.equal(readFileSync(phoneFile(folder), 'utf8'), left, 'it wrote none, so it deletes none');
  writeFileSync(join(folder, HOST_LOCK), `${process.ppid} ${'a'.repeat(24)}`);
  const second = await service({ folder, phone: { oneNetwork: true } });
  await second.close();
  assert.equal(readFileSync(phoneFile(folder), 'utf8'), left);
});

/** What the room says of itself when it does not refuse. */
type Shown = Exclude<Awaited<ReturnType<ReturnType<typeof openRoom>['multiplayer']>>, { refused: string }>;

/** The voice server's room, with a voice that is on. */
async function voiceRoom(phone: { oneNetwork?: boolean } = {}) {
  const folder = folderNow();
  const held = { network: at(HOME), failed: [] as string[] };
  const room = openRoom({
    ws: WS,
    depsDir: DEPS,
    home: folder, folder, port: await freePort(), at: () => undefined, voice: () => ({ isOn: () => true, view: () => ({}) }), chatName: () => 'Wisp', changed: () => {}, failed: (line: string) => held.failed.push(line),
    phone: { readNetwork: async () => held.network, interfaces: () => 'a', newCode: () => CODE, ...phone },
  } as unknown as Parameters<typeof openRoom>[0]);
  return { folder, held, room };
}

// Holds incantation C73.
test('M9: in the voice server the room opens with the certificate made in memory, says it holds to one network, and no answer or log names the router', async () => {
  const { folder, held, room } = await voiceRoom({ oneNetwork: true });
  try {
    const off = await room.multiplayer({}) as Shown;
    assert.deepEqual(off, { isOn: false, oneNetwork: true, joined: [] });
    const on = await room.multiplayer({ isOn: true }) as Shown;
    assert.equal(on.oneNetwork, true);
    assert.equal(await reaches(room.access().listening()!.port), true);
    held.network = at({ ...HOME, router: '192.0.2.2' });
    await room.access().renew();
    const moved = await room.multiplayer({}) as Shown;
    assert.equal(moved.why, 'moved');
    for (const word of ['en0', ROUTER, '192.0.2.2', MAC]) assert.ok(!JSON.stringify([off, on, moved, held.failed]).includes(word) && !textOf(folder).includes(word), 'a detail of the network got out');
  } finally {
    await room.close();
  }
});

// Holds incantation C73.
test('M9, M10: each host holds to one network on macOS and Linux, and not on Windows', async () => {
  const expected = process.platform === 'win32' ? undefined : true;
  const { mod, close } = await service();
  try {
    assert.equal((await mod({ status: {} })).oneNetwork, expected);
  } finally {
    await close();
  }
  const { room } = await voiceRoom();
  try {
    assert.equal((await room.multiplayer({}) as Shown).oneNetwork, expected);
  } finally {
    await room.close();
  }
  // As on Windows: no such word, and the certificate is the one that Windows makes and keeps in files, which erase takes.
  const windows = await voiceRoom({ oneNetwork: false });
  writeFileSync(join(windows.folder, PASS_BLOB), 'x');
  try {
    assert.deepEqual(await windows.room.multiplayer({}), { isOn: false, joined: [] });
    await windows.room.access().erase();
    assert.equal(existsSync(join(windows.folder, PASS_BLOB)), false);
  } finally {
    await windows.room.close();
  }
  const other = await service({ phone: { oneNetwork: false } });
  writeFileSync(join(other.folder, PASS_BLOB), 'x');
  try {
    await other.mod({ erase: {} });
    assert.equal(existsSync(join(other.folder, PASS_BLOB)), false);
  } finally {
    await other.close();
  }
});

// Holds incantation C70 and C91.
test('GRIM-830: a slow or failed read closes no room on its one network, but for one after a change of address', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { access, held } = await serve();
  const check = async () => {
    const { reads } = held;
    t.mock.timers.tick(RECHECK_MS);
    await until(() => held.reads > reads, 'a check reads the network');
    await new Promise(setImmediate);
  };
  held.network = { refused: 'unread' };
  for (let i = 0; i < 5; i++) await check();
  assert.ok(access.listening(), 'still open');
  held.interfaces = 'b';
  await check();
  await until(() => isClosedFor(access, 'unread'), 'closed');
  held.network = at(HOME);
  await check();
  await until(() => access.listening() !== undefined, 'the same network opens it again');
  held.network = at({ ...HOME, router: '192.0.2.2' });
  await check();
  await until(() => isClosedFor(access, 'moved'), 'another network closes it at once');
});

// Holds incantation C70 and C91.
test('GRIM-830: a change of address while on reads the network counts, so a read that then fails closes the room', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { access, held } = await serve({ on: false });
  const { next } = gates(held);
  const pressed = access.on();
  const read = await next();
  held.interfaces = 'b';
  t.mock.timers.tick(LOOK_MS);
  read();
  await pressed;
  held.gate = undefined;
  held.network = { refused: 'unread' };
  t.mock.timers.tick(RECHECK_MS);
  await until(() => isClosedFor(access, 'unread'), 'closed');
});

test('M10: as on Windows, a sleep closes nothing', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { access, port, held } = await serve({ oneNetwork: false });
  held.now += 60 * 1000;
  t.mock.timers.tick(LOOK_MS);
  assert.ok(access.listening());
  assert.equal(await reaches(port), true);
});
