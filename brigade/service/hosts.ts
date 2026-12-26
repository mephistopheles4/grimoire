// Whose call it is, by the marks an app puts on it: those of Antigravity
// (docs/spec/brigade-panel/03-modules.md) and of Codex
// (brigade-service C11). The Brigade service and the voice server in
// ../voice both go by this file.

import { pageOf, viewOf } from '../apps.mjs'
import type { App } from '../apps.mjs'
import { SESSION_ID } from '../roster.ts'
import type { Args, Caller } from './members.ts'
import type { Host, Message } from './wire.ts'
import { REFUSALS, SKILL_PAGE_REFUSALS } from './words.ts'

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

const TURN = 'x-codex-turn-metadata'

/** Whether a call is the model's, or a helper agent's. One of a page names its conversation and has none of these. */
export const isOfModel = (meta: unknown): boolean => [ROOT, TURN, 'sessionId', 'callId'].some(mark => ((meta ?? {}) as Args)[mark] !== undefined)

/** Whether a connection's calls are sorted by these rules: one of Codex that is no member's. */
export const isCodexLead = (who: Caller): boolean => who.host === 'codex' && !who.member && !who.isStranger

/**
 * Who made a call in Claude Code, by the start of its tool-use id: a page that the app draws, a mod, or the model. Claude
 * documents none of these, so a call without one is `unknown`, and what a page alone may do wants `page`.
 */
export function madeBy(meta: unknown): 'page' | 'mod' | 'model' | 'unknown' {
  const id = object(meta)['claudecode/toolUseId']
  if (typeof id !== 'string' || !id.startsWith('toolu_')) return 'unknown'
  return id.startsWith('toolu_mcp_call_') ? 'page' : id.startsWith('toolu_plugin_') ? 'mod' : 'model'
}

const object = (value: unknown): Message => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Message) : {})
const fold = (id: unknown) => (typeof id === 'string' ? id.toLowerCase() : undefined)

const turnOf = (given: Message) => object(given[TURN])
const idsOf = (given: Message) => [given.threadId, given.sessionId, turnOf(given).thread_id, turnOf(given).session_id].map(fold)

/**
 * Who makes a call in Codex, by its request's `_meta` alone: the model of a chat, a helper agent of one, or
 * a page in one. A model's call that does not say which of the first two it is, is nobody's.
 */
function formOf(given: Message): { form: 'chat' | 'helper' | 'page'; lead: string } | { form?: undefined; lead?: undefined } {
  const turn = turnOf(given)
  const ids = idsOf(given)
  const [lead] = ids
  if (lead === undefined || !SESSION_ID.test(lead)) return {}
  if (!isOfModel(given)) return { form: 'page', lead }
  if (!ids.every(id => id !== undefined && SESSION_ID.test(id)) || typeof turn.thread_source !== 'string') return {}
  if (ids.some(id => id !== lead) || turn.thread_source !== 'user') return { form: 'helper', lead }
  return 'parent_thread_id' in turn || 'subagent_kind' in turn ? {} : { form: 'chat', lead }
}

/** What names a chat as the lead in place of a call's own `_meta`, for what its page asks for. */
export const metaOfChat = (lead: string) => ({ threadId: lead, sessionId: lead, [TURN]: { thread_id: lead, session_id: lead, thread_source: 'user' } })

/** What names a lead in place of a call's own `_meta`, as the lead's own app would. */
export const metaFor = (host: Host | undefined, lead: string) => (host === 'codex' ? metaOfChat(lead) : metaOf(lead))

const isOfPanel = (tool: string | undefined) => tool?.startsWith('panel_') === true

/**
 * The lead that a call of one of the Brigade service's tools acts for. The panel's tools and `open_brigade` take
 * the chat's model and its page; ./panel.ts keeps the owner's presses to the page. It also answers one that names no chat, with a fixed line.
 * A helper agent is refused, so that it never passes for its chat. The code tools
 * steer no member, so they take any call.
 */
export function leadOfTool(tool: string | undefined, meta: unknown): { lead?: string } | { refused: string } {
  const from = formOf(object(meta))
  if (tool?.startsWith('code_')) return from.form === 'chat' ? { lead: from.lead } : {}
  if (tool === 'skill_page_sync') {
    if (from.form === 'page') return { lead: from.lead }
    if (from.form === 'chat') return { refused: SKILL_PAGE_REFUSALS.modelForbidden }
    return { refused: from.form === 'helper' ? REFUSALS.subagent : REFUSALS.codexForm }
  }
  if (from.form === 'chat' || (from.form === 'page' && (isOfPanel(tool) || tool === 'open_brigade'))) return { lead: from.lead }
  if (tool === 'open_brigade') return {}
  return { refused: from.form === 'helper' ? REFUSALS.subagent : REFUSALS.codexForm }
}

/** The lead that a call of a tool acts for, by the rules of the caller's own app. */
export const leadOfCall = (who: Caller, meta: unknown, tool?: string): { lead?: string } | { refused: string } => (isCodexLead(who) ? leadOfTool(tool, meta) : conversationOf(meta))

/** Who makes a call: the model of a chat, or a page in it. A helper agent acts for nobody, and neither does a call that does not say whose it is. */
export type Sender = { by: 'model' | 'page'; chat: string } | { by: 'helper' | 'nobody' }

/** Sorts a call by its `_meta` alone, for the voice server. */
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

/**
 * Whether an app gets a page: one that must say it draws pages has to have said so. One without a page still has
 * its wakes tracked, so ask `pageOf` for what a chat takes, and this for what it is shown.
 */
export function drawsPage(host: Host | undefined, saysItDraws: boolean | undefined): boolean {
  const page = pageOf(host)
  return page !== undefined && (!page.mustSayItDraws || saysItDraws === true)
}

/** How a page wants to be shown. An app that can dock a page draws the page in the chat, unless the page asks to stand beside the chat. */
export const lookOf = (app: App | undefined) => ({
  ui: { prefersBorder: false, ...(viewOf(app)?.inChat ? { preferredDisplayMode: 'fullscreen' } : {}) },
  ...(pageOf(app)?.docks ? { 'openai/ui': { availableDisplayModes: ['inline', 'fullscreen'], preferredDisplayMode: 'fullscreen' } } : {}),
})

/** The `_meta` of the tool that opens a page: its address, and how the owner opens it by hand from the app's own list, which Claude Code has none of. Codex shows no title of ours, so `title` is Antigravity's alone. */
export const entryOf = (app: App, resourceUri: string, title: string) => ({
  ui: { resourceUri },
  ...(app === 'claude-code' ? {} : app === 'codex' ? { 'openai/ui': { entrypoints: [{ type: 'thread' }] } } : { 'com.google.antigravity/ui': { entrypoints: [{ type: 'aux_pane', title }] } }),
})
