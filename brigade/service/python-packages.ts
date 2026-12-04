// Where the packages of a Python project's own virtual environment lie
// (docs/spec/0017-brigade-service.md, S6.5). It is read here, so that nothing of it runs.

import { lstatSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { isNamedInside } from './local-files.ts'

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
 * that its `.pth` files name, where an editable install lies. Only the worktree's own.
 */
export function searchPaths(packages: string[], worktree: string): string[] {
  return packages.flatMap(folder => [folder, ...named(folder)]).filter(path => isOwnFolder(path, worktree))
}

// Whether a path is a folder of the worktree's, with no link on the way. It goes step by
// step from the worktree, so no path outside is looked at and no link is followed: on
// Windows that can be a connection to another machine. pyright reads a path its own way:
// it takes a backslash for a step, on every system, and cuts white space at the ends. So
// a path that would be another one to it is none of the worktree's.
function isOwnFolder(path: string, worktree: string): boolean {
  if (!isNamedInside(path, worktree) || path !== path.trim()) return false
  let at = worktree
  try {
    return relative(worktree, path).split(sep).every(step => !step.includes('\\') && isFolder((at = join(at, step))))
  } catch {
    // No path at all, such as a line of code that is too long for one.
    return false
  }
}

/** Lines of another kind, a comment or an `import` that Python would run, lead to no folder. */
function named(folder: string): string[] {
  const files = readdirSync(folder).filter(name => name.endsWith('.pth')).sort().map(name => join(folder, name))
  return files.flatMap(file => {
    const at = lstatSync(file, { throwIfNoEntry: false })
    if (!at?.isFile() || at.size > MAX_PTH_BYTES) return []
    const lines = readFileSync(file, 'utf8').split(/\r?\n/).map(line => line.trim())
    return lines.filter(line => line !== '').map(line => resolve(folder, line))
  })
}
