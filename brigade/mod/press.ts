// What a press in the pane does: each finds its card, to-do or entry again in the
// state as it is now.

import type { Args, EngineInterface } from 'claude-code'
import { atom, read, update } from 'claude-code'
// @ts-ignore TS5097: Node needs the extension.
import { markKey, parseMarkAllKey, parsePairKey } from '../decisions.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { Level } from '../decisions.ts'
// @ts-ignore TS5097: Node needs the extension.
import { isFinished, putAwayWith } from '../dispatch.ts'
// @ts-ignore TS5097: Node needs the extension.
import { parseWaitKey } from '../owner-waits.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { TerminalAct } from '../pane-key.ts'
import { openingAsks } from '../view-model.mjs'
import {
  GROUP_KEYS, MAX_PICKED, chooseTab, foldedFrom, isIdle, linkDigest, movedLook, pickedFrom, prUrl, sessionsSaidBy, slug,
  statusOf, toggleTick, viewOf, visitLinear, visitPlain, visitPress,
// @ts-ignore TS5097: Node needs the extension.
} from '../view.ts'
// @ts-ignore TS5097: Node needs the extension.
import { FIRST_VIEW, redraw, shared } from './state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { openInBrowser } from './browser.ts'
// @ts-ignore TS5097: Node needs the extension.
import { awayRowsOf, closePopover, movesOf, popoverOf } from './cards.ts'
// @ts-ignore TS5097: Node needs the extension.
import { drawAnew, leadView, viewDecisions } from './lead-view.ts'
// @ts-ignore TS5097: Node needs the extension.
import { placedWithin, pressLevel } from './level.ts'
// @ts-ignore TS5097: Node needs the extension.
import { dismissFlagged, pressFlagged, pressMarkAll, pressReview } from './log.ts'
// @ts-ignore TS5097: Node needs the extension.
import { TERMINAL_KEY, pressTerminal, readOpened } from './members.ts'
import {
  PILL_FAILED, hostOpen, linearSlugNow, openInApp, openLinearLink, openLink, openPill, openSaid, openSplit,
  openTodoLink,
// @ts-ignore TS5097: Node needs the extension.
} from './open.ts'
// @ts-ignore TS5097: Node needs the extension.
import { pressQuick } from './quick-press.ts'
// @ts-ignore TS5097: Node needs the extension.
import { paneListed } from './seat.ts'
// @ts-ignore TS5097: Node needs the extension.
import { pressWait } from './waits.ts'

const popover = atom({ plugin: 'grimoire', key: 'popover' } as const, '')
const viewAtom = atom({ plugin: 'grimoire', key: 'view' } as const, FIRST_VIEW)
const decisionsSeen = atom({ plugin: 'grimoire', key: 'decisionsSeen' } as const, 0)
const query = atom({ plugin: 'grimoire', key: 'query' } as const, '')
const folded = atom({ plugin: 'grimoire', key: 'folded' } as const, [])
const picked = atom({ plugin: 'grimoire', key: 'picked' } as const, [])
const putAway = atom({ plugin: 'grimoire', key: 'putAway' } as const, [])
const roster = atom({ plugin: 'grimoire', key: 'roster' } as const, { cards: [], todos: [] })
const dismissed = atom({ plugin: 'grimoire', key: 'dismissed' } as const, [])
const ticking = atom({ plugin: 'grimoire', key: 'ticking' } as const, [])
const tabs = atom({ plugin: 'grimoire', key: 'tabs' } as const, [])

// Presses arrive here with a fresh `$`. Each finds its card or to-do again
// in the current state by place and title, and does nothing if it moved.
// The switch, group (`grp-`) and selection-bar keys are matched whole, before
// the split below; only card and to-do keys are split on a hyphen.
export async function pressed($: EngineInterface, e: Args<'ui.press'>) {
  // A press on any control but a popover's opener or its outside layer
  // closes the popover and then acts (issue 513, S6).
  if (!/^(menu|set|prs|outside)-/.test(e.element) && (await read($, popover)) !== '') await closePopover($)
  // The switch, a group's fold and the selection bar: fixed words, read
  // through fixed sets.
  if (e.element === 'view-sessions' || e.element === 'view-prs' || e.element === 'view-decisions') {
    await update($, viewAtom, () => (e.element === 'view-prs' ? 'prs' : e.element === 'view-decisions' ? 'decisions' : 'sessions'))
    return { element: e.element }
  }
  // The Decisions tab's keys, matched whole: To review's three buttons carry
  // the shown entry's id and time, a History or Flagged row's its place, id
  // and time, and none a session id. The island's two have their own words,
  // so a press on them is never read as the Sessions tab's.
  // The slider's three stops.
  const stop = /^level-([123])$/.exec(e.element)
  if (stop !== null) {
    // The owner's own press comes from a pane the engine lists and places; a
    // press above the level in force pressed on any other is dropped, while
    // a lowering always acts (#430's C10, from Test round 1's q3e, the
    // closing read's q4a and the scoped read's q5d).
    await pressLevel($, Number(stop[1]) as Level, async () => (await paneListed($).catch(() => undefined))?.isPlaced === true)
    return { element: e.element }
  }
  // Open in browser (docs/security/brigade.md, "The Brigade panel in a browser"): the same proof of the owner as a raise
  // of the level, the pane listed and placed, or the press opens nothing.
  if (e.element === 'browser') {
    if (await placedWithin($, async () => (await paneListed($).catch(() => undefined))?.isPlaced === true)) {
      shared.browserSaid = await openInBrowser($, { via: 'press', placed: true })
      await redraw($)
    }
    return { element: e.element }
  }
  // Waiting on you's buttons (brigade-service C29), matched whole: the act and the id the service gave.
  const wait = parseWaitKey(e.element)
  if (wait !== undefined) {
    await pressWait($, wait.act, wait.id)
    return { element: e.element }
  }
  // A pair card's keys name both entries (spec 448 S4), matched whole before a lone card's.
  const pair = parsePairKey(e.element)
  if (pair !== undefined) {
    await pressReview($, pair.verb, pair.id, pair.at, { id: pair.answerId, at: pair.answerAt })
    return { element: e.element }
  }
  const review = /^(dnext|dflag|dskip)-([1-9][0-9]{0,15})-([0-9]{1,16})$/.exec(e.element)
  if (review !== null) {
    await pressReview($, review[1] ?? '', review[2] ?? '', Number(review[3]))
    return { element: e.element }
  }
  const markAll = parseMarkAllKey(e.element)
  if (markAll !== undefined) {
    await pressMarkAll($, markAll.n, markAll.hash)
    return { element: e.element }
  }
  const row = /^dopen-([0-9]{1,5})-([1-9][0-9]{0,15})-([0-9]{1,16})$/.exec(e.element)
  if (row !== null) {
    const r = viewDecisions()?.history[Number(row[1])]
    if (r !== undefined && r.id === row[2] && r.at === Number(row[3])) {
      const k = markKey(shared.tabRead.sid, r.id, r.at)
      if (shared.openedRows.has(k)) shared.openedRows.delete(k)
      else shared.openedRows.add(k)
      await update($, decisionsSeen, n => ((typeof n === 'number' ? n : 0) + 1) % 1000000)
    }
    return { element: e.element }
  }
  const flagged = /^(dfopen|dfpick|dunflag)-([0-9]{1,5})-([1-9][0-9]{0,15})-([0-9]{1,16})$/.exec(e.element)
  if (flagged !== null) {
    await pressFlagged($, flagged[1] ?? '', flagged[3] ?? '', Number(flagged[4]))
    return { element: e.element }
  }
  if (e.element === 'dbardismiss') {
    await dismissFlagged($)
    return { element: e.element }
  }
  if (e.element === 'dbarclear') {
    shared.pickedRows.clear()
    await update($, decisionsSeen, n => ((typeof n === 'number' ? n : 0) + 1) % 1000000)
    return { element: e.element }
  }
  if (e.element === 'dfmore') {
    shared.flaggedPages = Math.min(shared.flaggedPages + 1, 1000)
    await update($, decisionsSeen, n => ((typeof n === 'number' ? n : 0) + 1) % 1000000)
    return { element: e.element }
  }
  if (e.element === 'dmore') {
    shared.historyPages = Math.min(shared.historyPages + 1, 1000)
    await drawAnew($)
    return { element: e.element }
  }
  if (e.element === 'dsearch-clear') {
    await update($, query, () => '')
    await drawAnew($)
    return { element: e.element }
  }
  const written = /^messages-(?:m|[0-9]{1,3})-([0-9a-f]{32})$/.exec(e.element)?.[1]
  if (written !== undefined) {
    shared.openedMember = shared.openedMember?.id === written ? undefined : await readOpened(written, $)
    await redraw($)
    return { element: e.element }
  }
  const [, terminalVerb, terminalId] = TERMINAL_KEY.exec(e.element) ?? []
  if (terminalId !== undefined) {
    const member = leadView?.cards.find(({ member }) => member?.id === terminalId)?.member
    const act: TerminalAct = terminalVerb === 'open' || terminalVerb === 'ask-open' ? 'terminal' : 'take_back'
    const canDo = member?.acts.includes(act) === true && (act === 'take_back' || e.surface !== 'mobile')
    const isAsked = shared.terminalAsked?.id === terminalId && shared.terminalAsked.act === act
    if (terminalVerb === 'no' || !canDo) shared.terminalAsked = undefined
    else if (isAsked && (terminalVerb === 'open' || terminalVerb === 'back')) await pressTerminal($, terminalId, act)
    else if (terminalVerb === 'ask-open' && openingAsks(member) === undefined) await pressTerminal($, terminalId, act)
    else shared.terminalAsked = { id: terminalId, act }
    await redraw($)
    return { element: e.element }
  }
  if (e.element.startsWith('grp-')) {
    const group = e.element.slice(4)
    if (GROUP_KEYS.includes(group)) {
      await update($, folded, list => {
        const current = foldedFrom(list)
        return current.includes(group) ? current.filter(g => g !== group) : [...current, group]
      })
    }
    return { element: e.element }
  }
  if (e.element === 'barclear') {
    await update($, picked, () => [])
    return { element: e.element }
  }
  if (e.element === 'showdismissed') {
    await update($, putAway, () => [])
    return { element: e.element }
  }
  if (e.element === 'dismissall') {
    const moves = await movesOf($)
    // A failed member's own row stands under Working, and stays.
    const rows = awayRowsOf((await read($, roster)).cards).filter(row => isFinished(row) && movedLook(row, moves) === undefined)
    await update($, putAway, list => putAwayWith(list, rows))
    // A working or idle card whose member ended is drawn under Done and stopped
    // too (GRIM-292). Its stored status is not finished, so it joins the
    // dismissed list, as the bar's Dismiss does with it.
    const moved = (await read($, roster)).cards.filter(c => !isFinished(c) && movedLook(c, moves)?.group === 'finished').map(c => c.title)
    if (moved.length > 0) await update($, dismissed, list => [...list, ...moved.filter(t => !list.includes(t))])
    const gone = new Set([...rows.map(row => row.title), ...moved])
    await update($, picked, list => pickedFrom(list).filter(t => !gone.has(t)))
    return { element: e.element }
  }
  if (e.element === 'bardismiss') {
    // Each selected title that is still a card. An idle one is dismissed for this one
    // wait, as its menu's Dismiss does, a finished row is put away, and a working card
    // joins the dismissed list (issue 598, GRIM-170).
    const chosen = new Set(pickedFrom(await read($, picked)))
    const moves = await movesOf($)
    const cardsNow = (await read($, roster)).cards.filter(c => chosen.has(c.title))
    const idleNow = cardsNow.filter(c => isIdle(c, moves))
    for (const c of idleNow) shared.waitDismissed.set(c.title, c.since)
    if (idleNow.length > 0) await update($, decisionsSeen, n => ((typeof n === 'number' ? n : 0) + 1) % 1000000)
    const drop = cardsNow.filter(c => !isIdle(c, moves) && !isFinished(c)).map(c => c.title)
    const ended = awayRowsOf((await read($, roster)).cards).filter(row => chosen.has(row.title) && isFinished(row))
    if (ended.length > 0) await update($, putAway, list => putAwayWith(list, ended))
    await update($, dismissed, list => [...list, ...drop.filter(t => !list.includes(t))])
    await update($, picked, () => [])
    return { element: e.element }
  }
  const [verb, place, slugged, word, digest] = e.element.split('-')
  const i = Number(place)
  const current = await read($, roster)

  // A pill with no card (GRIM-581): the entry whose page folds to the digest the pill was drawn with.
  if (verb === 'loose') {
    const page = (current.prs ?? []).map(({ repo, pr }) => prUrl(repo.toLowerCase(), pr)).find(url => url !== undefined && linkDigest(url) === slugged)
    if (page !== undefined) await hostOpen($, page, { none: PILL_FAILED, failed: () => PILL_FAILED })
    return { element: e.element }
  }

  // A quick action's key is `quick-<place>-<slug>-<action>-<digest>`.
  if (verb === 'quick') {
    await pressQuick($, e.surface, current.cards, i, slugged, word, digest)
    return { element: e.element }
  }

  // A popover's opener toggles it, and one is open at a time. An outside
  // press closes it; so does a press on any other control, which also acts
  // (issue 513, S5 and S6).
  const opened = popoverOf(await read($, popover))
  if ((verb === 'menu' || verb === 'set' || verb === 'prs') && word === undefined) {
    const c = current.cards[i]
    if (c === undefined || slug(c.title) !== slugged) return { element: e.element }
    const value = `${verb}-${i}`
    // A value left by a card that has gone or changed group is closed.
    const old = opened === undefined ? undefined : current.cards[opened.place]
    const live = old !== undefined && old.title === shared.popoverTitle && (movedLook(old, await movesOf($))?.group ?? statusOf(old.status)?.group) === shared.popoverGroup
    if (opened !== undefined && live && `${opened.kind}-${opened.place}` === value) {
      await closePopover($)
    } else {
      shared.popoverGroup = movedLook(c, await movesOf($))?.group ?? statusOf(c.status)?.group
      shared.popoverTitle = c.title
      await update($, popover, () => value)
    }
    return { element: e.element }
  }
  if (verb === 'outside') {
    await closePopover($)
    return { element: e.element }
  }

  if (verb === 'todo' || verb === 'go' || verb === 'visit') {
    const item = current.todos[i]
    if (item === undefined || slug(item.id) !== slugged) return { element: e.element }
    if (verb === 'visit') {
      // visitPress (view.ts) is the tested seam: it checks the place and the id's
      // slug again, parses the link from the roster as it is now, and goes only
      // if the address matches the one the button was drawn for. The check above
      // is the one this branch shares with the tick and Open presses.
      const parts = visitPress(current.todos, i, slugged, word)
      if (parts !== undefined) {
        await openTodoLink($, item.id, parts)
        return { element: e.element }
      }
      // A Linear link (the-pact#580): visitLinear builds the address again from the
      // slug as it is now and the identifier as the roster holds it now.
      const address = visitLinear(current.todos, i, slugged, await linearSlugNow($), word)
      if (address !== undefined) {
        await openLinearLink($, item.id, address)
        return { element: e.element }
      }
      // A plain link (brigade-panel C29): visitPlain parses the link again and goes only
      // for the checked address the button was drawn for.
      const plain = visitPlain(current.todos, i, slugged, word)
      if (plain !== undefined) await openLinearLink($, item.id, plain)
      return { element: e.element }
    }
    if (verb === 'todo') {
      // A tick, or a second press inside the grace period that undoes it.
      const now = await $.clock.now()
      await update($, ticking, list => toggleTick(list, item.id, now))
      return { element: e.element }
    }
    const who = current.cards.find(c => c.title === item.session)
    if (who !== undefined) await openInApp($, who)
    return { element: e.element }
  }

  // A member with no roster card, by its record's id.
  if (verb === 'chat') {
    const row = sessionsSaidBy(leadView, current.cards).members.find(({ member }) => slug(member.id) === slugged)
    await openSaid($, row && { title: row.member.name, member: row.member })
    return { element: e.element }
  }

  // A member's row can move between the draw and the press, so it is found by its id, which is its own slug.
  const c = i < current.cards.length ? current.cards[i] : sessionsSaidBy(leadView, current.cards).members.find(row => row.title === slugged && isFinished(row))
  if (c === undefined || slug(c.title) !== slugged) return { element: e.element }
  // A row's checkbox: selects it, at most 50 at once.
  if (verb === 'pick') {
    await update($, picked, list => {
      const current = pickedFrom(list)
      return current.includes(c.title) ? current.filter(t => t !== c.title) : current.length < MAX_PICKED ? [...current, c.title] : current
    })
  }
  if (verb === 'dismiss' && isFinished(c)) {
    await update($, putAway, list => putAwayWith(list, awayRowsOf(current.cards).filter(row => row.title === c.title)))
    await update($, picked, list => pickedFrom(list).filter(t => t !== c.title))
    return { element: e.element }
  }
  if ('member' in c) return { element: e.element }
  if (verb === 'pill') {
    if (word === undefined || /^[0-9]$/.test(word)) await openPill($, c, word === undefined ? 0 : Number(word))
    return { element: e.element }
  }
  if (verb === 'open') await openInApp($, c)
  if (verb === 'openlink') await openLink($, c)
  if (verb === 'split') await openSplit($, c)
  if (verb === 'dismiss') {
    if (isIdle(c, await movesOf($))) {
      // An idle card is dismissed for this one wait, in module memory
      // only; the `dismissed` atom never hides one (issue 513, S9; issue 581).
      shared.waitDismissed.set(c.title, c.since)
      await update($, decisionsSeen, n => ((typeof n === 'number' ? n : 0) + 1) % 1000000)
    } else {
      await update($, dismissed, list => (list.includes(c.title) ? list : [...list, c.title]))
    }
    // A dismissed card leaves the selection too.
    await update($, picked, list => pickedFrom(list).filter(t => t !== c.title))
  }
  // A tab: the view word is read through the fixed set, never as a key,
  // and the choice is kept under this card's own title.
  if (verb === 'tab') {
    const tab = viewOf(word)
    if (tab !== undefined) await update($, tabs, list => chooseTab(list, c.title, tab))
  }
  return { element: e.element }
}
