// The plugin's own install of an ACP adapter (docs/spec/0043-brigade-claude-on-acp.md, S3.2).
// The plugin carries the adapter's package.json and lockfile under names no package manager acts
// on in the plugin itself, since check rule 6 refuses a manifest or lockfile in the tree, and the
// service installs them into its own data folder, outside every repository, with `npm ci`: exactly
// the packages the lockfile names, each by its hash, with no install script and no optional package.

import { copyFileSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Noted } from './files.ts'
import { npmCi } from './npm.ts'

/** How long an install may take before the start is refused. */
export const INSTALL_MS = 5 * 60 * 1000

/** Where the plugin keeps each adapter's two files: beside the service, in the plugin's own copy. */
export const SHIPPED = join(import.meta.dirname, '..', 'adapters')

/** The two files of an adapter in the plugin, and what each is named where npm reads it. */
const FILES = [
  ['adapter-package.json', 'package.json'],
  ['adapter-package-lock.json', 'package-lock.json'],
] as const
/** A copy of the lockfile it installed, written once the install is whole: a different one installs again. */
const DONE = 'installed-lock.json'

export type AdapterInstall = {
  /** The install's own file the harness runs. It is there only once an install is whole. */
  entry: string
  /**
   * Installs the adapter unless the plugin's lockfile is installed already, and says whether it ran an install that
   * succeeded, or `failed`. One install runs at a time: a second call waits for it and is told of it too.
   */
  ensure(): Promise<'installed' | 'present' | 'failed'>
}

/** How a failed install ended, for the service log's one fixed line: npm's own end, or `replace` when the new copy could not take the old one's place. */
type Failed = 'failed' | 'stopped' | 'noNpm' | 'replace'

type Options = {
  /** The folder of the plugin with the adapter's two files. */
  from: string
  /** The folder in the service's data folder it goes to. */
  to: string
  /** The adapter's file to run, in `to`. */
  entry: string
  /** The service's end, which stops npm at once. */
  signal: AbortSignal
  /** Writes a line to the service log. */
  noted: (line: Noted) => void
  ms?: number
  /** Here for the tests. */
  ci?: typeof npmCi
}

export function adapterInstall({ from, to, entry, signal, noted, ms = INSTALL_MS, ci = npmCi }: Options): AdapterInstall {
  const file = join(to, entry)
  /** Where an install is made, beside the one in use, which members started earlier may still run from. */
  const made = `${to}.new`
  const old = `${to}.old`
  let running: Promise<boolean> | undefined

  const read = (path: string) => {
    try {
      return readFileSync(path)
    } catch {
      return undefined
    }
  }
  const isWhole = (folder: string) => {
    const shipped = read(join(from, FILES[1][0]))
    const done = read(join(folder, DONE))
    return shipped !== undefined && done !== undefined && shipped.equals(done) && statSync(join(folder, entry), { throwIfNoEntry: false })?.isFile() === true
  }
  const remove = (folder: string) => rmSync(folder, { recursive: true, force: true, maxRetries: 5 })

  async function install(): Promise<boolean> {
    let failed: Failed = 'failed'
    let isIntegrity = false
    try {
      // What is left of a run cut short, npm would take for whole.
      remove(made)
      remove(old)
      mkdirSync(made, { recursive: true })
      for (const [shipped, named] of FILES) copyFileSync(join(from, shipped), join(made, named))
      // A signal that has come already would not end npm.
      const ran = signal.aborted ? ({ end: 'stopped', isIntegrity: false } as const) : await ci(made, ms, signal)
      if (ran.end !== 'done') {
        failed = ran.end
        isIntegrity = 'isIntegrity' in ran && ran.isIntegrity
        throw new Error(ran.end)
      }
      writeFileSync(join(made, DONE), readFileSync(join(made, FILES[1][1])))
      if (!isWhole(made)) throw new Error('not whole')
      // The old copy steps aside only now. Windows refuses to move a folder that a program holds a file of open:
      // then the old one stays, and this start is refused.
      failed = 'replace'
      if (statSync(to, { throwIfNoEntry: false })) renameSync(to, old)
      try {
        renameSync(made, to)
      } catch (problem) {
        renameSync(old, to)
        throw problem
      }
      try {
        remove(old)
      } catch {
        // The new copy is in place: the next install removes this one first.
      }
      return true
    } catch {
      // Nothing half made stays, and the service log says how it ended, in its own fixed words alone.
      remove(made)
      noted({ what: 'adapter install', end: failed, integrity: isIntegrity ? 'yes' : 'no' })
      return false
    }
  }

  return {
    entry: file,
    async ensure() {
      if (!running && isWhole(to)) return 'present'
      running ??= install().finally(() => (running = undefined))
      return (await running) ? 'installed' : 'failed'
    },
  }
}
