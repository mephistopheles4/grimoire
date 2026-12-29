// The plugin's own install of an ACP adapter (brigade-service C16): the adapter's pinned packages, into the
// service's own data folder, outside every repository, with no install script and no optional package.

import { statSync } from 'node:fs'
import { join } from 'node:path'
import type { Noted } from './files.ts'
import { npmCi } from './npm.ts'
import { INSTALL_MS, installPackages, isInstalled } from './package-install.ts'

/** Where the plugin keeps each adapter's two files: beside the service, in the plugin's own copy. */
export const SHIPPED = join(import.meta.dirname, '..', 'adapters')

export type AdapterInstall = {
  /** The install's own file the harness runs. It is there only once an install is whole. */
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
  /** The service's end, which stops npm at once. */
  signal: AbortSignal
  /** Writes a line to the service log. */
  noted: (line: Noted) => void
  ms?: number
  /** Here for the tests. */
  ci?: typeof npmCi
}

export function adapterInstall({ from, to, entry, signal, noted, ms = INSTALL_MS, ci = npmCi }: Options): AdapterInstall {
  const install = {
    from,
    shipped: { manifest: 'adapter-package.json', lock: 'adapter-package-lock.json' },
    to,
    hasEntries: (folder: string) => statSync(join(folder, entry), { throwIfNoEntry: false })?.isFile() === true,
    signal,
    noted,
    what: 'adapter install',
    ms,
    ci,
  }
  let running: Promise<boolean> | undefined

  return {
    entry: join(to, entry),
    async ensure() {
      if (!running && isInstalled(to, install)) return 'present'
      running ??= installPackages(install).then(() => true, () => false).finally(() => (running = undefined))
      return (await running) ? 'installed' : 'failed'
    },
  }
}
