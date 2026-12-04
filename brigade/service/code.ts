// The Brigade service's code tools (docs/spec/0017-brigade-service.md, S6.2, S6.3
// and S6.6): which file a caller may ask about, where its symbol is, and what each tool
// answers. A rename is applied here, after each edit's file is checked.

import { closeSync, fstatSync, ftruncateSync, lstatSync, openSync, readFileSync, realpathSync, writeSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { samePath } from '../start.ts'
import { isInside, ownFile } from './checkout.ts'
import { openFiles } from './files.ts'
import { isLanguage, languageOf, openLanguageServers, projectRoot, textOf } from './language-servers.ts'
import type { Language, NotRun, Ready } from './language-servers.ts'
import { NoAnswer } from './lsp.ts'
import type { Location, Position, Range } from './lsp.ts'
import type { Answer, Args, Caller, Members } from './members.ts'
import type { Settings } from './names.ts'
import { PLATFORM } from './ports.ts'
import { CODE_REFUSALS, REFUSALS } from './words.ts'

const FILE = { file: { type: 'string', description: "The file: an absolute path, or one from your worktree's top." } }
const SYMBOL = {
  ...FILE,
  line: { type: 'integer', minimum: 1, description: 'The line the symbol is on, from 1.' },
  symbol: { type: 'string', description: "The symbol's whole text, as it stands on that line." },
  occurrence: { type: 'integer', minimum: 1, description: 'Which of the symbol on that line, from 1. The first when left out.' },
}

const tool = (name: string, description: string, properties: object, optional: string[] = []) => ({
  name,
  description,
  inputSchema: { type: 'object', properties, required: Object.keys(properties).filter(key => !optional.includes(key)), additionalProperties: false },
})

const FOR = 'For TypeScript, JavaScript and Python, in a project with a tsconfig.json, a package.json or a pyproject.toml.'
const SEARCHED = "The project is the nearest folder above the file that holds one of those. node_modules, virtual environments and folders whose name starts with a dot are not searched."

const INSTALL = 'install_language_server'

export const CODE_TOOLS = [
  tool('code_diagnostics', `Lists the errors and warnings of one file of your worktree, from its language server. ${FOR}`, FILE),
  tool('code_references', `Lists every reference to a symbol in its project in your worktree, from its language server. ${FOR} ${SEARCHED}`, SYMBOL, ['occurrence']),
  tool(
    'code_rename',
    `Renames a symbol everywhere in its project in your worktree, and writes the files. It changes nothing when one edit would be outside your worktree or in a link. It starts at the symbol's definition: asked at { name } = object, it renames the object's property. ${FOR} ${SEARCHED}`,
    { ...SYMBOL, new_name: { type: 'string', description: 'The new name: one identifier.' } },
    ['occurrence'],
  ),
  tool(
    INSTALL,
    "Installs the language server the code tools need for a language, or updates it to the latest version. It downloads packages from npm into the service's own folder, and the code tools then run them; no version is pinned and no install script runs. If your rules say the owner must allow a download, ask the owner first. It can take minutes, and goes on when your call times out. The language's running servers stop.",
    { language: { type: 'string', enum: ['typescript', 'python'], description: 'typescript is for JavaScript too.' } },
  ),
]

export type Code = {
  call(tool: string, caller: Caller, args: Args): Promise<Answer>
  /** Ends every language server. */
  close(): void
}

type Edit = { range: Range; newText: string }
/** One file of a rename, open since it was checked. */
type Write = { path: string; file: number; before: Buffer; after: Buffer; count: number }
type Problem = { line: number; column: number; severity: string; code: unknown; text: string }

/** One call that passed its checks. `worktree` and `file` are real paths. */
type Asked = { worktree: string; file: string; root: string; language: Language; args: Args }

const MAX_LINES = 200
const MAX_LINE = 200
const MAX_MESSAGE = 500

const IDENTIFIER = { typescript: /^#?[$_\p{ID_Start}][$\p{ID_Continue}]*$/u, python: /^[_\p{ID_Start}]\p{ID_Continue}*$/u }
const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1

/** A refusal in fixed words, from anywhere below a call. */
class Refused extends Error {}
const refuse = (why: string): never => {
  throw new Refused(why)
}

export function openCode({ folder, settings, worktree: worktreeOf }: { folder: string; settings: Settings; worktree: Members['worktree'] }): Code {
  const files = openFiles(folder)
  const servers = openLanguageServers({ tools: join(folder, 'tools'), settings, failed: files.error })

  function check(tool: string, who: Caller, args: Args): Asked {
    if (!settings.languageServers) return refuse(CODE_REFUSALS.off)
    const at = worktreeOf(who)
    if ('refused' in at) return refuse(at.refused)
    const { properties, required } = CODE_TOOLS.find(({ name }) => name === tool)!.inputSchema
    const isKnown = Object.keys(args).every(key => key in properties) && required.every(key => key in args)
    const isSymbol = tool === 'code_diagnostics' || (isCount(args.line) && typeof args.symbol === 'string' && args.symbol !== '' && (args.occurrence === undefined || isCount(args.occurrence)))
    if (!isKnown || typeof args.file !== 'string' || !isSymbol) return refuse(CODE_REFUSALS.input)

    const worktree = realpathSync.native(at.folder)
    const file = ownFile(resolve(worktree, args.file), worktree) ?? refuse(CODE_REFUSALS.file)
    const language = languageOf(file) ?? refuse(CODE_REFUSALS.language)
    const root = projectRoot(file, worktree, language) ?? refuse(CODE_REFUSALS.noMarker)
    if (tool === 'code_rename') {
      const { symbol, new_name: name } = args as { symbol: string; new_name: unknown }
      // Only a private name starts with #, and it stays one.
      if (typeof name !== 'string' || !IDENTIFIER[language].test(name) || name.startsWith('#') !== symbol.startsWith('#')) return refuse(CODE_REFUSALS.newName)
    }
    return { worktree, file, root, language, args }
  }

  const named = ({ worktree }: Asked, path: string) => relative(worktree, path).split(sep).join('/')

  /** What an answer can't know, in a line each. */
  const limits = ({ language }: Asked, { isPartial, environment }: Ready) => [
    ...(isPartial ? ['The project has more source files, or larger ones, than its language server was given, so some may be missing here.'] : []),
    ...(language === 'python' && !settings.pythonInterpreter ? [noInterpreter(environment)] : []),
  ]

  const noInterpreter = (environment: string | undefined) =>
    environment
      ? `No Python interpreter is set in the settings. Installed packages were looked for in the project's ${environment}, or in the environment its pyright settings name.`
      : 'No Python interpreter is set in the settings, so packages outside the project may be unknown.'

  const listed = (lines: string[]) => [...lines.slice(0, MAX_LINES), ...(lines.length > MAX_LINES ? [`${lines.length - MAX_LINES} more are left out.`] : [])]

  const place = (asked: Asked) => (asked.root === asked.worktree ? 'the project at the top of the worktree' : `the project ${named(asked, asked.root)}`)

  const unsearched = (asked: Asked) => (asked.root === asked.worktree ? [] : ['Files of the worktree outside that project were not searched.'])

  async function diagnostics(asked: Asked, server: Ready): Promise<string> {
    const problems = await (asked.language === 'python' ? pythonProblems : typescriptProblems)(asked.file, server)
    const name = named(asked, asked.file)
    const lines = problems
      .sort((a, b) => a.line - b.line || a.column - b.column)
      .map(({ line, column, severity, code, text }) => `${name}:${line}:${column} ${severity}: ${text.replace(/\s+/g, ' ').slice(0, MAX_MESSAGE)}${code === undefined ? '' : ` (${code})`}`)
    const count = lines.length === 0 ? 'no problems' : lines.length === 1 ? '1 problem' : `${lines.length} problems`
    return [`${name} has ${count}.`, ...listed(lines), ...limits(asked, server)].join('\n')
  }

  async function references(asked: Asked, server: Ready): Promise<string> {
    const found = ((await server.ask('textDocument/references', { ...symbolAt(asked), context: { includeDeclaration: true } })) ?? []) as Location[]
    const texts = new Map<string, string[]>()
    const own = found.flatMap(({ uri, range: { start } }) => {
      const path = pathOf(uri)
      const real = path === undefined ? undefined : ownFile(path, asked.worktree)
      if (real === undefined) return []
      if (!texts.has(real)) texts.set(real, linesOf(textOf(real)))
      return [{ name: named(asked, real), start, text: (texts.get(real)![start.line] ?? '').trim().slice(0, MAX_LINE) }]
    })
    const lines = own
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.start.line - b.start.line || a.start.character - b.start.character))
      .map(({ name, start, text }) => `${name}:${start.line + 1}:${start.character + 1} ${text}`)
    const outside = found.length - own.length
    return [
      `${asked.args.symbol} has ${lines.length} ${lines.length === 1 ? 'reference' : 'references'} in ${place(asked)}.`,
      ...listed(lines),
      ...(outside > 0 ? [`${outside} more ${outside === 1 ? 'is' : 'are'} outside the worktree.`] : []),
      ...unsearched(asked),
      ...limits(asked, server),
    ].join('\n')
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
      `Renamed ${symbol} to ${newName}: ${count} ${count === 1 ? 'edit' : 'edits'} in ${writes.length} ${writes.length === 1 ? 'file' : 'files'}, in ${place(asked)}.`,
      ...listed(lines),
      ...(kept > 0 ? [`${kept} of the edits ${kept === 1 ? 'keeps' : 'keep'} ${symbol} as the name others use there, as in "${newName} as ${symbol}" or "${symbol}: ${newName}".`] : []),
      ...unsearched(asked),
      ...(asked.language === 'python' ? ['In Python, a method that overrides one outside the project is renamed here alone, leaving its base class unchanged.'] : []),
      ...limits(asked, server),
    ].join('\n')
  }

  const TOOLS: { [tool: string]: (asked: Asked, server: Ready) => Promise<string> } = { code_diagnostics: diagnostics, code_references: references, code_rename: rename }

  async function install(who: Caller, args: Args): Promise<Answer> {
    if (!settings.languageServers) return { refused: CODE_REFUSALS.off }
    const at = worktreeOf(who)
    // An install is for no worktree, so a caller in none may ask.
    if ('refused' in at && at.refused !== CODE_REFUSALS.noWorktree) return at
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
        return 'not' in given ? { refused: notRun(given.not, asked.language) } : { text: given.value }
      } catch (problem) {
        if (problem instanceof Refused) return { refused: problem.message }
        files.error(`tool ${tool}`, problem, who.member?.record.id)
        return { refused: problem instanceof NoAnswer ? CODE_REFUSALS[problem.why] : REFUSALS.service }
      }
    },
    close: servers.close,
  }
}

const linesOf = (text: string) => text.split(/\r\n|\r|\n/)

function pathOf(uri: string): string | undefined {
  try {
    return fileURLToPath(uri)
  } catch {
    return undefined
  }
}

/** Where the caller's symbol is, as a whole word on its line. */
function symbolAt({ file, args }: Asked): { textDocument: { uri: string }; position: Position } {
  const symbol = args.symbol as string
  const line = (args.line as number) - 1
  const text = linesOf(textOf(file))[line] ?? ''
  const isWord = (character: string | undefined) => character !== undefined && /[$\p{ID_Continue}]/u.test(character)
  const starts: number[] = []
  for (let at = text.indexOf(symbol); at >= 0; at = text.indexOf(symbol, at + 1)) {
    const isCutOff = (isWord(symbol[0]) && isWord(text[at - 1])) || (isWord(symbol.at(-1)) && isWord(text[at + symbol.length]))
    if (!isCutOff) starts.push(at)
  }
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

// The protocol has no request for the diagnostics of one file that TypeScript's
// server answers, so it is asked to pass on two of TypeScript's own.
async function typescriptProblems(file: string, server: Ready): Promise<Problem[]> {
  const problems: Problem[] = []
  for (const command of ['syntacticDiagnosticsSync', 'semanticDiagnosticsSync']) {
    const answer = (await server.ask('workspace/executeCommand', { command: 'typescript.tsserverRequest', arguments: [command, { file }] })) as {
      success?: boolean
      body?: { start: { line: number; offset: number }; category: string; code?: number; text: string }[]
    } | null
    if (!answer?.success) throw new Error(`${command} was not answered.`)
    for (const { start, category, code, text } of answer.body ?? []) problems.push({ line: start.line, column: start.offset, severity: category, code, text })
  }
  return problems
}

const SEVERITIES = ['error', 'warning', 'information']

async function pythonProblems(file: string, server: Ready): Promise<Problem[]> {
  const answer = (await server.ask('textDocument/diagnostic', { textDocument: { uri: pathToFileURL(file).href } })) as {
    items?: { range: Range; severity?: number; code?: string | number; message: string }[]
  } | null
  if (!answer?.items) throw new Error('textDocument/diagnostic was not answered.')
  // The fourth kind, a hint, marks unused code and is no problem.
  return answer.items.flatMap(({ range: { start }, severity = 1, code, message }) =>
    SEVERITIES[severity - 1] ? [{ line: start.line + 1, column: start.character + 1, severity: SEVERITIES[severity - 1], code, text: message }] : [],
  )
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
