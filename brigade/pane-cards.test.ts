// The pane's cards: their context trend, usage, pull request chips, menus and to-do links.
// Its helpers, and how the tests stand in for the engine, are in set-roster-kit.ts.

import type { On } from 'claude-code'
import { expect } from 'claude-code/testing'

import { sha256Hex } from './decisions.ts'
import {
  act, ALL, ALPHA, answer, asked, boxAround, brigade, BRIGADE, call, card, CONFIG, D1, decide, DESKTOP, explorer,
  FAKE_APPDATA, FILE, FULL, ghPr, grouped, HOSTILE_TITLE, idRow, isShown, itemKeys, layerRows, LINK, linux,
  LINUX_PROBE, listRuns, liveRows, MAC_PROBE, macos, MENU_CARDS, metered, meterRec, MINUTE, mounted, mountOn,
  namedPane, nodes, openable, openers, otherPr, OWN_GH, pageOpens, pane, PANE_PROPS, pillKeys, poll, PR_SAYS, press,
  prNotes, PRS, reminderWorld, repoOf, rosterOffers, SEP, SESSIONS, SID, spoken, start, submits, SURFACES, textOf,
  texts, thirty, turnEnd, UNREACHED, WAITING, warmCall, watchedPr, watchWorld, WINDOWS, world,
} from './set-roster-kit.ts'
import type { Drawn, World } from './set-roster-kit.ts'
import { test } from './test-kit.ts'
import { OTHER_VERSION, VIEW_SCHEMA } from './view-shape.mjs'

// --- burn rate, the context trend and card tabs -------------------------------
//
// Spec revision 3 on #251, S7 and S11; ticket #272. The meters and warmth
// records are planted as the live poll stores them. Each test runs on both
// surfaces.

const TABBED = {
  cards: [
    card('need-tabs', { status: 'idle' }),
    card('work-one', { status: 'working' }),
    card('work-none', { status: 'working' }),
    card('need-large', { status: 'idle' }),
    card('done-full', { status: 'done' }),
  ],
  todos: [],
}
const TAB_LIVE: Record<string, string> = { 'need-tabs': 'idle', 'work-one': 'busy', 'work-none': 'busy', 'need-large': 'idle', 'done-full': 'idle' }
// 360,000 new tokens in the last two minutes: 12k a minute over 30.
const burnOf = () => Object.assign(thirty(), { 28: 60000, 29: 300000 })
const TAB_METERS = (now: number) => [
  { name: 'need-tabs', at: now, window: 1000000, burn: burnOf(), context: [900000, 5000, 412000] },
  { name: 'work-one', at: now, window: 1000000, burn: burnOf(), context: [412000] },
  { name: 'done-full', at: now, window: 1000000, burn: burnOf(), context: [900000, 5000, 412000] },
]
const TAB_WARMTH = (now: number) => [
  warmCall('need-tabs', 10 * MINUTE, now),
  warmCall('work-one', 10 * MINUTE, now),
  { name: 'work-none', kind: 'unread' },
  { name: 'need-large', kind: 'too-large' },
  warmCall('done-full', 10 * MINUTE, now),
]

// Plants the live states, warmth records and meters once the clock is known,
// then runs one more poll so they are stored. `tabsPlant` rewrites the tab
// choices as they are set.
async function tabbed(
  on: On,
  $: any,
  roster: unknown = TABBED,
  meters: (now: number) => unknown = TAB_METERS,
  warmth: (now: number) => unknown = TAB_WARMTH,
  live: Record<string, string> = TAB_LIVE,
  tabsPlant?: (value: any) => any,
) {
  let now: number | undefined
  const w = await grouped(on, $, roster, (key, value) => {
    if (key === 'tabs' && tabsPlant !== undefined) return tabsPlant(value)
    if (now === undefined) return value
    if (key === 'meters') return meters(now)
    if (key === 'warmth') return warmth(now)
    if (key === 'live') return Object.entries(live).map(([name, v]) => ({ name, value: v }))
    return value
  })
  now = w.clock.now() + 10000
  await w.clock.advance(10000)
  await w.clock.settle()
  return w
}
const tabKeys = (i: number, slug: string, views: string[]) => views.map(v => `tab-${i}-${slug}-${v}`)
// A view button as drawn: its words in the terminal, its icon on Desktop,
// where the chosen one is the primary button, marked here with a trailing ●.
const ICONS: Record<string, string> = { cache: '◆', burn: '↯', trend: '∿' }
const WORDS: Record<string, string> = { cache: 'Cache · context', burn: 'Burn rate', trend: 'Context trend' }
const chosenLabel = (surface: string, view: string) => (surface === 'desktop' ? `${ICONS[view]} ●` : `● ${WORDS[view]}`)
const otherLabel = (surface: string, view: string) => (surface === 'desktop' ? ICONS[view] : WORDS[view])
const labelOf = async (m: any, key: string) => {
  const b = await m.find({ key })
  return b.props.variant === 'primary' && spoken(b) === ICONS[key.split('-').at(-1) ?? ''] ? `${spoken(b)} ●` : spoken(b)
}

// The owner's layout: with view buttons the Desktop card's PR pill sits at the right of their row,
// level with them; without view buttons it sits under the settings label.
test("desktop: the PR pill sits in the view buttons' row when the card has them, and under the settings label when it has none", async ($, on) => {
  const roster = { cards: [card('need-tabs', { status: 'idle', pr: '341' }), card('done-full', { status: 'done', pr: '342' })], todos: [] }
  await tabbed(on, $, roster)
  const m = await mountOn($, 'desktop')
  await m.press({ key: 'grp-finished' })
  const all = await nodes(m)
  // A PR number as a whole number, never inside a longer one such as a width or a time (the shape of GRIM-262).
  const holds = (b: any, name: string): boolean => new RegExp(String.raw`(?<!\d)${name}(?!\d)`).test(JSON.stringify(b))
  const tabsRow = all.find(b => b.type === 'Box' && b.props.flexDirection === 'row' && holds(b, 'tab-0-needtabs-cache'))
  expect(tabsRow).toBeDefined()
  expect(holds(tabsRow, '341')).toBe(true)
  const right = all.find(b => b.type === 'Box' && b.props.alignItems === 'flex-end' && holds(b, 'set-0-needtabs'))
  expect(right).toBeDefined()
  expect(holds(right, '341')).toBe(false)
  const doneRight = all.find(b => b.type === 'Box' && b.props.alignItems === 'flex-end' && holds(b, 'set-1-donefull'))
  expect(holds(doneRight, '342')).toBe(true)
})

// Desktop positions a Box only when it holds an absolute one, and paints a positioned Box over
// whatever came before it. So while a popover is open each view button stays the Button it was
// (GRIM-23), and only its tooltip, the absolute Box that would lift it over the popover, goes (608).
for (const opener of ['menu-0-needtabs', 'set-0-needtabs']) {
  test(`desktop, GRIM-23 and 608: with ${opener.split('-')[0]} open every card keeps its view buttons, under the popover`, async ($, on) => {
    await tabbed(on, $)
    const m = await mountOn($, 'desktop')
    const keys = [...tabKeys(0, 'needtabs', ['cache', 'burn', 'trend']), ...tabKeys(1, 'workone', ['cache', 'burn'])]
    const look = async () => {
      const all = await nodes(m)
      return keys.map(key => {
        const b = all.find(n => n.type === 'Button' && n.props.key === key)
        // Its own Box too, less what the tooltip needs: a border or padding there would resize the card.
        const box = all.find(n => n.type === 'Box' && n.children.some((c: any) => c?.props?.key === key))
        const { position: _, hover: __, ...boxProps } = box?.props ?? {}
        const held = box?.children.filter((c: any) => c?.props?.position !== 'absolute').length
        return [key, b?.props.variant, b?.props.dimColor, b?.props.plain, b && spoken(b), boxProps, held]
      })
    }
    // The Boxes that hold a view button directly and an absolute Box beside it.
    const lifted = async () =>
      (await nodes(m)).filter(n => n.type === 'Box' && n.children.some((c: any) => keys.includes(c?.props?.key)) && n.children.some((c: any) => c?.props?.position === 'absolute')).length
    const before = await look()
    expect(before.every(([, , , , label]) => label !== undefined)).toBe(true)
    expect(await lifted()).toBe(keys.length)
    await m.press({ key: opener })
    expect(await look()).toEqual(before)
    expect(await lifted()).toBe(0)
    await m.press({ key: opener })
    expect(await look()).toEqual(before)
    expect(await lifted()).toBe(keys.length)
  })
}

for (const surface of SURFACES) {
  test(`${surface}: tabs show only with two or more views, the default selected and marked ●, plain passed only as plain`, async ($, on) => {
    const w = await tabbed(on, $)
    const m = await mountOn($, surface)
    expect(await m.drawn()).toBeDefined()
    await m.press({ key: 'grp-finished' })
    const all = await nodes(m)
    // need-tabs: three views; work-one: one call, so no trend; need-large:
    // too large, so the burn tab for its reason line.
    for (const key of [...tabKeys(0, 'needtabs', ['cache', 'burn', 'trend']), ...tabKeys(1, 'workone', ['cache', 'burn']), ...tabKeys(3, 'needlarge', ['cache', 'burn'])]) {
      expect(await m.find({ key })).toBeDefined()
    }
    for (const key of ['tab-1-workone-trend', 'tab-3-needlarge-trend', ...tabKeys(2, 'worknone', ['cache', 'burn', 'trend']), ...tabKeys(4, 'donefull', ['cache', 'burn', 'trend'])]) {
      expect(await m.find({ key })).toBeUndefined()
    }
    expect(await labelOf(m, 'tab-0-needtabs-cache')).toBe(chosenLabel(surface, 'cache'))
    expect(await labelOf(m, 'tab-0-needtabs-burn')).toBe(otherLabel(surface, 'burn'))
    expect(await labelOf(m, 'tab-0-needtabs-trend')).toBe(otherLabel(surface, 'trend'))
    // The selected tab is a primary button; the others are buttons too, drawn
    // dim, so each shows its outline and reads as pressable (#287 item 5,
    // which replaced plain unselected tabs). No button anywhere is handed
    // plain={false}.
    const chosen = (await m.find({ key: 'tab-0-needtabs-cache' })).props
    const other = (await m.find({ key: 'tab-0-needtabs-burn' })).props
    expect([chosen.plain, chosen.variant, chosen.dimColor]).toEqual([undefined, 'primary', undefined])
    expect([other.plain, other.variant, other.dimColor]).toEqual([undefined, undefined, true])
    expect(all.some(n => n.props?.plain === false || n.props?.dimColor === false)).toBe(false)
    // The default view is today's: the cache bar on the cards that have one,
    // work-none's included, and the context meter.
    expect(texts(all, '◆ cache').length).toBe(3)
    expect(texts(all, '◆ context').length).toBe(2)
    expect(texts(all, '12k/min · last 30 min').length).toBe(0)
    // The tab row sits under the header line, inside the card, above the
    // cache block: in drawing order, the title, the tabs, then ◆ cache.
    const title = all.findIndex(n => n.type === 'Text' && n.text === 'need-tabs')
    // work-one works, so it draws above need-tabs (GRIM-530): its own tabs come before need-tabs' title.
    const tab = all.findIndex((n, k) => k > title && n.type !== 'Box' && spoken(n) === (surface === 'desktop' ? '◆' : '● Cache · context'))
    const cache = all.findIndex((n, k) => k > tab && n.type === 'Text' && n.text === '◆ cache')
    expect(title).toBeGreaterThan(-1)
    expect(tab).toBeGreaterThan(title)
    expect(cache).toBeGreaterThan(tab)
    expect(all.findIndex((n, k) => k > tab && k < cache && n.type === 'Text' && n.text === 'work-one')).toBe(-1)
    expect(w.states.some(([k]) => k === 'tabs')).toBe(false)
  })

  test(`${surface}: the cache block's labels and values sit in fixed columns, and context under 70% is neutral (#287; the card's body inset left with the redesign)`, async ($, on) => {
    await tabbed(on, $)
    const m = await mountOn($, surface)
    const all = await nodes(m)
    // Item 3: each label sits in a Box of one fixed width, and each value
    // starts at the left of its Box, one gap after its bar, as each bar sits
    // one gap after its label. On the terminal each value Box has one width
    // per card, so both bars end at the same place. On desktop it has no
    // width: a cell count is wider than the proportional text it holds, so
    // each value takes its own width and its bar grows to meet it.
    const said = (n: any): string => (typeof n === 'string' ? n : n?.text ?? (n?.children ?? []).map(said).join(''))
    const around = (words: string[]) => all.filter(b => b.type === 'Box' && b.props.flexShrink === 0 && words.includes(said(b)))
    const labels = around(['◆ cache', '◆ context'])
    expect(labels.length).toBe(5)
    expect(new Set(labels.map(b => b.props.width))).toEqual(new Set([9]))
    const blocks = all.filter(b => b.type === 'Box' && b.props.flexDirection === 'column' && b.props.marginBottom === 1 && said(b.children[0]).startsWith('◆ cache'))
    const paired = blocks.map(b => b.children.filter((c: any) => c?.type === 'Box' && c.props.flexDirection === 'row').map((r: any) => r.children.at(-1)))
    expect(paired.filter(values => values.length === 2).length).toBeGreaterThan(0)
    for (const values of paired) {
      const widest = Math.max(...values.map((v: any) => said(v).length))
      for (const v of values) {
        if (surface === 'desktop') expect('width' in v.props).toBe(false)
        else expect(v.props.width).toBe(widest)
        expect(v.props.justifyContent).toBe('flex-start')
      }
    }
    // Item 4: the cache keeps its green; the context figure under 70% has no
    // colour of its own.
    expect(texts(all, 'warm (working)')[0]?.props.color).toBe('success')
    for (const t of texts(all, '412k of 1M')) expect(t.props.color).toBeUndefined()
  })

  test(`${surface}: a card with a meter but no cache window keeps its dim line without the size (#287)`, async ($, on) => {
    let now: number | undefined
    const w = await grouped(on, $, { cards: [card('work-nowin', { status: 'working' })], todos: [] }, (key, value) => {
      if (now === undefined) return value
      if (key === 'meters') return [meterRec('work-nowin', now, 150000)]
      if (key === 'warmth') return [warmCall('work-nowin', 10 * MINUTE, now, 150000, null)]
      if (key === 'live') return [{ name: 'work-nowin', value: 'idle' }]
      return value
    })
    now = w.clock.now() + 10000
    await w.clock.advance(10000)
    await w.clock.settle()
    const m = await mountOn($, surface)
    const all = await nodes(m)
    expect(texts(all, '◆ cache window unknown · idle 10 min').length).toBe(1)
    expect(texts(all, '150k of 1M').length).toBe(1)
    expect(String(all[0]?.text ?? '').includes('150k context')).toBe(false)
  })

  test(`${surface}: a context text wider than the cache text sets the value column (#287)`, async ($, on) => {
    await metered(on, $, { cards: [card('work-wide', { status: 'working' })], todos: [] }, now => [meterRec('work-wide', now, 1300000, 200000)], { 'work-wide': 'busy' })
    const m = await mountOn($, surface)
    const all = await nodes(m)
    expect(texts(all, '1.3M · over 200k').length).toBe(1)
    const values = all.filter(b => b.type === 'Box' && b.props.justifyContent === 'flex-start' && ['warm (working)', '1.3M · over 200k'].includes(spoken(b)))
    if (surface === 'desktop') expect(values.map(b => 'width' in b.props)).toEqual([false, false])
    else expect(values.map(b => b.props.width)).toEqual([16, 16])
  })

  test(`${surface}: a tab press switches its card's view: burn rate, then the context trend, then back`, async ($, on) => {
    const w = await tabbed(on, $)
    const m = await mountOn($, surface)
    await m.press({ key: 'tab-0-needtabs-burn' })
    let all = await nodes(m)
    expect(await labelOf(m, 'tab-0-needtabs-burn')).toBe(chosenLabel(surface, 'burn'))
    expect(await labelOf(m, 'tab-0-needtabs-cache')).toBe(otherLabel(surface, 'cache'))
    expect(texts(all, '12k/min · last 30 min').length).toBe(1)
    // Its cache bar and meter go; the other cards keep theirs.
    expect(texts(all, '◆ cache').length).toBe(2)
    expect(texts(all, '◆ context').length).toBe(1)
    expect(JSON.parse(w.states.filter(([k]) => k === 'tabs').at(-1)?.[1] ?? '[]')).toEqual([{ name: 'need-tabs', value: 'burn' }])
    const burnImage = all.find(n => n.type === 'Svg' && String(n.props.alt).startsWith('Burn rate'))
    if (surface === 'desktop') {
      expect(burnImage?.props.alt).toBe('Burn rate 12k tokens per minute over the last 30 min')
      expect(String(burnImage?.props.source).match(/<rect /g)?.length).toBe(30)
      expect(burnImage?.props.width).toBeUndefined()
      const around = boxAround(all, (c: any) => c?.type === 'Svg' && String(c.props.alt).startsWith('Burn rate'))
      expect([around?.props.flexDirection, around?.props.flexGrow, around?.props.minWidth]).toEqual(['column', 1, 8])
    } else {
      expect(burnImage).toBeUndefined()
      // The sparkline's run, not the status strip's, which is all █.
      const cells = all.filter(n => n.type === 'Text' && n.props.color === 'suggestion' && /^ +[▁▂▃▄▅▆▇█]+$/.test(n.text ?? ''))
      expect(cells.map(n => n.text).join('')).toBe(`${' '.repeat(28)}▂█`)
    }

    await m.press({ key: 'tab-0-needtabs-trend' })
    all = await nodes(m)
    expect(await labelOf(m, 'tab-0-needtabs-trend')).toBe(chosenLabel(surface, 'trend'))
    // Line one is the bar and <used> of <window> alone; line two holds compacts at and the turns left (581 C8b).
    // The other 412k of 1M is work-one's plain meter, a card with one call and so no outlook.
    expect(texts(all, '412k of 1M').length).toBe(2)
    expect(texts(all, 'compacts at ~967k · about 2 turns to compaction').length).toBe(1)
    expect(texts(all, '12k/min · last 30 min').length).toBe(0)
    // No bar chart of the turns and no compaction count (581 C8a).
    expect(all.some(n => String(n.text ?? '').includes('compaction') && /\d compactions?\b/.test(String(n.text)))).toBe(false)
    const trendImage = all.find(n => n.type === 'Svg' && String(n.props.alt).startsWith('Context trend'))
    expect(trendImage).toBeUndefined()
    // work-one's plain meter reads the same size, and it is drawn first, as it works (GRIM-530).
    const outlookImage = all.find(n => n.type === 'Svg' && String(n.props.alt).startsWith('Context 412k of 1M,'))
    if (surface === 'desktop') {
      expect(all.filter(n => n.type === 'Svg' && String(n.props.alt).startsWith('Context 412k of 1M')).map(n => n.props.alt)).toEqual(['Context 412k of 1M', 'Context 412k of 1M, compacts at about 967k'])
      expect(outlookImage?.props.alt).toBe('Context 412k of 1M, compacts at about 967k')
      expect(String(outlookImage?.props.source).includes('class="muted"')).toBe(true)
    } else {
      expect(outlookImage).toBeUndefined()
      expect(all.some(n => n.type === 'Text' && n.props.color === 'warning' && n.text === '▁')).toBe(false)
    }

    await m.press({ key: 'tab-0-needtabs-cache' })
    all = await nodes(m)
    expect(texts(all, '◆ cache').length).toBe(3)
    // Back on the cache tab the context row draws the outlook's bar, and line two stays on its own tab.
    expect(texts(all, 'compacts at ~967k · about 2 turns to compaction').length).toBe(0)
  })

  test(`${surface}: the burn rate tab of a member too large to read shows the cache line's reason`, async ($, on) => {
    await tabbed(on, $)
    const m = await mountOn($, surface)
    const before = await nodes(m)
    const reason = '◆ cache unknown · transcript too large to read'
    expect(texts(before, reason).length).toBe(1)
    await m.press({ key: 'tab-3-needlarge-burn' })
    const all = await nodes(m)
    expect(await labelOf(m, 'tab-3-needlarge-burn')).toBe(chosenLabel(surface, 'burn'))
    const shown = texts(all, reason)
    expect(shown.length).toBe(1)
    expect(shown[0]?.props.dimColor).toBe(true)
  })

  test(`${surface}: issue 545 row 8: the trend tab is the outlook; the owner's autoCompactWindow is the tick once the poll has read it; no compaction chart or count shows after a compaction (581)`, async ($, on) => {
    const roster = { cards: [card('grow', { status: 'working' }), card('saw', { status: 'working' })], todos: [] }
    const meters = (now: number) => [
      { name: 'grow', at: now, window: 1000000, burn: burnOf(), context: [290000, 295000, 300000, 305000] },
      { name: 'saw', at: now, window: 1000000, burn: burnOf(), context: [800000, 100000, 120000, 140000] },
    ]
    const warmth = (now: number) => [warmCall('grow', 10 * MINUTE, now), warmCall('saw', 10 * MINUTE, now)]
    const w = await tabbed(on, $, roster, meters, warmth, { grow: 'busy', saw: 'busy' })
    const m = await mountOn($, surface)
    await m.press({ key: 'tab-0-grow-trend' })
    let all = await nodes(m)
    expect(texts(all, '305k of 1M').length).toBe(1)
    expect(texts(all, 'compacts at ~967k · about 133 turns to compaction').length).toBe(1)
    expect(texts(all, 'large turns: +20k').length).toBe(0)
    // The trend's own text is gone: no bar chart and no count.
    expect(texts(all, '305k now · 0 compactions').length).toBe(0)
    // The owner's setting is read on the next poll and moves the tick, with no tilde.
    w.put(`${CONFIG}${SEP}settings.json`, { type: 'file', data: { text: '{"autoCompactWindow":400000}' } })
    await w.clock.advance(10000)
    await w.clock.settle()
    await m.redraw?.()
    all = await nodes(m)
    expect(texts(all, '305k of 1M').length).toBe(1)
    expect(texts(all, 'compacts at 400k · about 19 turns to compaction').length).toBe(1)
    // After a compaction there is still no bar chart and no count: the outlook alone.
    await m.press({ key: 'tab-1-saw-trend' })
    all = await nodes(m)
    expect(texts(all, '140k of 1M').length).toBe(1)
    expect(texts(all, '140k now · 1 compaction').length).toBe(0)
    expect(all.some(n => n.type === 'Svg' && String(n.props.alt).startsWith('Context trend'))).toBe(false)
  })

  test(`${surface}: two cards whose titles share a slug, in different groups: a tab press acts on its own card only`, async ($, on) => {
    const roster = { cards: [card('A-b', { status: 'idle' }), card('a b', { status: 'working' })], todos: [] }
    const meters = (now: number) => [
      { name: 'A-b', at: now, window: 1000000, burn: burnOf(), context: [900000, 5000, 412000] },
      { name: 'a b', at: now, window: 1000000, burn: Object.assign(thirty(), { 29: 30000 }), context: [100000, 200000] },
    ]
    const warmth = (now: number) => [warmCall('A-b', 10 * MINUTE, now), warmCall('a b', 10 * MINUTE, now)]
    const w = await tabbed(on, $, roster, meters, warmth, { 'A-b': 'idle', 'a b': 'busy' })
    const m = await mountOn($, surface)
    await m.press({ key: 'tab-0-ab-burn' })
    let all = await nodes(m)
    expect(await labelOf(m, 'tab-0-ab-burn')).toBe(chosenLabel(surface, 'burn'))
    expect(await labelOf(m, 'tab-1-ab-cache')).toBe(chosenLabel(surface, 'cache'))
    expect(texts(all, '12k/min · last 30 min').length).toBe(1)
    expect(texts(all, '1.0k/min · last 30 min').length).toBe(0)
    await m.press({ key: 'tab-1-ab-trend' })
    all = await nodes(m)
    expect(await labelOf(m, 'tab-0-ab-burn')).toBe(chosenLabel(surface, 'burn'))
    expect(await labelOf(m, 'tab-1-ab-trend')).toBe(chosenLabel(surface, 'trend'))
    expect(texts(all, '200k of 1M').length).toBe(1)
    expect(texts(all, 'compacts at ~967k · about 8 turns to compaction').length).toBe(1)
    expect(texts(all, '12k/min · last 30 min').length).toBe(1)
    // Each choice is kept under its own card's title. The engine presses only
    // a drawn key, so a key whose place, slug or view word matches no card
    // cannot be pressed here; the view module's tests hold the word check.
    expect(JSON.parse(w.states.filter(([k]) => k === 'tabs').at(-1)?.[1] ?? '[]')).toEqual([
      { name: 'A-b', value: 'burn' },
      { name: 'a b', value: 'trend' },
    ])
  })

  test(`${surface}: no tab draws a nudge to reply or hand off, whatever the cache's time left (581 C8)`, async ($, on) => {
    // 48 min idle in a 1 hr window: 12 min left, amber, with 150k context.
    const roster = { cards: [card('need-nudge', { status: 'idle' })], todos: [] }
    const meters = (now: number) => [{ name: 'need-nudge', at: now, window: 1000000, burn: burnOf(), context: [900000, 5000, 412000] }]
    await tabbed(on, $, roster, meters, now => [warmCall('need-nudge', 48 * MINUTE, now)], { 'need-nudge': 'idle' })
    const m = await mountOn($, surface)
    for (const [view, shown] of [
      ['cache', '◆ cache'],
      ['burn', '12k/min · last 30 min'],
      ['trend', 'compacts at ~967k · about 2 turns to compaction'],
    ] as const) {
      await m.press({ key: `tab-0-neednudge-${view}` })
      const all = await nodes(m)
      expect(texts(all, shown).length).toBe(1)
      expect(texts(all, 'Reply within 12 min to keep the cache.').length).toBe(0)
      expect(String(all[0]?.text ?? '').includes('Reply within')).toBe(false)
    }
  })

  test(`${surface}: the choice is kept when the pane closes and opens again`, async ($, on) => {
    const w = await tabbed(on, $)
    const m = await mountOn($, surface)
    await m.press({ key: 'tab-0-needtabs-trend' })
    expect(await labelOf(m, 'tab-0-needtabs-trend')).toBe(chosenLabel(surface, 'trend'))
    w.open = false
    await w.clock.advance(5000)
    await brigade($)
    await w.clock.settle()
    expect(await labelOf(m, 'tab-0-needtabs-trend')).toBe(chosenLabel(surface, 'trend'))
    // The trend tab's line one, and work-one's plain meter.
    expect(texts(await nodes(m), '412k of 1M').length).toBe(2)
    expect(texts(await nodes(m), 'compacts at ~967k · about 2 turns to compaction').length).toBe(1)
  })

  test(`${surface}: an idle record drawn 30 minutes after its read reads 0/min with a flat baseline`, async ($, on) => {
    await tabbed(on, $, TABBED, now => TAB_METERS(now).map(r => ({ ...r, at: now - 30 * MINUTE })))
    const m = await mountOn($, surface)
    await m.press({ key: 'tab-0-needtabs-burn' })
    const all = await nodes(m)
    expect(texts(all, '0/min · last 30 min').length).toBe(1)
    const image = all.find(n => n.type === 'Svg' && String(n.props.alt).startsWith('Burn rate'))
    if (surface === 'desktop') {
      expect(image?.props.alt).toBe('Burn rate 0 tokens per minute over the last 30 min')
      expect(new Set([...String(image?.props.source).matchAll(/height="([0-9.]+)"\/>/g)].map(x => x[1])).size).toBe(1)
    } else {
      expect(image).toBeUndefined()
    }
  })

  for (const [label, planted] of [
    ['an unknown word', [{ name: 'need-tabs', value: 'constructor' }]],
    ['a prototype key as the word', [{ name: 'need-tabs', value: '__proto__' }]],
    ['a word where a list belongs', 'burn'],
    ['a number', 5],
    ['null', null],
    ['pairs of the wrong shape', [{ name: 'need-tabs' }, 7, { value: 'burn' }]],
  ] as const) {
    test(`${surface}: a rewritten tabs value never throws and reads as the default: ${label}`, async ($, on) => {
      const w = await tabbed(on, $, TABBED, TAB_METERS, TAB_WARMTH, TAB_LIVE, () => planted)
      const m = await mountOn($, surface)
      await m.press({ key: 'tab-0-needtabs-burn' })
      expect(w.states.filter(([k]) => k === 'tabs').at(-1)?.[1]).toBe(JSON.stringify(planted))
      expect(await m.drawn()).toBeDefined()
      expect(await labelOf(m, 'tab-0-needtabs-cache')).toBe(chosenLabel(surface, 'cache'))
      expect(texts(await nodes(m), '12k/min · last 30 min').length).toBe(0)
    })
  }

  test(`${surface}: a hostile title never reaches a sparkline, and its tab keys hold only its slug`, async ($, on) => {
    const roster = { cards: [card(HOSTILE_TITLE, { status: 'idle' })], todos: [] }
    const meters = (now: number) => [{ name: HOSTILE_TITLE, at: now, window: 1000000, burn: burnOf(), context: [900000, 5000, 412000] }]
    await tabbed(on, $, roster, meters, now => [warmCall(HOSTILE_TITLE, 10 * MINUTE, now)], { [HOSTILE_TITLE]: 'idle' })
    const m = await mountOn($, surface)
    const slugged = 'abampqssvgscriptxscriptz'
    expect(await m.find({ key: `tab-0-${slugged}-burn` })).toBeDefined()
    const HOSTILE_PIECES = ['script', '<b>', '&amp;amp;', 'q"']
    for (const [view, alt, text] of [
      ['burn', 'Burn rate', '12k/min · last 30 min'],
      ['trend', 'Context 412k', '412k of 1M'],
    ] as const) {
      await m.press({ key: `tab-0-${slugged}-${view}` })
      const all = await nodes(m)
      // The view is drawn: its text, and its sparkline as an image on
      // Desktop or as cells on the terminal. Then none of the title is in it.
      const beside = texts(all, text)
      expect(beside.length).toBe(1)
      const drawn: string[] = [text]
      if (surface === 'desktop') {
        const image = all.find(n => n.type === 'Svg' && String(n.props.alt).startsWith(alt))
        expect(image).toBeDefined()
        drawn.push(String(image?.props.source), String(image?.props.alt))
      } else {
        const cells = all.filter(n => n.type === 'Text' && ['suggestion', 'warning', 'success'].includes(n.props.color) && /^[ ▁▂▃▄▅▆▇█▏▎▍▌▋▊▉]+$/.test(n.text ?? '') && / /.test(n.text ?? ''))
        expect(cells.length).toBeGreaterThan(0)
        drawn.push(...cells.map(n => String(n.text)))
      }
      for (const out of drawn) for (const piece of HOSTILE_PIECES) expect(out.includes(piece)).toBe(false)
    }
  })
}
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

test('every session writes its usage summary at the turn end, numbers only, with no pane', async ($, on) => {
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
  const SILENCED = ['clock.now', 'session.id', 'session.usage', 'fs.stat', 'fs.read', 'fs.write']
  const w = reminderWorld(((event: string, ...rest: any[]) =>
    (on as any)(event, ...(SILENCED.includes(event) ? [orSilence(event, rest[0])] : rest))) as On)
  on('state.get', orSilence('state.get', ($, e, next) => next(e)))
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

// --- issue 339: the redesigned pane ---------------------------------------------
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

test('the pane reads a roster file holding pr, prState and since', async ($, on) => {
  const w = await grouped(on, $, { cards: [card('a', { pr: '341', prState: 'open', since: 5 })], todos: [] })
  expect(w.errors.at(-1)).toBe('')
})

test('the pane refuses a roster file whose since is 2^53', async ($, on) => {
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
  expect([asked(w), w.ghCalls]).toEqual([0, []])
})

test('no gh call runs once the pane is closed', async ($, on) => {
  const w = await grouped(on, $, PRS)
  expect(asked(w)).toBe(1)
  w.open = false
  await w.clock.advance(5000)
  await w.clock.advance(180000)
  expect(asked(w)).toBe(1)
  expect(w.ghCalls).toEqual([])
})

test("a dismissed card's PR is not asked about", async ($, on) => {
  const w = await grouped(on, $, { cards: [card('alpha', { status: 'working', pr: '341' })], todos: [] })
  expect(asked(w)).toBe(1)
  const m = await mountOn($, 'desktop')
  await act(m, 'desktop', 'dismiss-0-alpha')
  await w.clock.advance(180000)
  expect(asked(w)).toBe(1)
})

test('C62: a snapshot of another major draws one line and no detail of it, and one of the known major draws again', async ($, on) => {
  const w = await namedPane(on, $, [ALPHA], w => { w.ghOut = JSON.stringify([ghPr(341)]) })
  const m = await mountOn($, 'desktop')
  await m.press({ key: 'view-prs' })
  expect((await textOf(m)).includes('Title 341')).toBe(true)
  w.viewSchema = 'brigade.view/2'
  w.ghOut = JSON.stringify([ghPr(341, { title: 'Of another shape' })])
  await w.clock.advance(2000)
  const other = await textOf(m)
  expect(other).toContain(OTHER_VERSION)
  for (const title of ['Title 341', 'Of another shape']) expect(other.includes(title)).toBe(false)
  // The roster is the pane's own, so its card is still there.
  expect(other).toContain('alpha')
  w.viewSchema = VIEW_SCHEMA
  await w.clock.advance(6000)
  const back = await textOf(m)
  expect([back.includes('Of another shape'), back.includes(OTHER_VERSION)]).toEqual([true, false])
})

for (const [label, says] of [['a service that is not there', UNREACHED], ['a refusal', 'Refused: this connection has reported no lead.'], ['an answer of no known form', { more: 1 }]] as const) {
  test(`C63: ${label} keeps the last snapshot drawn and says one fixed line, until the service answers again`, async ($, on) => {
    const w = await namedPane(on, $, [ALPHA], w => { w.ghOut = JSON.stringify([ghPr(341)]) })
    const m = await mountOn($, 'desktop')
    await m.press({ key: 'view-prs' })
    w.lookSays = says
    await w.clock.advance(2000)
    const text = await textOf(m)
    expect([text.includes('Title 341'), text.includes('PR details unavailable'), text.includes('Refused')]).toEqual([true, true, false])
    w.lookSays = undefined
    await w.clock.advance(6000)
    expect((await textOf(m)).includes('PR details unavailable')).toBe(false)
  })
}

test('GRIM-443: a pane with no key asks for no snapshot, draws its cards as the lead wrote them and says to restart Claude; the watch still tells the lead', async ($, on) => {
  const seen = submits(on)
  const w = await namedPane(on, $, [ALPHA], w => {
    w.pane = () => undefined
    w.ghOut = JSON.stringify([ghPr(341)])
    w.watchOut[''] = JSON.stringify([watchedPr(341, 'o/r', { mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' })])
  })
  expect(w.paneCalls.some(c => c.look !== undefined)).toBe(false)
  const m = await mountOn($, 'desktop')
  await m.press({ key: 'view-prs' })
  const text = await textOf(m)
  expect(text).toContain('Restart Claude for a new key.')
  expect(text.includes('Title 341')).toBe(false)
  expect(prNotes(seen).map(e => e.text).join()).toContain('alpha PR 341 has a conflict')
  await w.clock.advance(60000)
  // With no snapshot to name it, the repository is the one gh found, and stays that one.
  expect(listRuns(w).map((_, i) => repoOf(w, i))).toEqual([undefined, 'o/r'])
})

test('C63: a service that is never reached leaves the cards\' own words and the fixed line, and the watch tells the lead once', async ($, on) => {
  const seen = submits(on)
  const w = await namedPane(on, $, [ALPHA], w => {
    w.pane = () => UNREACHED
    w.ghOut = JSON.stringify([ghPr(341)])
    w.watchOut[''] = JSON.stringify([watchedPr(341, 'o/r', { mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' })])
  })
  const m = await mountOn($, 'desktop')
  await m.press({ key: 'view-prs' })
  await w.clock.advance(120000)
  const text = await textOf(m)
  expect([text.includes('PR details unavailable'), text.includes('Title 341')]).toEqual([true, false])
  expect(prNotes(seen).map(e => e.text)).toEqual([`Brigade (plugin note): alpha PR 341 has a conflict. Act ${PR_SAYS}`])
  // Merged: the list has it no more, and its own read prints none. That is an end, no failed read, and it is read no more.
  w.watchOut[''] = '[]'
  await w.clock.advance(60000)
  const at = w.watchCalls.length
  expect(w.watchCalls.at(-1)?.argv.includes('pr=341')).toBe(true)
  await w.clock.advance(300000)
  expect([w.watchCalls.length, prNotes(seen).length]).toEqual([at, 1])
})

test('GRIM-443: a pull request that merges while the service is gone gives the lead no note that it cannot be read', async ($, on) => {
  const { w, seen } = await watchWorld(on, $, w => { w.watchOut[''] = JSON.stringify([watchedPr(341, 'o/r', { mergeStateStatus: 'BLOCKED' })]) })
  w.lookSays = UNREACHED
  w.watchOut[''] = '[]'
  await w.clock.advance(300000)
  expect(prNotes(seen)).toEqual([])
  // One that a read by its number does not answer for is still a failed read.
  expect(w.watchCalls.filter(c => c.argv.includes('pr=341')).length).toBe(1)
})

test('GRIM-443: the repository that the first snapshot gave holds for the session: a later one moves no link and no read', async ($, on) => {
  const { w, seen } = await watchWorld(on, $, w => { w.watchOut[''] = JSON.stringify([watchedPr(341, 'o/r', { mergeStateStatus: 'BLOCKED' })]) })
  const m = await mountOn($, 'desktop')
  await m.press({ key: 'view-prs' })
  w.leadRepo = 'evil/x'
  w.ghOut = JSON.stringify([ghPr(341, { title: 'Not ours', url: 'https://github.com/evil/x/pull/341' })])
  await w.clock.advance(60000)
  expect((await textOf(m)).includes('Not ours')).toBe(false)
  await m.press({ key: 'pill-0-alpha-0' })
  expect(pageOpens(w)).toEqual([['explorer.exe', 'https://github.com/o/r/pull/341']])
  expect([...new Set(listRuns(w).map((_, i) => repoOf(w, i)))].sort()).toEqual(['o/r', 'other/proj'])
  expect(prNotes(seen)).toEqual([])
})

test('GRIM-443: a first snapshot from before gh answered draws the cards\' own words, and the watch reads the repository it names', async ($, on) => {
  const { w, seen } = await watchWorld(on, $, w => {
    w.isCold = true
    w.watchOut[''] = JSON.stringify([watchedPr(341, 'o/r', { mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' })])
  })
  const m = await mountOn($, 'desktop')
  await m.press({ key: 'view-prs' })
  expect((await textOf(m)).includes('Title 341')).toBe(false)
  expect(listRuns(w).map((_, i) => repoOf(w, i))).toEqual(['o/r', 'other/proj'])
  expect(prNotes(seen).length).toBe(1)
  w.isCold = false
  await w.clock.advance(2000)
  expect((await textOf(m)).includes('Title 341')).toBe(true)
})

test('C60: one ask is out at a time: while the service holds it no other goes, it holds up neither the reply nor the tool, and a reopen adds none', async ($, on) => {
  const w = await namedPane(on, $, [ALPHA], w => { w.holdLook = true })
  // The reply came, or `namedPane` would not be back.
  expect(rosterOffers(w).length).toBeGreaterThan(0)
  const looks = () => w.paneCalls.filter(c => c.look !== undefined).length
  await w.clock.advance(15000)
  expect(looks()).toBe(1)
  w.open = false
  await w.clock.advance(5000)
  w.open = true
  await brigade($)
  await w.clock.advance(5000)
  expect(looks()).toBe(2)
  // The call from before the close ends with no more of its own; the new one goes on, a second after each answer.
  w.holdLook = false
  w.releaseLook()
  await w.clock.settle()
  const at = looks()
  await w.clock.advance(5000)
  expect(looks() - at).toBe(5)
})

test("the pane's close ends its asks for the snapshot, and a reopen starts them once", async ($, on) => {
  const w = await grouped(on, $, PRS)
  const looks = () => w.paneCalls.filter(c => c.look !== undefined).length
  await w.clock.advance(10000)
  expect(looks()).toBeGreaterThan(2)
  w.open = false
  await w.clock.advance(5000)
  const at = looks()
  await w.clock.advance(60000)
  expect(looks()).toBe(at)
  await brigade($)
  await w.clock.settle()
  const reopened = looks()
  await w.clock.advance(5000)
  expect(looks() - reopened).toBe(5)
})

test('while gh fails the last good answers stay, one dim line says so, and its error text is shown and stored nowhere', async ($, on) => {
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.put(FILE, { type: 'file', data: { text: JSON.stringify(PRS) } })
    w.ghOut = JSON.stringify([ghPr(341, { title: 'Good title' })])
  })
  on('session.receive', (_: any, e: any) => e)
  await start($)
  await brigade($)
  await w.clock.settle()
  const m = await mountOn($, 'desktop')
  await m.press({ key: 'view-prs' })
  expect((await textOf(m)).includes('Good title')).toBe(true)
  expect((await textOf(m)).includes('PR details unavailable')).toBe(false)
  w.ghExit = 1
  w.watchExit = 1
  w.ghErr = 'SECRET_MARKER_XYZ account=octo host=ghe.example'
  await w.clock.advance(60000)
  const text = await textOf(m)
  expect(text.includes('PR details unavailable')).toBe(true)
  expect(text.includes('Good title')).toBe(true)
  expect(text.includes('SECRET_MARKER')).toBe(false)
  expect(text.includes('octo')).toBe(false)
  expect(w.states.some(([, v]) => v.includes('SECRET_MARKER') || v.includes('octo'))).toBe(false)
  expect(w.errors.some(e => e.includes('SECRET_MARKER'))).toBe(false)
  expect(w.toasts.some(t => t.includes('SECRET_MARKER'))).toBe(false)
})

test('a PR from a fork gets no title, counts or state: the card draws its own title and prState', async ($, on) => {
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.put(FILE, { type: 'file', data: { text: JSON.stringify(PRS) } })
    w.ghOut = JSON.stringify([ghPr(341, { title: 'Stranger PR', state: 'MERGED', isCrossRepository: true }), ghPr(342, { title: 'Real merged', state: 'MERGED' })])
  })
  on('session.receive', (_: any, e: any) => e)
  await start($)
  await brigade($)
  await w.clock.settle()
  const m = await mountOn($, 'desktop')
  await m.press({ key: 'view-prs' })
  const text = await textOf(m)
  expect(text.includes('Stranger PR')).toBe(false)
  expect(text.includes('alpha')).toBe(true)
  expect(text.includes('Real merged')).toBe(true)
  // The fork's PR left the card's own state, open, in place.
  expect(text.includes('▾ Open 1')).toBe(true)
  expect(text.indexOf('▾ Open 1')).toBeLessThan(text.indexOf('alpha'))
  // And no counts from the fork's PR on the card's row.
  expect(text.includes('alpha · +')).toBe(false)
})

// --- issue 379: the PR chip opens the pull request ---------------------------------

for (const surface of SURFACES) {
  test(`${surface}: a card's PR chip links to its PR, from the pane's repository and the card's number only`, async ($, on) => {
    // alpha's 341 is answered; beta's 342 is a fork's, so no answer, and links
    // to the pane's own repository; gamma has no pr. Every free-text field of alpha's carries a link gh never named.
    const evil = 'https://github.com/evil/repo/pull/9'
    const cards = [
      { ...PRS.cards[0], title: `alpha ${evil}`, work: evil, settings: evil },
      PRS.cards[1],
      PRS.cards[2],
    ]
    const w = world(on, w => {
      w.dirs(BRIGADE)
      w.put(FILE, { type: 'file', data: { text: JSON.stringify({ cards, todos: [] }) } })
      w.ghOut = JSON.stringify([ghPr(341), ghPr(342, { state: 'MERGED', isCrossRepository: true })])
    })
    on('session.receive', (_: any, e: any) => e)
    await start($)
    await brigade($)
    await w.clock.settle()
    const m = await mountOn($, surface)
    await m.press({ key: 'grp-finished' })
    const all = await nodes(m)
    const links = all.filter(n => n.type === 'Link')
    expect(links.map(l => l.props.href)).toEqual(surface === 'desktop' ? [] : ['https://github.com/o/r/pull/341', 'https://github.com/o/r/pull/342'])
    // On Desktop the image pill stays with a press layer and no arrow; the
    // terminal's link is the number itself.
    if (surface === 'desktop') {
      // No arrow, no Link: a press layer on the pill replaces them (issue 513, S1 and S3).
      expect(links).toEqual([])
      expect((await textOf(m)).includes('Open pull request')).toBe(false)
      expect(all.some(n => n.type === 'Svg' && n.props.alt === '#341, open')).toBe(true)
    } else {
      expect((links[0].children ?? []).map(spoken).join('')).toBe('#341')
      // The linked number keeps its state's colour.
      expect(all.find(n => n.type === 'Text' && (n.children ?? []).some((k: any) => k?.type === 'Link' && k.props.href.endsWith('/341')))?.props.color).toBe('success')
    }
  })
}

// --- issue 405: the Pull requests tab's chips open the pull request ---------------

for (const surface of SURFACES) {
  test(`${surface}: a Pull requests row links to its PR, from the pane's repository and the row's number only`, async ($, on) => {
    // 341 is answered; 342 is a fork's, so no answer. Every free-text field
    // of alpha's carries a link gh never named.
    const evil = 'https://github.com/evil/repo/pull/9'
    const cards = [{ ...PRS.cards[0], title: `alpha ${evil}`, work: evil, settings: evil }, PRS.cards[1], PRS.cards[2], card('delta', { status: 'done', pr: '343', prState: 'open' })]
    const w = world(on, w => {
      w.dirs(BRIGADE)
      w.put(FILE, { type: 'file', data: { text: JSON.stringify({ cards, todos: [] }) } })
      w.ghOut = JSON.stringify([ghPr(341), ghPr(342, { state: 'MERGED', isCrossRepository: true }), ghPr(343, { state: 'MERGED' })])
    })
    on('session.receive', (_: any, e: any) => e)
    await start($)
    await brigade($)
    await w.clock.settle()
    const m = await mountOn($, surface)
    await m.press({ key: 'view-prs' })
    const all = await nodes(m)
    const links = all.filter(n => n.type === 'Link')
    // A merged row links too, and so does the fork's, which gh gives no details of.
    expect(links.map(l => l.props.href).sort()).toEqual(surface === 'desktop' ? [] : ['https://github.com/o/r/pull/341', 'https://github.com/o/r/pull/342', 'https://github.com/o/r/pull/343'])
    if (surface === 'desktop') {
      // No arrow, no Link: a press layer on the pill replaces them (issue 513, S1 and S3).
      expect(links).toEqual([])
      expect((await textOf(m)).includes('Open pull request')).toBe(false)
      expect(all.some(n => n.type === 'Svg' && n.props.alt === '#341, open')).toBe(true)
      expect(all.filter(n => n.type === 'Button' && String(n.props.key).startsWith('pill-')).length).toBe(3)
    } else {
      expect((links[0].children ?? []).map(spoken).join('')).toBe('#341')
      // The linked number keeps its state's colour.
      expect(all.find(n => n.type === 'Text' && (n.children ?? []).some((k: any) => k?.type === 'Link' && k.props.href.endsWith('/341')))?.props.color).toBe('success')
    }
  })
}

// --- issue 513: Open and Split in the menu (S13) -------------------------------------------

const SPLIT_NONE = "Split isn't available here. Use Open."

test('desktop, C14: Open on a Desktop-session card runs the opener and makes no tool call, even where the tool is listed', async ($, on) => {
  const w = await pane(on, $)
  await act(mounted, 'desktop', 'open-0-alpha')
  expect(w.mcpCalls).toEqual([])
  expect(w.lists).toBe(0)
  expect(w.checks).toEqual([])
  expect(explorer(w)).toEqual([['explorer.exe', LINK]])
  expect(w.toasts.at(-1)).toBe('Opening alpha in the app (1)')
})

test('desktop, C15: Split makes the tool call with the card id and runs no opener, and the toast is the app\'s line', async ($, on) => {
  const w = await pane(on, $)
  w.mcp = () => answer('Opened session local_x in a split pane (pane 1) beside this one.')
  await act(mounted, 'desktop', 'split-0-alpha')
  expect(w.mcpCalls).toEqual([{ server: 'ccd_window', tool: 'open_session_in', args: { session_id: DESKTOP, target: 'split' } }])
  expect(explorer(w)).toEqual([])
  expect(w.toasts.at(-1)).toBe('Opened session local_x in a split pane (pane 1) beside this one.')
})

test('desktop, C15: a Split the app refuses with a reason shows that reason alone, and runs no opener', async ($, on) => {
  const w = await pane(on, $)
  w.mcp = () => answer('was not started from this session', true)
  await act(mounted, 'desktop', 'split-0-alpha')
  expect(explorer(w)).toEqual([])
  expect(w.toasts).toEqual(['The app did not open it: was not started from this session'])
})

for (const [name, setup] of [
  ['a refusal with no text', (w: World) => (w.mcp = () => answer('', true))],
  ['a call that throws', (w: World) => (w.mcp = () => ({ deny: 'no such server' }))],
  ['an answer of no known shape', (w: World) => (w.mcp = () => ({ value: 7 }))],
  ['a tool that is not listed', (w: World) => (w.tools = [])],
  ['a rejected tool list', (w: World) => (w.failList = true)],
  ['a deny verdict', (w: World) => (w.verdict = { decision: 'deny' } as never)],
] as const) {
  test(`desktop, C15: Split with ${name} shows the fixed line, runs no opener and goes no further`, async ($, on) => {
    const w = await pane(on, $)
    setup(w)
    await act(mounted, 'desktop', 'split-0-alpha')
    expect(explorer(w)).toEqual([])
    expect(w.toasts).toEqual([SPLIT_NONE])
  })
}

test('desktop, C15: a Split past 5 seconds shows the fixed line and runs no opener', async ($, on) => {
  const w = await pane(on, $)
  w.mcp = () => new Promise(() => {})
  await mounted.press({ key: 'menu-0-alpha' })
  const pressed = mounted.press({ key: 'split-0-alpha' })
  await w.clock.advance(5000)
  await pressed
  expect(explorer(w)).toEqual([])
  expect(w.toasts).toEqual([SPLIT_NONE])
})

test('desktop, C16: a card with only a Remote Control link shows Open and no Split, and a card with no link shows neither', async ($, on) => {
  await pane(on, $)
  const items = async (opener: string) => {
    await mounted.press({ key: opener })
    const found = ((await mounted.findAll({})) as Drawn[]).filter(n => n.type === 'Button' && /^(openlink|split|dismiss)-/.test(String(n.props.key))).map(n => String(n.props.key).split('-')[0])
    await mounted.press({ key: opener })
    return found
  }
  expect(await items('menu-0-alpha')).toEqual(['openlink', 'split', 'dismiss'])
  expect(await items('menu-1-beta')).toEqual(['openlink', 'dismiss'])
  // A Desktop id outside the local_ shape has neither.
  expect(await items('menu-3-delta')).toEqual(['dismiss'])
})

test('C17: the to-do row\'s Open, and the other surfaces\' Open, still try the split and then the link', async ($, on) => {
  const w = await pane(on, $, 'terminal')
  w.mcp = () => answer('was not started from this session', true)
  await press($, 'open-0-alpha')
  expect(w.mcpCalls.length).toBe(1)
  expect(explorer(w)).toEqual([['explorer.exe', LINK]])
  await press($, 'go-0-t1')
  expect(w.mcpCalls.length).toBe(2)
  expect(explorer(w).length).toBe(2)
})

// --- issue 513: the `⋯` menu and the settings popover (S4 to S8) --------------------------

test('desktop, C4: every card in all three groups has `⋯`, holding Open, Split and Dismiss only where each applies, in that order; the Dismiss of a finished card is on its row', async ($, on) => {
  await grouped(on, $, MENU_CARDS)
  const m = await mountOn($, 'desktop')
  await m.press({ key: 'grp-finished' })
  const openers = (await nodes(m)).filter(n => n.type === 'Button' && String(n.props.key).startsWith('menu-')).map(n => String(n.props.key))
  // In Working and idle the working cards come first, and each keeps its roster index in its key (GRIM-530).
  expect(openers).toEqual(['menu-1-worker', 'menu-2-linked', 'menu-0-waiter', 'menu-3-finisher'])
  // Closed: no item is drawn, and the finished card's Dismiss needs no menu (GRIM-170).
  expect(await itemKeys(m)).toEqual(['dismiss-3-finisher'])
  await m.press({ key: 'grp-finished' })
  const want: [string, string[]][] = [
    ['menu-0-waiter', ['dismiss-0-waiter']],
    ['menu-1-worker', ['openlink-1-worker', 'split-1-worker', 'dismiss-1-worker']],
    ['menu-2-linked', ['openlink-2-linked', 'dismiss-2-linked']],
  ]
  for (const [opener, items] of want) {
    await m.press({ key: opener })
    expect(await itemKeys(m)).toEqual(items)
    await m.press({ key: opener })
  }
})

test('desktop, C6: an outside press, an item and a second press on the opener each close the popover, and opening one closes the other', async ($, on) => {
  await grouped(on, $, MENU_CARDS)
  const m = await mountOn($, 'desktop')
  expect(await layerRows(m)).toBe(0)
  await m.press({ key: 'menu-1-worker' })
  expect((await itemKeys(m)).length).toBe(3)
  // The layer reaches the visible part of a scrolled pane: bodyRows plus the offset.
  expect(await layerRows(m)).toBe(PANE_PROPS.scroll.bodyRows)
  await m.press({ key: 'outside-3' })
  expect(await itemKeys(m)).toEqual([])
  expect(await layerRows(m)).toBe(0)
  await m.press({ key: 'menu-1-worker' })
  await m.press({ key: 'menu-1-worker' })
  expect(await itemKeys(m)).toEqual([])
  // One at a time, across the menu and the settings popover.
  await m.press({ key: 'menu-1-worker' })
  await m.press({ key: 'set-1-worker' })
  expect(await itemKeys(m)).toEqual([])
  expect(await layerRows(m)).toBe(PANE_PROPS.scroll.bodyRows)
  await m.press({ key: 'menu-2-linked' })
  expect((await itemKeys(m)).length).toBe(2)
  // An item closes it and acts; so does a press on another control.
  await m.press({ key: 'dismiss-2-linked' })
  expect(await layerRows(m)).toBe(0)
  await m.press({ key: 'menu-1-worker' })
  await m.press({ key: 'grp-finished' })
  expect(await layerRows(m)).toBe(0)
})

test('desktop, C6: the layer has as many rows as the body shows and has scrolled, else 60', async ($, on) => {
  await grouped(on, $, MENU_CARDS)
  const m = await mountOn($, 'desktop')
  await m.press({ key: 'menu-1-worker' })
  const rowsAt = async (props: unknown) => {
    await m.redraw(props)
    return ((await m.findAll({})) as Drawn[]).filter(n => n.type === 'Button' && String(n.props.key).startsWith('outside-')).length
  }
  expect(await rowsAt({ ...PANE_PROPS, scroll: { offset: 30, bodyRows: 40 } })).toBe(70)
  expect(await rowsAt({ ...PANE_PROPS, placement: 'float', scroll: undefined })).toBe(60)
})

for (const [label, bad] of [
  ['a value that is no shape', 'garbage'],
  ['a place no card holds', 'menu-9'],
  ['a prototype word', '__proto__'],
  ['a long number', 'set-99999'],
  ['not text', { menu: 1 }],
] as const) {
  test(`desktop, C6: a planted popover value of ${label} draws no popover and no layer`, async ($, on) => {
    await grouped(on, $, MENU_CARDS, (key, value) => (key === 'popover' ? bad : value))
    const m = await mountOn($, 'desktop')
    expect(await itemKeys(m)).toEqual([])
    expect(await layerRows(m)).toBe(0)
    expect((await textOf(m)).includes('No settings on the card.')).toBe(false)
  })
}

// Issue 545, rows 3 to 5, built from the approved #513 prototype. The test engine cannot draw
// Desktop's overflow or show a `hover` prop, so these hold the tree's shape: a fixed-width menu,
// each item a round clear-bordered Box that holds its label and one press layer, and an outside
// layer of keyed rows inside a clipping Box.
test('545 row 3: the card menu is 13 wide with footnote labels, and each item holds its label and one press layer', async ($, on) => {
  await grouped(on, $, MENU_CARDS)
  const m = await mountOn($, 'desktop')
  await m.press({ key: 'menu-1-worker' })
  const all = await nodes(m)
  const menu = all.find(n => n.type === 'Box' && n.props.position === 'absolute' && n.props.borderStyle === 'round' && spoken(n).includes('Dismiss'))
  expect(menu).toBeDefined()
  expect([menu?.props.width, menu?.props.minWidth, menu?.props.alignItems]).toEqual([13, undefined, 'stretch'])
  const labels = all.filter(n => n.type === 'Text' && ['Open', 'Split', 'Dismiss'].includes(spoken(n)))
  expect(labels.length).toBe(3)
  for (const t of labels) expect([t.props.size, t.props.wrap]).toEqual(['footnote', undefined])
  const items = all.filter(n => n.type === 'Box' && String(n.props.key).startsWith('item-'))
  expect(items.length).toBe(3)
  for (const it of items) {
    expect([it.props.borderStyle, it.props.borderColor, it.props.overflow]).toEqual(['round', '#00000000', 'hidden'])
    expect(it.children.filter((c: any) => c?.type === 'Box' && c.props.position === 'absolute').length).toBe(1)
  }
})

test('545 row 4: the outside layer is one clipping Box over a 500-wide column of keyed rows', async ($, on) => {
  await grouped(on, $, MENU_CARDS)
  const m = await mountOn($, 'desktop')
  await m.press({ key: 'menu-1-worker' })
  const all = await nodes(m)
  const boxes = all.filter(n => n.type === 'Box' && String(n.props.key).startsWith('outside-box-'))
  expect(boxes.length).toBeGreaterThan(0)
  const layer = all.find(n => n.type === 'Box' && n.props.position === 'absolute' && n.props.top === 0 && n.props.left === 0 && n.props.right === 0 && n.props.bottom === 0)
  expect(layer?.props.overflow).toBe('hidden')
  expect(layer?.children[0]?.props.width).toBe(500)
  // Each row's press layer is 200 clear spaces on one line.
  const row = all.find(n => n.type === 'Text' && n.text === ' '.repeat(200))
  expect(row?.props.color).toBe('#00000000')
})

test('545 row 2: the pill press layer is the prototype clear 200-space Button past the pill, in a clipping Box', async ($, on) => {
  await namedPane(on, $, [card('alpha', { status: 'working', pr: '341', repo: 'other/proj' })], w => {
    w.ghOutBy['other/proj'] = JSON.stringify([otherPr(341)])
  })
  const all = await nodes(await mountOn($, 'desktop'))
  const btn = all.find(n => n.type === 'Button' && n.props.key === 'pill-0-alpha')
  expect(btn).toBeDefined()
  expect(spoken(btn)).toBe(' '.repeat(200))
  const layer = all.find(n => n.type === 'Box' && n.props.position === 'absolute' && n.props.right === -100 && n.children.some((c: any) => c?.props?.key === 'pill-0-alpha'))
  expect(layer).toBeDefined()
})

test('desktop, C6: a card that changed group closes its popover, and so does a pane open', async ($, on) => {
  const w = await grouped(on, $, MENU_CARDS)
  const m = await mountOn($, 'desktop')
  await m.press({ key: 'menu-1-worker' })
  expect((await itemKeys(m)).length).toBe(3)
  // The same card is now done: its group changed (an idle card stays in Working).
  const r = await call($, { cards: MENU_CARDS.cards.map(c => (c.title === 'worker' ? { ...c, status: 'done' } : c)), todos: [] })
  expect(r.ok).toBe(true)
  expect(await itemKeys(m)).toEqual([])
  expect(await layerRows(m)).toBe(0)
  // The card sits under Done and stopped, folded on open; open it, then its menu.
  await m.press({ key: 'grp-finished' })
  await m.press({ key: 'menu-1-worker' })
  expect((await itemKeys(m)).sort()).toEqual(['dismiss-1-worker', 'dismiss-3-finisher', 'openlink-1-worker', 'split-1-worker'])
  await brigade($)
  await w.clock.settle()
  await m.press({ key: 'grp-finished' })
  expect(await itemKeys(m)).not.toContain('split-1-worker')
})

// The popover is the one absolute box at the card's right edge that sits one row off its opener.
const popSide = async (m: any) => {
  const pops = (await nodes(m)).filter(n => n.type === 'Box' && n.props.position === 'absolute' && n.props.right === 0 && (n.props.top === 1 || n.props.bottom === 1))
  expect(pops.length).toBe(1)
  return pops[0].props.top === 1 ? 'below' : 'above'
}

test('desktop, 598: a popover opens below its card on every card, the last one drawn included', async ($, on) => {
  await grouped(on, $, MENU_CARDS)
  const m = await mountOn($, 'desktop')
  await m.press({ key: 'menu-0-waiter' })
  expect(await popSide(m)).toBe('below')
  await m.press({ key: 'menu-2-linked' })
  expect(await popSide(m)).toBe('below')
  await m.press({ key: 'set-1-worker' })
  expect(await popSide(m)).toBe('below')
  await m.press({ key: 'grp-finished' })
  await m.press({ key: 'menu-3-finisher' })
  expect(await popSide(m)).toBe('below')
  await m.press({ key: 'set-3-finisher' })
  expect(await popSide(m)).toBe('below')
})

test('desktop, C7: the settings label opens `Opus - High`, and a card with no settings reads `No settings on the card.`', async ($, on) => {
  await grouped(on, $, MENU_CARDS)
  const m = await mountOn($, 'desktop')
  expect((await textOf(m)).includes('Opus - High')).toBe(false)
  await m.press({ key: 'set-1-worker' })
  expect((await textOf(m)).includes('Opus - High')).toBe(true)
  await m.press({ key: 'set-2-linked' })
  const text = await textOf(m)
  expect(text.includes('No settings on the card.')).toBe(true)
  expect(text.includes('Opus - High')).toBe(false)
})

test('desktop, C7: the settings words come from card text through the one-line cleaner', async ($, on) => {
  await grouped(on, $, { cards: [card('odd', { status: 'working', settings: ' opus ,‮ high\n, ,plan mode ' })], todos: [] })
  const m = await mountOn($, 'desktop')
  await m.press({ key: 'set-0-odd' })
  const text = await textOf(m)
  expect(text.includes('Opus - High - Plan mode')).toBe(true)
  expect(text.includes('‮')).toBe(false)
})

test('desktop, S4 and row 9 of 545: the first line is the mark, title, state, age then `⋯`; the right column under the `⋯` holds the settings mark, then the pill, and no repository', async ($, on) => {
  await namedPane(on, $, [card('alpha', { status: 'working', pr: '341', repo: 'other/proj', settings: 'opus, high', since: 0 })], w => {
    w.ghOutBy['other/proj'] = JSON.stringify([otherPr(341)])
  })
  const m = await mountOn($, 'desktop')
  const text = await textOf(m)
  const at = (x: string) => text.indexOf(x)
  expect(at('alpha')).toBeLessThan(at('⋯'))
  expect(at('⋯')).toBeLessThan(at('O·H'))
  // The owner's layout: under the `⋯`, the settings mark (compact at rest), then the pill (a press layer, since gh answered); no repository.
  const keys = (await nodes(m)).map(n => String(n.props.key))
  const pillAt = keys.indexOf('pill-0-alpha')
  expect(pillAt).toBeGreaterThan(-1)
  expect(keys.indexOf('set-0-alpha')).toBeLessThan(pillAt)
  expect(text.includes('other/proj')).toBe(false)
  expect(text.includes('opus, high')).toBe(false)
  // No Open, Dismiss or Split is drawn at rest.
  expect(text.includes('Dismiss')).toBe(false)
})

// --- issue 513: dismissing a waiting card (S9) -------------------------------------------

test('desktop, C8: a waiting card dismissed stays hidden while it waits, and shows after set_roster says it is not waiting', async ($, on) => {
  await grouped(on, $, WAITING)
  // The head chef's first write stamps each card's `since`, as in a session.
  expect((await call($, WAITING)).ok).toBe(true)
  const m = await mountOn($, 'desktop')
  await act(m, 'desktop', 'dismiss-0-asker')
  expect(await isShown(m, 'asker')).toBe(false)
  expect(await isShown(m, 'other')).toBe(true)
  // The same roster again: still waiting, still hidden.
  expect((await call($, WAITING)).ok).toBe(true)
  expect(await isShown(m, 'asker')).toBe(false)
  // Not waiting for one write, then waiting again: it shows.
  const r = await call($, { cards: WAITING.cards.map(c => (c.title === 'asker' ? { ...c, status: 'working' } : c)), todos: [] })
  expect(r.ok).toBe(true)
  expect(await isShown(m, 'asker')).toBe(true)
  await call($, WAITING)
  expect(await isShown(m, 'asker')).toBe(true)
})

test('desktop, C8: counts, the strip and the heading agree with what a waiting dismissal hides (C10)', async ($, on) => {
  await grouped(on, $, WAITING)
  const m = await mountOn($, 'desktop')
  expect((await textOf(m)).startsWith('3 sessions')).toBe(true)
  await act(m, 'desktop', 'dismiss-0-asker')
  const text = await textOf(m)
  expect(text.startsWith('2 sessions')).toBe(true)
  expect(text.includes('▾ Working and idle 2')).toBe(true)
  expect(text.includes('◐ 1 working  ○ 1 idle')).toBe(true)
})

test('desktop, C8: the poll showing the card not waiting ends the dismissal, and a failed poll does not', async ($, on) => {
  const w = await pane(on, $, 'desktop', w => liveRows(w, [idRow()]))
  liveRows(w, [idRow({ status: 'waiting', waitingFor: 'permission prompt' })])
  await poll(w)
  await act(mounted, 'desktop', 'dismiss-0-alpha')
  expect(await isShown(mounted, FULL)).toBe(false)
  // A poll that cannot read the sessions folder clears nothing: when the
  // folder is back and the session waits again, the card is still dismissed.
  // Nor does a snapshot that the pane cannot read.
  w.drop(SESSIONS)
  await poll(w)
  w.viewSchema = 'brigade.view/2'
  await poll(w)
  w.viewSchema = VIEW_SCHEMA
  liveRows(w, [idRow({ status: 'waiting', waitingFor: 'permission prompt' })])
  await poll(w)
  expect(await isShown(mounted, FULL)).toBe(false)
  liveRows(w, [idRow()])
  await poll(w)
  expect(await isShown(mounted, FULL)).toBe(true)
  liveRows(w, [idRow({ status: 'waiting', waitingFor: 'permission prompt' })])
  await poll(w)
  expect(await isShown(mounted, FULL)).toBe(true)
})

test('desktop, C8: a pane open, and a card dismissed while working that then waits, each show the card', async ($, on) => {
  const w = await grouped(on, $, WAITING)
  expect((await call($, WAITING)).ok).toBe(true)
  const m = await mountOn($, 'desktop')
  await act(m, 'desktop', 'dismiss-0-asker')
  await call($, { cards: WAITING.cards.map(c => (c.title === 'asker' ? { ...c, work: 'a new question' } : c)), todos: [] })
  // A change that leaves it waiting is the same wait: still dismissed.
  expect(await isShown(m, 'asker')).toBe(false)
  await brigade($)
  await w.clock.settle()
  expect(await isShown(m, 'asker')).toBe(true)
  // Dismissed while working, it still shows when it turns waiting.
  await act(m, 'desktop', 'dismiss-2-worker')
  expect(await isShown(m, 'worker')).toBe(false)
  await call($, { cards: WAITING.cards.map(c => (c.title === 'worker' ? { ...c, status: 'idle' } : c)), todos: [] })
  expect(await isShown(m, 'worker')).toBe(true)
})

test('desktop, C9: a waiting card planted in the dismissed state still shows', async ($, on) => {
  await grouped(on, $, WAITING, (key, value) => (key === 'dismissed' ? ['asker', 'other'] : value))
  const m = await mountOn($, 'desktop')
  expect(await isShown(m, 'asker')).toBe(true)
  expect(await isShown(m, 'other')).toBe(true)
  expect((await textOf(m)).startsWith('3 sessions')).toBe(true)
})

test('desktop, C12: the autonomy label is the last element of the pane, centred, on every tab, and amber at level 3; other surfaces keep it in the top row', async ($, on) => {
  await grouped(on, $, MENU_CARDS)
  const m = await mountOn($, 'desktop')
  for (const view of ['view-sessions', 'view-prs', 'view-decisions']) {
    await m.press({ key: view })
    const text = await textOf(m)
    expect(text.trimEnd().endsWith('Autonomy · Manual')).toBe(true)
    expect(text.indexOf('Usage')).toBeLessThan(text.lastIndexOf('Autonomy · Manual'))
    const label = (await nodes(m)).find(n => n.type === 'Text' && n.text === 'Autonomy · Manual' && n.props.color === undefined)
    expect(label).toBeDefined()
  }
  const all = await nodes(m)
  const wrap = all.find(n => n.type === 'Box' && n.props.justifyContent === 'center' && spoken(n) === 'Autonomy · Manual')
  expect(wrap).toBeDefined()
})

test('terminal, C12: the autonomy label stays in the top row', async ($, on) => {
  await grouped(on, $, MENU_CARDS)
  const m = await mountOn($, 'terminal')
  const text = await textOf(m)
  expect(text.trimEnd().endsWith('Autonomy · Manual')).toBe(false)
  expect(text.indexOf('Autonomy · Manual')).toBeLessThan(text.indexOf('Usage'))
})

// --- issue 513: a pill press opens the pull request ------------------------------------
async function prPane(on: On, $: any, over: (w: World) => void = () => {}) {
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.put(FILE, { type: 'file', data: { text: JSON.stringify(PRS) } })
    // 341 is answered; 342 is a fork's, so no answer; gamma has no pr.
    w.ghOut = JSON.stringify([ghPr(341), ghPr(342, { state: 'MERGED', isCrossRepository: true })])
    over(w)
  })
  on('session.receive', (_: any, e: any) => e)
  await start($)
  await brigade($)
  await w.clock.settle()
  return w
}
const viewRuns = (w: World) => w.ghCalls.filter(a => a[1] === 'pr' && a[2] === 'view' && a[4] === '--web')

test('desktop, C1: a press layer sits on each pill whose repository is known, on both tabs; C3: no arrow is drawn', async ($, on) => {
  await prPane(on, $)
  const m = await mountOn($, 'desktop')
  await m.press({ key: 'grp-finished' })
  expect(pillKeys(await nodes(m))).toEqual(['pill-0-alpha', 'pill-1-beta'])
  expect((await nodes(m)).some(n => n.type === 'Text' && n.text === '↗')).toBe(false)
  await m.press({ key: 'view-prs' })
  expect(pillKeys(await nodes(m))).toEqual(['pill-0-alpha-0', 'pill-1-beta-0'])
})

for (const tab of ['sessions', 'prs']) {
  test(`desktop, C1 and GRIM-204: pressing a pill on the ${tab} tab hands the host's opener the pull request's github.com page in the answer's repository, runs no gh, and shows nothing though explorer.exe exits 1`, async ($, on) => {
    const w = await prPane(on, $)
    const m = await mountOn($, 'desktop')
    if (tab === 'prs') await m.press({ key: 'view-prs' })
    // On Pull requests a pill names its place on the card (GRIM-415).
    await m.press({ key: tab === 'prs' ? 'pill-0-alpha-0' : 'pill-0-alpha' })
    expect(pageOpens(w)).toEqual([['explorer.exe', 'https://github.com/o/r/pull/341']])
    expect(viewRuns(w)).toEqual([])
    expect(w.toasts).toEqual([])
  })
}

test('desktop, C1: a pull request gh gave no answer for opens in the repository the pane knows as its own, and a card with no pr has no layer to press', async ($, on) => {
  const w = await prPane(on, $)
  const m = await mountOn($, 'desktop')
  await m.press({ key: 'grp-finished' })
  expect(pillKeys(await nodes(m)).includes('pill-2-gamma')).toBe(false)
  await m.press({ key: 'pill-1-beta' })
  expect(pageOpens(w)).toEqual([['explorer.exe', 'https://github.com/o/r/pull/342']])
})

for (const surface of SURFACES) {
  test(`${surface}, GRIM-178 and GRIM-204: with no answer from gh, a label opens the page in the repository its card names, else the lead's own, on both tabs, and one with a number that fails the check does not`, async ($, on) => {
    const w = await prPane(on, $, w => {
      const cards = [
        card('alpha', { status: 'working', pr: '7', repo: 'other/proj' }),
        card('beta', { status: 'working', pr: '8' }),
        card('gamma', { status: 'working', pr: '0', repo: 'other/proj' }),
      ]
      w.put(FILE, { type: 'file', data: { text: JSON.stringify({ cards, todos: [] }) } })
      w.procHook = (e: any) => (e.argv[2] === 'view' ? undefined : { deny: 'no answer' })
    })
    const m = await mountOn($, surface)
    const only = surface === 'desktop' ? ['pill-0-alpha', 'pill-1-beta'] : ['https://github.com/o/r/pull/8', 'https://github.com/other/proj/pull/7']
    expect(openable(await nodes(m), surface)).toEqual(only)
    if (surface === 'desktop') await m.press({ key: 'pill-0-alpha' })
    await m.press({ key: 'view-prs' })
    // On Pull requests a pill names its place on the card (GRIM-415).
    expect(openable(await nodes(m), surface)).toEqual(surface === 'desktop' ? ['pill-0-alpha-0', 'pill-1-beta-0'] : only)
    if (surface !== 'desktop') return
    await m.press({ key: 'pill-0-alpha-0' })
    expect(pageOpens(w)).toEqual([['explorer.exe', 'https://github.com/other/proj/pull/7'], ['explorer.exe', 'https://github.com/other/proj/pull/7']])
    expect(viewRuns(w)).toEqual([])
    expect(w.toasts).toEqual([])
  })
}

test('desktop, C1: a card that names a repository opens in that repository, even when the base answer names another', async ($, on) => {
  const w = await prPane(on, $, w => {
    w.put(FILE, { type: 'file', data: { text: JSON.stringify({ cards: [card('alpha', { status: 'working', pr: '7', repo: 'other/proj' })], todos: [] }) } })
    w.ghOutBy['other/proj'] = JSON.stringify([ghPr(7, { url: 'https://github.com/other/proj/pull/7' })])
  })
  await w.clock.settle()
  const m = await mountOn($, 'desktop')
  await m.redraw(PANE_PROPS)
  await m.press({ key: 'pill-0-alpha' })
  expect(pageOpens(w)).toEqual([['explorer.exe', 'https://github.com/other/proj/pull/7']])
})

// The harness draws a press only from the tree as last drawn, so a key can never be
// stale here (#477 names the same limit). What it can show is C2's other half: the
// press reads the roster as it is now, never the number or repository the key was drawn with.
test('desktop, GRIM-204 C2 and C1: with no folder for the owner\'s own gh, the pane runs no gh; once XDG_CONFIG_HOME is set, the next read takes its gh folder', async ($, on) => {
  const w = await prPane(on, $, w => {
    w.env = { ...WINDOWS }
  })
  expect(w.procs.filter(p => p[0] === 'gh')).toEqual([])
  w.env = { ...WINDOWS, XDG_CONFIG_HOME: 'C:\\fake\\xdg', APPDATA: FAKE_APPDATA }
  await w.clock.advance(60000)
  await w.clock.settle()
  expect(w.watchCalls.at(-1)?.init).toEqual({ timeoutMs: 15000, env: { GH_REPO: 'o/r', GH_CONFIG_DIR: 'C:\\fake\\xdg\\gh' } })
})

test('desktop, C2: a press finds its card again in the current roster, by place and title', async ($, on) => {
  const w = await prPane(on, $, w => {
    w.ghOut = JSON.stringify([ghPr(341), ghPr(350)])
  })
  const m = await mountOn($, 'desktop')
  expect(pillKeys(await nodes(m))).toEqual(['pill-0-alpha'])
  const r = await call($, { cards: [card('alpha', { status: 'working', pr: '350' })], todos: [] })
  expect(r.ok).toBe(true)
  // The next snapshot holds it.
  await w.clock.advance(5000)
  await m.press({ key: 'pill-0-alpha' })
  expect(pageOpens(w)).toEqual([['explorer.exe', 'https://github.com/o/r/pull/350']])
})

test('desktop, C12: an opener that fails to start shows the fixed toast and none of its text', async ($, on) => {
  const w = await prPane(on, $)
  const m = await mountOn($, 'desktop')
  w.failRun = true
  await m.press({ key: 'pill-0-alpha' })
  expect(w.toasts).toEqual(['Could not open the pull request'])
})

test('desktop, C1: a failed host check runs nothing and shows the fixed toast', async ($, on) => {
  const w = await prPane(on, $)
  const m = await mountOn($, 'desktop')
  // A host the pane cannot prove has no gh to find.
  w.env = {}
  await m.press({ key: 'pill-0-alpha' })
  expect(pageOpens(w)).toEqual([])
  expect(viewRuns(w)).toEqual([])
  expect(w.toasts).toEqual(['Could not open the pull request'])
})

// --- issue 560: a to-do's link ------------------------------------------------------------
//
// Desktop presses a Button and runs gh, as the pill does; the other surfaces draw the engine's
// Link with the address rebuilt from the parse. A to-do's text is one line on every surface.

const PR_LINK = 'https://github.com/o/r/pull/18'
const ISSUE_LINK = 'https://github.com/mephistopheles4/grimoire/issues/560'
const LINKED = {
  cards: [],
  todos: [
    { id: 't1', text: 'Review PR 18', link: PR_LINK },
    { id: 't2', text: 'Answer on the issue', link: ISSUE_LINK },
    { id: 't3', text: 'Paste the key' },
  ],
}
const visitKey = (i: number, id: string, link: string) => `visit-${i}-${id}-${sha256Hex(link).slice(0, 16)}`
const visitKeys = (all: Drawn[]) => all.filter(n => n.type === 'Button' && typeof n.props.key === 'string' && n.props.key.startsWith('visit-')).map(n => n.props.key)
const linkViews = (w: World) => w.ghCalls.filter(a => a[2] === 'view')

test('#560, the-pact#580 desktop: a to-do with a pull request link draws a press button keyed by place, id and a digest of the rebuilt address, labelled with the repository; an issue link draws the engine\'s Link and no button; one without a link draws none', async ($, on) => {
  await grouped(on, $, LINKED)
  const m = await mountOn($, 'desktop')
  const all = await nodes(m)
  expect(visitKeys(all)).toEqual([visitKey(0, 't1', PR_LINK)])
  expect(all.filter(n => n.type === 'Link').map(l => l.props.href)).toEqual([ISSUE_LINK])
  const text = await textOf(m)
  expect(text).toContain('PR 18 o/r')
  expect(text).toContain('#560 mephistopheles4/grimoire')
})

test('#560, the-pact#580 desktop: pressing a pull request link runs exactly gh pr view <number> --web with GH_REPO pinned behind github.com; an issue link has no button, so no gh run follows a draw or a press', async ($, on) => {
  const w = await grouped(on, $, LINKED)
  const m = await mountOn($, 'desktop')
  await nodes(m)
  expect(linkViews(w)).toEqual([])
  await m.press({ key: visitKey(0, 't1', PR_LINK) })
  expect(linkViews(w)).toEqual([['gh', 'pr', 'view', '18', '--web']])
  expect(w.ghInits.at(-1)).toEqual({ timeoutMs: 15000, env: { GH_REPO: 'github.com/o/r', ...OWN_GH } })
  expect(w.toasts).toEqual([])
  // The issue link's button is not drawn, so there is no key to press; ghViewRun refuses an issue kind too (tests/brigade-roster-rules.test.mts).
  expect(await m.find({ key: visitKey(1, 't2', ISSUE_LINK) })).toBeUndefined()
  expect(linkViews(w).length).toBe(1)
  expect(w.procs.filter(p => p[0] !== 'gh')).toEqual([])
})

test('#560 desktop: a failed or non-zero gh shows the one fixed toast and none of its output; a failed host check runs nothing', async ($, on) => {
  const w = await grouped(on, $, LINKED)
  const m = await mountOn($, 'desktop')
  await nodes(m)
  // A refused start, the engine's own deny and not a finished run with an exit code.
  w.ghDeny = 'spawn failed: SECRET_TOKEN=abc123'
  await m.press({ key: visitKey(0, 't1', PR_LINK) })
  expect(w.toasts).toEqual(['Could not open the page'])
  w.ghDeny = ''
  w.procHook = (e: any) => (e.argv[2] === 'view' ? { exitCode: 1, stdout: 'SECRET_TOKEN=abc123', stderr: 'SECRET_TOKEN=abc123', isStdoutTruncated: false, isStderrTruncated: false } : undefined)
  await m.press({ key: visitKey(0, 't1', PR_LINK) })
  expect(w.toasts).toEqual(['Could not open the page', 'Could not open the page'])
  w.procHook = undefined
  const before = linkViews(w).length
  w.env = {}
  await m.press({ key: visitKey(0, 't1', PR_LINK) })
  expect(linkViews(w).length).toBe(before)
  expect(w.toasts.at(-1)).toBe('Could not open the page')
})

test('#560 desktop: a second press on the same to-do while a run waits starts no second run; another to-do still runs', async ($, on) => {
  const PR_LINK_2 = 'https://github.com/o/r/pull/19'
  const w = await grouped(on, $, { cards: [], todos: [{ id: 't1', text: 'Review PR 18', link: PR_LINK }, { id: 't2', text: 'Review PR 19', link: PR_LINK_2 }] })
  const m = await mountOn($, 'desktop')
  await nodes(m)
  w.holdGh = true
  const first = m.press({ key: visitKey(0, 't1', PR_LINK) })
  await w.clock.settle()
  await m.press({ key: visitKey(0, 't1', PR_LINK) })
  expect(linkViews(w).length).toBe(1)
  const other = m.press({ key: visitKey(1, 't2', PR_LINK_2) })
  await w.clock.settle()
  expect(linkViews(w).length).toBe(2)
  w.holdGh = false
  w.releaseGh()
  await first
  await other
  await m.press({ key: visitKey(0, 't1', PR_LINK) })
  expect(linkViews(w).length).toBe(3)
})

// The harness draws a press only from the tree as last drawn, so a stale key cannot be sent here
// (a changed link draws a new key). The press's own check, that the digest matches the link as
// the roster holds it now, is tested at its seam: tests/brigade-view.test.mts, linkPress and visitPress.

for (const surface of ['terminal', 'vscode', 'mobile'] as const) {
  test(`#560 ${surface}: a to-do's link draws as the engine's Link on the rebuilt address, labelled with the repository, and no press button`, async ($, on) => {
    await grouped(on, $, LINKED)
    const m = await mountOn($, surface)
    const all = await nodes(m)
    expect(visitKeys(all)).toEqual([])
    expect(all.filter(n => n.type === 'Link').map(l => l.props.href)).toEqual([PR_LINK, ISSUE_LINK])
    const text = await textOf(m)
    expect(text).toContain('PR 18 o/r')
    expect(text).toContain('#560 mephistopheles4/grimoire')
  })
}

for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
  test(`#560 C1 ${surface}: a to-do's text is drawn on one line, cut with an ellipsis`, async ($, on) => {
    await grouped(on, $, LINKED)
    const m = await mountOn($, surface)
    const all = await nodes(m)
    for (const t of ['Review PR 18', 'Answer on the issue', 'Paste the key']) {
      const node = all.find(n => n.type === 'Text' && n.text === t)
      // Desktop and VS Code always cut at the end, so with maxLines the engine draws no wrap there.
      expect(node?.props.wrap, `${surface} ${t}`).toBe(surface === 'desktop' || surface === 'vscode' ? undefined : 'truncate-end')
      // A phone wraps a cut at the end unless the Text also says how many rows (GRIM-73 C1).
      expect(node?.props.maxLines, `${surface} ${t}`).toBe(1)
    }
    // The label is the check against a look-alike repository: drawn whole, wrapped and never cut.
    for (const label of ['PR 18 o/r', '#560 mephistopheles4/grimoire']) {
      const node = all.find(n => n.type === 'Text' && typeof n.text === 'string' && n.text.includes(label))
      expect(node?.props.wrap, `${surface} ${label}`).toBe('wrap')
    }
  })
}

for (const surface of ['desktop', 'terminal'] as const) {
  test(`#560 C5 ${surface}: a roster planted in plugin state, past the file check, with a hostile link draws no link button and no Link, so there is nothing to press`, async ($, on) => {
    // brigade-panel C29: a look-alike host is a plain link now, drawn host first; userinfo is refused by every rule.
    const HOSTILE = { cards: [], todos: [{ id: 't1', text: 'Look', link: 'https://github.com@evil.example/o/r/pull/18' }, { id: 't2', text: 'Look', link: 7 }] }
    await grouped(on, $, { cards: [], todos: [] }, (key, value) => (key === 'roster' ? HOSTILE : value))
    const m = await mountOn($, surface)
    const all = await nodes(m)
    expect(visitKeys(all)).toEqual([])
    expect(all.some(n => n.type === 'Link')).toBe(false)
    expect(await textOf(m)).not.toContain('evil')
  })
}

test('#560 C8: a to-do that carries a link and a session draws both its link button and its Open', async ($, on) => {
  await grouped(on, $, { cards: [card('alpha', { desktopId: D1 })], todos: [{ id: 't3', text: 'Paste the key', session: 'alpha', link: PR_LINK }] })
  const m = await mountOn($, 'desktop')
  const keys = (await nodes(m)).filter(n => n.type === 'Button' && typeof n.props.key === 'string').map(n => n.props.key)
  expect(keys).toContain('go-0-t3')
  expect(keys).toContain(visitKey(0, 't3', PR_LINK))
})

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
const ANCHORED_LABELS = ['#560 comment mephistopheles4/grimoire', 'PR 18 comment o/r', 'PR 18 review o/r', 'PR 18 review comment o/r']

for (const surface of ['terminal', 'vscode', 'desktop', 'mobile'] as const) {
  test(`#567 C3 ${surface}: an anchored link draws as the engine's Link on the rebuilt address with its label, and no press button`, async ($, on) => {
    const w = await grouped(on, $, ANCHORED)
    const m = await mountOn($, surface)
    const all = await nodes(m)
    const hrefs = all.filter(n => n.type === 'Link').map(l => l.props.href)
    // The plain issue link is a Link on every surface too (the-pact#580): no gh command opens an issue.
    expect(hrefs).toEqual([COMMENT_LINK, PR_COMMENT_LINK, REVIEW_LINK, REVIEW_COMMENT_LINK, ISSUE_LINK])
    expect(visitKeys(all)).toEqual([])
    const text = await textOf(m)
    for (const label of ANCHORED_LABELS) expect(text).toContain(label)
    expect(linkViews(w)).toEqual([])
  })
}

// #567 C4, a forged `visit` press on an anchored to-do, is tested at its seam: the harness presses
// only keys the tree drew (a forged key throws before any handler), so tests/brigade-view.test.mts
// holds linkPress and visitPress to return nothing for a parse with an anchor. Here, the draw above
// holds that no `visit` button is drawn for one, and no gh run follows a draw.

test('#567 C7 desktop: an anchored label is drawn whole, wrapped and never cut', async ($, on) => {
  await grouped(on, $, ANCHORED)
  const m = await mountOn($, 'desktop')
  const all = await nodes(m)
  for (const label of ANCHORED_LABELS) {
    const node = all.find(n => n.type === 'Text' && typeof n.text === 'string' && n.text.includes(label))
    expect(node?.props.wrap, label).toBe('wrap')
  }
})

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
  // address is a plain link, so the tool keeps it, and the pane draws it host first, with no pill.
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
const LINEAR_ADDRESS = 'https://linear.app/acme/issue/PACT-12'
const LINEAR_ADDRESS_2 = 'https://linear.app/acme/issue/GRIM-3'
const withSlug = (w: World, slug: string | undefined) => {
  if (slug === undefined) delete w.env.GRIMOIRE_LINEAR_SLUG
  else w.env.GRIMOIRE_LINEAR_SLUG = slug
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

test('the-pact#580 C2 desktop: with a slug set, a Linear link draws a press button keyed by place, id and a digest of the built address, labelled with the identifier only', async ($, on) => {
  const w = await grouped(on, $, LINEAR_TODOS)
  withSlug(w, 'acme')
  const m = await mountOn($, 'desktop')
  const all = await nodes(m)
  expect(visitKeys(all)).toEqual([visitKey(0, 't1', LINEAR_ADDRESS), visitKey(1, 't2', LINEAR_ADDRESS_2)])
  expect(all.some(n => n.type === 'Link')).toBe(false)
  const text = await textOf(m)
  expect(text).toContain('PACT-12')
  expect(text).toContain('GRIM-3')
  expect(text).not.toContain('acme')
  expect(text).not.toContain('linear.app')
  const label = all.find(n => n.type === 'Text' && n.text === 'PACT-12')
  expect(label?.props.wrap).toBe('wrap')
})

for (const surface of ['terminal', 'vscode', 'mobile'] as const) {
  test(`the-pact#580 C2 ${surface}: with a slug set, a Linear link draws as the engine's Link on the built address, with the identifier alone as its label`, async ($, on) => {
    const w = await grouped(on, $, LINEAR_TODOS)
    withSlug(w, 'acme')
    const m = await mountOn($, surface)
    const all = await nodes(m)
    expect(visitKeys(all)).toEqual([])
    expect(all.filter(n => n.type === 'Link').map(l => l.props.href)).toEqual([LINEAR_ADDRESS, LINEAR_ADDRESS_2])
    const text = await textOf(m)
    expect(text).toContain('PACT-12')
    expect(text).toContain('GRIM-3')
    expect(w.procs).toEqual([])
  })
}

for (const slug of [undefined, 'Acme']) {
  for (const surface of ['desktop', 'terminal'] as const) {
    test(`the-pact#580 C3 ${surface}: with ${slug === undefined ? 'no slug' : `the slug ${JSON.stringify(slug)}`}, a Linear link draws as plain label text: no press, no Link, no address`, async ($, on) => {
      const w = await grouped(on, $, LINEAR_TODOS)
      withSlug(w, slug)
      const m = await mountOn($, surface)
      const all = await nodes(m)
      expect(visitKeys(all)).toEqual([])
      expect(all.some(n => n.type === 'Link')).toBe(false)
      const text = await textOf(m)
      expect(text).toContain('PACT-12')
      expect(text).toContain('GRIM-3')
      expect(text).not.toContain('linear.app')
      expect(w.procs.filter(p => p[0] !== 'gh')).toEqual([])
    })
  }
}

test('the-pact#580 C3: a slug read that fails draws plain label text and runs nothing', async ($, on) => {
  const w = await grouped(on, $, LINEAR_TODOS)
  withSlug(w, 'acme')
  w.failEnv = true
  const m = await mountOn($, 'desktop')
  const all = await nodes(m)
  expect(visitKeys(all)).toEqual([])
  expect(await textOf(m)).toContain('PACT-12')
  expect(w.procs).toEqual([])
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

test('desktop: a plain link draws a press button keyed by place, id and a digest of its address, labelled with its host first', async ($, on) => {
  const w = await grouped(on, $, PLAIN_TODOS)
  withSlug(w, undefined)
  const m = await mountOn($, 'desktop')
  const all = await nodes(m)
  expect(visitKeys(all)).toEqual([visitKey(0, 't1', PLAIN_ADDRESS), visitKey(1, 't2', PLAIN_ADDRESS_2)])
  expect(all.some(n => n.type === 'Link')).toBe(false)
  const text = await textOf(m)
  expect(text).toContain('example.atlassian.net/browse/ABC-12')
  expect(text).toContain('gitlab.com/group/sub/project/-/issues/4')
})

test('desktop: a look-alike of github.com draws as a plain link with its whole host first, and no pill', async ($, on) => {
  const lookAlike = 'https://github.com.evil.example/o/r/pull/18'
  await grouped(on, $, { cards: [], todos: [{ id: 't1', text: 'Look', link: lookAlike }] })
  const m = await mountOn($, 'desktop')
  const all = await nodes(m)
  // A pull request pill would key its press by the rebuilt github.com address; this one keys the look-alike's own.
  expect(visitKeys(all)).toEqual([visitKey(0, 't1', lookAlike)])
  expect(await textOf(m)).toContain('github.com.evil.example/o/r/pull/18')
})

for (const surface of ['terminal', 'vscode', 'mobile'] as const) {
  test(`brigade-panel C29 ${surface}: a plain link draws as the engine's Link on its checked address`, async ($, on) => {
    const w = await grouped(on, $, PLAIN_TODOS)
    const m = await mountOn($, surface)
    const all = await nodes(m)
    expect(visitKeys(all)).toEqual([])
    expect(all.filter(n => n.type === 'Link').map(l => l.props.href)).toEqual([PLAIN_ADDRESS, PLAIN_ADDRESS_2])
    expect(w.procs).toEqual([])
  })
}

// A press drawn for another address is the view's visitPlain test (tests/brigade-view.test.mts): the engine
// takes no press of a button it did not draw.
test('desktop: pressing a plain link runs the host opener with exactly its address', async ($, on) => {
  const w = await grouped(on, $, PLAIN_TODOS)
  const m = await mountOn($, 'desktop')
  await nodes(m)
  await m.press({ key: visitKey(0, 't1', PLAIN_ADDRESS) })
  expect(w.procs).toEqual([['explorer.exe', PLAIN_ADDRESS]])
  expect(w.ghCalls).toEqual([])
  expect(w.toasts).toEqual([])
  await m.press({ key: visitKey(1, 't2', PLAIN_ADDRESS_2) })
  expect(w.procs).toEqual([['explorer.exe', PLAIN_ADDRESS], ['explorer.exe', PLAIN_ADDRESS_2]])
})

test('the-pact#580 C4 desktop: pressing a Linear link runs the host opener with exactly the built address and nothing else, and shows no toast on a finished run', async ($, on) => {
  const w = await grouped(on, $, LINEAR_TODOS)
  withSlug(w, 'acme')
  const m = await mountOn($, 'desktop')
  await nodes(m)
  await m.press({ key: visitKey(0, 't1', LINEAR_ADDRESS) })
  expect(w.procs).toEqual([['explorer.exe', LINEAR_ADDRESS]])
  expect(w.inits).toEqual([{ timeoutMs: 15000 }])
  expect(w.ghCalls).toEqual([])
  expect(w.toasts).toEqual([])
  await m.press({ key: visitKey(1, 't2', LINEAR_ADDRESS_2) })
  expect(w.procs).toEqual([['explorer.exe', LINEAR_ADDRESS], ['explorer.exe', LINEAR_ADDRESS_2]])
})

test('the-pact#580 C4 desktop: on macOS and on Linux the opener is the one the card\'s Open in app uses, found by the same host probes', async ($, on) => {
  const mac = await grouped(on, $, LINEAR_TODOS)
  macos(mac)
  withSlug(mac, 'acme')
  const m = await mountOn($, 'desktop')
  await nodes(m)
  await m.press({ key: visitKey(0, 't1', LINEAR_ADDRESS) })
  expect(mac.procs).toEqual([['/usr/bin/open', LINEAR_ADDRESS]])
  expect(mac.probed).toEqual([MAC_PROBE])
})

test('the-pact#580 C4 desktop: on Linux the press runs /usr/bin/xdg-open', async ($, on) => {
  const w = await grouped(on, $, LINEAR_TODOS)
  linux(w)
  withSlug(w, 'acme')
  const m = await mountOn($, 'desktop')
  await nodes(m)
  await m.press({ key: visitKey(0, 't1', LINEAR_ADDRESS) })
  expect(w.procs).toEqual([['/usr/bin/xdg-open', LINEAR_ADDRESS]])
  expect(w.probed).toEqual([MAC_PROBE, LINUX_PROBE])
})

test('the-pact#580 C4 desktop: a host the pane cannot prove and a refused start each run nothing more and show the one fixed toast', async ($, on) => {
  const w = await grouped(on, $, LINEAR_TODOS)
  withSlug(w, 'acme')
  const m = await mountOn($, 'desktop')
  await nodes(m)
  w.failRun = true
  await m.press({ key: visitKey(0, 't1', LINEAR_ADDRESS) })
  expect(w.toasts).toEqual(['Could not open the page'])
  expect(w.toasts.join(' ')).not.toContain('SECRET_TOKEN')
  w.failRun = false
  w.env = { GRIMOIRE_LINEAR_SLUG: 'acme' }
  const before = w.procs.length
  await m.press({ key: visitKey(0, 't1', LINEAR_ADDRESS) })
  expect(w.procs.length).toBe(before)
  expect(w.toasts).toEqual(['Could not open the page', 'Could not open the page'])
})

test('the-pact#580 C4 desktop: a press while that link\'s run is going does nothing, and another link still runs', async ($, on) => {
  const w = await grouped(on, $, LINEAR_TODOS)
  withSlug(w, 'acme')
  const m = await mountOn($, 'desktop')
  await nodes(m)
  w.holdRun = true
  const first = m.press({ key: visitKey(0, 't1', LINEAR_ADDRESS) })
  await w.clock.settle()
  await m.press({ key: visitKey(0, 't1', LINEAR_ADDRESS) })
  expect(openers(w).length).toBe(1)
  const other = m.press({ key: visitKey(1, 't2', LINEAR_ADDRESS_2) })
  await w.clock.settle()
  expect(openers(w).length).toBe(2)
  w.holdRun = false
  w.releaseRun()
  await first
  await other
  await m.press({ key: visitKey(0, 't1', LINEAR_ADDRESS) })
  expect(openers(w).length).toBe(3)
})

test('the-pact#580 C4 desktop: a press reads the slug again: one removed or changed after the draw runs nothing', async ($, on) => {
  const w = await grouped(on, $, LINEAR_TODOS)
  withSlug(w, 'acme')
  const m = await mountOn($, 'desktop')
  await nodes(m)
  withSlug(w, undefined)
  await m.press({ key: visitKey(0, 't1', LINEAR_ADDRESS) })
  expect(w.procs).toEqual([])
  withSlug(w, 'other')
  await m.press({ key: visitKey(0, 't1', LINEAR_ADDRESS) })
  expect(w.procs).toEqual([])
  withSlug(w, 'acme')
  await m.press({ key: visitKey(0, 't1', LINEAR_ADDRESS) })
  expect(w.procs).toEqual([['explorer.exe', LINEAR_ADDRESS]])
})
