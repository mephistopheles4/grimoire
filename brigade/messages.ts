import {
  oneLine, sepOf,
// @ts-ignore TS5097: Node needs the extension.
} from './roster.ts'

// What a member of the Brigade service wrote, kept so that the owner can read it
// (brigade-service C36): the service writes one file a member,
// and the pane reads it. No engine or Node import.
//
// The text is the member's own. A stranger can have shaped it, so it is only ever
// drawn as text.

/**
 * What became of a message the owner wrote: `delivered`, the member has it; `mid-work`, it took it inside its turn;
 * `held`, it gets it when its turn ends; `paused`, it waits while the member is paused; `lost`, an earlier run of the
 * service held it when that run stopped.
 */
export type Delivery = 'delivered' | 'mid-work' | 'held' | 'paused' | 'lost'

/** Where the owner wrote it: an app's panel, the browser page or the Claude Code pane. */
export type Surface = 'app' | 'browser' | 'pane'

/**
 * One message. It may still grow. `n` counts up from 1, and `at` is the time of its first piece in milliseconds.
 * With `from`, the owner wrote it to the member (GRIM-538): `run` names the service's run that took it,
 * `leadSaw` says the lead took its copy, and `noLead` that the member had no lead to copy it to.
 */
export type Message = {
  n: number; at: number; text: string
  from?: 'owner'; delivery?: Delivery; surface?: Surface; leadSaw?: true; noLead?: true; run?: string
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

/** Keeps what the owner wrote to the member as its own message, and hands it back for its delivery to be set. */
export function keepOwner(kept: Kept, text: string, at: number, run: string, surface: Surface): Message {
  const message: Message = { n: (kept.messages.at(-1)?.n ?? 0) + 1, at, text, from: 'owner', surface, run }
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
const DELIVERIES: readonly unknown[] = ['delivered', 'mid-work', 'held', 'paused', 'lost']
const SURFACES: readonly unknown[] = ['app', 'browser', 'pane']
const isRun = (v: unknown) => typeof v === 'string' && /^[0-9a-f]{16}$/.test(v)

/** One message rebuilt from the keys the service writes, each in its one shape, or undefined. Other keys are left out. */
function messageIn(m: Record<string, unknown> | null): Message | undefined {
  if (!isCount(m?.n) || !isCount(m?.at) || typeof m?.text !== 'string') return undefined
  const message: Message = { n: m.n as number, at: m.at as number, text: m.text }
  const fields: [keyof Message, (v: unknown) => boolean][] = [
    ['from', v => v === 'owner'], ['delivery', v => DELIVERIES.includes(v)], ['surface', v => SURFACES.includes(v)],
    ['leadSaw', v => v === true], ['noLead', v => v === true], ['run', isRun],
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
