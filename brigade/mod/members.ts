// Phone access as the owner types it.

import type { Args, EngineInterface, Next } from 'claude-code'
// @ts-ignore TS5097: Node needs the extension.
import { waitsOf } from '../owner-waits.ts'
// @ts-ignore TS5097: Node needs the extension.
import { hmacSha256Hex, keyTagOf, phoneMessage } from '../pane-key.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { Signer } from '../phone-commands.ts'
// @ts-ignore TS5097: Node needs the extension.
import { mayCommand, needsProof, phoneCommand, refusedSays, replyTo } from '../phone-commands.ts'
// @ts-ignore TS5097: Node needs the extension.
import { askPane, askPaneKey, keyGone, listTurn, paneKey, takeKept } from './key.ts'

// The mod's proof for a phone act the owner typed (incantation S3.3): the pane's key over a nonce the service's list
// gives, the act and, for This is me, the phone's id. With no key there is none, and the service refuses the act.
export async function phoneSigner($: EngineInterface): Promise<Signer> {
  const listNow = () => listTurn(async () => {
    const listed = await askPane($, { waiting: true })
    return typeof listed === 'string' ? waitsOf(listed) : undefined
  }).catch(() => undefined)
  try {
    await askPaneKey($)
    let list = await listNow()
    // After a restart of the service the key counts no more until it is renewed (brigade-service C30).
    if (list !== undefined && paneKey !== undefined && (!list.hasKey || list.keyTag !== keyTagOf(paneKey)) && !(await takeKept($, list.keyTag))) {
      await keyGone($)
      list = await listNow()
    }
    const [key, nonce] = [paneKey, list?.phoneNonce]
    if (key === undefined || nonce === undefined) return () => undefined
    return (act, id = '') => ({ nonce, mac: hmacSha256Hex(key, phoneMessage(nonce, act, id)) })
  } catch {
    return () => undefined
  }
}

// `/incantation phone` and `/incantation phones`, which switch phone access at this computer.
// It counts as the owner types it, here or over Remote Control. Its proof takes the pane's key.
export async function phoneTyped($: EngineInterface, e: Args<'command.run'>, next: Next<'command.run'>) {
  const asked = phoneCommand(e.args)
  if (asked === undefined) return next(e)
  if (!mayCommand(e.origin, asked.act)) return { text: refusedSays(e.origin) }
  const sign: Signer = needsProof(asked) ? await phoneSigner($) : () => undefined
  return { text: await replyTo($, asked, sign, e.origin?.kind === 'bridge') }
}
