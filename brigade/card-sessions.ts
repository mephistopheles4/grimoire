// What the engine's own files say of the sessions on a Claude Code lead's cards: the live word and own name of
// each, where that moves its card, how long its cache stays warm, its context and its burn, and its Remote Control
// link. The rules for what is found, read and kept are in ./view.ts and ./roster.ts. The Brigade service reads with
// them (./service/sessions.ts), which gives the file calls and the times. Plain TypeScript with no Node import, so
// the tests of the mod make their stand-in service's snapshot by the same code.

import {
  harnessName, isLive, memberMove, memberOf, memberWord, transcriptOf, type Member,
// @ts-ignore TS5097: Node needs the extension.
} from './dispatch.ts'
import {
  appLink, liveWord, matchRows, oneLine, remoteLink, rowMove, type Move,
// @ts-ignore TS5097: Node needs the extension.
} from './roster.ts'
import {
  drawnTitle, linkStep, listInstalls, MAX_NAME, MAX_TRANSCRIPT_BYTES, newFinder, newSummaryMemory, readCalls, readCompactWindow, readSessions, type PollIo, type ReadMemory,
// @ts-ignore TS5097: Node needs the extension.
} from './view.ts'
import { cardLook } from './view-model.mjs'
import type { Card, Meter, Warmth } from './types'
import type { ViewCard, ViewReport } from './view-shape.mjs'

/** What is known of one card's session. */
export type SessionOfCard = {
  session?: { state: string; name: string }
  /** Where it moves a card that the head chef marked working. */
  move?: Move
  /** The model family that its summary file names, drawn where the card names no settings. */
  model?: string
  cache?: Omit<Warmth, 'name'>
  meter?: Omit<Meter, 'name'> & { compactAt?: number }
}
export type SessionsOfCards = ReadonlyMap<string, SessionOfCard>

/** What the reads of one lead's cards keep from one to the next. */
export type CardMemory = {
  found: SessionsOfCards
  calls: ReadMemory
  finder: ReturnType<typeof newFinder>
  summaries: ReturnType<typeof newSummaryMemory>
  /** By title: the Remote Control link, and the transcript it was read from. A link is for the opener alone, so it goes into no snapshot, answer or log. */
  links: Map<string, string>
  linkFrom: Map<string, string>
}
export const newCardMemory = (): CardMemory => ({ found: new Map(), calls: new Map(), finder: newFinder(), summaries: newSummaryMemory(), links: new Map(), linkFrom: new Map() })

/** Reads all of it into `memory`. With no session file read at all, what was known stays. `own` is the lead's members. */
export async function readCardSessions(memory: CardMemory, cards: readonly Card[], own: readonly Member[], config: string, files: PollIo): Promise<void> {
  const now = await files.now()
  const [sessions, compactAt, installs] = [await readSessions(config, files), await readCompactWindow(config, files), await listInstalls(config, '', files)]
  if (!sessions) return
  const matched = matchRows(cards, sessions.rows, now)
  // A Claude Code member that no session file names has its transcript found by its record (brigade-service C97).
  const rows = cards.flatMap(card => {
    const named = matched.get(card.title)
    if (named) return named.map(row => ({ ...row, name: card.title }))
    const member = memberOf(card, own, now)
    // The service's own record has the fields, and one that the mod read has them checked.
    const transcript = member && (member.transcript ?? transcriptOf(member))
    return transcript ? [{ name: card.title, status: member.state, sessionId: transcript.session, cwd: transcript.folder }] : []
  })
  const calls = await readCalls(rows, cards.map(({ title }) => title), config, memory.calls, files, memory.finder, installs[0] === undefined ? undefined : { plugin: installs[0], held: memory.summaries })
  if (!calls) return
  const found = new Map<string, SessionOfCard>()
  const add = (title: string, said: SessionOfCard) => void found.set(title, { ...found.get(title), ...said })
  for (const card of cards) {
    const all = matched.get(card.title) ?? []
    const [row] = all
    if (!row) continue
    // A card that two sessions share draws the first one's word, and no move.
    const move = all.length === 1 ? rowMove(card.status, row) : undefined
    add(card.title, { session: { state: liveWord(row), name: oneLine(row.name, MAX_NAME) }, ...(move === undefined ? {} : { move }) })
  }
  for (const { name, ...cache } of calls.warmth) add(name, { cache })
  for (const { name, ...meter } of calls.meters) add(name, { meter: { ...meter, ...(compactAt === undefined ? {} : { compactAt }) } })
  for (const { name, value } of calls.models) add(name, { model: value })
  await readLinks(memory, cards, files)
  memory.found = found
}

/** Reads each link once a transcript. A card that names a Desktop chat or a link has its own way in. */
async function readLinks({ finder, links, linkFrom }: CardMemory, cards: readonly Card[], files: PollIo): Promise<void> {
  const titles = new Set(cards.filter(({ desktopId, url }) => desktopId === undefined && url === undefined).map(({ title }) => title))
  for (const title of new Set([...links.keys(), ...linkFrom.keys()])) if (!titles.has(title)) (links.delete(title), linkFrom.delete(title))
  for (const [title, at] of finder.byName) {
    if (!titles.has(title)) continue
    const step = linkStep(at?.path, linkFrom.get(title), links.has(title), at?.size)
    if (step === 'skip') continue
    // A file past the read cap keeps the link read while it was smaller.
    const link = at && step === 'read' && at.size <= MAX_TRANSCRIPT_BYTES ? await files.read(at.path).then(remoteLink, () => undefined) : undefined
    if (!files.live()) return
    if (at) linkFrom.set(title, at.path)
    else linkFrom.delete(title)
    if (step === 'keep') continue
    if (link === undefined) links.delete(title)
    else links.set(title, link)
  }
}

/** A report that came into the lead's chat, as the mod keeps it. */
export type Said = { from: string; line: string; at: string }

/** Where the cards move, by title. */
export type Moves = ReadonlyMap<string, Move>

/** Where each card moves: by its session, else by its member. */
export const movesOf = (cards: readonly Card[], own: readonly Member[], known: SessionsOfCards | undefined, now: number): Moves =>
  new Map(cards.flatMap(card => {
    const its = known?.get(card.title)
    const move = its?.session ? its.move : memberMove(card, own, now)
    return move === undefined ? [] : [[card.title, move] as const]
  }))

/** What the snapshot says of one roster card's session. `links` is given where this computer can open one, and `canOpen` says that this card has one. */
export function sessionOfCard(card: Card, own: readonly Member[], { known, links, moves, reports, now }: { known?: SessionsOfCards; links?: ReadonlyMap<string, string>; moves: Moves; reports: readonly Said[]; now: number }): Partial<ViewCard> {
  const member = memberOf(card, own, now)
  const { move: _, ...its } = known?.get(card.title) ?? {}
  const report = lastReport(reports, card.title, its.session?.name)
  return {
    status: card.status,
    ...cardLook({ status: card.status, state: member && memberWord(member, now), move: moves.get(card.title), isCard: true }),
    ...its,
    ...(report ? { report } : {}),
    ...(links && appLink(card, links.get(card.title)) !== undefined ? { canOpen: true } : {}),
  }
}

/** The newest report from a card's session, which signs with the card's title or with its own name. */
function lastReport(reports: readonly Said[], ...names: (string | undefined)[]): ViewReport | undefined {
  const drawn = new Set(names.flatMap(name => (name === undefined ? [] : [drawnTitle(name)])))
  const last = reports.findLast(({ from }) => drawn.has(from))
  return last && { line: last.line, at: last.at }
}

/** A member as the snapshot's card names it, but for what may be done to it. */
export function namedMember(member: Member, now: number) {
  const { id, name, harness, repository, issue, leadGone } = member
  return { id, name, harness: harnessName(harness), repository, issue, state: memberWord(member, now), isLive: isLive(member), ...(leadGone ? { leadGone } : {}) }
}
