// The presses on Make lead, and how each stands (GRIM-859). A chat's own mod makes it a lead, by the command that
// the person would type there. A small file, the bell, names the chats that are asked: each mod reads it every 2 seconds, and
// one that finds its own chat asks here, so the file starts nothing by itself. The asks are in memory alone.

import { renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { VoiceInput } from '../start-run.ts'
import type { Caller } from './members.ts'
import type { OpenChats } from './open-chats.ts'

/** `lead-ask.ts` of the mod reads it by this name. */
export const BELL_FILE = 'lead-asks'

/** How an ask stands, as the page says it: the chat was asked, its mod runs the command, no mod came, the command made no lead, or no report of the lead came. */
export type AskState = 'asking' | 'taken' | 'silent' | 'failed' | 'unseen'
type Ask = {
  state: AskState
  args?: string
  /** The connection whose mod took it. */
  by?: string
  /** Its window opens now, so no mod tells of it yet (./new-lead.ts). */
  isComing?: true
  /** That mod said that the command is over and the chat leads. Its report has yet to come. */
  isDone?: true
  timer?: NodeJS.Timeout
  /** Stops hearing of the end of the phone that pressed. */
  unhear?(): void
}

export type LeadAsks = {
  /** Asks the chat to lead, unless it is asked already, and answers how that stands. Undefined when it can't be asked. */
  press(chat: string, from?: { args?: string; signal?: AbortSignal; isComing?: true; silentMs?: number }): AskState | undefined
  /** What a mod's `here` is answered. `lead` comes once for an ask, and only while it stands. */
  here(who: Caller, chat: string, given: NonNullable<VoiceInput['here']>): { lead?: true; args?: string }
  stateOf(chat: string): AskState | undefined
  withdraw(chat: string): void
  close(): void
}

export type LeadAsksOptions = {
  folder: string
  chats: Pick<OpenChats, 'all' | 'onChange'>
  /** Whether the chat leads, by its mod's report. */
  isLeading(chat: string): boolean
  failed(what: string, problem: unknown): void
  /** How long a chat has to answer, and a lead's report to come. Here for the tests. */
  silentMs?: number
  unseenMs?: number
}

export function openLeadAsks({ folder, chats, isLeading, failed, silentMs = 10_000, unseenMs = 30_000 }: LeadAsksOptions): LeadAsks {
  const bell = join(folder, BELL_FILE)
  const asks = new Map<string, Ask>()

  /** Writes who is asked now. False when that failed. The log gets the code alone: a message would hold the path. */
  function ring(): boolean {
    const asked = [...asks].filter(([, { state }]) => state === 'asking').map(([chat]) => `${chat}\n`)
    try {
      if (asked.length === 0) rmSync(bell, { force: true })
      else {
        writeFileSync(`${bell}.tmp`, asked.join(''), { mode: 0o600 })
        renameSync(`${bell}.tmp`, bell)
      }
      return true
    } catch (problem) {
      failed('lead asks', Object.assign(new Error('not written'), { code: (problem as NodeJS.ErrnoException).code }))
      return false
    }
  }

  function settle(ask: Ask): void {
    clearTimeout(ask.timer)
    ask.unhear?.()
    delete ask.unhear
  }

  function move(ask: Ask, state: AskState): void {
    const wasAsking = ask.state === 'asking'
    settle(ask)
    ask.state = state
    if (wasAsking) ring()
  }

  function drop(chat: string, ask: Ask): void {
    settle(ask)
    asks.delete(chat)
    if (ask.state === 'asking') ring()
  }

  const later = (ask: Ask, ms: number, act: () => void) => {
    ask.timer = setTimeout(act, ms)
    ask.timer.unref()
  }

  // A chat that closed, or whose window holds another one now, takes its ask along. One that was taken is of one window alone.
  chats.onChange(() => {
    const open = chats.all()
    for (const [chat, ask] of asks) {
      if (ask.isComing && ask.state === 'asking') continue
      if (!open.some(one => one.chat === chat && (ask.state !== 'taken' || one.who.connection === ask.by))) drop(chat, ask)
    }
  })

  // One left by a service that crashed.
  ring()

  return {
    press(chat, { args, signal, isComing, silentMs: patience = silentMs } = {}) {
      const was = asks.get(chat)
      if (was?.state === 'asking' || was?.state === 'taken') {
        // Pressed at the computer too, so it no longer ends with the phone.
        if (!signal) was.unhear?.()
        return was.state
      }
      if (signal?.aborted) return undefined
      const ask: Ask = { state: 'asking', ...(args !== undefined && { args }), ...(isComing && { isComing }) }
      asks.set(chat, ask)
      if (!ring()) {
        asks.delete(chat)
        return undefined
      }
      later(ask, patience, () => move(ask, 'silent'))
      if (signal) {
        const withdraw = () => drop(chat, ask)
        signal.addEventListener('abort', withdraw, { once: true })
        ask.unhear = () => signal.removeEventListener('abort', withdraw)
      }
      return ask.state
    },
    here(who, chat, { asks: isAsking, asked }) {
      const ask = asks.get(chat)
      if (!ask) return {}
      if (isLeading(chat)) {
        drop(chat, ask)
        return {}
      }
      if (ask.state === 'taken' && ask.by === who.connection && !ask.isDone) {
        if (asked === 'done') {
          ask.isDone = true
          later(ask, unseenMs, () => (isLeading(chat) ? drop(chat, ask) : move(ask, 'unseen')))
        } else if (asked !== 'pending') {
          // Failed, or no word of the command: the mod was loaded again and has lost it.
          move(ask, 'failed')
        }
      } else if (ask.state === 'asking' && isAsking === true) {
        move(ask, 'taken')
        ask.by = who.connection
        return { lead: true, ...(ask.args !== undefined && { args: ask.args }) }
      }
      return {}
    },
    stateOf: chat => asks.get(chat)?.state,
    withdraw(chat) {
      const ask = asks.get(chat)
      if (ask) drop(chat, ask)
    },
    close() {
      for (const [chat, ask] of asks) drop(chat, ask)
      ring()
    },
  }
}
