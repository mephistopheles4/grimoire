// One lead's view snapshot, `brigade.view/1` (../view-shape.mjs), made from what ./panel-view.ts
// gathered: it checks that against the shape, leaves out what is not for this audience, and cuts the
// rest to the audience's cap in a fixed order, with each cut named in the header. Nothing checks the
// result of the cuts but ./snapshot.test.mts
// (docs/adr/0074-every-brigade-adapter-reads-one-snapshot.md, 0076, 0077).

import { createHash } from 'node:crypto'
import { newestReviews } from '../prs.ts'
import { emptySection, SECTION_TABS, VIEW_CAPS, VIEW_SCHEMA } from '../view-shape.mjs'
import { checkWatchedView } from '../watch-shape.ts'
import type { Audience, Omitted, Section, View, ViewRow, ViewSections } from '../view-shape.mjs'
import { randomMark } from './wakes.ts'

/** What was gathered of a lead, and what its gathering left out or could not read. */
export type Gathered = ViewSections & { errors: View['header']['errors']; omitted: Omitted[] }

export type Snapshots = {
  /**
   * The snapshot of the lead with this Brigade id, for one audience. `beside` is what its answer holds beside it, which its
   * number names too, and `room` how many bytes of the cap that takes. Throws when it has no header or level to go by.
   */
  seal(lead: string, audience: Audience, gathered: Gathered, beside?: object, room?: number): View
  /**
   * The snapshot for a Claude Code lead's mod: what the mod reads of it and no more, under `MOD_CAP` with what stands `beside` it.
   * Its header says `page`, since a mod's check of the header takes no third audience.
   */
  forMod(lead: string, gathered: Gathered, beside?: object): View
  /** One section of the lead's own snapshot, with the whole cap to itself. Its header tells of that section and the level alone. */
  part(lead: string, section: Section, gathered: Gathered, room?: number): ViewPart
  /** What names an answer with no lead in it. */
  mark(content: object): { epoch: string; version: number }
}

/** What the lead gets when it asks for one section. */
export type ViewPart = Pick<View, 'header' | 'autonomy'> & Partial<ViewSections>

/** A text of a card or a request this long stays whole when all else is cut and the snapshot is still over its cap. */
const SHORT_TEXT = 60
/** As much of the input of what waits stays when the page is over its cap, and SHORT_TEXT of it when that is not enough. The page reads a whole one by its id. */
const SHORT_INPUT = 200
/** How many contents of one lead's view keep their number. */
const MAX_KNOWN = 64
/**
 * The most bytes of an answer that a mod gets. Claude Code saves an answer of over 50,000 characters to a file, one for each
 * call, and past 100,000 gives the mod words about that file in its place (measured on 2.1.358, GRIM-756).
 */
export const MOD_CAP = 48 * 1024
const OVER_CAP = 'left out, as the whole view is over its size'

const bytesOf = (value: unknown) => Buffer.byteLength(JSON.stringify(value) ?? '')

/** Puts one cut in the list, in the place of an earlier one there. */
function note(omitted: Omitted[], cut: Omitted): void {
  const index = omitted.findIndex(({ at }) => at === cut.at)
  if (index < 0) omitted.push(cut)
  else omitted[index] = { ...cut, total: Math.max(cut.total, omitted[index]!.total) }
}

const layersOf = ({ open, draft, merged, closed }: ViewSections['pullRequests']): ViewRow[] =>
  [...open, ...draft, ...merged, ...closed].flatMap(row => (row.stack ? [row, ...row.stack] : [row]))

/** Takes one field off each of these, and notes how many had it. */
function strip<T extends object>(omitted: Omitted[], at: string, why: Omitted['why'], all: readonly T[], field: keyof T, isCut: (one: T) => boolean = () => true): void {
  const having = all.filter(one => one[field] !== undefined)
  const cut = having.filter(isCut)
  for (const one of cut) delete one[field]
  if (cut.length > 0) note(omitted, { at, kept: having.length - cut.length, total: having.length, why })
}

/** Takes the input off all that waits. */
function leaveOutInputs({ omitted, requests, ownerList }: Pick<Gathered, 'omitted' | 'requests' | 'ownerList'>): void {
  strip(omitted, 'requests.input', 'audience', requests, 'input')
  strip(omitted, 'ownerList.input', 'audience', ownerList, 'input')
}

/**
 * What the lead's own snapshot never has: a pull request's title, which is GitHub's text and which no lead tool gave
 * before (0076), the whole input of what waits, which is a read of its own, and what only a drawing needs.
 */
function forLead(view: View): void {
  // The mod's alone (GRIM-691).
  delete view.watch
  // The report's own count, which only the page draws.
  view.header.omitted = view.header.omitted.filter(({ at }) => at !== 'decisions.archive')
  const { omitted } = view.header
  const rows = layersOf(view.pullRequests)
  // A stack's entry repeats its top layer, which counts once.
  for (const row of rows) if ('stack' in row) delete row.title
  strip(omitted, 'pullRequests.title', 'audience', rows, 'title')
  leaveOutInputs({ ...view, omitted })
  // Of its own sessions alone it has figures: `read_context` gives the lead those of the others.
  strip(omitted, 'cards.graph', 'audience', view.cards, 'graph', ({ member }) => member === undefined)
  const graphs = view.cards.flatMap(({ graph }) => (graph ? [graph] : []))
  for (const field of ['burn', 'burnByTurn', 'burnExcludesSubagents'] as const) strip(omitted, `cards.graph.${field}`, 'audience', graphs, field)
  strip(omitted, 'cards.quickAction', 'audience', view.cards, 'quickAction')
  for (const field of ['status', 'session', 'model', 'cache', 'meter', 'report', 'canOpen'] as const) strip(omitted, `cards.${field}`, 'audience', view.cards, field)
  const members = view.cards.flatMap(({ member }) => (member ? [member] : []))
  for (const field of ['now', 'stage'] as const) strip(omitted, `cards.member.${field}`, 'audience', members, field)
}

const MOD_SECTIONS: readonly Section[] = ['cards', 'pullRequests']

/**
 * Leaves the mod what it reads: each card's look, member and pull requests for its watch, the last context for `read_context`,
 * and each pull request's state. The shape wants a card's `work`, so that stays as an empty text.
 */
function forWatch(view: View): void {
  view.cards = view.cards.map(({ title, status, word, group, since, pulls, member, meter }) => ({
    title, work: '', status, word, group, since, pulls,
    member: member && { id: member.id, name: member.name, harness: member.harness, repository: member.repository, state: member.state, isLive: member.isLive, acts: [] },
    meter: meter && { at: meter.at, window: meter.window, context: meter.context?.slice(-1) },
  }))
  for (const row of layersOf(view.pullRequests)) for (const field of ['title', 'url', 'review', 'age', 'below'] as const) delete row[field]
}

type Cut = (view: View, over: number) => void

/** The worktrees left behind, the first to end first. */
const cutLeftovers: Cut = ({ header, leftovers = [] }, over) => void trim(header.omitted, 'leftovers', leftovers, over)

/** The flagged decisions, the oldest first. */
const cutFlagged: Cut = ({ header, decisions }, over) => {
  if (decisions) trimOldest(header.omitted, 'decisions.flagged', decisions.flagged, over)
}

/** How many reviews of each pull request a mod's watch keeps when its snapshot is over its cap: the newest. */
const FEW_REVIEWS = 5

const cutReviews: Cut = ({ header, watch }) => {
  const prs = watch?.repos.flatMap(({ prs }) => prs) ?? []
  const total = prs.reduce((sum, { reviews }) => sum + reviews.length, 0)
  for (const pr of prs) pr.reviews = newestReviews(pr.reviews, FEW_REVIEWS)
  const kept = prs.reduce((sum, { reviews }) => sum + reviews.length, 0)
  if (kept < total) note(header.omitted, { at: 'watch.reviews', kept, total, why: 'cap' })
}

/** The last watched pull requests go among those that could not be read, so that the lead is told to look at them itself. */
const cutWatched: Cut = ({ header, watch }, over) => {
  const repos = watch?.repos ?? []
  const count = () => repos.reduce((sum, { prs }) => sum + prs.length, 0)
  const total = count()
  let gone = 0
  for (const { prs, unread } of [...repos].reverse()) {
    while (prs.length > 0 && gone < over) {
      const pr = prs.pop()!
      unread.push(pr.number)
      gone += bytesOf(pr) - bytesOf(pr.number)
    }
  }
  if (count() < total) note(header.omitted, { at: 'watch.prs', kept: count(), total, why: 'cap' })
}

const cutRows = (state: 'open' | 'draft' | 'merged' | 'closed'): Cut => ({ header, pullRequests }, over) =>
  void trim(header.omitted, `pullRequests.${state}`, pullRequests[state], over)

/** The cuts, in their order (0076): first the rows that matter least. */
const ROW_CUTS: readonly Cut[] = [
  ({ header, decisions }, over) => {
    if (decisions && trim(header.omitted, 'decisions.history', decisions.history, over, decisions.counts.history)) decisions.hasMoreHistory = true
  },
  cutRows('closed'),
  cutRows('merged'),
  ({ header, cards }) => {
    for (const field of ['graph', 'meter'] as const) strip(header.omitted, `cards.${field}`, 'cap', cards, field, ({ group }) => group === 'finished')
  },
  ({ header, ownerList, requests }) => {
    shortenInputs(header.omitted, 'ownerList.input', ownerList)
    shortenInputs(header.omitted, 'requests.input', requests)
  },
  view => {
    const open = view.todos.filter(({ isDone }) => !isDone)
    if (open.length < view.todos.length) note(view.header.omitted, { at: 'todos', kept: open.length, total: view.todos.length, why: 'cap' })
    view.todos = open
  },
]

/** Then whole sections, when the snapshot has every section. The flagged decisions go first: they grow with the log, and cut later they would cost each section before them (GRIM-598). */
const SECTION_CUTS: readonly Cut[] = [
  cutFlagged,
  cutLeftovers,
  view => {
    if (view.usage.length > 0) note(view.header.omitted, { at: 'usage', kept: 0, total: view.usage.length, why: 'cap' })
    view.usage = []
  },
  view => {
    if (!view.decisions) return
    const { counts } = view.decisions
    view.header.omitted = view.header.omitted.filter(({ at }) => !at.startsWith('decisions'))
    note(view.header.omitted, { at: 'decisions', kept: 0, total: counts.history, why: 'cap' })
    view.header.errors.decisions = OVER_CAP
    view.decisions = null
  },
  view => {
    const total = layersOf(view.pullRequests).filter(({ stack }: ViewRow & { stack?: unknown }) => stack === undefined).length
    const before = view.header.omitted.filter(({ at }) => ['pullRequests.merged', 'pullRequests.closed'].includes(at)).reduce((sum, { kept, total }) => sum + total - kept, 0)
    if (total + before > 0) {
      view.header.omitted = view.header.omitted.filter(({ at }) => !at.startsWith('pullRequests.') || at === 'pullRequests.title')
      note(view.header.omitted, { at: 'pullRequests', kept: 0, total: total + before, why: 'cap' })
      view.header.errors.pullRequests ??= OVER_CAP
    }
    view.pullRequests = emptySection('pullRequests')
    strip(view.header.omitted, 'cards.pulls', 'cap', view.cards, 'pulls')
  },
]

/** In place of those, when the lead asked for one section: cuts of more rows, so it is never left out whole. */
const MORE_ROW_CUTS: readonly Cut[] = [
  cutLeftovers,
  cutFlagged,
  ({ header, decisions }) => strip(header.omitted, 'decisions.toReview.answer', 'cap', decisions?.toReview ? [decisions.toReview] : [], 'answer'),
  cutRows('draft'),
  cutRows('open'),
]

/** Then from what is said of the cards, what waits and the to-dos, with each still in its place. */
const WORD_CUTS: readonly Cut[] = [
  ({ header, cards }) => {
    for (const field of ['graph', 'meter'] as const) strip(header.omitted, `cards.${field}`, 'cap', cards, field)
  },
  ({ header, cards }) => strip(header.omitted, 'cards.settings', 'cap', cards, 'settings'),
  ({ header, cards }) => strip(header.omitted, 'cards.member.repository', 'cap', cards.flatMap(({ member }) => (member ? [member] : [])), 'repository'),
  ({ header, cards }) => {
    const members = cards.flatMap(({ member }) => (member ? [member] : []))
    strip(header.omitted, 'cards.member.now', 'cap', members, 'now')
    strip(header.omitted, 'cards.member.stage', 'cap', members, 'stage')
  },
  ({ header, todos }) => strip(header.omitted, 'todos.label', 'cap', todos, 'label', ({ url }) => url !== undefined),
  view => {
    shorten(view.header.omitted, 'cards.work', view.cards, 'work')
    shorten(view.header.omitted, 'requests.title', view.requests, 'title')
    shorten(view.header.omitted, 'ownerList.title', view.ownerList, 'title')
    shorten(view.header.omitted, 'todos.text', view.todos, 'text')
  },
  ({ header, ownerList }) => shorten(header.omitted, 'ownerList.note', ownerList.filter((one): one is typeof one & { note: string } => one.note !== undefined), 'note'),
  ({ header, ownerList, requests }) => {
    shortenInputs(header.omitted, 'ownerList.input', ownerList, SHORT_TEXT)
    shortenInputs(header.omitted, 'requests.input', requests, SHORT_TEXT)
  },
]

/** Takes rows off whichever of these lists is the longest, the ones that matter least first. */
const cutLongest: Cut = ({ header, cards, todos, requests, ownerList, rejoins = [] }, over) => {
  const [longest] = [cards, todos, requests, ownerList, rejoins].sort((a, b) => bytesOf(b) - bytesOf(a))
  if (longest === todos) trim(header.omitted, 'todos', todos, over)
  else if (longest === requests) trim(header.omitted, 'requests', requests, over)
  else if (longest === rejoins) trim(header.omitted, 'rejoins', rejoins, over)
  else if (longest === ownerList) trimOldest(header.omitted, 'ownerList', ownerList, over)
  else {
    const isFinished = ({ group }: View['cards'][number]) => group === 'finished'
    const kept = [...cards.filter(one => !isFinished(one)), ...cards.filter(isFinished)]
    if (trim(header.omitted, 'cards', kept, over)) cards.splice(0, cards.length, ...cards.filter(one => kept.includes(one)))
  }
}

/**
 * Last, for the lead alone, so that its cap holds whatever its lists hold. A page is never cut here, as the owner
 * answers from it. The longest list goes once for each of the five there are.
 */
const LEAD_CUTS: readonly Cut[] = [
  ({ header, cards }) => strip(header.omitted, 'cards.pulls', 'cap', cards, 'pulls'),
  ...Array<Cut>(5).fill(cutLongest),
]

/**
 * For the mod. Its cards go last: without its card in the snapshot, a pull request that names no repository leaves the
 * watch, and nobody is told.
 */
const MOD_CUTS: readonly Cut[] = [
  cutReviews,
  ({ header, cards }) => strip(header.omitted, 'cards.meter', 'cap', cards, 'meter', ({ group }) => group === 'finished'),
  cutRows('closed'),
  cutRows('merged'),
  ({ header, cards }) => strip(header.omitted, 'cards.meter', 'cap', cards, 'meter'),
  cutRows('draft'),
  cutRows('open'),
  // The finished cards with nothing left to watch, the last first.
  ({ header, cards }, over) => {
    const total = cards.length
    for (let n = total - 1, gone = 0; n >= 0 && gone < over; n--) {
      const { group, pulls = [] } = cards[n]!
      if (group === 'finished' && pulls.every(({ state }) => state === 'merged' || state === 'closed')) gone += bytesOf(cards.splice(n, 1)) - 1
    }
    if (cards.length < total) note(header.omitted, { at: 'cards', kept: cards.length, total, why: 'cap' })
  },
  cutWatched,
  cutLongest,
]

/** `trim`, for a list that has its oldest first. */
function trimOldest(omitted: Omitted[], at: string, rows: unknown[], over: number): void {
  rows.reverse()
  trim(omitted, at, rows, over)
  rows.reverse()
}

/** Takes rows off a list's end until `over` bytes are gone: the oldest of the history and of what was left behind, and the last cards' pull requests. */
function trim(omitted: Omitted[], at: string, rows: unknown[], over: number, total = rows.length): boolean {
  const before = rows.length
  for (let gone = 0; rows.length > 0 && gone < over; ) gone += bytesOf(rows.pop()) + 1
  if (rows.length === before) return false
  note(omitted, { at, kept: rows.length, total, why: 'cap' })
  return true
}

function shorten<K extends string>(omitted: Omitted[], at: string, all: { [key in K]: string }[], field: K): void {
  const long = all.filter(one => one[field].length > SHORT_TEXT)
  for (const one of long) one[field] = `${Array.from(one[field]).slice(0, SHORT_TEXT - 1).join('')}…`
  if (long.length > 0) note(omitted, { at, kept: all.length - long.length, total: all.length, why: 'cap' })
}

/** The page offers no Allow on one of these before it has read it whole. */
function shortenInputs(omitted: Omitted[], at: string, all: { input?: string }[], length = SHORT_INPUT): void {
  const long = all.filter(({ input }) => input !== undefined && input.length > length)
  for (const one of long) one.input = one.input!.slice(0, length)
  if (long.length > 0) note(omitted, { at, kept: all.length - long.length, total: all.length, why: 'cap' })
}

/** A cut's own line in the header takes room too. */
const LINE_BYTES = 120

/** The snapshot's number is written after the cuts, and takes room as it grows. */
const NUMBER_BYTES = 16

function cut(view: View, cap: number, steps: readonly Cut[]): void {
  for (const step of steps) {
    const over = bytesOf(view) - (cap - NUMBER_BYTES)
    if (over <= 0) return
    step(view, over + LINE_BYTES)
  }
}

/** What was gathered of these sections, with every other one empty and untold of. */
function only(kept: readonly Section[], { autonomy, errors, omitted, watch: _, ...sections }: Gathered): Gathered {
  const parts = Object.fromEntries((Object.keys(SECTION_TABS) as Section[]).map(one => [one, kept.includes(one) ? sections[one] : emptySection(one)]))
  // These come from the members, so a roster that is not there leaves nothing out of them.
  const tabs = kept.filter(one => !['requests', 'ownerList', 'leftovers', 'rejoins'].includes(one)).map(one => SECTION_TABS[one])
  return {
    ...(parts as Omit<ViewSections, 'autonomy' | 'watch'>),
    autonomy,
    errors: Object.fromEntries(tabs.flatMap(tab => (errors[tab] === undefined ? [] : [[tab, errors[tab]]]))),
    omitted: omitted.filter(({ at }) => at === 'autonomy' || kept.some(one => at === one || at.startsWith(`${one}.`))),
  }
}

export function openSnapshots(failed: (what: string, problem: unknown) => void): Snapshots {
  const epoch = randomMark(12)
  /** By audience, section and lead, the number of each content it had lately, the last used last, and the next one. */
  const known = new Map<string, { next: number; numbers: Map<string, number> }>()

  /**
   * The number that names this content. One that comes back has the number it had: two pages of a lead that search for
   * different things would else change each other's number at every look, and no call of theirs would be held.
   */
  function numberOf(key: string, content: object): number {
    const digest = createHash('sha256').update(JSON.stringify(content)).digest('hex')
    const of = known.get(key) ?? { next: 1, numbers: new Map<string, number>() }
    known.set(key, of)
    const version = of.numbers.get(digest) ?? of.next++
    of.numbers.delete(digest)
    of.numbers.set(digest, version)
    if (of.numbers.size > MAX_KNOWN) of.numbers.delete(of.numbers.keys().next().value!)
    return version
  }

  /** `fit` leaves out what is not for its reader and cuts the rest, and `part` names a snapshot that is not the whole one. */
  function made(lead: string, audience: Audience, { errors, omitted, ...sections }: Gathered, beside: object, fit: (view: View) => void, part = ''): View {
    const header = { schema: VIEW_SCHEMA, epoch, version: 0, lead, audience, builtAt: Date.now(), omitted: [...omitted], errors: { ...errors } }
    // The check hands back a copy, so nothing gathered is changed by a cut.
    const checked = checkWatchedView({ header, ...sections })
    if (!checked.view) throw new Error(`the snapshot has no ${checked.field}`)
    const { view } = checked
    if (checked.failed.length > 0) failed('view snapshot', new Error(`not of the shape: ${checked.failed.join(', ')}`))
    fit(view)
    const { builtAt, ...rest } = view.header
    view.header.version = numberOf(`${audience} ${part} ${lead}`, { ...view, header: rest, beside })
    return view
  }

  const fitting = (audience: Audience, room: number, between: readonly Cut[]) => (view: View) => {
    if (audience === 'lead') forLead(view)
    cut(view, VIEW_CAPS[audience] - room, [...ROW_CUTS, ...between, ...WORD_CUTS, ...(audience === 'lead' ? LEAD_CUTS : [])])
  }

  return {
    mark: content => ({ epoch, version: numberOf('', content) }),
    seal: (lead, audience, gathered, beside = {}, room = 0) => made(lead, audience, gathered, beside, fitting(audience, room, SECTION_CUTS)),
    forMod: (lead, gathered, beside = {}) =>
      made(lead, 'page', { ...only(MOD_SECTIONS, gathered), ...(gathered.watch ? { watch: gathered.watch } : {}) }, beside, view => {
        forWatch(view)
        // The answer has the errors a second time, beside the snapshot, and the names of what stands there.
        cut(view, MOD_CAP - bytesOf(beside) - bytesOf(view.header.errors) - 2 * LINE_BYTES, MOD_CUTS)
      }, 'mod'),
    part(lead, section, gathered, room = 0) {
      const view = made(lead, 'lead', only([section], gathered), {}, fitting('lead', room, MORE_ROW_CUTS), section)
      return { header: view.header, autonomy: view.autonomy, [section]: view[section] }
    },
  }
}
