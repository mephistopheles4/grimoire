// Starts the Brigade service apart from the app that asks for it (docs/spec/brigade-service/03-modules.md, ADR 0083).
// On Windows an app can hold what it starts in a job and end all of it at once, the
// service too. So there the system's own process service (WMI) starts it, in no app's job. The whole environment,
// secrets in it included, crosses on standard input alone, and no part of it may reach a command line, a file or a log.

import { spawn } from 'node:child_process'
import net from 'node:net'
import { join } from 'node:path'
import { CLOCK } from './clock.ts'
import type { Clock } from './clock.ts'
import { openFiles } from './files.ts'

export type Target = { main: string; folder: string; address: string }
/** Here for the tests. The defaults are the real ones. `run` starts a program. */
export type ApartOptions = { limitMs?: number; shell?: string; args?: readonly string[]; env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform; clock?: Clock; run?: typeof spawn }
/** `why` is there when Windows was asked and the service started as a plain child: PowerShell's exit code, or a word. */
export type Started = { isApart: boolean; why?: string }

/** This stays under the 10 seconds a shim gives a launcher (LAUNCHER_MS in ./shim.ts). After that the shim starts its own copy, which may be an older one. */
const LIMIT_MS = 3000
const RETRY_MS = 50
/** What `service.log` says when the service did not start apart. */
const FELL_BACK = 'started inside its app'

const POWERSHELL = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')

// .NET objects alone take the input, never a cmdlet's parameter or the pipeline, which PowerShell's module logging can
// record. And no JSON: a failed ConvertFrom-Json writes its input to a Windows event log.
/** A constant. Exits 201 for an input that was cut off, 202 for any error, and otherwise with Windows' own answer. */
export const SCRIPT = [
  'try {',
  "$ErrorActionPreference = 'Stop'",
  '$reader = [IO.StreamReader]::new([Console]::OpenStandardInput(), [Text.UTF8Encoding]::new($false))',
  '$parts = $reader.ReadToEnd().Split([char]0)',
  "if ($parts[-1] -cne 'end') { exit 201 }",
  "$startup = [Management.ManagementClass]::new('Win32_ProcessStartup').CreateInstance()",
  "$startup['ShowWindow'] = [uint16]0",
  // No console.
  "$startup['CreateFlags'] = [uint32]8",
  "$startup['EnvironmentVariables'] = [string[]]$parts[2..($parts.Length - 2)]",
  "$process = [Management.ManagementClass]::new('Win32_Process')",
  "$call = $process.GetMethodParameters('Create')",
  "$call['CommandLine'] = $parts[0]",
  "$call['CurrentDirectory'] = $parts[1]",
  "$call['ProcessStartupInformation'] = $startup",
  "exit [int]$process.InvokeMethod('Create', $call, $null)['ReturnValue']",
  '} catch { exit 202 }',
].join('\n')

const ARGS = ['-NoProfile', '-NonInteractive', '-Command', SCRIPT]

/** A part of a Windows command line. None can hold a quote. A backslash before the closing one is doubled, or it would escape it. */
const quoted = (part: string) => `"${part.replace(/\\+$/, '$&$&')}"`

const commandOf = ({ main, folder, address }: Target) => [process.execPath, main, 'service', folder, address]

function startAsChild(target: Target, env: NodeJS.ProcessEnv, run: typeof spawn): void {
  const [program, ...args] = commandOf(target)
  const child = run(program, args, { cwd: target.folder, env, detached: true, stdio: 'ignore', windowsHide: true })
  child.on('error', () => {})
  child.unref()
}

/** Whether something answers on the address. */
const answers = (address: string) =>
  new Promise<boolean>(resolve => {
    const socket = net.connect(address)
    const settle = (isThere: boolean) => {
      socket.destroy()
      resolve(isThere)
    }
    socket.on('connect', () => settle(true))
    socket.on('error', () => settle(false))
  })

/** Asks Windows to start the service. Undefined once its address answers, and otherwise why it did not start. */
async function askWindows(target: Target, { limitMs, shell, args, env, clock, run }: Required<Omit<ApartOptions, 'platform'>>): Promise<string | undefined> {
  const deadline = clock.now() + limitMs
  const child = run(shell, args, { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] })
  const exit = new Promise<string>(resolve => {
    child.on('error', () => resolve('error'))
    child.on('exit', code => resolve(code === null ? 'error' : String(code)))
  })
  // PowerShell may exit before it reads its input. Its exit code or the deadline decides.
  child.stdin.on('error', () => {})
  const variables = Object.entries(env).flatMap(([name, value]) => (value === undefined ? [] : [`${name}=${value}`]))
  child.stdin.end([commandOf(target).map(quoted).join(' '), target.folder, ...variables, 'end'].join('\0'))

  const code = await Promise.race([exit, clock.sleep(limitMs, 'timeout', { ref: false })])
  if (code === 'timeout') child.kill()
  if (code !== '0') return code
  for (; clock.now() < deadline; await clock.sleep(RETRY_MS)) if (await answers(target.address)) return undefined
  return 'no answer'
}

/** Starts `node <main> service <folder> <address>`, and settles once that is done. It never throws. */
export async function startApart(target: Target, { limitMs = LIMIT_MS, shell = POWERSHELL, args = ARGS, env = process.env, platform = process.platform, clock = CLOCK, run = spawn }: ApartOptions = {}): Promise<Started> {
  let why: string | undefined
  if (platform === 'win32') {
    why = await askWindows(target, { limitMs, shell, args, env, clock, run }).catch(() => 'error')
    if (why === undefined) return { isApart: true }
  }
  try {
    startAsChild(target, env, run)
    if (why !== undefined) openFiles(target.folder).error(FELL_BACK, new Error(why))
  } catch {
    // Nothing is left to try. The shim says that no service started.
  }
  return { isApart: false, why }
}
