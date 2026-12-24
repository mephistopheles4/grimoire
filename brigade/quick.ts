// A card's quick action (issue 223): which button a card shows, the one line it
// puts in the lead's prompt box, and the check a press makes again. Plain
// TypeScript with no engine import, so tests/brigade-quick.test.mts imports it
// as it is; keep it to erasable syntax. register.tsx draws the button, and only
// on Desktop. Ask lead sends its line at once, as it only asks. Merge and Clean up
// fill the box: the owner reads the line and presses Enter.

import {
  sha256Hex,
// @ts-ignore TS5097: Node needs the extension.
} from './decisions.ts'
import {
  REPO, type GhPr,
// @ts-ignore TS5097: Node needs the extension.
} from './roster.ts'
import {
  cardPrs, isIdle, prAnswer, slug, type CardPr, type Moves,
// @ts-ignore TS5097: Node needs the extension.
} from './view.ts'

/** A title that may be built into a line: whole-string, no space. The pull request and quiet notes still use it. */
export const TITLE = /^(?!.*\p{Default_Ignorable_Code_Point})[\p{L}\p{M}\p{N}._-]{1,80}$/u

/** A title a quick action quotes in its line: 1 to 80 characters, not all white space, with no control,
 *  format, line or paragraph separator or other hidden character, so what the owner reads before Enter is all there is. */
export const QUICK_TITLE = /^(?=.*\S)[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]{1,80}$/u

/** The title as the line shows it: in double quotes, any quote mark or backslash in it escaped, so where it ends is plain. */
const quoted = (title: string) => JSON.stringify(title)

export type QuickAction = { action: 'ask' | 'merge' | 'cleanup'; label: string; line: string }

/** What `gh` answered, and the repository its base run first answered for. */
export type QuickAnswers = {
  base: ReadonlyMap<number, GhPr>
  named?: ReadonlyMap<string, ReadonlyMap<number, GhPr>>
  pinned?: string
}

export const CHANGED = 'The card changed. Nothing was put in the prompt box.'
export const CHANGED_UNSENT = 'The card changed. Nothing was sent.'
export const DRAFT = 'The prompt box holds a draft. Send or clear it, then press again.'
export const SENT = 'Sent to the lead.'
export const SEND_FAILED = (line: string) => `Brigade could not send this to the lead. Type it instead: ${line}`
export const SEND_WAITS = 'The lead is in the middle of a step. This goes into the chat when the step ends, so do not send it again.'
export const FILL_FAILED = (line: string) => `Brigade could not fill the prompt box. Type this instead: ${line}`

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Where a quick action draws and fills: Desktop alone. The draw and the press
 *  both ask. The engine only presses a button its surface drew; the press asks
 *  again anyway, to keep the Desktop-only rule for any press that reports another surface.
 *  It is not a control against another plugin, which picks the surface it reports
 *  (note O1). */
export const quickSurface = (surface: unknown): boolean => surface === 'desktop'

/** The repository as `gh` spelled it, kept only if it is whole, passes `REPO`
 *  and has no `.` or `..` part. */
const safeRepo = (repo: unknown): repo is string =>
  typeof repo === 'string' && REPO.test(repo) && !['.', '..'].includes(repo.split('/')[1] ?? '')

/** The action a card shows, or undefined: the first rule that matches wins: Ask, then Merge, then Clean up.
 *  The draw and the press both call this one function. */
export function quickAction(c: unknown, answers: QuickAnswers, moves?: Moves): QuickAction | undefined {
  return quickActionOf(c, p => prAnswer(p, answers.base, answers.named), answers.pinned, moves)
}

/** The same, from what is known of each of the card's pull requests: only one that `gh` answered for has a state. */
export function quickActionOf(c: unknown, answerOf: (p: CardPr, k: number) => { number: number; state?: string; repo?: string } | undefined, pinned: string | undefined, moves?: Moves): QuickAction | undefined {
  if (!isRecord(c) || typeof c.title !== 'string' || !QUICK_TITLE.test(c.title)) return undefined
  const title = quoted(c.title)
  if (isIdle(c, moves)) {
    return { action: 'ask', label: 'Ask lead', line: `What does ${title} need from me?` }
  }
  // GRIM-415: each of the card's pull requests with gh's answer; one gh has not answered may be open.
  const prs = cardPrs(c).map((p, k) => ({ p, answer: answerOf(p, k) }))
  const isEnded = ({ answer }: { answer?: { state?: string } }) => answer?.state === 'merged' || answer?.state === 'closed'
  const live = prs.filter(one => !isEnded(one))
  // A card that names a pull request the check refused is not known to be finished.
  const named = Array.isArray(c.prs) ? c.prs.length : c.pr === undefined ? 0 : 1
  const isWhole = named === prs.length
  // Merge: exactly one not ended, in the base repository, and every other known ended.
  if (c.status === 'done' && isWhole && live.length === 1 && live[0]?.p.repo === undefined) {
    const answer = live[0]?.answer
    if (answer?.state === 'open' && pinned !== undefined && answer.repo === pinned && safeRepo(answer.repo) && Number.isInteger(answer.number) && answer.number > 0) {
      return { action: 'merge', label: 'Merge', line: `Merge PR #${answer.number} in ${answer.repo}.` }
    }
  }
  if ((c.status === 'done' || c.status === 'stopped') && live.length === 0 && isWhole) {
    return { action: 'cleanup', label: 'Clean up', line: `Show me what cleaning up ${title} would remove.` }
  }
  return undefined
}

/** The key's last part: 16 hex digits over the action, the whole title and the
 *  line. It has no hyphen, so it survives the key's split. It is a staleness
 *  check, not authentication. */
export const quickDigest = (action: string, title: string, line: string): string => sha256Hex([action, title, line].join('\n')).slice(0, 16)

/** A press: the card found again by place and slug, its action and line worked
 *  out again by `actionOf` from the state as it is now, and kept only if they match the key.
 *  Any difference gives undefined. */
export function quickPress(cards: readonly unknown[], place: number, slugged: string, action: string, digest: unknown, actionOf: (c: unknown) => QuickAction | undefined): string | undefined {
  const c = cards[place]
  if (!isRecord(c) || typeof c.title !== 'string' || slug(c.title) !== slugged) return undefined
  const q = actionOf(c)
  return q !== undefined && q.action === action && digest === quickDigest(q.action, c.title, q.line) ? q.line : undefined
}

/** Whether a `prompt.read` answer is a blank box. The answer is a string or a
 *  record with a `text` string; any other shape counts as a draft, so the press
 *  fails closed. The draft is tested and dropped, never kept. */
export function boxIsBlank(read: unknown): boolean {
  const text = typeof read === 'string' ? read : isRecord(read) && typeof read.text === 'string' ? read.text : undefined
  return text !== undefined && /^\s*$/.test(text)
}

/** What a press is given: the surface its event reports, the card's line worked out again, and the engine's calls,
 *  each made by register.tsx, since the engine follows `$` into no function of another file. */
export type QuickPress = {
  surface: unknown
  line: () => Promise<string | undefined>
  /** Puts the line in the chat as the owner's words, for an action that one press sends. Answers whether it went in, and `waiting` while a step that runs holds it. */
  send?: (line: string) => Promise<boolean | 'waiting'>
  read: () => Promise<unknown>
  fill: (given: { text: string; mode: 'append' }) => Promise<{ isFilled?: unknown } | undefined>
  toast: (text: string) => void
}

/** A press of a quick action: with a `send` it sends the card's line, and leaves the prompt box alone. Without one it
 *  fills a blank prompt box with the line, and sends nothing. The fill's answer
 *  also holds the box's text, which is the owner's: only `isFilled` is read off it. */
export async function pressInto({ surface, line: lineNow, send, read, fill, toast }: QuickPress): Promise<void> {
  if (!quickSurface(surface)) return
  const line = await lineNow()
  if (line === undefined) return toast(send ? CHANGED_UNSENT : CHANGED)
  if (send) {
    const isIn = await send(line).catch(() => false)
    return toast(isIn === 'waiting' ? SEND_WAITS : isIn ? SENT : SEND_FAILED(line))
  }
  const isBlank = await read().then(boxIsBlank).catch(() => false)
  if (!isBlank) return toast(DRAFT)
  const isFilled = await fill({ text: ' ' + line, mode: 'append' }).then(answer => answer?.isFilled === true).catch(() => false)
  if (!isFilled) toast(FILL_FAILED(line))
}
