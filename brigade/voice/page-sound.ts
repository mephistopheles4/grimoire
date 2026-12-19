// The PC's Incantation page as a holder of the mic (incantation C28,
// S4 to S6): its one ticket at a time, its one WebSocket at /sound, and the listener's pipe, which it
// shares with the phone listener. Samples go up and lines come down through memory only: no sound, line
// or ticket goes to a file, a log or an answer but `voice_sound`'s to the page signed in now.
//
// Up, from the page: binary samples, and the text `{"played": <line>}`, `{"failed": <line>}` or `{"leave": true}`.
// Down, to the page: a binary message whose first byte is its kind (docs/spec/incantation/03-modules.md, the same as a phone's): 1 a line
// (a 4-byte line number and the WAV), 2 a phone's voice (a speaker byte and 16 kHz samples); and the text `{"stop": <line>}`,
// `{"level": <line>, "db": <gain>, "ms": <ramp>}` (GRIM-429 S6.1),
// `{"ended": true}`, `{"letGo": true}` (with `"refused": true` when the take was not made) or `{"mutedAtPc": <boolean>}`.

import { randomBytes } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { PAGE_HOLDER, textOfDown } from '../service/phone-sound.ts'
import type { Down, PhoneSound, SharedSound } from '../service/phone-sound.ts'
import { refuseUpgrade, soundOf, speakersOf, takeSocket } from '../service/sound-socket.ts'
import type { SoundReader, SoundSocket } from '../service/sound-socket.ts'
import type { WsModule } from '../service/mcp-types.ts'
import { SOUND_REFUSALS, refusalText } from '../service/words.ts'

/** A ticket is good once, for this long (S6.2). */
export const TICKET_MS = 30 * 1000
/** The most a line a page leaves unread may hold before the next one cuts it off: one line of the longest, as for a phone. */
const MAX_UNREAD = 32 * 1024 * 1024

export type PageSound = {
  /** A new ticket of 256 bits for the page `caller`, good once and for 30 seconds. The one it had before is good no more. */
  ticket(caller: object): string
  /** Takes the socket of the page `caller`, signed in now, when its ticket holds and no other socket is open (S6.3). Answers whether it was taken. */
  upgrade(request: IncomingMessage, socket: Duplex, caller: object, head?: Buffer): boolean
  /** Whether the page holds the mic now, as this end of the pipe knows. */
  isHolding(): boolean
  close(): void
}

export function openPageSound({ ws, sound, counted = () => {}, now = Date.now, limits }: {
  /** The pinned `ws` (../service/deps.ts), which reads the page's socket (../service/sound-socket.ts). */
  ws: WsModule
  /** The service's one pipe to the listener. With none, a socket is taken and let go at once. */
  sound?: SharedSound
  /** Hears of one counted event: a refusal by its reason. Nothing else. */
  counted?(what: string): void
  now?(): number
  /** Here for the tests. */
  limits?: { unread?: number }
}): PageSound {
  const tickets = new Map<string, { caller: object; until: number }>()
  /** The one open socket (S6.3). */
  let open: SoundSocket | undefined
  const maxUnread = limits?.unread ?? MAX_UNREAD
  /** The speakers' numbers on the open socket (S8.7.3): new with each socket. */
  let speakers = speakersOf()

  const toPage = (send: (socket: SoundSocket) => void) => {
    if (!open || !open.isOpen()) return
    if (open.unread() > maxUnread) open.destroy()
    else send(open)
  }
  const textTo = (value: object) => toPage(socket => socket.text(value))
  /** Tells the page to let go of the mic (S4.6), and closes its socket: it sends nothing more. */
  const letGo = (value: object = { letGo: true }) => {
    const socket = open
    if (!socket) return
    open = undefined
    socket.end(value)
  }

  const view: PhoneSound | undefined = sound?.join(
    {
      down(_id, what: Down) {
        if ('wav' in what || 'voice' in what) toPage(socket => socket.binary(soundOf(what, speakers)))
        else textTo(textOfDown(what))
      },
      // The listener ended while the page held the mic: voice is off.
      ended: () => letGo({ ended: true }),
      muted: (_id, isMuted) => textTo({ mutedAtPc: isMuted }),
      // 5 seconds with no frame (S4.5). From docs/spec/incantation/03-modules.md no phone takes the mic from the page.
      dropped: () => letGo(),
      // The page waits before it asks again, so a listener that keeps refusing opens no mic each second.
      refused: () => {
        letGo({ letGo: true, refused: true })
        // A `g` again while the page held the mic leaves it the holder under its earlier take; its socket is gone, so it leaves.
        if (view?.holds(PAGE_HOLDER)) view.leave(PAGE_HOLDER)
      },
    },
    id => id === PAGE_HOLDER,
  )

  /** What the page's socket sends, read as ../service/sound-socket.ts reads it. `socket` is the one it comes on. */
  function pageReader(socket: () => SoundSocket | undefined): SoundReader {
    return {
      counted,
      now,
      binary: payload => {
        if (open !== undefined && open === socket()) view?.samples(PAGE_HOLDER, payload)
      },
      text(payload) {
        if (open === undefined || open !== socket()) return
        let said: { played?: unknown; failed?: unknown; leave?: unknown } | undefined
        try {
          said = JSON.parse(payload.toString('utf8')) as typeof said
        } catch {
          // A malformed text frame leaves only a count (claim 7).
          return counted('refused: text')
        }
        if (said?.leave === true) {
          view?.leave(PAGE_HOLDER)
          return letGo()
        }
        const line = said?.played ?? said?.failed
        if (Number.isInteger(line) && (line as number) >= 0 && (line as number) <= 0xffffffff) view?.played(PAGE_HOLDER, line as number, said?.played !== undefined)
        else counted('refused: text')
      },
    }
  }

  return {
    ticket(caller) {
      // One live ticket per page, and none past its time, so asking again and again holds no memory.
      for (const [old, held] of tickets) if (held.caller === caller || held.until < now()) tickets.delete(old)
      const ticket = randomBytes(32).toString('base64url')
      tickets.set(ticket, { caller, until: now() + TICKET_MS })
      return ticket
    },
    upgrade(request, raw, caller, head) {
      const no = (status: number, reason: 'ticket' | 'busy') => {
        counted(`refused: ${reason}`)
        return refuseUpgrade(raw, status, refusalText({ refused: SOUND_REFUSALS[reason] }))
      }
      const protocol = request.headers['sec-websocket-protocol']
      const given = typeof protocol === 'string' && !protocol.includes(',') ? protocol.trim() : ''
      // Good once: it goes at the first try, taken or not.
      const held = tickets.get(given)
      tickets.delete(given)
      if (!held || held.until < now() || held.caller !== caller) return no(401, 'ticket')
      if (open && open.isOpen()) return no(409, 'busy')
      // http's server keeps a socket half open: a page whose end closed with no close frame has gone all the same.
      raw.once('end', () => raw.destroy())
      const socket: SoundSocket = takeSocket(ws, request, raw, head, given, pageReader(() => socket))
      open = socket
      speakers = speakersOf()
      socket.onClose(() => {
        if (open !== socket) return
        open = undefined
        // The page's socket closed: it lets go, and ffmpeg holds the mic again (S4.5).
        view?.leave(PAGE_HOLDER)
      })
      // The socket is the take (S4.2): with no listener to take it, or a refusal, the page lets go at once.
      void (view ? view.takePage(PAGE_HOLDER) : Promise.resolve(false)).then(taken => {
        if (!taken && open === socket) letGo({ letGo: true, refused: true })
        // The socket closed while the pipe was joined: the take holds no socket, so the page leaves at once.
        else if (taken && open === undefined && view?.holds(PAGE_HOLDER)) view.leave(PAGE_HOLDER)
      })
      return true
    },
    isHolding: () => view?.holds(PAGE_HOLDER) === true,
    close() {
      tickets.clear()
      view?.leave(PAGE_HOLDER)
      open?.destroy()
      open = undefined
    },
  }
}
