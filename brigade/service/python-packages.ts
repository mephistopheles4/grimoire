// Where the packages of a Python project's own virtual environment lie
// (docs/spec/0017-brigade-service.md, S6.5). It is read here, so that nothing of it runs.

import { lstatSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { isInside, isNamedInside } from './checkout.ts'

const NAMES = ['.venv', 'venv']

/** pyright reads no larger one either. */
const MAX_PTH_BYTES = 64 * 1024

export type Environment = {
  /** `.venv` or `venv`. */
  name: string
  folder: string
  /** Its `site-packages` folders. */
  packages: string[]
  /** Changes when a package is installed or removed. */
  stamp: string
}

/** A link, to a folder too, is neither here: it could lead out of the worktree. */
const isFolder = (path: string) => lstatSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false
const isFile = (path: string) => lstatSync(path, { throwIfNoEntry: false })?.isFile() ?? false

/** The virtual environment in the project's root, or undefined. No step to its packages is a link. */
export function environmentOf(root: string): Environment | undefined {
  for (const name of NAMES) {
    const folder = join(root, name)
    // On Windows `Lib\site-packages`, elsewhere `lib/python3.14/site-packages`.
    const lib = join(folder, 'lib')
    try {
      if (!isFolder(folder) || !isFile(join(folder, 'pyvenv.cfg')) || !isFolder(lib)) continue
      const packages = [lib, ...readdirSync(lib).map(entry => join(lib, entry)).filter(isFolder)].map(at => join(at, 'site-packages')).filter(isFolder)
      if (packages.length > 0) return { name, folder, packages, stamp: packages.map(path => `${path}:${statSync(path).mtimeMs}`).join('\0') }
    } catch {
      // A folder that cannot be read has no packages to give.
    }
  }
  return undefined
}

/**
 * The folders Python would look for packages in: each `site-packages`, and the folders
 * that its `.pth` files name, where an editable install lies. Of those only the ones in
 * the worktree: a path that does not start there is never looked at, for on Windows a
 * look at one can be a connection to another machine.
 */
export function searchPaths(packages: string[], worktree: string): string[] {
  return packages.flatMap(folder => [folder, ...named(folder).filter(path => isNamedInside(path, worktree) && isInside(path, worktree))])
}

function named(folder: string): string[] {
  const files = readdirSync(folder).filter(name => name.endsWith('.pth')).sort()
  return files.flatMap(name => {
    const file = join(folder, name)
    const at = lstatSync(file, { throwIfNoEntry: false })
    if (!at?.isFile() || at.size > MAX_PTH_BYTES) return []
    const lines = readFileSync(file, 'utf8').split(/\r?\n/).map(line => line.trim())
    // Python runs a line that starts with `import`.
    return lines.filter(line => line !== '' && !line.startsWith('#') && !/^import\s/.test(line)).map(line => resolve(folder, line))
  })
}
