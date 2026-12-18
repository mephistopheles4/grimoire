// A client of the Language Server Protocol, as small as the code tools need: one
// server as a child process, and vscode-jsonrpc's messages with a length header on
// its standard input and output.

import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { envFor } from './acp.ts'
import { isLocal, onLocalFiles } from './local-files.ts'
import type { JsonRpcModule } from './mcp-types.ts'
import { endGroup, errorsOf } from './processes.ts'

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
}

/** A server that does not answer one request for this long hangs, and is ended. */
const HUNG_MS = 5 * 60000

const hasEndedNote = () => new NoAnswer('ended', 'The language server has ended.')

/** Throws when the system can't run the program, or calls `ended`: that differs by the problem. */
export function startClient({ command: [program, ...args], folder, configuration, ended, rpc }: ClientOptions): Client {
  // It leads a process group of its own, so that the programs it starts can be ended with it.
  const child = spawn(program, args, { cwd: folder, env: { ...process.env, ...envFor(), ...onLocalFiles(process.env) }, stdio: 'pipe', windowsHide: true, detached: process.platform !== 'win32' })
  const withErrors = errorsOf(child)
  const reader = new rpc.StreamMessageReader(child.stdout)
  const connection = rpc.createMessageConnection(reader, new rpc.StreamMessageWriter(child.stdin))
  const timers = new Set<NodeJS.Timeout>()
  let hasEnded = false

  function end(problem?: unknown): void {
    if (hasEnded) return
    hasEnded = true
    // A program it started that hangs, such as tsserver, does not see it end. On
    // Windows such a program was measured to end with it.
    if (child.pid !== undefined) endGroup(child.pid)
    child.kill('SIGKILL')
    for (const timer of timers) clearTimeout(timer)
    timers.clear()
    // Every request still waiting fails, as one the server never answered.
    connection.dispose()
    if (problem) ended(withErrors(problem))
  }

  // Of what a server asks its client, only its settings get an answer. An edit it
  // wants to make by itself gets none, so it makes none.
  connection.onRequest('workspace/configuration', params => (params as { items: { section?: string }[] }).items.map(({ section }) => configuration[section ?? ''] ?? null))
  connection.onRequest(() => null)
  // Past one broken message nothing can be read.
  reader.onError(problem => end(problem))
  child.stdin.on('error', () => {})
  child.on('error', end)
  child.on('close', code => end(Object.assign(new Error('It ended by itself.'), { code })))
  connection.listen()

  /** A refusal is the server's own error answer; anything else means it has gone. */
  const why = (problem: unknown) =>
    !hasEnded && problem instanceof rpc.ResponseError && problem.code !== rpc.ErrorCodes.MessageWriteError ? new NoAnswer('refused', String(problem.message)) : hasEndedNote()

  return {
    ask: (method, params) =>
      new Promise((done, failed) => {
        if (hasEnded) return failed(hasEndedNote())
        const timer = setTimeout(() => end(new NoAnswer('ended', 'The language server hangs.')), HUNG_MS)
        timers.add(timer)
        const settle = () => {
          clearTimeout(timer)
          timers.delete(timer)
        }
        let answer: Promise<unknown>
        try {
          answer = connection.sendRequest(method, params)
        } catch {
          // Its output has closed and its end is on the way.
          settle()
          return failed(hasEndedNote())
        }
        answer.then(
          result => (settle(), done(result)),
          problem => (settle(), failed(why(problem))),
        )
      }),
    tell: (method, params) => {
      if (hasEnded) return
      try {
        connection.sendNotification(method, params).catch(() => {})
      } catch {
        // Its output has closed and its end is on the way.
      }
    },
    stop: () => end(),
  }
}
