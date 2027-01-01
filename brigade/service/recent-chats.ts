// The Codex and Antigravity chats that were used in the last 24 hours, for the Brigade page's list of leads
// (brigade-panel C222 to C228, brigade-service C203). Neither app says which of its chats are open. Codex's own
// program is asked for its list while a page shows ours, and Antigravity's hook (./hook-burn.ts) tells of a chat at its first
// message and after each turn. In memory alone: a title is mostly the first line of a message.

import type { App } from '../apps.mjs'
import { askCodex } from './codex-app-server.ts'
import { agentPath, programPath } from './ports.ts'
import type { Message } from './wire.ts'

export type RecentChat = { id: string; app: Extract<App, 'codex' | 'antigravity'>; title?: string; folder?: string; /** Missing when Codex's time for it could not be read. */ activeAt?: number }
/** What a page says of each app beside its rows. A key is absent where it says nothing. */
export type RecentFrom = { codex?: 'looking' | 'read' | 'failed'; antigravity?: true }
/** Codex's chats, or undefined when the read failed. */
export type ReadCodexChats = (signal: AbortSignal) => Promise<RecentChat[] | undefined>
/** Where the two apps' programs are looked up. */
export type RecentApps = {
  /** Undefined when Codex is not installed. */
  codex(): ReadCodexChats | undefined
  hasAntigravity(): boolean
}
export type RecentChats = {
  /** The chats of both apps, the newest first, but for those in `taken`, whose ids are in lower case. It starts a read of Codex that is due, and waits for none. */
  list(taken: ReadonlySet<string>): { chats: RecentChat[]; from: RecentFrom }
  /** What Antigravity's hook told of a chat (./wire.ts, `chat_seen`). A line of a wrong shape is dropped. */
  seen(told: Message): void
  /** Forgets every chat, and settles once a read under way has ended its program. */
  close(): Promise<void>
}

const DAY_MS = 24 * 60 * 60 * 1000
/** How far a chat's time may lie ahead of the clock. */
const AHEAD_MS = 2 * 60 * 1000
/** Between the starts of two reads of Codex, and after one that failed. */
const EVERY_MS = 60 * 1000
const FAILED_MS = 5 * 60 * 1000
/** Codex's rows go when no page has asked for this long. */
const UNASKED_MS = 2 * 60 * 1000
const SHOWN_OF_EACH = 10
const MOST_SEEN = 50
const ASKED_OF_CODEX = 50
const MAX_BYTES = 1024 * 1024
const MAX_FOLDER = 4096
/** The most of a message's first line that the hook sends. */
const MAX_LINE = 300
const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value !== '' && value.length <= max

/** The chats of a `thread/list` answer, or undefined for one that is none. `preview` and the rest are dropped here. */
export function codexChats(result: unknown): RecentChat[] | undefined {
  const data = (result as { data?: unknown } | null | undefined)?.data
  if (!Array.isArray(data)) return undefined
  return data.flatMap((row): RecentChat[] => {
    const { id, parentThreadId, name, cwd, updatedAt } = (row ?? {}) as Record<string, unknown>
    if (typeof id !== 'string' || !ID.test(id) || (parentThreadId !== null && parentThreadId !== undefined)) return []
    return [{
      id, app: 'codex',
      ...(typeof name === 'string' && name !== '' && { title: name }),
      // Windows' own spelling of a long path, which would hide the home folder.
      ...(isText(cwd, MAX_FOLDER) && { folder: cwd.replace(/^\\\\\?\\/, '') }),
      ...(typeof updatedAt === 'number' && Number.isFinite(updatedAt) && { activeAt: updatedAt * 1000 }),
    }]
  })
}

/** Asks the `program` for its newest chats. A test gives its own program. */
export const readCodexChats = (folder: string, program: readonly string[]): ReadCodexChats => signal =>
  askCodex({ program, folder, maxBytes: MAX_BYTES, signal }, async request =>
    codexChats((await request('thread/list', { limit: ASKED_OF_CODEX, sortKey: 'updated_at', archived: false })).result))

/** Codex's program as the usage reads find it (./usage.ts). Undefined when it is not installed. */
export function codexHere(folder: string): readonly string[] | undefined {
  const found = agentPath('codex', folder)
  return 'why' in found ? undefined : [found.value]
}

export const appsHere = (folder: string): RecentApps => ({
  codex() {
    const program = codexHere(folder)
    return program && readCodexChats(folder, program)
  },
  hasAntigravity: () => !('why' in programPath('agy', folder)),
})

const NO_APPS: RecentApps = { codex: () => undefined, hasAntigravity: () => false }

/** `failed` hears that a read failed, and nothing of what it read. */
export function openRecentChats({ apps = NO_APPS, failed = () => {} }: { apps?: RecentApps; failed?: () => void } = {}): RecentChats {
  const closing = new AbortController()
  let codexRows: RecentChat[] = []
  let codex: RecentFrom['codex']
  let hasAntigravity = false
  let reading: Promise<void> | undefined
  /** When the programs were last looked up, and a read of Codex begun if it was there. */
  let lookedAt = -Infinity
  let unasked: NodeJS.Timeout | undefined
  /** Antigravity's chats by id, the one told of longest ago first. */
  const told = new Map<string, RecentChat & { activeAt: number }>()
  let expiry: NodeJS.Timeout | undefined

  function look(): void {
    const since = Date.now() - lookedAt
    // Less than 0 when the computer's clock went back.
    if (closing.signal.aborted || reading || (since >= 0 && since < (codex === 'failed' ? FAILED_MS : EVERY_MS))) return
    lookedAt = Date.now()
    hasAntigravity = apps.hasAntigravity()
    const read = apps.codex()
    if (!read) {
      codexRows = []
      codex = undefined
      return
    }
    codex ??= 'looking'
    reading = read(closing.signal).catch(() => undefined).then(rows => {
      reading = undefined
      if (closing.signal.aborted) return
      codexRows = rows ?? []
      codex = rows ? 'read' : 'failed'
      if (!rows) failed()
    })
  }

  function forgetCodex(): void {
    codexRows = []
    // One that failed has no rows, and still waits its time.
    if (codex !== 'read') return
    codex = undefined
    lookedAt = -Infinity
  }

  /** Drops the chats whose day is over, now and when the next one's is. */
  function expire(): void {
    clearTimeout(expiry)
    for (const [id, { activeAt }] of told) if (Date.now() - activeAt >= DAY_MS) told.delete(id)
    const [oldest] = told.values()
    if (oldest) expiry = setTimeout(expire, Math.min(DAY_MS, oldest.activeAt + DAY_MS - Date.now())).unref()
  }

  return {
    list(taken) {
      clearTimeout(unasked)
      if (!closing.signal.aborted) unasked = setTimeout(forgetCodex, UNASKED_MS).unref()
      look()
      const now = Date.now()
      const isShown = ({ id, activeAt }: RecentChat) => !taken.has(id.toLowerCase()) && (activeAt === undefined || (now - activeAt < DAY_MS && activeAt - now <= AHEAD_MS))
      const newest = (rows: RecentChat[]) => rows.sort((a, b) => (b.activeAt ?? 0) - (a.activeAt ?? 0))
      const ofAntigravity = newest([...told.values()].filter(isShown)).slice(0, SHOWN_OF_EACH)
      return {
        chats: newest([...newest(codexRows.filter(isShown)).slice(0, SHOWN_OF_EACH), ...ofAntigravity]),
        from: { ...(codex && { codex }), ...((hasAntigravity || ofAntigravity.length > 0) && { antigravity: true as const }) },
      }
    },
    seen({ conversation, folder, line }) {
      if (closing.signal.aborted || typeof conversation !== 'string' || !ID.test(conversation)) return
      if ((folder !== undefined && !isText(folder, MAX_FOLDER)) || (line !== undefined && !isText(line, MAX_LINE))) return
      const id = conversation.toLowerCase()
      const before = told.get(id)
      const title = before?.title ?? line
      const at = folder ?? before?.folder
      told.delete(id)
      told.set(id, { id, app: 'antigravity', ...(title !== undefined && { title }), ...(at !== undefined && { folder: at }), activeAt: Date.now() })
      if (told.size > MOST_SEEN) told.delete(told.keys().next().value!)
      expire()
    },
    async close() {
      closing.abort()
      clearTimeout(unasked)
      clearTimeout(expiry)
      codexRows = []
      told.clear()
      await reading
    },
  }
}
