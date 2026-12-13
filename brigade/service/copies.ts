// The copies of the plugin on one machine: which of two is newer, and what a session
// or a lead is told of an older one (brigade-service C4 and C5). Each app
// updates its own copy. Nothing here asks the network for the newest version.

import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { claudeRoots, CLAUDE_CODE, installedRoots, versionAt } from './names.ts'

/**
 * A print of what one copy's folder says: its files' paths and words, tests and installed packages left out. An app
 * can rewrite its copy in place at the same version, so a service compares this, and not its version, with the copy
 * it started from (GRIM-273).
 */
export function copyPrint(folder: string): string {
  const hash = createHash('sha256')
  const files = (readdirSync(folder, { recursive: true, withFileTypes: true }) as import('node:fs').Dirent[])
    .filter(entry => entry.isFile() && !/\.test\.[^.]+$/.test(entry.name))
    .map(entry => join(entry.parentPath, entry.name))
    .filter(path => !relative(folder, path).split(/[\\/]/).includes('node_modules'))
    .sort()
  for (const path of files) {
    const words = readFileSync(path)
    hash.update(`${relative(folder, path).replaceAll('\\', '/')}\0${words.length}\0`).update(words)
  }
  return hash.digest('hex')
}

/** Whether a shim's hello gives a print as `copyPrint` makes one. Any other text is dropped. */
export const isPrint = (print: unknown): print is string => typeof print === 'string' && /^[0-9a-f]{64}$/.test(print)

/** The longest text that is read as a version. */
const MAX_VERSION = 20

const parts = (v: unknown) => (typeof v === 'string' && v.length <= MAX_VERSION ? /^(\d+)\.(\d+)\.(\d+)$/.exec(v)?.slice(1).map(Number) : undefined)

/** Whether version `a` is newer than `b`. What is no version is never newer, nor older. */
export function isNewer(a: unknown, b: unknown): boolean {
  const [left, right] = [parts(a), parts(b)]
  if (!left || !right) return false
  const i = left.findIndex((part, at) => part !== right[at])
  return i >= 0 && left[i] > right[i]
}

/** An installed copy of the plugin: its version and the entry file of its service. */
export type InstalledCopy = { version: string; main: string }

/** The newest installed copy that is newer than `version`, or than any when that is undefined: a copy an app has removed has none (GRIM-227). */
export function newerCopy(version: string | undefined, home?: string, roots = installedRoots(home)): InstalledCopy | undefined {
  let newest: InstalledCopy | undefined
  for (const root of roots) {
    const found = versionAt(root)
    const main = join(root, 'brigade', 'service', 'main.ts')
    if (found !== undefined && isNewer(found, newest?.version ?? version ?? '0.0.0') && existsSync(main)) newest = { version: found, main }
  }
  return newest
}

/** A copy older than the service's: its version and the service's, each three numbers with dots. */
export type OlderCopy = { version: string; service: string }

/** What a shim's hello says of its copy, when that is older than the service's. Any other text is dropped here. */
export const olderCopy = (version: unknown, service: string): OlderCopy | undefined => (isNewer(service, version) ? { version: version as string, service } : undefined)

const CLAUDE =
  'For Claude Code in a terminal and its background sessions: run `claude plugin marketplace update mephistopheles4`, then `claude plugin update grimoire@mephistopheles4`. The Claude Desktop app has a copy of its own, which it updates when it restarts.'
/** Antigravity reads no marketplace listing, so its command names the release: without one it installs what is on main. */
const antigravity = (version: string) => `For Antigravity: run \`agy plugin install https://github.com/mephistopheles4/grimoire/tree/v${version}\`.`

const CODEX =
  'For Codex: close the Codex app, run `codex plugin marketplace upgrade mephistopheles4`, then open the app again.'

/** The app, by a member's harness, by its connection's host or by the name a client gives when it initializes. Any other name gets the words for all. */
function howTo(app: unknown, version: string): string {
  if (app === CLAUDE_CODE) return CLAUDE
  if (app === 'antigravity' || app === 'antigravity-client') return antigravity(version)
  if (app === 'codex') return CODEX
  return `${CLAUDE} ${antigravity(version)} ${CODEX}`
}

const told = (whose: string, { version, service }: OlderCopy, app: unknown) =>
  `${whose} grimoire plugin is version ${version}, older than the Brigade service's ${service}. Tell the owner, and do not update it yourself. ${howTo(app, service)} Sessions that are open keep the old version.`

/** What a session on an older copy is told. */
export const ownCopyIsOld = (copy: OlderCopy, app?: unknown): string => told("This session's", copy, app)

/** What the lead is told of a member on an older copy. */
export const memberCopyIsOld = (copy: OlderCopy, harness: string): string => told("This member's", copy, harness)

/** What the owner reads of a Claude Code chat on an older copy. A reload of its plugins replaces the mod, and not the connection, so the fix is a restart; an update only when the restart is not enough, as the service may come from another app's newer copy. */
export const chatCopyIsOld = ({ version, service }: OlderCopy): string =>
  `This chat runs Brigade ${version}, older than the service's ${service}: restart Claude, and if this stays, update the grimoire plugin and restart Claude again.`

/** What the owner reads of a Claude Code chat when its app has installed a newer copy since (GRIM-316), or undefined with none. A chat can't
 *  tell whether it loaded Claude Code's copy or the desktop app's, so either counts; another app's never does, as no restart of Claude loads it. */
export function newerCopyIsInstalled(version: string, home?: string): string | undefined {
  const newer = newerCopy(version, home, claudeRoots(home))
  return newer && `This chat runs Brigade ${version}, and ${newer.version} is installed: restart Claude, and if this stays, update the grimoire plugin and restart Claude again.`
}
