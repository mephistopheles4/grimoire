// What each Claude Code lead's mod reports of its lead: its roster, ticks, log, marks and level, which
// the mod keeps and stays the writer of (docs/adr/0074-every-brigade-adapter-reads-one-snapshot.md).
// ./pane-keys.ts takes a report only when the connection's pane key signed it. The last one of each
// connection is in memory alone, for as long as the connection lasts, and a lead's snapshot is built
// from it whether or not a page is open.

import { checkArchive, checkLog, checkMarks, GOAL_MAX, MAX_ARCHIVE_BYTES, MAX_LOG_BYTES, MAX_MARKS_BYTES, mergeMarks, withArchive, withLeadFlags } from '../decisions.ts'
import { isGuestName } from '../messages.ts'
import { checkRoster, MAX_ROSTER_BYTES, oneLine, SESSION_ID } from '../roster.ts'
import { MAX_STATE_BYTES } from '../start-run.ts'
import type { LeadState } from '../start-run.ts'
import { holdingWorktree, originRepository } from './checkout.ts'
import { isAutonomy, isLine, isTicks } from './leads.ts'
import type { Autonomy, Checked, Leads, Listed, Ticks } from './leads.ts'
import type { Args, Caller, Members } from './members.ts'
import type { Said } from '../card-sessions.ts'
import type { Sources } from './panel-view.ts'
import type { PullRequests } from './pulls.ts'
import type { Sessions } from './sessions.ts'
import { LEAD_REFUSALS } from './words.ts'

/** What one connection's mod last reported, and what a snapshot of its lead is built from. */
export type Report = {
  session: string
  name: string
  /** When it came. The panel lists the last one first. */
  at: number
  sources: Pick<Sources, 'leads' | 'members' | 'pullRequests' | 'sessions' | 'reports' | 'archiveLeft'>
}

export type Reports = {
  /** Keeps a state's text as the connection's last report. False, and nothing changes, for one that is too long, names no session or names no level. */
  keep(who: Caller, text: string): boolean
  of(who: Caller): Report | undefined
  /** The newest report of each session, with the connection it came on: two can report one. */
  newest(): { who: Caller; report: Report }[]
  /**
   * Waits until the repository of the lead's folder is known, or known to be none, and its sessions were read once: a
   * snapshot made before that says of each card that its session is gone, which ends the owner's dismissals.
   */
  settled(who: Caller): Promise<void>
  release(who: Caller): void
}

type Shown = Pick<LeadState, 'session' | 'name'> & {
  reports: Said[]
  /** The archived entries that the report left out. */
  archiveLeft: number
  roster: ReturnType<Leads['roster']>
  ticks: Checked<Ticks>
  review: ReturnType<Leads['review']>
  level: Autonomy
}

// The mod can be of another version than the service. So each takes the fields it knows and leaves the rest.
const object = (v: unknown) => (typeof v === 'object' && v !== null ? v : {}) as Args
/** As many reports as the mod keeps, and the lengths it cuts each to. */
const MAX_SAID = 50
const MAX_LINE = 300
const MAX_TIME = 40
const isText = (v: unknown) => typeof v === 'string'
/** The items of a list that the panel can draw. */
const only = <T>(v: unknown, fits: (one: Args) => boolean) => (Array.isArray(v) ? v.filter(one => fits(object(one))) : []) as T[]
const isSaid = ({ from, line, at }: Args) => isText(from) && isText(line) && isText(at) && (at as string).length <= MAX_TIME

/** One list as its file is checked, or the words of a file that failed. */
function part<T>(value: unknown, max: number, check: (body: string) => Checked<T>, words: string): Checked<T> {
  const body = JSON.stringify(value)
  const checked = body === undefined || Buffer.byteLength(body) > max ? undefined : check(body)
  return checked && 'value' in checked ? checked : { error: words }
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** What a snapshot draws of a state's text, or undefined for one that `keep` takes not. */
function shownOf(text: string): Shown | undefined {
  if (Buffer.byteLength(text) > MAX_STATE_BYTES) return undefined
  const { session, name, roster, prs, ticks, level, log, archive, archiveLeft, marks, reports } = object(parsed(text))
  if (typeof session !== 'string' || !SESSION_ID.test(session)) return undefined
  const { level: number, setAt, goal, guest } = object(level)
  const autonomy = { kind: 'autonomy', v: 1, source: 'owner', level: number, setAt, ...(isLine(GOAL_MAX)(goal) ? { goal } : {}), ...(isGuestName(guest) ? { guest } : {}) }
  if (!isAutonomy(autonomy)) return undefined
  const writer = typeof name === 'string' ? name : ''
  const { ticking, done } = object(ticks)
  const kept = { kind: 'ticks', v: 1, ticking, done }
  const read = log === null ? { value: undefined } : part(log, MAX_LOG_BYTES, checkLog, LEAD_REFUSALS.decisions)
  const archived = archive === undefined ? { value: undefined } : part(archive, MAX_ARCHIVE_BYTES, checkArchive, LEAD_REFUSALS.decisions)
  const marked = part(marks, MAX_MARKS_BYTES, checkMarks, LEAD_REFUSALS.marks)
  return {
    session,
    name: writer,
    reports: only<Said>(reports, isSaid).slice(-MAX_SAID).map(({ from, line, at }) => ({ from, line: oneLine(line, MAX_LINE), at })),
    archiveLeft: Number.isSafeInteger(archiveLeft) && (archiveLeft as number) > 0 ? (archiveLeft as number) : 0,
    roster: part(typeof roster === 'object' && roster !== null ? { ...roster, prs } : roster, MAX_ROSTER_BYTES, body => checkRoster(body, true), LEAD_REFUSALS.roster),
    ticks: isTicks(kept) ? { value: kept as Ticks } : { error: LEAD_REFUSALS.ticks },
    review: 'error' in read ? read : 'error' in archived ? archived : 'error' in marked ? marked : { value: reviewOf(session, writer, read.value, archived.value, marked.value) },
    level: autonomy as Autonomy,
  }
}

/** Answers the repository of the checkout a folder is in, by its origin. */
export const repositoryBy = (originOf: typeof originRepository) => async (folder: string): Promise<string | undefined> => {
  const worktree = holdingWorktree(folder)
  return worktree === undefined ? undefined : originOf(worktree)
}

/** A search finds an entry by the lead's own name too, as the log's writer. */
function reviewOf(lead: string, writer: string, log: LeadState['log'] | undefined, archive: LeadState['archive'], marks: LeadState['marks']) {
  const logs = withArchive(lead, writer, log ?? undefined, archive ? [{ n: 1, part: archive }] : [])
  return { logs, states: withLeadFlags(mergeMarks([marks], Date.now()), logs, lead) }
}

/** A reported lead as the panel's list has it, with the folder of the connection it came on. */
export const listed = ({ session, name, at }: Report, who: Caller): Listed => ({ lead: session, updatedAt: at, app: 'claude-code', name, who, ...(who.folder !== undefined && { folder: who.folder }) })

export function openReports({ members, pullRequests, sessions, repositoryOf = repositoryBy(originRepository) }: { sessions?: Pick<Sessions, 'look' | 'first'>; members: Pick<Members, 'of' | 'leftovers' | 'figures' | 'rejoins' | 'terminal' | 'isInVoiceRoom'>; pullRequests: Pick<PullRequests, 'look'> & Partial<Pick<PullRequests, 'watched'>>; repositoryOf?: ReturnType<typeof repositoryBy> }): Reports {
  const reports = new Map<Caller, Report>()
  /** The repository of each lead's folder, asked of git once and undefined until it answers. */
  const pinned = new WeakMap<Caller, { repository?: string; done?: Promise<void> }>()

  function pinnedOf(who: Caller): string | undefined {
    const known = pinned.get(who)
    if (known) return known.repository
    const asked: { repository?: string; done?: Promise<void> } = {}
    pinned.set(who, asked)
    if (who.folder !== undefined) asked.done = repositoryOf(who.folder).then(repository => void (asked.repository = repository), () => undefined)
    return undefined
  }

  function sourcesOf(who: Caller, { roster, ticks, review, level, archiveLeft, reports: said }: Shown): Report['sources'] {
    const cards = 'value' in roster ? (roster.value?.cards ?? []) : []
    const own = () => members.of(who.connection, undefined, 'value' in roster ? roster.value?.cards : undefined)
    return {
      leads: { roster: () => roster, ticks: () => ticks, review: () => review, autonomy: () => level },
      members: { of: own, leftovers: members.leftovers, figures: members.figures, rejoins: members.rejoins, terminal: members.terminal, isInVoiceRoom: members.isInVoiceRoom },
      // A card that names no repository takes its member's, else the lead's folder's (GRIM-509).
      pullRequests: { look: (connection, lead) => pullRequests.look(connection, lead, { cards, prs: 'value' in roster ? roster.value?.prs : undefined, own: own(), pinnedRepo: pinnedOf(who) }), watched: pullRequests.watched },
      ...(sessions ? { sessions: { look: () => sessions.look(who, cards, own()) } } : {}),
      reports: said,
      archiveLeft,
    }
  }

  return {
    keep(who, text) {
      const shown = shownOf(text)
      if (!shown) return false
      pinnedOf(who)
      reports.set(who, { session: shown.session, name: shown.name, at: Date.now(), sources: sourcesOf(who, shown) })
      return true
    },
    of: who => reports.get(who),
    newest() {
      const bySession = new Map<string, { who: Caller; report: Report }>()
      for (const [who, report] of reports) if (!((bySession.get(report.session)?.report.at ?? -1) > report.at)) bySession.set(report.session, { who, report })
      return [...bySession.values()]
    },
    async settled(who) {
      reports.get(who)?.sources.sessions?.look()
      await Promise.all([pinned.get(who)?.done, sessions?.first(who)])
    },
    release: who => void reports.delete(who),
  }
}
