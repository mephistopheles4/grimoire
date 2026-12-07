// The phone listener: the Incantation page for phones on the same network, over HTTPS on one private
// interface, while the owner's switch is on (docs/spec/0034-incantation-from-a-phone.md, S4, S6 and S7).
// It holds the joined phones and the checks. It hears and says nothing itself: a phone's calls go to the
// same answers as the page on this computer, but for the ones a phone may not make. It logs counts only.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import https from 'node:https'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import { join } from 'node:path'
import type { Duplex } from 'node:stream'
import { finished } from 'node:stream/promises'
import { openPhoneSound } from './phone-sound.ts'
import type { Down, PhoneSound } from './phone-sound.ts'
import { foldName, nameOf, openPhoneStore, tagOf } from './phone-store.ts'
import type { Phone, PhoneStore } from './phone-store.ts'
import { OWNER_NAME_SAYS, PHONE_SAYS } from './words.ts'

/** The one interface the service may listen on, or why there is none (S4.2). */
export type Network = { address: string; name: string } | { refused: 'public' | 'adapter' | 'unread' | 'unsupported' }

/** What TLS serves: the PFX and its passphrase, as S5.1 keeps them, or a PEM pair, for the tests. */
export type Tls = { pfx: Buffer; passphrase: string } | { cert: string; key: string }

export type Certificate = {
  /** The certificate for this network, unwrapped into memory, or why there is none. `none` makes one. */
  load(network: { address: string; name: string }): Promise<{ tls: Tls; endsAt: number; sha256: string } | { refused: 'none' | 'other' | 'failed' }>
  /** Makes a new one, for this network, and keeps it wrapped (S5.1). Answers whether it did. */
  make(network: { address: string; name: string }): Promise<boolean>
  /** Deletes what is kept of it. */
  erase(): void
}

/** Why nothing listens while the switch is on (S4.4, S5.5). */
export type Why = Extract<Network, { refused: string }>['refused'] | 'port' | 'expired' | 'certificate' | 'renew'

/** What the band and `/incantation phones` show. Addresses go to this computer's own band alone; names also go to the note and the phones reply, which reach the model's provider (S10). */
export type PhoneStatus = {
  isOn: boolean
  /** The address to open on a phone, while something listens. */
  link?: string
  why?: Why
  /** When the certificate ends, and its SHA-256 for an owner who checks it in the browser. */
  endsAt?: number
  sha256?: string
  phones: { id: string; person: string; phone: string; mine: boolean; address: string; seenAt: number }[]
}

export type PhoneOptions = {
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
  /** Answers one call of the voice page, as for the page on this computer. */
  answerPage(body: unknown): Promise<object>
  /** Hears that what the band shows has changed. */
  changed?(): void
  /** Hears of one counted event: a refusal by its reason, a connection, a disconnection. Nothing else. */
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
}

export type PhoneAccess = {
  /** Turns the switch on and listens, if this network allows. */
  on(): Promise<PhoneStatus>
  /** Turns it off: the port closes, every socket with it, and no phone stays joined (S6.5). */
  off(): Promise<PhoneStatus>
  /** A new certificate for the network of now (S5.4). */
  renew(): Promise<PhoneStatus>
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
  close(): void
}

export const COOKIE = '__Host-grimoire-phone'
export const KEY_HEADER = 'x-grimoire-phone'
const SWITCH_FILE = 'phone.on'

const RECHECK_MS = 30 * 1000
const LOOK_MS = 2 * 1000
const READ_MS = 5 * 1000
const HANDSHAKE_MS = 10 * 1000
const HEADERS_MS = 10 * 1000
const CALL_MS = 30 * 1000
const TICKET_MS = 30 * 1000
const MAX_CONNECTIONS = 8
const MAX_PER_ADDRESS = 2
/** Open sockets from one address: a phone keeps one while it calls, so a socket leaves the 2 above, and counts here (S7.4). */
const MAX_SOCKETS_PER_ADDRESS = 2
/** Bytes a phone may leave unread before the next frame cuts it off: one line of the longest (32 MiB). */
const MAX_UNREAD = 32 * 1024 * 1024
const MAX_BODY = 64 * 1024
const MAX_FRAME = 64 * 1024
/** RFC 6455, 5.5: a control frame carries at most 125 bytes. */
const MAX_CONTROL = 125
const MAX_PER_SECOND = 64 * 1024
/** Wrong join codes one address may send in a minute; past it, its joins are refused before the code is checked (S6.1). */
const MAX_WRONG_CODES = 10
const WRONG_CODES_MS = 60 * 1000

/** What a phone may call (S7.6). `voice_start` is not here: a phone cannot start voice. */
const PAGE_CALLS = new Set(['voice_view', 'voice_next', 'voice_mute', 'voice_stop'])
/** The acts of `voice_mute` a phone may ask for. Each mute is one device's (S8.3): a phone mutes only itself, on its own page, so it neither mutes nor unmutes this computer's mic. */
const PHONE_ACTS = new Set(['mute-voice', 'unmute-voice'])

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

/** One frame from the server: never masked, never fragmented. */
export function frameOf(opcode: number, payload: Buffer): Buffer {
  const length = payload.length
  const head = length < 126 ? Buffer.from([0x80 | opcode, length]) : length < 65536 ? Buffer.alloc(4) : Buffer.alloc(10)
  if (length >= 126 && length < 65536) {
    head[0] = 0x80 | opcode
    head[1] = 126
    head.writeUInt16BE(length, 2)
  } else if (length >= 65536) {
    head[0] = 0x80 | opcode
    head[1] = 127
    head.writeBigUInt64BE(BigInt(length), 2)
  }
  return Buffer.concat([head, payload])
}

export function openPhoneAccess(options: PhoneOptions): PhoneAccess {
  const { folder, port, readNetwork, interfaces, certificate, page, answerPage, changed = () => {}, counted = () => {}, failed = () => {} } = options
  const now = options.now ?? Date.now
  const store: PhoneStore = openPhoneStore(folder)
  const switchFile = join(folder, SWITCH_FILE)

  let isOn = existsSync(switchFile)
  /** The join code, in memory only: a new one at each `on`, and at each start with the switch on. */
  let code: string | undefined = isOn ? (options.newCode ?? makeJoinCode)() : undefined
  let isClosed = false
  let why: Why | undefined
  let server: https.Server | undefined
  let at: { address: string; name: string } | undefined
  let hosts: string[] = []
  let cert: { endsAt: number; sha256: string } | undefined
  let seenInterfaces = interfaces()
  /** One `on`, `off` or check at a time. */
  let turn: Promise<unknown> = Promise.resolve()
  const tickets = new Map<string, { id: string; cookie: Buffer; until: number }>()
  /** Wrong join codes by the address that sent them, for the last minute (S6.1). */
  const wrongCodes = new Map<string, { count: number; since: number }>()
  const sockets = new Map<string, Set<Duplex>>()
  const connections = new Set<Socket>()

  const maxUnread = options.limits?.unread ?? MAX_UNREAD
  /** Sends one frame to every open socket of that phone. A phone that leaves a whole line unread is cut off (S7.5). */
  const toPhone = (id: string, frame: Buffer) => {
    for (const socket of sockets.get(id) ?? []) {
      if (socket.destroyed) continue
      if (socket.writableLength > maxUnread) socket.destroy()
      else socket.write(frame)
    }
  }
  const textTo = (id: string, value: object) => toPhone(id, frameOf(0x1, Buffer.from(JSON.stringify(value), 'utf8')))
  // The mic of one phone at a time (S6.7, S8): its samples go to the listener, and the listener's lines come back to it.
  const madeSound: PhoneSound | undefined = options.home === undefined ? undefined : openPhoneSound({
    home: options.home,
    down(id, what: Down) {
      if ('wav' in what) {
        const line = Buffer.alloc(4)
        line.writeUInt32BE(what.line)
        toPhone(id, frameOf(0x2, Buffer.concat([line, what.wav])))
      } else textTo(id, { stop: what.stop })
    },
    ended: id => textTo(id, { ended: true }),
    // The listener's word on the holder (S8.3): the person's mute holds over it, or it was let go after the quiet time.
    muted: (id, isMuted) => textTo(id, { mutedAtPc: isMuted }),
    dropped: id => textTo(id, { dropped: true }),
  })
  const sound = madeSound && options.wrapSound ? options.wrapSound(madeSound) : madeSound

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

  function stop(): void {
    if (!server) return
    const holder = sound?.holder()
    if (holder !== undefined) sound?.leave(holder)
    server.close()
    server.closeAllConnections()
    for (const socket of connections) socket.destroy()
    connections.clear()
    for (const set of sockets.values()) for (const socket of set) socket.destroy()
    sockets.clear()
    tickets.clear()
    server = undefined
    at = undefined
    hosts = []
  }

  /** Listens when the switch is on and this network allows, and says why not when it doesn't. */
  async function check(): Promise<void> {
    if (!isOn || isClosed) {
      stop()
      why = undefined
      return
    }
    const network = await networkNow()
    if ('refused' in network) {
      stop()
      why = network.refused
      return
    }
    if (server && at?.address === network.address && at.name === network.name && cert && cert.endsAt > now()) return
    stop()
    let loaded = await certificate.load(network)
    if ('refused' in loaded && loaded.refused === 'none' && (await certificate.make(network))) loaded = await certificate.load(network)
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
      server = await listen(network.address, loaded.tls)
    } catch (problem) {
      why = (problem as { code?: string }).code === 'EADDRINUSE' ? 'port' : 'unread'
      return
    }
    if (isClosed || !isOn) return stop()
    at = network
    hosts = [`${network.address}:${port}`, `${network.name}.local:${port}`]
    why = undefined
  }

  const recheck = () => inTurn(check).then(changed, problem => failed('phone check', problem))

  const rechecks = setInterval(recheck, options.recheckMs ?? RECHECK_MS)
  const looks = setInterval(() => {
    const seen = interfaces()
    if (seen === seenInterfaces) return
    seenInterfaces = seen
    void recheck()
  }, options.lookMs ?? LOOK_MS)
  rechecks.unref()
  looks.unref()
  if (isOn) void recheck()

  async function listen(address: string, tls: Tls): Promise<https.Server> {
    const { handshakeMs = HANDSHAKE_MS, headersMs = HEADERS_MS, perAddress: maxPerAddress = MAX_PER_ADDRESS, socketsPerAddress: maxSockets = MAX_SOCKETS_PER_ADDRESS } = options.limits ?? {}
    const made = https.createServer({ ...tls, handshakeTimeout: handshakeMs, requestTimeout: CALL_MS, headersTimeout: headersMs, requireHostHeader: true, connectionsCheckingInterval: 500 })
    made.maxConnections = MAX_CONNECTIONS
    const perAddress = new Map<string, number>()
    const release = (from: string) => {
      const left = (perAddress.get(from) ?? 1) - 1
      if (left > 0) perAddress.set(from, left)
      else perAddress.delete(from)
    }
    /** Connections, by address and port, that became a phone's one socket: they count toward the 8 and the address's sockets, not its 2. */
    const asSocket = new Set<string>()
    const socketsAt = new Map<string, number>()
    made.on('connection', (socket: Socket) => {
      const from = socket.remoteAddress ?? ''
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
    made.on('upgrade', (request, socket) => {
      socket.on('error', () => {})
      try {
        // A phone keeps its socket open while it calls, as the page polls: the socket leaves the address's count (S7.4).
        const from = (socket as Socket).remoteAddress ?? ''
        if ((socketsAt.get(from) ?? 0) >= maxSockets) {
          counted('refused: connections')
          return void socket.destroy()
        }
        if (upgrade(request, socket)) {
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

    if (request.url === '/join') return joinPhone(value as { person?: unknown; phone?: unknown; code?: unknown }, request, response)
    const phone = phoneOf(request)
    if (!phone) return refuse(response, 401, 'key')
    if (request.url === '/ticket') {
      // One live ticket per phone, and none past its time, so asking again and again holds no memory.
      for (const [old, held] of tickets) if (held.id === phone.id || held.until < now()) tickets.delete(old)
      const ticket = randomBytes(32).toString('base64url')
      tickets.set(ticket, { id: phone.id, cookie: sha(cookieOf(request, COOKIE) ?? ''), until: now() + TICKET_MS })
      return replyJson(response, { ticket })
    }
    return replyJson(response, await call(phone, value as { tool?: unknown; inputs?: unknown }))
  }

  async function joinPhone({ person, phone, code: typed }: { person?: unknown; phone?: unknown; code?: unknown }, request: IncomingMessage, response: ServerResponse): Promise<void> {
    const from = request.socket.remoteAddress ?? ''
    const at = now()
    for (const [address, tried] of wrongCodes) if (tried.since + WRONG_CODES_MS <= at) wrongCodes.delete(address)
    const tried = wrongCodes.get(from)
    if (tried && tried.count >= (options.limits?.wrongCodes ?? MAX_WRONG_CODES)) {
      counted('refused: tries')
      return replyJson(response, { refused: PHONE_SAYS.tries })
    }
    const given = codeOf(typed)
    if (code === undefined || given === undefined || !same(sha(given), sha(code))) {
      if (tried) tried.count += 1
      else wrongCodes.set(from, { count: 1, since: at })
      counted('refused: code')
      return replyJson(response, { refused: PHONE_SAYS.code })
    }
    const personName = nameOf(person ?? '')
    const phoneName = nameOf(phone ?? '')
    if (personName === null || phoneName === null) return replyJson(response, { refused: PHONE_SAYS.name })
    if (store.isOwners(personName)) return replyJson(response, { refused: PHONE_SAYS.ownerName })
    const joined = store.join(personName, phoneName, from, at)
    if (!joined) return replyJson(response, { refused: PHONE_SAYS.full })
    changed()
    const { phone: record, key } = joined
    return replyJson(
      response,
      { key: key.header, person: record.person, phone: record.phone, isGuest: record.isGuest },
      { 'Set-Cookie': `${COOKIE}=${key.cookie}; Secure; HttpOnly; SameSite=Strict; Path=/` },
    )
  }

  async function call(phone: Phone, { tool, inputs }: { tool?: unknown; inputs?: unknown }): Promise<object> {
    if (tool === 'phone_take') return take(phone, (inputs as { person?: unknown } | null)?.person)
    if (tool === 'phone_leave') {
      sound?.leave(phone.id)
      return { data: {} }
    }
    if (typeof tool !== 'string' || !PAGE_CALLS.has(tool)) {
      counted('refused: call')
      return { refused: PHONE_SAYS.call }
    }
    if (tool === 'voice_mute' && !PHONE_ACTS.has((inputs as { act?: unknown } | null)?.act as string)) return { refused: PHONE_SAYS.unmute }
    try {
      const answer = await answerPage({ tool, inputs })
      return tool === 'voice_view' ? withMic(answer, phone) : answer
    } catch (problem) {
      failed('phone call', problem)
      return { refused: PHONE_SAYS.failed }
    }
  }

  /** **Use this phone** (S6.7, S8.3): this phone's mic is the one heard, and the phone that held it before lets go. A guest may give a name first (S6.1). */
  async function take(phone: Phone, person: unknown): Promise<object> {
    if (!(sockets.get(phone.id)?.size)) return { refused: PHONE_SAYS.noSocket }
    let named = phone
    // Only a guest names itself here (S6.1, Who's speaking?); a named phone keeps the name it joined with.
    if (phone.isGuest && person !== undefined && person !== '') {
      const name = nameOf(person)
      // The owner's display name is refused in its own words, as at Join (S6.8.4); a phone marked This is me is left out.
      if (name !== null && name !== '' && !phone.mine && store.isOwners(name)) return { refused: PHONE_SAYS.ownerName }
      const renamed = name === null || name === '' ? undefined : store.rename(phone.id, name)
      if (!renamed) return { refused: PHONE_SAYS.name }
      named = renamed
      changed()
    }
    const before = sound?.holder()
    if (!sound || !(await sound.take(phone.id, tagOf(named)))) return { refused: PHONE_SAYS.voiceOff }
    // A mark changed while the pipe was being joined: the listener hears the tag as it is now.
    const now = store.list().find(p => p.id === phone.id)
    if (now && tagOf(now) !== tagOf(named)) sound.retag(phone.id, tagOf(now))
    if (before !== undefined && before !== phone.id) textTo(before, { taken: true })
    return { data: { person: named.person, isGuest: named.isGuest } }
  }

  /**
   * A phone's view of the page, with who holds the mic (S6.7): this phone (with `isMutedAtPc` while the person's
   * mute at the PC holds over it, S8.3), another phone by its names, or none. A phone marked **This is me** goes by the owner's display name and `(host)`, when one is set, as in the band's and the
   * popup's lists (`shownPhones`, S6.8.3).
   */
  function withMic(answer: object, phone: Phone): object {
    const data = (answer as { data?: unknown }).data
    if (sound === undefined || typeof data !== 'object' || data === null) return answer
    const holder = sound?.holder()
    const held = holder === undefined ? undefined : store.list().find(p => p.id === holder)
    const owner = store.owner()
    const person = held?.mine && owner ? `${owner} (host)` : held?.person
    const isMine = holder === phone.id
    const mic = { isMine, ...(isMine && sound.isMutedAtPc() ? { isMutedAtPc: true } : {}), ...(held && !isMine ? { who: `${person} on "${held.phone}"` } : {}) }
    return { ...answer, data: { ...data, phoneMic: mic } }
  }

  // --- the WebSocket (S6.3, S7.5) ---

  /** Answers whether the socket was taken. */
  function upgrade(request: IncomingMessage, socket: Duplex): boolean {
    const { host, origin, upgrade: asked, 'sec-websocket-key': key, 'sec-websocket-version': version, 'sec-websocket-protocol': protocol } = request.headers
    const no = (status: number, reason: string) => {
      counted(`refused: ${reason}`)
      socket.end(`HTTP/1.1 ${status} No\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`)
      return false
    }
    if (host === undefined || !hosts.includes(host)) return no(403, 'host')
    if (request.url !== '/socket' || request.method !== 'GET' || asked?.toLowerCase() !== 'websocket') return no(404, 'path')
    // Android Chrome sends no Sec-Fetch-Site on an upgrade (P1), so the exact Origin, the cookie and the ticket hold it.
    if (origin !== `https://${host}`) return no(403, 'origin')
    if (version !== '13' || typeof key !== 'string' || Buffer.from(key, 'base64').length !== 16) return no(400, 'upgrade')
    const ticket = typeof protocol === 'string' && !protocol.includes(',') ? protocol.trim() : ''
    const held = tickets.get(ticket)
    tickets.delete(ticket)
    const cookie = cookieOf(request, COOKIE)
    if (!held || held.until < now() || cookie === undefined || !same(held.cookie, sha(cookie))) return no(401, 'ticket')
    if (!store.list().some(phone => phone.id === held.id)) return no(401, 'key')
    const accept = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC11B85`).digest('base64')
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\nSec-WebSocket-Protocol: ${ticket}\r\n\r\n`)
    // One socket a phone: a new one, as after a page reload, takes the place of the one before.
    const own = sockets.get(held.id) ?? new Set()
    for (const old of own) old.destroy()
    own.clear()
    own.add(socket)
    sockets.set(held.id, own)
    socket.on('close', () => {
      own.delete(socket)
      // A phone whose last socket closed lets go of the mic, and the listener mutes (S8.3).
      if (own.size === 0) sound?.leave(held.id)
    })
    readFrames(socket, held.id)
    return true
  }

  /** Masked, unfragmented frames of at most 64 KiB, control frames of at most 125 bytes, at most 64 KiB a
   *  second of any kind, and no more unsent answers than one frame. Anything else closes the socket. */
  function readFrames(socket: Duplex, id: string): void {
    let held = Buffer.alloc(0)
    let second = 0
    let sent = 0
    const cut = (code: number, reason: string) => {
      counted(`refused: ${reason}`)
      const why = Buffer.alloc(2)
      why.writeUInt16BE(code)
      socket.end(frameOf(0x8, why))
      socket.destroy()
    }
    socket.on('data', (chunk: Buffer) => {
      held = Buffer.concat([held, chunk])
      while (held.length >= 2) {
        const fin = (held[0] & 0x80) !== 0
        const opcode = held[0] & 0x0f
        if ((held[0] & 0x70) !== 0) return cut(1002, 'frame')
        if ((held[1] & 0x80) === 0) return cut(1002, 'unmasked')
        if (!fin || opcode === 0) return cut(1002, 'fragment')
        let length = held[1] & 0x7f
        let at = 2
        if (length === 126) {
          if (held.length < 4) return
          length = held.readUInt16BE(2)
          at = 4
        } else if (length === 127) {
          if (held.length < 10) return
          const long = held.readBigUInt64BE(2)
          length = long > BigInt(MAX_FRAME) ? MAX_FRAME + 1 : Number(long)
          at = 10
        }
        // Read from its header, and refused before it is read.
        if (length > MAX_FRAME) return cut(1009, 'frame size')
        if (opcode >= 0x8 && length > MAX_CONTROL) return cut(1002, 'control size')
        if (held.length < at + 4 + length) return
        const mask = held.subarray(at, at + 4)
        const payload = Buffer.from(held.subarray(at + 4, at + 4 + length))
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4]
        held = held.subarray(at + 4 + length)
        const second_ = Math.floor(now() / 1000)
        if (second_ !== second) {
          second = second_
          sent = 0
        }
        sent += Math.max(payload.length, 1)
        if (sent > MAX_PER_SECOND) return cut(1008, 'rate')
        if (opcode === 0x8) {
          socket.end(frameOf(0x8, Buffer.alloc(0)))
          return
        }
        if (opcode === 0x9) {
          // A phone that sends pings and reads no pongs is cut before its answers pile up.
          if (socket.writableLength > MAX_FRAME) return cut(1008, 'unread')
          socket.write(frameOf(0xa, payload))
          continue
        }
        if (opcode === 0xa) continue
        if (opcode !== 0x1 && opcode !== 0x2) return cut(1003, 'frame')
        // Binary: the phone's samples, which go on only from the phone that holds the mic (S8.1).
        if (opcode === 0x2) {
          sound?.samples(id, payload)
          continue
        }
        // Text: how a line ended on the phone, `{"played": <line>}` or `{"failed": <line>}`. Anything else is dropped.
        const said = parsed(payload.toString('utf8')) as { played?: unknown; failed?: unknown } | undefined
        const line = said?.played ?? said?.failed
        if (Number.isInteger(line) && (line as number) >= 0 && (line as number) <= 0xffffffff) sound?.played(id, line as number, said?.played !== undefined)
      }
    })
  }

  // --- the switch and the owner's controls ---

  function status(): PhoneStatus {
    const phones = store.list().map(({ id, person, phone, mine, address, seenAt }) => ({ id, person, phone, mine, address, seenAt }))
    return {
      isOn,
      ...(server && at ? { link: `https://${at.address}:${port}/` } : {}),
      ...(isOn && why ? { why } : {}),
      ...(cert ? { endsAt: cert.endsAt, sha256: cert.sha256 } : {}),
      phones,
    }
  }

  function setSwitch(wanted: boolean): void {
    isOn = wanted
    if (wanted) {
      mkdirSync(folder, { recursive: true })
      writeFileSync(switchFile, '')
      code = (options.newCode ?? makeJoinCode)()
    } else {
      rmSync(switchFile, { force: true })
      code = undefined
    }
  }

  function dropPhone(id: string): void {
    sound?.leave(id)
    for (const socket of sockets.get(id) ?? []) socket.destroy()
    sockets.delete(id)
    for (const [ticket, held] of tickets) if (held.id === id) tickets.delete(ticket)
  }

  return {
    on: () =>
      inTurn(async () => {
        setSwitch(true)
        await check()
        changed()
        return status()
      }),
    off: () =>
      inTurn(async () => {
        setSwitch(false)
        stop()
        why = undefined
        store.clear()
        changed()
        return status()
      }),
    renew: () =>
      inTurn(async () => {
        const network = await networkNow()
        if (!('refused' in network)) await certificate.make(network)
        stop()
        cert = undefined
        await check()
        changed()
        return status()
      }),
    erase: () =>
      inTurn(async () => {
        setSwitch(false)
        stop()
        why = undefined
        cert = undefined
        store.erase()
        certificate.erase()
        changed()
        return status()
      }),
    status,
    ownerName: () => store.owner(),
    setOwnerName(typed) {
      // An empty name clears it; one with no letter or digit, such as `---`, is no name people can read.
      const name = nameOf(typed)
      if (name === null || (name !== '' && foldName(name) === '')) return { refused: OWNER_NAME_SAYS.name }
      const set = store.setOwner(name)
      if (set !== 'set') return { refused: OWNER_NAME_SAYS[set] }
      changed()
      return undefined
    },
    joinCode: () => (isOn && server ? code : undefined),
    disconnect(id) {
      const was = store.disconnect(id)
      dropPhone(id)
      if (was) changed()
      return was
    },
    mark(id, mine) {
      const before = store.list().find(p => p.id === id)
      const was = store.mark(id, mine)
      if (!was) return was
      // The phone that holds the mic speaks under its new tag from its next word (S9.1). A new tag, never a take.
      const after = store.list().find(p => p.id === id)
      if (before && after && tagOf(before) !== tagOf(after)) sound?.retag(id, tagOf(after))
      changed()
      return was
    },
    tagOf(id) {
      const phone = store.list().find(p => p.id === id)
      return phone && tagOf(phone)
    },
    listening: () => (server && at ? { address: at.address, port } : undefined),
    close() {
      isClosed = true
      clearInterval(rechecks)
      clearInterval(looks)
      stop()
      sound?.close()
    },
  }
}
