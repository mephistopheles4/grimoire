// A send to a name that lists twice (GRIM-41), as plain TypeScript with no
// engine import, so tests/brigade-send.test.mjs runs it directly. A session with
// Remote Control, a Claude Code member the Brigade service runs among them, is
// listed on this machine and as a Remote Control row, under one name
// (brigade-panel C19). A message to a
// member through the service's own `send` is the service's to check, from the
// member's dispatch record, whatever its harness, and the lead reaches such a
// member there, by its member id. This reads the message tool's own structured
// listing and never readdresses a send (GRIM-298): auto mode judges the input
// the lead wrote, and blocked every message whose `to` the hook had changed. A
// name that lists twice is refused. The twin, a session on this machine and its
// Remote Control row, is refused with the `name [ref]` of its row here, for the
// lead to send itself; any other shared shape it can see is refused with fixed
// words. A lone row passes on as sent, and a row the listing does not hold
// cannot be refused.
//
// It also holds the cold check (GRIM-86): a message to a member idle for over
// an hour is refused, because it would make the member re-read its whole
// context at full price. A message whose first line is the wake line passes
// (GRIM-87), so the lead can wake a member on purpose.

import {
  AHEAD_MS,
// @ts-ignore TS5097: Node needs the extension.
} from './roster.ts'
import {
  sendsMessage,
// @ts-ignore TS5097: Node needs the extension.
} from './reminder.ts'

/** A row's `type` for a session on this machine, as the engine's own session
 *  files spell its kind, and for a Remote Control row. */
const LOCAL: ReadonlySet<string> = new Set(['interactive', 'bg', 'daemon', 'daemon-worker'])
const REMOTE = 'remote_control'
const AWAY: ReadonlySet<string> = new Set([REMOTE, 'cloud'])

/** A ref as it can stand between the brackets of `name [ref]`. */
const REF = /^[A-Za-z0-9_-]{1,80}$/

/** The most pages of one listing read for a send. */
export const MAX_PAGES = 10

/** The first half of each refusal's next step: a member the service runs is
 *  never reached by its name in this tool (GRIM-298). */
const BY_ID = "For a member the Brigade service runs, send by its member id with the service's `send`"

// Each refusal says what failed, then its next step on a line of its own (AGENTS.md, "Every refusal names its way out").
const refusal = (why: string) =>
  `Brigade: nothing was sent and nothing subscribed. ${why}\nNEXT: ${BY_ID}. For any other session, send nothing to that name by a ref; tell the owner which name it is, so they can stop or rename the extra session, then send again.`

/** A name the twin refusal may quote: one line, with no control character,
 *  line or paragraph separator or quote mark, and not too long. */
const QUOTABLE = /^[^"\u0000-\u001f\u007f\u2028\u2029]{1,300}$/

/** A session on this machine listed twice, as itself and as its Remote Control
 *  row. The lead sends to its row on this machine itself, so the tool's input
 *  is what the lead wrote. */
export const refuseTwin = (name: string, ref: string): string =>
  `Brigade: nothing was sent and nothing subscribed. That name lists twice: a session on this machine and its Remote Control row.\nNEXT: ${BY_ID}. For any other session, send to "${name} [${ref}]", its row on this machine.`

export const REFUSE_TWO_LOCAL = refusal('Two sessions on this machine have that name.')
export const REFUSE_MANY = refusal('Three or more rows have that name.')
export const REFUSE_NO_LOCAL = refusal('More than one row has that name and none is on this machine.')
export const REFUSE_UNKNOWN = refusal('Two rows have that name and they are not one session on this machine with its Remote Control row.')
export const REFUSE_PARTIAL =
  `Brigade: nothing was sent and nothing subscribed. Two rows have that name and the session list could not be read in full.\nNEXT: ${BY_ID}. For any other session, send nothing to that name by a ref; send again shortly, and if it is refused again, tell the owner the session list is incomplete.`

/** Whether `to` is a bare session name: no ref, no address, not a fixed word. */
export const needsListing = (to: unknown): to is string =>
  typeof to === 'string' && to !== '' && to !== 'main' && to !== '*' && !/^(uds|bridge):|\[[^\]]*\]$/.test(to)

const record = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {})
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(record) : [])

/** The next page's cursor, from the listing's own footer line. The line starts
 *  the line it is on; a row's line is indented, so a session's name cannot
 *  pose as it. A footer that only says to call again later is not followed:
 *  the engine repeats it, with no further rows, while a source is failing. */
export const listedCursor = (result: unknown): string | undefined => {
  const listing = record(result).listing
  if (typeof listing !== 'string') return undefined
  return /^\([^\n]*call again with [^\n]*?cursor="([0-9a-f]{1,64})" for the next page/m.exec(listing)?.[1]
}

/** A send is refused with `deny`, or passes on as sent. Nothing readdresses it. */
export type Resolved = { deny?: string }

/** What to do with a send to `name`, given every page of the listing read for
 *  it and whether pages were left unread: `deny` refuses it, and none passes it
 *  on as sent, for the engine to judge. */
export const resolveSend = (name: string, pages: readonly unknown[], unread: boolean): Resolved => {
  const rows: Record<string, unknown>[] = []
  let partial = unread
  for (const page of pages) {
    const p = record(page)
    const sections = list(p.sections)
    for (const s of [p, ...sections]) {
      // Only rows on this machine matter here: a cut-short account list
      // (`list_truncated`) leaves the local row as it was.
      if (list(s.notes).some(n => n.kind === 'local_list_failed')) partial = true
    }
    for (const s of sections) {
      const named = list(s.rows).filter(r => r.name === name)
      // The engine gives a bare name to this session's own subagent or teammate.
      if (named.length > 0 && (s.kind === 'subagents' || s.kind === 'teammates')) return {}
      rows.push(...named)
    }
  }
  const isLocal = (r: Record<string, unknown>) => typeof r.type === 'string' && LOCAL.has(r.type)
  if (rows.length < 2) return {}
  if (rows.length > 2) return { deny: REFUSE_MANY }
  const local = rows.filter(isLocal)
  if (local.length === 2) return { deny: REFUSE_TWO_LOCAL }
  if (rows.every(r => typeof r.type === 'string' && AWAY.has(r.type))) return { deny: REFUSE_NO_LOCAL }
  const ref = local[0]?.ref
  if (local.length !== 1 || !rows.some(r => r.type === REMOTE) || typeof ref !== 'string' || !REF.test(ref) || !QUOTABLE.test(name)) return { deny: REFUSE_UNKNOWN }
  if (partial) return { deny: REFUSE_PARTIAL }
  return { deny: refuseTwin(name, ref) }
}

/** What to do with a send to `name`, from the listing read page by page.
 *  `listed` makes one ListAgents call. A first page that throws throws here;
 *  a later one, or a cursor left at the cap, leaves pages unread. */
export const resolveListed = async (name: string, listed: (cursor?: string) => Promise<unknown>): Promise<Resolved> => {
  const pages = [await listed()]
  let cursor = listedCursor(pages[0])
  while (cursor !== undefined && pages.length < MAX_PAGES) {
    const page = await listed(cursor).catch(() => undefined)
    if (page === undefined) break
    pages.push(page)
    cursor = listedCursor(page)
  }
  return resolveSend(name, pages, cursor !== undefined)
}

/** A member whose last turn ended more than this long ago has lost its prompt
 *  cache. */
export const COLD_MS = 60 * 60 * 1000

export const REFUSE_COLD =
  `Brigade: nothing was sent. That session has been idle for over an hour, so a message would make it re-read its whole context at full price.\nNEXT: For new work on its issue, start a fresh session from the record on the issue, as "When the model changes or the member is cold" in head-chef's starting.md says, and ask the owner to stop the old one. To wake it on purpose, on your own judgment at level 3 and only on the owner's words at levels 1 and 2: log it with log_decision (source lead, with a flag giving the reason), then make the message's first line "COLD WAKE: <your reason>".`

/** The wake line (GRIM-87), at the very start of a message: the marker, then a
 *  reason on the same line. A reason opening `<` is the refusal's own
 *  placeholder, and no reason. */
const WAKE = /^COLD WAKE:[ \t]*[^\s<]/
const wakes = (call: unknown): boolean => {
  const m = record(call).message
  return typeof m === 'string' && WAKE.test(m)
}

/** The refusal for a lead's or member's send, or undefined to pass it on. Only a call that
 *  carries a message (with no wake line when `isMember` is false; a member's wake line never bypasses
 *  the check) to a session name, bare or with its ref, is judged: it is refused when the session files'
 *  rows hold exactly one row with that name (in another letter case when none is spelled as sent), its
 *  status is `idle` and its update time is more than `COLD_MS` before `now`. No rows (the folder was
 *  not read), no row or two for the name, no update time, or one more than `AHEAD_MS` ahead of `now`
 *  (as matchRows reads it) is no judgment. */
export const coldRefusal = (
  call: unknown,
  rows: readonly { name: string; status: string; updatedAt?: number }[] | undefined,
  now: number,
  isMember = false,
): string | undefined => {
  const sent = typeof call === 'object' && call !== null ? (call as { to?: unknown }).to : undefined
  // A name sent with its ref is judged by the name.
  const to = typeof sent === 'string' ? sent.replace(/\s*\[[^\]]*\]\s*$/, '').trim() : sent
  if (!needsListing(to) || !sendsMessage(call) || (!isMember && wakes(call)) || rows === undefined || !Number.isFinite(now)) return undefined
  const exact = rows.filter(r => r.name === to)
  const named = exact.length > 0 ? exact : rows.filter(r => r.name.toLowerCase() === to.toLowerCase())
  const only = named.length === 1 ? named[0] : undefined
  if (only === undefined) return undefined
  const { status, updatedAt } = only
  if (status !== 'idle' || typeof updatedAt !== 'number' || !Number.isFinite(updatedAt)) return undefined
  // A time ahead of the clock would never read as cold anyway; this line
  // says so, as matchRows treats such a time as no usable time.
  if (updatedAt > now + AHEAD_MS) return undefined
  return now - updatedAt > COLD_MS ? REFUSE_COLD : undefined
}
