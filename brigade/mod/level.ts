// The autonomy level: its store, the slider's press, the owner's mode command, the
// resets, and the poll that looks after them. read_autonomy is in level-tool.ts.

import { atom, read, update } from 'claude-code'
import type { EngineInterface, Timer } from 'claude-code'
import {
  LEVEL_NAMES, LEVEL_REPLIES, anyStoredAbove1, clockTime, commandEntry, commandHolds, keptLevel, levelInForce,
  levelOriginAllowed, ownerEntry, paneEntry, parseLevelCommand, storedLevel,
// @ts-ignore TS5097: Node needs the extension.
} from '../decisions.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { DecisionEntry, EntryInput, Level } from '../decisions.ts'
// @ts-ignore TS5097: Node needs the extension.
import { OPEN_WAIT_MS, SESSION_ID } from '../roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import { redraw, shared } from './state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { shutFooter } from './footer.tsx'
// @ts-ignore TS5097: Node needs the extension.
import { where } from './host.ts'
// @ts-ignore TS5097: Node needs the extension.
import { appendToLog } from './log-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { logTurn } from './log.ts'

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
// which a press on the Decisions tab's slider or in the footer's popover, or
// the owner's level command, sets. The level is kept in plugin state, keyed by
// this session's checked id, and a stored value of any other shape reads as 1.
// A 3's press time and a command's goal live in `shared`, and are written
// beside the level so a module reload puts them back (brigade-panel C4): a record
// that fails its check resets to 1 with a Pane entry. Every
// change to the level takes turns behind one lock, so no read finds one half
// set; the log writes they cause go through the log's queue outside the lock,
// so a write that never returns holds no lowering.

// An Owner entry's key in `ownerWrote`.
export const ownerKey = (sid: string, e: { id: string; at: number; level: number; pick: string }) => `${sid} ${e.id} ${e.at} ${e.level} ${e.pick}`
// A reset's Pane entry waiting to be logged: why the level was reset, whether
// its write is under way, and whether the pane says it is late. One stands for
// every reset made while it waits. A compaction resets nothing, so only a
// reload waits; logs written before issue 504 may hold a compaction's entry.
export type PaneWait = { why: ResetWhy; writing: boolean; late: boolean }
export type ResetWhy = 'reload'
export async function offered($: EngineInterface) {
  return shared.toolsOfferedFor !== undefined && (await levelSid($).catch(() => undefined)) === shared.toolsOfferedFor
}
// The level's own poll, apart from the pane's timers: it is never the pane's
// reads, and runs only while something about the level needs looking at.
const LEVEL_MS = 5000
let levelTimer: Timer | undefined
let levelStarting = false
// Moves on at every press and every change to the levels, so a raise whose
// entry was written applies only when nothing came in between.
let levelTurns = 0
export const RAISE_FAILED = 'Not changed: the decision log could not be written'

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
  if (shared.lastLevelSid !== undefined && shared.lastLevelSid !== id) shared.commanded.clear()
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

// Stores the level, keeping only this session's; any level but 3 clears the
// press time, and any level ends a command, which `set` gives again for a
// landing one, with a 3's new press time. The whole record is written, with
// what `shared` now holds for the session, so a reload can put it back
// (brigade-panel C4). Inside the lock.
async function setLevel($: EngineInterface, sid: string, l: Level, set: { pressAt?: number; command?: { at: number; goal: string } } = {}) {
  levelTurns++
  shared.commanded.delete(sid)
  if (l !== 3) {
    shared.pressedAt.delete(sid)
  } else if (set.pressAt !== undefined) {
    shared.pressedAt.set(sid, set.pressAt)
  }
  if (set.command !== undefined) shared.commanded.set(sid, set.command)
  const command = shared.commanded.get(sid)
  const at = command?.at ?? (l === 3 ? shared.pressedAt.get(sid) : undefined)
  await update($, autonomy, () => [
    { session: sid, level: l, by: command !== undefined ? 'command' : 'press', ...(at !== undefined ? { at } : {}), ...(command !== undefined ? { goal: command.goal } : {}) },
  ])
}

// One of the pane's own entries, in this session's own log through the log's
// queue, stamped with the level given: the entry written, or none.
function appendFixed($: EngineInterface, sid: string, raw: EntryInput, level: Level): Promise<DecisionEntry | undefined> {
  return logTurn(async () => {
    try {
      const at = await where($)
      if ('error' in at || at.id !== sid) return undefined
      const r = await appendToLog($, at, raw, { level, fixed: true })
      if (!('entry' in r)) return undefined
      if (r.entry.source === 'owner') shared.ownerWrote.add(ownerKey(sid, r.entry))
      return r.entry
    } catch {
      return undefined
    }
  })
}

// Logs a reset's Pane entry that waits for this session. One whose write is
// still under way, or failed, is late: the pane says so, and the next poll
// tries again, never while a write is under way. The write is marked under way
// before its first await, so a poll that comes before it ends starts no second one.
async function flushPane($: EngineInterface, sid: string) {
  const w = shared.paneWaits.get(sid)
  if (w === undefined) return
  if (w.writing) {
    w.late = true
    await redraw($)
    return
  }
  w.writing = true
  const r = await appendFixed($, sid, paneEntry(w.why), 1)
  w.writing = false
  if (r === undefined) w.late = true
  else if (shared.paneWaits.get(sid) === w) shared.paneWaits.delete(sid)
  await redraw($)
}

// At each tick of the level poll: a reset still waiting lands first, a
// dismissal drawn under another session id goes, and a pending Pane entry is logged.
async function levelTick($: EngineInterface) {
  try {
    await landWaitingReset($)
    const sid = await levelSid($)
    if (sid === undefined) return
    if (shared.bandDismissed !== undefined && shared.bandDismissed.sid !== sid) {
      shared.bandDismissed = undefined
      await redraw($)
    }
    await flushPane($, sid)
  } catch {
    // The next tick looks again.
  }
}

// Whether the level poll has anything to look at: a reset waiting, or for
// this session a level above 1 (so a change of session id is noticed) or a
// Pane entry waiting.
async function levelPollNeeded($: EngineInterface): Promise<boolean> {
  if (shared.resetWaits !== undefined) return true
  const sid = await levelSid($)
  return sid !== undefined && (shared.paneWaits.has(sid) || (await storedLevelOf($, sid)) > 1)
}

// Starts the level poll when it has something to look at and is not running.
// Called after a press or a reset, at a session start, and by the tools, the
// band and the pane's draw. Never throws.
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

// A press on the slider. A press on the level that is both in force and last pressed does nothing; a press
// above the level in force needs to pass its caller's check of where it was made, or is dropped
// before it takes a turn; a press at or below the level in force, or below the
// last-pressed one (while the level in force is below it), is a lowering, which happens at once and is logged after; a
// raise logs what waits first, happens only once its Owner entry is written,
// and only when no press or change came in between. A press on the level a raise still being logged
// goes to, with nothing in between, does nothing. A 3 keeps its press time.
export async function pressLevel($: EngineInterface, l: Level, placed: () => Promise<boolean>) {
  // A reset still waiting lands before the press, so it never undoes one.
  await landWaitingReset($)
  if (shared.resetWaits !== undefined) return
  const sid = await levelSid($)
  if (sid === undefined) return
  const now = await $.clock.now()
  // Read before the press takes its turn, so a press dropped by that check
  // voids no raise still being logged (#430's C10, from the
  // scoped read's q5d), and never inside the lock.
  const isPlaced = await placedWithin($, placed)
  const step = await levelTurn(async () => {
    const live = shared.raising.get(sid)
    if (live !== undefined && live.turn === levelTurns && live.to === l) return { kind: 'none' as const }
    const pressed = await storedLevelOf($, sid)
    const inForce = inForceOf(sid, pressed)
    if (l === inForce && l === pressed && !shared.raising.has(sid)) {
      // A press of the 3 in force brings back the band's level-3 line it dismissed.
      if (l === 3 && shared.bandDismissed?.sid === sid) shared.bandDismissed = undefined
      return { kind: 'none' as const }
    }
    // Above the level in force, even below the last press, the press must pass
    // its caller's check of where it was made: the pane's stops need the pane
    // listed and placed, the footer's popover needs it listed, and the browser
    // panel's need neither. One that fails is dropped.
    if (l > inForce && !isPlaced) return { kind: 'dropped' as const }
    const turn = ++levelTurns
    if (l <= inForce || l < pressed) {
      await setLevel($, sid, l)
      return { kind: 'lower' as const }
    }
    shared.raising.set(sid, { turn, to: l })
    return { kind: 'raise' as const, turn, from: inForce }
  })
  shared.raiseFailed = false
  if (step.kind === 'lower') await appendFixed($, sid, ownerEntry(l), l)
  if (step.kind === 'dropped') {
    await redraw($)
    return
  }
  if (step.kind === 'raise') {
    // What waits to be logged goes first, so the log never ends on a reset made
    // before this raise. One that could not be written fails the raise; one
    // whose write is still under way lands ahead of it in the log's queue.
    await flushPane($, sid)
    const stuck = shared.paneWaits.get(sid)?.writing === false
    const entry = stuck ? undefined : await appendFixed($, sid, ownerEntry(l), step.from)
    await levelTurn(async () => {
      if (shared.raising.get(sid)?.turn === step.turn) shared.raising.delete(sid)
      if (entry === undefined) shared.raiseFailed = true
      else if (levelTurns === step.turn) {
        const pressed = l === 3 && clockTime(now)
        await setLevel($, sid, l, pressed ? { pressAt: now } : {})
        // A new 3 shows its band line, even at a dismissed 3's time.
        if (pressed && shared.bandDismissed?.sid === sid) shared.bandDismissed = undefined
      }
    })
  }
  await ensureLevelPoll($)
  await redraw($)
}

// The owner's mode command (issue 464, spec v5 S4.2), past the origin gate:
// the slider's path with no pane check and the command's own Owner entry. A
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
export async function commandLevel($: EngineInterface, l: Level, goal: string | undefined, entryOf = commandEntry): Promise<LevelAnswer> {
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
    if (l !== 3 && goal === undefined && l === inForce && l === pressed && !shared.raising.has(sid)) return { kind: 'none' as const }
    const turn = ++levelTurns
    if (l !== 3 && (l <= inForce || l < pressed)) {
      // An Auto's goal lands with its lowering, in the same turn as the level.
      await setLevel($, sid, l, l === 2 && goal !== undefined ? { command: { at: now, goal } } : {})
      return { kind: 'lower' as const }
    }
    shared.raising.set(sid, { turn, to: l })
    return { kind: 'raise' as const, turn, from: inForce }
  })
  // A 3's goal comes last, after a fixed fence, as in read_autonomy's answer.
  // A raise to 3 never wakes the lead, so its reply says so before the sentence
  // that ends with the goal: nothing follows the goal (issue 513, S14).
  const ENDS = `It lasts through compactions and reloads of the plugin; a slider press, another mode command, a clear or a resume ends it.`
  const set =
    l === 3
      ? `Autonomy set to ${LEVEL_NAMES[3]}. ${ENDS} ${LEVEL_NOT_WOKEN} The goal, as it landed, is everything after this colon: ${goal ?? ''}`
      : l === 2 && goal !== undefined
        ? `Autonomy set to ${LEVEL_NAMES[2]}. ${ENDS}${REPLY_GOAL}${goal}`
        : `Autonomy set to ${LEVEL_NAMES[l]}.`
  if (step.kind === 'none') return { line: `Autonomy is already ${LEVEL_NAMES[l]}.`, landed: false }
  if (step.kind === 'lower') {
    await appendFixed($, sid, entryOf(l), l)
    await redraw($)
    return { line: set, landed: true }
  }
  // What waits to be logged goes first, as for a raise from the slider.
  await flushPane($, sid)
  const stuck = shared.paneWaits.get(sid)?.writing === false
  const entry = stuck ? undefined : await appendFixed($, sid, entryOf(l), step.from)
  let landed = false
  await levelTurn(async () => {
    if (shared.raising.get(sid)?.turn === step.turn) shared.raising.delete(sid)
    if (entry === undefined || levelTurns !== step.turn || shared.commandsVoided !== voided || (l === 3 && !clockTime(now))) return
    if (l === 3 && goal !== undefined) {
      await setLevel($, sid, l, { pressAt: now, command: { at: now, goal } })
      // A landing command 3 shows its band line again.
      if (shared.bandDismissed?.sid === sid) shared.bandDismissed = undefined
    } else {
      await setLevel($, sid, l, l === 2 && goal !== undefined ? { command: { at: now, goal } } : {})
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

// The pane check, bounded on the engine clock: an answer that has not come
// within OPEN_WAIT_MS, or a failure, counts as not placed, so a pane list
// that never answers still lets a lowering act (#430's C10, from q7).
export async function placedWithin($: EngineInterface, placed: () => Promise<boolean>): Promise<boolean> {
  let timer: Timer | undefined
  const waited = new Promise<false>(res => {
    timer = $.clock.after(OPEN_WAIT_MS, () => res(false))
  })
  try {
    return await Promise.race([placed(), waited]).catch(() => false)
  } finally {
    timer?.cancel()
  }
}

// A clear or a resume resets the level to 1, a press's or a command's, the same
// id included (issue 504, S1): the level, its press time, any command 3 and the
// stored level go, and a raise still being logged never applies. No entry is
// written: a reload is the only reason a Pane entry is still written; the
// slider shows the reset.
export async function resetPressed($: EngineInterface) {
  await levelTurn(async () => {
    shared.pressedAt.clear()
    shared.commanded.clear()
    shared.raising.clear()
    shared.commandsVoided++
    levelTurns++
    shared.bandDismissed = undefined
    shutFooter()
    const stored: unknown = await read($, autonomy)
    if (Array.isArray(stored) && stored.length > 0) await update($, autonomy, () => [])
  })
  await redraw($)
}

// A compaction keeps the level, whether a press or a command set it: nothing
// is reset and no entry is written. The band's level-3 line shows again if it was dismissed.
export async function compacted($: EngineInterface) {
  const sid = await levelSid($).catch(() => undefined)
  if (sid === undefined) return
  await levelTurn(async () => {
    if (shared.bandDismissed?.sid === sid) shared.bandDismissed = undefined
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
    for (const m of [shared.pressedAt, shared.raising, shared.commanded]) {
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
// id is checked, and its press time and command go back into `shared`. A
// restored 3 owes the level-3 note's ended form once it ends. A record that
// fails its check, a raise still being logged, no session id or a step that
// throws takes the reset below instead. Nothing is logged when the level is kept.
export async function restoreLevel($: EngineInterface) {
  try {
    const sid = await levelSid($).catch(() => undefined)
    if (sid !== undefined) {
      const kept = await levelTurn(async () => {
        if (shared.raising.has(sid)) return undefined
        const k = keptLevel(await read($, autonomy), sid)
        if (k === undefined) return undefined
        if (k.pressAt !== undefined) shared.pressedAt.set(sid, k.pressAt)
        if (k.command !== undefined) shared.commanded.set(sid, k.command)
        if (k.level === 3) shared.levelNoted = true
        return k
      })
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
// said in the pane and tried again on the level poll. A reset that cannot read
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
          if (!shared.paneWaits.has(sid)) shared.paneWaits.set(sid, { why, writing: false, late: false })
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
