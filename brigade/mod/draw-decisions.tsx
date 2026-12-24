// The Decisions tab: To review, Flagged to revisit, History, and the autonomy slider.

import {
  HISTORY_PAGE, LEVEL_NAMES, cleanLines, inFixedShape, markKey, missingIds, searchWords, sourceLabel, writerName,
// @ts-ignore TS5097: Node needs the extension.
} from '../decisions.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { Row } from '../decisions.ts'
// @ts-ignore TS5097: Node needs the extension.
import { oneLine } from '../roster.ts'
import { LEVEL_LINES } from '../view-model.mjs'
import type { ViewEntry } from '../view-shape.mjs'
// @ts-ignore TS5097: Node needs the extension.
import { GROUP_NAMES, levelTrackSvg } from '../view.ts'
// @ts-ignore TS5097: Node needs the extension.
import { shared } from './state.ts'
import type { Surface, Parts } from './draw.tsx'
// @ts-ignore TS5097: Node needs the extension.
import { hhmm } from './band.tsx'
// @ts-ignore TS5097: Node needs the extension.
import { CHECK_CELLS_DESKTOP, DARK_FILLS, UNTICKED_TERMINAL, noop } from './draw.tsx'
// @ts-ignore TS5097: Node needs the extension.
import { leadView, viewDecisions, viewLacks, viewSid } from './lead-view.ts'
// @ts-ignore TS5097: Node needs the extension.
import { levelState } from './level-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { RAISE_FAILED, ownerKey } from './level.ts'
// @ts-ignore TS5097: Node needs the extension.
import { MARK_ALL_LABEL, heldLogs } from './log.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { Drawn } from './log.ts'

/** What the tab draws from, but for the few values `decisionParts` reads itself. Called before the level's awaits. */
export function decisionsNow() {
  // As the service gives them (GRIM-444), and none while it gives none.
  const shownD = viewDecisions()
  const dWriter = writerName(shared.sessionRows, shared.tabRead.sid)
  const drawn = (entry: ViewEntry): Drawn => ({ sid: shared.tabRead.sid, writer: dWriter, entry: entry as Drawn['entry'] })
  // To review's cards (spec 448): an own answered pair is one card, so its
  // count and "n of N" count cards; the top line's unread count counts entries.
  const dQueue = {
    head: shownD?.toReview ? drawn(shownD.toReview.entry) : undefined,
    answer: shownD?.toReview?.answer && drawn(shownD.toReview.answer),
    n: shownD?.toReview?.place ?? 1,
    total: shownD?.counts.toReview ?? 0,
  }
  const dUnread = shownD?.counts.unread ?? shownD?.counts.toReviewInAll ?? 0
  const dHistory = { rows: (shownD?.history ?? []).map(drawn), total: shownD?.counts.history ?? 0, more: shownD?.hasMoreHistory === true }
  const dFlagged = (shownD?.flagged ?? []).map(drawn)
  const dFlaggedCount = shownD?.counts.flagged ?? dFlagged.length
  const dFlaggedAll = shownD?.counts.flaggedInAll ?? dFlaggedCount
  // Rows that the snapshot's size left out.
  const isCut = (at: string) => leadView?.header.omitted.some(cut => cut.at === at && cut.why === 'cap') === true
  // The set ignores the search (issue 509).
  const dMarkAll = { n: shownD?.markAllCount ?? 0, hash: shownD?.markAllDigest ?? '' }
  // The island on this tab counts only the picks Flagged shows.
  const dPicked = dFlagged.filter(r => shared.pickedRows.has(markKey(r.sid, r.entry.id, r.entry.at))).length
  const dMatching = dHistory.total
  const dTotal = shownD?.counts.inAll ?? dMatching
  // Counted on the logs as read, before the entries out of shape are left out.
  const dMissing = shared.tabRead.logs.reduce((n, l) => n + (l.part === undefined ? missingIds(l.log) : 0), 0)
  const dOdd = shared.tabRead.logs.reduce((n, l) => n + l.log.entries.filter(x => !inFixedShape(x)).length, 0)
  return { shownD, dQueue, dUnread, dHistory, dFlagged, dFlaggedCount, dFlaggedAll, isCut, dMarkAll, dPicked, dMatching, dTotal, dMissing, dOdd }
}

/** The level in force, and the owner's command that set it. */
type LevelNow = Awaited<ReturnType<typeof levelState>>

/** The tab's body, and the line that says why there is none. */
export function decisionParts(
  { Box, Text, Button, Image, terminal }: Surface,
  { hoverFill, roundFill, hint, groupHead }: Parts,
  { shownD, dQueue, dUnread, dHistory, dFlagged, dFlaggedCount, dFlaggedAll, isCut, dMarkAll, dTotal, dMissing, dOdd }: ReturnType<typeof decisionsNow>,
  { words, folds, level, lvCommand }: { words: ReturnType<typeof searchWords>; folds: ReadonlySet<string>; level: LevelNow['level']; lvCommand: LevelNow['command'] },
) {
  // --- spec 402, S5.4 ---
  //
  // To review: the oldest unread entry across the logs read, as a card, with
  // Read, next, Flag and Skip. Flagged to revisit, folded by default: the
  // flagged entries oldest first, 50 a page, each row with a pick box for
  // the Dismiss island and opening into the same card, with Unflag. History, folded by
  // default: every entry newest first, 50 a page, each row opening into the
  // same card. Every field is drawn as text through the one-line cleaner,
  // line by line.
  const stamp = (at: number) => {
    const d = new Date(at)
    return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 16).replace('T', ' ') : ''
  }
  const lines = (t: string) => (
    <Box flexDirection="column">
      {cleanLines(t).map(l => (
        <Text wrap="wrap">{l}</Text>
      ))}
    </Box>
  )
  const part = (label: string, body: JSX.Element) => (
    <Box flexDirection="column">
      <Text dimColor size="footnote" weight="semibold">
        {label}
      </Text>
      {body}
    </Box>
  )
  // An Owner entry draws plain Owner only when this pane wrote it.
  const labelOf = (r: Row) => sourceLabel(r.entry, r.writer, r.entry.source === 'owner' && shared.ownerWrote.has(ownerKey(r.sid, r.entry)))
  // A waiting entry's headline names its answer, as the lead records it.
  const headline = (r: Drawn) => {
    if (!r.entry.waiting) return oneLine(r.entry.pick, 300)
    const a = r.entry.answeredBy
    return a === undefined ? 'Waits for you' : `Answered, as the lead records it: decision ${a.id}`
  }
  // A card's fields, in order: the headline, the writer, the source, time and
  // level, the lead's flag, the question, the options, why, to undo, revisit
  // and the id. An answered pair is one card (issue 552): the waiting entry's
  // question and options once, the answer's pick marked, and the answering
  // Relayed entry's writer, label, time, level, why, undo and revisit, which
  // are the owner's words and who relayed them.
  const cardFields = (r: Drawn, top: JSX.Element | undefined, answer?: Drawn): JSX.Element[] => {
    const d = r.entry
    const a = answer?.entry
    // The entry that speaks on the card: the answer for a pair, else the entry itself. Its writer, label, time, level, why, undo and revisit are drawn.
    const src = answer ?? r
    const alarm = d.source === 'alarm'
    // The option the pick names: the answer's for a pair, its own for an entry, and for a lone waiting entry the answer's the log holds (issue 545, row 10).
    const chosen = a !== undefined ? a.pick : d.waiting ? d.answeredBy?.pick : d.pick
    // A pair's headline is the answer's pick, as the lead relayed the owner's words (the lead's pick on issue 552, decision 224).
    const title = a !== undefined ? oneLine(a.pick, 300) : headline(r)
    return [
      <Box flexDirection="row" columnGap={1} alignItems="flex-start">
        <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
          {top}
          {alarm ? (
            <Text color="warning" weight="semibold" wrap="wrap">
              {title}
            </Text>
          ) : (
            <Text weight="semibold" wrap="wrap">
              {title}
            </Text>
          )}
          <Text dimColor>{src.writer}</Text>
        </Box>
        <Box flexDirection="column" flexShrink={0} alignItems="flex-end">
          <Text>{labelOf(src)}</Text>
          <Text dimColor tabular>
            {stamp(src.entry.at)}
          </Text>
          <Text dimColor>{`at ${LEVEL_NAMES[src.entry.level]}`}</Text>
        </Box>
      </Box>,
      ...(d.flag !== undefined ? [part('Flagged by the lead', lines(d.flag))] : []),
      part('Question', lines(d.question)),
      part(
        'Options',
        <Box flexDirection="column">
          {d.options.map(o => (
            <Box flexDirection="row" columnGap={1}>
              <Box flexShrink={0}>{chosen !== undefined && chosen !== '' && o === chosen ? <Text color="success">●</Text> : <Text dimColor>○</Text>}</Box>
              <Box flexShrink={1} minWidth={0}>
                <Text wrap="wrap">{oneLine(o, 300)}</Text>
              </Box>
            </Box>
          ))}
        </Box>,
      ),
      part('Why', lines(src.entry.why)),
      part('To undo', lines(src.entry.undo)),
      ...(src.entry.revisit !== '' ? [part('Revisit', lines(src.entry.revisit))] : []),
      <Text dimColor>{a === undefined ? `Decision ${d.id}` : `Decision ${d.id}, answered by decision ${a.id}`}</Text>,
    ]
  }
  // A card in To review, Flagged or History: its fields, then its presses.
  // Since spec 448 a pair card is one card, and since issue 552 its fields are drawn once.
  const entryCard = (r: Drawn, top: JSX.Element | undefined, buttons: JSX.Element[], answer?: Drawn) => (
    <Box flexDirection="column" paddingX={terminal ? 0 : 'md'} paddingY={terminal ? 0 : 'sm'} rowGap={terminal ? 0 : 'sm'} {...(terminal ? {} : { borderStyle: 'round' as const, borderColor: r.entry.source === 'alarm' ? 'warning' : DARK_FILLS.bar, backgroundColor: DARK_FILLS.hover })}>
      {cardFields(r, top, answer)}
      {buttons.length > 0 && (
        <Box flexDirection="row" columnGap={1} justifyContent="flex-start" alignItems="center">
          {buttons.map(b => (
            <Box flexShrink={0}>{b}</Box>
          ))}
        </Box>
      )}
    </Box>
  )
  const quiet = (text: string) => (
    <Box paddingX={3} paddingY={1}>
      <Text dimColor>{text}</Text>
    </Box>
  )
  // A History row: one press holding the fold arrow and the headline, which
  // draws at most two rows (GRIM-73), a dim line under it cut to one, and the
  // source over the time on the right.
  const historyRow = (r: Drawn, i: number) => {
    const k = markKey(r.sid, r.entry.id, r.entry.at)
    const isOpen = shared.openedRows.has(k)
    const isRead = r.entry.source === 'owner' || r.entry.source === 'pane' || r.entry.mark !== undefined
    return (
      <Box flexDirection="column" paddingX={terminal ? 0 : 'sm'} {...hoverFill(`drow-${i}`)}>
        <Box flexDirection="row" columnGap={1} alignItems="flex-start">
          <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
            <Button key={`dopen-${i}-${r.entry.id}-${r.entry.at}`} plain onPress={noop}>
              <Text dimColor>{`${isOpen ? '▾' : '▸'} `}</Text>
              {isRead ? <Text dimColor maxLines={2}>{headline(r)}</Text> : <Text weight="medium" maxLines={2}>{headline(r)}</Text>}
            </Button>
            <Text dimColor size="footnote" wrap="truncate-end" maxLines={1}>
              {`${r.writer} · ${oneLine(r.entry.work, 80)} · decision ${r.entry.id}`}
            </Text>
          </Box>
          <Box flexDirection="column" flexShrink={0} alignItems="flex-end">
            <Text dimColor>{labelOf(r)}</Text>
            <Text dimColor size="footnote" tabular>
              {stamp(r.entry.at)}
            </Text>
          </Box>
        </Box>
        {isOpen && entryCard(r, undefined, [])}
      </Box>
    )
  }
  // A Flagged row: as a History row, with a pick box first, drawn as a
  // card's checkbox is; an opened row's card has Unflag in place of Flag.
  const flaggedRow = (r: Drawn, i: number) => {
    const k = markKey(r.sid, r.entry.id, r.entry.at)
    const isOpen = shared.openedFlagged.has(k)
    const isPicked = shared.pickedRows.has(k)
    const key = `${i}-${r.entry.id}-${r.entry.at}`
    return (
      <Box flexDirection="column" paddingX={terminal ? 0 : 'sm'} {...hoverFill(`dfrow-${i}`)}>
        <Box flexDirection="row" columnGap={1} alignItems="flex-start">
          {/* On the terminal a framed button, as a card's checkbox is
              there; elsewhere a plain ○ that turns into ✓, in ink as a
              to-do's tick is (GRIM-417: one selection style). */}
          <Box flexShrink={0} {...(terminal ? {} : { width: CHECK_CELLS_DESKTOP })}>
            {terminal ? (
              isPicked ? (
                <Button key={`dfpick-${key}`} onPress={noop}>
                  ✓
                </Button>
              ) : (
                <Button key={`dfpick-${key}`} dimColor onPress={noop}>
                  {UNTICKED_TERMINAL}
                </Button>
              )
            ) : isPicked ? (
              <Button key={`dfpick-${key}`} plain onPress={noop}>
                ✓
              </Button>
            ) : (
              <Button key={`dfpick-${key}`} plain dimColor onPress={noop}>
                ○
              </Button>
            )}
          </Box>
          <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
            <Button key={`dfopen-${key}`} plain onPress={noop}>
              <Text dimColor>{`${isOpen ? '▾' : '▸'} `}</Text>
              <Text dimColor maxLines={2}>{headline(r)}</Text>
            </Button>
            <Text dimColor size="footnote" wrap="truncate-end" maxLines={1}>
              {`${r.writer} · ${oneLine(r.entry.work, 80)} · decision ${r.entry.id}`}
            </Text>
          </Box>
          <Box flexDirection="column" flexShrink={0} alignItems="flex-end">
            <Text dimColor>{labelOf(r)}</Text>
            <Text dimColor size="footnote" tabular>
              {stamp(r.entry.at)}
            </Text>
          </Box>
        </Box>
        {isOpen &&
          entryCard(r, undefined, [
            <Button key={`dunflag-${key}`} dimColor onPress={noop}>
              ⚑ Unflag
            </Button>,
          ])}
      </Box>
    )
  }
  // The dim line: what the read left out, by count, never by name.
  const dimLine = [
    shared.tabRead.skipped > 0 ? `${shared.tabRead.skipped} file(s) skipped` : undefined,
    dMissing > 0 ? `${dMissing} id(s) missing` : undefined,
    heldLogs().left > 0 ? `${heldLogs().left} archived decision(s) left out until you review older ones` : undefined,
    dOdd > 0 ? `${dOdd} Owner, Pane or alarm entry(s) not in their fixed shape` : undefined,
  ].filter(x => x !== undefined)
  // The autonomy slider: the level in force, the track, a stop for each
  // level, the chosen one primary, and a line saying what it lets the lead
  // do; level 3 in the warning colour. The track is an image where images
  // draw (view.ts) and text on the terminal. The line, what each level lets the
  // lead do, is LEVEL_LINES from view-model.mjs, the panel's words too
  // (issue 496; brigade-panel C41).
  const track = levelTrackSvg(level)
  const trackText = ['●', '━━━━━', level >= 2 ? '●' : '○', '━━━━━', level >= 3 ? '●' : '○'].join('')
  const slider = (
    <Box flexDirection="column" paddingX={terminal ? 0 : 'md'} paddingY={terminal ? 0 : 'sm'} rowGap={terminal ? 0 : 'sm'} marginTop={terminal ? 1 : 'md'} {...(terminal ? {} : { borderStyle: 'round' as const, borderColor: level === 3 ? 'warning' : DARK_FILLS.bar, backgroundColor: DARK_FILLS.hover })}>
      <Text weight="medium">{`Autonomy · ${LEVEL_NAMES[level]}`}</Text>
      {Image !== undefined ? (
        <Box flexDirection="column" flexGrow={1}>
          <Image source={track.source} alt={track.alt} height={track.height} />
        </Box>
      ) : level === 3 ? (
        <Text color="warning">{trackText}</Text>
      ) : (
        <Text>{trackText}</Text>
      )}
      <Box flexDirection="row">
        {([1, 2, 3] as const).map(n => (
          <Box width={n === 2 ? '34%' : '33%'} flexDirection="row" justifyContent={n === 1 ? 'flex-start' : n === 2 ? 'center' : 'flex-end'}>
            {level === n ? (
              <Button key={`level-${n}`} variant="primary" onPress={noop}>
                {LEVEL_NAMES[n]}
              </Button>
            ) : (
              <Button key={`level-${n}`} dimColor onPress={noop}>
                {LEVEL_NAMES[n]}
              </Button>
            )}
          </Box>
        ))}
      </Box>
      {level === 3 ? (
        <Text color="warning" size="footnote" wrap="wrap">
          {LEVEL_LINES[3]}
        </Text>
      ) : (
        <Text dimColor size="footnote" wrap="wrap">
          {LEVEL_LINES[level]}
        </Text>
      )}
      {/* A command 3's time and goal, whole, on every surface (spec v5 S4.4). */}
      {lvCommand !== undefined && (
        <Text key="level-goal" color="warning" size="footnote" wrap="wrap">
          {`Set by your command at ${hhmm(lvCommand.at)} UTC, toward: ${lvCommand.goal}`}
        </Text>
      )}
      {shared.raiseFailed && <Text color="error">{RAISE_FAILED}</Text>}
    </Box>
  )
  const head = dQueue.head
  // A lone card's presses name its entry; a pair card's name both entries (spec 448 S4).
  const headAnswer = dQueue.answer
  const headKey = head === undefined ? '' : `${head.entry.id}-${head.entry.at}${headAnswer === undefined ? '' : `-${headAnswer.entry.id}-${headAnswer.entry.at}`}`
  const dLack =
    viewLacks('Decisions') ??
    (leadView === undefined || shownD !== undefined ? undefined : viewSid !== shared.tabRead.sid ? 'Decisions unavailable' : `Decisions can't be shown: ${leadView.header.errors.decisions ?? 'no reason was given'}.`)
  const dimRow = dimLine.length > 0 && (
    <Box marginTop={1}>
      <Text dimColor wrap="wrap">
        {dimLine.join(' · ')}
      </Text>
    </Box>
  )
  const decisionsBody = shownD === undefined ? (
    <Box flexDirection="column">
      {dimRow}
      {slider}
    </Box>
  ) : (
    <Box flexDirection="column">
      {/* To review is a heading, not a fold: the spec folds only Flagged
          and History. */}
      {terminal ? (
        <Box marginTop={1} flexDirection="row" columnGap={1} alignItems="center">
          <Text bold>{GROUP_NAMES.get('d-review') ?? ''}</Text>
          <Text dimColor>{` ${dQueue.total}`}</Text>
          {dMarkAll.n > 0 && (
            <Box flexShrink={0} paddingX={1} borderStyle="round" borderColor="inactive">
              <Button key={`dmarkall-${dMarkAll.n}-${dMarkAll.hash}`} dimColor onPress={noop}>
                {MARK_ALL_LABEL}
              </Button>
            </Box>
          )}
        </Box>
      ) : (
        <Box paddingX="sm" marginTop="md" marginBottom="xs" flexDirection="row" alignItems="center" {...roundFill}>
          <Box flexGrow={1} flexShrink={1} minWidth={0} flexDirection="row">
            <Text weight="medium">{GROUP_NAMES.get('d-review') ?? ''}</Text>
            <Text dimColor>{` ${dQueue.total}`}</Text>
          </Box>
          {dMarkAll.n > 0 && (
            <Box flexShrink={0}>
              <Button key={`dmarkall-${dMarkAll.n}-${dMarkAll.hash}`} dimColor onPress={noop}>
                {MARK_ALL_LABEL}
              </Button>
            </Box>
          )}
        </Box>
      )}
      {(head !== undefined
          ? entryCard(
              head,
              <Text dimColor>{`${dQueue.n} of ${dQueue.total}`}</Text>,
              [
                <Button key={`dnext-${headKey}`} variant="primary" onPress={noop}>
                  ✓ Read, next
                </Button>,
                <Button key={`dflag-${headKey}`} dimColor onPress={noop}>
                  ⚑ Flag
                </Button>,
                <Button key={`dskip-${headKey}`} dimColor onPress={noop}>
                  Skip
                </Button>,
              ],
              dQueue.answer,
            )
          : words.length > 0 && dUnread > 0
            ? quiet('No unread decision matches the search.')
            : hint('d-review'))}
      {shared.markFailed && <Text color="error">{shared.marksFull ? 'Not saved: your marks file is full of entries you read' : 'Not saved: the mark could not be written'}</Text>}
      {groupHead('d-flagged', dFlaggedCount)}
      {!folds.has('d-flagged') &&
        (dFlagged.length === 0 && !isCut('decisions.flagged') ? (
          words.length > 0 && dFlaggedAll > 0 ? quiet('No flagged decision matches the search.') : hint('d-flagged')
        ) : (
          <Box flexDirection="column">
            {dFlagged.slice(0, shared.flaggedPages * HISTORY_PAGE).map(flaggedRow)}
            {dFlagged.length > shared.flaggedPages * HISTORY_PAGE && (
              <Box marginTop={1}>
                <Button key="dfmore" dimColor onPress={noop}>
                  Show more
                </Button>
              </Box>
            )}
            {isCut('decisions.flagged') && quiet('Older flagged decisions are left out until you unflag some.')}
          </Box>
        ))}
      {groupHead('d-history', dHistory.total)}
      {!folds.has('d-history') &&
        (dHistory.rows.length === 0 && !isCut('decisions.history') ? (
          words.length > 0 && dTotal > 0 ? quiet('No decision matches the search.') : hint('d-history')
        ) : (
          <Box flexDirection="column">
            {dHistory.rows.map((r, i) => historyRow(r, i))}
            {isCut('decisions.history') && quiet('Older decisions are left out. Search to find them.')}
            {dHistory.more && !isCut('decisions.history') && (
              <Box marginTop={1}>
                <Button key="dmore" dimColor onPress={noop}>
                  Show more
                </Button>
              </Box>
            )}
          </Box>
        ))}
      {dimRow}
      {slider}
    </Box>
  )
  return { dLack, decisionsBody }
}
