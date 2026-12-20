// A lead's Brigade id (brigade-service C47 to C50). The service mints one at a lead's
// first call and keeps it in `lead-ids.json` in its own folder, so it outlasts a reconnect and a restart. A lead
// is found again by its conversation when its harness gives one, or by `join_as_lead` when it gives none. Each
// record keeps the lead keys it has held, so the members filed under an earlier key come back to it.

import { randomBytes } from 'node:crypto'
import { readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export type LeadIdRecord = {
  id: string
  position: 'lead'
  name?: string
  /** The conversation id its harness gives in `_meta` (an Antigravity conversation, a Codex thread), when it gives one. */
  conversation?: string
  /** The lead keys it has held, the newest last: the key members are filed under. */
  keys: string[]
  /** The ids merged into it by `join_as_lead` (GRIM-539), the newest last: a send to one reaches this lead. */
  aliases?: string[]
  createdAt: number
  seenAt: number
}

export type LeadIds = {
  /** The lead that makes a call under this key, minted at its first call. */
  forCall(key: string, conversation?: string): LeadIdRecord
  /** The record with this id, or with it among its aliases, or undefined. */
  byId(id: string): LeadIdRecord | undefined
  /**
   * Makes the caller under `key` the lead with this id from now on. The record the caller held before is merged
   * into it (GRIM-539): its keys and id come along, so the members filed under either follow. `merged` names that id.
   */
  take(id: string, key: string, conversation?: string): { record: LeadIdRecord; merged?: string } | undefined
  /** Sets the name of a lead. */
  rename(id: string, name: string): void
  /** Every record. */
  all(): readonly LeadIdRecord[]
  /** Drops the records unseen for 30 days that are not named, then the oldest unnamed past 500. */
  prune(): void
}

export type LeadIdsOptions = {
  now?: () => number
  error?: (problem: unknown) => void
  /** The lead keys the saved records of live members are filed under, read before any member is: a record holding one is named at load (GRIM-559 C6). */
  namedKeys?: ReadonlySet<string>
  /** The Brigade ids a hand-over file names, the oracle's and each lead's whose inbox it carries: a record with one as its id or an alias is named at load (GRIM-562). */
  namedIds?: ReadonlySet<string>
  /** Whether a record is named while the service runs: a live member is filed under one of its keys, or it is the registered oracle's. */
  isNamed?: (record: LeadIdRecord) => boolean
}

/** What the log gets when the file is set aside: a fixed word, never the problem's text, which can quote the file (GRIM-559 C6). */
export const LEAD_IDS_SET_ASIDE = 'set aside'

const FILE = 'lead-ids.json'
const MAX_RECORDS = 500
const MAX_KEYS = 20
const MAX_ALIASES = 20
const MAX_FILE_BYTES = 2_000_000
/** A file past the byte limit is still read while it parses, up to this ceiling (GRIM-559 C6). */
const CEILING_BYTES = 10 * MAX_FILE_BYTES
export const UNSEEN_MS = 30 * 24 * 60 * 60 * 1000
/** A record's `seenAt` is written at most this often, so a lead's calls do not each write the file. */
const SEEN_WRITE_MS = 60 * 60 * 1000
const ID = /^[0-9a-f]{32}$/

const isText = (v: unknown, max: number) => typeof v === 'string' && v !== '' && v.length <= max
const isTime = (v: unknown) => Number.isSafeInteger(v) && (v as number) >= 0

function isLeadIdRecord(v: unknown): v is LeadIdRecord {
  if (typeof v !== 'object' || v === null) return false
  const r = v as Record<string, unknown>
  const known = ['id', 'position', 'name', 'conversation', 'keys', 'aliases', 'createdAt', 'seenAt']
  return (
    Object.keys(r).every(k => known.includes(k)) &&
    typeof r.id === 'string' && ID.test(r.id) &&
    r.position === 'lead' &&
    (r.name === undefined || isText(r.name, 64)) &&
    (r.conversation === undefined || isText(r.conversation, 200)) &&
    Array.isArray(r.keys) && r.keys.length <= MAX_KEYS && r.keys.every(k => isText(k, 300)) &&
    (r.aliases === undefined || (Array.isArray(r.aliases) && r.aliases.length <= MAX_ALIASES && r.aliases.every(a => typeof a === 'string' && ID.test(a)))) &&
    isTime(r.createdAt) && isTime(r.seenAt)
  )
}

const SET_ASIDE = /^lead-ids\.json\.(\d+)\.bad$/

/** The named records, then the newest of the rest by `seenAt`, up to `max` in all (GRIM-559 C6). Named records win over the cap. */
function newest(records: readonly LeadIdRecord[], isNamed: (record: LeadIdRecord) => boolean, max: number): LeadIdRecord[] {
  const named = new Set(records.filter(isNamed))
  const room = Math.max(0, max - named.size)
  const rest = new Set(records.filter(r => !named.has(r)).sort((a, b) => b.seenAt - a.seenAt).slice(0, room))
  return records.filter(r => named.has(r) || rest.has(r))
}

/** Deletes the set-aside copies of the file older than 30 days, by the time in their names. */
function dropOldSetAside(folder: string, now: () => number, error: (problem: unknown) => void): void {
  try {
    for (const file of readdirSync(folder)) {
      const at = SET_ASIDE.exec(file)?.[1]
      if (at !== undefined && now() - Number(at) > UNSEEN_MS) rmSync(join(folder, file), { force: true })
    }
  } catch (problem) {
    error(problem)
  }
}

/**
 * The records in the file, or none when it is missing. A file past the ceiling, or one that does not parse or fails
 * its shape, is set aside unread, with the time in its name; the log gets a fixed word, never the problem's text.
 */
function load(path: string, now: () => number, error: (problem: unknown) => void): LeadIdRecord[] {
  const size = statSync(path, { throwIfNoEntry: false })?.size
  if (size === undefined) return []
  let kept: unknown
  try {
    kept = size <= CEILING_BYTES ? JSON.parse(readFileSync(path, 'utf8')) : undefined
  } catch {
    kept = undefined
  }
  if (Array.isArray(kept) && kept.every(isLeadIdRecord)) return kept
  error(new Error(LEAD_IDS_SET_ASIDE))
  try {
    renameSync(path, `${path}.${now()}.bad`)
  } catch (renaming) {
    error(renaming)
  }
  return []
}

export function openLeadIds(folder: string, { now = Date.now, error = (_: unknown) => {}, namedKeys = new Set(), namedIds = new Set(), isNamed = () => false }: LeadIdsOptions = {}): LeadIds {
  const path = join(folder, FILE)
  dropOldSetAside(folder, now, error)
  const loaded = load(path, now, error)
  const records: LeadIdRecord[] = newest(loaded, r => r.keys.some(k => namedKeys.has(k)) || namedIds.has(r.id) || (r.aliases ?? []).some(id => namedIds.has(id)), MAX_RECORDS)

  function save(): void {
    try {
      writeFileSync(path, JSON.stringify(records))
    } catch (problem) {
      error(problem)
    }
  }

  if (records.length < loaded.length) save()

  const byId = (id: string) => records.find(r => r.id === id) ?? records.find(r => r.aliases?.includes(id))
  // Only a record's last key is a live caller; its earlier keys only say whose members to bring back.
  const byKey = (key: string) => records.find(r => r.keys.at(-1) === key)

  function hold(record: LeadIdRecord, key: string): boolean {
    for (const other of records) if (other !== record && other.keys.includes(key)) other.keys = other.keys.filter(k => k !== key)
    if (record.keys.at(-1) === key) return false
    record.keys = [...record.keys.filter(k => k !== key), key].slice(-MAX_KEYS)
    return true
  }

  function seen(record: LeadIdRecord, changed: boolean): LeadIdRecord {
    const at = now()
    const due = at - record.seenAt >= SEEN_WRITE_MS
    record.seenAt = at
    if (changed || due) save()
    return record
  }

  return {
    forCall(key, conversation) {
      // A conversation names its lead across connections; a key names it within one.
      const found = (conversation !== undefined ? records.find(r => r.conversation === conversation) : undefined) ?? byKey(key)
      if (found) return seen(found, hold(found, key))
      // A caller whose lead was taken by a newer connection is a new lead; its key leaves the old record.
      for (const other of records) if (other.keys.includes(key)) other.keys = other.keys.filter(k => k !== key)
      const at = now()
      const record: LeadIdRecord = { id: randomBytes(16).toString('hex'), position: 'lead', ...(conversation !== undefined ? { conversation } : {}), keys: [key], createdAt: at, seenAt: at }
      // Room for it comes from the oldest record no one names: the file passes 500 only by named records.
      if (records.length >= MAX_RECORDS) records.splice(0, records.length, ...newest(records, isNamed, MAX_RECORDS - 1))
      records.push(record)
      return seen(record, true)
    },
    byId: id => byId(id),
    take(id, key, conversation) {
      const record = byId(id)
      if (!record) return undefined
      // The record the caller holds now, by its conversation or its live key, is merged into the one it takes.
      const own = (conversation !== undefined ? records.find(r => r.conversation === conversation) : undefined) ?? byKey(key)
      const merged = own !== undefined && own !== record ? own : undefined
      if (merged) {
        record.keys = [...record.keys.filter(k => !merged.keys.includes(k)), ...merged.keys].slice(-MAX_KEYS)
        record.aliases = [...(record.aliases ?? []), ...(merged.aliases ?? []), merged.id].filter(a => a !== record.id).slice(-MAX_ALIASES)
        if (record.name === undefined && merged.name !== undefined) record.name = merged.name
        records.splice(records.indexOf(merged), 1)
      }
      if (conversation !== undefined && record.conversation !== conversation) {
        for (const other of records) if (other.conversation === conversation) delete other.conversation
        record.conversation = conversation
      }
      hold(record, key)
      return { record: seen(record, true), ...(merged ? { merged: merged.id } : {}) }
    },
    rename(id, name) {
      const record = byId(id)
      if (!record || record.name === name) return
      record.name = name
      save()
    },
    all: () => records,
    prune() {
      const at = now()
      const next = newest(records.filter(r => at - r.seenAt < UNSEEN_MS || isNamed(r)), isNamed, MAX_RECORDS)
      if (next.length === records.length) return
      records.splice(0, records.length, ...next)
      save()
    },
  }
}
