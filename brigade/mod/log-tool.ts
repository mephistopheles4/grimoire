// The lead's log_decision tool: its shape, the call, its hook and its offer, and
// the write to this session's own log. Its description is in ../tool-words.ts.

import { atom, read } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'
// @ts-ignore TS5097: Node needs the extension.
import { rulesAllowTool } from '../roster.ts'
import {
  ASK_TYPES, FULL, MAX_LOG_BYTES, SHAPE_TAIL, STOP_KINDS, appendEntry, archiveMove, checkAsk, checkInput, checkLog,
  emptyLog, logAnswer, mapInput, projectDigest, serializeArchive, serializeLog, withArchive,
// @ts-ignore TS5097: Node needs the extension.
} from '../decisions.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { ArchivePart, DecisionEntry, Level, MarkState, Unpaired } from '../decisions.ts'
// @ts-ignore TS5097: Node needs the extension.
import { tally } from '../reminder.ts'
// @ts-ignore TS5097: Node needs the extension.
import { shared } from './state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { where } from './host.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { Where } from './host.ts'
// @ts-ignore TS5097: Node needs the extension.
import { drawAnew } from './lead-view.ts'
import {
  AGAIN_NEXT, ENVELOPE, OFFER_NEXT, OFFER_RULE, OWNER_NEXT, RULES_NEXT, RULES_RULE, SUBAGENT_NEXT, field, landed,
// @ts-ignore TS5097: Node needs the extension.
} from './words.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { Progress } from './words.ts'
// @ts-ignore TS5097: Node needs the extension.
import { LOG_DESCRIPTION } from '../tool-words.ts'
// @ts-ignore TS5097: Node needs the extension.
import { allReadMarks, heldKey, logTurn, ownParts, placeKind, readKind } from './log.ts'
// @ts-ignore TS5097: Node needs the extension.
import { levelState, levelWords } from './level-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { ensureLevelPoll, levelTurn, offered } from './level.ts'
// @ts-ignore TS5097: Node needs the extension.
import { leads } from '../register.tsx'

const started = atom({ plugin: 'grimoire', key: 'start' } as const, { sessionId: '', transcript: '' })

// --- log_decision (spec 402, S5.3) ----------------------------------------------
//
// The tool a lead logs each decision with, before it acts on it. Like
// set_roster it writes with no permission prompt, so it is guarded here: it
// is offered where set_roster is, works only once this module has offered it
// since its last reload, pane shown or not, refuses a subagent's call and every verdict
// set_roster refuses, takes only an entry that passes the shared check, and
// writes only this session's own log, through the log's queue. The mod stamps
// the entry's id, time and level, the level read_autonomy would answer. Every
// refusal is fixed words naming the rule: no path, verdict reason or engine
// message.

const LOG_TOOL = 'log_decision'
const LOG_TOOL_NAME = 'mcp__grimoire__log_decision'

const LOG_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['source', 'work', 'question', 'options', 'pick', 'why', 'undo'],
  properties: {
    source: { type: 'string', enum: ['lead', 'relayed'] },
    waiting: { type: 'boolean' },
    work: field(300),
    question: field(1000),
    options: { type: 'array', minItems: 1, maxItems: 6, items: field(300) },
    pick: field(300),
    why: field(1000),
    undo: field(300),
    revisit: field(300),
    answers: { type: 'string', pattern: '^[1-9][0-9]{0,15}$' },
    flag: field(300),
    ask: { type: 'string', enum: [...ASK_TYPES] },
    stop: { type: 'string', enum: [...STOP_KINDS] },
  },
}

const refuseLog = (rule: string, next: string) => ({ deny: `log_decision refused: ${rule}. The decision log is unchanged.\nNEXT: Act at Manual. ${next}` })
const failedAfterLog = () => ({
  deny: 'log_decision failed after the write began. The log may or may not hold the entry.\nNEXT: Act at Manual, and tell the owner.',
})

async function logDecision($: EngineInterface, e: Record<string, unknown>, signal: AbortSignal, progress: Progress) {
  if (e.agentId !== undefined) return refuseLog("subagent: only the lead session's own turns log decisions", SUBAGENT_NEXT)
  if (!(await offered($))) return refuseLog(OFFER_RULE, OFFER_NEXT)
  await ensureLevelPoll($)
  const input = Object.fromEntries(Object.entries(e).filter(([k]) => !ENVELOPE.includes(k)))
  if (!rulesAllowTool(await $.tool.check({ tool: LOG_TOOL_NAME, input }))) {
    return refuseLog(RULES_RULE, RULES_NEXT)
  }
  leads($)
  // The call is a record of what the lead decided: map it, and refuse only a field over its limit (issue 630).
  // What the mapping changed is noted, for the answer to say.
  const notes: string[] = []
  const mapped = mapInput(input, notes)
  const checked = checkInput(mapped)
  if ('error' in checked) return { deny: `log_decision refused: ${checked.error}. ${SHAPE_TAIL}` }
  const at = await where($)
  if ('error' in at) return refuseLog('path: no decision log file can be named', OWNER_NEXT)

  return logTurn(async () => {
    if (signal.aborted) return refuseLog('abandoned: the call ran out of time or was interrupted before its turn', 'Log it again.')
    if (!(await offered($))) return refuseLog(OFFER_RULE, OFFER_NEXT)
    // The level stamped is the one read_autonomy would answer now.
    const state = await levelTurn(() => levelState($, at.id))
    // The gate on waits (618): ask and stop are judged here alone and stored nowhere.
    const asked = checkAsk(mapped, state.level)
    if (asked !== undefined) return { deny: `log_decision refused: wait: the entry's ask, stop or question does not pass the gate on waits. The decision log is unchanged.\nNEXT: ${asked}` }
    const r = await appendToLog($, at, checked.value, { level: state.level, fixed: false, signal, progress })
    if ('refused' in r) return refuseLog(r.refused, OWNER_NEXT)
    const base = `Logged decision ${r.entry.id} at ${new Date(r.entry.at).toISOString()}, at ${levelWords(state)}.`
    return { result: logAnswer(base, notes, r) }
  })
}

// One entry appended to this session's own log, inside the log's queue: the
// tool's entry, or with `fixed` the pane's own Owner, Pane or alarm entry,
// which skips the entry cap but never the byte cap: past it, the marks are
// scanned and read entries drop, as for the tool's entry (#497). A
// refusal is fixed words for log_decision to answer with.
type Appended = ({ entry: DecisionEntry } & Unpaired) | { refused: string }
type AppendRun = { level: Level; fixed: boolean; signal?: AbortSignal; progress?: Progress }
export async function appendToLog($: EngineInterface, at: Where, raw: unknown, o: AppendRun): Promise<Appended> {
  const placed = await placeKind($, at, 'decisions', at.id)
  if ('refused' in placed) return { refused: 'path: the decision log path failed its check' }
  // A file already there is overwritten only if it is a decision log. What
  // it holds otherwise is never echoed.
  let log = emptyLog(projectDigest(await read($, started), at.id))
  if (placed.existing !== undefined) {
    const was = placed.existing.size <= MAX_LOG_BYTES ? checkLog(String(await $.fs.read(placed.file))) : undefined
    if (was === undefined || 'error' in was) {
      return { refused: "not a decision log: the file at the decision log's place holds something else, so it is not overwritten. Ask the owner to look at the plugin's data folder" }
    }
    log = was.value
  }
  const now = await $.clock.now()
  // The marks are read only when the log is full and an entry must drop or
  // move, so a read entry drops and is never archived (brigade-panel C9).
  const opts = { at: now, level: o.level, read: new Map<string, MarkState>(), sid: at.id, fixed: o.fixed }
  let r = appendEntry(log, raw, opts)
  if (('error' in r && r.error === FULL) || ('value' in r && r.value.moved.length > 0)) {
    opts.read = await allReadMarks($, at, now)
    r = appendEntry(log, raw, opts)
  }
  // Any other error is one the lead cannot fix by sending the call again, such as the clock's.
  if ('error' in r) return { refused: r.error }
  const text = serializeLog(r.value.log)
  if ('error' in text) return { refused: FULL }
  // What moved goes to the archive's newest part, or a new one.
  const parts = new Map(shared.tabRead.logs.filter(l => l.sid === at.id && l.part !== undefined).map(l => [l.part!, l]))
  const writes: { n: number; part: ArchivePart }[] = []
  if (r.value.moved.length > 0) {
    const p = await ownParts($, at)
    if (p.refused) return { refused: 'path: the decision archive path failed its check' }
    const last = p.found.at(-1)
    let newest: ArchivePart | undefined
    if (last !== undefined && last.part === p.last) {
      const got = await readKind($, at, 'archive', at.id, last.part)
      if (got.value?.kind === 'archive') newest = got.value
    }
    const w = archiveMove(newest, r.value.moved, { next: r.value.log.next, project: r.value.log.project, read: opts.read, sid: at.id })
    if (w.newest !== undefined) writes.push({ n: p.last, part: w.newest })
    if (w.added !== undefined) writes.push({ n: p.last + 1, part: w.added })
  }
  const texts = writes.map(({ part }) => serializeArchive(part))
  if (texts.some(t => 'error' in t)) return { refused: FULL }
  if (o.signal?.aborted === true) return { refused: 'abandoned: the call ran out of time or was interrupted before its write' }
  if (o.progress !== undefined) o.progress.written = true
  // The archive first, then the log: a failure between leaves a copy, never a loss.
  for (const [i, { n, part }] of writes.entries()) {
    const placed = await placeKind($, at, 'archive', at.id, n)
    if ('refused' in placed) throw new Error('The archive part could not be placed.')
    await $.fs.write(placed.file, (texts[i] as { value: string }).value)
    shared.held.delete(heldKey('archive', at.id, n))
    parts.set(n, { sid: at.id, writer: '', log: { ...part, kind: 'decisions' }, part: n })
  }
  await $.fs.write(placed.file, text.value)
  // The tab shows the entry at once; the next read finds the file again.
  shared.held.delete(`decisions ${at.id}`)
  const kept = [...parts.values()].map(l => ({ n: l.part!, part: { ...l.log, kind: 'archive' as const } }))
  shared.tabRead = { ...shared.tabRead, logs: [...shared.tabRead.logs.filter(l => l.sid !== at.id), ...withArchive(at.id, '', r.value.log, kept)] }
  void drawAnew($).catch(() => undefined)
  const { log: _, ...appended } = r.value
  return appended
}
// The refusal log_decision answers when its hook throws past its own catch or runs
// out of time.
const LOG_CAUGHT = {
  deny: 'log_decision refused: error: the tool failed or ran out of time. The log may or may not hold the entry.\nNEXT: Act at Manual, and tell the owner.',
}

// Offers log_decision to this session.
export async function offerLogTool($: EngineInterface) {
  await $.tool.register({ name: LOG_TOOL, description: LOG_DESCRIPTION, inputSchema: LOG_SCHEMA })
}

export function registerLogTool(on: Parameters<Register>[0]) {
  // log_decision, answered here and nowhere beneath, as set_roster is. A throw
  // becomes a refusal with no engine message.
  on('tool.call', { tool: LOG_TOOL_NAME }, async ($, e, next) => {
    const progress: Progress = { written: false }
    try {
      const r = await logDecision($, e as unknown as Record<string, unknown>, next.signal, progress)
      if (e.agentId === undefined && landed(r)) tally(shared.owedRoster, 'decision')
      return r
    } catch {
      return progress.written ? failedAfterLog() : refuseLog('error: the tool failed', AGAIN_NEXT)
    }
  }).catch(() => ({ ...LOG_CAUGHT }))
}
