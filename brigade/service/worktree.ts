// The worktree of a member whose program the service runs itself
// (docs/spec/0017-brigade-service.md, S4.3): made from the fetched default branch,
// locked while the member lives, with its packages installed from the lockfile.
// The fetch and the install (ADR 0043, brigade-service C76) go by the mod's own
// rules in ../start.ts.

import { lstatSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { baseSentence, fetchArgv, fetchSentence, FETCH_INIT, installAfterStart, NAME_REASONS, samePath, worktreeBranch, worktreeFolder } from '../start.ts'
import type { Inputs } from '../start.ts'
import { nodePorts, PLATFORM, programPath } from './ports.ts'
import { run } from './processes.ts'
import { StartFailed } from './words.ts'

const GIT_MS = 15000
/** Making the worktree writes every file of the repository. */
const ADD_MS = 120000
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

/** Fetches origin and makes the member's worktree, locked under its id. Answers what the start's answer says of the fetch. */
export async function makeWorktree(input: Inputs, id: string, signal: AbortSignal): Promise<string> {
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
  const made = await git(folder, add, ADD_MS, signal)
  if (made === undefined || !samePath(realpathSync.native(worktree), worktree, PLATFORM)) throw new StartFailed('worktree')
  return fetchSentence(fetched)
}

const lockReason = (id: string) => `grimoire-brigade member ${id}`

/** Unlocks the worktree this member's start locked, and no other. One that is gone or was never made needs nothing. */
export async function unlockWorktree(folder: string, id: string): Promise<void> {
  // One block a worktree: `worktree <path>`, then its facts, `locked <reason>` among them.
  for (const block of (await git(folder, ['worktree', 'list', '--porcelain']))?.split(/\r?\n\r?\n/) ?? []) {
    const lines = block.split(/\r?\n/)
    if (lines.includes(`locked ${lockReason(id)}`)) await git(folder, ['worktree', 'unlock', lines[0].replace(/^worktree /, '')])
  }
}

/**
 * Locks a member's worktree again under its id, for a resume (docs/spec/0041-brigade-resume-acp-member.md, S5.2).
 * True when it is locked by that id afterwards: git refuses a worktree another lock holds.
 */
export async function lockWorktree(folder: string, worktree: string, id: string): Promise<boolean> {
  const isDirectory = lstatSync(worktree, { throwIfNoEntry: false })?.isDirectory() === true
  if (!isDirectory || !samePath(realpathSync.native(worktree), worktree, PLATFORM)) return false
  return (await git(folder, ['worktree', 'lock', '--reason', lockReason(id), worktree])) !== undefined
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
