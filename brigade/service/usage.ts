// The usage the Brigade panel draws (GRIM-126 and GRIM-127): each Claude Code member's
// context, cache and burn, and the account's plan limits. The mod writes both to files in the
// plugin's data folder, as numbers (../writer.ts). The service only reads them, and no tool
// of the service gives them to a lead. Which plans the owner opened in the panel is kept here too.

import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkPlan, checkSummary, compactionLine, compactWindowFrom, HOUR_SUMMARY_MS, INSTALL_NAME, MAX_PLAN_BYTES, MAX_SETTINGS_BYTES, MAX_SUMMARY_BYTES, shiftBurn } from '../view.ts'
import type { PlanLimit, Summary } from '../view.ts'
import { isFileOrNothing, openFiles } from './files.ts'
import type { DispatchRecord } from './files.ts'
import { configDigest, ownConfig } from './ports.ts'

/** A session's numbers as the page draws them. Tokens, and times in milliseconds. */
export type Graph = {
  used: number
  /** Where the session compacts. */
  full: number
  /** When its cache goes cold. Missing when no call said that there is one. */
  warmUntil?: number
  /** The new tokens of each of the last 30 minutes, the newest last. */
  burn: number[]
}

/** One harness's plan. A limit whose reset has passed is not in it. */
export type ShownPlan = { harness: string; name: string; isOpen: boolean; readAt: number; hours?: PlanLimit; week?: PlanLimit }

export type Usage = {
  /** The numbers of each member that has any, by the member's id. */
  graphs(members: readonly DispatchRecord[]): Map<string, Graph>
  plans(): ShownPlan[]
  /** Keeps whether the owner has a harness's plan open. False when it could not be written. */
  turn(harness: string, isOpen: boolean): boolean
}

const CLAUDE = 'claude'
/** The harnesses whose plan there are figures for. */
export const PLAN_HARNESSES: readonly string[] = [CLAUDE]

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

export function openUsage({ folder }: { folder: string }): Usage {
  const files = openFiles(folder)
  const choices = join(folder, 'panel.json')

  function opened(): string[] {
    try {
      const { open } = JSON.parse(readSmall(choices, 1000))
      return PLAN_HARNESSES.filter(harness => open.includes(harness))
    } catch {
      return [] // None is open at first.
    }
  }

  return {
    graphs,
    plans() {
      const now = Date.now()
      const newest = installs()
        .flatMap(install => checkPlan(readSmall(join(install, 'plan.json'), MAX_PLAN_BYTES)) ?? [])
        .filter(({ at }) => at <= now + AHEAD_MS)
        .sort((a, b) => b.at - a.at)[0]
      const [hours, week] = [newest?.five_hour, newest?.seven_day].map(limit => (limit && limit.resetsAt > now ? limit : undefined))
      if (!newest || (!hours && !week)) return []
      return [{ harness: CLAUDE, name: 'Claude', isOpen: opened().includes(CLAUDE), readAt: newest.at, ...(hours ? { hours } : {}), ...(week ? { week } : {}) }]
    },
    turn(harness, isOpen) {
      const others = opened().filter(one => one !== harness)
      try {
        if (!isFileOrNothing(choices)) return false
        writeFileSync(choices, JSON.stringify({ open: isOpen ? [...others, harness] : others }))
        return true
      } catch (problem) {
        files.error('panel choices', problem)
        return false
      }
    },
  }
}
