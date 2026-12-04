import {
  oneLine, sepOf,
// @ts-expect-error TS5097: Node needs the extension.
} from './roster.ts'

// What a member of the Brigade service wrote, kept so that the owner can read it
// (docs/spec/0026-brigade-member-messages.md): the service writes one file a member,
// and the pane reads it. No engine or Node import.
//
// The text is the member's own. A stranger can have shaped it, so it is only ever
// drawn as text.

/** One message. It may still grow. `n` counts up from 1, and `at` is the time of its first piece in milliseconds. */
export type Message = { n: number; at: number; text: string }

/** The last messages of one member, the oldest first. With `isCut` there were older ones, or more of the first. */
export type Kept = { messages: Message[]; isCut: boolean }

const MAX_KEPT = 100000

/** Adds a piece of text to the last message, or begins one with it. */
export function keepPiece(kept: Kept, text: string, isNew: boolean, at: number): void {
  const { messages } = kept
  const last = messages.at(-1)
  if (last && !isNew) last.text += text
  else messages.push({ n: (last?.n ?? 0) + 1, at, text })
  let over = messages.reduce((sum, message) => sum + message.text.length, 0) - MAX_KEPT
  if (over <= 0) return
  kept.isCut = true
  let first = messages[0]
  while (first && first.text.length <= over) {
    over -= first.text.length
    messages.shift()
    first = messages[0]
  }
  if (first) first.text = first.text.slice(over)
}

const MAX_SHOWN = 5
const MAX_SHOWN_TEXT = 6000
const MAX_SHOWN_LINES = 100

type Row = { n: number; at: number; lines: string[] }

/** What the pane shows: the newest messages, the newest first, as lines that are safe to draw. A long one shows its end. */
export function newest({ messages, isCut }: Kept): { rows: Row[]; hasMore: boolean } {
  const rows: Row[] = []
  let left = MAX_SHOWN_TEXT
  let hasMore = isCut || messages.length > MAX_SHOWN
  for (const { n, at, text } of messages.slice(-MAX_SHOWN).reverse()) {
    if (left === 0) return { rows, hasMore: true }
    const end = text.slice(-left)
    left -= end.length
    const all = end.trim().split('\n').map(line => oneLine(line, MAX_SHOWN_TEXT))
    const lines = all.filter((line, i) => line !== '' || all[i - 1] !== '')
    const isPart = end.length < text.length || lines.length > MAX_SHOWN_LINES
    rows.push({ n, at, lines: isPart ? ['…', ...lines.slice(-MAX_SHOWN_LINES)] : lines })
    hasMore ||= isPart
  }
  return { rows, hasMore }
}

const isCount = (v: unknown) => Number.isSafeInteger(v) && (v as number) >= 0

/** The messages in the text of a file, or undefined when it is none of the service's. */
export function keptIn(file: string): Kept | undefined {
  try {
    const { messages, isCut } = JSON.parse(file)
    const isMessage = (m: Message | null) => isCount(m?.n) && isCount(m?.at) && typeof m?.text === 'string'
    return Array.isArray(messages) && messages.every(isMessage) && typeof isCut === 'boolean' ? { messages, isCut } : undefined
  } catch {
    return undefined
  }
}

/** The file of one member, beside the folder of the dispatch records. */
export const messagesFile = (records: string, id: string): string => `${records.replace(/records$/, 'messages')}${sepOf(records)}${id}.json`

/** What a member wrote, for the pane. No file is no message, and undefined is a file that can't be read now. Never rejects. */
export async function readKept(file: string, read: (path: string) => Promise<string>): Promise<Kept | undefined> {
  try {
    return keptIn(await read(file))
  } catch (problem) {
    return /\bENOENT\b/.test(String(problem)) ? { messages: [], isCut: false } : undefined
  }
}
