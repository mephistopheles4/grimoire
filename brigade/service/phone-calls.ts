// The Brigade mod's calls for phone access (docs/spec/0034-incantation-from-a-phone.md, S4.1): the
// switch, the list of joined phones, Disconnect and **This is me**. Only a Claude Code session's own
// mod may make them; the mod lets them through only when the owner typed them at this computer.

import type { Answer, Args, Caller } from './members.ts'
import type { PhoneAccess, PhoneStatus } from './phone.ts'
import { refusalOf } from './seats.ts'
import { PANEL_REFUSALS, REFUSALS } from './words.ts'

/** What the mod may ask, as `engine.phone`. */
export type PhoneInput = { on?: object; off?: object; renew?: object; erase?: object; status?: object; disconnect?: { id: string }; mark?: { id: string; mine: boolean } }

export type PhoneCalls = { call(who: Caller, engine: Args, meta: unknown): Promise<Answer> }

const ID = /^[0-9a-f-]{36}$/

export function openPhoneCalls(access: PhoneAccess, failed: (what: string, problem: unknown) => void): PhoneCalls {
  async function answer(asked: PhoneInput): Promise<PhoneStatus | { refused: string }> {
    if (asked.on) return access.on()
    if (asked.off) return access.off()
    if (asked.renew) return access.renew()
    if (asked.erase) return access.erase()
    if (asked.disconnect && typeof asked.disconnect.id === 'string' && ID.test(asked.disconnect.id)) {
      access.disconnect(asked.disconnect.id)
      return access.status()
    }
    if (asked.mark && typeof asked.mark.id === 'string' && ID.test(asked.mark.id) && typeof asked.mark.mine === 'boolean') {
      access.mark(asked.mark.id, asked.mark.mine)
      return access.status()
    }
    if (asked.status) return access.status()
    return { refused: PANEL_REFUSALS.input }
  }

  return {
    async call(who, engine, meta) {
      const why = refusalOf(who, engine, meta)
      if (why) return { refused: why }
      try {
        return { text: JSON.stringify(await answer((engine.phone ?? {}) as PhoneInput)) }
      } catch (problem) {
        failed('phone', problem)
        return { refused: REFUSALS.service }
      }
    },
  }
}
