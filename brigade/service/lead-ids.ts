// A lead's Brigade id (brigade-service C47 to C50). The service mints one at a lead's
// first call and keeps it in `lead-ids.json` in its own folder, so it outlasts a reconnect and a restart. A lead
// is found again by its conversation when its harness gives one, or by `join_as_lead` when it gives none. Each
// record keeps the lead keys it has held, so the members filed under an earlier key come back to it.

import { randomBytes } from 'node:crypto'
import { readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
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
  /** Drops the records unseen for 30 days that no live member names as its lead, then the oldest past 500. */
  prune(isNamed: (record: LeadIdRecord) => boolean): void
}

const FILE = 'lead-ids.json'
const MAX_RECORDS = 500
const MAX_KEYS = 20
const MAX_ALIASES = 20
const MAX_FILE_BYTES = 2_000_000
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

/** The records in the file, or none when it is missing. A file that cannot be read or fails its shape is set aside, with the time in its name. */
function load(path: string, now: () => number, error: (problem: unknown) => void): LeadIdRecord[] {
  const size = statSync(path, { throwIfNoEntry: false })?.size
  if (size === undefined) return []
  try {
    const kept = size <= MAX_FILE_BYTES ? JSON.parse(readFileSync(path, 'utf8')) : undefined
    if (Array.isArray(kept) && kept.length <= MAX_RECORDS && kept.every(isLeadIdRecord)) return kept
    throw new Error('lead-ids.json is not a list of lead records')
  } catch (problem) {
    error(problem)
    try {
      renameSync(path, `${path}.${now()}.bad`)
    } catch (renaming) {
      error(renaming)
    }
    return []
  }
}

export function openLeadIds(folder: string, { now = Date.now, error = (_: unknown) => {} }: { now?: () => number; error?: (problem: unknown) => void } = {}): LeadIds {
  const path = join(folder, FILE)
  const records: LeadIdRecord[] = load(path, now, error)

  function save(): void {
    try {
      writeFileSync(path, JSON.stringify(records))
    } catch (problem) {
      error(problem)
    }
  }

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
    prune(isNamed) {
      const at = now()
      const kept = records.filter(r => at - r.seenAt < UNSEEN_MS || isNamed(r))
      const over = kept.length - MAX_RECORDS
      const dropped = over > 0 ? new Set(kept.filter(r => !isNamed(r)).sort((a, b) => a.seenAt - b.seenAt).slice(0, over)) : new Set()
      const next = kept.filter(r => !dropped.has(r))
      if (next.length === records.length) return
      records.splice(0, records.length, ...next)
      save()
    },
  }
}
