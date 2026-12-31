// The autonomy level: its store, a press on the page, the owner's mode command, the
// resets, and the poll that looks after them. read_autonomy is in level-tool.ts.

import { atom, read, update } from 'claude-code'
import type { EngineInterface, Timer } from 'claude-code'
import {
  LEVEL_NAMES, LEVEL_REPLIES, anyStoredAbove1, clockTime, commandEntry, commandHolds, endsAtManual, keptLevel, levelInForce,
  guestEntry, levelOriginAllowed, ownLevelRecord, ownerEntry, paneEntry, parseLevelCommand, setByFrom, standsInLog, storedLevel,
// @ts-ignore TS5097: Node needs the extension.
} from '../decisions.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { DecisionEntry, EntryInput, KeptLevel, Level, SetBy } from '../decisions.ts'
// @ts-ignore TS5097: Node needs the extension.
import { SESSION_ID } from '../roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import { redraw, shared } from './state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { where } from './host.ts'
// @ts-ignore TS5097: Node needs the extension.
import { appendToLog } from './log-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { levelLog, logTurn } from './log.ts'
// @ts-ignore TS5097: Node needs the extension.
import { takeCleared } from '../voice-relay.ts'

/** A session's level as plugin state and the plugin's store hold it, with the log entry that set it. */
export type StoredLevel = { session: string; level: Level; by: 'guest' | 'command' | 'press'; guest?: string; at?: number; goal?: string; entry?: SetBy; isDismissed?: true }

const autonomy = atom({ plugin: 'grimoire', key: 'autonomy' } as const, [])

// The level wake (issue 513, S14): one lead turn of fixed words, with no level,
// goal or argument in them, after a mode command lands as a lowering or a 2.
// The hook of `/brigade` sends it, with its own stamp and the bare wake's gap
// (`WAKE_GAP_MS`), so a bare /brigade and a mode command never
// stop each other: at most one of each a minute, two in all. It is the
// plugin's, not the owner's word; the level and goal are read only through
// read_autonomy.
export const LEVEL_WAKE = 'The autonomy level was changed with a /brigade mode command. Call read_autonomy for the level in force and any goal.'
export const LEVEL_NOT_WOKEN = 'The lead was not woken: send it a message.'

// --- the autonomy level (spec 402, S5.1, S5.3 and S5.4) ---------------------------
//
// The level a lead reads with read_autonomy, 1 Manual, 2 Auto or 3 Turbo,
// which a press on the page, or
// the owner's level command, sets. The level is kept in plugin state, keyed by
// this session's checked id, and a stored value of any other shape reads as 1.
// A 3's press time and a command's goal live in `shared`, and are written
// beside the level so a module reload puts them back (brigade-panel C4): a record
// that fails its check resets to 1 with a Pane entry. A copy in the plugin's store
// puts them back when the same chat is opened again. Every
// change to the level takes turns behind one lock, so no read finds one half
// set; the log's and the store's reads and writes go through queues of their own
// outside the lock, so one that never returns holds no lowering.

// A reset's Pane entry waiting to be logged: why the level was reset, and whether
// its write is under way. One stands for
// every reset made while it waits. A compaction resets nothing, so only a
// reload or a reopened chat waits; logs written before issue 504 may hold a compaction's entry.
export type PaneWait = { why: ResetWhy; writing: boolean }
export type ResetWhy = 'reload'
export async function offered($: EngineInterface) {
  return shared.toolsOfferedFor !== undefined && (await levelSid($).catch(() => undefined)) === shared.toolsOfferedFor
}
// The level's own poll, apart from the mod's timers: it is never the mod's
// reads, and runs only while something about the level needs looking at.
const LEVEL_MS = 5000
let levelTimer: Timer | undefined
let levelStarting = false
// Moves on at every press and every change to the levels, so a raise whose
// entry was written applies only when nothing came in between.
let levelTurns = 0

let levelLock: Promise<unknown> = Promise.resolve()
export function levelTurn<T>(work: () => Promise<T>): Promise<T> {
  const run = levelLock.then(work, work)
  levelLock = run.catch(() => undefined)
  return run
}

// The last level set for a session, as plugin state holds it.
async function storedLevelOf($: EngineInterface, sid: string): Promise<Level> {
  return storedLevel(await read($, autonomy), sid)
}

// Every read of the level's session id goes through here, so a read under an
// id the level code has not seen last ends every command 3 (spec v5 S4.3).
export async function levelSid($: EngineInterface): Promise<string | undefined> {
  const id = await $.session.id()
  if (!SESSION_ID.test(id)) return undefined
  if (shared.lastLevelSid !== undefined && shared.lastLevelSid !== id) {
    shared.commanded.clear()
    shared.levelGuests.clear()
  }
  shared.lastLevelSid = id
  return id
}

// The command 3 in force for a session, with its time and goal, or none. Inside the lock.
export async function commandNow($: EngineInterface, sid: string): Promise<{ at: number; goal: string } | undefined> {
  const c = shared.commanded.get(sid)
  const level = await levelNow($, sid)
  return commandHolds({ commanded: c, pressAt: shared.pressedAt.get(sid), level, raising: shared.raising.has(sid) }) ? c : undefined
}

// The level in force for a session, as read_autonomy answers it: the last
// level set, and 1 while a reset's Pane entry waits to be logged or a reset
// waits to land.
const inForceOf = (sid: string, set: Level): Level =>
  levelInForce({ pressed: set, pressAt: shared.pressedAt.get(sid), waiting: shared.paneWaits.has(sid) || shared.resetWaits !== undefined })
export async function levelNow($: EngineInterface, sid: string): Promise<Level> {
  return inForceOf(sid, await storedLevelOf($, sid))
}

// --- the level a reopened chat gets back (brigade-panel C4) ---
//
// The plugin's store holds a session's record under its own key while its level
// is above 1. It counts only while the entry that set it is the last one for the level in that session's decision log.
const keptKey = (sid: string) => `level:${sid}`
let isKeeping = false
export function keepLevel($: EngineInterface, sid: string, record: StoredLevel | null) {
  shared.toKeep.set(sid, record)
  void writeKept($)
}
function forgetCleared($: EngineInterface) {
  for (const sid of takeCleared()) keepLevel($, sid, null)
}
// Writes what waits, one at a time; what came in during a write goes next. One that fails waits for the level poll.
async function writeKept($: EngineInterface) {
  if (isKeeping) return
  isKeeping = true
  let isNewer = true
  while (isNewer) {
    isNewer = false
    for (const [sid, record] of [...shared.toKeep]) {
      try {
        await (record === null ? $.store.delete(keptKey(sid)) : $.store.set(keptKey(sid), record))
      } catch {
        continue
      }
      if (shared.toKeep.get(sid) === record) shared.toKeep.delete(sid)
      else isNewer = true
    }
  }
  isKeeping = false
  if (shared.toKeep.size > 0) await ensureLevelPoll($)
}

// The record of a level, from what `shared` holds for the session. Inside the lock.
function recordOf(sid: string, level: Level, entry: SetBy | undefined): StoredLevel {
  const guest = shared.levelGuests.get(sid)
  const command = shared.commanded.get(sid)
  const at = command?.at ?? (level === 3 ? shared.pressedAt.get(sid) : undefined)
  const isDismissed = level === 3 && shared.bandDismissed?.sid === sid && shared.bandDismissed.at === at
  return {
    session: sid, level, by: guest !== undefined ? 'guest' : command !== undefined ? 'command' : 'press',
    ...(guest !== undefined ? { guest } : {}), ...(at !== undefined ? { at } : {}), ...(command !== undefined ? { goal: command.goal } : {}), ...(entry !== undefined ? { entry } : {}), ...(isDismissed ? { isDismissed } : {}),
  }
}
const setBy = ({ id, at }: DecisionEntry): SetBy => ({ id, at })

// A checked record back into `shared`. A restored 3 owes the level-3 note's ended form once it ends. Inside the lock.
function putBack(sid: string, k: KeptLevel) {
  if (k.pressAt !== undefined) shared.pressedAt.set(sid, k.pressAt)
  if (k.command !== undefined) shared.commanded.set(sid, k.command)
  if (k.guest !== undefined) shared.levelGuests.set(sid, k.guest)
  if (k.level === 3) shared.levelNoted = true
  if (k.isDismissed && k.pressAt !== undefined) shared.bandDismissed = { sid, at: k.pressAt }
}

// Hides the band's line for the Turbo of this press time, or shows it again with none, and keeps that in the Turbo's
// own record, so it lasts as long as that Turbo. Inside the lock, with Turbo in force.
export async function setDismissed($: EngineInterface, sid: string, at: number | undefined) {
  shared.bandDismissed = at === undefined ? undefined : { sid, at }
  const entry = setByFrom(ownLevelRecord(await read($, autonomy), sid)?.entry)
  const record = recordOf(sid, 3, entry)
  await update($, autonomy, () => [record])
  if (entry !== undefined) keepLevel($, sid, record)
}

// A lowering to Auto lands before its entry is written, so its record takes the entry after, unless the level moved on.
async function nameEntry($: EngineInterface, sid: string, turn: number, entry: SetBy) {
  await levelTurn(async () => {
    if (levelTurns !== turn) return
    const record = recordOf(sid, 2, entry)
    await update($, autonomy, () => [record])
    keepLevel($, sid, record)
  })
}

// Gives a chat that was opened again its level back. Plugin state's own record wins, Manual included, and so does
// anything that sets a level meanwhile. With a log that cannot be read nothing is written or deleted, so the
// next start can still put it back. A record that fails its check goes, with a Pane entry unless the log ends at Manual.
// The two start events take turns, so what one could not do is left to the other, and one that runs out of `RESTORE_MS` ends it for
// both. Where the chat's own start leaves it open what the level was, plugin state says Manual, so a later answer or a reload raises
// nothing until the next opening.
const RESTORE_MS = 5000
type Restore = { isOver: boolean; isUnsure: boolean; last: Promise<void>; late: Promise<void>; timer?: Timer }
const restoring = new Map<string, Restore>()
export async function restoreKept($: EngineInterface, isChat = false) {
  const sid = await levelSid($)
  if (sid === undefined) return
  const wait = restoring.get(sid) ?? startRestore($, sid)
  if (!wait.isOver) {
    const mine = wait.last.then(() => takeKept($, sid, wait)).catch(() => undefined)
    wait.last = mine
    await Promise.race([mine, wait.late])
    if (!wait.isOver && wait.last === mine) {
      wait.timer?.cancel()
      restoring.delete(sid)
    }
  }
  if (!isChat || !wait.isUnsure) return
  await levelTurn(async () => {
    if (shared.raising.has(sid) || ownLevelRecord(await read($, autonomy), sid) !== undefined || (await $.session.id()) !== sid) return
    await update($, autonomy, () => [recordOf(sid, 1, undefined)])
  }).catch(() => undefined)
}
function startRestore($: EngineInterface, sid: string): Restore {
  const wait: Restore = { isOver: false, isUnsure: false, last: Promise.resolve(), late: Promise.resolve() }
  wait.late = new Promise(res => {
    wait.timer = $.clock.after(RESTORE_MS, () => {
      wait.isOver = true
      // A run that still waits then ends unheard, and the next opening starts anew.
      void wait.last.then(() => restoring.delete(sid))
      res()
    })
  })
  restoring.set(sid, wait)
  return wait
}
async function takeKept($: EngineInterface, sid: string, wait: Restore) {
  wait.isUnsure = true
  // Its level ended, and the store is still to drop it.
  const waiting = shared.toKeep.get(sid)
  if (waiting === null) return
  const before = await levelTurn(async () => (shared.raising.has(sid) || ownLevelRecord(await read($, autonomy), sid) !== undefined ? undefined : levelTurns))
  if (before === undefined) return void (wait.isUnsure = false)
  const found: unknown = waiting ?? (await $.store.get(keptKey(sid)))
  if (found === undefined) return void (wait.isUnsure = false)
  const log = await logTurn(() => levelLog($))
  if (log === undefined) return
  const k = keptLevel([found], sid)
  const entry = setByFrom(ownLevelRecord([found], sid)?.entry)
  const stands = k !== undefined && k.level > 1 && standsInLog(log, k.level, entry)
  await levelTurn(async () => {
    if (wait.isOver || levelTurns !== before || (await $.session.id()) !== sid) return
    wait.isUnsure = false
    levelTurns++
    if (stands) {
      putBack(sid, k)
      const record = recordOf(sid, k.level, entry)
      await update($, autonomy, () => [record])
    } else {
      keepLevel($, sid, null)
      if (!endsAtManual(log)) shared.paneWaits.set(sid, { why: 'reload', writing: false })
    }
  })
  void flushPane($, sid).catch(() => undefined)
  await ensureLevelPoll($)
  await redraw($)
}

// The same chat can be open in two processes. Once the log's last entry for the level is no longer the one this
// level came from, it changed elsewhere, and here it goes to Manual. The store's record is the other process's.
async function followLog($: EngineInterface, sid: string) {
  const seen = await levelTurn(async () => {
    const own = ownLevelRecord(await read($, autonomy), sid)
    const level = storedLevel([own], sid)
    const entry = setByFrom(own?.entry)
    return level > 1 && entry !== undefined && !shared.raising.has(sid) ? { turn: levelTurns, level, entry } : undefined
  })
  if (seen === undefined) return
  const log = await logTurn(() => levelLog($))
  if (log === undefined || standsInLog(log, seen.level, seen.entry)) return
  await levelTurn(async () => {
    if (levelTurns === seen.turn && (await $.session.id()) === sid) await setLevel($, sid, 1, { isElsewhere: true })
  })
  await redraw($)
}

// Stores the level, keeping only this session's; any level but 3 clears the
// press time, and any level ends a command, which `set` gives again for a
// landing one, with a 3's new press time. The whole record is written, with
// what `shared` now holds for the session, so a reload can put it back
// (brigade-panel C4). The store gets it once its entry is known, and until then
// holds none. Inside the lock.
type Setting = { pressAt?: number; command?: { at: number; goal: string }; guest?: string; entry?: SetBy; isElsewhere?: boolean }
async function setLevel($: EngineInterface, sid: string, l: Level, set: Setting = {}) {
  levelTurns++
  shared.commanded.delete(sid)
  shared.levelGuests.delete(sid)
  // A new Turbo shows its band line, even at a dismissed one's time.
  shared.bandDismissed = undefined
  if (set.guest !== undefined) shared.levelGuests.set(sid, set.guest)
  if (l !== 3) {
    shared.pressedAt.delete(sid)
  } else if (set.pressAt !== undefined) {
    shared.pressedAt.set(sid, set.pressAt)
  }
  if (set.command !== undefined) shared.commanded.set(sid, set.command)
  const record = recordOf(sid, l, set.entry)
  if (set.isElsewhere !== true) keepLevel($, sid, l > 1 && set.entry !== undefined ? record : null)
  await update($, autonomy, () => [record])
}

// One of the mod's own entries, in this session's own log through the log's
// queue, stamped with the level given: the entry written, or none.
function appendFixed($: EngineInterface, sid: string, raw: EntryInput, level: Level): Promise<DecisionEntry | undefined> {
  return logTurn(async () => {
    try {
      const at = await where($)
      if ('error' in at || at.id !== sid) return undefined
      const r = await appendToLog($, at, raw, { level, fixed: true })
      if (!('entry' in r)) return undefined
      return r.entry
    } catch {
      return undefined
    }
  })
}

// Logs a reset's Pane entry that waits for this session. One whose write
// failed is tried again at the next poll, never while a write is under way. The write is marked under way
// before its first await, so a poll that comes before it ends starts no second one.
async function flushPane($: EngineInterface, sid: string) {
  const w = shared.paneWaits.get(sid)
  if (w === undefined || w.writing) return
  w.writing = true
  const r = await appendFixed($, sid, paneEntry(w.why), 1)
  w.writing = false
  if (r !== undefined && shared.paneWaits.get(sid) === w) shared.paneWaits.delete(sid)
}

// At each tick of the level poll: a reset still waiting lands first, a
// dismissal drawn under another session id goes, a pending Pane entry is logged,
// what the store is still to hold is tried again, and a level changed in another process is followed.
async function levelTick($: EngineInterface) {
  try {
    await landWaitingReset($)
    const sid = await levelSid($)
    if (sid === undefined) return
    if (shared.bandDismissed !== undefined && shared.bandDismissed.sid !== sid) {
      shared.bandDismissed = undefined
      await redraw($)
    }
    forgetCleared($)
    void writeKept($)
    await flushPane($, sid)
    await followLog($, sid)
  } catch {
    // The next tick looks again.
  }
}

// Whether the level poll has anything to look at: a reset or a write to the store waiting, or for
// this session a level above 1 (so a change of session id is noticed) or a
// Pane entry waiting.
async function levelPollNeeded($: EngineInterface): Promise<boolean> {
  if (shared.resetWaits !== undefined || shared.toKeep.size > 0) return true
  const sid = await levelSid($)
  return sid !== undefined && (shared.paneWaits.has(sid) || (await storedLevelOf($, sid)) > 1)
}

// Starts the level poll when it has something to look at and is not running.
// Called after a press or a reset, at a session start, and by the tools, the
// band. Never throws.
export async function ensureLevelPoll($: EngineInterface) {
  if (levelTimer !== undefined || levelStarting) return
  levelStarting = true
  try {
    if (!(await levelPollNeeded($)) || levelTimer !== undefined) return
    levelTimer = $.clock.every(LEVEL_MS, () => void levelPollTick($))
  } catch {
    // The next press, reset, tool call or draw tries again.
  } finally {
    levelStarting = false
  }
}

// One tick, then the poll stops once nothing is left to look at.
async function levelPollTick($: EngineInterface) {
  await levelTick($)
  try {
    if (await levelPollNeeded($)) return
  } catch {
    return
  }
  stopLevelPoll()
}
export function stopLevelPoll() {
  levelTimer?.cancel()
  levelTimer = undefined
}

// A press on the page. A press on the level that is both in force and last pressed does nothing; a press
// above the level in force is a raise; a press at or below the level in force, or below the
// last-pressed one (while the level in force is below it), is a lowering, which happens at once and is logged after; a
// raise logs what waits first, happens only once its Owner entry is written,
// and only when no press or change came in between. A press on the level a raise still being logged
// goes to, with nothing in between, does nothing. The owner's press on a level a guest set is logged and makes it the
// owner's. A 3 keeps its press time. Answers false when a lowering landed that the next opening may not find.
export async function pressLevel($: EngineInterface, l: Level, guest?: string): Promise<boolean> {
  const ofGuest = guest === undefined ? {} : { guest }
  const entry = guest === undefined ? ownerEntry(l) : guestEntry(l, guest)
  // A reset still waiting lands before the press, so it never undoes one.
  await landWaitingReset($)
  if (shared.resetWaits !== undefined) return true
  const sid = await levelSid($)
  if (sid === undefined) return true
  const now = await $.clock.now()
  const step = await levelTurn(async () => {
    const live = shared.raising.get(sid)
    if (live !== undefined && live.turn === levelTurns && live.to === l) return { kind: 'none' as const }
    const pressed = await storedLevelOf($, sid)
    const inForce = inForceOf(sid, pressed)
    // The owner's press of a level that a guest set makes it the owner's.
    const isTakenOver = guest === undefined && shared.levelGuests.has(sid)
    if (l === inForce && l === pressed && !shared.raising.has(sid) && !isTakenOver) {
      // A press of the 3 in force brings back the band's level-3 line it dismissed.
      if (l === 3 && shared.bandDismissed?.sid === sid) await setDismissed($, sid, undefined)
      if (l === 1) return endKept($, sid)
      return { kind: 'none' as const }
    }
    const turn = ++levelTurns
    if (l <= inForce || l < pressed) {
      await setLevel($, sid, l, ofGuest)
      return { kind: 'lower' as const, turn: levelTurns }
    }
    shared.raising.set(sid, { turn, to: l })
    return { kind: 'raise' as const, turn, from: inForce }
  })
  shared.raiseFailed = false
  const isSaved = step.kind === 'lower' ? await logLowering($, sid, entry, l, step.turn) : step.kind !== 'still' || (await keepManual($, sid, entry, step.turn))
  if (step.kind === 'raise') {
    // What waits to be logged goes first, so the log never ends on a reset made
    // before this raise. One that could not be written fails the raise; one
    // whose write is still under way lands ahead of it in the log's queue.
    await flushPane($, sid)
    const stuck = shared.paneWaits.get(sid)?.writing === false
    const written = stuck ? undefined : await appendFixed($, sid, entry, step.from)
    await levelTurn(async () => {
      if (shared.raising.get(sid)?.turn === step.turn) shared.raising.delete(sid)
      if (written === undefined) shared.raiseFailed = true
      else if (levelTurns === step.turn) {
        const pressed = l === 3 && clockTime(now)
        await setLevel($, sid, l, { ...(pressed ? { pressAt: now } : {}), ...ofGuest, entry: setBy(written) })
      }
    })
  }
  await ensureLevelPoll($)
  await redraw($)
  return isSaved
}

// Manual set while it is Manual already: a level the store still holds goes, and one on its way back never lands. Inside the lock.
function endKept($: EngineInterface, sid: string) {
  levelTurns++
  keepLevel($, sid, null)
  return { kind: 'still' as const, turn: levelTurns }
}
// That Manual is logged only where the log's last word is another level, so every opening and every other process finds it. Answers as logLowering.
async function keepManual($: EngineInterface, sid: string, entry: EntryInput, turn: number): Promise<boolean> {
  const log = await logTurn(() => levelLog($))
  // A level set since then is the last word, and logs itself.
  if (levelTurns !== turn || (log !== undefined && endsAtManual(log))) return true
  return logLowering($, sid, entry, 1, turn)
}

// Logs a lowering that landed. Answers whether the next opening is sure to find it: by its entry, or by the store's record gone.
async function logLowering($: EngineInterface, sid: string, entry: EntryInput, l: Level, turn: number): Promise<boolean> {
  const logged = await appendFixed($, sid, entry, l)
  if (logged === undefined) return !shared.toKeep.has(sid)
  if (l === 2) await nameEntry($, sid, turn, setBy(logged))
  return true
}

// The owner's mode command (issue 464, spec v5 S4.2), past the origin gate:
// the page's path with the command's own Owner entry. A
// 1 or a 2 below the level in force, or below the last press, is a lowering,
// at once and logged after; one already in force does nothing, unless the 2
// carries a goal, which then sets it again. A 3, and a 2 above the level in
// force, are logged first and land only when nothing came in between; a 3
// always takes this path, over a 3 too, with a new time and goal. Answers the
// reply's line.
// The level command's answer and whether it landed: the level in force
// changed, by a lowering or by a raise that was logged and set (issue 513, S14).
type LevelAnswer = { line: string; landed: boolean }
// The fixed words before a goal in a reply. A tail the handler adds goes before
// them, so nothing follows an Auto's goal.
const REPLY_GOAL = ' The goal, as it landed, is everything after this colon: '
export const beforeGoal = (text: string, tail: string) => {
  const i = text.indexOf(REPLY_GOAL)
  return i < 0 ? `${text}${tail}` : `${text.slice(0, i)}${tail}${text.slice(i)}`
}
export async function commandLevel($: EngineInterface, l: Level, goal: string | undefined, entryOf = commandEntry, guest?: string): Promise<LevelAnswer> {
  const ofGuest = guest === undefined ? {} : { guest }
  await landWaitingReset($)
  if (shared.resetWaits !== undefined) return { line: LEVEL_REPLIES.failed, landed: false }
  const sid = await levelSid($)
  if (sid === undefined) return { line: LEVEL_REPLIES.failed, landed: false }
  const now = await $.clock.now()
  // An Auto's goal names its time in read_autonomy's answer, so a time the answer cannot name sets nothing.
  if (l === 2 && goal !== undefined && !clockTime(now)) return { line: LEVEL_REPLIES.failed, landed: false }
  const voided = shared.commandsVoided
  const step = await levelTurn(async () => {
    const pressed = await storedLevelOf($, sid)
    const inForce = inForceOf(sid, pressed)
    // The owner's command at a level that a guest set makes it the owner's, as a press does, and ends the guest's goal.
    const isTakenOver = guest === undefined && shared.levelGuests.has(sid)
    if (l !== 3 && goal === undefined && l === inForce && l === pressed && !shared.raising.has(sid) && !isTakenOver) {
      if (l === 1) return endKept($, sid)
      return { kind: 'none' as const }
    }
    const turn = ++levelTurns
    if (l !== 3 && (l <= inForce || l < pressed)) {
      // An Auto's goal lands with its lowering, in the same turn as the level.
      await setLevel($, sid, l, { ...(l === 2 && goal !== undefined ? { command: { at: now, goal } } : {}), ...ofGuest })
      return { kind: 'lower' as const, turn: levelTurns }
    }
    shared.raising.set(sid, { turn, to: l })
    return { kind: 'raise' as const, turn, from: inForce }
  })
  // A 3's goal comes last, after a fixed fence, as in read_autonomy's answer.
  // A raise to 3 never wakes the lead, so its reply says so before the sentence
  // that ends with the goal: nothing follows the goal (issue 513, S14).
  const ENDS = `It lasts through compactions, reloads of the plugin and reopening this chat; a press on the page, another mode command or a clear ends it.`
  const set =
    l === 3
      ? `Autonomy set to ${LEVEL_NAMES[3]}. ${ENDS} ${LEVEL_NOT_WOKEN} The goal, as it landed, is everything after this colon: ${goal ?? ''}`
      : l === 2 && goal !== undefined
        ? `Autonomy set to ${LEVEL_NAMES[2]}. ${ENDS}${REPLY_GOAL}${goal}`
        : `Autonomy set to ${LEVEL_NAMES[l]}.`
  if (step.kind === 'none') return { line: `Autonomy is already ${LEVEL_NAMES[l]}.`, landed: false }
  if (step.kind === 'still') {
    const isSure = await keepManual($, sid, entryOf(l), step.turn)
    await ensureLevelPoll($)
    return { line: `Autonomy is already ${LEVEL_NAMES[l]}.${isSure ? '' : LEVEL_REPLIES.unsaved}`, landed: false }
  }
  if (step.kind === 'lower') {
    const isSure = await logLowering($, sid, entryOf(l), l, step.turn)
    await ensureLevelPoll($)
    await redraw($)
    return { line: isSure ? set : beforeGoal(set, LEVEL_REPLIES.unsaved), landed: true }
  }
  // What waits to be logged goes first, as for a raise from the page.
  await flushPane($, sid)
  const stuck = shared.paneWaits.get(sid)?.writing === false
  const entry = stuck ? undefined : await appendFixed($, sid, entryOf(l), step.from)
  let landed = false
  await levelTurn(async () => {
    if (shared.raising.get(sid)?.turn === step.turn) shared.raising.delete(sid)
    if (entry === undefined || levelTurns !== step.turn || shared.commandsVoided !== voided || (l === 3 && !clockTime(now))) return
    if (l === 3 && goal !== undefined) {
      await setLevel($, sid, l, { pressAt: now, command: { at: now, goal }, ...ofGuest, entry: setBy(entry) })
    } else {
      await setLevel($, sid, l, { ...(l === 2 && goal !== undefined ? { command: { at: now, goal } } : {}), ...ofGuest, entry: setBy(entry) })
    }
    landed = true
  })
  await ensureLevelPoll($)
  await redraw($)
  return { line: entry === undefined ? LEVEL_REPLIES.notLogged : landed ? set : LEVEL_REPLIES.overtaken, landed }
}

// The mode command's answer: the origin gate first, before anything of the
// args beyond the command word is read; then the grammar; then the level. It
// never calls the hooks beneath, so its args reach none, and a throw answers
// one fixed line holding no args and no error text.
// Its answer also says whether the lead should be woken (S14): the command
// landed as a lowering or a 2, and read_autonomy is offered.
type LevelReply = { text: string; wake: boolean }
export async function levelCommand($: EngineInterface, origin: unknown, args: string): Promise<LevelReply> {
  try {
    if (!levelOriginAllowed(origin)) return { text: LEVEL_REPLIES.notTyped, wake: false }
    const parsed = parseLevelCommand(args)
    if (parsed === undefined) return { text: LEVEL_REPLIES.usage, wake: false }
    if ('refused' in parsed) return { text: parsed.refused, wake: false }
    const { line, landed } = await commandLevel($, parsed.level, parsed.goal)
    const ready = line.startsWith('Autonomy') && (await offered($))
    const tail = line.startsWith('Autonomy') && !ready ? LEVEL_REPLIES.notOffered : ''
    return { text: parsed.level === 2 ? beforeGoal(line, tail) : `${line}${tail}`, wake: landed && ready && parsed.level !== 3 }
  } catch {
    return { text: LEVEL_REPLIES.failed, wake: false }
  }
}

// A swap of the conversation voids a raise still being logged.
export async function voidRaises() {
  await levelTurn(async () => {
    shared.raising.clear()
    shared.commandsVoided++
    levelTurns++
  })
}

// A clear resets the level to 1, a press's or a command's, the same
// id included (issue 504, S1): the level, its press time, any command 3, the
// stored level and the store's record go, and a raise still being logged never applies. No entry is
// written; the page shows the reset. `sid` is the id after the clear: plugin state then says Manual for it,
// so a reload never asks the store.
export async function resetPressed($: EngineInterface, sid: string) {
  forgetCleared($)
  await levelTurn(async () => {
    shared.pressedAt.clear()
    shared.commanded.clear()
    shared.levelGuests.clear()
    shared.raising.clear()
    shared.commandsVoided++
    levelTurns++
    shared.bandDismissed = undefined
    const stored: unknown = await read($, autonomy)
    if (!Array.isArray(stored) || stored.length === 0) return
    for (const { session } of stored) if (SESSION_ID.test(session)) keepLevel($, session, null)
    await update($, autonomy, () => [recordOf(sid, 1, undefined)])
  })
  await redraw($)
}

// A start under a new session id: what `shared` kept for any other id
// goes, and so does a stored level of another id, and a raise of another id
// still being logged never applies. No entry is written. A start that keeps
// this id forgets nothing.
export async function forgetOtherLevels($: EngineInterface, sid: string) {
  if (!SESSION_ID.test(sid)) return
  await levelTurn(async () => {
    let forgot = false
    for (const m of [shared.pressedAt, shared.raising, shared.commanded, shared.levelGuests]) {
      for (const k of [...m.keys()]) {
        if (k !== sid) {
          m.delete(k)
          forgot = true
        }
      }
    }
    const stored: unknown = await read($, autonomy)
    if (Array.isArray(stored) && stored.some(x => typeof x !== 'object' || x === null || (x as { session?: unknown }).session !== sid)) {
      forgot = true
      await update($, autonomy, () => [])
    }
    if (forgot) levelTurns++
  })
}

// A module reload keeps the level (brigade-panel C4): the session id is read
// first (`levelSid` sets `lastLevelSid`), so no later read drops the command put
// back, then the record for this
// id is checked, and its press time and command go back into `shared`. A record that
// fails its check, a raise still being logged, no session id or a step that
// throws takes the reset below instead. Nothing is logged when the level is kept.
// With no record for this id, as in a new process, the store is asked.
export async function restoreLevel($: EngineInterface) {
  try {
    const sid = await levelSid($).catch(() => undefined)
    if (sid !== undefined) {
      const kept = await levelTurn(async () => {
        if (shared.raising.has(sid)) return undefined
        const stored = await read($, autonomy)
        const own = ownLevelRecord(stored, sid)
        if (own === undefined) return 'none' as const
        const k = keptLevel(stored, sid)
        if (k === undefined) return undefined
        putBack(sid, k)
        // A write to the store that the reload cut off is made again. At Manual the store's record may be another process's.
        const entry = setByFrom(own.entry)
        if (k.level > 1) keepLevel($, sid, entry !== undefined ? recordOf(sid, k.level, entry) : null)
        return k
      })
      if (kept === 'none') return await restoreKept($)
      if (kept !== undefined) {
        await ensureLevelPoll($)
        await redraw($).catch(() => undefined)
        return
      }
    }
  } catch {
    // The reset below.
  }
  await resetLevel($, 'reload')
}

// A reset to 1 at a module reload. A reset of a level above 1 writes a Pane
// entry, and so does one that voids a raise still being logged, whose Owner
// entry may land before it in the log's queue. Any reset clears the press time,
// which a dismissal is keyed by, so it ends one too. The level is lowered
// before the Pane entry is written, which is not awaited: one that fails is
// tried again on the level poll. A reset that cannot read
// the session id, or a step of which throws, waits in `resetWaits`, reading 1,
// and is tried again at each tick of the level poll until it lands.
async function resetLevel($: EngineInterface, why: ResetWhy) {
  let landed = false
  try {
    // A read that throws counts as no session id, so a reset with nothing to
    // reset still sets nothing waiting (#439).
    const sid = await levelSid($).catch(() => undefined)
    if (sid !== undefined) {
      const logged = await levelTurn(async () => {
        levelTurns++
        shared.pressedAt.delete(sid)
        const stored = storedLevel(await read($, autonomy), sid)
        // A stored 3 this reload ends is one a level-3 note may have followed.
        if (why === 'reload' && stored === 3) shared.levelNoted = true
        const raised = shared.raising.has(sid)
        if (stored === 1 && !raised) return false
        await setLevel($, sid, 1)
        if (stored > 1 || raised) {
          if (!shared.paneWaits.has(sid)) shared.paneWaits.set(sid, { why, writing: false })
          return true
        }
        return false
      })
      landed = true
      shared.resetWaits = undefined
      if (logged) void flushPane($, sid).catch(() => undefined)
    } else if (shared.raising.size === 0 && !anyStoredAbove1(await read($, autonomy))) {
      // With no session id and nothing any session could reset, nothing
      // waits, so a session at level 1 runs no level poll (#439).
      landed = true
      shared.resetWaits = undefined
    }
  } catch {
    // Waits below, and the level poll tries it again.
  }
  if (!landed) shared.resetWaits = why
  await ensureLevelPoll($)
  await redraw($).catch(() => undefined)
}

// The reset that waits, tried again; it stays waiting if it fails again.
async function landWaitingReset($: EngineInterface) {
  if (shared.resetWaits !== undefined) await resetLevel($, shared.resetWaits)
}
