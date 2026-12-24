// The Pull requests view's rows: one pull request, and a stack of them.

// @ts-ignore TS5097: Node needs the extension.
import { linkDigest, slug } from '../view.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { PrRow } from '../view.ts'
import type { Surface, Parts } from './draw.tsx'
// @ts-ignore TS5097: Node needs the extension.
import { keyFor } from './draw.tsx'

export function pullParts({ Box, Text, Image, terminal, pointer, stepped }: Surface, { hoverFill, pill, linkedNumber, pillLayer, linkArrow }: Parts) {
  const rowHref = (r: PrRow) => r.href
  // A card's pill names its card's place; one with no session (GRIM-581) the digest of its page.
  const pillKey = (r: PrRow) => (r.detail.cardTitle === '' ? `loose-${r.number}-${linkDigest(r.href ?? '')}` : `${keyFor('pill', r.i, String(r.c.title))}-${r.k}`)
  // GRIM-415: a stack is one entry: `Stack of N`, its repository, card and age, then each
  // layer from the top down, each with its own pill, mark and title.
  const stackRow = (r: PrRow) => {
    const layers = [...(r.stack ?? [])].reverse()
    const facts = [r.detail.repo, r.detail.cardTitle, r.detail.age].filter(Boolean).join(' · ')
    const layerPill = (l: PrRow) =>
      pointer && l.href !== undefined
        ? pillLayer(pillKey(l), l.number, l.state, l.review)
        : l.href !== undefined && Image === undefined
          ? linkedNumber(l.number, l.state, l.href, l.review)
          : pill(l.number, l.state, l.review)
    return (
      <Box flexDirection="column" paddingX={terminal ? 0 : 'md'} paddingY={terminal ? 0 : 'sm'} marginBottom={pointer || stepped ? 'xs' : 0} {...hoverFill(`pr-${r.i}-${slug(r.number)}`)}>
        <Text weight="semibold" wrap="truncate-end">
          {`Stack of ${layers.length}`}
        </Text>
        <Text dimColor size="footnote" wrap="truncate-end">
          {facts}
        </Text>
        {layers.map(l => (
          <Box key={`layer-${l.i}-${l.k}-${slug(l.number)}`} flexDirection="row" columnGap={1} alignItems="center" paddingLeft={terminal ? 2 : 0}>
            <Box flexShrink={0}>{layerPill(l)}</Box>
            <Box flexGrow={1} flexShrink={1} minWidth={0}>
              <Text size="footnote" wrap="truncate-end">
                {[l.title, l.detail.cardTitle === r.detail.cardTitle ? undefined : l.detail.cardTitle].filter(Boolean).join(' · ')}
              </Text>
            </Box>
          </Box>
        ))}
      </Box>
    )
  }
  const prRow = (r: PrRow) => (r.stack !== undefined ? stackRow(r) : prOne(r))
  // A pull request row off Desktop: on its first line the pill and the PR's title (the
  // card's own with no answer from `gh`); under both, on a dim line, the
  // card's title, the counts, the repository and the age. On Desktop and
  // mobile rows sit a small step apart with no hairline; the editor, where
  // that step is nothing, and the terminal part them with `rows` (./draw.tsx), which draw-pane.tsx calls.
  const prOne = (r: PrRow) =>
    pointer ? (
      // Desktop (issue 513, S10): the title on the first line; on the
      // second the pill, the dim repository, card title and age, then the
      // additions and deletions at the far right. A row `gh` did not answer
      // for has no counts.
      <Box flexDirection="column" paddingX="md" paddingY="sm" marginBottom="xs" {...hoverFill(`pr-${r.i}-${slug(r.number)}`)}>
        <Text weight="semibold" wrap="truncate-end">
          {r.title}
        </Text>
        <Box flexDirection="row" columnGap={1} alignItems="center">
          <Box flexShrink={0}>{rowHref(r) !== undefined ? pillLayer(pillKey(r), r.number, r.state, r.review) : pill(r.number, r.state, r.review)}</Box>
          <Box flexGrow={1} flexShrink={1} minWidth={0}>
            <Text dimColor size="footnote" wrap="truncate-end">
              {[r.detail.repo, r.detail.cardTitle, r.detail.age].filter(Boolean).join(' · ')}
            </Text>
          </Box>
          {r.detail.counts !== undefined && (
            <Box flexShrink={0} flexDirection="row" columnGap={1}>
              <Text color="success" size="footnote">
                {r.detail.counts.split(' ')[0] ?? ''}
              </Text>
              <Text color="error" size="footnote">
                {r.detail.counts.split(' ')[1] ?? ''}
              </Text>
            </Box>
          )}
        </Box>
      </Box>
    ) : (
      <Box flexDirection="column" paddingX={terminal ? 0 : 'md'} paddingY={terminal ? 0 : 'sm'} marginBottom={stepped ? 'xs' : 0} {...hoverFill(`pr-${r.i}-${slug(r.number)}`)}>
        <Box flexDirection="row" columnGap={1} alignItems="center">
          <Box flexShrink={0}>{rowHref(r) !== undefined && Image === undefined ? linkedNumber(r.number, r.state, rowHref(r) ?? '', r.review) : pill(r.number, r.state, r.review)}</Box>
          {rowHref(r) !== undefined && Image !== undefined && linkArrow(rowHref(r) ?? '')}
          <Box flexGrow={1} flexShrink={1} minWidth={0}>
            <Text weight="semibold" wrap="truncate-end">
              {r.title}
            </Text>
          </Box>
        </Box>
        <Text dimColor size="footnote" wrap="truncate-end">
          {[r.detail.cardTitle, r.detail.counts, r.detail.repo, r.detail.age].filter(Boolean).join(' · ')}
        </Text>
      </Box>
    )
  return { prRow }
}
