// The language servers behind the code tools (docs/spec/0017-brigade-service.md,
// S6.1 and S6.4 to S6.7): which one a file needs, whether it is installed and how it
// gets there, whose code it runs, what it knows of the project, and how long it lives.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { basename, dirname, extname, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { NoAnswer, startClient } from './lsp.ts'
import type { Client } from './lsp.ts'
import type { Settings } from './names.ts'
import { npmInstall } from './npm.ts'
import { environmentOf } from './python-packages.ts'
import type { Environment } from './python-packages.ts'

export type Language = 'typescript' | 'python'

type Rules = {
  /** The files it reads. */
  source: RegExp
  /** A folder that holds one of these is a project's root. */
  markers: string[]
  /** The project's settings: the server is told when one changes. */
  config: RegExp
  package: string
  /** The name of the server's own entry in that package's `bin`. */
  bin: string
  /** What npm is asked to install, by package: `latest`, or the major version to take the newest of. */
  install: { [name: string]: string }
}

const LANGUAGES: { [language in Language]: Rules } = {
  typescript: {
    source: /\.(?:[cm]?[jt]s|[jt]sx)$/i,
    markers: ['tsconfig.json', 'package.json'],
    config: /^(?:[jt]sconfig.*|package)\.json$/i,
    package: 'typescript-language-server',
    bin: 'typescript-language-server',
    // 6 is the last major with the `lib/tsserver.js` the server runs.
    install: { 'typescript-language-server': 'latest', typescript: '6' },
  },
  python: {
    source: /\.pyi?$/i,
    markers: ['pyproject.toml'],
    config: /^(?:pyproject\.toml|pyrightconfig\.json)$/i,
    package: 'pyright',
    bin: 'pyright-langserver',
    install: { pyright: 'latest' },
  },
}

/** The names the protocol gives to kinds of source, where they are not the language's own. */
const DIALECTS: { [extension: string]: string } = {
  '.tsx': 'typescriptreact',
  '.jsx': 'javascriptreact',
  '.js': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
}

/** With no interpreter in the settings, pyright gets this path, in the tools folder, where nothing may lie. */
const NO_PYTHON = 'no-python'

/** How many source files of one project a server is given, and how large one may be. */
const MAX_FILES = 2000
const MAX_FILE_BYTES = 1024 * 1024

/** A client may give up on a call after 60 seconds. */
const CALL_MS = 50000

const isFile = (path: string) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false

export const isLanguage = (value: unknown): value is Language => typeof value === 'string' && Object.hasOwn(LANGUAGES, value)

export const languageOf = (file: string) => (Object.keys(LANGUAGES) as Language[]).find(language => LANGUAGES[language].source.test(file))

/** The nearest folder at or above the file, inside the worktree, that holds a marker of the language. */
export function projectRoot(file: string, worktree: string, language: Language): string | undefined {
  for (let at = dirname(file); ; at = dirname(at)) {
    if (LANGUAGES[language].markers.some(marker => isFile(join(at, marker)))) return at
    if (relative(worktree, at) === '' || at === dirname(at)) return undefined
  }
}

/** The text of a source file, with no byte-order mark, as the servers count its lines. */
export const textOf = (path: string) => readFileSync(path, 'utf8').replace(/^\uFEFF/, '')

/** How one server is started, or why not. */
type Launch = { entry: string; given: object; configuration: { [section: string]: object } }
export type NotRun = 'missing' | 'noPython' | 'busy' | 'slow' | 'installing'
export type NotInstalled = 'installing' | 'noNpm' | 'npmFailed' | 'npmStopped'

/** A file that is there from an install's start until npm has ended by itself. */
const unfinished = (tools: string, language: Language) => join(tools, `unfinished-${language}`)

function packageJson(tools: string, name: string): { version?: unknown; bin?: { [name: string]: unknown } } {
  try {
    return JSON.parse(readFileSync(join(tools, 'node_modules', name, 'package.json'), 'utf8')) ?? {}
  } catch {
    return {}
  }
}

// Whose code runs (S6.5). Both servers look for programs of the project's when
// they are not given the service's own, so a server whose own part is missing is
// not started at all.
function launch(tools: string, language: Language, pythonInterpreter: string | undefined): Launch | NotRun {
  if (existsSync(unfinished(tools, language))) return 'missing'
  const { package: name, bin } = LANGUAGES[language]
  const path = packageJson(tools, name).bin?.[bin]
  const entry = typeof path === 'string' ? resolve(tools, 'node_modules', name, path) : undefined
  if (!entry || !isFile(entry)) return 'missing'

  if (language === 'typescript') {
    // With a path that leads to no TypeScript, or to one with no version, the server runs the worktree's.
    const path = join(tools, 'node_modules', 'typescript', 'lib', 'tsserver.js')
    const { version } = packageJson(tools, 'typescript')
    if (!isFile(path) || typeof version !== 'string' || !/^\d+\.\d+\.\d+/.test(version)) return 'missing'
    return { entry, given: { tsserver: { path, useSyntaxServer: 'never' }, disableAutomaticTypingAcquisition: true }, configuration: {} }
  }

  // With no interpreter, pyright runs the `python` it finds. With a path that leads
  // nowhere it runs none. Windows also tries the path with an ending.
  const isTaken = !pythonInterpreter && readdirSync(tools).some(entry => basename(entry, extname(entry)).toLowerCase() === NO_PYTHON)
  if (isTaken) return 'noPython'
  return { entry, given: {}, configuration: { python: { pythonPath: pythonInterpreter ?? join(tools, NO_PYTHON) } } }
}

/** The module that tells pyright of the environment's packages, with what it needs to know. */
function answerFor({ folder, packages }: Environment, worktree: string): string {
  const module = new URL('./python-answer.ts', import.meta.url)
  module.searchParams.set('environment', JSON.stringify({ folder, packages, worktree }))
  return module.href
}

/** A server that is ready for one call: it knows the project as it is on disk. */
export type Ready = {
  ask: Client['ask']
  /** The name of the project's virtual environment whose packages the server was given. */
  environment?: string
  /** Whether the project has more source files than the server was given. */
  isPartial: boolean
  /** Whether the caller has been told that the call took too long. Then it must change nothing. */
  isLate: () => boolean
}

export type Project = { worktree: string; root: string; language: Language }

export type LanguageServers = {
  /** Runs `work` with the project's server, which it starts first when none runs. */
  use<T>(project: Project, file: string, work: (server: Ready) => Promise<T>): Promise<{ value: T } | { not: NotRun }>
  /** Installs a language's server, or brings it to its latest version. Answers each package with its version. */
  install(language: Language): Promise<{ installed: string[] } | { not: NotInstalled }>
  close(): void
}

type Server = {
  /** The project, as the start of the server's key. */
  project: string
  language: Language
  environment?: string
  client: Client
  ready: Promise<unknown>
  /** The calls run one after another. */
  last: Promise<unknown>
  calls: number
  /** When it was used last, as a number that grows with each call. */
  used: number
  idle?: NodeJS.Timeout
  /** What it was given: each file's change stamp, and the version of its text. */
  known: Map<string, { stamp: string; version: number }>
}

export function openLanguageServers({ tools, settings, failed }: { tools: string; settings: Settings; failed: (what: string, problem: unknown) => void }): LanguageServers {
  const servers = new Map<string, Server>()
  let uses = 0
  /** The language npm works on. */
  let installing: Language | undefined
  const closing = new AbortController()

  function stop(key: string): void {
    const server = servers.get(key)
    servers.delete(key)
    clearTimeout(server?.idle)
    server?.client.stop()
  }

  function start(key: string, project: string, { worktree, root, language }: Project, environment: Environment | undefined): Server | NotRun {
    if (installing === language) return 'installing'
    const how = launch(tools, language, settings.pythonInterpreter)
    if (typeof how === 'string') return how
    // One that was given other packages answers no later call.
    for (const [old, server] of servers) if (server.project === project && server.calls === 0) stop(old)
    if (servers.size >= settings.maxLanguageServers) {
      const idle = [...servers].filter(([, { calls }]) => calls === 0).sort(([, a], [, b]) => a.used - b.used)[0]
      if (!idle) return 'busy'
      stop(idle[0])
    }
    const client = startClient({
      entry: how.entry,
      before: environment && answerFor(environment, worktree),
      folder: tools,
      configuration: how.configuration,
      ended: problem => {
        if (servers.get(key)?.client === client) stop(key)
        failed(`language server ${language}`, problem)
      },
    })
    const uri = pathToFileURL(root).href
    const ready = client
      .ask('initialize', {
        processId: process.pid,
        rootUri: uri,
        workspaceFolders: [{ uri, name: basename(root) }],
        initializationOptions: how.given,
        capabilities: {
          workspace: { configuration: true, workspaceFolders: true, didChangeWatchedFiles: { dynamicRegistration: true } },
          // pyright answers a request for diagnostics only to a client that says this.
          textDocument: { diagnostic: { dynamicRegistration: true } },
        },
      })
      .then(() => client.tell('initialized', {}))
      .catch(problem => {
        // One that did not start is of no use to the next call.
        if (servers.get(key)?.client === client) stop(key)
        failed(`language server ${language}`, problem)
        throw new NoAnswer('ended', 'The language server did not start.')
      })
    const server: Server = { project, language, environment: environment?.name, client, ready, last: ready.catch(() => {}), calls: 0, used: 0, known: new Map() }
    servers.set(key, server)
    return server
  }

  // Every source file of the project is open in the server. So a call knows each
  // change made before it, and a file no setting of the project names is searched too.
  async function sync({ client, known }: Server, root: string, language: Language, file: string): Promise<boolean> {
    const { files, isPartial } = await projectFiles(root, language, file)
    const isFirst = known.size === 0
    const changes: { uri: string; type: 1 | 2 | 3 }[] = []
    for (const [path, stamp] of files) {
      const before = known.get(path)
      if (before?.stamp === stamp) continue
      const uri = pathToFileURL(path).href
      const version = (before?.version ?? 0) + 1
      if (LANGUAGES[language].source.test(path)) {
        let text: string
        try {
          text = textOf(path)
        } catch {
          // It went, or cannot be read. The next call looks again.
          continue
        }
        if (before) client.tell('textDocument/didChange', { textDocument: { uri, version }, contentChanges: [{ text }] })
        else client.tell('textDocument/didOpen', { textDocument: { uri, languageId: DIALECTS[extname(path).toLowerCase()] ?? language, version, text } })
      }
      known.set(path, { stamp, version })
      changes.push({ uri, type: before ? 2 : 1 })
    }
    for (const path of known.keys()) {
      if (files.has(path)) continue
      const uri = pathToFileURL(path).href
      known.delete(path)
      if (LANGUAGES[language].source.test(path)) client.tell('textDocument/didClose', { textDocument: { uri } })
      if (!existsSync(path)) changes.push({ uri, type: 3 })
    }
    if (!isFirst && changes.length > 0) client.tell('workspace/didChangeWatchedFiles', { changes })
    return isPartial
  }

  return {
    async use({ worktree, root, language }, file, work) {
      const environment = language === 'python' && !settings.pythonInterpreter ? environmentOf(root) : undefined
      const project = [worktree, root, language].join('\0')
      // pyright asks where the packages are once, so a new one starts when they have changed.
      const key = [project, environment?.stamp].join('\0')
      const server = servers.get(key) ?? start(key, project, { worktree, root, language }, environment)
      if (typeof server === 'string') return { not: server }
      server.calls++
      server.used = ++uses
      clearTimeout(server.idle)

      let isLate = false
      let timer: NodeJS.Timeout | undefined
      const late = new Promise<{ not: NotRun }>(resolve => {
        timer = setTimeout(() => {
          isLate = true
          resolve({ not: 'slow' })
        }, CALL_MS)
      })
      const run = server.last.then(async () => {
        await server.ready
        const isPartial = await sync(server, root, language, file)
        return { value: await work({ ask: server.client.ask, environment: server.environment, isPartial, isLate: () => isLate }) }
      })
      // A call that is late goes on, so the next one finds the server further.
      server.last = run
        .catch(() => {})
        .then(() => {
          if (--server.calls === 0 && servers.get(key) === server) server.idle = setTimeout(() => stop(key), settings.languageServerIdleMs)
        })
      return Promise.race([run, late]).finally(() => clearTimeout(timer))
    },
    async install(language) {
      if (installing) return { not: 'installing' }
      installing = language
      try {
        // A server that runs would go on with files of two versions.
        for (const [key, server] of servers) if (server.language === language) stop(key)
        const { install } = LANGUAGES[language]
        const names = Object.keys(install)
        const isMissing = () => launch(tools, language, settings.pythonInterpreter) === 'missing'
        mkdirSync(tools, { recursive: true })
        // npm takes a package that is half there, after a run that was cut short, for whole.
        if (isMissing()) for (const name of names) rmSync(join(tools, 'node_modules', name), { recursive: true, force: true, maxRetries: 5 })
        writeFileSync(unfinished(tools, language), '')
        const ran = await npmInstall(tools, names.map(name => `${name}@${install[name]}`), settings.installMs, closing.signal)
        if ('problem' in ran) failed(`npm ${language}`, ran.problem)
        if (ran.end === 'stopped') return { not: 'npmStopped' }
        rmSync(unfinished(tools, language))
        if (ran.end === 'noNpm') return { not: 'noNpm' }
        if (ran.end === 'failed') return { not: 'npmFailed' }
        if (isMissing()) {
          failed(`npm ${language} with no server after it`, undefined)
          return { not: 'npmFailed' }
        }
        return { installed: names.map(name => `${name} ${/^[\w.+-]{1,50}$/.exec(String(packageJson(tools, name).version))?.[0] ?? 'of an unknown version'}`) }
      } finally {
        installing = undefined
      }
    },
    close() {
      closing.abort()
      for (const key of servers.keys()) stop(key)
    },
  }
}

// The project's source and settings files, each with a stamp that changes with it,
// and `file` among them whatever the limits. A folder that is a git worktree or a
// repository of its own is not the project's, nor is a folder of installed packages.
async function projectFiles(root: string, language: Language, file: string): Promise<{ files: Map<string, string>; isPartial: boolean }> {
  const { source, config } = LANGUAGES[language]
  const files = new Map<string, string>()
  let isPartial = false
  const add = (path: string, isSource: boolean) => {
    const at = statSync(path, { throwIfNoEntry: false })
    if (!at?.isFile()) return
    if (isSource && path !== file && (at.size > MAX_FILE_BYTES || files.size >= MAX_FILES)) isPartial = true
    else files.set(path, `${at.mtimeMs}:${at.size}`)
  }
  add(file, true)
  const folders = [root]
  for (let folder = folders.pop(); folder !== undefined; folder = folders.pop()) {
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => [])
    if (folder !== root && entries.some(({ name }) => name === '.git' || name === 'pyvenv.cfg')) continue
    for (const entry of entries) {
      if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules' && entry.name !== '__pycache__') folders.push(join(folder, entry.name))
      if (entry.isFile() && (source.test(entry.name) || config.test(entry.name))) add(join(folder, entry.name), source.test(entry.name))
    }
  }
  return { files, isPartial }
}
