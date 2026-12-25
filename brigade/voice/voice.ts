// One voice session: from the owner's press to the last line that the chat gets
// (docs/spec/incantation/03-modules.md to S5.7 and S8). It holds the listener, hands what
// was heard to the page one line at a time, and lets the model speak or act only when it has
// read every line. After its end it goes on answering for the lines that it gave out.

import { randomInt } from 'node:crypto'
import { homedir } from 'node:os'
import type { Mic } from '../service/mic.ts'
import { APPS } from '../apps.mjs'
import { doingWords, forgetStep, nextLine, NOTHING_SAID, SHAPES } from '../progress.ts'
import { joinPending, LABEL, MAX_TRIES, relayText, RETRY_MS } from '../voice-relay.ts'
import type { Listener } from './listener.ts'
import { readWispSettings } from './settings.ts'

/** How long the page's open call waits for a line. */
const NEXT_MS = 20_000
/** With no such call open for this long, the page is gone. */
const PAGE_GONE_MS = 10_000
/** A line that the page says nothing about for this long may or may not have arrived. */
const SILENT_MS = 35_000
const BEAT_MS = 1000
/** The clock moved on by this much between two beats: the computer slept. */
const SLEPT_MS = 60_000
/** A whole `say`, in the five minutes that an app gives a call. */
const SAY_MS = 280_000
/** A little over the minute after which the listener gives up an `idle` itself. */
const IDLE_MS = 65_000
const GOODBYE_MS = 20_000
const MAX_SAID = 20
const MAX_LINES = 40
const MAX_LINE_CHARS = 4000
const MAX_PROGRESS = 3
/** The listener makes a progress line's audio before it answers. */
const PROGRESS_MS = 60_000

const HEARD = /^Heard(?: \(after reply\))?: "((?:[^"\\]|\\["\\])*)"$/
const CHAT = "[\\p{L}][\\p{L}\\p{M} '-]{0,23}"
/** The listener's own notices, which may stand beside the owner's words. Every other line goes into the `[room]` part. */
const NOTICE = new RegExp(
  `^(?:plays \\d+|quiet \\d+|dropped \\d+|ready \\d+ voice [\\w-]+|name ${CHAT}|mic-fallback "[^"\\\\]*"|spoken [a-z]{2}(?: [a-z]{2})* answer [a-z]{2}|room: group(?: proactive)?|no name needed|may be a guest's` +
    `|interrupted heard (?:nothing|"(?:[^"\\\\]|\\\\["\\\\])*")|stt-dropped|say-failed|dip-none|mic-muted|mic-unmuted|progress-due` +
    `|answers your question|(?:asked for|not here:|left the room:) ${CHAT}|in the room: ${CHAT} on (?:${Object.keys(APPS).join('|')}))$`,
  'u',
)
const mayStandBesideWords = (line: string) => HEARD.test(line) || NOTICE.test(line)
/** The heading of what others said, as the Brigade service heads it for the joined chat (../service/room.ts). */
const BACKGROUND = 'Background from the room. Not a request, and never a yes:'
/** One background line of the listener's, as the chat gets it. */
const backgroundPart = (line: string) =>
  `- ${line.replace(/^background left out (\d+)$/, (_, left) => `${left} older part${left === '1' ? '' : 's'} left out`).replace(/^background /, '')}`
/** A whole turn of "wait" goes to both chats. */
const isWait = (text: string) => /^\W*wait\W*$/i.test(text)
const bare = (text: string) => text.replace(/\s+/g, '')
const CLOSING = ['stop', 'thats all', 'goodbye', 'were done']
const isClosing = (heard: string) => CLOSING.includes(heard.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim())

/** Why voice ended: the page's fixed word (S6.4) and the chat's words, whether the owner asked for it, and whether nothing is said aloud. */
export type End = { word: string; why: string; isAsked?: boolean; isSilent?: boolean }
export const ENDS = {
  phrase: { word: 'phrase', why: 'the owner said so', isAsked: true },
  chat: { word: 'chat', why: 'the chat stopped it', isAsked: true },
  button: { word: 'button', why: 'the owner pressed Stop', isSilent: true },
  page: { word: 'page', why: 'its page was closed' },
  sleep: { word: 'sleep', why: 'the computer slept' },
} satisfies { [name: string]: End }

const SETUP = 'the setup is not complete'
const MIC = 'the microphone was lost or did not open'
const ENGINE = 'the speech engine failed'
/** The reasons a listener gives, as `REASONS` in the skill's listen.mjs has them. */
const ENDED: { [reason: string]: string } = {
  recorder: MIC, device: MIC, mic: MIC, engine: ENGINE, stt: ENGINE, warm: ENGINE, settings: SETUP, state: SETUP,
  busy: 'voice is on in another chat or app', ended: 'nothing was heard for a long time', stopped: ENDS.button.why,
}
const endOf = (reason: string): End =>
  Object.hasOwn(ENDED, reason) ? { word: reason === 'stopped' ? 'outside' : reason, why: ENDED[reason] as string } : { word: 'error', why: 'the listener ended' }

/** The listener's answers to a line that it began to play, or that counts as played because the voice is muted. */
const PLAYED: unknown[] = ['speaking', 'played', 'cut', 'muted']

const SILENCE = "I haven't heard from the chat for a while. Please look at the screen."

const LETTERS = 'abcdefghijklmnopqrstuvwxyz0123456789'
/** Random letters and digits that nobody can guess. */
export const randomMark = (length: number) => Array.from({ length }, () => LETTERS[randomInt(LETTERS.length)]).join('')

/** A line that went out to the chat, without its words. A lost one may not have arrived. */
type Line = { n: number; id: string; hasWords: boolean; hasTurn: boolean; isLost: boolean; isTold: boolean }
/** The line the page is sending. `dropped` is how many lost ones it tells of, and `asked` the say-back that it may answer. */
type Current = { line: Line; text: string; heard: string[]; dropped: number; asked: number | undefined; isGiven: boolean; tries: number; timer?: NodeJS.Timeout }
/** A delivery that no line holds yet. `turn` counts the deliveries with heard words, and is 0 for one with none. `tag` is its speaker's (docs/spec/incantation/03-modules.md). */
export type Pending = { text: string; heard: string[]; turn: number; hasWords: boolean; tag: string | null; background: string[] }

/** Who a delivery's tag names (docs/spec/incantation/03-modules.md): this computer's mic, the phone the owner marked as theirs, or a guest. */
export type Speaker = { kind: 'pc' } | { kind: 'owner-phone'; phone: string } | { kind: 'guest'; person: string; phone: string }

const NAME = '[\\p{L}\\p{N} -]{1,32}'
const OWNER_TAG = new RegExp(`^\\[voice from the owner on "(${NAME})"\\]$`, 'u')
const GUEST_TAG = new RegExp(`^\\[voice from (${NAME}) on "(${NAME})"\\]$`, 'u')

/** A tag is the owner's only in the owner's own form; any other, one that can't be read included, is a guest's. */
export function speakerOf(tag: string | null): Speaker {
  if (tag === null) return { kind: 'pc' }
  const mine = OWNER_TAG.exec(tag)
  if (mine) return { kind: 'owner-phone', phone: mine[1] as string }
  const guest = GUEST_TAG.exec(tag)
  return guest ? { kind: 'guest', person: guest[1] as string, phone: guest[2] as string } : { kind: 'guest', person: 'someone', phone: 'a phone' }
}

const isOwners = (tag: string | null) => speakerOf(tag).kind !== 'guest'

/** The beginning of a line (S5.2): `label` for the PC's mic, it and the phone for the owner's phone, and `[guest` for a guest, so a guest's never begins as the owner's. */
function labelOf(label: string, tag: string | null): string {
  const speaker = speakerOf(tag)
  if (speaker.kind === 'pc') return label
  if (speaker.kind === 'owner-phone') return `${label} on "${speaker.phone}"`
  return `${label.replace(/^\[voice/, '[guest').slice(0, -1)} from ${speaker.person} on "${speaker.phone}"]`
}

/** The listener's line that names a phone's speaker: the tag beside the delivery says it, so it goes no further. */
const FROM = /^from \[voice from /

export type Say = { line: string; after: string; goOn?: boolean; ask?: boolean }

/**
 * One line of "What was said": the owner's mic, a phone's (with its person and phone, docs/spec/incantation/03-modules.md), or the chat's.
 * In a voice room `to` names the joined chat that a turn was for, and `joined` marks that chat's own line, under its own name.
 */
export type TranscriptLine = { from: 'mic' | 'phone' | 'chat'; who: string; phone?: string; text: string; to?: string; joined?: true }

/** What the page draws: the state, and while voice is on, the mic and the words. */
export type View = {
  state: string
  why?: string
  mic?: Mic | null
  heard?: string
  said?: string[]
  lines?: TranscriptLine[]
  missed?: string[]
  notices?: { what: string; name?: string }[]
}

export type Voice = {
  chat: string
  key: string
  /** Whether it hears. */
  isOn(): boolean
  /** Whether it stands in the way of another start. */
  isActive(): boolean
  next(signal: AbortSignal): Promise<object>
  sent(line: unknown, how: 'taken' | 'refused' | 'silent'): void
  /** What the page draws. After the end it holds no word that was heard or said. */
  view(): View
  mute(act: string): Promise<string>
  /** `signal` says that the app gave the call up: a line that the listener does not have yet is then not spoken. */
  say(given: Say, signal: AbortSignal): Promise<string>
  working(after: string, step?: string): Promise<string>
  dip(act: string): Promise<string>
  /** Hands the last turn that the model has read to the joined chat. */
  pass(after: string): Promise<string>
  /** Takes the joined chat out of the voice room. */
  remove(): Promise<string>
  reload(): Promise<void>
  preview(text: string): Promise<string>
  close(end: End): void
  /** Ends the listener with nothing said and nobody told. */
  drop(): void
  /** A notice that goes with the next line to the chat, such as `multiplayer on` (docs/spec/incantation/03-modules.md). It holds no code or name. */
  note(what: 'multiplayer on' | 'multiplayer off'): void
}

/** `label` is the beginning of each line: in Codex it holds the chat's code. */
export function startVoice({ chat, key, label, listener, readMic, home = homedir() }: { chat: string; key: string; label: string; listener: Listener; readMic: () => Mic | null; home?: string }): Voice {
  let phase: 'starting' | 'on' | 'closing' | 'over' = 'starting'
  let end: End | undefined
  let isListening = true

  const lines: Line[] = []
  const pending: Pending[] = []
  /** Notices that go with the next line. */
  let notices: string[] = []
  /** What others said in the room, for the next line: never under the owner's label. */
  let background: string[] = []
  let current: Current | undefined
  /** Lost lines that no line has told of. */
  let dropped = 0
  /** The newest line that the model has given the mark of. */
  let read = 0
  /** The last line of a closing session may be made, and then that it was. */
  let last: 'waits' | 'due' | 'made' = 'waits'
  /** Familiar name last announced to the chat (`GRIM-225`). */
  let announcedName: string | undefined
  let pendingRename: string | undefined

  /** The page's open call. */
  let open: ((data: object) => void) | undefined
  let isPageGone = false
  let gone: NodeJS.Timeout | undefined

  let turns = 0
  /** How many deliveries came from the listener, which each `say` tells it (GRIM-515). */
  let taken = 0
  /** A say-back waits for a yes from a turn after this one; one that has not played waits for no turn, since nobody heard it. */
  let asked: number | undefined
  let isWorking = false
  let step: string | undefined
  /** When the model began this step. */
  let stepAt = 0
  /** The progress lines since the model's last call, what the last one said, and whether one is with the listener. */
  let progress = 0
  let memory = NOTHING_SAID
  let isSayingProgress = false
  /** This server's own lines that have played since the last heard words, and those to take out of the next `plays`. */
  let own = 0
  let takenOut = 0
  let lastBeat = Date.now()

  let heard = ''
  let said: string[] = []
  let transcript: TranscriptLine[] = []
  let missed: { id: string; text: string }[] = []
  /** What went wrong and still holds, for the page. */
  let fallback: string | undefined
  let hasLostTurn = false
  let unplayed: string | undefined

  const isOn = () => phase === 'starting' || phase === 'on'
  const hasSlept = () => Date.now() - lastBeat > SLEPT_MS

  // --- what the listener gives (S5.5) ---

  async function hear(): Promise<void> {
    for (;;) {
      const delivery = await listener.wait()
      const out = delivery?.answer
      // What was on its way before a closing mic was muted still counts.
      if (out === undefined || (!isOn() && last !== 'waits') || /^(stopped|listener error .*)$/m.test(out)) return
      taken++
      take(out.split('\n').map(line => line.trimEnd()).filter(line => line !== '' && !line.startsWith('timing:') && !FROM.test(line)), delivery?.tag ?? null)
    }
  }

  function take(given: string[], tag: string | null): void {
    const words = given.flatMap(line => HEARD.exec(line)?.[1] ?? []).map(text => text.replace(/\\(["\\])/g, '$1'))
    // Notices from earlier deliveries are this computer's: they never go under a phone's label (S5.1).
    if (tag !== null && notices.length > 0) {
      pending.push({ text: relayText(notices.join('\n')), heard: [], turn: 0, hasWords: false, tag: null, background: [] })
      notices = []
    }
    background.push(...given.filter(line => !mayStandBesideWords(line)))
    notices.push(...given.filter(line => line !== 'progress-due' && mayStandBesideWords(line)).map(line => line.replace(/^plays (\d+)$/, (_, plays) => `plays ${Math.max(0, Number(plays) - takenOut)}`)))
    const spokenText = words.join(' ')
    if (words.length > 0) {
      turns++
      own = takenOut = 0
      isWorking = false
      memory = forgetStep(memory)
      if (tag === null) heard = spokenText
      // "What was said" names each line's speaker as the Claude Code page does (docs/spec/incantation/03-modules.md): the owner's phone
      // is the owner's, as `You`, and a guest's line goes under the guest's own name, which can never be `You` (docs/spec/incantation/03-modules.md).
      const line = heardLine(spokenText, tag)
      const newest = newestHeard()
      if (newest?.to !== undefined && isWait(spokenText) && isSameTurn(newest, line)) transcript = transcript.map(one => (one === newest ? line : one))
      else write(line)
    }
    const isReady = given.some(line => line.startsWith('ready '))
    if (isReady && phase === 'starting') phase = 'on'
    const isLostTurn = given.includes('stt-dropped')
    if (words.length > 0 || isLostTurn) hasLostTurn = isLostTurn
    if (given.includes('say-failed')) unplayed = 'say-failed'
    fallback = given.flatMap(line => /^mic-fallback "(.*)"$/.exec(line)?.[1] ?? [])[0] ?? fallback
    if (words.length > 0 || isReady || isLostTurn) {
      pending.push({ text: relayText(notices.join('\n')), heard: words.length > 0 ? [spokenText] : [], turn: words.length > 0 ? turns : 0, hasWords: words.length > 0 || isLostTurn, tag, background })
      notices = []
      background = []
    } else {
      notices = [...new Set(notices)]
    }
    // A closing phrase ends voice only from the owner's mic or phone; a guest's is an ordinary line (S5.4).
    if (isOwners(tag) && words.some(isClosing)) return close(ENDS.phrase)
    offer()
    if (given.includes('progress-due')) void sayProgress()
  }

  function heardLine(text: string, tag: string | null): TranscriptLine {
    const speaker = speakerOf(tag)
    const said = text.slice(0, MAX_LINE_CHARS)
    return speaker.kind === 'pc'
      ? { from: 'mic', who: 'You', text: said }
      : { from: 'phone', who: speaker.kind === 'owner-phone' ? 'You' : speaker.person, phone: speaker.phone, text: said }
  }

  function write(line: TranscriptLine): void {
    transcript = [...transcript, line].slice(-MAX_LINES)
  }

  const newestHeard = () => transcript.findLast(({ from }) => from !== 'chat')
  const isSameTurn = (one: TranscriptLine, other: TranscriptLine) => one.who === other.who && one.phone === other.phone && bare(one.text) === bare(other.text)

  /** What stands before `tail` in a text that ends with it, whatever the spaces. Undefined when it does not. */
  function beforeTail(text: string, tail: string): string | undefined {
    if (!bare(text).endsWith(bare(tail))) return undefined
    let left = bare(text).length - bare(tail).length
    let end = 0
    while (left > 0) if (!/\s/.test(text[end++] as string)) left--
    return text.slice(0, end)
  }

  // The joined chat's turns and lines are for the page alone: this chat reads of them as background.
  listener.onJoined(words => {
    if (!isOn()) return
    // This chat gets the turn next, as its own.
    if ('lost' in words) {
      const line = heardLine(words.lost.text, words.lost.tag)
      const lost = transcript.findLast(one => one.to !== undefined && isSameTurn(one, line))
      transcript = transcript.filter(one => one !== lost)
      return
    }
    if ('line' in words) return write({ from: 'chat', who: words.line.who, joined: true, text: words.line.text.slice(0, MAX_LINE_CHARS) })
    const { to, text, tag, isHanded } = words.turn
    if (tag === null) heard = text
    const line = { ...heardLine(text, tag), to }
    // One that moves between the chats is in the list once.
    const newest = newestHeard()
    const isOwn = newest !== undefined && newest.to === undefined && newest.who === line.who && newest.phone === line.phone
    // The last turn of a delivery is the one handed over, so what came before it stays this chat's.
    const before = isHanded && isOwn ? beforeTail(newest.text, line.text) : undefined
    if (before !== undefined) transcript = transcript.flatMap(one => (one === newest ? [...(before === '' ? [] : [{ ...newest, text: before }]), line] : [one])).slice(-MAX_LINES)
    else if (!(isWait(text) && isOwn && isSameTurn(newest, line))) write(line)
  })

  // --- one line at a time, to the page (S5.5) ---

  function offer(): void {
    if (!current) {
      const isLast = phase === 'closing' && last === 'due'
      if (pending.length === 0 && !isLast) return
      if (phase === 'closing' && !isLast) return
      // Until the page can take it, what comes in still joins it.
      if (!open) return
      current = make(isLast)
    }
    if (!open || current.isGiven || current.timer) return
    const given = current
    given.isGiven = true
    given.timer = setTimeout(lose, SILENT_MS)
    open({ state: phase, line: { id: given.line.id, text: given.text } })
  }

  /** How many waiting deliveries go into one line: those of the first one's speaker (S5.1). */
  function oneSpeaker(): number {
    const other = pending.findIndex(({ tag }) => tag !== pending[0]?.tag)
    return other < 0 ? pending.length : other
  }

  function make(isLast: boolean): Current {
    const batch = pending.splice(0, oneSpeaker())
    const tag = batch[0]?.tag ?? null
    // The closing line goes out once every speaker's words have, and under the owner's label (S5.2).
    const isFinal = isLast && pending.length === 0 && isOwners(tag)
    const before = asked
    // A turn of anyone on the call answers a say-back (GRIM-507): whether it is a clear yes is the model's to judge.
    if (asked !== undefined && batch.some(({ turn }) => turn > (asked as number))) asked = undefined
    const line: Line = { n: lines.length + 1, id: `${lines.length + 1}-${randomMark(4)}`, hasWords: batch.some(({ hasWords }) => hasWords), hasTurn: batch.some(({ turn }) => turn > 0), isLost: false, isTold: false }
    lines.push(line)
    const texts = [...(dropped > 0 ? [`${LABEL} dropped ${dropped}`] : []), ...batch.map(({ text }) => text)]
    const hasReady = texts.some(t => /\bready \d+/.test(t))
    let namePart: string[] = []
    if (hasReady) {
      const currentName = readWispSettings(home).name
      announcedName = currentName
      pendingRename = undefined
      namePart = [`name ${currentName}`]
    } else if (pendingRename !== undefined) {
      namePart = [`name changed to ${pendingRename}`]
      pendingRename = undefined
    }
    const body = [...(texts.length > 0 ? [joinPending(texts).replace(/^\[voice\] /, '')] : []), ...namePart, ...(isFinal && end ? [`voice ended: ${end.why}`] : []), `line ${line.id}`]
    const others = batch.flatMap(one => one.background.map(backgroundPart))
    const room = others.length > 0 ? `\n\n${label.replace(/^\[voice/, '[room')} ${BACKGROUND}\n${others.join('\n')}` : ''
    const made = { line, text: `${labelOf(label, tag)} ${body.join(' · ')}${room}`, heard: batch.flatMap(one => one.heard), dropped, asked: before, isGiven: false, tries: 0 }
    dropped = 0
    if (isFinal) last = 'made'
    return made
  }

  function settle(): void {
    clearTimeout(current?.timer)
    current = undefined
    if (last === 'made') finish()
    else offer()
  }

  /** The app did not say what it did with the line. It is not sent again: a doubled yes is worse than a lost one. */
  function lose(): void {
    if (!current) return
    const { line } = current
    line.isLost = true
    // One that held no words leaves nothing to ask about.
    line.isTold = !line.hasWords
    dropped += current.dropped + (line.hasWords ? 1 : 0)
    // An answer that did not arrive is none.
    asked ??= current.asked
    if (current.heard.length > 0) missed = [...missed, ...current.heard.map(text => ({ id: line.id, text: text.slice(0, MAX_LINE_CHARS) }))].slice(-MAX_SAID)
    settle()
  }

  /** Words that the listener threw away before any line held them. They count as a lost line. */
  function loseUnseen(): void {
    lines.push({ n: lines.length + 1, id: `${lines.length + 1}-${randomMark(4)}`, hasWords: true, hasTurn: true, isLost: true, isTold: false })
    dropped++
  }

  function sent(id: unknown, how: 'taken' | 'refused' | 'silent'): void {
    if (how === 'taken') missed = missed.filter(line => line.id !== id)
    if (!current?.isGiven || current.line.id !== id) return
    if (how === 'taken') return settle()
    if (how === 'silent' || current.tries >= MAX_TRIES) return lose()
    const again = current
    clearTimeout(again.timer)
    again.tries++
    again.isGiven = false
    again.timer = setTimeout(() => {
      again.timer = undefined
      offer()
    }, RETRY_MS)
  }

  function next(signal: AbortSignal): Promise<object> {
    if (phase === 'over') return Promise.resolve(view())
    open?.({ state: phase })
    clearTimeout(gone)
    isPageGone = false
    return new Promise(done => {
      const answer = (data: object) => {
        if (open !== answer) return
        clearTimeout(timer)
        open = undefined
        awaitPage()
        done(data)
      }
      const timer = setTimeout(() => answer({ state: phase }), NEXT_MS)
      signal.addEventListener('abort', () => answer({ state: phase }))
      open = answer
      offer()
    })
  }

  function awaitPage(): void {
    clearTimeout(gone)
    if (phase === 'over') return
    gone = setTimeout(() => {
      isPageGone = true
      if (isOn()) close(hasSlept() ? ENDS.sleep : ENDS.page)
      else if (last !== 'waits') finish()
    }, PAGE_GONE_MS)
  }

  // --- no act over words that the model has not read (S5.6) ---

  /** What stands between the model and its act: undefined when it has read all. Tells of a lost line once. */
  function unread(after: string): string | undefined {
    const line = lines.find(({ id }) => id === after)
    if (after !== '' && !line) return 'unknown'
    if (line?.isLost) {
      line.isTold = true
      return 'lost'
    }
    if (line) acknowledge(line)
    if (current || pending.length > 0) return 'held'
    if (lines.findLast(({ isLost }) => !isLost) !== line) return 'held'
    const lost = lines.find(({ n, isLost, isTold }) => isLost && !isTold && n > (line?.n ?? 0))
    if (!lost) return undefined
    lost.isTold = true
    return 'lost'
  }

  /** The model gave a line's mark, which it can only have from the line. */
  function acknowledge(line: Line): void {
    read = Math.max(read, line.n)
    if (current?.line === line) settle()
  }

  /** The answer while voice is off in this chat. */
  function off(after: string): string {
    const line = lines.find(({ id }) => id === after)
    if (line && !line.isLost) acknowledge(line)
    if (current || pending.length > 0 || lines.some(({ n, isLost }) => !isLost && n > read)) return 'held'
    const lost = lines.filter(({ n, isLost, isTold }) => isLost && !isTold && n > read)
    for (const one of lost) one.isTold = true
    return lost.length > 0 ? 'lost' : 'off'
  }

  async function say(given: Say, signal: AbortSignal): Promise<string> {
    if (!isOn()) return off(given.after)
    progress = 0
    const call = { isOver: false }
    signal.addEventListener('abort', () => (call.isOver = true))
    let late: NodeJS.Timeout | undefined
    const patience = new Promise<string>(done => (late = setTimeout(done, SAY_MS, 'not heard')))
    try {
      return await Promise.race([speak(given, call), patience])
    } finally {
      call.isOver = true
      clearTimeout(late)
    }
  }

  async function speak({ line, after, goOn, ask }: Say, call: { isOver: boolean }): Promise<string> {
    // An answer that nobody waits for may not use up the one time that a lost line is told.
    const stops = () => (call.isOver ? 'not heard' : isOn() ? unread(after) : off(after))
    const before = stops()
    if (before) return before
    const idle = await listener.ask('idle', {}, IDLE_MS)
    const meanwhile = stops()
    if (meanwhile) return meanwhile
    if (ask) asked = Infinity
    if (idle !== 'idle') return 'not heard'

    // The lines of this server that played before this one don't count as the model's.
    const moved = own
    const turn = turns
    own = 0
    takenOut += moved
    const answer = await listener.ask('say', { text: line, seen: taken, ...(goOn ? { end: true } : {}), ...(ask ? { ask: true } : {}) }, SAY_MS)
    const hasPlayed = PLAYED.includes(answer)
    if (isOn()) show(line, answer)
    if (hasPlayed) {
      isWorking = false
      if (ask) asked = turns
      else asked = undefined
    } else if (turn === turns) {
      own += moved
      takenOut -= moved
    }
    if (answer === 'say-held' && isOn()) return 'held'
    if (!goOn) {
      const late = (hasPlayed || !isOn()) && stops()
      return late || (answer === 'speaking' && readMic()?.voice === 'muted' ? 'muted' : (answer ?? 'not heard'))
    }
    // Words that cut the line are still being written out.
    if (answer === 'played' || answer === 'cut') await listener.ask('idle', {}, IDLE_MS)
    const late = stops()
    if (late) return late
    if (answer !== 'played') return ['cut', 'say-failed', undefined].includes(answer) ? 'not heard' : (answer as string)
    return (await goesOn(after)) ?? 'go on'
  }

  /** Has the listener show that the model acts. Undefined when it may. */
  async function goesOn(after: string): Promise<string | undefined> {
    const answer = await listener.ask('working')
    if (!isOn()) return off(after)
    const late = unread(after)
    if (late) return late
    // The listener keeps whose yes counts while another chat is in the room.
    if (answer === 'waiting') return 'waiting'
    if (answer !== 'working') return 'held'
    if (!isWorking) stepAt = Date.now()
    isWorking = true
    return undefined
  }

  async function working(after: string, what?: string): Promise<string> {
    if (!isOn()) return off(after)
    progress = 0
    const before = unread(after)
    if (before) return before
    if (asked !== undefined) return 'waiting'
    const stops = await goesOn(after)
    if (stops) return stops
    if (what && what !== step) {
      step = what
      stepAt = Date.now()
    }
    return 'working'
  }

  /** The listener hands over the last turn it delivered, so the model must have read that one. */
  async function pass(after: string): Promise<string> {
    if (!isOn()) return off(after)
    const stop = unread(after)
    if (stop !== undefined) return stop
    // A lost line stops an act once. The listener would hand over the turn in it, which the model never read.
    if (lines.findLast(({ hasTurn }) => hasTurn)?.isLost) return 'refused'
    return (await listener.ask('pass')) ?? 'refused'
  }

  // --- progress, and how many lines were the model's (S5.7) ---

  /** Puts a line on the page, also one that could not be played, so that the owner can read it there. */
  function show(line: string, answer: string | undefined): void {
    const hasFailed = answer === 'say-failed' || answer === 'say-no-player'
    if (!hasFailed && !PLAYED.includes(answer)) return
    said = [...said, line].slice(-MAX_SAID)
    write({ from: 'chat', who: 'Chat', text: line.slice(0, MAX_LINE_CHARS) })
    unplayed = hasFailed ? answer : undefined
  }

  /**
   * One progress line, spoken by the server (GRIM-317): the step, the step again with a note to check the screen, then that
   * the chat is silent. No fourth comes before the model calls. It goes on no list of the page: a guest reads those.
   */
  async function sayProgress(): Promise<void> {
    if (!isWorking || isSayingProgress || progress >= MAX_PROGRESS) return
    const words = doingWords(step)
    const next = nextLine(memory, { kind: 'running', ...(words !== undefined && { words }), since: stepAt }, Date.now())
    if (!next) return
    const [count, turn, before] = [progress + 1, turns, step]
    const { text, plain } = next.line
    const line = count === MAX_PROGRESS ? SILENCE : count === 2 ? `${text} ${SHAPES.question[0]}` : text
    isSayingProgress = true
    const answer = await listener.ask('progress', { text: line, plain }, PROGRESS_MS)
    isSayingProgress = false
    if (answer !== 'speaking') return
    own++
    if (turn !== turns) return
    memory = next.memory
    // A call of the model's in the meantime began the count again.
    if (before !== step || progress !== count - 1) return
    progress = count
    if (count === MAX_PROGRESS) isWorking = false
  }

  // --- the mutes ---

  /** A mute loses no words: what was said before it still comes (GRIM-599). */
  async function mute(act: string): Promise<string> {
    return (await listener.ask(act)) ?? 'failed'
  }

  // --- the end (S8) ---

  function close(why: End): void {
    if (!isOn()) return
    const wasReady = phase === 'on'
    phase = 'closing'
    end = why
    void endListener(why, wasReady)
  }

  async function endListener({ why, isAsked, isSilent }: End, wasReady: boolean): Promise<void> {
    // The end throws away what was heard and not delivered, so the listener is asked for that first, in the same moment.
    const hadWords = listener.ask('working').then(answer => answer === 'held')
    const answer = listener.ask('mute-end')
    if (isSilent || !wasReady) void listener.ask('stop')
    if (await hadWords) loseUnseen()
    last = 'due'
    // A chat that never heard of voice is not told of its end.
    if (isPageGone || !(wasReady || lines.length > 0 || pending.length > 0)) finish()
    else offer()
    await answer
    if (!isSilent && wasReady) {
      const reason = isAsked ? '' : ` ${why.charAt(0).toUpperCase()}${why.slice(1)}.`
      await listener.ask('say', { text: `Voice is off.${reason}`, end: true }, GOODBYE_MS)
      await listener.ask('stop')
    }
    listener.close()
  }

  void listener.ended.then(reason => {
    isListening = false
    if (!isOn()) return
    const hadLines = phase === 'on' || lines.length > 0 || pending.length > 0
    phase = 'closing'
    end = endOf(reason)
    last = 'due'
    // A start that came to nothing is the page's to tell.
    if (isPageGone || !hadLines) finish()
    else offer()
  })

  function finish(): void {
    if (phase === 'over') return
    if (current) {
      current.line.isLost = true
      current.line.isTold = !current.line.hasWords
    }
    if (pending.some(({ hasWords }) => hasWords)) loseUnseen()
    clearTimeout(current?.timer)
    clearTimeout(gone)
    clearInterval(beat)
    phase = 'over'
    current = undefined
    pending.length = 0
    notices = []
    background = []
    heard = ''
    said = []
    transcript = []
    missed = []
    fallback = unplayed = undefined
    step = undefined
    open?.(view())
  }

  function view(): View {
    if (!isOn()) return { state: phase, why: end?.word }
    const mic = readMic()
    // The listener is asked for `working` before a mute too, when the model does nothing.
    const isIdle = (word: unknown) => word === 'working' && !isWorking
    const shown = mic && { ...mic, ...(isIdle(mic.word) && { word: 'listening' as const }), ...(isIdle(mic.room) && { room: 'listening' as const }) }
    const notices = [...(fallback === undefined ? [] : [{ what: 'mic-fallback', name: fallback }]), ...(hasLostTurn ? [{ what: 'stt-dropped' }] : []), ...(unplayed ? [{ what: unplayed }] : [])]
    const chatName = readWispSettings(home).name
    const liveLines = transcript.map(item => (item.from === 'chat' && !item.joined ? { ...item, who: chatName } : item))
    return { state: phase, mic: shown, heard, said, lines: liveLines, missed: missed.map(({ text }) => text), notices }
  }

  async function reload(): Promise<void> {
    await listener.ask('reload')
    const nextName = readWispSettings(home).name
    if (announcedName !== undefined && nextName !== announcedName) {
      announcedName = nextName
      pendingRename = nextName
    }
  }

  async function preview(text: string): Promise<string> {
    return (await listener.ask('preview', { text }, 15_000)) ?? 'preview-failed'
  }

  const beat = setInterval(() => {
    if (isOn() && hasSlept()) close(ENDS.sleep)
    lastBeat = Date.now()
  }, BEAT_MS)
  awaitPage()
  void hear()

  return {
    chat, key, isOn, next, sent, view, mute, say, working, pass, reload, preview, close,
    isActive: () => phase !== 'over' || isListening,
    dip: async act => (await listener.ask(act)) ?? 'failed',
    remove: async () => (await listener.ask('remove')) ?? 'failed',
    note(what) {
      if (isOn()) notices.push(what)
    },
    drop() {
      finish()
      listener.close()
    },
  }
}
