// The usage the Brigade panel draws (GRIM-126 and GRIM-127): each Claude Code member's
// context, cache and burn, and the account's plan limits. The mod writes both to files
// in the plugin's data folder (../writer.ts). Antigravity limits come from its CLI, and
// Codex limits from its app server, for the owner's panel alone. Which plans the owner
// opened in the panel is kept here too.

import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkPlan, checkSummary, compactionLine, compactWindowFrom, HOUR_SUMMARY_MS, INSTALL_NAME, isoTime, MAX_PLAN_BYTES, MAX_SETTINGS_BYTES, MAX_SUMMARY_BYTES, shiftBurn } from '../view.ts'
import type { PlanLimit, Summary } from '../view.ts'
import { openFiles } from './files.ts'
import type { DispatchRecord } from './files.ts'
import { VERSION } from './names.ts'
import { configDigest, ownConfig, PLATFORM, programPath } from './ports.ts'
import { killTree, run } from './processes.ts'
import { onLines, parse } from './wire.ts'

/** A session's numbers as the page draws them. Tokens, and times in milliseconds. */
export type Graph = {
  used: number
  /** Where the session compacts. */
  full: number
  /** When its cache goes cold. Missing when no call said that there is one. */
  warmUntil?: number
  /** The new tokens of each of the last 30 minutes, the newest last. */
  burn?: number[]
  /** The adapter reports token counts at the end of each turn. */
  burnByTurn?: true
}

type ShownLimit = PlanLimit | { percent: 0; resetsAt?: undefined }
/** One plan or quota group. A limit whose reset has passed is not in it. */
export type ShownPlan = { key?: string; harness: string; name: string; isOpen: boolean; readAt: number; hours?: ShownLimit; week?: ShownLimit }
type AgyPlan = Omit<ShownPlan, 'isOpen' | 'key'> & { key: string }
export type ReadAgyUsage = () => Promise<string | undefined>
/** Codex's two limits, and when its app server gave them. */
export type CodexReading = { readAt: number; hours?: PlanLimit; week?: PlanLimit }
export type ReadCodexUsage = () => Promise<CodexReading | undefined>

export type Usage = {
  /** The numbers of each member that has any, by the member's id. */
  graphs(members: readonly DispatchRecord[]): Map<string, Graph>
  plans(): ShownPlan[]
  /** Keeps whether the owner has a plan or quota group open. False when it could not be written. */
  turn(key: string, isOpen: boolean): boolean
}

const CLAUDE = 'claude'
const CODEX = 'codex'
const AGY_GROUPS = [
  { id: 'gemini', key: 'antigravity-gemini', name: 'Gemini' },
  { id: '3p', key: 'antigravity-claude-gpt', name: 'Claude and GPT' },
]
export const PLAN_KEYS: readonly string[] = [CLAUDE, ...AGY_GROUPS.map(({ key }) => key), CODEX]
const AGY_REFRESH_MS = 5 * 60000
const AGY_TIMEOUT_MS = 10000
const AGY_MAX_BYTES = 64 * 1024

/** Run the installed CLI from the service's folder, with a fixed argument list. */
export function readAgyUsage(folder: string): ReadAgyUsage {
  return async () => {
    const program = programPath('agy', folder)
    if ('why' in program) return undefined
    const seen = await run([program.value, 'usage', '--json'], { cwd: folder, timeoutMs: AGY_TIMEOUT_MS })
    return seen?.exitCode === 0 ? seen.stdout : undefined
  }
}

/** The CLI reports a fraction remaining and uses the Unix epoch before a window starts. */
function agyPlans(raw: string, readAt: number): AgyPlan[] | undefined {
  if (Buffer.byteLength(raw) > AGY_MAX_BYTES) return undefined
  const data = JSON.parse(raw)
  const command = data?.command
  if (data?.status !== 'SUCCESS' || command?.name !== 'usage' || !Array.isArray(command.data?.groups)) return undefined
  const buckets = command.data.groups.flatMap((group: { buckets?: unknown } | null) => Array.isArray(group?.buckets) ? group.buckets : [])
  function limit(group: string, window: string): ShownLimit | undefined {
    const bucket = buckets.find((one: { id?: unknown; window?: unknown } | null) => one?.id === `${group}-${window}` && one.window === window)
    const remaining = bucket?.remaining_fraction
    if (typeof remaining !== 'number' || !Number.isFinite(remaining) || remaining < 0 || remaining > 1 || typeof bucket.reset_time !== 'string') return undefined
    const resetsAt = isoTime(bucket.reset_time)
    if (resetsAt === 0 && remaining === 1) return { percent: 0 }
    if (resetsAt === undefined || resetsAt <= readAt) return undefined
    return { percent: (1 - remaining) * 100, resetsAt }
  }
  return AGY_GROUPS.flatMap(({ id, key, name }) => {
    const hours = limit(id, '5h')
    const week = limit(id, 'weekly')
    return hours || week ? [{ key, harness: 'antigravity', name, readAt, hours, week }] : []
  })
}

// --- Codex (GRIM-250) ---

const CODEX_WINDOWS: Readonly<Record<number, 'hours' | 'week'>> = { 300: 'hours', 10080: 'week' }
/** The app server's fixed arguments: a read-only sandbox that asks for nothing. It starts no thread. */
const CODEX_ARGS = ['-s', 'read-only', '-a', 'never', 'app-server']
const CODEX_REFRESH_MS = 5 * 60000
const CODEX_TIMEOUT_MS = 15000
const CODEX_MAX_BYTES = 256 * 1024
/** A first read can come back empty; the second one waits this long. */
const CODEX_AGAIN_MS = 500

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** The `codex` bucket of an `account/rateLimits/read` answer, or the single bucket when it is Codex's. Only the figures are kept. */
export function codexFigures(result: unknown, readAt: number): CodexReading | undefined {
  if (!result || typeof result !== 'object') return undefined
  const { rateLimitsByLimitId: byId, rateLimits } = result as { rateLimitsByLimitId?: unknown; rateLimits?: unknown }
  const own = byId && typeof byId === 'object' ? (byId as Record<string, unknown>)[CODEX] : undefined
  const limitId = rateLimits && typeof rateLimits === 'object' ? (rateLimits as { limitId?: unknown }).limitId : undefined
  const snapshot = own && typeof own === 'object' ? own : rateLimits && typeof rateLimits === 'object' && (limitId == null || limitId === CODEX) ? rateLimits : undefined
  if (!snapshot) return undefined
  const shown: CodexReading = { readAt }
  for (const raw of [(snapshot as { primary?: unknown }).primary, (snapshot as { secondary?: unknown }).secondary]) {
    if (!raw || typeof raw !== 'object') continue
    const { usedPercent: used, windowDurationMins: minutes, resetsAt } = raw as Record<string, unknown>
    const window = finite(minutes) ? CODEX_WINDOWS[minutes] : undefined
    if (!window || shown[window] || !finite(used) || used < 0 || used > 100 || !finite(resetsAt) || resetsAt <= 0) continue
    shown[window] = { percent: used, resetsAt: resetsAt * 1000 }
  }
  return shown.hours || shown.week ? shown : undefined
}

/**
 * Starts the installed `codex app-server` from the service's folder, asks it for the account's rate
 * limits, and ends it. Codex asks OpenAI with its own sign-in. `command` stands in for the program in tests.
 */
export function readCodexUsage(folder: string, command?: readonly string[]): ReadCodexUsage {
  return () => {
    const found = programPath('codex', folder)
    const program = command ?? ('why' in found ? undefined : [found.value])
    if (!program) return Promise.resolve(undefined)
    return new Promise(resolve => {
      const [file, ...first] = program as [string, ...string[]]
      let child: ChildProcess
      try {
        child = spawn(file, [...first, ...CODEX_ARGS], { cwd: folder, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, detached: PLATFORM === 'posix' })
      } catch {
        return resolve(undefined)
      }
      let isDone = false
      let tries = 0
      const finish = (reading?: CodexReading) => {
        if (isDone) return
        isDone = true
        clearTimeout(timer)
        resolve(reading)
        child.stdin?.destroy()
        if (child.pid !== undefined && child.exitCode === null) killTree(child.pid).catch(() => undefined)
      }
      const timer = setTimeout(finish, CODEX_TIMEOUT_MS)
      const send = (message: object) => !isDone && child.stdin?.write(`${JSON.stringify(message)}\n`)
      const ask = () => send({ id: 2 + tries, method: 'account/rateLimits/read', params: { excludeResetCreditDetails: true } })
      child.on('error', () => finish())
      child.on('exit', () => finish())
      child.stdin?.on('error', () => finish())
      let bytes = 0
      child.stdout!.on('data', (chunk: string) => (bytes += Buffer.byteLength(chunk)) > CODEX_MAX_BYTES && finish())
      onLines(child.stdout!, line => {
        const message = parse(line)
        if (message?.id === 1) {
          if (!message.result) return finish()
          send({ method: 'initialized' })
          return ask()
        }
        if (message === undefined || message.id !== 2 + tries) return
        const reading = codexFigures(message.result, Date.now())
        if (reading || tries > 0) return finish(reading)
        tries++
        setTimeout(ask, CODEX_AGAIN_MS)
      })
      send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'brigade', version: VERSION } } })
    })
  }
}

const SESSION_FILE = /^([0-9a-f]{8})-[0-9a-f-]{27}\.json$/
/** How far a file's time may lie ahead of the clock. */
const AHEAD_MS = 2 * 60000

/** A plain file's text, or nothing when it is none, is over the cap or cannot be read. A link is followed, as in files.ts. */
function readSmall(path: string, maxBytes: number): string {
  try {
    const stats = statSync(path)
    return stats.isFile() && stats.size <= maxBytes ? readFileSync(path, 'utf8') : ''
  } catch {
    return ''
  }
}

function namesIn(folder: string): string[] {
  try {
    return readdirSync(folder)
  } catch {
    return []
  }
}

/** The mod's own folder in the data folder of each install of the plugin. */
function installs(): string[] {
  const data = join(ownConfig(), 'plugins', 'data')
  return namesIn(data).filter(name => INSTALL_NAME.test(name)).map(name => join(data, name, 'brigade'))
}

/** The newest usage file of each job. A background session's job id is the start of its session id, which names its file. */
function summaries(jobs: ReadonlySet<string>, now: number): Map<string, Summary> {
  const newest = new Map<string, Summary>()
  for (const usage of installs().map(install => join(install, 'usage'))) {
    for (const name of namesIn(usage)) {
      const job = SESSION_FILE.exec(name)?.[1]
      if (job === undefined || !jobs.has(job)) continue
      const read = checkSummary(readSmall(join(usage, name), MAX_SUMMARY_BYTES))
      if ('error' in read || read.value.at > now + AHEAD_MS) continue
      if (read.value.lastAt > (newest.get(job)?.lastAt ?? -1)) newest.set(job, read.value)
    }
  }
  return newest
}

function graphs(members: readonly DispatchRecord[]): Map<string, Graph> {
  const config = configDigest()
  const own = members.flatMap(({ id, job, config: of }) => (job !== undefined && of === config ? [{ id, job }] : []))
  if (own.length === 0) return new Map()
  const now = Date.now()
  const found = summaries(new Set(own.map(({ job }) => job)), now)
  const compactAt = compactWindowFrom(readSmall(join(ownConfig(), 'settings.json'), MAX_SETTINGS_BYTES))
  return new Map(
    own.flatMap(({ id, job }) => {
      const read = found.get(job)
      if (read?.window === undefined) return []
      const warm = read.cache === 1 ? { warmUntil: read.lastAt + HOUR_SUMMARY_MS } : {}
      return [[id, { used: read.lastTokens, full: compactionLine(read.window, compactAt).line, ...warm, burn: shiftBurn(read.burn, read.at, now) }] as const]
    }),
  )
}

export function openUsage({ folder, readAgy, readCodex }: { folder: string; readAgy?: ReadAgyUsage; readCodex?: ReadCodexUsage }): Usage {
  const files = openFiles(folder)
  const choices = join(folder, 'panel.json')
  let agy: AgyPlan[] = []
  let agyNext = 0
  let isReadingAgy = false
  let codex: CodexReading | undefined
  let codexNext = 0
  let isReadingCodex = false

  async function refreshCodex(now: number) {
    if (!readCodex || isReadingCodex || now < codexNext) return
    codexNext = now + CODEX_REFRESH_MS
    isReadingCodex = true
    try {
      const read = await readCodex()
      if (read) codex = read
    } catch {
      // As for Antigravity: a failed read leaves the last figures to age and expire on their own.
    } finally {
      isReadingCodex = false
    }
  }

  async function refreshAgy(now: number) {
    if (!readAgy || isReadingAgy || now < agyNext) return
    agyNext = now + AGY_REFRESH_MS
    isReadingAgy = true
    try {
      const raw = await readAgy()
      const read = raw === undefined ? undefined : agyPlans(raw, Date.now())
      if (read) agy = read
    } catch {
      // A failed read leaves the last figures to age and expire on their own.
    } finally {
      isReadingAgy = false
    }
  }

  function opened(): string[] {
    try {
      const { open } = JSON.parse(readSmall(choices, 1000))
      return PLAN_KEYS.filter(key => open.includes(key))
    } catch {
      return [] // None is open at first.
    }
  }

  return {
    graphs,
    plans() {
      const now = Date.now()
      void refreshAgy(now)
      const open = opened()
      const newest = installs()
        .flatMap(install => checkPlan(readSmall(join(install, 'plan.json'), MAX_PLAN_BYTES)) ?? [])
        .filter(({ at }) => at <= now + AHEAD_MS)
        .sort((a, b) => b.at - a.at)[0]
      const [hours, week] = [newest?.five_hour, newest?.seven_day].map(limit => (limit && limit.resetsAt > now ? limit : undefined))
      const shown: ShownPlan[] = []
      if (newest && (hours || week)) shown.push({ harness: CLAUDE, name: 'Claude', isOpen: open.includes(CLAUDE), readAt: newest.at, ...(hours ? { hours } : {}), ...(week ? { week } : {}) })
      for (const { hours, week, ...group } of agy) {
        const limits = [hours, week].map(limit => limit && (limit.resetsAt === undefined || limit.resetsAt > now) ? limit : undefined)
        if (limits.some(Boolean)) shown.push({ ...group, isOpen: open.includes(group.key), ...(limits[0] ? { hours: limits[0] } : {}), ...(limits[1] ? { week: limits[1] } : {}) })
      }
      void refreshCodex(now)
      if (codex) {
        const [hours, week] = [codex.hours, codex.week].map(limit => (limit && limit.resetsAt > now ? limit : undefined))
        if (hours || week) shown.push({ harness: CODEX, name: 'Codex', isOpen: open.includes(CODEX), readAt: codex.readAt, ...(hours ? { hours } : {}), ...(week ? { week } : {}) })
      }
      return shown
    },
    turn(key, isOpen) {
      const others = opened().filter(one => one !== key)
      try {
        writeFileSync(choices, JSON.stringify({ open: isOpen ? [...others, key] : others }))
        return true
      } catch (problem) {
        files.error('panel choices', problem)
        return false
      }
    },
  }
}
