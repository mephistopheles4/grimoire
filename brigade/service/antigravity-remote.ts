// Antigravity's Remote Control, which lets the owner open and answer their sessions in a
// browser (GRIM-449). The service turns it on, until the owner logs out of the computer,
// through `agy`'s own commands (ADR 0073), and never turns it off.

import type { Noted } from './files.ts'
import { programPath } from './ports.ts'
import { run } from './processes.ts'
import type { RunOptions } from './processes.ts'

const STATUS_MS = 10000
const START_MS = 15000
// What `agy server status` says. `agy remote-control status` says `not registered` while it runs, so it is not asked.
const RUNNING = /^Status:\s*running\b/m
const REMOTE_MODE = /^Mode:\s*remote-control\b/m
const INACTIVE = /^Status:\s*inactive\b/m

export type RemoteControlOptions = {
  /** The service's data folder, which the commands run in. */
  folder: string
  /** Changes to the service's environment for the commands, read at each check: an undefined name is taken out. */
  env(): RunOptions['env']
  noted(line: Noted): void
  /** A stand-in for `agy`, for a test. So is `runs`. */
  command?: readonly string[]
  runs?: typeof run
}

/**
 * Turns Remote Control on where it is off, and answers whether it is on. It never throws. `clear` runs before a
 * start alone: it closes the conversations the start would resume, and answers false when one stays open.
 */
export type RemoteControl = (clear?: () => Promise<boolean>) => Promise<boolean>

export function antigravityRemote({ folder, env, noted, command, runs = run }: RemoteControlOptions): RemoteControl {
  /** The check under way, which every call meanwhile shares. */
  let checking: Promise<boolean> | undefined

  function program(): readonly string[] | undefined {
    if (command) return command
    const found = programPath('agy', folder)
    return 'why' in found ? undefined : [found.value]
  }

  /** One command's output, or undefined when it failed. */
  async function ask(agy: readonly string[], args: readonly string[], timeoutMs: number): Promise<string | undefined> {
    const ran = await runs([...agy, ...args], { cwd: folder, timeoutMs, env: { ...env(), AGY_CLI_DISABLE_AUTO_UPDATE: 'true' } }).catch(() => undefined)
    return ran?.exitCode === 0 ? ran.stdout : undefined
  }

  // The log gets these words alone: `status` can print the signed-in email.
  async function check(clear?: () => Promise<boolean>): Promise<'started' | 'already on' | 'no program' | 'status failed' | 'clear failed' | 'start failed'> {
    const agy = program()
    if (!agy) return 'no program'
    const status = await ask(agy, ['server', 'status'], STATUS_MS)
    if (status !== undefined && RUNNING.test(status) && REMOTE_MODE.test(status)) return 'already on'
    // Any answer but these two is no answer: nothing is started.
    if (status === undefined || !INACTIVE.test(status)) return 'status failed'
    if (clear && !(await clear())) return 'clear failed'
    return (await ask(agy, ['remote-control', 'start', '--session'], START_MS)) === undefined ? 'start failed' : 'started'
  }

  return clear =>
    (checking ??= check(clear)
      .then(end => {
        noted({ what: 'antigravity remote control', end })
        return end === 'started' || end === 'already on'
      })
      .catch(() => false)
      .finally(() => (checking = undefined)))
}
