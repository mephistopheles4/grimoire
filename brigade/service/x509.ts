// Makes a self-signed certificate for one IPv4 address with the pinned @peculiar/x509 over Node's WebCrypto
// (docs/spec/incantation/03-modules.md). It keeps and logs nothing: the caller holds the key. The caller checks what
// it gets before it serves it.
//
// The package needs `reflect-metadata`, which adds to the global `Reflect`. Both load here, at the first certificate
// made, and not with the other pinned packages (./deps.ts): only a process that makes one loads them.

import { createHash, createPrivateKey, randomBytes, webcrypto } from 'node:crypto'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** What the caller keeps: PEM strings alone, so no key object outlives the making. */
export type Made = { cert: string; key: string; endsAt: number; sha256: string }

const HOUR_MS = 60 * 60 * 1000
const DAYS = 397
const ECDSA = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' } as const

/** The parts of @peculiar/x509 used here. */
type X509 = {
  cryptoProvider: { set(crypto: Crypto): void }
  X509CertificateGenerator: { createSelfSigned(params: object): Promise<{ rawData: ArrayBuffer; toString(format: 'pem'): string }> }
  SubjectAlternativeNameExtension: new (names: { type: 'ip'; value: string }[]) => object
  ExtendedKeyUsageExtension: new (usages: string[]) => object
  KeyUsagesExtension: new (flags: number, critical: boolean) => object
  ExtendedKeyUsage: { serverAuth: string }
  KeyUsageFlags: { digitalSignature: number }
}

/** The package, loaded once from each folder of pinned packages. */
const loaded = new Map<string, Promise<X509>>()

function x509From(depsDir: string): Promise<X509> {
  let x509 = loaded.get(depsDir)
  if (!x509) {
    const load = (...parts: string[]) => import(pathToFileURL(join(depsDir, 'node_modules', ...parts)).href)
    x509 = load('reflect-metadata', 'Reflect.js')
      .then(() => load('@peculiar', 'x509', 'build', 'index.js'))
      .then((module: X509) => {
        module.cryptoProvider.set(webcrypto as unknown as Crypto)
        return module
      })
    // A failed load is tried again at the next certificate.
    x509.catch(() => loaded.delete(depsDir))
    loaded.set(depsDir, x509)
  }
  return x509
}

/**
 * Sixteen random bytes as a serial. The first bit is cleared, so that it is not negative, and the second is set, so that it
 * is not zero and has no leading byte that DER would leave out.
 */
function serialOf(random: Buffer): string {
  const serial = Buffer.from(random)
  serial[0] = (serial[0] & 0x7f) | 0x40
  return serial.toString('hex')
}

/**
 * A new ECDSA P-256 key and its certificate, both as PEM, good from an hour ago for 397 days: `CN=grimoire`, the address
 * alone as its name, for a TLS server. `now` and `random` are here for the tests.
 */
export async function makeCertificate(address: string, depsDir: string, { now = Date.now(), random = randomBytes(16) }: { now?: number; random?: Buffer } = {}): Promise<Made> {
  const x509 = await x509From(depsDir)
  const keys = await webcrypto.subtle.generateKey(ECDSA, true, ['sign', 'verify'])
  // The certificate holds whole seconds.
  const from = Math.floor((now - HOUR_MS) / 1000) * 1000
  const endsAt = from + DAYS * 24 * HOUR_MS
  const made = await x509.X509CertificateGenerator.createSelfSigned({
    serialNumber: serialOf(random),
    name: 'CN=grimoire',
    notBefore: new Date(from),
    notAfter: new Date(endsAt),
    signingAlgorithm: ECDSA,
    keys,
    extensions: [
      // The address alone, and no name of this computer.
      new x509.SubjectAlternativeNameExtension([{ type: 'ip', value: address }]),
      new x509.ExtendedKeyUsageExtension([x509.ExtendedKeyUsage.serverAuth]),
      new x509.KeyUsagesExtension(x509.KeyUsageFlags.digitalSignature, true),
    ],
  })
  const pkcs8 = Buffer.from(await webcrypto.subtle.exportKey('pkcs8', keys.privateKey))
  return {
    cert: made.toString('pem'),
    key: createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' }).export({ type: 'pkcs8', format: 'pem' }) as string,
    endsAt,
    sha256: createHash('sha256').update(Buffer.from(made.rawData)).digest('hex'),
  }
}
