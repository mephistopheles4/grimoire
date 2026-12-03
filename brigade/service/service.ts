// The Brigade service: one process per user, which answers every shim on one
// pipe (docs/spec/0017-brigade-service.md, S3). It exits when it has had no
// member and no connection for a while, and restarts for a newer shim as soon as
// it holds no member.

import { mkdirSync, openSync, closeSync, rmSync, statSync } from 'node:fs'
import net from 'node:net'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Place } from './names.ts'
import { answer } from './tools.ts'
import { onLines, parse, send } from './wire.ts'

export type Ended = 'idle' | 'restart' | 'closed'

export type Service = {
  /** Why the service ended, once the pipe is free again. */
  done: Promise<Ended>
  /** To call when a member starts or ends. */
  membersChanged(): void
  close(): Promise<Ended>
}

export type ServiceOptions = {
  place: Place
  version: string
  idleExitMs: number
  /** How many members live now. None can yet. */
  live?: () => number
}

/** How long a connection gets to end by itself when the service ends. */
const GOODBYE_MS = 1000

/** Starts the service, or answers null when another one holds the pipe. */
export async function startService({ place, version, idleExitMs, live = () => 0 }: ServiceOptions): Promise<Service | null> {
  const connections = new Set<net.Socket>()
  let restartWanted = false
  let ending = false
  let idle: NodeJS.Timeout | undefined
  let finish: (why: Ended) => void
  const done = new Promise<Ended>(resolve => (finish = resolve))

  const server = net.createServer(socket => {
    connections.add(socket)
    endOrWait()
    socket.on('error', () => {})
    socket.on('close', () => {
      connections.delete(socket)
      endOrWait()
    })
    let greeted = false
    onLines(socket, line => {
      if (ending) return
      const message = parse(line)
      if (!greeted) {
        if (message?.brigade !== 'hello') return void socket.destroy()
        greeted = true
        send(socket, { brigade: 'welcome', version })
      } else if (message?.brigade === 'restart') {
        restartWanted = true
        if (live() > 0) send(socket, { brigade: 'waits' })
        endOrWait()
      } else {
        const reply = answer(message, { version, restartWaits: restartWanted })
        if (reply) send(socket, reply)
      }
    })
  })

  // Looks again at whether the service should go on: after each connection that
  // came or went, each member that did, and each restart asked for.
  function endOrWait(): void {
    if (ending) return
    if (restartWanted && live() === 0) return end('restart')
    if (connections.size > 0 || live() > 0) {
      clearTimeout(idle)
      idle = undefined
    } else {
      idle ??= setTimeout(() => end('idle'), idleExitMs)
    }
  }

  function end(why: Ended): void {
    if (ending) return
    ending = true
    clearTimeout(idle)
    server.close(() => finish(why))
    for (const socket of connections) {
      if (why === 'restart') send(socket, { brigade: 'bye' })
      socket.end()
    }
    setTimeout(() => connections.forEach(socket => socket.destroy()), GOODBYE_MS).unref()
  }

  mkdirSync(place.folder, { recursive: true })
  if (!(await takePipe(server, place))) return null
  server.on('error', () => {})
  endOrWait()
  return {
    done,
    membersChanged: endOrWait,
    close: () => {
      end('closed')
      return done
    },
  }
}

const listen = (server: net.Server, address: string) =>
  new Promise<boolean>(resolve => {
    const failed = () => resolve(false)
    server.once('error', failed)
    server.listen(address, () => {
      server.off('error', failed)
      resolve(true)
    })
  })

const isAnswered = (address: string) =>
  new Promise<boolean>(resolve => {
    const socket = net.connect(address, () => {
      socket.destroy()
      resolve(true)
    })
    socket.on('error', () => resolve(false))
  })

/** A lock older than this was left by a process that died holding it. */
const STALE_LOCK_MS = 10000

// Windows lets one process make the first instance of a pipe, so listening is
// the whole race there. It fails too while a service that is ending still has a
// connection, which is worth a short wait. Elsewhere the pipe is a file that outlives a killed
// service, so a starting service may have to remove it, and only one at a time
// may look and remove: two at once could each remove the other's.
async function takePipe(server: net.Server, { folder, address }: Place): Promise<boolean> {
  if (process.platform === 'win32') {
    for (const deadline = Date.now() + GOODBYE_MS * 2; Date.now() < deadline; await sleep(50)) {
      if (await listen(server, address)) return true
      if (await isAnswered(address)) return false
    }
    return false
  }
  const lock = join(folder, 'service.lock')
  for (const deadline = Date.now() + STALE_LOCK_MS * 2; Date.now() < deadline; await sleep(50)) {
    try {
      closeSync(openSync(lock, 'wx'))
    } catch {
      const made = statSync(lock, { throwIfNoEntry: false })?.mtimeMs
      if (made !== undefined && Date.now() - made > STALE_LOCK_MS) rmSync(lock, { force: true })
      continue
    }
    try {
      if (await isAnswered(address)) return false
      rmSync(address, { force: true })
      return await listen(server, address)
    } finally {
      rmSync(lock, { force: true })
    }
  }
  return false
}
