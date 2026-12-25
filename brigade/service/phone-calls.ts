// The Brigade mod's calls for phone access (docs/spec/incantation/03-modules.md): the
// switch, the list of joined phones, Disconnect and **This is me**. Only a Claude Code session's own
// mod may make them; the mod lets them through only when the owner typed them, at this computer or over Remote Control.
// The service takes `on`, `link`, `renew`, `erase` and This is me only with the mod's proof (incantation S3.3),
// which the pane's key makes (./pane-keys.ts). The others only shut the room or take access away.

import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { phoneFile } from '../mic-view.ts'
import type { Answer, Args, Caller } from './members.ts'
import type { PaneKeys } from './pane-keys.ts'
import type { PhoneAccess, PhoneStatus } from './room-door.ts'
import { refusalOf } from './seats.ts'
import { nextOf, PANE_KEY_REFUSALS, PANEL_REFUSALS, REFUSALS } from './words.ts'

/** What the mod may ask, as `engine.phone`. */
export type PhoneInput = { on?: object; link?: object; off?: object; renew?: object; erase?: object; status?: object; disconnect?: { id: string }; mark?: { id: string; mine: boolean }; proof?: { nonce: string; mac: string } }

export type PhoneCalls = { call(who: Caller, engine: Args, meta: unknown): Promise<Answer> }

const ID = /^[0-9a-f-]{36}$/

export function openPhoneCalls(access: PhoneAccess, proves: PaneKeys['provesPhone'], failed: (what: string, problem: unknown) => void): PhoneCalls {
  async function answer(who: Caller, asked: PhoneInput): Promise<PhoneStatus | { refused: string; next?: string }> {
    // Another process hosts the phone room: each command is refused, with its next step (docs/spec/incantation/03-modules.md).
    const elsewhere = access.elsewhere()
    if (elsewhere) return { refused: elsewhere }
    const unproven = { refused: PANE_KEY_REFUSALS.phone, next: nextOf(PANE_KEY_REFUSALS.phone) }
    if (asked.on) return proves(who, asked.proof, 'on') ? access.on() : unproven
    if (asked.link) return proves(who, asked.proof, 'link') ? access.link() : unproven
    if (asked.off) return access.off()
    if (asked.renew) return proves(who, asked.proof, 'renew') ? access.renew() : unproven
    if (asked.erase) return proves(who, asked.proof, 'erase') ? access.erase() : unproven
    if (asked.disconnect && typeof asked.disconnect.id === 'string' && ID.test(asked.disconnect.id)) {
      access.disconnect(asked.disconnect.id)
      return access.status()
    }
    if (asked.mark && typeof asked.mark.id === 'string' && ID.test(asked.mark.id) && typeof asked.mark.mine === 'boolean') {
      if (asked.mark.mine && !proves(who, asked.proof, 'me', asked.mark.id)) return unproven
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
        return { text: JSON.stringify(await answer(who, (engine.phone ?? {}) as PhoneInput)) }
      } catch (problem) {
        failed('phone', problem)
        return { refused: REFUSALS.service }
      }
    },
  }
}

/**
 * The names people read for the joined phones: a phone marked **This is me** goes by the owner's display name, when one
 * is set, with `host`, which the popup draws as `(host)`, a mark no name can hold (S6.8.3).
 */
export const shownPhones = (status: PhoneStatus, owner: string | undefined): { person: string; phone: string; host?: true }[] =>
  status.phones.map(({ person, phone, mine }) => (mine && owner ? { person: owner, phone, host: true } : { person, phone }))

/** run/network (S4.6): the address while something listens, no address while nothing does, and no file while the switch is off. Written whole by a rename. */
export function writePhoneFile(home: string, status: PhoneStatus | undefined): void {
  const path = phoneFile(home)
  if (!status?.isOn) {
    rmSync(path, { force: true })
    return
  }
  mkdirSync(dirname(path), { recursive: true })
  const temp = `${path}.${process.pid}.tmp`
  writeFileSync(temp, JSON.stringify(status.link ? { link: status.link } : {}))
  renameSync(temp, path)
}
