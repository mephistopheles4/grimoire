// The service's end of the phone pipe, version 2 (docs/spec/incantation/03-modules.md,
// revision 15): each phone's samples up to the listener, under the number this end gives it, and the
// listener's lines down to them. The listener makes the pipe and writes its name, token and pipe version to
// `run/phone` in its run folder; this joins it when a phone or the PC's page needs it, and sends the token
// first, then `v` with its own pipe version. Sound passes through memory only.
//
// Every joined phone that presses for its mic opens it here as `o`, beside the others, up to 6 (S8.3), and
// takes nothing from any device; the PC's page is the PC's own mic, with `g`/`l` and samples under number 0
// (incantation C28 as revision 15 changed it). Every line, stop and voice the listener sends goes to every phone
// with an open socket, `/socket` or `/listen`, a voice never to the phone it came from (S8.7).
//
// Each message is a type byte, a 4-byte length (big-endian) and its bytes, as skills/incantation/scripts/phone.mjs reads them.

import { createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { connect } from 'node:net'
import type { Socket } from 'node:net'
import { join } from 'node:path'
import { readMic } from './mic.ts'

/** What the listener sends down: a line to play, one to stop, a line's level (GRIM-429 S6.1), or a speaker's voice frame under its pipe number (0 the PC's mic). `m` (muted) and `d` (dropped) go to their own callbacks. */
export type Down = { wav: Buffer; line: number } | { stop: number } | { level: number; db: number; ms: number } | { voice: Buffer; speaker: number }

/** The text a page or phone gets for a stop or a level: `{"stop": <line>}`, or `{"level": <line>, "db": <gain>, "ms": <ramp>}`. */
export const textOfDown = (what: { stop: number } | { level: number; db: number; ms: number }): object => ('stop' in what ? { stop: what.stop } : { level: what.level, db: what.db, ms: what.ms })

/** What a phone's take came to: its mic open, voice off at the PC, or six phone mics open already (S8.3). */
export type Take = 'open' | 'off' | 'full'

export type PhoneSound = {
  /** The phone `id` opens its mic beside the others, its lines named by `tag`, and takes nothing from any device (S6.7). */
  take(id: string, tag: string): Promise<Take>
  /** The PC's Incantation page is the PC's mic now, under no tag (incantation C28): `g`. False when voice is off at the PC. The listener may still answer `r`. */
  takePage(id: string): Promise<boolean>
  /** That phone has a new tag, after its mark changed. Never a take. */
  retag(id: string, tag: string): void
  /** One frame of 16 kHz mono 16-bit samples, from a phone whose mic is open or the page that is the PC's mic; from any other, nothing. */
  samples(id: string, frame: Buffer): void
  /** The page has played a line to its end, or could not. A phone's answer is dropped: the line ends on the PC (S8.7.1). */
  played(id: string, line: number, isPlayed: boolean): void
  /** That phone closes its mic, or the page lets go of the PC's mic (S8.3): its press, its socket closing, or its disconnection. */
  leave(id: string): void
  /** Whether `id`'s mic is heard now: a phone's that is open, or the page while it is the PC's mic. */
  holds(id: string): boolean
  /** A value of this voice's own, new with each start of voice, or '' while voice is off: from the listener's token, which it cannot be turned back into. */
  voiceMark(key: Buffer): string
  /** Every source heard now: each phone whose mic is open, then the page while it is the PC's mic. */
  holders(): string[]
  /** The phone `id` has an open socket, `/socket` or `/listen`, or no longer has one: while it has, it is sent every line and voice (S8.7.1), so the pipe is joined for it. */
  hear(id: string, isHearing: boolean): void
  /** Whether the person's mute at the PC holds over the page as the PC's mic, as the listener said. Never about a phone. */
  isMutedAtPc(): boolean
  /** Pushes the count of non-mine joined phones to the listener (`'u'` frame, incantation C56). */
  room(peers: number): void
  /** Re-syncs the latest non-mine peer count to a running listener pipe if present (incantation C56). */
  syncRoom(): void
  close(): void
}

/** The most phone mics open at once (S8.3): P8 measured 4 at once in real time and kept 6. */
export const MAX_PHONE_MICS = 6
/** The largest voice frame passed on, as the socket's limit for one message (S8.7.3). A longer one is dropped. */
const MAX_VOICE = 64 * 1024
/** The largest line the listener sends down: a WAV of a long reply. Anything longer closes the pipe. */
const MAX_DOWN = 32 * 1024 * 1024
/** How long the page's `g` waits for the listener's `a` or `r` before it counts as refused (contract amendment 2). */
export const ANSWER_MS = 5000
/** The page's frames kept while its `g` waits: 5 seconds of 16 kHz 16-bit samples. */
const MAX_ASKED_BYTES = 5 * 32_000
/** This end's pipe version (S8.2). */
export const PIPE_VERSION = 2
const PIPE = /^\\\\\.\\pipe\\grimoire-phone-[0-9a-f]{32}$/
const SOCKET = /[\\/]phone-[0-9a-f]{8}\.sock$/

export const messageOf = (type: string, body: Buffer = Buffer.alloc(0)): Buffer => {
  const head = Buffer.alloc(5)
  head.write(type, 0, 'latin1')
  head.writeUInt32BE(body.length, 1)
  return Buffer.concat([head, body])
}
const numberOf = (n: number) => {
  const b = Buffer.alloc(4)
  b.writeUInt32BE(n >>> 0)
  return b
}

/** The listener's `run/phone`, or undefined while no listener runs. `page` is whether it knows `g` (incantation C28); `version` its pipe version, 1 when it names none. */
function runPhoneOf(home: string): { pipe: string; token: Buffer; page: boolean; room: boolean; version: number } | undefined {
  try {
    const given = JSON.parse(readFileSync(join(home, '.grimoire', 'incantation', 'run', 'phone'), 'utf8')) as { pipe?: unknown; token?: unknown; page?: unknown; room?: unknown; pipe_version?: unknown }
    if (typeof given.pipe !== 'string' || typeof given.token !== 'string' || !/^[0-9a-f]{64}$/.test(given.token)) return undefined
    if (!PIPE.test(given.pipe) && !(SOCKET.test(given.pipe) && given.pipe.startsWith(join(home, '.grimoire', 'incantation', 'run')))) return undefined
    const version = typeof given.pipe_version === 'number' && Number.isInteger(given.pipe_version) ? given.pipe_version : 1
    return { pipe: given.pipe, token: Buffer.from(given.token, 'hex'), page: given.page === 1, room: given.room === 1, version }
  } catch {
    return undefined
  }
}
/** Where a pipe is and how to join it. */
export type PipeAt = { pipe: string; token: Buffer; page: boolean; room: boolean }

/** The pipe to join: only a listener of this end's version (S8.2). */
function pipeOf(home: string): PipeAt | undefined {
  const at = runPhoneOf(home)
  return at && at.version === PIPE_VERSION ? at : undefined
}

/**
 * The pipe a held listener gave its holder in its first line (docs/spec/incantation/03-modules.md),
 * read as `run/phone` is: its token never goes to a file, so the holder passes it here. Undefined for anything else.
 */
export function pipeFromHolder(given: unknown, home: string): PipeAt | undefined {
  const at = given as { pipe?: unknown; token?: unknown; pipe_version?: unknown; page?: unknown; room?: unknown } | null
  if (typeof at !== 'object' || at === null || typeof at.pipe !== 'string' || typeof at.token !== 'string' || !/^[0-9a-f]{64}$/.test(at.token)) return undefined
  if (!PIPE.test(at.pipe) && !(SOCKET.test(at.pipe) && at.pipe.startsWith(join(home, '.grimoire', 'incantation', 'run')))) return undefined
  if (at.pipe_version !== PIPE_VERSION) return undefined
  return { pipe: at.pipe, token: Buffer.from(at.token, 'hex'), page: at.page === 1, room: at.room === 1 }
}

/** Whether the listener running now takes the page as the PC's mic: its `run/phone` has `"page": 1` (incantation C28) and this pipe version. */
export const knowsPage = (home: string): boolean => pipeOf(home)?.page === true
/** Whether a listener runs whose pipe version is not this end's: the pages say so (S8.2, claim 19). */
export const versionsDiffer = (home: string): boolean => {
  const at = runPhoneOf(home)
  return at !== undefined && at.version !== PIPE_VERSION
}

/** Where what the listener sends goes, for the holder it is about. */
export type SoundRoute = {
  /** Sends what the listener sent down to the holder `id`. */
  down(id: string, what: Down): void
  /** The listener's end closed while `id` was heard: voice ended at the PC (S8.5). */
  ended(id: string): void
  /** The person's mute at the PC holds over `id`, the page as the PC's mic, or no longer does. */
  muted?(id: string, isMuted: boolean): void
  /** The listener let `id` go after the quiet time (S8.3; incantation C28). */
  dropped?(id: string): void
  /** The listener refused the page's take `g` (`r`, incantation C28): ffmpeg keeps the PC's mic. */
  refused?(id: string): void
}

export function openPhoneSound({ home, at: given, down, ended, muted = () => {}, dropped = () => {}, refused = () => {}, connectMs = 2000 }: SoundRoute & {
  home: string
  /** The pipe from its caller, a listener's holder, in place of `run/phone` (docs/spec/incantation/03-modules.md). */
  at?: () => PipeAt | undefined
  connectMs?: number
}): PhoneSound {
  const locate = given ?? (() => pipeOf(home))
  let pipe: Socket | undefined
  /** Each phone whose mic is open, by id, with its number on this pipe (S8.2): new at each `o`, never used again on it. */
  const phones = new Map<string, number>()
  /** Each phone with an open socket, which every line and voice goes to (S8.7.1). */
  const hearing = new Set<string>()
  /** The page, while it is the PC's mic. */
  let page: string | undefined
  let isMuted = false
  let lastNumber = 0
  let latestPeers = 0
  let pipeKnowsRoom = false
  /**
   * The page's `g` waiting for its answer, `a` or `r` (contract amendments 1 and 2). Until it comes no later `g` is sent,
   * and the page's frames wait here: on `a` they go up, on `r` they are dropped.
   */
  let asked: { id: string; frames: Buffer[]; bytes: number; isLeft: boolean; answered: Promise<boolean>; done(isTaken: boolean): void; late: NodeJS.Timeout } | undefined
  let isClosed = false

  const send = (message: Buffer) => {
    if (pipe && !pipe.destroyed) pipe.write(message)
  }
  /** Every source heard now: each open phone mic, then the page while it is the PC's mic. */
  const holders = () => [...phones.keys(), ...(page === undefined ? [] : [page])]
  /** The ones a line goes to (S8.7.1): every phone with an open socket or an open mic, and the page while it is the PC's mic, and so its output. */
  const hearers = () => [...new Set([...hearing, ...phones.keys()]), ...(page === undefined ? [] : [page])]
  const phoneOf = (n: number) => [...phones].find(([, number]) => number === n)?.[0]
  /**
   * Joins the pipe when someone needs it and a listener of this version runs: a phone that hears (S8.7.1), or the room's
   * count for a listener that takes it (incantation C56); with a pipe joined, tells it the count. One trigger for both.
   */
  function sync(): void {
    if (isClosed) return
    if (pipe && !pipe.destroyed) {
      if (pipeKnowsRoom) send(messageOf('u', numberOf(latestPeers)))
      return
    }
    const at = locate()
    if (at && (hearing.size > 0 || (latestPeers > 0 && at.room))) void joinPipe()
  }

  /** Settles the waiting `g`: taken, or refused (an `r`, the listener's silence past ANSWER_MS, or the pipe gone). */
  function answer(isTaken: boolean, { isGone = false } = {}): void {
    const now = asked
    if (!now) return
    asked = undefined
    clearTimeout(now.late)
    if (isTaken && pipe && !pipe.destroyed) {
      page = now.id
      isMuted = false
      if (now.isLeft) {
        page = undefined
        send(messageOf('l'))
      } else for (const frame of now.frames) send(messageOf('s', Buffer.concat([numberOf(0), frame])))
    } else if (!isGone) refused(now.id)
    now.done(isTaken)
  }

  /** One join at a time: two takes at once share it. */
  let joining: Promise<Socket | undefined> | undefined
  function joinPipe(): Promise<Socket | undefined> {
    if (pipe && !pipe.destroyed) return Promise.resolve(pipe)
    joining ??= joinPipeNow().finally(() => (joining = undefined))
    return joining
  }

  function joinPipeNow(): Promise<Socket | undefined> {
    const at = locate()
    if (!at) return Promise.resolve(undefined)
    return new Promise(resolve => {
      const socket = connect(at.pipe)
      const late = setTimeout(() => socket.destroy(), connectMs)
      socket.on('error', () => {})
      socket.once('close', () => {
        clearTimeout(late)
        resolve(undefined)
        if (pipe !== socket) return
        pipe = undefined
        pipeKnowsRoom = false
        answer(false, { isGone: true })
        const were = hearers()
        phones.clear()
        page = undefined
        if (!isClosed) for (const id of were) ended(id)
      })
      socket.once('connect', () => {
        clearTimeout(late)
        socket.write(messageOf('k', at.token))
        socket.write(messageOf('v', Buffer.from([PIPE_VERSION])))
        pipeKnowsRoom = at.room
        if (at.room) socket.write(messageOf('u', numberOf(latestPeers)))
        pipe = socket
        read(socket)
        resolve(socket)
      })
    })
  }

  function read(socket: Socket): void {
    let held: Buffer = Buffer.alloc(0)
    socket.on('data', (chunk: Buffer) => {
      held = held.length ? Buffer.concat([held, chunk]) : chunk
      while (held.length >= 5) {
        const length = held.readUInt32BE(1)
        if (length > MAX_DOWN) return void socket.destroy()
        if (held.length < 5 + length) return
        const type = String.fromCharCode(held[0]!)
        const body = held.subarray(5, 5 + length)
        held = held.subarray(5 + length)
        if (type === 'a' || type === 'r') {
          // The listener's answer to the page's `g` (incantation C28; contract amendment 2).
          if (body.length !== 0) return void socket.destroy()
          answer(type === 'a')
          continue
        }
        if (type === 'm') {
          if (body.length !== 1 || body[0]! > 1) return void socket.destroy()
          if (page === undefined) continue
          isMuted = body[0] === 1
          muted(page, isMuted)
          continue
        }
        if (body.length < 4) return void socket.destroy()
        const n = body.readUInt32BE(0)
        if (type === 'd') {
          // A source let go after the quiet time: 0 the page, else the phone of that number.
          if (body.length !== 4) return void socket.destroy()
          if (n === 0 && page !== undefined) {
            const was = page
            page = undefined
            isMuted = false
            dropped(was)
          } else {
            const was = n === 0 ? undefined : phoneOf(n)
            if (was !== undefined) {
              phones.delete(was)
              dropped(was)
            }
          }
        } else if (type === 'w') {
          // Every line goes to whoever hears it here, and is never answered by this end (S8.7.1): the line ends on the PC.
          for (const id of hearers()) down(id, { wav: Buffer.from(body.subarray(4)), line: n })
        } else if (type === 'x') {
          for (const id of hearers()) down(id, { stop: n })
        } else if (type === 'v') {
          // A line's level (GRIM-429 S6.1): to whoever hears its line, as a stop goes. Nothing about it is kept.
          if (body.length !== 7) return void socket.destroy()
          for (const id of hearers()) down(id, { level: n, db: body.readInt8(4), ms: body.readUInt16BE(5) })
        } else if (type === 'y') {
          // A voice (S8.7.2): to every hearer but the phone it came from, and to the page only when it is not the PC's own.
          const frame = body.subarray(4)
          if (frame.length === 0 || frame.length % 2 !== 0 || frame.length > MAX_VOICE) continue
          const from = n === 0 ? undefined : phoneOf(n)
          for (const id of hearers()) {
            if (id === from || (id === page && n === 0)) continue
            down(id, { voice: Buffer.from(frame), speaker: n })
          }
        } else if (type === 'z') {
          // PC-only preview WAV (incantation C56): strictly to the PC page hearer, never LAN phones.
          if (page !== undefined) down(page, { wav: Buffer.from(body.subarray(4)), line: n })
        } else return void socket.destroy()
      }
    })
  }

  return {
    async take(id, tag) {
      const socket = await joinPipe()
      if (!socket || isClosed || pipe !== socket || socket.destroyed) return 'off'
      // A phone that takes again opens under a new number, so nothing about its old one reaches it.
      const before = phones.get(id)
      if (before === undefined && phones.size >= MAX_PHONE_MICS) return 'full'
      if (before !== undefined) send(messageOf('c', numberOf(before)))
      lastNumber += 1
      phones.set(id, lastNumber)
      send(messageOf('o', Buffer.concat([numberOf(lastNumber), Buffer.from(tag, 'utf8')])))
      return 'open'
    },
    async takePage(id) {
      const socket = await joinPipe()
      if (!socket || isClosed) return false
      // No later `g` while one waits for its answer (contract amendment 2).
      while (asked) await asked.answered
      if (pipe !== socket || socket.destroyed || isClosed) return false
      if (page === id) return true
      let done: (isTaken: boolean) => void = () => {}
      const answered = new Promise<boolean>(resolve => (done = resolve))
      asked = { id, frames: [], bytes: 0, isLeft: false, answered, done, late: setTimeout(() => answer(false), ANSWER_MS) }
      socket.write(messageOf('g'))
      return answered
    },
    retag(id, tag) {
      const n = phones.get(id)
      if (n !== undefined) send(messageOf('n', Buffer.concat([numberOf(n), Buffer.from(tag, 'utf8')])))
    },
    samples(id, frame) {
      if (frame.length % 2 !== 0) return
      // The page's frames before the listener's answer wait for it, up to a few seconds of them.
      if (asked?.id === id) {
        if (!asked.isLeft && asked.bytes + frame.length <= MAX_ASKED_BYTES) asked.frames.push(Buffer.from(frame))
        asked.bytes += frame.length
        return
      }
      const n = phones.get(id)
      if (n !== undefined) send(messageOf('s', Buffer.concat([numberOf(n), frame])))
      else if (page === id) send(messageOf('s', Buffer.concat([numberOf(0), frame])))
    },
    played(id, line, isPlayed) {
      if (page === id) send(messageOf(isPlayed ? 'p' : 'f', numberOf(line)))
    },
    leave(id) {
      // The page left before the answer: its frames go, and a take the listener grants is left at once.
      if (asked?.id === id) {
        asked.isLeft = true
        asked.frames = []
        return
      }
      const n = phones.get(id)
      if (n !== undefined) {
        send(messageOf('c', numberOf(n)))
        phones.delete(id)
      } else if (page === id) {
        page = undefined
        isMuted = false
        send(messageOf('l'))
      }
    },
    holds: id => phones.has(id) || page === id,
    voiceMark(key) {
      const at = readMic(home) ? locate() : undefined
      return at ? createHmac('sha256', key).update(at.token).digest('hex').slice(0, 16) : ''
    },
    holders,
    hear(id, isHearing) {
      if (!isHearing) return void hearing.delete(id)
      hearing.add(id)
      sync()
    },
    isMutedAtPc: () => page !== undefined && isMuted,
    room(peers) {
      latestPeers = Number.isInteger(peers) && peers > 0 ? peers : 0
      sync()
    },
    syncRoom: sync,
    close() {
      isClosed = true
      answer(false, { isGone: true })
      phones.clear()
      hearing.clear()
      page = undefined
      isMuted = false
      pipe?.destroy()
      pipe = undefined
    },
  }
}

/** The id the PC's Incantation page is heard under. A phone's id is a UUID, so none is this. */
export const PAGE_HOLDER = 'page'

/** One pipe, shared by the phone listener and the PC's page: the listener hears only its newest client (S8.2), so a second join would drop the first. */
export type SharedSound = {
  /** A view of the pipe for those holders `isMine` names: what it sends about others is dropped, and it sees only its own holder. */
  join(route: SoundRoute, isMine: (id: string) => boolean): PhoneSound
  /** Re-syncs the latest non-mine peer count to a running listener pipe (incantation C56). */
  syncRoom(): void
  close(): void
}

export function openSharedSound({ home, at, connectMs }: { home: string; at?: () => PipeAt | undefined; connectMs?: number }): SharedSound {
  const routes: { route: SoundRoute; isMine(id: string): boolean }[] = []
  const routeOf = (id: string) => routes.find(r => r.isMine(id))?.route
  const sound = openPhoneSound({
    home,
    ...(at ? { at } : {}),
    ...(connectMs === undefined ? {} : { connectMs }),
    down: (id, what) => routeOf(id)?.down(id, what),
    ended: id => routeOf(id)?.ended(id),
    muted: (id, isMuted) => routeOf(id)?.muted?.(id, isMuted),
    dropped: id => routeOf(id)?.dropped?.(id),
    refused: id => routeOf(id)?.refused?.(id),
  })
  return {
    join(route, isMine) {
      routes.push({ route, isMine })
      const mine = (id: string | undefined) => id !== undefined && isMine(id)
      return {
        take: (id, tag) => (isMine(id) ? sound.take(id, tag) : Promise.resolve('off' as const)),
        takePage: id => (isMine(id) ? sound.takePage(id) : Promise.resolve(false)),
        retag: (id, tag) => void (isMine(id) && sound.retag(id, tag)),
        samples: (id, frame) => void (isMine(id) && sound.samples(id, frame)),
        played: (id, line, isPlayed) => void (isMine(id) && sound.played(id, line, isPlayed)),
        leave: id => void (isMine(id) && sound.leave(id)),
        // The page and the phones are heard at once (S8.3): each view sees its own.
        holds: id => mine(id) && sound.holds(id),
        holders: () => sound.holders().filter(mine),
        voiceMark: key => sound.voiceMark(key),
        hear: (id, isHearing) => void (isMine(id) && sound.hear(id, isHearing)),
        // The mute at the PC is only ever about the page (S8.2's `m`).
        isMutedAtPc: () => sound.isMutedAtPc() && mine(sound.holders().at(-1)),
        room: peers => sound.room(peers),
        syncRoom: () => sound.syncRoom(),
        // The pipe is the service's: it closes with `close` below.
        close: () => {},
      }
    },
    syncRoom: () => sound.syncRoom(),
    close: () => sound.close(),
  }
}
