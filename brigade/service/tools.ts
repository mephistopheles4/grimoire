// The service's side of the Model Context Protocol: the handshake, the tool list
// and the tool calls. Every tool is a stub: it is listed, and a call answers that
// it is not built. The ticket that builds one gives it its inputs and its words.

import { SERVER_NAME } from './names.ts'
import type { Message } from './wire.ts'

// 2025-03-26 is left out: it lets a client send a batch, which the service does not read.
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2024-11-05']

const NOT_BUILT = 'This tool is not built yet. Nothing was done.'
const RESTART_WAITS = 'A newer version of the Brigade service is installed. Its restart waits until no member is live.'

const TOOLS: [name: string, does: string][] = [
  ['start', 'start a member on a harness'],
  ['send', 'send a member a message'],
  ['read', 'read what a member wrote since the last read'],
  ['wait', 'wait for a member to change state'],
  ['status', 'show the members and their states'],
  ['stop', 'stop a member'],
  ['answer', "allow or deny a member's permission request"],
  ['take_over', 'become the lead of a member whose lead has gone'],
  ['code_diagnostics', "list a file's errors and warnings"],
  ['code_references', 'list the references to a symbol'],
  ['code_rename', 'rename a symbol everywhere in the worktree'],
  ['install_language_server', 'install the language server for a language'],
]

const LISTED = TOOLS.map(([name, does]) => ({
  name,
  description: `Not built yet: a call does nothing and says so. It will ${does}.`,
  inputSchema: { type: 'object' },
}))

/** The answer to one JSON-RPC message, or undefined for one that asks for none. */
export function answer(message: Message | undefined, service: { version: string; restartWaits: boolean }): Message | undefined {
  if (!message) return { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Not a JSON object.' } }
  const { id, method } = message
  if (id === undefined || typeof method !== 'string') return undefined
  const params = (message.params ?? {}) as Message
  const result = (value: unknown) => ({ jsonrpc: '2.0', id, result: value })
  const error = (code: number, text: string) => ({ jsonrpc: '2.0', id, error: { code, message: text } })

  switch (method) {
    case 'initialize':
      return result({
        protocolVersion: PROTOCOLS.find(p => p === params.protocolVersion) ?? PROTOCOLS[0],
        capabilities: { tools: {} },
        serverInfo: { name: SERVER_NAME, version: service.version },
        ...(service.restartWaits ? { instructions: RESTART_WAITS } : {}),
      })
    case 'ping':
      return result({})
    case 'tools/list':
      return result({ tools: LISTED })
    case 'tools/call':
      if (!TOOLS.some(([name]) => name === params.name)) return error(-32602, 'The Brigade service has no such tool.')
      return result({ content: [{ type: 'text', text: NOT_BUILT }], isError: true })
    default:
      return error(-32601, 'The Brigade service does not know this method.')
  }
}
