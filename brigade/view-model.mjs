// What a lead's view shows, decided once for the Brigade pane (mod/draw-pane.tsx,
// view.ts) and the Brigade panel (panel/panel.js, service/panel-view.ts):
// which cards show and in which group, their words, when one may be dismissed
// and when it comes back, the level's words, an age and a reset time
// (brigade-panel C40). Each surface keeps its own
// drawing, and its own list of the cards dismissed there.
//
// This file runs in three places: the mod's engine and Node load it as a
// module, and panel/assemble.ts puts it into the page's script. So it imports
// nothing, touches no DOM and no Node, and exports only `export const` and
// `export function` at the start of a line, which is all assemble.ts accepts.

/**
 * The page's checks refuse two opening braces in a row, so no type here is
 * written as an object literal inside the braces of a tag.
 * @typedef {object} StatusLook
 * @property {string} glyph
 * @property {string} word
 * @property {string} color
 * @property {string} cls
 * @property {'working' | 'finished'} group
 * @typedef {object} Shown A card as one surface shows it.
 * @property {string} [word]
 * @property {unknown} [since]
 * @typedef {object} LookInput
 * @property {unknown} status The card's stored status, or the one its member's state gives.
 * @property {string} [state] Its member's state, in the words of `memberWord`.
 * @property {string} [move] Where the session itself was last seen: waiting, idle, done or stopped.
 * @property {boolean} isCard Whether the roster holds it. A member with no card of its own has none.
 * @typedef {object} Look
 * @property {string | undefined} word
 * @property {string | undefined} group
 * @typedef {object} Form
 * @property {boolean} [short]
 * @typedef {object} SessionRow One row the caller has, with its look.
 * @property {unknown} item
 * @property {string | undefined} word
 * @property {string | undefined} group
 * @typedef {object} Todo
 * @property {boolean} [done]
 * @property {boolean} [ticked]
 * @typedef {object} SessionsInput
 * @property {Surface} surface
 * @property {SessionRow[]} rows
 * @property {Todo[]} [todos]
 * @property {number} [requests]
 * @property {number} [hidden]
 * @typedef {object} SessionsTree
 * @property {SessionsGroup[]} groups
 * @property {number} hidden
 * @typedef {object} SessionsGroup
 * @property {string} key
 * @property {string} title
 * @property {number} count
 * @property {string} hint
 * @property {ShownRow[]} rows
 * @property {number} [working] Working and idle's rows that work (GRIM-530).
 * @typedef {object} ShownRow
 * @property {unknown} item
 * @property {string | undefined} word
 * @typedef {'desktop' | 'terminal' | 'panel'} Surface
 * @typedef {1 | 2 | 3} Level
 */

/** The four stored statuses: working, idle, done, stopped, in the strip's and
 *  legend's display order. An older roster's `needs-you` is read as `idle`
 *  before it gets here (`card()` in roster.ts).
 *  @type {ReadonlyMap<string, StatusLook>} */
export const STATUS = new Map([
  ['working', { glyph: '◐', word: 'working', color: 'suggestion', cls: 'ok', group: 'working' }],
  ['idle', { glyph: '○', word: 'idle', color: 'warning', cls: 'idle', group: 'working' }],
  ['done', { glyph: '✓', word: 'done', color: 'success', cls: 'done', group: 'finished' }],
  ['stopped', { glyph: '–', word: 'stopped', color: 'inactive', cls: 'stopped', group: 'finished' }],
])

/** A stored status's look, or undefined for anything but the four words: a
 *  card of no known status is shown nowhere.
 *  @param {unknown} status
 *  @returns {StatusLook | undefined} */
export const statusOf = status => (typeof status === 'string' ? STATUS.get(status) : undefined)

/** The state of a member that the owner has in a terminal of their own (docs/adr/0094). No record says it: the service's
 *  snapshot does, in place of the record's `stopped`. */
export const IN_TERMINAL = 'in terminal'

/** How the service's settings line goes on, for a resumed member that is not on the model or effort it started on (GRIM-617). */
export const STARTED_ON = '(started on'

/** Whether a settings line of the service's says so, or that what it started on was not kept.
 *  @param {unknown} settings */
export const isOffStart = settings => typeof settings === 'string' && settings.includes(STARTED_ON)

/** What a card asks before it opens its member in a terminal, or nothing for a member that is not at work.
 *  @param {{ name: string, state: string, isLive: boolean }} member
 *  @returns {string | undefined} */
export function openingAsks({ name, state, isLive }) {
  if (!isLive || state === 'idle') return undefined
  return `Open ${name} in a terminal? It is in the middle of work, and this cuts its turn off.${state === 'waiting' ? ' Its permission request is withdrawn.' : ''}`
}

/** @param {{ name: string }} member */
export const takingBackAsks = ({ name }) => `Take ${name} back? This ends the program in its terminal, in the middle of a turn too.`

/** A card's final word and group, for every surface (ADR 0074). A
 *  failed member with no roster card is failed, under Working. Behind a working
 *  or idle card, a member that failed or is not answering gives that word, under
 *  Working, and one done or stopped gives that word, in the third group. A
 *  `move` to done or stopped does the same and comes first, and a `move` to
 *  waiting or idle makes a working card idle, which the `state` alone never does.
 *  @param {LookInput} input
 *  @returns {Look} */
export function cardLook({ status, state, move, isCard }) {
  // The owner is at work in it, whatever the lead wrote on its card.
  if (state === IN_TERMINAL) return { word: IN_TERMINAL, group: 'working' }
  if (state === 'failed' && !isCard) return { word: 'failed', group: 'working' }
  const look = statusOf(status)
  if (status === 'working' || status === 'idle') {
    if (move === 'done' || move === 'stopped') return { word: move, group: 'finished' }
    if (state === 'failed' || state === 'not answering') return { word: state, group: 'working' }
    if (state === 'done' || state === 'stopped') return { word: state, group: 'finished' }
    if (status === 'working' && (move === 'waiting' || move === 'idle')) return { word: 'idle', group: 'working' }
  }
  return { word: look?.word, group: look?.group }
}

/** The Sessions groups' titles, by key, in the order both surfaces draw them
 *  (S3.3, 1). The second counts idle cards beside working ones, and says so,
 *  so its count reads the same on the pane and the panel (GRIM-292).
 *  @type {ReadonlyMap<string, string>} */
export const SESSION_GROUPS = new Map([
  ['waiting', 'Waiting on you'],
  ['working', 'Working and idle'],
  ['finished', 'Done and stopped'],
])

/** What an empty Sessions group says, on the pane (Desktop and the terminal)
 *  and on the panel: each surface's own words, kept here in one table
 *  (brigade-panel C41). The panel's finished group is not drawn when empty.
 *  @type {Readonly<Record<'pane' | 'panel', Readonly<Record<string, string>>>>} */
export const SESSION_HINTS = {
  pane: { waiting: 'Decisions and reviews.', working: 'No session is working.', finished: 'Sessions the owner closed.' },
  panel: { waiting: 'Nothing. Permissions and to-dos show here.', working: 'No session is working.', finished: '' },
}

/** The Sessions tab, decided once for both surfaces (brigade-panel C41): its three
 *  groups in order, each with its title, count and empty hint, the rows of
 *  Working and Done and stopped in the order given, and the count Waiting on
 *  you shows. Whether a row offers Dismiss is `canDismiss`, which each surface
 *  asks where it draws the button. A row is the
 *  caller's own value, carried as `item`, so each surface draws its own row;
 *  a row of no known group (a card of no known status) is in none.
 *  `hidden` is how many rows the surface's own dismissed list keeps out.
 *  @param {SessionsInput} input
 *  @returns {SessionsTree} */
export function sessionsView({ surface, rows, todos = [], requests = 0, hidden = 0 }) {
  const hints = SESSION_HINTS[surface === 'panel' ? 'panel' : 'pane']
  /** @param {string} key */
  const of = key => rows
    .filter(row => row.group === key)
    .map(row => ({ item: row.item, word: row.word }))
  const waiting = requests + todos.filter(todo => !todo.done && !todo.ticked).length
  const group = (key, count, list) => ({ key, title: SESSION_GROUPS.get(key) ?? '', count, hint: hints[key] ?? '', rows: list })
  // In Working and idle, the working rows come first, so the owner can count them at a glance;
  // each part keeps the order given (GRIM-530).
  const all = of('working')
  const busy = all.filter(row => row.word === 'working')
  const working = [...busy, ...all.filter(row => row.word !== 'working')]
  const finished = of('finished')
  return { groups: [group('waiting', waiting, []), { ...group('working', working.length, working), working: busy.length }, group('finished', finished.length, finished)], hidden }
}

/** @type {Readonly<Record<Surface, readonly string[]>>} */
const DISMISSABLE = {
  desktop: ['working', 'idle', 'done', 'stopped', 'failed', 'not answering'],
  terminal: ['working', 'done', 'stopped', 'failed', 'not answering'],
  panel: ['idle', 'done', 'stopped', 'failed'],
}

/** Whether a card showing `word` offers Dismiss on `surface` (S3.3, 4): a
 *  waiting card's Dismiss is Desktop's alone, and the panel offers none on a
 *  working card.
 *  @param {string | undefined} word
 *  @param {Surface} surface
 *  @returns {boolean} */
export const canDismiss = (word, surface) => word !== undefined && (DISMISSABLE[surface] ?? []).includes(word)

/** Whether a card dismissed while it showed `was` shows again now: an
 *  idle one when it stops being idle or waits again from a new time, a working
 *  one when it turns idle, and any other when it works or waits again. Each does when its member is in the owner's terminal.
 *  @param {Shown} was
 *  @param {Shown} now
 *  @returns {boolean} */
export function isBack(was, now) {
  if (now.word === IN_TERMINAL) return was.word !== IN_TERMINAL
  if (was.word === 'idle') return now.word !== 'idle' || now.since !== was.since
  if (was.word === 'working') return now.word === 'idle'
  return now.word === 'working' || now.word === 'idle'
}

/** The levels' names.
 *  @type {Readonly<Record<Level, string>>} */
export const LEVEL_NAMES = { 1: 'Manual', 2: 'Auto', 3: 'Turbo' }

/** What each level lets the lead do, in one sentence each, under the slider of
 *  both surfaces (S3.3, 6). read_autonomy and the docs keep the full list.
 *  @type {Readonly<Record<Level, string>>} */
export const LEVEL_LINES = {
  1: 'The lead asks you on every decision.',
  2: 'The lead decides and logs each decision. What your instructions file keeps for you waits here as a to-do.',
  3: "The lead decides everything toward your goal, also what your instructions file keeps for you. Only the app's own prompts and guardrails stop it.",
}

const MINUTE = 60000
const HOUR = 3600000
const DAY = 86400000
/** How far ahead of the clock a time may be and still have an age. */
export const AHEAD_MS = 2 * MINUTE

/** A span as its largest whole unit: "Nm", "Nh" or "Nd".
 *  @param {number} ms
 *  @returns {string} */
export const lasting = ms => (ms < HOUR ? `${Math.floor(ms / MINUTE)}m` : ms < DAY ? `${Math.floor(ms / HOUR)}h` : `${Math.floor(ms / DAY)}d`)

/** A time on the clock as an age: `now` under a minute, then whole minutes,
 *  hours and days. A time that is not a whole number from 0 to 2^53 - 1, or is
 *  more than 2 minutes ahead of the clock, has no age (S3.3, 8).
 *  @param {unknown} since
 *  @param {number} now
 *  @returns {string | undefined} */
export function ageText(since, now) {
  if (typeof since !== 'number' || !Number.isSafeInteger(since) || since < 0 || !Number.isFinite(now)) return undefined
  const gap = now - since
  if (gap < -AHEAD_MS) return undefined
  return gap < MINUTE ? 'now' : lasting(gap)
}

/** A live step's elapsed time: `14s`, `1m 12s`, or `1h 04m`. Undefined for a
 *  time that is not a non-negative safe integer or a non-finite clock.
 *  @param {unknown} since
 *  @param {number} now
 *  @returns {string | undefined} */
export function elapsedText(since, now) {
  if (typeof since !== 'number' || !Number.isSafeInteger(since) || since < 0 || !Number.isFinite(now)) return undefined
  const ms = Math.max(0, now - since)
  if (ms < MINUTE) return `${Math.floor(ms / 1000)}s`
  const totalSec = Math.floor(ms / 1000)
  if (ms < HOUR) {
    const m = Math.floor(totalSec / 60)
    const s = totalSec % 60
    return `${m}m ${String(s).padStart(2, '0')}s`
  }
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  return `${h}h ${String(m).padStart(2, '0')}m`
}

/** When a limit resets, from its time on the clock (S3.3, 7). The long form,
 *  for the pane: "Resets in N d N hr", "Resets in N hr N min" or "Resets in N
 *  min", a time in the past reading as 0 min. The short form, for the panel's
 *  row: "resets in 2h", never under a minute. Undefined for a time that is not
 *  a number.
 *  @param {number | undefined} at
 *  @param {number} now
 *  @param {Form} [form]
 *  @returns {string | undefined} */
export function resetsIn(at, now, form = {}) {
  if (typeof at !== 'number' || !Number.isFinite(at) || !Number.isFinite(now)) return undefined
  if (form.short === true) return `resets in ${lasting(Math.max(MINUTE, at - now))}`
  const mins = Math.max(0, Math.round((at - now) / MINUTE))
  const d = Math.floor(mins / 1440)
  const h = Math.floor((mins % 1440) / 60)
  const m = mins % 60
  return `Resets in ${d > 0 ? `${d} d ${h} hr` : h > 0 ? `${h} hr ${m} min` : `${m} min`}`
}

/** What the owner reads before admitting or refusing a session that asks to rejoin as a member that ended (brigade-service C152).
 *  `others` is how many more ask under the same name. The start of `id` tells two requests apart: `rejoin` gave each asker its own.
 *  @param {{ id: string, name: string, app: string, conversation: boolean, inWorktree: boolean }} asked
 *  @param {number} others */
export function rejoinSays({ id, name, app, conversation, inWorktree }, others) {
  return {
    title: `A session asks to rejoin as ${name}`,
    facts: `Request ${id.slice(0, 8)} · App: ${app === '' ? 'not named' : app} · ${conversation ? 'its app gave a chat id' : 'its app gave no chat id'} · ${inWorktree ? "in the member's worktree" : "not in the member's worktree"}`,
    warning: 'Unverified: any program on this computer can ask under this name, and the facts are its own word. Ask the session you reopened for its request number. Admit only if that number starts with the one shown here; otherwise refuse.',
    more: others > 0 ? `${others === 1 ? 'One other session asks' : `${others} other sessions ask`} under this name. If you admit this one, the ${others === 1 ? 'other is' : 'others are'} refused.` : undefined,
    effect: `Once admitted, its reports reach the lead under ${name}. To end that later, ask the lead to stop ${name}. The request waits 10 minutes at most.`,
  }
}
