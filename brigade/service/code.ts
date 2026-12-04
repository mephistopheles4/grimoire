// The Brigade service's code tools (docs/spec/0017-brigade-service.md, S6.2, S6.3
// and S6.6, and docs/spec/0025-code-tools-in-every-chat.md): which file a caller may ask about, where its symbol is, and what each tool
// answers. A rename is applied here, after each edit's file is checked.

import { closeSync, fstatSync, ftruncateSync, lstatSync, openSync, readFileSync, statSync, writeSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { samePath } from '../start.ts'
import { holdingWorktree, isInside, ownFile, realPath } from './checkout.ts'
import { openFiles } from './files.ts'
import { isLanguage, languageOf, openLanguageServers, projectRoot, textOf } from './language-servers.ts'
import type { Language, NotRun, Ready } from './language-servers.ts'
import { isLocal, localPath } from './local-files.ts'
import { NoAnswer } from './lsp.ts'
import type { Location, Position, Range } from './lsp.ts'
import type { Answer, Args, Caller, Members } from './members.ts'
import { CLAUDE_CODE } from './names.ts'
import type { Settings } from './names.ts'
import { PLATFORM } from './ports.ts'
import { problemsOf } from './problems.ts'
import type { Problem } from './problems.ts'
import { isTrusted } from './trust.ts'
import { mayRun, typescriptOf } from './typescript.ts'
import type { Typescript } from './typescript.ts'
import { CODE_REFUSALS, REFUSALS } from './words.ts'

const FILE = { file: { type: 'string', description: 'The file: a full path, or one from the top of your own worktree when your session has one.' } }
const SYMBOL = {
  ...FILE,
  line: { type: 'integer', minimum: 1, description: 'The line the symbol is on, from 1.' },
  symbol: { type: 'string', description: "The symbol's whole text, as it stands on that line." },
  occurrence: { type: 'integer', minimum: 1, description: 'Which of the symbol on that line, from 1. The first when left out.' },
}

const tool = (name: string, description: string, properties: object, optional: string[] = [], annotations?: object) => ({
  name,
  description,
  inputSchema: { type: 'object', properties, required: Object.keys(properties).filter(key => !optional.includes(key)), additionalProperties: false },
  ...(annotations ? { annotations } : {}),
})

const FOR = 'For TypeScript, JavaScript and Python, in a project with a tsconfig.json, a package.json or a pyproject.toml.'
const SEARCHED = "The project is the nearest folder above the file that holds one of those. node_modules, virtual environments and folders whose name starts with a dot are not searched."

/** What `code_symbol` answers, each with what a server says in its answer to `initialize` when it can. */
const KINDS = { definition: 'definitionProvider', about: 'hoverProvider', implementations: 'implementationProvider', callers: 'callHierarchyProvider', calls: 'callHierarchyProvider' }

const INSTALL = 'install_language_server'
/** What a client can go by when it asks its user before a call. */
const READS_ONLY = { readOnlyHint: true }

export const CODE_TOOLS = [
  tool('code_diagnostics', `Use it before and after you edit a file, to see its errors and warnings as an IDE shows them, from its language server. ${FOR}`, FILE, [], READS_ONLY),
  tool('code_references', `Use it before you change a symbol, to find every reference to it in its project, from its language server. ${FOR} ${SEARCHED}`, SYMBOL, ['occurrence'], READS_ONLY),
  tool(
    'code_symbol',
    `Use it to follow a symbol as an IDE does, not by a text search: see who calls a function before you change it, what it calls, where a symbol is defined, its type and documentation, or what implements an interface. ${FOR}`,
    {
      ...SYMBOL,
      kind: {
        type: 'string',
        enum: Object.keys(KINDS),
        description: 'definition: where it is defined. about: its type and documentation. implementations: what implements it. callers: who calls it, with the line of each call. calls: what it calls.',
      },
    },
    ['occurrence'],
    READS_ONLY,
  ),
  tool(
    'code_find',
    `Use it when you know a symbol's name, or how it or a word in it starts, and not its file: it finds where the project defines it, with its kind. ${FOR}`,
    {
      file: { type: 'string', description: 'Any source file of the project: a full path, or one from the top of your own worktree when your session has one.' },
      name: { type: 'string', description: 'The name, or the start of it or of a word in it, such as count for totalCount. Small letters find capitals too.' },
    },
    [],
    READS_ONLY,
  ),
  tool(
    'code_rename',
    `Use it to rename a symbol everywhere in its project: it writes the files. Outside your own worktree it works only in a git checkout that the owner trusts in your app. It changes nothing when one edit would be outside the file's checkout or in a link. It starts at the symbol's definition: asked at { name } = object, it renames the object's property. ${FOR} ${SEARCHED}`,
    { ...SYMBOL, new_name: { type: 'string', description: 'The new name: one identifier.' } },
    ['occurrence'],
  ),
  tool(
    INSTALL,
    "Use it when a code tool says that a language server is missing, or to update one to the latest version. It downloads packages from npm into the service's own folder, and the code tools then run them; no version is pinned and no install script runs. If your rules say the owner must allow a download, ask the owner first. It can take minutes, and goes on when your call times out. The language's running servers stop.",
    { language: { type: 'string', enum: ['typescript', 'python'], description: 'typescript is for JavaScript too.' } },
  ),
]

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

type Edit = { range: Range; newText: string }
/** One file of a rename, open since it was checked. */
type Write = { path: string; file: number; before: Buffer; after: Buffer; count: number }
/** A place that a server's answer names. With a `name`, its range can start before that. `says` goes before the line's text. */
type Found = Location & { name?: string; says?: string }
/** A function, a class or a whole file in an answer about calls. */
type CallItem = { name: string; kind: number; uri: string; selectionRange: Range }

/** One call that passed its checks. `worktree` is the file's checkout, the caller's own or another. It and `file` are real paths. `typescript` is what the project has, and `own` is the same when this call may run it. */
export type Asked = { worktree: string; isOwn: boolean; file: string; root: string; language: Language; typescript?: Typescript; own?: Typescript; args: Args }

const MAX_LINES = 200
const MAX_LINE = 200
const MAX_MESSAGE = 500
const MAX_ABOUT = 4000
/** TypeScript 7 gives no more symbols than this, and does not say that there are more. */
const MAX_NATIVE_FOUND = 256

export const LANGUAGE_NAMES = { typescript: 'TypeScript', python: 'Python' }
/** The protocol's kinds of symbols, from 1. */
const SYMBOL_KINDS = 'file module namespace package class method property field constructor enum interface function variable constant string number boolean array object key null enum-member struct event operator type-parameter'.split(' ')

const IDENTIFIER = { typescript: /^#?[$_\p{ID_Start}][$\p{ID_Continue}]*$/u, python: /^[_\p{ID_Start}]\p{ID_Continue}*$/u }
const counted = (count: number, one: string) => `${count === 0 ? 'no' : count} ${one}${count === 1 ? '' : 's'}`
const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1

/** A refusal in fixed words, from anywhere below a call. `more` goes to the caller alone, and into no record or log. */
class Refused extends Error {
  readonly more?: string
  constructor(why: string, more?: string) {
    super(why)
    this.more = more
  }
}
const refuse = (why: string, more?: string): never => {
  throw new Refused(why, more)
}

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

/** `home` is for a test: the folder that holds the apps' lists of trusted folders. */
export function openCode({ folder, settings, reachOf, home = homedir() }: { folder: string; settings: Settings; reachOf: Members['reachOf']; home?: string }): Code {
  const files = openFiles(folder)
  const servers = openLanguageServers({ tools: join(folder, 'tools'), settings, failed: files.error })

  function check(tool: string, who: Caller, args: Args): Asked {
    if (!settings.languageServers) return refuse(CODE_REFUSALS.off)
    const reach = reachOf(who)
    if ('refused' in reach) return refuse(reach.refused)
    const { properties, required } = CODE_TOOLS.find(({ name }) => name === tool)!.inputSchema
    const isKnown = Object.keys(args).every(key => key in properties) && required.every(key => key in args)
    const isKind = !('kind' in properties) || (typeof args.kind === 'string' && Object.hasOwn(KINDS, args.kind))
    const isName = !('name' in properties) || (typeof args.name === 'string' && args.name !== '')
    const isSymbol = !('symbol' in properties) || (isCount(args.line) && typeof args.symbol === 'string' && args.symbol !== '' && (args.occurrence === undefined || isCount(args.occurrence)))
    if (!isKnown || typeof args.file !== 'string' || !isKind || !isName || !isSymbol) return refuse(CODE_REFUSALS.input)

    const { file, worktree, isOwn } = fileOf(args.file, reach.own)
    const language = languageOf(file) ?? refuse(CODE_REFUSALS.language)
    const root = projectRoot(file, worktree, language) ?? refuse(CODE_REFUSALS.noMarker)
    if (tool === 'code_rename') {
      const { symbol, new_name: name } = args as { symbol: string; new_name: unknown }
      // Only a private name starts with #, and it stays one.
      if (typeof name !== 'string' || !IDENTIFIER[language].test(name) || name.startsWith('#') !== symbol.startsWith('#')) return refuse(CODE_REFUSALS.newName)
      const top = `The checkout's top is ${worktree}.`
      if (!isOwn && !reach.app) return refuse(CODE_REFUSALS.noList, top)
      if (!isOwn && !isTrusted(worktree, reach.app!, home)) return refuse(CODE_REFUSALS.untrusted, top)
    }
    const typescript = language === 'typescript' ? typescriptOf(root, worktree) : undefined
    // An agent that the owner named can have Claude Code inside.
    const isClaudeCode = who.client === CLAUDE_CODE && !who.host && (!who.member || who.member.record.harness === CLAUDE_CODE)
    const asker = { isClaudeCode, folder: who.folder, own: reach.own }
    const own = typescript?.program && mayRun(worktree, asker, home) ? typescript : undefined
    return { worktree, isOwn, file, root, language, typescript, own, args }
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
    const lines = problems.map(problem => printed(name, problem, MAX_MESSAGE))
    return [`${name} has ${counted(lines.length, 'problem')}.`, ...listed(lines), ...limits(asked, server)].join('\n')
  }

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
    const found = ((await server.ask('textDocument/references', { ...symbolAt(asked), context: { includeDeclaration: true } })) ?? []) as Location[]
    const { places, outside } = placesOf(asked, found)
    const count = places.length
    return [`${asked.args.symbol} has ${count} ${count === 1 ? 'reference' : 'references'} in ${projectOf(asked)}.`, ...listed(sorted(places)), ...left(outside, count), ...unsearched(asked), ...limits(asked, server)].join('\n')
  }

  async function about(asked: Asked, server: Ready): Promise<string> {
    const answer = (await server.ask('textDocument/hover', symbolAt(asked))) as { contents?: { value?: string } } | null
    const text = (answer?.contents?.value ?? '').trim()
    const rest = text.length - MAX_ABOUT
    return [text.slice(0, MAX_ABOUT) || `The language server says nothing about ${asked.args.symbol}.`, ...(rest > 0 ? [`${rest} more characters are left out.`] : []), ...limits(asked, server)].join('\n')
  }

  async function symbol(asked: Asked, server: Ready): Promise<string> {
    const { kind, symbol } = asked.args as { kind: keyof typeof KINDS; symbol: string }
    if (!server.can[KINDS[kind]]) return `The language server for ${LANGUAGE_NAMES[asked.language]} has no answer for ${kind}.`
    if (kind === 'about') return about(asked, server)

    let found: Found[]
    if (kind === 'definition' || kind === 'implementations') found = await locationsOf(kind === 'definition' ? 'definition' : 'implementation', symbolAt(asked), server)
    else {
      const items = await callItemsOf(symbolAt(asked), server)
      if (items.length === 0) return [`The language server finds no function, class or method at this ${symbol}. Where it is imported from a package, ask at a call of it.`, ...limits(asked, server)].join('\n')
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
    return [first[kind], ...listed(sorted(places)), ...left(outside, count), ...(isSearch ? unsearched(asked) : []), ...limits(asked, server)].join('\n')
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
    const changes = editsOf(await server.ask('textDocument/rename', { ...start.at, newName }))
    if (changes.size === 0) return refuse(CODE_REFUSALS.refused)
    const isKept = ({ newText }: Edit) => newText !== newName
    const writes: Write[] = []
    try {
      // Every file is opened and checked, and its new text made, before the first is written.
      for (const [uri, edits] of changes) {
        const path = pathOf(uri) ?? refuse(CODE_REFUSALS.outside)
        const write: Write = { path, file: openOwn(path, asked.worktree), before: Buffer.alloc(0), after: Buffer.alloc(0), count: edits.length }
        writes.push(write)
        // A method that overrides one of another project, say: that project's other files are not searched.
        if (!isInside(path, asked.root)) return refuse(CODE_REFUSALS.definition)
        // The old name stays in the caller's own file, so this is a new name for an import.
        if (start.isMissed && samePath(path, asked.file, PLATFORM) && edits.some(isKept)) return refuse(CODE_REFUSALS.definition)
        write.before = readFileSync(write.file)
        write.after = applied(write.before, edits, symbol)
      }
      // The caller was told that nothing was changed.
      if (server.isLate()) return refuse(CODE_REFUSALS.slow)
      writeAll(writes)
    } finally {
      for (const { file } of writes) closeSync(file)
    }
    const count = writes.reduce((sum, write) => sum + write.count, 0)
    const lines = writes.map(write => `${named(asked, write.path)}: ${write.count}`).sort()
    const kept = [...changes.values()].flat().filter(isKept).length
    return [
      `Renamed ${symbol} to ${newName}: ${count} ${count === 1 ? 'edit' : 'edits'} in ${writes.length} ${writes.length === 1 ? 'file' : 'files'}, in ${projectOf(asked)}.`,
      ...listed(lines),
      ...(kept > 0 ? [`${kept} of the edits ${kept === 1 ? 'keeps' : 'keep'} ${symbol} as the name others use there, as in "${newName} as ${symbol}" or "${symbol}: ${newName}".`] : []),
      ...unsearched(asked),
      ...(asked.language === 'python' ? ['In Python, a method that overrides one outside the project is renamed here alone, leaving its base class unchanged.'] : []),
      ...limits(asked, server),
    ].join('\n')
  }

  const TOOLS: { [tool: string]: (asked: Asked, server: Ready) => Promise<string> } = { code_diagnostics: diagnostics, code_references: references, code_symbol: symbol, code_find: find, code_rename: rename }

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
        const asked = check(tool, who, args)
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

/** The local path that a language server's answer names. */
function pathOf(uri: string): string | undefined {
  try {
    const path = fileURLToPath(uri)
    return isLocal(path) ? path : undefined
  } catch {
    return undefined
  }
}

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

/** A rename's edits by file, in either of the protocol's two shapes. */
function editsOf(answer: unknown): Map<string, Edit[]> {
  const { changes, documentChanges } = (answer ?? {}) as { changes?: { [uri: string]: Edit[] }; documentChanges?: { textDocument?: { uri: string }; edits?: Edit[] }[] }
  const all: [string, Edit[]][] = documentChanges
    ? // Without a document it is a file to make, move or delete, which no rename of a symbol needs.
      documentChanges.map(({ textDocument, edits }) => (textDocument && edits ? [textDocument.uri, edits] : refuse(CODE_REFUSALS.refused)))
    : Object.entries(changes ?? {})
  const byFile = new Map<string, Edit[]>()
  for (const [uri, edits] of all) byFile.set(uri, [...(byFile.get(uri) ?? []), ...edits])
  for (const [uri, edits] of byFile) if (edits.length === 0) byFile.delete(uri)
  return byFile
}

/** Whether a path is a file of the worktree's own and no link leads to it or from it. */
function isPlain(path: string, worktree: string): boolean {
  const real = ownFile(path, worktree)
  return real !== undefined && samePath(real, path, PLATFORM) && lstatSync(real).nlink === 1
}

// Opens a file to write. What is open is the very file that passed, so a link put
// in its place later is never followed.
function openOwn(path: string, worktree: string): number {
  if (!isPlain(path, worktree)) return refuse(CODE_REFUSALS.outside)
  let file: number
  try {
    file = openSync(path, 'r+')
  } catch {
    return refuse(CODE_REFUSALS.unwritten)
  }
  const held = fstatSync(file, { bigint: true })
  const there = lstatSync(path, { bigint: true, throwIfNoEntry: false })
  if (held.ino === there?.ino && held.dev === there.dev && isPlain(path, worktree)) return file
  closeSync(file)
  return refuse(CODE_REFUSALS.outside)
}

/** The file with the edits made. Each must replace the symbol, so none can be at a place that has moved. */
function applied(before: Buffer, edits: Edit[], symbol: string): Buffer {
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(before)
  } catch {
    return refuse(CODE_REFUSALS.unfit)
  }
  const mark = text.startsWith('\uFEFF') ? 1 : 0
  const starts = [mark, ...[...text.matchAll(/\r\n|\r|\n/g)].map(end => end.index + end[0].length)]
  const at = ({ line, character }: Position) => (starts[line] ?? NaN) + character
  let end = text.length
  for (const { range, newText } of [...edits].sort((a, b) => at(b.range.start) - at(a.range.start))) {
    const [from, to] = [at(range.start), at(range.end)]
    if (!(to <= end) || text.slice(from, to) !== symbol) return refuse(CODE_REFUSALS.unfit)
    text = text.slice(0, from) + newText + text.slice(to)
    end = from
  }
  return Buffer.from(text)
}

/** Writes every file, or puts back what was written. */
function writeAll(writes: Write[]): void {
  const put = (file: number, text: Buffer) => {
    for (let at = 0; at < text.length; ) at += writeSync(file, text, at, text.length - at, at)
    ftruncateSync(file, text.length)
  }
  const touched: Write[] = []
  try {
    for (const write of writes) {
      touched.push(write)
      put(write.file, write.after)
    }
  } catch {
    let isBack = true
    for (const { file, before } of touched) {
      try {
        put(file, before)
      } catch {
        isBack = false
      }
    }
    refuse(isBack ? CODE_REFUSALS.unwritten : CODE_REFUSALS.halfWritten)
  }
}
