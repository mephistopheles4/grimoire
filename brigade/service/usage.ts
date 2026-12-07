// The usage the Brigade panel draws (GRIM-126 and GRIM-127): each Claude Code member's
// context, cache and burn, and the account's plan limits. The mod writes both to files
// in the plugin's data folder (../writer.ts). Antigravity limits come from its CLI, and
// Codex limits from the tail of its newest session transcript (GRIM-250), for the
// owner's panel alone. Which plans the owner opened in the panel is kept here too.

import { closeSync, fstatSync, lstatSync, openSync, readdirSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkPlan, checkSummary, compactionLine, compactWindowFrom, HOUR_SUMMARY_MS, INSTALL_NAME, isoTime, MAX_PLAN_BYTES, MAX_SETTINGS_BYTES, MAX_SUMMARY_BYTES, shiftBurn } from '../view.ts'
import type { PlanLimit, Summary } from '../view.ts'
import { openFiles } from './files.ts'
import type { DispatchRecord } from './files.ts'
import { configDigest, ownConfig, programPath } from './ports.ts'
import { run } from './processes.ts'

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
/** Codex's two limits, and when Codex wrote them down. */
export type CodexReading = { readAt: number; hours?: PlanLimit; week?: PlanLimit }
export type ReadCodexUsage = () => CodexReading | undefined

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
/** Day folders looked in, newest first: a week and a day covers the weekly window. */
const CODEX_DAYS = 8
/** Transcripts tried, newest first, before giving up on figures. */
const CODEX_FILES = 3
const CODEX_TAIL = 256 * 1024
const CODEX_REFRESH_MS = 60000
const NUMBERED = /^\d{1,4}$/
const ROLLOUT = /^rollout-[\w.-]{1,200}\.jsonl$/

/** The folders in a folder whose names are numbers, the highest first. A link is not followed. */
function numberedFolders(folder: string): string[] {
  return namesIn(folder)
    .filter(name => NUMBERED.test(name))
    .sort((a, b) => Number(b) - Number(a))
    .map(name => join(folder, name))
    .filter(path => lstatSync(path, { throwIfNoEntry: false })?.isDirectory())
}

/** The newest rollout transcripts in Codex's `sessions/<year>/<month>/<day>` folders. */
function newestRollouts(sessions: string): string[] {
  const days: string[] = []
  for (const year of numberedFolders(sessions))
    for (const month of numberedFolders(year))
      for (const day of numberedFolders(month)) if (days.push(day) >= CODEX_DAYS) break
  return days
    .slice(0, CODEX_DAYS)
    .flatMap(day => namesIn(day).filter(name => ROLLOUT.test(name)).map(name => join(day, name)))
    .flatMap(path => {
      const stats = lstatSync(path, { throwIfNoEntry: false })
      return stats?.isFile() ? [{ path, at: stats.mtimeMs }] : []
    })
    .sort((a, b) => b.at - a.at)
    .slice(0, CODEX_FILES)
    .map(({ path }) => path)
}

/** The last bytes of a file, from its first whole line. */
function tail(path: string): string {
  const fd = openSync(path, 'r')
  try {
    const size = fstatSync(fd).size
    const length = Math.min(size, CODEX_TAIL)
    const bytes = Buffer.alloc(length)
    readSync(fd, bytes, 0, length, size - length)
    const text = bytes.toString('utf8')
    return length < size ? text.slice(text.indexOf('\n') + 1) : text
  } finally {
    closeSync(fd)
  }
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** One limit of a `token_count` event, as the panel draws it. */
function codexLimit(raw: { used_percent?: unknown; resets_at?: unknown; resets_in_seconds?: unknown }, at: number): PlanLimit | undefined {
  const used = raw.used_percent
  if (!finite(used) || used < 0 || used > 100) return undefined
  const resetsAt = finite(raw.resets_at) ? raw.resets_at * 1000 : finite(raw.resets_in_seconds) ? at + raw.resets_in_seconds * 1000 : undefined
  return resetsAt !== undefined && resetsAt > 0 ? { percent: used, resetsAt } : undefined
}

/** The newest `token_count` event of a transcript's tail that has figures. Codex writes `rate_limits: null` when it has none. */
function codexFigures(text: string): CodexReading | undefined {
  const lines = text.split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i]!.includes('"token_count"')) continue
    let doc
    try {
      doc = JSON.parse(lines[i]!)
    } catch {
      continue
    }
    const event = doc?.payload ?? doc
    const limits = event?.type === 'token_count' ? event.rate_limits : undefined
    if (!limits || typeof limits !== 'object' || (limits.limit_id != null && limits.limit_id !== CODEX)) continue
    const readAt = typeof doc.timestamp === 'string' ? isoTime(doc.timestamp) : undefined
    if (readAt === undefined) continue
    const shown: CodexReading = { readAt }
    for (const raw of [limits.primary, limits.secondary]) {
      const window = raw && typeof raw === 'object' ? CODEX_WINDOWS[raw.window_minutes] : undefined
      const limit = window && codexLimit(raw, readAt)
      if (window && limit && shown[window] === undefined) shown[window] = limit
    }
    if (shown.hours || shown.week) return shown
  }
  return undefined
}

/** Reads the figures Codex keeps in its own transcripts under its home folder. Only the figures are kept; a transcript's words are not. */
export function readCodexUsage(home: string): ReadCodexUsage {
  const sessions = join(home, 'sessions')
  return () => {
    for (const path of newestRollouts(sessions)) {
      try {
        const found = codexFigures(tail(path))
        if (found) return found
      } catch {
        // An unreadable transcript gives way to the next one.
      }
    }
    return undefined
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

  function refreshCodex(now: number) {
    if (!readCodex || now < codexNext) return
    codexNext = now + CODEX_REFRESH_MS
    try {
      codex = readCodex()
    } catch {
      codex = undefined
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
      refreshCodex(now)
      if (codex && codex.readAt <= now + AHEAD_MS) {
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
