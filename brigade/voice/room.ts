// The phone room of voice in Codex or Antigravity (docs/spec/incantation/03-modules.md):
// the voice server hosts it itself, from the Brigade service's own modules, on the pipe its listener gave it, so it
// needs no Brigade service. It is off at each start, its switch lives in memory alone, and only the holder of
// `phone-host.lock` opens it. It logs fixed words only, and counts nothing.

import { randomBytes } from 'node:crypto'
import { readSpeakers } from '../service/mic.ts'
import type { Mic } from '../service/mic.ts'
import type { Host } from '../service/wire.ts'
import { openPhoneAccess } from '../service/phone.ts'
import type { PhoneOptions } from '../service/phone.ts'
import type { PhoneAccess } from '../service/room-door.ts'
import { shownPhones } from '../service/phone-calls.ts'
import { openPhoneCertificate } from '../service/phone-certificate.ts'
import { openMemoryCertificate } from '../service/phone-memory-certificate.ts'
import { interfacesNow, readNetwork } from '../service/phone-network.ts'
import { openSharedSound } from '../service/phone-sound.ts'
import type { PipeAt, SharedSound } from '../service/phone-sound.ts'
import { PHONE_HOST_SAYS } from '../service/words.ts'
import { inRoom, micOfRoom, namedLines, NO_OWNER_NAME, speakersOf } from './browser.ts'
import type { Line, Multiplayer } from './browser.ts'
import { phoneVoicePage } from './page.ts'
import { readWispSettings } from './settings.ts'
import type { WsModule } from '../service/mcp-types.ts'

/** How long a phone's wait for voice to start or end lasts, and how often it looks, as the service's page has it. */
const NEXT_MS = 9 * 1000
const LOOK_MS = 250

/** What the room reads of the voice that hosts it. Nothing here gives a phone a line meant for the chat. */
export type RoomVoice = {
  isOn(): boolean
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
  phone?: Partial<Pick<PhoneOptions, 'readNetwork' | 'interfaces' | 'certificate' | 'newCode' | 'lock' | 'limits' | 'recheckMs' | 'oneNetwork'>>
}

export type Room = {
  /**
   * The page's `voice_multiplayer`: the switch, the owner's display name, or one Remove. No join code, S6.2's safe form,
   * unless `isPopOut`: the pop-out page in the browser alone gets it (S4.4), and alone renews, erases and marks a phone
   * as the owner's (GRIM-514).
   */
  multiplayer(change: RoomChange, isPopOut?: boolean): Promise<Multiplayer | { refused: string }>
  isOn(): boolean
  ownerName(): string | undefined
  /** How many phones are joined: `speakers` go to the pages only while one is (incantation C55). */
  joined(): number
  /** Here for the tests: the phone access, and a phone's call as phone.ts hands it on. */
  access(): PhoneAccess
  phonePage(body: unknown, tag?: string): Promise<object>
  /** Turns the room off, frees its port and lets the lock go. */
  close(): Promise<void>
}

/** One change of the popup's. `renew`, `erase`, `link` and `mark` with `mine` come from the pop-out page alone. */
export type RoomChange = { isOn?: boolean; owner?: string; remove?: string; renew?: true; erase?: true; mark?: string; mine?: boolean; link?: true }

export function openRoom({ ws, depsDir, home, folder, port, at, voice, app, chatName, changed, failed, sound: shared, phone: given = {} }: RoomOptions): Room {
  /** The popup's handle of each joined phone, for this room alone: random, so no store id reaches the page (docs/spec/incantation/03-modules.md). */
  const refs = new Map<string, string>()
  const refOf = (id: string): string => refs.get(id) ?? (refs.set(id, randomBytes(8).toString('hex')), refs.get(id) as string)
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
    ...(given.lock ? { lock: given.lock } : {}),
    ...(given.limits ? { limits: given.limits } : {}),
    ...(given.recheckMs ? { recheckMs: given.recheckMs } : {}),
    page: phoneVoicePage(depsDir),
    home,
    sound,
    keepsSwitch: false,
    hostSays: PHONE_HOST_SAYS.service,
    answerPage: (body, tag) => phonePage(body, tag),
    // Fixed words alone: no error text, address, port, path, name, code or ticket (S4.2).
    failed: what => failed(`phone room: ${what === 'phone call' ? 'a call failed' : 'a check failed'}`),
    changed: () => {
      const isOn = access.status().isOn
      if (isOn === wasOn) return
      wasOn = isOn
      changed(isOn)
    },
  })

  const ownerName = () => access.ownerName()
  const joined = () => (access.status().isOn ? access.status().phones.length : 0)

  /**
   * A phone's view of the page (S6.3): the lines, the speakers and the owner's display name. Never the sentence, a label
   * or its code, `missed`, `notices`, `wisp`, `micFrom`, or a line taken from the queue to the chat.
   */
  function phoneView(me: string | undefined): object {
    const host = { host: ownerName() ?? NO_OWNER_NAME }
    // GRIM-429 S3.3a: while debug mode is on, a guest's page shows the badge; the phone learns this flag alone.
    const debug = readWispSettings(home).debugTrace ? { debug: true } : {}
    const now = voice()
    if (!now?.isOn()) return { data: { state: 'ready', ...host, ...debug } }
    const { mic: own, said, lines } = now.view()
    const mic = own && micOfRoom(own)
    const isHearing = mic?.word === 'hearing'
    const speakers = isHearing && joined() > 0 ? { speakers: speakersOf(readSpeakers(home), ownerName(), me) } : {}
    return {
      data: {
        state: 'on', mic, heard: '', said: [...(said ?? [])],
        lines: namedLines(lines ?? [], ownerName(), chatName(), true),
        missed: [], notices: [], ...inRoom(app, home), ...host, ...speakers, ...debug,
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

  /** What a phone may call, which phone.ts has already narrowed to `voice_view` and `voice_next` (docs/spec/incantation/03-modules.md). */
  async function phonePage(body: unknown, tag?: string): Promise<object> {
    const { tool, inputs } = (body ?? {}) as { tool?: unknown; inputs?: { isOn?: unknown } }
    if (tool === 'voice_view') return phoneView(tag)
    if (tool === 'voice_next') return phoneNext(inputs?.isOn)
    return { refused: PHONE_HOST_SAYS.service }
  }

  return {
    async multiplayer({ isOn, owner, remove, renew, erase, mark, mine, link }, isPopOut = false) {
      if (isClosed) return { refused: PHONE_HOST_SAYS.service }
      const elsewhere = access.elsewhere()
      if (elsewhere) return { refused: elsewhere }
      const refused = owner === undefined ? undefined : access.setOwnerName(owner)
      if (refused) return refused
      const idOf = (given: string | undefined) => (given === undefined ? undefined : [...refs].find(([, ref]) => ref === given)?.[0])
      const removed = idOf(remove)
      if (removed !== undefined) {
        access.disconnect(removed)
        refs.delete(removed)
      }
      const marked = isPopOut ? idOf(mark) : undefined
      if (marked !== undefined) access.mark(marked, mine === true)
      // A certificate that could not be made leaves the old one serving, so the page says which it was.
      const old = access.status().sha256
      const made = isPopOut && renew ? (await access.renew()).sha256 : undefined
      if (isPopOut && erase) {
        await access.erase()
        refs.clear()
      }
      // Only while voice is on (S9: no phone room while voice is off).
      const wantsOn = isOn === true && voice()?.isOn() === true
      const status = isPopOut && link ? await access.link() : isOn === undefined ? access.status() : wantsOn ? await access.on() : await access.off()
      const name = ownerName()
      const code = isPopOut ? access.joinCode() : undefined
      return {
        isOn: status.isOn,
        ...(status.oneNetwork ? { oneNetwork: status.oneNetwork } : {}),
        ...(code ? { code } : {}),
        ...(isPopOut && status.once ? { once: status.once } : {}),
        ...(isPopOut ? { controls: true as const } : {}),
        ...(isPopOut && renew ? { renewed: made !== undefined && made !== old } : {}),
        ...(status.link ? { link: status.link } : {}),
        ...(status.why ? { why: status.why } : {}),
        ...(name ? { owner: name } : {}),
        joined: shownPhones(status, name).map((shown, i) => ({ ...shown, ref: refOf(status.phones[i]!.id), ...(isPopOut && status.phones[i]!.mine ? { mine: true as const } : {}) })),
      }
    },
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
