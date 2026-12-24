// How the Brigade service runs git on a member's worktree (GRIM-547): with the git folder named, as the main
// checkout records it, and with hooks and the file-system monitor off. Nothing in the worktree says where its git
// folder is; only the main checkout's own `.git/worktrees/*/gitdir` files do.

import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { samePath } from '../start.ts'

const PLATFORM = process.platform === 'win32' ? 'win32' : 'posix'

/** Why git cannot be run on a member's worktree, each with what to do instead. */
export const MEMBER_GIT = {
  home: 'the service has no folder for git settings of its own\nNEXT: Restart the Brigade service, and tell the owner when it is refused again.',
  hooks: "the service's empty hooks folder is not an empty folder of its own\nNEXT: Tell the owner, who can delete it so the service makes it again.",
  main: 'the main checkout has no .git folder of its own\nNEXT: Start from the main checkout, not a worktree.',
  none: 'the main checkout records no worktree at this folder\nNEXT: Tell the owner, who can run git worktree prune in the main checkout.',
  several: 'the main checkout records more than one worktree at this folder\nNEXT: Tell the owner, who can run git worktree prune in the main checkout.',
} as const

type Found = { value: string } | { why: string }

let home: string | undefined

/** Where the service keeps its own files. Its empty hooks folder goes there, where no member's sandbox reaches. */
export function setGitHome(folder: string): void {
  home = folder
}

export const isOwnFolder = (path: string) => {
  const found = lstatSync(path, { throwIfNoEntry: false })
  return found?.isDirectory() === true && samePath(realpathSync.native(path), path, PLATFORM)
}

/** The service's empty hooks folder, made when it is missing. */
export function emptyHooks(): Found {
  if (home === undefined) return { why: MEMBER_GIT.home }
  try {
    // The service's folder may lie behind a link, as macOS's temporary folder does; the hooks folder itself may not.
    const hooks = join(realpathSync.native(home), 'empty-hooks')
    mkdirSync(hooks, { recursive: true })
    return isOwnFolder(hooks) && readdirSync(hooks).length === 0 ? { value: hooks } : { why: MEMBER_GIT.hooks }
  } catch {
    return { why: MEMBER_GIT.hooks }
  }
}

/** The worktree that a record, a folder under `<main>/.git/worktrees`, names. Undefined when it names none. */
export function recordedWorktree(record: string): string | undefined {
  const named = readFileSync(join(record, 'gitdir'), { encoding: 'utf8', flag: 'r' }).trim()
  if (named === '' || basename(named) !== '.git') return undefined
  // Git writes forward slashes on Windows too, and a path relative to the record's own folder when set to.
  const spelled = PLATFORM === 'win32' ? named.replaceAll('/', '\\') : named
  return dirname(isAbsolute(spelled) ? spelled : resolve(record, spelled))
}

/**
 * The git folder that the main checkout `main` records for the worktree at `worktree`: the one folder under
 * `<main>/.git/worktrees` whose `gitdir` file names `<worktree>/.git`. It runs no git and reads nothing in the worktree.
 */
export function worktreeGitDir(main: string, worktree: string): Found {
  const admin = join(main, '.git', 'worktrees')
  try {
    if (!isOwnFolder(join(main, '.git'))) return { why: MEMBER_GIT.main }
    if (!isOwnFolder(admin)) return { why: MEMBER_GIT.none }
    const real = realpathSync.native(worktree)
    const matches = readdirSync(admin).filter(id => {
      const at = join(admin, id)
      if (!isOwnFolder(at)) return false
      const folder = recordedWorktree(at)
      if (folder === undefined) return false
      return samePath(folder, real, PLATFORM) || samePath(folder, worktree, PLATFORM)
    })
    if (matches.length === 0) return { why: MEMBER_GIT.none }
    if (matches.length > 1) return { why: MEMBER_GIT.several }
    return { value: join(admin, matches[0]!) }
  } catch {
    return { why: MEMBER_GIT.none }
  }
}

type Args = { value: string[] } | { why: string }

/** Settings for git that run no hook and no file-system monitor, whatever the repository's own settings say. */
export function hooksOff(): Args {
  const hooks = emptyHooks()
  return 'why' in hooks ? hooks : { value: ['-c', `core.hooksPath=${hooks.value}`, '-c', 'core.fsmonitor=false'] }
}

/** What goes between the git program and its command on a member's worktree: its git folder, its work tree, and no hook or monitor. */
export function memberGitArgs(main: string, worktree: string): Args {
  const gitDir = worktreeGitDir(main, worktree)
  if ('why' in gitDir) return gitDir
  const off = hooksOff()
  return 'why' in off ? off : { value: [`--git-dir=${gitDir.value}`, `--work-tree=${worktree}`, ...off.value] }
}

/** Where a member's worktree lies: `<main>/.claude/worktrees/<name>`. The main checkout, when `folder` is one; else undefined. */
export function mainOfWorktree(folder: string): string | undefined {
  const worktrees = dirname(folder)
  const claude = dirname(worktrees)
  return isNamed(basename(worktrees), 'worktrees') && isNamed(basename(claude), '.claude') && basename(folder) !== '' ? dirname(claude) : undefined
}

/** Whether a folder's name is this one: in any case on Windows, whose names ignore case. */
const isNamed = (name: string | undefined, wanted: string) => (PLATFORM === 'win32' ? name?.toLowerCase() === wanted : name === wanted)

/** Whether a path lies in a member's worktree, below its top: `<main>/.claude/worktrees/<name>/<more>`. */
export function isBelowWorktree(path: string): boolean {
  const parts = path.split(sep)
  for (let i = 0; i + 2 < parts.length - 1; i++) if (isNamed(parts[i], '.claude') && isNamed(parts[i + 1], 'worktrees')) return true
  return false
}

/** Whether a path lies in a folder of members' clones, one whose name ends in `.brigade`, or is one. */
export const isInClones = (path: string): boolean => path.split(sep).some(part => /\.brigade$/i.test(part))
