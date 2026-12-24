// The voice server's rules (docs/spec/incantation/03-modules.md to S5.4): which client gets
// its tools, whose call each one is, and what opens the mic. No input of the model's tools opens
// it or undoes its mute, and no answer to the model holds heard words: those reach the chat as
// the page's message alone.

import { randomBytes } from 'node:crypto'
import { homedir } from 'node:os'
import { RESOURCE_MIME_TYPE } from '../panel/app-library.ts'
import { HOST_MARK } from '../panel/assemble.ts'
import { senderOf } from '../service/hosts.ts'
import { readMic as readOwnMic, readMicFrom, readPageMic, readSpeakers } from '../service/mic.ts'
import { ownPlace, readSettings, VERSION } from '../service/names.ts'
import { makeOpener } from '../service/opener.ts'
import type { Opener } from '../service/opener.ts'
import { openSharedSound, pipeFromHolder } from '../service/phone-sound.ts'
import type { PipeAt, SharedSound } from '../service/phone-sound.ts'
import { openWeb } from '../service/web.ts'
import type { Web } from '../service/web.ts'
import type { BrigadeDeps, JsonRpcMessage, RequestHandlerExtra } from '../service/mcp-types.ts'
import { hostOf, protocolOf, showsPages } from '../service/wire.ts'
import type { Host, Message } from '../service/wire.ts'
import { LABEL } from '../voice-relay.ts'
import { inRoom, namedLines, speakersOf } from './browser.ts'
import { openListener, runGuard, runListener, SKILL } from './listener.ts'
import { openRoom } from './room.ts'
import type { Room, RoomChange, RoomOptions } from './room.ts'
import { browserVoicePage, KEY_MARK, voicePage } from './page.ts'
import { keptPagePort } from './page-port.ts'
import { openPageSound } from './page-sound.ts'
import type { PageSound } from './page-sound.ts'
import { applyWispPatch, readWispSettings, runOffVoicePreview, validateWispAction } from './settings.ts'
import { openSetup } from './setup.ts'
import type { RunSetup, SetupAnswer, StartSetup } from './setup.ts'
import { ELSEWHERE, MAX_LINE, modelTools, OPENED, PAGE_URI, pageTools, POPOUT_SOUND, POPPED_OUT, REFUSED, sentenceOf, VOICE_ROOM } from './tools.ts'
import { ENDS, randomMark, startVoice } from './voice.ts'
import type { Say, Voice } from './voice.ts'

export type ServerOptions = {
  /** Brigade's pinned packages (../service/deps.ts): the MCP SDK dispatches every call after `initialize`, and the page carries ext-apps' App class from their folder. */
  deps: BrigadeDeps
  /** Its registration is Codex's. */
  isCodex: boolean
  /** A member of a brigade has no owner at its side, so it gets nothing. */
  isMember: boolean
  /** Home folder for Incantation settings and scripts (defaults to homedir()). */
  home?: string
  /** The rest is replaced in the tests. */
  listen?: typeof runListener
  guard?: typeof runGuard
  readMic?: () => ReturnType<typeof readOwnMic>
  applySettings?: typeof applyWispPatch
  previewOffVoice?: typeof runOffVoicePreview
  /** The phone room (docs/spec/incantation/03-modules.md): `VOICE_ROOM` unless a test says otherwise. */
  hasRoom?: boolean
  /** Here for the tests: the room's folder, port, network, certificate and lock. */
  room?: Partial<Pick<RoomOptions, 'folder' | 'port' | 'phone'>>
  /** Where the room's fixed error words go: stderr. */
  failed?(line: string): void
  /** Here for the tests: what opens the pop-out page's link (S4.4). */
  opener?: Opener
  /** Here for the tests: what runs setup.mjs for the setup wizard (incantation C57). */
  setupRun?: RunSetup
  setupStart?: StartSetup
}

export type Server = {
  /** The answer to one JSON-RPC message, or undefined for one that asks for none. */
  answer(message: Message | undefined): Promise<Message | undefined>
  /** Ends the listener, and closes the phone room: its port, its phones and its lock (docs/spec/incantation/03-modules.md). */
  close(): Promise<void>
}

const MIME = RESOURCE_MIME_TYPE
/** What the app reads of the page before it draws it. Codex gives it a place beside the chat. */
const looks = (app: Host) => ({
  ui: { prefersBorder: false },
  ...(app === 'codex' ? { 'openai/ui': { availableDisplayModes: ['inline', 'fullscreen'], preferredDisplayMode: 'fullscreen' } } : {}),
})

type Args = { [input: string]: unknown }
/** `data` is for the page alone. */
type Given = { text: string; data?: object; isError?: boolean }

const refused = (text: string): Given => ({ text, isError: true })
const done = (data: object): Given => ({ text: 'ok', data })
/** The one word that a page gets when voice is on and not its own. */
const elsewhere: Given = { text: 'elsewhere', data: { state: 'elsewhere' } }

const REF = /^[0-9a-f]{16}$/
/** How long the pop-out page's wait for voice to start or end lasts, and how often it looks, as browser.ts has it. */
const NEXT_MS = 9 * 1000
const LOOK_MS = 250
const MUTES = ['mute', 'unmute', 'mute-voice', 'unmute-voice']
/** How long the pop-out page's last answer has to go out before its server closes, as browser.ts has it. */
const POP_OUT_MS = 200

/** A refusal for the pop-out page's mic, its reason and its next step apart, as page-mic.js reads them. */
const noSound = (why: keyof typeof POPOUT_SOUND) => {
  const [refused, next] = POPOUT_SOUND[why].split('\nNEXT: ') as [string, string]
  return { refused, next }
}

/**
 * A call's `arguments` or `_meta` that is not an object. The SDK parses each request against its schema before any handler
 * (Protocol.setRequestHandler) and answers a mismatch as an internal error in zod's words; the voice server answers it itself.
 */
const isRecord = (value: unknown): value is Args => value !== null && typeof value === 'object' && !Array.isArray(value)

/** An error the SDK sends as it is: its code and these words. Its McpError would put `MCP error <code>:` before them. */
const failure = (code: number, message: string) => Object.assign(new Error(message), { code })

export function openServer({ deps, isCodex, isMember, home = homedir(), listen = runListener, guard = runGuard, readMic = () => readOwnMic(home), applySettings = applyWispPatch, previewOffVoice = runOffVoicePreview, hasRoom = VOICE_ROOM, room: roomGiven = {}, failed = line => void process.stderr.write(`${line}\n`), opener: openerGiven, setupRun, setupStart }: ServerOptions): Server {
  const PAGE_TOOLS = pageTools(hasRoom)
  /** Set once a client that can show pages has said so. */
  let host: Host | undefined
  /** Read once, so every page of a connection is the same one. */
  let page: string | undefined
  /** What the guard said last: 'ok', or what is missing. */
  let setup = 'ok'
  /** Whether the model's last `open_voice` asked for the setup, as `/incantation install` does: the page opens on its summary (incantation C64). */
  let isSetupAsked = false
  let voice: Voice | undefined
  /** Serializes settings writes and previews. */
  let settingsTurn: Promise<unknown> = Promise.resolve()
  let isPreviewing = false
  function inTurn<T>(fn: () => Promise<T>): Promise<T> {
    const next = settingsTurn.then(fn, fn)
    settingsTurn = next.catch(() => {})
    return next
  }
  const code = randomMark(6)
  const ownApp: Host = isCodex ? 'codex' : 'antigravity'
  const label = isCodex ? `${LABEL.slice(0, -1)} ${code}]` : LABEL
  /** The phone room of this voice, from the owner's first press: none at each start (S4.2). */
  let room: Room | undefined
  /** The pipe the listener of this voice gave in its first line (S4.1): its token is in memory alone. */
  let phoneAt: PipeAt | undefined
  /** This voice's one connection to that pipe, which the room and the pop-out page's mic share; made at the first need. */
  let sound: SharedSound | undefined
  /** The chat that asked to open the browser: the page answers for that chat's voice alone. */
  let popChat: string | undefined
  /** The pop-out page's one web server, made at the first press. */
  let web: Web | undefined
  /** The pop-out page's mic (S4.4): its tickets and its one socket, for this voice alone. */
  let pageSound: PageSound | undefined
  const soundNow = () => (sound ??= openSharedSound({ home, at: () => phoneAt }))
  const pageSoundNow = () => (pageSound ??= openPageSound({ ws: deps.ws, sound: soundNow() }))
  const stateFolder = () => roomGiven.folder ?? ownPlace(undefined, home).folder
  /** The setup wizard's acts (incantation C57). Voice on in any chat or app holds the mic. */
  const wizard = openSetup({ home, isVoiceOn: () => voice?.isActive() === true || Boolean(readMic()), ...(setupRun ? { run: setupRun } : {}), ...(setupStart ? { start: setupStart } : {}) })
  const asGiven = (got: SetupAnswer): Given => ('refused' in got ? refused(got.refused) : done(got.data))

  /**
   * Closes the room, the pipe's connection and the pop-out page: voice stopping, the listener ending, or this server
   * ending (S4.2). The next voice needs a fresh browser open (S4.4).
   */
  function closeRoom(): Promise<void> {
    // After the answer under way has gone: the pop-out's own Stop ends voice, and its answer is still to be sent.
    const wasWeb = web
    if (wasWeb) setTimeout(() => wasWeb.close(), POP_OUT_MS).unref?.()
    web = undefined
    popChat = undefined
    const was = room
    const wasSound = sound
    const wasPage = pageSound
    room = undefined
    phoneAt = undefined
    sound = undefined
    pageSound = undefined
    wasPage?.close()
    return (was?.close() ?? Promise.resolve()).finally(() => wasSound?.close())
  }

  function makeRoom(): Room {
    const folder = stateFolder()
    const own = voice
    return openRoom({
      ws: deps.ws,
      depsDir: deps.dir,
      home,
      folder,
      port: roomGiven.port ?? readSettings(folder).phonePort,
      at: () => phoneAt,
      voice: () => (voice === own ? own : undefined),
      app: ownApp,
      chatName: () => readWispSettings(home).name,
      // The page shows it, and the next line to the chat carries the notice, with no code or name (S4.6).
      changed: isOn => own?.note(isOn ? 'multiplayer on' : 'multiplayer off'),
      failed,
      sound: soundNow(),
      ...(roomGiven.phone ? { phone: roomGiven.phone } : {}),
    })
  }

  /**
   * The page's `voice_multiplayer` (S4.3): one change at a time, as the service's page has it. The join code goes only to
   * the pop-out page in the browser, never to an answer through the app (S6.2). That page alone also renews, erases and
   * marks: the app's tool has no such input (`call`), and the room checks it again.
   */
  async function multiplayer(args: Args, isPopOut = false): Promise<Given> {
    const { isOn, owner, remove, renew, erase, mark, mine } = args as Record<keyof RoomChange, unknown>
    if (isOn !== undefined && typeof isOn !== 'boolean') return refused(REFUSED.input)
    if (owner !== undefined && (typeof owner !== 'string' || owner.length > 64)) return refused(REFUSED.input)
    if ([isOn, owner, remove, renew, erase, mark].filter(one => one !== undefined).length > 1) return refused(REFUSED.input)
    if (remove !== undefined && !(typeof remove === 'string' && REF.test(remove))) return refused(REFUSED.input)
    if ([renew, erase].some(press => press !== undefined && press !== true)) return refused(REFUSED.input)
    if (mark === undefined ? mine !== undefined : !(typeof mark === 'string' && REF.test(mark) && typeof mine === 'boolean')) return refused(REFUSED.input)
    if (!voice?.isOn()) return refused(REFUSED.roomOff)
    room ??= makeRoom()
    const change: RoomChange = { ...(isOn !== undefined && { isOn: isOn as boolean }), ...(owner !== undefined && { owner: owner as string }), ...(remove !== undefined && { remove: remove as string }), ...(renew === true && { renew }), ...(erase === true && { erase }), ...(mark !== undefined && { mark: mark as string, mine: mine as boolean }) }
    const answer = await room.multiplayer(change, isPopOut)
    return 'refused' in answer ? refused(answer.refused) : done(answer)
  }

  // --- the pop-out: this page in the browser, which the voice server serves itself (S4.4) ---

  /** The web server of the pop-out page, made at the first press in each voice. Its link goes to the opener alone. */
  function webNow(): Web {
    if (web) return web
    const openedWeb: Web = openWeb({
      page: browserVoicePage(deps.dir),
      answer: (body, caller) => web === openedWeb
        ? answerPopout(body, caller)
        : Promise.resolve({ refused: REFUSED.popoutOver }),
      opener: openerGiven ?? makeOpener({ folder: home }),
      // Fixed words alone: an opener's error holds the link in its arguments (S4.2).
      failed: what => failed(`pop-out: ${what === 'browser' ? 'the browser did not open' : 'a call failed'}`),
      platforms: ['win32', 'darwin', 'linux'],
      // The kept page port is the lock holder's to use (S4.4): only while this server's room is on, which holds the lock.
      keptPort: () => (room?.isOn() ? keptPagePort(stateFolder()) : undefined),
      // With no ticket given in this voice, the socket meets a page sound with no pipe, which refuses it.
      upgrade: (request, socket, caller, head) => (pageSound ?? openPageSound({ ws: deps.ws })).upgrade(request, socket, caller, head),
    })
    web = openedWeb
    return openedWeb
  }

  /** The voice the pop-out page shows and switches: the one of the chat that opened it, while it lasts. */
  const popVoice = () => (popChat !== undefined && voice?.chat === popChat ? voice : undefined)

  /** The page's Remove: takes the joined chat out of the voice room. */
  async function removeJoined(own: Voice): Promise<Given> {
    return ['out', 'nobody'].includes(await own.remove()) ? done({}) : refused(REFUSED.unremoved)
  }

  /** What voice left open when it ended with no call from the page: the room and the pipe's connection go with it. */
  function tidy(): void {
    if ((room || sound || pageSound) && !voice?.isOn()) void closeRoom()
  }

  /** The page's `voice_popout`, from the starter page while voice is on: the browser opens on a new link, and the page gets no link. */
  async function popOut(chat: string, fromCommand = false): Promise<Given> {
    const isOn = voice?.isOn() === true
    if (!fromCommand && !isOn) return refused(REFUSED.popoutOff)
    if (voice?.isActive() ? voice.chat !== chat : Boolean(readMic())) return refused(REFUSED.browserElsewhere)
    popChat = chat
    const opened = await webNow().open('')
    if (opened !== 'opened') return refused(fromCommand ? REFUSED.browserFailed : REFUSED.popoutFailed)
    if (!fromCommand) return done({ said: POPPED_OUT })
    return { text: isOn ? POPPED_OUT : OPENED.browserIdle }
  }

  /** The pop-out page's view (S4.4): the PC's view, as browser.ts answers this computer's page. Never the sentence, nor a line taken from the queue to the chat. */
  function popView(): object {
    const wisp = readWispSettings(home)
    const debug = wisp.debugTrace ? { debug: true } : {}
    const own = popVoice()
    if (!own) return { state: voice?.isActive() || readMic() ? 'elsewhere' : 'ready', wisp, ...debug }
    const shown = own.view()
    if (!own.isOn()) return { ...shown, wisp, ...debug }
    return { ...withRoom(shown), missed: [], micFrom: readMicFrom(home), ...(web?.isOffKeptPort() && { isOffKeptPort: true }), wisp, ...debug }
  }

  /** The pop-out page's wait (browser.ts's `next`): it answers when voice is no longer as the page knows it, at the latest after `NEXT_MS`. */
  function popNext(isOn: unknown): Promise<object> {
    const isOnNow = () => popVoice()?.isOn() === true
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

  /** A ticket for the pop-out page's socket, under browser.ts's gates (incantation C28): voice on, a listener that knows the page, the page's mic not turned off, the PC's mic heard. */
  function popSound(caller: object): object {
    if (!popVoice()?.isOn()) return noSound('voiceOff')
    if (phoneAt?.page !== true) return noSound('predates')
    if (!readPageMic(home)) return noSound('off')
    if (readMicFrom(home) !== 'pc') return noSound('notPc')
    return { data: { ticket: pageSoundNow().ticket(caller) } }
  }

  /** As a page's answer: `data`, or a refusal with its next step. */
  const asPage = ({ text, data, isError }: Given): object => (isError ? { refused: text } : { data: data ?? {} })

  /** All that the pop-out page may call (S4.4). None of the chat's: no `voice_next` of the queue, `voice_sent`, sentence or lost line. */
  async function answerPopout(body: unknown, caller: object): Promise<object> {
    const { tool, inputs: given } = (body ?? {}) as { tool?: unknown; inputs?: unknown }
    const inputs = (given !== null && typeof given === 'object' && !Array.isArray(given) ? given : {}) as Args
    tidy()
    const own = popVoice()
    switch (tool) {
      case 'voice_next':
        return popNext(inputs.isOn)
      case 'voice_view':
        return { data: popView() }
      case 'voice_start':
        return { refused: REFUSED.popoutStart }
      case 'voice_mute':
        if (typeof inputs.act !== 'string' || !MUTES.includes(inputs.act)) return { refused: REFUSED.popoutTool }
        if (!own?.isOn()) return { refused: REFUSED.popoutOver }
        return { data: { said: await own.mute(inputs.act) } }
      case 'voice_remove':
        return own?.isOn() ? asPage(await removeJoined(own)) : { refused: REFUSED.popoutOver }
      case 'voice_stop':
        if (own?.isOn()) own.close(ENDS.button)
        return { data: {} }
      case 'voice_settings':
        // As the app's page: voice that is on in another chat is not this page's to change.
        if (voice?.isActive() && !own) return { refused: REFUSED.popoutOver }
        return asPage(await handleSettings(inputs))
      case 'voice_multiplayer':
        if (!hasRoom || !own?.isOn()) return { refused: hasRoom ? REFUSED.roomOff : REFUSED.popoutTool }
        return asPage(await multiplayer(inputs, true))
      case 'voice_sound':
        return popSound(caller)
      case 'voice_setup':
        return wizard.answer(inputs)
      default:
        return { refused: REFUSED.popoutTool }
    }
  }

  function greet(params: Message): Host | undefined {
    if (isMember) return undefined
    const given = hostOf(params, isCodex ? 'codex' : undefined)
    if (given === 'codex') return isCodex && showsPages(params) ? 'codex' : undefined
    return given
  }

  function read(app: Host): object {
    page ??= voicePage(hasRoom, deps.dir)
    const text = page.replace(KEY_MARK, randomBytes(16).toString('hex')).replace(HOST_MARK, app)
    return { contents: [{ uri: PAGE_URI, mimeType: MIME, text, _meta: looks(app) }] }
  }

  // --- the model's tools ---

  async function openVoice(app: Host, args: Args, meta: unknown): Promise<Given> {
    const from = senderOf(app, meta)
    if (from.by === 'helper') return refused(REFUSED.helper)
    if (args.browser === true) {
      if (from.by !== 'model') return refused(REFUSED.form)
      if (args.setup === true) return refused(REFUSED.input)
      return popOut(from.chat, true)
    }
    // The app calls it too, when the owner opens the page by hand.
    if (from.by !== 'model') return { text: OPENED.byHand }
    if (args.setup !== undefined && typeof args.setup !== 'boolean') return refused(REFUSED.input)
    isSetupAsked = args.setup === true
    if (isSetupAsked) {
      setup = await guard(home)
      return { text: voice?.isActive() || readMic() ? OPENED.setupHeld : OPENED.setup[app] }
    }
    const familiar = ` Familiar name: ${readWispSettings(home).name}.`
    if (voice?.isOn() && voice.chat === from.chat) return { text: `${OPENED.already}${familiar}` }
    setup = await guard(home)
    if (setup !== 'ok') return { text: `${setup} The README with the setup's commands, which the owner runs in a terminal, is in ${SKILL}.` }
    // A listener that is not this server's is another app's.
    return { text: voice?.isActive() || readMic() ? ELSEWHERE : `${OPENED[app]}${familiar}` }
  }

  async function callOfModel(app: Host, name: string, args: Args, meta: unknown, signal: AbortSignal): Promise<Given> {
    if (name === 'open_voice') return openVoice(app, args, meta)
    const from = senderOf(app, meta)
    if (from.by !== 'model') return refused(from.by === 'helper' ? REFUSED.helper : REFUSED.form)
    const own = voice?.chat === from.chat ? voice : undefined
    if (name === 'say') {
      const say = args as Say
      if (say.goOn && say.ask) return refused(REFUSED.input)
      if (!own) return { text: 'off' }
      return { text: [...say.line].length > MAX_LINE || say.line.trim() === '' ? 'say-refused' : await own.say(say, signal) }
    }
    const { act, after, step } = args as { act: string; after?: string; step?: string }
    if ((act === 'working' || act === 'pass') && after === undefined) return refused(REFUSED.input)
    if (!own) return { text: 'off' }
    if (act === 'working') return { text: await own.working(after as string, step) }
    if (act === 'pass') return { text: await own.pass(after as string) }
    if (!own.isOn()) return { text: 'off' }
    if (act === 'stop') {
      own.close(ENDS.chat)
      return { text: 'stopped' }
    }
    if (act === 'remove') return { text: await own.remove() }
    return { text: await (act.startsWith('dip') ? own.dip(act) : own.mute(act)) }
  }

  // --- the page's ---

  async function callOfPage(app: Host, name: string, args: Args, meta: unknown, signal: AbortSignal): Promise<Given> {
    const from = senderOf(app, meta)
    if (from.by !== 'page') return refused(REFUSED.page)
    const { chat } = from
    const key = args.key as string
    const isStarter = voice?.key === key && voice.chat === chat
    tidy()
    if (name === 'voice_start') return start(chat, key)
    if (name === 'voice_multiplayer') return isStarter ? multiplayer(args) : refused(REFUSED.starter)
    if (name === 'voice_popout') return isStarter ? popOut(chat) : refused(REFUSED.starter)
    // Setup reads and changes this computer, not a chat's voice: any page of this app may, and voice on holds the mic (S12).
    if (name === 'voice_setup') return asGiven(await wizard.answer(args))
    if (voice?.isActive() && voice.chat !== chat) return elsewhere
    if (name === 'voice_view') return done(view(app, chat))
    if (name === 'voice_settings') return handleSettings(args)
    if (name === 'voice_next' || name === 'voice_sent') {
      if (!isStarter) return elsewhere
      if (name === 'voice_next') return done(await voice!.next(signal))
      voice!.sent(args.line, args.how as 'taken')
      return done({})
    }
    if (name === 'voice_remove' && !isStarter) return refused(REFUSED.starter)
    if (!voice?.isOn()) return done({ state: 'over' })
    if (name === 'voice_remove') return removeJoined(voice)
    if (name === 'voice_mute') return done({ said: await voice.mute(args.act as string) })
    voice.close(ENDS.button)
    return done({})
  }

  async function handleSettings(args: Args): Promise<Given> {
    const action = validateWispAction(args)
    if (!action) return refused(REFUSED.input)
    if (action.kind === 'read') return done({ wisp: readWispSettings(home) })
    if (action.kind === 'preview') {
      if (isPreviewing) return refused(REFUSED.previewBusy)
      if (voice?.isActive() && !voice.isOn()) return refused(REFUSED.previewClosing)
      if (!voice?.isActive() && readMic()) return refused(REFUSED.previewElsewhere)
      isPreviewing = true
      return inTurn(async () => {
        try {
          if (voice?.isOn()) {
            const ans = await voice.preview(action.text)
            if (ans === 'previewed') return done({ previewed: true })
            if (ans === 'voice-muted') return refused(REFUSED.previewMuted)
            if (ans === 'busy') return refused(REFUSED.previewBusy)
            return refused(REFUSED.previewFailed)
          }
          if (voice?.isActive() && !voice.isOn()) return refused(REFUSED.previewClosing)
          if (!voice?.isActive() && readMic()) return refused(REFUSED.previewElsewhere)
          const res = await previewOffVoice(home, action.text)
          return res.ok ? done({ previewed: true }) : refused(res.unset ? REFUSED.settingsUnset : REFUSED.previewFailed)
        } finally {
          isPreviewing = false
        }
      })
    }
    return inTurn(async () => {
      const payload = action.kind === 'reset' ? { reset: true } : action.patch
      const res = await applySettings(home, payload)
      if (!res.ok) return refused(res.unset ? REFUSED.settingsUnset : REFUSED.failed)
      if (voice?.isOn()) await voice.reload()
      return done({ wisp: res.wisp })
    })
  }

  async function start(chat: string, key: string): Promise<Given> {
    setup = await guard(home)
    if (setup !== 'ok') return refused(setup)
    if (voice?.isActive()) return elsewhere
    void closeRoom()
    const listener = openListener(listen(home))
    voice = startVoice({ chat, key, label, listener, readMic, home })
    const own = voice
    // The pipe's address and token, from the listener's first line alone (S4.1).
    void listener.phone.then(given => {
      if (voice === own) phoneAt = pipeFromHolder(given, home)
    })
    void listener.ended.then(() => {
      if (voice === own) void closeRoom()
    })
    return done({ state: 'starting' })
  }

  /** Also asked while voice is off (S6.4), so it says what stands between the owner and a start. */
  function view(app: Host, chat: string): object {
    const sentence = app === 'codex' ? { sentence: sentenceOf(code) } : {}
    const wisp = readWispSettings(home)
    // Debug mode is on: the page shows its badge beside the status word (GRIM-429 S3.3a).
    const debug = wisp.debugTrace ? { debug: true } : {}
    const own = voice?.chat === chat ? voice.view() : undefined
    if (voice?.isOn() && own) return { ...withRoom(own), ...sentence, wisp, ...debug }
    const asked = isSetupAsked ? { setup: true } : {}
    if (setup !== 'ok') return { state: 'guard', guard: setup, wisp, ...asked, ...debug }
    // After a start that another voice stood in the way of, each look asks whether it still does.
    if (own && own.why !== 'busy') return { ...own, ...sentence, wisp, ...debug }
    return readMic() ? { state: 'elsewhere' } : { state: 'ready', ...sentence, wisp, ...asked, ...debug }
  }

  /**
   * What the PC's page gets as `browser.ts` gives it (S4.5): the owner's display name in place of `You`, whose mic is heard,
   * and who speaks while a phone is joined (incantation C55), only while the phone room is there. A second chat in the voice
   * room shows with or without phones.
   */
  function withRoom(shown: ReturnType<Voice['view']>): object {
    const own = { ...shown, ...inRoom(ownApp, home) }
    if (!room) return own
    const owner = room.ownerName()
    const lines = namedLines(own.lines ?? [], owner, readWispSettings(home).name)
    const speakers = own.mic?.word === 'hearing' && room.joined() > 0 ? { speakers: speakersOf(readSpeakers(home), owner, undefined) } : {}
    // Whether the room is open, so the app's page lights its QR button with no call of its own (S4.6).
    return { ...own, lines, micFrom: readMicFrom(home), multiplayer: room.isOn(), ...speakers }
  }

  async function call(app: Host, name: unknown, given: unknown, meta: unknown, signal: AbortSignal): Promise<Given | undefined> {
    const fits = typeof name === 'string' ? schemas.get(name) : undefined
    if (!fits || typeof name !== 'string') return undefined
    const args = (given ?? {}) as Args
    try {
      if (name === 'voice_multiplayer' && ['renew', 'erase', 'mark'].some(press => Object.hasOwn(args, press))) return refused(REFUSED.popoutOnly)
      if (!fits(args).valid || (name === 'voice_settings' && !validateWispAction(args))) return refused(REFUSED.input)
      return await (PAGE_TOOLS.some(tool => tool.name === name) ? callOfPage(app, name, args, meta, signal) : callOfModel(app, name, args, meta, signal))
    } catch {
      return refused(REFUSED.failed)
    }
  }

  // --- the protocol: the SDK's Server, past `initialize` ---

  const { sdk } = deps
  // The SDK's own JSON Schema validator checks each call's arguments against the schema its tool lists.
  const validator = new sdk.AjvJsonSchemaValidator()
  const schemas = new Map([...modelTools(isCodex ? 'codex' : 'antigravity'), ...PAGE_TOOLS].map(tool => [tool.name, validator.getValidator(tool.inputSchema)]))
  const mcp = new sdk.Server({ name: 'grimoire-incantation', version: VERSION }, { capabilities: { tools: {}, resources: {} } })
  /** Whoever waits for the answer to a request, by its id. */
  const waiting = new Map<unknown, (reply: Message | undefined) => void>()
  /** A call's `arguments` and `_meta` as the app sent them, kept apart when the SDK's schema would refuse them. */
  const kept = new Map<unknown, { arguments?: unknown; _meta?: unknown }>()
  /** Hands the waiter of a request its answer, or undefined for a call the app gave up. */
  const settle = (id: unknown, reply: Message | undefined) => {
    waiting.get(id)?.(reply)
    waiting.delete(id)
  }
  const pipe = { start: async () => {}, send: async (message: JsonRpcMessage) => settle((message as Message).id, message as Message), close: async () => {} } as {
    start(): Promise<void>
    send(message: JsonRpcMessage): Promise<void>
    close(): Promise<void>
    onmessage?: (message: JsonRpcMessage) => void
  }
  const noMethod = () => failure(-32601, 'The voice server does not know this method.')
  ;(mcp as { fallbackRequestHandler?: () => Promise<never> }).fallbackRequestHandler = async () => {
    throw noMethod()
  }
  mcp.setRequestHandler(sdk.ListToolsRequestSchema, () => ({ tools: host ? [...modelTools(host), ...PAGE_TOOLS] : [] }))
  mcp.setRequestHandler(sdk.ListResourcesRequestSchema, () => ({ resources: host ? [{ uri: PAGE_URI, name: 'Incantation', mimeType: MIME, _meta: looks(host) }] : [] }))
  mcp.setRequestHandler(sdk.ReadResourceRequestSchema, (request: { params: { uri: string } }) => {
    if (host && request.params.uri === PAGE_URI) return read(host)
    throw failure(-32002, 'The voice server has no such resource.')
  })
  mcp.setRequestHandler(sdk.CallToolRequestSchema, (request: { params: { name: string; arguments?: unknown; _meta?: unknown } }, extra: RequestHandlerExtra) => {
    const { params } = request
    const raw = kept.get(extra.requestId)
    kept.delete(extra.requestId)
    return (async () => {
      const given = host && (await call(host, params.name, raw && 'arguments' in raw ? raw.arguments : params.arguments, raw && '_meta' in raw ? raw._meta : params._meta, extra.signal))
      if (!given) throw failure(-32602, REFUSED.tool)
      const { text, data, isError } = given
      return { content: [{ type: 'text', text }], ...(data ? { structuredContent: data } : {}), ...(isError ? { isError } : {}) }
    })()
  })
  const connected = mcp.connect(pipe)

  return {
    async answer(message) {
      if (!message) return { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Not a JSON object.' } }
      const { id, method } = message
      const params = (message.params ?? {}) as Message
      if (typeof method !== 'string') return undefined
      await connected
      if (id === undefined) {
        // On notifications/cancelled the SDK aborts the call and never answers it, so its waiter here gets undefined now.
        if (method === 'notifications/cancelled') settle(params.requestId, undefined)
        pipe.onmessage?.(message as JsonRpcMessage)
        return undefined
      }
      // The voice server's own. Which app this is decides its tools and capabilities, which the SDK's Server fixes before it
      // connects, and the SDK's InitializeRequestSchema would refuse a greeting with no protocolVersion or clientInfo.version.
      if (method === 'initialize') {
        host = greet(params)
        return { jsonrpc: '2.0', id, result: { protocolVersion: protocolOf(params), capabilities: { tools: {}, ...(host ? { resources: {} } : {}) }, serverInfo: { name: 'grimoire-incantation', version: VERSION } } }
      }
      let sent = message
      // The SDK's schema would answer a name that is no string as an internal error, in zod's words.
      if (method === 'tools/call' && typeof params.name !== 'string') return { jsonrpc: '2.0', id, error: { code: -32602, message: REFUSED.tool } }
      if (method === 'tools/call' && (('arguments' in params && params.arguments !== undefined && !isRecord(params.arguments)) || ('_meta' in params && params._meta !== undefined && !isRecord(params._meta)))) {
        kept.set(id, { arguments: params.arguments, _meta: params._meta })
        const { arguments: _a, _meta: _m, ...rest } = params
        sent = { ...message, params: rest }
      }
      const answered = new Promise<Message | undefined>(done => waiting.set(id, done))
      pipe.onmessage?.(sent as JsonRpcMessage)
      return answered
    },
    close: () => {
      wizard.close()
      const closed = closeRoom()
      voice?.drop()
      return closed.finally(() => mcp.close())
    },
  }
}
