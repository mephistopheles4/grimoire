// The Brigade service's names (docs/spec/0016-brigade-service.md, S3.1): its
// data folder, its pipe, its version and its one setting so far. Node runs this
// file as it is, so it keeps to erasable syntax, as the whole folder does.

import { readFileSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { join } from 'node:path'

/** Where one service lives: its data folder and the pipe it answers on. */
export type Place = { folder: string; address: string }

export const SERVER_NAME = 'grimoire-brigade'

/** The version of the plugin this code ships in. */
export const VERSION: string = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', '.claude-plugin', 'plugin.json'), 'utf8')).version

export function pipeAddress(folder: string, account: string, platform: string): string {
  return platform === 'win32' ? `\\\\.\\pipe\\${SERVER_NAME}-${account}` : join(folder, 'service.sock')
}

/** The owner's one service. */
export function ownPlace(): Place {
  const folder = join(homedir(), '.grimoire', 'brigade-service')
  return { folder, address: pipeAddress(folder, userInfo().username, process.platform) }
}

const IDLE_EXIT_MINUTES = 10
/** A day. A longer limit would be no limit, and a timer cannot hold one past 24 days. */
const MAX_IDLE_EXIT_MINUTES = 1440

/** The idle limit in milliseconds: `idleExitMinutes` in the settings file, which only the owner writes, or ten minutes. */
export function readIdleExit(folder: string): number {
  let minutes: unknown
  try {
    minutes = JSON.parse(readFileSync(join(folder, 'settings.json'), 'utf8'))?.idleExitMinutes
  } catch {
    // No file, or one that is not JSON: the default holds.
  }
  const good = typeof minutes === 'number' && minutes > 0 && minutes <= MAX_IDLE_EXIT_MINUTES
  return (good ? (minutes as number) : IDLE_EXIT_MINUTES) * 60000
}
