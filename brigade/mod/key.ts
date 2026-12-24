// The key that signs the pane's presses: its ask, its renewal, and what a reload
// hands on.

import type { EngineInterface } from 'claude-code'
// @ts-ignore TS5097: Node needs the extension.
import { signRenew, waitsOf } from '../owner-waits.ts'
// @ts-ignore TS5097: Node needs the extension.
import { keyOf, keyTagOf, nextRenewSecret, renewSecretOf } from '../pane-key.ts'
// @ts-ignore TS5097: Node needs the extension.
import { SESSION_ID, sepOf } from '../roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import { askStatus } from '../service-client.ts'
// @ts-ignore TS5097: Node needs the extension.
import { redraw, shared } from './state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { listenToBrowser } from './browser.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { Seat } from './browser.ts'
// @ts-ignore TS5097: Node needs the extension.
import { where } from './host.ts'
// @ts-ignore TS5097: Node needs the extension.
import { armQuietly } from '../register.tsx'

// --- Waiting on you: the owner's presses by the pane's key (brigade-service C29) ---
//
// As it loads, before the session takes a prompt, the mod asks the service for this connection's
// key, which the service gives once per connection and never again on it. The key is in this
// module, and in the session state a reload takes back (`paneHold`, GRIM-523), so a reload asks for
// none. A load that has no key the connection counts is refused a second one, so the pane says
// Allow is off until the session starts again. A restart of the service does not: the mod renews
// its key on the new connection with a proof its old key gives (brigade-service C30). While the pane is open the mod lists its members'
// held requests and owner's-list entries, asks for an input only on a press of Show input, and
// signs each press with an HMAC under the key (../owner-waits.ts). No model sees any of it.

export let paneKey: Uint8Array | undefined
/** The secret this pane renews its key with after a restart of the service, in hex: the first comes from the first key, and each
 *  renewal the shim checked moves it on, as the shim's does (brigade-service C30). */
let renewSecret: string | undefined

/** One `status` call of the mod's for its pane: the answer's text, a refusal, or undefined when it did not reach the service. */
export async function askPane($: EngineInterface, given: Record<string, unknown>): Promise<string | { refused: string } | undefined> {
  const at = await where($)
  if ('error' in at) return undefined
  const answer = await askStatus($, { config: at.config, pane: given })
  if ('data' in answer) return answer.text
  return answer.failed === 'refused' ? { refused: `Refused: ${answer.refused}.${answer.next === undefined ? '' : `\nNEXT: ${answer.next}`}` } : undefined
}

/** One turn at a time for the lists and the renewal of the key. Each list makes the service forget the renewal's nonce that the
 *  one before gave, so a list that lands between a renewal's own list and its proof would spend the one try it has (GRIM-315). */
let listing: Promise<unknown> = Promise.resolve()
export function listTurn<T>(work: () => Promise<T>): Promise<T> {
  const run = listing.then(work, work)
  listing = run.catch(() => undefined)
  return run
}

/** Whether this load's ask for the key reached the service: then the service has counted it, and it is never asked again. */
export let keyReached = false

/** The ask under way, so that a second caller waits for it and sends none of its own. */
let keyAsk: Promise<void> | undefined

/** Asks for this connection's key, once per load: again only when the last ask never reached the service. A load's first ask
 *  takes back first what an earlier load of this session kept (GRIM-523), and every other ask waits for that. */
export async function askPaneKey($: EngineInterface): Promise<void> {
  handing ??= takeBack($)
  const verdict = await handing
  if (verdict === 'gone' && !isGoneTaken) {
    isGoneTaken = true
    return keyGone($)
  }
  if (keyReached) return
  keyAsk ??= askKeyOnce($).finally(() => (keyAsk = undefined))
  return keyAsk
}

/** What the service said when it refused this load's first ask for the key. */
export let keyRefusal = ''

async function askKeyOnce($: EngineInterface) {
  // A later load holds the key now; this copy asks for none (GRIM-523, S6).
  if (await supersededNow($)) return
  await askKeyAfresh($)
  await syncHold($)
}

async function askKeyAfresh($: EngineInterface) {
  paneKey = undefined
  keyRefusal = ''
  shared.keyLack = 'asking'
  try {
    const got = await askPane($, { key: true })
    keyReached = got !== undefined
    if (typeof got === 'object') keyRefusal = got.refused
    const key = typeof got === 'string' ? keyOf(JSON.parse(got).key) : undefined
    paneKey = key
    renewSecret = key === undefined ? undefined : renewSecretOf(key)
    shared.keyLack = key !== undefined ? undefined : typeof got === 'object' ? 'refused' : 'unreached'
  } catch {
    shared.keyLack = 'unreached'
  }
}

/** A refusal that says the key this pane signs with is not the service's for its connection (words.ts, PANE_KEY_REFUSALS). */
export const isKeyRefusal = (said: string) => said.includes("connection's key") || said.includes('holds no key')

/** The key this pane held counts no more: the service holds none for its connection, or another
 *  key under it. After a restart of the service the list offers a nonce, and the mod renews its key
 *  with a proof its old key gives, which the lead's shim checks (brigade-service C30).
 *  Otherwise it asks once at once. Either way it says Allow and Show input are off when that is refused. */
export let keyGoing: Promise<void> | undefined

/** One run at a time: a second caller waits for the run under way, so two never ask for the key at once (brigade-service C30). */
export function keyGone($: EngineInterface): Promise<void> {
  const once = async () => {
    if (await supersededNow($)) return
    await keyGoneOnce($)
    await syncHold($)
  }
  const going: Promise<void> = keyGoing ?? once().finally(() => (keyGoing = undefined))
  keyGoing = going
  return going
}

async function keyGoneOnce($: EngineInterface) {
  const old = paneKey
  const secret = renewSecret
  shared.shownInputs.clear()
  const { listed, nonce, got } = await listTurn(async () => {
    const listed = old === undefined ? undefined : await askPane($, { waiting: true }).catch(() => undefined)
    const nonce = typeof listed === 'string' ? waitsOf(listed)?.renewNonce : undefined
    if (secret === undefined || nonce === undefined) return { listed }
    return { listed, nonce, got: await askPane($, { key: true, renew: { nonce, mac: signRenew(secret, nonce) } }).catch(() => undefined) }
  })
  // A list that did not reach the service says nothing of the key: the pane keeps it, for the next poll.
  if (old !== undefined && listed === undefined) return redraw($)
  if (secret !== undefined && nonce !== undefined) {
    // An ask that did not reach the service keeps the old key, for a renewal at the next poll.
    if (got === undefined) return redraw($)
    let key: Uint8Array | undefined
    try {
      key = typeof got === 'string' ? keyOf(JSON.parse(got).key) : undefined
    } catch {
      key = undefined
    }
    paneKey = key
    // The shim moved its secret on when it said yes; a refusal leaves both where they were.
    if (key !== undefined) renewSecret = nextRenewSecret(secret, nonce)
    keyReached = true
    shared.keyLack = key !== undefined ? undefined : 'lost'
    return redraw($)
  }
  paneKey = undefined
  renewSecret = undefined
  keyReached = false
  await askPaneKey($)
  if (paneKey === undefined && keyReached) shared.keyLack = 'lost'
  await redraw($)
}

/** The list says this connection has a key, and this pane holds none: someone else asked. One ask
 *  contests the connection, so no renewal follows a restart (brigade-service C30). */
export async function contestKey($: EngineInterface) {
  if (await supersededNow($)) return
  const got = await askPane($, { key: true }).catch(() => undefined)
  if (typeof got !== 'string') return
  try {
    const key = keyOf(JSON.parse(got).key)
    // The service contests a connection whose key was asked twice, so a key got here renews none (brigade-service C30).
    if (key !== undefined) [paneKey, renewSecret, shared.keyLack] = [key, undefined, undefined]
  } catch {
    // Not a key: the connection is contested, which is all this ask was for.
  }
  await syncHold($)
}

// --- GRIM-523: what a reload hands on ---
//
// A reload of the plugin runs a fresh module on the same connection, so the module's key would be gone and its ask a
// second one, which the service contests (brigade-service C30). The mod keeps its key, its renewal secret and its browser
// seat in its session state too, `paneHold`, never with `lasts`, so no transcript holds them. A load's first key ask takes
// them back, and keeps the key only once the connection's list shows it holds that key; else the key is gone, as after a
// restart of the service. A copy with a `.git` at its root, a test copy, keeps them in its module alone, so a session that
// runs one never writes them. The check runs in the copy that reads: an edited installed copy can drop it, as it could take
// a fresh key at the next start (threat model, code that runs). Each load writes its own id, `gen`, and a load whose id is
// no longer the one kept asks, contests, listens and writes nothing more. Every read and write drops its errors: no text is
// made from the value.

const PANE_HOLD = { plugin: 'grimoire', key: 'paneHold' } as const
type PaneHold = { v: 1; gen: string; key: string | null; renew: string | null; seat?: { key: string; sid: string } }
const HOLD_GEN = /^[0-9a-f]{32}$/
const HOLD_SECRET = /^[0-9a-f]{64}$/
const HOLD_SEAT = /^[0-9a-f]{32}$/

/** A value of `paneHold`'s shape, or undefined. It answers yes or no and makes no text of the value. */
function holdOf(value: unknown): PaneHold | undefined {
  try {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
    const { v, gen, key, renew, seat } = value as Record<string, unknown>
    if (v !== 1 || typeof gen !== 'string' || !HOLD_GEN.test(gen)) return undefined
    if (key !== null && (typeof key !== 'string' || !HOLD_SECRET.test(key))) return undefined
    if (renew !== null && (typeof renew !== 'string' || !HOLD_SECRET.test(renew))) return undefined
    if (seat === undefined) return { v, gen, key, renew }
    if (typeof seat !== 'object' || seat === null || Array.isArray(seat)) return undefined
    const { key: seatKey, sid } = seat as Record<string, unknown>
    if (typeof seatKey !== 'string' || !HOLD_SEAT.test(seatKey) || typeof sid !== 'string' || !SESSION_ID.test(sid)) return undefined
    return { v, gen, key, renew, seat: { key: seatKey, sid } }
  } catch {
    return undefined
  }
}

const hexOf = (bytes: Uint8Array): string => [...bytes].map(x => x.toString(16).padStart(2, '0')).join('')
/** One load's id: no secret, only told apart from another load's. */
const freshGen = (): string => Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('')

let loadGen = freshGen()
/** The version of `paneHold` this load last read or wrote, for its compare-and-set. */
let holdVersion = 0
/** This load wrote its id: from then on another id kept there means a later load. */
let hasClaimed = false
let isSuperseded = false
let lastHeld = ''
let isHandingOn: boolean | undefined
/** The take-back of this load's first key ask, and whether its "gone" was acted on. */
let handing: Promise<'gone' | undefined> | undefined
let isGoneTaken = false
let holdTurn: Promise<unknown> = Promise.resolve()

/** Whether this copy hands on: not a test copy, whose root holds a `.git`. */
async function handsOn($: EngineInterface): Promise<boolean> {
  if (isHandingOn === undefined) {
    const root = $.plugin.root
    const isTest = await $.fs.stat(`${root}${sepOf(root)}.git`, { resolve: true }).then(() => true, () => false)
    isHandingOn = !isTest
  }
  return isHandingOn
}

async function readHold($: EngineInterface): Promise<{ hold: PaneHold | undefined; version: number } | undefined> {
  try {
    const { value, version } = await $.state.get(PANE_HOLD)
    return { hold: holdOf(value), version }
  } catch {
    return undefined
  }
}

/** Whether a later load has taken the hand-on over: then this copy asks, contests, listens and writes nothing more. */
export async function supersededNow($: EngineInterface): Promise<boolean> {
  if (isSuperseded || !hasClaimed) return isSuperseded
  const got = await readHold($)
  if (got?.hold !== undefined && got.hold.gen !== loadGen) isSuperseded = true
  return isSuperseded
}

/** Writes what this load holds now, when it changed, one write at a time. */
export function syncHold($: EngineInterface): Promise<void> {
  const run = holdTurn.then(() => syncHoldOnce($), () => syncHoldOnce($))
  holdTurn = run.catch(() => undefined)
  return run.catch(() => undefined)
}

async function syncHoldOnce($: EngineInterface) {
  if (!(await handsOn($)) || (await supersededNow($))) return
  const seat = shared.browserSeat
  const value: PaneHold = { v: 1, gen: loadGen, key: paneKey === undefined ? null : hexOf(paneKey), renew: renewSecret ?? null, ...(seat ? { seat: { key: seat.key, sid: seat.sid } } : {}) }
  const text = JSON.stringify(value)
  if (hasClaimed && text === lastHeld) return
  // A write that misses before this load's first one landed goes again on the version found: the first write is the
  // load's claim. One that misses after it means a later load wrote, and this one stops.
  for (let tries = 0; tries < 3; tries++) {
    const got = await $.state.set(PANE_HOLD, value, { ifVersion: holdVersion })
    holdVersion = got.version
    if (got.isSet) {
      hasClaimed = true
      lastHeld = text
      return
    }
    const now = await readHold($)
    if (now === undefined) return
    holdVersion = now.version
    if (hasClaimed && now.hold !== undefined && now.hold.gen !== loadGen) {
      isSuperseded = true
      return
    }
  }
}

/** What an earlier load of this session kept, taken back at this load's first key ask: the seat as it was, and the key once
 *  the connection's list shows it holds that one. "gone" when it holds another or none: then keyGone renews, asks afresh or
 *  contests, as for any key that stopped counting. A list that does not answer leaves the key, and the ask goes as before. */
async function takeBack($: EngineInterface): Promise<'gone' | undefined> {
  try {
    if (!(await handsOn($))) return undefined
    const got = await readHold($)
    if (got === undefined) return undefined
    holdVersion = got.version
    const hold = got.hold
    if (hold === undefined) return undefined
    if (hold.seat !== undefined && shared.browserSeat === undefined) {
      const seat: Seat = { key: hold.seat.key, sid: hold.seat.sid, applied: new Set() }
      shared.browserSeat = seat
      $.clock.after(0, () => void listenToBrowser($, seat, []))
      $.clock.after(0, () => void armQuietly($).catch(() => undefined))
    }
    const key = hold.key === null ? undefined : keyOf(hold.key)
    if (key === undefined) return undefined
    const listed = await listTurn(() => askPane($, { waiting: true })).catch(() => undefined)
    const list = typeof listed === 'string' ? waitsOf(listed) : undefined
    if (list === undefined) return undefined
    paneKey = key
    renewSecret = hold.renew ?? undefined
    keyReached = true
    shared.listHadKey = list.hasKey
    if (list.hasKey && list.keyTag === keyTagOf(key)) {
      shared.keyLack = undefined
      return undefined
    }
    return 'gone'
  } catch {
    return undefined
  }
}

/** The list names a key this pane does not hold: an earlier load may have renewed it after this one took the value back. */
export async function takeKept($: EngineInterface, tag: string | undefined): Promise<boolean> {
  if (tag === undefined || !(await handsOn($))) return false
  const got = await readHold($)
  const held = got?.hold
  const key = held?.key ? keyOf(held.key) : undefined
  if (held === undefined || key === undefined || keyTagOf(key) !== tag) return false
  paneKey = key
  renewSecret = held.renew ?? undefined
  shared.keyLack = undefined
  return true
}

/** A second session.start in one module, as the tests raise a reload: what a fresh module would not know starts over. */
export async function startKeyOver() {
  await Promise.allSettled([keyAsk, keyGoing, handing].filter(p => p !== undefined))
  paneKey = undefined
  renewSecret = undefined
  shared.keyLack = 'asking'
  keyReached = false
  keyRefusal = ''
  shared.listHadKey = false
  shared.reported = undefined
  shared.browserSeat = undefined
  shared.shownInputs.clear()
  shared.waitSaid.clear()
  shared.waitNote = undefined
  handing = undefined
  isGoneTaken = false
  loadGen = freshGen()
  hasClaimed = false
  isSuperseded = false
  lastHeld = ''
  holdVersion = 0
}
