// The programs the Brigade service runs (docs/spec/brigade-service/03-modules.md):
// each by its absolute path, with an argument list and no shell. And what the
// service must know of a running one to end it after a crash: that it is
// the very program a dispatch record names, not another that took its id.

import { execFile, spawn } from 'node:child_process'
import type { ChildProcess, ChildProcessWithoutNullStreams } from 'node:child_process'
import { readFileSync, readlinkSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const WINDOWS = process.platform === 'win32'
const SYSTEM = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')

/** `stderr` is the last of what it wrote to its error output, for the service log alone. */
export type Ran = { exitCode: number; stdout: string; stderr: string; isStdoutTruncated: false }
/** `env` is added to the service's own environment. A name that is undefined there is taken out of it.
 *  `maxBytes` is the most it may print, 1 MiB when it is left out, and `input` is what it reads on its input. */
export type RunOptions = { timeoutMs: number; maxBytes?: number; input?: string; cwd?: string; env?: { [name: string]: string | undefined }; signal?: AbortSignal }

/** How much of a program's error output is kept, in characters. */
const MAX_ERRORS = 4000

/** Runs one program to its end. Undefined when it did not exit by itself, ran too long or printed too much. */
export function run([program, ...args]: readonly string[], { timeoutMs, maxBytes = 1024 * 1024, input, cwd, env, signal }: RunOptions): Promise<Ran | undefined> {
  return new Promise(resolve => {
    const child = execFile(program, args, { timeout: timeoutMs, maxBuffer: maxBytes, cwd, windowsHide: true, signal, env: { ...process.env, ...env } }, (problem, stdout, stderr) => {
      const exitCode = problem ? problem.code : 0
      resolve(typeof exitCode === 'number' ? { exitCode, stdout, stderr: stderr.slice(-MAX_ERRORS), isStdoutTruncated: false } : undefined)
    })
    if (input === undefined) return
    // One that ends before it has read all of it says why by its exit code.
    child.stdin?.on('error', () => {})
    child.stdin?.end(input)
  })
}

/** Keeps the last of what a program writes to its error output. The answer puts it on a problem, for the service log (./files.ts). */
export function errorsOf({ stderr }: ChildProcess): <T>(problem: T) => T {
  let output = ''
  stderr?.setEncoding('utf8').on('data', (piece: string) => (output = (output + piece).slice(-MAX_ERRORS)))
  return problem => (problem instanceof Error && output !== '' ? Object.assign(problem, { output }) : problem)
}

/** A running program, by what the system says of it. `startedAt` is in milliseconds. */
export type Running = { pid: number; startedAt: number; program: string }

/** Whether the system says that nothing runs under this id. */
export function isGone(pid: number): boolean {
  try {
    process.kill(pid, 0)
  } catch (problem) {
    return (problem as NodeJS.ErrnoException).code === 'ESRCH'
  }
  return false
}

/** What the system says of an id: `none` when it says that nothing runs under it, which only Windows is heard to say, and undefined when it says nothing of use. */
type Said = { startedAt: number; program: string } | 'none' | undefined
type Asks = { isGone: (pid: number) => boolean; ask: (pid: number) => Said | Promise<Said> }

/** What runs under this id: `none` when nothing does, `unknown` when the system did not say. A test gives its own `system`. */
export async function runningAs(pid: number, system: Asks = { isGone, ask: askSystem }): Promise<Running | 'none' | 'unknown'> {
  if (system.isGone(pid)) return 'none'
  let said: Said
  try {
    said = await system.ask(pid)
  } catch {
    // It gave no answer.
  }
  // Not asked again after a `none`: Windows may have given the id to another program since (GRIM-751).
  if (said === 'none') return said
  if (said && Number.isSafeInteger(said.startedAt) && said.program !== '') return { pid, ...said }
  // Without facts it may have ended while the system was asked about it, which takes Windows up to a second (GRIM-454).
  return system.isGone(pid) ? 'none' : 'unknown'
}

export async function askSystem(pid: number): Promise<Said> {
  return WINDOWS ? onWindows(pid) : process.platform === 'linux' ? onLinux(pid) : elsewhere(pid)
}

async function onWindows(pid: number): Promise<Said> {
  const script = `try { $p = Get-Process -Id ${pid} -ErrorAction Stop } catch { if ($_.FullyQualifiedErrorId -like 'NoProcessFoundForGivenId,*') { 'none'; exit 0 }; exit 1 }; [Console]::OutputEncoding = [Text.Encoding]::UTF8; ([DateTimeOffset]$p.StartTime).ToUnixTimeMilliseconds(); $p.Path`
  const ran = await run([join(SYSTEM, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), '-NoProfile', '-NonInteractive', '-Command', script], { timeoutMs: 20000 })
  const [startedAt, program = ''] = ran?.exitCode === 0 ? ran.stdout.split(/\r?\n/) : []
  if (startedAt === 'none') return 'none'
  return startedAt ? { startedAt: Number(startedAt), program } : undefined
}

function onLinux(pid: number): Said {
  // The program's name, in brackets, may itself hold spaces and brackets. The start is the 20th value after it, in hundredths of a second since boot.
  const ticks = readFileSync(`/proc/${pid}/stat`, 'utf8').split(')').at(-1)?.trim().split(' ')[19]
  const boot = /^btime (\d+)$/m.exec(readFileSync('/proc/stat', 'utf8'))?.[1]
  return { startedAt: Number(boot) * 1000 + Number(ticks) * 10, program: readlinkSync(`/proc/${pid}/exe`) }
}

async function elsewhere(pid: number): Promise<Said> {
  const ran = await run(['/bin/ps', '-p', String(pid), '-o', 'lstart=', '-o', 'comm='], { timeoutMs: 5000, env: { LC_ALL: 'C' } })
  const said = /^\s*(\w+ +\w+ +\d+ +[\d:]+ +\d+) +(.+?)\s*$/.exec(ran?.stdout ?? '')
  return said ? { startedAt: Date.parse(said[1]), program: said[2] } : undefined
}

/** Some systems give the start to the second, and reckon it from a clock that may be set. */
const SAME_START_MS = 2000

const isSame = (a: Running, b: Running) => a.pid === b.pid && a.program === b.program && Math.abs(a.startedAt - b.startedAt) <= SAME_START_MS

/** Ends a program and those it started. It may still be ending when this settles. */
export async function killTree(pid: number): Promise<void> {
  if (WINDOWS) return void (await run([join(SYSTEM, 'taskkill.exe'), '/PID', String(pid), '/T', '/F'], { timeoutMs: 10000 }))
  // The service starts each one as the leader of a process group of its own.
  for (const target of [-pid, pid]) {
    try {
      process.kill(target, 'SIGKILL')
    } catch {
      // Gone already, or no leader.
    }
  }
}

/**
 * Ends the process group a program leads: the program, if it still runs, and
 * what it started. Windows has no such group.
 */
export function endGroup(pid: number): void {
  if (WINDOWS) return
  try {
    process.kill(-pid, 'SIGKILL')
  } catch {
    // It left nothing.
  }
}

const KILL_MS = 5000
const NAMELESS_MS = 1000

/** Whether the recorded program is known not to run any more. It ends nothing. */
export async function isEnded(recorded: Running): Promise<boolean> {
  const now = await runningAs(recorded.pid)
  return now === 'none' || (now !== 'unknown' && !isSame(now, recorded))
}

/**
 * Ends the recorded program, when it is what runs under its id. Any other program
 * is left alone. Answers whether the recorded one is known not to run any more.
 */
export async function endRecorded(recorded: Running): Promise<boolean> {
  let now = await runningAs(recorded.pid)
  // One that is ending already has no name on Linux for a moment (GRIM-427), so a nameless one gets a few more looks.
  for (const deadline = Date.now() + NAMELESS_MS; now === 'unknown' && Date.now() < deadline; now = await runningAs(recorded.pid)) await sleep(50)
  if (now === 'unknown') return false
  if (now === 'none' || !isSame(now, recorded)) return true
  await killTree(recorded.pid)
  for (const deadline = Date.now() + KILL_MS; Date.now() < deadline; await sleep(100)) {
    const left = await runningAs(recorded.pid)
    if (left === 'none' || (left !== 'unknown' && !isSame(left, recorded))) return true
  }
  return false
}

/** What the service does to a program it keeps running, and asks the system about one. A test gives its own, in the same process. */
export type Processes = {
  /** Starts a member's agent or a language server. Off Windows it leads a process group of its own, which `killTree` and `endGroup` end. */
  open(program: string, args: readonly string[], options: { cwd: string; env: NodeJS.ProcessEnv }): ChildProcessWithoutNullStreams
  isGone: typeof isGone
  isEnded: typeof isEnded
  runningAs(pid: number): ReturnType<typeof runningAs>
  killTree: typeof killTree
  endGroup: typeof endGroup
  endRecorded: typeof endRecorded
}

export const PROCESSES: Processes = {
  open: (program, args, { cwd, env }) => spawn(program, args, { cwd, env, stdio: 'pipe', windowsHide: true, detached: !WINDOWS }),
  isGone,
  isEnded,
  runningAs: pid => runningAs(pid),
  killTree,
  endGroup,
  endRecorded,
}
