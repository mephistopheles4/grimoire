// What the Brigade service reads of folders (docs/spec/0017-brigade-service.md):
// whether one lies in another (S3.2 and S3.5), and whether a member may start from
// one (S3.6): a main checkout, reached by no link, whose origin is the repository
// the start names. The rules of that check are the mod's own, in ../start.ts.

import { execFile } from 'node:child_process'
import { lstatSync, realpathSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import { folderSpelling, mainCheckout, NOT_MAIN, NOT_READ, ORIGIN_TIMEOUT_MS, originArgv, originMatch, resolveProgram, samePath } from '../start.ts'
import type { Platform } from '../start.ts'

export const PLATFORM: Platform = process.platform === 'win32' ? 'win32' : 'posix'

/** Whether `folder` is `outer` or lies inside it, by their real paths. A path that leads nowhere lies in nothing. */
export function isInside(folder: string, outer: string): boolean {
  try {
    const path = relative(realpathSync.native(outer), realpathSync.native(folder))
    return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path)
  } catch {
    return false
  }
}

const isFile = (path: string) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false

/** Why no member may start from this folder, in fixed words, or undefined when one may. */
export async function checkoutRefusal(folder: string, repository: string): Promise<string | undefined> {
  const spelled = folderSpelling(folder, PLATFORM)
  if ('why' in spelled) return spelled.why
  try {
    if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory() || !samePath(realpathSync.native(folder), folder, PLATFORM)) return NOT_MAIN
    const git = lstatSync(join(folder, '.git'), { throwIfNoEntry: false })
    let ancestorHasGit = false
    for (let at = folder; at !== dirname(at); ) {
      at = dirname(at)
      if (lstatSync(join(at, '.git'), { throwIfNoEntry: false })) ancestorHasGit = true
    }
    const main = mainCheckout(folder, { gitKind: !git ? 'none' : git.isDirectory() ? 'dir' : 'file', ancestorHasGit }, PLATFORM)
    if ('why' in main) return main.why
    const program = resolveProgram('git', process.env.PATH, PLATFORM, folder, isFile)
    if ('why' in program) return program.why
    const matched = originMatch(await run(originArgv(program.value, folder)), repository)
    return 'why' in matched ? matched.why : undefined
  } catch {
    return NOT_READ
  }
}

// Runs one program by its absolute path, with no shell. Undefined when it did
// not exit 0, ran too long or printed too much.
function run([program, ...args]: string[]): Promise<{ exitCode: number; stdout: string; isStdoutTruncated: boolean } | undefined> {
  return new Promise(resolve => {
    execFile(program, args, { timeout: ORIGIN_TIMEOUT_MS, windowsHide: true }, (problem, stdout) =>
      resolve(problem ? undefined : { exitCode: 0, stdout, isStdoutTruncated: false }),
    )
  })
}
