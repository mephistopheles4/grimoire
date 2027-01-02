// The worktree of a member whose program the service runs itself
// (brigade-service C14): made from the fetched default branch,
// locked while the member lives, with its packages installed from the lockfile.
// The fetch and the install (ADR 0043, brigade-service C76) go by the mod's own
// rules in ../start.ts.

import { lstatSync, readdirSync, readFileSync, realpathSync, renameSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { baseSentence, fetchArgv, fetchSentence, FETCH_INIT, installAfterStart, NAME_REASONS, samePath, worktreeBranch, worktreeFolder } from '../start.ts'
import type { Inputs } from '../start.ts'
import { checkoutRefusal, originRepository } from './checkout.ts'
import { hooksOff, isOwnFolder, memberGitArgs, recordedWorktree } from './member-git.ts'
import { nodePorts, PLATFORM, programPath } from './ports.ts'
import { run } from './processes.ts'
import { StartFailed } from './words.ts'
import type { KeptReason } from './words.ts'

const GIT_MS = 15000
/** Making the worktree writes every file of the repository, and removing it deletes them. */
const FILES_MS = 120000
/** How long a program that its agent started gets to leave the folder, and how long the move back may take. */
const HELD_MS = 3000
/** Git asks nothing, as in the fetch. */
const QUIET = FETCH_INIT.env

/** Runs git in a checkout. Undefined when it did not exit 0. */
async function git(folder: string, args: string[], timeoutMs = GIT_MS, signal?: AbortSignal): Promise<string | undefined> {
  const program = programPath('git', folder)
  if ('why' in program) return undefined
  const ran = await run([program.value, '-C', folder, ...args], { timeoutMs, env: QUIET, signal })
  return ran?.exitCode === 0 ? ran.stdout : undefined
}

/** Runs git on a member's worktree, with what `memberGitArgs` names before its command. Undefined when it did not exit 0. */
async function gitOn(folder: string, named: string[], args: string[]): Promise<string | undefined> {
  const program = programPath('git', folder)
  if ('why' in program) return undefined
  const ran = await run([program.value, ...named, ...args], { timeoutMs: GIT_MS, env: QUIET })
  return ran?.exitCode === 0 ? ran.stdout : undefined
}

/** Why this name cannot have a worktree of its own here, in fixed words, or undefined when it can. */
export async function nameRefusal(folder: string, name: string): Promise<string | undefined> {
  if (lstatSync(worktreeFolder(folder, name, PLATFORM), { throwIfNoEntry: false })) return NAME_REASONS.worktree
  const held = await git(folder, ['show-ref', '--verify', `refs/heads/${worktreeBranch(name)}`])
  return held === undefined ? undefined : NAME_REASONS.branch
}

/** The last git work queued on each repository, by `repositoryKey`. */
const queues = new Map<string, Promise<void>>()

/** One repository's key: its real path, in one case on Windows, whose paths ignore case. */
function repositoryKey(folder: string): string {
  let path = folder
  try {
    path = realpathSync.native(folder)
  } catch {
    // A folder that cannot be resolved keeps its own name; git refuses it on its own.
  }
  return PLATFORM === 'win32' ? path.toLowerCase() : path
}

/**
 * Runs `work` once every earlier work on the same repository has ended, whatever came of it (GRIM-524). Two starts in one
 * repository at once ran `fetch` and `worktree add` side by side, which share the repository's lock files, and under load
 * one of them lost and its start was refused.
 */
export function oneAtATime<T>(folder: string, work: () => Promise<T>): Promise<T> {
  const key = repositoryKey(folder)
  const turn = (queues.get(key) ?? Promise.resolve()).then(work)
  const ended = turn.then(
    () => {},
    () => {},
  )
  queues.set(key, ended)
  void ended.then(() => {
    if (queues.get(key) === ended) queues.delete(key)
  })
  return turn
}

/** Fetches origin and makes the member's worktree, locked under its id. Answers what the start's answer says of the fetch, and the commit it was made from. */
export function makeWorktree(input: Inputs, id: string, signal: AbortSignal): Promise<{ said: string; base: string }> {
  return oneAtATime(input.folder, async () => {
    const { folder, name } = input
    const worktree = worktreeFolder(folder, name, PLATFORM)
    const program = programPath('git', folder)
    const fetched = 'value' in program && (await run(fetchArgv(program.value, folder), { ...FETCH_INIT, signal }))?.exitCode === 0

    const base = (await git(folder, ['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/HEAD^{commit}'], GIT_MS, signal))?.trim()
    if (!base) throw new StartFailed('base')
    // A link on the way would put the worktree somewhere else.
    for (const above of [join(folder, '.claude'), join(folder, '.claude', 'worktrees')]) {
      const found = lstatSync(above, { throwIfNoEntry: false })
      if (found && !found.isDirectory()) throw new StartFailed('worktree')
    }
    const add = ['worktree', 'add', '--quiet', '--no-track', '--lock', '--reason', lockReason(id), '-b', worktreeBranch(name), worktree, base]
    const made = 'value' in program ? await run([program.value, '-C', folder, ...add], { timeoutMs: FILES_MS, env: QUIET, signal }) : undefined
    if (made?.exitCode !== 0 || !samePath(realpathSync.native(worktree), worktree, PLATFORM)) {
      // What git said goes to the service log, so that a refusal names its cause.
      throw Object.assign(new StartFailed('worktree'), made?.stderr ? { output: made.stderr } : {})
    }
    return { said: fetchSentence(fetched), base }
  })
}

/**
 * Removes the worktree and the branch of a start that failed before any prompt, once its agent has ended and its lock
 * is off (brigade-service C72 and C73, docs/adr/0078). `base` is the commit it was made from. It forces nothing and
 * runs each git command once. Undefined when both are gone, else why something stayed.
 */
export async function takeBack({ folder, name }: Inputs, base: string): Promise<KeptReason | undefined> {
  const worktree = worktreeFolder(folder, name, PLATFORM)
  const branch = `refs/heads/${worktreeBranch(name)}`
  const isFolder = lstatSync(worktree, { throwIfNoEntry: false })?.isDirectory() === true && samePath(realpathSync.native(worktree), worktree, PLATFORM)
  if (!isFolder) return 'changed'
  // Its git folder as the main checkout records it, never as the worktree's own .git file says (GRIM-547).
  const named = memberGitArgs(folder, worktree)
  const off = hooksOff()
  if ('why' in named || 'why' in off) return 'gitFolder'
  const isAsMade = (await gitOn(folder, named.value, ['symbolic-ref', 'HEAD']))?.trim() === branch && (await gitOn(folder, named.value, ['rev-parse', '--verify', 'HEAD']))?.trim() === base
  if (!isAsMade) return 'changed'
  if (await holdsLink(worktree)) return 'link'
  if (PLATFORM === 'win32') {
    const held = await heldFolder(worktree)
    if (held) return held
  }
  return oneAtATime(folder, async () => {
    // Git looks for untracked files as the owner's settings say, and they may say not to.
    // Git looks at the worktree's files to see they are clean, and runs no hook or monitor for it.
    const removed = await git(folder, [...off.value, '-c', 'status.showUntrackedFiles=all', 'worktree', 'remove', worktree], FILES_MS)
    if (removed === undefined || lstatSync(worktree, { throwIfNoEntry: false })) return 'git'
    // Git deletes it only while it is still at that commit.
    return (await git(folder, ['update-ref', '-d', branch, base])) === undefined ? 'branch' : undefined
  })
}

/** Whether a folder holds anything but files and folders, at any depth, or cannot be read. It stops at the first. */
async function holdsLink(folder: string): Promise<boolean> {
  try {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      if (entry.isDirectory() ? await holdsLink(join(folder, entry.name)) : !entry.isFile()) return true
    }
    return false
  } catch {
    return true
  }
}

/**
 * Whether a program still works in a folder after its time, on Windows, which refuses to move such a folder. A removal
 * there would stop partway. So it is moved to a name beside it and back, with nothing in between.
 */
async function heldFolder(folder: string): Promise<'held' | 'aside' | undefined> {
  const aside = `${folder}.moving`
  const moves = async (from: string, to: string) => {
    for (const deadline = Date.now() + HELD_MS; ; await sleep(100)) {
      try {
        renameSync(from, to)
        return true
      } catch {
        if (Date.now() >= deadline) return false
      }
    }
  }
  if (lstatSync(aside, { throwIfNoEntry: false }) || !(await moves(folder, aside))) return 'held'
  return (await moves(aside, folder)) ? undefined : 'aside'
}

const lockReason = (id: string) => `grimoire-brigade member ${id}`

/**
 * The worktrees locked under this member's id, from the lock files in the main checkout's git folder. `unread` names the
 * first record whose lock could not be read, or whose lock is this member's and that names no worktree. `git worktree list`
 * tells the same, but it fails as a whole when any lock goes away while it reads, as when two members end at once (GRIM-665).
 */
function locksOf(folder: string, id: string): { worktrees: string[]; unread?: string } {
  const worktrees: string[] = []
  let unread: string | undefined
  /** Undefined for what is not there, or has just gone. */
  const tried = <T>(name: string, read: () => T): T | undefined => {
    try {
      return read()
    } catch (problem) {
      const code = (problem as NodeJS.ErrnoException).code ?? 'unknown'
      if (code !== 'ENOENT') unread ??= `${name}: ${code}`
      return undefined
    }
  }
  // The checkout itself may be reached through a link. A record that is one is not git's.
  const records = tried('worktrees', () => realpathSync.native(join(folder, '.git', 'worktrees')))
  for (const name of (records && tried('worktrees', () => readdirSync(records))) || []) {
    const record = join(records!, name)
    const lock = tried(name, () => (isOwnFolder(record) ? readFileSync(join(record, 'locked'), 'utf8').trim() : undefined))
    if (lock !== lockReason(id)) continue
    const worktree = tried(name, () => recordedWorktree(record))
    if (worktree) worktrees.push(worktree)
    else unread ??= `${name}: no worktree named`
  }
  return { worktrees, unread }
}

/** Runs git with these arguments in one checkout. Undefined when it gave no exit code: not found, not started, or ended for running too long. */
export type Git = (args: string[]) => Promise<{ exitCode: number; stdout: string; stderr: string } | undefined>

/** Hears why an unlock left a worktree locked: fixed words, with git's error output as `output` (GRIM-533). */
export type UnlockLogged = (problem: Error) => void

/**
 * Unlocks the worktree this member's start locked, and no other. One that is gone or was never made needs nothing.
 * `logged` hears what left the lock on, for the service log (GRIM-533).
 */
export function unlockWorktree(folder: string, id: string, logged?: UnlockLogged): Promise<void> {
  const program = programPath('git', folder)
  const runGit: Git = args => ('why' in program ? Promise.resolve(undefined) : run([program.value, '-C', folder, ...args], { timeoutMs: GIT_MS, env: QUIET }))
  return unlockWith(runGit, folder, id, logged)
}

/** `unlockWorktree` with the git it runs handed in. */
export async function unlockWith(git: Git, folder: string, id: string, logged: UnlockLogged = () => {}): Promise<void> {
  const { worktrees, unread } = locksOf(folder, id)
  if (worktrees.length === 0 && unread) logged(new Error(`worktree lock unread (${unread})`))
  for (const worktree of worktrees) {
    const ran = await git(['worktree', 'unlock', worktree])
    if (ran?.exitCode === 0) continue
    // Another release of this member may have unlocked it first, which leaves nothing to tell.
    const left = locksOf(folder, id)
    if (!left.unread && !left.worktrees.includes(worktree)) continue
    logged(Object.assign(new Error(`worktree unlock failed${ran ? '' : ' (no exit code)'}`), ran?.stderr ? { output: ran.stderr } : {}))
  }
}

/**
 * Locks a member's worktree again under its id, for a resume (brigade-service C25).
 * True when it is locked by that id afterwards. Git refuses a worktree that any lock holds, its own too, which a
 * computer's shutdown can leave on (GRIM-504).
 */
export async function lockWorktree(folder: string, worktree: string, id: string): Promise<boolean> {
  const isDirectory = lstatSync(worktree, { throwIfNoEntry: false })?.isDirectory() === true
  if (!isDirectory || !samePath(realpathSync.native(worktree), worktree, PLATFORM)) return false
  if ((await git(folder, ['worktree', 'lock', '--reason', lockReason(id), worktree])) !== undefined) return true
  return locksOf(folder, id).worktrees.some(path => samePath(path, worktree, PLATFORM))
}

/** Installs the worktree's packages (brigade-service C76). Answers what the start's answer says of the base and the install. */
export async function install(input: Inputs, signal: AbortSignal): Promise<string> {
  const { base, sentence } = await installAfterStart(
    { ...nodePorts(input.folder, signal), run: (argv, { timeoutMs = GIT_MS }) => run(argv, { timeoutMs, env: QUIET, signal }) },
    input,
    PLATFORM,
  )
  return `${baseSentence(base)} ${sentence}`
}

/** What the service does with git for a member's start, resume and end, and for the repository of a lead's folder. A test gives its own, which starts no git. */
export type Worktrees = {
  originRepository: typeof originRepository
  checkoutRefusal: typeof checkoutRefusal
  nameRefusal: typeof nameRefusal
  makeWorktree: typeof makeWorktree
  install: typeof install
  takeBack: typeof takeBack
  lockWorktree: typeof lockWorktree
  unlockWorktree: typeof unlockWorktree
}

export const WORKTREES: Worktrees = { originRepository, checkoutRefusal, nameRefusal, makeWorktree, install, takeBack, lockWorktree, unlockWorktree }
