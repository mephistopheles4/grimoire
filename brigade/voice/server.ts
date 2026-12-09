// The voice server's rules (docs/spec/0023-incantation-page.md, S5.1 to S5.4): which client gets
// its tools, whose call each one is, and what opens the mic. No input of the model's tools opens
// it or undoes its mute, and no answer to the model holds heard words: those reach the chat as
// the page's message alone.

import { randomBytes } from 'node:crypto'
import { homedir } from 'node:os'
import { HOST_MARK } from '../panel/assemble.ts'
import { senderOf } from '../service/hosts.ts'
import { readMic as readOwnMic, readMicFrom, readSpeakers } from '../service/mic.ts'
import { ownPlace, readSettings, VERSION } from '../service/names.ts'
import { pipeFromHolder } from '../service/phone-sound.ts'
import type { PipeAt } from '../service/phone-sound.ts'
import { hostOf, protocolOf, showsPages } from '../service/wire.ts'
import type { Host, Message } from '../service/wire.ts'
import { LABEL } from '../voice-relay.ts'
import { namedLines, speakersOf } from './browser.ts'
import { openListener, runGuard, runListener, SKILL } from './listener.ts'
import { openRoom } from './room.ts'
import type { Room, RoomOptions } from './room.ts'
import { KEY_MARK, voicePage } from './page.ts'
import { applyWispPatch, readWispSettings, runOffVoicePreview, validateWispAction } from './settings.ts'
import { ELSEWHERE, MAX_LINE, modelTools, OPENED, PAGE_URI, pageTools, REFUSED, sentenceOf, VOICE_ROOM } from './tools.ts'
import type { SchemaProp, Tool } from './tools.ts'
import { ENDS, randomMark, startVoice } from './voice.ts'
import type { Say, Voice } from './voice.ts'

export type ServerOptions = {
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
  /** The phone room (docs/spec/0053-voice-page-the-same-in-every-app.md, S4.2): `VOICE_ROOM` unless a test says otherwise. */
  hasRoom?: boolean
  /** Here for the tests: the room's folder, port, network, certificate and lock. */
  room?: Partial<Pick<RoomOptions, 'folder' | 'port' | 'phone'>>
  /** Where the room's fixed error words go: stderr. */
  failed?(line: string): void
}

export type Server = {
  /** The answer to one JSON-RPC message, or undefined for one that asks for none. */
  answer(message: Message | undefined): Promise<Message | undefined>
  /** Ends the listener, and closes the phone room: its port, its phones and its lock (docs/spec/0053, S4.2). */
  close(): Promise<void>
}

const MIME = 'text/html;profile=mcp-app'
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

function fitsValue(wanted: SchemaProp, value: unknown): boolean {
  if (wanted.type === 'array') {
    if (!Array.isArray(value)) return false
    if (wanted.maxItems !== undefined && value.length > wanted.maxItems) return false
    return wanted.items ? value.every(item => fitsValue(wanted.items!, item)) : true
  }
  if (wanted.type === 'object') {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
    const rec = value as Args
    const props = wanted.properties ?? {}
    const okKeys = Object.entries(rec).every(([k, v]) => Object.hasOwn(props, k) && fitsValue(props[k]!, v))
    const okReq = (wanted.required ?? []).every(k => Object.hasOwn(rec, k))
    return okKeys && okReq
  }
  if (typeof value !== wanted.type) return false
  if (wanted.enum && !wanted.enum.includes(value as string)) return false
  if (wanted.type === 'string' && wanted.maxLength !== undefined && (value as string).length > wanted.maxLength) return false
  return true
}

function fits(tool: Tool, args: Args): boolean {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) return false
  const { properties, required } = tool.inputSchema
  const isKnown = Object.entries(args).every(([name, value]) => {
    const wanted = Object.hasOwn(properties, name) ? properties[name] : undefined
    return wanted !== undefined && fitsValue(wanted, value)
  })
  if (!isKnown || !required.every(name => Object.hasOwn(args, name))) return false
  if (tool.name === 'voice_settings') return validateWispAction(args) !== null
  return true
}

const REF = /^[0-9a-f]{16}$/

export function openServer({ isCodex, isMember, home = homedir(), listen = runListener, guard = runGuard, readMic = () => readOwnMic(home), applySettings = applyWispPatch, previewOffVoice = runOffVoicePreview, hasRoom = VOICE_ROOM, room: roomGiven = {}, failed = line => void process.stderr.write(`${line}\n`) }: ServerOptions): Server {
  const PAGE_TOOLS = pageTools(hasRoom)
  /** Set once a client that can show pages has said so. */
  let host: Host | undefined
  /** Read once, so every page of a connection is the same one. */
  let page: string | undefined
  /** What the guard said last: 'ok', or what is missing. */
  let setup = 'ok'
  let voice: Voice | undefined
  /** Serializes settings writes and previews. */
  let settingsTurn: Promise<unknown> = Promise.resolve()
  let isPreviewing = false
  function inTurn<T>(fn: () => Promise<T>): Promise<T> {
    const next = settingsTurn.then(fn, fn)
    settingsTurn = next.catch(() => {})
    return next
  }
  /** The calls under way that can be given up, by request id. */
  const calls = new Map<unknown, AbortController>()
  const code = randomMark(6)
  const label = isCodex ? `${LABEL.slice(0, -1)} ${code}]` : LABEL
  /** The phone room of this voice, from the owner's first press: none at each start (S4.2). */
  let room: Room | undefined
  /** The pipe the listener of this voice gave in its first line (S4.1): its token is in memory alone. */
  let phoneAt: PipeAt | undefined

  /** Closes the room: voice stopping, the listener ending, or this server ending (S4.2). */
  function closeRoom(): Promise<void> {
    const was = room
    room = undefined
    phoneAt = undefined
    return was?.close() ?? Promise.resolve()
  }

  function makeRoom(): Room {
    const folder = roomGiven.folder ?? ownPlace(undefined, home).folder
    const own = voice
    return openRoom({
      home,
      folder,
      port: roomGiven.port ?? readSettings(folder).phonePort,
      at: () => phoneAt,
      voice: () => (voice === own ? own : undefined),
      chatName: () => readWispSettings(home).name,
      // The page shows it, and the next line to the chat carries the notice, with no code or name (S4.6).
      changed: isOn => own?.note(isOn ? 'multiplayer on' : 'multiplayer off'),
      failed,
      ...(roomGiven.phone ? { phone: roomGiven.phone } : {}),
    })
  }

  /** The page's `voice_multiplayer` (S4.3): one change at a time, as the service's page has it. */
  async function multiplayer(args: Args): Promise<Given> {
    const { isOn, owner, remove } = args as { isOn?: boolean; owner?: string; remove?: string }
    if ([isOn, owner, remove].filter(one => one !== undefined).length > 1) return refused(REFUSED.input)
    if (remove !== undefined && !REF.test(remove)) return refused(REFUSED.input)
    if (!voice?.isOn()) return refused(REFUSED.roomOff)
    room ??= makeRoom()
    const answer = await room.multiplayer({ ...(isOn !== undefined && { isOn }), ...(owner !== undefined && { owner }), ...(remove !== undefined && { remove }) })
    return 'refused' in answer ? refused(answer.refused) : done(answer)
  }

  function greet(params: Message): Host | undefined {
    if (isMember) return undefined
    const given = hostOf(params, isCodex ? 'codex' : undefined)
    if (given === 'codex') return isCodex && showsPages(params) ? 'codex' : undefined
    return given
  }

  function read(app: Host): object {
    page ??= voicePage()
    const text = page.replace(KEY_MARK, randomBytes(16).toString('hex')).replace(HOST_MARK, app)
    return { contents: [{ uri: PAGE_URI, mimeType: MIME, text, _meta: looks(app) }] }
  }

  // --- the model's tools ---

  async function openVoice(app: Host, meta: unknown): Promise<Given> {
    const from = senderOf(app, meta)
    if (from.by === 'helper') return refused(REFUSED.helper)
    // The app calls it too, when the owner opens the page by hand.
    if (from.by !== 'model') return { text: OPENED.byHand }
    const familiar = ` Familiar name: ${readWispSettings(home).name}.`
    if (voice?.isOn() && voice.chat === from.chat) return { text: `${OPENED.already}${familiar}` }
    setup = await guard(home)
    if (setup !== 'ok') return { text: `${setup} The README with the setup's commands, which the owner runs in a terminal, is in ${SKILL}.` }
    // A listener that is not this server's is another app's.
    return { text: voice?.isActive() || readMic() ? ELSEWHERE : `${OPENED[app]}${familiar}` }
  }

  async function callOfModel(app: Host, name: string, args: Args, meta: unknown, signal: AbortSignal): Promise<Given> {
    if (name === 'open_voice') return openVoice(app, meta)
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
    if (act === 'working' && after === undefined) return refused(REFUSED.input)
    if (!own) return { text: 'off' }
    if (act === 'working') return { text: await own.working(after as string, step) }
    if (!own.isOn()) return { text: 'off' }
    if (act === 'stop') {
      own.close(ENDS.chat)
      return { text: 'stopped' }
    }
    return { text: await (act.startsWith('dip') ? own.dip(act) : own.mute(act)) }
  }

  // --- the page's ---

  async function callOfPage(app: Host, name: string, args: Args, meta: unknown, signal: AbortSignal): Promise<Given> {
    const from = senderOf(app, meta)
    if (from.by !== 'page') return refused(REFUSED.page)
    const { chat } = from
    const key = args.key as string
    const isStarter = voice?.key === key && voice.chat === chat
    if (room && !voice?.isOn()) void closeRoom()
    if (name === 'voice_start') return start(chat, key)
    if (name === 'voice_multiplayer') return isStarter ? multiplayer(args) : refused(REFUSED.starter)
    if (voice?.isActive() && voice.chat !== chat) return elsewhere
    if (name === 'voice_view') return done(view(app, chat))
    if (name === 'voice_settings') return handleSettings(args)
    if (name === 'voice_next' || name === 'voice_sent') {
      if (!isStarter) return elsewhere
      if (name === 'voice_next') return done(await voice!.next(signal))
      voice!.sent(args.line, args.how as 'taken')
      return done({})
    }
    if (!voice?.isOn()) return done({ state: 'over' })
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
    const own = voice?.chat === chat ? voice.view() : undefined
    if (voice?.isOn() && own) return { ...withRoom(own), ...sentence, wisp }
    if (setup !== 'ok') return { state: 'guard', guard: setup, wisp }
    // After a start that another voice stood in the way of, each look asks whether it still does.
    if (own && own.why !== 'busy') return { ...own, ...sentence, wisp }
    return readMic() ? { state: 'elsewhere' } : { state: 'ready', ...sentence, wisp }
  }

  /**
   * What the PC's page gets as `browser.ts` gives it (S4.5): the owner's display name in place of `You`, whose mic is heard,
   * and who speaks while a phone is joined (0051). Only while the room is there; with none, the view is as before.
   */
  function withRoom(own: ReturnType<Voice['view']>): object {
    if (!room) return own
    const owner = room.ownerName()
    const lines = namedLines(own.lines ?? [], owner, readWispSettings(home).name)
    const speakers = own.mic?.word === 'hearing' && room.joined() > 0 ? { speakers: speakersOf(readSpeakers(home), owner, undefined) } : {}
    return { ...own, lines, micFrom: readMicFrom(home), ...speakers }
  }

  async function call(app: Host, { id, params }: Message): Promise<Given | undefined> {
    const { name, arguments: given, _meta: meta } = (params ?? {}) as { name?: string; arguments?: Args; _meta?: unknown }
    const args = given ?? {}
    const isOfPage = PAGE_TOOLS.some(tool => tool.name === name)
    const tool = [...modelTools(app), ...PAGE_TOOLS].find(tool => tool.name === name)
    if (!tool) return undefined
    const cancel = new AbortController()
    calls.set(id, cancel)
    try {
      if (!fits(tool, args)) return refused(REFUSED.input)
      return await (isOfPage ? callOfPage(app, tool.name, args, meta, cancel.signal) : callOfModel(app, tool.name, args, meta, cancel.signal))
    } catch {
      return refused(REFUSED.failed)
    } finally {
      calls.delete(id)
    }
  }

  return {
    async answer(message) {
      if (!message) return { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Not a JSON object.' } }
      const { id, method } = message
      const params = (message.params ?? {}) as Message
      if (method === 'notifications/cancelled') calls.get(params.requestId)?.abort()
      if (id === undefined || typeof method !== 'string') return undefined
      const result = (value: object) => ({ jsonrpc: '2.0', id, result: value })
      const error = (number: number, text: string) => ({ jsonrpc: '2.0', id, error: { code: number, message: text } })
      switch (method) {
        case 'initialize':
          host = greet(params)
          return result({ protocolVersion: protocolOf(params), capabilities: { tools: {}, ...(host ? { resources: {} } : {}) }, serverInfo: { name: 'grimoire-incantation', version: VERSION } })
        case 'ping':
          return result({})
        case 'tools/list':
          return result({ tools: host ? [...modelTools(host), ...PAGE_TOOLS] : [] })
        case 'resources/list':
          return result({ resources: host ? [{ uri: PAGE_URI, name: 'Incantation', mimeType: MIME, _meta: looks(host) }] : [] })
        case 'resources/read':
          return host && params.uri === PAGE_URI ? result(read(host)) : error(-32002, 'The voice server has no such resource.')
        case 'tools/call': {
          const given = host && (await call(host, message))
          if (!given) return error(-32602, REFUSED.tool)
          const { text, data, isError } = given
          return result({ content: [{ type: 'text', text }], ...(data ? { structuredContent: data } : {}), ...(isError ? { isError } : {}) })
        }
      }
      return error(-32601, 'The voice server does not know this method.')
    },
    close: () => {
      const closed = closeRoom()
      voice?.drop()
      return closed
    },
  }
}
