// What the mod tells the Brigade service for the panel in a browser, and what it takes from it
// (docs/spec/0021-brigade-panel-browser.md, S5). The calls and the writes are register.tsx's. No
// engine import, and erasable syntax, so Node can run it as it is.

import {
  markKey, MAX_ENTRIES,
// @ts-expect-error TS5097: Node needs the extension.
} from './decisions.ts'
import type { DecisionLog, Level, MarksFile } from './decisions.ts'
import {
  oneLine,
// @ts-expect-error TS5097: Node needs the extension.
} from './roster.ts'
import type { GhPr } from './roster.ts'
import type { LeadState, Press } from './start-run.ts'
import type { Pair, Roster } from './types'
import {
  prAnswer,
// @ts-expect-error TS5097: Node needs the extension.
} from './view.ts'
import type { Moves } from './view.ts'

/** The tool that the mod's calls use, as a model names it. */
export const STATUS_NAME = 'mcp__plugin_grimoire_brigade__status'
export const STATUS_DENIED = 'status refused: engine: only the Brigade mod sends it. Call it with no input, or with a request.'

/** What `/brigade browser` answers the owner, beside the service's own words. */
export const BROWSER_SAYS = {
  elsewhere: 'Type it on the computer: it opens a browser there.',
  notPlaced: (reason: string) => `Brigade pane is open but not shown: ${reason}. No browser was opened.`,
  noFolder: "No browser was opened: this session's Claude config folder was not found.",
  updating: 'The Brigade service is being updated. Try again when no member is running.',
  noAnswer: 'The Brigade service did not answer, so a browser may or may not have opened. Try again.',
  failed: '/brigade browser failed. Try again.',
} as const

/** Whether `/brigade`'s args ask for the panel in a browser. Any other text opens the pane, as it did before. */
export const isBrowserCommand = (args: unknown): boolean => typeof args === 'string' && args.trim().toLowerCase() === 'browser'

/** The owner typed it at the prompt of this machine. Through Remote Control it would leave a signed-in page where nobody is. */
export const isTypedHere = (origin: unknown): boolean => (origin as { kind?: unknown } | null | undefined)?.kind === 'composer'

const holds = (v: unknown, ...keys: string[]): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && Object.keys(v).length === keys.length && keys.every(key => Object.hasOwn(v, key))
const isWhole = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v)
const isEntry = (v: unknown) => holds(v, 'id', 'at') && typeof v.id === 'string' && isWhole(v.at)

/** The id of a press, whatever else it holds. */
export const pressId = (v: unknown): string | undefined => {
  const id = (v as { id?: unknown } | null | undefined)?.id
  return typeof id === 'string' && /^[0-9a-f]{32}$/.test(id) ? id : undefined
}

/** A press as the service hands it on, or undefined for anything that is not one of the four acts. */
export function checkPress(v: unknown): Press | undefined {
  const isOne =
    (holds(v, 'id', 'act', 'level') && v.act === 'level' && (v.level === 1 || v.level === 2)) ||
    (holds(v, 'id', 'act', 'state', 'entries') && v.act === 'mark' && ['read', 'flagged', 'unflagged'].includes(v.state as string) &&
      Array.isArray(v.entries) && v.entries.length > 0 && v.entries.length <= MAX_ENTRIES && v.entries.every(isEntry)) ||
    (holds(v, 'id', 'act', 'digest') && v.act === 'mark_all' && typeof v.digest === 'string') ||
    (holds(v, 'id', 'act', 'todo', 'isTicked') && v.act === 'tick' && typeof v.todo === 'string' && typeof v.isTicked === 'boolean')
  return isOne ? (v as Press) : undefined
}

/** What the pane knows, as register.tsx holds it. */
export type PaneNow = {
  sid: string
  name: string | undefined
  /** Undefined when the roster's file could not be read. */
  roster: Roster | undefined
  ticking: readonly Pair[]
  done: readonly string[]
  level: { level: Level; at: number | undefined; goal: string | undefined }
  /** The entries the pane draws, null with no log, and undefined when the file could not be read. */
  log: DecisionLog | null | undefined
  marks: readonly MarksFile[]
  moves: Moves
  base: ReadonlyMap<number, GhPr>
  named: ReadonlyMap<string, ReadonlyMap<number, GhPr>>
  pinned: string | undefined
  isDown: boolean
}

/** That, as the service gets it: only what is about a card, a to-do or an entry that the pane has now. */
export function stateOf(pane: PaneNow): LeadState {
  const { roster, log, level } = pane
  const todos = new Set(roster?.todos.map(({ id }) => id))
  const entries = new Set(log?.entries.map(({ id, at }) => markKey(pane.sid, id, at)))
  const rows = (cards: Roster['cards']) => [...new Set(cards.flatMap(card => prAnswer(card, pane.base, pane.named) ?? []))]
  const cards = roster?.cards ?? []
  return {
    name: oneLine(pane.name ?? '', 80),
    ...(roster === undefined ? {} : { roster }),
    ticks: { ticking: pane.ticking.filter(({ name }) => todos.has(name)), done: pane.done.filter(id => todos.has(id)) },
    level: { level: level.level, setAt: isWhole(level.at) && level.at >= 0 ? level.at : 0, ...(level.goal === undefined ? {} : { goal: level.goal }) },
    ...(log === undefined ? {} : { log: log && { ...log, project: null } }),
    marks: { kind: 'marks', v: 1, marks: pane.marks.flatMap(file => file.marks).filter(mark => entries.has(markKey(mark.log, mark.id, mark.entryAt))) },
    moves: [...pane.moves].filter(([title]) => cards.some(card => card.title === title)).map(([name, value]) => ({ name, value })),
    pulls: {
      base: rows(cards.filter(card => card.repo === undefined)),
      named: rows(cards.filter(card => card.repo !== undefined)),
      ...(pane.pinned === undefined ? {} : { pinned: pane.pinned }),
      isDown: pane.isDown,
    },
  }
}
