// The service's list of what waits on the owner, which also says how the pane's key stands.

import type { EngineInterface } from 'claude-code'
// @ts-ignore TS5097: Node needs the extension.
import { waitsOf } from '../owner-waits.ts'
// @ts-ignore TS5097: Node needs the extension.
import { keyTagOf } from '../pane-key.ts'
// @ts-ignore TS5097: Node needs the extension.
import { seatForPanel } from './browser.ts'
// @ts-ignore TS5097: Node needs the extension.
import { shared } from './state.ts'
import {
  askPane, askPaneKey, contestKey, keyGoing, keyGone, keyReached, listTurn, paneKey, syncHold, takeKept,
// @ts-ignore TS5097: Node needs the extension.
} from './key.ts'

export const WAITS_MS = 3000

/** Asks for the list, and goes by what it says of the key, the lead's members and the last report. */
export async function pollWaits($: EngineInterface, live: () => boolean) {
  try {
    // An ask that never reached the service is sent again, so the model's chance to ask first does not last the session.
    if (!keyReached) await askPaneKey($)
    const got = await listTurn(() => askPane($, { waiting: true }))
    const list = typeof got === 'string' ? waitsOf(got) : undefined
    if (list === undefined || !live()) return
    // The service holds no key for this connection, which is a new one: the mod asks at once, so no
    // model has it unraced. A reconnect after the service started again renews the key through the
    // lead's shim (brigade-service C30); a connection whose key a model asked first is contested, and renews none.
    // A key whose tag is not the connection's was another connection's: after a restart of the lead's
    // shim a model may have asked first, and the mod's ask then contests it. A run of keyGone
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
    // The person picked this lead in the installed app, which needs a seat for its presses.
    if (list.wantsSeat) void seatForPanel($)
    if (list.own !== undefined) shared.ownMembers = new Set(list.own)
  } catch {
    // The next tick asks again.
  }
}
