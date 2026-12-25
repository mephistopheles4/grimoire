
import { expect } from 'claude-code/testing'
import {
  browserPress, browserService, typedBrowser,   added, asked, BG_ID, BRIGADE, brigade, call, callAt, card, DECISIONS, decisionsPane, DESKTOP, FILE, flagMark, flagPane, FULL, GOOD, grouped, idRow, kept, LAUNCH, liveRows, load, loads, LOG, logText, macos, MARKS, marksText, MID, MINUTE, NOT_OFFERED, OWN_MARKS, ownMarks, pane, PEER, PEER_MARKS, poll, PRS, putRecord, readsOf, READY, rosterOffers, S1, seed, SEEDED, SEP, SERVICE_RECORDS, SESSIONS, SID, SKILL_TEXT, start, TRANSCRIPT, UNIX_HOME, world,
} from './set-roster-kit.ts'
import type { World } from './set-roster-kit.ts'
import { test } from './test-kit.ts'

// --- issue 339: fixes from the first review round ---------------------------------

test('opening the mod does not wait on the first gh call: the reply comes and the tool is offered while gh runs', async ($, on) => {
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.put(FILE, { type: 'file', data: { text: JSON.stringify(PRS) } })
    w.holdWatch = true
  })
  on('session.receive', (_: any, e: any) => e)
  await start($)
  // Every session is offered the lead's tools at its start (GRIM-346); this test counts the offers after it.
  w.registered.length = 0
  const reply = await brigade($)
  expect(reply.text).toContain('`set_roster` is ready')
  expect(rosterOffers(w)).toEqual(['set_roster'])
  await w.clock.settle()
  expect(asked(w)).toBe(1)
  // A tick that finds a call still running does nothing.
  await w.clock.advance(120000)
  expect(asked(w)).toBe(1)
  w.holdWatch = false
  w.releaseWatch()
  await w.clock.settle()
})

test('on macOS gh runs whatever the PATH holds, an empty or relative entry included', async ($, on) => {
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.put(FILE, { type: 'file', data: { text: JSON.stringify(PRS) } })
    macos(w)
    w.env = { ...UNIX_HOME, PATH: '/usr/bin::bin' }
  })
  on('session.receive', (_: any, e: any) => e)
  await start($)
  await brigade($)
  await w.clock.settle()
  expect(asked(w)).toBe(1)
})

// --- the live poll's source (#347) --------------------------------------------
//
// The live state comes from the engine's session files on every 10 s poll.
// The mod runs no `claude agents --json`, which makes every running session
// do work at once. A file that fails its check, or a sessions folder that
// cannot be read, draws one fixed line and no row from that file.
const S2 = 'bbbbbbbb-1111-4222-8333-444444444444'
const claudeRuns = (w: World) => w.procs.filter(p => p[0] === 'claude').length
const lastLive = (w: World) => JSON.parse(w.said.filter(([k]) => k === 'live').at(-1)?.[1] ?? '[]')

test('the live state follows the session files at every poll, and the mod never runs claude agents', async ($, on) => {
  const w = await pane(on, $, 'desktop', w => liveRows(w, [{ name: 'alpha', status: 'busy', sessionId: S1, cwd: 'C:\\work' }]))
  expect(lastLive(w)).toEqual([{ name: 'alpha', value: 'busy', shown: 'alpha' }])
  liveRows(w, [{ name: 'alpha', status: 'idle', sessionId: S1, cwd: 'C:\\work' }])
  await w.clock.advance(10000)
  await w.clock.settle()
  expect(lastLive(w)).toEqual([{ name: 'alpha', value: 'idle', shown: 'alpha', move: 'idle' }])
  await w.clock.advance(300000)
  await w.clock.advance(300000)
  await w.clock.settle()
  expect(claudeRuns(w)).toBe(0)
  // A session that ended took its file with it.
  liveRows(w, [])
  await w.clock.advance(10000)
  await w.clock.settle()
  expect(lastLive(w)).toEqual([])
})

test('a session file that fails its check leaves its card the roster\'s own word, and the good file still draws', async ($, on) => {
  const w = await pane(on, $, 'desktop', w =>
    liveRows(w, [
      { name: 'alpha', status: 'busy', sessionId: S1, cwd: 'C:\\work' },
      { name: 'beta', status: 'idle', sessionId: S2, cwd: 'C:\\work' },
    ]),
  )
  w.put(`${SESSIONS}${SEP}101.json`, { type: 'file', data: { text: '{"name":"beta","status":' } })
  await w.clock.advance(10000)
  await w.clock.settle()
  expect(lastLive(w)).toEqual([{ name: 'alpha', value: 'busy', shown: 'alpha' }])
  w.put(`${SESSIONS}${SEP}101.json`, { type: 'file', data: { text: JSON.stringify({ name: 'beta', status: 'idle', sessionId: S2 }) } })
  await w.clock.advance(10000)
  await w.clock.settle()
  expect(lastLive(w)).toEqual([{ name: 'alpha', value: 'busy', shown: 'alpha' }, { name: 'beta', value: 'idle', shown: 'beta', move: 'idle' }])
})

test('a sessions folder that cannot be read leaves each card what was last known of its session', async ($, on) => {
  const w = await pane(on, $, 'desktop', w => liveRows(w, [{ name: 'alpha', status: 'busy', sessionId: S1, cwd: 'C:\\work' }]))
  const known = lastLive(w)
  w.drop(`${SESSIONS}${SEP}100.json`)
  w.drop(`${SESSIONS}${SEP}100.0123abcd.key`)
  w.drop(SESSIONS)
  await w.clock.advance(10000)
  await w.clock.settle()
  expect(known).toEqual([{ name: 'alpha', value: 'busy', shown: 'alpha' }])
  expect(lastLive(w)).toEqual(known)
  expect(claudeRuns(w)).toBe(0)
})

// brigade-panel C34: a Claude Code member that no session file names, drawn from its
// dispatch record, with its figures and its Remote Control link from the transcript its record's session id names.
const CC_SESSION = '12121212-3434-4565-8787-909090909090'

test("a Claude Code card that a session file names takes that row's transcript for its meters, not the one its record names", async ($, on) => {
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.dirs(SERVICE_RECORDS)
    w.put(FILE, { type: 'file', data: { text: JSON.stringify({ cards: [card('cc-member', { settings: '' })], todos: [] }) } })
  })
  w.dirs(LAUNCH)
  const now = w.clock.now()
  // The row's transcript has two calls in the last half hour, the record's one.
  w.put(`${LAUNCH}${SEP}${MID}.jsonl`, { type: 'file', data: { text: `${callAt(now - 2 * MINUTE)}\n${callAt(now - MINUTE)}\n`, mtimeMs: now } })
  w.put(`${LAUNCH}${SEP}${CC_SESSION}.jsonl`, { type: 'file', data: { text: `${callAt(now - MINUTE)}\n`, mtimeMs: now } })
  liveRows(w, [{ name: 'cc-member', status: 'idle', sessionId: MID, cwd: 'C:\\work' }])
  putRecord(w, 1, { name: 'cc-member', harness: 'claude-code', state: 'idle', session: CC_SESSION, worktree: 'C:\\work' })
  await start($)
  await brigade($)
  await w.clock.settle()
  await w.clock.advance(10000)
  await w.clock.settle()
  const meters = JSON.parse(w.said.filter(([k]) => k === 'meters').at(-1)?.[1] ?? '[]')
  expect(meters.map((x: any) => x.name)).toEqual(['cc-member'])
  // Each call is 1,306 new tokens: two of them are the row's.
  expect(meters[0].burn.reduce((sum: number, tokens: number) => sum + tokens, 0)).toBe(2 * 1306)
})

test('the mod keeps nothing from a session file but the name and status: no socket, bridge id or folder in any value it set', async ($, on) => {
  const w = await pane(on, $, 'desktop', w => liveRows(w, [{ name: 'alpha', status: 'busy', sessionId: S1, cwd: 'C:\\work' }]))
  await w.clock.advance(10000)
  await w.clock.settle()
  for (const [k, v] of w.states) for (const piece of ['cc-msg', 'session_X', 'C:\\\\work', '.key']) expect(`${k} ${v}`.includes(piece)).toBe(false)
  // The file was read, and the key file beside it never was.
  expect(w.log.some(l => l.startsWith('read ') && l.endsWith(`${SEP}100.json`))).toBe(true)
  expect(w.log.some(l => l.startsWith('read ') && l.endsWith('.key'))).toBe(false)
})

// --- #358: a card finds its session by id, and the mod moves a card up -------------
const BG_JOB = 'ffffffff'

test('a card the head chef marked done stays where it is whatever its session file says', async ($, on) => {
  const w = await grouped(on, $, { cards: [card('alpha', { status: 'done', desktopId: DESKTOP })], todos: [] })
  liveRows(w, [idRow({ status: 'waiting', waitingFor: 'input needed' })])
  await poll(w)
  expect(lastLive(w)[0].move).toBeUndefined()
  expect(w.said.filter(([k]) => k === 'live').length).toBeGreaterThan(0)
})

test('what is said of the sessions holds entries only for roster cards and no id from a session file', async ($, on) => {
  const w = await pane(on, $, 'desktop', w => liveRows(w, [idRow({ jobId: BG_JOB, bridgeSessionId: 'session_X' }), idRow({ name: 'Not a card', sessionId: S2, hostSessionId: 'local_aaaa' })]))
  expect(lastLive(w)).toEqual([{ name: 'alpha', value: 'busy', shown: FULL }])
  for (const [k, v] of w.states) for (const piece of [BG_JOB, 'session_X', 'Not a card', 'C:\\\\work']) expect(`${k} ${v}`.includes(piece)).toBe(false)
  for (const [k, v] of w.said.filter(([k]) => k === 'live')) expect(`${k} ${v}`.includes(DESKTOP)).toBe(false)
})

test('a background card is found by its job id and shows the session\'s name, live word and link source', async ($, on) => {
  const w = await pane(on, $, 'desktop', w => liveRows(w, [{ name: 'a bg job', status: 'idle', sessionId: BG_ID, cwd: 'C:\\work', jobId: 'ab12cd34' }]))
  expect(lastLive(w)).toEqual([{ name: 'gamma', value: 'idle', shown: 'a bg job', move: 'idle' }])
})

// --- the session leads when the head-chef skill loads (#376, GRIM-678) ----------
//
// A skill.prompt event is raised as the engine raises it: the skill's name (`skill`), its
// text, its frontmatter, its source, the plugin's name for a plugin's skill and
// the file's path. The hook's answer is the text the model reads.
for (const [who, over] of [
  ["the plugin's own copy", {}],
  ["the plugin's own copy by its full name", { skill: 'grimoire:head-chef' }],
  ["the owner's own copy", { source: 'userSettings', pluginName: undefined }],
] as const) {
  test(`GRIM-678 line 6: a head-chef load of ${who} opens no view, starts the reads, offers the tools and says how the owner opens the page`, async ($, on) => {
    const w = world(on, w => {
      w.dirs(BRIGADE)
      w.put(FILE, { type: 'file', data: { text: JSON.stringify(GOOD) } })
    })
    await start($)
    // Every session is offered the lead's tools at its start (GRIM-346); this test counts the offers after it.
    w.registered.length = 0
    expect(added(await load($, over))).toBe(READY)
    expect(rosterOffers(w)).toEqual(['set_roster'])
    await w.clock.settle()
    expect(w.open).toBe(false)
    expect(w.files.at(-1)).toBe(FILE)
    expect(w.roster.some(x => JSON.stringify(x).includes('alpha'))).toBe(true)
    // The session leads, so the reads outlast the check that ends them where nobody does.
    await w.clock.advance(10_000)
    await w.clock.settle()
    const reads = () => w.log.filter(line => line.startsWith('read ')).length
    const early = reads()
    await w.clock.advance(10_000)
    await w.clock.settle()
    expect(reads()).toBeGreaterThan(early)
    expect(w.open).toBe(false)
  })
}

const NOT_OURS: [string, Record<string, unknown>][] = [
  ['projectSettings', { source: 'projectSettings', pluginName: undefined }],
  ['policySettings', { source: 'policySettings', pluginName: undefined }],
  ['mcp', { source: 'mcp', pluginName: undefined }],
  ['syncedSkills', { source: 'syncedSkills', pluginName: undefined }],
  ['built-in', { source: 'built-in', pluginName: undefined }],
  ['a plugin named other than grimoire', { pluginName: 'other' }],
  ['a plugin named other than grimoire, with the prefixed name', { skill: 'other:head-chef', pluginName: 'other' }],
  ['the prefixed name from userSettings', { skill: 'grimoire:head-chef', source: 'userSettings', pluginName: undefined }],
  ['the prefixed name from projectSettings, naming grimoire', { skill: 'grimoire:head-chef', source: 'projectSettings' }],
  ['a grimoire skill named other than head-chef', { skill: 'groundtrack' }],
  ['a user skill named other than head-chef', { skill: 'head-chef-2', source: 'userSettings', pluginName: undefined }],
]
test('C3: a head-chef from anywhere else, or another skill, starts no reads, offers no tool and returns the text unchanged', async ($, on) => {
  const w = world(on)
  await start($)
  // Every session is offered the lead's tools at its start (GRIM-346); this test counts the offers after it.
  w.registered.length = 0
  for (const [what, over] of NOT_OURS) {
    const r = await load($, over)
    expect(r.text, what).toBe(SKILL_TEXT)
  }
  await w.clock.settle()
  expect(w.open).toBe(false)
  expect(rosterOffers(w)).toEqual([])
  expect(w.usageCalls).toBe(0)
})

test('C4: a second load keeps the reports and offers the tools again', async ($, on) => {
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.put(FILE, { type: 'file', data: { text: JSON.stringify(SEEDED) } })
  })
  await start($)
  await brigade($)
  await w.clock.settle()
  const kept = () => w.states.filter(([k]) => k === 'reports').length
  const before = kept()
  const offers = rosterOffers(w).length
  expect(added(await load($))).toBe(READY)
  expect(kept()).toBe(before)
  expect(rosterOffers(w).length).toBe(offers + 1)
})

test('C5: the load returns while the first roster read is unanswered, and the roster is there once it is', async ($, on) => {
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.put(FILE, { type: 'file', data: { text: JSON.stringify(GOOD) } })
  })
  await start($)
  w.holdStat = true
  const r = await load($)
  expect(added(r)).toBe(READY)
  expect(w.roster.some(x => JSON.stringify(x).includes('alpha'))).toBe(false)
  w.holdStat = false
  w.releaseStat()
  await w.clock.settle()
  expect(w.roster.some(x => JSON.stringify(x).includes('alpha'))).toBe(true)
})

test('GRIM-678 line 7: when the tool cannot be offered the line says so, with no error text', async ($, on) => {
  const w = world(on)
  await start($)
  w.failRegister = true
  const r = await load($)
  expect(added(r)).toBe(NOT_OFFERED)
  expect(r.text).not.toContain('forced register failure')
  expect(w.toasts).toEqual([])
})

// --- where the security default is seated (#380) -----------------------------
//
// spec rev 3 on #380, S3, as the owner settled it there (q5 and q6): where the
// security default is seated, a user plugin's skill.prompt hook never runs, so
// a head-chef load is seen through the call around it. Each wrapper returns
// the load's own answer. A model's Skill load that ran, with the skill hook
// skipped, starts nothing and stores one fixed note asking for /brigade. Only a
// typed load core answered makes the session a lead, after the local skill listing
// confirms the copy (tests/brigade-roster-rules.test.mts tests the listing
// check and the two "ran" checks directly).

const NOTE = 'Brigade (plugin note): '
const MODEL_LOAD = `${NOTE}Brigade started nothing for this head-chef load: in this session only a load that the owner typed starts it. Ask the owner to type /brigade.`
const listing = (skills: Record<string, unknown>[], total = skills.length) => ({
  context: { breakdown: { skills: { totalSkills: total, includedSkills: skills.length, tokens: 0, skillFrontmatter: skills.map(s => ({ tokens: 1, ...s })) } } },
})
const PLUGIN_COPY = { name: 'grimoire:head-chef', source: 'plugin', pluginName: 'grimoire' }
const USER_COPY = { name: 'head-chef', source: 'userSettings' }
const skillCall = ($: any, skill: string, over: Record<string, unknown> = {}) => $.tool.call({ tool: 'Skill', skill, ...over })
const typed = ($: any, command: string) => $.command.run({ command, args: '' })

for (const name of ['grimoire:head-chef', 'head-chef']) {
  test(`S3: seated, the model's Skill call for ${name} returns the load's answer, opens nothing and stores the /brigade note`, async ($, on) => {
    const w = loads(on, $)
    w.seated = true
    w.usage = listing([PLUGIN_COPY, USER_COPY])
    await start($)
    // Every session is offered the lead's tools at its start (GRIM-346); this test counts the offers after it.
    w.registered.length = 0
    const r = await skillCall($, name)
    expect(r.text).toBe(`Launching skill: ${name}`)
    await w.clock.settle()
    expect(w.open).toBe(false)
    expect(rosterOffers(w)).toEqual([])
    expect(w.notes).toEqual([MODEL_LOAD])
    expect(w.usageCalls).toBe(0)
  })
}

// A typed load ran only when core answered with its `ref`, which no test can
// give: the kit's answer beneath stands for a hook that answered the command
// in core's place. That a real typed skill carries a `ref` is the probe's
// finding on #380 (2.1.302), and the seated live run is a stated gap.
test('S3: seated, a typed /grimoire:head-chef answered without core\'s ref opens nothing and adds no note', async ($, on) => {
  const w = loads(on, $)
  w.seated = true
  w.usage = listing([PLUGIN_COPY, USER_COPY])
  await start($)
  // Every session is offered the lead's tools at its start (GRIM-346); this test counts the offers after it.
  w.registered.length = 0
  const r = await typed($, 'grimoire:head-chef')
  expect(r.text).toBe('')
  await w.clock.settle()
  expect(w.open).toBe(false)
  expect(rosterOffers(w)).toEqual([])
  expect(w.notes).toEqual([])
  expect(w.usageCalls).toBe(0)
})

test('S3: any other skill, a subagent\'s load, and another plugin\'s head-chef pass on with no engine call', async ($, on) => {
  const w = loads(on, $)
  w.seated = true
  w.usage = listing([PLUGIN_COPY])
  await start($)
  const asked = w.usageCalls
  expect((await skillCall($, 'groundtrack')).text).toBe('Launching skill: groundtrack')
  expect((await skillCall($, 'grimoire:head-chef', { agentId: 'a1' })).text).toBe('Launching skill: grimoire:head-chef')
  expect((await skillCall($, 'other:head-chef')).text).toBe('Launching skill: other:head-chef')
  await w.clock.settle()
  expect(w.usageCalls).toBe(asked)
  expect(w.open).toBe(false)
  expect(w.notes).toEqual([])
})

test('S3: a refused, failed or unsuccessful head-chef load opens nothing and adds no note, seated or not', async ($, on) => {
  const w = loads(on, $)
  w.usage = listing([PLUGIN_COPY])
  await start($)
  // Every session is offered the lead's tools at its start (GRIM-346); this test counts the offers after it.
  w.registered.length = 0
  for (const seated of [true, false]) {
    w.seated = seated
    for (const answer of ['deny', 'error', 'unsuccessful'] as const) {
      w.skillAnswer = answer
      await skillCall($, 'grimoire:head-chef')
      await w.clock.settle()
    }
  }
  expect(w.open).toBe(false)
  expect(rosterOffers(w)).toEqual([])
  expect(w.notes).toEqual([])
  expect(w.usageCalls).toBe(0)
})

// spec rev 3 on #380, S4: with no classic.SessionStart, session.start offers
// the warning, a resume's session.start offers set_roster again while the mod
// is listed, and the roster is named from the live session id. With no
// transcript path the config folder is a stated gap the mod names.
test('S4: seated, with no classic.SessionStart, the warning, the roster tool after a resume and the live id each still work', async ($, on) => {
  const w = loads(on, $)
  w.seated = true
  await ($ as any).session.start({ cwd: 'C:\\work' })
  // Every session start offers the lead's tools (GRIM-346).
  expect(w.registered).toEqual(['show_permission_warning', 'set_roster', 'log_decision', 'read_autonomy', 'stop_background_session', 'start_background_session', 'read_context'])
  await brigade($)
  expect(rosterOffers(w)).toEqual(['set_roster', 'set_roster'])
  // A resume is a new process: its session.start offers them again.
  await ($ as any).session.start({ cwd: 'C:\\work' })
  expect(rosterOffers(w)).toEqual(['set_roster', 'set_roster', 'set_roster'])
  // The roster is named from the id the engine gives now, so a clear's new id
  // names a new file; here no transcript names the config folder, and the
  // reason says so.
  const gap = (id: string) => `Cannot find the Claude config folder from where the plugin was loaded. The roster would be <Claude config folder>/plugins/data/grimoire-inline/brigade/${id}.json. Nothing was read.`
  await w.clock.settle()
  expect(w.errors).toContain(gap(SID))
  const NEW = '66666666-7777-8888-9999-000000000000'
  w.sid = NEW
  expect((await call($, GOOD)).text).toBe(`set_roster refused: path: ${gap(NEW)}. The roster file is unchanged.`)
})

test('S3: not seated, a wrapped load goes through the skill hook alone and stores no note; a project copy offers nothing', async ($, on) => {
  const w = loads(on, $)
  w.usage = listing([PLUGIN_COPY])
  await start($)
  // Every session is offered the lead's tools at its start (GRIM-346); this test counts the offers after it.
  w.registered.length = 0
  await skillCall($, 'grimoire:head-chef')
  await typed($, 'grimoire:head-chef')
  await w.clock.settle()
  expect(rosterOffers(w)).toEqual(['set_roster', 'set_roster'])
  w.loadedAs = { source: 'projectSettings', pluginName: undefined }
  await skillCall($, 'head-chef')
  await w.clock.settle()
  expect(rosterOffers(w)).toEqual(['set_roster', 'set_roster'])
  expect(w.open).toBe(false)
  expect(w.notes).toEqual([])
})

// --- the decision log (spec 402, ticket 1) -------------------------------------
//
// The Decisions tab drawn and pressed as the owner uses it; tool-log.test.ts has
// log_decision. The files sit in brigade/decisions and
// brigade/marks beside the roster; each test seeds them in the world's file
// system and reads back what was written. Each test names the acceptance
// claim of spec 402 (S7) it backs.
const PEER_LOG = `${DECISIONS}${SEP}${PEER}.json`

for (const tool of ['log_decision', 'stop_background_session', 'read_context']) {
  test(`${tool} is offered wherever set_roster is, from the session start with no pane (GRIM-346)`, async ($, on) => {
    const w = world(on)
    await start($)
    expect(w.registered.filter(n => n === tool)).toEqual([tool])
    await brigade($)
    expect(w.registered.filter(n => n === tool)).toEqual([tool, tool])
    await $.classic.SessionStart({ source: 'clear', session_id: SID, transcript_path: TRANSCRIPT })
    expect(w.registered.filter(n => n === tool)).toEqual([tool, tool, tool])
  })
}
const ALARM_444 = { source: 'alarm', work: 'Autonomy slider', question: 'Autonomy level', options: ['1 Manual', '2 Auto', '3 Turbo'], pick: '3 Turbo', why: 'Changed, not from a press', undo: 'Move the slider in the pane' }

// Issue 509 T2, S5.2 (C5, C6): the pinning test. Another session's log holds
// every kind of entry; none is drawn or taken, and no file of it is read or changed.
test(`issue 509 C5, C6: nothing from another session's log or marks file is drawn, counted, taken by Mark all as read, read or changed`, async ($, on) => {
  const surface = 'terminal' as const
  const peerLog = logText([
    kept(1, 100, { question: 'Peer waits answered?', waiting: true, pick: '' }),
    kept(2, 110, { question: 'Peer answer?', source: 'relayed', answers: '1' }),
    kept(3, 120, { question: 'Peer waits open?', waiting: true, pick: '' }),
    kept(4, 130, { question: 'Peer relayed?', source: 'relayed' }),
    kept(5, 140, ALARM_444),
    kept(6, 150, { question: 'Peer flagged?' }),
    kept(7, 160, { question: 'Peer plain?' }),
  ])
  const peerMarks = marksText([flagMark(PEER, '6', 150)])
  const w = await flagPane(on, $, surface, w => {
    seed(w, LOG, logText([kept(1, 200, { question: 'Own plain?' })]))
    seed(w, PEER_LOG, peerLog)
    seed(w, PEER_MARKS, peerMarks)
    // An own marks entry about the peer's log must not draw it either.
    seed(w, OWN_MARKS, marksText([flagMark(PEER, '7', 160)]))
  })
  const s = browserService(w, $)
  await typedBrowser($)
  await w.clock.settle()
  const { decisions } = w.lastView as any
  expect(JSON.stringify(decisions)).not.toContain('Peer')
  expect(decisions.markAllCount).toBe(1)
  expect(await browserPress(w, s, { id: '1'.repeat(32), act: 'mark_all', digest: decisions.markAllDigest })).toEqual(['done'])
  // The press wrote this session's read mark and nothing else: the seeded peer flag stays as it was.
  expect(ownMarks(w).map((m: any) => `${m.log === SID ? 'own' : 'peer'} ${m.id} ${m.state}`).sort()).toEqual(['own 1 read', 'peer 7 flagged'])
  await w.clock.advance(5000)
  // Byte for byte, and never read by the tab's reads (C6).
  expect(w.text(PEER_LOG)).toBe(peerLog)
  expect(w.text(PEER_MARKS)).toBe(peerMarks)
  expect(readsOf(w, PEER_LOG)).toBe(0)
  expect(readsOf(w, PEER_MARKS)).toBe(0)
})

test('claim 13: a session that does not lead reads no decision or marks file, and a poll over unchanged files reads none', async ($, on) => {
  const w = world(on, w => {
    w.dirs(DECISIONS)
    w.dirs(MARKS)
    seed(w, LOG, logText([kept(1, 200)]))
    seed(w, PEER_LOG, logText([kept(1, 100)]))
    seed(w, OWN_MARKS, marksText([]))
    seed(w, PEER_MARKS, marksText([]))
  })
  await start($)
  await w.clock.advance(20000)
  expect(w.log.some(l => /^(read|list) .*\\brigade\\(decisions|marks)/i.test(l))).toBe(false)
  await brigade($)
  await w.clock.settle()
  expect(readsOf(w, LOG)).toBe(1)
  expect(readsOf(w, OWN_MARKS)).toBe(1)
  // Issue 509: the tab reads its own log and marks file, and no other session's.
  expect(readsOf(w, PEER_LOG)).toBe(0)
  expect(readsOf(w, PEER_MARKS)).toBe(0)
  await w.clock.advance(5000)
  expect(readsOf(w, LOG)).toBe(1)
  expect(readsOf(w, OWN_MARKS)).toBe(1)
  // A changed time is read again; a changed size too.
  seed(w, LOG, logText([kept(1, 200), kept(2, 300)]), 1)
  seed(w, OWN_MARKS, marksText([]), 9)
  await w.clock.advance(5000)
  expect(readsOf(w, LOG)).toBe(2)
  expect(readsOf(w, OWN_MARKS)).toBe(2)
  expect(readsOf(w, PEER_LOG)).toBe(0)
  expect(readsOf(w, PEER_MARKS)).toBe(0)
})

test('claim 13: in a flood of files in the decisions folder the mod reads its own log and not another session\'s', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', w => {
    seed(w, LOG, logText([kept(1, 200, { question: 'Own question?' })]))
    seed(w, PEER_LOG, logText([kept(1, 100, { question: 'Peer question?' })]))
    for (let i = 0; i < 5001; i++) seed(w, `${DECISIONS}${SEP}x${i}.txt`, 'x')
  })
  expect(readsOf(w, PEER_LOG)).toBe(0)
  expect(readsOf(w, LOG)).toBeGreaterThan(0)
})

test('log_decision, read_autonomy, stop_background_session and read_context are offered on a reload and a head-chef load too', async ($, on) => {
  const w = loads(on, $)
  const count = (name: string) => w.registered.filter(n => n === name).length
  // Each is offered at each site, so the counts move together.
  const offers = () => {
    const n = count('log_decision')
    expect(count('read_autonomy')).toBe(n)
    expect(count('stop_background_session')).toBe(n)
    expect(count('read_context')).toBe(n)
    return n
  }
  await start($)
  // The session start offers each (GRIM-346).
  expect(offers()).toBe(1)
  await skillCall($, 'grimoire:head-chef')
  await w.clock.settle()
  expect(offers()).toBe(2)
  // And so does a reload.
  await ($ as any).session.start({ cwd: 'C:\\work', surface: null, isInteractive: false })
  expect(offers()).toBe(3)
})
