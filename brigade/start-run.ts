import {
  FETCH_INIT, fetchArgv, folderSpelling, mainCheckout, nameFresh, NOT_MAIN, NOT_READ, noteNames, ORIGIN_TIMEOUT_MS, originArgv, originMatch,
  outcomeOf, samePath, START_TIMEOUT_MS, startAnswer, startArgv, worktreeBranch, worktreeFolder,
// @ts-ignore TS5097: Node needs the extension.
} from './start.ts'
import type { Inputs, InstallPorts, Outcome, Platform } from './start.ts'
import type { DecisionLog, MarksFile } from './decisions.ts'
import type { GhPr } from './roster.ts'
import type { Pair, Roster } from './types'
import {
  SESSION_ID,
// @ts-ignore TS5097: Node needs the extension.
} from './roster.ts'

// The background start of a Claude Code member: its checks and its run, in order
// (issue 543, issue 579, spec 0010), by the rules of start.ts. The Brigade service
// runs it (docs/spec/0017-brigade-service.md, S5.2). Every answer from the machine
// comes through the ports, and there is no engine or Node import, so the mod's
// in-engine tests run it too, over their own files and programs.

export type StartPorts = Pick<InstallPorts, 'aborted' | 'stat' | 'run' | 'read' | 'program' | 'sleep'>

/** What the caller knows of names already in use. */
export type Known = {
  titles: readonly string[]
  sessionNames: readonly string[]
  /** Names already tried, lower case. */
  tried: readonly string[]
  /** Whether every session file was read. */
  isComplete: boolean
}

/** What only the mod's engine holds, sent with a start (S5.2): its own session id and the names in use. It has checked that `lead` is the caller's own name. */
export type EngineFacts = Known & { session: string }

/** What the mod's `engine` input holds: it starts, waits for an install, or stops. `config` is its session's Claude Code config folder. */
export type EngineInput = (EngineFacts & { config: string }) | { finish: string } | { job: string; config: string }

/** The facts in a start's `engine` input, or undefined when it holds anything else. */
export function engineFacts(value: unknown): EngineFacts | undefined {
  const { session, titles, sessionNames, tried, isComplete } = (value ?? {}) as { [key: string]: unknown }
  const isList = (v: unknown) => Array.isArray(v) && v.every(one => typeof one === 'string')
  const isWhole = typeof session === 'string' && SESSION_ID.test(session) && [titles, sessionNames, tried].every(isList) && typeof isComplete === 'boolean'
  return isWhole ? ({ session, titles, sessionNames, tried, isComplete } as EngineFacts) : undefined
}

/** What the service answers the mod's start, as JSON. */
export type EngineAnswer =
  /** The rule that refused it, and what to do instead. Nothing ran. */
  | { refused: string; next?: string }
  /** `claude` ran, or may have. With a member the install goes on, and a call with `finish` answers its end. */
  | { result: string; member?: string }

// --- the Brigade panel in a browser (docs/spec/0021-brigade-panel-browser.md, S5) ---
//
// The mod's `status` calls for it have `engine: { config, browser }`. The seat is the place
// that the service gives one session on one connection, and `seat` is its key.

/** What the mod asks: to open a page, to give its seat another session id, to keep what its pane shows, to hear of a press, or to end the seat. */
export type BrowserInput =
  | { open: { session: string }; seat?: string }
  | { seat: string; move: { session: string } }
  | { seat: string; state: LeadState }
  | { seat: string; listen: { results: PressResult[] } }
  | { seat: string; leave: true }

/**
 * What the mod asks for the Incantation page in a browser, in `engine: { config, voice }`
 * (docs/spec/0028-voice-page-in-a-browser.md, S5): to open one, where `isInPane` asks for its link
 * in place of a browser, or whether one is there. `started` also makes this chat the one that
 * **Start listening** asks, as voice has started in it. `isThere` changes nothing.
 */
export type VoiceInput = {
  open?: { session: string; isInPane?: boolean }
  started?: { session: string }
  isThere?: { session: string }
  /** One heard line of the chat that holds voice, or the end of its voice (docs/spec/0035-voice-page-shows-who-said-what.md, S3.2). */
  heard?: { session: string; text?: string; ended?: true }
}

/** What a lead's pane shows. A list that the mod cannot read is left out. */
export type LeadState = {
  name: string
  roster?: Roster
  ticks: { ticking: Pair[]; done: string[] }
  level: { level: 1 | 2 | 3; setAt: number; goal?: string }
  /** The entries the pane draws, and null when there is no log. */
  log?: DecisionLog | null
  marks: MarksFile
  /** Where the pane moved a working card, by its title. */
  moves: Pair[]
  /** What `gh` answered for the roster's cards: `named` for those that name a repository, `pinned` the one of the others. */
  pulls: { base: GhPr[]; named: GhPr[]; pinned?: string; isDown: boolean }
}

/** The whole state in JSON, in UTF-8 bytes. */
export const MAX_STATE_BYTES = 1024 * 1024

/** What a press in the browser asks of the mod. An entry is named by its id and its time. */
export type PressAct =
  | { act: 'level'; level: 1 | 2 | 3; goal?: string }
  | { act: 'mark'; state: 'read' | 'flagged' | 'unflagged'; entries: { id: string; at: number }[] }
  | { act: 'mark_all'; digest: string }
  | { act: 'tick'; todo: string; isTicked: boolean }

export type Press = PressAct & { id: string }

/** What came of a press. Nothing changed but when it is `done`. */
export type PressResult = { id: string; result: 'done' | 'changed' | 'no room' | 'unwritten' | 'refused' }

/** What the service answers the mod, as JSON. `said` is for the owner, and `isOver` ends the seat. `link` and `isThere` are the Incantation page's. */
export type BrowserAnswer = { said?: string; seat?: string; isOver?: true; presses?: unknown[]; link?: string; isThere?: boolean }

/** What one answer of the service tells the mod: an empty one is an older service's, and undefined a failure. */
export function browserAnswer(answer: { isError?: boolean; content?: unknown }): BrowserAnswer | { refused: string } | undefined {
  const given = engineAnswer(answer)
  if (given && 'refused' in given) return given
  const text = (answer.content as { text?: unknown }[] | undefined)?.[0]?.text
  if (answer.isError || typeof text !== 'string') return undefined
  try {
    const { said, seat, isOver, presses, link, isThere } = JSON.parse(text)
    return {
      ...(typeof said === 'string' ? { said } : {}),
      ...(typeof seat === 'string' ? { seat } : {}),
      ...(isOver === true ? { isOver } : {}),
      ...(Array.isArray(presses) ? { presses } : {}),
      ...(typeof link === 'string' ? { link } : {}),
      ...(typeof isThere === 'boolean' ? { isThere } : {}),
    }
  } catch {
    // It answers with the members, as to any other `status`.
    return {}
  }
}

/** What the shim answers when it reached no service: no call has run. */
export const NO_SERVICE = 'The Brigade service did not start.'

export const MAY_HAVE_RUN = 'the service failed on this call, which may have run in part'

/** What one tool answer of the service tells the mod, or undefined when nobody can tell whether the call ran. */
export function engineAnswer(answer: { isError?: boolean; content?: unknown }): EngineAnswer | undefined {
  const text = (answer.content as { text?: unknown }[] | undefined)?.[0]?.text
  if (typeof text !== 'string') return undefined
  if (answer.isError) {
    // A refusal of the service's that is not this tool's own, such as an older service's. Its failure on a call is the one that may have run.
    // A newer service gives its next step on a line of its own; an older one gives none.
    const [, why, next] = /^Refused: (.+?)(?:\nNEXT: (.+))?$/.exec(text) ?? []
    const refused = text === NO_SERVICE ? text : why
    if (refused === undefined || refused === `${MAY_HAVE_RUN}.`) return undefined
    return { refused: refused.replace(/\.$/, ''), ...(next === undefined ? {} : { next }) }
  }
  try {
    const { refused, next, result, member } = JSON.parse(text)
    if (typeof refused === 'string') return { refused, ...(typeof next === 'string' ? { next } : {}) }
    if (typeof result === 'string') return { result, ...(typeof member === 'string' ? { member } : {}) }
  } catch {
    // Not the service's answer.
  }
  return undefined
}


const parentOf = (path: string): string | undefined => {
  const at = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'))
  return at <= 0 ? undefined : path.slice(0, at)
}

/**
 * Why the folder is not a main checkout, in fixed words, or undefined when it is
 * one. The spelling comes first, so no file-system call sees a folder spelled as a
 * network path or badly; a link or mapped drive on the way can still reach a share.
 */
export async function folderRefusal({ stat }: Pick<StartPorts, 'stat'>, folder: string, platform: Platform): Promise<string | undefined> {
  const spelled = folderSpelling(folder, platform)
  if ('why' in spelled) return spelled.why
  const dir = await stat(folder)
  if ('failed' in dir) return NOT_READ
  if ('missing' in dir || dir.found.kind !== 'dir') return NOT_MAIN
  if (dir.found.realPath === undefined || !samePath(dir.found.realPath, folder, platform)) return NOT_MAIN
  const sep = platform === 'win32' ? '\\' : '/'
  const git = await stat(`${folder}${sep}.git`)
  if ('failed' in git) return NOT_READ
  const gitKind = 'missing' in git ? 'none' : !git.found.isLink && git.found.kind === 'dir' ? 'dir' : 'file'
  let ancestorHasGit = false
  for (let up = parentOf(folder), n = 0; up !== undefined && n < 100; up = parentOf(up), n++) {
    const above = await stat(`${up}${sep}.git`)
    if ('failed' in above) return NOT_READ
    if ('found' in above) ancestorHasGit = true
  }
  // The walk stops short of the root on a POSIX path: its `.git` counts too.
  if (platform !== 'win32') {
    const top = await stat('/.git')
    if ('failed' in top) return NOT_READ
    if ('found' in top) ancestorHasGit = true
  }
  const main = mainCheckout(folder, { gitKind, ancestorHasGit }, platform)
  return 'why' in main ? main.why : undefined
}

/** Why the checkout's origin is not the repository, in fixed words, or undefined when it is. Git keeps -C and takes no working folder. */
export async function originRefusal({ run }: Pick<StartPorts, 'run'>, git: string, folder: string, repository: string): Promise<string | undefined> {
  const ran = await run(originArgv(git, folder), { timeoutMs: ORIGIN_TIMEOUT_MS }).catch(() => undefined)
  const matched = originMatch(ran, repository)
  return 'why' in matched ? matched.why : undefined
}

// Whether a name is held by a worktree folder or a branch of the checkout: the
// folder by a stat, the branch by its loose ref and its line in packed-refs, with
// no process. Anything unreadable counts as held.
async function nameHeld({ stat, read }: StartPorts, folder: string, name: string, platform: Platform): Promise<{ worktreeExists: boolean; branchExists: boolean }> {
  const sep = platform === 'win32' ? '\\' : '/'
  const git = `${folder}${sep}.git${sep}`
  const worktreeExists = !('missing' in (await stat(worktreeFolder(folder, name, platform))))
  const loose = await stat(`${git}refs${sep}heads${sep}${worktreeBranch(name)}`)
  // A reftable keeps its branches outside the two places read here, so it holds every name.
  const reftable = await stat(`${git}reftable`)
  if (!('missing' in loose) || !('missing' in reftable)) return { worktreeExists, branchExists: true }
  const packed = await stat(`${git}packed-refs`)
  if ('missing' in packed) return { worktreeExists, branchExists: false }
  if ('failed' in packed || packed.found.size > 5_000_000) return { worktreeExists, branchExists: true }
  const text = await read(`${git}packed-refs`).catch(() => '')
  // Each line is "<sha> <ref>": compared as text, with no pattern built from the name.
  const ref = `refs/heads/${worktreeBranch(name)}`.toLowerCase()
  const holdsIt = text.split(/\r?\n/).some(l => /^[0-9a-f]+ /i.test(l) && l.slice(l.indexOf(' ') + 1).toLowerCase() === ref)
  return { worktreeExists, branchExists: text === '' || holdsIt }
}

/**
 * The checks before a start: the folder, the name, the note's names, the programs
 * and the origin. The first that fails answers, in fixed words.
 */
export async function startRefusal(ports: StartPorts, i: Inputs, known: Known, platform: Platform): Promise<string | undefined> {
  const folderWhy = await folderRefusal(ports, i.folder, platform)
  if (folderWhy !== undefined) return folderWhy
  const fresh = nameFresh(i.name, {
    titles: known.titles,
    sessionNames: known.sessionNames,
    attempted: new Set(known.tried),
    ...(await nameHeld(ports, i.folder, i.name, platform)),
    sessionsComplete: known.isComplete,
  })
  if ('why' in fresh) return fresh.why
  // A note names no live session and no card (issue 578, rule 5).
  if (i.note !== undefined) {
    const named = noteNames(i.note, [...known.titles, ...known.sessionNames], [i.name, i.lead])
    if ('why' in named) return named.why
  }
  const git = await ports.program('git')
  if ('why' in git) return git.why
  const claude = await ports.program('claude')
  if ('why' in claude) return claude.why
  return originRefusal(ports, git.value, i.folder, i.repository)
}

export const ABANDONED = 'abandoned: the call ran out of time or was interrupted before its run'

export type Started =
  /** Nothing ran. */
  | { refused: string }
  /** What `claude` answered, for `startAnswer`, whether origin was fetched, and the clock just before `claude` ran. */
  | { ran: unknown; fetched: boolean; since: number }

/**
 * The fetch of spec 0010, which never refuses and whose output nothing reads, then
 * the start itself: the fixed command, in the folder. Its settings allow the member code tools only when the caller
 * says so (spec 0039, S4).
 */
export async function startRun(ports: StartPorts, i: Inputs, allowsCodeTools = false): Promise<Started> {
  const git = await ports.program('git')
  if ('why' in git) return { refused: git.why }
  const claude = await ports.program('claude')
  if ('why' in claude) return { refused: claude.why }
  const fetch = (await ports.run(fetchArgv(git.value, i.folder), FETCH_INIT).catch(() => undefined)) as { exitCode?: unknown } | undefined
  if (ports.aborted()) return { refused: ABANDONED }
  const since = Date.now()
  const ran = await ports.run(startArgv(i, claude.value, allowsCodeTools), { cwd: i.folder, timeoutMs: START_TIMEOUT_MS }).catch(() => undefined)
  return { ran, fetched: fetch?.exitCode === 0, since }
}

/**
 * Spec 0031 S2.1: whether a start made its session. A run that printed its job id answers at once; any other
 * looks at the listing, which `list` reads (`claude agents --json --all`), and at the worktree folder and the
 * branch `-w` makes. Nothing it reads is kept or shown.
 */
export async function startOutcome(ports: StartPorts, i: Inputs, { ran, since }: { ran: unknown; since: number }, platform: Platform, list: () => Promise<unknown>): Promise<Outcome> {
  const job = startedJob(ran, i, platform)
  if (job !== undefined) return { job }
  const look = async (): Promise<Outcome> => {
    const listing = await list().catch(() => undefined)
    // Anything unreadable counts as held, which leaves the answer "may have started".
    const held = await nameHeld(ports, i.folder, i.name, platform).catch(() => ({ worktreeExists: true, branchExists: true }))
    return outcomeOf({ ran, listing, ...held, since }, i, platform)
  }
  const first = await look()
  if (!('none' in first)) return first
  // Before "nothing started", one more look a moment later, for a session Claude Code is still writing down.
  await ports.sleep(SETTLE_AGAIN_MS).catch(() => undefined)
  return look()
}

/** How long the second look before "nothing started" waits. */
const SETTLE_AGAIN_MS = 1000

/** The job id of a start that worked. */
export const startedJob = (ran: unknown, i: Inputs, platform: Platform): string | undefined =>
  /^Started \S+: job ([0-9a-f]{8})\./.exec(startAnswer(ran, i, platform))?.[1]
