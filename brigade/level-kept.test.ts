// A level above Manual comes back when its chat is opened again (GRIM-766), and Manual comes back whenever that is in doubt.
// Its helpers, and how the tests stand in for the engine, are in set-roster-kit.ts.

import { expect } from 'claude-code/testing'
import {
  band, BAND_3, bandTexts, browserPress, browserService, command3, decide, decisionsPane, GOAL, hhmm, kept, LEVEL_1, LEVEL_2, LOG, logText, NEW_SID, ownEntries, pageLevel, parsed, PRESSED_3, readLevel, reloadMod, reopen, rewrite, seed, SID, switchTo, typedBrowser, typedLevel,
} from './set-roster-kit.ts'
import type { World } from './set-roster-kit.ts'
import { test } from './test-kit.ts'

const KEY = `level:${SID}`
const RELOADED = 'pane 1 Manual · The level kept from before could not be confirmed · level 1'
const BROKEN = '{"cards":[],"todos":[]}'
const UNSAVED = 'It could not be saved'
const text = async ($: any) => (await readLevel($)).text
const pressed = async ($: any, w: World) => {
  await w.clock.advance(1000)
  return pageLevel($, 3)
}
/** What another process that has the same chat open writes: the owner's entry for a level. */
const loggedElsewhere = (w: World, pick: number) => {
  const log = parsed(w, LOG)
  const last = log.entries.findLast((e: any) => e.source === 'owner')
  seed(w, LOG, JSON.stringify({ ...log, next: log.next + 1, entries: [...log.entries, { ...last, id: String(log.next), at: w.clock.now(), pick: last.options[pick - 1] }] }), w.clock.now())
}

for (const isChatFirst of [false, true]) {
  const order = isChatFirst ? 'the chat starts before the process' : 'the process starts before the chat'
  // Holds brigade-panel C4.
  test(`a pressed Turbo, a bare Auto and a goal come back with their time and log nothing, when ${order}`, async ($, on) => {
    const w = await decisionsPane(on, $)
    const at = await pressed($, w)
    await reopen($, w, { isChatFirst })
    expect(await text($)).toBe(PRESSED_3(at))
    const second = await command3($, w)
    const before = await text($)
    expect(before).toContain(new Date(second).toISOString())
    await reopen($, w, { isChatFirst })
    expect(await text($)).toBe(before)
    await typedLevel($, 'auto')
    await reopen($, w, { isChatFirst })
    expect(await text($)).toBe(LEVEL_2)
    await w.clock.advance(1000)
    await typedLevel($, `auto ${GOAL}`)
    const auto = await text($)
    expect(auto.endsWith(GOAL)).toBe(true)
    await reopen($, w, { isChatFirst })
    await w.clock.advance(15000)
    expect(await text($)).toBe(auto)
    // The same as a raise from Manual, which is logged before it lands.
    await typedLevel($, 'manual')
    await w.clock.advance(1000)
    await typedLevel($, `auto ${GOAL}`)
    const raised = await text($)
    expect(raised).not.toBe(auto)
    await reopen($, w, { isChatFirst })
    expect(await text($)).toBe(raised)
    expect(ownEntries(w).filter(e => e.startsWith('pane'))).toEqual([])
    expect(ownEntries(w).length).toBe(6)
  })
}

test("the process's own start gives the level back, also when the chat's start never comes", async ($, on) => {
  const w = await decisionsPane(on, $)
  const at = await pressed($, w)
  await reopen($, w, { isProcessOnly: true })
  expect(await text($)).toBe(PRESSED_3(at))
})

test('the level comes back also when one start comes while the other still waits for the store', async ($, on) => {
  const w = await decisionsPane(on, $)
  const at = await pressed($, w)
  w.storeHangs.add('get')
  const opening = reopen($, w, { isTogether: true })
  for (let n = 0; n < 3; n++) await w.clock.settle()
  w.storeHangs.clear()
  w.letStore()
  await opening
  expect(await text($)).toBe(PRESSED_3(at))
})

test("a guest's Turbo comes back under their name, and as the owner's once the owner pressed it", async ($, on) => {
  const w = await decisionsPane(on, $)
  const s = browserService(w, $)
  await typedBrowser($)
  const guest = '"Maya" on "Pixel" (phone 3f2a)'
  expect(await browserPress(w, s, { id: '1'.padStart(32, '0'), act: 'guest', guest, press: { act: 'level', level: 3, goal: 'GRIM-1' } })).toEqual(['done'])
  const before = await text($)
  expect(before).toContain(guest)
  await reopen($, w)
  expect(await text($)).toBe(before)
  await typedLevel($, `turbo ${GOAL}`)
  await reopen($, w)
  expect(await text($)).toContain("the owner's /brigade turbo command")
  expect(await text($)).not.toContain(guest)
})

test('Manual stays Manual over a quit, pressed or typed', async ($, on) => {
  const w = await decisionsPane(on, $)
  await pressed($, w)
  await pageLevel($, 1)
  await reopen($, w)
  expect(await text($)).toBe(LEVEL_1)
  await command3($, w)
  await typedLevel($, 'manual')
  await reopen($, w)
  expect(await text($)).toBe(LEVEL_1)
  expect(w.store.has(KEY)).toBe(false)
  expect(ownEntries(w).filter(e => e.startsWith('pane'))).toEqual([])
})

test('a clear ends the level for the old chat and the new one, also when the store fails at first', async ($, on) => {
  on('session.end', () => ({ sessionId: SID }) as any)
  const w = await decisionsPane(on, $)
  await pressed($, w)
  expect(w.store.has(KEY)).toBe(true)
  w.storeFails.add('delete')
  await ($ as any).session.end({ reason: 'clear', sessionId: SID })
  await switchTo($, w, NEW_SID, 'clear')
  expect(await text($)).toBe(LEVEL_1)
  expect(w.store.has(KEY)).toBe(true)
  // Back in the old chat before the store let go of the record.
  await switchTo($, w, SID, 'resume')
  expect(await text($)).toBe(LEVEL_1)
  w.storeFails.clear()
  await w.clock.advance(5000)
  await w.clock.settle()
  expect(w.store.has(KEY)).toBe(false)
  await reopen($, w)
  expect(await text($)).toBe(LEVEL_1)
})

test('a clear ends the level of a chat that was opened at Manual, for want of a log it could read', async ($, on) => {
  on('session.end', () => ({ sessionId: SID }) as any)
  const w = await decisionsPane(on, $)
  await pressed($, w)
  const log = w.text(LOG) ?? ''
  seed(w, LOG, BROKEN)
  await reopen($, w)
  expect(w.store.has(KEY)).toBe(true)
  await ($ as any).session.end({ reason: 'clear', sessionId: SID })
  await switchTo($, w, NEW_SID, 'clear')
  expect(w.store.has(KEY)).toBe(false)
  seed(w, LOG, log)
  await reopen($, w)
  expect(await text($)).toBe(LEVEL_1)
})

test('a clear ends the level also where the new chat never says that it started', async ($, on) => {
  on('session.end', () => ({ sessionId: SID }) as any)
  const w = await decisionsPane(on, $)
  await pressed($, w)
  await ($ as any).session.end({ reason: 'clear', sessionId: SID })
  w.sid = NEW_SID
  await w.clock.advance(5000)
  await w.clock.settle()
  expect(w.store.has(KEY)).toBe(false)
  await reopen($, w)
  expect(await text($)).toBe(LEVEL_1)
})

test('another chat gets no level, and the first keeps its own', async ($, on) => {
  const w = await decisionsPane(on, $)
  const at = await pressed($, w)
  await reopen($, w, { sid: NEW_SID })
  expect(await text($)).toBe(LEVEL_1)
  // A record of one chat under another's key counts for neither.
  w.store.set(`level:${NEW_SID}`, w.store.get(KEY))
  await reopen($, w, { sid: NEW_SID })
  expect(await text($)).toBe(LEVEL_1)
  await reopen($, w)
  expect(await text($)).toBe(PRESSED_3(at))
})

test('a goal that never reached the store does not bring back the one before it', async ($, on) => {
  const w = await decisionsPane(on, $)
  await command3($, w)
  w.storeFails.add('set').add('delete')
  await command3($, w, 'mephistopheles4/grimoire issue 465')
  expect(JSON.stringify(w.store.get(KEY))).toContain(GOAL)
  w.storeFails.clear()
  await reopen($, w)
  expect(await text($)).toBe(LEVEL_1)
  await w.clock.advance(5000)
  expect(ownEntries(w).at(-1)).toBe(RELOADED)
  expect(w.store.has(KEY)).toBe(false)
})

test('a lowering is kept by the log or by the store alone, and the person is told when neither took it', async ($, on) => {
  const w = await decisionsPane(on, $)
  await pressed($, w)
  // The store fails: the log has it.
  w.storeFails.add('delete')
  await pageLevel($, 1, 'done')
  w.storeFails.clear()
  await reopen($, w)
  expect(await text($)).toBe(LEVEL_1)
  // The log fails: the store's record goes.
  await command3($, w)
  const log = w.text(LOG) ?? ''
  seed(w, LOG, BROKEN)
  expect((await typedLevel($, 'manual')).text).not.toContain(UNSAVED)
  seed(w, LOG, log)
  await reopen($, w)
  expect(await text($)).toBe(LEVEL_1)
  // Both fail: the level is Manual now, and the page and the command say it was not saved.
  await command3($, w)
  const second = w.text(LOG) ?? ''
  w.storeFails.add('delete')
  seed(w, LOG, BROKEN)
  await pageLevel($, 1, 'unsaved')
  expect(await text($)).toBe(LEVEL_1)
  w.storeFails.clear()
  seed(w, LOG, second)
  await command3($, w)
  w.storeFails.add('delete')
  seed(w, LOG, BROKEN)
  expect((await typedLevel($, 'manual')).text).toContain(UNSAVED)
  expect(await text($)).toBe(LEVEL_1)
})

test('a store that fails its read gives Manual, and the next opening that can read it gives the level back', async ($, on) => {
  const w = await decisionsPane(on, $)
  const at = await pressed($, w)
  w.storeFails.add('get')
  await reopen($, w)
  expect(await text($)).toBe(LEVEL_1)
  w.storeFails.clear()
  await reopen($, w)
  expect(await text($)).toBe(PRESSED_3(at))
})

for (const [how, setManual] of [
  ['pressed', ($: any, isSaved: boolean) => pageLevel($, 1, isSaved ? 'done' : 'unsaved')],
  ['typed', async ($: any, isSaved: boolean) => expect((await typedLevel($, 'manual')).text.includes(UNSAVED)).toBe(!isSaved)],
] as const) {
  test(`Manual ${how} at Manual ends a level that only the store still holds, and says so when it cannot`, async ($, on) => {
    const w = await decisionsPane(on, $)
    const at = await pressed($, w)
    const log = w.text(LOG) ?? ''
    seed(w, LOG, BROKEN)
    await reopen($, w)
    w.storeFails.add('delete')
    await setManual($, false)
    seed(w, LOG, log)
    w.storeFails.clear()
    await reopen($, w)
    expect(await text($)).toBe(PRESSED_3(at))
    seed(w, LOG, BROKEN)
    await reopen($, w)
    w.storeFails.add('delete')
    await setManual($, false)
    // Set again once the log can take it, as the words ask.
    seed(w, LOG, log)
    await setManual($, true)
    w.storeFails.clear()
    await reopen($, w)
    expect(await text($)).toBe(LEVEL_1)
    await w.clock.advance(1000)
    await pageLevel($, 3)
    const again = w.text(LOG) ?? ''
    seed(w, LOG, BROKEN)
    await reopen($, w)
    await setManual($, true)
    seed(w, LOG, again)
    await reopen($, w)
    expect(await text($)).toBe(LEVEL_1)
  })
}

// Holds brigade-panel C4.
test('a log that cannot be read gives Manual and loses nothing: the next opening that can read it gives the level back', async ($, on) => {
  const w = await decisionsPane(on, $)
  const at = await pressed($, w)
  const log = w.text(LOG) ?? ''
  seed(w, LOG, BROKEN)
  await reopen($, w)
  expect(await text($)).toBe(LEVEL_1)
  expect(w.text(LOG)).toBe(BROKEN)
  expect(w.store.has(KEY)).toBe(true)
  seed(w, LOG, log)
  // A reload is no opening.
  await reloadMod($, w)
  expect(await text($)).toBe(LEVEL_1)
  await reopen($, w)
  expect(await text($)).toBe(PRESSED_3(at))
})

// Holds brigade-panel C4.
test('a record that is not what the log says is Manual, and goes', async ($, on) => {
  const w = await decisionsPane(on, $)
  await pressed($, w)
  const good = w.store.get(KEY) as Record<string, any>
  let resets = 0
  const odds: ((fresh: Record<string, any>) => unknown)[] = [
    fresh => ({ ...fresh, level: 2 }),
    fresh => ({ ...fresh, at: 0.5 }),
    ({ entry, ...fresh }) => fresh,
    fresh => ({ ...fresh, entry: { ...fresh.entry, id: '99' } }),
    fresh => ({ ...fresh, entry: { ...fresh.entry, at: fresh.entry.at + 1 } }),
    fresh => ({ ...fresh, session: NEW_SID }),
    () => 'level 3',
  ]
  for (const oddOf of odds) {
    await w.clock.advance(1000)
    await pageLevel($, 3)
    const odd = oddOf(w.store.get(KEY) as Record<string, any>)
    w.store.set(KEY, odd)
    await reopen($, w)
    expect([odd, await text($)]).toEqual([odd, LEVEL_1])
    await w.clock.advance(5000)
    expect(w.store.has(KEY)).toBe(false)
    expect(ownEntries(w).filter(e => e === RELOADED).length).toBe(++resets)
  }
  // With a log that already ends at Manual there is nothing to say.
  w.store.set(KEY, good)
  await reopen($, w)
  await w.clock.advance(5000)
  expect(await text($)).toBe(LEVEL_1)
  expect(ownEntries(w).filter(e => e === RELOADED).length).toBe(resets)
})

for (const [typed, says, level] of [['auto', 'Autonomy set to Auto.', LEVEL_2], ['manual', 'Autonomy is already Manual.', LEVEL_1]] as const) {
  test(`${typed} typed during the opening wins over the level that comes back`, async ($, on) => {
    const w = await decisionsPane(on, $)
    await pressed($, w)
    w.storeHangs.add('get')
    const opening = reopen($, w, { isChatFirst: true })
    await w.clock.settle()
    expect((await typedLevel($, typed)).text).toBe(says)
    w.storeHangs.clear()
    w.letStore()
    await w.clock.advance(5000)
    await opening
    expect(await text($)).toBe(level)
    await reopen($, w)
    expect(await text($)).toBe(level)
  })
}

test('Manual typed during the opening wins also where the log could not take it', async ($, on) => {
  const w = await decisionsPane(on, $)
  await pressed($, w)
  const log = w.text(LOG) ?? ''
  w.storeHangs.add('get')
  const opening = reopen($, w, { isChatFirst: true })
  await w.clock.settle()
  seed(w, LOG, BROKEN)
  expect((await typedLevel($, 'manual')).text).toBe('Autonomy is already Manual.')
  seed(w, LOG, log)
  w.storeHangs.clear()
  w.letStore()
  await opening
  expect(await text($)).toBe(LEVEL_1)
})

test('Turbo typed right after a Manual that was Manual already stays', async ($, on) => {
  const w = await decisionsPane(on, $)
  await pressed($, w)
  w.storeFails.add('get')
  await reopen($, w)
  w.storeFails.clear()
  w.holdStat = true
  const manual = typedLevel($, 'manual')
  const turbo = typedLevel($, `turbo ${GOAL}`)
  await w.clock.settle()
  w.holdStat = false
  w.releaseStat()
  await Promise.all([manual, turbo])
  await w.clock.advance(10000)
  expect(await text($)).toContain('Turbo')
})

test('a level whose write still waits is back when the person comes back to its chat', async ($, on) => {
  const w = await decisionsPane(on, $)
  w.storeFails.add('set')
  const at = await pressed($, w)
  await switchTo($, w, NEW_SID, 'resume')
  expect(await text($)).toBe(LEVEL_1)
  await switchTo($, w, SID, 'resume')
  expect(await text($)).toBe(PRESSED_3(at))
})

for (const isChatFirst of [false, true]) test(`a store that never answers holds the start 5 seconds at most, at Manual, and holds no lowering, with the chat ${isChatFirst ? 'first' : 'last'}`, async ($, on) => {
  const w = await decisionsPane(on, $)
  const at = await pressed($, w)
  w.storeHangs.add('get')
  let isOpen = false
  const opening = reopen($, w, { isChatFirst }).then(() => (isOpen = true))
  await w.clock.settle()
  await w.clock.advance(4999)
  await w.clock.settle()
  expect(isOpen).toBe(false)
  await w.clock.advance(1)
  for (let n = 0; n < 5 && !isOpen; n++) await w.clock.settle()
  expect(isOpen).toBe(true)
  await opening
  expect(await text($)).toBe(LEVEL_1)
  // An answer that comes later raises nothing, and leaves the record for the next opening.
  w.storeHangs.clear()
  w.letStore()
  await w.clock.advance(5000)
  await w.clock.settle()
  expect(await text($)).toBe(LEVEL_1)
  await reloadMod($, w)
  expect(await text($)).toBe(LEVEL_1)
  await reopen($, w)
  expect(await text($)).toBe(PRESSED_3(at))
  w.storeHangs.add('set').add('delete')
  expect((await typedLevel($, 'auto')).text).toContain('Autonomy set to Auto.')
  expect((await typedLevel($, 'manual')).text).toContain('Autonomy set to Manual.')
  expect(await text($)).toBe(LEVEL_1)
  w.storeHangs.clear()
  w.letStore()
})

test('a level changed where the same chat is also open goes to Manual here, and what that one stored stays', async ($, on) => {
  const w = await decisionsPane(on, $)
  let at = await pressed($, w)
  for (const pick of [1, 2]) {
    loggedElsewhere(w, pick)
    const theirs = { theirs: pick }
    w.store.set(KEY, theirs)
    await w.clock.advance(5000)
    await w.clock.settle()
    expect(await text($)).toBe(LEVEL_1)
    expect(w.store.get(KEY)).toEqual(theirs)
    await reloadMod($, w)
    expect(w.store.get(KEY)).toEqual(theirs)
    at = await pressed($, w)
  }
  // Its own entries, and the lead's, change nothing.
  await decide($)
  await w.clock.advance(15000)
  expect(await text($)).toBe(PRESSED_3(at))
})

test('the entry that set the level stays in a log past its limit, so the level still comes back', async ($, on) => {
  const w = await decisionsPane(on, $)
  const at = await pressed($, w)
  const [own] = parsed(w, LOG).entries
  seed(w, LOG, logText([own, ...Array.from({ length: 499 }, (_, i) => kept(i + 2, own.at + i + 1))]))
  await w.clock.advance(1000)
  for (let n = 0; n < 3; n++) expect((await decide($)).ok).toBe(true)
  expect(parsed(w, LOG).entries.length).toBeLessThanOrEqual(500)
  expect(parsed(w, LOG).entries.some((e: any) => e.id === '2')).toBe(false)
  await reopen($, w)
  expect(await text($)).toBe(PRESSED_3(at))
})

test("the band's line names the day once it is another one", async ($, on) => {
  const w = await decisionsPane(on, $)
  const at = await pressed($, w)
  expect((await bandTexts(await band($)))[0]).toContain(`pressed at ${hhmm(at)} UTC`)
  // The clock starts at 1970's first minute, so the day before is a minute away.
  for (const before of [at - 24 * 60 * 60 * 1000, -60_000]) {
    rewrite(w, 3, { by: 'press', at: before })
    await reloadMod($, w)
    expect((await bandTexts(await band($)))[0]).toContain(`pressed at ${new Date(before).toISOString().slice(0, 10)} ${hhmm(before)} UTC`)
  }
})

// Holds brigade-panel C229.
test('GRIM-865: a dismissed Turbo line stays hidden when the chat is opened again, and a clear drops the Dismiss', async ($, on) => {
  const w = await decisionsPane(on, $)
  const at = await pressed($, w)
  const b = await band($)
  await b.press({ key: `l3dismiss-${at}` })
  await reopen($, w)
  expect(await text($)).toBe(PRESSED_3(at))
  expect(await bandTexts(b)).toEqual([])
  // The next Turbo is at the same time of the clock, so only a dropped Dismiss lets its line show.
  await switchTo($, w, SID, 'clear')
  expect(await text($)).toBe(LEVEL_1)
  expect(await pageLevel($, 3)).toBe(at)
  expect(await bandTexts(b)).toEqual([BAND_3(at)])
})

// Holds brigade-panel C229.
test('GRIM-865: a kept Dismiss of another shape counts as none, and the level still comes back', async ($, on) => {
  const w = await decisionsPane(on, $)
  const at = await pressed($, w)
  const b = await band($)
  for (const isDismissed of ['yes', 1, null, {}]) {
    rewrite(w, 3, { by: 'press', at, isDismissed })
    await reloadMod($, w)
    expect(await text($)).toBe(PRESSED_3(at))
    expect(await bandTexts(b)).toEqual([BAND_3(at)])
  }
})
