// The Incantation page of a Claude Code chat, in a browser on this computer
// (docs/spec/0028-voice-page-in-a-browser.md). The Brigade service answers it, on a web server and
// a sign-in of its own. It shows and switches the listener that a chat started, as the mod's band
// does and by the same files. It starts no listener, opens no mic and knows no heard word.

import { SESSION_ID } from '../roster.ts'
import type { BrowserAnswer, VoiceInput } from '../start-run.ts'
import type { Answer, Args, Caller } from '../service/members.ts'
import { askStart, readMic, readSpoken, stopMic, writeMicCommand } from '../service/mic.ts'
import type { Opener } from '../service/opener.ts'
import { refusalOf } from '../service/seats.ts'
import { openWeb } from '../service/web.ts'
import { REFUSALS, SEAT_REFUSALS, VOICE_PAGE_SAYS } from '../service/words.ts'
import { browserVoicePage } from './page.ts'

export type VoiceBrowser = {
  /** Answers one call of a mod, with what its `engine` input holds. */
  call(who: Caller, engine: Args, meta: unknown): Promise<Answer>
  /** How many calls of the page a restart waits for: not those that only wait for voice to start or end. */
  answering(): number
  /** Answers one call of the page as this computer's page has it, for the phone listener, which says what a phone may call (docs/spec/0034-incantation-from-a-phone.md, S7.6). */
  page(body: unknown): Promise<object>
  close(): void
}

export type VoiceBrowserOptions = {
  opener: Opener
  /** Hears that a call has been answered. */
  answered(): void
  failed(what: string, problem: unknown): void
  /** Here for the tests. */
  home?: string
}

/** How long a page's call waits for voice to start or end, and how often it looks. */
const NEXT_MS = 9 * 1000
const LOOK_MS = 250
/** A page that has not asked for this long has gone. */
const THERE_MS = 10 * 1000

type PageAnswer = { data: object } | { refused: string }

export function openVoiceBrowser({ opener, answered, failed, home }: VoiceBrowserOptions): VoiceBrowser {
  /** Where the page's press starts voice: the chat that opened it, or the one that has started voice since. */
  let chat: string | undefined
  /** When the page last asked, or was opened. */
  let seenAt = 0
  /** What ends each call that waits. */
  const waiting = new Set<() => void>()
  /** Takes the next link in place of the browser. */
  let takeLink: ((link: string) => void) | undefined

  const web = openWeb({
    page: browserVoicePage(),
    answer: answerPage,
    opener: { ...opener, open: async link => (takeLink ? takeLink(link) : opener.open(link)) },
    answered,
    ended: () => [...waiting].forEach(end => end()),
    failed,
  })

  // --- the page's calls (S3) ---

  const isOnNow = () => readMic(home) !== null

  /** Answers when voice is no longer as the page knows it, and at the latest after `NEXT_MS`. */
  function next(isOn: unknown): Promise<PageAnswer> {
    seenAt = Date.now()
    return new Promise(done => {
      const end = () => {
        clearInterval(looks)
        clearTimeout(patience)
        waiting.delete(end)
        done({ data: { isOn: isOnNow() } })
      }
      const look = () => void (isOnNow() !== isOn && end())
      const looks = setInterval(look, LOOK_MS)
      const patience = setTimeout(end, NEXT_MS)
      waiting.add(end)
      look()
    })
  }

  function view(): PageAnswer {
    const mic = readMic(home)
    return { data: mic ? { state: 'on', mic, heard: '', said: readSpoken(home), missed: [], notices: [] } : { state: 'ready' } }
  }

  /** All that the page may call. Any other name is refused, those of the voice server's own page included. */
  async function answerPage(body: unknown): Promise<PageAnswer> {
    const { tool, inputs } = (body ?? {}) as Args
    const { act, isOn } = (inputs ?? {}) as Args
    switch (tool) {
      case 'voice_next':
        return next(isOn)
      case 'voice_view':
        return view()
      case 'voice_mute':
        // The listener does it a moment later, and the page sees that at a next look.
        return 'refused' in writeMicCommand(act, home) ? { refused: VOICE_PAGE_SAYS.unmuted } : { data: {} }
      case 'voice_stop':
        return 'refused' in (await stopMic(home)) ? { refused: VOICE_PAGE_SAYS.unstopped } : { data: {} }
      case 'voice_start':
        return isOnNow() || (chat !== undefined && askStart(chat, home)) ? { data: {} } : { refused: VOICE_PAGE_SAYS.notSetUp }
      default:
        return { refused: VOICE_PAGE_SAYS.tool }
    }
  }

  // --- the mod's calls (S5) ---

  async function open(isInPane: boolean): Promise<BrowserAnswer> {
    let link: string | undefined
    takeLink = isInPane ? given => void (link = given) : undefined
    const opened = await web.open('')
    if (opened === 'opened') seenAt = Date.now()
    return link === undefined ? { said: VOICE_PAGE_SAYS[opened] } : { link }
  }

  // One after another, as the link of one could else go where the other's belongs.
  let opening: Promise<unknown> = Promise.resolve()
  function openInTurn(isInPane: boolean): Promise<BrowserAnswer> {
    const mine = opening.then(() => open(isInPane))
    opening = mine.catch(() => {})
    return mine
  }

  async function answerMod(who: Caller, engine: Args, meta: unknown): Promise<BrowserAnswer | { refused: string }> {
    const why = refusalOf(who, engine, meta)
    if (why) return { refused: why }
    const { open: wanted, started, isThere } = (engine.voice ?? {}) as VoiceInput
    const session = (wanted ?? started ?? isThere)?.session
    if (typeof session !== 'string' || !SESSION_ID.test(session)) return { refused: SEAT_REFUSALS.session }
    // A chat that only asks whether a page is there has started nothing.
    if (wanted || started) chat = session
    if (wanted) return openInTurn(wanted.isInPane === true)
    return { isThere: web.isOpen() && Date.now() - seenAt < THERE_MS }
  }

  return {
    async call(who, engine, meta) {
      try {
        return { text: JSON.stringify(await answerMod(who, engine, meta)) }
      } catch (problem) {
        failed('tool status', problem)
        return { refused: REFUSALS.service }
      }
    },
    answering: () => web.answering() - waiting.size,
    page: answerPage,
    close: () => web.close(),
  }
}
