// "Start a new head chef" on the Brigade page (GRIM-859; docs/adr/0105): a press opens a terminal window on this computer, with an
// ordinary Claude Code session in it, and that session is then asked to lead as Make lead asks one (./lead-asks.ts).
//
// The window comes as a member's does (docs/adr/0094): the holder (./terminal.ts) claims a one-time ticket and is told what
// to run. The session is no member: no file records it, and it goes on when the service ends. No text from a page is on any
// command line. The person's line reaches the new chat's mod with the ask.

import { randomBytes, randomUUID } from 'node:crypto'
import { realpathSync, rmSync } from 'node:fs'
import { folderNames } from './chat-names.ts'
import type { LeadAsks } from './lead-asks.ts'
import { commandFile, pasted } from './opener.ts'
import { TICKET_MS, WINDOW_MS } from './terminal.ts'
import type { HolderEnd, HolderLink, TerminalRun } from './terminal.ts'
import { mainOf } from './trust.ts'
import { guestPressed, NEW_LEAD_REFUSALS } from './words.ts'

/** How the last start stands, on every page: its window is open, it does not lead after 2 minutes, it closed first, or it leads. */
export type StartingLead = { state: 'open' | 'late' | 'closed' } | { state: 'leads'; lead: string }

/** The Claude Code that a window runs. Each answers why not in the words of a member's start. */
export type ClaudeWindow = {
  /** Looks for the program from a folder, and asks its version. */
  refusal(folder: string): Promise<string | undefined>
  trusts(folder: string): boolean
  run(folder: string, session: string): TerminalRun | { refused: string }
}

/** Who pressed. A guest is on a joined phone, which alone has a signal: it ends with the phone. */
export type StartFrom = { guest?: string; signal?: AbortSignal }
type Started = { refused: string } | { state: 'open' } | { command: string }

export type NewLeads = {
  /** The folders to start in, for one page: a key that is good on that page alone, and a name. */
  folders(page: object): Promise<{ refused: string } | { folders: { key: string; name: string }[] }>
  start(page: object, given: { folder: unknown; line?: string }, from: StartFrom): Promise<Started>
  /** A holder's ticket. Undefined for one that is not good, or a member's. */
  claim(ticket: unknown, link: HolderLink): HolderEnd | undefined
  standing(): StartingLead | undefined
  /** The new chat while its window opens and it is asked: no page lists it with a button of its own then. */
  hidden(): string | undefined
  close(): void
}

export type NewLeadsOptions = {
  /** The service's own folder. */
  folder: string
  home: string
  claude: ClaudeWindow
  hasGrimoire(): boolean
  /** The folders in use, each with when it was last used. */
  used(): { folder: string; at: number }[]
  asks: Pick<LeadAsks, 'press' | 'withdraw'>
  isLeading(chat: string): boolean
  terminals?: { open(command: readonly string[], ticket: string): Promise<boolean>; command(ticket: string): string[] }
  failed(what: string, problem: unknown): void
  /** How long a window has to come, a chat to lead, and a start's end to stay on the pages. Here for the tests. */
  windowMs?: number
  lateMs?: number
  shownMs?: number
  lookMs?: number
}

/** `checking` and `opening` hold off every other start. A `failed` one had no window in time, and its ticket is still good at a paste. */
type Start = {
  phase: 'checking' | 'opening' | 'failed' | 'open' | 'late' | 'closed' | 'leads'
  chat: string
  ticket?: string
  run?: TerminalRun
  args?: string
  from: StartFrom
  since: number
  claimed?: () => void
  expiry?: NodeJS.Timeout
}

export function openNewLeads({ folder: own, home, claude, hasGrimoire, used, asks, isLeading, terminals, failed, windowMs = WINDOW_MS, lateMs = 2 * 60 * 1000, shownMs = 10 * 60 * 1000, lookMs = 1000 }: NewLeadsOptions): NewLeads {
  /** By page: what each key stands for. */
  const offered = new WeakMap<object, Map<string, string>>()
  /** The newest start with a window: an older window goes on, and no page tells of it. */
  let last: Start | undefined
  /** One that has no window yet. */
  let coming: Start | undefined
  const code = (problem: unknown) => Object.assign(new Error('the window'), { code: (problem as NodeJS.ErrnoException).code })

  function dropTicket(start: Start): void {
    clearTimeout(start.expiry)
    // macOS' own file for the window, which no holder deleted.
    if (start.ticket !== undefined) rmSync(commandFile(own, start.ticket), { force: true })
    delete start.ticket
  }

  function move(start: Start, phase: Start['phase']): void {
    start.phase = phase
    start.since = Date.now()
  }

  /** Brings the newest start up to date: nothing tells the service that a lead's report came. */
  function look(): void {
    if (!last) return
    const { phase, chat, since } = last
    if ((phase === 'open' || phase === 'late') && isLeading(chat)) move(last, 'leads')
    else if (phase === 'open' && Date.now() - since >= lateMs) move(last, 'late')
    else if ((phase === 'late' || phase === 'closed' || phase === 'leads') && Date.now() - since >= shownMs) last = undefined
  }
  const looks = setInterval(look, lookMs).unref()

  /** The trusted main checkouts in use, the newest use first. */
  function trusted(): string[] {
    const found = new Map<string, string>()
    for (const { folder } of used().sort((a, b) => b.at - a.at)) {
      try {
        const real = realpathSync.native(folder)
        const main = realpathSync.native(mainOf(real)?.folder ?? real)
        const key = process.platform === 'win32' ? main.toLowerCase() : main
        if (!found.has(key) && claude.trusts(main)) found.set(key, main)
      } catch {
        // It is gone.
      }
    }
    return [...found.values()]
  }

  return {
    async folders(page) {
      const refused = (await claude.refusal(own)) ?? (hasGrimoire() ? undefined : NEW_LEAD_REFUSALS.noGrimoire)
      if (refused) return { refused }
      const folders = trusted()
      const keys = new Map(folders.map(folder => [randomBytes(9).toString('hex'), folder]))
      offered.set(page, keys)
      const names = folderNames(folders, home)
      return { folders: [...keys.keys()].map((key, n) => ({ key, name: names[n]! })) }
    },

    async start(page, { folder: key, line }, from) {
      if (coming && coming.phase !== 'failed') return { refused: NEW_LEAD_REFUSALS.opening }
      const folder = typeof key === 'string' ? offered.get(page)?.get(key) : undefined
      if (folder === undefined || !claude.trusts(folder)) return { refused: NEW_LEAD_REFUSALS.folder }
      if (!terminals) return { refused: NEW_LEAD_REFUSALS.noWindow }
      const { guest, signal } = from
      const args = guest === undefined ? line : `${guestPressed(guest)}${line ?? 'start a head chef'}`
      if (coming) dropTicket(coming)
      const start: Start = { phase: 'checking', chat: randomUUID(), from, since: Date.now(), ...(args !== undefined && { args }) }
      coming = start
      /** Nothing was opened. */
      const giveUp = (refused: string): Started => {
        dropTicket(start)
        if (coming === start) coming = undefined
        return { refused }
      }
      const refused = await claude.refusal(folder)
      if (refused) return giveUp(refused)
      const run = claude.run(folder, start.chat)
      if ('refused' in run) return giveUp(run.refused)
      if (signal?.aborted) return giveUp(NEW_LEAD_REFUSALS.noWindow)

      const ticket = randomBytes(16).toString('hex')
      Object.assign(start, { ticket, run })
      start.expiry = setTimeout(() => dropTicket(start), TICKET_MS).unref()
      move(start, 'opening')
      const isClaimed = new Promise<boolean>(resolve => {
        start.claimed = () => resolve(true)
        setTimeout(() => resolve(false), windowMs).unref()
        signal?.addEventListener('abort', () => resolve(false), { once: true })
      })
      const command = terminals.command(ticket)
      const isOpened = await terminals.open(command, ticket).catch(problem => (failed('new lead window', code(problem)), false))
      if ((isOpened && (await isClaimed)) || start.phase !== 'opening') return { state: 'open' }
      // The command holds the ticket and paths of this computer, so a phone gets none, and nobody could use the ticket.
      if (guest !== undefined || signal) return giveUp(NEW_LEAD_REFUSALS.noWindow)
      move(start, 'failed')
      return { command: pasted(command) }
    },

    claim(ticket, link) {
      const start = coming
      if (!start?.run || start.ticket === undefined || start.ticket !== ticket || start.from.signal?.aborted) return undefined
      dropTicket(start)
      move(start, 'open')
      ;[last, coming] = [start, undefined]
      start.claimed?.()
      // The chat comes by itself, and may first have a question for the person: longer than one that is open already gets.
      asks.press(start.chat, { ...(start.from.signal && { signal: start.from.signal }), isComing: true, silentMs: lateMs, ...(start.args !== undefined && { args: start.args }) })
      link.tell({ brigade: 'run', name: 'the head chef', ...start.run })
      const closed = () => {
        look()
        asks.withdraw(start.chat)
        if (last !== start) return
        if (start.phase === 'leads') last = undefined
        else move(start, 'closed')
      }
      // It is nobody's to resume, so the window may outlive this service as soon as its program runs.
      return { started: () => link.tell({ brigade: 'kept' }), ended: closed, left: closed }
    },

    standing() {
      look()
      if (!last) return undefined
      const { phase, chat } = last
      return phase === 'leads' ? { state: phase, lead: chat } : { state: phase as 'open' | 'late' | 'closed' }
    },
    hidden: () => (look(), last?.phase === 'open' ? last.chat : undefined),
    close() {
      clearInterval(looks)
      if (coming) dropTicket(coming)
      coming?.claimed?.()
      last = coming = undefined
    },
  }
}
