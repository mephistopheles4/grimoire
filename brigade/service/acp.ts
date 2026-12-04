// Members on harnesses that speak the Agent Client Protocol
// (docs/spec/0017-brigade-service.md, S4): Antigravity, Codex through its adapter,
// and the agents the owner names in the settings file. Each runs as a child of the service, in a worktree
// of its own, and gets and gives one JSON-RPC message a line.

import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { rmdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { EFFORTS, MODEL, resolveProgram, samePath, startPrompt } from '../start.ts'
import type { Inputs } from '../start.ts'
import { checkoutRefusal, isInside } from './checkout.ts'
import { envFor } from './claude.ts'
import type { Adapter, Events, Running } from './members.ts'
import { MEMBER_VARIABLE, SERVER_NAME, VERSION } from './names.ts'
import type { Settings } from './names.ts'
import { isFile, PLATFORM } from './ports.ts'
import { endGroup, killTree, runningAs } from './processes.ts'
import { onLines, parse } from './wire.ts'
import type { Message } from './wire.ts'
import { REFUSALS, StartFailed } from './words.ts'
import { install, makeWorktree, nameRefusal, unlockWorktree } from './worktree.ts'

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
/** The longest line an agent may write, in characters. */
const MAX_LINE = 64 * 1024 * 1024
/** ACP's code for an agent that nobody is signed in to. */
const NOT_SIGNED_IN = -32000

const MAIN = join(import.meta.dirname, 'main.ts')
const NOT_PASSED = 'Model and effort were not passed: this harness takes its own.'
const START_AGAIN = 'Its worktree and branch stay, so start it again under another name.'
const FROM_SESSION = "A message from the session that leads you, not from the owner:"

/** The harnesses the service can start a member on, by name. `data` is its data folder. */
export function acpHarnesses({ agents }: Settings, data: string, home = homedir()): Map<string, Adapter> {
  const { codex: command = [], ...others } = agents
  const named = Object.entries(others).map(([name, command]): [string, Adapter] => [name, acpAdapter(command)])
  return new Map([['antigravity', antigravity(home)], ['codex', codex(home, command, join(data, 'tmp'))], ...named])
}

// --- Antigravity (S4.1) ---

/** `command` is for a test: a stand-in for Antigravity's own program. So is `pauseMs`. */
export const antigravity = (home: string, command: readonly string[] = ['agy', 'acp'], pauseMs = PAUSE_MS): Adapter =>
  acpAdapter(command, { folderRefusal: folder => trustRefusal(folder, home), mode: 'auto', pauseMs })

// Over ACP, Antigravity does not look at its own list of trusted folders, and yet
// it runs the hooks and MCP servers a repository's .agents folder names. So the
// service looks. By the owner's own rule, a project of the Antigravity app counts too.
function trustRefusal(folder: string, home: string): string | undefined {
  const lists = [trustedWorkspaces(home), projectFolders(home)]
  if (lists.every(list => list === undefined)) return REFUSALS.trustUnread
  return lists.some(list => list?.some(entry => isAbsolute(entry) && leadsTo(entry, folder))) ? undefined : REFUSALS.trust
}

/** The folders the owner trusted in Antigravity's terminal, or undefined when the list can't be read. */
function trustedWorkspaces(home: string): string[] | undefined {
  try {
    const { trustedWorkspaces: trusted } = JSON.parse(readFileSync(join(home, '.gemini', 'antigravity-cli', 'settings.json'), 'utf8'))
    return Array.isArray(trusted) && trusted.every(entry => typeof entry === 'string') ? trusted : undefined
  } catch {
    return undefined
  }
}

/**
 * The main folder of each project in the Antigravity app, or undefined when those files
 * cannot be found. Their format is Antigravity's own and undocumented, so one of another
 * shape names no folder. The worktrees a project lists under `environments` don't count.
 */
function projectFolders(home: string): string[] | undefined {
  const projects = join(home, '.gemini', 'config', 'projects')
  try {
    return readdirSync(projects).flatMap(file => {
      try {
        const { resources } = JSON.parse(readFileSync(join(projects, file), 'utf8')).projectResources
        return resources.flatMap((resource: { gitFolder?: { folderUri?: unknown } } | null) => localPath(resource?.gitFolder?.folderUri))
      } catch {
        return []
      }
    })
  } catch {
    return undefined
  }
}

/** The path a file address names on this machine, or none. A network share is none, so nothing connects to one. */
function localPath(address: unknown): string[] {
  try {
    const path = typeof address === 'string' ? fileURLToPath(address) : ''
    return path === '' || path.startsWith('\\\\') ? [] : [path]
  } catch {
    return []
  }
}

function leadsTo(entry: string, folder: string): boolean {
  try {
    return samePath(realpathSync.native(entry), realpathSync.native(folder), PLATFORM)
  } catch {
    return false
  }
}

// --- Codex (S4.10) ---

// What could choose another account, provider, configuration or mode, or keep a log
// of the session: read in the code of @agentclientprotocol/codex-acp 2.13.0.
const STEERS_CODEX = /^(CODEX_.*|OPENAI_.*|MODEL_PROVIDER|DEFAULT_AUTH_REQUEST|INITIAL_AGENT_MODE|DISABLE_MCP_CONFIG_FILTERING|APP_SERVER_LOGS)$/i

/** `command` is the owner's, for the adapter, and empty when they named none. */
const codex = (home: string, command: readonly string[], temps: string): Adapter =>
  acpAdapter(command, {
    folderRefusal: folder => codexTrustRefusal(folder, home),
    commandRefusal: folder => codexCommandRefusal(command, folder),
    mode: 'agent',
    needsMode: true,
    isChat: true,
    withheld: STEERS_CODEX,
    given: folder => {
      const program = programOf(['codex'], folder)
      // With none the adapter would run the copy it brings.
      if (!program) throw new StartFailed('start')
      return { CODEX_PATH: program }
    },
    temps,
  })

function codexCommandRefusal(command: readonly string[], folder: string): string | undefined {
  if (command.length === 0) return REFUSALS.codexUnset
  const [, file] = command
  if (command.length !== 2 || !isAbsolute(file)) return REFUSALS.codexShape
  if (!isFile(file) || isInside(file, folder)) return REFUSALS.codexAdapter
  return programOf(['codex'], folder) ? undefined : REFUSALS.codexProgram
}

/** A network share, which no start's folder is, so nothing connects to one. `\\?\C:\` is a local path. */
const ON_NETWORK = /^[\\/]{2}(?!\?\\[A-Za-z]:)/

// The protocol has no trust step, and the adapter marks every folder as trusted, so
// the service looks. CODEX_HOME is not followed: whoever set it would choose the list.
function codexTrustRefusal(folder: string, home: string): string | undefined {
  const projects = codexProjects(home)
  if (!projects) return REFUSALS.codexUnread
  const own = projects.filter(({ path }) => isAbsolute(path) && !ON_NETWORK.test(path) && leadsTo(path, folder))
  return own.length > 0 && own.every(({ isTrusted }) => isTrusted) ? undefined : REFUSALS.codexTrust
}

/**
 * The projects in Codex's settings, or undefined when those can't be read. This is no
 * TOML parser: it knows the one form Codex writes, and any other names no folder. A
 * multi-line string could hold text that looks like an entry, so a file with one counts as unread.
 */
function codexProjects(home: string): { path: string; isTrusted: boolean }[] | undefined {
  let text: string
  try {
    text = readFileSync(join(home, '.codex', 'config.toml'), 'utf8')
  } catch {
    return undefined
  }
  if (/"""|'''/.test(text)) return undefined
  // Each table: its header, then its lines.
  return text.split(/\r?\n(?=[ \t]*\[)/).flatMap(table => {
    const [header, ...lines] = table.split(/\r?\n/)
    const [, plain, escaped] = /^\s*\[projects\.(?:'([^']*)'|"((?:[^"\\]|\\["\\])*)")\]\s*(?:#.*)?$/.exec(header) ?? []
    const path = plain ?? escaped?.replace(/\\(.)/g, '$1')
    if (path === undefined) return []
    const levels = lines.filter(line => /^\s*trust_level\b/.test(line))
    return [{ path, isTrusted: levels.length === 1 && /^\s*trust_level\s*=\s*"trusted"\s*(?:#.*)?$/.test(levels[0]) }]
  })
}

// --- any ACP agent ---

/** One agent's git settings are not another's: they can name the account it commits and pushes as. */
const OF_GIT = /^GIT_/i
const TEMP_VARIABLES = ['TEMP', 'TMP', 'TMPDIR']

function programOf(command: readonly string[], folder: string): string | undefined {
  const [name] = command
  if (!isAbsolute(name)) {
    const found = resolveProgram(name, process.env.PATH, PLATFORM, folder, isFile)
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
  /** Its rule on the command the owner named for it. */
  commandRefusal?: (folder: string) => string | undefined
  /** The mode its members start in where it offers that one. With none they start in its own. */
  mode?: string
  /** A start fails when the agent does not take that mode. */
  needsMode?: boolean
  /** Which variables of the service's environment it does not get, beside git's. */
  withheld?: RegExp
  /** Variables it gets, for a start in this folder. */
  given?: (folder: string) => NodeJS.ProcessEnv
  /** Where each member gets a temp folder of its own, which goes when it ends with nothing in it. With none it has the service's. */
  temps?: string
  /** How long a member waits before its first prompt. */
  pauseMs?: number
  /** The owner can open its sessions as chats in an app, so the record keeps which one is the member's. */
  isChat?: boolean
}

export function acpAdapter(command: readonly string[], own: Own = {}): Adapter {
  function environment(folder: string, temp: string | undefined): NodeJS.ProcessEnv {
    const isKept = (name: string) => !OF_GIT.test(name) && !own.withheld?.test(name) && !(temp && TEMP_VARIABLES.includes(name.toUpperCase()))
    return {
      ...Object.fromEntries(Object.entries(process.env).filter(([name]) => isKept(name))),
      ...own.given?.(folder),
      ...(temp ? Object.fromEntries(TEMP_VARIABLES.map(name => [name, temp])) : {}),
    }
  }

  return {
    async refusal({ folder, name, repository }) {
      const commandRefusal = () => own.commandRefusal?.(folder) ?? (programOf(command, folder) ? undefined : REFUSALS.program)
      return (await checkoutRefusal(folder, repository)) ?? own.folderRefusal?.(folder) ?? commandRefusal() ?? (await nameRefusal(folder, name))
    },

    async start({ id, input, worktree, signal }, events) {
      const program = programOf(command, input.folder)
      if (!program) throw new StartFailed('start')
      const temp = own.temps && join(own.temps, id)
      const release = async () => {
        await unlockWorktree(input.folder, id)
        // Only an empty one goes. Node deletes what is in a folder by its path, so a program that
        // outlived the member could swap a folder there for a link and lead the deletion outside.
        if (temp) await rmdir(temp).catch(() => {})
      }
      try {
        const fetched = await makeWorktree(input, id, signal)
        const installed = await install(input, signal)
        signal.throwIfAborted()
        if (temp) mkdirSync(temp, { recursive: true })
        const agent = await openAgent([program, ...command.slice(1)], { id, input, worktree, signal, own, env: environment(input.folder, temp), release }, events)
        return { ...agent, said: `${fetched} ${installed} ${agent.said}` }
      } catch (problem) {
        // One that could not be ended may still work there.
        if (!(problem instanceof StartFailed && problem.reason === 'stop')) await release()
        throw problem
      }
    },
  }
}

/** An agent's error answer, by its number alone: its text is the agent's own. */
class AgentError extends Error {
  code: unknown
  constructor(code: unknown) {
    super()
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
  input: Inputs
  worktree: string
  signal: AbortSignal
  own: Own
  env: NodeJS.ProcessEnv
  /** Gives back what the member held, once its program has ended. */
  release(): Promise<void>
}

async function openAgent([program, ...args]: string[], { id, input, worktree, signal, own, env: passed, release }: Started, events: Events): Promise<Running> {
  // Its error output is the agent's own text, which the service keeps nowhere.
  const env = { ...passed, ...envFor(), [MEMBER_VARIABLE]: id }
  const child = spawn(program, args, { cwd: worktree, env, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, detached: PLATFORM === 'posix' })
  const ended = new Promise<AgentEnded>(resolve => {
    child.on('error', problem => child.pid === undefined && resolve(new AgentEnded((problem as NodeJS.ErrnoException).code)))
    child.on('exit', (code, by) => {
      endGroup(child.pid as number)
      resolve(new AgentEnded(code ?? by))
    })
  })
  const agent = talk(child, ended, events)

  /** Set once the service ends it, so that its end is no news. */
  let isStopped = false
  let isIdle = false
  let isOpen = false

  async function stop(): Promise<void> {
    isStopped = true
    if (child.pid !== undefined && !(await endsWithin(0))) {
      if (agent.session) agent.notify('session/cancel', { sessionId: agent.session })
      child.stdin.end()
      if (!(await endsWithin(END_MS))) {
        await killTree(child.pid)
        if (!(await endsWithin(END_MS))) throw new AgentEnded('STILL_RUNS')
      }
    }
    await release()
  }
  const endsWithin = (ms: number) => Promise.race([ended.then(() => true), sleep(ms, false)])
  const send = async (message: string) => prompt(`${FROM_SESSION}\n\n${message}`)

  // Told before the agent has opened, so that a service that crashes meanwhile
  // leaves a record of what it ran.
  let running: Running = { send, stop }
  const told = (async () => {
    const facts = child.pid === undefined ? 'none' : await runningAs(child.pid)
    if (typeof facts === 'object') running = { child: facts, send, stop }
    if (!isStopped) events.runs(running)
  })()

  // A turn lasts until the agent answers the prompt.
  function prompt(text: string): void {
    isIdle = false
    agent.newParagraph()
    agent.ask('session/prompt', { sessionId: agent.session, prompt: [{ type: 'text', text }] }).then(
      () => {
        isIdle = true
        events.state('idle')
      },
      async problem => {
        // When the program itself ended, that is the news, below.
        if (isStopped || problem instanceof AgentEnded) return
        await stop().then(() => events.failed('turn', problem), still => events.failed('stop', still))
      },
    )
  }

  void ended.then(async how => {
    if (isStopped || !isOpen) return
    await release()
    // The answer to the last prompt may still be on its way through the pipe.
    await agent.drained
    if (how.code === 0 && isIdle) events.state('done')
    else events.failed('ended', how)
  })

  let said = NOT_PASSED
  try {
    await within(OPEN_MS, signal, async () => {
      const { protocolVersion } = await agent.ask('initialize', {
        protocolVersion: PROTOCOL,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: SERVER_NAME, version: VERSION },
      })
      if (protocolVersion !== PROTOCOL) throw new AgentError('PROTOCOL')
      const brigade = { name: 'brigade', command: process.execPath, args: [MAIN, `--member=${id}`], env: [] }
      const { sessionId, modes, configOptions } = await agent.ask('session/new', { cwd: worktree, mcpServers: [brigade] })
      if (typeof sessionId !== 'string') throw new AgentError('NO_SESSION')
      agent.session = sessionId
      if (own.isChat) events.session(sessionId)
      said = await setChoices(agent, configOptions, input)
      const isTaken = own.mode !== undefined && list(object(modes).availableModes).some(offered => object(offered).id === own.mode) && (await takesMode(agent, own.mode))
      // Any other one that does not take its mode works on in the mode it has.
      if (own.needsMode && !isTaken) throw new StartFailed('mode', START_AGAIN)
    })
    if (own.pauseMs) await Promise.race([sleep(own.pauseMs, undefined, { signal, ref: false }), ended])
    await told
    signal.throwIfAborted()
    if (await endsWithin(0)) throw await ended
    isOpen = true
    events.state('working')
    prompt(startPrompt(input))
    return { ...running, said }
  } catch (problem) {
    await stop().catch(async () => {
      await told
      events.runs(running)
      throw new StartFailed('stop')
    })
    throw problem instanceof AgentError && problem.code === NOT_SIGNED_IN ? new StartFailed('signIn') : problem
  }
}

/** Whether the agent answered that it took the mode. */
function takesMode(agent: Agent, modeId: string): Promise<boolean> {
  const taken = agent.ask('session/set_mode', { sessionId: agent.session, modeId }).then(() => true, () => false)
  return Promise.race([taken, sleep(MODE_MS, false, { ref: false })])
}

/** Runs `work`, and gives up on it when the time is up or the signal comes. */
async function within(ms: number, signal: AbortSignal, work: () => Promise<void>): Promise<void> {
  const over = AbortSignal.any([signal, AbortSignal.timeout(ms)])
  const givenUp = new Promise<never>((_, reject) => over.addEventListener('abort', () => reject(over.reason), { once: true }))
  over.throwIfAborted()
  await Promise.race([work(), givenUp])
}

// --- the model and the effort (S4.8) ---

type Choice = { id: unknown; current: unknown; values: string[] }

/** What an agent lets its client choose, by its list of settings: only the values a start can ask for, and no choice where it has none of those. */
function choiceIn(configOptions: unknown, category: 'model' | 'thought_level'): Choice | undefined {
  const option = list(configOptions).map(object).find(option => option.type === 'select' && (option.category ?? option.id) === category)
  const given = list(option?.options).map(object).flatMap(entry => (Array.isArray(entry.options) ? entry.options.map(object) : [entry])).map(entry => entry.value)
  const values = category === 'model' ? given.filter(value => typeof value === 'string' && MODEL.test(value)) : EFFORTS.filter(effort => given.includes(effort))
  return option && values.length > 0 ? { id: option.id, current: option.currentValue, values: values as string[] } : undefined
}

/** Sets the model and then the effort, where the agent offers them, and answers what the start says of it. */
async function setChoices(agent: Agent, configOptions: unknown, { model, effort }: Inputs): Promise<string> {
  let options = configOptions
  const set = async ({ id }: Choice, value: string) => {
    const answer = agent.ask('session/set_config_option', { sessionId: agent.session, configId: id, value }).catch(problem => {
      throw problem instanceof AgentError ? new StartFailed('unset', START_AGAIN) : problem
    })
    options = (await Promise.race([answer, sleep(SET_MS, undefined, { ref: false })]))?.configOptions
  }
  const confirm = (category: 'model' | 'thought_level', value: string) => {
    if (choiceIn(options, category)?.current !== value) throw new StartFailed('unset', START_AGAIN)
  }

  const models = choiceIn(options, 'model')
  if (models) {
    if (!models.values.includes(model)) {
      const shown = models.values.slice(0, SHOWN_MODELS).join(', ')
      const rest = models.values.length - SHOWN_MODELS
      throw new StartFailed('model', `It offers: ${shown}${rest > 0 ? `, and ${rest} more` : ''}. ${START_AGAIN}`)
    }
    await set(models, model)
    confirm('model', model)
  }
  // The efforts are those of the model that was just set.
  const efforts = choiceIn(options, 'thought_level')
  if (efforts) {
    if (!efforts.values.includes(effort)) throw new StartFailed('effort', `It offers: ${efforts.values.join(', ')}. ${START_AGAIN}`)
    await set(efforts, effort)
    if (models) confirm('model', model)
    confirm('thought_level', effort)
  }

  if (models && efforts) return `Model ${model} and effort ${effort} are set.`
  if (models) return `Model ${model} is set. Effort was not passed: this harness offers none for it.`
  if (efforts) return `Effort ${effort} is set. Model was not passed: this harness takes its own.`
  return NOT_PASSED
}

// --- the messages ---

type Agent = {
  session?: string
  ask(method: string, params: object): Promise<Message>
  notify(method: string, params: object): void
  /** What the agent writes next is a message of its own. */
  newParagraph(): void
  /** Settles once everything the agent wrote has been read. */
  drained: Promise<unknown>
}

const object = (value: unknown): Message => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Message) : {})
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const numberOf = (value: unknown): number | undefined => (Number.isInteger(value) ? (value as number) : undefined)
const words = (value: unknown): string => (typeof value === 'string' ? value : '')

function talk(child: ChildProcess, ended: Promise<AgentEnded>, events: Events): Agent {
  const { stdin, stdout } = child as ChildProcess & { stdin: NodeJS.WritableStream; stdout: NodeJS.ReadableStream }
  const open = new Map<unknown, { resolve(result: Message): void; reject(problem: Error): void }>()
  /** The tool calls under way, by id: a permission request may name only its call and what is new in it. */
  const calls = new Map<unknown, Message>()
  let asked = 0
  let isGap = false
  let hasSaid = false

  const write = (message: object) => stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
  stdin.on('error', () => {})

  const agent: Agent = {
    ask: (method, params) =>
      new Promise((resolve, reject) => {
        open.set(++asked, { resolve, reject })
        write({ id: asked, method, params })
      }),
    notify: (method, params) => write({ method, params }),
    newParagraph: () => (isGap = hasSaid),
    // A program the agent left behind may hold its output open.
    drained: Promise.race([new Promise(resolve => stdout.on('close', resolve)), ended.then(() => sleep(1000, undefined, { ref: false }))]),
  }

  void ended.then(async how => {
    await agent.drained
    for (const { reject } of open.values()) reject(how)
    open.clear()
  })

  // An agent that writes what cannot be read is ended, so that it does not end the service.
  let isBroken = false
  const broken = () => {
    if (!isBroken) void killTree(child.pid as number)
    isBroken = true
  }
  const onLine = (line: string) => {
    if (isBroken) return
    try {
      take(line)
    } catch {
      broken()
    }
  }
  onLines(stdout, onLine, { max: MAX_LINE, over: broken })

  function take(line: string): void {
    const message = parse(line)
    if (!message) return
    const { id, method, result, error } = message
    if (typeof method !== 'string') {
      const answered = open.get(id)
      open.delete(id)
      if (error !== undefined) answered?.reject(new AgentError(numberOf(object(error).code)))
      else answered?.resolve(object(result))
    } else if (method === 'session/update') {
      update(object(message.params))
    } else if (method === 'session/request_permission' && id !== undefined) {
      permission(id, object(message.params))
    } else if (id !== undefined) {
      write({ id, error: { code: -32601, message: 'The Brigade service offers no such method.' } })
    }
  }

  function update({ sessionId, update: given }: Message): void {
    const { sessionUpdate: kind, toolCallId: id, ...fields } = object(given)
    if (kind === 'agent_message_chunk' && sessionId === agent.session) {
      const { type, text } = object(fields.content)
      if (type !== 'text' || typeof text !== 'string' || text === '') return
      events.text(isGap ? `\n\n${text}` : text)
      isGap = false
      hasSaid = true
    } else if (kind === 'tool_call' || kind === 'tool_call_update') {
      agent.newParagraph()
      if (fields.status === 'completed' || fields.status === 'failed') calls.delete(id)
      else calls.set(id, { ...calls.get(id), ...fields })
    }
  }

  function permission(id: unknown, params: Message): void {
    const given = object(params.toolCall)
    const { kind, title, rawInput, locations, content } = { ...calls.get(given.toolCallId), ...given }
    const options = list(params.options).map(object)
    events.asks({
      kind: words(kind) || 'other',
      title: words(title),
      input: JSON.stringify({ rawInput, locations, content }, null, 2),
      options: options.map(option => words(option.name)),
      answer(allow) {
        const option = options.find(option => option.kind === (allow ? 'allow_once' : 'reject_once'))
        if (option) write({ id, result: { outcome: { outcome: 'selected', optionId: option.optionId } } })
        return option !== undefined
      },
    })
  }

  return agent
}
