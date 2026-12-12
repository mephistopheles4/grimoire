// The mod's one client for what its pane and the pages ask of the Brigade service (docs/spec/brigade-panel/03-modules.md):
// the pane key and what it signs, the report of the lead's state, the chat's copy, and the pages in a browser. Each is
// a `status` call with an `engine` input that no tool names. The lead relay, the phone commands, the lead's id and the
// tools' own start and stop call the service themselves. No runtime
// import from the engine, and erasable syntax, so Node can run it as it is.

import type { EngineInterface } from 'claude-code'
import {
  oneLine,
// @ts-ignore TS5097: Node needs the extension.
} from './roster.ts'
import {
  engineAnswer, NO_SERVICE,
// @ts-ignore TS5097: Node needs the extension.
} from './start-run.ts'

/** What came of one call. A failure is one of three. */
export type ServiceAnswer =
  | { data: Record<string, unknown>; text: string }
  /** The call reached no service, so nothing ran, or the service refused it, so nothing changed: `refused` says why. */
  | { failed: 'no service' | 'refused'; refused: string; next?: string }
  /** The call may have run. `isOlder` is for a service from before the call, which answered as to any `status`. */
  | { failed: 'unparsed'; isOlder: boolean }

export const NOT_CONNECTED = { refused: 'service: the brigade MCP server is not connected; the owner can look in /mcp', next: 'Ask the owner to connect the brigade server in /mcp, then call again.' }

/** What one answer tells the mod. */
export function readAnswer(answer: { isError?: boolean; content?: unknown }): ServiceAnswer {
  const text = (answer.content as { text?: unknown }[] | undefined)?.[0]?.text
  const given = engineAnswer(answer)
  if (given && 'refused' in given) return { failed: text === NO_SERVICE ? 'no service' : 'refused', ...given }
  if (answer.isError || typeof text !== 'string') return { failed: 'unparsed', isOlder: false }
  try {
    const data = JSON.parse(text)
    if (typeof data === 'object' && data !== null) return { data, text }
  } catch {
    // The list of members, as below.
  }
  return { failed: 'unparsed', isOlder: true }
}

/**
 * One `status` call. `$.mcp.call` throws only for a call that never left: one that did answers with
 * `isError`, after a crash or a timeout too (measured on 2.1.336).
 */
export async function askStatus($: Pick<EngineInterface, 'mcp'>, engine: Record<string, unknown>): Promise<ServiceAnswer> {
  try {
    const server = await $.mcp.connect('brigade')
    if (!server.isConnected) return { failed: 'no service', ...NOT_CONNECTED }
    return readAnswer(await $.mcp.call(server.server, 'status', { engine }))
  } catch (err) {
    return { failed: 'no service', refused: `Claude Code did not pass the call on to the Brigade service: ${oneLine(String(err instanceof Error ? err.message : err), 200)}` }
  }
}
