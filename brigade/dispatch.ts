import {
  foldsCase, oneLine, pathKey, SESSION_ID, sepOf,
// @ts-ignore TS5097: Node needs the extension.
} from './roster.ts'
import type { Move } from './roster.ts'
import {
  isRoutineEnd,
// @ts-ignore TS5097: Node needs the extension.
} from './routine.ts'

// The members the Brigade service started, as the pane draws them: one for each
// dispatch record in the service's data folder (docs/spec/0017-brigade-service.md,
// S5.7; brigade/service/files.ts writes them). The pane draws every member from its
// record, a Claude Code one included (docs/spec/0043-brigade-claude-on-acp.md, S7.3).
// No engine or Node import.
//
// A record also holds a member's permission request, which is the member's own
// text. None of that is kept here, nor a connection or a process id. Of its agent's
// own session only the link to a Codex chat is kept, for Open, and for a Claude Code
// member the session id and the worktree that find its transcript, for its figures
// and its Remote Control link; neither goes into any state, tool answer or text.

/** What the pane keeps of one dispatch record. Times are in milliseconds. */
export type Member = {
  id: string
  name: string
  harness: string
  repository: string
  /** None for a member started with no issue (spec 0046, S2.6). */
  issue?: string
  state: string
  stateAt: number
  heartbeat: number
  /** The job id of a Claude Code member started before the move to ACP, which an older roster card may hold as `bgId`. It is read, never written. */
  job?: string
  /** The link to a Codex member's chat (`chatLink`). It is for the host's opener alone, so it goes into no state, tool answer or text. */
  chat?: string
  /** Where a Claude Code member's transcript is: its session id and the folder it works in. For the transcript finder alone. */
  transcript?: { session: string; folder: string }
  /** Its lead's connection has ended: it was left behind (GRIM-292). */
  leadGone?: boolean
  /** Its last turn, which ended at `stateAt`, ended on routine text (GRIM-425). */
  isRoutineEnd?: true
}

type Status = 'working' | 'idle' | 'done' | 'stopped'

/** The card status each state draws as. A state outside this list is not a record's. */
const DRAWN_AS: ReadonlyMap<unknown, Status> = new Map([
  ['starting', 'working'],
  ['working', 'working'],
  ['waiting', 'idle'],
  ['idle', 'idle'],
  ['done', 'done'],
  ['failed', 'stopped'],
  ['stopped', 'stopped'],
] as const)

const CLAUDE_CODE = 'claude-code'
const HARNESS_NAMES: ReadonlyMap<string, string> = new Map([
  [CLAUDE_CODE, 'Claude Code'],
  ['antigravity', 'Antigravity'],
  ['codex', 'Codex'],
])

/** The harness as a card names it. One from the service's settings file has the name it has there. */
export const harnessName = (harness = CLAUDE_CODE): string => HARNESS_NAMES.get(harness) ?? oneLine(harness, 40)

/** The link that opens a Codex member's chat in the Codex app, or undefined for any other member, and before Codex has named the chat. */
export function chatLink({ harness, session }: { harness: string; session?: unknown }): string | undefined {
  const id = harness === 'codex' && typeof session === 'string' ? session.toLowerCase() : ''
  return SESSION_ID.test(id) ? `codex://threads/${id}` : undefined
}

const RECORD_FILE = /^[0-9a-f]{32}\.json$/
const MAX_RECORD_BYTES = 2 * 1024 * 1024
const MAX_RECORDS = 2000
export const MAX_CARDS = 50
// A service that runs a member says so every 30 seconds, and fails one that is silent for 2 minutes.
const SILENT_MS = 2 * 60 * 1000
const ENDED_SHOWN_MS = 24 * 60 * 60 * 1000

/** A short name for a folder, the same for each spelling of its path. It keeps folders apart and protects nothing. */
export function folderId(path: string): string {
  let [a, b] = [0x9e3779b9, 0x85ebca6b]
  for (const letter of pathKey(path, foldsCase(path))) {
    const code = letter.codePointAt(0)!
    a = Math.imul(a ^ code, 0x01000193)
    b = Math.imul((b << 5) ^ (b >>> 27) ^ code, 0x5bd1e995)
  }
  return [a, b].map(half => (half >>> 0).toString(16).padStart(8, '0')).join('')
}

/**
 * The data folder of the service that a copy of the plugin uses (S3.2): the one that
 * every installed copy shares, or a test copy's own. `testRoot` is the real path of a
 * test copy's root. The name is short, because the service's socket file lies in it.
 */
export function serviceFolder(home: string, sep: string, testRoot?: string): string {
  return [home.replace(/[\\/]+$/, ''), '.grimoire', testRoot === undefined ? 'brigade-service' : `brigade-test-${folderId(testRoot)}`].join(sep)
}

/** The records folder of that service, from the home folder in the engine's environment. `config` tells the host: a path with a `\` is a Windows one. */
export function recordsFolder(config: string, env: { profile: unknown; home: unknown }, testRoot?: string): string | undefined {
  const isWindows = sepOf(config) === '\\'
  const home = isWindows ? env.profile : env.home
  if (typeof home !== 'string' || home.length > 260 || /[\0\r\n]/.test(home) || !(isWindows ? /^[A-Za-z]:[\\/]/ : /^\//).test(home)) return undefined
  const sep = sepOf(config)
  return `${serviceFolder(home, sep, testRoot)}${sep}records`
}

function memberIn(text: string, id: string): Member | undefined {
  const r = JSON.parse(text)
  const isText = (v: unknown) => typeof v === 'string' && v !== ''
  const isTime = (v: unknown) => Number.isSafeInteger(v) && (v as number) >= 0
  if (r?.id !== id || ![r.name, r.harness, r.repository].every(isText) || (r.issue !== undefined && !isText(r.issue)) || !DRAWN_AS.has(r.state) || !isTime(r.stateAt) || !isTime(r.heartbeat)) return undefined
  const chat = chatLink(r)
  const transcript = transcriptOf(r)
  return {
    id,
    name: oneLine(r.name, 80),
    harness: oneLine(r.harness, 80),
    repository: oneLine(r.repository, 140),
    ...(r.issue === undefined ? {} : { issue: oneLine(r.issue, 40) }),
    state: r.state,
    stateAt: r.stateAt,
    heartbeat: r.heartbeat,
    ...(isText(r.job) ? { job: r.job } : {}),
    ...(chat === undefined ? {} : { chat }),
    ...(transcript === undefined ? {} : { transcript }),
    ...(r.leadGone === true ? { leadGone: true as const } : {}),
    ...(isRoutineEnd(r) ? { isRoutineEnd: true as const } : {}),
  }
}

/** A Claude Code member's session id and worktree, each in its shape, or undefined. */
function transcriptOf({ harness, session, worktree }: { harness?: unknown; session?: unknown; worktree?: unknown }): Member['transcript'] {
  const isFolder = typeof worktree === 'string' && worktree !== '' && worktree.length <= 1000 && !/[\0\r\n]/.test(worktree)
  return harness === CLAUDE_CODE && typeof session === 'string' && SESSION_ID.test(session) && isFolder ? { session, folder: worktree } : undefined
}

type Entry = { name: string; kind: string; isLink?: boolean; size: number; mtimeMs: number }
type Io = {
  stat(path: string): Promise<{ kind: string; size: number; isLink?: boolean; realPath?: string }>
  list(path: string): Promise<unknown>
  read(path: string): Promise<string>
}

/** The line the pane draws when a record, or their folder, cannot be read. */
export const RECORDS_UNREAD = "Cannot read the Brigade service's records."

/** What a read keeps by file name, so a record that did not change is not read again. */
export type RecordMemory = Map<string, { size: number; mtimeMs: number; member?: Member }>

/**
 * Every member there is a record of, and whether each record was read. No folder is
 * no service yet, so no members. A file counts only as a plain file at its own place
 * in the folder, as for the session files (`readSessions`). Never rejects.
 */
export async function readMembers(folder: string, io: Io, memory: RecordMemory): Promise<{ members: Member[]; complete: boolean }> {
  const isGone = (problem: unknown) => /\bENOENT\b/.test(String(problem instanceof Error ? problem.message : problem))
  const fold = foldsCase(folder)
  let real: string
  let entries: Entry[]
  try {
    const at = await io.stat(folder)
    const listed = await io.list(folder)
    if (at.kind !== 'dir' || at.isLink !== false || !at.realPath || !Array.isArray(listed)) return { members: [], complete: false }
    real = at.realPath
    entries = listed.filter(e => RECORD_FILE.test(e?.name))
  } catch (problem) {
    memory.clear()
    return { members: [], complete: isGone(problem) }
  }
  let complete = entries.length <= MAX_RECORDS
  const members: Member[] = []
  const names = new Set(entries.map(e => e.name))
  for (const name of [...memory.keys()]) if (!names.has(name)) memory.delete(name)
  for (const { name, kind, isLink, size, mtimeMs } of entries.slice(0, MAX_RECORDS)) {
    const held = memory.get(name)
    let member = held?.member
    if (held === undefined || held.size !== size || held.mtimeMs !== mtimeMs) {
      const path = `${folder}${sepOf(folder)}${name}`
      try {
        const at = await io.stat(path)
        const isInPlace = kind === 'file' && isLink === false && at.kind === 'file' && at.isLink === false && at.realPath !== undefined && pathKey(at.realPath, fold) === pathKey(`${real}/${name}`, fold)
        member = isInPlace && at.size <= MAX_RECORD_BYTES ? memberIn(await io.read(path), name.slice(0, 32)) : undefined
        memory.set(name, { size, mtimeMs, member })
      } catch (problem) {
        memory.delete(name)
        // The service writes a record in place, so one caught half-written is the last one read until the next poll.
        if (isGone(problem)) continue
      }
    }
    if (member) members.push(member)
    else complete = false
  }
  return { members, complete }
}

export const isLive = (m: Member) => DRAWN_AS.get(m.state) === 'working' || DRAWN_AS.get(m.state) === 'idle'

/** A member's state as its card says it. The service runs every member, so a live one's silence says the service has gone. */
export const memberWord = (m: Member, now: number): string => (isLive(m) && now - m.heartbeat > SILENT_MS ? 'not answering' : m.state)

/** Whether a member lives, or ended under a day ago. */
const isRecent = (m: Member, now: number) => isLive(m) || now - m.stateAt < ENDED_SHOWN_MS

/** The member a roster card is about: the one whose member id or job it holds, else the recent one with its title, a live one first and then the newest. */
export function memberOf(card: { title: string; bgId?: string; desktopId?: string }, members: readonly Member[], now: number): Member | undefined {
  if (card.desktopId !== undefined) return undefined
  // A `bgId` is the member id the start answered (GRIM-298), or an older card's job id.
  const same = members.filter(m => (card.bgId === undefined ? m.name === card.title && isRecent(m, now) : m.id === card.bgId || m.job === card.bgId))
  return same.sort((a, b) => Number(isLive(b)) - Number(isLive(a)) || b.stateAt - a.stateAt)[0]
}

/**
 * What a poll says of a roster card that no session file is about: its member's state,
 * and where that moves a card the head chef marked working, whatever its harness. A
 * working or idle card whose member is done or stopped moves there, as the panel
 * groups it (GRIM-292).
 */
export function liveOf(card: { title: string; status: string; bgId?: string; desktopId?: string }, members: readonly Member[], now: number): { value: string; move?: Move } | undefined {
  const member = memberOf(card, members, now)
  if (member === undefined) return undefined
  const { state } = member
  const isOpen = card.status === 'working' || card.status === 'idle'
  const move =
    card.status === 'working' && (state === 'waiting' || state === 'idle') ? { move: state } as const
    : isOpen && (state === 'done' || state === 'stopped') ? { move: state } as const
    : {}
  return { value: memberWord(member, now), ...move }
}

/**
 * The members this lead's pane draws, by the rule the panel draws its own by (`membersOf` in
 * service/seats.ts; GRIM-292): those the service lists as this connection's own, and one left
 * behind that a roster card is about. With no list from the service yet, or from an older one,
 * every member, as before.
 */
export function scopedMembers(cards: readonly { title: string; bgId?: string; desktopId?: string }[], members: readonly Member[], own: ReadonlySet<string> | undefined, now: number): readonly Member[] {
  if (own === undefined) return members
  const mine = members.filter(m => own.has(m.id))
  const left = members.filter(m => m.leadGone === true && !own.has(m.id))
  const about = new Set(cards.map(card => memberOf(card, [...mine, ...left], now)?.id))
  return [...mine, ...left.filter(m => about.has(m.id))]
}

/** A card of the pane's own for a member with no roster card. Its title is the record's id, which no roster card has. */
export type MemberCard = { title: string; status: Status; member: Member }

/** The members with no roster card, the live ones first and then the newest change: each live one, and one that ended by itself for a day. A stopped one is the lead's own doing, so it is left out. At most `max` of them. */
export function memberCards(cards: readonly { title: string; bgId?: string; desktopId?: string }[], members: readonly Member[], now: number, max = MAX_CARDS): MemberCard[] {
  const taken = new Set(cards.map(card => memberOf(card, members, now)?.id))
  return members
    .filter(m => !taken.has(m.id) && m.state !== 'stopped' && isRecent(m, now))
    .sort((a, b) => Number(isLive(b)) - Number(isLive(a)) || b.stateAt - a.stateAt)
    .slice(0, max)
    .map(member => ({ title: member.id, status: DRAWN_AS.get(member.state) as Status, member }))
}

type Row = { title: string; status: string; bgId?: string; desktopId?: string; member?: Member }
/** Whether a row is drawn under "Done and stopped". */
export const isFinished = (row: { status: string }) => row.status === 'done' || row.status === 'stopped'

/** The names a finished row is put away by: its title, and its member's id, which the member's own row has for a title once the lead takes the card away. */
const namesOf = (row: Row, members: readonly Member[], now: number) => {
  const id = (row.member ?? memberOf(row, members, now))?.id
  return id === undefined || id === row.title ? [row.title] : [row.title, id]
}

const MAX_AWAY = 500
/** The stored names: text only, the newest 500. Anything else reads as none. */
export const awayFrom = (stored: unknown): string[] => (Array.isArray(stored) ? stored.filter(name => typeof name === 'string').slice(-MAX_AWAY) : [])

/** The stored names with those of these finished rows. */
export const putAwayWith = (stored: unknown, rows: readonly Row[], members: readonly Member[], now: number) =>
  awayFrom([...new Set([...awayFrom(stored), ...rows.flatMap(row => namesOf(row, members, now))])])

/** The titles of the finished rows that are put away. */
export function awayTitles(stored: unknown, rows: readonly Row[], members: readonly Member[], now: number): string[] {
  const away = new Set(awayFrom(stored))
  return rows.filter(row => isFinished(row) && namesOf(row, members, now).some(name => away.has(name))).map(row => row.title)
}

const WORKS: ReadonlySet<string> = new Set(['busy', 'starting', 'working'])
/**
 * The stored names without those of a row that works again, so that it is drawn now and when it next ends.
 * A row works again when it is not finished, or when the last poll says so of a card the lead still has as finished.
 */
export function stillAway(stored: unknown, rows: readonly Row[], members: readonly Member[], now: number, live: readonly { name: string; value: string }[]): string[] {
  const works = new Set(live.filter(l => WORKS.has(l.value)).map(l => l.name))
  const back = new Set(rows.filter(row => !isFinished(row) || works.has(row.title)).flatMap(row => [...namesOf(row, members, now), ...(row.member === undefined ? [] : [row.member.name])]))
  return awayFrom(stored).filter(name => !back.has(name))
}
