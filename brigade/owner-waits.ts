// "Waiting on you" in the Brigade pane (brigade-service C29): the
// held requests and owner's-list entries of this lead's members, and the requests to rejoin as
// one of them (C152), as the service lists them for
// the pane's key (./service/pane-keys.ts). Plain TypeScript with no engine import, so the view
// tests read what the pane would draw. mod/waits.ts asks the service, and mod/draw-waits.tsx draws.
//
// The pane draws a title, the lead's note and the line count, and the input only after a press of
// Show input, which needs the pane's key, whole (./pane-key.ts, `drawnInput`). Allow is drawn once
// the input has been shown, since its press signs what was drawn, and only while the pane holds its
// key; until then it is dim text with the reason, which no press reaches.

// @ts-ignore TS5097: Node needs the extension.
import { hmacSha256Hex, inputDigest, keyOf, lookMessage, openMessage, pressMessage, renewMessage, reportMessage, sendMessage, terminalMessage, viewMessage } from './pane-key.ts'
import type { TerminalAct } from './pane-key.ts'
import { rejoinSays } from './view-model.mjs'
import { checkView } from './view-shape.mjs'
import type { View } from './view-shape.mjs'

/** An entry the member's agent cancelled: answered on another device, or its turn was cancelled (brigade-service C27). The service's own words, as ./service/owner-list.ts has them. */
const ELSEWHERE = 'answered elsewhere or cancelled'

/** One request, entry or request to rejoin as the service lists it, with no input. */
export type Waiting = {
  id: string
  is: 'request' | 'entry' | 'rejoin'
  member: string
  name: string
  kind: string
  title: string
  lines: number
  length: number
  isCut: boolean
  isKept: boolean
  note?: string
  why?: 'passed' | 'timed out' | typeof ELSEWHERE
  /** The facts of a request to rejoin, each its asker's own word. */
  app?: string
  conversation?: boolean
  inWorktree?: boolean
  /** The nonce the next Show input signs, given only to a connection with the key. */
  view?: string
}

/** One input the service showed, and when the pane first drew it. */
export type Shown = { input: string; nonce?: string; isCut: boolean; isKept: boolean; at: number }

/** Why this pane holds no key: none was asked yet, the service refused it (given to another call
 *  first; a reload takes the pane's own key back, GRIM-523), the service could not be asked yet, or
 *  the service started again and holds no key for this session. */
export type KeyLack = 'asking' | 'refused' | 'unreached' | 'lost'

/** The longest id the pane keys a button by: the service's ids are 16 hex digits. */
const ID = /^[0-9a-f]{1,64}$/
const text = (v: unknown, max = 100000) => typeof v === 'string' && v.length <= max
const count = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0

/** The list from the service's answer, or undefined for one of no known shape. */
export function waitsOf(answer: string): { hasKey: boolean; items: Waiting[]; own?: string[]; renewNonce?: string; sendNonce?: string; terminalNonce?: string; phoneNonce?: string; keyTag?: string; reported?: string } | undefined {
  try {
    const { hasKey, items, own, renewNonce, sendNonce, terminalNonce, phoneNonce, keyTag, reported } = JSON.parse(answer)
    if (typeof hasKey !== 'boolean' || !Array.isArray(items)) return undefined
    const kept = items.filter(
      (one: Waiting) =>
        typeof one === 'object' && one !== null && text(one.id) && ID.test(one.id) && (one.is === 'request' || one.is === 'entry' || (one.is === 'rejoin' && text(one.app, 200) && typeof one.conversation === 'boolean' && typeof one.inWorktree === 'boolean')) &&
        text(one.member, 64) && text(one.name, 200) && text(one.kind, 200) && text(one.title) && count(one.lines) && count(one.length) &&
        typeof one.isCut === 'boolean' && typeof one.isKept === 'boolean' && (one.note === undefined || text(one.note, 1000)) &&
        (one.why === undefined || one.why === 'passed' || one.why === 'timed out' || one.why === ELSEWHERE) && (one.view === undefined || (text(one.view, 64) && ID.test(one.view))),
    )
    // The ids of the connection's own members (GRIM-292); an older service sends none.
    const ids = Array.isArray(own) ? { own: own.filter((id: unknown) => text(id, 64) && ID.test(id as string)) as string[] } : {}
    // A nonce for a renewal after a restart of the service (brigade-service C30).
    const renew = text(renewNonce, 64) && ID.test(renewNonce) ? { renewNonce: renewNonce as string } : {}
    // A nonce for the owner's next send to a member from the pane (GRIM-541).
    const send = text(sendNonce, 64) && ID.test(sendNonce) ? { sendNonce: sendNonce as string } : {}
    // A nonce for the owner's next press on Open in terminal or Take back (docs/adr/0094).
    const terminal = text(terminalNonce, 64) && ID.test(terminalNonce) ? { terminalNonce: terminalNonce as string } : {}
    // A nonce for the next phone act that needs the mod's proof (incantation C93).
    const phone = text(phoneNonce, 64) && ID.test(phoneNonce) ? { phoneNonce: phoneNonce as string } : {}
    // The tag of the connection's key, so the pane can tell whether the key it holds is that one (brigade-service C30).
    const tag = typeof keyTag === 'string' && /^[0-9a-f]{16}$/.test(keyTag) ? { keyTag } : {}
    // Which report of the lead's state the service holds (GRIM-439), by its SHA-256.
    const held = typeof reported === 'string' && /^[0-9a-f]{64}$/.test(reported) ? { reported } : {}
    return { ...ids, ...renew, ...send, ...terminal, ...phone, ...tag, ...held, hasKey, items: kept.map(({ id, is, member, name, kind, title, lines, length, isCut, isKept, note, why, view, app, conversation, inWorktree }: Waiting) => ({ id, is, member, name, kind, title, lines, length, isCut, isKept, ...(note === undefined ? {} : { note }), ...(why === undefined ? {} : { why }), ...(view === undefined ? {} : { view }), ...(is === 'rejoin' ? { app, conversation, inWorktree } : {}) })) }
  } catch {
    return undefined
  }
}

/** One shown input from the service's answer, stamped with the time it is drawn from. */
export function shownOf(answer: string, at: number): Shown | undefined {
  try {
    const { input, nonce, isCut, isKept } = JSON.parse(answer)
    if (!text(input, 200000) || typeof isCut !== 'boolean' || typeof isKept !== 'boolean' || (nonce !== undefined && !(text(nonce, 64) && ID.test(nonce)))) return undefined
    return { input, ...(nonce === undefined ? {} : { nonce }), isCut, isKept, at }
  } catch {
    return undefined
  }
}

/** The service's answer to an ask for the lead's snapshot: the snapshot in the shape this pane knows, or why it draws none.
 *  Undefined for an answer of no known form. */
export function lookOf(answer: string): View | 'unchanged' | 'other version' | undefined {
  try {
    const given = JSON.parse(answer)
    if (typeof given !== 'object' || given === null) return undefined
    if (given.unchanged === true) return 'unchanged'
    // The list, which a service from before the snapshot answers.
    if (given.header === undefined) return undefined
    return checkView(given).view ?? 'other version'
  } catch {
    return undefined
  }
}

/** Whether Allow is drawn for one item, and if not, the words in its place. `isCopyOff`: the service said this chat's copy is
 *  not its own (keyStepSays). */
export function allowOf(item: Waiting, shown: Shown | undefined, lack: KeyLack | undefined, isCopyOff = false): { canAllow: true } | { canAllow: false; why: string } {
  // Its facts are drawn at once, so there is no input to show first.
  if (item.is === 'rejoin') return lack === undefined ? { canAllow: true } : { canAllow: false, why: lackSays(lack, isCopyOff).replace(/^Allow( and Show input are| is) off/, 'Admit and Refuse are off') }
  if (item.isCut || shown?.isCut === true) return { canAllow: false, why: 'Too long to show whole: it was cut when held, so it cannot be allowed. Deny or leave it.' }
  if (!item.isKept || shown?.isKept === false) return { canAllow: false, why: 'Its input was not kept when the Brigade service started again, so nobody can be shown it. Leave it.' }
  if (lack !== undefined) return { canAllow: false, why: lackSays(lack, isCopyOff) }
  if (shown === undefined) return { canAllow: false, why: 'Show the input to allow it.' }
  return shown.nonce === undefined ? { canAllow: false, why: lackSays('unreached', isCopyOff) } : { canAllow: true }
}

/** The one step that brings this pane's key back once the service will give it none (GRIM-561, C11), for every place that
 *  says the pane holds no key. Contested or spent, a key comes back only on a new connection, and an app restart starts a new
 *  shim, whose first connection the service gives a key to, an older running service included (decision 603). A chat whose
 *  copy the service says is not its own may need the plugin updated too. Never `restart` with `confirm`: that ends members,
 *  and a model can ask for it. */
export const keyStepSays = (isCopyOff: boolean): string =>
  isCopyOff ? 'Restart Claude for a new key, and if it stays off, update the grimoire plugin and restart Claude again.' : 'Restart Claude for a new key.'

function lackSays(lack: KeyLack, isCopyOff: boolean): string {
  switch (lack) {
    case 'asking':
      return 'Allow is off until the Brigade service gives this pane its key.'
    case 'unreached':
      return 'Allow is off in this pane: the Brigade service has not answered its ask for a key yet. The pane asks again at each poll.'
    case 'refused':
      return `Allow is off in this pane: the Brigade service gives one key per session, and another call asked for this session's first. ${keyStepSays(isCopyOff)}`
    case 'lost':
      return `Allow and Show input are off in this pane: its key no longer counts, as after the Brigade service or its connection started again, and the service gave no new one, as it does for a session it served before or a key another call asked for first. ${keyStepSays(isCopyOff)}`
  }
}

/** Why Show input shows nothing: the service gives an input only to a Show input signed under the pane's key. */
export const noViewSays = (lack: KeyLack | undefined, isCopyOff = false): string => (lack === undefined ? 'The Brigade service gave no nonce for this one yet. Show input again.' : lackSays(lack, isCopyOff).replace(/^Allow is off/, 'Allow and Show input are off'))

/** What the press of an item's button is, read from its key whole. */
export type WaitPress = { act: 'show' | 'hide' | 'allow' | 'deny' | 'leave' | 'refuse'; id: string }

export const waitKey = (act: WaitPress['act'], id: string): string => `wait-${act}-${id}`

export function parseWaitKey(key: string): WaitPress | undefined {
  const found = /^wait-(show|hide|allow|deny|leave|refuse)-([0-9a-f]{1,64})$/.exec(key)
  return found ? { act: found[1] as WaitPress['act'], id: found[2] as string } : undefined
}

/** The HMAC a press carries: under the pane's key, of the nonce, the SHA-256 of the input drawn and the decision. */
export const signPress = (key: Uint8Array, nonce: string, input: string, decision: string): string => hmacSha256Hex(key, pressMessage(nonce, inputDigest(input), decision))

/** The HMAC a Show input carries: under the pane's key, of the list's nonce for the item and its id. */
export const signView = (key: Uint8Array, nonce: string, id: string): string => hmacSha256Hex(key, viewMessage(nonce, id))

/** The HMAC a report of the lead's state carries: under the pane's key, of the SHA-256 of its text. */
export const signReport = (key: Uint8Array, digest: string): string => hmacSha256Hex(key, reportMessage(digest))

/** The HMAC an ask for the lead's snapshot carries: under the pane's key, of the SHA-256 of its text. */
export const signLook = (key: Uint8Array, asked: string): string => hmacSha256Hex(key, lookMessage(inputDigest(asked)))

/** The HMAC a press on Open carries: under the pane's key, of the SHA-256 of its text. */
export const signOpen = (key: Uint8Array, asked: string): string => hmacSha256Hex(key, openMessage(inputDigest(asked)))

/** The HMAC the owner's send from the pane carries (GRIM-541): under the pane's key, of the list's nonce, the member's id and the SHA-256 of the text. */
export const signSend = (key: Uint8Array, nonce: string, member: string, text: string): string => hmacSha256Hex(key, sendMessage(nonce, member, inputDigest(text)))

/** The HMAC a press on Open in terminal or Take back carries: under the pane's key, of the list's nonce, the act and the member's id. */
export const signTerminal = (key: Uint8Array, nonce: string, act: TerminalAct, member: string): string => hmacSha256Hex(key, terminalMessage(nonce, act, member))

/** The proof a renewal carries (brigade-service C30): under the renewal secret, in hex, of the list's nonce. The secret is never sent. */
export const signRenew = (secret: string, nonce: string): string => hmacSha256Hex(keyOf(secret) as Uint8Array, renewMessage(nonce))

/** What an entry from before the service's restart says in place of its title. */
export const UNTITLED = 'its title was not kept when the Brigade service started again'

/** What the owner reads of a request to rejoin, in the words the panel has too. `others` is how many more ask under its name. */
export const rejoinOf = ({ id, name, app = '', conversation = false, inWorktree = false }: Waiting, others: number) => rejoinSays({ id, name, app, conversation, inWorktree }, others)

/** The button that says no to each kind of item. */
export const noOf = { request: 'deny', entry: 'leave', rejoin: 'refuse' } as const

/** An item's first line: its member and title, led for an entry by what became of it (Timed out or Passed to you), so it
 *  never reads as a prompt still open. The service keeps no title on disk, so an entry from before its restart has none, and says so. */
export function headOf(item: Waiting): string {
  if (item.is === 'rejoin') return rejoinOf(item, 0).title
  if (item.is === 'request') return `${item.name} · ${item.title}`
  const title = !item.isKept ? UNTITLED : item.title === '' ? 'no title given' : item.title
  return `${item.why === 'passed' ? 'Passed to you' : item.why === ELSEWHERE ? 'Answered elsewhere or cancelled' : 'Timed out'}: ${item.name} · ${title}`
}

/** The words under an item's title: its member, kind and line count, and for an entry why it is there. */
export function factsOf(item: Waiting): string {
  if (item.is === 'rejoin') return rejoinOf(item, 0).facts
  const lines = `${item.lines} ${item.lines === 1 ? 'line' : 'lines'}`
  const why = item.why === 'passed' ? 'the lead passed it to you, denied' : item.why === 'timed out' ? 'nobody answered in time, denied' : item.why === ELSEWHERE ? ELSEWHERE : 'waiting'
  return `${item.kind} · ${lines} · ${why}`
}
