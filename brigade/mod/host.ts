// Where the Brigade mod runs: this session's data folder and roster file, and whether the computer is a Mac.

import { atom, read } from 'claude-code'
import type { EngineInterface } from 'claude-code'
import {
  SESSION_ID, dataFolder, dataPlace, rosterFile, statRejection,
// @ts-ignore TS5097: Node needs the extension.
} from '../roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { StatAnswer } from '../roster.ts'

const started = atom({ plugin: 'grimoire', key: 'start' } as const, { sessionId: '', transcript: '' })

// Where this lead session's roster file is, or why it cannot be named. The
// roster lives in the plugin's data folder, built by the plugin-manifest
// reference's rule from the config folder alone: <config>/plugins/data/<id>.
// `CLAUDE_PLUGIN_DATA` is never read: a mod's environment usually lacks it,
// and another plugin can set it. The config folder comes from where the plugin
// was installed, else from the transcript path the engine reported at a
// session's start, else from Desktop's synced install folder (`dataPlace`,
// which the usage summary writer shares); with none, nothing is read or
// written. The config folder also locates other
// sessions' transcripts.
export type Where = { file: string; config: string; plugin: string; id: string }
export async function where($: EngineInterface): Promise<Where | { error: string }> {
  const id = await $.session.id()
  if (!SESSION_ID.test(id)) return { error: 'the session id is not the engine\'s shape, so no roster file is named. Nothing was read.' }
  const { config, plugin } = dataPlace($.plugin.root, $.plugin.name, await read($, started))
  if (config === undefined) {
    return {
      error: `Cannot find the Claude config folder from where the plugin was loaded. The roster would be <Claude config folder>/plugins/data/${plugin}/brigade/${id}.json. Nothing was read.`,
    }
  }
  return { file: rosterFile(dataFolder(config, plugin), id), config, plugin, id }
}

// One `stat` for the path rule in roster.ts: resolving, and a rejection
// sorted into missing or failed by its message.
export function statPath($: EngineInterface, path: string): Promise<StatAnswer> {
  return $.fs.stat(path, { resolve: true }).then(
    found => ({ found }),
    err => statRejection(String(err instanceof Error ? err.message : err)),
  )
}

/** Whether the computer is a Mac, by macOS' own version file: the engine gives a mod no platform field. A read that fails is a no. */
export async function isMac($: EngineInterface): Promise<boolean> {
  const answer = await statPath($, '/System/Library/CoreServices/SystemVersion.plist')
  return 'found' in answer && answer.found.kind === 'file'
}

export function sessionIo($: EngineInterface) {
  return {
    live: () => true,
    now: () => $.clock.now(),
    stat: (path: string) => $.fs.stat(path, { resolve: true }),
    list: async (path: string) => $.fs.list(path),
    read: async (path: string) => String(await $.fs.read(path)),
  }
}
