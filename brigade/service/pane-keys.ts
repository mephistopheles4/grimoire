// The pane's key (brigade-service C29): how the Brigade mod of a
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
//
// The key also signs the report of the lead's state that the mod sends whenever it changed, over
// the SHA-256 of its text. Only a signed one is kept (./reports.ts), so the state a snapshot shows
// is the mod's and none the model sent. The list says which report the service holds, so a mod
// whose service started again, or whose connection was contested, sends its state once more.
//
// And it signs the pane's ask for that snapshot (docs/adr/0075-an-adapter-learns-of-a-change-by-a-held-call.md), which the
// panel answers (./panel.ts): it holds inputs that wait on the owner, and no input reaches a caller without the key. And it signs a press on Open, for a chat whose link the service alone has.
//
// After a restart of the service (brigade-service C30), a shim's
// reconnect gets a key only by a renewal: the mod signs a nonce the list gave with the renewal secret,
// an HMAC under its old key, and the lead's shim, which was told that secret with the old key, checks
// the proof. The secret never comes back over the pipe. A second key ask on a connection that gave a
// key contests it: the shim forgets its secret, so a key a model asked first for ends at the restart.

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { KEY_BYTES, keyTagOf, lookMessage, openMessage, phoneMessage, pressMessage, renewSecretOf, reportMessage, sendMessage, terminalMessage, viewMessage } from '../pane-key.ts'
import type { PhoneProvenAct } from '../pane-key.ts'
import { openFiles } from './files.ts'
import type { DispatchRecord } from './files.ts'
import { digestOf, OPEN_TERMINAL, OWNER_ENTRY, TAKE_BACK } from './members.ts'
import type { Answer, Args, Caller, Members } from './members.ts'
import type { Entry } from './owner-list.ts'
import type { Control } from './wire.ts'
import type { Panel } from './panel.ts'
import { requestsOf } from './panel-view.ts'
import type { Reports } from './reports.ts'
import { refusalOf } from './seats.ts'
import { PANE_KEY_REFUSALS, REFUSALS } from './words.ts'

export type PaneKeys = {
  /** Answers one call of a mod with `engine.pane` in its input. */
  call(who: Caller, engine: Args, signal: AbortSignal, meta: unknown): Promise<Answer>
  /** The connection ended: its key and nonces go. */
  release(who: Caller): void
  /** The shim answered the renewal's check (brigade-service C30). */
  checked(who: Caller, ok: boolean): void
  /** Whether this phone act is signed with the connection's key over the nonce a list gave, which it then spends (brigade-service C29). */
  provesPhone(who: Caller, proof: unknown, act: PhoneProvenAct, id?: string): boolean
}

/** What one connection holds: its key once given, the nonces for presses it was sent, each for one
 *  request or entry, and the one nonce per item that its next Show input signs. */
type Held = {
  key?: Buffer
  isAsked: boolean
  nonces: Map<string, string>
  views: Map<string, string>
  /** brigade-service C30: the renewal's one try is spent, the connection is contested, the last nonce listed for a renewal, and the check under way. */
  isRenewTried?: boolean
  isContested?: boolean
  renewNonce?: string
  /** The one nonce the owner's next send from the pane signs (GRIM-541): a list gives one when there is none, and a send whose
   *  signature holds spends it. */
  sendNonce?: string
  /** As `sendNonce`, for the owner's next press on Open in terminal or Take back. */
  terminalNonce?: string
  /** As `sendNonce`, for the next phone act of the mod's that needs its proof. */
  phoneNonce?: string
  /** The SHA-256 of the last report kept. */
  reported?: string
  checking?: (ok: boolean) => void
}

/** How long the shim gets to answer a renewal's check (brigade-service C30). */
const CHECK_MS = 5000

/** One request, entry or request to rejoin as the pane lists it, with no input. Only a request to rejoin has the last three, its asker's own word. */
type Listed = { id: string; is: 'request' | 'entry' | 'rejoin'; member: string; name: string; kind: string; title: string; lines: number; length: number; isCut: boolean; isKept: boolean; note?: string; why?: Entry['why']; app?: string; conversation?: boolean; inWorktree?: boolean }

const NONCE_BYTES = 16
/** The longest ask for a snapshot: what it last drew, its page's name and the members it reads. */
const MAX_ASKED = 64 * 1024
const HEX = /^[0-9a-f]+$/
const MAC_HEX = /^[0-9a-f]{64}$/
const object = (v: unknown) => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v : undefined) as Args | undefined

export function openPaneKeys({ folder, members, reports, look, open, tell = () => false }: { folder: string; members: Pick<Members, 'of' | 'ownerEntries' | 'rejoins' | 'call'>; reports: Reports; look: Panel['lookOfPane']; open: Panel['openOfPane']; tell?: (who: Caller, line: Control) => boolean }): PaneKeys {
  const held = new WeakMap<Caller, Held>()
  const files = openFiles(folder)
  const of = (who: Caller): Held => held.get(who) ?? (held.set(who, { isAsked: false, nonces: new Map(), views: new Map() }).get(who) as Held)
  const fresh = () => randomBytes(NONCE_BYTES).toString('hex')
  const holds = (key: Buffer, message: string, mac: string) => {
    const expected = createHmac('sha256', key).update(message).digest()
    const sent = Buffer.from(mac, 'hex')
    return sent.length === expected.length && timingSafeEqual(sent, expected)
  }

  /** The held requests, the list's entries and the requests to rejoin of this connection's own members, each with its input as the service holds it. A request to rejoin has its facts as its input, so a press signs them. */
  function waiting(who: Caller): (Listed & { input: string | undefined })[] {
    const own: DispatchRecord[] = members.of(who.connection)
    const requests = requestsOf(own).map(({ member, request: { id, kind, title, lines, input, inputLength } }) => ({
      id, is: 'request' as const, member: member.id, name: member.name, kind, title, lines, length: inputLength, isCut: inputLength > input.length, isKept: true, input,
    }))
    const entries = members.ownerEntries().filter(entry => own.some(({ id }) => id === entry.member)).map(({ id, member, name, kind, title, lines, isCut, input, note, why }) => ({
      id, is: 'entry' as const, member, name, kind, title, lines, length: input?.length ?? 0, isCut, isKept: input !== undefined, input, ...(note ? { note } : {}), why,
    }))
    const rejoins = members.rejoins(own).map(({ id, member, name, app, conversation, inWorktree }) => {
      const input = JSON.stringify({ id, member, app, conversation, inWorktree })
      return { id, is: 'rejoin' as const, member, name, kind: '', title: '', lines: 0, length: input.length, isCut: false, isKept: true, input, app, conversation, inWorktree }
    })
    return [...requests, ...entries, ...rejoins]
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
    const ids = members.of(who.connection).map(({ id }) => id)
    // A nonce for a renewal while one may be tried here, fresh at each list (brigade-service C30).
    own.renewNonce = canRenew(who, own) ? fresh() : undefined
    // With the key, a nonce for the owner's next send to a member, kept until a send spends it (GRIM-541).
    if (own.key && !own.sendNonce) own.sendNonce = fresh()
    if (own.key && !own.terminalNonce) own.terminalNonce = fresh()
    if (own.key && !own.phoneNonce) own.phoneNonce = fresh()
    return {
      hasKey: own.key !== undefined,
      items: items.map(({ input: _, ...rest }) => ({ ...rest, ...(own.key ? { view: own.views.get(rest.id) } : {}) })),
      own: ids,
      ...(own.renewNonce ? { renewNonce: own.renewNonce } : {}),
      ...(own.sendNonce ? { sendNonce: own.sendNonce } : {}),
      ...(own.terminalNonce ? { terminalNonce: own.terminalNonce } : {}),
      ...(own.phoneNonce ? { phoneNonce: own.phoneNonce } : {}),
      // So the pane can tell whether the key it holds is this connection's (brigade-service C30).
      ...(own.key ? { keyTag: keyTagOf(own.key) } : {}),
      ...(own.reported ? { reported: own.reported } : {}),
    }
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
    const decisions = ['allow', { request: 'deny', entry: 'leave', rejoin: 'refuse' }[item.is]]
    if (typeof decision !== 'string' || !decisions.includes(decision)) return { refused: PANE_KEY_REFUSALS.decision }
    if (!holds(own.key, pressMessage(nonce, digestOf(item.input ?? ''), decision), mac)) return { refused: PANE_KEY_REFUSALS.mac }
    if (item.is === 'rejoin') return members.call('admit', who, { request: item.id, decision }, signal, meta, 'owner')
    return item.is === 'request'
      ? members.call('answer', who, { request: item.id, decision, surface: 'pane' }, signal, meta, 'owner')
      : members.call(OWNER_ENTRY, who, { entry: item.id, decision, surface: 'pane' }, signal, meta, 'owner')
  }

  /** The owner's words to one of this connection's members, typed in the pane (GRIM-541): signed with the key over a nonce the
   *  list gave, the member's id and the SHA-256 of the text, so the lead's model on the same connection cannot send one. */
  async function sent(who: Caller, given: Args, signal: AbortSignal, meta: unknown): Promise<Answer> {
    const own = of(who)
    if (!own.key) return { refused: PANE_KEY_REFUSALS.noKey }
    const { member, text, nonce, mac } = given
    if (typeof member !== 'string' || typeof text !== 'string' || typeof nonce !== 'string' || typeof mac !== 'string' || !MAC_HEX.test(mac)) return { refused: PANE_KEY_REFUSALS.input }
    const meant = own.sendNonce
    if (meant === undefined || meant !== nonce) return { refused: PANE_KEY_REFUSALS.nonce }
    // As a view's nonce: it goes once a signed send uses it, and not on a wrong signature, so a caller with no key,
    // which can read the list, cannot spend the pane's nonce. One under a 256-bit key is not guessed.
    if (!holds(own.key, sendMessage(nonce, member, digestOf(text)), mac)) return { refused: PANE_KEY_REFUSALS.send }
    own.sendNonce = undefined
    if (!members.of(who.connection).some(({ id }) => id === member)) return { refused: REFUSALS.member }
    return members.call('send', who, { member, message: text, surface: 'pane' }, signal, meta, 'owner')
  }

  /** The owner's press on Open in terminal or Take back, for one of this connection's members (docs/adr/0094). */
  async function pressedTerminal(who: Caller, { member, act, nonce, mac }: Args, signal: AbortSignal, meta: unknown): Promise<Answer> {
    const own = of(who)
    if (!own.key) return { refused: PANE_KEY_REFUSALS.noKey }
    if (typeof member !== 'string' || (act !== 'terminal' && act !== 'take_back') || typeof nonce !== 'string' || typeof mac !== 'string' || !MAC_HEX.test(mac)) return { refused: PANE_KEY_REFUSALS.input }
    if (own.terminalNonce === undefined || own.terminalNonce !== nonce) return { refused: PANE_KEY_REFUSALS.nonce }
    // As a send's nonce: a wrong signature does not spend it.
    if (!holds(own.key, terminalMessage(nonce, act, member), mac)) return { refused: PANE_KEY_REFUSALS.terminal }
    own.terminalNonce = undefined
    if (!members.of(who.connection).some(({ id }) => id === member)) return { refused: REFUSALS.member }
    const answer = await members.call(act === 'terminal' ? OPEN_TERMINAL : TAKE_BACK, who, { member }, signal, meta, 'owner')
    // The command holds the window's one-time ticket, so it goes in this answer alone.
    return 'refused' in answer ? answer : { text: JSON.stringify({ said: answer.text, ...(answer.command === undefined ? {} : { command: answer.command }) }) }
  }

  /** Keeps what the mod reports of its lead. A refused one leaves the last one kept as it is. */
  function report(who: Caller, { state, mac }: Args): Answer {
    const own = of(who)
    if (!own.key) return { refused: PANE_KEY_REFUSALS.noKey }
    if (typeof state !== 'string' || typeof mac !== 'string' || !MAC_HEX.test(mac)) return { refused: PANE_KEY_REFUSALS.input }
    const digest = digestOf(state)
    if (!holds(own.key, reportMessage(digest), mac)) return { refused: PANE_KEY_REFUSALS.report }
    if (!reports.keep(who, state)) return { refused: PANE_KEY_REFUSALS.input }
    own.reported = digest
    return { text: '{}' }
  }

  /** The snapshot of the lead this connection reported, held until it is another than the one the ask names. */
  async function looked(who: Caller, { asked, mac }: Args, signal: AbortSignal): Promise<Answer> {
    const own = of(who)
    if (!own.key) return { refused: PANE_KEY_REFUSALS.noKey }
    if (typeof asked !== 'string' || asked.length > MAX_ASKED || typeof mac !== 'string' || !MAC_HEX.test(mac)) return { refused: PANE_KEY_REFUSALS.input }
    if (!holds(own.key, lookMessage(digestOf(asked)), mac)) return { refused: PANE_KEY_REFUSALS.look }
    const answer = await look(who, object(JSON.parse(asked)) ?? {}, signal)
    return 'refused' in answer ? answer : { text: JSON.stringify(answer.data) }
  }

  /** Opens one chat of the lead this connection reported, by its card's title or its member's id. */
  async function opened(who: Caller, { asked, mac }: Args): Promise<Answer> {
    const own = of(who)
    if (!own.key) return { refused: PANE_KEY_REFUSALS.noKey }
    if (typeof asked !== 'string' || asked.length > MAX_ASKED || typeof mac !== 'string' || !MAC_HEX.test(mac)) return { refused: PANE_KEY_REFUSALS.input }
    if (!holds(own.key, openMessage(digestOf(asked)), mac)) return { refused: PANE_KEY_REFUSALS.open }
    const answer = await open(who, object(JSON.parse(asked)) ?? {})
    return 'refused' in answer ? answer : { text: '{}' }
  }

  /** A second ask mostly is of a mod that loaded again and lost its key, so it can report no change: what it reported goes, and is
   *  not shown as if it still held. A mod that has the key reads in the list that its report is gone, and sends it again. */
  function forget(who: Caller, own: Held): void {
    own.reported = undefined
    reports.release(who)
  }

  // A contested connection holds a key, so `!own.key` covers it; the try is spent once a renewal is asked.
  const canRenew = (who: Caller, own: Held) => who.mayRenew === true && !own.key && !own.isRenewTried

  /** A new key for the connection. On a first ask its renewal secret goes to the shim first, so it is there before the mod has
   *  the key (brigade-service C30); after a renewal the shim and the mod work out the next secret themselves. */
  function give(who: Caller, own: Held, isRenewal = false): Answer {
    own.isAsked = true
    own.key = randomBytes(KEY_BYTES)
    if (who.takesRenew && !isRenewal) tell(who, { brigade: 'renew', secret: renewSecretOf(own.key) })
    return { text: JSON.stringify({ key: own.key.toString('hex') }) }
  }

  /** The shim's yes or no on a proof, or no after CHECK_MS. */
  function check(who: Caller, own: Held, nonce: string, mac: string): Promise<boolean> {
    return new Promise(resolve => {
      const timer = setTimeout(() => settle(false), CHECK_MS)
      timer.unref?.()
      function settle(ok: boolean) {
        clearTimeout(timer)
        if (own.checking === settle) own.checking = undefined
        resolve(ok)
      }
      own.checking = settle
      if (!tell(who, { brigade: 'check', nonce, mac })) settle(false)
    })
  }

  /** brigade-service C30: one try, marked before anything is checked; the shim checks the proof. */
  async function renew(who: Caller, own: Held, given: Args): Promise<Answer> {
    const isOpen = canRenew(who, own)
    own.isRenewTried = true
    const meant = own.renewNonce
    own.renewNonce = undefined
    const { nonce, mac } = given
    if (!isOpen || meant === undefined || nonce !== meant || typeof mac !== 'string' || !MAC_HEX.test(mac)) return { refused: PANE_KEY_REFUSALS.renew }
    if (!(await check(who, own, meant, mac))) return { refused: PANE_KEY_REFUSALS.renew }
    return give(who, own, true)
  }

  async function answer(who: Caller, engine: Args, signal: AbortSignal, meta: unknown): Promise<Answer> {
    const why = refusalOf(who, engine, meta)
    if (why) return { refused: why }
    const pane = object(engine.pane)
    if (!pane) return { refused: PANE_KEY_REFUSALS.input }
    if (pane.key === true) {
      const own = of(who)
      // A second ask where a key was given: someone else asked too, so the connection renews nothing (brigade-service C30).
      if (own.key) {
        if (!own.isContested && who.takesRenew) tell(who, { brigade: 'renew', secret: null })
        own.isContested = true
        own.renewNonce = undefined
        forget(who, own)
        return { refused: PANE_KEY_REFUSALS.given }
      }
      if (pane.renew !== undefined) return renew(who, own, object(pane.renew) ?? {})
      if (own.isAsked || who.mayKeyPane !== true) return { refused: PANE_KEY_REFUSALS.given }
      return give(who, own)
    }
    if (pane.waiting === true) return { text: JSON.stringify(list(who)) }
    const reported = object(pane.report)
    if (reported) return report(who, reported)
    const look = object(pane.look)
    if (look) return looked(who, look, signal)
    const toOpen = object(pane.open)
    if (toOpen) return opened(who, toOpen)
    const viewed = object(pane.show)
    if (viewed) return show(who, viewed)
    const toSend = object(pane.send)
    if (toSend) {
      const given = await sent(who, toSend, signal, meta)
      return 'refused' in given ? given : { text: JSON.stringify({ said: given.text }) }
    }
    const ofTerminal = object(pane.terminal)
    if (ofTerminal) return pressedTerminal(who, ofTerminal, signal, meta)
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
      held.get(who)?.checking?.(false)
      held.delete(who)
      reports.release(who)
    },
    checked(who, ok) {
      held.get(who)?.checking?.(ok)
    },
    provesPhone(who, proof, act, id) {
      const own = held.get(who)
      const { nonce, mac } = object(proof) ?? {}
      if (!own?.key || typeof nonce !== 'string' || typeof mac !== 'string' || !MAC_HEX.test(mac)) return false
      // As a send's nonce: a signed act spends it, and a wrong signature does not.
      if (nonce !== own.phoneNonce || !holds(own.key, phoneMessage(nonce, act, id), mac)) return false
      own.phoneNonce = undefined
      return true
    },
  }
}
