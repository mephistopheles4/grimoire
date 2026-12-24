// The lead's stop_background_session tool: its words, the call, its hook and its offer.

import { atom, read } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'
// @ts-ignore TS5097: Node needs the extension.
import { memberOf } from '../dispatch.ts'
// @ts-ignore TS5097: Node needs the extension.
import { isMemberId, oneLine, rulesAllowTool } from '../roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import { NOT_CONNECTED } from '../service-client.ts'
// @ts-ignore TS5097: Node needs the extension.
import { engineAnswer } from '../start-run.ts'
// @ts-ignore TS5097: Node needs the extension.
import { ENVELOPE as STOP_ENVELOPE } from '../stop.ts'
// @ts-ignore TS5097: Node needs the extension.
import { hostTold } from './host.ts'
// @ts-ignore TS5097: Node needs the extension.
import { offered } from './level.ts'
// @ts-ignore TS5097: Node needs the extension.
import { members, membersUnread } from './reads.ts'
import {
  AGAIN_NEXT, OFFER_NEXT, OFFER_RULE, RULES_NEXT, RULES_RULE, SUBAGENT_NEXT, TELL_OWNER_NEXT, field,
// @ts-ignore TS5097: Node needs the extension.
} from './words.ts'
// @ts-ignore TS5097: Node needs the extension.
import { leads } from '../register.tsx'

const roster = atom({ plugin: 'grimoire', key: 'roster' } as const, { cards: [], todos: [] })

// --- the stop tool (issue 516; ADR 0016) -------------------------------------------
//
// Cleanup is the owner's words in the lead's chat. Brigade keeps no window,
// binding or cleaner, and removes nothing. The tool's guards are read_autonomy's:
// no subagent, every verdict set_roster refuses, and offered by this module since
// its last reload. Past them it stops the card's member through the Brigade
// service's `stop`, by the member's id and not a job id
// (brigade-service C24). A member started before the
// move is stopped the same way: the service ends it as `claude stop` does, by the
// job id it kept.

export const STOP_TOOL = 'stop_background_session'
export const STOP_NAME = 'mcp__grimoire__stop_background_session'
export const STOP_DESCRIPTION =
  "Takes one card's title and stops that card's member through the Brigade service, which cancels its turn and ends its program. It works with the Brigade pane open or closed, removes nothing, and its refusal names the rule that failed. A member started before Claude Code members moved to ACP is stopped the same way."
export const STOP_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title'],
  properties: { title: field(80) },
}
export const refuseStop = (rule: string, next: string) => ({ deny: `stop_background_session refused: ${rule}. Nothing was stopped.\nNEXT: ${next}` })
/** A card with a background session's job id and no member of the service: the job id is the card's, which the lead writes, so nothing runs on it. */
const BG_ONLY = "member: this card names a background session that no member of the Brigade service holds, and the service stops only by a job id it kept"
const BG_ONLY_NEXT = 'Ask the owner to stop it with claude stop.'
/** The service ended, failed or was cut off before it answered, so the member may have stopped. */
const STOP_UNKNOWN = {
  deny: 'stop_background_session refused: error: the Brigade service did not answer, so it may or may not have stopped. Nothing else was done.\nNEXT: Look at its card in the Brigade pane, and tell the owner when it still runs.',
}

// The background stop: the model's own call on the main loop. No output or error text of anything is shown.
export async function stopBackground($: EngineInterface, e: Record<string, unknown>) {
  if (e.agentId !== undefined) return refuseStop("subagent: only the lead session's own turns stop a session", SUBAGENT_NEXT)
  // The engine's keys as the stop rules list them, `requestMeta` included.
  const input = Object.fromEntries(Object.entries(e).filter(([k]) => !STOP_ENVELOPE.includes(k)))
  if (!rulesAllowTool(await $.tool.check({ tool: STOP_NAME, input }))) return refuseStop(RULES_RULE, RULES_NEXT)
  if (!(await offered($))) return refuseStop(OFFER_RULE, OFFER_NEXT)
  leads($)
  const { title } = input
  if (Object.keys(input).some(k => k !== 'title') || typeof title !== 'string') return refuseStop('shape: send `title`, one card title', 'Call again with `title` alone.')
  const card = (await read($, roster)).cards.find(c => c.title === oneLine(title, 80))
  if (card === undefined) return refuseStop('title: no roster card has this title', 'Call again with the title of a card as the roster shows it.')
  // A poll that could not read every record may have missed this card's member.
  if (membersUnread) return refuseStop("records: the Brigade service's records were not read yet", 'Call again in a moment.')
  // The member as the pane's last poll read its record: by the member id or older job id the card's bgId holds, else by its title.
  const member = memberOf(card, members, await $.clock.now())
  // A card that names a background session by a job id alone has no member the service knows: the service stops only by a job id it kept.
  // A member id in bgId (GRIM-298) is not a job id: with no record it has no member, as below.
  if (member === undefined && card.bgId !== undefined && !isMemberId(card.bgId)) return refuseStop(BG_ONLY, BG_ONLY_NEXT)
  if (member === undefined) return refuseStop('member: no member of the Brigade service is on this card', "Call again with the title of a member's card, or tell the owner.")
  // Nothing is asked of the service while the host can't be told, as for the start.
  if (!(await hostTold($))) return refuseStop('host: the host could not be told, so nothing is stopped', AGAIN_NEXT)
  const server = await $.mcp.connect('brigade').catch(() => undefined)
  if (server === undefined || !server.isConnected) return refuseStop(NOT_CONNECTED.refused, NOT_CONNECTED.next)
  const answer = await Promise.resolve($.mcp.call(server.server, 'stop', { member: member.id })).catch(() => undefined)
  const text = (answer?.content as { text?: unknown }[] | undefined)?.[0]?.text
  if (answer === undefined || typeof text !== 'string') return { ...STOP_UNKNOWN }
  if (answer.isError !== true) return { result: oneLine(text, 200) }
  const refused = engineAnswer(answer)
  if (refused === undefined || !('refused' in refused)) return { ...STOP_UNKNOWN }
  return refuseStop(refused.refused, refused.next ?? TELL_OWNER_NEXT)
}

// Offers stop_background_session to this session.
export async function offerStopTool($: EngineInterface) {
  await $.tool.register({ name: STOP_TOOL, description: STOP_DESCRIPTION, inputSchema: STOP_SCHEMA })
}

export function registerStopTool(on: Parameters<Register>[0]) {
  // stop_background_session, answered here and nowhere beneath.
  on('tool.call', { tool: STOP_NAME }, async ($, e, next) => {
    try {
      return await stopBackground($, e as unknown as Record<string, unknown>)
    } catch {
      return refuseStop('error: the tool failed', AGAIN_NEXT)
    }
  }).catch(() => ({ deny: 'stop_background_session refused: error: the tool failed or ran out of time. It may or may not have stopped.\nNEXT: Tell the owner.' }))
}
