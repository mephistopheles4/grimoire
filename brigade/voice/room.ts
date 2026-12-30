// The phone room of voice in Codex or Antigravity (docs/spec/incantation/03-modules.md):
// the voice server hosts it itself, from the Brigade service's own modules, on the pipe its listener gave it, so it
// needs no Brigade service. It is off at each start, its switch lives in memory alone, and only the holder of
// `phone-host.lock` opens it. It logs fixed words only, and counts nothing.

import { readSpeakers } from '../service/mic.ts'
import type { Mic } from '../service/mic.ts'
import type { Host } from '../service/wire.ts'
import { openPhoneAccess } from '../service/phone.ts'
import type { PhoneOptions } from '../service/phone.ts'
import { joinedIn } from '../service/room-door.ts'
import type { After, PhoneAccess } from '../service/room-door.ts'
import { openRoomSwitch } from '../service/room-switch.ts'
import type { RoomSwitch } from '../service/room-switch.ts'
import { openPhoneCertificate } from '../service/phone-certificate.ts'
import { openMemoryCertificate } from '../service/phone-memory-certificate.ts'
import { interfacesNow, readNetwork } from '../service/phone-network.ts'
import { openSharedSound } from '../service/phone-sound.ts'
import type { PipeAt, SharedSound } from '../service/phone-sound.ts'
import { PHONE_HOST_SAYS, VOICE_PAGE_SAYS, voiceListRefusal } from '../service/words.ts'
import { inRoom, micOfRoom, namedLines, NO_OWNER_NAME, roomChange, speakersOf } from './browser.ts'
import type { Line } from './browser.ts'
import { phoneVoicePage } from './page.ts'
import { readWispSettings } from './settings.ts'
import type { WsModule } from '../service/mcp-types.ts'

/** How long a phone's wait for voice to start or end lasts, and how often it looks, as the service's page has it. */
const NEXT_MS = 9 * 1000
const LOOK_MS = 250

/** What the room reads of the voice that hosts it. Nothing here gives a phone a line meant for the chat. */
export type RoomVoice = {
  isOn(): boolean
  /** The page's `voice_chats` (./chats.ts): who is in the voice room, who can join, and a press that changes it. */
  chats(inputs: unknown): Promise<object>
  /** Ends voice for everyone, and with it this room. */
  stop(): void
  /** Reads, changes or previews the Wisp settings, as the app's page does. */
  settings(inputs: unknown): Promise<object>
  /** "What was said" and the mic, as the PC's page has them, with no notice, mark, code or label. */
  view(): { mic?: Mic | null; said?: string[]; lines?: readonly Line[] }
}

export type RoomOptions = {
  /** The pinned `ws` (../service/deps.ts), which reads the phones' sockets. */
  ws: WsModule
  /** The folder of the pinned packages (../service/deps.ts): the phone page's QR code and the in-memory certificate's package come from there. */
  depsDir: string
  /** The person's home folder: the listener's state, for the speakers and the run folder's pipe names. */
  home: string
  /** The Brigade service's state folder: the lock, `phones.json`, `phone-owner.json` and the certificate. */
  folder: string
  port: number
  /** The pipe the listener gave this server in its first line (S4.1), or undefined while there is none. */
  at(): PipeAt | undefined
  voice(): RoomVoice | undefined
  /** The app that runs voice, for who is in the voice room. */
  app: Host
  /** The familiar's name, for the chat's lines. */
  chatName(): string
  /** The room opened or closed: the page shows it, and the chat gets its notice (S4.6). */
  changed(isOn: boolean): void
  /** Writes one fixed line to stderr. */
  failed(what: string): void
  /** The voice's one connection to the listener's pipe, which the pop-out page's mic shares (S4.4). Its caller closes it. With none, the room opens its own. */
  sound?: SharedSound
  /** Here for the tests. */
  phone?: Partial<Pick<PhoneOptions, 'readNetwork' | 'interfaces' | 'certificate' | 'newCode' | 'lock' | 'limits' | 'recheckMs' | 'oneNetwork' | 'ownName' | 'tailscale'>>
}

export type Room = {
  /**
   * The page's `voice_multiplayer`: one change of the popup's (../service/room-switch.ts).
   */
  multiplayer: RoomSwitch
  isOn(): boolean
  ownerName(): string | undefined
  /** How many phones are joined: `speakers` go to the pages only while one is (incantation C55). */
  joined(): number
  /** Here for the tests: the phone access, and a phone's call as phone.ts hands it on. */
  access(): PhoneAccess
  phonePage(body: unknown, tag?: string, after?: After, phone?: string): Promise<object>
  /** Turns the room off, frees its port and lets the lock go. */
  close(): Promise<void>
}

export function openRoom({ ws, depsDir, home, folder, port, at, voice, app, chatName, changed, failed, sound: shared, phone: given = {} }: RoomOptions): Room {
  let wasOn = false
  let isClosed = false

  const sound = shared ?? openSharedSound({ home, at })
  // Windows marks a network Private; elsewhere the room holds to the one it was turned on for (docs/adr/0086).
  const oneNetwork = given.oneNetwork ?? process.platform !== 'win32'
  const access = openPhoneAccess({
    ws,
    folder,
    port,
    readNetwork: given.readNetwork ?? (() => readNetwork()),
    interfaces: given.interfaces ?? interfacesNow,
    certificate: given.certificate ?? (oneNetwork ? openMemoryCertificate({ depsDir }) : openPhoneCertificate(folder)),
    oneNetwork,
    ...(given.newCode ? { newCode: given.newCode } : {}),
    ...(given.ownName ? { ownName: given.ownName } : {}),
    ...(given.tailscale ? { tailscale: given.tailscale } : {}),
    ...(given.lock ? { lock: given.lock } : {}),
    ...(given.limits ? { limits: given.limits } : {}),
    ...(given.recheckMs ? { recheckMs: given.recheckMs } : {}),
    page: phoneVoicePage(depsDir),
    home,
    sound,
    keepsSwitch: false,
    hostSays: PHONE_HOST_SAYS.service,
    answerPage: phonePage,
    // Fixed words alone: no error text, address, port, path, name, code or ticket (S4.2).
    failed: what => failed(`phone room: ${what === 'phone call' ? 'a call failed' : what === 'phone renewal' ? 'the certificate was not renewed' : 'a check failed'}`),
    changed: () => {
      const isOn = access.status().isOn
      if (isOn === wasOn) return
      wasOn = isOn
      changed(isOn)
    },
  })

  const ownerName = () => access.ownerName()
  const joined = () => joinedIn(access.status())

  /**
   * A phone's view of the page (S6.3): the lines, the speakers and the owner's display name. Never the sentence, a label
   * or its code, `missed`, `notices`, `micFrom`, or a line taken from the queue to the chat.
   */
  function phoneView(me: string | undefined): object {
    const host = { host: ownerName() ?? NO_OWNER_NAME }
    const wisp = readWispSettings(home)
    // GRIM-429 S3.3a: while debug mode is on, a phone's page shows the badge.
    const debug = wisp.debugTrace ? { debug: true } : {}
    const now = voice()
    if (!now?.isOn()) return { data: { state: 'ready', ...host, wisp, ...debug } }
    const { mic: own, said, lines } = now.view()
    const mic = own && micOfRoom(own)
    const isHearing = mic?.word === 'hearing'
    const speakers = isHearing && joined() > 0 ? { speakers: speakersOf(readSpeakers(home), ownerName(), me) } : {}
    return {
      data: {
        state: 'on', mic, heard: '', said: [...(said ?? [])],
        lines: namedLines(lines ?? [], ownerName(), chatName(), true),
        missed: [], notices: [], ...inRoom(app, home), ...host, ...speakers, wisp, ...debug,
      },
    }
  }

  /** A phone's wait: it answers when voice is no longer as the phone knows it, at the latest after `NEXT_MS`. */
  function phoneNext(isOn: unknown): Promise<object> {
    const isOnNow = () => voice()?.isOn() === true
    return new Promise(done => {
      const end = () => {
        clearInterval(looks)
        clearTimeout(patience)
        done({ data: { isOn: isOnNow() } })
      }
      const looks = setInterval(() => void (isOnNow() !== isOn && end()), LOOK_MS)
      const patience = setTimeout(end, NEXT_MS)
      if (isOnNow() !== isOn) end()
    })
  }

  /** What a phone may call, which phone.ts has already narrowed (docs/spec/incantation/03-modules.md). */
  async function phonePage(body: unknown, tag?: string, after?: After, phone?: string): Promise<object> {
    const { tool, inputs } = (body ?? {}) as { tool?: unknown; inputs?: { isOn?: unknown } }
    if (tool === 'voice_view') return phoneView(tag)
    if (tool === 'voice_next') return phoneNext(inputs?.isOn)
    if (tool === 'voice_multiplayer') {
      const change = roomChange(inputs)
      if (!change) return { refused: VOICE_PAGE_SAYS.tool }
      const answer = await multiplayer(change, { hasControls: true, after, phone })
      return 'refused' in answer ? answer : { data: answer }
    }
    if (tool === 'voice_settings') return (await voice()?.settings(inputs ?? {})) ?? { refused: PHONE_HOST_SAYS.service }
    if (tool === 'voice_stop') {
      // The room ends with voice, so the phone gets its answer first.
      const stop = async () => voice()?.stop()
      if (after) after(stop)
      else await stop()
      return { data: {} }
    }
    // This room is here only while voice is on.
    if (tool === 'voice_start' && voice()?.isOn()) return { data: {} }
    if (tool === 'voice_chats') return (await voice()?.chats(inputs)) ?? { refused: voiceListRefusal('voice-off') }
    return { refused: PHONE_HOST_SAYS.service }
  }

  // Only while voice is on (S9: no phone room while voice is off).
  const press = openRoomSwitch({ access: () => access, canOpen: () => voice()?.isOn() === true })
  const multiplayer: RoomSwitch = async (change, given) => (isClosed ? { refused: PHONE_HOST_SAYS.service } : press(change, given))

  return {
    multiplayer,
    isOn: () => access.status().isOn,
    ownerName,
    joined,
    access: () => access,
    phonePage,
    async close() {
      if (isClosed) return
      isClosed = true
      try {
        await access.off()
      } catch {
        failed('phone room: it did not close cleanly')
      }
      access.close()
      if (!shared) sound.close()
    },
  }
}
