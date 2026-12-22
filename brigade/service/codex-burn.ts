import { open, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { isoTime } from '../view.ts'
import { MAX_CHUNK_BYTES, MAX_FILES_PER_MEMBER, type BurnEntry } from './burn-reader.ts'
import { codexHome } from './ports.ts'

type Row = Record<string, unknown>
const object = (value: unknown): Row => value && typeof value === 'object' ? value as Row : {}
const text = (value: unknown) => typeof value === 'string' && value ? value : undefined
const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const historyStart = (meta: Row) => count(meta.subagent_history_start_ordinal) ? meta.subagent_history_start_ordinal : 0

type Meta = { id: string; sessionId?: string; parentId?: string; historyStartOrdinal: number }
type File = { path: string; ino: number; size: number; mtimeMs: number }

async function metadata(file: File): Promise<Meta | undefined> {
  const handle = await open(file.path, 'r')
  try {
    // Session instructions can make the first line larger than a stream chunk.
    const parts: Buffer[] = []
    for await (const chunk of handle.createReadStream({ end: MAX_CHUNK_BYTES - 1, autoClose: false })) {
      const end = chunk.indexOf(10)
      if (end < 0) {
        parts.push(chunk)
        continue
      }
      parts.push(chunk.subarray(0, end))
      const row = object(JSON.parse(Buffer.concat(parts).toString('utf8')))
      const meta = object(row.payload)
      const id = text(meta.id)
      if (row.type !== 'session_meta' || !id) return
      return { id, sessionId: text(meta.session_id), parentId: text(meta.parent_thread_id) ?? text(meta.forked_from_id),
        historyStartOrdinal: historyStart(meta) }
    }
  } finally {
    await handle.close()
  }
}

function belongsTo(meta: Meta, session: string, byId: Map<string, Meta>): boolean {
  const visited = new Set<string>()
  let current: Meta | undefined = meta
  while (current && !visited.has(current.id)) {
    if (current.sessionId) return current.sessionId === session
    if (current.id === session || current.parentId === session) return true
    visited.add(current.id)
    current = current.parentId ? byId.get(current.parentId) : undefined
  }
  return false
}

const DAY_MS = 86_400_000

// A resume keeps the thread's UUIDv7. Its first 48 bits give the original start in milliseconds.
function sessionStart(session: string, now: number): number {
  const match = /^([0-9a-f]{8})-([0-9a-f]{4})-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.exec(session)
  return match ? Math.min(now, Number.parseInt(match[1] + match[2], 16)) : now
}

/** Only the first line of other sessions is needed to resolve older parent chains. */
export function codexDiscovery(home: string | undefined, windowMs: number) {
  const cache = new Map<string, File & { meta: Meta }>()
  return async (session: string, now: number): Promise<string[]> => {
    const files: File[] = []
    // Codex files each rollout by its local start date, even when it writes to it days later.
    const first = Math.floor(sessionStart(session, now) / DAY_MS) - 1
    const last = Math.floor(now / DAY_MS) + 1
    for (let day = first; day <= last; day++) {
      const date = new Date(day * DAY_MS).toISOString().slice(0, 10).split('-')
      const folder = join(codexHome(home), 'sessions', ...date)
      for (const name of await readdir(folder).catch(() => [])) {
        if (!name.endsWith('.jsonl')) continue
        const path = join(folder, name)
        const info = await stat(path).catch(() => undefined)
        if (!info?.isFile() || info.mtimeMs <= now - windowMs) continue
        files.push({ path, ino: info.ino, size: info.size, mtimeMs: info.mtimeMs })
      }
    }
    const recent = files.sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, MAX_FILES_PER_MEMBER)
    const found = new Map<string, Meta>()
    for (const file of recent) {
      const cached = cache.get(file.path)
      const meta = cached && cached.ino === file.ino && cached.size === file.size
        ? cached.meta : await metadata(file).catch(() => undefined)
      if (!meta) continue
      cache.set(file.path, { ...file, meta })
      found.set(file.path, meta)
    }
    for (const path of cache.keys()) if (!found.has(path)) cache.delete(path)
    const byId = new Map(Array.from(found.values(), meta => [meta.id, meta]))
    return [...found].filter(([, meta]) => belongsTo(meta, session, byId)).map(([path]) => path)
  }
}

export const createCodexState = () => ({
  historyStartOrdinal: 0, seenResponses: new Set<string>(), usedRecords: false, prevTotalFresh: 0,
})

function fresh(value: unknown): number | undefined {
  const { input_tokens: input, cached_input_tokens: cached = 0, output_tokens: output } = object(value)
  if (count(input) && count(cached) && count(output)) return Math.max(0, input - cached) + output
}

export function parseCodexLine(line: Row, state: ReturnType<typeof createCodexState>): BurnEntry | undefined {
  const payload = object(line.payload)
  if (typeof line.ordinal === 'number' && line.ordinal < state.historyStartOrdinal) return
  if (line.type === 'session_meta') {
    state.historyStartOrdinal = historyStart(payload)
    return
  }
  const at = typeof line.timestamp === 'string' ? isoTime(line.timestamp) : undefined
  if (at === undefined) return
  if (line.type === 'token_usage_record') {
    const id = text(payload.response_id)
    const tokens = fresh(payload.usage)
    if (!id || tokens === undefined || state.seenResponses.has(id)) return
    state.usedRecords = true
    state.seenResponses.add(id)
    if (state.seenResponses.size > 4000) state.seenResponses.delete(state.seenResponses.values().next().value!)
    if (tokens > 0) return { tokens, at }
  } else if (!state.usedRecords && line.type === 'event_msg' && payload.type === 'token_count') {
    const total = fresh(object(payload.info).total_token_usage)
    if (total === undefined || total <= state.prevTotalFresh) return
    const tokens = total - state.prevTotalFresh
    state.prevTotalFresh = total
    return { tokens, at }
  }
}
