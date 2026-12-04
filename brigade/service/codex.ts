// Whose call a Codex client makes (docs/spec/0022-brigade-panel-codex.md, S4): the model's in a
// chat, or that of the Brigade panel's page there. Codex
// promises nothing about the marks it puts on a call, so a call that has not all of them in
// the one known form acts for nobody.

import { SESSION_ID } from '../roster.ts'
import type { Caller } from './members.ts'
import type { Message } from './wire.ts'
import { REFUSALS } from './words.ts'

const TURN = 'x-codex-turn-metadata'

/**
 * All that a page's call may carry. A key joins this list only once a probe has seen it on a page's calls
 * and on no model's. `sessionId`, `callId` and the turn metadata never do.
 */
const PAGE_KEYS = ['thread_id', 'threadId', 'progressToken']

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

/** What names a chat as the lead in place of a call's own `_meta`, for what its page asks for. */
export const metaOfChat = (lead: string) => ({ threadId: lead, sessionId: lead, [TURN]: { thread_id: lead, session_id: lead, thread_source: 'user' } })

/** The chat whose page makes a call. The page's mark is there, each of the model's is missing, and so is every key that is not known. */
function pageOf(meta: unknown, isOfMember: (session: string) => boolean): { lead: string } | { refused: string } {
  const given = object(meta)
  const lead = fold(given.threadId)
  if (lead === undefined || !SESSION_ID.test(lead) || fold(given.thread_id) !== lead || Object.keys(given).some(key => !PAGE_KEYS.includes(key))) {
    const from = chatOf(meta, isOfMember)
    return 'refused' in from ? from : { refused: REFUSALS.codexForm }
  }
  return isOfMember(lead) ? { refused: REFUSALS.codexMember } : { lead }
}

/**
 * The lead that a call of one tool acts for. The panel's tools take its page alone, and
 * `open_brigade` takes the model's call too. It also answers one that names no chat, with a fixed line.
 */
export function leadOfTool(tool: string | undefined, meta: unknown, isOfMember: (session: string) => boolean): { lead?: string } | { refused: string } {
  if (tool?.startsWith('panel_')) return pageOf(meta, isOfMember)
  const from = chatOf(meta, isOfMember)
  if (tool !== 'open_brigade' || 'lead' in from || from.refused === REFUSALS.codexMember) return from
  const page = pageOf(meta, isOfMember)
  return 'lead' in page || page.refused === REFUSALS.codexMember ? page : {}
}
