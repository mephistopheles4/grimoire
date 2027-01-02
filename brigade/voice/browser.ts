// The Incantation page of a Claude Code chat, in a browser on this computer
// (incantation C27). The Brigade service answers it, on a web server and
// a sign-in of its own. It shows and switches the listener that a chat started, as the mod's band
// does and by the same files. It starts no listener. While voice is on, the page may hold the mic
// itself and play the chat's lines, through a socket of its own (incantation C28).
//
// The heard lines of the chat that holds voice come from that chat's mod and are kept here, in memory
// only, for that chat's own page and one it was picked on, for joined phones and for the installed app, which is any page that
// a kept key signed in (incantation C48, C173). No heard word goes to a file, a log, an error or any
// answer but their `voice_view`.

import { randomBytes } from 'node:crypto'
import { homedir } from 'node:os'
import { SESSION_ID } from '../roster.ts'
import type { BrowserAnswer, VoiceInput } from '../start-run.ts'
import type { ChatFacts, ChatNames } from '../service/chat-names.ts'
import type { Answer, Args, Caller, RoomList } from '../service/members.ts'
import { TAG_NAME as NAME } from '../mic-view.ts'
import type { JoinedChat, RoomApp } from '../mic-view.ts'
import type { Way } from '../service/phone-store.ts'
import type { After, PhoneStatus } from '../service/room-door.ts'
import type { ShownTurn } from '../service/room.ts'
import { askStart, previewMic, readJoined, readMic, readMicFrom, readSpeakers, readSpoken, readStarting, reloadMic, removeJoined, stopMic, writeMicCommand } from '../service/mic.ts'
import type { Mic } from '../service/mic.ts'
import { openOpenChats } from '../service/open-chats.ts'
import type { OpenChats } from '../service/open-chats.ts'
import { openStarting } from '../service/starting.ts'
import type { StartShown } from '../service/starting.ts'
import type { LeadAsks } from '../service/lead-asks.ts'
import type { Opener } from '../service/opener.ts'
import { knowsPage, versionsDiffer } from '../service/phone-sound.ts'
import type { SharedSound } from '../service/phone-sound.ts'
import { refusalOf } from '../service/seats.ts'
import { openWeb } from '../service/web.ts'
import { KEEP_REFUSALS, KEEP_REFUSAL_NEXTS, REFUSALS, SEAT_REFUSALS, SOUND_REFUSALS, SOUND_REFUSAL_NEXTS, VOICE_PAGE_SAYS, voiceListRefusal } from '../service/words.ts'
import { voiceChats } from './chats.ts'
import { browserVoicePage } from './page.ts'
import { openPageKeys } from './page-keys.ts'
import { keptPortOf, keptPorts } from './page-port.ts'
import { openPageSound } from './page-sound.ts'
import { applyWispPatch, readWispSettings, runOffVoicePreview, validateWispAction } from './settings.ts'
import { openSetup } from './setup.ts'
import type { RunSetup, StartSetup } from './setup.ts'
import { REFUSED } from './tools.ts'
import type { WsModule } from '../service/mcp-types.ts'

export type VoiceBrowser = {
  /** Answers one call of a mod, with what its `engine` input holds. */
  call(who: Caller, engine: Args, meta: unknown): Promise<Answer>
  /** How many calls of the page a restart waits for: not those that only wait for voice to start or end. */
  answering(): number
  /** Answers one call of a phone's page, for the phone listener, which says what a phone may call
   *  (docs/spec/incantation/03-modules.md): as this computer's page has it, but for the
   *  setup, the pop-out and the computer's sound. `tag` is the calling phone's own, which its view marks `me` among those heard
   *  (incantation C55). */
  page(body: unknown, tag?: string, after?: After, phone?: string): Promise<object>
  /** The session of the chat on that connection, once its mod made a voice call. */
  chatOn(connection: string): string | undefined
  close(): void
  /** A turn that went to a joined chat of a voice room, for the page's list, and one that did not get there after all (GRIM-624). */
  heardForJoined(turn: ShownTurn): void
  lostForJoined(n: number): void
  /** Phones were removed, or all of them cut off: a press that one of them made counts no more (incantation C202). */
  phonesGone(ids?: readonly string[]): void
  /** A connection closed: the list of chats (incantation C124) is off if it held voice, until that chat starts voice again, and no page lists that chat any more. */
  left(connection: string): void
  /** How many lines the list holds. Here for the tests. */
  heardCount(): number
}

export type VoiceBrowserOptions = {
  opener: Opener
  /** The folder of the pinned packages (../service/deps.ts): the page's QR code comes from there. */
  depsDir: string
  /** The pinned `ws`, which reads the page's sound socket (../service/sound-socket.ts). */
  ws: WsModule
  /** Hears that a call has been answered. */
  answered(): void
  failed(what: string, problem: unknown): void
  /** Here for the tests. */
  home?: string
  applySettings?: typeof applyWispPatch
  previewOffVoice?: typeof runOffVoicePreview
  /**
   * Multiplayer voice for this computer's page (docs/spec/incantation/03-modules.md): what it is now, or it
   * turned on or off, or the owner's display name saved (S6.8.1), or a joined phone removed by its handle (S4.6), as the page
   * draws it; or why the name was not saved.
   */
  multiplayer?(change: RoomChange, after?: After, phone?: string): Promise<Multiplayer | { refused: string }>
  /** Who can join the voice room of the chat on this connection, with the chat of the id `add` brought in first (incantation C129). */
  chats?(connection: string, add?: string): Promise<RoomList | undefined>
  /** The name that Brigade shows for the chat on this connection, or undefined for one that has none. */
  nameOf?(who: Caller): string | undefined
  /** What the pages call each chat (../service/chat-names.ts). */
  names?: Pick<ChatNames, 'of' | 'fresh'>
  /** The open chats, which the Brigade page lists too. */
  here?: OpenChats
  /** What a mod's `here` is answered beside nothing: whether to make its chat a lead (../service/lead-asks.ts). */
  answerHere?: LeadAsks['here']
  /** The owner's display name, or undefined for none (docs/spec/incantation/03-modules.md). */
  ownerName?(): string | undefined
  /** How many phones are joined: who is heard goes to the pages only while one is (incantation C55). With none, never. */
  joined?(): number
  /** The service's state folder, where the page's port is kept (incantation C28). With none, a new port at each link. */
  folder?: string
  /** The service's one pipe to the listener, which the phone listener shares (incantation C28). With none, the page holds no mic. */
  sound?: SharedSound
  /** Hears of one counted event: a refused socket, by its reason. Nothing else. */
  counted?(what: string): void
  /** Here for the tests: what runs setup.mjs for the setup wizard (incantation C57). */
  setupRun?: RunSetup
  setupStart?: StartSetup
}

/** What the popup draws of phone access: names and a handle alone, no address, store id or key of a phone. */
export type Multiplayer = {
  /** The join code, which makes the address a link that joins. */
  code?: string
  /** The owner's display name, which the popup's field opens with (S6.8.1). */
  owner?: string
  isOn: boolean; link?: string; why?: string
  /** The owner set a name of their own for the room, whose certificate files and settings entry an erase leaves. */
  hasName?: true
  /** The link takes the owner's own name, which brings no certificate warning, or the address in its place while the name's certificate is not good or the name leads elsewhere. */
  certificate?: 'name' | 'fallback' | 'elsewhere'
  /** What is wrong with that name or a certificate, and what to do. */
  notices?: { text: string; next: string }[]
  /** Who joins gets the Brigade page too, and steers there: the service's room alone (GRIM-680). */
  steers?: true
  /** The page may renew and erase: not one in an app's frame (GRIM-514). */
  controls?: true
  /** In the answer to a renew: whether the room now has a new certificate. */
  renewed?: boolean
  /** The room opens on the network it was turned on for and no other, as on macOS and Linux (docs/adr/0086). */
  oneNetwork?: true
  /** The list of joined phones could not be read, so each phone joins again. */
  isListLost?: true
  /** The way in over Tailscale, with its own join code beside its link. An app's frame gets the state, and the name, link and code only with `up` and `unseen`. */
  away?: PhoneStatus['away'] & { code?: string }
  /** The home link closed at a restart, and `home` opens it. */
  isHomeWaiting?: true
  /** Each joined phone, with the handle **Remove** sends back (S4.6). `isYours` is the one whose page asks, and `isUnsaved` one whose removal could not be saved yet. */
  joined: { person: string; phone: string; ref: string; mark?: string; way?: Way; isYours?: true; isUnsaved?: true }[] }
/** The longest DNS name. The room takes a yes only when it is the name that Tailscale gives. */
const MAX_NAME = 253
/** A handle of S4.6, as the service makes it. */
const REF = /^[0-9a-f]{16}$/

/** How long a page's call waits for voice to start or end, and how often it looks. */
const NEXT_MS = 9 * 1000
const LOOK_MS = 250
/** A page that has not asked for this long has gone. */
const THERE_MS = 10 * 1000

type PageAnswer = { data: object } | { refused: string }

/** One line of the list, as the page gets it (incantation C48). */
export type Line = {
  from: 'mic' | 'phone' | 'chat'; who: string; phone?: string; text: string
  /** The joined chat, by name, that a turn of the owner's was for. */
  to?: string
  /** A line of a joined chat's own: `who` is its name. */
  joined?: true
}
/** One chat of the voice room, the one that runs voice first (GRIM-624). */
export type RoomChat = { name: string; app: RoomApp; is?: JoinedChat['is'] }
/** Who is in the room that `app` runs, or nothing with nobody joined. */
export function inRoom(app: RoomApp, home = homedir()): { inRoom?: RoomChat[] } {
  // Each one's name, app and state, and never its Brigade id: a phone reads this.
  const chats = readJoined(home).map(({ name, app, is }): RoomChat => ({ name, app, ...(is && { is }) }))
  return chats.length > 0 ? { inRoom: [{ name: readWispSettings(home).name, app }, ...chats] } : {}
}

/** One source heard now, for the chips beside the creature (incantation C55): a name at most, never a tag or a phone's name. */
export type Speaker = { from: 'mic' | 'phone'; who?: string; host?: true; me?: true }
/** Who holds voice, or opened the page: a mod's connection and its chat. */
type Chat = { connection: string; chat: string }
/**
 * What the service knows of one page, from its link or from its key. `pageKey` is what the mod that opened it was given for it: a
 * chat's id is no secret, and its connection changes when its app reconnects, so a new connection gets the page's list by this
 * alone (incantation C48). `isInPane`: it was opened in the Browser pane of Claude Desktop, whose tools the chat's model
 * holds (incantation C28). `isSetup`: by `/incantation install`, so it opens on the setup's summary (incantation C64).
 */
type PageFacts = { opener?: Chat; pageKey?: string; isInPane: boolean; isSetup: boolean; isByKey: boolean
  /** `opener` was picked on the page's list, so no key brings its page along when it reconnects (incantation C176). */
  isPicked?: true
  /** Where that chat started voice since, while the page has not got it back. */
  lost?: Chat }
/** A page that a kept key signed in, called the installed app: no chat opened it, and it takes nothing from the last link's page (ADR 0101). */
const BY_KEY: Readonly<PageFacts> = { isInPane: false, isSetup: false, isByKey: true }

/** What a phone's page says the owner is called with no display name set (docs/spec/incantation/03-modules.md). */
export const NO_OWNER_NAME = 'the owner'
/** A coarse cap on what the page passes on, room for spaces around a name; `nameOf` in the service holds S6.1's 32. */
const MAX_OWNER = 64

export type RoomChange = { isOn?: boolean; owner?: string; remove?: string; renew?: true; erase?: true; away?: 'look' | 'again' | 'stop' | { name: string }; home?: true }
/** One press of the phone room's switch, as this page and the Brigade page send it: at most one change, or undefined for anything else. */
export function roomChange(inputs: unknown): RoomChange | undefined {
  const { isOn, owner, remove, renew, erase, away, home } = (inputs ?? {}) as Args
  // One press changes one thing (S6.8.1, S4.6).
  if ([isOn, owner, remove, renew, erase, away, home].filter(one => one !== undefined).length > 1) return undefined
  if (isOn !== undefined) return typeof isOn === 'boolean' ? { isOn } : undefined
  if (owner !== undefined) return typeof owner === 'string' && owner.length <= MAX_OWNER ? { owner } : undefined
  if (remove !== undefined) return typeof remove === 'string' && REF.test(remove) ? { remove } : undefined
  if (renew !== undefined) return renew === true ? { renew } : undefined
  if (erase !== undefined) return erase === true ? { erase } : undefined
  if (home !== undefined) return home === true ? { home } : undefined
  if (away !== undefined) {
    if (away === 'look' || away === 'again' || away === 'stop') return { away }
    const { name } = (away ?? {}) as Args
    return typeof name === 'string' && name.length <= MAX_NAME ? { away: { name } } : undefined
  }
  return {}
}

/** How long the pop-out sign's answer has to reach the pane's page before the new page ends it, and what that page says. */
const POP_OUT_MS = 200
export const POP_OUT_SAYS = 'Opening this page in your browser.'

/** The newest lines the list keeps, and the most of one line (incantation C48). */
const MAX_LINES = 40
const MAX_TEXT = 4000
/** The newest spoken lines the listener keeps, as the page's MAX_SAID. */
const MAX_SAID = 20

/** How many of the lines said are new. Only a full list drops its first ones. The page's own rule, `addedTo` in page.js. */
export function addedTo(before: readonly string[], after: readonly string[]): number {
  for (let added = 0; added < after.length; added++) {
    const kept = after.slice(0, after.length - added)
    const isWhole = kept.length === before.length || after.length === MAX_SAID
    if (isWhole && kept.length <= before.length && kept.every((line, n) => line === before[before.length - kept.length + n])) return added
  }
  return after.length
}

const TAGS: [RegExp, (m: RegExpExecArray) => Omit<Line, 'text'>][] = [
  [/^\[voice\] ([^]*)$/u, () => ({ from: 'mic', who: 'You' })],
  [new RegExp(`^\\[voice from (${NAME}) on "(${NAME})"\\] ([^]*)$`, 'u'), m => ({ from: 'phone', who: m[1]!, phone: m[2]! })],
]

/** Who said a heard line and where, from the tag it came in with (incantation C48). A tag that matches none is a mic line with its whole text. */
export function heardLine(text: string): Line {
  for (const [tag, who] of TAGS) {
    const m = tag.exec(text)
    if (m) return { ...who(m), text: m[m.length - 1]! }
  }
  return { from: 'mic', who: 'You', text }
}

/**
 * The owner's lines under the owner's display name, when one is set, marked `(host)`, which no name can hold (incantation C36,
 * docs/spec/incantation/03-modules.md). No other name can be `You`: S6.1 refuses it. A phone's tag that does not parse, as with a name that starts
 * with a hyphen, falls back to a mic line with its whole text: that is no line of the owner's, so it keeps `You`.
 * The chat's lines go under the familiar's name. Both hosts of a phone room name lines by this (docs/spec/incantation/03-modules.md).
 */
export function namedLines(kept: readonly Line[], owner: string | undefined, chatName: string, isPhone = false): Line[] {
  const isOwners = (line: Line) => line.who === 'You' && line.from !== 'chat' && !(line.from === 'mic' && line.text.startsWith('[voice from '))
  return kept.map(line => {
    if (line.from === 'chat') return line.joined ? line : { ...line, who: chatName }
    if (owner && isOwners(line)) return { ...line, who: `${owner} (host)` }
    // On a phone `You` is not the reader, so with no display name the owner's lines are the host's (revision 18).
    if (isPhone && isOwners(line)) return { ...line, who: '(host)' }
    return line
  })
}

/** The mic with the room's word in place of this computer's own mute, as joined devices get it (incantation C55). */
export const micOfRoom = (mic: Mic): Mic => (mic.word === 'muted' && mic.room ? { ...mic, word: mic.room } : mic)

/**
 * Who is heard now, in the listener's order (incantation C55), from its tags ('' the PC's mic). The owner's mic and
 * phone are the host, under the display name when one is set; any other phone is its person's name. `me` marks the
 * calling phone's own.
 */
export function speakersOf(tags: readonly string[], owner: string | undefined, me: string | undefined): Speaker[] {
  return tags.map(tag => {
    const line = tag === '' ? { from: 'mic' as const, who: 'You' } : heardLine(`${tag} `)
    const from = line.from === 'phone' ? 'phone' : 'mic'
    const isHost = line.who === 'You'
    const who = isHost ? owner : line.who
    return { from, ...(who ? { who } : {}), ...(isHost && { host: true as const }), ...(tag !== '' && tag === me && { me: true as const }) }
  })
}

export function openVoiceBrowser({ opener, depsDir, ws, answered, failed, home, applySettings = applyWispPatch, previewOffVoice = runOffVoicePreview, multiplayer, chats, nameOf, names, here = openOpenChats(), answerHere = () => ({}), ownerName = () => undefined, joined = () => 0, folder, sound, counted, setupRun, setupStart }: VoiceBrowserOptions): VoiceBrowser {
  /** Where the page's press starts voice: the chat that opened it, or the one that has started voice since. */
  let pageChat: Chat | undefined
  /** Where a phone's press does: that chat, or the one that sent a phone here since. */
  let phoneChat: Chat | undefined
  /** When the page last asked, or was opened. */
  let seenAt = 0
  /** What ends each call that waits. */
  const waiting = new Set<() => void>()
  /** What ends each waiting call of a phone that has no known chat, and of every phone. */
  const phonesWaiting = new Set<() => void>()
  const everyPhoneWaiting = new Set<() => void>()
  /** Takes the next link in place of the browser. */
  let takeLink: ((link: string) => void) | undefined
  /** The chat that holds voice: the connection and chat of the mod's last `started` (incantation C48). */
  let holder: Chat | undefined
  /** Of the newest link, whose page may not have signed in yet, and of each page that has. */
  let linked: PageFacts | undefined
  const facts = new WeakMap<object, PageFacts>()
  /** Of the page that signed in last: it goes on while a newer link waits. */
  let shown: PageFacts | undefined
  /** The page's port changed, so every kept sign-in ended, and no link has said so yet. */
  let hasMoved = false
  /** What was said in this voice, the newest last, and the spoken lines as last read. */
  let lines: Line[] = []
  let spokenSeen: string[] = []
  /** The lines of the turns for joined chats, by the listener's number, which a "wait" to several chats has once. None for a turn that
   *  stands in the list as the room chat's line: a later copy is skipped, and a loss takes nothing out. */
  const toJoined = new Map<number, Line[]>()
  /** The holder's voice has ended: a heard line that comes after its `ended` is kept nowhere until the next `started`. */
  let isOver = false
  /** The holder's connection closed with no word that its voice ended, so the voice that runs may be another app's. */
  let hasLeft = false
  /** The chat that each phone pressed **Start listening** for, by the phone's store id (two phones may have the same names), until a voice starts; and whose press that voice answers (incantation C197). */
  const startsAsked = new Map<string, string>()
  let askedBy = new Set<string>()
  /** The start that the last press asked for, and how far it has got (incantation C199). */
  const starting = openStarting()
  /** Serializes Wisp settings writes and previews. */
  let settingsTurn: Promise<unknown> = Promise.resolve()
  let isPreviewing = false
  function settingsInTurn<T>(fn: () => Promise<T>): Promise<T> {
    const next = settingsTurn.then(fn, fn)
    settingsTurn = next.catch(() => {})
    return next
  }

  /** The setup wizard's acts (incantation C57). A listener of any chat or app holds the mic. */
  const wizard = openSetup({ home: home ?? homedir(), isVoiceOn: () => readMic(home) !== null, ...(setupRun ? { run: setupRun } : {}), ...(setupStart ? { start: setupStart } : {}) })
  const pageSound = openPageSound({ ws, ...(sound ? { sound } : {}), ...(counted ? { counted } : {}) })
  const keys = folder === undefined ? undefined : openPageKeys(folder, 'page-keys.json', { failed })
  const pagePort = (at: string) => {
    const port = keptPortOf(at, 'page-port.json')
    if (keys?.endIfMoved(port)) hasMoved = true
    return port
  }
  const web = openWeb({
    page: browserVoicePage(depsDir),
    answer: (body, caller) => answerPage(body, false, caller),
    opener: { ...opener, open: async link => (takeLink ? takeLink(link) : opener.open(link)) },
    answered,
    ended: () => [...waiting].forEach(end => end()),
    failed,
    // Every OS with an opener: each runs by full path with a fixed environment, never the service's own (incantation C28).
    platforms: ['win32', 'darwin', 'linux'],
    ...(folder === undefined ? {} : { keptPort: () => pagePort(folder), apartFrom: () => keptPorts(folder) }),
    ...(keys ? { keys } : {}),
    signedIn: (page, isByKey) => {
      if (isByKey) seenAt = Date.now()
      shown = isByKey ? BY_KEY : (linked ?? { ...BY_KEY, isByKey: false })
      facts.set(page, shown)
    },
    upgrade: (request, socket, caller, head) => pageSound.upgrade(request, socket, caller, head),
    ...(counted ? { counted } : {}),
  })
  // The app that the browser installed opens with no link, so its port is there from the start (ADR 0101).
  void web.stand()

  // --- the page's calls (S3) ---

  /** Whether a listener is there. With none, the list is emptied (incantation C48). */
  const isOnNow = () => {
    const isOn = readMic(home) !== null
    if (!isOn) emptyLines()
    else sound?.syncRoom()
    return isOn
  }

  function emptyLines(): void {
    lines = []
    toJoined.clear()
  }

  function forget(): void {
    emptyLines()
    spokenSeen = readSpoken(home).map(({ text }) => text)
  }

  /** Adds the spoken lines that are new since the last read, then the line given (incantation C48). */
  function add(line?: Line): void {
    const spoken = readSpoken(home)
    const texts = spoken.map(({ text }) => text)
    const added = addedTo(spokenSeen, texts)
    spokenSeen = texts
    const said = spoken.slice(spoken.length - added).map(({ text, by }): Line => (by ? { from: 'chat', who: by, joined: true, text } : { from: 'chat', who: 'Chat', text }))
    lines = [...lines, ...said, ...(line ? [line] : [])].slice(-MAX_LINES)
  }

  /** Whether every chat was given these words: a whole turn of "wait" alone goes to all, and is one line. */
  const isForAll = (text: string) => /^\W*wait\W*$/i.test(text)
  const newestHeard = () => lines.findLast(line => line.from !== 'chat')

  /** A turn that went to a joined chat, which the mod never hears of. One handed over is in the list already. */
  function heardForJoined({ n, to, text, tag, isHanded }: ShownTurn): void {
    if (holder === undefined || isOver || !isOnNow() || toJoined.has(n)) return
    const newest = newestHeard()
    if (!isHanded && newest?.text === text && newest.to === undefined && isForAll(text)) return void toJoined.set(n, [])
    const line = { ...heardLine(`${tag ?? '[voice]'} ${text}`), to }
    line.text = line.text.slice(0, MAX_TEXT)
    const handed = isHanded ? linesOf(line.who, text) : []
    for (const line of handed) line.to = to
    toJoined.set(n, handed.length > 0 ? handed : [line])
    if (toJoined.size > MAX_LINES) toJoined.delete(toJoined.keys().next().value as number)
    if (handed.length === 0) add(line)
  }

  /** That speaker's newest lines that hold this turn: a long one came in pieces, and others may have come since. */
  function linesOf(who: string, text: string): Line[] {
    const bare = (words: string) => words.replace(/\s+/g, '')
    const whole = bare(text)
    const own = lines.filter(line => line.from !== 'chat' && line.who === who && line.to === undefined)
    for (let end = own.length; end > 0; end--) {
      let words = ''
      for (let start = end - 1; start >= 0 && words.length < whole.length; start--) {
        words = bare((own[start] as Line).text) + words
        if (words === whole) return own.slice(start, end)
      }
    }
    return []
  }

  /** A joined chat did not get that turn, and the room chat gets it: the mod brings it as its own line. */
  function lostForJoined(n: number): void {
    const lost = toJoined.get(n) ?? []
    toJoined.delete(n)
    lines = lines.filter(line => !lost.includes(line))
  }

  /** The open chats, each of which can take a press on Start listening (incantation C173), as the pages list them. One with no title goes by the name Brigade has for it, if any. */
  function chatsHere(): ({ chat: string } & ChatFacts)[] {
    const chats = [...new Map(here.all().map(({ chat, who }) => [chat, who]))]
    const facts = names?.of(chats.map(([session, who]) => ({ session, name: nameOf?.(who), folder: who.folder })))
    return chats.map(([chat], n) => ({ chat, ...facts?.[n] }))
  }

  /** The list changed, so each page that waits and may show it hears at once. */
  here.onChange(() => [...waiting, ...phonesWaiting].forEach(end => end()))

  /** A start has another step, so each page that waits hears at once. */
  const startChanged = () => [...waiting, ...everyPhoneWaiting].forEach(end => end())

  /** Where that chat is open now. Its id counts first, as its window may hold another chat by now and a second window this one. */
  function hereNow(one: Chat): Chat | undefined {
    const open = here.all().map(({ who, chat }): Chat => ({ connection: who.connection, chat }))
    return open.find(now => isSame(now, one)) ?? open.find(({ chat }) => chat === one.chat) ?? open.find(({ connection }) => connection === one.connection)
  }

  /**
   * The chat that a page's press starts voice in with none picked, or undefined when the page has to list the chats: none is known, or
   * it has closed (incantation C175). A chat that came back on a new connection is known by its id, and one with a new id by its connection.
   */
  function knownChat(isPhone: boolean, page?: PageFacts): Chat | undefined {
    // Another chat may have used voice last and closed, while the one that opened the page, or was picked on it, is open.
    const known = page?.isByKey ? [] : isPhone ? [phoneChat] : [pageChat, page?.opener]
    return known.find(one => one && hereNow(one))
  }

  const isSame = (a: Chat | undefined, b: Chat | undefined) => a !== undefined && b !== undefined && a.connection === b.connection && a.chat === b.chat

  /** Whether `one` is the chat picked on this page, also on a new connection or under a new session id. */
  const isPickedOn = (page: PageFacts | undefined, one: Chat) => page?.isPicked === true && [page.opener, page.lost].some(own => own?.chat === one.chat || own?.connection === one.connection)

  /** The picked chat of a page that lost it: it holds voice on a new connection or under a new session id, and the page has none of it until a press (incantation C176). */
  function lostOn(page?: PageFacts): Chat | undefined {
    return holder && !isOver && !isSame(page?.opener, holder) && isPickedOn(page, holder) ? holder : undefined
  }

  /** Answers when voice is no longer as the page knows it, and at the latest after `NEXT_MS`. A phone's
   *  wait is not this computer's page: it keeps no page counted as there, and no restart waits less for it. */
  function next(isOn: unknown, isPhone: boolean, page?: PageFacts): Promise<PageAnswer> {
    if (!isPhone) seenAt = Date.now()
    return new Promise(done => {
      const end = () => {
        clearInterval(looks)
        clearTimeout(patience)
        waiting.delete(end)
        phonesWaiting.delete(end)
        everyPhoneWaiting.delete(end)
        done({ data: { isOn: isOnNow(), ...(!isOnNow() && startShown(isPhone, page).start && { isStarting: true }) } })
      }
      const look = () => void (isOnNow() !== isOn && end())
      const looks = setInterval(look, LOOK_MS)
      const patience = setTimeout(end, NEXT_MS)
      if (!isPhone) waiting.add(end)
      else {
        everyPhoneWaiting.add(end)
        if (knownChat(true) === undefined) phonesWaiting.add(end)
      }
      look()
    })
  }

  const named = (kept: Line[], isPhone = false): Line[] => namedLines(kept, ownerName(), readWispSettings(home ?? homedir()).name, isPhone)
  const speakersNow = (me: string | undefined): Speaker[] => speakersOf(readSpeakers(home), ownerName(), me)

  /** The step of a start, for the installed app, a phone, and a page that may start voice in that chat. */
  function startShown(isPhone: boolean, page?: PageFacts): { start?: Omit<StartShown, 'chat'> } {
    const now = starting.now()
    const known = knownChat(isPhone, page)
    if (now === undefined || !(isPhone || page?.isByKey || known === undefined || known.chat === now.chat)) return {}
    const { chat: _, ...start } = now
    return { start }
  }

  function view(isPhone: boolean, page?: PageFacts, me?: string, phone?: string): PageAnswer {
    const pcMic = readMic(home)
    const mic = pcMic && isPhone ? micOfRoom(pcMic) : pcMic
    // A phone's page says whose session it is (docs/spec/incantation/03-modules.md).
    const host = isPhone ? { host: ownerName() ?? NO_OWNER_NAME } : {}
    const wisp = { wisp: readWispSettings(home ?? homedir()) }
    // Debug mode is on (GRIM-429 S3.3a): every page shows its badge, a phone's included.
    const debug = readWispSettings(home ?? homedir()).debugTrace ? { debug: true } : {}
    // The page in the Browser pane shows its pop-out sign (incantation C28, GRIM-326).
    const pane = page?.isInPane ? { inPane: true } : {}
    const asked = page?.isSetup ? { setup: true } : {}
    // Signed in by a kept key, so the page takes no mic before a press (ADR 0101).
    const byKey = page?.isByKey ? { byKey: true } : {}
    // Its port is not the kept one (S7.2), so nothing is installed from there. A phone is not told.
    const offPort = !isPhone && web.isOffKeptPort() ? { isOffKeptPort: true } : {}
    if (!mic) {
      emptyLines()
      return { data: { state: 'ready', ...offPort, ...host, ...wisp, ...pane, ...asked, ...byKey, ...(knownChat(isPhone, page) === undefined && { chats: chatsHere() }), ...startShown(isPhone, page), ...debug } }
    }
    starting.voiceCameOn()
    sound?.syncRoom()
    // The page that the holder opened, or was picked on, gets the list (incantation C48, C175), and so do every joined phone and the installed app: the
    // same chat everywhere, by the owner's ask (docs/spec/incantation/03-modules.md, C173).
    const isHolders = isPhone || page?.isByKey || isSame(page?.opener, holder)
    if (isHolders) add()
    const lost = lostOn(page)
    // Whose mic is heard, for the page's take (incantation C28). It does not go to a phone.
    const own = isPhone ? {} : { micFrom: readMicFrom(home), ...offPort }
    // The listener's pipe version is not this service's (docs/spec/incantation/03-modules.md): every page says so.
    const versions = versionsDiffer(home ?? homedir()) ? { versions: true } : {}
    // Who is heard now, while it hears and a phone is joined (incantation C55): on every page, a phone's included (S4).
    const speakers = micOfRoom(mic).word === 'hearing' && joined() > 0 ? { speakers: speakersNow(me) } : {}
    return { data: { state: 'on', mic, heard: '', said: readSpoken(home).map(({ text }) => text), ...(isHolders && { lines: named(lines, isPhone), ...inRoom('claude-code', home) }), ...(lost && { lost: lost.chat }), missed: [], notices: [], ...host, ...own, ...versions, ...speakers, ...wisp, ...pane, ...byKey, ...(readStarting(home) && { starting: true }), ...startShown(isPhone, page), ...(phone !== undefined && !isOver && !hasLeft && askedBy.has(phone) && { isAsked: true }), ...debug } }
  }

  /** A refusal of the page's mic, with its next step (incantation C28). */
  const noSound = (why: keyof typeof SOUND_REFUSALS): PageAnswer & { next: string } => ({ refused: SOUND_REFUSALS[why], next: SOUND_REFUSAL_NEXTS[why] })

  /**
   * A ticket for the page's socket, when the page may hold the mic now (incantation C28): voice is on in a Claude Code chat,
   * the listener knows the page, and ffmpeg holds the mic. The ticket is in this answer alone.
   */
  function soundTicket(caller: object): PageAnswer {
    if (!isOnNow()) return noSound('voiceOff')
    // A listener that Codex or Antigravity holds has no chat's `started` here, and opens no pipe.
    if (holder === undefined || isOver) return noSound('app')
    if (!sound || !knowsPage(home ?? homedir())) return noSound('predates')
    if (readMicFrom(home) !== 'pc') return noSound('notPc')
    return { data: { ticket: pageSound.ticket(caller) } }
  }

  /** All that the page may call. Any other name is refused, those of the voice server's own page included. */
  async function answerPage(body: unknown, isPhone = false, caller?: object, me?: string, after?: After, phone?: string): Promise<PageAnswer> {
    const { tool, inputs } = (body ?? {}) as Args
    const own = caller && facts.get(caller)
    const { act, isOn } = (inputs ?? {}) as Args
    switch (tool) {
      case 'voice_next':
        return next(isOn, isPhone, own)
      case 'voice_view':
        // Voice is off, so the page may list the chats.
        if (!isOnNow()) await names?.fresh()
        return view(isPhone, own, me, phone)
      case 'voice_mute':
        // The listener does it a moment later, and the page sees that at a next look.
        return 'refused' in writeMicCommand(act, home) ? { refused: VOICE_PAGE_SAYS.unmuted } : { data: {} }
      case 'voice_stop': {
        // Also Cancel: the press is taken back first, so the chat's mod opens no mic by it, and ends one that it opened meanwhile (incantation C202).
        const pressed = starting.withdraw()
        if (pressed !== undefined) {
          dropAsked(pressed)
          startChanged()
        }
        // Also for one that is not on yet. With none there, taking the press back was all there was to do.
        const isRefused = 'refused' in (await stopMic(home))
        return isRefused && (pressed === undefined || isOnNow()) ? { refused: VOICE_PAGE_SAYS.unstopped } : { data: {} }
      }
      case 'voice_chats': {
        const at = holder?.connection
        // A listener that Codex or Antigravity holds has its own page, and another chat's page shows nobody.
        if (at === undefined || isOver || hasLeft || !(isPhone || own?.isByKey || isSame(own?.opener, holder))) return { refused: voiceListRefusal(isOnNow() ? 'elsewhere' : 'voice-off') }
        return voiceChats({ home: home ?? homedir(), app: 'claude-code', ask: async add => chats?.(at, add), remove: name => removeJoined(name, home) }, inputs)
      }
      case 'voice_start': {
        const { chat: picked, isAgain } = (inputs ?? {}) as Args
        if (isOnNow()) {
          // Voice goes on as it is. A page that lost its picked chat gets that one back, and no other (incantation C176).
          const lost = lostOn(own)
          if (own && lost && picked === lost.chat) {
            own.opener = lost
            delete own.lost
          }
          // Another press for this chat came first: the voice is this phone's too.
          if (phone !== undefined && holder && !isOver && !hasLeft && (picked ?? knownChat(true)?.chat) === holder.chat) askedBy.add(phone)
          return { data: {} }
        }
        // **Show it again**, pressed as voice ended: it starts nothing.
        if (isAgain === true) return { data: {} }
        // A chat picked on the page's list, and no other in its place (incantation C173, C175), or the page's own.
        const known = picked === undefined ? knownChat(isPhone, own) : undefined
        // The mod answers for the chat that its window holds now and for no earlier one, so that one is asked (incantation C177).
        const asked = picked === undefined ? known && hereNow(known)?.chat : chatsHere().find(({ chat }) => chat === picked)?.chat
        if (asked === undefined) return { refused: picked !== undefined || own?.isByKey ? VOICE_PAGE_SAYS.notListed : VOICE_PAGE_SAYS.noChat }
        const at = askStart(asked, home)
        if (at === undefined) return { refused: VOICE_PAGE_SAYS.notSetUp }
        starting.pressed(asked, at, here.all().some(one => one.chat === asked && one.canTell), phone)
        startChanged()
        if (phone !== undefined) startsAsked.set(phone, asked)
        // A page of a link now gets the picked chat's lines, and no other's. The installed app and a phone get any chat's, so nothing is set for them.
        // A press with no pick, for the chat picked there before, brings that one along too: it may have reconnected while voice was off.
        const now = hereNow(known ?? { connection: '', chat: asked })
        if (now && own && !own.isByKey && (!known || isPickedOn(own, known))) {
          own.opener = now
          own.isPicked = true
          delete own.lost
        }
        return { data: {} }
      }
      case 'voice_sound':
        // Only by the page on 127.0.0.1: `page` below, which the phone listener answers with, refuses it.
        return isPhone || caller === undefined ? { refused: VOICE_PAGE_SAYS.tool } : soundTicket(caller)
      case 'voice_keep': {
        // Only of the page on 127.0.0.1. The key is in this answer alone (ADR 0101).
        if (isPhone || caller === undefined) return { refused: VOICE_PAGE_SAYS.tool }
        const key = web.keep(caller)
        return key === undefined ? { refused: KEEP_REFUSALS.offPort, next: KEEP_REFUSAL_NEXTS.offPort } as PageAnswer : { data: { key } }
      }
      case 'voice_multiplayer':
      {
        const change = roomChange(inputs)
        if (!multiplayer || !change) return { refused: VOICE_PAGE_SAYS.tool }
        const answer = await multiplayer(change, after, phone)
        return 'refused' in answer ? answer : { data: answer }
      }
      case 'voice_popout': {
        // The pane's pop-out sign (incantation C28, GRIM-326): the page opens in the default browser, which ends the pane's copy.
        if (isPhone || !own?.isInPane || own.opener === undefined) return { refused: VOICE_PAGE_SAYS.tool }
        // After this answer has gone: the new page ends this one, and its server with it.
        const { opener, pageKey } = own
        setTimeout(() => void openInTurn(false, opener, false, pageKey, own), POP_OUT_MS)
        return { data: { said: POP_OUT_SAYS } }
      }
      case 'voice_setup':
        // Never a phone's (incantation C62).
        if (isPhone) return { refused: VOICE_PAGE_SAYS.tool }
        return wizard.answer((inputs ?? {}) as Args)
      case 'voice_settings': {
        const action = validateWispAction((inputs ?? {}) as Args)
        if (!action) return { refused: REFUSED.input }
        const targetHome = home ?? homedir()
        if (action.kind === 'read') return { data: { wisp: readWispSettings(targetHome) } }
        if (action.kind === 'preview') {
          if (isPreviewing) return { refused: REFUSED.previewBusy }
          isPreviewing = true
          return settingsInTurn(async () => {
            try {
              if (isOnNow()) {
                const live = await previewMic(action.text, targetHome)
                if ('ok' in live) return { data: { previewed: true } }
                if (live.status === 'voice-muted') return { refused: REFUSED.previewMuted }
                if (live.status === 'busy') return { refused: REFUSED.previewBusy }
                if (live.status === 'older-listener') return { refused: REFUSED.previewOlder }
                if (live.status !== 'no-listener') return { refused: REFUSED.previewFailed }
              }
              const off = await previewOffVoice(targetHome, action.text)
              return off.ok ? { data: { previewed: true } } : { refused: off.unset ? REFUSED.settingsUnset : REFUSED.previewFailed }
            } finally {
              isPreviewing = false
            }
          })
        }
        return settingsInTurn(async () => {
          const payload = action.kind === 'reset' ? { reset: true } : action.patch
          const res = await applySettings(targetHome, payload)
          if (!res.ok) return { refused: res.unset ? REFUSED.settingsUnset : REFUSED.failed }
          if (isOnNow()) await reloadMic(targetHome)
          return { data: { wisp: res.wisp } }
        })
      }
      default:
        return { refused: VOICE_PAGE_SAYS.tool }
    }
  }

  // --- the mod's calls (S5) ---

  /** `from` is the page that a pop-out takes the place of. */
  async function open(isInPane: boolean, asker: Chat, setup: boolean, key: string | undefined, from?: PageFacts): Promise<BrowserAnswer> {
    let link: string | undefined
    takeLink = isInPane ? given => void (link = given) : undefined
    const before = linked
    // A pop-out keeps the page's key, and its chat may have come back on a new connection since the press.
    const isSamePage = before?.opener !== undefined && before.pageKey === key
    const { isPicked, lost } = (isSamePage ? before : from) ?? {}
    linked = { opener: isSamePage ? before.opener : asker, pageKey: key, isInPane, isSetup: setup, isByKey: false, ...(isPicked && { isPicked }), ...(lost && { lost }) }
    const opened = await web.open('')
    // No page of that link comes, so what is known of the one before stands.
    if (opened === 'opened') seenAt = Date.now()
    else linked = before
    const beside = web.isKeptPortBusy() ? VOICE_PAGE_SAYS.busyPort : hasMoved ? VOICE_PAGE_SAYS.movedPort : undefined
    if (opened === 'opened') hasMoved = false
    if (link !== undefined) return { link, ...(beside === undefined ? {} : { said: beside }) }
    return { said: [VOICE_PAGE_SAYS[opened], ...(opened === 'opened' && beside !== undefined ? [beside] : [])].join(' ') }
  }

  // One after another, as the link of one could else go where the other's belongs.
  let opening: Promise<unknown> = Promise.resolve()
  function openInTurn(isInPane: boolean, asker: Chat, setup: boolean, key: string | undefined, from?: PageFacts): Promise<BrowserAnswer> {
    const mine = opening.then(() => open(isInPane, asker, setup, key, from))
    opening = mine.catch(() => {})
    return mine
  }

  /** A heard line, or the end of voice, from the holder's mod. Its answer is fixed and holds no heard word (incantation C48). */
  function hear(asker: Chat, heard: NonNullable<VoiceInput['heard']>): object {
    if (!isSame(asker, holder)) {
      // One fixed line each, naming neither the chat nor a word (incantation C48).
      // One whose connection closed starts again on its new one, as after a restart of the service: its mod does that at this word.
      const why = holder === undefined || hasLeft ? SEAT_REFUSALS.noHolder : SEAT_REFUSALS.holder
      failed('voice heard', `refused: ${why}`)
      return { refused: why }
    }
    if (heard.ended === true) {
      forget()
      isOver = true
      // The mic was open and no page looked. A start that failed says so until it is over by itself.
      const last = starting.now()
      if (last?.chat === asker.chat && last.step === 'starting') starting.over()
      return {}
    }
    if (typeof heard.text !== 'string') return { refused: SEAT_REFUSALS.state }
    if (isOver || !isOnNow()) return {}
    try {
      const line = heardLine(heard.text)
      const newest = newestHeard()
      if (newest?.to !== undefined && newest.text === line.text && isForAll(line.text)) {
        delete newest.to
        // It is the room chat's line too now, so it stays when a joined chat did not get it.
        for (const [n, kept] of toJoined) if (kept.includes(newest)) toJoined.set(n, [])
        return {}
      }
      add({ ...line, text: line.text.slice(0, MAX_TEXT) })
    } catch {
      // What went wrong is not logged: it could quote the words.
      failed('voice heard', 'a heard line could not be kept')
      return { refused: REFUSALS.service }
    }
    return {}
  }

  /** The presses on phones for that chat count no more. */
  function dropAsked(session: string): void {
    if (holder?.chat === session) askedBy.clear()
    for (const [phone, chat] of startsAsked) if (chat === session) startsAsked.delete(phone)
  }

  async function answerMod(who: Caller, engine: Args, meta: unknown): Promise<BrowserAnswer | object> {
    const why = refusalOf(who, engine, meta, true)
    if (why) return { refused: why }
    const { open: wanted, started, isThere, heard, signOut, here: isHere, step, press } = (engine.voice ?? {}) as VoiceInput
    const session = (wanted ?? started ?? isThere ?? heard ?? signOut ?? isHere ?? step ?? press)?.session
    if (typeof session !== 'string' || !SESSION_ID.test(session)) return { refused: SEAT_REFUSALS.session }
    const asker = { connection: who.connection, chat: session }
    here.note(who, session, { canLead: isHere?.canLead === true, canTell: isHere?.canTell === true })
    if (isHere) return answerHere(who, session, isHere)
    if (press) return { stands: starting.stands(who.connection, press) }
    if (step) {
      if (!starting.told(who.connection, step)) return {}
      // That press is over, so a voice started later in this chat opens no phone's mic by it (incantation C197).
      if (step.is === 'failed') dropAsked(session)
      startChanged()
      return {}
    }
    if (heard) return hear(asker, heard)
    if (signOut) {
      return { said: web.endKept() ? VOICE_PAGE_SAYS.signedOut : VOICE_PAGE_SAYS.signOutUnsaved }
    }
    // A chat that only asks whether a page is there has started nothing. One that sends a phone here is where a phone starts voice.
    if (wanted || started) pageChat = asker
    if (wanted || started || isThere?.isSent) phoneChat = asker
    if (started) {
      // A new holder, or a new voice of the same chat: the list starts empty (incantation C48).
      holder = asker
      // The chat never answered the press, so this voice is not its.
      const last = starting.now()
      if (last?.chat === session && last.step === 'silent') dropAsked(session)
      // Nor do the steps of another chat's start stand over this voice.
      if (last !== undefined && last.chat !== session) starting.over()
      askedBy = new Set([...startsAsked].filter(([, chat]) => chat === session).map(([id]) => id))
      startsAsked.clear()
      // The page that this chat opened on an earlier connection is still its own.
      for (const one of [linked, shown]) if (one?.opener?.chat === session && one.pageKey !== undefined && started.pageKey === one.pageKey) one.opener = asker
      isOver = false
      hasLeft = false
      // It may change once more before the person presses, so each page keeps up with the chat it lost.
      for (const one of [linked, shown]) if (one && lostOn(one)) one.lost = asker
      forget()
      sound?.syncRoom()
    }
    if (wanted) {
      const key = randomBytes(32).toString('hex')
      return { ...(await openInTurn(wanted.isInPane === true, asker, wanted.setup === true, key)), pageKey: key }
    }
    return { isThere: web.isOpen() && Date.now() - seenAt < THERE_MS }
  }

  return {
    chatOn: connection => here.on(connection)?.chat,
    async call(who, engine, meta) {
      try {
        return { text: JSON.stringify(await answerMod(who, engine, meta)) }
      } catch (problem) {
        failed('tool status', problem)
        return { refused: REFUSALS.service }
      }
    },
    answering: () => web.answering() - waiting.size,
    page: (body, tag, after, phone) => (['voice_sound', 'voice_popout', 'voice_setup', 'voice_keep'].includes((body as Args | null)?.tool as string) ? Promise.resolve({ refused: VOICE_PAGE_SAYS.tool }) : answerPage(body, true, undefined, tag, after, phone)),
    close: () => {
      wizard.close()
      emptyLines()
      pageSound.close()
      web.close()
    },
    left(connection) {
      if (holder?.connection === connection) hasLeft = true
      if (starting.left(connection)) startChanged()
      here.left(connection)
    },
    phonesGone(ids) {
      const phone = starting.phone()
      if (phone === undefined || !(ids === undefined || ids.includes(phone))) return
      // This computer's mic may be open by that press, with no chat behind it yet: then it closes too.
      const isHeld = starting.now()?.isOpen === true
      dropAsked(starting.withdraw()!)
      if (isHeld) void stopMic(home)
      startChanged()
    },
    heardCount: () => lines.length,
    heardForJoined,
    lostForJoined,
  }
}
