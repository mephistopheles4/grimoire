// A web server on this computer for one page at a time, which a one-time link signs in
// (docs/spec/0021-brigade-panel-browser.md, S3). It knows nothing of what the page is for: its
// caller brings the page and the answers. It writes no file and no log.

import { spawn } from 'node:child_process'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { once } from 'node:events'
import http from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import { win32 } from 'node:path'
import { finished } from 'node:stream/promises'

/** Whether the browser was started. `unsupported` is every system but Windows, where another account could read the link from the opener's command line. */
export type Opened = 'opened' | 'failed' | 'unsupported'

export type WebOptions = {
  /** What everyone gets who asks for the page: no secret may be in it. `policy` is its `Content-Security-Policy`. */
  page: { html: string; policy: string }
  /** Answers one call of a page. `body` is what it sent, unchecked, and undefined when that was no JSON. `caller` is the same object for all calls of one page, and another for the next. */
  answer(body: unknown, caller: object): Promise<object>
  /** The folder the program that opens the browser runs in. */
  folder: string
  /** Hears that a call has been answered. */
  answered?(): void
  /** Hears that no page is signed in and no link waits any more. */
  ended?(): void
  /** Hears of a problem, and what failed in fixed words. Its `spawnargs` can hold the link, and its message never does. */
  failed?(what: string, problem: unknown): void
  /** Here for the tests. */
  platform?: string
  start?: typeof spawn
}

export type Web = {
  /** Whether this system has a way to open a browser on a link. */
  canOpen(): boolean
  /** Ends the page or the link there was, and opens the browser on a new link. Its page starts on `lead`. */
  open(lead: string): Promise<Opened>
  /** Whether a page is signed in or a link waits. */
  isOpen(): boolean
  /** How many calls are not answered yet. */
  answering(): number
  /** Ends the page or the link for good. */
  close(): void
}

const HOST = '127.0.0.1'
const LINK_MS = 60 * 1000
const PAGE_MS = 12 * 60 * 60 * 1000
const ARRIVE_MS = 10 * 1000
const OPENER_MS = 15 * 1000
const MAX_CONNECTIONS = 32
const MAX_BODY = 64 * 1024

/** All that the browser gets of this process's environment, which can hold keys. Node adds a few more of Windows' own, `PATH` among them. */
const OPENER_VARIABLES = ['SystemRoot', 'SystemDrive', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP']

const METHODS = new Map([['/', 'GET'], ['/sign-in', 'POST'], ['/call', 'POST'], ['/sign-out', 'POST']])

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
const digestOf = (secret: string) => createHash('sha256').update(secret).digest()
const isSecret = (given: unknown, digest: Buffer | undefined) => typeof given === 'string' && digest !== undefined && timingSafeEqual(digestOf(given), digest)

/** Sends one answer, and settles when it is sent or its connection has gone. */
async function reply(response: ServerResponse, status: number, body = '', headers: { [name: string]: string } = {}): Promise<void> {
  response.writeHead(status, { ...HEADERS, ...headers }).end(body)
  await finished(response).catch(() => {})
}

const refuse = (response: ServerResponse, word: 'used' | 'ended') => reply(response, 401, word, { 'Content-Type': 'text/plain' })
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

export function openWeb({ page, answer, folder, answered, ended, failed, platform = process.platform, start = spawn }: WebOptions): Web {
  /** One link and the page it signs in, on a port of their own. */
  type Door = { address: string; end(): void }
  /** Ends the one there is. Its address is not kept, for the code is in it. */
  let endDoor: (() => void) | undefined
  let isClosed = false
  let answering = 0

  function openDoor(server: http.Server, lead: string): Door {
    const caller = {}
    const own = `${HOST}:${(server.address() as AddressInfo).port}`
    const code = newSecret()
    const codeDigest = digestOf(code)
    let tokenDigest: Buffer | undefined
    let isOver = false
    let endsAt: number
    let timer: NodeJS.Timeout

    function endIn(ms: number): void {
      clearTimeout(timer)
      endsAt = Date.now() + ms
      timer = setTimeout(end, ms)
    }

    /** Takes nothing more at once. The connections end at once too, or after a last answer. */
    function end(last?: Promise<void>): void {
      if (isOver) return
      isOver = true
      clearTimeout(timer)
      server.close()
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
      if (method === 'GET') return reply(response, 200, page.html, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': page.policy })
      if (origin !== `http://${own}` || site !== 'same-origin') return reply(response, 403)
      if (type !== 'application/json') return reply(response, 415)
      const body = await bodyOf(request)
      if (body === undefined) return reply(response, 413)

      if (isOver) return refuse(response, 'ended')
      // The timer is late when the computer slept.
      if (Date.now() >= endsAt) return end(refuse(response, 'ended'))
      if (request.url === '/sign-in') {
        if (!isSecret((parsed(body) as { code?: unknown } | null | undefined)?.code, codeDigest)) return refuse(response, 'ended')
        if (tokenDigest) return refuse(response, 'used')
        const token = newSecret()
        tokenDigest = digestOf(token)
        endIn(PAGE_MS)
        return replyJson(response, { token, lead })
      }
      if (!isSecret(/^Bearer (.+)$/.exec(authorization ?? '')?.[1], tokenDigest)) return refuse(response, 'ended')
      if (request.url === '/sign-out') return end(reply(response, 204))
      return answerCall(body, caller, response)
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
    endIn(LINK_MS)
    return { address: `http://${own}/#${code}`, end }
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

  async function listen(): Promise<http.Server> {
    const server = http.createServer({ requireHostHeader: false, requestTimeout: ARRIVE_MS, headersTimeout: ARRIVE_MS, connectionsCheckingInterval: 500 })
    server.maxConnections = MAX_CONNECTIONS
    // What is no request, or came too slowly, gets no answer.
    server.on('clientError', (_problem, socket) => socket.destroy())
    server.listen(0, HOST)
    await once(server, 'listening')
    server.on('error', () => {})
    return server
  }

  async function startBrowser(address: string): Promise<void> {
    const root = process.env.SystemRoot
    if (!root) throw new Error('Windows named no folder of its own.')
    const env = Object.fromEntries(OPENER_VARIABLES.map(name => [name, process.env[name]]))
    const opener = start(win32.join(root, 'explorer.exe'), [address], { cwd: folder, env, stdio: 'ignore', timeout: OPENER_MS })
    // It exits 1 also when it worked, so a start is all there is to know.
    await once(opener, 'spawn')
    opener.on('error', () => {})
  }

  const canOpen = () => platform === 'win32'

  async function open(lead: string): Promise<Opened> {
    if (!canOpen()) return 'unsupported'
    let end = () => {}
    try {
      // The old port is still taken here, so the new one is another.
      const server = await listen()
      // Another takes its place, so nobody hears of this end.
      const endBefore = endDoor
      endDoor = undefined
      endBefore?.()
      // It may have closed meanwhile.
      if (isClosed) {
        server.close()
        return 'failed'
      }
      const door = openDoor(server, lead)
      end = endDoor = door.end
      await startBrowser(door.address)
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
    isOpen: () => endDoor !== undefined,
    answering: () => answering,
    close() {
      isClosed = true
      endDoor?.()
    },
  }
}
