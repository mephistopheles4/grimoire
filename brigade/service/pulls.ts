// The service's one reader of pull requests (docs/spec/brigade-panel/03-modules.md): it asks `gh` about those on the
// rosters of the leads whose panels are looked at, all in one query (./pulls-query.ts), and tells each lead of its own
// alone. The wake notes (./wakes.ts) take the same answer. What `gh` answered is kept in memory.

import { memberOf } from '../dispatch.ts'
import type { QuickAnswers } from '../quick.ts'
import { formOf } from '../prs.ts'
import type { WatchedPr } from '../prs.ts'
import { REPO } from '../roster.ts'
import type { GhPr } from '../roster.ts'
import type { Card, LoosePr } from '../types'
import type { ViewWatch } from '../view-shape.mjs'
import { cardPrs, cardRepo, loosePulls, prNumber } from '../view.ts'
import { openFiles } from './files.ts'
import type { DispatchRecord } from './files.ts'
import { leadKeyOf } from './leadership.ts'
import type { Leads } from './leads.ts'
import type { Members } from './members.ts'
import { programPath } from './ports.ts'
import { run } from './processes.ts'
import type { Ran } from './processes.ts'
import { readPulls } from './pulls-query.ts'
import type { Ask, Wanted } from './pulls-query.ts'

export type Looked = {
  /**
   * The roster's cards in their order, for `prRows` and `quickAction`, and none when the roster cannot be read.
   * One that names no repository has its member's here, when that is not the pinned one.
   */
  cards: Card[]
  /** The roster's pull requests with no session that no card carries (GRIM-581). */
  loose: { repo: string; number: number }[]
  /** The answers for these cards, and for no other lead's. */
  answers: QuickAnswers
  /** The places of the cards with an open pull request whose checks still run, by the last full pass that read checks. */
  checking?: ReadonlySet<number>
  /** One of their repositories could not be read the last time. */
  isDown: boolean
}

/** What a lead's pull requests come from: its cards, its members and the repository of its folder, which a card that names none means. */
export type Given = { cards: readonly Card[]; prs?: readonly LoosePr[]; own: readonly DispatchRecord[]; pinnedRepo?: string }

/**
 * What a full pass read for the wake notes, by repository in lower case: the open pull requests, and the numbers of those that
 * could not be read whole. Each pass gives one, so a reader that counts its readings counts passes.
 */
export type Reading = ReadonlyMap<string, { prs: readonly WatchedPr[]; unread: ReadonlySet<number> }>

export type PullRequests = {
  /** What is known of a conversation's pull requests. The service asks about them from now on, until nobody has looked for a while.
   *  `given` is of a lead whose own host keeps its roster (./reports.ts), and has its checks and reviews read too, for its watch. */
  look(connection: string, lead: string, given?: Given): Looked
  /** What the last full pass read of the pull requests of this conversation's last look, and of no other lead's there. */
  watched(connection: string, lead: string): ViewWatch
  /** Non-mutating read of a conversation's current cards and known PR rows without arming or extending polling. */
  peek(connection: string, lead: string): Looked
  /** A look for the wake notes of an attached panel, also behind a hidden tab: from the next full pass on, its pull requests' checks and reviews are read too. */
  keep(connection: string, lead: string): void
  /** Ends the look of a detached panel immediately. */
  drop(connection: string, lead: string): void
  /** Calls `take` after each full pass that read something for the wake notes. The answer ends that. */
  onRead(take: (reading: Reading) => void): () => void
  /** Ends the run under way, and starts no other. */
  close(): void
}

/** The time from one full pass to the next. */
const EVERY_MS = 60000
/** A pass starts at most this many times in that time, the small ones for new pull requests included. */
const MAX_PASSES = 6
/** The most runs of `gh` in a full pass, and in a small one: with `MAX_PASSES`, 30 a minute for all leads together. The second try of a run whose token GitHub refused is outside this count. */
const MAX_RUNS = { full: 20, small: 2 }
/** How long the passes go on after a panel's last look. */
const LOOK_LASTS_MS = 2 * 60000
const RUN_MS = 15000
/** The host is fixed: `gh` would take another from its own settings. The query and its values, private repositories' names
 *  among them, go in on its input, since other accounts and a managed host's tools can read a command line. */
const ARGS = ['api', 'graphql', '--hostname', 'github.com', '--input', '-']
/** The most one run may print. `gh` prints GitHub's answer as it came, and 50 pull requests with 100 checks each come to over 1 MiB. */
const MAX_BYTES = 8 * 1024 * 1024

/** Without the tokens that `gh` takes for github.com from its environment, it uses the sign-in it keeps itself. */
const NO_TOKEN = { GH_TOKEN: undefined, GITHUB_TOKEN: undefined }
const hasToken = () => Object.keys(NO_TOKEN).some(name => process.env[name])

function saidBy(ran: Ran | undefined): Record<string, unknown> {
  try {
    return Object(JSON.parse(ran?.stdout ?? '')) as Record<string, unknown>
  } catch {
    return {}
  }
}
/** GitHub's answer to a sign-in it does not take. */
const isRefusedSignIn = (ran: Ran | undefined) => ran !== undefined && ran.exitCode !== 0 && String(saidBy(ran).status) === '401'
const hasData = (ran: Ran | undefined) => typeof (saidBy(ran).data ?? undefined) === 'object'

/** One repository, as `gh` last answered for it: its rows, none before the first answer, every number it was asked for, and when it last was. */
type Known = { rows?: ReadonlyMap<number, GhPr>; asked: Set<number>; at: number; isDown: boolean; isLogged: boolean }

/** What one conversation's panel last looked at: by repository, in lower case, its pull requests and what their cards say of them. */
type Look = { at: number; wanted: ReadonlyMap<string, ReadonlyMap<number, Card['prState']>>; isWatched: boolean; base?: string }

const hasEnded = (state: Card['prState']) => state === 'merged' || state === 'closed'

/** `runs` is for a test, which has no `gh`, and so is `everyMs`, in place of `EVERY_MS`. */
export function openPullRequests({ folder, leads, members, runs = run, everyMs = EVERY_MS }: { folder: string; leads: Leads; members: Pick<Members, 'of'>; runs?: typeof run; everyMs?: number }): PullRequests {
  const files = openFiles(folder)
  const known = new Map<string, Known>()
  const looks = new Map<string, Look>()
  const takers = new Set<(reading: Reading) => void>()
  let lastFull: { at: number; reading: Reading } = { at: 0, reading: new Map() }
  const closing = new AbortController()
  /** When the last full pass started, and the last pass of either kind. */
  let fullAt = -Infinity
  let passAt = -Infinity
  let isPolling = false
  /** The repositories that hold up a run with others in it (./pulls-query.ts). */
  const apart = new Set<string>()
  let isCapLogged = false
  /** GitHub refused the environment's token, and the owner's own sign-in answered. */
  let isTokenRefused = false
  let timer: NodeJS.Timeout | undefined

  function givenOf(connection: string, lead: string): Given {
    const list = leads.roster(lead)
    const { pinnedRepo } = leads.meta(lead) ?? {}
    return { cards: 'value' in list && list.value ? list.value.cards : [], prs: 'value' in list ? list.value?.prs : undefined, own: members.of(connection, lead), pinnedRepo }
  }

  function inspect({ cards: given, prs, own, pinnedRepo }: Given): { looked: Looked; wanted: Map<string, Map<number, Card['prState']>> } {
    const base = pinnedRepo?.toLowerCase()
    // GRIM-509: a card that names no repository takes its member's, pinned or not; the pinned one is for a card with neither.
    // A member in the pinned repository leaves the card on it, so Merge is still offered there.
    const cards = given.map(card => {
      // A member that ended long ago still says where its card's pull request is, so its age does not count here.
      const member = card.repo === undefined ? memberOf(card, own, -Infinity) : undefined
      return member && member.repository?.toLowerCase() !== base ? { ...card, repo: member.repository } : card
    })
    const wanted = new Map<string, Map<number, Card['prState']>>()
    const answers = { base: new Map<number, GhPr>(), named: new Map<string, Map<number, GhPr>>() }
    const checking = new Set<number>()
    // With nobody looking there are no passes, and what the last one read is old.
    const reading = Date.now() - lastFull.at < LOOK_LASTS_MS ? lastFull.reading : undefined
    // Each pull request a card carries (GRIM-415); one that names no repository is the pinned one's.
    for (const [i, p] of cards.flatMap((card, i) => cardPrs(card).map(p => [i, p] as const))) {
      const repo = p.repo === undefined ? base : cardRepo(p)
      const number = Number(prNumber(p))
      if (repo === undefined || !number) continue
      wanted.set(repo, (wanted.get(repo) ?? new Map()).set(number, p.prState as Card['prState']))
      const hasEnded = p.prState === 'merged' || p.prState === 'closed'
      if (!hasEnded && reading?.get(repo)?.prs.some(pr => pr.number === number && pr.isChecking)) checking.add(i)
      const row = known.get(repo)?.rows?.get(number)
      if (!row) continue
      if (p.repo === undefined) answers.base.set(number, row)
      else answers.named.set(repo, (answers.named.get(repo) ?? new Map()).set(number, row))
    }
    const loose = loosePulls(prs, cards, base)
    for (const { repo, number } of loose) {
      wanted.set(repo, (wanted.get(repo) ?? new Map()).set(number, undefined))
      const row = known.get(repo)?.rows?.get(number)
      if (row) answers.named.set(repo, (answers.named.get(repo) ?? new Map()).set(number, row))
    }
    // Merge compares the pinned name with a row's, so it is spelled as `gh` spells it once there is a row.
    const [row] = known.get(base ?? '')?.rows?.values() ?? []
    return {
      wanted,
      looked: { cards, loose, checking, answers: { ...answers, pinned: row?.repo ?? pinnedRepo }, isDown: [...wanted.keys()].some(repo => known.get(repo)?.isDown) },
    }
  }

  function looked(connection: string, lead: string, given: Given, isWatched: boolean): Looked {
    const { looked, wanted } = inspect(given)
    const key = leadKeyOf(connection, lead)
    looks.set(key, { at: Date.now(), wanted, isWatched: isWatched || (looks.get(key)?.isWatched ?? false), base: given.pinnedRepo?.toLowerCase() })
    void poll()
    return looked
  }

  const look = (connection: string, lead: string, given?: Given): Looked => looked(connection, lead, given ?? givenOf(connection, lead), given !== undefined)

  function watched(connection: string, lead: string): ViewWatch {
    const { wanted, base } = looks.get(leadKeyOf(connection, lead)) ?? {}
    const repos = [...(wanted ?? [])].flatMap(([repo, numbers]) => {
      const read = lastFull.reading.get(repo)
      return read ? [{ repo, ...(repo === base ? { isOwn: true } : {}), prs: read.prs.filter(({ number }) => numbers.has(number)).map(formOf), unread: [...read.unread].filter(number => numbers.has(number)) }] : []
    })
    // A pass that read nothing for this lead is no reading of its, and gives its snapshot no new number.
    return { at: repos.length > 0 ? lastFull.at : 0, repos }
  }

  const keep = (connection: string, lead: string): void => void looked(connection, lead, givenOf(connection, lead), true)
  const peek = (connection: string, lead: string): Looked => inspect(givenOf(connection, lead)).looked

  function drop(connection: string, lead: string): void {
    looks.delete(leadKeyOf(connection, lead))
    if (looks.size > 0) return
    clearTimeout(timer)
    timer = undefined
  }

  // One pass at a time: a full one each `everyMs`, and between two of them a small one for pull requests nobody has read yet.
  async function poll(): Promise<void> {
    if (isPolling) return
    isPolling = true
    clearTimeout(timer)
    try {
      while (!closing.signal.aborted) {
        const next = nextPass()
        if (next === undefined) break
        if (next.dueAt > Date.now()) {
          timer = setTimeout(poll, next.dueAt - Date.now()).unref()
          break
        }
        await readPass(next.wanted, next.isFull)
      }
    } finally {
      isPolling = false
    }
  }

  /** What the leads that look want read, and when: undefined when there is nothing to ask. */
  function nextPass(): { wanted: Wanted[]; isFull: boolean; dueAt: number } | undefined {
    const now = Date.now()
    const wanted = new Map<string, { said: Map<number, Card['prState'][]>; watched: Set<number> }>()
    for (const [key, one] of looks) {
      if (now - one.at >= LOOK_LASTS_MS) {
        looks.delete(key)
        continue
      }
      for (const [repo, numbers] of one.wanted) {
        // A card's repository has passed this already; nothing else may be asked about.
        if (!REPO.test(repo)) continue
        const all = wanted.get(repo) ?? { said: new Map(), watched: new Set() }
        wanted.set(repo, all)
        for (const [number, said] of numbers) {
          all.said.set(number, [...(all.said.get(number) ?? []), said])
          if (one.isWatched) all.watched.add(number)
        }
      }
    }
    const full: Wanted[] = []
    const fresh: Wanted[] = []
    for (const [repo, { said, watched }] of wanted) {
      const { rows, isDown, asked } = known.get(repo) ?? {}
      // One that GitHub does not show, a fork's say, has ended when its card says so. After a failure the
      // repository is asked until `gh` answers, or `isDown` would stay true.
      const isOpen = ([number, states]: [number, Card['prState'][]]) => !rows || isDown || states.some(state => !hasEnded(rows.get(number)?.state ?? state))
      // A repository whose pull requests have all ended is left alone.
      if (![...said].some(isOpen)) continue
      full.push({ repo, numbers: [...said.keys()], watched })
      const unread = [...said.keys()].filter(number => !asked?.has(number))
      if (unread.length > 0) fresh.push({ repo, numbers: unread, watched: new Set() })
    }
    if (full.length === 0) return undefined
    // The ones asked longest ago come first, so what a pass had no run for is not left out twice.
    for (const list of [full, fresh]) list.sort((a, b) => (known.get(a.repo)?.at ?? 0) - (known.get(b.repo)?.at ?? 0))
    const soonest = passAt + everyMs / MAX_PASSES
    const fullDue = Math.max(fullAt + everyMs, soonest)
    return fresh.length > 0 && soonest < fullDue && fullDue > now ? { wanted: fresh, isFull: false, dueAt: soonest } : { wanted: full, isFull: true, dueAt: fullDue }
  }

  const ask: Ask = async question => {
    // The last two would put colours in what it prints. GH_CONFIG_DIR goes too (GRIM-204): Claude Code's
    // environment may name an agent identity's folder, which only that identity's shell shim can use, so
    // `gh` reads the owner's own folder, by the owner's accepted risk.
    const env = { GH_REPO: undefined, GH_HOST: undefined, GH_CONFIG_DIR: undefined, GH_FORCE_TTY: undefined, CLICOLOR_FORCE: undefined }
    const gh = programPath('gh', folder)
    if (!('value' in gh)) return { problem: new Error('no gh on the PATH') }
    try {
      const askAs = (more: NodeJS.ProcessEnv) => runs([gh.value, ...ARGS], { input: JSON.stringify(question), timeoutMs: RUN_MS, maxBytes: MAX_BYTES, cwd: folder, env: { ...env, ...more }, signal: closing.signal })
      const ran = await askAs(isTokenRefused ? NO_TOKEN : {})
      if (isTokenRefused || !hasToken() || !isRefusedSignIn(ran) || closing.signal.aborted) return { ran }
      // `gh` puts a token before every sign-in it keeps, and an agent identity's token is one that only its own shell can use (GRIM-721).
      const own = await askAs(NO_TOKEN)
      if (hasData(own)) isTokenRefused = true
      // With no sign-in kept, or that one refused too, the first refusal is the answer. Else it is the kept one's, no answer in time included:
      // the repositories are then asked one by one, and a slow one doesn't keep the others from their turn.
      return { ran: isRefusedSignIn(own) || own?.exitCode === 4 ? ran : own }
    } catch (thrown) {
      // Some programs cannot even be started, and then it throws.
      return { problem: thrown instanceof Error ? thrown : new Error('gh did not start') }
    }
  }

  async function readPass(wanted: readonly Wanted[], isFull: boolean): Promise<void> {
    passAt = Date.now()
    if (isFull) fullAt = passAt
    let left = isFull ? MAX_RUNS.full : MAX_RUNS.small
    let isSpent = false
    const read = await readPulls(wanted, async question => {
      if (closing.signal.aborted) return { problem: new Error('closed') }
      if (left === 0) return { isSpent: (isSpent = true) }
      left--
      return ask(question)
    }, apart)
    if (closing.signal.aborted) return
    if (isFull) {
      if (isSpent && !isCapLogged) files.error('pull-requests', new Error('more runs than a pass may take'))
      isCapLogged = isSpent
    }
    const reading = new Map<string, { prs: readonly WatchedPr[]; unread: ReadonlySet<number> }>()
    for (const { repo, watched } of wanted) {
      const one = read.get(repo)
      if (!one) continue
      const { rows, asked, missing, watch, problem } = one
      const before = known.get(repo)
      const isStillWanted = (number: number) => [...looks.values()].some(look => look.wanted.get(repo)?.has(number))
      // What this pass did not read keeps what was known.
      const kept = [...(before?.rows ?? [])].filter(([number]) => isStillWanted(number))
      const vanished = [...missing].filter(number => before?.rows?.has(number) && !hasEnded(before.rows.get(number)?.state))
      known.set(repo, {
        rows: rows ? new Map([...kept, ...rows]) : before?.rows,
        // One whose row was dropped is new again when its lead comes back.
        asked: new Set([...(before?.asked ?? []), ...asked].filter(isStillWanted)),
        at: passAt,
        isDown: !rows,
        isLogged: problem !== undefined || !rows,
      })
      if (problem && !before?.isLogged) files.error('pull-requests', problem)
      if (isFull && watched.size > 0) reading.set(repo, { prs: watch.prs, unread: new Set([...watch.unread, ...vanished, ...[...watched].filter(number => !asked.has(number))]) })
    }
    if (isFull) lastFull = { at: passAt, reading }
    if (reading.size > 0) for (const take of takers) take(reading)
  }

  return {
    look,
    watched,
    peek,
    keep,
    drop,
    onRead(take) {
      takers.add(take)
      return () => void takers.delete(take)
    },
    close() {
      clearTimeout(timer)
      closing.abort()
    },
  }
}
