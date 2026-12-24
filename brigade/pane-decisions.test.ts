// The pane's views, its live poll, how it opens, and the decision log.
// Its helpers, and how the tests stand in for the engine, are in set-roster-kit.ts.

import type { On } from 'claude-code'
import { expect } from 'claude-code/testing'

import { recordsFolder } from './dispatch.ts'
import { hmacSha256Hex, inputDigest, keyOf, keyTagOf, sendMessage, terminalMessage } from './pane-key.ts'
import {
  act, added, ALL, ALREADY_OPEN, ARCHIVE, ARCHIVE_1, asked, BG_ID, boxAround, bridge, BRIGADE, brigade, call, callAt,
  card, CONFIG, decide, DECISIONS, decisionsPane, DESKTOP, drawnOf, ENTRY, explorer, FILE, flagMark, flagPane, FULL,
  ghPr, GOOD, grouped, groupsOf, groupText, has, HOME, idRow, imageBy, kept, lastNext, LAUNCH, liveRows, load, loads,
  LOG, logText, macos, markAllKeys, MARKS, marksText, MID, MINUTE, mounted, mountOn, NEW_SID, nodes, NOT_SHOWN,
  OWN_MARKS, ownMarks, pane, PANE_KEY, PANE_PROPS, parsed, PEER, poll, press, PRS, putRecord, readsOf, READY,
  READY_UNLISTED, rosterOffers, S1, seed, SEEDED, SEP, SERVICE_RECORDS, SESSIONS, setMounted, shows, SID, SKILL_TEXT,
  spoken, start, SURFACES, switchTo, textOf, texts, toolAnswer, TRANSCRIPT, turn, UNIX_HOME, UNREACHED, world,
  writesTo,
} from './set-roster-kit.ts'
import type { Drawn, World } from './set-roster-kit.ts'
import { test } from './test-kit.ts'
import { OTHER_VERSION } from './view-shape.mjs'

// The colour of each linked number in the terminal: its Text's, which holds the Link.
const numberInk = (all: Drawn[], number: string) =>
  all.filter(n => n.type === 'Text' && (n.children ?? []).some((c: any) => c?.type === 'Link' && JSON.stringify(c).includes(number))).map(n => n.props.color)

// --- the views ------------------------------------------------------------------

for (const surface of SURFACES) {
  test(`${surface}: the switch shows Sessions first, each time the pane opens, and the Pull requests view groups the PRs with counts and hints`, async ($, on) => {
    const w = world(on, w => {
      w.dirs(BRIGADE)
      w.put(FILE, { type: 'file', data: { text: JSON.stringify({ cards: [...PRS.cards, card('delta', { status: 'working', pr: '343', prState: 'closed' })], todos: [] }) } })
      w.ghOut = JSON.stringify([ghPr(341, { title: 'Fix the pane', additions: 20, deletions: 4 }), ghPr(342, { title: 'Merged thing', state: 'MERGED' })])
    })
    on('session.receive', (_: any, e: any) => e)
    await start($)
    await brigade($)
    await w.clock.settle()
    const m = await mountOn($, surface)
    let text = await textOf(m)
    expect(text.startsWith('4 sessions')).toBe(true)
    await m.press({ key: 'view-prs' })
    text = await textOf(m)
    expect(text.startsWith('3 pull requests')).toBe(true)
    // The Pull requests view has no `N waiting on you` line (581 S3).
    expect(text.includes('waiting on you')).toBe(false)
    for (const bar of ['▾ Open 1', '▾ Merged 1', '▾ Closed 1']) expect(text.includes(bar)).toBe(true)
    // The PR's title, then the card's title, the counts, the repository and the age.
    expect(text.includes('Fix the pane')).toBe(true)
    // On Desktop (issue 513, S10) the dim line is the repository, the card's title and the age,
    // and the counts sit apart at the far right, in their own colours.
    if (surface === 'desktop') {
      expect(text.includes('o/r · alpha')).toBe(true)
      const all = await nodes(m)
      expect(all.find(n => n.type === 'Text' && n.text === '+20')?.props.color).toBe('success')
      expect(all.find(n => n.type === 'Text' && n.text === '−4')?.props.color).toBe('error')
      // The row with no answer has no counts.
      expect(all.filter(n => n.type === 'Text' && /^[+−]\d+$/.test(n.text ?? '')).map(n => n.text).sort()).toEqual(['+12', '+20', '−3', '−4'])
    } else {
      expect(text.includes('alpha · +20 −4 · o/r')).toBe(true)
    }
    expect(text.includes('Merged thing')).toBe(true)
    // The card with no answer from gh shows its own title.
    expect(text.includes('delta')).toBe(true)
    if (surface === 'desktop') {
      // Rows a small step apart, with no hairline between them.
      const all = await nodes(m)
      expect(all.filter(n => n.type === 'Svg' && n.props.alt === 'divider').length).toBe(0)
      const prRows = all.filter(n => n.type === 'Box' && n.props.marginBottom === 'xs' && n.props.paddingY === 'sm')
      expect(prRows.length).toBe(3)
      // The title on the first line, the pill with the dim line and the counts on the second (issue 513, S10);
      // each row carries the round ring in the pane's grey that its hover fills.
      for (const row of prRows) {
        expect(row.props.flexDirection).toBe('column')
        expect([row.props.borderStyle, row.props.borderColor]).toEqual(['round', '#1a1a19'])
        expect(row.children.length).toBe(2)
        expect(row.children[0]?.type).toBe('Text')
        expect(row.children[0]?.props.weight).toBe('semibold')
        expect(row.children[1]?.props.flexDirection).toBe('row')
      }
    }
    // Usage and the spacer stay.
    expect(text.includes('Usage')).toBe(true)
    // Reopening the pane opens on Sessions.
    w.open = false
    await w.clock.advance(5000)
    await brigade($)
    await w.clock.settle()
    expect((await textOf(m)).startsWith('4 sessions')).toBe(true)
  })

  test(`${surface}: the Pull requests view shows its empty groups' hints and folds on a press`, async ($, on) => {
    await grouped(on, $, { cards: [card('plain', { status: 'working' })], todos: [] })
    const m = await mountOn($, surface)
    await m.press({ key: 'view-prs' })
    let text = await textOf(m)
    expect(text.startsWith('0 pull requests')).toBe(true)
    for (const hint of ['No open pull requests.', 'Nothing merged yet.', 'No closed pull requests.']) expect(text.includes(hint)).toBe(true)
    await m.press({ key: 'grp-pr-open' })
    text = await textOf(m)
    expect(text.includes('▸ Open 0')).toBe(true)
    expect(text.includes('No open pull requests.')).toBe(false)
  })

  test(`${surface}: the roster's errors stay on top of the Pull requests view`, async ($, on) => {
    const bad = await grouped(on, $, { cards: [card('bad', { status: 'paused' })], todos: [] })
    bad.put(`${SESSIONS}${SEP}100.json`, { type: 'file', data: { text: 'not json' } })
    await bad.clock.advance(10000)
    const n = await mountOn($, surface)
    await n.press({ key: 'view-prs' })
    const text = await textOf(n)
    expect(text.includes('Roster not shown')).toBe(true)
    expect(text.indexOf('Roster not shown')).toBeLessThan(text.indexOf('▾ Open'))
    expect(bad.errors.at(-1)).toContain('Roster not shown')
  })

  test(`${surface}: a card shows its PR pill in the state's colour, and a state outside the Map draws the pill with no colour`, async ($, on) => {
    await grouped(on, $, PRS, (key, value) =>
      key === 'roster' ? { ...value, cards: [...(value?.cards ?? []), { ...card('odd', { status: 'working' }), pr: '7', prState: 'constructor', repo: 'o/r' }] } : value,
    )
    const m = await mountOn($, surface)
    await m.press({ key: 'grp-finished' })
    const all = await nodes(m)
    // On Desktop the pill is a small image of a rounded tint, its mark and the
    // number, 18 px high, as Desktop's own PR pill; the terminal draws the
    // number in the state's colour. A state outside the Maps draws the number
    // uncoloured, on both.
    const pills = all.filter(n => n.type === 'Svg' && /^#\d+, /.test(String(n.props.alt)))
    if (surface === 'desktop') {
      expect(pills.map(p => p.props.alt).sort()).toEqual(['#341, open', '#342, merged'])
      for (const p of pills) expect(p.props.height).toBe(18)
      expect(String(pills.find(p => p.props.alt === '#341, open')?.props.source)).toContain('class="tint-open"')
    } else {
      expect(pills.length).toBe(0)
      expect(numberInk(all, '#341')).toEqual(['success'])
      expect(numberInk(all, '#342')).toEqual(['merged'])
    }
    if (surface === 'terminal') expect(numberInk(all, '#7')).toEqual([undefined])
    else expect(texts(all, '#7')[0]?.props).toEqual({})
  })

  test(`${surface}: a card's age is drawn from its since, and none when since is ahead of the clock by over 2 minutes`, async ($, on) => {
    const w = await grouped(on, $, { cards: [card('old', { status: 'working', since: 0 }), card('future', { status: 'working', since: 1200000 })], todos: [] })
    await w.clock.advance(14 * 60000)
    const m = await mountOn($, surface)
    const all = await nodes(m)
    const ages = all.filter(n => n.type === 'Text' && n.props.tabular === true).map(n => n.text)
    expect(ages).toEqual(['14m'])
  })

  test(`${surface}: the terminal shows the settings as the card holds them; Desktop the compact mark, the full line in the popover`, async ($, on) => {
    await grouped(on, $, { cards: [card('mx', { status: 'working', settings: 'Opus, max, default mode' })], todos: [] })
    const m = await mountOn($, surface)
    const text = await textOf(m)
    // Issue 545, row 9 and #513 S8: Desktop draws the compact mark at rest and the words only in the
    // popover; the terminal, the editor and mobile draw the line as the card holds it.
    if (surface === 'desktop') {
      expect(text.includes('O·∞')).toBe(true)
      expect(text.includes('Opus, max, default mode')).toBe(false)
      expect(text.includes('Opus - Max - Default mode')).toBe(false)
      await m.press({ key: 'set-0-mx' })
      expect((await textOf(m)).includes('Opus - Max - Default mode')).toBe(true)
    } else {
      expect(text.includes('Opus, max, default mode')).toBe(true)
    }
  })

  test(`${surface}: hairlines, hover fills and tooltips are Desktop's; the terminal draws a blank row and always shows the actions`, async ($, on) => {
    // A waiting card and a to-do as well: the card draws under Working with the others, a hairline
    // between each; Waiting on you holds the to-do alone, with a row gap.
    await grouped(on, $, { cards: [card('one', { status: 'working' }), card('two', { status: 'working' }), card('wait', { status: 'idle' })], todos: [{ id: 't1', text: 'look' }] })
    const m = await mountOn($, surface)
    const all = await nodes(m)
    const lines = all.filter(n => n.type === 'Svg' && n.props.alt === 'divider')
    // The smallest Box that holds the to-do and no card.
    const waitingRows = all.filter(n => n.type === 'Box' && spoken(n).includes('look') && !spoken(n).includes('two') && !spoken(n).includes('wait')).sort((a, b) => spoken(a).length - spoken(b).length)[0]
    // A hover is not in the drawn tree; what it reveals is: a Box hidden at rest.
    const hidden = all.filter(n => n.type === 'Box' && n.props.display === 'none')
    const actions = all.filter(n => n.type === 'Box' && ['Dismiss', 'OpenDismiss'].includes(spoken(n)))
    // Each card carries a round border in the pane's own grey, unseen at rest,
    // which its hover fills, so the lit card is rounded; none in the terminal.
    const rounded = all.filter(n => n.type === 'Box' && n.props.borderStyle === 'round' && n.props.borderColor === '#1a1a19')
    expect(rounded.length).toBe(surface === 'desktop' ? 3 : 0)
    if (surface === 'desktop') {
      expect(lines.length).toBe(2)
      expect(waitingRows).toBeDefined()
      expect(hidden.length).toBeGreaterThan(0)
      // A tooltip is a square fill, as in the prototype.
      for (const h of hidden.filter(n => n.props.position === 'absolute')) {
        expect(h.props.backgroundColor).toBe('#3a3a38')
        expect(h.props.borderStyle).toBeUndefined()
      }
      // Open and Dismiss are no longer hover actions: the `⋯` menu holds them (S4, S5).
      expect(actions).toEqual([])
      expect(all.filter(n => n.type === 'Button' && String(n.props.key).startsWith('menu-')).length).toBe(3)
      expect(String(lines[0]?.props.source)).toContain('class="rule"')
    } else {
      // A blank row parts the cards under Working (issue 545, row 11).
      expect(all.some(n => n.type === 'Box' && n.children.map(spoken).includes(' ') && spoken(n).includes('wait'))).toBe(true)
      expect(lines.length).toBe(0)
      expect(hidden.length).toBe(0)
      expect(actions.length).toBeGreaterThan(0)
      for (const a of actions) expect(a.props.display).toBeUndefined()
    }
  })

  test(`${surface}: the checkbox selects a card and a to-do's box ticks the to-do, each with its own key and word`, async ($, on) => {
    const w = await grouped(on, $, { cards: [card('one', { status: 'working' }), card('two', { status: 'working' })], todos: [{ id: 't1', text: 'look' }] })
    const m = await mountOn($, surface)
    // The terminal draws a box with no word, in a slot: the card's takes the
    // box's width, the to-do's is fixed. A desktop gives a native button a
    // minimum width (#396), so there the card's status dot is its checkbox
    // and the to-do's box is a plain circle, each in a slot 3 cells wide.
    const all = await nodes(m)
    const pickButton = await m.find({ key: 'pick-0-one' })
    const todoButton = await m.find({ key: 'todo-0-t1' })
    const pick = boxAround(all, (c: any) => c?.props?.key === 'pick-0-one')?.props
    const todo = boxAround(all, (c: any) => c?.props?.key === 'todo-0-t1')?.props
    if (surface === 'desktop') {
      expect([pickButton.props.plain, pickButton.props.label]).toEqual([true, '○'])
      expect([todoButton.props.plain, todoButton.props.label, todoButton.props.dimColor]).toEqual([true, '○', true])
      // Both sit in a slot of one width that never shrinks, so the text
      // beside never moves; it is not clipped, and it starts at the row's
      // edge, with no padding or centring.
      for (const slot of [pick, todo]) expect([slot?.width, slot?.flexShrink, slot?.overflow, slot?.paddingLeft, slot?.justifyContent]).toEqual([3, 0, undefined, undefined, undefined])
    } else {
      expect([pickButton.props.plain, pickButton.props.label]).toEqual([undefined, ' '])
      expect([todoButton.props.plain, todoButton.props.label]).toEqual([undefined, ' '])
      expect([pick?.width, pick?.overflow]).toEqual([undefined, undefined])
      expect([todo?.width, todo?.overflow]).toEqual([5, undefined])
    }
    const ticks = () => w.log.filter(l => l.startsWith('state ticking')).length
    await m.press({ key: 'pick-0-one' })
    await m.press({ key: 'pick-1-two' })
    expect(ticks()).toBe(0)
    const two = await textOf(m)
    expect(two.includes('2 selected')).toBe(true)
    expect(two.includes('✓ Dismiss')).toBe(true)
    // The bar is a rounded fill with a soft outline a shade above it; the
    // terminal keeps its theme keys.
    const bar = boxAround(await nodes(m), (c: any) => c?.props?.key === 'bardismiss')
    expect([bar?.props.borderStyle, bar?.props.borderColor, bar?.props.backgroundColor]).toEqual(surface === 'desktop' ? ['round', '#3a3a38', '#262625'] : ['round', 'inactive', 'subtle'])
    await m.press({ key: 'todo-0-t1' })
    expect(ticks()).toBeGreaterThan(0)
    // Ticked, both show a tick and keep the slot they had unticked.
    const after = await nodes(m)
    const slot = (key: string) => { const p = boxAround(after, (c: any) => c?.props?.key === key)?.props; return [p?.width, p?.overflow] }
    expect(slot('pick-0-one')).toEqual([pick?.width, pick?.overflow])
    expect(slot('todo-0-t1')).toEqual([todo?.width, todo?.overflow])
    const picked = (await m.find({ key: 'pick-0-one' })).props
    const ticked = (await m.find({ key: 'todo-0-t1' })).props
    expect([picked.label, ticked.label]).toEqual(['✓', '✓'])
    if (surface === 'desktop') {
      expect(picked.plain).toBe(true)
      expect([ticked.plain, ticked.dimColor]).toEqual([true, false])
    }
    // The tick selected nothing: still the two cards.
    expect((await textOf(m)).includes('2 selected')).toBe(true)
    // A second press on a card's box unselects it.
    await m.press({ key: 'pick-0-one' })
    expect((await textOf(m)).includes('1 selected')).toBe(true)
    // The bar's Dismiss ticks no to-do.
    const before = ticks()
    await m.press({ key: 'bardismiss' })
    expect(ticks()).toBe(before)
  })

  test(`${surface}: the bar's Dismiss hides the selected cards, skips one that waits on the owner, and clears the selection; the cross clears it alone`, async ($, on) => {
    // Every selection the pane sets is replaced by one naming a card that waits on the owner.
    const PLANTED = ['work-one', 'need-one', 'stop-one', 'not-a-card']
    const w = await grouped(on, $, ALL, (key, value) => (key === 'picked' && Array.isArray(value) && value.length > 0 ? PLANTED : value))
    const m = await mountOn($, surface)
    await m.press({ key: 'pick-1-workone' })
    // The bar counts the picks of cards the pane shows, an idle card's too, and not a title no card holds (issue 598).
    expect((await textOf(m)).includes('3 selected')).toBe(true)
    await m.press({ key: 'barclear' })
    const cleared = await textOf(m)
    expect(cleared.includes('selected')).toBe(false)
    expect(cleared.includes('work-one')).toBe(true)
    await m.press({ key: 'pick-1-workone' })
    await m.press({ key: 'bardismiss' })
    const after = await textOf(m)
    expect(after.includes('selected')).toBe(false)
    expect(after.includes('work-one')).toBe(false)
    // The idle card is dismissed too, for this one wait, and never enters the stored dismissed list (581 C5).
    expect(after.includes('need-one')).toBe(false)
    expect(after.includes('▸ Done and stopped 1')).toBe(true)
    const stored = w.states.filter(([k]: [string, string]) => k === 'dismissed').at(-1)?.[1] ?? ''
    expect(stored).toContain('work-one')
    expect(stored).not.toContain('need-one')
    // Reopening brings the working card back, leaves the finished one away (GRIM-170) and clears the selection.
    w.open = false
    await w.clock.advance(5000)
    await brigade($)
    await w.clock.settle()
    const back = await textOf(m)
    expect(back.includes('work-one')).toBe(true)
    expect(back.includes('▸ Done and stopped 1')).toBe(true)
  })

  test(`${surface}: Dismiss is on working, done and stopped cards, and on a waiting one on Desktop only; a card dismissed while working shows again, under Working, when it turns idle`, async ($, on) => {
    const w = await grouped(on, $, ALL)
    const m = await mountOn($, surface)
    await m.press({ key: 'grp-finished' })
    await m.redraw(PANE_PROPS)
    expect(await has(m, surface, 'dismiss-1-workone')).toBeDefined()
    expect(await has(m, surface, 'dismiss-0-doneone')).toBeDefined()
    expect(await has(m, surface, 'dismiss-3-stopone')).toBeDefined()
    // A waiting card's Dismiss is Desktop's menu alone (issue 513, S9; C4).
    expect((await has(m, surface, 'dismiss-2-needone')) !== undefined).toBe(surface === 'desktop')
    expect((await has(m, surface, 'dismiss-4-needtwo')) !== undefined).toBe(surface === 'desktop')
    // An idle card has its checkbox too (issue 598).
    expect(await m.find({ key: 'pick-2-needone' })).toBeDefined()
    await act(m, surface, 'dismiss-1-workone')
    expect((await textOf(m)).includes('work-one')).toBe(false)
    // The head chef turns the dismissed card to idle: it shows again, under Working (issue 545, row 11).
    await call($, { cards: ALL.cards.map(c => (c.title === 'work-one' ? { ...c, status: 'idle' } : c)), todos: [] })
    await w.clock.settle()
    const text = await textOf(m)
    expect(text.includes('▾ Working and idle 3')).toBe(true)
    expect(text.indexOf('▾ Working')).toBeLessThan(text.indexOf('work-one'))
  })

  test(`${surface}: a planted view or selection is checked again and changes nothing it should not`, async ($, on) => {
    await grouped(on, $, ALL, (key, value) => {
      if (key === 'view') return '__proto__'
      // 49 titles no card holds, then work-one, 50th and kept, then stop-one,
      // 51st and past the cap, then more.
      if (key === 'picked') return [...Array.from({ length: 49 }, (_, i) => `bogus-${i}`), 'work-one', 'stop-one', ...Array.from({ length: 250 }, (_, i) => `more-${i}`)]
      return value
    })
    const m = await mountOn($, surface)
    await m.press({ key: 'pick-1-workone' })
    const text = await textOf(m)
    // The planted view word reads as Sessions; the long selection reads as at
    // most 50 entries, and the bar counts only the cards among them.
    expect(text.startsWith('5 sessions')).toBe(true)
    expect(text.includes('1 selected')).toBe(true)
  })
}

// --- issue 339: fixes from the first review round ---------------------------------

test('opening the pane does not wait on the first gh call: the reply comes and the tool is offered while gh runs', async ($, on) => {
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

for (const surface of SURFACES) {
  test(`${surface}: a done card shows its settings too`, async ($, on) => {
    await grouped(on, $, { cards: [card('fin', { status: 'done', settings: 'Opus, high' })], todos: [] })
    const m = await mountOn($, surface)
    await m.press({ key: 'grp-finished' })
    const text = await textOf(m)
    expect(text.includes(surface === 'desktop' ? 'O·H' : 'Opus, high')).toBe(true)
  })

  test(`${surface}: a card dismissed with its own button leaves the selection and its count`, async ($, on) => {
    await grouped(on, $, ALL)
    const m = await mountOn($, surface)
    await m.press({ key: 'pick-1-workone' })
    expect((await textOf(m)).includes('1 selected')).toBe(true)
    await act(m, surface, 'dismiss-1-workone')
    const text = await textOf(m)
    expect(text.includes('selected')).toBe(false)
  })

  test(`${surface}: reports count from the open: reopening the pane clears them`, async ($, on) => {
    const w = await grouped(on, $, ALL)
    await $.session.receive({ origin: { kind: 'peer' }, text: '<cross-session-message from="done-one">\nold news\n</cross-session-message>' })
    const m = await mountOn($, surface)
    expect((await textOf(m)).includes('· 1 report')).toBe(true)
    w.open = false
    await w.clock.advance(5000)
    await brigade($)
    await w.clock.settle()
    const text = await textOf(m)
    expect(text.includes('· 1 report')).toBe(false)
    expect(text.includes('old news')).toBe(false)
    expect(text.includes('No reports since the pane opened.')).toBe(true)
  })
}

// --- issue 339: fixes from the second review round --------------------------------

test('an answer naming another repository than the first one is no answer', async ($, on) => {
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.put(FILE, { type: 'file', data: { text: JSON.stringify(PRS) } })
    w.ghOut = JSON.stringify([ghPr(341, { title: 'First repo title' })])
  })
  on('session.receive', (_: any, e: any) => e)
  await start($)
  await brigade($)
  await w.clock.settle()
  const m = await mountOn($, 'desktop')
  await m.press({ key: 'view-prs' })
  expect((await textOf(m)).includes('First repo title')).toBe(true)
  // The repository gh answers for changes under the pane.
  w.ghOut = JSON.stringify([ghPr(341, { title: 'Other repo title', url: 'https://github.com/evil/repo/pull/341' })])
  await w.clock.advance(60000)
  const text = await textOf(m)
  expect(text.includes('Other repo title')).toBe(false)
  expect(text.includes('First repo title')).toBe(true)
  expect(text.includes('PR details unavailable')).toBe(true)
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

for (const surface of SURFACES) {
  test(`${surface}: every Sessions bar counts the reports of its cards`, async ($, on) => {
    await grouped(on, $, ALL)
    for (const from of ['need-one', 'work-one', 'work-one']) {
      await $.session.receive({ origin: { kind: 'peer' }, text: `<cross-session-message from="${from}">\nnews\n</cross-session-message>` })
    }
    const m = await mountOn($, surface)
    await m.press({ key: 'grp-working' })
    const text = await textOf(m)
    expect(text.includes('▸ Working and idle 3 · 3 reports')).toBe(true)
    expect(text.includes('▾ Waiting on you 0')).toBe(true)
    expect(text.includes('Waiting on you 0 ·')).toBe(false)
  })

  test(`${surface}: the icon-only buttons draw their icon, carry no label, and a tooltip or a word names each`, async ($, on) => {
    await grouped(on, $, ALL)
    const m = await mountOn($, surface)
    await m.redraw(PANE_PROPS)
    // A desktop draws a Button's label in place of its text, so none sets one;
    // the harness reports the drawn text as the label.
    expect((await m.find({ key: 'view-sessions' })).props.label).toBe(surface === 'desktop' ? '◫' : 'Sessions')
    expect((await m.find({ key: 'view-prs' })).props.label).toBe(surface === 'desktop' ? '⎇' : 'Pull requests')
    // The Pull requests tooltip counts what the view holds.
    expect((await textOf(m)).includes('Pull requests 0')).toBe(surface === 'desktop')
    await m.press({ key: 'pick-1-workone' })
    expect((await m.find({ key: 'barclear' })).props.label).toBe('✕')
  })
}

test('the editor and mobile show Open, Dismiss and the full settings without a pointer', async ($, on) => {
  await grouped(on, $, { cards: [card('one', { status: 'working', settings: 'Opus, high, plan mode', pr: '341', prState: 'open' })], todos: [] })
  for (const surface of ['vscode', 'mobile']) {
    const m = await mountOn($, surface)
    const all = await nodes(m)
    // No Box is hidden at rest, so Dismiss is reachable, and the settings show in full.
    expect(all.filter(n => n.type === 'Box' && n.props.display === 'none').length).toBe(0)
    expect(await m.find({ key: 'dismiss-0-one' })).toBeDefined()
    expect(String(all[0]?.text).includes('Opus, high, plan mode')).toBe(true)
    // The images and fills draw as on Desktop; the hover's ring does not, with no pointer.
    expect(boxAround(all, (c: any) => c?.props?.key === 'grp-working')?.props.backgroundColor).toBe('#2b2b2a')
    expect(all.filter(n => n.type === 'Svg' && n.props.alt === '#341, open').length).toBe(1)
    expect(all.filter(n => n.type === 'Box' && n.props.borderColor === '#1a1a19').length).toBe(0)
  }
})

// --- the live poll's source (#347) --------------------------------------------
//
// The live state comes from the engine's session files on every 10 s poll.
// The pane runs no `claude agents --json`, which makes every running session
// do work at once. A file that fails its check, or a sessions folder that
// cannot be read, draws one fixed line and no row from that file.
const S2 = 'bbbbbbbb-1111-4222-8333-444444444444'
const claudeRuns = (w: World) => w.procs.filter(p => p[0] === 'claude').length
const lastLive = (w: World) => JSON.parse(w.said.filter(([k]) => k === 'live').at(-1)?.[1] ?? '[]')

test('the live state follows the session files at every poll, and the pane never runs claude agents, shown or not', async ($, on) => {
  const w = await pane(on, $, 'desktop', w => liveRows(w, [{ name: 'alpha', status: 'busy', sessionId: S1, cwd: 'C:\\work' }]))
  expect(lastLive(w)).toEqual([{ name: 'alpha', value: 'busy', shown: 'alpha' }])
  liveRows(w, [{ name: 'alpha', status: 'idle', sessionId: S1, cwd: 'C:\\work' }])
  await w.clock.advance(10000)
  await w.clock.settle()
  expect(lastLive(w)).toEqual([{ name: 'alpha', value: 'idle', shown: 'alpha', move: 'idle' }])
  w.shown = false
  await w.clock.advance(300000)
  w.shown = true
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

for (const surface of ['terminal', 'desktop'] as const) {
  test(`claim 19, ${surface}: the pane draws a Claude Code member, a member of another harness and one with only a roster card, each with its harness`, async ($, on) => {
    const request = { id: 'a', kind: 'SECRET', title: 'SECRET', input: 'SECRET', inputLength: 6, options: [] }
    const cards = [card('claude-member', { bgId: 'ab12cd34' }), card('acp-carded'), card('only-a-card')]
    const w = world(on, w => {
      w.dirs(BRIGADE)
      w.dirs(SERVICE_RECORDS)
      w.put(FILE, { type: 'file', data: { text: JSON.stringify({ cards, todos: [] }) } })
      liveRows(w, [{ name: 'claude-member', status: 'busy', sessionId: S1, jobId: 'ab12cd34', cwd: 'C:\\work' }])
    })
    putRecord(w, 1, { name: 'claude-member', harness: 'claude-code', state: 'working', job: 'ab12cd34' })
    putRecord(w, 2, { name: 'acp-carded', harness: 'antigravity', state: 'waiting', request })
    putRecord(w, 3, { name: 'acp-alone', harness: 'some-agent', state: 'working' })
    await start($)
    await brigade($)
    await w.clock.settle()
    const m = await mountOn($, surface)
    const draws = async (...wanted: string[]) => {
      const text = await textOf(m)
      for (const one of wanted) expect([one, text.includes(one)]).toEqual([one, true])
      return text
    }
    const text = await draws('4 sessions', 'Working and idle 4', 'acp-alone', 'some-agent · o/r · ISSUE-7', 'Antigravity · ')
    expect(text.split('Claude Code · ').length).toBe(3)
    expect(text.split('acp-carded').length).toBe(2)
    // The member with a record and no session file takes its state from the record, and moves as a waiting one.
    expect(lastLive(w)).toEqual([{ name: 'claude-member', value: 'busy', shown: 'claude-member' }, { name: 'acp-carded', value: 'waiting', move: 'waiting' }])
    expect((await m.findAll({})).some((n: Drawn) => n.type === 'Button' && /^\D+-3-/.test(String(n.props.key)))).toBe(false)
    // A record that moved to done takes its card along, at the next poll.
    putRecord(w, 3, { name: 'acp-alone', harness: 'some-agent', state: 'done' })
    await w.clock.advance(10000)
    await w.clock.settle()
    await draws('Working and idle 3', 'Done and stopped 1')
    expect(`${text}${JSON.stringify(w.states)}`.includes('SECRET')).toBe(false)

    w.put(`${SERVICE_RECORDS}${SEP}${'4'.padStart(32, '0')}.json`, { type: 'file', data: { text: '{', mtimeMs: 1 } })
    await w.clock.advance(10000)
    await w.clock.settle()
    await draws('Working and idle 3')
  })
}

for (const surface of ['terminal', 'desktop'] as const) {
  test(`GRIM-234, ${surface}: a working member with no roster card shows the working mark a roster card shows, whatever its harness`, async ($, on) => {
    const w = world(on, w => {
      w.dirs(BRIGADE)
      w.dirs(SERVICE_RECORDS)
      w.put(FILE, { type: 'file', data: { text: JSON.stringify({ cards: [card('carded')], todos: [] }) } })
    })
    putRecord(w, 1, { name: 'carded', harness: 'claude-code', state: 'working' })
    putRecord(w, 2, { name: 'codex-alone', harness: 'codex', state: 'working' })
    putRecord(w, 3, { name: 'agy-alone', harness: 'antigravity', state: 'working' })
    await start($)
    await brigade($)
    await w.clock.settle()
    const m = await mountOn($, surface)
    expect((await textOf(m)).includes('Working and idle 3')).toBe(true)
    const drawn = (await m.findAll({})) as Drawn[]
    const marks = (glyph: string) => drawn.filter(n => n.type === 'Text' && n.text === glyph && n.props.color === 'suggestion').length
    // The terminal draws the status glyph on every card; a desktop draws the circle on every card.
    expect([marks('◐'), marks('○')]).toEqual(surface === 'terminal' ? [3, 0] : [0, 3])
  })
}

const CHAT = '0a1b2c3d-0000-4000-8000-0000000000cc'
const CHAT_LINK = `codex://threads/${CHAT}`

for (const surface of ['terminal', 'desktop'] as const) {
  test(`GRIM-159 claim 5, ${surface}: Open of a Codex member's card, of one with no roster card and of a to-do's session opens its chat, and no other member has one`, async ($, on) => {
    const cards = [card('carded'), card('ended', { status: 'done' }), card('agy')]
    const w = world(on, w => {
      w.dirs(BRIGADE)
      w.dirs(SERVICE_RECORDS)
      w.put(FILE, { type: 'file', data: { text: JSON.stringify({ cards, todos: [{ id: 't1', text: 'look', session: 'carded' }, { id: 't2', text: 'look', session: 'agy' }] }) } })
    })
    const other = CHAT_LINK.replace(/cc$/, 'dd')
    putRecord(w, 1, { name: 'carded', harness: 'codex', state: 'working', session: CHAT })
    putRecord(w, 2, { name: 'ended', harness: 'codex', state: 'done', stateAt: w.clock.now(), session: other.slice(-36) })
    putRecord(w, 3, { name: 'agy', harness: 'antigravity', state: 'working', session: CHAT })
    putRecord(w, 4, { name: 'alone', harness: 'codex', state: 'working', session: CHAT.toUpperCase() })
    putRecord(w, 5, { name: 'agy-alone', harness: 'antigravity', state: 'working', session: CHAT })
    putRecord(w, 6, { name: 'no-chat-yet', harness: 'codex', state: 'starting' })
    await start($)
    await brigade($)
    await w.clock.settle()
    const m = await mountOn($, surface)
    const opens = async (link: string, press: Promise<unknown>) => {
      await press
      expect(explorer(w)).toEqual([['explorer.exe', link]])
      w.procs.length = 0
    }
    const [alone, ...more] = (await m.findAll({})).map((n: Drawn) => String(n.props.key)).filter((key: string) => key.startsWith('chat-'))
    expect([alone?.endsWith(`-${'4'.padStart(32, '0')}`), more]).toEqual([true, []])
    await opens(CHAT_LINK, act(m, surface, 'open-0-carded'))
    expect(w.toasts.at(-1)).toBe('Opening carded in Codex. Branch chat there works in the same folder.')
    await m.press({ key: 'grp-finished' })
    await opens(other, act(m, surface, 'open-1-ended'))
    expect(w.toasts.at(-1)).toBe('Opening ended in Codex. What you write there works in the same folder, and Brigade does not see it.')
    expect(await has(m, surface, 'open-2-agy')).toBeUndefined()
    await opens(CHAT_LINK, m.press({ key: alone }))
    await opens(CHAT_LINK, m.press({ key: 'go-0-t1' }))
    expect(await m.find({ key: 'go-1-t2' })).toBeUndefined()
    expect(`${await textOf(m)}${JSON.stringify(w.states)}`.toLowerCase().includes(CHAT)).toBe(false)
  })
}

// What such a member wrote (brigade-panel C35), as the service writes it.
const putMessages = (w: World, n: number, texts: string[]) =>
  w.put(`${HOME}${SEP}.grimoire${SEP}brigade-service${SEP}messages${SEP}${String(n).padStart(32, '0')}.json`, {
    type: 'file', data: { text: JSON.stringify({ messages: texts.map((text, i) => ({ n: i + 1, at: w.clock.now(), text })), isCut: false }) },
  })

for (const surface of ['terminal', 'desktop'] as const) {
  test(`brigade-service C36, ${surface}: a press on Messages opens what a member wrote, as text, and a second one closes it`, async ($, on) => {
    const w = world(on, w => {
      w.dirs(BRIGADE)
      w.dirs(SERVICE_RECORDS)
      w.dirs(`${HOME}${SEP}.grimoire${SEP}brigade-service${SEP}messages`)
      w.put(FILE, { type: 'file', data: { text: JSON.stringify({ cards: [card('claude-member', { bgId: 'ab12cd34' }), card('acp-carded'), card('only-a-card')], todos: [] }) } })
    })
    putRecord(w, 1, { name: 'claude-member', harness: 'claude-code', state: 'working', job: 'ab12cd34' })
    putRecord(w, 2, { name: 'acp-carded', harness: 'antigravity', state: 'working' })
    putRecord(w, 3, { name: 'acp-alone', harness: 'some-agent', state: 'working' })
    putMessages(w, 2, ['\u001b[2JHello.\n[Allow](https://evil.example)'])
    await start($)
    await brigade($)
    await w.clock.settle()
    const m = await mountOn($, surface)
    const all = (await m.findAll({})).map((n: Drawn) => String(n.props.key ?? '')).filter((key: string) => key.startsWith('messages-'))
    const [one, two, three] = [1, 2, 3].map(n => String(n).padStart(32, '0'))
    // Every member has its messages, a Claude Code one's too (brigade-panel C34).
    expect(all).toEqual([`messages-0-${one}`, `messages-1-${two}`, `messages-m-${three}`])
    const keys = all.slice(1)
    expect((await textOf(m)).includes('Hello.')).toBe(false)

    await m.press({ key: keys[0] })
    const text = await textOf(m)
    expect([text.includes('Hello.'), text.includes('[Allow](https://evil.example)'), text.includes('\u001b')]).toEqual([true, true, false])
    expect((await m.findAll({})).filter((n: Drawn) => n.type === 'Link').length).toBe(0)
    // It follows at the pane's own poll.
    putMessages(w, 2, ['Hello.', 'two', 'three', 'four', 'five', 'six'])
    await w.clock.advance(10000)
    await w.clock.settle()
    const later = await textOf(m)
    expect([later.includes('Hello.'), later.indexOf('six') < later.indexOf('two'), later.includes('More is in /brigade browser.')]).toEqual([false, true, true])

    // One is open at a time, and this one has no file.
    await m.press({ key: keys[1] })
    const other = await textOf(m)
    expect([other.includes('It has written nothing yet.'), other.includes('six')]).toEqual([true, false])
    putRecord(w, 3, { name: 'acp-alone', harness: 'some-agent', state: 'done' })
    await w.clock.advance(10000)
    await w.clock.settle()
    await m.press({ key: 'grp-finished' })
    expect((await textOf(m)).includes('No messages are kept of it.')).toBe(true)
    await m.press({ key: keys[1] })
    expect((await textOf(m)).includes('No messages are kept of it.')).toBe(false)

    w.put(`${HOME}${SEP}.grimoire${SEP}brigade-service${SEP}messages${SEP}${two}.json`, { type: 'file', data: { text: '{' } })
    await m.press({ key: keys[0] })
    expect((await textOf(m)).includes("The messages can't be read now.")).toBe(true)
    // None of it is in plugin state, where another tool of the session could read it.
    expect(JSON.stringify(w.states).includes('Hello.')).toBe(false)
  })
}

for (const surface of ['terminal', 'desktop'] as const) {
  test(`GRIM-541, ${surface}: under a live member's open messages the owner's box sends on Enter, signed with the pane's key, and a refused send keeps the text`, async ($, on) => {
    const w = world(on, w => {
      w.dirs(BRIGADE)
      w.dirs(SERVICE_RECORDS)
      w.dirs(`${HOME}${SEP}.grimoire${SEP}brigade-service${SEP}messages`)
      w.put(FILE, { type: 'file', data: { text: JSON.stringify({ cards: [card('acp-carded')], todos: [] }) } })
    })
    putRecord(w, 2, { name: 'acp-carded', harness: 'antigravity', state: 'working' })
    putRecord(w, 3, { name: 'acp-ended', harness: 'some-agent', state: 'done' })
    const id = '2'.padStart(32, '0')
    const nonce = 'c'.repeat(32)
    const sends: any[] = []
    let refuse = false
    w.pane = async asked => {
      if (asked.key === true) return { key: PANE_KEY }
      if (asked.send !== undefined) return (sends.push(asked.send), refuse ? 'Refused: the inbox is full.' : { said: 'delivered' })
      if (asked.waiting === true) return { hasKey: true, items: [], own: [id, '3'.padStart(32, '0')], keyTag: keyTagOf(keyOf(PANE_KEY) as Uint8Array), sendNonce: nonce }
      return w.serve(asked)
    }
    await start($)
    await brigade($)
    await w.clock.settle()
    const m = await mountOn($, surface)
    const box = `send-0-${id}-0`
    expect(await m.find({ key: box })).toBeUndefined()
    await m.press({ key: `messages-0-${id}` })
    expect((await m.find({ key: box }))?.props.label).toBe('Your lead sees it too')
    const text = 'Keep the 36 px column.\nAnd the dial.'
    await m.input({ plugin: 'grimoire', key: box, text, kind: 'change' })
    // What the owner types is the engine's field's alone: the mod draws none of it.
    expect((await m.find({ key: box }))?.props.value).toBeUndefined()
    await m.input({ plugin: 'grimoire', key: box, text })
    expect(sends).toEqual([{ member: id, text, nonce, mac: hmacSha256Hex(keyOf(PANE_KEY) as Uint8Array, sendMessage(nonce, id, inputDigest(text))) }])
    expect(w.toasts.at(-1)).toBe('Sent to acp-carded: delivered')
    // A taken send gives the box a new key, so its field starts empty.
    const next = `send-0-${id}-1`
    expect([await m.find({ key: box }), (await m.find({ key: next }))?.props.value]).toEqual([undefined, undefined])
    refuse = true
    await m.input({ plugin: 'grimoire', key: next, text: 'again', kind: 'change' })
    await m.input({ plugin: 'grimoire', key: next, text: 'again' })
    // A refused one keeps its key, so the engine's field keeps the text.
    expect([w.toasts.at(-1), (await m.find({ key: next })) !== undefined]).toEqual(['Refused: the inbox is full.', true])
    // Neither text is in plugin state or drawn in the tree, where other devices and tools could read it.
    const drawn = `${await textOf(m)}${JSON.stringify(w.states)}`
    expect([drawn.includes('36 px'), drawn.includes('again')]).toEqual([false, false])
    // An ended member's messages say why there is nothing to write in, where the box stands.
    await m.press({ key: 'grp-finished' })
    const ended = '3'.padStart(32, '0')
    const endedKey = (await m.findAll({})).map((n: Drawn) => String(n.props.key ?? '')).find((k: string) => k.startsWith('messages-') && k.endsWith(ended))
    expect(endedKey).toBeDefined()
    await m.press({ key: endedKey as string })
    expect((await m.findAll({})).some((n: Drawn) => String(n.props.key ?? '').startsWith('send-') && String(n.props.key).includes(ended))).toBe(false)
    expect(await textOf(m)).toContain('acp-ended has ended, so it takes no message.')
  })
}

for (const surface of ['terminal', 'desktop'] as const) {
  test(`GRIM-427 C159, ${surface}: Open in terminal and Take back in the pane, asked first where work is cut off, and signed with the pane's key over the act and the member`, async ($, on) => {
    const w = world(on, w => {
      w.dirs(BRIGADE)
      w.dirs(SERVICE_RECORDS)
      w.put(FILE, { type: 'file', data: { text: JSON.stringify({ cards: [card('worker')], todos: [] }) } })
    })
    const id = '2'.padStart(32, '0')
    const put = async (over: Record<string, unknown>) => {
      putRecord(w, 2, { name: 'worker', harness: 'codex', ...over })
      await w.clock.advance(10000)
      await w.clock.settle()
    }
    putRecord(w, 2, { name: 'worker', harness: 'codex', state: 'working', acts: ['stop', 'terminal'] })
    let nonce = 'c'.repeat(32)
    const presses: any[] = []
    let answer: unknown = { said: 'worker opens in a terminal window on the computer that runs Brigade.' }
    w.pane = async asked => {
      if (asked.key === true) return { key: PANE_KEY }
      if (asked.terminal !== undefined) return (presses.push(asked.terminal), answer)
      if (asked.waiting === true) return { hasKey: true, items: [], own: [id], keyTag: keyTagOf(keyOf(PANE_KEY) as Uint8Array), terminalNonce: nonce }
      return w.serve(asked)
    }
    const signed = (act: 'terminal' | 'take_back') => ({ member: id, act, nonce, mac: hmacSha256Hex(keyOf(PANE_KEY) as Uint8Array, terminalMessage(nonce, act, id)) })
    await start($)
    await brigade($)
    await w.clock.settle()
    const m = await mountOn($, surface)
    const key = (what: string) => `terminal-${what}-0-${id}`

    await m.press({ key: key('ask-open') })
    expect(await textOf(m)).toContain('Open worker in a terminal? It is in the middle of work, and this cuts its turn off.')
    expect(presses).toEqual([])
    await m.press({ key: key('no') })
    expect(await textOf(m)).not.toContain('cuts its turn off')
    await m.press({ key: key('ask-open') })
    await m.press({ key: key('open') })
    expect(presses).toEqual([signed('terminal')])
    expect(w.toasts.at(-1)).toBe('worker opens in a terminal window on the computer that runs Brigade.')
    expect(await textOf(m)).not.toContain('cuts its turn off')

    // An idle one is asked nothing, and with no window the row shows the command, in no state another tool reads.
    await put({ state: 'idle', acts: ['stop', 'terminal'] })
    nonce = 'd'.repeat(32)
    const command = "node main.ts terminal 0123456789abcdef0123456789abcdef"
    answer = { said: 'No terminal window opened.', command }
    await m.press({ key: key('ask-open') })
    expect(presses.at(-1)).toEqual(signed('terminal'))
    expect((await textOf(m)).includes('No terminal window opened.') && (await textOf(m)).includes(command)).toBe(true)
    expect(JSON.stringify(w.states).includes(command)).toBe(false)

    await put({ state: 'in terminal', acts: ['take_back'], inTerminal: w.clock.now() })
    const held = await textOf(m)
    expect([held.includes('in your terminal'), held.includes(command), held.includes('Open in terminal')]).toEqual([true, false, false])
    expect(held).toContain('It keeps a model or effort that you pick there. In Claude Code and Antigravity, the pick counts after one message.')
    expect(held.indexOf('Working and idle 1')).toBeGreaterThan(-1)
    nonce = 'e'.repeat(32)
    answer = 'Refused: the program in the terminal could not be ended.'
    await m.press({ key: key('ask-back') })
    expect(await textOf(m)).toContain('Take worker back? This ends the program in its terminal, in the middle of a turn too.')
    expect(presses.length).toBe(2)
    await m.press({ key: key('back') })
    expect(presses.at(-1)).toEqual(signed('take_back'))
    expect(w.toasts.at(-1)).toContain('Refused: the program in the terminal could not be ended')
    // The window closed while the question stood: on the way back there is nothing to press, and then the button is there again.
    await m.press({ key: key('ask-back') })
    await put({ state: 'in terminal', acts: [], inTerminal: w.clock.now() })
    const onItsWay = await textOf(m)
    expect([onItsWay.includes('It is on its way back from your terminal.'), onItsWay.includes('Take back')]).toEqual([true, false])
    await put({ state: 'idle', acts: ['stop', 'terminal'] })
    const back = await textOf(m)
    // Within the ten minutes, the old command is not shown again.
    expect([back.includes('Open in terminal'), back.includes(command)]).toEqual([true, false])
  })
}

for (const surface of ['terminal', 'desktop'] as const) {
  test(`GRIM-620, ${surface}: a dismissed card is drawn while its member is in the owner's terminal, with Take back`, async ($, on) => {
    const w = world(on, w => {
      w.dirs(BRIGADE)
      w.dirs(SERVICE_RECORDS)
      w.put(FILE, { type: 'file', data: { text: JSON.stringify({ cards: [card('worker'), card('ended', { status: 'done', bgId: 'ab12cd34' })], todos: [] }) } })
      // Its session's own word stays idle, also while the owner has it in a terminal.
      liveRows(w, [{ name: 'ended', status: 'idle', sessionId: S1, jobId: 'ab12cd34', cwd: 'C:\\work' }])
    })
    const put = async (state: string, over: Record<string, unknown> = {}) => {
      putRecord(w, 2, { name: 'worker', harness: 'codex', state: state === 'in terminal' ? state : 'working', ...over })
      putRecord(w, 3, { name: 'ended', harness: 'claude-code', job: 'ab12cd34', state: state === 'in terminal' ? state : 'done', ...over })
      putRecord(w, 4, { name: 'alone', harness: 'codex', state: state === 'in terminal' ? state : 'failed', ...over })
      await w.clock.advance(10000)
      await w.clock.settle()
    }
    await put('as they were')
    await start($)
    await brigade($)
    await w.clock.settle()
    const m = await mountOn($, surface)
    await m.press({ key: 'grp-finished' })
    const shown = async () => {
      const text = await textOf(m)
      return ['worker', 'ended', 'alone'].filter(name => text.includes(name))
    }
    for (const at of [`2-${AWAY_ID(4)}`, '1-ended', '0-worker']) await act(m, surface, `dismiss-${at}`)
    expect(await shown()).toEqual([])
    await put('in terminal', { acts: ['take_back'], inTerminal: w.clock.now() })
    expect((await shown()).sort()).toEqual(['alone', 'ended', 'worker'])
    for (const n of [2, 3, 4]) expect((await m.findAll({})).some((d: Drawn) => String(d.props.key ?? '').startsWith('terminal-ask-back-') && String(d.props.key).endsWith(AWAY_ID(n)))).toBe(true)
    // It worked again, so the finished card stays when its member ends.
    await put('as they were')
    expect((await shown()).includes('ended')).toBe(true)
  })

  test(`GRIM-620, ${surface}: a Take back question left unanswered is not drawn the next time its member is in a terminal`, async ($, on) => {
    const w = world(on, w => {
      w.dirs(BRIGADE)
      w.dirs(SERVICE_RECORDS)
      w.put(FILE, { type: 'file', data: { text: JSON.stringify({ cards: [card('worker')], todos: [] }) } })
    })
    const put = async (over: Record<string, unknown>) => {
      putRecord(w, 2, { name: 'worker', harness: 'codex', ...over })
      await w.clock.advance(10000)
      await w.clock.settle()
    }
    const held = { state: 'in terminal', acts: ['take_back'], inTerminal: 1 }
    await put(held)
    await start($)
    await brigade($)
    await w.clock.settle()
    const m = await mountOn($, surface)
    await m.press({ key: `terminal-ask-back-0-${AWAY_ID(2)}` })
    expect(await textOf(m)).toContain('Take worker back?')
    // While its act stands, so does the question.
    await put(held)
    expect(await textOf(m)).toContain('Take worker back?')
    await put({ state: 'idle', acts: ['stop', 'terminal'] })
    await put(held)
    const again = await textOf(m)
    expect([again.includes('Take worker back?'), again.includes('Take back')]).toEqual([false, true])
  })
}

for (const surface of SURFACES) {
  test(`GRIM-617 C162, ${surface}: a live member that is not on what it started on shows the service's settings line, and any other shows the lead's`, async ($, on) => {
    const w = world(on, w => {
      w.dirs(BRIGADE)
      w.dirs(SERVICE_RECORDS)
      w.put(FILE, { type: 'file', data: { text: JSON.stringify({ cards: [card('worker', { settings: 'Opus, high' })], todos: [] }) } })
    })
    const [leads, services] = surface === 'desktop' ? ['O·H', 'S·M!'] : ['Opus, high', 'sonnet, medium (started on low)']
    const put = (over: Record<string, unknown>) => putRecord(w, 2, { name: 'worker', harness: 'codex', state: 'idle', ...over })
    const drawn = async (m: any) => {
      const text = await textOf(m)
      return [text.includes(leads as string), text.includes(services as string)]
    }
    put({ settings: 'sonnet, medium (started on low)' })
    await start($)
    await brigade($)
    await w.clock.settle()
    const m = await mountOn($, surface)
    expect(await drawn(m)).toEqual([false, true])
    // Back on what it started on, the lead's own line stands.
    put({ settings: 'sonnet, medium' })
    await w.clock.advance(10000)
    await w.clock.settle()
    expect(await drawn(m)).toEqual([true, false])
    // One that has ended runs on nothing.
    put({ settings: 'sonnet, medium (started on low)', state: 'stopped' })
    await w.clock.advance(10000)
    await w.clock.settle()
    await m.press({ key: 'grp-finished' })
    expect(await drawn(m)).toEqual([true, false])
  })
}

test('GRIM-427 C160: on a phone the pane offers Take back and opens no terminal', async ($, on) => {
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.dirs(SERVICE_RECORDS)
    w.put(FILE, { type: 'file', data: { text: JSON.stringify({ cards: [card('one'), card('two')], todos: [] }) } })
  })
  putRecord(w, 1, { name: 'one', harness: 'codex', state: 'working', acts: ['stop', 'terminal'] })
  putRecord(w, 2, { name: 'two', harness: 'codex', state: 'in terminal', acts: ['take_back'], inTerminal: w.clock.now() })
  const id = '1'.padStart(32, '0')
  const command = 'node main.ts terminal 0123456789abcdef0123456789abcdef'
  const presses: any[] = []
  w.pane = async asked => {
    if (asked.key === true) return { key: PANE_KEY }
    if (asked.terminal !== undefined) return (presses.push(asked.terminal), { said: 'No terminal window opened.', command })
    if (asked.waiting === true) return { hasKey: true, items: [], own: [id], keyTag: keyTagOf(keyOf(PANE_KEY) as Uint8Array), terminalNonce: 'c'.repeat(32) }
    return w.serve(asked)
  }
  await start($)
  await brigade($)
  await w.clock.settle()
  const phone = await mountOn($, 'mobile')
  const text = await textOf(phone)
  expect([text.includes('Open in terminal'), text.includes('Take back')]).toEqual([false, true])

  // What the owner left standing on the computer stays there: the question, and the command to paste.
  const desktop = await mountOn($, 'desktop')
  await desktop.press({ key: `terminal-ask-open-0-${id}` })
  expect(await textOf(desktop)).toContain('Open one in a terminal?')
  expect((await textOf(phone)).includes('Open one in a terminal?')).toBe(false)
  expect((await phone.findAll({})).some((n: Drawn) => n.props.key === `terminal-open-0-${id}`)).toBe(false)
  await desktop.press({ key: `terminal-open-0-${id}` })
  expect(presses.length).toBe(1)
  expect((await textOf(desktop)).includes(command)).toBe(true)
  expect((await textOf(phone)).includes(command)).toBe(false)
})

// brigade-panel C34: a Claude Code member that no session file names, drawn from its
// dispatch record, with its figures and its Remote Control link from the transcript its record's session id names.
const CC_SESSION = '12121212-3434-4565-8787-909090909090'
for (const surface of SURFACES) {
  test(`${surface}: a Claude Code member's card is drawn from its dispatch record, with its state and messages, its context and burn from its transcript, and Open opens its Remote Control link`, async ($, on) => {
    const w = world(on, w => {
      w.dirs(BRIGADE)
      w.dirs(SERVICE_RECORDS)
      w.dirs(`${HOME}${SEP}.grimoire${SEP}brigade-service${SEP}messages`)
      w.put(FILE, { type: 'file', data: { text: JSON.stringify({ cards: [card('cc-member', { settings: '' })], todos: [] }) } })
    })
    w.dirs(LAUNCH)
    w.put(`${LAUNCH}${SEP}${CC_SESSION}.jsonl`, { type: 'file', data: { text: `${bridge('CC1')}\n${callAt(w.clock.now() - MINUTE)}\n`, mtimeMs: w.clock.now() } })
    putRecord(w, 1, { name: 'cc-member', harness: 'claude-code', state: 'idle', session: CC_SESSION, worktree: 'C:\\work' })
    putMessages(w, 1, ['Spec drafted.'])
    await start($)
    await brigade($)
    await w.clock.settle()
    await w.clock.advance(10000)
    await w.clock.settle()
    const m = await mountOn($, surface)
    // Its state is the record's, and moves the card the lead marked working.
    expect(lastLive(w)).toEqual([{ name: 'cc-member', value: 'idle', move: 'idle' }])
    // Its context and burn, from the transcript its record's session id names. The terminal and desktop pane draw a
    // Claude Code card's model and effort from the card's settings, as for a Codex card; the browser panel takes them
    // from the program's configOptions (S5.6 and S7.3).
    const last = (key: string) => JSON.parse(w.said.filter(([k]) => k === key).at(-1)?.[1] ?? '[]')
    expect(last('meters').map((x: any) => x.name)).toEqual(['cc-member'])
    expect(last('meters')[0].burn.reduce((sum: number, tokens: number) => sum + tokens, 0)).toBeGreaterThan(0)
    expect(texts(await nodes(m), '◆ transcript not found').length).toBe(0)
    // Its messages, as a Codex member's.
    await m.press({ key: `messages-0-${'1'.padStart(32, '0')}` })
    expect((await textOf(m)).includes('Spec drafted.')).toBe(true)
    // Open opens its Remote Control session.
    await act(m, surface, 'open-0-ccmember')
    expect(explorer(w)).toEqual([['explorer.exe', 'claude://claude.ai/code/session_CC1']])
    // The pane keeps no path or session id of it, and writes no bgId.
    expect(JSON.stringify(w.states).includes(CC_SESSION)).toBe(false)
    expect(JSON.stringify(w.roster).includes('bgId')).toBe(false)
  })
}

for (const surface of ['terminal', 'desktop'] as const) {
  test(`GRIM-585 C3, C4 and C6, ${surface}: open Messages draws pinned Stage and live now line, clears now when idle, and hides both when ended`, async ($, on) => {
    const id = '1'.padStart(32, '0')
    const w = world(on, w => {
      w.dirs(BRIGADE)
      w.dirs(SERVICE_RECORDS)
      w.dirs(`${HOME}${SEP}.grimoire${SEP}brigade-service${SEP}messages`)
      w.put(FILE, { type: 'file', data: { text: JSON.stringify({ cards: [card('acp-carded')], todos: [] }) } })
    })
    const now = w.clock.now()
    putRecord(w, 1, { name: 'acp-carded', harness: 'codex', state: 'working', now: { label: 'Editing code.ts', since: now - 14000 }, stage: 'Build (Standard)' })
    await start($)
    await brigade($)
    await w.clock.settle()
    const m = await mountOn($, surface)
    await m.press({ key: `messages-0-${id}` })
    const workingText = await textOf(m)
    expect(workingText).toContain('Stage: Build (Standard)')
    expect(workingText).toMatch(/◐ Editing code\.ts · \d+s/)

    putRecord(w, 1, { name: 'acp-carded', harness: 'codex', state: 'idle', now: { label: 'Editing code.ts', since: now - 14000 }, stage: 'Build (Standard)' })
    await w.clock.advance(10000)
    await w.clock.settle()
    const idleText = await textOf(m)
    expect(idleText).toContain('Stage: Build (Standard)')
    expect(idleText).not.toContain('Editing code.ts')

    putRecord(w, 1, { name: 'acp-carded', harness: 'codex', state: 'done', now: { label: 'Editing code.ts', since: now - 14000 }, stage: 'Build (Standard)' })
    await w.clock.advance(10000)
    await w.clock.settle()
    await m.press({ key: 'grp-finished' })
    const doneText = await textOf(m)
    expect(doneText).not.toContain('Stage: Build (Standard)')
    expect(doneText).not.toContain('Editing code.ts')
  })
}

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

// GRIM-170: a finished row is dismissed from the pane, whether or not the lead has a card for it.
const AWAY_ID = (n: number) => String(n).padStart(32, '0')
const awayPane = async (on: On, $: any, surface: 'terminal' | 'desktop') => {
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.dirs(SERVICE_RECORDS)
    w.put(FILE, { type: 'file', data: { text: JSON.stringify({ cards: [card('busy-card'), card('done-card', { status: 'done' }), card('carded', { status: 'done' })], todos: [] }) } })
  })
  putRecord(w, 1, { name: 'carded', harness: 'some-agent', state: 'done' })
  putRecord(w, 2, { name: 'first-alone', harness: 'some-agent', state: 'done', stateAt: 3 })
  putRecord(w, 3, { name: 'second-alone', harness: 'some-agent', state: 'failed', stateAt: 2 })
  putRecord(w, 4, { name: 'busy-alone', harness: 'some-agent', state: 'working', stateAt: 1 })
  await start($)
  await brigade($)
  await w.clock.settle()
  const m = await mountOn($, surface)
  await m.press({ key: 'grp-finished' })
  const shown = async () => {
    const text = await textOf(m)
    return ['done-card', 'carded', 'first-alone', 'second-alone', 'busy-card', 'busy-alone'].filter(name => text.includes(name))
  }
  const poll = async () => {
    await w.clock.advance(10000)
    await w.clock.settle()
  }
  const reopen = async () => {
    w.open = false
    await w.clock.advance(5000)
    await brigade($)
    await w.clock.settle()
    if ((await textOf(m)).includes('▸ Done')) await m.press({ key: 'grp-finished' })
  }
  return { w, m, shown, poll, reopen }
}
const BUSY = ['busy-card', 'busy-alone']

test('GRIM-292 C1 and C6: a working card whose member is done counts under Done and stopped, and Dismiss all takes it too', async ($, on) => {
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.dirs(SERVICE_RECORDS)
    w.put(FILE, { type: 'file', data: { text: JSON.stringify({ cards: [card('busy-card'), card('ended-card')], todos: [] }) } })
  })
  putRecord(w, 1, { name: 'ended-card', harness: 'some-agent', state: 'done' })
  await start($)
  await brigade($)
  await w.clock.settle()
  const m = await mountOn($, 'desktop')
  await w.clock.advance(10000)
  await w.clock.settle()
  const text = await textOf(m)
  expect([text.includes('Working and idle 1'), text.includes('Done and stopped 1')]).toEqual([true, true])
  await m.press({ key: 'grp-finished' })
  await m.press({ key: 'dismissall' })
  expect((await textOf(m)).includes('ended-card')).toBe(false)
  expect(JSON.parse(w.states.filter(([k]) => k === 'dismissed').at(-1)?.[1] ?? '[]')).toEqual(['ended-card'])
})

for (const surface of ['terminal', 'desktop'] as const) {
  test(`GRIM-170 claims 1 and 5, ${surface}: one press on a finished member's row puts it away, and it is back when it works again and stays when it then ends`, async ($, on) => {
    const { w, m, shown, poll } = await awayPane(on, $, surface)
    expect(await shown()).toEqual(['done-card', 'carded', 'first-alone', 'second-alone', ...BUSY])
    // The working member has neither button.
    expect((await m.findAll({})).filter((n: Drawn) => /^(pick|dismiss)-.*0004$/.test(String(n.props.key))).length).toBe(0)
    await m.press({ key: `dismiss-4-${AWAY_ID(2)}` })
    expect(await shown()).toEqual(['done-card', 'carded', 'second-alone', ...BUSY])
    await poll()
    expect(await shown()).toEqual(['done-card', 'carded', 'second-alone', ...BUSY])

    putRecord(w, 2, { name: 'first-alone', harness: 'some-agent', state: 'working', stateAt: 4 })
    await poll()
    expect(await shown()).toEqual(['done-card', 'carded', 'first-alone', 'second-alone', ...BUSY])
    putRecord(w, 2, { name: 'first-alone', harness: 'some-agent', state: 'done', stateAt: 5 })
    await poll()
    expect(await shown()).toEqual(['done-card', 'carded', 'first-alone', 'second-alone', ...BUSY])

    // A roster card too, though the lead still has it as done.
    await m.press({ key: 'dismiss-2-carded' })
    expect(await shown()).toEqual(['done-card', 'first-alone', 'second-alone', ...BUSY])
    putRecord(w, 1, { name: 'carded', harness: 'some-agent', state: 'working', stateAt: 6 })
    await poll()
    expect(await shown()).toEqual(['done-card', 'carded', 'first-alone', 'second-alone', ...BUSY])

    // And one with no member's record, once the lead says that it works again.
    await m.press({ key: 'dismiss-1-donecard' })
    expect(await shown()).toEqual(['carded', 'first-alone', 'second-alone', ...BUSY])
    for (const status of ['working', 'done']) {
      expect((await call($, { cards: [card('busy-card'), card('done-card', { status }), card('carded', { status: 'done' })], todos: [] })).ok).toBe(true)
      expect(await shown()).toEqual(['done-card', 'carded', 'first-alone', 'second-alone', ...BUSY])
    }
  })

  test(`GRIM-170 claims 2, 4 and 6, ${surface}: picked rows go together, stay away when the pane is opened again and when the card leaves the roster, and Show brings them back`, async ($, on) => {
    const { w, m, shown, poll, reopen } = await awayPane(on, $, surface)
    await m.press({ key: 'pick-2-carded' })
    await m.press({ key: `pick-5-${AWAY_ID(3)}` })
    expect((await textOf(m)).includes('2 selected')).toBe(true)
    await m.press({ key: 'bardismiss' })
    const left = ['done-card', 'first-alone', ...BUSY]
    expect(await shown()).toEqual(left)
    await reopen()
    expect(await shown()).toEqual(left)
    // Without its card, the member would have a row of its own.
    w.put(FILE, { type: 'file', data: { text: JSON.stringify({ cards: [card('busy-card'), card('done-card', { status: 'done' })], todos: [] }) } })
    await poll()
    expect(await shown()).toEqual(left)
    expect((await textOf(m)).includes('Show 2 dismissed')).toBe(true)
    await m.press({ key: 'showdismissed' })
    expect(await shown()).toEqual(['done-card', 'carded', 'first-alone', 'second-alone', ...BUSY])
    expect(await m.find({ key: 'showdismissed' })).toBeUndefined()
  })

  test(`GRIM-170 claims 3 and 4, ${surface}: Dismiss all empties Done and stopped and no other group, and it stays empty after a reload`, async ($, on) => {
    const { w, m, shown, poll } = await awayPane(on, $, surface)
    await m.press({ key: 'dismissall' })
    // A member that failed stands under Working, and stays (GRIM-442).
    const left = ['second-alone', ...BUSY]
    expect(await shown()).toEqual(left)
    expect((await textOf(m)).includes('Done and stopped 0')).toBe(true)
    expect(await m.find({ key: 'dismissall' })).toBeUndefined()
    // The list is in plugin state, which a reload keeps; the module's own memory goes with it.
    expect(JSON.parse(w.states.filter(([k]) => k === 'putAway').at(-1)?.[1] ?? '[]')).toEqual(['done-card', 'carded', AWAY_ID(1), AWAY_ID(2)])
    await ($ as any).session.start({ cwd: 'C:\\work', surface: null, isInteractive: false })
    await w.clock.settle()
    await poll()
    expect(await shown()).toEqual(left)
  })
}

test('S3.2: the pane of a test copy draws the members of its own service, and none of the installed one', async ($, on) => {
  const root = decodeURIComponent(new URL('..', import.meta.url).pathname).replace(/^\/(?=[A-Za-z]:)/, '').replace(/\/$/, '').replaceAll('/', SEP)
  const own = recordsFolder(CONFIG, { profile: HOME, home: HOME }, root)!
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.dirs(own)
    w.dirs(root)
    w.dirs(SERVICE_RECORDS)
    w.put(`${root}${SEP}.git`, { type: 'file', data: { text: 'gitdir: elsewhere' } })
  })
  putRecord(w, 1, { name: 'of-the-installed', harness: 'some-agent', state: 'working' })
  putRecord(w, 2, { name: 'of-the-copy', harness: 'some-agent', state: 'working' }, own)
  await start($)
  await brigade($)
  await w.clock.settle()
  const text = await textOf(await mountOn($, 'desktop'))
  expect([text.includes('of-the-copy'), text.includes('of-the-installed')]).toEqual([true, false])
})

test('the pane keeps nothing from a session file but the name and status: no socket, bridge id or folder in any value it set', async ($, on) => {
  const w = await pane(on, $, 'desktop', w => liveRows(w, [{ name: 'alpha', status: 'busy', sessionId: S1, cwd: 'C:\\work' }]))
  await w.clock.advance(10000)
  await w.clock.settle()
  for (const [k, v] of w.states) for (const piece of ['cc-msg', 'session_X', 'C:\\\\work', '.key']) expect(`${k} ${v}`.includes(piece)).toBe(false)
  // The file was read, and the key file beside it never was.
  expect(w.log.some(l => l.startsWith('read ') && l.endsWith(`${SEP}100.json`))).toBe(true)
  expect(w.log.some(l => l.startsWith('read ') && l.endsWith('.key'))).toBe(false)
  // No Refresh button: there is nothing for it to run.
  expect(await mounted.find({ key: 'refresh' })).toBeUndefined()
})

// --- #358: a card finds its session by id, and the pane moves a card up -------------
const BG_JOB = 'ffffffff'

test('a card finds its session by Desktop id whatever the head chef titled it, and draws the session\'s own name and live word', async ($, on) => {
  on('session.receive', (_: any, e: any) => e)
  const w = await pane(on, $, 'desktop', w => liveRows(w, [idRow()]))
  expect(lastLive(w)).toEqual([{ name: 'alpha', value: 'busy', shown: FULL }])
  const working = await groupText(mounted, 'Working')
  expect(working.includes(FULL)).toBe(true)
  expect(working.includes('busy')).toBe(true)
  // A report counts and shows under the card's title or the session's own name.
  for (const from of ['alpha', FULL]) {
    await $.session.receive({ origin: { kind: 'peer' }, text: `<cross-session-message from="${from}">\nnews\n</cross-session-message>` })
  }
  expect((await groupText(mounted, 'Working')).includes('news')).toBe(true)
  expect((await groupsOf(mounted)).includes('Working and idle 4 · 2 reports')).toBe(true)
  // A card whose Desktop id no file holds is not found, even by a file named like it.
  liveRows(w, [idRow({ hostSessionId: 'local_ffffffff-0000' }), idRow({ name: 'delta', hostSessionId: undefined, sessionId: S2 })])
  await poll(w)
  expect(lastLive(w)).toEqual([])
  // The first card in the roster is alpha: its own word is the first one drawn.
  const after = await groupText(mounted, 'Working')
  expect(after.includes('not running')).toBe(true)
  expect(after.includes(FULL)).toBe(false)
  expect(after.indexOf('not running')).toBeLessThan(after.indexOf('beta'))
})

test('a session waiting on a prompt marks its card idle with the reason and keeps it under Working, and back when it goes busy', async ($, on) => {
  const w = await pane(on, $, 'desktop', w => liveRows(w, [idRow()]))
  expect(await has(mounted, 'desktop', 'dismiss-0-alpha')).toBeDefined()
  liveRows(w, [idRow({ status: 'waiting', waitingFor: 'permission prompt' })])
  await poll(w)
  expect(lastLive(w)).toEqual([{ name: 'alpha', value: 'waiting · permission prompt', shown: FULL, move: 'waiting' }])
  const waiting = await groupText(mounted, 'Working')
  expect(waiting.includes(FULL)).toBe(true)
  expect((await groupText(mounted, 'Waiting on you')).includes(FULL)).toBe(false)
  expect(waiting.includes('waiting · permission prompt')).toBe(true)
  // A waiting card has Dismiss in the menu now (issue 513, S9; C4).
  expect(await has(mounted, 'desktop', 'dismiss-0-alpha')).toBeDefined()
  // A reason outside the fixed set draws a bare waiting.
  liveRows(w, [idRow({ status: 'waiting', waitingFor: 'anything the engine might say' })])
  await poll(w)
  expect(lastLive(w)[0].value).toBe('waiting')
  liveRows(w, [idRow()])
  await poll(w)
  expect(lastLive(w)).toEqual([{ name: 'alpha', value: 'busy', shown: FULL }])
  expect((await groupText(mounted, 'Working')).includes(FULL)).toBe(true)
})

// --- #561: an idle session marks its working card idle ------------------------------

const warnMarks = (nodes: Drawn[]) => nodes.filter(n => n.type === 'Text' && n.text === '○' && n.props.color === 'warning').length
const legendOf = (nodes: Drawn[]) => nodes.map(n => (n.type === 'Text' ? (n.text ?? '') : '')).filter(t => /^[●◐○✓–] \d+ [a-z ]+(  [●◐○✓–] \d+ [a-z ]+)*$/.test(t)).sort((x, y) => y.length - x.length)[0]

for (const surface of SURFACES) {
  test(`561 C1 and C2, ${surface}: a working card whose one session is idle counts as idle with an amber mark under Working, and goes back to working on busy or shell`, async ($, on) => {
    const w = await pane(on, $, surface, w => liveRows(w, [idRow()]))
    let nodes = await drawnOf(mounted)
    expect(legendOf(nodes)).toBe('◐ 4 working')
    expect(warnMarks(nodes)).toBe(0)
    liveRows(w, [idRow({ status: 'idle' })])
    await poll(w)
    expect(lastLive(w)).toEqual([{ name: 'alpha', value: 'idle', shown: FULL, move: 'idle' }])
    nodes = await drawnOf(mounted)
    expect(legendOf(nodes)).toBe('◐ 3 working  ○ 1 idle')
    expect(warnMarks(nodes)).toBe(1)
    expect((await groupText(mounted, 'Working')).includes(FULL)).toBe(true)
    expect(await groupsOf(mounted)).toContain('▾ Working and idle 4')
    if (surface === 'desktop') expect(imageBy(nodes, /^Status:/)?.props.alt).toBe('Status: 3 working, 1 idle')
    else expect(nodes.filter(n => n.type === 'Text' && n.text === '◐').length).toBe(3)
    for (const status of ['busy', 'shell']) {
      liveRows(w, [idRow({ status: 'idle' })])
      await poll(w)
      liveRows(w, [idRow({ status })])
      await poll(w)
      nodes = await drawnOf(mounted)
      expect(legendOf(nodes)).toBe('◐ 4 working')
      expect(warnMarks(nodes)).toBe(0)
    }
  })
}

test('561 C3: a waiting session still marks its card idle', async ($, on) => {
  const w = await pane(on, $, 'terminal', w => liveRows(w, [idRow()]))
  liveRows(w, [idRow({ status: 'waiting', waitingFor: 'permission prompt' })])
  await poll(w)
  const nodes = await drawnOf(mounted)
  expect(legendOf(nodes)).toBe('◐ 3 working  ○ 1 idle')
  // The waiting card draws idle (○, amber) and the other three keep working's glyph (581 C3).
  expect(nodes.filter(n => n.type === 'Text' && n.text === '◐').length).toBe(3)
  expect(warnMarks(nodes)).toBe(1)
  // Its live word still reads waiting with the reason.
  expect((await groupText(mounted, 'Working')).includes('waiting · permission prompt')).toBe(true)
})

for (const [status, word] of [['idle', 'idle'], ['done', 'done'], ['stopped', 'stopped']] as const) {
  test(`561 C3: a ${status} card whose session is idle keeps its own look`, async ($, on) => {
    const w = await grouped(on, $, { cards: [card('alpha', { status, desktopId: DESKTOP })], todos: [] })
    liveRows(w, [idRow({ status: 'idle' })])
    await poll(w)
    expect(lastLive(w)[0].move).toBeUndefined()
    expect(legendOf(await drawnOf(await mountOn($, 'terminal')))?.endsWith(word)).toBe(true)
  })
}

test('561 C4: a card with no session file, or with two sessions sharing its name, is not marked idle', async ($, on) => {
  const w = await pane(on, $, 'terminal', w => liveRows(w, []))
  expect(lastLive(w)).toEqual([])
  liveRows(w, [{ name: 'alpha', status: 'idle', sessionId: S1, cwd: 'C:\\work' }, { name: 'alpha', status: 'idle', sessionId: S2, cwd: 'C:\\work' }])
  await poll(w)
  expect(lastLive(w).every((e: any) => e.move === undefined)).toBe(true)
  expect(legendOf(await drawnOf(mounted))).toBe('◐ 4 working')
})

test('581 C2: a stored card with status idle draws ○ idle under Working and counts as idle', async ($, on) => {
  const w = await grouped(on, $, { cards: [card('alpha')], todos: [] }, (key, value) =>
    key === 'roster' ? { ...value, cards: [card('alpha', { status: 'idle' }), card('beta')] } : value,
  )
  expect((w.roster.at(-1) as any).cards.length).toBe(2)
  const nodes = await drawnOf(await mountOn($, 'terminal'))
  expect(legendOf(nodes)).toBe('◐ 1 working  ○ 1 idle')
  expect(warnMarks(nodes)).toBe(1)
})

for (const surface of SURFACES) {
  test(`581 C2, ${surface}: a roster file that holds the older needs-you draws that card as ○ idle, in the strip, the legend and the alt text`, async ($, on) => {
    const w = world(on, w => {
      w.dirs(BRIGADE)
      w.put(FILE, { type: 'file', data: { text: JSON.stringify({ cards: [card('alpha'), card('beta', { status: 'needs-you' }), card('gamma', { status: 'done' })], todos: [] }) } })
    })
    on('session.receive', (_: any, e: any) => e)
    await start($)
    await brigade($)
    await w.clock.settle()
    const m = await mountOn($, surface)
    const nodes = await drawnOf(m)
    expect(legendOf(nodes)).toBe('◐ 1 working  ○ 1 idle  ✓ 1 done')
    if (surface === 'desktop') expect(imageBy(nodes, /^Status:/)?.props.alt).toBe('Status: 1 working, 1 idle, 1 done')
    expect(warnMarks(nodes)).toBe(1)
    expect((await groupsOf(m)).includes('▾ Working and idle 2')).toBe(true)
    expect((await textOf(m)).toLowerCase().includes('needs you')).toBe(false)
  })
}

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

// --- the pane opens when the head-chef skill loads (#376) ----------------------
//
// A skill.prompt event is raised as the engine raises it: the skill's name (`skill`), its
// text, its frontmatter, its source, the plugin's name for a plugin's skill and
// the file's path. The hook's answer is the text the model reads.
const NOT_OFFERED = 'The Brigade pane is open, but `set_roster` could not be offered; keep no roster.'
const NO_READS = 'The Brigade pane opened without its reads, so `set_roster` is not ready. Ask the owner to type /brigade.'

for (const name of ['head-chef', 'grimoire:head-chef']) {
  test(`C1: the plugin's own head-chef load (named ${name}) opens the pane, starts the reads, offers the tool and appends the ready line`, async ($, on) => {
    const w = world(on, w => {
      w.dirs(BRIGADE)
      w.put(FILE, { type: 'file', data: { text: JSON.stringify(GOOD) } })
    })
    await start($)
    // Every session is offered the lead's tools at its start (GRIM-346); this test counts the offers after it.
    w.registered.length = 0
    const r = await load($, { skill: name })
    expect(w.open).toBe(true)
    expect(rosterOffers(w)).toEqual(['set_roster'])
    expect(added(r)).toBe(READY)
    await w.clock.settle()
    expect(w.files.at(-1)).toBe(FILE)
    expect(w.roster.some(x => JSON.stringify(x).includes('alpha'))).toBe(true)
    expect(w.usageCalls).toBeGreaterThan(0)
  })
}

test("C2: the owner's own copy (source userSettings, no plugin name) opens the pane the same way", async ($, on) => {
  const w = world(on)
  await start($)
  // Every session is offered the lead's tools at its start (GRIM-346); this test counts the offers after it.
  w.registered.length = 0
  const r = await load($, { source: 'userSettings', pluginName: undefined })
  expect(w.open).toBe(true)
  expect(rosterOffers(w)).toEqual(['set_roster'])
  expect(added(r)).toBe(READY)
  await w.clock.settle()
  expect(w.files.at(-1)).toBe(FILE)
})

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
test('C3: a head-chef from anywhere else, or another skill, opens no pane, offers no tool and returns the text unchanged', async ($, on) => {
  const w = world(on)
  await start($)
  // Every session is offered the lead's tools at its start (GRIM-346); this test counts the offers after it.
  w.registered.length = 0
  const asked = w.panesCalls
  for (const [what, over] of NOT_OURS) {
    const r = await load($, over)
    expect(r.text, what).toBe(SKILL_TEXT)
  }
  await w.clock.settle()
  expect(w.open).toBe(false)
  expect(rosterOffers(w)).toEqual([])
  expect(w.usageCalls).toBe(0)
  // No engine call for a load that is not ours.
  expect(w.panesCalls).toBe(asked)
})

// The expected value changed in #380 (spec rev 3, S2.3): a second load with
// the pane open used to add no line and offer nothing, so a lead that loaded
// the skill again kept no tool. It still resets nothing.
test('C4: a second load with the pane open resets nothing, offers the tool again and says the pane was already open', async ($, on) => {
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.put(FILE, { type: 'file', data: { text: JSON.stringify(SEEDED) } })
  })
  on('session.receive', (_: any, e: any) => e)
  await start($)
  await brigade($)
  await w.clock.settle()
  const m = await $.ui.mount({ plugin: 'grimoire', surface: 'desktop', component: 'Pane', requestId: 'brigade', props: PANE_PROPS })
  await m.press({ key: 'pick-0-alpha' })
  await act(m, 'desktop', 'dismiss-1-beta')
  await m.press({ key: 'view-prs' })
  await $.session.receive({ origin: { kind: 'peer' }, text: '<cross-session-message from="alpha">\nfinished\n</cross-session-message>' })
  const mine = (key: string) => w.states.filter(([k]) => k === key)
  const keys = ['view', 'picked', 'dismissed', 'reports']
  const before = keys.map(k => mine(k).length)
  expect(mine('view').at(-1)?.[1]).toBe('"prs"')
  expect(mine('picked').at(-1)?.[1]).toContain('alpha')
  expect(mine('dismissed').at(-1)?.[1]).toContain('beta')
  expect(mine('reports').at(-1)?.[1]).toContain('finished')
  const offers = rosterOffers(w).length
  const r = await load($)
  expect(added(r)).toBe(ALREADY_OPEN)
  expect(keys.map(k => mine(k).length)).toEqual(before)
  expect(rosterOffers(w).length).toBe(offers + 1)
  // The pane closes: the next load opens it clean.
  w.open = false
  const again = await load($)
  expect(added(again)).toBe(READY)
  expect(mine('view').at(-1)?.[1]).toBe('"sessions"')
  for (const k of ['picked', 'dismissed', 'reports']) expect(mine(k).at(-1)?.[1]).toBe('[]')
})

test('C5: the load returns while the first roster read is unanswered, and the pane shows the roster once it is', async ($, on) => {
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

// The expected values changed in #380 (spec rev 3, S2.5 and S2.2): a throw
// after the open used to leave the text unchanged, with a toast alone that
// nobody may see, and an unlisted pane used to add nothing.
test('C6: when the tool cannot be offered the line says so with no error text; when the listed check throws after the open, a line and a toast say so', async ($, on) => {
  const w = world(on)
  w.failRegister = true
  await start($)
  const r = await load($)
  expect(added(r)).toBe(NOT_OFFERED)
  expect(r.text).not.toContain('forced register failure')
  expect(w.toasts).toEqual([])

  // The pane closes, and the next load opens it but cannot list it.
  w.failRegister = false
  w.open = false
  w.failPanes = true
  const q = await load($)
  expect(added(q)).toBe(NO_READS)
  expect(q.text).not.toContain('forced panes failure')
  expect(w.toasts).toEqual(['The Brigade pane opened without its reads. Type /brigade to start them.'])
  expect(rosterOffers(w)).toEqual([])

  // A throw before the open says nothing and opens nothing.
  w.failPanes = false
  w.open = false
  w.failPanesClosed = true
  const early = await load($)
  expect(early.text).toBe(SKILL_TEXT)
  expect(w.toasts.length).toBe(1)
  expect(w.open).toBe(false)

  // A pane the engine does not list yet is offered the tool all the same, with
  // the ready line's not-listed form. The expected value changed in #380 (spec
  // rev 3, S2.2): it used to add no line and offer no tool, which left the
  // field test of 2026-10-24 with no roster tool and nothing said.
  w.failPanesClosed = false
  w.unlisted = true
  const unlisted = await load($)
  expect(added(unlisted)).toBe(READY_UNLISTED)
  expect(rosterOffers(w)).toEqual(['set_roster'])
  await w.clock.settle()
})

// The owner's q5 (a) on #380: a placed pane the engine does not list yet is
// offered the tool, but its reads wait until a turn finds it listed; that turn
// starts them and adds one note that the tool now works, and offers the tool
// no second time.
test('S2.2: a placed pane the engine does not list starts no reads until a turn finds it listed, which says the tool is ready', async ($, on) => {
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.put(FILE, { type: 'file', data: { text: JSON.stringify(GOOD) } })
  })
  await start($)
  // Every session is offered the lead's tools at its start (GRIM-346); this test counts the offers after it.
  w.registered.length = 0
  w.unlisted = true
  expect(added(await load($))).toBe(READY_UNLISTED)
  expect(rosterOffers(w)).toEqual(['set_roster'])
  await w.clock.settle()
  expect(w.usageCalls).toBe(0)
  expect(w.files).toEqual([])
  expect(w.ghCalls).toEqual([])
  w.unlisted = false
  await $.turn.start({ text: 'go on', turnId: 's22' })
  await w.clock.settle()
  expect(w.usageCalls).toBeGreaterThan(0)
  expect(w.files.at(-1)).toBe(FILE)
  expect(rosterOffers(w)).toEqual(['set_roster'])
  expect(w.notes).toEqual([LATE])
})

test('C7: /brigade when the engine opens the pane but never lists it replies that it opened, and offers no tool', async ($, on) => {
  const w = world(on)
  w.unlisted = true
  await start($)
  // Every session is offered the lead's tools at its start (GRIM-346); this test counts the offers after it.
  w.registered.length = 0
  const reply = await brigade($)
  expect(reply.text).toBe('Brigade pane opened.')
  expect(rosterOffers(w)).toEqual([])
})

// The expected values changed in #380 (spec rev 3, S2.4): a load that is not
// placed used to leave the skill text unchanged, with a toast alone, which a
// session started from the phone never shows anyone.
test('C9: when the open answers that the pane is not placed, a skill load starts no reads, offers no tool, says so in a line and toasts /brigade; /brigade then starts them', async ($, on) => {
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.put(FILE, { type: 'file', data: { text: JSON.stringify(GOOD) } })
  })
  w.unplaced = true
  await start($)
  // Every session is offered the lead's tools at its start (GRIM-346); this test counts the offers after it.
  w.registered.length = 0
  const r = await load($)
  expect(added(r)).toBe(NOT_SHOWN)
  await w.clock.settle()
  expect(w.open).toBe(true)
  expect(rosterOffers(w)).toEqual([])
  expect(w.usageCalls).toBe(0)
  expect(w.files).toEqual([])
  expect(w.toasts).toEqual(['The Brigade pane opened but is not shown, so its reads did not start. Type /brigade to show it.'])
  // A second load, with the pane listed but still not placed, says so again and does nothing more.
  const again = await load($)
  expect(added(again)).toBe(NOT_SHOWN)
  expect(w.toasts.length).toBe(1)
  await w.clock.settle()
  expect(w.usageCalls).toBe(0)
  expect(w.files).toEqual([])
  expect(rosterOffers(w)).toEqual([])
  // /brigade, as ever, opens afresh, starts the reads and offers the tool; the engine still
  // answers not placed, so its reply says the pane is open but not shown.
  const reply = await brigade($)
  expect(reply.text).toBe('Brigade pane is open but not shown: the pane is too narrow. `set_roster` is ready: call it with the full roster.')
  await w.clock.settle()
  expect(rosterOffers(w)).toEqual(['set_roster'])
  expect(w.files.at(-1)).toBe(FILE)
})

// --- a load that is not shown is offered the tool once it is (#380) -----------
//
// spec rev 3 on #380, S2.7: a head-chef load whose pane is open but not shown,
// as when a session's first turn comes from the phone over Remote Control,
// leaves a flag. Each turn while it is set looks at the pane once; the turn
// that finds it shown starts the reads, offers the tool and stores one note.

const LATE = 'Brigade (plugin note): The Brigade pane is now shown. `set_roster` is ready: call it with the full roster.'

test('S2.7: a load that is not placed is offered the tool, with one note, at the first turn that finds the pane shown', async ($, on) => {
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.put(FILE, { type: 'file', data: { text: JSON.stringify(GOOD) } })
  })
  w.unplaced = true
  await start($)
  // Every session is offered the lead's tools at its start (GRIM-346); this test counts the offers after it.
  w.registered.length = 0
  expect(added(await load($))).toBe(NOT_SHOWN)
  // Still not shown: the turn looks, and nothing more.
  await turn($)
  await w.clock.settle()
  expect(rosterOffers(w)).toEqual([])
  expect(w.notes).toEqual([])
  // The pane is shown now: this turn starts the reads, offers the tool and says so once.
  w.unplaced = false
  await turn($)
  await w.clock.settle()
  expect(rosterOffers(w)).toEqual(['set_roster'])
  expect(w.notes).toEqual([LATE])
  expect(w.files.at(-1)).toBe(FILE)
  // The flag is clear: a later turn asks the engine nothing.
  const asked = w.panesCalls
  await turn($)
  expect(w.panesCalls).toBe(asked)
  expect(w.notes).toEqual([LATE])
})

test('S2.7: a subagent\'s turn, and any turn with no load waiting, asks the engine nothing', async ($, on) => {
  const w = world(on)
  await start($)
  // Every session is offered the lead's tools at its start (GRIM-346); this test counts the offers after it.
  w.registered.length = 0
  const asked = w.panesCalls
  await turn($)
  expect(w.panesCalls).toBe(asked)
  w.unplaced = true
  await load($)
  const after = w.panesCalls
  w.unplaced = false
  await turn($, { agentId: 'a1' })
  expect(w.panesCalls).toBe(after)
  expect(rosterOffers(w)).toEqual([])
  expect(w.notes).toEqual([])
})

test('S2.7: a load whose reads failed to start is offered the tool at the next turn that finds the pane shown', async ($, on) => {
  const w = world(on)
  await start($)
  // Every session is offered the lead's tools at its start (GRIM-346); this test counts the offers after it.
  w.registered.length = 0
  w.failPanes = true
  expect(added(await load($))).toBe(NO_READS)
  w.failPanes = false
  await turn($)
  await w.clock.settle()
  expect(rosterOffers(w)).toEqual(['set_roster'])
  expect(w.notes).toEqual([LATE])
})

test('S2.7: /brigade, or a turn that finds the pane closed, clears the flag, so no later turn offers the tool or adds a note', async ($, on) => {
  const w = world(on)
  await start($)
  // Every session is offered the lead's tools at its start (GRIM-346); this test counts the offers after it.
  w.registered.length = 0
  w.unplaced = true
  await load($)
  await brigade($)
  w.unplaced = false
  const asked = w.panesCalls
  await turn($)
  expect(w.panesCalls).toBe(asked)
  expect(w.notes).toEqual([])

  // The engine no longer lists the pane: one look clears the flag, and the
  // next turn asks nothing.
  w.open = false
  w.unplaced = true
  await load($)
  w.open = false
  w.unplaced = false
  await turn($)
  const closed = w.panesCalls
  await turn($)
  expect(w.panesCalls).toBe(closed)
  expect(rosterOffers(w)).toEqual(['set_roster'])
  expect(w.notes).toEqual([])
})

test('S2.7: a later load that finds the pane shown clears the flag, so no turn adds the late note', async ($, on) => {
  const w = world(on)
  await start($)
  w.unplaced = true
  await load($)
  w.unplaced = false
  expect(added(await load($))).toBe(ALREADY_OPEN)
  await turn($)
  expect(w.notes).toEqual([])
})

test('S2.7: a late look that throws leaves the turn to go on and the next turn looks again; a failed offer is tried again', async ($, on) => {
  const w = world(on)
  await start($)
  // Every session is offered the lead's tools at its start (GRIM-346); this test counts the offers after it.
  w.registered.length = 0
  w.unplaced = true
  await load($)
  w.unplaced = false
  w.failPanes = true
  expect((await turn($)).turnId).toBeDefined()
  w.failPanes = false
  w.failRegister = true
  await turn($)
  expect(rosterOffers(w)).toEqual([])
  expect(w.notes).toEqual([])
  w.failRegister = false
  await turn($)
  await w.clock.settle()
  expect(rosterOffers(w)).toEqual(['set_roster'])
  expect(w.notes).toEqual([LATE])
})

test('S2.3: a load that finds the pane open but cannot offer the tool says so', async ($, on) => {
  const w = world(on)
  await start($)
  await brigade($)
  w.failRegister = true
  expect(added(await load($))).toBe(NOT_OFFERED)
})

// --- where the security default is seated (#380) -----------------------------
//
// spec rev 3 on #380, S3, as the owner settled it there (q5 and q6): where the
// security default is seated, a user plugin's skill.prompt hook never runs, so
// a head-chef load is seen through the call around it. Each wrapper returns
// the load's own answer. A model's Skill load that ran, with the skill hook
// skipped, opens nothing and stores one fixed note asking for /brigade. Only a
// typed load core answered opens the pane, after the local skill listing
// confirms the copy (tests/brigade-roster-rules.test.mts tests the listing
// check and the two "ran" checks directly).

const NOTE = 'Brigade (plugin note): '
const MODEL_LOAD = `${NOTE}The Brigade pane was not opened, so \`set_roster\` is not ready: in this session a head-chef load the owner did not type opens no pane. Ask the owner to type /brigade.`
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
  const asked = [w.panesCalls, w.usageCalls]
  expect((await skillCall($, 'groundtrack')).text).toBe('Launching skill: groundtrack')
  expect((await skillCall($, 'grimoire:head-chef', { agentId: 'a1' })).text).toBe('Launching skill: grimoire:head-chef')
  expect((await skillCall($, 'other:head-chef')).text).toBe('Launching skill: other:head-chef')
  await w.clock.settle()
  expect([w.panesCalls, w.usageCalls]).toEqual(asked)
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
// the warning, a resume's session.start offers set_roster again while the pane
// is listed, and the roster is named from the live session id. With no
// transcript path the config folder is a stated gap the pane names.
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

test('S3: not seated, a wrapped load opens once through the skill hook and stores no note; a project copy opens nothing', async ($, on) => {
  const w = loads(on, $)
  w.usage = listing([PLUGIN_COPY])
  await start($)
  // Every session is offered the lead's tools at its start (GRIM-346); this test counts the offers after it.
  w.registered.length = 0
  await skillCall($, 'grimoire:head-chef')
  await typed($, 'grimoire:head-chef')
  await w.clock.settle()
  expect(w.open).toBe(true)
  // The first load opened it; the second found it open and offered the tool again.
  expect(rosterOffers(w)).toEqual(['set_roster', 'set_roster'])
  expect(w.notes).toEqual([])

  w.open = false
  w.loadedAs = { source: 'projectSettings', pluginName: undefined }
  await skillCall($, 'head-chef')
  await w.clock.settle()
  expect(w.open).toBe(false)
  expect(rosterOffers(w)).toEqual(['set_roster', 'set_roster'])
  expect(w.notes).toEqual([])
})

// --- the decision log (spec 402, ticket 1) -------------------------------------
//
// log_decision driven as the model calls it, and the Decisions tab drawn and
// pressed as the owner uses it. The files sit in brigade/decisions and
// brigade/marks beside the roster; each test seeds them in the world's file
// system and reads back what was written. Each test names the acceptance
// claim of spec 402 (S7) it backs.
const PEER_LOG = `${DECISIONS}${SEP}${PEER}.json`
const PEER_MARKS = `${MARKS}${SEP}${PEER}.json`
const ARCHIVE_2 = `${ARCHIVE}${SEP}${SID}.2.json`

for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
  test(`claim 1: the Decisions tab shows beside Sessions and Pull requests, and the pane still opens on Sessions (${surface})`, async ($, on) => {
    const w = world(on)
    await start($)
    await brigade($)
    await w.clock.settle()
    setMounted(await $.ui.mount({ plugin: 'grimoire', surface, component: 'Pane', requestId: 'brigade', props: PANE_PROPS }))
    for (const key of ['view-sessions', 'view-prs', 'view-decisions']) expect(await mounted.find({ key })).toBeDefined()
    expect((await mounted.find({ key: 'view-sessions' }))?.props.variant).toBe('primary')
    expect((await mounted.find({ key: 'view-decisions' }))?.props.variant).toBeUndefined()
    await press($, 'view-decisions')
    expect((await mounted.find({ key: 'view-decisions' }))?.props.variant).toBe('primary')
    // A new open starts on Sessions again.
    await brigade($)
    expect((await mounted.find({ key: 'view-sessions' }))?.props.variant).toBe('primary')
  })
}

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

test('an archived entry marked read leaves its part; a flagged one stays', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', w => {
    seed(w, LOG, logText([kept(3, 300)], 4))
    w.dirs(ARCHIVE)
    seed(w, ARCHIVE_1, JSON.stringify({ kind: 'archive', v: 1, next: 3, project: null, entries: [kept(1, 100), kept(2, 200)] }))
  })
  expect(await shows(/^1 of 3$/)).toBe(true)
  await press($, 'dflag-1-100')
  await press($, 'dnext-2-200')
  await w.clock.settle()
  expect(parsed(w, ARCHIVE_1).entries.map((e: any) => e.id)).toEqual(['1'])
  // The flagged archived entry is drawn under Flagged to revisit.
  expect((await textOf(mounted)).includes('Flagged to revisit 1')).toBe(true)
})

test('C100: the report has the archive with the log, its oldest entries while it is over its room, and reading those makes room for the rest', async ($, on) => {
  const why = 'y'.repeat(900)
  const w = await decisionsPane(on, $, 'desktop', w => {
    seed(w, LOG, logText([kept(241, 24100)], 242))
    w.dirs(ARCHIVE)
    seed(w, ARCHIVE_1, JSON.stringify({ kind: 'archive', v: 1, next: 241, project: null, entries: Array.from({ length: 240 }, (_, i) => kept(i + 1, (i + 1) * 100, { why })) }))
  })
  const left = async () => Number(/([0-9]+) archived decision\(s\) left out until you review older ones/.exec(await textOf(mounted))?.[1] ?? 0)
  const before = await left()
  expect(before).toBeGreaterThan(0)
  expect(await shows(new RegExp(`^1 of ${241 - before}$`))).toBe(true)
  // The card shown is one the mod finds by its own files, so the press counts.
  await press($, 'dnext-1-100')
  await w.clock.settle()
  expect(await left()).toBe(before - 1)
  expect(await shows(new RegExp(`^1 of ${241 - before}$`))).toBe(true)
  const [key] = await markAllKeys()
  await press($, String(key))
  await w.clock.settle()
  expect(await left()).toBe(0)
  expect(await shows(new RegExp(`^1 of ${before - 1}$`))).toBe(true)
})

for (const [label, says, line] of [
  ['a service that is not there', UNREACHED, 'Decisions unavailable'],
  ['a snapshot of another version', { header: { schema: 'brigade.view/2' } }, OTHER_VERSION],
] as const) {
  test(`C99: with ${label} from the start, Decisions says one line, draws no decision and no count, and keeps the level`, async ($, on) => {
    const w = await decisionsPane(on, $, 'desktop', w => {
      w.lookSays = says
      seed(w, LOG, logText([kept(1, 100)]))
    })
    const text = await textOf(mounted)
    expect(text).toContain(line)
    for (const none of ['Question 1?', 'unread', 'All caught up', 'No decisions logged yet.', 'History']) expect(text.includes(none)).toBe(false)
    expect(await mounted.find({ key: 'level-2' })).toBeDefined()
    w.lookSays = undefined
    await w.clock.advance(6000)
    const back = await textOf(mounted)
    expect([back.includes('Question 1?'), back.includes('1 decision · 1 unread'), back.includes(line)]).toEqual([true, true, false])
  })
}

test('C99: after a plugin reload Decisions says to restart Claude, and draws no decision', async ($, on) => {
  await decisionsPane(on, $, 'desktop', w => {
    w.pane = () => undefined
    seed(w, LOG, logText([kept(1, 100)]))
  })
  const text = await textOf(mounted)
  expect(text).toContain('Decisions unavailable: the Brigade service gave this pane no key, or its key no longer counts. Restart Claude for a new key.')
  expect(text.includes('Question 1?')).toBe(false)
})

test('C99: a press made while the service is gone is written, and the decisions drawn stay until it answers', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', w => seed(w, LOG, logText([kept(1, 100), kept(2, 200)])))
  w.lookSays = UNREACHED
  await press($, 'dnext-1-100')
  expect(parsed(w, OWN_MARKS).marks.map((m: any) => [m.id, m.state])).toEqual([['1', 'read']])
  expect([await shows(/^1 of 2$/), await shows(/^Decisions unavailable$/)]).toEqual([true, true])
  // The card is still drawn, and a second press on it writes nothing.
  const writes = writesTo(w, OWN_MARKS)
  await press($, 'dnext-1-100')
  expect(writesTo(w, OWN_MARKS)).toBe(writes)
  w.lookSays = undefined
  await w.clock.advance(6000)
  expect([await shows(/^1 of 1$/), await shows(/^Decisions unavailable$/)]).toEqual([true, false])
})

test('C99: the answer of an ask from before a press, come late, does not undo what the press drew', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', w => seed(w, LOG, logText([kept(1, 100), kept(2, 200)])))
  const asks = () => w.paneCalls.filter(c => c.look !== undefined).length
  const before = asks()
  w.holdLook = true
  await w.clock.advance(1500)
  expect(asks()).toBeGreaterThan(before)
  const releaseOld = w.releaseLook
  w.holdLook = false
  const answered = w.lookSays
  await press($, 'dnext-1-100')
  expect(await shows(/^1 of 1$/)).toBe(true)
  w.lookSays = { ...(w.lastView as any), decisions: null }
  releaseOld()
  await w.clock.settle()
  w.lookSays = answered
  expect(await shows(/^1 of 1$/)).toBe(true)
})

test("C99: a press acts on the entry its key names, also when that is no longer the first card or its row has moved", async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', w => seed(w, LOG, logText([kept(1, 100), kept(2, 200), kept(3, 300, { flag: 'Unsure.' }), kept(4, 400, { flag: 'Unsure.' })])))
  await press($, 'grp-d-flagged')
  await press($, 'dfopen-0-3-300')
  await press($, 'dfopen-1-4-400')
  // The service gives nothing new, so what is drawn falls behind what the mod holds.
  w.lookSays = UNREACHED
  await press($, 'dskip-1-100')
  await press($, 'dnext-1-100')
  await press($, 'dunflag-0-3-300')
  await press($, 'dunflag-1-4-400')
  expect(parsed(w, OWN_MARKS).marks.map((m: any) => [m.id, m.state])).toEqual([['1', 'read'], ['3', 'unflagged'], ['4', 'unflagged']])
})

test('C99: a snapshot of a service from before the counts is drawn with what it has', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', w =>
    seed(w, LOG, logText([kept(1, 100), kept(2, 200, { flag: 'Unsure.' }), kept(3, 300, { waiting: true, pick: '' }), kept(4, 400, { source: 'relayed', answers: '3', pick: 'No' })])),
  )
  const old = JSON.parse(JSON.stringify(w.lastView))
  for (const count of ['unread', 'flagged', 'flaggedInAll', 'inAll']) {
    expect(old.decisions.counts[count]).toBeDefined()
    delete old.decisions.counts[count]
  }
  const { counts, history } = old.decisions
  expect(history.some((e: any) => e.answeredBy !== undefined)).toBe(true)
  for (const e of history) delete e.answeredBy
  w.lookSays = old
  await w.clock.advance(6000)
  const text = await textOf(mounted)
  expect(text).toContain(`4 decisions · ${counts.toReviewInAll} unread`)
  expect(text).toContain('Flagged to revisit 1')
  await press($, 'grp-d-history')
  expect(await shows(/^Waits for you$/)).toBe(true)
})

test('C99: decisions that the size left out are told of, in their fold or for the whole section', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', w => seed(w, LOG, logText([kept(1, 100), kept(2, 200, { flag: 'Unsure.' })])))
  await press($, 'grp-d-flagged')
  await press($, 'grp-d-history')
  const lines = async () => {
    await w.clock.advance(6000)
    const text = await textOf(mounted)
    return ['Older flagged decisions are left out until you unflag some.', 'Older decisions are left out. Search to find them.', "Decisions can't be shown: too long."].map(line => text.includes(line))
  }
  expect(await lines()).toEqual([false, false, false])
  const { header, decisions } = w.lastView as any
  const omitted = ['decisions.flagged', 'decisions.history'].map(at => ({ at, kept: 0, total: 2, why: 'cap' }))
  w.lookSays = { ...(w.lastView as any), header: { ...header, omitted }, decisions: { ...decisions, flagged: [], history: [], hasMoreHistory: true } }
  expect(await lines()).toEqual([true, true, false])
  // Asking for more pages would give the same.
  expect(await mounted.find({ key: 'dmore' })).toBeUndefined()
  w.lookSays = { ...(w.lastView as any), header: { ...header, errors: { decisions: 'too long' } }, decisions: null }
  expect(await lines()).toEqual([false, false, true])
})

test('C99: after a clear with the service gone, the decisions of the session before are not drawn, and they are the new one\'s once it answers', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', w => seed(w, LOG, logText([kept(1, 100)])))
  expect(await shows(/^Question 1\?$/)).toBe(true)
  w.pane = asked => (asked.report !== undefined ? UNREACHED : w.serve(asked))
  // First the new session's report alone does not arrive, so a snapshot still comes, and it is of the session before.
  w.lookSays = { ...(w.lastView as any) }
  await switchTo($, w, NEW_SID, 'clear')
  for (const says of [w.lookSays, UNREACHED]) {
    w.lookSays = says
    await w.clock.advance(15000)
    expect([await shows(/^Question 1\?$/), await shows(/^1 decision/), await shows(/^Decisions unavailable$/)]).toEqual([false, false, true])
  }
  w.lookSays = undefined
  w.pane = undefined
  seed(w, `${DECISIONS}${SEP}${NEW_SID}.json`, logText([kept(1, 900, { question: 'Question of the new one?' })]))
  await w.clock.advance(15000)
  expect([await shows(/^Question of the new one\?$/), await shows(/^Decisions unavailable$/)]).toEqual([true, false])
})

test('C99: after a clear between two sessions with no decisions, a service that sees no change has the line that they are unavailable gone within two seconds', async ($, on) => {
  const w = await decisionsPane(on, $)
  expect(await shows(/^No decisions logged yet\.$/)).toBe(true)
  w.lookSays = { unchanged: true }
  await switchTo($, w, NEW_SID, 'clear')
  let told = 0
  for (let i = 0; i < 30; i++) {
    await w.clock.advance(500)
    if (await shows(/^Decisions unavailable$/)) told++
  }
  // From the read of the new session to the first answer after its report, and not until something else draws.
  expect(told).toBeLessThan(4)
  expect(await shows(/^No decisions logged yet\.$/)).toBe(true)
})

test('C99: a search, a skip and more of History go with the ask, and no session id does', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', w => seed(w, LOG, logText(Array.from({ length: 60 }, (_, i) => kept(i + 1, (i + 1) * 100)))))
  const asked = () => JSON.parse((w.paneCalls.filter(c => c.look !== undefined).at(-1) as any).look.asked)
  await press($, 'dskip-1-100')
  expect(asked()).toEqual({ page: 'pane', skipped: ['1 100'] })
  await press($, 'grp-d-history')
  await press($, 'dmore')
  expect(asked()).toEqual({ page: 'pane', skipped: ['1 100'], historyPages: 2 })
  await mounted.input({ key: 'dsearch', text: 'Question 7?', kind: 'change' })
  await w.clock.settle()
  expect(asked()).toEqual({ page: 'pane', skipped: ['1 100'], historyPages: 2, search: 'Question 7?' })
  expect(await shows(/^6 of 60 match$/)).toBe(true)
})

test('a prune whose write fails leaves the mark written and the part as it was', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', w => {
    seed(w, LOG, logText([kept(3, 300)], 4))
    w.dirs(ARCHIVE)
    seed(w, ARCHIVE_1, JSON.stringify({ kind: 'archive', v: 1, next: 3, project: null, entries: [kept(1, 100), kept(2, 200)] }))
  })
  const before = w.text(ARCHIVE_1)
  w.failWriteOnce = ARCHIVE_1
  await press($, 'dnext-1-100')
  await w.clock.settle()
  expect(parsed(w, OWN_MARKS).marks.map((m: any) => [m.id, m.state])).toEqual([['1', 'read']])
  expect(w.text(ARCHIVE_1)).toBe(before)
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

test('claim 6: To review shows the oldest unread entry of this log, with n of N, the level, the id and the writer', async ($, on) => {
  await decisionsPane(on, $, 'desktop', w => {
    seed(w, LOG, logText([kept(1, 100, { question: 'Old question?' }), kept(2, 200, { question: 'Own question?' })]))
  })
  expect(await shows(/^1 of 2$/)).toBe(true)
  expect(await shows(/^at Manual$/)).toBe(true)
  expect(await shows(/^Decision 1$/)).toBe(true)
  expect(await shows(/^lead-a$/)).toBe(true)
  expect(await shows(/^Old question\?$/)).toBe(true)
  expect(await shows(/^Own question\?$/)).toBe(false)
})

test('claim 6: Read, next marks the shown entry read in this session\'s marks file and shows the next; Skip writes no mark', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', w => {
    seed(w, LOG, logText([kept(1, 100, { question: 'First question?' }), kept(2, 200, { question: 'Own question?' }), kept(3, 300, { question: 'Third question?' })]))
  })
  await press($, 'dnext-1-100')
  expect(parsed(w, OWN_MARKS).marks).toEqual([{ log: SID, id: '1', entryAt: 100, state: 'read', at: w.clock.now() }])
  expect(await shows(/^1 of 2$/)).toBe(true)
  expect(await shows(/^Own question\?$/)).toBe(true)
  expect(await shows(/^lead-a$/)).toBe(true)
  const marks = writesTo(w, OWN_MARKS)
  await press($, 'dskip-2-200')
  expect(writesTo(w, OWN_MARKS)).toBe(marks)
  expect(await shows(/^2 of 2$/)).toBe(true)
  expect(await shows(/^Third question\?$/)).toBe(true)
  // Skipping the last wraps to the first.
  await press($, 'dskip-3-300')
  expect(await shows(/^1 of 2$/)).toBe(true)
  expect(writesTo(w, OWN_MARKS)).toBe(marks)
})

// --- spec 444: one lead's log and Mark all as read ---------------------------------
// Issue 509: the label is the same whatever the count; the key's N counts the cards a press clears, a pair as one.
const markAllLabel = async () => {
  const [key] = await markAllKeys()
  return key !== undefined && JSON.stringify((await mounted.find({ key }))?.props).includes('"✓ Mark all as read"')
}
const ALARM_444 = { source: 'alarm', work: 'Autonomy slider', question: 'Autonomy level', options: ['1 Manual', '2 Auto', '3 Turbo'], pick: '3 Turbo', why: 'Changed, not from a press', undo: 'Move the slider in the pane' }
const markAllSeed = (w: World) => {
  seed(w, LOG, logText([
    kept(1, 200, { question: 'Plain one?' }),
    kept(2, 300, { question: 'Plain two?' }),
    kept(3, 400, { question: 'Mine waits?', waiting: true, pick: '' }),
    kept(4, 500, { question: 'Relayed?', source: 'relayed' }),
    kept(5, 600, ALARM_444),
  ]))
}

for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
  test(`issue 466, #496: To review's heading shows one Mark all as read, whose key's N counts the cards it clears (${surface})`, async ($, on) => {
    await decisionsPane(on, $, surface, markAllSeed)
    // Five cards: this log's five entries. The label does not carry the count (issue 509).
    expect(await markAllLabel()).toBe(true)
    expect(await markAllKeys()).toEqual([expect.stringMatching(/^dmarkall-5-[0-9a-f]{16}$/)])
  })
}

test('issue 466: no button when To review is empty; one press marks everything under it in one write, and it stays in History', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', w => {
    seed(w, LOG, logText([]))
  })
  expect((await markAllKeys()).length).toBe(0)
  seed(w, LOG, logText([kept(1, 200, { question: 'Plain one?' }), kept(2, 300, { question: 'Plain two?' }), kept(3, 400, { waiting: true, pick: '' }), kept(4, 500, { source: 'relayed', answers: '3' }), kept(5, 600, ALARM_444)]), 5)
  await w.clock.advance(5000)
  const [key] = await markAllKeys()
  // Four cards: its pair is one.
  expect(key).toMatch(/^dmarkall-4-[0-9a-f]{16}$/)
  const before = writesTo(w, OWN_MARKS)
  const log = w.text(LOG)
  await press($, key as string)
  expect(writesTo(w, OWN_MARKS)).toBe(before + 1)
  // A mark never touches the log, so the waiting entry keeps its answer link.
  expect(w.text(LOG)).toBe(log)
  const marks = parsed(w, OWN_MARKS).marks.map((m: any) => `${m.log === SID ? 'own' : 'peer'} ${m.id} ${m.state}`).sort()
  expect(marks).toEqual(['own 1 read', 'own 2 read', 'own 3 read', 'own 4 read', 'own 5 read'])
  expect((await markAllKeys()).length).toBe(0)
  expect(await shows(/^All caught up/)).toBe(true)
  await press($, 'grp-d-history')
  expect(await shows(/· decision 1$/)).toBe(true)
})

test('issue 509: a search does not narrow the set, and a press marks everything under To review', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', markAllSeed)
  const [whole] = await markAllKeys()
  await mounted.input({ key: 'dsearch', text: 'two', kind: 'change' })
  expect(await markAllLabel()).toBe(true)
  const [key] = await markAllKeys()
  expect(key).toBe(whole)
  await press($, key as string)
  const marks = parsed(w, OWN_MARKS).marks.map((m: any) => `${m.log === SID ? 'own' : 'peer'} ${m.id} ${m.state}`).sort()
  expect(marks).toEqual(['own 1 read', 'own 2 read', 'own 3 read', 'own 4 read', 'own 5 read'])
  // The search is cleared: To review is empty.
  await mounted.input({ key: 'dsearch', text: '', kind: 'change' })
  expect(await markAllKeys()).toEqual([])
  expect(await shows(/^All caught up/)).toBe(true)
})

for (const surface of ['terminal', 'desktop'] as const) {
  test(`issue 509 claims 1 and 4: a lone card holding this session's unanswered waiting entry gets Mark all as read; after a press To review is empty, History says it waits, and a later answer pairs with it (${surface})`, async ($, on) => {
    const w = await decisionsPane(on, $, surface, w => seed(w, LOG, logText([kept(1, 200, { question: 'Mine waits?', waiting: true, pick: '' })])))
    expect(await markAllLabel()).toBe(true)
    const [key] = await markAllKeys()
    expect(key).toMatch(/^dmarkall-1-[0-9a-f]{16}$/)
    await press($, key as string)
    expect(ownMarks(w).map((m: any) => [m.id, m.state])).toEqual([['1', 'read']])
    expect(await markAllKeys()).toEqual([])
    expect(await shows(/^All caught up/)).toBe(true)
    await press($, 'grp-d-history')
    expect(await shows(/^Waits for you$/)).toBe(true)
    // The lead's later answer, naming it, is accepted and History shows it answered.
    seed(w, LOG, logText([kept(1, 200, { question: 'Mine waits?', waiting: true, pick: '' }), kept(2, 300, { question: 'Answer?', source: 'relayed', answers: '1' })]), 9)
    await w.clock.advance(5000)
    expect(await shows(/^Answered, as the lead records it: decision 2$/)).toBe(true)
  })
}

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
  for (const gone of [/^Peer /, /^From another session$/, /^an ended session$/, /other sessions?\b/i, /older log/i, /not shown|not read/i, /ended session/i]) {
    expect(await shows(gone)).toBe(false)
  }
  expect(await shows(/^1 of 1$/)).toBe(true)
  expect(await shows(/^Own plain\?$/)).toBe(true)
  expect(await markAllKeys()).toEqual([expect.stringMatching(/^dmarkall-1-[0-9a-f]{16}$/)])
  // Flagged and History hold none of it.
  await press($, 'grp-d-flagged')
  expect(await mounted.find({ key: 'dfopen-0-6-150' })).toBeUndefined()
  expect(await mounted.find({ key: 'dfopen-0-7-160' })).toBeUndefined()
  await press($, 'grp-d-history')
  expect(await shows(/^Peer /)).toBe(false)
  expect(await mounted.find({ key: 'dopen-0-1-200' })).toBeDefined()
  await press($, (await markAllKeys())[0] as string)
  // The press wrote this session's read mark and nothing else: the seeded peer flag stays as it was.
  expect(ownMarks(w).map((m: any) => `${m.log === SID ? 'own' : 'peer'} ${m.id} ${m.state}`).sort()).toEqual(['own 1 read', 'peer 7 flagged'])
  await w.clock.advance(5000)
  // Byte for byte, and never read by the tab's reads (C6).
  expect(w.text(PEER_LOG)).toBe(peerLog)
  expect(w.text(PEER_MARKS)).toBe(peerMarks)
  expect(readsOf(w, PEER_LOG)).toBe(0)
  expect(readsOf(w, PEER_MARKS)).toBe(0)
})

test('spec 444 claim 8: a press whose set has moved marks nothing: the same key pressed twice marks once', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', markAllSeed)
  const [key] = await markAllKeys()
  const before = writesTo(w, OWN_MARKS)
  await Promise.all([press($, key as string), press($, key as string)])
  expect(writesTo(w, OWN_MARKS)).toBe(before + 1)
  // This log's unanswered waiting entry is taken too (issue 509).
  expect(parsed(w, OWN_MARKS).marks.length).toBe(5)
  expect(await markAllKeys()).toEqual([])
  // An entry that arrives later gets a key of its own, and the new press marks it alone.
  seed(w, LOG, logText([kept(1, 200), kept(2, 300), kept(3, 400, { waiting: true, pick: '' }), kept(4, 500, { source: 'relayed' }), kept(5, 600, ALARM_444), kept(6, 700, { question: 'New plain?' })]), 9)
  await w.clock.advance(5000)
  const [fresh] = await markAllKeys()
  expect(fresh).toMatch(/^dmarkall-1-/)
  expect(fresh).not.toBe(key)
  await press($, fresh as string)
  const marks = parsed(w, OWN_MARKS).marks.map((m: any) => `${m.log === SID ? 'own' : 'peer'} ${m.id} ${m.state}`).sort()
  expect(marks).toEqual(['own 1 read', 'own 2 read', 'own 3 read', 'own 4 read', 'own 5 read', 'own 6 read'])
})

test('spec 444 claim 7: a press adds no plugin-state key, and the hash never reaches a state value', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', markAllSeed)
  const [key] = await markAllKeys()
  const seen = new Set(w.states.map(([k]) => k))
  const from = w.states.length
  await press($, key as string)
  const after = w.states.slice(from)
  expect(after.map(([k]) => k).filter(k => !seen.has(k))).toEqual([])
  expect(after.some(([, v]) => v.includes(String(key).split('-')[2] as string))).toBe(false)
})

test('spec 444 claim 8: a Flag before the press keeps its flag out of the set, and a Read, next after it lands too', async ($, on) => {
  const w = await flagPane(on, $, 'desktop', w => seed(w, LOG, logText([kept(1, 200, { question: 'First?' }), kept(2, 300, { question: 'Second?' })])))
  await press($, 'dflag-1-200')
  const [key] = await markAllKeys()
  expect(key).toMatch(/^dmarkall-1-/)
  await press($, key as string)
  expect(ownMarks(w).map((m: any) => [m.id, m.state])).toEqual([['1', 'flagged'], ['2', 'read']])
  seed(w, LOG, logText([kept(1, 200), kept(2, 300), kept(3, 400, { question: 'Third?' })]), 9)
  await w.clock.advance(5000)
  await press($, 'dnext-3-400')
  expect(ownMarks(w).map((m: any) => m.id)).toEqual(['1', '2', '3'])
  await press($, 'grp-d-flagged')
  expect(await mounted.find({ key: 'dfopen-0-1-200' })).toBeDefined()
})

test('spec 444 claim 4, issue 509 (C5): after a /clear the earlier log is not drawn: the new session starts with its own log alone', async ($, on) => {
  const alarm = { source: 'alarm', work: 'Autonomy slider', question: 'Autonomy level', options: ['1 Manual', '2 Auto', '3 Turbo'], pick: '3 Turbo', why: 'Changed, not from a press', undo: 'Move the slider in the pane' }
  const w = await decisionsPane(on, $, 'desktop', w =>
    seed(w, LOG, logText([kept(1, 100, { question: 'Old waits?', waiting: true, pick: '' }), kept(2, 110, { question: 'Old plain?' }), kept(3, 120, alarm)])),
  )
  expect(await shows(/^Old waits\?$/)).toBe(true)
  // A clear: the engine answers the new session id, and the next read goes under it.
  w.sid = NEW_SID
  await w.clock.advance(5000)
  expect(await shows(/^Old waits\?$/)).toBe(false)
  expect(await shows(/^Waits for you$/)).toBe(false)
  expect(await shows(/^From another session$/)).toBe(false)
  expect(await shows(/other sessions' logs not shown/)).toBe(false)
  expect(await markAllKeys()).toEqual([])
  expect(await shows(/^All caught up/)).toBe(true)
})

test('spec 444 claim 8: a key whose set kept its size but changed its entries marks nothing', async ($, on) => {
  const w = await flagPane(on, $, 'desktop', w => seed(w, LOG, logText([kept(1, 200, { question: 'First?' }), kept(2, 300, { question: 'Second?' })])))
  const [key] = await markAllKeys()
  expect(key).toMatch(/^dmarkall-2-/)
  w.holdWrite = true
  const read = press($, 'dnext-1-200')
  await w.clock.settle()
  const all = press($, key as string)
  await w.clock.settle()
  // While the first write is held, a new plain entry arrives: the set is {2, 3}, the same size as the key's.
  seed(w, LOG, logText([kept(1, 200), kept(2, 300), kept(3, 400, { question: 'New?' })]), 9)
  await w.clock.advance(5000)
  w.holdWrite = false
  w.release()
  await read
  await all
  await w.clock.settle()
  expect(ownMarks(w).map((m: any) => m.id)).toEqual(['1'])
})

test('spec 444 claim 8: a Flag queued just before the press keeps its flag, and the old key marks nothing', async ($, on) => {
  const w = await flagPane(on, $, 'desktop', w => seed(w, LOG, logText([kept(1, 200, { question: 'First?' }), kept(2, 300, { question: 'Second?' })])))
  const [key] = await markAllKeys()
  w.holdWrite = true
  const flag = press($, 'dflag-1-200')
  await w.clock.settle()
  const all = press($, key as string)
  await w.clock.settle()
  w.holdWrite = false
  w.release()
  await flag
  await all
  await w.clock.settle()
  expect(ownMarks(w).map((m: any) => [m.id, m.state])).toEqual([['1', 'flagged']])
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

test('spec 444 claim 9: a Mark all as read whose marks cannot be written changes nothing and says so', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', w => {
    markAllSeed(w)
    seed(w, OWN_MARKS, '{"cards":[],"todos":[]}')
  })
  const [key] = await markAllKeys()
  await press($, key as string)
  expect(w.text(OWN_MARKS)).toBe('{"cards":[],"todos":[]}')
  expect(await shows(/^Not saved: the mark could not be written$/)).toBe(true)
  expect(await markAllLabel()).toBe(true)
})

for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
  test(`spec 444 claim 6: Mark all as read sits last in To review's heading row, at its right (${surface})`, async ($, on) => {
    await decisionsPane(on, $, surface, markAllSeed)
    const rows = (await mounted.findAll({ type: 'Box' })).filter((b: any) => (b.children?.length ?? 0) >= 2 && JSON.stringify(b.children[b.children.length - 1]).includes('dmarkall-'))
    const row: any = rows.sort((a: any, b: any) => JSON.stringify(a).length - JSON.stringify(b).length)[0]
    expect(row).toBeDefined()
    expect(spoken(row.children[0])).toMatch(/^To review/)
    expect(row.children[row.children.length - 1].props.flexShrink).toBe(0)
    // Off the terminal the heading's own box takes the room, which pushes the button to the right.
    if (surface !== 'terminal') expect(row.children[0].props.flexGrow).toBe(1)
  })
}

test('spec 444 claim 9: a Mark all as read whose marks file write fails changes nothing and says so', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', w => {
    markAllSeed(w)
    seed(w, OWN_MARKS, marksText([]))
    w.failWriteOnce = OWN_MARKS
  })
  const [key] = await markAllKeys()
  await press($, key as string)
  expect(w.failWriteOnce).toBeUndefined()
  expect(parsed(w, OWN_MARKS).marks).toEqual([])
  expect(await shows(/^Not saved: the mark could not be written$/)).toBe(true)
  expect(await markAllLabel()).toBe(true)
})

test('spec 444 claim 3: a History row opens from the drawn set', async ($, on) => {
  await decisionsPane(on, $, 'desktop', w => {
    seed(w, LOG, logText([kept(1, 200, { question: 'Mine?' })]))
  })
  await press($, 'grp-d-history')
  const cards = async () => (await mounted.findAll({ type: 'Text', text: /^Mine\?$/ })).length
  const before = await cards()
  await press($, 'dopen-0-1-200')
  expect(await cards()).toBe(before + 1)
})

test('spec 444 claim 7: a skipped entry still counts as shown, so the label counts it and the press marks it', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', w => seed(w, LOG, logText([kept(1, 200, { question: 'One?' }), kept(2, 300, { question: 'Two?' })])))
  await press($, 'dskip-1-200')
  expect(await markAllLabel()).toBe(true)
  const [key] = await markAllKeys()
  await press($, key as string)
  expect(ownMarks(w).map((m: any) => m.id).sort()).toEqual(['1', '2'])
})

test('claim 5: a marks file that fails its check is never overwritten; the press says the mark was not saved', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', w => {
    seed(w, LOG, logText([kept(1, 200)]))
    seed(w, OWN_MARKS, '{"cards":[],"todos":[]}')
  })
  await press($, 'dnext-1-200')
  expect(w.text(OWN_MARKS)).toBe('{"cards":[],"todos":[]}')
  expect(await shows(/^Not saved: the mark could not be written$/)).toBe(true)
  expect(await shows(/^1 of 1$/)).toBe(true)
})

test('claim 7: read marks survive a module reload', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', w => seed(w, LOG, logText([kept(1, 200)])))
  await press($, 'dnext-1-200')
  expect(await shows(/^All caught up/)).toBe(true)
  await ($ as any).session.start({ cwd: 'C:\\work', surface: null, isInteractive: false })
  await w.clock.advance(5000)
  expect(await shows(/^All caught up/)).toBe(true)
})

test('claim 7: a mark dated over two minutes ahead, or for another at, leaves the entry unread', async ($, on) => {
  await decisionsPane(on, $, 'desktop', w => {
    seed(w, LOG, logText([kept(1, 200), kept(2, 300)]))
    seed(w, OWN_MARKS, marksText([{ log: SID, id: '1', entryAt: 200, state: 'read', at: 10_000_000_000_000 }, { log: SID, id: '2', entryAt: 299, state: 'read', at: 5 }]))
  })
  expect(await shows(/^1 of 2$/)).toBe(true)
})

test('claim 8: the search filters To review and History by every word typed', async ($, on) => {
  await decisionsPane(on, $, 'desktop', w => seed(w, LOG, logText([kept(1, 200, { work: 'PR 391', why: 'Alpha reason' }), kept(2, 300, { work: 'PR 392', why: 'Beta reason' })])))
  expect(await shows(/^1 of 2$/)).toBe(true)
  await mounted.input({ key: 'dsearch', text: 'beta 392', kind: 'change' })
  expect(await shows(/^1 of 1$/)).toBe(true)
  expect(await shows(/^Question 2\?$/)).toBe(true)
  await press($, 'grp-d-history')
  expect((await mounted.findAll({ type: 'Button' })).filter((b: any) => String(b.key).startsWith('dopen-')).length).toBe(1)
  await mounted.input({ key: 'dsearch', text: 'beta 391', kind: 'change' })
  expect(await shows(/^No unread decision matches the search\.$/)).toBe(true)
  await press($, 'dsearch-clear')
  expect(await shows(/^1 of 2$/)).toBe(true)
})

test('claim 8: the tab draws no search box on mobile, and one on the terminal', async ($, on) => {
  await decisionsPane(on, $, 'mobile', w => seed(w, LOG, logText([kept(1, 200)])))
  expect(await mounted.find({ type: 'Input' })).toBeUndefined()
  expect(await shows(/^1 of 1$/)).toBe(true)
  await mounted.unmount()
  setMounted(await $.ui.mount({ plugin: 'grimoire', surface: 'terminal', component: 'Pane', requestId: 'brigade', props: PANE_PROPS }))
  expect(await mounted.find({ key: 'dsearch' })).toBeDefined()
})

test('claim 10: an answered pair draws the answer\'s Relayed label and not the waiting entry\'s Lead; a lone Relayed entry draws its own', async ($, on) => {
  await decisionsPane(on, $, 'desktop', w =>
    seed(w, LOG, logText([kept(1, 200, { waiting: true, pick: '' }), kept(2, 300, { source: 'relayed', answers: '1' }), kept(3, 400, { source: 'relayed', question: 'Lone claim?' })])),
  )
  // Since spec 448 this own answered pair draws on one card, the answer's label on it and the waiting entry's none (issue 552).
  expect(await shows(/^Lead$/)).toBe(false)
  expect(await shows(/^Relayed by lead-a$/)).toBe(true)
  // A Relayed entry that answers nothing still draws alone, with its own label.
  await press($, 'dnext-1-200-2-300')
  expect(await shows(/^Lone claim\?$/)).toBe(true)
  expect(await shows(/^Relayed by lead-a$/)).toBe(true)
})

test('claim 10: an unanswered waiting entry draws as Waits for you', async ($, on) => {
  await decisionsPane(on, $, 'desktop', w => seed(w, LOG, logText([kept(1, 200, { waiting: true, pick: '' })])))
  expect(await shows(/^Waits for you$/)).toBe(true)
})

test('claim 13: the pane reads no decision or marks file while it is closed, and a poll over unchanged files reads none', async ($, on) => {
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
  // Closed again: the next tick finds the pane gone and stops, and nothing more is read.
  w.open = false
  await w.clock.advance(5000)
  const reads = w.log.filter(l => l.startsWith('read ')).length
  seed(w, LOG, logText([kept(1, 200)]), 50)
  await w.clock.advance(20000)
  expect(w.log.filter(l => l.startsWith('read ')).length).toBe(reads)
})

test('claim 13: the decisions folder is not listed, so a flood of files in it costs the pane nothing and it still reads its own log', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', w => {
    seed(w, LOG, logText([kept(1, 200, { question: 'Own question?' })]))
    seed(w, PEER_LOG, logText([kept(1, 100, { question: 'Peer question?' })]))
    for (let i = 0; i < 5001; i++) seed(w, `${DECISIONS}${SEP}x${i}.txt`, 'x')
  })
  expect(await shows(/^Own question\?$/)).toBe(true)
  expect(await shows(/^1 of 1$/)).toBe(true)
  expect(await shows(/over 5,000 entries/)).toBe(false)
  expect(readsOf(w, PEER_LOG)).toBe(0)
})

test('claim 13: a flood of files in the marks folder does not stop the pane reading its own marks file', async ($, on) => {
  await decisionsPane(on, $, 'desktop', w => {
    seed(w, LOG, logText([kept(1, 200)]))
    seed(w, OWN_MARKS, marksText([{ log: SID, id: '1', entryAt: 200, state: 'read', at: 5 }]))
    for (let i = 0; i < 5001; i++) seed(w, `${MARKS}${SEP}x${i}.txt`, 'x')
  })
  expect(await shows(/^All caught up/)).toBe(true)
  expect(await shows(/over 5,000 entries/)).toBe(false)
})

test('log_decision, read_autonomy, stop_background_session and read_context are offered on a reload, a head-chef load and the late offer too', async ($, on) => {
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
  // A head-chef load whose pane is not placed offers nothing more yet; the late offer does.
  w.unplaced = true
  await skillCall($, 'grimoire:head-chef')
  await w.clock.settle()
  expect(offers()).toBe(1)
  w.unplaced = false
  await ($ as any).turn.start({ turnId: 't1' })
  await w.clock.settle()
  expect(offers()).toBe(2)
  // A head-chef load that finds the pane open offers it again.
  await skillCall($, 'grimoire:head-chef')
  await w.clock.settle()
  expect(offers()).toBe(3)
  // And so does a reload.
  await ($ as any).session.start({ cwd: 'C:\\work', surface: null, isInteractive: false })
  expect(offers()).toBe(4)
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

test('claim 6: the card draws the entry\'s own level and id', async ($, on) => {
  await decisionsPane(on, $, 'desktop', w => seed(w, LOG, logText([kept(3, 200, { level: 2 })], 4)))
  expect(await shows(/^at Auto$/)).toBe(true)
  expect(await shows(/^Decision 3$/)).toBe(true)
  expect(await shows(/^1 of 1$/)).toBe(true)
})

test('claim 5: a file where the marks folder should be is refused: the press writes nothing and says so', async ($, on) => {
  const w = await decisionsPane(on, $, 'desktop', w => {
    seed(w, LOG, logText([kept(1, 200)]))
    w.drop(MARKS)
    w.put(MARKS, { type: 'file', data: { text: 'x' } })
  })
  await press($, 'dnext-1-200')
  expect(w.text(MARKS)).toBe('x')
  expect(await shows(/^Not saved: the mark could not be written$/)).toBe(true)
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

test('claim 19: History draws at most 50 rows until Show more is pressed', async ($, on) => {
  await decisionsPane(on, $, 'desktop', w => seed(w, LOG, logText(Array.from({ length: 120 }, (_, i) => kept(i + 1, i + 1)))))
  const rows = async () => (await mounted.findAll({ type: 'Button' })).filter((b: any) => String(b.key).startsWith('dopen-')).length
  // Folded by default.
  expect(await rows()).toBe(0)
  await press($, 'grp-d-history')
  expect(await rows()).toBe(50)
  await press($, 'dmore')
  expect(await rows()).toBe(100)
  await press($, 'dmore')
  expect(await rows()).toBe(120)
  expect(await mounted.find({ key: 'dmore' })).toBeUndefined()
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

// --- Flag and Dismiss (spec 402, ticket 2) ----------------------------------------------
//
// Flag on To review's card, Flagged to revisit with its pick boxes and Unflag,
// and the Dismiss island, pressed as the owner uses them. Every press writes
// marks only: each test checks the logs it seeded are left as they were.

for (const surface of ['desktop', 'terminal', 'mobile'] as const) {
  test(`GRIM-73 C2 ${surface}: a Flagged and a History row's headline draws at most two rows, and the dim line under it one`, async ($, on) => {
    const LONG = 'Flagged pick that runs on '.repeat(10).trim()
    // Decision 3 stays unread behind decision 2's card, so History draws its headline in the unread weight.
    const UNREAD = 'Unread pick that runs on '.repeat(10).trim()
    await flagPane(on, $, surface, w =>
      seed(w, LOG, logText([kept(1, 200, { options: [LONG, 'No'], pick: LONG }), kept(2, 300), kept(3, 400, { options: [UNREAD, 'No'], pick: UNREAD })])),
    )
    await press($, 'dflag-1-200')
    for (const group of ['grp-d-flagged', 'grp-d-history']) {
      await press($, group)
      const heads = await mounted.findAll({ type: 'Text', text: LONG })
      expect(heads.length, `${surface} ${group}`).toBeGreaterThan(0)
      for (const h of heads) expect(h.props.maxLines, `${surface} ${group}`).toBe(2)
      if (group === 'grp-d-history') {
        const unread = await mounted.findAll({ type: 'Text', text: UNREAD })
        expect(unread.map((u: any) => [u.props.weight, u.props.maxLines]), surface).toEqual([['medium', 2]])
      }
      const unders = await mounted.findAll({ type: 'Text', text: /· decision 1$/ })
      expect(unders.length, `${surface} ${group}`).toBeGreaterThan(0)
      for (const u of unders) {
        expect(u.props.wrap).toBe(surface === 'desktop' ? undefined : 'truncate-end')
        expect(u.props.maxLines).toBe(1)
      }
      await press($, group)
    }
  })
}

test('claim 9: Flag marks the shown entry flagged, shows the next, and puts it in Flagged, folded at first; the log is unchanged', async ($, on) => {
  const w = await flagPane(on, $, 'desktop', w => seed(w, LOG, logText([kept(1, 200), kept(2, 300)])))
  const before = w.text(LOG)
  expect(await mounted.find({ key: 'dflag-1-200' })).toBeDefined()
  await press($, 'dflag-1-200')
  expect(ownMarks(w)).toEqual([flagMark(SID, '1', 200, 'flagged', w.clock.now())])
  expect(await shows(/^1 of 1$/)).toBe(true)
  expect(await shows(/^Question 2\?$/)).toBe(true)
  expect(await mounted.find({ key: 'dfopen-0-1-200' })).toBeUndefined()
  await press($, 'grp-d-flagged')
  expect(await mounted.find({ key: 'dfopen-0-1-200' })).toBeDefined()
  expect(w.text(LOG)).toBe(before)
  expect(writesTo(w, LOG)).toBe(0)
})

test('claim 9: an opened Flagged row draws the card with Unflag in place of Flag; Unflag takes it out of Flagged, read', async ($, on) => {
  const w = await flagPane(on, $, 'desktop', w => {
    seed(w, LOG, logText([kept(1, 200)]))
    seed(w, OWN_MARKS, marksText([flagMark(SID, '1', 200)]))
  })
  const before = w.text(LOG)
  expect(await shows(/^All caught up/)).toBe(true)
  await press($, 'grp-d-flagged')
  // The folded row: the arrow and the pick in one press, the dim line, and the
  // source over the time.
  expect(await shows(/^▸ $/)).toBe(true)
  expect(await shows(/^Yes$/)).toBe(true)
  expect(await shows(/^lead-a · issue 411 · decision 1$/)).toBe(true)
  expect(await shows(/^Lead$/)).toBe(true)
  expect(await shows(/^1970-01-01 00:00$/)).toBe(true)
  await press($, 'dfopen-0-1-200')
  expect(await shows(/^▾ $/)).toBe(true)
  expect(await shows(/^Question 1\?$/)).toBe(true)
  expect(await mounted.find({ key: 'dunflag-0-1-200' })).toBeDefined()
  const keys = (await mounted.findAll({ type: 'Button' })).map((b: any) => String(b.key))
  expect(keys.filter((k: string) => /^(dflag|dnext|dskip)-/.test(k))).toEqual([])
  await press($, 'dunflag-0-1-200')
  expect(ownMarks(w).at(-1)).toEqual(flagMark(SID, '1', 200, 'unflagged', w.clock.now()))
  expect(await mounted.find({ key: 'dfopen-0-1-200' })).toBeUndefined()
  expect(await shows(/^All caught up/)).toBe(true)
  expect(w.text(LOG)).toBe(before)
})

test('issue 459: a decision the lead logs with a flag goes to Flagged, never To review; its card names the lead\'s reason, and the owner\'s Unflag takes it out', async ($, on) => {
  const w = await flagPane(on, $, 'desktop', () => {})
  const r = await decide($, { ...ENTRY, flag: 'Unsure the tier fits.' })
  const at = parsed(w, LOG).entries[0].at
  // A flag holds nothing: the answer is any entry's.
  expect(r.text).toBe(`Logged decision 1 at ${new Date(at).toISOString()}, at Manual.`)
  expect(parsed(w, LOG).entries[0].flag).toBe('Unsure the tier fits.')
  expect(await shows(/^All caught up/)).toBe(true)
  expect(await mounted.find({ key: `dflag-1-${at}` })).toBeUndefined()
  // The flag is the lead's: no mark was written for it.
  expect(ownMarks(w)).toEqual([])
  await press($, 'grp-d-flagged')
  await press($, `dfopen-0-1-${at}`)
  expect(await shows(/^Flagged by the lead$/)).toBe(true)
  expect(await shows(/^Unsure the tier fits\.$/)).toBe(true)
  await press($, `dunflag-0-1-${at}`)
  expect(ownMarks(w).at(-1)).toEqual(flagMark(SID, '1', at, 'unflagged', w.clock.now()))
  expect(await mounted.find({ key: `dfopen-0-1-${at}` })).toBeUndefined()
  expect(await shows(/^All caught up/)).toBe(true)
})

for (const surface of ['terminal', 'desktop'] as const) {
  test(`claim 9: Dismiss unflags the picked rows and marks them read in one write, and the log still holds every entry (${surface})`, async ($, on) => {
    const w = await flagPane(on, $, surface, w => {
      seed(w, LOG, logText([kept(1, 200), kept(2, 300), kept(3, 400)]))
      seed(w, OWN_MARKS, marksText([flagMark(SID, '1', 200), flagMark(SID, '2', 300), flagMark(SID, '3', 400)]))
    })
    const own = w.text(LOG)
    const states = () => Object.fromEntries(ownMarks(w).map((m: any) => [m.id, m.state]))
    await press($, 'grp-d-flagged')
    expect(await mounted.find({ key: 'dbardismiss' })).toBeUndefined()
    // The pick box is framed on the terminal, as a card's checkbox is there.
    expect((await mounted.find({ key: 'dfpick-0-1-200' }))?.props.plain).toBe(surface === 'terminal' ? undefined : true)
    await press($, 'dfpick-0-1-200')
    await press($, 'dfpick-1-2-300')
    expect(await shows(/^2 selected$/)).toBe(true)
    expect(await mounted.find({ key: 'bardismiss' })).toBeUndefined()
    // A second press on a pick box takes the row out of the pick.
    await press($, 'dfpick-1-2-300')
    expect(await shows(/^1 selected$/)).toBe(true)
    await press($, 'dfpick-1-2-300')
    const writes = writesTo(w, OWN_MARKS)
    await press($, 'dbardismiss')
    expect(writesTo(w, OWN_MARKS)).toBe(writes + 1)
    expect(states()).toEqual({ 1: 'unflagged', 2: 'unflagged', 3: 'flagged' })
    expect(ownMarks(w).filter((m: any) => m.id === '1').at(-1)).toEqual(flagMark(SID, '1', 200, 'unflagged', w.clock.now()))
    expect(await mounted.find({ key: 'dbardismiss' })).toBeUndefined()
    expect(await mounted.find({ key: 'dfopen-0-3-400' })).toBeDefined()
    expect(await mounted.find({ key: 'dfopen-1-2-300' })).toBeUndefined()
    expect(await shows(/^All caught up/)).toBe(true)
    expect(w.text(LOG)).toBe(own)
    // ✕ clears the pick and writes nothing.
    await press($, 'dfpick-0-3-400')
    await press($, 'dbarclear')
    expect(await mounted.find({ key: 'dbardismiss' })).toBeUndefined()
    expect(writesTo(w, OWN_MARKS)).toBe(writes + 1)
  })
}

test('claim 9: a Dismiss leaves out a pick that was unflagged before the press', async ($, on) => {
  const w = await flagPane(on, $, 'desktop', w => {
    seed(w, LOG, logText([kept(1, 200), kept(2, 300)]))
    seed(w, OWN_MARKS, marksText([flagMark(SID, '1', 200), flagMark(SID, '2', 300)]))
  })
  await press($, 'grp-d-flagged')
  await press($, 'dfpick-0-1-200')
  await press($, 'dfpick-1-2-300')
  // Another press of the owner's unflags the second row after it was picked.
  seed(w, OWN_MARKS, marksText([flagMark(SID, '1', 200), flagMark(SID, '2', 300, 'unflagged', 100)]), 9)
  await w.clock.advance(5000)
  await press($, 'dbardismiss')
  expect(ownMarks(w).filter((m: any) => m.id === '1').at(-1)).toEqual(flagMark(SID, '1', 200, 'unflagged', w.clock.now()))
  expect(ownMarks(w).filter((m: any) => m.id === '2')).toEqual([flagMark(SID, '2', 300, 'unflagged', 100)])
})

test('claim 9: the search filters Flagged too', async ($, on) => {
  await flagPane(on, $, 'desktop', w => {
    seed(w, LOG, logText([kept(1, 200, { work: 'PR 391' }), kept(2, 300, { work: 'PR 392' })]))
    seed(w, OWN_MARKS, marksText([flagMark(SID, '1', 200), flagMark(SID, '2', 300)]))
  })
  await press($, 'grp-d-flagged')
  await mounted.input({ key: 'dsearch', text: '392', kind: 'change' })
  const rows = (await mounted.findAll({ type: 'Button' })).map((b: any) => String(b.key)).filter((k: string) => k.startsWith('dfopen-'))
  expect(rows).toEqual(['dfopen-0-2-300'])
})

test('claim 9: an Unflag whose mark cannot be written changes nothing, says so, and keeps the row open', async ($, on) => {
  const w = await flagPane(on, $, 'desktop', w => {
    seed(w, LOG, logText([kept(1, 200, { flag: 'Unsure.' })]))
    seed(w, OWN_MARKS, '{"cards":[],"todos":[]}')
  })
  await press($, 'grp-d-flagged')
  await press($, 'dfopen-0-1-200')
  await press($, 'dfpick-0-1-200')
  await press($, 'dunflag-0-1-200')
  expect(w.text(OWN_MARKS)).toBe('{"cards":[],"todos":[]}')
  expect(await shows(/^Not saved: the mark could not be written$/)).toBe(true)
  expect(await mounted.find({ key: 'dunflag-0-1-200' })).toBeDefined()
  expect(await shows(/^1 selected$/)).toBe(true)
})

test('Flagged draws at most 50 rows until Show more is pressed, so a flood of flags cannot flood the pane', async ($, on) => {
  await flagPane(on, $, 'desktop', w => {
    seed(w, LOG, logText(Array.from({ length: 51 }, (_, i) => kept(i + 1, 200 + i))))
    seed(w, OWN_MARKS, marksText(Array.from({ length: 51 }, (_, i) => flagMark(SID, String(i + 1), 200 + i))))
  })
  await press($, 'grp-d-flagged')
  const rows = async () => (await mounted.findAll({ type: 'Button' })).filter((b: any) => String(b.key).startsWith('dfopen-')).length
  expect(await rows()).toBe(50)
  await press($, 'dfmore')
  expect(await rows()).toBe(51)
  expect(await mounted.find({ key: 'dfmore' })).toBeUndefined()
})

test('claim 9: a Dismiss whose marks cannot be written changes nothing, says so, and keeps the pick', async ($, on) => {
  const w = await flagPane(on, $, 'desktop', w => {
    seed(w, LOG, logText([kept(1, 200, { flag: 'Unsure.' })]))
    seed(w, OWN_MARKS, '{"cards":[],"todos":[]}')
  })
  await press($, 'grp-d-flagged')
  await press($, 'dfpick-0-1-200')
  await press($, 'dbardismiss')
  expect(w.text(OWN_MARKS)).toBe('{"cards":[],"todos":[]}')
  expect(await shows(/^Not saved: the mark could not be written$/)).toBe(true)
  expect(await mounted.find({ key: 'dfopen-0-1-200' })).toBeDefined()
  expect(await shows(/^1 selected$/)).toBe(true)
})
