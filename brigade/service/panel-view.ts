// What the Brigade panel shows of one lead (docs/spec/brigade-panel/03-modules.md,
// `panel_snapshot`). The rules are the mod's own; this brings them one lead's state
// and cuts the answer to what the panel draws. It carries no path, no connection and no
// card's link to a session.

import { LEVEL_NAMES, reviewCards, shownDecisions } from '../decisions.ts'
import type { Cleared, Wanted } from '../decisions.ts'
import { movesOf, namedMember, sessionOfCard } from '../card-sessions.ts'
import type { Said, SessionOfCard } from '../card-sessions.ts'
import { chatLink, MAX_CARDS, memberCards, memberOf, memberWord } from '../dispatch.ts'
import { quickAction, quickDigest } from '../quick.ts'
import { linearLabel, linearSlug, linearUrl, linkLabel, linkUrl, oneLine, parseLinear, parseLink, parsePlainLink } from '../roster.ts'
import type { Card, Todo, Warmth } from '../types'
import { burnEnd, compactionLine, prRows, shiftBurn, shownPulls, shownRows, waitingCount } from '../view.ts'
import { worktreeBranch } from '../start.ts'
import { cardLook, IN_TERMINAL } from '../view-model.mjs'
import type { MemberAct, Omitted, ViewCard, ViewGraph, ViewLeftover } from '../view-shape.mjs'
import { isLive } from './files.ts'
import type { DispatchRecord, Request } from './files.ts'
import type { Leads } from './leads.ts'
import type { Members } from './members.ts'
import type { Entry } from './owner-list.ts'
import type { PullRequests } from './pulls.ts'
import type { Sessions } from './sessions.ts'
import type { Gathered } from './snapshot.ts'
import type { Graph, Usage } from './usage.ts'
import { WAITS_ON } from './words.ts'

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
    // Nothing allows an input cut when held (brigade-service C28).
    canAllow: inputLength <= input.length,
  }))

/** The entries on the owner's list of these members (brigade-service C27). */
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

type InTerminal = ReturnType<Members['terminal']>

/** Where one lead's panel comes from. */
export type Sources = { leads: Pick<Leads, 'roster' | 'ticks' | 'review' | 'autonomy'>; members: Pick<Members, 'of' | 'leftovers' | 'figures' | 'rejoins' | 'terminal' | 'isInVoiceRoom'>; pullRequests: Pick<PullRequests, 'look'> & Partial<Pick<PullRequests, 'watched'>>; usage: Pick<Usage, 'plans'>
  /** For a Claude Code lead: what the engine's own files say of its cards' sessions, and the last reports in its chat. */
  sessions?: { look(): ReturnType<Sessions['look']> }
  reports?: readonly Said[]
  /** For one too: how many archived decisions its report leaves out. */
  archiveLeft?: number }

/** How long a prompt cache stays warm after the last call that read or wrote it. */
const CACHE_WARM_MS = 60 * 60 * 1000
/** When a member's cache goes cold: an hour after its last change of state, which a call to the model ends. Every
 *  harness has it, so a member of any of them that goes cold is seen (GRIM-531, lead decision 170). */
const warmUntilOf = ({ stateAt }: DispatchRecord): number => stateAt + CACHE_WARM_MS

/** What the service would take now for a member, from its owner or its lead. `terminal` and `take_back` are the owner's alone. */
const actsOf = (member: DispatchRecord, canOpenChats: boolean, { inTerminal, act }: InTerminal): MemberAct[] => [
  // Nothing stops, takes over or opens elsewhere one that the owner has in a terminal: its session runs there.
  ...(isLive(member) && inTerminal === undefined ? [member.leadGone ? ('take_over' as const) : ('stop' as const)] : []),
  ...(canOpenChats && inTerminal === undefined && chatLink(member) ? ['open' as const] : []),
  ...(act ? [act] : []),
]

/** The figures of a card's session that is no member, in the form that a member's have, from what its own transcript said (GRIM-678). */
function graphOf({ cache, meter }: SessionOfCard = {}, now: number): ViewGraph | undefined {
  const call = cache?.kind === 'call' ? (cache as Extract<Warmth, { kind: 'call' }>) : undefined
  const graph: ViewGraph = {
    ...(call && meter?.window !== undefined ? { used: call.tokens, full: compactionLine(meter.window, meter.compactAt).line } : {}),
    ...(call?.windowMs === undefined ? {} : { warmUntil: call.at + call.windowMs }),
    ...(meter?.burn ? { burn: shiftBurn(meter.burn, meter.at, now) } : {}),
  }
  return Object.keys(graph).length > 0 ? graph : undefined
}

/** What ./snapshot.ts makes one lead's snapshot of, but for what waits on the owner, which a page has a say in. `canOpenChats` is whether this computer can open a Codex chat, and `canOpenCards` whether it can open a card's link. `cleared` is for a page alone, as `shownDecisions` takes it. */
export function viewOf({ leads, members, pullRequests, usage, sessions, reports = [], archiveLeft = 0 }: Sources, connection: string, lead: string, wanted: Wanted, canOpenChats: boolean, canOpenCards = false, cleared?: Cleared | null): Omit<Gathered, 'requests' | 'ownerList'> {
  const now = Date.now()
  const kept = members.of(connection, lead)
  const inTerminals = new Map(kept.map(({ id }) => [id, members.terminal(id)]))
  // The record of one that the owner has in a terminal says `stopped`, for an older copy of the service (docs/adr/0094).
  const own = kept.map(member => (inTerminals.get(member.id)?.inTerminal === undefined ? member : { ...member, state: IN_TERMINAL }))
  // Every member's figures are its program's, a Claude Code member's included (brigade-service C97).
  const shown = (found: { id: string } | undefined) => {
    if (!found) return {}
    const { settings, context, burn, burnSource, now: liveNow, stage } = members.figures(found.id) ?? {}
    const isTurnBurn = burnSource === 'turn' || burnSource === undefined
    // A live member's cold time stands without its context, as a program that never says its context still caches (GRIM-531).
    const isWarmable = isLive(found as DispatchRecord)
    const graph: Graph | undefined = (context || isWarmable) ? {
      ...context,
      ...(isWarmable && { warmUntil: warmUntilOf(found as DispatchRecord) }),
      ...(burn && { burn: shiftBurn(burn.columns, burn.at, burnEnd(now)), ...(isTurnBurn && { burnByTurn: true, burnExcludesSubagents: true }) }),
    } : undefined
    const terminal = inTerminals.get(found.id) ?? {}
    return { ...shownMember(found as DispatchRecord, now, graph, canOpenChats, terminal, liveNow, stage, members.isInVoiceRoom(found.id)), ...(settings ? { settings } : {}), ...(terminal.inTerminal === undefined ? {} : { since: terminal.inTerminal }) }
  }
  /** What an idle card's session waits on: its own run first, then the checks of its pull request (brigade-panel C186). */
  const waitOf = (word: string | undefined, member: { id: string; state?: unknown } | undefined, isChecking = false) => {
    if (word !== 'idle' || (member && member.state !== 'idle')) return {}
    if (member && members.figures(member.id)?.waitsOnRun) return { waitsOn: WAITS_ON.run }
    return isChecking ? { waitsOn: WAITS_ON.checks } : {}
  }
  const list = leads.roster(lead)
  const roster = 'value' in list ? list.value : undefined
  const ticks = leads.ticks(lead)
  const looked = pullRequests.look(connection, lead)
  const cards = roster?.cards ?? []
  const review = leads.review(lead)
  const decisions = 'error' in review ? review : { value: shownDecisions(review.value, lead, wanted, cleared) }
  const { found: known, links } = sessions?.look() ?? {}
  const moves = movesOf(cards, own, known, now)
  const { level, setAt, goal, guest } = leads.autonomy(lead)
  const errors = {
    ...('error' in list ? { sessions: list.error, pullRequests: list.error } : 'error' in ticks ? { sessions: ticks.error } : {}),
    ...('error' in decisions ? { decisions: decisions.error } : {}),
  }
  const groups = prRows(looked.cards, looked.answers.base, now, moves, looked.answers.named, looked.answers.pinned, looked.loose)
  // GRIM-415: each card's own pull requests, in the card's order, for its chip and its opened list. A stack's
  // layers are their own cards' rows here. The rest of each is in its row alone, so nothing is in the snapshot twice:
  // its repository says which row, when the card names one or has the same number in two.
  const rows = [...groups.open, ...groups.draft, ...groups.merged, ...groups.closed].flatMap(r => r.stack ?? [r])
  // Only the rows that `gh` answered for have counts.
  const answered = rows.filter(({ detail }) => detail.counts !== undefined).length
  const others = memberCards(cards, own, now, Infinity)
  const left = members.leftovers(kept)
  const omitted: Omitted[] = [
    ...(others.length > MAX_CARDS ? [{ at: 'cards', kept: cards.length + MAX_CARDS, total: cards.length + others.length, why: 'cap' as const }] : []),
    ...(left.length > MAX_LEFTOVERS ? [{ at: 'leftovers', kept: MAX_LEFTOVERS, total: left.length, why: 'cap' as const }] : []),
    ...(looked.isDown ? [{ at: 'pullRequests', kept: answered, total: rows.length, why: 'unavailable' as const }] : []),
    ...('value' in decisions && decisions.value.hasMoreHistory ? [{ at: 'decisions.history', kept: decisions.value.history.length, total: decisions.value.counts.history, why: 'page' as const }] : []),
    ...('value' in decisions && archiveLeft > 0 ? [{ at: 'decisions.archive', kept: decisions.value.counts.inAll, total: decisions.value.counts.inAll + archiveLeft, why: 'cap' as const }] : []),
  ]
  return {
    cards: [
      ...cards.map((card, i): ViewCard => {
        // The looked-up card has its member's repository when the lead named none (GRIM-646).
        const quick = quickAction(looked.cards[i], looked.answers, moves)
        const pulls = shownPulls(rows, looked.cards[i], i)
        const member = memberOf(card, own, now)
        const graph = member ? undefined : graphOf(known?.get(card.title), now)
        const session = sessionOfCard(card, own, { known, links: canOpenCards ? links : undefined, moves, reports, now })
        return { ...shownCard(card), ...session, ...waitOf(session.word, member, looked.checking?.has(i)), ...(graph ? { graph } : {}), ...(pulls.length > 0 ? { pulls } : {}), ...shown(member), ...(quick ? { quickAction: { ...quick, quickDigest: quickDigest(quick.action, card.title, quick.line) } } : {}) }
      }),
      ...others.slice(0, MAX_CARDS).map(({ member, status }) => {
        const look = cardLook({ status, state: memberWord(member, now), isCard: false })
        return { title: member.name, work: member.issue ?? '', ...look, ...waitOf(look.word, member), since: member.stateAt, ...shown(member) }
      }),
    ],
    todos: (roster?.todos ?? []).map(todo => shownTodo(todo, 'value' in ticks ? ticks.value : undefined)),
    pullRequests: { ...shownRows(groups), ...(looked.isDown ? { unavailable: true } : {}) },
    decisions: 'value' in decisions ? decisions.value : null,
    autonomy: { level, setAt, ...(goal === undefined ? {} : { goal }), ...(guest === undefined ? {} : { guest }) },
    usage: usage.plans(),
    leftovers: left.slice(0, MAX_LEFTOVERS).map(shownLeftover),
    rejoins: members.rejoins(kept),
    errors,
    omitted,
  }
}

function shownCard(card: Card) {
  const { title, work, settings, since, waitsOnLead } = card
  return { title: oneLine(title, 80), work: oneLine(work, 300), settings: oneLine(settings, 300), since, waitsOnLead }
}

function shownMember(member: DispatchRecord, now: number, graph: Graph | undefined, canOpenChats: boolean, terminal: InTerminal, liveNow?: { label: string; since: number }, stage?: string, isInVoiceRoom = false) {
  const named = namedMember(member, now)
  const { inTerminal } = terminal
  return {
    member: {
      ...named,
      acts: actsOf(member, canOpenChats, terminal),
      ...(named.state === 'working' && liveNow !== undefined ? { now: liveNow } : {}),
      ...(named.isLive && stage !== undefined ? { stage } : {}),
      ...(inTerminal !== undefined ? { inTerminal } : {}),
      ...(isInVoiceRoom ? { inVoiceRoom: true } : {}),
    },
    graph,
  }
}

/** The branch is the one its start made, whatever its worktree is on now. */
const shownLeftover = ({ id, name, repository, state, stateAt }: DispatchRecord): ViewLeftover => ({ member: id, name, repository, branch: worktreeBranch(name), state, endedAt: stateAt })

function shownTodo({ id, text, session, link }: Todo, ticks?: { ticking: readonly { name: string; value: string }[]; done: readonly string[] }) {
  // A plain link (brigade-panel C29) gives its checked address and its host-first label.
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


const counted = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** The sessions that wait on the owner, by name, for the panel in Claude's chat: those that ask for a permission or to rejoin, and those that an open to-do is about. */
export function waitingOf({ leads, members }: Pick<Sources, 'leads' | 'members'>, connection: string, lead: string, entries: readonly Entry[]): string[] {
  const own = members.of(connection, lead)
  const [list, ticks] = [leads.roster(lead), leads.ticks(lead)]
  const over = 'value' in ticks ? [...ticks.value.done, ...ticks.value.ticking.map(({ name }) => name)] : []
  const todos = 'value' in list ? (list.value?.todos ?? []).filter(({ id }) => !over.includes(id)) : []
  const names = [...requestsOf(own).map(({ member }) => member.name), ...entriesOf(entries, own).map(({ name }) => name), ...members.rejoins(own).map(({ name }) => name), ...todos.flatMap(({ session }) => session ?? [])]
  return [...new Set(names.map(name => oneLine(name, 80)))]
}

/** What the lead gets when it opens the panel, and the page while it stands in the chat. Counts alone: no text of a member or a file. */
export function countsOf({ leads, members }: { leads: Sources['leads']; members: Pick<Members, 'of'> }, connection: string, lead: string): string[] {
  const own = members.of(connection, lead)
  const [list, ticks, review] = [leads.roster(lead), leads.ticks(lead), leads.review(lead)]
  const { level } = leads.autonomy(lead)
  const todos = 'value' in list && 'value' in ticks ? counted(waitingCount(list.value?.todos ?? [], ticks.value.done, ticks.value.ticking), 'to-do') : 'to-dos that cannot be read'
  return [
    counted(own.filter(isLive).length, 'live member'),
    todos,
    counted(requestsOf(own).length, 'waiting request'),
    'value' in review ? `${counted(reviewCards(review.value.logs, lead, review.value.states, new Set(), []).cards.length, 'decision')} to review` : 'decisions that cannot be read',
    `autonomy level: ${LEVEL_NAMES[level]}`,
  ]
}
