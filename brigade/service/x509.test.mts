// The certificate that Node makes and keeps in memory (docs/spec/incantation/03-modules.md), and the phone
// listener that serves it over real TLS on 127.0.0.1. Every key here is made in the test and left in memory.

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { X509Certificate, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import tlsClient from 'node:tls';
import { openPhoneCertificate } from './phone-certificate.ts';
import { openMemoryCertificate } from './phone-memory-certificate.ts';
import { openPhoneAccess } from './phone.ts';
import { makeCertificate } from './x509.ts';
import type { Certificate } from './room-door.ts';
import { loadBrigadeDeps } from './deps.ts';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { comes } from './wait.mts';

const ADDRESS = '127.0.0.1';
const HOUR = 3600 * 1000;
const folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'gx-')));
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
/** The folder of the pinned packages, where @peculiar/x509 is. */
const { dir: DEPS, ws: WS } = await loadBrigadeDeps();


/** One DER element at `at`: its tag, and where its contents start and end. */
function derAt(der: Buffer, at: number) {
  const tag = der[at];
  let length = der[at + 1];
  let start = at + 2;
  if (length & 0x80) {
    const bytes = length & 0x7f;
    length = 0;
    for (let i = 0; i < bytes; i++) length = length * 256 + der[start + i];
    start += bytes;
  }
  return { tag, start, end: start + length };
}

/** A certificate that is there. */
type Loaded = { tls: { cert: string; key: string }; endsAt: number; sha256: string };

/** The children of the DER element `outer`. */
function derChildren(der: Buffer, outer: { start: number; end: number }) {
  const out: ReturnType<typeof derAt>[] = [];
  for (let at = outer.start; at < outer.end; at = out[out.length - 1].end) out.push(derAt(der, at));
  return out;
}

/** The dotted OID of each extension in a certificate's DER, in order. */
function extensionIds(der: Buffer) {
  const tbs = derChildren(der, derAt(der, 0))[0];
  const tagged = derChildren(der, tbs).find(child => child.tag === 0xa3);
  return derChildren(der, derChildren(der, tagged!)[0]).map(extension => {
    const oid = derChildren(der, extension)[0];
    const bytes = der.subarray(oid.start, oid.end);
    const parts = [Math.floor(bytes[0] / 40), bytes[0] % 40];
    for (let i = 1, value = 0; i < bytes.length; i++) {
      value = value * 128 + (bytes[i] & 0x7f);
      if (!(bytes[i] & 0x80)) (parts.push(value), (value = 0));
    }
    return parts.join('.');
  });
}

test('the certificate parses, verifies with its own key and is for the one address, with the dates and uses it should have', async () => {
  const now = Date.UTC(2030, 0, 31, 23, 30, 15, 250);
  const made = await makeCertificate('192.168.1.23', DEPS, { now });
  const read = new X509Certificate(made.cert);
  assert.ok(read.verify(read.publicKey));
  assert.equal(read.publicKey.asymmetricKeyDetails!.namedCurve, 'prime256v1');
  assert.equal(read.checkIP('192.168.1.23'), '192.168.1.23');
  assert.equal(read.checkIP('192.168.1.24'), undefined);
  // Every device that connects can read these: no name of this computer is among them.
  assert.equal(read.subject, 'CN=grimoire');
  assert.equal(read.issuer, 'CN=grimoire');
  assert.equal(read.subjectAltName, 'IP Address:192.168.1.23');
  // Node gives the Extended Key Usage under this name: serverAuth alone.
  assert.deepEqual(read.keyUsage, ['1.3.6.1.5.5.7.3.1']);
  // Key Usage, critical, digitalSignature alone.
  assert.ok(read.raw.includes(Buffer.from('300e0603551d0f0101ff040403020780', 'hex')));
  // Those three extensions and no other, of any OID: walk the DER to the [3] extensions list and read each one's OID.
  assert.deepEqual(extensionIds(read.raw).sort(), ['2.5.29.15', '2.5.29.17', '2.5.29.37'], 'Key Usage, Subject Alternative Name, Extended Key Usage');
  // What the caller keeps: four plain values, and no key object.
  assert.deepEqual(Object.keys(made).sort(), ['cert', 'endsAt', 'key', 'sha256']);
  assert.ok(Object.values(made).every(value => typeof value === 'string' || typeof value === 'number'));
  assert.equal(Date.parse(read.validFrom), Date.UTC(2030, 0, 31, 22, 30, 15));
  assert.equal(Date.parse(read.validTo), Date.UTC(2030, 0, 31, 22, 30, 15) + 397 * 24 * HOUR);
  assert.equal(made.endsAt, Date.parse(read.validTo));
  assert.equal(made.sha256, read.fingerprint256.replaceAll(':', '').toLowerCase());
});

test('the serial is positive and in its shortest form for random bytes that start with 00 and with ff', async () => {
  // The version, then the serial's tag: the length and the number follow.
  const before = Buffer.from('a00302010202', 'hex');
  for (const start of [[0x00], [0xff], [0x00, 0x00, 0x7f], [0x00, 0x80], new Array(16).fill(0x00), new Array(16).fill(0xff)]) {
    const random = Buffer.concat([Buffer.from(start), randomBytes(16)]).subarray(0, 16);
    const { raw } = new X509Certificate((await makeCertificate(ADDRESS, DEPS, { random })).cert);
    const at = raw.indexOf(before) + before.length;
    const serial = raw.subarray(at + 1, at + 1 + raw[at]);
    // Sixteen random bytes, and a 00 before them when the first is 80 or more: within RFC 5280's 20.
    assert.ok(serial.length >= 1 && serial.length <= 17, `${serial.length} bytes`);
    assert.ok(serial[0] < 0x80, 'not negative');
    assert.ok(serial.some(byte => byte !== 0), 'not zero');
    assert.ok(serial.length === 1 || serial[0] !== 0 || serial[1] >= 0x80, 'no byte that could be left out');
  }
});

test('a certificate made in 2049 ends in 2050, not in 1950: past 2049 its dates are GeneralizedTime', async () => {
  const now = Date.UTC(2049, 5, 1);
  const made = await makeCertificate(ADDRESS, DEPS, { now });
  const { validTo } = new X509Certificate(made.cert);
  assert.equal(new Date(validTo).getTime(), made.endsAt);
  assert.equal(new Date(made.endsAt).getUTCFullYear(), 2050);
});

test('a malformed address makes no certificate, so none names another address', async () => {
  for (const address of ['256.1.1.1', '1.2.3', '10.0.0.1x']) {
    await assert.rejects(makeCertificate(address, DEPS), undefined as unknown as Error, address);
  }
});

test('the form in memory has none until it makes one, gives that one until it makes another, and forgets it', async () => {
  const certificate = openMemoryCertificate({ depsDir: DEPS });
  const network = { address: '192.168.1.23' };
  assert.deepEqual(await certificate.load(network), { refused: 'none' });
  assert.equal(await certificate.make(network), true);
  const first = await certificate.load(network) as Loaded;
  assert.equal((await certificate.load(network) as Loaded).sha256, first.sha256);
  assert.equal(await certificate.make(network), true);
  const second = await certificate.load(network) as Loaded;
  assert.notEqual(second.sha256, first.sha256);
  assert.notEqual(second.tls.key, first.tls.key);
  // A browser can refuse a second certificate with the same issuer and serial outright.
  assert.notEqual(new X509Certificate(second.tls.cert).serialNumber, new X509Certificate(first.tls.cert).serialNumber);
  // One that is kept is checked again for the address of now.
  assert.deepEqual(await certificate.load({ address: '192.168.1.24' }), { refused: 'failed' });
  certificate.erase();
  assert.deepEqual(await certificate.load(network), { refused: 'none' });
});

test('the Windows form makes no certificate without a name', async () => {
  let runs = 0;
  const certificate = openPhoneCertificate(join(folder, 'windows'), () => { runs++; throw new Error('not here'); });
  assert.equal(await certificate.make({ address: '192.168.1.23' }), false);
  assert.equal(runs, 0);
});

/** The phone listener on a free port of 127.0.0.1, with this certificate and a network that has no name. */
async function serve(certificate: Certificate) {
  const probe = net.createServer().listen(0, ADDRESS);
  await new Promise(done => probe.once('listening', done));
  const { port } = probe.address() as net.AddressInfo;
  await new Promise(done => probe.close(done));
  const access = openPhoneAccess({
    ws: WS,
    folder, port, certificate, keepsSwitch: false,
    readNetwork: async () => ({ address: ADDRESS }),
    interfaces: () => 'a',
    page: { html: '<!doctype html><title>phone</title>', policy: "default-src 'none'" },
    answerPage: async () => ({}),
  });
  return { access, port };
}

test('one that fails a check is not served, and the reason is `certificate`', async () => {
  const good = await makeCertificate(ADDRESS, DEPS);
  const other = await makeCertificate(ADDRESS, DEPS);
  // Its last byte is the signature's.
  const forged = Buffer.from(new X509Certificate(good.cert).raw);
  forged[forged.length - 1] ^= 1;
  const bad = {
    'no certificate': () => ({ ...good, cert: 'none' }),
    'a signature that is not its own': () => ({ ...good, cert: `-----BEGIN CERTIFICATE-----\n${forged.toString('base64')}\n-----END CERTIFICATE-----\n` }),
    "another one's key": () => ({ ...good, key: other.key }),
    'another address': () => makeCertificate('192.168.1.24', DEPS),
    'a maker that throws': () => { throw new Error('no key'); },
  };
  for (const [what, make] of Object.entries(bad)) {
    const { access } = await serve(openMemoryCertificate({ depsDir: DEPS, create: make }));
    try {
      const status = await access.on();
      assert.equal(status.why, 'certificate', what);
      assert.equal(access.listening(), undefined, what);
    } finally {
      access.close();
    }
  }
});

test('a TLS client that trusts it alone completes a handshake with the listener, which takes the address alone as its host', async () => {
  const certificate = openMemoryCertificate({ depsDir: DEPS });
  const { access, port } = await serve(certificate);
  try {
    const status = await access.on();
    assert.equal(status.why, undefined);
    const seen: any[] = [];
    const { tls, sha256 } = await certificate.load({ address: ADDRESS }) as Loaded;
    const get = (host: string) => new Promise<{ status: number; text: string }>((done, failed) => {
      const socket = tlsClient.connect({ host: ADDRESS, port, ca: tls.cert }, () => socket.write(`GET / HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`));
      let text = '';
      socket.on('data', part => (text += part));
      socket.on('error', failed);
      socket.on('end', () => done({ status: Number(text.split(' ')[1]), text }));
      socket.once('secureConnect', () => seen.push({ authorized: socket.authorized, sha256: socket.getPeerX509Certificate()!.fingerprint256.replaceAll(':', '').toLowerCase() }));
    });
    const page = await get(`${ADDRESS}:${port}`);
    assert.equal(page.status, 200);
    assert.deepEqual(seen, [{ authorized: true, sha256 }]);
    assert.equal((await get(`undefined.local:${port}`)).status, 403);
    // The key is not in the status, the page's reply or a file of the room's folder.
    const key = tls.key.split('\n')[1];
    assert.ok(!JSON.stringify(status).includes(key));
    assert.ok(!page.text.includes(key));
    for (const file of readdirSync(folder)) assert.ok(!readFileSync(join(folder, file), 'utf8').includes(key), file);
  } finally {
    access.close();
  }
});

test('the X.509 package and its global Reflect patch load at the first certificate made, not with the other pinned packages', async () => {
  // A process of its own, so that no other test has made one first.
  const script = `
    const { loadBrigadeDeps } = await import(${JSON.stringify(new URL('./deps.ts', import.meta.url).href)});
    const { makeCertificate } = await import(${JSON.stringify(new URL('./x509.ts', import.meta.url).href)});
    const { dir } = await loadBrigadeDeps();
    const before = typeof Reflect.getMetadata;
    await makeCertificate('127.0.0.1', dir);
    console.log(before, typeof Reflect.getMetadata);`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { env: process.env, stdio: ['ignore', 'pipe', 'inherit'] });
  let said = '';
  child.stdout.on('data', part => (said += part));
  const [code] = await comes(once(child, 'close'), 'the child process ends');
  assert.equal(code, 0);
  assert.equal(said.trim(), 'undefined function');
});
