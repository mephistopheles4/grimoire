// The lead's `view` tool (docs/adr/0076-a-snapshot-is-capped-and-names-what-it-left-out.md): the
// caller's own lead as its pane and panel draw it, in the snapshot's form for a lead, whole or by
// section. It names no lead in its input, so it answers for none but the caller.

import { HISTORY_PAGE, MAX_ENTRIES } from '../decisions.ts'
import { SECTION_TABS } from '../view-shape.mjs'
import type { Section } from '../view-shape.mjs'
import type { Leads } from './leads.ts'
import type { Answer, Args, Caller, Members } from './members.ts'
import { entryFields, requestFields, viewOf } from './panel-view.ts'
import type { Sources } from './panel-view.ts'
import type { Snapshots } from './snapshot.ts'
import { REFUSALS, VIEW_SAYS } from './words.ts'

type Parts = { sources: Sources; members: Pick<Members, 'of' | 'ownerEntries' | 'leadIdOfCall'>; snapshots: Snapshots; canOpenChats(): boolean; failed(what: string, problem: unknown): void }

/** The sources of a lead whose roster, log and level the service does not hold: a Claude Code lead's mod keeps them. It does not read the mod's report yet. */
const UNHELD: Pick<Sources, 'leads' | 'pullRequests'> = {
  leads: {
    roster: () => ({ error: VIEW_SAYS.unheld }),
    ticks: () => ({ error: VIEW_SAYS.unheld }),
    review: () => ({ error: VIEW_SAYS.unheld }),
    // The shape needs a level, so this is a placeholder: `omitted` lists `autonomy` as unavailable.
    autonomy: () => ({ kind: 'autonomy', v: 1, level: 1, setAt: 0, source: 'pane' }),
  },
  pullRequests: { look: () => ({ cards: [], answers: { base: new Map() }, isDown: false }) },
}

const isSection = (value: unknown): value is Section => typeof value === 'string' && Object.hasOwn(SECTION_TABS, value)

/** Whether the service holds a roster or a log of this lead. One that cannot be read is held. */
function holdsStateOf(leads: Pick<Leads, 'roster' | 'review'>, lead: string): boolean {
  const [roster, review] = [leads.roster(lead), leads.review(lead)]
  return 'error' in roster || roster.value !== undefined || 'error' in review || review.value.logs.some(({ log }) => log.entries.length > 0)
}

/** Answers one call of `view`. `from` is whose call it is, as the service sorted it. */
export function openLeadView({ sources, members, snapshots, canOpenChats, failed }: Parts): (who: Caller, from: { lead?: string } | { refused: string }, args: Args) => Answer {
  return (who, from, args) => {
    if ('refused' in from) return from
    if (who.isStranger) return { refused: REFUSALS.stranger }
    if (who.member) return { refused: REFUSALS.leadOnly }
    const { section, ...others } = args
    if (Object.keys(others).length > 0 || (section !== undefined && !isSection(section))) return { refused: REFUSALS.view }
    try {
      const { lead } = from
      const own = members.of(who.connection, lead)
      if (own.length === 0 && (lead === undefined || !holdsStateOf(sources.leads, lead))) return { refused: REFUSALS.viewNothing }
      const held: Sources = lead === undefined ? { ...sources, ...UNHELD, members: { ...sources.members, of: () => own } } : sources
      // A section asked for alone may have more of the log than a page shows first.
      const wanted = section === 'decisions' ? { historyPages: MAX_ENTRIES / HISTORY_PAGE } : {}
      const view = viewOf(held, who.connection, lead ?? '', wanted, canOpenChats())
      const gathered = {
        ...view,
        omitted: lead === undefined ? [...view.omitted, { at: 'autonomy', kept: 0, total: 1, why: 'unavailable' as const }] : view.omitted,
        requests: requestFields(own),
        ownerList: entryFields(members.ownerEntries(), own),
      }
      const id = members.leadIdOfCall(who, lead)
      const room = Buffer.byteLength(`${VIEW_SAYS.data}\n`)
      const sealed = section === undefined ? snapshots.seal(id, 'lead', gathered, {}, room) : snapshots.part(id, section, gathered, room)
      return { text: `${VIEW_SAYS.data}\n${JSON.stringify(sealed)}` }
    } catch (problem) {
      failed('tool view', problem)
      return { refused: REFUSALS.service }
    }
  }
}
