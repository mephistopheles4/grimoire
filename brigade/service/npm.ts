// How the Brigade service runs npm (docs/spec/0017-brigade-service.md, S6.6): the
// JavaScript file of the npm that came with its own Node, with no shell.

import { execFile } from 'node:child_process'
import { statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { envFor } from './claude.ts'

/** npm's entry file, where Node's own packages put it: beside `node` on Windows, under `lib` elsewhere. */
function npmEntry(): string | undefined {
  const bin = dirname(process.execPath)
  return [bin, join(bin, '..', 'lib')]
    .map(folder => join(folder, 'node_modules', 'npm', 'bin', 'npm-cli.js'))
    .find(path => statSync(path, { throwIfNoEntry: false })?.isFile())
}

// The environment and the owner's npm settings hold, the registry among them, but not
// for where the packages go, how they are saved, whether their scripts run and whether
// anything is installed at all. A global install can be asked for by two settings, and
// one flag does not undo both. Saved as anything but `prod`, a package can be one that
// the settings say to leave out.
const FLAGS = ['--no-dry-run', '--no-package-lock-only', '--no-usage', '--no-global', '--location=project', '--save', '--save-prod', '--ignore-scripts', '--no-audit', '--no-fund', '--no-update-notifier', '--loglevel=error', '--no-color']

/** How a run of npm ended. `stopped`: by the time limit or from outside, so a package may be half there. */
export type NpmEnd = { end: 'done' | 'noNpm' } | { end: 'failed' | 'stopped'; problem: Error }

/** Installs packages into a folder's `node_modules`. The signal ends npm at once. */
export function npmInstall(folder: string, packages: string[], timeout: number, signal: AbortSignal): Promise<NpmEnd> {
  const entry = npmEntry()
  if (!entry) return Promise.resolve({ end: 'noNpm' })
  return new Promise(resolve => {
    const options = { cwd: folder, env: { ...process.env, ...envFor() }, timeout, killSignal: 'SIGKILL', windowsHide: true } as const
    const npm = execFile(process.execPath, [entry, 'install', '--prefix', folder, ...FLAGS, ...packages], options, (problem, _, errors) => {
      signal.removeEventListener('abort', kill)
      if (!problem) resolve({ end: 'done' })
      // On Windows a program ended from outside has an exit code too. npm says why when it fails
      // by itself; other text can be a warning of Node's.
      else resolve({ end: typeof problem.code === 'number' && /^npm error/m.test(errors) ? 'failed' : 'stopped', problem })
    })
    const kill = () => void npm.kill('SIGKILL')
    signal.addEventListener('abort', kill)
  })
}
