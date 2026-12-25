// The one query that reads the pull requests of every lead's roster (docs/spec/brigade-panel/03-modules.md):
// what `gh` is asked, and what its answer says of each repository. ./pulls.ts says when, and runs it.
//
// The answer is text other people wrote. A title, a login and a branch name are read here by the rules of
// ../roster.ts and ../prs.ts, and what those leave out goes no further.

import { CHECK_FIELDS, entryOf, HEAD_FIELDS, isRecord, MERGED, mergedOf, REVIEW_FIELDS, watchedOf, withoutApproval } from '../prs.ts'
import type { WatchedPr } from '../prs.ts'
import { answerFor, prsOf } from '../roster.ts'
import type { GhPr } from '../roster.ts'
import type { Ran } from './processes.ts'

/** A repository, its owner/name checked and in lower case, the pull requests to read there and those whose checks are read too. */
export type Wanted = { repo: string; numbers: readonly number[]; watched: ReadonlySet<number> }

/** What one pass read of a repository. */
export type RepoRead = {
  /** None when the repository could not be read. */
  rows?: ReadonlyMap<number, GhPr>
  /** The numbers GitHub has no pull request for. */
  missing: ReadonlySet<number>
  /** The numbers GitHub was asked for. */
  asked: ReadonlySet<number>
  /** The open ones of `watched`, for the wake notes, and the numbers of those that could not be read whole. */
  watch: { prs: readonly WatchedPr[]; unread: ReadonlySet<number> }
  /** Why something was not read, for the service log: never what `gh` printed. */
  problem?: Error
}

/** What `gh api graphql` sends: a query of fixed text, and the values from the rosters and from GitHub that it names. */
export type Question = { query: string; variables: Record<string, string | number> }
/** Asks GitHub once. `problem` says that `gh` could not be started, `isSpent` that the pass has no run left, and nothing at all
 *  that it ran too long. */
export type Ask = (question: Question) => Promise<{ ran?: Ran; problem?: Error; isSpent?: boolean }>

/** The most pull requests one run asks for. It keeps an answer within the time and the size a run may take. */
export const MAX_ASKED = 50
/** How many pages after the first a pass reads of a list. */
export const MAX_PAGES = 5
/** The repositories asked at once, each in a run of its own. */
const AT_ONCE = 4

const ROW =
  'fragment Row on PullRequest{number title state isDraft additions deletions updatedAt url isCrossRepository author{login} baseRefName headRefName ' +
  'latestReviews(first:100){nodes{state authorAssociation author{login}}}}'
const WATCH =
  `fragment Watch on PullRequest{${HEAD_FIELDS} reviews(last:100){pageInfo{hasPreviousPage startCursor} nodes{${REVIEW_FIELDS}}} ` +
  `statusCheckRollup{contexts(first:100){pageInfo{hasNextPage endCursor} nodes{${CHECK_FIELDS}}}}}`
/** The fields that `Watch` alone asks for: when one of them fails, the row still stands. */
const WATCH_ONLY = new Set<unknown>(['headRefOid', 'mergeable', 'mergeStateStatus', 'reviewDecision', 'baseRef', 'reviews', 'statusCheckRollup'])
const OPEN_FIELDS = 'pageInfo{hasNextPage endCursor} nodes{number headRefName isCrossRepository}'

type Fields = Record<string, unknown>
type Data = { data: Fields; errors: readonly { type: unknown; path: readonly unknown[] }[] }
/** A run that gave nothing. `isFinal`: asking again now would give nothing either. `isSpent`: `gh` was not asked. */
type Failure = { problem: Error; isFinal: boolean; isSpent?: boolean }

const inside = (v: unknown, ...path: readonly string[]): unknown => path.reduce<unknown>((o, key) => (isRecord(o) ? o[key] : undefined), v)
const listIn = (v: unknown): unknown[] => {
  const nodes = inside(v, 'nodes')
  return Array.isArray(nodes) ? nodes : []
}
const failed = (message: string, code?: unknown): Error => Object.assign(new Error(message), code === undefined ? {} : { code })
/** GitHub's word for an error, when it is one of its fixed ones. */
const wordOf = (type: unknown) => (typeof type === 'string' && /^[A-Z_]{1,40}$/.test(type) ? type : undefined)

/** Collects a query's variables, so that no roster text or cursor is ever in the query itself. */
function variables() {
  const names: string[] = []
  const given: Question['variables'] = {}
  const add = (type: 'String' | 'Int', value: string | number) => {
    const name = `v${names.length}`
    names.push(`$${name}:${type}!`)
    given[name] = value
    return `$${name}`
  }
  const repository = (repo: string) => {
    const [owner = '', name = ''] = repo.split('/')
    return `repository(owner:${add('String', owner)},name:${add('String', name)})`
  }
  const question = (body: string, fragments = ''): Question => ({ query: `query(${names.join(',')}){${body}}${fragments}`, variables: given })
  return { add, repository, question }
}

function firstQuery(wanted: readonly Wanted[]): Question {
  const { add, repository, question } = variables()
  const isWatched = wanted.some(({ watched }) => watched.size > 0)
  const body = wanted.map(({ repo, numbers, watched }, r) => {
    const pulls = numbers.map((number, p) => `p${p}:pullRequest(number:${add('Int', number)}){...Row${watched.has(number) ? ' ...Watch' : ''}}`)
    const open = `open:pullRequests(states:OPEN,first:100,orderBy:{field:CREATED_AT,direction:DESC}){${OPEN_FIELDS}}`
    return `r${r}:${repository(repo)}{nameWithOwner ${open} ${watched.size > 0 ? `${MERGED} ` : ''}${pulls.join(' ')}}`
  })
  return question(body.join(' '), ` ${ROW}${isWatched ? ` ${WATCH}` : ''}`)
}

/** What a run said, or why it said nothing. An answer with errors in it still counts: `gh` prints it whole and exits 1. */
function answerOf({ ran, problem, isSpent }: Awaited<ReturnType<Ask>>): Data | Failure {
  if (isSpent) return { problem: failed('the pass has no run left'), isFinal: true, isSpent }
  if (problem) return { problem, isFinal: true }
  if (!ran || ran.isStdoutTruncated) return { problem: failed('gh gave no whole answer in time'), isFinal: false }
  const { exitCode, stdout } = ran
  let said: unknown
  try {
    said = JSON.parse(stdout)
  } catch {
    // 4 is `gh`'s own code for a missing sign-in.
    return { problem: failed('gh printed no JSON', exitCode || undefined), isFinal: exitCode === 4 }
  }
  const given = inside(said, 'errors')
  const errors = (Array.isArray(given) ? given : []).map(error => {
    const path = inside(error, 'path')
    return { type: inside(error, 'type'), path: Array.isArray(path) ? path : [] }
  })
  const data = inside(said, 'data')
  const isPlaced = errors.every(({ path }) => typeof path[0] === 'string')
  if (isRecord(data) && isPlaced && (exitCode === 0 || errors.length > 0)) return { data, errors }
  // A refused sign-in and spent points are the same for each repository, so they are not asked one by one.
  const isRefused = /^4\d\d$/.test(String(inside(said, 'status'))) || errors.some(({ type }) => /^RATE_LIMIT/.test(String(type)))
  return { problem: failed('gh gave no answer', exitCode || undefined), isFinal: isRefused }
}

/** A list that goes on after its first page, and where what is read of it goes. */
type More = {
  repo: string
  /** None for a repository's open pull requests. */
  number?: number
  head?: unknown
  kind: 'checks' | 'reviews' | 'open'
  cursor: string
  take(nodes: readonly unknown[]): void
  lost(): void
}

const PAGE = { checks: ['hasNextPage', 'endCursor'], reviews: ['hasPreviousPage', 'startCursor'], open: ['hasNextPage', 'endCursor'] } as const
/** Where a list goes on, `whole` when it does not, and `lost` when it does and GitHub did not say where. */
function nextOf(kind: More['kind'], list: unknown): { cursor: string } | 'whole' | 'lost' {
  const [has, at] = PAGE[kind]
  if (inside(list, 'pageInfo', has) !== true) return 'whole'
  const cursor = inside(list, 'pageInfo', at)
  return typeof cursor === 'string' && cursor !== '' && cursor.length <= 1000 ? { cursor } : 'lost'
}

function pageQuery(more: readonly More[]): Question {
  const { add, repository, question } = variables()
  return question(more.map(({ repo, number, kind, cursor }, m) => {
    const inner = () => {
      const after = add('String', cursor)
      if (kind === 'open') return `open:pullRequests(states:OPEN,first:100,after:${after},orderBy:{field:CREATED_AT,direction:DESC}){${OPEN_FIELDS}}`
      const pull = `pullRequest(number:${add('Int', number ?? 0)})`
      return kind === 'reviews'
        ? `${pull}{headRefOid reviews(last:100,before:${after}){pageInfo{hasPreviousPage startCursor} nodes{${REVIEW_FIELDS}}}}`
        : `${pull}{headRefOid statusCheckRollup{contexts(first:100,after:${after}){pageInfo{hasNextPage endCursor} nodes{${CHECK_FIELDS}}}}}`
    }
    return `m${m}:${repository(repo)}{${inner()}}`
  }).join(' '))
}

/** Whether GitHub left this part out because the query was too heavy, which the part alone may not be. */
const isTooHeavy = ({ errors }: Data, part: string) => errors.some(({ type, path }) => type === 'RESOURCE_LIMITS_EXCEEDED' && path[0] === part)

/** Calls `read` for each, `AT_ONCE` at a time. */
async function eachOf<T>(items: readonly T[], read: (item: T) => Promise<void>): Promise<void> {
  const queue = items.values()
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (const item of queue) await read(item)
  }))
}

/** Reads the next page of each of these lists. The answer is the lists that go on after it. */
async function readPage(now: readonly More[], ask: Ask): Promise<More[]> {
  const said = answerOf(await ask(pageQuery(now)))
  const repos = new Set(now.map(({ repo }) => repo))
  const left: More[] = []
  /** Asks these again, a repository at a time: as with the first pages, one must not take the others down. */
  const askAlone = (lists: readonly More[]) => eachOf([...new Set(lists.map(({ repo }) => repo))], async repo => void left.push(...(await readPage(lists.filter(more => more.repo === repo), ask))))
  if (!('data' in said) && !said.isFinal && repos.size > 1) {
    await askAlone(now)
    return left
  }
  const heavy = repos.size > 1 && 'data' in said ? now.filter((_, m) => isTooHeavy(said, `m${m}`)) : []
  for (const [m, more] of now.entries()) {
    if (heavy.includes(more)) continue
    const isRead = 'data' in said && !said.errors.some(({ path }) => path[0] === `m${m}`)
    const node = isRead ? inside(said.data, `m${m}`) : undefined
    const pull = inside(node, 'pullRequest')
    const list = more.kind === 'open' ? inside(node, 'open') : more.kind === 'reviews' ? inside(pull, 'reviews') : inside(pull, 'statusCheckRollup', 'contexts')
    // A push since the first page put other checks there.
    const next = isRecord(list) && (more.kind === 'open' || inside(pull, 'headRefOid') === more.head) ? nextOf(more.kind, list) : 'lost'
    if (next === 'lost') {
      more.lost()
      continue
    }
    more.take(listIn(list))
    if (next !== 'whole') left.push({ ...more, cursor: next.cursor })
  }
  await askAlone(heavy)
  return left
}

/** Reads the pages after the first, for every list at once, and gives up on what is left after `MAX_PAGES`. */
async function readOn(first: readonly More[], ask: Ask): Promise<void> {
  // The open pull requests serve a stack's link alone, so they come after what the notes need.
  let left = [...first].sort((a, b) => Number(a.kind === 'open') - Number(b.kind === 'open'))
  for (let page = 0; page < MAX_PAGES && left.length > 0; page++) left = [...left.slice(MAX_ASKED), ...(await readPage(left.slice(0, MAX_ASKED), ask))]
  for (const more of left) more.lost()
}

/** One repository's part of an answer, while its further pages come. `end` says what was read. */
function partOf({ repo, numbers, watched }: Wanted, r: number, { data, errors }: Data): { more: More[]; end(): RepoRead } {
  const node = data[`r${r}`]
  const missing = new Set<number>()
  const unread = new Set<number>()
  /** Those whose older reviews were not all read. */
  const cut = new Set<number>()
  let isWatchDown = false
  let problem: Error | undefined
  let isDown = !isRecord(node) || String(inside(node, 'nameWithOwner')).toLowerCase() !== repo
  if (isDown) problem = failed('the answer names no such repository')
  for (const { type, path } of errors) {
    if (path[0] !== `r${r}`) continue
    const at = typeof path[1] === 'string' ? /^p(\d+)$/.exec(path[1]) : null
    const number = at ? numbers[Number(at[1])] : undefined
    if (number !== undefined && path.length === 2 && type === 'NOT_FOUND') {
      missing.add(number)
      continue
    }
    problem = failed('GitHub left out a part of the answer', wordOf(type))
    if (path[1] === 'merged') isWatchDown = true
    else if (number !== undefined && WATCH_ONLY.has(path[2])) unread.add(number)
    else isDown = true
  }

  const asked = new Set(numbers)
  const more: More[] = []
  const goOn = (kind: More['kind'], list: unknown, take: More['take'], lost: () => void, of: { number?: number; head?: unknown } = {}) => {
    const next = nextOf(kind, list)
    const end = () => {
      problem = failed('a further page was not read')
      lost()
    }
    if (next === 'lost') end()
    else if (next !== 'whole') more.push({ repo, ...of, kind, cursor: next.cursor, take, lost: end })
  }
  const open = listIn(inside(node, 'open'))
  const pulls = numbers.flatMap((number, p) => {
    const pull = inside(node, `p${p}`)
    return isRecord(pull) && pull.number === number ? [{ number, pull }] : []
  })
  const watching = pulls.filter(({ number, pull }) => watched.has(number) && pull.state === 'OPEN' && pull.isCrossRepository === false)
  if (!isDown) {
    // Without its last pages a stack's link may be missing from a row, and the row still stands.
    goOn('open', inside(node, 'open'), nodes => open.push(...nodes), () => {})
    for (const { number, pull } of watching) {
      const of = { number, head: pull.headRefOid }
      const checks = inside(pull, 'statusCheckRollup', 'contexts')
      const reviews = pull.reviews
      goOn('checks', checks, nodes => listIn(checks).push(...nodes), () => unread.add(number), of)
      // The reviews come oldest first, and the pages from the newest back.
      goOn('reviews', reviews, nodes => listIn(reviews).unshift(...nodes), () => cut.add(number), of)
    }
  }

  return {
    more,
    end() {
      const listed = pulls.map(({ pull }) => ({
        ...pull, base: pull.baseRefName, head: pull.headRefName,
        // The author's own reviews are no word on the change.
        reviews: listIn(pull.latestReviews).filter(review => inside(review, 'author', 'login') !== inside(pull, 'author', 'login')).map(review => ({ s: inside(review, 'state'), as: inside(review, 'authorAssociation') })),
      }))
      const heads = open.flatMap(one => {
        const number = inside(one, 'number')
        return typeof number === 'number' && inside(one, 'isCrossRepository') === false ? [{ number, head: inside(one, 'headRefName') }] : []
      })
      const rows = isDown ? undefined : answerFor(repo, prsOf(listed, heads))
      if (!rows) return { asked, missing, watch: { prs: [], unread: watched }, problem: problem ?? failed('the answer is of another repository') }
      const merged = mergedOf(inside(node, 'merged'))
      const read = isWatchDown ? [] : watching.filter(({ number }) => !unread.has(number))
      const prs = watchedOf(read.map(({ pull }) => entryOf(pull, merged))).filter(pr => pr.repo === repo)
      // One that has ended, or is a fork's, has no checks to read.
      const isOver = (pull: Fields) => pull.isCrossRepository === true || pull.state === 'MERGED' || pull.state === 'CLOSED'
      const done = new Set([...missing, ...pulls.filter(({ pull }) => isOver(pull)).map(({ number }) => number), ...prs.map(({ number }) => number).filter(number => !cut.has(number))])
      return {
        rows, asked, missing, problem,
        watch: { prs: prs.map(pr => (cut.has(pr.number) ? withoutApproval(pr) : pr)), unread: new Set([...watched].filter(number => !done.has(number))) },
      }
    },
  }
}

/** Parts of at most `MAX_ASKED` pull requests, several repositories in one where they fit. */
function runsOf(wanted: readonly Wanted[]): Wanted[][] {
  const runs: Wanted[][] = []
  let room = 0
  for (const { repo, numbers, watched } of wanted) {
    for (let from = 0; from < numbers.length; ) {
      if (room === 0) {
        runs.push([])
        room = MAX_ASKED
      }
      const part = numbers.slice(from, from + room)
      runs.at(-1)?.push({ repo, numbers: part, watched: new Set(part.filter(number => watched.has(number))) })
      from += part.length
      room -= part.length
    }
  }
  return runs
}

/**
 * Reads these pull requests in one pass: one run, or as few as `MAX_ASKED` allows, and what the further pages need. When a
 * run for several repositories gives nothing, each is asked alone. One that then still gives nothing goes into `apart`, and
 * the later passes ask it alone from the start, `AT_ONCE` of them in turn, and more while those answer, so that it holds up
 * the others once. The answer leaves out what there was no run for.
 */
export async function readPulls(wanted: readonly Wanted[], ask: Ask, apart = new Set<string>()): Promise<Map<string, RepoRead>> {
  const parts: { repo: string; end(): RepoRead }[] = []
  const more: More[] = []
  let final: Failure | undefined

  const again: Wanted[] = []

  /** `silent` when this run itself gave nothing, and `stopped` when no more runs can. */
  async function readRun(run: readonly Wanted[], isLast: boolean): Promise<'read' | 'silent' | 'stopped'> {
    const said = final ?? answerOf(await ask(firstQuery(run)))
    if ('data' in said) {
      for (const [r, one] of run.entries()) {
        if (!isLast && isTooHeavy(said, `r${r}`)) {
          again.push(one)
          continue
        }
        const part = partOf(one, r, said)
        more.push(...part.more)
        parts.push({ repo: one.repo, end: part.end })
      }
      return 'read'
    }
    if (said.isFinal) final = said
    if ((said.isFinal || isLast) && !said.isSpent) {
      for (const { repo, numbers, watched } of run) parts.push({ repo, end: () => ({ asked: new Set(numbers), missing: new Set(), watch: { prs: [], unread: watched }, problem: said.problem }) })
    }
    return said.isFinal ? 'stopped' : 'silent'
  }

  for (const run of runsOf(wanted.filter(({ repo }) => !apart.has(repo)))) {
    const came = await readRun(run, run.length === 1)
    if (came === 'silent' && run.length > 1) again.push(...run)
  }

  const waiting = [...apart].flatMap(repo => wanted.find(one => one.repo === repo) ?? [])
  let turn = waiting.splice(0, AT_ONCE)
  let alone = [...turn.flatMap(one => runsOf([one]).flat()), ...again]
  while (alone.length > 0) {
    const came = { read: new Set<string>(), silent: new Set<string>(), stopped: new Set<string>() }
    // A slow run ends after the quick ones, which may have used the last run by then, so each goes by its own answer.
    await eachOf(alone, async one => void came[await readRun([one], true)].add(one.repo))
    for (const repo of came.read) if (!came.silent.has(repo) && !came.stopped.has(repo)) apart.delete(repo)
    for (const repo of came.silent) {
      // With none of them read, GitHub itself may be down, and none of them is the slow one.
      if (!apart.delete(repo) && came.read.size === 0) continue
      apart.add(repo)
    }
    // While they all answer, GitHub is well again, and the next ones need not wait for a later pass.
    turn = turn.every(({ repo }) => !apart.has(repo)) ? waiting.splice(0, AT_ONCE) : []
    alone = turn.flatMap(one => runsOf([one]).flat())
  }
  await readOn(more, ask)

  const read = new Map<string, RepoRead>()
  for (const { repo, end } of parts) {
    const [before, now] = [read.get(repo), end()]
    // A repository with more pull requests than one run takes is read when each of its parts is.
    read.set(repo, !before ? now : {
      ...(before.rows && now.rows ? { rows: new Map([...before.rows, ...now.rows]) } : {}),
      asked: new Set([...before.asked, ...now.asked]),
      missing: new Set([...before.missing, ...now.missing]),
      watch: { prs: [...before.watch.prs, ...now.watch.prs], unread: new Set([...before.watch.unread, ...now.watch.unread]) },
      problem: before.problem ?? now.problem,
    })
  }
  return read
}
