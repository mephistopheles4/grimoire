// The decision log as the pane has it: the reads of the logs, marks and archive,
// the marks' writes, and what a press in the Decisions tab does.

import { atom, read, update } from 'claude-code'
import type { Args, EngineInterface } from 'claude-code'
// @ts-ignore TS5097: Node needs the extension.
import { AHEAD_MS, placeArchive, placeDecisions, placeMarks } from '../roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { Placed } from '../roster.ts'
import {
  MAX_ARCHIVE_BYTES, MAX_LOG_BYTES, MAX_MARKS_BYTES, addMarks, checkArchive, checkLog, checkMarks, drawnLogs,
  dropsLiveMark, flaggedRows, inFixedShape, leadFlagKeys, markAllSet, markKey, mergeMarks, pruneArchive, reportedLogs,
  reviewCards, searchWords, serializeArchive, serializeMarks, withArchive, withLeadFlags, writerName,
// @ts-ignore TS5097: Node needs the extension.
} from '../decisions.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { ArchivePart, DecisionEntry, DecisionLog, MarkState, MarksFile, ReadLog, Row } from '../decisions.ts'
// @ts-ignore TS5097: Node needs the extension.
import { MAX_PICKED } from '../view.ts'
import type { ViewEntry } from '../view-shape.mjs'
// @ts-ignore TS5097: Node needs the extension.
import { EMPTY_READ, redraw, shared } from './state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { statPath, where } from './host.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { Where } from './host.ts'
// @ts-ignore TS5097: Node needs the extension.
import { drawAnew } from './lead-view.ts'

const query = atom({ plugin: 'grimoire', key: 'query' } as const, '')
const decisionsSeen = atom({ plugin: 'grimoire', key: 'decisionsSeen' } as const, 0)

// --- the decision log (spec 402) --------------------------------------------
//
// While the mod's reads run (ADR 0019), the roster timer's tick
// reads this session's own decision log and marks file (since issue 509 no
// other session's), from brigade/decisions and brigade/marks in the plugin's
// data folder. Every file is placed by the roster's path rule before it is
// read, its size checked against its kind's cap before the read and its length
// after, and its text held to its kind's strict check (decisions.ts); a file
// that fails, or is dated more than two minutes ahead of the engine clock, is
// skipped and counted. A file is read again only when its size or time
// changed. What was read stays in the module and never enters plugin state: a
// reload starts it over, which costs one read per file. A read's error message
// is dropped.

// The decision archive's parts (brigade-panel C10) are a third kind, each by its number.
type Kind = 'decisions' | 'marks' | 'archive'
const CAPS: Record<Kind, number> = { decisions: MAX_LOG_BYTES, marks: MAX_MARKS_BYTES, archive: MAX_ARCHIVE_BYTES }
type KindFile = DecisionLog | MarksFile | ArchivePart
// What one read of a file gave: the checked file, or undefined when it failed
// a check.
type KindRead = { value: KindFile | undefined }
// By kind and session id, what the last read of each file gave, with the
// listing's size and time.
export type Held = KindRead & { size: number; mtimeMs: number }
// What the tab draws from, as of the last read, and this session's id.
export type TabRead = {
  logs: ReadLog[]
  marks: { sid: string; file: MarksFile }[]
  sid: string
  skipped: number
}
let readingDecisions = false

export function placeKind($: EngineInterface, at: Where, kind: Kind, sid: string, part = 1): Promise<Placed> {
  const stat = (path: string) => statPath($, path)
  if (kind === 'archive') return placeArchive(at.config, at.plugin, sid, part, stat)
  return kind === 'decisions' ? placeDecisions(at.config, at.plugin, sid, stat) : placeMarks(at.config, at.plugin, sid, stat)
}

// A file of a kind, placed again by the path rule for its session id, its size
// checked before the read and its length after. No value on any failure.
export async function readKind($: EngineInterface, at: Where, kind: Kind, sid: string, part?: number): Promise<KindRead> {
  try {
    const placed = await placeKind($, at, kind, sid, part)
    if ('refused' in placed || placed.existing === undefined || placed.existing.size > CAPS[kind]) return { value: undefined }
    const text = String(await $.fs.read(placed.file))
    if (new TextEncoder().encode(text).length > CAPS[kind]) return { value: undefined }
    const checked = kind === 'decisions' ? checkLog(text) : kind === 'archive' ? checkArchive(text) : checkMarks(text)
    if ('error' in checked) return { value: undefined }
    return { value: checked.value }
  } catch {
    return { value: undefined }
  }
}

// One listing entry the reads may take: a plain file named by a session id,
// with its size and time.
type Listed = { sid: string; size: number; mtimeMs: number; part?: number }

// This session's own file of a kind, as the path rule placed it, by its own
// stat; the folder is not listed. The tab reads its decision log and marks
// file this way, so no other session's file is named or read (issue 509).
// `refused` when the rule refuses the path.
async function ownKind($: EngineInterface, at: Where, kind: Kind) {
  const placed = await placeKind($, at, kind, at.id)
  if ('refused' in placed) return { refused: true as const, placed }
  let own: Listed | undefined
  if (placed.existing !== undefined) {
    const s = await $.fs.stat(placed.file, { resolve: true }).catch(() => undefined)
    if (s !== undefined && typeof s.mtimeMs === 'number') own = { sid: at.id, size: s.size, mtimeMs: s.mtimeMs }
  }
  return { refused: false as const, placed, own }
}

// The cache's key: kind and session id, and an archive part's number.
export const heldKey = (kind: Kind, sid: string, part?: number) => (part === undefined ? `${kind} ${sid}` : `${kind} ${sid} ${part}`)

// This session's archive parts as the path rule places them, from 1 up to the
// first that is missing (ADR 0046), each with its stat for the cache.
// `damaged` lists the parts refused as files, so a reader skips them and a
// writer passes them by; `refused` is a refusal on the way to the folder, or the cap on damaged parts.
export async function ownParts($: EngineInterface, at: Where) {
  const found: (Listed & { part: number })[] = []
  const damaged: number[] = []
  for (let n = 1; ; n++) {
    const placed = await placeKind($, at, 'archive', at.id, n)
    if ('refused' in placed) {
      // A folder whose every path fails is no archive: a hundred damaged parts in all end the walk, which then reads as refused.
      if (placed.ofFile !== true || damaged.length >= 100) return { found, damaged, refused: true as const, last: n - 1 }
      damaged.push(n)
      continue
    }
    if (placed.existing === undefined) return { found, damaged, refused: false as const, last: n - 1 }
    const s = await $.fs.stat(placed.file, { resolve: true }).catch(() => undefined)
    if (s === undefined || typeof s.mtimeMs !== 'number') damaged.push(n)
    else found.push({ sid: at.id, size: s.size, mtimeMs: s.mtimeMs, part: n })
  }
}

// One file through the cache: read again only when its size or time moved.
// Returns the checked file, and whether this call read it.
async function heldFile($: EngineInterface, at: Where, kind: Kind, f: Listed) {
  const k = heldKey(kind, f.sid, f.part)
  const was = shared.held.get(k)
  if (was !== undefined && was.size === f.size && was.mtimeMs === f.mtimeMs) return { value: was.value, fresh: false }
  const got = await readKind($, at, kind, f.sid, f.part)
  shared.held.set(k, { size: f.size, mtimeMs: f.mtimeMs, ...got })
  return { ...got, fresh: true }
}

// The pane's read of the decision files, at each roster tick and at arm.
export async function readDecisions($: EngineInterface, live: () => boolean) {
  if (readingDecisions) return
  readingDecisions = true
  try {
    const at = await where($)
    if ('error' in at) return
    const now = await $.clock.now()
    // A clock answer that is not a whole number reads nothing this tick, so
    // no file dated ahead slips past the skip.
    if (!Number.isSafeInteger(now) || now < 0) return
    const next: TabRead = { ...EMPTY_READ, logs: [], marks: [], sid: at.id }
    let changed = false
    const kept = new Set<string>()
    const ahead = (entries: DecisionEntry[]) => entries.filter(e => e.at <= now + AHEAD_MS)
    let ownLog: DecisionLog | undefined
    for (const kind of ['decisions', 'marks'] as const) {
      // The tab reads this session's own decision log and marks file alone
      // (issue 509, ADR 0017).
      const l = await ownKind($, at, kind)
      if (!live()) return
      if (l.refused) {
        next.skipped++
        continue
      }
      for (const f of l.own !== undefined ? [l.own] : []) {
        kept.add(`${kind} ${f.sid}`)
        if (f.mtimeMs > now + AHEAD_MS) {
          next.skipped++
          continue
        }
        const got = await heldFile($, at, kind, f)
        if (!live()) return
        changed ||= got.fresh
        if (got.value === undefined) next.skipped++
        else if (got.value.kind === 'decisions') ownLog = { ...got.value, entries: ahead(got.value.entries) }
        else if (got.value.kind === 'marks') next.marks.push({ sid: f.sid, file: got.value })
      }
    }
    // This session's archive parts (brigade-panel C10), drawn with its log, each entry once.
    const p = await ownParts($, at)
    if (!live()) return
    next.skipped += p.damaged.length + (p.refused ? 1 : 0)
    const parts: { n: number; part: ArchivePart }[] = []
    for (const f of p.found) {
      kept.add(heldKey('archive', f.sid, f.part))
      if (f.mtimeMs > now + AHEAD_MS) {
        next.skipped++
        continue
      }
      const got = await heldFile($, at, 'archive', f)
      if (!live()) return
      changed ||= got.fresh
      if (got.value?.kind === 'archive') parts.push({ n: f.part, part: { ...got.value, entries: ahead(got.value.entries) } })
      else next.skipped++
    }
    next.logs = withArchive(at.id, '', ownLog, parts)
    for (const k of [...shared.held.keys()]) {
      if (!kept.has(k)) {
        shared.held.delete(k)
        changed = true
      }
    }
    const counts = (t: TabRead) => `${t.logs.length} ${t.marks.length} ${t.skipped}`
    changed ||= counts(next) !== counts(shared.tabRead)
    shared.tabRead = next
    if (changed) await update($, decisionsSeen, n => ((typeof n === 'number' ? n : 0) + 1) % 1000000)
  } catch {
    // The next tick reads again.
  } finally {
    readingDecisions = false
  }
}

// This session's own marks file, for log_decision's drop rule, and for the pane's own
// append to a full log: an entry with no readable read mark counts as unread. Since
// issue 509 no other session's marks file is listed or read: no other pane marks this
// session's entries, so a mark there would only be one the tab cannot show.
export async function allReadMarks($: EngineInterface, at: Where, now: number) {
  return readMarks($, at, now)
}

// The marks of this session's own marks file, read by its own path and merged. None at
// all when the folder is refused or the file is missing, dated more than two minutes
// ahead, over the marks cap or fails its check, so a flag only it holds never loses to
// an older read mark (PR 498) and its entries stay unread, which fails safe.
async function readMarks($: EngineInterface, at: Where, now: number) {
  try {
    const o = await ownKind($, at, 'marks')
    if (o.refused) return new Map<string, MarkState>()
    const f = o.own
    if (f === undefined || f.mtimeMs > now + AHEAD_MS || f.size > MAX_MARKS_BYTES) return new Map<string, MarkState>()
    const got = await heldFile($, at, 'marks', f)
    if (got.value === undefined || got.value.kind !== 'marks') return new Map<string, MarkState>()
    return mergeMarks([got.value], now)
  } catch {
    return new Map<string, MarkState>()
  }
}

// The writes to one session's log, from the tool or the pane, take turns in
// one queue, so no write is lost and no id is reused; the marks file's
// writes take turns in another.
let logWriting: Promise<unknown> = Promise.resolve()
let marksWriting: Promise<unknown> = Promise.resolve()
export function logTurn<T>(work: () => Promise<T>): Promise<T> {
  const run = logWriting.then(work, work)
  logWriting = run.catch(() => undefined)
  return run
}
export function marksTurn<T>(work: () => Promise<T>): Promise<T> {
  const run = marksWriting.then(work, work)
  marksWriting = run.catch(() => undefined)
  return run
}

// One mark for each row given, in this session's own marks file, in one write
// in its queue. False when they could not be written; then nothing was changed.
function writeMarks($: EngineInterface, rows: readonly Row[], state: 'read' | 'flagged' | 'unflagged'): Promise<boolean> {
  return marksTurn(() => writeMarksNow($, rows, state))
}

// The body of a marks write, with no turn of its own: a caller already in the
// marks queue's turn (Mark all as read) calls this, so the queue cannot wait on itself.
// With `bulk` (Mark all as read) it writes nothing when the caps would push
// out a mark that is still its entry's newest state.
export async function writeMarksNow($: EngineInterface, rows: readonly Row[], state: 'read' | 'flagged' | 'unflagged', bulk = false): Promise<boolean> {
  shared.marksFull = false
  try {
    const at = await where($)
    if ('error' in at) return false
    const placed = await placeKind($, at, 'marks', at.id)
    if ('refused' in placed) return false
    let file: MarksFile | undefined
    if (placed.existing !== undefined) {
      if (placed.existing.size > MAX_MARKS_BYTES) return false
      const was = checkMarks(String(await $.fs.read(placed.file)))
      if ('error' in was) return false
      file = was.value
    }
    const now = await $.clock.now()
    const known = new Set(shared.tabRead.logs.flatMap(l => l.log.entries.map(e => markKey(l.sid, e.id, e.at))))
    const others = shared.tabRead.marks.filter(m => m.sid !== at.id).map(m => m.file)
    const value = addMarks(file, rows.map(r => ({ log: r.sid, id: r.entry.id, entryAt: r.entry.at, state, at: now })), known, others, now, leadFlagKeys(shared.tabRead.logs, shared.tabRead.sid))
    if (bulk && dropsLiveMark(file, value, others, known, new Set(rows.map(r => markKey(r.sid, r.entry.id, r.entry.at))), now)) {
      shared.marksFull = true
      return false
    }
    const text = serializeMarks(value)
    if ('error' in text) return false
    await $.fs.write(placed.file, text.value)
    // The tab shows the mark at once; the next read finds the file again.
    shared.held.delete(`marks ${at.id}`)
    shared.tabRead = { ...shared.tabRead, marks: [...shared.tabRead.marks.filter(m => m.sid !== at.id), { sid: at.id, file: value }] }
    // The parts holding an entry just marked lose what the owner read (brigade-panel
    // C10), in the log's queue; the mark stands whatever the prune does.
    const keys = new Set(rows.map(r => markKey(r.sid, r.entry.id, r.entry.at)))
    const touched = shared.tabRead.logs.filter(l => l.sid === at.id && l.part !== undefined && l.log.entries.some(e => keys.has(markKey(l.sid, e.id, e.at))))
    if (touched.length > 0) void logTurn(() => pruneParts($, at, touched.map(l => l.part!))).then(() => drawAnew($)).catch(() => undefined)
    return true
  } catch {
    return false
  }
}

// Each part named, read again and held to its check, without the entries the
// owner read and did not flag, written only when that changed. A part that
// fails anything is left as it is; the next prune tries again.
async function pruneParts($: EngineInterface, at: Where, numbers: readonly number[]) {
  const now = await $.clock.now()
  const read = await readMarks($, at, now)
  for (const n of numbers) {
    const got = await readKind($, at, 'archive', at.id, n)
    if (got.value?.kind !== 'archive') continue
    const pruned = pruneArchive(got.value, read, at.id)
    const text = serializeArchive(pruned)
    if (pruned === got.value || 'error' in text) continue
    const placed = await placeKind($, at, 'archive', at.id, n)
    if ('refused' in placed) continue
    await $.fs.write(placed.file, text.value)
    shared.held.delete(heldKey('archive', at.id, n))
    shared.tabRead = {
      ...shared.tabRead,
      logs: shared.tabRead.logs.map(l => (l.sid === at.id && l.part === n ? { ...l, log: { ...l.log, entries: l.log.entries.filter(e => pruned.entries.some(x => x.id === e.id)) } } : l)),
    }
  }
}

let heldOf: { of: TabRead['logs'] } & ReturnType<typeof reportedLogs> = { of: [], logs: [], left: 0 }
/** What was read with no more of the archive than a report holds, worked out once for each read. */
export function heldLogs() {
  if (heldOf.of !== shared.tabRead.logs) heldOf = { of: shared.tabRead.logs, ...reportedLogs(shared.tabRead.logs) }
  return heldOf
}
// The logs as the tab draws them: each writer named from the session files,
// and an Owner, Pane or alarm entry out of its fixed shape left out.
const tabLogs = (): ReadLog[] =>
  heldLogs().logs.map(l => ({ ...l, writer: writerName(shared.sessionRows, l.sid), log: { ...l.log, entries: l.log.entries.filter(inFixedShape) } }))
// What each view of the Decisions tab draws (issue 509, ADR 0017): this
// session's own log alone, so no card, row or count comes from another log.
// The render and every press work from this one set, so a row's place in a key
// matches its place on screen. A lead's own flag reads as a flagged mark until
// the owner marks the entry (issue 459).
// The service draws from a report of it, so it has no more of the archive than
// a report holds (GRIM-444).
export function tabView(now: number) {
  const logs = drawnLogs(tabLogs(), shared.tabRead.sid)
  const states = withLeadFlags(mergeMarks(shared.tabRead.marks.map(m => m.file), now), logs, shared.tabRead.sid)
  return { states, logs }
}
/** One entry as the tab draws it, from the service's view. */
export type Drawn = Omit<Row, 'entry'> & { entry: DecisionEntry & Pick<ViewEntry, 'mark' | 'answeredBy'> }

export const queryFrom = (stored: unknown): string => (typeof stored === 'string' ? [...stored].slice(0, 200).join('') : '')

// A press on To review's Read, next, Flag or Skip: it acts only while the
// card its key names is under To review by the mod's own files, which can be
// newer than what the service gave to draw. A lone card's key names its
// entry by id and time, and acts only while that entry still draws alone; a
// pair card's key names the waiting entry and its answer (spec 448 S4), and
// acts only while that same answer still pairs with it, so an answer that
// arrived after the draw is never marked. Flag marks flagged, which counts as
// read, so the card leaves To review for Flagged. Since spec 448 the card is
// worked out in the marks queue's turn, after every earlier write has landed,
// and a pair's two marks are one write.
export async function pressReview($: EngineInterface, verb: string, id: string, entryAt: number, answer?: { id: string; at: number }) {
  await marksTurn(async () => {
    const now = await $.clock.now()
    const v = tabView(now)
    const card = reviewCards(v.logs, shared.tabRead.sid, v.states, new Set(), []).cards.find(c => c.row.entry.id === id && c.row.entry.at === entryAt)
    if (card === undefined) return
    const { row: head, answer: paired } = card
    if (answer === undefined ? paired !== undefined : paired === undefined || paired.entry.id !== answer.id || paired.entry.at !== answer.at) return
    const rows = paired === undefined ? [head] : [head, paired]
    const keys = rows.map(r => markKey(r.sid, r.entry.id, r.entry.at))
    if (verb === 'dnext' || verb === 'dflag') {
      const saved = await writeMarksNow($, rows, verb === 'dflag' ? 'flagged' : 'read')
      shared.markFailed = !saved
      if (saved) for (const k of keys) shared.skipped.delete(k)
    } else {
      for (const k of keys) shared.skipped.add(k)
      const q = reviewCards(v.logs, shared.tabRead.sid, v.states, shared.skipped, searchWords(queryFrom(await read($, query))))
      if (q.cards.every(c => shared.skipped.has(markKey(c.row.sid, c.row.entry.id, c.row.entry.at)))) shared.skipped.clear()
    }
  })
  await drawAnew($)
}

// Mark all as read's label (issue 509): the same whatever the count.
export const MARK_ALL_LABEL = '✓ Mark all as read'

// A press on To review's Mark all as read (issue 466, issue 509): everything
// under To review, its cards, whatever the search is. In
// the marks queue's turn, after every earlier write has landed, the set is
// worked out again from the logs read, the marks as just written and the session
// states. It acts only when the set's size and hash match the key, then writes
// once, in the same turn; else it writes nothing and the tab draws again with
// the new count. It also writes nothing, and says the mark was not saved, when
// the marks file's caps would push out a mark that is still its entry's newest
// state (q7 A).
export async function pressMarkAll($: EngineInterface, n: number, hash: string) {
  await marksTurn(async () => {
    const now = await $.clock.now()
    const v = tabView(now)
    const q = reviewCards(v.logs, shared.tabRead.sid, v.states, shared.skipped, [])
    const set = markAllSet(q.cards)
    if (set.n !== n || set.hash !== hash) return
    const saved = await writeMarksNow($, set.rows, 'read', true)
    shared.markFailed = !saved
    if (saved) for (const r of set.rows) shared.skipped.delete(markKey(r.sid, r.entry.id, r.entry.at))
  })
  await drawAnew($)
}

// Flagged to revisit as the tab draws it now: the logs read, the merged marks
// and the search.
async function flaggedNow($: EngineInterface): Promise<Row[]> {
  const now = await $.clock.now()
  const v = tabView(now)
  return flaggedRows(v.logs, v.states, searchWords(queryFrom(await read($, query))))
}

// A press on a Flagged row's fold, pick box or Unflag: it acts only while the
// entry its key names, by id and time, is still flagged.
// Unflag marks the entry unflagged, which counts as read.
export async function pressFlagged($: EngineInterface, verb: string, id: string, entryAt: number) {
  const r = (await flaggedNow($)).find(({ entry }) => entry.id === id && entry.at === entryAt)
  if (r === undefined) return
  const k = markKey(r.sid, r.entry.id, r.entry.at)
  if (verb === 'dfopen') {
    if (shared.openedFlagged.has(k)) shared.openedFlagged.delete(k)
    else shared.openedFlagged.add(k)
  } else if (verb === 'dfpick') {
    if (shared.pickedRows.has(k)) shared.pickedRows.delete(k)
    else if (shared.pickedRows.size < MAX_PICKED) shared.pickedRows.add(k)
  } else {
    const saved = await writeMarks($, [r], 'unflagged')
    shared.markFailed = !saved
    if (saved) {
      shared.pickedRows.delete(k)
      shared.openedFlagged.delete(k)
    }
    return drawAnew($)
  }
  await redraw($)
}

// The Dismiss island on the Decisions tab: every picked row still shown in
// Flagged is unflagged, which counts as read, in one write; a pick no longer
// flagged is left out. A write that fails changes nothing and keeps the picks.
export async function dismissFlagged($: EngineInterface) {
  const rows = (await flaggedNow($)).filter(r => shared.pickedRows.has(markKey(r.sid, r.entry.id, r.entry.at)))
  if (rows.length > 0) {
    const saved = await writeMarks($, rows, 'unflagged')
    shared.markFailed = !saved
    if (saved) {
      for (const r of rows) {
        shared.pickedRows.delete(markKey(r.sid, r.entry.id, r.entry.at))
        shared.openedFlagged.delete(markKey(r.sid, r.entry.id, r.entry.at))
      }
    }
  }
  await drawAnew($)
}

// This session's own log as set_roster's gate reads it, inside the log's queue,
// through the same path rule and strict check as an append. A log that is
// missing, over the cap, unreadable or failing its check counts as none.
export async function readOwnLog($: EngineInterface, at: Where): Promise<DecisionLog | undefined> {
  try {
    const placed = await placeKind($, at, 'decisions', at.id)
    if ('refused' in placed || placed.existing === undefined || placed.existing.size > MAX_LOG_BYTES) return undefined
    const was = checkLog(String(await $.fs.read(placed.file)))
    return 'error' in was ? undefined : was.value
  } catch {
    return undefined
  }
}

/** What the owner types in the tab's search box. */
export async function searchTyped<E extends Args<'ui.input'>, R>($: EngineInterface, e: E, next: (e: E) => R): Promise<Awaited<R>> {
  await update($, query, () => queryFrom(e.value))
  void drawAnew($).catch(() => undefined)
  return await next(e)
}
