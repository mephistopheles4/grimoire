// The machine as the start's rules ask for it (../start.ts and ../start-run.ts): a
// path looked at, a file read, a program found and run. The rules hold no Node.

import { spawn } from 'node:child_process'
import { lstatSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import type { StatAnswer } from '../roster.ts'
import { folderSpelling, resolveProgram, SHIM_ONLY, shimEntry } from '../start.ts'
import type { InstallPorts, Platform } from '../start.ts'
import { memberGitArgs } from './member-git.ts'
import { endGroup, killTree, run } from './processes.ts'

export const PLATFORM: Platform = process.platform === 'win32' ? 'win32' : 'posix'

export const isFile = (path: string) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false

/** A program from the service's PATH, by its absolute path, and never one inside `folder`. */
export const programPath = (name: string, folder: string) => resolveProgram(name, process.env.PATH, PLATFORM, folder, isFile)

/** What an npm `.cmd` shim on Windows runs, below the first PATH entry holding it (shimEntry). */
export const shimPath = (name: string, folder: string) => shimEntry(name, process.env.PATH, PLATFORM, folder, isFile, process.arch)

/** A program as programPath finds it, or, when Windows has it only as npm's `.cmd` shim, the native program the shim runs: how
 *  Claude Code and Codex installed with npm are found. */
export function agentPath(name: string, folder: string): ReturnType<typeof programPath> {
  const found = programPath(name, folder)
  return 'why' in found && found.why === SHIM_ONLY ? shimPath(name, folder) : found
}

/** The Claude Code config folder `claude` uses here. */
export const ownConfig = () => process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')

/** The folder Codex keeps its settings in. */
export const codexHome = (home = homedir()) => process.env.CODEX_HOME || join(home, '.codex')


/** Whether a Claude Code config folder is the one `claude` uses here: it holds the account, the settings and the folders the owner trusts. */
export function isOwnConfig(folder: unknown): boolean {
  const own = ownConfig()
  if (folder === own) return true
  // A caller may write any path, and no file-system call sees one spelled as a network path.
  if (typeof folder !== 'string' || 'why' in folderSpelling(folder, PLATFORM)) return false
  try {
    return realpathSync.native(folder) === realpathSync.native(own)
  } catch {
    return false
  }
}

/** The ports of one start in `folder`. Its programs end when the signal comes. */
export const nodePorts = (folder: string, signal: AbortSignal): InstallPorts => ({
  aborted: () => signal.aborted,
  stat: async path => stat(path),
  run: (argv, init) => run(argv, { timeoutMs: 15000, ...init, signal }),
  spawn: (argv, { cwd }, capMs) => exitCode(argv, cwd, capMs, signal),
  sleep: ms => sleep(ms, undefined, { signal }),
  now: () => Date.now(),
  read: async path => readFileSync(path, 'utf8'),
  program: async name => programPath(name, folder),
  entry: async name => shimPath(name, folder),
  memberGit: async worktree => memberGitArgs(folder, worktree),
})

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
  if (signal.aborted) return Promise.resolve(undefined)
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
