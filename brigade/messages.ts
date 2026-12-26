// @ts-ignore TS5097: Node needs the extension.
import { oneLine } from './roster.ts'

// What a member of the Brigade service wrote, kept so that the owner can read it
// (brigade-service C36): the service writes one file a member,
// and the mod reads it. No engine or Node import.
//
// The text is the member's own. A stranger can have shaped it, so it is only ever
// drawn as text.

/**
 * What became of a message the owner wrote: `delivered`, the member has it; `mid-work`, it took it inside its turn;
 * `held`, it gets it when its turn ends; `paused`, it waits while the member is paused; `lost`, the member ended before it
 * took it, or an earlier run of the service held it when that run stopped. `unsure` beside it: the turn that began with it
 * broke off with an error, so it may not have arrived (GRIM-774).
 */
export type Delivery = 'delivered' | 'mid-work' | 'held' | 'paused' | 'lost'

/** Where the owner wrote it: an app's panel, the browser page or the Claude Code pane. */
export type Surface = 'app' | 'browser' | 'pane'

/**
 * One message. It may still grow. `n` counts up from 1, and `at` is the time of its first piece in milliseconds.
 * With `from`, it was written to the member on the Brigade page (GRIM-538), by the owner, or by the guest that `guest` names: `run` names the service's run that took it,
 * `leadSaw` says the lead took its copy, and `noLead` that the member had no lead to copy it to.
 */
export type Message = {
  n: number; at: number; text: string
  from?: 'owner'; delivery?: Delivery; surface?: Surface; leadSaw?: true; noLead?: true; unsure?: true; run?: string; guest?: string
}

/** The last messages of one member, the oldest first. With `isCut` there were older ones, or more of the first. */
export type Kept = { messages: Message[]; isCut: boolean }

const MAX_KEPT = 100000

/** Adds a piece of text to the last message, or begins one with it. */
export function keepPiece(kept: Kept, text: string, isNew: boolean, at: number): void {
  const { messages } = kept
  const last = messages.at(-1)
  if (last && !isNew && !last.from) last.text += text
  else messages.push({ n: (last?.n ?? 0) + 1, at, text })
  cut(kept)
}

/** Keeps what the owner, or the guest named, wrote to the member as its own message, and hands it back for its delivery to be set. */
export function keepOwner(kept: Kept, text: string, at: number, run: string, surface: Surface, guest?: string): Message {
  const message: Message = { n: (kept.messages.at(-1)?.n ?? 0) + 1, at, text, from: 'owner', surface, run, ...(guest === undefined ? {} : { guest }) }
  kept.messages.push(message)
  cut(kept)
  return message
}

/** A message the owner wrote that an earlier run of the service still held reads as lost: that run's inbox went with it. */
export function asOfRun(kept: Kept, run: string): Kept {
  const isLost = (m: Message) => m.from === 'owner' && m.run !== run && (m.delivery === 'held' || m.delivery === 'paused')
  return { ...kept, messages: kept.messages.map(m => isLost(m) ? { ...m, delivery: 'lost' } : m) }
}

function cut(kept: Kept): void {
  const { messages } = kept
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


const isCount = (v: unknown) => Number.isSafeInteger(v) && (v as number) >= 0
const DELIVERIES: readonly unknown[] = ['delivered', 'mid-work', 'held', 'paused', 'lost']
const SURFACES: readonly unknown[] = ['app', 'browser', 'pane']
const isRun = (v: unknown) => typeof v === 'string' && /^[0-9a-f]{16}$/.test(v)

/** Someone who joined the phone room as the service names one: the name they gave and their phone's, with that phone's mark (./service/phone-store.ts). */
const GUEST = /^"[\p{L}\p{N} -]{1,32}" on "[\p{L}\p{N} -]{1,32}"(?: \(phone [0-9a-f]{4}\))?$/u
export const isGuestName = (v: unknown): v is string => typeof v === 'string' && GUEST.test(v)

/** One message rebuilt from the keys the service writes, each in its one shape, or undefined. Other keys are left out. */
function messageIn(m: Record<string, unknown> | null): Message | undefined {
  if (!isCount(m?.n) || !isCount(m?.at) || typeof m?.text !== 'string') return undefined
  const message: Message = { n: m.n as number, at: m.at as number, text: m.text }
  const fields: [keyof Message, (v: unknown) => boolean][] = [
    ['from', v => v === 'owner'], ['delivery', v => DELIVERIES.includes(v)], ['surface', v => SURFACES.includes(v)],
    ['leadSaw', v => v === true], ['noLead', v => v === true], ['unsure', v => v === true], ['run', isRun],
    ['guest', isGuestName],
  ]
  for (const [key, isShape] of fields) {
    if (!(key in m)) continue
    if (!isShape(m[key])) return undefined
    Object.assign(message, { [key]: m[key] })
  }
  return message
}

/** The messages in the text of a file, or undefined when it is none of the service's. */
export function keptIn(file: string): Kept | undefined {
  try {
    const { messages, isCut } = JSON.parse(file)
    if (!Array.isArray(messages) || typeof isCut !== 'boolean') return undefined
    const read = messages.map(messageIn)
    return read.every(Boolean) ? { messages: read as Message[], isCut } : undefined
  } catch {
    return undefined
  }
}
