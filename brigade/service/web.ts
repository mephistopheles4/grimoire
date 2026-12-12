// A web server on this computer for one page at a time, which a one-time link signs in
// (ADR 0021). It knows nothing of what the page is for: its
// caller brings the page and the answers. It writes no file and no log.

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

export type WebOptions = {
  /** What everyone gets who asks for the page: no secret may be in it. `policy` is its `Content-Security-Policy`; `worklet`, a mic's worklet served at /worklet.js. */
  page: { html: string; policy: string; worklet?: string }
  /** The systems this server opens a browser on (incantation C28). Windows alone when not given. */
  platforms?: readonly string[]
  /** The port kept for this page, so a browser's grant for its origin holds (incantation C28). With none, or `undefined`, any free one. */
  keptPort?(): number | undefined
  /** Takes a WebSocket at /sound of the page signed in now, once the server's own checks held (incantation C28). Answers whether it was taken; a refusal it writes itself. With none, no upgrade is taken. */
  upgrade?(request: IncomingMessage, socket: Duplex, caller: object): boolean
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
   * Ends the page or the link there was, and opens the browser on a new link. Its page starts on `lead`. With `take`, the
   * link goes to it in place of the browser, for Claude Desktop's Browser pane, and no opener is needed (docs/security/brigade.md, "The Brigade panel in a browser").
   */
  open(lead: string, take?: (link: string) => void): Promise<Opened>
  /** Whether a page is signed in or a link waits, or a new one is being opened. */
  isOpen(): boolean
  /** Whether the page or link there is now was handed to `take`, so it stands in the Browser pane (docs/security/brigade.md, "The Brigade panel in a browser"). */
  isInPane(): boolean
  /** Whether the page open now listens on a port other than the one kept for it, as when that one was busy (incantation C28). */
  isOffKeptPort(): boolean
  /** How many calls are not answered yet. */
  answering(): number
  /** Ends the page or the link for good. */
  close(): void
}

const HOST = '127.0.0.1'
const LINK_MS = 60 * 1000
const ARRIVE_MS = 10 * 1000
const MAX_CONNECTIONS = 32
const MAX_BODY = 64 * 1024

const METHODS = new Map([['/', 'GET'], ['/worklet.js', 'GET'], ['/sign-in', 'POST'], ['/call', 'POST'], ['/sign-out', 'POST']])
/** How long a new page waits for the old one's port to close before it binds the kept port (incantation C28). */
const CLOSE_MS = 2 * 1000

const HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  // A connection that is kept could close just as the page uses it again.
  Connection: 'close',
}

const newSecret = () => randomBytes(32).toString('base64url')

/** Sends one answer, and settles when it is sent or its connection has gone. */
async function reply(response: ServerResponse, status: number, body = '', headers: { [name: string]: string } = {}): Promise<void> {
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

export function openWeb({ page, answer, opener, answered, ended, failed, platforms = ['win32'], keptPort, upgrade, counted = () => {} }: WebOptions): Web {
  /** One link and the page it signs in, on a port of their own. */
  type Door = { address: string; end(): void; closed: Promise<void> }
  /** Ends the one there is, and settles when its port has closed. Its address is not kept, for the code is in it. */
  let endDoor: (() => void) | undefined
  let doorClosed: Promise<void> = Promise.resolve()
  let isClosed = false
  let isOffKept = false
  let isInPaneNow = false
  let answering = 0

  function openDoor(server: http.Server, lead: string): Door {
    const caller = {}
    const own = `${HOST}:${(server.address() as AddressInfo).port}`
    const code = newSecret()
    let token: string | undefined
    let isOver = false
    /** The page's sound socket, which ends with it (incantation C28): http's own close does not reach an upgraded socket. */
    const sockets = new Set<Duplex>()
    const closed = new Promise<void>(done => server.once('close', () => done()))
    // A link that nobody used ends. A page lasts until it signs out, another takes its place or the service ends.
    const timer = setTimeout(end, LINK_MS)

    /** Takes nothing more at once. The connections end at once too, or after a last answer. */
    function end(last?: Promise<void>): void {
      if (isOver) return
      isOver = true
      clearTimeout(timer)
      server.close()
      for (const socket of sockets) socket.destroy()
      sockets.clear()
      if (last) void last.then(() => server.closeAllConnections())
      else server.closeAllConnections()
      if (endDoor !== end) return
      endDoor = undefined
      ended?.()
    }

    async function receive(request: IncomingMessage, response: ServerResponse): Promise<void> {
      const { host, origin, authorization, 'sec-fetch-site': site = 'same-origin', 'content-type': type } = request.headers
      // A website can point a name of its own at this computer.
      if (host !== own) return reply(response, 403)
      const method = METHODS.get(request.url ?? '')
      if (!method) return reply(response, 404)
      if (request.method !== method) return reply(response, 405, '', { Allow: method })
      if (request.url === '/worklet.js') {
        if (page.worklet === undefined) return reply(response, 404)
        return reply(response, 200, page.worklet, { 'Content-Type': 'text/javascript; charset=utf-8' })
      }
      if (method === 'GET') {
        // The one script by path is the mic's worklet, at this page's own address (incantation C28).
        const policy = page.worklet === undefined ? page.policy : page.policy.replace('script-src ', `script-src http://${own}/worklet.js `)
        return reply(response, 200, page.html, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': policy })
      }
      if (origin !== `http://${own}` || site !== 'same-origin') return reply(response, 403)
      if (type !== 'application/json') return reply(response, 415)
      const body = await bodyOf(request)
      if (body === undefined) return reply(response, 413)

      if (isOver) return reply(response, 401)
      if (request.url === '/sign-in') {
        // The link works once.
        if (token !== undefined || (parsed(body) as { code?: unknown } | null | undefined)?.code !== code) return reply(response, 401)
        token = newSecret()
        clearTimeout(timer)
        return replyJson(response, { token, lead })
      }
      if (token === undefined || authorization !== `Bearer ${token}`) return reply(response, 401)
      if (request.url === '/sign-out') return end(reply(response, 204))
      return answerCall(body, caller, response)
    }

    /** The checks of the server's own on a socket (incantation C28): exact Host and Origin, the path, a page signed in now. The ticket is the caller's. */
    function takeSocket(request: IncomingMessage, socket: Duplex): void {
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
      if (isOver || token === undefined) return void no(401, 'ticket')
      if (!isUpgradeKey(key, version)) return void no(400, 'upgrade')
      if (!upgrade(request, socket, caller)) return
      sockets.add(socket)
      socket.once('close', () => sockets.delete(socket))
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
    server.on('upgrade', (request: IncomingMessage, socket: Duplex) => {
      socket.on('error', () => {})
      try {
        takeSocket(request, socket)
      } catch {
        // No malformed request stops the service (incantation C28).
        socket.destroy()
      }
    })
    return { address: `http://${own}/#${code}`, end, closed }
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

  const canOpen = () => platforms.includes(opener.platform) && opener.canOpen()

  /** Ends the page there was, so nobody hears of that end, as another takes its place. */
  function endBefore(): Promise<void> {
    const end = endDoor
    endDoor = undefined
    end?.()
    return doorClosed
  }

  /** A server for the new page: on the kept port, once the old page's server has closed on it (incantation C28), or else on any free one, after which the old one ends. */
  async function serverForNewPage(): Promise<http.Server> {
    const kept = keptPort?.()
    if (kept === undefined) {
      // The old port is still taken here, so the new one is another.
      const server = await listen()
      await endBefore()
      isOffKept = false
      return server
    }
    await Promise.race([endBefore(), new Promise(done => setTimeout(done, CLOSE_MS).unref())])
    try {
      const server = await listen(kept)
      isOffKept = false
      return server
    } catch (problem) {
      if ((problem as { code?: string }).code !== 'EADDRINUSE' && (problem as { code?: string }).code !== 'EACCES') throw problem
      // Another program holds it: a free one, and the browser may ask for the mic again.
      isOffKept = true
      return listen()
    }
  }

  /** One open after another: the new page's server waits for the old one's to close, and two at once would each end none. */
  let opening: Promise<unknown> = Promise.resolve()
  /** Opens not settled yet. While one runs the page before is ending, and a seat must not take that for the end (docs/security/brigade.md, "The Brigade panel in a browser"). */
  let pending = 0
  function open(lead: string, take?: (link: string) => void): Promise<Opened> {
    pending++
    const mine = opening.then(() => openNow(lead, take)).finally(() => pending--)
    opening = mine.catch(() => {})
    return mine
  }

  async function openNow(lead: string, take?: (link: string) => void): Promise<Opened> {
    if (!take && !canOpen()) return 'unsupported'
    let end = () => {}
    try {
      const server = await serverForNewPage()
      // It may have closed meanwhile.
      if (isClosed) {
        server.close()
        return 'failed'
      }
      const door = openDoor(server, lead)
      end = endDoor = door.end
      doorClosed = door.closed
      isInPaneNow = take !== undefined
      if (take) take(door.address)
      else await opener.open(door.address)
      return 'opened'
    } catch (problem) {
      end()
      failed?.('browser', problem)
      return 'failed'
    }
  }

  return {
    canOpen,
    open,
    isOpen: () => endDoor !== undefined || pending > 0,
    isInPane: () => endDoor !== undefined && isInPaneNow,
    isOffKeptPort: () => endDoor !== undefined && isOffKept,
    answering: () => answering,
    close() {
      isClosed = true
      endDoor?.()
    },
  }
}
