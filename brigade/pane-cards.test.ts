// The mod's cards: their context trend, usage, pull request chips, menus and to-do links.
// Its helpers, and how the tests stand in for the engine, are in set-roster-kit.ts.

import type { On } from 'claude-code'
import { expect } from 'claude-code/testing'
import {
  ALL, ALPHA, BETA, answer, brigade, BRIGADE, call, card, CONFIG, decide, FILE, ghPr, otherPr, grouped, namedPane, PR_SAYS, prNotes, PRS, reminderWorld, rosterOffers, SEP, SID, start, submits, turnEnd, UNREACHED, watchedPr, watchWorld, world,
} from './set-roster-kit.ts'
import type { World } from './set-roster-kit.ts'
import { test } from './test-kit.ts'
// --- the usage summary writer (#311) -----------------------------------------
//
// Spec revision 5 on #304, S4 "The writer": every session with the plugin
// keeps its own usage numbers from its `turn.step` hook and writes them,
// numbers only, to brigade/usage/<session id>.json in the plugin's data
// folder, at most every 15 s and at every turn end. No pane, no /brigade and
// no tool is needed. The decisions are view.ts's, under its own tests; these
// drive the hook the way the engine does.

const USAGE_DIR = `${BRIGADE}${SEP}usage`
const USAGE = `${USAGE_DIR}${SEP}${SID}.json`
const SUMMARY_KEYS = ['version', 'at', 'window', 'model', 'burn', 'context', 'lastAt', 'lastTokens', 'cache']
const STEP_USAGE = { input_tokens: 6, cache_creation_input_tokens: 1000, cache_read_input_tokens: 150000, output_tokens: 300, model: 'claude-opus-5-5' }

let stepIndex = 0
// One step through the plugins: every chunk they pass on, and the result.
async function raiseStep($: any, over: Record<string, unknown> = {}) {
  const s = $.turn.step({ turnId: 'turn-1', index: stepIndex++, model: 'claude-opus-5-5', messageCount: 1, ...over })
  const chunks: unknown[] = []
  let x = await s.next()
  while (!x.done) {
    chunks.push(x.value)
    x = await s.next()
  }
  return { chunks, result: x.value }
}
// A session start: the transcript path that names the config folder, and
// the module's start, which reads the engine clock's epoch once.
async function begin($: any, w: World) {
  await start($)
  await $.session.start({ cwd: 'C:\\work' })
  await w.clock.settle()
}
const usageWrites = (w: World) => w.log.filter(l => l.toLowerCase().startsWith(`write ${USAGE_DIR.toLowerCase()}`))
const writerToasts = (w: World) => w.toasts.filter(t => t.includes('usage summary'))

// Holds brigade-panel C39.
test('every session writes its usage summary at the turn end, numbers only', async ($, on) => {
  const w = world(on)
  await begin($, w)
  w.stepUsage = STEP_USAGE
  await raiseStep($)
  await turnEnd($)
  await w.clock.settle()
  const text = w.text(USAGE)
  expect(text).toBeDefined()
  const s = JSON.parse(text ?? '{}')
  expect(Object.keys(s)).toEqual(SUMMARY_KEYS)
  expect(s.model).toBe('opus')
  expect(s.lastTokens).toBe(151006)
  expect(s.context).toEqual([151006])
  expect(s.window).toBe(1000000)
  expect(s.cache).toBe(1)
  // Stamped by the module's clock, set to the engine's epoch: within a
  // second of the mocked engine time, never the machine's own date.
  expect(Math.abs(s.lastAt - w.clock.now())).toBeLessThan(1000)
  expect(text).not.toContain('claude-opus')
  expect(w.open).toBe(false)
  // The lead's tools are offered at the session start (GRIM-346), and nothing reads until one is called.
  expect(w.ghCalls).toEqual([])
  expect(writerToasts(w)).toEqual([])
})

const PLAN = `${BRIGADE}${SEP}plan.json`
const planWrites = (w: World) => w.log.filter(l => l.toLowerCase().startsWith(`write ${PLAN.toLowerCase()}`)).length
const planReading = (percentUsed: number) => ({
  rateLimits: [{ kind: 'five_hour', percentUsed, resetsAt: '2026-12-04T18:00:00Z' }, { kind: 'seven_day', percentUsed: 32, resetsAt: '2026-12-08T09:00:00Z' }, { kind: 'spend_limit', percentUsed: 5 }],
  context: { window: 200000, tokens: 46000 },
  cost: { usd: 7 },
})

// Holds brigade-panel C39.
test('a main-loop turn end writes the account\'s two limits, and only after a new call of the model (GRIM-126)', async ($, on) => {
  const w = world(on)
  await begin($, w)
  w.usage = planReading(18.5)
  await turnEnd($)
  await w.clock.settle()
  expect(w.usageCalls).toBe(0)
  w.stepUsage = STEP_USAGE
  await raiseStep($)
  await turnEnd($, { agentId: 'agent-1' })
  await w.clock.settle()
  expect(planWrites(w)).toBe(0)
  await turnEnd($)
  await w.clock.settle()
  const { at, ...plan } = JSON.parse(w.text(PLAN) ?? '{}')
  expect(plan).toEqual({ version: 1, five_hour: { percent: 18.5, resetsAt: Date.parse('2026-12-04T18:00:00Z') }, seven_day: { percent: 32, resetsAt: Date.parse('2026-12-08T09:00:00Z') } })
  expect(Math.abs(at - w.clock.now())).toBeLessThan(1000)
  expect(w.usageArgs).toEqual([undefined])
  await turnEnd($)
  await w.clock.settle()
  expect(planWrites(w)).toBe(1)
  w.usage = planReading(19)
  await raiseStep($)
  await turnEnd($)
  await w.clock.settle()
  expect(JSON.parse(w.text(PLAN) ?? '{}').five_hour.percent).toBe(19)
})

test('with no limits, or a plan path that fails its check, a turn end writes no plan and says nothing, and the usage summary goes on', async ($, on) => {
  const w = world(on)
  await begin($, w)
  w.stepUsage = STEP_USAGE
  for (const usage of [{ rateLimits: [], context: { window: 200000 } }, 'fail', planReading(20)] as any[]) {
    if (usage !== 'fail' && usage.rateLimits.length > 0) {
      w.dirs(BRIGADE)
      w.put(PLAN, { type: 'dir' } as any)
    }
    w.usage = usage
    await raiseStep($)
    await turnEnd($)
    await w.clock.settle()
  }
  expect(w.usageCalls).toBe(3)
  expect(planWrites(w)).toBe(0)
  expect(w.toasts).toEqual([])
  expect(JSON.parse(w.text(USAGE) ?? '{}').context.length).toBe(3)
})

test('a step with wrong usage values is passed on unchanged, and a turn end with no counted call writes nothing', async ($, on) => {
  const w = world(on)
  await begin($, w)
  const bad = { ...STEP_USAGE, input_tokens: -5, output_tokens: 1.5 }
  // A copy taken before the step: a writer that changed the usage in place
  // would change `bad` too.
  const before = { ...bad }
  w.stepUsage = bad
  const { chunks, result } = await raiseStep($)
  expect(chunks).toEqual([{ kind: 'text', index: 0, text: 'hi' }, { kind: 'stop', stopReason: 'end_turn', usage: before }])
  expect(result).toEqual({ turnId: 'turn-1', index: stepIndex - 1, answer: 'hi', toolUses: [], stopReason: 'end_turn', usage: before })
  w.stepUsage = null
  expect((await raiseStep($)).result.usage).toBe(null)
  await turnEnd($)
  await w.clock.settle()
  expect(w.text(USAGE)).toBeUndefined()
  expect(usageWrites(w)).toEqual([])
})

test('a subagent\'s steps add to the summary\'s burn and leave its context (GRIM-578 C7)', async ($, on) => {
  const w = world(on)
  await begin($, w)
  w.stepUsage = STEP_USAGE
  await raiseStep($, { agentId: 'agent-1' })
  await turnEnd($, { agentId: 'agent-1' })
  await w.clock.settle()
  expect(w.text(USAGE)).toBeUndefined()
  // A main-loop step writes at once; a second inside 15 s is held by the
  // throttle. A subagent's turn end then writes nothing sooner.
  await raiseStep($)
  await w.clock.settle()
  w.stepUsage = { ...STEP_USAGE, input_tokens: 94 }
  await raiseStep($)
  await raiseStep($, { agentId: 'agent-1' })
  await turnEnd($, { agentId: 'agent-1' })
  await w.clock.settle()
  expect(JSON.parse(w.text(USAGE) ?? '{}').context).toEqual([151006])
  // The main loop's own turn end does.
  await turnEnd($)
  await w.clock.settle()
  expect(JSON.parse(w.text(USAGE) ?? '{}').context).toEqual([151006, 151094])
  // The burn holds both main-loop steps and both subagent steps: twice 1,306 and twice 1,394.
  const sum = () => (JSON.parse(w.text(USAGE) ?? '{}').burn as number[]).reduce((a, b) => a + b, 0)
  expect(sum()).toBe(5400)
})

for (const what of ['step', 'turn end'] as const) {
  test(`with only a subagent at work, its ${what} writes the burn once a write is due (GRIM-578 C7)`, async ($, on) => {
    // The engine clock answers only when the test says, with a time a minute ahead: the writer's clock
    // then reads past the throttle from the last write, as when 15 s have passed.
    const held: (() => void)[] = []
    const w = world(((event: string, ...rest: any[]) =>
      (on as any)(event, ...(event === 'clock.now' ? [() => new Promise(done => held.push(() => done({ value: Date.now() + 60000 })))] : rest))) as On)
    await begin($, w)
    w.stepUsage = STEP_USAGE
    const sum = () => (JSON.parse(w.text(USAGE) ?? '{}').burn as number[]).reduce((a, b) => a + b, 0)
    await raiseStep($)
    await w.clock.settle()
    expect(sum()).toBe(1306)
    if (what === 'turn end') await raiseStep($, { agentId: 'agent-1' })
    held.forEach(answer => answer())
    await w.clock.settle()
    if (what === 'step') await raiseStep($, { agentId: 'agent-1' })
    else await turnEnd($, { agentId: 'agent-1' })
    await w.clock.settle()
    expect(usageWrites(w).length).toBe(2)
    expect(JSON.parse(w.text(USAGE) ?? '{}').context).toEqual([151006])
  })
}

test('no step and no turn end waits on an engine call: with the clock, the session id, its usage and the file system never answering, each still returns', async ($, on) => {
  let isSilent = false
  const unanswered = new Set<string>()
  const orSilence = (event: string, answer: (...given: any[]) => any) => (...given: any[]) => {
    if (!isSilent) return answer(...given)
    unanswered.add(event)
    return new Promise<never>(() => {})
  }
  const SILENCED = ['clock.now', 'session.id', 'session.usage', 'fs.stat', 'fs.read', 'fs.write', 'state.get']
  const w = reminderWorld(((event: string, ...rest: any[]) =>
    (on as any)(event, ...(SILENCED.includes(event) ? [orSilence(event, rest[0])] : rest))) as On)
  w.stepUsage = STEP_USAGE
  await begin($, w)
  await brigade($)
  expect((await decide($)).ok).toBe(true)
  // This turn end waits, on the reminder it stores. The engine ends a hook that waits at its budget, and the turn end then returns the same
  // words, so the words cannot tell. The one below starts after this one: if it waited too, the engine would end this one first.
  let store = () => {}
  const waiting = new Promise<void>(begun => {
    w.onAppend = () => {
      begun()
      return new Promise(done => (store = done))
    }
  })
  const held = turnEnd($)
  await waiting
  isSilent = true
  for (let i = 0; i < 40; i++) expect((await raiseStep($)).result.usage).toEqual(STEP_USAGE)
  const first = await Promise.race([held.then(() => 'the one that waits'), turnEnd($).then((r: any) => r.text)])
  expect(first).toBe('done')
  expect([...unanswered]).toContain('session.id')
  store()
  await held
})

test('a plain file at the summary path is overwritten, whatever it holds, with no toast', async ($, on) => {
  const w = world(on)
  await begin($, w)
  w.dirs(USAGE_DIR)
  w.put(USAGE, { type: 'file', data: { text: 'half a wri' } })
  w.stepUsage = STEP_USAGE
  await raiseStep($)
  await turnEnd($)
  await w.clock.settle()
  expect(w.log).not.toContain(`read ${USAGE}`)
  expect(JSON.parse(w.text(USAGE) ?? '{}').context).toBeDefined()
  expect(writerToasts(w)).toEqual([])
})

test('a file where the usage folder should be is refused, stopping the writer with one toast', async ($, on) => {
  const w = world(on)
  await begin($, w)
  w.dirs(BRIGADE)
  w.put(USAGE_DIR, { type: 'file', data: { text: 'x' } })
  w.stepUsage = STEP_USAGE
  for (let round = 0; round < 2; round++) {
    await raiseStep($)
    await turnEnd($)
    await w.clock.settle()
  }
  expect(usageWrites(w)).toEqual([])
  expect(writerToasts(w).length).toBe(1)
  expect(writerToasts(w)[0]).toContain('the summary path failed its check')
  expect(writerToasts(w)[0]).not.toContain('is not a folder')
  expect(writerToasts(w)[0]).not.toContain(CONFIG)
})

test('a summary file already there is overwritten with the newer numbers', async ($, on) => {
  const w = world(on)
  await begin($, w)
  w.stepUsage = STEP_USAGE
  await raiseStep($)
  await turnEnd($)
  await w.clock.settle()
  w.stepUsage = { ...STEP_USAGE, input_tokens: 94 }
  await raiseStep($)
  await turnEnd($)
  await w.clock.settle()
  const s = JSON.parse(w.text(USAGE) ?? '{}')
  expect(s.context).toEqual([151006, 151094])
  expect(writerToasts(w)).toEqual([])
})

test('after a clear the series starts over under the new session id, and the old file is left behind', async ($, on) => {
  const w = world(on)
  await begin($, w)
  w.stepUsage = STEP_USAGE
  await raiseStep($)
  await turnEnd($)
  await w.clock.settle()
  const NEW = '99999999-8888-7777-6666-555555555555'
  w.sid = NEW
  await $.classic.SessionStart({ source: 'clear', session_id: NEW, transcript_path: `${CONFIG}${SEP}projects${SEP}C--work${SEP}${NEW}.jsonl` })
  w.stepUsage = { ...STEP_USAGE, input_tokens: 2 }
  await raiseStep($)
  await turnEnd($)
  await w.clock.settle()
  expect(JSON.parse(w.text(USAGE) ?? '{}').context).toEqual([151006])
  expect(JSON.parse(w.text(`${USAGE_DIR}${SEP}${NEW}.json`) ?? '{}').context).toEqual([151002])
})

test('an aborted turn\'s end writes the newest numbers too', async ($, on) => {
  const w = world(on)
  await begin($, w)
  w.stepUsage = STEP_USAGE
  // The first counted step writes at once; the second, inside 15 s, waits.
  await raiseStep($)
  await w.clock.settle()
  w.stepUsage = { ...STEP_USAGE, input_tokens: 94 }
  await raiseStep($)
  await w.clock.settle()
  expect(JSON.parse(w.text(USAGE) ?? '{}').context).toEqual([151006])
  await turnEnd($, { isAborted: true, reason: 'aborted' })
  await w.clock.settle()
  expect(JSON.parse(w.text(USAGE) ?? '{}').context).toEqual([151006, 151094])
})

test('after a module reload, a clear still starts the series over: the module load names the session id', async ($, on) => {
  const w = world(on)
  // A reload: the module starts with no record of this session's start, and
  // its own load names the id.
  await ($ as any).session.start({ cwd: 'C:\\work' })
  await w.clock.settle()
  w.stepUsage = STEP_USAGE
  await raiseStep($)
  await w.clock.settle()
  const NEW = '99999999-8888-7777-6666-555555555555'
  const NEW_FILE = `${USAGE_DIR}${SEP}${NEW}.json`
  w.sid = NEW
  await $.classic.SessionStart({ source: 'clear', session_id: NEW, transcript_path: `${CONFIG}${SEP}projects${SEP}C--work${SEP}${NEW}.jsonl` })
  // The first turn after the clear is cut short before any reply: it counts
  // nothing, so nothing from before the clear may be written under the new id.
  w.stepUsage = null
  await raiseStep($)
  await turnEnd($, { isAborted: true, reason: 'aborted' })
  await w.clock.settle()
  expect(w.text(NEW_FILE)).toBeUndefined()
  w.stepUsage = { ...STEP_USAGE, input_tokens: 2 }
  await raiseStep($)
  await turnEnd($)
  await w.clock.settle()
  expect(JSON.parse(w.text(NEW_FILE) ?? '{}').context).toEqual([151002])
})

// C8, as far as the runner can show it: a step whose model side fails below
// the writer still fails, and the writer records and writes nothing for it.
// The runner answers a hook below that throws as absent ("no implementation"),
// with the writer's registration catch or without it, so no test here can
// tell the catch apart; nor has the try around the hook's own work a seam that
// throws today (stepCall and the decisions catch their own errors, and the
// write is not awaited). Both are held by reading.
test('a step that fails below the writer still fails, and nothing is recorded or written for it', async ($, on) => {
  const w = world(on)
  await begin($, w)
  w.stepFail = 'model failed below'
  let caught = ''
  try {
    await raiseStep($)
  } catch (err) {
    caught = String(err instanceof Error ? err.message : err)
  }
  expect(caught).not.toBe('')
  await turnEnd($)
  await w.clock.settle()
  expect(w.text(USAGE)).toBeUndefined()
  expect(writerToasts(w)).toEqual([])
})

// CodeRabbit on #317: a write takes the session id, then awaits its checks
// before it takes the numbers. A clear in that gap must not put the new
// session's numbers in the old session's file.
test('a clear while a write waits on its checks skips that write; the new session\'s numbers go to its own file', async ($, on) => {
  const w = world(on)
  await begin($, w)
  w.dirs(BRIGADE)
  w.holdStat = true
  w.stepUsage = STEP_USAGE
  // The first counted step starts a write, which names this session's file
  // and then waits on its first stat.
  await raiseStep($)
  await w.clock.settle()
  const NEW = '99999999-8888-7777-6666-555555555555'
  w.sid = NEW
  await $.classic.SessionStart({ source: 'clear', session_id: NEW, transcript_path: `${CONFIG}${SEP}projects${SEP}C--work${SEP}${NEW}.jsonl` })
  w.stepUsage = { ...STEP_USAGE, input_tokens: 2 }
  await raiseStep($)
  w.holdStat = false
  w.releaseStat()
  await w.clock.settle()
  expect(w.text(USAGE)).toBeUndefined()
  await turnEnd($)
  await w.clock.settle()
  expect(JSON.parse(w.text(`${USAGE_DIR}${SEP}${NEW}.json`) ?? '{}').context).toEqual([151002])
  expect(w.text(USAGE)).toBeUndefined()
})

// #363: where Claude Code's guard skips the classic hooks, a clear or a resume
// raises no classic.SessionStart. The writer follows the session id itself.
test('with classic.SessionStart skipped, a changed session id starts the series over in the new file', async ($, on) => {
  const w = world(on)
  await begin($, w)
  w.stepUsage = STEP_USAGE
  await raiseStep($)
  await turnEnd($)
  await w.clock.settle()
  const NEW = '99999999-8888-7777-6666-555555555555'
  w.sid = NEW
  w.stepUsage = { ...STEP_USAGE, input_tokens: 2 }
  await raiseStep($)
  await raiseStep($)
  await turnEnd($)
  await w.clock.settle()
  expect(JSON.parse(w.text(USAGE) ?? '{}').context).toEqual([151006])
  expect(JSON.parse(w.text(`${USAGE_DIR}${SEP}${NEW}.json`) ?? '{}').context).toEqual([151002, 151002])
})

test('with classic.SessionStart skipped, a write held while the session id changes leaves the old file unchanged', async ($, on) => {
  const w = world(on)
  await begin($, w)
  w.dirs(BRIGADE)
  w.holdStat = true
  w.stepUsage = STEP_USAGE
  await raiseStep($)
  await w.clock.settle()
  const NEW = '99999999-8888-7777-6666-555555555555'
  w.sid = NEW
  w.holdStat = false
  w.releaseStat()
  await w.clock.settle()
  expect(w.text(USAGE)).toBeUndefined()
  expect(usageWrites(w)).toEqual([])
})

test('with classic.SessionStart skipped, only the latest-started session id read counts: an older answer arriving late is ignored', async ($, on) => {
  const w = world(on)
  await begin($, w)
  w.stepUsage = STEP_USAGE
  // The first step's id read is held; its answer, the old id, comes last.
  w.holdNextId = true
  await raiseStep($)
  await w.clock.settle()
  const NEW = '99999999-8888-7777-6666-555555555555'
  w.sid = NEW
  w.stepUsage = { ...STEP_USAGE, input_tokens: 2 }
  await raiseStep($)
  await w.clock.settle()
  w.releaseId()
  await w.clock.settle()
  await raiseStep($)
  await turnEnd($)
  await w.clock.settle()
  expect(JSON.parse(w.text(USAGE) ?? '{}').context).toEqual([151006])
  expect(JSON.parse(w.text(`${USAGE_DIR}${SEP}${NEW}.json`) ?? '{}').context).toEqual([151002, 151002])
})

test('with classic.SessionStart skipped, a rejected session id read is ignored and the step still writes', async ($, on) => {
  const w = world(on)
  await begin($, w)
  w.stepUsage = STEP_USAGE
  w.rejectIds = 1
  await raiseStep($)
  await turnEnd($)
  await w.clock.settle()
  expect(JSON.parse(w.text(USAGE) ?? '{}').context).toEqual([151006])
  expect(writerToasts(w)).toEqual([])
})

// --- issue 339: the cards ---------------------------------------------
//
// Spec revision 3 on #339. The card's PR fields and its age, the `gh` call,
// the switch between Sessions and Pull requests, the folds, the selection bar
// and the look on each surface. The `gh` call is answered by the fake in
// `world`, so no test reaches the network.

test('set_roster takes pr and prState and writes them with the card and its age', async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  const r = await call($, { cards: [card('a', { pr: '341', prState: 'merged' })], todos: [] })
  expect(r.ok).toBe(true)
  expect(JSON.parse(w.text(FILE) ?? 'null').cards[0]).toEqual({ ...card('a', { pr: '341', prState: 'merged' }), since: 0 })
})

for (const [label, over, field] of [
  ['a non-digit pr', { pr: 'abc' }, 'pr'],
  ['an 8-digit pr', { pr: '12345678' }, 'pr'],
  ['a pr that is a number', { pr: 341 }, 'pr'],
  ['an unknown prState', { prState: 'drafts' }, 'prState'],
  ['a prototype key as prState', { prState: 'constructor' }, 'prState'],
  ['a since the model sent', { since: 5 }, 'since'],
] as const) {
  test(`set_roster refuses ${label}, names the field, and leaves the file`, async ($, on) => {
    const w = world(on, w => {
      w.dirs(BRIGADE)
      w.put(FILE, { type: 'file', data: { text: '{"cards":[],"todos":[]}' } })
    })
    await start($)
    await brigade($)
    const r = await call($, { cards: [card('a', over)], todos: [] })
    expect(r.ok).toBe(false)
    expect(r.text).toContain(`card 1 ${field} `)
    expect(w.text(FILE)).toBe('{"cards":[],"todos":[]}')
  })
}

test('the mod reads a roster file holding pr, prState and since', async ($, on) => {
  const w = await grouped(on, $, { cards: [card('a', { pr: '341', prState: 'open', since: 5 })], todos: [] })
  expect(w.errors.at(-1)).toBe('')
})

test('the mod refuses a roster file whose since is 2^53', async ($, on) => {
  const w = await grouped(on, $, { cards: [card('a', { since: 2 ** 53 })], todos: [] })
  expect(w.errors.at(-1)).toMatch(/^Roster not shown: card 1 since is not a whole number/)
})

test('a call keeps a card\'s age while its status stands, and stamps the clock when it changes or the card is new', async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  await call($, { cards: [card('a', { work: 'w1' }), card('b')], todos: [] })
  await w.clock.advance(120000)
  await call($, { cards: [card('a', { work: 'w2' }), card('b', { status: 'done' }), card('c')], todos: [] })
  const now = w.clock.now()
  expect(JSON.parse(w.text(FILE) ?? 'null').cards.map((c: any) => c.since)).toEqual([0, now, now])
})

test('two calls in one turn stamp in order, the second from the file the first wrote', async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  await call($, { cards: [card('a')], todos: [] })
  await w.clock.advance(60000)
  const now = w.clock.now()
  // The first changes the status, the second changes it back: read from the first's file, the second
  // stamps again; read from the file as it was before the turn, it would keep the old age.
  const [x, y] = await Promise.all([call($, { cards: [card('a', { status: 'done' })], todos: [] }), call($, { cards: [card('a')], todos: [] })])
  expect([x.ok, y.ok]).toEqual([true, true])
  const written = w.log.filter(l => l.startsWith('write ')).slice(-2).map(l => JSON.parse(l.slice(l.indexOf('{'))))
  expect(written.map(r => r.cards[0].since)).toEqual([now, now])
})

test('a clock answer that is a fraction refuses the call, leaves the file, and the next good answer is kept', async ($, on) => {
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.put(FILE, { type: 'file', data: { text: '{"cards":[],"todos":[]}' } })
  })
  await start($)
  await brigade($)
  // The kit's clock answers what it is set to, a fraction included.
  await w.clock.set(1.5)
  const refused = await call($, { cards: [card('a')], todos: [] })
  expect(refused.ok).toBe(false)
  expect(refused.text).toContain('clock')
  expect(w.text(FILE)).toBe('{"cards":[],"todos":[]}')
  await w.clock.set(2)
  expect((await call($, { cards: [card('a')], todos: [] })).ok).toBe(true)
  expect(JSON.parse(w.text(FILE) ?? 'null').cards[0].since).toBe(2)
})

test('the stamp keeps no age the file carries ahead of the clock by more than 2 minutes', async ($, on) => {
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.put(FILE, { type: 'file', data: { text: JSON.stringify({ cards: [card('a', { since: 500000 })], todos: [] }) } })
  })
  await start($)
  await brigade($)
  expect((await call($, { cards: [card('a')], todos: [] })).ok).toBe(true)
  expect(JSON.parse(w.text(FILE) ?? 'null').cards[0].since).toBe(0)
})

// --- the gh call ---------------------------------------------------------------

test('no gh call runs when no card carries a pr', async ($, on) => {
  const w = await grouped(on, $, ALL)
  await w.clock.advance(180000)
  expect(w.ghCalls).toEqual([])
})

const DOWN = `Brigade (plugin note): pull requests can't be read for alpha, beta. Keep a timer, ${PR_SAYS}`
// Holds brigade-panel C63.
test('GRIM-691: a mod with no key asks for no snapshot and runs no gh, and the lead is told once that its pull requests cannot be read', async ($, on) => {
  const seen = submits(on)
  const w = await namedPane(on, $, [ALPHA, BETA], w => {
    w.pane = () => undefined
    w.ghOut = JSON.stringify([ghPr(341)])
    w.watchOut[''] = JSON.stringify([watchedPr(341, 'o/r', { mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' })])
  })
  expect(w.paneCalls.some(c => c.look !== undefined)).toBe(false)
  await w.clock.advance(120000)
  expect(prNotes(seen)).toEqual([])
  await w.clock.advance(600000)
  expect(prNotes(seen).map(e => e.text)).toEqual([DOWN])
  expect(w.ghCalls).toEqual([])
})

for (const [what, isGone] of [
  ['is never reached', (w: World) => { w.lookSays = UNREACHED }],
  ['is of another version', (w: World) => { w.lookSays = JSON.stringify({ header: { schema: 'brigade.view/2' } }) }],
  ['is an older one that gives no reading', (w: World) => { w.isWatchless = true }],
] as const) {
  // Holds brigade-panel C63.
  test(`C63, GRIM-691: with a service that ${what} the lead is told once, and a new outage is told again`, async ($, on) => {
    const { w, seen } = await watchWorld(on, $, isGone)
    await w.clock.advance(120000)
    expect(prNotes(seen)).toEqual([])
    await w.clock.advance(600000)
    expect(prNotes(seen).map(e => e.text)).toEqual([DOWN])
    // Reads return, and the notes with them.
    ;[w.lookSays, w.isWatchless] = [undefined, false]
    w.watchOut[''] = JSON.stringify([watchedPr(341, 'o/r', { mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' })])
    await w.clock.advance(120000)
    expect(prNotes(seen).map(e => e.text)).toEqual([DOWN, `Brigade (plugin note): alpha PR 341 has a conflict. Act ${PR_SAYS}`])
    isGone(w)
    await w.clock.advance(600000)
    expect(prNotes(seen).map(e => e.text).filter(text => text === DOWN).length).toBe(2)
    expect(w.ghCalls).toEqual([])
  })
}

// Holds brigade-panel C15.
test('GRIM-691: an outage is told once, also with a card added while it lasts', async ($, on) => {
  const { w, seen } = await watchWorld(on, $, () => {})
  w.lookSays = UNREACHED
  await w.clock.advance(300000)
  expect(prNotes(seen).map(e => e.text)).toEqual([DOWN])
  await call($, { cards: [ALPHA, BETA, card('late', { status: 'working', pr: '9' })], todos: [] })
  await w.clock.advance(600000)
  expect(prNotes(seen).length).toBe(1)
})

test('GRIM-691: a service that comes back and still reads nothing is the same outage, and a good read ends it', async ($, on) => {
  const { w, seen } = await watchWorld(on, $, () => {})
  w.lookSays = UNREACHED
  await w.clock.advance(300000)
  ;[w.lookSays, w.isWatchDown] = [undefined, true]
  await w.clock.advance(600000)
  expect(prNotes(seen).map(e => e.text)).toEqual([DOWN])
  w.isWatchDown = false
  await w.clock.advance(120000)
  w.isWatchDown = true
  await w.clock.advance(300000)
  expect(prNotes(seen).map(e => e.text)).toEqual([DOWN, DOWN])
})

test('GRIM-691: when a repository fails and then the service, one note names each card once', async ($, on) => {
  const { w, seen } = await watchWorld(on, $, w => { w.isWatchDown = true })
  await $.turn.start({ text: 'go on', turnId: 'lead-1' })
  await w.clock.advance(300000)
  w.lookSays = UNREACHED
  await w.clock.advance(300000)
  await $.turn.complete({ answer: 'done', durationMs: 5, isAborted: false, turnId: 'lead-1', reason: 'answer' })
  await w.clock.advance(120000)
  expect(prNotes(seen).map(e => e.text)).toEqual([DOWN])
})

test("GRIM-691: a fork's pull request that its card says is over is not told as unread, and an open one in the same repository is", async ($, on) => {
  const seen = submits(on)
  const w = await namedPane(on, $, [card('forked', { status: 'working', pr: '77', prState: 'merged', repo: 'other/proj' })], w => { w.ghOutBy['other/proj'] = '[]' })
  await w.clock.advance(900000)
  expect(w.passes).toEqual([])
  expect(prNotes(seen)).toEqual([])
  await call($, { cards: [card('forked', { status: 'working', pr: '77', prState: 'merged', repo: 'other/proj' }), BETA], todos: [] })
  w.ghOutBy['other/proj'] = JSON.stringify([otherPr(7)])
  w.isWatchDown = true
  await w.clock.advance(600000)
  expect(prNotes(seen).map(e => e.text)).toEqual([DOWN.replace('alpha, beta', 'beta')])
})

test("GRIM-691: a card that names the lead's own repository is read with it, and told of when it cannot be", async ($, on) => {
  const seen = submits(on)
  const w = await namedPane(on, $, [card('gamma', { status: 'working', pr: '342', repo: 'O/R' })], w => { w.ghOut = JSON.stringify([ghPr(342)]) })
  await w.clock.advance(600000)
  expect(prNotes(seen)).toEqual([])
  w.isWatchDown = true
  await w.clock.advance(600000)
  expect(prNotes(seen).map(e => e.text)).toEqual([DOWN.replace('alpha, beta', 'gamma')])
})

test("GRIM-691: after the folder's origin changed the failure is told, also with a card that names the first repository", async ($, on) => {
  const seen = submits(on)
  const w = await namedPane(on, $, [ALPHA, card('gamma', { status: 'working', pr: '342', repo: 'o/r' })], w => { w.ghOut = JSON.stringify([ghPr(341), ghPr(342)]) })
  w.leadRepo = 'evil/x'
  w.ghOut = JSON.stringify([ghPr(341, { url: 'https://github.com/evil/x/pull/341' })])
  w.ghOutBy['o/r'] = JSON.stringify([ghPr(342)])
  await w.clock.advance(600000)
  expect(prNotes(seen).map(e => e.text)).toEqual([`Brigade (plugin note): pull requests can't be read for alpha. Keep a timer, ${PR_SAYS}`])
})

test('GRIM-691: an outage of two minutes is not told, however often it comes', async ($, on) => {
  const { w, seen } = await watchWorld(on, $, () => {})
  for (let i = 0; i < 4; i++) {
    w.lookSays = UNREACHED
    await w.clock.advance(120000)
    w.lookSays = undefined
    await w.clock.advance(60000)
  }
  expect(prNotes(seen)).toEqual([])
})

test('GRIM-443: the repository that the first snapshot gave holds for the session: a reading of a later one is a failed read', async ($, on) => {
  const { w, seen } = await watchWorld(on, $, w => { w.watchOut[''] = JSON.stringify([watchedPr(341, 'o/r', { mergeStateStatus: 'BLOCKED' })]) })
  w.leadRepo = 'evil/x'
  w.ghOut = JSON.stringify([ghPr(341, { title: 'Not ours', url: 'https://github.com/evil/x/pull/341' })])
  delete w.watchOut['']
  await w.clock.advance(60000)
  expect(prNotes(seen)).toEqual([])
  await w.clock.advance(180000)
  expect(prNotes(seen).map(e => e.text)).toEqual([`Brigade (plugin note): pull requests can't be read for alpha. Keep a timer, ${PR_SAYS}`])
})

test('GRIM-691: a first snapshot from before a pass is no failed read, and the first reading gives its note', async ($, on) => {
  const { w, seen } = await watchWorld(on, $, w => {
    w.isCold = true
    w.watchOut[''] = JSON.stringify([watchedPr(341, 'o/r', { mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' })])
  })
  await w.clock.advance(120000)
  expect(prNotes(seen)).toEqual([])
  w.isCold = false
  await w.clock.advance(60000)
  expect(prNotes(seen).length).toBe(1)
})

for (const [what, isUnread] of [
  ['answers and never makes a pass', (w: World) => { w.isCold = true }],
  ["finds no GitHub repository for the lead's folder", (w: World) => { w.isOriginless = true }],
] as const) {
  test(`GRIM-691: with a service that ${what} the lead is told once which cards are not read`, async ($, on) => {
    const { w, seen } = await watchWorld(on, $, isUnread)
    await w.clock.advance(120000)
    expect(prNotes(seen)).toEqual([])
    await w.clock.advance(600000)
    expect(prNotes(seen).map(e => e.text)).toEqual([w.isCold ? DOWN : DOWN.replace('alpha, beta', 'alpha')])
    // The service going away names no card twice, and only the one not told of yet.
    w.lookSays = UNREACHED
    await w.clock.advance(600000)
    expect(prNotes(seen).slice(1).map(e => e.text)).toEqual(w.isCold ? [] : [DOWN.replace('alpha, beta', 'beta')])
  })
}

// Holds brigade-panel C60.
test('C60: one ask is out at a time: while the service holds it no other goes, it holds up neither the load nor the tool, and a second load adds none', async ($, on) => {
  const w = await namedPane(on, $, [ALPHA], w => { w.holdLook = true })
  // The reply came, or `namedPane` would not be back.
  expect(rosterOffers(w).length).toBeGreaterThan(0)
  const looks = () => w.paneCalls.filter(c => c.look !== undefined).length
  await w.clock.advance(15000)
  expect(looks()).toBe(1)
  await brigade($)
  await w.clock.advance(5000)
  expect(looks()).toBe(1)
  // Once it is answered the next goes a second after each answer.
  w.holdLook = false
  w.releaseLook()
  await w.clock.settle()
  const at = looks()
  await w.clock.advance(5000)
  expect(looks() - at).toBe(5)
})

// --- issue 560: a to-do's link ------------------------------------------------------------
//
// Desktop presses a Button and runs gh, as the pill does; the other surfaces draw the engine's
// Link with the address rebuilt from the parse. A to-do's text is one line on every surface.

const PR_LINK = 'https://github.com/o/r/pull/18'
const ISSUE_LINK = 'https://github.com/mephistopheles4/grimoire/issues/560'

// --- issue 567: a to-do's comment link ----------------------------------------------------
//
// An anchored link is the engine's Link on every surface, Desktop included: no gh command takes
// the anchor, so there is no press button, no process run and no host opener.

const COMMENT_LINK = 'https://github.com/mephistopheles4/grimoire/issues/560#issuecomment-4300000000'
const PR_COMMENT_LINK = 'https://github.com/o/r/pull/18#issuecomment-5'
const REVIEW_LINK = 'https://github.com/o/r/pull/18#pullrequestreview-7'
const REVIEW_COMMENT_LINK = 'https://github.com/o/r/pull/18#discussion_r9'
const ANCHORED = {
  cards: [],
  todos: [
    { id: 't1', text: 'Answer in the comment', link: COMMENT_LINK },
    { id: 't2', text: 'Reply on the PR', link: PR_COMMENT_LINK },
    { id: 't3', text: 'Read the review', link: REVIEW_LINK },
    { id: 't4', text: 'Read the review comment', link: REVIEW_COMMENT_LINK },
    { id: 't5', text: 'Plain issue', link: ISSUE_LINK },
  ],
}

test('#567 C2: the registered set_roster schema takes the anchored shapes by the pattern TODO_LINK holds, and the tool keeps them', async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  const link = w.schemas.get('set_roster').properties.todos.items.properties.link
  expect(link.maxLength).toBe(400)
  // The engine's validators may read a pattern with or without the unicode flag.
  for (const flags of ['', 'u']) {
    const re = new RegExp(link.pattern, flags)
    for (const ok of [COMMENT_LINK, PR_COMMENT_LINK, REVIEW_LINK, REVIEW_COMMENT_LINK, ISSUE_LINK, PR_LINK]) expect(re.test(ok), `${flags} ${ok}`).toBe(true)
    // brigade-panel C29: each of these is no GitHub link, but a whole https address, so the schema takes it as a plain link.
    for (const plain of ['https://github.com/o/r/issues/1#issuecomment-0', 'https://github.com/o/r/issues/1#pullrequestreview-5', 'https://github.com/o/r/pull/1#x', 'https://github.com/o/r/pull/1#issuecomment-5#issuecomment-6']) expect(re.test(plain), `${flags} ${plain}`).toBe(true)
    for (const bad of ['https://github.com/o/r/pull/1#issuecomment-5 ', 'http://github.com/o/r/pull/1', 'https://user@github.com/o/r/pull/1']) expect(re.test(bad), `${flags} ${bad}`).toBe(false)
  }
  const r = await call($, { cards: [], todos: ANCHORED.todos })
  expect(r.ok).toBe(true)
  expect(JSON.parse(w.text(FILE) ?? 'null').todos.map((t: any) => t.link)).toEqual(ANCHORED.todos.map(t => t.link))
  // The pattern takes `..` in the name and parseLink refuses it as a GitHub link; since GRIM-288 the whole
  // address is a plain link, so the tool keeps it, and the page draws it host first, with no pill.
  expect(new RegExp(link.pattern).test('https://github.com/o/a..b/issues/1')).toBe(true)
  const dots = await call($, { cards: [], todos: [{ id: 't1', text: 'x', link: 'https://github.com/o/a..b/issues/1' }] })
  expect(dots.ok).toBe(true)
  const refused = await call($, { cards: [], todos: [{ id: 't1', text: 'x', link: 'https://github.com/o/r/issues/1#issuecomment-0 ' }] })
  expect(refused.ok).toBe(false)
  expect(refused.text).toContain('link is not an https address, a GitHub link or a tracker key')
  expect(refused.text).not.toContain('issuecomment-0')
})

// --- the-pact#580: a Linear identifier as a to-do's link -------------------------------------------
//
// The workspace slug is configuration: the environment variable GRIMOIRE_LINEAR_SLUG, read through the
// engine's env.get and checked. The address is built from constants, the slug and the parsed identifier,
// and a press opens it through the host opener the card's Open in app uses, as one argument.

const LINEAR_TODOS = {
  cards: [],
  todos: [
    { id: 't1', text: 'Review the item', link: 'PACT-12' },
    { id: 't2', text: 'Read the other item', link: 'GRIM-3' },
    { id: 't3', text: 'Paste the key' },
  ],
}

test('the-pact#580 C1: the schema takes a Linear identifier and the tool keeps it; a near-miss is refused in the fixed words and never echoed', async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  const link = w.schemas.get('set_roster').properties.todos.items.properties.link
  expect(link.maxLength).toBe(400)
  for (const flags of ['', 'u']) {
    const re = new RegExp(link.pattern, flags)
    for (const ok of ['PACT-12', 'GRIM-1', 'A1B2C3D4E5-987654321', PR_LINK, ISSUE_LINK]) expect(re.test(ok), `${flags} ${ok}`).toBe(true)
    for (const bad of ['pact-12', 'PACT-', 'PACT-012', 'PACT-12 ', 'ABCDEFGHIJK-1', 'PACT-1234567890', 'linear.app/acme/issue/PACT-12']) expect(re.test(bad), `${flags} ${bad}`).toBe(false)
  }
  const ok = await call($, LINEAR_TODOS)
  expect(ok.ok).toBe(true)
  expect(JSON.parse(w.text(FILE) ?? 'null').todos.map((t: any) => t.link)).toEqual(['PACT-12', 'GRIM-3', undefined])
  for (const bad of ['pact-12', 'PACT-012', 'linear.app/acme/issue/PACT-12']) {
    const refused = await call($, { cards: [], todos: [{ id: 't1', text: 'x', link: bad }] })
    expect(refused.ok).toBe(false)
    expect(refused.text).toContain('link is not an https address, a GitHub link or a tracker key')
    expect(refused.text).not.toContain(bad)
  }
})

// --- brigade-panel C29: a plain https link draws with its host first and opens on a press ---

const PLAIN_TODOS = {
  cards: [],
  todos: [
    { id: 't1', text: 'Read the ticket', link: 'https://example.atlassian.net/browse/ABC-12' },
    { id: 't2', text: 'Read the issue', link: 'https://gitlab.com/group/sub/project/-/issues/4' },
  ],
}
const PLAIN_ADDRESS = 'https://example.atlassian.net/browse/ABC-12'
const PLAIN_ADDRESS_2 = 'https://gitlab.com/group/sub/project/-/issues/4'

test('set_roster keeps a Jira and a GitLab link; a refused link fails the call and is never echoed', async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  const ok = await call($, PLAIN_TODOS)
  expect(ok.ok).toBe(true)
  expect(JSON.parse(w.text(FILE) ?? 'null').todos.map((t: any) => t.link)).toEqual([PLAIN_ADDRESS, PLAIN_ADDRESS_2])
  // One refusal shows the tool passes it on without the value; the roster rules test holds every kind of bad link.
  const refused = await call($, { cards: [], todos: [{ id: 't1', text: 'x', link: 'https://u@jira.example/x' }] })
  expect(refused.ok).toBe(false)
  expect(refused.text).toContain('link is not an https address, a GitHub link or a tracker key')
  expect(refused.text).not.toContain('jira.example')
})
