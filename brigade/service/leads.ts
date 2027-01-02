// What the Brigade service keeps for each lead (docs/spec/brigade-panel/03-modules.md):
// its roster, ticks, decision log, marks and autonomy level, in a folder named by
// its conversation's id. The shapes and their rules are the mod's own. Every read and
// write is synchronous, so they run one at a time, and reads one lead's folder alone (ADR 0017).
// Nothing here is pruned but a decision archive's entries the owner read and did not flag (brigade-panel C10).

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  addMarks, appendEntry, archiveMove, changedTodos, checkArchive, checkAsk, checkInput, checkLog, checkMarks, dropsLiveMark, emptyLog, endsAtManual, GOAL_MAX, leadFlagKeys, LEVEL_NAMES,
  LEVEL_REPLIES, logAnswer, mapInput, markAllSet, markKey, MAX_ARCHIVE_BYTES, MAX_LOG_BYTES, MAX_MARKS_BYTES, mergeMarks, openWaitIds, guestEntry, ownerEntry, paneEntry, pruneArchive,
  reviewCards, serializeArchive, serializeLog, serializeMarks, setByFrom, SHAPE_TAIL, standsInLog, TODO_WAIT_RULE, todosHaveOpenWaits, withArchive, withLeadFlags,
} from '../decisions.ts'
import type { ArchivePart, DecisionLog, Level, MarksFile, MarkState, ReadLog, SetBy } from '../decisions.ts'
import { isGuestName } from '../messages.ts'
import { checkRoster, MAX_ROSTER_BYTES, oneLine, REPO, serialize, SESSION_ID, stampSince } from '../roster.ts'
import { folderSpelling } from '../start.ts'
import type { Pair, Roster } from '../types'
import { sweepTicks, ticksFrom, toggleTick } from '../view.ts'
import { originRepository } from './checkout.ts'
import { count, each, openFiles, shape } from './files.ts'
import type { App } from '../apps.mjs'
import type { Args, Caller } from './members.ts'
import { drawsPage } from './hosts.ts'
import { setGitHome } from './member-git.ts'
import { PLATFORM } from './ports.ts'
import { LEAD_REFUSALS, NEXT_LINE } from './words.ts'

export { conversationOf, isOfModel, metaOf } from './hosts.ts'

/** Whether a caller is a Claude Code chat that draws pages. Its `host` stays unset, so it keeps its seat, its pane and its phone, and gets no wakes of an app lead. */
export const isClaudeThatDraws = ({ host, client, hasPage, member, isStranger }: Caller): boolean => host === undefined && client === 'claude-code' && hasPage === true && !member && !isStranger

/** Whether a caller gets the skill pages drawn in its chat, whichever of the three apps it is in. */
export const getsSkillPages = (who: Caller): boolean => deliversIntoChat(who) || isClaudeThatDraws(who)

/** Whether a caller is a lead whose app's page delivers into its chat: one in Codex or Antigravity that can show the panel. */
export const deliversIntoChat = ({ host, hasPage, member, isStranger }: Caller): boolean => drawsPage(host, hasPage) && !member && !isStranger

/** The app that draws the Brigade panel for a caller, or undefined for one that gets no panel. */
export const panelAppOf = (who: Caller): App | undefined => (deliversIntoChat(who) ? who.host : isClaudeThatDraws(who) ? 'claude-code' : undefined)

export type Checked<T> = { value: T } | { error: string }

/** A file that is not there holds undefined. One that fails its check is told in fixed words, and is never written over. */
type Kept<T> = Checked<T | undefined>

export type Ticks = { kind: 'ticks'; v: 1; ticking: Pair[]; done: string[] }

/** `pane` is a level the service put back by itself. */
export type Autonomy = { kind: 'autonomy'; v: 1; level: Level; setAt: number; goal?: string; source: 'owner' | 'pane'; /** The log entry that set it. */ entry?: SetBy; /** The guest who set it, by name, where it was not the owner. */ guest?: string }

export type Meta = {
  id: string
  /** Its app, when that is Codex. */
  host?: 'codex'
  title?: string
  /** The folder the lead says it works in. */
  workspace?: string
  /** The repository of the first such folder that was one. It never changes. */
  pinnedRepo?: string
  createdAt: number
  updatedAt: number
}

/** One lead in a list, with what ./chat-names.ts needs to name it. The folder is a path, and no page gets it. `who` is the connection of one that `callerOf` does not know. */
export type Listed = { lead: string; updatedAt: number; app?: App; folder?: string; name?: string; who?: Caller }

export type Leads = {
  /** The leads there are files of, the last changed first. Codex chats are left out: the panel that picks from these is another app's. */
  all(): Listed[]
  /** Notes a lead as a Codex chat when its caller is in Codex. It notes no other app. */
  noteHost(who: Caller, lead: string): void
  /** The live leads: those that an open connection with a panel has called for. In the same order. */
  live(): Listed[]
  /** The connection that makes a lead live. With several it is the one that called for it last. */
  callerOf(lead: string): Caller | undefined
  roster(lead: string): Kept<Roster>
  /** Keeps `{ cards, todos, prs?, workspace? }`, as `set_roster` takes it, and answers how many of each. */
  setRoster(lead: string, input: Args): Promise<Checked<{ cards: number; todos: number; prs?: number }>>
  /** The ticks, once the due ones are done. */
  ticks(lead: string): Checked<Ticks>
  /** Ticks a to-do or undoes its tick. With `isTicked`, only when it is not so yet: the same press from two pages counts once. */
  toggleTodo(lead: string, id: string, isTicked?: unknown): Checked<Ticks>
  decisions(lead: string): Kept<DecisionLog>
  /** Logs one decision, as `log_decision` takes it, and answers the tool's words. */
  logDecision(lead: string, input: unknown): Checked<string>
  marks(lead: string): Kept<MarksFile>
  /** Marks entries of the lead's own log, in one write. */
  mark(lead: string, state: MarkState, entries: readonly { id: string; at: number }[]): Checked<true>
  /** The lead's log as the mod's review rules take it, and the mark each entry counts with. */
  review(lead: string): Checked<{ logs: ReadLog[]; states: ReadonlyMap<string, MarkState> }>
  /** What Mark all as read takes, with the `hash` a press on it gives back. */
  toReview(lead: string): Checked<ReturnType<typeof markAllSet>>
  markAllRead(lead: string, hash: string): Checked<true>
  /** Level 1 when the file is missing or fails its check. */
  autonomy(lead: string): Autonomy
  /** The owner's own change of the level. */
  /** With `guest`, someone who joined the phone room set it, by name. */
  setAutonomy(lead: string, level: unknown, goal?: string, guest?: string): Checked<Autonomy & { previousLevel: Level }>
  meta(lead: string): Meta | undefined
  /** The lead called on this connection. One with a panel makes the lead live. */
  seen(caller: Caller, lead: string): void
  /** The connection ended or starts over. */
  release(caller: Caller): void
}

const MAX_TICKS = 50

/** A goal as it is kept: on one line, whole, and none at level 1. */
export function goalFor(level: Level, goal: string): Checked<string> {
  const clean = level === 1 ? '' : oneLine(goal, Number.MAX_SAFE_INTEGER)
  return [...clean].length > GOAL_MAX ? { error: LEVEL_REPLIES.goalLong } : { value: clean }
}
const MAX_TITLE = 80
const MAX_WORKSPACE = 260
const MAX_LISTED = 50

/** Each file of a lead, and the most bytes it may hold. */
const MAX_BYTES = {
  roster: MAX_ROSTER_BYTES,
  ticks: 64 * 1024,
  decisions: MAX_LOG_BYTES,
  marks: MAX_MARKS_BYTES,
  autonomy: 8 * 1024,
  meta: 8 * 1024,
}
// A part of the decision archive (ADR 0046) is `archive-<n>`, n from 1.
type File = keyof typeof MAX_BYTES | `archive-${number}`
const capOf = (file: File): number => (file.startsWith('archive-') ? MAX_ARCHIVE_BYTES : MAX_BYTES[file as keyof typeof MAX_BYTES])
const partFile = (n: number): File => `archive-${n}`

export const isLine = (max: number) => (v: unknown) => typeof v === 'string' && v !== '' && oneLine(v, max) === v
const isWorkspace = (v: unknown): v is string => typeof v === 'string' && v.length <= MAX_WORKSPACE && 'value' in folderSpelling(v, PLATFORM)

export const isTicks = shape({
  kind: v => v === 'ticks',
  v: v => v === 1,
  // As many pairs as the mod's own reading keeps, so that it drops none.
  ticking: v => each(shape({ name: isText, value: isText }))(v) && ticksFrom(v).length === (v as Pair[]).length,
  done: v => each(isText)(v) && (v as string[]).length <= MAX_TICKS,
})
export const isAutonomy = shape({
  kind: v => v === 'autonomy',
  v: v => v === 1,
  level: isLevel,
  setAt: count,
  'goal?': isLine(GOAL_MAX),
  source: v => v === 'owner' || v === 'pane',
  'entry?': v => setByFrom(v) !== undefined,
  // A version from before guests reads such a level as unusable, which is level 1.
  'guest?': isGuestName,
})
const isMeta = shape({
  id: isText,
  'host?': v => v === 'codex',
  'title?': isLine(MAX_TITLE),
  'workspace?': isWorkspace,
  'pinnedRepo?': v => typeof v === 'string' && REPO.test(v),
  createdAt: count,
  updatedAt: count,
})

function isText(v: unknown): v is string {
  return typeof v === 'string'
}
export function isLevel(v: unknown): v is Level {
  return v === 1 || v === 2 || v === 3
}

/** The check of a file that only this service has, by its shape. */
const held = <T>(isShape: (v: unknown) => boolean) => (body: string): Checked<T> => {
  const value = JSON.parse(body)
  return isShape(value) ? { value } : { error: 'shape' }
}

/** `prune` drops the service's old records and log lines, once a day at most. A call on a lead's state asks for it as a member's does. */
export function openLeads({ folder, prune, repositoryOf = originRepository }: { folder: string; prune: () => void; repositoryOf?: typeof originRepository }): Leads {
  // The pin reads a workspace's origin with git, whose empty hooks folder lives in this same folder (GRIM-547).
  setGitHome(folder)
  const files = openFiles(folder)
  const home = join(folder, 'leads')
  /** The connections with a panel that called for each lead, the last caller last. */
  const callers = new Map<string, Caller[]>()
  /** The leads whose level could not be written, or not be checked at the start. Each is at 1 until a write lands, whatever its file still holds. */
  const unwritten = new Set<string>()

  function pathOf(lead: string, file: File): string {
    if (!SESSION_ID.test(lead)) throw new Error('Not a conversation id.')
    prune()
    return join(home, lead, `${file}.json`)
  }

  function load<T>(lead: string, file: File, check: (body: string) => Checked<T>): T | undefined | 'unusable' {
    const path = pathOf(lead, file)
    try {
      const found = statSync(path, { throwIfNoEntry: false })
      if (!found) return undefined
      if (!found.isFile() || found.size > capOf(file)) return 'unusable'
      const checked = check(readFileSync(path, 'utf8'))
      return 'value' in checked ? checked.value : 'unusable'
    } catch {
      return 'unusable'
    }
  }

  function kept<T>(lead: string, file: 'roster' | 'ticks' | 'decisions' | 'marks', check: (body: string) => Checked<T>): Kept<T> {
    const value = load(lead, file, check)
    return value === 'unusable' ? { error: LEAD_REFUSALS[file] } : { value: value as T | undefined }
  }

  function save(lead: string, file: File, value: object): boolean {
    const path = pathOf(lead, file)
    try {
      const body = JSON.stringify(value)
      if (Buffer.byteLength(body) > capOf(file)) throw new Error('The file is too large.')
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, body)
      return true
    } catch (problem) {
      files.error(`lead ${file}`, problem)
      return false
    }
  }

  // --- the roster and its ticks ---

  const roster = (lead: string) => kept(lead, 'roster', body => checkRoster(body, true))
  /** A roster's rule that the sent lists break, with its next step. */
  const unkept = ({ error }: { error: string }) => ({ error: `${error}${NEXT_LINE}Call again with the roster changed to keep that rule.` })

  async function setRoster(lead: string, { workspace, ...lists }: Args): Promise<Checked<{ cards: number; todos: number; prs?: number }>> {
    const sent = checkRoster(JSON.stringify(lists), true, 'tool')
    if ('error' in sent) return unkept(sent)
    if (workspace !== undefined && !isWorkspace(workspace)) return { error: LEAD_REFUSALS.workspace }
    const before = roster(lead)
    if ('error' in before) return before
    const changed = changedTodos(before.value?.todos, sent.value.todos)
    if (autonomy(lead).level === 3 && changed.length > 0) {
      const log = decisions(lead)
      // A log that cannot be read has no open wait.
      if (!todosHaveOpenWaits(changed, openWaitIds('value' in log ? log.value : undefined))) return { error: TODO_WAIT_RULE }
    }
    const cards = stampSince(before.value, sent.value.cards, Date.now())
    if ('error' in cards) return unkept(cards)
    const next: Roster = { ...sent.value, cards: cards.value }
    const text = serialize(next)
    if ('error' in text) return unkept(text)
    if (!save(lead, 'roster', next)) return { error: LEAD_REFUSALS.unwritten }
    ticks(lead)
    saveMeta(lead, workspace === undefined ? {} : { workspace })
    if (workspace !== undefined) await pin(lead, workspace)
    return { value: { cards: next.cards.length, todos: next.todos.length, ...(next.prs && { prs: next.prs.length }) } }
  }

  // A to-do that has left the roster takes its tick along. With no roster to go by every tick stays.
  function ticks(lead: string): Checked<Ticks> {
    const read = kept<Ticks>(lead, 'ticks', held(isTicks))
    if ('error' in read) return read
    const now = read.value ?? { kind: 'ticks', v: 1, ticking: [], done: [] }
    const list = roster(lead)
    const ids = 'value' in list ? list.value?.todos.map(({ id }) => id) : undefined
    if (!ids) return { value: now }
    const swept = sweepTicks(now.ticking, Date.now(), ids)
    const done = [...new Set([...now.done, ...swept.done])].filter(id => ids.includes(id))
    const next: Ticks = { ...now, ticking: swept.ticking, done }
    if (JSON.stringify(next) !== JSON.stringify(now) && !save(lead, 'ticks', next)) return { error: LEAD_REFUSALS.unwritten }
    return { value: next }
  }

  function toggleTodo(lead: string, id: string, isTicked?: unknown): Checked<Ticks> {
    const list = roster(lead)
    if ('error' in list) return list
    const now = ticks(lead)
    if ('error' in now) return now
    if (!list.value?.todos.some(todo => todo.id === id) || now.value.done.includes(id)) return { error: LEAD_REFUSALS.todo }
    if (now.value.ticking.some(({ name }) => name === id) === isTicked) return now
    const next: Ticks = { ...now.value, ticking: toggleTick(now.value.ticking, id, Date.now()) }
    return save(lead, 'ticks', next) ? { value: next } : { error: LEAD_REFUSALS.unwritten }
  }

  // --- what the lead works in ---

  // One that fails its check reads as none, and is never written over: its pin may still be good.
  function meta(lead: string): Meta | undefined {
    const found = load<Meta>(lead, 'meta', held(isMeta))
    return found === 'unusable' ? undefined : found
  }

  function saveMeta(lead: string, changes: Partial<Meta>): void {
    const now = Date.now()
    const found = load<Meta>(lead, 'meta', held(isMeta))
    if (found === 'unusable') files.error('lead meta', undefined)
    else save(lead, 'meta', { id: lead, createdAt: now, ...found, ...changes, updatedAt: now })
  }

  async function pin(lead: string, workspace: string): Promise<void> {
    if (meta(lead)?.pinnedRepo !== undefined) return
    const pinnedRepo = await repositoryOf(workspace)
    // Another call may have pinned one, or named another folder, meanwhile.
    const now = meta(lead)
    if (pinnedRepo !== undefined && now?.workspace === workspace && now.pinnedRepo === undefined) saveMeta(lead, { pinnedRepo })
  }

  function noteHost({ host }: Caller, lead: string): void {
    if (host === 'codex' && meta(lead)?.host !== 'codex') saveMeta(lead, { host: 'codex' })
  }

  const all = () => listed(readdirSync(home).filter(name => SESSION_ID.test(name) && meta(name)?.host !== 'codex'))

  function listed(leads: string[]): Listed[] {
    const named = leads.map(lead => ({ lead, known: meta(lead) }))
    const newest = named.sort((a, b) => (b.known?.updatedAt ?? 0) - (a.known?.updatedAt ?? 0)).slice(0, MAX_LISTED)
    return newest.map(({ lead, known }) => {
      const who = callers.get(lead)?.at(-1)
      const app = who?.host ?? known?.host
      const folder = known?.workspace ?? who?.folder
      return { lead, updatedAt: known?.updatedAt ?? 0, ...(app && { app }), ...(folder !== undefined && { folder }), ...(known?.title !== undefined && { name: known.title }) }
    })
  }

  // --- the decision log and the owner's marks ---

  const decisions = (lead: string) => kept(lead, 'decisions', checkLog)
  const marks = (lead: string) => kept(lead, 'marks', checkMarks)

  function append(lead: string, raw: unknown, level: Level, fixed = false) {
    const log = decisions(lead)
    if ('error' in log) return log
    const given = marks(lead)
    // With no marks to go by every entry is unread, and none may drop.
    const read = mergeMarks('value' in given && given.value ? [given.value] : [], Date.now())
    const appended = appendEntry(log.value ?? emptyLog(null), raw, { at: Date.now(), level, read, sid: lead, fixed })
    if ('error' in appended) return appended
    const text = serializeLog(appended.value.log)
    if ('error' in text) return text
    // brigade-panel C9: what moved goes to the archive first, then the log is written.
    if (appended.value.moved.length > 0 && !saveMoved(lead, appended.value.moved, appended.value.log, read)) return { error: LEAD_REFUSALS.unwritten }
    if (!save(lead, 'decisions', appended.value.log)) return { error: LEAD_REFUSALS.unwritten }
    // For the order of `all`: a lead may log and keep no roster.
    saveMeta(lead, {})
    return appended
  }

  function logDecision(lead: string, input: unknown): Checked<string> {
    const notes: string[] = []
    const mapped = mapInput(input, notes)
    const checked = checkInput(mapped)
    if ('error' in checked) return { error: `${checked.error}. ${SHAPE_TAIL}` }
    const { level } = autonomy(lead)
    const asked = checkAsk(mapped, level)
    if (asked !== undefined) return { error: `wait: the entry's ask, stop or question does not pass the gate on waits. The decision log is unchanged.${NEXT_LINE}${asked}` }
    const appended = append(lead, checked.value, level)
    if ('error' in appended) return appended
    const { entry } = appended.value
    const base = `Logged decision ${entry.id} at ${new Date(entry.at).toISOString()}, at ${LEVEL_NAMES[level]}.`
    return { value: logAnswer(base, notes, appended.value) }
  }

  // --- the decision archive (brigade-panel C10) ---

  /** The archive's parts, from 1 up to the first that is missing; one that fails its check, as no part. */
  function archive(lead: string): { n: number; part: ArchivePart | undefined }[] {
    const found: { n: number; part: ArchivePart | undefined }[] = []
    for (let n = 1; ; n++) {
      const got = load(lead, partFile(n), checkArchive)
      if (got === undefined) return found
      found.push({ n, part: got === 'unusable' ? undefined : got })
    }
  }

  const readParts = (lead: string) => archive(lead).flatMap(({ n, part }) => (part === undefined ? [] : [{ n, part }]))

  function savePart(lead: string, n: number, part: ArchivePart): boolean {
    return !('error' in serializeArchive(part)) && save(lead, partFile(n), part)
  }

  // The moved entries into the newest part, or past its caps or when it is damaged, a new one.
  function saveMoved(lead: string, moved: DecisionLog['entries'], log: DecisionLog, read: ReadonlyMap<string, MarkState>): boolean {
    const last = archive(lead).at(-1)
    const write = archiveMove(last?.part, moved, { next: log.next, project: log.project, read, sid: lead })
    if (write.newest !== undefined && last !== undefined && !savePart(lead, last.n, write.newest)) return false
    return write.added === undefined || savePart(lead, (last?.n ?? 0) + 1, write.added)
  }

  // A lead's log, its archive and the owner's marks on them, as the mod's rules take them.
  function marked(lead: string) {
    const log = decisions(lead)
    if ('error' in log) return log
    const file = marks(lead)
    if ('error' in file) return file
    const parts = readParts(lead)
    const logs = withArchive(lead, '', log.value, parts)
    const known = new Set(logs.flatMap(one => one.log.entries.map(({ id, at }) => markKey(lead, id, at))))
    return { value: { logs, file: file.value, known, parts } }
  }

  // Each part that holds an entry just marked loses what the owner read; a failed write changes nothing.
  function pruneParts(lead: string, parts: readonly { n: number; part: ArchivePart }[], keys: ReadonlySet<string>, file: MarksFile): void {
    const read = mergeMarks([file], Date.now())
    for (const { n, part } of parts) {
      if (!part.entries.some(({ id, at }) => keys.has(markKey(lead, id, at)))) continue
      const pruned = pruneArchive(part, read, lead)
      if (pruned !== part && !savePart(lead, n, pruned)) files.error('lead archive prune', undefined)
    }
  }

  function review(lead: string): Checked<{ logs: ReadLog[]; states: ReadonlyMap<string, MarkState> }> {
    const now = marked(lead)
    if ('error' in now) return now
    const { logs, file } = now.value
    return { value: { logs, states: withLeadFlags(mergeMarks(file ? [file] : [], Date.now()), logs, lead) } }
  }

  function toReview(lead: string): Checked<ReturnType<typeof markAllSet>> {
    const now = review(lead)
    if ('error' in now) return now
    const { logs, states } = now.value
    return { value: markAllSet(reviewCards(logs, lead, states, new Set(), []).cards) }
  }

  // With `isBulk` nothing is written when the cap would push out a mark that still counts.
  function mark(lead: string, state: MarkState, entries: readonly { id: string; at: number }[], isBulk = false): Checked<true> {
    const now = marked(lead)
    if ('error' in now) return now
    const { logs, file, known, parts } = now.value
    const keys = new Set(entries.map(({ id, at }) => markKey(lead, id, at)))
    if (keys.size === 0 || ![...keys].every(key => known.has(key))) return { error: LEAD_REFUSALS.entry }
    const at = Date.now()
    const added = entries.map(entry => ({ log: lead, id: entry.id, entryAt: entry.at, state, at }))
    const next = addMarks(file, added, known, [], at, leadFlagKeys(logs, lead))
    if (isBulk && dropsLiveMark(file, next, [], known, keys, at)) return { error: LEAD_REFUSALS.marksFull }
    const text = serializeMarks(next)
    if ('error' in text) return { error: LEAD_REFUSALS.marksFull }
    if (!save(lead, 'marks', next)) return { error: LEAD_REFUSALS.unwritten }
    pruneParts(lead, parts, keys, next)
    return { value: true }
  }

  function markAllRead(lead: string, hash: string): Checked<true> {
    const set = toReview(lead)
    if ('error' in set) return set
    if (set.value.n === 0 || set.value.hash !== hash) return { error: LEAD_REFUSALS.changed }
    return mark(lead, 'read', set.value.rows.map(({ entry }) => entry), true)
  }

  // --- the autonomy level ---

  function autonomy(lead: string): Autonomy {
    const found = unwritten.has(lead) ? undefined : load<Autonomy>(lead, 'autonomy', held(isAutonomy))
    return found === undefined || found === 'unusable' ? { kind: 'autonomy', v: 1, level: 1, setAt: 0, source: 'pane' } : found
  }

  // A level that cannot be written takes the file with it where that can be done, so the one before never comes back.
  function saveLevel(lead: string, next: Autonomy): boolean {
    const isSaved = save(lead, 'autonomy', next)
    if (isSaved) {
      unwritten.delete(lead)
      return true
    }
    unwritten.add(lead)
    try {
      rmSync(pathOf(lead, 'autonomy'), { force: true })
    } catch (problem) {
      files.error('lead autonomy', problem)
    }
    return false
  }

  function setAutonomy(lead: string, level: unknown, goal = '', guest?: string): Checked<Autonomy & { previousLevel: Level }> {
    if (!isLevel(level)) return { error: LEAD_REFUSALS.level }
    const kept = goalFor(level, goal)
    if ('error' in kept) return kept
    const clean = kept.value
    const previousLevel = autonomy(lead).level
    const isLower = level === 1 || level < previousLevel
    const entry = guest !== undefined ? guestEntry(level, guest) : ownerEntry(level)
    // A lower level is never held up by the log, and is logged also when its file cannot be written. Anything else needs its entry.
    const logged = append(lead, entry, isLower ? level : previousLevel, true)
    if ('error' in logged) {
      if (!isLower) return { error: LEVEL_REPLIES.notLogged }
      files.error('lead level entry', undefined)
    }
    const setBy = 'value' in logged ? { entry: { id: logged.value.entry.id, at: logged.value.entry.at } } : {}
    const next: Autonomy = { kind: 'autonomy', v: 1, level, setAt: Date.now(), ...(clean ? { goal: clean } : {}), source: 'owner', ...setBy, ...(guest === undefined ? {} : { guest }) }
    if (!saveLevel(lead, next)) return { error: 'error' in logged && existsSync(pathOf(lead, 'autonomy')) ? LEAD_REFUSALS.levelUnkept : LEAD_REFUSALS.levelUnwritten }
    return { value: { ...next, previousLevel } }
  }

  // brigade-panel C4: a level above 1 stays only while the log's last word on it is the entry that set it.
  // With a log that cannot be read it is 1 for this run, and its file stays for the next.
  function checkLevel(lead: string): void {
    if (load<Autonomy>(lead, 'autonomy', held(isAutonomy)) === 'unusable') unwritten.add(lead)
    const { level, entry } = autonomy(lead)
    if (level === 1) return
    const read = decisions(lead)
    if ('error' in read) {
      unwritten.add(lead)
      return
    }
    const log = read.value ?? emptyLog(null)
    if (standsInLog(log, level, entry)) return
    saveLevel(lead, { kind: 'autonomy', v: 1, level: 1, setAt: Date.now(), source: 'pane' })
    if (!endsAtManual(log) && 'error' in append(lead, paneEntry('reload'), 1, true)) files.error('lead reset entry', undefined)
  }

  const callersBut = (caller: Caller, lead: string) => (callers.get(lead) ?? []).filter(one => one !== caller)

  function seen(caller: Caller, lead: string): void {
    if (!deliversIntoChat(caller)) return
    callers.set(lead, [...callersBut(caller, lead), caller])
  }

  function release(caller: Caller): void {
    for (const lead of [...callers.keys()]) {
      const others = callersBut(caller, lead)
      if (others.length > 0) callers.set(lead, others)
      else callers.delete(lead)
    }
  }

  mkdirSync(home, { recursive: true })
  for (const lead of readdirSync(home)) if (SESSION_ID.test(lead)) checkLevel(lead)

  return { all, noteHost, live: () => listed([...callers.keys()]), callerOf: lead => callers.get(lead)?.at(-1), roster, setRoster, ticks, toggleTodo, decisions, logDecision, marks, mark: (lead, state, entries) => mark(lead, state, entries), review, toReview, markAllRead, autonomy, setAutonomy, meta, seen, release }
}
