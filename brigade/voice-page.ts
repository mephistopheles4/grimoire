import { atom, read } from 'claude-code'
import type { EngineInterface, On } from 'claude-code'

import {
  BROWSER_SAYS, PANE_TOOL, SHOW_TOOL, askPage, hasPane, isTypedAway, showInPane,
// @ts-ignore TS5097: Node needs the extension.
} from './browser-panel.ts'
// @ts-ignore TS5097: Node needs the extension.
import { phoneSigner } from './mod/members.ts'
// @ts-ignore TS5097: Node needs the extension.
import { mayCommand, pageLink } from './phone-commands.ts'
import {
  parseStart, startFile,
// @ts-ignore TS5097: Node needs the extension.
} from './mic-view.ts'
import {
  SESSION_ID, dataPlace,
// @ts-ignore TS5097: Node needs the extension.
} from './roster.ts'
import type { VoiceInput } from './start-run.ts'
import {
  keepPageKey, listenScript, startedInput,
// @ts-ignore TS5097: Node needs the extension.
} from './voice-relay.ts'

// The Incantation page in a browser, as the mod opens it and answers it
// (incantation C27). The Brigade service answers the page. It
// opens by itself when this chat has started voice, from the mic band's button, and when the owner
// types /incantation browser. The mod gives the page's one-time link to the app's own tool for the
// Browser pane, and keeps it nowhere.
//
// A press on Start listening comes as a file that names one chat. That chat's mod then runs the
// skill's own command, as if the owner had typed it. No lead tool reads any of this.

/** What the mod answers the owner, beside what it says of every page in a browser. */
export const VOICE_SAYS = {
  beside: 'Opened the Incantation page beside the chat.',
  on: 'The Incantation page opens by itself when voice starts.',
  off: 'The Incantation page no longer opens by itself. Open page in the mic band and /incantation browser still open it.',
  unkept: 'That could not be kept, so it is as it was. Try again.',
  failed: '/incantation browser failed. Try again.',
  notHidden: 'The band stays: no Incantation page is open in a browser to show that the mic is on.',
} as const

/** The Browser pane's two tools, which ./browser-panel.ts names for both pages. */
export { PANE_TOOL, SHOW_TOOL }

/** In `$.store`, so for every chat: `true` when the page does not open by itself. */
const PAGE_OFF = 'voicePageOff'
/**
 * Where the owner last sent the page: `true` by `/incantation browser default`, `'pane'` by `/incantation browser` beside a Browser pane.
 * Open page and the page that opens with voice go there too (GRIM-326). `false` is no choice: before GRIM-218 any `/incantation browser` wrote it,
 * also in a terminal, and then it only opened the page.
 */
const IN_DEFAULT = 'voicePageInDefault'

const started = atom({ plugin: 'grimoire', key: 'start' } as const, { sessionId: '', transcript: '' })

/** What the mod answers `/incantation page-mic on` and `off` (incantation C28). */
export const PAGE_MIC_SAYS = {
  on: "The page's mic is on. From the next voice start, the Incantation page in a browser hears you while it is open.",
  off: "The page's mic is off. From the next voice start, the PC's mic alone hears you. To forget it, remove this site's mic permission in the browser.",
  elsewhere: 'Only what a person types changes it.\nNEXT: Type it at this computer or over Remote Control.',
  failed: 'That could not be kept, so it is as it was. Try again.',
} as const

/** `/incantation page-mic on` or `off`: whether the page may hold the mic (incantation C28). Any other text is not this. */
export function pageMicCommand(args: unknown): 'on' | 'off' | undefined {
  const asked = typeof args === 'string' ? /^\s*page-mic\s+(on|off)\s*$/i.exec(args) : null
  return asked ? (asked[1]!.toLowerCase() as 'on' | 'off') : undefined
}

/** Writes `pageMic` through the listener's own command, which needs no listener running; no file is written from here (the contract on GRIM-267). Counts only typed, here or over Remote Control. */
async function setPageMic($: EngineInterface, asked: 'on' | 'off', origin: { kind?: string } | undefined): Promise<string> {
  if (!mayCommand(origin)) return PAGE_MIC_SAYS.elsewhere
  try {
    const ran = await $.process.run(['node', listenScript($.plugin.root), `page-mic-${asked}`], { timeoutMs: 15_000 })
    return ran.exitCode === 0 ? PAGE_MIC_SAYS[asked] : PAGE_MIC_SAYS.failed
  } catch {
    return PAGE_MIC_SAYS.failed
  }
}

/** What `/incantation`'s args ask of the mod: the page, or whether it opens by itself. Any other text is the skill's. */
/** `/incantation install` typed at this computer opens the page on the setup, and then goes on to the skill (incantation C64). */
export function isInstallCommand(args: unknown): boolean {
  return typeof args === 'string' && /^\s*install\s*$/i.test(args)
}

export function voicePageCommand(args: unknown): 'open' | 'default' | 'on' | 'off' | undefined {
  const asked = typeof args === 'string' ? /^\s*browser(?:\s+(on|off|default))?\s*$/i.exec(args) : null
  return asked ? ((asked[1]?.toLowerCase() as 'default' | 'on' | 'off' | undefined) ?? 'open') : undefined
}

/** The ids of this chat that the service was given. A page from before a clear still names the old one. */
const given = new Set<string>()

type Place = { id: string; config: string }

async function place($: EngineInterface): Promise<Place | undefined> {
  const id = await $.session.id()
  const { config } = dataPlace($.plugin.root, $.plugin.name, await read($, started))
  if (config === undefined || !SESSION_ID.test(id)) return undefined
  given.add(id)
  return { id, config }
}

async function ask($: EngineInterface, { id, config }: Place, voice: VoiceInput) {
  const answer = await askPage($, { config, voice })
  if (answer !== undefined && 'pageKey' in answer && answer.pageKey !== undefined) await keepPageKey($, id, answer.pageKey)
  return answer
}

/** Opens the link that the service answers in the Browser pane. False when the app lacks one of the two tools, or one refused: a page that nobody sees is none. */
async function openInPane($: EngineInterface, at: Place, setup: boolean): Promise<boolean> {
  try {
    if (!(await hasPane($))) return false
    const answer = await ask($, at, { open: { session: at.id, isInPane: true, ...(setup && { setup }) } })
    if (answer === undefined || 'refused' in answer || answer.link === undefined) return false
    return await showInPane($, answer.link)
  } catch {
    return false
  }
}

/** Opens a new page: beside the chat, and else in the default browser. With `inDefault`, in the default browser even beside a Browser pane. Answers what the owner is told. */
export async function openVoicePage($: EngineInterface, inDefault = false, setup = false): Promise<string> {
  const at = await place($)
  if (at === undefined) return BROWSER_SAYS.noFolder
  if (!inDefault && (await openInPane($, at, setup))) return VOICE_SAYS.beside
  const answer = await ask($, at, { open: { session: at.id, ...(setup && { setup }) } })
  if (answer === undefined) return BROWSER_SAYS.noAnswer
  if ('refused' in answer) return answer.refused.endsWith('.') ? answer.refused : `${answer.refused}.`
  return answer.said ?? BROWSER_SAYS.updating
}

/**
 * Whether a page that the owner did not just send somewhere opens in the default browser, also beside a Browser pane. Their last typed
 * choice decides. With none, it does while the page may hold the mic: Claude Desktop gives the pane no mic (GRIM-218).
 */
export async function opensInDefault($: EngineInterface): Promise<boolean> {
  const chosen = await $.store.get(IN_DEFAULT).catch(() => undefined)
  if (chosen === true || chosen === 'pane') return chosen === true
  // Without the pane every page opens there, so nothing is asked.
  if (!(await hasPane($))) return true
  const at = await place($)
  const answer = at && (await ask($, at, { isThere: { session: at.id } }))
  return !(answer !== undefined && 'isPageMicOff' in answer && answer.isPageMicOff)
}

/** Voice has started in this chat: a page that is there goes on, and with none one opens. After a reload voice only goes on, so `mayOpen` is false: a page the owner closed stays closed. */
export async function showVoicePage($: EngineInterface, mayOpen: boolean): Promise<void> {
  const at = await place($)
  if (at === undefined) return
  const answer = await ask($, at, await startedInput($, at.id))
  // An older service says nothing of a page.
  if (!mayOpen || answer === undefined || 'refused' in answer || answer.isThere !== false) return
  if ((await $.store.get(PAGE_OFF)) !== true) await openVoicePage($, await opensInDefault($))
}

/** Whether an Incantation page is open in a browser. No answer is a no: the band is then the only sign that the mic is on. */
export async function isPageThere($: EngineInterface): Promise<boolean> {
  const at = await place($)
  const answer = at && (await ask($, at, { isThere: { session: at.id } }))
  return answer !== undefined && 'isThere' in answer && answer.isThere === true
}

/** The time of the last request that was taken. */
let taken = 0

/** While no listener runs: a press on Start listening for this chat runs the skill's command, once. */
export async function takeStart($: EngineInterface, home: string, now: number): Promise<void> {
  if (given.size === 0) return
  const asked = parseStart(await $.fs.read(startFile(home)).then(String, () => ''), now)
  if (asked === null || asked.stamp === taken || !given.has(asked.chat)) return
  taken = asked.stamp
  await $.command.run({ command: 'grimoire:incantation' })
}

/** Typed at this computer, at the prompt or in an app that hosts the chat. Anywhere else the page would open where nobody is. */
const isHere = (origin: { kind?: string } | undefined) => origin?.kind === 'composer' || origin?.kind === 'sdk'

async function reply($: EngineInterface, asked: 'open' | 'default' | 'on' | 'off', origin: { kind?: string } | undefined): Promise<string> {
  if (asked === 'open' || asked === 'default') {
    if (isTypedAway(origin)) {
      // The phone's Start listening then starts voice in this chat.
      const at = await place($)
      if (at !== undefined) await ask($, at, { isThere: { session: at.id, isSent: true } }).catch(() => undefined)
      return (await pageLink($, await phoneSigner($), '')).text
    }
    if (!isHere(origin)) return BROWSER_SAYS.elsewhere
    // The owner's last choice of where the page goes is kept for the band's Open page and for voice's start. Unkept, it still opens.
    try {
      await $.store.set(IN_DEFAULT, asked === 'default' || ((await hasPane($)) && 'pane'))
    } catch {}
    return openVoicePage($, asked === 'default')
  }
  try {
    await $.store.set(PAGE_OFF, asked === 'off')
    return VOICE_SAYS[asked]
  } catch {
    return VOICE_SAYS.unkept
  }
}

export function registerVoicePage(on: On): void {
  // `browser`, with `on`, `off` and `default`, is the mod's. All else goes on to the skill.
  on('command.run', { command: 'grimoire:incantation' }, async ($, e, next) => {
    const mic = pageMicCommand(e.args)
    if (mic !== undefined) return { text: await setPageMic($, mic, e.origin) }
    // The page walks the setup, and the skill checks Node and uv in the chat.
    if (isInstallCommand(e.args)) {
      if (isHere(e.origin)) await opensInDefault($).then(inDefault => openVoicePage($, inDefault, true)).catch(() => undefined)
      return next(e)
    }
    const asked = voicePageCommand(e.args)
    return asked === undefined ? next(e) : { text: await reply($, asked, e.origin) }
  }).catch(($, e, next) => (pageMicCommand(e.args) !== undefined ? { text: PAGE_MIC_SAYS.failed } : voicePageCommand(e.args) === undefined ? next(e) : { text: VOICE_SAYS.failed }))
}
