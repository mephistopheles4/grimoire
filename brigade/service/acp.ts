// Members on harnesses that speak the Agent Client Protocol
// (docs/spec/brigade-service/03-modules.md): Antigravity, Codex and Claude Code through
// their adapters (ADR 0041), and the agents the owner names
// in the settings file. Each runs as a child of the service, in a worktree of its own, and
// gets and gives one JSON-RPC message a line, through the pinned `@agentclientprotocol/sdk` (GRIM-519).

import type { ChildProcess } from 'node:child_process'
import { mkdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { rmdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { setTimeout as sleep } from 'node:timers/promises'
import { formatNow, toolLabel } from '../activity.ts'
import { EFFORTS, MEMBER_CODE_TOOLS, MODEL, samePath, SHIM_ONLY, startPrompt } from '../start.ts'
import type { Inputs } from '../start.ts'
import { adapterInstall, SHIPPED } from './adapters.ts'
import type { AdapterInstall } from './adapters.ts'
import { isInside } from './checkout.ts'
import { isNewer } from './copies.ts'
import { loadBrigadeDeps } from './deps.ts'
import { openFiles } from './files.ts'
import type { Choices, Noted } from './files.ts'
import type { Adapter, Ask, Events, HarnessStatus, Running, Steered, StopWhy } from './members.ts'
import { CLAUDE_CODE, MEMBER_VARIABLE, SERVER_NAME, testRoot, VERSION } from './names.ts'
import type { Settings } from './names.ts'
import { lastAntigravityTurn, lastClaudeTurn, saysCodexTurn } from './picks.ts'
import type { LastTurn, LeftWindow } from './picks.ts'
import type { ClaudeWindow } from './new-lead.ts'
import type { npmCi } from './npm.ts'
import { agentPath, codexHome, isFile, PLATFORM, programPath } from './ports.ts'
import { errorsOf, PROCESSES, run } from './processes.ts'
import type { Processes, RunOptions } from './processes.ts'
import { VOICE_ROOM } from './room.ts'
import type { VoiceApp } from './room.ts'
import type { AnyMessage, RequestPermissionResponse, Stream } from '@agentclientprotocol/sdk'
import type { AcpModule } from './mcp-types.ts'
import { codexProjects, isTrusted, projectFolders, trustedWorkspaces } from './trust.ts'
import { STARTED_ON } from '../view-model.mjs'
import { CHOICES_SAY, codexOld, FIRST_LINES, NEW_LEAD_REFUSALS, REFUSALS, ResumeFailed, StartFailed } from './words.ts'
import { WORKTREES } from './worktree.ts'
import type { Worktrees } from './worktree.ts'

const PROTOCOL = 1
/** How long an agent gets to start and open its session. */
const OPEN_MS = 60000
/** How long an agent gets to take a mode. */
const MODE_MS = 5000
/** How long an agent gets to take a model or an effort. */
const SET_MS = 5000
/** How long an Antigravity member waits before its first turn, which has only the connectors that have loaded by then. */
const PAUSE_MS = 10000
/** How many of an agent's models a refusal names. */
const SHOWN_MODELS = 20
/** How long an agent that was told to stop gets to end by itself, and then to end once it is killed. */
const END_MS = 3000
/** How long a cancelled turn gets to end before a pause or an interrupt answers (brigade-service C22). Each one measured ended in under 50 ms. */
const CANCEL_MS = 10000
/** How long an agent gets to answer `session/close` before its input closes all the same (GRIM-449). */
const CLOSE_MS = 5000
/** The ACP steering extension's request, which Claude Code's and Codex's adapters offer. Antigravity takes a second prompt instead (ADR 0047). */
const STEER = '_session/steering'
/** How long a steer may take to be answered. Each one measured took under 10 ms. */
const STEER_MS = 5000
/**
 * Claude Code's adapter, and its first version whose steer waits for the next tool boundary. An older one steers at once:
 * Claude Code then refuses each call that waits, in words that say the user did, and moves a running command to the background (ADR 0084).
 */
const CLAUDE_ADAPTER = '@agentclientprotocol/claude-agent-acp'
const STEERS_SAFELY = '0.117.0'
/** The first `agy` seen to take a prompt into the turn under way and cancel no tool call. Its release notes name this from 1.5.0 on, with faults fixed since (ADR 0047). */
const AGY_STEERS_SAFELY = '1.6.3'
const CODEX_ADAPTER = '@agentclientprotocol/codex-acp'
/** The longest line an agent may write, in bytes. */
const MAX_LINE = 64 * 1024 * 1024
/** ACP's code for an agent that nobody is signed in to. */
const NOT_SIGNED_IN = -32000
/** How long Claude Code's adapter gets to start Remote Control (docs/security/brigade.md, "Claude Code members"). */
const REMOTE_MS = 30000
/** How long it gets to turn Remote Control off before the member's program is ended all the same (brigade-service C173). */
const REMOTE_OFF_MS = 5000
/** How long `claude --version` or `codex --version` may take. */
const VERSION_MS = 15000

const MAIN = join(import.meta.dirname, 'main.ts')

/** A JSON object as an agent sends it: every field is read as unknown. */
type Message = Record<string, unknown>

/** The pinned ACP SDK, loaded once, at the first start or resume that needs it. A load that failed is tried again at the next. */
let sdkLoad: Promise<AcpModule> | undefined
function acpSdk(): Promise<AcpModule> {
  sdkLoad ??= loadBrigadeDeps().then(
    deps => deps.acp,
    problem => {
      sdkLoad = undefined
      throw problem
    },
  )
  return sdkLoad
}
const NOT_PASSED = 'Model and effort were not passed: this harness takes its own.'
/** The name the service gives its own server in a member's session, which an agent puts before each of its tools' names. */
const BRIGADE = 'brigade'

/**
 * What a test gives in place of the machine's: the runner of `claude --version` and `codex --version`, how long Remote Control may take to
 * start, the folder the plugin's adapter files are in, how long their install may take and how it runs, and the programs and worktrees of members.
 */
export type AcpOptions = { runs?: typeof run; remoteMs?: number; adapters?: string; installMs?: number; ci?: typeof npmCi; machine?: Machine }

/** The machine under a member: its program and its worktree. */
export type Machine = { processes: Processes; worktrees: Worktrees }
const MACHINE: Machine = { processes: PROCESSES, worktrees: WORKTREES }

/** The service log of the data folder, for a failed install's one line. */
const notedIn = (data: string) => (line: Noted) => openFiles(data).noted(line)

/** An adapter's own file, in the folder its lockfile installs to. */
const entryOf = (adapter: string) => join('node_modules', ...adapter.split('/'), 'dist', 'index.js')

/** The harnesses the service can start a member on, by name. `data` is its data folder. */
export function acpHarnesses({ agents }: Settings, data: string, home = homedir(), { runs = run, remoteMs = REMOTE_MS, adapters = SHIPPED, installMs, ci, machine }: AcpOptions = {}): Map<string, Adapter> {
  const { codex: command = [], [CLAUDE_CODE]: claudeCommand = [], ...others } = agents
  const named = Object.entries(others).map(([name, command]): [string, Adapter] => [name, acpAdapter(command, {}, machine)])
  // The service's end stops an install under way, whichever adapter's it is.
  const closing = new AbortController()
  const installOf = (harness: string, adapter: string) =>
    adapterInstall({ from: join(adapters, harness), to: join(data, 'adapters', harness), entry: entryOf(adapter), signal: closing.signal, noted: notedIn(data), ms: installMs, ci })
  const close = () => closing.abort()
  return new Map([
    ['antigravity', antigravity(home, undefined, undefined, machine)],
    ['codex', { ...codex(home, command, runs, join(data, 'tmp'), installOf('codex', CODEX_ADAPTER), machine), close }],
    [CLAUDE_CODE, { ...claudeCode(home, claudeCommand, runs, remoteMs, installOf(CLAUDE_CODE, CLAUDE_ADAPTER), machine), close }],
    ...named,
  ])
}

// --- Antigravity ---

/** `command` is for a test: a stand-in for Antigravity's own program. So are `pauseMs` and `machine`. */
export const antigravity = (home: string, command: readonly string[] = ['agy', 'acp'], pauseMs = PAUSE_MS, machine?: Machine): Adapter =>
  acpAdapter(command, {
    closesSession: true,
    folderRefusal: folder => trustRefusal(folder, home),
    mode: 'auto',
    pauseMs,
    allowsCodeTools: true,
    voiceApp: 'antigravity',
    writesGit: true,
    promptSteersFrom: AGY_STEERS_SAFELY,
    // By default it attaches to a shared local server, which can outlive the window.
    terminal: ({ program, session, choices }) => ({ program, args: ['--conversation', session, '--no-server', ...modelFlags(choices)] }),
    lastTurn: (session, window) => lastAntigravityTurn(session, window),
    // Chained shell commands miss the owner's prefix-based allow rules in Antigravity (GRIM-537).
    promptSuffix: 'Run one shell command per call, with no &&, ; or pipes.',
  }, machine)

// Over ACP, Antigravity does not look at its own list of trusted folders, and yet
// it runs the hooks and MCP servers a repository's .agents folder names. So the
// service looks. By the owner's own rule, a project of the Antigravity app counts too.
function trustRefusal(folder: string, home: string): string | undefined {
  const lists = [trustedWorkspaces(home), projectFolders(home)]
  if (lists.every(list => list === undefined)) return REFUSALS.trustUnread
  return lists.some(list => list?.some(entry => leadsTo(entry, folder))) ? undefined : REFUSALS.trust
}

function leadsTo(entry: string, folder: string): boolean {
  try {
    return isAbsolute(entry) && samePath(realpathSync.native(entry), realpathSync.native(folder), PLATFORM)
  } catch {
    return false
  }
}

// --- The adapters the plugin installs (brigade-service C16) ---

const installedCommand = (plugins: AdapterInstall): string[] => [process.execPath, plugins.entry]

/** What a start on the plugin's own install of an adapter does last, and what its answer says first when that ran an install. */
function installsFirst(plugins: AdapterInstall, failed: string, fileRefused: (folder: string) => Promise<string | undefined> | string | undefined): Pick<Own, 'prepare' | 'said'> {
  /** The inputs of each start whose `prepare` ran an install. */
  const installedFor = new WeakSet<Inputs>()
  return {
    prepare: async (folder, input) => {
      const done = await plugins.ensure()
      if (done === 'failed') return failed
      if (done === 'installed') installedFor.add(input)
      return fileRefused(folder)
    },
    said: input => (installedFor.has(input) ? "The plugin's adapter was installed first." : undefined),
  }
}

/** The refusals of one adapter's command: of its shape, and of the file it names. */
type FileRefusals = { shape: string; adapter: string }
const CODEX_FILE: FileRefusals = { shape: REFUSALS.codexShape, adapter: REFUSALS.codexAdapter }
const CLAUDE_FILE: FileRefusals = { shape: REFUSALS.claudeShape, adapter: REFUSALS.claudeAdapter }

/** The rule on an adapter's command: a program and one full path, of a file that exists outside the folder. */
function fileRefusal(command: readonly string[], folder: string, says: FileRefusals): string | undefined {
  const [, file] = command
  if (command.length !== 2 || !isAbsolute(file)) return says.shape
  if (!isFile(file) || isInside(file, folder)) return says.adapter
  return undefined
}

// --- Codex ---

/** What Codex tells a program of the chat that runs it: which chat and call, and its sandbox, mode and network. The service can have these from another chat. */
const OF_A_CHAT = /^CODEX_(THREAD_ID|SESSION_ID|TOOL_CALL_ID|CI|SHELL|INTERNAL_ORIGINATOR_OVERRIDE|PERMISSION_PROFILE|SANDBOX.*|NETWORK_.*)$/i

/** `owner` is the owner's command for the adapter, and empty when they named none: then it is the plugin's own install, as Claude Code's is. */
function codex(home: string, owner: readonly string[], runs: typeof run, temps: string, plugins: AdapterInstall, machine?: Machine): Adapter {
  const command = owner.length > 0 ? owner : installedCommand(plugins)
  return acpAdapter(command, {
    folderRefusal: folder => codexTrustRefusal(folder, home),
    commandRefusal: async folder =>
      owner.length > 0
        ? (fileRefusal(command, folder, CODEX_FILE) ?? codexProgramRefusal(folder) ?? (await codexOldRefusal(command[1], folder, runs)))
        : codexProgramRefusal(folder),
    // The plugin's own adapter says which Codex it needs only once it is installed.
    ...(owner.length > 0 ? {} : installsFirst(plugins, REFUSALS.codexInstall, async folder => fileRefusal(command, folder, CODEX_FILE) ?? (await codexOldRefusal(command[1], folder, runs)))),
    ...(owner.length > 0 ? {} : { voiceApp: 'codex' as const }),
    mode: 'agent',
    needsMode: true,
    leavesRuns: true,
    withheld: OF_A_CHAT,
    writesGit: true,
    given: async folder => {
      const program = programOf(['codex'], folder)
      // With none the adapter would run the copy it brings.
      if (!program) throw new StartFailed('start')
      return { env: { CODEX_PATH: program } }
    },
    // The session was made with a server named `brigade`, and the owner may not have the plugin in Codex. Each value is
    // read as TOML, and a JSON string is a valid TOML string.
    terminal: ({ session, id, given, choices }) => ({
      program: given.CODEX_PATH as string,
      args: ['resume', session, '-c', `mcp_servers.${BRIGADE}.command=${JSON.stringify(process.execPath)}`, '-c', `mcp_servers.${BRIGADE}.args=${JSON.stringify([MAIN, `--member=${id}`])}`, ...(choices?.model ? ['-m', choices.model] : []), ...(choices?.effort ? ['-c', `model_reasoning_effort=${JSON.stringify(choices.effort)}`] : [])],
    }),
    lastTurn: async (_session, _window, current) => (saysCodexTurn() ? current : undefined),
    temps,
  }, machine)
}

/**
 * The git folders a commit in a linked worktree writes: the worktree's own folder in the shared one, which
 * holds its index and HEAD, and the shared objects, refs and logs. The shared `.git` folder is not given whole;
 * its hooks and config stay out. None for a worktree that is not a linked one, or whose git files cannot be read.
 */
export function gitFolders(worktree: string): string[] {
  try {
    const pointer = /^gitdir: (.+?)\s*$/m.exec(readFileSync(join(worktree, '.git'), 'utf8'))?.[1]
    if (!pointer) return []
    const own = resolve(worktree, pointer)
    const common = resolve(own, readFileSync(join(own, 'commondir'), 'utf8').trim())
    return [own, ...['objects', 'refs', 'logs'].map(name => join(common, name))].filter(path => statSync(path, { throwIfNoEntry: false })?.isDirectory() === true)
  } catch {
    return []
  }
}

function codexProgramRefusal(folder: string): string | undefined {
  if (programOf(['codex'], folder)) return undefined
  return isShimOnly('codex', folder) ? REFUSALS.codexShim : REFUSALS.codexProgram
}

/** The first three numbers of a version, or undefined. */
const versionOf = (text: unknown, form: RegExp): number[] | undefined => {
  const [, ...parts] = (typeof text === 'string' && form.exec(text)) || []
  return parts.length === 3 ? parts.map(Number) : undefined
}

/**
 * Whether the Codex it would run is older than the minimum in the adapter's own package.json, which the adapter
 * itself never checks (GRIM-616). Only a version known to be too old is refused: an adapter that names no minimum, and
 * a Codex whose version can't be read, start.
 */
async function codexOldRefusal(file: string, folder: string, runs: typeof run): Promise<string | undefined> {
  const program = programOf(['codex'], folder)
  const needed = versionOf(adapterMinimum(file), /^(\d+)\.(\d+)\.(\d+)$/)
  if (!program || !needed) return undefined
  const ran = await runs([program, '--version'], { timeoutMs: VERSION_MS }).catch(() => undefined)
  const found = ran?.exitCode === 0 ? versionOf(ran.stdout, /^\s*codex(?:-cli)?\s+(\d+)\.(\d+)\.(\d+)(?![\d.])/) : undefined
  // A Codex built from its source calls itself 0.0.0, which says nothing of its age.
  if (!found || found.every(part => part === 0)) return undefined
  const order = found.map((part, i) => part - needed[i]).find(difference => difference !== 0) ?? 0
  return order < 0 ? codexOld(found.join('.'), needed.join('.')) : undefined
}

/** `minimumCodexVersion` in the package.json of the adapter whose `dist/index.js` this is, as the adapter gives it. */
function adapterMinimum(file: string): unknown {
  try {
    return object(JSON.parse(readFileSync(join(dirname(realpathSync.native(file)), '..', 'package.json'), 'utf8'))).minimumCodexVersion
  } catch {
    return undefined
  }
}

// The protocol has no trust step, and the adapter marks every folder as trusted, so
// the service looks, in the folder that the member's own Codex reads.
function codexTrustRefusal(folder: string, home: string): string | undefined {
  const projects = codexProjects(codexHome(home))
  if (!projects) return REFUSALS.codexUnread
  const own = projects.filter(({ path }) => leadsTo(path, folder))
  return own.length > 0 && own.every(({ isTrusted }) => isTrusted) ? undefined : REFUSALS.codexTrust
}

// --- Claude Code (ADR 0041) ---

/** How long `claude stop` may take on a background session from before the move. */
const STOP_JOB_MS = 15000

/** The oldest Claude Code that the adapter runs: an older one fails its session at the start (R1). */
const OLDEST_CLAUDE = [2, 1, 328]
/** The mode in which Claude Code asks nobody, and so no request reaches the lead. */
const BYPASS = 'bypassPermissions'
/** It names the Claude Code that the adapter runs, which only the service sets. */
const EXECUTABLE = /^CLAUDE_CODE_EXECUTABLE$/i

/**
 * `owner` is the owner's command for the adapter, and empty when they named none: then the member runs the plugin's
 * own install of it, made at the first start that finds none. The member runs the owner's own Claude Code,
 * found as the mod's start finds it, and keeps the git settings. The owner's command is checked before
 * the folder, so that an install that is not there yet is what a start says. The plugin's install is the start's last
 * step, after every check, the worktree's name and the service's own on the limits, the name and the note, so a start
 * that would be refused fetches nothing.
 */
function claudeCode(home: string, owner: readonly string[], runs: typeof run, remoteMs: number, plugins: AdapterInstall, machine?: Machine): Adapter {
  const command = owner.length > 0 ? owner : installedCommand(plugins)
  // A background session from before the move to ACP ends as `claude stop` ends it, by the job id the service kept.
  async function stopJob(job: string, folder: string): Promise<boolean> {
    const program = claudePath(folder)
    if (!program) return false
    const ran = await runs([program, 'stop', job], { timeoutMs: STOP_JOB_MS })
    return ran?.exitCode === 0
  }
  const adapter = acpAdapter(command, {
    commandRefusal: async folder =>
      owner.length > 0
        ? (fileRefusal(command, folder, CLAUDE_FILE) ?? (await claudeProgramRefusal(folder, runs)) ?? claudeTrustRefusal(folder, home))
        : ((await claudeProgramRefusal(folder, runs)) ?? claudeTrustRefusal(folder, home)),
    ...(owner.length > 0 ? {} : installsFirst(plugins, REFUSALS.claudeInstall, folder => fileRefusal(command, folder, CLAUDE_FILE))),
    keepsGit: true,
    withheld: EXECUTABLE,
    given: async folder => {
      const program = claudePath(folder)
      const version = program && (await claudeVersion(program, runs))
      if (!program || !version) throw new StartFailed('start')
      return { env: { CLAUDE_CODE_EXECUTABLE: program }, runs: `Claude Code ${version.join('.')}` }
    },
    sessionMeta: (folder, worktree) => {
      const keptOff = unapprovedServers(folder, worktree, home)
      const options = {
        ...(ownerSkips(home) ? {} : { allowDangerouslySkipPermissions: false }),
        ...(keptOff.length > 0 ? { settings: { disabledMcpjsonServers: keptOff } } : {}),
      }
      return { claudeCode: { ...(Object.keys(options).length > 0 ? { options } : {}), emitRawSDKMessages: [{ type: 'system', subtype: SESSION_STATE }, { type: 'system', subtype: BACKGROUND_TASKS }, { type: 'assistant' }, { type: 'result' }] } }
    },
    // A server that the owner has not approved stays off there too, also one that the branch's own settings approve.
    terminal: ({ session, given, folder, worktree, choices }) => {
      const keptOff = unapprovedServers(folder, worktree, home)
      return {
        program: given.CLAUDE_CODE_EXECUTABLE as string,
        args: ['--resume', session, ...modelFlags(choices), ...settingsFor(keptOff)],
        env: ENDS_WITH_WINDOW,
      }
    },
    lastTurn: (session, window) => lastClaudeTurn(process.env.CLAUDE_CONFIG_DIR || join(home, '.claude'), session, window),
    notices: true,
    namesMode: true,
    remoteMs,
    peerTurns: true,
    // No code tool is allowed under an adapter the owner names (brigade-service C31): what
    // its requests carry is its own. Only the plugin's own install of the adapter gets that claim's allow (brigade-service C31).
    ...(owner.length > 0 ? {} : { allowsCodeTools: 'claudeCode' as const, voiceApp: CLAUDE_CODE }),
  }, machine)
  return { ...adapter, stopJob }
}

/**
 * Claude Code in a terminal window for a new head chef (./new-lead.ts). The session is the person's own and no member's, with
 * their defaults, and it runs as a member's window does: the same environment but for the member's id, no server
 * on that they have not approved, and an end with its window.
 */
export function claudeWindow(home: string, runs: typeof run = run): ClaudeWindow {
  return {
    async refusal(folder) {
      const why = await claudeProgramWhy(folder, runs)
      return why && NEW_LEAD_REFUSALS[why]
    },
    trusts: folder => claudeTrustRefusal(folder, home) === undefined,
    run(folder, session) {
      const program = claudePath(folder)
      if (!program) return { refused: NEW_LEAD_REFUSALS.claudeProgram }
      let keptOff: string[]
      try {
        keptOff = unapprovedServers(folder, folder, home)
      } catch (problem) {
        return { refused: problem instanceof StartFailed ? NEW_LEAD_REFUSALS.terminalServers : NEW_LEAD_REFUSALS.claudeProgram }
      }
      const root = testRoot(home)
      return {
        program,
        // With no name of its own, Remote Control takes one that starts with the computer's, and the session one from its folder and a number.
        args: ['--session-id', session, ...settingsFor(keptOff), ...(root === undefined ? [] : ['--plugin-dir', root]), '--remote-control', REMOTE_NAME, '--name', REMOTE_NAME],
        cwd: folder,
        env: { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toUpperCase() !== MEMBER_VARIABLE)), CLAUDE_CODE_EXECUTABLE: program, ...ENDS_WITH_WINDOW },
      }
    },
  }
}

/** What a new head chef is called at first, in the Claude app and in the page's list. */
const REMOTE_NAME = 'head chef'
/** The arguments that keep the project's servers off that the owner has not approved. */
const settingsFor = (keptOff: readonly string[]): string[] => (keptOff.length > 0 ? ['--settings', JSON.stringify({ disabledMcpjsonServers: keptOff })] : [])
/** Without it, `/background` or an exit prompt can keep a session running after its window closes. */
const ENDS_WITH_WINDOW = { CLAUDE_CODE_DISABLE_AGENT_VIEW: '1' }

async function claudeProgramRefusal(folder: string, runs: typeof run): Promise<string | undefined> {
  const why = await claudeProgramWhy(folder, runs)
  return why && REFUSALS[why]
}

/** Whether the Claude Code it would run is found, and new enough: the name of the refusal, which a lead and a page word each their own way. */
async function claudeProgramWhy(folder: string, runs: typeof run): Promise<'claudeShim' | 'claudeProgram' | 'claudeOld' | undefined> {
  const program = claudePath(folder)
  if (!program) return isShimOnly('claude', folder) ? 'claudeShim' : 'claudeProgram'
  if (await claudeVersion(program, runs)) return undefined
  // npm's package keeps a placeholder claude.exe until its install script runs: then the advice is to reinstall.
  return isShimOnly('claude', folder) ? 'claudeShim' : 'claudeOld'
}

/** Whether Windows has the program only as an npm `.cmd` shim, so any program found came from beside it. */
const isShimOnly = (name: string, folder: string): boolean => {
  const found = programPath(name, folder)
  return 'why' in found && found.why === SHIM_ONLY
}

function claudePath(folder: string): string | undefined {
  const found = agentPath('claude', folder)
  return 'value' in found ? found.value : undefined
}

/** The found Claude Code's version, when it is one the adapter runs. */
async function claudeVersion(program: string, runs: typeof run): Promise<number[] | undefined> {
  const ran = await runs([program, '--version'], { timeoutMs: VERSION_MS }).catch(() => undefined)
  const [, ...parts] = (ran?.exitCode === 0 && /^\s*(\d+)\.(\d+)\.(\d+)(?![\d.])/.exec(ran.stdout)) || []
  const version = parts.map(Number)
  if (version.length !== 3) return undefined
  const order = version.map((part, i) => part - OLDEST_CLAUDE[i]).find(difference => difference !== 0) ?? 0
  return order >= 0 ? version : undefined
}

// Over the SDK Claude Code asks nobody about trust, so the service looks, in the list its own trust box writes.
function claudeTrustRefusal(folder: string, home: string): string | undefined {
  try {
    return isTrusted(realpathSync.native(folder), 'claude-code', home) ? undefined : REFUSALS.claudeTrust
  } catch {
    return REFUSALS.claudeTrust
  }
}

/** Claude Code's user settings, or nothing when they can't be read. */
function userSettings(home: string): Message {
  try {
    return object(JSON.parse(readFileSync(join(process.env.CLAUDE_CONFIG_DIR || join(home, '.claude'), 'settings.json'), 'utf8')))
  } catch {
    return {}
  }
}

/** Whether the owner's own default mode is Bypass, by Claude Code's user settings. Then the session may offer it. */
const ownerSkips = (home: string): boolean => object(userSettings(home).permissions).defaultMode === BYPASS

/** The most of one `.mcp.json` the service reads for its servers' names. */
const MAX_MCP_JSON = 1024 * 1024
const MCP_UNREAD =
  "A .mcp.json in its worktree or a folder above it could not be read for the names of its servers, so the service could not keep the ones the owner has not approved from starting."

/**
 * The project's own MCP servers, from a `.mcp.json`, that the owner has not approved for this folder, as Claude
 * Code's approval box would have it: one named in the folder's `enabledMcpjsonServers`, or any when
 * `enableAllProjectMcpServers` is set, in its entry of `.claude.json` or in the user settings, and none named in a
 * `disabledMcpjsonServers`. Over the SDK, Claude Code starts every one it has not rejected, so the session's settings
 * reject the rest (docs/security/brigade.md, "Claude Code members"). The owner's own servers and those the service passes are not in a `.mcp.json`.
 * Approvals kept in the folder's `.claude/settings.local.json` are not read, so such a server is kept off.
 */
function unapprovedServers(folder: string, worktree: string, home: string): string[] {
  const named = mcpJsonNames(worktree)
  if (named.length === 0) return []
  const sources = [...folderEntries(folder, home), userSettings(home)]
  const listed = (key: string) => sources.flatMap(source => list(source[key]).filter(name => typeof name === 'string'))
  const enabled = listed('enabledMcpjsonServers')
  const disabled = listed('disabledMcpjsonServers')
  const isAll = sources.some(source => source.enableAllProjectMcpServers === true)
  return named.filter(name => disabled.includes(name) || !(isAll || enabled.includes(name)))
}

/** The entries of `.claude.json` for this very folder. One for any other folder counts for nothing. */
function folderEntries(folder: string, home: string): Message[] {
  try {
    const real = realpathSync.native(folder)
    const projects = object(object(JSON.parse(readFileSync(join(process.env.CLAUDE_CONFIG_DIR || home, '.claude.json'), 'utf8'))).projects)
    return Object.keys(projects)
      .filter(path => isAbsolute(path) && samePath(path.replace(/^\\\\\?\\/, ''), real, PLATFORM))
      .map(path => object(projects[path]))
  } catch {
    return []
  }
}

/**
 * The names of the servers in each `.mcp.json` of the worktree and of the folders above it. Claude Code takes the
 * entries of a file with no `mcpServers` as its servers. Throws when one is there and can't be read whole.
 */
function mcpJsonNames(worktree: string): string[] {
  const names = new Set<string>()
  for (let at = worktree; ; at = dirname(at)) {
    const file = join(at, '.mcp.json')
    let isThere: boolean
    try {
      // A pipe or a folder of that name is no file Claude Code reads, and reading a pipe would hold the service.
      const stat = statSync(file)
      if (stat.isFile() && stat.size > MAX_MCP_JSON) throw new StartFailed('start', MCP_UNREAD)
      isThere = stat.isFile()
    } catch (problem) {
      if (problem instanceof StartFailed) throw problem
      isThere = false
    }
    if (isThere) {
      let given: Message
      try {
        given = object(JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, '')))
      } catch {
        throw new StartFailed('start', MCP_UNREAD)
      }
      for (const name of Object.keys(Object.hasOwn(given, 'mcpServers') ? object(given.mcpServers) : given)) names.add(name)
    }
    if (dirname(at) === at) return [...names]
  }
}

// --- any ACP agent ---

/** One agent's git settings are not another's: they can name the account it commits and pushes as. */
const OF_GIT = /^GIT_/i
const TEMP_VARIABLES = ['TEMP', 'TMP', 'TMPDIR']

function programOf(command: readonly string[], folder: string): string | undefined {
  const [name] = command
  if (!isAbsolute(name)) {
    const found = agentPath(name, folder)
    return 'value' in found ? found.value : undefined
  }
  // Windows runs a .cmd launcher through a shell alone.
  const canRun = isFile(name) && !isInside(name, folder) && (PLATFORM === 'posix' || /\.exe$/i.test(name))
  return canRun ? name : undefined
}

/** What one harness has of its own. */
type Own = {
  /** Its rule on which folders it may start in. */
  folderRefusal?: (folder: string) => string | undefined
  /** Its rule on the command the owner named for it, after the folder's. It is given the start's inputs, as `said` is. */
  commandRefusal?: (folder: string, input: Inputs) => Promise<string | undefined> | string | undefined
  /** What a start does last, once every check, the service's own too, has passed, such as an install; it may refuse the start still. */
  prepare?: (folder: string, input: Inputs) => Promise<string | undefined>
  /** What the start's answer says first, for the inputs its refusal passed. */
  said?: (input: Inputs) => string | undefined
  /** The mode its members start in where it offers that one. With none they start in its own. */
  mode?: string
  /** A start fails when the agent does not take that mode. */
  needsMode?: boolean
  /** Which variables of the service's environment it does not get, beside git's. */
  withheld?: RegExp
  /** It gets the service's git settings too: an identity the owner gives through them reaches its commits (docs/security/brigade.md, "Claude Code members"). */
  keepsGit?: boolean
  /** Variables it gets, for a start in this folder, and the program its adapter runs, by name and version, for the start's answer. */
  given?: (folder: string) => Promise<{ env: NodeJS.ProcessEnv; runs?: string }>
  /** The `_meta` of its `session/new`, for the owner's folder and the member's worktree. It may throw a `StartFailed`. */
  sessionMeta?: (folder: string, worktree: string) => object | undefined
  /** Where its agent offers additional directories, it gets its worktree's own git folders as such, to write (GRIM-579). */
  writesGit?: boolean
  /** It may tell its own notices as `notice` updates, which nothing keeps, rather than as its text (docs/security/brigade.md, "Claude Code members"). */
  notices?: boolean
  /** The start's answer names its adapter's version and its mode, and `status` names a mode in which it asks nobody (docs/security/brigade.md, "Claude Code members"). */
  namesMode?: boolean
  /** It starts Remote Control before its first prompt, and waits this long for that (docs/security/brigade.md, "Claude Code members"). */
  remoteMs?: number
  /**
   * A stop ends the turn and closes the session before the program's input, as Antigravity would otherwise count the
   * conversation as cut off, and resume it whenever its Remote Control starts, as at a sign-in to Windows (GRIM-449).
   */
  closesSession?: boolean
  /** It starts turns of its own, with no prompt open: each makes it working until its usage comes (brigade-service C93). */
  peerTurns?: boolean
  /** A command that it leaves running stays an open tool call past its turn, and that call ends with the command (brigade-service C199). */
  leavesRuns?: boolean
  /** The first version of the agent that takes a prompt sent in a turn into that turn (ADR 0047). Missing, and only `_session/steering` steers it. */
  promptSteersFrom?: string
  /** Where each member gets a temp folder of its own, which goes when it ends with nothing in it. With none it has the service's. */
  temps?: string
  /** How long a member waits before its first prompt. */
  pauseMs?: number
  /**
   * The service allows a request for a member code tool itself, once (brigade-service C31).
   * `true` goes by the tool's name in the request alone, as Antigravity joins it: `mcp_<server>_<tool>`. `'claudeCode'`
   * goes by what Claude Code's adapter puts in the request's `_meta.claudeCode` from Claude Code's own call, never from
   * the member's text: the tool name `mcp__brigade__<tool>`, and the server that serves it, named `brigade`, from the
   * session's own servers (`source: 'dynamic'`), so a server of that name that a repository or a settings file gives is
   * held (brigade-service C31).
   */
  allowsCodeTools?: boolean | 'claudeCode'
  /** The app that a member of it is in a voice room (docs/spec/brigade-service/03-modules.md). Missing, and it can't join one: an adapter the owner names. */
  voiceApp?: VoiceApp
  /** What the owner's own terminal runs for its session (docs/adr/0094): the program the member runs, its arguments, and variables of its own. */
  terminal?: (member: { program: string; session: string; id: string; folder: string; worktree: string; given: NodeJS.ProcessEnv; choices?: Choices }) => { program: string; args: string[]; env?: NodeJS.ProcessEnv }
  /** The model and the effort of the session's last answer in the owner's terminal (./picks.ts). `current` is what the adapter says the session is on. */
  lastTurn?: (session: string, window: LeftWindow, current: Choices) => Promise<LastTurn | undefined>
  /** Appended to the member's first prompt, on the same line, after a space (GRIM-537). */
  promptSuffix?: string
  /** How long an agent gets to open its session: `OPEN_MS`, but for a test. */
  openMs?: number
  /** The longest line its agent may write: `MAX_LINE`, but for a test. */
  maxLine?: number
}

export function acpAdapter(command: readonly string[], own: Own = {}, machine: Machine = MACHINE): Adapter {
  const { worktrees } = machine
  function environment(folder: string, temp: string | undefined): NodeJS.ProcessEnv {
    const isKept = (name: string) => (own.keepsGit || !OF_GIT.test(name)) && !own.withheld?.test(name) && !(temp && TEMP_VARIABLES.includes(name.toUpperCase()))
    return {
      ...Object.fromEntries(Object.entries(process.env).filter(([name]) => isKept(name))),
      ...(temp ? Object.fromEntries(TEMP_VARIABLES.map(name => [name, temp])) : {}),
    }
  }

  const { prepare, terminal } = own
  return {
    // Antigravity may count a conversation whose window was closed in a turn as cut off (GRIM-449), and only a close of the session says otherwise.
    ...(own.closesSession && { closesAfterTerminal: true as const }),
    ...(own.remoteMs !== undefined && { startsRemote: true as const }),
    ...(own.voiceApp && { voiceApp: own.voiceApp }),
    ...(terminal && {
      async terminal({ id, folder, worktree, session, choices }) {
        const program = programOf(command, folder)
        if (!program) return undefined
        const given = own.given ? await own.given(folder).catch(() => undefined) : { env: {} }
        if (!given) return undefined
        const temp = own.temps && join(own.temps, id)
        if (temp) mkdirSync(temp, { recursive: true })
        const run = terminal({ program, session, id, folder, worktree, given: given.env, choices })
        return { program: run.program, args: run.args, cwd: worktree, env: { ...environment(folder, temp), ...given.env, [MEMBER_VARIABLE]: id, ...run.env } }
      },
      async leaveTerminal({ id, folder }) {
        await worktrees.unlockWorktree(folder, id, () => {})
        if (own.temps) await rmdir(join(own.temps, id)).catch(() => {})
      },
    } satisfies Partial<Adapter>),
    async refusal(input) {
      const { folder, name, repository } = input
      const commandRefusal = async () => (own.commandRefusal ? await own.commandRefusal(folder, input) : programOf(command, folder) ? undefined : REFUSALS.program)
      return (await worktrees.checkoutRefusal(folder, repository)) ?? own.folderRefusal?.(folder) ?? (await commandRefusal()) ?? (await worktrees.nameRefusal(folder, name))
    },
    ...(prepare && { prepare: (input: Inputs) => prepare(input.folder, input) }),

    async start({ id, input, worktree, signal, alternateModel }, events) {
      const program = programOf(command, input.folder)
      if (!program) throw new StartFailed('start')
      const given = await own.given?.(input.folder)
      const temp = own.temps && join(own.temps, id)
      const release = async () => {
        await worktrees.unlockWorktree(input.folder, id, problem => events.logged('unlock', problem))
        // Only an empty one goes. Node deletes what is in a folder by its path, so a program that
        // outlived the member could swap a folder there for a link and lead the deletion outside.
        if (temp) await rmdir(temp).catch(() => {})
      }
      /** The commit its worktree was made from, once it is made. */
      let base: string | undefined
      let isPrompted = false
      try {
        const made = await worktrees.makeWorktree(input, id, signal)
        base = made.base
        const installed = await worktrees.install(input, signal)
        signal.throwIfAborted()
        if (temp) mkdirSync(temp, { recursive: true })
        const env = { ...environment(input.folder, temp), ...given?.env }
        const agent = await openAgent([program, ...command.slice(1)], { id, input, alternateModel, folder: input.folder, worktree, signal, own, processes: machine.processes, env, runs: given?.runs, release, onPrompt: () => (isPrompted = true) }, events)
        return { ...agent, said: [own.said?.(input), made.said, installed, agent.said].filter(Boolean).join(' ') }
      } catch (problem) {
        // One that could not be ended may still work there.
        if (problem instanceof StartFailed && problem.reason === 'stop') throw problem
        await release()
        // A start that a stop or the service's end cut short keeps what it made.
        if (base !== undefined) events.leftover(signal.aborted ? 'cut' : isPrompted ? 'prompted' : await worktrees.takeBack(input, base))
        throw problem
      }
    },

    // Opens the member's own session again, in its own worktree (brigade-service C25).
    async resume({ id, name, folder, worktree, session, choices, window, signal }, events) {
      const program = programOf(command, folder)
      if (!program) throw new ResumeFailed('resumeProgram')
      if (!(await worktrees.lockWorktree(folder, worktree, id))) throw new ResumeFailed('resumeLock')
      const temp = own.temps && join(own.temps, id)
      const release = async () => {
        await worktrees.unlockWorktree(folder, id, problem => events.logged('unlock', problem))
        if (temp) await rmdir(temp).catch(() => {})
      }
      try {
        // A Claude Code member runs the owner's own Claude Code again (docs/security/brigade.md, "Claude Code members").
        const given = await own.given?.(folder).catch(problem => {
          throw new ResumeFailed('resumeProgram', problem)
        })
        if (temp) mkdirSync(temp, { recursive: true })
        const env = { ...environment(folder, temp), ...given?.env }
        return await openAgent([program, ...command.slice(1)], { id, name, folder, worktree, signal, own, processes: machine.processes, env, runs: given?.runs, release, resume: session, choices, window }, events)
      } catch (problem) {
        if (!(problem instanceof StartFailed && problem.reason === 'stop')) await release()
        throw problem
      }
    },
  }
}

/** An agent's error answer. Its text is the agent's own, and goes to the service log alone. */
class AgentError extends Error {
  code: unknown
  constructor(code: unknown, text?: string) {
    super(text)
    this.code = code
  }
}

/** The agent's program ended. `code` is its exit code, or the signal that ended it. */
class AgentEnded extends Error {
  code: unknown
  constructor(code: unknown) {
    super()
    this.code = code
  }
}

type Started = {
  id: string
  /** A start's inputs. A resume has none. */
  input?: Inputs
  /** Fallback model id for trailing <effort> templates (GRIM-448). */
  alternateModel?: string
  /** For a resume, the session to open again, and the member's name, which a start has in its inputs. */
  resume?: string
  /** For a resume, the model and the effort its member started on, when they were kept (GRIM-617). */
  choices?: Choices
  /** For a resume after the owner's terminal, that window (GRIM-628). */
  window?: LeftWindow
  name?: string
  /** The owner's folder, which the worktree is of. */
  folder: string
  worktree: string
  signal: AbortSignal
  own: Own
  processes: Processes
  env: NodeJS.ProcessEnv
  /** The program its adapter runs, by name and version. */
  runs?: string
  /** Gives back what the member held, once its program has ended. */
  release(): Promise<void>
  /** Told before a start's first prompt, the one for Remote Control included. */
  onPrompt?(): void
}

async function openAgent([program, ...args]: string[], { id, input, name = input?.name, alternateModel, resume, choices, window, folder, worktree, signal, own, processes, env: passed, runs, release, onPrompt }: Started, events: Events): Promise<Running> {
  // Before the program runs, so that packages which can't be loaded leave nothing running.
  const sdk = await acpSdk()
  const env = { ...passed, [MEMBER_VARIABLE]: id }
  const child = processes.open(program, args, { cwd: worktree, env })
  const withErrors = errorsOf(child)
  const ended = new Promise<AgentEnded>(resolve => {
    child.on('error', problem => child.pid === undefined && resolve(new AgentEnded((problem as NodeJS.ErrnoException).code)))
    child.on('exit', (code, by) => {
      isExiting = true
      processes.endGroup(child.pid as number)
      resolve(new AgentEnded(code ?? by))
    })
  })
  const toolOf = ownToolRule(own.allowsCodeTools)

  /** Set once the service ends it, so that its end is no news. */
  let isStopped = false
  let isIdle = false
  let isOpen = false
  /** A prompt of the service's is open. */
  let isPrompted = false
  /** How many are open: more than one only while a prompt steers the turn. The turn ends with the last (ADR 0047). */
  let openPrompts = 0
  /** Told when a prompt is answered while another stays open, which has taken the turn over. */
  let takenOver: (() => void) | undefined
  /** A turn the agent started by itself is under way (brigade-service C93). */
  let isOwnTurn = false
  /** Whether all that its own turn did so far is compact the session's context. */
  let isCompacting = false
  /** When Claude Code last said that its session is idle, with no sign of work since. */
  let idleWordAt: number | undefined
  /** Its program has ended, and what it wrote last may still be read. */
  let isExiting = false
  /** The adapter said that it started Remote Control. */
  let isRemoteOn = false

  const agent = talk(sdk, child, ended, events, own.maxLine ?? MAX_LINE, (kind, fields) => {
    if (own.namesMode && kind === 'current_mode_update' && typeof fields.currentModeId === 'string') events.bypass(fields.currentModeId === BYPASS)
    // Claude Code gives the whole set at each change, so no missed end leaves the member waiting (brigade-service C199).
    if (kind === BACKGROUND_TASKS) return events.background(list(fields.tasks).some(task => object(task).ambient !== true))
    if (own.leavesRuns) followRun(kind, fields)
    if (kind === SESSION_STATE) idleWordAt = fields.state === 'idle' ? Date.now() : undefined
    else if (SIGNS_OF_WORK.has(kind)) idleWordAt = undefined
    // A stop waits for the end of a turn under way, and no other begins.
    if (!own.peerTurns || !isOpen || (isStopped && !isOwnTurn) || isPrompted || agent.isReplaying) return
    const endOwnTurn = () => {
      isOwnTurn = false
      isIdle = true
      agent.clearNow()
      // One that is being stopped takes nothing more.
      if (!isStopped) events.state('idle')
      toIdle()
    }
    // Claude Code says itself that its session is idle, as the plugin's own idle check reads it. What the adapter runs
    // unasked, such as the compaction of a session long idle, ends with that alone (GRIM-452).
    if (kind === SESSION_STATE) {
      if (isOwnTurn && fields.state === 'idle') endOwnTurn()
      return
    }
    // Its first update that is not a setting or usage starts the turn, a thought or a plan included (brigade-service C93).
    if (!SETTING.has(kind) && !QUIET.has(kind)) {
      // A compaction is the adapter's doing. What the member does after it in the same turn is its own.
      const isCompaction = object(object(fields._meta).claudeCode).toolName === 'compact'
      if (isOwnTurn && (isStopped || isCompaction || !isCompacting)) return
      isCompacting = isCompaction
      isOwnTurn = true
      isIdle = false
      events.state('working', isCompaction)
    } else if (kind === 'usage_update' && isOwnTurn && typeof fields.cost === 'object' && fields.cost !== null) {
      // Claude Code ends such a turn at its result, whose usage alone carries the cost (R2, P3): one of the turn's middle has none.
      endOwnTurn()
    }
  }, () => processes.killTree(child.pid as number), toolOf)

  /** The commands of its own that have not ended, by their calls. One still there once the turn is over runs in the background. */
  const openRuns = new Set<unknown>()
  function followRun(kind: unknown, { toolCallId, kind: does, status, rawInput }: Message): void {
    // A call to another tool is `execute` too, but has no command line, and its end may never come once its turn is cut off.
    if (kind === 'tool_call' && does === 'execute' && typeof object(rawInput).command === 'string' && !hasFinished(status)) openRuns.add(toolCallId)
    else if (!(kind === 'tool_call_update' && hasFinished(status) && openRuns.delete(toolCallId))) return
    events.background(openRuns.size > 0)
  }

  async function stop(why?: StopWhy): Promise<void> {
    isStopped = true
    if (child.pid !== undefined && !(await endsWithin(0))) {
      if (own.closesSession && agent.session) await close(agent.session)
      else if (agent.session) {
        if (why === 'lead' && isRemoteOn) {
          // The adapter refuses it while Claude works.
          await endTurn(agent.session)
          await remoteControlOff(agent, events)
        }
        // The SDK writes in turn: the cancel goes out before the input ends.
        await agent.notify('session/cancel', { sessionId: agent.session })
      }
      child.stdin.end()
      if (!(await endsWithin(END_MS))) {
        events.logged('killed', new Error('it did not exit once its input was closed'))
        await processes.killTree(child.pid)
        if (!(await endsWithin(END_MS))) throw new AgentEnded('STILL_RUNS')
      }
    }
    // The owner's terminal takes the session over, and with it the worktree's lock and the temp folder.
    if (why !== 'terminal') await release()
  }
  // An agent that still runs keeps this process open, so the limit comes all the same.
  const endsWithin = (ms: number) => Promise.race([ended.then(() => true), sleep(ms, false, { ref: false })])
  /** Cancels the turn under way, when there is one, and waits a limited time for its end. */
  async function endTurn(sessionId: string): Promise<void> {
    if (!isPrompted && !isOwnTurn) return
    const over = turnOver()
    void agent.notify('session/cancel', { sessionId })
    agent.cancelAsks(over)
    await over
  }
  /** Ends the turn, and closes the session, each for a limited time. */
  async function close(sessionId: string): Promise<void> {
    await endTurn(sessionId)
    const answered = agent.ask('session/close', { sessionId }).catch(() => {})
    await Promise.race([answered, ended, sleep(CLOSE_MS, undefined, { ref: false })])
  }
  /** A turn of the voice room passes '' here: its text already begins with its own first line. */
  const underLine = (message: string, firstLine: string) => (firstLine === '' ? message : `${firstLine}\n\n${message}`)
  const send = async (message: string, firstLine: string = FIRST_LINES.lead) => prompt(underLine(message, firstLine))

  /** Whether `initialize` offered `_session/steering` (ADR 0047), from an agent whose steer cancels no tool call (ADR 0084). */
  let steers = false
  /** Whether the agent takes a second prompt into the turn under way instead (ADR 0047). */
  let steersByPrompt = false
  const isInTurn = () => isOpen && !isStopped && (isPrompted || isOwnTurn)
  /** Puts a message into the turn under way: `injected`, `idle` when no turn was under way to take it, or `none` when the agent takes none. */
  async function steer(message: string, firstLine: string = FIRST_LINES.lead): Promise<Steered> {
    if (!steers && !steersByPrompt) return 'none'
    if (!isInTurn()) return 'idle'
    if (!steers) return steerByPrompt(underLine(message, firstLine))
    const asked = agent.ask(STEER, { sessionId: agent.session, prompt: [{ type: 'text', text: underLine(message, firstLine) }], _meta: { steering: { idleBehavior: 'promptRequired' } } }).catch(problem => {
      if (mayHaveIt(problem)) return { outcome: 'injected' }
      throw problem
    })
    // An agent that never answers holds no message back: the message waits for the next idle.
    const answer = await Promise.race([asked, sleep(STEER_MS, undefined, { ref: false })])
    return object(answer).outcome === 'injected' ? 'injected' : 'idle'
  }
  /**
   * Antigravity answers the prompt before it at once and works on under the new one. It refuses the new one while a
   * permission request waits. With neither in time, it has the message all the same, so a second send would repeat it.
   */
  function steerByPrompt(text: string): Promise<Steered> {
    const taken = new Promise<Steered>(done => (takenOver = () => done('injected')))
    const answered = openPrompt(text).then(isTaken => (isTaken ? 'injected' : 'idle'))
    return Promise.race([taken, answered, sleep(STEER_MS, 'injected' as const, { ref: false })])
  }
  /** What the harness is known to be doing, for the service's monitor (brigade-service C105). */
  function status(): HarnessStatus {
    if (!isOpen || isStopped || isExiting) return 'unknown'
    if (!isPrompted && !isOwnTurn) return isIdle ? 'idle' : 'unknown'
    return idleWordAt !== undefined && Date.now() - idleWordAt >= SUSPECT_MS ? 'suspected-idle' : 'working'
  }
  /** Resolved each time the member goes idle: what a cancel waits for. */
  let idled: (() => void)[] = []
  /** Settles once the turn under way has ended, or after `CANCEL_MS`. */
  const turnOver = () => Promise.race([new Promise<void>(done => idled.push(done)), ended, sleep(CANCEL_MS, undefined, { ref: false })])
  agent.turnOver = () => (isPrompted || isOwnTurn ? turnOver() : undefined)
  const toIdle = () => {
    const waiting = idled
    idled = []
    for (const done of waiting) done()
  }
  /** Ends the turn under way and keeps the session: settles once the member is idle, or after `CANCEL_MS`. */
  async function cancel(): Promise<void> {
    if (!agent.session) return
    // Its turn may have ended behind a request, which then is all that it waits on.
    if (!isInTurn()) return agent.cancelAsks()
    const over = turnOver()
    void agent.notify('session/cancel', { sessionId: agent.session })
    agent.cancelAsks(over)
    agent.clearNow()
    await over
  }

  // Told before the agent has opened, so that a service that crashes meanwhile
  // leaves a record of what it ran.
  let running: Running = { send, stop, steer, cancel, status }
  const told = (async () => {
    const facts = child.pid === undefined ? 'none' : await processes.runningAs(child.pid)
    if (typeof facts === 'object') running = { child: facts, send, stop, steer, cancel, status }
    if (!isStopped) events.runs(running)
  })()

  // A turn lasts until the agent answers the prompt, and the ones that steered it.
  function prompt(text: string): void {
    isIdle = false
    isPrompted = true
    isOwnTurn = false
    idleWordAt = undefined
    agent.newParagraph()
    void openPrompt(text)
  }

  /** Whether a message may have reached a program that ended by itself before it answered: nobody knows, so it counts as taken, and its sender hears of it with the turn (brigade-service C192). */
  const mayHaveIt = (problem: unknown) => !isStopped && problem instanceof AgentEnded

  /** Sends a prompt, and answers whether the agent took it, or may have, once what that means for the turn is told. */
  function openPrompt(text: string): Promise<boolean> {
    openPrompts++
    return agent.ask('session/prompt', { sessionId: agent.session, prompt: [{ type: 'text', text }] }).then(
      ({ usage }) => {
        agent.capture?.end?.()
        const { totalTokens, cachedReadTokens } = object(usage)
        const total = tokenCount(totalTokens)
        const cached = cachedReadTokens === undefined ? 0 : tokenCount(cachedReadTokens)
        if (total !== undefined && cached !== undefined && cached <= total) events.burned(total - cached, undefined, 'turn')
        if (--openPrompts > 0) {
          takenOver?.()
          return true
        }
        isPrompted = false
        isIdle = true
        agent.clearNow()
        // One that is being stopped takes nothing more.
        if (!isStopped) events.state('idle')
        toIdle()
        return true
      },
      async problem => {
        agent.capture?.end?.()
        // A refused steer leaves the turn as it was, under the prompt still open.
        if (--openPrompts > 0 && problem instanceof AgentError) {
          events.logged('steer', problem)
          return false
        }
        isPrompted = false
        agent.clearNow()
        toIdle()
        // When the program itself ended, that is the news, below.
        if (isStopped || problem instanceof AgentEnded) return mayHaveIt(problem)
        await stop().then(() => events.failed('turn', withErrors(problem)), still => events.failed('stop', withErrors(still)))
        return false
      },
    )
  }

  void ended.then(async how => {
    if (isStopped || !isOpen) return
    await release()
    // The answer to the last prompt may still be on its way through the pipe.
    await agent.drained
    agent.clearNow()
    if (how.code === 0 && isIdle) events.state('done')
    else events.failed('ended', withErrors(how))
  })

  let said = NOT_PASSED
  /** What a resume says of the model and the effort, and whether they are not those of its start. */
  let restored: Restored = {}
  let modes: unknown
  try {
    await within(own.openMs ?? OPEN_MS, signal, async () => {
      const { protocolVersion, agentInfo, agentCapabilities: capabilities, _meta: offers } = await agent.ask('initialize', {
        protocolVersion: PROTOCOL,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false, ...(own.notices ? { session: { notices: {} } } : {}) },
        clientInfo: { name: SERVER_NAME, version: VERSION },
      })
      if (protocolVersion !== PROTOCOL) throw new AgentError('PROTOCOL')
      steers = object(object(offers).steering).supported === true && !steerCancels(agentInfo)
      const { version } = object(agentInfo)
      steersByPrompt = own.promptSteersFrom !== undefined && (version === own.promptSteersFrom || isNewer(version, own.promptSteersFrom))
      const brigade = { name: BRIGADE, command: process.execPath, args: [MAIN, `--member=${id}`], env: [] }
      // A resume gets the same `_meta` as a start: it is a new process of the adapter's, with its options (docs/security/brigade.md, "Claude Code members").
      const meta = own.sessionMeta?.(folder, worktree)
      const writes = own.writesGit && object(object(capabilities).sessionCapabilities).additionalDirectories !== undefined ? gitFolders(worktree) : []
      const place = { cwd: worktree, mcpServers: [brigade], ...(meta ? { _meta: meta } : {}), ...(writes.length > 0 ? { additionalDirectories: writes } : {}) }
      if (resume !== undefined) {
        const { modes: offered, configOptions } = await reopen(agent, capabilities, resume, place)
        modes = offered
        const pick = window && choices && (await ownersPick(agent, configOptions, choices, own.lastTurn, window, events))
        // A harness opens the session on settings of its own choice, so those of the start are set again (brigade-service C171).
        restored = await restoreChoices(agent, configOptions, choices, events, pick)
      } else {
        const { sessionId, modes: offered, configOptions } = await agent.ask('session/new', place)
        if (typeof sessionId !== 'string') throw new AgentError('NO_SESSION')
        agent.session = sessionId
        // Kept for every ACP member: it is what a resume opens again, and a Codex chat the owner can open (brigade-service C25).
        events.session(sessionId)
        said = await setChoices(agent, configOptions, input as Inputs, events, alternateModel)
        modes = offered
      }
      const offered = list(object(modes).availableModes)
      // A resume's answer may leave its modes out: then the mode is asked for all the same (brigade-service C25).
      const isOffered = offered.some(one => object(one).id === own.mode) || (resume !== undefined && offered.length === 0)
      const isTaken = own.mode !== undefined && isOffered && (await takesMode(agent, own.mode))
      // Any other one that does not take its mode works on in the mode it has.
      if (own.needsMode && !isTaken) throw new StartFailed('mode')
      if (own.namesMode) said = `${said} ${runsSentence(runs, agentInfo)} ${modeSentence(object(modes).currentModeId, events)}`
    })
    // A resumed one says nothing until its lead sends it a message, so it waits for no connector.
    if (own.pauseMs && !resume) await Promise.race([sleep(own.pauseMs, undefined, { signal, ref: false }), ended])
    await told
    signal.throwIfAborted()
    // A resume runs a new program, so it starts Remote Control again.
    let remoteSaid: string | undefined
    if (own.remoteMs !== undefined && name !== undefined) {
      onPrompt?.()
      const isOn = await remoteControl(agent, name, own.remoteMs, signal, { ...events, remote: isOn => ((isRemoteOn = isOn), events.remote(isOn)) })
      remoteSaid = isOn ? 'Remote Control started.' : 'Remote Control did not start.'
      said = `${said} ${remoteSaid}`
      signal.throwIfAborted()
    }
    if (await endsWithin(0)) throw await agent.drained.then(() => ended)
    isOpen = true
    if (resume !== undefined) {
      isIdle = true
      events.state('idle')
      return { ...running, said: [restored.said, remoteSaid].filter(Boolean).join(' '), ...(restored.isNews ? { offStart: restored.said } : {}) }
    }
    events.state('working')
    onPrompt?.()
    const line = startPrompt(input as Inputs)
    prompt(own.promptSuffix ? `${line} ${own.promptSuffix}` : line)
    return { ...running, said }
  } catch (problem) {
    await stop().catch(async () => {
      await told
      events.runs(running)
      throw withErrors(new StartFailed('stop'))
    })
    if (resume !== undefined) throw withErrors(resumeFailure(problem, signal))
    throw withErrors(problem instanceof AgentError && problem.code === NOT_SIGNED_IN ? new StartFailed('signIn') : problem)
  }
}

/**
 * Opens a session again (brigade-service C25): `session/resume` where the agent offers it, which sends no history back,
 * else `session/load`, whose replay of the conversation is dropped until it answers. Answers what the agent said of it: its modes, and the settings it opened on.
 */
async function reopen(agent: Agent, capabilities: unknown, sessionId: string, place: { cwd: string; mcpServers: object[]; _meta?: object; additionalDirectories?: string[] }): Promise<{ modes?: unknown; configOptions?: unknown }> {
  const offers = object(capabilities)
  const method = object(offers.sessionCapabilities).resume !== undefined ? 'session/resume' : offers.loadSession === true ? 'session/load' : undefined
  if (!method) throw new ResumeFailed('resumeNone')
  agent.session = sessionId
  agent.isLoading = true
  try {
    return await agent.ask(method, { sessionId, ...place })
  } finally {
    agent.isLoading = false
  }
}

/** Why a resume failed, as the lead is told it. Its error's own text goes to the service log alone. */
function resumeFailure(problem: unknown, signal: AbortSignal): unknown {
  if (problem instanceof ResumeFailed || (problem instanceof StartFailed && problem.reason === 'mode')) return problem
  if (problem instanceof AgentError) return new ResumeFailed('resumeRefused', problem)
  // `within` gives up with the timeout's reason; the caller's own signal is a stop.
  if (!signal.aborted && problem instanceof DOMException && problem.name === 'TimeoutError') return new ResumeFailed('resumeTimedOut', problem)
  return problem
}

/** Whether the agent answered that it took the mode. */
function takesMode(agent: Agent, modeId: string): Promise<boolean> {
  const taken = agent.ask('session/set_mode', { sessionId: agent.session, modeId }).then(() => true, () => false)
  return Promise.race([taken, sleep(MODE_MS, false, { ref: false })])
}

/** An id or a version an agent gives, when it is a plain word: anything else is not shown. */
const PLAIN = /^[A-Za-z0-9][\w.+-]{0,39}$/
const plain = (value: unknown): string | undefined => (typeof value === 'string' && PLAIN.test(value) ? value : undefined)

/** Whether a steer of this agent would cancel the tool calls under way: an older Claude Code adapter's, or one whose version can't be read (ADR 0084). */
function steerCancels(agentInfo: unknown): boolean {
  const { name, version } = object(agentInfo)
  return name === CLAUDE_ADAPTER && version !== STEERS_SAFELY && !isNewer(version, STEERS_SAFELY)
}

/** What runs the member, for the start's answer: the program the adapter runs, and the adapter's own version (brigade-service C16). */
function runsSentence(runs: string | undefined, agentInfo: unknown): string {
  const version = plain(object(agentInfo).version)
  return `${runs ?? 'Its agent'} runs it, through ${version ? `adapter ${version}` : 'an adapter that named no version'}.`
}

/** The mode the session reports as current, and when that one asks nobody, that no request will reach the lead (docs/security/brigade.md, "Claude Code members"). */
function modeSentence(current: unknown, events: Events): string {
  const mode = plain(current)
  // A start's or a resume's answer that names no mode leaves what is known of Bypass as it was.
  if (mode) events.bypass(mode === BYPASS)
  if (!mode) return 'It named no mode.'
  return `Its mode is ${mode}.${mode === BYPASS ? ' No permission request of it reaches you: that mode skips them all.' : ''}`
}

/** The fixed first line of the adapter's own answer to `/remote-control`. */
const REMOTE_ON = 'Remote Control is active.'

/** Whether the first `https://` address after that line, as a whole word, is on claude.ai itself. */
function isRemoteAddress(text: string): boolean {
  const [address] = /(?<=\s)https:\/\/\S+/.exec(text.slice(REMOTE_ON.length)) ?? []
  if (!address) return false
  try {
    const { protocol, hostname } = new URL(address)
    return protocol === 'https:' && hostname === 'claude.ai'
  } catch {
    return false
  }
}

/**
 * Sends `/remote-control <name>` and says whether the adapter itself started Remote Control within `ms`
 * (docs/security/brigade.md, "Claude Code members"). The turn's updates are held until its own answer, however late it comes: the adapter's answer is
 * then kept nowhere, and a turn of anything else, such as a repository's own command of that name, is the
 * member's, and its updates count as they would have. A late answer of the adapter's changes what `status` says,
 * not the start's answer. An error's text goes to the service log alone.
 */
async function remoteControl(agent: Agent, name: string, ms: number, signal: AbortSignal, events: Events): Promise<boolean> {
  const capture: Capture = { text: '', isOther: false, held: [] }
  agent.capture = capture
  const prompt = { sessionId: agent.session, prompt: [{ type: 'text', text: `/remote-control ${name}` }] }
  const answered = agent.ask('session/prompt', prompt).then(
    () => true,
    problem => {
      if (problem instanceof AgentError) events.logged('remote control', problem)
      return false
    },
  )
  /** Whether the adapter started it, once that is known: the first call decides, and a later one answers the same. */
  let isOn: boolean | undefined
  const finish = (isAnswered: boolean) => {
    if (isOn !== undefined) return isOn
    if (agent.capture === capture) agent.capture = undefined
    isOn = isAnswered && !capture.isOther && capture.text.startsWith(REMOTE_ON) && isRemoteAddress(capture.text)
    // Its turn has ended, so what it held begins none: a resumed member is idle by then.
    agent.isReplaying = true
    try {
      if (!isOn) for (const apply of capture.held) apply()
    } finally {
      agent.isReplaying = false
    }
    events.remote(isOn)
    return isOn
  }
  // Its turn ends at its own answer: the SDK reads the agent's next message only after this prompt's answer has run `finish`.
  // An agent that answers a later prompt first runs its turns side by side, so what was held may be that prompt's.
  capture.end = () => void finish(false)
  const settled = answered.then(finish)
  return Promise.race([settled, sleep(ms, false, { signal, ref: false }).catch(() => false)])
}

/** The fixed first words of the adapter's own answer to `/remote-control off`. */
const REMOTE_OFF = 'Remote Control is off.'

/**
 * Sends `/remote-control off`, which takes the session off the owner's Remote Control list; without it the entry stays there
 * as offline (GRIM-669). It never rejects: with an error, another answer or none in `REMOTE_OFF_MS`, the service log says so.
 * After no answer in time the capture stays, so one that comes before the program ends is not told as the member's own.
 */
async function remoteControlOff(agent: Agent, events: Events): Promise<void> {
  const capture: Capture = { text: '', isOther: false, held: [] }
  agent.capture = capture
  const answered = agent.ask('session/prompt', { sessionId: agent.session, prompt: [{ type: 'text', text: '/remote-control off' }] }).then(
    () => (capture.text.startsWith(REMOTE_OFF) ? undefined : new AgentError('REMOTE_STAYS', 'the adapter did not say that it is off')),
    problem => problem,
  )
  const late = new AgentError('REMOTE_STAYS', 'no answer in time')
  const problem = await Promise.race([answered, sleep(REMOTE_OFF_MS, late, { ref: false })])
  if (problem !== undefined) events.logged('remote control off', problem)
  if (problem === late) return
  agent.capture = undefined
  if (problem === undefined) return
  for (const apply of capture.held) apply()
}

/** Runs `work`, and gives up on it when the time is up or the signal comes. */
async function within(ms: number, signal: AbortSignal, work: () => Promise<void>): Promise<void> {
  signal.throwIfAborted()
  // The limit is a sleep of the timers module, as the pause is, so that a test can end it once the agent has been asked.
  const done = new AbortController()
  const givenUp = sleep(ms, undefined, { signal: AbortSignal.any([signal, done.signal]), ref: false }).then(
    () => Promise.reject(new DOMException('The operation was aborted due to timeout', 'TimeoutError')),
    () => Promise.reject(signal.reason),
  )
  givenUp.catch(() => {})
  try {
    await Promise.race([work(), givenUp])
  } finally {
    done.abort()
  }
}

// --- the model and the effort ---

type Choice = { id: unknown; current: unknown; values: string[] }

const currentOf = (options: unknown, category: 'model' | 'thought_level'): string | undefined => {
  const choice = choiceIn(options, category)
  return typeof choice?.current === 'string' && choice.values.includes(choice.current) ? choice.current : undefined
}

/** Reports only selections that the adapter identifies as current. After a resume it adds what the member started on where that differs, or that it was not kept. */
function showChoices(options: unknown, events: Events, start?: Agent['start']): void {
  const [model, effort] = [currentOf(options, 'model'), currentOf(options, 'thought_level')]
  const off = start === 'not kept' ? [] : [start?.model !== model && start?.model, start?.effort !== effort && start?.effort].filter(Boolean)
  const note = start === 'not kept' ? `${STARTED_ON}: not kept)` : off.length > 0 ? `${STARTED_ON} ${off.join(' and ')})` : ''
  events.settings([[model, effort].filter(Boolean).join(', '), note].filter(Boolean).join(' '))
}

/** What an agent lets its client choose, by its list of settings: only the values a start can ask for, and no choice where it has none of those. */
function choiceIn(configOptions: unknown, category: 'model' | 'thought_level'): Choice | undefined {
  const option = list(configOptions).map(object).find(option => option.type === 'select' && (option.category ?? option.id) === category)
  const given = list(option?.options).map(object).flatMap(entry => (Array.isArray(entry.options) ? entry.options.map(object) : [entry])).map(entry => entry.value)
  const values = category === 'model' ? given.filter(value => typeof value === 'string' && MODEL.test(value)) : EFFORTS.filter(effort => given.includes(effort))
  return option && values.length > 0 ? { id: option.id, current: option.currentValue, values: values as string[] } : undefined
}

/** Sets the model and then the effort, where the agent offers them, and answers what the start says of it. */
async function setChoices(agent: Agent, configOptions: unknown, { model, effort }: Inputs, events: Events, alternateModel?: string): Promise<string> {
  let options = configOptions
  const set = async (choice: Choice, value: string) => {
    options = await setChoice(agent, choice, value).catch(problem => {
      throw problem instanceof AgentError ? new StartFailed('unset') : problem
    })
  }
  const confirm = (category: 'model' | 'thought_level', value: string) => {
    if (choiceIn(options, category)?.current !== value) throw new StartFailed('unset')
  }

  let chosenModel = model
  const models = choiceIn(options, 'model')
  if (models) {
    const picked = models.values.includes(model) ? model : (alternateModel !== undefined && models.values.includes(alternateModel) ? alternateModel : undefined)
    if (picked === undefined) {
      const shown = models.values.slice(0, SHOWN_MODELS).join(', ')
      const rest = models.values.length - SHOWN_MODELS
      throw new StartFailed('model', `It offers: ${shown}${rest > 0 ? `, and ${rest} more` : ''}.`)
    }
    chosenModel = picked
    await set(models, chosenModel)
    confirm('model', chosenModel)
  }
  // The efforts are those of the model that was just set.
  const efforts = choiceIn(options, 'thought_level')
  if (efforts) {
    if (!efforts.values.includes(effort)) throw new StartFailed('effort', `It offers: ${efforts.values.join(', ')}.`)
    await set(efforts, effort)
    if (models) confirm('model', chosenModel)
    confirm('thought_level', effort)
  }

  events.choices({ ...(models ? { model: chosenModel } : {}), ...(efforts ? { effort } : {}) })
  showChoices(options, events)
  if (models && efforts) return `Model ${chosenModel} and effort ${effort} are set.`
  if (models) return `Model ${chosenModel} is set. Effort was not passed: this harness offers none for it.`
  if (efforts) return `Effort ${effort} is set. Model was not passed: this harness takes its own.`
  return NOT_PASSED
}

/** Asks for one setting, and answers the agent's settings after it, or undefined when it gave none in time. */
async function setChoice(agent: Agent, { id }: Choice, value: string): Promise<unknown> {
  const answer = agent.ask('session/set_config_option', { sessionId: agent.session, configId: id, value })
  return (await Promise.race([answer, sleep(SET_MS, undefined, { ref: false })]))?.configOptions
}

/** `isNews`: the member is not on what it started on, or that is not known. */
type Restored = { said?: string; isNews?: true }

/** The flags of Claude Code and Antigravity that open a session on a member's model and effort. */
const modelFlags = ({ model, effort }: Choices = {}): string[] => [...(model ? ['--model', model] : []), ...(effort ? ['--effort', effort] : [])]

/**
 * The model and the effort that the owner picked in the member's terminal, in the adapter's own words, or undefined when
 * there is no pick (GRIM-628). A session file is no more than a hint: the adapter is asked for what it names, and only what
 * the adapter offered, and then says is set, is a pick. A member on `default` counts the model that stands for as picked.
 */
async function ownersPick(agent: Agent, configOptions: unknown, start: Choices, lastTurn: Own['lastTurn'], window: LeftWindow, events: Events): Promise<Choices | undefined> {
  const current = { model: currentOf(configOptions, 'model'), effort: currentOf(configOptions, 'thought_level') }
  // A file on a disk that stalls holds no resume up.
  const turn = await Promise.race([lastTurn?.(agent.session as string, window, current), sleep(SET_MS, undefined, { ref: false })])
  if (!turn) return undefined
  let options = configOptions
  /** Sets it, and answers the adapter's own word for it. No answer in time is no pick. */
  const taken = async (category: 'model' | 'thought_level', value: string | undefined): Promise<string | undefined> => {
    const choice = choiceIn(options, category)
    if (!choice || value === undefined) return undefined
    const answer = await setChoice(agent, choice, value)
    if (answer === undefined) return undefined
    options = answer
    const now = currentOf(answer, category)
    // Claude Code's adapter adds a model that it does not know to its list, and answers that it is set.
    return now !== undefined && choice.values.includes(now) && (now === value || !choice.values.includes(value)) ? now : undefined
  }
  try {
    const model = await taken('model', turn.model)
    if (turn.model !== undefined && model === undefined) return undefined
    const offered = choiceIn(options, 'thought_level')?.values ?? []
    const effort = await taken('thought_level', [turn.effort, start.effort].find(value => value !== undefined && offered.includes(value)))
    const pick = { ...(model ? { model } : {}), ...(effort ? { effort } : {}) }
    const isOther = (model !== undefined && model !== start.model) || (effort !== undefined && effort !== start.effort)
    return isOther ? pick : undefined
  } catch (problem) {
    if (!(problem instanceof AgentError)) throw problem
    // Without the adapter's own words, which may repeat what the file named.
    events.logged('choices', new AgentError(problem.code, 'a pick from the terminal was refused'))
    return undefined
  }
}

/**
 * Sets the model and then the effort that a resumed member started on, where its harness still offers them. One that is
 * not taken fails no resume: the answer and the card name it, and the member works on what its harness has (GRIM-617).
 * The owner's `pick` is set in its place, and kept for the next resume (GRIM-628).
 */
async function restoreChoices(agent: Agent, configOptions: unknown, choices: Choices | undefined, events: Events, pick?: Choices): Promise<Restored> {
  let options = configOptions
  if (!choices) {
    const isOffered = choiceIn(options, 'model') !== undefined || choiceIn(options, 'thought_level') !== undefined
    agent.start = isOffered ? 'not kept' : undefined
    showChoices(options, events, agent.start)
    return isOffered ? { said: CHOICES_SAY.notKept, isNews: true } : {}
  }
  const { model, effort } = pick ?? choices
  // The model first: the efforts are those of the model that is set.
  for (const [category, value] of [['model', model], ['thought_level', effort]] as const) {
    const choice = choiceIn(options, category)
    if (value === undefined || !choice?.values.includes(value)) continue
    try {
      options = (await setChoice(agent, choice, value)) ?? options
    } catch (problem) {
      if (!(problem instanceof AgentError)) throw problem
      events.logged('choices', problem)
    }
  }
  agent.start = choices
  showChoices(options, events, choices)
  const isModelSet = currentOf(options, 'model') === model
  const isEffortSet = currentOf(options, 'thought_level') === effort
  const named = (hasModel: boolean, hasEffort: boolean) => [hasModel && model && `model ${model}`, hasEffort && effort && `effort ${effort}`].filter(Boolean).join(' and ')
  const off = named(!isModelSet, !isEffortSet)
  if (off) return { said: CHOICES_SAY.notTaken(off), isNews: true }
  const all = named(true, true)
  if (pick) {
    events.choices(pick)
    return { said: CHOICES_SAY.picked(all), isNews: true }
  }
  return all ? { said: CHOICES_SAY.set(all[0].toUpperCase() + all.slice(1), !(model && effort)) } : {}
}

// --- the messages ---

type Agent = {
  session?: string
  /** Of a resumed session, what its member started on, or that this was not kept: its card names what differs (GRIM-617). */
  start?: Choices | 'not kept'
  /** Set while a session is being opened again: what the agent replays of it is not news (brigade-service C25). */
  isLoading?: boolean
  /** Sends a request. It rejects with an `AgentError` for the agent's error answer, and with `AgentEnded` once the program has ended. */
  ask(method: string, params: object): Promise<Message>
  /** Sends a notification, and settles once it is written, or could not be. */
  notify(method: string, params: object): Promise<void>
  /** What the agent writes next is a message of its own. */
  newParagraph(): void
  /**
   * Answers each permission request still open as cancelled, as ACP's cancel asks of a client, and withdraws it from the
   * lead (brigade-service C22). Until `over` settles, a new one is answered so too: the agent may have sent it before it read the cancel.
   */
  cancelAsks(over?: Promise<unknown>): void
  /** Settles once the turn under way has ended, or after a limited time. Undefined while there is none. */
  turnOver?(): Promise<unknown> | undefined
  /** Clears the session's live activity tracking and tells the service (GRIM-585). */
  clearNow(): void
  /** Settles once everything the agent wrote has been read. */
  drained: Promise<unknown>
  /** Set while updates held from a turn that has ended are told. */
  isReplaying?: boolean
  /** While it is set, the session's own updates are held here, and not told. */
  capture?: Capture
}

/** A turn's updates, held until it is known whose turn it was: its text, whether it had a tool call or usage, and each update's effect. */
type Capture = { text: string; isOther: boolean; held: (() => void)[]; end?: () => void }

/** The updates that change the session's mode or settings, which a capture does not hold. */
const SETTING = new Set<unknown>(['current_mode_update', 'config_option_update'])
/** The other updates that begin no turn: its usage, the end of a call that an earlier turn began, and what the session offers or is called. */
const QUIET = new Set<unknown>(['usage_update', 'tool_call_update', 'available_commands_update', 'session_info_update'])

/** Claude Code's own word for whether its session works or is idle, which its adapter passes on when the session asks for it (brigade-service C93). */
const SESSION_STATE = 'session_state_changed'
/** Its whole set of live background tasks, at each change of it. An `ambient` one is no work of the member's. */
const BACKGROUND_TASKS = 'background_tasks_changed'

/** The updates that show an agent at work: its text, its thoughts, its plan and its tool calls (brigade-service C106). */
const SIGNS_OF_WORK = new Set<unknown>(['agent_message_chunk', 'agent_thought_chunk', 'plan', 'tool_call', 'tool_call_update'])
/** How long Claude Code's word that it is idle stands inside an open prompt, with no sign of work after it, before the monitor suspects it. */
const SUSPECT_MS = 2 * 60 * 1000

const isCallKind = (kind: unknown) => kind === 'tool_call' || kind === 'tool_call_update'
const hasFinished = (status: unknown) => status === 'completed' || status === 'failed'

/** What the session's own updates are, as they come, for the member's state: the kind of each and its fields. */
type Heard = (kind: unknown, fields: Message) => void

const object = (value: unknown): Message => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Message) : {})
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const numberOf = (value: unknown): number | undefined => (Number.isInteger(value) ? (value as number) : undefined)
const tokenCount = (value: unknown): number | undefined => (Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : undefined)
const words = (value: unknown): string => (typeof value === 'string' ? value : '')

/** The service's own tool that a permission request is surely for (`Own.allowsCodeTools`), or undefined. */
type OwnToolRule = (given: Message) => string | undefined

function ownToolRule(kind: Own['allowsCodeTools']): OwnToolRule {
  const after = (name: unknown, start: string) => (typeof name === 'string' && name.startsWith(start) ? name.slice(start.length) : undefined)
  if (kind === 'claudeCode') {
    return given => {
      const { toolName, mcpServer } = object(object(object(given)._meta).claudeCode)
      const server = object(mcpServer)
      return server.name === BRIGADE && server.source === 'dynamic' ? after(toolName, `mcp__${BRIGADE}__`) : undefined
    }
  }
  return kind ? given => after(given.name, `mcp_${BRIGADE}_`) : () => undefined
}

/** Whether a call names the voice room's tool anywhere an adapter puts a tool's name. It may be a look-alike. */
function namesVoiceRoom({ name, title, rawInput, _meta }: Message): boolean {
  const { tool, serverName, description } = object(rawInput)
  const names = [name, title, tool, object(object(_meta).claudeCode).toolName]
  return names.some(one => typeof one === 'string' && /(?:^|_|: ?|\.)voice_room$/.test(one)) || (serverName === BRIGADE && words(description).includes(VOICE_ROOM))
}

/**
 * Gap: the agent's error answer, as it gave it. An answer the SDK could not take as JSON-RPC, such as one whose code is no
 * number, comes as the SDK's own invalid request with that answer as its data: its own error is read from there.
 */
function agentError({ code, message, data }: { code: number; message: string; data?: unknown }): AgentError {
  const given = object(data)
  if (code !== -32600 || !Object.hasOwn(given, 'error')) return new AgentError(code, message)
  const { code: its, message: text } = object(given.error)
  return new AgentError(numberOf(its), words(text))
}

/** The answer to a permission request that nobody will answer now. */
const CANCELLED: RequestPermissionResponse = { outcome: { outcome: 'cancelled' } }
// The agent's own option id, as it gave it.
const selected = (optionId: unknown): RequestPermissionResponse => ({ outcome: { outcome: 'selected', optionId: optionId as string } })
/** The SDK's code for a request its sender withdrew with `$/cancel_request`. */
const REQUEST_CANCELLED = -32800

/** The deepest a message from an agent may nest. Deeper, and the agent is ended, as before the SDK. */
const MAX_DEPTH = 10000
/** Whether a value nests deeper than `max`, walked without recursion, so the walk itself takes any depth. */
function isDeeper(value: unknown, max: number): boolean {
  const open: [unknown, number][] = [[value, 0]]
  while (open.length) {
    const [next, depth] = open.pop() as [unknown, number]
    if (typeof next !== 'object' || next === null) continue
    if (depth >= max) return true
    for (const inner of Object.values(next)) if (typeof inner === 'object' && inner !== null) open.push([inner, depth + 1])
  }
  return false
}
/** The SDK's answer for a request whose handler threw. */
const INTERNAL_ERROR = -32603

/**
 * The SDK's message stream, through the one seam it takes: an agent whose message nests deeper than `MAX_DEPTH`, or
 * whose request one of the service's handlers threw on, is ended, as before the SDK. Each is told to `close`, the
 * connection's own close, and the program is ended when the connection closes while it runs.
 */
function taken(stream: Stream, close: (problem: Error) => void): Stream {
  const readable = stream.readable.pipeThrough(
    new TransformStream<AnyMessage, AnyMessage>({
      transform(message, out) {
        if (isDeeper(message, MAX_DEPTH)) close(new Error(`A message nests deeper than ${MAX_DEPTH}.`))
        else out.enqueue(message)
      },
    }),
  )
  const writes = new TransformStream<AnyMessage, AnyMessage>({
    transform(message, out) {
      out.enqueue(message)
      const { error } = object(message)
      if (object(error).code === INTERNAL_ERROR) close(new Error('A handler of the service threw.'))
    },
  })
  void writes.readable.pipeTo(stream.writable).catch(() => {})
  return { readable, writable: writes.writable }
}

/** The most Claude Code message ids one member's burn is counted against. */
const MAX_COUNTED_MESSAGES = 2000

/**
 * Counts Claude Code's own messages, subagents' among them, into the member's burn (GRIM-578).
 * An assistant message gives its input and cache writes, once an id: its output count is the one at
 * the message's start. Output comes from a turn's result, as the growth of `modelUsage`'s running
 * total, so it lands when the turn ends. A total below the last one has started again, as after a
 * restart. Keeps numbers and ids alone.
 */
function messageBurn(events: Events): (told: Message) => void {
  const counted = new Map<unknown, number>()
  let outputSoFar = 0
  return ({ type, message, timestamp, modelUsage }) => {
    if (type === 'result') {
      const models = Object.values(object(modelUsage))
      if (models.length === 0) return
      const total = models.reduce<number>((sum, one) => sum + (tokenCount(object(one).outputTokens) ?? 0), 0)
      const grown = total < outputSoFar ? total : total - outputSoFar
      outputSoFar = total
      if (grown > 0) events.burned(grown, undefined, 'stream')
      return
    }
    const { id, model, usage } = object(message)
    if (typeof id !== 'string' || model === '<synthetic>') return
    const { input_tokens, cache_creation_input_tokens } = object(usage)
    const [input, made] = [input_tokens, cache_creation_input_tokens ?? 0].map(tokenCount)
    if (input === undefined || made === undefined) return
    const fresh = input + made
    const before = counted.get(id) ?? 0
    if (fresh <= before) return
    if (!counted.has(id) && counted.size >= MAX_COUNTED_MESSAGES) counted.delete(counted.keys().next().value)
    counted.set(id, fresh)
    const at = typeof timestamp === 'string' ? Date.parse(timestamp) : Number.NaN
    events.burned(fresh - before, Number.isFinite(at) ? at : undefined, 'stream')
  }
}

function talk(sdk: AcpModule, child: ChildProcess, ended: Promise<AgentEnded>, events: Events, maxLine: number, heard: Heard, kill: () => Promise<void>, toolOf: OwnToolRule = () => undefined): Agent {
  const { stdin, stdout, stderr } = child as ChildProcess & { stdin: NodeJS.WritableStream; stdout: Readable; stderr: NodeJS.ReadableStream }
  /** The tool calls under way, by id: a permission request may name only its call and what is new in it. */
  const calls = new Map<unknown, Message>()
  /** Own-session tool calls and their start times, updated only after capture (GRIM-585). */
  const ownFields = new Map<unknown, Message>()
  const ownCalls = new Map<unknown, { label: string; startedAt: number }>()
  /** Own-session call ids finished in this turn, so late updates without a final status never reopen them. */
  const finishedOwn = new Set<unknown>()
  let phase: 'Thinking' | 'Writing' | undefined
  let phaseSince = 0
  const emitPhase = (next: 'Thinking' | 'Writing'): void => {
    if (ownCalls.size > 0) return
    if (phase === next) return
    phase = next
    phaseSince = Date.now()
    events.now?.({ label: next, since: phaseSince })
  }
  /** The permission requests not answered yet, each with what settles its answer. */
  const held = new Map<Ask, (answer: RequestPermissionResponse) => void>()
  /** Set from the moment a held request is answered until that answer is on its way: the SDK sends it some promise steps later. */
  let answering: Promise<void> | undefined
  /** Runs `write` once the answers just given are ahead of it: an agent may refuse a prompt while its request waits. */
  const behindAnswers = <T>(write: () => Promise<T>): Promise<T> => (answering ? answering.then(write) : write())
  /** The cancels under way: while there is one, no request is held. */
  let cancels = 0
  const burned = messageBurn(events)
  let isGap = false
  let hasSaid = false

  // Gap: a write to a program whose input has closed must not close the connection, which would stop the SDK reading
  // what the program wrote last. Its end is the news, not the write.
  stdin.on('error', () => {})
  const output = new WritableStream<Uint8Array>({ write: chunk => void stdin.write(chunk) })
  const input = Readable.toWeb(stdout) as ReadableStream<Uint8Array>

  const app = sdk
    .client({ name: SERVER_NAME })
    .onNotification('session/update', ({ params }) => {
      try {
        if (!agent.isLoading) update(object(params))
      } catch (problem) {
        // Gap: the SDK logs a notification handler's throw and reads on, with no hook to tell.
        connection.close(problem)
      }
    })
    // Nobody asked for what a replay would ask. A throw here is the SDK's own -32603 answer, which `taken` sees.
    .onRequest('session/request_permission', ({ params, signal }) => (agent.isLoading ? CANCELLED : permission(object(params), signal)))
    .onNotification('*', ({ method, params }) => {
      if (method !== '_claude/sdkMessage') return
      try {
        const { sessionId, message: told } = object(params)
        if (sessionId !== agent.session || agent.isLoading) return
        const { type, subtype, state, tasks } = object(told)
        if (subtype === SESSION_STATE) heard(SESSION_STATE, { state })
        else if (subtype === BACKGROUND_TASKS) heard(BACKGROUND_TASKS, { tasks })
        else if (type === 'assistant' || type === 'result') burned(object(told))
      } catch (problem) {
        connection.close(problem)
      }
    })
  const connection: ReturnType<typeof app.connect> = app.connect(taken(sdk.ndJsonStream(output, input, { maxMessageBytes: maxLine }), problem => connection.close(problem)))

  const agent: Agent = {
    ask: (method, params) =>
      behindAnswers(() => connection.agent.request(method, params)).then(object, async problem => {
        if (problem instanceof sdk.RequestError) throw agentError(problem)
        // The connection ended with the program: that is what the request is told, once all it wrote is read.
        await agent.drained
        throw await ended
      }),
    notify: (method, params) => behindAnswers(() => connection.agent.notify(method, params)).catch(() => {}),
    newParagraph: () => (isGap = hasSaid),
    cancelAsks(over) {
      if (over) {
        cancels++
        void over.finally(() => cancels--)
      }
      for (const [ask, settle] of [...held]) {
        held.delete(ask)
        settle(CANCELLED)
        events.withdrawn(ask)
      }
    },
    clearNow() {
      ownFields.clear()
      ownCalls.clear()
      finishedOwn.clear()
      phase = undefined
      phaseSince = 0
      events.now?.(undefined)
    },
    // The SDK closes the connection once it has handled every message the agent wrote. A program the agent left behind may hold its output open.
    drained: Promise.race([Promise.all([connection.closed, new Promise(resolve => stderr.on('close', resolve))]), ended.then(() => sleep(1000, undefined, { ref: false }))]),
  }

  // Gap: the SDK sees the program's end only as the end of its output, which a program it left behind may hold open.
  // What is still open once the program has ended is never answered.
  void ended.then(async how => {
    await agent.drained
    connection.close(how)
  })

  // Gap: the SDK owns the connection, not the program. It closes the connection before the agent's output ends, or
  // before its program does, only when it gave up on it, as on a line over the limit: the agent is ended then, since
  // nothing reads it any more.
  let isOver = false
  stdout.once('end', () => (isOver = true))
  void ended.then(() => (isOver = true))
  void connection.closed.then(() => {
    if (!isOver) void kill()
  })

  function update({ sessionId, update: given }: Message): void {
    const { sessionUpdate: kind, toolCallId: id, ...fields } = object(given)
    const isOwn = typeof sessionId === 'string' && sessionId === agent.session
    const isCall = isCallKind(kind)
    // Known at once, whoever's turn it is: a permission request may name only its call.
    if (isCall && hasFinished(fields.status)) calls.delete(id)
    else if (isCall) calls.set(id, { ...calls.get(id), ...fields })
    const { capture } = agent
    // A change of the session's mode or settings is no part of what the turn says, so it counts at once.
    if (isOwn && capture && !SETTING.has(kind)) {
      const { type, text } = object(fields.content)
      if (isCall || kind === 'usage_update') capture.isOther = true
      if (kind === 'agent_message_chunk' && type === 'text' && typeof text === 'string') capture.text += text
      // Told later, if at all, as it would have been now.
      capture.held.push(() => live(kind, isOwn, fields, id))
      return
    }
    live(kind, isOwn, fields, id)
  }

  /** An update of the session's, or another's, as it counts for the member: its state, then what it tells. */
  function live(kind: unknown, isOwn: boolean, fields: Message, id: unknown): void {
    if (isOwn) heard(kind, isCallKind(kind) ? { ...fields, toolCallId: id } : fields)
    // Another session's is a helper's of the agent's own, so the member works.
    if (SIGNS_OF_WORK.has(kind)) events.activity()
    if (isOwn) {
      if (kind === 'tool_call' || kind === 'tool_call_update') {
        if (fields.status === 'completed' || fields.status === 'failed') {
          finishedOwn.add(id)
          ownFields.delete(id)
          ownCalls.delete(id)
          if (ownCalls.size > 0) events.now?.(formatNow(ownCalls.values()))
          else {
            phase = 'Thinking'
            phaseSince = Date.now()
            events.now?.({ label: phase, since: phaseSince })
          }
        } else if (kind === 'tool_call_update' && finishedOwn.has(id)) {
          // Ignore late post-completion updates (e.g. PostToolUse without status) so the call stays closed.
        } else {
          if (kind === 'tool_call') finishedOwn.delete(id)
          const merged = { ...ownFields.get(id), ...fields }
          ownFields.set(id, merged)
          const existing = ownCalls.get(id)
          ownCalls.set(id, { label: toolLabel(merged), startedAt: existing?.startedAt ?? Date.now() })
          phase = undefined
          events.now?.(formatNow(ownCalls.values()))
        }
      } else if (kind === 'agent_thought_chunk') {
        emitPhase('Thinking')
      } else if (kind === 'agent_message_chunk') {
        const { type, text } = object(fields.content)
        if (type === 'text' && typeof text === 'string' && text !== '') emitPhase('Writing')
      }
    }
    tell(kind, isOwn, fields)
  }

  /** What one update tells: the context, the settings, a piece of the member's message, or that its next piece starts a new one. */
  function tell(kind: unknown, isOwn: boolean, fields: Message): void {
    if (isOwn && kind === 'usage_update') {
      const used = tokenCount(fields.used)
      const full = tokenCount(fields.size)
      if (used !== undefined && full !== undefined && full > 0) events.context(used, full)
    } else if (isOwn && kind === 'config_option_update') {
      if (Array.isArray(fields.configOptions)) showChoices(fields.configOptions, events, agent.start)
    } else if (isOwn && kind === 'agent_message_chunk') {
      const { type, text } = object(fields.content)
      if (type !== 'text' || typeof text !== 'string' || text === '') return
      const isStart = !hasSaid || isGap
      const piece = isStart ? text.replace(/^(?:[ \t]*\r?\n)+/, '') : text
      if (piece === '' || (isStart && piece.trim() === '')) return
      events.text(piece, isGap)
      isGap = false
      hasSaid = true
    } else if (kind === 'tool_call' || kind === 'tool_call_update') {
      agent.newParagraph()
    }
  }

  /** The answer that denies a request: its option to reject once, else always, else the turn is cancelled. */
  function denied(options: Message[]): RequestPermissionResponse {
    const option = ['reject_once', 'reject_always'].map(kind => options.find(option => option.kind === kind)).find(Boolean)
    if (option) return selected(option.optionId)
    if (agent.session) void agent.notify('session/cancel', { sessionId: agent.session })
    agent.cancelAsks(agent.turnOver?.())
    return CANCELLED
  }

  function permission(params: Message, signal: AbortSignal): RequestPermissionResponse | Promise<RequestPermissionResponse> {
    if (cancels > 0) return CANCELLED
    const given = object(params.toolCall)
    const call: Message = { ...calls.get(given.toolCallId), ...given }
    const { kind, title, rawInput, locations, content } = call
    const options = list(params.options).map(object)
    // brigade-service C31: a member code tool, named in the request itself, never in a call told of before, is allowed once.
    const once = options.find(option => option.kind === 'allow_once')
    const tool = toolOf(given)
    if (once && tool !== undefined && MEMBER_CODE_TOOLS.includes(tool)) return selected(once.optionId)
    // A member in the voice room speaks with no request. Any other call that names that tool is denied at once: a held
    // request keeps its input, and that has the words of the room.
    if (tool === VOICE_ROOM || namesVoiceRoom(call)) return once && tool === VOICE_ROOM && events.isInVoiceRoom?.() ? selected(once.optionId) : denied(options)
    return new Promise(done => {
      const settle = (answer: RequestPermissionResponse) => {
        answering ??= new Promise<void>(sent => setImmediate(sent)).then(() => (answering = undefined))
        done(answer)
      }
      const ask: Ask = {
        kind: words(kind) || 'other',
        title: words(title),
        input: JSON.stringify({ rawInput, locations, content }, null, 2),
        options: options.map(option => words(option.name)),
        // A deny always lands (brigade-service C26): reject once, else
        // reject always, else the turn is cancelled. An allow is once, never always.
        answer(allow) {
          // The agent cancelled it: nothing waits on an answer.
          if (!held.has(ask)) return false
          if (allow && !once) return false
          // No longer held, so that a deny which cancels the turn does not withdraw the request it answers.
          held.delete(ask)
          settle(allow ? selected(once?.optionId) : denied(options))
          return true
        },
      }
      held.set(ask, settle)
      // The agent no longer waits on it: its turn was cancelled, or it was answered elsewhere (brigade-service C27).
      // The connection's end aborts it too, and that is no withdrawal.
      signal.addEventListener(
        'abort',
        () => {
          const why = signal.reason as { code?: unknown } | undefined
          if (why?.code === REQUEST_CANCELLED && held.delete(ask)) events.withdrawn(ask)
        },
        { once: true },
      )
      events.asks(ask)
    })
  }

  return agent
}
