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

/**
 * All that a Codex page's call may carry. A key joins this list only once a probe has seen it on a page's calls
 * and on no model's. `sessionId`, `callId` and the turn metadata never do.
 */
const PAGE_KEYS = ['thread_id', 'threadId', 'progressToken']

/** Whether a connection's calls are sorted by these rules: one of Codex that is no member's. */
export const isCodexLead = (who: Caller): boolean => who.host === 'codex' && !who.member && !who.isStranger

const object = (value: unknown): Message => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Message) : {})
const fold = (id: unknown) => (typeof id === 'string' ? id.toLowerCase() : undefined)

const turnOf = (given: Message) => object(given[TURN])
const idsOf = (given: Message) => [given.threadId, given.sessionId, turnOf(given).thread_id, turnOf(given).session_id].map(fold)

/**
 * Who makes a call in Codex, by its request's `_meta` alone: the model of a chat, a helper agent of one, or
 * a page in one. Any other form is nobody's. Only the page's has a `thread_id` beside the
 * turn metadata, and it has nothing that is not known.
 */
function formOf(given: Message): { form: 'chat' | 'helper' | 'page'; lead: string } | { form?: undefined } {
  const turn = turnOf(given)
  const ids = idsOf(given)
  const [lead] = ids
  if (lead === undefined || !SESSION_ID.test(lead)) return {}
  if (fold(given.thread_id) === lead && Object.keys(given).every(key => PAGE_KEYS.includes(key))) return { form: 'page', lead }
  if ('thread_id' in given || !ids.every(id => id !== undefined && SESSION_ID.test(id)) || typeof turn.thread_source !== 'string') return {}
  if (ids.some(id => id !== lead) || turn.thread_source !== 'user') return { form: 'helper', lead }
  return 'parent_thread_id' in turn || 'subagent_kind' in turn ? {} : { form: 'chat', lead }
}

/** What names a chat as the lead in place of a call's own `_meta`, for what its page asks for. */
export const metaOfChat = (lead: string) => ({ threadId: lead, sessionId: lead, [TURN]: { thread_id: lead, session_id: lead, thread_source: 'user' } })

const isOfPanel = (tool: string | undefined) => tool?.startsWith('panel_') === true

/**
 * The lead that a call of one of the Brigade service's tools acts for. The panel's tools take its page alone, and
 * `open_brigade` takes the model's call too. It also answers one that names no chat, with a fixed line.
 * A helper agent is refused, so that it never passes for its chat. The code tools steer no member, so they take any call. `isOfMember` says whether a
 * session is a member's: such a chat can come back with no member's id, when the owner opens it
 * in the app, and neither it nor a fork of it may lead then.
 */
export function leadOfTool(tool: string | undefined, meta: unknown, isOfMember: (session: string) => boolean): { lead?: string } | { refused: string } {
  const given = object(meta)
  const from = formOf(given)
  const isMembers = [...idsOf(given), fold(turnOf(given).forked_from_thread_id)].some(id => id !== undefined && isOfMember(id))
  if (tool?.startsWith('code_')) return from.form === 'chat' && !isMembers ? { lead: from.lead } : {}
  if (isMembers) return { refused: REFUSALS.codexMember }
  if (isOfPanel(tool) ? from.form === 'page' : from.form === 'chat' || (tool === 'open_brigade' && from.form === 'page')) return { lead: from.lead }
  if (tool === 'open_brigade') return {}
  return { refused: from.form === 'helper' ? REFUSALS.subagent : REFUSALS.codexForm }
}

/**
 * What a connection's calls have shown of how the app marks them (S6). The owner's acts pass only once the model's
 * marks were seen (`proven`), and no more once a call came in a form that its tool never has (`changed`).
 */
export type Marks = 'proven' | 'changed'

/** What one call of a tool shows, whoever it is refused for. Nothing, for a helper's call and for a form that the tool bears. */
export function marksOf(tool: string, meta: unknown): Marks | undefined {
  const { form } = formOf(object(meta))
  if (isOfPanel(tool)) return form === 'page' ? undefined : 'changed'
  if (form === 'chat') return 'proven'
  return form === 'helper' || tool === 'open_brigade' ? undefined : 'changed'
}

/** Who makes a call: the model of a chat, or a page in it. A helper agent acts for nobody, and neither does a call in no known form. */
export type Sender = { by: 'model' | 'page'; chat: string } | { by: 'helper' | 'nobody' }

/** Sorts a call by its `_meta` alone, for the voice server. It knows no members: the chat of one that came back without its mark is an ordinary chat here. */
export function senderOf(host: Host, meta: unknown): Sender {
  const given = object(meta)
  if (host === 'codex') {
    const from = formOf(given)
    if (from.form === 'chat') return { by: 'model', chat: from.lead }
    if (from.form === 'page') return { by: 'page', chat: from.lead }
    return { by: from.form ?? 'nobody' }
  }
  const [own, root] = [given[CONVERSATION], given[ROOT]].map(fold)
  if (own === undefined || !SESSION_ID.test(own)) return { by: 'nobody' }
  if (!(ROOT in given)) return { by: 'page', chat: own }
  if (root === own) return { by: 'model', chat: own }
  return { by: root !== undefined && SESSION_ID.test(root) ? 'helper' : 'nobody' }
}
