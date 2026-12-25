// The key that a Claude Code lead's mod signs with (brigade-service C29). The mod and the service
// both import this file: the mod has no Node, so the HMAC is worked out here
// from the plain SHA-256, and the service checks it with Node's own.
//
// The service gives the mod a random key once per connection, in the answer to
// the mod's own call, which reaches no model. The mod signs four things with it, each an
// HMAC-SHA-256 of one of the texts below: the report of its lead's state, the ask for
// its lead's snapshot, a phone act and the renewal of the key. It signs no press: a press on
// the page counts by the page's sign-in. Each text starts with a word of its own, so a signature
// of one never stands for another.

// @ts-ignore TS5097: Node needs the extension.
import { sha256Bytes, sha256Hex } from './decisions.ts'

/** The key's length in bytes, and so its hex text's in characters, twice that. */
export const KEY_BYTES = 32

/** What a report of the lead's state signs (docs/adr/0074-every-brigade-adapter-reads-one-snapshot.md): the word and the
 *  SHA-256 of the state's text. */
export const reportMessage = (digest: string): string => `report\n${digest}`

/** What the mod's ask for its lead's snapshot signs: the word and the SHA-256 of the ask's text. The answer goes to
 *  the mod alone. */
export const lookMessage = (digest: string): string => `look\n${digest}`

/** What a phone act of the mod's signs (incantation S3.3): the word, a nonce the list gave, the act and, for This is me,
 *  the phone's id. */
export const phoneMessage = (nonce: string, act: PhoneProvenAct, id = ''): string => `phone\n${nonce}\n${act}\n${id}`

/** The phone acts the service takes only with the mod's proof. The others only shut the room or take access away. */
export type PhoneProvenAct = 'on' | 'link' | 'me' | 'renew' | 'erase'

/** What a renewal proof signs after a restart of the service (brigade-service C30):
 *  the word and the nonce the list gave. */
export const renewMessage = (nonce: string): string => `renew\n${nonce}`

/** The first renewal secret of a key (brigade-service C30): an HMAC under the key, so it holds nothing the key does not, in hex. */
export const renewSecretOf = (key: Uint8Array): string => hmacSha256Hex(key, 'renew-secret')

/** The next renewal secret, which the shim and the mod each work out after a proof the shim checked (brigade-service C30):
 *  an HMAC under the old secret of the nonce, so no one who saw only the nonce and the proof can know it. */
export const nextRenewSecret = (secret: string, nonce: string): string => hmacSha256Hex(keyOf(secret) as Uint8Array, `next
${nonce}`)

/** A short tag of a key, which the list carries so the mod can tell whether the key it holds is its connection's (brigade-service C30). */
export const keyTagOf = (key: Uint8Array): string => hmacSha256Hex(key, 'key-tag').slice(0, 16)

/** The SHA-256 of an input as the service holds it, in hex. */
export const inputDigest = (input: string): string => sha256Hex(input)

const KEY_HEX = new RegExp(`^[0-9a-f]{${KEY_BYTES * 2}}$`)

/** The key's bytes from its hex text, or undefined for any other text. */
export function keyOf(hex: unknown): Uint8Array | undefined {
  if (typeof hex !== 'string' || !KEY_HEX.test(hex)) return undefined
  return Uint8Array.from({ length: KEY_BYTES }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16))
}

/** HMAC-SHA-256 (RFC 2104) of a text's UTF-8 bytes under a key of at most 64 bytes, in hex. */
export function hmacSha256Hex(key: Uint8Array, message: string): string {
  const block = new Uint8Array(64)
  block.set(key.length > 64 ? sha256Bytes(key) : key)
  const data = new TextEncoder().encode(message)
  const inner = new Uint8Array(64 + data.length)
  inner.set(block.map(x => x ^ 0x36))
  inner.set(data, 64)
  const outer = new Uint8Array(64 + 32)
  outer.set(block.map(x => x ^ 0x5c))
  outer.set(sha256Bytes(inner), 64)
  return [...sha256Bytes(outer)].map(x => x.toString(16).padStart(2, '0')).join('')
}

