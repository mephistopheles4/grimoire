// The WebSocket that the phone listener (./phone.ts) and the PC's Incantation page (../voice/page-sound.ts) share
// (incantation C28), on the pinned `ws` (./deps.ts). The caller checks the upgrade first; `ws` then takes the socket,
// reads masked frames of at most 64 KiB and answers the close. On top of it: at most 64 KiB a second of any kind,
// pings answered only while the answers are read, and each refusal counted by its reason alone.
// It keeps nothing it reads.

import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import type { WsModule, WsWebSocket } from './mcp-types.ts'

export const MAX_FRAME = 64 * 1024
export const MAX_PER_SECOND = 64 * 1024

/** The kinds of a binary message down (docs/spec/incantation/03-modules.md): its first byte. */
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

/** Refuses an upgrade with a fixed line and its next step (AGENTS.md, Refusals), and closes the socket. Answers false. */
export function refuseUpgrade(socket: Duplex, status: number, text: string): false {
  socket.end(`HTTP/1.1 ${status} No\r\nConnection: close\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: ${Buffer.byteLength(text)}\r\n\r\n${text}`)
  return false
}

/** One taken socket, as its owner uses it. */
export type SoundSocket = {
  /** Bytes sent and not yet taken by the other end. */
  unread(): number
  /** One text message: the value as JSON. */
  text(value: object): void
  /** One binary message. */
  binary(payload: Buffer): void
  /** One last text message, then the close. */
  end(value: object): void
  /** Closes it at once, with no close message. */
  destroy(): void
  isOpen(): boolean
  /** Hears that it closed, whichever end closed it. */
  onClose(listener: () => void): void
}

export type SoundReader = {
  /** One binary message. */
  binary(payload: Buffer): void
  /** One text message, as bytes. */
  text(payload: Buffer): void
  /** Hears of one refusal that closed the socket, by its reason. */
  counted(what: string): void
  now(): number
  limits?: { frame?: number; perSecond?: number }
}

/** What `ws` refused, by its error's code, as the reason counted: never its text. */
const REASONS: Record<string, string> = {
  WS_ERR_EXPECTED_MASK: 'unmasked',
  WS_ERR_UNSUPPORTED_MESSAGE_LENGTH: 'frame size',
  WS_ERR_INVALID_CONTROL_PAYLOAD_LENGTH: 'control size',
  WS_ERR_INVALID_UTF8: 'text',
}

/**
 * Takes a socket whose upgrade the caller has checked, answering with the protocol it was given (the ticket), and reads
 * it: masked messages of at most 64 KiB, at most 64 KiB a second of any kind, and no more unsent answers than one message.
 * Anything else closes it.
 */
export function takeSocket(ws: WsModule, request: IncomingMessage, socket: Duplex, head: Buffer | undefined, protocol: string, reader: SoundReader): SoundSocket {
  const { binary, text, counted, now, limits = {} } = reader
  const { frame: maxFrame = MAX_FRAME, perSecond: maxPerSecond = MAX_PER_SECOND } = limits
  const server = new ws.WebSocketServer({ noServer: true, maxPayload: maxFrame, perMessageDeflate: false, autoPong: false, handleProtocols: () => protocol } as ConstructorParameters<WsModule['WebSocketServer']>[0])
  let taken: WsWebSocket | undefined
  let isClosed = false
  const closers: (() => void)[] = []
  const closed = () => {
    if (isClosed) return
    isClosed = true
    for (const listener of closers) listener()
  }
  /**
   * Sends ws's close frame and ends the socket behind it, as the old reader did: ws itself waits up to 30 seconds for
   * the other end's close frame, and has no option to wait less. A socket whose answers go unread is cut at once.
   */
  const ending = (code: number) => {
    taken?.close(code)
    socket.end()
  }
  // ws goes on handing over the messages it read before the cut; after it, each is dropped and counted no more.
  let isCut = false
  const cut = (code: number, reason: string, isFlushed = true) => {
    isCut = true
    counted(`refused: ${reason}`)
    if (isFlushed) return ending(code)
    taken?.close(code)
    taken?.terminate()
  }
  let second = 0
  let sent = 0
  /** Counts one message or ping toward the second's 64 KiB; answers false when it is over and the socket was cut. */
  const counts = (length: number): boolean => {
    if (isCut) return false
    const second_ = Math.floor(now() / 1000)
    if (second_ !== second) {
      second = second_
      sent = 0
    }
    sent += Math.max(length, 1)
    if (sent <= maxPerSecond) return true
    cut(1008, 'rate')
    return false
  }
  socket.once('close', closed)
  server.handleUpgrade(request, socket, head ?? Buffer.alloc(0), client => {
    taken = client
    client.on('message', (data: unknown, isBinary: unknown) => {
      const payload = data as Buffer
      if (!counts(payload.length)) return
      if (isBinary) binary(payload)
      else text(payload)
    })
    client.on('ping', (data: unknown) => {
      const payload = data as Buffer
      if (!counts(payload.length)) return
      // A browser that sends pings and reads no pongs is cut before its answers pile up.
      if (unread() > maxFrame) return cut(1008, 'unread', false)
      client.pong(payload)
    })
    client.on('pong', (data: unknown) => void counts((data as Buffer).length))
    client.on('error', (problem: unknown) => {
      const code = (problem as { code?: unknown }).code
      if (isCut) return
      isCut = true
      counted(`refused: ${(typeof code === 'string' && REASONS[code]) || 'frame'}`)
      // ws has sent its close frame for the error; it ends here rather than wait for the other end's.
      socket.end()
    })
    client.on('close', closed)
  })
  const unread = () => (taken ? (taken as unknown as { bufferedAmount: number }).bufferedAmount : socket.writableLength)
  const isOpen = () => !isClosed && taken !== undefined && taken.readyState === taken.OPEN
  return {
    unread,
    text: value => void (isOpen() && taken!.send(JSON.stringify(value))),
    binary: payload => void (isOpen() && taken!.send(payload)),
    end(value) {
      if (!isOpen()) return
      taken!.send(JSON.stringify(value))
      ending(1000)
    },
    destroy() {
      if (taken) taken.terminate()
      else socket.destroy()
    },
    isOpen,
    onClose: listener => void closers.push(listener),
  }
}
