// Which folders the owner trusts, by each app's own list: for the start of a member
// (docs/spec/0017-brigade-service.md, S4.1 and S4.10), and for a code tool that writes
// (docs/spec/0025-code-tools-in-every-chat.md, S4). The files are read at each call. They
// can hold sign-in data, so a reader hands back paths alone, and nothing of a file reaches
// an answer, a log or a record.

import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { samePath } from '../start.ts'
import { localPath } from './local-files.ts'
import { codexHome, PLATFORM } from './ports.ts'

/** The folders the owner trusted in Antigravity's terminal, or undefined when the list can't be read. */
export function trustedWorkspaces(home: string): string[] | undefined {
  try {
    const { trustedWorkspaces: trusted } = JSON.parse(readFileSync(join(home, '.gemini', 'antigravity-cli', 'settings.json'), 'utf8'))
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

/**
 * The projects in Codex's settings, in its folder, or undefined when those can't be read. This is no
 * TOML parser: it knows the one form Codex writes, and any other names no folder. A
 * multi-line string could hold text that looks like an entry, so a file with one counts as unread.
 */
export function codexProjects(folder: string): { path: string; isTrusted: boolean }[] | undefined {
  let text: string
  try {
    text = readFileSync(join(folder, 'config.toml'), 'utf8')
  } catch {
    return undefined
  }
  if (/"""|'''/.test(text)) return undefined
  // Each table: its header, then its lines.
  return text.split(/\r?\n(?=[ \t]*\[)/).flatMap(table => {
    const [header, ...lines] = table.split(/\r?\n/)
    const [, plain, escaped] = /^\s*\[projects\.(?:'([^']*)'|"((?:[^"\\]|\\["\\])*)")\]\s*(?:#.*)?$/.exec(header) ?? []
    const path = plain ?? escaped?.replace(/\\(.)/g, '$1')
    if (path === undefined) return []
    const levels = lines.filter(line => /^\s*trust_level\b/.test(line))
    const isTrusted = levels.length === 1 && /^\s*trust_level\s*=\s*"trusted"\s*(?:#.*)?$/.test(levels[0])
    return [{ path, isTrusted }]
  })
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

/** An app whose list counts, for a caller in that app alone. */
export type App = 'claude-code' | 'codex' | 'antigravity'

/** The folders an app's list says yes and no to, where the app keeps it. A file that can't be read names none. */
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
function ownsWorktree(entry: string, checkout: string): boolean {
  try {
    const named = readFileSync(join(entry, 'gitdir'), 'utf8').replace(/\r?\n$/, '')
    return samePath(resolve(entry, named), join(checkout, '.git'), PLATFORM)
  } catch {
    return false
  }
}
