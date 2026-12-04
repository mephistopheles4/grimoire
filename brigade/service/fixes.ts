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
type Action = { title?: unknown; edit?: unknown; data?: unknown }

const MAX_TITLE = 300

const positionOf = ({ line, column }: Place): Position => ({ line: line - 1, character: column - 1 })

/** The fixes of problems that start at one place. */
export async function fixesAt(file: string, problems: Problem[], server: Ready): Promise<Fix[]> {
  const found: Fix[] = []
  for (const { start, end, code, text: message } of problems) {
    const range = { start: positionOf(start), end: positionOf(end) }
    found.push(...(await offered(file, range, { diagnostics: [{ range, code, message }], only: ['quickfix'] }, server)))
  }
  return unmistakable(found)
}

/** The fixes of a whole file, such as organizing its imports. */
export async function fixesOfFile(file: string, text: string, server: Ready): Promise<Fix[]> {
  const lines = text.split(lineEndsOf(server))
  const range = { start: { line: 0, character: 0 }, end: { line: lines.length - 1, character: lines.at(-1)!.length } }
  return unmistakable(await offered(file, range, { diagnostics: [], only: ['source'] }, server))
}

async function offered(file: string, range: Range, context: object, server: Ready): Promise<Fix[]> {
  const can = server.can.codeActionProvider as { resolveProvider?: boolean } | boolean | undefined
  if (!can) return []
  const actions = ((await server.ask('textDocument/codeAction', { textDocument: { uri: pathToFileURL(file).href }, range, context })) ?? []) as Action[]
  const fixes: Fix[] = []
  for (const action of actions) {
    if (typeof action.title !== 'string') continue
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
