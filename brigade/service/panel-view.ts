// What the Brigade panel shows of one lead (docs/spec/0020-brigade-panel-antigravity.md,
// S6.3, `panel_snapshot`). The rules are the mod's own; this brings them one lead's state
// and cuts the answer to what the panel draws. It carries no path, no connection and no
// card's link to a session.

import { flaggedRows, historyRows, HISTORY_PAGE, LEVEL_NAMES, markAllSet, MAX_ENTRIES, markKey, reviewCards, searchWords } from '../decisions.ts'
import type { Row } from '../decisions.ts'
import { chatLink, harnessName, liveOf, MAX_CARDS, memberCards, memberOf, memberWord } from '../dispatch.ts'
import { quickAction, quickDigest } from '../quick.ts'
import { linearLabel, linearSlug, linearUrl, linkLabel, linkUrl, oneLine, parseLinear, parseLink, parsePlainLink } from '../roster.ts'
import type { Card, Todo } from '../types'
import { burnEnd, drawnTitle, movesFrom, prRows, shiftBurn, shownPulls, shownRows, waitingCount } from '../view.ts'
import type { Moves } from '../view.ts'
import { worktreeBranch } from '../start.ts'
import { cardLook } from '../view-model.mjs'
import type { MemberAct, Omitted, ViewCard, ViewLeftover, ViewReport } from '../view-shape.mjs'
import { isLive } from './files.ts'
import type { DispatchRecord, Request } from './files.ts'
import type { Leads } from './leads.ts'
import type { Members } from './members.ts'
import type { Entry } from './owner-list.ts'
import type { PullRequests } from './pulls.ts'
import type { Sessions } from './sessions.ts'
import type { Gathered } from './snapshot.ts'
import type { Graph, Usage } from './usage.ts'

/** The most of a request's input that the panel has before it asks for the rest. */
export const MAX_SHOWN_INPUT = 2000
/** The most worktrees that ended members left which a snapshot names, the newest of them. */
const MAX_LEFTOVERS = 50

/** The permission requests that wait on this lead. Those of a member it left behind wait until it takes that one over. */
export const requestsOf = (members: readonly DispatchRecord[]): { member: DispatchRecord; request: Request }[] =>
  members.flatMap(member => (member.request && isLive(member) && !member.leadGone ? [{ member, request: member.request }] : []))

/** What is said of each waiting request. A page adds what it did with it. */
export const requestFields = (own: readonly DispatchRecord[]) =>
  requestsOf(own).map(({ member, request: { id, kind, title, input, inputLength, options } }) => ({
    id, member: member.id, name: member.name, kind, title, options,
    input: input.slice(0, MAX_SHOWN_INPUT),
    fullLength: inputLength,
    // Nothing allows an input cut when held (spec 0033, S5.2).
    canAllow: inputLength <= input.length,
  }))

/** The entries on the owner's list of these members (spec 0033, S5.1). */
export const entriesOf = (entries: readonly Entry[], own: readonly DispatchRecord[]) => entries.filter(entry => own.some(({ id }) => id === entry.member))

/** What is said of each entry on the owner's list, in the form `requestFields` gives a request. */
export const entryFields = (entries: readonly Entry[], own: readonly DispatchRecord[]) =>
  entriesOf(entries, own).map(({ id, member, name, kind, title, lines, isCut, input, note, why, at }) => ({
    id, member, name, kind, title, lines, why, at, ...(note ? { note } : {}),
    // An entry from before a restart has no input: the service keeps none on disk.
    input: (input ?? '').slice(0, MAX_SHOWN_INPUT),
    fullLength: (input ?? '').length,
    isCut,
    isKept: input !== undefined,
    canAllow: !isCut && input !== undefined,
  }))

/** What the owner chose in the panel of what there is to see. */
export type Wanted = { historyPages?: unknown; search?: unknown; skipped?: unknown }

/** Where one lead's panel comes from. `moves` is for a lead whose own session says them. */
export type Sources = { leads: Pick<Leads, 'roster' | 'ticks' | 'review' | 'autonomy'>; members: Pick<Members, 'of' | 'leftovers' | 'figures'>; pullRequests: Pick<PullRequests, 'look'>; usage: Pick<Usage, 'plans'>; moves?: Moves
  /** For a Claude Code lead: what the engine's own files say of its cards' sessions, and the last reports in its chat. */
  sessions?: { look(): ReturnType<Sessions['look']> }
  reports?: readonly Said[] }

/** A report that came into the lead's chat, as the mod keeps it. */
export type Said = { from: string; line: string; at: string }

/** A decision's name in the snapshot: its number and its time, without the lead's session, which a mark's own key has. */
export const entryKey = ({ id, at }: { id: string; at: number }) => `${id} ${at}`

/** What the service would take now for a member, from its owner or its lead. */
const actsOf = (member: DispatchRecord, canOpenChats: boolean): MemberAct[] => [
  ...(isLive(member) ? [member.leadGone ? ('take_over' as const) : ('stop' as const)] : []),
  ...(canOpenChats && chatLink(member) ? ['open' as const] : []),
]

/** What ./snapshot.ts makes one lead's snapshot of, but for what waits on the owner, which a page has a say in. `canOpenChats` is whether this computer can open a Codex chat. */
export function viewOf({ leads, members, pullRequests, usage, moves: said, sessions, reports = [] }: Sources, connection: string, lead: string, wanted: Wanted, canOpenChats: boolean): Omit<Gathered, 'requests' | 'ownerList'> {
  const now = Date.now()
  const own = members.of(connection, lead)
  // Every member's figures are its program's, a Claude Code member's included (docs/spec/0043-brigade-claude-on-acp.md, S7.3).
  const shown = (found: { id: string } | undefined) => {
    if (!found) return {}
    const { settings, context, burn } = members.figures(found.id) ?? {}
    const graph: Graph | undefined = context && {
      ...context,
      ...(burn && { burn: shiftBurn(burn.columns, burn.at, burnEnd(now)), burnByTurn: true }),
    }
    return { ...shownMember(found as DispatchRecord, now, graph, canOpenChats), ...(settings ? { settings } : {}) }
  }
  const list = leads.roster(lead)
  const roster = 'value' in list ? list.value : undefined
  const ticks = leads.ticks(lead)
  const looked = pullRequests.look(connection, lead)
  const cards = roster?.cards ?? []
  const moves = said ?? movesOf(cards, own, now)
  const decisions = decisionsOf(leads, lead, wanted)
  const known = sessions?.look()
  const { level, setAt, goal } = leads.autonomy(lead)
  const errors = {
    ...('error' in list ? { sessions: list.error, pullRequests: list.error } : 'error' in ticks ? { sessions: ticks.error } : {}),
    ...('error' in decisions ? { decisions: decisions.error } : {}),
  }
  const groups = prRows(looked.cards, new Set(), looked.answers.base, now, moves, looked.answers.named, undefined, looked.answers.pinned)
  // GRIM-415: each card's own pull requests, in the card's order, for its chip and its opened list. A stack's
  // layers are their own cards' rows here. The rest of each is in its row alone, so nothing is in the snapshot twice:
  // its repository says which row, when the card names one or has the same number in two.
  const rows = [...groups.open, ...groups.draft, ...groups.merged, ...groups.closed].flatMap(r => r.stack ?? [r])
  // Only the rows that `gh` answered for have counts.
  const answered = rows.filter(({ detail }) => detail.counts !== undefined).length
  const others = memberCards(cards, own, now, Infinity)
  const left = members.leftovers(own)
  const omitted: Omitted[] = [
    ...(others.length > MAX_CARDS ? [{ at: 'cards', kept: cards.length + MAX_CARDS, total: cards.length + others.length, why: 'cap' as const }] : []),
    ...(left.length > MAX_LEFTOVERS ? [{ at: 'leftovers', kept: MAX_LEFTOVERS, total: left.length, why: 'cap' as const }] : []),
    ...(looked.isDown ? [{ at: 'pullRequests', kept: answered, total: rows.length, why: 'unavailable' as const }] : []),
    ...('value' in decisions && decisions.value.hasMoreHistory ? [{ at: 'decisions.history', kept: decisions.value.history.length, total: decisions.value.counts.history, why: 'page' as const }] : []),
  ]
  return {
    cards: [
      ...cards.map((card, i): ViewCard => {
        const quick = quickAction(card, looked.answers, moves)
        const pulls = shownPulls(rows, card, i)
        const member = memberOf(card, own, now)
        const look = cardLook({ status: card.status, state: member && memberWord(member, now), move: moves.get(card.title), isCard: true })
        const its = known?.get(card.title)
        const report = lastReport(reports, card.title, its?.session?.name)
        return { ...shownCard(card), ...look, ...its, ...(report ? { report } : {}), ...(pulls.length > 0 ? { pulls } : {}), ...shown(member), ...(quick ? { quickAction: { ...quick, quickDigest: quickDigest(quick.action, card.title, quick.line) } } : {}) }
      }),
      ...others.slice(0, MAX_CARDS).map(({ member, status }) => {
        const look = cardLook({ status, state: memberWord(member, now), isCard: false })
        return { title: member.name, work: member.issue ?? '', ...look, since: member.stateAt, ...shown(member) }
      }),
    ],
    todos: (roster?.todos ?? []).map(todo => shownTodo(todo, 'value' in ticks ? ticks.value : undefined)),
    pullRequests: { ...shownRows(groups), ...(looked.isDown ? { unavailable: true } : {}) },
    decisions: 'value' in decisions ? decisions.value : null,
    autonomy: { level, setAt, ...(goal === undefined ? {} : { goal }) },
    usage: usage.plans(),
    leftovers: left.slice(0, MAX_LEFTOVERS).map(shownLeftover),
    errors,
    omitted,
  }
}

// The mod reads a Claude Code member's moves from its record, by the same rule.
const movesOf = (cards: readonly Card[], own: readonly DispatchRecord[], now: number): Moves =>
  movesFrom(cards.flatMap(card => {
    const said = liveOf(card, own, now)
    return said ? [{ name: card.title, ...said }] : []
  }))

/** The newest report from a card's session, which signs with the card's title or with its own name. */
function lastReport(reports: readonly Said[], ...names: (string | undefined)[]): ViewReport | undefined {
  const drawn = new Set(names.flatMap(name => (name === undefined ? [] : [drawnTitle(name)])))
  const last = reports.findLast(({ from }) => drawn.has(from))
  return last && { line: last.line, at: last.at }
}

function shownCard(card: Card) {
  const { title, work, settings, since, waitsOnLead } = card
  return { title: oneLine(title, 80), work: oneLine(work, 300), settings: oneLine(settings, 300), since, waitsOnLead }
}

function shownMember(member: DispatchRecord, now: number, graph: Graph | undefined, canOpenChats: boolean) {
  const { id, name, harness, repository, issue, leadGone } = member
  return { member: { id, name, harness: harnessName(harness), repository, issue, state: memberWord(member, now), isLive: isLive(member), ...(leadGone ? { leadGone } : {}), acts: actsOf(member, canOpenChats) }, graph }
}

/** The branch is the one its start made, whatever its worktree is on now. */
const shownLeftover = ({ id, name, repository, state, stateAt }: DispatchRecord): ViewLeftover => ({ member: id, name, repository, branch: worktreeBranch(name), state, endedAt: stateAt })

function shownTodo({ id, text, session, link }: Todo, ticks?: { ticking: readonly { name: string; value: string }[]; done: readonly string[] }) {
  // A plain link (spec 0047, S4.3) gives its checked address and its host-first label.
  const [onGithub, onLinear, plain] = [parseLink(link), parseLinear(link), parsePlainLink(link)]
  const url = onGithub ? linkUrl(onGithub) : plain ? plain.url : linearUrl(onLinear, ownSlug())
  const label = onGithub ? linkLabel(onGithub) : plain ? plain.label : onLinear && linearLabel(onLinear)
  const tick = ticks?.ticking.find(pair => pair.name === id)
  return {
    id,
    text: oneLine(text, 300),
    ...(session === undefined ? {} : { session: oneLine(session, 80) }),
    ...(link === undefined ? {} : { label, ...(url === undefined ? {} : { url }) }),
    isDone: ticks?.done.includes(id) ?? false,
    ...(tick ? { tickedAt: Number(tick.value) } : {}),
  }
}

/** The owner's Linear workspace, for the links to its items. */
export const ownSlug = () => linearSlug(process.env.GRIMOIRE_LINEAR_SLUG)

function decisionsOf(leads: Sources['leads'], lead: string, { historyPages, search, skipped }: Wanted) {
  const read = leads.review(lead)
  if ('error' in read) return read
  const { logs, states } = read.value
  const words = searchWords(typeof search === 'string' ? search : '')
  const skips = new Set(Array.isArray(skipped) ? skipped.slice(0, MAX_ENTRIES).map(key => `${lead} ${key}`) : [])
  const pages = Number.isInteger(historyPages) ? Math.min(Math.max(historyPages as number, 1), MAX_ENTRIES / HISTORY_PAGE) : 1
  const shown = ({ entry }: Row) => ({ key: entryKey(entry), ...entry, levelName: LEVEL_NAMES[entry.level], mark: states.get(markKey(lead, entry.id, entry.at)) })
  const queue = reviewCards(logs, lead, states, skips, words)
  const all = markAllSet(reviewCards(logs, lead, states, new Set(), []).cards)
  const history = historyRows(logs, words, pages)
  return {
    value: {
      toReview: queue.head ? { entry: shown(queue.head), ...(queue.answer ? { answer: shown(queue.answer) } : {}), place: queue.n } : null,
      flagged: flaggedRows(logs, states, words).map(shown),
      history: history.rows.map(shown),
      hasMoreHistory: history.more,
      counts: { toReview: queue.total, toReviewInAll: all.total, history: history.total },
      markAllDigest: all.hash,
      markAllCount: all.n,
    },
  }
}

const counted = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** What the lead gets when it opens the panel, and the page while it stands in the chat. Counts alone: no text of a member or a file. */
export function countsOf({ leads, members }: { leads: Leads; members: Pick<Members, 'of'> }, connection: string, lead: string): string[] {
  const own = members.of(connection, lead)
  const [list, ticks, review] = [leads.roster(lead), leads.ticks(lead), leads.toReview(lead)]
  const { level } = leads.autonomy(lead)
  const todos = 'value' in list && 'value' in ticks ? counted(waitingCount(list.value?.todos ?? [], ticks.value.done, ticks.value.ticking), 'to-do') : 'to-dos that cannot be read'
  return [
    counted(own.filter(isLive).length, 'live member'),
    todos,
    counted(requestsOf(own).length, 'waiting request'),
    'value' in review ? `${counted(review.value.total, 'decision')} to review` : 'decisions that cannot be read',
    `autonomy level ${level} (${LEVEL_NAMES[level]})`,
  ]
}
