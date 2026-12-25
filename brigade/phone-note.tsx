import type { EngineInterface, On, Timer } from 'claude-code'

import {
  homeFrom, phoneFile, phoneLink,
// @ts-ignore TS5097: Node needs the extension.
} from './mic-view.ts'
import {
  relayBound,
// @ts-ignore TS5097: Node needs the extension.
} from './voice-relay.ts'

// The note that multiplayer is on (docs/spec/incantation/03-modules.md, S4.6). The mod draws nothing for
// multiplayer: the Incantation page's popup shows the address and who has joined. It reads run/network,
// which the Brigade service writes, every 2 seconds. When the switch turns on by any route but a command
// typed in this chat, which says so in its own reply, the chat that holds voice gets one note in its
// conversation: the popup's switch is a press on that chat's page.

/** How often the file is read. */
export const PHONE_NOTE_MS = 2000

let timer: Timer | undefined
// Whether a read has been made: the switch that was already on when the mod started is no news.
let hasRead = false
// Whether this `on` has had its note, or needs none: with the file gone the switch is off, and the next one is news.
let isNoted = false
// When a command typed in this chat turned it on.
let typedOnAt = -Infinity
const TYPED_MS = 10_000

/** A command typed in this chat has just turned it on, and its reply says so. */
export function markTypedOn(now: number): void {
  typedOnAt = now
}

/** The conversation's note when multiplayer turns on (S4.6). The file it is drawn from holds no code, so it says where the link is. */
export const ON_NOTE = 'Multiplayer is on. Anyone with the link who can reach this computer can join, and anyone who joins can do everything you can, here and on the Brigade page. The link and its QR code are on the page where it was turned on, and /incantation phone link gives the link here. Type /incantation phone off to stop it.'
let beat = -Infinity
let starting = false

const homeOf = async ($: EngineInterface): Promise<string | undefined> => homeFrom(await $.env.get('USERPROFILE'), await $.env.get('HOME'))

async function readSwitch($: EngineInterface, home: string) {
  let raw = ''
  try {
    raw = String(await $.fs.read(phoneFile(home)))
  } catch (e) {
    // A file that will not read mid-rename changes nothing; one that is gone is off.
    if (!/ENOENT|no such file|not found/i.test(String((e as Error)?.message ?? e))) return
  }
  if (raw === '') isNoted = false
  else if (!hasRead) isNoted = true
  hasRead = true
  // Once for each `on`, when it first listens: a room that closed and listens again, as after a trip, is no news.
  if (isNoted || phoneLink(raw) === undefined) return
  isNoted = true
  if (!relayBound() || Number(await $.clock.now()) - typedOnAt < TYPED_MS) return
  await $.session.append({ message: { type: 'user', content: [{ type: 'text', text: `Brigade (plugin note): ${ON_NOTE}` }] } })
}

// The reads start at the first draw, as the mic band's do, and start again when their beat has gone quiet.
async function begin($: EngineInterface) {
  if (starting) return
  starting = true
  try {
    const now = await $.clock.now()
    if (timer !== undefined && now - beat >= 0 && now - beat <= 2 * PHONE_NOTE_MS) return
    timer?.cancel()
    const home = await homeOf($)
    if (home === undefined) return
    beat = now
    let busy = false
    const tick = () => {
      if (busy) return
      busy = true
      void Promise.resolve($.clock.now())
        .then(t => (beat = t))
        .then(() => readSwitch($, home))
        .catch(() => undefined)
        .finally(() => (busy = false))
    }
    timer = $.clock.every(PHONE_NOTE_MS, tick)
    tick()
  } finally {
    starting = false
  }
}

export function registerPhoneNote(on: On): void {
  // A draw above the prompt only starts the reads; it adds nothing to it.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    await begin($).catch(() => undefined)
    return next(e)
  }).catch(($, e, next) => next(e))
}
