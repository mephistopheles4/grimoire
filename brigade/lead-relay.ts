import type { EngineInterface } from 'claude-code'

import {
  routineLeft,
// @ts-ignore TS5097: Node needs the extension.
} from './routine.ts'

import {
  SESSION_ID, dataPlace,
// @ts-ignore TS5097: Node needs the extension.
} from './roster.ts'

// The Brigade lead's queue, into a Claude Code chat (brigade-panel C45), the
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
export const SPOKEN_WHILE_WORKING = '(heard while you worked)'
/**
 * The first line of every prompt this relay submits (GRIM-403): mod/wake-row.tsx draws a row that begins with it as one dim
 * Brigade line, not as the owner's message, and it tells the lead when to speak.
 */
export const WAKE_HEAD = 'Brigade woke you. Act on what follows. Tell the owner only what they need to know or decide; otherwise end your turn with no text.'
/** The most a wake's one-line row shows. */
const MAX_WAKE_LINE = 120

/**
 * The one dim line a wake's row draws (GRIM-425): `Brigade: ` and what woke the lead, each item of the prompt in a few
 * words: who wrote, who stopped, or a note's first line. The stored prompt is unchanged.
 */
export function wakeLine(text: string): string {
  // The blocks after an inbox entry's head are the sender's own text, up to the next entry: none of it is shown.
  let isBody = false
  let inSkillData = false
  const said = text.slice(WAKE_HEAD.length).split(/\n\n/).flatMap(block => {
    if (inSkillData) {
      if (block.includes('</skill_page_data>')) inSkillData = false
      return []
    }
    const first = block.trim().split('\n')[0] ?? ''
    if (isBody && /^<skill_page_data\b/.test(first)) {
      if (!block.includes('</skill_page_data>')) inSkillData = true
      return []
    }
    if (isBody && !first.startsWith('[brigade] ')) return []
    isBody = false
    const wrote = /^\[brigade\] Brigade inbox, message \d+\..*member\("([^"]{1,80})"/.exec(first)
    if (wrote) {
      isBody = true
      return [`${wrote[1]} wrote`]
    }
    const skillInbox = /^\[brigade\] Brigade inbox, message \d+\..*?(Skill page submission: [^\n]+|Claude didn't show the page [^\n]+)/.exec(first)
    if (skillInbox) {
      isBody = true
      if (block.includes('<skill_page_data') && !block.includes('</skill_page_data>')) inSkillData = true
      return [skillInbox[1]]
    }
    if (/^\[brigade\] <skill_page_data\b/.test(first)) {
      isBody = true
      if (!block.includes('</skill_page_data>')) inSkillData = true
      const kind = /\bkind="([^"]{1,40})"/.exec(first)?.[1]
      const title = /\btitle="([^"]{1,100})"/.exec(first)?.[1]
      return [kind && title ? `Skill page submission: ${kind} — ${title}` : 'Skill page submission']
    }
    const quiet = /^Brigade \(plugin note\): (.{1,400}?) stopped with no report/.exec(first)
    if (quiet) return [`${quiet[1]} stopped`]
    if (first.startsWith('[brigade] ')) return [first.slice('[brigade] '.length)]
    return first.startsWith('Brigade (plugin note): ') ? [first.slice('Brigade (plugin note): '.length)] : []
  })
  const line = `Brigade: ${said.length === 0 ? 'woke the lead' : said.join('; ')}`.replace(/[\x00-\x1f\x7f]/g, ' ')
  return line.length > MAX_WAKE_LINE ? `${line.slice(0, MAX_WAKE_LINE - 1)}…` : line
}

// The routine rule is shared with the service (routine.ts).
// @ts-ignore TS5097: Node needs the extension.
export { QUIET_MAX_MS } from './routine.ts'

/** One line for the chat: a queue entry with its number, or a note of the mod's own with what follows its outcome. */
type Item = { text: string; n?: number; isVoice?: true; isDropped?: true; outcome?: (landed: boolean) => void; isOver?: () => boolean; routine?: number }

let pending: Item[] = []
/** What waits for the engine to take it, out of `pending`. */
let submitting: Item[] = []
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

/** Told the launch folder of each entry's sender that is no member of the service, once per entry (GRIM-425). */
let onHeard: ((folder: string) => void) | undefined
/** The entries whose folder was told. */
const heardOf = new Set<number>()
const MAX_HEARD = 1000

/**
 * Tells `heard` the launch folder of each entry's sender that is no member of the service, once per entry number in
 * `told`, for the quiet-member watch (GRIM-425). Its trouble stops no entry.
 */
export function tellFolders(entries: readonly { n: number; folder?: unknown }[], told: Set<number>, heard: (folder: string) => void): void {
  for (const entry of entries) {
    if (typeof entry.folder !== 'string' || told.has(entry.n)) continue
    if (told.size >= MAX_HEARD) told.clear()
    told.add(entry.n)
    try {
      heard(entry.folder)
    } catch {
      // As above.
    }
  }
}

/** The timer that wakes the lead for a routine note that waited QUIET_MAX_MS. */
let dueTimer: { cancel(): void } | undefined

async function configOf($: EngineInterface): Promise<string | undefined> {
  const { value } = await $.state.get(startKey)
  const start = (value ?? { sessionId: '', transcript: '' }) as { sessionId: string; transcript: string }
  return dataPlace($.plugin.root, $.plugin.name, start).config
}

/** One call for the queue. Undefined when it never reached the service; a refusal ends the loop: a member, another account. */
async function askQueue($: EngineInterface, queue: { wait: true; ride: boolean } | { took: number } | { ride: boolean } | { back: number }): Promise<{ entries?: unknown; drop?: unknown; refused?: true } | undefined> {
  try {
    const config = await configOf($)
    if (config === undefined) return undefined
    const server = await $.mcp.connect('brigade')
    if (!server.isConnected) return undefined
    const answer = (await $.mcp.call(server.server, 'status', { engine: { config, queue } })) as { isError?: boolean; content?: { text?: unknown }[] }
    const text = answer?.content?.[0]?.text
    if (answer?.isError === true) return typeof text === 'string' && text.startsWith('Refused') ? { refused: true } : undefined
    return typeof text === 'string' ? (JSON.parse(text) as { entries?: unknown; drop?: unknown }) : undefined
  } catch {
    return undefined
  }
}

const isEntry = (v: unknown): v is { n: number; text: string; routine?: true; folder?: unknown; voice?: true } =>
  Number.isSafeInteger((v as { n?: unknown } | null)?.n) && typeof (v as { text?: unknown }).text === 'string' && ((v as { voice?: unknown }).voice === true || (v as { text: string }).text.startsWith('[brigade] '))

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

const isDropped = (item: Item) => item.isDropped === true

const joined = (items: readonly Item[]) => items.map(item => item.text).join('\n\n')

/**
 * Whether what is held may wake the lead (GRIM-403): anything that is not routine may, and a routine note once it waited
 * QUIET_MAX_MS. While only routine notes wait, a timer drains again when the first is due.
 */
async function mayWake($: EngineInterface): Promise<boolean> {
  const wakes = () => pending.some(item => item.routine === undefined)
  if (wakes()) return true
  if (pending.length === 0) return false
  const now = await $.clock.now()
  // Read again after the wait: an entry that came meanwhile and wakes the lead goes now.
  if (wakes()) return true
  const left = routineLeft(pending.map(item => item.routine), now)
  if (left === Infinity) return false
  if (left <= 0) return true
  dueTimer?.cancel()
  dueTimer = $.clock.after(left, () => void drain($).catch(() => undefined))
  return false
}

/** Lets go of the notes that nobody should be told any more, such as one of a card dismissed since. */
function dropOver(): void {
  const isGone = (item: Item) => item.isOver?.() === true
  lost(pending.filter(isGone))
  pending = pending.filter(item => !isGone(item))
}

// Between turns, as one prompt for what piled up.
async function drain($: EngineInterface): Promise<void> {
  if (draining || busy) return
  draining = true
  try {
    if (!(await mayWake($))) return
    dropOver()
    for (let tries = 0; pending.length && !busy && tries < MAX_TRIES; ) {
      // A turn of the voice room is the owner's own message: a prompt of its own in that role, with no Brigade line above it.
      // Every item stays in `pending` until its place in `serial` comes, so a turn that voice-relay.ts's prompt began can read it.
      let batch: Item[] = []
      let isRefused = false
      try {
        const r = (await serial(async () => {
          if (busy) return undefined
          const voice = pending.findIndex(item => item.isVoice)
          batch = submitting = voice < 0 ? pending.splice(0) : pending.splice(voice, 1)
          if (batch.length === 0) return undefined
          return $.prompt.submit(voice < 0 ? { text: `${WAKE_HEAD}\n\n${joined(batch)}` } : { text: joined(batch), asUser: true })
        })) as { drop?: unknown } | undefined
        isRefused = r?.drop !== undefined
      } catch {
        isRefused = true
      }
      submitting = []
      if (batch.length === 0) continue
      // The voice room took it back meanwhile.
      if (batch.some(isDropped)) {
        lost(batch)
        continue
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

/**
 * A note of the mod's own for the lead's chat, with what follows whether the engine took it. A routine one waits for the
 * lead's next turn, a note that wakes it, or QUIET_MAX_MS (GRIM-403). `isOver` is asked as it goes, and lets go of it when true.
 */
export function leadPost($: EngineInterface, text: string, outcome?: (landed: boolean) => void, isRoutine = false, isOver?: () => boolean): void {
  if (!isRoutine) return hold($, { text, outcome, isOver })
  void $.clock.now().then(
    routine => hold($, { text, outcome, isOver, routine }),
    () => outcome?.(false),
  )
}

/** Lets go of the voice room's turns that this chat has not taken: those numbered, or all. */
function dropVoice(numbers: unknown): void {
  const isGone = (item: Item) => item.isVoice === true && (numbers === 'all' || (Array.isArray(numbers) && numbers.includes(item.n)))
  for (const item of submitting) if (isGone(item)) item.isDropped = true
  lost(pending.filter(isGone))
  pending = pending.filter(item => !isGone(item))
}

async function loop($: EngineInterface, mine: number): Promise<void> {
  let backoff = BACKOFF_MS
  while (mine === generation) {
    const answer = await askQueue($, { wait: true, ride: busy })
    if (mine !== generation) return
    if (answer?.refused) {
      generation++
      return
    }
    // What the voice room threw away, and all of its turns when the service can't be reached: its room is gone with it.
    dropVoice(Array.isArray(answer?.entries) ? answer.drop : 'all')
    if (!Array.isArray(answer?.entries)) {
      await $.clock.sleep(backoff)
      backoff = Math.min(backoff * 2, BACKOFF_MAX_MS)
      continue
    }
    backoff = BACKOFF_MS
    const entries = answer.entries.filter(isEntry)
    if (onHeard) tellFolders(entries, heardOf, onHeard)
    // Routine messages alone that came as the lead's turn ended go back to the service, to wait for its next turn
    // (GRIM-403): they would wake the lead on their own.
    if (!busy && entries.length > 0 && entries.every(entry => entry.routine === true)) {
      for (const entry of entries) void askQueue($, { back: entry.n })
      continue
    }
    // One answer's entries are held together, so that they go as one prompt.
    for (const entry of entries) {
      if (holding.has(entry.n)) continue
      holding.add(entry.n)
      pending.push({ text: entry.text, n: entry.n, ...(entry.voice === true ? { isVoice: true as const } : {}) })
    }
    void drain($).catch(() => undefined)
  }
}

/** The plugin's load in a session (mod/start-of-session.ts calls it): one loop on the queue. */
export async function leadRelayStart($: EngineInterface, heard?: (folder: string) => void): Promise<void> {
  const mine = ++generation
  onHeard = heard
  heardOf.clear()
  pending = []
  holding.clear()
  busy = false
  if (!SESSION_ID.test(await $.session.id())) return
  void loop($, mine).catch(() => undefined)
}

/** The session's end: the loop stops, and what is held goes back to the service by its timer. */
export function leadRelayStop(): void {
  generation++
  dueTimer?.cancel()
  dueTimer = undefined
  lost(pending.splice(0))
}

/** The lead's turn start: what comes from here on rides a tool result, the service's routine messages too (GRIM-403). */
export function leadTurnStart($: EngineInterface, e: { agentId?: string }): void {
  if (e.agentId !== undefined) return
  busy = true
  void askQueue($, { ride: true })
}

/** The lead's turn end: what is held goes as a prompt. */
export function leadTurnEnd($: EngineInterface, e: { agentId?: string }): void {
  if (e.agentId !== undefined) return
  busy = false
  void askQueue($, { ride: false })
  void drain($).catch(() => undefined)
}

/**
 * After a main-thread tool call of the model's: what is held rides its result as context, and counts as taken. The
 * hook in voice-relay.ts keeps out the calls whose answer the model does not read.
 */
export function leadRide($: EngineInterface, r: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (r === undefined || r.deny || draining) return r
  dropOver()
  if (pending.length === 0) return r
  const batch = pending.splice(0)
  landed($, batch)
  const ctx = Array.isArray(r.context) ? (r.context as string[]) : []
  const [spoken, notes] = [batch.filter(item => item.isVoice), batch.filter(item => !item.isVoice)]
  return { ...r, context: [...ctx, ...(spoken.length > 0 ? [`${joined(spoken)}\n\n${SPOKEN_WHILE_WORKING}`] : []), ...(notes.length > 0 ? [`${joined(notes)} ${SAID_WHILE_WORKING}`] : [])] }
}
