// Reads a Claude Code lead's own chat for the Brigade page (GRIM-869), from the record that Claude Code keeps of it. The
// record holds far more than people and the lead wrote, so what reaches a page is a list of what is let in: `letIn`. The
// format is Claude Code's own and not documented; the kinds of rows are those of 2.1.358. Nothing read here is written to
// disk, and no error of it is logged, since one can quote what it read (docs/security/brigade.md).

import { createHash } from 'node:crypto'
import { open } from 'node:fs/promises'
import type { FileHandle } from 'node:fs/promises'
import { WAKE_HEAD } from '../lead-relay.ts'
import type { SessionRow } from '../roster.ts'
import { findTranscript, newFinder, readProjects, readSessions } from '../view.ts'
import { ownConfig } from './ports.ts'
import { fileCalls } from './sessions.ts'
import { FIRST_LINES, guestPressed } from './words.ts'

/** One message. `mark` names it in the next ask and means nothing to the page. */
export type Talk = { mark: string; at?: number; from: 'lead' | 'owner' | 'guest' | 'brigade'; name?: string; text: string; isCut?: true }
export type Said = Pick<Talk, 'from' | 'name' | 'text' | 'isCut'>
export type LeadState = 'idle' | 'working' | 'waiting'
export type Conversation = {
  /** The oldest first. */
  messages: Talk[]
  hasOlder: boolean
  state?: LeadState
  /** Since when it has been so. */
  since?: number
  /** They are the newest, in place of all that the page holds: the mark it gave fits no more, or too much is new. */
  isWhole?: true
  /** The record can't be read, or its new rows are of no kind known here. */
  isLost?: true
  /** Where the record is, is not known yet (./agy-talk.ts). */
  isUnplaced?: true
}
/** What a page asks for: what stands `before` or `after` a mark, or with neither the newest. */
export type Ask = { before?: string; after?: string }
export type LeadTalk = {
  /** What the chat `session` holds `before` or `after` a mark, or its newest. `folder` is the one that its connection gave. Never rejects. */
  read(session: string, folder: string | undefined, ask: Ask): Promise<Conversation>
  /** The text of one message that a page was given, while it is in memory: to open a link of it. */
  textOf(session: string, mark: string): string | undefined
  close(): void
}

/** How many messages one ask gets. */
const PAGE = 30
const MAX_TEXT = 20_000
const PIECE = 1024 * 1024
/** The most that one ask reads, and the longest row that is read. */
const MAX_READ = 32 * PIECE
/** How long a conversation stays in memory after the last ask for it. */
const KEPT_MS = 5 * 60_000
/** How old the session files' answer may be: pages that ask together share it. */
const STATUS_MS = 1000

// --- what is let in ---

export type Fields = Record<string, unknown>
export const fieldsOf = (v: unknown): Fields => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Fields) : {})

export const OTHER: Said = { from: 'brigade', text: 'Something else came into the chat.' }
const PLUGIN_SAYS = 'The grimoire plugin sent a message:\n'
const [GUEST_OPENS, GUEST_ENDS] = guestPressed('\0').split('\0') as [string, string]
/** What the engine itself writes in the user's place, with no `origin`: a shell line, a command for the engine, what each printed, and an interruption. */
const ENGINES_OWN = /^(?:<(?:bash-input|bash-stdout|bash-stderr|command-name|command-message|local-command-stdout|local-command-stderr)>|\[Request interrupted by user)/
const COMMAND = /^(?:<command-message>[^<]*<\/command-message>\s*)?<command-name>(\/?[^<\s]+)<\/command-name>\s*(?:<command-args>([\s\S]*)<\/command-args>)?\s*$/
// A tag, a `Heard` line's words, or any other quoted words, so that nothing inside quotes is taken for either of the first two.
// A quote that never ends runs to the end: searched again from each quote in it, a long one would hold the service for minutes.
const VOICE_PARTS = /\[voice(?: from (?<person>[\p{L}\p{N} -]{1,32}) on "(?<phone>[\p{L}\p{N} -]{1,32})")?\]|Heard(?: \(after reply\))?: "(?<heard>(?:[^"\\]|\\.)*)"|"(?:[^"\\]|\\[\s\S]|\\$)*(?:"|$)/gu

/** Someone's own words: the owner's, or a guest's where Brigade's sentence before them says so. */
export function person(text: string): Said[] {
  const command = COMMAND.exec(text)
  const [start, words] = command ? [`${command[1]} `, command[2] ?? ''] : ['', text]
  const end = words.startsWith(GUEST_OPENS) ? words.indexOf(GUEST_ENDS) : -1
  const said = `${start}${end < 0 ? words : words.slice(end + GUEST_ENDS.length)}`.trim()
  if (said === '') return []
  return [end < 0 ? { from: 'owner', text: said } : { from: 'guest', name: words.slice(GUEST_OPENS.length, end), text: said }]
}

/** The words heard in a voice turn, each speaker's own. The background and the rules stand on lines of their own, which begin with no tag. */
function voice(text: string): Said[] {
  const said: Said[] = []
  for (const line of text.split('\n').filter(one => one.startsWith('[voice'))) {
    // The room cuts one turn's words in parts, wherever they end (./room.ts); Incantation gives each utterance its own.
    const between = /^\[voice[^\]]*\] to you, /.test(line) ? '' : ' '
    let who: Pick<Said, 'from' | 'name'> = { from: 'owner' }
    let isSame = false
    for (const { 0: part, groups } of line.matchAll(VOICE_PARTS)) {
      const { person: name, phone, heard } = groups!
      if (part.startsWith('[voice')) {
        who = name === undefined ? { from: 'owner' } : { from: 'guest', name: `"${name}" on "${phone}"` }
        isSame = false
      } else if (heard) {
        const words = heard.replace(/\\(.)/g, (_, one) => (one === 'n' ? '\n' : one))
        if (isSame) said.at(-1)!.text += `${between}${words}`
        else said.push({ ...who, text: words })
        isSame = true
      }
    }
  }
  if (said.length > 0) return said
  return [{ from: 'brigade', text: text.includes('mic-muted') ? 'Voice: the microphone was muted.' : text.includes('mic-unmuted') ? 'Voice: the microphone was unmuted.' : 'Voice: a notice came.' }]
}

const [MEMBER_OPENS, MEMBER_ENDS] = FIRST_LINES.member('\0', '').split('\0').map(part => part.split(' on ')[0]) as [string, string]
/** Who a wake or a message to the lead is from. The first line of an inbox entry is the service's own; what follows it is the sender's. */
function wake(text: string): Said[] {
  const first = text.split('\n', 1)[0]!
  const from = /^\[brigade\] Brigade inbox, message \d+\./.test(first) ? first.indexOf(MEMBER_OPENS) : -1
  const end = first.indexOf(MEMBER_ENDS, from)
  return [{ from: 'brigade', text: `Brigade: ${from >= 0 && end > 0 ? `${first.slice(from + MEMBER_OPENS.length, end)} wrote` : 'woke the lead'}` }]
}

/** What Brigade or Incantation itself brought into the chat, by how it begins. Undefined for anything else. */
export function delivery(given: string): Said[] | undefined {
  const text = given.startsWith(PLUGIN_SAYS) ? given.slice(PLUGIN_SAYS.length) : given
  if (text.startsWith('[voice') || text.startsWith(FIRST_LINES.voice)) return voice(text)
  if (text.startsWith(WAKE_HEAD)) return wake(text.slice(WAKE_HEAD.length).trimStart())
  return text.startsWith('[brigade] ') || text.startsWith('Brigade (plugin note): ') ? wake(text) : undefined
}

/** The tags in which an editor or the engine puts something beside what a person typed: the open file's path, the selected lines, a reminder. */
const BESIDE = /<(\/?)(?:ide_[a-z_]+|system-reminder)>/g
export const LEFT_OUT = '[left out]'

/**
 * The text without what stands from the first such tag to the last end of one, since what is in them can hold such tags
 * itself. A person could type them too, so a word at the end says that something is gone: how the rest begins still tells what it is.
 */
function typed(text: string): string {
  const tags = [...text.matchAll(BESIDE)]
  const start = tags.find(tag => tag[1] === '')
  const end = tags.findLast(tag => tag[1] === '/')
  if (!start || !end || end.index < start.index) return text
  const rest = `${text.slice(0, start.index)}${text.slice(end.index + end[0].length)}`.trimStart()
  return `${rest}${rest === '' || rest.endsWith('\n') ? '' : '\n'}${LEFT_OUT}`
}

/** The text of a message's content, with a word for each picture and file. Undefined for a tool's result. */
function contentText(content: unknown): string | undefined {
  if (typeof content === 'string') return typed(content)
  if (!Array.isArray(content)) return undefined
  const blocks = content.map(fieldsOf)
  if (blocks.some(({ type }) => type === 'tool_result')) return undefined
  return blocks.flatMap(({ type, text }) => (type === 'text' && typeof text === 'string' ? [typed(text)].filter(rest => rest !== LEFT_OUT) : type === 'image' ? ['[image]'] : type === 'document' ? ['[file]'] : [])).join('\n')
}

const isGrimoires = (origin: Fields) => origin.kind === 'plugin' && origin.name === 'grimoire'

type Sorted = { said: Said[]; isKnown: boolean }
const nothing: Sorted = { said: [], isKnown: true }
const known = (said: Said[]): Sorted => ({ said, isKnown: true })

/** What came in the user's place, by where it came from. `isTyped`: with no `origin`, the kind is one that test chats proved to be typed text. */
function byOrigin(content: unknown, given: unknown, isTyped: boolean): Sorted {
  const text = contentText(content)
  if (text === undefined) return nothing
  const origin = fieldsOf(given)
  const { kind, asUser } = origin
  const isOurs = isGrimoires(origin)
  const brought = isOurs ? delivery(text) : undefined
  if (brought) return known(brought)
  if (kind === 'human' || (isOurs && asUser === true)) return known(person(text))
  if (isOurs) return known(wake(''))
  if (kind === 'peer' || kind === 'task-notification') return nothing
  if (given === undefined && ENGINES_OWN.test(text) && !(isTyped && COMMAND.test(text))) return nothing
  if (given === undefined && isTyped) return known(person(text))
  return { said: [OTHER], isKnown: false }
}

/** How a message that goes in from the Brigade page will read in the conversation, so that the page knows it there. */
export function shownAs(text: string): string | undefined {
  const [first] = byOrigin(text, { kind: 'plugin', name: 'grimoire', asUser: true }, false).said
  return first && cut(first.text).text
}

/** What one row adds to the conversation. Anything that no line here names stays out. */
function letIn(row: Fields): Sorted {
  const { type, isSidechain, isCompactSummary, isMeta } = row
  const { content } = fieldsOf(row.message)
  if (isSidechain === true || isCompactSummary === true || type === 'system') return nothing
  if (type === 'assistant') {
    // The engine writes these in the lead's place. A provider's error can name an account.
    if (row.isApiErrorMessage === true) return known([{ from: 'brigade', text: "The lead's provider answered with an error." }])
    if (fieldsOf(row.message).model === '<synthetic>') return nothing
    const blocks = Array.isArray(content) ? content.map(fieldsOf) : []
    return known(blocks.flatMap(({ type: is, text }) => (is === 'text' && typeof text === 'string' && text.trim() !== '' ? [{ from: 'lead' as const, text }] : [])))
  }
  if (type === 'user') {
    if (isMeta === true) return known(isGrimoires(fieldsOf(row.origin)) ? (delivery(contentText(content) ?? '') ?? []) : [])
    return byOrigin(content, row.origin, row.promptSource === 'sdk')
  }
  if (type !== 'attachment') return { said: [], isKnown: false }
  const attached = fieldsOf(row.attachment)
  if (attached.type === 'hook_additional_context' && attached.hookName === 'tool.call' && Array.isArray(attached.content)) {
    return known(attached.content.flatMap(text => (typeof text === 'string' ? (delivery(text) ?? []) : [])))
  }
  if (attached.type !== 'queued_command' || attached.isMeta === true || attached.commandMode !== 'prompt') return nothing
  return byOrigin(attached.prompt, attached.origin, attached.rowSource === 'local')
}

// --- one record ---

/** One row of a record. `uuid` names it there. */
type Row = { uuid: string; parent?: string; isSide: boolean; isAttached: boolean; messages: Talk[] }
type Chain = { messages: Talk[]; isToStart: boolean }
/** A row of any record. What `rowOf` gives as `id` and `at` goes into the messages and is not kept, so no row may count on them. */
type Kind = { messages: Talk[]; id?: never; at?: never }
/** How one app writes its record. */
export type Format<R extends Kind> = {
  /** What a row is, or undefined for one of the app's own notes. */
  rowOf(fields: Fields): (Omit<R, 'messages'> & { said: Said[]; isKnown: boolean; /** What the marks of its messages are made from. */ id: string; at: unknown }) | undefined
  /** The conversation that the rows make, in the order of the file. `isAllRead`: nothing stands further up. */
  chain(rows: readonly R[], isAllRead: boolean): Chain
  /** The app can change rows that stand in the record already, so what was read is looked at again before only what was added is. */
  isRewritten?: true
}

/** The text as a page gets it. The cut falls between characters. */
export function cut(text: string): Pick<Talk, 'text' | 'isCut'> {
  if (text.length <= MAX_TEXT) return { text }
  return { text: text.slice(0, /[\uD800-\uDBFF]/.test(text[MAX_TEXT - 1]!) ? MAX_TEXT - 1 : MAX_TEXT), isCut: true }
}

/** The mark of the `n`th message that the row or item `id` adds. */
export const markOf = (id: string, n: number) => createHash('sha256').update(`${id} ${n}`).digest('base64url').slice(0, 16)

/** What is known of one record: every row from `start` to `end`, in the order of the file. */
export class Talked<R extends Kind> {
  private format: Format<R>
  path: string
  inode: number
  rows: R[] = []
  start: number
  end: number
  /** The bytes before `start` that were read already and belong to a row that begins further up. */
  private part: Buffer[] = []
  private partSize = 0
  /** Whether that row is longer than one ask may read, so it is let go. */
  private isPartLost = false
  private isEndKnown = false
  /** Whether a row of a known kind was ever seen. */
  private hasKnown = false
  /** Whether the newest read had rows and none of a known kind. */
  isOdd = false
  /** Of a record that is rewritten: when it changed last, and a print of its last stretch then. */
  seal: { changedAt: number; print: string } | undefined
  private chained: Chain | undefined

  constructor(format: Format<R>, path: string, inode: number, size: number) {
    this.format = format
    this.path = path
    this.inode = inode
    this.start = this.end = size
  }

  private parse(lines: readonly Buffer[]): R[] {
    let [isNew, isKnown, isNoted] = [false, false, false]
    const rows = lines.flatMap(line => {
      let row: Fields
      try {
        row = fieldsOf(JSON.parse(line.toString('utf8')))
      } catch {
        // A broken row: the chain breaks at it.
        return []
      }
      const read = this.format.rowOf(row)
      if (!read) {
        isNoted = true
        return []
      }
      const { said, isKnown: isRowKnown, id, at: time, ...its } = read
      isNew = true
      isKnown ||= isRowKnown
      const at = Date.parse(String(time))
      return [{ ...its, messages: said.map(({ text, ...who }, n) => ({ mark: markOf(id, n), ...(Number.isFinite(at) && { at }), ...who, ...cut(text) })) } as unknown as R]
    })
    this.hasKnown ||= isKnown
    if (isNew) this.isOdd = !isKnown
    else if (isNoted && !this.hasKnown) this.isOdd = true
    this.chained = undefined
    return rows
  }

  /** Takes the piece of the record that ends at `start`. */
  takeOlder(piece: Buffer) {
    const wasOdd = this.isOdd
    const isFirst = !this.isEndKnown
    const at = this.start - this.partSize - piece.length
    let from = piece.lastIndexOf(10)
    const lines: Buffer[] = []
    if (from >= 0) {
      if (this.isEndKnown && !this.isPartLost) lines.push(Buffer.concat([piece.subarray(from + 1), ...this.part]))
      // What follows the last line's end is a row still being written.
      if (!this.isEndKnown) this.end = at + from + 1
      this.isEndKnown = true
      for (let next = piece.lastIndexOf(10, from - 1); from > 0 && next >= 0; next = from > 0 ? piece.lastIndexOf(10, from - 1) : -1) {
        lines.push(piece.subarray(next + 1, from))
        from = next
      }
      this.part = [Buffer.from(piece.subarray(0, from))]
      this.start = at + from
      this.partSize = from
      this.isPartLost = false
    } else {
      this.part.unshift(piece)
      this.partSize += piece.length
    }
    if (this.partSize > MAX_READ) {
      this.part = []
      this.isPartLost = true
    }
    if (at === 0) {
      if (this.isEndKnown && !this.isPartLost) lines.push(Buffer.concat(this.part))
      this.part = []
      this.partSize = this.start = 0
    }
    this.rows = this.parse(lines.filter(line => line.length > 0).reverse()).concat(this.rows)
    // What is further up says nothing of a format that changed since.
    if (!isFirst && this.hasKnown) this.isOdd = wasOdd
  }

  /** Takes what was added after `end`. */
  takeNewer(piece: Buffer) {
    const to = piece.lastIndexOf(10)
    if (to < 0) return
    const lines: Buffer[] = []
    for (let from = 0; from <= to; ) {
      const next = piece.indexOf(10, from)
      if (next > from) lines.push(piece.subarray(from, next))
      from = next + 1
    }
    this.end += to + 1
    this.rows = this.rows.concat(this.parse(lines))
  }

  /** Where the next older piece ends. */
  get unread() {
    return this.start - this.partSize
  }

  /** The conversation as far as it was read. `isToStart`: nothing further up belongs to it. */
  chain(): Chain {
    return (this.chained ??= this.format.chain(this.rows, this.unread === 0))
  }
}

/** The newest row's chain: a branch that was taken back is on none. */
function chainOf(rows: readonly Row[], isAllRead: boolean): Chain {
  const at = new Map(rows.map(({ uuid }, n) => [uuid, n]))
  const on = new Set<number>()
  let n = rows.findLastIndex(({ isSide }) => !isSide)
  let isToStart = isAllRead
  while (n >= 0) {
    on.add(n)
    const { parent } = rows[n]!
    if (parent === undefined) {
      isToStart = true
      break
    }
    const next = at.get(parent)
    if (next === undefined || next >= n) {
      // It breaks here for good once the whole record was read: older rows then go in the order of the file.
      if (isAllRead) for (let older = 0; older < n; older++) if (!rows[older]!.isSide) on.add(older)
      break
    }
    n = next
  }
  // Tools that ran side by side: only the last one's result has the chain, and a message can ride on another's.
  const ridesOn = (row: Row): boolean => {
    for (let one: Row | undefined = row, steps = 0; one && steps < 100; steps++) {
      const next: number | undefined = one.parent === undefined ? undefined : at.get(one.parent)
      if (next === undefined) return false
      if (on.has(next)) return true
      one = rows[next]!
      if (one.messages.length > 0 && !one.isAttached) return false
    }
    return false
  }
  const beside = rows.flatMap((row, i) => (row.isAttached && row.messages.length > 0 && !row.isSide && !on.has(i) && ridesOn(row) ? [i] : []))
  for (const i of beside) on.add(i)
  return { messages: rows.flatMap((row, i) => (on.has(i) ? row.messages : [])), isToStart }
}

const CLAUDE_CODE: Format<Row> = {
  rowOf(row) {
    // The engine's own notes have no `uuid`.
    if (typeof row.uuid !== 'string') return undefined
    const parent = row.parentUuid ?? row.logicalParentUuid
    return { uuid: row.uuid, id: row.uuid, at: row.timestamp, isSide: row.isSidechain === true, isAttached: row.type === 'attachment', ...(typeof parent === 'string' && { parent }), ...letIn(row) }
  },
  chain: chainOf,
}

async function bytes(handle: FileHandle, from: number, to: number): Promise<Buffer> {
  const buffer = Buffer.alloc(to - from)
  let size = 0
  while (size < buffer.length) {
    const { bytesRead } = await handle.read(buffer, size, buffer.length - size, from + size)
    if (bytesRead === 0) throw new Error('short')
    size += bytesRead
  }
  return buffer
}

/** Brings what is known of the record at `path` up to its end, and reads on upwards until it holds what the ask is for, in at most `MAX_READ` bytes. */
export async function readRecord<R extends Kind>(format: Format<R>, path: string, known: Talked<R> | undefined, ask: Ask, onRead?: (bytes: number) => void): Promise<Talked<R>> {
  const handle = await open(path, 'r')
  const piece = async (from: number, to: number) => {
    const read = await bytes(handle, from, to)
    onRead?.(read.length)
    return read
  }
  const holdsAll = (talked: Talked<R>) => {
    const { messages, isToStart } = talked.chain()
    return isEnough(messages, isToStart, ask)
  }
  try {
    const { size, ino, mtimeMs } = await handle.stat()
    const printOf = async (end: number) => createHash('sha256').update(await piece(Math.max(0, end - PIECE), end)).digest('base64url')
    let left = MAX_READ
    let talked = known
    if (talked && (talked.path !== path || talked.inode !== ino || size < talked.end || size - talked.end > MAX_READ)) talked = undefined
    if (talked && format.isRewritten && mtimeMs !== talked.seal?.changedAt && (!talked.seal || (await printOf(talked.end)) !== talked.seal.print)) talked = undefined
    if (talked && size > talked.end) {
      left -= size - talked.end
      talked.takeNewer(await piece(talked.end, size))
    }
    talked ??= new Talked(format, path, ino, size)
    while (talked.unread > 0 && left > 0 && !holdsAll(talked)) {
      const from = Math.max(0, talked.unread - Math.min(PIECE, left))
      left -= talked.unread - from
      talked.takeOlder(await piece(from, talked.unread))
    }
    if (format.isRewritten && mtimeMs !== talked.seal?.changedAt) {
      const print = await printOf(talked.end)
      const now = await handle.stat()
      // One that changed while it was read is read anew at the next ask.
      talked.seal = now.mtimeMs === mtimeMs && now.size === size ? { changedAt: mtimeMs, print } : undefined
    }
    return talked
  } finally {
    await handle.close()
  }
}

// --- what a page gets ---

const placeOf = (messages: readonly Talk[], { before, after }: Ask) => messages.findIndex(({ mark }) => mark === (before ?? after))

/** Whether `messages`, the newest of the conversation, hold all that the ask is for. */
export function isEnough(messages: readonly Talk[], isToStart: boolean, ask: Ask): boolean {
  if (isToStart) return true
  const place = placeOf(messages, ask)
  return ask.before !== undefined ? place >= PAGE : messages.length >= PAGE || (ask.after !== undefined && place >= 0)
}

/** What of `messages` the ask gets. */
export function partFor(messages: readonly Talk[], isToStart: boolean, ask: Ask): Pick<Conversation, 'messages' | 'hasOlder' | 'isWhole'> {
  const { before, after } = ask
  const place = placeOf(messages, ask)
  const isNewest = place < 0 || (before === undefined && messages.length - place - 1 > PAGE)
  const to = !isNewest && before !== undefined ? place : messages.length
  const from = isNewest || before !== undefined ? Math.max(0, to - PAGE) : place + 1
  return { messages: messages.slice(from, to), hasOlder: from > 0 || !isToStart, ...(isNewest && (before !== undefined || after !== undefined) && { isWhole: true as const }) }
}

/** What is known of each chat, until 5 minutes after the last ask for it. */
export function keepChats<T>(make: () => T) {
  const kept = new Map<string, { its: T; turn: Promise<unknown>; timer?: NodeJS.Timeout }>()
  return {
    /** One after the other, so what one page's ask read is there for the next. */
    inTurn<R>(session: string, work: (its: T) => Promise<R>): Promise<R> {
      const one = kept.get(session) ?? { its: make(), turn: Promise.resolve() }
      kept.set(session, one)
      clearTimeout(one.timer)
      one.timer = setTimeout(() => kept.delete(session), KEPT_MS).unref()
      const given = one.turn.then(() => work(one.its))
      one.turn = given
      return given
    },
    of: (session: string) => kept.get(session)?.its,
    close() {
      for (const { timer } of kept.values()) clearTimeout(timer)
      kept.clear()
    },
  }
}

// --- the reader ---

const STATES: Record<string, LeadState> = { idle: 'idle', busy: 'working', shell: 'working', waiting: 'waiting' }

type Kept = { talked?: Talked<Row>; isNoted?: boolean }

/** `config`, `statusMs` and `onRead` are for a test. `noted` takes a fixed word for the log. */
export function openLeadTalk({ config = ownConfig(), noted, statusMs = STATUS_MS, onRead }: { config?: string; noted(what: string): void; statusMs?: number; onRead?(bytes: number): void }): LeadTalk {
  let isOpen = true
  const files = fileCalls(() => isOpen)
  const finder = newFinder()
  const kept = keepChats((): Kept => ({}))
  let statuses: { at: number; rows: Promise<readonly SessionRow[]> } | undefined

  async function rowOf(session: string): Promise<SessionRow | undefined> {
    const now = Date.now()
    if (!statuses || now < statuses.at || now - statuses.at >= statusMs) statuses = { at: now, rows: readSessions(config, files, true).then(read => read?.rows ?? [], () => []) }
    const own = (await statuses.rows).filter(({ sessionId }) => sessionId === session)
    // One session can be open twice for a moment: the file that changed last counts.
    return own.reduce<SessionRow | undefined>((newest, one) => (newest && (newest.updatedAt ?? 0) >= (one.updatedAt ?? 0) ? newest : one), undefined)
  }

  async function readOn(one: Kept, session: string, cwd: string | undefined, ask: Ask): Promise<Talked<Row>> {
    await readProjects(config, files, finder)
    const found = await findTranscript(config, { name: '', status: '', sessionId: session, cwd }, files, finder)
    if (!found) throw new Error('none')
    return (one.talked = await readRecord(CLAUDE_CODE, found.path, one.talked, ask, onRead))
  }

  async function answer(one: Kept, session: string, folder: string | undefined, ask: Ask): Promise<Conversation> {
    const row = await rowOf(session)
    const state = row && STATES[row.status]
    const its = { ...(state && { state }), ...(state && row.updatedAt !== undefined && { since: row.updatedAt }) }
    try {
      const talked = await readOn(one, session, row?.cwd ?? folder, ask)
      const { messages, isToStart } = talked.chain()
      one.isNoted = false
      return { ...partFor(messages, isToStart, ask), ...its, ...(talked.isOdd && { isLost: true as const }) }
    } catch {
      one.talked = undefined
      if (!one.isNoted && isOpen) noted('lead chat unread')
      one.isNoted = true
      return { messages: [], hasOlder: false, ...its, isLost: true }
    }
  }

  return {
    read: (session, folder, ask) => kept.inTurn(session, one => answer(one, session, folder, ask)),
    textOf: (session, mark) => kept.of(session)?.talked?.chain().messages.find(one => one.mark === mark)?.text,
    close() {
      isOpen = false
      kept.close()
    },
  }
}
