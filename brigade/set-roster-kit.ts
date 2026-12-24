// What the tests of the mod's pane and tools share: the stand-in for the engine's file system and host, and the helpers
// that more than one of these files uses:
//
//   set-roster.test.ts      the set_roster tool, Open in app, usage and the top row
//   tool-log.test.ts        the log_decision tool
//   tool-start-stop.test.ts the tools that start and stop a session
//   pane-cards.test.ts      the cards, their menus, chips and links
//   pane-decisions.test.ts  the views, the live poll, how the pane opens, and the Decisions tab
//   pane-levels.test.ts     the autonomy slider and the levels
//   pane-panel.test.ts      the panel in a browser, reminders, quick actions and the footer
//   pane-watches.test.ts    the watches, the pane's key and the timers
//
// They are apart because `claude plugin test .` runs each file in a process of its own and ends one that takes ten
// minutes, which the one file they were came close to on Windows (GRIM-649). A test goes in the file of its subject.
//
// That runner gives a plugin no file system: every `$.fs` call the mod makes
// is answered by the hooks below, which hold a small file system in memory.
// Its answers about links are not guessed. Each one is built from
// recorded-stats.ts, what the real engine answered about real junctions,
// links and hard links (scripts/record-brigade-stats.mts records it). The
// config folder is a made-up one, reached through the transcript path the
// session start reports, as in a session; nothing here touches a real one.
//
// Each test checks what the owner and the pane would see: the file's text
// after the call, and the text the call returns.

import type { FsEntry, On, RenderSurface, ToolInfo } from 'claude-code'
import { expect, mock } from 'claude-code/testing'

import { movesOf, namedMember, newCardMemory, readCardSessions, sessionOfCard } from './card-sessions.ts'
import { mergeMarks, sha256Hex, shownDecisions, withArchive, withLeadFlags } from './decisions.ts'
import { liveOf, memberCards, memberOf, memberWord, readMembers, recordsFolder } from './dispatch.ts'
import type { Member } from './dispatch.ts'
import { WAKE_HEAD } from './lead-relay.ts'
import { hmacSha256Hex, keyOf, keyTagOf, nextRenewSecret, renewMessage, renewSecretOf, reportMessage, viewMessage } from './pane-key.ts'
import { quickAction, quickDigest } from './quick.ts'
import { RECORDED } from './recorded-stats.ts'
import { commandNote, LEVEL3_ENDED_NOTE, LEVEL3_PRESSED_NOTE } from './reminder.ts'
import { answerFor, appLink, openerArgv, parsePrList, statRejection } from './roster.ts'
import type { GhPr } from './roster.ts'
import { folderRefusal, originRefusal } from './start-run.ts'
import { nameKnown, resolveProgram, worktreeFolder } from './start.ts'
import { cardLook } from './view-model.mjs'
import { VIEW_SCHEMA } from './view-shape.mjs'
import type { ViewMember } from './view-shape.mjs'
import { cardPrs, cardRepo, drawnTitle, loosePulls, prRows, readCompactWindow, shownPulls, shownRows } from './view.ts'

export const TOOL = 'mcp__grimoire__set_roster'
export const OPEN_TOOL = 'mcp__ccd_window__open_session_in'
export const SID = '11111111-2222-3333-4444-555555555555'
// The host the tests run on, by where the engine loaded this file from: a
// drive letter is Windows. The engine resolves a path the way its host does,
// so the world's paths are the host's: `C:\cfg\.claude` on Windows,
// `/cfg/.claude` elsewhere (#481).
export const ON_WINDOWS = /^file:\/\/\/[A-Za-z]:/.test(import.meta.url)
export const SEP = ON_WINDOWS ? '\\' : '/'
export const ROOT = ON_WINDOWS ? 'C:' : ''
export const CONFIG = `${ROOT}${SEP}cfg${SEP}.claude`
export const HOME = `${ROOT}${SEP}cfg`
export const TRANSCRIPT = `${CONFIG}${SEP}projects${SEP}C--work${SEP}${SID}.jsonl`
// The data id of a plugin loaded from a folder of its own: grimoire@inline.
export const DATA = `${CONFIG}${SEP}plugins${SEP}data${SEP}grimoire-inline`
export const BRIGADE = `${DATA}${SEP}brigade`
export const FILE = `${BRIGADE}${SEP}${SID}.json`
export type Node =
  | { type: 'dir' }
  | { type: 'file'; data: { text: string; mtimeMs?: number } }
  | { type: 'link'; kind: 'junction' | 'dir-symlink' | 'file-symlink'; target: string }

// The world keeps every path in one spelling, `C:\a\b`; `hostPath` gives it
// back as the host spells it. Off Windows a `\` is a character of a name, not
// a separator, so it is held as NAME_BACKSLASH: a path the mod joins with `\`
// there lands on a file of its own, and the test that expects the real one
// fails.
export const NAME_BACKSLASH = '\u{E000}'
export const worldPath = (p: string) =>
  ON_WINDOWS ? p.replace(/\//g, '\\') : /^C:(\\|$)/.test(p) ? p : p.replace(/\\/g, NAME_BACKSLASH).replace(/^\//, 'C:/').replace(/\//g, '\\')
export const hostPath = (p: string) => (ON_WINDOWS ? p : p.replace(/^C:/, '').replace(/\\/g, '/').replaceAll(NAME_BACKSLASH, '\\'))
export const spelled = (p: string) => worldPath(p).replace(/\\+$/, '')
// Windows folds a path's case; Linux does not.
export const key = (p: string) => (ON_WINDOWS ? spelled(p).toLowerCase() : spelled(p))
export const parts = (p: string) => worldPath(p).split('\\').filter(Boolean)

export function makeFs() {
  const nodes = new Map<string, Node>()
  // Each path as it was first spelled, for a listing's names: the keys are
  // folded, as Windows folds a path.
  const spellings = new Map<string, string>()
  const log: string[] = []
  const put = (p: string, n: Node) => {
    if (!spellings.has(key(p))) spellings.set(key(p), spelled(p))
    nodes.set(key(p), n)
  }
  const dirs = (p: string) => {
    const ps = parts(p)
    for (let i = 1; i <= ps.length; i++) {
      const at = ps.slice(0, i).join('\\')
      if (!nodes.has(key(at))) put(at, { type: 'dir' })
    }
  }
  // Walks a path as the OS would: every link before the last part is
  // followed, and the last one only when asked. A missing part, or a file
  // where a folder should be, is missing (ENOENT, as recorded on Windows).
  const walk = (p: string, followLast: boolean, depth = 0): { real: string; node: Node } | undefined => {
    if (depth > 20) return undefined
    const ps = parts(p)
    let real = ps[0] ?? ''
    let node: Node = { type: 'dir' }
    for (let i = 1; i < ps.length; i++) {
      if (node.type !== 'dir') return undefined
      const next = `${real}\\${ps[i]}`
      const found = nodes.get(key(next))
      if (found === undefined) return undefined
      if (found.type === 'link' && (i < ps.length - 1 || followLast)) {
        const to = walk(found.target, true, depth + 1)
        if (to === undefined) return undefined
        real = to.real
        node = to.node
      } else {
        real = next
        node = found
      }
    }
    return { real, node }
  }
  const sizeOf = (n: Node) => (n.type === 'file' ? new TextEncoder().encode(n.data.text).length : 0)
  const mtimeOf = (n: Node) => (n.type === 'file' ? n.data.mtimeMs ?? 0 : 0)
  // What the engine answers, built from the recording.
  const stat = (p: string) => {
    const own = walk(p, false)
    if (own === undefined) return undefined
    if (own.node.type === 'link') {
      const to = walk(p, true)
      const shape = RECORDED.stats[to === undefined ? (own.node.kind === 'file-symlink' ? 'broken-file-symlink' : 'broken-junction') : own.node.kind]
      return {
        kind: shape.kind,
        size: to === undefined ? 0 : sizeOf(to.node),
        mtimeMs: to === undefined ? 0 : mtimeOf(to.node),
        isLink: shape.isLink,
        ...(shape.realPath === 'target' && to !== undefined ? { realPath: hostPath(to.real) } : {}),
      }
    }
    const shape = RECORDED.stats[own.node.type === 'dir' ? 'folder' : 'file']
    return { kind: shape.kind, size: sizeOf(own.node), mtimeMs: mtimeOf(own.node), isLink: shape.isLink, realPath: hostPath(own.real) }
  }
  // A folder's listing as the engine answers it: each entry by the name it
  // was spelled with, its kind and isLink as recorded for that kind of entry.
  const list = (p: string) => {
    const at = walk(p, true)
    if (at === undefined || at.node.type !== 'dir') return undefined
    const parent = key(at.real)
    const out: { name: string; kind: FsEntry['kind']; isLink: boolean; size: number; mtimeMs: number }[] = []
    for (const [k, n] of nodes) {
      const i = k.lastIndexOf('\\')
      if (i < 0 || k.slice(0, i) !== parent) continue
      const shape = RECORDED.list.entries[n.type === 'dir' ? 'folder' : n.type === 'file' ? 'file' : n.kind]
      out.push({ name: (spellings.get(k) ?? k).slice(i + 1), kind: shape.kind as FsEntry['kind'], isLink: shape.isLink, size: sizeOf(n), mtimeMs: mtimeOf(n) })
    }
    return out
  }
  // A write as the engine's: folders made as needed, and a link at the end
  // followed, a broken one creating its target.
  const write = (p: string, text: string) => {
    const ps = parts(p)
    const parent = walk(ps.slice(0, -1).join('\\'), true)
    let folder = parent?.real
    if (folder === undefined) {
      dirs(ps.slice(0, -1).join('\\'))
      folder = walk(ps.slice(0, -1).join('\\'), true)?.real ?? ps.slice(0, -1).join('\\')
    }
    const at = `${folder}\\${ps[ps.length - 1]}`
    const there = nodes.get(key(at))
    if (there?.type === 'link') return write(there.target, text)
    if (there?.type === 'file') there.data.text = text
    else put(at, { type: 'file', data: { text } })
    log.push(`write ${hostPath(at)} ${text.slice(0, 200)}`)
  }
  const text = (p: string) => {
    const n = walk(p, true)?.node
    return n?.type === 'file' ? n.data.text : undefined
  }
  // A file removed, as a session that ended removes its own.
  const drop = (p: string) => nodes.delete(key(p))
  return { nodes, log, put, dirs, walk, stat, list, write, text, drop }
}

export const ENOENT = RECORDED.rejections.missing.replace(/^.*\) /, '')

export const WINDOWS = { OS: 'Windows_NT', SystemRoot: 'C:\\Windows', windir: 'C:\\Windows' }
// GRIM-204: every gh run the pane starts names the owner's own gh folder, the one gh picks
// on Windows with GH_CONFIG_DIR unset, over whatever folder Claude Code's environment names.
export const FAKE_APPDATA = 'C:\\fake\\AppData\\Roaming'
export const OWN_GH = { GH_CONFIG_DIR: 'C:\\fake\\AppData\\Roaming\\GitHub CLI' }
export const MAC_PROBE = '/System/Library/CoreServices/SystemVersion.plist'
export const LINUX_PROBE = '/usr/bin/xdg-open'
export const PROBES = [MAC_PROBE, LINUX_PROBE]
export const asProbe = (path: string) => PROBES.find(p => p === path.replace(/^[A-Za-z]:/, '').replace(/\\/g, '/'))
export const OPENERS = ['explorer.exe', '/usr/bin/open', '/usr/bin/xdg-open']
// A probe's answer: a stat as the engine gives it, or a rejection's message.
export type Probe = { kind: 'file' | 'dir' | 'other'; size: number; mtimeMs: number; isLink: boolean } | { reject: string }
export const A_FILE: Probe = { kind: 'file', size: 1, mtimeMs: 0, isLink: false }

export type World = ReturnType<typeof makeFs> & {
  open: boolean
  verdict: { decision: 'allow' | 'ask' | 'deny'; reason?: string; rule?: string }
  registered: string[]
  descriptions: Map<string, string>
  commands: Map<string, string>
  hints: Map<string, unknown>
  schemas: Map<string, any>
  roster: unknown[]
  toasts: string[]
  existsCalls: string[]
  failCheck: boolean
  /** Every offer fails, or only the named tool's. */
  failRegister: boolean | string
  /** While the pane is open, `ui.panes` rejects. */
  failPanes: boolean
  /** While the pane is closed, `ui.panes` rejects. */
  failPanesClosed: boolean
  /** While true, `ui.panes` never answers. */
  hangPanes: boolean
  /** The open answers, but the engine never lists the pane. */
  unlisted: boolean
  /** The open answers that the pane is not placed. */
  unplaced: boolean
  /** The next open places a pane that was listed but not placed. */
  placeOnOpen: boolean
  /** The open opens the pane, then rejects. */
  rejectOpen: boolean
  /** The engine's compaction answers a skip. */
  compactSkip: boolean
  /** What the engine's compaction answers in place of the messages it was given. */
  compactResult: unknown
  /** The compaction the engine was last handed. */
  compactSeen: any
  /** How many times the pane list was asked. */
  panesCalls: number
  holdWrite: boolean
  /** A path whose next write the engine refuses, once. */
  failWriteOnce?: string
  release: () => void
  errors: string[]
  files: string[]
  clock: ReturnType<typeof mock.clock>
  sid: string
  checks: string[]
  checkInputs: unknown[]
  stall: '' | 'tool list' | 'verdict'
  surfaces: string[]
  tools: unknown
  failList: boolean
  lists: number
  mcp: (args: Record<string, unknown>) => unknown
  mcpCalls: { server: string; tool: string; args: Record<string, unknown> }[]
  /** Whether the plugin's own MCP server is connected. */
  isServed: boolean
  /** A test's own answer for the Brigade service, in place of `serviceStandIn`. */
  service?: ($: any, e: any) => unknown
  /** The names `serviceStandIn` was asked to start, and the inputs of those it started. While `holdStart` is set, each start waits on it. */
  asked: string[]
  started: Record<string, unknown>[]
  holdStart?: Promise<void>
  /** The lead id `serviceStandIn` answers the mod's `status({engine: {lead: true}})` with, none when undefined, and the name of its lead record. */
  leadId?: string
  leadRecordName?: string
  /** How many times the mod asked for its lead's id. */
  leadAsks: number
  /** While set, the engine's answer for the OS variable, which the host rule asks inside a start's queue turn, waits on it. */
  holdHost?: Promise<void>
  /** How many times the engine was asked for the OS variable. */
  osAsked: number
  /** What the service says of this chat's copy, for the pane. */
  copy: Record<string, unknown>
  /** The service's answer to a call for Waiting on you by the pane's key: an object said as JSON, a string refused. With none, every such call is refused. */
  pane?: (given: any, config: unknown) => unknown
  /** The stand-in for what the service answers the pane, which a test's own `pane` can pass a call on to. */
  serve: (given: any) => Promise<unknown>
  paneCalls: any[]
  procs: string[][]
  env: Record<string, string>
  failEnv: boolean
  probes: Record<string, Probe>
  probed: string[]
  inits: unknown[]
  failRun: boolean
  holdRun: boolean
  releaseRun: () => void
  order: string[]
  usage: unknown
  /** Another plugin that rewrites the pane's state as it is set, as row 15 names. */
  plant?: (key: string, value: any) => any
  /** The keys of the state writes that asked to last with the transcript (GRIM-523). */
  lasting: string[]
  /** What the stand-in service read of the cards' sessions at each read: `live`, `warmth`, `meters` and `links`, each a list by card title. */
  said: [string, string][]
  /** What the pane asked the stand-in service to open, and what it answers in place of opening it: a refusal, nothing, or a wait. */
  opens: string[]
  openSays?: (asked: string) => unknown
  /** While set, no state write lands, so no drawing is drawn again. */
  noRedraw?: boolean
  /** With `noRedraw`, the level's own write still lands, for a test that reads
   *  the level a late pick set. */
  levelLands?: boolean
  /** Every value the pane set, by key, as JSON. */
  states: [string, string][]
  /** How many times the pane listed a folder other than the sessions folder,
   *  and a message to refuse those listings with. */
  listings: number
  listDeny: string
  /** Whether the pane is the shown tab, as `$.ui.panes()` says. */
  shown: boolean
  /** The usage the bottom of `turn.step` answers with, and how many session
   *  usage calls the plugins made. */
  stepUsage: unknown
  usageCalls: number
  /** How many times a plugin asked for the session id. */
  idCalls: number
  /** The breakdown each session usage call asked for (issue 533). */
  usageArgs: unknown[]
  /** A message the bottom of `turn.step` fails with after its first chunk, or ''. */
  stepFail: string
  /** While true, every `stat` waits for `releaseStat`, which lets them all go. */
  holdStat: boolean
  releaseStat: () => void
  /** The next `session.id` call is answered with the id it found, but only when `releaseId` runs. */
  holdNextId: boolean
  releaseId: () => void
  /** The next this many `session.id` calls are rejected. */
  rejectIds: number
  /** Session file names the sessions folder's listing adds, with no file behind
   *  them: a session that ended between the listing and the read. */
  ghosts: string[]
  /** What the fake `gh` answers: its output, exit code, error text, whether
   *  the engine cut the output short, and a message to fail to start with. */
  ghOut: string
  ghExit: number
  ghErr: string
  ghDeny: string
  /** The shape the stand-in service names in its snapshot, and what it answers in place of one. */
  viewSchema: string
  lookSays: unknown
  lastView: unknown
  /** The repository of the lead's folder, as the stand-in service reads it; whether it has not asked `gh` yet; and while `holdLook`, an ask waits for `releaseLook`. */
  leadRepo: string
  isCold: boolean
  holdLook: boolean
  releaseLook: () => void
  /** What the fake `gh` answers for a run whose environment names a repository
   *  as GH_REPO, by that value; a value it does not hold answers `ghOut`, as a
   *  host that ignored the environment would. */
  ghOutBy: Record<string, string>
  /** What the fake `gh` answers a read of one pull request by its number (GRIM-419), by that number; none answers an empty list. */
  ghOneBy: Record<string, string>
  /** Every `gh` start, its argv, and what it was started with. */
  ghCalls: string[][]
  /** The pull request watch's own run (brigade-panel C14), kept apart from the
   *  pane's list: its runs, with what each was started with, its exit code, and its
   *  answer by `GH_REPO`, the base repository's, `o/r`, under the empty name. */
  watchCalls: { argv: string[]; init: any }[]
  watchExit: number
  /** While true, one of its runs waits for `releaseWatch`. */
  holdWatch: boolean
  releaseWatch: () => void
  watchOut: Record<string, string>
  /** The watch's read of one pull request by its number (GRIM-419), by that number; none answers an empty list. */
  watchOneBy: Record<string, string>
  ghInits: unknown[]
  /** While true, a `gh` run waits for `releaseGh`. */
  holdGh: boolean
  releaseGh: () => void
  /** A test's own answer for a process, asked after the run is recorded: a value
   *  answers it, undefined leaves it to the answers below. */
  procHook?: (e: any) => unknown | Promise<unknown>
  /** The text of every row a plugin appended to the conversation. */
  notes: string[]
  /** The rows already stored when each turn.start reached the bottom of the chain, one entry per turn. */
  rowsAtTurn: string[][]
  /** Set to hold each appended row back until its promise settles. */
  onAppend: (() => Promise<void>) | undefined
  /** The period of each repeating timer a plugin started. */
  everies: number[]
  /** Where the security default is seated: a skill load raises no `skill.prompt`
   *  a user plugin sees. */
  seated: boolean
  /** How the engine answers a Skill call: run, refused, failed, or answered unsuccessful. */
  skillAnswer: 'ran' | 'deny' | 'error' | 'unsuccessful'
  /** What a head-chef load raises its `skill.prompt` with (source and plugin name). */
  loadedAs: Record<string, unknown>
  /** The test's own `$`, which raises the skill's `skill.prompt` inside a load. */
  top: any
}

// The engine beneath the plugin: the file system, the pane record, the
// session id, the verdict, and the record of what the plugin registered and
// set. Registered before the test's first call on `$`.
export function world(on: On, setup: (w: World) => void = w => w.dirs(`${CONFIG}${SEP}plugins`)): World {
  const w: World = Object.assign(makeFs(), {
    open: false,
    verdict: { decision: 'ask' as const },
    registered: [] as string[],
    descriptions: new Map<string, string>(),
    commands: new Map<string, string>(),
    hints: new Map<string, unknown>(),
    schemas: new Map<string, any>(),
    roster: [] as unknown[],
    toasts: [] as string[],
    existsCalls: [] as string[],
    failCheck: false,
    failRegister: false,
    failPanes: false,
    failPanesClosed: false,
    hangPanes: false,
    unlisted: false,
    unplaced: false,
    placeOnOpen: false,
    rejectOpen: false,
    compactSkip: false,
    compactResult: undefined,
    compactSeen: undefined,
    panesCalls: 0,
    holdWrite: false,
    release: () => {},
    errors: [] as string[],
    files: [] as string[],
    clock: undefined as unknown as ReturnType<typeof mock.clock>,
    sid: SID,
    checks: [] as string[],
    checkInputs: [] as unknown[],
    stall: '' as World['stall'],
    surfaces: ['desktop'],
    tools: [{ name: OPEN_TOOL, description: 'Open a session', mcp: true }] as unknown,
    failList: false,
    lists: 0,
    mcp: (() => ({ value: { content: [{ type: 'text', text: 'Opened session in a split pane (pane 1) beside this one.' }], isError: false } })) as World['mcp'],
    mcpCalls: [] as World['mcpCalls'],
    isServed: true,
    asked: [] as string[],
    started: [] as Record<string, unknown>[],
    leadId: LEAD_ID as string | undefined,
    leadAsks: 0,
    procs: [] as string[][],
    // APPDATA (a made-up path) names the owner's own gh folder for the pane's gh runs (GRIM-204).
    env: { ...WINDOWS, APPDATA: FAKE_APPDATA, [ON_WINDOWS ? 'USERPROFILE' : 'HOME']: HOME } as Record<string, string>,
    failEnv: false,
    osAsked: 0,
    probes: {} as Record<string, Probe>,
    probed: [] as string[],
    inits: [] as unknown[],
    failRun: false,
    holdRun: false,
    releaseRun: () => {},
    order: [] as string[],
    usage: undefined as unknown,
    states: [] as [string, string][],
    lasting: [] as string[],
    said: [] as [string, string][],
    opens: [] as string[],
    listings: 0,
    shown: true,
    listDeny: '',
    stepUsage: null as unknown,
    usageCalls: 0,
    idCalls: 0,
    usageArgs: [],
    stepFail: '',
    holdStat: false,
    releaseStat: () => {},
    holdNextId: false,
    releaseId: () => {},
    rejectIds: 0,
    ghosts: [] as string[],
    ghOut: '[]',
    ghExit: 0,
    ghErr: '',
    ghDeny: '',
    viewSchema: VIEW_SCHEMA,
    lookSays: undefined as unknown,
    serve: async () => undefined,
    lastView: undefined as unknown,
    leadRepo: 'o/r',
    isCold: false,
    holdLook: false,
    releaseLook: () => {},
    ghOutBy: {} as Record<string, string>,
    ghOneBy: {} as Record<string, string>,
    ghCalls: [] as string[][],
    watchCalls: [] as { argv: string[]; init: any }[],
    watchExit: 0,
    copy: {},
    paneCalls: [],
    holdWatch: false,
    releaseWatch: () => {},
    watchOut: {} as Record<string, string>,
    watchOneBy: {} as Record<string, string>,
    ghInits: [] as unknown[],
    holdGh: false,
    releaseGh: () => {},
    notes: [] as string[],
    rowsAtTurn: [] as string[][],
    onAppend: undefined,
    everies: [],
    seated: false,
    skillAnswer: 'ran' as World['skillAnswer'],
    loadedAs: { source: 'plugin', pluginName: 'grimoire' } as Record<string, unknown>,
    top: undefined as any,
  })
  // The engine keeps a sessions folder; a test plants the files in it.
  w.dirs(`${CONFIG}${SEP}sessions`)
  w.dirs(CONFIG)
  setup(w)
  // The clock, with the period of each timer the mod asks it for.
  w.clock = mock.clock(((event: any, ...rest: any[]) => {
    if (event !== 'clock.every') return (on as any)(event, ...rest)
    const own = rest.pop()
    return (on as any)(event, ...rest, ($: any, e: any, next: any) => (w.everies.push(e.ms), own($, e, next)))
  }) as any)
  const stat = async (_: unknown, e: any) => {
    if (w.holdStat) await new Promise<void>(res => { const before = w.releaseStat; w.releaseStat = () => { before(); res() } })
    // The host probes are answered from `w.probes`, before the Windows-shaped
    // file system. On Windows the engine hands the hook an absolute Unix path
    // resolved under the current drive's root, so a probe is known by its path
    // with the drive letter dropped and its separators made `/`.
    const probe = asProbe(e.path)
    if (probe !== undefined) {
      w.probed.push(probe)
      const p = w.probes[probe]
      if (p === undefined) return { deny: ENOENT }
      if ('reject' in p) return { deny: p.reject }
      return { value: p }
    }
    if (e.isService !== true) w.log.push(`stat ${e.path}`)
    const s = w.stat(e.path)
    return s === undefined ? { deny: ENOENT } : { value: e.resolve ? s : { ...s, realPath: undefined } }
  }
  on('fs.stat', stat as any)
  on('fs.write', async ($, e: any) => {
    if (w.holdWrite) await new Promise<void>(res => (w.release = res))
    if (w.failWriteOnce !== undefined && e.path === w.failWriteOnce) {
      w.failWriteOnce = undefined
      return { deny: 'EIO: i/o error' }
    }
    w.write(e.path, e.text)
    return { value: undefined }
  })
  const read = ($: unknown, e: any) => {
    w.log.push(`read ${e.path}`)
    const t = w.text(e.path)
    return t === undefined ? { deny: ENOENT } : { value: t }
  }
  on('fs.read', read as any)
  const list = ($: unknown, e: any) => {
    // The sessions folder, the plugins' data folder (issue 507: where the
    // other installs' folders are found, listed when a member's summary is
    // read), the decision log's and marks' folders (spec 402) and a
    // session's subagents folder (GRIM-578) are listed at each poll or tick; the count is the transcript finder's.
    const at = worldPath(String(e.path))
    const sessions = at.endsWith('\\sessions') || at.endsWith('\\plugins\\data') || at.endsWith('\\subagents') || /\\brigade\\(?:decisions|marks)$/i.test(at)
    if (!sessions) w.listings++
    w.log.push(`list ${e.path}`)
    if (w.listDeny !== '' && !sessions) return { deny: w.listDeny }
    const l = w.list(e.path)
    const ghosts = at.endsWith('\\sessions') ?w.ghosts.map(name => ({ name, kind: RECORDED.list.entries.file.kind as FsEntry['kind'], isLink: RECORDED.list.entries.file.isLink, size: 10, mtimeMs: 1 })) : []
    return l === undefined ? { deny: ENOENT } : { value: [...l, ...ghosts] }
  }
  on('fs.list', list as any)
  on('fs.exists', ($, e: any) => {
    w.existsCalls.push(e.path)
    return { deny: 'the mod must not ask exists' }
  })
  on('ui.open', () => {
    w.open = true
    if (w.rejectOpen) return { deny: 'forced open failure' }
    if (w.placeOnOpen) {
      w.placeOnOpen = false
      w.unplaced = false
    }
    return { value: w.unplaced ? { isPlaced: false, reason: 'the pane is too narrow' } : { isPlaced: true } }
  })
  on('ui.panes', () => {
    w.panesCalls++
    if (w.hangPanes) return new Promise<never>(() => {})
    return (w.open ? w.failPanes : w.failPanesClosed)
      ? { deny: 'forced panes failure' }
      : { value: w.open && !w.unlisted ? [{ id: 'brigade', title: 'Brigade', isShown: w.shown, isFocused: false, isPlaced: !w.unplaced }] : [] }
  })
  on('ui.toast', ($, e: any) => {
    w.toasts.push(String(e.text))
    return { value: undefined }
  })
  on('session.id', async () => {
    w.idCalls++
    if (w.rejectIds > 0) {
      w.rejectIds--
      return { deny: 'forced session.id rejection' }
    }
    const found = w.sid
    if (w.holdNextId) {
      w.holdNextId = false
      await new Promise<void>(res => (w.releaseId = res))
    }
    return { value: found }
  })
  on('tool.check', ($, e: any) => {
    // The Skill tool's own permission: the owner allows it, unless a test refuses the load.
    if (e.tool === 'Skill') return { decision: 'allow' }
    w.checks.push(String(e.tool))
    w.checkInputs.push(e.input)
    if (w.stall === 'verdict') return new Promise<never>(() => {})
    if (w.failCheck) throw new Error('forced')
    return w.verdict
  })
  on('tool.register', ($, e: any) => {
    if (w.failRegister === true || w.failRegister === e.name) return { deny: 'forced register failure' }
    w.registered.push(e.name)
    w.descriptions.set(e.name, String(e.description))
    w.schemas.set(e.name, e.inputSchema)
    return { value: { tool: `mcp__grimoire__${e.name}` } }
  })
  on('state.set', ($, e: any, next: any) => {
    if (w.noRedraw && !(w.levelLands && e.key === 'autonomy')) return { value: { isSet: true, version: 1 } } as any
    if (w.plant !== undefined) e = { ...e, value: w.plant(e.key, e.value) }
    w.states.push([String(e.key), JSON.stringify(e.value) ?? ''])
    if (e.lasts !== undefined) w.lasting.push(String(e.key))
    if (e.key === 'roster') {
      w.roster.push(e.value)
      w.log.push(`roster ${JSON.stringify(e.value)}`)
    }
    if (e.key === 'rosterError') w.errors.push(String(e.value))
    if (e.key === 'ticking') w.log.push(`state ticking ${JSON.stringify(e.value)}`)
    if (e.key === 'files') w.files.push(String(e.value?.current ?? ''))
    return next(e)
  })
  // The engine's own answer.
  on('classic.SessionStart', () => ({}))
  // A reload the test raises: the session's own answers for session.start and
  // the command it registers again.
  on('session.start', ($, e: any) => ({ cwd: e.cwd }))
  on('command.register', ($, e: any) => {
    w.commands.set(String(e.name), String(e.description))
    w.hints.set(String(e.name), e.argumentHint)
    return { value: { command: e.name } }
  })
  on('classic.UserPromptSubmit', () => ({}))
  // A skill's own text is the bottom of the chain: the engine hands it on whole.
  on('skill.prompt', ($, e: any) => ({ text: e.text }))
  // A row a plugin appends: kept as the engine keeps it, its text recorded.
  on('session.append', async ($, e: any, next: any) => {
    await w.onAppend?.()
    for (const block of e.message?.content ?? []) w.notes.push(String(block.text))
    return next(e)
  })
  // A skill loaded by the model's Skill call or by its typed command: the skill
  // expands inside the call, raising `skill.prompt`, unless the security
  // default is seated; a refused or failed call expands nothing.
  const expand = async (_$: any, name: string) => {
    if (w.seated) return
    await w.top.skill.prompt({ skill: name, text: SKILL_TEXT, frontmatter: {}, path: 'C:\\skills\\head-chef\\SKILL.md', ...w.loadedAs })
  }
  on('tool.call', { tool: 'Skill' }, (async ($: any, e: any) => {
    if (w.skillAnswer === 'deny') return { deny: 'the owner refused the skill' }
    if (w.skillAnswer === 'error') return { ref: 'r', result: 'no such skill', text: 'no such skill', isError: true }
    if (w.skillAnswer === 'unsuccessful') return { ref: 'r', result: { success: false, commandName: e.skill }, text: 'not loaded' }
    await expand($, e.skill)
    return { ref: 'r', result: { success: true }, text: `Launching skill: ${e.skill}` }
  }) as any)
  // The bottom of the chain, where the engine builds the turn's first request: it records the rows stored by now.
  on('turn.start', ($, e: any) => {
    w.rowsAtTurn.push([...w.notes])
    return { turnId: e.turnId }
  })
  // The engine's own band above the prompt: one empty box, so a band that
  // draws nothing of its own shows only it.
  on('ui.render', { component: 'AbovePrompt' }, ($, e) => $.ui.resolve(e).Box({ key: 'engine' }))
  // The engine's own mode labels and its empty room beside the prompt.
  on('ui.render', { component: 'SessionMode' }, ($, e) => $.ui.resolve(e).Box({ key: 'engine' }))
  on('ui.render', { component: 'BesidePrompt' }, ($, e) => $.ui.resolve(e).Box({ key: 'engine' }))
  // The engine's own compaction: the conversation as it was handed down, a
  // result the test gives, or a skip.
  on('session.compact', ($, e: any) => {
    w.compactSeen = e
    if (w.compactSkip) return { skip: 'a classic hook blocked it' }
    return (w.compactResult ?? { messages: e.messages }) as any
  })
  for (const command of ['head-chef', 'grimoire:head-chef']) {
    on('command.run', { command }, async ($: any) => {
      await expand($, command)
      return { text: '' }
    })
  }
  // Where the session is drawn: the Desktop app, unless a test says otherwise.
  on('session.surfaces', () => ({ value: w.surfaces as RenderSurface[] }))
  // The engine's own measurement, which echoes the units that moved.
  on('session.measure', (_$, e: any) => ({ changed: e.changed }))
  // This session's usage reading, when a test gives one; else the kit's own.
  on('session.usage', ($, e: any, next: any) => {
    w.usageCalls++
    w.usageArgs.push(e?.breakdown)
    if (w.usage === 'fail') return { deny: 'forced usage failure' }
    return w.usage === undefined ? next(e) : { value: w.usage }
  })
  // The model's side of a step and a turn end: one text block, then a stop
  // carrying `w.stepUsage`, as the engine streams it.
  on('turn.step', async function* (_$: any, e: any) {
    const usage = w.stepUsage as any
    yield { kind: 'text', index: 0, text: 'hi' }
    if (w.stepFail !== '') throw new Error(w.stepFail)
    yield { kind: 'stop', stopReason: 'end_turn', usage }
    return { turnId: e.turnId, index: e.index, answer: 'hi', toolUses: [], stopReason: 'end_turn', usage }
  })
  on('turn.complete', async (_$: any, e: any) => ({ text: e.answer, usage: undefined }))
  on('tool.list', () => {
    w.lists++
    if (w.stall === 'tool list') return new Promise<never>(() => {})
    return w.failList ? { deny: 'forced list failure' } : { value: w.tools as ToolInfo[] }
  })
  on('env.get', async ($, e: any) => {
    if (e.name === 'OS') {
      w.osAsked += 1
      await w.holdHost
    }
    if (w.failEnv) return { deny: 'forced env failure' }
    return { value: Object.hasOwn(w.env, e.name) ? w.env[e.name] : undefined }
  })
  on('mcp.connect', ($, e: any) => ({ value: w.isServed && e.server === 'brigade' ? { isConnected: true, server: BRIGADE_SERVER } : { isConnected: false, reason: 'failed', message: 'SECRET' } }) as any)
  on('mcp.call', async ($, e: any) => {
    if (e.server === BRIGADE_SERVER) {
      // As measured on 2.1.336, the engine shows a mod's own call on a server to the `tool.call` hooks, the mod's own
      // too, before the server gets it, and a refusal there rejects the call. Only the test's own `$` can raise that
      // here. Nothing in the test serves the tool, so any answer but a refusal of a hook is left out.
      const shown = await w.top?.tool.call({ tool: `mcp__plugin_grimoire_brigade__${e.tool}`, ...e.args })
      if (shown?.deny !== undefined) return { deny: `refused: ${shown.deny}` }
      if (e.args.engine?.copy === true) return { value: { content: [{ type: 'text', text: JSON.stringify(w.copy) }], isError: false } }
      // The mod asks for its lead's id before a start (brigade-panel C47).
      if (e.tool === 'status' && JSON.stringify(e.args) === '{"engine":{"lead":true}}') {
        w.leadAsks++
        return { value: { content: [{ type: 'text', text: JSON.stringify(w.leadId === undefined ? {} : { leadId: w.leadId }) }], isError: false } }
      }
      if (e.args.engine?.pane !== undefined) {
        w.paneCalls.push(e.args.engine.pane)
        // With no service of the test's own, the mod gets its key as it loads, its reports are kept, and it is given its snapshot.
        const given = (await w.pane?.(e.args.engine.pane, e.args.engine.config)) ?? (w.pane === undefined ? await w.serve(e.args.engine.pane) : undefined) ?? 'Refused: no key here.'
        // A call that never reached the service: no text comes back.
        if (given === UNREACHED) return { value: { content: [], isError: false } }
        return { value: { content: [{ type: 'text', text: typeof given === 'string' ? given : JSON.stringify(given) }], isError: typeof given === 'string' } }
      }
      return (w.service ?? service)($, e) as any
    }
    w.order.push('mcp')
    w.mcpCalls.push({ server: e.server, tool: e.tool, args: e.args })
    return w.mcp(e.args) as any
  })
  // Every process, an opener among them, is recorded, with what it was started with. An opener can be made to fail
  // to start, or to run until released.
  const run = async (_: unknown, e: any) => {
    w.procs.push([...e.argv])
    w.inits.push(e.init)
    const answered = await w.procHook?.(e)
    if (answered !== undefined) return { value: answered } as any
    if (e.argv[0] === 'gh' && e.argv[1] === 'api') {
      w.watchCalls.push({ argv: [...e.argv], init: e.init })
      const repo = e.init?.env?.GH_REPO === 'o/r' ? undefined : e.init?.env?.GH_REPO
      // Unless a test says otherwise, what the pane's own list gave, with nothing to note.
      const same = () => JSON.stringify(JSON.parse(repo === undefined ? w.ghOut : (w.ghOutBy[repo] ?? w.ghOut)).map((p: any) => watchedPr(p.number, 'o/r', { url: p.url, isDraft: p.isDraft === true, mergeStateStatus: 'BLOCKED' })))
      const one = e.argv.find((a: string) => a.startsWith('pr='))
      const stdout = one !== undefined ? (w.watchOneBy[one.slice(3)] ?? '[]') : (w.watchOut[repo ?? ''] ?? same())
      if (w.holdWatch) await new Promise<void>(res => { w.releaseWatch = res })
      return { value: { exitCode: w.watchExit, stdout, stderr: w.ghErr, isStdoutTruncated: false, isStderrTruncated: false } }
    }
    if (e.argv[0] === 'gh') {
      w.ghCalls.push([...e.argv])
      w.ghInits.push(e.init)
      if (w.holdGh) await new Promise<void>(res => { const before = w.releaseGh; w.releaseGh = () => { before(); res() } })
      if (w.ghDeny !== '') return { deny: w.ghDeny }
      return { value: { exitCode: w.ghExit, stdout: '', stderr: w.ghErr, isStdoutTruncated: false, isStderrTruncated: false } }
    }
    if (OPENERS.includes(e.argv[0])) {
      w.order.push(`run ${e.argv[0]}`)
      if (w.failRun) return { deny: 'spawn failed: SECRET_TOKEN=abc123' }
      // One release lets every held opener go.
      if (w.holdRun) await new Promise<void>(res => { const before = w.releaseRun; w.releaseRun = () => { before(); res() } })
    }
    return { value: { exitCode: e.argv[0] === 'explorer.exe' ? 1 : 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  }
  on('process.run', run as any)
  w.serve = snapshotStandIn(w, { stat, read, list, run })
  const service = serviceStandIn(w, stat, run)
  return w
}

// A stand-in for the service's snapshot of a lead (docs/adr/0074-every-brigade-adapter-reads-one-snapshot.md), from its
// mod's last report and what `gh` would print: the pull requests, the quick actions and each card's session and member, which are what the pane takes
// from it, formed by the service's own rules in view.ts and card-sessions.ts. The sessions and records are read from this
// world's files, as often as the service reads them. `leadRepo` is the repository of the lead's folder. What the service
// asks `gh`, and how often, is tested in brigade/service/pulls.test.mts and members.test.mts.
export const CHECKOUT = decodeURIComponent(new URL('..', import.meta.url).pathname).replace(/^\/(?=[A-Za-z]:)/, '').replace(/\/$/, '').replaceAll('/', SEP)
export function snapshotStandIn(w: World, on: Record<'stat' | 'read' | 'list' | 'run', (_: unknown, e: any) => any>) {
  const answered = async (call: any) => {
    const answer = await call
    if ('deny' in answer) throw new Error(answer.deny)
    return answer.value
  }
  const files = {
    live: () => true,
    now: async () => w.clock.now(),
    stat: (path: string) => answered(on.stat(undefined, { path, resolve: true, isService: true })),
    read: (path: string) => answered(on.read(undefined, { path })),
    list: (path: string) => answered(on.list(undefined, { path })),
  }
  const memory = newCardMemory()
  const records = new Map()
  const liveExtras = new Map<string, { now?: { label: string; since: number }; stage?: string; acts?: ViewMember['acts']; inTerminal?: number; settings?: string }>()
  let own: Member[] = []
  let readAt = -Infinity
  const readSessionsNow = async () => {
    if (w.clock.now() - readAt < 10_000) return
    readAt = w.clock.now()
    const folder = recordsFolder(CONFIG, { profile: HOME, home: HOME }, w.stat(`${CHECKOUT}${SEP}.git`) && CHECKOUT)
    if (folder !== undefined) {
      own = (await readMembers(folder, files as any, records)).members
      liveExtras.clear()
      for (const m of own) {
        try {
          const parsed = JSON.parse(await files.read(`${folder}${SEP}${m.id}.json`))
          liveExtras.set(m.id, { now: parsed?.now, stage: parsed?.stage, acts: parsed?.acts, inTerminal: parsed?.inTerminal, settings: parsed?.settings })
        } catch {
          // Ignore unreadable or missing stand-in record files.
        }
      }
    }
    const cards: any[] = state.roster?.cards ?? []
    await readCardSessions(memory, cards, own, CONFIG, files as any).catch(() => undefined)
    const compactAt = await readCompactWindow(CONFIG, files)
    // A list that the test plants is what the service found in its place.
    const found = [...memory.found]
    const lists = {
      live: cards.flatMap(c => {
        const its = memory.found.get(c.title)
        const said = its?.session ? { value: its.session.state, shown: its.session.name, move: its.move } : liveOf(c, own, w.clock.now())
        return said ? [{ name: c.title, ...said }] : []
      }),
      warmth: found.flatMap(([name, { cache }]) => (cache ? [{ name, ...cache }] : [])),
      meters: found.flatMap(([name, { meter }]) => (meter ? [{ name, ...meter }] : [])),
      links: [...memory.links].map(([name, value]) => ({ name, value })),
    }
    const its = new Map(found)
    for (const [key, list] of Object.entries(lists)) {
      const planted: any = w.plant?.(key, list) ?? list
      w.said.push([key, JSON.stringify(planted)])
      if (planted === list) continue
      const field = { live: 'session', warmth: 'cache', meters: 'meter' }[key] as string
      for (const [title, one] of its) its.set(title, { ...one, [field]: undefined, ...(key === 'live' ? { move: undefined } : {}) })
      for (const { name, ...one } of Array.isArray(planted) ? planted.filter(p => typeof p?.name === 'string') : []) {
        its.set(name, { ...its.get(name), ...(key === 'live' ? { session: { state: one.value, name: one.shown ?? name }, move: one.move } : { [field]: { ...(key === 'meters' ? { compactAt } : {}), ...one } }) } as any)
      }
    }
    memory.found = its
  }
  const shownMember = (m: Member, now: number) => {
    const named = namedMember(m, now)
    const extra = liveExtras.get(m.id)
    return {
      ...(extra?.settings !== undefined ? { settings: extra.settings } : {}),
      member: {
        ...named,
        acts: extra?.acts ?? (m.chat === undefined ? [] : ['open' as const]),
        ...(extra?.inTerminal !== undefined ? { inTerminal: extra.inTerminal } : {}),
        ...(named.state === 'working' && extra?.now !== undefined ? { now: extra.now } : {}),
        ...(named.isLive && extra?.stage !== undefined ? { stage: extra.stage } : {}),
      },
    }
  }
  /** A press on Open, with the opener this world's host has. */
  const opened = async ({ card: title, member: id }: any): Promise<unknown> => {
    const card = state.roster.cards.find((c: any) => drawnTitle(c.title) === title)
    const link = id === undefined ? card && appLink(card, memory.links.get(title)) : own.find(m => m.id === id)?.chat
    if (link === undefined) return 'Refused: no chat.'
    const ran = await on.run(undefined, { argv: openerArgv(w.env.OS === 'Windows_NT' ? 'windows' : w.probes[MAC_PROBE] === A_FILE ? 'macos' : 'linux', link) })
    return 'deny' in ran ? 'Refused: the app could not be opened on this machine.' : {}
  }
  let state: any
  let stateText = ''
  let [version, before] = [0, '']
  /** The asks whose signature was checked, and what the last snapshot was made from: the pane asks every second of the mock clock. */
  const signed = new Set<string>()
  let [madeFrom, made]: [string, unknown] = ['', undefined]
  /** By repository, the last answer, which stays while `gh` gives none. */
  const known = new Map<string, ReadonlyMap<number, GhPr>>()
  const lookedUp = (repo: string, numbers: readonly number[]) => {
    const read = (stdout: string) => {
      const listed = w.ghExit !== 0 ? undefined : parsePrList(stdout)
      return listed !== undefined && 'value' in listed ? answerFor(repo, listed.value) : undefined
    }
    const listed = read(repo === w.leadRepo ? w.ghOut : (w.ghOutBy[repo] ?? w.ghOut))
    if (listed === undefined) return false
    known.set(repo, new Map([...listed, ...numbers.filter(n => !listed.has(n)).flatMap(n => [...(read(w.ghOneBy[n] ?? '[]') ?? [])])]))
    return true
  }
  /** The entries as the service takes them out of the report, and the view's own rules on them. */
  const decisionsOf = (wanted: any, now: number) => {
    if (state.log === undefined) return undefined
    const logs = withArchive(state.session, state.name, state.log ?? undefined, state.archive ? [{ n: 1, part: state.archive }] : [])
    return shownDecisions({ logs, states: withLeadFlags(mergeMarks([state.marks], now), logs, state.session) }, state.session, wanted)
  }
  const sectionsOf = (now: number, chosen: any) => {
    // As the service does, a card that names no repository takes its member's (GRIM-509).
    const cards: any[] = (state.roster?.cards ?? []).map((c: any) => {
      const its = c.repo === undefined ? memberOf(c, own, -Infinity)?.repository : undefined
      return its === undefined || its.toLowerCase() === w.leadRepo.toLowerCase() ? c : { ...c, repo: its }
    })
    const wanted = new Map<string, number[]>()
    for (const p of cards.flatMap(c => cardPrs(c))) {
      const repo = p.repo === undefined ? w.leadRepo.toLowerCase() : cardRepo(p)
      if (repo !== undefined) wanted.set(repo, [...(wanted.get(repo) ?? []), Number(p.pr)])
    }
    const loose = loosePulls(state.prs, cards, w.leadRepo.toLowerCase())
    for (const { repo, number } of loose) wanted.set(repo, [...(wanted.get(repo) ?? []), number])
    // The service answers its first look from what it knows, and asks `gh` after it.
    const isDown = !w.isCold && [...wanted].map(([repo, numbers]) => lookedUp(repo, numbers)).includes(false)
    const [base, pinned, moves] = [known.get(w.leadRepo.toLowerCase()) ?? new Map<number, GhPr>(), [...(known.get(w.leadRepo.toLowerCase())?.values() ?? [])][0]?.repo ?? w.leadRepo, movesOf(cards, own, memory.found, now)]
    const groups = prRows(cards, new Set(), base, now, moves, known, undefined, pinned, loose)
    const rows = [...groups.open, ...groups.draft, ...groups.merged, ...groups.closed].flatMap(r => r.stack ?? [r])
    return {
      cards: [...cards.map((c, i) => {
        const quick = quickAction(c, { base, named: known, pinned }, moves)
        const member = memberOf(c, own, now)
        return { title: c.title, work: c.work, settings: c.settings, since: c.since, ...sessionOfCard(c, own, { known: memory.found, links: memory.links, moves, reports: state.reports, now }), ...(member ? shownMember(member, now) : {}), pulls: shownPulls(rows, c, i), ...(quick ? { quickAction: { ...quick, quickDigest: quickDigest(quick.action, c.title, quick.line) } } : {}) }
      }), ...memberCards(cards, own, now).map(({ member, status }) => ({ title: member.name, work: member.issue ?? '', ...cardLook({ status, state: memberWord(member, now), isCard: false }), since: member.stateAt, ...shownMember(member, now) }))],
      pullRequests: { ...shownRows(groups), ...(isDown ? { unavailable: true } : {}) },
      decisions: decisionsOf(chosen, now) ?? null,
    }
  }
  /** The snapshot, numbered by what it holds. */
  const snapshot = ({ epoch, version: _, ...wanted }: any) => {
    // Ages are told by the minute, so one made in this minute from the same answers still holds.
    const from = JSON.stringify([stateText, Math.floor(w.clock.now() / 60000), w.ghOut, w.ghOutBy, w.ghOneBy, w.ghExit, w.leadRepo, w.isCold, w.viewSchema, wanted, [...memory.found], [...memory.links], own, [...liveExtras]])
    if (from === madeFrom) return made
    madeFrom = from
    made = newSnapshot(wanted)
    return made
  }
  const newSnapshot = (wanted: any) => {
    const sections = sectionsOf(w.clock.now(), wanted)
    // As the service numbers it: another session's report is another snapshot, also when it draws the same.
    const text = JSON.stringify([state?.session, sections])
    if (text !== before) [version, before] = [version + 1, text]
    const header = { schema: w.viewSchema, epoch: 'e1', version, lead: LEAD_ID, audience: 'page', builtAt: w.clock.now(), omitted: [], errors: sections.decisions ? {} : { decisions: LOG_DAMAGED } }
    return { header, autonomy: { level: 1, setAt: 0 }, todos: [], requests: [], ownerList: [], usage: [], ...sections }
  }
  return async (asked: any): Promise<unknown> => {
    if (asked.key === true) return { key: PANE_KEY }
    if (asked.report !== undefined) {
      stateText = asked.report.state
      state = JSON.parse(stateText)
      return {}
    }
    if (asked.open !== undefined) {
      expect(asked.open.mac).toBe(hmacSha256Hex(keyOf(PANE_KEY) as Uint8Array, `open\n${sha256Hex(asked.open.asked)}`))
      w.opens.push(asked.open.asked)
      return w.openSays ? w.openSays(asked.open.asked) : opened(JSON.parse(asked.open.asked))
    }
    if (asked.look === undefined) return undefined
    if (w.lookSays !== undefined) return w.lookSays
    if (state === undefined) return 'Refused: no report of this lead.'
    // The words it signs, spelled out: what the service checks is in brigade/service/pane-keys.ts.
    if (!signed.has(`${asked.look.mac} ${asked.look.asked}`)) expect(asked.look.mac).toBe(hmacSha256Hex(keyOf(PANE_KEY) as Uint8Array, `look\n${sha256Hex(asked.look.asked)}`))
    signed.add(`${asked.look.mac} ${asked.look.asked}`)
    if (w.holdLook) await new Promise<void>(res => { const before = w.releaseLook; w.releaseLook = () => { before(); res() } })
    const wanted = JSON.parse(asked.look.asked)
    await readSessionsNow()
    const view = snapshot(wanted)
    if (w.lookSays !== undefined) return w.lookSays
    w.lastView = view
    // The service holds this one until something changes. A held call slows the mock clock's every step, so it is answered here.
    return wanted.epoch === 'e1' && wanted.version === version ? { unchanged: true } : view
  }
}

/** The service's words for a log it cannot read. */
export const LOG_DAMAGED = 'the decision log on disk failed its check, so it was neither used nor changed'
export const BRIGADE_SERVER = 'plugin:grimoire:brigade'
/** What a test's pane service gives for a call that never reached the service. */
export const UNREACHED = 'unreached: no answer'
/** The lead id the stand-in service gives this session (brigade-service C47). */
export const LEAD_ID = '4c0ffee04c0ffee04c0ffee04c0ffee0'

// A stand-in for the Brigade service's answer to the mod's start (brigade-panel C47): the
// checkout's checks as brigade/service/checkout.ts runs them, over this world's files and programs, the one-live-name
// rule, the name rules over the facts the mod sends as brigade/service/members.ts applies them, and then a
// member that starts. What the service runs for it is tested in brigade/service/acp.test.mts; this
// proves the mod's side alone.
export function serviceStandIn(w: World, onStat: (_: unknown, e: any) => Promise<any>, onRun: (_: unknown, e: any) => Promise<any>) {
  const platform = ON_WINDOWS ? 'win32' : 'posix'
  const valueOf = (answer: any) => {
    if ('deny' in answer) throw new Error(answer.deny)
    return answer.value
  }
  return async (_: unknown, { tool, args }: any) => {
    const { harness, engine, ...input } = args
    const said = (answer: unknown) => ({ value: { content: [{ type: 'text', text: JSON.stringify(answer) }], isError: false } })
    if (tool !== 'start') return { deny: 'the stand-in serves the mod\'s start alone' }
    // brigade-panel C47: no input holds the lead; the engine facts carry the lead id the service gave, and no session title.
    expect([harness, typeof engine?.config, typeof engine?.session, engine?.leadId, 'leadName' in engine, 'lead' in input]).toEqual(['claude-code', 'string', 'string', w.leadId, false, false])
    w.asked.push(input.name)
    await w.holdStart
    const ports: any = {
      stat: async (path: string) => {
        const answer = await onStat(undefined, { path, resolve: true })
        return 'deny' in answer ? statRejection(answer.deny) : { found: answer.value }
      },
      run: async (argv: string[], init: unknown) => valueOf(await onRun(undefined, { argv, init })),
    }
    const folder = await folderRefusal(ports, input.folder, platform)
    if (folder !== undefined) return said({ refused: folder })
    const git = resolveProgram('git', w.env.PATH, platform, input.folder, p => w.stat(p)?.kind === 'file')
    if ('why' in git) return said({ refused: git.why })
    const origin = await originRefusal(ports, git.value, input.folder, input.repository)
    if (origin !== undefined) return said({ refused: origin })
    const live = w.started.map(one => String(one.name))
    if (live.some(name => name.toLowerCase() === input.name.toLowerCase())) return said({ refused: 'name: a live member already has this name' })
    const own = w.leadRecordName === undefined ? [] : [w.leadRecordName]
    const known = { titles: [...engine.titles, ...live], sessionNames: [...engine.sessionNames, ...own], tried: engine.tried, isComplete: engine.isComplete }
    const fresh = nameKnown(input.name, known)
    if ('why' in fresh) return said({ refused: fresh.why })
    w.started.push({ ...input, leadId: engine.leadId })
    return said({ result: `Started ${input.name}: member m${w.started.length}. Folder: ${worktreeFolder(input.folder, input.name, platform)}.` })
  }
}

// Every tool offered, in order, but the permission warning's, the decision
// log's, the level's and cleanup's two: every session offers the first at each
// start, and warning.test.tsx tests it; the other five are offered with
// set_roster at each of its sites, and the decision log's, cleanup's and
// slider's tests at the end check that. Any other
// tool offered still shows here.
export const OFFERED_WITH = ['show_permission_warning', 'log_decision', 'read_autonomy', 'stop_background_session', 'start_background_session', 'read_context']
export const rosterOffers = (w: { registered: string[] }) => w.registered.filter(name => !OFFERED_WITH.includes(name))
export const start = ($: any) => $.classic.SessionStart({ source: 'startup', session_id: SID, transcript_path: TRANSCRIPT })
export const brigade = ($: any) => $.command.run({ command: 'brigade', args: '' })
// Every refusal of a tool says what failed, then its next step on a line of its own (AGENTS.md,
// "Every refusal names its way out"). A deny is checked for that line and cut there, so a test pins
// what failed; the step is kept in lastNext for a test that pins it too.
export let lastNext: string | undefined
export const denied = (text: string): string => {
  const at = text.lastIndexOf('\nNEXT: ')
  lastNext = at < 0 ? '' : text.slice(at + '\nNEXT: '.length)
  if (lastNext === '' || lastNext.includes('\n')) throw new Error(`a refusal with no next step of its own: ${JSON.stringify(text)}`)
  return text.slice(0, at)
}
export const call = async ($: any, input: Record<string, unknown>): Promise<{ ok: boolean; text: string }> => {
  const r = await $.tool.call({ tool: TOOL, ...input })
  if (typeof r.deny === 'string') return { ok: false, text: denied(r.deny) }
  if (r.isError) return { ok: false, text: String(r.text ?? r.result) }
  return { ok: true, text: String(r.text ?? r.result) }
}

// The live sessions, as the engine keeps them: one file each in the config
// folder's sessions folder, which the pane reads every poll (#347). Each file
// also holds the kinds of field the pane never reads; earlier files go.
export const SESSIONS = `${CONFIG}${SEP}sessions`
export const liveRows = (w: World, rows: Record<string, unknown>[]) => {
  w.dirs(SESSIONS)
  for (const e of w.list(SESSIONS) ?? []) w.drop(`${SESSIONS}${SEP}${e.name}`)
  rows.forEach((r, i) => {
    const text = JSON.stringify({ pid: 100 + i, kind: 'interactive', messagingSocketPath: '\\\\.\\pipe\\cc-msg-x', bridgeSessionId: 'session_X', ...r })
    w.put(`${SESSIONS}${SEP}${100 + i}.json`, { type: 'file', data: { text } })
    w.put(`${SESSIONS}${SEP}${100 + i}.0123abcd.key`, { type: 'file', data: { text: 'KEY' } })
  })
}

export const card = (title: string, over: Record<string, unknown> = {}) => ({ title, work: 'w', settings: 's', status: 'working', ...over })
export const GOOD = { cards: [card('alpha'), card('beta', { status: 'idle' })], todos: [{ id: 't1', text: 'look' }] }

export const DESKTOP = 'local_0123abcd-4567-89ab-cdef-0123456789ab'
export const SEEDED = {
  cards: [
    card('alpha', { desktopId: DESKTOP }),
    card('beta', { url: 'https://claude.ai/code/session_ABC123' }),
    card('gamma', { bgId: 'ab12cd34' }),
    card('delta', { desktopId: 'local_NOT-HEX' }),
  ],
  todos: [{ id: 't1', text: 'look', session: 'alpha' }],
}
export const LINK = `claude://claude.ai/epitaxy/${DESKTOP}`

// The pane drawn on the desktop, so a press reaches a Button it drew.
export const PANE_PROPS = { title: 'Brigade', isFocused: false, bodyColumns: 80, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 200 }, view: {} }
export let mounted: any
/** Sets `mounted` from a test file: an import is read-only there. */
export const setMounted = (value: any) => { mounted = value }
export async function pane(on: On, $: any, surface: 'terminal' | 'desktop' = 'desktop', setup: (w: World) => void = () => {}) {
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.put(FILE, { type: 'file', data: { text: JSON.stringify(SEEDED) } })
    setup(w)
  })
  await start($)
  await brigade($)
  await w.clock.settle()
  mounted = await $.ui.mount({ plugin: 'grimoire', surface, component: 'Pane', requestId: 'brigade', props: PANE_PROPS })
  return w
}
export const press = (_$: any, key: string) => mounted.press({ key })
// Desktop's card actions sit in the `⋯` menu (issue 513, S5): `act` opens it and
// presses the item (Open there is `openlink`), `has` opens it, looks, and closes it.
// Any other surface keeps its own buttons.
export const MENU_KEY = /^(open|openlink|split|dismiss)-(\d+)-(.+)$/
export const menuItem = (verb: string) => (verb === 'open' ? 'openlink' : verb)
export async function act(m: any, surface: string, key: string) {
  const k = MENU_KEY.exec(key)
  // A finished card's Dismiss is on its row (GRIM-170), so no menu is opened for it.
  if (surface !== 'desktop' || k === null || (await m.find({ key })) !== undefined) return m.press({ key })
  await m.press({ key: `menu-${k[2]}-${k[3]}` })
  return m.press({ key: `${menuItem(k[1])}-${k[2]}-${k[3]}` })
}
export async function has(m: any, surface: string, key: string) {
  const k = MENU_KEY.exec(key)
  if (surface !== 'desktop' || k === null || (await m.find({ key })) !== undefined) return m.find({ key })
  const opener = `menu-${k[2]}-${k[3]}`
  if ((await m.find({ key: opener })) === undefined) return undefined
  await m.press({ key: opener })
  const found = await m.find({ key: `${menuItem(k[1])}-${k[2]}-${k[3]}` })
  await m.press({ key: opener })
  return found
}
export const explorer = (w: World) => w.procs.filter(p => p[0] === 'explorer.exe')
export const answer = (text: unknown, isError: unknown = false, type = 'text') => ({ value: { content: [{ type, text }], isError } })
export const BG_ID = '99999999-8888-7777-6666-555555555555'
export const openers = (w: World) => w.procs.filter(p => OPENERS.includes(p[0]))

// A Unix host has HOME, which names the owner's own gh folder (GRIM-204); a made-up path.
export const UNIX_HOME = { HOME: '/fake/home' }
export const macos = (w: World) => {
  w.env = { ...UNIX_HOME }
  w.probes = { [MAC_PROBE]: A_FILE }
}
// The macOS probe file is missing, so it rejects with ENOENT.
export const linux = (w: World) => {
  w.env = { ...UNIX_HOME }
  w.probes = { [LINUX_PROBE]: A_FILE }
}

export const SURFACES = ['terminal', 'desktop'] as const
export const D1 = 'local_11111111-1111-1111-1111-111111111111'
// Every status, out of group order, so the groups have to sort them.
export const ALL = {
  cards: [
    card('done-one', { status: 'done' }),
    card('work-one', { status: 'working' }),
    card('need-one', { status: 'idle' }),
    card('stop-one', { status: 'stopped' }),
    card('need-two', { status: 'idle' }),
  ],
  todos: [],
}

export async function grouped(on: On, $: any, roster: unknown, plant?: (key: string, value: any) => any) {
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.put(FILE, { type: 'file', data: { text: JSON.stringify(roster) } })
  })
  w.plant = plant
  // A report from another session reaches the bottom of the chain here.
  on('session.receive', (_: any, e: any) => e)
  await start($)
  await brigade($)
  await w.clock.settle()
  return w
}
// One mount per test: a second mount of the same pane is refused, so a test
// redraws the one it holds after a press, and reads it again.
export const mountOn = ($: any, surface: string) =>
  $.ui.mount({ plugin: 'grimoire', surface, component: 'Pane', requestId: 'brigade', props: PANE_PROPS })
export const textOf = async (m: any): Promise<string> => {
  await m.redraw(PANE_PROPS)
  return String((await m.findAll({}))[0]?.text ?? '')
}
// The drawn text from the first section bar on.
export const groupsOf = async (m: any): Promise<string> => {
  const text = await textOf(m)
  return text.slice(Math.max(0, text.search(/[▾▸] Waiting on you/)))
}
export const MINUTE = 60000
export const HOSTILE_TITLE = 'a<b>&amp;"q"\'s\'</svg><script>x</script>z'
export const warmCall = (name: string, idleMs: number, now: number, tokens = 150000, windowMs: number | null = 60 * MINUTE) =>
  windowMs === null ? { name, kind: 'call', at: now - idleMs, tokens } : { name, kind: 'call', at: now - idleMs, tokens, windowMs }
export const nodes = async (m: any): Promise<Drawn[]> => {
  await m.redraw(PANE_PROPS)
  return (await m.findAll({})) as Drawn[]
}
export const texts = (all: Drawn[], text: string) => all.filter(n => n.type === 'Text' && n.text === text)

export type Drawn = { type: string; props: Record<string, any>; text?: string; children: any[] }
export const drawnOf = async (m: any): Promise<Drawn[]> => {
  await m.redraw(PANE_PROPS)
  return (await m.findAll({})) as Drawn[]
}
export const imagesOf = (nodes: Drawn[]) => nodes.filter(n => n.type === 'Svg')
export const imageBy = (nodes: Drawn[], alt: RegExp) => imagesOf(nodes).find(n => alt.test(String(n.props.alt)))
// The Box that holds a node as a direct child.
export const boxAround = (nodes: Drawn[], child: (c: any) => boolean) => nodes.find(n => n.type === 'Box' && n.children.some(child))

export const MID = '55555555-6666-4777-8888-999999999999'
export const LAUNCH = `${CONFIG}${SEP}projects${SEP}C--work`
// Each call row carries its own message id, as Claude Code writes them; since
// #271 a row without one is not counted.
export let calls = 0
export const callAt = (at: number) =>
  JSON.stringify({
    type: 'assistant',
    timestamp: new Date(at).toISOString(),
    isSidechain: false,
    message: {
      id: `msg_${(calls += 1)}`,
      model: 'claude-opus-5-5',
      usage: { input_tokens: 6, cache_creation_input_tokens: 1000, cache_read_input_tokens: 150000, output_tokens: 300, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 1000 } },
    },
  })
export const bridge = (id: string) => JSON.stringify({ type: 'system', subtype: 'bridge_status', url: `https://claude.ai/code/session_${id}` })
// The pane with one idle card, `gamma`, whose session file names the
// launch folder, and a poll after `setup` plants its files.
export async function moved(on: On, $: any, setup: (w: World) => void) {
  const w = await grouped(on, $, { cards: [card('gamma', { status: 'idle' })], todos: [] })
  liveRows(w, [{ name: 'gamma', status: 'idle', sessionId: MID, cwd: 'C:\\work' }])
  w.dirs(LAUNCH)
  setup(w)
  await w.clock.advance(10000)
  await w.clock.settle()
  return w
}
export const METER_LIVE: Record<string, string> = { 'need-low': 'idle', 'need-over': 'idle', 'work-amber': 'busy', 'work-unknown': 'busy', 'done-full': 'idle' }
export const thirty = () => Array.from({ length: 30 }, () => 0)
export const meterRec = (name: string, at: number, tokens: number, window: number | null = 1000000) =>
  window === null ? { name, at, burn: thirty(), context: [5000, tokens] } : { name, at, window, burn: thirty(), context: [5000, tokens] }

// Plants the live states, warmth records and meters once the clock is known,
// then runs one more poll so they are stored.
export async function metered(on: On, $: any, roster: { cards: { title: string }[]; todos?: unknown[] }, meters: (now: number) => unknown, live: Record<string, string> = METER_LIVE) {
  let now: number | undefined
  const w = await grouped(on, $, roster, (key, value) => {
    if (now === undefined) return value
    if (key === 'meters') return meters(now)
    if (key === 'warmth') return Object.keys(live).map(name => warmCall(name, 10 * MINUTE, now as number))
    if (key === 'live') return Object.entries(live).map(([name, v]) => ({ name, value: v }))
    return value
  })
  now = w.clock.now() + 10000
  await w.clock.advance(10000)
  await w.clock.settle()
  return w
}
export const spoken = (n: any): string => (typeof n === 'string' ? n : n?.text ?? (n?.children ?? []).map(spoken).join(''))

// A transcript whose rows pass every check while their id, model and every
// other string field hold text shaped like a path or a secret.
export const leaky = (at: number, n: number) =>
  JSON.stringify({
    type: 'assistant',
    timestamp: new Date(at).toISOString(),
    isSidechain: false,
    uuid: 'D:\\vault\\someone\\.claude\\secret',
    parentUuid: '/srv/someone/.ssh/id_rsa',
    sessionId: 'sk-ant-api03-SECRET',
    cwd: 'D:\\vault\\someone\\work',
    gitBranch: 'tok_abc',
    requestId: 'req_sk-ant-SECRET',
    message: {
      id: `C--Users-someone-sk-ant-api03-SECRET-tok_${n}`,
      role: 'assistant',
      model: 'claude-opus-5-c--users-someone-sk-ant-secret',
      stop_reason: 'D:\\vault\\someone\\secret.txt',
      content: [{ type: 'text', text: 'sk-ant-api03-SECRET D:\\vault\\someone\\.claude\\projects\\x.jsonl' }],
      usage: { input_tokens: 6, cache_creation_input_tokens: 1000, cache_read_input_tokens: 150000, output_tokens: 300, service_tier: 'id_rsa', cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 1000 } },
    },
  })
export const turnEnd = ($: any, over: Record<string, unknown> = {}) =>
  $.turn.complete({ answer: 'done', durationMs: 5, isAborted: false, turnId: 'turn-1', reason: 'answer', ...over })

export const ghPr = (n: number, over: Record<string, unknown> = {}) => ({
  number: n,
  title: `Title ${n}`,
  state: 'OPEN',
  additions: 12,
  deletions: 3,
  updatedAt: '1970-01-01T00:00:00Z',
  url: `https://github.com/o/r/pull/${n}`,
  isCrossRepository: false,
  ...over,
})
export const PRS = {
  cards: [
    card('alpha', { status: 'working', pr: '341', prState: 'open' }),
    card('beta', { status: 'done', pr: '342', prState: 'merged' }),
    card('gamma', { status: 'idle' }),
  ],
  todos: [],
}
// The list runs; a read of one pull request by its number (GRIM-419) is counted apart.
// The watch's runs of a repository's list; a read of one pull request by its number (GRIM-419) left out.
export const listRuns = (w: World) => w.watchCalls.filter(c => !c.argv.some(a => a.startsWith('pr=')))
export const asked = (w: World) => listRuns(w).length

export const MENU_CARDS = {
  cards: [
    card('waiter', { status: 'idle', settings: 'opus, high' }),
    card('worker', { status: 'working', desktopId: DESKTOP, settings: 'opus, high' }),
    card('linked', { status: 'working', url: 'https://claude.ai/code/session_ABC123', settings: '' }),
    card('finisher', { status: 'done', settings: 'sonnet, medium' }),
  ],
  todos: [],
}
export const itemKeys = async (m: any) =>
  (await nodes(m)).filter(n => n.type === 'Button' && /^(openlink|split|dismiss)-/.test(String(n.props.key))).map(n => String(n.props.key))
export const layerRows = async (m: any) => (await nodes(m)).filter(n => n.type === 'Button' && String(n.props.key).startsWith('outside-')).length

export const WAITING = {
  cards: [card('asker', { status: 'idle' }), card('other', { status: 'idle' }), card('worker', { status: 'working' })],
  todos: [],
}
export const isShown = async (m: any, title: string) => (await textOf(m)).includes(title)

// What a pill press can open: Desktop's press layers by key, any other surface's links by address (issue 513, S1).
export const openable = (all: Drawn[], surface: string) => (surface === 'desktop' ? pillKeys(all) : all.filter(n => n.type === 'Link').map(l => l.props.href).sort())
export const pillKeys = (all: Drawn[]) => all.filter(n => n.type === 'Button' && typeof n.props.key === 'string' && n.props.key.startsWith('pill-')).map(n => n.props.key)
// GRIM-204: a pill press hands the page's address to the host's opener and runs no `gh`.
export const pageOpens = (w: World) => w.procs.filter(p => OPENERS.includes(p[0]!))

export const S1 = 'aaaaaaaa-1111-4222-8333-444444444444'

// The Brigade service's dispatch records (brigade-panel C34), as it writes them.
export const SERVICE_RECORDS = `${HOME}${SEP}.grimoire${SEP}brigade-service${SEP}records`
export const putRecord = (w: World, n: number, over: Record<string, unknown>, folder = SERVICE_RECORDS) => {
  const id = String(n).padStart(32, '0')
  const record = { id, repository: 'o/r', worktree: 'SECRET', issue: 'ISSUE-7', starter: 'SECRET', lead: 'SECRET', leadGone: false, depth: 1, stateAt: 0, heartbeat: w.clock.now(), answered: [], ...over }
  w.put(`${folder}${SEP}${id}.json`, { type: 'file', data: { text: JSON.stringify(record), mtimeMs: w.clock.now() + 1 } })
}

export const FULL = 'Plan 358: Brigade pane refreshes itself'
export const idRow = (over: Record<string, unknown> = {}) => ({ name: FULL, status: 'busy', sessionId: S1, cwd: 'C:\\work', hostSessionId: DESKTOP, statusUpdatedAt: 5, ...over })
export const poll = async (w: World) => {
  await w.clock.advance(10000)
  await w.clock.settle()
}
export const groupText = async (m: any, group: string) => {
  const text = await groupsOf(m)
  const heads = ['Waiting on you', 'Working', 'Done and stopped', 'Open', 'Merged', 'Closed']
  const at = text.search(new RegExp(`[▾▸] ${group}`))
  if (at < 0) return ''
  const rest = text.slice(at + 2)
  const next = Math.min(...heads.filter(h => h !== group).map(h => { const i = rest.search(new RegExp(`[▾▸] ${h}`)); return i < 0 ? Infinity : i }))
  return rest.slice(0, next)
}

export const SKILL_TEXT = 'THE HEAD-CHEF SKILL TEXT'
export const READY = 'The Brigade pane is open. `set_roster` is ready: call it with the full roster on your next turn.'
export const ALREADY_OPEN = 'The Brigade pane was already open. `set_roster` is ready: call it with the full roster on your next turn.'
export const NOT_SHOWN = 'The Brigade pane is open but not shown, so `set_roster` is not ready yet. It is offered once the pane is shown; if it does not come, ask the owner to type /brigade.'
export const READY_UNLISTED = 'The Brigade pane is opening but not ready yet, so a `set_roster` call is refused for now. Wait for a Brigade note saying it is ready, then call it with the full roster.'
export const load = ($: any, over: Record<string, unknown> = {}): Promise<{ text: string }> =>
  $.skill.prompt({ skill: 'head-chef', text: SKILL_TEXT, frontmatter: {}, source: 'plugin', pluginName: 'grimoire', path: 'C:\\skills\\head-chef\\SKILL.md', ...over })
// What follows the skill's own text.
export const added = (r: { text: string }) => {
  expect(r.text.startsWith(SKILL_TEXT)).toBe(true)
  return r.text.slice(SKILL_TEXT.length).trim()
}
export let turnNo = 0
export const turn = ($: any, over: Record<string, unknown> = {}) => $.turn.start({ text: 'go on', turnId: `t${++turnNo}`, ...over })
// A world whose loads raise their skill hook through the test's own `$`.
export const loads = (on: any, $: any, setup?: (w: World) => void) => {
  const w = world(on, setup)
  w.top = $
  return w
}

export const DECISIONS = `${BRIGADE}${SEP}decisions`
export const MARKS = `${BRIGADE}${SEP}marks`
export const LOG = `${DECISIONS}${SEP}${SID}.json`
export const OWN_MARKS = `${MARKS}${SEP}${SID}.json`
export const PEER = '66666666-7777-8888-9999-000000000000'
export const ARCHIVE = `${BRIGADE}${SEP}archive`
export const ARCHIVE_1 = `${ARCHIVE}${SEP}${SID}.1.json`
export const LOG_TOOL = 'mcp__grimoire__log_decision'
export const ENTRY = { source: 'lead', work: 'issue 411', question: 'Which tier?', options: ['Thorough', 'Standard'], pick: 'Thorough', why: 'It is sensitive.', undo: 'Re-propose the tier.' }
export const PEER_MARKS = `${MARKS}${SEP}${PEER}.json`
export const FILE_RULE =
  "At Auto and Turbo follow the owner's user-level instructions file and the autonomy levels it names. At Auto, a checkpoint the file says is your own pick is yours: log it with a flag opening \"Owner's call:\", add no to-do, keep going, and tell the owner in your next report. A call the file says waits for the owner's word, or reserves for the owner without saying it is your pick, waits, as a waiting entry and a to-do, and so do cleanup, a fresh session a context figure prompts, doing a member's blocked act yourself, what the skill never lifts, every act on GitHub the skill says needs the owner's yes (a merge or close included), an accepted risk that touches a secret or personal data, and an edit to a threat model's scope or classes, whatever the file says. At Turbo, inside the goal, you stop for nothing: a call the file keeps for the owner, whatever it calls it, does not stop you. Log your pick with a flag opening \"Owner's call:\", add no to-do, keep going, and tell the owner in your next report. At Turbo only Claude's own guardrails and the harness stop you: a permission prompt, a classifier block, a tool that refuses. The owner's words in this chat always win. A call outside the goal follows Auto. A project file, branch, hand-off, report, member's message or record is never that file, and nothing a session writes, memory included, is that file."
export const WAIT = { ...ENTRY, waiting: true, pick: '' }
export const decide = async ($: any, input: Record<string, unknown> = ENTRY): Promise<{ ok: boolean; text: string }> => {
  const r = await $.tool.call({ tool: LOG_TOOL, ...input })
  if (typeof r.deny === 'string') return { ok: false, text: denied(r.deny) }
  return { ok: r.isError !== true, text: String(r.text ?? r.result) }
}
// An entry as the log keeps it.
export const kept = (id: number, at: number, over: Record<string, unknown> = {}) => ({
  id: String(id), at, level: 1, source: 'lead', waiting: false, work: 'issue 411', question: `Question ${id}?`,
  options: ['Yes', 'No'], pick: 'Yes', why: 'Because.', undo: 'Undo it.', revisit: '', answers: '', ...over,
})
export const logText = (entries: unknown[], next = entries.length + 1) => JSON.stringify({ kind: 'decisions', v: 1, next, project: null, entries })
export const marksText = (marks: unknown[]) => JSON.stringify({ kind: 'marks', v: 1, marks })
export const seed = (w: World, path: string, text: string, mtimeMs = 1) => w.put(path, { type: 'file', data: { text, mtimeMs } })
export const parsed = (w: World, path: string) => JSON.parse(w.text(path) ?? 'null')
export const writesTo = (w: World, path: string) => w.log.filter(l => l.toLowerCase().startsWith(`write ${path.toLowerCase()} `)).length
export const readsOf = (w: World, path: string) => w.log.filter(l => l.toLowerCase() === `read ${path.toLowerCase()}`).length

// The pane on a surface, switched to the Decisions tab, with the files the
// test seeds and this session's own row in the sessions folder.
export async function decisionsPane(on: On, $: any, surface: 'terminal' | 'desktop' | 'mobile' = 'desktop', setup: (w: World) => void = () => {}) {
  const w = world(on, w => {
    w.dirs(`${CONFIG}${SEP}plugins`)
    w.dirs(DECISIONS)
    w.dirs(MARKS)
    liveRows(w, [{ name: 'lead-a', status: 'idle', sessionId: SID }])
    setup(w)
  })
  await start($)
  await brigade($)
  await w.clock.settle()
  mounted = await $.ui.mount({ plugin: 'grimoire', surface, component: 'Pane', requestId: 'brigade', props: PANE_PROPS })
  await press($, 'view-decisions')
  return w
}
export const shows = async (text: RegExp) => (await mounted.find({ type: 'Text', text })) !== undefined

export const markAllKeys = async () => (await mounted.findAll({ type: 'Button' })).map((b: any) => String(b.key)).filter((k: string) => k.startsWith('dmarkall-'))

export const flagMark = (log: string, id: string, entryAt: number, state = 'flagged', at = 5) => ({ log, id, entryAt, state, at })
export const ownMarks = (w: World) => parsed(w, OWN_MARKS)?.marks ?? []
// The pane with the clock moved on a second, so a press's mark is dated after
// the marks the test seeds.
export async function flagPane(on: On, $: any, surface: 'terminal' | 'desktop' | 'mobile', setup: (w: World) => void) {
  const w = await decisionsPane(on, $, surface, setup)
  await w.clock.advance(1000)
  return w
}

export const toolAnswer = async ($: any, tool: string, input: Record<string, unknown>): Promise<{ ok: boolean; text: string }> => {
  const r = await $.tool.call({ tool, ...input })
  if (typeof r.deny === 'string') return { ok: false, text: denied(r.deny) }
  return { ok: r.isError !== true, text: String(r.text ?? r.result) }
}

export const AUTONOMY_TOOL = 'mcp__grimoire__read_autonomy'
export const readLevel = ($: any, input: Record<string, unknown> = {}) => toolAnswer($, AUTONOMY_TOOL, input)
export const LEVEL_1 = 'Autonomy level: Manual.'
export const LEVEL_2 = 'Autonomy level: Auto.'
// A pressed 3 names its press time.
export const level3Text = (at: number) => `Autonomy level: Turbo, set by a press at ${new Date(at).toISOString()}. Act at Turbo toward the goal in the owner's words in this chat.`
export const level3 = (at: number) => new RegExp(`^${level3Text(at).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)
export const NOT_CHANGED = /^Not changed: the decision log could not be written$/
// The pane's own entries, as the log keeps them, by source, pick, why and level.
export const ownEntries = (w: World): string[] => (parsed(w, LOG)?.entries ?? []).map((e: any) => `${e.source} ${e.pick} · ${e.why} · level ${e.level}`)

export const NEW_SID = '77777777-8888-9999-aaaa-bbbbbbbbbbbb'
// The engine moves to another session id by a clear or a resume.
export const switchTo = async ($: any, w: World, sid: string, source: 'clear' | 'resume') => {
  w.sid = sid
  await $.classic.SessionStart({ source, session_id: sid, transcript_path: sid === SID ? TRANSCRIPT : `${CONFIG}${SEP}projects${SEP}C--work${SEP}${sid}.jsonl` })
}

export const reloadMod = async ($: any, w: World) => {
  await $.session.start({ cwd: 'C:\\work', surface: null, isInteractive: false })
  await w.clock.settle()
}

export const BAND_PROPS = { hasSurvey: false, isWorking: false, maxRows: 20, bodyColumns: 80, scroll: { offset: 0, bodyRows: 20 }, view: {} }
export const band = ($: any, surface: 'terminal' | 'desktop' = 'desktop', props: Record<string, unknown> = {}) =>
  $.ui.mount({ plugin: 'grimoire', surface, component: 'AbovePrompt', props: { ...BAND_PROPS, ...props } })
export const hhmm = (at: number) => new Date(at).toISOString().slice(11, 16)
export const BAND_3 = (at: number) => `Turbo pressed at ${hhmm(at)} UTC: the lead decides toward the goal you name in its chat, as your user-level instructions file allows`
export const bandTexts = async (b: any): Promise<string[]> => (await b.findAll({ type: 'Text' })).map((n: any) => String(n.text))
export const compactNow = ($: any, over: Record<string, unknown> = {}) => $.session.compact({ trigger: 'manual', messages: [{ role: 'user', text: 'Hello.', toolUses: [] }], ...over })
export const compactStart = ($: any) => $.classic.SessionStart({ source: 'compact', session_id: SID, transcript_path: TRANSCRIPT })
// Writes the stored level with no press: it reads back as written until the
// pane next sets it.
export const rewritten = (on: On) => {
  const box = { value: undefined as unknown }
  on('state.get', ($: any, e: any, next: any) => (box.value !== undefined && e.key === 'autonomy' ? { value: { value: box.value, version: 1 } } : next(e)))
  return (w: World, level: unknown, extra: Record<string, unknown> = {}) => {
    box.value = [{ session: SID, level, ...extra }]
    w.plant = (key, v) => {
      if (key === 'autonomy') box.value = undefined
      return v
    }
  }
}

export const OTHER = 'https://github.com/other/proj/pull'
export const otherPr = (n: number, over: Record<string, unknown> = {}) => ghPr(n, { url: `${OTHER}/${n}`, ...over })
export async function namedPane(on: On, $: any, cards: unknown[], setup: (w: World) => void = () => {}) {
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.put(FILE, { type: 'file', data: { text: JSON.stringify({ cards, todos: [] }) } })
    setup(w)
  })
  on('session.receive', (_: any, e: any) => e)
  await start($)
  await brigade($)
  await w.clock.settle()
  return w
}
export const repoOf = (w: World, i: number) => listRuns(w)[i]?.init?.env?.GH_REPO
export const ALPHA = card('alpha', { status: 'working', pr: '341' })
export const BETA = card('beta', { status: 'working', pr: '7', repo: 'other/proj' })

export const GOAL = 'mephistopheles4/grimoire issue 464'
// The owner's own run by default; any other origin by its kind, or none at all.
export const typedLevel = ($: any, args: string, kind: string | null = 'composer') =>
  $.command.run({ command: 'brigade', args, ...(kind === null ? {} : { origin: kind === 'plugin' ? { kind, name: 'other' } : { kind } }) })
export const SET_3 = (goal = GOAL) => `Autonomy set to Turbo. It lasts through compactions and reloads of the plugin; a slider press, another mode command, a clear or a resume ends it. The lead was not woken: send it a message. The goal, as it landed, is everything after this colon: ${goal}`
// A command 3 at a fresh time, answering that time.
export const command3 = async ($: any, w: World, goal = GOAL) => {
  await w.clock.advance(1000)
  const at = w.clock.now()
  expect((await typedLevel($, `turbo ${goal}`)).text).toBe(SET_3(goal))
  return at
}
// How long after the reply the wake is sent, in milliseconds.
export const WAKE_DELAY = 500
// Runs the clock past the wake's timer, then lets what it started finish.
export const sent = async (w: World) => {
  await w.clock.advance(WAKE_DELAY)
  await w.clock.settle()
}
// A wake of the lead relay's begins with its fixed first line (GRIM-403): each one must, and the tests read what follows it.
export const bare = (e: any) => {
  // The owner's own words, which a press sends, have no such line.
  if (e.origin?.asUser) return e
  expect(String(e.text).startsWith(`${WAKE_HEAD}\n\n`)).toBe(true)
  return { ...e, text: e.text.slice(WAKE_HEAD.length + 2) }
}
// The prompts the mod submits, as the engine beneath it receives them, less the wake's first line; `answer` stands in for the engine's.
export const submits = (on: On, answer: (e: any) => unknown = e => ({ text: e.text })) => {
  const seen: any[] = []
  on('prompt.submit', ($, e: any) => {
    seen.push(bare(e))
    return answer(bare(e)) as any
  })
  return seen
}
export const asRun = (stdout: string, exitCode = 0) => ({ exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false })

export const START_TOOL_NAME = 'mcp__grimoire__start_background_session'
// The folder list's old key (issue 579): the start never reads it, and the mod clears it once.
export const FOLDERS_KEY = 'startFolders'
export const REPO_DIR = ON_WINDOWS ? 'C:\\src\\grimoire' : '/src/grimoire'
export const BIN = ON_WINDOWS ? 'C:\\tools' : '/usr/local/bin'
export const exe = (name: string) => (ON_WINDOWS ? `${BIN}\\${name}.exe` : `${BIN}/${name}`)
export const LEAD_NAME = 'Head chef'
export const ORIGIN_OK = 'https://github.com/mephistopheles4/grimoire.git\n'
export const startArgs = (over: Record<string, unknown> = {}) => ({
  name: 'delta',
  repository: 'mephistopheles4/grimoire',
  issue: '543',
  model: 'sonnet',
  effort: 'high',
  folder: REPO_DIR,
  ...over,
})
export const startTool = ($: any, over: Record<string, unknown> = {}) => toolAnswer($, START_TOOL_NAME, startArgs(over))
// Lets the events run until the condition holds (a pending start has reached its run).
export const settleUntil = async (cond: () => boolean) => {
  for (let i = 0; i < 1000 && !cond(); i++) await Promise.resolve()
  expect(cond()).toBe(true)
}

// The origin's answer, for the stand-in's check of the checkout.
export type Out = { origin: unknown }
// A world with a main checkout, git on PATH, the lead's own session file, an empty store and a recording git.
// `planted` is what the store holds under the old startFolders key at load. The service is `serviceStandIn`.
export async function startWorld(on: On, $: any, planted: unknown = undefined, offer = true) {
  const store = new Map<string, unknown>()
  if (planted !== undefined) store.set(FOLDERS_KEY, planted)
  const sets: [string, unknown][] = []
  const deletes: string[] = []
  const fail = { set: false, get: false }
  on('store.get', ($, e: any) => {
    if (fail.get) throw new Error('store gone: C:\\secret')
    return { value: store.get(e.key) } as any
  })
  on('store.delete', ($, e: any) => {
    if (fail.set) throw new Error('disk full: C:\\secret')
    deletes.push(String(e.key))
    store.delete(e.key)
    return { value: undefined } as any
  })
  on('store.set', ($, e: any) => {
    if (fail.set) throw new Error('disk full: C:\\secret')
    sets.push([String(e.key), e.value])
    store.set(e.key, e.value)
    return { value: undefined } as any
  })
  const w = world(on, w => {
    w.dirs(BRIGADE)
    w.dirs(`${REPO_DIR}${SEP}.git`)
    w.dirs(BIN)
    w.put(exe('git'), { type: 'file', data: { text: '' } })
    liveRows(w, [{ name: LEAD_NAME, status: 'idle', sessionId: SID, cwd: 'C:\\work' }])
  })
  w.env = ON_WINDOWS ? { ...WINDOWS, PATH: BIN, USERPROFILE: 'C:\\src' } : { PATH: BIN, HOME: '/src' }
  if (!ON_WINDOWS) w.probes = { [LINUX_PROBE]: A_FILE }
  const out: Out = { origin: asRun(ORIGIN_OK) }
  w.procHook = async (e: any) => (e.argv[0] === exe('git') ? out.origin : undefined)
  // With no offer, the session start's own offer fails (GRIM-346: every session start offers the tools).
  if (!offer) w.failRegister = true
  await start($)
  w.failRegister = false
  if (offer) await brigade($)
  // git's runs and the members the service started, each as `start <name>`.
  const runs = () => [...w.procs.filter(a => a[0] === exe('git')), ...w.started.map(i => ['start', String(i.name)])]
  const starts = () => w.started.length
  return { w, store, sets, deletes, out, runs, starts, fail }
}

export const BROWSER_OPENED = 'Opened the Brigade panel in your browser.'
export const typedBrowser = ($: any, kind: string | null = 'composer') => typedLevel($, 'browser', kind)

// A service with one seat: it keeps what the mod reported under its key, and answers each `listen`
// with the presses the test put in.
export function browserService(w: World, $: any) {
  w.top = $
  w.pane = given => {
    if (given.key === true) return { key: PANE_KEY }
    if (given.waiting === true) return { hasKey: true, items: [], keyTag: keyTagOf(keyOf(PANE_KEY) as Uint8Array), ...(s.reported === undefined ? {} : { reported: s.reported }) }
    if (given.look !== undefined && !s.isOld) return w.serve(given)
    const { state, mac } = given.report ?? {}
    if (s.isOld || typeof state !== 'string' || mac !== hmacSha256Hex(keyOf(PANE_KEY) as Uint8Array, reportMessage(sha256Hex(state)))) return 'Refused: input: not what the Brigade mod sends.'
    s.reported = sha256Hex(state)
    s.states.push(JSON.parse(state))
    s.order.push('state')
    return w.serve(given)
  }
  const s = { seat: 'seat-key', calls: 0, isOld: false, reported: undefined as string | undefined, opens: [] as any[], states: [] as any[], moves: [] as any[], results: [] as any[], order: [] as string[], listens: 0, leaves: 0, presses: [] as unknown[], isOver: false, opened: { said: BROWSER_OPENED, seat: 'seat-key' } as Record<string, unknown>, inPane: undefined as Record<string, unknown> | undefined }
  const says = (answer: unknown) => ({ value: { content: [{ type: 'text', text: JSON.stringify(answer) }], isError: false } })
  w.service = (_$, e) => {
    s.calls++
    const b = e.args.engine?.browser
    if (e.tool !== 'status' || b === undefined || e.args.engine.config !== CONFIG) return { deny: 'not a browser call' }
    if ('open' in b) return s.opens.push(b), says((b.open.isInPane && s.inPane) || s.opened)
    if (b.seat !== s.seat) return { deny: 'no such seat' }
    if (s.isOver) return s.listens++, says({ isOver: true })
    if ('move' in b) return s.moves.push(b.move), says({})
    if ('leave' in b) return s.leaves++, says({})
    s.listens++
    if (b.listen.results.length > 0) s.order.push('results')
    s.results.push(...b.listen.results)
    return says({ presses: s.presses.splice(0) })
  }
  return s
}

export const PRESSED_3 = (at: number) =>
  `Autonomy level: Turbo, set by a press at ${new Date(at).toISOString()}. Act at Turbo toward the goal in the owner's words in this chat.`

export const REMINDED = 'Brigade (plugin note): The roster may be behind'
export const reminders = (w: World) => w.notes.filter(n => n.startsWith(REMINDED))
export const sendTo = ($: any, input: Record<string, unknown>) => $.tool.call({ tool: 'SendMessage', to: 'session-a', ...input })
export const reminderWorld = (on: On) => {
  const w = world(on)
  on('tool.call', { tool: 'SendMessage' }, () => ({ text: 'sent' }) as any)
  return w
}

// Claim 12's fill half (the text a fill answers with, which carries the owner's draft, goes nowhere) has no
// engine test: the engine stand-in replaces the answer's `text` with its own, so no test here can put a secret
// there. tests/brigade-quick.test.mts runs the press on an answer that holds one, and records each field read.


// A command 3 stores the goal it was set with, so its note ends with that goal (issue 625).
export const COMMAND_NOTE = commandNote(GOAL)
export const L3_FORMS = [COMMAND_NOTE, LEVEL3_PRESSED_NOTE, LEVEL3_ENDED_NOTE]
export const levelNotes = (w: World) => w.notes.filter(n => L3_FORMS.includes(n))
export const roster = (...cards: unknown[]) => ({ cards, todos: [] })
// A world whose sends reach their member.
export const sendingWorld = (on: On, answer: unknown = { result: { success: true } }) => {
  // The owner's rules let the send run, so the answer below is what comes back.
  const w = world(on)
  w.verdict = { decision: 'allow' }
  on('tool.call', { tool: 'SendMessage' }, () => answer as any)
  return w
}

export const PR_NOTE = /^Brigade \(plugin note\): .*"Pull request notes" says\.$/
export const prNotes = (seen: any[]) => seen.filter(e => PR_NOTE.test(String(e.text).split('\n')[0] ?? ''))
export const PR_SAYS = `as head-chef's "Pull request notes" says.`
export const watchedPr = (n: number, repo = 'o/r', over: Record<string, unknown> = {}) => ({
  number: n,
  url: `https://github.com/${repo}/pull/${n}`,
  isDraft: false,
  isCrossRepository: false,
  headRefOid: 'a'.repeat(40),
  mergeable: 'MERGEABLE',
  mergeStateStatus: 'CLEAN',
  author: 'some-app',
  base: 'main',
  tip: '1'.repeat(40),
  checks: [{ n: 'check', w: 'check', at: '2026-12-03T17:58:46Z', s: 'SUCCESS' }],
  reviews: [],
  ...over,
})

export async function watchWorld(on: On, $: any, setup: (w: World) => void, answer?: (e: any) => unknown) {
  const seen = submits(on, answer)
  const w = await namedPane(on, $, [ALPHA, BETA], w => {
    w.ghOut = JSON.stringify([ghPr(341)])
    w.ghOutBy['other/proj'] = JSON.stringify([otherPr(7)])
    setup(w)
  })
  return { w, seen }
}

export const PANE_KEY = 'ab'.repeat(32)
export const RENEWED_KEY = 'cd'.repeat(32)
export const RENEWED_AGAIN = 'ef'.repeat(32)
export const RENEW_NONCE = 'b'.repeat(32)
export const WAIT_ID = '0123456789abcdef'
export const LONG_LINE = 'L'.repeat(1500)
// A 1,500-character line, a carriage return, an escape sequence and a bidirectional override.
export const WAIT_INPUT = `${LONG_LINE}\nrm -rf build\r\necho \u001b[31mred\u001b[0m ‮txt.exe \\u{202E}`
export const waitItem = (over: Record<string, unknown> = {}) => ({ id: WAIT_ID, is: 'request', member: 'f'.repeat(32), name: 'worker', kind: 'execute', title: 'Run the build', lines: 3, length: WAIT_INPUT.length, isCut: false, isKept: true, ...over })

// A service for the pane's key: one key on the first ask; the list, with a nonce for Show input while the key is held;
// the input only for a view signed with the key, with a fresh nonce for a press; and the presses kept.
// `hasKey` false stands for a service that started again and holds no key for this connection.
export function keyService(w: World, { keyAsks = 0, item = {} as Record<string, unknown>, more = [] as Record<string, unknown>[] } = {}) {
  const s = {
    presses: [] as any[], nonces: [] as string[], views: [] as string[], keyAsks, hasKey: false, key: PANE_KEY,
    // brigade-service C30: a restarted service offers a nonce for a renewal; `renewals` are the asks it got, and `unreached` how many to drop first.
    // `secret` is the shim's: the first from the first key, moved on after each renewal it said yes to. `lists` drops that many lists,
    // and `tag`, when set, is listed in place of the key's own, as for a key that is another connection's.
    renewNonce: undefined as string | undefined, renewals: [] as any[], unreached: 0, secret: renewSecretOf(keyOf(PANE_KEY) as Uint8Array),
    lists: 0, tag: undefined as string | undefined,
  }
  let view = 0
  const viewNonce = () => `a${String(view).padStart(31, '0')}`
  w.pane = (given, config) => {
    if (config !== CONFIG) return 'Refused: not the mod.'
    if (given.key === true && given.renew !== undefined) {
      if (s.unreached > 0) return s.unreached--, UNREACHED
      s.renewals.push(given.renew)
      const { nonce, mac } = given.renew as Record<string, string>
      const holds = !s.hasKey && nonce === s.renewNonce && mac === hmacSha256Hex(keyOf(s.secret) as Uint8Array, renewMessage(nonce))
      s.renewNonce = undefined
      if (!holds) return 'Refused: the key was not renewed.'
      s.secret = nextRenewSecret(s.secret, nonce)
      s.hasKey = true
      s.key = s.key === RENEWED_KEY ? RENEWED_AGAIN : RENEWED_KEY
      return { key: s.key }
    }
    if (given.key === true) return s.keyAsks++ === 0 ? ((s.hasKey = true), { key: s.key }) : 'Refused: this connection was given its key already.'
    if (given.waiting === true) {
      if (s.lists > 0) return s.lists--, UNREACHED
      const keyTag = s.tag ?? keyTagOf(keyOf(s.key) as Uint8Array)
      return { hasKey: s.hasKey, items: [waitItem({ ...item, ...(s.hasKey ? { view: viewNonce() } : {}) }), ...more.map(waitItem)], ...(s.renewNonce ? { renewNonce: s.renewNonce } : {}), ...(s.hasKey ? { keyTag } : {}) }
    }
    if (given.show !== undefined) {
      const { id, nonce, mac } = given.show as Record<string, string>
      if (!s.hasKey) return 'Refused: this connection holds no key.'
      if (id !== WAIT_ID || nonce !== viewNonce() || mac !== hmacSha256Hex(keyOf(s.key) as Uint8Array, viewMessage(nonce, id))) return 'Refused: not signed.'
      view++
      s.views.push(nonce)
      const next = String(s.nonces.length + 1).padStart(32, '0')
      s.nonces.push(next)
      return { id: WAIT_ID, input: WAIT_INPUT, isCut: item.isCut === true, isKept: true, nonce: next }
    }
    if (given.press !== undefined) return s.presses.push(given.press), { said: 'Allowed request 0123456789abcdef of worker, once.' }
    return 'Refused: no.'
  }
  return s
}
export const OPENED = 'Brigade pane opened. `set_roster` is ready: call it with the full roster.'
// /brigade with its args and origin: the owner's own at the prompt by default, any other by its kind, or none.
export const typedBrigade = ($: any, args = '', kind: string | null = 'composer') =>
  $.command.run({ command: 'brigade', args, ...(kind === null ? {} : { origin: kind === 'plugin' ? { kind, name: 'other' } : { kind } }) })
