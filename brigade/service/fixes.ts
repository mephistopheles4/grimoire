// The quick fixes that a language server offers in a file (docs/spec/0025-code-tools-in-every-chat.md,
// S7.1). Only those that are edits: a fix that is a command is neither listed nor run.

import { pathToFileURL } from 'node:url'
import { editsOf } from './edits.ts'
import type { Changes } from './edits.ts'
import { lineEndsOf } from './language-servers.ts'
import type { Ready } from './language-servers.ts'
import { NoAnswer } from './lsp.ts'
import type { Position, Range } from './lsp.ts'
import type { Place, Problem } from './problems.ts'

export type Fix = { title: string; changes: Changes }
type Action = { title?: unknown; kind?: unknown; edit?: unknown; data?: unknown }

const MAX_TITLE = 300
const IMPORTS = ['source.organizeImports', 'source.sortImports', 'source.removeUnusedImports']

const isSix = ({ typescript }: Ready) => typescript?.isNative === false

const positionOf = ({ line, column }: Place): Position => ({ line: line - 1, character: column - 1 })

/** The fixes of problems that start at one place. */
export async function fixesAt(file: string, problems: Problem[], server: Ready): Promise<Fix[]> {
  const found: Fix[] = []
  // Until it has checked a changed file, version 6 takes the problems it knew before in place of those it is given.
  // It waits for that check before it answers, so the next answer is right.
  if (isSix(server)) await offered(file, { start: positionOf(problems[0].start), end: positionOf(problems[0].end) }, ['quickfix'], [], server)
  for (const { start, end, code, text: message } of problems) {
    const range = { start: positionOf(start), end: positionOf(end) }
    found.push(...(await offered(file, range, ['quickfix'], [{ range, code, message }], server)))
  }
  return unmistakable(found)
}

/** The fixes of a whole file, such as organizing its imports. */
export async function fixesOfFile(file: string, text: string, server: Ready): Promise<Fix[]> {
  const lines = text.split(lineEndsOf(server))
  const range = { start: { line: 0, character: 0 }, end: { line: lines.length - 1, character: lines.at(-1)!.length } }
  // Version 6 makes its others from the problems that it knew before, and has the same fixes at each problem.
  return unmistakable(await offered(file, range, isSix(server) ? IMPORTS : ['source'], [], server))
}

async function offered(file: string, range: Range, kinds: string[], diagnostics: object[], server: Ready): Promise<Fix[]> {
  const can = server.can.codeActionProvider as { resolveProvider?: boolean } | boolean | undefined
  if (!can) return []
  const actions = ((await server.ask('textDocument/codeAction', { textDocument: { uri: pathToFileURL(file).href }, range, context: { diagnostics, only: kinds } })) ?? []) as Action[]
  const fixes: Fix[] = []
  for (const action of actions) {
    // Version 6 gives others too.
    if (typeof action.title !== 'string' || !kinds.some(kind => `${action.kind}.`.startsWith(`${kind}.`))) continue
    const isLater = action.edit === undefined && action.data !== undefined && typeof can === 'object' && can.resolveProvider
    const changes = editsOf(isLater ? await editLater(action, server) : action.edit)
    if (changes && changes.size > 0) fixes.push({ title: action.title.replace(/\s+/g, ' ').slice(0, MAX_TITLE), changes })
  }
  return fixes
}

/** Some fixes come with their edit only when they are asked for by themselves. */
async function editLater(action: Action, server: Ready): Promise<unknown> {
  try {
    return ((await server.ask('codeAction/resolve', action)) as Action | null)?.edit
  } catch (problem) {
    if (problem instanceof NoAnswer && problem.why === 'refused') return undefined
    throw problem
  }
}

/** Each title once. One that stands for different edits would not say which of them is meant. */
function unmistakable(fixes: Fix[]): Fix[] {
  const editOf = ({ changes }: Fix) => JSON.stringify([...changes])
  return [...Map.groupBy(fixes, ({ title }) => title).values()].filter(same => new Set(same.map(editOf)).size === 1).map(([fix]) => fix)
}
