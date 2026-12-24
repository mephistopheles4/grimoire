// How this session becomes the lead and opens its pane: the `/brigade` command, a
// head-chef load, the offer of the lead's tools, and what the pane's close ends.

import { atom, update } from 'claude-code'
import type { Args, EngineInterface, Next } from 'claude-code'
// @ts-ignore TS5097: Node needs the extension.
import { leadPost } from '../lead-relay.ts'
// @ts-ignore TS5097: Node needs the extension.
import { listedAsOurs, oneLine, report, skillLoadRan } from '../roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import { BROWSER_SAYS, isBrowserCommand, paneClosed } from '../browser-panel.ts'
// @ts-ignore TS5097: Node needs the extension.
import { LEVEL_REPLIES, isLevelCommand, levelOriginAllowed } from '../decisions.ts'
// @ts-ignore TS5097: Node needs the extension.
import { heardFrom } from '../quiet.ts'
// @ts-ignore TS5097: Node needs the extension.
import { shared } from './state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { offerContextTool } from './context-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { drawAnew } from './lead-view.ts'
// @ts-ignore TS5097: Node needs the extension.
import { offerLevelTool } from './level-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { LEVEL_NOT_WOKEN, LEVEL_WAKE, beforeGoal, levelCommand, levelSid } from './level.ts'
// @ts-ignore TS5097: Node needs the extension.
import { offerLogTool } from './log-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { LOCAL_BREAKDOWN, arm, disarm, quietRows, timers, watch } from './reads.ts'
// @ts-ignore TS5097: Node needs the extension.
import { offerRosterTool } from './roster-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { offerStartTool } from './start-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { offerStopTool } from './stop-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { browserCommand, leaveBrowser, seatHolds } from './browser.ts'
// @ts-ignore TS5097: Node needs the extension.
import { shutFooter } from './footer.tsx'
// @ts-ignore TS5097: Node needs the extension.
import { where } from './host.ts'
// @ts-ignore TS5097: Node needs the extension.
import { PANE } from '../register.tsx'

const armed = atom({ plugin: 'grimoire', key: 'armed' } as const, false)
const viewAtom = atom({ plugin: 'grimoire', key: 'view' } as const, 'sessions')
const dismissed = atom({ plugin: 'grimoire', key: 'dismissed' } as const, [])
const popover = atom({ plugin: 'grimoire', key: 'popover' } as const, '')
const picked = atom({ plugin: 'grimoire', key: 'picked' } as const, [])
const reports = atom({ plugin: 'grimoire', key: 'reports' } as const, [])
const query = atom({ plugin: 'grimoire', key: 'query' } as const, '')

const TITLE = 'Brigade'
// Also in ./roster-tool.ts. It can't be imported: the notes below are built from it while the mod loads.
export const TOOL = 'set_roster'

export async function paneOpen($: EngineInterface): Promise<boolean> {
  return (await paneListed($)) !== undefined
}

// Whether this session leads: set at the first call of a lead tool past its
// guards (GRIM-346). The lead's tools need no pane, and the pane and the
// browser panel are views of what the reads keep. A reload starts it over.
export let isLead = false

// Starts the reads with no pane, for a lead tool's call or the browser panel.
// The footer is the pane's, so it stays away while no pane is listed.
export async function armQuietly($: EngineInterface) {
  if (timers.length > 0) return
  const isListed = await paneOpen($)
  await arm($)
  if (!isListed) await update($, armed, () => false)
}

// The first call of a lead tool makes the session a lead, and starts the reads
// once; the tool's own answer does not wait for them.
export function leads($: EngineInterface) {
  isLead = true
  if (timers.length === 0) armQuietly($).catch(() => undefined)
}

export async function paneListed($: EngineInterface) {
  const panes = await $.ui.panes()
  return panes.find(p => p.id === PANE)
}

// set_roster, and with it log_decision,
// read_autonomy (spec 402), stop_background_session, start_background_session
// (issue 543) and read_context (spec 492), wherever the pane offers a tool. A
// failed offer of one of those leaves the others offered.
export async function offerTool($: EngineInterface) {
  await offerRosterTool($)
  try {
    await offerLogTool($)
  } catch {
    // No log_decision: a lead that cannot log acts at level 1.
  }
  try {
    await offerLevelTool($)
  } catch {
    // No level tool this time: the next offer tries again;
    // a lead with no read_autonomy acts at level 1.
  }
  try {
    await offerStopTool($)
  } catch {
    // As above: the next offer tries again.
  }
  try {
    await offerStartTool($)
  } catch {
    // As above.
  }
  try {
    await offerContextTool($)
  } catch {
    // As above.
  }
  shared.toolsOfferedFor = await levelSid($).catch(() => undefined)
}

// Opens the pane for /brigade and for a head-chef load. Each open starts on
// Sessions, with the cards dismissed while working or idle back and nothing selected,
// and reports count from the open. A finished row that was dismissed stays away (GRIM-170). The open comes first, and the reads start only once
// the engine lists the pane: a pane another plugin refuses or answers for
// starts none. The tool is offered once the pane is listed, or, with
// `needPlaced`, once it is placed; it is offered at session start too, and
// works with no pane (GRIM-346). `wait` says whether to wait for the first reads: /brigade does, and
// a head-chef load does not, so the skill's text is never held up by a slow
// read. `reached.open` is set once the engine has answered the open, for a
// caller whose later step throws. `needPlaced` is for a head-chef load: a pane
// the engine answers is not placed starts no reads and offers no tool, so
// nothing runs while it waits unseen. `listed` says whether the engine listed
// it. Since 0.88.0 (spec 402 rev 6.2) a showing no longer resets the autonomy level.
type Offer = 'offered' | 'not listed' | 'not placed' | { why: string }
export async function openPane($: EngineInterface, wait: boolean, reached: { open: boolean } = { open: false }, needPlaced = false) {
  await update($, viewAtom, () => 'sessions')
  await update($, dismissed, () => [])
  await update($, popover, () => '')
  shared.popoverGroup = undefined
  shared.popoverTitle = undefined
  shared.waitDismissed.clear()
  await update($, picked, () => [])
  await update($, reports, () => [])
  // The Decisions tab starts over too: no search, nothing skipped or opened.
  await update($, query, () => '')
  shared.skipped.clear()
  shared.openedRows.clear()
  shared.openedFlagged.clear()
  shared.pickedRows.clear()
  shared.historyPages = 1
  shared.flaggedPages = 1
  shared.markFailed = false
  shared.marksFull = false
  void drawAnew($).catch(() => undefined)
  const opened = await $.ui.open({ id: PANE, title: TITLE })
  reached.open = true
  shared.raiseFailed = false
  shared.browserSaid = undefined
  let offer: Offer = 'not listed'
  if (needPlaced && !opened.isPlaced) return { opened, offer: 'not placed' as const, listed: false }
  const listed = await paneOpen($)
  if (listed || needPlaced) {
    // Not awaited when the caller does not wait: arm takes its timers before
    // its first await, so a second arm still starts nothing.
    if (!listed) shared.lateOffer = 'arm'
    else if (wait) await arm($)
    else arm($).catch(() => undefined)
    try {
      await offerTool($)
      offer = 'offered'
    } catch (err) {
      offer = { why: oneLine(String(err instanceof Error ? err.message : err), 200) }
    }
  }
  return { opened, offer, listed }
}

// The fixed lines a head-chef load may append to the skill's text, or store
// as a note. Fixed text: nothing from the event, the roster or an error
// reaches the model's prompt through them.
const READY_LINE = `The Brigade pane is open. \`${TOOL}\` is ready: call it with the full roster on your next turn.`
const READY_UNLISTED_LINE = `The Brigade pane is opening but not ready yet, so a \`${TOOL}\` call is refused for now. Wait for a Brigade note saying it is ready, then call it with the full roster.`
// The turn the owner's bare /brigade hands the lead: fixed words, never typed ones (issue 478).
const WAKE = 'The owner opened the Brigade pane with /brigade. Call set_roster now with the full roster of the sessions you lead.'
// At most one bare wake and one level wake a minute, two in all, whatever
// stamps the runs; the time of the last of each is held by the module alone, so
// a reload starts them over.
export const WAKE_GAP_MS = 60_000
// The engine refuses a submit from inside the command's own hook, which holds
// the turn the submit would wait on, so a short timer sends it after the reply.
export const WAKE_DELAY_MS = 500
export async function wakeLead($: EngineInterface) {
  try {
    const now = await $.clock.now()
    if (shared.lastWake !== undefined && now - shared.lastWake < WAKE_GAP_MS) return
    shared.lastWake = now
    $.clock.after(WAKE_DELAY_MS, () => leadPost($, WAKE))
  } catch {
    // No turn this time: the reply stands as it is.
  }
}
// Shown when the engine opens the pane but does not place it: no reads start
// and no tool is offered, and /brigade shows the pane and starts them.
const NOT_SHOWN_TOAST = 'The Brigade pane opened but is not shown, so its reads did not start. Type /brigade to show it.'
const NOT_OFFERED_LINE = `The Brigade pane is open, but \`${TOOL}\` could not be offered; keep no roster.`
const ALREADY_OPEN_LINE = `The Brigade pane was already open. \`${TOOL}\` is ready: call it with the full roster on your next turn.`
const NOT_SHOWN_LINE = `The Brigade pane is open but not shown, so \`${TOOL}\` is not ready yet. It is offered once the pane is shown; if it does not come, ask the owner to type /brigade.`
const NO_READS_LINE = `The Brigade pane opened without its reads, so \`${TOOL}\` is not ready. Ask the owner to type /brigade.`
const NO_READS_TOAST = 'The Brigade pane opened without its reads. Type /brigade to start them.'

const LATE_NOTE = `The Brigade pane is now shown. \`${TOOL}\` is ready: call it with the full roster.`

// One fixed row for the model, where no skill text can carry a line. It is
// stored as a user row, so each starts by saying it is the plugin's.
const NOTE_FROM = 'Brigade (plugin note): '
export async function note($: EngineInterface, text: string) {
  await $.session.append({ message: { type: 'user', content: [{ type: 'text', text: `${NOTE_FROM}${text}` }] } })
}

// The late look, at a turn of the lead's own while the flag is set: one look
// at the pane. Listed and shown: the reads start, on 'offer' the tool is
// offered, and one note says it is ready. Gone: the flag clears. Still
// waiting: the next turn looks again.
export async function lateTurn($: EngineInterface) {
  const pane = await paneListed($)
  if (pane === undefined) {
    shared.lateOffer = false
    return
  }
  if (!pane.isPlaced) return
  if (timers.length === 0) arm($).catch(() => undefined)
  else await update($, armed, () => true)
  // The flag clears only once the tool is offered: a failed offer is tried
  // again at the next turn.
  if (shared.lateOffer === 'offer') await offerTool($)
  shared.lateOffer = false
  await note($, LATE_NOTE)
}

// What a head-chef load does, as one fixed line for the model: the pane opened
// or found open, and whether the tool is ready. Undefined when a throw came
// before the open, which opened nothing and has nothing to say.
export async function headChefLoad($: EngineInterface): Promise<string | undefined> {
  const reached = { open: false }
  try {
    const pane = await paneListed($)
    if (pane !== undefined) {
      if (!pane.isPlaced) {
        shared.lateOffer = 'offer'
        return NOT_SHOWN_LINE
      }
      // Found open: the reads start only if they are not running, and the
      // tool is offered again, which replaces it.
      if (timers.length === 0) arm($).catch(() => undefined)
      else await update($, armed, () => true)
      try {
        await offerTool($)
      } catch {
        return NOT_OFFERED_LINE
      }
      shared.lateOffer = false
      return ALREADY_OPEN_LINE
    }
    const { offer, listed } = await openPane($, false, reached, true)
    if (offer === 'not placed') {
      shared.lateOffer = 'offer'
      $.ui.toast(NOT_SHOWN_TOAST)
      return NOT_SHOWN_LINE
    }
    if (offer !== 'offered') return NOT_OFFERED_LINE
    if (listed) shared.lateOffer = false
    return listed ? READY_LINE : READY_UNLISTED_LINE
  } catch {
    if (!reached.open) return undefined
    shared.lateOffer = 'offer'
    $.ui.toast(NO_READS_TOAST)
    return NO_READS_LINE
  }
}

// Whether a skill load is the head-chef skill from the plugin's own copy or the
// owner's own skills folder (any user-level skill of that name), read from the event alone. The engine's documents
// do not say which spelling a plugin skill's name takes, so both are matched.
export const isOurHeadChef = (e: { skill: string; source: string; pluginName?: string }) =>
  (e.skill === 'head-chef' || (e.skill === 'grimoire:head-chef' && e.source === 'plugin')) &&
  ((e.source === 'plugin' && e.pluginName === 'grimoire') || e.source === 'userSettings')

// --- where the security default is seated (#380) ----------------------------
//
// The security default is a plugin Claude Code bundles; where it is seated
// (managed settings, or a Team or Enterprise account) a user plugin's
// skill.prompt hook never runs, so a head-chef load is seen through the Skill
// call or the typed command around it. "Core" is Claude Code's own handler,
// beneath every plugin hook: its answer to a typed command carries a `ref`.
// Each wrapper sets `loadPending` (the mark) and runs the load; the skill
// hook, where it runs, clears it for any load of a head-chef name, ours or
// not, and handles the load itself. A mark still set after a load that ran
// means the hook was skipped. Then, as the owner settled on #380 (q6), only a
// typed load core answered opens the pane, and only when the session's local
// skill listing shows the loaded copy is ours; a model's load stores one note
// asking for /brigade. The note follows the load's own answer.
export const isHeadChefName = (name: unknown) => name === 'head-chef' || name === 'grimoire:head-chef'

const CONFIRM_FAILED_NOTE = `Brigade did not open its pane for this head-chef load: it could not confirm which copy of the skill loaded, so \`${TOOL}\` is not ready. Ask the owner to type /brigade.`
const OPEN_FAILED_NOTE = `Brigade could not open its pane for this head-chef load, so \`${TOOL}\` is not ready. Ask the owner to type /brigade.`
export const MODEL_LOAD_NOTE = `The Brigade pane was not opened, so \`${TOOL}\` is not ready: in this session a head-chef load the owner did not type opens no pane. Ask the owner to type /brigade.`

export async function seatedLoad($: EngineInterface, name: string) {
  let ours = false
  try {
    const reading = await $.session.usage(LOCAL_BREAKDOWN)
    ours = listedAsOurs(reading.context?.breakdown?.skills, name)
  } catch {
    // An unread listing confirms nothing.
  }
  const line = ours ? await headChefLoad($) : CONFIRM_FAILED_NOTE
  await note($, line ?? OPEN_FAILED_NOTE)
}

// Runs a head-chef load with `loadPending` set, and returns its own answer. Only a
// load that ran, with the mark still set, starts `seated`, unawaited.
export async function wrapLoad<T>(load: () => Promise<T>, ran: (answer: T) => boolean, seated: () => Promise<void>): Promise<T> {
  shared.loadPending = true
  let answer: T
  try {
    answer = await load()
  } catch (err) {
    shared.loadPending = false
    throw err
  }
  const skipped = shared.loadPending
  shared.loadPending = false
  if (skipped && ran(answer)) void seated().catch(() => undefined)
  return answer
}

export async function brigadeTyped($: EngineInterface, e: Args<'command.run'>, next: Next<'command.run'>) {
  // `/brigade manual`, `auto` or `turbo` sets the autonomy level (issue 464),
  // and the retired `level` is refused; any other args open the pane, as before.
  if (isLevelCommand(e.args)) {
    // Armed only after a landed reply, and only if no overrun voided the
    // command meanwhile: a throw or an overrun answers the failed line and
    // submits nothing, with `lastLevelWake` as it was.
    const voided = shared.commandsVoided
    const reply = await levelCommand($, e.origin, e.args)
    if (!reply.wake) return { text: reply.text }
    if (shared.commandsVoided !== voided) return { text: beforeGoal(reply.text, ` ${LEVEL_NOT_WOKEN}`) }
    try {
      const now = await $.clock.now()
      // An overrun can land during the clock read: check again before the stamp.
      if (shared.commandsVoided !== voided) return { text: beforeGoal(reply.text, ` ${LEVEL_NOT_WOKEN}`) }
      if (shared.lastLevelWake !== undefined && now - shared.lastLevelWake < WAKE_GAP_MS) return { text: beforeGoal(reply.text, ` ${LEVEL_NOT_WOKEN}`) }
      const earlier = shared.lastLevelWake
      shared.lastLevelWake = now
      $.clock.after(WAKE_DELAY_MS, () => {
        if (shared.commandsVoided === voided) return void leadPost($, LEVEL_WAKE)
        // A void inside the delay sends nothing, so it also gives the gap back.
        if (shared.lastLevelWake === now) shared.lastLevelWake = earlier
      })
    } catch {
      // No turn this time: the reply stands as it is.
    }
    return { text: reply.text }
  }
  if (isBrowserCommand(e.args)) return { text: await browserCommand($, e.origin) }
  shared.lateOffer = false
  const { opened, offer } = await openPane($, true, { open: false }, false)
  let ready = ''
  if (offer === 'offered') ready = ` \`${TOOL}\` is ready: call it with the full roster.`
  else if (offer !== 'not listed' && offer !== 'not placed') ready = ` \`${TOOL}\` could not be offered (${offer.why}); keep no roster.`
  // The reply names no roster path: no skill reads one, and the pane no
  // longer draws one. When no file can be named, the pane keeps the full
  // reason.
  const at = await where($)
  const named = 'error' in at ? ' The pane cannot find the roster file; the pane says why.' : ''
  // The reply goes to the owner, not the lead, so the owner's own bare
  // /brigade also hands the lead a turn of fixed words (issue 478), sent
  // from a timer once this hook has returned; the turn starts once the
  // session is idle.
  if (offer === 'offered' && e.args.trim() === '' && levelOriginAllowed(e.origin)) await wakeLead($)
  return {
    text: `${opened.isPlaced ? 'Brigade pane opened.' : `Brigade pane is open but not shown: ${opened.reason}.`}${named}${ready}`,
  }
  // A throw, an overrun or a wrong shape on the level path answers its one
  // fixed line, never reaches the hooks beneath, and voids a command still
  // being logged, so a 3 never lands after "Not set"; any other args go on
  // as they did before this handler.
}

/** What `/brigade` answers when `brigadeTyped` throws or runs over. */
export function brigadeFailed($: EngineInterface, e: Args<'command.run'>, next: Next<'command.run'>) {
  if (isBrowserCommand(e.args)) return { text: BROWSER_SAYS.failed }
  if (!isLevelCommand(e.args)) return next(e)
  shared.commandsVoided++
  return { text: LEVEL_REPLIES.failed }
}

// The head-chef skill's load opens the pane, or finds it open, and appends
// one fixed line to the skill's text, one per outcome (#380). Every other
// load passes on untouched, with no engine call. A throw before the open
// returns the text as it came.
export async function headChefPrompt($: EngineInterface, e: Args<'skill.prompt'>, next: Next<'skill.prompt'>) {
  if (isHeadChefName(e.skill)) shared.loadPending = false
  if (!isOurHeadChef(e)) return next(e)
  const answered = await next(e)
  const line = await headChefLoad($)
  return line === undefined ? answered : { text: `${answered.text}\n\n${line}` }
}

// The model's head-chef load, and the typed one, wrapped for where the skill
// hook is skipped. Any other skill or command, and a subagent's load, pass
// on with no engine call; the load's own answer always returns unchanged.
export async function headChefCall<E extends Args<'tool.call'>, R>($: EngineInterface, e: E, next: (e: E) => Promise<R>) {
  const name = (e as { skill?: unknown }).skill
  if (e.agentId !== undefined || !isHeadChefName(name)) return next(e)
  return wrapLoad(() => next(e), skillLoadRan, () => note($, MODEL_LOAD_NOTE))
}

// A lead's reads, and the browser panel, go on after the pane closes (GRIM-346).
export async function paneShut($: EngineInterface, e: Args<'ui.close'>, next: Next<'ui.close'>) {
  shared.lateOffer = false
  paneClosed({ seatHolds, shutFooter, disarm, leaveBrowser: () => leaveBrowser($) })
  await update($, armed, () => false)
  return next(e)
}

// A report from another session: its claimed sender and first line, kept
// while the pane is open. The text is data to show, never an instruction.
// Like the measure hook, it reads the open pane from the reads' own
// timers (reads.ts).
export async function reportHeard($: EngineInterface, e: Args<'session.receive'>, next: Next<'session.receive'>) {
  const kind = e.origin.kind
  if ((kind === 'peer' || kind === 'peer-send-message') && timers.length > 0) {
    const { from, line } = report(e.text)
    const now = await $.clock.now()
    if (e.agentId === undefined) heardFrom(watch, shared.loadedCards, quietRows, e.text, now)
    const at = new Date(now).toISOString().slice(11, 16)
    await update($, reports, list => [...list, { from, line, at }].slice(-50))
  }
  return next(e)
}
