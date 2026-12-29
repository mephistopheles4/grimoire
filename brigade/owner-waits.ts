// What the Brigade service answers a Claude Code lead's mod under the pane's key (brigade-service C29,
// ./service/pane-keys.ts), checked before use, and what the mod signs. Plain TypeScript with no engine
// import, so the repository's tests read it as it is. mod/waits.ts asks the service.

// @ts-ignore TS5097: Node needs the extension.
import { hmacSha256Hex, inputDigest, keyOf, lookMessage, renewMessage, reportMessage } from './pane-key.ts'
// @ts-ignore TS5097: Node needs the extension.
import { checkWatchedView } from './watch-shape.ts'
import type { View } from './view-shape.mjs'

/** Why this mod holds no key: none was asked yet, the service refused it (given to another call
 *  first; a reload takes the mod's own key back, GRIM-523), the service could not be asked yet, or
 *  the service started again and holds no key for this session. */
export type KeyLack = 'asking' | 'refused' | 'unreached' | 'lost'

/** An id or a nonce of the service's. */
const ID = /^[0-9a-f]{1,64}$/
const text = (v: unknown, max = 100000) => typeof v === 'string' && v.length <= max

/** The list from the service's answer, or undefined for one of no known shape. */
export function waitsOf(answer: string): { hasKey: boolean; own?: string[]; renewNonce?: string; phoneNonce?: string; keyTag?: string; reported?: string; wantsSeat?: true } | undefined {
  try {
    const { hasKey, own, renewNonce, phoneNonce, keyTag, reported, wantsSeat } = JSON.parse(answer)
    if (typeof hasKey !== 'boolean') return undefined
    // The ids of the connection's own members (GRIM-292); an older service sends none.
    const ids = Array.isArray(own) ? { own: own.filter((id: unknown) => text(id, 64) && ID.test(id as string)) as string[] } : {}
    // A nonce for a renewal after a restart of the service (brigade-service C30).
    const renew = text(renewNonce, 64) && ID.test(renewNonce) ? { renewNonce: renewNonce as string } : {}
    // A nonce for the next phone act that needs the mod's proof (incantation C93).
    const phone = text(phoneNonce, 64) && ID.test(phoneNonce) ? { phoneNonce: phoneNonce as string } : {}
    // The tag of the connection's key, so the mod can tell whether the key it holds is that one (brigade-service C30).
    const tag = typeof keyTag === 'string' && /^[0-9a-f]{16}$/.test(keyTag) ? { keyTag } : {}
    // Which report of the lead's state the service holds (GRIM-439), by its SHA-256.
    const held = typeof reported === 'string' && /^[0-9a-f]{64}$/.test(reported) ? { reported } : {}
    return { ...ids, ...renew, ...phone, ...tag, ...held, ...(wantsSeat === true ? { wantsSeat } : {}), hasKey }
  } catch {
    return undefined
  }
}

/** The service's answer to an ask for the lead's snapshot: the snapshot in the shape this mod knows, or why it draws none.
 *  Undefined for an answer of no known form. */
export function lookOf(answer: string): View | 'unchanged' | 'other version' | undefined {
  try {
    const given = JSON.parse(answer)
    if (typeof given !== 'object' || given === null) return undefined
    if (given.unchanged === true) return 'unchanged'
    // The list, which a service from before the snapshot answers.
    if (given.header === undefined) return undefined
    return checkWatchedView(given).view ?? 'other version'
  } catch {
    return undefined
  }
}

/** The one step that brings this mod's key back once the service will give it none (GRIM-561, C11), for every place that
 *  says the mod holds no key. Contested or spent, a key comes back only on a new connection, and an app restart starts a new
 *  shim, whose first connection the service gives a key to, an older running service included (decision 603). A chat whose
 *  copy the service says is not its own may need the plugin updated too. Never `restart` with `confirm`: that ends members,
 *  and a model can ask for it. */
export const keyStepSays = (isCopyOff: boolean): string =>
  isCopyOff ? 'Restart Claude for a new key, and if it stays off, update the grimoire plugin and restart Claude again.' : 'Restart Claude for a new key.'

/** The HMAC a report of the lead's state carries: under the pane's key, of the SHA-256 of its text. */
export const signReport = (key: Uint8Array, digest: string): string => hmacSha256Hex(key, reportMessage(digest))

/** The HMAC an ask for the lead's snapshot carries: under the pane's key, of the SHA-256 of its text. */
export const signLook = (key: Uint8Array, asked: string): string => hmacSha256Hex(key, lookMessage(inputDigest(asked)))

/** The proof a renewal carries (brigade-service C30): under the renewal secret, in hex, of the list's nonce. The secret is never sent. */
export const signRenew = (secret: string, nonce: string): string => hmacSha256Hex(keyOf(secret) as Uint8Array, renewMessage(nonce))
