// The voice server's rules (docs/spec/0023-incantation-page.md, S5.1 to S5.4): which client gets
// its tools, whose call each one is, and what opens the mic. No input of the model's tools opens
// it or undoes its mute, and no answer to the model holds heard words: those reach the chat as
// the page's message alone.

import { randomBytes } from 'node:crypto'
import { HOST_MARK, KEY_MARK } from '../panel/assemble.ts'
import { senderOf } from '../service/hosts.ts'
import { readMic as readOwnMic } from '../service/mic.ts'
import { VERSION } from '../service/names.ts'
import { hostOf, protocolOf, showsPages } from '../service/wire.ts'
import type { Host, Message } from '../service/wire.ts'
import { LABEL } from '../voice-relay.ts'
import { openListener, runGuard, runListener, SKILL } from './listener.ts'
import { voicePage } from './page.ts'
import { ELSEWHERE, MAX_LINE, modelTools, OPENED, PAGE_TOOLS, PAGE_URI, REFUSED, sentenceOf } from './tools.ts'
import type { Tool } from './tools.ts'
import { ENDS, randomMark, startVoice } from './voice.ts'
import type { Say, Voice } from './voice.ts'

export type ServerOptions = {
  /** Its registration is Codex's. */
  isCodex: boolean
  /** A member of a brigade has no owner at its side, so it gets nothing. */
  isMember: boolean
  /** The rest is replaced in the tests. */
  listen?: typeof runListener
  guard?: typeof runGuard
  readMic?: () => ReturnType<typeof readOwnMic>
}

export type Server = {
  /** The answer to one JSON-RPC message, or undefined for one that asks for none. */
  answer(message: Message | undefined): Promise<Message | undefined>
  /** Ends the listener. */
  close(): void
}

/** How many pages of the connection work at once. */
const MAX_KEYS = 10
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

function fits({ inputSchema: { properties, required } }: Tool, args: Args): boolean {
  const isKnown = Object.entries(args).every(([name, value]) => {
    const wanted = Object.hasOwn(properties, name) ? properties[name] : undefined
    return wanted !== undefined && typeof value === wanted.type && (wanted.enum?.includes(value as string) ?? true)
  })
  return isKnown && required.every(name => Object.hasOwn(args, name))
}

export function openServer({ isCodex, isMember, listen = runListener, guard = runGuard, readMic = readOwnMic }: ServerOptions): Server {
  /** Set once a client that can show pages has said so. */
  let host: Host | undefined
  let keys: string[] = []
  /** Read once, so every page of a connection is the same one. */
  let page: string | undefined
  /** What the guard said when the model of a chat opened the page there. */
  const opened = new Map<string, string>()
  /** The app once sent a call in an unknown form, so nothing it marks is believed on this connection. */
  let hasChanged = false
  let voice: Voice | undefined
  /** The calls under way that can be given up, by request id. */
  const calls = new Map<unknown, AbortController>()
  const code = randomMark(6)
  const label = isCodex ? `${LABEL.slice(0, -1)} ${code}]` : LABEL

  function greet(params: Message): Host | undefined {
    if (isMember) return undefined
    const given = hostOf(params, isCodex ? 'codex' : undefined)
    if (given === 'codex') return isCodex && showsPages(params) ? 'codex' : undefined
    return given
  }

  function read(app: Host): object {
    const key = randomBytes(16).toString('hex')
    keys = [...keys, key].slice(-MAX_KEYS)
    page ??= voicePage()
    const text = page.replace(KEY_MARK, key).replace(HOST_MARK, app)
    return { contents: [{ uri: PAGE_URI, mimeType: MIME, text, _meta: looks(app) }] }
  }

  function change(): Given {
    hasChanged = true
    voice?.close(ENDS.marks)
    return refused(REFUSED.form)
  }

  // --- the model's tools ---

  async function openVoice(app: Host, meta: unknown): Promise<Given> {
    const from = senderOf(app, meta)
    if (from.by === 'helper') return refused(REFUSED.helper)
    // The app calls it too, when the owner opens the page by hand.
    if (from.by !== 'model') return { text: OPENED.byHand }
    if (voice?.isOn() && voice.chat === from.chat) return { text: OPENED.already }
    const said = await guard()
    opened.set(from.chat, said)
    if (said !== 'ok') return { text: `${said} The README with the setup's commands, which the owner runs in a terminal, is in ${SKILL}.` }
    // A listener that is not this server's is another app's.
    return { text: voice?.isActive() || readMic() ? ELSEWHERE : OPENED[app] }
  }

  async function callOfModel(app: Host, name: string, args: Args, meta: unknown, signal: AbortSignal): Promise<Given> {
    if (name === 'open_voice') return openVoice(app, meta)
    const from = senderOf(app, meta)
    if (from.by !== 'model') return refused(REFUSED.helper)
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
    if (from.by !== 'page') return change()
    const { chat } = from
    const key = args.key as string
    const isStarter = voice?.key === key && voice.chat === chat
    if (!keys.includes(key) && !isStarter) return refused(REFUSED.key)
    if (name === 'voice_start') return start(chat, key)
    if (voice?.isActive() && voice.chat !== chat) return elsewhere
    if (name === 'voice_view') return done(view(app, chat))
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

  function start(chat: string, key: string): Given {
    if (hasChanged) return refused(REFUSED.changed)
    if (opened.get(chat) !== 'ok') return refused(opened.get(chat) ?? REFUSED.unopened)
    if (voice?.isActive()) return elsewhere
    voice = startVoice({ chat, key, label, listener: openListener(listen()), readMic })
    return done({ state: 'starting' })
  }

  /** Also asked while voice is off (S6.4), so it says what stands between the owner and a start. */
  function view(app: Host, chat: string): object {
    const sentence = app === 'codex' ? { sentence: sentenceOf(code) } : {}
    const own = voice?.chat === chat ? voice.view() : undefined
    if (voice?.isOn() && own) return { ...own, ...sentence }
    if (hasChanged) return { state: 'changed' }
    const said = opened.get(chat)
    if (said === undefined) return { state: 'unopened' }
    if (said !== 'ok') return { state: 'guard', guard: said }
    // After a start that another voice stood in the way of, each look asks whether it still does.
    if (own && own.why !== 'busy') return { ...own, ...sentence }
    return readMic() ? { state: 'elsewhere' } : { state: 'ready', ...sentence }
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
      // Whose call it is comes first, so that a wrong form is seen whatever else it holds.
      const from = senderOf(app, meta)
      if (isOfPage ? from.by !== 'page' : name !== 'open_voice' && from.by !== 'model' && from.by !== 'helper') return change()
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
    close: () => voice?.drop(),
  }
}
