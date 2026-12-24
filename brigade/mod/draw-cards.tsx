// The Sessions view's cards: a roster card, a member with no card, and what each
// holds.

import type { Card } from '../types'
// @ts-ignore TS5097: Node needs the extension.
import { harnessName, isFinished } from '../dispatch.ts'
// @ts-ignore TS5097: Node needs the extension.
import { newest } from '../messages.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { TerminalAct } from '../pane-key.ts'
// @ts-ignore TS5097: Node needs the extension.
import { quickDigest, quickSurface } from '../quick.ts'
// @ts-ignore TS5097: Node needs the extension.
import { appLink, oneLine, toolSession } from '../roster.ts'
import { canDismiss, elapsedText, isOffStart, openingAsks, takingBackAsks } from '../view-model.mjs'
import type { ViewMember } from '../view-shape.mjs'
import {
  CACHE_CELLS, IDLE_LOOK, REVIEW_LOOKS, VIEW_LABELS, ageText, burnRate, cacheBar, cacheBarSvg, cacheCells, cardPrs,
  cardViews, chosenView, compactSettings, contextCells, contextMeter, contextMeterSvg, contextOutlook,
  contextOutlookSvg, figuresOf, isReason, liveState, movedLook, pillState, prChipSvg, prChipWords, prUrl, pullRepo,
  sessionsSaidBy, settingsOrModel, settingsPopover, sizeText, slug, sparkRuns, sparkSvg, statusOf, warmthLine,
  withoutSize,
// @ts-ignore TS5097: Node needs the extension.
} from '../view.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { ContextOutlook, MemberRow, Spark } from '../view.ts'
// @ts-ignore TS5097: Node needs the extension.
import { shared } from './state.ts'
import type { Surface, Parts } from './draw.tsx'
// @ts-ignore TS5097: Node needs the extension.
import { doing, popoverOf, quickOf } from './cards.ts'
// @ts-ignore TS5097: Node needs the extension.
import { CLEAR_INK, PRESS_CELLS, keyFor, noop } from './draw.tsx'
// @ts-ignore TS5097: Node needs the extension.
import { canOpenSaid, saidOf } from './lead-view.ts'
// @ts-ignore TS5097: Node needs the extension.
import { atTerminal, isSending, sent } from './members.ts'
// @ts-ignore TS5097: Node needs the extension.
import { recordsAt } from './reads.ts'

// The approved #513 prototype's menu look: one soft hover for a menu item, and the
// menu's faint round border on the user-message background.
const MENU_HOVER = '#8080801a'
const MENU_LOOK = { borderStyle: 'round', borderColor: '#8080802e', backgroundColor: 'userMessageBackground' } as const

// The cells of the cache block's label column, the width of "◆ context", so
// the cache bar and the context meter start at the same place.
const LABEL_CELLS = 9
// The icon of each card view, with its name in the tooltip. A Button carries
// no `label`: a desktop draws the label in place of the Button's text.
const VIEW_ICONS: ReadonlyMap<string, string> = new Map([
  ['cache', '◆'],
  ['burn', '↯'],
  ['trend', '∿'],
])
// A to-do's checkbox on the terminal: one plain space at rest, in a slot as
// wide as `[ ✓ ]`. A desktop gives a native button a minimum width the label
// no longer sets (#396), so there a to-do's box is a plain ○ that a press
// turns into ✓, and a card is selected by pressing its status dot, drawn
// the same way in its status colour. Each sits in a slot CHECK_CELLS_DESKTOP
// wide, so the text beside it never moves when it is ticked.
export const UNTICKED_TERMINAL = ' '
export const CHECK_CELLS_TERMINAL = 5
export const CHECK_CELLS_DESKTOP = 3

/** What the cards draw from, as the pane read it for this draw. */
type CardsNow = {
  now: number
  said: ReturnType<typeof sessionsSaidBy>
  nameOf: (c: { title: string }) => string
  /** The newest report from the session of a card's title. */
  last: (title: string) => { at: string; line: string } | undefined
  tabChoices: Parameters<typeof chosenView>[0]
  picks: ReadonlySet<string>
  /** The open popover, and whether its card is still where it opened. */
  popped: ReturnType<typeof popoverOf>
  popLive: boolean
}

/** The Sessions view's cards, and whether a card has somewhere to open. */
export function cardParts({ Box, Text, Button, Input, Image, surface, terminal, pointer, isPhone }: Surface, { hoverFill, tip, pill, linkedNumber, pillLayer, linkArrow }: Parts, { now, said, nameOf, last, tabChoices, picks, popped, popLive }: CardsNow) {
  const { moves } = said
  // The context outlook (issue 545, row 8; issue 581): the bar against the window with its
  // compaction tick and large-turn dots, `<used> of <window>` beside it, then
  // `compacts at ~N` with the turns left, and the large turns, in dim lines.
  const outlookRows = (o: ContextOutlook) => {
    const image = Image !== undefined ? contextOutlookSvg(o) : undefined
    return (
      <Box flexDirection="column">
        <Box flexDirection="row" columnGap={1}>
          {Image !== undefined && image !== undefined ? (
            <Box flexDirection="column" flexGrow={1} minWidth={8}>
              <Image source={image.source} alt={image.alt} height={image.height} />
            </Box>
          ) : (
            <Box flexShrink={0}>
              <Text>
                <Text dimColor>▕</Text>
                <Text color={o.cls === 'hot' ? 'error' : o.cls === 'warn' ? 'warning' : 'success'}>{contextCells(o)}</Text>
                <Text dimColor>▏</Text>
              </Text>
            </Box>
          )}
          <Box flexShrink={0}>
            <Text dimColor>{o.text}</Text>
          </Box>
        </Box>
        <Text dimColor wrap="truncate-end">
          {o.second}
        </Text>
        {o.dotsText !== undefined && (
          <Text dimColor wrap="truncate-end">
            {o.dotsText}
          </Text>
        )}
      </Box>
    )
  }

  // A sparkline row: on Desktop the image in a column Box that grows, on
  // the terminal its cells between dim end marks, each run in its colour;
  // then its text, which does not shrink.
  const sparkRow = (s: Spark) => {
    const image = Image !== undefined ? sparkSvg(s) : undefined
    return (
      <Box flexDirection="row" columnGap={1}>
        {Image !== undefined && image !== undefined ? (
          <Box flexDirection="column" flexGrow={1} minWidth={8}>
            <Image source={image.source} alt={image.alt} height={image.height} />
          </Box>
        ) : (
          <Box flexShrink={0}>
            <Text>
              <Text dimColor>▕</Text>
              {sparkRuns(s).map(r => (
                <Text color={r.tone}>{r.text}</Text>
              ))}
              <Text dimColor>▏</Text>
            </Text>
          </Box>
        )}
        <Box flexShrink={0}>
          <Text>{s.text}</Text>
        </Box>
      </Box>
    )
  }

  // Whether Open has somewhere to go: a session's own link, or a Codex member's chat.
  const opens = (c: Card) => appLink(c, undefined) !== undefined || canOpenSaid(said.of(c))
  /** What the open question asks of the member, while its press would still do it: another surface may have asked it, or the owner closed the window. */
  const terminalAskOf = ({ id, acts }: ViewMember): TerminalAct | undefined =>
    shared.terminalAsked?.id === id && acts.includes(shared.terminalAsked.act) && (shared.terminalAsked.act === 'take_back' || !isPhone) ? shared.terminalAsked.act : undefined
  const terminalButton = (member: ViewMember, place: string) => {
    const offered = member.acts.includes('take_back') ? ['ask-back', 'Take back'] : member.acts.includes('terminal') && !isPhone ? ['ask-open', 'Open in terminal'] : undefined
    if (offered === undefined || atTerminal.has(member.id) || terminalAskOf(member) !== undefined) return null
    return (
      <Box marginLeft={2}>
        <Button key={`terminal-${offered[0]}-${place}-${member.id}`} plain dimColor onPress={noop}>
          {offered[1]}
        </Button>
      </Box>
    )
  }
  const terminalRows = (member: ViewMember, place: string) => {
    const name = oneLine(member.name, 40)
    const under = atTerminal.get(member.id)
    const act = terminalAskOf(member)
    const isAsked = act !== undefined && under === undefined
    if (member.inTerminal !== undefined) shared.terminalCommands.delete(member.id)
    const byHand = isPhone ? undefined : shared.terminalCommands.get(member.id)
    return (
      <Box flexDirection="column">
        {under !== undefined && <Text dimColor>{under === 'terminal' ? 'Opening a terminal window on the computer that runs Brigade.' : 'Ending the program in the terminal.'}</Text>}
        {member.inTerminal !== undefined && under === undefined && !isAsked && (
          <Text dimColor wrap="wrap">
            {member.acts.includes('take_back') ? 'Close the terminal, or press Take back. If you start another conversation in that window, Brigade takes back this one. It keeps a model or effort that you pick there. In Claude Code and Antigravity, the pick counts after one message.' : 'It is on its way back from your terminal.'}
          </Text>
        )}
        {isAsked && <Text wrap="wrap">{act === 'terminal' ? (openingAsks({ ...member, name }) ?? 'Open it in a terminal now?') : takingBackAsks({ name })}</Text>}
        {isAsked && (
          <Box flexDirection="row" columnGap={2}>
            <Button key={`terminal-${act === 'terminal' ? 'open' : 'back'}-${place}-${member.id}`} onPress={noop}>
              {act === 'terminal' ? 'Open it' : 'Take it back'}
            </Button>
            <Button key={`terminal-no-${place}-${member.id}`} plain dimColor onPress={noop}>
              Cancel
            </Button>
          </Box>
        )}
        {byHand !== undefined && byHand.until > now && <Text wrap="wrap">{byHand.said}</Text>}
        {byHand !== undefined && byHand.until > now && <Text wrap="wrap">{byHand.command}</Text>}
      </Box>
    )
  }
  // What a member wrote, under its card (brigade-panel C35): a
  // button, and the newest messages as text alone. `place` keeps two cards' keys apart.
  const messagesOf = (member: ViewMember | undefined, place: string) => {
    if (member === undefined) return null
    const opened = shared.openedMember?.id === member.id ? shared.openedMember : undefined
    const { rows: shownRows, hasMore } = newest(opened?.kept ?? { messages: [], isCut: false })
    const none = opened?.kept === undefined ? "The messages can't be read now." : member.isLive ? 'It has written nothing yet.' : 'No messages are kept of it.'
    const pinnedStage = member.isLive && member.stage ? member.stage : undefined
    const liveNow = member.state === 'working' && member.now ? member.now : undefined
    return (
      <Box flexDirection="column">
        <Box flexDirection="row">
          <Button key={`messages-${place}-${member.id}`} plain dimColor onPress={noop}>
            {opened === undefined ? '▸ Messages' : '▾ Messages'}
          </Button>
          {terminalButton(member, place)}
        </Box>
        {terminalRows(member, place)}
        {opened !== undefined && pinnedStage !== undefined && <Text dimColor wrap="wrap">{`Stage: ${pinnedStage}`}</Text>}
        {opened !== undefined && shownRows.length === 0 && (liveNow === undefined || opened?.kept === undefined) && <Text dimColor>{none}</Text>}
        {opened !== undefined &&
          shownRows.map(({ at, lines }) => (
            <Box flexDirection="column" marginBottom={1}>
              <Text dimColor>{ageText(at, now) ?? ''}</Text>
              {lines.map(line => (
                <Text wrap="wrap">{line === '' ? ' ' : line}</Text>
              ))}
            </Box>
          ))}
        {opened !== undefined && liveNow !== undefined && (
          <Text dimColor wrap="wrap">{`◐ ${liveNow.label} · ${elapsedText(liveNow.since, now) ?? '0s'}`}</Text>
        )}
        {/* The owner's box (GRIM-541): Enter sends, Shift+Enter makes a new line, Esc gives the keys back to the prompt. */}
        {opened !== undefined && member.isLive && Input !== undefined && (
          <Input
            key={`send-${place}-${member.id}-${sent.get(member.id) ?? 0}`}
            rows={3}
            label="Your lead sees it too"
            placeholder={`Write to ${oneLine(member.name, 40)}`}
            submitLabel={isSending ? 'sending' : 'send'}
            onSubmit={noop}
          />
        )}
        {opened !== undefined && !member.isLive && <Text dimColor>{`${oneLine(member.name, 40)} has ended, so it takes no message.`}</Text>}
        {/* The panel in a browser is there on Windows, macOS and Linux (ADR 0021). */}
        {opened !== undefined && hasMore && <Text dimColor>{recordsAt !== undefined ? 'More is in /brigade browser.' : 'Older messages are not shown here.'}</Text>}
      </Box>
    )
  }
  // Dismiss on a finished row itself, with no menu to open first (GRIM-170).
  const dismissButton = (i: number, title: string) => (
    <Box flexShrink={0}>
      <Button key={keyFor('dismiss', i, title)} plain dimColor onPress={noop}>
        Dismiss
      </Button>
    </Box>
  )
  // The terminal's checkbox.
  const checkbox = (i: number, title: string) => (
    <Box flexShrink={0}>
      {picks.has(title) ? (
        <Button key={keyFor('pick', i, title)} onPress={noop}>
          ✓
        </Button>
      ) : (
        <Button key={keyFor('pick', i, title)} dimColor onPress={noop}>
          {UNTICKED_TERMINAL}
        </Button>
      )}
    </Box>
  )
  // On a desktop the dot is the checkbox, drawn as a to-do's is: a circle in the status
  // colour, a tick once selected, in a slot that keeps the title still.
  const dotBox = (i: number, title: string, color: string | undefined) => (
    <Box width={CHECK_CELLS_DESKTOP} flexShrink={0}>
      <Button key={keyFor('pick', i, title)} plain onPress={noop}>
        <Text color={color}>{picks.has(title) ? '✓' : '○'}</Text>
      </Button>
    </Box>
  )
  // A member with no roster card: what its record says, Open for a Codex one, Messages, and
  // Dismiss once it has ended, since each other act of the pane's is on a roster card.
  const memberCard = (c: MemberRow, i: number) => {
    const { member, status } = c
    const ended = isFinished(c)
    const look = movedLook(c, moves) ?? statusOf(status)
    const age = ageText(member.stateAt, now)
    const word = member.inTerminal === undefined ? member.state : look?.word
    return (
      <Box flexDirection="row" columnGap={1} paddingX={terminal ? 0 : 'md'} paddingY={terminal ? 0 : 'sm'}>
        {/* Where a roster card has its checkbox on the terminal. */}
        {terminal && (ended ? checkbox(i, c.title) : <Box flexShrink={0} width={CHECK_CELLS_TERMINAL} />)}
        <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
          <Box flexDirection="row" columnGap={1} alignItems="center">
            {ended && !terminal ? (
              dotBox(i, c.title, look?.color)
            ) : (
              // A desktop draws a roster card's circle, with no checkbox, so a working member
              // shows the mark a working roster card does whatever its harness (GRIM-234).
              <Box flexShrink={0} {...(terminal ? {} : { width: CHECK_CELLS_DESKTOP })}>
                <Text color={look?.color}>{terminal ? look?.glyph : '○'}</Text>
              </Box>
            )}
            <Box flexGrow={1} flexShrink={1} minWidth={0}>
              <Text weight={look === IDLE_LOOK ? 'bold' : 'semibold'} wrap="truncate-end">
                {member.name}
              </Text>
            </Box>
            <Box flexShrink={0}>
              <Text color={word === 'failed' || word === 'not answering' ? 'error' : look?.color}>{word}</Text>
            </Box>
            {age !== undefined && (
              <Box flexShrink={0}>
                <Text dimColor tabular>
                  {age}
                </Text>
              </Box>
            )}
            {canOpenSaid({ member }) && (
              <Box flexShrink={0}>
                <Button key={keyFor('chat', i, member.id)} plain dimColor onPress={noop}>
                  Open
                </Button>
              </Box>
            )}
            {ended && dismissButton(i, c.title)}
          </Box>
          <Text dimColor wrap="truncate-end">
            {[member.harness, member.repository, member.issue].filter(Boolean).join(' · ')}
          </Text>
          {messagesOf(member, 'm')}
        </Box>
      </Box>
    )
  }
  // One card, a compact row: its checkbox (none on an idle card, whose
  // mark is its full-size ○ and title bold); the status dot, title, hover
  // actions (always shown in the terminal), live state and age, and on
  // Desktop `⋯`; on Desktop a second line with the PR pill and, at the right,
  // the settings line as the card holds it (in the terminal the pill sits on
  // the first line and the settings line under it); and the latest report
  // since the pane opened. Then,
  // on an idle or working card, the view icons (words in the terminal)
  // and the chosen view: the ◆ cache bar with its short text and the dim
  // line under it, or the ◆ warmth line, dim, when there is no bar; the ◆
  // context row, drawn as the context outlook's bar when the card has an
  // outlook (a known window and 2 or more calls), else as the plain meter when
  // the card's model has a known window. Burn rate: its sparkline and
  // rate, or the cache line's reason when the transcript is too large,
  // shared or not found. Context (the `trend` view, shown only with an
  // outlook): the outlook, a bar against the window with a compaction tick
  // and large-turn dots, `<used> of <window>` beside it, and `compacts at ~N`
  // with the turns left under it.
  // A done or stopped card draws no views, ◆ line, bar, meter or sparkline: a
  // finished session's cache and context mean nothing. No card draws a nudge to
  // reply or hand off (issue 581).
  const card = ({ c, i }: { c: Card | MemberRow; i: number }) => {
    if ('member' in c) return memberCard(c, i)
    const look = statusOf(c.status)
    if (look === undefined) return null
    const its = said.of(c)
    const { warmth: warm, meter: measured, compactAt, model } = figuresOf(c.title, its)
    const working = doing(its)
    // The look the card draws with; its dot stays the head chef's, except an
    // idle move's, which takes the idle look.
    const markLook = movedLook(c, moves) ?? look
    // The session's own live word; with no snapshot, or a member that failed or is not answering, the card's.
    const state = its === undefined || markLook.color === 'error' || its.member?.inTerminal !== undefined ? { text: markLook.word, color: markLook.color } : liveState(working)
    const group = markLook.group
    const ended = group === 'finished'
    const views = ended ? [] : cardViews(warm, measured)
    const chosen = ended ? undefined : chosenView(tabChoices, c.title, views)
    const warmLine = ended ? undefined : warmthLine(warm, working, now)
    const bar = chosen === 'cache' ? cacheBar(warm, working, now) : undefined
    const image = bar !== undefined && Image !== undefined ? cacheBarSvg(bar) : undefined
    // The one context bar (issue 581): the cache tab's ◆ context row draws the
    // outlook's bar when the card has an outlook, else the plain meter.
    const rowOutlook = chosen === 'cache' ? contextOutlook(measured, compactAt) : undefined
    const meter = chosen === 'cache' && rowOutlook === undefined ? contextMeter(measured) : undefined
    const meterImage = meter !== undefined && Image !== undefined ? contextMeterSvg(meter) : undefined
    const rowOutlookImage = rowOutlook !== undefined && Image !== undefined ? contextOutlookSvg(rowOutlook) : undefined
    const reason = chosen === 'burn' && isReason(warm) ? warmLine?.text : undefined
    const burn = chosen === 'burn' && reason === undefined ? burnRate(measured, now) : undefined
    const outlook = chosen === 'trend' ? contextOutlook(measured, compactAt) : undefined
    // The cache block's value column: as wide as its longest text, so the
    // cache bar and the context bar end at the same place. Each value
    // starts at the column's left edge, one gap after its bar, as each bar
    // sits one gap after its label.
    const record = warm
    const sizeOnly = bar !== undefined && meter === undefined && rowOutlook === undefined && record?.kind === 'call' ? sizeText(record.tokens) : undefined
    const valueCells = Math.max(bar?.text.length ?? 0, meter?.text.length ?? 0, rowOutlook?.text.length ?? 0, sizeOnly?.length ?? 0)
    // Where images draw, the text is proportional and narrower than its
    // cell count, so a fixed column leaves room after each value: there
    // each value takes its own width and its bar grows to meet it. The
    // width is left out, not handed undefined, as a precaution: the plugin
    // test harness drops undefined props, so no test can tell the two apart.
    const valueWidth = Image === undefined ? { width: valueCells } : {}
    const report = last(c.title)
    // An idle card has no checkbox: its dot is full size and its title bold.
    const needs = markLook === IDLE_LOOK
    const canOpen = opens(c)
    const scope = `row-${i}-${slug(c.title)}`
    // The lead's own line cannot know that a resume left its member on another model or effort: the service's says it (GRIM-617).
    const shownSettings = settingsOrModel(its?.member?.isLive && isOffStart(its.settings) ? its.settings : c.settings, model)
    const short = compactSettings(shownSettings)
    // The settings mark on the Desktop second line's right (issue 545, row 9): the compact
    // mark at rest (`S·M`), the full line in the popover; `?` when the card holds none.
    const settingsLine = short.text
    const harness = its?.member?.harness ?? harnessName()
    const age = ageText(its?.member?.inTerminal ?? c.since, now)
    // The card's first pull request draws its pill (GRIM-415: the rest show in Pull requests).
    const cardPulls = cardPrs(c)
    const first = cardPulls[0]
    const number = first?.pr
    const answer = first === undefined ? undefined : saidOf(c, first, 0)
    // GRIM-415 (design B): two or more draw one chip, which opens a list of them.
    const pullAnswers = cardPulls.map((p, k) => saidOf(c, p, k))
    const reviews = pullAnswers.map(a => a?.review)
    // Desktop only: the other surfaces draw no quick button (issue 223).
    const quick = quickSurface(surface) ? quickOf(moves)(c) : undefined
    const repo = first === undefined ? undefined : pullRepo(first, answer)
    const href = number === undefined || repo === undefined ? undefined : prUrl(repo, number)
    // For a card that names a repository, that repository, drawn beside the
    // pill; on Desktop the second line is the settings label, the pill, then
    // the repository, left-aligned (#513 S7, PR 537's amendment). gh's spelling
    // once it answered, else the card's.
    const namedRepo = first?.repo === undefined ? undefined : repo
    // Desktop's `⋯` menu and its settings popover (issue 513, S5, S7, S8):
    // each opens downward from its opener, one at a time, on every card (issue 598).
    const pop = { top: 1 }
    const canSplit = toolSession(c) !== undefined
    const items = [...(canOpen ? [['openlink', 'Open']] : []), ...(canSplit ? [['split', 'Split']] : []), ...(!ended && canDismiss(markLook.word, 'desktop') ? [['dismiss', 'Dismiss'] as const] : [])] as const
    // One menu item (#513 S5; the approved prototype): a round clear border, one soft hover on
    // the item and no other, and a press layer over the whole row.
    const menuItem = (verb: string, label: string) => (
      <Box key={`item-${keyFor(verb, i, c.title)}`} borderStyle="round" borderColor={CLEAR_INK} paddingX={1} paddingY={0} overflow="hidden" hover={{ backgroundColor: MENU_HOVER }}>
        <Text size="footnote">{label}</Text>
        <Box position="absolute" top={0} left={0} right={-100} bottom={0} flexDirection="column" overflow="hidden">
          <Button key={keyFor(verb, i, c.title)} plain onPress={noop}>
            <Text color={CLEAR_INK}>{' '.repeat(PRESS_CELLS)}</Text>
          </Button>
        </Box>
      </Box>
    )
    // The card's quick action (Ask lead, Merge, Clean up) is a menu item, so no action button sits
    // beside the `⋯` (issue 598); its key and press are as they were.
    const quickItem = () => {
      if (quick === undefined) return null
      const key = `${keyFor('quick', i, c.title)}-${quick.action}-${quickDigest(quick.action, c.title, quick.line)}`
      return (
        <Box key={`item-${key}`} borderStyle="round" borderColor={CLEAR_INK} paddingX={1} paddingY={0} overflow="hidden" hover={{ backgroundColor: MENU_HOVER }}>
          <Text size="footnote">{quick.label}</Text>
          <Box position="absolute" top={0} left={0} right={-100} bottom={0} flexDirection="column" overflow="hidden">
            <Button key={key} plain onPress={noop}>
              <Text color={CLEAR_INK}>{' '.repeat(PRESS_CELLS)}</Text>
            </Button>
          </Box>
        </Box>
      )
    }
    const popRows = () => (
      <Box position="absolute" {...pop} right={0} width={13} flexDirection="column" alignItems="stretch" {...MENU_LOOK} paddingX="xs" paddingY="xs">
        {quick !== undefined && quickItem()}
        {items.map(([verb, label]) => menuItem(verb, label))}
      </Box>
    )
    const popText = (text: string) => (
      <Box position="absolute" {...pop} right={0} width={Math.min(36, short.full.length + 6)} {...MENU_LOOK} paddingX="sm" paddingY="xs">
        <Text size="footnote" wrap="truncate-end">
          {text}
        </Text>
      </Box>
    )
    const menuOpen = popLive && popped?.kind === 'menu' && popped.place === i
    const prsOpen = popLive && popped?.kind === 'prs' && popped.place === i
    // The chip's list: each pull request's pill with its mark, its press opening that one, and
    // its title. Drawn only while the chip's popover is open.
    const prsPop = () => (
      <Box position="absolute" {...pop} right={0} width={36} flexDirection="column" {...MENU_LOOK} paddingX="sm" paddingY="xs">
        {cardPulls.map((p, k) => {
          const a = pullAnswers[k]
          const state = pillState(a?.state, p.prState)
          const where = pullRepo(p, a)
          return (
            <Box key={`prs-row-${k}`} flexDirection="row" columnGap={1} alignItems="center">
              <Box flexShrink={0}>{where === undefined || prUrl(where, p.pr) === undefined ? pill(p.pr, state, a?.review) : pillLayer(`${keyFor('pill', i, c.title)}-${k}`, p.pr, state, a?.review)}</Box>
              <Box flexGrow={1} flexShrink={1} minWidth={0}>
                <Text size="footnote" wrap="truncate-end">
                  {[a?.review === undefined ? 'no review' : REVIEW_LOOKS.get(a.review)?.words, a?.title].filter(x => x !== undefined).join(' · ')}
                </Text>
              </Box>
            </Box>
          )
        })}
      </Box>
    )
    const chip = cardPulls.length > 1 && Image !== undefined ? prChipSvg(reviews) : undefined
    const setOpen = popLive && popped?.kind === 'set' && popped.place === i
    // A finished row whose menu would be empty has none: its Dismiss is on the row.
    const menuButton = quick === undefined && items.length === 0 ? null : (
      <Box position="relative" flexShrink={0}>
        <Button key={keyFor('menu', i, c.title)} plain dimColor onPress={noop}>
          ⋯
        </Button>
        {menuOpen && popRows()}
      </Box>
    )
    // While a popover is open the pill drops its press layer: a positioned element later in the
    // tree paints over the popover, and a plain image does not (issue 598). It keeps its size.
    const pillBlock =
      number === undefined ? null : chip !== undefined && pointer && Image !== undefined ? (
        // The chip, with a press layer that toggles its list. As the pill's, it has none while another
        // popover is open; its own list is drawn after it, so it paints over the layer.
        <Box position="relative" flexShrink={0}>
          <Box overflow="hidden">
            <Image source={chip.source} alt={chip.alt} width={chip.width} height={chip.height} />
            {(!popLive || prsOpen) && (
              <Box position="absolute" top={0} left={0} right={-100} bottom={0} flexDirection="column" overflow="hidden">
                <Button key={keyFor('prs', i, c.title)} plain onPress={noop}>
                  <Text color={CLEAR_INK}>{' '.repeat(PRESS_CELLS)}</Text>
                </Button>
              </Box>
            )}
          </Box>
          {prsOpen && prsPop()}
        </Box>
      ) : cardPulls.length > 1 ? (
        // The terminal, and any surface that draws no images: the chip in words.
        <Box flexShrink={0}>
          <Text dimColor>{prChipWords(reviews)}</Text>
        </Box>
      ) : (
        <Box flexShrink={0}>
          {href !== undefined && pointer && popLive ? (
            // The same wrapper as pillLayer's, with no positioned box and no press layer, so the card keeps its height.
            <Box overflow="hidden">{pill(number, pillState(answer?.state, first?.prState), answer?.review)}</Box>
          ) : href !== undefined && pointer ? (
            pillLayer(keyFor('pill', i, c.title), number, pillState(answer?.state, first?.prState), answer?.review)
          ) : href !== undefined && Image === undefined ? (
            linkedNumber(number, pillState(answer?.state, first?.prState), href, answer?.review)
          ) : (
            pill(number, pillState(answer?.state, first?.prState), answer?.review)
          )}
        </Box>
      )
    // The actions: in the terminal always shown; an idle card has
    // no Dismiss there (canDismiss). Desktop has the menu instead.
    const offersDismiss = canDismiss(markLook.word, 'terminal')
    const actions =
      pointer ? null : canOpen || offersDismiss ? (
        <Box flexShrink={0} flexDirection="row" columnGap={1}>
          {canOpen && (
            <Button key={keyFor('open', i, c.title)} plain dimColor onPress={noop}>
              Open
            </Button>
          )}
          {offersDismiss && (
            <Button key={keyFor('dismiss', i, c.title)} plain dimColor onPress={noop}>
              Dismiss
            </Button>
          )}
        </Box>
      ) : null
    return (
      <Box flexDirection="column" paddingX={terminal ? 0 : 'md'} paddingY={terminal ? 0 : 'sm'} {...hoverFill(scope)}>
        <Box flexDirection="row" columnGap={1} alignItems="center">
          {/* The checkbox: its own key and its own word, so a press on it
              is never a to-do's tick. An idle card has
              none: the bar's one action, Dismiss, never takes it.
              On the terminal only; on a desktop the status mark below is
              the checkbox. */}
          {terminal && checkbox(i, c.title)}
          <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
            <Box flexDirection="row" columnGap={1} alignItems="center">
              {/* The status mark in the status colour. On a desktop a waiting
                  card's is a full-size dot and its title is bold; any other
                  card's is its checkbox, below. The terminal draws the status
                  glyph, which reads without colour. */}
              <Box flexShrink={0}>
                {terminal ? (
                  <Text color={markLook.color}>{markLook.glyph}</Text>
                ) : (
                  dotBox(i, c.title, markLook.color)
                )}
              </Box>
              <Box flexGrow={1} flexShrink={1} minWidth={0}>
                <Text weight={needs ? 'bold' : 'semibold'} wrap="truncate-end">
                  {oneLine(nameOf(c), 80)}
                </Text>
              </Box>
              {actions}
              {!pointer && pillBlock}
              {namedRepo !== undefined && number !== undefined && !pointer && (
                <Box flexShrink={0}>
                  <Text dimColor>{namedRepo}</Text>
                </Box>
              )}
              {href !== undefined && Image !== undefined && !pointer && number !== undefined && linkArrow(href)}
              <Box flexShrink={0}>
                {/* Idle on a working card is bold as well as amber: the flip
                    from busy is the owner's cue (owner decision q1 A on #287). */}
                {c.status === 'working' && state.text === 'idle' ? (
                  <Text bold color={state.color}>
                    {state.text}
                  </Text>
                ) : (
                  <Text color={state.color}>{state.text}</Text>
                )}
              </Box>
              {age !== undefined && (
                <Box flexShrink={0}>
                  <Text dimColor tabular>
                    {age}
                  </Text>
                </Box>
              )}
              {pointer && ended && canDismiss(markLook.word, 'desktop') && dismissButton(i, c.title)}
              {pointer && menuButton}
            </Box>
            {!pointer && (
              <Text dimColor wrap="truncate-end">
                {`${harness} · ${short.full}`}
              </Text>
            )}
            {/* Desktop's second block (#513 S7, the owner's layout): the work line and the report at
                the left; at the right, under the `⋯`, the settings label and under it the PR pill. */}
            <Box flexDirection="row" columnGap={1}>
              <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
                {/* The card's work line, which carries the reason a session needs the owner (issue 545, row 11). */}
                {pointer && (
                  <Text dimColor wrap="truncate-end">
                    {[harness, oneLine(String(c.work ?? ''), 200)].filter(part => part !== '').join(' · ')}
                  </Text>
                )}
                {report !== undefined && (
                  <Text dimColor size="footnote" wrap="truncate-end">
                    {report.at} → {report.line}
                  </Text>
                )}
              </Box>
              {pointer && (
                <Box flexDirection="column" alignItems="flex-end" flexShrink={0}>
                  <Box position="relative">
                    <Button key={keyFor('set', i, c.title)} plain dimColor onPress={noop}>
                      <Text mono>{settingsLine}</Text>
                    </Button>
                    {setOpen && popText(settingsPopover(shownSettings))}
                  </Box>
                  {views.length < 2 && pillBlock}
                </Box>
              )}
            </Box>
          </Box>
        </Box>
        <Box flexDirection="column" marginTop={1}>
          {/* The views: icons with tooltips on Desktop, words in the
              terminal, the chosen one primary and the others dim. Two
              branches, never a prop handed false: Desktop refuses
              plain={false} and skips the whole render. */}
          {views.length >= 2 && (
            <Box flexDirection="row" columnGap={1} marginBottom={1} alignItems="center">
              {views.map(v => {
                const tab =
                  v === chosen ? (
                    <Button key={`${keyFor('tab', i, c.title)}-${v}`} variant="primary" onPress={noop}>
                      {pointer ? (VIEW_ICONS.get(v) ?? '?') : `● ${VIEW_LABELS.get(v) ?? ''}`}
                    </Button>
                  ) : (
                    <Button key={`${keyFor('tab', i, c.title)}-${v}`} dimColor onPress={noop}>
                      {pointer ? (VIEW_ICONS.get(v) ?? '?') : (VIEW_LABELS.get(v) ?? '')}
                    </Button>
                  )
                // Desktop positions a Box that holds an absolute one, and paints it over what came
                // before. So while a popover is open a view button keeps its wrapper and drops only
                // its tooltip, which would lift it over the popover (issue 608, GRIM-23).
                return popLive ? <Box>{tab}</Box> : tip(`tab-${i}-${v}`, tab, VIEW_LABELS.get(v) ?? '')
              })}
              {/* On Desktop the PR pill sits at the right of this row, level with the view buttons. */}
              {pointer && <Box flexGrow={1} flexShrink={1} minWidth={0} />}
              {pointer && pillBlock}
            </Box>
          )}
          {/* The burn rate or the context outlook, or the burn view's reason
              line, then one row before the next. */}
          {chosen !== undefined && chosen !== 'cache' && (reason !== undefined || burn !== undefined || outlook !== undefined) && (
            <Box flexDirection="column" marginBottom={1}>
              {reason !== undefined && (
                <Text dimColor wrap="truncate-end">
                  {reason}
                </Text>
              )}
              {burn !== undefined && sparkRow(burn)}
              {outlook !== undefined && outlookRows(outlook)}
            </Box>
          )}
          {/* The cache block. Where images draw, the image takes the room
              between the label and its text, which do not shrink, so on a
              narrow pane the bar shrinks to its minimum, not the text; the
              image, placed in percentages, spans a column Box that grows.
              The terminal's 16 cells keep their width. */}
          {chosen === 'cache' && (bar !== undefined || warmLine !== undefined || meter !== undefined || rowOutlook !== undefined) && (
            <Box flexDirection="column" marginBottom={1}>
              {bar !== undefined && (
                <Box flexDirection="row" columnGap={1}>
                  <Box flexShrink={0} width={LABEL_CELLS}>
                    <Text dimColor>◆ cache</Text>
                  </Box>
                  {Image !== undefined && image !== undefined ? (
                    <Box flexDirection="column" flexGrow={1} minWidth={8}>
                      <Image source={image.source} alt={image.alt} height={image.height} />
                    </Box>
                  ) : (
                    <Box flexShrink={0}>
                      <Text>
                        <Text dimColor>▕</Text>
                        <Text color={bar.tone}>{cacheCells(bar)}</Text>
                        <Text dimColor>▏</Text>
                      </Text>
                    </Box>
                  )}
                  <Box flexShrink={0} {...valueWidth} justifyContent="flex-start">
                    <Text color={bar.tone}>{bar.text}</Text>
                  </Box>
                </Box>
              )}

              {bar === undefined && warmLine !== undefined && (
                <Text dimColor wrap="truncate-end">
                  {meter !== undefined || rowOutlook !== undefined ? withoutSize(warmLine.text) : warmLine.text}
                </Text>
              )}
              {rowOutlook !== undefined && (
                <Box flexDirection="row" columnGap={1}>
                  <Box flexShrink={0} width={LABEL_CELLS}>
                    <Text dimColor>◆ context</Text>
                  </Box>
                  {Image !== undefined && rowOutlookImage !== undefined ? (
                    <Box flexDirection="column" flexGrow={1} minWidth={8}>
                      <Image source={rowOutlookImage.source} alt={rowOutlookImage.alt} height={rowOutlookImage.height} />
                    </Box>
                  ) : (
                    <Box flexShrink={0}>
                      <Text>
                        <Text dimColor>▕</Text>
                        <Text color={rowOutlook.cls === 'hot' ? 'error' : rowOutlook.cls === 'warn' ? 'warning' : 'success'}>{contextCells(rowOutlook)}</Text>
                        <Text dimColor>▏</Text>
                      </Text>
                    </Box>
                  )}
                  <Box flexShrink={0} {...valueWidth} justifyContent="flex-start">
                    {rowOutlook.cls === 'done' ? <Text>{rowOutlook.text}</Text> : <Text color={rowOutlook.cls === 'hot' ? 'error' : 'warning'}>{rowOutlook.text}</Text>}
                  </Box>
                </Box>
              )}
              {meter !== undefined && (
                <Box flexDirection="row" columnGap={1}>
                  <Box flexShrink={0} width={LABEL_CELLS}>
                    <Text dimColor>◆ context</Text>
                  </Box>
                  {Image !== undefined && meterImage !== undefined ? (
                    <Box flexDirection="column" flexGrow={1} minWidth={8}>
                      <Image source={meterImage.source} alt={meterImage.alt} height={meterImage.height} />
                    </Box>
                  ) : (
                    <Box flexShrink={0}>
                      <Text>
                        <Text dimColor>▕</Text>
                        <Text color={meter.tone}>{contextCells(meter)}</Text>
                        <Text dimColor>▏</Text>
                      </Text>
                    </Box>
                  )}
                  <Box flexShrink={0} {...valueWidth} justifyContent="flex-start">
                    {meter.cls === 'done' ? <Text>{meter.text}</Text> : <Text color={meter.tone}>{meter.text}</Text>}
                  </Box>
                </Box>
              )}
              {/* No known window, so no meter: the context row keeps its
                  size, with the bar's room left empty (#287). */}
              {bar !== undefined && meter === undefined && sizeOnly !== undefined && (
                <Box flexDirection="row" columnGap={1}>
                  <Box flexShrink={0} width={LABEL_CELLS}>
                    <Text dimColor>◆ context</Text>
                  </Box>
                  {Image !== undefined ? (
                    <Box flexGrow={1} minWidth={8} />
                  ) : (
                    <Box flexShrink={0}>
                      <Text>{' '.repeat(CACHE_CELLS + 2)}</Text>
                    </Box>
                  )}
                  <Box flexShrink={0} {...valueWidth} justifyContent="flex-start">
                    <Text>{sizeOnly}</Text>
                  </Box>
                </Box>
              )}
            </Box>
          )}
        </Box>
        {messagesOf(its?.member, String(i))}
      </Box>
    )
  }
  return { opens, card }
}
