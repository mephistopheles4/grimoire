// The door of the phone room: HTTPS on one interface, for phones that can reach it, while the owner's switch is on
// (docs/spec/incantation/03-modules.md): on Windows that of a Private network, and elsewhere that of the one network the
// switch was turned on for (docs/adr/0086).
// It holds the switch, the network, the certificate, the joined phones and every check of a request. What a phone
// finds behind it is a room's: but for its pages, which hold no data, the door hands a room only a call or a socket that
// passed each check, with the phone it came from. It logs counts only.
// A second way in, over Tailscale, can stand beside the one at home: each has its own listener, join code and phones, and
// closes without the other. There Tailscale holds the TLS connection, and hands each request to a plain listener on
// 127.0.0.1 with the caller's address in a header (docs/adr/0104).

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, linkSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import https from 'node:https'
import { isIP } from 'node:net'
import type { AddressInfo, Socket } from 'node:net'
import type { SecureContext, TLSSocket } from 'node:tls'
import { join } from 'node:path'
import type { Duplex } from 'node:stream'
import { phoneAppFiles } from '../panel/phone-app.ts'
import { foldName, markOf, nameOf, openPhoneStore, tagOf, UNUSED_MS, wayOf } from './phone-store.ts'
import type { By, Phone, PhoneStore, Way } from './phone-store.ts'
import { openOwnName } from './phone-own-name.ts'
import type { Notice, OwnNameOptions } from './phone-own-name.ts'
import { samePlace } from './phone-place.ts'
import type { Place } from './phone-place.ts'
import { isUpgradeKey } from './sound-socket.ts'
import { endLeftRoute, openTailscale } from './tailscale.ts'
import { bodyOf, parsed, reply, replyJson } from './web-answers.ts'
import { OWN_NAME_SAYS, OWNER_NAME_SAYS, PHONE_HOST_SAYS, PHONE_SAYS } from './words.ts'

/**
 * The one interface the service may listen on, or why there is none (S4.2): with this computer's name on Windows, whose
 * certificate holds it, and with the place on macOS and Linux.
 */
export type Network = { address: string; name?: string; place?: Place } | { refused: 'public' | 'adapter' | 'unread' | 'unsupported' }

/** What TLS serves: the PFX and its passphrase, as S5.1 keeps them, or a PEM pair, as the certificate kept in memory has it. */
export type Tls = { pfx: Buffer; passphrase: string } | { cert: string; key: string }

/** Which way into the room: over the home network, or over Tailscale. */
export type Over = 'home' | 'tailscale'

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
  /** The list of joined phones could not be read and was set aside, so each phone joins again. */
  isListLost?: true
  /** The way in over Tailscale, once somebody chose it or is setting it up. */
  away?: {
    state: 'missing' | 'signedOut' | 'stopped' | 'approval' | 'otherUser' | 'old' | 'ask' | 'enable' | 'rights' | 'port' | 'funnelPort' | 'starting' | 'up' | 'unseen' | 'silent' | 'refused'
    /** With `ask`, and beside `link`. */
    name?: string
    /** With `up` and `unseen`. */
    link?: string
    /** With `enable`: Tailscale's own page. */
    enable?: string
    /** With `rights`: the command to copy. */
    command?: string
  }
  /** The home link closed at a restart, and `openHome` opens it. */
  isHomeWaiting?: true
  /** The owner's own name for the room, while the settings hold a usable one. */
  ownName?: string
  /** What the link's page has for a certificate: the name's own, which brings no warning, or this computer's in its place, since the name's is not good or the name leads elsewhere. */
  certificate?: 'name' | 'fallback' | 'elsewhere'
  /** What is wrong with the name, its certificate or this computer's, or that a renewal failed, while the room is on: `{name}` in them is not filled in. */
  notices?: Notice[]
  phones: { id: string; person: string; phone: string; /** What a log and a message call this phone by, beside its names. */ mark: string; address: string; seenAt: number; /** How it joined, once the room has a name or had one. */ way?: Way; /** It is removed, but the list could not be saved: removing it again tries again. */ isUnsaved?: true }[]
}

/** How many phones are joined while the room is on: one that is paired with it off, or whose removal is not saved, is not. */
export const joinedIn = ({ isOn, phones }: PhoneStatus): number => (isOn ? phones.filter(({ isUnsaved }) => !isUnsaved).length : 0)

export type DoorOptions = {
  /** The service's state folder: `phones.json` and the switch are kept there. */
  folder: string
  port: number
  readNetwork(): Promise<Network>
  /** Changes when an address of this computer does. */
  interfaces(): string
  certificate: Certificate
  /** Hears that the status has changed. */
  changed?(): void
  /** Hears of one counted event: a refusal, a closed socket or a closed room by its reason, a connection, a disconnection. Nothing else. */
  counted?(what: string): void
  failed?(what: string, problem: unknown): void
  now?(): number
  /** Here for the tests. */
  recheckMs?: number
  rereadMs?: number
  lookMs?: number
  /** Makes the join code at each `on`. Here for the tests. */
  newCode?(): string
  /** Here for the tests: shorter waits, and more connections from one address than a phone may hold. Over Tailscale `perAddress` counts requests. */
  limits?: { handshakeMs?: number; headersMs?: number; perAddress?: number; socketsPerAddress?: number; wrongCodes?: number }
  /**
   * Whether the switch is kept in `phone.on`, as the service keeps it. The voice server of Codex or Antigravity keeps it in
   * memory alone: it never reads or writes that file, and starts with the room off (docs/spec/incantation/03-modules.md).
   * With `oneNetwork` it is kept there only while the way in over Tailscale is chosen, and brings that way back alone. Either
   * host then deletes it with the choice.
   */
  keepsSwitch?: boolean
  /**
   * Holds the room to the network that `on` found (docs/adr/0086), where no system marks a network Private. The switch,
   * the place and the certificate are then in memory alone, and the end of this process ends the room as `off` does, but for
   * the way in over Tailscale, which opens on no network (docs/adr/0104).
   */
  oneNetwork?: boolean
  /** Here for the tests: whom the certificate of the owner's own name must lead to, and where that name leads. */
  ownName?: Pick<OwnNameOptions, 'roots' | 'lookup'>
  /** Here for the tests: what keeps the route up over Tailscale. */
  tailscale?: typeof openTailscale
  /** The lock that keeps one room on a computer (docs/spec/incantation/03-modules.md). With none, `phone-host.lock` in `folder`. */
  lock?: HostLock
  /** Why another host's lock refuses this one's commands: the service's words, or the voice server's. */
  hostSays?: string
}

/** What a room serves by one path to anyone who reaches the door at `host`, joined or not: it holds no data. `leadsTo` is another of its paths. None answers as a path nobody has. */
export type Served = (host: string) => { body: string | Buffer; type: string; policy: string | undefined } | { leadsTo: string } | undefined

/** A joined phone as a room knows it: never its address, its times or the hash of its key. */
export type RoomPhone = Pick<Phone, 'id' | 'person' | 'phone' | 'isGuest'>

/** Runs an act once the answer to the call that asked for it is out. */
export type After = (act: () => Promise<unknown>) => void

/** One room behind the door: its pages, what a joined phone may ask in it, and what it holds of each phone. Each path is one room's alone. */
export type DoorRoom = {
  pages: ReadonlyMap<string, Served>
  /**
   * What answers a joined phone, by path. The phone may be gone, or the room closed, after a wait in it. `after` takes
   * what would cut the phone's own line, such as off: it runs once the answer is out.
   */
  calls: ReadonlyMap<string, (phone: RoomPhone, value: object, after: After) => Promise<object>>
  /** The sockets it takes, by path. The door has spent the phone's ticket, which the answer names as its protocol. */
  sockets?: { paths: readonly string[]; take(phone: RoomPhone, request: IncomingMessage, raw: Duplex, head: Buffer, ticket: string): void }
  /** What a page tells its room by, after a drop: the door's mark of this `on` goes in, and what comes out goes beside it with each ticket. */
  mark?(door: Buffer): string
  /** The room is closing for these phones, or for every phone when left out: tells each open page of theirs, and settles once each has heard it. The door waits for half a second at most. */
  closing?(ids?: readonly string[]): Promise<void>
  /** The room closed for these phones, or for every phone when left out: ends all it holds of them. */
  cut(ids?: readonly string[]): void
  /** That phone is joined no more: ends all it holds of it, its sockets too. */
  drop(id: string): void
  /** A display name changed, the computer's or a phone's. */
  named?(): void
  close?(): void
}

/** What the door gives a room behind it. */
export type DoorSide = {
  list(): RoomPhone[]
  isOwners(name: string): boolean
  rename(id: string, name: string): RoomPhone | undefined
  now(): number
  /** The log takes what is counted as it stands: fixed words alone, never a name, an address or a code. */
  counted(what: string): void
  /** The error's own text goes to the log. */
  failed(what: string, problem: unknown): void
  /** Says that the status has changed. */
  changed(): void
}

export type PhoneAccess = {
  /** Turns the switch on and listens, if this network allows. */
  on(): Promise<PhoneStatus>
  /** Turns it off: the port closes, every socket with it, and the phones used within 90 days stay joined (S4.1). Where the room holds to one network, only those that joined by a name do. */
  off(): Promise<PhoneStatus>
  /** A new certificate for the network of now (S5.4). */
  renew(): Promise<PhoneStatus>
  /** Off, and nothing of the feature stays: phones, the owner's display name, certificate and switch (S6.5). */
  erase(): Promise<PhoneStatus>
  status(): PhoneStatus
  /** The way in over Tailscale: `look` checks it, for a press; `again` does so for an open page's timer, and only until a stop; `stop` ends it; and `name` is the person's yes to that name. */
  away(change: 'look' | 'again' | 'stop' | { name: string }): Promise<PhoneStatus>
  /** Opens the home link that a restart closed, on the network of now. The other way's phones keep their lines. When it can't open, it goes on waiting, and this answer alone says why. */
  openHome(): Promise<PhoneStatus>
  /** Ends all that phone holds and makes a new join code, also when the list can't be saved: the status then marks the phone, and a second call tries again. */
  disconnect(id: string): boolean
  /** What starts a line of that phone (S9.1), or undefined for one that is not joined. */
  tagOf(id: string): string | undefined
  /** The owner's display name, or undefined for none (S6.8). Never in `status`, whose answer reaches a mod (S6.8.3). */
  ownerName(): string | undefined
  /** Sets it from the PC's own page alone (S6.8.1): '' clears it. Answers a refusal in fixed words, or nothing. */
  setOwnerName(typed: unknown): { refused: string } | undefined
  /** The join code of one way in, home when left out, while that way listens, for a person who is shown how to join (S6.1): never in `status`, a file or a log. */
  joinCode(over?: Over): string | undefined
  /** Here for the tests: the address it listens on. */
  listening(): { address: string; port: number } | undefined
  /** Another live process hosts the phone room: each phone command is refused with this, which names its next step (docs/spec/incantation/03-modules.md). */
  elsewhere(): string | undefined
  close(): void
}


export const COOKIE = '__Host-grimoire-phone'
export const KEY_HEADER = 'x-grimoire-phone'
const SWITCH_FILE = 'phone.on'
/** What the switch file holds. That it is there is the switch: this service reads no more of it, and the one before it wants this word. */
const SWITCH_MARK = 'brigade\n'
/** The Tailscale name that a person said yes to. That it is there is the choice of that way in, for both hosts. */
export const TAILSCALE_FILE = 'phone-tailscale.json'

/** On the name's own answers alone: from the first good visit a browser offers no way past a warning for that name. */
const STRICT = 'max-age=7776000'

const RECHECK_MS = 30 * 1000
/**
 * Where Windows marks the network: how old the last good read of it may be while the room is open and this computer neither
 * changed address nor slept. The read starts PowerShell and takes seconds on a busy computer (GRIM-830).
 */
const REREAD_MS = 5 * 60 * 1000
/** How long `off` and `erase` wait for each open page to take the word that the room closed. */
const CLOSING_MS = 500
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
/** Eight addresses, each with the five connections below. */
const MAX_CONNECTIONS = 40
/**
 * Connections from one address that are no open socket. A phone's page makes two calls at once (brigade/voice/phone.js), and its
 * sound socket is a third until it upgrades: on a slow line all three are under way together, and with 2 the phone lost its line.
 * The browser asks for the manifest and an icon beside them (../panel/phone-app.ts).
 */
const MAX_PER_ADDRESS = 5
/** Open sockets from one address: a phone keeps one while it calls, so a socket leaves the 5 above, and counts here (S7.4). */
const MAX_SOCKETS_PER_ADDRESS = 2
/** Wrong join codes one address may send in a minute; past it, its joins are refused before the code is checked (S6.1). */
const MAX_WRONG_CODES = 10
const WRONG_CODES_MS = 60 * 1000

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
      return (isHeld = holds())
    },
    release() {
      if (isHeld && holds()) rmSync(file, { force: true })
      isHeld = false
    },
    holds,
    elsewhere: () => isLive(holder()),
  }
}

/** What a request came by, what `Host` may say on it, and the address its limits count by. */
type Asked = { by: By; hosts: readonly string[]; address: string }

/** One way into the room, with what it holds while it listens. */
type WayIn<Server extends http.Server | https.Server = http.Server | https.Server> = {
  over: Over
  /** Undefined for a connection to cut. */
  asked(request: IncomingMessage): Asked | undefined
  server?: Server
  /** It closes while the room stays on: until it has, its phones hear what they hear from a room that is off. */
  isEnding: boolean
  connections: Set<Socket>
  /** The answers to calls in the rooms that have not gone out whole. */
  leaving: Set<ServerResponse>
  /** Wrong join codes by the address that sent them, for the last minute (S6.1). */
  wrongCodes: Map<string, { count: number; since: number }>
}

const roomPhone = ({ id, person, phone, isGuest }: Phone): RoomPhone => ({ id, person, phone, isGuest })

/** Opens the door, with the rooms behind it. */
export function openRoomDoor(options: DoorOptions, makes: readonly ((door: DoorSide) => DoorRoom)[]): PhoneAccess {
  const { folder, port, readNetwork, interfaces, certificate, changed = () => {}, counted = () => {}, failed = () => {} } = options
  const now = options.now ?? Date.now
  const store: PhoneStore = openPhoneStore(folder)
  const switchFile = join(folder, SWITCH_FILE)
  const oneNetwork = options.oneNetwork ?? false
  const keepsSwitch = options.keepsSwitch ?? true
  const choiceFile = join(folder, TAILSCALE_FILE)
  const lock = options.lock ?? openHostLock(folder)
  const hostSays = options.hostSays ?? PHONE_HOST_SAYS.voice
  /** Whether this process held the lock at the last look: a new take reads the store afresh (docs/spec/incantation/03-modules.md). */
  let wasHolder = false

  const newCode = options.newCode ?? makeJoinCode
  /** The name that a person said yes to, while the way in over Tailscale is chosen. */
  let chosen = readChoice()
  const route = (options.tailscale ?? openTailscale)({ folder, port, changed: () => void (isClosed || changed()) })
  /** The end of the last route, and of the listener it led to. */
  let routeEnd: Promise<void> = Promise.resolve()

  let isOn = keepsSwitch && existsSync(switchFile) && (!oneNetwork || chosen !== undefined)
  /** The home way stays closed after a restart, until somebody opens it: nobody has said which network it may open on. */
  let isHomeWaiting = oneNetwork && isOn
  /** The join code, in memory only: a new one at each `on`, and at each start with the switch on. */
  let code: string | undefined = isOn ? newCode() : undefined
  /** That of the way over Tailscale, made as it opens and at each `on`: a code counts only on the way that its link uses. */
  let awayCode: string | undefined
  let isClosed = false
  let why: Why | undefined
  /** Why this computer's own certificate serves nobody, while the owner's own name may keep the room open. */
  let selfWhy: Why | undefined
  /** The owner's own name that the link of now takes, or undefined for the address: the join code counts on that way alone. */
  let linkName: string | undefined
  let at: Extract<Network, { address: string }> | undefined
  let hosts: string[] = []
  let cert: { endsAt: number; sha256: string } | undefined
  /** The last renewal made no certificate. It stands until one is made, since a phone that pressed had its answer before the renewal ran. */
  let hasFailedRenewal = false
  let seenInterfaces = interfaces()
  /** The network the room was turned on for, with `oneNetwork`: `on` alone sets it. */
  let kept: Place | undefined
  /** The place was given up, since nothing could tell its network from another: `moved` until the next `on`. */
  let isDropped = false
  /** The wall clock at the last look, and how many sleeps were noticed: a check begun before one opens nothing after it. */
  let lookedAt = now()
  let sleeps = 0
  /** Whether this computer slept or changed address since the network was last read well: only a good read keeps the room open then. */
  let mayHaveMoved = false
  /** How many sleeps and changes of address were seen: a read begun before one does not settle it. */
  let moves = 0
  /** This computer's addresses just before the last good read of the open room's network, and when that was. */
  let atInterfaces: string | undefined
  let readAt = -Infinity
  /** A new one at each `on`: a page goes back by itself only into the room it was in. */
  let roomMark = randomBytes(8)
  /** One `on`, `off` or check at a time. */
  let turn: Promise<unknown> = Promise.resolve()
  const home: WayIn<https.Server> = { over: 'home', asked: askedAtHome, isEnding: false, connections: new Set(), leaving: new Set(), wrongCodes: new Map() }
  const away: WayIn<http.Server> = { over: 'tailscale', asked: askedAway, isEnding: false, connections: new Set(), leaving: new Set(), wrongCodes: new Map() }
  /** What each address has under way over Tailscale. */
  const underWay = { requests: new Map<string, number>(), sockets: new Map<string, number>() }
  const tickets = new Map<string, { id: string; cookie: Buffer; until: number }>()

  const rooms = makes.map(make =>
    make({
      list: () => store.list().map(roomPhone),
      isOwners: store.isOwners,
      rename(id, name) {
        const renamed = store.rename(id, name)
        return renamed && roomPhone(renamed)
      },
      now,
      counted,
      failed,
      changed,
    }))
  /** The apps' files are the door's own, so the room of each host has them. */
  const files = new Map<string, Served>([...phoneAppFiles()].map(([path, file]) => [path, () => ({ ...file, policy: undefined })]))
  const pages = new Map([...files, ...rooms.flatMap(room => [...room.pages])])
  const calls = new Map(rooms.flatMap(room => [...room.calls]))
  const named = ['/join', '/ticket', ...files.keys(), ...rooms.flatMap(room => [...room.pages.keys(), ...room.calls.keys(), ...(room.sockets?.paths ?? [])])]
  if (new Set(named).size < named.length) throw new Error('two rooms behind the door name one path')
  const methods = new Map([...[...pages.keys()].map(path => [path, 'GET'] as const), ['/join', 'POST'] as const, ['/ticket', 'POST'] as const, ...[...calls.keys()].map(path => [path, 'POST'] as const)])

  const own = openOwnName({ folder, now, looked: () => void (isClosed || (settleWay(), changed())), ...options.ownName })

  /**
   * The link takes the name while its certificate is good and it leads here. A change of way makes a new code, so a code
   * caught at the address's warning joins nobody by the name, and one of an old name nobody by the new.
   */
  function settleWay(): void {
    const name = own.context() && own.leadsHere() ? own.name() : undefined
    if (name === linkName) return
    linkName = name
    if (isOn) code = newCode()
  }

  /** What a connection over the home network came by, from the name it asked for in TLS, and what `Host` may say on it. None for a name whose certificate is not good, or an address with no certificate: a resumed session asks for none. */
  function askedAtHome({ socket }: IncomingMessage): Asked | undefined {
    const asked = (socket as TLSSocket & { servername?: string | false | null }).servername
    const address = socket.remoteAddress ?? ''
    const name = own.name()
    if (name !== undefined && typeof asked === 'string' && asked.toLowerCase() === name) return own.context() ? { by: { byName: name }, hosts: [`${name}:${port}`], address } : undefined
    return hosts.length > 0 ? { by: {}, hosts, address } : undefined
  }

  /** Tailscale writes the caller's address itself, over anything the caller sent. */
  function askedAway({ headers }: IncomingMessage): Asked | undefined {
    return chosen === undefined ? undefined : { by: { byName: chosen, over: 'tailscale' }, hosts: [`${chosen}:${port}`], address: String(headers['x-forwarded-for'] ?? '') }
  }

  /** Has each room do its part of an end. One that fails keeps no other from its own. */
  function inEach(act: (room: DoorRoom) => void): void {
    for (const room of rooms) {
      try {
        act(room)
      } catch (problem) {
        failed('phone room', problem)
      }
    }
  }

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

  /** The phones that joined by that way. */
  const idsOn = (way: WayIn): string[] => store.list().filter(({ over = 'home' }) => over === way.over).map(({ id }) => id)
  const isOpen = (way: WayIn) => isOn && !way.isEnding && way.server !== undefined

  /** Ends the tickets of these phones, or all of them when left out. */
  function endTickets(ids?: readonly string[]): void {
    for (const [ticket, { id }] of tickets) if (!ids || ids.includes(id)) tickets.delete(ticket)
  }

  /** Lets each room tell its open pages that the room closed, before anything closes (S4.3): those of one way in, or all of them when left out. */
  async function tellClosed(way?: WayIn): Promise<void> {
    const ids = way && idsOn(way)
    endTickets(ids)
    let late: NodeJS.Timeout | undefined
    // Then the answers to the calls that ended go out, before `stop` cuts what they go out on.
    const told = Promise.all(rooms.map(async room => room.closing?.(ids).catch(problem => failed('phone room', problem)))).then(() => Promise.all((way ? [way] : [home, away]).flatMap(({ leaving }) => [...leaving]).map(response => once(response, 'close').catch(() => {}))))
    await Promise.race([told, new Promise(done => (late = setTimeout(done, CLOSING_MS)))])
    clearTimeout(late)
  }

  /** Closes one way in, and counts it by `reason`. The phones of the other keep all they have. */
  function shut(way: WayIn, reason: string): void {
    if (!way.server) return
    counted(way === home ? `room: ${reason}` : `room away: ${reason}`)
    if (way === home) way.server.close()
    way.server.closeAllConnections()
    for (const socket of way.connections) socket.destroy()
    way.connections.clear()
    way.server = undefined
    const ids = home.server || away.server ? idsOn(way) : undefined
    endTickets(ids)
    inEach(room => room.cut(ids))
  }

  /** Closes the way in over the home network. */
  function stop(reason: string): void {
    shut(home, reason)
    at = undefined
    hosts = []
  }

  /** Closes the way in over Tailscale. Its listener stays, and lets nobody in, until the route is gone: else the route could lead to another program's port. */
  function stopAway(reason: string): void {
    const { server } = away
    shut(away, reason)
    routeEnd = Promise.all([routeEnd, route.stop().catch(problem => failed('phone way', problem))]).then(() => {
      server?.close()
      server?.closeAllConnections()
    })
  }

  /** Closes every way in. */
  function stopAll(reason: string): void {
    stopAway(reason)
    stop(reason)
  }

  /** Opens the way in over Tailscale, once it is chosen, whatever network the computer is on: it listens on 127.0.0.1 alone. */
  async function openAway(): Promise<void> {
    if (chosen === undefined) return away.server && stopAway('off')
    try {
      away.server ??= await listenAway()
    } catch (problem) {
      return failed('phone way', problem)
    }
    if (isClosed || !isOn) return stopAway('off')
    awayCode ??= newCode()
    route.start({ inside: (away.server.address() as AddressInfo).port, name: chosen })
  }

  function readChoice(): string | undefined {
    try {
      const { name } = JSON.parse(readFileSync(choiceFile, 'utf8')) as { name?: unknown }
      return typeof name === 'string' && name !== '' ? name : undefined
    } catch {
      return undefined
    }
  }

  /** Keeps the yes with the name it was for, or forgets it. */
  function choose(name: string | undefined): void {
    if (name === undefined) rmSync(choiceFile, { force: true })
    else {
      mkdirSync(folder, { recursive: true })
      const next = `${choiceFile}.${process.pid}.tmp`
      writeFileSync(next, JSON.stringify({ name }))
      renameSync(next, choiceFile)
    }
    chosen = name
    awayCode = undefined
  }

  /** Gives up the place and its certificate: what was made for one `on` serves no other. */
  function forgetPlace(): void {
    kept = undefined
    certificate.erase()
    cert = undefined
    hasFailedRenewal = false
  }

  /** With no hardware address of the router, two networks can look the same: the place holds no longer than it is seen. */
  function dropVague(): void {
    if (kept && kept.hardware === undefined) {
      kept = undefined
      isDropped = true
    }
  }

  /** What a read of the network said, with this computer's addresses and `moves` from before it began. */
  type Read = { network: Network; seen: string; moves: number }

  /** The computer may be on another network now. */
  function moved(): void {
    mayHaveMoved = true
    moves++
  }

  /**
   * Whether the computer slept since the last look. Then what listens closes at once, outside the queue, and a new check
   * waits its turn. Every look, check and new connection asks, since after a sleep any of them can come first.
   * On Windows it closes nothing and answers false: there a sleep only counts as a move, so the next check reads the network.
   */
  function hasSlept(): boolean {
    const gap = Math.abs(now() - lookedAt)
    lookedAt = now()
    if (gap > SLEPT_MS) moved()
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
   * new certificate, and who joined by address before joins again with the new code. After a sleep while it read, nobody knows where the press was: no place is kept.
   */
  async function placeForOn(): Promise<Read | undefined> {
    const begun = sleeps
    const before = { seen: interfaces(), moves }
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
    return isSure ? { network, ...before } : undefined
  }

  /** Listens when the switch is on and this network allows, and says why not when it doesn't. `given` is what `on` has just read. */
  async function check(given?: Read): Promise<void> {
    // Before the wait for the lock: a sleep in it is one that `given` was read before.
    const begun = sleeps
    if (!isOn || isClosed) {
      stopAll('off')
      letGo()
      why = undefined
      return
    }
    // One room on a computer: the other host opens none, and one that lost the lock closes its own (docs/spec/incantation/03-modules.md).
    if (!(await lock.take())) {
      stopAll('host')
      wasHolder = false
      why = 'host'
      return
    }
    if (!wasHolder) {
      store.reload()
      // Where the room ends with its host, the phones that joined by its address go with it.
      if (oneNetwork) forgetPhones()
      wasHolder = true
      chosen = readChoice()
      saveSwitch()
    }
    await openAway()
    if (isHomeWaiting) return void (why = undefined)
    await own.check()
    settleWay()
    // A sleep since the check began has closed the room and asked for a check of its own.
    const isStale = () => hasSlept() || sleeps !== begun
    if (isStale()) return
    /** The network of the open room, while nothing says that the computer moved. */
    const unmoved = () => (home.server && !mayHaveMoved && interfaces() === atInterfaces ? at : undefined)
    const before = given ?? { seen: interfaces(), moves }
    // Where Windows marks the network, the last good read still counts for a while, and none is made.
    const notDue = !oneNetwork && now() - readAt < (options.rereadMs ?? REREAD_MS) ? unmoved() : undefined
    let network = given?.network ?? notDue ?? (await networkNow())
    if (isStale()) return
    // A slow or failed read closes no room by itself. A place without the router's hardware address holds only while it is seen.
    const borne = 'refused' in network && network.refused === 'unread' && (!oneNetwork || kept?.hardware !== undefined) ? unmoved() : undefined
    if (borne) network = borne
    const refused = refusalOn(network)
    if ('refused' in network || refused) {
      stop(refused ?? 'unread')
      why = refused
      return
    }
    const isReadWell = !notDue && !borne
    if (isReadWell) {
      if (moves === before.moves) mayHaveMoved = false
      atInterfaces = before.seen
      readAt = now()
    }
    const isUp = home.server !== undefined && at?.address === network.address && at.name === network.name
    own.look(network.address, !isUp)
    settleWay()
    if (isUp && !selfWhy && cert && cert.endsAt > now()) return
    if (!isUp) stop('changed')
    let loaded = await certificate.load(network)
    if ('refused' in loaded && loaded.refused === 'none' && (await certificate.make(network))) {
      hasFailedRenewal = false
      loaded = await certificate.load(network)
    }
    if (isStale()) return
    if (!('refused' in loaded)) cert = { endsAt: loaded.endsAt, sha256: loaded.sha256 }
    selfWhy = !('refused' in loaded) ? (loaded.endsAt <= now() ? 'expired' : undefined) : loaded.refused === 'other' ? 'renew' : 'certificate'
    // With no certificate here, a connection by address fails, and the owner's own name keeps the room open.
    const tls = 'refused' in loaded || selfWhy ? undefined : loaded.tls
    if (!tls && !own.context()) {
      stop('changed')
      why = selfWhy
      return
    }
    try {
      if (home.server) home.server.setSecureContext(tls ?? {})
      else home.server = await listenAtHome({ address: network.address, port }, { ...tls, SNICallback })
    } catch (problem) {
      why = (problem as { code?: string }).code === 'EADDRINUSE' ? 'port' : 'unread'
      return
    }
    if (isClosed || !isOn || isStale()) return stop('sleep')
    at = network
    hosts = !tls ? [] : [`${network.address}:${port}`, ...(network.name === undefined ? [] : [`${network.name}.local:${port}`])]
    why = undefined
  }

  const recheck = () => inTurn(() => check()).then(changed, problem => failed('phone check', problem))

  // A sleep asks for its own check.
  const rechecks = setInterval(() => void (hasSlept() || recheck()), options.recheckMs ?? RECHECK_MS)
  const looks = setInterval(() => {
    const isAsked = hasSlept()
    const seen = interfaces()
    if (seen === seenInterfaces) return
    seenInterfaces = seen
    moved()
    if (!isAsked) void recheck()
  }, options.lookMs ?? LOOK_MS)
  rechecks.unref()
  looks.unref()
  // Another host's route is its own.
  if (!lock.elsewhere()) void inTurn(() => endLeftRoute(folder)).catch(problem => failed('phone way', problem))
  if (isOn) void recheck()

  /** The name's certificate for the name, and the server's own for any other. An empty answer would give the server's own, so a name with none is an error. */
  function SNICallback(asked: string, done: (problem: Error | null, context?: SecureContext) => void): void {
    if (asked.toLowerCase() !== own.name()) return done(null)
    const context = own.context()
    if (context) done(null, context)
    else done(new Error('no certificate for the name'))
  }

  /** Has the server of one way in answer nothing but whole requests, and waits until it listens. */
  async function listen<Server extends http.Server | https.Server>(way: WayIn, made: Server, { address, port }: { address: string; port: number }): Promise<Server> {
    made.on('clientError', (_problem: Error, socket: Duplex) => socket.destroy())
    made.on('checkExpectation', (request: IncomingMessage) => request.socket.destroy())
    made.on('request', (request: IncomingMessage, response: ServerResponse) => void receive(way, request, response).catch(() => response.destroy()))
    made.listen(port, address)
    await Promise.race([once(made, 'listening'), once(made, 'error').then(([problem]) => Promise.reject(problem))])
    made.on('error', () => {})
    return made
  }

  /** Listens over the home network, with limits on the connections of each address. */
  async function listenAtHome(at: { address: string; port: number }, tls: https.ServerOptions): Promise<https.Server> {
    const { connections } = home
    const { handshakeMs = HANDSHAKE_MS, headersMs = HEADERS_MS, perAddress: maxPerAddress = MAX_PER_ADDRESS, socketsPerAddress: maxSockets = MAX_SOCKETS_PER_ADDRESS } = options.limits ?? {}
    const made = https.createServer({ ...tls, handshakeTimeout: handshakeMs, requestTimeout: CALL_MS, headersTimeout: headersMs, requireHostHeader: true, connectionsCheckingInterval: 500 })
    made.maxConnections = MAX_CONNECTIONS
    const perAddress = new Map<string, number>()
    const release = (from: string) => {
      const left = (perAddress.get(from) ?? 1) - 1
      if (left > 0) perAddress.set(from, left)
      else perAddress.delete(from)
    }
    /** Connections, by address and port, that became a phone's one socket: they count toward the room's and the address's sockets, not its 5. */
    const asSocket = new Set<string>()
    const socketsAt = new Map<string, number>()
    const begun = sleeps
    made.on('connection', (socket: Socket) => {
      const from = socket.remoteAddress ?? ''
      // Before TLS, and before it counts: after a sleep nothing is let in until the network is read again. Where the
      // phone comes from is no test, so that one on a VPN joins (docs/adr/0086).
      if (oneNetwork && (hasSlept() || sleeps !== begun)) {
        counted('refused: sleep')
        return void socket.destroy()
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
    made.on('upgrade', (request, socket, head: Buffer) => {
      socket.on('error', () => {})
      try {
        // A phone keeps its socket open while it calls, as the page polls: the socket leaves the address's count (S7.4).
        const from = (socket as Socket).remoteAddress ?? ''
        if ((socketsAt.get(from) ?? 0) >= maxSockets) {
          counted('refused: connections')
          return void socket.destroy()
        }
        if (upgrade(home, request, socket, head)) {
          socketsAt.set(from, (socketsAt.get(from) ?? 0) + 1)
          asSocket.add(`${from}|${(socket as Socket).remotePort}`)
          release(from)
        }
      } catch {
        socket.destroy()
      }
    })
    return listen(home, made, at)
  }

  /**
   * Listens for what Tailscale hands on. Each request comes on a connection of its own from this computer, so nothing is
   * capped before its headers say whose it is: `receive` and `upgrade` count by that address.
   */
  async function listenAway(): Promise<http.Server> {
    const { connections } = away
    const made = http.createServer({ requestTimeout: CALL_MS, headersTimeout: options.limits?.headersMs ?? HEADERS_MS, requireHostHeader: false, connectionsCheckingInterval: 500 })
    made.on('connection', (socket: Socket) => {
      connections.add(socket)
      socket.on('error', () => {})
      socket.on('close', () => connections.delete(socket))
    })
    made.on('upgrade', (request, socket, head: Buffer) => {
      socket.on('error', () => {})
      try {
        if (upgrade(away, request, socket, head)) countAway('sockets', askedAway(request)!.address, socket)
      } catch {
        socket.destroy()
      }
    })
    return listen(away, made, { address: '127.0.0.1', port: 0 })
  }

  /** What a request over Tailscale lacks beside its `Host`, in the word it is counted by. */
  function lackIn({ headers }: IncomingMessage): 'caller' | 'funnel' | undefined {
    // More than one of them reads as one with commas in it.
    if (isIP(String(headers['x-forwarded-for'] ?? '')) === 0) return 'caller'
    // Tailscale sets it on a visit from the internet, and takes it off what a caller sent.
    return headers['tailscale-funnel-request'] === undefined ? undefined : 'funnel'
  }

  /** Whether that address, or the whole way over Tailscale, has all it may have under way. */
  function isFull(kind: keyof typeof underWay, address: string): boolean {
    const { perAddress = MAX_PER_ADDRESS, socketsPerAddress = MAX_SOCKETS_PER_ADDRESS } = options.limits ?? {}
    const inAll = [...underWay.requests.values(), ...underWay.sockets.values()].reduce((sum, count) => sum + count, 0)
    return (underWay[kind].get(address) ?? 0) >= (kind === 'requests' ? perAddress : socketsPerAddress) || inAll >= MAX_CONNECTIONS
  }

  /** Counts one more until `held` closes. */
  function countAway(kind: keyof typeof underWay, address: string, held: ServerResponse | Duplex): void {
    const counts = underWay[kind]
    counts.set(address, (counts.get(address) ?? 0) + 1)
    held.once('close', () => {
      const left = counts.get(address)! - 1
      if (left > 0) counts.set(address, left)
      else counts.delete(address)
    })
  }

  // --- the checks of every request (S7) ---

  const refuse = (response: ServerResponse, status: number, reason: string) => {
    counted(`refused: ${reason}`)
    return reply(response, status)
  }

  /** The joined phone that both halves of the key name. */
  const phoneOf = (way: WayIn, request: IncomingMessage): Phone | undefined => {
    const header = request.headers[KEY_HEADER]
    const from = way.asked(request)
    return from && store.find({ cookie: cookieOf(request, COOKIE), header: typeof header === 'string' ? header : undefined }, now(), from.by)
  }

  async function receive(way: WayIn, request: IncomingMessage, response: ServerResponse): Promise<void> {
    const { host, origin, 'sec-fetch-site': site, 'content-type': type } = request.headers
    const from = way.asked(request)
    if (!from) {
      counted('refused: certificate')
      return void request.socket.destroy()
    }
    if (from.by.byName !== undefined) response.setHeader('Strict-Transport-Security', STRICT)
    if (way === away && route.arrives(request.url)) return reply(response, 204)
    // A website can point a name of its own at this computer.
    if (host === undefined || !from.hosts.includes(host)) return refuse(response, 403, 'host')
    if (way === away) {
      const lack = lackIn(request)
      if (lack) return refuse(response, 403, lack)
      if (isFull('requests', from.address)) return refuse(response, 429, 'requests')
      countAway('requests', from.address, response)
    }
    const path = request.url ?? ''
    const method = methods.get(path)
    if (!method) return refuse(response, 404, 'path')
    if (request.method !== method) return reply(response, 405, '', { Allow: method })
    if (method === 'GET') {
      const page = pages.get(path)
      const given = typeof page === 'function' ? page(host) : undefined
      if (given === undefined) return refuse(response, 404, 'path')
      if ('leadsTo' in given) return reply(response, 302, '', { Location: given.leadsTo })
      return reply(response, 200, given.body, { 'Content-Type': given.type, ...(given.policy === undefined ? {} : { 'Content-Security-Policy': given.policy }) })
    }
    if (origin !== `https://${host}` || site !== 'same-origin') return refuse(response, 403, 'origin')
    if (type !== 'application/json') return refuse(response, 415, 'type')
    const body = await bodyOf(request)
    if (body === undefined) return refuse(response, 413, 'size')
    const value = parsed(body)
    if (value === undefined || value === null || typeof value !== 'object') return refuse(response, 400, 'json')

    if (path === '/join') return joinPhone(way, value as { person?: unknown; phone?: unknown; code?: unknown }, request, response)
    const phone = phoneOf(way, request)
    if (!phone) return refuse(response, 401, 'key')
    if (path === '/ticket') return giveTicket(way, phone, cookieOf(request, COOKIE) ?? '', response)
    const call = calls.get(path)
    if (typeof call !== 'function') return refuse(response, 404, 'path')
    if (!isOpen(way)) return refuse(response, 403, 'closed')
    way.leaving.add(response)
    response.once('close', () => way.leaving.delete(response))
    const acts: (() => Promise<unknown>)[] = []
    const given = await call(roomPhone(phone), value, act => acts.push(act))
    // A call can wait in its room, and the phone be sent away meanwhile, or the switch turned off.
    if (!isOpen(way)) return refuse(response, 403, 'closed')
    if (phoneOf(way, request)?.id !== phone.id) return refuse(response, 401, 'key')
    await replyJson(response, given)
    for (const act of acts) await act().catch(problem => failed('phone switch', problem))
  }

  /** A ticket for one socket, which the phone's page asks for before it opens one (S6.3). */
  async function giveTicket(way: WayIn, phone: Phone, cookie: string, response: ServerResponse): Promise<void> {
    if (!isOpen(way)) return refuse(response, 403, 'closed')
    // One live ticket per phone, and none past its time, so asking again and again holds no memory.
    for (const [old, held] of tickets) if (held.id === phone.id || held.until < now()) tickets.delete(old)
    const ticket = randomBytes(32).toString('base64url')
    tickets.set(ticket, { id: phone.id, cookie: sha(cookie), until: now() + TICKET_MS })
    const mark = [roomMark.toString('hex'), ...rooms.flatMap(room => room.mark?.(roomMark) ?? [])].join('.')
    return replyJson(response, { ticket, mark }, { 'Set-Cookie': cookieHeader(cookie) })
  }

  async function joinPhone(way: WayIn, { person, phone, code: typed }: { person?: unknown; phone?: unknown; code?: unknown }, request: IncomingMessage, response: ServerResponse): Promise<void> {
    const asked = way.asked(request)
    const from = asked?.address ?? ''
    const { wrongCodes } = way
    const at = now()
    for (const [address, tried] of wrongCodes) if (tried.since + WRONG_CODES_MS <= at) wrongCodes.delete(address)
    const tried = wrongCodes.get(from)
    if (tried && tried.count >= (options.limits?.wrongCodes ?? MAX_WRONG_CODES)) {
      counted('refused: tries')
      return replyJson(response, { refused: PHONE_SAYS.tries })
    }
    const given = codeOf(typed)
    const wanted = way === away ? away.server && awayCode : asked?.by.byName === linkName ? code : undefined
    if (wanted === undefined || given === undefined || !asked || !same(sha(given), sha(wanted))) {
      if (tried) tried.count += 1
      else wrongCodes.set(from, { count: 1, since: at })
      counted('refused: code')
      return replyJson(response, { refused: PHONE_SAYS.code })
    }
    const personName = nameOf(person ?? '')
    const phoneName = nameOf(phone ?? '')
    if (personName === null || phoneName === null) return replyJson(response, { refused: PHONE_SAYS.name })
    const joined = store.join(personName, phoneName, from, at, asked.by)
    if (!joined) return replyJson(response, { refused: PHONE_SAYS.full })
    changed()
    const { phone: record, key } = joined
    return replyJson(
      response,
      { key: key.header, person: record.person, phone: record.phone, isGuest: record.isGuest },
      { 'Set-Cookie': cookieHeader(key.cookie) },
    )
  }

  // --- the WebSocket (S6.3, S7.5) ---

  /** Answers whether a room took the socket. */
  function upgrade(way: WayIn, request: IncomingMessage, raw: Duplex, head: Buffer): boolean {
    const { host, origin, upgrade: asked, 'sec-websocket-key': key, 'sec-websocket-version': version, 'sec-websocket-protocol': protocol } = request.headers
    const no = (status: number, reason: string) => {
      counted(`refused: ${reason}`)
      raw.end(`HTTP/1.1 ${status} No\r\n${way === away ? `Strict-Transport-Security: ${STRICT}\r\n` : ''}Connection: close\r\nContent-Length: 0\r\n\r\n`)
      return false
    }
    const from = way.asked(request)
    if (!from) {
      counted('refused: certificate')
      return void raw.destroy(), false
    }
    if (host === undefined || !from.hosts.includes(host)) return no(403, 'host')
    if (way === away) {
      const lack = lackIn(request)
      if (lack) return no(403, lack)
      if (isFull('sockets', from.address)) return no(429, 'connections')
    }
    if (!isOpen(way)) return no(403, 'closed')
    const taker = rooms.find(({ sockets }) => sockets?.paths.includes(request.url ?? ''))?.sockets
    if (!taker || request.method !== 'GET' || asked?.toLowerCase() !== 'websocket') return no(404, 'path')
    // Android Chrome sends no Sec-Fetch-Site on an upgrade (P1), so the exact Origin, the cookie and the ticket hold it.
    if (origin !== `https://${host}`) return no(403, 'origin')
    if (!isUpgradeKey(key, version)) return no(400, 'upgrade')
    const ticket = typeof protocol === 'string' && !protocol.includes(',') ? protocol.trim() : ''
    const held = tickets.get(ticket)
    tickets.delete(ticket)
    const cookie = cookieOf(request, COOKIE)
    if (!held || held.until < now() || cookie === undefined || !same(held.cookie, sha(cookie))) return no(401, 'ticket')
    const phone = store.list().find(({ id }) => id === held.id)
    if (!phone || phone.byName !== from.by.byName || phone.over !== from.by.over) return no(401, 'key')
    taker.take(roomPhone(phone), request, raw, head, ticket)
    return true
  }

  // --- the switch and the owner's controls ---

  const renewalNotices = (): Notice[] => (!hasFailedRenewal ? [] : [home.server && cert && !selfWhy ? OWN_NAME_SAYS.kept : oneNetwork && !kept ? OWN_NAME_SAYS.placeless : OWN_NAME_SAYS.unmade])

  /** The way in over Tailscale as a page shows it: nothing before somebody chose it or looked, or while the room is off or another host's. */
  function awayNow(): PhoneStatus['away'] {
    if (!isOn || !wasHolder) return undefined
    const seen = route.away() ?? (chosen === undefined ? undefined : { state: 'starting' as const })
    return seen && { ...seen, ...(away.server && (seen.state === 'up' || seen.state === 'unseen') ? { link: `https://${chosen}:${port}/` } : {}) }
  }

  function status(): PhoneStatus {
    // The certificate can have ended since the last check.
    settleWay()
    const unsaved = store.unsaved()
    const joined = [...store.list(), ...unsaved]
    const ownName = own.name()
    const showsWay = ownName !== undefined || joined.some(phone => wayOf(phone) !== 'address')
    const phones = joined.map(phone => ({ id: phone.id, person: phone.person, phone: phone.phone, mark: markOf(phone.id), address: phone.address, seenAt: phone.seenAt, ...(showsWay ? { way: wayOf(phone) } : {}), ...(unsaved.includes(phone) ? { isUnsaved: true as const } : {}) }))
    const isByName = linkName !== undefined
    const link = !home.server || !at ? undefined : isByName ? `https://${linkName}:${port}/` : hosts.length > 0 ? `https://${at.address}:${port}/` : undefined
    // The room is open by the name alone, and the name does not lead here.
    const shownWhy = why ?? (home.server && !link ? selfWhy : undefined)
    const awayStatus = awayNow()
    const notices = [...renewalNotices(), ...own.notices(), ...(link && selfWhy ? [OWN_NAME_SAYS.address] : [])]
    return {
      isOn,
      ...(oneNetwork ? { oneNetwork } : {}),
      ...(link ? { link } : {}),
      ...(isOn && shownWhy && (!isHomeWaiting || shownWhy === 'host') ? { why: shownWhy } : {}),
      ...(isOn && isHomeWaiting ? { isHomeWaiting: true as const } : {}),
      ...(awayStatus ? { away: awayStatus } : {}),
      ...(ownName === undefined ? {} : { ownName, ...(link ? (isByName ? { certificate: 'name' as const } : { certificate: own.context() ? ('elsewhere' as const) : ('fallback' as const) }) : {}) }),
      ...(isOn && notices.length > 0 ? { notices } : {}),
      ...(cert ? { endsAt: cert.endsAt, sha256: cert.sha256 } : {}),
      ...(store.hasBad() ? { isListLost: true as const } : {}),
      phones,
    }
  }

  function setSwitch(wanted: boolean): void {
    // The other host may have changed the choice since this one last held the lock.
    if (!wasHolder) chosen = readChoice()
    isOn = wanted
    if (wanted) roomMark = randomBytes(8)
    code = wanted ? newCode() : undefined
    awayCode = undefined
    isHomeWaiting = false
    saveSwitch()
  }

  /** Keeps the switch as it is now, where it is kept. With `oneNetwork` the file is no word of ours before Tailscale is chosen. */
  function saveSwitch(): void {
    if (!keepsSwitch || (oneNetwork && chosen === undefined)) return
    if (isOn) {
      mkdirSync(folder, { recursive: true })
      writeFileSync(switchFile, SWITCH_MARK)
    } else rmSync(switchFile, { force: true })
  }

  /** Ends the choice of Tailscale, and with `oneNetwork` the kept switch that hung on it, whichever host ends it: else a later yes would bring a room back that was turned off. */
  function unchoose(): void {
    if (chosen !== undefined && oneNetwork) rmSync(switchFile, { force: true })
    choose(undefined)
  }

  /** Opens the home way on the network of now: a press reads it again, also when the room is open. */
  async function openHomeNow(): Promise<void> {
    readAt = -Infinity
    await check(oneNetwork ? await placeForOn() : undefined)
    changed()
  }

  /** Whether this host has the room open, so that Tailscale's command may run for it. */
  const isHosting = () => isOn && !isClosed && wasHolder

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

  /**
   * Forgets the phones that joined by the address of a room which ended. One that joined by a name stays:
   * its certificate names the computer, on any network (docs/adr/0086, 0104). Another host's phones are its own.
   */
  function forgetPhones(): void {
    if (!mayWrite() || !store.hasFile()) return
    // Else a phone that was removed at the other host would come back from this one's memory.
    readAfresh()
    store.keepNamed(now())
  }
  // A crash leaves them.
  if (oneNetwork) forgetPhones()

  return {
    on: async () => {
      const opened = await inTurn(async () => {
        // Another host's room stays its own: this one writes no switch, and says why (docs/spec/incantation/03-modules.md).
        if (lock.elsewhere()) return { ...status(), why: 'host' as const }
        hasSlept()
        setSwitch(true)
        await openHomeNow()
        return status()
      })
      if (!opened.isOn || opened.why === 'host') return opened
      // The link of an answer to `on` is one that stays, so it waits for the lookup, and `off` waits for neither.
      await own.settled()
      return status()
    },
    off: () =>
      inTurn(async () => {
        setSwitch(false)
        await tellClosed()
        stopAll('off')
        await routeEnd
        why = undefined
        if (oneNetwork) forgetPlace()
        // Where the room holds to one network, no pairing by its address is kept (docs/adr/0086).
        if (mayWrite()) {
          readAfresh()
          if (oneNetwork) store.keepNamed(now(), true)
          else store.keepUsed(now())
        }
        letGo()
        changed()
        return status()
      }),
    renew: () =>
      inTurn(async () => {
        let isMade = false
        let problem: unknown = new Error('no certificate was made')
        try {
          if (oneNetwork) {
            // For the place that is kept, wherever the computer is now.
            if (!kept && !isOn) return { ...status(), notices: [OWN_NAME_SAYS.none] }
            // The home way makes a new certificate as it opens.
            if (isHomeWaiting) return status()
            isMade = kept !== undefined && (await certificate.make({ address: kept.address }))
          } else {
            const network = await networkNow()
            isMade = !('refused' in network) && (await certificate.make(network))
          }
        } catch (thrown) {
          problem = thrown
        }
        hasFailedRenewal = !isMade
        if (!isMade) failed('phone renewal', problem)
        stop('renew')
        cert = undefined
        // It loads what is there: with none made, the old one.
        await check()
        changed()
        // With the room off the status has no notices, and whoever typed the renewal still hears that it failed.
        return isOn ? status() : { ...status(), ...(hasFailedRenewal ? { notices: renewalNotices() } : {}) }
      }),
    erase: () =>
      inTurn(async () => {
        // The answer says that the files of a name stay, also when the room was never on.
        own.read()
        // The name stays public, so the answer says that there was one, also when the other host took the yes.
        if (!wasHolder) chosen = readChoice()
        const was = chosen === undefined ? undefined : { state: awayNow()?.state ?? ('stopped' as const) }
        setSwitch(false)
        await tellClosed()
        stopAll('erase')
        await routeEnd
        why = undefined
        cert = undefined
        hasFailedRenewal = false
        if (mayWrite()) {
          store.erase()
          unchoose()
        }
        // In memory it is this host's own, whoever holds the lock; Windows' is in files that both hosts use.
        if (oneNetwork) forgetPlace()
        else if (mayWrite()) certificate.erase()
        letGo()
        changed()
        return { ...status(), ...(was ? { away: was } : {}) }
      }),
    status,
    async away(change) {
      if (change === 'stop') {
        return inTurn(async () => {
          if (!mayWrite()) return status()
          away.isEnding = true
          try {
            if (away.server) await tellClosed(away)
            stopAway('stop')
            unchoose()
          } finally {
            away.isEnding = false
          }
          await routeEnd
          changed()
          return status()
        })
      }
      if (!isHosting()) return status()
      if (change === 'again' && route.away() === undefined) return status()
      if (change === 'look' || change === 'again') return await route.look(), status()
      const known = route.away()
      const seen = known?.state === 'ask' ? known : await route.look()
      return inTurn(async () => {
        // The yes is to the name that Tailscale gives now, and to no other.
        if (!isHosting() || seen.state !== 'ask' || seen.name !== change.name) return status()
        choose(change.name)
        saveSwitch()
        await openAway()
        changed()
        return status()
      })
    },
    async openHome() {
      const pressed = await inTurn(async () => {
        if (!isHosting() || !isHomeWaiting) return {}
        hasSlept()
        isHomeWaiting = false
        await openHomeNow()
        if (home.server) return { isOpen: true }
        // It waits for the next press, and this one hears why. Off and on again would cut the phones of the other way.
        isHomeWaiting = true
        return why ? { why } : {}
      })
      if ('isOpen' in pressed) await own.settled()
      return { ...status(), ...('why' in pressed ? pressed : {}) }
    },
    ownerName: () => store.owner(),
    setOwnerName(typed) {
      // An empty name clears it; one with no letter or digit, such as `---`, is no name people can read.
      if (!mayWrite()) return { refused: hostSays }
      const name = nameOf(typed)
      if (name === null || (name !== '' && foldName(name) === '')) return { refused: OWNER_NAME_SAYS.name }
      readAfresh()
      const set = store.setOwner(name)
      if (set !== 'set') return { refused: OWNER_NAME_SAYS[set] }
      inEach(room => room.named?.())
      changed()
      return undefined
    },
    joinCode(over = 'home') {
      settleWay()
      if (over === 'tailscale') return away.server && awayCode
      return isOn && home.server ? code : undefined
    },
    disconnect(id) {
      if (!mayWrite()) return false
      let isFresh = true
      try {
        readAfresh()
      } catch (problem) {
        failed('phone removal', problem)
        isFresh = false
      }
      let was: boolean
      try {
        was = store.disconnect(id, isFresh)
      } catch (problem) {
        // What the phone holds ends whether or not the list is saved; the status names the phone until it is.
        failed('phone removal', problem)
        was = true
      }
      endTickets([id])
      inEach(room => room.drop(id))
      // A new join code each time, which ends every link shown before (S5).
      if (was && isOn) {
        code = newCode()
        if (awayCode !== undefined) awayCode = newCode()
      }
      if (was) changed()
      return was
    },
    tagOf(id) {
      const phone = store.list().find(p => p.id === id)
      return phone && tagOf(phone)
    },
    listening: () => (home.server && at ? { address: at.address, port } : undefined),
    elsewhere: () => (lock.elsewhere() ? hostSays : undefined),
    close() {
      isClosed = true
      clearInterval(rechecks)
      clearInterval(looks)
      stopAll('service')
      if (oneNetwork) {
        isOn = false
        code = undefined
        forgetPlace()
        forgetPhones()
      }
      letGo()
      inEach(room => room.close?.())
    },
  }
}
