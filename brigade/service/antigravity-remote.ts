// Antigravity's Remote Control, which lets the owner open and answer their sessions in a
// browser (GRIM-449). The service turns it on, until the owner logs out of the computer,
// through `agy`'s own commands (ADR 0073), and never turns it off.

import type { Noted } from './files.ts'
import { programPath } from './ports.ts'
import { run } from './processes.ts'
import type { RunOptions } from './processes.ts'

const STATUS_MS = 10000
const START_MS = 15000
/** What `status` says when it is off. Any other answer it exits 0 with is read as on. */
const OFF = 'not registered'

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

/** Turns Remote Control on where it is off, and answers whether it is on. It never throws. */
export type RemoteControl = () => Promise<boolean>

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
    const ran = await runs([...agy, 'remote-control', ...args], { cwd: folder, timeoutMs, env: { ...env(), AGY_CLI_DISABLE_AUTO_UPDATE: 'true' } }).catch(() => undefined)
    return ran?.exitCode === 0 ? ran.stdout : undefined
  }

  // The log gets these words alone: `status` can print the signed-in email.
  async function check(): Promise<'started' | 'already on' | 'no program' | 'status failed' | 'start failed'> {
    const agy = program()
    if (!agy) return 'no program'
    const status = await ask(agy, ['status'], STATUS_MS)
    if (status === undefined) return 'status failed'
    if (!status.includes(OFF)) return 'already on'
    return (await ask(agy, ['start', '--session'], START_MS)) === undefined ? 'start failed' : 'started'
  }

  return () =>
    (checking ??= check()
      .then(end => {
        noted({ what: 'antigravity remote control', end })
        return end === 'started' || end === 'already on'
      })
      .catch(() => false)
      .finally(() => (checking = undefined)))
}
