// The Brigade service: one process per user, which answers every shim on one
// pipe (docs/spec/brigade-service/03-modules.md). It exits when it has had no
// member and no connection for a while, and restarts for a newer shim as soon as
// it holds no member.

import { mkdirSync, openSync, closeSync, rmSync, statSync } from 'node:fs'
import net from 'node:net'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { browserPanelPages, phonePanelPage } from '../panel/assemble.ts'
import { openCode } from './code.ts'
import { copyPrint, isNewer, newerCopyIsInstalled } from './copies.ts'
import type { Code } from './code.ts'
import { openEditsCheck } from './edits-check.ts'
import type { EditsCheck } from './edits-check.ts'
import { openFiles } from './files.ts'
import { openLeads } from './leads.ts'
import type { Leads } from './leads.ts'
import { setGitHome } from './member-git.ts'
import { openMembers } from './members.ts'
import type { Adapter, Caller, Members, MembersOptions } from './members.ts'
import { isInApp, isInClaudeCode, isTestCopy, ownPlace } from './names.ts'
import type { Place, Settings } from './names.ts'
import { openPanel } from './panel.ts'
import type { Panel } from './panel.ts'
import { openPullRequests } from './pulls.ts'
import type { PullRequests } from './pulls.ts'
import { run } from './processes.ts'
import type { npmInstall } from './npm.ts'
import { openChatNames } from './chat-names.ts'
import { openLeadAsks } from './lead-asks.ts'
import type { LeadAsks, LeadAsksOptions } from './lead-asks.ts'
import { claudeWindow } from './acp.ts'
import { openNewLeads } from './new-lead.ts'
import type { NewLeads, NewLeadsOptions } from './new-lead.ts'
import { openOpenChats } from './open-chats.ts'
import type { ChatNames } from './chat-names.ts'
import { openLeadTalk } from './lead-talk.ts'
import type { LeadTalk } from './lead-talk.ts'
import { keepCodex } from './codex-app-server.ts'
import { openCodexTalk } from './codex-talk.ts'
import type { CodexTalk } from './codex-talk.ts'
import { openAgyTalk } from './agy-talk.ts'
import type { AgyTalk } from './agy-talk.ts'
import { openSessions } from './sessions.ts'
import type { Sessions } from './sessions.ts'
import { openWakes } from './wakes.ts'
import type { WakeOptions, Wakes } from './wakes.ts'
import { loadBrigadeDeps } from './deps.ts'
import type { BrigadeDeps } from './mcp-types.ts'
import { openMcpConnection } from './tools.ts'
import type { McpConnection, McpService, ToolRegistryExtension } from './tools.ts'
import { openPaneKeys } from './pane-keys.ts'
import type { PaneKeys } from './pane-keys.ts'
import { openReports, repositoryBy } from './reports.ts'
import { openSeats } from './seats.ts'
import type { Seats } from './seats.ts'
import { openSkillPageTools, type OpenSkillPageToolsOptions, type SkillPageToolsExtension } from './skill-page-tools.ts'
import type { SkillPagesOptions } from './skill-pages.ts'
import { openSkillWeb, type SkillWeb, type SkillWebOptions } from './skill-web.ts'
import { openUsage } from './usage.ts'
import type { ReadAgyUsage, ReadCodexUsage } from './usage.ts'
import { openWeb } from './web.ts'
import type { Web, WebOptions } from './web.ts'
import { openVoiceBrowser, roomChange } from '../voice/browser.ts'
import { homedir } from 'node:os'
import { phoneVoicePage } from '../voice/page.ts'
import { openPageKeys } from '../voice/page-keys.ts'
import { keptPortOf, keptPorts, PORT_FILES } from '../voice/page-port.ts'
import { openPhoneAccess } from './phone.ts'
import { joinedIn, openDropLog } from './room-door.ts'
import { openSharedSound } from './phone-sound.ts'
import type { SharedSound } from './phone-sound.ts'
import type { PhoneOptions } from './phone.ts'
import type { PhoneAccess } from './room-door.ts'
import { openRecentChats } from './recent-chats.ts'
import type { RecentApps, RecentChats } from './recent-chats.ts'
import { openRoomSwitch, pageNotices } from './room-switch.ts'
import type { RoomPress } from './room-switch.ts'
import { openPhoneCalls, writePhoneFile } from './phone-calls.ts'
import type { PhoneCalls } from './phone-calls.ts'
import { openPhoneCertificate } from './phone-certificate.ts'
import { openMemoryCertificate } from './phone-memory-certificate.ts'
import { interfacesNow, readNetwork } from './phone-network.ts'
import type { Multiplayer, VoiceBrowser } from '../voice/browser.ts'
import { makeOpener } from './opener.ts'
import type { HolderEnd, HolderLink } from './terminal.ts'
import { KEEP_TOOL, ROOM_TOOL } from './phone-brigade.ts'
import { KEEP_REFUSALS, KEEP_REFUSAL_NEXTS, NEXT_LINE, nextOf, PHONE_BRIGADE_SAYS, refusalText, REFUSALS, WEB_SAYS } from './words.ts'
import { WORKTREES } from './worktree.ts'
import { useToml } from './trust.ts'
import type { OpenerOptions } from './opener.ts'
import { BrigadeTransport, onLines, parse, send } from './wire.ts'

/** `copy`: the next service starts from this one's own copy, which changed on disk since it started (GRIM-273), or which a lead restarts as it is (GRIM-741). */
export type Ended = 'idle' | 'restart' | 'copy' | 'closed'

export type Service = {
  /** Why the service ended, once the pipe is free again. */
  done: Promise<Ended>
  close(): Promise<Ended>
  /** Here for the tests. */
  pullRequests: PullRequests
  /** Here for the tests. */
  web: Web
  /** Here for the tests. */
  voice: VoiceBrowser
}

export type ServiceOptions = {
  place: Place
  version: string
  settings: Settings
  /** The harnesses a member can start on, by name. */
  harnesses?: ReadonlyMap<string, Adapter>
  readAgy?: ReadAgyUsage
  readCodex?: ReadCodexUsage
  /** Where Codex and Antigravity are looked up for the page's recent chats. With none, neither is there. */
  recentApps?: RecentApps
  /** Codex's program, which lists what a Codex lead's own chat says. With none, no such chat can be read. */
  codexProgram?(): readonly string[] | undefined
  /** Here for the tests. */
  web?: Partial<WebOptions & OpenerOptions>
  /** The folder that holds the apps' lists of trusted folders and Incantation's files. Here for the tests. */
  home?: string
  /** Here for the tests: the network and the certificate of phone access, and whether it holds to one network. */
  phone?: Partial<Pick<PhoneOptions, 'readNetwork' | 'interfaces' | 'certificate' | 'newCode' | 'oneNetwork' | 'ownName' | 'tailscale'>>
  /** Here for the tests: the switch of docs/spec/brigade-service/02-design-patterns.md, which ships off. */
  /** How long a member a restart carried waits for its lead; a test sets a short one. */
  leadBackMs?: number
  rejoinSends?: boolean
  /** Here for the tests: the print of the service's own copy, and how often it is looked at. The service's own `brigade` folder, once a minute, when not given. */
  copy?: { print(): string; lookMs?: number }
  /** Where the apps' installed copies are looked for, for the line on a newer one. False for a test copy, which no app updates. */
  installed?: { home: string } | false
  /** Here for the tests: timing and `gh` runner overrides for Antigravity wake notes. */
  wake?: WakeOptions
  /** Here for the tests: how long a chat has to answer a press on Make lead. */
  asksWait?: Pick<LeadAsksOptions, 'silentMs' | 'unseenMs'>
  newLeadWait?: Pick<NewLeadsOptions, 'windowMs' | 'lateMs' | 'shownMs' | 'lookMs'>
  /** Here for the tests: runs in place of `gh`. */
  runs?: typeof run
  /** Pre-loaded runtime packages, or additive MCP tool/resource extensions. */
  deps?: BrigadeDeps | Promise<BrigadeDeps>
  extensions?: readonly ToolRegistryExtension[]
  /** Here for the tests: stand-ins for the programs and the worktrees of members, as the members take them, for the language servers' programs, and for git's answer on a lead's folder. */
  processes?: MembersOptions['processes']
  worktrees?: MembersOptions['worktrees']
  /** Here for the tests: a stand-in for npm's install of a language server. */
  npm?: typeof npmInstall
  /** Here for the tests: skill builder/timing overrides for hosted skill pages. */
  skillPages?: Pick<SkillPagesOptions, 'pageFiles' | 'opener' | 'holdMs' | 'ackTimeoutMs' | 'ledWaitMs' | 'waitTimeoutMs' | 'selfCheckHoldMs'> & Pick<OpenSkillPageToolsOptions, 'undrawnMs'> & Pick<SkillWebOptions, 'authTimeoutMs'>
}

/** The folder of the code this service runs. */
const OWN_COPY = join(import.meta.dirname, '..')
/** How often a service looks at whether its own copy changed on disk. */
const COPY_LOOK_MS = 60 * 1000

/**
 * brigade-service C6: a signal that ends the service, an error nothing caught and a rejection nothing handled each
 * write one line to the service log first, so a member left starting has a cause on record. A signal closes the
 * service as before; the other two end it with code 1, as Node would.
 */
export function logEnds(proc: Pick<NodeJS.Process, 'on' | 'exit'>, failed: (what: string, problem: unknown) => void, close: () => unknown): void {
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) {
    proc.on(signal, () => {
      failed('signal', new Error(signal))
      void close()
    })
  }
  proc.on('uncaughtException', problem => {
    failed('uncaught', problem)
    proc.exit(1)
  })
  proc.on('unhandledRejection', problem => {
    failed('unhandled', problem)
    proc.exit(1)
  })
}

/** How long a connection gets to end by itself when the service ends. */
const GOODBYE_MS = 1000

/** How many pages of the Brigade panel may be open in a browser at once, links that wait included (GRIM-479). */
const MOST_PAGES = 8

/** Starts the service, or answers null when another one holds the pipe. */
/** How long a confirmed restart waits for the calls under way (GRIM-559 D7). */
const DRAIN_MS = 10 * 1000

export async function startService({ place, version, settings, harnesses = new Map(), readAgy, readCodex, recentApps, codexProgram = () => undefined, web: { platform, start, windowsFolder, serviceEnv, ...webOptions } = {}, home, phone: phoneOptions, rejoinSends, copy = { print: () => copyPrint(OWN_COPY) }, installed = !isTestCopy() && { home: homedir() }, wake, asksWait, newLeadWait, runs, deps: givenDeps, extensions = [], skillPages: skillPagesOptions, leadBackMs, processes, worktrees = WORKTREES, npm }: ServiceOptions): Promise<Service | null> {
  const connections = new Set<net.Socket>()
  /** Each caller's own socket, for the pane key's control lines to its shim. */
  const callers = new WeakMap<Caller, net.Socket>()
  const connectionOf = new WeakMap<net.Socket, string>()
  const mcpConnections = new Set<McpConnection>()
  const depsAbort = new AbortController()
  let deps: BrigadeDeps
  let isReady = false
  let markReady!: () => void
  const ready = new Promise<void>(resolve => (markReady = resolve))
  let restartWanted = false
  /** The version of the newest shim that asked for the restart, when it said one. */
  let newer: string | undefined
  /** A lead asked to restart now, on the owner's word, whatever the restart would end. */
  let restartNow = false
  /** The service's own copy changed on disk since it started (GRIM-273). */
  let isCopyChanged = false
  /** The print of the copy this service started from, when it could be read: the build it runs (GRIM-300). */
  let ownBuild: string | undefined
  /** The lead whose own copy, another build of this version, starts the next service, once it confirmed a restart (GRIM-300). */
  let starter: net.Socket | undefined
  /** The connections of newer copies that asked for a restart: each starts the next service once this one says bye. */
  const askers = new Set<net.Socket>()
  /** A lead restarts this same copy: no newer one waits, and its own is no other build (GRIM-741). */
  let isSameCopy = false
  let copyLooks: NodeJS.Timeout | undefined
  let ending = false
  let idle: NodeJS.Timeout | undefined
  /** Calls whose answer is not sent yet. A restart waits for them. */
  let answering = 0
  // Set once the pipe is this service's, and before any connection on it is read.
  let members: Members
  let code: Code
  let edits: EditsCheck
  let leads: Leads
  let names: ChatNames
  let leadTalk: LeadTalk
  let codexTalk: CodexTalk
  let agyTalk: AgyTalk
  let recentChats: RecentChats
  let pullRequests: PullRequests
  let sessions: Sessions
  let wakes: Wakes
  let panel: Panel
  let skillWeb: SkillWeb
  let outsideWeb: SkillWeb
  let skillPageExt: SkillPageToolsExtension
  let web: Web
  let seats: Seats
  let paneKeys: PaneKeys
  let voice: VoiceBrowser
  let leadAsks: LeadAsks
  let newLeads: NewLeads
  let phone: PhoneAccess
  let drops: ReturnType<typeof openDropLog>
  const oneNetwork = phoneOptions?.oneNetwork ?? process.platform !== 'win32'
  /** Whether this service wrote the run/network that is there now. */
  let hasPhoneFile = false
  let phoneCalls: PhoneCalls
  let sound: SharedSound
  let finish: (why: Ended) => void
  const done = new Promise<Ended>(resolve => (finish = resolve))

  const server = net.createServer(socket => {
    connections.add(socket)
    if (isReady) endOrWait()
    else send(socket, { brigade: 'preparing' })
    socket.on('error', () => {})
    let who: Caller | undefined
    let mcp: McpConnection | undefined
    let holder: HolderEnd | undefined
    /** The service's own requests to the client, by id, each waiting for its answer. */
    const asked = new Map<string, (result: unknown) => void>()
    let asks = 0
    const askClient = (method: string, ms: number) =>
      new Promise<unknown>(resolve => {
        const id = `brigade-${++asks}`
        const timer = setTimeout(() => asked.delete(id) && resolve(undefined), ms)
        asked.set(id, result => (clearTimeout(timer), asked.delete(id), resolve(result)))
        send(socket, { jsonrpc: '2.0', id, method, params: {} })
      })
    socket.on('close', () => {
      for (const done of asked.values()) done(undefined)
      connections.delete(socket)
      if (!ending) holder?.left()
      if (mcp) {
        mcpConnections.delete(mcp)
        void mcp.close()
      }
      if (who) {
        members.left(who)
        voice.left(who.connection)
        seats.release(who)
        paneKeys.release(who)
      }
      if (who && !ending && isReady) {
        leads.release(who)
        wakes.release(who)
      }
      if (isReady) endOrWait()
    })
    const mcpServiceFor = (): McpService => ({
      version,
      restart: {
        get waits() { return restartWanted },
        get newer() { return newer },
        get otherBuild() { return hasOtherBuild(who) },
        open: () => Math.max(0, answering - 1 - waiting() - members.heldCalls()) + Math.max(0, web.answering() - panel.held('browser')) + voice.answering(),
        now: () => restartFrom(socket, who),
      },
      members,
      code,
      edits,
      leads,
      panel,
      seats,
      paneKeys,
      voice,
      phone: phoneCalls,
      wakes,
      newerCopy: v => (installed ? newerCopyIsInstalled(v, installed.home) : undefined),
      extensions: [skillPageExt, ...extensions],
    })
    const handleLine = async (line: string) => {
      if (ending || socket.destroyed || !connections.has(socket)) return
      const message = parse(line)
      if (!who) {
        // The program in a member's terminal window (./terminal.ts). It is no caller, and may only report its harness.
        if (holder) {
          if (message?.brigade === 'started') holder.started(message.pid)
          else if (message?.brigade === 'ended') holder.ended()
          return
        }
        if (message?.brigade === 'terminal') {
          const link: HolderLink = { tell: told => send(socket, told), isOpen: () => !socket.destroyed && !socket.readableEnded }
          holder = members.claimTerminal(message.ticket, message.pid, link) ?? newLeads.claim(message.ticket, link)
          if (!holder) {
            send(socket, { brigade: 'refused', message: `${REFUSALS.terminalTicket}${NEXT_LINE}${nextOf(REFUSALS.terminalTicket)}` })
            socket.end()
          }
          return
        }
        if (message?.brigade !== 'hello') return void socket.destroy()
        who = members.caller(message)
        who.askClient = askClient
        who.mayKeyPane = message.paneKey === 1 && message.again !== true
        // brigade-service C30: a shim that takes the renewal's lines, and on a reconnect says it holds a secret. The hello holds none.
        who.takesRenew = message.paneKey === 1 && message.renews === 1
        who.mayRenew = who.takesRenew && message.again === true && message.canRenew === true
        callers.set(who, socket)
        connectionOf.set(socket, who.connection)
        const transport = new BrigadeTransport(socket, {
          onWritten: (reply, isWritten) => mcp?.notifyWritten(reply, isWritten),
        })
        mcp = openMcpConnection({
          sdk: deps.sdk,
          transport,
          service: mcpServiceFor(),
          who,
          onRequestStart: () => {
            answering++
          },
          onRequestEnd: () => {
            answering--
            endOrWait()
          },
        })
        mcpConnections.add(mcp)
        send(socket, { brigade: 'welcome', version, hosts: ['codex'] })
        // A shim that another service served before holds that service's tool list for its session, which may be another version's.
        if (message.again === true) send(socket, { jsonrpc: '2.0', method: 'notifications/tools/list_changed' })
      } else if (message?.brigade === 'client') {
        who.host = message.host === 'codex' ? 'codex' : message.ui === true ? 'antigravity' : undefined
        who.hasPage = message.page === true
        who.client = typeof message.name === 'string' ? message.name : undefined
        who.clientVersion = typeof message.clientVersion === 'string' ? message.clientVersion : undefined
        who.offersRoots = message.roots === true
      } else if (message?.brigade === 'checked') {
        paneKeys.checked(who, message.ok === true)
      } else if (message?.brigade === 'burn_path') {
        members.registerBurnPath(who, message)
        send(socket, { brigade: 'ok' })
      } else if (message?.brigade === 'chat_seen') {
        recentChats.seen(message)
        // A member's own connection names no lead's record.
        if (!who.member && !who.isNamed) agyTalk.seen(message)
        send(socket, { brigade: 'ok' })
      } else if (message?.brigade === 'restart') {
        restartWanted = true
        askers.add(socket)
        if (typeof message.version === 'string' && (newer === undefined || isNewer(message.version, newer))) newer = message.version
        const isWaiting = isBusy()
        seats.letGo()
        wakes.letGo()
        panel.letGo()
        skillPageExt.letGo()
        if (isWaiting) send(socket, { brigade: 'waits' })
        endOrWait()
      } else if (message && message.method === undefined && typeof message.id === 'string' && asked.has(message.id)) {
        // An answer to the service's own request: an error answers nothing.
        asked.get(message.id)!(message.error === undefined ? message.result : undefined)
      } else {
        await mcp!.handleMessage(message)
      }
    }
    let queue: Promise<void> | undefined
    onLines(socket, line => {
      if (isReady && !queue) {
        void handleLine(line)
        return
      }
      queue = (queue ?? ready).then(() => handleLine(line))
    })
  })

  const hasOtherBuild = (who: Caller | undefined) => !!who?.build && !!ownBuild && who.build !== ownBuild

  /**
   * A lead confirmed a restart. With none asked for, its shim starts the next service when its build is the other one
   * (GRIM-300). When its build is the same, this service does, from its own copy: a shim could start an older one, or pass on its chat's environment (GRIM-741).
   */
  function restartFrom(socket: net.Socket, who: Caller | undefined): void {
    if (!restartWanted && hasOtherBuild(who)) starter = socket
    else if (!restartWanted) isSameCopy = true
    restartWanted = true
    restartNow = true
  }

  /** The calls over the pipe that wait for a press, a wake or a change of the view. Each is answered as the service ends, so none is cut off and none holds a restart up. */
  const waiting = () => seats.held() + wakes.held() + panel.held('app') + skillPageExt.held('app')
  /** What a restart waits for. */
  const isBusy = () => answering > waiting() || web.answering() > panel.held('browser') || voice.answering() > 0 || members.held() > 0

  // Looks again at whether the service should go on: after each connection that
  // came or went, each member that did, each restart asked for and each call answered.
  /** Set once a confirmed restart waits for the calls under way, which have `DRAIN_MS` to answer (GRIM-559 D7). */
  let drain: NodeJS.Timeout | undefined
  let isDrained = false
  const isAnswering = () => answering > waiting() + members.heldCalls() || web.answering() > panel.held('browser') || voice.answering() > 0

  function endOrWait(): void {
    if (ending) return
    // The web server's close cuts off what it has not answered, so a held page call is answered first, which looks here again.
    if (restartWanted && !restartNow && !isBusy() && panel.held('browser') > 0) return panel.letGo()
    const why = (isCopyChanged || isSameCopy) && newer === undefined ? 'copy' : 'restart'
    if (restartWanted && restartNow) {
      if (!drain) {
        // Held calls answer at once, so none is cut off and none holds the restart up.
        drain = setTimeout(() => ((isDrained = true), endOrWait()), DRAIN_MS)
        seats.letGo()
        wakes.letGo()
        panel.letGo()
        skillPageExt.letGo()
        members.letGo()
      }
      if (!isDrained && isAnswering()) return
      return end(why)
    }
    if (restartWanted && !isBusy()) return end(why)
    if (connections.size > 0 || members.held() > 0) {
      clearTimeout(idle)
      idle = undefined
    } else {
      idle ??= setTimeout(() => end('idle'), settings.idleExitMs)
    }
  }

  function end(why: Ended): void {
    if (ending) return
    ending = true
    depsAbort.abort()
    clearTimeout(idle)
    clearTimeout(drain)
    // What was asked for since the restart began is answered before the sockets close.
    members.letGo()
    clearInterval(copyLooks)
    for (const ext of [skillPageExt, ...extensions]) ext.close?.()
    code.close()
    wakes.close()
    pullRequests.close()
    sessions.close()
    names.close()
    leadTalk.close()
    agyTalk.close()
    newLeads.close()
    leadAsks.close()
    // An app's page gets its answer. A page in a browser ends with the service, and at a confirmed restart its held call is cut off.
    panel.letGo()
    skillPageExt.letGo()
    void skillWeb.close()
    void outsideWeb.close()
    web.close()
    voice.close()
    phone.close()
    drops.close()
    sound.close()
    try {
      if (!oneNetwork || hasPhoneFile) writePhoneFile(home ?? homedir(), undefined)
    } catch {
      // The next start writes it again.
    }
    // The pipe is held until the members have ended, so that the next service meets none of them. The programs that read Codex end too.
    void Promise.all([members.close(), recentChats.close(), codexTalk.close()]).finally(() => {
      // Whoever would start the next service may have closed since, most of all while turns were waited for. Then this one starts its own
      // copy, so that the members and messages it hands over don't wait until a chat calls (GRIM-741).
      const isLeftAlone = why === 'restart' && restartNow && ![...connections].some(socket => socket === starter || askers.has(socket))
      server.close(() => finish(isLeftAlone ? 'copy' : why))
      for (const socket of connections) {
        const was = restartNow ? connectionOf.get(socket) : undefined
        if (why === 'restart' || why === 'copy') send(socket, { brigade: 'bye', ...(socket === starter ? { start: true } : {}), ...(was ? { was } : {}) })
        socket.end()
      }
      setTimeout(() => connections.forEach(socket => socket.destroy()), GOODBYE_MS).unref()
    })
  }

  mkdirSync(place.folder, { recursive: true })
  setGitHome(place.folder)
  if (!(await takePipe(server, place))) return null
  try {
    deps = givenDeps ? await givenDeps : await loadBrigadeDeps({ folder: place.folder, signal: depsAbort.signal, noted: openFiles(place.folder).noted })
  } catch (problem) {
    ending = true
    const message = problem instanceof Error ? problem.message : String(problem)
    for (const socket of connections) {
      if (!socket.destroyed) {
        send(socket, { brigade: 'refused', message })
        socket.end()
      }
    }
    setTimeout(() => connections.forEach(socket => socket.destroy()), GOODBYE_MS).unref()
    server.close()
    throw problem
  }
  // Codex's settings are read with the pinned TOML parser from here on (./trust.ts).
  useToml(deps.toml.parse)
  const opener = makeOpener({ folder: place.folder, platform, start, windowsFolder, serviceEnv })
  // A window's holder finds the service of its own copy by itself. A test's is somewhere else.
  const elsewhere = ownPlace().address === place.address ? [] : [place.folder, place.address]
  const terminals = opener.canOpen() ? { open: opener.openTerminal, command: (ticket: string) => [process.execPath, join(import.meta.dirname, 'main.ts'), 'terminal', ticket, ...elsewhere] } : undefined
  members = openMembers({ folder: place.folder, version, settings, harnesses, changed: endOrWait, rejoinSends, home, leadBackMs, processes, worktrees, names: {
    fresh: () => names.fresh(),
    // A Claude Code lead gives the service no session id of its own: its mod does, in its report or in its voice call.
    of: chats => names.of(chats.map(({ id, session, who, folder, ...chat }) => {
      const own = session ?? (who && (reports.of(who)?.session ?? voice.chatOn(who.connection)))
      const at = folder ?? (own === undefined ? undefined : leads.meta(own)?.workspace) ?? who?.folder
      return { ...chat, session: own ?? id, ...(at !== undefined && { folder: at }) }
    })),
  }, voicePage: { shown: turn => voice.heardForJoined(turn), notShown: n => voice.lostForJoined(n) }, ...(terminals && { terminals }) })
  leads = openLeads({ folder: place.folder, prune: members.prune, originOf: worktrees.originRepository })
  names = openChatNames()
  leadTalk = openLeadTalk({ noted: what => openFiles(place.folder).noted({ what }) })
  codexTalk = openCodexTalk({ codex: keepCodex({ program: codexProgram, folder: place.folder }), noted: what => openFiles(place.folder).noted({ what }) })
  agyTalk = openAgyTalk({ noted: what => openFiles(place.folder).noted({ what }), isLive: id => leads.live().some(({ lead }) => lead.toLowerCase() === id), worktrees: () => members.worktrees() })
  recentChats = openRecentChats({ apps: recentApps, failed: () => openFiles(place.folder).noted({ what: 'recent Codex chats', end: 'not read' }) })
  const openChats = openOpenChats()
  pullRequests = openPullRequests({ folder: place.folder, leads, members, runs, everyMs: wake?.prPollMs })
  wakes = openWakes({ leads, pulls: pullRequests, dismissedOf: (connection, lead) => panel.dismissedOf(connection, lead), options: wake })
  members.setWakes?.(wakes)
  // The phone room's switch, for the Incantation page and the Brigade page, on this computer and on a phone.
  const pressRoom = openRoomSwitch({ access: () => phone, steers: true })
  // A page in a browser makes this call as its own, a phone's too, and an app's page through the tool `panel_room`. It is in no snapshot.
  const roomCall = async (inputs: unknown, press: RoomPress) => {
    const change = roomChange(inputs)
    if (!change) return { refused: PHONE_BRIGADE_SAYS.room }
    const answer = await pressRoom(change, press)
    return 'refused' in answer ? answer : { data: answer }
  }
  // The pages in the default browser stand on a port of their own, where the browser may keep a sign-in (ADR 0103).
  const brigadeKeys = openPageKeys(place.folder, 'brigade-keys.json', { failed: openFiles(place.folder).error })
  const brigadePort = () => {
    const port = keptPortOf(place.folder, 'brigade-port.json')
    if (brigadeKeys.endIfMoved(port)) hasPortMoved = true
    return port
  }
  /** Whether the port of an installed app has changed since a page last opened. */
  let hasPortMoved = false
  const portSays = () => {
    if (web.isKeptPortBusy()) return WEB_SAYS.busyPort
    const isMoved = hasPortMoved
    hasPortMoved = false
    return isMoved ? WEB_SAYS.movedPort : undefined
  }
  /** Keeps the sign-in of a page in the default browser, for Brigade as an installed app (ADR 0103). Its key is in this answer alone. */
  const keepPage = (page: object) => {
    const key = web.keep(page)
    return key === undefined ? { refused: refusalText({ refused: KEEP_REFUSALS.offBrigadePort, next: KEEP_REFUSAL_NEXTS.offBrigadePort }) } : { data: { key } }
  }
  // The panel opens on every system with an opener, each with its fixed environment (ADR 0021).
  web = openWeb({ opener, platforms: ['win32', 'darwin', 'linux'], mostPages: MOST_PAGES, keptPort: brigadePort, keys: brigadeKeys, apartFrom: () => keptPorts(place.folder), ...browserPanelPages(deps.dir), answer: async (body, page) => {
    const { tool, inputs } = (body ?? {}) as { tool?: unknown; inputs?: unknown }
    if (tool === ROOM_TOOL) return roomCall(inputs, { hasControls: true })
    return tool === KEEP_TOOL ? keepPage(page) : panel.callInBrowser(body, page, { presser: 'owner' })
  }, answered: endOrWait, ended: () => { if (!phone.status().isOn) seats.over() }, failed: openFiles(place.folder).error, ...webOptions })
  // A page that signs in by a kept key opens with no link, so its port is there from the start.
  void web.stand()
  sessions = openSessions()
  const reports = openReports({ members, pullRequests, sessions, repositoryOf: repositoryBy(worktrees.originRepository) })
  const isLeading = (chat: string) => reports.newest().some(({ report }) => report.session === chat)
  leadAsks = openLeadAsks({ folder: place.folder, chats: openChats, isLeading, failed: openFiles(place.folder).error, ...asksWait })
  newLeads = openNewLeads({
    folder: place.folder, home: home ?? homedir(), asks: leadAsks, isLeading, failed: openFiles(place.folder).error,
    claude: claudeWindow(home ?? homedir(), runs), hasGrimoire: app => (app === 'claude-code' ? isInClaudeCode(home ?? homedir()) : isInApp(app, home ?? homedir())), opener,
    used: () => [...members.usedFolders(), ...openChats.all().flatMap(({ who }) => (who.folder === undefined ? [] : [{ folder: who.folder, at: Date.now() }]))],
    ...(terminals && { terminals }), ...newLeadWait,
  })
  seats = openSeats({
    folder: place.folder, leads, reports, portSays,
    // Whoever has the link can join and look while the room is on, so a Claude Code lead stays for it as for an open page.
    web: { canOpen: web.canOpen, open: web.open, moved: web.moved, endKept: web.endKept, isOpen: () => web.isOpen() || phone.status().isOn },
  })
  paneKeys = openPaneKeys({
    folder: place.folder,
    members,
    reports,
    look: (who, args, signal) => panel.lookOfPane(who, args, signal),
    wantsSeat: who => panel.wantsSeat(who),
    // A control line to a caller's own shim, written at once, so it goes before any answer written after it (brigade-service C30).
    tell: (who, line) => {
      const socket = callers.get(who)
      if (!socket || socket.destroyed) return false
      send(socket, line)
      return true
    },
  })
  // The one pipe to the listener: a phone and the PC's page take the mic on it in turn (incantation C28).
  sound = openSharedSound({ home: home ?? homedir() })
  voice = openVoiceBrowser({
    opener, depsDir: deps.dir, ws: deps.ws, home, answered: endOrWait, failed: openFiles(place.folder).error, folder: place.folder, sound,
    // A refused socket or a malformed frame leaves its reason alone in the log: never an address, a frame's text or sound (incantation C28).
    counted: what => openFiles(place.folder).noted({ what: `page sound ${what}` }),
    multiplayer: (change, after, id) => pressRoom(change, { hasControls: true, after, phone: id }),
    ownerName: () => phone.ownerName(),
    chats: (connection, add) => members.roomList({ connection }, add),
    nameOf: who => members.nameOf(who),
    names,
    here: openChats,
    answerHere: leadAsks.here,
    joined: () => joinedIn(phone.status()),
  })
  // Phone access (docs/spec/incantation/03-modules.md): off until the owner's switch is on, and then on one network only:
  // a Private one on Windows, and elsewhere the one it was turned on for (docs/adr/0086).
  // What dropped a phone, by reason and count alone.
  drops = openDropLog(what => openFiles(place.folder).noted({ what }))
  phone = openPhoneAccess({
    counted: drops.count,
    ws: deps.ws,
    folder: place.folder,
    port: settings.phonePort,
    readNetwork: phoneOptions?.readNetwork ?? (() => readNetwork()),
    interfaces: phoneOptions?.interfaces ?? interfacesNow,
    ...(phoneOptions?.newCode ? { newCode: phoneOptions.newCode } : {}),
    ...(phoneOptions?.ownName ? { ownName: phoneOptions.ownName } : {}),
    ...(phoneOptions?.tailscale ? { tailscale: phoneOptions.tailscale } : {}),
    certificate: phoneOptions?.certificate ?? (oneNetwork ? openMemoryCertificate({ depsDir: deps.dir }) : openPhoneCertificate(place.folder)),
    oneNetwork,
    page: phoneVoicePage(deps.dir),
    // The listener's run folder names its pipe there.
    home: home ?? homedir(),
    sound,
    answerPage: (body, tag, after, id) => voice.page(body, tag, after, id),
    gone: ids => voice.phonesGone(ids),
    brigade: { page: phonePanelPage(deps.dir), answer: (body, caller, { after, id, ...from }) => (body as { tool?: unknown }).tool === ROOM_TOOL ? roomCall((body as { inputs?: unknown }).inputs, { hasControls: true, after, phone: id }) : panel.callInBrowser(body, caller, from) },
    failed: openFiles(place.folder).error,
    // The chat that holds voice learns from this file that the switch is on.
    changed: () => {
      try {
        const { isOn } = phone.status()
        // Off Windows a service whose switch is off leaves alone a file that another service wrote.
        if (oneNetwork && !isOn && !hasPhoneFile) return
        writePhoneFile(home ?? homedir(), phone.status())
        hasPhoneFile = isOn
      } catch (problem) {
        openFiles(place.folder).error('phone file', problem)
      }
    },
  })
  // What a crash left: no room of this computer listens yet. Another host's stays.
  if (oneNetwork && !phone.elsewhere()) {
    try {
      writePhoneFile(home ?? homedir(), undefined)
    } catch (problem) {
      openFiles(place.folder).error('phone file', problem)
    }
  }
  phoneCalls = openPhoneCalls(phone, (who, proof, act) => paneKeys.provesPhone(who, proof, act), openFiles(place.folder).error)
  panel = openPanel({ folder: place.folder, depsDir: deps.dir, markdown: deps.markdown, leads, names, openChats, recentChats, leadAsks, leadTalk, codexTalk, agyTalk, skillCodeOf: lead => skillPageExt.vouchOf(lead), newLeads, members, pullRequests, usage: openUsage({ folder: place.folder, readAgy, readCodex }), web, opener, seats, reports, wakes, portSays, room: inputs => roomCall(inputs, {}), roomNotices: () => pageNotices(phone.status()) })
  const skillPort = join(place.folder, 'skill-pages-port.json')
  const outsidePort = join(place.folder, 'outside-pages-port.json')
  // A browser keeps a sign-in for the address of Incantation's page and of Brigade's, so no skill's page is ever served there.
  const pagePorts = PORT_FILES.map(name => join(place.folder, name))
  const shared = { ws: deps.ws, authTimeoutMs: skillPagesOptions?.authTimeoutMs }
  skillWeb = openSkillWeb({ portFile: skillPort, apartFrom: [outsidePort, ...pagePorts], ...shared })
  outsideWeb = openSkillWeb({ portFile: outsidePort, apartFrom: [skillPort, ...pagePorts], ...shared })
  skillPageExt = openSkillPageTools({
    dataDir: place.folder,
    depsDir: deps.dir,
    htmlParse: deps.html.parse,
    skillWeb,
    outsideWeb,
    members,
    isRestarting: () => restartWanted,
    opener: skillPagesOptions?.opener ?? (async url => {
      if (!opener.canOpen()) return false
      await opener.open(url)
      return true
    }),
    ...(skillPagesOptions?.pageFiles ? { pageFiles: skillPagesOptions.pageFiles } : {}),
    ...(skillPagesOptions?.holdMs !== undefined ? { holdMs: skillPagesOptions.holdMs } : {}),
    ...(skillPagesOptions?.ackTimeoutMs !== undefined ? { ackTimeoutMs: skillPagesOptions.ackTimeoutMs } : {}),
    ...(skillPagesOptions?.ledWaitMs !== undefined ? { ledWaitMs: skillPagesOptions.ledWaitMs } : {}),
    version,
    ...(skillPagesOptions?.undrawnMs !== undefined ? { undrawnMs: skillPagesOptions.undrawnMs } : {}),
    ...(skillPagesOptions?.selfCheckHoldMs !== undefined ? { selfCheckHoldMs: skillPagesOptions.selfCheckHoldMs } : {}),
    ...(skillPagesOptions?.waitTimeoutMs !== undefined ? { waitTimeoutMs: skillPagesOptions.waitTimeoutMs } : {}),
  })
  code = openCode({ folder: place.folder, settings, reachOf: members.reachOf, rpc: deps.jsonrpc, home, processes, npm })
  edits = openEditsCheck({ code, settings, failed: openFiles(place.folder).error })
  server.on('error', () => {})
  // An app may rewrite this copy in place at the same version, so no newer shim asks for the restart: the service
  // looks itself, and wants one when what its copy says has changed and held still from one look to the next.
  const printOf = () => {
    try {
      return copy.print()
    } catch {
      return undefined
    }
  }
  const started = printOf()
  ownBuild = started
  let lastPrint = started
  copyLooks = setInterval(() => {
    const print = printOf()
    if (started !== undefined && print !== undefined && print !== started && print === lastPrint) {
      clearInterval(copyLooks)
      isCopyChanged = true
      restartWanted = true
      seats.letGo()
      wakes.letGo()
      panel.letGo()
      skillPageExt.letGo()
      endOrWait()
    }
    lastPrint = print
  }, copy.lookMs ?? COPY_LOOK_MS)
  copyLooks.unref()
  isReady = true
  markReady()
  endOrWait()
  return {
    done,
    pullRequests,
    web,
    voice,
    close: () => {
      end('closed')
      return done
    },
  }
}

const listen = (server: net.Server, address: string) =>
  new Promise<boolean>(resolve => {
    const failed = () => resolve(false)
    server.once('error', failed)
    server.listen(address, () => {
      server.off('error', failed)
      resolve(true)
    })
  })

const isAnswered = (address: string) =>
  new Promise<boolean>(resolve => {
    const socket = net.connect(address, () => {
      socket.destroy()
      resolve(true)
    })
    socket.on('error', () => resolve(false))
  })

/** A lock older than this was left by a process that died holding it. */
const STALE_LOCK_MS = 10000

// Windows lets one process make the first instance of a pipe, so listening is
// the whole race there. It fails too while a service that is ending still has a
// connection, which is worth a short wait. Elsewhere the pipe is a file that outlives a killed
// service, so a starting service may have to remove it, and only one at a time
// may look and remove: two at once could each remove the other's.
async function takePipe(server: net.Server, { folder, address }: Place): Promise<boolean> {
  if (process.platform === 'win32') {
    for (const deadline = Date.now() + GOODBYE_MS * 2; Date.now() < deadline; await sleep(50)) {
      if (await listen(server, address)) return true
      if (await isAnswered(address)) return false
    }
    return false
  }
  const lock = join(folder, 'service.lock')
  for (const deadline = Date.now() + STALE_LOCK_MS * 2; Date.now() < deadline; await sleep(50)) {
    try {
      closeSync(openSync(lock, 'wx'))
    } catch {
      const made = statSync(lock, { throwIfNoEntry: false })?.mtimeMs
      if (made !== undefined && Date.now() - made > STALE_LOCK_MS) rmSync(lock, { force: true })
      continue
    }
    try {
      if (await isAnswered(address)) return false
      rmSync(address, { force: true })
      return await listen(server, address)
    } finally {
      rmSync(lock, { force: true })
    }
  }
  return false
}
