// The cards the owner dismissed on the Brigade page, by lead (brigade-panel C48): in memory alone, so a restart of the
// service brings each of them back. Which card may be dismissed and when it comes back are the page's rules (../view-model.mjs).

import { canDismiss, isBack } from '../view-model.mjs'

/** A card as a page names it: by its title, and by its member's id when it has one. */
export type Named = { title: string; member?: string }
/** A card as the lead's view has it now. */
export type Drawn = { title: string; member?: { id: string } | undefined; word?: string | undefined; status?: string | undefined; since?: number | undefined }

export type Dismissed = {
  /** Hides the named cards that can be hidden now, or shows them again. With `isWhole` false some cards could not be read, and none is forgotten. */
  set(lead: string, cards: readonly Drawn[], named: readonly Named[], isDismissed: boolean, isWhole?: boolean): void
  /** The cards hidden now. One that shows again, or that the view no longer has, is forgotten. */
  of(lead: string, cards: readonly Drawn[]): Named[]
  /** Whether any card of the lead is kept as dismissed. */
  has(lead: string): boolean
}

type Kept = Named & Pick<Drawn, 'word' | 'status' | 'since'>

const nameOf = ({ title, member }: Drawn): Named => (member ? { title, member: member.id } : { title })
const keptOf = (card: Drawn): Kept => ({ ...nameOf(card), word: card.word, status: card.status, since: card.since })
const isSame = (one: Named, other: Named) => one.title === other.title && one.member === other.member

export function openDismissed(): Dismissed {
  const byLead = new Map<string, Kept[]>()

  /** The card that `kept` was. One that gained or lost its member since is told by a title that no other card has. */
  function cardOf(kept: Named, cards: readonly Drawn[]): Drawn | undefined {
    const titled = cards.filter(({ title }) => title === kept.title)
    const [only] = titled
    return titled.find(card => isSame(nameOf(card), kept)) ?? (titled.length === 1 && (kept.member === undefined || only?.member === undefined) ? only : undefined)
  }

  function stillHidden(lead: string, cards: readonly Drawn[]): Kept[] {
    const left = (byLead.get(lead) ?? []).flatMap(kept => {
      const card = cardOf(kept, cards)
      return card?.word === undefined || isBack(kept, card) ? [] : [keptOf(card)]
    })
    if (left.length > 0) byLead.set(lead, left)
    else byLead.delete(lead)
    return left
  }

  return {
    set(lead, cards, named, isDismissed, isWhole = true) {
      const others = (isWhole ? stillHidden(lead, cards) : byLead.get(lead) ?? []).filter(kept => !named.some(one => isSame(one, kept)))
      const chosen = isDismissed
        ? cards.flatMap(card => (canDismiss(card.word) && named.some(one => isSame(one, nameOf(card))) ? [keptOf(card)] : []))
        : []
      byLead.set(lead, [...others, ...chosen])
    },
    of: (lead, cards) => stillHidden(lead, cards).map(({ title, member }) => (member === undefined ? { title } : { title, member })),
    has: lead => (byLead.get(lead)?.length ?? 0) > 0,
  }
}
