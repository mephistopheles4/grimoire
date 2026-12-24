// The lead's set_roster tool: its words and shape, the call, its hook and its
// offer, and the read of the roster file it writes.

import { atom, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'
import type { Roster } from '../types'
import {
  CARD_PRS_SCHEMA, LOOSE_PRS_SCHEMA, MAX_LINK, MAX_ROSTER_BYTES, MAX_TEXT, OLD_IDLE, PR_NUMBER, PR_STATES, REPO_ANY,
  STATUSES, TODO_LINK_ANY, checkRoster, oneLine, placeRoster, serialize, stampSince,
// @ts-ignore TS5097: Node needs the extension.
} from '../roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import { TODO_WAIT_NEXT, TODO_WAIT_RULE, changedTodos, openWaitIds, todosHaveOpenWaits } from '../decisions.ts'
// @ts-ignore TS5097: Node needs the extension.
import { memberOf } from '../dispatch.ts'
// @ts-ignore TS5097: Node needs the extension.
import { settleTicks } from '../view.ts'
// @ts-ignore TS5097: Node needs the extension.
import { onLeadMembers, tally } from '../reminder.ts'
// @ts-ignore TS5097: Node needs the extension.
import { shared } from './state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { movesOf, prunePutAway, pruneWaitDismissed } from './cards.ts'
// @ts-ignore TS5097: Node needs the extension.
import { statPath, where } from './host.ts'
// @ts-ignore TS5097: Node needs the extension.
import { members } from './reads.ts'
// @ts-ignore TS5097: Node needs the extension.
import { AGAIN_NEXT, ENVELOPE, OWNER_NEXT, RULES_NEXT, SUBAGENT_NEXT, field, landed } from './words.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { Progress } from './words.ts'
// @ts-ignore TS5097: Node needs the extension.
import { logTurn, readOwnLog } from './log.ts'
// @ts-ignore TS5097: Node needs the extension.
import { levelState } from './level-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { ensureLevelPoll, levelTurn } from './level.ts'
// @ts-ignore TS5097: Node needs the extension.
import { leads } from '../register.tsx'

const files = atom({ plugin: 'grimoire', key: 'files' } as const, { current: '', previous: '' })
const roster = atom({ plugin: 'grimoire', key: 'roster' } as const, { cards: [], todos: [] })
const rosterError = atom({ plugin: 'grimoire', key: 'rosterError' } as const, '')
const doneTodos = atom({ plugin: 'grimoire', key: 'doneTodos' } as const, [])
const ticking = atom({ plugin: 'grimoire', key: 'ticking' } as const, [])

// Resolves the to-do ids of the roster it loaded, or undefined when it loaded
// none: no file named, no file, or a file that failed its check. The file is
// read only where the path rule allows it.
export async function loadRoster($: EngineInterface): Promise<string[] | undefined> {
  const at = await where($)
  if ('error' in at) {
    shared.loadedCards = []
    await update($, rosterError, () => at.error)
    await update($, roster, () => ({ cards: [], todos: [] }))
    return undefined
  }
  // After a clear or a resume the session id changes, and so does the file:
  // keep the new one and the one before it. Nothing draws them since #339.
  await update($, files, f =>
    f.current === at.file ? f : { current: at.file, previous: f.current },
  )
  try {
    const placed = await placeRoster(at.config, at.plugin, at.id, (path: string) => statPath($, path))
    if ('refused' in placed) throw new Error(placed.refused)
    if (placed.existing === undefined) {
      shared.loadedCards = []
      await update($, roster, () => ({ cards: [], todos: [] }))
      await update($, rosterError, () => '')
      return undefined
    }
    if (placed.existing.size > MAX_ROSTER_BYTES) throw new Error(`the roster is over ${MAX_ROSTER_BYTES} bytes`)
    const checked = checkRoster(String(await $.fs.read(placed.file)))
    if ('error' in checked) throw new Error(checked.error)
    const value: Roster = checked.value
    shared.loadedCards = value.cards
    await update($, roster, () => value)
    await update($, rosterError, () => '')
    return value.todos.map(t => t.id)
  } catch (err) {
    await update($, rosterError, () => `Roster not shown: ${oneLine(String(err instanceof Error ? err.message : err), 200)}`)
    return undefined
  }
}

// After each roster load: move the ticks past their grace period to done, and
// drop a tick whose to-do left the roster. The rules are in view.ts; a load
// that read no roster changes no tick.
export async function sweepTodos($: EngineInterface, todoIds: string[] | undefined) {
  try {
    await settleTicks(
      fn => update($, ticking, fn),
      fn => update($, doneTodos, fn),
      await $.clock.now(),
      todoIds,
    )
  } catch {
    // The next roster tick sweeps again.
  }
}

// --- set_roster ---------------------------------------------------------------
//
// The tool the head chef keeps the roster with. A file write of its own into
// the plugin's data folder asks the owner every time, in every mode, because
// Claude Code protects that folder; this tool writes the same file with no
// prompt. So it is guarded here instead: it is offered only once the owner
// opens the pane, writes only while the engine lists the pane open, refuses a
// subagent's call, a deny verdict and an owner's ask rule, takes only a roster
// that passes the shared check and cap, writes only the one file the path rule
// in roster.ts allows, and never names a path from its input.

// `claude plugin validate` names a tool by the text it finds in the file that offers it.
// Also in ../register.tsx, whose notes name the tool.
const TOOL = 'set_roster'
const TOOL_NAME = 'mcp__grimoire__set_roster'

const DESCRIPTION =
  "Keeps the Brigade pane's roster for this lead session. Pass the whole roster every time, every card and every to-do; it replaces the last one. Both lists are required; two empty lists are an empty roster. A pull request that no session works on, such as a release or Dependabot one, goes in the roster's own `prs`, up to 20, each `{ repo, pr }` with both required, never on a card made up for it. Like the other lists, `prs` is replaced by each call, and a call without it empties it. A card may carry its session's pull request: `pr` (its number as text, 1 to 7 digits) and `prState` (`open`, `draft`, `merged` or `closed`, the last state known), and, when that pull request is in another repository than this session's working folder, `repo`, as `owner/name` on GitHub or `host/path` on another host, such as `gitlab.com/group/name`. Several pull requests go in the card's own `prs` instead, up to 3, each `{ pr, prState, repo }` with only `pr` required; an item with no `repo` takes the card's, and a card carries `pr` and `prState` or `prs`, never both. An idle card whose session's last report waits on you (a document to read, a question, ready to close) carries `waitsOnLead: true`: each of your turns then starts with a note naming it, until you message it or send a roster without the mark. A to-do is one short line; it may carry `session` (a card's title, for its Open), `link` (an issue or pull request on github.com, as `https://github.com/owner/name/issues/N` or `.../pull/N`, or one comment on it, with `#issuecomment-C` added; on a pull request also `#pullrequestreview-C` or `#discussion_rC`; or a tracker identifier such as a Linear key, or any other `https:` link), or both. At Turbo a new or changed to-do needs the id `w<n>` of an open waiting entry in your own decision log: log the wait first, never in parallel with this call. Send no `since`: the pane stamps how long each card has been in its status from its own clock. It works with the Brigade pane open or closed. A refusal names the rule that failed."

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['cards', 'todos'],
  properties: {
    cards: {
      type: 'array',
      maxItems: 50,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'status'],
        properties: {
          title: field(80),
          work: field(MAX_TEXT),
          settings: field(MAX_TEXT),
          status: { type: 'string', enum: [...STATUSES, OLD_IDLE], description: `\`${OLD_IDLE}\` is an older word for \`idle\`: it is read as \`idle\`.` },
          desktopId: field(100),
          bgId: field(100),
          url: field(100),
          pr: { type: 'string', pattern: PR_NUMBER.source },
          prState: { type: 'string', enum: [...PR_STATES] },
          repo: REPO_ANY,
          prs: CARD_PRS_SCHEMA,
          waitsOnLead: { type: 'boolean' },
        },
      },
    },
    todos: {
      type: 'array',
      maxItems: 50,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'text'],
        properties: { id: field(40), text: field(MAX_TEXT), session: field(80), link: { type: 'string', maxLength: MAX_LINK, pattern: TODO_LINK_ANY } },
      },
    },
    prs: LOOSE_PRS_SCHEMA,
  },
}

const refuse = (rule: string, next: string) => ({ deny: `set_roster refused: ${rule}. The roster file is unchanged.\nNEXT: ${next}` })
const SHAPE_NEXT = 'Call again with the roster changed to keep that rule.'
const STOP_KEEPING = 'Stop keeping the roster, since it may now differ from what you hold, and tell the owner.'
// Once the write has started, a failure cannot say the file is unchanged.
const failedAfterWrite = (why: string) => ({
  deny: `set_roster failed after the write began: ${why}. The roster may or may not have been kept.\nNEXT: ${STOP_KEEPING}`,
})

// Writes run one after another, so two calls in one turn cannot interleave
// their checks and writes. A call whose dispatch was abandoned while it
// waited, because it ran out of time or the owner interrupted it, writes
// nothing when its turn comes. A write that never returns holds the queue
// until the module reloads; R6 names it.
let writing: Promise<unknown> = Promise.resolve()
function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
  const run = writing.then(work, work)
  writing = run.catch(() => undefined)
  return run
}

async function setRoster($: EngineInterface, e: Record<string, unknown>, signal: AbortSignal, progress: Progress) {
  if (e.agentId !== undefined) return refuse("subagent: only the lead session's own turns keep the roster", SUBAGENT_NEXT)

  // Own entries copied into a fresh object, so no key reaches a prototype.
  const input = Object.fromEntries(Object.entries(e).filter(([k]) => !ENVELOPE.includes(k)))

  const verdict = await $.tool.check({ tool: TOOL_NAME, input })
  if (verdict.decision === 'deny') return refuse(`deny verdict: ${oneLine(verdict.reason ?? 'a rule denies this tool', 200)}`, RULES_NEXT)
  if (verdict.decision === 'ask' && verdict.rule !== undefined) {
    return refuse(`ask rule: the owner's rule ${oneLine(verdict.rule, 120)} covers this tool`, RULES_NEXT)
  }
  // An organisation's ceiling below allow: the tool may never run unasked.
  if (verdict.ceiling !== undefined && verdict.ceiling !== 'allow') return refuse(`organisation ceiling: ${verdict.ceiling}`, RULES_NEXT)

  for (const k of ['cards', 'todos']) {
    if (!Object.hasOwn(input, k)) return refuse(`malformed input: "${k}" is missing`, 'Call again with both lists, cards and todos, empty if need be.')
  }
  const checked = checkRoster(JSON.stringify(input), true, 'tool')
  if ('error' in checked) return refuse(`shape: ${checked.error}`, SHAPE_NEXT)
  leads($)
  const at = await where($)
  if ('error' in at) return refuse(`path: ${at.error}`, OWNER_NEXT)

  return oneAtATime(async () => {
    if (signal.aborted) return refuse('abandoned: the call ran out of time or was interrupted before its turn', 'Call again.')
    const placed = await placeRoster(at.config, at.plugin, at.id, (path: string) => statPath($, path))
    if ('refused' in placed) return refuse(placed.refused, OWNER_NEXT)
    // A file already there is overwritten only if it is a roster, both lists
    // and all. What it holds otherwise is never echoed. Its cards are the
    // ages' source.
    let previous: Roster | undefined
    if (placed.existing !== undefined) {
      const was = placed.existing.size <= MAX_ROSTER_BYTES ? checkRoster(String(await $.fs.read(placed.file)), true) : undefined
      if (was === undefined || 'error' in was) {
        return refuse(`not a roster: ${placed.file} holds something other than a roster, so it is not overwritten`, 'Ask the owner to delete that file, then call again.')
      }
      previous = was.value
    }
    // At level 3 a new or changed to-do starts from an open waiting entry in this
    // session's own log (618). The lock order is fixed: this roster queue, then
    // the log queue, then the level lock, as logDecision takes them. The level
    // is read at every level; the log only at level 3, and only for such a to-do.
    await ensureLevelPoll($)
    const allowed = await logTurn(async () => {
      const state = await levelTurn(() => levelState($, at.id))
      if (state.level !== 3) return true
      const changed = changedTodos(previous?.todos, checked.value.todos)
      if (changed.length === 0) return true
      return todosHaveOpenWaits(changed, openWaitIds(await readOwnLog($, at)))
    })
    if (!allowed) return refuse(TODO_WAIT_RULE, TODO_WAIT_NEXT)
    // The ages: stamped here, in the queue, from the file just read and the
    // engine clock, so two calls in one turn stamp in order. The model sent no
    // time; the tool's check refused one.
    const stamped = stampSince(previous, checked.value.cards, await $.clock.now())
    if ('error' in stamped) return refuse(stamped.error, SHAPE_NEXT)
    const value: Roster = { ...checked.value, cards: stamped.value }
    const text = serialize(value)
    if ('error' in text) return refuse(`size: ${text.error}`, 'Call again with fewer or shorter cards and to-dos.')
    const again = checkRoster(text.value, true, 'file')
    if ('error' in again) return refuse(`shape: ${again.error}`, SHAPE_NEXT)
    if (signal.aborted) return refuse('abandoned: the call ran out of time or was interrupted before its write', 'Call again.')
    progress.written = true
    await $.fs.write(placed.file, text.value)
    // Only now does the pane change: it redraws at once, and the 5 s poll
    // stays the reader for changes made elsewhere.
    // Each waiting card's member id, from the records the pane's last poll read, else the one its bgId holds (GRIM-298).
    const writtenAt = await $.clock.now()
    shared.onLead = { sid: at.id, members: onLeadMembers(value.cards, c => memberOf(c, members, writtenAt)?.id ?? c.bgId) }
    await update($, roster, () => value)
    await update($, rosterError, () => '')
    pruneWaitDismissed(value.cards, await movesOf($))
    await prunePutAway($, value.cards)
    const loose = value.prs === undefined ? '' : `, ${value.prs.length} pull request(s) with no session`
    return { result: `Roster kept: ${value.cards.length} card(s), ${value.todos.length} to-do(s)${loose}.` }
  })
}

// The refusal set_roster answers when its hook throws past its own catch or runs
// out of time.
const ROSTER_CAUGHT = {
  deny: 'set_roster refused: error: the tool failed or ran out of time. The roster may or may not have been kept.\nNEXT: Stop keeping the roster, since it may now differ from what you hold, and tell the owner.',
}

// Offers set_roster to this session.
export async function offerRosterTool($: EngineInterface) {
  await $.tool.register({ name: TOOL, description: DESCRIPTION, inputSchema: SCHEMA })
}

export function registerRosterTool(on: Parameters<Register>[0]) {
  // The tool, answered here and nowhere beneath: every path returns its own
  // answer. A throw inside becomes a refusal in code, and the engine's .catch
  // answers for a throw, an overrun or a wrong shape the code did not catch.
  on('tool.call', { tool: TOOL_NAME }, async ($, e, next) => {
    const progress: Progress = { written: false }
    try {
      const r = await setRoster($, e as unknown as Record<string, unknown>, next.signal, progress)
      if (e.agentId === undefined && landed(r)) tally(shared.owedRoster, 'roster')
      return r
    } catch (err) {
      const why = `error: ${oneLine(String(err instanceof Error ? err.message : err), 200)}`
      return progress.written ? failedAfterWrite(why) : refuse(why, AGAIN_NEXT)
    }
  }).catch(() => ({ ...ROSTER_CAUGHT }))
}
