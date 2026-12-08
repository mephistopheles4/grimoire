// The service's end of the phone pipe, version 2 (docs/spec/0034-incantation-from-a-phone.md, S8.2 and S8.3,
// revision 15): each phone's samples up to the listener, under the number this end gives it, and the
// listener's lines down to them. The listener makes the pipe and writes its name, token and pipe version to
// `run/phone` in its run folder; this joins it when a phone or the PC's page needs it, and sends the token
// first, then `v` with its own pipe version. Sound passes through memory only.
//
// Until ticket C (GRIM-308) one phone at a time opens its mic here, as `o`/`c`; the PC's page is the PC's
// own mic, with `g`/`l` and samples under number 0, and no phone takes anything from it (0044, S4.4 as
// revision 15 changed it).
//
// Each message is a type byte, a 4-byte length (big-endian) and its bytes, as skills/incantation/scripts/phone.mjs reads them.

import { readFileSync } from 'node:fs'
import { connect } from 'node:net'
import type { Socket } from 'node:net'
import { join } from 'node:path'

/** What the listener sends down: a line to play, or one to stop. `m` (muted) and `d` (dropped) go to their own callbacks. */
export type Down = { wav: Buffer; line: number } | { stop: number }

export type PhoneSound = {
  /** The phone `id` opens its mic, its lines named by `tag`; until ticket C the phone before it closes its own. False when voice is off at the PC. */
  take(id: string, tag: string): Promise<boolean>
  /** The PC's Incantation page is the PC's mic now, under no tag (docs/spec/0044-incantation-hears-through-the-page.md, S5.3): `g`. False when voice is off at the PC. The listener may still answer `r`. */
  takePage(id: string): Promise<boolean>
  /** That phone has a new tag, after its mark changed. Never a take. */
  retag(id: string, tag: string): void
  /** One frame of 16 kHz mono 16-bit samples, from a phone whose mic is open or the page that is the PC's mic; from any other, nothing. */
  samples(id: string, frame: Buffer): void
  /** The page has played a line to its end, or could not. A phone's answer is dropped: the line ends on the PC (S8.7.1). */
  played(id: string, line: number, isPlayed: boolean): void
  /** That phone closes its mic, or the page lets go of the PC's mic (S8.3): its press, its socket closing, or its disconnection. */
  leave(id: string): void
  /** Which phone has its mic open, or else whether the page is the PC's mic. */
  holder(): string | undefined
  /** Every source heard now: the phone whose mic is open, then the page while it is the PC's mic. */
  holders(): string[]
  /** Whether the person's mute at the PC holds over the page as the PC's mic, as the listener said. Never about a phone. */
  isMutedAtPc(): boolean
  /** Pushes the count of non-mine joined phones to the listener (`'u'` frame, docs/spec/0049 S6.1). */
  room(peers: number): void
  /** Re-syncs the latest non-mine peer count to a running listener pipe if present (docs/spec/0049 S6.1). */
  syncRoom(): void
  close(): void
}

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

/** The listener's `run/phone`, or undefined while no listener runs. `page` is whether it knows `g` (0044, S5.4); `version` its pipe version, 1 when it names none. */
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
/** The pipe to join: only a listener of this end's version (S8.2). */
function pipeOf(home: string): { pipe: string; token: Buffer; page: boolean; room: boolean } | undefined {
  const at = runPhoneOf(home)
  return at && at.version === PIPE_VERSION ? at : undefined
}

/** Whether the listener running now takes the page as the PC's mic: its `run/phone` has `"page": 1` (0044, S5.4) and this pipe version. */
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
  /** The listener let `id` go after the quiet time (S8.3; 0044, S4.5). */
  dropped?(id: string): void
  /** The listener refused the page's take `g` (`r`, 0044 S5.3): ffmpeg keeps the PC's mic. */
  refused?(id: string): void
}

export function openPhoneSound({ home, down, ended, muted = () => {}, dropped = () => {}, refused = () => {}, connectMs = 2000 }: SoundRoute & {
  home: string
  connectMs?: number
}): PhoneSound {
  let pipe: Socket | undefined
  /** The phone whose mic is open, and its number on this pipe (S8.2): new at each `o`, never used again on it. */
  let phone: { id: string; n: number } | undefined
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
  /** The ones a line goes to: the phone whose mic is open and the page that is the PC's mic (S8.7.1; C sends it to every joined phone). */
  const hearers = () => [phone?.id, page].filter((id): id is string => id !== undefined)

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
    const at = pipeOf(home)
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
        phone = undefined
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
          // The listener's answer to the page's `g` (0044, S5.3; contract amendment 2).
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
          } else if (phone !== undefined && n === phone.n) {
            const was = phone.id
            phone = undefined
            dropped(was)
          }
        } else if (type === 'w') {
          // Every line goes to whoever hears it here, and is never answered by this end (S8.7.1): the line ends on the PC.
          for (const id of hearers()) down(id, { wav: Buffer.from(body.subarray(4)), line: n })
        } else if (type === 'x') {
          for (const id of hearers()) down(id, { stop: n })
        } else if (type === 'y') {
          // A voice (S8.7.2): ticket C passes it on; until then it is dropped, and the pipe stays open.
        } else if (type === 'z') {
          // PC-only preview WAV (docs/spec/0049, S5.3): strictly to the PC page hearer, never LAN phones.
          if (page !== undefined) down(page, { wav: Buffer.from(body.subarray(4)), line: n })
        } else return void socket.destroy()
      }
    })
  }

  return {
    async take(id, tag) {
      const socket = await joinPipe()
      if (!socket || isClosed || pipe !== socket || socket.destroyed) return false
      const before = phone
      if (before !== undefined) send(messageOf('c', numberOf(before.n)))
      lastNumber += 1
      phone = { id, n: lastNumber }
      send(messageOf('o', Buffer.concat([numberOf(lastNumber), Buffer.from(tag, 'utf8')])))
      return true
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
      if (phone?.id === id) send(messageOf('n', Buffer.concat([numberOf(phone.n), Buffer.from(tag, 'utf8')])))
    },
    samples(id, frame) {
      if (frame.length % 2 !== 0) return
      // The page's frames before the listener's answer wait for it, up to a few seconds of them.
      if (asked?.id === id) {
        if (!asked.isLeft && asked.bytes + frame.length <= MAX_ASKED_BYTES) asked.frames.push(Buffer.from(frame))
        asked.bytes += frame.length
        return
      }
      if (phone?.id === id) send(messageOf('s', Buffer.concat([numberOf(phone.n), frame])))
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
      if (phone?.id === id) {
        send(messageOf('c', numberOf(phone.n)))
        phone = undefined
      } else if (page === id) {
        page = undefined
        isMuted = false
        send(messageOf('l'))
      }
    },
    holder: () => phone?.id ?? page,
    holders: hearers,
    isMutedAtPc: () => page !== undefined && isMuted,
    room(peers) {
      const count = Number.isInteger(peers) && peers > 0 ? peers : 0
      latestPeers = count
      if (isClosed) return
      if (pipe && !pipe.destroyed) {
        if (pipeKnowsRoom) send(messageOf('u', numberOf(count)))
      } else if (count > 0 && pipeOf(home)?.room) {
        void joinPipe()
      }
    },
    syncRoom() {
      if (isClosed) return
      if (pipe && !pipe.destroyed) {
        if (pipeKnowsRoom) send(messageOf('u', numberOf(latestPeers)))
      } else if (latestPeers > 0 && pipeOf(home)?.room) {
        void joinPipe()
      }
    },
    close() {
      isClosed = true
      answer(false, { isGone: true })
      phone = undefined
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
  /** Re-syncs the latest non-mine peer count to a running listener pipe (docs/spec/0049, S6.1). */
  syncRoom(): void
  close(): void
}

export function openSharedSound({ home, connectMs }: { home: string; connectMs?: number }): SharedSound {
  const routes: { route: SoundRoute; isMine(id: string): boolean }[] = []
  const routeOf = (id: string) => routes.find(r => r.isMine(id))?.route
  const sound = openPhoneSound({
    home,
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
        take: (id, tag) => (isMine(id) ? sound.take(id, tag) : Promise.resolve(false)),
        takePage: id => (isMine(id) ? sound.takePage(id) : Promise.resolve(false)),
        retag: (id, tag) => void (isMine(id) && sound.retag(id, tag)),
        samples: (id, frame) => void (isMine(id) && sound.samples(id, frame)),
        played: (id, line, isPlayed) => void (isMine(id) && sound.played(id, line, isPlayed)),
        leave: id => void (isMine(id) && sound.leave(id)),
        // The page and a phone are heard at once (S8.3): each view sees its own.
        holder: () => sound.holders().find(mine),
        holders: () => sound.holders().filter(mine),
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
