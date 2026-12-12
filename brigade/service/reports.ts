// What each Claude Code lead's mod reports of its lead: its roster, ticks, log, marks and level, which
// the mod keeps and stays the writer of (docs/adr/0074-every-brigade-adapter-reads-one-snapshot.md).
// ./pane-keys.ts takes a report only when the connection's pane key signed it. The last one of each
// connection is in memory alone, for as long as the connection lasts, and a lead's snapshot is built
// from it whether or not a page is open.

import { checkLog, checkMarks, GOAL_MAX, MAX_LOG_BYTES, MAX_MARKS_BYTES, mergeMarks, withLeadFlags } from '../decisions.ts'
import { checkRoster, MAX_ROSTER_BYTES, REPO, SESSION_ID } from '../roster.ts'
import type { GhPr, Move } from '../roster.ts'
import { MAX_STATE_BYTES } from '../start-run.ts'
import type { LeadState } from '../start-run.ts'
import { movesFrom } from '../view.ts'
import { count } from './files.ts'
import { isAutonomy, isLine, isTicks } from './leads.ts'
import type { Autonomy, Checked, Leads, Ticks } from './leads.ts'
import type { Args, Caller, Members } from './members.ts'
import type { Sources } from './panel-view.ts'
import { LEAD_REFUSALS } from './words.ts'

/** What one connection's mod last reported, and what a snapshot of its lead is built from. */
export type Report = {
  session: string
  name: string
  /** When it came. The panel lists the last one first. */
  at: number
  sources: Pick<Sources, 'leads' | 'members' | 'pullRequests' | 'moves'>
}

export type Reports = {
  /** Keeps a state's text as the connection's last report. False, and nothing changes, for one that is too long, names no session or names no level. */
  keep(who: Caller, text: string): boolean
  of(who: Caller): Report | undefined
  release(who: Caller): void
}

type Shown = Pick<LeadState, 'session' | 'name' | 'pulls' | 'moves'> & {
  roster: ReturnType<Leads['roster']>
  ticks: Checked<Ticks>
  review: ReturnType<Leads['review']>
  level: Autonomy
}

// The mod can be of another version than the service. So each takes the fields it knows and leaves the rest.
const object = (v: unknown) => (typeof v === 'object' && v !== null ? v : {}) as Args
/** The items of a list that the panel can draw. */
const only = <T>(v: unknown, fits: (one: Args) => boolean) => (Array.isArray(v) ? v.filter(one => fits(object(one))) : []) as T[]
const isRow = ({ number, title, state, additions, deletions, updatedAt, repo, review, below }: Args) =>
  [number, additions, deletions, updatedAt].every(count) && typeof title === 'string' && ['open', 'draft', 'merged', 'closed'].includes(state as string) && typeof repo === 'string' && REPO.test(repo) &&
  (review === undefined || ['changes', 'owner', 'other', 'commented'].includes(review as string)) &&
  (below === undefined || (count(below) && (below as number) >= 1 && below !== number))
const isMove = ({ name, value }: Args) => typeof name === 'string' && ['waiting', 'idle', 'done', 'stopped'].includes(value as string)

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
  const { session, name, roster, ticks, level, log, marks, moves, pulls } = object(parsed(text))
  if (typeof session !== 'string' || !SESSION_ID.test(session)) return undefined
  const { level: number, setAt, goal } = object(level)
  const autonomy = { kind: 'autonomy', v: 1, source: 'owner', level: number, setAt, ...(isLine(GOAL_MAX)(goal) ? { goal } : {}) }
  if (!isAutonomy(autonomy)) return undefined
  const { ticking, done } = object(ticks)
  const kept = { kind: 'ticks', v: 1, ticking, done }
  const { base, named, pinned, isDown } = object(pulls)
  const read = log === null ? { value: undefined } : part(log, MAX_LOG_BYTES, checkLog, LEAD_REFUSALS.decisions)
  const marked = part(marks, MAX_MARKS_BYTES, checkMarks, LEAD_REFUSALS.marks)
  return {
    session,
    name: typeof name === 'string' ? name : '',
    moves: only(moves, isMove),
    pulls: { base: only(base, isRow), named: only(named, isRow), ...(typeof pinned === 'string' && REPO.test(pinned) ? { pinned } : {}), isDown: isDown === true },
    roster: part(roster, MAX_ROSTER_BYTES, body => checkRoster(body, true), LEAD_REFUSALS.roster),
    ticks: isTicks(kept) ? { value: kept as Ticks } : { error: LEAD_REFUSALS.ticks },
    review: 'error' in read ? read : 'error' in marked ? marked : { value: reviewOf(session, read.value, marked.value) },
    level: autonomy as Autonomy,
  }
}

function reviewOf(lead: string, log: LeadState['log'] | undefined, marks: LeadState['marks']) {
  const logs = log ? [{ sid: lead, writer: '', log }] : []
  return { logs, states: withLeadFlags(mergeMarks([marks], Date.now()), logs, lead) }
}

export function openReports({ members }: { members: Pick<Members, 'of' | 'leftovers' | 'figures'> }): Reports {
  const reports = new WeakMap<Caller, Report>()

  function sourcesOf(who: Caller, { pulls, roster, ticks, review, level, moves }: Shown): Report['sources'] {
    const named = new Map<string, Map<number, GhPr>>()
    for (const row of pulls.named) named.set(row.repo.toLowerCase(), (named.get(row.repo.toLowerCase()) ?? new Map()).set(row.number, row))
    const answers = { base: new Map(pulls.base.map(row => [row.number, row])), named, pinned: pulls.pinned }
    return {
      leads: { roster: () => roster, ticks: () => ticks, review: () => review, autonomy: () => level },
      members: { of: () => members.of(who.connection, undefined, 'value' in roster ? roster.value?.cards : undefined), leftovers: members.leftovers, figures: members.figures },
      pullRequests: { look: () => ({ cards: 'value' in roster ? (roster.value?.cards ?? []) : [], answers, isDown: pulls.isDown }) },
      moves: movesFrom(moves.map(({ name, value }) => ({ name, value, move: value as Move }))),
    }
  }

  return {
    keep(who, text) {
      const shown = shownOf(text)
      if (!shown) return false
      reports.set(who, { session: shown.session, name: shown.name, at: Date.now(), sources: sourcesOf(who, shown) })
      return true
    },
    of: who => reports.get(who),
    release: who => void reports.delete(who),
  }
}
