// A member's messages and the owner's box under them, a member opened in a
// terminal, and phone access as the owner types it.

import type { Args, EngineInterface, Next } from 'claude-code'
// @ts-ignore TS5097: Node needs the extension.
import { messagesFile, readKept } from '../messages.ts'
// @ts-ignore TS5097: Node needs the extension.
import { signSend, signTerminal, waitsOf } from '../owner-waits.ts'
// @ts-ignore TS5097: Node needs the extension.
import { hmacSha256Hex, keyTagOf, phoneMessage } from '../pane-key.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { TerminalAct } from '../pane-key.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { Signer } from '../phone-commands.ts'
// @ts-ignore TS5097: Node needs the extension.
import { oneLine } from '../roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import { mayCommand, needsProof, phoneCommand, refusedSays, replyTo } from '../phone-commands.ts'
// @ts-ignore TS5097: Node needs the extension.
import { redraw, shared } from './state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { askPane, askPaneKey, keyGone, listTurn, paneKey, takeKept } from './key.ts'
// @ts-ignore TS5097: Node needs the extension.
import { members, recordsAt } from './reads.ts'

// The messages of the member the owner opened, from its file, for the pane alone.
export async function readOpened(id: string, $: EngineInterface) {
  const kept = recordsAt === undefined ? undefined : await readKept(messagesFile(recordsAt, id), async path => String(await $.fs.read(path)))
  // The service writes the file in place, so one caught half-written leaves what was read before.
  return { id, kept: kept ?? (shared.openedMember?.id === id ? shared.openedMember.kept : undefined) }
}
// The owner's box (GRIM-541). The mod never draws what the owner types: the engine's field holds it, so a refused send
// leaves it there and no draft is in the tree that reaches other devices. A taken send moves the member's count on, which
// gives the box a new key and so an empty field. Module memory only: no tool of the session reads it.
export const sent = new Map<string, number>()
// One send at a time across the pane: the list's nonce holds until a send spends it, so two at once would share it.
export let isSending = false
// The presses under way that open a member in a terminal or bring it back, in module memory only.
export const atTerminal = new Map<string, TerminalAct>()
const TICKET_MS = 10 * 60_000
 // as long as the service takes the ticket
export const TERMINAL_KEY = /^terminal-(ask-open|ask-back|open|back|no)-(?:m|[0-9]{1,3})-([0-9a-f]{32})$/
// The box's key: `place` keeps two cards' boxes apart, as the Messages button's does; the count empties it after a send.
export const SEND_KEY = /^send-(?:m|[0-9]{1,3})-([0-9a-f]{32})-[0-9]{1,6}$/

// The mod's proof for a phone act the owner typed (incantation S3.3): the pane's key over a nonce the service's list
// gives, the act and, for This is me, the phone's id. With no key there is none, and the service refuses the act.
export async function phoneSigner($: EngineInterface): Promise<Signer> {
  const listNow = () => listTurn(async () => {
    const listed = await askPane($, { waiting: true })
    return typeof listed === 'string' ? waitsOf(listed) : undefined
  }).catch(() => undefined)
  try {
    await askPaneKey($)
    let list = await listNow()
    // After a restart of the service the key counts no more until it is renewed (brigade-service C30).
    if (list !== undefined && paneKey !== undefined && (!list.hasKey || list.keyTag !== keyTagOf(paneKey)) && !(await takeKept($, list.keyTag))) {
      await keyGone($)
      list = await listNow()
    }
    const [key, nonce] = [paneKey, list?.phoneNonce]
    if (key === undefined || nonce === undefined) return () => undefined
    return (act, id = '') => ({ nonce, mac: hmacSha256Hex(key, phoneMessage(nonce, act, id)) })
  } catch {
    return () => undefined
  }
}

// The owner's words to a member, typed in the pane's box (GRIM-541). The send is signed with the pane's key over a nonce the
// service's list gives, the member's id and the SHA-256 of the text, so the lead's model on the same connection sends none.
// One send per member at a time; the text stays in the box until the service takes it.
export async function sendOwner($: EngineInterface, id: string, text: string) {
  const name = oneLine(members.find(m => m.id === id)?.name ?? 'the member', 40)
  if (text.trim() === '' || isSending) return
  const key = paneKey
  if (key === undefined) return $.ui.toast(`Could not send to ${name}: this pane lost its key. Restart Claude to write from here.`)
  isSending = true
  try {
    // The list and the send in one turn, so no other list lands between them.
    const got = await listTurn(async () => {
      const listed = await askPane($, { waiting: true }).catch(() => undefined)
      const nonce = typeof listed === 'string' ? waitsOf(listed)?.sendNonce : undefined
      if (nonce === undefined) return typeof listed === 'object' ? listed : { refused: `The Brigade service did not answer, so nothing went to ${name}.` }
      return askPane($, { send: { member: id, text, nonce, mac: signSend(key, nonce, id, text) } })
    })
    if (typeof got === 'object') return $.ui.toast(got.refused)
    if (got === undefined) return $.ui.toast(`The Brigade service did not answer, so ${name} may not have your message.`)
    sent.set(id, ((sent.get(id) ?? 0) + 1) % 1000000)
    let said = ''
    try {
      const parsed = JSON.parse(got)
      said = typeof parsed?.said === 'string' ? oneLine(parsed.said, 120) : ''
    } catch {}
    $.ui.toast(`Sent to ${name}${said === '' ? '' : `: ${said}`}`)
    if (shared.openedMember?.id === id) shared.openedMember = await readOpened(id, $)
  } finally {
    isSending = false
    await redraw($)
  }
}

// The owner's press on Open in terminal or Take back, on a member's row (docs/adr/0094): signed with the pane's key over a
// nonce of the service's list, the act and the member's id, so the lead's model on the same connection presses neither.
export async function pressTerminal($: EngineInterface, id: string, act: TerminalAct) {
  const name = oneLine(members.find(m => m.id === id)?.name ?? 'the member', 40)
  if (atTerminal.has(id)) return
  const key = paneKey
  if (key === undefined) return $.ui.toast(`Nothing was done with ${name}: this pane lost its key. Restart Claude to do it from here.`)
  shared.terminalAsked = undefined
  shared.terminalCommands.delete(id)
  atTerminal.set(id, act)
  await redraw($)
  try {
    // The nonce holds until a press spends it, so the list alone has its turn: a window can take 20 seconds to open.
    const listed = await listTurn(() => askPane($, { waiting: true })).catch(() => undefined)
    const nonce = typeof listed === 'string' ? waitsOf(listed)?.terminalNonce : undefined
    if (nonce === undefined) return $.ui.toast(typeof listed === 'object' ? listed.refused : `The Brigade service did not answer, so nothing was done with ${name}.`)
    const got = await askPane($, { terminal: { member: id, act, nonce, mac: signTerminal(key, nonce, act, id) } })
    if (typeof got === 'object') return $.ui.toast(got.refused)
    const { said, command } = got === undefined ? {} as Record<string, unknown> : JSON.parse(got)
    if (typeof said !== 'string') return $.ui.toast(`The Brigade service did not answer. Look at the card of ${name} before you press again.`)
    if (typeof command === 'string') shared.terminalCommands.set(id, { said, command, until: (await $.clock.now()) + TICKET_MS })
    else $.ui.toast(said)
  } finally {
    atTerminal.delete(id)
    await redraw($)
  }
}

// `/incantation phone` and `/incantation phones`, which switch phone access at this computer.
// It counts as the owner types it, here or over Remote Control. Its proof takes the pane's key.
export async function phoneTyped($: EngineInterface, e: Args<'command.run'>, next: Next<'command.run'>) {
  const asked = phoneCommand(e.args)
  if (asked === undefined) return next(e)
  if (!mayCommand(e.origin, asked.act)) return { text: refusedSays(e.origin) }
  const sign: Signer = needsProof(asked) ? await phoneSigner($) : () => undefined
  return { text: await replyTo($, asked, sign, e.origin?.kind === 'bridge') }
}
