// The row of a lead relay's wake.

import type { Register } from 'claude-code'
// @ts-ignore TS5097: Node needs the extension.
import { WAKE_HEAD, wakeLine } from '../lead-relay.ts'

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
