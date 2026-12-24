// What a press that opens something does: a chat in its app, a split, a pull
// request, a to-do's link.

import type { EngineInterface, Timer } from 'claude-code'
import type { Card } from '../types'
// @ts-ignore TS5097: Node needs the extension.
import { signOpen } from '../owner-waits.ts'
import {
  HOST_PROBES, OPEN_NAME, OPEN_SERVER, OPEN_TARGET, OPEN_TOOL, OPEN_WAIT_MS, appLink, ghViewRun, linearSlug,
  listsOpenTool, oneLine, openerArgv, probeHost, readOpenAnswer, rulesAllowTool, toolSession, windowsEnv, withGhConfig,
// @ts-ignore TS5097: Node needs the extension.
} from '../roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { HostOs, LinkParts } from '../roster.ts'
import type { ViewCard } from '../view-shape.mjs'
// @ts-ignore TS5097: Node needs the extension.
import { cardPrs, prNumber, prUrl, pullRepo, sessionsSaidBy } from '../view.ts'
// @ts-ignore TS5097: Node needs the extension.
import { shared } from './state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { hostTold, ownGhConfigNow, statPath } from './host.ts'
// @ts-ignore TS5097: Node needs the extension.
import { askPane, paneKey } from './key.ts'
// @ts-ignore TS5097: Node needs the extension.
import { canOpenSaid, leadView, saidOf } from './lead-view.ts'

// The Desktop ids whose press is in its tool route now. A second press for
// one of them is ignored until the route ends, so a press inside the wait
// sends no second call and cannot run the link route twice. The card's button
// and its to-do's share the mark, since both name the same id.
const opening = new Set<string>()

// Open in app, first through the Desktop app's own tool, which shows a session
// this lead started in a split beside it. The tool is called only where the
// Desktop app draws the session, when the engine lists the tool by its exact
// name and the owner's rules allow it, and its
// answer is read as untrusted. No permission prompt sees this call, so those
// checks stand in for one. Any refusal, rejection, throw or a wait past 5 s
// on the engine's clock, from the tool list to the answer, ends the route, and
// the press goes on to the link. Resolves true when the app said it opened
// the session.
type ToolRoute = { opened: boolean; shown: boolean }
async function viaTool($: EngineInterface, session: string): Promise<boolean> {
  return (await viaToolRoute($, session)).opened
}

// The same route, saying also whether it showed the app's own reason, so the
// Desktop menu's Split can add its fixed line only when none was shown (S13).
async function viaToolRoute($: EngineInterface, session: string): Promise<ToolRoute> {
  let over = false
  let timer: Timer | undefined
  const waited = new Promise<ToolRoute>(res => {
    timer = $.clock.after(OPEN_WAIT_MS, () => {
      over = true
      res({ opened: false, shown: false })
    })
  })
  const route = askTool($, session, () => over)
  // A route that ends or fails after the wait is dropped here, unread.
  route.catch(() => undefined)
  try {
    return await Promise.race([route, waited])
  } finally {
    timer?.cancel()
  }
}

// The tool route itself. After the wait is over it makes no call and shows
// nothing; a call already made may still show the split after the link route
// ran.
async function askTool($: EngineInterface, session: string, over: () => boolean): Promise<ToolRoute> {
  const no = { opened: false, shown: false }
  // Only where the Desktop app draws this session: elsewhere its server is
  // absent, and a server of the same name would be the only one to answer.
  const surfaces = await $.session.surfaces()
  if (!surfaces.includes('desktop')) return no
  if (!listsOpenTool(await $.tool.list())) return no
  const args = { session_id: session, target: OPEN_TARGET }
  if (!rulesAllowTool(await $.tool.check({ tool: OPEN_TOOL, input: args }))) return no
  if (over()) return no
  const outcome = readOpenAnswer(await $.mcp.call(OPEN_SERVER, OPEN_NAME, args))
  if (over()) return no
  if (outcome.opened) {
    $.ui.toast(outcome.toast)
    return { opened: true, shown: true }
  }
  if (outcome.reason !== undefined) {
    $.ui.toast(outcome.reason)
    return { opened: false, shown: true }
  }
  return no
}

// The links with a link-route press in progress, from host detection through
// the opener's run. Any press on one of them, a Desktop card's included, does
// nothing until that press ends, whether its run succeeds or fails, as
// `opening` does for the tool route.
const linking = new Set<string>()

// The pane's Link takes https only, so the app link goes to the host's own
// handler for claude://, through the host's opener: explorer.exe on Windows,
// /usr/bin/open on macOS, /usr/bin/xdg-open on Linux, and none on a host the
// pane cannot prove. Only a link of the two known shapes goes, built from a
// checked id, as one argument with no shell, one press per link at a time,
// for at most 15 s. A card with a Desktop id tries the app's own tool first,
// one press at a time.
export async function openInApp($: EngineInterface, c: Card) {
  const app = appLink(c, undefined)
  if (app === undefined) return openSaid($, sessionsSaidBy(leadView, shared.loadedCards).of(c))
  if (linking.has(app)) return
  const session = toolSession(c)
  if (session !== undefined) {
    if (opening.has(session)) return
    opening.add(session)
    try {
      if (await viaTool($, session).catch(() => false)) return
    } finally {
      opening.delete(session)
    }
  }
  await viaLink($, c, app)
}

// The Desktop menu's Open (issue 513, S13): the link route alone, never the
// tool, for a card that has a link.
export async function openLink($: EngineInterface, c: Card) {
  const app = appLink(c, undefined)
  if (app === undefined) return openSaid($, sessionsSaidBy(leadView, shared.loadedCards).of(c))
  await viaLink($, c, app)
}

// Has the service open that chat, by the card's title or the member's id, one press at a time. The
// press is signed with the pane's key, so a model that shares the connection opens nothing.
export async function openSaid($: EngineInterface, said: Pick<ViewCard, 'title' | 'canOpen' | 'member'> | undefined) {
  const key = paneKey
  if (said === undefined || !canOpenSaid(said)) return
  const { title, member } = said
  const name = oneLine(title, 40)
  if (key === undefined) return $.ui.toast(`Could not open ${name}: this pane lost its key. Restart Claude to open it from here.`)
  const asked = JSON.stringify(said.canOpen === true ? { card: title } : { member: member?.id })
  if (linking.has(asked)) return
  linking.add(asked)
  try {
    const got = await askPane($, { open: { asked, mac: signOpen(key, asked) } })
    if (typeof got === 'object') return $.ui.toast(got.refused)
    if (got === undefined) return $.ui.toast(`The Brigade service did not answer, so ${name} may not have opened.`)
    if (said.canOpen === true) return $.ui.toast(`Opening ${name} in the app`)
    $.ui.toast(`Opening ${name} in Codex. ${member?.isLive
      ? 'Branch chat there works in the same folder.'
      : 'What you write there works in the same folder, and Brigade does not see it.'}`)
  } finally {
    linking.delete(asked)
  }
}

// The Desktop menu's Split: the tool route alone, for a card with a Desktop
// session id, one press at a time. A route that opened nothing and showed no
// reason says so in one fixed line; it never goes on to the link.
const SPLIT_NONE = "Split isn't available here. Use Open."
export async function openSplit($: EngineInterface, c: Card) {
  const session = toolSession(c)
  if (session === undefined || opening.has(session)) return
  opening.add(session)
  try {
    const route = await viaToolRoute($, session).catch(() => ({ opened: false, shown: false }))
    if (!route.opened && !route.shown) $.ui.toast(SPLIT_NONE)
  } finally {
    opening.delete(session)
  }
}

// The link route: the host's opener, one press per link at a time.
async function viaLink($: EngineInterface, c: Card, app: string) {
  await hostOpen($, app, {
    none: 'Open in app has no opener on this system.',
    failed: program => `Could not open ${oneLine(c.title, 40)} with ${program}.`,
    // explorer.exe exits 1 even when it hands the link on, so on every host the
    // toast reports the exit code rather than judging it.
    done: code => `Opening ${oneLine(c.title, 40)} in the app (${code})`,
  })
}

// The words a host-opener press shows. `done` is left out where a finished run
// shows nothing.
type OpenerWords = { none: string; failed: (program: string) => string; done?: (exitCode: number) => string }

// The host's opener (explorer.exe, /usr/bin/open or /usr/bin/xdg-open, as the
// host is proven below) given one address as one argument, with no shell, for at
// most 15 s, one press per address at a time. The address is a link the caller
// built from constants and a checked id: the app link of a card's Desktop chat,
// (the-pact#580) a Linear item's page, or (GRIM-204) a pill's pull request page.
export async function hostOpen($: EngineInterface, app: string, words: OpenerWords) {
  if (linking.has(app)) return
  linking.add(app)
  try {
    let os: HostOs | 'next' | undefined = 'next'
    try {
      if (windowsEnv('OS', await $.env.get('OS')) || windowsEnv('SystemRoot', await $.env.get('SystemRoot')) || windowsEnv('windir', await $.env.get('windir'))) os = 'windows'
      else for (const [probe, file] of HOST_PROBES) {
        os = probeHost(probe, await statPath($, file))
        if (os !== 'next') break
      }
    } catch {
      os = undefined
    }
    if (os === 'next' || os === undefined) {
      $.ui.toast(words.none)
      return
    }
    const argv = openerArgv(os, app)
    const ran = await $.process.run(argv, { timeoutMs: 15000 }).catch(() => undefined)
    // The rejection's own text is never shown: name the program instead.
    if (ran === undefined) {
      $.ui.toast(words.failed(argv[0] ?? ''))
      return
    }
    if (words.done !== undefined) $.ui.toast(words.done(ran.exitCode))
  } finally {
    linking.delete(app)
  }
}

// A pill press (issue 513, S2; GRIM-204): the pull request's github.com page,
// built by `prUrl` from the card's checked number and the repository `pullRepo`
// gives, goes to the host opener Open in app uses (`hostOpen`), as one argument
// with no shell. No `gh` runs, so no `gh` login stands between the press and the
// page: Claude Code hands its own environment to the mod's runs, and a `gh` set
// up there for another identity can fail every run. The card is found again by
// place and title; one that moved, or has no link, does nothing. A failed start
// or no opener shows the one fixed toast; a finished run shows nothing, as
// explorer.exe exits 1 even when it hands the page on.
export const PILL_FAILED = 'Could not open the pull request'
// A card with several pull requests (GRIM-415) names which one by its place among
// them, `k`; a place the card does not hold does nothing.
export async function openPill($: EngineInterface, c: Card, k = 0) {
  const p = cardPrs(c)[k]
  if (p === undefined) return
  const number = prNumber(p)
  const repo = pullRepo(p, saidOf(c, p, k))
  const page = number === undefined || repo === undefined ? undefined : prUrl(repo, number)
  if (page === undefined) return
  await hostOpen($, page, { none: PILL_FAILED, failed: () => PILL_FAILED })
}

// A to-do's pull request link press on Desktop (issues 560 and the-pact#580): the pill's
// old route, `gh pr view <number> --web`, built by `ghViewRun` from the link's
// parse, with the repository behind a constant github.com host, after the same
// host check. No `gh` run opens an issue: an issue link is the engine's Link,
// with no press. One press per to-do at a time, keyed on the to-do's id. Failure is a refused or failed start, a
// non-zero exit or a timeout, and shows the one fixed toast.
const LINK_FAILED = 'Could not open the page'
const visiting = new Set<string>()
export async function openTodoLink($: EngineInterface, id: string, parts: LinkParts) {
  if (visiting.has(id)) return
  visiting.add(id)
  try {
    const run = withGhConfig(ghViewRun(parts.number, parts.repo, parts.kind), await ownGhConfigNow($))
    if (run === undefined || !(await hostTold($))) throw new Error('no run')
    const ran = await $.process.run([...run.argv], run.init)
    if (ran.exitCode !== 0) throw new Error('failed')
  } catch {
    $.ui.toast(LINK_FAILED)
  } finally {
    visiting.delete(id)
  }
}

// A to-do's Linear link press on Desktop (the-pact#580): the page address, built
// by `visitLinear` from constants, the slug the environment holds now and the
// parsed identifier, goes to the host opener the card's Open in app uses
// (`hostOpen`), as one argument with no shell. A plain link's checked address
// (`visitPlain`, brigade-panel C29) takes the same route. One press per to-do at a time,
// and one per address. Any failure shows the one fixed toast; a finished run
// shows nothing, as explorer.exe exits 1 even when it hands the page on.
export async function openLinearLink($: EngineInterface, id: string, address: string) {
  if (visiting.has(id)) return
  visiting.add(id)
  try {
    await hostOpen($, address, { none: LINK_FAILED, failed: () => LINK_FAILED })
  } finally {
    visiting.delete(id)
  }
}

// The workspace slug a Linear link's page needs: the environment variable
// GRIMOIRE_LINEAR_SLUG, checked by `linearSlug`. Unset, malformed or an
// unreadable environment is no slug, never an error.
export async function linearSlugNow($: EngineInterface): Promise<string | undefined> {
  try {
    return linearSlug(await $.env.get('GRIMOIRE_LINEAR_SLUG'))
  } catch {
    return undefined
  }
}
