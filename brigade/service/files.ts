// What the Brigade service keeps in its data folder (docs/spec/0017-brigade-service.md,
// S3.8 to S3.10): one dispatch record a member, the start log and the service log. Beside
// them, one file a member with what it wrote (docs/spec/0026-brigade-member-messages.md, S2).
// Every write is synchronous, so they run one at a time, and each asks first
// whether its path is a plain file or nothing.

import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { keptIn } from '../messages.ts'
import type { Kept } from '../messages.ts'
import { FAILED } from './words.ts'
import type { FailedReason } from './words.ts'

const STATES = ['starting', 'working', 'waiting', 'idle', 'done', 'failed', 'stopped'] as const
export type State = (typeof STATES)[number]
const ENDED: readonly State[] = ['done', 'failed', 'stopped']

/** One permission request. `kind`, `title`, `input` and `options` are the member's own text. */
export type Request = {
  id: string
  kind: string
  title: string
  /** The whole input, up to `MAX_INPUT` characters. */
  input: string
  /** How long the input was before that cut. */
  inputLength: number
  options: string[]
}

/** The authority on one member's state. It holds no note, no Remote Control link and no error text. Times are in milliseconds. */
export type DispatchRecord = {
  id: string
  name: string
  harness: string
  repository: string
  worktree: string
  issue: string
  /** The lead that started it, named as in `lead`, or the id of the member that did. */
  starter: string
  /** The lead at the top of its chain, or the one that took it over: its connection, then `:` and its conversation's id when the call named one. */
  lead: string
  leadGone: boolean
  /** 1 for a member a lead started, 2 for one that member started. */
  depth: number
  state: State
  stateAt: number
  /** When a service that runs this member last said so. */
  heartbeat: number
  reason?: FailedReason
  /** The program the service runs for it, for a harness that has one. */
  child?: { pid: number; startedAt: number; program: string }
  /** The job id of a Claude Code member, which `claude stop` takes. */
  job?: string
  /** Which Claude Code config folder the job is in, as a digest of its path: each has sessions of its own. */
  config?: string
  /** The id a Codex member's agent gave its session. A chat with that id is the member's own, and no lead. */
  session?: string
  request?: Request
  answered: { id: string; answer: 'allow' | 'deny'; at: number; who: string }[]
}

export const isLive = (record: DispatchRecord): boolean => !ENDED.includes(record.state)

export const JOB = /^[0-9a-f]{8}$/
export const MAX_INPUT = 100000
const MAX_RECORD_BYTES = 2 * 1024 * 1024
const KEPT_MS = 30 * 24 * 60 * 60 * 1000

type Rule = (value: unknown) => boolean
const text: Rule = v => typeof v === 'string'
export const count: Rule = v => Number.isSafeInteger(v) && (v as number) >= 0
export const each = (rule: Rule): Rule => v => Array.isArray(v) && v.every(rule)

/** A rule for an object that holds exactly these keys. A key that ends in `?` may be missing. */
export const shape = (rules: { [key: string]: Rule }): Rule => {
  const keys = Object.entries(rules).map(([key, rule]) => ({ key: key.replace('?', ''), optional: key.endsWith('?'), rule }))
  return value =>
    typeof value === 'object' &&
    value !== null &&
    Object.keys(value).every(key => keys.some(k => k.key === key)) &&
    keys.every(({ key, optional, rule }) => (Object.hasOwn(value, key) ? rule((value as { [key: string]: unknown })[key]) : optional))
}

/** The agent picks it, so one that is too long to be an id is not kept. */
export const isSession: Rule = v => typeof v === 'string' && v !== '' && v.length <= 200

const isRecord = shape({
  id: v => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v),
  name: text,
  harness: text,
  repository: text,
  worktree: text,
  issue: text,
  starter: text,
  lead: text,
  leadGone: v => typeof v === 'boolean',
  depth: count,
  state: v => STATES.includes(v as State),
  stateAt: count,
  heartbeat: count,
  'reason?': v => typeof v === 'string' && Object.hasOwn(FAILED, v),
  // To a system, the group of process 1 is every process.
  'child?': shape({ pid: v => count(v) && (v as number) > 1, startedAt: count, program: text }),
  'job?': v => typeof v === 'string' && JOB.test(v),
  'config?': v => typeof v === 'string' && /^[0-9a-f]{16}$/.test(v),
  'session?': isSession,
  'request?': shape({ id: text, kind: text, title: text, input: text, inputLength: count, options: each(text) }),
  answered: each(shape({ id: text, answer: v => v === 'allow' || v === 'deny', at: count, who: text })),
})

/** One line of the start log: a start or a takeover, refused or not. */
export type StartLine = {
  act: 'start' | 'take_over'
  harness?: string
  repository?: string
  /** The folder's own name, with no path. */
  folder?: string
  connection: string
  member?: string
  claimedName?: string
  outcome: string
}

export type Files = {
  /** Every dispatch record on disk. A file there that is none is left alone. */
  load(): DispatchRecord[]
  /** Whether the record was written. */
  save(record: DispatchRecord): boolean
  /** Writes what a member wrote, whole. */
  saveMessages(id: string, kept: Kept): void
  /** What a member wrote, or nothing when there is no file of it. Throws when it cannot be read. */
  messages(id: string): Kept
  started(line: StartLine): void
  /** Logs that something failed: what, for which member, and the problem's kind, code and place in this code. Never its text. */
  error(what: string, problem: unknown, member?: string): void
  /** Removes the records and the messages of members that ended over 30 days ago, and log lines as old. Answers the ids removed. */
  prune(): string[]
}

// An error's text can quote what an agent or a request said, so none of it is
// kept: only its class, a code of a known shape, and the first line of this
// service's own code in its stack.
function fixedForm(problem: unknown): object {
  if (!(problem instanceof Error)) return {}
  const { message, stack = '', constructor, code } = problem as Error & { code?: unknown }
  const place = /^    at .*?([a-z]+\.ts:\d+):\d+\)?$/m.exec(stack.slice(stack.indexOf(message) + message.length))?.[1]
  const isCode = typeof code === 'number' ? Math.abs(code) < 2 ** 32 : typeof code === 'string' && /^[A-Z][A-Z0-9_]{0,40}$/.test(code)
  return { error: constructor.name, ...(isCode ? { code } : {}), ...(place ? { place } : {}) }
}

/** Whether the service may write there. A link is followed: where it leads decides, as in the mod's path rule. */
export const isFileOrNothing = (path: string) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? true

export function openFiles(folder: string): Files {
  const records = join(folder, 'records')
  const said = join(folder, 'messages')
  const startLog = join(folder, 'start.log')
  const serviceLog = join(folder, 'service.log')
  mkdirSync(records, { recursive: true })
  mkdirSync(said, { recursive: true })

  function append(path: string, line: object): void {
    try {
      if (isFileOrNothing(path)) appendFileSync(path, `${JSON.stringify({ at: new Date().toISOString(), ...line })}\n`)
    } catch {
      // A log that cannot be written stops nothing.
    }
  }

  const isRecent = (line: string) => {
    try {
      return Date.parse(JSON.parse(line).at) >= Date.now() - KEPT_MS
    } catch {
      return false
    }
  }

  function dropOldLines(path: string): void {
    try {
      if (!statSync(path).isFile()) return
      const lines = readFileSync(path, 'utf8').split('\n').filter(Boolean)
      const kept = lines.filter(isRecent)
      if (kept.length < lines.length) writeFileSync(path, kept.map(line => `${line}\n`).join(''))
    } catch {
      // No log yet, or one that cannot be read now.
    }
  }

  function error(what: string, problem: unknown, member?: string): void {
    append(serviceLog, { what, ...(member ? { member } : {}), ...fixedForm(problem) })
  }

  function load(): DispatchRecord[] {
    return readdirSync(records).flatMap(file => {
      try {
        const path = join(records, file)
        const { size } = statSync(path)
        const record = size <= MAX_RECORD_BYTES ? JSON.parse(readFileSync(path, 'utf8')) : undefined
        return isRecord(record) && file === `${record.id}.json` ? [record as DispatchRecord] : []
      } catch {
        return []
      }
    })
  }

  return {
    load,
    save(record) {
      try {
        const path = join(records, `${record.id}.json`)
        const body = JSON.stringify(record)
        if (!isRecord(JSON.parse(body)) || Buffer.byteLength(body) > MAX_RECORD_BYTES || !isFileOrNothing(path)) throw new Error('The record failed its check.')
        writeFileSync(path, body)
        return true
      } catch (problem) {
        error('record', problem, record.id)
        return false
      }
    },
    saveMessages(id, kept) {
      try {
        const path = join(said, `${id}.json`)
        if (!isFileOrNothing(path)) throw new Error('Its place is not a file.')
        writeFileSync(path, JSON.stringify(kept))
      } catch (problem) {
        error('messages', problem, id)
      }
    },
    messages(id) {
      const path = join(said, `${id}.json`)
      return (existsSync(path) ? keptIn(readFileSync(path, 'utf8')) : undefined) ?? { messages: [], isCut: false }
    },
    started: line => append(startLog, line),
    error,
    prune() {
      dropOldLines(startLog)
      dropOldLines(serviceLog)
      const old = load().filter(record => !isLive(record) && record.stateAt < Date.now() - KEPT_MS)
      for (const { id } of old) for (const place of [said, records]) rmSync(join(place, `${id}.json`), { force: true })
      return old.map(({ id }) => id)
    },
  }
}
