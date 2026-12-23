// The phone listener: the Incantation page for phones on the same network, over HTTPS on one interface, while
// the owner's switch is on (docs/spec/incantation/03-modules.md): on Windows that of a Private network, and
// elsewhere that of the one network the switch was turned on for (docs/adr/0086).
// It holds the joined phones and the checks. It hears and says nothing itself: a phone's calls go to the
// same answers as the page on this computer, but for the ones a phone may not make. It logs counts only.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, linkSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import https from 'node:https'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import { join } from 'node:path'
import type { Duplex } from 'node:stream'
import { finished } from 'node:stream/promises'
import { PAGE_HOLDER, openPhoneSound, textOfDown } from './phone-sound.ts'
import { isUpgradeKey, soundOf, speakersOf, takeSocket } from './sound-socket.ts'
import type { Down, PhoneSound, SharedSound, SoundRoute } from './phone-sound.ts'
import type { SoundReader, SoundSocket, Speakers } from './sound-socket.ts'
import type { WsModule } from './mcp-types.ts'
import { foldName, nameOf, openPhoneStore, tagOf, UNUSED_MS } from './phone-store.ts'
import type { Phone, PhoneStore } from './phone-store.ts'
import { isWithin, samePlace } from './phone-place.ts'
import type { Place } from './phone-place.ts'
import { OWNER_NAME_SAYS, PHONE_HOST_SAYS, PHONE_SAYS } from './words.ts'

/**
 * The one interface the service may listen on, or why there is none (S4.2): with this computer's name on Windows, whose
 * certificate holds it, and with the place on macOS and Linux.
 */
export type Network = { address: string; name?: string; place?: Place } | { refused: 'public' | 'adapter' | 'unread' | 'unsupported' }

/** What TLS serves: the PFX and its passphrase, as S5.1 keeps them, or a PEM pair, as the certificate kept in memory has it. */
export type Tls = { pfx: Buffer; passphrase: string } | { cert: string; key: string }

export type Certificate = {
  /** The certificate for this network, in memory, or why there is none. `none` makes one. */
  load(network: { address: string; name?: string }): Promise<{ tls: Tls; endsAt: number; sha256: string } | { refused: 'none' | 'other' | 'failed' }>
  /** Makes a new one, for this network, and keeps it: wrapped in files (S5.1), or in memory alone. Answers whether it did. */
  make(network: { address: string; name?: string }): Promise<boolean>
  /** Deletes what is kept of it. */
  erase(): void
}

/** Why nothing listens while the switch is on (S4.4, S5.5). `moved`: not on the network it was turned on for. */
export type Why = Extract<Network, { refused: string }>['refused'] | 'moved' | 'port' | 'expired' | 'certificate' | 'renew' | 'host'

/** What run/network, the popup and `/incantation phones` are drawn from. None of them shows a phone's address; names also go to the note and the phones reply, which reach the model's provider (S10). */
export type PhoneStatus = {
  isOn: boolean
  /** The room holds to the network it was turned on for: the popup and the reply say so. */
  oneNetwork?: true
  /** The address to open on a phone, while something listens. */
  link?: string
  why?: Why
  /** When the certificate ends, and its SHA-256 for an owner who checks it in the browser. */
  endsAt?: number
  sha256?: string
  phones: { id: string; person: string; phone: string; mine: boolean; address: string; seenAt: number }[]
  /** The token of a new one-time link, in the answer of `link` alone: never in `status()`, a file or a log. */
  once?: string
}

export type PhoneOptions = {
  /** The pinned `ws` (./deps.ts), which reads the phones' sockets (./sound-socket.ts). */
  ws: WsModule
  /** The service's state folder: `phones.json` and the switch are kept there. */
  folder: string
  port: number
  readNetwork(): Promise<Network>
  /** Changes when an address of this computer does. */
  interfaces(): string
  certificate: Certificate
  /** The page a phone gets, and its `Content-Security-Policy`; the worklet of its mic (S8.1). */
  page: { html: string; policy: string; worklet?: string }
  /** The person's home folder, where the listener's run folder names its pipe (S8.2). With none, a phone cannot take the mic. */
  home?: string
  /** The service's one pipe to the listener, which the PC's page shares (incantation C28). With it, `home` names no pipe of its own. */
  sound?: SharedSound
  /** Answers one call of the voice page, as for the page on this computer. */
  /** `tag` is the calling phone's own, so its view can mark it among those heard (incantation C55). */
  answerPage(body: unknown, tag?: string): Promise<object>
  /** Hears that the status has changed. */
  changed?(): void
  /** Hears of one counted event: a refusal, a closed socket or a closed room by its reason, a connection, a disconnection. Nothing else. */
  counted?(what: string): void
  failed?(what: string, problem: unknown): void
  now?(): number
  /** Here for the tests. */
  recheckMs?: number
  lookMs?: number
  /** Makes the join code at each `on`. Here for the tests. */
  newCode?(): string
  /** Here for the tests: shorter waits, more connections from one address than a phone may hold, and fewer bytes a phone may leave unread. */
  limits?: { handshakeMs?: number; headersMs?: number; perAddress?: number; socketsPerAddress?: number; wrongCodes?: number; unread?: number }
  /** Here for the tests: wraps the mic's pipe, so a test can hold a take while it joins. */
  wrapSound?(sound: PhoneSound): PhoneSound
  /**
   * Whether the switch is kept in `phone.on`, as the service keeps it. The voice server of Codex or Antigravity keeps it in
   * memory alone: it never reads, writes or deletes that file, and starts with the room off (docs/spec/incantation/03-modules.md).
   */
  keepsSwitch?: boolean
  /**
   * Holds the room to the network that `on` found (docs/adr/0086), where no system marks a network Private. The switch,
   * the place and the certificate are then in memory alone, and the end of this process ends the room as `off` does.
   */
  oneNetwork?: boolean
  /** The lock that keeps one room on a computer (docs/spec/incantation/03-modules.md). With none, `phone-host.lock` in `folder`. */
  lock?: HostLock
  /** Why another host's lock refuses this one's commands: the service's words, or the voice server's. */
  hostSays?: string
}

export type PhoneAccess = {
  /** Turns the switch on and listens, if this network allows. */
  on(): Promise<PhoneStatus>
  /** Turns it off: the port closes, every socket with it, and no phone stays joined but the owner's own (S4.1). Where the room holds to one network, none does. */
  off(): Promise<PhoneStatus>
  /** A new certificate for the network of now (S5.4). */
  renew(): Promise<PhoneStatus>
  /** A new one-time link's token, while something listens: it joins one phone once, within 10 minutes. A new one ends the one before. */
  link(): Promise<PhoneStatus>
  /** Off, and nothing of the feature stays: phones, the owner's display name, certificate and switch (S6.5). */
  erase(): Promise<PhoneStatus>
  status(): PhoneStatus
  disconnect(id: string): boolean
  /** **This is me**, from this computer only (S9.3). */
  mark(id: string, mine: boolean): boolean
  /** What starts a line of that phone (S9.1), or undefined for one that is not joined. */
  tagOf(id: string): string | undefined
  /** The owner's display name, or undefined for none (S6.8). Never in `status`, whose answer reaches a mod (S6.8.3). */
  ownerName(): string | undefined
  /** Sets it from the PC's own page alone (S6.8.1): '' clears it. Answers a refusal in fixed words, or nothing. */
  setOwnerName(typed: unknown): { refused: string } | undefined
  /** The join code while the switch is on, for this computer's own page alone (S6.1): never in `status`, a file or a log. */
  joinCode(): string | undefined
  /** Here for the tests: the address it listens on. */
  listening(): { address: string; port: number } | undefined
  /** Another live process hosts the phone room: each phone command is refused with this, which names its next step (docs/spec/incantation/03-modules.md). */
  elsewhere(): string | undefined
  close(): void
}

/** How long a one-time link works. */
const ONCE_MS = 10 * 60_000

export const COOKIE = '__Host-grimoire-phone'
export const KEY_HEADER = 'x-grimoire-phone'
const SWITCH_FILE = 'phone.on'

const RECHECK_MS = 30 * 1000
/** Where Windows marks the network: how many checks in a row may fail to read it before an open room closes. */
const UNREAD_CHECKS = 2
/** How long `off` and `erase` wait for each open page to take the word that the room closed. */
const CLOSING_MS = 500
/** How long a socket whose place a new one took may take to close, after it is told. */
const REPLACED_MS = 1000
const DROPS_MS = 60 * 1000
const LOOK_MS = 2 * 1000
const READ_MS = 5 * 1000
/** A look this late means that the computer slept: it may be on another network now. */
const SLEPT_MS = 10 * 1000
/** How long `on` waits for the router's hardware address, and how often it asks. */
const HARDWARE_MS = 3 * 1000
const HARDWARE_EVERY_MS = 500
const HANDSHAKE_MS = 10 * 1000
const HEADERS_MS = 10 * 1000
const CALL_MS = 30 * 1000
const TICKET_MS = 30 * 1000
const MAX_CONNECTIONS = 8
/**
 * Connections from one address that are no open socket. A phone's page makes two calls at once (brigade/voice/phone.js), and its
 * sound socket is a third until it upgrades: on a slow line all three are under way together, and with 2 the phone lost its line.
 */
const MAX_PER_ADDRESS = 3
/** Open sockets from one address: a phone keeps one while it calls, so a socket leaves the 3 above, and counts here (S7.4). */
const MAX_SOCKETS_PER_ADDRESS = 2
/** Bytes a phone may leave unread before the next frame cuts it off: one line of the longest (32 MiB). */
const MAX_UNREAD = 32 * 1024 * 1024
const MAX_BODY = 64 * 1024
/** Wrong join codes one address may send in a minute; past it, its joins are refused before the code is checked (S6.1). */
const MAX_WRONG_CODES = 10
const WRONG_CODES_MS = 60 * 1000

/** What a phone may call (S7.6). `voice_start` and `voice_stop` are not here: a phone neither starts nor stops this computer's voice; its door leaves the room. */
const PAGE_CALLS = new Set(['voice_view', 'voice_next', 'voice_mute'])

const HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  Connection: 'close',
}

const METHODS = new Map([['/', 'GET'], ['/worklet.js', 'GET'], ['/join', 'POST'], ['/ticket', 'POST'], ['/call', 'POST']])


async function reply(response: ServerResponse, status: number, body = '', headers: { [name: string]: string | string[] } = {}): Promise<void> {
  response.writeHead(status, { ...HEADERS, ...headers }).end(body)
  await finished(response).catch(() => {})
}

const replyJson = (response: ServerResponse, value: object, headers: { [name: string]: string | string[] } = {}) =>
  reply(response, 200, JSON.stringify(value), { 'Content-Type': 'application/json', ...headers })

async function bodyOf(request: IncomingMessage): Promise<string | undefined> {
  const parts: Buffer[] = []
  let size = 0
  for await (const part of request) {
    size += part.length
    if (size <= MAX_BODY) parts.push(part)
  }
  return size <= MAX_BODY ? Buffer.concat(parts).toString('utf8') : undefined
}

function parsed(body: string): unknown {
  try {
    return JSON.parse(body)
  } catch {
    return undefined
  }
}

/** The cookie half of a phone's key, kept as long as an unused key counts (S4.4). */
const cookieHeader = (value: string) => `${COOKIE}=${value}; Max-Age=${UNUSED_MS / 1000}; Secure; HttpOnly; SameSite=Strict; Path=/`

/** The value of one cookie, when the request carries it exactly once. */
function cookieOf(request: IncomingMessage, name: string): string | undefined {
  const found = (request.headers.cookie ?? '').split(';').map(part => part.trim()).filter(part => part.startsWith(`${name}=`))
  return found.length === 1 ? found[0].slice(name.length + 1) : undefined
}

const sha = (text: string) => createHash('sha256').update(text).digest()

/** Letters and digits that are not easily taken for one another: no 0, O, 1 or I. */
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** A join code of 40 random bits, as `ABCD-EFGH` (S6.1). */
export function makeJoinCode(): string {
  const letters = [...randomBytes(8)].map(byte => CODE_LETTERS[byte & 31]).join('')
  return `${letters.slice(0, 4)}-${letters.slice(4)}`
}

/** A code as typed or carried in the link: in any case, with or without its hyphen and spaces. */
export function codeOf(typed: unknown): string | undefined {
  if (typeof typed !== 'string' || typed.length > 20) return undefined
  const letters = typed.toUpperCase().replace(/[\s-]/g, '')
  return /^[A-Z0-9]{8}$/.test(letters) ? `${letters.slice(0, 4)}-${letters.slice(4)}` : undefined
}
const same = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b)

// --- the drops, counted for the service's log ---

/**
 * Counts each kind of drop by its fixed words, and writes one line a kind a minute at most, with its count.
 * A connection and its end are no drop: the page makes one at each poll.
 */
export function openDropLog(write: (line: string) => void, everyMs = DROPS_MS): { count(what: string): void; close(): void } {
  const counts = new Map<string, number>()
  const flush = () => {
    for (const [what, count] of counts) write(`phone ${what}, ${count}`)
    counts.clear()
  }
  const timer = setInterval(flush, everyMs)
  timer.unref()
  return {
    count: what => void (what !== 'connection' && what !== 'disconnection' && counts.set(what, (counts.get(what) ?? 0) + 1)),
    close() {
      clearInterval(timer)
      flush()
    },
  }
}

// --- one host on a computer (docs/spec/incantation/03-modules.md) ---

/** The lock that the Brigade service and the voice server of Codex or Antigravity both take before they open a phone room. */
export const HOST_LOCK = 'phone-host.lock'
/** How long a taker waits after taking over a stale lock before it reads it back: two at once leave the last one's. */
const SETTLE_MS = 100
/** A lock its holder has not refreshed for this long is stale: three of its 30-second checks. */
const STALE_MS = 90 * 1000

export type HostLock = {
  /** Takes the lock, or keeps it. False while another live process holds it, or when this one lost it. */
  take(): Promise<boolean>
  /** Lets it go, when this process holds it. */
  release(): void
  /** Whether this lock holds it now, as the file says. */
  holds(): boolean
  /** Whether another live process holds it now. */
  elsewhere(): boolean
  /** Whether the last take took a stale lock over from a holder that ended without letting it go. */
  tookOver?(): boolean
}

export type HostLockOptions = {
  /** Here for the tests: whose lock it is, and whether a process lives. */
  pid?: number
  isAlive?(pid: number): boolean
  settleMs?: number
  staleMs?: number
  now?(): number
}

/** Whether a process of that id runs: one this account may not signal runs too. */
export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (problem) {
    return (problem as { code?: string }).code === 'EPERM'
  }
}

/**
 * The lock file holds the holder's process id and a random mark of that lock, and its holder refreshes its time at each
 * check. It is made only if absent, by a hard link from a file already written,
 * so nobody reads it half made. A lock whose process is gone is taken over by an atomic rename of a new lock onto it; the
 * taker then reads it back and goes on only if it holds its own mark. A lock is gone when its process is, when its holder
 * has not refreshed it for 90 seconds (a reused process id refreshes nothing), or when it does not read.
 */
export function openHostLock(folder: string, { pid = process.pid, isAlive: alive = isAlive, settleMs = SETTLE_MS, staleMs = STALE_MS, now = Date.now }: HostLockOptions = {}): HostLock {
  const file = join(folder, HOST_LOCK)
  /** This lock's own mark: a second lock of the same process, or a process that reuses a dead holder's id, is not this one. */
  const mark = `${pid} ${randomBytes(12).toString('hex')}`
  let isHeld = false
  let wasTakenOver = false

  /** What the file says: its holder's id and mark, `unread` for a file that does not read, or undefined for none. */
  function holder(): { pid: number; mark: string; at: number } | 'unread' | undefined {
    try {
      const text = readFileSync(file, 'utf8').trim()
      const at = statSync(file).mtimeMs
      return /^[1-9]\d{0,9} [0-9a-f]{24}$/.test(text) ? { pid: Number(text.split(' ')[0]), mark: text, at } : 'unread'
    } catch {
      return existsSync(file) ? 'unread' : undefined
    }
  }

  function written(): string {
    mkdirSync(folder, { recursive: true })
    const temp = `${file}.${pid}.${randomBytes(6).toString('hex')}.tmp`
    writeFileSync(temp, mark)
    return temp
  }

  function make(): boolean {
    const temp = written()
    try {
      linkSync(temp, file)
      return true
    } catch {
      return false
    } finally {
      rmSync(temp, { force: true })
    }
  }

  /** Another holder that lives: its process runs and it has kept the lock fresh. A reused id keeps no lock fresh. */
  const isLive = (other: ReturnType<typeof holder>) =>
    typeof other === 'object' && other.mark !== mark && now() - other.at < staleMs && alive(other.pid)
  const holds = () => {
    const other = holder()
    return typeof other === 'object' && other.mark === mark
  }
  return {
    async take() {
      if (isHeld && holds()) {
        // The holder keeps it fresh at each check, so a lock nobody keeps goes stale whatever its id now names.
        try {
          utimesSync(file, new Date(now()), new Date(now()))
        } catch {}
        return true
      }
      isHeld = false
      wasTakenOver = false
      if (make()) return (isHeld = true)
      const other = holder()
      if (other === undefined || isLive(other)) return false
      const temp = written()
      try {
        renameSync(temp, file)
      } catch {
        rmSync(temp, { force: true })
        return false
      }
      await new Promise(done => setTimeout(done, settleMs))
      isHeld = holds()
      wasTakenOver = isHeld
      return isHeld
    },
    release() {
      if (isHeld && holds()) rmSync(file, { force: true })
      isHeld = false
    },
    holds,
    elsewhere: () => isLive(holder()),
    tookOver: () => wasTakenOver,
  }
}

export function openPhoneAccess(options: PhoneOptions): PhoneAccess {
  const { ws, folder, port, readNetwork, interfaces, certificate, page, answerPage, changed = () => {}, counted = () => {}, failed = () => {} } = options
  const now = options.now ?? Date.now
  const store: PhoneStore = openPhoneStore(folder)
  const switchFile = join(folder, SWITCH_FILE)
  const oneNetwork = options.oneNetwork ?? false
  const keepsSwitch = !oneNetwork && (options.keepsSwitch ?? true)
  const lock = options.lock ?? openHostLock(folder)
  const hostSays = options.hostSays ?? PHONE_HOST_SAYS.voice
  /** Whether this process held the lock at the last look: a new take reads the store afresh (docs/spec/incantation/03-modules.md). */
  let wasHolder = false

  let isOn = keepsSwitch && existsSync(switchFile)
  /** The join code, in memory only: a new one at each `on`, and at each start with the switch on. */
  let code: string | undefined = isOn ? (options.newCode ?? makeJoinCode)() : undefined
  /** The one open one-time link: its token's hash, in memory alone. */
  let oneTime: { hash: Buffer; until: number } | undefined
  let isClosed = false
  let why: Why | undefined
  let server: https.Server | undefined
  let at: { address: string; name?: string } | undefined
  let hosts: string[] = []
  let cert: { endsAt: number; sha256: string } | undefined
  let seenInterfaces = interfaces()
  /** The network the room was turned on for, with `oneNetwork`: `on` alone sets it. */
  let kept: Place | undefined
  /** The place was given up, since nothing could tell its network from another: `moved` until the next `on`. */
  let isDropped = false
  /** The wall clock at the last look, and how many sleeps were noticed: a check begun before one opens nothing after it. */
  let lookedAt = now()
  let sleeps = 0
  /** Checks in a row that could not read the network while the room stayed open, and whether a sleep ended that grace. */
  let unreadChecks = 0
  let hasNoGrace = false
  /** How many long gaps between looks were seen: a check begun before one gives no grace back. */
  let gaps = 0
  /** This computer's addresses at the last check that read the network of the open room. */
  let atInterfaces: string | undefined
  /** A new one at each `on`: a page goes back by itself only into the room and the voice it was in. */
  let roomMark = randomBytes(8)
  /** One `on`, `off` or check at a time. */
  let turn: Promise<unknown> = Promise.resolve()
  const tickets = new Map<string, { id: string; cookie: Buffer; until: number }>()
  /** Wrong join codes by the address that sent them, for the last minute (S6.1). */
  const wrongCodes = new Map<string, { count: number; since: number }>()
  const sockets = new Map<string, Set<SoundSocket>>()
  const connections = new Set<Socket>()

  const maxUnread = options.limits?.unread ?? MAX_UNREAD
  /** Sends one message to every open socket of that phone. A phone that leaves a whole line unread is cut off (S7.5). */
  const toPhone = (id: string, send: (socket: SoundSocket) => void) => {
    for (const socket of sockets.get(id) ?? []) {
      if (!socket.isOpen()) continue
      if (socket.unread() > maxUnread) {
        closedHere.add(socket)
        counted('closed: unread')
        socket.destroy()
      } else send(socket)
    }
  }
  const textTo = (id: string, value: object) => toPhone(id, socket => socket.text(value))
  /** Each live socket's speaker numbers (S8.7.3). */
  const speakers = new WeakMap<SoundSocket, Speakers>()
  /** The live sockets on `/socket`, the path a phone's mic goes up (S7.6); the rest are on `/listen`. */
  const micSockets = new WeakSet<SoundSocket>()
  /** The sockets this end closed, or counted already: their close is no drop of its own. */
  const closedHere = new WeakSet<SoundSocket>()
  /** Sends a line or a voice to every open socket of that phone, each with its kind byte and its own speaker numbers (S8.7.3). */
  const soundTo = (id: string, what: { wav: Buffer; line: number } | { voice: Buffer; speaker: number }) =>
    toPhone(id, socket => socket.binary(soundOf(what, speakers.get(socket) ?? speakersOf())))
  // Every phone's mic at once (S6.7, S8.3): each one's samples go to the listener, and every line and voice comes back to every phone that hears (S8.7).
  const route: SoundRoute = {
    down(id, what: Down) {
      if ('stop' in what || 'level' in what) textTo(id, textOfDown(what))
      else soundTo(id, what)
    },
    ended: id => textTo(id, { ended: true }),
    // The listener's word on the holder (S8.3): the person's mute holds over it, or it was let go after the quiet time.
    muted: (id, isMuted) => textTo(id, { mutedAtPc: isMuted }),
    dropped: id => {
      counted('closed: quiet')
      textTo(id, { dropped: true })
    },
  }
  // The service's one pipe to the listener, shared with the PC's page, or one of its own (the tests).
  const madeSound: PhoneSound | undefined = options.sound
    ? options.sound.join(route, id => id !== PAGE_HOLDER)
    : options.home === undefined ? undefined : openPhoneSound({ home: options.home, ...route })
  const sound = madeSound && options.wrapSound ? options.wrapSound(madeSound) : madeSound
  // Non-mine joined phones count toward a 2+ group room (incantation C56); `mine: true` stays 1-on-1.
  const nonMineCount = () => (isOn ? store.list().filter(p => !p.mine).length : 0)
  const pushRoom = () => sound?.room(nonMineCount())
  if (isOn && nonMineCount() > 0) pushRoom()

  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const mine = turn.then(work)
    turn = mine.catch(() => {})
    return mine
  }

  // --- listening (S4) ---

  async function networkNow(): Promise<Network> {
    let timer: NodeJS.Timeout | undefined
    const late = new Promise<Network>(done => (timer = setTimeout(() => done({ refused: 'unread' }), READ_MS)))
    try {
      return await Promise.race([readNetwork().catch((): Network => ({ refused: 'unread' })), late])
    } finally {
      clearTimeout(timer)
    }
  }

  /** Tells each open page that the room closed, with the word that ends voice, before its socket closes (S4.3). */
  async function tellClosed(): Promise<void> {
    // No mic is heard from here on, whether its page closes or not.
    for (const id of sound?.holders() ?? []) sound?.leave(id)
    tickets.clear()
    const closed: Promise<void>[] = []
    for (const set of sockets.values()) {
      for (const socket of set) {
        if (!socket.isOpen()) continue
        closedHere.add(socket)
        closed.push(new Promise(done => socket.onClose(done)))
        socket.end({ ended: true })
      }
    }
    if (closed.length === 0) return
    let late: NodeJS.Timeout | undefined
    await Promise.race([Promise.all(closed), new Promise(done => (late = setTimeout(done, CLOSING_MS)))])
    clearTimeout(late)
  }

  /** Closes what listens, and counts it by `reason`. */
  function stop(reason: string): void {
    if (!server) return
    counted(`room: ${reason}`)
    unreadChecks = 0
    for (const id of sound?.holders() ?? []) sound?.leave(id)
    server.close()
    server.closeAllConnections()
    for (const socket of connections) socket.destroy()
    connections.clear()
    for (const set of sockets.values()) {
      for (const socket of set) {
        closedHere.add(socket)
        socket.destroy()
      }
    }
    sockets.clear()
    tickets.clear()
    server = undefined
    at = undefined
    hosts = []
  }

  /** Gives up the place and its certificate: what was made for one `on` serves no other. */
  function forgetPlace(): void {
    kept = undefined
    certificate.erase()
    cert = undefined
  }

  /** With no hardware address of the router, two networks can look the same: the place holds no longer than it is seen. */
  function dropVague(): void {
    if (kept && kept.hardware === undefined) {
      kept = undefined
      isDropped = true
    }
  }

  /**
   * Whether the computer slept since the last look. Then what listens closes at once, outside the queue, and a new check
   * waits its turn. Every look, check and new connection asks, since after a sleep any of them can come first.
   */
  function hasSlept(): boolean {
    const gap = Math.abs(now() - lookedAt)
    lookedAt = now()
    // No grace for a network that cannot be read after a sleep: the computer may be somewhere else.
    if (gap > SLEPT_MS) {
      hasNoGrace = true
      gaps++
    }
    if (!oneNetwork || !isOn || isClosed || gap <= SLEPT_MS) return false
    sleeps++
    stop('sleep')
    dropVague()
    why = isDropped ? 'moved' : 'unread'
    void recheck()
    return true
  }

  /** The network of this moment, for `on`: read again for up to 3 seconds while the router's hardware address is missing. */
  async function networkForOn(): Promise<Network> {
    let isOver = false
    const patience = setTimeout(() => (isOver = true), HARDWARE_MS)
    try {
      for (;;) {
        const network = await networkNow()
        if ('refused' in network || network.place?.hardware !== undefined || isOver || isClosed) return network
        await new Promise(done => setTimeout(done, HARDWARE_EVERY_MS))
      }
    } finally {
      clearTimeout(patience)
    }
  }

  /** Why the room may not listen on this network, or undefined when it may. Without `oneNetwork` the reader's word is all. */
  function refusalOn(network: Network): Why | undefined {
    const refused = 'refused' in network ? network.refused : undefined
    if (!oneNetwork) return refused
    if (!('refused' in network) && samePlace(kept, network.place)) return undefined
    dropVague()
    return isDropped ? 'moved' : (refused ?? 'moved')
  }

  /**
   * Reads the network that `on` was pressed on, and keeps its place. Another place than before, or a first one, takes a
   * new certificate, and who joined before joins again with the new code. After a sleep while it read, nobody knows where the press was: no place is kept.
   */
  async function placeForOn(): Promise<Network | undefined> {
    const begun = sleeps
    const network = await networkForOn()
    const isSure = !hasSlept() && sleeps === begun
    const place = isSure && !('refused' in network) ? network.place : undefined
    // Without the router's hardware address nobody can tell whether it is the same network.
    if (!samePlace(kept, place) || place?.hardware === undefined) {
      stop('changed')
      forgetPlace()
      forgetPhones()
      kept = place
    }
    isDropped = !isSure
    return isSure ? network : undefined
  }

  /** Listens when the switch is on and this network allows, and says why not when it doesn't. `given` is the network that `on` has just read. */
  async function check(given?: Network): Promise<void> {
    // Before the wait for the lock: a sleep in it is one that `given` was read before.
    const begun = sleeps
    const gapsBegun = gaps
    if (!isOn || isClosed) {
      stop('off')
      letGo()
      why = undefined
      return
    }
    // One room on a computer: the other host opens none, and one that lost the lock closes its own (docs/spec/incantation/03-modules.md).
    if (!(await lock.take())) {
      stop('host')
      wasHolder = false
      why = 'host'
      return
    }
    if (!wasHolder) {
      store.reload()
      // The voice server's room is new at each press: a guest of a room that ended unclosed, as when the app was
      // killed, joins again with this room's code. The owner's own phone keeps its mark (docs/spec/incantation/03-modules.md).
      // A room taken over from a holder that ended unclosed is new too, in either host: its guests join with this code.
      // Where the room ends with its host, the owner's own phone goes with the rest.
      if (oneNetwork) forgetPhones()
      else if (!keepsSwitch || lock.tookOver?.()) store.clearGuests()
      wasHolder = true
    }
    // A sleep since the check began has closed the room and asked for a check of its own.
    const isStale = () => hasSlept() || sleeps !== begun
    const network = given ?? (await networkNow())
    if (isStale()) return
    const refused = refusalOn(network)
    // Where Windows marks the network, one slow or failed read does not close the room, while this computer's addresses are the same.
    if (!oneNetwork && refused === 'unread' && server && !hasNoGrace && unreadChecks < UNREAD_CHECKS && interfaces() === atInterfaces && cert && cert.endsAt > now()) {
      unreadChecks++
      return
    }
    if ('refused' in network || refused) {
      stop(refused ?? 'unread')
      why = refused
      return
    }
    unreadChecks = 0
    if (gaps === gapsBegun) hasNoGrace = false
    atInterfaces = interfaces()
    if (server && at?.address === network.address && at.name === network.name && cert && cert.endsAt > now()) {
      if (nonMineCount() > 0) pushRoom()
      return
    }
    stop('changed')
    let loaded = await certificate.load(network)
    if ('refused' in loaded && loaded.refused === 'none' && (await certificate.make(network))) loaded = await certificate.load(network)
    if (isStale()) return
    if ('refused' in loaded) {
      why = loaded.refused === 'other' ? 'renew' : 'certificate'
      return
    }
    cert = { endsAt: loaded.endsAt, sha256: loaded.sha256 }
    if (loaded.endsAt <= now()) {
      why = 'expired'
      return
    }
    try {
      server = await listen(network, loaded.tls)
    } catch (problem) {
      why = (problem as { code?: string }).code === 'EADDRINUSE' ? 'port' : 'unread'
      return
    }
    if (isClosed || !isOn || isStale()) return stop('sleep')
    at = network
    hosts = [`${network.address}:${port}`, ...(network.name === undefined ? [] : [`${network.name}.local:${port}`])]
    why = undefined
    if (nonMineCount() > 0) pushRoom()
  }

  const recheck = () => inTurn(() => check()).then(changed, problem => failed('phone check', problem))

  // A sleep asks for its own check.
  const rechecks = setInterval(() => void (hasSlept() || recheck()), options.recheckMs ?? RECHECK_MS)
  const looks = setInterval(() => {
    const isAsked = hasSlept()
    const seen = interfaces()
    if (seen === seenInterfaces) return
    seenInterfaces = seen
    if (!isAsked) void recheck()
  }, options.lookMs ?? LOOK_MS)
  rechecks.unref()
  looks.unref()
  if (isOn) void recheck()

  async function listen({ address, place }: { address: string; place?: Place }, tls: Tls): Promise<https.Server> {
    const { handshakeMs = HANDSHAKE_MS, headersMs = HEADERS_MS, perAddress: maxPerAddress = MAX_PER_ADDRESS, socketsPerAddress: maxSockets = MAX_SOCKETS_PER_ADDRESS } = options.limits ?? {}
    const made = https.createServer({ ...tls, handshakeTimeout: handshakeMs, requestTimeout: CALL_MS, headersTimeout: headersMs, requireHostHeader: true, connectionsCheckingInterval: 500 })
    made.maxConnections = MAX_CONNECTIONS
    const perAddress = new Map<string, number>()
    const release = (from: string) => {
      const left = (perAddress.get(from) ?? 1) - 1
      if (left > 0) perAddress.set(from, left)
      else perAddress.delete(from)
    }
    /** Connections, by address and port, that became a phone's one socket: they count toward the 8 and the address's sockets, not its 3. */
    const asSocket = new Set<string>()
    const socketsAt = new Map<string, number>()
    const begun = sleeps
    made.on('connection', (socket: Socket) => {
      const from = socket.remoteAddress ?? ''
      // Before TLS, and before it counts: after a sleep nothing is let in until the network is read again, and this
      // address may be reached from a second link or a VPN, whose devices are not on this network.
      if (oneNetwork) {
        const isLate = hasSlept() || sleeps !== begun
        if (isLate || place === undefined || !isWithin(from, place)) {
          counted(isLate ? 'refused: sleep' : 'refused: network')
          return void socket.destroy()
        }
      }
      const count = (perAddress.get(from) ?? 0) + 1
      if (count > maxPerAddress || connections.size >= MAX_CONNECTIONS) {
        counted('refused: connections')
        return void socket.destroy()
      }
      perAddress.set(from, count)
      connections.add(socket)
      counted('connection')
      const at = `${from}|${socket.remotePort}`
      socket.on('error', () => {})
      socket.on('close', () => {
        connections.delete(socket)
        if (!asSocket.delete(at)) release(from)
        else if ((socketsAt.get(from) ?? 1) > 1) socketsAt.set(from, socketsAt.get(from)! - 1)
        else socketsAt.delete(from)
        counted('disconnection')
      })
    })
    made.on('tlsClientError', (_problem, socket) => socket.destroy())
    made.on('clientError', (_problem, socket) => socket.destroy())
    made.on('checkExpectation', request => request.socket.destroy())
    made.on('request', (request, response) => void receive(request, response).catch(() => response.destroy()))
    made.on('upgrade', (request, socket, head: Buffer) => {
      socket.on('error', () => {})
      try {
        // A phone keeps its socket open while it calls, as the page polls: the socket leaves the address's count (S7.4).
        const from = (socket as Socket).remoteAddress ?? ''
        if ((socketsAt.get(from) ?? 0) >= maxSockets) {
          counted('refused: connections')
          return void socket.destroy()
        }
        if (upgrade(request, socket, head)) {
          socketsAt.set(from, (socketsAt.get(from) ?? 0) + 1)
          asSocket.add(`${from}|${(socket as Socket).remotePort}`)
          release(from)
        }
      } catch {
        socket.destroy()
      }
    })
    made.listen(port, address)
    await Promise.race([once(made, 'listening'), once(made, 'error').then(([problem]) => Promise.reject(problem))])
    made.on('error', () => {})
    return made
  }

  // --- the checks of every request (S7) ---

  const refuse = (response: ServerResponse, status: number, reason: string) => {
    counted(`refused: ${reason}`)
    return reply(response, status)
  }

  /** The joined phone that both halves of the key name. */
  const phoneOf = (request: IncomingMessage): Phone | undefined => {
    const header = request.headers[KEY_HEADER]
    return store.find({ cookie: cookieOf(request, COOKIE), header: typeof header === 'string' ? header : undefined }, now())
  }

  async function receive(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const { host, origin, 'sec-fetch-site': site, 'content-type': type } = request.headers
    // A website can point a name of its own at this computer.
    if (host === undefined || !hosts.includes(host)) return refuse(response, 403, 'host')
    const method = METHODS.get(request.url ?? '')
    if (!method) return refuse(response, 404, 'path')
    if (request.method !== method) return reply(response, 405, '', { Allow: method })
    if (request.url === '/worklet.js') {
      if (page.worklet === undefined) return refuse(response, 404, 'path')
      return reply(response, 200, page.worklet, { 'Content-Type': 'text/javascript; charset=utf-8' })
    }
    if (method === 'GET') {
      // The one script by path is the mic's worklet, at this host's own address (S7.7).
      const policy = page.worklet === undefined ? page.policy : page.policy.replace('script-src ', `script-src https://${host}/worklet.js `)
      return reply(response, 200, page.html, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': policy })
    }
    if (origin !== `https://${host}` || site !== 'same-origin') return refuse(response, 403, 'origin')
    if (type !== 'application/json') return refuse(response, 415, 'type')
    const body = await bodyOf(request)
    if (body === undefined) return refuse(response, 413, 'size')
    const value = parsed(body)
    if (value === undefined || value === null || typeof value !== 'object') return refuse(response, 400, 'json')

    if (request.url === '/join') return joinPhone(value as { person?: unknown; phone?: unknown; code?: unknown; once?: unknown }, request, response)
    const phone = phoneOf(request)
    if (!phone) return refuse(response, 401, 'key')
    if (request.url === '/ticket') {
      if (!isOn) return refuse(response, 403, 'closed')
      // One live ticket per phone, and none past its time, so asking again and again holds no memory.
      for (const [old, held] of tickets) if (held.id === phone.id || held.until < now()) tickets.delete(old)
      const ticket = randomBytes(32).toString('base64url')
      tickets.set(ticket, { id: phone.id, cookie: sha(cookieOf(request, COOKIE) ?? ''), until: now() + TICKET_MS })
      return replyJson(response, { ticket, mark: `${roomMark.toString('hex')}.${sound?.voiceMark(roomMark) ?? ''}` }, { 'Set-Cookie': cookieHeader(cookieOf(request, COOKIE)!) })
    }
    return replyJson(response, await call(phone, value as { tool?: unknown; inputs?: unknown }))
  }

  async function joinPhone({ person, phone, code: typed, once: token }: { person?: unknown; phone?: unknown; code?: unknown; once?: unknown }, request: IncomingMessage, response: ServerResponse): Promise<void> {
    const from = request.socket.remoteAddress ?? ''
    const at = now()
    for (const [address, tried] of wrongCodes) if (tried.since + WRONG_CODES_MS <= at) wrongCodes.delete(address)
    const tried = wrongCodes.get(from)
    if (tried && tried.count >= (options.limits?.wrongCodes ?? MAX_WRONG_CODES)) {
      counted('refused: tries')
      return replyJson(response, { refused: PHONE_SAYS.tries })
    }
    // A one-time link's token stands in place of the code, under the same limit of wrong ones.
    const isLink = typeof token === 'string'
    const given = isLink ? token : codeOf(typed)
    const wanted = isLink ? (oneTime && oneTime.until > at ? oneTime.hash : undefined) : code === undefined ? undefined : sha(code)
    if (wanted === undefined || given === undefined || !same(sha(given), wanted)) {
      if (tried) tried.count += 1
      else wrongCodes.set(from, { count: 1, since: at })
      counted('refused: code')
      return replyJson(response, { refused: isLink ? PHONE_SAYS.link : PHONE_SAYS.code })
    }
    const personName = nameOf(person ?? '')
    const phoneName = nameOf(phone ?? '')
    if (personName === null || phoneName === null) return replyJson(response, { refused: PHONE_SAYS.name })
    if (store.isOwners(personName)) return replyJson(response, { refused: PHONE_SAYS.ownerName })
    const joined = store.join(personName, phoneName, from, at)
    if (!joined) return replyJson(response, { refused: PHONE_SAYS.full })
    // Spent in the same step as the join: nothing is awaited between the check and here.
    if (isLink) oneTime = undefined
    pushRoom()
    changed()
    const { phone: record, key } = joined
    return replyJson(
      response,
      { key: key.header, person: record.person, phone: record.phone, isGuest: record.isGuest },
      { 'Set-Cookie': cookieHeader(key.cookie) },
    )
  }

  async function call(phone: Phone, { tool, inputs }: { tool?: unknown; inputs?: unknown }): Promise<object> {
    if (tool === 'phone_take') return take(phone, (inputs as { person?: unknown } | null)?.person)
    if (tool === 'phone_leave') {
      sound?.leave(phone.id)
      return { data: {} }
    }
    // A joined phone shows the code, to share the room as the PC's popup does (S6.1). It goes to that phone alone.
    if (tool === 'phone_share') return code === undefined ? { refused: PHONE_SAYS.failed } : { data: { code } }
    if (typeof tool !== 'string' || !PAGE_CALLS.has(tool)) {
      counted('refused: call')
      return { refused: PHONE_SAYS.call }
    }
    // Each mute is one device's (S8.3): a joined page mutes its own mic and its own speaker, on that page, and never
    // this computer's mic or its voice for everyone (GRIM-327, the owner: "It's supposed to mute the speaker, not you").
    if (tool === 'voice_mute') return { refused: PHONE_SAYS.unmute }
    try {
      const answer = await answerPage({ tool, inputs }, tagOf(phone))
      return tool === 'voice_view' ? withMic(answer, phone) : answer
    } catch (problem) {
      failed('phone call', problem)
      return { refused: PHONE_SAYS.failed }
    }
  }

  /** **Use this phone** (S6.7, S8.3): this phone's mic is heard beside the others, and takes nothing from any device; at most 6 phones'. The person may give a name first, by Join's own rules (S6.1). */
  async function take(phone: Phone, person: unknown): Promise<object> {
    if (![...(sockets.get(phone.id) ?? [])].some(socket => micSockets.has(socket))) return { refused: PHONE_SAYS.noSocket }
    let named = phone
    // A guest at Who's speaking?, or any phone back from the door. The name alone changes: its id, key and mark stay.
    if (person !== undefined && person !== '') {
      const name = nameOf(person)
      // The owner's display name is refused in its own words, as at Join (S6.8.4); a phone marked This is me is left out.
      if (name !== null && name !== '' && !phone.mine && store.isOwners(name)) return { refused: PHONE_SAYS.ownerName }
      const renamed = name === null || name === '' ? undefined : store.rename(phone.id, name)
      if (!renamed) return { refused: PHONE_SAYS.name }
      named = renamed
      changed()
    }
    const taken = sound ? await sound.take(phone.id, tagOf(named)) : 'off'
    if (taken === 'full') return { refused: PHONE_SAYS.talking }
    if (!sound || taken !== 'open') return { refused: PHONE_SAYS.voiceOff }
    // A mark changed while the pipe was being joined: the listener hears the tag as it is now.
    const now = store.list().find(p => p.id === phone.id)
    if (now && tagOf(now) !== tagOf(named)) sound.retag(phone.id, tagOf(now))
    return { data: { person: named.person, isGuest: named.isGuest } }
  }

  /**
   * A phone's view of the page, with whether its own mic is open (S6.7). It names no other phone: every mic is open at
   * once, and the page has no "has the mic" line.
   */
  function withMic(answer: object, phone: Phone): object {
    const data = (answer as { data?: unknown }).data
    if (sound === undefined || typeof data !== 'object' || data === null) return answer
    return { ...answer, data: { ...data, phoneMic: { isMine: sound.holds(phone.id) } } }
  }

  // --- the WebSocket (S6.3, S7.5) ---

  /** Answers whether the socket was taken. */
  function upgrade(request: IncomingMessage, raw: Duplex, head: Buffer): boolean {
    const { host, origin, upgrade: asked, 'sec-websocket-key': key, 'sec-websocket-version': version, 'sec-websocket-protocol': protocol } = request.headers
    const no = (status: number, reason: string) => {
      counted(`refused: ${reason}`)
      raw.end(`HTTP/1.1 ${status} No\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`)
      return false
    }
    if (host === undefined || !hosts.includes(host)) return no(403, 'host')
    if (!isOn) return no(403, 'closed')
    // `/socket` carries the phone's mic up; `/listen` opens no mic and only hears (S7.6, S8.7.4).
    if ((request.url !== '/socket' && request.url !== '/listen') || request.method !== 'GET' || asked?.toLowerCase() !== 'websocket') return no(404, 'path')
    // Android Chrome sends no Sec-Fetch-Site on an upgrade (P1), so the exact Origin, the cookie and the ticket hold it.
    if (origin !== `https://${host}`) return no(403, 'origin')
    if (!isUpgradeKey(key, version)) return no(400, 'upgrade')
    const ticket = typeof protocol === 'string' && !protocol.includes(',') ? protocol.trim() : ''
    const held = tickets.get(ticket)
    tickets.delete(ticket)
    const cookie = cookieOf(request, COOKIE)
    if (!held || held.until < now() || cookie === undefined || !same(held.cookie, sha(cookie))) return no(401, 'ticket')
    if (!store.list().some(phone => phone.id === held.id)) return no(401, 'key')
    const isMic = request.url === '/socket'
    // `ws` takes the socket now, answering with the ticket as its protocol, and reads it as ./sound-socket.ts says.
    // A refusal that closes it is counted by its own reason.
    const count = (what: string) => {
      closedHere.add(socket)
      counted(what)
    }
    const socket: SoundSocket = takeSocket(ws, request, raw, head, ticket, isMic ? phoneReader(held.id, count) : listenReader(() => socket, count))
    if (isMic) micSockets.add(socket)
    speakers.set(socket, speakersOf())
    // One live socket a phone, `/socket` or `/listen`: a new one, as after a page reload or a mic closed, takes the place of the one before.
    const own = sockets.get(held.id) ?? new Set()
    for (const old of own) {
      // Told why, so that a second page of this phone does not take the socket back.
      closedHere.add(old)
      old.end({ replaced: true })
      setTimeout(() => old.destroy(), REPLACED_MS).unref()
    }
    own.clear()
    own.add(socket)
    sockets.set(held.id, own)
    sound?.hear(held.id, true)
    socket.onClose(() => {
      if (!closedHere.has(socket)) counted('closed: socket')
      own.delete(socket)
      // A phone with no socket left on `/socket` lets go of its mic (S8.3); one with no socket at all hears no more.
      if (![...own].some(other => micSockets.has(other))) sound?.leave(held.id)
      if (own.size === 0 && sockets.get(held.id) === own) sound?.hear(held.id, false)
    })
    return true
  }

  /** The phone's messages, read as ./sound-socket.ts reads them: samples from the phone that holds the mic, and how its lines ended. */
  function phoneReader(id: string, counted: (what: string) => void): SoundReader {
    return {
      counted,
      now,
      // Binary: the phone's samples, which go on only from the phone that holds the mic (S8.1).
      binary: payload => sound?.samples(id, payload),
      // Text: how a line ended on the phone, `{"played": <line>}` or `{"failed": <line>}`. Anything else is dropped.
      text(payload) {
        const said = parsed(payload.toString('utf8')) as { played?: unknown; failed?: unknown } | undefined
        const line = said?.played ?? said?.failed
        if (Number.isInteger(line) && (line as number) >= 0 && (line as number) <= 0xffffffff) sound?.played(id, line as number, said?.played !== undefined)
      },
    }
  }

  /** A `/listen` socket's messages (S7.6): a `played` or `failed` text, which is dropped, as the line ends on the PC; any other message closes it. */
  function listenReader(socket: () => SoundSocket, counted: (what: string) => void): SoundReader {
    const refuse = () => {
      counted('refused: listen')
      socket().destroy()
    }
    return {
      counted,
      now,
      binary: refuse,
      text(payload) {
        const said = parsed(payload.toString('utf8')) as { played?: unknown; failed?: unknown } | undefined
        const line = said?.played ?? said?.failed
        if (!(Number.isInteger(line) && (line as number) >= 0 && (line as number) <= 0xffffffff)) refuse()
      },
    }
  }

  // --- the switch and the owner's controls ---

  function status(): PhoneStatus {
    const phones = store.list().map(({ id, person, phone, mine, address, seenAt }) => ({ id, person, phone, mine, address, seenAt }))
    return {
      isOn,
      ...(oneNetwork ? { oneNetwork } : {}),
      ...(server && at ? { link: `https://${at.address}:${port}/` } : {}),
      ...(isOn && why ? { why } : {}),
      ...(cert ? { endsAt: cert.endsAt, sha256: cert.sha256 } : {}),
      phones,
    }
  }

  function setSwitch(wanted: boolean): void {
    isOn = wanted
    if (wanted) roomMark = randomBytes(8)
    code = wanted ? (options.newCode ?? makeJoinCode)() : undefined
    oneTime = undefined
    if (!keepsSwitch) return
    if (wanted) {
      mkdirSync(folder, { recursive: true })
      writeFileSync(switchFile, '')
    } else rmSync(switchFile, { force: true })
  }

  /** Lets the lock go, so the other host may open its room. */
  function letGo(): void {
    lock.release()
    wasHolder = false
  }

  /** Only the lock's holder writes `phones.json` and `phone-owner.json`; with no live holder, so may this one. */
  const mayWrite = () => !lock.elsewhere()

  /** Before a write by a host that holds no room: the other host may have written since this one read the files. */
  const readAfresh = () => {
    if (!wasHolder) store.reload()
  }

  /** Forgets every phone that a room which ended left, the owner's own too. Another host's phones are its own. */
  function forgetPhones(): void {
    if (mayWrite() && store.hasFile()) store.clear()
  }
  // A crash leaves them: a room that holds to one network starts with none.
  if (oneNetwork) forgetPhones()

  function dropPhone(id: string): void {
    sound?.leave(id)
    for (const socket of sockets.get(id) ?? []) {
      closedHere.add(socket)
      socket.destroy()
    }
    sockets.delete(id)
    for (const [ticket, held] of tickets) if (held.id === id) tickets.delete(ticket)
  }

  return {
    on: () =>
      inTurn(async () => {
        // Another host's room stays its own: this one writes no switch, and says why (docs/spec/incantation/03-modules.md).
        if (lock.elsewhere()) return { ...status(), why: 'host' as const }
        hasSlept()
        setSwitch(true)
        await check(oneNetwork ? await placeForOn() : undefined)
        pushRoom()
        changed()
        return status()
      }),
    off: () =>
      inTurn(async () => {
        setSwitch(false)
        await tellClosed()
        stop('off')
        why = undefined
        if (oneNetwork) forgetPlace()
        // Where the room holds to one network, no pairing is kept (docs/adr/0086).
        if (mayWrite()) {
          readAfresh()
          if (oneNetwork) store.clear()
          else store.keepOwners(now())
        }
        letGo()
        sound?.room(0)
        changed()
        return status()
      }),
    link: () =>
      inTurn(async () => {
        if (lock.elsewhere()) return { ...status(), why: 'host' as const }
        if (!isOn || !server) return status()
        const token = randomBytes(16).toString('base64url')
        oneTime = { hash: sha(token), until: now() + ONCE_MS }
        return { ...status(), once: token }
      }),
    renew: () =>
      inTurn(async () => {
        if (oneNetwork) {
          // For the place that is kept, wherever the computer is now.
          if (!kept) return status()
          await certificate.make({ address: kept.address })
        } else {
          const network = await networkNow()
          if (!('refused' in network)) await certificate.make(network)
        }
        stop('renew')
        cert = undefined
        await check()
        changed()
        return status()
      }),
    erase: () =>
      inTurn(async () => {
        setSwitch(false)
        await tellClosed()
        stop('erase')
        why = undefined
        cert = undefined
        if (mayWrite()) store.erase()
        // In memory it is this host's own, whoever holds the lock; Windows' is in files that both hosts use.
        if (oneNetwork) forgetPlace()
        else if (mayWrite()) certificate.erase()
        letGo()
        sound?.room(0)
        changed()
        return status()
      }),
    status,
    ownerName: () => store.owner(),
    setOwnerName(typed) {
      // An empty name clears it; one with no letter or digit, such as `---`, is no name people can read.
      if (!mayWrite()) return { refused: hostSays }
      const name = nameOf(typed)
      if (name === null || (name !== '' && foldName(name) === '')) return { refused: OWNER_NAME_SAYS.name }
      const set = store.setOwner(name)
      if (set !== 'set') return { refused: OWNER_NAME_SAYS[set] }
      changed()
      return undefined
    },
    joinCode: () => (isOn && server ? code : undefined),
    disconnect(id) {
      if (!mayWrite()) return false
      readAfresh()
      const was = store.disconnect(id)
      dropPhone(id)
      pushRoom()
      // A new join code each time, and no open link (S5).
      oneTime = undefined
      if (was && isOn) code = (options.newCode ?? makeJoinCode)()
      if (was) changed()
      return was
    },
    mark(id, mine) {
      if (!mayWrite()) return false
      readAfresh()
      const before = store.list().find(p => p.id === id)
      const was = store.mark(id, mine)
      if (!was) return was
      // The phone that holds the mic speaks under its new tag from its next word (S9.1). A new tag, never a take.
      const after = store.list().find(p => p.id === id)
      if (before && after && tagOf(before) !== tagOf(after)) sound?.retag(id, tagOf(after))
      pushRoom()
      changed()
      return was
    },
    tagOf(id) {
      const phone = store.list().find(p => p.id === id)
      return phone && tagOf(phone)
    },
    listening: () => (server && at ? { address: at.address, port } : undefined),
    elsewhere: () => (lock.elsewhere() ? hostSays : undefined),
    close() {
      isClosed = true
      clearInterval(rechecks)
      clearInterval(looks)
      stop('service')
      if (oneNetwork) {
        isOn = false
        code = undefined
        forgetPlace()
        forgetPhones()
      }
      letGo()
      sound?.close()
    },
  }
}
