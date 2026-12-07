// The pane's key (docs/spec/0033-brigade-permission-policy.md, S5.2): how the Brigade mod of a
// Claude Code lead shows the owner its members' held requests and owner's-list entries under
// "Waiting on you", and how the owner's press there allows, denies or leaves one.
//
// The mod asks for a key as it loads, through `status` with an `engine` input, and again at each
// poll until an ask reaches the service. The service gives one random key per connection, on that
// connection's first ask, never again on it, and counts it only on that connection: a model shares
// its connection with its mod, and the key tells the mod's presses from anything the model sends.
// It gives none on a shim's reconnect or to an older copy (`Caller.mayKeyPane`), whose mod asks
// for none. Show input needs the key too, so no input reaches a caller without it: an HMAC under
// it of a nonce the list gave and the item's id. A press carries no key, only an HMAC-SHA-256
// under it of a nonce the service gave with the input, the SHA-256 of the input the pane drew and
// the decision (../pane-key.ts). The service counts it only when the HMAC holds over its own
// SHA-256 of the input it holds at the press, and each nonce counts once. Keys and nonces live in
// memory alone, for as long as the connection lasts.

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { KEY_BYTES, pressMessage, viewMessage } from '../pane-key.ts'
import { openFiles } from './files.ts'
import type { DispatchRecord } from './files.ts'
import { digestOf, OWNER_ENTRY } from './members.ts'
import type { Answer, Args, Caller, Members } from './members.ts'
import type { Entry } from './owner-list.ts'
import { requestsOf } from './panel-view.ts'
import { refusalOf } from './seats.ts'
import { PANE_KEY_REFUSALS, REFUSALS } from './words.ts'

export type PaneKeys = {
  /** Answers one call of a mod with `engine.pane` in its input. */
  call(who: Caller, engine: Args, signal: AbortSignal, meta: unknown): Promise<Answer>
  /** The connection ended: its key and nonces go. */
  release(who: Caller): void
}

/** What one connection holds: its key once given, the nonces for presses it was sent, each for one
 *  request or entry, and the one nonce per item that its next Show input signs. */
type Held = { key?: Buffer; isAsked: boolean; nonces: Map<string, string>; views: Map<string, string> }

/** One request or entry as the pane lists it, with no input. */
type Listed = { id: string; is: 'request' | 'entry'; member: string; name: string; kind: string; title: string; lines: number; length: number; isCut: boolean; isKept: boolean; note?: string; why?: Entry['why'] }

const NONCE_BYTES = 16
const HEX = /^[0-9a-f]+$/
const object = (v: unknown) => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v : undefined) as Args | undefined

export function openPaneKeys({ folder, members }: { folder: string; members: Pick<Members, 'ofConnection' | 'ownerEntries' | 'call'> }): PaneKeys {
  const held = new WeakMap<Caller, Held>()
  const files = openFiles(folder)
  const of = (who: Caller): Held => held.get(who) ?? (held.set(who, { isAsked: false, nonces: new Map(), views: new Map() }).get(who) as Held)
  const fresh = () => randomBytes(NONCE_BYTES).toString('hex')
  const holds = (key: Buffer, message: string, mac: string) => {
    const expected = createHmac('sha256', key).update(message).digest()
    const sent = Buffer.from(mac, 'hex')
    return sent.length === expected.length && timingSafeEqual(sent, expected)
  }

  /** The held requests and the list's entries of this connection's own members, each with its input as the service holds it. */
  function waiting(who: Caller): (Listed & { input: string | undefined })[] {
    const own: DispatchRecord[] = members.ofConnection(who.connection).own
    const requests = requestsOf(own).map(({ member, request: { id, kind, title, lines, input, inputLength } }) => ({
      id, is: 'request' as const, member: member.id, name: member.name, kind, title, lines, length: inputLength, isCut: inputLength > input.length, isKept: true, input,
    }))
    const entries = members.ownerEntries().filter(entry => own.some(({ id }) => id === entry.member)).map(({ id, member, name, kind, title, lines, isCut, input, note, why }) => ({
      id, is: 'entry' as const, member, name, kind, title, lines, length: input?.length ?? 0, isCut, isKept: input !== undefined, input, ...(note ? { note } : {}), why,
    }))
    return [...requests, ...entries]
  }

  function list(who: Caller) {
    const items = waiting(who)
    const own = of(who)
    // A nonce for what no longer waits counts for nothing.
    for (const [nonce, id] of own.nonces) if (!items.some(item => item.id === id)) own.nonces.delete(nonce)
    for (const id of own.views.keys()) if (!items.some(item => item.id === id)) own.views.delete(id)
    // With the key, each item gets a nonce for its Show input, the same one until it is used.
    if (own.key) for (const { id } of items) if (!own.views.has(id)) own.views.set(id, fresh())
    // The ids of this connection's own members, so the pane draws the members the panel draws (GRIM-292).
    const ids = members.ofConnection(who.connection).own.map(({ id }) => id)
    return { hasKey: own.key !== undefined, items: items.map(({ input: _, ...rest }) => ({ ...rest, ...(own.key ? { view: own.views.get(rest.id) } : {}) })), own: ids }
  }

  /** One input whole, with a fresh nonce for a press on it. Only the key opens it: the list holds no
   *  input, and a lead's model, which shares the connection and can send this call, has no key. */
  function show(who: Caller, given: Args): Answer {
    const own = of(who)
    if (!own.key) return { refused: PANE_KEY_REFUSALS.noKey }
    const { id, nonce, mac } = given
    if (typeof id !== 'string' || typeof nonce !== 'string' || typeof mac !== 'string' || !HEX.test(mac)) return { refused: PANE_KEY_REFUSALS.input }
    const meant = own.views.get(id)
    if (meant === undefined || meant !== nonce) return { refused: PANE_KEY_REFUSALS.nonce }
    // A view's nonce goes once it is used, and not on a wrong signature: one under a 256-bit key is
    // not guessed, and a caller with no key, which can read the list, cannot spend the pane's nonce.
    if (!holds(own.key, viewMessage(nonce, id), mac)) return { refused: PANE_KEY_REFUSALS.mac }
    own.views.delete(id)
    const item = waiting(who).find(one => one.id === id)
    if (!item) return { refused: PANE_KEY_REFUSALS.item }
    const next = fresh()
    own.nonces.set(next, item.id)
    return { text: JSON.stringify({ id: item.id, input: item.input ?? '', isCut: item.isCut, isKept: item.isKept, nonce: next }) }
  }

  async function press(who: Caller, given: Args, signal: AbortSignal, meta: unknown): Promise<Answer> {
    const own = of(who)
    if (!own.key) return { refused: PANE_KEY_REFUSALS.noKey }
    const { id, decision, nonce, mac } = given
    if (typeof nonce !== 'string' || typeof mac !== 'string' || !HEX.test(mac)) return { refused: PANE_KEY_REFUSALS.input }
    const meant = own.nonces.get(nonce)
    // A nonce counts once, whatever comes of the press.
    own.nonces.delete(nonce)
    if (meant === undefined || meant !== id) return { refused: PANE_KEY_REFUSALS.nonce }
    const item = waiting(who).find(one => one.id === id)
    if (!item) return { refused: PANE_KEY_REFUSALS.item }
    const decisions = item.is === 'request' ? ['allow', 'deny'] : ['allow', 'leave']
    if (typeof decision !== 'string' || !decisions.includes(decision)) return { refused: PANE_KEY_REFUSALS.decision }
    if (!holds(own.key, pressMessage(nonce, digestOf(item.input ?? ''), decision), mac)) return { refused: PANE_KEY_REFUSALS.mac }
    return item.is === 'request'
      ? members.call('answer', who, { request: item.id, decision, surface: 'pane' }, signal, meta, 'owner')
      : members.call(OWNER_ENTRY, who, { entry: item.id, decision, surface: 'pane' }, signal, meta, 'owner')
  }

  async function answer(who: Caller, engine: Args, signal: AbortSignal, meta: unknown): Promise<Answer> {
    const why = refusalOf(who, engine, meta)
    if (why) return { refused: why }
    const pane = object(engine.pane)
    if (!pane) return { refused: PANE_KEY_REFUSALS.input }
    if (pane.key === true) {
      const own = of(who)
      if (own.isAsked || who.mayKeyPane !== true) return { refused: PANE_KEY_REFUSALS.given }
      own.isAsked = true
      own.key = randomBytes(KEY_BYTES)
      return { text: JSON.stringify({ key: own.key.toString('hex') }) }
    }
    if (pane.waiting === true) return { text: JSON.stringify(list(who)) }
    const viewed = object(pane.show)
    if (viewed) return show(who, viewed)
    const pressed = object(pane.press)
    if (pressed) {
      const given = await press(who, pressed, signal, meta)
      return 'refused' in given ? given : { text: JSON.stringify({ said: given.text }) }
    }
    return { refused: PANE_KEY_REFUSALS.input }
  }

  return {
    async call(who, engine, signal, meta) {
      try {
        return await answer(who, engine, signal, meta)
      } catch (problem) {
        files.error('tool status', problem)
        return { refused: REFUSALS.service }
      }
    },
    release(who) {
      held.delete(who)
    },
  }
}
