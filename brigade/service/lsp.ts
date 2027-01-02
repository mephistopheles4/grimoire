// A client of the Language Server Protocol, as small as the code tools need: one
// server as a child process, and vscode-jsonrpc's messages with a length header on
// its standard input and output.

import { fileURLToPath } from 'node:url'
import { isLocal, onLocalFiles } from './local-files.ts'
import type { JsonRpcModule } from './mcp-types.ts'
import { errorsOf, PROCESSES } from './processes.ts'
import type { Processes } from './processes.ts'

export type Position = { line: number; character: number }
export type Range = { start: Position; end: Position }
export type Location = { uri: string; range: Range }

/** The local path that a language server's answer names. */
export function pathOf(uri: string): string | undefined {
  try {
    const path = fileURLToPath(uri)
    return isLocal(path) ? path : undefined
  } catch {
    return undefined
  }
}

/** Why a request has no answer: the server refused it, or the server ended. */
export class NoAnswer extends Error {
  readonly why: 'refused' | 'ended'
  constructor(why: 'refused' | 'ended', detail: string) {
    super(detail)
    this.why = why
  }
}

export type Client = {
  ask(method: string, params: object): Promise<unknown>
  tell(method: string, params: object): void
  stop(): void
}

export type ClientOptions = {
  /** The server's program, by absolute path, and its arguments. */
  command: string[]
  /** Its working folder. */
  folder: string
  /** What it gets when it asks for a section of the settings. */
  configuration: { [section: string]: object }
  /** Called once, when the server has ended by itself. */
  ended: (problem: unknown) => void
  /** The pinned vscode-jsonrpc, from the service's runtime packages. */
  rpc: JsonRpcModule
  /** What starts the server's program and ends its group. A test gives its own. */
  processes?: Pick<Processes, 'open' | 'endGroup'>
}

/** A server that does not answer one request for this long hangs, and is ended. */
const HUNG_MS = 5 * 60000

/** Throws when the system can't run the program, or calls `ended`: that differs by the problem. */
export function startClient({ command: [program, ...args], folder, configuration, ended, rpc, processes = PROCESSES }: ClientOptions): Client {
  // It leads a process group of its own, so that the programs it starts can be ended with it.
  const child = processes.open(program, args, { cwd: folder, env: { ...process.env, ...onLocalFiles(process.env) } })
  const withErrors = errorsOf(child)
  const reader = new rpc.StreamMessageReader(child.stdout)
  const connection = rpc.createMessageConnection(reader, new rpc.StreamMessageWriter(child.stdin))
  let hasEnded = false

  function end(problem?: unknown): void {
    if (hasEnded) return
    hasEnded = true
    // A program it started that hangs, such as tsserver, does not see it end. On
    // Windows such a program was measured to end with it.
    if (child.pid !== undefined) processes.endGroup(child.pid)
    child.kill('SIGKILL')
    // Every request still waiting fails, as one the server never answered.
    connection.dispose()
    if (problem) ended(withErrors(problem))
  }

  // Of what a server asks its client, only its settings get an answer. An edit it
  // wants to make by itself gets none, so it makes none. The rest, such as the
  // registrations that the dynamic capabilities of `initialize` invite, are
  // taken with no answer, where the library's own would be an error.
  connection.onRequest('workspace/configuration', params => (params as { items: { section?: string }[] }).items.map(({ section }) => configuration[section ?? ''] ?? null))
  connection.onRequest(() => null)
  // The library reads on past a broken message; nothing after one can be trusted.
  reader.onError(problem => end(problem))
  child.on('error', end)
  child.on('close', code => end(Object.assign(new Error('It ended by itself.'), { code })))
  connection.listen()

  return {
    async ask(method, params) {
      const timer = setTimeout(() => end(new NoAnswer('ended', 'The language server hangs.')), HUNG_MS)
      try {
        return await connection.sendRequest(method, params)
      } catch (problem) {
        // A refusal is the server's own error answer. Anything else, a closed or
        // disposed connection or a message that could not be written, means it has gone.
        const isRefusal = !hasEnded && problem instanceof rpc.ResponseError && problem.code !== rpc.ErrorCodes.MessageWriteError
        throw isRefusal ? new NoAnswer('refused', String(problem.message)) : new NoAnswer('ended', 'The language server has ended.')
      } finally {
        clearTimeout(timer)
      }
    },
    tell(method, params) {
      try {
        connection.sendNotification(method, params).catch(() => {})
      } catch {
        // It has ended, or its output has closed and its end is on the way.
      }
    },
    stop: () => end(),
  }
}
