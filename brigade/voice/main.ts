// The voice server, as an app starts it (docs/spec/incantation/03-modules.md): an MCP server
// over standard input and output, for that one app. It ends with its input, and the listener
// ends with it.
//
//   node main.ts [--host=codex]

import { loadBrigadeDeps } from '../service/deps.ts'
import { MEMBER_VARIABLE } from '../service/names.ts'
import { onLines, parse } from '../service/wire.ts'
import { openServer } from './server.ts'
import type { Server } from './server.ts'

/** How long the end waits for the phone room to close: its port, its phones and its lock (docs/spec/incantation/03-modules.md). */
const CLOSE_MS = 2000
let isLeaving = false

// An error's own text could hold a heard word, and an app may keep what is written here.
process.on('uncaughtException', () => {
  process.stderr.write('The voice server failed.\n')
  leave(1)
})

/** What the voice server says when the Brigade service has not installed its packages for this version. */
const NO_DEPS = 'Refused: the voice server found no Brigade packages installed for this version.\nNEXT: Open a session with the grimoire plugin in Claude Code, Codex or Antigravity; its Brigade service starts and installs them. Then start voice again.'

// Brigade's pinned packages, the MCP SDK among them, as the Brigade service installed them. The voice server never installs:
// npm stays out of the process that holds the room's key and sound, and the service stays the one installer.
const ready: Promise<Server> = loadBrigadeDeps({ canInstall: false }).then(
  deps => openServer({ deps, isCodex: process.argv.includes('--host=codex'), isMember: process.env[MEMBER_VARIABLE] !== undefined }),
  (problem: unknown) => {
    process.stderr.write(`${problem instanceof Error && problem.message.includes('GRIMOIRE_DEPS_DIR does not') ? problem.message : NO_DEPS}\n`)
    leave(1)
    return new Promise<Server>(() => {})
  },
)
function leave(code = 0): void {
  if (isLeaving) return
  isLeaving = true
  const late = new Promise(done => setTimeout(done, CLOSE_MS).unref())
  const closed = ready.then(server => server.close()).catch(() => {})
  void Promise.race([closed, late]).finally(() => process.exit(code))
}
process.stdout.on('error', () => leave())
process.stdin.on('error', () => leave())
process.stdin.on('end', () => leave())
onLines(process.stdin, async line => {
  const reply = await (await ready).answer(parse(line))
  if (reply) process.stdout.write(`${JSON.stringify(reply)}\n`)
})
