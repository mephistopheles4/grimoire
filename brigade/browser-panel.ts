// What the mod tells the Brigade service for the panel in a browser, and what it takes from it
// (docs/spec/0021-brigade-panel-browser.md, S5). The writes are register.tsx's. No runtime import
// from the engine, and erasable syntax, so Node can run it as it is. `askPage` is the one call,
// also for the Incantation page (./voice-page.ts), and `showInPane` the one way into Claude
// Desktop's Browser pane for both pages (spec 0021, S3.6; spec 0028).

import type { EngineInterface } from 'claude-code'
import {
  markKey,
// @ts-ignore TS5097: Node needs the extension.
} from './decisions.ts'
import type { DecisionLog, Level, MarksFile } from './decisions.ts'
import {
  oneLine,
// @ts-ignore TS5097: Node needs the extension.
} from './roster.ts'
import type { GhPr } from './roster.ts'
import {
  browserAnswer,
// @ts-ignore TS5097: Node needs the extension.
} from './start-run.ts'
import type { BrowserAnswer, BrowserInput, LeadState, Press, VoiceInput } from './start-run.ts'
import type { Pair, Roster } from './types'
import {
  prAnswer,
// @ts-ignore TS5097: Node needs the extension.
} from './view.ts'
import type { Moves } from './view.ts'

/** What `/brigade browser` answers the owner, beside the service's own words. */
export const BROWSER_SAYS = {
  elsewhere: 'Type it on the computer: it opens a browser there.',
  notPlaced: (reason: string) => `Brigade pane is open but not shown: ${reason}. No browser was opened.`,
  noFolder: "No browser was opened: this session's Claude config folder was not found.",
  updating: 'The Brigade service is being updated. Try again when no member is running.',
  notSent: (why: string) => `Claude Code did not pass the call on to the Brigade service: ${why}`,
  noAnswer: 'The Brigade service did not answer, so a browser may or may not have opened. Try again.',
  failed: '/brigade browser failed. Try again.',
} as const

export const NOT_CONNECTED = { refused: 'service: the brigade MCP server is not connected; the owner can look in /mcp', next: 'Ask the owner to connect the brigade server in /mcp, then call again.' }

/**
 * One call for a page in a browser. Undefined when it failed on its way or in the service.
 * `$.mcp.call` throws only for a call that never left: one that did answers with `isError`, after a
 * crash or a timeout too (measured on 2.1.336).
 */
export async function askPage($: EngineInterface, engine: { config: string } & ({ browser: BrowserInput } | { voice: VoiceInput })): Promise<BrowserAnswer | { refused: string } | undefined> {
  try {
    const server = await $.mcp.connect('brigade')
    if (!server.isConnected) return NOT_CONNECTED
    return browserAnswer(await $.mcp.call(server.server, 'status', { engine }))
  } catch (err) {
    return { refused: BROWSER_SAYS.notSent(oneLine(String(err instanceof Error ? err.message : err), 200)) }
  }
}

/** The app's own tools: one opens an address in a new tab of the Browser pane, and the other shows that pane. A chat outside Claude Desktop has none. */
export const PANE_TOOL = 'mcp__Claude_Browser__preview_start'
export const SHOW_TOOL = 'mcp__ccd_view__show_pane'

/** Whether the engine lists both of the Browser pane's tools by those exact names. */
export async function hasPane($: EngineInterface): Promise<boolean> {
  try {
    const tools = new Set((await $.tool.list()).map(({ name }) => name))
    return tools.has(PANE_TOOL) && tools.has(SHOW_TOOL)
  } catch {
    return false
  }
}

/** Calls a tool of the app's own, which asks nobody. Answers whether it did what it is for. */
async function callTool($: EngineInterface, call: { tool: string } & Record<string, unknown>): Promise<boolean> {
  const { deny, isError } = (await $.tool.call(call as never)) as { deny?: unknown; isError?: unknown }
  return deny === undefined && isError !== true
}

/** Opens a one-time link in a new tab of the Browser pane, and shows the pane. False when one of the two refused: a page that nobody sees is none. The link is kept nowhere. */
export async function showInPane($: EngineInterface, link: string): Promise<boolean> {
  try {
    return (await callTool($, { tool: PANE_TOOL, url: link })) && (await callTool($, { tool: SHOW_TOOL, pane: 'preview' }))
  } catch {
    return false
  }
}

/** Whether `/brigade`'s args ask for the panel in a browser. Any other text opens the pane, as it did before. */
export const isBrowserCommand = (args: unknown): boolean => typeof args === 'string' && args.trim().toLowerCase() === 'browser'

/** The owner typed it at the prompt of this machine. Through Remote Control it would leave a signed-in page where nobody is. */
export const isTypedHere = (origin: unknown): boolean => (origin as { kind?: unknown } | null | undefined)?.kind === 'composer'

const isWhole = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v)
const isEntry = (v: unknown) => typeof (v as { id?: unknown } | null)?.id === 'string' && isWhole((v as { at?: unknown }).at)

/** The id of a press, whatever else it holds. */
export const pressId = (v: unknown): string | undefined => {
  const id = (v as { id?: unknown } | null | undefined)?.id
  return typeof id === 'string' && /^[0-9a-f]{32}$/.test(id) ? id : undefined
}

/** A press as the service hands it on, or undefined for one that this mod does not know. What it holds beside that is left. */
export function checkPress(v: unknown): Press | undefined {
  const { act, level, goal, state, entries, digest, todo, isTicked } = (v ?? {}) as Record<string, unknown>
  const isOne =
    (act === 'level' && [1, 2, 3].includes(level as number) && (goal === undefined || typeof goal === 'string')) ||
    (act === 'mark' && ['read', 'flagged', 'unflagged'].includes(state as string) && Array.isArray(entries) && entries.length > 0 && entries.every(isEntry)) ||
    (act === 'mark_all' && typeof digest === 'string') ||
    (act === 'tick' && typeof todo === 'string' && typeof isTicked === 'boolean')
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
