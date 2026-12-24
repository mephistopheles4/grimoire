// The pull request watch (brigade-panel C14): what `gh` says once a minute of the
// pull requests on the cards, and the notes to the lead when one moves.

import { atom, read } from 'claude-code'
import type { EngineInterface } from 'claude-code'
import type { Card, Roster } from '../types'
// @ts-ignore TS5097: Node needs the extension.
import { cardPrs, cardRepo, groupCards, loosePulls, looseSaid } from '../view.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { CardPr, Moves, PullsSaid } from '../view.ts'
// @ts-ignore TS5097: Node needs the extension.
import { MAX_ONE_READS, rotate, withGhConfig } from '../roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { GhRun } from '../roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import { awayTitles } from '../dispatch.ts'
import {
  isNone, isRoutineNote, newPrWatch, noSession, parseWatch, prNote, prReleased, readDone, watchHereRun, watchOneRun,
  watchRun,
// @ts-ignore TS5097: Node needs the extension.
} from '../prs.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { WatchedPr } from '../prs.ts'
// @ts-ignore TS5097: Node needs the extension.
import { leadPost } from '../lead-relay.ts'
// @ts-ignore TS5097: Node needs the extension.
import { shared } from './state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { awayRowsOf, movesOf, waitHiddenOf } from './cards.ts'
// @ts-ignore TS5097: Node needs the extension.
import { hostTold, ownGhConfigNow } from './host.ts'
// @ts-ignore TS5097: Node needs the extension.
import { leadView, saidOf, viewLack } from './lead-view.ts'

const roster = atom({ plugin: 'grimoire', key: 'roster' } as const, { cards: [], todos: [] })
const dismissed = atom({ plugin: 'grimoire', key: 'dismissed' } as const, [])
const putAway = atom({ plugin: 'grimoire', key: 'putAway' } as const, [])

// How often the watch reads.
export const GH_MS = 60000

// What the pull request watch reads, once a minute while the reads go on: one fixed `gh api graphql` query for the
// lead's own repository, and the same for the other repositories the cards are in, taking turns (issue 408),
// with that checked owner/name as GH_REPO in the run's environment, so no roster text, number or title reaches its
// command line. It asks for other fields than a row has, and for the lead's note alone, so it is the mod's own and
// goes on with no service. A to-do's pull request link press runs the other fixed list, `gh pr view <number> --web`
// (issue 560), whose number is the one checked value on its command line; a pill press runs no `gh` (GRIM-204).
// `gh`'s error text is never read, shown or stored.

// When the last reads started, on the engine clock.
let watchedAt: number | undefined
let watching = false
// The named repository run last: the next minute's turn starts after it.
let watchedLast: string | undefined
// By repository and number, the ones it found to have ended: while no newer snapshot comes, this says so.
export const watchEnded = new Set<string>()
// At most this many named repositories a minute, besides the base one: 6 runs a minute in all, the number README.md,
// SECURITY.md, docs/brigade-pane.md and the threat model's detail page brigade.md (R6 and the engine-calls table)
// give. Change them together. Past those, each may read up to MAX_ONE_READS pull requests by number (GRIM-419).
const NAMED_RUNS = 5
// The pull request watch (brigade-panel C14): module memory. The base
// repository's reads are counted under the empty name.
const prWatch = newPrWatch()

// The pull requests the shown cards carry, each with its card's title, its repository, which is the
// empty name for the lead's own on a card that names none, and the state `gh` gave it, when that is known: `closed` also stands for a
// merged one that the watch alone knows has ended. One whose
// `repo` fails the check is left out. Then the roster's pull requests with no session (GRIM-581): one in the
// lead's own repository goes under the empty name too, so that repository is read once.
type ShownPr = { title: string; repo: string; n: number; state: string | undefined }
// GRIM-646: a card that names none is in its member's repository when the snapshot says so. While the snapshot does not
// tell, its pull request is left out, so no note tells the lead of another repository's.
const repoShown = (p: CardPr, said: ReturnType<PullsSaid>, own: string | undefined): string | undefined => {
  if (p.repo !== undefined) return cardRepo(p)
  if (said === undefined) return leadView === undefined ? '' : undefined
  return said.repo === undefined || said.repo.toLowerCase() === own ? '' : cardRepo(said)
}
/** The cards, each pull request with the repository it is known to be in, for `loosePulls`. */
export const placedCards = (cards: readonly Card[]) => cards.map(c => ({ prs: cardPrs(c).map((p, k) => ({ ...p, repo: p.repo ?? saidOf(c, p, k)?.repo })) }))
const shownPrs = (cards: readonly Card[], loose: Roster['prs'], hidden: ReadonlySet<unknown>, moves: Moves): ShownPr[] => {
  const g = groupCards(cards, hidden, moves, waitHiddenOf(cards))
  const shown: ShownPr[] = []
  const own = shared.watchedRepo?.toLowerCase()
  for (const { c } of [...g.working, ...g.finished]) {
    for (const [k, p] of cardPrs(c).entries()) {
      const said = saidOf(c, p, k)
      const repo = repoShown(p, said, own)
      if (repo === undefined) continue
      const isEnded = (leadView === undefined || viewLack !== undefined) && watchEnded.has(`${repo}#${Number(p.pr)}`)
      shown.push({ title: c.title, repo, n: Number(p.pr), state: isEnded ? 'closed' : said?.state })
    }
  }
  const isStale = leadView === undefined || viewLack !== undefined
  for (const { repo: named, number: n } of loosePulls(loose, placedCards(cards), own)) {
    const repo = named === own ? '' : named
    const { state } = looseSaid(leadView, named, n)
    shown.push({ title: noSession(named), repo, n, state: isStale && watchEnded.has(`${repo}#${n}`) ? 'closed' : state })
  }
  return shown
}

// The watch's read of one repository (brigade-panel C14). A failed run is a failed read, and so is one without a pull request
// that the snapshot calls open: an entry of another shape is left out, and the lead would have neither a note nor a
// timer for it. The base run names no repository until its first good answer has, and then asks for that one.
async function watchPrs($: EngineInterface, open: () => boolean, repo: string, wanted: readonly ShownPr[]): Promise<readonly WatchedPr[]> {
  const read = async (run: GhRun | undefined): Promise<readonly WatchedPr[] | 'none' | undefined> => {
    const own = withGhConfig(run, await ownGhConfigNow($))
    if (own === undefined || !open()) return undefined
    try {
      const ran = await $.process.run([...own.argv], own.init)
      if (ran.exitCode !== 0 || ran.isStdoutTruncated !== false || typeof ran.stdout !== 'string') return undefined
      if (isNone(ran.stdout)) return 'none'
      const parsed = parseWatch(ran.stdout)
      if (!('value' in parsed)) return undefined
      const want = (repo === '' ? (shared.watchedRepo ?? parsed.value[0]?.repo) : repo)?.toLowerCase()
      return parsed.value.every(p => p.repo === want) ? parsed.value : undefined
    } catch {
      return undefined
    }
  }
  const want = repo === '' ? shared.watchedRepo : repo
  const answer = await read(want === undefined ? watchHereRun() : watchRun(want))
  if (!open()) return []
  if (answer === undefined) {
    readDone(prWatch, repo, false)
    return []
  }
  const listed = answer === 'none' ? [] : answer
  if (repo === '') shared.watchedRepo ??= listed[0]?.repo
  const isOpen = [...new Set(wanted.filter(({ state }) => state === 'open' || state === 'draft').map(({ n }) => n))]
  // With no snapshot nothing says which are open.
  const unknown = leadView === undefined ? [...new Set(wanted.filter(({ state }) => state === undefined).map(({ n }) => n))] : []
  let found = listed
  // GRIM-419: a card's open pull request past the 100 newest open is read by its number,
  // at most MAX_ONE_READS of them, each as the list's read is checked. One that is open no more has ended, and the
  // service may not have said so yet, or may be gone.
  const ended: number[] = []
  for (const n of [...isOpen, ...unknown].filter(n => !listed.some(p => p.number === n)).slice(0, MAX_ONE_READS)) {
    const one = await read(watchOneRun(repo === '' ? shared.watchedRepo : repo, String(n)))
    if (!open()) return []
    if (one === 'none') ended.push(n)
    else found = [...found, ...(one ?? []).filter(p => p.number === n)]
  }
  for (const n of ended) watchEnded.add(`${repo}#${n}`)
  readDone(prWatch, repo, isOpen.every(n => ended.includes(n) || found.some(p => p.number === n)))
  return found
}

// Hands the lead what one pass of reads found, as one fixed note, not awaited: a
// submit that is dropped or rejected leaves it for the next read. A card whose pull
// request is known merged is not one to keep a timer for. `idle` is false when a
// turn of the lead's ran during the pass: it may have merged what the pass read.
function notePrs($: EngineInterface, shown: readonly ShownPr[], found: readonly WatchedPr[], idle: boolean) {
  const members = new Map<string, string>()
  const cardsOf = new Map<string, string[]>()
  for (const { title, repo, n, state } of shown) {
    const key = `${repo === '' ? (shared.watchedRepo ?? '').toLowerCase() : repo}#${n}`
    if (!members.has(key)) members.set(key, title)
    // A card with several pull requests is named once in its repository's list.
    const titles = cardsOf.get(repo) ?? []
    const isOver = state === 'merged' || (state === 'closed' && title === noSession(key.slice(0, key.indexOf('#'))))
    if (!isOver && !titles.includes(title)) cardsOf.set(repo, [...titles, title])
  }
  const note = prNote(prWatch, members, found, cardsOf, idle)
  if (note === undefined) return
  // Through the lead relay, as every Brigade line (brigade-panel C46).
  leadPost(
    $,
    note.text,
    isLanded => {
      if (!isLanded) prReleased(prWatch, note)
    },
    isRoutineNote(note),
  )
}

// `tick` is the timer's own call, which always runs; the call at arm waits out
// a minute since the last one, so a quick reopen asks once. One run goes at a
// time: the base run first, then the named repositories whose turn it is, each
// after its own host check. A minute whose runs overrun finds `watching` set and
// waits for the next.
export async function watchPulls($: EngineInterface, open: () => boolean, tick: boolean) {
  if (watching) return
  watching = true
  const turns = shared.leadTurns.running ? undefined : shared.leadTurns.started
  const idle = () => shared.leadTurns.started === turns
  try {
    const [{ cards, prs: loose }, hid, moves] = await Promise.all([read($, roster), read($, dismissed), movesOf($)])
    const away = awayTitles(await read($, putAway), awayRowsOf(cards))
    const shown = shownPrs(cards, loose, new Set([...hid, ...away]), moves)
    const found: WatchedPr[] = []
    // A repository whose shown pull requests have all ended is not read.
    const wanted = new Map<string, ShownPr[]>()
    for (const one of shown) if (one.state !== 'merged' && one.state !== 'closed') wanted.set(one.repo, [...(wanted.get(one.repo) ?? []), one])
    if (wanted.size === 0) {
      // Nothing to read, but the watch forgets what no card carries.
      notePrs($, shown, found, idle())
      return
    }
    const now = await $.clock.now()
    if (!tick && watchedAt !== undefined && now - watchedAt < GH_MS) return
    watchedAt = now
    const due = rotate([...wanted.keys()].filter(repo => repo !== ''), watchedLast, NAMED_RUNS)
    const runs = [...(wanted.has('') ? [''] : []), ...due]
    for (const [i, repo] of runs.entries()) {
      const isTold = await hostTold($)
      if (!open()) return
      // A failed host check stops the minute: every repository still due has a failed read, and the turn moves past them.
      if (!isTold) {
        for (const left of runs.slice(i)) readDone(prWatch, left, false)
        watchedLast = due.at(-1) ?? watchedLast
        break
      }
      if (repo !== '') watchedLast = repo
      found.push(...(await watchPrs($, open, repo, wanted.get(repo) ?? [])))
      if (!open()) return
    }
    notePrs($, shown, found, idle())
  } finally {
    watching = false
  }
}
