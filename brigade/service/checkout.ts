// What the Brigade service reads of folders (docs/spec/0017-brigade-service.md):
// whether one lies in another (S3.2 and S3.5), and whether a member may start from
// one (S3.6): a main checkout, reached by no link, whose origin is the repository
// the start names.

import { realpathSync } from 'node:fs'
import { isAbsolute, relative, sep } from 'node:path'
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

/** Why no member may start from this folder, in fixed words, or undefined when one may. */
export async function checkoutRefusal(folder: string, repository: string): Promise<string | undefined> {
  const ports = nodePorts(folder, new AbortController().signal)
  const folderWhy = await folderRefusal(ports, folder, PLATFORM)
  if (folderWhy) return folderWhy
  const git = programPath('git', folder)
  return 'why' in git ? git.why : originRefusal(ports, git.value, folder, repository)
}
