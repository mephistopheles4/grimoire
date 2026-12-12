// Reads what the engine's own files say of the sessions on a Claude Code lead's cards (../card-sessions.ts), with
// Node's file calls and at the pane's old pace. Nothing is read for a lead that nobody looks at.

import { lstat, readdir, readFile, realpath, stat } from 'node:fs/promises'
import { newCardMemory, readCardSessions } from '../card-sessions.ts'
import type { CardMemory, SessionsOfCards } from '../card-sessions.ts'
import type { FoundStat, PollIo } from '../view.ts'
import type { Card } from '../types'
import type { DispatchRecord } from './files.ts'
import { ownConfig } from './ports.ts'

/** What the last read found, by the card's title, and its links, which go to the opener alone. */
export type Looked = { found: SessionsOfCards; links: ReadonlyMap<string, string> }

export type Sessions = {
  /** It asks for the next read and waits for none. `lead` is whose it is, for as long as that object lives. */
  look(lead: object, cards: readonly Card[], own: readonly DispatchRecord[]): Looked
  /** Settles once this lead's first read is over, well or not, or after `FIRST_MS`. At once when no read was asked for. */
  first(lead: object): Promise<void>
  close(): void
}

/** As often as the pane read them. */
const EVERY_MS = 10_000
/** The longest that a first snapshot waits for its first read. */
const FIRST_MS = 5000

type Watched = { cards: readonly Card[]; own: readonly DispatchRecord[]; readAt: number; isReading: boolean; memory: CardMemory; first?: Promise<void> }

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
  return {
    look(lead, cards, own) {
      const one: Watched = watched.get(lead) ?? { cards, own, readAt: 0, isReading: false, memory: newCardMemory() }
      watched.set(lead, one)
      Object.assign(one, { cards, own })
      const sinceMs = Date.now() - one.readAt
      // Less than 0 when the computer's clock went back.
      if (isOpen && !one.isReading && (sinceMs < 0 || sinceMs >= everyMs)) {
        one.isReading = true
        one.readAt = Date.now()
        // A read that fails is tried again at the next one, and what was known stays.
        const read = readCardSessions(one.memory, cards, own, config, files).catch(() => undefined).finally(() => void (one.isReading = false))
        one.first ??= Promise.race([read, new Promise<void>(done => void setTimeout(done, FIRST_MS).unref())])
      }
      return one.memory
    },
    first: async lead => watched.get(lead)?.first,
    close: () => void (isOpen = false),
  }
}
