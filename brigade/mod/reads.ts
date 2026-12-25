// The mod's reads while its pane is open or its session leads: the timers, the
// live poll of sessions and members, and this session's own usage.

import { atom, read, update } from 'claude-code'
import type { EngineInterface, Timer } from 'claude-code'
// @ts-ignore TS5097: Node needs the extension.
import { EMPTY_USAGE, addSample, readSessions, snapshotFrom } from '../view.ts'
// @ts-ignore TS5097: Node needs the extension.
import { matchRows, sepOf } from '../roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { SessionRow } from '../roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import { readMembers, recordsFolder, scopedMembers } from '../dispatch.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { Member, RecordMemory } from '../dispatch.ts'
// @ts-ignore TS5097: Node needs the extension.
import { landed as quietLanded, newWatch, quietCheck, recordRows, released as quietReleased } from '../quiet.ts'
// @ts-ignore TS5097: Node needs the extension.
import { cardSeats, landed as sittingLanded, newSitting, released as sittingReleased, sittingCheck } from '../sitting.ts'
// @ts-ignore TS5097: Node needs the extension.
import { leadPost } from '../lead-relay.ts'
// @ts-ignore TS5097: Node needs the extension.
import { redraw, shared } from './state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { where } from './host.ts'
// @ts-ignore TS5097: Node needs the extension.
import { startFollowing } from './lead-view.ts'
// @ts-ignore TS5097: Node needs the extension.
import { GH_MS, watchPulls } from './pr-watch.ts'
// @ts-ignore TS5097: Node needs the extension.
import { readDecisions } from './log.ts'
// @ts-ignore TS5097: Node needs the extension.
import { loadRoster, sweepTodos } from './roster-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { shutFooter } from './footer.tsx'
// @ts-ignore TS5097: Node needs the extension.
import { leaveBrowser, reportLead, seatHolds } from './browser.ts'
// @ts-ignore TS5097: Node needs the extension.
import { askCopy } from './service.ts'
// @ts-ignore TS5097: Node needs the extension.
import { WAITS_MS, pollWaits } from './waits.ts'
// @ts-ignore TS5097: Node needs the extension.
import { readOpened } from './members.ts'
// @ts-ignore TS5097: Node needs the extension.
import { PANE } from '../register.tsx'

// Whether the reads run, which a reload of the plugin takes back (GRIM-678).
const reading = atom({ plugin: 'grimoire', key: 'reading' } as const, false)
const armed = atom({ plugin: 'grimoire', key: 'armed' } as const, false)
const usage = atom({ plugin: 'grimoire', key: 'usage' } as const, EMPTY_USAGE)
const samples = atom({ plugin: 'grimoire', key: 'samples' } as const, [])
const folded = atom({ plugin: 'grimoire', key: 'folded' } as const, [])

// The roster file is read this often.
const ROSTER_MS = 5000
// The live poll reads the engine's session files this often (#347).
const LIVE_MS = 10000
// Whether this chat's copy of the plugin is an old one is asked this often.
const COPY_MS = 60000
// The groups that start folded each time the pane opens.
const STARTS_FOLDED = ['finished', 'd-flagged', 'd-history']

// The mod's own timers. A reload starts the module over and the engine
// drops the old timers with it.
export let timers: Timer[] = []

let polling = false
// The members the Brigade service has records of, as the last poll read them, and
// what that read keeps by file, for the quiet-member watch and the stop tool: what the pane draws
// of a member is in the snapshot. Module memory only: no other plugin can change it.
export let members: readonly Member[] = []
export let membersUnread = false
const recordMemory: RecordMemory = new Map()
export let recordsAt: string | undefined
// The quiet-member watch's times and the last poll's matched rows (brigade-panel
// C13), in module memory only: a reload starts every window again.
export const watch = newWatch()
/** The sitting note's spells (GRIM-556), beside the quiet watch. */
const sitting = newSitting()
export let quietRows: ReadonlyMap<string, readonly SessionRow[]> = new Map()

async function pollLive($: EngineInterface, open: () => boolean) {
  // One poll at a time: the transcript reads can take a while, so a tick
  // that finds the last poll still running does nothing.
  if (polling) return
  polling = true
  try {
    // With no roster file to read there is no brigade to show, so nothing is
    // read either; the pane already shows why.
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
    // A test copy of the plugin has a service of its own (brigade-service C2), so its watch goes by that one's members.
    const root = $.plugin.root
    const isTest = await io.stat(`${root}${sepOf(root)}.git`).then(() => true, () => false)
    const testRoot = isTest ? ((await io.stat(root).catch(() => undefined))?.realPath ?? root) : undefined
    const folder = recordsFolder(at.config, { profile: await $.env.get('USERPROFILE').catch(() => undefined), home: await $.env.get('HOME').catch(() => undefined) }, testRoot)
    const records = folder === undefined ? { members: [], complete: false } : await readMembers(folder, io, recordMemory)
    if (!open()) return
    // The members of this lead: its own, and one left behind that a card is about (GRIM-292).
    const scoped = scopedMembers(cards, records.members, shared.ownMembers, now)
    members = scoped
    membersUnread = !records.complete
    recordsAt = folder
    const wanted = shared.openedMember?.id
    const reread = wanted === undefined ? undefined : await readOpened(wanted, $)
    // The owner may have closed it or opened another meanwhile.
    if (shared.openedMember?.id === wanted) shared.openedMember = reread
    await redraw($)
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

// This session's own usage, for the section at the bottom of the pane. The
// context breakdown is asked for on every surface, only as the local summary
// estimate, which sends no request. The terminal is not
// the image's surface, so its rows are dropped before anything is stored. Only
// the fields the section draws are stored. Each reading also
// samples the session limit for its projection, by view.ts's rules. A failed
// reading keeps the last one, and a reading that started before the pane
// closed is dropped, so it cannot land over a fresh one after a reopen.
// The seated head-chef check reads the same local summary for its skill list.
export const LOCAL_BREAKDOWN = { breakdown: 'summary' } as const
async function readUsage($: EngineInterface) {
  const mine = generation
  try {
    const surfaces = await $.session.surfaces()
    const image = surfaces.some(s => s !== 'terminal')
    // Every reading asks for the local summary, which sends no request. Where
    // the pane draws no image, the stored snapshot keeps no breakdown rows.
    const reading = await $.session.usage(LOCAL_BREAKDOWN)
    if (generation !== mine) return
    const snapshot = snapshotFrom(reading)
    if (!image) delete snapshot.categories
    await update($, usage, () => snapshot)
    const now = await $.clock.now()
    if (generation === mine) await update($, samples, list => addSample(list, snapshot, now))
  } catch {
    // No reading this time: the section keeps what it showed.
  }
}

// The measure hook's reads, one at a time. A measurement that comes while one
// runs asks for one more after it, so a burst folds into one trailing read,
// an older reading never lands after a newer one, and a reading that hung
// holds at most one waiting behind it. A close ends the run.
let measuring = -1
let again = false
export async function measureUsage($: EngineInterface) {
  const mine = generation
  if (measuring === mine) {
    again = true
    return
  }
  measuring = mine
  try {
    do {
      again = false
      await readUsage($)
    } while (again && generation === mine)
  } finally {
    if (measuring === mine) measuring = -1
  }
}

// Start the reads, once: a second /brigade while they run starts nothing.
// The timers are taken before the first await, so two arms that overlap
// cannot both pass the check. Each arm carries its generation, and a close
// moves the generation on, so neither its first reads nor a tick already
// queued run after the pane closed.
export let generation = 0
export async function arm($: EngineInterface) {
  if (timers.length === 0) {
    const mine = ++generation
    const live = () => generation === mine
    timers = [
      $.clock.every(ROSTER_MS, () => void (live() && rosterTick($, live).then(() => reportLead($)))),
      $.clock.every(LIVE_MS, () => void (live() && pollLive($, live).then(() => reportLead($)))),
      $.clock.every(GH_MS, () => void (live() && watchPulls($, live, true))),
      $.clock.every(COPY_MS, () => void (live() && askCopy($, live))),
      $.clock.every(WAITS_MS, () => void (live() && pollWaits($, live))),
    ]
    await update($, armed, () => true)
    await update($, reading, () => true)
    await update($, folded, () => STARTS_FOLDED)
    if (live()) await readUsage($)
    if (live()) await loadRoster($)
    if (live()) await readDecisions($, live)
    if (live()) await pollLive($, live)
    // Not awaited: a slow gh or service must not hold up the /brigade reply, the skill's text or the tool's offer.
    if (live()) void askCopy($, live).catch(() => undefined)
    if (live()) void pollWaits($, live).catch(() => undefined)
    if (live()) void startFollowing($, live)
    return
  }
  await update($, armed, () => true)
  await update($, folded, () => STARTS_FOLDED)
}
export function disarm() {
  generation++
  for (const t of timers) t.cancel()
  timers = []
  // A closed or dropped pane closes the footer's popover for good.
  shutFooter()
}

// The roster timer's tick. The engine drops a pane whose drawing threw
// without telling its close hook, so each tick first checks that the pane is
// still listed, and stops every read when it is not: the timers, the measure
// hook's reads and the report keeping all end with it.
async function rosterTick($: EngineInterface, live: () => boolean) {
  try {
    const panes = await $.ui.panes()
    const listed = panes.some(p => p.id === PANE)
    // A close or a fresh arm while the answer was on its way: act on nothing.
    if (!live()) return
    if (!listed && seatHolds()) {
      // The pane is gone, and the lead or the browser panel still reads (GRIM-346): the footer goes with the pane.
      if (await read($, armed)) await update($, armed, () => false)
    } else if (!listed) {
      disarm()
      leaveBrowser($)
      await update($, armed, () => false)
      await update($, reading, () => false)
      return
    }
  } catch {
    // No answer this time: the next tick asks again.
    return
  }
  const ids = await loadRoster($)
  if (live()) await sweepTodos($, ids)
  if (live()) await readDecisions($, live)
}
