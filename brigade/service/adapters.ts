// The plugin's own install of an ACP adapter (docs/spec/0043-brigade-claude-on-acp.md, S3.2).
// The plugin carries the adapter's package.json and lockfile, under names no package manager
// acts on in the plugin itself, and the service installs them into its own data folder, outside
// every repository, with `npm ci`: exactly the packages the lockfile names, each by its hash, with
// no install script and no optional package.

import { copyFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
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
  /** The install's own file the harness runs. It is there only once the install is whole. */
  entry: string
  /**
   * Installs the adapter unless the plugin's lockfile is installed already, and says whether it ran an install that
   * succeeded, or `failed`. One install runs at a time: a second call waits for it and is told of it too.
   */
  ensure(): Promise<'installed' | 'present' | 'failed'>
}

type Options = {
  /** The folder of the plugin with the adapter's two files. */
  from: string
  /** The folder in the service's data folder it goes to. */
  to: string
  /** The adapter's file to run, in `to`. */
  entry: string
  ms?: number
  /** Here for the tests. */
  ci?: typeof npmCi
}

export function adapterInstall({ from, to, entry, ms = INSTALL_MS, ci = npmCi }: Options): AdapterInstall {
  const file = join(to, entry)
  let running: Promise<boolean> | undefined

  const read = (path: string) => {
    try {
      return readFileSync(path)
    } catch {
      return undefined
    }
  }
  const isPresent = () => {
    const shipped = read(join(from, FILES[1][0]))
    const done = read(join(to, DONE))
    return shipped !== undefined && done !== undefined && shipped.equals(done) && statSync(file, { throwIfNoEntry: false })?.isFile() === true
  }

  async function install(): Promise<boolean> {
    try {
      // npm takes what is left of a run cut short for a package that is there.
      rmSync(to, { recursive: true, force: true, maxRetries: 5 })
      mkdirSync(to, { recursive: true })
      for (const [shipped, named] of FILES) copyFileSync(join(from, shipped), join(to, named))
      const ran = await ci(to, ms, new AbortController().signal)
      if (ran.end !== 'done' || !statSync(file, { throwIfNoEntry: false })?.isFile()) throw new Error(ran.end)
      writeFileSync(join(to, DONE), readFileSync(join(to, FILES[1][1])))
      return true
    } catch {
      // Nothing half made stays for the next start to take for whole.
      rmSync(to, { recursive: true, force: true, maxRetries: 5 })
      return false
    }
  }

  return {
    entry: file,
    async ensure() {
      if (!running && isPresent()) return 'present'
      running ??= install().finally(() => (running = undefined))
      return (await running) ? 'installed' : 'failed'
    },
  }
}
