// Whose call it is, by the marks an app puts on it: those of Antigravity
// (docs/spec/0020-brigade-panel-antigravity.md, S3) and of Codex
// (docs/spec/0022-brigade-panel-codex.md, S4). The Brigade service and the voice server in
// ../voice both go by this file. Codex promises nothing about its marks, so a call that has
// not all of them in the one known form acts for nobody.

import { SESSION_ID } from '../roster.ts'
import type { Args, Caller } from './members.ts'
import type { Host, Message } from './wire.ts'
import { REFUSALS } from './words.ts'

const CONVERSATION = 'antigravity.google/conversation_id'
const ROOT = 'antigravity.google/root_conversation_id'

/**
 * Which lead makes a call, by its request's `_meta`: the conversation it comes from. A
 * subagent's call names the conversation at its root beside its own, and is refused, so
 * that it never passes for its parent. A client that names no conversation has no lead.
 */
export function conversationOf(meta: unknown): { lead?: string } | { refused: string } {
  const given = (meta ?? {}) as Args
  const fold = (id: unknown) => (typeof id === 'string' ? id.toLowerCase() : undefined)
  const own = fold(given[CONVERSATION])
  const lead = own !== undefined && SESSION_ID.test(own) ? own : undefined
  if (given[ROOT] !== undefined && (lead === undefined || fold(given[ROOT]) !== lead)) return { refused: REFUSALS.subagent }
  return lead === undefined ? {} : { lead }
}

/** What a call for a lead that its request does not name carries in place of that request's `_meta`. */
export const metaOf = (lead: string) => ({ [CONVERSATION]: lead })

/** Whether a call is the model's. One of the panel names its conversation and no root. */
export const isOfModel = (meta: unknown): boolean => ((meta ?? {}) as Args)[ROOT] !== undefined

const TURN = 'x-codex-turn-metadata'

/** Whether a connection's calls are sorted by these rules: one of Codex that is no member's. */
export const isCodexLead = (who: Caller): boolean => who.host === 'codex' && !who.member && !who.isStranger

const object = (value: unknown): Message => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Message) : {})
const fold = (id: unknown) => (typeof id === 'string' ? id.toLowerCase() : undefined)

/**
 * The chat whose model makes a call, by its request's `_meta`: the lead it acts for. A
 * helper agent of a chat is refused, so that it never passes for that chat. `isOfMember` says
 * whether a session is a member's: such a chat can come back with no member's id, when the
 * owner opens it in the app, and it must not lead then.
 */
export function chatOf(meta: unknown, isOfMember: (session: string) => boolean): { lead: string } | { refused: string } {
  const given = object(meta)
  const turn = object(given[TURN])
  const ids = [given.threadId, given.sessionId, turn.thread_id, turn.session_id].map(fold)
  if ([...ids, fold(turn.forked_from_thread_id)].some(id => id !== undefined && isOfMember(id))) return { refused: REFUSALS.codexMember }
  // A call of the app's own page has a `thread_id` beside the turn's, and a model's has none.
  const isMarked = ids.every(id => id !== undefined && SESSION_ID.test(id)) && typeof turn.thread_source === 'string' && !('thread_id' in given)
  if (!isMarked) return { refused: REFUSALS.codexForm }
  const lead = ids[0] as string
  if (ids.some(id => id !== lead) || turn.thread_source !== 'user') return { refused: REFUSALS.subagent }
  if ('parent_thread_id' in turn || 'subagent_kind' in turn) return { refused: REFUSALS.codexForm }
  return { lead }
}

/** Who makes a call: the model of a chat, or a page in it. A helper agent acts for nobody, and neither does a call in no known form. */
export type Sender = { by: 'model' | 'page'; chat: string } | { by: 'helper' | 'nobody' }

/** The keys that a call of a Codex page may have. Any other makes it no page's. */
const PAGE_KEYS = ['thread_id', 'threadId', 'progressToken']

/** Sorts a call by its `_meta` alone. It knows no members: the chat of one that came back without its mark is an ordinary chat here. */
export function senderOf(host: Host, meta: unknown): Sender {
  const given = object(meta)
  if (host === 'antigravity') {
    const [own, root] = [given[CONVERSATION], given[ROOT]].map(fold)
    if (own === undefined || !SESSION_ID.test(own)) return { by: 'nobody' }
    if (!(ROOT in given)) return { by: 'page', chat: own }
    if (root === own) return { by: 'model', chat: own }
    return { by: root !== undefined && SESSION_ID.test(root) ? 'helper' : 'nobody' }
  }
  const from = chatOf(meta, () => false)
  if ('lead' in from) return { by: 'model', chat: from.lead }
  if (from.refused === REFUSALS.subagent) return { by: 'helper' }
  const [own, outer] = [given.threadId, given.thread_id].map(fold)
  const isPage = own !== undefined && SESSION_ID.test(own) && outer === own && Object.keys(given).every(key => PAGE_KEYS.includes(key))
  return isPage ? { by: 'page', chat: own } : { by: 'nobody' }
}
