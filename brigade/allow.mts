// Shows, adds or takes out a person's own allow rules for Brigade's tools. A person runs it in a terminal; nothing
// of grimoire runs it for them (GRIM-818).
//
//   node allow.mts           shows the rules and what each one lets happen with no question
//   node allow.mts add       writes them, once the person typed yes
//   node allow.mts remove    takes them out, once the person typed yes

import { homedir } from 'node:os'
import { createInterface } from 'node:readline/promises'
import { runAllow } from './allow-rules.ts'
import { ownConfig } from './service/ports.ts'

async function ask(question: string): Promise<string> {
  const terminal = createInterface({ input: process.stdin, output: process.stdout })
  try {
    return await terminal.question(question)
  } catch {
    // Ctrl+C and Ctrl+D answer no.
    return ''
  } finally {
    terminal.close()
  }
}

const isTerminal = process.stdin.isTTY && process.stdout.isTTY
process.exitCode = await runAllow(process.argv.slice(2), { home: homedir(), config: ownConfig(), print: line => console.log(line), ...(isTerminal ? { ask } : {}) })
