// The lead's log_decision tool, driven as the model calls it: what it logs, what it refuses, and what a full log drops.
// Its helpers, and how the tests stand in for the engine, are in set-roster-kit.ts. A test's claim is one of spec 402's
// (S7) unless it names another.

import { expect } from 'claude-code/testing'
import type { On } from 'claude-code'

import { ASK_FORM, ASK_NO_STOP, ASK_TYPES, MAP_NOTES, SHAPE_TAIL, STOP_KINDS } from './decisions.ts'
import {
  ARCHIVE, ARCHIVE_1, brigade, BRIGADE, command3, CONFIG, decide, DECISIONS, decisionsPane, ENTRY, FILE_RULE, GOAL,
  kept, lastNext, LOG, logText, MARKS, marksText, mounted, NEW_SID, OWN_MARKS, parsed, PEER_MARKS, poll, press,
  readsOf, seed, SEP, shows, SID, start, switchTo, textOf, toolAnswer, WAIT, world,
} from './set-roster-kit.ts'
import type { World } from './set-roster-kit.ts'
import { test } from './test-kit.ts'

const ARCHIVE_2 = `${ARCHIVE}${SEP}${SID}.2.json`

test('claim 2: log_decision appends an entry whose id, at and level the mod set, and answers with them', async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  await w.clock.advance(1234)
  const now = w.clock.now()
  const r = await decide($)
  expect(r.ok).toBe(true)
  expect(r.text).toBe(`Logged decision 1 at ${new Date(now).toISOString()}, at Manual.`)
  const log = parsed(w, LOG)
  expect(log.kind).toBe('decisions')
  expect(log.v).toBe(1)
  expect(log.next).toBe(2)
  // The project digest: a SHA-256 of the transcript folder's name, never the name.
  expect(log.project).toMatch(/^[0-9a-f]{64}$/)
  expect(w.text(LOG)).not.toContain('C--work')
  expect(log.entries).toEqual([{ id: '1', at: now, level: 1, source: 'lead', waiting: false, work: 'issue 411', question: 'Which tier?', options: ['Thorough', 'Standard'], pick: 'Thorough', why: 'It is sensitive.', undo: 'Re-propose the tier.', revisit: '', answers: '' }])
  expect((await decide($, { ...ENTRY, source: 'relayed' })).text).toMatch(/^Logged decision 2 at /)
  expect(parsed(w, LOG).entries.map((e: any) => e.id)).toEqual(['1', '2'])
  expect(parsed(w, LOG).next).toBe(3)
})

test('claim 2 (630): an input carrying id, at or level, or a source other than lead or relayed, is logged with the mod\'s stamps and source lead', async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  let n = 0
  for (const over of [{ id: '9' }, { at: 5 }, { level: 3 }, { source: 'owner' }, { source: 'pane' }, { source: 'alarm' }]) {
    const r = await decide($, { ...ENTRY, ...over })
    expect(r.ok).toBe(true)
    n += 1
    const e = parsed(w, LOG).entries.at(-1)
    expect(e.id).toBe(String(n))
    expect(e.at).not.toBe(5)
    expect(e.level).not.toBe(3)
    expect(e.source).toBe('lead')
  }
})

test('claim 14 (630): a hidden character is stripped, repeated options merge and a pick outside them joins them; only a field over its limit is refused, in fixed words', async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  for (const over of [{ why: `a${String.fromCharCode(0x202e)}b` }, { options: ['A', 'a'], pick: 'A' }, { pick: 'Neither' }]) {
    expect((await decide($, { ...ENTRY, ...over })).ok).toBe(true)
  }
  const es = parsed(w, LOG).entries
  expect(es[0].why).toBe('ab')
  expect(es[1].options).toEqual(['A'])
  expect(es[2].options).toEqual(['Thorough', 'Standard', 'Neither'])
  const before = w.text(LOG)
  const r = await decide($, { ...ENTRY, work: 'x'.repeat(301) })
  expect(r.ok).toBe(false)
  expect(r.text).toMatch(/^log_decision refused: work is over 300 characters.*The decision log is unchanged[.]$/)
  expect(lastNext).toMatch(/^Shorten it and log it again[.] The step stays held/)
  expect(r.text).not.toContain('Manual')
  expect(w.text(LOG)).toBe(before)
})

// An organisation's ceiling is set by the engine alone (a hook's own is
// dropped), so it cannot be given here; the refusal shares the check below.
test("claim 3: log_decision refuses a subagent's call, a deny verdict and an ask naming a rule, naming no reason it was given", async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  const sub = await decide($, { ...ENTRY, agentId: 'a-subagent' })
  expect(sub.text).toMatch(/^log_decision refused: subagent: /)
  expect(sub.ok).toBe(false)
  for (const verdict of [
    { decision: 'deny', reason: 'SECRET managed policy at C:\\policy' },
    { decision: 'ask', rule: 'mcp__grimoire__log_decision' },
  ] as any[]) {
    w.verdict = verdict
    const r = await decide($)
    expect(r.text).toMatch(/^log_decision refused: the owner's rules: /)
    expect(r.ok).toBe(false)
    expect(r.text).not.toContain('SECRET')
    expect(r.text).not.toContain('mcp__grimoire__log_decision')
    expect(r.text).not.toContain('\\')
  }
  expect(w.text(LOG)).toBeUndefined()
  w.verdict = { decision: 'ask' }
  expect((await decide($)).ok).toBe(true)
})

test('claims 3 and 24: until the mod has offered it, log_decision refuses and writes nothing, and read_autonomy answers 1; a session start offers it with no pane (GRIM-346)', async ($, on) => {
  const w = world(on)
  // The session start's offer fails, so nothing is offered.
  w.failRegister = true
  await start($)
  expect((await decide($)).text).toMatch(/^log_decision refused: offer: /)
  expect((await toolAnswer($, 'mcp__grimoire__read_autonomy', {})).text).toBe('Autonomy level: Manual.')
  expect(w.text(LOG)).toBeUndefined()
  // A later session start offers it, with no pane.
  w.failRegister = false
  await start($)
  expect(w.open).toBe(false)
  expect((await decide($)).ok).toBe(true)
})

test('claim 24: a pane offered while listed but not placed logs, and so does one closed since', async ($, on) => {
  const w = world(on)
  await start($)
  w.unplaced = true
  await brigade($)
  expect((await decide($)).ok).toBe(true)
  w.open = false
  expect((await decide($)).ok).toBe(true)
  expect(parsed(w, LOG).entries.length).toBe(2)
})

test("claim 4: a full log drops its oldest read entry, its mark read from this session's marks file; a mark only in a file that fails its check counts as unread", async ($, on) => {
  const full = Array.from({ length: 500 }, (_, i) => kept(i + 1, i + 1))
  const w = world(on, w => {
    w.dirs(DECISIONS)
    w.dirs(MARKS)
    seed(w, LOG, logText(full))
    // The only read mark for entry 1 sits in a file that is not a marks file.
    seed(w, OWN_MARKS, JSON.stringify({ kind: 'marks', v: 1, marks: [{ log: SID, id: '1', entryAt: 1, state: 'read', at: 5 }], extra: 1 }))
  })
  await start($)
  await brigade($)
  // Unread, entry 1 does not drop: since the archive it moves to the archive.
  const r = await decide($)
  expect(r.ok).toBe(true)
  expect(parsed(w, ARCHIVE_1).entries.map((e: any) => e.id)).toEqual(['1'])
  // A good marks file now holds a read mark for entry 2: it drops, is never archived, and the new id is 502.
  seed(w, OWN_MARKS, marksText([{ log: SID, id: '2', entryAt: 2, state: 'read', at: 5 }]), 2)
  const again = await decide($)
  expect(again.ok).toBe(true)
  const log = parsed(w, LOG)
  expect(log.entries.length).toBe(500)
  expect(log.entries[0].id).toBe('3')
  expect(log.entries.at(-1).id).toBe('502')
  expect(log.next).toBe(503)
  expect(parsed(w, ARCHIVE_1).entries.map((e: any) => e.id)).toEqual(['1'])
})

test('a log of 500 unread entries takes a 501st call, answers Logged, and draws the moved entry in To review', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', w => {
    seed(w, LOG, logText(Array.from({ length: 500 }, (_, i) => kept(i + 1, i + 1))))
    w.dirs(ARCHIVE)
  })
  const r = await decide($)
  expect(r.ok).toBe(true)
  expect(r.text).toMatch(/^Logged decision 501 /)
  expect(parsed(w, ARCHIVE_1).entries.map((e: any) => e.id)).toEqual(['1'])
  await poll(w)
  // Every entry is under To review, the archived one included, through a read of the files.
  expect(await shows(/^1 of 501$/)).toBe(true)
  expect((await textOf(mounted)).includes('History 501')).toBe(true)
})

test('a damaged part is never written, the next number takes the moved entries, and a refused folder refuses', async ($, on) => {
  const w = fullLogWorld(on)
  w.dirs(ARCHIVE)
  w.dirs(ARCHIVE_1)
  seed(w, ARCHIVE_2, '{')
  await start($)
  await brigade($)
  expect((await decide($)).ok).toBe(true)
  expect(w.text(ARCHIVE_2)).toBe('{')
  expect(parsed(w, `${ARCHIVE}${SEP}${SID}.3.json`).entries.map((e: any) => e.id)).toEqual(['1'])
  // A file where the archive folder should be: refused, as S7 says, and the log is not written.
  w.drop(ARCHIVE)
  w.put(ARCHIVE, { type: 'file', data: { text: 'x' } })
  const before = w.text(LOG)
  const r = await decide($)
  expect(r.text).toBe('log_decision refused: path: the decision archive path failed its check. The decision log is unchanged.')
  expect(w.text(LOG)).toBe(before)
})

test('a failed archive write leaves the log unwritten and answers as a write that failed after it began', async ($, on) => {
  const w = fullLogWorld(on)
  w.dirs(ARCHIVE)
  await start($)
  await brigade($)
  const before = w.text(LOG)
  w.failWriteOnce = ARCHIVE_1
  const r = await decide($)
  expect(r.text).toBe('log_decision failed after the write began. The log may or may not hold the entry.')
  expect(w.text(LOG)).toBe(before)
})

test('a log of open waits only refuses in fixed words', async ($, on) => {
  const w = world(on, w => {
    w.dirs(DECISIONS)
    w.dirs(MARKS)
    seed(w, LOG, logText(Array.from({ length: 500 }, (_, i) => kept(i + 1, i + 1, { waiting: true, pick: '' }))))
  })
  await start($)
  await brigade($)
  const before = w.text(LOG)
  expect((await decide($)).text).toBe(
    "log_decision refused: the decision log is full of open waits and the pane's own entries: answer them in the Decisions tab. The decision log is unchanged.",
  )
  expect(w.text(LOG)).toBe(before)
})

test('a failed log write after the archive write leaves each entry drawn once', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', w => {
    seed(w, LOG, logText(Array.from({ length: 500 }, (_, i) => kept(i + 1, i + 1))))
    w.dirs(ARCHIVE)
  })
  w.failWriteOnce = LOG
  const r = await decide($)
  expect(r.text).toBe('log_decision failed after the write began. The log may or may not hold the entry.')
  expect(parsed(w, ARCHIVE_1).entries.map((e: any) => e.id)).toEqual(['1'])
  await poll(w)
  expect(await shows(/^1 of 500$/)).toBe(true)
})

test('claim 5: an own log that fails its strict check is never overwritten, and the refusal names no path', async ($, on) => {
  const w = world(on, w => {
    w.dirs(DECISIONS)
    seed(w, LOG, '{"cards":[],"todos":[]}')
  })
  await start($)
  await brigade($)
  const r = await decide($)
  expect(r.ok).toBe(false)
  expect(r.text).toMatch(/^log_decision refused: not a decision log: /)
  expect(r.text).not.toContain('\\')
  expect(r.text).not.toContain(CONFIG)
  expect(w.text(LOG)).toBe('{"cards":[],"todos":[]}')
})

test('claim 5: a file where the decisions folder should be is refused, and nothing is written', async ($, on) => {
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.put(DECISIONS, { type: 'file', data: { text: 'x' } })
  })
  await start($)
  await brigade($)
  const r = await decide($)
  expect(r.ok).toBe(false)
  expect(r.text).toMatch(/^log_decision refused: path: /)
  expect(r.text).not.toContain('\\')
  expect(r.text).not.toContain(CONFIG)
  expect(w.text(DECISIONS)).toBe('x')
})

// A world whose decision log holds 500 entries and no mark.
const fullLogWorld = (on: On) =>
  world(on, w => {
    w.dirs(DECISIONS)
    w.dirs(MARKS)
    seed(w, LOG, logText(Array.from({ length: 500 }, (_, i) => kept(i + 1, i + 1))))
  })

test("issue 509: the drop rule reads only this session's marks file: a read mark there drops entry 1", async ($, on) => {
  const w = fullLogWorld(on)
  seed(w, OWN_MARKS, marksText([{ log: SID, id: '1', entryAt: 1, state: 'read', at: 5 }]), 2)
  await start($)
  await brigade($)
  const r = await decide($)
  expect(r.ok).toBe(true)
  expect(parsed(w, LOG).entries[0].id).toBe('2')
})

test("issue 509: a read mark in another session's marks file counts for nothing, and that file is never listed or read", async ($, on) => {
  const w = fullLogWorld(on)
  seed(w, PEER_MARKS, marksText([{ log: SID, id: '1', entryAt: 1, state: 'read', at: 5 }]), 2)
  await start($)
  await brigade($)
  // Entry 1 counts as unread: it moves to the archive (brigade-panel C10) and is never dropped.
  const r = await decide($)
  expect(r.ok).toBe(true)
  expect(parsed(w, ARCHIVE_1).entries.map((e: any) => e.id)).toEqual(['1'])
  expect(readsOf(w, PEER_MARKS)).toBe(0)
  expect(w.log.filter(l => l.startsWith('list ') && /brigade.marks/.test(l))).toEqual([])
})

test('claim 2: the id comes from next even when next is ahead of the entries', async ($, on) => {
  const w = world(on, w => {
    w.dirs(DECISIONS)
    seed(w, LOG, logText([kept(1, 1), kept(2, 2)], 7))
  })
  await start($)
  await brigade($)
  expect((await decide($)).text).toMatch(/^Logged decision 7 at /)
  expect(parsed(w, LOG).next).toBe(8)
})

test('claim 4: this session\'s marks file dated ahead marks nothing read for the drop rule either', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', w => {
    seed(w, LOG, logText(Array.from({ length: 500 }, (_, i) => kept(i + 1, i + 1))))
    seed(w, OWN_MARKS, marksText([{ log: SID, id: '1', entryAt: 1, state: 'read', at: 5 }]), 10_000_000_000_000)
  })
  // Entry 1 counts as unread: it moves to the archive (brigade-panel C10) and is never dropped.
  const r = await decide($)
  expect(r.ok).toBe(true)
  expect(parsed(w, ARCHIVE_1).entries.map((e: any) => e.id)).toEqual(['1'])
})

test('claim 4: past 5,000 entries in the marks folder the drop rule still reads this session\'s own marks file', async ($, on) => {
  const w = world(on, w => {
    w.dirs(DECISIONS)
    w.dirs(MARKS)
    seed(w, LOG, logText(Array.from({ length: 500 }, (_, i) => kept(i + 1, i + 1))))
    seed(w, OWN_MARKS, marksText([{ log: SID, id: '1', entryAt: 1, state: 'read', at: 5 }]))
    for (let i = 0; i < 5001; i++) seed(w, `${MARKS}${SEP}x${i}.txt`, 'x')
  })
  await start($)
  await brigade($)
  expect((await decide($)).text).toMatch(/^Logged decision 501 at /)
  expect(parsed(w, LOG).entries[0].id).toBe('2')
})

test('claim 24: a call queued while the tool was offered is refused at its turn once a reload that could not offer it has withdrawn it', async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  w.holdWrite = true
  const first = decide($)
  await w.clock.settle()
  const second = decide($)
  await w.clock.settle()
  w.failRegister = true
  await ($ as any).session.start({ cwd: 'C:\\work', surface: null, isInteractive: false })
  w.holdWrite = false
  w.release()
  expect((await first).ok).toBe(true)
  expect((await second).text).toMatch(/^log_decision refused: offer: /)
  expect(parsed(w, LOG).entries.length).toBe(1)
})

test("the level in force is stamped on each log_decision entry and named in its answer", async ($, on) => {
  const w = await decisionsPane(on, $)
  await press($, 'level-2')
  const r = await decide($)
  expect(r.text).toMatch(/^Logged decision 2 at .*, at Auto\.$/)
  expect(parsed(w, LOG).entries[1].level).toBe(2)
  // A 3 counts for the stamp as read_autonomy answers it.
  await w.clock.advance(1000)
  await press($, 'level-3')
  // A 3 is named with the same words read_autonomy gives it, never bare.
  expect((await decide($)).text.endsWith(`, at Turbo, set by a press. ${FILE_RULE}`)).toBe(true)
  await press($, 'level-1')
  expect((await decide($)).text).toMatch(/, at Manual\.$/)
  expect(parsed(w, LOG).entries.at(-1).level).toBe(1)
})

// --- 618: the ask type and stop on log_decision, driven as the model calls it ---------

// The lead's own entries: a press also writes an Owner entry to the same log.
const entryCount = (w: World) => (parsed(w, LOG)?.entries ?? []).filter((e: any) => e.source === 'lead').length

test("618 S3: the log_decision schema lists the ask types and the stop kinds as enums", async ($, on) => {
  const w = await decisionsPane(on, $)
  const props = w.schemas.get('log_decision').properties
  expect(props.ask.enum).toEqual([...ASK_TYPES])
  expect(props.stop.enum).toEqual([...STOP_KINDS])
})

const GATE = "log_decision refused: wait: the entry's ask, stop or question does not pass the gate on waits. The decision log is unchanged."

test('618 C2: at level 3 a wait with a stop outside STOP_KINDS gets the form answer through the tool, and nothing is written', async ($, on) => {
  const w = await decisionsPane(on, $)
  await press($, 'level-3')
  const before = entryCount(w)
  for (const stop of ['x', '', 'Merge']) {
    const r = await decide($, { ...WAIT, ask: 'question', stop })
    expect([r, lastNext]).toEqual([{ ok: false, text: GATE }, ASK_FORM])
  }
  expect(entryCount(w)).toBe(before)
})

test('618 C2: at level 3 a wait with neither ask nor stop gets the form answer, with ask alone the no-stop answer, and neither names level 1', async ($, on) => {
  const w = await decisionsPane(on, $)
  await press($, 'level-3')
  const before = entryCount(w)
  expect([await decide($, WAIT), lastNext]).toEqual([{ ok: false, text: GATE }, ASK_FORM])
  expect([await decide($, { ...WAIT, stop: 'merge' }), lastNext]).toEqual([{ ok: false, text: GATE }, ASK_FORM])
  expect([await decide($, { ...WAIT, ask: 'review' }), lastNext]).toEqual([{ ok: false, text: GATE }, ASK_NO_STOP])
  expect([await decide($, { ...WAIT, ask: 'notify', stop: 'merge' }), lastNext]).toEqual([{ ok: false, text: GATE }, ASK_FORM])
  expect([await decide($, { ...WAIT, ask: 'question', stop: 'merge', question: 'One?\nTwo?' }), lastNext]).toEqual([{ ok: false, text: GATE }, ASK_FORM])
  for (const a of [ASK_FORM, ASK_NO_STOP]) expect(a).not.toMatch(/Manual/)
  expect(entryCount(w)).toBe(before)
})

test('630 C3: the level-3 gate judges the mapped call: a wait sent as the text "true" or with a cased key still needs its ask and stop', async ($, on) => {
  const w = await decisionsPane(on, $)
  await press($, 'level-3')
  const before = entryCount(w)
  expect([await decide($, { ...WAIT, waiting: 'true' }), lastNext]).toEqual([{ ok: false, text: GATE }, ASK_FORM])
  expect([await decide($, { ...WAIT, Waiting: true, ASK: 'review' }), lastNext]).toEqual([{ ok: false, text: GATE }, ASK_NO_STOP])
  expect(entryCount(w)).toBe(before)
  expect((await decide($, { ...WAIT, Waiting: true, ASK: 'question', STOP: 'owner-file-keeps' })).ok).toBe(true)
})

test('618 C2, C3: a valid ask and stop at level 3 lands, and the log keeps neither key', async ($, on) => {
  const w = await decisionsPane(on, $)
  await press($, 'level-3')
  const r = await decide($, { ...WAIT, ask: 'question', stop: 'owner-file-keeps' })
  expect(r.ok).toBe(true)
  const last = parsed(w, LOG).entries.at(-1)
  expect(last.waiting).toBe(true)
  expect(Object.keys(last)).not.toContain('ask')
  expect(Object.keys(last)).not.toContain('stop')
  expect(w.text(LOG)).not.toContain('owner-file-keeps')
  // A notify that does not wait lands, and so does a plain entry with neither key.
  expect((await decide($, { ...ENTRY, ask: 'notify' })).ok).toBe(true)
  expect((await decide($)).ok).toBe(true)
})

test('618 C2: at levels 1 and 2 a wait lands with or without ask and stop, and a stop on an entry that does not wait is refused', async ($, on) => {
  const w = await decisionsPane(on, $)
  for (const key of ['level-1', 'level-2']) {
    await press($, key)
    expect((await decide($, WAIT)).ok).toBe(true)
    expect((await decide($, { ...WAIT, ask: 'review', stop: 'carried' })).ok).toBe(true)
    expect([await decide($, { ...ENTRY, stop: 'carried' }), lastNext]).toEqual([{ ok: false, text: GATE }, ASK_FORM])
    expect([await decide($, { ...WAIT, ask: 'x' }), lastNext]).toEqual([{ ok: false, text: GATE }, ASK_FORM])
  }
  expect(entryCount(w)).toBe(4)
})

test("618 C5: each of the skill's own wait forms, logged at level 3, is accepted, and each STOP_KINDS member lands", async ($, on) => {
  const w = await decisionsPane(on, $)
  await press($, 'level-3')
  const forms: [string, string][] = [
    ['a carried decision', 'carried'],
    ['a cleanup the file keeps', 'owner-file-keeps'],
    ['a step the owner must do', 'owner-hands'],
    ['a merge 3 Turbo does not give', 'merge'],
    ['a fresh session', 'never-lifted'],
    ['a kept call under a file that names no set', 'owner-file-keeps'],
  ]
  for (const [form, stop] of forms) {
    expect((await decide($, { ...WAIT, question: `${form}?`, ask: 'question', stop })).ok, form).toBe(true)
  }
  // The carried decision keeps its one-line question and its 1000-character limit.
  expect((await decide($, { ...WAIT, question: 'q'.repeat(1000), ask: 'question', stop: 'carried' })).ok).toBe(true)
  for (const stop of STOP_KINDS) expect((await decide($, { ...WAIT, ask: 'review', stop })).ok, stop).toBe(true)
  expect(entryCount(w)).toBe(forms.length + 1 + STOP_KINDS.length)
})

// --- GRIM-25: log_decision says what it changed, driven as the model calls it ----------
// Each test's number is its claim in GRIM-25's own spec; brigade-panel C7, C68 and C69 say what holds.

const CHANGED_END = "If the entry does not say what you decided, log it again before you act, naming this entry's id in its question."
const FIELDS = 'This tool takes source, waiting, work, question, options, pick, why, undo, revisit, answers, flag, ask and stop.'
const UNPAIRED_NONE = "It answers no open waiting entry in this session's log, so it was logged unpaired: it answers none and shows as a card of its own."
const UNPAIRED_ANSWERED = "The wait it names was already answered, so it was logged unpaired: it answers none, shows as a card of its own, and the log keeps the earlier entry as that wait's answer. If the two answers differ, tell the owner before you act."
const ID_SENT = ' Its question ends with the id you sent.'
const ID_LEFT_OFF = " Its question was too long to hold the id you sent; name it in a new entry's question."
const ID_RULE = " Ids count from 1 in each log: an answer to a wait in another session's log, your own earlier session's included, takes no answers, and names that wait's writer and id in its question."
const baseAnswer = (w: World, id: number) => `Logged decision ${id} at ${new Date(w.clock.now()).toISOString()}, at Manual.`
const logging = async (on: On, $: any) => {
  const w = world(on)
  await start($)
  await brigade($)
  return w
}
const openWaits = (w: World) => {
  const es = parsed(w, LOG).entries
  return es.filter((e: any) => e.waiting && !es.some((a: any) => a.answers === e.id)).map((e: any) => e.id)
}

test("GRIM-25 claim 1: a clean call with the engine's requestMeta and tool_use_id beside it is logged and answered as before", async ($, on) => {
  const w = await logging(on, $)
  const beside = { requestMeta: { progressToken: 1 }, tool_use_id: 'toolu_01' }
  expect(await decide($, { ...ENTRY, ...beside })).toEqual({ ok: true, text: baseAnswer(w, 1) })
  expect(await decide($, { ...WAIT, ...beside })).toEqual({ ok: true, text: baseAnswer(w, 2) })
  expect(await decide($, { ...ENTRY, source: 'relayed', answers: '2', ...beside })).toEqual({ ok: true, text: baseAnswer(w, 3) })
  expect(parsed(w, LOG).entries[2].answers).toBe('2')
  expect(parsed(w, LOG).entries[0].question).toBe(ENTRY.question)
})

test('GRIM-25 claim 3: a call sending decision, id, source owner and no pick is logged as lead with "not given", and the answer says so', async ($, on) => {
  const w = await logging(on, $)
  const { pick: _, ...noPick } = ENTRY
  const r = await decide($, { ...noPick, decision: 'merge', id: '7', source: 'owner' })
  const notes = [MAP_NOTES.unused(2), MAP_NOTES.source, MAP_NOTES.pick, MAP_NOTES.joined].join('; ')
  expect(r).toEqual({ ok: true, text: `${baseAnswer(w, 1)} The mod changed the call: ${notes}. ${CHANGED_END} ${FIELDS}` })
  const e = parsed(w, LOG).entries[0]
  expect([e.id, e.source, e.pick, e.options]).toEqual(['1', 'lead', 'not given', ['Thorough', 'Standard', 'not given']])
})

test("GRIM-25 claim 5: no answer holds any text from the call, in a field, in an unused key's name or in its value", async ($, on) => {
  const w = await logging(on, $)
  const m = 'MARKER'
  // ask and stop are left out: the gate refuses a marker there in its own fixed words.
  const waits = {
    source: `other${m}`, waiting: true, work: `w${m}\u{200B}`, question: '', options: [`o${m}`, `O${m}`], pick: `p${m}`,
    why: `y${m}`, undo: `u${m}`, revisit: `r${m}`, answers: `a${m}`, flag: `f${m}`, [`k${m}`]: `v${m}`,
  }
  const plain = {
    source: 'lead', waiting: `soon${m}`, work: `w${m}`, question: `q${m}`, options: [`o${m}`], why: `y${m}`,
    undo: `u${m}`, revisit: `r${m}`, [`k${m}`]: `v${m}`,
  }
  for (const [i, sent] of [waits, plain].entries()) {
    const r = await decide($, sent)
    expect(r.ok).toBe(true)
    expect(r.text.startsWith(`${baseAnswer(w, i + 1)} The mod changed the call: `)).toBe(true)
    expect(r.text).not.toContain(m)
  }
})

test('GRIM-25 claim 6: an answer to a missing id, an entry that does not wait or an answered wait is logged unpaired, and closes no wait', async ($, on) => {
  const w = await logging(on, $)
  const answer = (answers: string, over: Record<string, unknown> = {}) => decide($, { ...ENTRY, source: 'relayed', answers, ...over })
  await decide($, WAIT)
  await answer('1')
  await decide($)
  await decide($, WAIT)
  let id = 4
  for (const [named, what] of [['99', UNPAIRED_NONE], ['3', UNPAIRED_NONE], ['1', UNPAIRED_ANSWERED]] as const) {
    const before = openWaits(w)
    const r = await answer(named)
    id += 1
    expect(r).toEqual({ ok: true, text: `${baseAnswer(w, id)} ${what}${ID_SENT}${ID_RULE}` })
    const e = parsed(w, LOG).entries.at(-1)
    expect([e.answers, e.question]).toEqual(['', `${ENTRY.question} [named entry ${named}, which is no open wait in this log]`])
    expect(openWaits(w)).toEqual(before)
  }
  const long = 'q'.repeat(1000)
  expect((await answer('99', { question: long })).text).toBe(`${baseAnswer(w, 8)} ${UNPAIRED_NONE}${ID_LEFT_OFF}${ID_RULE}`)
  expect(parsed(w, LOG).entries.at(-1).question).toBe(long)
  expect(openWaits(w)).toEqual(['4'])
})

test('GRIM-25 claim 8: a log with no id left is refused with act at level 1, and only a field over its limit or too many options ends with the shape tail', async ($, on) => {
  const w = await logging(on, $)
  for (const over of [{ work: 'x'.repeat(301) }, { options: ['a', 'b', 'c', 'd', 'e', 'f', 'g'], pick: 'a' }]) {
    expect(`${(await decide($, { ...ENTRY, ...over })).text} ${lastNext}`.endsWith(SHAPE_TAIL.replace('\nNEXT:', ''))).toBe(true)
  }
  w.dirs(DECISIONS)
  seed(w, LOG, logText([], Number.MAX_SAFE_INTEGER))
  expect(await decide($)).toEqual({ ok: false, text: 'log_decision refused: the decision log has no id left. The decision log is unchanged.' })
})

test('GRIM-25 claim 8: a clock that gives no whole number is refused with act at level 1', async ($, on) => {
  const w = await logging(on, $)
  await w.clock.advance(0.5)
  expect(await decide($)).toEqual({ ok: false, text: 'log_decision refused: clock: the engine clock gave no whole number of milliseconds. The decision log is unchanged.' })
  expect(w.text(LOG)).toBeUndefined()
})

test('GRIM-25 claim 10: a lead resumed under a new session id logs as lead, and an answer to the earlier wait is logged unpaired', async ($, on) => {
  const w = await logging(on, $)
  await decide($, WAIT)
  const old = w.text(LOG)
  await switchTo($, w, NEW_SID, 'resume')
  const NEW_LOG = `${DECISIONS}${SEP}${NEW_SID}.json`
  // The session start, /brigade and the resume (GRIM-346).
  expect(w.registered.filter(n => n === 'log_decision').length).toBe(3)
  expect(await decide($)).toEqual({ ok: true, text: baseAnswer(w, 1) })
  const { source: _, ...noSource } = ENTRY
  expect((await decide($, noSource)).text).toBe(`${baseAnswer(w, 2)} The mod changed the call: ${MAP_NOTES.source}. ${CHANGED_END} ${FIELDS}`)
  expect(await decide($, { ...ENTRY, source: 'relayed' })).toEqual({ ok: true, text: baseAnswer(w, 3) })
  expect((await decide($, { ...ENTRY, source: 'relayed', answers: '1' })).text).toBe(`${baseAnswer(w, 4)} ${UNPAIRED_NONE}${ID_SENT}${ID_RULE}`)
  expect(parsed(w, NEW_LOG).entries.map((e: any) => [e.source, e.answers])).toEqual([['lead', ''], ['lead', ''], ['relayed', ''], ['relayed', '']])
  expect(w.text(LOG)).toBe(old)
})

test("C13: log_decision names a command 3 as set by the owner's command, with no goal", async ($, on) => {
  const w = await decisionsPane(on, $)
  await command3($, w)
  for (const r of [await decide($)]) {
    expect(r.text.endsWith(`, at Turbo, set by the owner's command. ${FILE_RULE}`)).toBe(true)
    expect(r.text.includes(GOAL)).toBe(false)
  }
})
