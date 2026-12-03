// How the Brigade service runs npm (docs/spec/0017-brigade-service.md, S6.6): the
// JavaScript file of the npm that came with its own Node, with no shell.

import { execFile } from 'node:child_process'
import { statSync } from 'node:fs'
import { dirname, join } from 'node:path'

/** npm's entry file, where Node's own packages put it: beside `node` on Windows, under `lib` elsewhere. */
function npmEntry(): string | undefined {
  const bin = dirname(process.execPath)
  return [bin, join(bin, '..', 'lib')]
    .map(folder => join(folder, 'node_modules', 'npm', 'bin', 'npm-cli.js'))
    .find(path => statSync(path, { throwIfNoEntry: false })?.isFile())
}

// The first three hold whatever the environment and the owner's npm settings say:
// where the packages go, and that no package's script runs.
const FLAGS = ['--location=project', '--save', '--ignore-scripts', '--no-audit', '--no-fund', '--no-update-notifier', '--loglevel=error']

/** How a run of npm ended. `stopped`: in the middle, so a package may be half there. */
export type NpmEnd = { end: 'done' | 'noNpm' } | { end: 'failed' | 'stopped'; errors: string }

/** Installs packages into a folder's `node_modules`. */
export function npmInstall(folder: string, packages: string[], timeout: number): Promise<NpmEnd> {
  const entry = npmEntry()
  if (!entry) return Promise.resolve({ end: 'noNpm' })
  return new Promise(resolve => {
    execFile(process.execPath, [entry, 'install', '--prefix', folder, ...FLAGS, ...packages], { cwd: folder, timeout, killSignal: 'SIGKILL', windowsHide: true }, (problem, _, errors) => {
      if (!problem) resolve({ end: 'done' })
      else resolve({ end: typeof problem.code === 'number' ? 'failed' : 'stopped', errors: errors || problem.message })
    })
  })
}
