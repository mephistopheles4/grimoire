
import { expect } from 'claude-code/testing'

import { added, READY,
  brigade, BRIGADE, call, card, CONFIG, DATA, decide, FILE, GOOD, lastNext, ON_WINDOWS, rosterOffers, SEP, settleUntil, SID, start, startTool, startWorld, TOOL, TRANSCRIPT, world,
} from './set-roster-kit.ts'
import type { World } from './set-roster-kit.ts'
import { test } from './test-kit.ts'

// --- the file system in memory ------------------------------------------------

// --- the host -----------------------------------------------------------------
//
// Spec v4 on #220, decision 1. The mod works out the host from three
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

test('the mod state changes only after the write', async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  await w.clock.settle()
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
  await w.clock.settle()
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

// --- the mod's lifecycle -----------------------------------------------------

test('the tool from the session start (GRIM-346), and again at a head-chef load, whose answer names the tool and no roster path', async ($, on) => {
  const w = world(on)
  await start($)
  expect(rosterOffers(w)).toEqual(['set_roster'])
  const reply = await brigade($)
  expect(rosterOffers(w)).toEqual(['set_roster', 'set_roster'])
  expect(added(reply)).toBe(READY)
  expect(reply.text).not.toContain(SID)
  await w.clock.settle()
  expect(w.files.at(-1)).toBe(FILE)
})

test('when the config folder cannot be found, a head-chef load names no path and set_roster says the full reason', async ($, on) => {
  const w = world(on)
  // No session start, so no transcript path names the config folder.
  const reply = await brigade($)
  await w.clock.settle()
  expect(added(reply)).toBe(READY)
  const full = `Cannot find the Claude config folder from where the plugin was loaded. The roster would be <Claude config folder>/plugins/data/grimoire-inline/brigade/${SID}.json. Nothing was read.`
  expect(w.errors).toContain(full)
  // set_roster refuses with the same text after `path: `.
  const r = await call($, GOOD)
  expect(r.ok).toBe(false)
  expect(r.text).toBe(`set_roster refused: path: ${full}. The roster file is unchanged.`)
})

test('a /clear or a resume offers the tool again (GRIM-346)', async ($, on) => {
  const w = world(on)
  await start($)
  await $.classic.SessionStart({ source: 'clear', session_id: SID, transcript_path: TRANSCRIPT })
  expect(rosterOffers(w)).toEqual(['set_roster', 'set_roster'])
  await brigade($)
  await $.classic.SessionStart({ source: 'clear', session_id: SID, transcript_path: TRANSCRIPT })
  expect(rosterOffers(w)).toEqual(['set_roster', 'set_roster', 'set_roster', 'set_roster'])
})

test('GRIM-346: a call before a head-chef load, and one after it, keep the roster', async ($, on) => {
  const w = world(on)
  await start($)
  expect((await call($, GOOD)).ok).toBe(true)
  expect(JSON.parse(w.text(FILE) ?? 'null')).toEqual(stamped(GOOD))
  await brigade($)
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

test("the mod's own read refuses a roster path with the wrong kind on the way, and says so", async ($, on) => {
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

test('a reload offers the tool again (GRIM-346)', async ($, on) => {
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
