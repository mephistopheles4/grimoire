// The types of view-model.mjs, for the mod's TypeScript and the plugin's
// strict validation, which reads no JavaScript (brigade-panel C40).

export type StatusLook = { glyph: string; word: string; color: string; cls: string; group: 'working' | 'finished' }
export type Surface = 'desktop' | 'terminal' | 'panel'
export type Level = 1 | 2 | 3
export type Shown = { word?: string; since?: unknown }
export type LookInput = { status: unknown; state?: string; move?: string; isCard: boolean }
export type Look = { word: string | undefined; group: string | undefined }

export const STATUS: ReadonlyMap<string, StatusLook>
export function statusOf(status: unknown): StatusLook | undefined
export function cardLook(input: LookInput): Look
/** The state and word of a member that the owner has in a terminal of their own. */
export const IN_TERMINAL: 'in terminal'
/** How a settings line goes on for a resumed member that is not on the model or effort it started on. */
export const STARTED_ON: '(started on'
export function isOffStart(settings: unknown): boolean
export function openingAsks(member: { name: string; state: string; isLive: boolean }): string | undefined
export function takingBackAsks(member: { name: string }): string
export const SESSION_GROUPS: ReadonlyMap<string, string>
export function canDismiss(word: string | undefined, surface: Surface): boolean
export function isBack(was: Shown, now: Shown): boolean
export const LEVEL_NAMES: Readonly<Record<Level, string>>
export const LEVEL_LINES: Readonly<Record<Level, string>>
export const AHEAD_MS: number
export function lasting(ms: number): string
export function ageText(since: unknown, now: number): string | undefined
export function elapsedText(since: unknown, now: number): string | undefined
export type SessionRow<T> = { item: T; word: string | undefined; group: string | undefined }
export type ShownRow<T> = { item: T; word: string | undefined }
export type SessionsGroup<T> = { key: string; title: string; count: number; hint: string; rows: ShownRow<T>[]; working?: number }
export const SESSION_HINTS: Readonly<Record<'pane' | 'panel', Readonly<Record<string, string>>>>
export function sessionsView<T>(input: { surface: Surface; rows: SessionRow<T>[]; todos?: { done?: boolean; ticked?: boolean }[]; requests?: number; hidden?: number }): { groups: SessionsGroup<T>[]; hidden: number }
export function resetsIn(at: number | undefined, now: number, form?: { short?: boolean }): string | undefined
export function rejoinSays(asked: { id: string; name: string; app: string; conversation: boolean; inWorktree: boolean }, others: number): { title: string; facts: string; warning: string; more: string | undefined; effect: string }
