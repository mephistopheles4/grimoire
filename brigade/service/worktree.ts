// The worktree of a member whose program the service runs itself
// (docs/spec/0017-brigade-service.md, S4.3): made from the fetched default branch,
// locked while the member lives, with its packages installed from the lockfile.
// The fetch is spec 0010's and the install spec 0008's, both by the mod's own
// rules in ../start.ts.

import { spawn } from 'node:child_process'
import { lstatSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import type { StatAnswer } from '../roster.ts'
import { baseSentence, fetchArgv, fetchSentence, FETCH_INIT, installAfterStart, NAME_REASONS, resolveProgram, samePath, worktreeBranch, worktreeFolder } from '../start.ts'
import type { Inputs } from '../start.ts'
import { isFile, PLATFORM } from './checkout.ts'
import { endGroup, killTree, run } from './processes.ts'
import { StartFailed } from './words.ts'

const GIT_MS = 15000
/** Making the worktree writes every file of the repository. */
const ADD_MS = 120000
/** Git asks nothing, as in the fetch. */
const QUIET = FETCH_INIT.env

const programPath = (name: string, folder: string) => resolveProgram(name, process.env.PATH, PLATFORM, folder, isFile)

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

/** Installs the worktree's packages by spec 0008. Answers what the start's answer says of the base and the install. */
export async function install(input: Inputs, signal: AbortSignal): Promise<string> {
  const { base, sentence } = await installAfterStart(
    {
      aborted: () => signal.aborted,
      stat: async path => stat(path),
      run: (argv, { timeoutMs = GIT_MS }) => run(argv, { timeoutMs, env: QUIET, signal }),
      spawn: (argv, { cwd }, capMs) => exitCode(argv, cwd, capMs, signal),
      sleep: ms => sleep(ms, undefined, { signal }),
      now: () => Date.now(),
      read: async path => readFileSync(path, 'utf8'),
      program: async name => programPath(name, input.folder),
    },
    input,
    PLATFORM,
  )
  return `${baseSentence(base)} ${sentence}`
}

function stat(path: string): StatAnswer {
  try {
    const own = lstatSync(path, { throwIfNoEntry: false })
    if (!own) return { missing: true }
    const leadsTo = statSync(path)
    const kind = leadsTo.isFile() ? 'file' : leadsTo.isDirectory() ? 'dir' : 'other'
    return { found: { kind, size: leadsTo.size, isLink: own.isSymbolicLink(), realPath: realpathSync.native(path) } }
  } catch {
    return { failed: 'not read' }
  }
}

// Runs a program with no output until it ends, the time is up or the start is given up.
function exitCode([program, ...args]: string[], cwd: string | undefined, capMs: number, signal: AbortSignal): Promise<number | undefined> {
  return new Promise(resolve => {
    const child = spawn(program, args, { cwd, stdio: 'ignore', windowsHide: true, detached: process.platform !== 'win32' })
    const kill = () => void (child.pid && killTree(child.pid))
    const timer = setTimeout(kill, capMs)
    signal.addEventListener('abort', kill, { once: true })
    const settle = (code: number | null) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', kill)
      resolve(code ?? undefined)
    }
    child.on('error', () => settle(null))
    child.on('exit', code => {
      endGroup(child.pid as number)
      settle(code)
    })
  })
}
