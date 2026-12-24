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
import { registerWarning } from './warning.tsx'
// @ts-ignore TS5097: Node needs the extension.
import { shared } from './mod/state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { measureUsage, timers } from './mod/reads.ts'
// @ts-ignore TS5097: Node needs the extension.
import { searchTyped } from './mod/log.ts'
// @ts-ignore TS5097: Node needs the extension.
import { registerLogTool } from './mod/log-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { registerRosterTool } from './mod/roster-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { registerBand } from './mod/band.tsx'
// @ts-ignore TS5097: Node needs the extension.
import { registerContextTool } from './mod/context-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { registerFooter, registerWakeRow } from './mod/footer.tsx'
// @ts-ignore TS5097: Node needs the extension.
import { levelNoteTurn, onLeadNoteTurn, registerLevelTool } from './mod/level-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { sessionCompacted, sessionStarted, sessionStartedAnew } from './mod/start-of-session.ts'
// @ts-ignore TS5097: Node needs the extension.
import { registerStartTool } from './mod/start-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { registerStopTool } from './mod/stop-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { SEND_KEY, phoneTyped, sendOwner } from './mod/members.ts'
import {
  brigadeFailed, brigadeTyped, headChefCall, headChefPrompt, lateTurn, paneShut, reportHeard, seatedLoad, wrapLoad,
// @ts-ignore TS5097: Node needs the extension.
} from './mod/seat.ts'
// @ts-ignore TS5097: Node needs the extension.
import { messageSent, serviceSent } from './mod/sends.ts'
// @ts-ignore TS5097: Node needs the extension.
import { pressed } from './mod/press.ts'
// @ts-ignore TS5097: Node needs the extension.
import { drawPane } from './mod/draw-pane.tsx'

// The Brigade pane: one compact row per session a lead session started, in
// three foldable groups (Waiting on you, Working, Done and stopped) behind a
// switch to a Pull requests view. A row shows its status dot, title,
// live busy or idle state, age, PR pill and latest report, and on an idle
// or working row the cache warmth, context bar and the burn and Context trend views;
// the owner's to-dos sit under Waiting on you, each ticked with a press that a
// second press undoes; at the foot are the selection bar and this session's
// own rate limits and context. The pane reads the roster file while it is
// open, and asks `gh` for the PR details once a minute. The head chef fills
// the roster through the set_roster tool (mod/roster-tool.ts), which writes the file for it
// with no permission prompt; the head chef writes no file itself. The usage
// section is worked out in view.ts, as plain values; mod/reads.ts reads and
// stores the reading, and mod/draw-pane.tsx turns the view's result into elements.
//
// The pane waits for /brigade or the head-chef skill's load. At session start
// it registers /brigade, the skill hook and the usage summary writer
// (writer.ts), reads the engine clock and the session id once for the writer,
// and nothing else: no timer, no process, no file read, no tool and no pane.
// The writer's hooks record each step and write this session's own summary
// file; ADR 0019 records why each session writes it. The pane
// opens only on /brigade or when the plugin's own or the owner's own
// head-chef skill loads with the pane closed, and closing it stops every
// timer unless the session leads or the browser panel holds them (GRIM-346).
// The lead's tools are offered in every session and need no pane: the first
// call of one makes the session a lead and starts the reads, so a session that
// never leads polls nothing. A message from another session never opens it directly.

export const PANE = 'brigade'

export const register: Register = on => {
  // Incantation's relay and permission nudge, bound to the session that ran its listener
  // (voice-relay.ts). Nothing is drawn, and no lead tool reads it. The engine takes one hook per
  // event from a module, so the relay's turn start and turn end ride the hooks below.
  registerRelay(on)
  // Every session's own usage summary, written from its steps and turn ends.
  registerWriter(on, e => {
    if (e.agentId !== undefined) return undefined
    shared.leadTurns.running = false
    // With the pane closed nothing is added.
    if (timers.length === 0) {
      endTurn(shared.owedRoster)
      return undefined
    }
    return endTurn(shared.owedRoster)
  })
  // The level-3 band above the lead's prompt, outermost of this plugin's band
  // hooks, so the permission warning draws beneath it.
  registerBand(on)
  // The footer's level chip and its popover, on Desktop.
  registerFooter(on)
  // The lead relay's wake, drawn as one dim line.
  registerWakeRow(on)
  // The head chef's permission warning, above the prompt in a lead session.
  registerWarning(on)
  // The Incantation mic band, beneath the warning and nearest the prompt.
  registerMic(on)
  // `/incantation browser`, which opens the Incantation page in a browser.
  registerVoicePage(on)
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

  on('session.compact', async ($, e, next) => sessionCompacted($, e, next)).catch(($, e, next) => next(e))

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
  // The Decisions tab's search box: its text, cut to 200 characters, is the
  // search. The text is shown back only in the box.
  on('ui.input', { plugin: 'grimoire', requestId: PANE, element: 'dsearch' }, async ($, e, next) => searchTyped($, e, next))

  on('tool.call', { tool: 'Skill' }, async ($, e, next) => headChefCall($, e, next))
  // A typed load ran only when core answered it with its `ref`: a hook beneath
  // that answers the command in its place expanded no skill.
  for (const command of ['head-chef', 'grimoire:head-chef']) {
    on('command.run', { command }, async ($, e, next) => {
      return wrapLoad(() => next(e), typedLoadRan, () => seatedLoad($, command))
    })
  }

  // A head-chef load whose pane was not shown, not yet listed, or opened
  // without its reads: each turn of the lead's own looks once, until the pane
  // is shown and listed, or gone. With no load waiting, or on a subagent's
  // turn, it asks the engine nothing. The level-3 note follows it (below).
  on('turn.start', async ($, e, next) => {
    // The Incantation relay's flag for a lead turn that runs (voice-relay.ts); it cannot throw.
    relayTurnStart($, e)
    if (e.agentId === undefined) {
      shared.leadTurns.started++
      shared.leadTurns.running = true
    }
    if (shared.lateOffer && e.agentId === undefined) {
      try {
        await lateTurn($)
      } catch {
        // No tool this turn: the next one looks again, and /brigade still works.
      }
    }
    // The level-3 note, after the late-offer work and before the turn goes on,
    // so its row is stored before the turn's first request (issue 610).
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

  on('ui.close', { id: PANE }, async ($, e, next) => paneShut($, e, next))

  // The engine measured the session and a figure moved. This does nothing
  // unless this module armed the pane, which it reads from the
  // reads' own timers (mod/reads.ts). It passes the event on, unchanged, on every path, and does not wait for the
  // read: a reading that hung would otherwise hold up every hook after it.
  on('session.measure', ($, e, next) => {
    if (timers.length > 0) void measureUsage($)
    return next(e)
  })

  on('session.receive', async ($, e, next) => reportHeard($, e, next))

  on('ui.press', { plugin: 'grimoire', requestId: PANE }, async ($, e, next) => pressed($, e))

  // The owner's box under a member's messages (GRIM-541): a change is the engine's alone, and Enter sends.
  on('ui.input', { plugin: 'grimoire', requestId: PANE }, async ($, e, next) => {
    const id = SEND_KEY.exec(e.element)?.[1]
    if (id === undefined) return next(e)
    if (e.kind === 'submit') await sendOwner($, id, e.value)
    return { element: e.element, value: e.value }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => drawPane($, e))
}
