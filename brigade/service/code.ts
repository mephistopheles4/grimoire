// The Brigade service's code tools (docs/spec/0017-brigade-service.md, S6.2): which
// file a caller may ask about, where its symbol is, and what each tool answers.

import { realpathSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { ownFile } from './checkout.ts'
import { openFiles } from './files.ts'
import { languageOf, openLanguageServers, projectRoot, textOf } from './language-servers.ts'
import type { Language, NotRun, Ready } from './language-servers.ts'
import { NoAnswer } from './lsp.ts'
import type { Location, Position, Range } from './lsp.ts'
import type { Answer, Args, Caller, Members } from './members.ts'
import type { Settings } from './names.ts'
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

export const CODE_TOOLS = [
  tool('code_diagnostics', `Lists the errors and warnings of one file of your worktree, from its language server. ${FOR}`, FILE),
  tool('code_references', `Lists every reference to a symbol in its project in your worktree, from its language server. ${FOR} ${SEARCHED}`, SYMBOL, ['occurrence']),
]

export type Code = {
  call(tool: string, caller: Caller, args: Args): Promise<Answer>
  /** Ends every language server. */
  close(): void
}

type Problem = { line: number; column: number; severity: string; code: unknown; text: string }

/** One call that passed its checks. `worktree` and `file` are real paths. */
type Asked = { worktree: string; file: string; root: string; language: Language; args: Args }

const MAX_LINES = 200
const MAX_LINE = 200
const MAX_MESSAGE = 500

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
    return { worktree, file, root, language, args }
  }

  const named = ({ worktree }: Asked, path: string) => relative(worktree, path).split(sep).join('/')

  /** What an answer can't know, in a line each. */
  const limits = ({ language }: Asked, { isPartial }: Ready) => [
    ...(isPartial ? ['The project has more source files, or larger ones, than its language server was given, so some may be missing here.'] : []),
    ...(language === 'python' && !settings.pythonInterpreter ? ['No Python interpreter is set in the settings, so packages outside the project may be unknown.'] : []),
  ]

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

  const TOOLS: { [tool: string]: (asked: Asked, server: Ready) => Promise<string> } = { code_diagnostics: diagnostics, code_references: references }

  function notRun(why: NotRun, language: Language): string {
    return why === 'missing' ? (language === 'python' ? CODE_REFUSALS.noPyright : CODE_REFUSALS.noTypescript) : CODE_REFUSALS[why]
  }

  return {
    async call(tool, who, args) {
      try {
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
