// The pane's key (brigade-service C29): how the service tells what the Brigade mod of a Claude Code lead
// sends from what the lead's model sends on the same connection.
//
// The mod asks for a key as it loads, through `status` with an `engine` input, and again at each
// poll until an ask reaches the service. The service gives one random key per connection, on that
// connection's first ask, never again on it, and counts it only on that connection. It gives none on
// a shim's reconnect or to an older copy (`Caller.mayKeyPane`), whose mod asks for none. Nothing the mod
// sends carries the key, only an HMAC-SHA-256 under it (../pane-key.ts). Keys and nonces live in
// memory alone, for as long as the connection lasts.
//
// The key signs the report of the lead's state that the mod sends whenever it changed, over
// the SHA-256 of its text. Only a signed one is kept (./reports.ts), so the state a snapshot shows
// is the mod's and none the model sent. The list says which report the service holds, so a mod
// whose service started again, or whose connection was contested, sends its state once more.
//
// A chat that stayed open over an update still draws the pane of its older copy, from this list alone. So for one the list
// holds what waits on the owner, and each press there is refused with where to answer it (GRIM-725).
//
// And it signs the mod's ask for that snapshot (docs/adr/0075-an-adapter-learns-of-a-change-by-a-held-call.md), which the
// panel answers (./panel.ts), and a phone act that the owner typed.
//
// After a restart of the service (brigade-service C30), a shim's
// reconnect gets a key only by a renewal: the mod signs a nonce the list gave with the renewal secret,
// an HMAC under its old key, and the lead's shim, which was told that secret with the old key, checks
// the proof. The secret never comes back over the pipe. A second key ask on a connection that gave a
// key contests it: the shim forgets its secret, so a key a model asked first for ends at the restart.

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { KEY_BYTES, keyTagOf, lookMessage, phoneMessage, renewSecretOf, reportMessage } from '../pane-key.ts'
import type { PhoneProvenAct } from '../pane-key.ts'
import { openFiles } from './files.ts'
import { digestOf } from './members.ts'
import type { Answer, Args, Caller, Members } from './members.ts'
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
  provesPhone(who: Caller, proof: unknown, act: PhoneProvenAct): boolean
}

/** In place of a nonce, for a pane of an older copy that sends no press without one: nothing counts what it signs. */
const NO_NONCE = '0'.repeat(32)

/** What one connection holds: its key once given, and its nonces. */
type Held = {
  key?: Buffer
  isAsked: boolean
  /** brigade-service C30: the renewal's one try is spent, the connection is contested, the last nonce listed for a renewal, and the check under way. */
  isRenewTried?: boolean
  isContested?: boolean
  renewNonce?: string
  /** The one nonce the mod's next phone act signs: a list gives one when there is none, and an act whose signature holds spends it. */
  phoneNonce?: string
  /** The SHA-256 of the last report kept. */
  reported?: string
  checking?: (ok: boolean) => void
}

/** How long the shim gets to answer a renewal's check (brigade-service C30). */
const CHECK_MS = 5000

const NONCE_BYTES = 16
/** The longest ask for a snapshot: what it last drew, its page's name and the members it reads. */
const MAX_ASKED = 64 * 1024
const MAC_HEX = /^[0-9a-f]{64}$/
const object = (v: unknown) => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v : undefined) as Args | undefined

export function openPaneKeys({ folder, members, reports, look, tell = () => false, wantsSeat = () => false }: { folder: string; members: Pick<Members, 'of' | 'ownerEntries' | 'rejoins'>; reports: Reports; look: Panel['lookOfPane']; tell?: (who: Caller, line: Control) => boolean; /** Whether the installed app shows this connection's lead, which has no seat yet. */ wantsSeat?: (who: Caller) => boolean }): PaneKeys {
  const held = new WeakMap<Caller, Held>()
  const files = openFiles(folder)
  const of = (who: Caller): Held => held.get(who) ?? (held.set(who, { isAsked: false }).get(who) as Held)
  const fresh = () => randomBytes(NONCE_BYTES).toString('hex')
  const holds = (key: Buffer, message: string, mac: string) => {
    const expected = createHmac('sha256', key).update(message).digest()
    const sent = Buffer.from(mac, 'hex')
    return sent.length === expected.length && timingSafeEqual(sent, expected)
  }

  /** What waits on the owner of this connection's own members, as the pane of an older copy reads it. */
  function waiting(who: Caller) {
    const own = members.of(who.connection)
    const requests = requestsOf(own).map(({ member, request: { id, kind, title, lines, input, inputLength } }) => ({
      id, is: 'request', member: member.id, name: member.name, kind, title, lines, length: inputLength, isCut: inputLength > input.length, isKept: true,
    }))
    const entries = members.ownerEntries().filter(entry => own.some(({ id }) => id === entry.member)).map(({ id, member, name, kind, title, lines, isCut, input, note, why }) => ({
      id, is: 'entry', member, name, kind, title, lines, length: input?.length ?? 0, isCut, isKept: input !== undefined, ...(note ? { note } : {}), why,
    }))
    const rejoins = members.rejoins(own).map(({ id, member, name, app, conversation, inWorktree }) => ({
      id, is: 'rejoin', member, name, kind: '', title: '', lines: 0, length: 0, isCut: false, isKept: true, app, conversation, inWorktree,
    }))
    // Without a `view` the pane sends no press, and draws no answer to it. The same one each time, or it draws anew at each poll.
    return [...requests, ...entries, ...rejoins].map(item => ({ ...item, view: item.id }))
  }

  function list(who: Caller) {
    const own = of(who)
    // The ids of this connection's own members, so the mod's watch goes by them (GRIM-292).
    const ids = members.of(who.connection).map(({ id }) => id)
    // A nonce for a renewal while one may be tried here, fresh at each list (brigade-service C30).
    own.renewNonce = canRenew(who, own) ? fresh() : undefined
    // With the key, a nonce for the next phone act, kept until one spends it.
    if (own.key && !own.phoneNonce) own.phoneNonce = fresh()
    return {
      hasKey: own.key !== undefined,
      // A mod from before GRIM-678 reads no list without one.
      items: who.olderCopy ? waiting(who) : [],
      // Without these its pane sends no message and no terminal press, and says the service did not answer.
      ...(who.olderCopy ? { sendNonce: NO_NONCE, terminalNonce: NO_NONCE } : {}),
      own: ids,
      ...(own.renewNonce ? { renewNonce: own.renewNonce } : {}),
      ...(own.phoneNonce ? { phoneNonce: own.phoneNonce } : {}),
      // So the mod can tell whether the key it holds is this connection's (brigade-service C30).
      ...(own.key ? { keyTag: keyTagOf(own.key) } : {}),
      ...(own.reported ? { reported: own.reported } : {}),
      // The mod then takes a seat, so that a press on that page reaches it (./panel.ts).
      ...(wantsSeat(who) ? { wantsSeat: true } : {}),
    }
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
    // Its reads stopped, so what it reported holds no longer, and the installed app lists it no more.
    if (pane.stopped === true) {
      forget(who, of(who))
      return { text: '{}' }
    }
    const reported = object(pane.report)
    if (reported) return report(who, reported)
    // Its pane drops the refusal of a rejoin's Show input, and draws that of the press it sends after one.
    const shown = object(pane.show)?.id
    if (who.olderCopy && members.rejoins(members.of(who.connection)).some(({ id }) => id === shown)) return { text: JSON.stringify({ input: '', nonce: NO_NONCE, isCut: false, isKept: true }) }
    if (who.olderCopy && (pane.show || pane.press || pane.send || pane.terminal)) return { refused: PANE_KEY_REFUSALS.older }
    const look = object(pane.look)
    if (look) return looked(who, look, signal)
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
    provesPhone(who, proof, act) {
      const own = held.get(who)
      const { nonce, mac } = object(proof) ?? {}
      if (!own?.key || typeof nonce !== 'string' || typeof mac !== 'string' || !MAC_HEX.test(mac)) return false
      // A signed act spends it, and a wrong signature does not.
      if (nonce !== own.phoneNonce || !holds(own.key, phoneMessage(nonce, act), mac)) return false
      own.phoneNonce = undefined
      return true
    },
  }
}
