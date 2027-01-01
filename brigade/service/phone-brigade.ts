// The Brigade page behind the phone room's door (./room-door.ts; docs/spec/brigade-panel/03-modules.md). The door hands it
// only a call that passed every check, with the joined phone it came from. It says which calls a phone may make and who is
// calling: the page's own answers do the rest, as for the page on this computer.

import { PHONE_APPS } from '../panel/phone-app.ts'
import { presserOf } from './phone-store.ts'
import type { Presser } from './phone-store.ts'
import type { After, DoorRoom, DoorSide, RoomPhone } from './room-door.ts'
import { NEW_LEAD_REFUSAL_NEXTS, NEW_LEAD_REFUSALS, NEXT_LINE, PHONE_BRIGADE_SAYS } from './words.ts'

type Given = { data?: object } | { refused: string }

export type BrigadeRoomOptions = {
  /** The page a phone gets, and its `Content-Security-Policy`. It holds no data. */
  page: { html: string; policy: string }
  /** Answers one call of the page, as for the page on this computer. `caller` is one object for all calls of one phone. */
  answer(body: unknown, caller: object, from: { presser: Presser; signal: AbortSignal; after: After; id: string }): Promise<Given>
}

/** The room's own switch, with its QR code and who joined. */
export const ROOM_TOOL = 'panel_room'
/** Keeps the sign-in of a page in the default browser. No phone and no app's page has it. */
export const KEEP_TOOL = 'panel_keep'
/** All that a phone may call: a new call of the page reaches no phone until it is named here, or in `NOT_ON_A_PHONE`. */
export const PHONE_TOOLS: readonly string[] = [
  'panel_snapshot', 'panel_request_detail', 'panel_member_messages', 'panel_set_autonomy', 'panel_mark_decision', 'panel_toggle_todo', 'panel_answer_request', 'panel_answer_entry', 'panel_answer_rejoin',
  'panel_stop_member', 'panel_take_over', 'panel_open_member', 'panel_send_member', 'panel_open_terminal', 'panel_take_back', 'panel_open_plan', 'panel_dismiss', 'panel_clear_history', 'panel_send_line', 'panel_lead_messages', 'panel_write_lead', 'panel_make_lead', 'panel_lead_folders', 'panel_start_lead', ROOM_TOOL,
]
/** What the page has on this computer alone: two that open something there that a phone opens by itself, or has no use for. */
export const NOT_ON_A_PHONE: readonly string[] = ['panel_popout', 'panel_open_link']

export function openBrigadeRoom({ page, answer }: BrigadeRoomOptions, { failed }: Pick<DoorSide, 'failed'>): DoorRoom {
  /** By phone: what its calls share, and what ends the ones that wait. */
  const callers = new Map<string, { caller: object; cut: AbortController }>()
  /** The calls that have no answer yet, each with its phone. */
  const running = new Map<Promise<object>, string>()

  function end(id: string): void {
    callers.get(id)?.cut.abort()
    callers.delete(id)
  }

  async function call(phone: RoomPhone, body: object, after: After): Promise<object> {
    const { tool } = body as { tool?: unknown }
    if (!PHONE_TOOLS.includes(tool as string)) return { refused: NOT_ON_A_PHONE.includes(tool as string) ? PHONE_BRIGADE_SAYS.here : PHONE_BRIGADE_SAYS.call }
    const own = callers.get(phone.id) ?? { caller: {}, cut: new AbortController() }
    callers.set(phone.id, own)
    const work = answer(body, own.caller, { presser: presserOf(phone), signal: own.cut.signal, after, id: phone.id })
    running.set(work, phone.id)
    try {
      return withoutCommand(await work, tool)
    } catch (problem) {
      failed('phone page call', problem)
      // As the page on this computer has it: nobody can tell what the call did.
      return {}
    } finally {
      running.delete(work)
    }
  }

  const cut = (ids: readonly string[] = [...callers.keys()]) => ids.forEach(end)

  return {
    pages: new Map([['/brigade', () => ({ body: page.html, type: 'text/html; charset=utf-8', policy: page.policy })]]),
    calls: new Map([['/brigade/call', call]]),
    cut,
    // The waiting calls end while their connections still stand, so each page hears at once that the room closed.
    closing: async ids => {
      cut(ids)
      await Promise.allSettled([...running].filter(([, id]) => !ids || ids.includes(id)).map(([work]) => work))
    },
    drop: end,
  }
}

/** Where an app's voice server has the room: its process has no Brigade page, and `/brigade` says so. */
export function openNoBrigadeRoom(): DoorRoom {
  const body = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Brigade</title>${PHONE_APPS.brigade.head}<h1>Voice only</h1><p>${PHONE_BRIGADE_SAYS.voiceOnly}</p><p><a href="/voice">Voice</a></p>`
  return {
    pages: new Map([['/brigade', () => ({ body, type: 'text/html; charset=utf-8', policy: `default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'${PHONE_APPS.brigade.policy}` })]]),
    calls: new Map(),
    cut: () => {},
    drop: () => {},
  }
}

/** With no window opened, the page on this computer shows a command that holds a one-time ticket and paths of this computer. A phone never gets it. */
function withoutCommand(given: Given, tool: unknown): Given {
  if ('refused' in given || !given.data || !('command' in given.data)) return given
  return { refused: tool === 'panel_start_lead' ? `${NEW_LEAD_REFUSALS.noWindow}${NEXT_LINE}${NEW_LEAD_REFUSAL_NEXTS.noWindow}` : PHONE_BRIGADE_SAYS.noWindow }
}
