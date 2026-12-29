// A web server on this computer for one page at a time, or for as many as its caller asks (`mostPages`),
// each signed in by a one-time link of its own (ADR 0021). It knows nothing of what a page is for: its
// caller brings the page and the answers. It writes no file and no log.
//
// A door is a link and the page it signs in, with their own port, code, token and connections. What is
// held open on one port keeps no new door out on another: a new link is never refused for the number there are, and
// a page ends only doors made before its own (docs/security/brigade.md, "The Brigade panel in a browser").
//
// A caller with a kept port may also give `keys`, the sign-ins that a browser keeps (ADR 0101). While one is
// kept, the server on that port stays with no door on it, a link is a second way in to it, and a key signs a page in.
// With one page at a time a sign-in there ends every other page.
//
// With `mostPages` (ADR 0103) the pages in the default browser share the server on the kept port, side by side. A page
// is a link's, which belongs to the chat that opened it, until a key signs it in or it makes one: then it is the key's.

import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import http from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import type { Duplex } from 'node:stream'
import { finished } from 'node:stream/promises'
import type { Opener } from './opener.ts'
import { isUpgradeKey, refuseUpgrade } from './sound-socket.ts'
import { SOUND_REFUSALS, refusalText } from './words.ts'

/** Whether the browser was started. `unsupported` is a system the server does not open a browser on (`platforms`), or with no opener. */
export type Opened = 'opened' | 'failed' | 'unsupported'

/** The sign-ins that a browser keeps, each by an id of its own that opens nothing (../voice/page-keys.ts). */
export type KeptSignIns = {
  /** Whether one is kept that still counts. */
  any(): boolean
  has(id: string): boolean
  /** Makes one for the page on `port`. It may end another, to make room. */
  make(port: number): { key: string; id: string }
  /** The id of this key, or undefined when it opens nothing. */
  find(key: string): string | undefined
  /** It was used, by a sign-in or by a call of the page it signed in. */
  used(id: string, isSignIn?: boolean): void
  /** Ends one. Answers whether that is saved: if not, it may count again after a restart. */
  end(id: string): boolean
  /** The same for all. */
  clear(): boolean
  /** Saves again what could not be saved before. Answers whether all is saved now. */
  settle(): boolean
}

export type WebPage = { html: string; policy: string; worklet?: string; files?: ReadonlyMap<string, { body: string | Buffer; type: string }> }

export type WebOptions = {
  /** What everyone gets who asks for the page: no secret may be in it. `policy` is its `Content-Security-Policy`; `worklet`, a mic's worklet served at /worklet.js; `files`, its manifest, its icons and its service worker (`WORKER`), by path. */
  page: WebPage
  /** The page on the kept port, where it is another than on a free one. */
  keptPage?: WebPage
  /** The systems this server opens a browser on (incantation C28). Windows alone when not given. */
  platforms?: readonly string[]
  /** The port kept for this page, so a browser's grant for its origin holds (incantation C28). With none, or `undefined`, any free one. */
  keptPort?(): number | undefined
  /** The sign-ins kept for the page on the kept port. With none, no key signs in and no port stays open without a page or a link. */
  keys?: KeptSignIns
  /** The ports kept for pages, on which no page listens that takes any free one. */
  apartFrom?(): readonly number[]
  /** Hears that a page has signed in, by its link or by a kept key, before its first call. */
  signedIn?(page: object, isByKey: boolean): void
  /** How many links' pages and waiting links there may be at once. One when not given. */
  mostPages?: number
  /** Takes a WebSocket at /sound of the page signed in now, once the server's own checks held (incantation C28). Answers whether it was taken; a refusal it writes itself. With none, no upgrade is taken. */
  upgrade?(request: IncomingMessage, socket: Duplex, caller: object, head?: Buffer): boolean
  /** Hears of one counted event: a refused upgrade, by its reason. Nothing else. */
  counted?(what: string): void
  /** Answers one call of a page. `body` is what it sent, unchecked, and undefined when that was no JSON. `caller` is the same object for all calls of one page, and another for the next. */
  answer(body: unknown, caller: object): Promise<object>
  /** What opens the browser. */
  opener: Opener
  /** Hears that a call has been answered. */
  answered?(): void
  /** Hears that no page is signed in and no link waits any more. */
  ended?(): void
  /** Hears of a problem, and what failed in fixed words. Its `spawnargs` can hold the link, and its message never does. */
  failed?(what: string, problem: unknown): void
}

export type Web = {
  /** Whether this system has a way to open a browser on a link. */
  canOpen(): boolean
  /**
   * Opens the browser on a new link, whose page starts on `lead`, the chat that asks. It ends the pages and links of that
   * chat, and one more where there are more than `mostPages`; with one page at a time, on a kept port that stands for a key, the page goes on until the link signs in. With `take`, the
   * link goes to it in place of the browser, for Claude Desktop's Browser pane, and no opener is needed (docs/security/brigade.md, "The Brigade panel in a browser").
   */
  open(lead: string, take?: (link: string) => void): Promise<Opened>
  /**
   * Opens the browser on a new link beside `page`, for the same chat, and starts on `lead`. `page` stays, and the other pages
   * and links of that chat end, so a second one takes the place of the first. While one is being opened, another call for the
   * same page gets its answer. Opens nothing when the page has ended by the time the link would be made. For more than one of `mostPages`.
   */
  popOut(page: object, lead: string): Promise<Opened>
  /** A chat has another id now: its pages and links go with it, so its next `open` still ends them. */
  moved(from: string, to: string): void
  /** Whether a page is signed in or a link waits, or a new one is being opened. With `mostPages`, a page whose window closed counts for 30 seconds more. */
  isOpen(): boolean
  /** Whether the link of this page, the `caller` of its calls, was handed to `take`, so the page stands in the Browser pane (docs/security/brigade.md, "The Brigade panel in a browser"). */
  isInPane(page: object): boolean
  /** Whether a kept key signed this page in or it made one, and its window is not closed: Brigade's installed app, or the page it was installed from (ADR 0103). */
  isByKey(page: object): boolean
  /** Whether the page open now listens on a port other than the one kept for it, as when that one was busy (incantation C28). */
  isOffKeptPort(): boolean
  /** Keeps the sign-in of this page: answers the key for its browser, or undefined for a page that is not on the kept port. */
  keep(page: object): string | undefined
  /** Ends every kept sign-in and every page, but for those on a free port where there are `mostPages`. Answers whether that is saved. */
  endKept(): boolean
  /** Listens on the kept port when a sign-in is kept and nothing of this server does, and stops when none is. It is looked at again every 30 seconds too. */
  stand(): Promise<void>
  /** Whether a sign-in is kept and another program holds its port. */
  isKeptPortBusy(): boolean
  /** How many calls are not answered yet, of all pages. */
  answering(): number
  /** Ends every page and link for good. */
  close(): void
}

const HOST = '127.0.0.1'
const LINK_MS = 60 * 1000
const ARRIVE_MS = 10 * 1000
const MAX_CONNECTIONS = 32
const MAX_BODY = 64 * 1024

const METHODS = new Map([['/', 'GET'], ['/worklet.js', 'GET'], ['/sign-in', 'POST'], ['/call', 'POST'], ['/sign-out', 'POST']])
/** The path of a page's service worker, when its `files` have one: the one worker that its policy lets it have. */
export const WORKER = '/worker.js'
/** With kept keys: the page's window has closed or loads again, so a key may take its place at once. Its next call says that it is back. */
const LEAVE = '/leave'
/** How often a kept port that another program holds is tried again. */
const STAND_MS = 30 * 1000
/** A page signed in with no call open for this long has gone, for a key that signs in. */
const GONE_MS = 10 * 1000
/** With `mostPages`: how long a page still counts as open once its window has closed. One that loads again is back well before. */
const LEFT_MS = 30 * 1000
/** With `mostPages`: a browser opens 6 connections to one address at most, and a page in sight holds one. With the page of a key that is 5, so a press has one left. */
const MOST_ON_KEPT = 4
/** How long a new page waits for the old one's port to close before it binds the kept port (incantation C28). */
const CLOSE_MS = 2 * 1000

const HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  // Else a browser may look up the site of a link before anyone presses it.
  'X-DNS-Prefetch-Control': 'off',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  // A connection that is kept could close just as the page uses it again.
  Connection: 'close',
}

const newSecret = () => randomBytes(32).toString('base64url')

/** Sends one answer, and settles when it is sent or its connection has gone. */
async function reply(response: ServerResponse, status: number, body: string | Buffer = '', headers: { [name: string]: string } = {}): Promise<void> {
  response.writeHead(status, { ...HEADERS, ...headers }).end(body)
  await finished(response).catch(() => {})
}

const replyJson = (response: ServerResponse, value: object) => reply(response, 200, JSON.stringify(value), { 'Content-Type': 'application/json' })

/** The whole body, or undefined when it is too long. One that is too long is read to its end too, or the browser may not get the answer. */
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

export function openWeb({ page, keptPage = page, answer, opener, answered, ended, failed, platforms = ['win32'], keptPort, keys, apartFrom, signedIn, mostPages = 1, upgrade, counted = () => {} }: WebOptions): Web {
  /** Which chat opened it. The id changes when the chat's does. */
  type Owner = { chat: string }
  /** One server on one port, with its doors: one, but for the kept port. */
  type Listener = { server: http.Server; port: number; own: string; isOffKept: boolean; isClosed: boolean }
  /**
   * One link and the page it signs in, or a page that a key signed in. `usedAt` counts its sign-in and its calls, and is 0
   * while the link waits. `sockets` are the page's sound sockets, which end with it (incantation C28): http's own close
   * does not reach an upgraded one. `calls` are the connections of its calls that have no answer yet, and `heardAt` is when it last asked.
   * `hasLeft` is while its window is closed or loads again: a page that loads again goes on with its token.
   */
  type Door = { caller: object; owner: Owner; lead: string; at: Listener; isInPane: boolean; usedAt: number; heardAt: number; hasLeft: boolean; code?: string; token?: string; key?: string; sockets: Set<Duplex>; calls: Set<Socket>; timer: NodeJS.Timeout; end(last?: Promise<void>): void }
  /** In the order they were made. No address is kept, for the code is in it. */
  const doors = new Set<Door>()
  /** The owners of the doors not made yet. */
  const opens = new Set<Owner>()
  /** The server on the kept port, while there is one. */
  let keptAt: Listener | undefined
  let isKeptBusy = false
  const hasMany = mostPages > 1
  /** By port, what settles when the server on it has closed. A new page on the kept port waits for the one there. */
  const closings = new Map<number, Promise<unknown>>()
  let isClosed = false
  let hadDoor = false
  let uses = 0
  let answering = 0

  const doorOf = (page: object) => [...doors].find(({ caller }) => caller === page)
  const doorsAt = (at: Listener) => [...doors].filter(door => door.at === at)
  const isSignedIn = (door: Door) => door.token !== undefined
  /** Its window has closed, or its browser may have crashed: no call of it is open and none came for a while, where a page that is there always has one open. */
  const isGone = (door: Door) => door.hasLeft || (door.calls.size === 0 && Date.now() - door.heardAt >= GONE_MS)
  /** A page of a link, or a link that waits: the page of a key belongs to that key and to no chat. */
  const isLinks = (door: Door) => door.key === undefined
  const isOut = (door: Door) => door.hasLeft && Date.now() - door.heardAt >= LEFT_MS
  const stays = (at: Listener) => at === keptAt && !isClosed && keys?.any() === true

  /** Says once that no page and no link is left. While an open runs, the seats wait for what comes of it (docs/security/brigade.md, "The Brigade panel in a browser"). */
  function hearEnd(): void {
    if (!hadDoor || doors.size > 0 || opens.size > 0) return
    hadDoor = false
    ended?.()
  }

  /** Closes a server that no door is on, but for the one that stands for a kept key. Its connections end at once too, or after a last answer. */
  function closeUnused(at: Listener, last?: Promise<void>): void {
    if (at.isClosed || stays(at) || doorsAt(at).length > 0) return
    at.isClosed = true
    if (at === keptAt) keptAt = undefined
    at.server.close()
    if (last) void last.then(() => at.server.closeAllConnections())
    else at.server.closeAllConnections()
  }

  /** Ends the pages whose key has ended, and the server that stood for the last one. */
  function endLapsed(): void {
    // Where there is one page at a time, one whose window has closed waited for a key to take its place, and with none left nothing would.
    for (const door of [...doors]) if (door.key === undefined ? !hasMany && door.hasLeft && !keys?.any() : !keys?.has(door.key)) door.end()
    if (keptAt) closeUnused(keptAt)
  }

  /** A link that waits, until it has a token in place of its code. */
  function addDoor(at: Listener, owner: Owner, lead: string, isInPane: boolean): Door {
    const code = newSecret()
    // A link that nobody used ends. A page lasts until it signs out, another takes its place or ends it, or the service ends.
    const timer = setTimeout(end, LINK_MS)
    const door: Door = { caller: {}, owner, lead, at, isInPane, usedAt: 0, heardAt: 0, hasLeft: false, code, sockets: new Set(), calls: new Set(), timer, end: last => end(last) }
    doors.add(door)
    hadDoor = true

    /** Takes nothing more at once. */
    function end(last?: Promise<void>): void {
      clearTimeout(timer)
      if (!doors.delete(door)) return
      for (const socket of door.sockets) socket.destroy()
      door.sockets.clear()
      // A server that goes on keeps its other connections, so this page's own are ended by name.
      if (stays(at) || doorsAt(at).length > 0) for (const call of door.calls) call.destroy()
      else closeUnused(at, last)
      hearEnd()
    }
    return door
  }

  /** From here on it is a page's. */
  function signInTo(door: Door, isByKey: boolean): string {
    clearTimeout(door.timer)
    door.code = undefined
    door.token = newSecret()
    door.usedAt = ++uses
    door.heardAt = Date.now()
    // A key has one page at a time. With one page in all, a key may have signed one in since the link was made.
    for (const other of [...doors]) if (other !== door && isSignedIn(other) && (hasMany ? !isLinks(door) && other.key === door.key : keys)) other.end()
    signedIn?.(door.caller, isByKey)
    return door.token
  }

  /** A browser drops its key on a 401. While an end is not saved, that key counts again after a restart, so it hears a 500 and asks again. */
  function replyUnknown(response: ServerResponse): Promise<void> {
    return reply(response, (keys?.settle() ?? true) ? 401 : 500)
  }

  function answerSignIn(at: Listener, body: string, response: ServerResponse): Promise<void> {
    const { code, key, take } = (parsed(body) ?? {}) as { code?: unknown; key?: unknown; take?: unknown }
    if (keys && typeof key === 'string') {
      const id = keys.find(key)
      if (id === undefined) return replyUnknown(response)
      keys.used(id, true)
      // A website can make the browser open this page, so a key alone ends no other one that is still there (ADR 0101).
      // With several pages, only one of the same key keeps it waiting. Such a page asks nothing while it is hidden, so silence says nothing of it.
      const isThere = (door: Door) => isSignedIn(door) && (hasMany ? door.key === id && !door.hasLeft : !isGone(door))
      if (take !== true && [...doors].some(isThere)) return replyJson(response, { elsewhere: true })
      const door = addDoor(at, { chat: '' }, '', false)
      door.key = id
      return replyJson(response, { token: signInTo(door, true), lead: '' })
    }
    // The link works once.
    const door = typeof code === 'string' ? doorsAt(at).find(one => one.code === code) : undefined
    if (!door) return reply(response, 401)
    return replyJson(response, { token: signInTo(door, false), lead: door.lead })
  }

  /**
   * Signs a page out for good: its own key goes, and the one that its browser keeps. The key is proof enough for its own end,
   * so a page whose token has ended can still sign out. A 500 says that the end is not saved.
   */
  async function signOut(door: Door | undefined, body: string, response: ServerResponse): Promise<void> {
    const { key } = (parsed(body) ?? {}) as { key?: unknown }
    const kept = typeof key === 'string' ? keys?.find(key) : undefined
    if (!door && kept === undefined) return replyUnknown(response)
    let isSaved = true
    for (const id of new Set([door?.key, kept])) if (id !== undefined && keys?.end(id) === false) isSaved = false
    const answer = reply(response, isSaved ? 204 : 500)
    door?.end(answer)
    // The answer goes first, as the port may close with the last key.
    if (!door) await answer
    endLapsed()
    return answer
  }

  function listenerOf(server: http.Server, { isOffKept = false, serves = page }: { isOffKept?: boolean; serves?: WebPage } = {}): Listener {
    const { port } = server.address() as AddressInfo
    const own = `${HOST}:${port}`
    const at: Listener = { server, port, own, isOffKept, isClosed: false }
    const closing = new Promise(done => server.once('close', done)).then(() => {
      if (closings.get(port) === closing) closings.delete(port)
    })
    closings.set(port, closing)

    async function receive(request: IncomingMessage, response: ServerResponse): Promise<void> {
      const { host, origin, authorization, 'sec-fetch-site': site = 'same-origin', 'content-type': type } = request.headers
      // A website can point a name of its own at this computer.
      if (host !== own) return reply(response, 403)
      const file = serves.files?.get(request.url ?? '')
      const method = (file && 'GET') ?? METHODS.get(request.url ?? '') ?? (keys && request.url === LEAVE ? 'POST' : undefined)
      if (!method) return reply(response, 404)
      if (request.method !== method) return reply(response, 405, '', { Allow: method })
      if (file) return reply(response, 200, file.body, { 'Content-Type': file.type })
      if (request.url === '/worklet.js') {
        if (serves.worklet === undefined) return reply(response, 404)
        return reply(response, 200, serves.worklet, { 'Content-Type': 'text/javascript; charset=utf-8' })
      }
      if (method === 'GET') {
        // Two scripts go by path, each at this page's own address: the mic's worklet (incantation C28) and the page's service worker (C174).
        const policy = serves.worklet === undefined ? serves.policy : serves.policy.replace('script-src ', `script-src http://${own}/worklet.js `)
        const worker = serves.files?.has(WORKER) ? `; worker-src http://${own}${WORKER}` : ''
        return reply(response, 200, serves.html, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': policy + worker })
      }
      if (origin !== `http://${own}` || site !== 'same-origin') return reply(response, 403)
      if (type !== 'application/json') return reply(response, 415)
      const body = await bodyOf(request)
      if (body === undefined) return reply(response, 413)

      if (at.isClosed) return reply(response, 401)
      if (request.url === '/sign-in') return answerSignIn(at, body, response)
      const door = doorsAt(at).find(one => isSignedIn(one) && authorization === `Bearer ${one.token}`)
      if (request.url === '/sign-out') return signOut(door, body, response)
      if (!door) return reply(response, 401)
      door.usedAt = ++uses
      door.heardAt = Date.now()
      if (door.key !== undefined) keys?.used(door.key)
      door.hasLeft = request.url === LEAVE
      if (door.hasLeft) return reply(response, 204)
      door.calls.add(request.socket)
      request.socket.once('close', () => {
        door.calls.delete(request.socket)
        door.heardAt = Date.now()
      })
      return answerCall(body, door.caller, response)
    }

    /** The checks of the server's own on a socket (incantation C28): exact Host and Origin, the path, a page signed in now. The ticket is the caller's. */
    function takeSocket(request: IncomingMessage, socket: Duplex, head: Buffer): void {
      const { host, origin, upgrade: asked, 'sec-websocket-key': key, 'sec-websocket-version': version } = request.headers
      const no = (status: number, reason: keyof typeof SOUND_REFUSALS) => {
        counted(`refused: ${reason}`)
        return refuseUpgrade(socket, status, refusalText({ refused: SOUND_REFUSALS[reason] }))
      }
      // The Brigade panel's server answers no upgrade (incantation C28).
      if (!upgrade) return void no(404, 'path')
      if (host !== own) return void no(403, 'host')
      if (request.url !== '/sound' || request.method !== 'GET' || asked?.toLowerCase() !== 'websocket') return void no(404, 'path')
      if (origin !== `http://${own}`) return void no(403, 'origin')
      const door = doorsAt(at).find(isSignedIn)
      if (!door) return void no(401, 'ticket')
      if (!isUpgradeKey(key, version)) return void no(400, 'upgrade')
      if (!upgrade(request, socket, door.caller, head)) return
      door.sockets.add(socket)
      socket.once('close', () => door.sockets.delete(socket))
    }

    // Node would answer one with an unknown `Expect` by itself, so it would not count as a request.
    server.on('checkExpectation', request => request.socket.destroy())
    const asked = new WeakSet<Socket>()
    server.on('request', (request, response) => {
      // Each answer closes its connection, so no page sends a second request on one. Its answer would wait behind the first, for as long as a program does not take that.
      if (asked.has(request.socket)) return void request.socket.destroy()
      asked.add(request.socket)
      void receive(request, response).catch(() => response.destroy())
    })
    server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
      socket.on('error', () => {})
      try {
        takeSocket(request, socket, head)
      } catch {
        // No malformed request stops the service (incantation C28).
        socket.destroy()
      }
    })
    return at
  }

  async function answerCall(body: string, caller: object, response: ServerResponse): Promise<void> {
    answering++
    try {
      await replyJson(response, await answer(parsed(body), caller))
    } catch (problem) {
      failed?.('page call', problem)
      await reply(response, 500)
    } finally {
      answering--
      answered?.()
    }
  }

  async function listen(port = 0): Promise<http.Server> {
    const server = http.createServer({ requireHostHeader: false, requestTimeout: ARRIVE_MS, headersTimeout: ARRIVE_MS, connectionsCheckingInterval: 500 })
    server.maxConnections = MAX_CONNECTIONS
    // What is no request, or came too slowly, gets no answer.
    server.on('clientError', (_problem, socket) => socket.destroy())
    server.listen(port, HOST)
    await Promise.race([once(server, 'listening'), once(server, 'error').then(([problem]) => Promise.reject(problem))])
    server.on('error', () => {})
    return server
  }

  /** On a port the system picks, but for the ones kept for a page: such a one is held until there is another. */
  async function listenFree(): Promise<http.Server> {
    const server = await listen()
    if (!apartFrom?.().includes((server.address() as AddressInfo).port)) return server
    try {
      return await listenFree()
    } finally {
      server.close()
    }
  }

  /** On the kept port, once the server before has closed on it (incantation C28). Undefined when another program holds it. */
  async function listenKept(port: number): Promise<Listener | undefined> {
    await Promise.race([closings.get(port), new Promise(done => setTimeout(done, CLOSE_MS).unref())])
    try {
      keptAt = listenerOf(await listen(port), { serves: keptPage })
      return keptAt
    } catch (problem) {
      if ((problem as { code?: string }).code !== 'EADDRINUSE' && (problem as { code?: string }).code !== 'EACCES') throw problem
      return undefined
    }
  }

  const canOpen = () => platforms.includes(opener.platform) && opener.canOpen()

  /**
   * Ends what the new page, or the link `made` for it, takes the place of: all that its chat opened, but for `staying`. Where there
   * are more than `mostPages` still, the signed-in page used longest ago goes too, and a link that waits only when no such page is
   * left, the oldest first. A key's page is none of them where there are several.
   */
  function makeRoom({ chat }: Owner, { made, staying }: { made?: Door; staying?: Door } = {}): void {
    const old = () => [...doors].filter(door => door !== made && (!hasMany || isLinks(door)))
    for (const door of old()) if (door.owner.chat === chat && door !== staying) door.end()
    while (old().length >= mostPages) {
      const others = old().filter(door => door !== staying)
      const signedIn = others.filter(({ usedAt }) => usedAt > 0)
      const [first] = signedIn.length > 0 ? signedIn.sort((a, b) => a.usedAt - b.usedAt) : others
      if (!first) return
      first.end()
    }
  }

  /**
   * A server for the new page: the one that stands for a kept key; or on the kept port, once the old page's server has closed
   * on it (incantation C28); or else on any free one. The old pages then end in `openNow`, and on the one that stands once the link signs in.
   */
  async function serverForNewPage(owner: Owner, isForPane: boolean): Promise<Listener> {
    if (hasMany) return serverBeside(owner, isForPane)
    const kept = keptPort?.()
    // The old port is still taken here, so the new one is another.
    if (kept === undefined) return listenerOf(await listenFree())
    // The port may have been moved, which ends every key.
    endLapsed()
    if (keptAt?.port === kept && stays(keptAt)) return keptAt
    makeRoom(owner)
    const at = await listenKept(kept)
    isKeptBusy = at === undefined
    // Another program holds it: a free one, and the browser may ask for the mic again.
    return at ?? listenerOf(await listenFree(), { isOffKept: true })
  }

  /** The same where pages stand side by side: the kept port's server for the default browser, while there is room on it, and else one on a free port. It ends no page. */
  async function serverBeside({ chat }: Owner, isForPane: boolean): Promise<Listener> {
    const kept = isForPane ? undefined : keptPort?.()
    if (kept === undefined) return listenerOf(await listenFree())
    // The port may have been moved, which ends every key.
    endLapsed()
    const here = keptAt?.port === kept ? keptAt : undefined
    if (here && doorsAt(here).filter(door => isLinks(door) && !door.hasLeft && door.owner.chat !== chat).length >= MOST_ON_KEPT) return listenerOf(await listenFree())
    const at = here ?? (await listenKept(kept))
    isKeptBusy = at === undefined
    return at ?? listenerOf(await listenFree(), { isOffKept: true })
  }

  async function standNow(): Promise<void> {
    keys?.settle()
    // With no key ever kept, no port is picked or looked at.
    if (isClosed || !keys?.any()) {
      isKeptBusy = false
      return endLapsed()
    }
    const kept = keptPort?.()
    endLapsed()
    if (kept === undefined || keptAt || !keys.any()) return
    const at = await listenKept(kept)
    isKeptBusy = at === undefined
    // The last key may have ended meanwhile, or the service.
    if (at) closeUnused(at)
  }

  function stand(): Promise<void> {
    const mine = opening.then(standNow).catch(problem => failed?.('page port', problem))
    opening = mine
    return mine
  }
  const looks = keys && setInterval(() => void stand(), STAND_MS)
  looks?.unref()

  /** One open after another: two at once would each end none. */
  let opening: Promise<unknown> = Promise.resolve()
  function inTurn(owner: Owner, lead: string, { take, staying }: { take?: (link: string) => void; staying?: Door } = {}): Promise<Opened> {
    opens.add(owner)
    const mine = opening.then(() => openNow(owner, lead, take, staying)).finally(() => {
      opens.delete(owner)
      hearEnd()
    })
    opening = mine.catch(() => {})
    return mine
  }

  /** By page, the pop-out being opened from it. */
  const poppingOut = new Map<object, Promise<Opened>>()
  async function popOut(page: object, lead: string): Promise<Opened> {
    const staying = doorOf(page)
    if (!staying) return 'failed'
    const under = poppingOut.get(page)
    if (under) return under
    const mine = inTurn(staying.owner, lead, { staying }).finally(() => poppingOut.delete(page))
    poppingOut.set(page, mine)
    return mine
  }

  async function openNow(owner: Owner, lead: string, take?: (link: string) => void, staying?: Door): Promise<Opened> {
    if (!take && !canOpen()) return 'unsupported'
    let door: Door | undefined
    try {
      const at = await serverForNewPage(owner, take !== undefined)
      // It may have closed meanwhile, or the page that popped out have ended.
      if (isClosed || (staying && !doors.has(staying))) {
        closeUnused(at)
        return 'failed'
      }
      // From here to the new door nothing waits, so an old page that is slow to close keeps no new one out.
      // On a server that stands for one page, only a link that waits ends: the page goes on until this link signs in.
      if (!hasMany && stays(at)) [...doors].filter(other => !isSignedIn(other)).forEach(other => other.end())
      else if (!hasMany) makeRoom(owner)
      door = addDoor(at, owner, lead, take !== undefined)
      // The old pages may be on the same server, which closes with its last door.
      if (hasMany) makeRoom(owner, { made: door, staying })
      const address = `http://${at.own}/#${door.code}`
      if (take) take(address)
      else await opener.open(address)
      return 'opened'
    } catch (problem) {
      door?.end()
      failed?.('browser', problem)
      return 'failed'
    }
  }

  return {
    canOpen,
    open: (lead, take) => inTurn({ chat: lead }, lead, { take }),
    popOut,
    moved(from, to) {
      for (const owner of [...[...doors].map(door => door.owner), ...opens]) if (owner.chat === from) owner.chat = to
    },
    isOpen: () => opens.size > 0 || [...doors].some(door => !hasMany || !isOut(door)),
    isInPane: page => doorOf(page)?.isInPane === true,
    isByKey(page) {
      const door = doorOf(page)
      return door !== undefined && !isLinks(door) && !door.hasLeft
    },
    isOffKeptPort: () => [...doors].some(({ at }) => at.isOffKept),
    keep(page) {
      const door = doorOf(page)
      if (!keys || !door || door.at !== keptAt) return undefined
      // One key a page: the one it had is in no browser once this one takes its place.
      if (door.key !== undefined) keys.end(door.key)
      const { key, id } = keys.make(door.at.port)
      door.key = id
      if (hasMany) door.owner = { chat: '' }
      endLapsed()
      return key
    },
    endKept() {
      const isSaved = keys?.clear() !== false
      for (const door of [...doors]) if (!hasMany || door.at === keptAt) door.end()
      endLapsed()
      return isSaved
    },
    stand,
    isKeptPortBusy: () => isKeptBusy && keys?.any() === true,
    answering: () => answering,
    close() {
      isClosed = true
      clearInterval(looks)
      for (const door of [...doors]) door.end()
      if (keptAt) closeUnused(keptAt)
    },
  }
}
