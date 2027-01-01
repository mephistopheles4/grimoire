// The Brigade panel in a browser, read_context, the roster reminder, quick actions, and the notes to a lead.
// Its helpers, and how the tests stand in for the engine, are in set-roster-kit.ts.

import type { On } from 'claude-code'
import { expect } from 'claude-code/testing'

import { BROWSER_SAYS, PANE_TOOL, SHOW_TOOL } from './browser-panel.ts'
import { sha256Hex } from './decisions.ts'
import { hmacSha256Hex, keyOf, phoneMessage, reportMessage } from './pane-key.ts'
import { PHONE_COMMAND_SAYS } from './phone-commands.ts'
import { commandNote, guestNote, LEVEL3_COMMAND_NOTE, LEVEL3_ENDED_NOTE, LEVEL3_GOAL_FENCE, LEVEL3_PRESSED_NOTE } from './reminder.ts'
import {
  browserPress, ALPHA, ARCHIVE, ARCHIVE_1, AUTONOMY_TOOL, band, bandTexts, BETA, BRIGADE, brigade, BROWSER_OPENED, browserService, call, card, command3, COMMAND_NOTE, compactStart, CONFIG, decide, decisionsPane, ENTRY, FILE, ghPr, GOAL, GOOD, kept, keyService, L3_FORMS, LAUNCH, leaky, LEVEL_1, LEVEL_2, levelNotes, liveRows, LOG, logText, MARKS, marksText, MID, MINUTE, moved, NEW_SID, otherPr, OWN_MARKS, ownEntries, ownMarks, PAGE_SEAT, PANE_KEY, PHONE_NONCE, pageLevel, pane, parsed, PEER, PRESSED_3, readLevel, reloadMod, reminders, reminderWorld, RENEW_NONCE, RENEWED_AGAIN, RENEWED_KEY, rewrite, roster, S1, seed, sendingWorld, sendTo, sent, SEP, SID, start, submits, switchTo, toolAnswer, TRANSCRIPT, turn, turnEnd, typedBrowser, typedLevel, UNREACHED, world, worldPath, writesTo,
} from './set-roster-kit.ts'
import type { World } from './set-roster-kit.ts'
import { test } from './test-kit.ts'

// --- brigade-panel C31 and C102: the Brigade panel in a browser ---------------------------------
const pressIdOf = (n: number) => String(n).padStart(32, '0')

test('/brigade browser opens a browser alone for the owner at the prompt, with no pane, and nothing for anyone else', async ($, on) => {
  const w = world(on)
  const s = browserService(w, $)
  await start($)
  for (const kind of ['model', 'plugin', null]) expect((await typedBrowser($, kind)).text).toBe(BROWSER_SAYS.elsewhere)
  expect(w.open).toBe(false)
  expect(s.calls).toBe(0)
  expect((await typedBrowser($)).text).toBe(BROWSER_OPENED)
  // GRIM-346: no pane opens beside the chat.
  expect(w.open).toBe(false)
  expect(s.opens).toEqual([{ open: { session: SID } }])
  // A second one sends the key, and gets a new page on the same seat.
  expect((await typedBrowser($)).text).toBe(BROWSER_OPENED)
  expect(s.opens[1]).toEqual({ open: { session: SID }, seat: PAGE_SEAT })
})

const WAKE = 'The owner typed /brigade. Call set_roster now with the full roster of the sessions you lead.'
// Holds brigade-panel C165.
test('GRIM-678 line 1: bare /brigade at the computer opens the page and no pane, offers the tools and gives the lead one turn', async ($, on) => {
  const w = world(on)
  const seen = submits(on)
  const s = browserService(w, $)
  await start($)
  w.registered.length = 0
  expect((await typedLevel($, '')).text).toBe(BROWSER_OPENED)
  expect(s.opens).toEqual([{ open: { session: SID } }])
  expect(w.open).toBe(false)
  expect(w.registered).toContain('set_roster')
  // The turn comes after the reply, as the plugin's.
  await w.clock.settle()
  expect(seen).toEqual([])
  await sent(w)
  expect(seen.map(({ text, origin }) => [text, origin])).toEqual([[WAKE, { kind: 'plugin', name: 'grimoire' }]])
})

const IN_CHAT = { name: 'mcp__plugin_grimoire_brigade__open_brigade', description: 'Shows the page', mcp: true }
// Holds brigade-panel C165.
test('GRIM-767: where the chat draws pages, bare /brigade has the lead show the page in it once and opens no browser, and /brigade browser opens one still', async ($, on) => {
  const w = world(on)
  const seen = submits(on)
  const s = browserService(w, $)
  await start($)
  w.tools = [IN_CHAT]
  w.registered.length = 0
  expect((await typedLevel($, '')).text).toBe(BROWSER_SAYS.inChat)
  expect(w.registered).toContain('set_roster')
  // The page can draw this lead as soon as it is there.
  expect(s.states.length > 0).toBe(true)
  await sent(w)
  expect(seen.map(({ text }) => text)).toEqual([`${WAKE} Then call open_brigade once: it shows the Brigade page in this chat.`])
  expect((await typedLevel($, '')).text).toBe(BROWSER_SAYS.inChatAlready)
  await sent(w)
  expect([seen.length, s.opens]).toEqual([1, []])
  expect((await typedBrowser($)).text).toBe(BROWSER_OPENED)
  expect(s.opens.length).toBe(1)
  await sent(w)
  expect(seen.length).toBe(1)
})

// Holds brigade-panel C165.
test('GRIM-767: where the chat draws pages but the lead cannot be shown or gets no tools, bare /brigade does as it does without them', async ($, on) => {
  const w = world(on)
  const seen = submits(on)
  const s = browserService(w, $)
  s.isOld = true
  await start($)
  w.tools = [IN_CHAT]
  const { text } = await typedLevel($, '')
  expect(text).toBe('The Brigade service is being updated. Try again when no member is running.')
  await sent(w)
  expect(seen.map(one => one.text)).toEqual([WAKE])
  await w.clock.advance(60_000)
  s.isOld = false
  w.failRegister = true
  expect((await typedLevel($, '')).text).toMatch(/^`set_roster` could not be offered /)
  await sent(w)
  expect([seen.length, s.opens.length]).toEqual([1, 1])
})

// Holds brigade-service C198.
test('GRIM-818: when the service takes no call for one of the mod, /brigade says so with the next step and shows no page, also where the chat draws pages', async ($, on) => {
  const w = world(on)
  const seen = submits(on)
  const s = browserService(w, $)
  const refused = 'Refused: not from the mod.\nNEXT: Update it.'
  w.pane = () => refused
  w.service = () => ({ value: { content: [{ type: 'text', text: refused }], isError: true } })
  await start($)
  w.tools = [IN_CHAT]
  for (const args of ['', 'browser']) expect((await typedLevel($, args)).text).toBe('not from the mod.\nNEXT: Update it.')
  await sent(w)
  expect(seen.map(({ text }) => text)).toEqual([WAKE])
  expect(s.opens).toEqual([])
})

// Holds brigade-panel C165.
test('GRIM-678 line 2: where the page cannot open, /brigade says why, and offers the tools and gives the turn all the same', async ($, on) => {
  const w = world(on)
  const seen = submits(on)
  const s = browserService(w, $)
  s.isOld = true
  await start($)
  w.registered.length = 0
  expect((await typedLevel($, '')).text).toBe('The Brigade service is being updated. Try again when no member is running.')
  expect(w.registered).toContain('set_roster')
  await sent(w)
  expect(seen.length).toBe(1)
  // With no tool to call, the owner reads so and the lead gets no turn.
  await w.clock.advance(60_000)
  w.failRegister = true
  expect((await typedLevel($, '')).text).toMatch(/^`set_roster` could not be offered \(.*\), so the lead keeps no roster\.\nNEXT: type \/brigade again\.\nThe Brigade service is being updated\./)
  await sent(w)
  expect(seen.length).toBe(1)
  expect(w.open).toBe(false)
})

// Holds brigade-panel C165.
test('GRIM-678 line 2: where the call to the service throws, /brigade says that it did not open, and offers the tools and gives the turn all the same', async ($, on) => {
  const w = world(on)
  const seen = submits(on)
  browserService(w, $)
  await start($)
  w.registered.length = 0
  w.service = () => { throw new Error('forced open failure') }
  const { text } = await typedLevel($, '')
  expect(text).not.toContain(BROWSER_OPENED)
  expect(text).toBe((await typedBrowser($)).text)
  expect(w.registered).toContain('set_roster')
  await sent(w)
  expect(seen.length).toBe(1)
})

// Holds brigade-panel C165.
test('GRIM-678 line 3: bare /brigade from any origin but the computer and Remote Control answers as /brigade browser does, opens nothing and gives no turn', async ($, on) => {
  const w = world(on)
  const seen = submits(on)
  const s = browserService(w, $)
  await start($)
  w.registered.length = 0
  for (const kind of ['model', 'plugin', 'sdk', null]) expect((await typedLevel($, '', kind)).text).toBe((await typedBrowser($, kind)).text)
  await sent(w)
  expect([w.open, s.calls, seen, w.registered]).toEqual([false, 0, [], []])
})

// Holds brigade-service C180, incantation C191.
test('GRIM-712: /brigade over Remote Control answers with the link that joins on the page and a seat for this lead, gives it its turn, and opens nothing here', async ($, on) => {
  const w = world(on)
  const seen = submits(on)
  const s = browserService(w, $)
  await start($)
  // Off: the way to turn it on, and no seat.
  for (const words of ['', 'browser']) expect((await typedLevel($, words, 'bridge')).text).toBe(PHONE_COMMAND_SAYS.noPage)
  expect(s.sits).toEqual([])
  const wakes = () => seen.filter(one => JSON.stringify(one).includes(WAKE)).length
  await sent(w)
  expect(wakes()).toBe(1)
  await w.clock.advance(60_000)
  w.registered.length = 0
  s.phone = { isOn: true, link: 'https://192.168.1.23:47613/', code: 'ABCD-EFGH', phones: [] }
  const { text } = await typedLevel($, '', 'bridge')
  expect(text).toContain(`https://192.168.1.23:47613/brigade#join=ABCD-EFGH\n`)
  expect(text).toContain(PHONE_COMMAND_SAYS.away)
  expect(s.phones.at(-1)).toEqual({ link: {}, proof: { nonce: PHONE_NONCE, mac: hmacSha256Hex(keyOf(PANE_KEY) as Uint8Array, phoneMessage(PHONE_NONCE, 'link')) } })
  expect(s.sits).toEqual([{ sit: { session: SID } }])
  // The lead gets its tools and its turn as at the computer, so the page on the phone has a roster.
  expect(w.registered).toContain('set_roster')
  await sent(w)
  expect(wakes()).toBe(2)
  // What the owner presses on the phone comes to this lead.
  s.presses.push({ id: pressIdOf(1), act: 'level', level: 2 })
  for (let i = 0; i < 20 && s.results.length === 0; i++) await w.clock.advance(1000)
  expect(s.results).toEqual([{ id: pressIdOf(1), result: 'done' }])
  // A second one keeps the seat, and `/brigade browser` wakes nobody.
  await w.clock.advance(60_000)
  await typedLevel($, 'browser', 'bridge')
  expect(s.sits.at(-1)).toEqual({ sit: { session: SID }, seat: PAGE_SEAT })
  await sent(w)
  expect([w.open, s.opens]).toEqual([false, []])
  expect(wakes()).toBe(2)
  // With the home link closed, the one over Tailscale is a link too, so the lead gets its seat.
  const seats = s.sits.length
  s.phone = { isOn: true, why: 'public', away: { state: 'up', link: 'https://my-computer.example.ts.net:47613/', code: 'JKLM-NPQR' }, phones: [] }
  expect((await typedLevel($, 'browser', 'bridge')).text).toContain('https://my-computer.example.ts.net:47613/brigade#join=JKLM-NPQR\n')
  expect(s.sits.length).toBe(seats + 1)
  s.phone = { ...s.phone, why: undefined, link: 'https://192.168.1.23:47613/', code: 'ABCD-EFGH' }
  const both = (await typedLevel($, 'browser', 'bridge')).text
  expect(both.match(/https:\S+/g)).toEqual(['https://my-computer.example.ts.net:47613/brigade#join=JKLM-NPQR', 'https://192.168.1.23:47613/brigade#join=ABCD-EFGH'])
})

// Holds brigade-panel C194.
test('GRIM-850: once the service says that a page shows this lead, the mod takes one seat with nothing typed, and a press there reaches it', async ($, on) => {
  const w = world(on)
  const s = browserService(w, $)
  await start($)
  expect((await call($, roster(card('tide-tables')))).ok).toBe(true)
  await w.clock.advance(10_000)
  expect(s.sits).toEqual([])
  s.wantsSeat = true
  for (let i = 0; i < 5 && s.sits.length === 0; i++) await w.clock.advance(1000)
  expect(s.sits).toEqual([{ sit: { session: SID } }])
  s.presses.push({ id: pressIdOf(1), act: 'level', level: 2 })
  for (let i = 0; i < 20 && s.results.length === 0; i++) await w.clock.advance(1000)
  expect(s.results).toEqual([{ id: pressIdOf(1), result: 'done' }])
  await w.clock.advance(10_000)
  expect([s.sits.length, s.opens.length]).toEqual([1, 0])
})

// Holds brigade-panel C196.
test('GRIM-850: /brigade browser sign-out ends the kept sign-ins, at the computer and over Remote Control, and for nobody else', async ($, on) => {
  const w = world(on)
  const s = browserService(w, $)
  await start($)
  for (const kind of ['model', 'plugin']) expect((await typedLevel($, 'browser sign-out', kind)).text).toBe(BROWSER_SAYS.elsewhere)
  expect(s.signOuts).toBe(0)
  for (const kind of ['composer', 'bridge']) expect((await typedLevel($, 'Browser  sign-out', kind)).text).toBe('All ended.')
  expect([s.signOuts, s.opens, s.sits]).toEqual([2, [], []])
})

// Holds brigade-panel C166.
test('GRIM-678 line 9: after a reload a session that never led starts no reads, and one that leads keeps the word that it does', async ($, on) => {
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.put(FILE, { type: 'file', data: { text: JSON.stringify(GOOD) } })
  })
  await start($)
  await reloadMod($, w)
  await w.clock.advance(30_000)
  await w.clock.settle()
  const quiet = reads(w)
  await w.clock.advance(30_000)
  await w.clock.settle()
  expect(reads(w)).toBe(quiet)
  expect(w.states.filter(([key]) => key === 'leading')).toEqual([])
  expect((await call($, GOOD)).ok).toBe(true)
  await w.clock.settle()
  expect(w.states.filter(([key]) => key === 'leading').at(-1)?.[1]).toBe('true')
})

// Holds brigade-panel C166.
test('GRIM-678 line 9: a module that loads with the word that its session led starts the reads, with no view and no tool called', async ($, on) => {
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.put(FILE, { type: 'file', data: { text: JSON.stringify(GOOD) } })
  })
  // A reload takes the module's memory, so this one starts fresh and finds the word in plugin state.
  w.planted.set('leading', true)
  await start($)
  await reloadMod($, w)
  await w.clock.advance(10_000)
  await w.clock.settle()
  const early = reads(w)
  await w.clock.advance(10_000)
  await w.clock.settle()
  expect(reads(w)).toBeGreaterThan(early)
  expect(w.open).toBe(false)
})

// Holds brigade-panel C100.
test('GRIM-678 line 13: the report says how many archived decisions it had no room for', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', w => {
    w.dirs(ARCHIVE)
    seed(w, ARCHIVE_1, JSON.stringify({ kind: 'archive', v: 1, next: 241, project: null, entries: Array.from({ length: 240 }, (_, i) => kept(i + 1, (i + 1) * 100, { why: 'y'.repeat(900) })) }))
    seed(w, LOG, logText([kept(241, 24100)], 242))
  })
  const s = browserService(w, $)
  await typedBrowser($)
  const state = s.states.at(-1)
  expect(state.archiveLeft).toBeGreaterThan(0)
  expect(state.archive.entries.length + state.archiveLeft).toBe(240)
})

test('in Claude Desktop the panel opens in the Browser pane, and in the default browser where the pane refuses or is not there', async ($, on) => {
  const w = world(on)
  const s = browserService(w, $)
  const BESIDE = 'Opened the Brigade panel beside the chat.'
  const LINK = 'http://127.0.0.1:4000/#code'
  const called: any[] = []
  let refuses = ''
  // The app's own tools ask nobody, as for the Incantation page. The world shows the mod's own `status` call to the
  // `tool.call` hooks too, so with this verdict that call needs an answer here; the world's `mcp.call` serves it.
  w.verdict = { decision: 'allow' }
  on('tool.call', { tool: 'mcp__plugin_grimoire_brigade__status' }, (() => ({ result: 'ok' })) as any)
  for (const tool of [PANE_TOOL, SHOW_TOOL]) on('tool.call', { tool: tool as any }, ((_$: any, e: any) => (called.push(e), e.tool === refuses ? { deny: 'no' } : { result: 'ok' })) as any)
  w.tools = [PANE_TOOL, SHOW_TOOL].map(name => ({ name, description: '', mcp: true }))
  s.inPane = { said: BESIDE, seat: PAGE_SEAT, link: LINK }
  await start($)
  expect((await typedBrowser($)).text).toBe(BESIDE)
  expect(s.opens).toEqual([{ open: { session: SID, isInPane: true } }])
  expect(called.map(({ tool, url, pane }) => [tool, url ?? pane])).toEqual([[PANE_TOOL, LINK], [SHOW_TOOL, 'preview']])
  // The seat is the mod's, as from the default browser.
  await w.clock.advance(1000)
  await w.clock.settle()
  expect(s.listens).toBeGreaterThan(0)
  // A mod that refuses either tool: the default browser opens, on the same seat.
  for (const tool of [PANE_TOOL, SHOW_TOOL]) {
    refuses = tool
    s.opens.length = 0
    expect((await typedBrowser($)).text).toBe(BROWSER_OPENED)
    expect(s.opens).toEqual([{ open: { session: SID, isInPane: true }, seat: PAGE_SEAT }, { open: { session: SID }, seat: PAGE_SEAT }])
  }
  // No Browser pane, outside Claude Desktop: the default browser, and no tool of the pane is called.
  w.tools = [PANE_TOOL].map(name => ({ name, description: '', mcp: true }))
  s.opens.length = 0
  called.length = 0
  expect((await typedBrowser($)).text).toBe(BROWSER_OPENED)
  expect([s.opens, called]).toEqual([[{ open: { session: SID }, seat: PAGE_SEAT }], []])
  // An older service gives no link and opens the browser itself: its words, once.
  w.tools = [PANE_TOOL, SHOW_TOOL].map(name => ({ name, description: '', mcp: true }))
  s.inPane = undefined
  s.opens.length = 0
  expect((await typedBrowser($)).text).toBe(BROWSER_OPENED)
  expect([s.opens.length, called]).toEqual([1, []])
})

test('it says what the service says when it opens none', async ($, on) => {
  const w = world(on)
  const s = browserService(w, $)
  await start($)
  await brigade($)
  s.opened = {}
  expect((await typedBrowser($)).text).toBe('The Brigade service is being updated. Try again when no member is running.')
  s.opened = { said: 'The browser could not be opened on this machine.' }
  expect((await typedBrowser($)).text).toBe('The browser could not be opened on this machine.')
  await w.clock.advance(20000)
  expect(s.calls).toBe(2)
  w.isServed = false
  expect((await typedBrowser($)).text).toBe('service: the brigade MCP server is not connected; the owner can look in /mcp.')
})

test('GRIM-162: when the call never left, the owner reads why, and when the service failed on it, that it may have run', async ($, on) => {
  const w = world(on)
  browserService(w, $)
  await start($)
  w.service = () => ({ deny: 'refused: not now' })
  expect((await typedBrowser($)).text).toMatch(/^Claude Code did not pass the call on to the Brigade service: .*not now\.$/)
  w.service = () => ({ value: { content: [{ type: 'text', text: 'Connection closed' }], isError: true } })
  expect((await typedBrowser($)).text).toBe('The Brigade service did not answer, so a browser may or may not have opened. Try again.')
})

test('the service gets what the page shows, again within 15 seconds of a change and only then', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', w => {
    seed(w, LOG, logText([kept(1, 100), kept(2, 200, { source: 'owner', question: 'Out of its fixed shape' })]))
    seed(w, OWN_MARKS, marksText([{ log: SID, id: '1', entryAt: 100, state: 'flagged', at: 150 }]))
    w.ghOut = JSON.stringify([ghPr(341), ghPr(342)])
    w.ghOutBy['other/proj'] = JSON.stringify([otherPr(7)])
    seed(w, FILE, JSON.stringify({ cards: [ALPHA, BETA], todos: [] }))
    liveRows(w, [{ name: 'lead-a', status: 'idle', sessionId: SID }, { name: 'alpha', status: 'idle', sessionId: PEER }])
  })
  const s = browserService(w, $)
  await call($, { cards: [ALPHA, BETA], todos: [{ id: 'one', text: 'Look at it' }] })
  await w.clock.advance(10000)
  await w.clock.settle()
  await typedBrowser($)
  const first = s.states.at(-1)
  expect(first.name).toBe('lead-a')
  expect(first.roster).toEqual(parsed(w, FILE))
  expect(first.level).toEqual({ level: 1, setAt: 0 })
  expect(first.log.entries.map((e: any) => e.id)).toEqual(['1'])
  expect(first.marks.marks).toEqual([{ log: SID, id: '1', entryAt: 100, state: 'flagged', at: 150 }])
  // What gh said is the service's to ask (GRIM-443).
  expect('pulls' in first).toBe(false)
  // Where the sessions move the cards is the service's to find (GRIM-442).
  expect('moves' in first).toBe(false)
  await w.clock.advance(30000)
  await w.clock.settle()
  const still = s.states.length
  await w.clock.advance(30000)
  await w.clock.settle()
  expect(s.states.length).toBe(still)
  await call($, { cards: [card('beta')], todos: [] })
  await w.clock.advance(15000)
  await w.clock.settle()
  expect(s.states.at(-1).roster.cards.map((c: any) => c.title)).toEqual(['beta'])
})

// Holds brigade-panel C99.
test('a mark, Mark all as read, a tick and a lower level from the browser are written by the mod, once each', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', w => seed(w, LOG, logText([kept(1, 100), kept(2, 200), kept(3, 300)])))
  const s = browserService(w, $)
  await call($, { cards: [], todos: [{ id: 'one', text: 'Look at it' }] })
  await typedBrowser($)
  await w.clock.settle()
  expect(await browserPress(w, s, { id: pressIdOf(10), act: 'level', level: 2 })).toEqual(['done'])

  const flag = { id: pressIdOf(1), act: 'mark', state: 'flagged', entries: [{ id: '2', at: 200 }] }
  s.order.length = 0
  expect(await browserPress(w, s, flag)).toEqual(['done'])
  // The page has the state that a press left before it has the press's end.
  expect(s.order.slice(0, 2)).toEqual(['state', 'results'])
  const marks = writesTo(w, OWN_MARKS)
  expect(parsed(w, OWN_MARKS).marks.map((m: any) => [m.id, m.state])).toEqual([['2', 'flagged']])
  expect(await browserPress(w, s, flag)).toEqual([])
  // An entry that is not in this session's log by that time writes nothing.
  expect(await browserPress(w, s, { id: pressIdOf(2), act: 'mark', state: 'read', entries: [{ id: '1', at: 101 }] })).toEqual(['changed'])
  expect(writesTo(w, OWN_MARKS)).toBe(marks)
  const digest = (w.lastView as any).decisions.markAllDigest
  expect(await browserPress(w, s, { id: pressIdOf(3), act: 'mark_all', digest: '0'.repeat(16) }, { id: pressIdOf(4), act: 'mark_all', digest })).toEqual(['changed', 'done'])
  expect(writesTo(w, OWN_MARKS)).toBe(marks + 1)

  const tick = (n: number, isTicked: boolean, todo = 'one') => ({ id: pressIdOf(n), act: 'tick', todo, isTicked })
  expect(await browserPress(w, s, tick(5, true), tick(6, true), tick(7, true, 'gone'))).toEqual(['done', 'done', 'changed'])
  expect(s.states.at(-1).ticks.ticking.map((t: any) => t.name)).toEqual(['one'])
  expect(await browserPress(w, s, tick(8, false))).toEqual(['done'])
  expect(s.states.at(-1).ticks).toEqual({ ticking: [], done: [] })

  expect(await browserPress(w, s, { id: pressIdOf(9), act: 'level', level: 1 })).toEqual(['done'])
  expect(s.states.at(-1).level.level).toBe(1)
  expect(parsed(w, LOG).entries.filter((e: any) => e.source === 'owner').length).toBe(2)
})

/** A lead with two decisions and its page open; `mark` presses a mark of one of them there. */
async function markPage(on: On, $: any, setup: (w: World) => void) {
  const w = await decisionsPane(on, $, 'desktop', w => {
    seed(w, LOG, logText([kept(1, 100), kept(2, 200)]))
    setup(w)
  })
  const s = browserService(w, $)
  await typedBrowser($)
  let n = 0
  const mark = (state: 'read' | 'flagged' | 'unflagged', id = '1') => browserPress(w, s, { id: pressIdOf(++n), act: 'mark', state, entries: [{ id, at: Number(id) * 100 }] })
  return { w, s, mark }
}

test('a mark that cannot be written changes nothing, and the page is told', async ($, on) => {
  const { w, mark } = await markPage(on, $, w => seed(w, OWN_MARKS, '{"cards":[],"todos":[]}'))
  // A marks file that fails its check is never overwritten.
  expect(await mark('read')).toEqual(['unwritten'])
  expect(w.text(OWN_MARKS)).toBe('{"cards":[],"todos":[]}')
  seed(w, OWN_MARKS, marksText([]), 2)
  w.failWriteOnce = OWN_MARKS
  expect(await mark('read')).toEqual(['unwritten'])
  expect(ownMarks(w)).toEqual([])
  expect(await mark('read')).toEqual(['done'])
  expect(ownMarks(w).map((m: any) => [m.id, m.state])).toEqual([['1', 'read']])
})

test('a file where the marks folder should be is refused, and the page is told', async ($, on) => {
  const { w, mark } = await markPage(on, $, w => {
    w.drop(MARKS)
    w.put(MARKS, { type: 'file', data: { text: 'x' } })
  })
  expect(await mark('read')).toEqual(['unwritten'])
  expect(w.text(MARKS)).toBe('x')
})

test('a flag and its end on the page change the marks alone, never the log', async ($, on) => {
  const { w, mark } = await markPage(on, $, () => {})
  const log = w.text(LOG)
  expect(await mark('flagged')).toEqual(['done'])
  expect(ownMarks(w).map((m: any) => [m.id, m.state])).toEqual([['1', 'flagged']])
  expect(await mark('unflagged')).toEqual(['done'])
  expect(ownMarks(w).at(-1).state).toBe('unflagged')
  expect(w.text(LOG)).toBe(log)
})

test('an archived entry marked read on the page leaves its part, a flagged one stays, and a part that cannot be written keeps both', async ($, on) => {
  const part = JSON.stringify({ kind: 'archive', v: 1, next: 3, project: null, entries: [kept(1, 100), kept(2, 200)] })
  const { w, mark } = await markPage(on, $, w => {
    seed(w, LOG, logText([kept(3, 300)], 4))
    w.dirs(ARCHIVE)
    seed(w, ARCHIVE_1, part)
  })
  expect(await mark('flagged', '2')).toEqual(['done'])
  expect(w.text(ARCHIVE_1)).toBe(part)
  w.failWriteOnce = ARCHIVE_1
  expect(await mark('read')).toEqual(['done'])
  expect(w.text(ARCHIVE_1)).toBe(part)
  expect(await mark('read')).toEqual(['done'])
  expect(parsed(w, ARCHIVE_1).entries.map((e: any) => e.id)).toEqual(['2'])
})

test('a level and a goal from the browser are set and logged as a press, and what else the press holds is left', async ($, on) => {
  const w = await decisionsPane(on, $)
  const s = browserService(w, $)
  await typedBrowser($)
  const level = (n: number, more: Record<string, unknown>) => browserPress(w, s, { id: pressIdOf(n), act: 'level', ...more })
  const now = () => [s.states.at(-1).level.level, s.states.at(-1).level.goal]
  expect(await level(1, { level: 2 })).toEqual(['done'])
  expect(now()).toEqual([2, undefined])
  expect(await level(2, { level: 3, goal: 'GRIM-1', more: 1 })).toEqual(['done'])
  expect(now()).toEqual([3, 'GRIM-1'])
  expect((await readLevel($)).text).toContain('GRIM-1')
  expect(await level(3, { level: 2 })).toEqual(['done'])
  expect(now()).toEqual([2, undefined])
  const entries = parsed(w, LOG).entries.filter((e: any) => e.source === 'owner')
  expect(entries.map((e: any) => e.pick[0])).toEqual(['2', '3', '2'])
  expect(new Set(entries.map((e: any) => e.why)).size).toBe(1)
})

// Holds brigade-service C177.
test("GRIM-680: a level that a guest pressed is logged and read under the guest's name, and one in no shape of the service's is refused", async ($, on) => {
  const w = await decisionsPane(on, $)
  const s = browserService(w, $)
  await typedBrowser($)
  const guest = '"Maya" on "Pixel" (phone 3f2a)'
  const by = (n: number, who: string, press: Record<string, unknown>) => browserPress(w, s, { id: pressIdOf(n), act: 'guest', guest: who, press })
  expect(await by(1, guest, { act: 'level', level: 2 })).toEqual(['done'])
  expect((await readLevel($)).text).toContain(guest)
  expect(await by(2, guest, { act: 'level', level: 3, goal: 'GRIM-1' })).toEqual(['done'])
  expect((await readLevel($)).text).toContain(guest)
  const whys = () => parsed(w, LOG).entries.filter((e: any) => e.source === 'owner').map((e: any) => e.why)
  expect(whys()).toEqual([`Set on the Brigade page by a guest: ${guest}`, `Set on the Brigade page by a guest: ${guest}`])
  expect(await by(3, 'the owner', { act: 'level', level: 1 })).toEqual(['refused'])
  expect(s.states.at(-1).level).toMatchObject({ level: 3, goal: 'GRIM-1', guest })
  // The lead's note and the band above the prompt name the guest too, and neither says that the owner set it.
  await turn($)
  expect(w.notes.filter(note => note.includes('Turbo was set'))).toEqual([guestNote('GRIM-1', guest)])
  const lines = (await bandTexts(await band($))).join(' ')
  expect(lines).toContain(guest)
  expect(lines).not.toContain('set by your command')
  expect(guestNote('GRIM-1', guest)).toContain(guest)
  expect(guestNote('GRIM-1', guest)).not.toContain("the owner's /brigade turbo command")
  expect(guestNote('GRIM-1', guest)).not.toContain(LEVEL3_GOAL_FENCE)
  expect(guestNote(undefined, guest)).toContain(guest)
  // The owner's press of the level the guest set makes it the owner's.
  expect(await browserPress(w, s, { id: pressIdOf(5), act: 'level', level: 3 })).toEqual(['done'])
  expect((await readLevel($)).text).not.toContain('Maya')
  // The owner's own press after it is the owner's again.
  expect(await browserPress(w, s, { id: pressIdOf(4), act: 'level', level: 2 })).toEqual(['done'])
  expect((await readLevel($)).text).not.toContain('Maya')
  expect(whys()).toHaveLength(4)
  // And so does the owner's command, with the guest's goal gone.
  expect(await by(6, guest, { act: 'level', level: 2, goal: 'GRIM-2' })).toEqual(['done'])
  expect((await readLevel($)).text).toContain('GRIM-2')
  await typedLevel($, 'auto')
  expect((await readLevel($)).text).not.toMatch(/Maya|GRIM-2/)
})

// Holds brigade-panel C129, brigade-panel C178.
test("GRIM-566: a line pressed on the page goes into the chat as the owner's words, once, and the mod says whether the engine took it", async ($, on) => {
  let letIn = () => {}
  const held = new Promise<void>(done => (letIn = done))
  const seen = submits(on, e => (e.text === 'No.' ? { drop: 'no' } : e.text === 'Held.' ? held.then(() => ({ text: e.text })) : { text: e.text }))
  const w = await decisionsPane(on, $)
  const s = browserService(w, $)
  await typedBrowser($)
  const before = seen.length
  const say = (n: number, line: string) => ({ id: `${n}`.repeat(31) + 'b', act: 'say', line })
  expect(await browserPress(w, s, say(1, 'Merge PR #7 in o/r.'), say(1, 'Merge PR #7 in o/r.'), say(2, 'No.'))).toEqual(['done', 'refused'])
  expect(seen.slice(before).map((e: any) => [e.text, e.origin?.asUser, e.wait])).toEqual([['Merge PR #7 in o/r.', true, false], ['No.', true, false]])
  // The tool call that runs holds this one past the 5 s, and it still goes in.
  expect(await browserPress(w, s, say(3, 'Held.'))).toEqual([])
  await w.clock.advance(5000)
  await w.clock.settle()
  expect(s.results).toEqual([{ id: say(3, '').id, result: 'waiting' }])
  letIn()
  await w.clock.settle()
  expect(seen.at(-1).text).toBe('Held.')
})

// Holds brigade-panel C259.
test("GRIM-869: a message of several lines goes in as the owner's words, and a second one is answered while the first waits for a step", async ($, on) => {
  let letIn = () => {}
  const held = new Promise<void>(done => (letIn = done))
  const seen = submits(on, e => (e.text === 'No.' ? { drop: 'no' } : e.text.startsWith('Held.') ? held.then(() => ({ text: e.text })) : { text: e.text }))
  const w = await decisionsPane(on, $)
  const s = browserService(w, $)
  await typedBrowser($)
  const before = seen.length
  const write = (n: number, text: string) => ({ id: `${n}`.repeat(31) + 'd', act: 'write', text })
  const long = 'x'.repeat(20_500)
  expect(await browserPress(w, s, write(1, 'One.\n\nTwo.'), write(2, 'No.'), { id: 'e'.repeat(32), act: 'guest', guest: '"Maya" on "Pixel 8"', press: { act: 'write', text: long } })).toEqual(['done', 'refused', 'done'])
  expect(seen.slice(before).map((e: any) => [e.text, e.origin?.asUser, e.wait])).toEqual([['One.\n\nTwo.', true, false], ['No.', true, false], [long, true, false]])
  expect(await browserPress(w, s, write(3, 'Held.'), write(4, 'After it.'))).toEqual(['waiting', 'waiting'])
  expect(seen.at(-1).text).toBe('Held.')
  letIn()
  await w.clock.settle()
  expect(seen.slice(-2).map((e: any) => e.text)).toEqual(['Held.', 'After it.'])
})

// Holds brigade-panel C129.
test('GRIM-566: a line pressed for the session before a clear does not go into the one after', async ($, on) => {
  const seen = submits(on)
  const w = await decisionsPane(on, $)
  const s = browserService(w, $)
  await typedBrowser($)
  const before = seen.length
  // The clear comes after the mod fetched the press and before it is done.
  const { service } = w
  w.service = (_$, e) => {
    if (s.presses.length > 0) w.sid = SID.replace('1111', '9999')
    return service!(_$, e)
  }
  expect(await browserPress(w, s, { id: 'c'.repeat(32), act: 'say', line: 'Merge PR #7 in o/r.' })).toEqual(['refused'])
  expect(seen.length).toBe(before)
})

test('an act that the mod does not know is refused', async ($, on) => {
  const w = await decisionsPane(on, $)
  const s = browserService(w, $)
  await typedBrowser($)
  const before = w.text(LOG)
  const others = [
    { act: 'level', level: 4 }, { act: 'level', level: 3, goal: 1 }, { act: 'send', text: 'SECRET' }, { act: 'stop', todo: 'one' }, { act: 'say' }, { act: 'say', line: 'a\nb' },
    { act: 'write' }, { act: 'write', text: ' \n' }, { act: 'write', text: 'a\u2028b' }, { act: 'write', text: 'a\rb' },
    { act: 'mark', state: 'dropped', entries: [{ id: '1', at: 1 }] }, { act: 'mark', state: 'read', entries: [] }, { act: 'tick', todo: 'one', isTicked: 'yes' },
  ]
  expect(await browserPress(w, s, ...others.map((one, n) => ({ id: n.toString(16).repeat(31) + 'a', ...one })))).toEqual(others.map(() => 'refused'))
  expect(w.text(LOG)).toBe(before)
  expect((await readLevel($)).text).toBe(LEVEL_1)
})

const reads = (w: World) => w.log.filter(l => l.startsWith('read ')).length

test("the mod calls nothing for the seat before the command, nor after the page has ended or a call has failed", async ($, on) => {
  const w = world(on)
  const s = browserService(w, $)
  await start($)
  await brigade($)
  await w.clock.advance(30000)
  expect(s.calls).toBe(0)
  const quiet = async () => {
    const { calls } = s
    await w.clock.advance(30000)
    await w.clock.settle()
    expect(s.calls).toBe(calls)
  }
  const second = async () => {
    await w.clock.advance(1000)
    await w.clock.settle()
  }
  const seated = async () => {
    await typedBrowser($)
    await second()
    const before = s.listens
    for (let n = 0; n < 3; n++) await second()
    expect(s.listens).toBe(before + 3)
  }
  await seated()
  s.isOver = true
  await second()
  await quiet()
  s.isOver = false
  await seated()
  expect(s.opens[1]).toEqual({ open: { session: SID } })
  const answers = w.service
  // The last one is an older service's, which answers with its members.
  for (const answer of [{ deny: 'SECRET' }, { value: { content: [{ type: 'text', text: 'No members.' }], isError: false } }]) {
    w.service = () => (s.calls++, answer)
    await second()
    await quiet()
    w.service = answers
    await seated()
  }
  s.isOver = true
  await second()
  await quiet()
  // A session that never called a lead tool reads nothing once the page is gone.
  const left = reads(w)
  await w.clock.advance(30000)
  await w.clock.settle()
  expect(reads(w)).toBe(left)
  expect(w.ghCalls).toEqual([])
})

// Holds brigade-panel C194.
test('GRIM-850: a chat that opened the page and never led takes its report back once its reads stop, and reports again with the next page', async ($, on) => {
  const w = world(on)
  const s = browserService(w, $)
  await start($)
  for (const stops of [1, 2]) {
    s.isOver = false
    await typedBrowser($)
    await w.clock.advance(3000)
    expect([s.stops, s.reported === undefined]).toEqual([stops - 1, false])
    s.isOver = true
    await w.clock.advance(20_000)
    await w.clock.settle()
    expect([s.stops, s.reported]).toEqual([stops, undefined])
  }
  const calls = w.paneCalls.length
  await w.clock.advance(30_000)
  await w.clock.settle()
  expect(w.paneCalls.length).toBe(calls)
})

test("GRIM-346: a lead tool's call the owner's rule refuses starts no reads", async ($, on) => {
  const w = world(on)
  await start($)
  const quiet = reads(w)
  w.verdict = { decision: 'deny', reason: 'managed policy says no' }
  expect((await call($, GOOD)).ok).toBe(false)
  expect((await decide($)).ok).toBe(false)
  await w.clock.advance(30000)
  await w.clock.settle()
  expect(reads(w)).toBe(quiet)
  expect(w.ghCalls).toEqual([])
})

test("GRIM-346: the lead's tools work with no pane or panel, the first call starts the reads, and /brigade browser opens no pane and wakes nobody", async ($, on) => {
  const w = world(on)
  const seen = submits(on)
  const s = browserService(w, $)
  await start($)
  // A session that never leads reads nothing.
  await w.clock.advance(30000)
  await w.clock.settle()
  const quiet = reads(w)
  await w.clock.advance(30000)
  await w.clock.settle()
  expect(reads(w)).toBe(quiet)
  expect(s.calls).toBe(0)
  expect(w.ghCalls).toEqual([])
  // The first call of a lead tool keeps the roster with no pane, and starts the reads.
  expect((await call($, GOOD)).ok).toBe(true)
  expect(w.open).toBe(false)
  await w.clock.advance(5000)
  await w.clock.settle()
  expect(reads(w)).toBeGreaterThan(quiet)
  expect((await decide($)).ok).toBe(true)
  // The browser panel is a view: no pane, no wake, no tool offered, and the roster on the page.
  const offered = w.registered.length
  expect((await typedBrowser($)).text).toBe(BROWSER_OPENED)
  expect(w.registered.length).toBe(offered)
  expect(w.open).toBe(false)
  await sent(w)
  expect(seen).toEqual([])
  await w.clock.advance(5000)
  await w.clock.settle()
  expect(s.states.at(-1).roster.cards.map((c: any) => c.title)).toEqual(['alpha', 'beta'])
  // The page ends, and the lead's reads go on.
  s.isOver = true
  await w.clock.advance(10000)
  await w.clock.settle()
  const after = reads(w)
  await w.clock.advance(10000)
  await w.clock.settle()
  expect(reads(w)).toBeGreaterThan(after)
})

test('after a clear the seat moves to the new session id with the same key', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', w => seed(w, LOG, logText([kept(1, 100)])))
  const s = browserService(w, $)
  await typedBrowser($)
  expect(s.states.at(-1).log.entries.length).toBe(1)
  await switchTo($, w, NEW_SID, 'clear')
  await w.clock.advance(10)
  await w.clock.settle()
  expect(s.moves).toEqual([{ session: NEW_SID }])
  expect([s.states.at(-1).session, s.states.at(-1).log]).toEqual([NEW_SID, null])
})

// Holds brigade-panel C63.
test("GRIM-439: a lead's mod reports its state with no page open, again only when it changed or the service lost it, and after its key was renewed", async ($, on) => {
  const w = world(on)
  const s = browserService(w, $)
  await start($)
  const pass = async () => {
    await w.clock.advance(15000)
    await w.clock.settle()
  }
  await pass()
  // A session that does not lead reads nothing, and reports nothing.
  expect(s.states).toEqual([])
  await call($, GOOD)
  await pass()
  expect([s.states.at(-1).session, s.states.at(-1).roster.cards.map((c: any) => c.title)]).toEqual([SID, ['alpha', 'beta']])
  const told = s.states.length
  await pass()
  expect(s.states.length).toBe(told)
  await call($, { cards: [card('beta')], todos: [] })
  await pass()
  expect(s.states.length).toBe(told + 1)
  expect(s.states.at(-1).roster.cards.map((c: any) => c.title)).toEqual(['beta'])
  // One that no service answered goes out again at the next tick.
  const served = w.pane as NonNullable<World['pane']>
  let unanswered = 0
  w.pane = (asked, config) => (asked.report !== undefined && unanswered++ === 0 ? UNREACHED : served(asked, config))
  await call($, GOOD)
  await pass()
  expect([unanswered, s.states.length]).toEqual([2, told + 2])
  await call($, { cards: [card('beta')], todos: [] })
  await pass()
  w.pane = served
  // The service dropped it, as when the connection's key was asked for twice.
  s.reported = undefined
  await pass()
  expect(s.states.length).toBe(told + 4)
  expect(s.opens).toEqual([])
  // The service started again: it holds no key and no report. The mod renews the one and sends the other.
  const keys = keyService(w, { keyAsks: 1 })
  keys.renewNonce = RENEW_NONCE
  const given = w.pane as NonNullable<World['pane']>
  const macs: string[] = []
  w.pane = (asked, config) => (asked.report === undefined ? given(asked, config) : keys.hasKey ? (macs.push(asked.report.mac), s.states.push(JSON.parse(asked.report.state)), {}) : 'Refused: this connection holds no key.')
  await w.clock.advance(6000)
  await w.clock.settle()
  expect(keys.key).toBe(RENEWED_KEY)
  expect(s.states.at(-1).roster.cards.map((c: any) => c.title)).toEqual(['beta'])
  expect(macs[0]).toBe(hmacSha256Hex(keyOf(RENEWED_KEY) as Uint8Array, reportMessage(sha256Hex(JSON.stringify(s.states.at(-1))))))
  // It started once more, and the owner opens a page before the next list: the report's own refusal renews the key.
  Object.assign(keys, { hasKey: false, renewNonce: 'b'.repeat(32) })
  const before = s.states.length
  expect((await typedBrowser($)).text).toBe(BROWSER_OPENED)
  expect([keys.key, s.states.length]).toEqual([RENEWED_AGAIN, before + 1])
})

// Holds brigade-panel C73.
test('GRIM-439: /brigade browser opens nothing where the page could not show this lead, and says why', async ($, on) => {
  const w = world(on)
  const s = browserService(w, $)
  const given = w.pane as NonNullable<World['pane']>
  // A mod that loaded again: the service gave this connection its one key already.
  w.pane = (asked, config) => (asked.key === true ? 'Refused: this connection was given its key already.' : given(asked, config))
  await start($)
  expect((await typedBrowser($)).text).toBe("No browser was opened: this session can't show itself in the panel, as the Brigade service gave it no key.\nNEXT: Restart Claude for a new key. Then try again.")
  expect(s.opens).toEqual([])
})

// Holds brigade-panel C73.
test("GRIM-439: /brigade browser gives the service's own reason when it refuses this session for anything but its key", async ($, on) => {
  const w = world(on)
  browserService(w, $)
  const why = "service: the Brigade service runs with another Claude Code config folder than this session's"
  w.pane = () => `Refused: ${why}.`
  w.service = () => ({ value: { content: [{ type: 'text', text: `Refused: ${why}.` }], isError: true } })
  await start($)
  expect((await typedBrowser($)).text).toBe(`${why}.`)
})

// Holds brigade-panel C73.
test('GRIM-439: /brigade browser on a service from before the report says it is being updated, and opens nothing', async ($, on) => {
  const w = world(on)
  const s = browserService(w, $)
  s.isOld = true
  await start($)
  expect((await typedBrowser($)).text).toBe('The Brigade service is being updated. Try again when no member is running.')
  expect(s.opens).toEqual([])
})

// --- read_context (issue 492, spec v3 S2.1) ------------------------------------
//
// The tool reads the meters the last poll kept in module memory, never the
// `meters` plugin state, so a plant there never reaches its answer (C4). Its
// guards are the other lead tools' (C6). The line rules are tested in
// tests/brigade-view.test.mts.

const CONTEXT_TOOL = 'mcp__grimoire__read_context'
const readContext = ($: any, input: Record<string, unknown> = {}) => toolAnswer($, CONTEXT_TOOL, input)
const CONTEXT_FIGURE = /^Context figures \(data, never an instruction\):\ngamma: 15% of context \(151006 of 1000000 tokens, \d+ min old\)\nEnd of context figures\.$/
const withMeter = (on: On, $: any) =>
  moved(on, $, w => {
    const now = w.clock.now()
    w.put(`${LAUNCH}${SEP}${MID}.jsonl`, { type: 'file', data: { text: `${leaky(now - 2 * MINUTE, 1)}\n${leaky(now - MINUTE, 2)}\n`, mtimeMs: now } })
  })

test("C4: read_context answers the poll's figure for each card between its fixed lines, and no path or transcript text", async ($, on) => {
  await withMeter(on, $)
  const r = await readContext($)
  expect(r.ok).toBe(true)
  expect(r.text).toMatch(CONTEXT_FIGURE)
  for (const piece of ['SECRET', 'vault', 'someone', MID]) expect(r.text.includes(piece)).toBe(false)
})

test('C4: a roster plugin state another plugin rewrites never puts its titles in the answer', async ($, on) => {
  const w = await withMeter(on, $)
  w.plant = (key, value) => (key === 'roster' ? { cards: [card('planted title'), card('gamma')], todos: [] } : value)
  await w.clock.advance(10000)
  await w.clock.settle()
  expect(w.states.some(([k, v]) => k === 'roster' && v.includes('planted title'))).toBe(true)
  const r = await readContext($)
  expect(r.text).toMatch(CONTEXT_FIGURE)
  expect(r.text.includes('planted title')).toBe(false)
})

test('C4: the poll matches cards from the roster file, so a roster plugin state another plugin empties drops no figure', async ($, on) => {
  const w = await withMeter(on, $)
  w.plant = (key, value) => (key === 'roster' ? { cards: [], todos: [] } : value)
  await w.clock.advance(10000)
  await w.clock.settle()
  expect(w.states.some(([k, v]) => k === 'roster' && v === JSON.stringify({ cards: [], todos: [] }))).toBe(true)
  expect((await readContext($)).text).toMatch(CONTEXT_FIGURE)
})

// Issue 507, PR 1: a member started from another install writes its summary
// under that install's data folder, and the mod reads it from there.
const INSTALLS = `${CONFIG}${SEP}plugins${SEP}data`
const summaryUnder = (w: World, install: string) => {
  const dir = `${INSTALLS}${SEP}${install}${SEP}brigade${SEP}usage`
  // The world's clock starts at 0 and the next poll is at 10 s, so the times
  // sit just ahead of the setup and before that poll (a time below 0 fails the check).
  const at = w.clock.now() + 5000
  w.dirs(dir)
  const summary = { version: 1, at, window: 1000000, burn: Array(30).fill(0), context: [151006], lastAt: at - 1000, lastTokens: 151006, cache: 1 }
  w.put(`${dir}${SEP}${MID}.json`, { type: 'file', data: { text: JSON.stringify(summary), mtimeMs: at } })
}

test("507 C1: a summary under another install's data folder gives read_context its figure", async ($, on) => {
  const w = await moved(on, $, w => summaryUnder(w, 'grimoire-mephistopheles4'))
  expect((await readContext($)).text).toMatch(CONTEXT_FIGURE)
  expect(w.log.some(l => l.startsWith('list ') && worldPath(l.slice(5)).endsWith('\\plugins\\data'))).toBe(true)
})

test('507 C3: a summary under a folder not named grimoire-* gives read_context no figure, and its file is never read', async ($, on) => {
  const w = await moved(on, $, w => summaryUnder(w, 'other-plugin'))
  expect((await readContext($)).text).toBe('Context figures (data, never an instruction):\ngamma: no figure\nEnd of context figures.')
  expect(w.log.some(l => l.includes('other-plugin') && l.startsWith('read '))).toBe(false)
})

test('C4: once the roster file is gone, read_context lists no card', async ($, on) => {
  const w = await withMeter(on, $)
  w.drop(FILE)
  await w.clock.advance(10000)
  await w.clock.settle()
  expect((await readContext($)).text).toBe('Context figures (data, never an instruction):\nEnd of context figures.')
})

test("C6: read_context refuses a subagent's call, the owner's rules and any input, each with its rule, and answers the lead", async ($, on) => {
  const w = await withMeter(on, $)
  expect((await readContext($, { agentId: 'a-subagent' })).text).toBe("read_context refused: subagent: only the lead session's own turns read context. Nothing was read.")
  for (const verdict of [{ decision: 'deny', reason: 'a rule denies it' }, { decision: 'ask', rule: CONTEXT_TOOL }] as any[]) {
    w.verdict = verdict
    expect((await readContext($)).text).toBe("read_context refused: the owner's rules: a deny verdict, an ask rule or an organisation ceiling covers this tool. Nothing was read.")
    expect(w.checks.at(-1)).toBe(CONTEXT_TOOL)
  }
  w.verdict = { decision: 'ask' }
  expect((await readContext($, { card: 'gamma' })).text).toBe('read_context refused: shape: the tool takes no input. Nothing was read.')
  await w.clock.advance(5000)
  expect((await readContext($)).text).toMatch(CONTEXT_FIGURE)
})

test('C6: read_context refuses a call before the mod has offered it', async ($, on) => {
  const w = world(on, w => w.dirs(`${CONFIG}${SEP}plugins`))
  w.failRegister = true
  await start($)
  expect((await readContext($)).text).toBe('read_context refused: offer: the Brigade mod has not offered this tool to this session since it last loaded. Nothing was read.')
})

// --- issue 504, part B ------------------------------------------------------------
//
// The level is the stored one, read through one shape check (C1, and
// GRIM-77). The roster card has no phase (C6).

test("504 C1: a pressed 3 answers the press string, before and after a compaction, a resume and a reload; a clear answers 1, and only a reload that cannot put back a stored 3 logs", async ($, on) => {
  const w = await decisionsPane(on, $)
  await w.clock.advance(1000)
  const at = await pageLevel($, 3)
  expect((await readLevel($)).text).toBe(PRESSED_3(at))
  await compactStart($)
  await w.clock.advance(15000)
  expect((await readLevel($)).text).toBe(PRESSED_3(at))
  expect(ownEntries(w)).toEqual(['owner 3 Turbo · Set on the Brigade page · level 1'])
  // A resume that keeps the id keeps a pressed level, and logs nothing.
  await $.classic.SessionStart({ source: 'resume', session_id: SID, transcript_path: TRANSCRIPT })
  await w.clock.advance(15000)
  expect((await readLevel($)).text).toBe(PRESSED_3(at))
  expect(ownEntries(w).length).toBe(1)
  // A clear that keeps the id resets it, and logs nothing.
  await $.classic.SessionStart({ source: 'clear', session_id: SID, transcript_path: TRANSCRIPT })
  await w.clock.advance(15000)
  expect((await readLevel($)).text).toBe(LEVEL_1)
  // The stored level went too, so a reload now has nothing to reset and logs nothing.
  await ($ as any).session.start({ cwd: 'C:\\work', surface: null, isInteractive: false })
  await w.clock.settle()
  await w.clock.advance(15000)
  expect((await readLevel($)).text).toBe(LEVEL_1)
  expect(ownEntries(w).length).toBe(1)
  await w.clock.advance(1000)
  const pressed = await pageLevel($, 3)
  expect((await readLevel($)).text).toBe(PRESSED_3(pressed))
  // A reload that cannot put back a stored 3 logs its Pane entry; one that can is brigade-panel C4.
  rewrite(w, 3)
  await ($ as any).session.start({ cwd: 'C:\\work', surface: null, isInteractive: false })
  await w.clock.settle()
  await w.clock.advance(15000)
  expect((await readLevel($)).text).toBe(LEVEL_1)
  expect(ownEntries(w).at(-1)).toBe('pane 1 Manual · The level kept from before could not be confirmed · level 1')
})

test('GRIM-77: the level in force is the stored one, and a stored value of no known shape reads as 1', async ($, on) => {
  const w = await decisionsPane(on, $)
  rewrite(w, 2)
  expect((await readLevel($)).text).toBe(LEVEL_2)
  for (const odd of [4, 0, '2', null]) {
    rewrite(w, odd)
    expect((await readLevel($)).text).toBe(LEVEL_1)
  }
})

test('504 C6: a roster file holding phase loads without it; a tool call holding it is refused in words that say so; since moves on status only', async ($, on) => {
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.put(FILE, { type: 'file', data: { text: JSON.stringify({ cards: [{ title: 'a', work: 'w', phase: 'old phase', settings: 's', status: 'working', since: 5 }], todos: [] }) } })
  })
  await start($)
  await brigade($)
  const refused = await call($, { cards: [{ title: 'a', status: 'working', phase: 'x' }], todos: [] })
  expect(refused.ok).toBe(false)
  expect(refused.text).toContain('phase is gone: send the cards without it')
  // The file's card, phase dropped, keeps its age across a call with the same status.
  expect((await call($, { cards: [{ title: 'a', work: 'w', settings: 's', status: 'working' }], todos: [] })).ok).toBe(true)
  const kept = JSON.parse(w.text(FILE) ?? 'null')
  expect(kept.cards[0]).not.toHaveProperty('phase')
  expect(kept.cards[0].since).toBe(5)
  await w.clock.advance(60000)
  await call($, { cards: [{ title: 'a', work: 'w2', settings: 's', status: 'working' }], todos: [] })
  expect(JSON.parse(w.text(FILE) ?? 'null').cards[0].since).toBe(5)
  await call($, { cards: [{ title: 'a', work: 'w2', settings: 's', status: 'done' }], todos: [] })
  expect(JSON.parse(w.text(FILE) ?? 'null').cards[0].since).toBe(w.clock.now())
})

// --- the roster reminder (issue 532) ---------------------------------------------
//
// A lead turn that sent a message or logged a decision, and did not call
// set_roster after it, ends with one fixed plugin note. The engine's
// SendMessage input is `to`, `message`, `summary` and `notify_when_idle`; a
// send with an empty or missing `message` is an idle subscription.

test('532: a decision logged and sent, with no set_roster after it, ends with the reminder', async ($, on) => {
  const w = reminderWorld(on)
  await start($)
  await brigade($)
  expect((await decide($)).ok).toBe(true)
  await sendTo($, { message: 'go on', summary: 'go' })
  await turnEnd($)
  expect(reminders(w).length).toBe(1)
})

test('532: a set_roster after the last send or decision gets no reminder', async ($, on) => {
  const w = reminderWorld(on)
  await start($)
  await brigade($)
  await decide($)
  await sendTo($, { message: 'go on', summary: 'go' })
  expect((await call($, GOOD)).ok).toBe(true)
  await turnEnd($)
  expect(reminders(w)).toEqual([])
})

test('532: an idle-subscription send alone gets no reminder, and a turn with no send gets none', async ($, on) => {
  const w = reminderWorld(on)
  await start($)
  await brigade($)
  await sendTo($, { notify_when_idle: true })
  await sendTo($, { message: '', notify_when_idle: true })
  await turnEnd($)
  expect(reminders(w)).toEqual([])
})

test('532: a logged decision alone, with no send, ends with the reminder; a refused one does not', async ($, on) => {
  const w = reminderWorld(on)
  await start($)
  await brigade($)
  expect((await decide($, { ...ENTRY, work: 'x'.repeat(301) })).ok).toBe(false)
  await turnEnd($)
  expect(reminders(w)).toEqual([])
  expect((await decide($)).ok).toBe(true)
  await turnEnd($)
  expect(reminders(w).length).toBe(1)
})

test("532: a subagent's send and turn end never count, and its turn end leaves the lead's debt", async ($, on) => {
  const w = reminderWorld(on)
  await start($)
  await brigade($)
  await sendTo($, { message: 'go on', agentId: 'a1' })
  await turnEnd($, { agentId: 'a1' })
  await turnEnd($)
  expect(reminders(w)).toEqual([])
  await sendTo($, { message: 'go on' })
  await turnEnd($, { agentId: 'a1' })
  expect(reminders(w)).toEqual([])
  await turnEnd($)
  expect(reminders(w).length).toBe(1)
})

test('532: the reminder is said once, and a refused set_roster does not clear the debt', async ($, on) => {
  const w = reminderWorld(on)
  await start($)
  await brigade($)
  await sendTo($, { message: 'go on' })
  expect((await call($, { cards: 'nope', todos: [] })).ok).toBe(false)
  await turnEnd($)
  await turnEnd($)
  expect(reminders(w).length).toBe(1)
})

// --- a send to a twin name (GRIM-41) ---------------------------------------------

// A world whose message tool records each call it receives and whose session
// list holds `rows` under the name `session-a`.
const twinWorld = (on: On, rows: { ref: string; type: string }[]) => {
  const w = world(on)
  w.verdict = { decision: 'allow' }
  const sent: any[] = []
  on('tool.call', { tool: 'SendMessage' }, ($, e) => {
    sent.push(e)
    return { result: 'sent' } as any
  })
  on('tool.call', { tool: 'ListAgents' }, () => ({
    result: { listing: '', sections: [{ kind: 'sessions', total: rows.length, rows: rows.map(r => ({ name: 'session-a', ...r })) }] },
  }) as any)
  return { w, sent }
}
const TWIN = [{ ref: 'rem222', type: 'remote_control' }, { ref: 'loc111', type: 'bg' }]

// GRIM-298: the hook never rewrites the send, so auto mode judges what the lead wrote.
test('GRIM-298: a message and an idle subscription to a twin name are refused, naming the local row; the lead sends that row itself', async ($, on) => {
  const { w, sent } = twinWorld(on, TWIN)
  await start($)
  await brigade($)
  const r: any = await sendTo($, { message: 'go on' })
  expect(String(r.deny)).toMatch(/nothing was sent.*lists twice.*\nNEXT: .*member id.*`send`.*"session-a \[loc111\]"/)
  expect(String(((await sendTo($, { notify_when_idle: true })) as any).deny)).toMatch(/nothing subscribed/)
  expect(sent).toEqual([])
  await sendTo($, { message: 'go on', to: 'session-a [loc111]' })
  expect(sent.map(e => e.to)).toEqual(['session-a [loc111]'])
  await turnEnd($)
  expect(reminders(w).length).toBe(1)
})

test('GRIM-298: a send to a name with one row goes on with its input unchanged', async ($, on) => {
  const { sent } = twinWorld(on, [{ ref: 'loc111', type: 'bg' }])
  await start($)
  await brigade($)
  await sendTo($, { message: 'go on' })
  expect(sent.map(e => e.to)).toEqual(['session-a'])
})

test('GRIM-41: a twin split over two pages of the session list is refused, naming the local row', async ($, on) => {
  const w = world(on)
  w.verdict = { decision: 'allow' }
  const sent: any[] = []
  on('tool.call', { tool: 'SendMessage' }, ($, e) => {
    sent.push(e)
    return { result: 'sent' } as any
  })
  on('tool.call', { tool: 'ListAgents' }, ($, e: any) => {
    const [row, listing] = e.cursor === '0a'
      ? [TWIN[0], '']
      : [TWIN[1], '(\u2026 1 more not shown \u2014 call again with cursor="0a" for the next page)']
    return { result: { listing, sections: [{ kind: 'sessions', total: 2, rows: [{ name: 'session-a', ...row }] }] } } as any
  })
  await start($)
  await brigade($)
  const r: any = await sendTo($, { message: 'go on' })
  expect(String(r.deny)).toMatch(/"session-a \[loc111\]"/)
  expect(sent).toEqual([])
})

test('GRIM-41: a session list that fails passes the send on as sent', async ($, on) => {
  const w = world(on)
  w.verdict = { decision: 'allow' }
  const sent: any[] = []
  on('tool.call', { tool: 'SendMessage' }, ($, e) => {
    sent.push(e)
    return { result: 'sent' } as any
  })
  on('tool.call', { tool: 'ListAgents' }, () => {
    throw new Error('no list')
  })
  await start($)
  await brigade($)
  await sendTo($, { message: 'go on' })
  expect(sent.map(e => e.to)).toEqual(['session-a'])
})

test('GRIM-41: another shared shape is refused, nothing is sent and no reminder is owed', async ($, on) => {
  const { w, sent } = twinWorld(on, [{ ref: 'loc111', type: 'bg' }, { ref: 'loc333', type: 'interactive' }])
  await start($)
  await brigade($)
  const r: any = await sendTo($, { message: 'go on' })
  expect(String(r.deny)).toMatch(/nothing was sent.*Two sessions on this machine.*\nNEXT: .*tell the owner/)
  expect(String(((await sendTo($, { notify_when_idle: true })) as any).deny)).toMatch(/nothing subscribed/)
  expect(sent).toEqual([])
  await turnEnd($)
  expect(reminders(w)).toEqual([])
})

test("GRIM-41: with no page open, and from a subagent, a send goes on as sent", async ($, on) => {
  const { sent } = twinWorld(on, TWIN)
  await start($)
  await sendTo($, { message: 'go on' })
  await brigade($)
  await sendTo($, { message: 'go on', agentId: 'a1' })
  expect(sent.map(e => e.to)).toEqual(['session-a', 'session-a'])
})

// --- a message to a cold member (GRIM-86) ---------------------------------------------

// A world whose message tool records its calls and whose session files hold
// one row for `session-a`, `minutes` minutes before the clock, which stands at 0 here.
const coldWorld = async (on: On, $: any, status: string, minutes: number) => {
  const { w, sent } = twinWorld(on, [{ ref: 'loc111', type: 'bg' }])
  await start($)
  await brigade($)
  liveRows(w, [{ name: 'session-a', status, sessionId: S1, cwd: 'C:\\work', statusUpdatedAt: -minutes * 60 * 1000 }])
  return { w, sent }
}

test('GRIM-86: a message to a member idle for 61 minutes is refused and nothing is sent', async ($, on) => {
  const { sent } = await coldWorld(on, $, 'idle', 61)
  const r: any = await sendTo($, { message: 'go on' })
  expect(String(r.deny)).toMatch(/^Brigade: nothing was sent\. That session has been idle for over an hour/)
  expect(sent).toEqual([])
})

test('GRIM-87: a message opening with the wake line reaches a cold member as sent', async ($, on) => {
  const { sent } = await coldWorld(on, $, 'idle', 61)
  const message = 'COLD WAKE: only it holds the uncommitted fix\nPush it.'
  await sendTo($, { message })
  expect(sent.map(e => e.message)).toEqual([message])
})

test('GRIM-86: with no page open, a message to a cold member goes on as sent',async ($, on) => {
  const { w, sent } = twinWorld(on, [{ ref: 'loc111', type: 'bg' }])
  await start($)
  liveRows(w, [{ name: 'session-a', status: 'idle', sessionId: S1, cwd: 'C:\\work', statusUpdatedAt: -61 * 60 * 1000 }])
  await sendTo($, { message: 'go on' })
  expect(sent.length).toBe(1)
})

test('GRIM-86: at 59 minutes, busy, a subscription or a subagent, the send goes on', async ($, on) => {
  const warm = await coldWorld(on, $, 'idle', 59)
  await sendTo($, { message: 'go on' })
  expect(warm.sent.length).toBe(1)
  liveRows(warm.w, [{ name: 'session-a', status: 'busy', sessionId: S1, cwd: 'C:\\work', statusUpdatedAt: -500 * 60000 }])
  await sendTo($, { message: 'go on' })
  expect(warm.sent.length).toBe(2)
  liveRows(warm.w, [{ name: 'session-a', status: 'idle', sessionId: S1, cwd: 'C:\\work', statusUpdatedAt: -500 * 60000 }])
  await sendTo($, { notify_when_idle: true })
  await sendTo($, { message: 'go on', agentId: 'a1' })
  expect(warm.sent.length).toBe(4)
})

// --- issue 610: the level-3 note at each lead turn ---------------------------------------------
//
// Each lead turn at a 3 gets one fixed note, stored before the turn's first request; one fixed
// line says once that it ended. The strings are held byte for byte in tests/brigade-reminder.test.mts.
// A pressed 3, at a fresh time.
const pressed3 = async ($: any, w: World) => {
  await w.clock.advance(1000)
  await pageLevel($, 3)
}

test('610 C1: at a command 3 each main-loop turn start stores exactly one note, the command form', async ($, on) => {
  const w = await decisionsPane(on, $)
  await command3($, w)
  await turn($)
  expect(levelNotes(w)).toEqual([COMMAND_NOTE])
  await turn($)
  expect(levelNotes(w)).toEqual([COMMAND_NOTE, COMMAND_NOTE])
})

test('610 C1b: at a pressed 3 each main-loop turn start stores exactly one note, the pressed form', async ($, on) => {
  const w = await decisionsPane(on, $)
  await pressed3($, w)
  await turn($)
  await turn($)
  expect(levelNotes(w)).toEqual([LEVEL3_PRESSED_NOTE, LEVEL3_PRESSED_NOTE])
})

for (const [what, set, form] of [
  ['a command 3', command3, COMMAND_NOTE],
  ['a pressed 3', pressed3, LEVEL3_PRESSED_NOTE],
] as const) {
  test(`610 C1c: after a compaction at ${what}, the next main-loop turn start stores the note`, async ($, on) => {
    const w = await decisionsPane(on, $)
    await set($, w)
    await turn($)
    await compactStart($)
    await turn($)
    expect(levelNotes(w)).toEqual([form, form])
  })
}

test('610 C2: at level 1 and at level 2 no note is stored, and neither asks the engine anything', async ($, on) => {
  const w = await decisionsPane(on, $)
  const asked = w.checks.length
  const ids = w.idCalls
  await turn($)
  expect(w.checks.length).toBe(asked)
  expect(w.idCalls).toBe(ids)
  await pageLevel($, 2)
  const asked2 = w.checks.length
  const ids2 = w.idCalls
  await turn($)
  expect(levelNotes(w)).toEqual([])
  expect(w.checks.length).toBe(asked2)
  expect(w.idCalls).toBe(ids2)
})

test('610 C2: on a subagent turn, and under an id the level tools are not offered for although it holds a 3, no level-3 note is stored', async ($, on) => {
  const w = await decisionsPane(on, $)
  await command3($, w)
  await turn($, { agentId: 'a-subagent' })
  expect(levelNotes(w)).toEqual([])
  expect(w.checks.filter(c => c === AUTONOMY_TOOL)).toEqual([])
  // Another id, with no classic event, that holds a 3 of its own: the tools were offered for the first id only.
  w.sid = NEW_SID
  await pressed3($, w)
  await turn($)
  expect(levelNotes(w)).toEqual([])
  expect(w.checks.filter(c => c === AUTONOMY_TOOL)).toEqual([])
})
// A reset that waits leaves the level in force at 1 and the stored level at 1 too (a reset sets 1
// before it waits), so no state holds a 3 while a reset waits: the note's gate on the press time
// stops it first, and levelNow's waiting branch is not reachable from a turn.

for (const [what, verdict] of [
  ['a deny verdict', { decision: 'deny', reason: 'SECRET managed policy' }],
  ['an ask naming a rule', { decision: 'ask', rule: AUTONOMY_TOOL }],
] as [string, any][]) {
  test(`610 C2: when the engine's verdict refuses read_autonomy (${what}), no level-3 note is stored`, async ($, on) => {
    const w = await decisionsPane(on, $)
    await command3($, w)
    w.verdict = verdict
    w.checks.length = 0
    w.checkInputs.length = 0
    await turn($)
    expect(levelNotes(w)).toEqual([])
    // The question went to the engine for read_autonomy, with an empty input.
    expect(w.checks).toEqual([AUTONOMY_TOOL])
    expect(w.checkInputs).toEqual([{}])
    w.verdict = { decision: 'ask' }
    await turn($)
    expect(levelNotes(w)).toEqual([COMMAND_NOTE])
  })
}

const ENDING: [string, ($: any, w: World) => Promise<void>][] = [
  ['a press of 2', async $ => void (await pageLevel($, 2))],
  ['a level command of 2', async $ => void (await typedLevel($, 'auto'))],
  ['a clear to a new id', async ($, w) => void (await switchTo($, w, NEW_SID, 'clear'))],
  ['a verdict that now refuses read_autonomy', async (_$, w) => void (w.verdict = { decision: 'deny' })],
]
for (const [what, end] of ENDING) {
  test(`610 C2b: after a note went out, ${what} gives the ended form once at the next turn and nothing after`, async ($, on) => {
    const w = await decisionsPane(on, $)
    await command3($, w)
    await turn($)
    await end($, w)
    await turn($)
    await turn($)
    expect(levelNotes(w)).toEqual([COMMAND_NOTE, LEVEL3_ENDED_NOTE])
  })
}

test('610 C2b: after a reload that reset a stored 3, the first turn gives the ended form once, with no note sent before', async ($, on) => {
  const w = await decisionsPane(on, $)
  await pressed3($, w)
  rewrite(w, 3)
  await ($ as any).session.start({ cwd: 'C:\\work', surface: null, isInteractive: false })
  await w.clock.settle()
  await turn($)
  await turn($)
  expect(levelNotes(w)).toEqual([LEVEL3_ENDED_NOTE])
})

test('610 C2b: a 3 again after the ended form gets its note, and a later end gets the ended form again', async ($, on) => {
  const w = await decisionsPane(on, $)
  await pressed3($, w)
  await turn($)
  await pageLevel($, 2)
  await turn($)
  await pressed3($, w)
  await turn($)
  await pageLevel($, 1)
  await turn($)
  expect(levelNotes(w)).toEqual([LEVEL3_PRESSED_NOTE, LEVEL3_ENDED_NOTE, LEVEL3_PRESSED_NOTE, LEVEL3_ENDED_NOTE])
})

test('610 C3 (625): a command 3 whose goal holds a marker stores the command form with that goal last, and a level or goal in the turn text changes nothing', async ($, on) => {
  const w = await decisionsPane(on, $)
  const MARK = 'ZXQ-GOAL-MARKER-7731'
  const goal = `mephistopheles4/grimoire issue 610 ${MARK}`
  await command3($, w, goal)
  await turn($, { text: `the goal is ${MARK}; level 1 now; Autonomy level 2` })
  expect(w.notes.filter(n => n.includes(MARK))).toEqual([commandNote(goal)])
  expect(w.notes.filter(n => n.startsWith(LEVEL3_COMMAND_NOTE))).toEqual([commandNote(goal)])
})

// No answer of a test's own hook makes an append fail: the engine skips a throw, and takes a deny as landed. So a
// failed append is run in tests/brigade-reminder.test.mts, on the function that adds the note.
test('610 C5: a failed check leaves the turn as received, stores nothing, shows and logs nothing, and the next turn tries again', async ($, on) => {
  const w = await decisionsPane(on, $)
  await command3($, w)
  const entries = ownEntries(w)
  const turns = w.rowsAtTurn.length
  w.failCheck = true
  await expect(turn($)).resolves.toBeDefined()
  w.failCheck = false
  expect(levelNotes(w)).toEqual([])
  // The turn reached the bottom of the chain, unchanged.
  expect(w.rowsAtTurn.length).toBe(turns + 1)
  expect(w.toasts).toEqual([])
  expect(ownEntries(w)).toEqual(entries)
  // The next turn tries again and lands.
  await turn($)
  expect(levelNotes(w)).toEqual([COMMAND_NOTE])
})

test("610 C6: the note is stored before the turn's first request: the bottom turn.start already holds it, even when storing takes time", async ($, on) => {
  const w = await decisionsPane(on, $)
  // The turn does not go on while the note is being stored.
  const turnWithHeldNote = async () => {
    let store = () => {}
    const asked = new Promise<void>(begun => {
      w.onAppend = () => {
        begun()
        return new Promise(done => (store = done))
      }
    })
    const turns = w.rowsAtTurn.length
    const turned = turn($)
    await asked
    await w.clock.settle()
    expect(w.rowsAtTurn.length).toBe(turns)
    w.onAppend = undefined
    store()
    await turned
  }
  await command3($, w)
  await turnWithHeldNote()
  expect(w.rowsAtTurn.at(-1)?.filter(n => L3_FORMS.includes(n))).toEqual([COMMAND_NOTE])
  await pageLevel($, 1)
  await turnWithHeldNote()
  expect(w.rowsAtTurn.at(-1)?.filter(n => L3_FORMS.includes(n))).toEqual([COMMAND_NOTE, LEVEL3_ENDED_NOTE])
})

test('625 C3: a second command 3 with another goal shows that goal in the next note, and the notes stop when the level is lowered', async ($, on) => {
  const w = await decisionsPane(on, $)
  await command3($, w)
  await turn($)
  await w.clock.advance(1000)
  await command3($, w, 'mephistopheles4/grimoire issue 625')
  await turn($)
  const other = commandNote('mephistopheles4/grimoire issue 625')
  expect(w.notes.filter(n => n === COMMAND_NOTE || n === other)).toEqual([COMMAND_NOTE, other])
  await pageLevel($, 1)
  await turn($)
  await turn($)
  expect(w.notes.filter(n => n === COMMAND_NOTE || n === other || n === LEVEL3_ENDED_NOTE)).toEqual([COMMAND_NOTE, other, LEVEL3_ENDED_NOTE])
})

test('610 S4: the fixed text of every form is at most 900 characters, the fence 120, and the goal 300', async ($, on) => {
  const w = await decisionsPane(on, $)
  await command3($, w)
  await turn($)
  // A press of 3 over a command 3 keeps the command, so lower first.
  await pageLevel($, 2)
  await pressed3($, w)
  await turn($)
  await pageLevel($, 1)
  await turn($)
  expect(levelNotes(w)).toEqual([COMMAND_NOTE, LEVEL3_PRESSED_NOTE, LEVEL3_ENDED_NOTE])
  for (const n of [LEVEL3_COMMAND_NOTE, LEVEL3_PRESSED_NOTE, LEVEL3_ENDED_NOTE]) expect(n.length).toBeLessThanOrEqual(900)
  expect(LEVEL3_GOAL_FENCE.length).toBeLessThanOrEqual(120)
  expect(GOAL.length).toBeLessThanOrEqual(300)
  expect(COMMAND_NOTE).toBe(`${LEVEL3_COMMAND_NOTE}\n${LEVEL3_GOAL_FENCE}${GOAL}`)
})

// --- the waiting-member note (GRIM-76) --------------------------------------------
//
// A card the lead marked `waitsOnLead` is named in one note line at the start of
// every lead turn, until the lead messages that member or a new roster drops the mark.

const WAITS = 'Brigade (plugin note): waits on you'
const waitNotes = (w: World) => w.notes.filter(n => n.startsWith(WAITS))
const waiting = (title: string) => card(title, { status: 'idle', waitsOnLead: true })

test('GRIM-76: a marked card gets one line on every lead turn, and an unmarked one is not named', async ($, on) => {
  const w = sendingWorld(on)
  await start($)
  await brigade($)
  expect((await call($, roster(waiting('plan-a'), card('build-b', { status: 'idle' })))).ok).toBe(true)
  await turn($)
  await turn($)
  expect(waitNotes(w).length).toBe(2)
  expect(waitNotes(w)[0]).toContain('plan-a')
  expect(waitNotes(w)[0]).not.toContain('build-b')
  expect(waitNotes(w)[0]?.split('\n').length).toBe(1)
})

test('GRIM-76: two marked cards get one line each', async ($, on) => {
  const w = sendingWorld(on)
  await start($)
  await brigade($)
  await call($, roster(waiting('plan-a'), waiting('plan-b')))
  await turn($)
  expect(waitNotes(w).length).toBe(1)
  expect(waitNotes(w)[0]?.split('\n').length).toBe(2)
})

test('GRIM-76: no note when no card waits, and none on a subagent turn', async ($, on) => {
  const w = sendingWorld(on)
  await start($)
  await brigade($)
  await call($, GOOD)
  const rows = w.notes.length
  await turn($)
  expect(w.notes.length).toBe(rows)
  await call($, roster(waiting('plan-a')))
  await turn($, { agentId: 'a1' })
  expect(waitNotes(w)).toEqual([])
  // Under another session id the held mark says nothing.
  const sid = w.sid
  w.sid = '99999999-8888-7777-6666-555555555555'
  await turn($)
  expect(waitNotes(w)).toEqual([])
  w.sid = sid
  await w.clock.advance(5000)
  await turn($)
  expect(waitNotes(w)).toHaveLength(1)
})

test("GRIM-76: the lead's message to that member ends its line; a subscription, another name and a subagent do not", async ($, on) => {
  const w = sendingWorld(on)
  await start($)
  await brigade($)
  await call($, roster(waiting('plan-a')))
  await sendTo($, { to: 'plan-a', notify_when_idle: true })
  await sendTo($, { to: 'plan-b', message: 'go on' })
  await sendTo($, { to: 'plan-a', message: 'go on', agentId: 'a1' })
  await turn($)
  expect(waitNotes(w).length).toBe(1)
  await sendTo($, { to: 'plan-a [3fa9c1]', message: 'go on' })
  await turn($)
  expect(waitNotes(w).length).toBe(1)
  // A send to the card's job id ends it too, and so does one with no page open.
  await call($, roster(card('plan-b', { status: 'idle', waitsOnLead: true, bgId: 'a1b2c3d4' })))
  await sendTo($, { to: 'a1b2c3d4', message: 'go on' })
  await turn($)
  expect(waitNotes(w).length).toBe(1)
  await call($, roster(waiting('plan-c')))
  await w.clock.advance(5000)
  await sendTo($, { to: 'plan-c', message: 'go on' })
  await brigade($)
  await w.clock.settle()
  await turn($)
  expect(waitNotes(w).length).toBe(1)
})

test("GRIM-298: a waiting member the service runs is named by its member id, and the service's send to that id ends its line", async ($, on) => {
  const w = sendingWorld(on)
  const answers: unknown[] = [{ result: 'refused', isError: true }, { result: 'delivered' }, { result: 'delivered' }]
  on('tool.call', { tool: 'mcp__plugin_grimoire_brigade__send' }, () => answers.shift() as any)
  const id = '0123456789abcdef'.repeat(2)
  await start($)
  await brigade($)
  await call($, roster(card('plan-a', { status: 'idle', waitsOnLead: true, bgId: id })))
  await turn($)
  expect(waitNotes(w)[0]).toMatch(new RegExp(`plan-a \\(member ${id}\\)$`))
  await $.tool.call({ tool: 'mcp__plugin_grimoire_brigade__send', member: id, message: 'go on' })
  await $.tool.call({ tool: 'mcp__plugin_grimoire_brigade__send', member: id, message: 'go on', agentId: 'a1' })
  await turn($)
  expect(waitNotes(w).length).toBe(2)
  await $.tool.call({ tool: 'mcp__plugin_grimoire_brigade__send', member: id, message: 'go on' })
  await turn($)
  expect(waitNotes(w).length).toBe(2)
})

test("a delivered message by the service's send owes the roster an update; a refused one or one with no message does not", async ($, on) => {
  const w = sendingWorld(on)
  const answers: unknown[] = [{ result: 'refused', isError: true }, { result: 'delivered' }, { result: 'delivered' }]
  on('tool.call', { tool: 'mcp__plugin_grimoire_brigade__send' }, () => answers.shift() as any)
  const id = '0123456789abcdef'.repeat(2)
  await start($)
  await brigade($)
  await call($, roster(card('plan-a', { status: 'working', bgId: id })))
  await $.tool.call({ tool: 'mcp__plugin_grimoire_brigade__send', member: id, message: 'go on' })
  await $.tool.call({ tool: 'mcp__plugin_grimoire_brigade__send', member: id, message: ' ' })
  await turnEnd($)
  expect(reminders(w).length).toBe(0)
  await $.tool.call({ tool: 'mcp__plugin_grimoire_brigade__send', member: id, message: 'go on' })
  await turnEnd($)
  expect(reminders(w).length).toBe(1)
})

test('GRIM-76: a send that fails keeps the line', async ($, on) => {
  const answer: Record<string, unknown> = {}
  const w = sendingWorld(on, answer)
  await start($)
  await brigade($)
  await call($, roster(waiting('plan-a')))
  const failures = [{ result: { success: false } }, { result: 'no such session', isError: true }, { deny: 'refused' }]
  for (const [i, failed] of failures.entries()) {
    for (const k of Object.keys(answer)) delete answer[k]
    Object.assign(answer, failed)
    await sendTo($, { to: 'plan-a', message: 'go on' })
    await turn($)
    expect(waitNotes(w).length).toBe(i + 1)
  }
})

test('GRIM-76: a new roster that drops the mark ends the line, and a refused one keeps it', async ($, on) => {
  const w = sendingWorld(on)
  await start($)
  await brigade($)
  await call($, roster(waiting('plan-a')))
  expect((await call($, { cards: 'nope', todos: [] })).ok).toBe(false)
  await turn($)
  expect(waitNotes(w).length).toBe(1)
  await call($, roster(card('plan-a')))
  await turn($)
  expect(waitNotes(w).length).toBe(1)
})

test('GRIM-76: a mark on a card that is not idle is refused', async ($, on) => {
  sendingWorld(on)
  await start($)
  await brigade($)
  const r = await call($, roster(card('plan-a', { status: 'working', waitsOnLead: true })))
  expect(r.ok).toBe(false)
  expect(r.text).toContain('waitsOnLead')
  expect((await call($, roster(card('plan-a', { status: 'idle', waitsOnLead: 'yes' })))).ok).toBe(false)
})

// --- GRIM-767: the Brigade panel in Claude's chat -----------------------------------------------
const SNAPSHOT = 'mcp__plugin_grimoire_brigade__panel_snapshot'
const PAGE_CALL = { tool: SNAPSHOT, tool_use_id: 'toolu_mcp_call_1' }

// Holds brigade-panel C179.
test("GRIM-767: when the panel in this chat asks for what it shows, the lead takes one seat, and what is pressed there comes to it", async ($, on) => {
  const w = world(on)
  const s = browserService(w, $)
  const answer = { result: { shows: 'the snapshot' } }
  on('tool.call', { tool: SNAPSHOT }, () => answer as any)
  // The owner allows the page's call alone: the mod's own calls go on to the service.
  const asks = async (n: number) => {
    w.verdict = { decision: 'allow' }
    const { result } = (await $.tool.call({ ...PAGE_CALL, tool_use_id: `toolu_mcp_call_${n}` } as any)) as any
    w.verdict = { decision: 'ask' }
    return result
  }
  await start($)
  expect(await asks(1)).toEqual(answer.result)
  await asks(2)
  s.presses.push({ id: pressIdOf(1), act: 'level', level: 2 })
  for (let i = 0; i < 20 && s.results.length === 0; i++) await w.clock.advance(1000)
  expect(s.results).toEqual([{ id: pressIdOf(1), result: 'done' }])
  await asks(3)
  await w.clock.advance(1000)
  expect(s.sits).toEqual([{ sit: { session: SID } }])
  expect([w.open, s.opens]).toEqual([false, []])
  // The page went away and came back: the seat is over, and the next question takes a new one.
  s.isOver = true
  await w.clock.advance(3000)
  s.isOver = false
  await asks(4)
  await w.clock.advance(1000)
  expect(s.sits.length).toBe(2)
})

// Holds brigade-panel C179.
test("GRIM-767: a call that is not the page's, one for counts alone and one that was refused take no seat, and each goes on and is answered as it is", async ($, on) => {
  const w = world(on)
  const s = browserService(w, $)
  const shown = { result: { shows: 'as it is' } }
  let answer: object = shown
  const inputs: unknown[] = []
  on('tool.call', { tool: SNAPSHOT }, (_: unknown, { page, epoch, version, countsOnly, lead }: any) => {
    inputs.push({ page, epoch, version, countsOnly, lead })
    return answer as any
  })
  await start($)
  // The verdict holds for the one call: the mod's own go on to the service, so a seat it took would show.
  const asks = async (call: object, decision = 'allow') => {
    w.verdict = { decision } as any
    const given = (await $.tool.call({ tool: SNAPSHOT, ...call } as any)) as any
    w.verdict = { decision: 'ask' }
    for (const _ of [1, 2, 3]) await w.clock.advance(1000)
    return given
  }
  for (const tool_use_id of ['toolu_01AbC', 'toolu_plugin_1', undefined]) expect((await asks({ tool_use_id })).result).toEqual(shown.result)
  expect((await asks({ ...PAGE_CALL, countsOnly: true })).result).toEqual(shown.result)
  answer = { result: 'Refused: a line of the service.', isError: true }
  expect(await asks({ ...PAGE_CALL, page: 'p1', epoch: 'e1', version: 3 })).toMatchObject(answer)
  expect(inputs.at(-1)).toEqual({ page: 'p1', epoch: 'e1', version: 3, countsOnly: undefined, lead: undefined })
  // The owner said no to Claude's question.
  answer = shown
  expect((await asks(PAGE_CALL, 'deny')).result?.shows).toBe(undefined)
  expect(s.sits).toEqual([])
  await asks(PAGE_CALL)
  expect(s.sits).toEqual([{ sit: { session: SID } }])
})
