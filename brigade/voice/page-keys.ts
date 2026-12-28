// The sign-ins that a browser keeps for the Incantation page on this computer (incantation C166 to C168, ADR 0101).
// `page-keys.json` in the service's state folder holds the SHA-256 of each key, when it was made and last used, and the
// port they are for, never a key. A file that does not read is set aside as `page-keys.json.bad`, and all sign in again.

import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { KeptSignIns } from '../service/web.ts'
import { UNUSED_MS } from '../service/phone-store.ts'

export const PAGE_KEYS_FILE = 'page-keys.json'
export const PAGE_KEYS_BAD = 'page-keys.json.bad'
/** A fifth key takes the place of the one unused longest. */
export const MAX_PAGE_KEYS = 4

/** A key as the browser sends it: base64url of 32 bytes. */
const KEY = /^[A-Za-z0-9_-]{43}$/
/** A page in use says so with each call, so its use is written once a day at most. */
const DAY_MS = 24 * 60 * 60 * 1000

/** One kept sign-in. `hash` names it. */
type Kept = { hash: string; madeAt: number; usedAt: number }

const hashOf = (key: string) => createHash('sha256').update(key).digest('hex')

function isKept(value: unknown): value is Kept {
  const { hash, madeAt, usedAt } = (value ?? {}) as Partial<Kept>
  return typeof hash === 'string' && /^[0-9a-f]{64}$/.test(hash) && Number.isFinite(madeAt) && Number.isFinite(usedAt)
}

export type PageKeys = KeptSignIns & {
  /** The port the page has now. A browser keeps a key for the address with its port, so on another one every key ends. Answers whether any did. */
  endIfMoved(port: number | undefined): boolean
}

/** The kept sign-ins of one state folder. It reads the file once and writes it after each change, in full, by a rename. */
export function openPageKeys(folder: string, { now = Date.now, failed = () => {} }: { now?: () => number; failed?(what: string, problem: unknown): void } = {}): PageKeys {
  const file = join(folder, PAGE_KEYS_FILE)
  let port: number | undefined
  /** Whether the file holds what `keys` does. */
  let isSaved = true
  let keys: Kept[] = read()

  function read(): Kept[] {
    if (!existsSync(file)) return []
    try {
      const given = JSON.parse(readFileSync(file, 'utf8')) as { port?: unknown; keys?: unknown }
      if (Number.isInteger(given.port) && Array.isArray(given.keys) && given.keys.every(isKept)) {
        port = given.port as number
        return given.keys
      }
    } catch {
      // Not JSON: set aside below.
    }
    try {
      renameSync(file, join(folder, PAGE_KEYS_BAD))
    } catch (problem) {
      // The keys it may hold count again after a restart, so they have not ended yet.
      isSaved = false
      failed('page keys', problem)
    }
    return []
  }

  /** The file first: a key that is on no disk is given to nobody, and one that ended there has ended. */
  function write(next: Kept[], at = port): void {
    mkdirSync(folder, { recursive: true })
    const beside = `${file}.${process.pid}.tmp`
    writeFileSync(beside, `${JSON.stringify({ port: at, keys: next }, null, 1)}\n`)
    renameSync(beside, file)
    keys = next
    port = at
    isSaved = true
  }

  const isLive = ({ usedAt }: Kept) => now() - usedAt <= UNUSED_MS
  const live = () => keys.filter(isLive)

  /** Answers whether it is on the disk. */
  function save(): boolean {
    try {
      write(keys)
    } catch (problem) {
      isSaved = false
      failed('page keys', problem)
    }
    return isSaved
  }

  /** Ends keys in memory whatever the disk says, so none opens the door again while the service runs. Answers whether the disk has it too: else they count again after a restart. */
  function endAllBut(next: Kept[]): boolean {
    if (next.length === keys.length && isSaved) return true
    keys = next
    return save()
  }

  return {
    any: () => keys.some(isLive),
    has: id => live().some(({ hash }) => hash === id),
    make(at) {
      const key = randomBytes(32).toString('base64url')
      const made = { hash: hashOf(key), madeAt: now(), usedAt: now() }
      const newest = live().sort((a, b) => b.usedAt - a.usedAt).slice(0, MAX_PAGE_KEYS - 1)
      write([...newest, made], at)
      return { key, id: made.hash }
    },
    find(key) {
      if (!KEY.test(key)) return undefined
      const id = hashOf(key)
      return live().some(({ hash }) => hash === id) ? id : undefined
    },
    used(id, isSignIn = false) {
      const found = keys.find(({ hash }) => hash === id)
      if (!found || (!isSignIn && now() - found.usedAt < DAY_MS)) return
      found.usedAt = now()
      save()
    },
    end: id => endAllBut(keys.filter(({ hash }) => hash !== id)),
    clear: () => endAllBut([]),
    settle: () => isSaved || save(),
    endIfMoved(at) {
      if (keys.length === 0 || at === port) return false
      endAllBut([])
      return true
    },
  }
}
