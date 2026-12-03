// What the Brigade service reads of folders (docs/spec/0017-brigade-service.md):
// whether one lies in another and whether one is a checkout (S3.2 and S3.5), and whether a member may start from
// one (S3.6): a main checkout, reached by no link, whose origin is the repository
// the start names.

import { lstatSync, realpathSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import { folderRefusal, originRefusal } from '../start-run.ts'
import { nodePorts, PLATFORM, programPath } from './ports.ts'

/** Whether `folder` is `outer` or lies inside it, by their real paths. A path that leads nowhere lies in nothing. */
export function isInside(folder: string, outer: string): boolean {
  try {
    const path = relative(realpathSync.native(outer), realpathSync.native(folder))
    return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path)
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

/** Why no member may start from this folder, in fixed words, or undefined when one may. */
export async function checkoutRefusal(folder: string, repository: string): Promise<string | undefined> {
  const ports = nodePorts(folder, new AbortController().signal)
  const folderWhy = await folderRefusal(ports, folder, PLATFORM)
  if (folderWhy) return folderWhy
  const git = programPath('git', folder)
  return 'why' in git ? git.why : originRefusal(ports, git.value, folder, repository)
}
