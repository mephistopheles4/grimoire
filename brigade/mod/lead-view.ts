
import type { EngineInterface } from 'claude-code'
import type { Card } from '../types'
// @ts-ignore TS5097: Node needs the extension.
import { leadRepoOf, pullsSaidBy, sessionsSaidBy } from '../view.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { Moves, PullsSaid } from '../view.ts'
import type { View as LeadView } from '../view-shape.mjs'
// @ts-ignore TS5097: Node needs the extension.
import { lookOf, signLook } from '../owner-waits.ts'
// @ts-ignore TS5097: Node needs the extension.
import { shared } from './state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { watchPulls } from './pr-watch.ts'
// @ts-ignore TS5097: Node needs the extension.
import { generation, timers } from './reads.ts'
// @ts-ignore TS5097: Node needs the extension.
import { reportLead } from './browser.ts'
// @ts-ignore TS5097: Node needs the extension.
import { askPane, askPaneKey, isKeyRefusal, keyGone, paneKey } from './key.ts'


// --- the PR details --------------------------------------------------------
//
// What `gh` says of a pull request comes from the lead's snapshot, which the Brigade service gathers once for
// every surface (docs/adr/0074-every-brigade-adapter-reads-one-snapshot.md). The page draws its own roster and
// finds each pull request's row in it. A card the snapshot does not hold draws its own words, as every card does
// while there is none: the service is not there, is of another version, or this mod holds no key it counts.

/** The last snapshot of this lead, kept while the service does not answer. */
export let leadView: LeadView | undefined
/** The session whose report that snapshot is of: a clear or a resume moves to another. */
export let viewSid: string | undefined
/** What it says of each pull request of a card. */
export let saidOf: PullsSaid = pullsSaidBy(undefined)
/** Why there is none newer. A mod that holds no key is told by `keyLack`. */
export let viewLack: 'no answer' | 'other version' | undefined
/** Between two asks, and after one that nobody answered. The service holds each for up to 20 s. */
const LOOK_GAP_MS = 1000
const LOOK_AGAIN_MS = 5000

function takeView(view: LeadView | undefined, lack: typeof viewLack) {
  leadView = view
  viewSid = shared.keptSid
  const repo = view && leadRepoOf(view)
  // The first one given holds for the session: a member can change the folder's `origin`, and the service reads it again after a restart.
  if (repo !== undefined && !shared.isRepoGiven) [shared.watchedRepo, shared.isRepoGiven] = [repo, true]
  saidOf = pullsSaidBy(view, shared.isRepoGiven ? shared.watchedRepo : undefined)
  viewLack = lack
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
  const mine = ++asks
  const asked = JSON.stringify({ page: 'pane', ...(leadView === undefined || isNow ? {} : { epoch: leadView.header.epoch, version: leadView.header.version }) })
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

/** Reports a change of the owner's at once, and asks for the snapshot that has it. */
export async function lookAnew($: EngineInterface) {
  if (timers.length === 0) return
  const mine = generation
  nextLook ??= looking = looking.then(async () => {
    nextLook = undefined
    await reportLead($)
    await lookOnce($, () => generation === mine, true).catch(() => false)
  })
  await nextLook
}

/** Asks for the snapshot, one call after another, while the reads go on (docs/adr/0075-an-adapter-learns-of-a-change-by-a-held-call.md). */
async function followLead($: EngineInterface, live: () => boolean) {
  const isHeard = await lookOnce($, live).catch(() => false)
  if (!live()) return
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

// Where the snapshot has cards that is not their status (a move to idle or to an
// end, or a member that failed or is not answering), by card title.
export const movesOf = (cards: readonly Card[]): Moves => sessionsSaidBy(leadView, cards).moves
