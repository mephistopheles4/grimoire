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

const turnOf = (given: Message) => object(given[TURN])
const idsOf = (given: Message) => [given.threadId, given.sessionId, turnOf(given).thread_id, turnOf(given).session_id].map(fold)

/**
 * Who makes a call, by its request's `_meta` alone: the model of a chat, a helper agent of one, or
 * the panel's page in one. Any other form is nobody's. Only the page's has a `thread_id` beside the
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
 * The lead that a call of one tool acts for. The panel's tools take its page alone, and
 * `open_brigade` takes the model's call too. It also answers one that names no chat, with a fixed line.
 * A helper agent is refused, so that it never passes for its chat. `isOfMember` says whether a
 * session is a member's: such a chat can come back with no member's id, when the owner opens it
 * in the app, and neither it nor a fork of it may lead then.
 */
export function leadOfTool(tool: string | undefined, meta: unknown, isOfMember: (session: string) => boolean): { lead?: string } | { refused: string } {
  const given = object(meta)
  if ([...idsOf(given), fold(turnOf(given).forked_from_thread_id)].some(id => id !== undefined && isOfMember(id))) return { refused: REFUSALS.codexMember }
  const from = formOf(given)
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
