// What the Brigade service reads of folders (docs/spec/brigade-service/03-modules.md):
// whether one lies in another and whether one is a checkout, and whether a member may start from
// one: a main checkout, reached by no link, whose origin is the repository
// the start names.

import { lstatSync, realpathSync, statSync } from 'node:fs'
import { delimiter, dirname, isAbsolute, join, relative } from 'node:path'
import { REPO } from '../roster.ts'
import { folderSpelling, ORIGIN_TIMEOUT_MS, originArgv, originMatch, samePath } from '../start.ts'
import { folderRefusal, originRefusal } from '../start-run.ts'
import { byLetter, isNamedInside } from './local-files.ts'
import { hooksOff, isBelowWorktree, isInClones, mainOfWorktree, memberGitArgs } from './member-git.ts'
import { nodePorts, PLATFORM, programPath } from './ports.ts'
import { run } from './processes.ts'

/** A path's real path. What lies on a network drive keeps that drive's letter, as the language servers take local paths alone. */
export const realPath = (path: string) => byLetter(path, realpathSync.native(path), realpathSync.native)

/** Whether `folder` is `outer` or lies inside it, by their real paths. A path that leads nowhere lies in nothing. */
export function isInside(folder: string, outer: string): boolean {
  try {
    return isNamedInside(realPath(folder), realPath(outer))
  } catch {
    return false
  }
}

/** Whether the folder itself has a `.git`, a folder or a file. */
export const hasGit = (folder: string) => lstatSync(join(folder, '.git'), { throwIfNoEntry: false }) !== undefined

/** The git worktree that holds a folder: the nearest one, at its real path or above, with a `.git` in it. */
export function holdingWorktree(folder: string): string | undefined {
  try {
    for (let at = realPath(folder); ; at = dirname(at)) {
      if (hasGit(at)) return at
      if (at === dirname(at)) return undefined
    }
  } catch {
    return undefined
  }
}

/** The real path of a worktree's own file, or undefined: for one outside it, or in another worktree inside it. */
export function ownFile(path: string, worktree: string): string | undefined {
  try {
    const real = realPath(path)
    if (!statSync(real).isFile() || !isInside(real, worktree)) return undefined
    for (let at = dirname(real); relative(worktree, at) !== ''; at = dirname(at)) if (hasGit(at) || at === dirname(at)) return undefined
    return real
  } catch {
    return undefined
  }
}

/**
 * The GitHub repository a folder's origin names, or undefined. The folder must have a
 * `.git` of its own and be reached by no link, so that git never takes one above it.
 * A member's folder is read with its git folder named as its main checkout records it, and with no hook or monitor
 * (GRIM-547). A folder of members' clones, and a repository inside a member's worktree, has none.
 */
export async function originRepository(folder: string): Promise<string | undefined> {
  try {
    if (!('value' in folderSpelling(folder, PLATFORM)) || !hasGit(folder) || !samePath(realpathSync.native(folder), folder, PLATFORM)) return undefined
  } catch {
    return undefined
  }
  if (isInClones(folder) || isBelowWorktree(folder)) return undefined
  const main = lstatSync(join(folder, '.git'), { throwIfNoEntry: false })?.isFile() ? mainOfWorktree(folder) : undefined
  const given = main === undefined ? hooksOff() : memberGitArgs(main, folder)
  if ('why' in given) return undefined
  const git = programPath('git', folder)
  // Git would read a parent with a delimiter in its name as two folders, below.
  if ('why' in git || dirname(folder).includes(delimiter)) return undefined
  // Such a variable can make git read another repository than the folder's.
  const none = Object.fromEntries(Object.keys(process.env).filter(name => /^GIT_/i.test(name)).map(name => [name, undefined]))
  // Git passes by a `.git` that holds no repository, and would go on to the folders above.
  const env = { ...none, GIT_CEILING_DIRECTORIES: dirname(folder) }
  const [program, ...args] = originArgv(git.value, folder)
  const ran = await run([program!, ...given.value, ...args], { timeoutMs: ORIGIN_TIMEOUT_MS, env })
  const named = /github\.com[/:]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?\s*$/i.exec(ran?.stdout ?? '')?.[1]
  return named !== undefined && REPO.test(named) && 'value' in originMatch(ran, named) ? named : undefined
}

/** Why no member may start from this folder, in fixed words, or undefined when one may. */
export async function checkoutRefusal(folder: string, repository: string): Promise<string | undefined> {
  const ports = nodePorts(folder, new AbortController().signal)
  const folderWhy = await folderRefusal(ports, folder, PLATFORM)
  if (folderWhy) return folderWhy
  const git = programPath('git', folder)
  return 'why' in git ? git.why : originRefusal(ports, git.value, folder, repository)
}
