// The service's end of the phone pipe (docs/spec/0034-incantation-from-a-phone.md, S8.2 and S8.3): the
// phone that holds the mic, its samples up to the listener, and the listener's lines down to it. The
// listener makes the pipe and writes its name and token to `run/phone` in its run folder; this joins it
// when a phone presses **Use this phone**, and sends the token first. Sound passes through memory only.
//
// Each message is a type byte, a 4-byte length (big-endian) and its bytes, as skills/incantation/scripts/phone.mjs reads them.

import { readFileSync } from 'node:fs'
import { connect } from 'node:net'
import type { Socket } from 'node:net'
import { join } from 'node:path'

/** What the listener sends down: a line to play, or one to stop. `m` (muted) and `d` (dropped) go to their own callbacks. */
export type Down = { wav: Buffer; line: number } | { stop: number }

export type PhoneSound = {
  /** The phone `id` holds the mic now, its lines named by `tag`. False when voice is off at the PC. */
  take(id: string, tag: string): Promise<boolean>
  /** The PC's Incantation page holds the mic now, under no tag (docs/spec/0044-incantation-hears-through-the-page.md, S5.3): `g`. False when voice is off at the PC. The listener may still answer `r`. */
  takePage(id: string): Promise<boolean>
  /** The phone that holds the mic has a new tag, after its mark changed. Never a take. */
  retag(id: string, tag: string): void
  /** One frame of 16 kHz mono 16-bit samples, from the phone that holds the mic; from any other, nothing. */
  samples(id: string, frame: Buffer): void
  /** The phone has played a line to its end, or could not. */
  played(id: string, line: number, isPlayed: boolean): void
  /** That phone lets go of the mic (S8.3): its press, its socket closing, or its disconnection. */
  leave(id: string): void
  /** Which phone holds the mic, if one does. */
  holder(): string | undefined
  /** Whether the person's mute at the PC holds over the phone that holds the mic, as the listener said (S8.3). */
  isMutedAtPc(): boolean
  close(): void
}

/** The largest line the listener sends down: a WAV of a long reply. Anything longer closes the pipe. */
const MAX_DOWN = 32 * 1024 * 1024
/** How long the page's `g` waits for the listener's `a` or `r` before it counts as refused (contract amendment 2). */
export const ANSWER_MS = 5000
/** The page's frames kept while its `g` waits: 5 seconds of 16 kHz 16-bit samples. */
const MAX_ASKED_BYTES = 5 * 32_000
const PIPE = /^\\\\\.\\pipe\\grimoire-phone-[0-9a-f]{32}$/
const SOCKET = /[\\/]phone-[0-9a-f]{8}\.sock$/

export const messageOf = (type: string, body: Buffer = Buffer.alloc(0)): Buffer => {
  const head = Buffer.alloc(5)
  head.write(type, 0, 'latin1')
  head.writeUInt32BE(body.length, 1)
  return Buffer.concat([head, body])
}
const lineOf = (line: number) => {
  const b = Buffer.alloc(4)
  b.writeUInt32BE(line >>> 0)
  return b
}

/** The listener's pipe and token, from the run folder, or undefined while no listener runs. `page` is whether it knows `g` (0044, S5.4). */
function pipeOf(home: string): { pipe: string; token: Buffer; page: boolean } | undefined {
  try {
    const given = JSON.parse(readFileSync(join(home, '.grimoire', 'incantation', 'run', 'phone'), 'utf8')) as { pipe?: unknown; token?: unknown; page?: unknown }
    if (typeof given.pipe !== 'string' || typeof given.token !== 'string' || !/^[0-9a-f]{64}$/.test(given.token)) return undefined
    if (!PIPE.test(given.pipe) && !(SOCKET.test(given.pipe) && given.pipe.startsWith(join(home, '.grimoire', 'incantation', 'run')))) return undefined
    return { pipe: given.pipe, token: Buffer.from(given.token, 'hex'), page: given.page === 1 }
  } catch {
    return undefined
  }
}

/** Whether the listener running now takes the page as a holder of the mic: its `run/phone` has `"page": 1` (0044, S5.4). */
export const knowsPage = (home: string): boolean => pipeOf(home)?.page === true

/** Where what the listener sends goes, for the holder it is about. */
export type SoundRoute = {
  /** Sends what the listener sent down to the holder `id`. */
  down(id: string, what: Down): void
  /** The listener's end closed while `id` held the mic: voice ended at the PC (S8.5). */
  ended(id: string): void
  /** The person's mute at the PC holds over `id`, the holder, or no longer does (S8.3). */
  muted?(id: string, isMuted: boolean): void
  /** The listener let `id` go after the quiet time, and it holds the mic no more (S8.3; 0044, S4.5). */
  dropped?(id: string): void
  /** The listener refused the page's take `g` (`r`, 0044 S5.3): ffmpeg keeps the mic. */
  refused?(id: string): void
  /** Another holder took the mic from `id`. */
  taken?(id: string, by: string): void
}

export function openPhoneSound({ home, down, ended, muted = () => {}, dropped = () => {}, refused = () => {}, taken = () => {}, connectMs = 2000 }: SoundRoute & {
  home: string
  connectMs?: number
}): PhoneSound {
  let pipe: Socket | undefined
  let holder: string | undefined
  let isMuted = false
  /** The takes sent on this pipe: the listener's `m` and `d` name the one they are about (S8.2). */
  let takes = 0
  /**
   * The page's `g` waiting for its answer, `a` or `r` (contract amendments 1 and 2). Until it comes, the take is not counted, no
   * later take is sent, and the page's frames wait here: on `a` they go up, on `r` they are dropped, so no page sound is heard under
   * the holder before it.
   */
  let asked: { id: string; take: number; frames: Buffer[]; bytes: number; isLeft: boolean; answered: Promise<boolean>; done(isTaken: boolean): void; late: NodeJS.Timeout } | undefined
  let isClosed = false

  /** Settles the waiting `g`: taken, or refused (an `r`, the listener's silence past ANSWER_MS, or the pipe gone). */
  function answer(isTaken: boolean, { isGone = false } = {}): void {
    const now = asked
    if (!now) return
    asked = undefined
    clearTimeout(now.late)
    if (isTaken && pipe && !pipe.destroyed) {
      const before = holder
      holder = now.id
      isMuted = false
      takes = now.take
      if (before !== undefined && before !== now.id) taken(before, now.id)
      if (now.isLeft) {
        holder = undefined
        pipe.write(messageOf('l'))
      } else for (const frame of now.frames) pipe.write(messageOf('s', frame))
    } else if (!isGone) {
      // A refused `g` is no take: its number is the next take's, and the holder before it holds on under its own.
      refused(now.id)
    }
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
        answer(false, { isGone: true })
        const was = holder
        holder = undefined
        if (was !== undefined && !isClosed) ended(was)
      })
      socket.once('connect', () => {
        clearTimeout(late)
        socket.write(messageOf('k', at.token))
        pipe = socket
        takes = 0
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
        if (body.length < 4) return void socket.destroy()
        const line = body.readUInt32BE(0)
        if (type === 'm') {
          if (body.length !== 5 || body[4]! > 1) return void socket.destroy()
          // The first 4 bytes are the take it is about: one about an earlier take crossed a newer one on the pipe, and is ignored.
          if (body.readUInt32BE(0) !== takes || holder === undefined) continue
          isMuted = body[4] === 1
          muted(holder, isMuted)
        } else if (type === 'a' || type === 'r') {
          // The listener's answer to the page's `g` (0044, S5.3; contract amendment 2), naming the take it would be.
          if (body.length !== 4) return void socket.destroy()
          if (asked?.take === line) answer(type === 'a')
        } else if (type === 'd') {
          // A holder let go after the quiet time, naming its take.
          if (body.length !== 4) return void socket.destroy()
          if (line !== takes || holder === undefined) continue
          const was = holder
          holder = undefined
          isMuted = false
          dropped(was)
        } else if (type === 'w') {
          // A line with no phone to play it fails at once, and the listener goes on.
          if (holder === undefined) socket.write(messageOf('f', lineOf(line)))
          else down(holder, { wav: Buffer.from(body.subarray(4)), line })
        } else if (type === 'x') {
          if (holder !== undefined) down(holder, { stop: line })
        } else return void socket.destroy()
      }
    })
  }

  /** One take on the pipe, `t` with a tag or the page's `g`. A holder it replaces hears that it was taken. */
  async function takeAs(id: string, message: Buffer): Promise<boolean> {
    const socket = await joinPipe()
    if (!socket || isClosed) return false
    // No later take while a `g` waits for its answer (contract amendment 2).
    while (asked) await asked.answered
    if (pipe !== socket || socket.destroyed || isClosed) return false
    const before = holder
    if (message[0] === 0x67) {
      // The listener refuses the page's `g` while a phone holds the mic (S4.4): it is not sent, and the phone is not told it was taken.
      if (before !== undefined && before !== id) return false
      let done: (isTaken: boolean) => void = () => {}
      const answered = new Promise<boolean>(resolve => (done = resolve))
      asked = { id, take: takes + 1, frames: [], bytes: 0, isLeft: false, answered, done, late: setTimeout(() => answer(false), ANSWER_MS) }
      socket.write(message)
      return answered
    }
    holder = id
    isMuted = false
    takes += 1
    socket.write(message)
    if (before !== undefined && before !== id) taken(before, id)
    return true
  }

  return {
    take: (id, tag) => takeAs(id, messageOf('t', Buffer.from(tag, 'utf8'))),
    takePage: id => takeAs(id, messageOf('g')),
    retag(id, tag) {
      if (id === holder && pipe && !pipe.destroyed) pipe.write(messageOf('n', Buffer.from(tag, 'utf8')))
    },
    samples(id, frame) {
      if (frame.length % 2 !== 0) return
      // The page's frames before the listener's answer wait for it, up to a few seconds of them.
      if (asked?.id === id) {
        if (!asked.isLeft && asked.bytes + frame.length <= MAX_ASKED_BYTES) asked.frames.push(Buffer.from(frame))
        asked.bytes += frame.length
        return
      }
      if (id === holder && pipe && !pipe.destroyed) pipe.write(messageOf('s', frame))
    },
    played(id, line, isPlayed) {
      if (id === holder && pipe && !pipe.destroyed) pipe.write(messageOf(isPlayed ? 'p' : 'f', lineOf(line)))
    },
    leave(id) {
      // The page left before the answer: its frames go, and a take the listener grants is left at once.
      if (asked?.id === id) {
        asked.isLeft = true
        asked.frames = []
        return
      }
      if (id !== holder) return
      holder = undefined
      isMuted = false
      if (pipe && !pipe.destroyed) pipe.write(messageOf('l'))
    },
    holder: () => holder,
    isMutedAtPc: () => holder !== undefined && isMuted,
    close() {
      isClosed = true
      answer(false, { isGone: true })
      holder = undefined
      isMuted = false
      pipe?.destroy()
      pipe = undefined
    },
  }
}

/** The id the PC's Incantation page holds the mic under. A phone's id is a UUID, so none is this. */
export const PAGE_HOLDER = 'page'

/** One pipe, shared by the phone listener and the PC's page: the listener hears only its newest client (S8.2), so a second join would drop the first. */
export type SharedSound = {
  /** A view of the pipe for those holders `isMine` names: what it sends about others is dropped, and it sees only its own holder. */
  join(route: SoundRoute, isMine: (id: string) => boolean): PhoneSound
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
    // A holder of the same kind is told by its own side, as a phone is when another phone takes the mic (S6.7).
    taken: (id, by) => {
      const route = routeOf(id)
      if (route !== routeOf(by)) route?.taken?.(id, by)
    },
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
        holder: () => (mine(sound.holder()) ? sound.holder() : undefined),
        isMutedAtPc: () => mine(sound.holder()) && sound.isMutedAtPc(),
        // The pipe is the service's: it closes with `close` below.
        close: () => {},
      }
    },
    close: () => sound.close(),
  }
}
