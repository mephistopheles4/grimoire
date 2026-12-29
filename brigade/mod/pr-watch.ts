// The pull request watch (brigade-panel C14): what the Brigade service's reading, in this lead's snapshot, says of the
// pull requests on its cards, and the notes to the lead when one moves. The mod asks GitHub nothing itself (GRIM-691).

import { atom, read } from 'claude-code'
import type { EngineInterface } from 'claude-code'
import type { Card, Roster } from '../types'
import type { ViewWatch } from '../view-shape.mjs'
// @ts-ignore TS5097: Node needs the extension.
import { cardPrs, cardRepo, drawnTitle, groupsSaidBy, loosePulls, looseSaid } from '../view.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { CardPr, PullsSaid } from '../view.ts'
// @ts-ignore TS5097: Node needs the extension.
import { isRoutineNote, newPrWatch, noSession, prNote, prReleased, readDone, watchedFrom } from '../prs.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { WatchedPr } from '../prs.ts'
// @ts-ignore TS5097: Node needs the extension.
import { leadPost } from '../lead-relay.ts'
// @ts-ignore TS5097: Node needs the extension.
import { shared } from './state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { leadView, saidOf } from './lead-view.ts'

const roster = atom({ plugin: 'grimoire', key: 'roster' } as const, { cards: [], todos: [] })

// How often it is counted whether the service answered. It reads GitHub as often, and each of its readings is taken as it comes.
export const WATCH_MS = 60000

// The pull request watch (brigade-panel C14): module memory. The lead's own repository is counted under the empty name.
const prWatch = newPrWatch()
// Under this name, the minutes in which the service gave no reading. No repository has it.
const NO_SERVICE = ' '
// The service's pass whose reading was taken last, by its start.
let takenAt = 0
// Whether an answer with a reading's place in it came since the last minute was counted.
let isHeard = false
// The repositories a new reading had since that minute, by the names their failed reads are counted under.
const covered = new Set<string>()

// The pull requests the shown cards carry, each with its card's title, its repository, which is the
// empty name for the lead's own on a card that names none, and the state `gh` gave it, or its card, when that is known. One whose
// `repo` fails the check is left out, and so is a card the owner dismissed on the Brigade page (GRIM-733). Then the roster's pull requests with no session (GRIM-581): one in the
// lead's own repository goes under the empty name too, so that repository is read once.
// `isOver` is by GitHub's answer alone, for a card's own word can be old.
type ShownPr = { title: string; repo: string; n: number; state: string | undefined; isOver: boolean }
const hasEnded = (state: string | undefined) => state === 'merged' || state === 'closed'
// GRIM-646: a card that names none is in its member's repository when the snapshot says so. While the snapshot does not
// tell, its pull request is left out, so no note tells the lead of another repository's.
const repoShown = (p: CardPr, said: ReturnType<PullsSaid>, own: string | undefined): string | undefined => {
  if (p.repo !== undefined) return cardRepo(p)
  if (said === undefined) return leadView === undefined ? '' : undefined
  return said.repo === undefined || said.repo.toLowerCase() === own ? '' : cardRepo(said)
}
/** The cards, each pull request with the repository it is known to be in, for `loosePulls`. */
export const placedCards = (cards: readonly Card[]) => cards.map(c => ({ prs: cardPrs(c).map((p, k) => ({ ...p, repo: p.repo ?? saidOf(c, p, k)?.repo })) }))
const shownPrs = (cards: readonly Card[], loose: Roster['prs'], own: string | undefined): ShownPr[] => {
  const groupOf = groupsSaidBy(leadView)
  const shown: ShownPr[] = []
  const dismissed = new Set(leadView?.watch?.dismissed)
  // A pull request on two cards goes under the first's title, so the cards still at work come first.
  for (const c of ['working', 'finished'].flatMap(group => cards.filter(one => groupOf(one) === group))) {
    if (dismissed.has(drawnTitle(c.title))) continue
    for (const [k, p] of cardPrs(c).entries()) {
      const said = saidOf(c, p, k)
      const repo = repoShown(p, said, own)
      if (repo === undefined) continue
      // GitHub's answer has no row for a fork's, so the card says whether that one is over, as the service takes it.
      shown.push({ title: c.title, repo, n: Number(p.pr), state: said?.state ?? p.prState, isOver: hasEnded(said?.state) })
    }
  }
  for (const { repo: named, number: n } of loosePulls(loose, placedCards(cards), own)) {
    const repo = named === own ? '' : named
    const { state } = looseSaid(leadView, named, n)
    shown.push({ title: noSession(named), repo, n, state, isOver: hasEnded(state) })
  }
  return shown
}

/** The name a pull request goes under in the watch. */
const keyOf = ({ repo, n }: ShownPr, own: string | undefined) => `${repo === '' ? (own ?? '') : repo}#${n}`
// The pull requests that the last roster read shows, each with its state in the newest snapshot.
let shownNow: () => ShownPr[] = () => []
/** Whether GitHub is known to say that a pull request merged or closed. One whose state can't be read now is not over. */
const isOverNow = (key: string) => shownNow().some(one => one.isOver && keyOf(one, shared.watchedRepo?.toLowerCase()) === key)

/** What the shown cards carry, as `prNote` takes it. */
function carried(shown: readonly ShownPr[], own: string | undefined) {
  const members = new Map<string, string>()
  const cardsOf = new Map<string, string[]>()
  for (const one of shown) {
    const { title, repo, state } = one
    const key = keyOf(one, own)
    if (!members.has(key)) members.set(key, title)
    // A card with several pull requests is named once in its repository's list. One whose pull request is known merged is
    // not one to keep a timer for.
    const titles = cardsOf.get(repo) ?? []
    const isOver = state === 'merged' || (state === 'closed' && title === noSession(key.slice(0, key.indexOf('#'))))
    if (!isOver && !titles.includes(title)) cardsOf.set(repo, [...titles, title])
  }
  return { members, cardsOf }
}

// Hands the lead what was found, as one fixed note, not awaited: a submit that is dropped or rejected leaves it for the
// next reading.
function notePrs($: EngineInterface, { members, cardsOf }: ReturnType<typeof carried>, found: readonly WatchedPr[], idle: boolean) {
  const note = prNote(prWatch, members, found, cardsOf, idle)
  if (note === undefined) return
  const titles = [...note.prs.map(({ key }) => members.get(key) ?? ''), ...note.down.flatMap(d => d.titles)]
  // Through the lead relay, as every Brigade line (brigade-panel C46).
  leadPost(
    $,
    note.text,
    isLanded => {
      if (!isLanded) prReleased(prWatch, note)
    },
    isRoutineNote(note),
    () => titles.some(title => leadView?.watch?.dismissed?.includes(drawnTitle(title))) || note.prs.some(({ key }) => isOverNow(key)),
  )
}

/**
 * Takes the reading in an answer of the service, once for each of its passes. With the lead at work, or at work since
 * the pass started, it is taken in and nothing is told: the lead may have merged what the pass read.
 */
export async function takeWatch($: EngineInterface, live: () => boolean, { at, repos }: ViewWatch) {
  isHeard = true
  if (at === 0 || at === takenAt) return
  takenAt = at
  const { cards, prs: loose } = await read($, roster)
  if (!live()) return
  const given = repos.find(({ isOwn }) => isOwn)?.repo
  shared.watchedRepo ??= given
  const own = shared.watchedRepo?.toLowerCase()
  shownNow = () => shownPrs(cards, loose, own)
  const shown = shownNow()
  const found: WatchedPr[] = []
  // One result for each name, or a good one would clear the failed one's count.
  const isRead = new Map<string, boolean>()
  for (const { repo, prs, unread } of repos) {
    found.push(...prs.map(pr => watchedFrom(repo, pr)))
    // A card can name the lead's own repository too, and is then counted under that name.
    for (const name of repo === own ? ['', repo] : [repo]) {
      isRead.set(name, !shown.some(one => one.repo === name && !hasEnded(one.state) && unread.includes(one.n)))
    }
  }
  // The folder's origin was changed since the session's first snapshot, so the lead's own repository was not read.
  if (given !== undefined && given !== own) isRead.set('', false)
  const { members, cardsOf } = carried(shown, own)
  // The service is back, and what it still can't read was told of already.
  const toldOfService = prWatch.told.get(NO_SERVICE)
  if (toldOfService) for (const [repo, titles] of cardsOf) prWatch.told.set(repo, new Set([...(prWatch.told.get(repo) ?? []), ...titles.filter(title => toldOfService.has(title))]))
  readDone(prWatch, NO_SERVICE, true)
  for (const [repo, isGood] of isRead) {
    covered.add(repo)
    readDone(prWatch, repo, isGood)
  }
  notePrs($, { members, cardsOf }, found, !shared.leadTurns.running && shared.leadTurns.endedAt <= at)
}

/**
 * Counts a minute with no answer of the service as a failed read, whatever the reason: it is not there, this mod holds no
 * key, or it is an older one that gives no reading. After three the lead is told, once until a reading comes again. A
 * service that answers and reads nothing of a repository, as when the lead's folder names none on GitHub, fails that one.
 */
export async function missWatch($: EngineInterface, live: () => boolean) {
  const wasHeard = isHeard
  isHeard = false
  const newlyRead = new Set(covered)
  covered.clear()
  const { cards, prs: loose } = await read($, roster)
  if (!live()) return
  const own = shared.watchedRepo?.toLowerCase()
  shownNow = () => shownPrs(cards, loose, own)
  const prs = shownNow()
  const shown = carried(prs, own)
  // The cards already told of, by a repository's failure too, are not named again.
  const told = new Set([...prWatch.told.values()].flatMap(titles => [...titles]))
  const toldOfService = prWatch.told.get(NO_SERVICE) ?? new Set()
  const ofService = toldOfService.size > 0 ? [] : [...new Set([...shown.cardsOf.values()].flat())].filter(title => !told.has(title))
  // While that note stands, a repository's failure names none of its cards again.
  for (const [repo, titles] of shown.cardsOf) shown.cardsOf.set(repo, titles.filter(title => !toldOfService.has(title)))
  shown.cardsOf.set(NO_SERVICE, ofService)
  if (wasHeard) {
    prWatch.fails.delete(NO_SERVICE)
    const open = new Set(prs.filter(({ state }) => !hasEnded(state)).map(({ repo }) => repo))
    for (const repo of open) if (!newlyRead.has(repo)) readDone(prWatch, repo, false)
  } else readDone(prWatch, NO_SERVICE, false)
  notePrs($, shown, [], !shared.leadTurns.running)
}
