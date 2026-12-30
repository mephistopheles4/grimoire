// The way to a page of this computer over the person's own Tailscale network (GRIM-505): it finds the `tailscale` command,
// reads what state Tailscale is in, and keeps one route up with `tailscale serve`, in the foreground, for as long as it is
// wanted. It knows nothing of phones or of what answers at the route's end (docs/spec/incantation/03-modules.md).
//
// Nothing runs before the first `look` or `start`. It never runs `serve reset`, `off`, `--bg` or `serve status`, so it changes
// no other route. What a command prints as an error is matched to a state, and goes to no log and no page.

import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import https from 'node:https'
import { userInfo } from 'node:os'
import { posix, join, win32 } from 'node:path'
import { rootCertificates } from 'node:tls'
import { fileURLToPath } from 'node:url'
import { count, shape } from './files.ts'
import { endRecorded, isGone, killTree, run, runningAs } from './processes.ts'
import type { Ran, Running } from './processes.ts'

/** The oldest Tailscale that may carry a route: the plan of GRIM-505 (S9) has what each version before it lacks. */
export const OLDEST = [1, 104, 4] as const

/** The ports that Tailscale can open to the internet, of those a person can set. */
const FUNNEL_PORTS: readonly number[] = [8443, 10000]

export type TailscaleState =
  | 'missing' | 'signedOut' | 'stopped' | 'approval' | 'otherUser' | 'old' | 'ask' | 'enable' | 'rights'
  | 'port' | 'funnelPort' | 'starting' | 'up' | 'unseen' | 'silent' | 'refused'

export type Away = {
  state: TailscaleState
  /** This computer's Tailscale name, with `ask`, `up` and `unseen`. */
  name?: string
  /** With `enable`: Tailscale's own page, where the person allows it. */
  enable?: string
  /** With `rights`: the command to run once. */
  command?: string
}

/** The command: its program, what goes before each call's own arguments, and what a person types for it in a terminal. */
export type Command = { file: string; args: readonly string[]; typed: string }

/** A program that holds a route. `said` hears each piece of its output and errors, once `pid` is known. */
export type Held = { pid: Promise<number | undefined>; said(hear: (piece: string) => void): void; ended: Promise<void>; /** Closes its input. */ letGo(): void; kill(): void }

/** What this module asks of the system. A test on a mocked clock gives its own. */
export type System = {
  find(): Command | undefined
  /** Answers undefined when the command did not end within 5 seconds. */
  status(command: Command): Promise<Pick<Ran, 'exitCode' | 'stdout' | 'stderr'> | undefined>
  hold(command: Command, args: readonly string[]): Held
  /** Opens the page. It settles when that is over, whatever came of it. */
  visit(to: { address: string; name: string; port: number; path: string; limitMs: number }, signal: AbortSignal): Promise<void>
}

export type TailscaleOptions = {
  /** The service's state folder, where the running command is recorded. */
  folder: string
  /** The port of the route, as a phone types it. */
  port: number
  /** Hears that `away` has changed. */
  changed(): void
  system?: Partial<System>
}

export type Tailscale = {
  /**
   * Reads Tailscale's state afresh, and tries again what was refused, but no route that keeps ending. For a press, and for each turn of an open popup that
   * waits for the person: the popup says when it has waited long enough.
   */
  look(): Promise<Away>
  /** Wants a route to this port of 127.0.0.1, at the name somebody said yes to. It stays wanted until `stop`. */
  start(want: { inside: number; name: string }): void
  /** Ends the route, and settles once it is gone. */
  stop(): Promise<void>
  /** Undefined before the first look, and after `stop`. */
  away(): Away | undefined
  /** Whether a request for this path is this module's own visit. What listens at the route's end asks it before any limit. */
  arrives(path: string | undefined): boolean
}

const STATUS_MS = 5 * 1000
const MINUTE = 60 * 1000
/** Tailscale gives the first certificate one minute. */
const FIRST_VISIT_MS = 90 * 1000
const VISIT_MS = 10 * 1000
const VISITS_MS = 30 * 1000
const SOON_MS = 5 * 1000
const RARE_MS = 5 * MINUTE
const HOUR = 60 * MINUTE
/** How long a taken route may go unseen before it is started again, and after that before it is left alone. */
const UNSEEN_MS = 2 * MINUTE
/** How long before the first, the second and each later restart of a route that was up. */
const PACE_MS = [0, MINUTE, 5 * MINUTE] as const
/** Tries of a start that met Brigade's own old route, or another program's change, before the state says so. */
const QUICK_TRIES = 3
/** The least between two tries that a look asks for. */
const TRY_MS = 10 * 1000
/** How long the holder has to end its child before both are ended by their ids. */
const LETTING_GO_MS = 3000

// --- the command ---

const PLACES: { [platform: string]: readonly string[] } = {
  darwin: ['/Applications/Tailscale.app/Contents/MacOS/Tailscale', '/usr/local/bin/tailscale', '/opt/homebrew/bin/tailscale'],
  linux: ['/usr/bin/tailscale', '/usr/local/bin/tailscale', '/snap/bin/tailscale'],
}

const isProgram = (path: string): boolean => {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

/** Looks in the places that Tailscale installs to, then on `PATH`. */
export function findTailscale({ platform = process.platform as string, env = process.env, isFile = isProgram } = {}): Command | undefined {
  const isWindows = platform === 'win32'
  const paths = isWindows ? win32 : posix
  const program = isWindows ? 'tailscale.exe' : 'tailscale'
  const path = Object.entries(env).find(([name]) => (isWindows ? name.toUpperCase() : name) === 'PATH')?.[1] ?? ''
  const folders = path.split(paths.delimiter).filter(folder => paths.isAbsolute(folder))
  const onPath = folders.map(folder => paths.join(folder, program)).find(isFile)
  const places = isWindows ? [paths.join(env.ProgramFiles ?? 'C:\\Program Files', 'Tailscale', program)] : (PLACES[platform] ?? PLACES.linux)
  const file = places.find(isFile) ?? onPath
  return file === undefined ? undefined : { file, args: [], typed: onPath === undefined ? `"${file}"` : 'tailscale' }
}

/** The Mac app's program may open its window in place of an answer without this. */
const ENV = { TAILSCALE_BE_CLI: '1' }

const HOLDER = fileURLToPath(new URL('./tailscale-hold.ts', import.meta.url))

function hold({ file, args: before }: Command, args: readonly string[]): Held {
  const child = spawn(process.execPath, [HOLDER, JSON.stringify({ file, args: [...before, ...args] })], { env: { ...process.env, ...ENV }, stdio: 'pipe', windowsHide: true })
  let hear: ((piece: string) => void) | undefined
  let early = ''
  const say = (piece: string) => void (hear ? hear(piece) : (early += piece))
  child.stdin.on('error', () => {})
  const ended = new Promise<void>(done => {
    child.once('error', () => done())
    child.once('close', () => done())
  })
  const pid = new Promise<number | undefined>(done => {
    let first: string | undefined = ''
    child.stdout.setEncoding('utf8').on('data', (piece: string) => {
      if (first === undefined) return say(piece)
      first += piece
      const end = first.indexOf('\n')
      if (end < 0) return
      done(Number(first.slice(0, end)))
      say(first.slice(end + 1))
      first = undefined
    })
    void ended.then(() => done(undefined))
  })
  child.stderr.setEncoding('utf8').on('data', say)
  return {
    pid,
    ended,
    said(next) {
      hear = next
      if (early !== '') next(early)
      early = ''
    },
    letGo: () => void child.stdin.end(),
    kill: () => void child.kill('SIGKILL'),
  }
}

/**
 * Opens the page as a phone does, with Node's own list of authorities. It goes out from Tailscale's own address, so that
 * with Tailscale off it goes to no other network. `roots` is here for the tests.
 */
export function visitWith(roots: readonly string[]): System['visit'] {
  return ({ address, name, port, path, limitMs }, signal) =>
    new Promise(done => {
      const request = https.get({ host: address, localAddress: address, port, path, servername: name, headers: { host: `${name}:${port}` }, ca: [...roots], agent: false, signal: AbortSignal.any([signal, AbortSignal.timeout(limitMs)]) })
      request.on('response', response => response.resume())
      request.on('error', () => {})
      request.on('close', done)
    })
}

/** Asks the command for Tailscale's state. `timeoutMs` is here for the tests. */
export const statusWithin = (timeoutMs: number): System['status'] =>
  ({ file, args }) => run([file, ...args, 'status', '--json', '--peers=false'], { timeoutMs, env: ENV })

const REAL: System = {
  find: findTailscale,
  status: statusWithin(STATUS_MS),
  hold,
  visit: visitWith(rootCertificates),
}

// --- what Tailscale says ---

const NAME = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/

const STATES: { [state: string]: TailscaleState } = {
  NeedsLogin: 'signedOut',
  Stopped: 'stopped',
  NeedsMachineAuth: 'approval',
  InUseOtherUser: 'otherUser',
  Starting: 'starting',
  NoState: 'starting',
}

type Seen = { state: TailscaleState; isNoState?: true } | { name: string; address: string }

/** Whether this version is at least the oldest one allowed, or undefined for one that does not read. */
function isNewEnough(version: unknown): boolean | undefined {
  const parts = /^(\d+)\.(\d+)\.(\d+)/.exec(String(version))?.slice(1).map(Number)
  if (!parts) return undefined
  const at = parts.findIndex((part, i) => part !== OLDEST[i])
  return at < 0 || parts[at] > OLDEST[at]
}

/** Takes four fields of the answer and drops the rest unread, the person's e-mail included. */
function seenIn(ran: Awaited<ReturnType<System['status']>>): Seen {
  if (!ran) return { state: 'silent' }
  if (ran.exitCode !== 0) return { state: ran.stderr.includes('failed to connect to local') ? 'silent' : 'refused' }
  try {
    const { Version, BackendState, Self } = JSON.parse(ran.stdout)
    const isNew = isNewEnough(Version)
    if (!isNew) return { state: isNew === undefined ? 'refused' : 'old' }
    if (BackendState !== 'Running') return { state: Object.hasOwn(STATES, BackendState) ? STATES[BackendState] : 'refused', ...(BackendState === 'NoState' ? { isNoState: true } : {}) }
    const name = String(Self.DNSName).toLowerCase().replace(/\.$/, '')
    const addresses: string[] = Self.TailscaleIPs
    const address = addresses.find(one => one.includes('.')) ?? addresses[0]
    return NAME.test(name) && typeof address === 'string' ? { name, address } : { state: 'refused' }
  } catch {
    return { state: 'refused' }
  }
}

const TAKEN = 'Available within your tailnet:'
/** Whole, up to the white space after it: a piece of output can end inside it. */
const ENABLE = /(https:\/\/login\.tailscale\.com\/[^\s"'<>]+)\s/

/** Why the command ended, from its own words. `isBusy`: another program was changing Tailscale's routes, or it keeps them locked. */
function failureIn(words: string, { typed }: Command): Away & { isBusy?: true } {
  const enable = ENABLE.exec(words)?.[1]
  if (enable) return { state: 'enable', enable }
  if (words.includes('listener already exists for port')) return { state: 'port' }
  if (words.includes('--operator=')) {
    const { username } = userInfo()
    const account = /^[\w.-]+$/.test(username) ? username : `'${username.replaceAll("'", "'\\''")}'`
    return { state: 'rights', command: `sudo ${typed} set --operator=${account}` }
  }
  return { state: 'refused', ...(/Another client is changing the serve config|config file is locked/.test(words) ? { isBusy: true } : {}) }
}

// --- the command that runs, on disk ---

const CHILD_FILE = 'tailscale-child.json'
const isRunning = shape({ pid: v => count(v) && (v as number) > 1, startedAt: count, program: v => typeof v === 'string' && v !== '' })

/** Leaves the file when something holds it: a record of a command that has ended does no harm. */
function forget(file: string): void {
  try {
    rmSync(file, { force: true })
  } catch {
    // The next start tries again.
  }
}

/**
 * Ends the command of a service that was killed together with its holder, so that its route leads nowhere. A service calls
 * it as it starts, once no other one on this computer can have a route from the same folder. It runs no `tailscale`.
 */
export async function endLeftRoute(folder: string): Promise<void> {
  const file = join(folder, CHILD_FILE)
  let left: unknown
  try {
    left = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return
  }
  if (!isRunning(left) || await endRecorded(left as Running)) forget(file)
}

// --- the route ---

/** One run of `tailscale serve`, from its start to its end. */
type Route = {
  held: Held
  name: string
  address: string
  words: string
  /** When Tailscale took it, once it has. */
  takenAt?: number
  /** A visit came through it, once. */
  isSeen: boolean
  isVisiting: boolean
  /** Failed visits in a row. */
  fails: number
  /** It has to be started again, as soon as Tailscale runs and the pace allows. */
  isDue: boolean
  /** What a person sees while Tailscale runs. */
  view: Away
  /** The program of the command, as the system names it. */
  running: Promise<Running | 'none' | 'unknown'>
  /** Ends the visit under way. */
  over: AbortController
}

export function openTailscale({ folder, port, changed, system }: TailscaleOptions): Tailscale {
  const { find, status, hold, visit } = { ...REAL, ...system }
  const file = join(folder, CHILD_FILE)

  let want: { inside: number; name: string } | undefined
  let away: Away | undefined
  let route: Route | undefined
  /** The end of the last route, which a new start waits for. */
  let ending: Promise<void> = Promise.resolve()
  /** Goes up at each `stop`: what began before one changes nothing after it. */
  let stops = 0

  /** What the last start came to, until a route is taken. */
  let failing: Away | undefined
  let quickTries = QUICK_TRIES
  let triedAt = -Infinity
  /** Not before then is the command run again, unless somebody looks. */
  let tryAt = -Infinity
  /** The next start brings back a route that was taken. */
  let isRestart = false
  let restarts = 0
  let restartedAt = -Infinity
  /** A route that nobody saw up was started again already. */
  let hasRetriedUnseen = false
  /** Since when Tailscale does not run, and since when it says that it has no state. */
  let downSince: number | undefined
  let noStateSince: number | undefined

  /** The path of the visit under way, and who hears that it arrived. */
  let visiting: { path: string; arrived(): void } | undefined
  let isAsked = false
  let stepping: Promise<void> | undefined
  let isStepWanted = false
  let stepAlarm: NodeJS.Timeout | undefined
  let visitAlarm: NodeJS.Timeout | undefined

  function show(next: Away): void {
    if (JSON.stringify(next) === JSON.stringify(away)) return
    away = next
    changed()
  }

  function stepIn(ms: number): void {
    clearTimeout(stepAlarm)
    stepAlarm = setTimeout(() => void step(), ms).unref()
  }

  function visitIn(ms: number, mine: Route): void {
    clearTimeout(visitAlarm)
    visitAlarm = setTimeout(() => void visitNow(mine), ms).unref()
  }

  // --- its end ---

  /** Ends the command by its id, when the holder could not: killed, or stuck. Answers false when it may still run. */
  async function endLeft(mine: Route): Promise<boolean> {
    const pid = await mine.held.pid
    if (pid === undefined || isGone(pid)) return true
    const running = await mine.running
    if (typeof running === 'object') return endRecorded(running)
    if (running === 'unknown') await killTree(pid)
    return true
  }

  async function end(mine: Route): Promise<void> {
    mine.over.abort()
    mine.held.letGo()
    let late: NodeJS.Timeout | undefined
    await Promise.race([mine.held.ended, new Promise(done => (late = setTimeout(done, LETTING_GO_MS)))])
    clearTimeout(late)
    mine.held.kill()
    if (await endLeft(mine)) forget(file)
  }

  /** Takes the route down, whatever comes next. */
  function drop(): void {
    if (!route) return
    clearTimeout(visitAlarm)
    const mine = route
    route = undefined
    ending = Promise.all([ending, end(mine).catch(() => {})]).then(() => {})
  }

  // --- its start ---

  function serve(command: Command, { inside }: { inside: number }, { name, address }: { name: string; address: string }): void {
    const held = hold(command, ['serve', '--yes', '--bg=false', `--https=${port}`, `http://127.0.0.1:${inside}`])
    const mine: Route = {
      held, name, address, words: '', isSeen: false, isVisiting: false, fails: 0, isDue: false, view: failing ?? { state: 'starting' }, over: new AbortController(),
      running: held.pid.then(pid => (pid === undefined ? 'none' : runningAs(pid))),
    }
    route = mine
    triedAt = Date.now()
    if (isRestart) {
      restarts++
      restartedAt = triedAt
      isRestart = false
    }
    void mine.running.then(running => {
      if (route === mine && typeof running === 'object') writeFileSync(file, JSON.stringify(running))
    }).catch(() => {})
    held.said(piece => {
      if (route !== mine || mine.takenAt !== undefined) return
      mine.words += piece
      const enable = ENABLE.exec(mine.words)?.[1]
      if (mine.words.includes(TAKEN)) {
        mine.takenAt = Date.now()
        mine.words = ''
        mine.view = { state: 'starting' }
        failing = undefined
        quickTries = QUICK_TRIES
        void visitNow(mine)
      } else if (enable) mine.view = { state: 'enable', enable }
      showRoute(mine)
    })
    void held.ended.then(() => ended(mine, command))
  }

  /** What the route is, unless Tailscale itself is down. */
  function showRoute(mine: Route): void {
    if (downSince === undefined) show(mine.view)
  }

  /** The command ended by itself, or its holder was killed. */
  function ended(mine: Route, command: Command): void {
    if (route !== mine) return
    drop()
    if (mine.takenAt !== undefined) {
      failing = undefined
      isRestart = true
      tryAt = Math.max(Date.now(), restartedAt + pace())
    } else {
      const { isBusy, ...failure } = failureIn(`${mine.words}\n`, command)
      const isQuick = (isBusy || failure.state === 'port') && quickTries > 0
      if (isQuick) quickTries--
      else failing = failure
      tryAt = Date.now() + (isQuick ? SOON_MS : RARE_MS)
    }
    void step()
  }

  const pace = (): number => PACE_MS[Math.min(restarts, PACE_MS.length - 1)]

  // --- the visits ---

  async function visitNow(mine: Route): Promise<void> {
    if (route !== mine || mine.isVisiting) return
    mine.isVisiting = true
    const path = `/${randomBytes(16).toString('hex')}`
    const hasArrived = await new Promise<boolean>(done => {
      visiting = { path, arrived: () => done(true) }
      visit({ address: mine.address, name: mine.name, port, path, limitMs: mine.isSeen ? VISIT_MS : FIRST_VISIT_MS }, mine.over.signal).then(() => done(false), () => done(false))
    })
    mine.isVisiting = false
    if (route !== mine) return
    visiting = undefined
    // It is read again once Tailscale runs.
    if (downSince !== undefined) return
    if (hasArrived) {
      mine.isSeen = true
      mine.fails = 0
      mine.isDue = false
      mine.view = { state: 'up', name: mine.name }
      hasRetriedUnseen = false
      if (Date.now() - restartedAt >= RARE_MS) restarts = 0
      showRoute(mine)
      return visitIn(VISITS_MS, mine)
    }
    mine.fails++
    if (mine.isSeen) {
      visitIn(mine.view.state === 'up' || mine.fails > 1 ? VISITS_MS : SOON_MS, mine)
      if (mine.fails < 2 || mine.isDue) return
      mine.isDue = true
      return void step()
    }
    if (mine.view.state === 'unseen') return visitIn(RARE_MS, mine)
    if (Date.now() - mine.takenAt! < UNSEEN_MS) return visitIn(SOON_MS, mine)
    if (hasRetriedUnseen) {
      mine.view = { state: 'unseen', name: mine.name }
      showRoute(mine)
      return visitIn(RARE_MS, mine)
    }
    hasRetriedUnseen = true
    mine.isDue = true
    visitIn(SOON_MS, mine)
    void step()
  }

  // --- one step: what Tailscale says, and what follows ---

  /** One pass at a time. Whoever asks during one gets another after it, since that one may have read the state too early. */
  function step(): Promise<void> {
    isStepWanted = true
    stepping ??= (async () => {
      try {
        while (isStepWanted) {
          isStepWanted = false
          await pass()
        }
      } finally {
        stepping = undefined
      }
    })()
    return stepping
  }

  async function pass(): Promise<void> {
    const [mine, began] = [want, stops]
    const isSame = () => want === mine && stops === began
    const hasLook = isAsked
    isAsked = false
    const command = find()
    const seen: Seen = command ? seenIn(await status(command)) : { state: 'missing' }
    if (!isSame()) return
    const now = Date.now()

    if ('state' in seen) {
      const isLong = seen.isNoState && now - (noStateSince ??= now) >= MINUTE
      if (!seen.isNoState) noStateSince = undefined
      downSince ??= now
      clearTimeout(visitAlarm)
      failing = undefined
      tryAt = -Infinity
      quickTries = QUICK_TRIES
      show({ state: isLong ? 'silent' : seen.state })
      if (mine) stepIn(now - downSince < RARE_MS ? VISITS_MS : RARE_MS)
      return
    }

    const wasDown = downSince !== undefined
    downSince = undefined
    noStateSince = undefined
    if (FUNNEL_PORTS.includes(port) || seen.name !== mine?.name) {
      drop()
      show(FUNNEL_PORTS.includes(port) ? { state: 'funnelPort' } : { state: 'ask', name: seen.name })
      if (mine) stepIn(HOUR)
      return
    }

    if (route) {
      route.address = seen.address
      if (route.isDue && (!route.isSeen || now - restartedAt >= pace())) {
        isRestart = route.isSeen
        drop()
        tryAt = -Infinity
      } else {
        if (route.isDue || (wasDown && route.takenAt !== undefined)) route.view = { state: 'starting' }
        if (wasDown && route.takenAt !== undefined) {
          route.fails = 0
          route.isDue = false
          void visitNow(route)
        }
        show(route.view)
        stepIn(route.isDue ? restartedAt + pace() - now : HOUR)
        return
      }
    }

    if (now < tryAt && !(hasLook && failing && now - triedAt >= TRY_MS)) {
      show(failing ?? { state: 'starting' })
      stepIn(tryAt - now)
      return
    }
    show(failing ?? { state: 'starting' })
    await ending
    await endLeftRoute(folder)
    if (!isSame()) return
    serve(command!, mine!, seen)
    stepIn(HOUR)
  }

  return {
    async look() {
      isAsked = true
      await step()
      return away ?? { state: 'starting' }
    },
    start({ inside, name }) {
      if (want?.inside === inside && want.name === name) return
      want = { inside, name }
      drop()
      failing = undefined
      quickTries = QUICK_TRIES
      tryAt = -Infinity
      hasRetriedUnseen = false
      isRestart = false
      restarts = 0
      restartedAt = -Infinity
      void step()
    },
    async stop() {
      stops++
      isStepWanted = false
      want = undefined
      away = undefined
      failing = undefined
      downSince = undefined
      noStateSince = undefined
      clearTimeout(stepAlarm)
      drop()
      await ending
    },
    away: () => away,
    arrives(path) {
      if (!visiting || path !== visiting.path) return false
      visiting.arrived()
      return true
    },
  }
}
