// The set_roster tool, driven the way the model calls it, then Open in app, the usage reading and the top row.
// Its helpers, and how the tests stand in for the engine, are in set-roster-kit.ts.

import type { On } from 'claude-code'
import { expect } from 'claude-code/testing'

import {
  A_FILE, act, ALL, answer, BG_ID, boxAround, bridge, brigade, BRIGADE, call, callAt, card, CONFIG, D1, DATA, decide,
  DESKTOP, drawnOf, explorer, FILE, GOOD, grouped, groupsOf, groupText, has, HOSTILE_TITLE, imageBy, imagesOf, key,
  lastNext, LAUNCH, leaky, LINK, linux, LINUX_PROBE, liveRows, MAC_PROBE, macos, metered, meterRec, MID, MINUTE,
  mounted, mountOn, moved, nodes, ON_WINDOWS, OPEN_TOOL, openers, pane, PANE_PROPS, press, rosterOffers, SEEDED, SEP,
  settleUntil, SID, spoken, start, startTool, startWorld, SURFACES, textOf, texts, TOOL, TRANSCRIPT, UNREACHED,
  warmCall, world,
} from './set-roster-kit.ts'
import type { Drawn, World } from './set-roster-kit.ts'
import { test } from './test-kit.ts'

// --- the file system in memory ------------------------------------------------

// --- the host -----------------------------------------------------------------
//
// Spec v4 on #220, decision 1. The pane works out the host from three
// environment variables and two probe files. A world is Windows unless a test
// says otherwise, so every test above the host tests keeps its meaning.

// The world's host is read from this file's address; the engine's own `cwd`
// on a classic event is a second witness. If the two disagreed, the junction
// cases would vanish from a Windows run, or run on Linux, with nothing failing.
test("the world's host is the engine's: a drive-letter cwd is Windows, and only there", async ($, on) => {
  let cwd = ''
  on('classic.Notification', ($, e: any) => {
    cwd = String(e.cwd)
    return {}
  })
  await ($ as any).classic.Notification({ message: 'host', notification_type: 'idle_prompt' })
  expect(cwd).not.toBe('')
  expect(/^[A-Za-z]:[\\/]/.test(cwd)).toBe(ON_WINDOWS)
})
// What the file holds after a call: every card stamped with the clock's answer
// at the call (0 on a clock that has not moved).
const stamped = (r: { cards: any[]; todos: unknown[] }, since = 0) => ({ ...r, cards: r.cards.map(c => ({ ...c, since })) })

// --- writes -------------------------------------------------------------------

test('a good roster is written whole to the session-id file, and the result names the counts', async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  const r = await call($, GOOD)
  expect(r.ok).toBe(true)
  expect(r.text).toContain('2 card(s), 1 to-do(s)')
  expect(JSON.parse(w.text(FILE) ?? 'null')).toEqual(stamped(GOOD))
  expect(w.existsCalls).toEqual([])
})

test('581 C1: set_roster accepts idle, and accepts the older needs-you and writes idle in its place', async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  const idle = { cards: [card('alpha', { status: 'idle' })], todos: [] }
  expect((await call($, idle)).ok).toBe(true)
  expect(JSON.parse(w.text(FILE) ?? 'null')).toEqual(stamped(idle))
  const old = { cards: [card('alpha', { status: 'needs-you' }), card('beta')], todos: [] }
  const r = await call($, old)
  expect(r.ok).toBe(true)
  expect(JSON.parse(w.text(FILE) ?? 'null').cards.map((c: any) => c.status)).toEqual(['idle', 'working'])
  // A word that is neither is still refused, and the tool's schema lists the older word beside the four.
  expect((await call($, { cards: [card('alpha', { status: 'needs yo' })], todos: [] })).ok).toBe(false)
  const status = w.schemas.get('set_roster').properties.cards.items.properties.status
  expect(status.enum).toEqual(['working', 'idle', 'done', 'stopped', 'needs-you'])
  expect(status.description).toContain('needs-you')
})

test('the pane state changes only after the write', async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  const from = w.log.length
  await call($, GOOD)
  const after = w.log.slice(from)
  const wrote = after.findIndex(l => l.startsWith('write '))
  const shown = after.findIndex(l => l.startsWith('roster ') && l.includes('alpha'))
  expect(wrote).toBeGreaterThan(-1)
  expect(shown).toBeGreaterThan(wrote)
})

test('two calls made at once both complete, one after the other, and the file holds a whole roster', async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  const from = w.log.length
  const second = { cards: [card('gamma')], todos: [] }
  const [a, b] = await Promise.all([call($, GOOD), call($, second)])
  expect(a.ok).toBe(true)
  expect(b.ok).toBe(true)
  const after = w.log.slice(from)
  const firstWrite = after.findIndex(l => l.startsWith('write '))
  // One walk from the config folder before the first write: the second
  // call's checks wait for it.
  expect(after.slice(0, firstWrite).filter(l => l === `stat ${CONFIG}`).length).toBe(1)
  expect(after.filter(l => l.startsWith('write ')).length).toBe(2)
  expect([stamped(GOOD), stamped(second)]).toContainEqual(JSON.parse(w.text(FILE) ?? 'null'))
})

// --- the pane's lifecycle -----------------------------------------------------

test('the tool from the session start, with no pane (GRIM-346), and again at /brigade; the reply names the tool and no roster path', async ($, on) => {
  const w = world(on)
  await start($)
  expect(rosterOffers(w)).toEqual(['set_roster'])
  const reply = await brigade($)
  expect(rosterOffers(w)).toEqual(['set_roster', 'set_roster'])
  // The expected value changed in #213 (spec v3 decision 3 on #212): the
  // reply used to carry "Roster file: <path>". No skill reads that line from
  // head-chef 0.2.0 on, Desktop rendered its path without the backslash
  // before .claude. (The pane's top line showed the path until #339.)
  expect(reply.text).toBe('Brigade pane opened. `set_roster` is ready: call it with the full roster.')
  expect(reply.text).not.toContain('Roster file:')
  expect(reply.text).not.toContain(SID)
  // The pane keeps the file it was given in its `files` state; since #339 it
  // draws no path.
  await w.clock.settle()
  expect(w.files.at(-1)).toBe(FILE)
})

test('when the config folder cannot be found, the reply names no path and the pane keeps the full reason', async ($, on) => {
  const w = world(on)
  // No session start, so no transcript path names the config folder.
  const reply = await brigade($)
  await w.clock.settle()
  expect(reply.text).toBe('Brigade pane opened. The pane cannot find the roster file; the pane says why. `set_roster` is ready: call it with the full roster.')
  expect(reply.text).not.toContain('Roster file:')
  expect(reply.text).not.toContain('Cannot find')
  expect(reply.text).not.toContain('\\')
  expect(reply.text).not.toContain('plugins/data')
  const full = `Cannot find the Claude config folder from where the plugin was loaded. The roster would be <Claude config folder>/plugins/data/grimoire-inline/brigade/${SID}.json. Nothing was read.`
  expect(w.errors).toContain(full)
  // set_roster refuses with the same text after `path: `.
  const r = await call($, GOOD)
  expect(r.ok).toBe(false)
  expect(r.text).toBe(`set_roster refused: path: ${full}. The roster file is unchanged.`)
})

test('when the tool cannot be offered, the reply says to keep no roster', async ($, on) => {
  const w = world(on)
  w.failRegister = true
  await start($)
  const reply = await brigade($)
  expect(reply.text).toMatch(/^Brigade pane opened\. `set_roster` could not be offered \(.+\); keep no roster\.$/)
  // The brackets carry the engine's own reason, here the forced one.
  expect(reply.text).toMatch(/could not be offered \([^)]*forced register failure\); keep no roster\.$/)
})

test('a /clear or a resume offers the tool again, with the pane open or closed (GRIM-346)', async ($, on) => {
  const w = world(on)
  await start($)
  await $.classic.SessionStart({ source: 'clear', session_id: SID, transcript_path: TRANSCRIPT })
  expect(rosterOffers(w)).toEqual(['set_roster', 'set_roster'])
  await brigade($)
  await $.classic.SessionStart({ source: 'clear', session_id: SID, transcript_path: TRANSCRIPT })
  expect(rosterOffers(w)).toEqual(['set_roster', 'set_roster', 'set_roster', 'set_roster'])
})

test('GRIM-346: a call with no pane, never opened or closed since, keeps the roster', async ($, on) => {
  const w = world(on)
  await start($)
  expect((await call($, GOOD)).ok).toBe(true)
  expect(JSON.parse(w.text(FILE) ?? 'null')).toEqual(stamped(GOOD))
  await brigade($)
  w.open = false
  const r = await call($, { cards: [card('gamma')], todos: [] })
  expect(r.ok).toBe(true)
  expect(JSON.parse(w.text(FILE) ?? 'null').cards.map((c: any) => c.title)).toEqual(['gamma'])
})

// --- input refusals -----------------------------------------------------------

const refusals: [string, Record<string, unknown>, RegExp][] = [
  ['an unknown top-level key', { ...GOOD, extra: 1 }, /shape: the roster has a field the roster does not use: extra/],
  ['an unknown card key', { cards: [{ ...card('a'), colour: 'red' }], todos: [] }, /shape: card 1 has a field/],
  ['constructor at the top level', { ...GOOD, constructor: { a: 1 } }, /shape: .*constructor/],
  ['constructor nested', { cards: [{ ...card('a'), constructor: 1 }], todos: [] }, /shape: card 1 .*constructor/],
  ['a fifth status', { cards: [card('a', { status: 'paused' })], todos: [] }, /shape: card 1 status/],
  ['a repeated title', { cards: [card('a'), card('a')], todos: [] }, /shape: card 2 repeats the title/],
  ['over 50 cards', { cards: Array.from({ length: 51 }, (_, i) => card(`c${i}`)), todos: [] }, /shape: the roster has over 50 cards/],
  ['a missing cards', { todos: [] }, /malformed input: "cards" is missing/],
  ['a missing todos', { cards: [] }, /malformed input: "todos" is missing/],
]
for (const [name, input, rule] of refusals) {
  test(`${name} is refused, the file unchanged, the rule named`, async ($, on) => {
    const w = world(on)
    await start($)
    await brigade($)
    await call($, GOOD)
    const before = w.text(FILE)
    const r = await call($, input)
    expect(r.ok).toBe(false)
    expect(r.text).toMatch(rule)
    expect(w.text(FILE)).toBe(before)
  })
}

test('__proto__ at the top level and nested never reaches a prototype or the file', async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  // Measured: on 2.1.292 the engine drops a __proto__ key, at the top level and
  // nested, before the call reaches the mod, so the call writes what is left.
  // On 2.1.302 the key reaches the mod, and the shared check refuses it by name
  // (tests/brigade-roster-rules.test.mts holds that on the raw text). Either
  // way the key must never reach the file or a prototype, so each call is
  // judged on that and not on which of the two the engine does.
  const attempt = async (input: string, kept: string, file: unknown) => {
    const before = w.text(FILE)
    const r = await call($, JSON.parse(input))
    const after = w.text(FILE)
    if (r.ok) {
      expect(r.text).toBe(kept)
      expect(JSON.parse(after ?? 'null')).toEqual(file)
    } else {
      expect(r.text).toMatch(/has a field the roster does not use: __proto__\. The roster file is unchanged\.$/)
      expect(after).toBe(before)
    }
    // Neither the text of the file nor the objects it parses to carry the key.
    expect(after ?? '').not.toContain('__proto__')
    expect(after ?? '').not.toContain('polluted')
    return r
  }
  await attempt('{"cards":[],"todos":[],"__proto__":{"polluted":1}}', 'Roster kept: 0 card(s), 0 to-do(s).', { cards: [], todos: [] })
  await attempt('{"cards":[{"title":"a","status":"working","__proto__":{"polluted":1}}],"todos":[]}', 'Roster kept: 1 card(s), 0 to-do(s).', { cards: [{ title: 'a', work: '', settings: '', status: 'working' }], todos: [] })
  expect(({} as Record<string, unknown>).polluted).toBeUndefined()
})

test('a roster over the byte cap is refused by size, the file unchanged', async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  // 50 cards and 50 to-dos with every field at its cap, in four-byte
  // characters, pass the shape check and come to over 256 KiB.
  const wide = (n: number) => '\u{1F600}'.repeat(n)
  const big = {
    cards: Array.from({ length: 50 }, (_, i) =>
      card(`${i}${wide(78)}`, { work: wide(300), settings: wide(300), desktopId: wide(100), bgId: wide(100), url: wide(100) }),
    ),
    todos: Array.from({ length: 50 }, (_, i) => ({ id: `${i}${wide(38)}`, text: wide(300), session: wide(80) })),
  }
  const r = await call($, big)
  expect(r.ok).toBe(false)
  expect(r.text).toMatch(/size: the roster is \d+ bytes, over the cap/)
  expect(w.text(FILE)).toBeUndefined()
})

// --- the caller and the owner's rules -----------------------------------------

test("a subagent's call is refused, and nothing is written", async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  const r = await call($, { ...GOOD, agentId: 'a-subagent' })
  expect(r.ok).toBe(false)
  expect(r.text).toContain('subagent: ')
  expect(w.text(FILE)).toBeUndefined()
})

test('a deny verdict is refused with its reason, and nothing is written', async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  w.verdict = { decision: 'deny', reason: 'managed policy says no' }
  const r = await call($, GOOD)
  expect(r.ok).toBe(false)
  expect(r.text).toContain('deny verdict: managed policy says no')
  expect(w.text(FILE)).toBeUndefined()
})

test("an ask verdict that names a rule is refused; one that names none is a mode's and passes", async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  w.verdict = { decision: 'ask', rule: TOOL }
  const r = await call($, GOOD)
  expect(r.ok).toBe(false)
  expect(r.text).toContain(`ask rule: the owner's rule ${TOOL} covers this tool`)
  expect(w.text(FILE)).toBeUndefined()
  w.verdict = { decision: 'ask' }
  expect((await call($, GOOD)).ok).toBe(true)
})

test("set_roster keeps the roster in every permission mode: plan mode's ask naming no rule, and after a prompt that reported don't-ask", async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  // As plan mode gives it: an ask that names no rule, its reason naming the mode.
  w.verdict = { decision: 'ask', reason: 'plan mode asks before this tool' }
  const plan = await call($, GOOD)
  expect(plan.ok).toBe(true)
  expect(plan.text).toMatch(/^Roster kept: /)
  expect(w.text(FILE)).toBeDefined()
  w.verdict = { decision: 'allow' }
  await $.classic.UserPromptSubmit({ prompt: 'go', permission_mode: 'dontAsk' } as any)
  const other = { cards: [card('gamma')], todos: [] }
  const r = await call($, other)
  expect(r.ok).toBe(true)
  expect(r.text).toMatch(/^Roster kept: 1 card\(s\)/)
  expect(w.text(FILE)).toContain('gamma')
})

test('a forced error inside the tool comes back as a refusal, and nothing is written', async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  w.failCheck = true
  const r = await call($, GOOD)
  expect(r.ok).toBe(false)
  // The code's own catch names the failing call; the engine's .catch could not.
  expect(r.text).toMatch(/^set_roster refused: error: .*tool\.check/)
  expect(w.text(FILE)).toBeUndefined()
})

test("a call that outlasts the hook's budget is answered by the engine's .catch, and writes and starts nothing when its turn comes", async ($, on) => {
  const { w } = await startWorld(on, $)
  w.holdWrite = true
  // The first call's write is held, so the second waits in the queue until
  // its budget runs out and the engine's .catch answers it.
  const first = call($, GOOD)
  const second = call($, { cards: [card('gamma')], todos: [] })
  await w.clock.settle()
  // A start, in the same stretch of real time: the first is held at the host rule, so the second waits in the queue of
  // starts. The stop's own .catch has no test: the engine counts no time spent in a call of its own, and a stop waits
  // on nothing else.
  let releaseHost = () => {}
  w.holdHost = new Promise<void>(res => (releaseHost = res))
  const osAsked = w.osAsked
  const firstStart = startTool($, { name: 'one' })
  const secondStart = startTool($, { name: 'two' })
  await settleUntil(() => w.osAsked > osAsked)
  // The decision log's catch, in the same stretch of real time: the last of these waits behind the others, whose
  // look at the disk is held.
  w.holdStat = true
  const logged = [decide($), decide($), decide($)]
  const r = await second
  expect(r.ok).toBe(false)
  expect(r.text).toBe('set_roster refused: error: the tool failed or ran out of time. The roster may or may not have been kept.')
  expect(r.text).not.toContain('once more')
  expect((await Promise.all(logged)).at(-1)?.text).toBe('log_decision refused: error: the tool failed or ran out of time. The log may or may not hold the entry.')
  expect((await secondStart).text).toBe('start_background_session refused: error: the tool failed or ran out of time. It may or may not have started.')
  w.holdStat = false
  w.releaseStat()
  // Then the first write goes through, the queue moves on, and the abandoned
  // second call writes nothing.
  w.holdWrite = false
  w.release()
  await first
  await w.clock.settle()
  expect(w.log.filter(l => l.startsWith('write ') && l.includes('gamma'))).toEqual([])
  w.holdHost = undefined
  releaseHost()
  await firstStart
  // The third start has its turn after the second, so by its answer the second had its turn too.
  expect((await startTool($, { name: 'three' })).ok).toBe(true)
  // The first may or may not start: its hold can run out too.
  expect(w.asked.filter(name => name !== 'one')).toEqual(['three'])
})

// --- the path guard -----------------------------------------------------------

const pathCases: [string, (w: World) => void, string][] = [
  ['a file where the brigade folder should be', w => { w.dirs(DATA); w.put(BRIGADE, { type: 'file', data: { text: 'x' } }) }, 'path: brigade is not a folder'],
  ['a folder where the roster file should be', w => { w.dirs(FILE) }, 'path: the roster path is not a plain file'],
]
for (const [name, setup, rule] of pathCases) {
  test(`${name} is refused, and nothing is created`, async ($, on) => {
    const w = world(on, setup)
    await start($)
    await brigade($)
    const before = [...w.nodes.keys()].sort()
    const r = await call($, GOOD)
    expect(r.ok).toBe(false)
    expect(r.text).toContain(rule)
    expect([...w.nodes.keys()].sort()).toEqual(before)
    expect(w.log.filter(l => l.startsWith('write '))).toEqual([])
  })
}

test("the pane's own read refuses a roster path with the wrong kind on the way, and says so", async ($, on) => {
  const w = world(on, pathCases[0]![1])
  await start($)
  await brigade($)
  await w.clock.settle()
  expect(w.errors).toContain(`Roster not shown: ${pathCases[0]![2]}`)
})

for (const [name, text] of [
  ['a file that is not a roster', 'not json at all, a secret'],
  ['a file holding {} (a hard link to another file)', '{}'],
  // Valid JSON whose check error would quote its key, if the refusal echoed it.
  ['a JSON file with a key of its own', '{"cards":[],"todos":[],"secret":"the owner\'s note"}'],
] as const) {
  test(`${name} at the roster path is refused, left unchanged, and not echoed`, async ($, on) => {
    const w = world(on, w => {
      w.dirs(BRIGADE)
      w.put(FILE, { type: 'file', data: { text } })
    })
    await start($)
    await brigade($)
    const r = await call($, GOOD)
    expect(r.ok).toBe(false)
    expect(r.text).toContain('not a roster: ')
    expect(lastNext).toContain('Ask the owner to delete that file')
    expect(r.text).not.toContain('secret')
    expect(w.text(FILE)).toBe(text)
  })
}

test('an existing roster is overwritten', async ($, on) => {
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.put(FILE, { type: 'file', data: { text: '{"cards":[],"todos":[]}' } })
  })
  await start($)
  await brigade($)
  expect((await call($, GOOD)).ok).toBe(true)
  expect(JSON.parse(w.text(FILE) ?? 'null')).toEqual(stamped(GOOD))
})

test('a reload offers the tool again, with the pane open or closed (GRIM-346)', async ($, on) => {
  const w = world(on)
  await start($)
  await ($ as any).session.start({ cwd: 'C:\\work', surface: null, isInteractive: false })
  expect(rosterOffers(w)).toEqual(['set_roster', 'set_roster'])
  await brigade($)
  await ($ as any).session.start({ cwd: 'C:\\work', surface: null, isInteractive: false })
  expect(rosterOffers(w)).toEqual(['set_roster', 'set_roster', 'set_roster', 'set_roster'])
})

test('a session id outside the engine\'s shape is refused', async ($, on) => {
  const w = world(on, w => {
    w.dirs(`${CONFIG}${SEP}plugins`)
    w.sid = 'not-an-id'
  })
  await start($)
  await brigade($)
  const r = await call($, GOOD)
  expect(r.ok).toBe(false)
  expect(r.text).toMatch(/path: .*session id/)
  expect(w.log.filter(l => l.startsWith('write '))).toEqual([])
})

// --- data folders -------------------------------------------------------------

test('with data absent the first write creates the missing folders and brigade', async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  expect((await call($, GOOD)).ok).toBe(true)
  expect(JSON.parse(w.text(FILE) ?? 'null')).toEqual(stamped(GOOD))
})

test('with the data id absent the first write creates it and brigade', async ($, on) => {
  const w = world(on, w => w.dirs(`${CONFIG}${SEP}plugins${SEP}data`))
  await start($)
  await brigade($)
  expect((await call($, GOOD)).ok).toBe(true)
  expect(w.text(FILE)).toBeDefined()
})

test('with plugins absent the call is refused', async ($, on) => {
  const w = world(on, () => {})
  await start($)
  await brigade($)
  const r = await call($, GOOD)
  expect(r.ok).toBe(false)
  expect(r.text).toContain('path: the config folder has no plugins folder')
  expect(w.log.filter(l => l.startsWith('write '))).toEqual([])
})

// --- Open in app --------------------------------------------------------------
//
// Spec v3 on #212, decision 5. A press is raised as the engine raises it, on
// the pane's button key: `open-<index>-<slug>` for a card, `go-<index>-<slug>`
// for a to-do's Open. The pane loads the seeded roster on /brigade. The
// pane runs no process of its own, so every process these tests see is an
// opener. The world is Windows, so the opener is
// explorer.exe; the host tests at the end change the host.

test('a press on a Desktop card asks the app to show it in a split, with that id and nothing else, and runs no explorer.exe', async ($, on) => {
  const w = await pane(on, $)
  w.mcp = () => answer('Opened session local_x in a split pane (pane 1) beside this one.\nSecond line.')
  await act(mounted, 'desktop', 'split-0-alpha')
  expect(w.mcpCalls).toEqual([{ server: 'ccd_window', tool: 'open_session_in', args: { session_id: DESKTOP, target: 'split' } }])
  expect(w.checks).toEqual([OPEN_TOOL])
  // The verdict is asked about the call as it will be made.
  expect(w.checkInputs).toEqual([{ session_id: DESKTOP, target: 'split' }])
  expect(explorer(w)).toEqual([])
  expect(w.toasts.at(-1)).toBe('Opened session local_x in a split pane (pane 1) beside this one.')
})

test("a to-do's Open takes the same route as its card", async ($, on) => {
  const w = await pane(on, $)
  await press($, 'go-0-t1')
  expect(w.mcpCalls.map(c => c.args)).toEqual([{ session_id: DESKTOP, target: 'split' }])
  expect(explorer(w)).toEqual([])
  w.mcp = () => answer('was not started from this session', true)
  await press($, 'go-0-t1')
  expect(explorer(w)).toEqual([['explorer.exe', LINK]])
})

for (const [name, tools] of [
  ['no tool at all, as in the terminal', []],
  ['a near name', [{ name: 'mcp__ccd_window__open_session_in_v2', description: '', mcp: true }]],
  ['the name with a space for the underscore', [{ name: 'mcp__ccd window__open_session_in', description: '', mcp: true }]],
  ['a list that is not a list', { name: OPEN_TOOL }],
] as const) {
  test(`a tool list with ${name} asks no verdict, makes no call and takes the link route`, async ($, on) => {
    const w = await pane(on, $)
    w.tools = tools
    await press($, 'go-0-t1')
    expect(w.checks).toEqual([])
    expect(w.mcpCalls).toEqual([])
    expect(explorer(w)).toEqual([['explorer.exe', LINK]])
    expect(w.toasts.at(-1)).toBe('Opening alpha in the app (1)')
  })
}

test('a rejected tool list, verdict or call each takes the link route, and none throws out of the press', async ($, on) => {
  const w = await pane(on, $)
  w.failList = true
  await press($, 'go-0-t1')
  expect(w.checks).toEqual([])
  w.failList = false
  w.failCheck = true
  await press($, 'go-0-t1')
  expect(w.checks).toEqual([OPEN_TOOL])
  expect(w.mcpCalls).toEqual([])
  w.failCheck = false
  w.mcp = () => ({ deny: 'no such server' })
  await press($, 'go-0-t1')
  expect(w.mcpCalls.length).toBe(1)
  expect(explorer(w)).toEqual([['explorer.exe', LINK], ['explorer.exe', LINK], ['explorer.exe', LINK]])
})

test("a deny and an ask naming a rule each skip the call; an ask naming none is a mode's and calls", async ($, on) => {
  const w = await pane(on, $)
  w.verdict = { decision: 'deny', reason: 'the owner denies it' }
  await press($, 'go-0-t1')
  w.verdict = { decision: 'ask', rule: 'mcp__ccd_window' }
  await press($, 'go-0-t1')
  expect(w.mcpCalls).toEqual([])
  expect(explorer(w).length).toBe(2)
  w.verdict = { decision: 'ask' }
  await press($, 'go-0-t1')
  expect(w.mcpCalls.length).toBe(1)
  expect(explorer(w).length).toBe(2)
})

test("the app's refusal takes the link route, and the toast says the app did not open it, in its words, cleaned", async ($, on) => {
  const w = await pane(on, $)
  w.mcp = () => answer('local_x was not started from this session\u{202E}, and this tool only arranges this session.\nMore.', true)
  await press($, 'go-0-t1')
  expect(explorer(w)).toEqual([['explorer.exe', LINK]])
  expect(w.toasts.slice(-2)).toEqual([
    'The app did not open it: local_x was not started from this session, and this tool only arranges this session.',
    'Opening alpha in the app (1)',
  ])
})

// Spec v3, Testing Decisions: one expected outcome for each untrusted answer.
for (const [name, value, outcome] of [
  ['isError absent', { content: [{ type: 'text', text: 'ok' }] }, 'link'],
  ['isError a string', { content: [{ type: 'text', text: 'ok' }], isError: 'false' }, 'link'],
  ['content not a list', { content: 'ok', isError: false }, 'link'],
  ['isError false with an empty list', { content: [], isError: false }, 'fixed'],
  ['isError false with a first block not of type text', { content: [{ type: 'image', data: '', mimeType: 'image/png' }], isError: false }, 'fixed'],
  ['isError false with a text block whose text is not a string', { content: [{ type: 'text', text: 7 }], isError: false }, 'fixed'],
  ['isError true with no text block', { content: [], isError: true }, 'link'],
] as const) {
  test(`an answer with ${name} ${outcome === 'link' ? 'takes the link route' : 'toasts the fixed line'}, and nothing throws`, async ($, on) => {
    const w = await pane(on, $)
    w.mcp = () => ({ value })
    await press($, 'go-0-t1')
    if (outcome === 'link') {
      expect(explorer(w)).toEqual([['explorer.exe', LINK]])
      expect(w.toasts.some(t => t.startsWith('The app did not open it'))).toBe(false)
    } else {
      expect(explorer(w)).toEqual([])
      expect(w.toasts.at(-1)).toBe('Opened in the app.')
    }
  })
}

test('tool text with controls, bidi marks or a long line reaches the toast cleaned and cut to 200 characters', async ($, on) => {
  const w = await pane(on, $)
  w.mcp = () => answer(`\u{1B}[31mOpened\u{7}\u{200B} \u{2066}split\u{2069}\t${'x'.repeat(400)}`)
  await press($, 'go-0-t1')
  const shown = w.toasts.at(-1) ?? ''
  expect(shown.startsWith('[31mOpened split xxx')).toBe(true)
  expect([...shown].length).toBe(200)
  expect(shown.endsWith('…')).toBe(true)
  expect(/[\u{0}-\u{1F}\u{7F}-\u{9F}\u{200B}\u{2066}\u{2069}]/u.test(shown)).toBe(false)
})

test('a call not answered within 5 seconds of the engine clock takes the link route', async ($, on) => {
  const w = await pane(on, $)
  let answerLate: (v: unknown) => void = () => {}
  w.mcp = () => new Promise(res => (answerLate = res))
  const pressed = press($, 'go-0-t1')
  await w.clock.advance(4999)
  expect(explorer(w)).toEqual([])
  await w.clock.advance(1)
  await pressed
  expect(explorer(w)).toEqual([['explorer.exe', LINK]])
  // The answer that comes after the fallback is dropped, unread.
  answerLate(answer('Opened late'))
  await w.clock.settle()
  expect(w.toasts.includes('Opened late')).toBe(false)
})

test('a second press on the same card while the first waits makes no second call; after it ends, a press calls again', async ($, on) => {
  const w = await pane(on, $)
  let release: (v: unknown) => void = () => {}
  w.mcp = () => new Promise(res => (release = res))
  const first = press($, 'go-0-t1')
  await w.clock.settle()
  await press($, 'go-0-t1')
  await press($, 'go-0-t1')
  expect(w.mcpCalls.length).toBe(1)
  expect(explorer(w)).toEqual([])
  release(answer('Opened'))
  await first
  w.mcp = () => answer('Opened again')
  await press($, 'go-0-t1')
  expect(w.mcpCalls.length).toBe(2)
  expect(w.toasts.at(-1)).toBe('Opened again')
})

test('a to-do tick still works while an Open in app press waits for the app', async ($, on) => {
  const w = await pane(on, $)
  let release: (v: unknown) => void = () => {}
  w.mcp = () => new Promise(res => (release = res))
  const first = press($, 'go-0-t1')
  await w.clock.settle()
  await press($, 'todo-0-t1')
  // The tick lands on the to-do pressed, while the first press still waits.
  expect(w.log.filter(l => l.startsWith('state ticking')).at(-1)).toContain('"t1"')
  expect(w.mcpCalls.length).toBe(1)
  expect(explorer(w)).toEqual([])
  release(answer('Opened'))
  await first
})

test('a card with only a url, or only a background id, makes no tool list and no call', async ($, on) => {
  // The background card's Remote Control link comes from its transcript, as
  // the pane's poll finds it, so its button is drawn too.
  const BG = '99999999-8888-7777-6666-555555555555'
  const w = await pane(on, $)
  liveRows(w, [{ name: 'gamma', status: 'idle', sessionId: BG, cwd: 'C:\\work', jobId: 'ab12cd34' }])
  w.put(`${CONFIG}${SEP}projects${SEP}C--work${SEP}${BG}.jsonl`, {
    type: 'file',
    data: { text: JSON.stringify({ type: 'system', subtype: 'bridge_status', url: 'https://claude.ai/code/session_BG1' }) },
  })
  w.dirs(`${CONFIG}${SEP}projects${SEP}C--work`)
  await w.clock.advance(10000)
  await act(mounted, 'desktop', 'open-1-beta')
  await act(mounted, 'desktop', 'open-2-gamma')
  expect(w.lists).toBe(0)
  expect(w.mcpCalls).toEqual([])
  expect(explorer(w)).toEqual([
    ['explorer.exe', 'claude://claude.ai/code/session_ABC123'],
    ['explorer.exe', 'claude://claude.ai/code/session_BG1'],
  ])
})

// No press can reach either call for such a card, since its button is never
// drawn; the shape rule itself is held in tests/brigade-roster-rules.test.mts.
test('a Desktop id outside the local_ shape draws no Open in app', async ($, on) => {
  await pane(on, $)
  expect(await has(mounted, 'desktop', 'open-0-alpha')).toBeDefined()
  expect(await has(mounted, 'desktop', 'open-3-delta')).toBeUndefined()
})
// The 5-second wait covers the whole tool route, the tool list and the
// verdict included, so a question that never comes back cannot hold the
// one-press mark.
for (const stalled of ['tool list', 'verdict'] as const) {
  test(`a ${stalled} that never answers takes the link route at 5 seconds, and the next press tries again`, async ($, on) => {
    const w = await pane(on, $)
    w.stall = stalled
    const pressed = press($, 'go-0-t1')
    await w.clock.advance(4999)
    expect(explorer(w)).toEqual([])
    await w.clock.advance(1)
    await pressed
    expect(explorer(w)).toEqual([['explorer.exe', LINK]])
    expect(w.mcpCalls).toEqual([])
    const before = w.lists
    const again = press($, 'go-0-t1')
    await w.clock.advance(5000)
    await again
    expect(w.lists).toBe(before + 1)
    expect(explorer(w).length).toBe(2)
  })
}
// Only where the Desktop app draws the session: in the terminal its server is
// absent, so a server of the same name would be the only one to answer.
for (const surfaces of [['terminal'], ['terminal', 'mobile'], []]) {
  test(`a session drawn on ${JSON.stringify(surfaces)} asks no tool list, makes no call and takes the link route`, async ($, on) => {
    const w = await pane(on, $)
    w.surfaces = surfaces
    w.verdict = { decision: 'allow' }
    await press($, 'go-0-t1')
    expect(w.lists).toBe(0)
    expect(w.checks).toEqual([])
    expect(w.mcpCalls).toEqual([])
    expect(explorer(w)).toEqual([['explorer.exe', LINK]])
  })
}

// --- Open in app by host ------------------------------------------------------
//
// Spec v4 on #220, decisions 1, 6 and 9. The link route's program follows the
// host the pane works out on each press; a host it cannot prove runs nothing.
const BG_LINK = 'claude://claude.ai/code/session_BG1'
const NO_OPENER = 'Open in app has no opener on this system.'

// The pane, with a card whose Remote Control link the roster holds: the mod opens that one itself. A link found in a
// transcript is the service's to open (GRIM-442), and its opener is tested in brigade/service/panel.test.mts.
const background = (on: On, $: any) =>
  pane(on, $, 'desktop', w => w.put(FILE, { type: 'file', data: { text: JSON.stringify({ ...SEEDED, cards: SEEDED.cards.map(c => (c.title === 'gamma' ? card('gamma', { url: 'https://claude.ai/code/session_BG1' }) : c)) }) } }))
// A card whose link is in its session's transcript: the service finds it, and the pane asks for it by the card's title.
async function linkFound(on: On, $: any) {
  const w = await pane(on, $)
  liveRows(w, [{ name: 'gamma', status: 'idle', sessionId: BG_ID, cwd: 'C:\\work', jobId: 'ab12cd34' }])
  w.dirs(`${CONFIG}${SEP}projects${SEP}C--work`)
  w.put(`${CONFIG}${SEP}projects${SEP}C--work${SEP}${BG_ID}.jsonl`, { type: 'file', data: { text: bridge('BG1') } })
  await w.clock.advance(11000)
  await w.clock.settle()
  return w
}

test('C98: Open of a card whose link the service found asks the service, and the link is nowhere in the pane', async ($, on) => {
  const w = await linkFound(on, $)
  await act(mounted, 'desktop', 'open-2-gamma')
  expect(w.opens).toEqual([JSON.stringify({ card: 'gamma' })])
  expect(openers(w)).toEqual([['explorer.exe', BG_LINK]])
  expect(w.toasts.at(-1)).toBe('Opening gamma in the app')
  expect(`${JSON.stringify(w.states)}${await textOf(mounted)}`.includes('BG1')).toBe(false)
  // The mod's own opener was not asked for: it looks for its host first.
  expect(w.probed).toEqual([])
})

test('C98: what the service refuses, or never answers, is told as that', async ($, on) => {
  const w = await linkFound(on, $)
  w.openSays = () => 'Refused: the app could not be opened on this machine.'
  await act(mounted, 'desktop', 'open-2-gamma')
  expect(w.toasts.at(-1)).toContain('the app could not be opened on this machine')
  w.openSays = () => UNREACHED
  await act(mounted, 'desktop', 'open-2-gamma')
  expect(w.toasts.at(-1)).toBe('The Brigade service did not answer, so gamma may not have opened.')
  expect(openers(w)).toEqual([])
})

test('C98: a second press while the service opens the same chat asks for nothing', async ($, on) => {
  const w = await linkFound(on, $)
  let release = () => {}
  w.openSays = () => new Promise(res => (release = () => res({})))
  const first = act(mounted, 'desktop', 'open-2-gamma')
  await w.clock.settle()
  await act(mounted, 'desktop', 'open-2-gamma')
  expect(w.opens.length).toBe(1)
  release()
  await first
  expect(w.toasts.at(-1)).toBe('Opening gamma in the app')
})

test('on macOS, a press on a background card with a Remote Control link runs /usr/bin/open with that link and nothing else', async ($, on) => {
  const w = await background(on, $)
  macos(w)
  await act(mounted, 'desktop', 'open-2-gamma')
  expect(openers(w)).toEqual([['/usr/bin/open', BG_LINK]])
  // Nothing else: the pane runs no other process.
  expect(w.procs).toEqual([['/usr/bin/open', BG_LINK]])
  expect(w.probed).toEqual([MAC_PROBE])
  expect(w.toasts.at(-1)).toBe('Opening gamma in the app (0)')
})

test('on Linux, the macOS probe is missing (ENOENT), the Linux probe runs, and the press runs /usr/bin/xdg-open', async ($, on) => {
  const w = await background(on, $)
  linux(w)
  await act(mounted, 'desktop', 'open-2-gamma')
  expect(w.probed).toEqual([MAC_PROBE, LINUX_PROBE])
  expect(openers(w)).toEqual([['/usr/bin/xdg-open', BG_LINK]])
  expect(w.toasts.at(-1)).toBe('Opening gamma in the app (0)')
})

test('on a system the pane cannot identify, a press runs nothing and says there is no opener', async ($, on) => {
  const w = await background(on, $)
  w.env = {}
  await act(mounted, 'desktop', 'open-2-gamma')
  expect(w.probed).toEqual([MAC_PROBE, LINUX_PROBE])
  expect(openers(w)).toEqual([])
  expect(w.toasts.at(-1)).toBe(NO_OPENER)
})

for (const env of [{ SystemRoot: 'C:\\Windows' }, { windir: 'C:\\Windows' }, { OS: 'Windows_NT' }] as Record<string, string>[]) {
  test(`Windows is known from ${Object.keys(env)[0]} alone, before any probe`, async ($, on) => {
    const w = await background(on, $)
    w.env = env
    w.probes = { [MAC_PROBE]: A_FILE }
    await act(mounted, 'desktop', 'open-2-gamma')
    expect(w.probed).toEqual([])
    expect(openers(w)).toEqual([['explorer.exe', BG_LINK]])
  })
}

test('an environment read that rejects means no host: no probe, no process, and the no-opener toast', async ($, on) => {
  const w = await background(on, $)
  w.failEnv = true
  w.probes = { [MAC_PROBE]: A_FILE }
  await act(mounted, 'desktop', 'open-2-gamma')
  expect(w.probed).toEqual([])
  expect(openers(w)).toEqual([])
  expect(w.toasts.at(-1)).toBe(NO_OPENER)
})

test('a probe that rejects other than as missing means no host, and the next probe is not asked', async ($, on) => {
  const w = await background(on, $)
  w.env = {}
  w.probes = { [MAC_PROBE]: { reject: 'EACCES: permission denied' }, [LINUX_PROBE]: A_FILE }
  await act(mounted, 'desktop', 'open-2-gamma')
  expect(w.probed).toEqual([MAC_PROBE])
  expect(openers(w)).toEqual([])
  expect(w.toasts.at(-1)).toBe(NO_OPENER)
})

for (const [name, probe] of [
  ['a folder', { kind: 'dir', size: 0, mtimeMs: 0, isLink: false }],
  ['something other than a file', { kind: 'other', size: 0, mtimeMs: 0, isLink: false }],
] as const) {
  test(`a probe that answers with ${name} means no host`, async ($, on) => {
    const w = await background(on, $)
    w.env = {}
    w.probes = { [MAC_PROBE]: probe, [LINUX_PROBE]: A_FILE }
    await act(mounted, 'desktop', 'open-2-gamma')
    expect(w.probed).toEqual([MAC_PROBE])
    expect(openers(w)).toEqual([])
    expect(w.toasts.at(-1)).toBe(NO_OPENER)
  })
}

test('on macOS, a Desktop card tries the tool route first, and runs /usr/bin/open only after it ends', async ($, on) => {
  const w = await pane(on, $)
  macos(w)
  w.mcp = () => answer('was not started from this session', true)
  await press($, 'go-0-t1')
  expect(w.order).toEqual(['mcp', 'run /usr/bin/open'])
  expect(openers(w)).toEqual([['/usr/bin/open', LINK]])
})

test('on macOS, a Desktop card the app opens runs no opener and reads no host', async ($, on) => {
  const w = await pane(on, $)
  macos(w)
  await press($, 'go-0-t1')
  expect(w.order).toEqual(['mcp'])
  expect(w.probed).toEqual([])
})

test('an opener that cannot start shows the could-not-open toast naming the program, never the rejection, and the press does not throw', async ($, on) => {
  const w = await background(on, $)
  macos(w)
  w.failRun = true
  await act(mounted, 'desktop', 'open-2-gamma')
  expect(openers(w)).toEqual([['/usr/bin/open', BG_LINK]])
  expect(w.toasts.at(-1)).toBe('Could not open gamma with /usr/bin/open.')
  expect(w.toasts.some(t => t.includes('SECRET_TOKEN') || t.includes('spawn failed'))).toBe(false)
})

test('the opener runs with a 15-second limit, and a second press on a link in flight starts nothing until it settles', async ($, on) => {
  const w = await background(on, $)
  linux(w)
  w.holdRun = true
  const first = act(mounted, 'desktop', 'open-2-gamma')
  await w.clock.settle()
  expect(openers(w)).toEqual([['/usr/bin/xdg-open', BG_LINK]])
  expect(w.inits[w.procs.findIndex(p => p[0] === '/usr/bin/xdg-open')]).toEqual({ timeoutMs: 15000 })
  await act(mounted, 'desktop', 'open-2-gamma')
  expect(openers(w).length).toBe(1)
  w.releaseRun()
  await first
  w.holdRun = false
  await act(mounted, 'desktop', 'open-2-gamma')
  expect(openers(w).length).toBe(2)
})

test('a press on another link runs while one link is in flight', async ($, on) => {
  const w = await background(on, $)
  macos(w)
  w.holdRun = true
  const first = act(mounted, 'desktop', 'open-2-gamma')
  await w.clock.settle()
  const second = act(mounted, 'desktop', 'open-1-beta')
  await w.clock.settle()
  expect(openers(w)).toEqual([['/usr/bin/open', BG_LINK], ['/usr/bin/open', 'claude://claude.ai/code/session_ABC123']])
  w.releaseRun()
  await Promise.all([first, second])
})

// Spec v4, decision 1: the Linux probe is held to the same checks as the
// macOS one, reached when the macOS probe file is missing.
for (const [name, probe] of [
  ['a folder', { kind: 'dir', size: 0, mtimeMs: 0, isLink: false }],
  ['a rejection other than missing', { reject: 'EACCES: permission denied' }],
] as const) {
  test(`with the macOS probe missing, a Linux probe that answers with ${name} means no host`, async ($, on) => {
    const w = await background(on, $)
    w.env = {}
    w.probes = { [LINUX_PROBE]: probe }
    await act(mounted, 'desktop', 'open-2-gamma')
    expect(w.probed).toEqual([MAC_PROBE, LINUX_PROBE])
    expect(openers(w)).toEqual([])
    expect(w.toasts.at(-1)).toBe(NO_OPENER)
  })
}

test('an OS variable that is not Windows_NT is not Windows: the probes run', async ($, on) => {
  const w = await background(on, $)
  macos(w)
  w.env = { OS: 'Darwin' }
  await act(mounted, 'desktop', 'open-2-gamma')
  expect(w.probed).toEqual([MAC_PROBE])
  expect(openers(w)).toEqual([['/usr/bin/open', BG_LINK]])
})

test('a Desktop card pressed again while its opener runs asks the app nothing and starts nothing', async ($, on) => {
  const w = await pane(on, $)
  macos(w)
  w.mcp = () => answer('was not started from this session', true)
  w.holdRun = true
  const first = press($, 'go-0-t1')
  await w.clock.settle()
  expect(w.mcpCalls.length).toBe(1)
  await press($, 'go-0-t1')
  expect(w.mcpCalls.length).toBe(1)
  expect(openers(w)).toEqual([['/usr/bin/open', LINK]])
  w.releaseRun()
  await first
})
// --- the usage image ----------------------------------------------------------

// A usage reading with rate limits and a breakdown, so the desktop draws the
// image: a pane with no reading draws "No reading yet" and no Svg at all.
const READING = {
  rateLimits: [
    { kind: 'five_hour', percentUsed: 64 },
    { kind: 'seven_day', percentUsed: 12 },
  ],
  context: {
    percent: 23,
    tokens: 46000,
    window: 200000,
    breakdown: {
      categories: [
        { name: 'System prompt', kind: 'used', tokens: 3100 },
        { name: 'Messages', kind: 'used', tokens: 40000 },
        { name: 'Free space', kind: 'free', tokens: 120000 },
        { name: 'Autocompact buffer', kind: 'buffer', tokens: 36900 },
      ],
    },
  },
}

// A roster holding every status, so a surface that refused any card's tree
// would fail the mount.
const EVERY_STATUS = {
  cards: [card('alpha', { status: 'idle' }), card('beta'), card('gamma', { status: 'done' }), card('delta', { status: 'stopped' })],
  todos: [{ id: 't1', text: 'look', session: 'alpha' }],
}

for (const surface of ['terminal', 'desktop'] as const) {
  test(`the pane mounts on ${surface} with a usage reading, and the surface refuses no part of the tree`, async ($, on) => {
    await pane(on, $, surface, w => {
      w.put(FILE, { type: 'file', data: { text: JSON.stringify(EVERY_STATUS) } })
      w.usage = READING
      w.surfaces = [surface]
    })
    // A tree the surface refuses skips the plugin's render, and the mount
    // above then rejects, naming the refusal (a Button given plain={false}
    // was seen to fail both surfaces this way); drawn() reads the tree drawn.
    expect(await mounted.drawn()).toBeDefined()
    // The pane draws the status strip and the to-do bar as images too (#256),
    // so the usage image is found by its alt, which starts "Usage:".
    const images = await mounted.findAll({ type: 'Svg' })
    const isUsage = (n: any) => n?.type === 'Svg' && String(n.props.alt).startsWith('Usage:')
    const image = images.find(isUsage)
    if (surface === 'desktop') {
      // Full width: no width prop, a fixed height, the markup in percentages,
      // and a column Box that grows around it.
      expect(image).toBeDefined()
      expect(image.props.width).toBeUndefined()
      expect(image.props.height).toBeGreaterThan(0)
      expect(image.props.source).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="100%" height="\d+">/)
      const boxes = await mounted.findAll({ type: 'Box' })
      const around = boxes.filter((b: any) => b.children.some(isUsage))
      expect(around.length).toBe(1)
      expect(around[0].props.flexGrow).toBe(1)
      expect(around[0].props.flexDirection).toBe('column')
      expect(around[0].props.alignItems).toBeUndefined()
    } else {
      // The terminal draws text rows: 20 eighth-block cells between dim marks.
      expect(images.length).toBe(0)
      // Three usage rows, Context and two rate limits, with two end marks
      // each. The to-do bar, drawn above them (#256), adds two marks and a
      // row of 20 cells; its one to-do is not done, so the row is blank.
      const marks = await mounted.findAll({ type: 'Text', text: /^[▕▏]$/ })
      expect(marks.length).toBe(8)
      for (const m of marks) expect(m.props.dimColor).toBe(true)
      const bars = await mounted.findAll({ type: 'Text', text: /^[█▏▎▍▌▋▊▉ ]{20}$/ })
      expect(bars.map((b: any) => b.text)).toEqual([' '.repeat(20), `████▋${' '.repeat(15)}`, `████████████▊${' '.repeat(7)}`, `██▍${' '.repeat(17)}`])
    }
  })
}

// --- the usage projection -------------------------------------------------------
//
// Spec revision 3 on #251, S10; ticket #275. The reading's reset times are set
// from the engine clock when the reading is asked for, so the projection
// draws. The test kit's clock does not move 30 s between the pane's readings,
// so the pane stores only one sample of its own; the session limit's samples
// are planted as another plugin would write them.

const MIN_MS = 60000
const projectedReading = (now: number) => ({
  rateLimits: [
    // 64% now, at 1% a minute from the planted samples: 100% in 36 minutes,
    // two hours before the reset in 156.
    { kind: 'five_hour', percentUsed: 64, resetsAt: new Date(now + 156 * MIN_MS).toISOString() },
    // 12% in the 4 days since the week began: 21% at the reset in 3 days.
    { kind: 'seven_day', percentUsed: 12, resetsAt: new Date(now + 3 * 1440 * MIN_MS).toISOString() },
    { kind: 'gateway_hour', percentUsed: 50, resetsAt: new Date(now + 30 * MIN_MS).toISOString() },
  ],
  context: READING.context,
})

for (const surface of ['terminal', 'desktop'] as const) {
  test(`${surface}: the pane mounts with a projection past 100%, a ░ or proj extension and a red "runs out about 2 hr early"`, async ($, on) => {
    const written: unknown[] = []
    await pane(on, $, surface, w => {
      w.put(FILE, { type: 'file', data: { text: JSON.stringify(EVERY_STATUS) } })
      w.surfaces = [surface]
      Object.defineProperty(w, 'usage', { get: () => projectedReading(w.clock.now()) })
      w.plant = (key, value) => {
        if (key !== 'samples') return value
        written.push(value)
        const now = w.clock.now()
        return [{ at: now - 20 * MIN_MS, percent: 44 }, { at: now, percent: 64 }]
      }
    })
    expect(await mounted.drawn()).toBeDefined()
    // The pane's own reading wrote one sample of the session limit, at the clock.
    expect(written.length).toBeGreaterThan(0)
    const first = written[0] as { at: unknown; percent: unknown }[]
    expect(first.length).toBe(1)
    expect(first[0].percent).toBe(64)
    expect(typeof first[0].at).toBe('number')
    await mounted.redraw(PANE_PROPS)
    if (surface === 'desktop') {
      const image = (await mounted.findAll({ type: 'Svg' })).find((n: any) => String(n.props.alt).startsWith('Usage:'))
      expect(image).toBeDefined()
      const source = String(image.props.source)
      expect(source).toContain('<rect class="proj" x="0" y="20" width="100%" height="6" rx="3"/>')
      expect(source).toContain('<text class="hot" x="100%" y="12" text-anchor="end">runs out about 2 hr early · 64%</text>')
      expect(source).toContain('<rect class="proj" x="0" y="58" width="21%" height="6" rx="3"/>')
      // The gateway's limit draws its bar and no projection.
      expect(source.match(/class="proj"/g)?.length).toBe(2)
      expect(String(image.props.alt)).toContain('Current session 64%, on pace for 220% at reset, runs out about 2 hr early')
    } else {
      // 64% is twelve full cells and one at six eighths; the projection fills
      // the rest, dim. 12% is two full cells and one at three eighths; 21% is
      // 4.2 cells, so one ░ cell, then 16 blanks.
      const ahead = await mounted.findAll({ type: 'Text', text: /^░+ *$/ })
      expect(ahead.map((t: any) => t.text)).toEqual(['░'.repeat(7), `░${' '.repeat(16)}`])
      for (const t of ahead) expect(t.props.dimColor).toBe(true)
      const late = await mounted.findAll({ type: 'Text', text: /^runs out about 2 hr early$/ })
      expect(late.length).toBe(1)
      expect(late[0].props.color).toBe('error')
      expect(late[0].props.dimColor).toBeUndefined()
      // The weekly limit and the gateway's keep their reset times, dim.
      const resets = await mounted.findAll({ type: 'Text', text: /^Resets in / })
      expect(resets.map((t: any) => t.props.dimColor)).toEqual([true, true])
    }
  })
}

// Samples another plugin rewrote into shapes the buffer check refuses. Each
// but the text is recent and rising, at least 5 minutes from oldest to newest,
// so it would draw a session-limit projection if the check let it through.
// One mount per test, so each shape is its own test.
const REFUSED_SAMPLES: [string, (now: number) => unknown][] = [
  ['text', () => 'x'],
  ['a time that is a numeric string', now => [{ at: now - 20 * MIN_MS, percent: 44 }, { at: String(now), percent: 64 }]],
  ['a percent over 100', now => [{ at: now - 20 * MIN_MS, percent: 44 }, { at: now, percent: 500 }]],
  ['121 samples', now => Array.from({ length: 121 }, (_, i) => ({ at: now - 20 * MIN_MS + i * 10000, percent: 44 + i * 0.1 }))],
  ['times going back', now => [{ at: now - 20 * MIN_MS, percent: 44 }, { at: now - 10 * MIN_MS, percent: 54 }, { at: now - 15 * MIN_MS, percent: 50 }, { at: now, percent: 64 }]],
]
for (const surface of ['terminal', 'desktop'] as const) {
  for (const [name, planted] of REFUSED_SAMPLES) {
    test(`${surface}: samples rewritten as ${name} draw no session-limit projection and throw nothing`, async ($, on) => {
      await pane(on, $, surface, w => {
        w.put(FILE, { type: 'file', data: { text: JSON.stringify(EVERY_STATUS) } })
        w.surfaces = [surface]
        Object.defineProperty(w, 'usage', { get: () => projectedReading(w.clock.now()) })
        w.plant = (key, value) => (key === 'samples' ? planted(w.clock.now()) : value)
      })
      expect(await mounted.drawn()).toBeDefined()
      if (surface === 'desktop') {
        const image = (await mounted.findAll({ type: 'Svg' })).find((n: any) => String(n.props.alt).startsWith('Usage:'))
        // The weekly projection only: the session limit's needs samples.
        expect(String(image.props.source).match(/class="proj"/g)?.length).toBe(1)
        expect(String(image.props.source)).not.toContain('runs out')
      } else {
        expect((await mounted.findAll({ type: 'Text', text: /runs out/ })).length).toBe(0)
        expect((await mounted.findAll({ type: 'Text', text: /^░+ *$/ })).length).toBe(1)
      }
    })
  }
}

// --- the groups and their folds --------------------------------
//
// Spec revision 3 on #250, S5 and S10; ticket #254. Each test runs on both
// surfaces. A tree a surface refuses comes back from the mount, never in the
// transcript, so every mount here is read for its drawn text as well.
const D2 = 'local_22222222-2222-2222-2222-222222222222'
const D3 = 'local_33333333-3333-3333-3333-333333333333'
// --- issue 545, row 11: an idle card stays in its normal group --------------------------------------
for (const surface of SURFACES) {
  test(`545 row 11, ${surface}: idle cards draw under Working in roster order, and Waiting on you holds to-dos only`, async ($, on) => {
    await grouped(on, $, { ...ALL, todos: [{ id: 't1', text: 'look at it' }] })
    const m = await mountOn($, surface)
    const text = await groupsOf(m)
    const at = (s: string) => text.indexOf(s)
    // Working holds work-one, need-one and need-two (3), in roster order; Waiting on you counts the one to-do.
    expect(text.includes('▾ Working and idle 3')).toBe(true)
    expect(text.includes('▾ Waiting on you 1')).toBe(true)
    expect(at('▾ Working and idle 3')).toBeLessThan(at('work-one'))
    expect(at('work-one')).toBeLessThan(at('need-one'))
    expect(at('need-one')).toBeLessThan(at('need-two'))
    expect(at('▾ Waiting on you 1')).toBeLessThan(at('look at it'))
    expect(at('look at it')).toBeLessThan(at('▾ Working and idle 3'))
    expect((await groupText(m, 'Waiting on you')).includes('need-one')).toBe(false)
  })
}

test('545 row 11: the Desktop card draws its work line, the reason a session needs the owner', async ($, on) => {
  await grouped(on, $, { cards: [card('need-one', { status: 'idle', work: 'Plan 3 idler yes before the merge' })], todos: [] })
  const m = await mountOn($, 'desktop')
  expect((await textOf(m)).includes('Plan 3 idler yes before the merge')).toBe(true)
})

// Three titles that fold to one slug, `ab`, one in NEEDS YOU and two in
// DONE · STOPPED: a group-local index would give the first done or stopped card
// index 0, which is the idle card's place in the roster.
const SAME_SLUG = {
  cards: [
    card('A-b', { status: 'idle', desktopId: D1 }),
    card('a b', { status: 'done', desktopId: D2 }),
    card('AB!', { status: 'stopped', desktopId: D3 }),
  ],
  todos: [],
}
for (const surface of SURFACES) {
  test(`${surface}: cards sit under Working in roster order, then a folded Done and stopped bar, after an empty Waiting on you`, async ($, on) => {
    await grouped(on, $, ALL)
    const m = await mountOn($, surface)
    const text = await groupsOf(m)
    // The tree was drawn, not refused: its section bars are there, in order.
    const at = (s: string) => text.indexOf(s)
    expect(text.startsWith('▾ Waiting on you 0')).toBe(true)
    expect(at('▾ Waiting on you 0')).toBeLessThan(at('▾ Working and idle 3'))
    expect(at('▾ Working and idle 3')).toBeLessThan(at('work-one'))
    expect(at('work-one')).toBeLessThan(at('need-one'))
    expect(at('need-one')).toBeLessThan(at('need-two'))
    expect(at('need-two')).toBeLessThan(at('▸ Done and stopped 2'))
    // Closed on open: the done and stopped cards are not drawn.
    expect(text.includes('done-one')).toBe(false)
    expect(text.includes('stop-one')).toBe(false)
    // No Brigade heading, and no roster path.
    expect((await textOf(m)).includes('Brigade')).toBe(false)
    expect((await textOf(m)).includes('plugins')).toBe(false)
    expect(await m.find({ key: 'grp-finished' })).toBeDefined()
    // Colour comes from the status Map: the terminal draws the status glyph
    // in its key, Desktop a dot or circle in its key.
    const drawn = (await m.findAll({})) as Drawn[]
    const idleMark = '○'
    expect(drawn.filter(n => n.type === 'Text' && n.text === idleMark && n.props.color === 'warning').length).toBe(2)
    const working = surface === 'terminal' ? '◐' : '○'
    expect(drawn.find(n => n.type === 'Text' && n.text === working && n.props.color !== 'warning')?.props.color).toBe('suggestion')
    const bar = boxAround(drawn, (c: any) => c?.props?.key === 'grp-finished')
    const title = (t: string) => drawn.find(n => n.type === 'Text' && n.text === t)
    if (surface === 'desktop') {
      // A rounded fill: a round border in the fill's own grey.
      expect([bar?.props.borderStyle, bar?.props.borderColor, bar?.props.backgroundColor]).toEqual(['round', '#2b2b2a', '#2b2b2a'])
      // An idle card's mark is its ○ glyph, full size and amber with no checkbox; a working
      // card's is its checkbox, a circle in the status colour, since #396. An idle title is bold.
      for (const dot of drawn.filter(n => n.type === 'Text' && n.text === '○' && n.props.color === 'warning')) expect(dot.props.size).toBeUndefined()
      expect(drawn.some(n => n.type === 'Text' && n.text === '○' && n.props.color === 'suggestion')).toBe(true)
      expect(drawn.some(n => n.type === 'Button' && String(n.props.key).startsWith('pick-') && n.props.label === '○')).toBe(true)
      expect(title('need-one')?.props.weight).toBe('bold')
      expect(title('work-one')?.props.weight).toBe('semibold')
    } else {
      expect(bar?.props.backgroundColor).toBeUndefined()
    }
  })

  test(`${surface}: an empty group shows its quiet hint`, async ($, on) => {
    await grouped(on, $, { cards: [card('only', { status: 'done' })], todos: [] })
    const m = await mountOn($, surface)
    const text = await textOf(m)
    expect(text.includes('▸ Done and stopped 1')).toBe(true)
    expect(text.includes('Decisions and reviews.')).toBe(true)
    expect(text.includes('No session is working.')).toBe(true)
    expect(text.includes('No cards in the roster yet.')).toBe(false)
    // A folded group shows no hint: its cards stay out of sight.
    expect(text.includes('Sessions the owner closed.')).toBe(false)
  })

  test(`${surface}: a roster with no cards says there are none, and each group shows its hint`, async ($, on) => {
    await grouped(on, $, { cards: [], todos: [] })
    const text = await textOf(await mountOn($, surface))
    expect(text.includes('No cards in the roster yet.')).toBe(true)
    for (const hint of ['Decisions and reviews.', 'No session is working.']) expect(text.includes(hint)).toBe(true)
  })

  test(`${surface}: a press on the Done and stopped bar opens it, and a second press folds it`, async ($, on) => {
    await grouped(on, $, ALL)
    const m = await mountOn($, surface)
    await m.press({ key: 'grp-finished' })
    const opened = await groupsOf(m)
    expect(opened.includes('▾ Done and stopped 2')).toBe(true)
    expect(opened.indexOf('▾ Done and stopped')).toBeLessThan(opened.indexOf('done-one'))
    expect(opened.indexOf('done-one')).toBeLessThan(opened.indexOf('stop-one'))
    if (surface === 'terminal') {
      // The idle cards above draw ○; the finished ones below draw ✓ and –.
      expect(opened.slice(opened.indexOf('▾ Done and stopped')).includes('○')).toBe(false)
      expect(opened.includes('✓')).toBe(true)
      expect(opened.includes('–')).toBe(true)
    } else {
      // Desktop: a circle, the card's checkbox, in each finished status's
      // own colour.
      const drawn = (await m.findAll({ type: 'Text', text: '○' })) as { props: Record<string, unknown> }[]
      const colors = drawn.map(n => n.props.color)
      expect(colors.includes('success')).toBe(true)
      expect(colors.includes('inactive')).toBe(true)
    }
    await m.press({ key: 'grp-finished' })
    const closed = await groupsOf(m)
    expect(closed.includes('▸ Done and stopped 2')).toBe(true)
    expect(closed.includes('done-one')).toBe(false)
  })

  test(`${surface}: any group folds on a press of its bar, and the others stay`, async ($, on) => {
    await grouped(on, $, ALL)
    const m = await mountOn($, surface)
    await m.press({ key: 'grp-working' })
    const text = await groupsOf(m)
    expect(text.includes('▸ Working and idle 3')).toBe(true)
    expect(text.includes('work-one')).toBe(false)
    expect(text.includes('need-one')).toBe(false)
    expect(text.includes('▾ Waiting on you 0')).toBe(true)
    await m.press({ key: 'grp-waiting' })
    const both = await groupsOf(m)
    expect(both.includes('▸ Waiting on you 0')).toBe(true)
    expect(both.includes('▸ Working and idle 3')).toBe(true)
  })

  test(`${surface}: Done and stopped starts folded each time the pane opens`, async ($, on) => {
    const w = await grouped(on, $, ALL)
    const m = await mountOn($, surface)
    await m.press({ key: 'grp-finished' })
    await m.press({ key: 'grp-working' })
    expect((await groupsOf(m)).includes('▾ Done and stopped')).toBe(true)
    // The pane goes from the engine's list; the next roster tick sees it and
    // stops every read. Then the owner opens it again.
    w.open = false
    await w.clock.advance(5000)
    await brigade($)
    await w.clock.settle()
    const text = await groupsOf(m)
    expect(text.includes('▸ Done and stopped 2')).toBe(true)
    expect(text.includes('▾ Working and idle 3')).toBe(true)
  })

  test(`${surface}: a second /brigade while the pane is open folds Done and stopped too`, async ($, on) => {
    await grouped(on, $, ALL)
    const m = await mountOn($, surface)
    await m.press({ key: 'grp-finished' })
    expect((await groupsOf(m)).includes('▾ Done and stopped')).toBe(true)
    await brigade($)
    expect((await groupsOf(m)).includes('▸ Done and stopped 2')).toBe(true)
  })

  for (const planted of [['__proto__', 'constructor', 'toString'], 'finished', 5, [5, null, {}, 'Finished']] as const) {
    test(`${surface}: a stored folds value of ${JSON.stringify(planted)} folds nothing, and the pane still draws`, async ($, on) => {
      await grouped(on, $, ALL, (key, value) => (key === 'folded' ? planted : value))
      const m = await mountOn($, surface)
      const text = await groupsOf(m)
      expect(text.includes('▾ Done and stopped 2')).toBe(true)
      expect(text.includes('done-one')).toBe(true)
      expect(text.includes('need-one')).toBe(true)
    })
  }

  test(`${surface}: the Done and stopped bar counts the reports of its cards, and an open card's report line uses →`, async ($, on) => {
    await grouped(on, $, ALL)
    const send = (from: string, text: string) =>
      $.session.receive({ origin: { kind: 'peer' }, text: `<cross-session-message from="${from}">\n${text}\n</cross-session-message>` })
    await send('done-one', 'finished the slice')
    await send('stop-one', 'stopped at a gate')
    await send('done-one', 'one more thing')
    await send('work-one', 'still going')
    const m = await mountOn($, surface)
    expect((await groupsOf(m)).includes('▸ Done and stopped 2 · 3 reports')).toBe(true)
    await m.press({ key: 'grp-finished' })
    const text = await groupsOf(m)
    expect(text.includes('→ one more thing')).toBe(true)
    // The line carries the report's time.
    expect(/\d\d:\d\d → one more thing/.test(text)).toBe(true)
    expect(text.includes('→ still going')).toBe(true)
    expect(text.includes('↳')).toBe(false)
  })

  test(`${surface}: titles that fold to one slug in different groups keep their roster index, so each press acts on its own card`, async ($, on) => {
    const w = await grouped(on, $, SAME_SLUG)
    const m = await mountOn($, surface)
    await m.press({ key: 'grp-finished' })
    await m.redraw(PANE_PROPS)
    expect(await has(m, surface, 'dismiss-1-ab')).toBeDefined()
    expect(await has(m, surface, 'dismiss-2-ab')).toBeDefined()
    // The group-local place of the first done or stopped card is 0: its key is the roster index 1, so
    // place 0 is the waiting card's, which has Open, and Dismiss on Desktop only (issue 513, S9).
    expect((await has(m, surface, 'dismiss-0-ab')) !== undefined).toBe(surface === 'desktop')
    expect(await has(m, surface, 'open-0-ab')).toBeDefined()
    // The waiting card draws under Working (issue 545, row 11), so the Working bar shows no hint.
    expect((await groupsOf(m)).includes('No session is working.')).toBe(false)
    // Desktop's menu splits (the tool route alone); the terminal's Open tries the split, then the link.
    await act(m, surface, surface === 'desktop' ? 'split-1-ab' : 'open-1-ab')
    await act(m, surface, surface === 'desktop' ? 'split-0-ab' : 'open-0-ab')
    expect(w.mcpCalls.map(c => c.args.session_id)).toEqual([D2, D1])
    await act(m, surface, 'dismiss-1-ab')
    const after = await groupsOf(m)
    expect(after.includes('a b')).toBe(false)
    expect(after.includes('A-b')).toBe(true)
    expect(after.includes('AB!')).toBe(true)
    await act(m, surface, 'dismiss-2-ab')
    const last = await groupsOf(m)
    expect(last.includes('AB!')).toBe(false)
    expect(last.includes('A-b')).toBe(true)
  })

  test(`${surface}: a stored card with a hostile or unknown status draws in no group, and the pane still draws`, async ($, on) => {
    const bad = ['__proto__', 'constructor', 'paused', 5, null, { done: true }]
    const w = await grouped(on, $, ALL, (key, value) =>
      key === 'roster'
        ? { ...value, cards: [...(value?.cards ?? []), ...bad.map((status, i) => ({ ...card(`odd-${i}`), status }))] }
        : value,
    )
    // The plant reached the stored roster: five good cards and six odd ones.
    expect((w.roster.at(-1) as any).cards.length).toBe(11)
    const m = await mountOn($, surface)
    await m.press({ key: 'grp-finished' })
    const text = await textOf(m)
    expect(text.includes('▾ Working and idle 3')).toBe(true)
    expect(text.includes('▾ Done and stopped 2')).toBe(true)
    expect(text.includes('odd-')).toBe(false)
    expect(text.includes('__proto__')).toBe(false)
    expect(text.includes('paused')).toBe(false)
  })
}

// --- the cache bar ---------------------------------------------------------------
//
// Spec revision 3 on #250, S6 and S8; ticket #257. The warmth records and live
// states are planted as the live poll stores them: the poll runs again on
// its 10 s timer after the clock is read, so each record's time is set from
// the clock the render reads. Each test runs on both surfaces.
// Cards for every row of S6's table, and a done and a stopped card whose
// records would draw a bar if they were drawn.
const CACHED = {
  cards: [
    card('need-cold', { status: 'idle' }),
    card('need-amber', { status: 'idle' }),
    card('work-busy', { status: 'working' }),
    card('work-unknown', { status: 'working' }),
    card('done-one', { status: 'done' }),
    card('stop-one', { status: 'stopped' }),
  ],
  todos: [],
}
const LIVE: Record<string, string> = { 'need-cold': 'idle', 'need-amber': 'idle', 'work-busy': 'busy', 'work-unknown': 'idle', 'done-one': 'idle', 'stop-one': 'idle' }

// Plants the live states and warmth records once the clock is known, then
// runs one more poll so they are stored. Resolves the render's clock.
async function cached(on: On, $: any, roster: unknown, records: (now: number) => unknown[], live: Record<string, string> = LIVE) {
  let now: number | undefined
  const w = await grouped(on, $, roster, (key, value) => {
    if (now === undefined) return value
    if (key === 'warmth') return records(now)
    if (key === 'live') return Object.entries(live).map(([name, v]) => ({ name, value: v }))
    return value
  })
  now = w.clock.now() + 10000
  await w.clock.advance(10000)
  await w.clock.settle()
  return w
}
const RECORDS = (now: number) => [
  warmCall('need-cold', 70 * MINUTE, now, 182400),
  warmCall('need-amber', 48 * MINUTE, now),
  warmCall('work-busy', 10 * MINUTE, now),
  warmCall('work-unknown', 10 * MINUTE, now, 150000, null),
  warmCall('done-one', 70 * MINUTE, now, 182400),
  warmCall('stop-one', 48 * MINUTE, now),
]

for (const surface of SURFACES) {
  test(`${surface}: idle and working cards draw ◆ cache, a bar and its short text with the time left, the size on a bare context row, and no nudge (581 C8)`, async ($, on) => {
    await cached(on, $, CACHED, RECORDS)
    const m = await mountOn($, surface)
    const all = await nodes(m)
    const text = String(all[0]?.text ?? '')
    // Three bars: cold, amber and working. The card with no known window
    // keeps warmthLine's text, dim.
    expect(texts(all, '◆ cache').length).toBe(3)
    // The short text holds only the time left, where a working card reads
    // "warm (working)": the header already says idle (owner, from chat,
    // reversing q2 on #287). The dim line under the bar is gone.
    for (const [short, tone] of [['cold', 'error'], ['cold in 12 min', 'warning'], ['warm (working)', 'success']] as const) {
      const found = texts(all, short)
      expect(found.length).toBe(1)
      expect(found[0]?.props.color).toBe(tone)
    }
    for (const gone of ['idle 1 hr 10 min · 182k context', 'idle 48 min · 150k context', '150k context']) {
      expect(texts(all, gone).length).toBe(0)
    }
    // These records give no model window, so no meter: each bar's card keeps
    // a ◆ context row with the size alone, uncoloured (head chef's decision
    // on #287).
    expect(texts(all, '◆ context').length).toBe(3)
    // The bare context row keeps the bar's room, so its size stays in the
    // value column: a growing Box on desktop, 18 cells of space on the
    // terminal.
    const bare = all.filter(b => b.type === 'Box' && b.props.flexDirection === 'row' && spoken(b.children[0]) === '◆ context' && b.children.length === 3 && !b.children[1].children?.some((c: any) => c?.type === 'Svg') && !/[▕▏]/.test(spoken(b.children[1])))
    expect(bare.length).toBeGreaterThan(0)
    for (const row of bare) {
      const room = row.children[1]
      if (surface === 'desktop') expect([room.props.flexGrow, room.props.minWidth]).toEqual([1, 8])
      else expect(spoken(room)).toBe(' '.repeat(18))
      // The size starts one gap after the bar's room, as the values above do.
      expect(row.children[2].props.justifyContent).toBe('flex-start')
      // On desktop it takes its own width, as the values above do.
      if (surface === 'desktop') expect('width' in row.children[2].props).toBe(false)
    }
    // On the terminal the size's width is its block's widest value text.
    const isBare = (r: any) => r?.type === 'Box' && r.props.flexDirection === 'row' && spoken(r.children[0]) === '◆ context' && r.children.length === 3 && !/[▕▏]/.test(spoken(r.children[1]))
    const bareBlocks = all.filter(b => b.type === 'Box' && b.props.flexDirection === 'column' && b.children?.some(isBare))
    expect(bareBlocks.length).toBe(bare.length)
    for (const block of bareBlocks) {
      const rows = block.children.filter((r: any) => r?.type === 'Box' && r.props.flexDirection === 'row')
      const widest = Math.max(...rows.map((r: any) => spoken(r.children.at(-1)).length))
      const size = rows.find(isBare).children[2]
      if (surface === 'desktop') expect('width' in size.props).toBe(false)
      else expect(size.props.width).toBe(widest)
    }
    for (const [size, n] of [['182k', 1], ['150k', 2]] as const) {
      const found = texts(all, size)
      expect(found.length).toBe(n)
      for (const f of found) expect(f.props.color).toBeUndefined()
    }
    const unknown = texts(all, '◆ cache window unknown · idle 10 min · 150k context')
    expect(unknown.length).toBe(1)
    expect(unknown[0]?.props.dimColor).toBe(true)
    // One row after the cache block: the bar row and its context row, or the
    // dim line alone, sit in a column Box with a bottom margin of one row.
    const said = (n: any): string => (typeof n === 'string' ? n : n?.text ?? (n?.children ?? []).map(said).join(''))
    const blocks = all.filter(b => b.type === 'Box' && b.props.flexDirection === 'column' && b.props.marginBottom === 1)
    const firsts = blocks.map(b => b.children[0])
    expect(firsts.filter((f: any) => f?.type === 'Box' && said(f).startsWith('◆ cache')).length).toBe(3)
    expect(firsts.filter((f: any) => f?.type === 'Text' && said(f) === '◆ cache window unknown · idle 10 min · 150k context').length).toBe(1)
    // Each block holds its lines and nothing else: no nudge under any of them.
    const COLD_NUDGE = 'Replying re-reads about 182k tokens at full price. Consider a hand-off through the issue to a fresh session.'
    const AMBER_NUDGE = 'Reply within 12 min to keep the cache.'
    const cacheBlocks = blocks.filter(b => said(b.children[0]).startsWith('◆ cache'))
    // The terminal's bare row pads the bar's room with spaces; drop them.
    expect(cacheBlocks.map(b => b.children.slice(1).map((c: any) => said(c).replace(/ {2,}/g, ''))).sort()).toEqual(
      [
        [],
        ['◆ context150k'],
        ['◆ context182k'],
        ['◆ context150k'],
      ].sort(),
    )
    // The cache block sits under the card's row, which holds its title.
    // Each of the four shown cards draws its title before its cache block.
    const phaseAt = all.flatMap((n, k) => (n.type === 'Text' && ['need-cold', 'need-amber', 'work-busy', 'work-unknown'].includes(String(n.text)) ? [k] : []))
    const cacheAt = all.flatMap((n, k) => (n.type === 'Text' && n.text === '◆ cache' ? [k] : []))
    expect(phaseAt.length).toBe(4)
    expect(cacheAt.length).toBe(3)
    for (const c of cacheAt) expect(phaseAt.filter(k => k < c).length).toBeGreaterThan(0)
    expect(phaseAt[0]).toBeLessThan(cacheAt[0] as number)
    // The old one-line ◆ text is gone where a bar draws.
    expect(text.includes('◆ cache cold ·')).toBe(false)
    expect(text.includes('◆ cache warm ·')).toBe(false)
    // No card draws either nudge, whatever its status, tokens or window.
    for (const nudge of [COLD_NUDGE, AMBER_NUDGE]) expect(texts(all, nudge).length).toBe(0)
    expect(text.includes('Reply within')).toBe(false)
    expect(text.includes('hand-off through the issue')).toBe(false)
    const images = all.filter(n => n.type === 'Svg' && String(n.props.alt).startsWith('Cache'))
    if (surface === 'desktop') {
      expect(images.map(n => n.props.alt).sort()).toEqual(['Cache cold', 'Cache cold in 12 min', 'Cache warm (working)'])
      for (const image of images) {
        // Full width: no width prop, a fixed height, the markup in
        // percentages, no clip and no id.
        expect(image.props.width).toBeUndefined()
        expect(image.props.height).toBeGreaterThan(0)
        expect(image.props.source).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="100%" height="\d+">/)
        expect(image.props.source.includes('clip')).toBe(false)
        expect(image.props.source.includes(' id=')).toBe(false)
      }
      // Each image sits in a column Box that grows, with a minimum width,
      // between the label and the text, which do not shrink.
      const around = all.filter(b => b.type === 'Box' && b.children.some((c: any) => c?.type === 'Svg' && String(c.props.alt).startsWith('Cache')))
      expect(around.length).toBe(3)
      for (const b of around) {
        expect(b.props.flexDirection).toBe('column')
        expect(b.props.flexGrow).toBe(1)
        expect(b.props.minWidth).toBe(8)
      }
      const holdsBar = (c: any) => c?.type === 'Box' && (c.children ?? []).some((cc: any) => cc?.type === 'Svg' && String(cc.props.alt).startsWith('Cache'))
      const rows = all.filter(b => b.type === 'Box' && b.props.flexDirection === 'row' && b.children.some(holdsBar))
      expect(rows.length).toBe(3)
      for (const row of rows) {
        const [label, , short] = row.children as Drawn[]
        expect(label?.props.flexShrink).toBe(0)
        expect(short?.props.flexShrink).toBe(0)
      }
    } else {
      expect(images.length).toBe(0)
      // 16 eighth-block cells in the tone's colour, between dim end marks.
      const bars = (await m.findAll({ type: 'Text', text: /^[█▏▎▍▌▋▊▉ ]{16}$/ })) as Drawn[]
      // The working card's comes first: Working and idle draws its working cards above the rest (GRIM-530).
      expect(bars.map(b => [b.text, b.props.color])).toEqual([
        ['█'.repeat(16), 'success'],
        [`▏${' '.repeat(15)}`, 'error'],
        [`███▎${' '.repeat(12)}`, 'warning'],
      ])
    }
  })

  test(`${surface}: done and stopped cards draw no ◆ line, bar or nudge`, async ($, on) => {
    await cached(on, $, CACHED, RECORDS)
    const m = await mountOn($, surface)
    await m.press({ key: 'grp-finished' })
    const all = await nodes(m)
    const text = String(all[0]?.text ?? '')
    // The group is open: its cards are drawn.
    expect(text.includes('done-one')).toBe(true)
    expect(text.includes('stop-one')).toBe(true)
    // Still three bars and one unknown line, all from the idle and
    // working cards, with no nudge under any of them (581 C8).
    expect(texts(all, '◆ cache').length).toBe(3)
    // Three bars, each with its bare ◆ context row, and one unknown line.
    expect(text.split('◆').length - 1).toBe(7)
    expect(text.split('Replying re-reads').length - 1).toBe(0)
    expect(text.split('Reply within').length - 1).toBe(0)
    const from = text.indexOf('▾ Done and stopped')
    expect(from).toBeGreaterThan(-1)
    const finished = text.slice(from)
    expect(finished.includes('◆')).toBe(false)
    expect(finished.includes('context')).toBe(false)
    expect(all.filter(n => n.type === 'Svg' && String(n.props.alt).startsWith('Cache')).length).toBe(surface === 'desktop' ? 3 : 0)
  })

  test(`${surface}: a hostile card title never reaches a cache bar's source or alt, and the pane still draws`, async ($, on) => {
    await cached(
      on,
      $,
      { cards: [card('plain', { status: 'idle' }), card(HOSTILE_TITLE, { status: 'idle' })], todos: [] },
      now => [warmCall(HOSTILE_TITLE, 48 * MINUTE, now), warmCall('plain', 10 * MINUTE, now)],
      { [HOSTILE_TITLE]: 'idle', plain: 'idle' },
    )
    const m = await mountOn($, surface)
    const all = await nodes(m)
    expect(texts(all, '◆ cache').length).toBe(2)
    const images = all.filter(n => n.type === 'Svg' && String(n.props.alt).startsWith('Cache'))
    expect(images.length).toBe(surface === 'desktop' ? 2 : 0)
    for (const image of images) {
      for (const out of [String(image.props.source), String(image.props.alt)]) {
        for (const piece of ['script', '<b>', '&amp;amp;', 'plain', 'q"']) expect(out.includes(piece)).toBe(false)
      }
    }
  })

  test(`${surface}: "idle" on a working card is bold and amber; on an idle card amber alone, and "busy" unchanged (owner decision q1 A on #287)`, async ($, on) => {
    await cached(on, $, CACHED, RECORDS)
    const m = await mountOn($, surface)
    const all = await nodes(m)
    // work-unknown is a working card gone idle; need-cold and need-amber are
    // idle idle cards; the finished group is closed.
    const idle = texts(all, 'idle')
    expect(idle.length).toBe(3)
    for (const t of idle) expect(t.props.color).toBe('warning')
    expect(idle.filter(t => t.props.bold === true).length).toBe(1)
    const title = all.findIndex(n => n.type === 'Text' && n.text === 'work-unknown')
    const bold = all.findIndex(n => n.type === 'Text' && n.text === 'idle' && n.props.bold === true)
    expect(bold).toBeGreaterThan(title)
    expect(all.findIndex((n, k) => k > title && n.type === 'Text' && n.text === 'idle')).toBe(bold)
    const busy = texts(all, 'busy')
    expect(busy.map(t => [t.props.color, t.props.bold])).toEqual([['success', undefined]])
  })
}

// --- the top row, the status strip and the to-do bar --------------------
//
// Spec revision 3 on #250, S2, S3, S4 and S8; ticket #256. Each test runs on
// both surfaces: Desktop draws the strip and the bar as images, the terminal
// as cells of text.
// The terminal strip: its runs, each a Text of `█` in a status's colour.
const runsOf = (nodes: Drawn[]) => nodes.filter(n => n.type === 'Text' && typeof n.props.color === 'string' && /^█+$/.test(n.text ?? ''))
const TODOS = [
  { id: 't1', text: 'first' },
  { id: 't2', text: 'second' },
  { id: 't3', text: 'third' },
]
const LEGEND = '◐ 1 working  ○ 2 idle  ✓ 1 done  – 1 stopped'

for (const surface of SURFACES) {
  test(`${surface}: the top row counts the shown cards, then the strip, its legend and the to-do bar, above Waiting on you`, async ($, on) => {
    await grouped(on, $, { ...ALL, todos: TODOS })
    const m = await mountOn($, surface)
    const nodes = await drawnOf(m)
    const text = await textOf(m)
    // No Brigade heading: the pane's own title names it. The count is the top row's.
    expect(text.includes('Brigade')).toBe(false)
    const count = nodes.find(n => n.type === 'Text' && n.text === '5 sessions')
    // The count is the top row's, in the prototype's medium weight (it was dim under the old heading).
    expect(count?.props.weight).toBe('medium')
    // The legend: each status with its glyph, count and word, in its colour,
    // in the Map's order.
    const legend = nodes.find(n => n.type === 'Text' && n.text === LEGEND)
    expect(legend).toBeDefined()
    // The line's own Text holds the entries, each a Text in its colour.
    const colours = nodes.filter(n => n.type === 'Text' && n.text !== LEGEND && /^ *[◐○✓–] \d+ /.test(n.text ?? '')).map(n => n.props.color)
    expect(colours).toEqual(['suggestion', 'warning', 'success', 'inactive'])
    expect(text.indexOf('5 sessions')).toBeLessThan(text.indexOf(LEGEND))
    expect(text.indexOf(LEGEND)).toBeLessThan(text.indexOf('To-dos'))
    expect(text.indexOf('0 of 3 done')).toBeLessThan(text.indexOf('Waiting on you'))
    const done = nodes.find(n => n.type === 'Text' && n.text === '0 of 3 done')
    expect(done?.props.dimColor).toBe(true)
    // The text beside the bar sits in a Box that does not shrink.
    // A Box's children are the raw tree: a Text holds its text in children.
    expect(boxAround(nodes, c => c?.type === 'Text' && c.children?.[0] === '0 of 3 done')?.props.flexShrink).toBe(0)
    if (surface === 'desktop') {
      const strip = imageBy(nodes, /^Status:/)
      const bar = imageBy(nodes, /^To-dos/)
      expect(strip?.props.alt).toBe('Status: 1 working, 2 idle, 1 done, 1 stopped')
      expect(bar?.props.alt).toBe('To-dos 0 of 3 done')
      for (const image of [strip, bar]) {
        // Full width: no width prop, a fixed height, the markup in percentages,
        // in a column Box that grows.
        expect(image?.props.width).toBeUndefined()
        expect(image?.props.height).toBeGreaterThan(0)
        expect(image?.props.source).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="100%" height="\d+">/)
        const around = boxAround(nodes, c => c?.type === 'Svg' && c.props?.alt === image?.props.alt)
        expect(around?.props.flexGrow).toBe(1)
        expect(around?.props.flexDirection).toBe('column')
      }
      // The bar's Box keeps a stub at the narrowest pane.
      expect(boxAround(nodes, c => c?.type === 'Svg' && c.props?.alt === bar?.props.alt)?.props.minWidth).toBe(8)
      expect(runsOf(nodes).length).toBe(0)
    } else {
      expect(imagesOf(nodes).length).toBe(0)
      // 32 cells: two idle cards in five take 13, the rest 7, 6 and 6, in the legend's order.
      expect(runsOf(nodes).map(r => [r.props.color, [...(r.text ?? '')].length])).toEqual([
        ['suggestion', 7],
        ['warning', 13],
        ['success', 6],
        ['inactive', 6],
      ])
      const cells = nodes.find(n => n.type === 'Text' && n.props.color === 'success' && /^[█▏▎▍▌▋▊▉ ]{20}$/.test(n.text ?? ''))
      expect(cells?.text).toBe(' '.repeat(20))
    }
  })

  test(`${surface}: a ticked to-do counts as done in the bar at once, and Waiting on you agrees`, async ($, on) => {
    const w = await grouped(on, $, { ...ALL, todos: TODOS })
    const m = await mountOn($, surface)
    expect((await textOf(m)).includes('Waiting on you 3')).toBe(true)
    await m.press({ key: 'todo-0-t1' })
    let nodes = await drawnOf(m)
    expect(nodes.some(n => n.type === 'Text' && n.text === '1 of 3 done')).toBe(true)
    expect((await textOf(m)).includes('Waiting on you 2')).toBe(true)
    if (surface === 'desktop') expect(imageBy(nodes, /^To-dos/)?.props.alt).toBe('To-dos 1 of 3 done')
    else expect(nodes.some(n => n.type === 'Text' && n.props.color === 'success' && n.text === `██████▋${' '.repeat(13)}`)).toBe(true)
    // Past the grace period the sweep moves it to done: still one of three.
    await w.clock.advance(35000)
    await w.clock.settle()
    nodes = await drawnOf(m)
    expect(nodes.some(n => n.type === 'Text' && n.text === '1 of 3 done')).toBe(true)
    expect((await textOf(m)).includes('Waiting on you 2')).toBe(true)
  })

  test(`${surface}: with no cards and no to-dos the heading says so, and there is no strip or bar`, async ($, on) => {
    await grouped(on, $, { cards: [], todos: [] })
    const m = await mountOn($, surface)
    const nodes = await drawnOf(m)
    expect(nodes.some(n => n.type === 'Text' && n.text === 'No cards in the roster yet.')).toBe(true)
    expect(imagesOf(nodes).filter(n => !String(n.props.alt).startsWith('Usage:')).length).toBe(0)
    expect(runsOf(nodes).length).toBe(0)
    expect((await textOf(m)).includes('To-dos')).toBe(false)
    expect((await textOf(m)).includes('sessions')).toBe(false)
  })

  test(`${surface}: cards that are stored but none shown read as no cards: all dismissed, or none with a known status`, async ($, on) => {
    // Every card dismissed: one done card, pressed away.
    await grouped(on, $, { cards: [card('only', { status: 'done' })], todos: [] })
    const m = await mountOn($, surface)
    await m.press({ key: 'grp-finished' })
    await act(m, surface, 'dismiss-0-only')
    const nodes = await drawnOf(m)
    expect(nodes.some(n => n.type === 'Text' && n.text === 'No cards in the roster yet.')).toBe(true)
    expect(nodes.some(n => n.type === 'Text' && /sessions?$/.test(n.text ?? ''))).toBe(false)
    expect(imageBy(nodes, /^Status:/)).toBeUndefined()
    expect(runsOf(nodes).length).toBe(0)
  })

  test(`${surface}: a roster whose only cards have unknown statuses reads as no cards`, async ($, on) => {
    const w = await grouped(on, $, { cards: [card('one')], todos: [] }, (key, value) =>
      key === 'roster' ? { ...value, cards: [{ ...card('odd'), status: 'paused' }, { ...card('proto'), status: '__proto__' }] } : value,
    )
    expect((w.roster.at(-1) as any).cards.length).toBe(2)
    const nodes = await drawnOf(await mountOn($, surface))
    expect(nodes.some(n => n.type === 'Text' && n.text === 'No cards in the roster yet.')).toBe(true)
    expect(nodes.some(n => n.type === 'Text' && /sessions?$/.test(n.text ?? ''))).toBe(false)
    expect(imageBy(nodes, /^Status:/)).toBeUndefined()
    expect(runsOf(nodes).length).toBe(0)
  })
  test(`${surface}: to-dos with no cards draw the bar and "0 sessions", with no strip`, async ($, on) => {
    await grouped(on, $, { cards: [], todos: TODOS })
    const m = await mountOn($, surface)
    const nodes = await drawnOf(m)
    expect(nodes.some(n => n.type === 'Text' && n.text === '0 sessions')).toBe(true)
    expect(nodes.some(n => n.type === 'Text' && n.text === '0 of 3 done')).toBe(true)
    expect((await textOf(m)).includes('No cards in the roster yet.')).toBe(false)
    expect(imageBy(nodes, /^Status:/)).toBeUndefined()
    expect(runsOf(nodes).length).toBe(0)
  })

  test(`${surface}: a dismissed card leaves the heading, the strip and the legend`, async ($, on) => {
    await grouped(on, $, ALL)
    const m = await mountOn($, surface)
    await m.press({ key: 'grp-finished' })
    await act(m, surface, 'dismiss-0-doneone')
    const nodes = await drawnOf(m)
    expect(nodes.some(n => n.type === 'Text' && n.text === '4 sessions')).toBe(true)
    expect(nodes.some(n => n.type === 'Text' && n.text === '◐ 1 working  ○ 2 idle  – 1 stopped')).toBe(true)
    if (surface === 'desktop') expect(imageBy(nodes, /^Status:/)?.props.alt).toBe('Status: 1 working, 2 idle, 1 stopped')
    else expect(runsOf(nodes).reduce((s, r) => s + [...(r.text ?? '')].length, 0)).toBe(32)
  })

  test(`${surface}: titles, to-do texts and a report holding hostile text draw, and none of it reaches the strip or the to-do bar`, async ($, on) => {
    const mark = 'zqmark'
    // No double quote: a report's sender is read from the wrapper's quoted
    // attribute, and this text must reach the pane as a card's sender.
    const hostile = `${mark}<b>&'</svg><script>x</script>\u{202E}rtl${mark}`
    const roster = {
      cards: ['idle', 'working', 'done', 'stopped'].map((status, i) => card(`${hostile}${i}`, { status, work: hostile, settings: hostile })),
      todos: [{ id: 't1', text: hostile, session: `${hostile}0` }, { id: 't2', text: hostile }],
    }
    await grouped(on, $, roster)
    await $.session.receive({ origin: { kind: 'peer' }, text: `<cross-session-message from="${hostile}2">\n${hostile}\n</cross-session-message>` })
    const m = await mountOn($, surface)
    await m.press({ key: 'grp-finished' })
    const nodes = await drawnOf(m)
    // The roster loaded, and the report is in the pane: the toggle counts it.
    expect(nodes.some(n => n.type === 'Text' && n.text === '4 sessions')).toBe(true)
    expect((await textOf(m)).includes('· 1 report')).toBe(true)
    expect(nodes.some(n => n.type === 'Text' && n.text === '◐ 1 working  ○ 1 idle  ✓ 1 done  – 1 stopped')).toBe(true)
    expect(nodes.some(n => n.type === 'Text' && n.text === '0 of 2 done')).toBe(true)
    if (surface === 'desktop') {
      const strip = imageBy(nodes, /^Status:/)
      const bar = imageBy(nodes, /^To-dos/)
      expect(strip?.props.alt).toBe('Status: 1 working, 1 idle, 1 done, 1 stopped')
      expect(bar?.props.alt).toBe('To-dos 0 of 2 done')
      for (const image of [strip, bar]) {
        const body = String(image?.props.source).replace(/<style>.*?<\/style>/, '')
        for (const part of [mark, 'script', 'rtl', '&amp;', '&lt;', '\u{202E}']) {
          expect(body.includes(part)).toBe(false)
          expect(String(image?.props.alt).includes(part)).toBe(false)
        }
        expect(body.includes('<text')).toBe(false)
      }
    } else {
      expect(runsOf(nodes).reduce((s, r) => s + [...(r.text ?? '')].length, 0)).toBe(32)
      // The to-do bar's cells are blank eighth-block cells: none of its to-dos
      // is done, and no text reaches them.
      const cells = nodes.find(n => n.type === 'Text' && n.props.color === 'success' && [...(n.text ?? '')].length === 20)
      expect(cells?.text).toBe(' '.repeat(20))
    }
  })

  test(`${surface}: stored cards with hostile and unknown statuses count nowhere, and the strip still draws 32 cells`, async ($, on) => {
    const bad = ['__proto__', 'constructor', 'paused', 5, null, { done: true }]
    const w = await grouped(on, $, ALL, (key, value) =>
      key === 'roster'
        ? { ...value, cards: [...(value?.cards ?? []), ...bad.map((status, i) => ({ ...card(`odd-${i}`), status }))] }
        : value,
    )
    // The plant reached the stored roster: five good cards and six odd ones.
    expect((w.roster.at(-1) as any).cards.length).toBe(11)
    const m = await mountOn($, surface)
    const nodes = await drawnOf(m)
    expect(nodes.some(n => n.type === 'Text' && n.text === '5 sessions')).toBe(true)
    expect(nodes.some(n => n.type === 'Text' && n.text === LEGEND)).toBe(true)
    if (surface === 'desktop') expect(imageBy(nodes, /^Status:/)?.props.alt).toBe('Status: 1 working, 2 idle, 1 done, 1 stopped')
    else expect(runsOf(nodes).reduce((s, r) => s + [...(r.text ?? '')].length, 0)).toBe(32)
  })
}

// --- finding a member's transcript ------------------------------------------------
//
// Spec revision 3 on #251, S3 and S16 criteria 1 and 2; ticket #270. A session
// that moved into a worktree after it started writes its transcript under the
// worktree's projects folder, while its session file may still name its
// launch folder. The folder names are made up, as the config folder is. Each listing
// the pane asks is answered from the file system in memory, in the shape the
// engine listed each kind of entry (recorded-stats.ts).
const WORKTREE = `${CONFIG}${SEP}projects${SEP}C--work--claude-worktrees-build-9`
const SECOND = `${CONFIG}${SEP}projects${SEP}C--work--claude-worktrees-build-8`
// A transcript in a folder under projects, written now, with a Remote Control
// link and a model call a minute ago.
const plantIn = (w: World, folder: string, link: string) => {
  w.dirs(folder)
  w.put(`${folder}${SEP}${MID}.jsonl`, { type: 'file', data: { text: `${bridge(link)}\n${callAt(w.clock.now() - MINUTE)}\n`, mtimeMs: w.clock.now() } })
}
// No found path, listed name or listing message in any value the pane set.
const holdsNoPath = (w: World, ...more: string[]) => {
  for (const [k, v] of w.states) {
    for (const piece of ['claude-worktrees', `${MID}.jsonl`, ...more]) expect(`${k} ${v}`.includes(piece)).toBe(false)
  }
}

for (const surface of SURFACES) {
  test(`${surface}: a member whose transcript sits only under a worktree folder of its launch folder gets its cache line and its Remote Control link`, async ($, on) => {
    const w = await moved(on, $, w => plantIn(w, WORKTREE, 'WT1'))
    const m = await mountOn($, surface)
    const all = await nodes(m)
    expect(texts(all, '◆ cache').length).toBe(1)
    expect(texts(all, 'cold in 59 min').length).toBe(1)
    expect(texts(all, '◆ transcript not found').length).toBe(0)
    expect(w.listings).toBe(1)
    expect(await has(m, surface, 'open-0-gamma')).toBeDefined()
    await act(m, surface, 'open-0-gamma')
    expect(explorer(w)).toEqual([['explorer.exe', 'claude://claude.ai/code/session_WT1']])
    holdsNoPath(w)
  })

  test(`${surface}: an idle or working card whose transcript is found nowhere says so, dim, and a finished card says nothing`, async ($, on) => {
    const SIDS = ['66666666-7777-4888-8999-aaaaaaaaaaaa', '77777777-8888-4999-8aaa-bbbbbbbbbbbb', '88888888-9999-4aaa-8bbb-cccccccccccc']
    const w = await grouped(on, $, { cards: [card('need-x', { status: 'idle' }), card('work-x'), card('done-x', { status: 'done' })], todos: [] })
    liveRows(w, ['need-x', 'work-x', 'done-x'].map((name, i) => ({ name, status: i === 1 ? 'busy' : 'idle', sessionId: SIDS[i], cwd: 'C:\\work' })))
    w.dirs(LAUNCH)
    await w.clock.advance(10000)
    await w.clock.settle()
    const m = await mountOn($, surface)
    await m.press({ key: 'grp-finished' })
    const all = await nodes(m)
    const text = String(all[0]?.text ?? '')
    expect(text.includes('done-x')).toBe(true)
    const lines = texts(all, '◆ transcript not found')
    expect(lines.length).toBe(2)
    for (const l of lines) expect(l.props.dimColor).toBe(true)
    expect(text.slice(text.indexOf('▾ Done and stopped')).includes('◆')).toBe(false)
    expect(texts(all, '◆ cache').length).toBe(0)
  })
}

test('a rejected listing counts as no hit: the card says not found, and its message is shown and kept nowhere', async ($, on) => {
  const w = await moved(on, $, w => {
    plantIn(w, WORKTREE, 'WT1')
    w.listDeny = `EACCES: ${WORKTREE} token=abc123`
  })
  expect(w.listings).toBe(1)
  const m = await mountOn($, 'desktop')
  const all = await nodes(m)
  expect(texts(all, '◆ transcript not found').length).toBe(1)
  const text = await textOf(m)
  for (const piece of ['abc123', 'EACCES', 'claude-worktrees']) expect(text.includes(piece)).toBe(false)
  holdsNoPath(w, 'abc123', 'EACCES')
})

test('the projects folder is listed at most once a minute, and a second hit planted later drops the found transcript and its link at the next listing', async ($, on) => {
  const w = await moved(on, $, w => plantIn(w, WORKTREE, 'WT1'))
  const m = await mountOn($, 'desktop')
  expect(w.listings).toBe(1)
  expect(await has(m, 'desktop', 'open-0-gamma')).toBeDefined()
  plantIn(w, SECOND, 'WT2')
  // Five more polls inside the minute: no listing, and the found one stands.
  await w.clock.advance(50000)
  await w.clock.settle()
  expect(w.listings).toBe(1)
  expect(texts(await nodes(m), '◆ cache').length).toBe(1)
  // A minute after the first listing: listed again, two hits, none found.
  await w.clock.advance(10000)
  await w.clock.settle()
  expect(w.listings).toBe(2)
  const all = await nodes(m)
  expect(texts(all, '◆ transcript not found').length).toBe(1)
  expect(await has(m, 'desktop', 'open-0-gamma')).toBeUndefined()
  holdsNoPath(w)
})

test('the Remote Control link is read again when the found path changes, and goes when the path is dropped', async ($, on) => {
  const w = await moved(on, $, w => plantIn(w, WORKTREE, 'WT1'))
  const m = await mountOn($, 'desktop')
  await act(m, 'desktop', 'open-0-gamma')
  // The transcript now sits at the path from cwd: found there, and its link read.
  plantIn(w, LAUNCH, 'HOME1')
  await w.clock.advance(10000)
  await w.clock.settle()
  await m.redraw(PANE_PROPS)
  await act(m, 'desktop', 'open-0-gamma')
  // Both gone: nothing found, and no link left to open.
  w.nodes.delete(key(`${LAUNCH}${SEP}${MID}.jsonl`))
  w.nodes.delete(key(`${WORKTREE}${SEP}${MID}.jsonl`))
  await w.clock.advance(10000)
  await w.clock.settle()
  const all = await nodes(m)
  expect(texts(all, '◆ transcript not found').length).toBe(1)
  expect(await has(m, 'desktop', 'open-0-gamma')).toBeUndefined()
  expect(explorer(w)).toEqual([
    ['explorer.exe', 'claude://claude.ai/code/session_WT1'],
    ['explorer.exe', 'claude://claude.ai/code/session_HOME1'],
  ])
  holdsNoPath(w)
})

test('a card dropped by set_roster leaves no stored link, and when it returns its link is read again (#281)', async ($, on) => {
  const w = await moved(on, $, w => plantIn(w, LAUNCH, 'HOME1'))
  const m = await mountOn($, 'desktop')
  await act(m, 'desktop', 'open-0-gamma')
  expect(explorer(w)).toEqual([['explorer.exe', 'claude://claude.ai/code/session_HOME1']])
  const stored = () => w.said.filter(([k]) => k === 'links').map(([, v]) => v).at(-1) ?? ''
  expect(stored().includes('HOME1')).toBe(true)
  // The roster now has no gamma: the next poll leaves no link for it.
  await call($, { cards: [card('delta', { status: 'idle' })], todos: [] })
  await w.clock.advance(10000)
  await w.clock.settle()
  expect(stored().includes('HOME1')).toBe(false)
  // Gamma returns with the transcript where it was: its link is read again.
  await call($, { cards: [card('gamma', { status: 'idle' })], todos: [] })
  await w.clock.advance(10000)
  await w.clock.settle()
  await m.redraw(PANE_PROPS)
  await act(m, 'desktop', 'open-0-gamma')
  expect(explorer(w)).toEqual([
    ['explorer.exe', 'claude://claude.ai/code/session_HOME1'],
    ['explorer.exe', 'claude://claude.ai/code/session_HOME1'],
  ])
})

test('a link read at 4 MiB or less is kept when the member is found at a new path past 4 MiB (#308)', async ($, on) => {
  const w = await moved(on, $, w => plantIn(w, LAUNCH, 'HOME1'))
  const m = await mountOn($, 'desktop')
  await act(m, 'desktop', 'open-0-gamma')
  // The member moves into a worktree, where its transcript is past 4 MiB:
  // the engine would refuse the read, and the link it had stays.
  w.nodes.delete(key(`${LAUNCH}${SEP}${MID}.jsonl`))
  w.dirs(WORKTREE)
  const pad = ' '.repeat(4 * 1024 * 1024)
  w.put(`${WORKTREE}${SEP}${MID}.jsonl`, { type: 'file', data: { text: `${bridge('WT1')}\n${pad}\n${callAt(w.clock.now() - MINUTE)}\n`, mtimeMs: w.clock.now() } })
  await w.clock.advance(60000)
  await w.clock.settle()
  await m.redraw(PANE_PROPS)
  await act(m, 'desktop', 'open-0-gamma')
  expect(explorer(w)).toEqual([
    ['explorer.exe', 'claude://claude.ai/code/session_HOME1'],
    ['explorer.exe', 'claude://claude.ai/code/session_HOME1'],
  ])
  // The engine would refuse it, so the pane never asks: no read of the
  // transcript past 4 MiB, for the link or for the card.
  expect(w.log.filter(l => l.toLowerCase() === `read ${WORKTREE}${SEP}${MID}.jsonl`.toLowerCase())).toEqual([])
  holdsNoPath(w)
})
// --- the context meter -----------------------------------------------------------
//
// Spec revision 3 on #251, S5 and S6; ticket #271. The meters are planted as
// the agents poll stores them, beside the warmth records, as the cache bar's
// tests plant theirs. Each test runs on both surfaces.

const METERED = {
  cards: [
    card('need-low', { status: 'idle' }),
    card('need-over', { status: 'idle' }),
    card('work-amber', { status: 'working' }),
    card('work-unknown', { status: 'working' }),
    card('done-full', { status: 'done' }),
  ],
  todos: [],
}
const METERS = (now: number) => [
  meterRec('need-low', now, 412000),
  meterRec('need-over', now, 1300000),
  meterRec('work-amber', now, 750000),
  meterRec('work-unknown', now, 750000, null),
  meterRec('done-full', now, 950000),
]
// The meter rows: a row Box whose first child holds the `◆ context` label.
const meterRows = (all: Drawn[]) => all.filter(b => b.type === 'Box' && b.props.flexDirection === 'row' && spoken(b.children[0]) === '◆ context')

for (const surface of SURFACES) {
  test(`${surface}: idle and working cards draw ◆ context, a bar and its text in the meter's tone, red and full past the window; none for an unknown model or a finished card`, async ($, on) => {
    await metered(on, $, METERED, METERS)
    const m = await mountOn($, surface)
    expect(await m.drawn()).toBeDefined()
    await m.press({ key: 'grp-finished' })
    const all = await nodes(m)
    const text = String(all[0]?.text ?? '')
    expect(text.includes('done-full')).toBe(true)
    // Three meters, and work-unknown's bare row with its size alone (head
    // chef's decision on #287).
    expect(texts(all, '◆ context').length).toBe(4)
    expect(texts(all, '150k').length).toBe(1)
    // Under 70% the figure is neutral, with no colour (#287 item 4).
    for (const [short, tone] of [['412k of 1M', undefined], ['1.3M · over 1M', 'error'], ['750k of 1M', 'warning']] as const) {
      const found = texts(all, short)
      expect(found.length).toBe(1)
      expect(found[0]?.props.color).toBe(tone)
    }
    // The finished card and the unknown model draw no meter.
    expect(text.slice(text.indexOf('▾ Done and stopped')).includes('◆')).toBe(false)
    expect(text.includes('950k')).toBe(false)
    // The meter sits in the cache block, under the cache bar.
    const rows = meterRows(all).filter(r => !spoken(r).endsWith('150k'))
    expect(rows.length).toBe(3)
    for (const row of rows) {
      const [label, , short] = row.children as Drawn[]
      expect(label?.props.flexShrink).toBe(0)
      expect(short?.props.flexShrink).toBe(0)
    }
    const blocks = all.filter(b => b.type === 'Box' && b.props.flexDirection === 'column' && b.props.marginBottom === 1)
    const holding = blocks.filter(b => b.children.some((c: any) => c?.type === 'Box' && spoken(c.children?.[0]) === '◆ context'))
    expect(holding.length).toBe(4)
    for (const b of holding) {
      const at = b.children.findIndex((c: any) => c?.type === 'Box' && spoken(c.children?.[0]) === '◆ context')
      expect(at).toBeGreaterThan(0)
      expect(spoken(b.children[0]).startsWith('◆ cache')).toBe(true)
    }
    const images = all.filter(n => n.type === 'Svg' && String(n.props.alt).startsWith('Context'))
    if (surface === 'desktop') {
      expect(images.map(n => n.props.alt).sort()).toEqual(['Context 1.3M, over 1M, compacts at about 967k', 'Context 412k of 1M, compacts at about 967k', 'Context 750k of 1M, compacts at about 967k'])
      for (const image of images) {
        expect(image.props.width).toBeUndefined()
        expect(image.props.height).toBeGreaterThan(0)
        expect(image.props.source).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="100%" height="\d+">/)
        expect(image.props.source.includes('clip')).toBe(false)
        expect(image.props.source.includes(' id=')).toBe(false)
      }
      const over = images.find(n => n.props.alt === 'Context 1.3M, over 1M, compacts at about 967k')
      expect(String(over?.props.source)).toMatch(/<rect class="hot" x="0" y="\d+" width="100%"/)
      const around = all.filter(b => b.type === 'Box' && b.children.some((c: any) => c?.type === 'Svg' && String(c.props.alt).startsWith('Context')))
      expect(around.length).toBe(3)
      for (const b of around) {
        expect(b.props.flexDirection).toBe('column')
        expect(b.props.flexGrow).toBe(1)
        expect(b.props.minWidth).toBe(8)
      }
    } else {
      expect(images.length).toBe(0)
      // 16 eighth-block cells between dim end marks.
      // The working card's comes first (GRIM-530).
      expect(rows.map(r => spoken(r.children[1]))).toEqual([
        `▕${'█'.repeat(12)}${' '.repeat(4)}▏`,
        `▕██████▋${' '.repeat(9)}▏`,
        `▕${'█'.repeat(16)}▏`,
      ])
    }
  })

  test(`${surface}: a rewritten meters value never throws or draws past full, and a hostile title never reaches a meter`, async ($, on) => {
    await metered(
      on,
      $,
      { cards: [card('need-low', { status: 'idle' }), card('need-over', { status: 'idle' }), card('work-amber', { status: 'working' }), card(HOSTILE_TITLE, { status: 'idle' })], todos: [] },
      now => [
        meterRec('need-low', now, 1e12),
        { ...meterRec('need-over', now, 1), context: Array.from({ length: 31 }, () => 1) },
        { ...meterRec('work-amber', now, 1), window: 5 },
        5,
        null,
        { name: '__proto__', at: now, window: 1000000, context: [1] },
        meterRec(HOSTILE_TITLE, now, 30000000),
      ],
      { 'need-low': 'idle', 'need-over': 'idle', 'work-amber': 'busy', [HOSTILE_TITLE]: 'idle' },
    )
    const m = await mountOn($, surface)
    expect(await m.drawn()).toBeDefined()
    const all = await nodes(m)
    // Only the hostile title's meter is well formed: 30M past a 1M window,
    // a full bar, never past it. The three others keep a bare row with their
    // size alone (#287).
    expect(texts(all, '◆ context').length).toBe(4)
    expect(texts(all, '30M · over 1M').length).toBe(1)
    const images = all.filter(n => n.type === 'Svg' && String(n.props.alt).startsWith('Context'))
    expect(images.length).toBe(surface === 'desktop' ? 1 : 0)
    for (const image of images) {
      expect(String(image.props.source)).toMatch(/width="100%" height="6" rx="3"\/>/)
      for (const out of [String(image.props.source), String(image.props.alt)]) {
        for (const piece of ['script', '<b>', '&amp;amp;', 'q"']) expect(out.includes(piece)).toBe(false)
      }
    }
  })
}

test('no folder path, transcript text, model text or message id reaches any value the pane sets, and the meter still draws', async ($, on) => {
  const w = await moved(on, $, w => {
    const now = w.clock.now()
    w.put(`${LAUNCH}${SEP}${MID}.jsonl`, { type: 'file', data: { text: `${leaky(now - 3 * MINUTE, 1)}\n${leaky(now - 2 * MINUTE, 2)}\n${leaky(now - MINUTE, 3)}\n`, mtimeMs: now } })
  })
  const m = await mountOn($, 'desktop')
  const all = await nodes(m)
  expect(texts(all, '151k of 1M').length).toBe(1)
  expect(all.some(n => n.type === 'Svg' && n.props.alt === 'Context 151k of 1M, compacts at about 967k')).toBe(true)
  expect(w.said.some(([k, v]) => k === 'meters' && v !== '[]')).toBe(true)
  // The lead's own transcript path, which the pane keeps from its start, is
  // the one path in its values; no piece of the member's transcript is.
  holdsNoPath(w, 'someone', 'sk-ant', 'SECRET', 'secret', 'tok_', 'id_rsa', 'opus-5-c', 'msg_')
})
