// The level-3 band above the lead's prompt.

import { atom, read } from 'claude-code'
import type { Register } from 'claude-code'
// @ts-ignore TS5097: Node needs the extension.
import { LEVEL_NAMES } from '../decisions.ts'
// @ts-ignore TS5097: Node needs the extension.
import { redraw, shared } from './state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { levelState } from './level-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { ensureLevelPoll, levelSid, levelTurn, setDismissed } from './level.ts'

const decisionsSeen = atom({ plugin: 'grimoire', key: 'decisionsSeen' } as const, 0)
const autonomy = atom({ plugin: 'grimoire', key: 'autonomy' } as const, [])

// --- the level-3 band (spec 402 rev 6.2, S3) ---------------------------------
//
// Above the lead's prompt, on the terminal and Desktop: while level 3 is in
// force, one line with its press time and a Dismiss. Fixed
// words, with only a level from the fixed set and times from the engine's
// clock filled in. It reads the mod's redraw counter, so a press or a
// dismissal redraws it. It draws its lines above what
// lies beneath it, so the permission warning still shows; a throw in its own
// work draws only what lies beneath. It draws above a survey too, the
// next-step box at the end of a lead's turn included (#442).

export const hhmm = (at: number) => new Date(at).toISOString().slice(11, 16)
// With the date when that was another day, in UTC, as the time is.
const since = (at: number, now: number) => {
  const day = (t: number) => new Date(t).toISOString().slice(0, 10)
  return day(at) === day(now) ? hhmm(at) : `${day(at)} ${hhmm(at)}`
}
const bandThree = (at: number, now: number, command: boolean, guest?: string) =>
  guest !== undefined
    ? `${LEVEL_NAMES[3]} since ${since(at, now)} UTC, set by someone who joined the phone room, ${guest}: the lead decides toward ${command ? 'their goal' : 'the goal in its chat'} on its own, as your user-level instructions file allows`
    : command
    ? `${LEVEL_NAMES[3]} since ${since(at, now)} UTC, set by your command: the lead decides toward your goal on its own, as your user-level instructions file allows`
    : `${LEVEL_NAMES[3]} pressed at ${since(at, now)} UTC: the lead decides toward the goal you name in its chat, as your user-level instructions file allows`

export function registerBand(on: Parameters<Register>[0]) {
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const beneath = await next(e)
    try {
      await read($, decisionsSeen)
      await read($, autonomy)
      const sid = await levelSid($)
      if (sid === undefined) return beneath
      // A dismissal drawn under another session id goes at the first draw that sees it.
      if (shared.bandDismissed !== undefined && shared.bandDismissed.sid !== sid) shared.bandDismissed = undefined
      await ensureLevelPoll($)
      const { level, at, command, guest } = await levelTurn(() => levelState($, sid))
      const three = level === 3 && at !== undefined && !(shared.bandDismissed?.sid === sid && shared.bandDismissed.at === at)
      if (!three) return beneath
      const now = await $.clock.now()
      const { Box, Button, Text } = $.ui.resolve(e)
      return (
        <Box key="level-band" flexDirection="column">
          {three && at !== undefined ? (
            <Box key="level-band-three" flexDirection="row" justifyContent="space-between" alignItems="center" gap="md">
              <Box flexShrink={1}>
                <Text color="warning">{bandThree(at, now, command !== undefined, guest)}</Text>
              </Box>
              <Button
                key={`l3dismiss-${at}`}
                label="Dismiss"
                onPress={async () => {
                  // Only for the press time and the session id it was drawn for.
                  const live = await levelSid($).catch(() => undefined)
                  if (live !== sid) return
                  await levelTurn(async () => {
                    if (shared.pressedAt.get(sid) === at) await setDismissed($, sid, at)
                  })
                  await redraw($)
                }}
              />
            </Box>
          ) : null}
          {beneath}
        </Box>
      )
    } catch {
      return beneath
    }
  }).catch(($, e, next) => next(e))
}
