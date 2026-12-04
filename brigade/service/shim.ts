// The shim: the MCP server a harness starts over standard input and output
// (docs/spec/0017-brigade-service.md, S3.2, S3.3 and S3.14). It passes each
// message to the one Brigade service and each answer back, and starts the service
// when none answers.

import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import net from 'node:net'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { NO_SERVICE } from '../start-run.ts'
import { accountDigest } from './account.ts'
import { MEMBER_VARIABLE, ownPlace, VERSION } from './names.ts'
import type { Place } from './names.ts'
import { hostOf, onLines, parse, send, showsPages } from './wire.ts'
import type { Host } from './wire.ts'
import { REFUSALS } from './words.ts'

export type ShimOptions = {
  /** The member this shim serves, when a start gave it one. */
  member?: string
  /** The app that started it, when its registration says so. */
  host?: Host
  place?: Place
  version?: string
}

/** No member's id, so the service lets a caller that brings it do nothing. */
const TWO_IDS = 'two ids'

/**
 * What the entry file gives the shim: Codex as its host from `--host=codex`, which a
 * registration there has, and the member id from `--member=<id>` or from the environment.
 * Antigravity starts an installed plugin's shim in a member's session too, with no flag and in
 * the plugin's data folder, so there only the environment says whose it is.
 */
export function ownOptions(args: string[], env: NodeJS.ProcessEnv): ShimOptions {
  const flag = '--member='
  const given = args.find(arg => arg.startsWith(flag))?.slice(flag.length)
  const inherited = env[MEMBER_VARIABLE]
  return {
    member: given !== undefined && inherited !== undefined && given !== inherited ? TWO_IDS : (given ?? inherited),
    ...(args.includes('--host=codex') ? { host: 'codex' } : {}),
  }
}

const MAIN = join(import.meta.dirname, 'main.ts')

/** How long the shim tries to reach a service before it answers with an error. */
const PATIENCE_MS = 20000
/** How long a service gets to answer a hello. */
const GREETING_MS = 5000
/** How long a started service gets before the shim starts another. If both run, the one without the pipe exits. */
const START_AGAIN_MS = 5000
const RETRY_MS = 50

const CUT_OFF = 'The Brigade service ended before it answered. The call may or may not have run.'

/** Whether version `a` is newer than `b`. Text that is no version is never newer, nor older. */
export function isNewer(a: unknown, b: unknown): boolean {
  const [left, right] = [a, b].map(v => /^(\d+)\.(\d+)\.(\d+)$/.exec(String(v))?.slice(1).map(Number))
  if (!left || !right) return false
  const i = left.findIndex((part, at) => part !== right[at])
  return i >= 0 && left[i] > right[i]
}

// A launcher starts the service and exits at once, so the service is nobody's
// child: a harness that ends a session by killing its process tree does not
// reach it. `detached` alone does not give that on Windows. The service's working
// folder is its own, because a process holds its working folder open there and
// the shim's may be a worktree.
function launch(place: Place): void {
  mkdirSync(place.folder, { recursive: true })
  const child = spawn(process.execPath, [MAIN, 'launch', place.folder, place.address], { cwd: place.folder, detached: true, stdio: 'ignore', windowsHide: true })
  child.on('error', () => {})
  child.unref()
}

/** Serves one harness session. Settles when the harness closes standard input. */
export function runShim({ member, host, place = ownPlace(), version = VERSION }: ShimOptions): Promise<void> {
  /** What the harness sent and no service has been given yet. */
  let queue: string[] = []
  /** The ids of the requests with no answer yet. */
  const open = new Set<unknown>()
  let service: net.Socket | undefined
  let connecting = false
  let restartAsked = false
  /** The harness can show pages, as it said once. Each service this shim reaches has to hear it, and the host. */
  let page = false
  /** The service it reached last has no rule for Codex, so a helper agent would pass for its chat there. */
  let isOlder = false

  const say = (line: string) => process.stdout.write(`${line}\n`)
  const failAll = (text: string) => {
    for (const id of open) say(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32000, message: text } }))
    open.clear()
  }

  function fromHarness(line: string): void {
    const message = parse(line)
    if (message?.id !== undefined && message.method !== undefined) open.add(message.id)
    if (message?.method === 'initialize') {
      host = hostOf(message.params, host)
      page = showsPages(message.params)
    }
    queue.push(line)
    void pass()
  }

  async function pass(): Promise<void> {
    if (!service && !connecting) {
      connecting = true
      try {
        service = await reach()
      } catch {
        // The data folder cannot be made, say: the same as a service that did not start.
      }
      connecting = false
      if (!service) {
        queue = []
        failAll(NO_SERVICE)
      }
    }
    if (!service) return
    for (const line of queue) if (!refuses(line)) service.write(`${line}\n`)
    queue = []
  }

  // Answers a tool call of a Codex lead itself, when the service could not tell whose it is.
  function refuses(line: string): boolean {
    if (host !== 'codex' || member !== undefined || !isOlder) return false
    const message = parse(line)
    if (message?.method !== 'tools/call') return false
    if (open.delete(message.id)) say(JSON.stringify({ jsonrpc: '2.0', id: message.id, result: { content: [{ type: 'text', text: `Refused: ${REFUSALS.olderService}.` }], isError: true } }))
    return true
  }

  // Connects, and starts a service when none answers.
  async function reach(): Promise<net.Socket | undefined> {
    let started = 0
    for (const deadline = Date.now() + PATIENCE_MS; Date.now() < deadline; await sleep(RETRY_MS)) {
      const socket = await greet()
      if (socket) return socket
      if (Date.now() - started > START_AGAIN_MS) {
        started = Date.now()
        launch(place)
      }
    }
    return undefined
  }

  // One try: connect, say hello, and ask an older service to restart. Answers
  // the connection, or undefined when nobody answered or the service is ending.
  function greet(): Promise<net.Socket | undefined> {
    return new Promise(resolve => {
      const socket = net.connect(place.address)
      let settled = false
      let ended = false
      const settle = (reached: boolean) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        if (!reached) socket.destroy()
        resolve(reached ? socket : undefined)
      }
      const timer = setTimeout(() => settle(false), GREETING_MS)
      socket.on('connect', () => send(socket, { brigade: 'hello', version, folder: process.cwd(), ...(member ? { member } : {}) }))
      socket.on('error', () => {})
      socket.on('close', () => {
        if (settled && service === socket) lost(ended)
        settle(false)
      })
      onLines(socket, line => {
        const message = parse(line)
        if (message?.brigade === 'welcome') {
          // An older service has no key and checks no account.
          if (typeof message.key === 'string') send(socket, { brigade: 'account', digest: accountDigest(message.key, process.env) })
          // An older service goes by `ui` alone, and would offer Codex Antigravity's panel.
          if (host === 'codex') send(socket, { brigade: 'client', ui: false, host, page })
          else if (host) send(socket, { brigade: 'client', ui: true })
          isOlder = !(Array.isArray(message.hosts) && message.hosts.includes('codex'))
          restartAsked = isNewer(version, message.version)
          if (restartAsked) send(socket, { brigade: 'restart' })
          else settle(true)
        } else if (message?.brigade === 'waits') {
          settle(true)
        } else if (message?.brigade === 'bye') {
          ended = true
          if (!settled) settle(false)
        } else {
          if (message && message.method === undefined) open.delete(message.id)
          say(line)
        }
      })
    })
  }

  // The service went away. A request it never answered may have run, so it gets
  // an error and is not sent again. The next message reaches the next service. The
  // shim that asked for the restart connects at once, so that it starts that one.
  function lost(forRestart: boolean): void {
    service = undefined
    failAll(CUT_OFF)
    if (forRestart && restartAsked) void pass()
  }

  return new Promise(resolve => {
    process.stdin.on('end', resolve)
    process.stdin.on('error', () => resolve())
    process.stdout.on('error', () => resolve())
    onLines(process.stdin, fromHarness)
  })
}
