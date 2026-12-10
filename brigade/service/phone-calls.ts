// The Brigade mod's calls for phone access (docs/spec/incantation/03-modules.md): the
// switch, the list of joined phones, Disconnect and **This is me**. Only a Claude Code session's own
// mod may make them; the mod lets them through only when the owner typed them at this computer.

import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { phoneFile } from '../mic-view.ts'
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
    // Another process hosts the phone room: each command is refused, with its next step (docs/spec/incantation/03-modules.md).
    const elsewhere = access.elsewhere()
    if (elsewhere) return { refused: elsewhere }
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

/**
 * The names people read for the joined phones: a phone marked **This is me** goes by the owner's display name, when one
 * is set, with `host`, which the band and the popup draw as `(host)`, a mark no name can hold (S6.8.3).
 */
export const shownPhones = (status: PhoneStatus, owner: string | undefined): { person: string; phone: string; host?: true }[] =>
  status.phones.map(({ person, phone, mine }) => (mine && owner ? { person: owner, phone, host: true } : { person, phone }))

/** The band's file (S4.6): what `status` says while the switch is on, with names alone, and no file while it is off. Written whole by a rename. */
export function writePhoneBand(home: string, status: PhoneStatus | undefined, owner?: string): void {
  const path = phoneFile(home)
  if (!status?.isOn) {
    rmSync(path, { force: true })
    return
  }
  mkdirSync(dirname(path), { recursive: true })
  const band = {
    ...(status.link ? { link: status.link } : {}),
    ...(status.why ? { why: status.why } : {}),
    ...(status.endsAt !== undefined ? { endsAt: status.endsAt } : {}),
    ...(owner ? { owner } : {}),
    joined: shownPhones(status, owner),
  }
  const temp = `${path}.${process.pid}.tmp`
  writeFileSync(temp, JSON.stringify(band))
  renameSync(temp, path)
}
