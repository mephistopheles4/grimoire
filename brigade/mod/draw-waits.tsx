// What waits on the owner, under Waiting on you: a member's held request, a request to
// rejoin, and a to-do.

import type { Card, Todo } from '../types'
// @ts-ignore TS5097: Node needs the extension.
import { allowOf, factsOf, headOf, rejoinOf, waitKey } from '../owner-waits.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { Waiting } from '../owner-waits.ts'
// @ts-ignore TS5097: Node needs the extension.
import { drawnInput } from '../pane-key.ts'
import {
  MAX_TEXT, linearLabel, linearUrl, linkLabel, linkUrl, oneLine, parseLinear, parseLink, parsePlainLink,
// @ts-ignore TS5097: Node needs the extension.
} from '../roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import { linkDigest } from '../view.ts'
// @ts-ignore TS5097: Node needs the extension.
import { shared } from './state.ts'
import type { Surface } from './draw.tsx'
// @ts-ignore TS5097: Node needs the extension.
import { CHECK_CELLS_DESKTOP, CHECK_CELLS_TERMINAL, UNTICKED_TERMINAL, keyFor, noop } from './draw.tsx'
// @ts-ignore TS5097: Node needs the extension.
import { isCopyOff } from './service.ts'
// @ts-ignore TS5097: Node needs the extension.
import { ownerWaits } from './waits.ts'

/** What these rows draw from, as the pane read it for this draw. */
type WaitsNow = {
  todos: readonly Todo[]
  cards: readonly Card[]
  /** The to-dos ticked and not yet swept. */
  crossed: ReadonlySet<string>
  linearSlugValue: string | undefined
  /** Whether a card has somewhere to open. */
  opens: (c: Card) => boolean
}

/** The rows under Waiting on you. */
export function waitParts({ Box, Text, Button, Link, terminal, pointer }: Surface, { todos, cards, crossed, linearSlugValue, opens }: WaitsNow) {
  // A text of a member's, its input above all, drawn whole (brigade-panel C28): every character,
  // no cut or collapse, each hidden one as an escape in the error colour, a line per line feed.
  const whole = (raw: string, key: string, dim = false) =>
    drawnInput(raw).lines.map((pieces, n) => (
      <Text key={`${key}-${n}`} wrap="wrap" dimColor={dim}>
        {pieces.length === 0
          ? ' '
          : pieces.map((p, m) =>
              p.isEscape ? (
                <Text key={`${key}-${n}-${m}`} color="error">
                  {p.text}
                </Text>
              ) : (
                p.text
              ),
            )}
      </Text>
    ))
  // A request to rejoin: its facts, what is not known of them, and Admit and Refuse.
  const rejoinRow = (w: Waiting) => {
    const says = rejoinOf(w, ownerWaits.filter(one => one.is === 'rejoin' && one.member === w.member && one.id !== w.id).length)
    const allow = allowOf(w, undefined, shared.keyLack, isCopyOff())
    return (
      <Box key={`wait-${w.id}`} flexDirection="column" paddingX={terminal ? 0 : 'md'}>
        {whole(says.title, `wt-${w.id}`)}
        {whole(says.facts, `wf-${w.id}`, true)}
        <Text color="warning" wrap="wrap">
          {says.warning}
        </Text>
        {says.more !== undefined && (
          <Text color="warning" wrap="wrap">
            {says.more}
          </Text>
        )}
        <Text dimColor wrap="wrap">
          {allow.canAllow ? says.effect : allow.why}
        </Text>
        {allow.canAllow && (
          <Box flexDirection="row" flexWrap="wrap" columnGap={2}>
            <Button key={waitKey('allow', w.id)} variant="primary" onPress={noop}>
              Admit
            </Button>
            <Button key={waitKey('refuse', w.id)} onPress={noop}>
              Refuse
            </Button>
          </Box>
        )}
      </Box>
    )
  }
  // A held request or a list entry under Waiting on you: who and what, the lead's note, the
  // facts, then the input on Show input, and Allow once that input has been shown.
  const waitRow = (w: Waiting) => {
    if (w.is === 'rejoin') return rejoinRow(w)
    const shown = shared.shownInputs.get(w.id)
    const allow = allowOf(w, shown, shared.keyLack, isCopyOff())
    const hidden = shown === undefined ? 0 : drawnInput(shown.input).hidden
    return (
      <Box key={`wait-${w.id}`} flexDirection="column" paddingX={terminal ? 0 : 'md'}>
        {whole(headOf(w), `wt-${w.id}`)}
        {w.note !== undefined && whole(`The lead's note: ${w.note}`, `wn-${w.id}`, true)}
        <Text dimColor wrap="wrap">
          {factsOf(w)}
        </Text>
        {shown !== undefined && (
          <Box flexDirection="column" marginTop={terminal ? 0 : 'sm'} borderStyle={terminal ? undefined : 'round'} paddingX={terminal ? 0 : 'sm'}>
            {whole(shown.input, `wi-${w.id}`)}
            {hidden > 0 && (
              <Text color="error" wrap="wrap">
                {`${hidden} hidden ${hidden === 1 ? 'character' : 'characters'}, each drawn as \\u{…} in this colour.`}
              </Text>
            )}
          </Box>
        )}
        <Box flexDirection="row" flexWrap="wrap" columnGap={2}>
          {w.isKept && (
            <Button key={waitKey(shown === undefined ? 'show' : 'hide', w.id)} plain dimColor onPress={noop}>
              {shown === undefined ? 'Show input' : 'Hide input'}
            </Button>
          )}
          {allow.canAllow ? (
            <Button key={waitKey('allow', w.id)} variant="primary" onPress={noop}>
              {w.is === 'request' ? 'Allow once' : 'Allow with a one-time pass'}
            </Button>
          ) : null}
          <Button key={waitKey(w.is === 'request' ? 'deny' : 'leave', w.id)} onPress={noop}>
            {w.is === 'request' ? 'Deny' : 'Leave'}
          </Button>
        </Box>
        {!allow.canAllow && (
          <Text dimColor wrap="wrap">
            {allow.why}
          </Text>
        )}
        {shared.waitSaid.has(w.id) && (
          <Text color="warning" wrap="wrap">
            {shared.waitSaid.get(w.id)}
          </Text>
        )}
      </Box>
    )
  }
  // A to-do: its checkbox (its own key), its text and, for one that names a
  // session the pane can open, Open.
  const todoRow = ({ t, i }: { t: (typeof todos)[number]; i: number }) => {
    const isTicked = crossed.has(t.id)
    // A to-do's link (issue 560), parsed again at each draw from the roster as read: what is
    // drawn and keyed is the address rebuilt from the parse, never the stored string, and a
    // string the pattern refuses draws nothing. The label names the repository and wraps
    // whole, never cut; the text above it is the one that is cut. A link with an anchor
    // (issue 567) is the engine's Link on every surface, Desktop included: no `gh` command
    // takes the anchor, so it has no button, and its label and address come from this one parse.
    // Only a pull request link without an anchor is a button (the-pact#580: no `gh` run opens an
    // issue). A Linear identifier (the-pact#580) draws its label alone with no workspace; with a
    // slug set it is the same button on Desktop and the engine's Link on the built address
    // elsewhere, and with none it is that label as plain text, with no press and no address.
    // A plain link (brigade-panel C29) draws as a Linear link with a slug does: its label is its
    // host in full, then the start of its path; its address is the checked one, a button on
    // Desktop and the engine's Link elsewhere.
    const linkParts = parseLink(t.link)
    const linearParts = linkParts === undefined ? parseLinear(t.link) : undefined
    const plainParts = linkParts === undefined && linearParts === undefined ? parsePlainLink(t.link) : undefined
    const linkHref = linkParts !== undefined ? linkUrl(linkParts) : plainParts !== undefined ? plainParts.url : linearUrl(linearParts, linearSlugValue)
    const linkText =
      linkParts !== undefined ? linkLabel(linkParts) : linearParts !== undefined ? linearLabel(linearParts) : plainParts !== undefined ? plainParts.label : undefined
    const linkButton = pointer && (linkParts !== undefined ? linkParts.anchor === undefined && linkParts.kind === 'pr' : linkHref !== undefined)
    return (
      <Box flexDirection="row" alignItems="flex-start" columnGap={1} paddingX={terminal ? 0 : 'md'}>
        {/* Dim at rest (a blank on the terminal, a ○ on a desktop), a tick
            once pressed; a second press inside the grace period undoes it.
            The slot is fixed, so the text does not move when it is ticked. */}
        <Box flexShrink={0} {...(terminal ? { width: CHECK_CELLS_TERMINAL } : { width: CHECK_CELLS_DESKTOP })}>
          {!terminal ? (
            <Button key={keyFor('todo', i, t.id)} plain dimColor={!isTicked} onPress={noop}>
              {isTicked ? '✓' : '○'}
            </Button>
          ) : isTicked ? (
            <Button key={keyFor('todo', i, t.id)} onPress={noop}>
              ✓
            </Button>
          ) : (
            <Button key={keyFor('todo', i, t.id)} dimColor onPress={noop}>
              {UNTICKED_TERMINAL}
            </Button>
          )}
        </Box>
        <Box flexGrow={1} flexShrink={1} minWidth={0} flexDirection="column">
          <Text wrap="truncate-end" maxLines={1} strikethrough={isTicked} dimColor={isTicked}>
            {oneLine(t.text, MAX_TEXT)}
          </Text>
          {linkText !== undefined &&
            (linkHref === undefined ? (
              <Text wrap="wrap">{linkText}</Text>
            ) : linkButton ? (
              <Button key={`${keyFor('visit', i, t.id)}-${linkDigest(linkHref)}`} plain onPress={noop}>
                <Text wrap="wrap">{linkText}</Text>
              </Button>
            ) : (
              <Text wrap="wrap">
                <Link href={linkHref}>{linkText}</Link>
              </Text>
            ))}
        </Box>
        {t.session !== undefined && cards.some(c => c.title === t.session && opens(c)) && (
          <Box flexShrink={0}>
            <Button key={keyFor('go', i, t.id)} onPress={noop}>
              Open
            </Button>
          </Box>
        )}
      </Box>
    )
  }
  return { waitRow, todoRow }
}
