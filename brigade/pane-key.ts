// The pane's key and what the pane draws of a permission request's input
// (brigade-service C29). The mod and the service
// both import this file: the mod has no Node, so the HMAC is worked out here
// from the plain SHA-256, and the service checks it with Node's own.
//
// The service gives the mod a random key once per connection, in the answer to
// the mod's own call, which reaches no model. A press never carries the key: it
// carries an HMAC-SHA-256, under the key, of the nonce the service sent with
// the request or entry, the SHA-256 of the input the pane drew, and the press's
// decision.

// @ts-ignore TS5097: Node needs the extension.
import { sha256Bytes, sha256Hex } from './decisions.ts'

/** The key's length in bytes, and so its hex text's in characters, twice that. */
export const KEY_BYTES = 32

/** What a press signs: the nonce, the SHA-256 of the input drawn, and what it decides. */
export const pressMessage = (nonce: string, digest: string, decision: string): string => `${nonce}\n${digest}\n${decision}`

/** What a Show input signs: the word, the nonce the list gave for the item, and its id. No press
 *  message starts with `show`, as a nonce is hex, so neither can stand in for the other. */
export const viewMessage = (nonce: string, id: string): string => `show\n${nonce}\n${id}`

/** What a report of the lead's state signs (docs/adr/0074-every-brigade-adapter-reads-one-snapshot.md): the word and the
 *  SHA-256 of the state's text. No press message starts with `report`, as a nonce is hex, nor a view's or a renewal's. */
export const reportMessage = (digest: string): string => `report\n${digest}`

/** What the pane's ask for its lead's snapshot signs: the word and the SHA-256 of the ask's text. The snapshot holds the inputs
 *  that wait on the owner, so it goes to the mod alone. No press message starts with `look`, as a nonce is hex, nor another one here. */
export const lookMessage = (digest: string): string => `look\n${digest}`

/** What a press on Open signs, for a chat the service has the link of: the word and the SHA-256 of what to open. It opens
 *  nothing but a link the service found itself, so the same one twice does no more than the owner's second press. */
export const openMessage = (digest: string): string => `open\n${digest}`

/** What the owner's send from the pane signs (GRIM-541): the word, a nonce the list gave, the member's id and the SHA-256 of the
 *  text. No press message starts with `send`, as a nonce is hex, nor another one here. */
export const sendMessage = (nonce: string, member: string, digest: string): string => `send\n${nonce}\n${member}\n${digest}`

/** What a press on Open in terminal or Take back signs (docs/adr/0094): the word, a nonce the list gave, the act and the member's
 *  id. Each ends a program, so it counts once. No press message starts with `terminal`, as a nonce is hex, nor another one here. */
export const terminalMessage = (nonce: string, act: TerminalAct, member: string): string => `terminal\n${nonce}\n${act}\n${member}`

export type TerminalAct = 'terminal' | 'take_back'

/** What a phone act of the mod's signs (incantation S3.3): the word, a nonce the list gave, the act and, for This is me,
 *  the phone's id. No press message starts with `phone`, as a nonce is hex, nor another one here. */
export const phoneMessage = (nonce: string, act: PhoneProvenAct, id = ''): string => `phone\n${nonce}\n${act}\n${id}`

/** The phone acts the service takes only with the mod's proof. The others only shut the room or take access away. */
export type PhoneProvenAct = 'on' | 'link' | 'me' | 'renew' | 'erase'

/** What a renewal proof signs after a restart of the service (brigade-service C30):
 *  the word and the nonce the list gave. No press message starts with `renew`, as a nonce is hex, nor a view's. */
export const renewMessage = (nonce: string): string => `renew\n${nonce}`

/** The first renewal secret of a key (brigade-service C30): an HMAC under the key, so it holds nothing the key does not, in hex. */
export const renewSecretOf = (key: Uint8Array): string => hmacSha256Hex(key, 'renew-secret')

/** The next renewal secret, which the shim and the mod each work out after a proof the shim checked (brigade-service C30):
 *  an HMAC under the old secret of the nonce, so no one who saw only the nonce and the proof can know it. */
export const nextRenewSecret = (secret: string, nonce: string): string => hmacSha256Hex(keyOf(secret) as Uint8Array, `next
${nonce}`)

/** A short tag of a key, which the list carries so the pane can tell whether the key it holds is its connection's (brigade-service C30). */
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

/** One piece of a drawn line: text as it stands, or a hidden character's visible escape. */
export type Piece = { text: string; isEscape: boolean }

/** A control, format, bidirectional, separator or other hidden character, a
 *  carriage return, a tab and a lone surrogate among them: all but a line feed
 *  and a plain space. Each is drawn as an escape. */
const HIDDEN = /(?![\n ])[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Z}\p{Default_Ignorable_Code_Point}⠀]/gu

/** What is drawn as an escape: a hidden character, and a backslash the input wrote before `u{`,
 *  so that text typed to look like an escape does not pass for one where colour does not show. */
const ESCAPED = new RegExp(`${HIDDEN.source}|\\\\(?=u\\{)`, 'gu')

/** An input drawn whole: one list of pieces per line feed, nothing cut,
 *  collapsed or taken out, and every hidden character as `\u{…}`, so the text
 *  drawn holds every character of the input. `hidden` counts the hidden characters,
 *  not the backslashes drawn as `\u{5C}`. */
export function drawnInput(input: string): { lines: Piece[][]; hidden: number } {
  let hidden = 0
  const lines = input.split('\n').map(line => {
    const pieces: Piece[] = []
    let at = 0
    for (const { 0: char, index } of line.matchAll(ESCAPED)) {
      if (index > at) pieces.push({ text: line.slice(at, index), isEscape: false })
      pieces.push({ text: `\\u{${(char.codePointAt(0) ?? 0).toString(16).toUpperCase()}}`, isEscape: true })
      if (char !== '\\') hidden++
      at = index + char.length
    }
    if (at < line.length) pieces.push({ text: line.slice(at), isEscape: false })
    return pieces
  })
  return { lines, hidden }
}
