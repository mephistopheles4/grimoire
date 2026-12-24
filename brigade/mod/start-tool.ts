// The lead's start_background_session tool: its shape, the call, its hook and its
// offer. Its rules are in ../start.ts.

import { atom, read } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'
// @ts-ignore TS5097: Node needs the extension.
import { rulesAllowTool } from '../roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import { NOT_CONNECTED } from '../service-client.ts'
// @ts-ignore TS5097: Node needs the extension.
import { leadIdAnswer } from '../start-run.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { EngineInput } from '../start-run.ts'
// @ts-ignore TS5097: Node needs the extension.
import { DESCRIPTION as START_DESCRIPTION, checkInputs, mayHaveStarted } from '../start.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { StartRequest } from '../start.ts'
// @ts-ignore TS5097: Node needs the extension.
import { ENVELOPE as STOP_ENVELOPE } from '../stop.ts'
// @ts-ignore TS5097: Node needs the extension.
import { readSessions } from '../view.ts'
// @ts-ignore TS5097: Node needs the extension.
import { tally } from '../reminder.ts'
// @ts-ignore TS5097: Node needs the extension.
import { shared } from './state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { hostTold, sessionIo, where } from './host.ts'
// @ts-ignore TS5097: Node needs the extension.
import { offered } from './level.ts'
// @ts-ignore TS5097: Node needs the extension.
import { AGAIN_NEXT, OFFER_NEXT, OFFER_RULE, RULES_NEXT, RULES_RULE, SUBAGENT_NEXT, field } from './words.ts'
// @ts-ignore TS5097: Node needs the extension.
import { askService } from './service.ts'
// @ts-ignore TS5097: Node needs the extension.
import { leads } from '../register.tsx'

const roster = atom({ plugin: 'grimoire', key: 'roster' } as const, { cards: [], todos: [] })

// --- the start tool (issue 543; spec rev 4; issue 579) -------------------------------
//
// brigade/start.ts holds the rules; this is the wiring. The tool starts one
// Claude Code member through the Brigade service, in a main checkout of the
// repository, which the service checks (docs/spec/brigade-service/03-modules.md).
// It writes no file, no store key and no card: the lead writes the card
// with set_roster. Starts take their guards and send their call one at a time,
// through a queue of their own, so the names one tried are known to the next; the
// service's answer, its install included, holds neither the queue nor a roster write.

export const START_TOOL = 'start_background_session'
export const START_NAME = 'mcp__grimoire__start_background_session'
export const START_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'repository', 'folder'],
  properties: {
    name: field(64),
    repository: field(201),
    issue: field(300),
    model: field(64),
    effort: field(6),
    stage: field(8),
    tier: field(32),
    folder: field(1000),
    note: field(200),
  },
}
export const START_CAUGHT = {
  deny: "start_background_session refused: error: the tool failed or ran out of time. It may or may not have started.\nNEXT: Look for it in the Brigade service's status, tell the owner, and retry nothing.",
}
export const refuseStart = (rule: string, next: string) => ({
  deny: `start_background_session refused: ${rule}${rule.endsWith('Nothing was started.') ? '' : '. Nothing was started.'}\nNEXT: ${next}`,
})

/** Whether a start reached its call of the service, and with which name, which passed its rule. */
export type StartProgress = { ran: boolean; name?: string }

// The names this load tried to start, lower case. Module memory only: nothing
// else is kept, and a reload starts it over.
const attempted = new Set<string>()
let starting: Promise<unknown> = Promise.resolve()
function startTurn<T>(work: () => Promise<T>): Promise<T> {
  const run = starting.then(work, work)
  starting = run.catch(() => undefined)
  return run
}
// The start. Every refusal is fixed words; nothing of a run is shown.
export async function startBackground($: EngineInterface, e: Record<string, unknown>, signal: AbortSignal, progress: StartProgress) {
  if (e.agentId !== undefined) return refuseStart("subagent: only the lead session's own turns start a session", SUBAGENT_NEXT)
  const input = Object.fromEntries(Object.entries(e).filter(([k]) => !STOP_ENVELOPE.includes(k)))
  // Each guard below runs in the start's own turn, when its run is next, so a deny rule or a closed
  // pane that comes while a start waits behind another one stops it.
  const done = await startTurn(async () => {
    if (signal.aborted) return refuseStart('abandoned: the call ran out of time or was interrupted before its turn', 'Call again.')
    if (!rulesAllowTool(await $.tool.check({ tool: START_NAME, input }))) return refuseStart(RULES_RULE, RULES_NEXT)
    if (!(await offered($))) return refuseStart(OFFER_RULE, OFFER_NEXT)
    leads($)
    const checked = checkInputs(input)
    if ('why' in checked) return refuseStart(checked.why, 'Call again with that input changed to keep the rule.')
    // The member's lead is this session, by the Brigade id the service gives it, never by an app's title (brigade-panel C47).
    const leadId = await askLeadId($)
    if (typeof leadId === 'object') return refuseStart(NOT_CONNECTED.refused, NOT_CONNECTED.next)
    if (leadId === undefined) return refuseStart("lead: the Brigade service gave this session's lead id no answer", 'Call again; if it is refused again, tell the owner.')
    const at = await where($)
    const sessions = 'error' in at ? undefined : await readSessions(at.config, sessionIo($))
    return startRun($, checked.value, leadId, 'error' in at ? '' : at.config, sessions, progress)
  })
  // The queue moves on once the call is sent; the answer is waited for here.
  return 'answered' in done ? await done.answered : done
}

// The service checks the folder and its origin, the program, the name against the worktrees, the branches, its live
// members and the cards, sessions and tries sent here, then
// fetches and starts the member (brigade-service C12 and C14).
async function startRun($: EngineInterface, i: StartRequest, leadId: string, config: string, sessions: Awaited<ReturnType<typeof readSessions>>, progress: StartProgress) {
  const { cards } = await read($, roster)
  // The lead's id rides in the engine facts, which only the mod sends; no input holds it.
  const { lead: _none, ...inputs } = i
  const engine: EngineInput = {
    config,
    session: await $.session.id(),
    leadId,
    titles: cards.map(c => c.title),
    sessionNames: sessions?.rows.map(r => r.name) ?? [],
    tried: [...attempted],
    isComplete: sessions !== undefined && sessions.complete && !sessions.fileGone,
  }
  // Nothing is asked of the service while the host can't be told (`hostTold`, host.ts).
  if (!(await hostTold($))) return refuseStart('host: the host could not be told, so no program is looked up', AGAIN_NEXT)
  // Held against a second try before the call, whatever comes of it but a refusal.
  const name = i.name.toLowerCase()
  const isNew = !attempted.has(name)
  attempted.add(name)
  progress.ran = true
  progress.name = i.name
  // A call that throws reached no answer either.
  const answered = askService($, 'start', { ...inputs, harness: 'claude-code', engine })
    .catch(() => undefined)
    .then(answer => {
      // The service ended, failed or was cut off before it answered.
      if (answer === undefined) return { result: mayHaveStarted('service', i.name) }
      if ('result' in answer) return answer
      if (isNew) attempted.delete(name)
      progress.ran = false
      return refuseStart(answer.refused, answer.next ?? 'Call again with that changed, or tell the owner.')
    })
  return { answered }
}

/** This session's Brigade lead id, asked of the service at each start, since `join_as_lead` can change it (brigade-service C48).
 *  The mod's calls share the lead's connection, so the service answers the lead's own id. Undefined when
 *  it gives none: an older service, or a failure. */
async function askLeadId($: EngineInterface): Promise<string | typeof NOT_CONNECTED | undefined> {
  try {
    const server = await $.mcp.connect('brigade').catch(() => undefined)
    if (server === undefined || !server.isConnected) return NOT_CONNECTED
    return leadIdAnswer(await $.mcp.call(server.server, 'status', { engine: { lead: true } }))
  } catch {
    return undefined
  }
}

// The folder list's old key (issue 579): the start never reads it. It is deleted once, only
// when present, so a load with no key writes nothing; a throw leaves it where it was.
// A later version can remove this line once the owner's installs have run it.
export async function clearOldFolders($: EngineInterface): Promise<void> {
  try {
    if ((await $.store.get('startFolders')) !== undefined) await $.store.delete('startFolders')
  } catch {
    // The key stays; nothing reads it.
  }
}

// Offers start_background_session to this session.
export async function offerStartTool($: EngineInterface) {
  await $.tool.register({ name: START_TOOL, description: START_DESCRIPTION, inputSchema: START_SCHEMA })
}

export function registerStartTool(on: Parameters<Register>[0]) {
  // start_background_session, answered here and nowhere beneath. A start that reached
  // its run leaves the roster owing a card, as a send does.
  on('tool.call', { tool: START_NAME }, async ($, e, next) => {
    const progress: StartProgress = { ran: false }
    try {
      const r = await startBackground($, e as unknown as Record<string, unknown>, next.signal, progress)
      if (e.agentId === undefined && progress.ran) tally(shared.owedRoster, 'start')
      return r
    } catch {
      if (e.agentId === undefined && progress.ran) tally(shared.owedRoster, 'start')
      return progress.ran ? { result: mayHaveStarted('tool', progress.name ?? '') } : refuseStart('error: the tool failed', AGAIN_NEXT)
    }
  }).catch(() => ({ ...START_CAUGHT }))
}
