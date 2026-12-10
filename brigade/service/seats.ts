// The Claude Code leads in the browser panel (docs/spec/0021-brigade-panel-browser.md, S5).
// Such a lead's mod keeps its state and its level. Once the owner typed `/brigade browser`, the
// mod tells the service what its pane shows and fetches the owner's presses, through `status`
// calls with an `engine` input. All of it is in memory alone, for as long as the seat lasts.

import { randomBytes } from 'node:crypto'
import { checkLog, checkMarks, GOAL_MAX, MAX_LOG_BYTES, MAX_MARKS_BYTES, mergeMarks, withLeadFlags } from '../decisions.ts'
import { memberOf } from '../dispatch.ts'
import { checkRoster, MAX_ROSTER_BYTES, oneLine, REPO, SESSION_ID } from '../roster.ts'
import type { GhPr } from '../roster.ts'
import { MAX_STATE_BYTES } from '../start-run.ts'
import type { BrowserAnswer, LeadState, Press, PressAct, PressResult } from '../start-run.ts'
import { movesFrom } from '../view.ts'
import { chatCopyIsOld } from './copies.ts'
import { count, openFiles } from './files.ts'
import type { DispatchRecord } from './files.ts'
import { conversationOf, isAutonomy, isLine, isTicks } from './leads.ts'
import type { Autonomy, Checked, Leads, Listed, Ticks } from './leads.ts'
import type { Answer, Args, Caller, Members } from './members.ts'
import type { Sources } from './panel-view.ts'
import { isOwnConfig } from './ports.ts'
import type { Web } from './web.ts'
import { LEAD_REFUSALS, REFUSALS, SEAT_REFUSALS, WEB_SAYS } from './words.ts'

/** One lead as the panel draws it. A press that asks something of the mod goes through `press`. */
export type SeatLead = {
  who: Caller
  sources: Pick<Sources, 'leads' | 'members' | 'pullRequests' | 'moves'>
  /** Undefined when nobody can tell whether the press did anything. */
  press(act: PressAct): Promise<Checked<true> | undefined>
}

export type Seats = {
  /** Answers one call of a mod, with what its `engine` input holds. */
  call(who: Caller, engine: Args, signal: AbortSignal, meta: unknown): Promise<Answer>
  /** The leads with a seat that have said what they show. */
  live(): Listed[]
  of(lead: string): SeatLead | undefined
  /** The connection ended or starts over. */
  release(caller: Caller): void
  /** How many calls wait for a press. None of them holds up a restart. */
  held(): number
  /** Answers each of those now, because a restart is asked for. */
  letGo(): void
  /** No page is signed in and no link waits. */
  over(): void
}

/** How long a seat lasts after its last call. */
const SEAT_MS = 15 * 1000
const LISTEN_MS = 10 * 1000
/** How long a press waits for the mod to fetch it, and then for what came of it. */
const FETCH_MS = 5 * 1000
const RESULT_MS = 15 * 1000

type Waiting = { press: Press; isFetched: boolean; timer: NodeJS.Timeout; settle(result?: Came): void }

/** What came of a press: what the mod says, or that it never heard of it. */
type Came = PressResult['result'] | 'unheard'

/** The place of one session in the panel. A model shares its connection with its mod, and the key tells the mod's calls from the model's. */
type Seat = {
  key: string
  who: Caller
  lead: string
  /** Missing until the mod's first `state`. */
  shown?: Shown
  presses: Map<string, Waiting>
  /** Answers the call that waits for a press. */
  answerHeld?: (given: BrowserAnswer) => void
  timer?: NodeJS.Timeout
}

type Shown = Pick<LeadState, 'name' | 'pulls' | 'moves'> & {
  at: number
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
const isMove = ({ name, value }: Args) => typeof name === 'string' && (value === 'waiting' || value === 'idle')
const isResult = ({ id, result }: Args) => typeof id === 'string' && ['done', 'changed', 'no room', 'unwritten', 'refused'].includes(result as string)

/** One list as its file is checked, or the words of a file that failed. */
function part<T>(value: unknown, max: number, check: (body: string) => Checked<T>, words: string): Checked<T> {
  const body = JSON.stringify(value)
  const checked = body === undefined || Buffer.byteLength(body) > max ? undefined : check(body)
  return checked && 'value' in checked ? checked : { error: words }
}

/** What the panel draws of a state, or undefined for one that is too long or names no level. */
function shownOf(lead: string, given: unknown): Shown | undefined {
  if (Buffer.byteLength(JSON.stringify(given)) > MAX_STATE_BYTES) return undefined
  const { name, roster, ticks, level, log, marks, moves, pulls } = object(given)
  const { level: number, setAt, goal } = object(level)
  const autonomy = { kind: 'autonomy', v: 1, source: 'owner', level: number, setAt, ...(isLine(GOAL_MAX)(goal) ? { goal } : {}) }
  if (!isAutonomy(autonomy)) return undefined
  const { ticking, done } = object(ticks)
  const kept = { kind: 'ticks', v: 1, ticking, done }
  const { base, named, pinned, isDown } = object(pulls)
  const read = log === null ? { value: undefined } : part(log, MAX_LOG_BYTES, checkLog, LEAD_REFUSALS.decisions)
  const marked = part(marks, MAX_MARKS_BYTES, checkMarks, LEAD_REFUSALS.marks)
  return {
    name: typeof name === 'string' ? name : '',
    moves: only(moves, isMove),
    pulls: { base: only(base, isRow), named: only(named, isRow), ...(typeof pinned === 'string' && REPO.test(pinned) ? { pinned } : {}), isDown: isDown === true },
    at: Date.now(),
    roster: part(roster, MAX_ROSTER_BYTES, body => checkRoster(body, true), LEAD_REFUSALS.roster),
    ticks: isTicks(kept) ? { value: kept as Ticks } : { error: LEAD_REFUSALS.ticks },
    review: 'error' in read ? read : 'error' in marked ? marked : { value: reviewOf(lead, read.value, marked.value) },
    level: autonomy as Autonomy,
  }
}

function reviewOf(lead: string, log: LeadState['log'] | undefined, marks: LeadState['marks']) {
  const logs = log ? [{ sid: lead, writer: '', log }] : []
  return { logs, states: withLeadFlags(mergeMarks([marks], Date.now()), logs, lead) }
}

/** Why a press changed nothing, as the panel says it of any lead. */
function wordsFor({ act }: PressAct, result: Came): string {
  if (result === 'unheard') return SEAT_REFUSALS.unheard
  if (result === 'unwritten') return LEAD_REFUSALS.unwritten
  if (result === 'no room') return LEAD_REFUSALS.marksFull
  if (result === 'refused') return SEAT_REFUSALS.refused
  return { level: SEAT_REFUSALS.level, mark: LEAD_REFUSALS.entry, mark_all: LEAD_REFUSALS.changed, tick: LEAD_REFUSALS.todo }[act]
}

/** Why a call is none of a mod's. Any client can call `status` with any input. This takes none of an app's chat, which has no mod, nor a member's, which is no lead. */
export function refusalOf(who: Caller, engine: Args, meta: unknown): string | undefined {
  const from = conversationOf(meta)
  if ('refused' in from) return from.refused
  if (who.host || who.isStranger || who.member || from.lead !== undefined) return SEAT_REFUSALS.client
  return isOwnConfig(engine.config) ? undefined : REFUSALS.config
}

export function openSeats({ folder, leads, members, web }: { folder: string; leads: Pick<Leads, 'callerOf'>; members: Pick<Members, 'ofConnection' | 'figures'>; web: Pick<Web, 'canOpen' | 'open' | 'isOpen'> }): Seats {
  /** By its lead. */
  const seats = new Map<string, Seat>()
  const files = openFiles(folder)

  function giveUp(seat: Seat): void {
    for (const { isFetched, settle } of [...seat.presses.values()]) settle(isFetched ? undefined : 'unheard')
  }

  function drop(seat: Seat): void {
    if (seats.get(seat.lead) === seat) seats.delete(seat.lead)
    clearTimeout(seat.timer)
    giveUp(seat)
    seat.answerHeld?.({ isOver: true })
  }

  function keep(seat: Seat): void {
    clearTimeout(seat.timer)
    // A seat that went while its call was answered has no more time to run out.
    if (seats.get(seat.lead) === seat) seat.timer = setTimeout(() => drop(seat), SEAT_MS)
  }

  const canSit = (lead: unknown): lead is string => typeof lead === 'string' && SESSION_ID.test(lead) && !leads.callerOf(lead)

  /** Ends another seat under this id: one session id has one seat, and the last to ask has it. */
  function clear(lead: string): void {
    const other = seats.get(lead)
    if (other) drop(other)
  }

  function move(seat: Seat, lead: string): void {
    if (seat.lead === lead) return
    clear(lead)
    seats.delete(seat.lead)
    seat.lead = lead
    seat.shown = undefined
    seats.set(lead, seat)
    // What was pressed was meant for the session before.
    giveUp(seat)
  }

  /** With `isInPane`, the link is in the answer, for the mod to give to Claude Desktop's Browser pane (spec 0021, S3.6). */
  async function open(who: Caller, lead: unknown, own: Seat | undefined, isInPane: boolean): Promise<BrowserAnswer | { refused: string }> {
    if (!canSit(lead)) return { refused: SEAT_REFUSALS.session }
    if (!isInPane && !web.canOpen()) return { said: WEB_SAYS.unsupported }
    const seat = own ?? { key: randomBytes(16).toString('hex'), who, lead, presses: new Map() }
    if (own) {
      move(own, lead)
      keep(own)
    } else {
      clear(lead)
      seats.set(lead, seat)
    }
    let link: string | undefined
    const opened = await web.open(lead, isInPane ? given => void (link = given) : undefined)
    if (opened !== 'opened' && !own) drop(seat)
    const said = link === undefined ? WEB_SAYS[opened] : WEB_SAYS.beside
    // Its connection can have ended meanwhile, and the page its sign-in.
    if (seats.get(lead) !== seat) return { said }
    keep(seat)
    return { said, seat: seat.key, ...(link === undefined ? {} : { link }) }
  }

  function settle(seat: Seat, results: PressResult[]): void {
    for (const { id, result } of results) {
      const waiting = seat.presses.get(id)
      if (waiting?.isFetched) waiting.settle(result)
    }
  }

  function fetched(seat: Seat): Press[] {
    const now = [...seat.presses.values()].filter(({ isFetched }) => !isFetched)
    for (const waiting of now) {
      waiting.isFetched = true
      clearTimeout(waiting.timer)
      waiting.timer = setTimeout(waiting.settle, RESULT_MS)
    }
    return now.map(({ press }) => press)
  }

  async function listen(seat: Seat, signal: AbortSignal): Promise<BrowserAnswer> {
    // The mod has one such call at a time, so the one before has nobody left to hear it.
    seat.answerHeld?.({ presses: [] })
    const presses = fetched(seat)
    if (presses.length > 0 || signal.aborted) return { presses }
    clearTimeout(seat.timer)
    return new Promise(resolve => {
      const answer = (given: BrowserAnswer) => {
        clearTimeout(timer)
        signal.removeEventListener('abort', nothing)
        if (seat.answerHeld === answer) seat.answerHeld = undefined
        resolve(given)
      }
      const nothing = () => answer({ presses: [] })
      const timer = setTimeout(nothing, LISTEN_MS)
      signal.addEventListener('abort', nothing)
      seat.answerHeld = answer
    })
  }

  async function answer(who: Caller, engine: Args, signal: AbortSignal, meta: unknown): Promise<BrowserAnswer | { refused: string }> {
    const why = refusalOf(who, engine, meta)
    if (why) return { refused: why }
    const given = (engine.browser ?? {}) as Args
    const own = [...seats.values()].find(seat => seat.key === given.seat && seat.who === who)
    if (given.open) {
      const opened = await open(who, (given.open as Args).session, own, (given.open as Args).isInPane === true)
      return 'said' in opened && who.olderCopy ? { ...opened, said: `${opened.said} ${chatCopyIsOld(who.olderCopy)}` } : opened
    }
    if (!own) return { refused: SEAT_REFUSALS.seat }
    if (given.leave) {
      drop(own)
      return {}
    }
    if (!web.isOpen()) {
      drop(own)
      return { isOver: true }
    }
    if (given.move) {
      const lead = (given.move as Args).session
      if (!canSit(lead)) return { refused: SEAT_REFUSALS.session }
      move(own, lead)
    } else if (given.state) {
      const shown = shownOf(own.lead, given.state)
      if (!shown) return { refused: SEAT_REFUSALS.state }
      own.shown = shown
    } else {
      settle(own, only<PressResult>(object(given.listen).results, isResult))
      const heard = await listen(own, signal)
      if (!heard.isOver) keep(own)
      return heard
    }
    keep(own)
    return {}
  }

  function press(seat: Seat, act: PressAct): Promise<Checked<true> | undefined> {
    const id = randomBytes(16).toString('hex')
    return new Promise(resolve => {
      const settle = (result?: Came) => {
        clearTimeout(waiting.timer)
        seat.presses.delete(id)
        resolve(result === undefined ? undefined : result === 'done' ? { value: true } : { error: wordsFor(act, result) })
      }
      // One that nobody fetched is withdrawn, so it is never applied later.
      const waiting: Waiting = { press: { ...act, id }, isFetched: false, settle, timer: setTimeout(settle, FETCH_MS, 'unheard') }
      seat.presses.set(id, waiting)
      if (seat.answerHeld) seat.answerHeld({ presses: fetched(seat) })
    })
  }

  // Its own members, and one left behind that a card of its roster is about. Both are read at each look.
  function membersOf({ who, shown }: Seat): DispatchRecord[] {
    const { own, left } = members.ofConnection(who.connection)
    const cards = shown && 'value' in shown.roster ? (shown.roster.value?.cards ?? []) : []
    const about = new Set(cards.map(card => memberOf(card, [...own, ...left], Date.now())?.id))
    return [...own, ...left.filter(({ id }) => about.has(id))]
  }

  function of(lead: string): SeatLead | undefined {
    const seat = seats.get(lead)
    const shown = seat?.shown
    if (!seat || !shown) return undefined
    const { pulls, roster, ticks, review, level, moves } = shown
    const named = new Map<string, Map<number, GhPr>>()
    for (const row of pulls.named) named.set(row.repo.toLowerCase(), (named.get(row.repo.toLowerCase()) ?? new Map()).set(row.number, row))
    const answers = { base: new Map(pulls.base.map(row => [row.number, row])), named, pinned: pulls.pinned }
    return {
      who: seat.who,
      sources: {
        leads: { roster: () => roster, ticks: () => ticks, review: () => review, autonomy: () => level },
        members: { of: () => membersOf(seat), figures: members.figures },
        pullRequests: { look: () => ({ cards: 'value' in roster ? (roster.value?.cards ?? []) : [], answers, isDown: pulls.isDown }) },
        moves: movesFrom(moves.map(({ name, value }) => ({ name, value, move: value as 'waiting' | 'idle' }))),
      },
      press: act => press(seat, act),
    }
  }

  return {
    async call(who, engine, signal, meta) {
      try {
        return { text: JSON.stringify(await answer(who, engine, signal, meta)) }
      } catch (problem) {
        files.error('tool status', problem)
        return { refused: REFUSALS.service }
      }
    },
    live: () =>
      [...seats.values()].flatMap(({ lead, shown }) => {
        if (!shown) return []
        const name = oneLine(shown.name, 80)
        return [{ lead, label: name ? `${name} (${lead.slice(0, 8)})` : lead.slice(0, 8), updatedAt: shown.at }]
      }),
    of,
    release(caller) {
      for (const seat of [...seats.values()]) if (seat.who === caller) drop(seat)
    },
    held: () => [...seats.values()].filter(({ answerHeld }) => answerHeld).length,
    letGo() {
      for (const seat of seats.values()) seat.answerHeld?.({ presses: [] })
    },
    over() {
      for (const seat of [...seats.values()]) drop(seat)
    },
  }
}
