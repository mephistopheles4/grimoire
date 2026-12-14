// Makes a self-signed certificate for one IPv4 address with Node alone, which can read certificates but not
// write them (docs/spec/incantation/03-modules.md). It writes the DER of RFC 5280 by hand, for this one shape.
// It keeps and logs nothing: the caller holds the key. The caller checks what it gets before it serves it.

import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto'

export type Made = { cert: string; key: string; endsAt: number; sha256: string }

const HOUR_MS = 60 * 60 * 1000
const DAYS = 397

// DER tags.
const INTEGER = 0x02
const BIT_STRING = 0x03
const OCTET_STRING = 0x04
const OID = 0x06
const UTF8 = 0x0c
const UTC_TIME = 0x17
const SEQUENCE = 0x30
const SET = 0x31

/** One DER value. Nothing here is near the 64 KiB that two bytes of length can say. */
function der(tag: number, ...parts: Buffer[]): Buffer {
  const body = Buffer.concat(parts)
  const n = body.length
  const length = n < 0x80 ? [n] : n < 0x100 ? [0x81, n] : [0x82, n >> 8, n & 0xff]
  return Buffer.concat([Buffer.from([tag, ...length]), body])
}

const seq = (...parts: Buffer[]) => der(SEQUENCE, ...parts)
const oid = (hex: string) => der(OID, Buffer.from(hex, 'hex'))
/** `YYMMDDHHMMSSZ`, which RFC 5280 asks for up to the year 2049. */
const time = (ms: number) => der(UTC_TIME, Buffer.from(`${new Date(ms).toISOString().replace(/[-:T]/g, '').slice(2, 14)}Z`))

const ECDSA_WITH_SHA256 = seq(oid('2a8648ce3d040302')) // 1.2.840.10045.4.3.2
const NAME = seq(der(SET, seq(oid('550403'), der(UTF8, Buffer.from('grimoire'))))) // CN=grimoire
const CRITICAL = Buffer.from([0x01, 0x01, 0xff])

/**
 * Sixteen random bytes as a serial. The first bit is cleared, so that it is not negative, and the second is set, so that it
 * is not zero and has no leading byte that DER would leave out.
 */
function serialOf(random: Buffer): Buffer {
  const serial = Buffer.from(random)
  serial[0] = (serial[0] & 0x7f) | 0x40
  return serial
}

/** A new ECDSA P-256 key and its certificate, both as PEM, good from an hour ago for 397 days. `now` and `random` are here for the tests. */
export function makeCertificate(address: string, { now = Date.now(), random = randomBytes(16) }: { now?: number; random?: Buffer } = {}): Made {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  // The certificate holds whole seconds.
  const from = Math.floor((now - HOUR_MS) / 1000) * 1000
  const endsAt = from + DAYS * 24 * HOUR_MS
  const extensions = seq(
    // Subject Alternative Name: the address alone, and no name of this computer.
    seq(oid('551d11'), der(OCTET_STRING, seq(der(0x87, Buffer.from(address.split('.').map(Number)))))),
    // Extended Key Usage: serverAuth.
    seq(oid('551d25'), der(OCTET_STRING, seq(oid('2b06010505070301')))),
    // Key Usage: digitalSignature, the first bit; the other seven are unused.
    seq(oid('551d0f'), CRITICAL, der(OCTET_STRING, der(BIT_STRING, Buffer.from([7, 0x80])))),
  )
  const signed = seq(
    der(0xa0, der(INTEGER, Buffer.from([2]))), // version 3
    der(INTEGER, serialOf(random)),
    ECDSA_WITH_SHA256,
    NAME,
    seq(time(from), time(endsAt)),
    NAME,
    publicKey.export({ type: 'spki', format: 'der' }),
    der(0xa3, extensions),
  )
  const whole = seq(signed, ECDSA_WITH_SHA256, der(BIT_STRING, Buffer.from([0]), sign('sha256', signed, privateKey)))
  return {
    cert: `-----BEGIN CERTIFICATE-----\n${whole.toString('base64').replace(/.{64}(?=.)/g, '$&\n')}\n-----END CERTIFICATE-----\n`,
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string,
    endsAt,
    sha256: createHash('sha256').update(whole).digest('hex'),
  }
}
