// What a language server finds wrong in a file, as data,
// for `code_diagnostics` to print and `code_fix` to ask with.

import { pathToFileURL } from 'node:url'
import type { Language, Ready } from './language-servers.ts'
import type { Position, Range } from './lsp.ts'

/** Both count from 1. */
export type Place = { line: number; column: number }
/** `end` is the place just after the problem's last character. */
export type Problem = { start: Place; end: Place; severity: string; code?: string | number; text: string }

/** The file's problems, in the order of their places. */
export async function problemsOf(file: string, language: Language, server: Ready): Promise<Problem[]> {
  const found = await (language === 'python' || server.typescript?.isNative ? askProtocol : askTypescript)(file, server)
  return found.sort((a, b) => a.start.line - b.start.line || a.start.column - b.start.column)
}

// The protocol has no request for the diagnostics of one file that the server of
// TypeScript 6 and older answers, so it is asked to pass on two of TypeScript's own.
async function askTypescript(file: string, server: Ready): Promise<Problem[]> {
  type Spot = { line: number; offset: number }
  const placeOf = ({ line, offset }: Spot) => ({ line, column: offset })
  const problems: Problem[] = []
  for (const command of ['syntacticDiagnosticsSync', 'semanticDiagnosticsSync']) {
    const answer = (await server.ask('workspace/executeCommand', { command: 'typescript.tsserverRequest', arguments: [command, { file }] })) as {
      success?: boolean
      body?: { start: Spot; end: Spot; category: string; code?: number; text: string }[]
    } | null
    if (!answer?.success) throw new Error(`${command} was not answered.`)
    for (const { start, end, category, code, text } of answer.body ?? []) problems.push({ start: placeOf(start), end: placeOf(end), severity: category, code, text })
  }
  return problems
}

const SEVERITIES = ['error', 'warning', 'information']

/** As the protocol has it, for pyright and for TypeScript from version 7 on. */
async function askProtocol(file: string, server: Ready): Promise<Problem[]> {
  const answer = (await server.ask('textDocument/diagnostic', { textDocument: { uri: pathToFileURL(file).href } })) as {
    items?: { range: Range; severity?: number; code?: string | number; message: string }[]
  } | null
  if (!answer?.items) throw new Error('textDocument/diagnostic was not answered.')
  const placeOf = ({ line, character }: Position) => ({ line: line + 1, column: character + 1 })
  // The fourth kind, a hint, marks unused code and is no problem.
  return answer.items.flatMap(({ range, severity = 1, code, message }) =>
    SEVERITIES[severity - 1] ? [{ start: placeOf(range.start), end: placeOf(range.end), severity: SEVERITIES[severity - 1], code, text: message }] : [],
  )
}
