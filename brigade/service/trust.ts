// Which folders the owner trusts, by each app's own list: for the start of a member
// (brigade-service C13), and for a code tool that writes
// (brigade-service C41). The files are read at each call. They
// can hold sign-in data, so a reader hands back paths alone, and nothing of a file reaches
// an answer, a log or a record.

import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { App } from '../apps.mjs'
import { samePath } from '../start.ts'
import { localPath } from './local-files.ts'
import { codexHome, PLATFORM } from './ports.ts'
import type { TomlModule } from './mcp-types.ts'

/** The settings of Antigravity's terminal, which hold its list of trusted folders. */
export const antigravitySettings = (home: string): string => join(home, '.gemini', 'antigravity-cli', 'settings.json')

/** The folders the owner trusted in Antigravity's terminal, or undefined when the list can't be read. */
export function trustedWorkspaces(home: string): string[] | undefined {
  try {
    const { trustedWorkspaces: trusted } = JSON.parse(readFileSync(antigravitySettings(home), 'utf8'))
    return Array.isArray(trusted) && trusted.every(entry => typeof entry === 'string') ? trusted : undefined
  } catch {
    return undefined
  }
}

/**
 * The main folder of each project in the Antigravity app, or undefined when those files
 * cannot be found. Their format is Antigravity's own and undocumented, so one of another
 * shape names no folder. The worktrees a project lists under `environments` don't count.
 */
export function projectFolders(home: string): string[] | undefined {
  const projects = join(home, '.gemini', 'config', 'projects')
  try {
    return readdirSync(projects).flatMap(file => {
      try {
        const { resources } = JSON.parse(readFileSync(join(projects, file), 'utf8')).projectResources
        return resources.flatMap((resource: { gitFolder?: { folderUri?: unknown } } | null) => pathsOf(resource?.gitFolder?.folderUri))
      } catch {
        return []
      }
    })
  } catch {
    return undefined
  }
}

function pathsOf(address: unknown): string[] {
  try {
    return typeof address === 'string' ? [fileURLToPath(address)] : []
  } catch {
    return []
  }
}

/** The parser for Codex's settings, given once the pinned packages are loaded. Until then no Codex file is read. */
let parseToml: TomlModule['parse'] | undefined

/** Gives the parser that Codex's settings are read with. The service calls it once its pinned packages are loaded. */
export function useToml(parse: TomlModule['parse']): void {
  parseToml = parse
}

const isTable = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * The projects in Codex's settings, in its folder, or undefined when those can't be read: no file, no
 * parser yet, or text that is not TOML. A parser's error can quote the file, which can hold sign-in
 * data, so none of it is kept.
 */
export function codexProjects(folder: string): { path: string; isTrusted: boolean }[] | undefined {
  let settings: Record<string, unknown>
  try {
    if (!parseToml) return undefined
    settings = parseToml(readFileSync(join(folder, 'config.toml'), 'utf8'))
  } catch {
    return undefined
  }
  const { projects } = settings
  if (!isTable(projects)) return []
  return Object.entries(projects).flatMap(([path, entry]) => (isTable(entry) ? [{ path, isTrusted: entry.trust_level === 'trusted' }] : []))
}

/** The folders whose trust box the owner answered with yes in Claude Code. */
function claudeProjects(folder: string): string[] {
  try {
    const { projects } = JSON.parse(readFileSync(join(folder, '.claude.json'), 'utf8'))
    return Object.keys(projects).filter(path => projects[path]?.hasTrustDialogAccepted === true)
  } catch {
    return []
  }
}

/** The folders an app's list says yes and no to, where the app keeps it. It counts for a caller in that app alone. A file that can't be read names none. */
const LISTS: { [app in App]: (home: string) => { yes: string[]; no: string[] } } = {
  'claude-code': home => ({ yes: claudeProjects(process.env.CLAUDE_CONFIG_DIR || home), no: [] }),
  codex: home => {
    const projects = codexProjects(codexHome(home)) ?? []
    const named = (wanted: boolean) => projects.filter(({ isTrusted }) => isTrusted === wanted).map(({ path }) => path)
    return { yes: named(true), no: named(false) }
  },
  antigravity: home => ({ yes: [...(trustedWorkspaces(home) ?? []), ...(projectFolders(home) ?? [])], no: [] }),
}

/**
 * Whether the owner trusts a checkout, given by its real path, in the app that asks. An entry
 * counts for the folder that it names, as text, and for the worktrees of that folder.
 */
export function isTrusted(checkout: string, app: App, home: string): boolean {
  const { yes, no } = LISTS[app](home)
  const isNamed = (list: string[], folder: string) => list.some(entry => isAbsolute(entry) && samePath(resolve(entry.replace(/^\\\\\?\\/, '')), folder, PLATFORM))
  const main = mainOf(checkout)
  if (isNamed(no, checkout) || (main && isNamed(no, main.folder))) return false
  if (isNamed(yes, checkout)) return true
  // Only now is anything of the other folder read, because whoever wrote the `.git` file chose it.
  return main !== undefined && isNamed(yes, main.folder) && ownsWorktree(main.entry, checkout)
}

/** The main checkout that a worktree's `.git` file says it is of, and the worktree's entry there. Neither is looked at. */
export function mainOf(checkout: string): { folder: string; entry: string } | undefined {
  try {
    const file = join(checkout, '.git')
    // Whoever made the folder made this too. A pipe would hold the whole service.
    if (!lstatSync(file).isFile()) return undefined
    const given = /^gitdir: (.+?)\r?\n?$/.exec(readFileSync(file, 'utf8'))?.[1]
    const entry = given === undefined ? undefined : localPath(given, checkout)
    const folder = entry && /^(.+)[\\/]\.git[\\/]worktrees[\\/][^\\/]+$/.exec(entry)?.[1]
    return folder ? { folder, entry } : undefined
  } catch {
    return undefined
  }
}

/** Whether a main checkout's entry of a worktree names that worktree too. An unpacked archive can bring a `.git` file, and can't write there. */
export function ownsWorktree(entry: string, checkout: string): boolean {
  try {
    const named = readFileSync(join(entry, 'gitdir'), 'utf8').replace(/\r?\n$/, '')
    return samePath(resolve(entry, named), join(checkout, '.git'), PLATFORM)
  } catch {
    return false
  }
}
