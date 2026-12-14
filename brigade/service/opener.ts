// Starts the program that opens a link in its own app: a page of the Brigade panel or the
// Incantation page in the browser (./web.ts), and a Codex member's chat in the Codex app
// (./panel.ts). The link is the program's one argument, with no shell.
//
// The program runs by its full path and gets a fixed environment, never the service's own
// (incantation C28). A session's settings set the
// service's environment, and the link now leads to the page that holds the mic: no value
// there may choose the program that gets it. `xdg-open` is itself a shell script that picks
// its program from files under the home folder, so that home is the account's own.

import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { realpathSync } from 'node:fs'
import { userInfo } from 'node:os'
import { posix, win32 } from 'node:path'

export type OpenerOptions = {
  /** The folder the program runs in. */
  folder: string
  /** Here for the tests. */
  platform?: string
  start?: typeof spawn
  /** Here for the tests: Windows' own folder, which is otherwise read from the system. */
  windowsFolder?: string
  /** Here for the tests: the environment the service has, which is otherwise its own. */
  serviceEnv?: NodeJS.ProcessEnv
}

export type Opener = {
  platform: string
  /** Whether this system has a program that opens a link in the browser. */
  canOpen(): boolean
  /** Whether this system has an app for a Codex chat's link. Linux has no Codex app. */
  canOpenApp(): boolean
  /** Settles once the program has started, and fails when it cannot be. The problem's own text can hold the link. */
  open(link: string): Promise<void>
}

const OPENER_MS = 15 * 1000

/**
 * A link that `explorer.exe` takes only in quotes: at a comma it else cuts the link, and one with an equals sign it opens
 * not at all (measured on Windows 11, GRIM-482). Node puts none around an argument with no space. Nothing in it can end them.
 */
const NEEDS_QUOTES = /^[^"\\\s]*[,=][^"\\\s]*$/

export const MAC_OPEN = '/usr/bin/open'
export const XDG_OPEN = '/usr/bin/xdg-open'
/** The only `PATH` an opener off Windows gets. */
export const UNIX_PATH = '/usr/bin:/bin'
/**
 * What the service's environment lends an opener off Windows: where the desktop is, which no file names.
 * Each only in a local form, so a session's settings cannot send a new browser window, and the page in it,
 * to another computer's display: `DISPLAY` as `:<n>` or `:<n>.<m>`, `WAYLAND_DISPLAY` as a bare socket name
 * in the runtime folder. `XDG_CURRENT_DESKTOP` picks among programs already in `/usr/bin` alone.
 */
const DESKTOP_NAMES: ReadonlyArray<readonly [string, RegExp]> = [
  ['DISPLAY', /^:\d+(\.\d+)?$/],
  ['WAYLAND_DISPLAY', /^[\w.-]+$/],
  ['XDG_CURRENT_DESKTOP', /^[\w:.-]+$/],
]
/** The NT object manager's own name for Windows' folder: the kernel answers it, and no environment does. */
const NT_SYSTEM_ROOT = '\\\\?\\GLOBALROOT\\SystemRoot'

/** Windows' own folder, as the system has it. `SystemRoot` in the environment is the session's to set. */
export function systemFolder(): string {
  try {
    return realpathSync.native(NT_SYSTEM_ROOT)
  } catch {
    throw new Error('Windows named no folder of its own.')
  }
}

/** The environment an opener off Windows gets: none of the service's own but where the desktop is. */
export function unixEnv(env: NodeJS.ProcessEnv, account = userInfo()): NodeJS.ProcessEnv {
  const home = account.homedir
  const runtime = `/run/user/${account.uid}`
  const fixed: NodeJS.ProcessEnv = {
    PATH: UNIX_PATH,
    HOME: home,
    XDG_CONFIG_HOME: posix.join(home, '.config'),
    XDG_DATA_HOME: posix.join(home, '.local', 'share'),
    XDG_RUNTIME_DIR: runtime,
    DBUS_SESSION_BUS_ADDRESS: `unix:path=${runtime}/bus`,
  }
  for (const [name, local] of DESKTOP_NAMES) {
    const value = env[name]
    if (value !== undefined && local.test(value)) fixed[name] = value
  }
  return fixed
}

/** The environment Windows' opener gets: its own folder, read from the system, and the account's home. */
export function windowsEnv(root: string, account = userInfo()): NodeJS.ProcessEnv {
  return {
    SystemRoot: root,
    windir: root,
    SystemDrive: win32.parse(root).root.replace(/\\$/, ''),
    PATH: `${win32.join(root, 'System32')};${root}`,
    USERPROFILE: account.homedir,
  }
}

export function makeOpener({ folder, platform = process.platform, start = spawn, windowsFolder, serviceEnv = process.env }: OpenerOptions): Opener {
  /** The program and its environment, worked out at each open: nothing of the session's is kept from before. */
  function programOn(): { program: string; env: NodeJS.ProcessEnv } {
    if (platform === 'darwin') return { program: MAC_OPEN, env: unixEnv(serviceEnv) }
    if (platform === 'linux') return { program: XDG_OPEN, env: unixEnv(serviceEnv) }
    const root = windowsFolder ?? systemFolder()
    return { program: win32.join(root, 'explorer.exe'), env: windowsEnv(root) }
  }

  return {
    platform,
    canOpen: () => platform === 'win32' || platform === 'darwin' || platform === 'linux',
    canOpenApp: () => platform === 'win32' || platform === 'darwin',
    async open(link) {
      const { program, env } = programOn()
      const isQuoted = platform === 'win32' && NEEDS_QUOTES.test(link)
      const opener = start(program, [isQuoted ? `"${link}"` : link], { cwd: folder, env, stdio: 'ignore', timeout: OPENER_MS, ...(isQuoted ? { windowsVerbatimArguments: true } : {}) })
      // Windows' own exits 1 also when it worked, so a start is all there is to know.
      await once(opener, 'spawn')
      opener.on('error', () => {})
    },
  }
}
