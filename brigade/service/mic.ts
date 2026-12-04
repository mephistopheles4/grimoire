// The mic band's data for the Brigade panel an Antigravity lead opens (GRIM-111, S5),
// not for the mod's own band in ../mic-band.tsx. Incantation's listener writes its
// loudness and its voice switch to files in the person's own folder, and reads one
// word back from a file there. No audio and no text is in any of them.

import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname } from 'node:path'
import { commandFile, levelsFile, parseLevels, voiceFile } from '../mic-view.ts'
import type { MicFrame } from '../mic-view.ts'
import { MIC_REFUSALS } from './words.ts'

const MAX_LEVELS_BYTES = 80
const MAX_VOICE_BYTES = 16
const COMMANDS: readonly unknown[] = ['mute', 'unmute', 'mute-voice', 'unmute-voice']

export type Mic = MicFrame & { voice: 'muted' | 'on' }

/** A plain file's text, or undefined when it is no plain file or over the cap. Throws when it is absent. A link is followed, as in files.ts. */
function readSmall(path: string, maxBytes: number): string | undefined {
  const stats = statSync(path)
  return stats.isFile() && stats.size <= maxBytes ? readFileSync(path, 'utf8') : undefined
}

/** What the listener says now, or null when none is running or either file is not in its one shape. */
export function readMic(home = homedir(), now = Date.now()): Mic | null {
  try {
    const frame = parseLevels(readSmall(levelsFile(home), MAX_LEVELS_BYTES), now)
    const voice = readSmall(voiceFile(home), MAX_VOICE_BYTES)?.trim()
    return frame && (voice === 'muted' || voice === 'on') ? { ...frame, voice } : null
  } catch {
    return null
  }
}

/** Leaves one of the four words for the listener, which reads it once and removes it. */
export function writeMicCommand(command: unknown, home = homedir()): { written: string } | { refused: string } {
  if (!COMMANDS.includes(command)) return { refused: MIC_REFUSALS.command }
  const path = commandFile(home)
  try {
    if (!statSync(dirname(path), { throwIfNoEntry: false })?.isDirectory()) return { refused: MIC_REFUSALS.noFolder }
    if (!(statSync(path, { throwIfNoEntry: false })?.isFile() ?? true)) return { refused: MIC_REFUSALS.unwritten }
    writeFileSync(path, command as string)
    return { written: command as string }
  } catch {
    return { refused: MIC_REFUSALS.unwritten }
  }
}
