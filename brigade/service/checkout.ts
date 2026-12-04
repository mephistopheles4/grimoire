// What the Brigade service reads of folders (docs/spec/0017-brigade-service.md):
// whether one lies in another and whether one is a checkout (S3.2 and S3.5), and whether a member may start from
// one (S3.6): a main checkout, reached by no link, whose origin is the repository
// the start names.

import { lstatSync, realpathSync, statSync } from 'node:fs'
import { delimiter, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { REPO } from '../roster.ts'
import { folderSpelling, ORIGIN_TIMEOUT_MS, originArgv, originMatch, samePath } from '../start.ts'
import { folderRefusal, originRefusal } from '../start-run.ts'
import { nodePorts, PLATFORM, programPath } from './ports.ts'
import { run } from './processes.ts'

/** Whether a path is `outer` or lies inside it, as they are spelled. Nothing on disk is looked at. */
export function isNamedInside(path: string, outer: string): boolean {
  const way = relative(outer, path)
  return way !== '..' && !way.startsWith(`..${sep}`) && !isAbsolute(way)
}

/** Whether `folder` is `outer` or lies inside it, by their real paths. A path that leads nowhere lies in nothing. */
export function isInside(folder: string, outer: string): boolean {
  try {
    return isNamedInside(realpathSync.native(folder), realpathSync.native(outer))
  } catch {
    return false
  }
}

/** Whether the folder itself has a `.git`, a folder or a file. */
export const hasGit = (folder: string) => lstatSync(join(folder, '.git'), { throwIfNoEntry: false }) !== undefined

/** The git worktree that holds a folder: the nearest one, at its real path or above, with a `.git` in it. */
export function holdingWorktree(folder: string): string | undefined {
  try {
    for (let at = realpathSync.native(folder); ; at = dirname(at)) {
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
    const real = realpathSync.native(path)
    if (!statSync(real).isFile() || !isInside(real, worktree)) return undefined
    for (let at = dirname(real); relative(worktree, at) !== ''; at = dirname(at)) if (hasGit(at)) return undefined
    return real
  } catch {
    return undefined
  }
}

/**
 * The GitHub repository a folder's origin names, or undefined. The folder must have a
 * `.git` of its own and be reached by no link, so that git never takes one above it.
 */
export async function originRepository(folder: string): Promise<string | undefined> {
  try {
    if (!('value' in folderSpelling(folder, PLATFORM)) || !hasGit(folder) || !samePath(realpathSync.native(folder), folder, PLATFORM)) return undefined
  } catch {
    return undefined
  }
  const git = programPath('git', folder)
  // Git would read a parent with a delimiter in its name as two folders, below.
  if ('why' in git || dirname(folder).includes(delimiter)) return undefined
  // Such a variable can make git read another repository than the folder's.
  const none = Object.fromEntries(Object.keys(process.env).filter(name => /^GIT_/i.test(name)).map(name => [name, undefined]))
  // Git passes by a `.git` that holds no repository, and would go on to the folders above.
  const env = { ...none, GIT_CEILING_DIRECTORIES: dirname(folder) }
  const ran = await run(originArgv(git.value, folder), { timeoutMs: ORIGIN_TIMEOUT_MS, env })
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
