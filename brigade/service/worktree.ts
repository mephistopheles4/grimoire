// The worktree of a member whose program the service runs itself
// (brigade-service C14): made from the fetched default branch,
// locked while the member lives, with its packages installed from the lockfile.
// The fetch and the install (ADR 0043, brigade-service C76) go by the mod's own
// rules in ../start.ts.

import { lstatSync, realpathSync, renameSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { baseSentence, fetchArgv, fetchSentence, FETCH_INIT, installAfterStart, NAME_REASONS, samePath, worktreeBranch, worktreeFolder } from '../start.ts'
import type { Inputs } from '../start.ts'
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

/** Why this name cannot have a worktree of its own here, in fixed words, or undefined when it can. */
export async function nameRefusal(folder: string, name: string): Promise<string | undefined> {
  if (lstatSync(worktreeFolder(folder, name, PLATFORM), { throwIfNoEntry: false })) return NAME_REASONS.worktree
  const held = await git(folder, ['show-ref', '--verify', `refs/heads/${worktreeBranch(name)}`])
  return held === undefined ? undefined : NAME_REASONS.branch
}

/** Fetches origin and makes the member's worktree, locked under its id. Answers what the start's answer says of the fetch, and the commit it was made from. */
export async function makeWorktree(input: Inputs, id: string, signal: AbortSignal): Promise<{ said: string; base: string }> {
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
  const made = await git(folder, add, FILES_MS, signal)
  if (made === undefined || !samePath(realpathSync.native(worktree), worktree, PLATFORM)) throw new StartFailed('worktree')
  return { said: fetchSentence(fetched), base }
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
  const isAsMade = isFolder && (await git(worktree, ['symbolic-ref', 'HEAD']))?.trim() === branch && (await git(worktree, ['rev-parse', '--verify', 'HEAD']))?.trim() === base
  if (!isAsMade) return 'changed'
  if (await holdsLink(worktree)) return 'link'
  if (PLATFORM === 'win32') {
    const held = await heldFolder(worktree)
    if (held) return held
  }
  // Git looks for untracked files as the owner's settings say, and they may say not to.
  const removed = await git(folder, ['-c', 'status.showUntrackedFiles=all', 'worktree', 'remove', worktree], FILES_MS)
  if (removed === undefined || lstatSync(worktree, { throwIfNoEntry: false })) return 'git'
  // Git deletes it only while it is still at that commit.
  return (await git(folder, ['update-ref', '-d', branch, base])) === undefined ? 'branch' : undefined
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

/** The worktrees locked under this member's id, by their paths as git writes them. */
async function lockedBy(folder: string, id: string): Promise<string[]> {
  // One block a worktree: `worktree <path>`, then its facts, `locked <reason>` among them.
  const blocks = (await git(folder, ['worktree', 'list', '--porcelain']))?.split(/\r?\n\r?\n/) ?? []
  return blocks
    .map(block => block.split(/\r?\n/))
    .filter(lines => lines.includes(`locked ${lockReason(id)}`))
    .map(lines => lines[0].replace(/^worktree /, ''))
}

/** Unlocks the worktree this member's start locked, and no other. One that is gone or was never made needs nothing. */
export async function unlockWorktree(folder: string, id: string): Promise<void> {
  for (const worktree of await lockedBy(folder, id)) await git(folder, ['worktree', 'unlock', worktree])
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
  return (await lockedBy(folder, id)).some(path => samePath(resolve(path), worktree, PLATFORM))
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
