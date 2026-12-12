// The Brigade service's names (docs/spec/0017-brigade-service.md, S3.1): its
// data folder, its pipe and its version, and its settings (S3.11). Node runs this
// file as it is, so it keeps to erasable syntax, as the whole folder does.

import { readdirSync, readFileSync, realpathSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { isAbsolute, join, sep } from 'node:path'
import { folderId, serviceFolder } from '../dispatch.ts'
import { hasGit, isInside } from './checkout.ts'

/** Where one service lives: its data folder and the pipe it answers on. */
export type Place = { folder: string; address: string }

export const SERVER_NAME = 'grimoire-brigade'

/** The variable that holds a member's id in the environment of its agent, and so of every program the agent starts. */
export const MEMBER_VARIABLE = 'GRIMOIRE_BRIGADE_MEMBER'

/** The root of the copy of the plugin this code lies in. */
const ROOT = join(import.meta.dirname, '..', '..')

const manifestOf = (root: string) => JSON.parse(readFileSync(join(root, '.claude-plugin', 'plugin.json'), 'utf8'))

/** The version of the plugin this code ships in. */
export const VERSION: string = manifestOf(ROOT).version

/** The folder is in the name on Windows too, where the pipes of every data folder lie in one place. */
export function pipeAddress(folder: string, account: string, platform: string): string {
  return platform === 'win32' ? `\\\\.\\pipe\\${SERVER_NAME}-${account}-${folderId(folder)}` : join(folder, 'service.sock')
}

/**
 * Whether this copy of the plugin is a test copy (S3.2): a checkout, with a `.git` at its root, outside the folders
 * where Antigravity and Codex install plugins, which keep the `.git`. It picks the data folder.
 */
export function isTestCopy(root = ROOT, home = homedir()): boolean {
  const isInstalled = [['.gemini', 'config', 'plugins'], ['.codex', 'plugins', 'cache']].some(path => isInside(root, join(home, ...path)))
  return hasGit(root) && !isInstalled
}

/** The version a copy of the plugin has on disk now, or undefined for a folder that holds none. */
export function versionAt(root = ROOT): string | undefined {
  try {
    const { name, version } = manifestOf(root)
    return name === 'grimoire' && typeof version === 'string' ? version : undefined
  } catch {
    return undefined
  }
}

const namesIn = (folder: string): string[] => {
  try {
    return readdirSync(folder)
  } catch {
    return []
  }
}

const inside = (folder: string): string[] => namesIn(folder).map(name => join(folder, name))

/** The folders that Claude Code's own list names for this plugin, test copies left out. Its cache keeps older copies, and after a step back newer ones, for days. */
function listedByClaudeCode(config: string, home: string): string[] {
  try {
    const entries = JSON.parse(readFileSync(join(config, 'plugins', 'installed_plugins.json'), 'utf8')).plugins['grimoire@mephistopheles4']
    return entries.map((entry: { installPath?: unknown }) => entry.installPath).filter((path: unknown) => typeof path === 'string' && isAbsolute(path) && !isTestCopy(path, home))
  } catch {
    return []
  }
}

/** The roots that Claude Code and the Claude desktop app load their copies from. It reads the disk alone. */
export function claudeRoots(home = homedir()): string[] {
  const desktop = [['AppData', 'Roaming'], ['Library', 'Application Support'], ['.config']].map(path => join(home, ...path, 'Claude', 'rpm'))
  return [...listedByClaudeCode(process.env.CLAUDE_CONFIG_DIR || join(home, '.claude'), home), ...desktop.flatMap(inside).flatMap(inside).flatMap(inside)]
}

/**
 * The roots where the apps on this machine keep an installed copy of the plugin (GRIM-227): Claude Code, Codex,
 * Antigravity and the Claude desktop app. It reads the disk alone. A place an app has moved yields nothing.
 */
export function installedRoots(home = homedir()): string[] {
  const codex = join(process.env.CODEX_HOME || join(home, '.codex'), 'plugins', 'cache', 'mephistopheles4', 'grimoire')
  return [...claudeRoots(home), ...inside(codex), join(home, '.gemini', 'config', 'plugins', 'grimoire')]
}

/**
 * The service this copy of the plugin uses (S3.2). Every installed copy shares one,
 * wherever its app keeps it. A test copy, which is a checkout, has its own. Antigravity and
 * Codex leave the `.git` in a plugin they install, so a copy in either one's folder is installed.
 */
export function ownPlace(root = ROOT, home = homedir()): Place {
  const folder = serviceFolder(home, sep, isTestCopy(root, home) ? realpathSync.native(root) : undefined)
  return { folder, address: pipeAddress(folder, userInfo().username, process.platform) }
}

/** The limits (S3.11). The settings file, which only the owner writes, may change each. */
export type Settings = {
  /** How long the service lives with no member and no connection. */
  idleExitMs: number
  /** How deep members may nest: 2 lets a lead's member start helpers. */
  maxDepth: number
  /** How many members may be live at once. */
  maxMembers: number
  /** How many messages may be held for one member. */
  maxHeld: number
  /** How many times an hour other members' messages may wake one member (docs/spec/0042-brigade-inbox-for-every-member.md, S7). */
  maxWakesPerHour: number
  /** Further ACP agents a member can start on (S4.2): each a name and its command, a program and its arguments. */
  agents: { readonly [name: string]: readonly string[] }
  /** Whether the code tools are on (S6.1). */
  languageServers: boolean
  /** Whether an agent is told of the errors that its edit brings (brigade-service C46). */
  errorsAfterEdits: boolean
  /** How long the check after an edit may take. An app's hook waits 3 seconds. The settings file does not change it. */
  errorsAfterEditMs: number
  /** The Python that pyright may run to find installed packages. With none it runs none (S6.5). */
  pythonInterpreter?: string
  /** How long a language server lives with no call, and how many may run (S6.4). The settings file changes neither. */
  languageServerIdleMs: number
  maxLanguageServers: number
  /** How long a project's own TypeScript 7 lives with no call. The settings file does not change it. */
  nativeServerIdleMs: number
  /** How long one install of a language server may take. The settings file does not change it. */
  installMs: number
  /** How long a member's permission request waits for an answer before the service denies it (docs/spec/0033-brigade-permission-policy.md, S4.5). The settings file does not change it. */
  answerMs: number
  /** How long the owner's one-time pass lasts (docs/spec/0033-brigade-permission-policy.md, S5.3). The settings file does not change it. */
  passMs: number
  /** The fixed port that phones open while phone access is on (docs/spec/incantation/03-modules.md). */
  phonePort: number
}

export const DEFAULTS: Settings = { idleExitMs: 10 * 60000, maxDepth: 2, maxMembers: 8, maxHeld: 20, maxWakesPerHour: 30, agents: {}, languageServers: true, errorsAfterEdits: true, errorsAfterEditMs: 2500, languageServerIdleMs: 15 * 60000, maxLanguageServers: 6, nativeServerIdleMs: 2 * 60000, installMs: 5 * 60000, answerMs: 5 * 60000, passMs: 24 * 60 * 60000, phonePort: 47613 }

/** A day. A longer idle limit would be no limit, and a timer cannot hold one past 24 days. */
const MAX_IDLE_EXIT_MINUTES = 1440

export const CLAUDE_CODE = 'claude-code'

/** The harness names the service keeps for its own adapters. Claude Code's and Codex's are the owner's to name, as each runs an adapter the owner installs (docs/spec/0043-brigade-claude-on-acp.md, S3.2). */
const BUILT_IN = ['antigravity']

const isAgent = ([name, command]: [string, unknown]) =>
  /^[a-z0-9][a-z0-9-]{0,39}$/.test(name) && !BUILT_IN.includes(name) && Array.isArray(command) && command.length > 0 && command.every(word => typeof word === 'string' && word !== '')

/** The settings in the data folder's `settings.json`. A missing or unusable one keeps its default. */
export function readSettings(folder: string): Settings {
  let given: { [key: string]: unknown } = {}
  try {
    given = JSON.parse(readFileSync(join(folder, 'settings.json'), 'utf8')) ?? {}
  } catch {
    // No file, or one that is not JSON: the defaults hold.
  }
  const minutes = given.idleExitMinutes
  const limit = (key: 'maxDepth' | 'maxMembers' | 'maxHeld' | 'maxWakesPerHour') => (Number.isSafeInteger(given[key]) && (given[key] as number) > 0 ? (given[key] as number) : DEFAULTS[key])
  const python = given.pythonInterpreter
  return {
    ...DEFAULTS,
    languageServers: given.languageServers !== false,
    errorsAfterEdits: given.errorsAfterEdits !== false,
    ...(typeof python === 'string' && isAbsolute(python) ? { pythonInterpreter: python } : {}),
    idleExitMs: typeof minutes === 'number' && minutes > 0 && minutes <= MAX_IDLE_EXIT_MINUTES ? minutes * 60000 : DEFAULTS.idleExitMs,
    maxDepth: limit('maxDepth'),
    maxMembers: limit('maxMembers'),
    maxHeld: limit('maxHeld'),
    maxWakesPerHour: limit('maxWakesPerHour'),
    agents: Object.fromEntries(Object.entries(given.agents ?? {}).filter(isAgent)),
    phonePort: Number.isSafeInteger(given.phonePort) && (given.phonePort as number) >= 1024 && (given.phonePort as number) <= 65535 ? (given.phonePort as number) : DEFAULTS.phonePort,
  }
}
