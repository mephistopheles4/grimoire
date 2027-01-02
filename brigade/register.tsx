import type { Register } from 'claude-code'
// @ts-ignore TS5097: Node needs the extension.
import { typedLoadRan } from './roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import { registerWriter } from './writer.ts'
// @ts-ignore TS5097: Node needs the extension.
import { endTurn, SEND_TOOL } from './reminder.ts'
// @ts-ignore TS5097: Node needs the extension.
import { brigadeRows } from './command-hint.ts'
import {
  registerMic,
// @ts-ignore TS5097: Node needs the extension.
} from './mic-band.tsx'
import {
  registerVoicePage,
// @ts-ignore TS5097: Node needs the extension.
} from './voice-page.ts'
// @ts-ignore TS5097: Node needs the extension.
import { PHONE_COMMAND_SAYS, phoneCommand } from './phone-commands.ts'
import {
  registerPhoneNote,
// @ts-ignore TS5097: Node needs the extension.
} from './phone-note.tsx'
// @ts-ignore TS5097: Node needs the extension.
import { registerRelay, relayTurnStart } from './voice-relay.ts'
// @ts-ignore TS5097: Node needs the extension.
import { registerChatMode } from './press-rules.ts'
// @ts-ignore TS5097: Node needs the extension.
import { registerWarning } from './warning.tsx'
// @ts-ignore TS5097: Node needs the extension.
import { shared } from './mod/state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { timers } from './mod/reads.ts'
// @ts-ignore TS5097: Node needs the extension.
import { registerLogTool } from './mod/log-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { registerRosterTool } from './mod/roster-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { registerBand } from './mod/band.tsx'
// @ts-ignore TS5097: Node needs the extension.
import { registerContextTool } from './mod/context-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { registerWakeRow } from './mod/wake-row.tsx'
// @ts-ignore TS5097: Node needs the extension.
import { levelNoteTurn, onLeadNoteTurn, registerLevelTool } from './mod/level-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { sessionStarted, sessionStartedAnew } from './mod/start-of-session.ts'
// @ts-ignore TS5097: Node needs the extension.
import { registerStartTool } from './mod/start-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { registerStopTool } from './mod/stop-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { phoneTyped } from './mod/members.ts'
import {
  brigadeFailed, brigadeTyped, headChefCall, headChefPrompt, reportHeard, seatedLoad, wrapLoad,
// @ts-ignore TS5097: Node needs the extension.
} from './mod/seat.ts'
// @ts-ignore TS5097: Node needs the extension.
import { messageSent, serviceSent } from './mod/sends.ts'
// @ts-ignore TS5097: Node needs the extension.
import { panelAsked } from './mod/browser.ts'

export const register: Register = on => {
  // Incantation's relay and permission nudge, bound to the session that ran its listener
  // (voice-relay.ts). Nothing is drawn, and no lead tool reads it. The engine takes one hook per
  // event from a module, so the relay's turn start and turn end ride the hooks below.
  registerRelay(on)
  // Every session's own usage summary, written from its steps and turn ends.
  registerWriter(on, (e, at) => {
    if (e.agentId !== undefined) return undefined
    shared.leadTurns.running = false
    // Not awaited: no turn end waits on an engine call. Without an answer the watch goes by whether a turn runs.
    at.then(now => { shared.leadTurns.endedAt = now }, () => {})
    // With no reads running nothing is added.
    if (timers.length === 0) {
      endTurn(shared.owedRoster)
      return undefined
    }
    return endTurn(shared.owedRoster)
  })
  // The level-3 band above the lead's prompt, outermost of this plugin's band
  // hooks, so the permission warning draws beneath it.
  registerBand(on)
  // The lead relay's wake, drawn as one dim line.
  registerWakeRow(on)
  // The head chef's permission warning, above the prompt in a lead session.
  registerWarning(on)
  // The Incantation mic band, beneath the warning and nearest the prompt.
  registerMic(on)
  // `/incantation browser`, which opens the Incantation page in a browser.
  registerVoicePage(on)
  // The chat's mode, for a press on Start listening that opens the mic itself.
  registerChatMode(on)
  // `/incantation phone` and `/incantation phones`, which switch phone access at this computer.
  on('command.run', { command: 'grimoire:incantation' }, async ($, e, next) => phoneTyped($, e, next)).catch(($, e, next) => (phoneCommand(e.args) === undefined ? next(e) : { text: PHONE_COMMAND_SAYS.failed }))
  // The one note that multiplayer is on, in the chat that holds voice.
  registerPhoneNote(on)

  // What a reload takes back is the mod's own writes alone (GRIM-523): a value the engine brings back from a transcript,
  // or any other writer's, is denied. It decides at once from the origin, awaits nothing and makes no text of the value.
  on('state.set', { plugin: 'grimoire', key: 'paneHold' }, ($, e, next) => {
    let isOwn = false
    try {
      isOwn = next.origin.plugin === 'grimoire'
    } catch {
      isOwn = false
    }
    // A `state.set` hook answers as a call on `$` does, with a value or a deny. A denied restore reads back as no value.
    return isOwn ? next(e) : { deny: 'paneHold is written by the grimoire mod alone, so this write did not land.\nNEXT: Leave paneHold to the mod: a reload takes it back by itself.' }
  })

  on('session.start', async ($, e, next) => sessionStarted($, e, next))

  on('classic.SessionStart', async ($, e, next) => sessionStartedAnew($, e, next))

  on('command.run', { command: 'brigade' }, async ($, e, next) => brigadeTyped($, e, next)).catch(($, e, next) => brigadeFailed($, e, next))

  // The words `/brigade` takes, offered while the owner types one. Any other
  // text in the box gets no row of ours, and nothing of it is kept.
  on('prompt.autocomplete', { token: /^[a-z]+$/i }, async ($, e, next) => {
    const { suggestions } = await next(e)
    return { suggestions: [...suggestions, ...brigadeRows(e)] }
  }).catch(($, e, next) => next(e))

  on('skill.prompt', async ($, e, next) => headChefPrompt($, e, next))
  registerRosterTool(on)
  registerLogTool(on)

  registerLevelTool(on)
  registerStopTool(on)
  registerStartTool(on)
  registerContextTool(on)
  on('tool.call', { tool: 'Skill' }, async ($, e, next) => headChefCall($, e, next))
  // A typed load ran only when core answered it with its `ref`: a hook beneath
  // that answers the command in its place expanded no skill.
  for (const command of ['head-chef', 'grimoire:head-chef']) {
    on('command.run', { command }, async ($, e, next) => {
      return wrapLoad(() => next(e), typedLoadRan, () => seatedLoad($, command))
    })
  }

  // The start of a turn: the marks of a lead's turn, then the notes that go before its first request.
  on('turn.start', async ($, e, next) => {
    // The Incantation relay's flag for a lead turn that runs (voice-relay.ts); it cannot throw.
    relayTurnStart($, e)
    if (e.agentId === undefined) {
      shared.leadTurns.running = true
    }
    // The level-3 note, before the turn goes on, so its row is stored before the turn's first request (issue 610).
    if (e.agentId === undefined) {
      try {
        await levelNoteTurn($)
      } catch {
        // Nothing is shown or logged: the turn goes on as received.
      }
      try {
        await onLeadNoteTurn($)
      } catch {
        // As above: the next turn tries again.
      }
    }
    return next(e)
  })

  // No `.catch` on this hook: a retry of a failed send would send the message twice.
  on('tool.call', { tool: SEND_TOOL }, async ($, e, next) => messageSent($, e, next))

  // The Brigade service's `send`, as this plugin's MCP server names it to the lead.
  on('tool.call', { tool: 'mcp__plugin_grimoire_brigade__send' }, async ($, e, next) => serviceSent($, e, next))

  // The Brigade panel in this chat, noticed as it asks for what it shows.
  on('tool.call', { tool: 'mcp__plugin_grimoire_brigade__panel_snapshot' }, async ($, e, next) => panelAsked($, e, next))

  on('session.receive', async ($, e, next) => reportHeard($, e, next))
}
