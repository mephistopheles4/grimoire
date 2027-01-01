// Talks with the installed `codex app-server`, which is started from the service's folder, asked, and ended. None starts a
// thread. The usage read (./usage.ts) and the list of recent chats (./recent-chats.ts) have one short talk each, and the
// reader of a lead's own chat (./codex-talk.ts) keeps one going while a page reads.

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
/** Why a talk ended: `big` when the program wrote over the limit, `gone` for anything else. */
type Why = 'big' | 'gone'
type Talk = {
  request: CodexRequest
  /** Whether it took the handshake. Pending for one that says nothing. */
  isReady: Promise<boolean>
  over: Promise<Why>
  /** Ends the program and all it started, and settles once they are. */
  end(why?: Why): Promise<void>
}
type Start = { program: readonly string[]; folder: string; maxBytes: number }

/** Starts the program and shakes hands. `maxBytes` holds for the whole talk or, with `isEach`, for each line of it. */
function startCodex({ program, folder, maxBytes, isEach = false }: Start & { isEach?: boolean }): Talk | undefined {
  const [file, ...first] = program as [string, ...string[]]
  let child: ChildProcess
  try {
    child = spawn(file, [...first, ...ARGS], { cwd: folder, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, detached: PLATFORM === 'posix' })
  } catch {
    return undefined
  }
  let ended: Promise<void> | undefined
  let tellOver: (why: Why) => void
  const over = new Promise<Why>(resolve => (tellOver = resolve))
  const end = (why: Why = 'gone') => {
    if (ended) return ended
    tellOver(why)
    // Its input stays open until the tree is ended: a program that ends by itself first would leave behind what it started.
    const tree = child.pid !== undefined && child.exitCode === null ? killTree(child.pid).catch(() => undefined) : Promise.resolve()
    return (ended = tree.then(() => void child.stdin?.destroy()))
  }
  const waiting = new Map<unknown, (answer: Message) => void>()
  let id = 0
  const send = (message: object) => !ended && child.stdin?.write(`${JSON.stringify(message)}\n`)
  const request: CodexRequest = (method, params) =>
    new Promise(answered => {
      waiting.set(++id, answered)
      send({ id, method, params })
    })
  child.on('error', () => void end())
  child.on('exit', () => {
    if (child.pid !== undefined) endGroup(child.pid)
    void end()
  })
  child.stdin?.on('error', () => void end())
  let bytes = 0
  child.stdout!.on('data', (chunk: string) => {
    const line = isEach ? chunk.lastIndexOf('\n') : -1
    bytes = line < 0 ? bytes + Buffer.byteLength(chunk) : Buffer.byteLength(chunk.slice(line + 1))
    if (bytes > maxBytes) void end('big')
  })
  onLines(child.stdout!, line => {
    const message = parse(line)
    const answered = message && waiting.get(message.id)
    if (!answered) return
    waiting.delete(message.id)
    answered(message)
  })
  const isReady = request('initialize', { clientInfo: { name: 'brigade', version: VERSION } }).then(({ result }) => {
    if (result) send({ method: 'initialized' })
    return Boolean(result)
  })
  return { request, isReady, over, end }
}

/**
 * What `ask` comes to once Codex has answered the handshake, or undefined when the program can't be started, refuses, ends,
 * writes over `maxBytes`, takes over 15 seconds or `signal` comes. It settles once the program and all it started are ended.
 * On Windows, when the program ends by itself, what it started keeps running: the program's id no longer leads to it.
 */
export async function askCodex<T>({ signal, ...start }: Start & { signal?: AbortSignal }, ask: (request: CodexRequest) => Promise<T | undefined>): Promise<T | undefined> {
  if (signal?.aborted) return undefined
  const talk = startCodex(start)
  if (!talk) return undefined
  const stop = () => void talk.end()
  const timer = setTimeout(stop, TIMEOUT_MS)
  signal?.addEventListener('abort', stop, { once: true })
  const asked = talk.isReady.then(isReady => (isReady ? ask(talk.request) : undefined)).catch(() => undefined)
  const value = await Promise.race([asked, talk.over.then(() => undefined)])
  clearTimeout(timer)
  signal?.removeEventListener('abort', stop)
  await talk.end()
  return value
}

const IDLE_MS = 30_000
const MAX_ANSWER = 8 * 1024 * 1024

export type KeptCodex = {
  /** The answer, or why there is none: its one answer was too `big`, or the program is not there, ended, or took over 15 seconds. */
  ask(method: string, params: object): Promise<Message | Why>
  /** Settles once the program and all it started are ended. */
  close(): Promise<void>
}

/** One program for many asks. It starts at the first, ends 30 seconds after the last or when one fails, and the next ask starts it again. */
export function keepCodex({ program, folder }: { program(): readonly string[] | undefined; folder: string }): KeptCodex {
  let talk: Talk | undefined
  let isClosed = false
  let idle: NodeJS.Timeout | undefined
  /** The programs that are not ended yet. */
  const ending = new Set<Promise<void>>()

  function stop(one: Talk): void {
    if (talk === one) talk = undefined
    const ended = one.end().finally(() => ending.delete(ended))
    ending.add(ended)
  }

  function started(): Talk | undefined {
    const found = program()
    const one = found && startCodex({ program: found, folder, maxBytes: MAX_ANSWER, isEach: true })
    if (one) void one.over.then(() => stop(one))
    return one
  }

  let last: Promise<unknown> = Promise.resolve()
  async function asked(method: string, params: object): Promise<Message | Why> {
    if (isClosed) return 'gone'
    clearTimeout(idle)
    const one = (talk ??= started())
    if (!one) return 'gone'
    let late: NodeJS.Timeout | undefined
    const answer = await Promise.race([
      one.isReady.then<Message | Why>(isReady => (isReady ? one.request(method, params) : 'gone')),
      one.over,
      new Promise<'gone'>(resolve => (late = setTimeout(() => resolve('gone'), TIMEOUT_MS))),
    ])
    clearTimeout(late)
    if (typeof answer === 'string') stop(one)
    clearTimeout(idle)
    if (talk) idle = setTimeout(stop, IDLE_MS, talk).unref()
    return answer
  }

  return {
    // One at a time, so that an answer over the limit is told to the one who asked for it.
    ask(method, params) {
      const answer = last.then(() => asked(method, params))
      // Only that it ended: the answer itself is raw chat text, which would stay in memory here until the next ask.
      last = answer.then(() => undefined, () => undefined)
      return answer
    },
    async close() {
      isClosed = true
      clearTimeout(idle)
      if (talk) stop(talk)
      await Promise.all(ending)
    },
  }
}
