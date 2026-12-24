// The parts of the pane's drawing that more than one of its views use: the surface it is
// drawn on, tooltips, pills, group bars and the rows between.

import type { Args, EngineInterface } from 'claude-code'
// @ts-ignore TS5097: Node needs the extension.
import type { ReviewMark } from '../roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import { GROUP_HINTS, GROUP_NAMES, REVIEW_LOOKS, hairlineSvg, pillColor, pillSvg, slug } from '../view.ts'

// Text and status colours are the app's own theme keys, so they follow the
// person's theme, light or dark, as the rest of Claude Code does; the fills
// are the fixed colours below. The status the head chef wrote on a card, and
// the live state, take theirs from view.ts.

// The clear spaces a press layer holds: the pane draws at most about 100000 characters of text, and
// the prototype's 600 per layer put a pane of a few dozen cards past that.
export const PRESS_CELLS = 200
// A clear ink for the press layers, as the approved #513 prototype has it.
export const CLEAR_INK = '#00000000'

// A button's key: the verb, the card's place, and its title folded to letters
// and digits, so a press finds the card it was drawn for or nothing.
export const keyFor = (verb: string, i: number, title: string) => `${verb}-${i}-${slug(title)}`
// A Button must carry onPress. The ui.press hook in register.tsx answers every
// press itself, so this bottom of the chain never runs.
export const noop = () => {}
// The prototype's fills, read off Desktop's dark theme, for every surface that
// draws images: fixed values, never from file data. No theme key draws them,
// and the engine names none for the pane's background, so the pane takes
// them and reads poorly in a light theme (the owner's decision at the
// rebuild's visual check). A round border in a fill's own colour rounds it;
// one in the pane's colour is unseen at rest, so a hover rounds a card.
export const DARK_FILLS = {
  pane: '#1a1a19',
  bar: '#2b2b2a',
  hover: '#262625',
  tip: '#3a3a38',
} as const

// A to-do's checkbox on the terminal: one plain space at rest, in a slot as
// wide as `[ ✓ ]`. A desktop gives a native button a minimum width the label
// no longer sets (#396), so there a to-do's box is a plain ○ that a press
// turns into ✓, and a card is selected by pressing its status dot, drawn
// the same way in its status colour. Each sits in a slot CHECK_CELLS_DESKTOP
// wide, so the text beside it never moves when it is ticked.
export const UNTICKED_TERMINAL = ' '
export const CHECK_CELLS_TERMINAL = 5
export const CHECK_CELLS_DESKTOP = 3

/** What the surface that draws the pane gives and can show. */
export function surfaceOf($: EngineInterface, e: Args<'ui.render'>) {
  const table = $.ui.resolve(e)
  const { Box, Text, Button, Link } = table
  const Svg = 'Svg' in table ? table.Svg : undefined
  // Where images draw: any surface with an Svg but the terminal. The pane's usage
  // section reads this too, and falls back to text bars when its image is
  // over the engine's cap; the strip, the to-do bar and the hairline are a
  // few rects each and need no fallback.
  const surface = Svg === undefined ? 'terminal' : e.surface
  const terminal = surface === 'terminal'
  const Image = terminal ? undefined : Svg
  // A pointer hovers only on Desktop; the editor, mobile and the terminal show what a hover would.
  const pointer = surface === 'desktop'
  // Where a small margin draws as a step: the editor draws it as nothing.
  const stepped = surface === 'desktop' || surface === 'mobile'
  const Input = 'Input' in table ? table.Input : undefined
  // The owner's terminal for a member (docs/adr/0094). A phone opens no window on the computer, so it is offered none.
  const isPhone = e.surface === 'mobile'
  return { Box, Text, Button, Link, Input, Svg, Image, surface, terminal, pointer, stepped, isPhone }
}
export type Surface = ReturnType<typeof surfaceOf>

/** What a group's bar says: a Sessions group's words come from the shared view. */
type GroupWords = (key: string) => { title: string; hint?: string } | undefined

/** The shared parts, drawn with one surface's elements. */
export function sharedParts({ Box, Text, Button, Link, Image, terminal, pointer }: Surface, folds: ReadonlySet<string>, sessionGroup: GroupWords) {
  // A pointer over a scope lights every element drawn with it. Desktop only:
  // the terminal has no pointer. At rest a round border in the pane's own
  // grey, unseen; on hover the border and the fill take the hover grey, so
  // the lit row is rounded.
  const hoverFill = (scope: string) =>
    !pointer
      ? {}
      : {
          borderStyle: 'round' as const,
          borderColor: DARK_FILLS.pane,
          hover: { scope, borderColor: DARK_FILLS.hover, backgroundColor: DARK_FILLS.hover },
        }
  // A section bar's rounded fill: a round border in the fill's own colour.
  const roundFill = { borderStyle: 'round', borderColor: DARK_FILLS.bar, backgroundColor: DARK_FILLS.bar } as const
  // A tooltip: a hidden Box shown while the pointer is on its anchor's scope.
  // The terminal has none, and shows the text inline where it carries news.
  const tip = (key: string, anchorEl: JSX.Element, text: string) =>
    !pointer ? (
      anchorEl
    ) : (
      <Box position="relative" hover={{ scope: `tip-${key}` }}>
        {anchorEl}
        <Box position="absolute" top={1} left={0} display="none" hover={{ scope: `tip-${key}`, display: 'flex' }} backgroundColor={DARK_FILLS.tip} paddingX="sm">
          <Text>{text}</Text>
        </Box>
      </Box>
    )
  // The PR pill, in Desktop's own form: where images draw, a small image of
  // a rounded tint with the state's mark and the number (view.ts), its
  // height fixed, which a Box with a border cannot be. The terminal draws
  // the number in the state's colour. A state the Maps do not hold draws
  // the number uncoloured, with no tint and no mark.
  // GRIM-415: a review mark follows the number, as a glyph in the image and in the terminal.
  const pill = (n: string, state: string, review?: ReviewMark) => {
    const color = pillColor(state)
    const image = Image === undefined ? undefined : pillSvg(n, state, review)
    if (Image !== undefined && image !== undefined) return <Image source={image.source} alt={image.alt} width={image.width} height={image.height} />
    const mark = review === undefined ? '' : ` ${REVIEW_LOOKS.get(review)?.glyph ?? ''}`
    return color === undefined ? <Text>{`#${n}${mark}`}</Text> : <Text color={color}>{`#${n}${mark}`}</Text>
  }
  // The PR's page, for a number with a link (`prUrl`). Where
  // images draw a Link holds no image, so an arrow beside the pill, with no
  // tooltip (Desktop shows none); the terminal's link is the number, in the
  // state's colour.
  const linkedNumber = (n: string, state: string, href: string, review?: ReviewMark) => (
    <Text color={pillColor(state)}>
      <Link href={href}>{`#${n}`}</Link>
      {review === undefined ? '' : ` ${REVIEW_LOOKS.get(review)?.glyph ?? ''}`}
    </Text>
  )
  // Desktop's pill press (issue 513, S1; the approved prototype): an absolute press layer past
  // the pill's right edge inside a clipping Box, a plain Button of PRESS_CELLS clear spaces. Drawn only
  // for a pill with a link; the key carries the card's place and title.
  const pillLayer = (key: string, n: string, state: string, review?: ReviewMark) => (
    <Box position="relative">
      <Box overflow="hidden">
        {pill(n, state, review)}
        <Box position="absolute" top={0} left={0} right={-100} bottom={0} flexDirection="column" overflow="hidden">
          <Button key={key} plain onPress={noop}>
            <Text color={CLEAR_INK}>{' '.repeat(PRESS_CELLS)}</Text>
          </Button>
        </Box>
      </Box>
    </Box>
  )
  const linkArrow = (href: string) => (
    <Box flexShrink={0}>
      <Text>
        <Link href={href}>↗</Link>
      </Text>
    </Box>
  )
  const hint = (key: string) => (
    <Box paddingX={3} paddingY={1}>
      <Text dimColor>{sessionGroup(key)?.hint ?? GROUP_HINTS.get(key) ?? ''}</Text>
    </Box>
  )
  // A group's section bar: a fold arrow, the name and the count. A rounded
  // filled bar where the pane draws images, its count brightening while the
  // pointer is on the bar, as Desktop's own section headers do; bold text in
  // the terminal.
  // `act` is a button of its own at the bar's right end.
  const groupHead = (key: string, count: number, note = '', act: JSX.Element | null = null) => {
    const arrow = folds.has(key) ? '▸' : '▾'
    // A Sessions group's title from the shared view; the other tabs' from their own table.
    const name = sessionGroup(key)?.title ?? GROUP_NAMES.get(key) ?? ''
    const scope = `bar-${key}`
    return terminal ? (
      <Box marginTop={1} columnGap={1}>
        <Button key={`grp-${key}`} plain onPress={noop}>
          <Text bold>{`${arrow} ${name}`}</Text>
          <Text dimColor>{` ${count}${note}`}</Text>
        </Button>
        {act}
      </Box>
    ) : (
      <Box paddingX="sm" marginTop="md" marginBottom="xs" {...roundFill} {...(pointer ? { hover: { scope } } : {})}>
        <Button key={`grp-${key}`} plain onPress={noop}>
          <Text dimColor>{`${arrow} `}</Text>
          <Text weight="medium">{name}</Text>
          {pointer ? (
            <Text color="inactive" hover={{ scope, color: 'text' }}>
              {` ${count}${note}`}
            </Text>
          ) : (
            <Text dimColor>{` ${count}${note}`}</Text>
          )}
        </Button>
        {act !== null && <Box flexGrow={1} />}
        {act}
      </Box>
    )
  }
  // The hairline between two rows: an image where images draw, a blank row in
  // the terminal. Where images draw, only Working and Done and stopped take it;
  // Waiting on you parts its rows with a row gap and Pull requests with a
  // small margin, as the prototype does.
  const between = (key: string) => {
    if (Image === undefined) return <Text>{' '}</Text>
    const line = hairlineSvg()
    return (
      <Box key={`div-${key}`} flexDirection="row" marginX="md">
        <Box flexDirection="column" flexGrow={1} minWidth={8}>
          <Image source={line.source} alt={line.alt} height={line.height} />
        </Box>
      </Box>
    )
  }
  const rows = (list: (JSX.Element | null)[], key: string) => list.flatMap((row, k) => (k === 0 ? [row] : [between(`${key}-${k}`), row]))
  return { hoverFill, roundFill, tip, pill, linkedNumber, pillLayer, linkArrow, hint, groupHead, rows }
}
export type Parts = ReturnType<typeof sharedParts>
