// The sitting note (GRIM-556), as plain TypeScript with no engine import, so
// tests/brigade-sitting.test.mjs runs it directly. A member whose own state has
// stood `idle` for 20 minutes, with no send from the lead since it went idle,
// is noted to the lead once each idle spell: "give it its next item, or stop
// it". Brigade can't see the lead's queue, so the lead checks its own. A spell
// ends when the member works again, the lead sends to it, or it stops. A
// member the quiet note (brigade-panel C13) named is noted here too, 20 minutes
// on: the lead's answer to that note is often that the member waits on its own
// run, and still sitting then is the stall to catch (lead decision 606).
//
// Both lead paths use it: the Claude Code mod's poll (register.tsx), from the
// quiet watch's cards and rows, and the wake engine for Antigravity and Codex
// leads (service/wakes.ts), from each armed member's last move. Everything here
// is module memory, keyed by card title or member id: a reload starts every
// spell again, so a member still sitting can be noted once more.

import {
  QUIET_GAP_MS, whoOf,
// @ts-ignore TS5097: Node needs the extension.
} from './quiet.ts'
import type { Watch } from './quiet.ts'
import {
  memberOf,
// @ts-ignore TS5097: Node needs the extension.
} from './dispatch.ts'
import type { Member } from './dispatch.ts'
import type { Card } from './types'
import type { SessionRow } from './roster.ts'

/** How long a member stays idle, with no send from the lead, before it is noted. */
export const SITTING_MS = 20 * 60 * 1000

/** One member as a check reads it: its key and title, its member id when the
 *  service runs it, whether its own state is `idle`, when it went idle, if
 *  known, and the lead's last send to it. */
export type Seat = { key: string; title: string; id?: string; idle: boolean; at?: number; sent?: number }

/** Per-key times and marks, in milliseconds on the caller's clock. */
export type Sitting = {
  /** When the first check saw an idle seat with no time of its own. */
  seen: Map<string, number>
  /** The spell start a landed note named the seat for. */
  noted: Map<string, number>
  /** The seats a note names while its submit has not resolved. */
  pending: Set<string>
  /** When the last note went. */
  lastNote?: number
}

export const newSitting = (): Sitting => ({ seen: new Map(), noted: new Map(), pending: new Set() })

/** A note the check found: its text, each seat it names with its spell start, and never routine. */
export type Found = { text: string; seats: readonly (readonly [string, number])[]; routine: false }

/** The note's text for these titles, named as the quiet note names them. */
export function sittingNote(titles: readonly string[], ids: ReadonlyMap<string, string> = new Map()): string {
  const { who, many } = whoOf(titles, ids)
  return many
    ? `Brigade (plugin note): ${who} have sat idle 20 minutes since their last turn. Give each its next item, or stop it, as head-chef's "Sending and idle notices" says.`
    : `Brigade (plugin note): ${who} has sat idle 20 minutes since its last turn. Give it its next item, or stop it, as head-chef's "Sending and idle notices" says.`
}

/** One check: the note to submit, or undefined. It stamps the gap and holds
 *  the seats it names as pending; `landed` marks them noted, `released` lets a
 *  dropped note's seats be found again after the gap. A key not in `seats` is
 *  forgotten. */
export function sittingCheck(s: Sitting, seats: readonly Seat[], now: number, ms = SITTING_MS, gap = QUIET_GAP_MS): Found | undefined {
  const keys = new Set(seats.map(x => x.key))
  for (const map of [s.seen, s.noted]) for (const k of [...map.keys()]) if (!keys.has(k)) map.delete(k)
  for (const k of [...s.pending]) if (!keys.has(k)) s.pending.delete(k)
  if (!Number.isFinite(now)) return undefined
  const sitting: [Seat, number][] = []
  for (const x of seats) {
    if (!x.idle) {
      s.seen.delete(x.key)
      continue
    }
    if (x.at === undefined && !s.seen.has(x.key)) s.seen.set(x.key, now)
    const start = x.at ?? s.seen.get(x.key) ?? now
    // A send at or after the spell start ends it.
    if (x.sent !== undefined && x.sent >= start) continue
    if (now - start < ms) continue
    if (s.noted.get(x.key) === start || s.pending.has(x.key)) continue
    sitting.push([x, start])
  }
  if (sitting.length === 0) return undefined
  if (s.lastNote !== undefined && now - s.lastNote < gap) return undefined
  s.lastNote = now
  for (const [x] of sitting) s.pending.add(x.key)
  const ids = new Map(sitting.flatMap(([x]) => (x.id === undefined ? [] : [[x.title, x.id] as const])))
  return { text: sittingNote(sitting.map(([x]) => x.title), ids), seats: sitting.map(([x, start]) => [x.key, start] as const), routine: false }
}

/** A note's submit resolved with no drop: each seat it named is noted for its spell. */
export function landed(s: Sitting, f: Found): void {
  for (const [key, start] of f.seats) {
    s.noted.set(key, start)
    s.pending.delete(key)
  }
}

/** A note's submit was dropped or rejected: its seats may be found again. */
export function released(s: Sitting, f: Found): void {
  for (const [key] of f.seats) s.pending.delete(key)
}

/**
 * The Claude Code mod's seats, from the quiet watch's cards and rows after
 * `recordRows`. A card marked `stopped` is left out, and so is one with no
 * single row or one the quiet note holds pending. A member the service runs is
 * read from its own record, since its row folds `done` and `failed` into
 * `idle`; any other reads its session row.
 */
export function cardSeats(w: Watch, cards: readonly Card[], rows: ReadonlyMap<string, readonly SessionRow[]>, members: readonly Member[], now: number): Seat[] {
  return cards.flatMap(c => {
    if (c.status === 'stopped' || w.pending.has(c.title)) return []
    const [row, other] = rows.get(c.title) ?? []
    if (row === undefined || other !== undefined) return []
    const sent = w.sent.get(c.title)
    const id = w.ids.get(c.title)
    const base = { key: c.title, title: c.title, ...(id === undefined ? {} : { id }), ...(sent === undefined ? {} : { sent }) }
    if (w.fromRecord.has(c.title)) {
      const m = memberOf(c, members, now)
      if (m === undefined || row.status === '?') return []
      return [{ ...base, idle: m.state === 'idle', at: m.stateAt }]
    }
    return [{ ...base, idle: row.status === 'idle', ...(row.updatedAt === undefined ? {} : { at: row.updatedAt }) }]
  })
}
