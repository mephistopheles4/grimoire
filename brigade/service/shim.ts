// The shim: the MCP server a harness starts over standard input and output
// (docs/spec/brigade-service/03-modules.md). It passes each
// message to the one Brigade service and each answer back, and starts the service
// when none answers.

import { spawn } from 'node:child_process'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import net from 'node:net'
import { join } from 'node:path'
import { nextRenewSecret, renewMessage } from '../pane-key.ts'
import { NO_SERVICE } from '../start-run.ts'
import { CLOCK } from './clock.ts'
import type { Clock } from './clock.ts'
import { copyPrint, isNewer, newerCopy } from './copies.ts'
import { isTestCopy, MEMBER_VARIABLE, ownPlace, VERSION, versionAt } from './names.ts'
import type { Place } from './names.ts'
import { INSTALL_MS } from './package-install.ts'
import { clientName, clientVersion, hostOf, offersRoots, onLines, parse, send, showsPages } from './wire.ts'
import type { Host } from './wire.ts'

export type ShimOptions = {
  /** The member this shim serves, when a start gave it one. */
  member?: string
  /** The app that started it, when its registration says so. */
  host?: Host
  place?: Place
  version?: string
  /** The print of this copy. Here for the tests: the shim's own `brigade` folder when not given. */
  build?: string
  /** Test hooks for deterministic stream/timing verification. */
  input?: NodeJS.ReadableStream
  output?: NodeJS.WritableStream
  patienceMs?: number
  greetingMs?: number
  startAgainMs?: number
  prepareMs?: number
  clock?: Clock
  /** Settles when the launcher has ended. One that answers nothing counts as ended at once. */
  launch?: (place: Place, main: string) => unknown
  onPreparing?: () => void
}

/**
 * What the entry file gives the shim: Codex as its host from `--host=codex`, which a
 * registration there has, and the member id from `--member=<id>` or else from the environment.
 * Antigravity starts an installed plugin's shim in a member's session too, with no flag and in
 * the plugin's data folder, so there only the environment says whose it is.
 */
export function ownOptions(args: string[], env: NodeJS.ProcessEnv): ShimOptions {
  const flag = '--member='
  return {
    member: args.find(arg => arg.startsWith(flag))?.slice(flag.length) ?? env[MEMBER_VARIABLE],
    ...(args.includes('--host=codex') ? { host: 'codex' } : {}),
  }
}

const MAIN = join(import.meta.dirname, 'main.ts')

/** The print of this copy, so that a service of the same version can tell another build (GRIM-300). None when it can't be read. */
function ownBuild(): string | undefined {
  try {
    return copyPrint(join(import.meta.dirname, '..'))
  } catch {
    return undefined
  }
}

/** How long the shim tries to reach a service before it answers with an error. */
const PATIENCE_MS = 20000
/** How long a service gets to answer a hello. */
const GREETING_MS = 5000
/** How long a service gets, from when its launcher ended, before the shim starts another. If both run, the one without the pipe exits. */
const START_AGAIN_MS = 5000
/** How long a launcher may run before the shim starts another: half its patience, so that the next one has the other half. */
const LAUNCHER_MS = PATIENCE_MS / 2
/** How long a shim waits while a live service reports it is preparing pinned dependencies. */
const PREPARE_MS = INSTALL_MS + GREETING_MS
const RETRY_MS = 50

class ServiceRefused extends Error {}

const CUT_OFF = 'The Brigade service ended before it answered. The call may or may not have run.\nNEXT: Look with status whether it ran, then call again if it did not.'

/** A pane key's renewal secret, and a proof's HMAC: 32 bytes as lower-case hex. */
const HEX_64 = /^[0-9a-f]{64}$/

/** Whether `mac` is the HMAC under the secret of the renewal message of `nonce` (brigade-service C30). */
function proofHolds(secret: string, nonce: unknown, mac: unknown): boolean {
  if (typeof nonce !== 'string' || typeof mac !== 'string' || !HEX_64.test(mac)) return false
  const expected = createHmac('sha256', Buffer.from(secret, 'hex')).update(renewMessage(nonce)).digest()
  return timingSafeEqual(Buffer.from(mac, 'hex'), expected)
}

// A launcher starts the service and exits, so the service is nobody's
// child: a harness that ends a session by killing its process tree does not
// reach it. `detached` alone does not give that on Windows, where the launcher also
// takes the service out of the app's job (./start-apart.ts). The service's working
// folder is its own, because a process holds its working folder open there and
// the shim's may be a worktree.
/** Settles when the launcher has ended, or did not start. */
export function launch(place: Place, main: string): Promise<void> {
  mkdirSync(place.folder, { recursive: true })
  const child = spawn(process.execPath, [main, 'launch', place.folder, place.address], { cwd: place.folder, detached: true, stdio: 'ignore', windowsHide: true })
  child.unref()
  return new Promise(resolve => {
    child.on('error', () => resolve())
    child.on('exit', () => resolve())
  })
}

/** Serves one harness session. Settles when the harness closes standard input. */
export function runShim({
  member,
  host,
  place = ownPlace(),
  version = VERSION,
  build,
  input = process.stdin,
  output = process.stdout,
  patienceMs = PATIENCE_MS,
  greetingMs = GREETING_MS,
  startAgainMs = START_AGAIN_MS,
  prepareMs = PREPARE_MS,
  clock = CLOCK,
  launch: launchFn = launch,
  onPreparing,
}: ShimOptions): Promise<void> {
  /** Read once, as an app may remove this copy while the shim runs. */
  const isTest = isTestCopy()
  /** What the harness sent and no service has been given yet. */
  let queue: string[] = []
  /** The ids of the requests with no answer yet. */
  const open = new Set<unknown>()
  let service: net.Socket | undefined
  let activeGreet: (() => void) | undefined
  let closed = false
  let connecting = false
  let restartAsked = false
  /** The connection a service that restarted on the owner's word said this shim had, for the next to give its lead back (GRIM-563). */
  let was: string | undefined
  /** Whether a service answered this shim before. */
  let hadService = false
  /** Whether the harness can show pages, its name, its version and whether it can name its folders, as it said once. Each service this shim reaches has to hear them, and the host. */
  let page = false
  let name: string | undefined
  let clientsVersion: string | undefined
  let roots = false
  /** The pane key's renewal secret, in this process's memory only, never written anywhere (brigade-service C30). */
  let secret: string | undefined

  const say = (line: string) => output.write(`${line}\n`)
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
      name = clientName(message.params)
      clientsVersion = clientVersion(message.params)
      roots = offersRoots(message.params)
    }
    queue.push(line)
    void pass()
  }

  async function pass(): Promise<void> {
    let refusedReason: string | undefined
    if (!service && !connecting && !closed) {
      connecting = true
      try {
        service = await reach()
      } catch (problem) {
        if (problem instanceof ServiceRefused) refusedReason = problem.message
        // Otherwise the data folder cannot be made, say: the same as a service that did not start.
      }
      connecting = false
      if (!service) {
        queue = []
        failAll(refusedReason ?? NO_SERVICE)
      }
    }
    if (!service) return
    if (closed) {
      service.destroy()
      service = undefined
      return
    }
    for (const line of queue) service.write(`${line}\n`)
    queue = []
  }

  // Connects, and starts a service when none answers: that of the newest installed copy, so that an older copy brings
  // back no older service (GRIM-227). If that one does not answer in time, this copy's own. A test copy starts its own alone.
  async function reach(): Promise<net.Socket | undefined> {
    /** When the next launcher may start, and the one that the shim waits for now. */
    let nextStart = -Infinity
    let current: object | undefined
    let isFirstStart = true
    for (let deadline = clock.now() + patienceMs; !closed && clock.now() < deadline; await clock.sleep(RETRY_MS)) {
      let preparing = false
      const socket = await greet(() => {
        preparing = true
        onPreparing?.()
      })
      if (socket) return socket
      if (closed) return undefined
      if (preparing) {
        deadline = Math.max(deadline, clock.now() + patienceMs)
        nextStart = -Infinity
        current = undefined
        continue
      }
      if (clock.now() > nextStart) {
        nextStart = clock.now() + LAUNCHER_MS
        const mine = (current = {})
        const ended = () => {
          if (current === mine) nextStart = clock.now() + startAgainMs
        }
        void Promise.resolve(launchFn(place, (isFirstStart && !isTest && newerCopy(versionAt())?.main) || MAIN)).then(ended, ended)
        isFirstStart = false
      }
    }
    return undefined
  }

  // One try: connect, say hello, and ask an older service to restart. Answers
  // the connection, or undefined when nobody answered or the service is ending.
  function greet(markPreparing: () => void): Promise<net.Socket | undefined> {
    return new Promise((resolve, reject) => {
      const socket = net.connect(place.address)
      let settled = false
      let ended = false
      // brigade-service C30: only a first connection takes a secret from the service; a reconnect answers one check,
      // and after a yes works out the next secret itself, so a stand-in on the pipe can plant none.
      const isFirst = !hadService
      let isCheckAnswered = false
      const settle = (reached: boolean) => {
        if (settled) return
        settled = true
        if (activeGreet === cancelGreet) activeGreet = undefined
        clearTimeout(timer)
        if (!reached) socket.destroy()
        if (reached) hadService = true
        resolve(reached ? socket : undefined)
      }
      const cancelGreet = () => settle(false)
      activeGreet = cancelGreet
      let timer = setTimeout(() => settle(false), greetingMs)
      // `paneKey`: this copy's mod asks for the pane's key as it loads; `again`: a service served this
      // session before, so the mod asked it already and will not again (brigade-service C29). `renews`: this
      // shim takes the renewal's lines; `canRenew`: it holds a secret, which the hello never carries (brigade-service C30).
      socket.on('connect', () => {
        build ??= ownBuild() ?? ''
        send(socket, { brigade: 'hello', version, folder: process.cwd(), paneKey: 1, renews: 1, ...(hadService ? { again: true, ...(secret ? { canRenew: true } : {}) } : {}), ...(member ? { member } : {}), ...(build ? { build } : {}), ...(was ? { was } : {}) })
      })
      socket.on('error', () => {})
      socket.on('close', () => {
        if (settled && service === socket) lost(ended)
        settle(false)
      })
      onLines(socket, line => {
        const message = parse(line)
        if (message?.brigade === 'preparing') {
          markPreparing()
          clearTimeout(timer)
          timer = setTimeout(() => settle(false), prepareMs)
        } else if (message?.brigade === 'refused') {
          if (settled) return
          settled = true
          if (activeGreet === cancelGreet) activeGreet = undefined
          clearTimeout(timer)
          socket.destroy()
          const why = typeof message.message === 'string' && message.message ? message.message : NO_SERVICE
          reject(new ServiceRefused(why))
        } else if (message?.brigade === 'welcome') {
          const more = { ...(clientsVersion ? { clientVersion: clientsVersion } : {}), ...(roots ? { roots } : {}) }
          // An older service goes by `ui` alone, and would offer Codex Antigravity's panel.
          if (host === 'codex') send(socket, { brigade: 'client', ui: false, host, page, ...more })
          else if (host || name !== undefined) send(socket, { brigade: 'client', ui: host === 'antigravity', ...(page ? { page } : {}), name, ...more })
          restartAsked = isNewer(version, message.version)
          if (restartAsked) send(socket, { brigade: 'restart', version })
          else settle(true)
        } else if (message?.brigade === 'waits') {
          settle(true)
        } else if (message?.brigade === 'renew') {
          // Never passed on. `null` forgets the secret at any time; a new one is taken on a first connection only.
          if (message.secret === null) secret = undefined
          else if (isFirst && typeof message.secret === 'string' && HEX_64.test(message.secret)) secret = message.secret
        } else if (message?.brigade === 'check') {
          const ok = !isCheckAnswered && secret !== undefined && proofHolds(secret, message.nonce, message.mac)
          isCheckAnswered = true
          if (ok && secret !== undefined) secret = nextRenewSecret(secret, message.nonce as string)
          send(socket, { brigade: 'checked', ok })
        } else if (message?.brigade === 'bye') {
          ended = true
          if (typeof message.was === 'string') was = message.was
          // This lead confirmed a restart from its own copy, another build of the same version: it starts the next service (GRIM-300).
          if (message.start === true) restartAsked = true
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
    const finish = () => {
      if (closed) return
      closed = true
      activeGreet?.()
      service?.destroy()
      service = undefined
      resolve()
    }
    input.on('end', finish)
    input.on('error', finish)
    output.on('error', finish)
    onLines(input, fromHarness)
  })
}
