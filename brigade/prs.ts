// The pull request watch (brigade-panel C14), as plain TypeScript with no engine
// import, so tests/brigade-prs.test.mts runs it directly. A member's open pull
// request that has failed checks, a conflict or a new review, is ready to
// merge, is approved and green but held as a draft or by GitHub (GRIM-555), or
// whose head gets no CI run (GRIM-565), is noted to the lead once while that
// stands. The lead then keeps no timer for it. A target branch that moved gives one
// reminder. A repository that can't be read is told once too, since the lead would
// otherwise have neither.
//
// Everything here is module memory: a reload starts it over, and a state that
// still stands is noted again. Nothing reaches plugin state or a file, and no
// tool reads it: the lead sees it only as the note's text. Check names, app
// names, review ids, logins and branch names are outside text, compared here and
// never put in a note.

import {
  TITLE,
// @ts-ignore TS5097: Node needs the extension.
} from './quick.ts'
import {
  MAX_GH_BYTES, PR_NUMBER, REPO,
// @ts-ignore TS5097: Node needs the extension.
} from './roster.ts'
import type { Checked, GhRun } from './roster.ts'

/** The failed reads in a row before the lead is told. */
const MAX_FAILS = 3
/** The most pull requests, and the most cards, one note names. */
const MAX_NAMED = 10
/** The reads of a pull request after a review note before a review alone makes
 *  its next one, so a
 *  stranger or a bot that answers every reply can't start a lead turn a minute. */
const REVIEW_GAP = 15
const MAX_ENTRIES = 100

/** The reads after a move in which GitHub may still be working out a conflict,
 *  before the reminder goes without it. */
const MOVE_WAIT = 3
/** The reads in a row that must find a head with no CI run before it is noted
 *  (GRIM-565). GitHub gives no push time, so the reads are the clock: the pane's
 *  first two can be almost together, so seven prove 5 minutes and six don't. */
const NO_RUN_READS = 7

// A query, and not `gh pr list`, whose base commit is not where the target branch
// is now. It is read-only, and asks for no title, body or review text.
// The parts are exported for the service's one query (service/pulls-query.ts), which asks for the further pages too.
export const HEAD_FIELDS = 'headRefOid mergeable mergeStateStatus reviewDecision author{login} baseRefName baseRef{target{oid}}'
export const REVIEW_FIELDS = 'id state authorAssociation author{login} commit{oid}'
export const CHECK_FIELDS =
  '...on CheckRun{name conclusion startedAt checkSuite{app{slug} workflowRun{event workflow{name}}}} ' +
  '...on StatusContext{context state createdAt}'
const FIELDS =
  `number url isDraft isCrossRepository ${HEAD_FIELDS} ` +
  `reviews(last:100){nodes{${REVIEW_FIELDS}}} ` +
  `statusCheckRollup{contexts(first:100){nodes{${CHECK_FIELDS}}}}`
// What the checks of the 5 most recently updated merged pull requests came from, which says whether this
// repository runs CI on pull requests (GRIM-565).
export const MERGED =
  'merged:pullRequests(states:MERGED,first:5,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{statusCheckRollup{contexts(first:100){nodes{' +
  '...on CheckRun{checkSuite{app{slug} workflowRun{event}}} ...on StatusContext{context}}}}}}'
const QUERY =
  'query($owner:String!,$name:String!){repository(owner:$owner,name:$name){' +
  `pullRequests(states:OPEN,first:100,orderBy:{field:CREATED_AT,direction:DESC}){nodes{${FIELDS}}} ${MERGED}}}`
/** The same fields for one pull request by its number (GRIM-419), for a card's open
 *  one past the 100 newest open. */
const ONE_QUERY = `query($owner:String!,$name:String!,$pr:Int!){repository(owner:$owner,name:$name){pullRequest(number:$pr){state ${FIELDS}} ${MERGED}}}`

// GitHub also gives the owner their own review before they submit it, under the
// same id: the filter drops it.
const ENTRY =
  '{number,url,isDraft,isCrossRepository,headRefOid,mergeable,mergeStateStatus,reviewDecision,' +
  'author:(.author.login // ""),base:.baseRefName,tip:.baseRef.target.oid,' +
  'checks:[.statusCheckRollup.contexts.nodes[]?|{n:(.name // .context),w:.checkSuite.workflowRun.workflow.name,e:.checkSuite.workflowRun.event,a:.checkSuite.app.slug,at:(.startedAt // .createdAt),s:(.conclusion // .state)}],' +
  'reviews:[.reviews.nodes[]?|select(.state != "PENDING")|{id,state,as:.authorAssociation,by:.author.login,oid:.commit.oid}],merged:$merged}'
// Each distinct event and app of the merged pull requests' checks, copied onto every entry.
const WITH_MERGED = '.data.repository|([.merged.nodes[].statusCheckRollup.contexts.nodes[]?|{e:.checkSuite.workflowRun.event,a:.checkSuite.app.slug}]|unique) as $merged|'
const FILTER = `${WITH_MERGED}[.pullRequests.nodes[]|${ENTRY}]`
// One pull request that is still open, as a list of one; one that has ended, or none, is an empty list.
const ONE_FILTER = `${WITH_MERGED}[.pullRequest|select(. != null and .state == "OPEN")|${ENTRY}]`

/** The watch's run: the open pull requests alone, since GitHub takes many
 *  seconds to work out the checks and reviews of the pane's hundred. `gh` fills
 *  the two placeholders from GH_REPO. */
const WATCH_ARGV: readonly string[] = ['gh', 'api', 'graphql', '-F', 'owner={owner}', '-F', 'name={repo}', '-f', `query=${QUERY}`, '--jq', FILTER]

/** The watch's read of one pull request (GRIM-419): its checked number is the one
 *  variable argument, as a typed GraphQL variable; the repository is GH_REPO. */
export function watchOneRun(repo: unknown, number: unknown): GhRun | undefined {
  if (typeof repo !== 'string' || !REPO.test(repo)) return undefined
  if (typeof number !== 'string' || !PR_NUMBER.test(number)) return undefined
  const argv = ['gh', 'api', 'graphql', '-F', 'owner={owner}', '-F', 'name={repo}', '-F', `pr=${number}`, '-f', `query=${ONE_QUERY}`, '--jq', ONE_FILTER]
  return { argv, init: { timeoutMs: 15000, env: { GH_REPO: repo } } }
}

/** The watch's run for a checked owner/name, its GH_REPO. */
export function watchRun(repo: unknown): GhRun | undefined {
  if (typeof repo !== 'string' || !REPO.test(repo)) return undefined
  return { argv: WATCH_ARGV, init: { timeoutMs: 15000, env: { GH_REPO: repo } } }
}

/** The same run for the repository `gh` finds in its own folder and environment: no card named one, and no answer has yet. */
export const watchHereRun = (): GhRun => ({ argv: WATCH_ARGV, init: { timeoutMs: 15000 } })

const CONFLICT = 'has a conflict'
const BEHIND = 'is green but behind its base'
const READY = 'is ready to merge'
// Approved and green, but held (GRIM-555): a draft, or a branch GitHub blocks.
const HELD_DRAFT = 'is approved and green, but still a draft'
const HELD_BLOCKED = 'is approved and green, but GitHub blocks its merge'
const NO_RUN = 'has had no CI run for 5 minutes or more'
/** What follows NO_RUN when GitHub says the pull request conflicts: it then starts no pull request run. */
const NO_RUN_CONFLICT = ': it conflicts with its target branch'
type Standing = 'has failed checks' | typeof CONFLICT | typeof NO_RUN | typeof BEHIND | typeof READY | typeof HELD_DRAFT | typeof HELD_BLOCKED

// What a review is, in the note's words and their order.
const OWNER_APPROVED = "has an approval by the repository's owner"
const REVIEW_WORDS = [OWNER_APPROVED, "has an approval, not by the repository's owner", 'has a new review'] as const
type Review = { id: string; what: (typeof REVIEW_WORDS)[number] }

/** One open pull request, after its checks. A standing of undefined is GitHub's
 *  UNKNOWN: it says nothing either way. `base` is its target branch and the commit
 *  that is at now, or undefined for a branch that is gone. `reviews` holds those by
 *  anyone but the author. */
export type WatchedPr = {
  number: number
  repo: string
  head: string
  base: { name: string; tip: string } | undefined
  /** GitHub says the branch lacks its target's commits. */
  behind: boolean
  standing: ReadonlyMap<Standing, boolean | undefined>
  reviews: readonly Review[]
}

const GH_URL = /^https:\/\/github\.com\/([A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100})\/pull\/([0-9]{1,7})$/
const PASSED = new Set<unknown>(['SUCCESS', 'SKIPPED', 'NEUTRAL'])
const FAILED = new Set<unknown>(['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE', 'STALE'])

export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** The associations whose approval counts for the held standings: those GitHub gives write access, as a rule. */
const WRITERS = new Set<unknown>(['OWNER', 'MEMBER', 'COLLABORATOR'])
/** The review states that are a reviewer's word on the change; a comment is none (GRIM-555). */
const WORDS = new Set<unknown>(['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'])

/**
 * Whether the pull request stands approved for the held standings (GRIM-555): each
 * writer's latest word, in GitHub's oldest-first order, asks for no change, and one
 * is an approval on the head, or on an older head while GitHub's review decision is
 * still APPROVED. A decision that wants a review or a change leaves it unapproved whatever the reviews say.
 */
function isApproved(reviews: readonly unknown[], author: string, head: string, decision: unknown): boolean {
  if (decision === 'REVIEW_REQUIRED' || decision === 'CHANGES_REQUESTED') return false
  const latest = new Map<string, Record<string, unknown>>()
  for (const r of reviews) {
    if (isRecord(r) && typeof r.by === 'string' && r.by !== author && WRITERS.has(r.as) && WORDS.has(r.state)) latest.set(r.by, r)
  }
  const words = [...latest.values()]
  if (words.some(r => r.state === 'CHANGES_REQUESTED')) return false
  return words.some(r => r.state === 'APPROVED' && (r.oid === head || decision === 'APPROVED'))
}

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

// GitHub's own scans report on every head, with or without a CI run.
const isCi = (c: unknown): c is Record<string, unknown> => isRecord(c) && c.e !== 'dynamic' && c.a !== 'github-advanced-security'

/**
 * Whether the head lacks a CI run the repository's merged pull requests had
 * (GRIM-565). Where they show a pull request run the head needs one, or one
 * started by hand: another app's check can't stand in for it. Elsewhere any CI
 * check does. `merged` holds the event and app of each of their checks.
 */
function lacksRun(checks: readonly unknown[], merged: unknown): boolean {
  if (!Array.isArray(merged)) return false
  const usual = merged.filter(isCi)
  if (usual.length === 0) return false
  const ran = checks.filter(isCi)
  return usual.some(c => c.e === 'pull_request') ? !ran.some(c => c.e === 'pull_request' || c.e === 'workflow_dispatch') : ran.length === 0
}

/** Whether a run that went well printed no entry at all: a pull request read by its number is then open no more. */
export const isNone = (stdout: string): boolean => stdout.trim() === '[]'

const at = (v: unknown, ...path: readonly string[]): unknown => path.reduce<unknown>((o, key) => (isRecord(o) ? o[key] : undefined), v)
const nodesOf = (v: unknown): unknown[] => (Array.isArray(at(v, 'nodes')) ? (at(v, 'nodes') as unknown[]) : [])

/** The event and app of each check of a repository's `MERGED` answer, as `WITH_MERGED` gives them. */
export const mergedOf = (merged: unknown): { e: unknown; a: unknown }[] =>
  nodesOf(merged).flatMap(pr => nodesOf(at(pr, 'statusCheckRollup', 'contexts'))).map(c => ({ e: at(c, 'checkSuite', 'workflowRun', 'event'), a: at(c, 'checkSuite', 'app', 'slug') }))

/** One pull request as GitHub's answer holds it, in the shape `ENTRY` gives it, for an answer that no `--jq` went over. */
export const entryOf = (pr: Record<string, unknown>, merged: readonly unknown[]): Record<string, unknown> => ({
  number: pr.number, url: pr.url, isDraft: pr.isDraft, isCrossRepository: pr.isCrossRepository, headRefOid: pr.headRefOid,
  mergeable: pr.mergeable, mergeStateStatus: pr.mergeStateStatus, reviewDecision: pr.reviewDecision,
  author: at(pr, 'author', 'login') ?? '', base: pr.baseRefName, tip: at(pr, 'baseRef', 'target', 'oid'),
  checks: nodesOf(at(pr, 'statusCheckRollup', 'contexts')).map(c => ({
    n: at(c, 'name') ?? at(c, 'context'), w: at(c, 'checkSuite', 'workflowRun', 'workflow', 'name'), e: at(c, 'checkSuite', 'workflowRun', 'event'),
    a: at(c, 'checkSuite', 'app', 'slug'), at: at(c, 'startedAt') ?? at(c, 'createdAt'), s: at(c, 'conclusion') ?? at(c, 'state'),
  })),
  // GitHub also gives the owner their own review before they submit it.
  reviews: nodesOf(pr.reviews).filter(r => at(r, 'state') !== 'PENDING').map(r => ({
    id: at(r, 'id'), state: at(r, 'state'), as: at(r, 'authorAssociation'), by: at(r, 'author', 'login'), oid: at(r, 'commit', 'oid'),
  })),
  merged,
})

/** The open pull requests the watch's list printed. An error's words carry none of the output. */
export function parseWatch(stdout: string): Checked<WatchedPr[]> {
  if (new TextEncoder().encode(stdout).length > MAX_GH_BYTES) return { error: 'gh printed more than the pane reads' }
  let list: unknown
  try {
    list = JSON.parse(stdout)
  } catch {
    return { error: 'gh printed no JSON' }
  }
  return Array.isArray(list) ? { value: watchedOf(list) } : { error: 'gh printed no list' }
}

/** The open pull requests of a list in `ENTRY`'s shape. A fork's, and an entry of another shape, is left out. */
export function watchedOf(list: readonly unknown[]): WatchedPr[] {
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
      typeof e.base !== 'string' ||
      !Array.isArray(e.checks) ||
      !Array.isArray(e.reviews)
    ) {
      continue
    }
    const author = e.author
    const checks = checksState(e.checks)
    const noRun = lacksRun(e.checks, e.merged)
    // The checks that passed on a head with no CI run don't make it green.
    const isGreen = checks === 'passed' && !noRun
    const merge = e.mergeStateStatus
    // No draft, every check passed, and GitHub's merge state is this one.
    const mergeStateIs = (state: string) => (e.isDraft || checks !== 'passed' ? false : merge === 'UNKNOWN' ? undefined : merge === state)
    // Approved and green but held: a draft whatever its merge state, or a branch GitHub blocks.
    const approved = isGreen && e.mergeable !== 'CONFLICTING' && isApproved(e.reviews, author, e.headRefOid, e.reviewDecision)
    const held = (draft: boolean) =>
      !approved || e.isDraft !== draft ? false : e.mergeable === 'UNKNOWN' || (!draft && merge === 'UNKNOWN') ? undefined : draft || merge === 'BLOCKED'
    out.push({
      number: Number(url[2]),
      repo: (url[1] ?? '').toLowerCase(),
      head: e.headRefOid,
      base: typeof e.tip === 'string' ? { name: e.base, tip: e.tip } : undefined,
      behind: merge === 'BEHIND',
      standing: new Map<Standing, boolean | undefined>([
        ['has failed checks', checks === 'failed'],
        [CONFLICT, e.mergeable === 'UNKNOWN' ? undefined : e.mergeable === 'CONFLICTING'],
        // As one read says it; `take` holds it until it has lasted.
        [NO_RUN, noRun],
        // Where a ruleset wants an up-to-date branch, each merge puts every other
        // green one here, and GitHub refuses to merge it.
        [BEHIND, isGreen && mergeStateIs('BEHIND')],
        // GitHub's own word, so it stands on a head with no CI run too (GRIM-565).
        [READY, mergeStateIs('CLEAN')],
        [HELD_DRAFT, held(true)],
        [HELD_BLOCKED, held(false)],
      ]),
      // Who approved is GitHub's own word for the account, never its login.
      reviews: e.reviews.flatMap(r =>
        isRecord(r) && typeof r.id === 'string' && r.by !== author
          ? [{ id: r.id, what: REVIEW_WORDS[r.state !== 'APPROVED' ? 2 : r.as === 'OWNER' ? 0 : 1] }]
          : [],
      ),
    })
  }
  return out
}

/** One whose older reviews were not all read: whether it stands approved is then not known. */
export const withoutApproval = (pr: WatchedPr): WatchedPr => ({
  ...pr, standing: new Map([...pr.standing].map(([event, stands]) => [event, event === HELD_DRAFT || event === HELD_BLOCKED ? undefined : stands])),
})

/** A move of the target branch the lead was not told of: the pull request's head
 *  before it, and the reads since. */
type Move = { head: string; reads: number }
type Watched = {
  head: string
  base: WatchedPr['base']
  move: Move | undefined
  noted: Set<Standing>
  seen: Set<string>
  /** The reads left before its next review note. */
  hold: number
  /** The reads in a row that found this head with no CI run. */
  noRuns: number
}

/** The watch's state. Pull requests are keyed by `owner/name#number` and
 *  repositories by `owner/name`, both in lower case. */
export type PrWatch = {
  prs: Map<string, Watched>
  /** The failed reads in a row, by repository. */
  fails: Map<string, number>
  /** The card titles told of a repository's failure, until a good read. */
  told: Map<string, Set<string>>
}

export const newPrWatch = (): PrWatch => ({ prs: new Map(), fails: new Map(), told: new Map() })

/** A note the read found: its text, and what it names. All of it is marked told
 *  when found, so a read while it lands can end or renew an event; `prReleased`
 *  takes the marks back when the submit is dropped or rejected. */
export type PrNote = {
  text: string
  prs: readonly { key: string; events: readonly Standing[]; reviews: readonly string[]; move?: Move }[]
  down: readonly { repo: string; titles: readonly string[] }[]
}

/**
 * Whether a note is routine (GRIM-403): it names only target-branch moves, none of them in conflict. It then waits for the
 * lead's next turn, or 15 minutes; any other note wakes the lead.
 */
export function isRoutineNote(note: PrNote): boolean {
  return note.down.length === 0 && note.prs.length > 0 && note.prs.every(p => p.move !== undefined && !p.events.includes(CONFLICT))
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
/** The standings not said while a move reminder for their pull request waits: GitHub may still give them from before the move. */
const MOVE_WAITS = new Set<Standing>([CONFLICT, BEHIND, HELD_DRAFT, HELD_BLOCKED])
/** Marks a value that holds a repository's name, not a card's title: a pull request with no session (GRIM-581). */
const NO_SESSION = '\0'
/** What `prNote`'s maps hold in place of a card's title for such a pull request. */
export const noSession = (repo: string): string => `${NO_SESSION}${repo}`
const repoOfNoSession = (title: string): string | undefined => (title.startsWith(NO_SESSION) && REPO.test(title.slice(1)) ? title.slice(1) : undefined)
const named = (title: string) => repoOfNoSession(title) ?? (TITLE.test(title) ? title : 'a member')
const pullName = (title: string, n: number) => {
  const repo = repoOfNoSession(title)
  return repo === undefined ? `${named(title)} PR ${n}` : `${repo} PR ${n} (no session)`
}
// At most MAX_NAMED of them, and a count of the rest.
const listed = (who: readonly string[]) => `${who.slice(0, MAX_NAMED).join(', ')}${who.length > MAX_NAMED ? ` and ${who.length - MAX_NAMED} more` : ''}`

// One read of a pull request, taken into what is kept of it: what stands now.
function take(was: Watched, p: WatchedPr): ReadonlyMap<Standing, boolean | undefined> {
  const before = was.head
  if (before !== p.head) {
    was.noted.clear()
    was.noRuns = 0
  }
  const noRun = p.standing.get(NO_RUN) === true
  was.noRuns = noRun ? was.noRuns + 1 : 0
  was.head = p.head
  if (was.hold > 0) was.hold--
  if (was.move !== undefined) was.move.reads++
  let moved = false
  if (p.base !== undefined) {
    const same = was.base?.name === p.base.name
    moved = same && was.base?.tip !== p.base.tip
    if (moved) was.move = { head: before, reads: 0 }
    else if (!same) was.move = undefined
    was.base = p.base
  }
  const now = new Map(p.standing)
  // GitHub may still give the merge state from before the move.
  if (moved) for (const e of now.keys()) if (e !== 'has failed checks' && e !== NO_RUN) now.set(e, undefined)
  // Not said, and not ended either, until it has lasted.
  if (noRun && was.noRuns < NO_RUN_READS) now.set(NO_RUN, undefined)
  for (const [event, stands] of now) if (stands === false) was.noted.delete(event)
  return now
}

// What a pull request whose target branch moved is now. Its head from before the
// move can't hold the new commits, whatever GitHub's merge state says.
const afterMove = (p: WatchedPr, move: Move): string => {
  if (p.standing.get(CONFLICT) === true) return ' (conflict)'
  if (p.standing.get(BEHIND) === true) return ' (green, behind)'
  return p.behind || p.head === move.head ? ' (behind)' : ''
}

/** The note after a pass of reads, or undefined. `members` gives the card's
 *  title for each pull request a shown card carries, or `noSession(repo)` for one
 *  with no session, `found` what was read in
 *  this pass, and `cardsOf` the titles of each shown repository's cards. What
 *  neither map names any more is forgotten. With the lead not `idle` the pass is
 *  taken in and nothing is told: a later one finds what still stands. */
export function prNote(
  w: PrWatch,
  members: ReadonlyMap<string, string>,
  found: readonly WatchedPr[],
  cardsOf: ReadonlyMap<string, readonly string[]>,
  idle: boolean,
): PrNote | undefined {
  for (const k of [...w.prs.keys()]) if (!members.has(k)) w.prs.delete(k)
  for (const r of [...w.fails.keys()]) if (!cardsOf.has(r)) readDone(w, r, true)

  // Each once: a card can name the base repository too, which is then read twice.
  const read = [...new Map(found.map(p => [`${p.repo}#${p.number}`, p]))].flatMap(([key, p]) => {
    const title = members.get(key)
    if (title === undefined) return []
    const was: Watched = w.prs.get(key) ?? { head: p.head, base: undefined, move: undefined, noted: new Set(), seen: new Set(), hold: 0, noRuns: 0 }
    w.prs.set(key, was)
    return [{ key, p, was, who: pullName(title, p.number), now: take(was, p) }]
  })
  if (!idle) return undefined

  const down: PrNote['down'][number][] = []
  for (const [repo, n] of w.fails) {
    const told = w.told.get(repo) ?? new Set<string>()
    const titles = (cardsOf.get(repo) ?? []).filter(t => !told.has(t))
    if (n < MAX_FAILS || titles.length === 0) continue
    w.told.set(repo, new Set([...told, ...titles]))
    down.push({ repo, titles })
  }

  const prs: PrNote['prs'][number][] = []
  // The moves, a whole target branch at a time: GitHub works out each of its pull
  // requests again, and one that is still open would come as a turn of its own.
  const target = (p: WatchedPr) => JSON.stringify([p.repo, p.base?.name])
  const waits = new Set(
    read.flatMap(({ p, was }) =>
      was.move !== undefined && (was.move.reads === 0 || (was.move.reads < MOVE_WAIT && p.standing.get(CONFLICT) === undefined)) ? [target(p)] : [],
    ),
  )
  const moves: { text: string; conflict: boolean }[] = []
  for (const { key, p, was, who } of read) {
    const move = was.move
    if (move === undefined || waits.has(target(p))) continue
    moves.push({ text: `${who}${afterMove(p, move)}`, conflict: p.standing.get(CONFLICT) === true })
    const events = ([CONFLICT, BEHIND] as const).filter(e => p.standing.get(e) === true && !was.noted.has(e))
    for (const e of events) was.noted.add(e)
    was.move = undefined
    prs.push({ key, events, reviews: [], move })
  }

  const lines: string[] = []
  for (const { key, p, was, who, now } of read) {
    if (lines.length === MAX_NAMED) break
    const events = [...now]
      .filter(([event, stands]) => stands === true && !was.noted.has(event) && (was.move === undefined || !MOVE_WAITS.has(event)))
      .map(([event]) => event)
    const fresh = p.reviews.filter(r => !was.seen.has(r.id))
    // A held review still goes with a note that is sent anyway, so ready never passes it.
    const reviews = was.hold > 0 && events.length === 0 && !fresh.some(r => r.what === OWNER_APPROVED) ? [] : fresh
    if (events.length === 0 && reviews.length === 0) continue
    for (const e of events) was.noted.add(e)
    for (const r of reviews) was.seen.add(r.id)
    if (reviews.length > 0) was.hold = REVIEW_GAP
    // Ready, behind and held come last, after a review the lead should know of first.
    const last = (e: Standing) => e === READY || e === BEHIND || e === HELD_DRAFT || e === HELD_BLOCKED
    const said = (e: Standing) => (e === NO_RUN && p.standing.get(CONFLICT) === true ? `${e}${NO_RUN_CONFLICT}` : e)
    const words = [...events.filter(e => !last(e)).map(said), ...REVIEW_WORDS.filter(what => reviews.some(r => r.what === what)), ...events.filter(last)]
    prs.push({ key, events, reviews: reviews.map(r => r.id) })
    lines.push(`${who} ${words.join(' and ')}`)
  }

  const text: string[] = []
  if (down.length > 0) text.push(`pull requests can't be read for ${listed(down.flatMap(d => d.titles).map(named))}. Keep a timer, ${says}`)
  // Conflicts first, so the count of the rest hides none while others are named.
  moves.sort((a, b) => Number(b.conflict) - Number(a.conflict))
  if (moves.length > 0) text.push(`the target branch moved for ${listed(moves.map(m => m.text))}. A reminder, ${says}`)
  if (lines.length > 0) text.push(`${lines.join('; ')}. Act ${says}`)
  if (text.length === 0) return undefined
  return { text: text.map(t => `Brigade (plugin note): ${t}`).join('\n'), prs, down }
}

/** The note was dropped or rejected: the next read finds it again. */
export function prReleased(w: PrWatch, note: PrNote): void {
  for (const d of note.down) for (const t of d.titles) w.told.get(d.repo)?.delete(t)
  for (const p of note.prs) {
    const was = w.prs.get(p.key)
    if (was === undefined) continue
    for (const e of p.events) was.noted.delete(e)
    for (const id of p.reviews) was.seen.delete(id)
    if (p.reviews.length > 0) was.hold = 0
    was.move ??= p.move
  }
}
