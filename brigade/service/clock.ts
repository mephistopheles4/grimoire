// The time and the waits that the shim and the launcher take, so that a test can hand them its own.

import { setTimeout as wait } from 'node:timers/promises'

export type Clock = { now: () => number; sleep: <T>(ms: number, value?: T, options?: { ref?: boolean }) => Promise<T> }

/** The computer's own. Each call looks both up again, because a test may replace either. */
export const CLOCK: Clock = { now: () => Date.now(), sleep: <T>(ms: number, value?: T, options?: { ref?: boolean }) => wait(ms, value as T, options) }
