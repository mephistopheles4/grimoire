// How this session becomes the lead: the `/brigade` command, which opens the Brigade
// panel in the chat or in a browser, a head-chef load, the offer of the lead's tools, and the reports other sessions send.

import { atom, update } from 'claude-code'
import type { Args, EngineInterface, Next } from 'claude-code'
// @ts-ignore TS5097: Node needs the extension.
import { leadPost } from '../lead-relay.ts'
// @ts-ignore TS5097: Node needs the extension.
import { listedAsOurs, oneLine, report, skillLoadRan } from '../roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import { BROWSER_SAYS, allowSays, isAllowCommand, isBrowserCommand, isSignOutCommand, isTypedAway, isTypedHere } from '../browser-panel.ts'
// @ts-ignore TS5097: Node needs the extension.
import { LEVEL_REPLIES, isLevelCommand } from '../decisions.ts'
// @ts-ignore TS5097: Node needs the extension.
import { heardFrom } from '../quiet.ts'
// @ts-ignore TS5097: Node needs the extension.
import { shared } from './state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { offerContextTool } from './context-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { offerLevelTool } from './level-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { LEVEL_NOT_WOKEN, LEVEL_WAKE, beforeGoal, levelCommand, levelSid } from './level.ts'
// @ts-ignore TS5097: Node needs the extension.
import { offerLogTool } from './log-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { LOCAL_BREAKDOWN, arm, quietRows, timers, watch } from './reads.ts'
// @ts-ignore TS5097: Node needs the extension.
import { offerRosterTool } from './roster-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { offerStartTool } from './start-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { offerStopTool } from './stop-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { browserCommand, readyForChat, signOutCommand } from './browser.ts'

const leading = atom({ plugin: 'grimoire', key: 'leading' } as const, false)
const reports = atom({ plugin: 'grimoire', key: 'reports' } as const, [])

// Also in ./roster-tool.ts. It can't be imported: the notes below are built from it while the mod loads.
const TOOL = 'set_roster'
/** The answer to `/brigade` with words it does not take. */
const NO_SUCH_WORDS = 'Nothing was done: `/brigade` does not take those words.\nNEXT: type /brigade alone to open the Brigade page, /brigade browser to open it in a browser, /brigade browser sign-out to end every sign-in that a browser keeps for it, /brigade manual, auto or turbo to set the level, or /brigade allow to see the command that stops the questions before Brigade\'s tools.'

// Whether this session leads: set at the first call of a lead tool past its
// guards (GRIM-346), at a head-chef load, and after a reload of a
// session that led (GRIM-678). The lead's tools need no view: the page
// only shows what the reads keep.
export let isLead = false

// Starts the reads, for a lead tool's call or the browser panel.
export async function armQuietly($: EngineInterface) {
  if (timers.length === 0) await arm($)
}

// The first call of a lead tool, or a head-chef load, makes the session a lead and
// starts the reads once. Neither waits for them.
export function leads($: EngineInterface) {
  if (!isLead) void update($, leading, () => true).catch(() => undefined)
  isLead = true
  if (timers.length === 0) armQuietly($).catch(() => undefined)
}

// set_roster, and with it log_decision,
// read_autonomy (spec 402), stop_member, start_member
// (issue 543) and read_context (spec 492), wherever the mod offers a tool. A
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
const READY_LINE = `\`${TOOL}\` is ready: call it with the full roster on your next turn. This load opens nothing: the owner's /brigade opens the Brigade page.`
// The turn the owner's bare /brigade hands the lead: fixed words, never typed ones (issue 478).
const WAKE = 'The owner typed /brigade. Call set_roster now with the full roster of the sessions you lead.'
/** Beside it where the chat draws pages: only a call of the model's puts one there. */
const WAKE_IN_CHAT = `${WAKE} Then call open_brigade once: it shows the Brigade page in this chat.`
// At most one bare wake and one level wake a minute, two in all, whatever
// stamps the runs; the time of the last of each is held by the module alone, so
// a reload starts them over.
const WAKE_GAP_MS = 60_000
// The engine refuses a submit from inside the command's own hook, which holds
// the turn the submit would wait on, so a short timer sends it after the reply.
const WAKE_DELAY_MS = 500
/** Whether the turn is on its way. */
async function wakeLead($: EngineInterface, text: string): Promise<boolean> {
  try {
    const now = await $.clock.now()
    if (shared.lastWake !== undefined && now - shared.lastWake < WAKE_GAP_MS) return false
    shared.lastWake = now
    $.clock.after(WAKE_DELAY_MS, () => leadPost($, text))
    return true
  } catch {
    // No turn this time.
    return false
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
// typed load core answered, or the command of a press on Make lead (./lead-ask.ts),
// makes the session a lead, and only when the session's local
// skill listing shows the loaded copy is ours; a model's load stores one note
// asking for /brigade. The note follows the load's own answer.
const isHeadChefName = (name: unknown) => name === 'head-chef' || name === 'grimoire:head-chef'

const CONFIRM_FAILED_NOTE = 'Brigade started nothing for this head-chef load: it could not confirm which copy of the skill loaded. Ask the owner to type /brigade.'
const MODEL_LOAD_NOTE = 'Brigade started nothing for this head-chef load: in this session only a load that the owner typed starts it. Ask the owner to type /brigade.'

/** The load that is being seated, or the last one. */
let seated: Promise<void> = Promise.resolve()
/** Settles once no load is being seated. */
export const seating = () => seated.catch(() => undefined)

export function seatedLoad($: EngineInterface, name: string): Promise<void> {
  return (seated = seatLoad($, name))
}

async function seatLoad($: EngineInterface, name: string) {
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
  if (isSignOutCommand(e.args)) return { text: await signOutCommand($, e.origin) }
  if (isAllowCommand(e.args)) return { text: allowSays($.plugin.root) }
  if (e.args.trim() === '') return bareTyped($, e.origin)
  return { text: NO_SUCH_WORDS }
}

/** Bare `/brigade` typed here in a chat that draws pages (GRIM-767): the lead's turn puts the page into it, and no browser
 *  opens. Undefined where the page cannot come that way, so the browser stays the way. */
async function typedInChat($: EngineInterface): Promise<string | undefined> {
  if (!(await readyForChat($)) || (await offered($)).why !== undefined) return undefined
  return (await wakeLead($, WAKE_IN_CHAT)) ? BROWSER_SAYS.inChat : BROWSER_SAYS.inChatAlready
}

/** Bare `/brigade` in every other case (GRIM-678): what `/brigade browser` does, with the lead's tools offered and the lead's turn. Both come
 *  whether or not a page opened, since a roster needs none. Over Remote Control it answers with the join link in
 *  place of the page (GRIM-712), and from any other origin it does nothing. */
async function bareTyped($: EngineInterface, origin: unknown) {
  const inChat = isTypedHere(origin) ? await typedInChat($) : undefined
  if (inChat !== undefined) return { text: inChat }
  const said = await browserCommand($, origin).catch(() => BROWSER_SAYS.failed)
  if (!isTypedHere(origin) && !isTypedAway(origin)) return { text: said }
  const { why } = await offered($)
  // The reply goes to the owner, not the lead, so the lead gets a turn of fixed words (issue 478), sent
  // from a timer once this hook has returned; the turn starts once the session is idle.
  if (why === undefined) await wakeLead($, WAKE)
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
  if (isSignOutCommand(e.args)) return { text: BROWSER_SAYS.notSignedOut }
  if (!isLevelCommand(e.args)) return next(e)
  shared.commandsVoided++
  return { text: LEVEL_REPLIES.failed }
}

// The head-chef skill's load makes this session a lead and appends one fixed
// line to the skill's text (#380). Every other load passes on untouched, with
// no engine call.
export async function headChefPrompt($: EngineInterface, e: Args<'skill.prompt'>, next: Next<'skill.prompt'>) {
  if (isHeadChefName(e.skill)) {
    shared.loadPending = false
    shared.headChefLoads++
  }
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

// A report from another session: its claimed sender and first line, kept
// while the reads run. The text is data to show, never an instruction.
// It tells that from the reads' own timers (reads.ts).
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
