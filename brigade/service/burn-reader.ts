// Shared asynchronous, single-flight, incremental byte-offset JSONL burn reader
// for Antigravity transcripts and Codex rollouts (GRIM-578).
//
// Keeps unfinished trailing lines as raw bytes (`Buffer`) so a multi-byte UTF-8
// character split across chunk boundaries is never corrupted, and loops in
// 4 MiB chunks to EOF in one read pass so large files never fall behind.

import { open, stat } from 'node:fs/promises'
import { isoTime } from '../view.ts'

export const MAX_CHUNK_BYTES = 4 * 1024 * 1024
export const MAX_FILES_PER_MEMBER = 256
export const DEFAULT_THROTTLE_MS = 10_000

const NEWLINE_BYTE = 0x0a
const CR_BYTE = 0x0d

export type BurnEntry = { tokens: number; at: number }

export type ParseLine<TState> = (line: Record<string, unknown>, state: TState) => BurnEntry | readonly BurnEntry[] | undefined

export type FileCursor<TState> = {
  offset: number
  remainder: Buffer
  state: TState
}

const isNonNegSafeInt = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

export type AntigravityState = {
  seenSteps: Set<number>
}

export const createAntigravityState = (): AntigravityState => ({ seenSteps: new Set() })

/** Parses one Antigravity `transcript.jsonl` line into a fresh-token burn entry. */
export function parseAntigravityLine(line: Record<string, unknown>, state: AntigravityState): BurnEntry | undefined {
  if (line.type !== 'PLANNER_RESPONSE' || line.status !== 'DONE') return undefined
  const stepIndex = line.step_index
  if (!isNonNegSafeInt(stepIndex) || state.seenSteps.has(stepIndex)) return undefined
  const inputTokens = line.input_tokens
  const outputTokens = line.output_tokens
  if (!isNonNegSafeInt(inputTokens) || !isNonNegSafeInt(outputTokens)) return undefined
  const at = typeof line.created_at === 'string' ? isoTime(line.created_at) : undefined
  if (at === undefined || !Number.isFinite(at)) return undefined
  state.seenSteps.add(stepIndex)
  const tokens = inputTokens + outputTokens
  if (tokens <= 0) return undefined
  return { tokens, at }
}

/**
 * Reads appended bytes of `filePath` in 4 MiB chunks to EOF, keeping any trailing
 * partial line in `cursor.remainder` as raw bytes. Resets cursor state when the
 * file shrinks/truncates. Missing, unreadable, or non-regular files return `[]`.
 */
export async function readIncremental<TState>(
  filePath: string,
  cursor: FileCursor<TState>,
  parseLine: ParseLine<TState>,
  createState: () => TState,
): Promise<BurnEntry[]> {
  let info: Awaited<ReturnType<typeof stat>>
  try {
    info = await stat(filePath)
  } catch {
    return []
  }
  if (!info.isFile()) return []

  if (info.size < cursor.offset) {
    cursor.offset = 0
    cursor.remainder = Buffer.alloc(0)
    cursor.state = createState()
  }
  if (info.size === cursor.offset) return []

  const entries: BurnEntry[] = []
  let handle: Awaited<ReturnType<typeof open>> | undefined
  try {
    handle = await open(filePath, 'r')
    while (cursor.offset < info.size) {
      const toRead = Math.min(MAX_CHUNK_BYTES, info.size - cursor.offset)
      const buf = Buffer.allocUnsafe(toRead)
      const { bytesRead } = await handle.read(buf, 0, toRead, cursor.offset)
      if (bytesRead <= 0) break
      cursor.offset += bytesRead

      const chunk = bytesRead === toRead ? buf : buf.subarray(0, bytesRead)
      const combined = cursor.remainder.length > 0 ? Buffer.concat([cursor.remainder, chunk]) : chunk
      let start = 0
      while (true) {
        const nl = combined.indexOf(NEWLINE_BYTE, start)
        if (nl < 0) break
        const end = nl > start && combined[nl - 1] === CR_BYTE ? nl - 1 : nl
        if (end > start) {
          const text = combined.subarray(start, end).toString('utf8')
          let parsed: unknown
          try {
            parsed = JSON.parse(text)
          } catch {
            parsed = undefined
          }
          if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
            const out = parseLine(parsed as Record<string, unknown>, cursor.state)
            if (out !== undefined) {
              if (Array.isArray(out)) entries.push(...out)
              else entries.push(out as BurnEntry)
            }
          }
        }
        start = nl + 1
      }
      cursor.remainder = start < combined.length ? Buffer.from(combined.subarray(start)) : Buffer.alloc(0)
    }
  } catch {
    return entries
  } finally {
    await handle?.close().catch(() => {})
  }
  return entries
}

export type BurnReaderOptions<TState> = {
  discover?: (memberId: string) => Promise<string[]>
  parseLine: ParseLine<TState>
  createState: () => TState
  onEntries: (memberId: string, entries: readonly BurnEntry[]) => void
  onError?: (what: string, problem: unknown, memberId: string) => void
  throttleMs?: number
  now?: () => number
  maxFiles?: number
}

export type BurnReader = {
  register(memberId: string, filePath: string): void
  hasFiles(memberId: string): boolean
  filesOf(memberId: string): string[]
  poke(memberId: string, options?: { force?: boolean }): void
  wait(memberId: string): Promise<void>
  drop(memberId: string): void
}

type MemberSlot<TState> = {
  files: Map<string, FileCursor<TState>>
  lastRunAt: number
  inFlight?: Promise<void>
  pending: boolean
}

export function createBurnReader<TState>({
  discover,
  parseLine,
  createState,
  onEntries,
  onError,
  throttleMs = DEFAULT_THROTTLE_MS,
  now = Date.now,
  maxFiles = MAX_FILES_PER_MEMBER,
}: BurnReaderOptions<TState>): BurnReader {
  const slots = new Map<string, MemberSlot<TState>>()

  const slotOf = (memberId: string): MemberSlot<TState> => {
    let slot = slots.get(memberId)
    if (!slot) {
      slot = { files: new Map(), lastRunAt: -Infinity, pending: false }
      slots.set(memberId, slot)
    }
    return slot
  }

  function register(memberId: string, filePath: string): void {
    const slot = slotOf(memberId)
    if (slot.files.has(filePath)) return
    if (slot.files.size >= maxFiles) return
    slot.files.set(filePath, { offset: 0, remainder: Buffer.alloc(0), state: createState() })
  }

  async function runOnce(memberId: string, slot: MemberSlot<TState>): Promise<void> {
    const paths = discover ? await discover(memberId) : [...slot.files.keys()]
    if (slots.get(memberId) !== slot) return
    if (discover) {
      if (slot.files.size + paths.length > maxFiles) {
        const active = new Set(paths)
        for (const path of slot.files.keys()) if (!active.has(path)) slot.files.delete(path)
      }
      for (const path of paths) register(memberId, path)
    }
    const collected: BurnEntry[] = []
    for (const filePath of paths) {
      const cursor = slot.files.get(filePath)
      if (!cursor) continue
      const entries = await readIncremental(filePath, cursor, parseLine, createState)
      if (entries.length > 0) collected.push(...entries)
    }
    if (collected.length > 0 && slots.has(memberId)) {
      onEntries(memberId, collected)
    }
  }

  function start(memberId: string, slot: MemberSlot<TState>): void {
    slot.lastRunAt = now()
    slot.pending = false
    const work = runOnce(memberId, slot)
      .catch(problem => onError?.('burn-reader', problem, memberId))
      .finally(() => {
        if (slot.inFlight === work) slot.inFlight = undefined
        if (slot.pending && slots.has(memberId)) start(memberId, slot)
      })
    slot.inFlight = work
  }

  function poke(memberId: string, options?: { force?: boolean }): void {
    const slot = discover ? slotOf(memberId) : slots.get(memberId)
    if (!slot || (!discover && slot.files.size === 0)) return
    if (slot.inFlight) {
      if (options?.force) slot.pending = true
      return
    }
    if (!options?.force && now() - slot.lastRunAt < throttleMs) return
    start(memberId, slot)
  }

  async function wait(memberId: string): Promise<void> {
    while (true) {
      const slot = slots.get(memberId)
      if (!slot?.inFlight) return
      await slot.inFlight
    }
  }

  function drop(memberId: string): void {
    slots.delete(memberId)
  }

  return {
    register,
    hasFiles: memberId => (slots.get(memberId)?.files.size ?? 0) > 0,
    filesOf: memberId => [...(slots.get(memberId)?.files.keys() ?? [])],
    poke,
    wait,
    drop,
  }
}
