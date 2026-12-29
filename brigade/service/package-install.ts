// The install of packages the plugin pins: an ACP adapter's (adapters.ts) and Brigade's own (deps.ts).
// The plugin carries each package.json and lockfile under names no package manager acts on in the
// plugin itself, since check rule 6 refuses a manifest or lockfile in the tree. `npm ci` installs exactly
// the packages the lockfile names, each by its hash, beside the copy in use, which takes its place only once whole.

import { copyFileSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Noted } from './files.ts'
import type { npmCi } from './npm.ts'

/** How long an install may take before it is refused. */
export const INSTALL_MS = 5 * 60 * 1000

/** A copy of the lockfile it installed, written once the install is whole: a different one installs again. */
const DONE = 'installed-lock.json'

export type PackageInstall = {
  /** The plugin's folder with the two files. */
  from: string
  /** What the plugin names the package.json and the lockfile. */
  shipped: { manifest: string; lock: string }
  /** The folder in the service's data folder it goes to. */
  to: string
  /** Whether a folder holds the files the packages are run from. */
  hasEntries: (folder: string) => boolean
  /** The service's end, which stops npm at once. */
  signal: AbortSignal
  /** Writes the one line of a failed install to the service log, with `what` as its name. */
  noted?: (line: Noted) => void
  what: string
  ms: number
  ci: typeof npmCi
}

const read = (path: string) => {
  try {
    return readFileSync(path)
  } catch {
    return undefined
  }
}

const remove = (folder: string) => rmSync(folder, { recursive: true, force: true, maxRetries: 5 })

/** Whether a folder holds a whole install of the plugin's lockfile, or of the lockfile given. */
export function isInstalled(folder: string, { from, shipped, hasEntries }: Pick<PackageInstall, 'from' | 'shipped' | 'hasEntries'>, lock = read(join(from, shipped.lock))): boolean {
  const done = read(join(folder, DONE))
  return lock !== undefined && done !== undefined && lock.equals(done) && hasEntries(folder)
}

/** Installs the packages, or throws with nothing half made left. */
export async function installPackages(install: PackageInstall): Promise<void> {
  const { from, shipped, to, signal, noted, what, ms, ci } = install
  /** Where an install is made, beside the one in use, which members started earlier may still run from. */
  const made = `${to}.new`
  const old = `${to}.old`
  /** How a failed install ended: npm's own end, or `replace` when the new copy could not take the old one's place. */
  let failed: 'failed' | 'stopped' | 'noNpm' | 'replace' = 'failed'
  let isIntegrity = false
  try {
    // What is left of a run cut short, npm would take for whole.
    remove(made)
    remove(old)
    mkdirSync(made, { recursive: true })
    copyFileSync(join(from, shipped.manifest), join(made, 'package.json'))
    copyFileSync(join(from, shipped.lock), join(made, 'package-lock.json'))
    // Read now: an update of the plugin can take its folder away while npm runs.
    const lock = readFileSync(join(from, shipped.lock))
    // A signal that has come already would not end npm.
    const ran = signal.aborted ? ({ end: 'stopped', isIntegrity: false } as const) : await ci(made, ms, signal)
    if (ran.end !== 'done') {
      failed = ran.end
      isIntegrity = 'isIntegrity' in ran && ran.isIntegrity
      throw new Error(ran.end)
    }
    writeFileSync(join(made, DONE), readFileSync(join(made, 'package-lock.json')))
    if (!isInstalled(made, install, lock)) throw new Error('not whole')
    // The old copy steps aside only now. Windows refuses to move a folder that a program holds a file of open:
    // then the old one stays, and this install fails.
    failed = 'replace'
    if (statSync(to, { throwIfNoEntry: false })) renameSync(to, old)
    try {
      renameSync(made, to)
    } catch (problem) {
      if (statSync(old, { throwIfNoEntry: false })) renameSync(old, to)
      throw problem
    }
    try {
      remove(old)
    } catch {
      // The new copy is in place: the next install removes this one first.
    }
  } catch (problem) {
    // Nothing half made stays, and the service log says how it ended, in its own fixed words alone.
    remove(made)
    noted?.({ what, end: failed, integrity: isIntegrity ? 'yes' : 'no' })
    throw problem
  }
}
