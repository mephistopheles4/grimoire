// The pull requests the Brigade panel shows (docs/spec/brigade-panel/03-modules.md):
// the service asks `gh` about those on the rosters of the leads whose panels are
// looked at, and tells each lead of its own alone. What `gh` answered is kept in memory.

import { memberOf } from '../dispatch.ts'
import type { QuickAnswers } from '../quick.ts'
import { answerFor, GH_ARGV, ghOneArgv, missingPrs, parsePrList } from '../roster.ts'
import type { GhPr } from '../roster.ts'
import type { Card, LoosePr } from '../types'
import { cardPrs, cardRepo, loosePulls, prNumber } from '../view.ts'
import { envFor } from './acp.ts'
import { openFiles } from './files.ts'
import type { DispatchRecord } from './files.ts'
import { leadKeyOf, parseLeadKey } from './leadership.ts'
import type { Leads } from './leads.ts'
import type { Members } from './members.ts'
import { programPath } from './ports.ts'
import { run } from './processes.ts'

export type Looked = {
  /**
   * The roster's cards in their order, for `prRows`, and none when the roster cannot be read.
   * With nothing pinned, one that names no repository has its member's here. `quickAction`
   * takes the cards as `leads.roster` gives them.
   */
  cards: Card[]
  /** The roster's pull requests with no session that no card carries (GRIM-581). */
  loose: { repo: string; number: number }[]
  /** The answers for these cards, and for no other lead's. */
  answers: QuickAnswers
  /** The last run for one of their repositories gave no answer. */
  isDown: boolean
}

/** What a lead's pull requests come from: its cards, its members and the repository of its folder, which a card that names none means. */
export type Given = { cards: readonly Card[]; prs?: readonly LoosePr[]; own: readonly DispatchRecord[]; pinnedRepo?: string }

export type PullRequests = {
  /** What is known of a conversation's pull requests. The service asks about them from now on, until nobody has looked for a while.
   *  `given` is of a lead whose own host keeps its roster (./reports.ts). */
  look(connection: string, lead: string, given?: Given): Looked
  /** Non-mutating read of a conversation's current cards and known PR rows without arming or extending polling. */
  peek(connection: string, lead: string): Looked
  /** Extends look tracking while an attached panel waits behind a hidden tab, or awaits an immediate single-repo check. */
  keep(connection: string, lead: string, repo?: string): Promise<Looked>
  /** Ends wake look tracking for a detached panel immediately. */
  drop(connection: string, lead: string): void
  /** Ends the run under way, and starts no other. */
  close(): void
}

/** A repository is asked once in this time, and all of them together `MAX_RUNS` times. */
const EVERY_MS = 60000
const MAX_RUNS = 6
/** How long the polls go on after a panel's last look. */
const LOOK_LASTS_MS = 2 * 60000
const RUN_MS = 15000

/** One repository, as `gh` last answered for it. It has no rows before the first answer. */
type Known = { askedAt: number; rows?: ReadonlyMap<number, GhPr>; isDown: boolean }

/** What one conversation's panel last looked at: by repository, in lower case, its pull requests and what their cards say of them. */
type Look = { at: number; wanted: ReadonlyMap<string, ReadonlyMap<number, Card['prState']>> }

const hasEnded = (state: Card['prState']) => state === 'merged' || state === 'closed'

/** `runs` is for a test, which has no `gh`. */
export function openPullRequests({ folder, leads, members, runs = run }: { folder: string; leads: Leads; members: Pick<Members, 'of'>; runs?: typeof run }): PullRequests {
  const files = openFiles(folder)
  /** The one asked longest ago comes first. */
  const known = new Map<string, Known>()
  const looks = new Map<string, Look>()
  /** The conversations that had a run. The one whose run was longest ago comes first. */
  const turns = new Set<string>()
  const closing = new AbortController()
  /** When the last runs started, at most `MAX_RUNS` of them. */
  const asking = new Map<string, Promise<void>>()
  const waits = new Map<string, Set<() => void>>()
  let startedAt: number[] = []
  let isPolling = false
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
    // Each pull request a card carries (GRIM-415); one that names no repository is the pinned one's.
    for (const p of cards.flatMap(card => cardPrs(card))) {
      const repo = p.repo === undefined ? base : cardRepo(p)
      const number = Number(prNumber(p))
      if (repo === undefined || !number) continue
      wanted.set(repo, (wanted.get(repo) ?? new Map()).set(number, p.prState as Card['prState']))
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
      looked: { cards, loose, answers: { ...answers, pinned: row?.repo ?? pinnedRepo }, isDown: [...wanted.keys()].some(repo => known.get(repo)?.isDown) },
    }
  }

  function look(connection: string, lead: string, given = givenOf(connection, lead)): Looked {
    const { looked, wanted } = inspect(given)
    looks.set(leadKeyOf(connection, lead), { at: Date.now(), wanted })
    void poll()
    return looked
  }

  const peek = (connection: string, lead: string): Looked => inspect(givenOf(connection, lead)).looked

  async function waitForSlot(key: string, waitMs: number): Promise<void> {
    await new Promise<void>(resolve => {
      const group = waits.get(key) ?? new Set<() => void>()
      waits.set(key, group)
      const done = () => {
        clearTimeout(waitTimer)
        group.delete(done)
        if (group.size === 0) waits.delete(key)
        resolve()
      }
      const waitTimer = setTimeout(done, waitMs).unref()
      group.add(done)
    })
  }

  function wakeWaits(key?: string): void {
    if (key !== undefined) {
      for (const done of [...(waits.get(key) ?? [])]) done()
      return
    }
    for (const group of [...waits.values()]) for (const done of [...group]) done()
  }

  async function keep(connection: string, lead: string, repo?: string): Promise<Looked> {
    const key = leadKeyOf(connection, lead)
    const { looked, wanted } = inspect(givenOf(connection, lead))
    looks.set(key, { at: Date.now(), wanted })
    if (repo !== undefined && !closing.signal.aborted) {
      const target = repo.toLowerCase()
      while (!closing.signal.aborted && looks.has(key)) {
        const busy = asking.get(target)
        if (busy) {
          await busy
          break
        }
        const waitMs = startedAt.length < MAX_RUNS ? 0 : EVERY_MS + startedAt[0] - Date.now()
        if (waitMs <= 0) {
          tookTurn(key)
          await ask(target)
          break
        }
        await waitForSlot(key, waitMs)
      }
      return inspect(givenOf(connection, lead)).looked
    }
    void poll()
    return looked
  }

  function drop(connection: string, lead: string): void {
    const key = leadKeyOf(connection, lead)
    looks.delete(key)
    wakeWaits(key)
    if (!nextTurn()) {
      clearTimeout(timer)
      timer = undefined
    }
  }

  /** Whose turn a look is: the conversation's, so one that looks through two connections has one turn. */
  const turnOf = (key: string): string => parseLeadKey(key).conversation ?? key

  function tookTurn(key: string): void {
    const turn = turnOf(key)
    turns.delete(turn)
    turns.add(turn)
  }

  // One run at a time. The conversations take turns, and in its turn each has the repository of its own that has
  // waited longest, so one with many repositories gets no more runs than another that waits.
  async function poll(): Promise<void> {
    if (isPolling) return
    isPolling = true
    clearTimeout(timer)
    while (!closing.signal.aborted) {
      const next = nextTurn()
      if (next === undefined) break
      const mayStartAt = Math.max(next.dueAt, startedAt.length < MAX_RUNS ? 0 : EVERY_MS + startedAt[0])
      if (mayStartAt > Date.now()) {
        timer = setTimeout(poll, mayStartAt - Date.now()).unref()
        break
      }
      tookTurn(next.key)
      await ask(next.repo)
    }
    isPolling = false
  }

  /** Of the conversations with a repository that is due, the one that had a run longest ago. With none due, the one that is due first. */
  function nextTurn(): { key: string; repo: string; dueAt: number } | undefined {
    // One that `gh` does not list, a fork's or an old one, has ended when its card says so. After a
    // failure the repository is asked until `gh` answers, or `isDown` would stay true.
    const isOpen = (repo: string, number: number, said: Card['prState']) => {
      const { rows, isDown } = known.get(repo) ?? {}
      return !rows || isDown || !hasEnded(rows.get(number)?.state ?? said)
    }
    const now = Date.now()
    const asked = [...known.keys()]
    const waiting: { key: string; repo: string; dueAt: number }[] = []
    for (const [key, { at, wanted }] of looks) {
      if (now - at >= LOOK_LASTS_MS) {
        looks.delete(key)
        continue
      }
      // Of the repositories that have a pull request not known to have ended, the one asked longest ago.
      const [repo] = [...wanted]
        .filter(([name, numbers]) => [...numbers].some(([number, said]) => isOpen(name, number, said)))
        .map(([name]) => name)
        .sort((a, b) => asked.indexOf(a) - asked.indexOf(b))
      if (repo === undefined) continue
      const before = known.get(repo)
      waiting.push({ key, repo, dueAt: before ? before.askedAt + EVERY_MS : 0 })
    }
    const looking = new Set([...looks.keys()].map(turnOf))
    for (const turn of turns) if (!looking.has(turn)) turns.delete(turn)
    const taken = [...turns]
    const due = waiting.filter(({ dueAt }) => dueAt <= now)
    return due.length > 0 ? due.sort((a, b) => taken.indexOf(turnOf(a.key)) - taken.indexOf(turnOf(b.key)))[0] : waiting.sort((a, b) => a.dueAt - b.dueAt)[0]
  }

  async function ask(repo: string): Promise<void> {
    const busy = asking.get(repo)
    if (busy) return busy
    const runAsk = (async () => {
      const before = known.get(repo)
      const now: Known = { askedAt: Date.now(), rows: before?.rows, isDown: before?.isDown ?? false }
      known.delete(repo)
      known.set(repo, now)
      startedAt = [...startedAt, now.askedAt].slice(-MAX_RUNS)
      // The last two would put colours in what it prints. GH_CONFIG_DIR goes too (GRIM-204): Claude Code's
      // environment may name an agent identity's folder, which only that identity's shell shim can use, so
      // `gh` reads the owner's own folder, by the owner's accepted risk.
      const env = { ...envFor(), GH_REPO: `github.com/${repo}`, GH_HOST: undefined, GH_CONFIG_DIR: undefined, GH_FORCE_TTY: undefined, CLICOLOR_FORCE: undefined }
      const askGh = async (argv: readonly string[] = GH_ARGV) => {
        const gh = programPath('gh', folder)
        return 'value' in gh ? runs([gh.value, ...argv.slice(1)], { timeoutMs: RUN_MS, cwd: folder, env, signal: closing.signal }) : undefined
      }
      // Some programs cannot even be started, and then it throws.
      let problem: unknown
      const ran = await askGh().catch(thrown => void (problem = thrown))
      if (closing.signal.aborted) return
      const listed = ran?.exitCode === 0 ? parsePrList(ran.stdout) : undefined
      const rows = listed && 'value' in listed ? answerFor(repo, listed.value) : undefined
      if (rows) {
        // `gh` lists the newest 100, so one that has ended can leave the list while a card still has it.
        const isWanted = (number: number) => [...looks.values()].some(({ wanted }) => wanted.get(repo)?.has(number))
        const left = [...(now.rows ?? [])].filter(([number, row]) => hasEnded(row.state) && isWanted(number))
        const merged = new Map([...left, ...rows])
        // GRIM-419: a card's pull request the list lacks is read by its number, unless it is known
        // ended, by an earlier read or by every card that carries it. A failed read keeps what was known.
        const said = [...looks.values()].flatMap(({ wanted }) => [...(wanted.get(repo) ?? [])])
        const cardsEnded = (n: number) => said.every(([number, state]) => number !== n || hasEnded(state))
        for (const n of missingPrs(said.map(([number]) => number), merged, n => cardsEnded(n))) {
          const one = await askGh(ghOneArgv(String(n))).catch(() => undefined)
          if (closing.signal.aborted) return
          const read = one?.exitCode === 0 ? parsePrList(one.stdout) : undefined
          const row = read && 'value' in read ? answerFor(repo, read.value)?.get(n) : undefined
          const was = now.rows?.get(n)
          if (row) merged.set(n, row)
          else if (was) merged.set(n, was)
        }
        known.set(repo, { ...now, rows: merged, isDown: false })
      } else {
        known.set(repo, { ...now, isDown: true })
        if (!now.isDown) files.error('pull-requests', ran?.exitCode ? Object.assign(new Error('gh'), { code: ran.exitCode }) : problem)
      }
    })()
    asking.set(repo, runAsk)
    try {
      await runAsk
    } finally {
      asking.delete(repo)
    }
  }

  return {
    look,
    peek,
    keep,
    drop,
    close() {
      clearTimeout(timer)
      closing.abort()
      wakeWaits()
    },
  }
}
