// Starts the program that opens a link in its own app: a page of the Brigade panel in the
// browser (./web.ts), and a Codex member's chat in the Codex app (./panel.ts). The link is
// the program's one argument, with no shell.

import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { win32 } from 'node:path'

export type OpenerOptions = {
  /** The folder the program runs in. */
  folder: string
  /** Here for the tests. */
  platform?: string
  start?: typeof spawn
}

export type Opener = {
  platform: string
  /** Whether this system has such a program. Linux has no Codex app. */
  canOpen(): boolean
  /** Settles once the program has started, and fails when it cannot be. The problem's own text can hold the link. */
  open(link: string): Promise<void>
}

const OPENER_MS = 15 * 1000

/** All that the program gets of this process's environment, which can hold keys. On Windows Node adds a few more of its own, `PATH` among them. */
const VARIABLES: { [platform: string]: string[] } = {
  win32: ['SystemRoot', 'SystemDrive', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP'],
  darwin: ['HOME', 'USER', 'LOGNAME', 'TMPDIR'],
}

function programOn(platform: string): string {
  if (platform === 'darwin') return '/usr/bin/open'
  const root = process.env.SystemRoot
  if (!root) throw new Error('Windows named no folder of its own.')
  return win32.join(root, 'explorer.exe')
}

export function makeOpener({ folder, platform = process.platform, start = spawn }: OpenerOptions): Opener {
  return {
    platform,
    canOpen: () => Object.hasOwn(VARIABLES, platform),
    async open(link) {
      const env = Object.fromEntries(VARIABLES[platform].map(name => [name, process.env[name]]))
      const opener = start(programOn(platform), [link], { cwd: folder, env, stdio: 'ignore', timeout: OPENER_MS })
      // Windows' own exits 1 also when it worked, so a start is all there is to know.
      await once(opener, 'spawn')
      opener.on('error', () => {})
    },
  }
}
