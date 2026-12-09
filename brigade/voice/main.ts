// The voice server, as an app starts it (docs/spec/incantation/03-modules.md): an MCP server
// over standard input and output, for that one app. It ends with its input, and the listener
// ends with it.
//
//   node main.ts [--host=codex]

import { MEMBER_VARIABLE } from '../service/names.ts'
import { onLines, parse } from '../service/wire.ts'
import { openServer } from './server.ts'

/** How long the end waits for the phone room to close: its port, its phones and its lock (docs/spec/incantation/03-modules.md). */
const CLOSE_MS = 2000
let isLeaving = false

// An error's own text could hold a heard word, and an app may keep what is written here.
process.on('uncaughtException', () => {
  process.stderr.write('The voice server failed.\n')
  leave(1)
})

const server = openServer({ isCodex: process.argv.includes('--host=codex'), isMember: process.env[MEMBER_VARIABLE] !== undefined })
function leave(code = 0): void {
  if (isLeaving) return
  isLeaving = true
  const late = new Promise(done => setTimeout(done, CLOSE_MS).unref())
  const closed = Promise.resolve().then(() => server.close()).catch(() => {})
  void Promise.race([closed, late]).finally(() => process.exit(code))
}
process.stdout.on('error', () => leave())
process.stdin.on('error', () => leave())
process.stdin.on('end', () => leave())
onLines(process.stdin, async line => {
  const reply = await server.answer(parse(line))
  if (reply) process.stdout.write(`${JSON.stringify(reply)}\n`)
})
