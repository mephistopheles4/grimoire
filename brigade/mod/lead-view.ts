// The lead's snapshot as the Brigade service last gave it, and the calls that
// keep it current while the reads go on.

import { atom, read } from 'claude-code'
import type { EngineInterface } from 'claude-code'
// @ts-ignore TS5097: Node needs the extension.
import { leadRepoOf, pullsSaidBy, sessionsSaidBy } from '../view.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { PullsSaid } from '../view.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { Wanted } from '../decisions.ts'
import { OTHER_VERSION } from '../view-shape.mjs'
import type { View as LeadView, ViewCard } from '../view-shape.mjs'
// @ts-ignore TS5097: Node needs the extension.
import { keyStepSays, lookOf, signLook } from '../owner-waits.ts'
// @ts-ignore TS5097: Node needs the extension.
import { redraw, shared } from './state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { prunePutAway, pruneWaitDismissed } from './cards.ts'
// @ts-ignore TS5097: Node needs the extension.
import { watchPulls } from './pr-watch.ts'
// @ts-ignore TS5097: Node needs the extension.
import { generation, timers } from './reads.ts'
// @ts-ignore TS5097: Node needs the extension.
import { queryFrom } from './log.ts'
// @ts-ignore TS5097: Node needs the extension.
import { reportLead } from './browser.ts'
// @ts-ignore TS5097: Node needs the extension.
import { askPane, askPaneKey, isKeyRefusal, keyGone, paneKey } from './key.ts'
// @ts-ignore TS5097: Node needs the extension.
import { isCopyOff } from './service.ts'

const query = atom({ plugin: 'grimoire', key: 'query' } as const, '')

// --- the PR details --------------------------------------------------------
//
// What `gh` says of a pull request comes from the lead's snapshot, which the Brigade service gathers once for
// every surface (docs/adr/0074-every-brigade-adapter-reads-one-snapshot.md). The pane draws its own roster and
// finds each pull request's row in it. A card the snapshot does not hold draws its own words, as every card does
// while there is none: the service is not there, is of another version, or this pane holds no key it counts.

/** The last snapshot of this lead, kept while the service does not answer. */
export let leadView: LeadView | undefined
/** The session whose report that snapshot is of: a clear or a resume moves to another. */
export let viewSid: string | undefined
/** The decisions it has of the session being read, and not of one before a clear or a resume. */
export const viewDecisions = () => (viewSid === shared.tabRead.sid ? (leadView?.decisions ?? undefined) : undefined)
/** What it says of each pull request of a card. */
export let saidOf: PullsSaid = pullsSaidBy(undefined)
/** Why there is none newer. A pane that holds no key is told by `keyLack`. */
export let viewLack: 'no answer' | 'other version' | undefined
/** Between two asks, and after one that nobody answered. The service holds each for up to 20 s. */
const LOOK_GAP_MS = 1000
const LOOK_AGAIN_MS = 5000

function takeView(view: LeadView | undefined, lack: typeof viewLack) {
  leadView = view
  viewSid = shared.keptSid
  // A question whose act is gone goes with it, or the next time in a terminal would start with it drawn (GRIM-620).
  if (view && shared.terminalAsked && !view.cards.some(({ member }) => member?.id === shared.terminalAsked?.id && member?.acts.includes(shared.terminalAsked!.act))) shared.terminalAsked = undefined
  const repo = view && leadRepoOf(view)
  // The first one given holds for the session: a member can change the folder's `origin`, and the service reads it again after a restart.
  if (repo !== undefined && !shared.isRepoGiven) [shared.watchedRepo, shared.isRepoGiven] = [repo, true]
  saidOf = pullsSaidBy(view, shared.isRepoGiven ? shared.watchedRepo : undefined)
  viewLack = lack
}

/** What the owner chose of the decisions: the search, the pages of History and the entries skipped, by their keys. */
async function wantedNow($: EngineInterface): Promise<Wanted> {
  const search = queryFrom(await read($, query))
  const own = `${shared.tabRead.sid} `
  const keys = [...shared.skipped].filter(k => k.startsWith(own)).map(k => k.slice(own.length))
  return { ...(search === '' ? {} : { search }), ...(shared.historyPages === 1 ? {} : { historyPages: shared.historyPages }), ...(keys.length === 0 ? {} : { skipped: keys }) }
}

/** The asks for the snapshot by their number, and the newest one whose answer was taken: one that comes after a newer one's says nothing. */
let asks = 0
let takenAsk = 0

/** One ask for the snapshot, held until it is another than the one drawn, or answered at once with `isNow`. Whether something came of it. */
async function lookOnce($: EngineInterface, live: () => boolean, isNow = false): Promise<boolean> {
  const key = paneKey
  if (key === undefined) {
    // What was drawn before the key was lost gets no newer.
    if (leadView !== undefined && (shared.keyLack === 'lost' || shared.keyLack === 'refused')) takeView(undefined, viewLack)
    return false
  }
  const wanted = await wantedNow($)
  const mine = ++asks
  const asked = JSON.stringify({ page: 'pane', ...wanted, ...(leadView === undefined || isNow ? {} : { epoch: leadView.header.epoch, version: leadView.header.version }) })
  const got = await askPane($, { look: { asked, mac: signLook(key, asked) } })
  if (!live()) return false
  if (mine < takenAsk) return true
  takenAsk = mine
  if (typeof got === 'string') {
    const answer = lookOf(got)
    if (answer === undefined) viewLack = 'no answer'
    else if (answer === 'unchanged') [viewLack, viewSid] = [undefined, shared.keptSid]
    else if (answer === 'other version') takeView(undefined, answer)
    else takeView(answer, undefined)
    return answer !== undefined && answer !== 'other version'
  }
  if (got !== undefined && isKeyRefusal(got.refused)) {
    if (paneKey === key) await keyGone($)
    return false
  }
  // Also when the service holds no report of this lead, as after it started again: the list of what waits tells that, and the next tick reports.
  viewLack = 'no answer'
  return false
}

/** The last ask that does not wait, and the one behind it, which every caller meanwhile shares. */
let looking: Promise<unknown> = Promise.resolve()
let nextLook: Promise<unknown> | undefined

/** Draws again after a change of the owner's: what the mod itself keeps at once, and then the decisions as the service
 *  gives them, with the change in the report and in what is asked. */
export async function drawAnew($: EngineInterface) {
  await redraw($)
  if (timers.length === 0) return
  const mine = generation
  nextLook ??= looking = looking.then(async () => {
    nextLook = undefined
    await reportLead($)
    await lookOnce($, () => generation === mine, true).catch(() => false)
  })
  await nextLook
  await redraw($)
}

/** Asks for the snapshot, one call after another, while the reads go on (docs/adr/0075-an-adapter-learns-of-a-change-by-a-held-call.md). */
async function followLead($: EngineInterface, live: () => boolean) {
  const [view, lack, sid] = [leadView, viewLack, viewSid]
  const isHeard = await lookOnce($, live).catch(() => false)
  if (!live()) return
  if (view !== leadView || lack !== viewLack) {
    // A snapshot ends a waiting card's dismissal when the card no longer waits (S9). With none, nothing is known of it.
    if (leadView !== undefined) {
      pruneWaitDismissed(shared.loadedCards, sessionsSaidBy(leadView, shared.loadedCards).moves)
      await prunePutAway($, shared.loadedCards).catch(() => undefined)
    }
    await redraw($).catch(() => undefined)
  } else if (sid !== viewSid) await redraw($).catch(() => undefined)
  $.clock.after(isHeard ? LOOK_GAP_MS : LOOK_AGAIN_MS, () => void (live() && followLead($, live)))
}

/** The first ask for the snapshot, once this lead is reported, and then the watch's first read, which goes by what it says. */
export async function startFollowing($: EngineInterface, live: () => boolean) {
  try {
    await askPaneKey($)
    await reportLead($)
    if (live()) await followLead($, live)
  } finally {
    if (live()) void watchPulls($, live, false).catch(() => undefined)
  }
}

/** The line of a tab while it lacks details, which `what` names. */
export function viewLacks(what: string): string | undefined {
  if (viewLack === 'other version') return OTHER_VERSION
  if (shared.keyLack === 'refused' || shared.keyLack === 'lost') return `${what} unavailable: the Brigade service gave this pane no key, or its key no longer counts. ${keyStepSays(isCopyOff())}`
  return viewLack !== undefined || shared.keyLack === 'unreached' ? `${what} unavailable` : undefined
}
export const pullsLack = () => viewLacks('PR details') ?? (leadView?.pullRequests.unavailable === true ? 'PR details unavailable' : undefined)

// Whether the service has a chat to open for what the snapshot says: a session's Remote Control
// link, or a Codex member's chat (GRIM-159). It keeps both links to itself.
export const canOpenSaid = (said: Pick<ViewCard, 'canOpen' | 'member'> | undefined) => said?.canOpen === true || said?.member?.acts.includes('open') === true
