// The Brigade mod's calls for phone access (docs/spec/incantation/03-modules.md): the
// switch, the list of joined phones and Disconnect. Only a Claude Code session's own
// mod may make them; the mod lets them through only when the owner typed them, at this computer or over Remote Control.
// The service takes `on`, `link`, `renew` and `erase` only with the mod's proof (incantation S3.3),
// which the pane's key makes (./pane-keys.ts). The others only shut the room or take access away.

import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { phoneFile } from '../mic-view.ts'
import type { Answer, Args, Caller } from './members.ts'
import type { PaneKeys } from './pane-keys.ts'
import { named, UNNAMED } from './phone-own-name.ts'
import type { PhoneAccess, PhoneStatus } from './room-door.ts'
import { refusalOf } from './seats.ts'
import { nextOf, PANE_KEY_REFUSALS, PANEL_REFUSALS, REFUSALS } from './words.ts'

/** What the mod may ask, as `engine.phone`. */
export type PhoneInput = { on?: object; link?: object; off?: object; renew?: object; erase?: object; status?: object; disconnect?: { id: string }; proof?: { nonce: string; mac: string } }

/** The proven answers to `on` and `link`, which hold what a phone joins by. */
export type ShownAnswer = PhoneStatus & { code?: string; away?: NonNullable<PhoneStatus['away']> & { code?: string } }
/** Every other answer: of the way in over Tailscale it holds the state alone. */
export type SaidAnswer = Omit<PhoneStatus, 'away'> & { away?: { state: string } }

export type PhoneCalls = { call(who: Caller, engine: Args, meta: unknown): Promise<Answer> }

const ID = /^[0-9a-f-]{36}$/

export function openPhoneCalls(access: PhoneAccess, proves: PaneKeys['provesPhone'], failed: (what: string, problem: unknown) => void): PhoneCalls {
  /** A notice names the owner's own name only beside the link, which holds it. The mod shows any other answer in the chat too. */
  const said = ({ notices, ownName, away, ...status }: PhoneStatus, isShown = false): SaidAnswer => ({
    ...status,
    ...(away ? { away: { state: away.state } } : {}),
    ...(ownName === undefined ? {} : { ownName: isShown ? ownName : UNNAMED }),
    ...(notices ? { notices: notices.map(notice => named(notice, isShown && ownName !== undefined ? ownName : UNNAMED)) } : {}),
  })

  async function answer(who: Caller, asked: PhoneInput): Promise<ShownAnswer | SaidAnswer | { refused: string; next?: string }> {
    // Another process hosts the phone room: each command is refused, with its next step (docs/spec/incantation/03-modules.md).
    const elsewhere = access.elsewhere()
    if (elsewhere) return { refused: elsewhere }
    const unproven = { refused: PANE_KEY_REFUSALS.phone, next: nextOf(PANE_KEY_REFUSALS.phone) }
    // The code makes the link that joins: it goes only where the mod proved the act.
    const withCode = ({ away, ...status }: PhoneStatus): ShownAnswer => {
      const { away: _, ...shown } = said(status, true)
      const [code, awayCode] = [access.joinCode(), access.joinCode('tailscale')]
      const { state, name, link } = away ?? {}
      return {
        ...shown,
        ...(code === undefined ? {} : { code }),
        ...(state ? { away: { state, ...(link === undefined ? {} : { name, link, ...(awayCode === undefined ? {} : { code: awayCode }) }) } } : {}),
      }
    }
    if (asked.on) return proves(who, asked.proof, 'on') ? withCode(await access.on()) : unproven
    if (asked.link) return proves(who, asked.proof, 'link') ? withCode(access.status()) : unproven
    if (asked.off) return said(await access.off())
    if (asked.renew) return proves(who, asked.proof, 'renew') ? said(await access.renew()) : unproven
    if (asked.erase) return proves(who, asked.proof, 'erase') ? said(await access.erase()) : unproven
    if (asked.disconnect && typeof asked.disconnect.id === 'string' && ID.test(asked.disconnect.id)) {
      access.disconnect(asked.disconnect.id)
      return said(access.status())
    }
    if (asked.status) return said(access.status())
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

/** run/network (S4.6): the address at home while something listens there, else `away` while the way over Tailscale is up, which names it nowhere, else nothing, and no file while the switch is off. Written whole by a rename. */
export function writePhoneFile(home: string, status: PhoneStatus | undefined): void {
  const path = phoneFile(home)
  if (!status?.isOn) {
    rmSync(path, { force: true })
    return
  }
  mkdirSync(dirname(path), { recursive: true })
  const temp = `${path}.${process.pid}.tmp`
  writeFileSync(temp, JSON.stringify(status.link ? { link: status.link } : status.away?.link ? { away: true } : {}))
  renameSync(temp, path)
}
