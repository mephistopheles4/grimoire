// Who leads whom (docs/spec/brigade-service/03-modules.md, Leadership): the lead key that a
// dispatch record names its lead by, and the one query for a lead's members. Nothing else makes
// or splits a key. Each key made here is in lower case, so two held keys may be compared as they
// are; `isSameLead` is for one that came from elsewhere. Who may steer a member is ./members.ts's
// own rule.

import { memberOf } from '../dispatch.ts'
import type { DispatchRecord } from './files.ts'

/** A lead's connection, and its conversation's id when its app names one. */
export type LeadParts = { connection: string; conversation?: string }

/** One conversation has one key, however its id is spelled. */
const fold = (text: string) => text.toLowerCase()

/** What a record names a lead by: the connection, then `:` and the conversation's id when there is one. */
export const leadKeyOf = (connection: string, conversation?: string): string => fold(conversation === undefined ? connection : `${connection}:${conversation}`)

export function parseLeadKey(key: string): LeadParts {
  const at = key.indexOf(':')
  return at === -1 ? { connection: fold(key) } : { connection: fold(key.slice(0, at)), conversation: fold(key.slice(at + 1)) }
}

/** Whether two keys name one lead, in whatever case either is spelled. */
export const isSameLead = (a: string, b: string): boolean => fold(a) === fold(b)

/** Whether a key is of this connection, in whichever conversation. */
export const isOnConnection = (key: string, connection: string): boolean => parseLeadKey(key).connection === fold(connection)

type Card = Parameters<typeof memberOf>[0]

/**
 * A lead's members: its own, then those it left behind when its connection ended. A conversation
 * left those that name it on any connection that has gone. A lead without one cannot be told apart
 * from another by its records, so it has only those left behind that one of its `cards` is about.
 */
export function membersOfLead(records: readonly DispatchRecord[], { connection, conversation, cards = [], now }: LeadParts & { cards?: readonly Card[]; now: number }): DispatchRecord[] {
  const key = leadKeyOf(connection, conversation)
  const own = records.filter(({ lead, leadGone }) => !leadGone && isSameLead(lead, key))
  const gone = records.filter(({ leadGone }) => leadGone)
  if (conversation !== undefined) return [...own, ...gone.filter(({ lead }) => parseLeadKey(lead).conversation === fold(conversation))]
  const about = new Set(cards.map(card => memberOf(card, [...own, ...gone], now)?.id))
  return [...own, ...gone.filter(({ id }) => about.has(id))]
}
