// A self-signed ECDSA P-256 certificate made with Node alone, for the tests of the phone listener
// (phone.test.mts). Windows makes the real one (docs/spec/incantation/03-modules.md);
// this one lets the tests serve TLS on any system, the Linux container included.

import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { isIP } from 'node:net';

const der = (tag: number, ...parts: Buffer[]) => {
  const body = Buffer.concat(parts);
  const n = body.length;
  const length = n < 0x80 ? Buffer.from([n]) : n < 0x100 ? Buffer.from([0x81, n]) : Buffer.from([0x82, n >> 8, n & 0xff]);
  return Buffer.concat([Buffer.from([tag]), length, body]);
};
const seq = (...parts: Buffer[]) => der(0x30, ...parts);
const oid = (text: string) => {
  const [a, b, ...rest] = text.split('.').map(Number);
  const bytes = [a * 40 + b];
  for (const n of rest) {
    const groups = [n & 0x7f];
    for (let v = n >>> 7; v > 0; v >>>= 7) groups.unshift((v & 0x7f) | 0x80);
    bytes.push(...groups);
  }
  return der(0x06, Buffer.from(bytes));
};
const utf8 = (text: string) => der(0x0c, Buffer.from(text));
const time = (date: Date) => der(0x17, Buffer.from(date.toISOString().replace(/[-:T]/g, '').slice(2, 14) + 'Z'));
const ipBytes = (address: string) => Buffer.from(address.split('.').map(Number));

/**
 * A certificate for `names` (DNS names and IPv4 addresses), good from a day ago until `days` from now,
 * as PEM, with its key and the SHA-256 of its DER.
 */
export function fakeCertificate(names: string[], days = 30) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const algorithm = seq(oid('1.2.840.10045.4.3.2'));
  const name = seq(der(0x31, seq(oid('2.5.4.3'), utf8('grimoire test'))));
  const from = new Date(Date.now() - 24 * 3600 * 1000);
  const endsAt = new Date(Date.now() + days * 24 * 3600 * 1000);
  const alt = seq(...names.map(n => (isIP(n) === 4 ? der(0x87, ipBytes(n)) : der(0x82, Buffer.from(n)))));
  const extensions = der(0xa3, seq(seq(oid('2.5.29.17'), der(0x04, alt))));
  const tbs = seq(
    der(0xa0, der(0x02, Buffer.from([2]))),
    der(0x02, Buffer.from([0x01, ...createHash('sha256').update(String(Math.random())).digest().subarray(0, 8)])),
    algorithm,
    name,
    seq(time(from), time(endsAt)),
    name,
    publicKey.export({ type: 'spki', format: 'der' }),
    extensions,
  );
  const signature = sign('sha256', tbs, { key: privateKey, dsaEncoding: 'der' });
  const certificate = seq(tbs, algorithm, der(0x03, Buffer.from([0]), signature));
  const pem = `-----BEGIN CERTIFICATE-----\n${certificate.toString('base64').match(/.{1,64}/g)!.join('\n')}\n-----END CERTIFICATE-----\n`;
  return {
    cert: pem,
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string,
    endsAt: endsAt.getTime(),
    sha256: createHash('sha256').update(certificate).digest('hex'),
  };
}
