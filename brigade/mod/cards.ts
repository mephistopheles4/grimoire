// The pane's card rows: which there are, which the owner put away or dismissed
// for one wait, the open popover, and each card's quick action.

import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'
import type { Card } from '../types'
// @ts-ignore TS5097: Node needs the extension.
import { cardPrs, isIdle, sessionsSaidBy } from '../view.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { CardPr, MemberRow, Moves } from '../view.ts'
// @ts-ignore TS5097: Node needs the extension.
import { quickActionOf } from '../quick.ts'
// @ts-ignore TS5097: Node needs the extension.
import { stillAway } from '../dispatch.ts'
import { IN_TERMINAL, isBack } from '../view-model.mjs'
import type { ViewCard } from '../view-shape.mjs'
// @ts-ignore TS5097: Node needs the extension.
import { shared } from './state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { leadView, saidOf } from './lead-view.ts'

const roster = atom({ plugin: 'grimoire', key: 'roster' } as const, { cards: [], todos: [] })
const putAway = atom({ plugin: 'grimoire', key: 'putAway' } as const, [])
const popover = atom({ plugin: 'grimoire', key: 'popover' } as const, '')

// The open popover's kind and its card's place, as the `popover` atom holds them.
const POPOVER = /^(menu|set|prs)-([0-9]{1,3})$/
// Closing forgets the group and the title, so a value an earlier load stored
// draws nothing until a press opens one.
export async function closePopover($: EngineInterface) {
  shared.popoverGroup = undefined
  shared.popoverTitle = undefined
  await update($, popover, () => '')
}
// The titles it hides now: the card's `since` must still be the one dismissed.
export const waitHiddenOf = (cards: readonly { title: string; since?: number }[]): ReadonlySet<string> =>
  new Set(cards.filter(c => shared.waitDismissed.has(c.title) && shared.waitDismissed.get(c.title) === c.since).map(c => c.title))
// A dismissal ends when the card is read as not idle or its `since` changed.
export function pruneWaitDismissed(cards: readonly Card[], moves: Moves) {
  for (const [title, since] of [...shared.waitDismissed]) {
    const c = cards.find(x => x.title === title)
    if (c === undefined || isBack({ word: 'idle', since }, { word: isIdle(c, moves) ? 'idle' : c.status, since: c.since })) shared.waitDismissed.delete(title)
  }
}
// The pane's rows: the roster's cards, then the members with no card, as the snapshot has them. A row's place is its index here.
export const paneRows = (cards: readonly Card[], said = sessionsSaidBy(leadView, cards)): (Card | MemberRow)[] => [...cards, ...said.members]
// What a finished row is put away by: a card's member is named too, for the row the member has once the card goes.
export const awayRowsOf = (cards: readonly Card[], said = sessionsSaidBy(leadView, cards)) =>
  paneRows(cards, said).map(c => ('member' in c ? c : { title: c.title, status: c.status, member: said.of(c)?.member }))
// What a card's session is doing: its own live word, else its member's state.
export const doing = (said: ViewCard | undefined) => said?.session?.state ?? said?.member?.state
// A finished row the owner dismissed is drawn again once its session works again (GRIM-170).
export async function prunePutAway($: EngineInterface, cards: readonly Card[]) {
  const stored = await read($, putAway)
  if (stored.length === 0) return
  const said = sessionsSaidBy(leadView, cards)
  const back = (list: unknown) => stillAway(list, awayRowsOf(cards, said), row => (said.of(row)?.member?.state === IN_TERMINAL ? IN_TERMINAL : doing(said.of(row))))
  if (back(stored).length < stored.length) await update($, putAway, back)
}
export const popoverOf = (v: unknown): { kind: 'menu' | 'set' | 'prs'; place: number } | undefined => {
  const m = typeof v === 'string' ? POPOVER.exec(v) : null
  return m === null ? undefined : { kind: m[1] === 'set' ? 'set' : m[1] === 'prs' ? 'prs' : 'menu', place: Number(m[2]) }
}

// Where the snapshot has cards that is not their status (a move to idle or to an
// end, or a member that failed or is not answering), by card title.
export async function movesOf($: EngineInterface): Promise<Moves> {
  return sessionsSaidBy(leadView, (await read($, roster)).cards).moves
}

/** A card's quick action. Merge is offered only where the snapshot offers it: the service knows which repository a card that names none means. */
export const quickOf = (moves: Moves) => (c: unknown) => {
  const isMerge = leadView?.cards.find(card => card.title === (c as Card).title)?.quickAction?.action === 'merge'
  const first = (p: CardPr, k: number) => saidOf(c, p, k)
  return quickActionOf(c, first, isMerge ? cardPrs(c).flatMap((p, k) => (p.repo === undefined ? (first(p, k)?.repo ?? []) : []))[0] : undefined, moves)
}
