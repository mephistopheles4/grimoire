// What crosses the pipe: one JSON value a line. A line with a `brigade` key is
// the shim and the service talking to each other; any other line is a JSON-RPC
// message the shim passes on as it came.
//
//   shim     hello    { version, folder, member?,    once, first. `build` is a print of the shim's own copy (GRIM-300)
//                      build? }
//   service  welcome  { version, hosts }             the answer to hello. `hosts` names the apps it has rules for, beside Antigravity
//   shim     client   { ui, name?, host?, page?,     which app its client is, said at each connection: `ui` true for Antigravity's with
//                       clientVersion?, roots? }     the panel, or `host` codex, with whether that one can show a `page`. Any other
//                                                    than Codex gives its `name`. Each gives its version, and `roots` when it
//                                                    can name its folders (GRIM-761)
//   shim     restart  {}                             the shim is newer
//   service  waits    {}                             a member lives; the restart waits
//   service  bye      { start? }                     to every shim, when it ends for a restart. `start`: to the lead whose own
//                                                    copy, another build of the same version, starts the next service (GRIM-300)
//   service  renew    { secret }                       the pane key's renewal secret for the shim to hold, or null to forget it
//   service  check    { nonce, mac }                   a renewal proof for the shim to check under its secret
//   shim     checked  { ok }                           the shim's answer to a check
//   hook     burn_path { conversationId?, rootConversationId?, transcriptPath }
//                                                    Antigravity hook hands a transcript path to the service (GRIM-578)
//   hook     chat_seen { conversation, folder?, line?, transcript? }
//                                                    the same hook, in a chat that is no member's: the chat was used, with the first line of
//                                                    its last message (GRIM-863) and where its record is (GRIM-869). Its
//                                                    hello gives the version alone
//   service  ok       {}                               acknowledges a burn_path or a chat_seen frame
//
// The hello also says `paneKey: 1` (this copy's mod asks for the pane's key), `again`
// (a service served this session before), `renews: 1` (the shim takes `renew` and
// `check`) and `canRenew` (it holds a secret): brigade-service C30.
//
// A service meets shims of later versions and a shim meets services of earlier
// ones, so these keep their meaning across versions. A service writes `renew` and
// `check` only to a shim whose hello said `renews: 1`.

import { RESOURCE_MIME_TYPE } from '../panel/app-library.ts'
import type { Socket } from 'node:net'
import type { PageApp } from '../apps.mjs'
import type { JsonRpcMessage, Transport, TransportSendOptions } from './mcp-types.ts'

/** An app whose calls say which of its conversations they come from. */
export type Host = PageApp

export type Control = {
  brigade: 'hello' | 'welcome' | 'client' | 'restart' | 'waits' | 'bye' | 'renew' | 'check' | 'checked' | 'burn_path' | 'chat_seen' | 'ok'
  version?: string
  folder?: string
  member?: string
  paneKey?: number
  again?: boolean
  renews?: number
  canRenew?: boolean
  secret?: string | null
  nonce?: string
  mac?: string
  ok?: boolean
  ui?: boolean
  name?: string
  host?: Host
  page?: boolean
  clientVersion?: string
  roots?: boolean
  /** In a `welcome`. Only shims before 0.309.0 read it. Keep it: without it, such a shim takes this service for an older one. */
  hosts?: Host[]
  build?: string
  start?: boolean
  conversationId?: string
  rootConversationId?: string
  transcriptPath?: string
  conversation?: string
  line?: string
  transcript?: string
}

/** Any JSON object that came over the wire, or undefined for a line that is none. */
export type Message = { [key: string]: unknown }

export function parse(line: string): Message | undefined {
  try {
    const value = JSON.parse(line)
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : undefined
  } catch {
    return undefined
  }
}

// 2025-03-26 is left out: it lets a client send a batch, which no server here reads.
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2024-11-05']

/** The version of the protocol to answer an `initialize` with: the client's, when it is a known one. */
export const protocolOf = (params: Message) => PROTOCOLS.find(p => p === params.protocolVersion) ?? PROTOCOLS[0]

const UI = 'com.google.antigravity/ui'
const PAGES = 'io.modelcontextprotocol/ui'
const CODEX_CLIENT = 'codex-mcp-client'

/** What a client says in its `initialize` of one thing it can do, in either place it may say so. */
function capability(params: unknown, name: string): unknown {
  const capabilities = ((params as Message | undefined)?.capabilities ?? {}) as Message
  return capabilities[name] ?? (capabilities.extensions as Message | undefined)?.[name]
}

/**
 * Which app a client is, by its `initialize`. One that was Codex before, by its shim's
 * argument or by its name, stays so: else a new name would turn the rules for Codex off.
 */
export function hostOf(params: unknown, before?: Host): Host | undefined {
  const client = (params as Message | undefined)?.clientInfo as Message | undefined
  if (before === 'codex' || client?.name === CODEX_CLIENT) return 'codex'
  return capability(params, UI) ? 'antigravity' : undefined
}

/** Whether a client can name the folders it works in, as MCP's `roots` says. */
export const offersRoots = (params: unknown): boolean => {
  const roots = (((params as Message | undefined)?.capabilities ?? {}) as Message).roots
  return typeof roots === 'object' && roots !== null && !Array.isArray(roots)
}

/** Whether a Codex client can show pages: the app can, the command line can't. */
export function showsPages(params: unknown): boolean {
  const types = (capability(params, PAGES) as Message | undefined)?.mimeTypes
  return Array.isArray(types) && types.includes(RESOURCE_MIME_TYPE)
}

/** The name a client gives itself in its `initialize`. */
export function clientName(params: unknown): string | undefined {
  const name = ((params as Message | undefined)?.clientInfo as Message | undefined)?.name
  return typeof name === 'string' ? name : undefined
}

/** The version a client gives itself in its `initialize`. */
export function clientVersion(params: unknown): string | undefined {
  const version = ((params as Message | undefined)?.clientInfo as Message | undefined)?.version
  return typeof version === 'string' ? version : undefined
}

export function send(socket: Socket, message: Control | Message): void {
  socket.write(`${JSON.stringify(message)}\n`)
}

/** Calls `each` with every whole line the stream brings, blank ones left out. */
export function onLines(stream: NodeJS.ReadableStream, each: (line: string) => unknown): void {
  let rest = ''
  stream.setEncoding('utf8')
  stream.on('data', (chunk: string) => {
    if (!chunk.includes('\n')) {
      rest += chunk
      return
    }
    const lines = (rest + chunk).split('\n')
    rest = lines.pop() as string
    for (const line of lines) if (line.trim()) each(line)
  })
}

const isRecord = (v: unknown): v is Message => typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * Custom MCP Transport over Brigade's newline-framed IPC socket.
 * Preserves socket write-flush commit semantics (brigade-service C51) and
 * forwards raw `_meta` values (including malformed non-object `_meta` for Codex
 * refusal checks) without allowing SDK JSON-RPC framing to drop them silently.
 */
export class BrigadeTransport implements Transport {
  onmessage?: Transport['onmessage']
  onerror?: (error: Error) => void
  onclose?: () => void
  sessionId?: string

  private readonly socket: Pick<Socket, 'write'>
  private readonly onWritten?: (message: Message, isWritten: boolean) => void
  private readonly rawMetaById = new Map<unknown, unknown>()
  private closed = false

  constructor(socket: Pick<Socket, 'write'>, options?: { onWritten?: (message: Message, isWritten: boolean) => void }) {
    this.socket = socket
    this.onWritten = options?.onWritten
  }

  async start(): Promise<void> {}

  /** Also sends what the SDK's own types leave out, as an error answer with a null id. */
  send(message: JsonRpcMessage | Message, _options?: TransportSendOptions): Promise<void> {
    if (this.closed) {
      this.onWritten?.(message, false)
      return Promise.resolve()
    }
    return new Promise(resolve => {
      this.socket.write(`${JSON.stringify(message)}\n`, problem => {
        this.onWritten?.(message, !problem)
        resolve()
      })
    })
  }

  /** Hands an incoming parsed JSON-RPC object (post `brigade:` control interception) to the MCP Server. */
  receive(message: Message): void {
    if (this.closed) return
    let wireMessage = message
    if (isRecord(message.params)) {
      if ('_meta' in message.params) {
        if (message.id !== undefined) this.rawMetaById.set(message.id, message.params._meta)
        if (!isRecord(message.params._meta)) {
          const params = { ...message.params }
          delete params._meta
          wireMessage = { ...message, params }
        }
      }
    } else if (message.params === null) {
      const rest = { ...message }
      delete rest.params
      wireMessage = rest
    }
    // The SDK's Protocol sorts what it is given and answers what it cannot take.
    this.onmessage?.(wireMessage as JsonRpcMessage)
  }

  /** Consumes the raw `_meta` value received on request `id`, if any. */
  takeRawMeta(id: unknown): unknown {
    if (!this.rawMetaById.has(id)) return undefined
    const meta = this.rawMetaById.get(id)
    this.rawMetaById.delete(id)
    return meta
  }

  /** Discards any stashed raw `_meta` if a request was cancelled before handling. */
  dropRawMeta(id: unknown): void {
    this.rawMetaById.delete(id)
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    this.rawMetaById.clear()
    this.onclose?.()
  }
}
