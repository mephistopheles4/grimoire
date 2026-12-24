// A card's quick action, and a line put into the chat as the owner's own words.

import type { EngineInterface } from 'claude-code'
import type { Card } from '../types'
// @ts-ignore TS5097: Node needs the extension.
import { serial } from '../lead-relay.ts'
// @ts-ignore TS5097: Node needs the extension.
import { pressInto, quickPress } from '../quick.ts'
// @ts-ignore TS5097: Node needs the extension.
import { movesOf, quickOf } from './cards.ts'

const SAY_MS = 5000
/** Puts a line the owner pressed for the session `id` into its chat as their own words, also while a turn runs. The engine
 *  answers when the line is in, which is after the tool call that runs, so past SAY_MS it is `waiting`: it still goes in. */
export async function sayAsOwner($: EngineInterface, id: string, text: string): Promise<boolean | 'waiting'> {
  // `wait: false` enters the turn that runs. An engine from before it waits for idle.
  const prompt = { text, asUser: true as const, wait: false }
  // A clear or a resume can come before its turn does: what was pressed was meant for the session before.
  const said = serial(async () => ((await $.session.id()) === id ? $.prompt.submit(prompt) : { drop: 'another session' })).then(
    answer => (answer as { drop?: unknown } | undefined)?.drop === undefined,
    () => false,
  )
  return Promise.race([said, $.clock.sleep(SAY_MS).then(() => 'waiting' as const)])
}

// A card's quick action on Desktop (issue 223). Ask lead sends its line at once, as
// it only asks. Merge and Clean up put one checked line in the lead's prompt box and
// send nothing: the owner reads it and presses Enter. The card is found again
// and its line worked out again (`quickPress`); the box must read blank; the
// line goes in after a space, appended, so a keystroke that landed since the
// read keeps its place. The draft read and the fill's answer are tested for one
// thing each and dropped: the answer's text is never read, kept or shown.
export async function pressQuick($: EngineInterface, surface: unknown, cards: readonly Card[], place: number, slugged: string | undefined, action: string | undefined, digest: string | undefined) {
  const id = await $.session.id()
  await pressInto({
    surface,
    ...(action === 'ask' ? { send: async (line: string) => sayAsOwner($, id, line) } : {}),
    line: async () => quickPress(cards, place, slugged ?? '', action ?? '', digest, quickOf(await movesOf($))),
    read: async () => $.prompt.read(),
    fill: async given => $.prompt.fill(given),
    toast: text => $.ui.toast(text),
  })
}
