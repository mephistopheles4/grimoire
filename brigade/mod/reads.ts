// The mod's reads while its session leads or a page holds its seat: the timers and the
// live poll of sessions and members.

import type { EngineInterface, Timer } from 'claude-code'
// @ts-ignore TS5097: Node needs the extension.
import { readSessions } from '../view.ts'
// @ts-ignore TS5097: Node needs the extension.
import { matchRows, sepOf } from '../roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { SessionRow } from '../roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import { folderFrom, readMembers, scopedMembers } from '../dispatch.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { Member, RecordMemory } from '../dispatch.ts'
// @ts-ignore TS5097: Node needs the extension.
import { landed as quietLanded, newWatch, quietCheck, recordRows, released as quietReleased } from '../quiet.ts'
// @ts-ignore TS5097: Node needs the extension.
import { cardSeats, landed as sittingLanded, newSitting, released as sittingReleased, sittingCheck } from '../sitting.ts'
// @ts-ignore TS5097: Node needs the extension.
import { leadPost } from '../lead-relay.ts'
// @ts-ignore TS5097: Node needs the extension.
import { shared } from './state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { where } from './host.ts'
// @ts-ignore TS5097: Node needs the extension.
import { startFollowing } from './lead-view.ts'
// @ts-ignore TS5097: Node needs the extension.
import { missWatch, WATCH_MS } from './pr-watch.ts'
// @ts-ignore TS5097: Node needs the extension.
import { readDecisions } from './log.ts'
// @ts-ignore TS5097: Node needs the extension.
import { loadRoster, sweepTodos } from './roster-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { leaveBrowser, reportLead, seatHolds, stopReporting } from './browser.ts'
// @ts-ignore TS5097: Node needs the extension.
import { askCopy } from './service.ts'
// @ts-ignore TS5097: Node needs the extension.
import { WAITS_MS, pollWaits } from './waits.ts'


// The roster file is read this often.
const ROSTER_MS = 5000
// The live poll reads the engine's session files this often (#347).
const LIVE_MS = 10000
// Whether this chat's copy of the plugin is an old one is asked this often.
const COPY_MS = 60000

// The mod's own timers. A reload starts the module over and the engine
// drops the old timers with it.
export let timers: Timer[] = []

let polling = false
// The members the Brigade service has records of, as the last poll read them, and
// what that read keeps by file, for the quiet-member watch and the stop tool: what the page draws
// of a member is in the snapshot. Module memory only: no other plugin can change it.
export let members: readonly Member[] = []
export let membersUnread = false
const recordMemory: RecordMemory = new Map()
// The quiet-member watch's times and the last poll's matched rows (brigade-panel
// C13), in module memory only: a reload starts every window again.
export const watch = newWatch()
/** The sitting note's spells (GRIM-556), beside the quiet watch. */
const sitting = newSitting()
export let quietRows: ReadonlyMap<string, readonly SessionRow[]> = new Map()

/** The folder of the Brigade service that this copy of the plugin uses. A test copy has a service of its own (brigade-service C2). */
export async function ownFolder($: EngineInterface, config: string): Promise<string | undefined> {
  const root = $.plugin.root
  const stat = (path: string) => $.fs.stat(path, { resolve: true })
  const isTest = await stat(`${root}${sepOf(root)}.git`).then(() => true, () => false)
  const testRoot = isTest ? ((await stat(root).catch(() => undefined))?.realPath ?? root) : undefined
  return folderFrom(config, { profile: await $.env.get('USERPROFILE').catch(() => undefined), home: await $.env.get('HOME').catch(() => undefined) }, testRoot)
}

async function pollLive($: EngineInterface, open: () => boolean) {
  // One poll at a time: the transcript reads can take a while, so a tick
  // that finds the last poll still running does nothing.
  if (polling) return
  polling = true
  try {
    // With no roster file to read there is no brigade to show, so nothing is
    // read either; the page already shows why.
    const at = await where($)
    if ('error' in at) return
    // The stat resolves, so the place checks and the summary's path rule get
    // a real path. An engine with no listing makes the transcript finder's
    // listing reject, quietly, and the session-file read draw the fixed line.
    const io = {
      live: open,
      now: () => $.clock.now(),
      stat: (path: string) => $.fs.stat(path, { resolve: true }),
      list: async (path: string) => $.fs.list(path),
      read: async (path: string) => String(await $.fs.read(path)),
    }
    // The live state, from the engine's session files every poll, for the watch, the
    // sessions' names and what the service is told. The mod runs no `claude agents --json`,
    // which makes every running session do work at once (#347).
    const files = await readSessions(at.config, io)
    if (!open()) return
    const rows = files?.rows ?? []
    // Each log's writer is named from the same rows, kept in the module and never stored.
    if (files !== undefined) shared.sessionRows = rows.map(r => ({ name: r.name, status: r.status, sessionId: r.sessionId }))
    // Each roster card finds its session by id (a title only when it has no
    // id, or when no session file carries a Desktop id).
    // The cards come from the mod's own roster-file read, never the roster
    // plugin state (issue 492).
    const cards = shared.loadedCards
    const now = await Promise.resolve($.clock.now()).catch(() => Number.NaN)
    const matched = matchRows(cards, rows, now)
    const own = await ownFolder($, at.config)
    const folder = own === undefined ? undefined : `${own}${sepOf(own)}records`
    const records = folder === undefined ? { members: [], complete: false } : await readMembers(folder, io, recordMemory)
    if (!open()) return
    // The members of this lead: its own, and one left behind that a card is about (GRIM-292).
    const scoped = scopedMembers(cards, records.members, shared.ownMembers, now)
    members = scoped
    membersUnread = !records.complete
    // The quiet-member watch (brigade-panel C13): the send and receive hooks match
    // against this poll's rows, and a member that vanished or ended with no report since
    // the lead's last message hands the lead one fixed note, not awaited.
    // A card is noted only once its submit lands with no drop, and only a
    // complete read counts a missing row as a session gone. A Codex or
    // Antigravity member, or a Claude Code one no session file names, has its dispatch record stand
    // in for one, with or without a roster card.
    if (files !== undefined) quietRows = matched
    if (files?.complete === true) {
      try {
        const served = recordRows(watch, cards, matched, scoped, records.complete, now)
        const q = quietCheck(watch, served.cards, served.rows, now)
        if (q !== undefined) {
          // Through the lead relay, the one path of every Brigade line into the chat (lead-relay.ts).
          leadPost($, q.text, isLanded => (isLanded ? quietLanded(watch, q) : quietReleased(watch, q)))
        }
        // The sitting note (GRIM-556): a member idle 20 minutes with no send from the lead since, once each idle spell.
        const f = sittingCheck(sitting, cardSeats(watch, served.cards, served.rows), now)
        if (f !== undefined) leadPost($, f.text, isLanded => (isLanded ? sittingLanded(sitting, f) : sittingReleased(sitting, f)), false)
      } catch {
        // No note this poll: the next one checks again.
      }
    }
  } finally {
    polling = false
  }
}

// The seated head-chef check reads this local summary for its skill list. It sends no request.
export const LOCAL_BREAKDOWN = { breakdown: 'summary' } as const

// Start the reads, once: a second /brigade while they run starts nothing.
// The timers are taken before the first await, so two arms that overlap
// cannot both pass the check. Each arm carries its generation, and a close
// moves the generation on, so neither its first reads nor a tick already
// queued run after the reads stopped.
export let generation = 0
export async function arm($: EngineInterface) {
  if (timers.length === 0) {
    const mine = ++generation
    const live = () => generation === mine
    timers = [
      $.clock.every(ROSTER_MS, () => void (live() && rosterTick($, live).then(() => (live() ? reportLead($) : undefined)))),
      $.clock.every(LIVE_MS, () => void (live() && pollLive($, live).then(() => (live() ? reportLead($) : undefined)))),
      $.clock.every(WATCH_MS, () => void (live() && missWatch($, live).catch(() => undefined))),
      $.clock.every(COPY_MS, () => void (live() && askCopy($, live))),
      $.clock.every(WAITS_MS, () => void (live() && pollWaits($, live))),
    ]
    if (live()) await loadRoster($)
    if (live()) await readDecisions($, live)
    if (live()) await pollLive($, live)
    // Not awaited: a slow gh or service must not hold up the /brigade reply, the skill's text or the tool's offer.
    if (live()) void askCopy($, live).catch(() => undefined)
    if (live()) void pollWaits($, live).catch(() => undefined)
    if (live()) void startFollowing($, live)
  }
}
export function disarm() {
  generation++
  for (const t of timers) t.cancel()
  timers = []
}

// The roster timer's tick. With no lead and no page left to read for, it stops
// every read: the timers and the report keeping.
async function rosterTick($: EngineInterface, live: () => boolean) {
  if (!seatHolds()) {
    disarm()
    leaveBrowser($)
    stopReporting($)
    return
  }
  const ids = await loadRoster($)
  if (live()) await sweepTodos($, ids)
  if (live()) await readDecisions($, live)
}
