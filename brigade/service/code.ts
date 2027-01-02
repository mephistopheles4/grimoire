// The Brigade service's code tools (docs/spec/brigade-service/03-modules.md
// and brigade-service C39 to C45): which file a caller may ask about, where its symbol is, and what each tool
// answers. What they write is in ./edits.ts.

import { statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, normalize, relative, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { samePath } from '../start.ts'
import { holdingWorktree, isInside, ownFile, realPath } from './checkout.ts'
import { editsOf, moveTo, newPlace, withWrites, writeAll } from './edits.ts'
import type { Changes, Edit, Write } from './edits.ts'
import { openFiles } from './files.ts'
import { fixesAt, fixesOfFile } from './fixes.ts'
import type { Fix } from './fixes.ts'
import { isCovered, isLanguage, languageOf, lineEndsOf, openLanguageServers, projectRoot, textOf } from './language-servers.ts'
import type { Language, NotRun, Ready } from './language-servers.ts'
import { isLocal, isNetwork, localPath } from './local-files.ts'
import { NoAnswer, pathOf } from './lsp.ts'
import type { ClientOptions, Location, Position, Range } from './lsp.ts'
import type { npmInstall } from './npm.ts'
import type { JsonRpcModule } from './mcp-types.ts'
import type { Answer, Args, Caller, Members } from './members.ts'
import { CLAUDE_CODE } from './names.ts'
import type { Settings } from './names.ts'
import { PLATFORM } from './ports.ts'
import { problemsOf } from './problems.ts'
import type { Problem } from './problems.ts'
import { isTrusted } from './trust.ts'
import { mayRun, typescriptOf } from './typescript.ts'
import type { Typescript } from './typescript.ts'
import { CODE_REFUSALS, refuse, Refused, REFUSALS } from './words.ts'

const PATH = 'a full path, or one from your own worktree or chat folder.'
const FILE = { file: { type: 'string', description: `File: ${PATH}` } }
const SYMBOL = {
  ...FILE,
  line: { type: 'integer', minimum: 1, description: 'Line from 1.' },
  symbol: { type: 'string', description: "The symbol's whole text, as it stands on that line." },
  occurrence: { type: 'integer', minimum: 1, description: 'Which match on that line, from 1. Default 1.' },
}
const READ_SYMBOL = {
  ...SYMBOL,
  line: { type: 'integer', minimum: 1, description: 'Line from 1; optional. If omitted or wrong, found in file.' },
}

const tool = (name: string, description: string, properties: object, optional: string[] = [], annotations?: object) => ({
  name,
  description,
  inputSchema: { type: 'object', properties, required: Object.keys(properties).filter(key => !optional.includes(key)), additionalProperties: false },
  ...(annotations ? { annotations } : {}),
})

const FOR = 'For TypeScript, JavaScript and Python.'
const WHERE = 'Outside your own worktree it works only in a git checkout that the owner trusts in your app.'
const SEARCHED = "The project is the nearest folder above the file with a tsconfig.json, package.json or pyproject.toml. node_modules, virtual environments and folders whose name starts with a dot are not searched."

/** What `code_symbol` answers, each with what a server says in its answer to `initialize` when it can. */
const KINDS = { definition: 'definitionProvider', about: 'hoverProvider', implementations: 'implementationProvider', callers: 'callHierarchyProvider', calls: 'callHierarchyProvider' }

const INSTALL = 'install_language_server'
/** What a client can go by when it asks its user before a call. */
const READS_ONLY = { readOnlyHint: true }

export const CODE_TOOLS = [
  tool('code_diagnostics', `Use it before and after you edit a file, to see its errors and warnings as an IDE shows them, from its language server. ${FOR}`, { ...FILE, fixes: { type: 'boolean', description: 'Also list the fixes for code_fix.' } }, ['fixes'], READS_ONLY),
  tool('code_references', `Use it before you change a symbol, to find every reference to it in its project, from its language server. ${FOR} ${SEARCHED}`, READ_SYMBOL, ['line', 'occurrence'], READS_ONLY),
  tool(
    'code_symbol',
    `Use it to follow a symbol as an IDE does, not by a text search: see who calls a function before you change it, what it calls, where a symbol is defined, its type and documentation, or what implements an interface. ${FOR}`,
    {
      ...READ_SYMBOL,
      kind: {
        type: 'string',
        enum: Object.keys(KINDS),
        description: 'definition: where it is defined. about: its type and documentation. implementations: what implements it. callers: who calls it, with the line of each call. calls: what it calls.',
      },
    },
    ['line', 'occurrence'],
    READS_ONLY,
  ),
  tool(
    'code_find',
    `Use it when you know a symbol's name, or how it or a word in it starts, and not its file: it finds where the project defines it, with its kind. ${FOR}`,
    {
      file: { type: 'string', description: `Any source file of the project: ${PATH}` },
      name: { type: 'string', description: 'The name, or the start of it or of a word in it, such as count for totalCount. Small letters find capitals too.' },
    },
    [],
    READS_ONLY,
  ),
  tool(
    'code_rename',
    `Use it to rename a symbol everywhere in its project: it writes the files. ${WHERE} It changes nothing when one edit would be outside the file's checkout or in a link. It starts at the symbol's definition: asked at { name } = object, it renames the object's property. ${FOR} ${SEARCHED}`,
    { ...SYMBOL, new_name: { type: 'string', description: 'The new name: one identifier.' } },
    ['occurrence'],
  ),
  tool(
    'code_fix',
    `Use it to repair a problem as an IDE's quick fix does, such as a missing import, or to organize a file's imports: it writes the files. Ask code_diagnostics with fixes first. ${WHERE}`,
    {
      ...FILE,
      title: { type: 'string', description: "The fix's title, as listed." },
      line: { type: 'integer', minimum: 1, description: "Its problem's line, as listed. Leave it out for a fix of the whole file." },
      column: { type: 'integer', minimum: 1, description: "Its problem's column." },
    },
    ['line', 'column'],
  ),
  tool(
    'code_move',
    `Use it to move or rename a TypeScript or JavaScript file: it updates the imports that name it and its own. ${WHERE}`,
    { ...FILE, new_path: { type: 'string', description: 'Its new path, in the same project. Missing folders are made.' } },
  ),
  tool(
    INSTALL,
    "Use it when a code tool says that a language server is missing, or to update one to the latest version. It downloads packages from npm into the service's own folder, and the code tools then run them; no version is pinned and no install script runs. If your rules say the owner must allow a download, ask the owner first. It can take minutes, and goes on when your call times out. The language's running servers stop.",
    { language: { type: 'string', enum: ['typescript', 'python'], description: 'typescript is for JavaScript too.' } },
  ),
]

/** The tools that write files. */
const WRITES = ['code_rename', 'code_fix', 'code_move']

export type Code = {
  call(tool: string, caller: Caller, args: Args): Promise<Answer>
  /** A file whose problems this caller may ask for, by its full path, or undefined for any other. */
  reading(caller: Caller, path: string): Asked | undefined
  use<T>(asked: Asked, work: (server: Ready) => Promise<T>, ms: number): Promise<{ value: T } | { not: NotRun }>
  /** A file's name in an answer: from the top of the caller's own worktree, or its full path when it is in another. */
  shown(asked: Asked): string
  /** Which TypeScript answered, when that is not the project's own. */
  answeredBy(asked: Asked, server: Ready): string[]
  /** Ends every language server. */
  close(): void
}

/** A place that a server's answer names. With a `name`, its range can start before that. `says` goes before the line's text. */
type Found = Location & { name?: string; says?: string }
/** A function, a class or a whole file in an answer about calls. */
type CallItem = { name: string; kind: number; uri: string; selectionRange: Range }

/** One call that passed its checks. `worktree` is the file's checkout, the caller's own or another. It and `file` are real paths. `typescript` is what the project has, and `own` is the same when this call may run it. `place` is where a move goes. */
export type Asked = { worktree: string; isOwn: boolean; file: string; root: string; language: Language; typescript?: Typescript; own?: Typescript; place?: string; isMove?: boolean; args: Args }

/** TypeScript's two errors that ask for `@types/node`. */
const NO_NODE = [2580, 2591]

const MAX_LINES = 200
const MAX_LINE = 200
const MAX_MESSAGE = 500
const MAX_ABOUT = 4000
/** Maximum matches checked with `textDocument/definition` when a read-only symbol line is omitted or wrong. */
const MAX_RESOLVE = 20
/** TypeScript 7 gives no more symbols than this, and does not say that there are more. */
const MAX_NATIVE_FOUND = 256

export const LANGUAGE_NAMES = { typescript: 'TypeScript', python: 'Python' }
/** The protocol's kinds of symbols, from 1. */
const SYMBOL_KINDS = 'file module namespace package class method property field constructor enum interface function variable constant string number boolean array object key null enum-member struct event operator type-parameter'.split(' ')

const IDENTIFIER = { typescript: /^#?[$_\p{ID_Start}][$\p{ID_Continue}]*$/u, python: /^[_\p{ID_Start}]\p{ID_Continue}*$/u }
const counted = (count: number, one: string) => `${count === 0 ? 'no' : count} ${one}${count === 1 ? '' : 's'}`
const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1

/** The file that a caller names, and its checkout. Nothing on disk is looked at before the path is known to be local. */
function fileOf(given: string, own: string | undefined): { file: string; worktree: string; isOwn: boolean } {
  if (own === undefined && !isAbsolute(given)) return refuse(CODE_REFUSALS.fullPath)
  const path = localPath(given, own) ?? refuse(CODE_REFUSALS.notLocal)
  if (own !== undefined) {
    const worktree = realPath(own)
    const file = ownFile(path, worktree)
    if (file !== undefined) return { file, worktree, isOwn: true }
  }
  let file: string
  try {
    file = realPath(path)
  } catch {
    return refuse(CODE_REFUSALS.file)
  }
  if (!isLocal(file)) return refuse(CODE_REFUSALS.elsewhere)
  if (!statSync(file).isFile()) return refuse(CODE_REFUSALS.file)
  return { file, worktree: holdingWorktree(dirname(file)) ?? refuse(CODE_REFUSALS.noCheckout), isOwn: false }
}

/** How long a client may take to name its folders. One answers at once. */
const ROOTS_MS = 2000

/** The local folders that a client's answer to `roots/list` names. */
function rootsOf(answer: unknown): string[] {
  const roots = (answer as { roots?: unknown } | undefined)?.roots
  if (!Array.isArray(roots)) return []
  return roots.flatMap(root => {
    const uri = (root as { uri?: unknown } | null)?.uri
    if (typeof uri !== 'string' || !uri.startsWith('file:')) return []
    try {
      const path = fileURLToPath(uri)
      return isLocal(path) && !isNetwork(path) ? [path] : []
    } catch {
      return []
    }
  })
}

/** A short path's way down from a folder, or a refusal when it starts by going up. */
function wayDown(given: string, refusal: string): string {
  const way = normalize(given)
  return way === '..' || way.startsWith(`..${sep}`) ? refuse(refusal) : way
}

const isShort = (given: unknown): given is string => typeof given === 'string' && !isAbsolute(given) && !isNetwork(given)

/**
 * The short paths of a caller with no worktree of its own, as full paths, from the folders its client names (MCP roots).
 * `file` is taken from the one folder that holds a file by it, and a move's `new_path` from that same folder. A path
 * that leads out of its folder, by its spelling or by a link, is refused. Any other input stays as it is.
 */
async function fromRoots(who: Caller, args: Args, own: string | undefined): Promise<Args> {
  if (own !== undefined || !who.offersRoots || !who.askClient || !(isShort(args.file) || isShort(args.new_path))) return args
  const roots = rootsOf(await who.askClient('roots/list', ROOTS_MS))
  if (roots.length === 0) return args
  let root: string | undefined
  let file = args.file
  if (isShort(file)) {
    const way = wayDown(file, CODE_REFUSALS.outsideRoots)
    /** Each file found, by its real path, with its folder. */
    const found: { real: string; root: string }[] = []
    for (const one of roots) {
      let real: string
      try {
        real = realPath(join(one, way))
        if (!statSync(real).isFile()) continue
      } catch {
        continue
      }
      if (!isInside(real, realPath(one))) return refuse(CODE_REFUSALS.outsideRoots)
      if (!found.some(was => samePath(was.real, real, PLATFORM))) found.push({ real, root: one })
    }
    if (found.length === 0) return refuse(CODE_REFUSALS.notInRoots)
    if (found.length > 1) return refuse(CODE_REFUSALS.twoRoots)
    root = found[0].root
    file = join(root, way)
  } else if (typeof file === 'string' && isLocal(file)) {
    // The innermost folder that holds it, when one holds another.
    root = roots.filter(one => isInside(file as string, one)).sort((a, b) => b.length - a.length)[0]
  }
  // A short new_path with no folder that holds the file stays short, and is refused as before.
  const isMoved = isShort(args.new_path) && root !== undefined
  return { ...args, file, ...(isMoved ? { new_path: join(root!, wayDown(args.new_path as string, CODE_REFUSALS.newPath)) } : {}) }
}

/** `rpc` is the pinned vscode-jsonrpc the language servers are spoken to with. `home` is for a test: the folder that holds the apps' lists of trusted folders. So are `processes` and `npm`, which stand in for the servers' programs and for npm's install of them. */
export function openCode({ folder, settings, reachOf, rpc, home = homedir(), processes, npm }: { folder: string; settings: Settings; reachOf: Members['reachOf']; rpc: JsonRpcModule; home?: string; processes?: ClientOptions['processes']; npm?: typeof npmInstall }): Code {
  const files = openFiles(folder)
  const servers = openLanguageServers({ tools: join(folder, 'tools'), settings, failed: files.error, rpc, processes, npm })

  function check(tool: string, who: Caller, args: Args): Asked {
    if (!settings.languageServers) return refuse(CODE_REFUSALS.off)
    const reach = reachOf(who)
    if ('refused' in reach) return refuse(reach.refused)
    const { properties, required } = CODE_TOOLS.find(({ name }) => name === tool)!.inputSchema
    const isKnown = Object.keys(args).every(key => key in properties) && required.every(key => key in args)
    const isKind = !('kind' in properties) || (typeof args.kind === 'string' && Object.hasOwn(KINDS, args.kind))
    const isName = !('name' in properties) || (typeof args.name === 'string' && args.name !== '')
    const isFix = !('title' in properties) || (typeof args.title === 'string' && (args.line === undefined ? args.column === undefined : isCount(args.line) && isCount(args.column)))
    const isPlace = !('new_path' in properties) || typeof args.new_path === 'string'
    const isReadSymbol = !WRITES.includes(tool) && 'symbol' in properties
    const isLine = isCount(args.line) || (isReadSymbol && args.line === undefined && args.occurrence === undefined)
    const isSymbol = !('symbol' in properties) || (isLine && typeof args.symbol === 'string' && args.symbol !== '' && (args.occurrence === undefined || isCount(args.occurrence)))
    if (!isKnown || typeof args.file !== 'string' || !isKind || !isName || !isSymbol || !isFix || !isPlace || !['undefined', 'boolean'].includes(typeof args.fixes)) return refuse(CODE_REFUSALS.input)

    const { file, worktree, isOwn } = fileOf(args.file, reach.own)
    const language = languageOf(file) ?? refuse(CODE_REFUSALS.language)
    const root = projectRoot(file, worktree, language) ?? refuse(CODE_REFUSALS.noMarker)
    if (tool === 'code_rename') {
      const { symbol, new_name: name } = args as { symbol: string; new_name: unknown }
      // Only a private name starts with #, and it stays one.
      if (typeof name !== 'string' || !IDENTIFIER[language].test(name) || name.startsWith('#') !== symbol.startsWith('#')) return refuse(CODE_REFUSALS.newName)
    }
    if (WRITES.includes(tool)) {
      const top = `The checkout's top is ${worktree}.`
      if (!isOwn && !reach.app) return refuse(CODE_REFUSALS.noList, top)
      if (!isOwn && !isTrusted(worktree, reach.app!, home)) return refuse(CODE_REFUSALS.untrusted, top)
    }
    // An app can keep such a folder from its own chat, as Codex keeps `.codex`, and the service is in no sandbox.
    if (['code_fix', 'code_move'].includes(tool) && !isCovered(file, worktree)) return refuse(CODE_REFUSALS.leftOut)
    const isMove = tool === 'code_move'
    const place = isMove ? newPlace(args.new_path as string, reach.own, { file, worktree, root, language }) : undefined
    const typescript = language === 'typescript' ? typescriptOf(root, worktree) : undefined
    // An agent that the owner named can have Claude Code inside.
    const isClaudeCode = who.client === CLAUDE_CODE && !who.host && (!who.member || who.member.record.harness === CLAUDE_CODE)
    const asker = { isClaudeCode, folder: who.folder, own: reach.own }
    const own = typescript?.program && mayRun(worktree, asker, home) ? typescript : undefined
    return { worktree, isOwn, file, root, language, typescript, own, place, isMove, args }
  }

  const named = ({ worktree }: Asked, path: string) => relative(worktree, path).split(sep).join('/')

  const answeredBy = ({ typescript: has }: Asked, { typescript, isInstead }: Ready) =>
    has && typescript && (isInstead || has.version !== typescript.version) ? [`Answered by the service's TypeScript ${typescript.version}. The project has ${has.version}${isInstead ? ', which did not start' : ''}.`] : []

  /** What an answer can't know, in a line each. */
  const limits = (asked: Asked, server: Ready) => [
    ...answeredBy(asked, server),
    ...(server.isPartial ? ['The project has more source files, or larger ones, than its language server was given, so some may be missing here.'] : []),
    ...(asked.language === 'python' && !settings.pythonInterpreter ? [noInterpreter(server.environment)] : []),
  ]

  const noInterpreter = (environment: string | undefined) =>
    environment
      ? `No Python interpreter is set in the settings. Installed packages were looked for in the project's ${environment}, or in the environment its pyright settings name.`
      : 'No Python interpreter is set in the settings, so packages outside the project may be unknown.'

  const listed = (lines: string[], more = 'more') => [...lines.slice(0, MAX_LINES), ...(lines.length > MAX_LINES ? [`${lines.length - MAX_LINES} ${more} are left out.`] : [])]

  const projectOf = (asked: Asked) => (asked.root === asked.worktree ? 'the project at the top of the worktree' : `the project ${named(asked, asked.root)}`)

  const unsearched = (asked: Asked) => (asked.root === asked.worktree ? [] : ['Files of the worktree outside that project were not searched.'])

  async function diagnostics(asked: Asked, server: Ready): Promise<string> {
    const problems = await problemsOf(asked.file, asked.language, server)
    const name = named(asked, asked.file)
    const first = `${name} has ${counted(problems.length, 'problem')}.`
    const print = (problem: Problem) => printed(name, problem, MAX_MESSAGE)
    const needsTypes = server.lacksNodeTypes && problems.some(({ code }) => NO_NODE.includes(Number(code)))
    const last = [...limits(asked, server), ...(needsTypes ? ["The service has no types of Node, so errors about Node's names may not be real. install_language_server with typescript installs them."] : [])]
    if (!asked.args.fixes) return [first, ...listed(problems.map(print)), ...last].join('\n')

    const lines: string[] = []
    let shown = 0
    const titles = (found: Fix[]) => found.map(({ title }) => `  fix: ${title}`)
    for (const here of Map.groupBy(problems, ({ start }) => `${start.line}:${start.column}`).values()) {
      // Each place is a question of its own, and nobody waits for a late answer.
      if (lines.length >= MAX_LINES || server.isLate()) break
      lines.push(...here.map(print), ...titles(await fixesAt(asked.file, here, server)))
      shown += here.length
    }
    const whole = titles(await fixesOfFile(asked.file, textOf(asked.file), server))
    return [
      first,
      ...lines,
      ...(shown < problems.length ? [`${problems.length - shown} more are left out.`] : []),
      ...(whole.length > 0 ? ['For the whole file, with no line and column:', ...whole] : []),
      ...(whole.length === 0 && lines.length === shown ? [noFix(asked)] : []),
      ...last,
    ].join('\n')
  }

  const noFix = ({ language }: Asked) => `The language server for ${LANGUAGE_NAMES[language]} offers no fix here.`

  /** The places of an answer that the checkout holds, in the answer's order, and how many it does not hold. */
  function placesOf(asked: Asked, found: Found[]) {
    const files = new Map<string, { path: string; lines: string[] } | undefined>()
    const fileAt = (uri: string) => {
      const path = pathOf(uri)
      const real = path === undefined ? undefined : ownFile(path, asked.worktree)
      return real === undefined ? undefined : { path: named(asked, real), lines: linesOf(textOf(real)) }
    }
    const places = found.flatMap(({ uri, range, name, says }) => {
      if (!files.has(uri)) files.set(uri, fileAt(uri))
      const file = files.get(uri)
      if (!file) return []
      const start = name === undefined ? range.start : startOf(name, range, file.lines)
      const text = (file.lines[start.line] ?? '').trim().slice(0, MAX_LINE)
      return [{ path: file.path, start, line: `${file.path}:${start.line + 1}:${start.character + 1} ${says === undefined ? '' : `${says}: `}${text}` }]
    })
    return { places, outside: found.length - places.length }
  }

  const sorted = (places: ReturnType<typeof placesOf>['places']) =>
    places.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.start.line - b.start.line || a.start.character - b.start.character)).map(({ line }) => line)

  const left = (outside: number, shown: number) => (outside > 0 ? [`${outside} ${shown > 0 ? 'more ' : ''}${outside === 1 ? 'is' : 'are'} outside the worktree.`] : [])

  async function references(asked: Asked, server: Ready): Promise<string> {
    const target = await resolveSymbol(asked, server)
    const found = ((await server.ask('textDocument/references', { ...target.at, context: { includeDeclaration: true } })) ?? []) as Location[]
    const { places, outside } = placesOf(asked, found)
    const count = places.length
    return [...(target.note ? [target.note] : []), `${asked.args.symbol} has ${count} ${count === 1 ? 'reference' : 'references'} in ${projectOf(asked)}.`, ...listed(sorted(places)), ...left(outside, count), ...unsearched(asked), ...limits(asked, server)].join('\n')
  }

  async function about(asked: Asked, server: Ready, target: { at: At; note?: string }): Promise<string> {
    const answer = (await server.ask('textDocument/hover', target.at)) as { contents?: { value?: string } } | null
    const text = (answer?.contents?.value ?? '').trim()
    const rest = text.length - MAX_ABOUT
    return [...(target.note ? [target.note] : []), text.slice(0, MAX_ABOUT) || `The language server says nothing about ${asked.args.symbol}.`, ...(rest > 0 ? [`${rest} more characters are left out.`] : []), ...limits(asked, server)].join('\n')
  }

  async function symbol(asked: Asked, server: Ready): Promise<string> {
    const { kind, symbol } = asked.args as { kind: keyof typeof KINDS; symbol: string }
    if (!server.can[KINDS[kind]]) return `The language server for ${LANGUAGE_NAMES[asked.language]} has no answer for ${kind}.`
    const target = await resolveSymbol(asked, server)
    if (kind === 'about') return about(asked, server, target)

    let found: Found[]
    if (kind === 'definition' || kind === 'implementations') found = await locationsOf(kind === 'definition' ? 'definition' : 'implementation', target.at, server)
    else {
      const items = await callItemsOf(target.at, server)
      if (items.length === 0) return [...(target.note ? [target.note] : []), `The language server finds no function, class or method at this ${symbol}. Where it is imported from a package, ask at a call of it.`, ...limits(asked, server)].join('\n')
      found = await (kind === 'callers' ? callersOf : callsOf)(items, server)
    }
    const { places, outside } = placesOf(asked, found)
    const count = places.length
    const first = {
      definition: `${symbol} has ${counted(count, 'definition')} in the worktree.`,
      implementations: `${symbol} has ${counted(count, 'implementation')} in ${projectOf(asked)}.`,
      callers: `${symbol} has ${count === 0 ? 'no callers' : `callers at ${counted(count, 'place')}`} in ${projectOf(asked)}.`,
      calls: `${symbol} calls ${count === 0 ? 'nothing' : counted(count, 'symbol')} in the worktree.`,
    }
    const isSearch = kind === 'implementations' || kind === 'callers'
    return [...(target.note ? [target.note] : []), first[kind], ...listed(sorted(places)), ...left(outside, count), ...(isSearch ? unsearched(asked) : []), ...limits(asked, server)].join('\n')
  }

  async function find(asked: Asked, server: Ready): Promise<string> {
    const name = asked.args.name as string
    const found = await symbolsNamed(name, asked.language, server)
    const { places, outside } = placesOf(asked, found)
    const count = places.length
    const isCut = server.typescript?.isNative === true && found.length >= MAX_NATIVE_FOUND
    const first = count === 0 ? 'No symbol matches' : count === 1 ? '1 symbol matches' : `${count}${isCut ? ' or more' : ''} symbols match`
    return [`${first} ${name} in ${projectOf(asked)}.`, ...listed(places.map(({ line }) => line), isCut ? 'or more' : 'more'), ...left(outside, count), ...unsearched(asked), ...limits(asked, server)].join('\n')
  }

  async function rename(asked: Asked, server: Ready): Promise<string> {
    const { symbol, new_name: newName } = asked.args as { symbol: string; new_name: string }
    const start = await definitionOf(asked, server)
    const changes = editsOf(await server.ask('textDocument/rename', { ...start.at, newName })) ?? refuse(CODE_REFUSALS.refused)
    if (changes.size === 0) return refuse(CODE_REFUSALS.refused)
    const isKept = ({ newText }: Edit) => newText !== newName
    const check = (path: string, _: string, edits: Edit[]) => {
      // A method that overrides one of another project, say: that project's other files are not searched.
      if (!isInside(path, asked.root)) return refuse(CODE_REFUSALS.definition)
      // The old name stays in the caller's own file, so this is a new name for an import.
      if (start.isMissed && samePath(path, asked.file, PLATFORM) && edits.some(isKept)) return refuse(CODE_REFUSALS.definition)
    }
    const writes = change(changes, asked, server, check, writeAll, symbol)
    const kept = [...changes.values()].flat().filter(isKept).length
    return [
      `Renamed ${symbol} to ${newName}: ${editsIn(writes)}, in ${projectOf(asked)}.`,
      ...changed(asked, writes),
      ...(kept > 0 ? [`${kept} of the edits ${kept === 1 ? 'keeps' : 'keep'} ${symbol} as the name others use there, as in "${newName} as ${symbol}" or "${symbol}: ${newName}".`] : []),
      ...unsearched(asked),
      ...(asked.language === 'python' ? ['In Python, a method that overrides one outside the project is renamed here alone, leaving its base class unchanged.'] : []),
      ...limits(asked, server),
    ].join('\n')
  }

  const editsIn = (writes: Write[]) => `${counted(writes.reduce((sum, { count }) => sum + count, 0), 'edit')} in ${counted(writes.length, 'file')}`
  const changed = (asked: Asked, writes: Write[]) => listed(writes.map(({ path, count }) => `${named(asked, path)}: ${count}`).sort())

  /** Makes a server's changes, when every file passes, and answers what was written. */
  function change(changes: Changes, asked: Asked, server: Ready, check: Parameters<typeof withWrites>[1]['check'], write: (writes: Write[]) => void, replaced?: string): Write[] {
    return withWrites(changes, { worktree: asked.worktree, lineEnds: lineEndsOf(server), replaced, check }, writes => {
      // The caller was told that nothing was changed.
      if (server.isLate()) return refuse(CODE_REFUSALS.slow)
      try {
        write(writes)
      } finally {
        server.sendAgain(writes.map(({ path }) => path))
      }
      return writes
    })
  }

  // An edit of a fix or a move names no old text, so it fits only the text that the server had.
  const asGiven = (asked: Asked, server: Ready) => (path: string, text: string) => {
    const isSame = server.hasText(path, text)
    if (isSame === undefined) return refuse(CODE_REFUSALS.notGiven, `It is ${named(asked, path)}.`)
    if (isSame) return
    server.sendAgain([path])
    refuse(CODE_REFUSALS.stale)
  }

  async function fix(asked: Asked, server: Ready): Promise<string> {
    const { title, line, column } = asked.args as { title: string; line?: number; column?: number }
    const here = line === undefined ? undefined : (await problemsOf(asked.file, asked.language, server)).filter(({ start }) => start.line === line && start.column === column)
    if (here?.length === 0) return refuse(CODE_REFUSALS.noProblem)
    const offered = here ? await fixesAt(asked.file, here, server) : await fixesOfFile(asked.file, textOf(asked.file), server)
    const chosen = offered.find(one => one.title === title)
    if (!chosen) return refuse(CODE_REFUSALS.notOffered, offered.length > 0 ? ['It offers:', ...offered.map(one => one.title)].join('\n') : noFix(asked))
    const writes = change(chosen.changes, asked, server, asGiven(asked, server), writeAll)
    return [`Applied ${title}: ${editsIn(writes)}.`, ...changed(asked, writes), ...limits(asked, server)].join('\n')
  }

  async function move(asked: Asked, server: Ready): Promise<string> {
    const { workspace } = server.can as { workspace?: { fileOperations?: { willRename?: unknown } } }
    if (!workspace?.fileOperations?.willRename) return refuse(CODE_REFUSALS.noMove)
    const place = asked.place!
    const [oldUri, newUri] = [asked.file, place].map(path => pathToFileURL(path).href)
    const changes = editsOf(await server.ask('workspace/willRenameFiles', { files: [{ oldUri, newUri }] })) ?? refuse(CODE_REFUSALS.refused)
    // It moves with no edit too.
    if (!changes.has(oldUri)) changes.set(oldUri, [])
    const isMoved = ({ path }: Write) => path === asked.file
    const writes = change(changes, asked, server, asGiven(asked, server), all => moveTo(place, all.find(isMoved)!, all.filter(one => !isMoved(one)), asked.worktree))
    const updated = writes.filter(({ count }) => count > 0).map(one => (isMoved(one) ? { ...one, path: place } : one))
    return [`Moved ${named(asked, asked.file)} to ${named(asked, place)}. ${updated.length === 0 ? 'No import had to change' : `Imports changed: ${editsIn(updated)}`}, in ${projectOf(asked)}.`, ...changed(asked, updated), ...unsearched(asked), ...limits(asked, server)].join('\n')
  }

  const TOOLS: { [tool: string]: (asked: Asked, server: Ready) => Promise<string> } = { code_diagnostics: diagnostics, code_references: references, code_symbol: symbol, code_find: find, code_rename: rename, code_fix: fix, code_move: move }

  async function install(who: Caller, args: Args): Promise<Answer> {
    if (!settings.languageServers) return { refused: CODE_REFUSALS.off }
    const reach = reachOf(who)
    if ('refused' in reach) return reach
    const { language } = args
    if (!isLanguage(language) || Object.keys(args).length !== 1) return { refused: CODE_REFUSALS.installLanguage }
    const given = await servers.install(language)
    if ('not' in given) return { refused: CODE_REFUSALS[given.not] }
    return { text: `Installed for ${language === 'python' ? 'Python' : 'TypeScript and JavaScript'}: ${given.installed.join(', ')}.` }
  }

  function notRun(why: NotRun, language: Language): string {
    return why === 'missing' ? (language === 'python' ? CODE_REFUSALS.noPyright : CODE_REFUSALS.noTypescript) : CODE_REFUSALS[why]
  }

  return {
    async call(tool, who, args) {
      try {
        if (tool === INSTALL) return await install(who, args)
        // A caller that check refuses anyway asks its client nothing first.
        const reach = reachOf(who)
        const isRefused = 'refused' in reach || !settings.languageServers
        const asked = check(tool, who, isRefused ? args : await fromRoots(who, args, reach.own))
        const given = await servers.use(asked, asked.file, server => TOOLS[tool](asked, server))
        if ('not' in given) return { refused: notRun(given.not, asked.language) }
        return { text: asked.isOwn ? given.value : `Paths are from the top of the worktree ${asked.worktree}.\n${given.value}` }
      } catch (problem) {
        if (problem instanceof Refused) return { refused: problem.message, more: problem.more }
        files.error(`tool ${tool}`, problem, who.member?.record.id)
        return { refused: problem instanceof NoAnswer ? CODE_REFUSALS[problem.why] : REFUSALS.service }
      }
    },
    reading(who, path) {
      try {
        return check('code_diagnostics', who, { file: path })
      } catch (problem) {
        if (problem instanceof Refused) return undefined
        throw problem
      }
    },
    use: (asked, work, ms) => servers.use(asked, asked.file, work, ms),
    shown: asked => (asked.isOwn ? named(asked, asked.file) : asked.file.split(sep).join('/')),
    answeredBy,
    close: servers.close,
  }
}

/** A problem in one line, with at most `max` characters of what it says. */
export const printed = (name: string, { start: { line, column }, severity, code, text }: Problem, max: number) =>
  `${name}:${line}:${column} ${severity}: ${text.replace(/\s+/g, ' ').slice(0, max)}${code === undefined ? '' : ` (${code})`}`

export const linesOf = (text: string) => text.split(/\r\n|\r|\n/)

/** Where a symbol starts on a line, each time that it is a whole word there. */
function wordsIn(text: string, symbol: string): number[] {
  const isWord = (character: string | undefined) => character !== undefined && /[$\p{ID_Continue}]/u.test(character)
  const starts: number[] = []
  for (let at = text.indexOf(symbol); at >= 0; at = text.indexOf(symbol, at + 1)) {
    const isCutOff = (isWord(symbol[0]) && isWord(text[at - 1])) || (isWord(symbol.at(-1)) && isWord(text[at + symbol.length]))
    if (!isCutOff) starts.push(at)
  }
  return starts
}

/** Where the caller's symbol is, as a whole word on its line. */
function symbolAt({ file, args }: Asked): { textDocument: { uri: string }; position: Position } {
  const line = (args.line as number) - 1
  const starts = wordsIn(linesOf(textOf(file))[line] ?? '', args.symbol as string)
  const character = starts[((args.occurrence as number | undefined) ?? 1) - 1] ?? refuse(CODE_REFUSALS.symbol)
  return { textDocument: { uri: pathToFileURL(file).href }, position: { line, character } }
}

/** Canonical identity of a symbol's definition locations, or undefined if unresolved. */
function defKey(locs: Location[]): string | undefined {
  if (locs.length === 0) return undefined
  return [...new Set(locs.map(({ uri, range }) => `${uri}:${range.start.line}:${range.start.character}`))].sort().join('|')
}

/** Where a read-only tool's symbol is: exact when `line` matches, else found in the file if unambiguous. */
async function resolveSymbol(asked: Asked, server: Ready): Promise<{ at: At; note?: string }> {
  const { file, args } = asked
  const sym = args.symbol as string
  const uri = pathToFileURL(file).href
  const lines = linesOf(textOf(file))
  const givenLine = args.line as number | undefined

  if (givenLine !== undefined) {
    const starts = wordsIn(lines[givenLine - 1] ?? '', sym)
    if (starts.length > 0) {
      const character = starts[((args.occurrence as number | undefined) ?? 1) - 1] ?? refuse(CODE_REFUSALS.symbol)
      return { at: { textDocument: { uri }, position: { line: givenLine - 1, character } } }
    }
  }

  const all: Position[] = []
  for (let line = 0; line < lines.length; line++) {
    for (const character of wordsIn(lines[line], sym)) all.push({ line, character })
  }
  if (all.length === 0) return refuse(CODE_REFUSALS.symbolMissing)

  const noteFor = (pos: Position) =>
    givenLine === undefined ? `Found ${sym} on line ${pos.line + 1}.` : `${sym} was not on line ${givenLine}; used line ${pos.line + 1}.`

  if (all.length === 1) return { at: { textDocument: { uri }, position: all[0] }, note: noteFor(all[0]) }

  // Multiple matches: pick the nearest (or first with no line) only when every match resolves to the same definition.
  const canCheck = Boolean(server.can.definitionProvider) && all.length <= MAX_RESOLVE
  let same = canCheck
  let firstKey: string | undefined
  if (canCheck) {
    for (const position of all) {
      const key = defKey(await locationsOf('definition', { textDocument: { uri }, position }, server))
      if (key === undefined) {
        same = false
        break
      }
      if (firstKey === undefined) firstKey = key
      else if (key !== firstKey) {
        same = false
        break
      }
    }
  }

  if (same) {
    const chosen =
      givenLine === undefined
        ? all[0]
        : all.reduce((best, pos) => (Math.abs(pos.line - (givenLine - 1)) < Math.abs(best.line - (givenLine - 1)) ? pos : best))
    return { at: { textDocument: { uri }, position: chosen }, note: noteFor(chosen) }
  }

  const fileName = relative(asked.worktree, file).split(sep).join('/')
  const shown = all.slice(0, MAX_LINES).map(pos => `${fileName}:${pos.line + 1}:${pos.character + 1} ${(lines[pos.line] ?? '').trim().slice(0, MAX_LINE)}`)
  if (all.length > MAX_LINES) shown.push(`${all.length - MAX_LINES} more are left out.`)
  return refuse(CODE_REFUSALS.symbolAmbiguous, ['Matches in file:', ...shown].join('\n'))
}

// From a file that imports a symbol, TypeScript renames it in that file alone, with
// an "as" in the import. Asked at the definition, it renames the symbol itself.
// A definition in another project is refused: that project's other files are not
// searched. `isMissed`: the worktree holds the definition, but by another name.
async function definitionOf(asked: Asked, server: Ready): Promise<{ at: ReturnType<typeof symbolAt>; isMissed: boolean }> {
  const here = symbolAt(asked)
  if (asked.language !== 'typescript') return { at: here, isMissed: false }
  const found = ((await server.ask('textDocument/definition', here)) ?? []) as Location | Location[]
  let isMissed = false
  let isElsewhere = false
  for (const { uri, range } of [found].flat()) {
    const path = pathOf(uri)
    const real = path === undefined ? undefined : ownFile(path, asked.worktree)
    if (real === undefined) continue
    const name = linesOf(textOf(real))[range.start.line]?.slice(range.start.character, range.end.character)
    if (name !== asked.args.symbol) isMissed = true
    else if (!isInside(real, asked.root)) isElsewhere = true
    else return { at: { textDocument: { uri: pathToFileURL(real).href }, position: range.start }, isMissed: false }
  }
  return isElsewhere ? refuse(CODE_REFUSALS.definition) : { at: here, isMissed }
}

/** Where a name stands in its declaration, which can start with a keyword or a decorator. */
function startOf(name: string, { start, end }: Range, lines: string[]): Position {
  for (let line = start.line; line <= end.line; line++) {
    const character = wordsIn(lines[line] ?? '', name).find(at => line > start.line || at >= start.character)
    if (character !== undefined) return { line, character }
  }
  return start
}

type At = ReturnType<typeof symbolAt>

const locationsOf = async (what: 'definition' | 'implementation', at: At, server: Ready) => [((await server.ask(`textDocument/${what}`, at)) ?? []) as Location | Location[]].flat()

/** The functions, classes and methods that a symbol stands for. */
async function callItemsOf(here: At, server: Ready): Promise<CallItem[]> {
  const prepare = async (at: At) => ((await server.ask('textDocument/prepareCallHierarchy', at)) ?? []) as CallItem[]
  const items = await prepare(here)
  if (items.length > 0) return items
  // At an import TypeScript knows none, and at the definition it does.
  for (const { uri, range } of await locationsOf('definition', here, server)) items.push(...(await prepare({ textDocument: { uri }, position: range.start })))
  return items
}

/** An import can lead to a definition for each form of an overloaded function, and each of them has all the calls. */
const unique = (found: Found[]) => [...new Map(found.map(one => [JSON.stringify([one.uri, one.range.start]), one])).values()]

async function callersOf(items: CallItem[], server: Ready): Promise<Found[]> {
  const found: Found[] = []
  for (const item of items) {
    const answer = ((await server.ask('callHierarchy/incomingCalls', { item })) ?? []) as { from: CallItem; fromRanges: Range[] }[]
    for (const { from, fromRanges } of answer) {
      // A call in no function is one of the file, whose name can be its whole path.
      const says = ['file', 'module'].includes(SYMBOL_KINDS[from.kind - 1]) ? 'in no function' : `in ${from.name.slice(0, MAX_LINE)}`
      for (const range of fromRanges) found.push({ uri: from.uri, range, says })
    }
  }
  return unique(found)
}

async function callsOf(items: CallItem[], server: Ready): Promise<Found[]> {
  const found: Found[] = []
  for (const item of items) {
    const answer = ((await server.ask('callHierarchy/outgoingCalls', { item })) ?? []) as { to: CallItem }[]
    for (const { to } of answer) found.push({ uri: to.uri, range: to.selectionRange })
  }
  return unique(found)
}

// The server of TypeScript 6 and older looks only in what the settings file of one open
// file covers. TypeScript itself, asked with no file, looks in every part of the project.
async function symbolsNamed(name: string, language: Language, server: Ready): Promise<Found[]> {
  if (language === 'python' || server.typescript?.isNative) {
    const found = ((await server.ask('workspace/symbol', { query: name })) ?? []) as { name: string; kind: number; location: Location }[]
    return found.map(one => ({ ...one.location, name: one.name, says: SYMBOL_KINDS[one.kind - 1] }))
  }
  type Spot = { line: number; offset: number }
  const positionOf = ({ line, offset }: Spot) => ({ line: line - 1, character: offset - 1 })
  const answer = (await server.ask('workspace/executeCommand', { command: 'typescript.tsserverRequest', arguments: ['navto', { searchValue: name }] })) as {
    success?: boolean
    body?: { name: string; kind: string; file: string; start: Spot; end: Spot }[]
  } | null
  if (!answer?.success) throw new Error('navto was not answered.')
  // An address can spell a path that is not local as one that is, so such a path gets none.
  const uriOf = (file: string) => (isLocal(file) ? pathToFileURL(file).href : '')
  return (answer.body ?? []).map(one => ({ uri: uriOf(one.file), range: { start: positionOf(one.start), end: positionOf(one.end) }, name: one.name, says: one.kind }))
}
