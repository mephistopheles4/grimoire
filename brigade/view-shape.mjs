// The written shape of a lead's view snapshot, `brigade.view/1`: its header, its
// caps, the fields of each section, and `checkView`, which the Brigade service
// runs on each snapshot it builds and each adapter on each one it gets
// (docs/adr/0074-every-brigade-adapter-reads-one-snapshot.md, 0076, 0077).
//
// An optional field or section may be added here. Taking one away, renaming it,
// changing what it means, or adding one that every reader must have makes a new
// major (0077).
//
// This file runs where view-model.mjs runs, under the same rules: it imports
// nothing, touches no DOM and no Node, and exports only `export const` and
// `export function` at the start of a line.

/** The shape's name and its major. */
export const VIEW_SCHEMA = 'brigade.view/1'

/** The most bytes of a snapshot, as JSON, by the audience it is built for: a page
 *  or the lead that reads it through its tool. */
export const VIEW_CAPS = { page: 256 * 1024, lead: 24 * 1024 }

/** What an adapter draws, with no lead data, for a snapshot it cannot read. */
export const OTHER_VERSION = 'The Brigade service is another version, so its view is not shown here. It restarts when no member is live: open this view again after that.'

/** Which tab tells of a section that cannot be shown. */
export const SECTION_TABS = { cards: 'sessions', todos: 'sessions', requests: 'sessions', ownerList: 'sessions', pullRequests: 'pullRequests', decisions: 'decisions', usage: 'usage', leftovers: 'sessions', rejoins: 'sessions', watch: 'pullRequests' }

/** A section with nothing in it, as it stands in for one that cannot be shown.
 *  @param {string} section */
export const emptySection = section => (section === 'decisions' ? null : section === 'watch' ? undefined : section === 'pullRequests' ? { open: [], draft: [], merged: [], closed: [] } : [])

// --- what a field may be. Each check hands back what it keeps, or throws the field's place. ---

const wrong = at => Object.assign(new Error(at), { isField: true })
const is = holds => (value, at) => {
  if (!holds(value)) throw wrong(at)
  return value
}
const TEXT = is(value => typeof value === 'string')
const NUMBER = is(value => typeof value === 'number' && Number.isFinite(value))
const FLAG = is(value => typeof value === 'boolean')
const maybe = check => (value, at) => (value === undefined ? undefined : check(value, at))
const orNull = check => (value, at) => (value === null ? null : check(value, at))
const list = check => (value, at) => {
  if (!Array.isArray(value)) throw wrong(at)
  return value.map((one, index) => check(one, `${at}[${index}]`))
}
/** Keeps the fields it names, and leaves out any other. */
const shape = fields => (value, at) => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw wrong(at)
  const kept = {}
  for (const [name, check] of Object.entries(fields)) {
    const one = check(value[name], at === '' ? name : `${at}.${name}`)
    if (one !== undefined) kept[name] = one
  }
  return kept
}

// --- the sections ---

const ROW = { number: TEXT, state: TEXT, title: maybe(TEXT), url: maybe(TEXT), review: maybe(TEXT), cardTitle: TEXT, counts: maybe(TEXT), repo: maybe(TEXT), age: maybe(TEXT),
  // The number it stacks on, when that is not the layer before it: two on one make two entries.
  below: maybe(TEXT) }
const ROWS = list(shape({ ...ROW, stack: maybe(list(shape(ROW))) }))

const CARD = {
  // `status` is the one the head chef wrote, which this snapshot was made from. Only a roster's card has it, and a page, not the lead.
  title: TEXT, work: TEXT, settings: maybe(TEXT), status: maybe(TEXT),
  // The card's final look, from `cardLook`. A card of no known status has none, and is drawn nowhere.
  word: maybe(TEXT), group: maybe(TEXT),
  since: maybe(NUMBER), waitsOnLead: maybe(FLAG),
  // Its pull requests, in its own order. The rest of each is its row in `pullRequests`, which has the card's title,
  // this number and, when it is not the lead's own, this repository.
  pulls: maybe(list(shape({ number: TEXT, state: TEXT, repo: maybe(TEXT) }))),
  quickAction: maybe(shape({ action: TEXT, label: TEXT, line: TEXT, quickDigest: TEXT })),
  // `acts` names what the service would take now for this member: `stop`, `take_over`, `open`, `terminal`, `take_back`.
  // `wrote` names its newest message as it stands, for a member whose messages the page shows: it differs once there is more to read.
  // `now` is its current step while working, and `stage` its newest stage line while live (GRIM-585).
  // `inTerminal` is when the owner took it into a terminal of their own, while it is there (docs/adr/0094),
  // and `inVoiceRoom` that it is in the voice room now, for its lead to read: the mod does not draw it.
  member: maybe(shape({ id: TEXT, name: TEXT, harness: TEXT, repository: maybe(TEXT), issue: maybe(TEXT), state: TEXT, isLive: FLAG, leadGone: maybe(FLAG), acts: list(TEXT), wrote: maybe(TEXT), now: maybe(shape({ label: TEXT, since: NUMBER })), stage: maybe(TEXT), inTerminal: maybe(NUMBER), inVoiceRoom: maybe(FLAG) })),
  graph: maybe(shape({ used: maybe(NUMBER), full: maybe(NUMBER), warmUntil: maybe(NUMBER), burn: maybe(list(NUMBER)), burnByTurn: maybe(FLAG), burnExcludesSubagents: maybe(FLAG) })),
  // Of a Claude Code session, from the engine's own files (GRIM-442): its live word and own name; its model family; its last model call,
  // whose `kind` is `call`, or why none is known; and, at the end of the minute `at`, its context after each of the last
  // calls and the new tokens of each minute. `compactAt` is the owner's setting.
  session: maybe(shape({ state: TEXT, name: TEXT })),
  model: maybe(TEXT),
  cache: maybe(shape({ kind: TEXT, at: maybe(NUMBER), tokens: maybe(NUMBER), windowMs: maybe(NUMBER) })),
  meter: maybe(shape({ at: NUMBER, window: maybe(NUMBER), burn: maybe(list(NUMBER)), context: maybe(list(NUMBER)), compactAt: maybe(NUMBER) })),
  // The last report it sent into its lead's chat: its first line, and the time as the page shows it.
  report: maybe(shape({ line: TEXT, at: TEXT })),
  // Whether the service has a link that opens its session in the app. The link itself is in no snapshot.
  canOpen: maybe(FLAG),
}
const TODO = { id: TEXT, text: TEXT, session: maybe(TEXT), label: maybe(TEXT), url: maybe(TEXT), isDone: FLAG, tickedAt: maybe(NUMBER) }
/** What a waiting request and an entry on the owner's list both have. `detailLoaded` and `firstSeenAt` say what one page did with it, so the lead's has neither. */
const ASKED = { id: TEXT, member: TEXT, name: TEXT, kind: TEXT, title: TEXT, input: maybe(TEXT), fullLength: NUMBER, detailLoaded: maybe(FLAG), firstSeenAt: maybe(NUMBER), canAllow: FLAG }
const ENTRY = {
  key: TEXT, id: TEXT, at: NUMBER, level: NUMBER, levelName: maybe(TEXT), mark: maybe(TEXT), guest: maybe(TEXT), source: TEXT, waiting: FLAG,
  work: TEXT, question: TEXT, options: list(TEXT), pick: TEXT, why: TEXT, undo: TEXT, revisit: TEXT, answers: TEXT, flag: maybe(TEXT),
  // Of a waiting entry: the entry that answers it, which may be in no list here.
  answeredBy: maybe(shape({ id: TEXT, pick: TEXT })),
}
/** A worktree that a member of this lead left when it ended. `branch` is the one its start made. */
const LEFTOVER = { member: TEXT, name: TEXT, repository: TEXT, branch: TEXT, state: TEXT, endedAt: NUMBER }
/** An open pull request as the watch's rules read it: `formOf` in prs.ts makes it. It has no title, login or review text. */
const WATCHED = {
  number: NUMBER, head: TEXT, base: maybe(shape({ name: TEXT, tip: TEXT })), behind: FLAG,
  stands: list(TEXT), unknown: list(TEXT), reviews: list(shape({ id: TEXT, kind: TEXT })),
}
/** An open request to rejoin as a member that ended (brigade-service C33). `app`, `conversation` and `inWorktree` are the asker's own word. */
const REJOIN = { id: TEXT, member: TEXT, name: TEXT, openedAt: NUMBER, expiresAt: NUMBER, app: TEXT, conversation: FLAG, inWorktree: FLAG }
const LIMIT = { percent: NUMBER, resetsAt: maybe(NUMBER) }

const SECTIONS = {
  cards: list(shape(CARD)),
  todos: list(shape(TODO)),
  requests: list(shape({ ...ASKED, options: list(TEXT) })),
  ownerList: list(shape({ ...ASKED, lines: NUMBER, why: TEXT, at: NUMBER, note: maybe(TEXT), isCut: FLAG, isKept: FLAG })),
  pullRequests: shape({ open: ROWS, draft: ROWS, merged: ROWS, closed: ROWS, unavailable: maybe(FLAG) }),
  decisions: orNull(shape({
    toReview: orNull(shape({ entry: shape(ENTRY), answer: maybe(shape(ENTRY)), place: NUMBER })),
    flagged: list(shape(ENTRY)), history: list(shape(ENTRY)), hasMoreHistory: FLAG,
    // `history` and `flagged` count what matches the search, and `flaggedInAll` and `inAll` every one. `unread` counts entries, where `toReview` counts cards.
    counts: shape({ toReview: NUMBER, toReviewInAll: NUMBER, history: NUMBER, unread: maybe(NUMBER), flagged: maybe(NUMBER), flaggedInAll: maybe(NUMBER), inAll: maybe(NUMBER) }), markAllDigest: TEXT, markAllCount: NUMBER,
  })),
  usage: list(shape({ key: maybe(TEXT), harness: TEXT, name: TEXT, isOpen: FLAG, readAt: NUMBER, hours: maybe(shape(LIMIT)), week: maybe(shape(LIMIT)) })),
  // Added within the major, so a snapshot may have none (GRIM-441).
  leftovers: maybe(list(shape(LEFTOVER))),
  // Added within the major too (GRIM-252).
  rejoins: maybe(list(shape(REJOIN))),
  // Added within the major too, for the mod of a Claude Code lead alone (GRIM-691): what the service's last full pass read of
  // this lead's open pull requests. `at` is when that pass started, and 0 while none has. `isOwn` marks the repository of the
  // lead's folder, and `unread` has the numbers that could not be read whole.
  watch: maybe(shape({ at: NUMBER, repos: list(shape({ repo: TEXT, isOwn: maybe(FLAG), prs: list(shape(WATCHED)), unread: list(NUMBER) })) })),
}

/** What every snapshot has and no reader can do without. */
const FRAME = shape({
  header: shape({
    schema: is(value => value === VIEW_SCHEMA),
    // The service's start, and a number that names what its answer holds, what stands beside the snapshot
    // included. Content that this lead's snapshots had lately keeps its number.
    epoch: TEXT, version: NUMBER,
    // The lead's Brigade id, never its session's.
    lead: TEXT,
    audience: is(value => value === 'page' || value === 'lead'), builtAt: NUMBER,
    // Each cut: where, how many are here of how many there were, and why: `cap`, `page`, `audience` or `unavailable`.
    omitted: list(shape({ at: TEXT, kept: NUMBER, total: NUMBER, why: TEXT })),
    // By tab, why a section of it is not shown.
    errors: shape({ sessions: maybe(TEXT), pullRequests: maybe(TEXT), decisions: maybe(TEXT), usage: maybe(TEXT) }),
  }),
  autonomy: shape({ level: is(value => value === 1 || value === 2 || value === 3), setAt: NUMBER, goal: maybe(TEXT), guest: maybe(TEXT) }),
})

/** What a check made of a value, or the field that fails it. */
function tried(check, value, at) {
  try {
    return { kept: check(value, at) }
  } catch (problem) {
    if (problem?.isField !== true) throw problem
    return { field: problem.message }
  }
}

/** Keeps the known fields of a snapshot. A section that fails is empty in it, told of in its own tab's
 *  error and named in `failed` by its first field that does; the rest still draws. A value of another
 *  major, or with no header or level to go by, has no view: `field` names what failed. */
export function checkView(value) {
  const { kept: view, field } = tried(FRAME, value, '')
  if (view === undefined) return { field }
  const failed = []
  for (const [section, check] of Object.entries(SECTIONS)) {
    const read = tried(check, value[section], section)
    if (read.field === undefined && read.kept === undefined) continue
    view[section] = read.field === undefined ? read.kept : emptySection(section)
    if (read.field === undefined) continue
    failed.push(read.field)
    view.header.errors[SECTION_TABS[section]] ??= `${read.field} came in a form that is not known here`
  }
  return { view, failed }
}
