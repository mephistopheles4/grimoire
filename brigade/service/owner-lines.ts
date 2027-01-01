// The lines the owner presses on the Brigade page in a browser, and what a person writes to a Codex or an Antigravity lead there (C264, C266), on their way into the chat of a lead in the
// Antigravity or the Codex app (brigade-panel C129). Nothing outside such an app writes in its chat, so the panel
// beside the chat fetches each line and says what came of it. A Claude Code lead's go through its seat (./seats.ts).
// They are in memory alone.

import { setTimeout as sleep } from 'node:timers/promises'
import type { WakeOutcome } from './wakes.ts'

/** How long a line waits for a page beside the chat to fetch it. After that it is withdrawn, so it never comes late. */
export const UNFETCHED_MS = 5000
/** How long the press waits in all. It is less than the browser page waits for an answer. */
const ANSWER_MS = 25_000

/** What came of a line: what the app said of it, or `unheard` when nothing beside the chat took it. */
export type LineOutcome = Exclude<WakeOutcome, 'deferred'> | 'unheard'

export type OwnerLines = {
  /** With `guest`, someone who joined the phone room pressed it, by name. */
  give(lead: string, text: string, guest?: string, signal?: AbortSignal): Promise<LineOutcome>
  /** The oldest line that no page has fetched, which then counts as fetched. */
  next(lead: string): { id: string; text: string; guest?: string } | undefined
  /** Calls `then` when a line comes for the lead. Answers what ends that. */
  onLine(lead: string, then: () => void): () => void
  /** What the app said of a line. A `deferred` one was not sent, and is offered again. */
  sent(lead: string, id: string, how: WakeOutcome): void
}

type Line = { id: string; lead: string; text: string; guest?: string; isFetched: boolean; settle: (how: LineOutcome) => void }

export function openOwnerLines(): OwnerLines {
  const lines = new Map<string, Line>()
  const waiting = new Set<{ lead: string; then: () => void }>()
  let count = 0

  const tell = (lead: string) => {
    for (const one of [...waiting]) if (one.lead === lead) one.then()
  }

  return {
    give: (lead, text, guest, signal) =>
      new Promise(resolve => {
        const id = `o${++count}`
        const over = new AbortController()
        const line: Line = {
          id, lead, text, ...(guest === undefined ? {} : { guest }), isFetched: false,
          settle: how => {
            lines.delete(id)
            over.abort()
            resolve(how)
          },
        }
        lines.set(id, line)
        // One whose page was sent away before the app fetched it never goes in.
        const withdraw = () => { if (!line.isFetched) line.settle('unheard') }
        if (signal?.aborted) return withdraw()
        signal?.addEventListener('abort', withdraw, { once: true, signal: over.signal })
        const giveUp = (isLast: boolean) => () => {
          if (!line.isFetched) line.settle('unheard')
          else if (isLast) line.settle('silent')
        }
        const isOver = () => {}
        sleep(UNFETCHED_MS, undefined, { ref: false, signal: over.signal }).then(giveUp(false), isOver)
        sleep(ANSWER_MS, undefined, { ref: false, signal: over.signal }).then(giveUp(true), isOver)
        tell(lead)
      }),
    next(lead) {
      const line = [...lines.values()].find(one => one.lead === lead && !one.isFetched)
      if (!line) return undefined
      line.isFetched = true
      return { id: line.id, text: line.text, ...(line.guest === undefined ? {} : { guest: line.guest }) }
    },
    onLine(lead, then) {
      const one = { lead, then }
      waiting.add(one)
      return () => void waiting.delete(one)
    },
    sent(lead, id, how) {
      const line = lines.get(id)
      if (line?.lead !== lead || !line.isFetched) return
      if (how !== 'deferred') return line.settle(how)
      line.isFetched = false
      tell(lead)
    },
  }
}
