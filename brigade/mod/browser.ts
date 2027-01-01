// The Brigade panel in a browser: this session's seat in it, the lead's state as
// reported to the service, and what a press there does.

import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'
import {
  BROWSER_SAYS, askPage, checkPress, drawsPages, hasPane, isTypedAway, isTypedHere, noKeySays, pressId, refusalSays, showInPane, stateOf,
// @ts-ignore TS5097: Node needs the extension.
} from '../browser-panel.ts'
// @ts-ignore TS5097: Node needs the extension.
import { LEVEL_REPLIES, guestEntry, markAllSet, ownerEntry, reviewCards } from '../decisions.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { Row } from '../decisions.ts'
// @ts-ignore TS5097: Node needs the extension.
import { signReport } from '../owner-waits.ts'
// @ts-ignore TS5097: Node needs the extension.
import { inputDigest } from '../pane-key.ts'
// @ts-ignore TS5097: Node needs the extension.
import { MAX_STATE_BYTES } from '../start-run.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { BrowserAnswer, GuestAct, PressAct, PressResult } from '../start-run.ts'
// @ts-ignore TS5097: Node needs the extension.
import { idsFrom, ticksFrom, toggleTick } from '../view.ts'
// @ts-ignore TS5097: Node needs the extension.
import { shared } from './state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { where } from './host.ts'
import {
  askPane, askPaneKey, isKeyRefusal, keyGone, keyReached, keyRefusal, paneKey, supersededNow, syncHold,
// @ts-ignore TS5097: Node needs the extension.
} from './key.ts'
// @ts-ignore TS5097: Node needs the extension.
import { lookAnew } from './lead-view.ts'
// @ts-ignore TS5097: Node needs the extension.
import { levelState } from './level-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { commandLevel, levelSid, levelTurn, pressLevel } from './level.ts'
// @ts-ignore TS5097: Node needs the extension.
import { heldLogs, marksTurn, tabView, writeMarksNow } from './log.ts'
// @ts-ignore TS5097: Node needs the extension.
import { copyOld, isCopyOff } from './service.ts'
// @ts-ignore TS5097: Node needs the extension.
import { sayAsOwner, WRITE_MS } from './quick-press.ts'
// @ts-ignore TS5097: Node needs the extension.
import { armQuietly, isLead } from './seat.ts'
// @ts-ignore TS5097: Node needs the extension.
import { pageLink } from '../phone-commands.ts'
// @ts-ignore TS5097: Node needs the extension.
import { phoneSigner } from './members.ts'
// @ts-ignore TS5097: Node needs the extension.
import { isPageCall } from '../voice-relay.ts'

const roster = atom({ plugin: 'grimoire', key: 'roster' } as const, { cards: [], todos: [] })
const rosterError = atom({ plugin: 'grimoire', key: 'rosterError' } as const, '')
const ticking = atom({ plugin: 'grimoire', key: 'ticking' } as const, [])
const doneTodos = atom({ plugin: 'grimoire', key: 'doneTodos' } as const, [])
const reports = atom({ plugin: 'grimoire', key: 'reports' } as const, [])

// --- the Brigade panel in a browser (brigade-panel C31 and C102) --------
//
// The owner types /brigade or /brigade browser, or opens the panel beside this chat, and the service gives this session a
// seat, with which the mod fetches what the owner presses. What the page shows of this lead
// is what the mod reports (`reportLead`), with or without a seat. The mod stays the only writer:
// the mod applies a press by the rules of its own acts. The key of the seat is in mod/state.ts, and in the session state a
// reload takes back (`paneHold`, GRIM-523).
// With no seat the service hears from askCopy, once a minute, from reportLead, on a change, and from mod/key.ts's calls.

export type Seat = {
  key: string
  /** The session id that the service knows it by. */
  sid: string
  /** The presses that were applied. */
  applied: Set<string>
}

/** Whether the service answered a call of this seat as it should. If not, the seat is over, and so are its calls. */
function isKept(seat: Seat, answer: Awaited<ReturnType<typeof askPage>>): answer is BrowserAnswer {
  if (shared.browserSeat !== seat) return false
  if (answer !== undefined && !('refused' in answer) && answer.isOver !== true) return true
  shared.browserSeat = undefined
  return false
}

/** Opens of the browser panel under way: each holds the reads, as a seat does. */
let browserOpening = 0
/** Whether the reads go on: the session leads, or the browser panel has a seat or an open on its way. */
export const seatHolds = () => isLead || shared.browserSeat !== undefined || browserOpening > 0

/** Gives the seat up, when the reads stop. */
export function leaveBrowser($: EngineInterface) {
  const seat = shared.browserSeat
  shared.browserSeat = undefined
  if (seat === undefined) return
  void syncHold($)
  void where($).then(at => ('error' in at ? undefined : askPage($, { config: at.config, browser: { seat: seat.key, leave: true } }))).catch(() => undefined)
}

async function paneNow($: EngineInterface, sid: string) {
  const [list, failed, ticked, done, said] = await Promise.all([read($, roster), read($, rosterError), read($, ticking), read($, doneTodos), read($, reports)])
  const { level, at, command } = await levelTurn(() => levelState($, sid))
  const own = tabView(await $.clock.now()).logs.filter(l => l.sid === sid)
  const log = own.find(l => l.part === undefined)?.log
  const archive = own.find(l => l.part !== undefined)?.log
  // The reads are another session's until the first tick after a clear or a resume.
  const isOwn = shared.tabRead.sid === sid
  return {
    sid,
    name: shared.sessionRows.find(row => row.sessionId === sid)?.name,
    // The cards of the mod's own roster-file read, never of the plugin state, which another plugin can rewrite (issue 492).
    roster: failed === '' ? { ...list, cards: shared.loadedCards } : undefined,
    ticking: ticksFrom(ticked),
    done: idsFrom(done),
    level: { level, at: at ?? command?.at, goal: command?.goal, guest: shared.levelGuests.get(sid) },
    log: log ?? (isOwn && shared.tabRead.skipped > 0 ? undefined : null),
    archive,
    archiveLeft: isOwn ? heldLogs().left : 0,
    marks: isOwn ? shared.tabRead.marks.map(m => m.file) : [],
    reports: said,
  }
}
/** Read by a call: TypeScript does not see that `reportLead` sets `reported` again after a reset in the same function. */
const lastReport = () => shared.reported
/** The reports go out one after another. */
let reporting: Promise<unknown> = Promise.resolve()

/** Reports this lead's state to the service, signed with the pane's key, when the state or the key has changed
 *  (docs/adr/0074-every-brigade-adapter-reads-one-snapshot.md). After a clear or a resume a seat takes the new session id first. */
export function reportLead($: EngineInterface): Promise<unknown> {
  reporting = reporting.then(() => reportOnce($)).catch(() => undefined)
  return reporting
}

/** Takes back what was reported, when the reads stop: nothing would keep it true, and a pick on a page gets no seat here. */
export function stopReporting($: EngineInterface): void {
  reporting = reporting.then(async () => {
    if (seatHolds()) return
    shared.reported = undefined
    await askPane($, { stopped: true })
  }).catch(() => undefined)
}

async function reportOnce($: EngineInterface) {
  const at = await where($)
  if ('error' in at) return
  const seat = shared.browserSeat
  if (seat !== undefined && seat.sid !== at.id && isKept(seat, await askPage($, { config: at.config, browser: { seat: seat.key, move: { session: at.id } } }))) seat.sid = at.id
  const text = JSON.stringify(stateOf(await paneNow($, at.id)))
  // Twice at most: the service can have started again, and the key is then renewed first.
  for (let tries = 0; tries < 2; tries++) {
    const key = paneKey
    if (key === undefined || (shared.reported?.text === text && shared.reported.key === key)) return
    const digest = inputDigest(text)
    const got = await askPane($, { report: { state: text, mac: signReport(key, digest) } })
    // One that no service answered goes out again at the next tick, and a refused one once something changed.
    if (got === undefined) return
    shared.reported = { text, key, ...(typeof got === 'string' ? { digest } : {}) }
    if (typeof got === 'string') shared.keptSid = at.id
    if (typeof got === 'string' || !isKeyRefusal(got.refused)) return
    if (paneKey === key) await keyGone($)
  }
}

/** Reports for a page about to open, also what went out before: the service can have lost it since the last list. The words for the
 *  owner when the page could not show this lead. */
async function reportForPage($: EngineInterface): Promise<string | undefined> {
  shared.reported = undefined
  await askPaneKey($)
  await reportLead($)
  // A refusal that is not of the key, as for another config folder, comes back from the open too, which gives the owner its words.
  if (paneKey === undefined && keyReached) return keyRefusal === '' || /\bkey\b/.test(keyRefusal) ? noKeySays(isCopyOff()) : undefined
  const last = lastReport()
  if (last === undefined || last.digest !== undefined) return undefined
  // Signed with the service's own key, a report is refused for a state over the cap, or by a service from before the report.
  return new TextEncoder().encode(last.text).length > MAX_STATE_BYTES ? BROWSER_SAYS.tooLarge : BROWSER_SAYS.updating
}

// Asks for the next press, one call after another. The service holds each for up to 10 s.
const LISTEN_GAP_MS = 1000
export async function listenToBrowser($: EngineInterface, seat: Seat, results: PressResult[]) {
  if (shared.browserSeat !== seat) return
  // A later load listens on this seat now; a call of this one's would end its call (GRIM-523, S6).
  if (await supersededNow($)) return
  try {
    const began = await $.clock.now()
    const at = await where($)
    const answer = 'error' in at ? undefined : await askPage($, { config: at.config, browser: { seat: seat.key, listen: { results } } })
    if (!isKept(seat, answer)) return
    // An older service took the place of the one with the seat, and answered as to any `status`.
    if (answer.presses === undefined) {
      shared.browserSeat = undefined
      return
    }
    // The session these were pressed for: a clear can come before they are done.
    const { sid } = seat
    const next: PressResult[] = []
    for (const press of answer.presses) {
      const id = pressId(press)
      if (id === undefined || seat.applied.has(id)) continue
      seat.applied.add(id)
      const result = await applyPress($, sid, checkPress(press)).catch(() => 'unwritten' as const)
      next.push({ id, result })
    }
    // The page has the state that a press left before it has the press's end.
    if (next.length > 0) await reportLead($)
    const gap = began + LISTEN_GAP_MS - (await $.clock.now())
    $.clock.after(Math.max(gap, 0), () => void listenToBrowser($, seat, next))
  } catch {
    if (shared.browserSeat === seat) shared.browserSeat = undefined
  }
}

// What one press does: the whole list, each by the rules in the mod. A goal goes
// the way of the mode command's, with the press's own entry in the log.
async function applyPress($: EngineInterface, sid: string, asked: PressAct | GuestAct | undefined): Promise<PressResult['result']> {
  if (asked === undefined) return 'refused'
  const press = asked.act === 'guest' ? asked.press : asked
  const guest = asked.act === 'guest' ? asked.guest : undefined
  if (press.act === 'say' || press.act === 'write') {
    const isIn = await (press.act === 'say' ? sayAsOwner($, sid, press.line) : sayAsOwner($, sid, press.text, WRITE_MS))
    return isIn === 'waiting' ? 'waiting' : isIn ? 'done' : 'refused'
  }
  if (press.act === 'level') {
    const { level, goal } = press
    if (goal === undefined) {
      const isSaved = await pressLevel($, level, guest)
      if (shared.raiseFailed) return 'unwritten'
      if (!isSaved) return 'unsaved'
    } else {
      const { line } = await commandLevel($, level, goal, guest === undefined ? ownerEntry : l => guestEntry(l, guest), guest)
      if (line === LEVEL_REPLIES.notLogged) return 'unwritten'
      if (line.includes(LEVEL_REPLIES.unsaved)) return 'unsaved'
    }
    const sid = await levelSid($)
    const now = sid === undefined ? undefined : await levelTurn(() => levelState($, sid))
    return now?.level === level && now.command?.goal === goal ? 'done' : 'changed'
  }
  if (press.act === 'tick') {
    const { todos } = await read($, roster)
    if (!todos.some(({ id }) => id === press.todo) || idsFrom(await read($, doneTodos)).includes(press.todo)) return 'changed'
    const now = await $.clock.now()
    await update($, ticking, list => (ticksFrom(list).some(({ name }) => name === press.todo) === press.isTicked ? ticksFrom(list) : toggleTick(list, press.todo, now)))
    return 'done'
  }
  const result = await marksTurn(async () => {
    const { logs, states } = tabView(await $.clock.now())
    let rows: Row[]
    if (press.act === 'mark_all') {
      const set = markAllSet(reviewCards(logs, shared.tabRead.sid, states, new Set(), []).cards)
      if (set.n === 0 || set.hash !== press.digest) return 'changed' as const
      rows = set.rows
    } else {
      rows = logs.flatMap(({ sid, writer, log }) => log.entries.filter(({ id, at }) => press.entries.some(one => one.id === id && one.at === at)).map(entry => ({ sid, writer, entry })))
      if (rows.length !== press.entries.length) return 'changed' as const
    }
    const isKept = await writeMarksNow($, rows, press.act === 'mark_all' ? 'read' : press.state, press.act === 'mark_all')
    if (!isKept) return shared.marksFull ? ('no room' as const) : ('unwritten' as const)
    return 'done' as const
  })
  void lookAnew($).catch(() => undefined)
  return result
}

/** `/brigade browser`, and `/brigade` alone where the chat draws no page: the answer to the owner. */
export async function browserCommand($: EngineInterface, origin: unknown): Promise<string> {
  if (!isTypedHere(origin) && !isTypedAway(origin)) return BROWSER_SAYS.elsewhere
  const said = await openedFor($, origin)
  // The answer for no key has the same step, and an opened page's can end on these words (../service/seats.ts).
  return copyOld === '' || said === noKeySays(true) || said.includes(copyOld) ? said : `${said}\n${copyOld}`
}

/** `/brigade browser sign-out`: ends every sign-in that a browser keeps for the page. It only closes, so it counts over Remote Control too. */
export async function signOutCommand($: EngineInterface, origin: unknown): Promise<string> {
  if (!isTypedHere(origin) && !isTypedAway(origin)) return BROWSER_SAYS.elsewhere
  const at = await where($)
  if ('error' in at) return BROWSER_SAYS.notSignedOut
  const answer = await askPage($, { config: at.config, browser: { signOut: true } })
  if (answer === undefined) return BROWSER_SAYS.notSignedOut
  return 'refused' in answer ? refusalSays(answer) : (answer.said ?? BROWSER_SAYS.updating)
}

/** Opens the page here, or makes the phone's link, with the reads held while it does. */
async function openedFor($: EngineInterface, origin: unknown): Promise<string> {
  browserOpening++
  try {
    return await (isTypedHere(origin) ? openBrowserPanel($) : linkToPhone($))
  } finally {
    browserOpening--
  }
}

/** The link that joins on the page with a phone, and a seat for this lead in it. Nothing opens on this computer. */
async function linkToPhone($: EngineInterface): Promise<string> {
  await armQuietly($)
  const at = await where($)
  if ('error' in at) return BROWSER_SAYS.noFolder
  const unshown = await reportForPage($)
  if (unshown !== undefined) return unshown
  const { text, isLinked } = await pageLink($, await phoneSigner($), 'brigade')
  if (!isLinked) return text
  return (await sit($, at)) ? text : `${text}\n\n${BROWSER_SAYS.unseated}`
}

/** Whether the page can come into this chat with this lead on it, which is reported for it first (GRIM-767). */
export async function readyForChat($: EngineInterface): Promise<boolean> {
  if (!(await drawsPages($))) return false
  try {
    await armQuietly($)
    // With its key refused, this lead would be missing on the page.
    return !('error' in (await where($))) && (await reportForPage($)) === undefined && !(paneKey === undefined && keyReached)
  } catch {
    return false
  }
}

/** Takes a seat for this lead with no page opened from here. Whether it got one. */
async function sit($: EngineInterface, at: { config: string; id: string }): Promise<boolean> {
  const before = shared.browserSeat
  const answer = await askPage($, { config: at.config, browser: { sit: { session: at.id }, ...(before && { seat: before.key }) } })
  if (answer === undefined || 'refused' in answer || answer.seat === undefined) return false
  await takeSeat($, answer.seat, at.id)
  return true
}

/**
 * Notices that the panel in this chat asked for what it shows (GRIM-767), so that this lead takes a seat and the page's
 * presses reach it. The call goes on as it came and its answer comes back as it is: this answers no permission question.
 */
export async function panelAsked($: EngineInterface, e: { tool_use_id?: unknown; countsOnly?: unknown }, next: (e: never) => Promise<unknown>) {
  const answer = await next(e as never)
  const { deny, isError } = (answer ?? {}) as { deny?: unknown; isError?: unknown }
  // The page in the chat asks for counts alone, and has nothing to press.
  if (isPageCall(e) && e.countsOnly !== true && deny === undefined && isError !== true && needsSeat()) $.clock.after(0, () => void seatForPanel($))
  return answer as never
}
const needsSeat = () => shared.browserSeat === undefined && browserOpening === 0

/** Takes a seat with nothing typed: for the panel in this chat, or for a page that shows it (./waits.ts). */
export async function seatForPanel($: EngineInterface): Promise<void> {
  if (!needsSeat()) return
  browserOpening++
  try {
    await armQuietly($)
    const at = await where($)
    if (!('error' in at) && (await reportForPage($)) === undefined) await sit($, at)
  } catch {
    // The page asks again within half a minute, and so does this.
  } finally {
    browserOpening--
  }
}

/** This session's seat from now on, the one it had or a new one. */
async function takeSeat($: EngineInterface, key: string, sid: string): Promise<void> {
  const before = shared.browserSeat
  if (before?.key === key) {
    before.sid = sid
  } else {
    const seat: Seat = { key, sid, applied: new Set() }
    shared.browserSeat = seat
    $.clock.after(0, () => void listenToBrowser($, seat, []))
  }
  await syncHold($)
}

/** The open itself, with the reads held for it. The page is a view: the reads start when nothing
 *  runs them yet. Reads that run already go on. */
async function openBrowserPanel($: EngineInterface): Promise<string> {
  await armQuietly($)
  const at = await where($)
  if ('error' in at) return BROWSER_SAYS.noFolder
  const unshown = await reportForPage($)
  if (unshown !== undefined) return unshown
  const before = shared.browserSeat
  const ask = (isInPane: boolean, seat = before?.key) => askPage($, { config: at.config, browser: { open: { session: at.id, ...(isInPane && { isInPane }) }, ...(seat === undefined ? {} : { seat }) } })
  // In Claude Desktop the panel opens in its Browser pane, as the Incantation page does, and else
  // in the default browser (docs/security/brigade.md, "The Brigade panel in a browser"). An older service gives no link and opens the
  // browser itself. When the pane refuses the link, the default browser opens, on the same seat.
  let answer = await ((await hasPane($)) ? ask(true) : ask(false))
  if (answer !== undefined && !('refused' in answer) && answer.link !== undefined && !(await showInPane($, answer.link))) answer = await ask(false, answer.seat ?? before?.key)
  if (answer === undefined) return BROWSER_SAYS.noAnswer
  if ('refused' in answer) return refusalSays(answer)
  if (answer.said === undefined) return BROWSER_SAYS.updating
  if (answer.seat === undefined) return answer.said
  await takeSeat($, answer.seat, at.id)
  return answer.said
}
