// What the Brigade panel shows of one lead (docs/spec/0020-brigade-panel-antigravity.md,
// S6.3, `panel_snapshot`). The rules are the mod's own; this brings them one lead's state
// and cuts the answer to what the panel draws. It carries no path, no connection and no
// card's link to a session.

import { flaggedRows, historyRows, HISTORY_PAGE, LEVEL_NAMES, markAllSet, MAX_ENTRIES, markKey, reviewCards, searchWords } from '../decisions.ts'
import type { Row } from '../decisions.ts'
import { chatLink, harnessName, memberCards, memberOf, memberWord } from '../dispatch.ts'
import { quickAction, quickDigest } from '../quick.ts'
import { linearLabel, linearSlug, linearUrl, linkLabel, linkUrl, oneLine, parseLinear, parseLink, parsePlainLink } from '../roster.ts'
import type { Card, Todo } from '../types'
import { burnEnd, cardPrs, movedLook, prRows, shiftBurn, statusOf, waitingCount } from '../view.ts'
import type { Moves, PrRow } from '../view.ts'
import { isLive } from './files.ts'
import type { DispatchRecord, Request } from './files.ts'
import type { Leads } from './leads.ts'
import type { Members } from './members.ts'
import type { PullRequests } from './pulls.ts'
import type { Graph, Usage } from './usage.ts'

/** The most of a request's input that the panel has before it asks for the rest. */
export const MAX_SHOWN_INPUT = 2000

/** The permission requests that wait on this lead. Those of a member it left behind wait until it takes that one over. */
export const requestsOf = (members: readonly DispatchRecord[]): { member: DispatchRecord; request: Request }[] =>
  members.flatMap(member => (member.request && isLive(member) && !member.leadGone ? [{ member, request: member.request }] : []))

/** What the owner chose in the panel of what there is to see. */
export type Wanted = { historyPages?: unknown; search?: unknown; skipped?: unknown }

/** Where one lead's panel comes from. `moves` is for a lead whose own session says them. */
export type Sources = { leads: Pick<Leads, 'roster' | 'ticks' | 'review' | 'autonomy'>; members: Pick<Members, 'of' | 'figures'>; pullRequests: Pick<PullRequests, 'look'>; usage: Pick<Usage, 'plans'>; moves?: Moves }

/** One lead's whole panel, but for its requests, which the panel's own page has a say in. `canOpenChats` is whether this computer can open a Codex chat. */
export function viewOf({ leads, members, pullRequests, usage, moves: said }: Sources, connection: string, lead: string, wanted: Wanted, canOpenChats: boolean) {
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
  const { level, setAt, goal } = leads.autonomy(lead)
  const errors = {
    ...('error' in list ? { sessions: list.error, pullRequests: list.error } : 'error' in ticks ? { sessions: ticks.error } : {}),
    ...('error' in decisions ? { decisions: decisions.error } : {}),
  }
  const groups = prRows(looked.cards, new Set(), looked.answers.base, now, moves, looked.answers.named, undefined, looked.answers.pinned)
  // GRIM-415: each card's own pull requests, in the card's order, for its chip and its opened list.
  // A stack's layers count as their own cards' rows here (GRIM-415).
  const rows = [...groups.open, ...groups.draft, ...groups.merged, ...groups.closed].flatMap(r => r.stack ?? [r])
  const pullsOf = (i: number) => rows.filter(r => r.i === i).sort((a, b) => a.k - b.k).map(({ number, state, title, href, review }) => ({ number, state, title, url: href, review }))
  return {
    cards: [
      ...cards.map((card, i) => {
        const quick = quickAction(card, looked.answers, moves)
        const pulls = pullsOf(i)
        return { ...shownCard(card, moves), ...(pulls.length > 0 ? { pulls } : {}), ...shown(memberOf(card, own, now)), ...(quick ? { quickAction: { ...quick, quickDigest: quickDigest(quick.action, card.title, quick.line) } } : {}) }
      }),
      ...memberCards(cards, own, now).map(({ member, status }) => {
        const look = statusOf(status)
        return { title: member.name, work: member.issue ?? '', status, word: look?.word, group: look?.group, since: member.stateAt, ...shown(member) }
      }),
    ],
    todos: (roster?.todos ?? []).map(todo => shownTodo(todo, 'value' in ticks ? ticks.value : undefined)),
    pullRequests: { ...shownRows(groups), ...(looked.isDown ? { unavailable: true } : {}) },
    decisions: 'value' in decisions ? decisions.value : null,
    autonomy: { level, setAt, ...(goal === undefined ? {} : { goal }) },
    usage: usage.plans(),
    errors,
  }
}

// The mod takes a Claude Code member's moves from its session file. The service has its record alone.
const movesOf = (cards: readonly Card[], own: readonly DispatchRecord[], now: number): Moves =>
  new Map(
    cards.flatMap(card => {
      const state = memberOf(card, own, now)?.state
      return state === 'waiting' || state === 'idle' ? [[card.title, state] as const] : []
    }),
  )

function shownCard(card: Card, moves: Moves) {
  const { title, work, settings, status, since, repo, waitsOnLead } = card
  const look = movedLook(card, moves) ?? statusOf(status)
  // GRIM-415: every pull request the card carries, and the first as `pr` and `prState`, as before.
  const prs = cardPrs(card)
  const pr = prs[0]?.pr
  const prState = prs[0]?.prState
  return { title: oneLine(title, 80), work: oneLine(work, 300), settings: oneLine(settings, 300), status, word: look?.word, group: look?.group, since, pr, prState, repo, prs: prs.length > 0 ? prs : undefined, waitsOnLead }
}

function shownMember(member: DispatchRecord, now: number, graph: Graph | undefined, canOpenChats: boolean) {
  const { id, name, harness, repository, issue, leadGone } = member
  return { member: { id, name, harness: harnessName(harness), repository, issue, state: memberWord(member, now), isLive: isLive(member), leadGone, hasMessages: true, ...(canOpenChats && chatLink(member) ? { canOpen: true } : {}) }, graph }
}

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
    ...(link === undefined ? {} : { link, label, ...(url === undefined ? {} : { url }) }),
    isDone: ticks?.done.includes(id) ?? false,
    ...(tick ? { tickedAt: Number(tick.value) } : {}),
  }
}

/** The owner's Linear workspace, for the links to its items. */
export const ownSlug = () => linearSlug(process.env.GRIMOIRE_LINEAR_SLUG)

const shownRows = (groups: ReturnType<typeof prRows>) => {
  const one = ({ number, state, title, detail, href, review }: PrRow) => ({ number, state, title, ...detail, url: href, review })
  // GRIM-415: a stack's entry holds its layers, bottom first.
  const shown = (r: PrRow) => (r.stack === undefined ? one(r) : { ...one(r), stack: r.stack.map(one) })
  return { open: groups.open.map(shown), draft: groups.draft.map(shown), merged: groups.merged.map(shown), closed: groups.closed.map(shown) }
}

function decisionsOf(leads: Sources['leads'], lead: string, { historyPages, search, skipped }: Wanted) {
  const read = leads.review(lead)
  if ('error' in read) return read
  const { logs, states } = read.value
  const words = searchWords(typeof search === 'string' ? search : '')
  const skips = new Set(Array.isArray(skipped) ? skipped.slice(0, MAX_ENTRIES) : [])
  const pages = Number.isInteger(historyPages) ? Math.min(Math.max(historyPages as number, 1), MAX_ENTRIES / HISTORY_PAGE) : 1
  const shown = ({ entry }: Row) => ({ key: markKey(lead, entry.id, entry.at), ...entry, levelName: LEVEL_NAMES[entry.level], mark: states.get(markKey(lead, entry.id, entry.at)) })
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
