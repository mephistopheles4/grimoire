// One short talk with the installed `codex app-server`: it is started from the service's folder, asked, and ended. It starts
// no thread. The usage read (./usage.ts) and the list of recent chats (./recent-chats.ts) ask through it.

import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { VERSION } from './names.ts'
import { PLATFORM } from './ports.ts'
import { endGroup, killTree } from './processes.ts'
import { onLines, parse } from './wire.ts'
import type { Message } from './wire.ts'

/** The app server's fixed arguments: a read-only sandbox that asks for nothing. */
const ARGS = ['-s', 'read-only', '-a', 'never', 'app-server']
const TIMEOUT_MS = 15000

/** Sends one request and gives its answer. One that never comes leaves this pending, and the talk ends without it. */
export type CodexRequest = (method: string, params: object) => Promise<Message>

/**
 * What `ask` comes to once Codex has answered the handshake, or undefined when the program can't be started, refuses, ends,
 * writes over `maxBytes`, takes over 15 seconds or `signal` comes. It settles once the program and all it started are ended.
 * On Windows, when the program ends by itself, what it started keeps running: the program's id no longer leads to it.
 */
export function askCodex<T>({ program, folder, maxBytes, signal }: { program: readonly string[]; folder: string; maxBytes: number; signal?: AbortSignal }, ask: (request: CodexRequest) => Promise<T | undefined>): Promise<T | undefined> {
  if (signal?.aborted) return Promise.resolve(undefined)
  return new Promise(resolve => {
    const [file, ...first] = program as [string, ...string[]]
    let child: ChildProcess
    try {
      child = spawn(file, [...first, ...ARGS], { cwd: folder, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, detached: PLATFORM === 'posix' })
    } catch {
      return resolve(undefined)
    }
    let isDone = false
    const finish = (value?: T) => {
      if (isDone) return
      isDone = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      // Its input stays open until the tree is ended: a program that ends by itself first would leave behind what it started.
      if (child.pid !== undefined && child.exitCode === null) {
        void killTree(child.pid).catch(() => undefined).then(() => {
          child.stdin?.destroy()
          resolve(value)
        })
      } else {
        child.stdin?.destroy()
        resolve(value)
      }
    }
    const onAbort = () => finish()
    const timer = setTimeout(finish, TIMEOUT_MS)
    signal?.addEventListener('abort', onAbort, { once: true })
    const waiting = new Map<unknown, (answer: Message) => void>()
    let id = 0
    const send = (message: object) => !isDone && child.stdin?.write(`${JSON.stringify(message)}\n`)
    const request: CodexRequest = (method, params) =>
      new Promise(answered => {
        waiting.set(++id, answered)
        send({ id, method, params })
      })
    child.on('error', () => finish())
    child.on('exit', () => {
      if (child.pid !== undefined) endGroup(child.pid)
      finish()
    })
    child.stdin?.on('error', () => finish())
    let bytes = 0
    child.stdout!.on('data', (chunk: string) => (bytes += Buffer.byteLength(chunk)) > maxBytes && finish())
    onLines(child.stdout!, line => {
      const message = parse(line)
      const answered = message && waiting.get(message.id)
      if (!answered) return
      waiting.delete(message.id)
      answered(message)
    })
    const talk = async () => {
      const greeted = await request('initialize', { clientInfo: { name: 'brigade', version: VERSION } })
      if (!greeted.result) return undefined
      send({ method: 'initialized' })
      return ask(request)
    }
    talk().then(finish, () => finish())
  })
}
