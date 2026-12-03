// The pull request watch (spec 0019), as plain TypeScript with no engine
// import, so tests/brigade-prs.test.mjs runs it directly. A member's open pull
// request that has failed checks, a conflict or a new review, or is ready to
// merge, is noted to the lead once while that stands. The lead then keeps no
// timer for it. A repository that can't be read is told once too, since the
// lead would otherwise have neither.
//
// Everything here is module memory: a reload starts it over, and a state that
// still stands is noted again. Nothing reaches plugin state or a file, and no
// tool reads it: the lead sees it only as the note's text. Check names, review
// ids and logins are outside text, compared here and never put in a note.

import {
  TITLE,
// @ts-expect-error TS5097: Node needs the extension.
} from './quick.ts'
import {
  MAX_GH_BYTES, REPO,
// @ts-expect-error TS5097: Node needs the extension.
} from './roster.ts'
import type { Checked, GhRun } from './roster.ts'

/** The failed reads in a row before the lead is told. */
const MAX_FAILS = 3
/** The most pull requests, and the most cards, one note names. */
const MAX_NAMED = 10
const MAX_ENTRIES = 100

// `gh` applies the filter itself, so no review body reaches the mod.
const FILTER =
  '[.[]|{number,url,isDraft,isCrossRepository,headRefOid,mergeable,mergeStateStatus,author:.author.login,' +
  'checks:[.statusCheckRollup[]?|{n:(.name // .context),w:.workflowName,at:.startedAt,s:(.conclusion // .state)}],' +
  'reviews:[.reviews[]?|{id,by:.author.login}]}]'

/** The watch's list: the open pull requests alone, since GitHub takes many
 *  seconds to work out the checks and reviews of the pane's hundred. */
const WATCH_ARGV: readonly string[] = [
  'gh',
  'pr',
  'list',
  '--state',
  'open',
  '--limit',
  '100',
  '--json',
  'number,url,isDraft,isCrossRepository,author,headRefOid,mergeable,mergeStateStatus,statusCheckRollup,reviews',
  '--jq',
  FILTER,
]

/** The watch's run, held as `ghRun` holds the pane's: a checked owner/name as
 *  GH_REPO, and none for the base repository. */
export function watchRun(repo?: unknown): GhRun | undefined {
  if (repo === undefined) return { argv: WATCH_ARGV, init: { timeoutMs: 15000 } }
  if (typeof repo !== 'string' || !REPO.test(repo)) return undefined
  return { argv: WATCH_ARGV, init: { timeoutMs: 15000, env: { GH_REPO: repo } } }
}

type Standing = 'has failed checks' | 'has a conflict' | 'is ready to merge'

/** One open pull request, after its checks. A standing of undefined is GitHub's
 *  UNKNOWN: it says nothing either way. `reviews` holds the ids of the reviews
 *  by anyone but the author. */
export type WatchedPr = {
  number: number
  repo: string
  head: string
  standing: ReadonlyMap<Standing, boolean | undefined>
  reviews: readonly string[]
}

const GH_URL = /^https:\/\/github\.com\/([A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100})\/pull\/([0-9]{1,7})$/
const PASSED = new Set<unknown>(['SUCCESS', 'SKIPPED', 'NEUTRAL'])
const FAILED = new Set<unknown>(['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE', 'STALE'])

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

// The checks' state. A superseded run stays in GitHub's answer, so a check is
// its run that started last; a run still going holds its check whatever its
// start, since a queued one has none yet.
function checksState(checks: readonly unknown[]): 'none' | 'running' | 'failed' | 'passed' {
  const last = new Map<string, { at: string; s: unknown }>()
  for (const c of checks) {
    if (!isRecord(c) || !(PASSED.has(c.s) || FAILED.has(c.s))) return 'running'
    const key = JSON.stringify([c.w, c.n])
    const at = typeof c.at === 'string' ? c.at : ''
    const was = last.get(key)
    if (was === undefined || at >= was.at) last.set(key, { at, s: c.s })
  }
  if (last.size === 0) return 'none'
  return [...last.values()].some(c => FAILED.has(c.s)) ? 'failed' : 'passed'
}

/** The open pull requests the watch's list printed. A fork's, and an entry of
 *  another shape, is left out. An error's words carry none of the output. */
export function parseWatch(stdout: string): Checked<WatchedPr[]> {
  if (new TextEncoder().encode(stdout).length > MAX_GH_BYTES) return { error: 'gh printed more than the pane reads' }
  let list: unknown
  try {
    list = JSON.parse(stdout)
  } catch {
    return { error: 'gh printed no JSON' }
  }
  if (!Array.isArray(list)) return { error: 'gh printed no list' }
  const out: WatchedPr[] = []
  for (const e of list.slice(0, MAX_ENTRIES)) {
    if (!isRecord(e)) continue
    const url = typeof e.url === 'string' ? GH_URL.exec(e.url) : null
    if (
      url === null ||
      Number(url[2]) !== e.number ||
      e.isCrossRepository !== false ||
      typeof e.isDraft !== 'boolean' ||
      typeof e.headRefOid !== 'string' ||
      typeof e.author !== 'string' ||
      !Array.isArray(e.checks) ||
      !Array.isArray(e.reviews)
    ) {
      continue
    }
    // `gh` prints an app's pull request by `app/<name>` and its review by `<name>`.
    const author = e.author.replace(/^app\//, '')
    const checks = checksState(e.checks)
    const merge = e.mergeStateStatus
    out.push({
      number: Number(url[2]),
      repo: (url[1] ?? '').toLowerCase(),
      head: e.headRefOid,
      standing: new Map<Standing, boolean | undefined>([
        ['has failed checks', checks === 'failed'],
        ['has a conflict', e.mergeable === 'UNKNOWN' ? undefined : e.mergeable === 'CONFLICTING'],
        // A green branch behind its base counts: where a ruleset wants an
        // up-to-date branch, each merge puts every other one there.
        ['is ready to merge', e.isDraft || checks !== 'passed' ? false : merge === 'UNKNOWN' ? undefined : merge === 'CLEAN' || merge === 'BEHIND'],
      ]),
      reviews: e.reviews.flatMap(r => (isRecord(r) && typeof r.id === 'string' && r.by !== author ? [r.id] : [])),
    })
  }
  return { value: out }
}

/** The watch's state. Pull requests are keyed by `owner/name#number` and
 *  repositories by `owner/name`, both in lower case. */
export type PrWatch = {
  prs: Map<string, { head: string; noted: Set<Standing>; seen: Set<string> }>
  /** The failed reads in a row, by repository. */
  fails: Map<string, number>
  /** The repositories whose failure was told and has not recovered. */
  told: Set<string>
  /** The pull requests and repositories a note names while it is landing. */
  pending: Set<string>
}

export const newPrWatch = (): PrWatch => ({ prs: new Map(), fails: new Map(), told: new Set(), pending: new Set() })

/** A note the read found: its text, and what it names. The caller marks them
 *  with `prLanded` once the submit resolves with no drop, else `prReleased`. */
export type PrNote = {
  text: string
  prs: readonly { key: string; head: string; events: readonly Standing[]; reviews: readonly string[] }[]
  down: readonly string[]
}

/** One read of a repository ended, well or not. */
export function readDone(w: PrWatch, repo: string, ok: boolean): void {
  if (!ok) {
    w.fails.set(repo, (w.fails.get(repo) ?? 0) + 1)
    return
  }
  w.fails.delete(repo)
  w.told.delete(repo)
}

const says = `as head-chef's "Pull request notes" says.`
const named = (title: string) => (TITLE.test(title) ? title : 'a member')

/** The note after a pass of reads, or undefined. `members` gives the card's
 *  title for each pull request a shown card carries, `found` what was read in
 *  this pass, and `cardsOf` the titles of each shown repository's cards. What
 *  neither map names any more is forgotten. */
export function prNote(
  w: PrWatch,
  members: ReadonlyMap<string, string>,
  found: readonly WatchedPr[],
  cardsOf: ReadonlyMap<string, readonly string[]>,
): PrNote | undefined {
  for (const k of [...w.prs.keys()]) if (!members.has(k)) w.prs.delete(k)

  const down = [...w.fails].filter(([r, n]) => n >= MAX_FAILS && cardsOf.has(r) && !w.told.has(r) && !w.pending.has(r)).map(([r]) => r)
  const prs: PrNote['prs'][number][] = []
  const lines: string[] = []
  for (const p of found) {
    const key = `${p.repo}#${p.number}`
    const title = members.get(key)
    if (title === undefined) continue
    const was = w.prs.get(key) ?? { head: p.head, noted: new Set<Standing>(), seen: new Set<string>() }
    if (was.head !== p.head) was.noted.clear()
    was.head = p.head
    w.prs.set(key, was)
    for (const [event, stands] of p.standing) if (stands === false) was.noted.delete(event)
    if (w.pending.has(key) || prs.length === MAX_NAMED) continue
    const events = [...p.standing].filter(([event, stands]) => stands === true && !was.noted.has(event)).map(([event]) => event)
    const reviews = p.reviews.filter(id => !was.seen.has(id))
    if (events.length === 0 && reviews.length === 0) continue
    // Ready comes last, after a review the lead should know of first.
    const words: string[] = [...events.filter(e => e !== 'is ready to merge'), ...(reviews.length === 0 ? [] : ['has a new review']), ...events.filter(e => e === 'is ready to merge')]
    prs.push({ key, head: p.head, events, reviews })
    lines.push(`${named(title)} PR ${p.number} ${words.join(' and ')}`)
  }
  if (down.length === 0 && prs.length === 0) return undefined

  const text: string[] = []
  if (down.length > 0) {
    const who = down.flatMap(r => cardsOf.get(r) ?? [])
    const rest = who.length - MAX_NAMED
    text.push(`Brigade (plugin note): pull requests can't be read for ${who.slice(0, MAX_NAMED).map(named).join(', ')}${rest > 0 ? ` and ${rest} more` : ''}. Keep a timer, ${says}`)
  }
  if (prs.length > 0) text.push(`Brigade (plugin note): ${lines.join('; ')}. Act ${says}`)
  for (const k of [...down, ...prs.map(p => p.key)]) w.pending.add(k)
  return { text: text.join('\n'), prs, down }
}

/** The note landed: what it named is noted, unless the pull request has a new
 *  head by now or the repository has been read again. */
export function prLanded(w: PrWatch, note: PrNote): void {
  prReleased(w, note)
  for (const r of note.down) if (w.fails.has(r)) w.told.add(r)
  for (const p of note.prs) {
    const now = w.prs.get(p.key)
    if (now === undefined) continue
    for (const id of p.reviews) now.seen.add(id)
    if (now.head === p.head) for (const e of p.events) now.noted.add(e)
  }
}

/** The note was dropped or rejected: the next read finds it again. */
export function prReleased(w: PrWatch, note: PrNote): void {
  for (const k of [...note.down, ...note.prs.map(p => p.key)]) w.pending.delete(k)
}
