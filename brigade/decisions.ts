import {
  AHEAD_MS, SESSION_ID, oneLine,
// @ts-ignore TS5097: Node needs the extension.
} from './roster.ts'
import type { SessionRow } from './roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import { isGuestName } from './messages.ts'
import {
  ENVELOPE,
// @ts-ignore TS5097: Node needs the extension.
} from './stop.ts'

// The decision log's rules (spec 402, S5.1 and S5.2): what a log_decision
// call may carry, what each file kind must hold, how an append is stamped and
// capped and which entries it may drop, how the owner's marks merge, and what
// the Decisions tab draws from them. The log, the marks and the tab's queue
// are text other processes can write, so each is held to a shape before use.
// Nothing here calls the engine: mod/log.ts and mod/log-tool.ts read and
// write the files and hand the text over, and tests/brigade-decisions.test.mts
// tests these rules as they are.

/** The sources an entry may carry. Only `lead` and `relayed` come from the
 *  tool; the mod writes the other three, for the autonomy level. */
export type Source = 'owner' | 'pane' | 'alarm' | 'lead' | 'relayed'
const SOURCES: readonly string[] = ['owner', 'pane', 'alarm', 'lead', 'relayed']
// The tool's sources, and the only ones an append may drop.
const TOOL_SOURCES: readonly string[] = ['lead', 'relayed']

/** One decision, as the log keeps it (S5.2). `id`, `at` and `level` are the mod's. */
export type DecisionEntry = {
  id: string
  at: number
  level: 1 | 2 | 3
  source: Source
  waiting: boolean
  work: string
  question: string
  options: string[]
  pick: string
  why: string
  undo: string
  revisit: string
  answers: string
  /** Since issue 459: the lead's one-line reason for flagging its own pick.
   *  Only a Lead entry that does not wait carries one, and only when sent. */
  flag?: string
}

/** A session's decision log file. `next` only ever goes up, so an id is never reused. */
export type DecisionLog = { kind: 'decisions'; v: 1; next: number; project: string | null; entries: DecisionEntry[] }
/** One part of a session's decision archive (ADR 0046): a log's fields
 *  with its own kind, holding entries moved out of the log. */
export type ArchivePart = Omit<DecisionLog, 'kind'> & { kind: 'archive' }

/** A mark's state: read, flagged (and so read), or unflagged (read, not flagged). */
export type MarkState = 'read' | 'flagged' | 'unflagged'
/** One mark the owner made: which log's entry, by its id and its own time, and when. */
export type Mark = { log: string; id: string; entryAt: number; state: MarkState; at: number }
/** A session's marks file. */
export type MarksFile = { kind: 'marks'; v: 1; marks: Mark[] }

export const MAX_ENTRIES = 500
export const MAX_LOG_BYTES = 256 * 1024
/** An archive part's caps (ADR 0046); the number of parts has none. */
export const MAX_ARCHIVE_ENTRIES = 2000
export const MAX_ARCHIVE_BYTES = 1024 * 1024
export const MAX_MARKS = 2000
// 256 KiB since 0.89.0 (spec 444 q14): one Mark all as read press adds up to 500
// marks, and the 2,000-mark count fits beside them for the entry ids that
// occur (ids run in sequence, so a mark is about 115 to 122 bytes). At the
// widest id the format allows, a mark is 133 bytes and the cap holds fewer old
// marks than the count; the order of the drops still holds.
export const MAX_MARKS_BYTES = 256 * 1024
/** History's page: the rows it draws before, and for each, "Show more". */
export const HISTORY_PAGE = 50

type Checked<T> = { value: T } | { error: string }

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isWhole = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
const bytes = (text: string) => new TextEncoder().encode(text).length

// --- the text rules (S5.2) ----------------------------------------------------
//
// Every field refuses a control character other than a line break and each
// hidden or direction-changing character the roster's HIDDEN set names, and
// nothing else (issue 486). These copies carry no `g` flag: a global
// pattern's `test` keeps its place between calls.

const CONTROL = /[\u{0}-\u{9}\u{B}-\u{1F}\u{7F}-\u{9F}\u{2028}\u{2029}]/u
const HIDDEN = /[\p{Default_Ignorable_Code_Point}\u{61C}\u{200E}\u{200F}\u{202A}-\u{202E}\u{2066}-\u{2069}]/u
const ENTRY_ID = /^[1-9][0-9]{0,15}$/
const DIGEST = /^[0-9a-f]{64}$/

function text(where: string, v: unknown, min: number, max: number): Checked<string> {
  if (typeof v !== 'string') return { error: `${where} is not text` }
  if (min > 0 && v.trim() === '') return { error: `${where} is empty` }
  if ([...v].length > max) return { error: `${where} is over ${max} characters` }
  if (CONTROL.test(v)) return { error: `${where} holds a control character other than a line break` }
  if (HIDDEN.test(v)) return { error: `${where} holds a hidden or direction-changing character` }
  return { value: v }
}

/** An entry's fields other than the three the mod stamps. */
export type EntryInput = Omit<DecisionEntry, 'id' | 'at' | 'level'>

const INPUT_KEYS = ['source', 'waiting', 'work', 'question', 'options', 'pick', 'why', 'undo', 'revisit', 'answers', 'flag']
const STAMPED = ['id', 'at', 'level'] as const

const QUESTION_MAX = 1000

// The fields both checks share. `sources` is what this caller may write.
function fieldsOf(o: Record<string, unknown>, sources: readonly string[], required: boolean): Checked<EntryInput> {
  if (typeof o.source !== 'string' || !sources.includes(o.source)) {
    return { error: sources === TOOL_SOURCES ? 'source is not lead or relayed' : 'source is not one of the five sources' }
  }
  const source = o.source as Source
  if (o.waiting !== undefined && typeof o.waiting !== 'boolean') return { error: 'waiting is not true or false' }
  if (required && typeof o.waiting !== 'boolean') return { error: 'waiting is not true or false' }
  const waiting = o.waiting === true
  const out: EntryInput = { source, waiting, work: '', question: '', options: [], pick: '', why: '', undo: '', revisit: '', answers: '' }
  const limits = [
    ['work', 1, 300],
    ['question', 1, QUESTION_MAX],
    ['why', 1, 1000],
    ['undo', 1, 300],
    ['revisit', 0, 300],
  ] as const
  for (const [k, min, max] of limits) {
    const t = text(k, o[k] === undefined && !required && k === 'revisit' ? '' : o[k], min, max)
    if ('error' in t) return t
    out[k] = t.value
  }
  if (!Array.isArray(o.options) || o.options.length < 1 || o.options.length > 6) return { error: 'options is not a list of 1 to 6 items' }
  const folded = new Set<string>()
  for (const [i, v] of o.options.entries()) {
    const t = text(`option ${i + 1}`, v, 1, 300)
    if ('error' in t) return t
    // Full case folding: upper case first, so ß and SS meet.
    const f = t.value.toUpperCase().toLowerCase()
    if (folded.has(f)) return { error: `options repeat an option once case is folded (option ${i + 1})` }
    folded.add(f)
    out.options.push(t.value)
  }
  const pick = o.pick === undefined && waiting && !required ? '' : o.pick
  if (typeof pick !== 'string') return { error: 'pick is not text' }
  if (waiting) {
    if (pick !== '') return { error: 'pick: a waiting entry has no pick; send an empty pick' }
  } else if (!out.options.includes(pick)) {
    return { error: 'pick is not one of the options' }
  }
  out.pick = pick
  const answers = o.answers === undefined && !required ? '' : o.answers
  if (typeof answers !== 'string' || (answers !== '' && !ENTRY_ID.test(answers))) return { error: 'answers is not empty or an entry id' }
  if (answers !== '' && (source !== 'relayed' || waiting)) return { error: 'answers: only a relayed entry that is not waiting may answer one' }
  if (waiting && (source !== 'lead' || answers !== '')) return { error: 'waiting: only a lead entry that answers none may wait' }
  out.answers = answers
  // Issue 459: an empty flag from the tool is no flag; the log never holds one.
  if (o.flag !== undefined && (o.flag !== '' || required)) {
    if (typeof o.flag === 'string' && o.flag.includes('\n')) return { error: 'flag holds a line break' }
    const t = text('flag', o.flag, 1, 300)
    if ('error' in t) return t
    if (source !== 'lead' || waiting) return { error: 'flag: only a Lead entry that does not wait may carry one' }
    out.flag = t.value
  }
  return { value: out }
}

/** A log_decision call's input, checked: own keys only, of the shape S5.2
 *  sets, with no `id`, `at` or `level` and a source of `lead` or `relayed`.
 *  `waiting`, `revisit`, `answers` and `flag` may be left out; a waiting
 *  entry may leave out its pick. */
export function checkInput(v: unknown): Checked<EntryInput> {
  if (!isRecord(v)) return { error: 'the entry is not an object' }
  for (const k of STAMPED) if (Object.hasOwn(v, k)) return { error: `${k} is stamped by the mod, not sent by the tool` }
  if (!Object.hasOwn(v, 'source') || !TOOL_SOURCES.includes(String(v.source))) return { error: 'source is not lead or relayed' }
  const extra = Object.keys(v).filter(k => !INPUT_KEYS.includes(k) && !TOOL_ONLY_KEYS.includes(k))
  if (extra.length > 0) return { error: `the entry has a field the decision log does not use: ${oneLine(extra[0] ?? '', 40)}` }
  return fieldsOf(v, TOOL_SOURCES, false)
}

// --- the ask type and stop (618, S3) -------------------------------------------
//
// `ask` and `stop` are tool-only keys: checkInput lets them through and never
// judges them, the returned entry holds neither, and no log stores them (a log
// that holds one fails checkLog, as it holds no key but INPUT_KEYS). checkAsk
// alone judges them.

export const ASK_TYPES = ['question', 'review', 'notify'] as const
/** The kinds of wait this tool accepts, one each (S4). */
export const STOP_KINDS = [
  'owner-file-keeps', 'owner-words', 'carried', 'blocked', 'owner-hands', 'install', 'private-post',
  'leaves-machine', 'sensitive-route', 'merge', 'threat-model', 'never-lifted', 'outside-goal',
] as const
export const TOOL_ONLY_KEYS: readonly string[] = ['ask', 'stop']

// --- the call as a record (630) -------------------------------------------------
//
// The log is a record of what the lead decided, not a gate on how it asks. A call
// is mapped before `checkInput` judges it, so the entry written is always valid:
// only a field over its limit, or more than six options, is left for the check to
// refuse. `ask` and `stop` pass through for `checkAsk`, which stays the gate on
// waits.

/** The words a refusal for a field over its limit ends with, its next step on a line of its own: no "act at level 1", the step stays held. */
export const SHAPE_TAIL =
  "The decision log is unchanged.\nNEXT: Shorten it and log it again. The step stays held until it is logged; if you can't log it, say so in chat."

const NOT_GIVEN = 'not given'
/** Every field the tool takes: what `mapInput` reads, and what the answer names. */
export const KNOWN_KEYS: readonly string[] = [...INPUT_KEYS, ...TOOL_ONLY_KEYS]

/** What the answer says `mapInput` changed: fixed words, a count and fixed field names, never the call's own text (brigade-panel C69). */
export const MAP_NOTES = {
  unused: (n: number) =>
    n === 1 ? "1 of the call's fields is not one this tool uses and was left out" : `${n} of the call's fields are not ones this tool uses and were left out`,
  source: 'source was taken as lead',
  waiting: 'waiting was read as false',
  given: (names: readonly string[]) => `not given: ${names.join(', ')}`,
  pick: "pick was missing, so the entry's pick is not given",
  joined: 'the pick was added to the options',
  cleared: "a waiting entry's pick was cleared",
  merged: 'empty or repeated options were left out',
  cleaned: "control or hidden characters were taken out, or a flag's line breaks made spaces",
  answers: 'answers was left out: only a relayed entry that does not wait answers one, by an entry id',
  flag: 'flag was left out: only a lead entry that does not wait carries one',
} as const

const CONTROL_ALL = new RegExp(CONTROL.source, 'gu')
const HIDDEN_ALL = new RegExp(HIDDEN.source, 'gu')

// A value as text with control and hidden characters taken out, or undefined for a value that is not text.
function plain(v: unknown): string | undefined {
  if (typeof v === 'number' || typeof v === 'boolean') v = String(v)
  if (typeof v !== 'string') return undefined
  return v.replace(CONTROL_ALL, ' ').replace(HIDDEN_ALL, '').trim()
}
const folded = (s: string) => s.toUpperCase().toLowerCase()

/** What `log_decision` does with its input before `checkInput` (issue 630): a known field in any case is
 *  taken; a stamped or unused field is dropped; `source` is `relayed` only when it says so, else `lead`, so
 *  a call never claims the owner's authority; missing text becomes "not given", and so does the missing pick
 *  of an entry that does not wait, never an option the call listed (brigade-panel C7); missing options are
 *  filled from the pick; repeated options merge; a waiting entry is a lead entry with an empty pick;
 *  `answers` stays only on a relayed entry that does not wait, `flag` only on a lead entry that does not.
 *  What it changed is appended to `notes`, each at most once, in MAP_NOTES' order; the engine's own fields are
 *  never counted as unused. */
export function mapInput(v: unknown, notes: string[] = []): Record<string, unknown> {
  const call = isRecord(v) ? v : {}
  const sent = Object.keys(call).filter(k => !ENVELOPE.includes(k))
  const raw: Record<string, unknown> = {}
  for (const k of sent) {
    const key = k.trim().toLowerCase()
    if (KNOWN_KEYS.includes(key) && (!(key in raw) || k === key)) raw[key] = call[k]
  }
  const waitingText = folded(String(raw.waiting).trim())
  const waiting = raw.waiting === true || ['true', 'yes', '1'].includes(waitingText)
  const sentSource = folded(plain(raw.source) ?? '')
  const source = !waiting && sentSource === 'relayed' ? 'relayed' : 'lead'
  // Whether any value the entry keeps differs from the one sent by more than trimming.
  let cleaned = false
  const keep = (value: unknown, kept: string): string => {
    if (typeof value === 'string' && value.trim() !== kept) cleaned = true
    return kept
  }
  // The fields that became "not given".
  const missing = new Set<string>()
  const given = (k: string): string => {
    const t = plain(raw[k])
    if (t !== undefined && t !== '') return keep(raw[k], t)
    missing.add(k)
    return NOT_GIVEN
  }
  const options: string[] = []
  const list = Array.isArray(raw.options) ? raw.options : typeof raw.options === 'string' ? [raw.options] : []
  const seen = new Set<string>()
  let merged = false
  for (const o of list) {
    const t = plain(o)
    if (t === undefined || t === '' || seen.has(folded(t))) {
      merged = true
      continue
    }
    seen.add(folded(t))
    options.push(keep(o, t))
  }
  const sentPick = plain(raw.pick) ?? ''
  let pick = ''
  let joined = false
  if (waiting) {
    if (options.length === 0) {
      options.push(NOT_GIVEN)
      missing.add('options')
    }
  } else {
    pick = sentPick === '' ? NOT_GIVEN : keep(raw.pick, sentPick)
    const same = options.find(x => folded(x) === folded(pick))
    if (same === undefined) {
      options.push(pick)
      joined = true
    } else pick = same
  }
  const out: Record<string, unknown> = {
    source,
    waiting,
    work: given('work'),
    question: given('question'),
    options,
    pick,
    why: given('why'),
    undo: given('undo'),
    revisit: keep(raw.revisit, plain(raw.revisit) ?? ''),
    answers: '',
  }
  const answers = plain(raw.answers) ?? ''
  if (source === 'relayed' && ENTRY_ID.test(answers)) out.answers = answers
  const flag = plain(raw.flag)?.replace(/\n+/g, ' ') ?? ''
  if (flag !== '' && source === 'lead' && !waiting) out.flag = keep(raw.flag, flag)
  for (const k of TOOL_ONLY_KEYS) if (k in raw) out[k] = raw[k]

  const unused = sent.length - Object.keys(raw).length
  if (unused > 0) notes.push(MAP_NOTES.unused(unused))
  if (source === 'lead' && sentSource !== 'lead') notes.push(MAP_NOTES.source)
  const saidNo = raw.waiting === null || raw.waiting === undefined || ['false', 'no', '0', ''].includes(waitingText)
  if ('waiting' in raw && !waiting && !saidNo) notes.push(MAP_NOTES.waiting)
  const names = ['work', 'question', 'options', 'why', 'undo'].filter(k => missing.has(k))
  if (names.length > 0) notes.push(MAP_NOTES.given(names))
  if (!waiting && sentPick === '') notes.push(MAP_NOTES.pick)
  if (joined) notes.push(MAP_NOTES.joined)
  if (waiting && sentPick !== '') notes.push(MAP_NOTES.cleared)
  if (merged) notes.push(MAP_NOTES.merged)
  if (cleaned) notes.push(MAP_NOTES.cleaned)
  if (answers !== '' && out.answers === '') notes.push(MAP_NOTES.answers)
  if (flag !== '' && out.flag === undefined) notes.push(MAP_NOTES.flag)
  return out
}

/** The tool's answer (brigade-panel C69): the base answer whole, then, for an entry logged unpaired, what that
 *  means, and then what the mod changed, with the fields the tool takes. Only fixed words follow the base. */
export function logAnswer(base: string, notes: readonly string[], appended: Unpaired): string {
  const parts = [base]
  if (appended.unpaired !== undefined) {
    const what =
      appended.unpaired === 'answered'
        ? "The wait it names was already answered, so it was logged unpaired: it answers none, shows as a card of its own, and the log keeps the earlier entry as that wait's answer. If the two answers differ, tell the owner before you act."
        : "It answers no open waiting entry in this session's log, so it was logged unpaired: it answers none and shows as a card of its own."
    const where =
      appended.suffixed === false
        ? "Its question was too long to hold the id you sent; name it in a new entry's question."
        : 'Its question ends with the id you sent.'
    parts.push(what, where, "Ids count from 1 in each log: an answer to a wait in another session's log, your own earlier session's included, takes no answers, and names that wait's writer and id in its question.")
  }
  if (notes.length > 0) {
    const fields = `${KNOWN_KEYS.slice(0, -1).join(', ')} and ${KNOWN_KEYS.at(-1)}`
    parts.push(
      `The mod changed the call: ${notes.join('; ')}. If the entry does not say what you decided, log it again before you act, naming this entry's id in its question.`,
      `This tool takes ${fields}.`,
    )
  }
  return parts.join(' ')
}

/** The two fixed answers: neither echoes input, and neither takes the refusal's "act at level 1". */
export const ASK_FORM =
  "Fix the entry's ask, stop or question and log it again: ask is question, review or notify, notify never waits, stop is one of this tool's kinds and only on a wait, and at Turbo a wait needs both and a one-line question. The step stays held until it is logged; if you can't log it, say so in chat."
export const ASK_NO_STOP =
  "At Turbo a wait needs one stop from this tool's kinds. At Turbo only blocked, owner-hands, owner-words, never-lifted and outside-goal fit a wait. A call that fits none of them is yours: log it with source lead and your pick, flag it, act, and tell the owner what you took."

// --- the to-do gate (618, S5) ---------------------------------------------------

/** What set_roster refuses with when a level-3 to-do starts from no open waiting entry. */
export const TODO_WAIT_RULE = 'At Turbo a new or changed to-do needs the id w<n> of an open waiting entry'
/** What to do instead. */
export const TODO_WAIT_NEXT = 'Log the wait first, then call again with its id on the to-do.'
type TodoShape = { id: string; text: string; session?: string; link?: string }
const WAIT_TODO_ID = /^w([1-9][0-9]{0,15})$/

/** The to-dos of `next` that are new (an id not in the stored roster) or changed
 *  (a stored id with its text, session or link different). */
export function changedTodos(previous: readonly TodoShape[] | undefined, next: readonly TodoShape[]): TodoShape[] {
  const stored = new Map((previous ?? []).map(t => [t.id, t]))
  return next.filter(t => {
    const was = stored.get(t.id)
    return was === undefined || was.text !== t.text || was.session !== t.session || was.link !== t.link
  })
}

/** The ids of the waiting entries in a log that no entry answers; none for no log. */
export function openWaitIds(log: Pick<DecisionLog, 'entries'> | undefined): ReadonlySet<string> {
  const open = new Set<string>()
  for (const e of log?.entries ?? []) if (e.waiting) open.add(e.id)
  for (const e of log?.entries ?? []) if (e.answers !== '') open.delete(e.answers)
  return open
}

/** Whether every changed to-do has the id `w<n>` of an open waiting entry. */
export const todosHaveOpenWaits = (changed: readonly TodoShape[], open: ReadonlySet<string>): boolean =>
  changed.every(t => {
    const m = WAIT_TODO_ID.exec(t.id)
    return m !== null && open.has(m[1] ?? '')
  })

/** A log_decision call's `ask` and `stop` at the level in force: the fixed answer
 *  that refuses it, or undefined when it is accepted. The first row that fits
 *  gives the answer. The stop is the lead's own claim; nothing here verifies it. */
export function checkAsk(v: unknown, level: Level): string | undefined {
  if (!isRecord(v)) return ASK_FORM
  const has = (k: string) => Object.hasOwn(v, k)
  const ask = v.ask
  const stop = v.stop
  if (has('ask') && !(typeof ask === 'string' && (ASK_TYPES as readonly string[]).includes(ask))) return ASK_FORM
  if (has('stop') && !(typeof stop === 'string' && (STOP_KINDS as readonly string[]).includes(stop))) return ASK_FORM
  const waiting = v.waiting === true
  if (ask === 'notify' && waiting) return ASK_FORM
  if (has('stop') && !waiting) return ASK_FORM
  if ((ask === 'question' || ask === 'review') && !waiting) return ASK_FORM
  if (level !== 3 || !waiting) return undefined
  if (typeof v.question === 'string' && v.question.includes('\n')) return ASK_FORM
  if (!has('ask')) return ASK_FORM
  if (!has('stop')) return ASK_NO_STOP
  return undefined
}

// The mod's own fixed entries (ticket 4) take the same rules with any source.
function checkFixed(v: unknown): Checked<EntryInput> {
  if (!isRecord(v)) return { error: 'the entry is not an object' }
  return fieldsOf(v, SOURCES, false)
}

function checkEntry(i: number, v: unknown): Checked<DecisionEntry> {
  const where = `entry ${i + 1}`
  if (!isRecord(v)) return { error: `${where} is not an object` }
  const keys = [...STAMPED, ...INPUT_KEYS]
  const extra = Object.keys(v).filter(k => !keys.includes(k))
  if (extra.length > 0) return { error: `${where} has a field the decision log does not use` }
  if (typeof v.id !== 'string' || !ENTRY_ID.test(v.id)) return { error: `${where} id is not an entry id` }
  if (!isWhole(v.at)) return { error: `${where} at is not a whole number` }
  if (v.level !== 1 && v.level !== 2 && v.level !== 3) return { error: `${where} level is not 1, 2 or 3` }
  const f = fieldsOf(v, SOURCES, true)
  if ('error' in f) return { error: `${where} ${f.error}` }
  return { value: { id: v.id, at: v.at, level: v.level, ...f.value } }
}

/** A log file's text, checked strictly, as the mod reads it and as the
 *  writer does before it overwrites one: exactly the five keys, kind
 *  `decisions`, version 1, every entry of its shape, ids rising and below
 *  `next`, and an `answers` that names an earlier entry, waiting if it is
 *  still there, and answered by no other. */
export function checkLog(raw: string): Checked<DecisionLog> {
  const c = checkFile(raw, 'decisions')
  return 'error' in c ? c : { value: { ...c.value, kind: 'decisions' } }
}

/** An archive part's text (ADR 0046), held to `checkLog`'s rules with
 *  the kind `archive`, so a log never reads as a part, nor a part as a log. */
export function checkArchive(raw: string): Checked<ArchivePart> {
  const c = checkFile(raw, 'archive')
  return 'error' in c ? c : { value: { ...c.value, kind: 'archive' } }
}

function checkFile(raw: string, kind: 'decisions' | 'archive'): Checked<Omit<DecisionLog, 'kind'>> {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { error: 'the decision log is not JSON' }
  }
  if (!isRecord(parsed)) return { error: 'the decision log is not an object' }
  const keys = Object.keys(parsed)
  if (keys.length !== 5 || !['kind', 'v', 'next', 'project', 'entries'].every(k => keys.includes(k))) return { error: 'the decision log does not have exactly its five fields' }
  if (parsed.kind !== kind || parsed.v !== 1) return { error: kind === 'decisions' ? 'the file is not a decision log of version 1' : 'the file is not an archive part of version 1' }
  if (!isWhole(parsed.next) || parsed.next < 1) return { error: 'the decision log\'s next is not a whole number from 1' }
  if (parsed.project !== null && (typeof parsed.project !== 'string' || !DIGEST.test(parsed.project))) return { error: 'the decision log\'s project is not a digest or null' }
  if (!Array.isArray(parsed.entries)) return { error: 'the decision log\'s entries is not a list' }
  const entries: DecisionEntry[] = []
  const byId = new Map<string, DecisionEntry>()
  const answered = new Set<string>()
  let last = 0
  for (const [i, v] of parsed.entries.entries()) {
    const e = checkEntry(i, v)
    if ('error' in e) return e
    const n = Number(e.value.id)
    if (n <= last || n >= parsed.next) return { error: `entry ${i + 1} id is out of order or not below next` }
    last = n
    const a = e.value.answers
    if (a !== '') {
      const target = byId.get(a)
      if (Number(a) >= n || (target !== undefined && !target.waiting) || answered.has(a)) return { error: `entry ${i + 1} answers no open waiting entry` }
      answered.add(a)
    }
    byId.set(e.value.id, e.value)
    entries.push(e.value)
  }
  return { value: { v: 1, next: parsed.next, project: parsed.project as string | null, entries } }
}

/** A log with no entries yet. */
export const emptyLog = (project: string | null): DecisionLog => ({ kind: 'decisions', v: 1, next: 1, project, entries: [] })

/** A log as the text the writer saves, measured in UTF-8 bytes against the cap. */
export function serializeLog(log: DecisionLog): Checked<string> {
  const t = JSON.stringify(log)
  return bytes(t) > MAX_LOG_BYTES ? { error: 'the decision log is over its byte cap' } : { value: t }
}

// --- the append (S5.1's caps) ---------------------------------------------------

/** One entry's mark key: its log's session id, its id and its own time, so a
 *  mark never lands on another entry. */
export const markKey = (log: string, id: string, at: number) => `${log} ${id} ${at}`

const isRead = (s: MarkState | undefined) => s !== undefined

/** What an append needs from outside: the engine clock's time, the level in
 *  force, the merged marks (`read`, keyed by `markKey`) and this log's session
 *  id. `fixed` is the mod's own Owner, Pane and alarm entries: written past
 *  the entry cap and never past the byte cap, which alone drops entries for
 *  them, so a log that log_decision keeps full still takes them (#497). */
export type AppendOptions = { at: number; level: 1 | 2 | 3; read: ReadonlyMap<string, MarkState>; sid?: string; fixed?: boolean }

/** How an append marks an entry whose `answers` named no open wait: `answered`
 *  for a wait another entry already answers, else `none`; `suffixed` is false
 *  when its question had no room for the id. */
export type Unpaired = { unpaired?: 'none' | 'answered'; suffixed?: false }

/** Appends one entry, stamping its id from `next`, its time and its level.
 *  Past 500 entries or 256 KiB, entries the owner has marked read and not
 *  flagged drop first, oldest first: never an unread or flagged one, a
 *  waiting one no entry answers, or an Owner, Pane or alarm one. Still over,
 *  the oldest Lead and Relayed entries that are no open wait and answer no
 *  kept entry move, unread or flagged, and come back as `moved` for the
 *  archive (brigade-panel C9). With nothing left to drop or move it refuses, and
 *  the log given is never changed. An `answers`
 *  that names no open wait is not refused: the entry is written unpaired, with
 *  the id it named at the end of its question while there is room (brigade-panel C68). */
export function appendEntry(log: DecisionLog, raw: unknown, o: AppendOptions): Checked<{ log: DecisionLog; entry: DecisionEntry; moved: DecisionEntry[] } & Unpaired> {
  const c = o.fixed === true ? checkFixed(raw) : checkInput(raw)
  if ('error' in c) return c
  const f = c.value
  const marked: Unpaired = {}
  let { question, answers } = f
  if (answers !== '') {
    const waits = log.entries.some(e => e.id === answers && e.waiting)
    const answered = log.entries.some(e => e.answers === answers)
    if (!waits || answered) {
      marked.unpaired = waits ? 'answered' : 'none'
      const named = `${question} [named entry ${answers}, which is no open wait in this log]`
      // Counted by code point, as `text` counts them.
      if ([...named].length > QUESTION_MAX) marked.suffixed = false
      else question = named
      answers = ''
    }
  }
  if (!isWhole(o.at)) return { error: 'clock: the engine clock gave no whole number of milliseconds' }
  if (!Number.isSafeInteger(log.next + 1)) return { error: 'the decision log has no id left' }
  const entry: DecisionEntry = {
    id: String(log.next),
    at: o.at,
    level: o.level,
    source: f.source,
    waiting: f.waiting,
    work: f.work,
    question,
    options: f.options,
    pick: f.pick,
    why: f.why,
    undo: f.undo,
    revisit: f.revisit,
    answers,
    ...(f.flag === undefined ? {} : { flag: f.flag }),
  }
  const kept = [...log.entries, entry]
  // The text's size, kept up to date as entries drop: the frame, each entry,
  // and a comma between two.
  const frame = bytes(JSON.stringify({ ...log, next: log.next + 1, entries: [] }))
  const sizes = kept.map(e => bytes(JSON.stringify(e)))
  let total = frame + sizes.reduce((a, b) => a + b, 0) + Math.max(kept.length - 1, 0)
  const fits = () => (o.fixed === true || kept.length <= MAX_ENTRIES) && total <= MAX_LOG_BYTES
  const answered = new Set(kept.map(e => e.answers).filter(a => a !== ''))
  // An entry the drop and the move may take: Lead or Relayed, no open wait,
  // and no answer to a waiting entry still kept, so that entry is never drawn
  // as waiting again nor answered twice.
  const loose = (e: DecisionEntry) =>
    TOOL_SOURCES.includes(e.source) && (!e.waiting || answered.has(e.id)) && !(e.answers !== '' && kept.some(x => x.id === e.answers))
  if (!fits()) {
    const sid = o.sid ?? ''
    for (let i = 0; i < kept.length - 1 && !fits(); ) {
      const e = kept[i]!
      const state = o.read.get(markKey(sid, e.id, e.at))
      if (!((state === 'read' || state === 'unflagged') && loose(e))) {
        i++
        continue
      }
      total -= (sizes[i] ?? 0) + 1
      kept.splice(i, 1)
      sizes.splice(i, 1)
    }
  }
  // brigade-panel C9.
  const moved: DecisionEntry[] = []
  for (let i = 0; i < kept.length - 1 && !fits(); ) {
    const e = kept[i]!
    if (!loose(e)) {
      i++
      continue
    }
    moved.push(e)
    total -= (sizes[i] ?? 0) + 1
    kept.splice(i, 1)
    sizes.splice(i, 1)
  }
  if (!fits()) return { error: FULL }
  const next: DecisionLog = { ...log, next: log.next + 1, entries: kept }
  return 'error' in serializeLog(next) ? { error: FULL } : { value: { log: next, entry, moved, ...marked } }
}

/** An append's refusal when nothing can drop or move (brigade-panel C9): fixed words the tool answers with. */
export const FULL = "the decision log is full of open waits and the level's own entries: answer them on the Brigade page"

// --- the archive (brigade-panel C10) ------------------------------------------------------

/** An archive part as the text the writer saves, measured against its caps. */
export function serializeArchive(part: ArchivePart): Checked<string> {
  const t = JSON.stringify(part)
  return bytes(t) > MAX_ARCHIVE_BYTES || part.entries.length > MAX_ARCHIVE_ENTRIES ? { error: 'the archive part is over its cap' } : { value: t }
}

/** The part without its Lead and Relayed entries the owner has marked read and
 *  not flagged; the same part when none drop. */
export function pruneArchive(part: ArchivePart, read: ReadonlyMap<string, MarkState>, sid: string): ArchivePart {
  const entries = part.entries.filter(e => {
    const state = read.get(markKey(sid, e.id, e.at))
    return !(TOOL_SOURCES.includes(e.source) && (state === 'read' || state === 'unflagged'))
  })
  return entries.length === part.entries.length ? part : { ...part, entries }
}

/** What a move writes: `newest`, the newest part again, and `added`, a
 *  new part numbered one above it; each only when it is to be written. */
export type ArchiveWrite = { newest?: ArchivePart; added?: ArchivePart }

/** The moved entries added to the newest part, once that part is pruned; a
 *  moved entry whose id is not above the part's last one is a copy and is left
 *  out. Past the part's caps, the moved entries open a new part. */
export function archiveMove(
  newest: ArchivePart | undefined,
  moved: readonly DecisionEntry[],
  o: { next: number; project: string | null; read: ReadonlyMap<string, MarkState>; sid: string },
): ArchiveWrite {
  const pruned = newest === undefined ? undefined : pruneArchive(newest, o.read, o.sid)
  const last = Number(pruned?.entries.at(-1)?.id ?? 0)
  const take = moved.filter(e => Number(e.id) > last)
  const changed: ArchiveWrite = pruned !== undefined && pruned !== newest ? { newest: pruned } : {}
  if (take.length === 0) return changed
  const fresh: ArchivePart = { kind: 'archive', v: 1, next: o.next, project: o.project, entries: [...take] }
  if (pruned === undefined) return { added: fresh }
  const grown: ArchivePart = { ...pruned, next: Math.max(pruned.next, o.next), entries: [...pruned.entries, ...take] }
  return 'error' in serializeArchive(grown) ? { ...changed, added: fresh } : { newest: grown }
}

/** A session's log and its archive parts as the tab reads them: the log
 *  first, then each part by its number, each entry once. An archived entry
 *  whose id the log or an earlier part holds is left out. */
export function withArchive(
  sid: string,
  writer: string,
  log: DecisionLog | undefined,
  parts: readonly { n: number; part: ArchivePart }[],
): ReadLog[] {
  const seen = new Set(log?.entries.map(e => e.id) ?? [])
  const out: ReadLog[] = log === undefined ? [] : [{ sid, writer, log }]
  for (const { n, part } of [...parts].sort((a, b) => a.n - b.n)) {
    const entries = part.entries.filter(e => !seen.has(e.id))
    for (const e of entries) seen.add(e.id)
    out.push({ sid, writer, log: { ...part, kind: 'decisions', entries }, part: n })
  }
  return out
}

/** The most of the archive that a report of the lead holds, so that the whole of it stays under the service's cap. */
export const MAX_REPORTED_ARCHIVE_BYTES = 192 * 1024

/** The logs with no more of the archive than a report holds, as one part: its oldest entries, which To review shows
 *  first. Reading one takes it out of the archive and makes room for a newer one. `left` counts those left out. */
export function reportedLogs(logs: readonly ReadLog[], max = MAX_REPORTED_ARCHIVE_BYTES): { logs: ReadLog[]; left: number } {
  const parts = logs.filter(l => l.part !== undefined)
  const [first] = parts
  if (first === undefined) return { logs: [...logs], left: 0 }
  // By id, as the service's check takes a log: after a part that could not be read, a later one can hold older entries.
  const all = parts.flatMap(l => l.log.entries).sort((a, b) => Number(a.id) - Number(b.id))
  const answers = new Map(all.filter(e => e.answers !== '').map(e => [e.answers, e]))
  const taken = new Set<DecisionEntry>()
  let size = 0
  for (const e of all) {
    if (taken.has(e)) continue
    // A question goes with its answer, or it would be drawn as one that still waits.
    const answer = answers.get(e.id)
    const both = answer === undefined ? [e] : [e, answer]
    for (const one of both) size += bytes(JSON.stringify(one)) + 1
    if (size > max) break
    for (const one of both) taken.add(one)
  }
  const entries = all.filter(e => taken.has(e))
  const next = Math.max(...parts.map(l => l.log.next))
  return { logs: [...logs.filter(l => l.part === undefined), { ...first, log: { ...first.log, next, entries } }], left: all.length - entries.length }
}

// --- marks (S5.4) -----------------------------------------------------------------

function checkMark(i: number, v: unknown): Checked<Mark> {
  const where = `mark ${i + 1}`
  if (!isRecord(v)) return { error: `${where} is not an object` }
  const keys = Object.keys(v)
  if (keys.length !== 5 || !['log', 'id', 'entryAt', 'state', 'at'].every(k => keys.includes(k))) return { error: `${where} does not have exactly its five fields` }
  if (typeof v.log !== 'string' || !SESSION_ID.test(v.log)) return { error: `${where} log is not a session id` }
  if (typeof v.id !== 'string' || !ENTRY_ID.test(v.id)) return { error: `${where} id is not an entry id` }
  if (!isWhole(v.entryAt) || !isWhole(v.at)) return { error: `${where} time is not a whole number` }
  if (v.state !== 'read' && v.state !== 'flagged' && v.state !== 'unflagged') return { error: `${where} state is not read, flagged or unflagged` }
  return { value: { log: v.log, id: v.id, entryAt: v.entryAt, state: v.state, at: v.at } }
}

/** A marks file's text, checked strictly: exactly its three keys, kind
 *  `marks`, version 1, at most 2,000 marks, each of its shape. */
export function checkMarks(raw: string): Checked<MarksFile> {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { error: 'the marks file is not JSON' }
  }
  if (!isRecord(parsed)) return { error: 'the marks file is not an object' }
  const keys = Object.keys(parsed)
  if (keys.length !== 3 || !['kind', 'v', 'marks'].every(k => keys.includes(k))) return { error: 'the marks file does not have exactly its three fields' }
  if (parsed.kind !== 'marks' || parsed.v !== 1) return { error: 'the file is not a marks file of version 1' }
  if (!Array.isArray(parsed.marks) || parsed.marks.length > MAX_MARKS) return { error: `the marks file's marks is not a list of at most ${MAX_MARKS}` }
  const marks: Mark[] = []
  for (const [i, v] of parsed.marks.entries()) {
    const m = checkMark(i, v)
    if ('error' in m) return m
    marks.push(m.value)
  }
  return { value: { kind: 'marks', v: 1, marks } }
}

/** A marks file as the text the writer saves, measured against the byte cap. */
export function serializeMarks(file: MarksFile): Checked<string> {
  const t = JSON.stringify(file)
  return bytes(t) > MAX_MARKS_BYTES || file.marks.length > MAX_MARKS ? { error: 'the marks file is over its cap' } : { value: t }
}

/** Each entry's state, keyed by `markKey`: the latest mark for it by mark
 *  time across the files given. A mark dated more than two minutes ahead of
 *  the engine clock is ignored. An entry with no mark has none. */
export function mergeMarks(files: readonly MarksFile[], now: number): Map<string, MarkState> {
  const best = new Map<string, Mark>()
  for (const f of files) {
    for (const m of f.marks) {
      if (m.at > now + AHEAD_MS) continue
      const k = markKey(m.log, m.id, m.entryAt)
      const was = best.get(k)
      if (was === undefined || m.at > was.at) best.set(k, m)
    }
  }
  return new Map([...best].map(([k, m]) => [k, m.state]))
}

/** The file with several marks added at once, as Dismiss and Mark all as read
 *  write them. None of the new marks drops. Past the caps, the old marks drop
 *  one at a time in this order (spec 444 S4), until the file fits:
 *  1. a mark for an entry in no log the mod read (not in `known`);
 *  2. a mark a newer counted mark for the same entry supersedes, in this file
 *     or in `others`, the other marks files read;
 *  3. a mark whose entry's newest counted state is not flagged, unless it is
 *     its entry's newest counted mark while an older flag stays in `others`,
 *     or the entry carries a lead flag (`leadFlags`, issue 459), since
 *     dropping it would bring that flag back;
 *  4. any mark left.
 *  Each step goes oldest first. "Counted" is as `mergeMarks` counts at `now`;
 *  the merge is worked out once for the write. */
export function addMarks(
  file: MarksFile | undefined,
  added: readonly Mark[],
  known: ReadonlySet<string>,
  others: readonly MarksFile[] = [],
  now = Number.POSITIVE_INFINITY,
  leadFlags: ReadonlySet<string> = new Set(),
): MarksFile {
  const marks = [...(file?.marks ?? []), ...added]
  const sizes = marks.map(m => bytes(JSON.stringify(m)))
  let total = bytes('{"kind":"marks","v":1,"marks":[]}') + sizes.reduce((a, b) => a + b, 0) + marks.length - 1
  const old = marks.length - added.length
  if (marks.length <= MAX_MARKS && total <= MAX_MARKS_BYTES) return { kind: 'marks', v: 1, marks }
  // The newest counted mark of each entry, this file first so a tie keeps the
  // mark the file holds; and the entries an older flag in another file covers.
  const counted = (m: Mark) => m.at <= now + AHEAD_MS
  const best = new Map<string, Mark>()
  for (const m of [...marks, ...others.flatMap(f => f.marks)]) {
    if (!counted(m)) continue
    const k = markKey(m.log, m.id, m.entryAt)
    const was = best.get(k)
    if (was === undefined || m.at > was.at) best.set(k, m)
  }
  const flaggedElsewhere = new Set<string>(leadFlags)
  for (const f of others) for (const m of f.marks) if (counted(m) && m.state === 'flagged') flaggedElsewhere.add(markKey(m.log, m.id, m.entryAt))
  const rank = (m: Mark): number => {
    const k = markKey(m.log, m.id, m.entryAt)
    if (!known.has(k)) return 1
    const b = best.get(k)
    if (b !== undefined && b !== m) return 2
    if (b?.state !== 'flagged' && !(b === m && flaggedElsewhere.has(k))) return 3
    return 4
  }
  const order = marks
    .slice(0, old)
    .map((m, i) => ({ i, at: m.at, r: rank(m) }))
    .sort((a, b) => a.r - b.r || a.at - b.at || a.i - b.i)
  const dropped = new Set<number>()
  for (const o of order) {
    if (marks.length - dropped.size <= MAX_MARKS && total <= MAX_MARKS_BYTES) break
    dropped.add(o.i)
    total -= (sizes[o.i] ?? 0) + 1
  }
  return { kind: 'marks', v: 1, marks: marks.filter((_, i) => !dropped.has(i)) }
}

/** Whether writing `after` in place of `before` changes the counted state of
 *  an entry in a log read (`known`) other than the entries the write marks
 *  (`marked`): that is, whether the caps pushed out a mark that was still its
 *  entry's newest counted state, so the entry would read as it did before
 *  that mark. Mark all as read writes nothing when this holds (spec 447,
 *  Test round 1, q3 A), so a bulk press never undoes the owner's own reads.
 *  Since issue 509 only this session's log is read, which holds at most 500
 *  entries the tool wrote, so the mod's own press cannot push out a mark for one of them; marks
 *  the file already holds for entries of other logs are no longer known and go
 *  first when the caps bite. The guard stays. */
export function dropsLiveMark(
  before: MarksFile | undefined,
  after: MarksFile,
  others: readonly MarksFile[],
  known: ReadonlySet<string>,
  marked: ReadonlySet<string>,
  now: number,
): boolean {
  const was = mergeMarks([...(before === undefined ? [] : [before]), ...others], now)
  const is = mergeMarks([after, ...others], now)
  for (const k of known) if (!marked.has(k) && was.get(k) !== is.get(k)) return true
  return false
}

// --- what the tab draws (S5.4) --------------------------------------------------

/** One log as the mod read it: its session id, the writer's drawn name and the
 *  log; for one of the log's archive parts (brigade-panel C10), its number as `part`. */
export type ReadLog = { sid: string; writer: string; log: DecisionLog; part?: number }
/** One entry in the tab, with its log's session id and writer. */
export type Row = { sid: string; writer: string; entry: DecisionEntry }

/** The writer of a log: the engine's session name for that session id, from
 *  the session files the cards are matched against, or "an ended session". */
export function writerName(rows: readonly SessionRow[], sid: string): string {
  const row = rows.find(r => r.sessionId === sid)
  return row === undefined ? 'an ended session' : oneLine(row.name, 80)
}

/** The words of a search, folded: each must appear in an entry. */
export const searchWords = (query: string): string[] =>
  [...query].slice(0, 200).join('').toLowerCase().split(/\s+/).filter(w => w !== '')

/** Whether every word appears in the entry's writer name, id, work, question,
 *  options, pick, why, undo, revisit or the lead's flag, in any case. */
export function matchesSearch(e: DecisionEntry, writer: string, words: readonly string[]): boolean {
  if (words.length === 0) return true
  const hay = [writer, e.id, e.work, e.question, ...e.options, e.pick, e.why, e.undo, e.revisit, e.flag ?? ''].join('\n').toLowerCase()
  return words.every(w => hay.includes(w))
}

const rowKey = (r: Row) => markKey(r.sid, r.entry.id, r.entry.at)
const rowsOf = (logs: readonly ReadLog[]): Row[] => logs.flatMap(l => l.log.entries.map(entry => ({ sid: l.sid, writer: l.writer, entry })))
const oldestFirst = (a: Row, b: Row) => a.entry.at - b.entry.at || (a.sid < b.sid ? -1 : a.sid > b.sid ? 1 : 0) || Number(a.entry.id) - Number(b.entry.id)

/** To review: every unread entry across the logs read that matches the
 *  search, oldest first (Owner and Pane entries count as read by their
 *  source), and the one shown, the first not skipped in this mod's life, or
 *  the first again once all were skipped, with its place as "n of N". */
export function reviewQueue(logs: readonly ReadLog[], states: ReadonlyMap<string, MarkState>, skipped: ReadonlySet<string>, words: readonly string[]) {
  const order = rowsOf(logs)
    .filter(r => r.entry.source !== 'owner' && r.entry.source !== 'pane' && !isRead(states.get(rowKey(r))) && matchesSearch(r.entry, r.writer, words))
    .sort(oldestFirst)
  const at = order.findIndex(r => !skipped.has(rowKey(r)))
  const i = at < 0 ? 0 : at
  return { order, head: order[i] as Row | undefined, n: i + 1, total: order.length }
}

/** One card in To review: an entry alone, or, since spec 448, a waiting entry
 *  of this session's own log with the unread Relayed entry that answers it. */
export type ReviewCard = { row: Row; answer: Row | undefined }

/** To review as cards (spec 448 S4): `reviewQueue`'s unread entries, with an
 *  unread waiting entry of this session's own log (`sid`) and the unread
 *  Relayed entry that answers it on one card, at the waiting entry's place.
 *  A card shows when either of its entries matches the search, and then both
 *  are in `shown`, oldest first, which the presses that work from To review's
 *  order take. A pair counts as skipped when its waiting entry is. `head` and
 *  `answer` are the card shown, with its place as "n of N" in cards. */
export function reviewCards(logs: readonly ReadLog[], sid: string, states: ReadonlyMap<string, MarkState>, skipped: ReadonlySet<string>, words: readonly string[]) {
  const unread = reviewQueue(logs, states, new Set(), []).order
  const own = new Map(unread.filter(r => r.sid === sid && r.entry.waiting).map(r => [r.entry.id, r]))
  const answerOf = new Map<Row, Row>()
  for (const r of unread) {
    const w = r.sid === sid && r.entry.source === 'relayed' && r.entry.answers !== '' ? own.get(r.entry.answers) : undefined
    if (w !== undefined) answerOf.set(w, r)
  }
  const answers = new Set(answerOf.values())
  const cards: ReviewCard[] = unread
    .filter(r => !answers.has(r))
    .map(row => ({ row, answer: answerOf.get(row) }))
    .filter(c => matchesSearch(c.row.entry, c.row.writer, words) || (c.answer !== undefined && matchesSearch(c.answer.entry, c.answer.writer, words)))
  const shown = cards.flatMap(c => (c.answer === undefined ? [c.row] : [c.row, c.answer])).sort(oldestFirst)
  const at = cards.findIndex(c => !skipped.has(rowKey(c.row)))
  const i = at < 0 ? 0 : at
  const card = cards[i]
  return { cards, shown, head: card?.row, answer: card?.answer, n: i + 1, total: cards.length }
}

/** This lead's flagged entries' mark keys (issue 459): only the log of this
 *  lead's session id `sid` carries them, so another log's flag is only
 *  counted, as its plain picks are (Test round 1, q5 A). */
export const leadFlagKeys = (logs: readonly ReadLog[], sid: string): Set<string> =>
  new Set(rowsOf(logs.filter(l => l.sid === sid)).filter(r => r.entry.flag !== undefined).map(rowKey))

/** The states with this lead's own flags (issue 459): an entry it logged with
 *  a flag, and that has no mark, reads as flagged, so it sits in Flagged to
 *  revisit and never in To review. The owner's latest mark wins, so Unflag and
 *  Dismiss take it out. The states given are not changed. */
export function withLeadFlags(states: ReadonlyMap<string, MarkState>, logs: readonly ReadLog[], sid: string): Map<string, MarkState> {
  const out = new Map(states)
  for (const k of leadFlagKeys(logs, sid)) if (!out.has(k)) out.set(k, 'flagged')
  return out
}

/** Flagged to revisit: every entry across the logs read whose latest mark is
 *  flagged and that matches the search, oldest first, as To review is. */
export function flaggedRows(logs: readonly ReadLog[], states: ReadonlyMap<string, MarkState>, words: readonly string[]): Row[] {
  return rowsOf(logs)
    .filter(r => states.get(rowKey(r)) === 'flagged' && matchesSearch(r.entry, r.writer, words))
    .sort(oldestFirst)
}

/** History: every entry across the logs read that matches the search, newest
 *  first, 50 a page for the pages shown. */
export function historyRows(logs: readonly ReadLog[], words: readonly string[], pages: number) {
  const all = rowsOf(logs)
    .filter(r => matchesSearch(r.entry, r.writer, words))
    .sort((a, b) => oldestFirst(b, a))
  const rows = all.slice(0, Math.max(1, pages) * HISTORY_PAGE)
  return { rows, total: all.length, more: rows.length < all.length }
}

/** An entry's name in a view and in a page's press: its number and its time, without the lead's session, which a mark's own key has. */
export const entryKey = ({ id, at }: { id: string; at: number }) => `${id} ${at}`

/** What a page chose of what there is to see. `skipped` holds entry keys. */
export type Wanted = { historyPages?: unknown; search?: unknown; skipped?: unknown }

/** A lead's log and archive as they were read, with the states of their entries. */
type Read = { logs: readonly ReadLog[]; states: ReadonlyMap<string, MarkState> }

/** Where History was cleared: the newest entry then, and the keys of the entries that still waited, which stay. */
export type Cleared = { id: number; at: number; kept: string[] }

/** Whether nothing waits on an entry: it is read, not flagged, and no question without an answer. */
function settledBy({ logs, states }: Read): (row: Row) => boolean {
  const open = openWaitIds({ entries: rowsOf(logs).map(({ entry }) => entry) })
  return row => {
    const { id, source } = row.entry
    const state = states.get(rowKey(row))
    return (source === 'owner' || source === 'pane' || isRead(state)) && state !== 'flagged' && !open.has(id)
  }
}

/** The mark that clears History now. */
export function clearedNow(read: Read): Cleared {
  const rows = rowsOf(read.logs)
  const isSettled = settledBy(read)
  return {
    id: rows.reduce((most, { entry }) => Math.max(most, Number(entry.id)), 0),
    at: rows.reduce((most, { entry }) => Math.max(most, entry.at), 0),
    kept: rows.filter(row => !isSettled(row)).map(({ entry }) => entryKey(entry)),
  }
}

/** The logs without the entries that a clear hides from History. One that waits again since then shows. */
function withoutCleared(read: Read, { id, at, kept }: Cleared): ReadLog[] {
  const isSettled = settledBy(read)
  const stays = new Set(kept)
  const isHidden = (row: Row) => Number(row.entry.id) <= id && row.entry.at <= at && !stays.has(entryKey(row.entry)) && isSettled(row)
  return read.logs.map(one => ({ ...one, log: { ...one.log, entries: one.log.entries.filter(entry => !isHidden({ sid: one.sid, writer: one.writer, entry })) } }))
}

/** What a page alone has of the decisions, beside what the lead's own view has too. */
function forPage(read: Read, history: readonly ReadLog[]) {
  const [all, left] = [rowsOf(read.logs), rowsOf(history)]
  const level = all.filter(({ entry: { source } }) => source === 'owner' || source === 'pane').sort(oldestFirst).at(-1)
  return { counts: { cleared: all.length - left.length, clearable: left.filter(settledBy(read)).length }, ...(level ? { levelSource: level.entry.source } : {}) }
}

/** The decisions of a lead's view, out of its own log and archive and the states of their entries. A page gives `cleared`,
 *  null when nothing is, and a search looks through what was cleared too. Without it History is whole. */
export function shownDecisions(read: Read, lead: string, { historyPages, search, skipped }: Wanted, cleared?: Cleared | null) {
  const { logs, states } = read
  const words = searchWords(typeof search === 'string' ? search : '')
  const skips = new Set(Array.isArray(skipped) ? skipped.slice(0, MAX_ENTRIES).map(key => `${lead} ${key}`) : [])
  const pages = Number.isInteger(historyPages) ? Math.min(Math.max(historyPages as number, 1), (MAX_ENTRIES + MAX_ARCHIVE_ENTRIES) / HISTORY_PAGE) : 1
  const answers = new Map(rowsOf(logs).flatMap(({ entry }) => (entry.answers === '' ? [] : [[entry.answers, entry] as const])))
  const shown = ({ entry }: Row) => {
    const answer = entry.waiting ? answers.get(entry.id) : undefined
    const guest = guestOfEntry(entry)
    return { key: entryKey(entry), ...entry, ...(guest === undefined ? {} : { guest }), levelName: LEVEL_NAMES[entry.level], mark: states.get(markKey(lead, entry.id, entry.at)), ...(answer ? { answeredBy: { id: answer.id, pick: answer.pick } } : {}) }
  }
  const queue = reviewCards(logs, lead, states, skips, words)
  const all = markAllSet(reviewCards(logs, lead, states, new Set(), []).cards)
  const uncleared = cleared ? withoutCleared(read, cleared) : logs
  const page = cleared === undefined ? undefined : forPage(read, uncleared)
  const history = historyRows(words.length > 0 ? logs : uncleared, words, pages)
  const flagged = flaggedRows(logs, states, words)
  return {
    toReview: queue.head ? { entry: shown(queue.head), ...(queue.answer ? { answer: shown(queue.answer) } : {}), place: queue.n } : null,
    flagged: flagged.map(shown),
    history: history.rows.map(shown),
    hasMoreHistory: history.more,
    counts: {
      toReview: queue.total, toReviewInAll: all.total, history: history.total, unread: reviewQueue(logs, states, new Set(), []).total,
      flagged: flagged.length, flaggedInAll: flaggedRows(logs, states, []).length, inAll: rowsOf(logs).length,
      ...page?.counts,
    },
    ...(page?.levelSource === undefined ? {} : { levelSource: page.levelSource }),
    markAllDigest: all.hash,
    markAllCount: all.n,
  }
}

// --- the logs the tab draws (issue 509, ADR 0017) -------------------------------------
//
// The Decisions tab draws this session's decision log and nothing from any
// other log: no carried card, no ended session's line, no fold, no count of
// another log's entries. Other logs stay on disk, untouched, in their own lead's view.

/** The logs as each view of the tab draws them, for the mod's session id
 *  `sid`: this session's own log alone, whole in To review, Flagged to
 *  revisit and History alike. Whatever else is handed in is left out, so no
 *  other log reaches a draw or a press even if one was read. */
export function drawnLogs(logs: readonly ReadLog[], sid: string): ReadLog[] {
  return logs.filter(l => l.sid === sid)
}

/** The entries Mark all as read takes (issue 466, issue 509): everything under
 *  To review, every card of this session's own log, whatever the search is,
 *  taken whole up to 500 entries so its key stays in range. A lead's appends
 *  keep the log's unread Lead and Relayed entries within that, so one press
 *  empties To review; past it the heading draws again and a second press takes
 *  the rest. `n` counts what leaves To review and `total` all that is under
 *  it, as To review's heading counts it: each card once, a pair as one.
 *  `hash` is the first 16 hex digits of SHA-256 over the set's mark keys,
 *  sorted and joined by line breaks: a staleness check on the press, not a
 *  secret. */
export function markAllSet(cards: readonly ReviewCard[]) {
  const fromCards = cards.map(c => (c.answer === undefined ? [c.row] : [c.row, c.answer]))
  const total = fromCards.length
  let size = 0
  let n = 0
  const take = (units: Row[][]) => {
    const out: Row[] = []
    for (const u of units) {
      // A unit over the cap on its own is taken in part.
      const part = size === 0 ? u.slice(0, MAX_ENTRIES) : u
      if (size + part.length > MAX_ENTRIES) break
      out.push(...part)
      size += part.length
      n++
    }
    return out
  }
  const rows = take(fromCards).sort(oldestFirst)
  if (rows.length === 0) return { rows, n: 0, total, hash: '' }
  return { rows, n, total, hash: setHash(rows) }
}

// A press's staleness check: the first 16 hex digits of SHA-256 over the
// set's mark keys, sorted and joined by line breaks.
const setHash = (rows: readonly Row[]) => sha256Hex(rows.map(rowKey).sort().join('\n')).slice(0, 16)

// --- the autonomy level (S5.1, S5.2 and S5.4) ------------------------------------
//
// The level a lead reads, set by a press on the page or the
// owner's mode command. mod/level.ts keeps the last level set in plugin state,
// and a 3's press time in `shared` (mod/state.ts) with a copy beside the level;
// these rules read them.
// The mod's own log entries, Owner, Pane and alarm, each have one fixed
// shape, built and checked from the same words, so an entry in any other
// shape is skipped. The mod no longer writes an alarm; an old log's stays
// readable.

export type Level = 1 | 2 | 3
// Level 3 was "Full throttle" until issue 464 renamed it "Turbo mode", and
// "Turbo mode" until issue 496 renamed it "Turbo".
// The levels' names are the mod's and the panel's both (brigade-panel C40).
import { LEVEL_NAMES } from './view-model.mjs'
export { LEVEL_NAMES }
/** A level as an option of the mod's entries: "1 Manual", "2 Auto", "3 Turbo". */
export const levelOption = (l: Level) => `${l} ${LEVEL_NAMES[l]}`
const LEVEL_OPTIONS = ([1, 2, 3] as const).map(levelOption)
// The options as logs written before each rename hold them, read and never
// written: the first name's from before the level command existed, so with no
// command entry, and Turbo mode, from 0.99.0 to 0.112.0, with one.
const OLD_LEVEL_OPTIONS = [
  { options: ['1 Manual', '2 Auto', '3 Full throttle'], command: false },
  { options: ['1 Manual', '2 Auto', '3 Turbo mode'], command: true },
]

/** A stored level: the number 1, 2 or 3, and 1 for anything else. */
export const levelFrom = (v: unknown): Level => (v === 2 || v === 3 ? v : 1)

/** This session's stored level from the plugin state's list of
 *  `{ session, level }`: 1 when the list or its entry is not of that shape. */
export function storedLevel(stored: unknown, sid: string): Level {
  if (!Array.isArray(stored)) return 1
  const own = stored.find(s => isRecord(s) && s.session === sid)
  return isRecord(own) ? levelFrom(own.level) : 1
}

/** This session's own record in the plugin state's list, whatever it holds, or none. */
export const ownLevelRecord = (stored: unknown, sid: string): Record<string, unknown> | undefined =>
  Array.isArray(stored) ? stored.find(s => isRecord(s) && s.session === sid) : undefined

/** The Owner entry that set a level, by its id and time. */
export type SetBy = { id: string; at: number }
export const setByFrom = (v: unknown): SetBy | undefined =>
  isRecord(v) && typeof v.id === 'string' && clockTime(v.at) ? { id: v.id, at: v.at } : undefined

/** The last entry the mod wrote for the level. It goes by source alone, since a Lead entry can hold the same words.
 *  These entries never drop or move to the archive (`appendEntry`), so the live log always has it. */
export const lastLevelEntry = (log: DecisionLog): DecisionEntry | undefined => log.entries.findLast(e => !TOOL_SOURCES.includes(e.source))

/** Whether a kept level still stands by its session's own log: the entry that set it is the last one for the level. */
export function standsInLog(log: DecisionLog, level: Level, setBy: SetBy | undefined): boolean {
  const last = lastLevelEntry(log)
  return last !== undefined && setBy !== undefined && last.id === setBy.id && last.at === setBy.at && last.source === 'owner' && last.pick === levelOption(level) && inFixedShape(last)
}

/** Whether the log's last word on the level is Manual already, so a reset has nothing to add to it. */
export const endsAtManual = (log: DecisionLog): boolean => {
  const last = lastLevelEntry(log)
  return last === undefined || last.pick === levelOption(1)
}

/** What a reload or a reopened chat puts back from this session's stored record (brigade-panel C4):
 *  the level, a 3's press time and a command's time and goal. A record
 *  of `{ session, level, by, at, goal }` whose level is above 1 counts only
 *  when every field passes the check a press or a command applies on the way
 *  in; undefined means the reload resets. A record an older version wrote has
 *  no `by`, so it resets. No record, or a level of 1 or of no known shape, is level 1. */
export type KeptLevel = { level: Level; pressAt?: number; command?: { at: number; goal: string }; guest?: string; isDismissed?: true }
export function keptLevel(stored: unknown, sid: string): KeptLevel | undefined {
  if (!Array.isArray(stored)) return { level: 1 }
  const own = stored.find(s => isRecord(s) && s.session === sid)
  if (!isRecord(own)) return { level: 1 }
  const level = levelFrom(own.level)
  if (level === 1) return { level }
  if (own.by === 'guest') {
    if (!isGuestName(own.guest)) return undefined
    const kept = keptLevel([{ ...own, by: own.goal === undefined ? 'press' : 'command' }], sid)
    return kept && { ...kept, guest: own.guest }
  }
  if (own.at !== undefined && !clockTime(own.at)) return undefined
  // A Turbo line the owner dismissed. Any other value shows the line, and takes nothing from the level.
  const dismissed = own.isDismissed === true ? { isDismissed: true as const } : {}
  if (own.by === 'command') {
    const goal = own.goal
    if (!clockTime(own.at) || typeof goal !== 'string' || goal === '' || [...goal].length > GOAL_MAX || oneLine(goal, Number.MAX_SAFE_INTEGER) !== goal) return undefined
    const command = { at: own.at, goal }
    return level === 3 ? { level, pressAt: own.at, command, ...dismissed } : { level, command }
  }
  if (own.by !== 'press' || own.goal !== undefined) return undefined
  if (level === 3) return clockTime(own.at) ? { level, pressAt: own.at, ...dismissed } : undefined
  return { level }
}

/** Whether any session's stored level is above 1. */
export const anyStoredAbove1 = (stored: unknown): boolean => Array.isArray(stored) && stored.some(s => isRecord(s) && levelFrom(s.level) > 1)

/** Whether a clock answer is a time the band can name: a whole number of
 *  milliseconds inside the Date range (#430's C12, from Test round 1's q3g). Any other is no time. */
export const clockTime = (t: unknown): t is number => typeof t === 'number' && Number.isSafeInteger(t) && Math.abs(t) <= 8.64e15

/** The level in force: the last level set, and 1 while a reset's Pane entry
 *  waits to be logged or a reset waits to land, and for a 3 with no live press
 *  time. */
export function levelInForce(o: { pressed: Level; pressAt: number | undefined; waiting: boolean }): Level {
  if (o.waiting) return 1
  if (o.pressed === 3 && o.pressAt === undefined) return 1
  return o.pressed
}

const LEVEL_WORK = 'Autonomy level'
const LEVEL_QUESTION = 'Autonomy level'
const OWNER_WHY = 'Set on the Brigade page'
const OWNER_UNDO = 'Set the level back'
const PANE_UNDO = 'Set the level on the Brigade page'
// "Shown again" is no longer written since 0.88.0 (spec 402 rev 6.2), nor a compaction's since 0.116.0 (issue 504), but both stay readable in older logs.
const PANE_WHYS = { shown: 'The pane was shown again', reload: 'The level kept from before could not be confirmed', compact: "The lead's context was compacted" } as const
type PaneWhy = keyof typeof PANE_WHYS
const ALARM_WHY = 'Changed, not from a press'
const COMMAND_WHY = "Set by the owner's command"
const COMMAND_UNDO = 'Type /brigade manual, or set it on the Brigade page'
// The same words as an older log holds them, read and never written: from while Claude Code drew a pane with
// a slider (GRIM-678), from before the mode names (GRIM-54), and from while only a reload reset a level (GRIM-766).
const OLD_WORDS: ReadonlyMap<string, string> = new Map([
  ['Autonomy slider', LEVEL_WORK],
  ['Moved in the pane', OWNER_WHY],
  ['The Brigade mod was reloaded', PANE_WHYS.reload],
  ['Move the slider back', OWNER_UNDO],
  ['Move the slider in the pane', PANE_UNDO],
  ['Type /brigade manual, or move the slider', COMMAND_UNDO],
  ['Type /brigade level 1, or move the slider', COMMAND_UNDO],
])
const wordsNow = (text: string) => OLD_WORDS.get(text) ?? text

const fixedEntry = (source: Source, pick: string, why: string, undo: string): EntryInput => ({
  source, waiting: false, work: LEVEL_WORK, question: LEVEL_QUESTION, options: [...LEVEL_OPTIONS], pick, why, undo, revisit: '', answers: '',
})
/** A press's Owner entry, with the new level as pick. */
export const ownerEntry = (l: Level) => fixedEntry('owner', levelOption(l), OWNER_WHY, OWNER_UNDO)
const GUEST_WHY = 'Set on the Brigade page by a guest: '
/** The entry of a guest's press. Its reason names the guest, so a version from before guests shows it as nobody's and never as the owner's. */
export const guestEntry = (l: Level, guest: string) => fixedEntry('owner', levelOption(l), `${GUEST_WHY}${guest}`, OWNER_UNDO)
/** The guest whose press an entry is of, or undefined for any other. */
export const guestOfEntry = ({ source, why }: Pick<DecisionEntry, 'source' | 'why'>): string | undefined => {
  const guest = source === 'owner' && why.startsWith(GUEST_WHY) ? why.slice(GUEST_WHY.length) : undefined
  return isGuestName(guest) ? guest : undefined
}
/** A level command's Owner entry (issue 464), with the new level as pick. It holds no goal. */
export const commandEntry = (l: Level) => fixedEntry('owner', levelOption(l), COMMAND_WHY, COMMAND_UNDO)
/** A reset's Pane entry: at a module reload, a reopening of the chat or a start of
 *  the service whose kept level fails its check or, in a log written before
 *  0.116.0 (issue 504), a compaction of the lead, or, in a log written before
 *  0.88.0 (spec 402 rev 6.2), at a new showing of the pane. */
export const paneEntry = (why: PaneWhy) => fixedEntry('pane', levelOption(1), PANE_WHYS[why], PANE_UNDO)
/** An alarm's entry, with the level found as pick. The mod stopped writing
 *  these in issue 504; the shape stays so an old log's alarm still reads. */
export const alarmEntry = (found: Level) => fixedEntry('alarm', levelOption(found), ALARM_WHY, PANE_UNDO)

/** Whether an entry is in its source's fixed shape: always true for a Lead
 *  or Relayed entry, which the tool's own check holds. A log written before
 *  a rename holds that name's options throughout, and only a whole old shape
 *  reads as one: never a mix, and never a command entry under the first old
 *  name, which no build wrote. */
export function inFixedShape(e: DecisionEntry): boolean {
  if (e.source === 'lead' || e.source === 'relayed') return true
  const old = OLD_LEVEL_OPTIONS.find(s => e.options.length === s.options.length && e.options.every((o, i) => o === s.options[i]))
  const options = old?.options ?? LEVEL_OPTIONS
  const picked = levelFrom(options.indexOf(e.pick) + 1)
  const guest = guestOfEntry(e)
  const built =
    guest !== undefined
      ? guestEntry(picked, guest)
      : e.source === 'owner'
      ? (e.why === COMMAND_WHY && (old?.command ?? true) ? commandEntry : ownerEntry)(picked)
      : e.source === 'pane'
        ? paneEntry((Object.keys(PANE_WHYS) as PaneWhy[]).find(k => PANE_WHYS[k] === wordsNow(e.why)) ?? 'shown')
        : alarmEntry(picked)
  const want = { ...built, options, pick: options[levelFrom(LEVEL_OPTIONS.indexOf(built.pick) + 1) - 1] }
  return (
    options.includes(e.pick) &&
    e.pick === want.pick &&
    // Only an Owner entry carries a level above 1; the mod writes Pane and alarm entries at 1.
    (e.source === 'owner' || e.level === 1) &&
    e.waiting === want.waiting &&
    wordsNow(e.work) === want.work &&
    e.question === want.question &&
    e.options.length === want.options.length &&
    e.options.every((o, i) => o === want.options[i]) &&
    wordsNow(e.why) === want.why &&
    wordsNow(e.undo) === want.undo &&
    e.revisit === want.revisit &&
    e.answers === want.answers
  )
}

// --- the mode command (issue 464, spec v5 S4.2; renamed from level in GRIM-54) ----
//
// `/brigade manual`, `/brigade auto [goal]` or `/brigade turbo <goal>`, which
// acts only on a run the engine stamps as the owner's Enter at the prompt or
// a message through the Remote Control bridge. A goal it sets counts as
// confirmed while its time is the live one. Each refusal is a fixed line
// holding nothing the owner typed. `/brigade level` is no alias: it is refused,
// and the refusal's NEXT line names the three modes.

export const GOAL_MAX = 300
const MODES_NEXT = 'NEXT: type /brigade manual, /brigade auto [goal] or /brigade turbo <goal>'
export const LEVEL_REPLIES = {
  notTyped: 'Not set: /brigade manual, /brigade auto and /brigade turbo count only when the owner types them at the prompt or sends them from the phone.',
  needsGoal: 'Not set: Turbo needs a goal: /brigade turbo <the goal, by repository and issue>',
  goalLong: `Not set: a goal holds at most ${GOAL_MAX} characters`,
  usage: `Not set: that is not a mode command.\n${MODES_NEXT}`,
  levelGone: `Not set: /brigade level is gone.\n${MODES_NEXT}`,
  notLogged: 'Not set: the decision log could not be written',
  overtaken: 'Not set: the level changed while the command was logged',
  failed: 'Not set: the mode command failed',
  unsaved: ' It could not be saved: set it again before you quit, or the level before it can come back.',
  notOffered: ' The lead cannot read it until its tools are offered: type /brigade.',
} as const

/** The words that set a mode, as the owner types them. */
export const MODES = ['manual', 'auto', 'turbo'] as const
const LEVEL_ARGS = new RegExp(`^(${[...MODES, 'level'].join('|')})(?:\\s+([\\s\\S]*))?$`, 'i')
/** Whether `/brigade`'s args are a mode command: the word `manual`, `auto`,
 *  `turbo` or the retired `level`, alone or before a space. Read before the
 *  origin gate, and nothing more of the args. */
export const isLevelCommand = (args: unknown): boolean => typeof args === 'string' && LEVEL_ARGS.test(args.trim())

/** The mode command in `/brigade`'s args, or undefined when the args are not
 *  one (another word after `/brigade` is refused). The goal is cleaned as `oneLine`
 *  cleans, with nothing cut: one past GOAL_MAX characters refuses. A goal that
 *  cleans to nothing is none: bare `auto` is fine, bare `turbo` is refused. */
export function parseLevelCommand(args: string): { level: Level; goal?: string } | { refused: string } | undefined {
  const m = LEVEL_ARGS.exec(args.trim())
  if (m === null) return undefined
  const word = m[1]!.toLowerCase()
  if (word === 'level') return { refused: LEVEL_REPLIES.levelGone }
  const after = m[2] ?? ''
  if (word === 'manual') return after === '' ? { level: 1 } : { refused: LEVEL_REPLIES.usage }
  const goal = oneLine(after, Number.MAX_SAFE_INTEGER)
  if (goal === '') return word === 'auto' ? { level: 2 } : { refused: LEVEL_REPLIES.needsGoal }
  if ([...goal].length > GOAL_MAX) return { refused: LEVEL_REPLIES.goalLong }
  return { level: word === 'auto' ? 2 : 3, goal }
}

/** Whether a run's origin is the owner's own: their Enter at the prompt, or a
 *  message through the Remote Control bridge. Anything else, none included, is not. */
export const levelOriginAllowed = (origin: unknown): boolean => isRecord(origin) && (origin.kind === 'composer' || origin.kind === 'bridge')

/** Whether a goal counts as set by the command (S4.1): a 3's, while its time is
 *  the live press time, the level in force is 3 and no raise is in flight; an
 *  Auto's, while the level in force is 2 and no raise is in flight, with no press
 *  time, since a 2 keeps none. Read every time, never kept. */
export const commandHolds = (o: { commanded: { at: number; goal: string } | undefined; pressAt: number | undefined; level: Level; raising: boolean }): boolean =>
  o.commanded !== undefined && !o.raising && ((o.level === 3 && o.pressAt !== undefined && o.commanded.at === o.pressAt) || o.level === 2)

// --- the project digest (S5.1) -------------------------------------------------

const K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
  0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
  0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]

/** The SHA-256 of a text's UTF-8 bytes, in hex: plain and unkeyed. */
export const sha256Hex = (input: string): string => [...sha256Bytes(new TextEncoder().encode(input))].map(x => x.toString(16).padStart(2, '0')).join('')

/** The SHA-256 of some bytes, as its 32 bytes. */
export function sha256Bytes(data: Uint8Array): Uint8Array {
  const len = data.length
  const blocks = Math.ceil((len + 9) / 64)
  const buf = new Uint8Array(blocks * 64)
  buf.set(data)
  buf[len] = 0x80
  const view = new DataView(buf.buffer)
  view.setUint32(buf.length - 8, Math.floor(len / 0x20000000))
  view.setUint32(buf.length - 4, (len * 8) >>> 0)
  const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]
  const w = new Uint32Array(64)
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n))
  for (let b = 0; b < blocks; b++) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(b * 64 + i * 4)
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15] ?? 0
      const c = w[i - 2] ?? 0
      const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3)
      const s1 = rotr(c, 17) ^ rotr(c, 19) ^ (c >>> 10)
      w[i] = ((w[i - 16] ?? 0) + s0 + (w[i - 7] ?? 0) + s1) >>> 0
    }
    let [a, bb, c, d, e, f, g, hh] = h as [number, number, number, number, number, number, number, number]
    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
      const ch = (e & f) ^ (~e & g)
      const t1 = (hh + s1 + ch + (K[i] ?? 0) + (w[i] ?? 0)) >>> 0
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
      const maj = (a & bb) ^ (a & c) ^ (bb & c)
      const t2 = (s0 + maj) >>> 0
      hh = g
      g = f
      f = e
      e = (d + t1) >>> 0
      d = c
      c = bb
      bb = a
      a = (t1 + t2) >>> 0
    }
    const add = [a, bb, c, d, e, f, g, hh]
    for (let i = 0; i < 8; i++) h[i] = ((h[i] ?? 0) + (add[i] ?? 0)) >>> 0
  }
  const out = new Uint8Array(32)
  const put = new DataView(out.buffer)
  h.forEach((x, i) => put.setUint32(i * 4, x))
  return out
}

/** The project digest: the SHA-256 of the name of the folder that holds this
 *  session's transcript, from the session-start record the mod keeps, only
 *  when that record's session id is the current one; else null. The name is
 *  never stored. */
export function projectDigest(start: { sessionId: unknown; transcript: unknown }, sessionId: string): string | null {
  if (typeof start.sessionId !== 'string' || typeof start.transcript !== 'string' || start.sessionId !== sessionId || !SESSION_ID.test(sessionId)) return null
  const m = /^.+[\\/]projects[\\/]([^\\/]+)[\\/]([^\\/]+)\.jsonl$/.exec(start.transcript)
  return m !== null && m[2] === sessionId && m[1] !== undefined ? sha256Hex(m[1]) : null
}
