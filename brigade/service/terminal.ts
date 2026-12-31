// "Open in terminal" (GRIM-427; docs/adr/0094): the owner takes a member's session into a terminal window of their own,
// and the Brigade service takes it back when that program ends. At no moment do two programs run one session.
//
// Two halves lie here. `readTerminals` and `writeTerminals` keep, in terminals.json in the service's folder, which members the owner has in a
// terminal: the dispatch record on disk says `stopped` meanwhile, since an older copy would drop a record of another shape.
// `runHolder` is the small program that runs in the window: it claims its one-time ticket over the service's pipe, and
// only then does the service end the member's own program and tell it what to run. The window of a new head chef
// (./new-lead.ts) has the same holder, with no member to end or to take back.

import { spawn } from 'node:child_process'
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { count, shape } from './files.ts'
import { isCarriedMember } from './hand-over.ts'
import type { CarriedMember } from './hand-over.ts'
import type { Place } from './names.ts'
import { commandFile } from './opener.ts'
import type { Running } from './processes.ts'
import { isGuestName } from '../messages.ts'
import { TERMINAL_SAYS } from './words.ts'

/** What a harness runs in the owner's terminal. The environment is in memory and on the service's own pipe alone, and in no file. */
export type TerminalRun = { program: string; args: string[]; cwd: string; env: NodeJS.ProcessEnv }

/** How long a ticket is good for, and how long a press waits for its window before it answers with the command. */
export const TICKET_MS = 10 * 60 * 1000
export const WINDOW_MS = 20 * 1000

/**
 * A member the owner has in a terminal, as terminals.json keeps it. `member` has its held messages and its pause, as the
 * hand-over file would, the owner's messages as marks and never as text. With no `child` the harness's process is not known.
 */
export type KeptTerminal = { member: CarriedMember; openedAt: number; was: 'live' | 'stopped'; /** Who joined the phone room and opened it. */ guest?: string; holder?: Running; child?: Running }

const TERMINALS_SHAPE = 1
const isProcess = shape({ pid: v => count(v) && (v as number) > 1, startedAt: count, program: v => typeof v === 'string' })
const isFile = shape({
  shape: v => v === TERMINALS_SHAPE,
  terminals: v =>
    Array.isArray(v) &&
    v.every(shape({ member: isCarriedMember, openedAt: count, was: v => v === 'live' || v === 'stopped', 'guest?': isGuestName, 'holder?': isProcess, 'child?': isProcess })) &&
    new Set(v.map(one => one.member.id)).size === v.length,
})

const fileOf = (folder: string) => join(folder, 'terminals.json')

/** What an earlier service kept: none when there is no file, and `unusable` for one that cannot be read or has another shape. */
export function readTerminals(folder: string): KeptTerminal[] | 'unusable' {
  let kept: unknown
  try {
    kept = JSON.parse(readFileSync(fileOf(folder), 'utf8'))
  } catch (problem) {
    return (problem as NodeJS.ErrnoException).code === 'ENOENT' ? [] : 'unusable'
  }
  return isFile(kept) ? (kept as { terminals: KeptTerminal[] }).terminals : 'unusable'
}

/** Writes the file, whole or not at all, and removes it once no member is in a terminal. Whether it was done. */
export function writeTerminals(folder: string, terminals: readonly KeptTerminal[]): boolean {
  const writing = join(folder, 'terminals.writing.json')
  try {
    if (terminals.length === 0) rmSync(fileOf(folder), { force: true })
    else {
      writeFileSync(writing, JSON.stringify({ shape: TERMINALS_SHAPE, terminals }), { mode: 0o600 })
      renameSync(writing, fileOf(folder))
    }
    return true
  } catch {
    rmSync(writing, { force: true })
    return false
  }
}

// --- the service's side of a holder's connection ---

/** What the service writes to a holder. */
export type ToHolder =
  /** The ticket was taken, and the member's program is being ended. `isRemote`: its way back starts Remote Control. */
  | { brigade: 'waits'; name: string; isRemote?: boolean }
  | { brigade: 'refused'; message: string }
  /** `isMember`: the service takes the session back when this ends. */
  | ({ brigade: 'run'; name: string; isMember: boolean } & TerminalRun)
  /** The harness's process is kept, so the holder may leave it to run. */
  | { brigade: 'kept' }
  /** The owner takes the member back. */
  | { brigade: 'end' }

export type HolderLink = { tell(line: ToHolder): void; isOpen(): boolean }
/** What a claimed ticket's connection reports from then on. */
export type HolderEnd = { started(pid: unknown): void; ended(): void; left(): void }

// --- the holder ---

/** A harness that ends with an error this soon leaves its window open, so that its words can be read. */
const EARLY_MS = 5 * 1000

/** What a terminal sets for the programs in it: the holder's own, never the service's. */
const OF_A_TERMINAL = /^(TERM|COLORTERM|TERM_PROGRAM|TERM_PROGRAM_VERSION|TERM_SESSION_ID|TERMINFO|TERMINFO_DIRS|VTE_VERSION|COLORFGBG|WT_SESSION|WT_PROFILE_ID|KITTY_\w+|KONSOLE_\w+|WINDOWID|COLUMNS|LINES)$/i

/** The harness's environment: the member's, with what this terminal set in place of what the service's own had. */
export function terminalEnv(member: NodeJS.ProcessEnv, own: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const pick = (env: NodeJS.ProcessEnv, isOfTerminal: boolean) => Object.fromEntries(Object.entries(env).filter(([name]) => OF_A_TERMINAL.test(name) === isOfTerminal))
  return { ...pick(member, false), ...pick(own, true) }
}

/** Waits for one key, or for the end of the input. */
function anyKey(): Promise<void> {
  return new Promise(resolve => {
    const { stdin } = process
    if (stdin.isTTY) stdin.setRawMode(true)
    stdin.once('data', () => resolve())
    stdin.once('end', () => resolve())
    stdin.resume()
  })
}

/** `main.ts terminal <ticket>`: what runs in the window. It settles once the window may close. */
export async function runHolder(ticket: string, place: Place): Promise<void> {
  const say = (text: string) => void process.stdout.write(`${text}\n`)
  // Ctrl+C reaches every program of the window, and is for the harness alone. A closed window ends the harness, whose end ends this.
  for (const signal of ['SIGINT', 'SIGBREAK', 'SIGHUP'] as const) process.on(signal, () => {})

  const socket = net.connect(place.address)
  const write = (line: object) => void (socket.destroyed || socket.write(`${JSON.stringify(line)}\n`))
  let child: ReturnType<typeof spawn> | undefined
  let isKept = false
  /** Why the window has something to read once this is over. */
  let shown: string | undefined
  let isOver = false

  await new Promise<void>(resolve => {
    const over = (why?: string) => {
      isOver = true
      shown = why
      resolve()
    }
    const run = ({ program, args, cwd, env, isMember }: TerminalRun & { isMember: boolean }) => {
      const began = Date.now()
      const started = spawn(program, args, { cwd, env: terminalEnv(env, process.env), stdio: 'inherit' })
      child = started
      started.on('spawn', () => write({ brigade: 'started', pid: started.pid }))
      started.on('error', () => started.pid === undefined && (write({ brigade: 'ended' }), over(TERMINAL_SAYS.notStarted(isMember))))
      started.on('exit', (code, signal) => {
        write({ brigade: 'ended' })
        over(code !== 0 && signal === null && Date.now() - began < EARLY_MS ? TERMINAL_SAYS.early(code, isMember) : undefined)
      })
    }
    const onLine = (line: string) => {
      const told = JSON.parse(line) as ToHolder
      if (told.brigade === 'waits') say(told.isRemote ? `${TERMINAL_SAYS.waits(told.name)}\n${TERMINAL_SAYS.remote}` : TERMINAL_SAYS.waits(told.name))
      else if (told.brigade === 'refused') over(told.message)
      else if (told.brigade === 'run') run(told)
      else if (told.brigade === 'kept') isKept = true
      else if (told.brigade === 'end') child?.kill()
    }
    socket.on('error', () => {})
    socket.on('connect', () => {
      write({ brigade: 'terminal', ticket, pid: process.pid })
      // macOS' own file for this window, which holds the ticket.
      rmSync(commandFile(place.folder, ticket), { force: true })
    })
    createInterface({ input: socket }).on('line', line => {
      if (!isOver) onLine(line)
    })
    socket.on('close', () => {
      if (isOver || isKept) return
      // Nobody knows of the harness, so it must not go on: the member could be opened beside it.
      if (child) child.kill('SIGKILL')
      else over(TERMINAL_SAYS.noService)
    })
  })
  socket.end()
  if (shown === undefined) return
  say(`\n${shown}\n${TERMINAL_SAYS.anyKey}`)
  await anyKey()
}
