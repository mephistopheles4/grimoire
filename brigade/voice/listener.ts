// The line to Incantation's listener, which this server runs and alone holds
// (docs/spec/0023-incantation-page.md, S4.2). Heard words and lines to be spoken cross it and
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

export type Listener = {
  /** One ask, and its answer. Undefined when none came in time, or the listener ended first. */
  ask(verb: string, more?: object, patienceMs?: number): Promise<string | undefined>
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

/** Opens the mic. */
export const runListener = (home?: string): Program =>
  spawn(process.execPath, [script('listen.mjs'), 'start', 'pipe'], { cwd: workingFolder(home), env: envWithHome(home), stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })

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

export function openListener(program: Program): Listener {
  const waiting = new Map<unknown, (answer?: string) => void>()
  let last = 0
  let isOver = false
  let finish: (reason: string) => void
  const ended = new Promise<string>(done => (finish = done))
  const end = (reason: string) => {
    if (isOver) return
    isOver = true
    for (const settle of [...waiting.values()]) settle()
    finish(reason)
  }
  onLines(program.stdout, line => {
    const message = parse(line)
    if (typeof message?.ended === 'string') end(message.ended)
    else if (typeof message?.answer === 'string') waiting.get(message.id)?.(message.answer)
  })
  for (const part of [program.stdin, program.stdout]) part.on('error', () => {})
  program.on('error', () => end('gone'))
  // This comes after its output, so a last line is read first.
  program.on('close', () => end('gone'))

  return {
    ended,
    ask(verb, more = {}, patienceMs = PATIENCE_MS) {
      if (isOver) return Promise.resolve(undefined)
      return new Promise(done => {
        const id = ++last
        const settle = (answer?: string) => {
          clearTimeout(patience)
          waiting.delete(id)
          done(answer)
        }
        const patience = Number.isFinite(patienceMs) ? setTimeout(settle, patienceMs) : undefined
        waiting.set(id, settle)
        program.stdin.write(`${JSON.stringify({ id, do: verb, ...more })}\n`)
      })
    },
    close() {
      program.stdin.end()
      const force = setTimeout(() => program.kill(), KILL_MS)
      void ended.then(() => clearTimeout(force))
    },
  }
}
