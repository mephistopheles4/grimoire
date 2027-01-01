// The Brigade service's names (brigade-service C2): its
// data folder, its pipe and its version, and its settings. Node runs this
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

/** What the apps' own hooks call, before and after an edit. It is in no list, so no model sees it. */
export const ERRORS_SINCE_EDIT = 'errors_since_edit'
/** What the voice server of Codex and Antigravity calls for its page's list of chats (incantation C130). It is in no list either. */
export const VOICE_CHATS = 'voice_chats'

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
 * Whether this copy of the plugin is a test copy: a checkout, with a `.git` at its root, outside the folders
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

/** This copy's root when it is a test copy, which no app has installed. */
export const testRoot = (home = homedir()): string | undefined => (isTestCopy(ROOT, home) ? ROOT : undefined)

/** Whether a new Claude Code session has grimoire: it is installed there, or this is a test copy, which is then given to it. */
export const isInClaudeCode = (home = homedir(), root = ROOT): boolean => isTestCopy(root, home) || listedByClaudeCode(process.env.CLAUDE_CONFIG_DIR || join(home, '.claude'), home).some(one => versionAt(one) !== undefined)

/** The roots that Claude Code and the Claude desktop app load their copies from. It reads the disk alone. */
export function claudeRoots(home = homedir()): string[] {
  const desktop = [['AppData', 'Roaming'], ['Library', 'Application Support'], ['.config']].map(path => join(home, ...path, 'Claude', 'rpm'))
  return [...listedByClaudeCode(process.env.CLAUDE_CONFIG_DIR || join(home, '.claude'), home), ...desktop.flatMap(inside).flatMap(inside).flatMap(inside)]
}

/** The roots where Codex and where Antigravity keep the plugin. An app that has moved its place has none. */
const APP_ROOTS = {
  codex: (home: string) => inside(join(process.env.CODEX_HOME || join(home, '.codex'), 'plugins', 'cache', 'mephistopheles4', 'grimoire')),
  antigravity: (home: string) => [join(home, '.gemini', 'config', 'plugins', 'grimoire')],
}

/** Whether Codex or Antigravity has grimoire installed, from the disk alone: one that is turned off there counts too. */
export const isInApp = (app: keyof typeof APP_ROOTS, home = homedir()): boolean => APP_ROOTS[app](home).some(root => versionAt(root) !== undefined)

/**
 * The roots where the apps on this machine keep an installed copy of the plugin (GRIM-227): Claude Code, Codex,
 * Antigravity and the Claude desktop app. It reads the disk alone. A place an app has moved yields nothing.
 */
export function installedRoots(home = homedir()): string[] {
  return [...claudeRoots(home), ...APP_ROOTS.codex(home), ...APP_ROOTS.antigravity(home)]
}

/**
 * The service this copy of the plugin uses. Every installed copy shares one,
 * wherever its app keeps it. A test copy, which is a checkout, has its own. Antigravity and
 * Codex leave the `.git` in a plugin they install, so a copy in either one's folder is installed.
 */
export function ownPlace(root = ROOT, home = homedir()): Place {
  const folder = serviceFolder(home, sep, isTestCopy(root, home) ? realpathSync.native(root) : undefined)
  return { folder, address: pipeAddress(folder, userInfo().username, process.platform) }
}

/** The limits. The settings file, which only the owner writes, may change each. */
export type Settings = {
  /** How long the service lives with no member and no connection. */
  idleExitMs: number
  /** How deep members may nest: 2 lets a lead's member start helpers. */
  maxDepth: number
  /** How many messages may be held for one member. */
  maxHeld: number
  /** How many times an hour other members' messages may wake one member (brigade-service C19). */
  maxWakesPerHour: number
  /** Further ACP agents a member can start on: each a name and its command, a program and its arguments. */
  agents: { readonly [name: string]: readonly string[] }
  /** Whether the code tools are on. */
  languageServers: boolean
  /** Whether an agent is told of the errors that its edit brings (brigade-service C46). */
  errorsAfterEdits: boolean
  /** How long the check after an edit may take. An app's hook waits 3 seconds. The settings file does not change it. */
  errorsAfterEditMs: number
  /** The Python that pyright may run to find installed packages. With none it runs none. */
  pythonInterpreter?: string
  /** How long a language server lives with no call, and how many may run. The settings file changes neither. */
  languageServerIdleMs: number
  maxLanguageServers: number
  /** How long a project's own TypeScript 7 lives with no call. The settings file does not change it. */
  nativeServerIdleMs: number
  /** How long one install of a language server may take. The settings file does not change it. */
  installMs: number
  /** How long a member's permission request waits for an answer before the service denies it (brigade-service C27). The settings file does not change it. */
  answerMs: number
  /** How long the owner's one-time pass lasts (brigade-service C28). The settings file does not change it. */
  passMs: number
  /** The fixed port that phones open while phone access is on (docs/spec/incantation/03-modules.md). */
  phonePort: number
}

export const DEFAULTS: Settings = { idleExitMs: 10 * 60000, maxDepth: 2, maxHeld: 20, maxWakesPerHour: 30, agents: {}, languageServers: true, errorsAfterEdits: true, errorsAfterEditMs: 2500, languageServerIdleMs: 15 * 60000, maxLanguageServers: 6, nativeServerIdleMs: 2 * 60000, installMs: 5 * 60000, answerMs: 5 * 60000, passMs: 24 * 60 * 60000, phonePort: 47613 }

/** A day. A longer idle limit would be no limit, and a timer cannot hold one past 24 days. */
const MAX_IDLE_EXIT_MINUTES = 1440

export const CLAUDE_CODE = 'claude-code'

/** The harness names the service keeps for its own adapters. Claude Code's and Codex's are the owner's to name, in place of the plugin's own install of the adapter (brigade-service C16). */
const BUILT_IN = ['antigravity']

const isAgent = ([name, command]: [string, unknown]) =>
  /^[a-z0-9][a-z0-9-]{0,39}$/.test(name) && !BUILT_IN.includes(name) && Array.isArray(command) && command.length > 0 && command.every(word => typeof word === 'string' && word !== '')

/** The settings file's text, without the mark that some Windows editors begin a file with. */
const settingsText = (folder: string): string => readFileSync(join(folder, 'settings.json'), 'utf8').replace(/^\uFEFF/, '')

/** The settings in the data folder's `settings.json`. A missing or unusable one keeps its default. */
export function readSettings(folder: string): Settings {
  let given: { [key: string]: unknown } = {}
  try {
    given = JSON.parse(settingsText(folder)) ?? {}
  } catch {
    // No file, or one that is not JSON: the defaults hold.
  }
  const minutes = given.idleExitMinutes
  const limit = (key: 'maxDepth' | 'maxHeld' | 'maxWakesPerHour') => (Number.isSafeInteger(given[key]) && (given[key] as number) > 0 ? (given[key] as number) : DEFAULTS[key])
  const python = given.pythonInterpreter
  return {
    ...DEFAULTS,
    languageServers: given.languageServers !== false,
    errorsAfterEdits: given.errorsAfterEdits !== false,
    ...(typeof python === 'string' && isAbsolute(python) ? { pythonInterpreter: python } : {}),
    idleExitMs: typeof minutes === 'number' && minutes > 0 && minutes <= MAX_IDLE_EXIT_MINUTES ? minutes * 60000 : DEFAULTS.idleExitMs,
    maxDepth: limit('maxDepth'),
    maxHeld: limit('maxHeld'),
    maxWakesPerHour: limit('maxWakesPerHour'),
    agents: Object.fromEntries(Object.entries(given.agents ?? {}).filter(isAgent)),
    phonePort: Number.isSafeInteger(given.phonePort) && (given.phonePort as number) >= 1024 && (given.phonePort as number) <= 65535 ? (given.phonePort as number) : DEFAULTS.phonePort,
  }
}

/** A name of the owner's own for the phone room, and the PEM files of its certificate, with its chain, and of its key. */
export type PhoneName = { name: string; certificate: string; key: string }

/** One full DNS name in lower case, with a dot: no port, no wildcard and no address, whose last label is a number. */
const DNS_NAME = /^(?=.{1,70}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?=.*[a-z])[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
/** The names that a computer or a home network gives itself. */
const LOCAL_NAME = /\.(?:local|localhost)$/

/**
 * `phoneName` of the settings file, read afresh at each call: the entry, none, the part of it that is wrong, or that the
 * file is there and is no JSON. A person typed it, so nothing of it is dropped in silence.
 */
export function readPhoneName(folder: string): { entry?: PhoneName } | { wrong: keyof PhoneName } | { isUnread: true } {
  let given: unknown
  try {
    given = JSON.parse(settingsText(folder))
  } catch (problem) {
    return (problem as { code?: string }).code === 'ENOENT' ? {} : { isUnread: true }
  }
  const entry = (given as { phoneName?: unknown } | null)?.phoneName
  if (entry === undefined || entry === null) return {}
  const { name, certificate, key } = entry as { [part in keyof PhoneName]?: unknown }
  if (typeof name !== 'string' || !DNS_NAME.test(name) || LOCAL_NAME.test(name)) return { wrong: 'name' }
  if (typeof certificate !== 'string' || !isAbsolute(certificate)) return { wrong: 'certificate' }
  if (typeof key !== 'string' || !isAbsolute(key)) return { wrong: 'key' }
  return { entry: { name, certificate, key } }
}
