// What the Brigade service keeps in its data folder (docs/spec/brigade-service/03-modules.md):
// one dispatch record a member, the start log and the service log. Beside
// them, one file a member with what it wrote (brigade-service C36), and one with the model and effort a resume sets (brigade-service C171).
// Every write is synchronous, so they run one at a time.

import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { keptIn } from '../messages.ts'
import type { Kept } from '../messages.ts'
import { EFFORTS, MODEL } from '../start.ts'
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
  /** The harness of the member that asks (brigade-service C26). */
  harness: string
  /** When the service denies it unanswered. */
  deadline: number
  /** The input's line count. */
  lines: number
  /** SHA-256 of the whole input as it came, cut or not. */
  digest: string
}

/** Who answered a request: the lead, the owner, someone who joined the phone room by name, the owner's one-time pass, or the time. A record saved before names a connection. */
export type Answered = {
  id: string
  /** `owner` is a request the lead passed to the owner, which denied it at once. */
  answer: 'allow' | 'deny' | 'owner'
  at: number
  who: string
  /** For an answer on the Brigade page, where it was pressed. */
  surface?: 'app panel' | 'pane'
  /** For a denial with a reason, its length. The text is never kept. */
  reasonLength?: number
}

/** The authority on one member's state. It holds no note, no Remote Control link and no error text. Times are in milliseconds. */
export type DispatchRecord = {
  id: string
  name: string
  harness: string
  repository: string
  worktree: string
  /** The work's tracker key, number or link, as the start gave it; none when the start gave none. */
  issue?: string
  /** The lead that started it, named as in `lead`, or the id of the member that did. */
  starter: string
  /** The lead at the top of its chain, or the one that took it over: its connection, then `:` and its conversation's id when the call named one. */
  lead: string
  leadGone: boolean
  /** The lead that took this one member over, named as in `lead`. A helper that came along with its member has none. */
  takenBy?: string
  /** 1 for a member a lead started, 2 for one that member started. */
  depth: number
  state: State
  stateAt: number
  /** When a service that runs this member last said so. */
  heartbeat: number
  reason?: FailedReason
  /** The program the service runs for it, for a harness that has one. */
  child?: { pid: number; startedAt: number; program: string }
  /**
   * The job id of a Claude Code member started before the move to ACP (ADR 0041).
   * No start writes one now: such a record loads as ended, and the page matches it to a card's `bgId`.
   */
  job?: string
  /** Unused: which Claude Code config folder an old record's job was in, as a digest. Nothing reads it, and the loader keeps it so that such a record still loads. */
  config?: string
  /** The id an ACP member's agent gave its session, which a resume opens again (brigade-service C25). For Codex it is also the chat the owner can open, which belongs to the member, not to a lead. */
  session?: string
  /** Unused: a Claude Code member started with the inbox hooks before the move to ACP (ADR 0041). Nothing reads it, and the loader keeps it so that such a record still loads. */
  inbox?: true
  request?: Request
  answered: Answered[]
  /** The service removed its worktree when its start failed (docs/adr/0078). A folder of that name made later is another's. */
  isTakenBack?: true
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
  'issue?': text,
  starter: text,
  lead: text,
  leadGone: v => typeof v === 'boolean',
  'takenBy?': text,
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
  'inbox?': v => v === true,
  'isTakenBack?': v => v === true,
  // Nothing reads or writes these now. An earlier version did, and a record that still has one must load (GRIM-449).
  'isSessionOpen?': v => v === true,
  'routineEnd?': count,
  // A record saved before GRIM-209 has none of the last four.
  'request?': shape({ id: text, kind: text, title: text, input: text, inputLength: count, options: each(text), 'harness?': text, 'deadline?': count, 'lines?': count, 'digest?': text }),
  answered: each(shape({ id: text, answer: v => v === 'allow' || v === 'deny' || v === 'owner', at: count, who: text, 'surface?': v => v === 'app panel' || v === 'pane', 'reasonLength?': count })),
})

/** One line of the start log: a start, a takeover or a resume (brigade-service C25), refused or not, or a step of a request to rejoin (brigade-service C38). */
export type StartLine = {
  act: 'start' | 'take_over' | 'rejoin' | 'resume'
  /** A request to rejoin, by its id. */
  request?: string
  /** Who decided a request to rejoin. */
  by?: 'lead' | 'owner' | 'guest'
  /** The connection that decided it. */
  decider?: string
  /** Whether the deciding call named a conversation of its connection. */
  inConversation?: boolean
  /** Whether the asker was matched to the member it asked for. */
  matched?: boolean
  harness?: string
  repository?: string
  /** The folder's own name, with no path. */
  folder?: string
  connection: string
  member?: string
  outcome: string
}

/**
 * A line of the service log that is no failure. It holds no input, title, reason or note, and of a guest that it was one, never the name. `end` and `integrity` are a
 * failed adapter install's, in fixed words (brigade-service C16). For a hand-over file that could not be used, `end` says
 * why in a fixed word and `shape` is the shape number it gave (GRIM-559 D4).
 */
export type Noted = { what: string; member?: string; surface?: string; by?: 'guest'; request?: string; end?: string; integrity?: 'yes' | 'no'; shape?: number }

/** The model and the effort a member's harness confirmed at its start, or the owner's later pick in its terminal (GRIM-628), which a resume sets again (GRIM-617). One the harness offers no choice of is missing. */
export type Choices = { model?: string; effort?: string }

export type Files = {
  /** Every dispatch record on disk. A file there that is none is left alone. */
  load(): DispatchRecord[]
  /** Whether the record was written. */
  save(record: DispatchRecord): boolean
  /** Writes what a member wrote, whole. */
  saveMessages(id: string, kept: Kept): void
  /** What a member wrote, or nothing when there is no file of it. Throws when it cannot be read. */
  messages(id: string): Kept
  /** Keeps what a member started on, in a file of its own: an older copy of the service drops a record with a key it does not know. */
  saveChoices(id: string, choices: Choices): void
  /** What it started on, or undefined when that was not kept or cannot be read. */
  choices(id: string): Choices | undefined
  started(line: StartLine): void
  /** Logs that something failed: what, for which member, and the problem's kind, text, code and place in this code, with what its program wrote last (./processes.ts). */
  error(what: string, problem: unknown, member?: string): void
  noted(line: Noted): void
  /** Removes the records and the messages of members that ended over 30 days ago, and log lines as old. Answers the ids removed. */
  prune(): string[]
  /** Writes the members a confirmed restart ends, for the next service to resume (brigade-service C98). Whether it was written. */
  saveResumes(resumes: Resume[]): boolean
  /** Reads and deletes what an earlier service left of them. A file that is malformed or older than 10 minutes answers none. */
  takeResumes(): Resume[]
  /** Writes which members hold messages with no live record to show it, by id alone; none removes the file (brigade-service C190). */
  saveHolding(ids: readonly string[]): void
  /** Reads and deletes what an earlier service left of them. A malformed file answers none. */
  takeHolding(): string[]
}

/** One member a confirmed restart ends, to be resumed by the next service (brigade-service C98). */
export type Resume = { id: string; session: string }

/** How long a list of members to resume counts after a restart wrote it (brigade-service C98). */
const RESUMES_MS = 10 * 60 * 1000
const isResumes = shape({
  at: count,
  members: each(shape({ id: v => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v), session: isSession })),
})

const isHolding = each(v => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v))

const isChoices = shape({ 'model?': v => typeof v === 'string' && MODEL.test(v), 'effort?': v => EFFORTS.includes(v as string) })

/** The most of a problem's text that a line of the service log keeps: its end, where a program says why. */
const MAX_LOGGED = 4000

// `place` is the first line of this service's own code in the problem's stack. A bare one leaves out the program's own words.
function described(problem: unknown, isBare: boolean): object {
  if (!(problem instanceof Error)) return {}
  const { message, stack = '', constructor, code, output } = problem as Error & { code?: unknown; output?: string }
  const place = /^    at .*?([a-z-]+\.ts:\d+):\d+\)?$/m.exec(stack)?.[1]
  return { error: constructor.name, ...(isBare ? {} : { message: message.slice(-MAX_LOGGED) }), code, place, ...(isBare ? {} : { output }) }
}

/** `hasHeard` names the members whose program may repeat what was said in the voice room: the log keeps none of its words. */
export function openFiles(folder: string, hasHeard: (member: string) => boolean = () => false): Files {
  const records = join(folder, 'records')
  const said = join(folder, 'messages')
  const chosen = join(folder, 'choices')
  const startLog = join(folder, 'start.log')
  const resumes = join(folder, 'resume.json')
  const holding = join(folder, 'holding.json')
  const serviceLog = join(folder, 'service.log')
  mkdirSync(records, { recursive: true })
  mkdirSync(said, { recursive: true })
  mkdirSync(chosen, { recursive: true })

  function append(path: string, line: object): void {
    try {
      appendFileSync(path, `${JSON.stringify({ at: new Date().toISOString(), ...line })}\n`)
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
      const lines = readFileSync(path, 'utf8').split('\n').filter(Boolean)
      const kept = lines.filter(isRecent)
      if (kept.length < lines.length) writeFileSync(path, kept.map(line => `${line}\n`).join(''))
    } catch {
      // No log yet, or one that cannot be read now.
    }
  }

  function error(what: string, problem: unknown, member?: string): void {
    append(serviceLog, { what, ...(member ? { member } : {}), ...described(problem, member !== undefined && hasHeard(member)) })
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
        const body = JSON.stringify(record)
        if (Buffer.byteLength(body) > MAX_RECORD_BYTES) throw new Error('The record is too large.')
        writeFileSync(join(records, `${record.id}.json`), body)
        return true
      } catch (problem) {
        error('record', problem, record.id)
        return false
      }
    },
    saveMessages(id, kept) {
      try {
        writeFileSync(join(said, `${id}.json`), JSON.stringify(kept))
      } catch (problem) {
        error('messages', problem, id)
      }
    },
    messages(id) {
      const path = join(said, `${id}.json`)
      return (existsSync(path) ? keptIn(readFileSync(path, 'utf8')) : undefined) ?? { messages: [], isCut: false }
    },
    saveChoices(id, choices) {
      try {
        writeFileSync(join(chosen, `${id}.json`), JSON.stringify(choices))
      } catch (problem) {
        error('choices', problem, id)
      }
    },
    choices(id) {
      try {
        const kept = JSON.parse(readFileSync(join(chosen, `${id}.json`), 'utf8'))
        return isChoices(kept) && !Array.isArray(kept) ? (kept as Choices) : undefined
      } catch {
        return undefined
      }
    },
    started: line => append(startLog, line),
    error,
    noted: line => append(serviceLog, line),
    prune() {
      dropOldLines(startLog)
      dropOldLines(serviceLog)
      const old = load().filter(record => !isLive(record) && record.stateAt < Date.now() - KEPT_MS)
      for (const { id } of old) for (const place of [said, chosen, records]) rmSync(join(place, `${id}.json`), { force: true })
      // An older copy of the service prunes a record and leaves this file.
      for (const file of readdirSync(chosen)) if (!existsSync(join(records, file))) rmSync(join(chosen, file), { force: true })
      return old.map(({ id }) => id)
    },
    saveResumes(members) {
      try {
        writeFileSync(resumes, JSON.stringify({ at: Date.now(), members }))
        return true
      } catch (problem) {
        error('resumes', problem)
        return false
      }
    },
    takeResumes() {
      try {
        const size = statSync(resumes, { throwIfNoEntry: false })?.size
        if (size === undefined) return []
        const kept = size <= MAX_RECORD_BYTES ? JSON.parse(readFileSync(resumes, 'utf8')) : undefined
        return isResumes(kept) && Date.now() - kept.at <= RESUMES_MS ? (kept.members as Resume[]) : []
      } catch {
        return []
      } finally {
        rmSync(resumes, { force: true })
      }
    },
    saveHolding(ids) {
      try {
        if (ids.length > 0) writeFileSync(holding, JSON.stringify(ids))
        else rmSync(holding, { force: true })
      } catch (problem) {
        error('holding', problem)
      }
    },
    takeHolding() {
      try {
        const size = statSync(holding, { throwIfNoEntry: false })?.size
        const kept = size !== undefined && size <= MAX_RECORD_BYTES ? JSON.parse(readFileSync(holding, 'utf8')) : undefined
        return isHolding(kept) ? (kept as string[]) : []
      } catch {
        return []
      } finally {
        rmSync(holding, { force: true })
      }
    },
  }
}
