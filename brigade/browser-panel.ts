// What the mod reports of its lead to the Brigade service, and the calls for the panel in a browser
// (brigade-panel C31 and C102). The writes are mod/browser.ts's. No runtime import
// from the engine, and erasable syntax, so Node can run it as it is. `askPage` is its call through
// ./service-client.ts, also for the Incantation page (./voice-page.ts), and `showInPane` the one way into Claude
// Desktop's Browser pane for both pages (docs/security/brigade.md, "The Brigade panel in a browser"; incantation C27).

import type { EngineInterface } from 'claude-code'
import {
  markKey,
// @ts-ignore TS5097: Node needs the extension.
} from './decisions.ts'
import type { ArchivePart, DecisionLog, Level, MarksFile } from './decisions.ts'
// @ts-ignore TS5097: Node needs the extension.
import { isGuestName } from './messages.ts'
import {
  oneLine,
// @ts-ignore TS5097: Node needs the extension.
} from './roster.ts'
import {
  askStatus,
// @ts-ignore TS5097: Node needs the extension.
} from './service-client.ts'
import {
  keyStepSays,
// @ts-ignore TS5097: Node needs the extension.
} from './owner-waits.ts'
import {
  browserAnswer, isWritten,
// @ts-ignore TS5097: Node needs the extension.
} from './start-run.ts'
import type { BrowserAnswer, BrowserInput, LeadState, Press, VoiceInput } from './start-run.ts'
import type { Pair, Report, Roster } from './types'

/** What `/brigade` and `/brigade browser` answer the owner, beside the service's own words. */
export const BROWSER_SAYS = {
  inChat: 'The lead shows the Brigade page in this chat next. /brigade browser opens it in a browser.',
  inChatAlready: 'The lead was asked for the Brigade page less than a minute ago, so it was not asked again.\nNEXT: Look for the page in this chat, or type /brigade browser to open it in a browser.',
  elsewhere: "Only what a person types opens the page.\nNEXT: Type it on the computer, where it opens a browser, or over Claude's Remote Control, where it answers with a link.",
  unseated: 'That page cannot show this chat yet.\nNEXT: Type /brigade again.',
  noFolder: "No browser was opened: this session's Claude config folder was not found.",
  updating: 'The Brigade service is being updated. Try again when no member is running.',
  tooLarge: "No browser was opened: this lead's roster, log and pull requests are over the panel's 1 MiB.\nNEXT: Ask the lead to take finished cards off its roster, then try again.",
  noAnswer: 'The Brigade service did not answer, so a browser may or may not have opened. Try again.',
  failed: 'The Brigade panel did not open. Try again.',
  notSignedOut: 'The Brigade service did not confirm it, so the kept sign-ins may still count.\nNEXT: Type /brigade browser sign-out again.',
} as const

/** What `/brigade browser` answers when this mod holds no key: the step that brings it back in that state (GRIM-561, C11). */
export const noKeySays = (isCopyOff: boolean): string =>
  `No browser was opened: this session can't show itself in the panel, as the Brigade service gave it no key.\nNEXT: ${keyStepSays(isCopyOff)} Then try again.`

/** A refusal of the service's as the owner reads it, with its next step where it has one. */
export const refusalSays = ({ refused, next }: { refused: string; next?: string }): string => `${refused.replace(/\.$/, '')}.${next === undefined ? '' : `\nNEXT: ${next}`}`

/** One call for a page in a browser. Undefined when it failed on its way or in the service. */
export async function askPage($: EngineInterface, engine: { config: string } & ({ browser: BrowserInput } | { voice: VoiceInput })): Promise<BrowserAnswer | { refused: string; next?: string } | undefined> {
  return browserAnswer(await askStatus($, engine))
}

/** The app's own tools: one opens an address in a new tab of the Browser pane, and the other shows that pane. A chat outside Claude Desktop has none. */
export const PANE_TOOL = 'mcp__Claude_Browser__preview_start'
export const SHOW_TOOL = 'mcp__ccd_view__show_pane'

/** The service offers it only to a chat that draws pages. */
const CHAT_TOOL = 'mcp__plugin_grimoire_brigade__open_brigade'

/** Whether this chat draws the Brigade page, by the tool that shows it. */
export async function drawsPages($: EngineInterface): Promise<boolean> {
  try {
    return (await $.tool.list()).some(({ name }) => name === CHAT_TOOL)
  } catch {
    return false
  }
}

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

/** Whether `/brigade`'s args ask for the panel in a browser. */
export const isBrowserCommand = (args: unknown): boolean => typeof args === 'string' && args.trim().toLowerCase() === 'browser'

/** Whether they ask to end every sign-in that a browser keeps for the page. */
export const isSignOutCommand = (args: unknown): boolean => typeof args === 'string' && /^\s*browser\s+sign-out\s*$/i.test(args)

/** Whether `/brigade`'s args ask how to allow Brigade's own tools. */
export const isAllowCommand = (args: unknown): boolean => typeof args === 'string' && args.trim().toLowerCase() === 'allow'

/** What `/brigade allow` answers: the command for a person to run. Nothing here runs it (GRIM-818). */
export const allowSays = (root: string): string =>
  `To stop the question before each call of a Brigade tool, run this in a terminal of your own:

node "${root}/brigade/allow.mts" add

It covers Claude Code, Codex and Antigravity; add --app=claude-code for this app alone. It shows each rule and what it lets happen with no question, and writes them once you type yes. "remove" in place of "add" takes them out.`

/** The owner typed it over Remote Control: a browser here would leave a signed-in page where nobody is, so they get a link for their phone (GRIM-712). */
export const isTypedAway = (origin: unknown): boolean => (origin as { kind?: unknown } | null | undefined)?.kind === 'bridge'

/** The owner typed it at the prompt of this machine. */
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
  const { act, guest, press } = (v ?? {}) as Record<string, unknown>
  return (act === 'guest' ? isGuestName(guest) && isAct(press) : isAct(v)) ? (v as Press) : undefined
}

function isAct(v: unknown): boolean {
  const { act, level, goal, state, entries, digest, todo, isTicked, line, text } = (v ?? {}) as Record<string, unknown>
  return (
    (act === 'level' && [1, 2, 3].includes(level as number) && (goal === undefined || typeof goal === 'string')) ||
    (act === 'mark' && ['read', 'flagged', 'unflagged'].includes(state as string) && Array.isArray(entries) && entries.length > 0 && entries.every(isEntry)) ||
    (act === 'mark_all' && typeof digest === 'string') ||
    (act === 'tick' && typeof todo === 'string' && typeof isTicked === 'boolean') ||
    (act === 'say' && typeof line === 'string' && /\S/.test(line) && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(line)) ||
    (act === 'write' && isWritten(text))
  )
}

/** What the mod knows, as mod/browser.ts gathers it. */
export type PaneNow = {
  sid: string
  name: string | undefined
  /** Undefined when the roster's file could not be read. */
  roster: Roster | undefined
  ticking: readonly Pair[]
  done: readonly string[]
  level: { level: Level; at: number | undefined; goal: string | undefined; /** The guest who set it. */ guest?: string | undefined }
  /** The entries the page draws, null with no log, and undefined when the file could not be read. */
  log: DecisionLog | null | undefined
  /** The archived entries it draws beside them. */
  archive?: Omit<ArchivePart, 'kind'>
  /** How many more there are, left out until the owner reviews older ones. */
  archiveLeft?: number
  marks: readonly MarksFile[]
  /** What came into the lead's chat from other sessions, the newest last. */
  reports: Report[]
}

/** That, as the service gets it: only what is about a card, a to-do or an entry that the mod has now, and each report it keeps: a card's session can sign with a name of its own. */
export function stateOf(pane: PaneNow): LeadState {
  const { roster, log, archive, level } = pane
  const todos = new Set(roster?.todos.map(({ id }) => id))
  const entries = new Set([...(log?.entries ?? []), ...(archive?.entries ?? [])].map(({ id, at }) => markKey(pane.sid, id, at)))
  return {
    session: pane.sid,
    name: oneLine(pane.name ?? '', 80),
    ...(roster === undefined ? {} : { roster: { cards: roster.cards, todos: roster.todos }, ...(roster.prs && { prs: roster.prs }) }),
    ticks: { ticking: pane.ticking.filter(({ name }) => todos.has(name)), done: pane.done.filter(id => todos.has(id)) },
    level: { level: level.level, setAt: isWhole(level.at) && level.at >= 0 ? level.at : 0, ...(level.goal === undefined ? {} : { goal: level.goal }), ...(level.guest === undefined ? {} : { guest: level.guest }) },
    ...(log === undefined ? {} : { log: log && { ...log, project: null } }),
    ...(archive === undefined ? {} : { archive: { kind: 'archive', v: 1, next: archive.next, project: null, entries: archive.entries } }),
    ...(pane.archiveLeft ? { archiveLeft: pane.archiveLeft } : {}),
    marks: { kind: 'marks', v: 1, marks: pane.marks.flatMap(file => file.marks).filter(mark => entries.has(markKey(mark.log, mark.id, mark.entryAt))) },
    reports: pane.reports,
  }
}
