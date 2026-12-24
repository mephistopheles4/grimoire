// The footer's level chip and its popover, and the row of a wake.

import { atom, read } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'
// @ts-ignore TS5097: Node needs the extension.
import { LEVEL_NAMES } from '../decisions.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { Level } from '../decisions.ts'
// @ts-ignore TS5097: Node needs the extension.
import { WAKE_HEAD, wakeLine } from '../lead-relay.ts'
// @ts-ignore TS5097: Node needs the extension.
import { redraw, shared } from './state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { RAISE_FAILED, levelNow, levelSid, levelTurn, pressLevel } from './level.ts'
// @ts-ignore TS5097: Node needs the extension.
import { timers } from './reads.ts'
// @ts-ignore TS5097: Node needs the extension.
import { paneListed } from '../register.tsx'

const armed = atom({ plugin: 'grimoire', key: 'armed' } as const, false)
const decisionsSeen = atom({ plugin: 'grimoire', key: 'decisionsSeen' } as const, 0)
const autonomy = atom({ plugin: 'grimoire', key: 'autonomy' } as const, [])

// --- the footer's level chip and its popover (GRIM-71) -------------------------
//
// On Desktop, while the pane is open, a chip left of the model name names the
// level in force. A press on it opens a popover of the three levels beside the
// prompt, whose Client posts the owner's pick. A pick is a press on the slider,
// except that a raise needs, when it arrives, the popover open in this session
// and the pane listed, placed or not; a lowering always acts. Which session's
// popover is open is held here, where only the chip and a pick set it.

let footerOpen: string | undefined
// Moves at every press on the chip and every close from outside the popover, so
// a raise that failed to log never reopens over what came in the meantime.
let footerTurns = 0
export function shutFooter() {
  footerOpen = undefined
  footerTurns++
}
// Columns the popover sits in from the prompt's right edge, to stand over the
// chip: an estimate, since the engine does not report the chip's place.
const FOOTER_SHIFT = 35

const footerPick = (data: unknown): Level | undefined => {
  const pick = typeof data === 'object' && data !== null ? (data as { pick?: unknown }).pick : undefined
  return pick === 1 || pick === 2 || pick === 3 ? pick : undefined
}

// What both drawings read: the level in force and whether the popover is open,
// or nothing where neither draws.
async function footerState($: EngineInterface): Promise<{ sid: string; level: Level; open: boolean } | undefined> {
  // Read so that an open or closed pane, a press and a level change redraw.
  const isArmed = await read($, armed)
  await read($, decisionsSeen)
  await read($, autonomy)
  // The browser panel alone runs the reads with no pane, and so with no footer (GRIM-346).
  if (timers.length === 0 || !isArmed) return undefined
  const sid = await levelSid($)
  if (sid === undefined) return undefined
  return { sid, level: await levelTurn(() => levelNow($, sid)), open: footerOpen === sid }
}

async function pressChip($: EngineInterface, sid: string) {
  if (timers.length === 0 || (await levelSid($).catch(() => undefined)) !== sid) return
  footerTurns++
  footerOpen = footerOpen === sid ? undefined : sid
  await redraw($)
}

// The popover closes at the pick, and opens again, saying why, when the raise
// could not be logged and nothing opened or closed it since.
async function pickFooter($: EngineInterface, l: Level) {
  const openFor = footerOpen
  const turn = footerTurns
  footerOpen = undefined
  await redraw($)
  // The engine's list is asked as well as the mod's timers, which stop only at
  // the next poll after a pane is gone.
  await pressLevel($, l, async () =>
    openFor !== undefined && timers.length > 0 && (await paneListed($).catch(() => undefined)) !== undefined && (await levelSid($)) === openFor)
  if (shared.raiseFailed && openFor !== undefined && footerTurns === turn) {
    footerOpen = openFor
    await redraw($)
  }
}

// A wake of the lead relay's (lead-relay.ts) is the plugin's own prompt: its row draws as one dim line, not as the
// owner's message, the model reading it whole. The line draws in every view (GRIM-425): the engine puts a plugin's
// prompt under a speaker label and calls such a row expanded whenever its body fits the label's cap, so a row that
// passed when expanded drew the whole prompt in the chat. The stored prompt keeps the full text.
export function registerWakeRow(on: Parameters<Register>[0]) {
  on('ui.render', { component: 'UserMessage', props: { origin: { kind: 'plugin' } } }, async ($, e, next) => {
    const origin = e.props.origin as { kind: string; name?: string }
    if (origin.name !== $.plugin.name || !e.props.text.startsWith(WAKE_HEAD)) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box>
        <Text dimColor>{wakeLine(e.props.text)}</Text>
      </Box>
    )
  }).catch(($, e, next) => next(e))
}

export function registerFooter(on: Parameters<Register>[0]) {
  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    const beneath = await next(e)
    if (e.surface !== 'desktop') return beneath
    const state = await footerState($)
    if (state === undefined) return beneath
    const { Box, Button } = $.ui.resolve(e)
    // The desktop footer draws only Text and Button, in its own style.
    return (
      <Box flexDirection="row">
        <Button key="brigade-chip" label={`Brigade: ${LEVEL_NAMES[state.level]} ${state.open ? '▴' : '▾'}`} onPress={() => pressChip($, state.sid)} />
        {beneath}
      </Box>
    )
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    if (e.surface !== 'desktop') return next(e)
    const state = await footerState($)
    if (state === undefined || !state.open) return next(e)
    const { Box, Client, Text } = $.ui.resolve(e)
    // A cell of width 0 takes no room; the bordered box floats above it.
    return (
      <Box width={0}>
        <Box position="absolute" anchor="above" right={FOOTER_SHIFT} flexDirection="column" borderStyle="round" backgroundColor="black" paddingX={1}>
          <Client key="brigade-levels" module="../footer-levels.tsx" props={{ level: state.level, names: [LEVEL_NAMES[1], LEVEL_NAMES[2], LEVEL_NAMES[3]] }} />
          {shared.raiseFailed && <Text color="error">{RAISE_FAILED}</Text>}
        </Box>
      </Box>
    )
  }).catch(($, e, next) => next(e))

  // What the popover's Client posted: code sent it, so it is checked here.
  on('ui.message', { element: 'brigade-levels' }, async ($, e, next) => {
    const pick = footerPick(e.data)
    if (e.surface !== 'desktop' || e.component !== 'BesidePrompt' || pick === undefined) return next(e)
    await pickFooter($, pick)
    return {}
  })
}
