// The one start that a press on Start listening asked of a Claude Code chat, and how far its mod says it has got (incantation
// C199). The press itself is kept here too: the chat's mod takes it once, and asks again before its mic opens whether it still
// stands (C202). In memory alone and in no log. It starts nothing: the chat does.

import { START_MS } from '../mic-view.ts'
import type { StepReport } from '../start-steps.ts'

/**
 * What a page is told. `asked`: no word from the chat yet. `silent`: none for as long as a press counts. `lost`: the chat's
 * connection ended, and the command may still wait there. `isOpening`, with the last two that a mod or its connection ends: the
 * listener's command had gone through. `isDirect`: the press opens the mic, and the chat gets ready behind it. `isOpen`: that
 * mic is open, or was when the start failed. `why`: a fixed key for a failure, which the page has a sentence for. `canCancel`: the
 * press can be taken back, which it cannot once a chat with an older mod is at it.
 */
export type StartShown = { step: 'asked' | StepReport['is'] | 'silent' | 'lost'; at: number; chat: string; isOpening?: true; isDirect?: true; isOpen?: true; why?: string; canCancel?: true }

/** How long a start that came to nothing is shown. */
const OVER_MS = 5 * 60_000
const STEPS: readonly unknown[] = ['taken', 'busy', 'asking', 'starting', 'opening', 'ready', 'failed'] satisfies StepReport['is'][]
const WHY = /^[a-z]{1,12}(?:-[a-z]{1,12})?$/

export type Starting = {
  /** A press for a chat. One whose mod cannot tell its steps is not followed, and ends what was. `phone`: the joined phone that pressed. */
  pressed(chat: string, at: number, canTell: boolean, phone?: string): void
  /** Whether the press of that time, for that chat, still stands. With `take` the connection takes it, as one can, once, and only while the press counts; without, only the one that took it is told so. */
  stands(connection: string, asked: { session: string; at: unknown; take?: unknown }): boolean
  /** Takes the press back, and the start that it asked for. Answers the chat of it. */
  withdraw(): string | undefined
  /** The joined phone that the press came from. */
  phone(): string | undefined
  /** What a mod says. Anything but a step of this press by its own chat changes nothing. Answers whether it changed something. */
  told(connection: string, report: unknown): boolean
  left(connection: string): boolean
  /** Voice came on. A start whose press opens the mic goes on until its chat is ready; any other is over. */
  voiceCameOn(): void
  over(): void
  now(): StartShown | undefined
}

type Start = { chat: string; at: number; step?: StepReport['is'] | 'lost'; connection?: string; endedAt?: number; isOpening?: true; isDirect?: true; isOpen?: true; why?: string }

export function openStarting(clock: () => number = Date.now): Starting {
  let start: Start | undefined
  let press: { chat: string; at: number; phone?: string; isTaken?: true; by?: string } | undefined

  const end = (is: 'failed' | 'lost', { chat, at, step, isDirect, isOpen }: Start, why?: string): Start =>
    ({ chat, at, step: is, endedAt: clock(), ...(step === 'starting' && { isOpening: true }), ...(isDirect && { isDirect }), ...(isOpen && { isOpen }), ...(why !== undefined && { why }) })

  return {
    pressed(chat, at, canTell, phone) {
      press = { chat, at, ...(phone !== undefined && { phone }) }
      start = canTell ? { chat, at } : undefined
    },
    stands(connection, { session, at, take }) {
      if (press === undefined || press.chat !== session || press.at !== at) return false
      if (take !== true) {
        // After a reload the chat comes on a new connection.
        if (press.isTaken) press.by ??= connection
        return press.by === connection
      }
      if (press.isTaken || clock() - press.at > START_MS) return false
      press.isTaken = true
      press.by = connection
      return true
    },
    withdraw() {
      const chat = press?.chat
      press = start = undefined
      return chat
    },
    phone: () => press?.phone,
    told(connection, report) {
      const { session, at, is, isOpen, why } = (report ?? {}) as Partial<StepReport>
      if (start === undefined || session !== start.chat || at !== start.at || !STEPS.includes(is)) return false
      // Two windows can hold the chat, and one of them took the press. After a lost connection it comes on a new one.
      if (start.step === 'failed' || (start.connection !== undefined && start.connection !== connection)) return false
      if (is === 'failed') {
        start = end(is, start, typeof why === 'string' && WHY.test(why) ? why : undefined)
        press = undefined
      } else if (is === 'ready') start = undefined
      else start = { chat: start.chat, at: start.at, connection, step: is as StepReport['is'], ...((is === 'opening' || isOpen === true) && { isDirect: true }), ...(isOpen === true && { isOpen }) }
      return true
    },
    left(connection) {
      if (press?.by === connection) delete press.by
      if (start === undefined || start.connection !== connection) return false
      start = end('lost', start)
      return true
    },
    voiceCameOn() {
      // A chat that reloads with its mic open is there again in a moment.
      if (!start?.isDirect || (start.endedAt !== undefined && !(start.step === 'lost' && start.isOpen))) start = undefined
    },
    over() {
      start = undefined
    },
    now() {
      if (start === undefined) return undefined
      const { chat, at, step, isOpening, isDirect, isOpen, why } = start
      const isSilent = step === undefined && clock() - at >= START_MS
      const endedAt = start.endedAt ?? (isSilent ? at + START_MS : undefined)
      if (endedAt !== undefined && clock() - endedAt >= OVER_MS) return (start = undefined)
      return { chat, at, step: step ?? (isSilent ? 'silent' : 'asked'), ...(isOpening && { isOpening }), ...(isDirect && { isDirect }), ...(isOpen && { isOpen }), ...(why !== undefined && { why }), ...(endedAt === undefined && (step === undefined || press?.isTaken) && { canCancel: true as const }) }
    },
  }
}
