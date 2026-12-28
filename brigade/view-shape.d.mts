// The types of view-shape.mjs, for the mod's TypeScript and the plugin's
// strict validation, which reads no JavaScript (docs/adr/0077-the-snapshot-shape-lives-in-code-and-changes-by-major.md).

export type Audience = 'page' | 'lead'
export type Section = 'cards' | 'todos' | 'requests' | 'ownerList' | 'pullRequests' | 'decisions' | 'usage' | 'leftovers' | 'rejoins'
export type Tab = 'sessions' | 'pullRequests' | 'decisions' | 'usage'
export type Omitted = { at: string; kept: number; total: number; why: 'cap' | 'page' | 'audience' | 'unavailable' }
export type ViewHeader = {
  schema: string
  epoch: string
  version: number
  lead: string
  audience: Audience
  builtAt: number
  omitted: Omitted[]
  errors: { [tab in Tab]?: string }
}
export type MemberAct = 'stop' | 'take_over' | 'open' | 'terminal' | 'take_back'
export type ViewActivity = { label: string; since: number }
export type ViewMember = { id: string; name: string; harness: string; repository?: string; issue?: string; state: string; isLive: boolean; leadGone?: boolean; acts: MemberAct[]; wrote?: string; now?: ViewActivity; stage?: string; inTerminal?: number; inVoiceRoom?: boolean }
export type ViewGraph = { used?: number; full?: number; warmUntil?: number; burn?: number[]; burnByTurn?: boolean; burnExcludesSubagents?: boolean }
export type ViewSession = { state: string; name: string }
export type ViewCache = { kind: string; at?: number; tokens?: number; windowMs?: number }
export type ViewMeter = { at: number; window?: number; burn?: number[]; context?: number[]; compactAt?: number }
export type ViewReport = { line: string; at: string }
export type ViewPull = { number: string; state: string; repo?: string }
export type ViewRow = { number: string; state: string; title?: string; url?: string; review?: string; cardTitle: string; counts?: string; repo?: string; age?: string; below?: string }
export type ViewRows = { [state in 'open' | 'draft' | 'merged' | 'closed']: (ViewRow & { stack?: ViewRow[] })[] } & { unavailable?: boolean }
export type ViewCard = {
  title: string
  work: string
  settings?: string
  status?: string
  word?: string
  group?: string
  since?: number
  waitsOnLead?: boolean
  waitsOn?: string
  pulls?: ViewPull[]
  quickAction?: { action: string; label: string; line: string; quickDigest: string }
  member?: ViewMember
  graph?: ViewGraph
  session?: ViewSession
  model?: string
  cache?: ViewCache
  meter?: ViewMeter
  report?: ViewReport
  canOpen?: boolean
}
export type ViewTodo = { id: string; text: string; session?: string; label?: string; url?: string; isDone: boolean; tickedAt?: number }
export type ViewAsked = { id: string; member: string; name: string; kind: string; title: string; input?: string; fullLength: number; detailLoaded?: boolean; firstSeenAt?: number; canAllow: boolean }
export type ViewRequest = ViewAsked & { options: string[] }
export type ViewOwnerEntry = ViewAsked & { lines: number; why: string; at: number; note?: string; isCut: boolean; isKept: boolean }
export type ViewEntry = {
  key: string
  id: string
  at: number
  level: number
  levelName?: string
  mark?: string
  source: string
  waiting: boolean
  work: string
  question: string
  options: string[]
  pick: string
  why: string
  undo: string
  revisit: string
  answers: string
  flag?: string
  answeredBy?: { id: string; pick: string }
}
export type ViewDecisions = {
  toReview: { entry: ViewEntry; answer?: ViewEntry; place: number } | null
  flagged: ViewEntry[]
  history: ViewEntry[]
  hasMoreHistory: boolean
  counts: { toReview: number; toReviewInAll: number; history: number; unread?: number; flagged?: number; flaggedInAll?: number; inAll?: number; cleared?: number; clearable?: number }
  levelSource?: string
  markAllDigest: string
  markAllCount: number
}
export type ViewLimit = { percent: number; resetsAt?: number }
export type ViewPlan = { key?: string; harness: string; name: string; isOpen: boolean; readAt: number; hours?: ViewLimit; week?: ViewLimit }
export type ViewLeftover = { member: string; name: string; repository: string; branch: string; state: string; endedAt: number }
export type ViewRejoin = { id: string; member: string; name: string; openedAt: number; expiresAt: number; app: string; conversation: boolean; inWorktree: boolean }
/** An open pull request as the watch's rules read it: `formOf` in prs.ts makes it. It has no title, login or review text. */
export type ViewWatched = { number: number; head: string; base?: { name: string; tip: string }; behind: boolean; stands: string[]; unknown: string[]; reviews: { id: string; kind: string }[] }
/**
 * What the service's last full pass read of this lead's open pull requests. `at` is when that pass started, and 0 while none
 * has. `isOwn` marks the repository of the lead's folder, and `unread` has the numbers that could not be read whole.
 * `dismissed` has the titles of the cards the owner dismissed on the Brigade page, of which no note tells (GRIM-733).
 */
export type ViewWatch = { at: number; repos: { repo: string; isOwn?: boolean; prs: ViewWatched[]; unread: number[] }[]; dismissed?: string[] }
export type ViewSections = {
  autonomy: { level: 1 | 2 | 3; setAt: number; goal?: string; /** Who joined the phone room and set it, by name. */ guest?: string }
  cards: ViewCard[]
  todos: ViewTodo[]
  requests: ViewRequest[]
  ownerList: ViewOwnerEntry[]
  pullRequests: ViewRows
  decisions: ViewDecisions | null
  usage: ViewPlan[]
  leftovers?: ViewLeftover[]
  rejoins?: ViewRejoin[]
  watch?: ViewWatch
}
export type View = { header: ViewHeader } & ViewSections

export const VIEW_SCHEMA: string
export const VIEW_CAPS: Readonly<Record<Audience, number>>
export const OTHER_VERSION: string
export const SECTION_TABS: Readonly<Record<Section, Tab>>
export function emptySection<S extends Section>(section: S): ViewSections[S]
/** What keeps a field, or throws its place. */
export type Check = (value: unknown, at: string) => unknown
export const checks: { TEXT: Check; NUMBER: Check; FLAG: Check; maybe(check: Check): Check; list(check: Check): Check; shape(fields: { readonly [name: string]: Check }): Check; tried(check: Check, value: unknown, at: string): { kept?: unknown; field?: string } }
export function checkView(value: unknown): { view: View; failed: string[]; field?: undefined } | { view?: undefined; failed?: undefined; field: string }
