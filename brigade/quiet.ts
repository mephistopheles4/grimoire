// The quiet-member watch (brigade-panel C13), as plain TypeScript with no engine
// import, so tests/brigade-quiet.test.mjs runs it directly. A member whose
// card is `working`, whose session went idle or vanished, and which has sent
// the lead no report since the lead's last message to it, is noted to the lead
// once, after a grace period. The lead then subscribes to no idle notice.
// A Codex or Antigravity member has no session file: its dispatch record
// stands in for one, with or without a roster card, and each turn it
// ends is noted once. A note that names only members whose turn ended on
// routine text, as the service's record says, waits as a routine message does
// (GRIM-425).
//
// Everything here is module memory, keyed by card title: a reload starts
// every window again. Nothing reaches plugin state or a file, and no tool
// reads it: the lead sees it only as the note's text.

import {
  TITLE,
// @ts-ignore TS5097: Node needs the extension.
} from './quick.ts'
import {
  isLive,
  memberOf,
// @ts-ignore TS5097: Node needs the extension.
} from './dispatch.ts'
import type { Member } from './dispatch.ts'
import {
  memberNamed,
// @ts-ignore TS5097: Node needs the extension.
} from './reminder.ts'
import type { Card } from './types'
import type { SessionRow } from './roster.ts'
import {
  foldsCase, pathKey,
// @ts-ignore TS5097: Node needs the extension.
} from './roster.ts'

/** How long a member stays idle or gone with no report before it is noted. */
export const GRACE_MS = 120000
/** The least time between two notes. */
export const QUIET_GAP_MS = 60000
/** The most titles one note names. */
const MAX_TITLES = 10
/** The longest attribute value read from the wrapper. */
const MAX_ATTR = 200

/** The watch's state, in milliseconds on the engine clock, by card title. */
export type Watch = {
  /** The lead's last delivered message to the member. */
  sent: Map<string, number>
  /** The member's last report to the lead. */
  heard: Map<string, number>
  /** The first poll that saw an idle row with no update time. */
  idleSeen: Map<string, number>
  /** The cards that had one row at an earlier full read. */
  seen: Set<string>
  /** The first full read that found a seen card with no row. */
  goneSeen: Map<string, number>
  /** The window start a landed note named the card for. */
  noted: Map<string, number>
  /** The cards a note names while its submit has not resolved. */
  pending: Set<string>
  /** The cards given a row from a dispatch record at the last complete read of the records. */
  fromRecord: Set<string>
  /** The members with no roster card that a complete read saw starting, working or waiting, by name. */
  armed: Set<string>
  /** The watch's own cards at the last complete read of the records. */
  loose: Set<string>
  /** The member id of each card given a row from a dispatch record, for the note to name (GRIM-298). */
  ids: Map<string, string>
  /** The cards whose record row is idle after a turn that ended on routine text, at the last complete read (GRIM-425). */
  routine: Set<string>
  /** When the last note went. */
  lastNote?: number
}

export const newWatch = (): Watch => ({
  sent: new Map(),
  heard: new Map(),
  idleSeen: new Map(),
  seen: new Set(),
  goneSeen: new Map(),
  noted: new Map(),
  pending: new Set(),
  fromRecord: new Set(),
  armed: new Set(),
  loose: new Set(),
  ids: new Map(),
  routine: new Set(),
})

/** A note the poll found: its text, and each card it names with the window
 *  start it names it for. The caller marks them with `landed` once the
 *  submit resolves with no drop. */
export type Quiet = { text: string; cards: readonly (readonly [string, number])[]; routine: boolean }

// The engine's wrapper around a peer's message: its opening tag only.
const OPENING = /^\s*<cross-session-message\b([^>]*)>/
const attr = (tag: string, name: string): string | undefined => {
  const m = new RegExp(`\\s${name}="([^"]{1,${MAX_ATTR}})"`).exec(tag)
  return m?.[1]
}

/** The sender a delivery's wrapper claims: its session id and its name.
 *  Text with no wrapper at its start claims neither. */
export function sender(text: string): { session?: string; name?: string } {
  const tag = OPENING.exec(text)?.[1]
  if (tag === undefined) return {}
  const session = attr(tag, 'from-session')
  const name = attr(tag, 'from-name')
  return { ...(session === undefined ? {} : { session }), ...(name === undefined ? {} : { name }) }
}

/** The titles of the cards whose one matched row passes `pick`. */
const cardsWhere = (cards: readonly Card[], matched: ReadonlyMap<string, readonly SessionRow[]>, pick: (row: SessionRow) => boolean): string[] =>
  cards.flatMap(c => {
    const [row, other] = matched.get(c.title) ?? []
    return row !== undefined && other === undefined && pick(row) ? [c.title] : []
  })

/** A lead's delivered message: the `to` as the lead wrote it, its listing ref
 *  cut, moves the window of each card whose one row has that name. A member id
 *  the Brigade service's `send` took moves the card whose `bgId` holds it
 *  (brigade-panel C13). An address or an
 *  object moves none. */
export function sentTo(w: Watch, cards: readonly Card[], matched: ReadonlyMap<string, readonly SessionRow[]>, to: unknown, now: number): void {
  if (typeof to !== 'string') return
  const name = to.trim().replace(/ \[[0-9a-f]+\]$/, '')
  if (name === '') return
  const byId = cards.filter(c => c.bgId === name).map(c => c.title)
  for (const title of new Set([...cardsWhere(cards, matched, r => r.name === name), ...byId])) w.sent.set(title, now)
}

/** Whether the wrapper's opening tag holds a `from-session` attribute at all,
 *  readable or not. */
const claimsSession = (text: string): boolean => /\sfrom-session=/.test(OPENING.exec(text)?.[1] ?? '')

/** A peer's delivery: a report from each card whose one row holds the claimed
 *  session id. Only a wrapper with no `from-session` attribute falls back to
 *  the claimed name; one whose id is empty or too long matches nothing. */
export function heardFrom(w: Watch, cards: readonly Card[], matched: ReadonlyMap<string, readonly SessionRow[]>, text: string, now: number): void {
  const { session, name } = sender(text)
  let titles = session === undefined ? [] : cardsWhere(cards, matched, r => r.sessionId === session || r.hostId === session)
  if (!claimsSession(text) && name !== undefined) titles = cardsWhere(cards, matched, r => r.name === name)
  for (const title of titles) w.heard.set(title, now)
}

/** A message to the lead through the Brigade service from a session it runs no member for: a report from each card
 *  whose one row was launched in that folder (GRIM-425). The folder is the sender's own word, as a wrapper's name is. */
export function heardIn(w: Watch, cards: readonly Card[], matched: ReadonlyMap<string, readonly SessionRow[]>, folder: string, now: number): void {
  if (folder === '') return
  const fold = foldsCase(folder)
  const key = pathKey(folder, fold)
  for (const title of cardsWhere(cards, matched, r => r.cwd !== undefined && pathKey(r.cwd, fold) === key)) w.heard.set(title, now)
}

/** The note's text for these titles: those that pass the title check, at
 *  most ten, each with its member id when `ids` holds one in its shape, and a
 *  count for the rest. Nothing else from the roster or a session reaches it. */
export function quietNote(titles: readonly string[], namesServiceMember = false, ids: ReadonlyMap<string, string> = new Map()): string {
  const { who } = whoOf(titles, ids)
  return `Brigade (plugin note): ${who} went idle or stopped with no report since your last message. Ask each once, as head-chef's "Sending and idle notices" says.${namesServiceMember ? ` ${READ_FIRST}` : ''}`
}

/** Who a note names: the titles that pass the title check, at most ten, each
 *  with its member id when `ids` holds one in its shape, and a count for the
 *  rest. `many` says whether it names more than one member. The sitting note
 *  (sitting.ts) names members the same way. */
export function whoOf(titles: readonly string[], ids: ReadonlyMap<string, string> = new Map()): { who: string; many: boolean } {
  const shown = titles.filter(t => TITLE.test(t)).slice(0, MAX_TITLES)
  const rest = titles.length - shown.length
  const who =
    shown.length === 0
      ? `${rest} ${rest === 1 ? 'member' : 'members'}`
      : `${shown.map(t => memberNamed(t, ids.get(t))).join(', ')}${rest > 0 ? ` and ${rest} more` : ''}`
  return { who, many: titles.length > 1 }
}

/** The note's last sentence when it names a member the Brigade service runs. */
const READ_FIRST = "Before you ask a member the Brigade service runs, read what it wrote with the service's `read`."

/** A service beats each member it holds every 30 seconds; a live record silent for longer than this has no service that reaches it. */
export const UNREACHED_MS = 75000

/** Record states that give the row status `idle`: the member's turn ended, or its run did. */
const ENDED: ReadonlySet<string> = new Set(['idle', 'done', 'failed'])

/** A card of the watch's own for a member with no roster card: named by the member, and steered while it lives. */
const looseCard = (title: string): Card => ({ title, work: '', settings: '', status: 'working' })

/**
 * The cards and rows the check reads, from the roster's cards, the poll's rows
 * and the service's records (brigade-panel C13). A member the service runs, a Claude
 * Code one included, may have no
 * session file, so its record stands in:
 *
 * - A roster card with no session row whose member is such a one gets a row
 *   from its record: status `idle` while the record says `idle`, `done` or
 *   `failed`, else the record's state; its update time is the record's
 *   `stateAt`.
 * - Such a member with no roster card, as the pane draws it, gets a card of the
 *   watch's own, named by the member, once a complete read has seen it
 *   starting, working or waiting, so a reload does not note every member that
 *   ended in the last day.
 * - While a record row is idle, the card's window starts no earlier than just
 *   before `stateAt`, so each turn the member ends is a window of its own.
 * - With the records not all read, each card that had a record row keeps one
 *   of status `?`, so it is neither noted nor gone. A card whose record row
 *   leaves a complete read is not counted gone either: the record's own
 *   states say how its run ended.
 */
export function recordRows(w: Watch, cards: readonly Card[], matched: ReadonlyMap<string, readonly SessionRow[]>, members: readonly Member[], complete: boolean, now: number): { cards: Card[]; rows: Map<string, readonly SessionRow[]> } {
  const rows = new Map(matched)
  const titles = new Set(cards.map(c => c.title))
  let loose: Card[]
  if (complete) {
    const taken = new Set(cards.map(c => memberOf(c, members, now)?.id))
    const free = new Map<string, Member>()
    for (const m of members) {
      if (taken.has(m.id) || titles.has(m.name) || free.has(m.name)) continue
      const same = memberOf({ title: m.name }, members, now)
      if (same !== undefined) free.set(m.name, same)
    }
    for (const [name, m] of free) if (!ENDED.has(m.state) && m.state !== 'stopped') w.armed.add(name)
    for (const name of [...w.armed]) if (!free.has(name)) w.armed.delete(name)
    loose = [...w.armed].map(looseCard)
  } else {
    loose = [...w.loose].filter(t => !titles.has(t)).map(looseCard)
  }
  const all = [...cards, ...loose]
  const fromRecord = new Set<string>()
  const ids = new Map<string, string>()
  const routine = new Set<string>()
  for (const c of all) {
    if ((matched.get(c.title) ?? []).length > 0) continue
    if (!complete) {
      if (w.fromRecord.has(c.title)) rows.set(c.title, [{ name: c.title, status: '?' }])
      continue
    }
    const m = memberOf(c, members, now)
    if (m === undefined) continue
    fromRecord.add(c.title)
    ids.set(c.title, m.id)
    // No service holds a live member whose heartbeat stopped, so nobody can reach it: it is neither noted nor gone (GRIM-406).
    if (isLive(m) && now - m.heartbeat > UNREACHED_MS) {
      rows.set(c.title, [{ name: m.name, status: '?' }])
      continue
    }
    const idle = ENDED.has(m.state)
    rows.set(c.title, [{ name: m.name, status: idle ? 'idle' : m.state, updatedAt: m.stateAt }])
    if (idle && m.isRoutineEnd === true) routine.add(c.title)
    if (idle) w.sent.set(c.title, Math.max(w.sent.get(c.title) ?? -Infinity, m.stateAt - 1))
  }
  if (complete) {
    for (const t of w.fromRecord) if (!fromRecord.has(t) && (matched.get(t) ?? []).length === 0) w.seen.delete(t)
    w.fromRecord = fromRecord
    w.ids = ids
    w.routine = routine
    w.loose = new Set(loose.map(c => c.title))
  }
  return { cards: all, rows }
}

/** One full read's check: the note to submit, or undefined. It stamps the
 *  gap and holds the cards it names as pending, so no later poll names them
 *  while the submit waits; `landed` marks them noted, and `released` lets a
 *  dropped note's cards be found again after the gap. It drops every title
 *  not in `cards`. Call it only after a complete read of the session files: a
 *  card missing from a partial read is not gone. */
export function quietCheck(w: Watch, cards: readonly Card[], matched: ReadonlyMap<string, readonly SessionRow[]>, now: number): Quiet | undefined {
  const titles = new Set(cards.map(c => c.title))
  for (const map of [w.sent, w.heard, w.idleSeen, w.goneSeen, w.noted]) {
    for (const t of [...map.keys()]) if (!titles.has(t)) map.delete(t)
  }
  for (const set of [w.seen, w.pending, w.fromRecord, w.routine]) for (const t of [...set]) if (!titles.has(t)) set.delete(t)
  if (!Number.isFinite(now)) return undefined
  const quiet: [string, number][] = []
  for (const c of cards) {
    const rows = matched.get(c.title) ?? []
    let from: number
    if (rows.length === 0 && w.seen.has(c.title)) {
      // The session is gone: it crashed, or ended with no report.
      w.idleSeen.delete(c.title)
      if (!w.goneSeen.has(c.title)) w.goneSeen.set(c.title, now)
      from = w.goneSeen.get(c.title) ?? now
    } else {
      w.goneSeen.delete(c.title)
      const row = rows.length === 1 ? rows[0] : undefined
      if (row !== undefined) w.seen.add(c.title)
      if (row === undefined || row.status !== 'idle') {
        w.idleSeen.delete(c.title)
        continue
      }
      if (row.updatedAt === undefined && !w.idleSeen.has(c.title)) w.idleSeen.set(c.title, now)
      from = row.updatedAt ?? w.idleSeen.get(c.title) ?? now
    }
    if (c.status !== 'working') continue
    const start = Math.max(w.sent.get(c.title) ?? -Infinity, c.since ?? -Infinity)
    const heard = w.heard.get(c.title)
    if (heard !== undefined && heard >= start) continue
    if (now - Math.max(start, from) < GRACE_MS) continue
    if (w.noted.get(c.title) === start || w.pending.has(c.title)) continue
    quiet.push([c.title, start])
  }
  if (quiet.length === 0) return undefined
  if (w.lastNote !== undefined && now - w.lastNote < QUIET_GAP_MS) return undefined
  w.lastNote = now
  for (const [title] of quiet) w.pending.add(title)
  // A note that names only turns that ended on routine text waits as a routine message does (GRIM-425).
  const routine = quiet.every(([title]) => w.routine.has(title))
  return { text: quietNote(quiet.map(q => q[0]), quiet.some(([title]) => w.fromRecord.has(title)), w.ids), cards: quiet, routine }
}

/** A note's submit resolved with no drop: each card it named is noted for its
 *  window. */
export function landed(w: Watch, q: Quiet): void {
  for (const [title, start] of q.cards) {
    w.noted.set(title, start)
    w.pending.delete(title)
  }
}

/** A note's submit was dropped or rejected: its cards may be found again. */
export function released(w: Watch, q: Quiet): void {
  for (const [title] of q.cards) w.pending.delete(title)
}
