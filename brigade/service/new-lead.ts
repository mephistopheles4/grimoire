// "Start a new head chef" on the Brigade page (GRIM-859; docs/adr/0105): a press opens a terminal window on this computer, with an
// ordinary Claude Code session in it, and that session is then asked to lead as Make lead asks one (./lead-asks.ts).
//
// The window comes as a member's does (docs/adr/0094): the holder (./terminal.ts) claims a one-time ticket and is told what
// to run. The session is no member: no file records it, and it goes on when the service ends. No text from a page is on any
// command line. The person's line reaches the new chat's mod with the ask.
//
// In Codex and Antigravity a press opens a link of the app's own instead (GRIM-864): a new chat with a fixed line in its
// box, which a person at the computer completes and sends. Nothing is tracked of it, as the app tells nothing.

import { randomBytes, randomUUID } from 'node:crypto'
import { realpathSync, rmSync } from 'node:fs'
import { APPS } from '../apps.mjs'
import { folderNames } from './chat-names.ts'
import type { LeadAsks } from './lead-asks.ts'
import { commandFile, pasted } from './opener.ts'
import type { Opener } from './opener.ts'
import { TICKET_MS, WINDOW_MS } from './terminal.ts'
import type { HolderEnd, HolderLink, TerminalRun } from './terminal.ts'
import { mainOf, ownsWorktree } from './trust.ts'
import { guestPressed, NEW_LEAD_REFUSALS, NEW_LEAD_SAYS, NEXT_LINE, nextOf, PANEL_REFUSALS } from './words.ts'

/** How the last start stands, on every page: its window is open, it does not lead after 2 minutes, it closed first, or it leads. */
export type StartingLead = { state: 'open' | 'late' | 'closed' } | { state: 'leads'; lead: string }

/** The Claude Code that a window runs. Each answers why not in the words of `NEW_LEAD_REFUSALS`. */
export type ClaudeWindow = {
  /** Looks for the program from a folder, and asks its version. */
  refusal(folder: string): Promise<string | undefined>
  trusts(folder: string): boolean
  run(folder: string, session: string): TerminalRun | { refused: string }
}

/** Who pressed. A guest is on a joined phone, which alone has a signal: it ends with the phone. */
export type StartFrom = { guest?: string; signal?: AbortSignal }
type Started = { refused: string } | { state: 'open' } | { command: string }

/** The apps a new head chef can start in, in the form's order. */
export type LeadApp = keyof typeof NEW_LEAD_SAYS
type LinkedApp = Exclude<LeadApp, 'claude-code'>
/** One app as the form shows it. An app with no `saysNoFolder` takes no folder. */
export type AppOffer = { app: LeadApp; name: string; says: string; saysNoFolder?: string; refused?: string }

/** The link of a new chat in an app with its line typed and not sent. It ends in a space to type on, and no text of a page is in it (docs/adr/0105). ADR 0073 allows Antigravity's. */
const LINKS: { [app in LinkedApp]: (folder?: string) => string } = {
  codex: folder => `codex://new?${folder === undefined ? '' : `path=${encodeURIComponent(folder)}&`}prompt=${encodeURIComponent('$grimoire:head-chef ')}`,
  antigravity: () => `antigravity://open?prompt=${encodeURIComponent('/grimoire:head-chef ')}`,
}
const NO_GRIMOIRE: { [app in LeadApp]: string } = { 'claude-code': NEW_LEAD_REFUSALS.noGrimoire, codex: NEW_LEAD_REFUSALS.noCodexGrimoire, antigravity: NEW_LEAD_REFUSALS.noAntigravityGrimoire }

export type NewLeads = {
  /** The apps to start in, and the folders, for one page: a key that is good on that page alone, and a name. */
  folders(page: object): Promise<{ apps: AppOffer[]; folders: { key: string; name: string }[] }>
  start(page: object, given: { folder: unknown; line?: string }, from: StartFrom): Promise<Started>
  /** Opens a new chat in Codex or Antigravity. All there is to know is that the system's opener has started. */
  openApp(page: object, given: { app: unknown; folder?: unknown }): Promise<{ refused: string } | { asked: LinkedApp; says: string }>
  /** A holder's ticket. Undefined for one that is not good, or a member's. */
  claim(ticket: unknown, link: HolderLink): HolderEnd | undefined
  standing(): StartingLead | undefined
  /** How many windows have come, so a page can tell the newest from the one before. */
  windows(): number
  /** The new chat while its window opens and it is asked: no page lists it with a button of its own then. */
  hidden(): string | undefined
  close(): void
}

export type NewLeadsOptions = {
  /** The service's own folder. */
  folder: string
  home: string
  claude: ClaudeWindow
  hasGrimoire(app: LeadApp): boolean
  opener: Pick<Opener, 'canOpen' | 'canOpenApp' | 'open'>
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
  folder: string
  ticket?: string
  /** Why its window, which had come, runs nothing. */
  refused?: string
  args?: string
  from: StartFrom
  since: number
  claimed?: () => void
  expiry?: NodeJS.Timeout
}

export function openNewLeads({ folder: own, home, claude, hasGrimoire, opener, used, asks, isLeading, terminals, failed, windowMs = WINDOW_MS, lateMs = 2 * 60 * 1000, shownMs = 10 * 60 * 1000, lookMs = 1000 }: NewLeadsOptions): NewLeads {
  /** By page: what each key stands for. */
  const offered = new WeakMap<object, Map<string, string>>()
  /** The newest start with a window: an older window goes on, and no page tells of it. */
  let last: Start | undefined
  /** One that has no window yet. */
  let coming: Start | undefined
  let count = 0
  const code = (problem: unknown) => Object.assign(new Error('the opener did not start'), { code: (problem as NodeJS.ErrnoException).code })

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

  /** The trusted folders in use, the newest use first. A worktree goes by its main checkout when that is trusted too. */
  function trusted(): string[] {
    const keyOf = (folder: string) => (process.platform === 'win32' ? folder.toLowerCase() : folder)
    /** Each look at the trust reads a whole file of Claude Code's, so there is one for each folder. */
    const looked = new Map<string, boolean>()
    const isTrusted = (folder: string) => {
      const key = keyOf(folder)
      if (!looked.has(key)) looked.set(key, claude.trusts(folder))
      return looked.get(key)
    }
    const found = new Map<string, string>()
    for (const { folder } of used().sort((a, b) => b.at - a.at)) {
      try {
        const real = realpathSync.native(folder)
        // Anyone can write a `.git` file that names another checkout, so that one must be trusted and name the folder back.
        if (!isTrusted(real)) continue
        const named = mainOf(real)
        const main = named && realpathSync.native(named.folder)
        const shown = main && isTrusted(main) && ownsWorktree(named.entry, real) ? main : real
        if (!found.has(keyOf(shown))) found.set(keyOf(shown), shown)
      } catch {
        // It is gone.
      }
    }
    return [...found.values()]
  }

  const whyNot = (app: LeadApp) => (hasGrimoire(app) ? undefined : NO_GRIMOIRE[app])
  /** Whether this system can have the app. Linux has no Codex app. */
  const canLink = (app: unknown): app is LinkedApp => (app === 'codex' ? opener.canOpenApp() : app === 'antigravity' && opener.canOpen())
  /** The folder that a page's key stands for, while Claude Code trusts it still. */
  const offeredTo = (page: object, key: unknown): string | undefined => {
    const folder = typeof key === 'string' ? offered.get(page)?.get(key) : undefined
    return folder !== undefined && claude.trusts(folder) ? folder : undefined
  }

  return {
    async folders(page) {
      const claudeWhy = (await claude.refusal(own)) ?? whyNot('claude-code')
      const apps = (Object.keys(NEW_LEAD_SAYS) as LeadApp[]).filter(app => app === 'claude-code' || canLink(app)).map((app): AppOffer => {
        const { says, saysNoFolder }: { says: string; saysNoFolder?: string } = NEW_LEAD_SAYS[app]
        const why = app === 'claude-code' ? claudeWhy : whyNot(app)
        return { app, name: APPS[app].name, says, ...(saysNoFolder !== undefined && { saysNoFolder }), ...(why !== undefined && { refused: `${why}${NEXT_LINE}${nextOf(why)}` }) }
      })
      // No name goes to a page that could do nothing with it.
      const folders = apps.some(({ saysNoFolder, refused }) => saysNoFolder !== undefined && refused === undefined) ? trusted() : []
      const keys = new Map(folders.map(folder => [randomBytes(9).toString('hex'), folder]))
      offered.set(page, keys)
      const names = folderNames(folders, home)
      return { apps, folders: [...keys.keys()].map((key, n) => ({ key, name: names[n]! })) }
    },

    async start(page, { folder: key, line }, from) {
      if (coming && coming.phase !== 'failed') return { refused: NEW_LEAD_REFUSALS.opening }
      const folder = offeredTo(page, key)
      if (folder === undefined) return { refused: NEW_LEAD_REFUSALS.folder }
      if (!terminals) return { refused: NEW_LEAD_REFUSALS.noWindow }
      const { guest, signal } = from
      const args = guest === undefined ? line : `${guestPressed(guest)}${line ?? 'start a head chef'}`
      if (coming) dropTicket(coming)
      const start: Start = { phase: 'checking', chat: randomUUID(), folder, from, since: Date.now(), ...(args !== undefined && { args }) }
      coming = start
      const pressedAt = start.since
      /** Nothing was opened. */
      const giveUp = (refused: string): Started => {
        dropTicket(start)
        if (coming === start) coming = undefined
        return { refused }
      }
      try {
        const refused = (await claude.refusal(folder)) ?? whyNot('claude-code')
        if (refused) return giveUp(refused)
        const run = claude.run(folder, start.chat)
        if ('refused' in run) return giveUp(run.refused)
      } catch (problem) {
        // Else every later start would wait for this one.
        giveUp('')
        throw problem
      }
      if (signal?.aborted) return giveUp(NEW_LEAD_REFUSALS.noWindow)

      const ticket = randomBytes(16).toString('hex')
      start.ticket = ticket
      start.expiry = setTimeout(() => dropTicket(start), TICKET_MS).unref()
      move(start, 'opening')
      const isClaimed = new Promise<boolean>(resolve => {
        start.claimed = () => resolve(true)
        // From the press on, so the answer comes before a page gives up (30 seconds, ../panel/browser.js), also when the version took long.
        setTimeout(() => resolve(false), Math.max(0, windowMs - (Date.now() - pressedAt))).unref()
        signal?.addEventListener('abort', () => resolve(false), { once: true })
      })
      const command = terminals.command(ticket)
      const isOpened = await terminals.open(command, ticket).catch(problem => (failed('new lead window', code(problem)), false))
      if ((isOpened && (await isClaimed)) || start.phase !== 'opening') return start.refused === undefined ? { state: 'open' } : giveUp(start.refused)
      // The command holds the ticket and paths of this computer, so a phone gets none, and nobody could use the ticket.
      if (guest !== undefined || signal) return giveUp(NEW_LEAD_REFUSALS.noWindow)
      move(start, 'failed')
      return { command: pasted(command) }
    },

    async openApp(page, { app, folder: key }) {
      if (!canLink(app) || (app === 'antigravity' && key !== undefined)) return { refused: PANEL_REFUSALS.input }
      const why = whyNot(app)
      if (why) return { refused: why }
      const folder = offeredTo(page, key)
      if (key !== undefined && folder === undefined) return { refused: NEW_LEAD_REFUSALS.folder }
      try {
        await opener.open(LINKS[app](folder))
      } catch (problem) {
        // The problem's own text can hold the link, which no log gets.
        failed('new lead app', code(problem))
        return { refused: NEW_LEAD_REFUSALS.appUnopened }
      }
      return { asked: app, says: NEW_LEAD_SAYS[app].saysAfter }
    },

    claim(ticket, link) {
      const start = coming
      if (start?.ticket === undefined || start.ticket !== ticket || start.from.signal?.aborted) return undefined
      dropTicket(start)
      // Looked at again: the command can be pasted minutes after the press, with another branch in the folder by then.
      const run = claude.trusts(start.folder) ? claude.run(start.folder, start.chat) : { refused: NEW_LEAD_REFUSALS.untrusted }
      if ('refused' in run) {
        start.refused = run.refused
        coming = undefined
        start.claimed?.()
        link.tell({ brigade: 'refused', message: `${run.refused}${NEXT_LINE}${nextOf(run.refused)}` })
        return { started() {}, ended() {}, left() {} }
      }
      move(start, 'open')
      ;[last, coming] = [start, undefined]
      count++
      start.claimed?.()
      // The chat comes by itself, and may first have a question for the person: longer than one that is open already gets.
      asks.press(start.chat, { ...(start.from.signal && { signal: start.from.signal }), isComing: true, silentMs: lateMs, ...(start.args !== undefined && { args: start.args }) })
      link.tell({ brigade: 'run', name: 'the head chef', isMember: false, ...run })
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
    windows: () => count,
    hidden: () => (look(), last?.phase === 'open' ? last.chat : undefined),
    close() {
      clearInterval(looks)
      if (coming) dropTicket(coming)
      coming?.claimed?.()
      last = coming = undefined
    },
  }
}
