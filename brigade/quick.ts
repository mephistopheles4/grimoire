// A card's quick action (issue 223): which button a card shows, the one line it
// puts in the lead's chat, and the check a press makes again. Plain
// TypeScript with no engine import, so tests/brigade-quick.test.mts imports it
// as it is; keep it to erasable syntax. The page draws the button. Ask lead sends its line
// at once, as it only asks. Merge and Clean up show it first, and a second press sends it.

import {
  sha256Hex,
// @ts-ignore TS5097: Node needs the extension.
} from './decisions.ts'
import {
  REPO, type GhPr,
// @ts-ignore TS5097: Node needs the extension.
} from './roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import { cardPrs, isIdle, prAnswer, type CardPr, type Moves } from './view.ts'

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

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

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
