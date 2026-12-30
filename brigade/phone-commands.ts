import { atom, read } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import {
  BROWSER_SAYS,
// @ts-ignore TS5097: Node needs the extension.
} from './browser-panel.ts'
import {
  dataPlace,
// @ts-ignore TS5097: Node needs the extension.
} from './roster.ts'
import {
  CERTIFICATE_SAYS,
  HOME_WHY_SAYS,
  PHONE_WHY_SAYS,
  RENEW_MS,
  homeFrom,
  levelsFile,
  micFile,
  parseLevels,
// @ts-ignore TS5097: Node needs the extension.
} from './mic-view.ts'
import type { PhoneWhy } from './mic-view.ts'
import {
  markTypedOn,
// @ts-ignore TS5097: Node needs the extension.
} from './phone-note.tsx'
import {
  engineAnswer,
// @ts-ignore TS5097: Node needs the extension.
} from './start-run.ts'
import type { PhoneProvenAct } from './pane-key.ts'

// Phone access, as the owner switches it at this computer or over Remote Control (docs/spec/incantation/03-modules.md):
// `/incantation phone on`, `off`, `link`, `renew` and `erase`, `/incantation phones`, and Disconnect
// by the number that list gives. The mod answers each itself, and the model gets no turn.
// Each counts only as the owner typed it: `mayCommand` is the mod's gate. The service takes `on`, `link`, `renew`
// and `erase` only with this mod's proof (S3.3), which a `Signer` makes with the pane's key. mod/members.ts
// answers the command, and the key is in mod/key.ts.

/** What the service answers of phone access. */
export type PhoneStatus = {
  isOn: boolean
  /** The room opens on the network it was turned on for and no other (docs/adr/0086). */
  oneNetwork?: true
  link?: string
  /** The join code, in the answer to `on` and `link` alone. */
  code?: string
  why?: PhoneWhy
  endsAt?: number
  sha256?: string
  /** The list of joined phones could not be read, so each phone joins again. */
  isListLost?: true
  /** The owner's own name for the room, once the settings hold one; its words beside the link alone. */
  ownName?: string
  /** What the link's page has for a certificate: the name's own, or this computer's in its place. */
  certificate?: 'name' | 'fallback' | 'elsewhere'
  notices?: { text: string; next: string }[]
  /** The way in over Tailscale, once somebody chose it or is setting it up. Its link and code come in the answer to `on` and `link` alone. */
  away?: { state: string; link?: string; code?: string }
  /** The link at home closed at a restart, and waits for a press. */
  isHomeWaiting?: true
  phones: { id: string; person: string; phone: string; /** None from a service before marks. */ mark?: string; address: string; seenAt: number; way?: 'name' | 'address' | 'tailscale'; /** Removed, but the list could not be saved. */ isUnsaved?: true }[]
}

export type PhoneCommand =
  | { act: 'on' | 'off' | 'link' | 'renew' | 'erase' | 'list' }
  | { act: 'disconnect'; number: number }

/** What `/incantation`'s args ask of phone access, or undefined for any other text, which is the skill's. */
export function phoneCommand(args: unknown): PhoneCommand | undefined {
  if (typeof args !== 'string') return undefined
  const text = args.trim().toLowerCase().replace(/\s+/g, ' ')
  if (text === 'phones') return { act: 'list' }
  const simple = /^phone (on|off|link|renew|erase)$/.exec(text)
  if (simple) return { act: simple[1] as 'on' | 'off' | 'link' | 'renew' | 'erase' }
  const numbered = /^phone disconnect ([1-9]\d?)$/.exec(text)
  if (numbered) return { act: 'disconnect', number: Number(numbered[1]) }
  return undefined
}

/**
 * The one gate: a command counts when a person typed it, at this computer's prompt, origin `composer`, or over Remote
 * Control, origin `bridge`, and not `sdk`, a peer's or any other kind. P6 found the two origins.
 */
export const mayCommand = (origin: unknown): boolean => ['composer', 'bridge'].includes((origin as { kind?: string } | null | undefined)?.kind ?? '')

/** Signs one phone act, or undefined when the mod holds no key: the service then refuses the act. It takes no `$`: the engine
 *  follows `$` only into functions it can name. */
export type Signer = (act: PhoneProvenAct) => { nonce: string; mac: string } | undefined

/** Whether the service asks a proof for this command. */
export const needsProof = ({ act }: PhoneCommand): boolean => act === 'on' || act === 'link' || act === 'renew' || act === 'erase'

/** The reply to `off`: it says so when phones stay paired (S4.2). */
function offSays({ phones }: PhoneStatus): string {
  const { length } = phones.filter(({ isUnsaved }) => !isUnsaved)
  if (length === 0) return PHONE_COMMAND_SAYS.off
  const [stay, them] = length === 1 ? ['phone stays', 'it'] : ['phones stay', 'them']
  return `Multiplayer is off. ${length} ${stay} paired, and can come back once it is on again. Type /incantation phones to see ${them}, and /incantation phone disconnect <number> to end that.`
}

export const PHONE_COMMAND_SAYS = {
  elsewhere: 'Multiplayer is switched only by what you type, at this computer or over Remote Control. Nothing was changed.',
  awayFirst: 'Be on your home network or its VPN before you open this.',
  away: `Be on your home network or its VPN before you open this.\n${CERTIFICATE_SAYS.usual} ${CERTIFICATE_SAYS.goPast} ${CERTIFICATE_SAYS.compare}`,
  awayOneNetwork: `Be on your home network or its VPN before you open this.\n${CERTIFICATE_SAYS.oneNetwork} ${CERTIFICATE_SAYS.goPast} ${CERTIFICATE_SAYS.compare}`,
  mic: "This computer's mic is on: people near it are heard on the phones.",
  noLink: 'Multiplayer is off, so there is no link. Type /incantation phone on first.',
  noPage: 'The phone room is off, so there is no link to the page.\nNEXT: Type /incantation phone on, then /brigade again.',
  failed: '/incantation phone failed. It may or may not have worked: type /incantation phones to see.',
  number: 'No phone has that number. Type /incantation phones to see the list.',
  off: 'Multiplayer is off. Nothing listens on the network, and every phone was disconnected.',
  erased: "Multiplayer is erased: the joined phones, your display name, the certificate and the switch are gone from this computer. Names already in messages, logs and chats stay. Clear this site's data in each phone's browser.",
  erasedName: " Your own name's certificate files and its phoneName entry in Brigade's settings stay: they are yours to delete.",
  erasedAway: ' Tailscale keeps its certificate for this computer, and the name in its links stays public.',
  tailscaleOn: 'Anywhere, over Tailscale: turn Tailscale on on the phone, then open this:',
  tailscaleWarning: 'It never shows a certificate warning. If one comes, close it and turn Tailscale on.',
  tailscaleUnseen: "Tailscale took this link, but it doesn't open from this computer. Try it on the phone. If it doesn't open there either, update Tailscale and restart it.",
  tailscaleStarting: 'The Tailscale link is not ready yet. Type /incantation phone link again in a minute.',
  tailscaleDown: 'The Tailscale link is not up. The Phone room popup says what to do.',
  atHome: "At home, on this Wi-Fi or your home network's VPN, open this:",
  oneNetworkAtHome: 'Use the link at home only on a network you trust. It closes when this computer leaves this network or Grimoire restarts. Type /incantation phone off if this is not your network.',
  none: 'No phone has joined.',
  everyone: 'Anyone who joins can do everything you can, here and on the Brigade page.',
  linkAt: 'Type /incantation phone link for the link that joins.',
  listLost: 'The list of joined phones could not be read, so it starts empty.\nNEXT: Join again on each phone, with a link from /incantation phone link.',
  unsaved: 'A phone was removed, but the list of phones could not be saved.\nNEXT: Type /incantation phone disconnect <number> for it again, or it can come back.',
  oneNetwork: 'Use it only on a network you trust. It stops when this computer leaves this network or Grimoire restarts. Type /incantation phone off if this is not your network.',
} as const


/** The room's two pages, by the path that a link to each names. */
type RoomPath = 'voice' | 'brigade'

/** The page's address with the room's code after '#', which the phone's page reads and no request carries: opening it is enough to join. */
const joinLink = ({ link, code }: PhoneStatus, path: RoomPath = 'voice'): string | undefined => (link && code ? `${link}${path}#join=${code}` : undefined)

/** Whether phones can come in over Tailscale: `unseen` is a route that this computer can't open itself, and a phone may. */
const isAwayOpen = ({ isOn, away }: PhoneStatus): boolean => isOn && (away?.state === 'up' || away?.state === 'unseen')

/** That a chosen Tailscale link is not there, or nothing when nobody chose it. */
const awayDown = ({ away }: PhoneStatus): string => (away ? `\n\n${away.state === 'starting' ? PHONE_COMMAND_SAYS.tailscaleStarting : PHONE_COMMAND_SAYS.tailscaleDown}` : '')

/** Whether the answer holds a link that joins, at home or over Tailscale. */
const hasJoinLink = (status: PhoneStatus): boolean => joinLink(status) !== undefined || (isAwayOpen(status) && Boolean(status.away?.link && status.away.code))

const linkLine = (link: string): string => `Open this on each phone that should join, on this Wi-Fi or your home network's VPN: ${link}\n${PHONE_COMMAND_SAYS.everyone} The link works until multiplayer is off or you disconnect a phone.`

/** What is wrong with the owner's own name or a certificate, each with its next step. */
const noticesSay = ({ notices = [] }: PhoneStatus): string => notices.map(({ text, next }) => `\n\n${text}\nNEXT: ${next}`).join('')

/** That the home link's certificate is near its end. */
const endsSays = (status: PhoneStatus, now: number): string => (status.certificate !== 'name' && status.endsAt !== undefined && status.endsAt - now < RENEW_MS ? ` The phone certificate ends on ${new Date(status.endsAt).toISOString().slice(0, 10)}. Type /incantation phone renew.` : '')

/** Both ways in, each link with its own words: Tailscale's first once it is seen to work. `atHome` is what an answer adds beside the home link alone. */
function bothSay(status: PhoneStatus, path: RoomPath = 'voice', atHome = ''): string {
  const { away } = status
  const awayLink = joinLink({ ...status, link: away?.link, code: away?.code }, path)
  const homeLink = joinLink(status, path)
  const overTailscale = awayLink && `${PHONE_COMMAND_SAYS.tailscaleOn} ${awayLink}\n${PHONE_COMMAND_SAYS.tailscaleWarning}${away?.state === 'unseen' ? `\n${PHONE_COMMAND_SAYS.tailscaleUnseen}` : ''}`
  const why = status.isHomeWaiting ? 'waiting' : status.why ?? (status.link ? undefined : 'unread')
  const home = why ? HOME_WHY_SAYS[why] : homeLink && `${PHONE_COMMAND_SAYS.atHome} ${homeLink}${atHome}`
  const joins = awayLink || homeLink ? `${PHONE_COMMAND_SAYS.everyone} A link works until multiplayer is off or you disconnect a phone.` : PHONE_COMMAND_SAYS.linkAt
  const links = away?.state === 'up' ? [overTailscale, home] : [home, overTailscale]
  return [...links, joins].filter(Boolean).join('\n\n')
}

/** That multiplayer is on, with the link where the answer has it (S4.6), or why nothing listens. */
export function onSays(status: PhoneStatus, now: number, atHome = ''): string {
  if (!status.isOn) return `${offSays(status)}${noticesSay(status)}`
  if (isAwayOpen(status)) return `Multiplayer is on. ${bothSay(status, 'voice', atHome)}\n\nType /incantation phone off to stop it.${status.link ? endsSays(status, now) : ''}${noticesSay(status)}`
  if (status.why || !status.link) return `Multiplayer is on. ${status.isHomeWaiting ? HOME_WHY_SAYS.waiting : PHONE_WHY_SAYS[status.why ?? 'unread']}${noticesSay(status)}${awayDown(status)}`
  const link = joinLink(status)
  return `Multiplayer is on. ${link ? linkLine(link) : PHONE_COMMAND_SAYS.linkAt} Type /incantation phone off to stop it.${endsSays(status, now)}${noticesSay(status)}${atHome}${awayDown(status)}`
}

const shaSays = (status: PhoneStatus): string => (status.sha256 ? `\n\nCertificate SHA-256: ${status.sha256.toUpperCase().match(/.{2}/g)?.join(':')}` : '')

/** With the owner's own name in the link no warning should come, so there is nothing to compare. */
const shaOfLink = (status: PhoneStatus): string => (status.certificate === 'name' ? '' : shaSays(status))

/** The reply to `link`, or why there is none. */
export function linkSays(status: PhoneStatus, now: number, path: RoomPath = 'voice', atHome = ''): string {
  if (!status.isOn) return path === 'voice' ? PHONE_COMMAND_SAYS.noLink : PHONE_COMMAND_SAYS.noPage
  if (isAwayOpen(status)) return `${bothSay(status, path, `${atHome}${shaOfLink(status)}`)}${noticesSay(status)}`
  const link = joinLink(status, path)
  return link ? `${linkLine(link)}${shaOfLink(status)}${noticesSay(status)}${atHome}${awayDown(status)}` : onSays(status, now)
}

/** `/incantation phones`: each joined phone with its number, person, name and when it was last seen. No address: the reply goes to the model's provider. */
export function listSays(status: PhoneStatus, now: number): string {
  const head = `${onSays(status, now)}${status.isListLost ? `\n\n${PHONE_COMMAND_SAYS.listLost}` : ''}${status.phones.some(({ isUnsaved }) => isUnsaved) ? `\n\n${PHONE_COMMAND_SAYS.unsaved}` : ''}`
  if (status.phones.length === 0) return `${head}\n\n${PHONE_COMMAND_SAYS.none}${shaOfLink(status)}`
  const ago = (at: number) => {
    const minutes = Math.max(0, Math.round((now - at) / 60000))
    return minutes < 1 ? 'now' : minutes < 60 ? `${minutes} min ago` : minutes < 1440 ? `${Math.round(minutes / 60)} h ago` : `${Math.round(minutes / 1440)} d ago`
  }
  // Beside a phone that came over Tailscale the other way in is home, as in the popup. With an own name in play it keeps its two words.
  const isHomeSaid = status.ownName === undefined && status.phones.some(({ way }) => way === 'tailscale') && !status.phones.some(({ way }) => way === 'name')
  const rows = status.phones.map(({ person, phone, mark, seenAt, way, isUnsaved }, i) => `${i + 1}. ${person} on "${phone}"${typeof mark === 'string' && /^[0-9a-f]{4}$/.test(mark) ? ` (phone ${mark})` : ''}${way === 'name' ? ', by name' : way === 'address' ? (isHomeSaid ? ', at home' : ', by address') : way === 'tailscale' ? ', over Tailscale' : ''}, ${isUnsaved ? 'removed but not saved' : `seen ${ago(seenAt)}`}`)
  return `${head}\n\n${rows.join('\n')}\n\nType /incantation phone disconnect <number> to disconnect one.${shaOfLink(status)}`
}

const started = atom({ plugin: 'grimoire', key: 'start' } as const, { sessionId: '', transcript: '' })

function isStatus(value: unknown): value is PhoneStatus {
  return typeof value === 'object' && value !== null && typeof (value as PhoneStatus).isOn === 'boolean' && Array.isArray((value as PhoneStatus).phones)
}

async function ask($: EngineInterface, phone: object): Promise<PhoneStatus | { refused: string; next?: string }> {
  const { config } = dataPlace($.plugin.root, $.plugin.name, await read($, started))
  if (config === undefined) return { refused: BROWSER_SAYS.noFolder }
  const server = await $.mcp.connect('brigade')
  if (!server.isConnected) return { refused: BROWSER_SAYS.noAnswer }
  const answer = (await $.mcp.call(server.server, 'status', { engine: { config, phone } })) as { isError?: boolean; content?: unknown }
  const given = engineAnswer(answer)
  if (given && 'refused' in given) return given
  const text = (answer.content as { text?: unknown }[] | undefined)?.[0]?.text
  const parsed = typeof text === 'string' ? (JSON.parse(text) as unknown) : undefined
  if (isStatus(parsed)) return parsed
  if (typeof (parsed as { refused?: unknown } | undefined)?.refused === 'string') return { refused: (parsed as { refused: string }).refused }
  return { refused: BROWSER_SAYS.updating }
}

/** Whether this computer's mic is heard now: a listener writes a level that is not muted, and no phone holds the mic. */
async function isMicOpen($: EngineInterface): Promise<boolean> {
  try {
    const home = homeFrom(await $.env.get('USERPROFILE'), await $.env.get('HOME'))
    if (home === undefined) return false
    const frame = parseLevels(String(await $.fs.read(levelsFile(home))), Number(await $.clock.now()))
    if (frame === null || frame.word === 'muted') return false
    const holder = await $.fs.read(micFile(home)).then(String, () => '')
    return !['phone', 'left'].includes(holder.trim())
  } catch {
    return false
  }
}

/** What a reply over Remote Control says beside the home link: the reader is away from this computer. */
function awaySays({ oneNetwork, certificate }: PhoneStatus): string {
  const own = certificate === 'name' ? CERTIFICATE_SAYS.byName : certificate ? `${CERTIFICATE_SAYS[certificate]} ${CERTIFICATE_SAYS.compare}` : undefined
  return `\n\n${own ? `${PHONE_COMMAND_SAYS.awayFirst}\n${own}` : oneNetwork ? PHONE_COMMAND_SAYS.awayOneNetwork : PHONE_COMMAND_SAYS.away}`
}

/** That this computer's mic is heard on the phones, for a reader who is away, whichever link they take. */
async function micSays($: EngineInterface): Promise<string> {
  return (await isMicOpen($)) ? `\n${PHONE_COMMAND_SAYS.mic}` : ''
}

/** The whole reply to `link`: over Remote Control with what to know before opening it. */
async function linkReply($: EngineInterface, given: PhoneStatus, now: number, isRemote: boolean, path: RoomPath = 'voice'): Promise<string> {
  if (!isRemote || !hasJoinLink(given)) return linkSays(given, now, path)
  const mic = await micSays($)
  return isAwayOpen(given) ? `${linkSays(given, now, path, awaySays(given))}${mic}` : linkSays(given, now, path, `${awaySays(given)}${mic}`)
}

/** `/brigade` and `/incantation browser` over Remote Control (GRIM-712, GRIM-724): the link that joins on the Brigade page or the voice page, or why there is none. */
export async function pageLink($: EngineInterface, sign: Signer, path: RoomPath): Promise<{ text: string; isLinked: boolean }> {
  const proof = sign('link')
  const given = await ask($, { link: {}, ...(proof ? { proof } : {}) })
  if ('refused' in given) return { text: refusal(given), isLinked: false }
  return { text: await linkReply($, given, Date.now(), true, path), isLinked: hasJoinLink(given) }
}

const refusal = ({ refused, next }: { refused: string; next?: string }) => `${refused.endsWith('.') ? refused : `${refused}.`}${next === undefined ? '' : `\nNEXT: ${next}`}`

/** Answers one command, as the owner reads it. `isRemote` is one typed over Remote Control. */
export async function replyTo($: EngineInterface, asked: PhoneCommand, sign: Signer, isRemote = false, now = Date.now()): Promise<string> {
  const proven = async (input: object, act: PhoneProvenAct) => {
    const proof = sign(act)
    return ask($, { ...input, ...(proof ? { proof } : {}) })
  }
  if (asked.act === 'on' || asked.act === 'off' || asked.act === 'renew') {
    if (asked.act === 'on') markTypedOn(Number(await $.clock.now()))
    const given = asked.act === 'off' ? await ask($, { off: {} }) : await proven({ [asked.act]: {} }, asked.act)
    if ('refused' in given) return refusal(given)
    if (asked.act === 'off') return offSays(given)
    // Where no system marks a network Private, the reply is the only warning a typed command gives.
    const isShown = asked.act === 'on' && given.isOn
    const isAway = isAwayOpen(given)
    const warning = isShown && given.link && given.oneNetwork ? `${isAway ? '\n' : ' '}${given.away ? PHONE_COMMAND_SAYS.oneNetworkAtHome : PHONE_COMMAND_SAYS.oneNetwork}` : ''
    const away = isShown && isRemote && given.link ? awaySays(given) : ''
    const mic = isShown && isRemote && (given.link || isAway) ? await micSays($) : ''
    // Whoever renews from afar checks the new certificate by it, on each phone.
    const sha = asked.act === 'renew' ? shaSays(given) : ''
    return isAway ? `${onSays(given, now, `${warning}${away}`)}${mic}${sha}` : `${onSays(given, now, `${warning}${away}${mic}`)}${sha}`
  }
  if (asked.act === 'link') {
    const given = await proven({ link: {} }, 'link')
    if ('refused' in given) return refusal(given)
    return linkReply($, given, now, isRemote)
  }
  if (asked.act === 'erase') {
    const given = await proven({ erase: {} }, 'erase')
    return 'refused' in given ? refusal(given) : `${PHONE_COMMAND_SAYS.erased}${given.ownName ? PHONE_COMMAND_SAYS.erasedName : ''}${given.away ? PHONE_COMMAND_SAYS.erasedAway : ''}`
  }
  const listed = await ask($, { status: {} })
  if ('refused' in listed) return refusal(listed)
  if (!('number' in asked)) return listSays(listed, now)
  const target = listed.phones[asked.number - 1]
  if (!target) return PHONE_COMMAND_SAYS.number
  const given = await ask($, { disconnect: { id: target.id } })
  return 'refused' in given ? refusal(given) : listSays(given, now)
}
