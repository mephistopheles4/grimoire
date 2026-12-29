// Loopback HTTP + WebSocket host for browser-mode skill pages (GRIM-465).
// Binds strictly to 127.0.0.1 with a kept port in <data>/skill-pages-port.json,
// starts lazily on first browser page, closes when empty or on end(), and gates
// HTTP/WS on strict Host, Origin, CSP, 1 MiB maxPayload, and SHA-256 #secret.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { dirname } from 'node:path'
import type { Duplex } from 'node:stream'
import { assembleSkillPageBrowser } from '../pages/assemble.ts'
import type { PageParts } from '../pages/page-parts.ts'
import type { WsModule, WsWebSocket } from './mcp-types.ts'
import { SKILL_PAGE_REFUSAL_NEXTS, SKILL_PAGE_REFUSALS } from './words.ts'

export const SKILL_WEB_MAX_PAYLOAD = 1024 * 1024 // 1 MiB
export const SKILL_WEB_AUTH_TIMEOUT_MS = 2_000
export const SKILL_WEB_ACK_TIMEOUT_MS = 5_000
/** Closes a copy of a page that is open in another tab or window, which then waits for the person and does not reconnect (GRIM-473). */
export const SKILL_WEB_ELSEWHERE = 4409
/** How long a press of the open-in-browser icon waits for the new copy to sign in. */
export const SKILL_WEB_OPEN_WAIT_MS = 15_000

const sha256Buf = (value: string): Buffer => createHash('sha256').update(value, 'utf8').digest()

const parseJson = (raw: string): Record<string, unknown> | undefined => {
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

/** What became of a send. `isKept`: the app did not take it, or has not said so, and the agent can still read it. */
type SubmitAnswer = { ok: boolean; error?: string; next?: string; isKept?: true }

export type BrowserPageRegistration = {
  pageId: string
  skill: string
  title: string
  kind: string
  getHtml: () => string
  /** What the worker found in that HTML. */
  getParts: () => PageParts
  getState: () => unknown
  poppedOut: boolean
  paneDetached: boolean
  onSubmit: (text: string, payload: unknown) => Promise<SubmitAnswer> | SubmitAnswer
  onState: (state: unknown, reset: boolean) => void
  onConnectionChange?: (connected: boolean) => void
  /** Opens this page's link in the default browser. False when this computer can't open one. A page without it can't ask. */
  openInBrowser?: () => Promise<boolean>
}

type RegisteredEntry = BrowserPageRegistration & {
  secretHash: Buffer
  socket?: WsWebSocket
  /** A press is being served: its wait for the new copy. One at a time, so a page can't open many tabs. */
  opening?: { timer?: ReturnType<typeof setTimeout> }
}

type PendingRpc = {
  pageId: string
  timer: ReturnType<typeof setTimeout>
  resolve: (value: { ok: boolean; result?: unknown; error?: string; code?: string; next?: string }) => void
}

export type SkillWebOptions = {
  portFile: string
  /** The port files of the pages this host shares no origin with: a number in them is never taken. */
  apartFrom?: readonly string[]
  ws: WsModule
  authTimeoutMs?: number
  ackTimeoutMs?: number
  openWaitMs?: number
}

export type SkillWeb = {
  openPage: (entry: BrowserPageRegistration) => Promise<{ url: string; port: number; pageId: string }>
  updatePage: (pageId: string, patch: Partial<Pick<BrowserPageRegistration, 'title' | 'poppedOut' | 'paneDetached'>>) => void
  closePage: (pageId: string) => Promise<void>
  isConnected: (pageId: string) => boolean
  port: () => number | undefined
  requestRead: (pageId: string, timeoutMs?: number) => Promise<{ ok: boolean; result?: unknown; error?: string; code?: string; next?: string }>
  requestAct: (pageId: string, action: unknown, timeoutMs?: number) => Promise<{ ok: boolean; result?: unknown; error?: string; code?: string; next?: string; control?: unknown; state?: unknown }>
  sendReload: (pageId: string, payload: { title?: string; kind?: string; data?: unknown; extra?: unknown; savedState?: unknown }) => void
  /** Tells the copy in the browser that the chat's pane is gone, or is there again. */
  setDetached: (pageId: string, isDetached: boolean) => void
  close: () => Promise<void>
}

function readKeptPort(portFile: string): number | undefined {
  try {
    const raw = JSON.parse(readFileSync(portFile, 'utf8')) as { port?: unknown }
    if (typeof raw?.port === 'number' && Number.isInteger(raw.port) && raw.port >= 1024 && raw.port <= 65535) {
      return raw.port
    }
  } catch {
    // Missing or corrupt port file falls back to ephemeral port.
  }
  return undefined
}

function writeKeptPort(portFile: string, port: number): void {
  try {
    mkdirSync(dirname(portFile), { recursive: true })
    writeFileSync(portFile, JSON.stringify({ port }) + '\n', { encoding: 'utf8', mode: 0o600 })
  } catch {
    // Non-fatal if data folder cannot persist port cache.
  }
}

function setSecurityHeaders(res: ServerResponse, cspHeader?: string): void {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  if (cspHeader) res.setHeader('Content-Security-Policy', cspHeader)
}

function writeText(res: ServerResponse, status: number, body: string, cspHeader?: string): void {
  setSecurityHeaders(res, cspHeader ?? "default-src 'none'; frame-ancestors 'none'")
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' })
  res.end(body)
}

function rejectUpgrade(socket: Duplex, status: number, message: string): void {
  try {
    socket.write(`HTTP/1.1 ${status} ${status === 403 ? 'Forbidden' : 'Bad Request'}\r\nConnection: close\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${message}`)
  } catch {
    // Socket may already be closed.
  }
  socket.destroy()
}

export function openSkillWeb(options: SkillWebOptions): SkillWeb {
  const authTimeoutMs = options.authTimeoutMs ?? SKILL_WEB_AUTH_TIMEOUT_MS
  const defaultAckMs = options.ackTimeoutMs ?? SKILL_WEB_ACK_TIMEOUT_MS

  const pages = new Map<string, RegisteredEntry>()
  const pending = new Map<string, PendingRpc>()
  const sockets = new Set<WsWebSocket>()

  let server: Server | undefined
  let wss: InstanceType<WsModule['WebSocketServer']> | undefined
  let boundPort: number | undefined
  let starting: Promise<number> | undefined
  let closing = false
  let reqSeq = 1

  const expectedHost = () => (boundPort === undefined ? '' : `127.0.0.1:${boundPort}`)
  const expectedOrigin = () => (boundPort === undefined ? '' : `http://127.0.0.1:${boundPort}`)

  function settlePendingForPage(pageId: string, error: string, code: string, next: string): void {
    for (const [id, rpc] of pending.entries()) {
      if (rpc.pageId !== pageId) continue
      clearTimeout(rpc.timer)
      pending.delete(id)
      rpc.resolve({ ok: false, error, code, next })
    }
  }

  function handleHttp(req: IncomingMessage, res: ServerResponse): void {
    const host = req.headers.host
    if (!host || host !== expectedHost()) {
      writeText(res, 403, SKILL_PAGE_REFUSALS.hostRejected)
      return
    }
    const origin = req.headers.origin
    if (origin !== undefined && origin !== expectedOrigin()) {
      writeText(res, 403, SKILL_PAGE_REFUSALS.originRejected)
      return
    }
    if (req.method !== 'GET') {
      writeText(res, 405, 'Method not allowed.')
      return
    }
    const path = (req.url ?? '/').split('?')[0] ?? '/'
    const match = /^\/p\/([A-Za-z0-9_-]{8,128})$/.exec(path)
    if (!match) {
      writeText(res, 404, 'Skill page not found.')
      return
    }
    const entry = pages.get(match[1])
    if (!entry || boundPort === undefined) {
      writeText(res, 404, `${SKILL_PAGE_REFUSALS.closedForPerson}\nNEXT: ${SKILL_PAGE_REFUSAL_NEXTS.closedForPerson}`)
      return
    }
    const { html, cspHeader } = assembleSkillPageBrowser(entry.getHtml(), {
      pageId: entry.pageId,
      wsPort: boundPort,
      skill: entry.skill,
      title: entry.title,
      kind: entry.kind,
      savedState: entry.getState(),
      poppedOut: entry.poppedOut,
      paneDetached: entry.paneDetached,
    }, entry.getParts())
    setSecurityHeaders(res, cspHeader)
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(html)
  }

  function handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    socket.on('error', () => {})
    const host = req.headers.host
    if (!host || host !== expectedHost()) {
      rejectUpgrade(socket, 403, SKILL_PAGE_REFUSALS.hostRejected)
      return
    }
    const origin = req.headers.origin
    if (origin !== undefined && origin !== expectedOrigin()) {
      rejectUpgrade(socket, 403, SKILL_PAGE_REFUSALS.originRejected)
      return
    }
    const path = (req.url ?? '/').split('?')[0] ?? '/'
    if (path !== '/ws' || !wss) {
      rejectUpgrade(socket, 404, 'Not found.')
      return
    }
    wss.handleUpgrade(req, socket, head, ws => {
      handleWsConnection(ws)
    })
  }

  async function openInBrowser(entry: RegisteredEntry, ws: WsWebSocket): Promise<void> {
    const refuse = (why: 'openPending' | 'notOpened') => {
      if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'open_failed', error: SKILL_PAGE_REFUSALS[why], next: SKILL_PAGE_REFUSAL_NEXTS[why] }))
    }
    if (entry.opening) return refuse('openPending')
    const press: NonNullable<RegisteredEntry['opening']> = {}
    entry.opening = press
    const fail = () => {
      if (entry.opening !== press) return
      entry.opening = undefined
      refuse('notOpened')
    }
    const opened = (await entry.openInBrowser?.().catch(() => false)) ?? false
    // The new copy may have signed in by now, which ends the press.
    if (entry.opening !== press) return
    if (!opened) return fail()
    // The opener says only that it started, so the new copy's sign-in is what tells that the page opened.
    press.timer = setTimeout(fail, options.openWaitMs ?? SKILL_WEB_OPEN_WAIT_MS)
    press.timer.unref?.()
  }

  function handleWsConnection(ws: WsWebSocket): void {
    sockets.add(ws)
    ws.on('error', () => {})
    let authedEntry: RegisteredEntry | undefined

    const authTimer = setTimeout(() => {
      if (!authedEntry) {
        try {
          ws.close(4401, 'auth timeout')
        } catch {
          // Ignore close error.
        }
      }
    }, authTimeoutMs)
    authTimer.unref?.()

    const onMessage = (raw: unknown) => {
      const text = typeof raw === 'string' ? raw : Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw)
      const msg = parseJson(text)
      if (!msg) {
        if (!authedEntry) {
          clearTimeout(authTimer)
          ws.close(4401, 'invalid hello')
        }
        return
      }

      if (!authedEntry) {
        clearTimeout(authTimer)
        if (msg.type !== 'hello' || typeof msg.pageId !== 'string' || typeof msg.secret !== 'string') {
          ws.close(4401, 'auth required')
          return
        }
        const entry = pages.get(msg.pageId)
        if (!entry) {
          ws.close(4401, 'unknown page')
          return
        }
        const presented = sha256Buf(msg.secret)
        if (presented.length !== entry.secretHash.length || !timingSafeEqual(presented, entry.secretHash)) {
          ws.close(4401, 'bad secret')
          return
        }
        const other = entry.socket?.readyState === 1 ? entry.socket : undefined
        // A copy that lost its connection and comes back by itself takes the page from no other: only a load or the person's press does.
        if (other && msg.resume === true) {
          ws.close(SKILL_WEB_ELSEWHERE, 'open elsewhere')
          return
        }
        if (entry.socket) {
          try {
            entry.socket.close(SKILL_WEB_ELSEWHERE, 'open elsewhere')
          } catch {
            // Ignore old socket close error.
          }
        }
        authedEntry = entry
        entry.socket = ws
        if (msg.resume !== true) {
          clearTimeout(entry.opening?.timer)
          entry.opening = undefined
        }
        entry.onConnectionChange?.(true)
        ws.send(
          JSON.stringify({
            type: 'hello-ok',
            savedState: entry.getState(),
            poppedOut: entry.poppedOut,
            paneDetached: entry.paneDetached,
            ...(other ? { tookOver: true } : {}),
          }),
        )
        return
      }

      // A copy that another took the page from has no say in it, also before its connection has closed.
      if (authedEntry.socket !== ws) return

      if (msg.type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong' }))
        return
      }

      if (msg.type === 'state') {
        authedEntry.onState(msg.state, msg.reset === true)
        return
      }

      if (msg.type === 'open_in_browser') {
        if (authedEntry.openInBrowser) void openInBrowser(authedEntry, ws)
        return
      }

      if (msg.type === 'submit') {
        const submitText = typeof msg.text === 'string' ? msg.text : ''
        const submitId = typeof msg.id === 'string' ? msg.id : undefined
        const acknowledge = ({ ok, error, next, isKept }: SubmitAnswer) => {
          if (ws.readyState === 1) {
            ws.send(JSON.stringify({ type: 'submit_ack', ...(submitId !== undefined ? { id: submitId } : {}), ok, error, next, isKept }))
          }
        }
        void Promise.resolve(authedEntry.onSubmit(submitText, msg.payload)).then(acknowledge, () =>
          acknowledge({ ok: false, error: SKILL_PAGE_REFUSALS.sendFailed, next: SKILL_PAGE_REFUSAL_NEXTS.sendFailed }),
        )
        return
      }

      if ((msg.type === 'read_result' || msg.type === 'act_result') && typeof msg.requestId === 'string') {
        const rpc = pending.get(msg.requestId)
        if (!rpc || rpc.pageId !== authedEntry.pageId) return
        clearTimeout(rpc.timer)
        pending.delete(msg.requestId)
        rpc.resolve({
          ok: msg.ok !== false,
          ...(msg.result !== undefined ? { result: msg.result } : {}),
          ...(msg.control !== undefined ? { control: msg.control } : {}),
          ...(msg.state !== undefined ? { state: msg.state } : {}),
          ...(typeof msg.error === 'string' ? { error: msg.error } : {}),
          ...(typeof msg.code === 'string' ? { code: msg.code } : {}),
          ...(typeof msg.next === 'string' ? { next: msg.next } : {}),
        })
      }
    }
    // The service runs every lead's members, so an error over one page's message ends that connection alone.
    ws.on('message', (raw: unknown) => {
      try {
        onMessage(raw)
      } catch {
        ws.close(1011, 'message failed')
      }
    })

    ws.on('close', () => {
      clearTimeout(authTimer)
      sockets.delete(ws)
      if (authedEntry && authedEntry.socket === ws) {
        authedEntry.socket = undefined
        authedEntry.onConnectionChange?.(false)
        settlePendingForPage(authedEntry.pageId, SKILL_PAGE_REFUSALS.pageDisconnected, 'pageDisconnected', 'Ask the person to open or reload the page, or wait with skill_page_wait.')
      }
    })
  }

  async function listenOn(port: number): Promise<number> {
    const httpServer = createServer((req, res) => {
      try {
        handleHttp(req, res)
      } catch {
        writeText(res, 500, SKILL_PAGE_REFUSALS.pageFailed)
      }
    })
    const wsServer = new options.ws.WebSocketServer({ noServer: true, maxPayload: SKILL_WEB_MAX_PAYLOAD })
    httpServer.on('upgrade', handleUpgrade)

    return await new Promise<number>((resolve, reject) => {
      const onError = (err: NodeJS.ErrnoException) => {
        httpServer.removeListener('listening', onListen)
        try {
          wsServer.close()
        } catch {}
        try {
          httpServer.close()
        } catch {}
        reject(err)
      }
      const onListen = () => {
        httpServer.removeListener('error', onError)
        const addr = httpServer.address()
        const actual = typeof addr === 'object' && addr ? addr.port : port
        server = httpServer
        wss = wsServer
        boundPort = actual
        resolve(actual)
      }
      httpServer.once('error', onError)
      httpServer.once('listening', onListen)
      httpServer.listen(port, '127.0.0.1')
    })
  }

  const isTaken = (port: number) => options.apartFrom?.some(file => readKeptPort(file) === port) === true

  /** Listens on a port the system picks, and holds each one that belongs to another page until it has one that does not. */
  async function listenApart(): Promise<number> {
    const port = await listenOn(0)
    if (!isTaken(port)) return port
    const held = { server, wss }
    server = undefined
    wss = undefined
    boundPort = undefined
    try {
      return await listenApart()
    } finally {
      held.wss?.close()
      held.server?.close()
    }
  }

  async function ensureListening(): Promise<number> {
    if (boundPort !== undefined && server) return boundPort
    if (starting) return await starting

    starting = (async () => {
      const kept = readKeptPort(options.portFile)
      let port: number
      if (kept !== undefined && !isTaken(kept)) {
        try {
          port = await listenOn(kept)
        } catch (err) {
          const code = (err as NodeJS.ErrnoException | undefined)?.code
          if (code !== 'EADDRINUSE' && code !== 'EACCES') throw err
          port = await listenApart()
        }
      } else {
        port = await listenApart()
      }
      writeKeptPort(options.portFile, port)
      return port
    })()

    try {
      return await starting
    } finally {
      starting = undefined
    }
  }

  async function stopServer(): Promise<void> {
    if (starting) {
      await starting.catch(() => undefined)
    }
    const activeWss = wss
    const activeServer = server
    wss = undefined
    server = undefined
    boundPort = undefined
    for (const s of [...sockets]) {
      try {
        s.close(1000, 'server closed')
      } catch {}
    }
    sockets.clear()
    await new Promise<void>(resolve => {
      let left = (activeWss ? 1 : 0) + (activeServer ? 1 : 0)
      if (left === 0) return resolve()
      const done = () => {
        if (--left === 0) resolve()
      }
      if (activeWss) activeWss.close(done)
      if (activeServer) {
        activeServer.close(done)
        activeServer.closeAllConnections?.()
      }
    })
  }

  function sendRpc(
    pageId: string,
    payload: Record<string, unknown>,
    timeoutMs = defaultAckMs,
  ): Promise<{ ok: boolean; result?: unknown; error?: string; code?: string; next?: string; control?: unknown; state?: unknown }> {
    const entry = pages.get(pageId)
    if (!entry || !entry.socket || entry.socket.readyState !== 1) {
      return Promise.resolve({
        ok: false,
        code: 'pageDisconnected',
        error: SKILL_PAGE_REFUSALS.pageDisconnected,
        next: 'Ask the person to open or reload the page, or wait with skill_page_wait.',
      })
    }
    const requestId = `req-${reqSeq++}`
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        pending.delete(requestId)
        resolve({
          ok: false,
          code: 'actTimeout',
          error: SKILL_PAGE_REFUSALS.actTimeout,
          next: 'Call skill_page_read to check the page state before trying again.',
        })
      }, timeoutMs)
      timer.unref?.()
      pending.set(requestId, { pageId, timer, resolve })
      entry.socket?.send(JSON.stringify({ ...payload, requestId }))
    })
  }

  return {
    async openPage(entry) {
      if (closing) throw new Error('skill-web is closing')
      const secret = randomBytes(32).toString('hex')
      const registered: RegisteredEntry = {
        ...entry,
        secretHash: sha256Buf(secret),
      }
      pages.set(entry.pageId, registered)
      const port = await ensureListening()
      return {
        pageId: entry.pageId,
        port,
        url: `http://127.0.0.1:${port}/p/${encodeURIComponent(entry.pageId)}#${secret}`,
      }
    },

    updatePage(pageId, patch) {
      const entry = pages.get(pageId)
      if (!entry) return
      if (patch.title !== undefined) entry.title = patch.title
      if (patch.poppedOut !== undefined) entry.poppedOut = patch.poppedOut
      if (patch.paneDetached !== undefined) entry.paneDetached = patch.paneDetached
    },

    async closePage(pageId) {
      const entry = pages.get(pageId)
      if (!entry) return
      pages.delete(pageId)
      settlePendingForPage(pageId, SKILL_PAGE_REFUSALS.closed, 'closed', 'Call skill_page_open to open a new skill page.')
      if (entry.socket) {
        try {
          if (entry.socket.readyState === 1) entry.socket.send(JSON.stringify({ type: 'close' }))
          entry.socket.close(1000, 'closed')
        } catch {}
        entry.socket = undefined
      }
      if (pages.size === 0) {
        await stopServer()
      }
    },

    isConnected(pageId) {
      const entry = pages.get(pageId)
      return Boolean(entry?.socket && entry.socket.readyState === 1)
    },

    port() {
      return boundPort
    },

    requestRead(pageId, timeoutMs) {
      return sendRpc(pageId, { type: 'read' }, timeoutMs)
    },

    requestAct(pageId, action, timeoutMs) {
      return sendRpc(pageId, { type: 'act', action }, timeoutMs)
    },

    sendReload(pageId, payload) {
      const entry = pages.get(pageId)
      if (entry?.socket && entry.socket.readyState === 1) {
        entry.socket.send(JSON.stringify({ type: 'reload', ...payload }))
      }
    },

    setDetached(pageId, isDetached) {
      const entry = pages.get(pageId)
      if (entry) entry.paneDetached = isDetached
      if (entry?.socket && entry.socket.readyState === 1) {
        entry.socket.send(JSON.stringify({ type: isDetached ? 'pane_detached' : 'pane_attached' }))
      }
    },

    async close() {
      closing = true
      for (const pageId of [...pages.keys()]) {
        settlePendingForPage(pageId, SKILL_PAGE_REFUSALS.closed, 'closed', 'Call skill_page_open to open a new skill page.')
      }
      pages.clear()
      await stopServer()
    },
  }
}
