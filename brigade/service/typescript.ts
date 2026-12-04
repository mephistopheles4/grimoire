// Which TypeScript answers for a project (docs/spec/0025-code-tools-in-every-chat.md, S5):
// what the project has, whether a caller's question may run it, and what runs. Nothing of
// the project's runs here: its files are read as data.

import { lstatSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import { realPath } from './checkout.ts'
import { isLocal } from './local-files.ts'
import { isTrusted, mainOf } from './trust.ts'

const WINDOWS = process.platform === 'win32'

export type Typescript = {
  /** The real path of its package. */
  folder: string
  version: string
  /** Changes with its `package.json` and with the program. */
  stamp: string
  /** The file that runs, when it is there and the service can use it. */
  program?: string
  /** From version 7 on its program is the language server itself. */
  isNative: boolean
}

const fileAt = (path: string) => {
  const at = statSync(path, { throwIfNoEntry: false })
  return at?.isFile() ? at : undefined
}

/** Whether an older one works with the language server was not tried (S12). */
const OLDEST = 5

/** The TypeScript in a package's folder, by the folder's real path. */
export function typescriptAt(folder: string): Typescript | undefined {
  try {
    const real = realPath(folder)
    const file = join(real, 'package.json')
    // Whoever made the project made this too. A pipe would hold the whole service.
    const at = isLocal(real) ? statSync(file) : undefined
    if (!at?.isFile()) return undefined
    const { name, version } = JSON.parse(readFileSync(file, 'utf8'))
    // An answer names the version.
    const major = typeof version === 'string' && /^(\d{1,4})\.\d{1,9}\.\d{1,9}(?:-[\w.-]{1,50})?$/.exec(version)?.[1]
    if (name !== 'typescript' || !major) return undefined
    const isNative = Number(major) >= 7
    const path = isNative ? nativeProgram(real) : join(real, 'lib', 'tsserver.js')
    const program = path ? fileAt(path) : undefined
    return { folder: real, version, stamp: [at.mtimeMs, program?.mtimeMs, program?.size].join(':'), isNative, program: Number(major) >= OLDEST && program ? path : undefined }
  } catch {
    return undefined
  }
}

/** Version 7's program is in a package of its own for each system, which Node finds in the folders above the main one. */
function nativeProgram(typescript: string): string | undefined {
  for (let at = dirname(typescript); ; at = dirname(at)) {
    const folder = join(basename(at) === 'node_modules' ? at : join(at, 'node_modules'), '@typescript', `typescript-${process.platform}-${process.arch}`)
    if (fileAt(join(folder, 'package.json'))) {
      const program = join(realPath(folder), 'lib', WINDOWS ? 'tsc.exe' : 'tsc')
      return isLocal(program) ? program : undefined
    }
    if (at === dirname(at)) return undefined
  }
}

/** Each `node_modules` that a project's files may use, from its root up to the checkout's top, by its real path. */
export function modulesOf(root: string, worktree: string): string[] {
  const found: string[] = []
  for (let at = root; ; at = dirname(at)) {
    try {
      const real = realPath(join(at, 'node_modules'))
      if (isLocal(real)) found.push(real)
    } catch {
      // It has none.
    }
    if (relative(worktree, at) === '' || at === dirname(at)) return found
  }
}

/** The project's own TypeScript (S5.1): the nearest one. */
export function typescriptOf(root: string, worktree: string): Typescript | undefined {
  for (const modules of modulesOf(root, worktree)) {
    const found = typescriptAt(join(modules, 'typescript'))
    if (found) return found
  }
  return undefined
}

/**
 * Changes when a package is installed, updated or removed in one of these `node_modules`. An installer changes the folder itself, one of its
 * scopes, or a file there whose name starts with a dot, where it keeps its own list.
 */
export function installsOf(folders: string[]): string {
  return folders
    .flatMap(modules => {
      try {
        const entries = readdirSync(modules, { withFileTypes: true }).filter(entry => (entry.isDirectory() ? entry.name.startsWith('@') : entry.isFile() && entry.name.startsWith('.')))
        return [modules, ...entries.map(({ name }) => join(modules, name))].map(path => `${path}:${statSync(path, { throwIfNoEntry: false })?.mtimeMs}`)
      } catch {
        return []
      }
    })
    .join('\0')
}

/** What S5.2 asks of a caller: whether its client is Claude Code, its launch folder, and the top of its own worktree. */
export type Asker = { isClaudeCode: boolean; folder?: string; own?: string }

/** Whether a call may run the project's own TypeScript (S5.2). */
export const mayRun = (worktree: string, { isClaudeCode, folder, own }: Asker, home: string) => isClaudeCode && isTrusted(worktree, 'claude-code', home) && !hasSandbox([folder, own, own && mainOf(own)?.folder], home)

/**
 * Whether Claude Code's settings turn its sandbox on. A model in one could write a program of its own over the
 * project's TypeScript and have the service, which is in no sandbox, run it. On Windows there is no such sandbox.
 */
function hasSandbox(folders: (string | undefined)[], home: string): boolean {
  if (WINDOWS) return false
  const ofProject = folders.flatMap(folder => (folder ? ['settings.json', 'settings.local.json'].map(name => join(folder, '.claude', name)) : []))
  return [join(process.env.CLAUDE_CONFIG_DIR || join(home, '.claude'), 'settings.json'), ...ofProject].some(turnsSandboxOn)
}

/** One that is there and can't be read counts as a yes. Nothing else of the file is kept. */
function turnsSandboxOn(file: string): boolean {
  try {
    if (!lstatSync(file, { throwIfNoEntry: false })) return false
    return !statSync(file).isFile() || JSON.parse(readFileSync(file, 'utf8'))?.sandbox?.enabled === true
  } catch {
    return true
  }
}
