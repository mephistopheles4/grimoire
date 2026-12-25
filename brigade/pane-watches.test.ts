// The pull request watch, the quiet-member watch, the pane's key, and the timers.
// Its helpers, and how the tests stand in for the engine, are in set-roster-kit.ts.

import type { On } from 'claude-code'
import { expect } from 'claude-code/testing'

import { sha256Hex } from './decisions.ts'
import { QUIET_MAX_MS } from './lead-relay.ts'
import { hmacSha256Hex, keyOf, renewSecretOf } from './pane-key.ts'
import {
  act, brigade, BRIGADE, BROWSER_OPENED, browserService, call, card, decisionsPane, FILE, ghPr, GOOD, kept, keyService,
  listRuns, liveRows, LOG, logText, LONG_LINE, macos, mounted, mountOn, namedPane, nodes, otherPr, OWN_GH, pageOpens,
  PANE_KEY, PANE_PROPS, pillKeys, PR_NOTE, PR_SAYS, press, prNotes, putRecord, readLevel, readsOf, reloadMod, RENEW_NONCE,
  RENEWED_AGAIN, RENEWED_KEY, roster, seed, SEEDED, sendingWorld, sendTo, SEP, SERVICE_RECORDS, SESSIONS, setMounted,
  SID, start, submits, textOf, texts, typedBrowser, typedLevel, UNREACHED, WAIT_ID, WAIT_INPUT, watchedPr, watchWorld, world,
} from './set-roster-kit.ts'
import type { Drawn, World } from './set-roster-kit.ts'
import { test } from './test-kit.ts'

// --- the pull request watch (brigade-panel C14) ----------------------------------------
//
// The rules are held in tests/brigade-prs.test.mts; these drive the wiring: when
// the second run goes, the lead's turns, and the submit.
const FAR = 'gitlab.com/group/sub/app'
test('GRIM-287: a card on another host is drawn with its repository, and the pane runs no gh for it, not even for its number in the lead\'s own repository', async ($, on) => {
  const w = await namedPane(on, $, [card('far', { status: 'working', pr: '7', repo: FAR })], w => {
    w.watchOut[''] = JSON.stringify([watchedPr(7)])
  })
  await w.clock.advance(120000)
  expect(JSON.stringify(await nodes(await mountOn($, 'terminal')))).toContain(FAR)
  expect(w.watchCalls).toEqual([])
})

test('GRIM-287: on Desktop, in a card\'s list of pull requests, only one on github.com takes a press', async ($, on) => {
  await namedPane(on, $, [card('alpha', { status: 'working', prs: [{ pr: '341' }, { pr: '7', repo: FAR }] })], w => {
    w.ghOut = JSON.stringify([ghPr(341)])
  })
  const m = await mountOn($, 'desktop')
  await m.press({ key: 'prs-0-alpha' })
  expect(pillKeys(await nodes(m))).toEqual(['pill-0-alpha-0'])
})

test('GRIM-287: the registered set_roster schema takes a repository on another host for a card and each of its pull requests', async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  const { cards, prs } = w.schemas.get('set_roster').properties
  const { repo, prs: own } = cards.items.properties
  for (const { pattern } of [repo, own.items.properties.repo]) expect(new RegExp(pattern).test(FAR)).toBe(true)
  expect(new RegExp(prs.items.properties.repo.pattern).test(FAR)).toBe(false)
})

test("an open pull request on a card is read once a minute per repository, and the lead gets one note, framed as the plugin's", async ($, on) => {
  const { w, seen } = await watchWorld(on, $, w => {
    w.watchOut[''] = JSON.stringify([watchedPr(341), watchedPr(999)])
    // A draft is watched too.
    w.ghOutBy['other/proj'] = JSON.stringify([otherPr(7, { isDraft: true })])
    w.watchOut['other/proj'] = JSON.stringify([watchedPr(7, 'other/proj', { isDraft: true, mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' })])
  })
  expect(w.watchCalls.map(c => c.init)).toEqual([{ timeoutMs: 15000, env: { GH_REPO: 'o/r', ...OWN_GH } }, { timeoutMs: 15000, env: { GH_REPO: 'other/proj', ...OWN_GH } }])
  expect(w.watchCalls[0]?.argv.slice(0, 7)).toEqual(['gh', 'api', 'graphql', '-F', 'owner={owner}', '-F', 'name={repo}'])
  expect(w.watchCalls[1]?.argv).toEqual(w.watchCalls[0]?.argv)
  expect(prNotes(seen).map(e => e.text)).toEqual([`Brigade (plugin note): alpha PR 341 is ready to merge; beta PR 7 has a conflict. Act ${PR_SAYS}`])
  expect(prNotes(seen)[0].origin).toEqual({ kind: 'plugin', name: 'grimoire' })
  await w.clock.advance(59000)
  expect(w.watchCalls.length).toBe(2)
  await w.clock.advance(1000)
  expect(w.watchCalls.length).toBe(4)
  expect(prNotes(seen).length).toBe(1)
  // The watch's query is the only `gh` the mod runs by itself.
  expect(w.ghCalls).toEqual([])
})

test('GRIM-419: a card\'s open pull request past the 100 newest open is read by its number for the watch, and gets its note', async ($, on) => {
  const seen = submits(on)
  const w = await namedPane(on, $, [card('alpha', { status: 'working', pr: '5' })], w => {
    w.ghOut = JSON.stringify([ghPr(341)])
    w.ghOneBy['5'] = JSON.stringify([ghPr(5)])
    w.watchOut[''] = JSON.stringify([watchedPr(341)])
    w.watchOneBy['5'] = JSON.stringify([watchedPr(5, 'o/r', { mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' })])
  })
  const one = w.watchCalls.filter(c => c.argv.includes('pr=5'))
  expect(one.length).toBe(1)
  expect(one[0]?.init).toEqual({ timeoutMs: 15000, env: { GH_REPO: 'o/r', ...OWN_GH } })
  expect(one[0]?.argv.slice(0, 9)).toEqual(['gh', 'api', 'graphql', '-F', 'owner={owner}', '-F', 'name={repo}', '-F', 'pr=5'])
  // No title, body or review text is asked for.
  expect(/\b(title|body\w*|comments)\b/.test(one[0]?.argv.join(' ') ?? '')).toBe(false)
  expect(prNotes(seen).map(e => e.text).join('\n')).toContain('alpha PR 5 has a conflict')
})

test('GRIM-415 C54: a card with several pull requests gets a note for each of them, and is named once when they cannot be read', async ($, on) => {
  const seen = submits(on)
  const w = await namedPane(on, $, [card('alpha', { status: 'working', prs: [{ pr: '341' }, { pr: '342' }] })], w => {
    w.ghOut = JSON.stringify([ghPr(341), ghPr(342)])
    w.watchOut[''] = JSON.stringify([watchedPr(341), watchedPr(342, 'o/r', { mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' })])
  })
  const text = prNotes(seen).map(e => e.text).join('\n')
  expect(text).toContain('PR 341 is ready to merge')
  expect(text).toContain('PR 342 has a conflict')
  w.watchExit = 1
  await w.clock.advance(60000)
  await w.clock.advance(60000)
  await w.clock.advance(60000)
  expect(prNotes(seen).map(e => e.text)).toContain(`Brigade (plugin note): pull requests can't be read for alpha. Keep a timer, ${PR_SAYS}`)
})

test('GRIM-415 C54: on the Pull requests tab a pill press opens the pull request at its own place on the card', async ($, on) => {
  const w = await namedPane(on, $, [card('alpha', { status: 'working', prs: [{ pr: '341' }, { pr: '342' }] })], w => {
    w.ghOut = JSON.stringify([ghPr(341), ghPr(342)])
  })
  const m = await mountOn($, 'desktop')
  await m.press({ key: 'view-prs' })
  expect(pillKeys(await nodes(m))).toEqual(['pill-0-alpha-0', 'pill-0-alpha-1'])
  await m.press({ key: 'pill-0-alpha-1' })
  expect(pageOpens(w)).toEqual([['explorer.exe', 'https://github.com/o/r/pull/342']])
})

// GRIM-415 (design B): the chip, its list and the review marks.
const REVIEWED = (w: World) => {
  w.ghOut = JSON.stringify([
    ghPr(341, { reviews: [{ s: 'APPROVED', as: 'OWNER' }] }),
    ghPr(342, { reviews: [{ s: 'CHANGES_REQUESTED', as: 'NONE' }] }),
    ghPr(343),
  ])
}
const svgAlts = (all: Drawn[]) => all.filter(n => n.type === 'Svg').map(n => String(n.props.alt))

test('GRIM-415 C56: on Desktop a card with several pull requests draws one chip, and its press lists each with its mark', async ($, on) => {
  const w = await namedPane(on, $, [card('alpha', { status: 'working', prs: [{ pr: '341' }, { pr: '342' }, { pr: '343' }] })], REVIEWED)
  const m = await mountOn($, 'desktop')
  let all = await nodes(m)
  expect(svgAlts(all)).toContain('3 pull requests, 1 approved by you, 1 changes asked')
  expect(pillKeys(all)).toEqual([])
  await m.press({ key: 'prs-0-alpha' })
  all = await nodes(m)
  expect(pillKeys(all)).toEqual(['pill-0-alpha-0', 'pill-0-alpha-1', 'pill-0-alpha-2'])
  expect(svgAlts(all)).toEqual(expect.arrayContaining(['#341, open, approved by you', '#342, open, changes asked', '#343, open']))
  expect(texts(all, 'approved by you · Title 341').length).toBe(1)
  expect(texts(all, 'no review · Title 343').length).toBe(1)
  await m.press({ key: 'pill-0-alpha-2' })
  expect(pageOpens(w)).toEqual([['explorer.exe', 'https://github.com/o/r/pull/343']])
  expect(pillKeys(await nodes(m))).toEqual([])
  await m.press({ key: 'prs-0-alpha' })
  await m.press({ key: 'prs-0-alpha' })
  expect(pillKeys(await nodes(m))).toEqual([])
})

test('GRIM-415 C56: in the terminal a card with several pull requests says them in words, each mark counted', async ($, on) => {
  await namedPane(on, $, [card('alpha', { status: 'working', prs: [{ pr: '341' }, { pr: '342' }, { pr: '343' }] })], w => {
    w.ghOut = JSON.stringify([
      ghPr(341, { reviews: [{ s: 'APPROVED', as: 'MEMBER' }] }),
      ghPr(342, { reviews: [{ s: 'COMMENTED', as: 'NONE' }] }),
      ghPr(343, { reviews: [{ s: 'APPROVED', as: 'OWNER' }] }),
    ])
  })
  expect(await textOf(await mountOn($, 'terminal'))).toContain('3 PRs · 1 approved by you · 1 approved · 1 commented')
})

test('GRIM-415 C57: a card with one pull request keeps its pill, with the review mark beside the number', async ($, on) => {
  await namedPane(on, $, [card('alpha', { status: 'working', pr: '341' })], REVIEWED)
  const m = await mountOn($, 'desktop')
  expect(svgAlts(await nodes(m))).toContain('#341, open, approved by you')
  expect(pillKeys(await nodes(m))).toEqual(['pill-0-alpha'])
  expect(await textOf(await mountOn($, 'terminal'))).toContain('#341 ✔')
})

test('GRIM-415 C58: the Pull requests tab marks each row with its review', async ($, on) => {
  await namedPane(on, $, [card('alpha', { status: 'working', prs: [{ pr: '341' }, { pr: '342' }, { pr: '343' }] })], REVIEWED)
  const m = await mountOn($, 'desktop')
  await m.press({ key: 'view-prs' })
  expect(svgAlts(await nodes(m))).toEqual(expect.arrayContaining(['#341, open, approved by you', '#342, open, changes asked', '#343, open']))
  const t = await mountOn($, 'terminal')
  await t.press({ key: 'view-prs' })
  const text = await textOf(t)
  expect(text).toContain('#341 ✔')
  expect(text).toContain('#342 ±')
})

test('GRIM-415 C59: on the Pull requests tab a stack is one entry, its layers listed from the top down, each pill opening its own', async ($, on) => {
  const w = await namedPane(on, $, [card('alpha', { status: 'working', prs: [{ pr: '341' }, { pr: '342' }, { pr: '343' }] })], w => {
    w.ghOut = JSON.stringify([
      ghPr(341, { base: 'main', head: 'one' }),
      ghPr(342, { base: 'one', head: 'two', reviews: [{ s: 'APPROVED', as: 'OWNER' }] }),
      ghPr(343, { base: 'two', head: 'three' }),
    ])
  })
  const m = await mountOn($, 'desktop')
  await m.press({ key: 'view-prs' })
  const all = await nodes(m)
  expect(texts(all, 'Stack of 3').length).toBe(1)
  expect((await textOf(m)).includes('Pull requests 3')).toBe(true)
  expect(texts(all, 'o/r · alpha · now').length).toBe(1)
  expect(texts(all, 'Title 343').length).toBe(1)
  expect(pillKeys(all)).toEqual(['pill-0-alpha-2', 'pill-0-alpha-1', 'pill-0-alpha-0'])
  expect(svgAlts(all)).toContain('#342, open, approved by you')
  await m.press({ key: 'pill-0-alpha-0' })
  expect(pageOpens(w)).toEqual([['explorer.exe', 'https://github.com/o/r/pull/341']])
  const t = await mountOn($, 'terminal')
  await t.press({ key: 'view-prs' })
  const text = await textOf(t)
  expect(text).toContain('Stack of 3')
  expect(text.indexOf('#343')).toBeLessThan(text.indexOf('#342 ✔'))
  expect(text.indexOf('#342 ✔')).toBeLessThan(text.indexOf('#341'))
})

test('no run goes when no shown pull request is open', async ($, on) => {
  const { w, seen } = await watchWorld(on, $, w => {
    w.ghOut = JSON.stringify([ghPr(341, { state: 'CLOSED' }), ghPr(342)])
    w.ghOutBy['other/proj'] = JSON.stringify([otherPr(7, { state: 'MERGED' })])
  })
  await w.clock.advance(240000)
  expect(w.watchCalls).toEqual([])
  expect(prNotes(seen)).toEqual([])
})

test('a dropped or rejected note is handed over again at the next read, then no more', async ($, on) => {
  const answers = [() => ({ drop: 'busy' }), () => { throw new Error('no') }]
  const { w, seen } = await watchWorld(on, $, w => { w.watchOut[''] = JSON.stringify([watchedPr(341)]) }, e => (PR_NOTE.test(String(e.text)) ? answers.shift()?.() : undefined) ?? { text: e.text })
  await w.clock.advance(60000)
  await w.clock.advance(60000)
  expect(prNotes(seen).length).toBe(3)
  await w.clock.advance(120000)
  expect(prNotes(seen).length).toBe(3)
})

for (const [label, setup, recover, who] of [
  ['the run', (w: World) => { w.watchExit = 1 }, (w: World) => { w.watchExit = 0 }, 'alpha, beta'],
  ['the host check', (w: World) => { w.env = {} }, (w: World) => { macos(w) }, 'alpha, beta'],
  ["a base answer for another repository's pull request", (w: World) => { w.watchOut[''] = JSON.stringify([watchedPr(341, 'evil/x')]) }, (w: World) => { delete w.watchOut[''] }, 'alpha'],
  ['an entry of another shape for an open pull request', (w: World) => { w.watchOut[''] = w.watchOneBy['341'] = JSON.stringify([watchedPr(341, 'o/r', { headRefOid: 5 })]) }, (w: World) => { delete w.watchOut[''] }, 'alpha'],
] as const) {
  test(`${label} failing three reads in a row is told once, and again after a recovery and three more`, async ($, on) => {
    const { w, seen } = await watchWorld(on, $, setup)
    const DOWN = `Brigade (plugin note): pull requests can't be read for ${who}. Keep a timer, ${PR_SAYS}`
    await w.clock.advance(60000)
    expect(prNotes(seen)).toEqual([])
    await w.clock.advance(60000)
    expect(prNotes(seen).map(e => e.text)).toEqual([DOWN])
    await w.clock.advance(180000)
    expect(prNotes(seen).length).toBe(1)
    recover(w)
    await w.clock.advance(60000)
    w.probes = {}
    setup(w)
    await w.clock.advance(180000)
    expect(prNotes(seen).map(e => e.text)).toEqual([DOWN, DOWN])
  })
}

test('a pane closed during the run gives no note', async ($, on) => {
  const { w, seen } = await watchWorld(on, $, w => {
    w.watchOut[''] = JSON.stringify([watchedPr(341)])
    w.holdWatch = true
  })
  expect(w.watchCalls.length).toBe(1)
  w.open = false
  await w.clock.advance(5000)
  w.holdWatch = false
  w.releaseWatch()
  await w.clock.settle()
  expect(w.watchCalls.length).toBe(1)
  expect(prNotes(seen)).toEqual([])
})

// GRIM-403: a reminder that only a target branch moved is routine. It wakes no idle lead until 15 minutes pass, and goes
// with a prompt that wakes it before.
const MOVE_NOTE = `Brigade (plugin note): the target branch moved for alpha PR 341 (green, behind). A reminder, ${PR_SAYS}`
async function movedWorld(on: On, $: any) {
  const { w, seen } = await watchWorld(on, $, w => { w.watchOut[''] = JSON.stringify([watchedPr(341, 'o/r', { mergeStateStatus: 'BLOCKED' })]) })
  w.watchOut[''] = JSON.stringify([watchedPr(341, 'o/r', { mergeStateStatus: 'BEHIND', tip: '2'.repeat(40) })])
  await w.clock.advance(120000)
  return { w, seen }
}

test('GRIM-403: a reminder that a target branch moved wakes no idle lead, and wakes it after 15 minutes', async ($, on) => {
  const { w, seen } = await movedWorld(on, $)
  expect(prNotes(seen)).toEqual([])
  // The reminder goes a read or two after the move; 15 minutes on from it, it wakes the lead.
  await w.clock.advance(QUIET_MAX_MS - 60000)
  expect(prNotes(seen)).toEqual([])
  await w.clock.advance(240000)
  expect(prNotes(seen).map(e => e.text)).toEqual([MOVE_NOTE])
})

test('GRIM-403: a reminder that a target branch moved goes with the next prompt that wakes the lead', async ($, on) => {
  const { w, seen } = await movedWorld(on, $)
  expect(prNotes(seen)).toEqual([])
  w.watchOut[''] = JSON.stringify([watchedPr(341, 'o/r', { mergeStateStatus: 'DIRTY', mergeable: 'CONFLICTING', tip: '2'.repeat(40) })])
  await w.clock.advance(60000)
  expect(prNotes(seen).map(e => e.text)).toEqual([`${MOVE_NOTE}\n\nBrigade (plugin note): alpha PR 341 has a conflict. Act ${PR_SAYS}`])
})

const leadTurn = ($: any, over: object = {}) => ({
  start: () => $.turn.start({ text: 'go on', turnId: 'lead-1', ...over }),
  end: () => $.turn.complete({ answer: 'done', durationMs: 5, isAborted: false, turnId: 'lead-1', reason: 'answer', ...over }),
})

test("no note while the lead's turn runs; after it a fresh pass notes what still stands, and nothing of a pull request merged meanwhile", async ($, on) => {
  const { w, seen } = await watchWorld(on, $, () => {})
  const turn = leadTurn($)
  await turn.start()
  // A helper that ends does not end the lead's own turn.
  await leadTurn($, { agentId: 'helper', turnId: 'sub-1' }).end()
  w.watchOut[''] = JSON.stringify([watchedPr(341)])
  w.watchOut['other/proj'] = JSON.stringify([watchedPr(7, 'other/proj')])
  await w.clock.advance(180000)
  expect(w.watchCalls.length).toBe(8)
  expect(prNotes(seen)).toEqual([])
  w.ghOut = JSON.stringify([ghPr(341, { state: 'MERGED' })])
  w.watchOut[''] = '[]'
  await turn.end()
  await w.clock.settle()
  expect(prNotes(seen)).toEqual([])
  await w.clock.advance(60000)
  expect(prNotes(seen).map(e => e.text)).toEqual([`Brigade (plugin note): beta PR 7 is ready to merge. Act ${PR_SAYS}`])
})

test('a pass that a turn of the lead ran in gives no note, though the turn is over, and the next pass does', async ($, on) => {
  const { w, seen } = await watchWorld(on, $, w => {
    w.watchOut[''] = JSON.stringify([watchedPr(341)])
    w.holdWatch = true
  })
  const turn = leadTurn($)
  await turn.start()
  await turn.end()
  w.holdWatch = false
  w.releaseWatch()
  await w.clock.settle()
  expect(prNotes(seen)).toEqual([])
  await w.clock.advance(60000)
  expect(prNotes(seen).length).toBe(1)
})

test("a pass that began in the lead's turn gives no note, and a subagent's turn holds none", async ($, on) => {
  const { w, seen } = await watchWorld(on, $, () => {})
  const turn = leadTurn($)
  await turn.start()
  w.watchOut[''] = JSON.stringify([watchedPr(341)])
  w.holdWatch = true
  await w.clock.advance(60000)
  await turn.end()
  w.holdWatch = false
  w.releaseWatch()
  await w.clock.settle()
  expect(prNotes(seen)).toEqual([])
  await leadTurn($, { agentId: 'helper', turnId: 'sub-1' }).start()
  await w.clock.advance(60000)
  expect(prNotes(seen).length).toBe(1)
})

// --- the quiet-member watch (brigade-panel C13) --------------------------------------
//
// The rules are held in tests/brigade-quiet.test.mts; these drive the wiring:
// the lead's send, a peer's report and the poll's submit.

const QUIET = /^Brigade \(plugin note\): .* stopped with no report/
const quietNotes = (seen: any[]) => seen.filter(e => QUIET.test(String(e.text)))
const Q_ID = '22222222-3333-4444-5555-666666666666'
// A Desktop member, as the engine's session file and its wrapper name one
// (observed on Claude Code 2.1.332).
const Q_HOST = 'local_0a1b2c3d-4e5f-6789-abcd-ef0123456789'
async function quietWorld(on: On, $: any, answer?: (e: any) => unknown, over: Record<string, unknown> = {}) {
  const w = sendingWorld(on)
  const seen = submits(on, answer)
  on('session.receive', (_: any, e: any) => e)
  await start($)
  await brigade($)
  await call($, roster(card('build-q', { desktopId: Q_HOST, ...over })))
  liveRows(w, [{ name: 'build-q', status: 'busy', sessionId: Q_ID, hostSessionId: Q_HOST }])
  await w.clock.advance(10000)
  return { w, seen }
}
const goIdle = (w: World) => liveRows(w, [{ name: 'build-q', status: 'idle', sessionId: Q_ID, hostSessionId: Q_HOST, statusUpdatedAt: w.clock.now() }])
const reportFrom = (session: string, name: string) =>
  `<cross-session-message from="uds:\\\\.\\pipe\\LOCAL\\cc-msg-0123" from-session="${session}" from-name="${name}" from-mode="prompting">\ndone\n</cross-session-message>`

// The sitting note (GRIM-556): the rules are held in tests/brigade-sitting.test.mts.
const SITTING = /^Brigade \(plugin note\): .* sat idle 20 minutes/
const sittingNotes = (seen: any[]) => seen.filter(e => SITTING.test(String(e.text)))

test('GRIM-556 C126: a member that reported and then sat idle 20 minutes hands the lead one waking note, once in the spell', async ($, on) => {
  const { w, seen } = await quietWorld(on, $)
  await sendTo($, { to: 'build-q', message: 'go on' })
  await $.session.receive({ origin: { kind: 'peer' }, text: reportFrom(Q_HOST, 'someone') })
  // The member works a while after the send, then goes idle.
  await w.clock.advance(10000)
  goIdle(w)
  await w.clock.advance(19 * 60000)
  expect(sittingNotes(seen)).toEqual([])
  await w.clock.advance(70000)
  expect(sittingNotes(seen).map(e => e.text)).toEqual([
    'Brigade (plugin note): build-q has sat idle 20 minutes since its last turn. Give it its next item, or stop it, as head-chef\'s "Sending and idle notices" says.',
  ])
  expect(quietNotes(seen)).toEqual([])
  await w.clock.advance(40 * 60000)
  expect(sittingNotes(seen).length).toBe(1)
})

test('GRIM-645: a member that goes idle with no report brings one note, at 20 minutes', async ($, on) => {
  const { w, seen } = await quietWorld(on, $)
  await sendTo($, { to: 'build-q', message: 'go on' })
  await w.clock.advance(10000)
  goIdle(w)
  await w.clock.advance(19 * 60000)
  expect(seen.filter(e => String(e.text).includes('build-q'))).toEqual([])
  await w.clock.advance(2 * 60000)
  expect(sittingNotes(seen).length).toBe(1)
  await w.clock.advance(40 * 60000)
  expect(seen.filter(e => String(e.text).includes('build-q')).length).toBe(1)
})

test("a peer's report after the lead's message stops the note, and a subagent's send records nothing", async ($, on) => {
  const { w, seen } = await quietWorld(on, $)
  await sendTo($, { to: 'build-q', message: 'go on' })
  await $.session.receive({ origin: { kind: 'peer' }, text: reportFrom(Q_HOST, 'someone') })
  // A subagent's send moves no window, so the report still counts.
  await sendTo($, { to: 'build-q', message: 'again', agentId: 'a1' })
  liveRows(w, [])
  await w.clock.advance(300000)
  expect(quietNotes(seen)).toEqual([])
  // The member is back, and the lead's own next send opens a new window.
  goIdle(w)
  await w.clock.advance(10000)
  await sendTo($, { to: 'build-q', message: 'one more' })
  liveRows(w, [])
  await w.clock.advance(300000)
  expect(quietNotes(seen).length).toBe(1)
})

test("a delivered message by the service's send opens a new quiet window, as the lead's own send does", async ($, on) => {
  const id = '0123456789abcdef'.repeat(2)
  on('tool.call', { tool: 'mcp__plugin_grimoire_brigade__send' }, () => ({ result: 'delivered' }) as any)
  const { w, seen } = await quietWorld(on, $, undefined, { bgId: id })
  await sendTo($, { to: 'build-q', message: 'go on' })
  await $.session.receive({ origin: { kind: 'peer' }, text: reportFrom(Q_HOST, 'someone') })
  liveRows(w, [])
  await w.clock.advance(300000)
  expect(quietNotes(seen)).toEqual([])
  await $.tool.call({ tool: 'mcp__plugin_grimoire_brigade__send', member: id, message: 'one more' })
  await w.clock.advance(300000)
  expect(quietNotes(seen).length).toBe(1)
})

test('a read that is not complete counts no session as gone, and notes nothing', async ($, on) => {
  const { w, seen } = await quietWorld(on, $)
  await sendTo($, { to: 'build-q', message: 'go on' })
  // The member's file is gone and another fails its check: the read is not complete.
  liveRows(w, [])
  w.put(`${SESSIONS}${SEP}999.json`, { type: 'file', data: { text: 'not json' } })
  await w.clock.advance(300000)
  expect(quietNotes(seen)).toEqual([])
})

test('a rejected submit releases its cards, and the note goes again after the gap', async ($, on) => {
  let rejects = 1
  const { w, seen } = await quietWorld(on, $, e => {
    if (QUIET.test(String(e.text)) && rejects-- > 0) throw new Error('refused')
    return { text: e.text }
  })
  await sendTo($, { to: 'build-q', message: 'go on' })
  liveRows(w, [])
  await w.clock.advance(130000)
  expect(quietNotes(seen).length).toBe(1)
  await w.clock.advance(70000)
  expect(quietNotes(seen).length).toBe(2)
  await w.clock.advance(300000)
  expect(quietNotes(seen).length).toBe(2)
})

test('a dropped note is not marked, and goes again after the gap', async ($, on) => {
  let drops = 1
  const { w, seen } = await quietWorld(on, $, e => (QUIET.test(String(e.text)) && drops-- > 0 ? { drop: 'busy' } : { text: e.text }))
  await sendTo($, { to: 'build-q', message: 'go on' })
  liveRows(w, [])
  await w.clock.advance(130000)
  expect(quietNotes(seen).length).toBe(1)
  await w.clock.advance(70000)
  expect(quietNotes(seen).length).toBe(2)
  await w.clock.advance(300000)
  expect(quietNotes(seen).length).toBe(2)
})

test('a member whose session file vanishes is noted once', async ($, on) => {
  const { w, seen } = await quietWorld(on, $)
  await sendTo($, { to: 'build-q', message: 'go on' })
  liveRows(w, [])
  await w.clock.advance(140000)
  expect(quietNotes(seen).map(e => e.text)).toEqual([
    'Brigade (plugin note): build-q stopped with no report since your last message. Find out why, as head-chef\'s "Sending and idle notices" says.',
  ])
  expect(quietNotes(seen)[0].origin).toEqual({ kind: 'plugin', name: 'grimoire' })
  await w.clock.advance(300000)
  expect(quietNotes(seen).length).toBe(1)
})

test("the poll hands the check the service's records: a carded Codex member and one with no card are noted when their runs end", async ($, on) => {
  const w = sendingWorld(on)
  const seen = submits(on)
  w.dirs(SERVICE_RECORDS)
  putRecord(w, 1, { name: 'cx-carded', harness: 'codex', state: 'working', stateAt: w.clock.now() })
  putRecord(w, 2, { name: 'cx-alone', harness: 'antigravity', state: 'working', stateAt: w.clock.now() })
  await start($)
  await brigade($)
  await call($, roster(card('cx-carded')))
  liveRows(w, [])
  await w.clock.advance(10000)
  const endedAt = w.clock.now()
  putRecord(w, 1, { name: 'cx-carded', harness: 'codex', state: 'failed', stateAt: endedAt })
  putRecord(w, 2, { name: 'cx-alone', harness: 'antigravity', state: 'done', stateAt: endedAt })
  await w.clock.advance(110000)
  expect(quietNotes(seen)).toEqual([])
  await w.clock.advance(20000)
  expect(quietNotes(seen).map(e => e.text)).toEqual([
    'Brigade (plugin note): cx-carded (member 00000000000000000000000000000001), cx-alone (member 00000000000000000000000000000002) stopped with no report since your last message. Find out why, as head-chef\'s "Sending and idle notices" says. For a member the Brigade service runs, first read what it wrote, with the service\'s `read`.',
  ])
  await w.clock.advance(300000)
  expect(quietNotes(seen).length).toBe(1)
})

// --- brigade-service C29: Waiting on you by the pane's key ---------------------------------
async function waitPane(on: On, $: any, surface: 'terminal' | 'desktop', over: Parameters<typeof keyService>[1] = {}, setup: (w: World) => void = () => {}) {
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.put(FILE, { type: 'file', data: { text: JSON.stringify(SEEDED) } })
    setup(w)
  })
  const s = keyService(w, over)
  // The session starts, with the transcript that names the config folder, and the mod loads: it asks for its key.
  await start($)
  await $.session.start({ cwd: 'C:\\work' })
  await brigade($)
  await w.clock.settle()
  setMounted(await $.ui.mount({ plugin: 'grimoire', surface, component: 'Pane', requestId: 'brigade', props: PANE_PROPS }))
  await w.clock.advance(3000)
  await w.clock.settle()
  return { w, s }
}

for (const surface of ['terminal', 'desktop'] as const) {
  test(`${surface}: Waiting on you draws a request with no input before Show input, then every character of it, and Allow at once`, async ($, on) => {
    const { w, s } = await waitPane(on, $, surface)
    // The key was asked for once, as the mod loaded, with the mod's own config folder.
    expect(w.paneCalls[0]).toEqual({ key: true })
    let text = await textOf(mounted)
    // The request and the roster's one open to-do.
    expect(text).toContain('Waiting on you 2')
    expect(text).toContain('worker · Run the build')
    expect(text).toContain('execute · 3 lines · waiting')
    expect(text).not.toContain('rm -rf')
    expect(text).not.toContain('LLLL')
    expect(text).toContain('Show the input to allow it.')
    expect(await mounted.find({ key: `wait-allow-${WAIT_ID}` })).toBeUndefined()
    await press($, `wait-show-${WAIT_ID}`)
    text = await textOf(mounted)
    expect(text).toContain(LONG_LINE)
    expect(text).toContain('rm -rf build\\u{D}')
    expect(text).toContain('echo \\u{1B}[31mred\\u{1B}[0m \\u{202E}txt.exe')
    for (const raw of ['\r', '\u001b', '‮']) expect(text.includes(raw)).toBe(false)
    expect(text).toContain('4 hidden characters')
    // Text typed to look like an escape is drawn so it cannot pass for one: its backslash is an escape itself.
    expect(text).toContain('txt.exe \\u{5C}u{202E}')
    // Allow is there as soon as the input is drawn: no time to read it first.
    expect(await mounted.find({ key: `wait-allow-${WAIT_ID}` })).toBeDefined()
    await press($, `wait-allow-${WAIT_ID}`)
    await w.clock.settle()
    // The press carries the nonce and an HMAC under the key of the input drawn, never the key.
    expect(s.presses).toEqual([{ id: WAIT_ID, decision: 'allow', nonce: s.nonces[0], mac: hmacSha256Hex(keyOf(PANE_KEY) as Uint8Array, `${s.nonces[0]}\n${sha256Hex(WAIT_INPUT)}\nallow`) }])
    expect(JSON.stringify(w.paneCalls).includes(PANE_KEY)).toBe(false)
    expect(await textOf(mounted)).toContain('Allowed request 0123456789abcdef of worker, once.')
  })
}

test('a pane the service refused a key draws no Allow and says why, shows no input, and its Deny counts for nothing', async ($, on) => {
  const { w, s } = await waitPane(on, $, 'desktop', { keyAsks: 1 })
  // Asked once, refused, and never asked again on this load.
  expect(w.paneCalls.filter(c => c.key === true).length).toBe(1)
  await press($, `wait-show-${WAIT_ID}`)
  await w.clock.advance(600)
  await w.clock.settle()
  const text = await textOf(mounted)
  expect(text).not.toContain('LLLL')
  expect(text).toContain('Allow and Show input are off in this pane: the Brigade service gives one key per session')
  expect(w.paneCalls.some(c => c.show !== undefined)).toBe(false)
  expect(await mounted.find({ key: `wait-allow-${WAIT_ID}` })).toBeUndefined()
  await press($, `wait-deny-${WAIT_ID}`)
  await w.clock.settle()
  expect(s.presses).toEqual([])
  expect(await textOf(mounted)).toContain('this pane holds no key')
})

test('GRIM-224: an entry reads as timed out or passed, and one whose title was not kept says so, with Leave', async ($, on) => {
  await waitPane(on, $, 'desktop', { item: { is: 'entry', why: 'timed out', title: '', isKept: false } })
  const text = await textOf(mounted)
  expect(text).toContain('Timed out: worker · its title was not kept when the Brigade service started again')
  expect(text).toContain('execute · 3 lines · nobody answered in time, denied')
  expect(await mounted.find({ key: `wait-leave-${WAIT_ID}` })).toBeDefined()
})

test('GRIM-224: an entry the lead passed reads as passed to you, with its title', async ($, on) => {
  await waitPane(on, $, 'desktop', { item: { is: 'entry', why: 'passed' } })
  expect(await textOf(mounted)).toContain('Passed to you: worker · Run the build')
})

// brigade-service C152: the service's own input for a request to rejoin is its facts, which the press signs.
const REJOIN = { is: 'rejoin', kind: '', title: '', lines: 0, app: 'Co\u202Edex', conversation: false, inWorktree: true }
for (const [act, button] of [['allow', 'Admit'], ['refuse', 'Refuse']] as const) {
  test(`brigade-service C152: a request to rejoin shows its unverified facts, and ${button} signs one press with no Show input first`, async ($, on) => {
    const { w, s } = await waitPane(on, $, 'desktop', { item: REJOIN, more: [{ ...REJOIN, id: '1'.repeat(32) }, { ...REJOIN, id: '2'.repeat(32), member: 'e'.repeat(32) }] })
    const text = await textOf(mounted)
    expect(text).toContain('A session asks to rejoin as worker')
    expect(text).toContain(`Request ${WAIT_ID.slice(0, 8)} · App`)
    expect(text).toContain('One other session asks under this name. If you admit this one, the other is refused.')
    expect(text).toContain("App: Co\\u{202E}dex · its app gave no chat id · in the member's worktree")
    expect(text).toContain('Unverified: any program on this computer can ask under this name')
    expect(text).toContain(button)
    expect(await mounted.find({ key: `wait-show-${WAIT_ID}` })).toBeUndefined()
    await press($, `wait-${act}-${WAIT_ID}`)
    await w.clock.settle()
    expect(s.presses).toEqual([{ id: WAIT_ID, decision: act, nonce: s.nonces[0], mac: hmacSha256Hex(keyOf(PANE_KEY) as Uint8Array, `${s.nonces[0]}\n${sha256Hex(WAIT_INPUT)}\n${act}`) }])
  })
}

test('brigade-service C152: a pane with no key offers neither Admit nor Refuse, and says why', async ($, on) => {
  await waitPane(on, $, 'desktop', { keyAsks: 1, item: REJOIN })
  expect(await textOf(mounted)).toContain('Admit and Refuse are off in this pane: the Brigade service gives one key per session')
  for (const act of ['allow', 'refuse']) expect(await mounted.find({ key: `wait-${act}-${WAIT_ID}` })).toBeUndefined()
})

test('once the service started again and holds no key for the pane, Allow and Show input go, and say why', async ($, on) => {
  const { w, s } = await waitPane(on, $, 'desktop')
  await press($, `wait-show-${WAIT_ID}`)
  await w.clock.advance(600)
  await w.clock.settle()
  await textOf(mounted)
  expect(await mounted.find({ key: `wait-allow-${WAIT_ID}` })).toBeDefined()
  // The shim's new connection: the service holds no key for it, and gives none.
  s.hasKey = false
  await w.clock.advance(3000)
  await w.clock.settle()
  const text = await textOf(mounted)
  expect(text).not.toContain('LLLL')
  expect(text).toContain('Allow and Show input are off in this pane: its key no longer counts')
  expect(await mounted.find({ key: `wait-allow-${WAIT_ID}` })).toBeUndefined()
  // The mod asks once at once, so no model has a new connection's key unraced; this one is refused.
  expect(w.paneCalls.filter(c => c.key === true).length).toBe(2)
  await w.clock.advance(6000)
  await w.clock.settle()
  expect(w.paneCalls.filter(c => c.key === true).length).toBe(2)
})

test('a pane whose connection is new and holds no key asks at once, and goes on with the new key', async ($, on) => {
  const { w, s } = await waitPane(on, $, 'desktop')
  // As after the shim itself started again: the service holds no key, and gives one on the first ask.
  s.hasKey = false
  s.keyAsks = 0
  await w.clock.advance(3000)
  await w.clock.settle()
  expect(w.paneCalls.filter(c => c.key === true).length).toBe(2)
  await press($, `wait-show-${WAIT_ID}`)
  await w.clock.advance(600)
  await w.clock.settle()
  await textOf(mounted)
  expect(await mounted.find({ key: `wait-allow-${WAIT_ID}` })).toBeDefined()
  expect(s.views.length).toBe(1)
})

test('after a restart the pane renews its key with a proof its old key gives, never sending the secret, and Show input and Allow come back', async ($, on) => {
  const { w, s } = await waitPane(on, $, 'desktop')
  // The service started again: no key here, and a nonce for a renewal.
  s.hasKey = false
  s.renewNonce = RENEW_NONCE
  await w.clock.advance(3000)
  await w.clock.settle()
  expect(s.renewals.length).toBe(1)
  expect(s.key).toBe(RENEWED_KEY)
  const sent = JSON.stringify(w.paneCalls)
  expect(sent.includes(renewSecretOf(keyOf(PANE_KEY) as Uint8Array))).toBe(false)
  expect(sent.includes(PANE_KEY)).toBe(false)
  await press($, `wait-show-${WAIT_ID}`)
  await w.clock.advance(600)
  await w.clock.settle()
  expect(await textOf(mounted)).not.toContain('its key no longer counts')
  expect(await mounted.find({ key: `wait-allow-${WAIT_ID}` })).toBeDefined()
  expect(s.views.length).toBe(1)
})

test('a renewal that never reached the service keeps the old key, and the next poll renews', async ($, on) => {
  const { w, s } = await waitPane(on, $, 'desktop')
  s.hasKey = false
  s.renewNonce = RENEW_NONCE
  s.unreached = 1
  await w.clock.advance(3000)
  await w.clock.settle()
  expect(s.renewals.length).toBe(0)
  await w.clock.advance(3000)
  await w.clock.settle()
  expect(s.renewals.length).toBe(1)
  expect(s.key).toBe(RENEWED_KEY)
})

test('a second restart renews under the next secret, which the pane works out as the shim does', async ($, on) => {
  const { w, s } = await waitPane(on, $, 'desktop')
  for (const [nonce, key] of [[RENEW_NONCE, RENEWED_KEY], ['c'.repeat(32), RENEWED_AGAIN]] as const) {
    s.hasKey = false
    s.renewNonce = nonce
    await w.clock.advance(3000)
    await w.clock.settle()
    expect(s.key).toBe(key)
  }
  expect(s.renewals.length).toBe(2)
  await press($, `wait-show-${WAIT_ID}`)
  await w.clock.advance(600)
  await w.clock.settle()
  expect(await mounted.find({ key: `wait-allow-${WAIT_ID}` })).toBeDefined()
})

// --- GRIM-523: a plugin reload keeps the pane's key ------------------------------------------------
//
// A reload is a second session.start in the same module, which starts the key's memory over as a fresh module would:
// without the key the mod kept in its session state, the reload's ask would be a second one, and contested.

test('GRIM-523 C1: after a reload the pane asks for no second key, and Show input and Allow still count', async ($, on) => {
  const { w, s } = await waitPane(on, $, 'desktop')
  await reloadMod($, w)
  await w.clock.advance(3000)
  await w.clock.settle()
  expect(w.paneCalls.filter(c => c.key === true).length).toBe(1)
  expect(await textOf(mounted)).not.toContain('Allow and Show input are off')
  await press($, `wait-show-${WAIT_ID}`)
  await w.clock.settle()
  await press($, `wait-allow-${WAIT_ID}`)
  await w.clock.settle()
  expect(s.presses.length).toBe(1)
})

// GRIM-561 C10, the reproduction of S2.3 kept as its regression test (it passes on main): the service starts again, the pane renews its key, then the plugin reloads.
for (let round = 1; round <= 3; round++) {
  test(`GRIM-561 C10, run ${round}: a reload after a restart of the service and a renewal keeps the key, and Allow counts`, async ($, on) => {
    const { w, s } = await waitPane(on, $, 'desktop')
    // Sequence 1: the service starts again; the pane renews its key on its next poll.
    Object.assign(s, { hasKey: false, renewNonce: RENEW_NONCE })
    await w.clock.advance(3000)
    await w.clock.settle()
    expect([s.renewals.length, s.key]).toEqual([1, RENEWED_KEY])
    // Sequence 2: /reload-plugins, on the same connection.
    await reloadMod($, w)
    await w.clock.advance(3000)
    await w.clock.settle()
    expect(keyAsksOf(w)).toBe(1)
    expect(await textOf(mounted)).not.toContain('is off in this pane')
    await press($, `wait-show-${WAIT_ID}`)
    await w.clock.settle()
    await press($, `wait-allow-${WAIT_ID}`)
    await w.clock.settle()
    // The press is signed under the renewed key, over the input drawn: the one the service now holds for the connection.
    expect(s.presses).toEqual([{ id: WAIT_ID, decision: 'allow', nonce: s.nonces[0], mac: hmacSha256Hex(keyOf(RENEWED_KEY) as Uint8Array, `${s.nonces[0]}\n${sha256Hex(WAIT_INPUT)}\nallow`) }])
  })
}

// --- GRIM-561 C11: where the pane holds no key, the step it names brings the key back in that state ---------------
//
// Contested and spent-renewal alike, an app restart starts a new shim, whose first connection gets a key; a chat whose copy
// is not the service's needs the plugin updated too. No step names `restart` with `confirm`.

const KEY_STEP = 'Restart Claude for a new key.'
const UPDATE_STEP = 'Restart Claude for a new key, and if it stays off, update the grimoire plugin and restart Claude again.'
const COPY_OLD = "This chat runs Brigade 0.324.0, older than the service's 0.325.0: restart Claude, and if this stays, update the grimoire plugin and restart Claude again."

/** The pane's text a minute on, when the mod has asked the service of its copy again. */
async function aMinuteOn(w: World) {
  await w.clock.advance(60000)
  await w.clock.settle()
  return textOf(mounted)
}

for (const [state, over] of [
  ['contested: another call asked for the first key', { keyAsks: 1 }],
  ['spent: the one renewal after a restart failed', {}],
] as const) {
  for (const isOld of [false, true]) {
    test(`GRIM-561 C11, ${state}, ${isOld ? "the chat's copy is not the service's" : 'one version'}: the pane names the step that brings the key back`, async ($, on) => {
      const { w, s } = await waitPane(on, $, 'desktop', over, w => (w.copy = isOld ? { said: COPY_OLD } : {}))
      if (state.startsWith('spent')) {
        // The service started again and offers a renewal, but the shim's secret is not the pane's: the one try is refused.
        Object.assign(s, { hasKey: false, renewNonce: RENEW_NONCE, secret: '0'.repeat(64) })
        await w.clock.advance(3000)
        await w.clock.settle()
        expect(s.renewals.length).toBe(1)
      }
      const text = await aMinuteOn(w)
      expect(text).toContain(isOld ? UPDATE_STEP : KEY_STEP)
      if (!isOld) expect(text).not.toContain('if it stays off')
      expect(text).not.toContain('confirm')
      expect(text).not.toContain('This session has to start again')
      expect(text).not.toContain('They come back when this session starts again')
    })
  }
}

for (const isOld of [false, true]) {
  test(`GRIM-561 C11: /brigade browser with no key names the step for ${isOld ? "a chat whose copy is not the service's" : 'one version'}`, async ($, on) => {
    const { w } = seatWorld(on, $)
    w.copy = isOld ? { said: COPY_OLD } : {}
    w.pane = asked => (asked.key === true ? 'Refused: this connection was given its key already.' : asked.waiting === true ? { hasKey: true, items: [] } : 'Refused: this connection holds no key.')
    await seatStart($, w)
    await w.clock.advance(60000)
    await w.clock.settle()
    expect((await typedBrowser($)).text).toBe(`No browser was opened: this session can't show itself in the panel, as the Brigade service gave its pane no key.\nNEXT: ${isOld ? UPDATE_STEP : KEY_STEP} Then try again.`)
  })

  test(`GRIM-561 C11: Decisions with no key names the step for ${isOld ? "a chat whose copy is not the service's" : 'one version'}`, async ($, on) => {
    const w = await decisionsPane(on, $, 'desktop', w => {
      w.pane = () => undefined
      w.copy = isOld ? { said: COPY_OLD } : {}
      seed(w, LOG, logText([kept(1, 100)]))
    })
    expect(await aMinuteOn(w)).toContain(`Decisions unavailable: the Brigade service gave this pane no key, or its key no longer counts. ${isOld ? UPDATE_STEP : KEY_STEP}`)
  })
}

const SEAT = '5e'.repeat(16)
const keyAsksOf = (w: World) => w.paneCalls.filter(c => c.key === true && c.renew === undefined).length
// A service that gives one key per connection, and a browser seat of the service's shape.
function seatWorld(on: On, $: any) {
  const w = world(on)
  const s = browserService(w, $)
  s.seat = SEAT
  s.opened = { said: BROWSER_OPENED, seat: SEAT }
  const given = w.pane as NonNullable<World['pane']>
  let keys = 0
  w.pane = (asked, config) => (asked.key === true && keys++ > 0 ? 'Refused: this connection was given its key already.' : given(asked, config))
  return { w, s }
}
// The session starts and the mod loads, as before a reload.
async function seatStart($: any, w: World) {
  await start($)
  await $.session.start({ cwd: 'C:\\work' })
  await w.clock.settle()
}

test('GRIM-523 C2 and C3: after a reload the panel opens in a browser with no word of a restart, and the seat goes on listening', async ($, on) => {
  const { w, s } = seatWorld(on, $)
  await seatStart($, w)
  expect((await typedBrowser($)).text).toBe(BROWSER_OPENED)
  await reloadMod($, w)
  const before = s.listens
  await w.clock.advance(2000)
  await w.clock.settle()
  // The service answers only the seat it gave: the reload listens on that one.
  expect(s.listens).toBeGreaterThan(before)
  expect((await typedBrowser($)).text).toBe(BROWSER_OPENED)
  expect(s.opens.at(-1)).toEqual({ open: { session: SID }, seat: SEAT })
  expect(keyAsksOf(w)).toBe(1)
  // The seat key, as the pane's key in C5, is in no row, toast or tool answer.
  expect(JSON.stringify([w.toasts, w.notes, (await readLevel($)).text]).includes(SEAT)).toBe(false)
})

test('GRIM-678 line 9: after a reload a session that only typed /brigade stops reading once its page is gone, and never leads', async ($, on) => {
  const { w, s } = seatWorld(on, $)
  w.dirs(BRIGADE)
  w.put(FILE, { type: 'file', data: { text: JSON.stringify(GOOD) } })
  await seatStart($, w)
  await typedLevel($, '')
  await reloadMod($, w)
  await w.clock.advance(10_000)
  await w.clock.settle()
  const open = readsOf(w, FILE)
  await w.clock.advance(10_000)
  await w.clock.settle()
  expect(readsOf(w, FILE)).toBeGreaterThan(open)
  s.isOver = true
  await w.clock.advance(20_000)
  await w.clock.settle()
  const gone = readsOf(w, FILE)
  await w.clock.advance(30_000)
  await w.clock.settle()
  expect(readsOf(w, FILE)).toBe(gone)
  expect(w.states.filter(([key]) => key === 'leading')).toEqual([])
})

// Each case: what changed on the connection, then the key asks and renewals the reload's start sends, and whether Show input opens.
for (const [kind, over, asks, renewals, shows] of [
  ['the connection holds no key and gives a new one', { hasKey: false, keyAsks: 0, key: RENEWED_KEY }, 2, 0, true],
  ['the service started again and offers a renewal', { hasKey: false, renewNonce: RENEW_NONCE }, 1, 1, true],
  // A second ask contests a connection whose key is another's.
  ['the connection holds another key', { tag: '0'.repeat(16) }, 2, 0, false],
] as const) {
  test(`GRIM-523 C4: a kept key is never used once ${kind}: the reload acts on it before the first prompt`, async ($, on) => {
    const { w, s } = await waitPane(on, $, 'desktop')
    Object.assign(s, over)
    await reloadMod($, w)
    expect([keyAsksOf(w), s.renewals.length]).toEqual([asks, renewals])
    await press($, `wait-show-${WAIT_ID}`)
    await w.clock.settle()
    // Show input signs with the key the connection holds now, or is off.
    expect(s.views.length).toBe(shows ? 1 : 0)
    if (!shows) expect(await textOf(mounted)).toContain('Allow and Show input are off in this pane: its key no longer counts')
  })
}

test('GRIM-523 C5: what a reload takes back is kept for the session alone, and in no answer, row or toast', async ($, on) => {
  const stored: any[] = []
  on('store.set', ((_$: any, e: any, next: any) => (stored.push(e), next(e))) as any)
  const { w } = await waitPane(on, $, 'desktop')
  await reloadMod($, w)
  await w.clock.advance(3000)
  await w.clock.settle()
  expect(w.states.some(([key]) => key === 'paneHold')).toBe(true)
  expect(w.lasting.filter(key => key === 'paneHold')).toEqual([])
  const secrets = [PANE_KEY, renewSecretOf(keyOf(PANE_KEY) as Uint8Array)]
  const seen = JSON.stringify([stored, w.toasts, w.notes, w.paneCalls, await textOf(mounted), (await readLevel($)).text])
  expect(secrets.filter(x => seen.includes(x))).toEqual([])
})

test('GRIM-523 C6: a kept value of the wrong shape is passed over and says nothing of itself, and the reload asks as today', async ($, on) => {
  const { w } = await waitPane(on, $, 'desktop', {}, w => {
    w.plant = (key, value) => (key === 'paneHold' ? { ...value, key: `${value.key}SECRET` } : value)
  })
  await reloadMod($, w)
  await w.clock.advance(3000)
  await w.clock.settle()
  // As with nothing kept: the reload's ask, refused, then the contest the next list starts.
  expect(keyAsksOf(w)).toBe(3)
  const text = await textOf(mounted)
  expect(text).toContain('is off in this pane')
  expect(JSON.stringify([w.toasts, w.notes, text]).includes('SECRET')).toBe(false)
})

test('GRIM-523 C6: a test copy, with a .git at its root, keeps nothing for a reload and takes nothing back', async ($, on) => {
  const root = decodeURIComponent(new URL('..', import.meta.url).pathname).replace(/^\/(?=[A-Za-z]:)/, '').replace(/\/$/, '').replaceAll('/', SEP)
  const { w } = await waitPane(on, $, 'desktop', {}, w => {
    w.dirs(root)
    w.put(`${root}${SEP}.git`, { type: 'file', data: { text: 'gitdir: elsewhere' } })
  })
  expect(keyAsksOf(w)).toBe(1)
  await reloadMod($, w)
  await w.clock.advance(3000)
  await w.clock.settle()
  expect(w.states.filter(([key]) => key === 'paneHold')).toEqual([])
  // As with nothing kept: the reload's ask, refused, then the contest the next list starts.
  expect(keyAsksOf(w)).toBe(3)
})

test('GRIM-523 C7: a load whose id is no longer the one kept asks for no key', async ($, on) => {
  const { w, s } = await waitPane(on, $, 'desktop')
  // A later load writes: from here on the id kept is another load's. A renewal is a write of this copy's.
  w.plant = (key, value) => (key === 'paneHold' ? { ...value, gen: 'f'.repeat(32) } : value)
  Object.assign(s, { hasKey: false, renewNonce: RENEW_NONCE })
  await w.clock.advance(3000)
  await w.clock.settle()
  expect(s.renewals.length).toBe(1)
  // The connection is new: the old copy asks nothing, and leaves the key to the load that holds it.
  Object.assign(s, { hasKey: false, keyAsks: 0 })
  await w.clock.advance(3000)
  await w.clock.settle()
  expect(keyAsksOf(w)).toBe(1)
})

test('GRIM-523 C7: a load whose id is no longer the one kept listens on no seat, so it fetches no press', async ($, on) => {
  const { w, s } = seatWorld(on, $)
  await seatStart($, w)
  expect((await typedBrowser($)).text).toBe(BROWSER_OPENED)
  await w.clock.advance(2000)
  await w.clock.settle()
  expect(s.listens).toBeGreaterThan(0)
  // A later load writes: from here on the id kept is another load's. A new seat is a write of this copy's.
  w.plant = (key, value) => (key === 'paneHold' ? { ...value, gen: 'f'.repeat(32) } : value)
  const next = '6f'.repeat(16)
  Object.assign(s, { seat: next, opened: { said: BROWSER_OPENED, seat: next } })
  expect((await typedBrowser($)).text).toBe(BROWSER_OPENED)
  const before = s.listens
  await w.clock.advance(3000)
  await w.clock.settle()
  expect(s.listens).toBe(before)
})

test('a pane whose key is not the one its connection holds asks once, which contests the connection, and says Allow is off', async ($, on) => {
  const { w, s } = await waitPane(on, $, 'desktop')
  // After a restart of the lead's shim a model asked first: the service lists the tag of another key.
  s.tag = '0'.repeat(16)
  await w.clock.advance(3000)
  await w.clock.settle()
  expect(w.paneCalls.filter(c => c.key === true && c.renew === undefined).length).toBe(2)
  expect(await textOf(mounted)).toContain('Allow and Show input are off in this pane: its key no longer counts')
})

test('a list that does not reach the service while the key is checked keeps the key, and the next poll renews it', async ($, on) => {
  const { w, s } = await waitPane(on, $, 'desktop')
  // Show input is refused for no key, and the list keyGone asks for then never reaches the service.
  s.hasKey = false
  s.lists = 1
  await press($, `wait-show-${WAIT_ID}`)
  await w.clock.settle()
  expect(w.paneCalls.filter(c => c.key === true).length).toBe(1)
  s.renewNonce = RENEW_NONCE
  await w.clock.advance(3000)
  await w.clock.settle()
  expect(s.renewals.length).toBe(1)
  expect(s.key).toBe(RENEWED_KEY)
})

test('GRIM-315: a poll of the list while the key is renewed leaves the renewal its nonce, so the first try after a restart gives the key', async ($, on) => {
  const { w, s } = await waitPane(on, $, 'desktop')
  s.hasKey = false
  // As the service does: each list gives a fresh nonce, and only the last one counts.
  const given = w.pane as NonNullable<World['pane']>
  let lists = 0
  let answerFirst = () => {}
  const held = new Promise<void>(done => (answerFirst = done))
  w.pane = async (asked, config) => {
    if (asked.waiting !== true) return given(asked, config)
    const n = ++lists
    s.renewNonce = String(n).padStart(32, '0')
    const answer = given(asked, config)
    // The answer to the renewal's own list takes a while, and the next poll comes meanwhile.
    if (n === 1) await held
    return answer
  }
  const shown = press($, `wait-show-${WAIT_ID}`)
  await w.clock.settle()
  expect(lists).toBe(1)
  await w.clock.advance(3000)
  await w.clock.settle()
  answerFirst()
  await shown
  await w.clock.settle()
  expect(s.renewals.length).toBe(1)
  expect(s.key).toBe(RENEWED_KEY)
  expect(await textOf(mounted)).not.toContain('its key no longer counts')
})

test('two refusals that find the key gone together renew once between them', async ($, on) => {
  const { w, s } = await waitPane(on, $, 'desktop')
  s.hasKey = false
  s.renewNonce = RENEW_NONCE
  // Two presses of Show input, each refused for no key, find the key gone together.
  await Promise.all([press($, `wait-show-${WAIT_ID}`), press($, `wait-show-${WAIT_ID}`)])
  await w.clock.settle()
  expect(s.renewals.length).toBe(1)
  expect(s.key).toBe(RENEWED_KEY)
  expect(w.paneCalls.filter(c => c.key === true && c.renew === undefined).length).toBe(1)
  expect(await textOf(mounted)).not.toContain('its key no longer counts')
})

test('a refused renewal leaves Allow off and says why, and the pane asks no more', async ($, on) => {
  const { w, s } = await waitPane(on, $, 'desktop')
  s.hasKey = false
  s.renewNonce = 'e'.repeat(32)
  // A nonce the service no longer holds: the renewal is refused.
  w.pane = (orig => (given: any, config: any) => (given.waiting === true ? { ...(orig(given, config) as object), renewNonce: 'f'.repeat(32) } : orig(given, config)))(w.pane as any)
  await w.clock.advance(3000)
  await w.clock.settle()
  expect(s.renewals.length).toBe(1)
  expect(await textOf(mounted)).toContain('Allow and Show input are off in this pane: its key no longer counts')
  await w.clock.advance(6000)
  await w.clock.settle()
  expect(s.renewals.length).toBe(1)
})

test('a pane with no key whose list says the connection has one asks once, which contests it', async ($, on) => {
  // Another call asked first, so the pane's own ask was refused.
  const { w, s } = await waitPane(on, $, 'desktop', { keyAsks: 1 })
  s.hasKey = true
  await w.clock.advance(3000)
  await w.clock.settle()
  const asks = () => w.paneCalls.filter(c => c.key === true && c.renew === undefined).length
  expect(asks()).toBe(2)
  await w.clock.advance(9000)
  await w.clock.settle()
  expect(asks()).toBe(2)
})

test('an input cut when held has no Allow, and a press on a pane not placed sends nothing', async ($, on) => {
  const { w, s } = await waitPane(on, $, 'desktop', { item: { isCut: true } })
  await press($, `wait-show-${WAIT_ID}`)
  await w.clock.advance(600)
  await w.clock.settle()
  expect(await textOf(mounted)).toContain('Too long to show whole')
  expect(await mounted.find({ key: `wait-allow-${WAIT_ID}` })).toBeUndefined()
  w.unplaced = true
  await press($, `wait-deny-${WAIT_ID}`)
  await w.clock.advance(5000)
  await w.clock.settle()
  expect(s.presses).toEqual([])
  w.unplaced = false
  await press($, `wait-deny-${WAIT_ID}`)
  await w.clock.settle()
  expect(s.presses.map(p => p.decision)).toEqual(['deny'])
})

test('Allow on a pane not placed sends nothing, and counts once the pane is placed', async ($, on) => {
  const { w, s } = await waitPane(on, $, 'desktop')
  await press($, `wait-show-${WAIT_ID}`)
  await w.clock.advance(600)
  await w.clock.settle()
  w.unplaced = true
  await press($, `wait-allow-${WAIT_ID}`)
  await w.clock.advance(5000)
  await w.clock.settle()
  expect(s.presses).toEqual([])
  w.unplaced = false
  await press($, `wait-allow-${WAIT_ID}`)
  await w.clock.settle()
  expect(s.presses.map(p => p.decision)).toEqual(['allow'])
})

// --- the timers (brigade-view-model C60) ------------------------------------------------

test('C60: the mod starts six timers: its roster, its sessions, the pull requests, the copy check, what waits on the owner, and the level', async ($, on) => {
  const w = await decisionsPane(on, $)
  // The level is watched above Manual alone.
  await press($, 'level-2')
  await w.clock.settle()
  expect([...w.everies].sort((a, b) => a - b)).toEqual([3000, 5000, 5000, 10000, 60000, 60000])
})

test('581 C1: set_roster keeps a list of pull requests with no session, and refuses a bad one by its rule', async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  const full = Array.from({ length: 20 }, (_, i) => ({ repo: 'example-org/api', pr: String(i + 1) }))
  expect((await call($, { cards: [], todos: [], prs: full })).ok).toBe(true)
  const prs = [{ repo: 'example-org/api', pr: '1179' }]
  const kept = await call($, { cards: [], todos: [], prs })
  expect(kept.text).toBe('Roster kept: 0 card(s), 0 to-do(s), 1 pull request(s) with no session.')
  const file = w.text(FILE)
  expect(JSON.parse(file ?? 'null').prs).toEqual(prs)
  for (const [bad, rule] of [
    [[{ repo: 'example-org/api' }], 'pr is not 1 to 7 digits'],
    [[{ pr: '1' }], 'repo is not a plain owner/name'],
    [[{ repo: 'example-org/api', pr: '1', title: 'x' }], 'has a field the roster does not use'],
    [[{ repo: 'no-slash', pr: '1' }], 'repo is not a plain owner/name'],
    [[{ repo: 'example-org/api', pr: 'x' }], 'pr is not 1 to 7 digits'],
    [[...prs, { repo: 'Example-Org/API', pr: '1179' }], 'repeats an earlier one'],
    [Array.from({ length: 21 }, (_, i) => ({ repo: 'example-org/api', pr: String(i + 1) })), 'leave out the ones your view shows merged or closed'],
  ] as const) {
    const r = await call($, { cards: [], todos: [], prs: bad })
    expect(r.ok).toBe(false)
    expect(r.text).toContain(rule)
    expect(w.text(FILE)).toBe(file)
  }
})

test('581 C2: a call with no prs, or an empty list, writes none and answers as before', async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  for (const input of [{ cards: [], todos: [] }, { cards: [], todos: [], prs: [] }]) {
    const r = await call($, input)
    expect(r.text).toBe('Roster kept: 0 card(s), 0 to-do(s).')
    expect(w.text(FILE)).toBe('{"cards":[],"todos":[]}')
  }
})

// GRIM-581: pull requests with no session, on a roster with no cards.
async function loosePane(on: On, $: any, roster: unknown, setup: (w: World) => void) {
  const seen = submits(on)
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.put(FILE, { type: 'file', data: { text: JSON.stringify(roster) } })
    setup(w)
  })
  on('session.receive', (_: any, e: any) => e)
  await start($)
  await brigade($)
  await w.clock.settle()
  return { w, seen }
}
const loose = (...numbers: number[]) => numbers.map(n => ({ repo: 'Other/Proj', pr: String(n) }))
const LOOSE_PR = (n: number, over: Record<string, unknown> = {}) => watchedPr(n, 'other/proj', over)
const PENDING = { mergeStateStatus: 'UNKNOWN' }
const review = (as: string) => ({ reviews: [{ id: `r-${as}`, state: as === 'OWNER' ? 'APPROVED' : 'COMMENTED', as, by: 'carol' }] })

test('581 C3: each event on a pull request with no session gives a note naming its repository and number', async ($, on) => {
  const { seen } = await loosePane(on, $, { cards: [], todos: [], prs: loose(1, 2, 3, 4, 5) }, w => {
    w.watchOut['other/proj'] = JSON.stringify([
      LOOSE_PR(1, { ...PENDING, checks: [{ n: 'check', w: 'check', at: '2026-12-03T17:58:46Z', s: 'FAILURE' }] }),
      LOOSE_PR(2, { mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' }),
      LOOSE_PR(3, { ...PENDING, ...review('OWNER') }),
      LOOSE_PR(4, { ...PENDING, ...review('MEMBER') }),
      LOOSE_PR(5),
    ])
  })
  const text = prNotes(seen).map(e => e.text).join('\n')
  for (const line of ['1 (no session) has failed checks', '2 (no session) has a conflict', "3 (no session) has an approval by the repository\'s owner", '4 (no session) has a new review', '5 (no session) is ready to merge']) {
    expect(text).toContain(`other/proj PR ${line}`)
  }
  expect(prNotes(seen).length).toBe(1)
})

test('581 C4: after three failed reads of its repository the note names the repository', async ($, on) => {
  const { w, seen } = await loosePane(on, $, { cards: [], todos: [], prs: loose(1) }, w => { w.watchExit = 1 })
  await w.clock.advance(180000)
  expect(prNotes(seen).map(e => e.text)).toEqual([`Brigade (plugin note): pull requests can't be read for other/proj. Keep a timer, ${PR_SAYS}`])
})

test("581 C7: a pull request a card also carries gives one note under the card's name, and its repository is read once a minute", async ($, on) => {
  const card1 = card('alpha', { status: 'working', pr: '7', repo: 'other/proj' })
  const { w, seen } = await loosePane(on, $, { cards: [card1], todos: [], prs: loose(7) }, w => {
    w.watchOut['other/proj'] = JSON.stringify([LOOSE_PR(7)])
  })
  const text = prNotes(seen).map(e => e.text).join('\n')
  expect(text).toContain('alpha PR 7 is ready to merge')
  expect(text).not.toContain('no session')
  const before = listRuns(w).length
  await w.clock.advance(60000)
  expect(listRuns(w).length - before).toBe(1)
})

test("581 C7: in the lead's own repository, a card that names none wins over the entry that names it", async ($, on) => {
  const prs = [341, 342].map(n => ({ repo: 'O/R', pr: String(n) }))
  const { w, seen } = await loosePane(on, $, { cards: [card('alpha', { pr: '341' })], todos: [], prs }, w => {
    w.watchOut[''] = JSON.stringify([watchedPr(341), watchedPr(342)])
  })
  const text = prNotes(seen).map(e => e.text).join('\n')
  expect(text).toContain('alpha PR 341 is ready to merge')
  expect(text).toContain('o/r PR 342 (no session) is ready to merge')
  expect(text).not.toContain('PR 341 (no session)')
  const before = listRuns(w).length
  await w.clock.advance(60000)
  expect(listRuns(w).length - before).toBe(1)
})

test("GRIM-646: a card that names no repository, whose member works in another one, opens there, gives no note of the lead's pull request of its number, and hides no entry of it", async ($, on) => {
  const { w, seen } = await loosePane(on, $, { cards: [], todos: [] }, w => {
    w.dirs(SERVICE_RECORDS)
    w.ghOut = JSON.stringify([ghPr(341), ghPr(342)])
    w.ghOutBy['other/proj'] = JSON.stringify([otherPr(342)])
    w.watchOut[''] = JSON.stringify([watchedPr(341), watchedPr(342)])
    w.watchOut['other/proj'] = JSON.stringify([watchedPr(342, 'other/proj', { mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' })])
  })
  putRecord(w, 1, { name: 'far', harness: 'codex', repository: 'other/proj', state: 'working', stateAt: w.clock.now() })
  w.lookSays = UNREACHED
  expect((await call($, { cards: [card('near', { pr: '341' }), card('far', { pr: '342' })], todos: [], prs: [{ repo: 'o/r', pr: '342' }] })).ok).toBe(true)
  await w.clock.advance(120000)
  // While the snapshot does not hold the card, nothing is told of its number.
  expect(prNotes(seen).filter(e => e.text.includes('far PR'))).toEqual([])
  w.lookSays = undefined
  await w.clock.advance(120000)
  const text = prNotes(seen).map(e => e.text).join('\n')
  expect(text).toContain('near PR 341 is ready to merge')
  expect(text).toContain('o/r PR 342 (no session) is ready to merge')
  expect(text).toContain('far PR 342 has a conflict')
  expect(text).not.toContain('far PR 342 is ready to merge')
  const m = await mountOn($, 'desktop')
  await m.press({ key: 'pill-1-far' })
  expect(pageOpens(w)).toEqual([['explorer.exe', 'https://github.com/other/proj/pull/342']])
  await m.press({ key: 'view-prs' })
  expect((await nodes(m)).some(n => String(n.props.key).startsWith('loose-342-'))).toBe(true)
})

const LOOSE_ONLY = { cards: [], todos: [], prs: loose(7) }
const merged = (w: World) => { w.ghOutBy['other/proj'] = JSON.stringify([otherPr(7, { state: 'MERGED' })]) }

test('581 C5: a pull request with no session draws one row with its pill, and no session', async ($, on) => {
  const { w } = await loosePane(on, $, { ...LOOSE_ONLY, cards: [card('alpha')] }, w => { w.ghOutBy['other/proj'] = JSON.stringify([otherPr(7)]) })
  await w.clock.advance(5000)
  const m = await mountOn($, 'desktop')
  expect(await textOf(m)).toContain('1 session')
  await m.press({ key: 'view-prs' })
  const text = await textOf(m)
  expect(text).toContain('Pull requests 1')
  expect(text).toContain((JSON.parse(w.ghOutBy['other/proj']!) as { title: string }[])[0]!.title)
  const pill = (await nodes(m)).map(n => String(n.props.key)).find(key => key.startsWith('loose-7-'))
  await m.press({ key: pill! })
  expect(pageOpens(w)).toEqual([['explorer.exe', 'https://github.com/other/proj/pull/7']])
})

test('581 C6: an entry the snapshot says is merged draws no row, and its repository is read no more', async ($, on) => {
  const { w } = await loosePane(on, $, LOOSE_ONLY, merged)
  await w.clock.advance(5000)
  const m = await mountOn($, 'desktop')
  await m.press({ key: 'view-prs' })
  expect(await textOf(m)).toContain('Pull requests 0')
  const before = listRuns(w).length
  await w.clock.advance(180000)
  expect(listRuns(w).length).toBe(before)
})

test('581 C7: with the card that carries it dismissed, the pane draws no row for the entry', async ($, on) => {
  const card1 = card('alpha', { status: 'working', pr: '7', repo: 'other/proj' })
  const { w } = await loosePane(on, $, { ...LOOSE_ONLY, cards: [card1] }, w => { w.ghOutBy['other/proj'] = JSON.stringify([otherPr(7)]) })
  await w.clock.advance(5000)
  const m = await mountOn($, 'desktop')
  await m.press({ key: 'view-prs' })
  expect(await textOf(m)).toContain('Pull requests 1')
  await m.press({ key: 'view-sessions' })
  await act(m, 'desktop', 'dismiss-0-alpha')
  await m.press({ key: 'view-prs' })
  expect(await textOf(m)).toContain('Pull requests 0')
})

test('581 C9: the mod reports the entries beside a roster an older service still takes', async ($, on) => {
  const { w } = await loosePane(on, $, LOOSE_ONLY, () => {})
  const served = w.pane!
  const states: string[] = []
  w.pane = (asked: any, config: any) => {
    if (asked.report !== undefined) states.push(asked.report.state)
    return served(asked, config)
  }
  await call($, { ...LOOSE_ONLY, todos: [{ id: 't1', text: 'Read it' }] })
  await w.clock.advance(5000)
  const reported = JSON.parse(states.at(-1)!) as { roster: object; prs: unknown }
  expect(Object.keys(reported.roster)).toEqual(['cards', 'todos'])
  expect(reported.prs).toEqual(LOOSE_ONLY.prs)
})
