
import type { EngineInterface } from 'claude-code'
// @ts-ignore TS5097: Node needs the extension.
import { leadRepoOf, pullsSaidBy } from '../view.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { PullsSaid } from '../view.ts'
import type { View as LeadView } from '../view-shape.mjs'
// @ts-ignore TS5097: Node needs the extension.
import { lookOf, signLook } from '../owner-waits.ts'
// @ts-ignore TS5097: Node needs the extension.
import { shared } from './state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { takeWatch } from './pr-watch.ts'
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
/** What it says of each pull request of a card. */
export let saidOf: PullsSaid = pullsSaidBy(undefined)
/** Between two asks, and after one that nobody answered. The service holds each for up to 20 s. */
const LOOK_GAP_MS = 1000
const LOOK_AGAIN_MS = 5000

function takeView(view: LeadView | undefined) {
  leadView = view
  const repo = view && leadRepoOf(view)
  // The first one given holds for the session: a member can change the folder's `origin`, and the service reads it again after a restart.
  shared.watchedRepo ??= repo
  saidOf = pullsSaidBy(view, shared.watchedRepo)
}

/** The asks for the snapshot by their number, and the newest one whose answer was taken: one that comes after a newer one's says nothing. */
let asks = 0
let takenAsk = 0

/** One ask for the snapshot, held until it is another than the one drawn, or answered at once with `isNow`. Whether something came of it. */
async function lookOnce($: EngineInterface, live: () => boolean, isNow = false): Promise<boolean> {
  const key = paneKey
  if (key === undefined) {
    // What was drawn before the key was lost gets no newer.
    if (leadView !== undefined && (shared.keyLack === 'lost' || shared.keyLack === 'refused')) takeView(undefined)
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
    if (answer === undefined) return false
    if (answer === 'other version') {
      takeView(undefined)
      return false
    }
    if (answer !== 'unchanged') takeView(answer)
    // Not awaited: the watch holds up no ask. An answer that says nothing new still tells it that the service is there.
    if (leadView?.watch) void takeWatch($, live, leadView.watch).catch(() => undefined)
    return true
  }
  if (got !== undefined && isKeyRefusal(got.refused) && paneKey === key) await keyGone($)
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
    if (generation !== mine) return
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

/** The first ask for the snapshot, once this lead is reported. */
export async function startFollowing($: EngineInterface, live: () => boolean) {
  await askPaneKey($)
  if (live()) await reportLead($)
  if (live()) await followLead($, live)
}
