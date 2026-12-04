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
  while (messages[0].text.length <= over) over -= (messages.shift() as Message).text.length
  messages[0].text = messages[0].text.slice(over)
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
