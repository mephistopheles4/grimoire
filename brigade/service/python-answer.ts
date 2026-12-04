// Loaded into pyright's process before pyright, with `--import`, for a project with a
// virtual environment of its own and no interpreter in the settings
// (docs/spec/0017-brigade-service.md, S6.5).
//
// pyright learns where packages are from the project's settings, or by running a Python
// that prints `sys.path` and `sys.prefix`. No setting of its own names an environment and
// still yields to the one a project names. So this answers the question that Python would
// be asked, and no program runs. Whatever else pyright would run goes the way it did: to
// the interpreter path that leads nowhere. If a later pyright asks in another way, it
// finds no packages, as without this.

import child from 'node:child_process'
import { searchPaths } from './python-packages.ts'

const { folder, packages, worktree } = JSON.parse(new URL(import.meta.url).searchParams.get('environment')!)
const run = child.execFileSync as (...given: unknown[]) => unknown

child.execFileSync = ((...given: unknown[]) => {
  const code = Array.isArray(given[1]) ? given[1].at(-1) : undefined
  if (typeof code !== 'string' || !code.includes('sys.prefix')) return run(...given)
  return JSON.stringify({ path: searchPaths(packages, worktree), prefix: folder })
}) as typeof child.execFileSync
