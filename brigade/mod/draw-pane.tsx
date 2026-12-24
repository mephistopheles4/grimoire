// The pane's drawing: what one draw reads, and the frame that holds its three views, the
// top row, the selection bar and Usage.

import { atom, read } from 'claude-code'
import type { Args, EngineInterface } from 'claude-code'
// @ts-ignore TS5097: Node needs the extension.
import { LEVEL_NAMES, searchWords } from '../decisions.ts'
// @ts-ignore TS5097: Node needs the extension.
import { awayTitles, isFinished } from '../dispatch.ts'
// @ts-ignore TS5097: Node needs the extension.
import { parseLinear } from '../roster.ts'
import { sessionsView } from '../view-model.mjs'
import {
  EMPTY_USAGE, SVG_MAX, drawnTitle, foldedFrom, groupCards, idsFrom, loosePulls, looseSaid, movedLook, pickedFrom,
  prRowsOf, reportCount, reportNote, sessionsSaidBy, statusOf, statusStrip, ticksFrom, todoBar, usageView, viewFrom,
  waitingCount,
// @ts-ignore TS5097: Node needs the extension.
} from '../view.ts'
// @ts-ignore TS5097: Node needs the extension.
import { FIRST_VIEW, shared } from './state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { awayRowsOf, paneRows, popoverOf, waitHiddenOf } from './cards.ts'
// @ts-ignore TS5097: Node needs the extension.
import { cardParts } from './draw-cards.tsx'
// @ts-ignore TS5097: Node needs the extension.
import { decisionParts, decisionsNow } from './draw-decisions.tsx'
// @ts-ignore TS5097: Node needs the extension.
import { pullParts } from './draw-pulls.tsx'
// @ts-ignore TS5097: Node needs the extension.
import { waitParts } from './draw-waits.tsx'
// @ts-ignore TS5097: Node needs the extension.
import { CLEAR_INK, DARK_FILLS, PRESS_CELLS, noop, sharedParts, surfaceOf } from './draw.tsx'
// @ts-ignore TS5097: Node needs the extension.
import { leadView, pullsLack, saidOf, viewLack, viewLacks } from './lead-view.ts'
// @ts-ignore TS5097: Node needs the extension.
import { LEVEL_1, levelState } from './level-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { ensureLevelPoll, levelSid, levelTurn } from './level.ts'
// @ts-ignore TS5097: Node needs the extension.
import { queryFrom } from './log.ts'
// @ts-ignore TS5097: Node needs the extension.
import { linearSlugNow } from './open.ts'
// @ts-ignore TS5097: Node needs the extension.
import { placedCards, watchEnded } from './pr-watch.ts'
// @ts-ignore TS5097: Node needs the extension.
import { recordsAt } from './reads.ts'
// @ts-ignore TS5097: Node needs the extension.
import { copyOld, withoutCopy } from './service.ts'
// @ts-ignore TS5097: Node needs the extension.
import { ownerWaits } from './waits.ts'

// The values are the plugin's, so they sit under its manifest name.
const roster = atom({ plugin: 'grimoire', key: 'roster' } as const, { cards: [], todos: [] })
const rosterError = atom({ plugin: 'grimoire', key: 'rosterError' } as const, '')
const reports = atom({ plugin: 'grimoire', key: 'reports' } as const, [])
const dismissed = atom({ plugin: 'grimoire', key: 'dismissed' } as const, [])
const putAway = atom({ plugin: 'grimoire', key: 'putAway' } as const, [])
const doneTodos = atom({ plugin: 'grimoire', key: 'doneTodos' } as const, [])
const ticking = atom({ plugin: 'grimoire', key: 'ticking' } as const, [])
const usage = atom({ plugin: 'grimoire', key: 'usage' } as const, EMPTY_USAGE)
const samples = atom({ plugin: 'grimoire', key: 'samples' } as const, [])
const tabs = atom({ plugin: 'grimoire', key: 'tabs' } as const, [])
// The chosen view, the selected cards and the folded groups. Each is read
// again through its fixed set or shape before use (view.ts).
const viewAtom = atom({ plugin: 'grimoire', key: 'view' } as const, FIRST_VIEW)
const picked = atom({ plugin: 'grimoire', key: 'picked' } as const, [])
const folded = atom({ plugin: 'grimoire', key: 'folded' } as const, [])
// The open popover (issue 513, S5): `menu-<place>` or `set-<place>`, else
// closed. Read again through `popoverOf` (mod/cards.ts) before use; a bad value draws nothing.
// The group its card was in when it opened is kept in `shared`, so a card
// that changed group closes it. The lead cannot read either.
const popover = atom({ plugin: 'grimoire', key: 'popover' } as const, '')
// The Decisions tab's search text, read again through its cap before use, and
// a counter the decision reads move so the pane redraws: it carries no text.
const query = atom({ plugin: 'grimoire', key: 'query' } as const, '')
const decisionsSeen = atom({ plugin: 'grimoire', key: 'decisionsSeen' } as const, 0)
// The stored autonomy level, by session id (spec 402, S5.1): read again
// through storedLevel before use, and only beside what this module knows.
const autonomy = atom({ plugin: 'grimoire', key: 'autonomy' } as const, [])

/** Draws the pane for one surface, from the state as it is now. */
export async function drawPane($: EngineInterface, e: Extract<Args<'ui.render'>, { component: 'Pane' }>) {
  const drawnOn = surfaceOf($, e)
  const { Box, Text, Button, Input, Svg, Image, surface, terminal, pointer, stepped } = drawnOn
  // The clock moves the warmth line and the ages too: the roster timer's
  // redraws every 5 s move their countdowns.
  const now = await $.clock.now()
  // The render only reads the stored reading: it fetches none.
  const metered = usageView(await read($, usage), surface, now, SVG_MAX, await read($, samples))
  const error = await read($, rosterError)
  const { cards, todos, prs: loose } = await read($, roster)
  const dismissedNow = await read($, dismissed)
  const awayNow = await read($, putAway)
  // What the snapshot says of each card's session. With none, a card draws the roster's own words.
  const said = sessionsSaidBy(leadView, cards)
  const { moves } = said
  const nameOf = (c: { title: string }) => said.of(c)?.session?.name ?? c.title
  // The Linear workspace slug (the-pact#580), read only when a to-do holds a Linear identifier.
  const linearSlugValue = todos.some(t => parseLinear(t.link) !== undefined) ? await linearSlugNow($) : undefined
  // As stored: read through the fixed set of view words by chosenView.
  const tabChoices = await read($, tabs)
  const inbox = await read($, reports)
  const done = idsFrom(await read($, doneTodos))
  const ticked = new Set(done)
  const ticks = await read($, ticking)
  const crossed = new Set(ticksFrom(ticks).map(p => p.name))
  // A report's sender is the card's title or, for a matched card, its session's own name.
  const senders = (title: string) => [title, nameOf({ title })]
  // From the mod's own list, as their counts are: the snapshot's copy comes from this one.
  const last = (title: string) => {
    const names = new Set(senders(title).map(drawnTitle))
    return inbox.findLast(r => names.has(r.from))
  }
  // The chosen view, the selection and the folds, each checked again.
  const view = viewFrom(await read($, viewAtom))
  const picks = new Set(pickedFrom(await read($, picked)))
  const folds = new Set(foldedFrom(await read($, folded)))
  // The Decisions tab: what the last decision read gave, as the module keeps it;
  // the counter is read so a read that changed something redraws the pane.
  await read($, decisionsSeen)
  const queryText = queryFrom(await read($, query))
  const words = searchWords(queryText)
  const decisions = decisionsNow()
  const { shownD, dUnread, dPicked, dMatching, dTotal } = decisions
  // The level in force for this session, and whether its reset's entry is late.
  await read($, autonomy)
  await ensureLevelPoll($)
  const lvSid = await levelSid($).catch(() => undefined)
  const { level, command: lvCommand } = lvSid === undefined ? LEVEL_1 : await levelTurn(() => levelState($, lvSid))
  const resetLate = lvSid !== undefined && shared.paneWaits.get(lvSid)?.late === true

  // The cards in their groups, each with its place in the roster, which every
  // button key keeps. A status outside the four words draws in no group.
  const waitHidden = waitHiddenOf(cards)
  // Then the members with no roster card. Their places are past the roster's, so a press finds one by its id.
  const all = paneRows(cards, said)
  const awayRows = awayTitles(awayNow, awayRowsOf(cards, said))
  const hidden = new Set([...dismissedNow, ...awayRows])
  // Which card is hidden and where a moved one goes stay the pane's (its stores, its
  // poll); the Sessions groups, their order and Dismiss come from the shared view (brigade-panel C41).
  const placed = groupCards(all, hidden, moves, waitHidden)
  const sessions = sessionsView({
    surface: pointer ? 'desktop' : 'terminal',
    rows: (['working', 'finished'] as const).flatMap(group =>
      placed[group].map(p => ({ item: p, word: (movedLook(p.c, moves) ?? statusOf((p.c as { status?: unknown }).status))?.word, group })),
    ),
    // A to-do done or ticking is out of Waiting on you, by the pane's own lists.
    todos: todos.map(t => ({ done: waitingCount([t], done, ticks) === 0 })),
    // The members' held requests and owner's-list entries, which the service lists (brigade-service C29).
    requests: ownerWaits.length,
    hidden: awayRows.length,
  })
  const sessionGroup = (key: string) => sessions.groups.find(g => g.key === key)
  const rowsIn = (key: string) => sessionGroup(key)?.rows.map(r => r.item) ?? []
  const working = rowsIn('working')
  const finished = rowsIn('finished')
  // The open popover, read again through its fixed shape. It draws only for
  // a card still drawn in the group it opened in (issue 513, S5).
  const popped = pointer && view === 'sessions' ? popoverOf(await read($, popover)) : undefined
  const rowsOf = (n: unknown) => (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : undefined)
  const bodyRows = rowsOf(e.props.scroll?.bodyRows)
  const outsideRows = bodyRows === undefined ? 60 : Math.min(400, bodyRows + (rowsOf(e.props.scroll?.offset) ?? 0))
  const popLive =
    popped !== undefined &&
    ([['working', working], ['finished', finished]] as const).some(([g, list]) => g === shared.popoverGroup && list.some(x => x.i === popped.place && x.c.title === shared.popoverTitle))
  // The bar counts only picks of a card the pane shows: a title no shown card
  // holds is no pick. An idle card is as pickable as any other (issue 598).
  const pickable = new Set([...working, ...finished].filter(({ c }) => !('member' in c) || isFinished(c)).map(({ c }) => c.title))
  const selected = [...picks].filter(t => pickable.has(t)).length
  // A ticked to-do stays in the list, crossed out, until the sweep moves it.
  const open = todos.map((t, i) => ({ t, i })).filter(({ t }) => !ticked.has(t.id))
  // Waiting on you holds the members' requests that wait on the owner and the owner's to-dos
  // (issue 545, row 11; issue 581; brigade-service C29): an idle card draws in Working, so this
  // never claims a reason it lacks.
  const waiting = sessionGroup('waiting')?.count ?? 0
  // The count on the left of the top row, the status strip and the to-do bar:
  // numbers only, from the statuses and the to-do, done and ticking lists.
  const shown = working.length + finished.length
  const strip = statusStrip(all, hidden, moves, waitHidden)
  const progress = todoBar(todos, done, ticks)
  const sessionsCount =
    shown > 0 || progress !== undefined
      ? `${shown} ${shown === 1 ? 'session' : 'sessions'}`
      : error === ''
        ? 'No cards in the roster yet.'
        : undefined
  // A pull request with no session (GRIM-581) is drawn until it is known ended.
  const own = shared.watchedRepo?.toLowerCase()
  const isStale = leadView === undefined || viewLack !== undefined
  const alone = loosePulls(loose, placedCards(cards), own).flatMap(({ repo, number }) => {
    const said = looseSaid(leadView, repo, number)
    const isOver = said.state === 'merged' || said.state === 'closed' || (isStale && watchEnded.has(`${repo === own ? '' : repo}#${number}`))
    return isOver ? [] : [said]
  })
  const prs = prRowsOf(cards, hidden, moves, waitHidden, saidOf, alone)
  const unavailable = pullsLack()
  const lacked = viewLacks('Session details')
  // A stack counts each of its layers (GRIM-415).
  const prCount = [...prs.open, ...prs.draft, ...prs.merged, ...prs.closed].reduce((n, r) => n + (r.stack?.length ?? 1), 0)

  const parts = sharedParts(drawnOn, folds, sessionGroup)
  const { tip, hint, groupHead, rows } = parts

  const { opens, card } = cardParts(drawnOn, parts, { now, said, nameOf, last, tabChoices, picks, popped, popLive })

  const { waitRow, todoRow } = waitParts(drawnOn, { todos, cards, crossed, linearSlugValue, opens })
  const { prRow } = pullParts(drawnOn, parts)
  const { dLack, decisionsBody } = decisionParts(drawnOn, parts, decisions, { words, folds, level, lvCommand })

  // The selection bar, the same island on every tab: the count, Dismiss and ✕.
  const island = (count: number, dismissKey: string, clearKey: string) => (
    <Box position="absolute" left={0} right={0} bottom={1} flexDirection="row" justifyContent="center">
      <Box flexDirection="row" alignItems="center" columnGap="md" paddingX="md" {...(terminal ? { borderStyle: 'round', borderColor: 'inactive', backgroundColor: 'subtle' } : { borderStyle: 'round', borderColor: DARK_FILLS.tip, backgroundColor: DARK_FILLS.hover })}>
        <Text>{`${count} selected`}</Text>
        <Button key={dismissKey} plain onPress={noop}>
          ✓ Dismiss
        </Button>
        <Button key={clearKey} plain dimColor onPress={noop}>
          ✕
        </Button>
      </Box>
    </Box>
  )

  // The switch: an icon button with a tooltip on Desktop, the word in the
  // terminal; the chosen one primary. The tooltip names the view and may add
  // a count.
  const switchButton = (id: 'sessions' | 'prs' | 'decisions', icon: string, word: string, tipText: string) =>
    tip(
      `switch-${id}`,
      view === id ? (
        <Button key={`view-${id}`} variant="primary" onPress={noop}>
          {pointer ? icon : word}
        </Button>
      ) : (
        <Button key={`view-${id}`} dimColor onPress={noop}>
          {pointer ? icon : word}
        </Button>
      ),
      tipText,
    )

  // The level in force, by name with no number (issue 496): in the top row,
  // or on Desktop alone at the pane's last line, centred under Usage (issue 513, S11).
  const levelLabel = <Box flexShrink={0}>{level === 3 ? <Text color="warning">{`Autonomy · ${LEVEL_NAMES[level]}`}</Text> : <Text>{`Autonomy · ${LEVEL_NAMES[level]}`}</Text>}</Box>
  return (
    <Box position="relative" flexDirection="column" flexGrow={1} minHeight={e.props.placement === 'dock' ? e.props.scroll.bodyRows : undefined}>
      {/* While a popover is open, a transparent layer under it (issue 513,
          S6): a stack of one-line plain Buttons, each in a keyed Box with a
          hover, as many rows as the body shows and has scrolled, else 60.
          A press on it closes the popover; later elements paint over it, so
          a press on any other control reaches that control. */}
      {popLive && (
        <Box position="absolute" top={0} left={0} right={0} bottom={0} overflow="hidden">
          <Box width={500} flexDirection="column">
            {Array.from({ length: outsideRows }, (_, k) => (
              <Box key={`outside-box-${k}`}>
                <Button key={`outside-${k}`} plain hover={{ backgroundColor: CLEAR_INK }} onPress={noop}>
                  <Text color={CLEAR_INK}>{' '.repeat(PRESS_CELLS)}</Text>
                </Button>
              </Box>
            ))}
          </Box>
        </Box>
      )}
      {/* The top row: what the chosen view holds, on the left; the switch on
          the right. The pane's own title names the pane, and the roster's
          file is not named here. */}
      <Box flexDirection="row" columnGap={1} marginBottom={1} alignItems="center">
        <Box flexGrow={1} flexShrink={1} minWidth={0}>
          <Text weight="medium" wrap="truncate-end">
            {view === 'prs'
              ? `${prCount} ${prCount === 1 ? 'pull request' : 'pull requests'}`
              : view === 'decisions'
                ? shownD === undefined
                  ? 'Decisions'
                  : dTotal === 0
                  ? 'No decisions logged yet.'
                  : words.length > 0
                    ? `${dMatching} of ${dTotal} match`
                    : `${dTotal} ${dTotal === 1 ? 'decision' : 'decisions'} · ${dUnread} unread`
                : (sessionsCount ?? '')}
          </Text>
        </Box>
        {/* The level in force, on every tab, by name with no number (issue 496). */}
        {!pointer && levelLabel}
        {switchButton('sessions', '◫', 'Sessions', 'Sessions')}
        {switchButton('prs', '⎇', 'Pull requests', `Pull requests ${prCount}`)}
        {switchButton('decisions', '⚖', 'Decisions', shownD === undefined ? 'Decisions' : `Decisions ${dUnread} unread`)}
      </Box>
      {resetLate && <Text color="warning">Autonomy reset to Manual and the reset could not be logged</Text>}
      {error !== '' && <Text color="error">{error}</Text>}
      {view === 'sessions' && lacked !== undefined && <Text dimColor>{lacked}</Text>}
      {view === 'decisions' && dLack !== undefined && <Text dimColor>{dLack}</Text>}
      {/* The search box, on Desktop and the terminal: the mobile app draws
          no field. It filters as the owner types; ⌕ is its own button and
          ✕ clears it. */}
      {view === 'decisions' && Input !== undefined && e.surface !== 'mobile' && (
        <Box flexDirection="row" columnGap={1} alignItems="center">
          <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
            <Input key="dsearch" placeholder="Search decisions" value={queryText} submitLabel="⌕" onInput={noop} onSubmit={noop} />
          </Box>
          {queryText !== '' && (
            <Button key="dsearch-clear" plain dimColor onPress={noop}>
              ✕
            </Button>
          )}
        </Box>
      )}
      {view === 'decisions' ? (
        decisionsBody
      ) : view === 'prs' ? (
        <Box flexDirection="column">
          {(
            [
              ['pr-open', prs.open],
              ['pr-draft', prs.draft],
              ['pr-merged', prs.merged],
              ['pr-closed', prs.closed],
            ] as const
          ).map(([key, list]) => (
            <Box flexDirection="column">
              {groupHead(key, list.length)}
              {!folds.has(key) && (list.length > 0 ? (stepped ? list.map(prRow) : rows(list.map(prRow), key)) : hint(key))}
            </Box>
          ))}
          {unavailable !== undefined && (
            <Box marginTop={1}>
              <Text dimColor>{unavailable}</Text>
            </Box>
          )}
        </Box>
      ) : (
        <Box flexDirection="column">
          {/* The status strip with its legend line, and the to-do bar. Each
              bar spans the pane: on Desktop an image in a column Box that
              grows, its text in a Box that does not shrink; on the terminal,
              cells of text. */}
          {strip !== undefined && (
            <Box flexDirection="column" marginTop={1}>
              {Image !== undefined ? (
                <Box flexDirection="column" flexGrow={1}>
                  <Image source={strip.svg.source} alt={strip.svg.alt} height={strip.svg.height} />
                </Box>
              ) : (
                <Text>
                  {strip.runs.map(r => (
                    <Text color={r.color}>{r.text}</Text>
                  ))}
                </Text>
              )}
              <Text wrap="wrap">
                {strip.legend.map((l, i) => (
                  <Text color={l.color}>{i > 0 ? `  ${l.text}` : l.text}</Text>
                ))}
              </Text>
            </Box>
          )}
          {progress !== undefined && (
            <Box flexDirection="row" columnGap={1} marginTop={1} alignItems="center">
              <Box flexShrink={0}>
                <Text>To-dos</Text>
              </Box>
              {Image !== undefined ? (
                <Box flexDirection="column" flexGrow={1} minWidth={8}>
                  <Image source={progress.svg.source} alt={progress.svg.alt} height={progress.svg.height} />
                </Box>
              ) : (
                <Box flexShrink={0}>
                  <Text>
                    <Text dimColor>▕</Text>
                    <Text color="success">{progress.cells}</Text>
                    <Text dimColor>▏</Text>
                  </Text>
                </Box>
              )}
              <Box flexShrink={0}>
                <Text dimColor>{progress.text}</Text>
              </Box>
            </Box>
          )}
          {/* The groups: a section bar with its fold arrow, name and count,
              then its cards, or a quiet hint when it is empty. Waiting on you
              holds the open to-dos alone, a row apart with no hairline and
              a row below its bar, as the prototype draws them. Idle cards
              draw in Working. Each bar counts the reports its
              cards sent, so a fold never hides one without a sign. */}
          {groupHead('waiting', waiting, undefined)}
          {!folds.has('waiting') && (ownerWaits.length > 0 || shared.waitNote !== undefined) && (
            <Box flexDirection="column" rowGap={terminal ? 0 : 1} marginTop={terminal ? 0 : 1}>
              {ownerWaits.map(waitRow)}
              {shared.waitNote !== undefined && (
                <Text dimColor wrap="wrap">
                  {shared.waitNote}
                </Text>
              )}
            </Box>
          )}
          {!folds.has('waiting') &&
            (open.length > 0 ? (
              terminal ? (
                <Box flexDirection="column">{rows(open.map(todoRow), 'waiting')}</Box>
              ) : (
                <Box flexDirection="column" rowGap={1} marginTop={1}>
                  {open.map(todoRow)}
                </Box>
              )
            ) : (
              ownerWaits.length === 0 && hint('waiting')
            ))}
          {groupHead('working', working.length, reportNote(reportCount(working.flatMap(({ c }) => senders(c.title)), inbox)))}
          {!folds.has('working') && (working.length > 0 ? rows(working.map(card), 'working') : hint('working'))}
          {groupHead(
            'finished',
            finished.length,
            reportNote(reportCount(finished.flatMap(({ c }) => senders(c.title)), inbox)),
            finished.length === 0 ? null : (
              <Button key="dismissall" plain dimColor onPress={noop}>
                Dismiss all
              </Button>
            ),
          )}
          {!folds.has('finished') && (finished.length > 0 ? rows(finished.map(card), 'finished') : hint('finished'))}
          {awayRows.length > 0 && (
            <Box marginTop={1}>
              <Button key="showdismissed" plain dimColor onPress={noop}>
                {`Show ${sessions.hidden} dismissed`}
              </Button>
            </Box>
          )}
          {/* The panel in a browser is there on Windows, macOS and Linux (ADR 0021), as
              `/brigade browser` is; a lead's pane knows its records folder. */}
          {recordsAt !== undefined && (
            <Box marginTop={1} flexDirection="column">
              <Button key="browser" plain dimColor onPress={noop}>
                Open in browser
              </Button>
              {shared.browserSaid !== undefined && withoutCopy(shared.browserSaid) !== '' && <Text wrap="wrap">{withoutCopy(shared.browserSaid)}</Text>}
            </Box>
          )}
          {/* That this chat is out of date, once and with no press (GRIM-201):
              the button's answer above leaves the same sentence out. */}
          {copyOld !== '' && (
            <Box marginTop={1}>
              <Text color="warning" wrap="wrap">
                {copyOld}
              </Text>
            </Box>
          )}
          {inbox.length === 0 && (
            <Box marginTop={1}>
              <Text dimColor>No reports since the pane opened.</Text>
            </Box>
          )}
        </Box>
      )}
      {/* A spacer takes the room left in a docked pane, so the selection bar
          and Usage sit at its foot. */}
      <Box flexGrow={1} />
      {/* The Dismiss island: on the Decisions tab it holds the picked
          Flagged rows, under its own keys; on the other two, the picked
          cards. */}
      {view === 'decisions' ? dPicked > 0 && island(dPicked, 'dbardismiss', 'dbarclear') : selected > 0 && island(selected, 'bardismiss', 'barclear')}
      <Box flexDirection="column" marginTop={1}>
        <Text bold>Usage</Text>
        {metered.kind === 'none' && <Text dimColor>No reading yet: it arrives with the next reply.</Text>}
        {metered.kind === 'text' &&
          metered.rows.map(r => (
            <Box flexDirection="row" columnGap={1}>
              <Text>{r.name}</Text>
              <Text>
                <Text dimColor>▕</Text>
                <Text color={r.tone}>{r.bar}</Text>
                {/* The projection's ░ cells and the blanks after them. */}
                {r.ahead !== '' && <Text dimColor>{r.ahead}</Text>}
                <Text dimColor>▏</Text>
              </Text>
              <Text>{r.percent}</Text>
              {/* Two branches, never dimColor={false}: Desktop refuses
                  plain={false}, so no boolean prop is passed as false. */}
              {r.noteTone === '' ? (
                <Text dimColor wrap="truncate-end">
                  {r.note}
                </Text>
              ) : (
                <Text color={r.noteTone} wrap="truncate-end">
                  {r.note}
                </Text>
              )}
            </Box>
          ))}
        {/* The image is placed in percentages: with no width prop, inside a
            column Box that grows, it spans the pane. */}
        {metered.kind === 'svg' && Svg !== undefined && (
          <Box flexDirection="column" flexGrow={1}>
            <Svg source={metered.source} alt={metered.alt} height={metered.height} />
          </Box>
        )}
      </Box>
      {pointer && (
        <Box flexDirection="row" justifyContent="center" marginTop={1}>
          {levelLabel}
        </Box>
      )}
    </Box>
  )
}
