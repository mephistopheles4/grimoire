// What crosses the pipe: one JSON value a line. A line with a `brigade` key is
// the shim and the service talking to each other; any other line is a JSON-RPC
// message the shim passes on as it came.
//
//   shim     hello    { version, folder, member? }   once, first
//   service  welcome  { version, key }               the answer to hello
//   shim     account  { digest }                     its session's account, made with that key (./account.ts)
//   shim     client   { ui, name? }                  whether its client can show the Brigade panel, and its name, said at each connection
//   shim     restart  {}                             the shim is newer
//   service  waits    {}                             a member lives; the restart waits
//   service  bye      {}                             to every shim, when it ends for a restart
//
// A service meets shims of later versions and a shim meets services of earlier
// ones, so these seven keep their meaning across versions.

import type { Socket } from 'node:net'

/** An app whose calls say which of its conversations they come from. */
export type Host = 'antigravity' | 'codex'

export type Control = { brigade: 'hello' | 'welcome' | 'account' | 'client' | 'restart' | 'waits' | 'bye'; version?: string; key?: string; digest?: string; folder?: string; member?: string; ui?: boolean; name?: string }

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

const UI = 'com.google.antigravity/ui'

/** Whether a client says in its `initialize` that it can show the Brigade panel, in either place it may say so. */
export function showsPanel(params: unknown): boolean {
  const capabilities = ((params as Message | undefined)?.capabilities ?? {}) as Message
  return Boolean(capabilities[UI] ?? (capabilities.extensions as Message | undefined)?.[UI])
}

/** The name a client gives itself in its `initialize`. */
export function clientName(params: unknown): string | undefined {
  const name = ((params as Message | undefined)?.clientInfo as Message | undefined)?.name
  return typeof name === 'string' ? name : undefined
}

export function send(socket: Socket, message: Control | Message): void {
  socket.write(`${JSON.stringify(message)}\n`)
}

/** Calls `each` with every whole line the stream brings, blank ones left out, and `over` instead for one that grows past `max` characters. */
export function onLines(stream: NodeJS.ReadableStream, each: (line: string) => unknown, limit?: { max: number; over(): void }): void {
  let rest = ''
  stream.setEncoding('utf8')
  stream.on('data', (chunk: string) => {
    if (limit && rest.length + chunk.length > limit.max) {
      rest = ''
      return limit.over()
    }
    if (!chunk.includes('\n')) {
      rest += chunk
      return
    }
    const lines = (rest + chunk).split('\n')
    rest = lines.pop() as string
    for (const line of lines) if (line.trim()) each(line)
  })
}
