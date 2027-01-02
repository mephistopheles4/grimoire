// The language servers behind the code tools (docs/spec/brigade-service/03-modules.md):
// which one a file needs, whether it is installed and how it
// gets there, whose code it runs, what it knows of the project, and how long it lives.
// Which TypeScript runs is in ./typescript.ts.

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isNamedInside } from './local-files.ts'
import { NoAnswer, startClient } from './lsp.ts'
import type { Client, ClientOptions } from './lsp.ts'
import type { JsonRpcModule } from './mcp-types.ts'
import type { Settings } from './names.ts'
import { hasNodeTypes, nodeTypesPlugin } from './node-types.ts'
import { npmInstall } from './npm.ts'
import { environmentOf } from './python-packages.ts'
import type { Environment } from './python-packages.ts'
import { installsOf, modulesOf, typescriptAt } from './typescript.ts'
import type { Typescript } from './typescript.ts'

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
    install: { 'typescript-language-server': 'latest', typescript: '6', '@types/node': 'latest' },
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

/** With no interpreter in the settings, pyright gets this path, in the tools folder, where nothing lies. */
const NO_PYTHON = 'no-python'

/** How many source files of one project a server is given, and how large one may be. */
const MAX_FILES = 2000
export const MAX_FILE_BYTES = 1024 * 1024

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

/** What ends a line for a server: the protocol's line ends, and for TypeScript 6 and older two more. */
export const lineEndsOf = ({ typescript }: Pick<Ready, 'typescript'>) => (typescript && !typescript.isNative ? /\r\n|[\r\n\u2028\u2029]/g : /\r\n|[\r\n]/g)

/** What a project's own version 7 is told of when it changes. It watches nothing by itself. */
const WATCHED = /\.(?:[cm]?[jt]s|[jt]sx|json)$/i

/** What keeps version 7 from starting npm for the types of a JavaScript project's packages. It asks for both and goes by either. */
const NO_TYPES = { 'js/ts': { tsserver: { automaticTypeAcquisition: { enabled: false } } }, typescript: { disableAutomaticTypeAcquisition: true } }

/** How one server is started, or why not. */
type Launch = { command: string[]; given: object; configuration: { [section: string]: object } }
export type NotRun = 'missing' | 'busy' | 'slow' | 'installing'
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

// Whose code runs. Both servers look for programs of the project's when
// they are not given the service's own, so a server whose own part is missing is
// not started at all. `typescript` is the one that is to answer, the project's own when `isOwn`.
function launch(tools: string, language: Language, pythonInterpreter: string | undefined, typescript: Typescript | undefined, isOwn: boolean): Launch | NotRun {
  // The project's own version 7 is the server. `runExternalCode` lets its content mappers run, as in an editor.
  if (typescript?.isNative) return { command: [typescript.program!, '--lsp', '--stdio'], given: { runExternalCode: true }, configuration: NO_TYPES }
  if (existsSync(unfinished(tools, language))) return 'missing'
  const { package: name, bin } = LANGUAGES[language]
  const path = packageJson(tools, name).bin?.[bin]
  const entry = typeof path === 'string' ? resolve(tools, 'node_modules', name, path) : undefined
  if (!entry || !isFile(entry)) return 'missing'
  const command = [process.execPath, entry, '--stdio']

  if (language === 'typescript') {
    // With a path that leads to no TypeScript, or to one with no version, the server runs the worktree's.
    if (!typescript?.program) return 'missing'
    // The project's own finds what the project's own check does, so the service's types are for its own copy alone.
    const plugins = isOwn ? [] : nodeTypesPlugin(tools)
    return { command, given: { tsserver: { path: typescript.program, useSyntaxServer: 'never' }, disableAutomaticTypingAcquisition: true, plugins }, configuration: {} }
  }

  // With no interpreter, pyright runs the `python` it finds. With a path that leads
  // nowhere it runs none.
  return { command, given: {}, configuration: { python: { pythonPath: pythonInterpreter ?? join(tools, NO_PYTHON) } } }
}

/** The module that tells pyright of the environment's packages, with what it needs to know. */
function answerFor({ folder, packages }: Environment): string {
  const module = new URL('./python-answer.ts', import.meta.url)
  module.searchParams.set('environment', JSON.stringify({ folder, packages }))
  return module.href
}

/** As the protocol names them, such as `implementationProvider`. */
type Capabilities = { [capability: string]: unknown }

/** A server that is ready for one call: it knows the project as it is on disk. */
export type Ready = {
  ask: Client['ask']
  /** What it said that it can do. */
  can: Capabilities
  /** The name of the project's virtual environment whose packages the server was given. */
  environment?: string
  /** The TypeScript that answers, and whether it is in place of the project's own, which did not start. */
  typescript?: Typescript
  isInstead: boolean
  /** Whether the service's own TypeScript answers with no types of Node to give it. */
  lacksNodeTypes: boolean
  /** Whether the project has more source files than the server was given. */
  isPartial: boolean
  /** Whether the caller has been told that the call took too long. Then it must change nothing. */
  isLate: () => boolean
  /** Runs `work` while the server has `text` in place of the call's file, and then gives it the file's own text again. */
  withText<T>(text: string, work: () => Promise<T>): Promise<T>
  /** Whether a source file's text is the one that the server has, or undefined for a file whose text it was never given. */
  hasText(path: string, text: string): boolean | undefined
  /** The next call sends these files' texts again, also when a disk's clock is too coarse to show a change. */
  sendAgain(paths: string[]): void
}

/** `own` is the project's own TypeScript, when this call may run it. `isMove` is for a call that moves a file. */
export type Project = { worktree: string; root: string; language: Language; own?: Typescript; isMove?: boolean }

export type LanguageServers = {
  /** Runs `work` with the project's server, which it starts first when none runs. After `ms` the answer is `slow`, and the work goes on. */
  use<T>(project: Project, file: string, work: (server: Ready) => Promise<T>, ms?: number): Promise<{ value: T } | { not: NotRun }>
  /** Installs a language's server, or brings it to its latest version. Answers each package with its version. */
  install(language: Language): Promise<{ installed: string[] } | { not: NotInstalled }>
  close(): void
}

type Server = {
  /** The project, and where its TypeScript lies, as the start of the server's key. */
  project: string
  language: Language
  environment?: string
  typescript?: Typescript
  /** Whether it has answered a question of a call's. */
  hasAnswered: boolean
  client: Client
  ready: Promise<Capabilities>
  /** The calls run one after another. */
  last: Promise<unknown>
  calls: number
  /** When it was used last, as a number that grows with each call. */
  used: number
  idle?: NodeJS.Timeout
  /** What it was given: each file's change stamp, and the version and a digest of its text. A settings file has no text here. */
  known: Map<string, { stamp: string; version: number; digest?: string }>
  /** For version 7: the change stamps of the checkout's other files. */
  others?: Map<string, string>
}

const digestOf = (text: string) => createHash('sha256').update(text).digest('base64')

const idOf = ({ folder, version, stamp }: Typescript) => [folder, version, stamp].join('\0')

/** A project's own TypeScript as it is installed now. One that was tried in the middle of an install is another one after it. */
const installOf = ({ root, worktree }: Project, own: Typescript) => [idOf(own), installsOf(modulesOf(root, worktree))].join('\0')

export function openLanguageServers({ tools, settings, failed, rpc, processes, npm = npmInstall }: { tools: string; settings: Settings; failed: (what: string, problem: unknown) => void; rpc: JsonRpcModule; processes?: ClientOptions['processes']; npm?: typeof npmInstall }): LanguageServers {
  const servers = new Map<string, Server>()
  let uses = 0
  /** The projects' own TypeScripts that did not start, or ended before they answered. */
  const broken = new Set<string>()
  /** The language npm works on. */
  let installing: Language | undefined
  const closing = new AbortController()

  function servicesTypescript(): Typescript | undefined {
    const found = typescriptAt(join(tools, 'node_modules', 'typescript'))
    return found?.isNative ? undefined : found
  }

  function stop(key: string): void {
    const server = servers.get(key)
    servers.delete(key)
    clearTimeout(server?.idle)
    server?.client.stop()
  }

  function start(key: string, project: string, asked: Project, environment: Environment | undefined, typescript: Typescript | undefined): Server | NotRun {
    const { root, language, own } = asked
    if (installing === language) return 'installing'
    const how = launch(tools, language, settings.pythonInterpreter, typescript, own !== undefined)
    if (typeof how === 'string') return how
    // One that was given other packages, or another version, answers no later call.
    for (const [old, server] of servers) if (server.project === project && server.calls === 0) stop(old)
    if (servers.size >= settings.maxLanguageServers) {
      const idle = [...servers].filter(([, { calls }]) => calls === 0).sort(([, a], [, b]) => a.used - b.used)[0]
      if (!idle) return 'busy'
      stop(idle[0])
    }
    const install = own && installOf(asked, own)
    const gone = (problem: unknown) => {
      // One that did not start is of no use to the next call.
      if (servers.get(key) === server) {
        stop(key)
        if (install && !server.hasAnswered) broken.add(install)
      }
      failed(`language server ${language}`, problem)
    }
    const [program, ...args] = how.command
    // A project's own TypeScript may need no install, so the folder may not be there yet.
    mkdirSync(tools, { recursive: true })
    let client: Client
    try {
      client = startClient({
        command: [program, ...(environment ? ['--import', answerFor(environment)] : []), ...args],
        folder: tools,
        configuration: how.configuration,
        ended: gone,
        rpc,
        processes,
      })
    } catch (problem) {
      // On Windows a file that is no program.
      if (install) broken.add(install)
      failed(`language server ${language}`, problem)
      throw new NoAnswer('ended', 'The language server did not start.')
    }
    const uri = pathToFileURL(root).href
    const ready = client
      .ask('initialize', {
        processId: process.pid,
        rootUri: uri,
        workspaceFolders: [{ uri, name: basename(root) }],
        initializationOptions: how.given,
        capabilities: {
          workspace: {
            configuration: true,
            workspaceFolders: true,
            didChangeWatchedFiles: { dynamicRegistration: true },
            workspaceEdit: { documentChanges: true },
            // TypeScript 7 has the edits for a moved file only for a client that says this.
            fileOperations: { willRename: true },
          },
          textDocument: {
            // pyright answers a request for diagnostics only to a client that says this.
            diagnostic: { dynamicRegistration: true },
            // In plain text, TypeScript 7 puts nothing between a type and its documentation.
            hover: { contentFormat: [language === 'python' ? 'plaintext' : 'markdown'] },
            // TypeScript's server has callers and calls only for a client that says this.
            callHierarchy: {},
            // Without it TypeScript's server has commands in place of edits.
            codeAction: { codeActionLiteralSupport: { codeActionKind: { valueSet: ['quickfix', 'source'] } }, dataSupport: true, resolveSupport: { properties: ['edit'] } },
          },
        },
      })
      .then(answer => {
        client.tell('initialized', {})
        return (answer as { capabilities: Capabilities }).capabilities
      })
      .catch(problem => {
        gone(problem)
        throw new NoAnswer('ended', 'The language server did not start.')
      })
    const server: Server = { project, language, environment: environment?.name, typescript, hasAnswered: false, client, ready, last: ready.catch(() => {}), calls: 0, used: 0, known: new Map() }
    servers.set(key, server)
    return server
  }

  // Every source file of the project is open in the server. So a call knows each
  // change made before it, and a file no setting of the project names is searched too.
  // The answer is undefined when a file got other capital letters: version 6 keeps the old ones
  // for as long as it runs, and takes each import by the new ones for an error. It is undefined too
  // when a TypeScript file went while another came, as in a move by another program: after that,
  // version 6 no longer finds the uses of its names in files of another settings file or of none.
  // GRIM-179 saw it with version 7 too, so its server starts again as well.
  async function sync(server: Server, { root, language }: Project, file: string, around: Map<string, string>): Promise<{ isPartial: boolean } | undefined> {
    const { client, known } = server
    const { files, isPartial } = await projectFiles(root, language, file)
    const { source } = LANGUAGES[language]
    const added = new Set([...files.keys()].filter(path => !known.has(path)).map(path => path.toLowerCase()))
    if ([...known.keys()].some(path => !files.has(path) && added.has(path.toLowerCase()))) return undefined
    const isGone = (path: string) => !files.has(path) && source.test(path) && !existsSync(path)
    if (language === 'typescript' && [...added].some(path => source.test(path)) && [...known.keys()].some(isGone)) return undefined
    const isFirst = known.size === 0
    const changes: { uri: string; type: 1 | 2 | 3 }[] = []
    for (const [path, stamp] of files) {
      const before = known.get(path)
      if (before?.stamp === stamp) continue
      const uri = pathToFileURL(path).href
      const version = (before?.version ?? 0) + 1
      let digest: string | undefined
      if (source.test(path)) {
        let text: string
        try {
          text = textOf(path)
        } catch {
          // It went, or cannot be read. The next call looks again.
          continue
        }
        if (before) client.tell('textDocument/didChange', { textDocument: { uri, version }, contentChanges: [{ text }] })
        else client.tell('textDocument/didOpen', { textDocument: { uri, languageId: DIALECTS[extname(path).toLowerCase()] ?? language, version, text } })
        digest = digestOf(text)
      }
      known.set(path, { stamp, version, digest })
      changes.push({ uri, type: before ? 2 : 1 })
    }
    for (const path of known.keys()) {
      if (files.has(path)) continue
      const uri = pathToFileURL(path).href
      known.delete(path)
      if (source.test(path)) client.tell('textDocument/didClose', { textDocument: { uri } })
      if (!existsSync(path)) changes.push({ uri, type: 3 })
    }
    if (server.typescript?.isNative) {
      const before = server.others
      server.others = new Map([...around].filter(([path]) => !files.has(path)))
      for (const [path, stamp] of server.others) if (before?.get(path) !== stamp) changes.push({ uri: pathToFileURL(path).href, type: before?.has(path) ? 2 : 1 })
      for (const path of before?.keys() ?? []) if (!server.others.has(path) && !existsSync(path)) changes.push({ uri: pathToFileURL(path).href, type: 3 })
    }
    if (!isFirst && changes.length > 0) client.tell('workspace/didChangeWatchedFiles', { changes })
    return { isPartial }
  }

  // The file stays open in the server: the one for TypeScript 6 refuses to open it twice, with no
  // word, and keeps the text it has. So each text is a change of the one before.
  async function withText<T>({ client, known }: Server, file: string, text: string, work: () => Promise<T>): Promise<T> {
    const entry = known.get(file)
    if (!entry) throw new Error('The server does not have the file.')
    const { stamp } = entry
    const put = (text: string) => {
      client.tell('textDocument/didChange', { textDocument: { uri: pathToFileURL(file).href, version: ++entry.version }, contentChanges: [{ text }] })
      entry.digest = digestOf(text)
    }
    // No file has this one, so until it is set right the next call sends the text on disk.
    entry.stamp = ''
    put(text)
    try {
      return await work()
    } finally {
      put(textOf(file))
      entry.stamp = stamp
    }
  }

  /** Runs `work` with the server that this call is for, when it can run. */
  async function ask<T>(asked: Project, file: string, work: (server: Ready) => Promise<T>, isInstead: boolean, isLate: () => boolean): Promise<{ value: T } | { not: NotRun }> {
    const { worktree, root, language, own } = asked
    const environment = language === 'python' && !settings.pythonInterpreter ? environmentOf(root) : undefined
    const typescript = language === 'typescript' ? (own ?? servicesTypescript()) : undefined
    const project = [worktree, root, language, typescript?.folder].join('\0')
    const around = typescript?.isNative ? await lookAround(worktree) : { files: new Map<string, string>(), modules: [] }
    // Version 7 has the edits for a moved file from the first text that it was given of a file of
    // another project, and after a move version 6 does not find the uses in such files.
    // So a move gets a server of its own, and the next call another one.
    const isAlone = asked.isMove === true && language === 'typescript'
    // pyright asks where the packages are once, and version 7 is not told of them, so a new one starts when they have changed.
    const key = [project, environment?.stamp, typescript && idOf(typescript), typescript?.isNative && installsOf([...modulesOf(root, worktree), ...around.modules]), isAlone && ++uses].join('\0')
    const server = servers.get(key) ?? start(key, project, asked, environment, typescript)
    if (typeof server === 'string') return { not: server }
    server.calls++
    server.used = ++uses
    clearTimeout(server.idle)
    const run: Promise<{ value: T } | { not: NotRun }> = server.last.then(async () => {
      const can = await server.ready
      const synced = await sync(server, asked, file, around.files)
      if (!synced) {
        if (servers.get(key) === server) stop(key)
        return ask(asked, file, work, isInstead, isLate)
      }
      const askServer: Client['ask'] = async (...question) => {
        const answer = await server.client.ask(...question)
        server.hasAnswered = true
        return answer
      }
      const { known } = server
      const ready: Ready = {
        ask: askServer,
        can,
        environment: server.environment,
        typescript,
        isInstead,
        lacksNodeTypes: language === 'typescript' && !own && !hasNodeTypes(tools),
        ...synced,
        isLate,
        withText: (text, inner) => withText(server, file, text, inner),
        hasText: (path, text) => {
          const digest = known.get(path)?.digest
          return digest === undefined ? undefined : digest === digestOf(text)
        },
        sendAgain: paths => {
          for (const entry of paths.map(path => known.get(path))) if (entry) entry.stamp = ''
        },
      }
      return { value: await work(ready) }
    })
    // A call that is late goes on, so the next one finds the server further.
    server.last = run
      .catch(() => {})
      .then(() => {
        if (--server.calls === 0 && servers.get(key) === server) server.idle = setTimeout(() => stop(key), typescript?.isNative ? settings.nativeServerIdleMs : settings.languageServerIdleMs)
      })
    return run
  }

  /** As `ask`, with the service's own TypeScript where the project's own is broken. */
  async function askEither<T>(asked: Project, file: string, work: (server: Ready) => Promise<T>, isLate: () => boolean): Promise<{ value: T } | { not: NotRun }> {
    const { own } = asked
    const install = own && installOf(asked, own)
    if (install && !broken.has(install)) {
      try {
        return await ask(asked, file, work, false, isLate)
      } catch (problem) {
        if (!broken.has(install)) throw problem
      }
    }
    return ask({ ...asked, own: undefined }, file, work, own !== undefined, isLate)
  }

  return {
    async use(asked, file, work, ms = CALL_MS) {
      let isLate = false
      let timer: NodeJS.Timeout | undefined
      const late = new Promise<{ not: NotRun }>(resolve => {
        timer = setTimeout(() => {
          isLate = true
          resolve({ not: 'slow' })
        }, ms)
      })
      return Promise.race([askEither(asked, file, work, () => isLate), late]).finally(() => clearTimeout(timer))
    },
    async install(language) {
      if (installing) return { not: 'installing' }
      installing = language
      try {
        // A server that runs would go on with files of two versions.
        for (const [key, server] of servers) if (server.language === language) stop(key)
        const { install } = LANGUAGES[language]
        const names = Object.keys(install)
        const isMissing = () => launch(tools, language, settings.pythonInterpreter, servicesTypescript(), false) === 'missing'
        mkdirSync(tools, { recursive: true })
        // npm takes a package that is half there, after a run that was cut short, for whole.
        if (isMissing()) for (const name of names) rmSync(join(tools, 'node_modules', name), { recursive: true, force: true, maxRetries: 5 })
        writeFileSync(unfinished(tools, language), '')
        const ran = await npm(tools, names.map(name => `${name}@${install[name]}`), settings.installMs, closing.signal)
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

const stampOf = ({ mtimeMs, size }: { mtimeMs: number; size: number }) => `${mtimeMs}:${size}`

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
    else files.set(path, stampOf(at))
  }
  add(file, true)
  for await (const { path, name } of filesBelow(root)) if (source.test(name) || config.test(name)) add(path, source.test(name))
  return { files, isPartial }
}

/** What version 7 is told of: the checkout's source and `.json` files, each with its stamp, in folders like `.next` too, where tools write types, and each `node_modules`. */
async function lookAround(worktree: string): Promise<{ files: Map<string, string>; modules: string[] }> {
  const files = new Map<string, string>()
  const modules: string[] = []
  for await (const { path, name } of filesBelow(worktree, modules)) {
    const at = WATCHED.test(name) ? statSync(path, { throwIfNoEntry: false }) : undefined
    if (at) files.set(path, stampOf(at))
  }
  return { files, modules }
}

/** A folder of installed packages, of another program's files, or of compiled Python. */
const isLeftOut = (name: string) => name === 'node_modules' || name === '__pycache__' || name.startsWith('.')

/** A folder that holds one of these is a git worktree or a repository of its own, or a virtual environment. */
const APART = ['.git', 'pyvenv.cfg']

/** Whether a file at this path would be among the project's, whatever of its folders is there. */
export function isCovered(path: string, root: string): boolean {
  if (!isNamedInside(path, root)) return false
  const folders = relative(root, dirname(path)).split(sep).filter(Boolean)
  return folders.every((name, at) => !isLeftOut(name) && !APART.some(mark => existsSync(join(root, ...folders.slice(0, at + 1), mark))))
}

/** With `modules` it also looks in folders whose name starts with a dot, and puts there each `node_modules` it leaves out. */
async function* filesBelow(root: string, modules?: string[]): AsyncGenerator<{ path: string; name: string }> {
  const folders = [root]
  for (let folder = folders.pop(); folder !== undefined; folder = folders.pop()) {
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => [])
    if (folder !== root && entries.some(({ name }) => APART.includes(name))) continue
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules') modules?.push(join(folder, entry.name))
        else if (!isLeftOut(entry.name) || (modules && entry.name.startsWith('.') && entry.name !== '.git')) folders.push(join(folder, entry.name))
      }
      if (entry.isFile()) yield { path: join(folder, entry.name), name: entry.name }
    }
  }
}
