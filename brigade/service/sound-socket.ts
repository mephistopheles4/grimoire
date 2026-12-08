// The WebSocket frame code that the phone listener (./phone.ts) and the PC's Incantation page
// (../voice/browser.ts) share (docs/spec/0044-incantation-hears-through-the-page.md, S6.4 and S6.6).
// It reads frames from a browser and writes the server's own. It keeps nothing it reads.

import { createHash } from 'node:crypto'
import type { Duplex } from 'node:stream'

/** RFC 6455, 1.3: what the client's key is joined with for the accept. */
const ACCEPT_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
export const MAX_FRAME = 64 * 1024
/** RFC 6455, 5.5: a control frame carries at most 125 bytes. */
export const MAX_CONTROL = 125
export const MAX_PER_SECOND = 64 * 1024

/** One frame from the server: never masked, never fragmented. */
export function frameOf(opcode: number, payload: Buffer): Buffer {
  const length = payload.length
  const head = length < 126 ? Buffer.from([0x80 | opcode, length]) : length < 65536 ? Buffer.alloc(4) : Buffer.alloc(10)
  if (length >= 126 && length < 65536) {
    head[0] = 0x80 | opcode
    head[1] = 126
    head.writeUInt16BE(length, 2)
  } else if (length >= 65536) {
    head[0] = 0x80 | opcode
    head[1] = 127
    head.writeBigUInt64BE(BigInt(length), 2)
  }
  return Buffer.concat([head, payload])
}

/** The kinds of a binary message down (docs/spec/0034-incantation-from-a-phone.md, S8.7.3): its first byte. */
export const KIND_LINE = 1
export const KIND_VOICE = 2

/** One socket's speaker numbers: a byte for each speaker's pipe number, given in the order they first speak on it (S8.7.3). */
export type Speakers = Map<number, number>
export const speakersOf = (): Speakers => new Map()

/**
 * The body of one binary message down: kind 1, a line (its 4-byte number, then its WAV); or kind 2, a voice (the
 * speaker's byte on this socket, then the samples). A socket that has heard 256 speakers starts its numbers again.
 */
export function soundOf(what: { wav: Buffer; line: number } | { voice: Buffer; speaker: number }, speakers: Speakers): Buffer {
  if ('wav' in what) {
    const head = Buffer.alloc(5)
    head[0] = KIND_LINE
    head.writeUInt32BE(what.line >>> 0, 1)
    return Buffer.concat([head, what.wav])
  }
  let byte = speakers.get(what.speaker)
  if (byte === undefined) {
    if (speakers.size >= 256) speakers.clear()
    byte = speakers.size
    speakers.set(what.speaker, byte)
  }
  return Buffer.concat([Buffer.from([KIND_VOICE, byte]), what.voice])
}

/** Whether an upgrade's key is one a browser sends: 16 bytes in base64, on version 13. */
export const isUpgradeKey = (key: unknown, version: unknown): key is string => version === '13' && typeof key === 'string' && Buffer.from(key, 'base64').length === 16

/** The 101 answer that takes the socket, naming the protocol it was given (the ticket). */
export function acceptOf(key: string, protocol: string): string {
  const accept = createHash('sha1').update(`${key}${ACCEPT_GUID}`).digest('base64')
  return `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\nSec-WebSocket-Protocol: ${protocol}\r\n\r\n`
}

export type FrameReader = {
  /** One binary frame's payload, unmasked. */
  binary(payload: Buffer): void
  /** One text frame's payload, unmasked, as bytes. */
  text(payload: Buffer): void
  /** Hears of one frame that closed the socket, by its reason. */
  counted(what: string): void
  now(): number
  limits?: { frame?: number; control?: number; perSecond?: number }
}

/** Masked, unfragmented frames of at most 64 KiB, control frames of at most 125 bytes, at most 64 KiB a
 *  second of any kind, and no more unsent answers than one frame. Anything else closes the socket. */
export function readFrames(socket: Duplex, { binary, text, counted, now, limits = {} }: FrameReader): void {
  const { frame: maxFrame = MAX_FRAME, control: maxControl = MAX_CONTROL, perSecond: maxPerSecond = MAX_PER_SECOND } = limits
  let held = Buffer.alloc(0)
  let second = 0
  let sent = 0
  const cut = (code: number, reason: string) => {
    counted(`refused: ${reason}`)
    const why = Buffer.alloc(2)
    why.writeUInt16BE(code)
    socket.end(frameOf(0x8, why))
    socket.destroy()
  }
  socket.on('data', (chunk: Buffer) => {
    held = Buffer.concat([held, chunk])
    while (held.length >= 2) {
      const fin = (held[0] & 0x80) !== 0
      const opcode = held[0] & 0x0f
      if ((held[0] & 0x70) !== 0) return cut(1002, 'frame')
      if ((held[1] & 0x80) === 0) return cut(1002, 'unmasked')
      if (!fin || opcode === 0) return cut(1002, 'fragment')
      let length = held[1] & 0x7f
      let at = 2
      if (length === 126) {
        if (held.length < 4) return
        length = held.readUInt16BE(2)
        at = 4
      } else if (length === 127) {
        if (held.length < 10) return
        const long = held.readBigUInt64BE(2)
        length = long > BigInt(maxFrame) ? maxFrame + 1 : Number(long)
        at = 10
      }
      // Read from its header, and refused before it is read.
      if (length > maxFrame) return cut(1009, 'frame size')
      if (opcode >= 0x8 && length > maxControl) return cut(1002, 'control size')
      if (held.length < at + 4 + length) return
      const mask = held.subarray(at, at + 4)
      const payload = Buffer.from(held.subarray(at + 4, at + 4 + length))
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4]
      held = held.subarray(at + 4 + length)
      const second_ = Math.floor(now() / 1000)
      if (second_ !== second) {
        second = second_
        sent = 0
      }
      sent += Math.max(payload.length, 1)
      if (sent > maxPerSecond) return cut(1008, 'rate')
      if (opcode === 0x8) {
        socket.end(frameOf(0x8, Buffer.alloc(0)))
        return
      }
      if (opcode === 0x9) {
        // A browser that sends pings and reads no pongs is cut before its answers pile up.
        if (socket.writableLength > maxFrame) return cut(1008, 'unread')
        socket.write(frameOf(0xa, payload))
        continue
      }
      if (opcode === 0xa) continue
      if (opcode !== 0x1 && opcode !== 0x2) return cut(1003, 'frame')
      if (opcode === 0x2) binary(payload)
      else text(payload)
    }
  })
}

/** Refuses an upgrade with a fixed line and its next step (AGENTS.md, Refusals), and closes the socket. Answers false. */
export function refuseUpgrade(socket: Duplex, status: number, text: string): false {
  socket.end(`HTTP/1.1 ${status} No\r\nConnection: close\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: ${Buffer.byteLength(text)}\r\n\r\n${text}`)
  return false
}
