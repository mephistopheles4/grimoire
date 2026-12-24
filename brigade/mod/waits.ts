// What waits on the owner: the list, an input shown whole, and a press on it.

import type { EngineInterface } from 'claude-code'
// @ts-ignore TS5097: Node needs the extension.
import { allowOf, noOf, noViewSays, shownOf, signPress, signView, waitsOf } from '../owner-waits.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { Shown, WaitPress, Waiting } from '../owner-waits.ts'
// @ts-ignore TS5097: Node needs the extension.
import { keyTagOf } from '../pane-key.ts'
// @ts-ignore TS5097: Node needs the extension.
import { redraw, shared } from './state.ts'
import {
  askPane, askPaneKey, contestKey, isKeyRefusal, keyGoing, keyGone, keyReached, listTurn, paneKey, syncHold, takeKept,
// @ts-ignore TS5097: Node needs the extension.
} from './key.ts'
// @ts-ignore TS5097: Node needs the extension.
import { placedWithin } from './level.ts'
// @ts-ignore TS5097: Node needs the extension.
import { isCopyOff } from './service.ts'
// @ts-ignore TS5097: Node needs the extension.
import { paneListed } from '../register.tsx'

// --- Waiting on you: what the owner's presses act on (brigade-service C29) ---
//
// While the pane is open the mod lists its members' held requests and owner's-list entries,
// asks for an input only on a press of Show input, and signs each press with an HMAC under the
// pane's key (key.ts, ../owner-waits.ts). No model sees any of it.

export let ownerWaits: Waiting[] = []
export const WAITS_MS = 3000

/** Lists what waits on the owner, and redraws when it changed. */
export async function pollWaits($: EngineInterface, live: () => boolean) {
  try {
    // An ask that never reached the service is sent again, so the model's chance to ask first does not last the session.
    if (!keyReached) await askPaneKey($)
    const got = await listTurn(() => askPane($, { waiting: true }))
    const list = typeof got === 'string' ? waitsOf(got) : undefined
    if (list === undefined || !live()) return
    // The service holds no key for this connection, which is a new one: the pane asks at once, so no
    // model has it unraced. A reconnect after the service started again renews the key through the
    // lead's shim (brigade-service C30); a connection whose key a model asked first is contested, and renews none.
    // A key whose tag is not the connection's was another connection's: after a restart of the lead's
    // shim a model may have asked first, and the pane's ask then contests it. A run of keyGone
    // under way already asks, so the poll leaves the key to it.
    const isOther = list.hasKey && paneKey !== undefined && list.keyTag !== undefined && list.keyTag !== keyTagOf(paneKey)
    if (keyGoing !== undefined) {
      // keyGone is asking; this list may be from before its answer.
    } else if (isOther && (await takeKept($, list.keyTag))) {
      // An earlier load renewed the key after this one took it back (GRIM-523).
    } else if ((!list.hasKey && paneKey !== undefined) || isOther) await keyGone($)
    else if (list.hasKey && paneKey === undefined && !shared.listHadKey) await contestKey($)
    shared.listHadKey = list.hasKey
    // What a reload would take back, when it changed: a seat dropped meanwhile included (GRIM-523).
    await syncHold($)
    // The service dropped what it had of this lead, so the next tick reports it again.
    if (list.hasKey && shared.reported?.digest !== undefined && list.reported !== shared.reported.digest) shared.reported = undefined
    // The next poll of the records goes by this lead's members alone (GRIM-292).
    if (list.own !== undefined) shared.ownMembers = new Set(list.own)
    const before = JSON.stringify(ownerWaits)
    ownerWaits = list.items
    for (const id of [...shared.shownInputs.keys(), ...shared.waitSaid.keys()]) {
      if (!ownerWaits.some(w => w.id === id)) {
        shared.shownInputs.delete(id)
        shared.waitSaid.delete(id)
      }
    }
    if (JSON.stringify(ownerWaits) !== before) await redraw($)
  } catch {
    // The next tick asks again.
  }
}

/** Shows one input whole, with the service's nonce for a press on it. Only the key opens it: the
 *  pane signs the list's nonce for the item, which is used once. */
async function showWait($: EngineInterface, id: string): Promise<Shown | undefined> {
  if (ownerWaits.find(w => w.id === id)?.view === undefined) await pollWaits($, () => true)
  const item = ownerWaits.find(w => w.id === id)
  if (paneKey === undefined || item?.view === undefined) {
    shared.waitSaid.set(id, noViewSays(paneKey === undefined ? (shared.keyLack ?? 'asking') : undefined, isCopyOff()))
    return undefined
  }
  const nonce = item.view
  ownerWaits = ownerWaits.map(w => (w.id === id ? { ...w, view: undefined } : w))
  shared.waitSaid.delete(id)
  const got = await askPane($, { show: { id, nonce, mac: signView(paneKey, nonce, id) } })
  if (typeof got !== 'string') {
    if (got !== undefined) shared.waitSaid.set(id, got.refused)
    if (got !== undefined && isKeyRefusal(got.refused)) await keyGone($)
    return undefined
  }
  const shown = shownOf(got, await $.clock.now())
  if (shown !== undefined) shared.shownInputs.set(id, shown)
  return shown
}

/** A press on an item's button. Allow, Deny, Leave, Admit and Refuse need the pane placed, as a raise of the level does, and each signs the item's input as the service gave it; for Admit and Refuse that is the request's facts. */
export async function pressWait($: EngineInterface, act: WaitPress['act'], id: string) {
  const item = ownerWaits.find(w => w.id === id)
  if (item === undefined) return
  if (act === 'hide') {
    shared.shownInputs.delete(id)
    return redraw($)
  }
  if (act === 'show') {
    await showWait($, id)
    return redraw($)
  }
  if (!(await placedWithin($, async () => (await paneListed($).catch(() => undefined))?.isPlaced === true))) return
  if (act !== 'allow' && act !== noOf[item.is]) return
  // A request to rejoin has its facts drawn already, so its Admit asks for the nonce itself.
  const shown = act === 'allow' && item.is !== 'rejoin' ? shared.shownInputs.get(id) : (shared.shownInputs.get(id) ?? (await showWait($, id)))
  if (act === 'allow' && !allowOf(item, shown, shared.keyLack, isCopyOff()).canAllow) return
  if (item.is === 'rejoin' && paneKey !== undefined && shown?.nonce === undefined) {
    shared.waitSaid.delete(id)
    shared.shownInputs.delete(id)
    shared.waitNote = 'Nothing changed: the Brigade service did not take the press. If the request is still here, press again.'
    return redraw($)
  }
  if (paneKey === undefined || shown?.nonce === undefined) {
    shared.waitNote = 'Nothing changed: this pane holds no key, so the service counts none of its presses.'
    return redraw($)
  }
  const mac = signPress(paneKey, shown.nonce, shown.input, act)
  // The nonce counts once: a press after this one asks for a fresh one.
  shared.shownInputs.set(id, { ...shown, nonce: undefined })
  try {
    const got = await askPane($, { press: { id, decision: act, nonce: shown.nonce, mac } })
    const said = typeof got === 'string' ? (JSON.parse(got) as { said?: unknown }).said : undefined
    shared.waitNote = typeof got === 'object' ? got.refused : typeof said === 'string' ? said : 'The Brigade service did not answer, so nothing may have changed.'
    if (typeof got === 'object' && isKeyRefusal(got.refused)) await keyGone($)
  } catch {
    shared.waitNote = 'The Brigade service did not answer, so nothing may have changed.'
  }
  shared.shownInputs.delete(id)
  await pollWaits($, () => true)
  await redraw($)
}
