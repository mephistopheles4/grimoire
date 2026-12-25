// The phone listener's certificate for macOS and Linux (docs/spec/incantation/03-modules.md): made in Node with the
// pinned @peculiar/x509 (./x509.ts) and kept in memory alone. The key is never in a file, a log, an answer or a command line. Both hosts of the room use it there.

import { X509Certificate, createPrivateKey } from 'node:crypto'
import type { Certificate } from './room-door.ts'
import { makeCertificate } from './x509.ts'
import type { Made } from './x509.ts'

/** Whether it parses, is signed by its own key, goes with the key kept beside it, and is for this address. */
function isGood({ cert, key }: Made, address: string): boolean {
  try {
    const read = new X509Certificate(cert)
    return read.verify(read.publicKey) && read.checkPrivateKey(createPrivateKey(key)) && read.checkIP(address) !== undefined
  } catch {
    return false
  }
}

/** `depsDir` is the folder of the pinned packages (./deps.ts); `create` is here for the tests. */
export function openMemoryCertificate({ depsDir, create = address => makeCertificate(address, depsDir) }: { depsDir: string; create?: (address: string) => Made | Promise<Made> }): Certificate {
  let kept: Made | undefined
  return {
    async load({ address }) {
      if (!kept) return { refused: 'none' }
      if (!isGood(kept, address)) return { refused: 'failed' }
      const { cert, key, endsAt, sha256 } = kept
      return { tls: { cert, key }, endsAt, sha256 }
    },
    // A new one each time, for the same address too.
    async make({ address }) {
      kept = undefined
      try {
        kept = await create(address)
        return true
      } catch {
        return false
      }
    },
    erase() {
      kept = undefined
    },
  }
}
