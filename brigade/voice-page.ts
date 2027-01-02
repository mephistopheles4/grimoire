import { atom, read } from 'claude-code'
import type { EngineInterface, On } from 'claude-code'

import {
  BROWSER_SAYS, PANE_TOOL, SHOW_TOOL, askPage, hasPane, isTypedAway, refusalSays, showInPane,
// @ts-ignore TS5097: Node needs the extension.
} from './browser-panel.ts'
// @ts-ignore TS5097: Node needs the extension.
import { isMac } from './mod/host.ts'
// @ts-ignore TS5097: Node needs the extension.
import { phoneSigner } from './mod/members.ts'
// @ts-ignore TS5097: Node needs the extension.
import { pageLink } from './phone-commands.ts'
import {
  parseStart, startFile,
// @ts-ignore TS5097: Node needs the extension.
} from './mic-view.ts'
import {
  SESSION_ID, dataPlace,
// @ts-ignore TS5097: Node needs the extension.
} from './roster.ts'
import {
  pressWay,
// @ts-ignore TS5097: Node needs the extension.
} from './press-rules.ts'
import type { VoiceInput } from './start-run.ts'
import {
  bindPressed, endPressed, keepPageKey, openingOver, pressScript, pressStands, pressedRan, relayBound, startDropped, startLoaded, startLost, startOpening, startSettled, startTaken, startedInput,
// @ts-ignore TS5097: Node needs the extension.
} from './voice-relay.ts'

// The Incantation page in a browser, as the mod opens it and answers it
// (incantation C27). The Brigade service answers the page. It
// opens by itself when this chat has started voice, from the mic band's button, and when the owner
// types /incantation browser. The mod gives the page's one-time link to the app's own tool for the
// Browser pane, and keeps it nowhere.
//
// A press on Start listening comes as a file that names one chat, and the service keeps the press itself. That chat's mod takes
// it there, asks what the owner's rules say, and opens the mic; then it runs the skill's own command, as if the owner had typed
// it. No lead tool reads any of this.

/** What the mod answers the owner, beside what it says of every page in a browser. */
export const VOICE_SAYS = {
  beside: 'Opened the Incantation page beside the chat.',
  on: 'The Incantation page opens by itself when voice starts.',
  off: 'The Incantation page no longer opens by itself. Open page in the mic band and /incantation browser still open it.',
  unkept: 'That could not be kept, so it is as it was. Try again.',
  failed: '/incantation browser failed. Try again.',
  notSignedOut: 'The Brigade service did not answer, so a kept sign-in may still count.\nNEXT: Try again.',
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

/** What `/incantation`'s args ask of the mod: the page, or whether it opens by itself. Any other text is the skill's. */
/** `/incantation install` typed at this computer opens the page on the setup, and then goes on to the skill (incantation C64). */
export function isInstallCommand(args: unknown): boolean {
  return typeof args === 'string' && /^\s*install\s*$/i.test(args)
}

type PageCommand = 'open' | 'default' | 'on' | 'off' | 'sign-out'
export function voicePageCommand(args: unknown): PageCommand | undefined {
  const asked = typeof args === 'string' ? /^\s*browser(?:\s+(on|off|default|sign-out))?\s*$/i.exec(args) : null
  return asked ? ((asked[1]?.toLowerCase() as PageCommand | undefined) ?? 'open') : undefined
}

type Place = { id: string; config: string }

export async function place($: EngineInterface): Promise<Place | undefined> {
  const id = await $.session.id()
  const { config } = dataPlace($.plugin.root, $.plugin.name, await read($, started))
  if (config === undefined || !SESSION_ID.test(id)) return undefined
  return { id, config }
}

export async function ask($: EngineInterface, { id, config }: Place, voice: VoiceInput) {
  const answer = await askPage($, { config, voice })
  if (answer !== undefined && 'pageKey' in answer && answer.pageKey !== undefined) await keepPageKey($, id, answer.pageKey)
  return answer
}

/** Opens the link that the service answers in the Browser pane, and answers what the owner is told. Undefined when the app lacks one of the two tools, or one refused: a page that nobody sees is none. */
async function openInPane($: EngineInterface, at: Place, setup: boolean): Promise<string | undefined> {
  try {
    if (!(await hasPane($))) return undefined
    const answer = await ask($, at, { open: { session: at.id, isInPane: true, ...(setup && { setup }) } })
    if (answer === undefined || 'refused' in answer || answer.link === undefined) return undefined
    if (!(await showInPane($, answer.link))) return undefined
    // Beside a link the service says only what the owner has to do.
    return answer.said === undefined ? VOICE_SAYS.beside : `${VOICE_SAYS.beside} ${answer.said}`
  } catch {
    return undefined
  }
}

/** Opens a new page: beside the chat, and else in the default browser. With `inDefault`, in the default browser even beside a Browser pane. Answers what the owner is told. */
export async function openVoicePage($: EngineInterface, inDefault = false, setup = false): Promise<string> {
  const at = await place($)
  if (at === undefined) return BROWSER_SAYS.noFolder
  const beside = inDefault ? undefined : await openInPane($, at, setup)
  if (beside !== undefined) return beside
  const answer = await ask($, at, { open: { session: at.id, ...(setup && { setup }) } })
  if (answer === undefined) return BROWSER_SAYS.noAnswer
  if ('refused' in answer) return refusalSays(answer)
  return answer.said ?? BROWSER_SAYS.updating
}

/**
 * Whether a page that the owner did not just send somewhere opens in the default browser, also beside a Browser pane. Their last typed
 * choice decides. With none, it opens beside the chat, where it is seen (GRIM-827), but on a Mac.
 */
export async function opensInDefault($: EngineInterface): Promise<boolean> {
  const chosen = await $.store.get(IN_DEFAULT).catch(() => undefined)
  if (chosen === true || chosen === 'pane') return chosen === true
  // Without the pane every page opens there, so nothing is asked.
  if (!(await hasPane($))) return true
  // Claude Desktop gives the pane no mic, and on a Mac the listener's own mic kept hearing Claude's lines. This Mac rule goes once its echo removal works there.
  return await isMac($)
}

/** How long the chat says where the page went, ms: the browser may open behind the app. */
const SAID_MS = 15_000

/** Opens a page that nobody pressed for, and says in the chat what came of it unless it is beside the chat (GRIM-827). */
async function openUnasked($: EngineInterface, setup = false): Promise<void> {
  const said = await openVoicePage($, await opensInDefault($), setup)
  if (said !== VOICE_SAYS.beside) $.ui.toast(said, { timeoutMs: SAID_MS })
}

/** Voice has started in this chat: a page that is there goes on, and with none one opens. After a reload voice only goes on, so `mayOpen` is false: a page the owner closed stays closed. */
export async function showVoicePage($: EngineInterface, mayOpen: boolean): Promise<void> {
  const at = await place($)
  if (at === undefined) return
  const answer = await ask($, at, await startedInput($, at.id))
  // An older service says nothing of a page.
  if (!mayOpen || answer === undefined || 'refused' in answer || answer.isThere !== false) return
  if ((await $.store.get(PAGE_OFF)) !== true) await openUnasked($)
}

/** Whether an Incantation page is open in a browser, or undefined when the service gave this chat no answer. */
export async function isPageThere($: EngineInterface): Promise<boolean | undefined> {
  const at = await place($)
  const answer = at && (await ask($, at, { isThere: { session: at.id } }))
  return answer !== undefined && 'isThere' in answer ? answer.isThere : undefined
}

/** The time of the last request that was taken. */
let taken = 0

const SKILL = 'grimoire:incantation'
/** What the skill is told when the mod has opened the mic already. */
const PRESSED = 'pressed'

// Runs the skill's starter (press.mjs) in the chat's own folder. Answers its one line.
async function runPress($: EngineInterface, word: 'check' | 'start', timeoutMs: number): Promise<string> {
  const ran = await $.process.run(['node', pressScript(String($.plugin.root)), word], { env: await $.process.hookEnv(), timeoutMs })
  return ran.stdout.trim()
}

// Opens the mic for a press that the rules let through, and then has the chat read the skill (incantation C201).
async function openMic($: EngineInterface, press: { at: number; session: string }): Promise<void> {
  startOpening($, press)
  const checked = await runPress($, 'check', 15_000).catch(() => '')
  if (checked !== 'ok') return startLost($, /^guard [a-z]+$/.test(checked) ? checked.replace(' ', '-') : undefined)
  if ((await pressStands($, press)) !== true) return startDropped()
  if (relayBound()) return startSettled($)
  const started = await runPress($, 'start', 45_000).catch(() => '')
  if (started !== 'listening') return startLost($, /^listener error ([a-z]+)$/.exec(started)?.[1])
  await bindPressed($, press)
  // Taken back while the mic opened.
  if ((await pressStands($, press)) !== true) return endPressed($)
  // Not waited for: behind a busy turn it takes minutes, and the band has to show the open mic meanwhile.
  void $.command.run({ command: SKILL, args: PRESSED }).then(({ text }) => pressedRan($, text), () => endPressed($)).catch(() => undefined)
}

/** While no listener runs: a press on Start listening for the chat that this window holds now starts voice here, once (incantation C177). */
export async function takeStart($: EngineInterface, home: string, now: number): Promise<void> {
  const asked = parseStart(await $.fs.read(startFile(home)).then(String, () => ''), now)
  if (asked === null || asked.stamp === taken || asked.chat !== (await $.session.id())) return
  taken = asked.stamp
  const press = { at: asked.stamp, session: asked.chat }
  // The file is only the bell: a press that the service does not hand out starts nothing.
  const stands = await pressStands($, press, true)
  if (stands !== true && stands !== 'older') return
  // An older service could not take a press back, so the chat starts voice its own way.
  const way = stands === 'older' ? 'chat' : await pressWay($)
  if (way === 'press') return openMic($, press).finally(() => openingOver($))
  startTaken($, press)
  if (way === 'deny') return startLost($, 'rule')
  const { text } = await $.command.run({ command: SKILL }).catch(problem => {
    startLost($)
    throw problem
  })
  if (text) return startLost($)
  startLoaded($)
}

/** Typed at this computer, at the prompt or in an app that hosts the chat. Anywhere else the page would open where nobody is. */
const isHere = (origin: { kind?: string } | undefined) => origin?.kind === 'composer' || origin?.kind === 'sdk'

async function reply($: EngineInterface, asked: PageCommand, origin: { kind?: string } | undefined): Promise<string> {
  if (asked === 'sign-out') {
    // It only closes, so it counts over Remote Control too.
    if (!isHere(origin) && !isTypedAway(origin)) return BROWSER_SAYS.elsewhere
    const at = await place($)
    if (at === undefined) return VOICE_SAYS.notSignedOut
    const answer = await ask($, at, { signOut: { session: at.id } }).catch(() => undefined)
    if (answer === undefined) return VOICE_SAYS.notSignedOut
    // A service from before kept sign-ins says nothing here, and keeps none.
    return 'refused' in answer ? refusalSays(answer) : (answer.said ?? BROWSER_SAYS.updating)
  }
  if (asked === 'open' || asked === 'default') {
    if (isTypedAway(origin)) {
      // The phone's Start listening then starts voice in this chat.
      const at = await place($)
      if (at !== undefined) await ask($, at, { isThere: { session: at.id, isSent: true } }).catch(() => undefined)
      return (await pageLink($, await phoneSigner($), 'voice')).text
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
  // `browser`, with `on`, `off`, `default` and `sign-out`, is the mod's. All else goes on to the skill.
  on('command.run', { command: 'grimoire:incantation' }, async ($, e, next) => {
    // The page walks the setup, and the skill checks Node and uv in the chat.
    if (isInstallCommand(e.args)) {
      if (isHere(e.origin)) await openUnasked($, true).catch(() => undefined)
      return next(e)
    }
    const asked = voicePageCommand(e.args)
    if (asked !== undefined) return { text: await reply($, asked, e.origin) }
    const ran = await next(e)
    // Also for a command that waited over a reload, whose `openMic` is gone.
    if (e.args === PRESSED) await pressedRan($, ran?.text)
    else if (e.origin?.kind === 'plugin' && !ran?.text) startLoaded($)
    return ran
  }).catch(($, e, next) => (voicePageCommand(e.args) === undefined ? next(e) : { text: VOICE_SAYS.failed }))
}
