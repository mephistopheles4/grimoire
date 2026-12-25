// The routine rule (GRIM-403, GRIM-425), one copy for the mod and the service: what counts as routine, and when what
// waits may wake the lead. A routine line waits for the lead's next turn, a line that wakes the lead, or QUIET_MAX_MS;
// any other line wakes the lead. The mod's lead relay (lead-relay.ts), the service's lead inbox (service/lead-inbox.ts) and
// the service's wake notes for the Codex and Antigravity pages (service/wakes.ts) all hold to it. Plain TypeScript with
// no engine import, so Node runs it.

/** The longest a routine line waits before it wakes the lead. */
export const QUIET_MAX_MS = 15 * 60 * 1000

/**
 * The routine kinds of a member's words to its lead, a closed list. A message the same as one the member sent this lead
 * in the last hour that went out is a repeat, routine too (service/lead-inbox.ts). A lead's message is never routine.
 */
export const ROUTINE = {
  /** The whole answer head-chef's check asks a waiting member for. */
  moving: (text: string) => /^moving\.?$/i.test(text.trim()),
  /** A progress line: its first line begins so. */
  progress: (text: string) => text.startsWith('PROGRESS:'),
} as const

/**
 * How long what waits holds before it may wake the lead: 0 when it may now, because one line is not routine (undefined)
 * or a routine one, given by when it came, has waited QUIET_MAX_MS; else the time until the first routine line is due.
 * Nothing waiting gives Infinity.
 */
export function routineLeft(waiting: readonly (number | undefined)[], now: number, max = QUIET_MAX_MS): number {
  if (waiting.length === 0) return Infinity
  if (waiting.some(at => at === undefined)) return 0
  return Math.max(0, Math.min(...(waiting as number[])) + max - now)
}
