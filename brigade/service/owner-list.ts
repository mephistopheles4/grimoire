// The owner's list (docs/spec/0033-brigade-permission-policy.md, S5.1): the requests that a lead
// passed to the owner or that nobody answered in time, each already denied, and those the agent
// cancelled (docs/spec/0043-brigade-claude-on-acp.md, S5.5). The service keeps it
// for display and never reads it as an allow. The file is read once, at the service's start; from
// then on the list in memory is the one that counts, so a rewrite of the file changes nothing.
// An entry's input and title, which is part of the input, live in memory alone and never reach the
// file, so after a restart an entry has neither, and no Allow. An entry goes when its member ends.

import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { count, each, shape } from './files.ts'
import type { Files } from './files.ts'

export type Entry = {
  /** The request's id. */
  id: string
  member: string
  name: string
  /** The member's lead, as its record names it. */
  lead: string
  harness: string
  kind: string
  /** Part of the input: in memory alone, so an entry read from the file has an empty one. */
  title: string
  lines: number
  /** The input was cut when held, so nobody can be shown all of it. */
  isCut: boolean
  /** The input as held, in this service's memory alone: an entry read from the file has none. */
  input?: string
  /** The lead's note for the owner. */
  note?: string
  why: Why
  at: number
}

/** Why a request is on the owner's list: the lead passed it, nobody answered it in time, or the agent cancelled it (docs/spec/0043-brigade-claude-on-acp.md, S5.5). */
export type Why = 'passed' | 'timed out' | typeof ELSEWHERE

/** A request the agent stopped waiting on: its turn was cancelled, or it was answered on a Remote Control device. */
export const ELSEWHERE = 'answered elsewhere or cancelled'

export type OwnerList = {
  /** The entries that have not expired, the oldest first. */
  entries(): Entry[]
  add(entry: Entry): void
  /** Takes one entry off the list, and answers it. */
  take(id: string): Entry | undefined
  /** Takes every entry of a member that ended off the list: nothing is left to allow, and nobody to tell. */
  ended(member: string): void
}

export const FILE = 'owner-list.json'
const DAY_MS = 24 * 60 * 60 * 1000
const MAX_OF_MEMBER = 20
const MAX_ALL = 200
const MAX_FILE_BYTES = 64 * 1024 * 1024

const text = (v: unknown) => typeof v === 'string'
const isEntry = shape({
  id: text,
  member: text,
  name: text,
  lead: text,
  harness: text,
  kind: text,
  'title?': text,
  lines: count,
  isCut: v => typeof v === 'boolean',
  'input?': text,
  'note?': text,
  why: v => v === 'passed' || v === 'timed out' || v === ELSEWHERE,
  at: count,
})
const isList = each(isEntry)

export function openOwnerList(folder: string, files: Pick<Files, 'error' | 'noted'>): OwnerList {
  const path = join(folder, FILE)
  let list: Entry[] = []
  try {
    const read = statSync(path).size <= MAX_FILE_BYTES ? JSON.parse(readFileSync(path, 'utf8')) : undefined
    // An entry dated later than now is no entry; the oldest first, whatever order the file has them in.
    // An input or a title in the file is dropped, as no file this service writes holds one.
    if (isList(read)) list = (read as Entry[]).filter(({ at }) => at <= Date.now()).sort((a, b) => a.at - b.at).map(({ input: _, ...rest }) => ({ ...rest, title: '' }))
  } catch {
    // No list yet, or one that cannot be read: it starts empty.
  }

  function write(): void {
    try {
      writeFileSync(path, JSON.stringify(list.map(({ input: _, title: __, ...rest }) => rest)))
    } catch (problem) {
      files.error('owner list', problem)
    }
  }

  function expire(): void {
    const kept = list.filter(({ at }) => at > Date.now() - DAY_MS)
    if (kept.length === list.length) return
    list = kept
    write()
  }

  // What expired while no service ran goes from the file now, and the file is written again with no input or title in it.
  expire()
  write()

  return {
    entries() {
      expire()
      return [...list]
    },
    add(entry) {
      expire()
      list.push(entry)
      const drop = (gone: Entry, why: string) => {
        list = list.filter(one => one !== gone)
        files.noted({ what: why, member: gone.member })
      }
      // The member's own oldest goes first, so one member cannot push out another's.
      const ofMember = list.filter(({ member }) => member === entry.member)
      if (ofMember.length > MAX_OF_MEMBER) drop(ofMember[0], 'owner list: the oldest entry of a member over its limit went')
      while (list.length > MAX_ALL) drop(list[0], 'owner list: the oldest entry over the limit went')
      write()
    },
    take(id) {
      expire()
      const found = list.find(entry => entry.id === id)
      if (!found) return undefined
      list = list.filter(entry => entry !== found)
      write()
      return found
    },
    ended(member) {
      const kept = list.filter(entry => entry.member !== member)
      if (kept.length === list.length) return
      list = kept
      files.noted({ what: 'owner list: the entries of a member that ended went', member })
      write()
    },
  }
}
