// What the engine's own files say of the sessions on a Claude Code lead's cards: the live word and
// own name of each, how long its cache stays warm, its context and its burn. The rules for what is found,
// read and kept are the pane's (../view.ts, ../roster.ts); this gives them Node's file calls and the
// times to read at. Nothing is read for a lead that nobody looks at.

import { lstat, readdir, readFile, realpath, stat } from 'node:fs/promises'
import { memberOf, transcriptOf } from '../dispatch.ts'
import { listInstalls, newFinder, newSummaryMemory, MAX_NAME, readCalls, readCompactWindow, readSessions } from '../view.ts'
import type { FoundStat, PollIo, ReadMemory } from '../view.ts'
import { liveWord, matchRows, oneLine } from '../roster.ts'
import type { Card, Meter, Warmth } from '../types'
import type { DispatchRecord } from './files.ts'
import { ownConfig } from './ports.ts'

/** What is known of one card's session. */
export type SessionOfCard = {
  session?: { state: string; name: string }
  /** The model family that its summary file names, drawn where the card names no settings. */
  model?: string
  cache?: Omit<Warmth, 'name'>
  meter?: Omit<Meter, 'name'> & { compactAt?: number }
}

export type Sessions = {
  /** What the last read found, by the card's title. It asks for the next read and waits for none. `lead` is whose it is, for as long as that object lives. */
  look(lead: object, cards: readonly Card[], own: readonly DispatchRecord[]): ReadonlyMap<string, SessionOfCard>
  close(): void
}

/** As often as the pane read them. */
const EVERY_MS = 10_000

type Watched = {
  cards: readonly Card[]
  own: readonly DispatchRecord[]
  readAt: number
  isReading: boolean
  found: ReadonlyMap<string, SessionOfCard>
  memory: ReadMemory
  finder: ReturnType<typeof newFinder>
  held: ReturnType<typeof newSummaryMemory>
}

const kindOf = (one: { isFile(): boolean; isDirectory(): boolean }) => (one.isFile() ? 'file' : one.isDirectory() ? 'dir' : 'other')

/** Node's file calls in the form that the engine answers in (../recorded-stats.ts). Each fails once the service has closed, which ends a read under way. */
const io = (isOpen: () => boolean): PollIo => {
  const open = <T>(call: (path: string) => Promise<T>) => async (path: string): Promise<T> => {
    if (!isOpen()) throw new Error('closed')
    return call(path)
  }
  return {
    live: isOpen,
    now: async () => Date.now(),
    stat: open(async (path): Promise<FoundStat> => {
      const [own, real] = [await lstat(path), await realpath(path).catch(() => undefined)]
      const target = own.isSymbolicLink() ? await stat(path).catch(() => undefined) : own
      return { kind: target ? kindOf(target) : 'other', size: target?.size ?? 0, mtimeMs: target?.mtimeMs ?? Number.NaN, isLink: own.isSymbolicLink(), ...(real === undefined ? {} : { realPath: real }) }
    }),
    list: open(async path => (await readdir(path, { withFileTypes: true })).map(one => ({ name: one.name, kind: kindOf(one), isLink: one.isSymbolicLink() }))),
    read: open(path => readFile(path, 'utf8')),
  }
}

/** `config` is for a test. */
export function openSessions({ config = ownConfig(), everyMs = EVERY_MS }: { config?: string; everyMs?: number } = {}): Sessions {
  const watched = new WeakMap<object, Watched>()
  let isOpen = true
  const files = io(() => isOpen)

  async function read(one: Watched): Promise<void> {
    const { cards, own } = one
    const now = Date.now()
    const [sessions, compactAt, installs] = [await readSessions(config, files), await readCompactWindow(config, files), await listInstalls(config, '', files)]
    // With no session read at all, what was known stays.
    if (!sessions) return
    const matched = matchRows(cards, sessions.rows, now)
    // A Claude Code member that no session file names has its transcript found by its record (docs/spec/0043-brigade-claude-on-acp.md, S7.3).
    const rows = cards.flatMap(card => {
      const named = matched.get(card.title)
      if (named) return named.map(row => ({ ...row, name: card.title }))
      const member = memberOf(card, own, now)
      const transcript = member && transcriptOf(member)
      return transcript ? [{ name: card.title, status: member.state, sessionId: transcript.session, cwd: transcript.folder }] : []
    })
    const titles = cards.map(({ title }) => title)
    const calls = await readCalls(rows, titles, config, one.memory, files, one.finder, installs[0] === undefined ? undefined : { plugin: installs[0], held: one.held })
    if (!calls) return
    const found = new Map<string, SessionOfCard>()
    const add = (title: string, said: SessionOfCard) => void found.set(title, { ...found.get(title), ...said })
    for (const [title, [row]] of matched) if (row) add(title, { session: { state: liveWord(row), name: oneLine(row.name, MAX_NAME) } })
    for (const { name, ...cache } of calls.warmth) add(name, { cache })
    for (const { name, ...meter } of calls.meters) add(name, { meter: { ...meter, ...(compactAt === undefined ? {} : { compactAt }) } })
    for (const { name, value } of calls.models) add(name, { model: value })
    one.found = found
  }

  return {
    look(lead, cards, own) {
      const one: Watched = watched.get(lead) ?? { cards, own, readAt: 0, isReading: false, found: new Map(), memory: new Map(), finder: newFinder(), held: newSummaryMemory() }
      watched.set(lead, one)
      Object.assign(one, { cards, own })
      const sinceMs = Date.now() - one.readAt
      // Less than 0 when the computer's clock went back.
      if (isOpen && !one.isReading && (sinceMs < 0 || sinceMs >= everyMs)) {
        one.isReading = true
        one.readAt = Date.now()
        // A read that fails is tried again at the next one, and what was known stays.
        void read(one).catch(() => undefined).finally(() => void (one.isReading = false))
      }
      return one.found
    },
    close: () => void (isOpen = false),
  }
}
