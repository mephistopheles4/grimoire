// The snapshot as a Claude Code lead's mod gets it (GRIM-691): with what the service read of the lead's open pull requests.
// That section stands here and not in view-shape.mjs, which the page holds whole.

import { checks, checkView } from './view-shape.mjs'
import type { View, ViewRow, ViewSections, ViewWatch } from './view-shape.mjs'

const { TEXT, NUMBER, FLAG, maybe, list, shape, tried } = checks

// The form of a pull request is `formOf`'s in prs.ts.
const WATCH = maybe(shape({
  at: NUMBER,
  repos: list(shape({
    repo: TEXT, isOwn: maybe(FLAG), unread: list(NUMBER),
    prs: list(shape({
      number: NUMBER, head: TEXT, base: maybe(shape({ name: TEXT, tip: TEXT })), behind: FLAG,
      stands: list(TEXT), unknown: list(TEXT), reviews: list(shape({ id: TEXT, kind: TEXT })),
    })),
  })),
  dismissed: maybe(list(TEXT)),
}))

/** `checkView`, and the watch's section beside it. One of another form is left out and named in `failed`. */
export function checkWatchedView(value: { readonly watch?: unknown; readonly [section: string]: unknown }): ReturnType<typeof checkView> {
  const checked = checkView(value)
  if (!checked.view) return checked
  const { kept, field } = tried(WATCH, value.watch, 'watch')
  if (field !== undefined) checked.failed.push(field)
  if (kept !== undefined) checked.view.watch = kept as ViewWatch
  return checked
}

const rowForMod = ({ title: _title, url: _url, review: _review, age: _age, below: _below, stack, ...row }: ViewRow & { stack?: ViewRow[] }): ViewRow & { stack?: ViewRow[] } =>
  ({ ...row, ...(stack ? { stack: stack.map(rowForMod) } : {}) })

/**
 * What the mod reads of the cards and the pull requests (GRIM-756): each card's look, member and pull requests for its watch, the last
 * context for `read_context`, and each pull request's state. The shape wants a card's `work`, so that stays as an empty text.
 */
export function readByMod({ cards, pullRequests }: Pick<View, 'cards' | 'pullRequests'>): Pick<View, 'cards' | 'pullRequests'> {
  const rows = (state: 'open' | 'draft' | 'merged' | 'closed'): ViewSections['pullRequests']['open'] => pullRequests[state].map(rowForMod)
  return {
    cards: cards.map(({ title, status, word, group, since, pulls, member, meter }) => ({
      title, work: '', status, word, group, since, pulls,
      ...(member ? { member: { id: member.id, name: member.name, harness: member.harness, repository: member.repository, state: member.state, isLive: member.isLive, acts: [] } } : {}),
      ...(meter ? { meter: { at: meter.at, window: meter.window, context: meter.context?.slice(-1) } } : {}),
    })),
    pullRequests: { ...pullRequests, open: rows('open'), draft: rows('draft'), merged: rows('merged'), closed: rows('closed') },
  }
}
