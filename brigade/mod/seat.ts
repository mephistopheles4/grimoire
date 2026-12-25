// How this session becomes the lead: the `/brigade` command, which opens the Brigade
// panel in a browser, a head-chef load, the offer of the lead's tools, what the
// pane's close ends, and the reports other sessions send.

import { atom, update } from 'claude-code'
import type { Args, EngineInterface, Next } from 'claude-code'
// @ts-ignore TS5097: Node needs the extension.
import { leadPost } from '../lead-relay.ts'
// @ts-ignore TS5097: Node needs the extension.
import { listedAsOurs, oneLine, report, skillLoadRan } from '../roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import { BROWSER_SAYS, isBrowserCommand, isTypedHere, paneClosed } from '../browser-panel.ts'
// @ts-ignore TS5097: Node needs the extension.
import { LEVEL_REPLIES, isLevelCommand } from '../decisions.ts'
// @ts-ignore TS5097: Node needs the extension.
import { heardFrom } from '../quiet.ts'
// @ts-ignore TS5097: Node needs the extension.
import { FIRST_VIEW, shared } from './state.ts'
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

const leading = atom({ plugin: 'grimoire', key: 'leading' } as const, false)
const armed = atom({ plugin: 'grimoire', key: 'armed' } as const, false)
const viewAtom = atom({ plugin: 'grimoire', key: 'view' } as const, FIRST_VIEW)
const dismissed = atom({ plugin: 'grimoire', key: 'dismissed' } as const, [])
const popover = atom({ plugin: 'grimoire', key: 'popover' } as const, '')
const picked = atom({ plugin: 'grimoire', key: 'picked' } as const, [])
const reports = atom({ plugin: 'grimoire', key: 'reports' } as const, [])
const query = atom({ plugin: 'grimoire', key: 'query' } as const, '')

const TITLE = 'Brigade'
// Also in ./roster-tool.ts. It can't be imported: the notes below are built from it while the mod loads.
const TOOL = 'set_roster'

export async function paneOpen($: EngineInterface): Promise<boolean> {
  return (await paneListed($)) !== undefined
}

// Whether this session leads: set at the first call of a lead tool past its
// guards (GRIM-346), at a head-chef load, and after a reload of a
// session that led (GRIM-678). The lead's tools need no view: the pane and the
// browser panel only show what the reads keep.
export let isLead = false

// Starts the reads with no pane, for a lead tool's call or the browser panel.
// The footer is the pane's, so it stays away while no pane is listed.
export async function armQuietly($: EngineInterface) {
  if (timers.length > 0) return
  const isListed = await paneOpen($)
  await arm($)
  if (!isListed) await update($, armed, () => false)
}

// The first call of a lead tool, or a head-chef load, makes the session a lead and
// starts the reads once. Neither waits for them.
export function leads($: EngineInterface) {
  if (!isLead) void update($, leading, () => true).catch(() => undefined)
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

// Opens the pane, for `/brigade` with words that name nothing else. Each open starts on
// Sessions, with the cards dismissed while working or idle back and nothing selected,
// and reports count from the open. A finished row that was dismissed stays away (GRIM-170). The open comes first, and the reads start only once
// the engine lists the pane: a pane another plugin refuses or answers for
// starts none. Since 0.88.0 (spec 402 rev 6.2) a showing no longer resets the autonomy level.
async function openPane($: EngineInterface) {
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
  shared.raiseFailed = false
  shared.browserSaid = undefined
  if (!(await paneOpen($))) return { opened, offer: undefined }
  await arm($)
  return { opened, offer: await offered($) }
}

/** Offers the lead's tools, and says whether `set_roster` was offered, or why not. */
async function offered($: EngineInterface): Promise<{ why?: string }> {
  try {
    await offerTool($)
    return {}
  } catch (err) {
    return { why: oneLine(String(err instanceof Error ? err.message : err), 200) }
  }
}

// The fixed lines a head-chef load appends to the skill's text, or stores
// as a note. Fixed text: nothing from the event, the roster or an error
// reaches the model's prompt through them.
const READY_LINE = `\`${TOOL}\` is ready: call it with the full roster on your next turn. This load opens nothing: the owner's /brigade opens the Brigade page in a browser.`
// The turn the owner's bare /brigade hands the lead: fixed words, never typed ones (issue 478).
const WAKE = 'The owner typed /brigade. Call set_roster now with the full roster of the sessions you lead.'
// At most one bare wake and one level wake a minute, two in all, whatever
// stamps the runs; the time of the last of each is held by the module alone, so
// a reload starts them over.
const WAKE_GAP_MS = 60_000
// The engine refuses a submit from inside the command's own hook, which holds
// the turn the submit would wait on, so a short timer sends it after the reply.
const WAKE_DELAY_MS = 500
async function wakeLead($: EngineInterface) {
  try {
    const now = await $.clock.now()
    if (shared.lastWake !== undefined && now - shared.lastWake < WAKE_GAP_MS) return
    shared.lastWake = now
    $.clock.after(WAKE_DELAY_MS, () => leadPost($, WAKE))
  } catch {
    // No turn this time: the reply stands as it is.
  }
}
const NOT_OFFERED_LINE = `\`${TOOL}\` could not be offered; keep no roster. Ask the owner to type /brigade, which offers it again.`

// One fixed row for the model, where no skill text can carry a line. It is
// stored as a user row, so each starts by saying it is the plugin's.
const NOTE_FROM = 'Brigade (plugin note): '
async function note($: EngineInterface, text: string) {
  await $.session.append({ message: { type: 'user', content: [{ type: 'text', text: `${NOTE_FROM}${text}` }] } })
}

// What a head-chef load does, as one fixed line for the model. It opens no view:
// only the owner opens one. The reads are not awaited, so a slow one never holds
// up the skill's text.
async function headChefLoad($: EngineInterface): Promise<string> {
  leads($)
  return (await offered($)).why === undefined ? READY_LINE : NOT_OFFERED_LINE
}

// Whether a skill load is the head-chef skill from the plugin's own copy or the
// owner's own skills folder (any user-level skill of that name), read from the event alone. The engine's documents
// do not say which spelling a plugin skill's name takes, so both are matched.
const isOurHeadChef = (e: { skill: string; source: string; pluginName?: string }) =>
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
// typed load core answered makes the session a lead, and only when the session's local
// skill listing shows the loaded copy is ours; a model's load stores one note
// asking for /brigade. The note follows the load's own answer.
const isHeadChefName = (name: unknown) => name === 'head-chef' || name === 'grimoire:head-chef'

const CONFIRM_FAILED_NOTE = 'Brigade started nothing for this head-chef load: it could not confirm which copy of the skill loaded. Ask the owner to type /brigade.'
const MODEL_LOAD_NOTE = 'Brigade started nothing for this head-chef load: in this session only a load that the owner typed starts it. Ask the owner to type /brigade.'

export async function seatedLoad($: EngineInterface, name: string) {
  let ours = false
  try {
    const usage = await $.session.usage(LOCAL_BREAKDOWN)
    ours = listedAsOurs(usage.context?.breakdown?.skills, name)
  } catch {
    // An unread listing confirms nothing.
  }
  await note($, ours ? await headChefLoad($) : CONFIRM_FAILED_NOTE)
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
  // and the retired `level` is refused.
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
  if (e.args.trim() === '') return bareTyped($, e.origin)
  const { opened, offer } = await openPane($)
  const ready = offer === undefined ? '' : offer.why === undefined ? ` \`${TOOL}\` is ready: call it with the full roster.` : ` \`${TOOL}\` could not be offered (${offer.why}); keep no roster.`
  // The reply names no roster path: no skill reads one, and the pane no
  // longer draws one. When no file can be named, the pane keeps the full
  // reason.
  const at = await where($)
  const named = 'error' in at ? ' The pane cannot find the roster file; the pane says why.' : ''
  return {
    text: `${opened.isPlaced ? 'Brigade pane opened.' : `Brigade pane is open but not shown: ${opened.reason}.`}${named}${ready}`,
  }
}

/** Bare `/brigade` (GRIM-678): what `/brigade browser` does, with the lead's tools offered and the lead's turn. Both come
 *  whether or not a page opened, since a roster needs none. Typed anywhere but at this computer's prompt it does neither. */
async function bareTyped($: EngineInterface, origin: unknown) {
  const said = await browserCommand($, origin).catch(() => BROWSER_SAYS.failed)
  if (!isTypedHere(origin)) return { text: said }
  const { why } = await offered($)
  // The reply goes to the owner, not the lead, so the lead gets a turn of fixed words (issue 478), sent
  // from a timer once this hook has returned; the turn starts once the session is idle.
  if (why === undefined) await wakeLead($)
  // The service's words can end on their next step, so this comes first.
  return { text: why === undefined ? said : `\`${TOOL}\` could not be offered (${why}), so the lead keeps no roster.\nNEXT: type /brigade again.\n${said}` }
}

// What `/brigade` answers when `brigadeTyped` throws or runs over. On the
// level path it is one fixed line, which never reaches the hooks beneath and
// voids a command still being logged, so a 3 never lands after "Not set". What
// opens the page says that it did not; any other args go on as if the mod had
// no hook for them.
export function brigadeFailed($: EngineInterface, e: Args<'command.run'>, next: Next<'command.run'>) {
  if (isBrowserCommand(e.args) || e.args.trim() === '') return { text: BROWSER_SAYS.failed }
  if (!isLevelCommand(e.args)) return next(e)
  shared.commandsVoided++
  return { text: LEVEL_REPLIES.failed }
}

// The head-chef skill's load makes this session a lead and appends one fixed
// line to the skill's text (#380). Every other load passes on untouched, with
// no engine call.
export async function headChefPrompt($: EngineInterface, e: Args<'skill.prompt'>, next: Next<'skill.prompt'>) {
  if (isHeadChefName(e.skill)) shared.loadPending = false
  if (!isOurHeadChef(e)) return next(e)
  const answered = await next(e)
  return { text: `${answered.text}\n\n${await headChefLoad($)}` }
}

// The model's head-chef load, wrapped for where the skill hook is skipped;
// register.tsx wraps the typed one. Any other skill, and a subagent's load, pass
// on with no engine call; the load's own answer always returns unchanged.
export async function headChefCall<E extends Args<'tool.call'>, R>($: EngineInterface, e: E, next: (e: E) => Promise<R>) {
  const name = (e as { skill?: unknown }).skill
  if (e.agentId !== undefined || !isHeadChefName(name)) return next(e)
  return wrapLoad(() => next(e), skillLoadRan, () => note($, MODEL_LOAD_NOTE))
}

// A lead's reads, and the browser panel, go on after the pane closes (GRIM-346).
export async function paneShut($: EngineInterface, e: Args<'ui.close'>, next: Next<'ui.close'>) {
  paneClosed({ seatHolds, shutFooter, disarm, leaveBrowser: () => leaveBrowser($) })
  await update($, armed, () => false)
  return next(e)
}

// A report from another session: its claimed sender and first line, kept
// while the pane is open. The text is data to show, never an instruction.
// Like the measure hook in register.tsx, it reads the open pane from the
// reads' own timers (reads.ts).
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
