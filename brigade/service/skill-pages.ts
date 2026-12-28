// Skill-page session manager, state persistence, dynamic skill builder loader,
// and untrusted data escaping/envelopes (GRIM-465).

import { isDeepStrictEqual } from 'node:util'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { pageOf, viewOf } from '../apps.mjs'
import { HOLD_MS } from './holds.ts'
import type { LeadNotice, Members } from './members.ts'
import { openSelfChecks, SELF_CHECK } from './self-check.ts'
import type { SelfCheckResult } from './self-check.ts'
import type { SkillWeb } from './skill-web.ts'
import type { Host } from './wire.ts'
import { SKILL_PAGE_REFUSAL_NEXTS, SKILL_PAGE_REFUSALS, UNDRAWN_SAYS } from './words.ts'

/** `page` is any self-contained .html file; the others are grimoire's own pages. */
export const SKILL_KINDS = ['eagle-eye', 'contract', 'groundtrack', 'page'] as const
/** The self-check is offered to a Claude chat that draws pages alone, so it is not on the list above. */
export type SkillKind = (typeof SKILL_KINDS)[number] | typeof SELF_CHECK

export const SKILL_PAGE_DEFAULT_HOLD_MS = 25_000
export const SKILL_PAGE_DEFAULT_ACK_MS = 5_000
export const SKILL_PAGE_DEFAULT_WAIT_MS = 30_000
export const SKILL_PAGE_MAX_OPEN = 20
export const SKILL_PAGE_MAX_PAYLOAD = 1024 * 1024 // 1 MiB

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..', '..')

const BUILDER_PATHS: Record<Exclude<SkillKind, 'page' | typeof SELF_CHECK>, string> = {
  'eagle-eye': join(ROOT, 'skills', 'eagle-eye', 'lib', 'page.mjs'),
  contract: join(ROOT, 'skills', 'contract', 'scripts', 'page.mjs'),
  groundtrack: join(ROOT, 'skills', 'groundtrack', 'scripts', 'page.mjs'),
}

export type SkillLoadInput = {
  sourcePath?: string
  data?: unknown
  title?: string
  sel?: string
  graph?: string
  site?: boolean
  shared?: boolean
  folder?: string
}

export type SkillLoadResult =
  | {
      ok: true
      kind: SkillKind
      title: string
      data: unknown
      summary: string
      templateHtml: string
      stateKey: string
      extra?: Record<string, unknown>
    }
  | { ok: false; error: string; next: string }

export type ContractValidationResult = {
  ok: boolean
  error?: string
  next?: string
  answers?: unknown
  summary?: string
}

export type SkillBuilderModule = {
  loadPageInput: (input: SkillLoadInput) => Promise<SkillLoadResult>
  renderStaticHtml?: (input: { data: unknown; title?: string; [k: string]: unknown }) => string
  validateContractAnswers?: (input: { draftPath?: string; draftData?: unknown; answersText: string; scratchFolder?: string; shared?: boolean }) => Promise<ContractValidationResult> | ContractValidationResult
}

export type SkillPageCommand =
  | { id: string; kind: 'read' }
  | { id: string; kind: 'act'; action: unknown }
  | { id: string; kind: 'reload'; rev: number; title: string; kindName: string; data: unknown; extra?: Record<string, unknown>; savedState: unknown; sentMark?: string }
  | { id: string; kind: 'popout_state' }
  | { id: string; kind: 'sent'; sentMark: string }
  | { id: string; kind: 'state'; savedState: unknown; sentMark: string | undefined }
  | { id: string; kind: 'wake' }
  | { id: string; kind: 'close' }

export type SkillPageSubmission = {
  seq: number
  at: number
  text: string
  payload?: unknown
  envelope: string
  firstLine: string
  consumed: boolean
  /** The page's mark of the answers in it, until Reset or another draft makes them old. */
  mark?: string
  /** Where it waits for the agent when no pane could give it to the chat. */
  notice?: LeadNotice
}

/** A send given to the pane. `hasLeftInbox` when an older copy of it waited in the inbox, where it goes back if the app refuses it. */
type Wake = { wakeText: string; sub: SkillPageSubmission; claimedBy?: string; hasLeftInbox?: boolean }

type Relayed = { ok: true } | { ok: false; error: string; next: string; isKept?: true }

export type SkillPageSession = {
  pageId: string
  leadId: string
  host: Host | undefined
  skill: SkillKind
  title: string
  summary: string
  data: unknown
  extra?: Record<string, unknown>
  templateHtml: string
  stateKey: string
  sourcePath?: string
  scratchFolder?: string
  shared: boolean
  surface: 'browser' | 'mcp-app'
  browserUrl?: string
  poppedOut: boolean
  hasSavedInBrowser: boolean
  /** What the copy in the browser started with or saved last. */
  inBrowser: unknown
  /** The opener started a browser for it, as it opened or as it moved there. */
  isShown?: boolean
  /** It moves to the browser because the app did not draw it, until the browser was started. */
  moving?: Promise<void>
  paneDetached: boolean
  appAttached: boolean
  closed: boolean
  savedState: unknown
  /** When the person did what `savedState` holds. */
  stateAt: number
  epoch: string
  version: number
  /** Which data the page has: one more at each reload that changes it. */
  rev: number
  /** A page in a Claude chat that the lead fills in with the person, from its opening to its send: whose card holds the call. */
  led?: { view: string; isPaused: boolean }
  /** Sent from a Claude chat. A card that only loads again after it holds no call. */
  isSent?: boolean
  /** The app's id of the newest card that shows the page; undefined where the app gives none. */
  newestCard?: string
  /** The copy in the app that has the page: its calls carry this, and the calls of any other change nothing. */
  view?: string
  /** The view before it, whose card may still have a save on its way. */
  formerView?: string
  /** The draft that the card of `view` shows, by its `stateKey`, and the one that `formerView` showed. */
  viewKey?: string
  formerKey?: string
  /** Whether the card that has the page has saved. Then its answers are the newer ones. */
  hasSaved?: boolean
  /** What the page calls the answers of the last send that was taken: its own digest of them, never their text. In memory alone. */
  sentMark?: string
  builder: SkillBuilderModule
  submissions: SkillPageSubmission[]
  appCommands: SkillPageCommand[]
  pendingAcks: Map<string, { timer: ReturnType<typeof setTimeout>; resolve: (res: AckResult) => void }>
  waiters: Set<(sub: SkillPageSubmission | null) => void>
  /** The sends given to the pane, by the command that names each, until the app has said what became of it. The pane gets the text when it claims one. */
  wakes: Map<string, Wake>
  /** What becomes of each text that is on its way to the chat, so that a second press shares the answer of the first. */
  sending: Map<string, Promise<Relayed>>
  /** Runs from the pane's last call until its next one is overdue. */
  quietTimer?: ReturnType<typeof setTimeout>
}

export type AckResult = {
  ok: boolean
  result?: unknown
  control?: unknown
  state?: unknown
  error?: string
  code?: string
  next?: string
}

export type SkillPagesOptions = {
  dataDir: string
  skillWeb: SkillWeb
  /** Serves the pages of the kind `page`, on an origin of their own. */
  outsideWeb: SkillWeb
  members: Pick<Members, 'enqueueLeadNotice'>
  /** Opens a link in the default browser. False when this computer can't open one. */
  opener?: (url: string) => boolean | void | Promise<boolean | void>
  vouchOf?: (leadId: string) => string | undefined
  skillLoaders?: Partial<Record<SkillKind, () => Promise<SkillBuilderModule>>>
  isRestarting?: () => boolean
  now?: () => number
  holdMs?: number
  ackTimeoutMs?: number
  ledWaitMs?: number
  waitTimeoutMs?: number
  /** grimoire's version, and the times of the self-check. */
  version?: string
  selfCheckHoldMs?: number
  selfCheckLimitMs?: number
}

const SINGLE_LINE_UNSAFE = /[\p{Cc}\p{Default_Ignorable_Code_Point}\u2028\u2029]/gu
const BODY_UNSAFE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\p{Default_Ignorable_Code_Point}\u2028\u2029]/gu

const toHexEscape = (ch: string): string =>
  [...ch]
    .map(c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}${c.length > 1 ? `\\u${c.charCodeAt(1).toString(16).padStart(4, '0')}` : ''}`)
    .join('')

/** Escapes control, ignorable, and line/paragraph separator characters as `\uXXXX`. */
export const escapeControlSingleLine = (text: string): string => text.replace(SINGLE_LINE_UNSAFE, toHexEscape)

/** Escapes unsafe characters and neutralizes embedded `<skill_page_data>` / `</skill_page_data>` tags. */
export const escapeUntrustedBody = (text: string): string =>
  text
    .replace(BODY_UNSAFE, toHexEscape)
    .replace(/<\/?skill_page_data/gi, m => `\\u003c${m.slice(1)}`)

const escapeAttr = (text: string): string =>
  escapeControlSingleLine(text)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')

/** Wraps untrusted skill-page text or control output in `<skill_page_data untrusted="true" ...>`. */
export function formatSkillPageData(opts: { kind: string; pageId: string; title: string; body: string }): string {
  const safeKind = escapeAttr(opts.kind)
  const safeId = escapeAttr(opts.pageId)
  const safeTitle = escapeAttr(opts.title)
  const safeBody = escapeUntrustedBody(opts.body)
  return `<skill_page_data untrusted="true" kind="${safeKind}" page_id="${safeId}" title="${safeTitle}">\n${safeBody}\n</skill_page_data>`
}

const isTooLarge = (state: unknown): boolean => Buffer.byteLength(JSON.stringify(state ?? null) ?? 'null', 'utf8') > SKILL_PAGE_MAX_PAYLOAD

function sanitizeStateKey(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9._-]+/g, '_')
  if (cleaned.length > 0 && cleaned.length <= 120 && !cleaned.startsWith('.')) return cleaned
  return `sp-${createHash('sha256').update(raw, 'utf8').digest('hex').slice(0, 24)}`
}

/** The page file as it is, but for its line ends, which a browser makes one kind before it checks a script's hash. */
const OUTSIDE_PAGE: SkillBuilderModule = {
  async loadPageInput({ sourcePath, title }) {
    const refused = { ok: false as const, error: SKILL_PAGE_REFUSALS.badFile, next: SKILL_PAGE_REFUSAL_NEXTS.badFile }
    if (sourcePath === undefined || !isAbsolute(sourcePath) || !/\.html?$/i.test(sourcePath)) return refused
    let html: string
    try {
      const bytes = readFileSync(sourcePath)
      const mark = bytes.subarray(0, 2).toString('hex')
      html = new TextDecoder(mark === 'fffe' ? 'utf-16le' : mark === 'feff' ? 'utf-16be' : 'utf-8').decode(bytes)
    } catch {
      return refused
    }
    return {
      ok: true,
      kind: 'page',
      title: title?.trim() || 'Page',
      data: null,
      summary: 'A self-contained page, open in the browser.',
      templateHtml: html.replace(/\r\n?/g, '\n'),
      stateKey: '',
    }
  },
}

/** The self-check takes nothing but its name. */
const SELF_CHECK_PAGE: SkillBuilderModule = {
  async loadPageInput() {
    return { ok: true, kind: SELF_CHECK, title: 'Self-check', data: null, summary: 'Checks what a page in this chat can do. NEXT: Call skill_page_wait for the result.', templateHtml: '', stateKey: '' }
  },
}

/** Brigade writes no answers down for these. */
/** The page that the lead fills in together with the person, so it holds a call also in a Claude chat. */
const LED: SkillKind = 'contract'
/** Claude may look at each call of a page for some seconds, so there a command has longer to come back. */
const LED_WAIT_MS = 30_000
const KEEPS_NOTHING: readonly SkillKind[] = ['page', SELF_CHECK]

/** The refusals a page may name by their code. Only the code is the page's. */
const PAGE_CODES = ['sendProtected', 'resetProtected', 'controlNotFound', 'controlDisabled', 'optionNotFound', 'notTextInput', 'readOnlyInput', 'unknownAct', 'pageDisconnected', 'actTimeout', 'notLive', 'cutOff', 'closed'] as const

const markOf = (mark: unknown): string | undefined => (typeof mark === 'string' && mark && mark.length <= 64 ? mark : undefined)

function refusalOf(code: string | undefined): string {
  const known = PAGE_CODES.find(one => one === code) ?? 'pageFailed'
  return `${SKILL_PAGE_REFUSALS[known]}\nNEXT: ${SKILL_PAGE_REFUSAL_NEXTS[known]}`
}

export const isSkillKind = (value: unknown): value is SkillKind =>
  typeof value === 'string' && (value === SELF_CHECK || (SKILL_KINDS as readonly string[]).includes(value))

export type SkillPages = ReturnType<typeof openSkillPages>

export function openSkillPages(options: SkillPagesOptions) {
  const now = options.now ?? (() => Date.now())
  const holdMs = options.holdMs ?? SKILL_PAGE_DEFAULT_HOLD_MS
  const ledHoldMs = options.holdMs ?? HOLD_MS
  const ledWaitMs = options.ledWaitMs ?? LED_WAIT_MS
  const ackTimeoutMs = options.ackTimeoutMs ?? SKILL_PAGE_DEFAULT_ACK_MS
  const waitTimeoutMs = options.waitTimeoutMs ?? SKILL_PAGE_DEFAULT_WAIT_MS
  const storageDir = join(options.dataDir, 'skill-pages')
  const selfChecks = openSelfChecks({
    folder: options.dataDir,
    version: options.version,
    now,
    ...(options.selfCheckHoldMs !== undefined ? { holdMs: options.selfCheckHoldMs } : {}),
    ...(options.selfCheckLimitMs !== undefined ? { limitMs: options.selfCheckLimitMs } : {}),
  })

  const sessions = new Map<string, SkillPageSession>()
  const stateCache = new Map<string, unknown>()
  const heldPolls = new Map<string, Set<() => void>>()
  /** When the person last pressed Reset on a page, also on one that has closed since. */
  const resets = new Map<string, number>()
  /** The page of each card. One that has closed stays here, so its card says so. */
  const cards = new Map<string, string>()
  let seq = 1
  let cmdSeq = 1
  let closedAll = false

  const webOf = (session: SkillPageSession) => (session.skill === 'page' ? options.outsideWeb : options.skillWeb)

  /**
   * A page in a Claude chat calls when it opens and when the person sends, resets or opens it in the browser, for each call may ask
   * the person or take seconds (GRIM-719). It polls nothing, so nobody reads it live, and its app keeps the draft of each card.
   */
  const isQuiet = (session: SkillPageSession) => !pageOf(session.host) && session.skill !== SELF_CHECK && session.surface === 'mcp-app' && !session.appAttached

  /** A date to come is none: this computer's clock was set back since, and it would stop all that the person does until then. */
  const past = (at = 0) => (at <= now() ? at : 0)

  /** Whether `state` says nothing that `known` does not say. A page may save a part of what it gives at a press. */
  const isPartOf = (state: unknown, known: unknown) =>
    Boolean(state && known && typeof state === 'object' && typeof known === 'object') && Object.entries(state as object).every(([name, value]) => isDeepStrictEqual(value, (known as Record<string, unknown>)[name]))

  const isKey = (key: unknown): key is string => typeof key === 'string' && key !== '' && sanitizeStateKey(key) === key

  /** Why the lead can't read or work the page now. */
  function whyNotLive(session: SkillPageSession): string | undefined {
    if (!isQuiet(session) || session.poppedOut) return undefined
    if (session.led?.isPaused) return SKILL_PAGE_REFUSALS.pagePaused
    return session.led ? undefined : SKILL_PAGE_REFUSALS.notLive
  }

  /** Ends the held call, and what the lead asked for with it: a later card must not run that. */
  function endLed(session: SkillPageSession): void {
    if (!session.led) return
    session.led = undefined
    session.appCommands = []
    for (const ack of session.pendingAcks.values()) {
      clearTimeout(ack.timer)
      ack.resolve({ ok: false, code: 'notLive', error: SKILL_PAGE_REFUSALS.notLive, next: SKILL_PAGE_REFUSAL_NEXTS.notLive })
    }
    session.pendingAcks.clear()
    wakePolls(session.pageId)
  }

  /** Keeps the draft of a page that is gone, as after a restart of the service, for its next opening. `at`: when the person made it or sent it, and nothing newer is lost for it. */
  function keepDraftOf(pageId: string, key: unknown, draft: unknown, at?: number): { isKept: boolean; isOld?: true } {
    if (!isKey(key) || draft === undefined || draft === null || isTooLarge(draft)) return { isKept: false }
    if (at !== undefined && (past(resets.get(pageId)) >= at || savedAt(key) >= at)) return { isKept: false, isOld: true }
    return { isKept: savePersistedState(key, draft, false, at) }
  }

  /**
   * Reset in a Claude chat, or in the browser for one. The app keeps a draft for each card, so the service remembers when a page was
   * reset, and an empty file says it for the draft after a restart: a card with an older draft drops it when it loads again.
   * `at` is the press: the call can take seconds, and what the person does or sends meanwhile is newer than the reset (GRIM-782).
   */
  function clearDrafts(pageId: string, key: unknown, at = now()): boolean {
    if (!isKey(key)) return false
    // A date to come is no press: it would drop what the person does until then.
    const pressed = Math.min(at, now())
    const noteReset = (id: string) => resets.set(id, Math.max(past(resets.get(id)), pressed))
    noteReset(pageId)
    for (const one of sessions.values()) {
      if (sanitizeStateKey(one.stateKey) !== key) continue
      noteReset(one.pageId)
      if (past(one.stateAt) > pressed) continue
      forgetSent(one)
      one.savedState = null
      one.stateAt = pressed
    }
    return savedAt(key) > pressed || savePersistedState(key, null, false, pressed)
  }

  function clearedAt({ pageId, stateKey }: SkillPageSession): number | undefined {
    return past(resets.get(pageId)) || (loadPersistedState(stateKey) === null ? savedAt(stateKey) || undefined : undefined)
  }

  /** Brigade writes nothing down for a page of the kind `page`. */
  function keepState(session: SkillPageSession, nextState: unknown, reset: boolean, at?: number): void {
    session.savedState = reset && nextState === undefined ? null : nextState
    session.stateAt = Math.min(at ?? Infinity, now())
    if (KEEPS_NOTHING.includes(session.skill)) return
    if (reset && !pageOf(session.host)) clearDrafts(session.pageId, sanitizeStateKey(session.stateKey))
    // Another opening of the page may have sent something newer.
    else if (at === undefined || savedAt(session.stateKey) < at) savePersistedState(session.stateKey, nextState, reset, at)
  }

  function statePathOf(stateKey: string): string {
    return join(storageDir, `${sanitizeStateKey(stateKey)}.json`)
  }

  /** When the person did what the file holds, or 0 with no file. */
  function savedAt(stateKey: string): number {
    const file = statePathOf(stateKey)
    return existsSync(file) ? past(Math.floor(statSync(file).mtimeMs)) : 0
  }

  function loadPersistedState(stateKey: string): unknown {
    const file = statePathOf(stateKey)
    if (stateCache.has(file)) return stateCache.get(file)
    if (!existsSync(file)) return null
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8'))
      stateCache.set(file, parsed)
      return parsed
    } catch {
      return null
    }
  }

  /** Whether the file holds it now. The file's date is `at`, when the person did it, for a card's draft is compared with that. */
  function savePersistedState(stateKey: string, nextState: unknown, reset = false, at?: number): boolean {
    if (reset) {
      stateCache.delete(statePathOf(stateKey))
      try {
        rmSync(statePathOf(stateKey), { force: true })
      } catch {
        // Ignore unlink errors if no file exists.
      }
      return true
    }
    stateCache.set(statePathOf(stateKey), nextState)
    try {
      mkdirSync(storageDir, { recursive: true })
      writeFileSync(statePathOf(stateKey), JSON.stringify(nextState ?? null), { encoding: 'utf8', mode: 0o600 })
      // Half a millisecond on top, so that no rounding of the date puts it before `at`.
      const date = (Math.min(at ?? Infinity, now()) + 0.5) / 1000
      utimesSync(statePathOf(stateKey), date, date)
      return true
    } catch {
      // A page that is open goes on with what the memory holds.
      return false
    }
  }

  async function loadBuilder(skill: SkillKind): Promise<SkillBuilderModule | undefined> {
    const injected = options.skillLoaders?.[skill]
    if (injected) {
      try {
        return await injected()
      } catch {
        return undefined
      }
    }
    if (skill === 'page') return OUTSIDE_PAGE
    if (skill === SELF_CHECK) return SELF_CHECK_PAGE
    const target = BUILDER_PATHS[skill]
    if (!existsSync(target)) return undefined
    try {
      return (await import(pathToFileURL(target).href)) as SkillBuilderModule
    } catch {
      return undefined
    }
  }

  function wakePolls(pageId: string): void {
    const set = heldPolls.get(pageId)
    if (!set) return
    for (const wake of [...set]) wake()
  }

  function enqueueAppCommand(session: SkillPageSession, cmd: SkillPageCommand): void {
    session.appCommands.push(cmd)
    session.version++
    wakePolls(session.pageId)
  }

  function forgetSent(session: SkillPageSession): void {
    session.sentMark = undefined
    for (const one of session.submissions) one.mark = undefined
  }

  function noteCard(session: SkillPageSession, card: string | undefined): void {
    if (card === undefined) return
    cards.set(card, session.pageId)
    session.newestCard = card
  }

  /** Gives the page to a copy that starts. A command that the copy before took and did not finish is not run again. */
  function giveView(session: SkillPageSession): string {
    session.formerView = session.view
    session.formerKey = session.viewKey
    session.viewKey = session.stateKey
    session.hasSaved = false
    session.view = randomUUID()
    // A late change is about the copy that had the page then, and the next one may start with newer answers.
    session.appCommands = session.appCommands.filter(one => one.kind !== 'state')
    const waiting = new Set(session.appCommands.map(one => one.id))
    for (const [id, ack] of [...session.pendingAcks]) {
      if (waiting.has(id)) continue
      clearTimeout(ack.timer)
      session.pendingAcks.delete(id)
      ack.resolve({ ok: false, code: 'cutOff', error: SKILL_PAGE_REFUSALS.cutOff, next: SKILL_PAGE_REFUSAL_NEXTS.cutOff })
    }
    wakePolls(session.pageId)
    return session.view
  }

  function sendAppCommandRpc(session: SkillPageSession, build: (id: string) => SkillPageCommand, timeout = ackTimeoutMs): Promise<AckResult> {
    if (session.closed) {
      return Promise.resolve({
        ok: false,
        code: 'closed',
        error: SKILL_PAGE_REFUSALS.closed,
        next: SKILL_PAGE_REFUSAL_NEXTS.closed,
      })
    }
    if (!session.appAttached && !session.led) {
      return Promise.resolve({
        ok: false,
        code: 'pageDisconnected',
        error: SKILL_PAGE_REFUSALS.pageDisconnected,
        next: SKILL_PAGE_REFUSAL_NEXTS.pageDisconnected,
      })
    }
    const id = `cmd-${cmdSeq++}`
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        // The app held the page's call, or the card is gone.
        if (session.led) return endLed(session)
        session.pendingAcks.delete(id)
        resolve({
          ok: false,
          code: 'actTimeout',
          error: SKILL_PAGE_REFUSALS.actTimeout,
          next: SKILL_PAGE_REFUSAL_NEXTS.actTimeout,
        })
      }, timeout)
      timer.unref?.()
      session.pendingAcks.set(id, { timer, resolve })
      enqueueAppCommand(session, build(id))
    })
  }

  /** The pane beside a copy in the browser is gone, as far as anybody can tell, or it is there after all. */
  function setPane(session: SkillPageSession, isThere: boolean): void {
    session.appAttached = isThere
    if (session.paneDetached === !isThere) return
    session.paneDetached = !isThere
    webOf(session).setDetached(session.pageId, !isThere)
  }

  /**
   * An app can drop its pane without a word: no `detach`, and the held call stays open. So a pane that makes no new call
   * within the time it has for an answer counts as gone, until it calls again (GRIM-839).
   */
  function expectCall(session: SkillPageSession): void {
    clearTimeout(session.quietTimer)
    if (!pageOf(session.host) || closedAll || session.closed) return
    session.quietTimer = setTimeout(() => {
      if (!session.poppedOut || heldPolls.has(session.pageId)) return
      setPane(session, false)
    }, ackTimeoutMs)
    session.quietTimer.unref?.()
  }

  /** The app said no. One that timed out, or whose page loaded again first, may be in the chat all the same. */
  function isRefusal(answer: AckResult): boolean {
    return !answer.ok && answer.code !== 'actTimeout' && answer.code !== 'cutOff'
  }

  /** Gives a send to the agent that waits for one. */
  function handToWaiter(session: SkillPageSession, sub: SkillPageSubmission): boolean {
    if (session.waiters.size === 0) return false
    sub.consumed = true
    for (const wake of [...session.waiters]) wake(sub)
    session.waiters.clear()
    return true
  }

  function putInInbox(session: SkillPageSession, sub: SkillPageSubmission): void {
    sub.notice = options.members.enqueueLeadNotice(session.leadId, { firstLine: sub.firstLine, text: sub.envelope })
  }

  /** The agent gets a send that the app refused: at once when it waits for one, else where an older copy waited. */
  function keepRefused(session: SkillPageSession, wake: Wake): void {
    if (!handToWaiter(session, wake.sub) && wake.hasLeftInbox) putInInbox(session, wake.sub)
  }

  /** Gives a send to the chat through the pane. `unclaimed` when no pane asked for the text, which none can get after that. */
  async function sendThroughPane(session: SkillPageSession, wakeText: string, sub: SkillPageSubmission): Promise<AckResult | 'unclaimed'> {
    for (;;) {
      const wake: Wake = { wakeText, sub }
      let id = ''
      const answer = await sendAppCommandRpc(session, given => {
        id = given
        session.wakes.set(id, wake)
        return { id, kind: 'wake' }
      })
      session.appCommands = session.appCommands.filter(one => one.id !== id)
      // The app may still ask the person about one that was claimed, and take it later.
      if (wake.claimedBy === undefined || answer.code !== 'actTimeout') session.wakes.delete(id)
      if (answer.ok || answer.code === 'closed') return answer
      if (wake.claimedBy !== undefined) {
        sub.consumed = false
        if (isRefusal(answer)) keepRefused(session, wake)
        return answer
      }
      // The page loaded again before it claimed the send, so its new copy is asked.
      if (answer.code !== 'cutOff') return 'unclaimed'
    }
  }

  /** The same answers sent again take the place of those that still wait for the agent. True when one of those left the inbox. */
  function replaceWaiting(session: SkillPageSession, sub: SkillPageSubmission): boolean {
    let hasLeftInbox = false
    for (const one of session.submissions) {
      if (one === sub || one.consumed || one.text !== sub.text) continue
      if (one.notice?.takeBack()) hasLeftInbox = true
      one.consumed = true
    }
    return hasLeftInbox
  }

  /** Gives a send to the chat through the pane beside the browser, or keeps it for the agent. */
  async function relay(session: SkillPageSession, wakeText: string, sub: SkillPageSubmission): Promise<Relayed> {
    const answer = session.appAttached ? await sendThroughPane(session, wakeText, sub) : 'unclaimed'
    // A page that the chat closes takes its submissions with it.
    if (answer !== 'unclaimed' && !answer.ok && answer.code === 'closed') return { ok: false, error: SKILL_PAGE_REFUSALS.closedForPerson, next: SKILL_PAGE_REFUSAL_NEXTS.closedForPerson }
    // The chat took it, or the agent read it with `skill_page_wait` meanwhile.
    if (sub.consumed) return { ok: true }
    if (answer === 'unclaimed') {
      if (session.appAttached) setPane(session, false)
      replaceWaiting(session, sub)
      putInInbox(session, sub)
      return { ok: false, error: SKILL_PAGE_REFUSALS.chatWaits, next: SKILL_PAGE_REFUSAL_NEXTS.chatWaits, isKept: true }
    }
    const why = isRefusal(answer) ? 'chatRefused' : 'chatSilent'
    return { ok: false, error: SKILL_PAGE_REFUSALS[why], next: SKILL_PAGE_REFUSAL_NEXTS[why], isKept: true }
  }

  async function handleSubmission(
    session: SkillPageSession,
    text: string,
    payload: unknown,
    mark?: string,
  ): Promise<{ ok: true; wakeText?: string; submission?: number; ifRefused?: { error: string; next: string } } | { ok: false; error: string; next: string; isKept?: true }> {
    const rawSize = Buffer.byteLength(text, 'utf8') + (payload === undefined ? 0 : Buffer.byteLength(JSON.stringify(payload) ?? '', 'utf8'))
    if (rawSize > SKILL_PAGE_MAX_PAYLOAD) {
      return { ok: false, error: SKILL_PAGE_REFUSALS.submissionTooLarge, next: SKILL_PAGE_REFUSAL_NEXTS.submissionTooLarge }
    }

    let summaryNote = ''
    if (session.skill === 'contract' && session.builder.validateContractAnswers) {
      const verdict = await session.builder.validateContractAnswers({
        draftPath: session.sourcePath,
        draftData: session.data,
        answersText: text,
        ...(session.scratchFolder !== undefined ? { scratchFolder: session.scratchFolder } : {}),
        shared: session.shared,
      })
      if (!verdict.ok) {
        return {
          ok: false,
          error: verdict.error ?? SKILL_PAGE_REFUSALS.validationFailed,
          next: verdict.next ?? SKILL_PAGE_REFUSAL_NEXTS.validationFailed,
        }
      }
      if (verdict.summary) summaryNote = `\n${verdict.summary}`
    }

    const body = `${text}${summaryNote}`
    const envelope = formatSkillPageData({
      kind: session.skill,
      pageId: session.pageId,
      title: session.title,
      body,
    })
    const safeTitle = escapeControlSingleLine(session.title)
    const firstLine = `Skill page submission: ${session.skill} — ${safeTitle}`
    const vouch = options.vouchOf?.(session.leadId)
    const prefix = vouch ? `[brigade ${vouch}]` : '[brigade]'
    const wakeText = `${prefix} ${firstLine}\n${envelope}`

    // Such an app's chat hears of the inbox only when something there asks for it, so a send that waits there is never told as sent.
    const isRelayed = pageOf(session.host) !== undefined && (session.poppedOut || session.surface === 'browser')
    const same = isRelayed ? session.sending.get(text) : undefined
    if (same) return same

    const sub: SkillPageSubmission = {
      seq: seq++,
      at: now(),
      text,
      payload,
      envelope,
      firstLine,
      consumed: false,
      mark,
    }
    session.submissions.push(sub)

    if (isRelayed) {
      const asked = session.appAttached ? [...session.wakes.values()].find(one => one.claimedBy === session.view && one.sub.text === text) : undefined
      if (asked) {
        // The app still asks the person about these same answers. This copy waits in place of that one, and the app's answer is for it.
        if (replaceWaiting(session, sub)) asked.hasLeftInbox = true
        asked.sub = sub
        return { ok: false, error: SKILL_PAGE_REFUSALS.chatSilent, next: SKILL_PAGE_REFUSAL_NEXTS.chatSilent, isKept: true }
      }
    }

    if (session.waiters.size > 0) {
      if (isRelayed) replaceWaiting(session, sub)
      handToWaiter(session, sub)
      return { ok: true }
    }

    if (isRelayed) {
      const sent = relay(session, wakeText, sub).finally(() => session.sending.delete(text))
      session.sending.set(text, sent)
      return sent
    }
    if (pageOf(session.host)) {
      if (session.surface === 'mcp-app' && !session.poppedOut) {
        return { ok: true, wakeText, submission: sub.seq, ifRefused: { error: SKILL_PAGE_REFUSALS.chatRefused, next: SKILL_PAGE_REFUSAL_NEXTS.chatRefused } }
      }
    }

    options.members.enqueueLeadNotice(session.leadId, {
      firstLine,
      text: envelope,
    })
    return { ok: true }
  }

  async function registerBrowserSurface(session: SkillPageSession): Promise<{ url: string; port: number }> {
    const opened = await webOf(session).openPage({
      pageId: session.pageId,
      skill: session.skill,
      title: session.title,
      kind: session.skill,
      getHtml: () => session.templateHtml,
      getState: () => session.savedState,
      poppedOut: session.poppedOut,
      paneDetached: session.paneDetached,
      onSubmit: (text, payload) => handleSubmission(session, text, payload),
      onState: (nextState, reset) => {
        // A copy that connects again sends what it had, and the card may hold something newer by then.
        if (!reset && isPartOf(nextState, session.inBrowser)) return
        session.inBrowser = nextState
        session.hasSaved = true
        session.hasSavedInBrowser = true
        keepState(session, nextState, reset)
      },
      ...(session.skill === 'page'
        ? {}
        : {
            openInBrowser: async () => {
              if (!options.opener || !session.browserUrl) return false
              return (await options.opener(session.browserUrl)) !== false
            },
          }),
    })
    session.browserUrl = opened.url
    return { url: opened.url, port: opened.port }
  }

  /** From here on the copy in the browser is the live one, so a card that starts late asks for nothing more. */
  async function startInBrowser(session: SkillPageSession): Promise<void> {
    try {
      const { url } = await registerBrowserSurface(session)
      if (session.closed) return void (await webOf(session).closePage(session.pageId))
      session.isShown = options.opener !== undefined && (await options.opener(url)) !== false
    } catch {
      session.isShown = false
    }
  }

  function ownSession(leadId: string, pageId: string): { session: SkillPageSession } | { refused: string } {
    const session = sessions.get(pageId)
    if (!session) return { refused: SKILL_PAGE_REFUSALS.noPage }
    if (session.closed) return { refused: SKILL_PAGE_REFUSALS.closed }
    if (session.leadId !== leadId) return { refused: SKILL_PAGE_REFUSALS.notForLead }
    return { session }
  }

  function formatReadResult(session: SkillPageSession, raw: unknown): string {
    const obj = (raw && typeof raw === 'object' ? raw : {}) as {
      treeText?: unknown
      controls?: unknown
      state?: unknown
      poppedOut?: unknown
      paneDetached?: unknown
    }
    const tree = typeof obj.treeText === 'string' && obj.treeText ? obj.treeText : '(no interactive controls)'
    const bodyParts = [
      `surface=${session.poppedOut ? 'browser (popped out)' : session.surface} popped_out=${session.poppedOut} pane_detached=${session.paneDetached}`,
      `controls:\n${tree}`,
    ]
    if (obj.state !== undefined && obj.state !== null) {
      bodyParts.push(`state=${JSON.stringify(obj.state)}`)
    }
    return formatSkillPageData({
      kind: session.skill,
      pageId: session.pageId,
      title: session.title,
      body: bodyParts.join('\n'),
    })
  }

  return {
    async open(args: {
      leadId: string
      host: Host | undefined
      hasPanel: boolean
      /** A Claude Code chat that draws pages: a page opens there only when the call asks for `mcp-app` by name, or is the self-check. */
      isClaudeThatDraws?: boolean
      /** The app of this chat has left a page undrawn and has asked for none since. */
      isUndrawn?: boolean
      skill: unknown
      sourcePath?: unknown
      data?: unknown
      title?: unknown
      sel?: unknown
      graph?: unknown
      shared?: unknown
      folder?: unknown
      surface?: unknown
      pageId?: unknown
      card?: string
      openBrowser?: boolean
      /** What the client said its version is. */
      clientVersion?: string
    }) {
      if (closedAll) return { refused: SKILL_PAGE_REFUSALS.closed }
      if (!isSkillKind(args.skill) || (args.skill === SELF_CHECK && !args.isClaudeThatDraws)) return { refused: SKILL_PAGE_REFUSALS.missingSkill }
      const isSelfCheck = args.skill === SELF_CHECK

      const sourcePath = !isSelfCheck && typeof args.sourcePath === 'string' ? args.sourcePath : undefined
      const title = typeof args.title === 'string' ? args.title : undefined
      const sel = typeof args.sel === 'string' ? args.sel : undefined
      const graph = typeof args.graph === 'string' ? args.graph : undefined
      const shared = typeof args.shared === 'boolean' ? args.shared : undefined
      const folder = !isSelfCheck && typeof args.folder === 'string' ? args.folder : undefined
      const asked = typeof args.pageId === 'string' && args.pageId.trim() ? args.pageId.trim() : undefined
      const shown = asked === undefined ? undefined : sessions.get(asked)
      // A card in a Claude chat can't become a page in the browser, so one that is asked for there opens anew.
      const isMoved = args.isClaudeThatDraws === true && args.surface === 'browser' && shown?.leadId === args.leadId && shown.surface === 'mcp-app' && !shown.poppedOut && !shown.closed
      const replacePageId = isMoved ? undefined : asked

      if (!replacePageId && sessions.size >= SKILL_PAGE_MAX_OPEN) {
        return { refused: SKILL_PAGE_REFUSALS.tooManyPages }
      }

      if (replacePageId) {
        const check = ownSession(args.leadId, replacePageId)
        if ('refused' in check) return check
        // The two kinds have origins of their own, and a page keeps the one it opened on.
        if (KEEPS_NOTHING.includes(args.skill) || KEEPS_NOTHING.includes(check.session.skill)) return { refused: SKILL_PAGE_REFUSALS.noReuse }
      }

      const builder = await loadBuilder(args.skill)
      if (!builder) return { refused: SKILL_PAGE_REFUSALS.builderUnavailable }

      const loaded = await builder.loadPageInput({
        ...(sourcePath !== undefined ? { sourcePath } : {}),
        ...(args.data !== undefined ? { data: args.data } : {}),
        ...(title !== undefined ? { title } : {}),
        ...(sel !== undefined ? { sel } : {}),
        ...(graph !== undefined ? { graph } : {}),
        ...(shared !== undefined ? { shared } : {}),
        ...(folder !== undefined ? { folder } : {}),
      })
      if (!loaded.ok) {
        return { refused: `${loaded.error}\nNEXT: ${loaded.next}` }
      }

      const SCRATCH_RE = /^contract-interview-[0-9a-f]{16}$/
      let scratchFolder: string | undefined
      if (typeof loaded.extra?.scratchFolder === 'string' && loaded.extra.scratchFolder) {
        scratchFolder = loaded.extra.scratchFolder
      } else if (folder !== undefined && folder.trim()) {
        const resolved = resolve(folder)
        if (SCRATCH_RE.test(basename(resolved))) scratchFolder = resolved
      } else if (sourcePath !== undefined) {
        const parent = dirname(resolve(sourcePath))
        if (SCRATCH_RE.test(basename(parent))) scratchFolder = parent
      }
      const isShared = typeof loaded.extra?.shared === 'boolean' ? loaded.extra.shared : Boolean(shared)

      if (replacePageId) {
        const check = ownSession(args.leadId, replacePageId)
        if ('refused' in check) return check
        const existing = check.session
        const isInBrowser = existing.surface === 'browser' || existing.poppedOut
        noteCard(existing, args.card)
        existing.isSent = false
        if (JSON.stringify(existing.data) !== JSON.stringify(loaded.data) || (pageOf(existing.host) && existing.stateKey !== loaded.stateKey)) {
          forgetSent(existing)
          existing.rev++
        }
        existing.skill = args.skill
        existing.title = loaded.title
        existing.summary = loaded.summary
        existing.data = loaded.data
        existing.extra = loaded.extra
        existing.templateHtml = loaded.templateHtml
        existing.stateKey = loaded.stateKey
        existing.sourcePath = sourcePath
        existing.scratchFolder = scratchFolder
        existing.shared = isShared
        existing.savedState = loadPersistedState(loaded.stateKey)
        existing.stateAt = savedAt(loaded.stateKey)
        existing.builder = builder
        if (isInBrowser) {
          options.skillWeb.updatePage(existing.pageId, { title: existing.title })
          options.skillWeb.sendReload(existing.pageId, {
            title: existing.title,
            kind: existing.skill,
            data: existing.data,
            extra: existing.extra,
            savedState: existing.savedState,
          })
        }
        if (existing.appAttached) {
          enqueueAppCommand(existing, {
            id: `reload-${cmdSeq++}`,
            kind: 'reload',
            rev: existing.rev,
            title: existing.title,
            kindName: existing.skill,
            data: existing.data,
            extra: existing.extra,
            savedState: existing.savedState,
            sentMark: existing.sentMark,
          })
        }
        return {
          ok: true as const,
          reloaded: true,
          pageId: existing.pageId,
          skill: existing.skill,
          title: existing.title,
          summary: existing.summary,
          surface: existing.poppedOut ? ('browser' as const) : existing.surface,
          url: existing.browserUrl,
          isShown: isInBrowser && webOf(existing).isConnected(existing.pageId),
          structuredContent: {
            pageId: existing.pageId,
            skill: existing.skill,
            kind: existing.skill,
            title: existing.title,
            summary: existing.summary,
            poppedOut: existing.poppedOut,
          },
        }
      }

      // A pane runs no script that was not built into it, so there a page of the kind `page` opens popped out.
      const poppedOut = args.skill === 'page' && args.hasPanel
      const isInApp = poppedOut || (args.isClaudeThatDraws ? isSelfCheck || (args.surface !== 'browser' && args.skill !== 'page' && !args.isUndrawn) : args.hasPanel && args.surface !== 'browser')
      const surface: 'browser' | 'mcp-app' = isInApp ? 'mcp-app' : 'browser'
      const pageId = randomUUID()
      const savedState = KEEPS_NOTHING.includes(args.skill) ? null : loadPersistedState(loaded.stateKey)
      const session: SkillPageSession = {
        pageId,
        leadId: args.leadId,
        host: args.host,
        skill: args.skill,
        title: loaded.title,
        summary: loaded.summary,
        data: loaded.data,
        extra: loaded.extra,
        templateHtml: loaded.templateHtml,
        stateKey: loaded.stateKey,
        sourcePath,
        scratchFolder,
        shared: isShared,
        surface,
        poppedOut,
        hasSavedInBrowser: false,
        inBrowser: undefined,
        paneDetached: false,
        appAttached: false,
        closed: false,
        savedState,
        stateAt: savedAt(loaded.stateKey),
        epoch: randomUUID().slice(0, 8),
        version: 1,
        rev: 1,
        builder,
        submissions: [],
        appCommands: [],
        pendingAcks: new Map(),
        waiters: new Set(),
        wakes: new Map(),
        sending: new Map(),
      }
      sessions.set(pageId, session)
      noteCard(session, args.card)
      if (isSelfCheck) selfChecks.start(pageId, args.clientVersion)

      let isShown = false
      if (surface === 'browser' || poppedOut) {
        const { url } = await registerBrowserSurface(session)
        if (args.openBrowser !== false && options.opener) {
          try {
            isShown = (await options.opener(url)) !== false
            session.isShown = isShown
          } catch {
            // A call that asked for the chat gets the page's link instead, as from a computer with no browser.
            if (!args.isUndrawn) return {
              refused: 'Could not open the skill page in a browser.\nNEXT: Open the link manually or try skill_page_open again.',
              url,
              pageId: session.pageId,
            }
          }
        }
      }

      return {
        ok: true as const,
        reloaded: false,
        pageId: session.pageId,
        skill: session.skill,
        title: session.title,
        summary: session.summary,
        surface: session.poppedOut ? ('browser' as const) : session.surface,
        url: session.browserUrl,
        isShown,
        structuredContent: {
          pageId: session.pageId,
          skill: session.skill,
          kind: session.skill,
          title: session.title,
          summary: session.summary,
          poppedOut: session.poppedOut,
        },
      }
    },

    /** A page that has a card is drawn, whichever connection of the chat its calls come over. */
    hasCard: (pageId: string): boolean => sessions.get(pageId)?.view !== undefined,

    /**
     * The app asked for no page, so it draws none (page-link C41). The self-check ends, and any other page moves to the
     * browser and its chat hears of that.
     */
    async leftUndrawn(pageId: string): Promise<void> {
      const session = sessions.get(pageId)
      if (!session) return
      if (session.skill === SELF_CHECK) {
        selfChecks.endUndrawn(pageId)
        for (const wake of [...session.waiters]) wake(null)
        return
      }
      session.surface = 'browser'
      session.moving = startInBrowser(session)
      await session.moving
      session.moving = undefined
      if (session.closed) return
      const page = `The page is ${JSON.stringify(escapeControlSingleLine(session.title))}, pageId=${session.pageId}.`
      options.members.enqueueLeadNotice(session.leadId, {
        firstLine: session.isShown ? UNDRAWN_SAYS.shown : UNDRAWN_SAYS.notShown,
        text: session.isShown ? `${page} What the person sends there comes to this chat.` : `${page} NEXT: Call skill_page_open again with this pageId and the same input, and give the person the link in its answer.`,
      })
    },

    async read(args: { leadId: string; pageId: unknown }) {
      if (typeof args.pageId !== 'string' || !args.pageId) return { refused: SKILL_PAGE_REFUSALS.noPage }
      const check = ownSession(args.leadId, args.pageId)
      if ('refused' in check) return check
      const { session } = check
      const whyNot = whyNotLive(session)
      if (whyNot) return { refused: whyNot }

      const res: AckResult =
        session.surface === 'browser' || session.poppedOut
          ? await webOf(session).requestRead(session.pageId, ackTimeoutMs)
          : await sendAppCommandRpc(session, id => ({ id, kind: 'read' }), session.led ? ledWaitMs : ackTimeoutMs)

      if (!res.ok) return { refused: refusalOf(res.code) }
      return { ok: true as const, envelope: formatReadResult(session, res.result) }
    },

    async act(args: { leadId: string; pageId: unknown; action: unknown }) {
      if (typeof args.pageId !== 'string' || !args.pageId) return { refused: SKILL_PAGE_REFUSALS.noPage }
      const check = ownSession(args.leadId, args.pageId)
      if ('refused' in check) return check
      const { session } = check
      const whyNot = whyNotLive(session)
      if (whyNot) return { refused: whyNot }

      const res: AckResult =
        session.surface === 'browser' || session.poppedOut
          ? await webOf(session).requestAct(session.pageId, args.action, ackTimeoutMs)
          : await sendAppCommandRpc(session, id => ({ id, kind: 'act', action: args.action }), session.led ? ledWaitMs : ackTimeoutMs)

      if (!res.ok) return { refused: refusalOf(res.code) }
      const summary = formatSkillPageData({
        kind: session.skill,
        pageId: session.pageId,
        title: session.title,
        body: JSON.stringify({ ok: true, control: res.control ?? null, state: res.state ?? null }),
      })
      return { ok: true as const, envelope: summary }
    },

    async wait(args: { leadId: string; pageId: unknown; timeoutMs?: number; signal: AbortSignal }) {
      if (typeof args.pageId !== 'string' || !args.pageId) return { refused: SKILL_PAGE_REFUSALS.noPage }
      const check = ownSession(args.leadId, args.pageId)
      if ('refused' in check) return check
      const { session } = check

      /** What the self-check says by now: whole once it ended, or when the wait is over. */
      const checked = (): { ok: true; status: 'checked'; result: SelfCheckResult } | undefined => {
        const result = session.skill === SELF_CHECK ? selfChecks.resultOf(session.pageId) : undefined
        return result && { ok: true, status: 'checked', result }
      }
      const already = checked()
      if (already?.result.isEnded) return already

      const pending = session.submissions.find(s => {
        if (s.consumed) return false
        s.consumed = true
        // One that went to the chat from the inbox is not given again.
        return s.notice === undefined || s.notice.takeBack()
      })
      if (pending) {
        return { ok: true as const, status: 'submitted' as const, submission: pending }
      }
      if (args.signal.aborted) {
        return { ok: true as const, status: 'timeout' as const }
      }

      const limit = typeof args.timeoutMs === 'number' && args.timeoutMs > 0 ? Math.min(args.timeoutMs, waitTimeoutMs) : waitTimeoutMs
      const sub = await new Promise<SkillPageSubmission | null>(resolve => {
        let done = false
        const finish = (value: SkillPageSubmission | null) => {
          if (done) return
          done = true
          clearTimeout(timer)
          args.signal.removeEventListener('abort', onAbort)
          session.waiters.delete(finish)
          resolve(value)
        }
        const onAbort = () => finish(null)
        const timer = setTimeout(() => finish(null), limit)
        timer.unref?.()
        args.signal.addEventListener('abort', onAbort, { once: true })
        session.waiters.add(finish)
      })

      if (sub) return { ok: true as const, status: 'submitted' as const, submission: sub }
      if (session.closed) return { ok: true as const, status: 'closed' as const }
      return checked() ?? { ok: true as const, status: 'timeout' as const }
    },

    async closePage(args: { leadId: string; pageId: unknown }) {
      if (typeof args.pageId !== 'string' || !args.pageId) return { refused: SKILL_PAGE_REFUSALS.noPage }
      const check = ownSession(args.leadId, args.pageId)
      if ('refused' in check) return check
      const { session } = check

      session.closed = true
      clearTimeout(session.quietTimer)
      for (const [, ack] of session.pendingAcks) {
        clearTimeout(ack.timer)
        ack.resolve({ ok: false, code: 'closed', error: SKILL_PAGE_REFUSALS.closed, next: SKILL_PAGE_REFUSAL_NEXTS.closed })
      }
      session.pendingAcks.clear()
      for (const wake of [...session.waiters]) wake(null)
      session.waiters.clear()
      if (session.appAttached) {
        enqueueAppCommand(session, { id: `close-${cmdSeq++}`, kind: 'close' })
      }
      wakePolls(session.pageId)
      await webOf(session).closePage(session.pageId)
      sessions.delete(session.pageId)
      selfChecks.forget(session.pageId)
      return { ok: true as const, pageId: session.pageId }
    },

    async syncApp(args: {
      leadId: string
      op: unknown
      pageId: unknown
      card?: unknown
      take?: unknown
      view?: unknown
      mark?: unknown
      submission?: unknown
      epoch?: unknown
      version?: unknown
      requestId?: unknown
      ok?: unknown
      result?: unknown
      control?: unknown
      state?: unknown
      reset?: unknown
      error?: unknown
      code?: unknown
      next?: unknown
      text?: unknown
      payload?: unknown
      /** The page holds its own draft and polls nothing. */
      quiet?: unknown
      /** From a page that holds a draft: which data it shows, the draft's key, and when the person last changed it. */
      rev?: unknown
      key?: unknown
      at?: unknown
      /** From a page that the lead fills in: this answer to a command is held as a poll is, and nobody has used the page for a while. */
      hold?: unknown
      isLast?: unknown
      signal: AbortSignal
    }) {
      const op = args.op
      const card = op === 'init' && typeof args.card === 'string' && args.card ? args.card : undefined
      const pageId = (card !== undefined ? cards.get(card) : undefined) ?? args.pageId
      // The opening result may still bring the page's id to a card that Brigade does not know.
      if (card !== undefined && !pageId) return { unknown: true }
      if (typeof pageId !== 'string' || !pageId) return { refused: SKILL_PAGE_REFUSALS.noPage }
      const session = sessions.get(pageId)
      if (session && session.leadId !== args.leadId) return { refused: SKILL_PAGE_REFUSALS.notForLead }
      // By this computer's clock: the page takes it from the answer to its `init`.
      const pressedAt = typeof args.at === 'number' ? args.at : undefined
      // It clears what was sent from a card with older data too, and from one whose page is gone.
      if (op === 'state' && args.reset === true && args.key !== undefined) return { ok: clearDrafts(pageId, args.key, pressedAt) }
      if (!session) {
        if (args.key === undefined || (op !== 'submit' && op !== 'init')) return { refused: SKILL_PAGE_REFUSALS.noPage }
        return { closed: true, ...keepDraftOf(pageId, args.key, args.state, pressedAt ?? (op === 'init' ? 0 : undefined)) }
      }

      if (op === 'init') {
        // The card says whether a browser shows the page, which is known once one was started.
        if (session.moving) await session.moving
        if (session.closed) return { closed: true, pageId: session.pageId }
        // Its copy in the browser stays the live one, and the card says where the page is. The other apps' card relays what is sent there.
        if (session.surface === 'browser' && !pageOf(session.host)) return { ok: true, pageId: session.pageId, inBrowser: true, isShown: session.isShown || webOf(session).isConnected(session.pageId) }
        // An older card that loads again, as it does when the person scrolls back to it, does not take the page.
        // Each card of a quiet page works with a draft of its own, so none has to wait for another.
        const quiet = !pageOf(session.host) && session.skill !== SELF_CHECK && args.quiet === true
        const takes = quiet || args.take === true || session.newestCard === undefined || card === session.newestCard
        if (takes) {
          // The self-check asks for no commands, so nothing waits for it.
          session.appAttached = session.skill !== SELF_CHECK && !quiet
          if (session.paneDetached) setPane(session, session.appAttached)
          expectCall(session)
        }
        const view = takes ? giveView(session) : undefined
        // An older card leaves the held call with the newest one.
        const isLed = quiet && session.skill === LED && !session.poppedOut && !session.isSent && (card === undefined || card === session.newestCard)
        if (isLed) session.led = { view: view!, isPaused: false }
        return {
          ok: true,
          pageId: session.pageId,
          skill: session.skill,
          kind: session.skill,
          title: session.title,
          summary: session.summary,
          data: session.data,
          extra: session.skill === SELF_CHECK ? selfChecks.opened(session.pageId, card !== undefined && cards.get(card) === session.pageId) : session.extra,
          savedState: KEEPS_NOTHING.includes(session.skill) ? null : session.savedState,
          poppedOut: session.poppedOut,
          epoch: session.epoch,
          version: session.version,
          sentMark: session.sentMark,
          // Whether what is sent from the browser copy goes into the chat through this card.
          relays: viewOf(session.host)?.delivers === true,
          ...(takes ? { view } : { elsewhere: true }),
          rev: session.rev,
          ...(quiet ? { quiet: true, key: sanitizeStateKey(session.stateKey), clearedAt: clearedAt(session), now: now() } : {}),
          ...(isLed ? { isLed, holdMs: ledHoldMs } : {}),
        }
      }

      // The app may take a send after the page has moved to another card, which then hears of it.
      if (op === 'sent') {
        const mark = session.submissions.find(one => one.seq === args.submission)?.mark
        if (mark) {
          session.sentMark = mark
          if (args.view !== session.view) enqueueAppCommand(session, { id: `cmd-${cmdSeq++}`, kind: 'sent', sentMark: mark })
        }
        return { ok: true, sentMark: session.sentMark }
      }

      // The copy in the browser is the live one, so its card can only open it: what the card holds is older. Such a card has no
      // `view` when the app held its first call.
      const isInBrowser = session.surface === 'browser' && !pageOf(session.host)
      if (isInBrowser && op !== 'popout') return { elsewhere: true }
      if (session.moving) await session.moving

      // The person changed an answer and the page moved before the save came here. The card that has the page now hears of it.
      const isLateSave = op === 'state' && args.view !== undefined && args.view === session.formerView && session.formerKey === session.stateKey && !session.hasSaved && !session.poppedOut
      const isDraft = args.rev !== undefined && isQuiet(session)
      if (isDraft ? args.rev !== session.rev : args.view !== session.view && !isLateSave) return { elsewhere: true, ...(op === 'state' && session.poppedOut ? { poppedOut: true } : {}) }

      // Whatever the pane asks, it is there.
      if (!isDraft && op !== 'detach' && !isLateSave && pageOf(session.host)) {
        if (session.paneDetached) setPane(session, true)
        expectCall(session)
      }

      if (op === 'claim') {
        const wake = typeof args.requestId === 'string' ? session.wakes.get(args.requestId) : undefined
        if (!wake || wake.claimedBy !== undefined || wake.sub.consumed) return { ok: true, isOver: true }
        wake.claimedBy = session.view
        // `skill_page_wait` does not give it as well, unless the app refuses it.
        wake.sub.consumed = true
        wake.hasLeftInbox = replaceWaiting(session, wake.sub)
        return { ok: true, wakeText: wake.wakeText }
      }

      if (session.skill === SELF_CHECK) {
        if (op !== 'check') return { refused: SKILL_PAGE_REFUSALS.surfaceForbidden }
        const answer = await selfChecks.take(session.pageId, args.payload, args.signal)
        if (selfChecks.resultOf(session.pageId)?.isEnded) for (const wake of [...session.waiters]) wake(null)
        return answer
      }

      if (op === 'ack') {
        const reqId = typeof args.requestId === 'string' ? args.requestId : ''
        if (reqId.startsWith('reload-')) session.viewKey = session.stateKey
        const pending = session.pendingAcks.get(reqId)
        const late = pending ? undefined : session.wakes.get(reqId)
        if (late) {
          session.wakes.delete(reqId)
          if (args.ok !== false) {
            late.sub.consumed = true
            replaceWaiting(session, late.sub)
          } else if (!late.sub.consumed) keepRefused(session, late)
        }
        if (pending) {
          clearTimeout(pending.timer)
          session.pendingAcks.delete(reqId)
          pending.resolve({
            ok: args.ok !== false,
            ...(args.result !== undefined ? { result: args.result } : {}),
            ...(args.control !== undefined ? { control: args.control } : {}),
            ...(args.state !== undefined ? { state: args.state } : {}),
            ...(typeof args.error === 'string' ? { error: args.error } : {}),
            ...(typeof args.code === 'string' ? { code: args.code } : {}),
            ...(typeof args.next === 'string' ? { next: args.next } : {}),
          })
        }
        if (args.hold !== true) return { ok: true }
      }

      if (op === 'poll' || op === 'ack') {
        /** Another card has the page, it was sent, or the service restarts: this one goes on without a held call. */
        const isOver = () => isDraft && (session.led?.view !== args.view || options.isRestarting?.() === true)
        if (isOver()) return { ok: true, isOver: true }
        if (session.led) session.led.isPaused = false
        else session.appAttached = true
        const began = now()
        if (!session.closed && !options.isRestarting?.() && session.appCommands.length === 0 && !args.signal.aborted) {
          await new Promise<void>(resolve => {
            let set = heldPolls.get(session.pageId)
            if (!set) {
              set = new Set()
              heldPolls.set(session.pageId, set)
            }
            let done = false
            const wake = () => {
              if (done) return
              done = true
              clearTimeout(timer)
              args.signal.removeEventListener('abort', onAbort)
              set?.delete(wake)
              if (set?.size === 0) heldPolls.delete(session.pageId)
              resolve()
            }
            const onAbort = () => {
              if (!closedAll && session.poppedOut && !session.closed && args.view === session.view) {
                setPane(session, false)
              }
              wake()
            }
            const timer = setTimeout(wake, isDraft ? ledHoldMs : holdMs)
            timer.unref?.()
            args.signal.addEventListener('abort', onAbort, { once: true })
            set.add(wake)
          })
        }
        if (isOver()) return { ok: true, isOver: true }
        if (!isDraft && args.view !== session.view) return { elsewhere: true }
        if (isDraft && args.signal.aborted) endLed(session)
        if (!isDraft && !args.signal.aborted) expectCall(session)
        if (session.led) session.led.isPaused = args.isLast === true && session.appCommands.length === 0
        const commands = session.appCommands.splice(0)
        return {
          ok: true,
          epoch: session.epoch,
          version: session.version,
          closed: session.closed,
          poppedOut: session.poppedOut,
          commands,
          ...(isDraft ? { heldMs: now() - began } : {}),
        }
      }

      // The view survives a reload. The save and the press can both arrive after the pane acknowledged new data.
      const stale = pageOf(session.host) && (args.rev === undefined ? session.viewKey !== session.stateKey : args.rev !== session.rev)
      if (op === 'state') {
        const reset = args.reset === true
        if (isTooLarge(args.state)) {
          return {
            ok: false,
            error: SKILL_PAGE_REFUSALS.submissionTooLarge,
            next: SKILL_PAGE_REFUSAL_NEXTS.submissionTooLarge,
          }
        }
        if (stale) return { ok: false }
        if (isLateSave) {
          // It is kept only once the live card shows it. That card may have a change of its own on its way, lose the page, or not answer.
          let sent = ''
          const told = await sendAppCommandRpc(session, id => ({ id: (sent = id), kind: 'state', savedState: args.state ?? null, sentMark: reset ? undefined : session.sentMark }))
          session.appCommands = session.appCommands.filter(one => one.id !== sent)
          if (!told.ok || (session.poppedOut && !session.hasSaved)) return { elsewhere: true, isKept: false, ...(session.poppedOut ? { poppedOut: true } : {}) }
          // What that card saved since, or took along to the browser, has this change in it.
          if (!session.hasSaved) {
            if (reset) forgetSent(session)
            keepState(session, args.state, reset)
          }
          return { elsewhere: true, isKept: true }
        }
        // It was on its way when the page went to the browser, where the person has changed something since.
        if (session.hasSavedInBrowser) return { ok: false, poppedOut: true }
        if (reset) forgetSent(session)
        keepState(session, args.state, reset)
        session.hasSaved = true
        return { ok: true }
      }

      if (op === 'submit') {
        const submitText = typeof args.text === 'string' ? args.text : ''
        const mark = markOf(args.mark)
        const answer = await handleSubmission(session, submitText, args.payload, mark)
        // The page saves nothing before its send. The browser's copy, where there is one, holds the newer answers.
        if (isDraft && answer.ok) {
          session.isSent = true
          endLed(session)
        }
        // It is in the chat, but a Reset or a send that the person pressed later came before it, and counts.
        if (isDraft && pressedAt !== undefined && past(session.stateAt) >= pressedAt) return answer
        if (isDraft && answer.ok && args.state !== undefined && !session.poppedOut && !isTooLarge(args.state)) keepState(session, args.state, false, pressedAt)
        // With a `wakeText` the app may still refuse the send: the page says `sent` once it took it.
        if (answer.ok && answer.wakeText === undefined) session.sentMark = mark
        return answer
      }

      if (op === 'popout') {
        if (stale && !session.poppedOut && session.savedState == null && args.rev !== undefined) return { retryAfterReload: session.rev }
        // The pane shows only a card for a page of the kind `page`, so the state it names is none of the page's.
        // The card may not know that the page is in the browser already, so what it holds can be older than what was done there.
        const isNewest = pressedAt === undefined ? !session.hasSavedInBrowser : pressedAt > past(session.stateAt) && (args.key === undefined || args.key === sanitizeStateKey(session.stateKey))
        if (args.state !== undefined && session.skill !== 'page' && !isInBrowser && !stale && isNewest) {
          session.hasSaved = true
          keepState(session, args.state, false, pressedAt)
        }
        if (!isInBrowser) session.inBrowser = session.savedState
        session.poppedOut = true
        endLed(session)
        const opened = session.browserUrl ? { url: session.browserUrl, port: webOf(session).port() ?? 0 } : await registerBrowserSurface(session)
        const { url } = opened
        let openedByHost = isInBrowser && webOf(session).isConnected(session.pageId)
        if (options.opener && !openedByHost) {
          try {
            openedByHost = (await options.opener(url)) !== false
          } catch {
            return {
              ok: false,
              poppedOut: true,
              url,
              openedByHost: false,
              error: 'Could not open the skill page in a browser.',
              next: 'Open the link manually or try Open in browser again.',
            }
          }
        }
        return { ok: true, poppedOut: true, openedByHost, ...(openedByHost ? {} : { url }) }
      }

      if (op === 'detach') {
        clearTimeout(session.quietTimer)
        if (session.poppedOut && !session.closed) setPane(session, false)
        else session.appAttached = false
        wakePolls(session.pageId)
        return { ok: true }
      }

      return { refused: SKILL_PAGE_REFUSALS.invalidOp }
    },

    /** Exposes held app-poll count for `service.ts` `waiting()` (so held polls never block restart). */
    held(kind: 'app' | 'all' = 'all'): number {
      let total = 0
      for (const set of heldPolls.values()) total += set.size
      if (kind === 'app') return total
      return total
    },

    letGo(): void {
      selfChecks.letGo()
      for (const set of heldPolls.values()) {
        for (const wake of [...set]) wake()
      }
      heldPolls.clear()
    },

    getSession(pageId: string): SkillPageSession | undefined {
      return sessions.get(pageId)
    },

    async close(): Promise<void> {
      closedAll = true
      this.letGo()
      for (const session of [...sessions.values()]) {
        session.closed = true
        clearTimeout(session.quietTimer)
        for (const [, ack] of session.pendingAcks) {
          clearTimeout(ack.timer)
          ack.resolve({ ok: false, code: 'closed', error: SKILL_PAGE_REFUSALS.closed, next: SKILL_PAGE_REFUSAL_NEXTS.closed })
        }
        session.pendingAcks.clear()
        for (const wake of [...session.waiters]) wake(null)
        session.waiters.clear()
      }
      sessions.clear()
      await options.skillWeb.close()
      await options.outsideWeb.close()
    },
  }
}
