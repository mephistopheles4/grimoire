// The line to Incantation's listener, which this server runs and alone holds
// (docs/spec/incantation/03-modules.md). Heard words and lines to be spoken cross it and
// nothing else: no file, no command line and no log.

import { spawn } from 'node:child_process'
import type { EventEmitter } from 'node:events'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import { onLines, parse } from '../service/wire.ts'

/** A started listener: a child process, as far as this file uses one. */
export type Program = EventEmitter & { stdin: Writable; stdout: Readable; kill(): unknown }

/** The phone pipe of a listener this server holds, as its first line gives it (docs/spec/incantation/03-modules.md). */
export type PhoneAt = { pipe: string; token: string; pipe_version: number; page: number; room: number }

/** One delivery: its text, and its speaker's tag, null for the PC's mic (docs/spec/incantation/03-modules.md). */
export type Delivery = { answer: string; tag: string | null }

/** What passes between the owner and a joined chat of a voice room, for the page alone: a turn for that chat, one it did not get after all, or a line it says. */
export type JoinedWords = { turn: { to: string; text: string; tag: string | null; isHanded: boolean } } | { lost: { text: string; tag: string | null } } | { line: { who: string; text: string } }

export type Listener = {
  /** One ask, and its answer. Undefined when none came in time, or the listener ended first. */
  ask(verb: string, more?: object, patienceMs?: number): Promise<string | undefined>
  /** The next delivery, with its speaker's tag. Undefined when none came in time, or the listener ended first. */
  wait(patienceMs?: number): Promise<Delivery | undefined>
  /** The phone pipe's address and token, for this server alone; undefined when it has none. */
  phone: Promise<PhoneAt | undefined>
  /** Hands `take` each turn for a joined chat, each one it did not get and each line of its, in order with the deliveries. */
  onJoined(take: (words: JoinedWords) => void): void
  /** Why it ended, once it has. */
  ended: Promise<string>
  /** Closes its input, which ends it, and ends it by force when that does not. */
  close(): void
}

/** The folder of the skill whose scripts this server runs. */
export const SKILL = join(import.meta.dirname, '..', '..', 'skills', 'incantation')
const script = (name: string) => join(SKILL, 'scripts', name)

/** Where the scripts run, and not where the app was started: the folder of Incantation's state, or the home folder while there is none. */
function workingFolder(home = homedir()): string {
  const state = join(home, '.grimoire', 'incantation')
  return existsSync(state) ? state : home
}

const PATIENCE_MS = 5000
const GUARD_MS = 10_000
const KILL_MS = 3000

const envWithHome = (home?: string) => (home ? { ...process.env, HOME: home, USERPROFILE: home } : process.env)

/** The listener's arguments: held by this server, with the phone pipe, whose token only this server gets (docs/spec/incantation/03-modules.md). */
export const LISTEN_ARGS = ['start', 'pipe', 'phone']

/** Opens the mic. */
export const runListener = (home?: string, run: typeof spawn = spawn): Program =>
  run(process.execPath, [script('listen.mjs'), ...LISTEN_ARGS], { cwd: workingFolder(home), env: envWithHome(home), stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })

/** The setup check: `ok`, or the one line that says what is missing. */
export function runGuard(home?: string): Promise<string> {
  return new Promise(done => {
    const child = spawn(process.execPath, [script('guard.mjs')], { cwd: workingFolder(home), env: envWithHome(home), stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, timeout: GUARD_MS })
    let out = ''
    child.stdout.setEncoding('utf8').on('data', chunk => (out += chunk))
    const end = () => done(/^(ok|guard: .{1,400})\n?$/.test(out) ? out.trim() : 'guard: the check could not be run.')
    child.on('error', end)
    child.on('close', end)
  })
}

const isPhoneAt = (at: unknown): at is PhoneAt => {
  const given = at as { [key: string]: unknown } | null
  return (
    typeof given === 'object' && given !== null && typeof given.pipe === 'string' && typeof given.token === 'string' && /^[0-9a-f]{64}$/.test(given.token) &&
    Number.isInteger(given.pipe_version) && Number.isInteger(given.page) && Number.isInteger(given.room)
  )
}

const isText = (value: unknown): value is string => typeof value === 'string'

function joinedWords(given: unknown): JoinedWords | undefined {
  const { turn, lost, line } = (given ?? {}) as { turn?: { [key: string]: unknown }; lost?: { [key: string]: unknown }; line?: { [key: string]: unknown } }
  if (turn && isText(turn.to) && isText(turn.text) && (turn.tag === null || isText(turn.tag))) return { turn: { to: turn.to, text: turn.text, tag: turn.tag, isHanded: turn.isHanded === true } }
  if (lost && isText(lost.text) && (lost.tag === null || isText(lost.tag))) return { lost: { text: lost.text, tag: lost.tag } }
  if (line && isText(line.who) && isText(line.text)) return { line: { who: line.who, text: line.text } }
  return undefined
}

export function openListener(program: Program): Listener {
  let takeJoined: (words: JoinedWords) => void = () => {}
  const waiting = new Map<unknown, (answer?: Delivery) => void>()
  let last = 0
  let isOver = false
  let finish: (reason: string) => void
  const ended = new Promise<string>(done => (finish = done))
  let setPhone: (at: PhoneAt | undefined) => void
  const phone = new Promise<PhoneAt | undefined>(done => (setPhone = done))
  const end = (reason: string) => {
    if (isOver) return
    isOver = true
    setPhone(undefined)
    for (const settle of [...waiting.values()]) settle()
    finish(reason)
  }
  onLines(program.stdout, line => {
    const message = parse(line)
    // Only the first line may be the pipe's: one after an answer is none (docs/spec/incantation/03-modules.md).
    if (message && Object.hasOwn(message, 'phone')) return setPhone(isPhoneAt(message.phone) ? { ...message.phone } : undefined)
    setPhone(undefined)
    const words = joinedWords(message?.joined)
    if (words) return takeJoined(words)
    if (typeof message?.ended === 'string') end(message.ended)
    else if (typeof message?.answer === 'string') waiting.get(message.id)?.({ answer: message.answer, tag: typeof message.tag === 'string' ? message.tag : null })
  })
  for (const part of [program.stdin, program.stdout]) part.on('error', () => {})
  program.on('error', () => end('gone'))
  // This comes after its output, so a last line is read first.
  program.on('close', () => end('gone'))

  const send = (verb: string, more: object, patienceMs: number): Promise<Delivery | undefined> => {
    if (isOver) return Promise.resolve(undefined)
    return new Promise(done => {
      const id = ++last
      const settle = (answer?: Delivery) => {
        clearTimeout(patience)
        waiting.delete(id)
        done(answer)
      }
      const patience = Number.isFinite(patienceMs) ? setTimeout(settle, patienceMs) : undefined
      waiting.set(id, settle)
      program.stdin.write(`${JSON.stringify({ id, do: verb, ...more })}\n`)
    })
  }

  return {
    onJoined: take => void (takeJoined = take),
    ended,
    phone,
    ask: async (verb, more = {}, patienceMs = PATIENCE_MS) => (await send(verb, more, patienceMs))?.answer,
    wait: (patienceMs = Infinity) => send('wait', {}, patienceMs),
    close() {
      program.stdin.end()
      const force = setTimeout(() => program.kill(), KILL_MS)
      // A listener that still runs keeps this process open, so the force comes all the same.
      force.unref()
      void ended.then(() => clearTimeout(force))
    },
  }
}
