// The Claude Code leads in the browser panel (brigade-panel C31 and C102).
// Such a lead's mod keeps its state and its level, and reports them signed with its pane key
// (./reports.ts). A seat carries none of it: once the owner typed `/brigade` or opened the panel
// beside Claude's chat, the mod has one here to open the page, or for a page elsewhere, and to fetch the owner's presses, through `status` calls with an
// `engine` input. It is in memory alone, for as long as it lasts.

import { randomBytes } from 'node:crypto'
import { SESSION_ID } from '../roster.ts'
import type { BrowserAnswer, GuestAct, Press, PressAct, PressResult } from '../start-run.ts'
import { chatCopyIsOld } from './copies.ts'
import { openFiles } from './files.ts'
import { conversationOf } from './leads.ts'
import type { Checked, Leads, Listed } from './leads.ts'
import type { Answer, Args, Caller } from './members.ts'
import { isOwnConfig } from './ports.ts'
import { listed } from './reports.ts'
import type { Report, Reports } from './reports.ts'
import type { Web } from './web.ts'
import { LEAD_REFUSALS, REFUSALS, SEAT_REFUSALS, WEB_SAYS } from './words.ts'

/** One lead as the panel draws it. A press that asks something of the mod goes through `press`. */
export type SeatLead = {
  who: Caller
  sources: Report['sources']
  /** Undefined when nobody can tell whether the press did anything. */
  press(act: PressAct | GuestAct, signal?: AbortSignal): Promise<Checked<true | 'waiting'> | undefined>
}

export type Seats = {
  /** Answers one call of a mod, with what its `engine` input holds. */
  call(who: Caller, engine: Args, signal: AbortSignal, meta: unknown): Promise<Answer>
  /** The leads with a seat whose mod has reported its state. */
  live(): Listed[]
  of(lead: string): SeatLead | undefined
  /** Whether this connection has a seat, also one whose chat has reported nothing under its new id yet. */
  has(who: Caller): boolean
  /** The page in this connection's chat asks for what it shows. Call what comes back once that is answered. */
  pageAsks(who: Caller): () => void
  /** The connection ended or starts over. */
  release(caller: Caller): void
  /** How many calls wait for a press. None of them holds up a restart. */
  held(): number
  /** Answers each of those now, because a restart is asked for. */
  letGo(): void
  /** No page is signed in, no phone is in the room and no link waits. */
  over(): void
}

/** How long a seat lasts after its last call. */
const SEAT_MS = 15 * 1000
const LISTEN_MS = 10 * 1000
/** How long a page in a chat counts as open after its last answer: it asks again 5 seconds later, and Claude can take 10 to let that through. */
const PAGE_MS = 30 * 1000
/** How long a press waits for the mod to fetch it, and then for what came of it. */
const FETCH_MS = 5 * 1000
const RESULT_MS = 15 * 1000
/** How many characters of presses one answer holds. Claude Code saves one of more than 50,000 to a file, and past 100,000 the mod gets none of it (MOD_CAP, ./snapshot.ts). */
const ANSWER_MAX = 45_000

type Waiting = { press: Press; isFetched: boolean; timer: NodeJS.Timeout; settle(result?: Came): void }

/** What came of a press: what the mod says, or that it never heard of it. */
type Came = PressResult['result'] | 'unheard'

/** The place of one session in the panel. A model shares its connection with its mod, and the key tells the mod's calls from the model's. */
type Seat = {
  key: string
  who: Caller
  lead: string
  presses: Map<string, Waiting>
  /** Answers the call that waits for a press. */
  answerHeld?: (given: BrowserAnswer) => void
  timer?: NodeJS.Timeout
}

const object = (v: unknown) => (typeof v === 'object' && v !== null ? v : {}) as Args
const isResult = ({ id, result }: Args) => typeof id === 'string' && ['done', 'waiting', 'changed', 'no room', 'unwritten', 'unsaved', 'refused'].includes(result as string)

/** What the panel says of a press that changed nothing, or of a level that is set but not saved, as it says it of any lead. */
function wordsFor(asked: PressAct | GuestAct, result: Exclude<Came, 'done' | 'waiting'>): string {
  // A mod from before guests refuses each of their presses.
  if (asked.act === 'guest') return result === 'refused' ? SEAT_REFUSALS.guest : wordsFor(asked.press, result)
  const { act } = asked
  if (result === 'unheard') return SEAT_REFUSALS.unheard
  if (result === 'unwritten') return LEAD_REFUSALS.unwritten
  if (result === 'unsaved') return LEAD_REFUSALS.levelUnsaved
  if (result === 'no room') return LEAD_REFUSALS.marksFull
  if (result === 'refused') return SEAT_REFUSALS.refused
  return { level: SEAT_REFUSALS.level, mark: LEAD_REFUSALS.entry, mark_all: LEAD_REFUSALS.changed, tick: LEAD_REFUSALS.todo, say: SEAT_REFUSALS.refused, write: SEAT_REFUSALS.refused }[act]
}

/**
 * Why a call is none of a mod's. Any client can call `status` with any input. This takes none of an app's chat, which has no mod, nor a
 * member's, which is no lead, but where `takesMember` says so and
 * its client is Claude Code: voice runs there in a member's chat too.
 */
export function refusalOf(who: Caller, engine: Args, meta: unknown, takesMember = false): string | undefined {
  const from = conversationOf(meta)
  if ('refused' in from) return from.refused
  if (who.host || who.isStranger || (who.member && !(takesMember && who.client === 'claude-code')) || from.lead !== undefined) return SEAT_REFUSALS.client
  return isOwnConfig(engine.config) ? undefined : REFUSALS.config
}

export function openSeats({ folder, leads, reports, web, portSays = () => undefined }: { folder: string; leads: Pick<Leads, 'callerOf'>; reports: Pick<Reports, 'of'>; web: Pick<Web, 'canOpen' | 'open' | 'isOpen' | 'moved' | 'endKept'>; /** What to say of the port beside a page that opened. */ portSays?(): string | undefined }): Seats {
  /** By its lead. */
  const seats = new Map<string, Seat>()
  const files = openFiles(folder)
  const pages = new WeakMap<Caller, { asking: number; until: number }>()
  const hasPage = (who: Caller) => {
    const page = pages.get(who)
    return page !== undefined && (page.asking > 0 || Date.now() < page.until)
  }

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
    // The page that this chat opened stays its own, so that its next open still ends it.
    web.moved(seat.lead, lead)
    seat.lead = lead
    seats.set(lead, seat)
    // What was pressed was meant for the session before.
    giveUp(seat)
  }

  function seatOf(who: Caller, lead: string, own: Seat | undefined): Seat {
    if (own) move(own, lead)
    else clear(lead)
    const seat = own ?? { key: randomBytes(16).toString('hex'), who, lead, presses: new Map() }
    seats.set(lead, seat)
    if (own) keep(own)
    return seat
  }

  /** With `isInPane`, the link is in the answer, for the mod to give to Claude Desktop's Browser pane (docs/security/brigade.md, "The Brigade panel in a browser"). */
  async function open(who: Caller, lead: unknown, own: Seat | undefined, isInPane: boolean): Promise<BrowserAnswer | { refused: string }> {
    if (!canSit(lead)) return { refused: SEAT_REFUSALS.session }
    if (!isInPane && !web.canOpen()) return { said: WEB_SAYS.unsupported }
    const seat = seatOf(who, lead, own)
    let link: string | undefined
    const opened = await web.open(lead, isInPane ? given => void (link = given) : undefined)
    if (opened !== 'opened' && !own) drop(seat)
    const beside = opened === 'opened' && !isInPane ? portSays() : undefined
    const said = `${link === undefined ? WEB_SAYS[opened] : WEB_SAYS.beside}${beside === undefined ? '' : ` ${beside}`}`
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

  /** What the mod takes now: as much as one answer holds, and always one. The mod asks for the rest about a second later. */
  function fetched(seat: Seat): Press[] {
    const now: Waiting[] = []
    let size = 0
    for (const waiting of seat.presses.values()) {
      if (waiting.isFetched) continue
      size += JSON.stringify(waiting.press).length
      if (now.length > 0 && size > ANSWER_MAX) break
      now.push(waiting)
    }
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
      // This timer keeps no process open. The address that the service listens on does that, held call or not.
      timer.unref()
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
    if (given.sit) {
      const lead = (given.sit as Args).session
      if (!canSit(lead)) return { refused: SEAT_REFUSALS.session }
      const seat = seatOf(who, lead, own)
      keep(seat)
      return { seat: seat.key }
    }
    // It only closes, so it needs no seat.
    if (given.signOut === true) return { said: web.endKept() ? WEB_SAYS.signedOut : WEB_SAYS.signOutUnsaved }
    if (!own) return { refused: SEAT_REFUSALS.seat }
    if (given.leave) {
      drop(own)
      return {}
    }
    if (!web.isOpen() && !hasPage(who)) {
      drop(own)
      return { isOver: true }
    }
    if (given.move) {
      const lead = (given.move as Args).session
      if (!canSit(lead)) return { refused: SEAT_REFUSALS.session }
      move(own, lead)
    } else if (given.state) {
      // An older copy's mod told its state here, with no signature.
      return { refused: SEAT_REFUSALS.state }
    } else {
      const { results } = object(given.listen)
      settle(own, Array.isArray(results) ? results.filter(one => isResult(object(one))) : [])
      const heard = await listen(own, signal)
      if (!heard.isOver) keep(own)
      return heard
    }
    keep(own)
    return {}
  }

  function press(seat: Seat, act: PressAct | GuestAct, signal?: AbortSignal): Promise<Checked<true | 'waiting'> | undefined> {
    const id = randomBytes(16).toString('hex')
    return new Promise(resolve => {
      const settle = (result?: Came) => {
        clearTimeout(waiting.timer)
        signal?.removeEventListener('abort', withdraw)
        seat.presses.delete(id)
        resolve(result === undefined ? undefined : result === 'done' ? { value: true } : result === 'waiting' ? { value: 'waiting' } : { error: wordsFor(act, result) })
      }
      // One that nobody fetched is withdrawn, so it is never applied later.
      const waiting: Waiting = { press: { ...act, id }, isFetched: false, settle, timer: setTimeout(settle, FETCH_MS, 'unheard') }
      // Nor is one whose page was sent away before the mod fetched it.
      const withdraw = () => { if (!waiting.isFetched) settle('unheard') }
      seat.presses.set(id, waiting)
      if (signal?.aborted) return withdraw()
      signal?.addEventListener('abort', withdraw, { once: true })
      if (seat.answerHeld) seat.answerHeld({ presses: fetched(seat) })
    })
  }

  /** What the seat's own connection reported of the session the seat is for. */
  function reportOf({ who, lead }: Seat): Report | undefined {
    const report = reports.of(who)
    return report?.session === lead ? report : undefined
  }

  function of(lead: string): SeatLead | undefined {
    const seat = seats.get(lead)
    const report = seat && reportOf(seat)
    if (!report) return undefined
    return { who: seat.who, sources: report.sources, press: (act, signal) => press(seat, act, signal) }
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
      [...seats.values()].flatMap(seat => {
        const report = reportOf(seat)
        return report ? [listed(report, seat.who)] : []
      }),
    of,
    has: who => [...seats.values()].some(seat => seat.who === who),
    pageAsks(who) {
      const page = pages.get(who) ?? { asking: 0, until: 0 }
      pages.set(who, page)
      page.asking++
      return () => {
        page.asking--
        page.until = Date.now() + PAGE_MS
      }
    },
    release(caller) {
      for (const seat of [...seats.values()]) if (seat.who === caller) drop(seat)
    },
    held: () => [...seats.values()].filter(({ answerHeld }) => answerHeld).length,
    letGo() {
      for (const seat of seats.values()) seat.answerHeld?.({ presses: [] })
    },
    over() {
      for (const seat of [...seats.values()]) if (!hasPage(seat.who)) drop(seat)
    },
  }
}
