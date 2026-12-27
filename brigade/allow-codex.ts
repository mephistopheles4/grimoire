// One request to the installed `codex app-server`, which reads and writes Codex's own settings (GRIM-818). It starts no
// session and calls no model. ./allow.mts alone uses it.

import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { VERSION } from './service/names.ts'
import { agentPath, PLATFORM } from './service/ports.ts'
import { killTree } from './service/processes.ts'
import { onLines, parse } from './service/wire.ts'

const TIMEOUT_MS = 30_000

/** The request's result, or undefined for an error, no answer or no Codex. `command` stands in for the program in tests. */
export function askCodex(home: string, method: string, params: object, command?: readonly string[]): Promise<unknown> {
  const found = agentPath('codex', import.meta.dirname)
  const [file, ...first] = command ?? ('why' in found ? [] : [found.value])
  if (file === undefined) return Promise.resolve(undefined)
  return new Promise(resolve => {
    let child: ChildProcess
    try {
      child = spawn(file, [...first, 'app-server'], { cwd: home, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, detached: PLATFORM === 'posix' })
    } catch {
      return resolve(undefined)
    }
    const finish = (result?: unknown) => {
      clearTimeout(timer)
      resolve(result)
      child.stdin?.destroy()
      if (child.pid !== undefined && child.exitCode === null) killTree(child.pid).catch(() => undefined)
    }
    const timer = setTimeout(finish, TIMEOUT_MS)
    const send = (message: object) => child.stdin?.write(`${JSON.stringify(message)}\n`)
    child.on('error', () => finish())
    child.on('exit', () => finish())
    child.stdin?.on('error', () => finish())
    onLines(child.stdout!, line => {
      const message = parse(line)
      if (message?.id === 2) return finish(message.result)
      if (message?.id !== 1) return
      if (!message.result) return finish()
      send({ method: 'initialized' })
      send({ id: 2, method, params })
    })
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'brigade', version: VERSION } } })
  })
}
