// The owner's own name for the phone room (docs/adr/0099), over real TLS connections on 127.0.0.1. The tests make the
// authority, the certificates and the answer of the lookup; no real authority or DNS server is asked.

import { after, afterEach, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { IncomingHttpHeaders } from 'node:http';
import https from 'node:https';
import { join } from 'node:path';
import tls from 'node:tls';
import { loadBrigadeDeps } from './deps.ts';
import { fakeAuthority, type Issued } from './fake-authority.mts';
import { fakeCertificate } from './fake-certificate.mts';
import { freePort } from './free-port.mts';
import { DEFAULTS, readPhoneName, readSettings } from './names.ts';
import { ADDRESS, CERT, NAME as PC, roomOptions } from './phone-kit.mts';
import { openPhoneAccess, type PhoneOptions } from './phone.ts';
import type { Place as PhonePlace } from './phone-place.ts';
import { openPhoneStore, UNUSED_MS } from './phone-store.ts';
import { COOKIE, KEY_HEADER, type PhoneAccess } from './room-door.ts';
import { routeStandIn } from './serve-stand-in.mts';
import { startService } from './service.ts';
import { browser, connect, modOf } from './stand-in.mts';
import { shortTmp, until as wait } from './wait.mts';
import { pageNotices } from './room-switch.ts';
import { OWN_NAME_SAYS, OWN_PAIR_SAYS, PHONE_HOST_SAYS, PHONE_SAYS } from './words.ts';
import { openRoom } from '../voice/room.ts';

const NAME = 'brigade.example.com';
const RECHECK_MS = 30 * 1000;

const work = realpathSync.native(mkdtempSync(join(shortTmp(), 'gbn-')));
after(() => rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
const opened: PhoneAccess[] = [];
const sockets: tls.TLSSocket[] = [];
afterEach(() => {
  for (const socket of sockets.splice(0)) socket.destroy();
  for (const access of opened.splice(0)) access.close();
});
const { dir: DEPS, ws: WS } = await loadBrigadeDeps();
const authority = await fakeAuthority(DEPS);
const GOOD = await authority.issue(NAME);
let places = 0;

type Pair = Pick<Issued, 'cert' | 'key'>;
type Opening = Partial<PhoneOptions> & { pair?: Pair | null; settings?: string | null; lookup?: (name: string) => Promise<string[]>; isOn?: boolean; folder?: string; place?: PhonePlace; own?: { cert: string; key: string; endsAt: number; sha256: string } | 'other' };

/** A room whose owner has a name, with the files, the lookup, the clock and this computer's own certificate in the test's hands. */
async function open(t: TestContext, { pair = GOOD, settings, lookup, own = CERT, isOn = true, folder = join(work, String(places++)), place, ...rest }: Opening = {}) {
  t.mock.timers.enable({ apis: ['setInterval'] });
  mkdirSync(folder, { recursive: true });
  const files = { certificate: join(folder, 'own.crt'), key: join(folder, 'own.key') };
  let writes = 0;
  const put = ({ cert, key }: Pair) => {
    // A comment before the certificate changes the size too, whatever the clock of the files can tell apart.
    writeFileSync(files.certificate, `${'#'.repeat(++writes)}\n${cert}`);
    writeFileSync(files.key, key);
  };
  if (pair) put(pair);
  const set = (text: string) => writeFileSync(join(folder, 'settings.json'), text);
  const entry = JSON.stringify({ phoneName: { name: NAME, ...files } });
  if (settings !== null) set(settings ?? entry);
  const port = await freePort();
  const held = { address: ADDRESS, place, now: Date.now(), own, made: 0, erased: 0, codes: 0, counted: [] as string[], reads: 0, looked: 0, isHere: true };
  const access = openPhoneAccess({
    ws: WS,
    folder,
    port,
    readNetwork: async () => (held.reads++, { address: held.address, name: PC, ...(held.place ? { place: held.place } : {}) }),
    interfaces: () => 'a',
    certificate: {
      load: async () => (held.own === 'other' ? { refused: 'other' as const } : { tls: { cert: held.own.cert, key: held.own.key }, endsAt: held.own.endsAt, sha256: held.own.sha256 }),
      make: async () => {
        held.made++;
        held.own = CERT;
        return true;
      },
      erase: () => held.erased++,
    },
    page: { html: '<!doctype html><title>phone</title>', policy: "default-src 'none'" },
    answerPage: async (body: any) => ({ data: { tool: body.tool } }),
    counted: what => held.counted.push(what),
    now: () => held.now,
    newCode: () => `ABCD-EF${'GHJKLMNPQRSTUVWXYZ'[held.codes++ % 18]}2`,
    rereadMs: 0, // `check` knows a check by its read of the network.
    ownName: { roots: [authority.root], lookup: lookup ?? (async () => (held.looked++, held.isHere ? [ADDRESS] : ['192.0.2.7'])) },
    ...(process.env.GRIMOIRE_PHONE_HOST === 'voice' ? { keepsSwitch: false, hostSays: PHONE_HOST_SAYS.service } : {}),
    ...rest,
  });
  opened.push(access);
  if (isOn) await access.on();
  /** The next check of the room, whole: the one after it has begun to read the network. */
  const check = async (times = 1) => {
    for (let i = 0; i < times; i++) {
      const reads = held.reads;
      t.mock.timers.tick(RECHECK_MS);
      await wait(() => held.reads > reads, 'the check reads the network');
      t.mock.timers.tick(RECHECK_MS);
      await wait(() => held.reads > reads + 1, 'the check after it begins');
    }
  };
  const says = () => (access.status().notices ?? []).map(({ text }) => text);
  return { access, folder, files, port, held, put, set, entry, check, says };
}

type Ways = { servername?: string; host?: string; method?: string; body?: object; cookie?: string; key?: string; session?: Buffer };
type Answer = { status: number; headers: IncomingHttpHeaders; json: any; text: string; session: Buffer | undefined; isResumed: boolean; peer: string };
const byName = { servername: NAME };
/** One request on a connection that asks for `servername` in TLS, and shows `host`: the same name unless the test crosses them. */
function ask(port: number, path: string, { servername = `${PC}.local`, host, method = 'GET', body = {}, cookie, key, session }: Ways = {}): Promise<Answer> {
  const shown = host ?? `${servername === NAME ? NAME : ADDRESS}:${port}`;
  const text = JSON.stringify(body);
  return new Promise((done, failed) => {
    const request = https.request(
      {
        host: ADDRESS,
        port,
        path,
        method,
        servername,
        ...(session ? { session } : {}),
        ca: [authority.root, CERT.cert],
        agent: false,
        headers: {
          Host: shown,
          Origin: `https://${shown}`,
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
          ...(method === 'POST' ? { 'Content-Length': Buffer.byteLength(text) } : {}),
          ...(key ? { [KEY_HEADER]: key } : {}),
          ...(cookie ? { Cookie: `${COOKIE}=${cookie}` } : {}),
        },
      },
      response => {
        const socket = response.socket as tls.TLSSocket;
        const [isResumed, peer] = [socket.isSessionReused(), String(socket.getPeerCertificate().subject?.CN)];
        let given = '';
        response.setEncoding('utf8').on('data', part => (given += part));
        response.on('end', () => {
          let json: any;
          try {
            json = JSON.parse(given);
          } catch {}
          done({ status: response.statusCode!, headers: response.headers, text: given, json, session: socket.getSession(), isResumed, peer });
        });
      },
    );
    request.on('error', failed);
    request.end(method === 'POST' ? text : undefined);
  });
}
const post = (port: number, path: string, ways: Ways = {}) => ask(port, path, { ...ways, method: 'POST' });
/** Whether the TLS connection itself comes to nothing. */
const fails = (asked: Promise<unknown>) => asked.then(() => false, () => true);
const joinBy = (port: number, code: string | undefined, ways: Ways = {}) => post(port, '/join', { ...ways, body: { person: 'Maya', phone: 'Pixel', code } });
const keysOf = ({ headers, json }: Answer) => ({ cookie: /__Host-grimoire-phone=([^;]+)/.exec(headers['set-cookie']![0]!)![1]!, key: json.key as string });

/** An upgrade for the sound socket: the status of its answer, and the socket. */
function upgrade(port: number, { servername, host, ticket, cookie, session }: { servername: string; host: string; ticket: string; cookie: string; session?: Buffer }): Promise<{ status: number; socket: tls.TLSSocket }> {
  return new Promise((done, failed) => {
    const socket = tls.connect({ host: ADDRESS, port, servername, session, ca: [authority.root, CERT.cert] }, () =>
      socket.write([`GET /socket HTTP/1.1`, `Host: ${host}`, 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Key: ${randomBytes(16).toString('base64')}`, 'Sec-WebSocket-Version: 13', `Origin: https://${host}`, `Sec-WebSocket-Protocol: ${ticket}`, `Cookie: ${COOKIE}=${cookie}`, '', ''].join('\r\n')));
    sockets.push(socket);
    socket.once('data', part => done({ status: Number(part.toString('latin1').split(' ')[1]), socket }));
    socket.on('error', failed);
  });
}

// Holds incantation C134.
test('C134: with no name in the settings the room, its link, its answers and its status are those of the address alone', async t => {
  const { access, port, held, folder, set, entry, check, says } = await open(t, { settings: null });
  const { phones: _, ...status } = access.status();
  assert.deepEqual(status, { isOn: true, link: `https://${ADDRESS}:${port}/`, endsAt: CERT.endsAt, sha256: CERT.sha256 });
  assert.equal(held.looked, 0, 'no name is looked up');
  assert.equal((await ask(port, '/voice')).headers['strict-transport-security'], undefined);
  assert.equal((await ask(port, '/voice', { host: `${NAME}:${port}` })).status, 403);
  await joinBy(port, access.joinCode());
  assert.ok(!('way' in access.status().phones[0]));
  assert.ok(!('byName' in JSON.parse(readFileSync(join(folder, 'phones.json'), 'utf8'))[0]));
  // The entry in and out again, with no restart.
  set(entry);
  await check();
  assert.equal(access.status().link, `https://${NAME}:${port}/`);
  set('{}');
  await check();
  const { phones, ...after } = access.status();
  assert.deepEqual([after, says(), 'way' in phones[0]], [status, [], false]);
  assert.ok(await fails(ask(port, '/voice', byName)), 'the name has no certificate here');
});

// Holds incantation C135.
test('C135: the name and the address each have their own certificate, and a connection may show only the Host it asked for', async t => {
  const { access, port, held } = await open(t);
  const page = await ask(port, '/voice', byName);
  assert.deepEqual([page.status, page.peer, page.headers['strict-transport-security']], [200, NAME, 'max-age=7776000']);
  const plain = await ask(port, '/voice');
  assert.deepEqual([plain.status, plain.peer, plain.headers['strict-transport-security']], [200, 'grimoire test', undefined]);

  const phone = keysOf(await joinBy(port, access.joinCode(), byName));
  const { json } = await post(port, '/ticket', { ...byName, ...phone });
  for (const host of [`${ADDRESS}:${port}`, `${PC}.local:${port}`, `other.example.com:${port}`, `${NAME}:${port + 1}`, NAME]) {
    assert.equal((await post(port, '/call', { ...byName, ...phone, host })).status, 403, host);
    assert.equal((await upgrade(port, { ...byName, host, ticket: json.ticket, cookie: phone.cookie })).status, 403, host);
  }
  assert.equal((await post(port, '/call', { ...phone, host: `${NAME}:${port}` })).status, 403, 'the address with the name as Host');
  assert.equal((await upgrade(port, { servername: `${PC}.local`, host: `${NAME}:${port}`, ticket: json.ticket, cookie: phone.cookie })).status, 403);

  const again = await ask(port, '/voice', { ...byName, session: page.session });
  assert.deepEqual([again.isResumed, again.status], [true, 200]);
  const crossed = await post(port, '/call', { ...byName, ...phone, session: page.session, host: `${ADDRESS}:${port}` });
  assert.deepEqual([crossed.isResumed, crossed.status], [true, 403]);
  // A resumed session asks for no certificate, so the door looks for itself.
  held.now = GOOD.endsAt + 1000;
  assert.ok(await fails(ask(port, '/voice', { ...byName, session: page.session })));
  assert.ok(held.counted.includes('refused: certificate'));
});

// Holds incantation C136.
test('C136: a renewed pair is served at the next check, with an open socket left open, and a broken one changes nothing but for its notice', async t => {
  const { access, port, put, check, says } = await open(t);
  const phone = keysOf(await joinBy(port, access.joinCode(), byName));
  const { json } = await post(port, '/ticket', { ...byName, ...phone });
  const { status, socket } = await upgrade(port, { ...byName, host: `${NAME}:${port}`, ticket: json.ticket, cookie: phone.cookie });
  assert.equal(status, 101);
  const served = () =>
    new Promise<number>((done, failed) => {
      const seen = tls.connect({ host: ADDRESS, port, servername: NAME, ca: authority.root }, () => {
        done(Date.parse(seen.getPeerCertificate().valid_to));
        seen.destroy();
      });
      seen.on('error', failed);
    });
  assert.equal(await served(), GOOD.endsAt);
  // Begun half a day ago: one that begins now can begin after the room's clock, which stands still.
  const renewed = await authority.issue(NAME, { over: 0.5 });
  // Halfway through: the new certificate beside the old key.
  put({ cert: renewed.cert, key: GOOD.key });
  await check();
  assert.equal(await served(), GOOD.endsAt);
  put(renewed);
  await check();
  assert.equal(await served(), renewed.endsAt);
  assert.deepEqual(says(), []);
  put({ cert: 'half a cert', key: renewed.key });
  await check(2);
  assert.deepEqual(says(), [`The new certificate for {name} could not be used: ${OWN_PAIR_SAYS.form}. The old one stays.`]);
  assert.equal(await served(), renewed.endsAt);
  assert.equal(access.status().certificate, 'name');
  assert.equal(socket.destroyed, false);
  put(renewed);
  await check();
  assert.deepEqual(says(), []);
});

// Holds incantation C137.
test('C137: a pair that is ended, foreign, self-signed, without its intermediate, keyless or gone serves nobody, and the notice says why with a next step', async t => {
  const other = await authority.issue('other.example.com');
  const cases: [Pair | null, string][] = [
    [await authority.issue(NAME, { days: 90, over: 91 }), 'has ended'],
    [await authority.issue(NAME, { days: 90, over: -2 }), OWN_PAIR_SAYS.dates],
    [other, OWN_PAIR_SAYS.name],
    [fakeCertificate([NAME]), OWN_PAIR_SAYS.chain],
    [await (await fakeAuthority(DEPS)).issue(NAME), OWN_PAIR_SAYS.chain],
    [await authority.issue(NAME, { hasChain: false }), OWN_PAIR_SAYS.chain],
    [{ cert: GOOD.cert, key: other.key }, OWN_PAIR_SAYS.key],
    [{ cert: 'nothing', key: GOOD.key }, OWN_PAIR_SAYS.form],
    [null, OWN_PAIR_SAYS.files],
  ];
  for (const [pair, said] of cases) {
    const { access, port, folder, files } = await open(t, { pair });
    assert.ok(await fails(ask(port, '/voice', byName)), said);
    const status = access.status();
    assert.deepEqual([status.link, status.certificate, status.why], [`https://${ADDRESS}:${port}/`, 'fallback', undefined], said);
    assert.equal(status.notices!.length, 1, said);
    const [{ text, next }] = status.notices!;
    assert.ok(text.includes(said), `${text} | ${said}`);
    assert.match(next, /^Run your certificate tool/);
    for (const secret of [folder, files.certificate, 'own.crt', 'ENOENT', 'PEM', 'Error']) assert.ok(!JSON.stringify(status).includes(secret), secret);
    assert.equal((await ask(port, '/voice')).status, 200, 'the address goes on');
    t.mock.timers.reset();
  }
});

// Holds incantation C137.
test('C137: a pair that ends while the room is open is served no more, and the notice comes', async t => {
  const { access, port, held, check, says } = await open(t);
  held.now = GOOD.endsAt + 1000;
  assert.ok(await fails(ask(port, '/voice', byName)));
  assert.deepEqual(says(), ['The certificate for {name} has ended, so the app on the phone does not open.']);
  assert.deepEqual([access.status().link, access.status().certificate], [`https://${ADDRESS}:${port}/`, 'fallback'], 'at once, with the address in its place');
  await check();
  assert.deepEqual([access.status().why, access.listening()], ['expired', undefined], 'this computer’s own has ended too');
});

// Holds incantation C137.
test('C137: once the pair has ended, new files that cannot be used say why', async t => {
  const { access, held, put, files, check, says } = await open(t, { own: { ...CERT, endsAt: GOOD.endsAt + 90 * 24 * 3600 * 1000 } });
  held.now = GOOD.endsAt + 1000;
  await check(2);
  assert.deepEqual(says(), ['The certificate for {name} has ended, so the app on the phone does not open.'], 'the same files');
  const [one, other] = [await authority.issue(NAME, { days: 200 }), await authority.issue(NAME)];
  put({ cert: one.cert, key: other.key });
  await check(2);
  assert.deepEqual(says(), [`The certificate for {name} could not be used: ${OWN_PAIR_SAYS.key}. Phones cannot join by that name.`]);
  rmSync(files.key);
  await check();
  assert.deepEqual(says(), [`The certificate for {name} could not be used: ${OWN_PAIR_SAYS.files}. Phones cannot join by that name.`]);
  put(one);
  await check();
  assert.deepEqual([says(), access.status().certificate], [[], 'name']);
});

// Holds incantation C137.
test('C137: the notice that nothing renewed the certificate comes under a quarter of its life, whatever that life is', async t => {
  for (const days of [90, 45, 6]) {
    for (const [share, isSaid] of [[0.74, false], [0.76, true]] as const) {
      const pair = await authority.issue(NAME, { days, over: days * share });
      const { access, port, says } = await open(t, { pair });
      const day = new Date(pair.endsAt).toISOString().slice(0, 10);
      assert.deepEqual(says(), isSaid ? [`The certificate for {name} ends on ${day} and was not renewed.`] : [], `${days} days, ${share}`);
      assert.equal(access.status().link, `https://${NAME}:${port}/`, 'it works as before');
      t.mock.timers.reset();
    }
  }
});

// Holds incantation C138.
test('C138: a wrong entry and a settings file that does not parse each say so, and a half-saved file keeps the last good name', async t => {
  const { access, port, set, entry, check, says } = await open(t);
  set(entry.slice(0, -4));
  await check();
  assert.deepEqual(says(), ["Brigade's settings file is not valid JSON, so its settings are not used."]);
  assert.equal(access.status().link, `https://${NAME}:${port}/`);
  set(JSON.stringify({ phoneName: { name: NAME, certificate: 'own.crt', key: 'own.key' } }));
  await check();
  assert.deepEqual(says(), ["phoneName in Brigade's settings is not usable: its certificate."]);
  assert.equal(access.status().link, `https://${ADDRESS}:${port}/`);
  set(entry);
  await check();
  assert.deepEqual([says(), access.status().link], [[], `https://${NAME}:${port}/`]);
});

// Holds incantation C138.
test('C138: the name is one full DNS name in lower case, and both paths are absolute', () => {
  const folder = join(work, 'entries');
  mkdirSync(folder);
  const read = (phoneName: unknown) => {
    writeFileSync(join(folder, 'settings.json'), JSON.stringify({ phoneName }));
    return readPhoneName(folder);
  };
  const [certificate, key] = [join(folder, 'a.crt'), join(folder, 'a.key')];
  assert.deepEqual(read({ name: NAME, certificate, key }), { entry: { name: NAME, certificate, key } });
  for (const name of [undefined, 7, '', 'brigade', 'Brigade.example.com', '*.example.com', `${NAME}:8443`, `https://${NAME}`, `${NAME}.`, '192.168.1.23', '10.1', 'localhost', 'pc.localhost', 'testpc.local', 'a..example.com', '-a.example.com', `${'a'.repeat(60)}.example.com`]) assert.deepEqual(read({ name, certificate, key }), { wrong: 'name' }, String(name));
  assert.deepEqual(read({ name: NAME, certificate: 'a.crt', key }), { wrong: 'certificate' });
  assert.deepEqual(read({ name: NAME, certificate, key: 7 }), { wrong: 'key' });
  for (const bad of ['text', 7, []]) assert.deepEqual(read(bad), { wrong: 'name' });
  assert.deepEqual(read(null), {});
  writeFileSync(join(folder, 'settings.json'), `\uFEFF${JSON.stringify({ phonePort: 47000, phoneName: { name: NAME, certificate, key } })}`);
  assert.deepEqual([readPhoneName(folder).hasOwnProperty('entry'), readSettings(folder).phonePort], [true, 47000], 'a mark that a Windows editor writes first');
});

// Holds incantation C139.
test('C139: a good name keeps the room open while this computer’s own certificate is refused, and only the address fails until a renewal', async t => {
  const { access, port, held, check, says } = await open(t, { own: 'other' });
  const phone = keysOf(await joinBy(port, access.joinCode(), byName));
  const { json } = await post(port, '/ticket', { ...byName, ...phone });
  const { status, socket } = await upgrade(port, { ...byName, host: `${NAME}:${port}`, ticket: json.ticket, cookie: phone.cookie });
  assert.equal(status, 101);
  await check(3);
  assert.equal(socket.destroyed, false);
  assert.deepEqual(says(), ['Phones cannot join by address until the certificate is renewed.']);
  assert.deepEqual([access.status().why, access.status().link], [undefined, `https://${NAME}:${port}/`]);
  assert.ok(await fails(ask(port, '/voice')));
  await access.renew();
  assert.equal(held.made, 1);
  assert.deepEqual(says(), []);
  assert.deepEqual([(await ask(port, '/voice')).status, (await ask(port, '/voice', byName)).status], [200, 200]);
});

// Holds incantation C140.
test('C140: the link takes the name only while it leads here, and a name that leads elsewhere or nowhere says so', async t => {
  const { access, port, held, check, says } = await open(t);
  assert.equal(access.status().link, `https://${NAME}:${port}/`);
  const looked = held.looked;
  await check(2);
  assert.equal(held.looked, looked, 'a name that leads here is not asked again');
  for (const lookup of [async () => ['192.0.2.7'], async () => [ADDRESS, '192.0.2.7'], async () => [], async () => Promise.reject(new Error('ENOTFOUND'))]) {
    t.mock.timers.reset();
    const away = await open(t, { lookup });
    assert.deepEqual([away.access.status().link, away.access.status().certificate, away.says()], [`https://${ADDRESS}:${away.port}/`, 'elsewhere', ['{name} does not lead to this computer.']]);
    assert.ok(!JSON.stringify(away.access.status()).includes('192.0.2.7'), 'no address from the answer');
    assert.equal((await ask(away.port, '/voice', byName)).status, 200, 'it never stops the room');
  }
});

// Holds incantation C140.
test('C140: a name that led elsewhere is asked again at each check, and takes the link when it leads here', async t => {
  const wrong = { isHere: false };
  const { access, port, check, says } = await open(t, { lookup: async () => (wrong.isHere ? [ADDRESS] : []) });
  assert.equal(says().length, 1);
  wrong.isHere = true;
  await check();
  await wait(() => access.status().link === `https://${NAME}:${port}/`, 'the link takes the name');
  assert.deepEqual(says(), []);
});

// Holds incantation C140.
test('C140: an answer counts only for the name and the address it was asked about', async t => {
  const answers: ((addresses: string[]) => void)[] = [];
  const { access, port, held, check } = await open(t, { lookup: () => new Promise<string[]>(done => answers.push(done)), isOn: false });
  const turnedOn = access.on();
  await wait(() => answers.length === 1, 'the name is asked about');
  // A Mac has no such address, so the room listens nowhere there meanwhile.
  held.address = '127.0.0.2';
  await check();
  answers[0]!([ADDRESS]);
  await wait(() => answers.length === 2, 'it is asked about again');
  assert.notEqual(access.status().certificate, 'name');
  held.address = ADDRESS;
  await check();
  answers[1]!(['127.0.0.2']);
  await wait(() => answers.length === 3, 'and again');
  assert.deepEqual([access.status().link, access.status().certificate], [`https://${ADDRESS}:${port}/`, 'elsewhere']);
  answers[2]!([ADDRESS]);
  await turnedOn;
  await wait(() => access.status().link === `https://${NAME}:${port}/`, 'the answer for the address of now counts');
});

// Holds incantation C140.
test('C140: a lookup that never answers does not hold up off', async t => {
  const { access } = await open(t, { lookup: () => new Promise<string[]>(() => {}), isOn: false });
  const turnedOn = access.on();
  const status = await access.off();
  assert.equal(status.isOn, false);
  await turnedOn;
  assert.equal(access.listening(), undefined);
});

// Holds incantation C141.
test('C141: a code counts only on the way that its link uses, and a change of way makes a new one', async t => {
  const { access, port, set, entry, check } = await open(t);
  const first = access.joinCode();
  assert.deepEqual((await joinBy(port, first)).json, { refused: PHONE_SAYS.code }, 'the name’s code by the address');
  set('{}');
  await check();
  const second = access.joinCode();
  assert.notEqual(second, first);
  assert.deepEqual((await joinBy(port, first)).json, { refused: PHONE_SAYS.code });
  assert.ok((await joinBy(port, second)).json.key);
  set(entry);
  await check();
  const third = access.joinCode();
  assert.notEqual(third, second);
  assert.deepEqual((await joinBy(port, second, byName)).json, { refused: PHONE_SAYS.code }, 'a code seen at the warning by the name');
  assert.ok((await joinBy(port, third, byName)).json.key);
});

// Holds incantation C141.
test('C141: a key counts only on the way its phone joined by, and a record that names none joined by address', async t => {
  const { access, port, folder, set, entry, check } = await open(t);
  const named = keysOf(await joinBy(port, access.joinCode(), byName));
  set('{}');
  await check();
  const plain = keysOf(await joinBy(port, access.joinCode()));
  set(entry);
  await check();
  assert.deepEqual(access.status().phones.map(({ way }) => way), ['name', 'address']);
  assert.deepEqual(JSON.parse(readFileSync(join(folder, 'phones.json'), 'utf8')).map((phone: { byName?: string }) => phone.byName), [NAME, undefined]);
  assert.equal((await post(port, '/call', { ...byName, ...named })).status, 200);
  assert.equal((await post(port, '/call', named)).status, 401);
  assert.equal((await post(port, '/call', plain)).status, 200);
  assert.equal((await post(port, '/call', { ...byName, ...plain })).status, 401);
  // A ticket got by the name opens no socket by the address.
  const { json } = await post(port, '/ticket', { ...byName, ...named });
  assert.equal((await upgrade(port, { servername: `${PC}.local`, host: `${ADDRESS}:${port}`, ticket: json.ticket, cookie: named.cookie })).status, 401);
  assert.deepEqual(openPhoneStore(folder).list().map(({ byName }) => byName), [NAME, undefined]);
});

// Holds incantation C141.
// Holds incantation C184.
test("C184: where the name of the owner's own is this computer's Tailscale name too, a key and a ticket still count on their own way alone", async t => {
  const route = routeStandIn(NAME);
  const { access, port } = await open(t, { tailscale: route.open });
  await access.away({ name: NAME });
  const phone = keysOf(await joinBy(port, access.joinCode(), byName));
  const { json } = await post(port, '/ticket', { ...byName, ...phone });
  const host = `${NAME}:${port}`;
  const headers = { Host: host, 'X-Forwarded-For': '100.64.0.7', Origin: `https://${host}`, Cookie: `${COOKIE}=${phone.cookie}` };
  const statusOf = (request: http.ClientRequest) => new Promise<number>((done, failed) => {
    const answered = (response: http.IncomingMessage) => (response.destroy(), done(response.statusCode!));
    request.on('response', answered).on('upgrade', answered).on('error', failed).end(request.method === 'POST' ? '{}' : undefined);
  });
  const overTailscale = (path: string, method: string, more: http.OutgoingHttpHeaders) => statusOf(http.request({ host: ADDRESS, port: route.held.inside, path, method, agent: false, headers: { ...headers, ...more } }));
  assert.equal(await overTailscale('/call', 'POST', { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json', [KEY_HEADER]: phone.key }), 401);
  assert.equal(await overTailscale('/socket', 'GET', { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Key': randomBytes(16).toString('base64'), 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Protocol': json.ticket }), 401);
  const { json: again } = await post(port, '/ticket', { ...byName, ...phone });
  assert.equal((await upgrade(port, { ...byName, host, ticket: again.ticket, cookie: phone.cookie })).status, 101, 'its own way');
});

test('C141: another name in the settings has a new code, and takes no code and no key of the old one', async t => {
  const { access, port, folder, files, set, entry, check } = await open(t);
  const old = access.joinCode();
  const phone = keysOf(await joinBy(port, old, byName));
  const two = await authority.issue('two.example.com');
  const paths = { certificate: join(folder, 'two.crt'), key: join(folder, 'two.key') };
  writeFileSync(paths.certificate, two.cert);
  writeFileSync(paths.key, two.key);
  set(JSON.stringify({ phoneName: { name: 'two.example.com', ...paths } }));
  await check();
  await wait(() => access.status().link === `https://two.example.com:${port}/`, 'the link takes the new name');
  const byTwo = { servername: 'two.example.com', host: `two.example.com:${port}` };
  assert.notEqual(access.joinCode(), old);
  assert.deepEqual((await joinBy(port, old, byTwo)).json, { refused: PHONE_SAYS.code });
  assert.equal((await post(port, '/call', { ...byTwo, ...phone })).status, 401);
  assert.ok(existsSync(files.key));
  set(entry);
  await check();
  assert.equal((await post(port, '/call', { ...byName, ...phone })).status, 200, 'at its own name it still counts');
});

const HOME: PhonePlace = { interface: 'en0', address: ADDRESS, prefix: 24, router: '192.0.2.1', hardware: '0a:1b:2c:3d:4e:5f' };
const offWindows = { oneNetwork: true, place: HOME } as const;

/** Joins a phone by the name and one by the address. */
async function both({ access, port, set, entry, check }: Awaited<ReturnType<typeof open>>) {
  const named = keysOf(await joinBy(port, access.joinCode(), byName));
  set('{}');
  await check();
  const plain = keysOf(await joinBy(port, access.joinCode()));
  set(entry);
  await check();
  assert.deepEqual(access.status().phones.map(({ way }) => way), ['name', 'address']);
  return { named, plain };
}
const waysIn = (folder: string) => openPhoneStore(folder).list().map(({ byName }) => byName);

// Holds incantation C70, incantation C145.
test('C145: where the room holds to one network, a phone that joined by name stays joined over off, on and another network, and one that joined by address does not', async t => {
  const room = await open(t, offWindows);
  const { access, port, folder, held } = room;
  const first = await both(room);
  assert.deepEqual((await access.off()).phones.map(({ way }) => way), ['name'], 'the answer to off says who stays');
  assert.deepEqual(waysIn(folder), [NAME]);
  await access.on();
  assert.equal((await post(port, '/call', { ...byName, ...first.named })).status, 200);
  assert.equal((await post(port, '/call', first.plain)).status, 401);
  const code = access.joinCode();
  // Turned on again at another network, with no off between.
  held.place = { ...HOME, router: '192.0.2.9' };
  await access.on();
  assert.notEqual(access.joinCode(), code);
  assert.deepEqual(waysIn(folder), [NAME]);
  assert.equal((await post(port, '/call', { ...byName, ...first.named })).status, 200);
  await access.erase();
  assert.deepEqual(waysIn(folder), [], 'erase forgets every phone');
});

// Holds incantation C72, incantation C145.
test('C145: it stays joined over a restart and a crash too, until 90 days unused', async t => {
  const room = await open(t, offWindows);
  const { access, folder, held } = room;
  const { named } = await both(room);
  access.close();
  assert.deepEqual(waysIn(folder), [NAME], 'the end of the host');
  const isKnown = async ({ port }: { port: number }) => (await post(port, '/call', { ...byName, ...named })).status === 200;
  t.mock.timers.reset();
  const second = await open(t, { ...offWindows, folder });
  assert.ok(await isKnown(second));
  second.access.close();
  // A crash leaves both kinds in the file.
  openPhoneStore(folder).join('Sam', 'Pixel', ADDRESS, held.now);
  assert.deepEqual(waysIn(folder), [NAME, undefined]);
  t.mock.timers.reset();
  const third = await open(t, { ...offWindows, folder, isOn: false });
  assert.deepEqual(waysIn(folder), [NAME]);
  assert.equal(third.access.status().isOn, false, 'the room itself never opens by a restart');
  await third.access.on();
  assert.ok(await isKnown(third));
  third.held.now += UNUSED_MS + 1000;
  await third.access.off();
  assert.deepEqual(waysIn(folder), []);
});

// Holds incantation C145.
test('C145: a phone removed or erased at one host does not come back from the memory of the other, when that one ends or is turned on', async t => {
  for (const drop of ['disconnect', 'erase'] as const) {
    for (const act of ['close', 'on'] as const) {
      const one = await open(t, offWindows);
      await joinBy(one.port, one.access.joinCode(), byName);
      await one.access.off();
      t.mock.timers.reset();
      const other = await open(t, { ...offWindows, folder: one.folder, isOn: false });
      if (drop === 'erase') await one.access.erase();
      else assert.equal(one.access.disconnect(one.access.status().phones[0]!.id), true);
      // One that joined since then stays.
      openPhoneStore(one.folder).join('Sam', 'Pixel', ADDRESS, one.held.now, { byName: NAME });
      assert.equal(other.access.status().phones.length, 1, 'the other host still has the old list');
      await other.access[act]();
      assert.deepEqual(openPhoneStore(one.folder).list().map(({ person }) => person), ['Sam'], `${drop}, ${act}`);
      t.mock.timers.reset();
    }
  }
});

// Holds incantation C145.
test('C145: a list that does not read is told of when it held a phone by name, until off, and goes in silence when it held none', async t => {
  for (const [half, isTold] of [[`[{"byName":"${NAME}","id":`, true], ['[{"id":', false]] as const) {
    const folder = join(work, String(places++));
    mkdirSync(folder);
    writeFileSync(join(folder, 'phones.json'), half);
    const { access } = await open(t, { ...offWindows, folder });
    assert.equal(access.status().isListLost, isTold || undefined);
    await access.off();
    assert.ok(!existsSync(join(folder, 'phones.json.bad')));
    assert.equal(access.status().isListLost, undefined);
    t.mock.timers.reset();
  }
});

// Holds brigade-panel C182.
test('C182: the page says only what stops the app on the phone, and nothing while another host holds the room', () => {
  const notices = [OWN_NAME_SAYS.ended, OWN_NAME_SAYS.elsewhere, OWN_NAME_SAYS.address];
  assert.deepEqual(pageNotices({ notices }), [{ text: "The certificate for the phone room's own name has ended, so the app on the phone does not open.", next: OWN_NAME_SAYS.ended.next }]);
  assert.deepEqual(pageNotices({ notices, why: 'host' }), []);
  // GRIM-833: a renewal that failed stands there too.
  const next = 'Press Renew certificate again, or type /incantation phone renew.';
  assert.deepEqual(pageNotices({ notices: [OWN_NAME_SAYS.kept, OWN_NAME_SAYS.unmade] }), [{ text: 'The certificate was not renewed. The old one is still in use.', next }, { text: 'The certificate was not renewed.', next }]);
});

// Holds incantation C142.
test('C142: an erase before the room was ever on names what stays', async t => {
  const { access, files } = await open(t, { isOn: false });
  assert.equal((await access.erase()).ownName, NAME);
  assert.ok(existsSync(files.key));
});

// Holds incantation C142.
test('C142: renew and erase leave the person’s own files and the entry, and no file of the room holds the code', async t => {
  const { access, port, folder, files, held } = await open(t);
  await joinBy(port, access.joinCode(), byName);
  const before = [files.certificate, files.key, join(folder, 'settings.json')].map(path => readFileSync(path, 'utf8'));
  await access.renew();
  assert.deepEqual([held.made, access.status().link], [1, `https://${NAME}:${port}/`]);
  for (const file of readdirSync(folder)) assert.ok(!readFileSync(join(folder, file), 'utf8').includes(access.joinCode()!), file);
  await access.erase();
  assert.deepEqual([held.erased, access.status().isOn, existsSync(join(folder, 'phones.json'))], [1, false, false]);
  assert.deepEqual([files.certificate, files.key, join(folder, 'settings.json')].map(path => readFileSync(path, 'utf8')), before);
});

// Holds incantation C135, incantation C143.
test('C135: the voice server of Codex or Antigravity reads the same entry, serves the name and shows its notices', async () => {
  const folder = join(work, String(places++));
  mkdirSync(folder);
  const files = { certificate: join(folder, 'own.crt'), key: join(folder, 'own.key') };
  const old = await authority.issue(NAME, { days: 90, over: 80 });
  writeFileSync(files.certificate, old.cert);
  writeFileSync(files.key, old.key);
  writeFileSync(join(folder, 'settings.json'), JSON.stringify({ phoneName: { name: NAME, ...files } }));
  const port = await freePort();
  const { newCode, readNetwork, interfaces, certificate } = roomOptions;
  const room = openRoom({
    ws: WS, depsDir: DEPS, home: folder, folder, port, at: () => undefined, voice: () => ({ isOn: () => true, view: () => ({}) }), chatName: () => 'Wisp', changed: () => {}, failed: () => {},
    phone: { newCode, readNetwork, interfaces, certificate, oneNetwork: false, ownName: { roots: [authority.root], lookup: async () => [ADDRESS] } },
  } as unknown as Parameters<typeof openRoom>[0]);
  try {
    const on = (await room.multiplayer({ isOn: true })) as { link?: string; certificate?: string; hasName?: boolean; notices?: { text: string }[] };
    assert.deepEqual([on.link, on.certificate, on.hasName], [`https://${NAME}:${port}/`, 'name', true]);
    assert.match(on.notices![0]!.text, /^The certificate for brigade\.example\.com ends on \d{4}-\d\d-\d\d and was not renewed\.$/);
    assert.equal((await ask(port, '/voice', byName)).peer, NAME);
  } finally {
    await room.close();
  }
});

// Holds incantation C143, incantation C144, brigade-panel C182.
test("C144: the service's page and its typed on and link name the owner's name; the page says that its certificate ends, and no model's answer of the panel and no notice in another reply does", async () => {
  const folder = join(work, `service-${places++}`);
  mkdirSync(join(folder, '.grimoire', 'incantation', 'run'), { recursive: true });
  const place = { folder, address: process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-name-${process.pid}-${places}` : join(folder, 's') };
  const files = { certificate: join(folder, 'own.crt'), key: join(folder, 'own.key') };
  const old = await authority.issue(NAME, { days: 90, over: 80 });
  writeFileSync(files.certificate, old.cert);
  writeFileSync(files.key, old.key);
  writeFileSync(join(folder, 'settings.json'), JSON.stringify({ phoneName: { name: NAME, ...files } }));
  const port = await freePort();
  const config = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = work;
  const inBrowser = browser();
  const service = await startService({ place, version: '0.0.1', settings: { ...DEFAULTS, phonePort: port }, home: folder, web: inBrowser.web, phone: { ...roomOptions, ownName: { roots: [authority.root], lookup: async () => [ADDRESS] } } });
  const who = await connect(place, { folder: work, paneKey: 1 });
  const chat = await connect(place, { folder: work });
  try {
    const mod = await modOf(who, work);
    const on = await mod({ on: {} });
    assert.deepEqual([on.ownName, on.link], [NAME, `https://${NAME}:${port}/`]);
    const ends = (name: string) => `The certificate for ${name} ends on ${new Date(old.endsAt).toISOString().slice(0, 10)} and was not renewed.`;
    assert.equal(on.notices[0].text, ends(NAME));
    const listed = await mod({ status: {} });
    assert.equal(listed.ownName, "the phone room's own name");
    assert.equal(listed.notices[0].text, ends("the phone room's own name"));

    const lead = '0b8f2c1e-0000-4000-8000-000000000003';
    await chat.ask('initialize', { capabilities: { extensions: { 'com.google.antigravity/ui': {} } } });
    const inChat = (name: string, isModel: boolean) => chat.ask('tools/call', { _meta: { 'antigravity.google/conversation_id': lead, ...(isModel ? { 'antigravity.google/root_conversation_id': lead } : {}) }, name, arguments: {} });
    await inChat('panel_open_browser', false);
    const pc = await inBrowser.signIn();
    const { data } = await pc.call('panel_room');
    assert.deepEqual([data.hasName, data.certificate, data.notices.length], [true, 'name', 1]);
    assert.equal(data.notices[0].text, ends(NAME));
    // The Brigade page says it with the popup closed, in a browser and in the app.
    for (const page of [await pc.snapshot(), await inChat('panel_snapshot', false)]) {
      const drawn = JSON.stringify(page);
      assert.ok(drawn.includes(`"roomNotices":${JSON.stringify([{ text: ends("the phone room's own name"), next: data.notices[0].next }])}`));
      assert.equal(drawn.split(NAME).length, 1, 'the page leaves the name out');
    }
    const seen = JSON.stringify([...(await Promise.all(['panel_room', 'panel_snapshot', 'view', 'status', 'read_autonomy'].map(name => inChat(name, true))))]);
    for (const own of [NAME, 'own.crt', 'was not renewed']) assert.ok(!seen.includes(own), own);
    const erased = await mod({ erase: {} });
    assert.ok(erased.ownName);
    assert.ok(existsSync(files.key));
  } finally {
    who.close?.();
    chat.close?.();
    await service!.close();
    if (config === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = config;
  }
});
