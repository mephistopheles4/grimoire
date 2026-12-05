// A client of the Language Server Protocol, as small as the code tools need: one
// server as a child process, JSON-RPC messages with a length header on its
// standard input and output.

import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { envFor } from './claude.ts'
import { isLocal, onLocalFiles } from './local-files.ts'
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
}

type Message = { id?: number | string; method?: string; params?: unknown; result?: unknown; error?: { message?: string } }

/** A server that does not answer one request for this long hangs, and is ended. */
const HUNG_MS = 5 * 60000

/** Throws when the system can't run the program, or calls `ended`: that differs by the problem. */
export function startClient({ command: [program, ...args], folder, configuration, ended }: ClientOptions): Client {
  // It leads a process group of its own, so that the programs it starts can be ended with it.
  const child = spawn(program, args, { cwd: folder, env: { ...process.env, ...envFor(), ...onLocalFiles(process.env) }, stdio: 'pipe', windowsHide: true, detached: process.platform !== 'win32' })
  const withErrors = errorsOf(child)
  const waiting = new Map<number, { done: (result: unknown) => void; failed: (problem: NoAnswer) => void; timer: NodeJS.Timeout }>()
  let id = 0
  let hasEnded = false
  let rest = Buffer.alloc(0)

  function write(message: Message): void {
    const body = JSON.stringify({ jsonrpc: '2.0', ...message })
    if (!hasEnded) child.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`)
  }

  function end(problem?: unknown): void {
    if (hasEnded) return
    hasEnded = true
    // A program it started that hangs, such as tsserver, does not see it end. On
    // Windows such a program was measured to end with it.
    if (child.pid !== undefined) endGroup(child.pid)
    child.kill('SIGKILL')
    for (const { failed, timer } of waiting.values()) {
      clearTimeout(timer)
      failed(new NoAnswer('ended', 'The language server has ended.'))
    }
    waiting.clear()
    if (problem) ended(withErrors(problem))
  }

  // Of what a server asks its client, only its settings get an answer. An edit it
  // wants to make by itself gets none, so it makes none.
  function answer({ id: theirs, method, params }: Message): void {
    const items = method === 'workspace/configuration' ? (params as { items: { section?: string }[] }).items : undefined
    write({ id: theirs, result: items ? items.map(({ section }) => configuration[section ?? ''] ?? null) : null })
  }

  function take(message: Message): void {
    if (message.method !== undefined) {
      if (message.id !== undefined) answer(message)
      return
    }
    const asked = waiting.get(message.id as number)
    if (!asked) return
    waiting.delete(message.id as number)
    clearTimeout(asked.timer)
    if (message.error) asked.failed(new NoAnswer('refused', String(message.error.message)))
    else asked.done(message.result)
  }

  child.stdout.on('data', (chunk: Buffer) => {
    try {
      rest = Buffer.concat([rest, chunk])
      for (;;) {
        const head = rest.indexOf('\r\n\r\n')
        if (head < 0) return
        const length = /^Content-Length: *(\d+)/im.exec(rest.toString('latin1', 0, head))
        if (!length) throw new Error('A message with no length.')
        const start = head + 4
        const stop = start + Number(length[1])
        if (rest.length < stop) return
        const body = rest.toString('utf8', start, stop)
        rest = rest.subarray(stop)
        take(JSON.parse(body))
      }
    } catch (problem) {
      // Past one broken message nothing can be read.
      end(problem)
    }
  })
  child.stdin.on('error', () => {})
  child.on('error', end)
  child.on('close', code => end(Object.assign(new Error('It ended by itself.'), { code })))

  return {
    ask: (method, params) =>
      new Promise((done, failed) => {
        if (hasEnded) return failed(new NoAnswer('ended', 'The language server has ended.'))
        const timer = setTimeout(() => end(new NoAnswer('ended', 'The language server hangs.')), HUNG_MS)
        waiting.set(++id, { done, failed, timer })
        write({ id, method, params })
      }),
    tell: (method, params) => write({ method, params }),
    stop: () => end(),
  }
}
