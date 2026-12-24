// Where the Brigade mod runs: this session's data folder and roster file, the
// computer's system, and the owner's own `gh` folder.

import { atom, read } from 'claude-code'
import type { EngineInterface } from 'claude-code'
import {
  HOST_PROBES, SESSION_ID, dataFolder, dataPlace, ownGhConfig, probeHost, rosterFile, statRejection, windowsEnv,
// @ts-ignore TS5097: Node needs the extension.
} from '../roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { HostOs, StatAnswer } from '../roster.ts'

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

// `gh` and the stop's `claude` run by name, and a start looks its programs up;
// each needs a host the pane can tell. The host is worked out on each call, here
// and at Open in app, or is none.
// The engine gives a mod no platform field. Windows is known first, by its
// environment; then each probe in turn, as `probeHost` judges it. A read that
// fails means no host, never unset. Each name is spelled at its call, so
// `claude plugin validate` lists what the pane reads, and the reads stay in
// these two callers because the directory's checker refuses `$` passed to a
// helper that reads the host.
export async function hostTold($: EngineInterface): Promise<boolean> {
  try {
    if (windowsEnv('OS', await $.env.get('OS')) || windowsEnv('SystemRoot', await $.env.get('SystemRoot')) || windowsEnv('windir', await $.env.get('windir'))) return true
    let os: HostOs | 'next' | undefined = 'next'
    for (const [probe, file] of HOST_PROBES) {
      os = probeHost(probe, await statPath($, file))
      if (os !== 'next') break
    }
    return os !== 'next' && os !== undefined
  } catch {
    return false
  }
}

// The owner's own `gh` folder for each `gh` run the pane starts (GRIM-204), worked
// out by `ownGhConfig` from Claude Code's environment as it is now. Claude Code
// hands that environment to the mod's runs, and its GH_CONFIG_DIR may name an agent
// identity's folder that only the identity's shell shim can use; the pane's reads
// are the owner's own, by the owner's accepted risk. Any failed read is no folder,
// and then the caller builds no run. The value is set in the child's environment
// alone: it is never kept, shown or logged.
export async function ownGhConfigNow($: EngineInterface): Promise<string | undefined> {
  try {
    const windows = windowsEnv('OS', await $.env.get('OS')) || windowsEnv('SystemRoot', await $.env.get('SystemRoot')) || windowsEnv('windir', await $.env.get('windir'))
    const home = windows ? await $.env.get('USERPROFILE') : await $.env.get('HOME')
    return ownGhConfig({ windows, xdg: await $.env.get('XDG_CONFIG_HOME'), appData: await $.env.get('APPDATA'), home })
  } catch {
    return undefined
  }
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
