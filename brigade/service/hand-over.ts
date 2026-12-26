// The hand-over file (GRIM-559 D4; docs/spec/brigade-service/03-modules.md): what one service hands the next across a
// confirmed restart, toward a copy that reads it. It holds the members to resume, by id; the lead each is filed under;
// whether its lead paused it; the registered oracle; and the waiting messages of the leads' and the members' inboxes, each with a closed sender kind.
// The owner's held messages and a member's unread output cross only as marks into the member's own messages record.
// No key, secret, nonce, token or owner's-list entry is ever in it.
//
// The next service takes it by rename before any member resumes, reads it once and deletes it, and trusts nothing in
// it: the shape is strict, and members.ts rebuilds every first line from the sender kind.

import { readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { count, each, shape } from './files.ts'
import { NOT_RESUMED } from './words.ts'

/** The shape this copy writes and reads. A reader that does not know a file's shape deletes it unused. */
export const HAND_OVER_SHAPE = 1
/** How long a file counts after the service that wrote it ended. */
export const HAND_OVER_MS = 10 * 60 * 1000
/**
 * The longest carried text: a send takes at most `MAX_READ` (20000) characters, and the service quotes each line of it
 * that starts as the owner's, which may lengthen it.
 */
export const MAX_CARRIED_TEXT = 40000
/** The largest number a carried entry may have. */
export const MAX_CARRIED_N = 2 ** 52
const MAX_FILE_BYTES = 32 * 1024 * 1024
/** The longest list the file may hold: a longer one fails the whole file. */
export const MAX_ITEMS = 1000
const MAX_KEY = 1000

/** A message in a lead's inbox. `from` is the sending member's id, or the sending lead's (the oracle's included); '' for a lead the service has no id of. */
export type CarriedLeadEntry = { n: number; kind: 'member' | 'lead'; from: string; text: string }
/** A lead's inbox. `refused` and `oracleDropped` are GRIM-558's counts: the sends refused since the lead was last shown them, and the oracle messages its room dropped. */
export type CarriedLead = { id: string; entries: CarriedLeadEntry[]; refused: number; oracleDropped: number; news?: CarriedNews[] }
/**
 * News of lost messages that a lead has not taken yet, by ids and a count alone: the next service writes the words, so
 * the file never speaks as the service. `lost`: how many messages held for that member never arrived. `crash`: the
 * members that were live, or held messages, at a crash.
 */
/** `copied`: a lead that took over has a copy of it already (GRIM-770). */
export type CarriedNews = { kind: 'lost'; member: string; count: number; copied?: true; unsure?: true } | { kind: 'crash'; members: string[] }
/** A message held for a member, in order. The owner's is a mark: its entry's number in the member's messages record, and its text's SHA-256. */
export type CarriedHeld =
  /** `from`: the lead that sent it, when another has taken the member over since. */
  | { kind: 'lead'; from?: string; text: string; urgent?: true }
  /** `from`: the sending lead's Brigade id, so it can be told if the message is lost. */
  | { kind: 'otherLead'; from?: string; text: string; urgent?: true }
  | { kind: 'peer'; from: string; text: string; urgent?: true }
  | { kind: 'owner'; entry: number; digest: string; urgent?: true }
/** Where a member's unread output begins in its messages record, and the SHA-256 of that output. */
export type UnreadMark = { entry: number; offset: number; digest: string; isCut: boolean }
/** `paused`: its lead had paused it, so it resumes paused (brigade-service C22). */
export type CarriedMember = { id: string; lead: string; held: CarriedHeld[]; unread?: UnreadMark; paused?: true }
export type HandOver = { shape: typeof HAND_OVER_SHAPE; at: number; oracle?: string; members: CarriedMember[]; leads: CarriedLead[] }

/** Why a file could not be used, in a fixed word, with its shape number when it gave one. Never any of its text. */
export type Unusable = { unusable: 'stale' | 'unknown' | 'shape' | 'unreadable'; shape?: number; ids?: string[] }

type Rule = (value: unknown) => boolean
const id: Rule = v => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v)
const text: Rule = v => typeof v === 'string' && v.length <= MAX_CARRIED_TEXT
const digest: Rule = v => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v)
const positive: Rule = v => count(v) && (v as number) > 0
const urgent: Rule = v => v === true
const few = (rule: Rule): Rule => v => Array.isArray(v) && v.length <= MAX_ITEMS && each(rule)(v)
const either = (...rules: Rule[]): Rule => v => rules.some(rule => rule(v))
const kind = (...kinds: string[]): Rule => v => kinds.includes(v as string)

const isEntry = shape({ n: v => positive(v) && (v as number) <= MAX_CARRIED_N, kind: kind('member', 'lead'), from: v => v === '' || id(v), text })
const isNews = either(shape({ kind: kind('lost'), member: id, count: positive, 'copied?': v => v === true, 'unsure?': v => v === true }), shape({ kind: kind('crash'), members: few(id) }))
const isLead = shape({ id, entries: few(isEntry), refused: count, oracleDropped: count, 'news?': few(isNews) })
const isHeld = either(
  shape({ kind: kind('lead'), 'from?': id, text, 'urgent?': urgent }),
  shape({ kind: kind('otherLead'), 'from?': id, text, 'urgent?': urgent }),
  shape({ kind: kind('peer'), from: id, text, 'urgent?': urgent }),
  shape({ kind: kind('owner'), entry: positive, digest, 'urgent?': urgent }),
)
/** Also what terminals.json keeps of a member that the owner has in a terminal (./terminal.ts). */
export const isCarriedMember = shape({
  id,
  lead: v => typeof v === 'string' && v !== '' && v.length <= MAX_KEY,
  held: few(isHeld),
  'unread?': shape({ entry: positive, offset: count, digest, isCut: v => typeof v === 'boolean' }),
  'paused?': v => v === true,
})
const isHandOver = shape({ shape: v => v === HAND_OVER_SHAPE, at: count, 'oracle?': id, members: few(isCarriedMember), leads: few(isLead) })

/** Each id once, and each number once in a lead's inbox. */
const isOnce = (handOver: HandOver): boolean =>
  new Set(handOver.members.map(m => m.id)).size === handOver.members.length &&
  new Set(handOver.leads.map(l => l.id)).size === handOver.leads.length &&
  handOver.leads.every(({ entries }) => new Set(entries.map(e => e.n)).size === entries.length)

/**
 * What a service would lose if it ended now, for the next one to tell of (brigade-service C190): the members whose held
 * messages no live record shows, those that news on its way to a busy sender is about, and the news each lead has not
 * taken. `notResumed` is why a restart did not bring a member back, which a restart needs too (C193): `untold` until its
 * lead has heard, and which of the two notes that is. Ids, counts and fixed words alone, never a message.
 */
export type NotResumed = { id: string; why: keyof typeof NOT_RESUMED; untold?: 'notResumed' | 'notCarried' }
/** `messages`: some waited in a lead's inbox (GRIM-771). */
export type Holding = { members: string[]; messages?: true; leads: { id: string; news: CarriedNews[] }[]; notResumed?: NotResumed[] }
const isHolding = shape({ members: few(id), 'messages?': v => v === true, leads: few(shape({ id, news: few(isNews) })), 'notResumed?': few(shape({ id, why: kind(...Object.keys(NOT_RESUMED)), 'untold?': kind('notResumed', 'notCarried') })) })
const holdingOf = (folder: string) => join(folder, 'holding.json')

/** Writes that file, or removes it when there is nothing to tell. Throws when it cannot. */
export function writeHolding(folder: string, holding: Holding): void {
  if (holding.messages || holding.members.length + holding.leads.length + (holding.notResumed?.length ?? 0) > 0) writeFileSync(holdingOf(folder), JSON.stringify(holding))
  else rmSync(holdingOf(folder), { force: true })
}

/** Reads what an earlier service left there, or nothing. One that is missing, damaged or of another shape answers nothing. */
export function readHolding(folder: string): Holding | undefined {
  try {
    if (statSync(holdingOf(folder)).size > MAX_FILE_BYTES) return undefined
    const kept: unknown = JSON.parse(readFileSync(holdingOf(folder), 'utf8'))
    return isHolding(kept) ? (kept as Holding) : undefined
  } catch {
    return undefined
  }
}

const fileOf = (folder: string) => join(folder, 'hand-over.json')
const takenOf = (folder: string) => join(folder, 'hand-over.taken.json')

/** Writes the file, whole or not at all. Whether it was written. */
export function writeHandOver(folder: string, handOver: HandOver): boolean {
  const writing = join(folder, 'hand-over.writing.json')
  try {
    writeFileSync(writing, JSON.stringify(handOver))
    renameSync(writing, fileOf(folder))
    return true
  } catch {
    rmSync(writing, { force: true })
    return false
  }
}

/**
 * Takes the file an earlier service left, by rename, reads it once and deletes it, whatever it held. A taken copy an
 * earlier run left is deleted unread. Answers nothing when there is no file.
 */
export function takeHandOver(folder: string, now = Date.now()): { handOver: HandOver } | Unusable | undefined {
  const taken = takenOf(folder)
  rmSync(taken, { force: true })
  try {
    renameSync(fileOf(folder), taken)
  } catch {
    return undefined
  }
  try {
    return read(taken, now)
  } finally {
    rmSync(taken, { force: true })
  }
}

function read(taken: string, now: number): { handOver: HandOver } | Unusable {
  let kept: unknown
  try {
    if (statSync(taken).size > MAX_FILE_BYTES) return { unusable: 'shape' }
    kept = JSON.parse(readFileSync(taken, 'utf8'))
  } catch {
    // The error's text may quote the file's: none of it goes anywhere.
    return { unusable: 'unreadable' }
  }
  const given = typeof kept === 'object' && kept !== null ? (kept as { shape?: unknown }).shape : undefined
  // The member ids an unusable file names, so each can be listed with why it did not resume (GRIM-559 C7). Ids alone.
  const listed = (kept as { members?: unknown } | null)?.members
  const ids = Array.isArray(listed) ? listed.slice(0, MAX_ITEMS).flatMap(one => (id(one?.id) ? [one.id as string] : [])) : []
  const number = { ...(Number.isSafeInteger(given) ? { shape: given as number } : {}), ...(ids.length > 0 ? { ids } : {}) }
  if (given !== HAND_OVER_SHAPE) return { unusable: 'unknown', ...number }
  if (!isHandOver(kept) || !isOnce(kept as HandOver)) return { unusable: 'shape', ...number }
  const { at } = kept as HandOver
  if (now - at > HAND_OVER_MS || at > now + 60 * 1000) return { unusable: 'stale', ...number }
  return { handOver: kept as HandOver }
}
