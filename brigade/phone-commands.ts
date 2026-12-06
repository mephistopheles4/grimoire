import { atom, read } from 'claude-code'
import type { EngineInterface, On } from 'claude-code'

import {
  BROWSER_SAYS,
// @ts-ignore TS5097: Node needs the extension.
} from './browser-panel.ts'
import {
  dataPlace,
// @ts-ignore TS5097: Node needs the extension.
} from './roster.ts'
import {
  engineAnswer,
// @ts-ignore TS5097: Node needs the extension.
} from './start-run.ts'

// Phone access, as the owner switches it at this computer (docs/spec/0034-incantation-from-a-phone.md,
// S4.1): `/incantation phone on`, `off`, `renew` and `erase`, `/incantation phones`, and Disconnect and
// This is me by the number that list gives. The mod answers each itself, and the model gets no turn.
// Each counts only as the owner typed it here: `mayCommand` is the one gate, which P6 may change.

/** What the service answers of phone access. */
export type PhoneStatus = {
  isOn: boolean
  link?: string
  why?: 'public' | 'adapter' | 'unread' | 'unsupported' | 'port' | 'expired' | 'certificate' | 'renew'
  endsAt?: number
  sha256?: string
  phones: { id: string; person: string; phone: string; mine: boolean; address: string; seenAt: number }[]
}

export type PhoneCommand =
  | { act: 'on' | 'off' | 'renew' | 'erase' | 'list' }
  | { act: 'disconnect' | 'me' | 'not-me'; number: number }

/** What `/incantation`'s args ask of phone access, or undefined for any other text, which is the skill's. */
export function phoneCommand(args: unknown): PhoneCommand | undefined {
  if (typeof args !== 'string') return undefined
  const text = args.trim().toLowerCase().replace(/\s+/g, ' ')
  if (text === 'phones') return { act: 'list' }
  const simple = /^phone (on|off|renew|erase)$/.exec(text)
  if (simple) return { act: simple[1] as 'on' | 'off' | 'renew' | 'erase' }
  const numbered = /^phone (disconnect|me|not-me) ([1-9]\d?)$/.exec(text)
  if (numbered) return { act: numbered[1] as 'disconnect' | 'me' | 'not-me', number: Number(numbered[2]) }
  return undefined
}

/**
 * The one gate of S4.1: a command counts only when the owner pressed Enter at this computer's prompt,
 * origin `composer`, and not `sdk`, `bridge` or any other kind. P6 measures what a phone and Remote
 * Control send; until it has run, claim 2 stays open, and this is the place it changes.
 */
export const mayCommand = (origin: unknown): boolean => (origin as { kind?: unknown } | null | undefined)?.kind === 'composer'

export const PHONE_COMMAND_SAYS = {
  elsewhere: 'Phone access is switched only by typing at this computer. Nothing was changed.',
  failed: '/incantation phone failed. Nothing may have changed: type /incantation phones to see.',
  number: 'No phone has that number. Type /incantation phones to see the list.',
  off: 'Multiplayer is off. Nothing listens on the network, and every phone was disconnected.',
  erased: "Phone access is erased: the joined phones, the certificate and the switch are gone from this computer. Clear this site's data in each phone's browser.",
  none: 'No phone has joined.',
} as const

/** Why nothing listens, in the band's words (S4.4, S5.4, S5.5). */
export const WHY_SAYS: { [why in NonNullable<PhoneStatus['why']>]: string } = {
  public: 'This network is not marked Private in Windows. Nothing listens.',
  adapter: 'Phone access needs one Wi-Fi or Ethernet network.',
  unread: 'Windows did not say which network this is. Nothing listens.',
  unsupported: 'Phone access works on Windows only for now.',
  port: 'The phone port is in use. Nothing listens.',
  expired: 'The phone certificate has ended. Nothing listens. Type /incantation phone renew.',
  certificate: 'The phone certificate could not be made or read. Nothing listens. Type /incantation phone renew.',
  renew: "This computer's address changed. Type /incantation phone renew, then each phone goes past the warning once more.",
}

const DAY_MS = 24 * 60 * 60 * 1000

/** The notice when multiplayer is on (S4.6), or why nothing listens. */
export function onSays(status: PhoneStatus, now: number): string {
  if (!status.isOn) return PHONE_COMMAND_SAYS.off
  if (status.why || !status.link) return `Multiplayer is on, but ${WHY_SAYS[status.why ?? 'unread']}`
  const ends = status.endsAt !== undefined && status.endsAt - now < 30 * DAY_MS ? ` The phone certificate ends on ${new Date(status.endsAt).toISOString().slice(0, 10)}. Type /incantation phone renew.` : ''
  return `Multiplayer is on. People on this Wi-Fi can join this session at ${status.link} and talk to it. Type /incantation phone off to stop it.${ends}`
}

/** `/incantation phones`: each joined phone with its number, person, name, address and when it was last seen. */
export function listSays(status: PhoneStatus, now: number): string {
  const head = onSays(status, now)
  if (status.phones.length === 0) return `${head}\n\n${PHONE_COMMAND_SAYS.none}`
  const ago = (at: number) => {
    const minutes = Math.max(0, Math.round((now - at) / 60000))
    return minutes < 1 ? 'now' : minutes < 60 ? `${minutes} min ago` : minutes < 1440 ? `${Math.round(minutes / 60)} h ago` : `${Math.round(minutes / 1440)} d ago`
  }
  const rows = status.phones.map(({ person, phone, mine, address, seenAt }, i) => `${i + 1}. ${mine ? 'You (This is me)' : person} on "${phone}", ${address}, seen ${ago(seenAt)}`)
  const sha = status.sha256 ? `\n\nCertificate SHA-256: ${status.sha256.toUpperCase().match(/.{2}/g)?.join(':')}` : ''
  return `${head}\n\n${rows.join('\n')}\n\nType /incantation phone disconnect <number> to disconnect one, or /incantation phone me <number> to mark your own phone, so that its lines count as yours.${sha}`
}

const started = atom({ plugin: 'grimoire', key: 'start' } as const, { sessionId: '', transcript: '' })

function isStatus(value: unknown): value is PhoneStatus {
  return typeof value === 'object' && value !== null && typeof (value as PhoneStatus).isOn === 'boolean' && Array.isArray((value as PhoneStatus).phones)
}

async function ask($: EngineInterface, phone: object): Promise<PhoneStatus | { refused: string }> {
  const { config } = dataPlace($.plugin.root, $.plugin.name, await read($, started))
  if (config === undefined) return { refused: BROWSER_SAYS.noFolder }
  const server = await $.mcp.connect('brigade')
  if (!server.isConnected) return { refused: BROWSER_SAYS.noAnswer }
  const answer = (await $.mcp.call(server.server, 'status', { engine: { config, phone } })) as { isError?: boolean; content?: unknown }
  const given = engineAnswer(answer)
  if (given && 'refused' in given) return { refused: given.refused }
  const text = (answer.content as { text?: unknown }[] | undefined)?.[0]?.text
  const parsed = typeof text === 'string' ? (JSON.parse(text) as unknown) : undefined
  if (isStatus(parsed)) return parsed
  if (typeof (parsed as { refused?: unknown } | undefined)?.refused === 'string') return { refused: (parsed as { refused: string }).refused }
  return { refused: BROWSER_SAYS.updating }
}

/** Answers one command, as the owner reads it. */
export async function replyTo($: EngineInterface, asked: PhoneCommand, now = Date.now()): Promise<string> {
  const refusal = (given: { refused: string }) => (given.refused.endsWith('.') ? given.refused : `${given.refused}.`)
  if (asked.act === 'on' || asked.act === 'off' || asked.act === 'renew') {
    const given = await ask($, { [asked.act]: {} })
    return 'refused' in given ? refusal(given) : asked.act === 'off' ? PHONE_COMMAND_SAYS.off : onSays(given, now)
  }
  if (asked.act === 'erase') {
    const given = await ask($, { erase: {} })
    return 'refused' in given ? refusal(given) : PHONE_COMMAND_SAYS.erased
  }
  const listed = await ask($, { status: {} })
  if ('refused' in listed) return refusal(listed)
  if (!('number' in asked)) return listSays(listed, now)
  const target = listed.phones[asked.number - 1]
  if (!target) return PHONE_COMMAND_SAYS.number
  const given = await ask($, asked.act === 'disconnect' ? { disconnect: { id: target.id } } : { mark: { id: target.id, mine: asked.act === 'me' } })
  return 'refused' in given ? refusal(given) : listSays(given, now)
}

export function registerPhoneCommands(on: On): void {
  on('command.run', { command: 'grimoire:incantation' }, async ($, e, next) => {
    const asked = phoneCommand(e.args)
    if (asked === undefined) return next(e)
    if (!mayCommand(e.origin)) return { text: PHONE_COMMAND_SAYS.elsewhere }
    return { text: await replyTo($, asked) }
  }).catch(($, e, next) => (phoneCommand(e.args) === undefined ? next(e) : { text: PHONE_COMMAND_SAYS.failed }))
}
