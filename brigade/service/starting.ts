// The one start that a press on Start listening asked of a Claude Code chat, and how far its mod says it has got (incantation
// C199). In memory alone and in no log. It starts nothing: the chat does.

import { START_MS } from '../mic-view.ts'
import type { StepReport } from '../start-steps.ts'

/** What a page is told. `asked`: no word from the chat yet. `silent`: none for as long as a press counts. `lost`: the chat's connection ended, and the command may still wait there. `isOpening`, with the last two that a mod or its connection ends: the listener's command had gone through. */
export type StartShown = { step: 'asked' | StepReport['is'] | 'silent' | 'lost'; at: number; chat: string; isOpening?: true }

/** How long a start that came to nothing is shown. */
const OVER_MS = 5 * 60_000
const STEPS: readonly unknown[] = ['taken', 'busy', 'asking', 'starting', 'failed'] satisfies StepReport['is'][]

export type Starting = {
  /** A press for a chat whose mod can tell its steps. One whose mod cannot is not followed, and ends what was. */
  pressed(chat: string, at: number, canTell: boolean): void
  /** What a mod says. Anything but a step of this press by its own chat changes nothing. Answers whether it changed something. */
  told(connection: string, report: unknown): boolean
  left(connection: string): boolean
  /** Voice is on. */
  over(): void
  now(): StartShown | undefined
}

export function openStarting(clock: () => number = Date.now): Starting {
  let start: { chat: string; at: number; step?: StepReport['is'] | 'lost'; connection?: string; endedAt?: number; isOpening?: true } | undefined

  const end = (is: 'failed' | 'lost', { chat, at, step }: NonNullable<typeof start>): typeof start =>
    ({ chat, at, step: is, endedAt: clock(), ...(step === 'starting' && { isOpening: true }) })

  return {
    pressed(chat, at, canTell) {
      start = canTell ? { chat, at } : undefined
    },
    told(connection, report) {
      const { session, at, is } = (report ?? {}) as Partial<StepReport>
      if (start === undefined || session !== start.chat || at !== start.at || !STEPS.includes(is)) return false
      // Two windows can hold the chat, and one of them took the press. After a lost connection it comes on a new one.
      if (start.step === 'failed' || (start.connection !== undefined && start.connection !== connection)) return false
      start = is === 'failed' ? end(is, start) : { chat: start.chat, at: start.at, connection, step: is as StepReport['is'] }
      return true
    },
    left(connection) {
      if (start === undefined || start.connection !== connection) return false
      start = end('lost', start)
      return true
    },
    over() {
      start = undefined
    },
    now() {
      if (start === undefined) return undefined
      const { chat, at, step, isOpening } = start
      const isSilent = step === undefined && clock() - at >= START_MS
      const endedAt = start.endedAt ?? (isSilent ? at + START_MS : undefined)
      if (endedAt !== undefined && clock() - endedAt >= OVER_MS) return (start = undefined)
      return { chat, at, step: step ?? (isSilent ? 'silent' : 'asked'), ...(isOpening && { isOpening }) }
    },
  }
}
