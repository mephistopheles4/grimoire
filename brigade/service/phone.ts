// The voice behind the phone room's door (./room-door.ts): the Incantation page a phone gets, its mic, its sockets
// and what it hears (docs/spec/incantation/03-modules.md).
// It hears and says nothing itself: a phone's calls go to the same answers as the page on this computer, but for the
// ones a phone may not make.

import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { PAGE_HOLDER, openPhoneSound, textOfDown } from './phone-sound.ts'
import { soundOf, speakersOf, takeSocket } from './sound-socket.ts'
import type { Down, PhoneSound, SharedSound, SoundRoute } from './phone-sound.ts'
import type { SoundReader, SoundSocket, Speakers } from './sound-socket.ts'
import type { WsModule } from './mcp-types.ts'
import { nameOf, tagOf } from './phone-store.ts'
import { openRoomDoor, parsed } from './room-door.ts'
import type { DoorOptions, DoorRoom, DoorSide, PhoneAccess, RoomPhone, Served } from './room-door.ts'
import { openBrigadeRoom, openNoBrigadeRoom } from './phone-brigade.ts'
import type { BrigadeRoomOptions } from './phone-brigade.ts'
import { PHONE_SAYS } from './words.ts'

export type VoiceRoomOptions = {
  /** The pinned `ws` (./deps.ts), which reads the phones' sockets (./sound-socket.ts). */
  ws: WsModule
  /** The page a phone gets, and its `Content-Security-Policy`; the worklet of its mic (S8.1). */
  page: { html: string; policy: string; worklet?: string }
  /** The person's home folder, where the listener's run folder names its pipe (S8.2). With none, a phone cannot take the mic. */
  home?: string
  /** The service's one pipe to the listener, which the PC's page shares (incantation C28). With it, `home` names no pipe of its own. */
  sound?: SharedSound
  /** Answers one call of the voice page, as for the page on this computer. */
  /** `tag` is the calling phone's own, so its view can mark it among those heard (incantation C55). */
  answerPage(body: unknown, tag?: string): Promise<object>
  /** Here for the tests: fewer bytes a phone may leave unread. */
  limits?: { unread?: number }
  /** Here for the tests: wraps the mic's pipe, so a test can hold a take while it joins. */
  wrapSound?(sound: PhoneSound): PhoneSound
}

/** `brigade` is the Brigade page's, which only the Brigade service has: the room of an app's voice server says so in its place. */
export type PhoneOptions = DoorOptions & VoiceRoomOptions & { brigade?: BrigadeRoomOptions }

/** How long a socket whose place a new one took may take to close, after it is told. */
const REPLACED_MS = 1000
/** Bytes a phone may leave unread before the next frame cuts it off: one line of the longest (32 MiB). */
const MAX_UNREAD = 32 * 1024 * 1024
/** What a phone may call (S7.6). `voice_start` and `voice_stop` are not here: a phone neither starts nor stops this computer's voice; its door leaves the room. */
const PAGE_CALLS = new Set(['voice_view', 'voice_next', 'voice_mute'])

/** The phone room as both its hosts open it: the door, with the voice and the Brigade page behind it. */
export const openPhoneAccess = (options: PhoneOptions): PhoneAccess => openRoomDoor(options, [door => openVoiceRoom(options, door), door => (options.brigade ? openBrigadeRoom(options.brigade, door) : openNoBrigadeRoom())])

function openVoiceRoom(options: VoiceRoomOptions, door: DoorSide): DoorRoom {
  const { ws, page, answerPage } = options
  const { now, counted, failed, changed } = door
  const sockets = new Map<string, Set<SoundSocket>>()

  const maxUnread = options.limits?.unread ?? MAX_UNREAD
  /** Sends one message to every open socket of that phone. A phone that leaves a whole line unread is cut off (S7.5). */
  const toPhone = (id: string, send: (socket: SoundSocket) => void) => {
    for (const socket of sockets.get(id) ?? []) {
      if (!socket.isOpen()) continue
      if (socket.unread() > maxUnread) {
        closedHere.add(socket)
        counted('closed: unread')
        socket.destroy()
      } else send(socket)
    }
  }
  const textTo = (id: string, value: object) => toPhone(id, socket => socket.text(value))
  /** Each live socket's speaker numbers (S8.7.3). */
  const speakers = new WeakMap<SoundSocket, Speakers>()
  /** The live sockets on `/socket`, the path a phone's mic goes up (S7.6); the rest are on `/listen`. */
  const micSockets = new WeakSet<SoundSocket>()
  /** The sockets this end closed, or counted already: their close is no drop of its own. */
  const closedHere = new WeakSet<SoundSocket>()
  /** Sends a line or a voice to every open socket of that phone, each with its kind byte and its own speaker numbers (S8.7.3). */
  const soundTo = (id: string, what: { wav: Buffer; line: number } | { voice: Buffer; speaker: number }) =>
    toPhone(id, socket => socket.binary(soundOf(what, speakers.get(socket) ?? speakersOf())))
  // Every phone's mic at once (S6.7, S8.3): each one's samples go to the listener, and every line and voice comes back to every phone that hears (S8.7).
  const route: SoundRoute = {
    down(id, what: Down) {
      if ('stop' in what || 'level' in what) textTo(id, textOfDown(what))
      else soundTo(id, what)
    },
    ended: id => textTo(id, { ended: true }),
    // The listener's word on the holder (S8.3): the person's mute holds over it, or it was let go after the quiet time.
    muted: (id, isMuted) => textTo(id, { mutedAtPc: isMuted }),
    dropped: id => {
      counted('closed: quiet')
      textTo(id, { dropped: true })
    },
  }
  // The service's one pipe to the listener, shared with the PC's page, or one of its own (the tests).
  const madeSound: PhoneSound | undefined = options.sound
    ? options.sound.join(route, id => id !== PAGE_HOLDER)
    : options.home === undefined ? undefined : openPhoneSound({ home: options.home, ...route })
  const sound = madeSound && options.wrapSound ? options.wrapSound(madeSound) : madeSound

  /** Tells each open page that the room closed, with the word that ends voice, before its socket closes (S4.3). */
  async function closing(): Promise<void> {
    // No mic is heard from here on, whether its page closes or not.
    for (const id of sound?.holders() ?? []) sound?.leave(id)
    const closed: Promise<void>[] = []
    for (const set of sockets.values()) {
      for (const socket of set) {
        if (!socket.isOpen()) continue
        closedHere.add(socket)
        closed.push(new Promise(done => socket.onClose(done)))
        socket.end({ ended: true })
      }
    }
    await Promise.all(closed)
  }

  function cut(): void {
    for (const id of sound?.holders() ?? []) sound?.leave(id)
    for (const set of sockets.values()) {
      for (const socket of set) {
        closedHere.add(socket)
        socket.destroy()
      }
    }
    sockets.clear()
  }

  function dropPhone(id: string): void {
    sound?.leave(id)
    for (const socket of sockets.get(id) ?? []) {
      closedHere.add(socket)
      socket.destroy()
    }
    sockets.delete(id)
  }

  /** The page, whose one script by path is the mic's worklet, at this host's own address (S7.7). */
  function pageFor(host: string) {
    const policy = page.worklet === undefined ? page.policy : page.policy.replace('script-src ', `script-src https://${host}/worklet.js `)
    return { body: page.html, type: 'text/html; charset=utf-8', policy }
  }

  async function call(phone: RoomPhone, { tool, inputs }: { tool?: unknown; inputs?: unknown }): Promise<object> {
    if (tool === 'phone_take') return take(phone, (inputs as { person?: unknown } | null)?.person)
    if (tool === 'phone_leave') {
      sound?.leave(phone.id)
      return { data: {} }
    }
    // A joined phone shows the code, to share the room as the PC's popup does (S6.1). It goes to that phone alone.
    if (tool === 'phone_share') {
      const code = door.code()
      return code === undefined ? { refused: PHONE_SAYS.failed } : { data: { code } }
    }
    if (typeof tool !== 'string' || !PAGE_CALLS.has(tool)) {
      counted('refused: call')
      return { refused: PHONE_SAYS.call }
    }
    // Each mute is one device's (S8.3): a joined page mutes its own mic and its own speaker, on that page, and never
    // this computer's mic or its voice for everyone (GRIM-327, the owner: "It's supposed to mute the speaker, not you").
    if (tool === 'voice_mute') return { refused: PHONE_SAYS.unmute }
    try {
      const answer = await answerPage({ tool, inputs }, tagOf(phone))
      return tool === 'voice_view' ? withMic(answer, phone) : answer
    } catch (problem) {
      failed('phone call', problem)
      return { refused: PHONE_SAYS.failed }
    }
  }

  /** **Use this phone** (S6.7, S8.3): this phone's mic is heard beside the others, and takes nothing from any device; at most 6 phones'. The person may give a name first, by Join's own rules (S6.1). */
  async function take(phone: RoomPhone, person: unknown): Promise<object> {
    if (![...(sockets.get(phone.id) ?? [])].some(socket => micSockets.has(socket))) return { refused: PHONE_SAYS.noSocket }
    let named = phone
    // A guest at Who's speaking?, or any phone back from the door. The name alone changes: its id, key and mark stay.
    if (person !== undefined && person !== '') {
      const name = nameOf(person)
      // The owner's display name is refused in its own words, as at Join (S6.8.4); a phone marked This is me is left out.
      if (name !== null && name !== '' && !phone.mine && door.isOwners(name)) return { refused: PHONE_SAYS.ownerName }
      const renamed = name === null || name === '' ? undefined : door.rename(phone.id, name)
      if (!renamed) return { refused: PHONE_SAYS.name }
      named = renamed
      changed()
    }
    const taken = sound ? await sound.take(phone.id, tagOf(named)) : 'off'
    if (taken === 'full') return { refused: PHONE_SAYS.talking }
    if (!sound || taken !== 'open') return { refused: PHONE_SAYS.voiceOff }
    // A mark changed while the pipe was being joined: the listener hears the tag as it is now.
    const now = door.list().find(p => p.id === phone.id)
    if (now && tagOf(now) !== tagOf(named)) sound.retag(phone.id, tagOf(now))
    return { data: { person: named.person, isGuest: named.isGuest } }
  }

  /**
   * A phone's view of the page, with whether its own mic is open (S6.7). It names no other phone: every mic is open at
   * once, and the page has no "has the mic" line.
   */
  function withMic(answer: object, phone: RoomPhone): object {
    const data = (answer as { data?: unknown }).data
    if (sound === undefined || typeof data !== 'object' || data === null) return answer
    return { ...answer, data: { ...data, phoneMic: { isMine: sound.holds(phone.id) } } }
  }

  // --- the WebSocket (S6.3, S7.5) ---

  function takeUpgrade({ id }: RoomPhone, request: IncomingMessage, raw: Duplex, head: Buffer, ticket: string): void {
    // `/socket` carries the phone's mic up; `/listen` opens no mic and only hears (S7.6, S8.7.4).
    const isMic = request.url === '/socket'
    // `ws` takes the socket now, answering with the ticket as its protocol, and reads it as ./sound-socket.ts says.
    // A refusal that closes it is counted by its own reason.
    const count = (what: string) => {
      closedHere.add(socket)
      counted(what)
    }
    const socket: SoundSocket = takeSocket(ws, request, raw, head, ticket, isMic ? phoneReader(id, count) : listenReader(() => socket, count))
    if (isMic) micSockets.add(socket)
    speakers.set(socket, speakersOf())
    // One live socket a phone, `/socket` or `/listen`: a new one, as after a page reload or a mic closed, takes the place of the one before.
    const own = sockets.get(id) ?? new Set()
    for (const old of own) {
      // Told why, so that a second page of this phone does not take the socket back.
      closedHere.add(old)
      old.end({ replaced: true })
      setTimeout(() => old.destroy(), REPLACED_MS).unref()
    }
    own.clear()
    own.add(socket)
    sockets.set(id, own)
    sound?.hear(id, true)
    socket.onClose(() => {
      if (!closedHere.has(socket)) counted('closed: socket')
      own.delete(socket)
      // A phone with no socket left on `/socket` lets go of its mic (S8.3); one with no socket at all hears no more.
      if (![...own].some(other => micSockets.has(other))) sound?.leave(id)
      if (own.size === 0 && sockets.get(id) === own) sound?.hear(id, false)
    })
  }

  /** The phone's messages, read as ./sound-socket.ts reads them: samples from the phone that holds the mic, and how its lines ended. */
  function phoneReader(id: string, counted: (what: string) => void): SoundReader {
    return {
      counted,
      now,
      // Binary: the phone's samples, which go on only from the phone that holds the mic (S8.1).
      binary: payload => sound?.samples(id, payload),
      // Text: how a line ended on the phone, `{"played": <line>}` or `{"failed": <line>}`. Anything else is dropped.
      text(payload) {
        const said = parsed(payload.toString('utf8')) as { played?: unknown; failed?: unknown } | undefined
        const line = said?.played ?? said?.failed
        if (Number.isInteger(line) && (line as number) >= 0 && (line as number) <= 0xffffffff) sound?.played(id, line as number, said?.played !== undefined)
      },
    }
  }

  /** A `/listen` socket's messages (S7.6): a `played` or `failed` text, which is dropped, as the line ends on the PC; any other message closes it. */
  function listenReader(socket: () => SoundSocket, counted: (what: string) => void): SoundReader {
    const refuse = () => {
      counted('refused: listen')
      socket().destroy()
    }
    return {
      counted,
      now,
      binary: refuse,
      text(payload) {
        const said = parsed(payload.toString('utf8')) as { played?: unknown; failed?: unknown } | undefined
        const line = said?.played ?? said?.failed
        if (!(Number.isInteger(line) && (line as number) >= 0 && (line as number) <= 0xffffffff)) refuse()
      },
    }
  }

  return {
    pages: new Map<string, Served>([
      ['/', pageFor],
      ['/worklet.js', () => (page.worklet === undefined ? undefined : { body: page.worklet, type: 'text/javascript; charset=utf-8', policy: undefined })],
    ]),
    calls: new Map([['/call', call]]),
    sockets: { paths: ['/socket', '/listen'], take: takeUpgrade },
    mark: door => sound?.voiceMark(door) ?? '',
    closing,
    cut,
    drop: dropPhone,
    guests: count => sound?.room(count),
    retag: (id, tag) => sound?.retag(id, tag),
    close: () => sound?.close(),
  }
}
