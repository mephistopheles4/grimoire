// The types of view-model.mjs, for the mod's TypeScript and the plugin's
// strict validation, which reads no JavaScript (docs/spec/0032-brigade-shared-view.md, S3.1).

export type StatusLook = { glyph: string; word: string; color: string; cls: string; group: 'working' | 'finished' }
export type Surface = 'desktop' | 'terminal' | 'panel'
export type Level = 1 | 2 | 3
export type Shown = { word?: string; group?: string; settings?: unknown; member?: { state?: string }; since?: unknown }
export type Look = { word: string | undefined; group: string | undefined }

export const STATUS: ReadonlyMap<string, StatusLook>
export function statusOf(status: unknown): StatusLook | undefined
export function lookOf(card: Shown): Look
export const SESSION_GROUPS: ReadonlyMap<string, string>
export function canDismiss(word: string | undefined, surface: Surface): boolean
export function isBack(was: Shown, now: Shown): boolean
export const LEVEL_NAMES: Readonly<Record<Level, string>>
export const LEVEL_LINES: Readonly<Record<Level, string>>
export const AHEAD_MS: number
export function lasting(ms: number): string
export function ageText(since: unknown, now: number): string | undefined
export function resetsIn(at: number | undefined, now: number, form?: { short?: boolean }): string | undefined
