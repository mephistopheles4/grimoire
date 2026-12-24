import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'
import type { Card } from './types'
import {
  MAX_TEXT, appLink, linearLabel, linearUrl, linkLabel, linkUrl, typedLoadRan, oneLine, parseLinear, parseLink,
  parsePlainLink, toolSession,
// @ts-ignore TS5097: Node needs the extension.
} from './roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import { quickDigest, quickSurface } from './quick.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { ReviewMark } from './roster.ts'
import {
  LEVEL_NAMES, HISTORY_PAGE, cleanLines, inFixedShape, markKey, missingIds, searchWords, sourceLabel, writerName,
// @ts-ignore TS5097: Node needs the extension.
} from './decisions.ts'
// @ts-ignore TS5097: Node needs the extension.
import { awayTitles, harnessName, isFinished } from './dispatch.ts'
// @ts-ignore TS5097: Node needs the extension.
import { newest } from './messages.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { Row } from './decisions.ts'
import {
  CACHE_CELLS, EMPTY_USAGE, GROUP_HINTS, GROUP_NAMES, SVG_MAX, VIEW_LABELS, ageText, burnRate, cacheBar, cacheBarSvg,
  cacheCells, cardViews, chosenView, contextCells, contextMeter, contextMeterSvg, compactSettings, settingsOrModel,
  settingsPopover, contextOutlook, contextOutlookSvg, drawnTitle, foldedFrom, groupCards, movedLook, hairlineSvg,
  IDLE_LOOK, idsFrom, levelTrackSvg, isReason, liveState, pickedFrom, pillColor, pillSvg, prChipSvg, prChipWords,
  REVIEW_LOOKS, pillState, linkDigest, slug, prRowsOf, pullRepo, looseSaid, loosePulls, sessionsSaidBy, figuresOf,
  prUrl, cardPrs, reportCount, reportNote, sizeText, sparkRuns, sparkSvg, statusOf, statusStrip, ticksFrom, todoBar,
  usageView, viewFrom, waitingCount, warmthLine, withoutSize,
// @ts-ignore TS5097: Node needs the extension.
} from './view.ts'
import { LEVEL_LINES, canDismiss, elapsedText, isOffStart, openingAsks, sessionsView, takingBackAsks } from './view-model.mjs'
import type { ViewEntry, ViewMember } from './view-shape.mjs'
import type { ContextOutlook, MemberRow, PrRow, Spark } from './view.ts'
// @ts-ignore TS5097: Node needs the extension.
import { allowOf, factsOf, headOf, rejoinOf, waitKey } from './owner-waits.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { Waiting } from './owner-waits.ts'
// @ts-ignore TS5097: Node needs the extension.
import { drawnInput } from './pane-key.ts'
import type { TerminalAct } from './pane-key.ts'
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
import { FIRST_VIEW, shared } from './mod/state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { awayRowsOf, doing, paneRows, popoverOf, quickOf, waitHiddenOf } from './mod/cards.ts'
// @ts-ignore TS5097: Node needs the extension.
import { canOpenSaid, drawAnew, leadView, pullsLack, saidOf, viewDecisions, viewLack, viewLacks, viewSid } from './mod/lead-view.ts'
// @ts-ignore TS5097: Node needs the extension.
import { placedCards, watchEnded } from './mod/pr-watch.ts'
// @ts-ignore TS5097: Node needs the extension.
import { measureUsage, recordsAt, timers } from './mod/reads.ts'
// @ts-ignore TS5097: Node needs the extension.
import { MARK_ALL_LABEL, heldLogs, queryFrom } from './mod/log.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { Drawn } from './mod/log.ts'
// @ts-ignore TS5097: Node needs the extension.
import { registerLogTool } from './mod/log-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { registerRosterTool } from './mod/roster-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { hhmm, registerBand } from './mod/band.tsx'
// @ts-ignore TS5097: Node needs the extension.
import { registerContextTool } from './mod/context-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { registerFooter, registerWakeRow } from './mod/footer.tsx'
// @ts-ignore TS5097: Node needs the extension.
import { LEVEL_1, levelNoteTurn, levelState, onLeadNoteTurn, registerLevelTool } from './mod/level-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { RAISE_FAILED, ensureLevelPoll, levelSid, levelTurn, ownerKey } from './mod/level.ts'
// @ts-ignore TS5097: Node needs the extension.
import { sessionCompacted, sessionStarted, sessionStartedAnew } from './mod/start-of-session.ts'
// @ts-ignore TS5097: Node needs the extension.
import { registerStartTool } from './mod/start-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { registerStopTool } from './mod/stop-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { copyOld, isCopyOff, withoutCopy } from './mod/service.ts'
// @ts-ignore TS5097: Node needs the extension.
import { ownerWaits } from './mod/waits.ts'
// @ts-ignore TS5097: Node needs the extension.
import { SEND_KEY, atTerminal, isSending, phoneTyped, sendOwner, sent } from './mod/members.ts'
// @ts-ignore TS5097: Node needs the extension.
import { linearSlugNow } from './mod/open.ts'
import {
  brigadeFailed, brigadeTyped, headChefCall, headChefPrompt, lateTurn, paneShut, reportHeard, seatedLoad, wrapLoad,
// @ts-ignore TS5097: Node needs the extension.
} from './mod/seat.ts'
// @ts-ignore TS5097: Node needs the extension.
import { messageSent, serviceSent } from './mod/sends.ts'
// @ts-ignore TS5097: Node needs the extension.
import { pressed } from './mod/press.ts'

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
// stores the reading, and this file turns the view's result into elements.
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
export const COPY_MS = 60000

// The values are the plugin's, so they sit under its manifest name.
const roster = atom({ plugin: 'grimoire', key: 'roster' } as const, { cards: [], todos: [] })
const rosterError = atom({ plugin: 'grimoire', key: 'rosterError' } as const, '')
const reports = atom({ plugin: 'grimoire', key: 'reports' } as const, [])
const dismissed = atom({ plugin: 'grimoire', key: 'dismissed' } as const, [])
const putAway = atom({ plugin: 'grimoire', key: 'putAway' } as const, [])
const doneTodos = atom({ plugin: 'grimoire', key: 'doneTodos' } as const, [])
const ticking = atom({ plugin: 'grimoire', key: 'ticking' } as const, [])
const usage = atom({ plugin: 'grimoire', key: 'usage' } as const, EMPTY_USAGE)
const samples = atom({ plugin: 'grimoire', key: 'samples' } as const, [])
const tabs = atom({ plugin: 'grimoire', key: 'tabs' } as const, [])
// The chosen view, the selected cards and the folded groups. Each is read
// again through its fixed set or shape before use (view.ts).
const viewAtom = atom({ plugin: 'grimoire', key: 'view' } as const, FIRST_VIEW)
const picked = atom({ plugin: 'grimoire', key: 'picked' } as const, [])
const folded = atom({ plugin: 'grimoire', key: 'folded' } as const, [])
// The open popover (issue 513, S5): `menu-<place>` or `set-<place>`, else
// closed. Read again through `popoverOf` (mod/cards.ts) before use; a bad value draws nothing.
// The group its card was in when it opened is kept in `shared`, so a card
// that changed group closes it. The lead cannot read either.
const popover = atom({ plugin: 'grimoire', key: 'popover' } as const, '')
// The approved #513 prototype's menu look: a clear ink for the press layers, one soft hover for
// a menu item, and the menu's faint round border on the user-message background.
// The clear spaces a press layer holds: the pane draws at most about 100000 characters of text, and
// the prototype's 600 per layer put a pane of a few dozen cards past that.
const PRESS_CELLS = 200
const CLEAR_INK = '#00000000'
const MENU_HOVER = '#8080801a'
const MENU_LOOK = { borderStyle: 'round', borderColor: '#8080802e', backgroundColor: 'userMessageBackground' } as const
// The groups that start folded each time the pane opens.
export const STARTS_FOLDED = ['finished', 'd-flagged', 'd-history']
// The line under the autonomy slider, what each level lets the lead do, is
// LEVEL_LINES from view-model.mjs, the panel's words too (issue 496; brigade-panel C41).
// The Decisions tab's search text, read again through its cap before use, and
// a counter the decision reads move so the pane redraws: it carries no text.
const query = atom({ plugin: 'grimoire', key: 'query' } as const, '')
const decisionsSeen = atom({ plugin: 'grimoire', key: 'decisionsSeen' } as const, 0)
// The stored autonomy level, by session id (spec 402, S5.1): read again
// through storedLevel before use, and only beside what this module knows.
const autonomy = atom({ plugin: 'grimoire', key: 'autonomy' } as const, [])

// Text and status colours are the app's own theme keys, so they follow the
// person's theme, light or dark, as the rest of Claude Code does; the fills
// are the fixed colours below. The status the head chef wrote on a card, and
// the live state, take theirs from view.ts.

// The cells of the cache block's label column, the width of "◆ context", so
// the cache bar and the context meter start at the same place.
const LABEL_CELLS = 9

// A button's key: the verb, the card's place, and its title folded to letters
// and digits, so a press finds the card it was drawn for or nothing.
const keyFor = (verb: string, i: number, title: string) => `${verb}-${i}-${slug(title)}`
// A Button must carry onPress. The ui.press hook below answers every press
// itself, so this bottom of the chain never runs.
const noop = () => {}
// The prototype's fills, read off Desktop's dark theme, for every surface that
// draws images: fixed values, never from file data. No theme key draws them,
// and the engine names none for the pane's background, so the pane takes
// them and reads poorly in a light theme (the owner's decision at the
// rebuild's visual check). A round border in a fill's own colour rounds it;
// one in the pane's colour is unseen at rest, so a hover rounds a card.
const DARK_FILLS = {
  pane: '#1a1a19',
  bar: '#2b2b2a',
  hover: '#262625',
  tip: '#3a3a38',
} as const
// The icon of each card view, with its name in the tooltip. A Button carries
// no `label`: a desktop draws the label in place of the Button's text.
const VIEW_ICONS: ReadonlyMap<string, string> = new Map([
  ['cache', '◆'],
  ['burn', '↯'],
  ['trend', '∿'],
])
// A to-do's checkbox on the terminal: one plain space at rest, in a slot as
// wide as `[ ✓ ]`. A desktop gives a native button a minimum width the label
// no longer sets (#396), so there a to-do's box is a plain ○ that a press
// turns into ✓, and a card is selected by pressing its status dot, drawn
// the same way in its status colour. Each sits in a slot CHECK_CELLS_DESKTOP
// wide, so the text beside it never moves when it is ticked.
const UNTICKED_TERMINAL = ' '
const CHECK_CELLS_TERMINAL = 5
const CHECK_CELLS_DESKTOP = 3

/** The Brigade service's `send`, as this plugin's MCP server names it to the lead. */
const SERVICE_SEND = 'mcp__plugin_grimoire_brigade__send'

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
  on('ui.input', { plugin: 'grimoire', requestId: PANE, element: 'dsearch' }, async ($, e, next) => {
    await update($, query, () => queryFrom(e.value))
    void drawAnew($).catch(() => undefined)
    return next(e)
  })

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

  on('tool.call', { tool: SERVICE_SEND }, async ($, e, next) => serviceSent($, e, next))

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

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const table = $.ui.resolve(e)
    const { Box, Text, Button, Link } = table
    // The render only reads the stored reading: it fetches none.
    const Svg = 'Svg' in table ? table.Svg : undefined
    // The clock moves the warmth line and the ages too: the roster timer's
    // redraws every 5 s move their countdowns.
    const now = await $.clock.now()
    // Where images draw: any surface with an Svg but the terminal. The usage
    // section reads this too, and falls back to text bars when its image is
    // over the engine's cap; the strip, the to-do bar and the hairline are a
    // few rects each and need no fallback.
    const surface = Svg === undefined ? 'terminal' : e.surface
    const terminal = surface === 'terminal'
    const Image = terminal ? undefined : Svg
    // A pointer hovers only on Desktop; the editor, mobile and the terminal show what a hover would.
    const pointer = surface === 'desktop'
    // Where a small margin draws as a step: the editor draws it as nothing.
    const stepped = surface === 'desktop' || surface === 'mobile'
    const metered = usageView(await read($, usage), surface, now, SVG_MAX, await read($, samples))
    const error = await read($, rosterError)
    const { cards, todos, prs: loose } = await read($, roster)
    const dismissedNow = await read($, dismissed)
    const awayNow = await read($, putAway)
    // What the snapshot says of each card's session. With none, a card draws the roster's own words.
    const said = sessionsSaidBy(leadView, cards)
    const { moves } = said
    const nameOf = (c: { title: string }) => said.of(c)?.session?.name ?? c.title
    // The Linear workspace slug (the-pact#580), read only when a to-do holds a Linear identifier.
    const linearSlugValue = todos.some(t => parseLinear(t.link) !== undefined) ? await linearSlugNow($) : undefined
    // As stored: read through the fixed set of view words by chosenView.
    const tabChoices = await read($, tabs)
    const inbox = await read($, reports)
    const done = idsFrom(await read($, doneTodos))
    const ticked = new Set(done)
    const ticks = await read($, ticking)
    const crossed = new Set(ticksFrom(ticks).map(p => p.name))
    // A report's sender is the card's title or, for a matched card, its session's own name.
    const senders = (title: string) => [title, nameOf({ title })]
    // From the mod's own list, as their counts are: the snapshot's copy comes from this one.
    const last = (title: string) => {
      const names = new Set(senders(title).map(drawnTitle))
      return inbox.findLast(r => names.has(r.from))
    }
    // The chosen view, the selection and the folds, each checked again.
    const view = viewFrom(await read($, viewAtom))
    const picks = new Set(pickedFrom(await read($, picked)))
    const folds = new Set(foldedFrom(await read($, folded)))
    // The Decisions tab: what the last decision read gave, as the module keeps it;
    // the counter is read so a read that changed something redraws the pane.
    await read($, decisionsSeen)
    const Input = 'Input' in table ? table.Input : undefined
    const queryText = queryFrom(await read($, query))
    const words = searchWords(queryText)
    // As the service gives them (GRIM-444), and none while it gives none.
    const shownD = viewDecisions()
    const dWriter = writerName(shared.sessionRows, shared.tabRead.sid)
    const drawn = (entry: ViewEntry): Drawn => ({ sid: shared.tabRead.sid, writer: dWriter, entry: entry as Drawn['entry'] })
    // To review's cards (spec 448): an own answered pair is one card, so its
    // count and "n of N" count cards; the top line's unread count counts entries.
    const dQueue = {
      head: shownD?.toReview ? drawn(shownD.toReview.entry) : undefined,
      answer: shownD?.toReview?.answer && drawn(shownD.toReview.answer),
      n: shownD?.toReview?.place ?? 1,
      total: shownD?.counts.toReview ?? 0,
    }
    const dUnread = shownD?.counts.unread ?? shownD?.counts.toReviewInAll ?? 0
    const dHistory = { rows: (shownD?.history ?? []).map(drawn), total: shownD?.counts.history ?? 0, more: shownD?.hasMoreHistory === true }
    const dFlagged = (shownD?.flagged ?? []).map(drawn)
    const dFlaggedCount = shownD?.counts.flagged ?? dFlagged.length
    const dFlaggedAll = shownD?.counts.flaggedInAll ?? dFlaggedCount
    // Rows that the snapshot's size left out.
    const isCut = (at: string) => leadView?.header.omitted.some(cut => cut.at === at && cut.why === 'cap') === true
    // The set ignores the search (issue 509).
    const dMarkAll = { n: shownD?.markAllCount ?? 0, hash: shownD?.markAllDigest ?? '' }
    // The island on this tab counts only the picks Flagged shows.
    const dPicked = dFlagged.filter(r => shared.pickedRows.has(markKey(r.sid, r.entry.id, r.entry.at))).length
    const dMatching = dHistory.total
    const dTotal = shownD?.counts.inAll ?? dMatching
    // Counted on the logs as read, before the entries out of shape are left out.
    const dMissing = shared.tabRead.logs.reduce((n, l) => n + (l.part === undefined ? missingIds(l.log) : 0), 0)
    const dOdd = shared.tabRead.logs.reduce((n, l) => n + l.log.entries.filter(x => !inFixedShape(x)).length, 0)
    // The level in force for this session, and whether its reset's entry is late.
    await read($, autonomy)
    await ensureLevelPoll($)
    const lvSid = await levelSid($).catch(() => undefined)
    const { level, command: lvCommand } = lvSid === undefined ? LEVEL_1 : await levelTurn(() => levelState($, lvSid))
    const resetLate = lvSid !== undefined && shared.paneWaits.get(lvSid)?.late === true

    // The cards in their groups, each with its place in the roster, which every
    // button key keeps. A status outside the four words draws in no group.
    const waitHidden = waitHiddenOf(cards)
    // Then the members with no roster card. Their places are past the roster's, so a press finds one by its id.
    const all = paneRows(cards, said)
    const awayRows = awayTitles(awayNow, awayRowsOf(cards, said))
    const hidden = new Set([...dismissedNow, ...awayRows])
    // Which card is hidden and where a moved one goes stay the pane's (its stores, its
    // poll); the Sessions groups, their order and Dismiss come from the shared view (brigade-panel C41).
    const placed = groupCards(all, hidden, moves, waitHidden)
    const sessions = sessionsView({
      surface: pointer ? 'desktop' : 'terminal',
      rows: (['working', 'finished'] as const).flatMap(group =>
        placed[group].map(p => ({ item: p, word: (movedLook(p.c, moves) ?? statusOf((p.c as { status?: unknown }).status))?.word, group })),
      ),
      // A to-do done or ticking is out of Waiting on you, by the pane's own lists.
      todos: todos.map(t => ({ done: waitingCount([t], done, ticks) === 0 })),
      // The members' held requests and owner's-list entries, which the service lists (brigade-service C29).
      requests: ownerWaits.length,
      hidden: awayRows.length,
    })
    const sessionGroup = (key: string) => sessions.groups.find(g => g.key === key)
    const rowsIn = (key: string) => sessionGroup(key)?.rows.map(r => r.item) ?? []
    const working = rowsIn('working')
    const finished = rowsIn('finished')
    // The open popover, read again through its fixed shape. It draws only for
    // a card still drawn in the group it opened in (issue 513, S5).
    const popped = pointer && view === 'sessions' ? popoverOf(await read($, popover)) : undefined
    const rowsOf = (n: unknown) => (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : undefined)
    const bodyRows = rowsOf(e.props.scroll?.bodyRows)
    const outsideRows = bodyRows === undefined ? 60 : Math.min(400, bodyRows + (rowsOf(e.props.scroll?.offset) ?? 0))
    const popLive =
      popped !== undefined &&
      ([['working', working], ['finished', finished]] as const).some(([g, list]) => g === shared.popoverGroup && list.some(x => x.i === popped.place && x.c.title === shared.popoverTitle))
    // The bar counts only picks of a card the pane shows: a title no shown card
    // holds is no pick. An idle card is as pickable as any other (issue 598).
    const pickable = new Set([...working, ...finished].filter(({ c }) => !('member' in c) || isFinished(c)).map(({ c }) => c.title))
    const selected = [...picks].filter(t => pickable.has(t)).length
    // A ticked to-do stays in the list, crossed out, until the sweep moves it.
    const open = todos.map((t, i) => ({ t, i })).filter(({ t }) => !ticked.has(t.id))
    // Waiting on you holds the members' requests that wait on the owner and the owner's to-dos
    // (issue 545, row 11; issue 581; brigade-service C29): an idle card draws in Working, so this
    // never claims a reason it lacks.
    const waiting = sessionGroup('waiting')?.count ?? 0
    // The count on the left of the top row, the status strip and the to-do bar:
    // numbers only, from the statuses and the to-do, done and ticking lists.
    const shown = working.length + finished.length
    const strip = statusStrip(all, hidden, moves, waitHidden)
    const progress = todoBar(todos, done, ticks)
    const sessionsCount =
      shown > 0 || progress !== undefined
        ? `${shown} ${shown === 1 ? 'session' : 'sessions'}`
        : error === ''
          ? 'No cards in the roster yet.'
          : undefined
    // A pull request with no session (GRIM-581) is drawn until it is known ended.
    const own = shared.watchedRepo?.toLowerCase()
    const isStale = leadView === undefined || viewLack !== undefined
    const alone = loosePulls(loose, placedCards(cards), own).flatMap(({ repo, number }) => {
      const said = looseSaid(leadView, repo, number)
      const isOver = said.state === 'merged' || said.state === 'closed' || (isStale && watchEnded.has(`${repo === own ? '' : repo}#${number}`))
      return isOver ? [] : [said]
    })
    const prs = prRowsOf(cards, hidden, moves, waitHidden, saidOf, alone)
    const unavailable = pullsLack()
    const lacked = viewLacks('Session details')
    // A stack counts each of its layers (GRIM-415).
    const prCount = [...prs.open, ...prs.draft, ...prs.merged, ...prs.closed].reduce((n, r) => n + (r.stack?.length ?? 1), 0)

    // A pointer over a scope lights every element drawn with it. Desktop only:
    // the terminal has no pointer. At rest a round border in the pane's own
    // grey, unseen; on hover the border and the fill take the hover grey, so
    // the lit row is rounded.
    const hoverFill = (scope: string) =>
      !pointer
        ? {}
        : {
            borderStyle: 'round' as const,
            borderColor: DARK_FILLS.pane,
            hover: { scope, borderColor: DARK_FILLS.hover, backgroundColor: DARK_FILLS.hover },
          }
    // A section bar's rounded fill: a round border in the fill's own colour.
    const roundFill = { borderStyle: 'round', borderColor: DARK_FILLS.bar, backgroundColor: DARK_FILLS.bar } as const
    // A tooltip: a hidden Box shown while the pointer is on its anchor's scope.
    // The terminal has none, and shows the text inline where it carries news.
    const tip = (key: string, anchorEl: JSX.Element, text: string) =>
      !pointer ? (
        anchorEl
      ) : (
        <Box position="relative" hover={{ scope: `tip-${key}` }}>
          {anchorEl}
          <Box position="absolute" top={1} left={0} display="none" hover={{ scope: `tip-${key}`, display: 'flex' }} backgroundColor={DARK_FILLS.tip} paddingX="sm">
            <Text>{text}</Text>
          </Box>
        </Box>
      )
    // The PR pill, in Desktop's own form: where images draw, a small image of
    // a rounded tint with the state's mark and the number (view.ts), its
    // height fixed, which a Box with a border cannot be. The terminal draws
    // the number in the state's colour. A state the Maps do not hold draws
    // the number uncoloured, with no tint and no mark.
    // GRIM-415: a review mark follows the number, as a glyph in the image and in the terminal.
    const pill = (n: string, state: string, review?: ReviewMark) => {
      const color = pillColor(state)
      const image = Image === undefined ? undefined : pillSvg(n, state, review)
      if (Image !== undefined && image !== undefined) return <Image source={image.source} alt={image.alt} width={image.width} height={image.height} />
      const mark = review === undefined ? '' : ` ${REVIEW_LOOKS.get(review)?.glyph ?? ''}`
      return color === undefined ? <Text>{`#${n}${mark}`}</Text> : <Text color={color}>{`#${n}${mark}`}</Text>
    }
    // The PR's page, for a number with a link (`prUrl`). Where
    // images draw a Link holds no image, so an arrow beside the pill, with no
    // tooltip (Desktop shows none); the terminal's link is the number, in the
    // state's colour.
    const linkedNumber = (n: string, state: string, href: string, review?: ReviewMark) => (
      <Text color={pillColor(state)}>
        <Link href={href}>{`#${n}`}</Link>
        {review === undefined ? '' : ` ${REVIEW_LOOKS.get(review)?.glyph ?? ''}`}
      </Text>
    )
    // Desktop's pill press (issue 513, S1; the approved prototype): an absolute press layer past
    // the pill's right edge inside a clipping Box, a plain Button of 600 clear spaces. Drawn only
    // for a pill with a link; the key carries the card's place and title.
    const pillLayer = (key: string, n: string, state: string, review?: ReviewMark) => (
      <Box position="relative">
        <Box overflow="hidden">
          {pill(n, state, review)}
          <Box position="absolute" top={0} left={0} right={-100} bottom={0} flexDirection="column" overflow="hidden">
            <Button key={key} plain onPress={noop}>
              <Text color={CLEAR_INK}>{' '.repeat(PRESS_CELLS)}</Text>
            </Button>
          </Box>
        </Box>
      </Box>
    )
    const linkArrow = (href: string) => (
      <Box flexShrink={0}>
        <Text>
          <Link href={href}>↗</Link>
        </Text>
      </Box>
    )
    const hint = (key: string) => (
      <Box paddingX={3} paddingY={1}>
        <Text dimColor>{sessionGroup(key)?.hint ?? GROUP_HINTS.get(key) ?? ''}</Text>
      </Box>
    )
    // A group's section bar: a fold arrow, the name and the count. A rounded
    // filled bar where the pane draws images, its count brightening while the
    // pointer is on the bar, as Desktop's own section headers do; bold text in
    // the terminal.
    // `act` is a button of its own at the bar's right end.
    const groupHead = (key: string, count: number, note = '', act: JSX.Element | null = null) => {
      const arrow = folds.has(key) ? '▸' : '▾'
      // A Sessions group's title from the shared view; the other tabs' from their own table.
      const name = sessionGroup(key)?.title ?? GROUP_NAMES.get(key) ?? ''
      const scope = `bar-${key}`
      return terminal ? (
        <Box marginTop={1} columnGap={1}>
          <Button key={`grp-${key}`} plain onPress={noop}>
            <Text bold>{`${arrow} ${name}`}</Text>
            <Text dimColor>{` ${count}${note}`}</Text>
          </Button>
          {act}
        </Box>
      ) : (
        <Box paddingX="sm" marginTop="md" marginBottom="xs" {...roundFill} {...(pointer ? { hover: { scope } } : {})}>
          <Button key={`grp-${key}`} plain onPress={noop}>
            <Text dimColor>{`${arrow} `}</Text>
            <Text weight="medium">{name}</Text>
            {pointer ? (
              <Text color="inactive" hover={{ scope, color: 'text' }}>
                {` ${count}${note}`}
              </Text>
            ) : (
              <Text dimColor>{` ${count}${note}`}</Text>
            )}
          </Button>
          {act !== null && <Box flexGrow={1} />}
          {act}
        </Box>
      )
    }
    // The hairline between two rows: an image where images draw, a blank row in
    // the terminal. Where images draw, only Working and Done and stopped take it;
    // Waiting on you parts its rows with a row gap and Pull requests with a
    // small margin, as the prototype does.
    const between = (key: string) => {
      if (Image === undefined) return <Text>{' '}</Text>
      const line = hairlineSvg()
      return (
        <Box key={`div-${key}`} flexDirection="row" marginX="md">
          <Box flexDirection="column" flexGrow={1} minWidth={8}>
            <Image source={line.source} alt={line.alt} height={line.height} />
          </Box>
        </Box>
      )
    }
    const rows = (list: (JSX.Element | null)[], key: string) => list.flatMap((row, k) => (k === 0 ? [row] : [between(`${key}-${k}`), row]))

    // The context outlook (issue 545, row 8; issue 581): the bar against the window with its
    // compaction tick and large-turn dots, `<used> of <window>` beside it, then
    // `compacts at ~N` with the turns left, and the large turns, in dim lines.
    const outlookRows = (o: ContextOutlook) => {
      const image = Image !== undefined ? contextOutlookSvg(o) : undefined
      return (
        <Box flexDirection="column">
          <Box flexDirection="row" columnGap={1}>
            {Image !== undefined && image !== undefined ? (
              <Box flexDirection="column" flexGrow={1} minWidth={8}>
                <Image source={image.source} alt={image.alt} height={image.height} />
              </Box>
            ) : (
              <Box flexShrink={0}>
                <Text>
                  <Text dimColor>▕</Text>
                  <Text color={o.cls === 'hot' ? 'error' : o.cls === 'warn' ? 'warning' : 'success'}>{contextCells(o)}</Text>
                  <Text dimColor>▏</Text>
                </Text>
              </Box>
            )}
            <Box flexShrink={0}>
              <Text dimColor>{o.text}</Text>
            </Box>
          </Box>
          <Text dimColor wrap="truncate-end">
            {o.second}
          </Text>
          {o.dotsText !== undefined && (
            <Text dimColor wrap="truncate-end">
              {o.dotsText}
            </Text>
          )}
        </Box>
      )
    }

    // A sparkline row: on Desktop the image in a column Box that grows, on
    // the terminal its cells between dim end marks, each run in its colour;
    // then its text, which does not shrink.
    const sparkRow = (s: Spark) => {
      const image = Image !== undefined ? sparkSvg(s) : undefined
      return (
        <Box flexDirection="row" columnGap={1}>
          {Image !== undefined && image !== undefined ? (
            <Box flexDirection="column" flexGrow={1} minWidth={8}>
              <Image source={image.source} alt={image.alt} height={image.height} />
            </Box>
          ) : (
            <Box flexShrink={0}>
              <Text>
                <Text dimColor>▕</Text>
                {sparkRuns(s).map(r => (
                  <Text color={r.tone}>{r.text}</Text>
                ))}
                <Text dimColor>▏</Text>
              </Text>
            </Box>
          )}
          <Box flexShrink={0}>
            <Text>{s.text}</Text>
          </Box>
        </Box>
      )
    }

    // One card, a compact row: its checkbox (none on an idle card, whose
    // mark is its full-size ○ and title bold); the status dot, title, hover
    // actions (always shown in the terminal), live state and age, and on
    // Desktop `⋯`; on Desktop a second line with the PR pill and, at the right,
    // the settings line as the card holds it (in the terminal the pill sits on
    // the first line and the settings line under it); and the latest report
    // since the pane opened. Then,
    // on an idle or working card, the view icons (words in the terminal)
    // and the chosen view: the ◆ cache bar with its short text and the dim
    // line under it, or the ◆ warmth line, dim, when there is no bar; the ◆
    // context row, drawn as the context outlook's bar when the card has an
    // outlook (a known window and 2 or more calls), else as the plain meter when
    // the card's model has a known window. Burn rate: its sparkline and
    // rate, or the cache line's reason when the transcript is too large,
    // shared or not found. Context (the `trend` view, shown only with an
    // outlook): the outlook, a bar against the window with a compaction tick
    // and large-turn dots, `<used> of <window>` beside it, and `compacts at ~N`
    // with the turns left under it.
    // A done or stopped card draws no views, ◆ line, bar, meter or sparkline: a
    // finished session's cache and context mean nothing. No card draws a nudge to
    // reply or hand off (issue 581).
    // Whether Open has somewhere to go: a session's own link, or a Codex member's chat.
    const opens = (c: Card) => appLink(c, undefined) !== undefined || canOpenSaid(said.of(c))
    // The owner's terminal for a member (docs/adr/0094). A phone opens no window on the computer, so it is offered none.
    const isPhone = e.surface === 'mobile'
    /** What the open question asks of the member, while its press would still do it: another surface may have asked it, or the owner closed the window. */
    const terminalAskOf = ({ id, acts }: ViewMember): TerminalAct | undefined =>
      shared.terminalAsked?.id === id && acts.includes(shared.terminalAsked.act) && (shared.terminalAsked.act === 'take_back' || !isPhone) ? shared.terminalAsked.act : undefined
    const terminalButton = (member: ViewMember, place: string) => {
      const offered = member.acts.includes('take_back') ? ['ask-back', 'Take back'] : member.acts.includes('terminal') && !isPhone ? ['ask-open', 'Open in terminal'] : undefined
      if (offered === undefined || atTerminal.has(member.id) || terminalAskOf(member) !== undefined) return null
      return (
        <Box marginLeft={2}>
          <Button key={`terminal-${offered[0]}-${place}-${member.id}`} plain dimColor onPress={noop}>
            {offered[1]}
          </Button>
        </Box>
      )
    }
    const terminalRows = (member: ViewMember, place: string) => {
      const name = oneLine(member.name, 40)
      const under = atTerminal.get(member.id)
      const act = terminalAskOf(member)
      const isAsked = act !== undefined && under === undefined
      if (member.inTerminal !== undefined) shared.terminalCommands.delete(member.id)
      const byHand = isPhone ? undefined : shared.terminalCommands.get(member.id)
      return (
        <Box flexDirection="column">
          {under !== undefined && <Text dimColor>{under === 'terminal' ? 'Opening a terminal window on the computer that runs Brigade.' : 'Ending the program in the terminal.'}</Text>}
          {member.inTerminal !== undefined && under === undefined && !isAsked && (
            <Text dimColor wrap="wrap">
              {member.acts.includes('take_back') ? 'Close the terminal, or press Take back. If you start another conversation in that window, Brigade takes back this one. It keeps a model or effort that you pick there. In Claude Code and Antigravity, the pick counts after one message.' : 'It is on its way back from your terminal.'}
            </Text>
          )}
          {isAsked && <Text wrap="wrap">{act === 'terminal' ? (openingAsks({ ...member, name }) ?? 'Open it in a terminal now?') : takingBackAsks({ name })}</Text>}
          {isAsked && (
            <Box flexDirection="row" columnGap={2}>
              <Button key={`terminal-${act === 'terminal' ? 'open' : 'back'}-${place}-${member.id}`} onPress={noop}>
                {act === 'terminal' ? 'Open it' : 'Take it back'}
              </Button>
              <Button key={`terminal-no-${place}-${member.id}`} plain dimColor onPress={noop}>
                Cancel
              </Button>
            </Box>
          )}
          {byHand !== undefined && byHand.until > now && <Text wrap="wrap">{byHand.said}</Text>}
          {byHand !== undefined && byHand.until > now && <Text wrap="wrap">{byHand.command}</Text>}
        </Box>
      )
    }
    // What a member wrote, under its card (brigade-panel C35): a
    // button, and the newest messages as text alone. `place` keeps two cards' keys apart.
    const messagesOf = (member: ViewMember | undefined, place: string) => {
      if (member === undefined) return null
      const opened = shared.openedMember?.id === member.id ? shared.openedMember : undefined
      const { rows: shownRows, hasMore } = newest(opened?.kept ?? { messages: [], isCut: false })
      const none = opened?.kept === undefined ? "The messages can't be read now." : member.isLive ? 'It has written nothing yet.' : 'No messages are kept of it.'
      const pinnedStage = member.isLive && member.stage ? member.stage : undefined
      const liveNow = member.state === 'working' && member.now ? member.now : undefined
      return (
        <Box flexDirection="column">
          <Box flexDirection="row">
            <Button key={`messages-${place}-${member.id}`} plain dimColor onPress={noop}>
              {opened === undefined ? '▸ Messages' : '▾ Messages'}
            </Button>
            {terminalButton(member, place)}
          </Box>
          {terminalRows(member, place)}
          {opened !== undefined && pinnedStage !== undefined && <Text dimColor wrap="wrap">{`Stage: ${pinnedStage}`}</Text>}
          {opened !== undefined && shownRows.length === 0 && (liveNow === undefined || opened?.kept === undefined) && <Text dimColor>{none}</Text>}
          {opened !== undefined &&
            shownRows.map(({ at, lines }) => (
              <Box flexDirection="column" marginBottom={1}>
                <Text dimColor>{ageText(at, now) ?? ''}</Text>
                {lines.map(line => (
                  <Text wrap="wrap">{line === '' ? ' ' : line}</Text>
                ))}
              </Box>
            ))}
          {opened !== undefined && liveNow !== undefined && (
            <Text dimColor wrap="wrap">{`◐ ${liveNow.label} · ${elapsedText(liveNow.since, now) ?? '0s'}`}</Text>
          )}
          {/* The owner's box (GRIM-541): Enter sends, Shift+Enter makes a new line, Esc gives the keys back to the prompt. */}
          {opened !== undefined && member.isLive && Input !== undefined && (
            <Input
              key={`send-${place}-${member.id}-${sent.get(member.id) ?? 0}`}
              rows={3}
              label="Your lead sees it too"
              placeholder={`Write to ${oneLine(member.name, 40)}`}
              submitLabel={isSending ? 'sending' : 'send'}
              onSubmit={noop}
            />
          )}
          {opened !== undefined && !member.isLive && <Text dimColor>{`${oneLine(member.name, 40)} has ended, so it takes no message.`}</Text>}
          {/* The panel in a browser is there on Windows, macOS and Linux (ADR 0021). */}
          {opened !== undefined && hasMore && <Text dimColor>{recordsAt !== undefined ? 'More is in /brigade browser.' : 'Older messages are not shown here.'}</Text>}
        </Box>
      )
    }
    // Dismiss on a finished row itself, with no menu to open first (GRIM-170).
    const dismissButton = (i: number, title: string) => (
      <Box flexShrink={0}>
        <Button key={keyFor('dismiss', i, title)} plain dimColor onPress={noop}>
          Dismiss
        </Button>
      </Box>
    )
    // The terminal's checkbox.
    const checkbox = (i: number, title: string) => (
      <Box flexShrink={0}>
        {picks.has(title) ? (
          <Button key={keyFor('pick', i, title)} onPress={noop}>
            ✓
          </Button>
        ) : (
          <Button key={keyFor('pick', i, title)} dimColor onPress={noop}>
            {UNTICKED_TERMINAL}
          </Button>
        )}
      </Box>
    )
    // On a desktop the dot is the checkbox, drawn as a to-do's is: a circle in the status
    // colour, a tick once selected, in a slot that keeps the title still.
    const dotBox = (i: number, title: string, color: string | undefined) => (
      <Box width={CHECK_CELLS_DESKTOP} flexShrink={0}>
        <Button key={keyFor('pick', i, title)} plain onPress={noop}>
          <Text color={color}>{picks.has(title) ? '✓' : '○'}</Text>
        </Button>
      </Box>
    )
    // A member with no roster card: what its record says, Open for a Codex one, Messages, and
    // Dismiss once it has ended, since each other act of the pane's is on a roster card.
    const memberCard = (c: MemberRow, i: number) => {
      const { member, status } = c
      const ended = isFinished(c)
      const look = movedLook(c, moves) ?? statusOf(status)
      const age = ageText(member.stateAt, now)
      const word = member.inTerminal === undefined ? member.state : look?.word
      return (
        <Box flexDirection="row" columnGap={1} paddingX={terminal ? 0 : 'md'} paddingY={terminal ? 0 : 'sm'}>
          {/* Where a roster card has its checkbox on the terminal. */}
          {terminal && (ended ? checkbox(i, c.title) : <Box flexShrink={0} width={CHECK_CELLS_TERMINAL} />)}
          <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
            <Box flexDirection="row" columnGap={1} alignItems="center">
              {ended && !terminal ? (
                dotBox(i, c.title, look?.color)
              ) : (
                // A desktop draws a roster card's circle, with no checkbox, so a working member
                // shows the mark a working roster card does whatever its harness (GRIM-234).
                <Box flexShrink={0} {...(terminal ? {} : { width: CHECK_CELLS_DESKTOP })}>
                  <Text color={look?.color}>{terminal ? look?.glyph : '○'}</Text>
                </Box>
              )}
              <Box flexGrow={1} flexShrink={1} minWidth={0}>
                <Text weight={look === IDLE_LOOK ? 'bold' : 'semibold'} wrap="truncate-end">
                  {member.name}
                </Text>
              </Box>
              <Box flexShrink={0}>
                <Text color={word === 'failed' || word === 'not answering' ? 'error' : look?.color}>{word}</Text>
              </Box>
              {age !== undefined && (
                <Box flexShrink={0}>
                  <Text dimColor tabular>
                    {age}
                  </Text>
                </Box>
              )}
              {canOpenSaid({ member }) && (
                <Box flexShrink={0}>
                  <Button key={keyFor('chat', i, member.id)} plain dimColor onPress={noop}>
                    Open
                  </Button>
                </Box>
              )}
              {ended && dismissButton(i, c.title)}
            </Box>
            <Text dimColor wrap="truncate-end">
              {[member.harness, member.repository, member.issue].filter(Boolean).join(' · ')}
            </Text>
            {messagesOf(member, 'm')}
          </Box>
        </Box>
      )
    }
    const card = ({ c, i }: { c: Card | MemberRow; i: number }) => {
      if ('member' in c) return memberCard(c, i)
      const look = statusOf(c.status)
      if (look === undefined) return null
      const its = said.of(c)
      const { warmth: warm, meter: measured, compactAt, model } = figuresOf(c.title, its)
      const working = doing(its)
      // The look the card draws with; its dot stays the head chef's, except an
      // idle move's, which takes the idle look.
      const markLook = movedLook(c, moves) ?? look
      // The session's own live word; with no snapshot, or a member that failed or is not answering, the card's.
      const state = its === undefined || markLook.color === 'error' || its.member?.inTerminal !== undefined ? { text: markLook.word, color: markLook.color } : liveState(working)
      const group = markLook.group
      const ended = group === 'finished'
      const views = ended ? [] : cardViews(warm, measured)
      const chosen = ended ? undefined : chosenView(tabChoices, c.title, views)
      const warmLine = ended ? undefined : warmthLine(warm, working, now)
      const bar = chosen === 'cache' ? cacheBar(warm, working, now) : undefined
      const image = bar !== undefined && Image !== undefined ? cacheBarSvg(bar) : undefined
      // The one context bar (issue 581): the cache tab's ◆ context row draws the
      // outlook's bar when the card has an outlook, else the plain meter.
      const rowOutlook = chosen === 'cache' ? contextOutlook(measured, compactAt) : undefined
      const meter = chosen === 'cache' && rowOutlook === undefined ? contextMeter(measured) : undefined
      const meterImage = meter !== undefined && Image !== undefined ? contextMeterSvg(meter) : undefined
      const rowOutlookImage = rowOutlook !== undefined && Image !== undefined ? contextOutlookSvg(rowOutlook) : undefined
      const reason = chosen === 'burn' && isReason(warm) ? warmLine?.text : undefined
      const burn = chosen === 'burn' && reason === undefined ? burnRate(measured, now) : undefined
      const outlook = chosen === 'trend' ? contextOutlook(measured, compactAt) : undefined
      // The cache block's value column: as wide as its longest text, so the
      // cache bar and the context bar end at the same place. Each value
      // starts at the column's left edge, one gap after its bar, as each bar
      // sits one gap after its label.
      const record = warm
      const sizeOnly = bar !== undefined && meter === undefined && rowOutlook === undefined && record?.kind === 'call' ? sizeText(record.tokens) : undefined
      const valueCells = Math.max(bar?.text.length ?? 0, meter?.text.length ?? 0, rowOutlook?.text.length ?? 0, sizeOnly?.length ?? 0)
      // Where images draw, the text is proportional and narrower than its
      // cell count, so a fixed column leaves room after each value: there
      // each value takes its own width and its bar grows to meet it. The
      // width is left out, not handed undefined, as a precaution: the plugin
      // test harness drops undefined props, so no test can tell the two apart.
      const valueWidth = Image === undefined ? { width: valueCells } : {}
      const report = last(c.title)
      // An idle card has no checkbox: its dot is full size and its title bold.
      const needs = markLook === IDLE_LOOK
      const canOpen = opens(c)
      const scope = `row-${i}-${slug(c.title)}`
      // The lead's own line cannot know that a resume left its member on another model or effort: the service's says it (GRIM-617).
      const shownSettings = settingsOrModel(its?.member?.isLive && isOffStart(its.settings) ? its.settings : c.settings, model)
      const short = compactSettings(shownSettings)
      // The settings mark on the Desktop second line's right (issue 545, row 9): the compact
      // mark at rest (`S·M`), the full line in the popover; `?` when the card holds none.
      const settingsLine = short.text
      const harness = its?.member?.harness ?? harnessName()
      const age = ageText(its?.member?.inTerminal ?? c.since, now)
      // The card's first pull request draws its pill (GRIM-415: the rest show in Pull requests).
      const cardPulls = cardPrs(c)
      const first = cardPulls[0]
      const number = first?.pr
      const answer = first === undefined ? undefined : saidOf(c, first, 0)
      // GRIM-415 (design B): two or more draw one chip, which opens a list of them.
      const pullAnswers = cardPulls.map((p, k) => saidOf(c, p, k))
      const reviews = pullAnswers.map(a => a?.review)
      // Desktop only: the other surfaces draw no quick button (issue 223).
      const quick = quickSurface(surface) ? quickOf(moves)(c) : undefined
      const repo = first === undefined ? undefined : pullRepo(first, answer)
      const href = number === undefined || repo === undefined ? undefined : prUrl(repo, number)
      // For a card that names a repository, that repository, drawn beside the
      // pill; on Desktop the second line is the settings label, the pill, then
      // the repository, left-aligned (#513 S7, PR 537's amendment). gh's spelling
      // once it answered, else the card's.
      const namedRepo = first?.repo === undefined ? undefined : repo
      // Desktop's `⋯` menu and its settings popover (issue 513, S5, S7, S8):
      // each opens downward from its opener, one at a time, on every card (issue 598).
      const pop = { top: 1 }
      const canSplit = toolSession(c) !== undefined
      const items = [...(canOpen ? [['openlink', 'Open']] : []), ...(canSplit ? [['split', 'Split']] : []), ...(!ended && canDismiss(markLook.word, 'desktop') ? [['dismiss', 'Dismiss'] as const] : [])] as const
      // One menu item (#513 S5; the approved prototype): a round clear border, one soft hover on
      // the item and no other, and a press layer over the whole row.
      const menuItem = (verb: string, label: string) => (
        <Box key={`item-${keyFor(verb, i, c.title)}`} borderStyle="round" borderColor={CLEAR_INK} paddingX={1} paddingY={0} overflow="hidden" hover={{ backgroundColor: MENU_HOVER }}>
          <Text size="footnote">{label}</Text>
          <Box position="absolute" top={0} left={0} right={-100} bottom={0} flexDirection="column" overflow="hidden">
            <Button key={keyFor(verb, i, c.title)} plain onPress={noop}>
              <Text color={CLEAR_INK}>{' '.repeat(PRESS_CELLS)}</Text>
            </Button>
          </Box>
        </Box>
      )
      // The card's quick action (Ask lead, Merge, Clean up) is a menu item, so no action button sits
      // beside the `⋯` (issue 598); its key and press are as they were.
      const quickItem = () => {
        if (quick === undefined) return null
        const key = `${keyFor('quick', i, c.title)}-${quick.action}-${quickDigest(quick.action, c.title, quick.line)}`
        return (
          <Box key={`item-${key}`} borderStyle="round" borderColor={CLEAR_INK} paddingX={1} paddingY={0} overflow="hidden" hover={{ backgroundColor: MENU_HOVER }}>
            <Text size="footnote">{quick.label}</Text>
            <Box position="absolute" top={0} left={0} right={-100} bottom={0} flexDirection="column" overflow="hidden">
              <Button key={key} plain onPress={noop}>
                <Text color={CLEAR_INK}>{' '.repeat(PRESS_CELLS)}</Text>
              </Button>
            </Box>
          </Box>
        )
      }
      const popRows = () => (
        <Box position="absolute" {...pop} right={0} width={13} flexDirection="column" alignItems="stretch" {...MENU_LOOK} paddingX="xs" paddingY="xs">
          {quick !== undefined && quickItem()}
          {items.map(([verb, label]) => menuItem(verb, label))}
        </Box>
      )
      const popText = (text: string) => (
        <Box position="absolute" {...pop} right={0} width={Math.min(36, short.full.length + 6)} {...MENU_LOOK} paddingX="sm" paddingY="xs">
          <Text size="footnote" wrap="truncate-end">
            {text}
          </Text>
        </Box>
      )
      const menuOpen = popLive && popped?.kind === 'menu' && popped.place === i
      const prsOpen = popLive && popped?.kind === 'prs' && popped.place === i
      // The chip's list: each pull request's pill with its mark, its press opening that one, and
      // its title. Drawn only while the chip's popover is open.
      const prsPop = () => (
        <Box position="absolute" {...pop} right={0} width={36} flexDirection="column" {...MENU_LOOK} paddingX="sm" paddingY="xs">
          {cardPulls.map((p, k) => {
            const a = pullAnswers[k]
            const state = pillState(a?.state, p.prState)
            const where = pullRepo(p, a)
            return (
              <Box key={`prs-row-${k}`} flexDirection="row" columnGap={1} alignItems="center">
                <Box flexShrink={0}>{where === undefined || prUrl(where, p.pr) === undefined ? pill(p.pr, state, a?.review) : pillLayer(`${keyFor('pill', i, c.title)}-${k}`, p.pr, state, a?.review)}</Box>
                <Box flexGrow={1} flexShrink={1} minWidth={0}>
                  <Text size="footnote" wrap="truncate-end">
                    {[a?.review === undefined ? 'no review' : REVIEW_LOOKS.get(a.review)?.words, a?.title].filter(x => x !== undefined).join(' · ')}
                  </Text>
                </Box>
              </Box>
            )
          })}
        </Box>
      )
      const chip = cardPulls.length > 1 && Image !== undefined ? prChipSvg(reviews) : undefined
      const setOpen = popLive && popped?.kind === 'set' && popped.place === i
      // A finished row whose menu would be empty has none: its Dismiss is on the row.
      const menuButton = quick === undefined && items.length === 0 ? null : (
        <Box position="relative" flexShrink={0}>
          <Button key={keyFor('menu', i, c.title)} plain dimColor onPress={noop}>
            ⋯
          </Button>
          {menuOpen && popRows()}
        </Box>
      )
      // While a popover is open the pill drops its press layer: a positioned element later in the
      // tree paints over the popover, and a plain image does not (issue 598). It keeps its size.
      const pillBlock =
        number === undefined ? null : chip !== undefined && pointer && Image !== undefined ? (
          // The chip, with a press layer that toggles its list. As the pill's, it has none while another
          // popover is open; its own list is drawn after it, so it paints over the layer.
          <Box position="relative" flexShrink={0}>
            <Box overflow="hidden">
              <Image source={chip.source} alt={chip.alt} width={chip.width} height={chip.height} />
              {(!popLive || prsOpen) && (
                <Box position="absolute" top={0} left={0} right={-100} bottom={0} flexDirection="column" overflow="hidden">
                  <Button key={keyFor('prs', i, c.title)} plain onPress={noop}>
                    <Text color={CLEAR_INK}>{' '.repeat(PRESS_CELLS)}</Text>
                  </Button>
                </Box>
              )}
            </Box>
            {prsOpen && prsPop()}
          </Box>
        ) : cardPulls.length > 1 ? (
          // The terminal, and any surface that draws no images: the chip in words.
          <Box flexShrink={0}>
            <Text dimColor>{prChipWords(reviews)}</Text>
          </Box>
        ) : (
          <Box flexShrink={0}>
            {href !== undefined && pointer && popLive ? (
              // The same wrapper as pillLayer's, with no positioned box and no press layer, so the card keeps its height.
              <Box overflow="hidden">{pill(number, pillState(answer?.state, first?.prState), answer?.review)}</Box>
            ) : href !== undefined && pointer ? (
              pillLayer(keyFor('pill', i, c.title), number, pillState(answer?.state, first?.prState), answer?.review)
            ) : href !== undefined && Image === undefined ? (
              linkedNumber(number, pillState(answer?.state, first?.prState), href, answer?.review)
            ) : (
              pill(number, pillState(answer?.state, first?.prState), answer?.review)
            )}
          </Box>
        )
      // The actions: in the terminal always shown; an idle card has
      // no Dismiss there (canDismiss). Desktop has the menu instead.
      const offersDismiss = canDismiss(markLook.word, 'terminal')
      const actions =
        pointer ? null : canOpen || offersDismiss ? (
          <Box flexShrink={0} flexDirection="row" columnGap={1}>
            {canOpen && (
              <Button key={keyFor('open', i, c.title)} plain dimColor onPress={noop}>
                Open
              </Button>
            )}
            {offersDismiss && (
              <Button key={keyFor('dismiss', i, c.title)} plain dimColor onPress={noop}>
                Dismiss
              </Button>
            )}
          </Box>
        ) : null
      return (
        <Box flexDirection="column" paddingX={terminal ? 0 : 'md'} paddingY={terminal ? 0 : 'sm'} {...hoverFill(scope)}>
          <Box flexDirection="row" columnGap={1} alignItems="center">
            {/* The checkbox: its own key and its own word, so a press on it
                is never a to-do's tick. An idle card has
                none: the bar's one action, Dismiss, never takes it.
                On the terminal only; on a desktop the status mark below is
                the checkbox. */}
            {terminal && checkbox(i, c.title)}
            <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
              <Box flexDirection="row" columnGap={1} alignItems="center">
                {/* The status mark in the status colour. On a desktop a waiting
                    card's is a full-size dot and its title is bold; any other
                    card's is its checkbox, below. The terminal draws the status
                    glyph, which reads without colour. */}
                <Box flexShrink={0}>
                  {terminal ? (
                    <Text color={markLook.color}>{markLook.glyph}</Text>
                  ) : (
                    dotBox(i, c.title, markLook.color)
                  )}
                </Box>
                <Box flexGrow={1} flexShrink={1} minWidth={0}>
                  <Text weight={needs ? 'bold' : 'semibold'} wrap="truncate-end">
                    {oneLine(nameOf(c), 80)}
                  </Text>
                </Box>
                {actions}
                {!pointer && pillBlock}
                {namedRepo !== undefined && number !== undefined && !pointer && (
                  <Box flexShrink={0}>
                    <Text dimColor>{namedRepo}</Text>
                  </Box>
                )}
                {href !== undefined && Image !== undefined && !pointer && number !== undefined && linkArrow(href)}
                <Box flexShrink={0}>
                  {/* Idle on a working card is bold as well as amber: the flip
                      from busy is the owner's cue (owner decision q1 A on #287). */}
                  {c.status === 'working' && state.text === 'idle' ? (
                    <Text bold color={state.color}>
                      {state.text}
                    </Text>
                  ) : (
                    <Text color={state.color}>{state.text}</Text>
                  )}
                </Box>
                {age !== undefined && (
                  <Box flexShrink={0}>
                    <Text dimColor tabular>
                      {age}
                    </Text>
                  </Box>
                )}
                {pointer && ended && canDismiss(markLook.word, 'desktop') && dismissButton(i, c.title)}
                {pointer && menuButton}
              </Box>
              {!pointer && (
                <Text dimColor wrap="truncate-end">
                  {`${harness} · ${short.full}`}
                </Text>
              )}
              {/* Desktop's second block (#513 S7, the owner's layout): the work line and the report at
                  the left; at the right, under the `⋯`, the settings label and under it the PR pill. */}
              <Box flexDirection="row" columnGap={1}>
                <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
                  {/* The card's work line, which carries the reason a session needs the owner (issue 545, row 11). */}
                  {pointer && (
                    <Text dimColor wrap="truncate-end">
                      {[harness, oneLine(String(c.work ?? ''), 200)].filter(part => part !== '').join(' · ')}
                    </Text>
                  )}
                  {report !== undefined && (
                    <Text dimColor size="footnote" wrap="truncate-end">
                      {report.at} → {report.line}
                    </Text>
                  )}
                </Box>
                {pointer && (
                  <Box flexDirection="column" alignItems="flex-end" flexShrink={0}>
                    <Box position="relative">
                      <Button key={keyFor('set', i, c.title)} plain dimColor onPress={noop}>
                        <Text mono>{settingsLine}</Text>
                      </Button>
                      {setOpen && popText(settingsPopover(shownSettings))}
                    </Box>
                    {views.length < 2 && pillBlock}
                  </Box>
                )}
              </Box>
            </Box>
          </Box>
          <Box flexDirection="column" marginTop={1}>
            {/* The views: icons with tooltips on Desktop, words in the
                terminal, the chosen one primary and the others dim. Two
                branches, never a prop handed false: Desktop refuses
                plain={false} and skips the whole render. */}
            {views.length >= 2 && (
              <Box flexDirection="row" columnGap={1} marginBottom={1} alignItems="center">
                {views.map(v => {
                  const tab =
                    v === chosen ? (
                      <Button key={`${keyFor('tab', i, c.title)}-${v}`} variant="primary" onPress={noop}>
                        {pointer ? (VIEW_ICONS.get(v) ?? '?') : `● ${VIEW_LABELS.get(v) ?? ''}`}
                      </Button>
                    ) : (
                      <Button key={`${keyFor('tab', i, c.title)}-${v}`} dimColor onPress={noop}>
                        {pointer ? (VIEW_ICONS.get(v) ?? '?') : (VIEW_LABELS.get(v) ?? '')}
                      </Button>
                    )
                  // Desktop positions a Box that holds an absolute one, and paints it over what came
                  // before. So while a popover is open a view button keeps its wrapper and drops only
                  // its tooltip, which would lift it over the popover (issue 608, GRIM-23).
                  return popLive ? <Box>{tab}</Box> : tip(`tab-${i}-${v}`, tab, VIEW_LABELS.get(v) ?? '')
                })}
                {/* On Desktop the PR pill sits at the right of this row, level with the view buttons. */}
                {pointer && <Box flexGrow={1} flexShrink={1} minWidth={0} />}
                {pointer && pillBlock}
              </Box>
            )}
            {/* The burn rate or the context outlook, or the burn view's reason
                line, then one row before the next. */}
            {chosen !== undefined && chosen !== 'cache' && (reason !== undefined || burn !== undefined || outlook !== undefined) && (
              <Box flexDirection="column" marginBottom={1}>
                {reason !== undefined && (
                  <Text dimColor wrap="truncate-end">
                    {reason}
                  </Text>
                )}
                {burn !== undefined && sparkRow(burn)}
                {outlook !== undefined && outlookRows(outlook)}
              </Box>
            )}
            {/* The cache block. Where images draw, the image takes the room
                between the label and its text, which do not shrink, so on a
                narrow pane the bar shrinks to its minimum, not the text; the
                image, placed in percentages, spans a column Box that grows.
                The terminal's 16 cells keep their width. */}
            {chosen === 'cache' && (bar !== undefined || warmLine !== undefined || meter !== undefined || rowOutlook !== undefined) && (
              <Box flexDirection="column" marginBottom={1}>
                {bar !== undefined && (
                  <Box flexDirection="row" columnGap={1}>
                    <Box flexShrink={0} width={LABEL_CELLS}>
                      <Text dimColor>◆ cache</Text>
                    </Box>
                    {Image !== undefined && image !== undefined ? (
                      <Box flexDirection="column" flexGrow={1} minWidth={8}>
                        <Image source={image.source} alt={image.alt} height={image.height} />
                      </Box>
                    ) : (
                      <Box flexShrink={0}>
                        <Text>
                          <Text dimColor>▕</Text>
                          <Text color={bar.tone}>{cacheCells(bar)}</Text>
                          <Text dimColor>▏</Text>
                        </Text>
                      </Box>
                    )}
                    <Box flexShrink={0} {...valueWidth} justifyContent="flex-start">
                      <Text color={bar.tone}>{bar.text}</Text>
                    </Box>
                  </Box>
                )}

                {bar === undefined && warmLine !== undefined && (
                  <Text dimColor wrap="truncate-end">
                    {meter !== undefined || rowOutlook !== undefined ? withoutSize(warmLine.text) : warmLine.text}
                  </Text>
                )}
                {rowOutlook !== undefined && (
                  <Box flexDirection="row" columnGap={1}>
                    <Box flexShrink={0} width={LABEL_CELLS}>
                      <Text dimColor>◆ context</Text>
                    </Box>
                    {Image !== undefined && rowOutlookImage !== undefined ? (
                      <Box flexDirection="column" flexGrow={1} minWidth={8}>
                        <Image source={rowOutlookImage.source} alt={rowOutlookImage.alt} height={rowOutlookImage.height} />
                      </Box>
                    ) : (
                      <Box flexShrink={0}>
                        <Text>
                          <Text dimColor>▕</Text>
                          <Text color={rowOutlook.cls === 'hot' ? 'error' : rowOutlook.cls === 'warn' ? 'warning' : 'success'}>{contextCells(rowOutlook)}</Text>
                          <Text dimColor>▏</Text>
                        </Text>
                      </Box>
                    )}
                    <Box flexShrink={0} {...valueWidth} justifyContent="flex-start">
                      {rowOutlook.cls === 'done' ? <Text>{rowOutlook.text}</Text> : <Text color={rowOutlook.cls === 'hot' ? 'error' : 'warning'}>{rowOutlook.text}</Text>}
                    </Box>
                  </Box>
                )}
                {meter !== undefined && (
                  <Box flexDirection="row" columnGap={1}>
                    <Box flexShrink={0} width={LABEL_CELLS}>
                      <Text dimColor>◆ context</Text>
                    </Box>
                    {Image !== undefined && meterImage !== undefined ? (
                      <Box flexDirection="column" flexGrow={1} minWidth={8}>
                        <Image source={meterImage.source} alt={meterImage.alt} height={meterImage.height} />
                      </Box>
                    ) : (
                      <Box flexShrink={0}>
                        <Text>
                          <Text dimColor>▕</Text>
                          <Text color={meter.tone}>{contextCells(meter)}</Text>
                          <Text dimColor>▏</Text>
                        </Text>
                      </Box>
                    )}
                    <Box flexShrink={0} {...valueWidth} justifyContent="flex-start">
                      {meter.cls === 'done' ? <Text>{meter.text}</Text> : <Text color={meter.tone}>{meter.text}</Text>}
                    </Box>
                  </Box>
                )}
                {/* No known window, so no meter: the context row keeps its
                    size, with the bar's room left empty (#287). */}
                {bar !== undefined && meter === undefined && sizeOnly !== undefined && (
                  <Box flexDirection="row" columnGap={1}>
                    <Box flexShrink={0} width={LABEL_CELLS}>
                      <Text dimColor>◆ context</Text>
                    </Box>
                    {Image !== undefined ? (
                      <Box flexGrow={1} minWidth={8} />
                    ) : (
                      <Box flexShrink={0}>
                        <Text>{' '.repeat(CACHE_CELLS + 2)}</Text>
                      </Box>
                    )}
                    <Box flexShrink={0} {...valueWidth} justifyContent="flex-start">
                      <Text>{sizeOnly}</Text>
                    </Box>
                  </Box>
                )}
              </Box>
            )}
          </Box>
          {messagesOf(its?.member, String(i))}
        </Box>
      )
    }

    // A to-do: its checkbox (its own key), its text and, for one that names a
    // session the pane can open, Open.
    // A text of a member's, its input above all, drawn whole (brigade-panel C28): every character,
    // no cut or collapse, each hidden one as an escape in the error colour, a line per line feed.
    const whole = (raw: string, key: string, dim = false) =>
      drawnInput(raw).lines.map((pieces, n) => (
        <Text key={`${key}-${n}`} wrap="wrap" dimColor={dim}>
          {pieces.length === 0
            ? ' '
            : pieces.map((p, m) =>
                p.isEscape ? (
                  <Text key={`${key}-${n}-${m}`} color="error">
                    {p.text}
                  </Text>
                ) : (
                  p.text
                ),
              )}
        </Text>
      ))
    // A request to rejoin: its facts, what is not known of them, and Admit and Refuse.
    const rejoinRow = (w: Waiting) => {
      const says = rejoinOf(w, ownerWaits.filter(one => one.is === 'rejoin' && one.member === w.member && one.id !== w.id).length)
      const allow = allowOf(w, undefined, shared.keyLack, isCopyOff())
      return (
        <Box key={`wait-${w.id}`} flexDirection="column" paddingX={terminal ? 0 : 'md'}>
          {whole(says.title, `wt-${w.id}`)}
          {whole(says.facts, `wf-${w.id}`, true)}
          <Text color="warning" wrap="wrap">
            {says.warning}
          </Text>
          {says.more !== undefined && (
            <Text color="warning" wrap="wrap">
              {says.more}
            </Text>
          )}
          <Text dimColor wrap="wrap">
            {allow.canAllow ? says.effect : allow.why}
          </Text>
          {allow.canAllow && (
            <Box flexDirection="row" flexWrap="wrap" columnGap={2}>
              <Button key={waitKey('allow', w.id)} variant="primary" onPress={noop}>
                Admit
              </Button>
              <Button key={waitKey('refuse', w.id)} onPress={noop}>
                Refuse
              </Button>
            </Box>
          )}
        </Box>
      )
    }
    // A held request or a list entry under Waiting on you: who and what, the lead's note, the
    // facts, then the input on Show input, and Allow once that input has been shown.
    const waitRow = (w: Waiting) => {
      if (w.is === 'rejoin') return rejoinRow(w)
      const shown = shared.shownInputs.get(w.id)
      const allow = allowOf(w, shown, shared.keyLack, isCopyOff())
      const hidden = shown === undefined ? 0 : drawnInput(shown.input).hidden
      return (
        <Box key={`wait-${w.id}`} flexDirection="column" paddingX={terminal ? 0 : 'md'}>
          {whole(headOf(w), `wt-${w.id}`)}
          {w.note !== undefined && whole(`The lead's note: ${w.note}`, `wn-${w.id}`, true)}
          <Text dimColor wrap="wrap">
            {factsOf(w)}
          </Text>
          {shown !== undefined && (
            <Box flexDirection="column" marginTop={terminal ? 0 : 'sm'} borderStyle={terminal ? undefined : 'round'} paddingX={terminal ? 0 : 'sm'}>
              {whole(shown.input, `wi-${w.id}`)}
              {hidden > 0 && (
                <Text color="error" wrap="wrap">
                  {`${hidden} hidden ${hidden === 1 ? 'character' : 'characters'}, each drawn as \\u{…} in this colour.`}
                </Text>
              )}
            </Box>
          )}
          <Box flexDirection="row" flexWrap="wrap" columnGap={2}>
            {w.isKept && (
              <Button key={waitKey(shown === undefined ? 'show' : 'hide', w.id)} plain dimColor onPress={noop}>
                {shown === undefined ? 'Show input' : 'Hide input'}
              </Button>
            )}
            {allow.canAllow ? (
              <Button key={waitKey('allow', w.id)} variant="primary" onPress={noop}>
                {w.is === 'request' ? 'Allow once' : 'Allow with a one-time pass'}
              </Button>
            ) : null}
            <Button key={waitKey(w.is === 'request' ? 'deny' : 'leave', w.id)} onPress={noop}>
              {w.is === 'request' ? 'Deny' : 'Leave'}
            </Button>
          </Box>
          {!allow.canAllow && (
            <Text dimColor wrap="wrap">
              {allow.why}
            </Text>
          )}
          {shared.waitSaid.has(w.id) && (
            <Text color="warning" wrap="wrap">
              {shared.waitSaid.get(w.id)}
            </Text>
          )}
        </Box>
      )
    }
    const todoRow = ({ t, i }: { t: (typeof todos)[number]; i: number }) => {
      const isTicked = crossed.has(t.id)
      // A to-do's link (issue 560), parsed again at each draw from the roster as read: what is
      // drawn and keyed is the address rebuilt from the parse, never the stored string, and a
      // string the pattern refuses draws nothing. The label names the repository and wraps
      // whole, never cut; the text above it is the one that is cut. A link with an anchor
      // (issue 567) is the engine's Link on every surface, Desktop included: no `gh` command
      // takes the anchor, so it has no button, and its label and address come from this one parse.
      // Only a pull request link without an anchor is a button (the-pact#580: no `gh` run opens an
      // issue). A Linear identifier (the-pact#580) draws its label alone with no workspace; with a
      // slug set it is the same button on Desktop and the engine's Link on the built address
      // elsewhere, and with none it is that label as plain text, with no press and no address.
      // A plain link (brigade-panel C29) draws as a Linear link with a slug does: its label is its
      // host in full, then the start of its path; its address is the checked one, a button on
      // Desktop and the engine's Link elsewhere.
      const linkParts = parseLink(t.link)
      const linearParts = linkParts === undefined ? parseLinear(t.link) : undefined
      const plainParts = linkParts === undefined && linearParts === undefined ? parsePlainLink(t.link) : undefined
      const linkHref = linkParts !== undefined ? linkUrl(linkParts) : plainParts !== undefined ? plainParts.url : linearUrl(linearParts, linearSlugValue)
      const linkText =
        linkParts !== undefined ? linkLabel(linkParts) : linearParts !== undefined ? linearLabel(linearParts) : plainParts !== undefined ? plainParts.label : undefined
      const linkButton = pointer && (linkParts !== undefined ? linkParts.anchor === undefined && linkParts.kind === 'pr' : linkHref !== undefined)
      return (
        <Box flexDirection="row" alignItems="flex-start" columnGap={1} paddingX={terminal ? 0 : 'md'}>
          {/* Dim at rest (a blank on the terminal, a ○ on a desktop), a tick
              once pressed; a second press inside the grace period undoes it.
              The slot is fixed, so the text does not move when it is ticked. */}
          <Box flexShrink={0} {...(terminal ? { width: CHECK_CELLS_TERMINAL } : { width: CHECK_CELLS_DESKTOP })}>
            {!terminal ? (
              <Button key={keyFor('todo', i, t.id)} plain dimColor={!isTicked} onPress={noop}>
                {isTicked ? '✓' : '○'}
              </Button>
            ) : isTicked ? (
              <Button key={keyFor('todo', i, t.id)} onPress={noop}>
                ✓
              </Button>
            ) : (
              <Button key={keyFor('todo', i, t.id)} dimColor onPress={noop}>
                {UNTICKED_TERMINAL}
              </Button>
            )}
          </Box>
          <Box flexGrow={1} flexShrink={1} minWidth={0} flexDirection="column">
            <Text wrap="truncate-end" maxLines={1} strikethrough={isTicked} dimColor={isTicked}>
              {oneLine(t.text, MAX_TEXT)}
            </Text>
            {linkText !== undefined &&
              (linkHref === undefined ? (
                <Text wrap="wrap">{linkText}</Text>
              ) : linkButton ? (
                <Button key={`${keyFor('visit', i, t.id)}-${linkDigest(linkHref)}`} plain onPress={noop}>
                  <Text wrap="wrap">{linkText}</Text>
                </Button>
              ) : (
                <Text wrap="wrap">
                  <Link href={linkHref}>{linkText}</Link>
                </Text>
              ))}
          </Box>
          {t.session !== undefined && cards.some(c => c.title === t.session && opens(c)) && (
            <Box flexShrink={0}>
              <Button key={keyFor('go', i, t.id)} onPress={noop}>
                Open
              </Button>
            </Box>
          )}
        </Box>
      )
    }

    // A pull request row: on its first line the pill and the PR's title (the
    // card's own with no answer from `gh`); under both, on a dim line, the
    // card's title, the counts, the repository and the age. On Desktop and
    // mobile rows sit a small step apart with no hairline; the editor, where
    // that step is nothing, and the terminal part them as `rows` does.
    const rowHref = (r: PrRow) => r.href
    // A card's pill names its card's place; one with no session (GRIM-581) the digest of its page.
    const pillKey = (r: PrRow) => (r.detail.cardTitle === '' ? `loose-${r.number}-${linkDigest(r.href ?? '')}` : `${keyFor('pill', r.i, String(r.c.title))}-${r.k}`)
    // GRIM-415: a stack is one entry: `Stack of N`, its repository, card and age, then each
    // layer from the top down, each with its own pill, mark and title.
    const stackRow = (r: PrRow) => {
      const layers = [...(r.stack ?? [])].reverse()
      const facts = [r.detail.repo, r.detail.cardTitle, r.detail.age].filter(Boolean).join(' · ')
      const layerPill = (l: PrRow) =>
        pointer && l.href !== undefined
          ? pillLayer(pillKey(l), l.number, l.state, l.review)
          : l.href !== undefined && Image === undefined
            ? linkedNumber(l.number, l.state, l.href, l.review)
            : pill(l.number, l.state, l.review)
      return (
        <Box flexDirection="column" paddingX={terminal ? 0 : 'md'} paddingY={terminal ? 0 : 'sm'} marginBottom={pointer || stepped ? 'xs' : 0} {...hoverFill(`pr-${r.i}-${slug(r.number)}`)}>
          <Text weight="semibold" wrap="truncate-end">
            {`Stack of ${layers.length}`}
          </Text>
          <Text dimColor size="footnote" wrap="truncate-end">
            {facts}
          </Text>
          {layers.map(l => (
            <Box key={`layer-${l.i}-${l.k}-${slug(l.number)}`} flexDirection="row" columnGap={1} alignItems="center" paddingLeft={terminal ? 2 : 0}>
              <Box flexShrink={0}>{layerPill(l)}</Box>
              <Box flexGrow={1} flexShrink={1} minWidth={0}>
                <Text size="footnote" wrap="truncate-end">
                  {[l.title, l.detail.cardTitle === r.detail.cardTitle ? undefined : l.detail.cardTitle].filter(Boolean).join(' · ')}
                </Text>
              </Box>
            </Box>
          ))}
        </Box>
      )
    }
    const prRow = (r: PrRow) => (r.stack !== undefined ? stackRow(r) : prOne(r))
    const prOne = (r: PrRow) =>
      pointer ? (
        // Desktop (issue 513, S10): the title on the first line; on the
        // second the pill, the dim repository, card title and age, then the
        // additions and deletions at the far right. A row `gh` did not answer
        // for has no counts.
        <Box flexDirection="column" paddingX="md" paddingY="sm" marginBottom="xs" {...hoverFill(`pr-${r.i}-${slug(r.number)}`)}>
          <Text weight="semibold" wrap="truncate-end">
            {r.title}
          </Text>
          <Box flexDirection="row" columnGap={1} alignItems="center">
            <Box flexShrink={0}>{rowHref(r) !== undefined ? pillLayer(pillKey(r), r.number, r.state, r.review) : pill(r.number, r.state, r.review)}</Box>
            <Box flexGrow={1} flexShrink={1} minWidth={0}>
              <Text dimColor size="footnote" wrap="truncate-end">
                {[r.detail.repo, r.detail.cardTitle, r.detail.age].filter(Boolean).join(' · ')}
              </Text>
            </Box>
            {r.detail.counts !== undefined && (
              <Box flexShrink={0} flexDirection="row" columnGap={1}>
                <Text color="success" size="footnote">
                  {r.detail.counts.split(' ')[0] ?? ''}
                </Text>
                <Text color="error" size="footnote">
                  {r.detail.counts.split(' ')[1] ?? ''}
                </Text>
              </Box>
            )}
          </Box>
        </Box>
      ) : (
        <Box flexDirection="column" paddingX={terminal ? 0 : 'md'} paddingY={terminal ? 0 : 'sm'} marginBottom={stepped ? 'xs' : 0} {...hoverFill(`pr-${r.i}-${slug(r.number)}`)}>
          <Box flexDirection="row" columnGap={1} alignItems="center">
            <Box flexShrink={0}>{rowHref(r) !== undefined && Image === undefined ? linkedNumber(r.number, r.state, rowHref(r) ?? '', r.review) : pill(r.number, r.state, r.review)}</Box>
            {rowHref(r) !== undefined && Image !== undefined && linkArrow(rowHref(r) ?? '')}
            <Box flexGrow={1} flexShrink={1} minWidth={0}>
              <Text weight="semibold" wrap="truncate-end">
                {r.title}
              </Text>
            </Box>
          </Box>
          <Text dimColor size="footnote" wrap="truncate-end">
            {[r.detail.cardTitle, r.detail.counts, r.detail.repo, r.detail.age].filter(Boolean).join(' · ')}
          </Text>
        </Box>
      )

    // --- the Decisions tab (spec 402, S5.4) ---
    //
    // To review: the oldest unread entry across the logs read, as a card, with
    // Read, next, Flag and Skip. Flagged to revisit, folded by default: the
    // flagged entries oldest first, 50 a page, each row with a pick box for
    // the Dismiss island and opening into the same card, with Unflag. History, folded by
    // default: every entry newest first, 50 a page, each row opening into the
    // same card. Every field is drawn as text through the one-line cleaner,
    // line by line.
    const stamp = (at: number) => {
      const d = new Date(at)
      return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 16).replace('T', ' ') : ''
    }
    const lines = (t: string) => (
      <Box flexDirection="column">
        {cleanLines(t).map(l => (
          <Text wrap="wrap">{l}</Text>
        ))}
      </Box>
    )
    const part = (label: string, body: JSX.Element) => (
      <Box flexDirection="column">
        <Text dimColor size="footnote" weight="semibold">
          {label}
        </Text>
        {body}
      </Box>
    )
    // An Owner entry draws plain Owner only when this pane wrote it.
    const labelOf = (r: Row) => sourceLabel(r.entry, r.writer, r.entry.source === 'owner' && shared.ownerWrote.has(ownerKey(r.sid, r.entry)))
    // A waiting entry's headline names its answer, as the lead records it.
    const headline = (r: Drawn) => {
      if (!r.entry.waiting) return oneLine(r.entry.pick, 300)
      const a = r.entry.answeredBy
      return a === undefined ? 'Waits for you' : `Answered, as the lead records it: decision ${a.id}`
    }
    // A card's fields, in order: the headline, the writer, the source, time and
    // level, the lead's flag, the question, the options, why, to undo, revisit
    // and the id. An answered pair is one card (issue 552): the waiting entry's
    // question and options once, the answer's pick marked, and the answering
    // Relayed entry's writer, label, time, level, why, undo and revisit, which
    // are the owner's words and who relayed them.
    const cardFields = (r: Drawn, top: JSX.Element | undefined, answer?: Drawn): JSX.Element[] => {
      const d = r.entry
      const a = answer?.entry
      // The entry that speaks on the card: the answer for a pair, else the entry itself. Its writer, label, time, level, why, undo and revisit are drawn.
      const src = answer ?? r
      const alarm = d.source === 'alarm'
      // The option the pick names: the answer's for a pair, its own for an entry, and for a lone waiting entry the answer's the log holds (issue 545, row 10).
      const chosen = a !== undefined ? a.pick : d.waiting ? d.answeredBy?.pick : d.pick
      // A pair's headline is the answer's pick, as the lead relayed the owner's words (the lead's pick on issue 552, decision 224).
      const title = a !== undefined ? oneLine(a.pick, 300) : headline(r)
      return [
        <Box flexDirection="row" columnGap={1} alignItems="flex-start">
          <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
            {top}
            {alarm ? (
              <Text color="warning" weight="semibold" wrap="wrap">
                {title}
              </Text>
            ) : (
              <Text weight="semibold" wrap="wrap">
                {title}
              </Text>
            )}
            <Text dimColor>{src.writer}</Text>
          </Box>
          <Box flexDirection="column" flexShrink={0} alignItems="flex-end">
            <Text>{labelOf(src)}</Text>
            <Text dimColor tabular>
              {stamp(src.entry.at)}
            </Text>
            <Text dimColor>{`at ${LEVEL_NAMES[src.entry.level]}`}</Text>
          </Box>
        </Box>,
        ...(d.flag !== undefined ? [part('Flagged by the lead', lines(d.flag))] : []),
        part('Question', lines(d.question)),
        part(
          'Options',
          <Box flexDirection="column">
            {d.options.map(o => (
              <Box flexDirection="row" columnGap={1}>
                <Box flexShrink={0}>{chosen !== undefined && chosen !== '' && o === chosen ? <Text color="success">●</Text> : <Text dimColor>○</Text>}</Box>
                <Box flexShrink={1} minWidth={0}>
                  <Text wrap="wrap">{oneLine(o, 300)}</Text>
                </Box>
              </Box>
            ))}
          </Box>,
        ),
        part('Why', lines(src.entry.why)),
        part('To undo', lines(src.entry.undo)),
        ...(src.entry.revisit !== '' ? [part('Revisit', lines(src.entry.revisit))] : []),
        <Text dimColor>{a === undefined ? `Decision ${d.id}` : `Decision ${d.id}, answered by decision ${a.id}`}</Text>,
      ]
    }
    // A card in To review, Flagged or History: its fields, then its presses.
    // Since spec 448 a pair card is one card, and since issue 552 its fields are drawn once.
    const entryCard = (r: Drawn, top: JSX.Element | undefined, buttons: JSX.Element[], answer?: Drawn) => (
      <Box flexDirection="column" paddingX={terminal ? 0 : 'md'} paddingY={terminal ? 0 : 'sm'} rowGap={terminal ? 0 : 'sm'} {...(terminal ? {} : { borderStyle: 'round' as const, borderColor: r.entry.source === 'alarm' ? 'warning' : DARK_FILLS.bar, backgroundColor: DARK_FILLS.hover })}>
        {cardFields(r, top, answer)}
        {buttons.length > 0 && (
          <Box flexDirection="row" columnGap={1} justifyContent="flex-start" alignItems="center">
            {buttons.map(b => (
              <Box flexShrink={0}>{b}</Box>
            ))}
          </Box>
        )}
      </Box>
    )
    const quiet = (text: string) => (
      <Box paddingX={3} paddingY={1}>
        <Text dimColor>{text}</Text>
      </Box>
    )
    // A History row: one press holding the fold arrow and the headline, which
    // draws at most two rows (GRIM-73), a dim line under it cut to one, and the
    // source over the time on the right.
    const historyRow = (r: Drawn, i: number) => {
      const k = markKey(r.sid, r.entry.id, r.entry.at)
      const isOpen = shared.openedRows.has(k)
      const isRead = r.entry.source === 'owner' || r.entry.source === 'pane' || r.entry.mark !== undefined
      return (
        <Box flexDirection="column" paddingX={terminal ? 0 : 'sm'} {...hoverFill(`drow-${i}`)}>
          <Box flexDirection="row" columnGap={1} alignItems="flex-start">
            <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
              <Button key={`dopen-${i}-${r.entry.id}-${r.entry.at}`} plain onPress={noop}>
                <Text dimColor>{`${isOpen ? '▾' : '▸'} `}</Text>
                {isRead ? <Text dimColor maxLines={2}>{headline(r)}</Text> : <Text weight="medium" maxLines={2}>{headline(r)}</Text>}
              </Button>
              <Text dimColor size="footnote" wrap="truncate-end" maxLines={1}>
                {`${r.writer} · ${oneLine(r.entry.work, 80)} · decision ${r.entry.id}`}
              </Text>
            </Box>
            <Box flexDirection="column" flexShrink={0} alignItems="flex-end">
              <Text dimColor>{labelOf(r)}</Text>
              <Text dimColor size="footnote" tabular>
                {stamp(r.entry.at)}
              </Text>
            </Box>
          </Box>
          {isOpen && entryCard(r, undefined, [])}
        </Box>
      )
    }
    // A Flagged row: as a History row, with a pick box first, drawn as a
    // card's checkbox is; an opened row's card has Unflag in place of Flag.
    const flaggedRow = (r: Drawn, i: number) => {
      const k = markKey(r.sid, r.entry.id, r.entry.at)
      const isOpen = shared.openedFlagged.has(k)
      const isPicked = shared.pickedRows.has(k)
      const key = `${i}-${r.entry.id}-${r.entry.at}`
      return (
        <Box flexDirection="column" paddingX={terminal ? 0 : 'sm'} {...hoverFill(`dfrow-${i}`)}>
          <Box flexDirection="row" columnGap={1} alignItems="flex-start">
            {/* On the terminal a framed button, as a card's checkbox is
                there; elsewhere a plain ○ that turns into ✓, in ink as a
                to-do's tick is (GRIM-417: one selection style). */}
            <Box flexShrink={0} {...(terminal ? {} : { width: CHECK_CELLS_DESKTOP })}>
              {terminal ? (
                isPicked ? (
                  <Button key={`dfpick-${key}`} onPress={noop}>
                    ✓
                  </Button>
                ) : (
                  <Button key={`dfpick-${key}`} dimColor onPress={noop}>
                    {UNTICKED_TERMINAL}
                  </Button>
                )
              ) : isPicked ? (
                <Button key={`dfpick-${key}`} plain onPress={noop}>
                  ✓
                </Button>
              ) : (
                <Button key={`dfpick-${key}`} plain dimColor onPress={noop}>
                  ○
                </Button>
              )}
            </Box>
            <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
              <Button key={`dfopen-${key}`} plain onPress={noop}>
                <Text dimColor>{`${isOpen ? '▾' : '▸'} `}</Text>
                <Text dimColor maxLines={2}>{headline(r)}</Text>
              </Button>
              <Text dimColor size="footnote" wrap="truncate-end" maxLines={1}>
                {`${r.writer} · ${oneLine(r.entry.work, 80)} · decision ${r.entry.id}`}
              </Text>
            </Box>
            <Box flexDirection="column" flexShrink={0} alignItems="flex-end">
              <Text dimColor>{labelOf(r)}</Text>
              <Text dimColor size="footnote" tabular>
                {stamp(r.entry.at)}
              </Text>
            </Box>
          </Box>
          {isOpen &&
            entryCard(r, undefined, [
              <Button key={`dunflag-${key}`} dimColor onPress={noop}>
                ⚑ Unflag
              </Button>,
            ])}
        </Box>
      )
    }
    // The dim line: what the read left out, by count, never by name.
    const dimLine = [
      shared.tabRead.skipped > 0 ? `${shared.tabRead.skipped} file(s) skipped` : undefined,
      dMissing > 0 ? `${dMissing} id(s) missing` : undefined,
      heldLogs().left > 0 ? `${heldLogs().left} archived decision(s) left out until you review older ones` : undefined,
      dOdd > 0 ? `${dOdd} Owner, Pane or alarm entry(s) not in their fixed shape` : undefined,
    ].filter(x => x !== undefined)
    // The autonomy slider: the level in force, the track, a stop for each
    // level, the chosen one primary, and a line saying what it lets the lead
    // do; level 3 in the warning colour. The track is an image where images
    // draw (view.ts) and text on the terminal.
    const track = levelTrackSvg(level)
    const trackText = ['●', '━━━━━', level >= 2 ? '●' : '○', '━━━━━', level >= 3 ? '●' : '○'].join('')
    const slider = (
      <Box flexDirection="column" paddingX={terminal ? 0 : 'md'} paddingY={terminal ? 0 : 'sm'} rowGap={terminal ? 0 : 'sm'} marginTop={terminal ? 1 : 'md'} {...(terminal ? {} : { borderStyle: 'round' as const, borderColor: level === 3 ? 'warning' : DARK_FILLS.bar, backgroundColor: DARK_FILLS.hover })}>
        <Text weight="medium">{`Autonomy · ${LEVEL_NAMES[level]}`}</Text>
        {Image !== undefined ? (
          <Box flexDirection="column" flexGrow={1}>
            <Image source={track.source} alt={track.alt} height={track.height} />
          </Box>
        ) : level === 3 ? (
          <Text color="warning">{trackText}</Text>
        ) : (
          <Text>{trackText}</Text>
        )}
        <Box flexDirection="row">
          {([1, 2, 3] as const).map(n => (
            <Box width={n === 2 ? '34%' : '33%'} flexDirection="row" justifyContent={n === 1 ? 'flex-start' : n === 2 ? 'center' : 'flex-end'}>
              {level === n ? (
                <Button key={`level-${n}`} variant="primary" onPress={noop}>
                  {LEVEL_NAMES[n]}
                </Button>
              ) : (
                <Button key={`level-${n}`} dimColor onPress={noop}>
                  {LEVEL_NAMES[n]}
                </Button>
              )}
            </Box>
          ))}
        </Box>
        {level === 3 ? (
          <Text color="warning" size="footnote" wrap="wrap">
            {LEVEL_LINES[3]}
          </Text>
        ) : (
          <Text dimColor size="footnote" wrap="wrap">
            {LEVEL_LINES[level]}
          </Text>
        )}
        {/* A command 3's time and goal, whole, on every surface (spec v5 S4.4). */}
        {lvCommand !== undefined && (
          <Text key="level-goal" color="warning" size="footnote" wrap="wrap">
            {`Set by your command at ${hhmm(lvCommand.at)} UTC, toward: ${lvCommand.goal}`}
          </Text>
        )}
        {shared.raiseFailed && <Text color="error">{RAISE_FAILED}</Text>}
      </Box>
    )
    const head = dQueue.head
    // A lone card's presses name its entry; a pair card's name both entries (spec 448 S4).
    const headAnswer = dQueue.answer
    const headKey = head === undefined ? '' : `${head.entry.id}-${head.entry.at}${headAnswer === undefined ? '' : `-${headAnswer.entry.id}-${headAnswer.entry.at}`}`
    const dLack =
      viewLacks('Decisions') ??
      (leadView === undefined || shownD !== undefined ? undefined : viewSid !== shared.tabRead.sid ? 'Decisions unavailable' : `Decisions can't be shown: ${leadView.header.errors.decisions ?? 'no reason was given'}.`)
    const dimRow = dimLine.length > 0 && (
      <Box marginTop={1}>
        <Text dimColor wrap="wrap">
          {dimLine.join(' · ')}
        </Text>
      </Box>
    )
    const decisionsBody = shownD === undefined ? (
      <Box flexDirection="column">
        {dimRow}
        {slider}
      </Box>
    ) : (
      <Box flexDirection="column">
        {/* To review is a heading, not a fold: the spec folds only Flagged
            and History. */}
        {terminal ? (
          <Box marginTop={1} flexDirection="row" columnGap={1} alignItems="center">
            <Text bold>{GROUP_NAMES.get('d-review') ?? ''}</Text>
            <Text dimColor>{` ${dQueue.total}`}</Text>
            {dMarkAll.n > 0 && (
              <Box flexShrink={0} paddingX={1} borderStyle="round" borderColor="inactive">
                <Button key={`dmarkall-${dMarkAll.n}-${dMarkAll.hash}`} dimColor onPress={noop}>
                  {MARK_ALL_LABEL}
                </Button>
              </Box>
            )}
          </Box>
        ) : (
          <Box paddingX="sm" marginTop="md" marginBottom="xs" flexDirection="row" alignItems="center" {...roundFill}>
            <Box flexGrow={1} flexShrink={1} minWidth={0} flexDirection="row">
              <Text weight="medium">{GROUP_NAMES.get('d-review') ?? ''}</Text>
              <Text dimColor>{` ${dQueue.total}`}</Text>
            </Box>
            {dMarkAll.n > 0 && (
              <Box flexShrink={0}>
                <Button key={`dmarkall-${dMarkAll.n}-${dMarkAll.hash}`} dimColor onPress={noop}>
                  {MARK_ALL_LABEL}
                </Button>
              </Box>
            )}
          </Box>
        )}
        {(head !== undefined
            ? entryCard(
                head,
                <Text dimColor>{`${dQueue.n} of ${dQueue.total}`}</Text>,
                [
                  <Button key={`dnext-${headKey}`} variant="primary" onPress={noop}>
                    ✓ Read, next
                  </Button>,
                  <Button key={`dflag-${headKey}`} dimColor onPress={noop}>
                    ⚑ Flag
                  </Button>,
                  <Button key={`dskip-${headKey}`} dimColor onPress={noop}>
                    Skip
                  </Button>,
                ],
                dQueue.answer,
              )
            : words.length > 0 && dUnread > 0
              ? quiet('No unread decision matches the search.')
              : hint('d-review'))}
        {shared.markFailed && <Text color="error">{shared.marksFull ? 'Not saved: your marks file is full of entries you read' : 'Not saved: the mark could not be written'}</Text>}
        {groupHead('d-flagged', dFlaggedCount)}
        {!folds.has('d-flagged') &&
          (dFlagged.length === 0 && !isCut('decisions.flagged') ? (
            words.length > 0 && dFlaggedAll > 0 ? quiet('No flagged decision matches the search.') : hint('d-flagged')
          ) : (
            <Box flexDirection="column">
              {dFlagged.slice(0, shared.flaggedPages * HISTORY_PAGE).map(flaggedRow)}
              {dFlagged.length > shared.flaggedPages * HISTORY_PAGE && (
                <Box marginTop={1}>
                  <Button key="dfmore" dimColor onPress={noop}>
                    Show more
                  </Button>
                </Box>
              )}
              {isCut('decisions.flagged') && quiet('Older flagged decisions are left out until you unflag some.')}
            </Box>
          ))}
        {groupHead('d-history', dHistory.total)}
        {!folds.has('d-history') &&
          (dHistory.rows.length === 0 && !isCut('decisions.history') ? (
            words.length > 0 && dTotal > 0 ? quiet('No decision matches the search.') : hint('d-history')
          ) : (
            <Box flexDirection="column">
              {dHistory.rows.map((r, i) => historyRow(r, i))}
              {isCut('decisions.history') && quiet('Older decisions are left out. Search to find them.')}
              {dHistory.more && !isCut('decisions.history') && (
                <Box marginTop={1}>
                  <Button key="dmore" dimColor onPress={noop}>
                    Show more
                  </Button>
                </Box>
              )}
            </Box>
          ))}
        {dimRow}
        {slider}
      </Box>
    )

    // The selection bar, the same island on every tab: the count, Dismiss and ✕.
    const island = (count: number, dismissKey: string, clearKey: string) => (
      <Box position="absolute" left={0} right={0} bottom={1} flexDirection="row" justifyContent="center">
        <Box flexDirection="row" alignItems="center" columnGap="md" paddingX="md" {...(terminal ? { borderStyle: 'round', borderColor: 'inactive', backgroundColor: 'subtle' } : { borderStyle: 'round', borderColor: DARK_FILLS.tip, backgroundColor: DARK_FILLS.hover })}>
          <Text>{`${count} selected`}</Text>
          <Button key={dismissKey} plain onPress={noop}>
            ✓ Dismiss
          </Button>
          <Button key={clearKey} plain dimColor onPress={noop}>
            ✕
          </Button>
        </Box>
      </Box>
    )

    // The switch: an icon button with a tooltip on Desktop, the word in the
    // terminal; the chosen one primary. The tooltip names the view and may add
    // a count.
    const switchButton = (id: 'sessions' | 'prs' | 'decisions', icon: string, word: string, tipText: string) =>
      tip(
        `switch-${id}`,
        view === id ? (
          <Button key={`view-${id}`} variant="primary" onPress={noop}>
            {pointer ? icon : word}
          </Button>
        ) : (
          <Button key={`view-${id}`} dimColor onPress={noop}>
            {pointer ? icon : word}
          </Button>
        ),
        tipText,
      )

    // The level in force, by name with no number (issue 496): in the top row,
    // or on Desktop alone at the pane's last line, centred under Usage (issue 513, S11).
    const levelLabel = <Box flexShrink={0}>{level === 3 ? <Text color="warning">{`Autonomy · ${LEVEL_NAMES[level]}`}</Text> : <Text>{`Autonomy · ${LEVEL_NAMES[level]}`}</Text>}</Box>
    return (
      <Box position="relative" flexDirection="column" flexGrow={1} minHeight={e.props.placement === 'dock' ? e.props.scroll.bodyRows : undefined}>
        {/* While a popover is open, a transparent layer under it (issue 513,
            S6): a stack of one-line plain Buttons, each in a keyed Box with a
            hover, as many rows as the body shows and has scrolled, else 60.
            A press on it closes the popover; later elements paint over it, so
            a press on any other control reaches that control. */}
        {popLive && (
          <Box position="absolute" top={0} left={0} right={0} bottom={0} overflow="hidden">
            <Box width={500} flexDirection="column">
              {Array.from({ length: outsideRows }, (_, k) => (
                <Box key={`outside-box-${k}`}>
                  <Button key={`outside-${k}`} plain hover={{ backgroundColor: CLEAR_INK }} onPress={noop}>
                    <Text color={CLEAR_INK}>{' '.repeat(PRESS_CELLS)}</Text>
                  </Button>
                </Box>
              ))}
            </Box>
          </Box>
        )}
        {/* The top row: what the chosen view holds, on the left; the switch on
            the right. The pane's own title names the pane, and the roster's
            file is not named here. */}
        <Box flexDirection="row" columnGap={1} marginBottom={1} alignItems="center">
          <Box flexGrow={1} flexShrink={1} minWidth={0}>
            <Text weight="medium" wrap="truncate-end">
              {view === 'prs'
                ? `${prCount} ${prCount === 1 ? 'pull request' : 'pull requests'}`
                : view === 'decisions'
                  ? shownD === undefined
                    ? 'Decisions'
                    : dTotal === 0
                    ? 'No decisions logged yet.'
                    : words.length > 0
                      ? `${dMatching} of ${dTotal} match`
                      : `${dTotal} ${dTotal === 1 ? 'decision' : 'decisions'} · ${dUnread} unread`
                  : (sessionsCount ?? '')}
            </Text>
          </Box>
          {/* The level in force, on every tab, by name with no number (issue 496). */}
          {!pointer && levelLabel}
          {switchButton('sessions', '◫', 'Sessions', 'Sessions')}
          {switchButton('prs', '⎇', 'Pull requests', `Pull requests ${prCount}`)}
          {switchButton('decisions', '⚖', 'Decisions', shownD === undefined ? 'Decisions' : `Decisions ${dUnread} unread`)}
        </Box>
        {resetLate && <Text color="warning">Autonomy reset to Manual and the reset could not be logged</Text>}
        {error !== '' && <Text color="error">{error}</Text>}
        {view === 'sessions' && lacked !== undefined && <Text dimColor>{lacked}</Text>}
        {view === 'decisions' && dLack !== undefined && <Text dimColor>{dLack}</Text>}
        {/* The search box, on Desktop and the terminal: the mobile app draws
            no field. It filters as the owner types; ⌕ is its own button and
            ✕ clears it. */}
        {view === 'decisions' && Input !== undefined && e.surface !== 'mobile' && (
          <Box flexDirection="row" columnGap={1} alignItems="center">
            <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
              <Input key="dsearch" placeholder="Search decisions" value={queryText} submitLabel="⌕" onInput={noop} onSubmit={noop} />
            </Box>
            {queryText !== '' && (
              <Button key="dsearch-clear" plain dimColor onPress={noop}>
                ✕
              </Button>
            )}
          </Box>
        )}
        {view === 'decisions' ? (
          decisionsBody
        ) : view === 'prs' ? (
          <Box flexDirection="column">
            {(
              [
                ['pr-open', prs.open],
                ['pr-draft', prs.draft],
                ['pr-merged', prs.merged],
                ['pr-closed', prs.closed],
              ] as const
            ).map(([key, list]) => (
              <Box flexDirection="column">
                {groupHead(key, list.length)}
                {!folds.has(key) && (list.length > 0 ? (stepped ? list.map(prRow) : rows(list.map(prRow), key)) : hint(key))}
              </Box>
            ))}
            {unavailable !== undefined && (
              <Box marginTop={1}>
                <Text dimColor>{unavailable}</Text>
              </Box>
            )}
          </Box>
        ) : (
          <Box flexDirection="column">
            {/* The status strip with its legend line, and the to-do bar. Each
                bar spans the pane: on Desktop an image in a column Box that
                grows, its text in a Box that does not shrink; on the terminal,
                cells of text. */}
            {strip !== undefined && (
              <Box flexDirection="column" marginTop={1}>
                {Image !== undefined ? (
                  <Box flexDirection="column" flexGrow={1}>
                    <Image source={strip.svg.source} alt={strip.svg.alt} height={strip.svg.height} />
                  </Box>
                ) : (
                  <Text>
                    {strip.runs.map(r => (
                      <Text color={r.color}>{r.text}</Text>
                    ))}
                  </Text>
                )}
                <Text wrap="wrap">
                  {strip.legend.map((l, i) => (
                    <Text color={l.color}>{i > 0 ? `  ${l.text}` : l.text}</Text>
                  ))}
                </Text>
              </Box>
            )}
            {progress !== undefined && (
              <Box flexDirection="row" columnGap={1} marginTop={1} alignItems="center">
                <Box flexShrink={0}>
                  <Text>To-dos</Text>
                </Box>
                {Image !== undefined ? (
                  <Box flexDirection="column" flexGrow={1} minWidth={8}>
                    <Image source={progress.svg.source} alt={progress.svg.alt} height={progress.svg.height} />
                  </Box>
                ) : (
                  <Box flexShrink={0}>
                    <Text>
                      <Text dimColor>▕</Text>
                      <Text color="success">{progress.cells}</Text>
                      <Text dimColor>▏</Text>
                    </Text>
                  </Box>
                )}
                <Box flexShrink={0}>
                  <Text dimColor>{progress.text}</Text>
                </Box>
              </Box>
            )}
            {/* The groups: a section bar with its fold arrow, name and count,
                then its cards, or a quiet hint when it is empty. Waiting on you
                holds the open to-dos alone, a row apart with no hairline and
                a row below its bar, as the prototype draws them. Idle cards
                draw in Working. Each bar counts the reports its
                cards sent, so a fold never hides one without a sign. */}
            {groupHead('waiting', waiting, undefined)}
            {!folds.has('waiting') && (ownerWaits.length > 0 || shared.waitNote !== undefined) && (
              <Box flexDirection="column" rowGap={terminal ? 0 : 1} marginTop={terminal ? 0 : 1}>
                {ownerWaits.map(waitRow)}
                {shared.waitNote !== undefined && (
                  <Text dimColor wrap="wrap">
                    {shared.waitNote}
                  </Text>
                )}
              </Box>
            )}
            {!folds.has('waiting') &&
              (open.length > 0 ? (
                terminal ? (
                  <Box flexDirection="column">{rows(open.map(todoRow), 'waiting')}</Box>
                ) : (
                  <Box flexDirection="column" rowGap={1} marginTop={1}>
                    {open.map(todoRow)}
                  </Box>
                )
              ) : (
                ownerWaits.length === 0 && hint('waiting')
              ))}
            {groupHead('working', working.length, reportNote(reportCount(working.flatMap(({ c }) => senders(c.title)), inbox)))}
            {!folds.has('working') && (working.length > 0 ? rows(working.map(card), 'working') : hint('working'))}
            {groupHead(
              'finished',
              finished.length,
              reportNote(reportCount(finished.flatMap(({ c }) => senders(c.title)), inbox)),
              finished.length === 0 ? null : (
                <Button key="dismissall" plain dimColor onPress={noop}>
                  Dismiss all
                </Button>
              ),
            )}
            {!folds.has('finished') && (finished.length > 0 ? rows(finished.map(card), 'finished') : hint('finished'))}
            {awayRows.length > 0 && (
              <Box marginTop={1}>
                <Button key="showdismissed" plain dimColor onPress={noop}>
                  {`Show ${sessions.hidden} dismissed`}
                </Button>
              </Box>
            )}
            {/* The panel in a browser is there on Windows, macOS and Linux (ADR 0021), as
                `/brigade browser` is; a lead's pane knows its records folder. */}
            {recordsAt !== undefined && (
              <Box marginTop={1} flexDirection="column">
                <Button key="browser" plain dimColor onPress={noop}>
                  Open in browser
                </Button>
                {shared.browserSaid !== undefined && withoutCopy(shared.browserSaid) !== '' && <Text wrap="wrap">{withoutCopy(shared.browserSaid)}</Text>}
              </Box>
            )}
            {/* That this chat is out of date, once and with no press (GRIM-201):
                the button's answer above leaves the same sentence out. */}
            {copyOld !== '' && (
              <Box marginTop={1}>
                <Text color="warning" wrap="wrap">
                  {copyOld}
                </Text>
              </Box>
            )}
            {inbox.length === 0 && (
              <Box marginTop={1}>
                <Text dimColor>No reports since the pane opened.</Text>
              </Box>
            )}
          </Box>
        )}
        {/* A spacer takes the room left in a docked pane, so the selection bar
            and Usage sit at its foot. */}
        <Box flexGrow={1} />
        {/* The Dismiss island: on the Decisions tab it holds the picked
            Flagged rows, under its own keys; on the other two, the picked
            cards. */}
        {view === 'decisions' ? dPicked > 0 && island(dPicked, 'dbardismiss', 'dbarclear') : selected > 0 && island(selected, 'bardismiss', 'barclear')}
        <Box flexDirection="column" marginTop={1}>
          <Text bold>Usage</Text>
          {metered.kind === 'none' && <Text dimColor>No reading yet: it arrives with the next reply.</Text>}
          {metered.kind === 'text' &&
            metered.rows.map(r => (
              <Box flexDirection="row" columnGap={1}>
                <Text>{r.name}</Text>
                <Text>
                  <Text dimColor>▕</Text>
                  <Text color={r.tone}>{r.bar}</Text>
                  {/* The projection's ░ cells and the blanks after them. */}
                  {r.ahead !== '' && <Text dimColor>{r.ahead}</Text>}
                  <Text dimColor>▏</Text>
                </Text>
                <Text>{r.percent}</Text>
                {/* Two branches, never dimColor={false}: Desktop refuses
                    plain={false}, so no boolean prop is passed as false. */}
                {r.noteTone === '' ? (
                  <Text dimColor wrap="truncate-end">
                    {r.note}
                  </Text>
                ) : (
                  <Text color={r.noteTone} wrap="truncate-end">
                    {r.note}
                  </Text>
                )}
              </Box>
            ))}
          {/* The image is placed in percentages: with no width prop, inside a
              column Box that grows, it spans the pane. */}
          {metered.kind === 'svg' && Svg !== undefined && (
            <Box flexDirection="column" flexGrow={1}>
              <Svg source={metered.source} alt={metered.alt} height={metered.height} />
            </Box>
          )}
        </Box>
        {pointer && (
          <Box flexDirection="row" justifyContent="center" marginTop={1}>
            {levelLabel}
          </Box>
        )}
      </Box>
    )
  })
}
