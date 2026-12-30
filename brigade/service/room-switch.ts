// The phone room's popup, as its pages press it (docs/spec/incantation/03-modules.md): one change at a time, for the
// Brigade service's room and for the one that the voice server of Codex or Antigravity hosts.

import { randomBytes } from 'node:crypto'
import type { Multiplayer, RoomChange } from '../voice/browser.ts'
import { named, UNNAMED } from './phone-own-name.ts'
import type { Notice } from './phone-own-name.ts'
import type { After, PhoneAccess, PhoneStatus } from './room-door.ts'

export type RoomPress = {
  /** The page may renew, erase, and set up Tailscale: one in a browser, on this computer or a phone, and not one in an app's frame (GRIM-514). */
  hasControls?: boolean
  /** A phone's: off, renew and erase end the line its answer goes out on, so the answer goes first. */
  after?: After
  /** The store id of the phone that asks, so the list can mark its own row. It goes to no page. */
  phone?: string
}

export type RoomSwitch = (change: RoomChange, press?: RoomPress) => Promise<Multiplayer | { refused: string }>

/** The notices that the Brigade page says with the popup closed. They leave the name out, since the page's answer also goes through the app that shows it. While another host holds the room, this one no longer looks at the files. */
export const pageNotices = ({ notices = [], why }: Pick<PhoneStatus, 'notices' | 'why'>): Notice[] => notices.filter(({ isOnPage }) => isOnPage && why !== 'host').map(notice => named(notice, UNNAMED))

/** The way in over Tailscale, with its code beside its link. An app's frame gets no consent link, no command and no name before the link: they would pass through the app. */
function awayFor(access: PhoneAccess, away: NonNullable<PhoneStatus['away']>, hasControls: boolean): Multiplayer['away'] {
  const code = away.link === undefined ? undefined : access.joinCode('tailscale')
  return away.link === undefined ? (hasControls ? away : { state: away.state }) : { ...away, ...(code ? { code } : {}) }
}

/** `canOpen` false makes a press of on an off: the voice server has no room while voice is off. `steers`: who joins gets the Brigade page. */
export function openRoomSwitch({ access: accessNow, steers, canOpen = () => true }: { access(): PhoneAccess; steers?: true; canOpen?(): boolean }): RoomSwitch {
  /** The popup's handle of each joined phone: random, so no store id reaches a page. */
  const refs = new Map<string, string>()
  const refOf = (id: string): string => refs.get(id) ?? (refs.set(id, randomBytes(8).toString('hex')), refs.get(id) as string)

  return async ({ isOn, owner, remove, renew, erase, away, home }, { hasControls = false, after, phone: asker } = {}) => {
    const access = accessNow()
    // Another process hosts the phone room.
    const elsewhere = access.elsewhere()
    if (elsewhere) return { refused: elsewhere }
    const refused = owner === undefined ? undefined : access.setOwnerName(owner)
    if (refused) return refused
    const removed = remove === undefined ? undefined : [...refs].find(([, ref]) => ref === remove)?.[0]
    if (removed !== undefined) {
      access.disconnect(removed)
      // A phone still listed keeps its handle, for the next Remove.
      if (!access.status().phones.some(({ id }) => id === removed)) refs.delete(removed)
    }
    const controls = hasControls ? { controls: true as const } : {}
    const shown = { ...(steers ? { steers } : {}), ...controls }
    const eraseAll = async () => {
      await access.erase()
      refs.clear()
    }
    const wantsOff = isOn !== undefined && !(isOn && canOpen())
    const act = wantsOff ? access.off : hasControls && renew ? access.renew : hasControls && erase ? eraseAll : undefined
    // The room as it will be, and nothing of who was in it.
    if (after && act) return after(act), { isOn: act === access.renew, ...shown, joined: [] }
    if (hasControls && away !== undefined) {
      const isOwnLine = after !== undefined && away === 'stop' && access.status().phones.some(({ id, way }) => id === asker && way === 'tailscale')
      if (isOwnLine) return after(() => access.away('stop')), { isOn: true, ...shown, joined: [] }
      await access.away(away)
    }
    const opened = hasControls && home ? await access.openHome() : undefined
    // A certificate that could not be made leaves the old one serving, so the page says which it was.
    const old = access.status().sha256
    if (act) await act()
    const status = opened ?? (isOn === undefined || wantsOff ? access.status() : await access.on())
    const name = access.ownerName()
    const code = access.joinCode()
    return {
      isOn: status.isOn,
      ...shown,
      ...(status.oneNetwork ? { oneNetwork: status.oneNetwork } : {}),
      ...(status.link ? { link: status.link } : {}),
      ...(status.link && code ? { code } : {}),
      ...(act === access.renew ? { renewed: status.sha256 !== undefined && status.sha256 !== old } : {}),
      ...(status.why ? { why: status.why } : {}),
      ...(status.ownName ? { hasName: true as const } : {}),
      ...(status.certificate ? { certificate: status.certificate } : {}),
      ...(status.away ? { away: awayFor(access, status.away, hasControls) } : {}),
      ...(status.isHomeWaiting ? { isHomeWaiting: status.isHomeWaiting } : {}),
      ...(status.notices ? { notices: status.notices.map(notice => named(notice, status.ownName ?? '')) } : {}),
      ...(name ? { owner: name } : {}),
      ...(status.isListLost ? { isListLost: true as const } : {}),
      joined: status.phones.map(({ id, person, phone, mark, way, isUnsaved }) => ({ person, phone, ref: refOf(id), mark, ...(way ? { way } : {}), ...(isUnsaved ? { isUnsaved } : {}), ...(id === asker ? { isYours: true as const } : {}) })),
    }
  }
}
