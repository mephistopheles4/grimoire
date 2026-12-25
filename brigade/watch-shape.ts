// The snapshot as a Claude Code lead's mod gets it (GRIM-691): with what the service read of the lead's open pull requests.
// That section stands here and not in view-shape.mjs, which the page holds whole.

import { checks, checkView } from './view-shape.mjs'
import type { ViewWatch } from './view-shape.mjs'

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
