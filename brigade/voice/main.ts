// The voice server, as an app starts it (docs/spec/0023-incantation-page.md, S5): an MCP server
// over standard input and output, for that one app. It ends with its input, and the listener
// ends with it.
//
//   node main.ts [--host=codex]

import { MEMBER_VARIABLE } from '../service/names.ts'
import { onLines, parse } from '../service/wire.ts'
import { openServer } from './server.ts'

// An error's own text could hold a heard word, and an app may keep what is written here.
process.on('uncaughtException', () => {
  process.stderr.write('The voice server failed.\n')
  process.exit(1)
})

const server = openServer({ isCodex: process.argv.includes('--host=codex'), isMember: process.env[MEMBER_VARIABLE] !== undefined })
const leave = () => process.exit(0)
process.stdout.on('error', leave)
process.stdin.on('error', leave)
process.stdin.on('end', leave)
onLines(process.stdin, async line => {
  const reply = await server.answer(parse(line))
  if (reply) process.stdout.write(`${JSON.stringify(reply)}\n`)
})
