// The mic's line in the Brigade panel an Antigravity lead opens (GRIM-111, S5, and
// docs/spec/0023-incantation-page.md, S8), not the mod's own band in ../mic-band.tsx.
// Incantation's listener writes its state to a file in the person's own folder, reads one word
// back from a file there, and takes `stop` on its own channel. No audio and no text is in any of them.

import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { commandFile, levelsFile, parseLevels } from '../mic-view.ts'
import { parse } from './wire.ts'
import { MIC_REFUSALS } from './words.ts'

const MAX_LEVELS_BYTES = 80
const MAX_CHANNEL_BYTES = 256
const STOP_MS = 5000
const COMMANDS: readonly unknown[] = ['mute', 'unmute']

export type Mic = { isMuted: boolean }

/** A plain file's text, or undefined when it is no plain file or over the cap. Throws when it is absent. A link is followed, as in files.ts. */
function readSmall(path: string, maxBytes: number): string | undefined {
  const stats = statSync(path)
  return stats.isFile() && stats.size <= maxBytes ? readFileSync(path, 'utf8') : undefined
}

/** Whether the listener's mic is muted, or null when none is running or its file is not in its one shape. */
export function readMic(home = homedir(), now = Date.now()): Mic | null {
  try {
    const frame = parseLevels(readSmall(levelsFile(home), MAX_LEVELS_BYTES), now)
    return frame && { isMuted: frame.word === 'muted' }
  } catch {
    return null
  }
}

/** Leaves one of the two words for the listener, which reads it once and removes it. */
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

/** Where the running listener answers, and its token, as its `readChannel` in the skill's listen.mjs reads them. */
function readChannel(home: string): { port: number; token: string } | undefined {
  try {
    const { port, token } = parse(readSmall(join(dirname(levelsFile(home)), 'listen.json'), MAX_CHANNEL_BYTES) ?? '') ?? {}
    if (Number.isInteger(port) && port >= 1 && port <= 65535 && typeof token === 'string' && /^[0-9a-f]{64}$/.test(token)) return { port, token }
  } catch {
    // None is running.
  }
  return undefined
}

/** Ends the listener, whoever started it. It answers once its mic is closed. */
export function stopMic(home = homedir()): Promise<{ stopped: true } | { refused: string }> {
  return new Promise(done => {
    const refused = { refused: MIC_REFUSALS.unstopped }
    const channel = readChannel(home)
    if (!channel) return done(refused)
    let answer = ''
    const socket = connect({ host: '127.0.0.1', port: channel.port }, () => socket.write(`stop ${channel.token}\n`))
    const patience = setTimeout(() => socket.destroy(), STOP_MS)
    socket.setEncoding('latin1')
    socket.on('data', data => {
      answer += data
      if (answer.length > MAX_CHANNEL_BYTES) socket.destroy()
    })
    socket.on('error', () => {})
    socket.on('close', () => {
      clearTimeout(patience)
      done(answer === 'stopped\n' ? { stopped: true } : refused)
    })
  })
}
