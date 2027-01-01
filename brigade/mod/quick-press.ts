// A card's quick action, and a line put into the chat as the owner's own words.

import type { EngineInterface } from 'claude-code'
// @ts-ignore TS5097: Node needs the extension.
import { serial } from '../lead-relay.ts'

const SAY_MS = 5000
/** For a message of several lines. The service withdraws a press that nobody fetched in 5 s, and the mod fetches none while it waits here. */
export const WRITE_MS = 1000
/** Puts a line the owner pressed for the session `id` into its chat as their own words, also while a turn runs. The engine
 *  answers when the line is in, which is after the tool call that runs, so past `ms` it is `waiting`: it still goes in. */
export async function sayAsOwner($: EngineInterface, id: string, text: string, ms = SAY_MS): Promise<boolean | 'waiting'> {
  // `wait: false` enters the turn that runs. An engine from before it waits for idle.
  const prompt = { text, asUser: true as const, wait: false }
  // A clear or a resume can come before its turn does: what was pressed was meant for the session before.
  const said = serial(async () => ((await $.session.id()) === id ? $.prompt.submit(prompt) : { drop: 'another session' })).then(
    answer => (answer as { drop?: unknown } | undefined)?.drop === undefined,
    () => false,
  )
  return Promise.race([said, $.clock.sleep(ms).then(() => 'waiting' as const)])
}
