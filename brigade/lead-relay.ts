import type { EngineInterface } from 'claude-code'

import {
  SESSION_ID, dataPlace,
// @ts-ignore TS5097: Node needs the extension.
} from './roster.ts'

// The Brigade lead's queue, into a Claude Code chat (docs/spec/0055-brigade-lead-in-the-brigade.md, S5.2 and S5.3), the
// way voice-relay.ts brings Incantation's heard lines in. In Codex and Antigravity the Brigade page does it.
//
//   1. The loop holds one call for this lead's queue at a time: `status({ engine: { config, queue: { wait: true } } })`,
//      which the service answers within 50 seconds with the entries waiting, numbered and marked as data, or none. The
//      service finds the lead by this session's own connection, which the mod's calls share.
//   2. Each entry goes into the chat as a prompt between turns, or as context on the next tool result while the session
//      works. Once the engine took it, the loop tells the service with `{ took: <number> }`, and it leaves the queue. One
//      the engine refused is let go here: the service offers it again after 30 seconds, and after three tries hands it
//      out beside the lead's next Brigade answer.
//   3. The mod's own notes to the lead (the pull-request notes, the quiet-member note and the /brigade wakes) go the
//      same way, so one path carries every Brigade line into the chat and none comes twice.
//
// A prompt from here and one from voice-relay.ts go one after the other through `serial`: two prompts submitted back
// to back could lose the second. Erasable syntax only and no runtime import from the engine, so Node can load it.

/** How long the loop rests after a call that never reached the service, doubling to the cap. */
export const BACKOFF_MS = 2_000
export const BACKOFF_MAX_MS = 30_000
/** A prompt the engine refused is tried again this often, up to MAX_TRIES times, as voice-relay.ts does. */
export const RETRY_MS = 1_000
export const MAX_TRIES = 20
export const SAID_WHILE_WORKING = '(Brigade, while you worked)'

/** One line for the chat: a queue entry with its number, or a note of the mod's own with what follows its outcome. */
type Item = { text: string; n?: number; outcome?: (landed: boolean) => void }

let pending: Item[] = []
let busy = false
let draining = false
let generation = 0
/** The queue's numbers this module holds or has handed to the engine and not told the service of yet. */
const holding = new Set<number>()
const startKey = { plugin: 'grimoire', key: 'start' } as const
let outlet: Promise<unknown> = Promise.resolve()

/** Runs one submit after any other that runs, from here or from voice-relay.ts. */
export function serial<T>(act: () => Promise<T>): Promise<T> {
  const done = outlet.then(act, act)
  outlet = done.catch(() => undefined)
  return done
}

/** What is held, for the tests. */
export const leadRelayState = () => ({ busy, pending: pending.map(p => p.text), running: generation })

async function configOf($: EngineInterface): Promise<string | undefined> {
  const { value } = await $.state.get(startKey)
  const start = (value ?? { sessionId: '', transcript: '' }) as { sessionId: string; transcript: string }
  return dataPlace($.plugin.root, $.plugin.name, start).config
}

/** One call for the queue. Undefined when it never reached the service; a refusal ends the loop: a member, another account. */
async function askQueue($: EngineInterface, queue: { wait: true } | { took: number }): Promise<{ entries?: unknown; refused?: true } | undefined> {
  try {
    const config = await configOf($)
    if (config === undefined) return undefined
    const server = await $.mcp.connect('brigade')
    if (!server.isConnected) return undefined
    const answer = (await $.mcp.call(server.server, 'status', { engine: { config, queue } })) as { isError?: boolean; content?: { text?: unknown }[] }
    const text = answer?.content?.[0]?.text
    if (answer?.isError === true) return typeof text === 'string' && text.startsWith('Refused') ? { refused: true } : undefined
    return typeof text === 'string' ? (JSON.parse(text) as { entries?: unknown }) : undefined
  } catch {
    return undefined
  }
}

const isEntry = (v: unknown): v is { n: number; text: string } =>
  Number.isSafeInteger((v as { n?: unknown } | null)?.n) && typeof (v as { text?: unknown }).text === 'string' && ((v as { text: string }).text).startsWith('[brigade] ')

// The engine took these: each entry is told to the service, each note learns it landed.
function landed($: EngineInterface, items: readonly Item[]): void {
  for (const item of items) {
    item.outcome?.(true)
    if (item.n === undefined) continue
    const n = item.n
    void askQueue($, { took: n }).finally(() => holding.delete(n))
  }
}

function lost(items: readonly Item[]): void {
  for (const item of items) {
    item.outcome?.(false)
    if (item.n !== undefined) holding.delete(item.n)
  }
}

const joined = (items: readonly Item[]) => items.map(item => item.text).join('\n\n')

// Between turns, as one prompt for what piled up.
async function drain($: EngineInterface): Promise<void> {
  if (draining || busy) return
  draining = true
  try {
    for (let tries = 0; pending.length && !busy && tries < MAX_TRIES; ) {
      const batch = pending.splice(0)
      let isRefused = false
      try {
        const r = (await serial(() => $.prompt.submit({ text: joined(batch) }))) as { drop?: unknown } | undefined
        isRefused = r?.drop !== undefined
      } catch {
        isRefused = true
      }
      if (!isRefused) {
        landed($, batch)
        tries = 0
        continue
      }
      // A note of the mod's own is let go at once: its own watch sends it again after its gap, as before.
      lost(batch.filter(item => item.outcome !== undefined))
      pending.unshift(...batch.filter(item => item.outcome === undefined))
      if (++tries >= MAX_TRIES) {
        lost(pending.splice(0))
        break
      }
      await $.clock.sleep(RETRY_MS)
    }
  } finally {
    draining = false
  }
}

function hold($: EngineInterface, item: Item): void {
  pending.push(item)
  // An unload of the plugin ends the engine's calls under way.
  void drain($).catch(() => undefined)
}

/** A note of the mod's own for the lead's chat, with what follows whether the engine took it. */
export function leadPost($: EngineInterface, text: string, outcome?: (landed: boolean) => void): void {
  hold($, { text, outcome })
}

async function loop($: EngineInterface, mine: number): Promise<void> {
  let backoff = BACKOFF_MS
  while (mine === generation) {
    const answer = await askQueue($, { wait: true })
    if (mine !== generation) return
    if (answer?.refused) {
      generation++
      return
    }
    if (!Array.isArray(answer?.entries)) {
      await $.clock.sleep(backoff)
      backoff = Math.min(backoff * 2, BACKOFF_MAX_MS)
      continue
    }
    backoff = BACKOFF_MS
    // One answer's entries are held together, so that they go as one prompt.
    for (const entry of answer.entries.filter(isEntry)) {
      if (holding.has(entry.n)) continue
      holding.add(entry.n)
      pending.push({ text: entry.text, n: entry.n })
    }
    void drain($).catch(() => undefined)
  }
}

/** The plugin's load in a session (register.tsx's session.start calls it): one loop on the queue. */
export async function leadRelayStart($: EngineInterface): Promise<void> {
  const mine = ++generation
  pending = []
  holding.clear()
  busy = false
  if (!SESSION_ID.test(await $.session.id())) return
  void loop($, mine).catch(() => undefined)
}

/** The session's end: the loop stops, and what is held goes back to the service by its timer. */
export function leadRelayStop(): void {
  generation++
  lost(pending.splice(0))
}

/** The lead's turn start: what comes from here on rides a tool result. */
export function leadTurnStart(e: { agentId?: string }): void {
  if (e.agentId === undefined) busy = true
}

/** The lead's turn end: what is held goes as a prompt. */
export function leadTurnEnd($: EngineInterface, e: { agentId?: string }): void {
  if (e.agentId !== undefined) return
  busy = false
  void drain($).catch(() => undefined)
}

/**
 * After a main-thread tool call: what is held rides its result as context, and counts as taken. The engine shows the
 * mod's own calls to the service to this hook too; those carry `engine`, and their answer reaches code, not the model.
 */
export function leadRide($: EngineInterface, r: Record<string, unknown> | undefined, call: object = {}): Record<string, unknown> | undefined {
  if (r === undefined || r.deny || pending.length === 0 || draining || (call as { engine?: unknown }).engine !== undefined) return r
  const batch = pending.splice(0)
  landed($, batch)
  const ctx = Array.isArray(r.context) ? (r.context as string[]) : []
  return { ...r, context: [...ctx, `${joined(batch)} ${SAID_WHILE_WORKING}`] }
}
