// The mod's calls of the Brigade service that no other part owns: the start, and
// whether this chat's copy of the plugin is an old one.

import type { EngineInterface } from 'claude-code'
// @ts-ignore TS5097: Node needs the extension.
import { oneLine } from '../roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import { NOT_CONNECTED, askStatus } from '../service-client.ts'
// @ts-ignore TS5097: Node needs the extension.
import { browserAnswer, engineAnswer } from '../start-run.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { EngineAnswer, EngineInput } from '../start-run.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { StartRequest } from '../start.ts'
// @ts-ignore TS5097: Node needs the extension.
import { redraw } from './state.ts'

// --- the Brigade service (docs/spec/brigade-service/03-modules.md) --------
//
// The start and stop tools are wrappers: each keeps its own guards and has the
// service run the programs. The service's own tool takes `engine`, which its
// input list does not name, from this mod alone (here and in start-tool.ts).

/** Asks the service through this plugin's own MCP server. Undefined when nobody can tell whether the call ran. */
export async function askService($: EngineInterface, tool: 'start', args: Partial<StartRequest> & { harness?: string; engine: EngineInput }): Promise<EngineAnswer | undefined> {
  const server = await $.mcp.connect('brigade').catch(() => undefined)
  if (server === undefined || !server.isConnected) return NOT_CONNECTED
  return engineAnswer(await $.mcp.call(server.server, tool, args))
}

/** The service's words for a chat whose connection is older than it, and empty for any other. */
export let copyOld = ''

/** Whether the service said this chat's copy is not its own, so the step back to a key may need the plugin updated (GRIM-561, C11).
 *  Only whether: no word of the service's goes into that step. */
export const isCopyOff = (): boolean => copyOld !== ''

/** Words from the service with its out-of-date sentence taken off their end,
 *  since the pane shows that sentence on its own (GRIM-201). */
export const withoutCopy = (said: string): string => (copyOld !== '' && said.endsWith(copyOld) ? said.slice(0, -copyOld.length).trimEnd() : said)

/** Asks for them. With no answer the last ones stay. An older service answers as to any `status`, so with none. */
export async function askCopy($: EngineInterface, live: () => boolean) {
  const answer = browserAnswer(await askStatus($, { copy: true }))
  if (answer === undefined || 'refused' in answer || !live()) return
  const words = oneLine(answer.said ?? '', 500)
  if (words === copyOld) return
  copyOld = words
  await redraw($)
}
