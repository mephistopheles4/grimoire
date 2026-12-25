// The mic's state for the Brigade panel an Antigravity lead opens (GRIM-111, S5, and
// docs/spec/incantation/03-modules.md), for the voice server in ../voice and for the
// Incantation page of a Claude Code chat (incantation C27), not for the
// mod's own band in ../mic-band.tsx. Incantation's listener writes its loudness, its voice
// switch and the newest lines it said to files in the person's own folder, reads one word back
// from a file there, and takes `stop` on its own channel. No audio and no heard word is in any of them.

import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { clickFile, commandFile, isJoinedName, joinedFile, levelsFile, micFile, parseJoined, parseLevels, parseRoomWord, parseSpeakers, parseSpoken, speakersFile, spokenFile, startFile, voiceFile } from '../mic-view.ts'
import type { JoinedChat, MicFrame, MicWord } from '../mic-view.ts'
import { parse } from './wire.ts'
import { MIC_REFUSALS } from './words.ts'

const MAX_LEVELS_BYTES = 80
const MAX_VOICE_BYTES = 16
const MAX_SPEAKERS_BYTES = 4096
/** Three chats, each with an id of 64 characters and a name of 24 letters in UTF-8. */
const MAX_JOINED_BYTES = 1024
/** A Remove for each of them, as CLICK_BYTES in the skill's channel.mjs has it. */
const MAX_CLICK_BYTES = 512
/** Twenty lines of 800 characters, each as long as JSON in UTF-8 can make it. */
const MAX_SPOKEN_BYTES = 128 * 1024
const MAX_CHANNEL_BYTES = 256
/** Incantation's own cap on a file of its (skills/incantation/scripts/lib.mjs, MAX_FILE). */
const MAX_SETTINGS_BYTES = 1_000_000
const STOP_MS = 5000
const COMMANDS: readonly unknown[] = ['mute', 'unmute', 'mute-voice', 'unmute-voice']

/** `room` is the word for joined devices, there only while this computer's mic is muted (incantation C55). */
export type Mic = MicFrame & { voice: 'muted' | 'on'; room?: MicWord }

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
    if (!frame || (voice !== 'muted' && voice !== 'on')) return null
    const room = frame.word === 'muted' ? readRoomWord(home, now) : undefined
    return { ...frame, voice, ...(room && { room }) }
  } catch {
    return null
  }
}

function readRoomWord(home: string, now: number): MicWord | undefined {
  try {
    return parseRoomWord(readSmall(speakersFile(home), MAX_SPEAKERS_BYTES), now)
  } catch {
    return undefined
  }
}

/** Whose mic the listener hears, from the word it keeps in `run/mic` (incantation C28; the pipe contract on GRIM-267): `pc` (ffmpeg, also after the page let go), `page`, `phone`, or `none` (a phone left, and the PC's mic stays closed). */
export type MicFrom = 'pc' | 'page' | 'phone' | 'none'
export function readMicFrom(home = homedir()): MicFrom {
  try {
    const word = readSmall(micFile(home), MAX_VOICE_BYTES)?.trim()
    return word === 'page' ? 'page' : word === 'phone' ? 'phone' : word === 'left' ? 'none' : 'pc'
  } catch {
    return 'pc'
  }
}

/** Whether the page may hold the mic (incantation C28): yes, unless `pageMic` in Incantation's settings is false, as listen.mjs reads it too. */
export function readPageMic(home = homedir()): boolean {
  try {
    const { pageMic } = JSON.parse(readSmall(join(home, '.grimoire', 'incantation', 'settings.json'), MAX_SETTINGS_BYTES) ?? '{}') as { pageMic?: unknown }
    return pageMic !== false
  } catch {
    return true
  }
}

/** Who the listener hears now, as tags, `''` for this computer's mic; none when no fresh file is in its one shape (incantation C55). */
export function readSpeakers(home = homedir(), now = Date.now()): string[] {
  try {
    return parseSpeakers(readSmall(speakersFile(home), MAX_SPEAKERS_BYTES), now)
  } catch {
    return []
  }
}

/** The chats that were brought into the voice room (GRIM-624, GRIM-749). */
export function readJoined(home = homedir(), now = Date.now()): JoinedChat[] {
  try {
    return parseJoined(readSmall(joinedFile(home), MAX_JOINED_BYTES), now)
  } catch {
    return []
  }
}

/** One line said aloud. `by` is a joined chat's name on a line of its own. */
export type SpokenLine = { text: string; by?: string }

/** The newest lines said aloud, for as long as the listener keeps them. One that an app started keeps none. */
export function readSpoken(home = homedir()): SpokenLine[] {
  try {
    const { lines, by } = parseSpoken(readSmall(spokenFile(home), MAX_SPOKEN_BYTES))
    return lines.map((text, n) => ({ text, ...(by?.[n] && { by: by[n] }) }))
  } catch {
    return []
  }
}

/** Asks the mod of one chat to start voice there. Answers whether the request could be left. */
export function askStart(chat: string, home = homedir(), now = Date.now()): boolean {
  try {
    writeFileSync(startFile(home), `${now} ${chat}
`)
    return true
  } catch {
    return false
  }
}

/** The click that waits for the listener, if one does. */
function readWaiting(home: string): string | undefined {
  try {
    return readSmall(commandFile(home), MAX_CLICK_BYTES)
  } catch {
    return undefined
  }
}

/** Leaves one of the four words for the listener, which reads it once and removes it. */
export function writeMicCommand(command: unknown, home = homedir()): { written: string } | { refused: string } {
  if (!COMMANDS.includes(command)) return { refused: MIC_REFUSALS.command }
  try {
    if (!statSync(dirname(commandFile(home)), { throwIfNoEntry: false })?.isDirectory()) return { refused: MIC_REFUSALS.noFolder }
    const isPlain = (path: string) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? true
    if (!isPlain(commandFile(home))) return { refused: MIC_REFUSALS.unwritten }
    const path = clickFile(home, command as string, readWaiting(home))
    if (!isPlain(path)) return { refused: MIC_REFUSALS.unwritten }
    writeFileSync(path, command as string)
    return { written: command as string }
  } catch {
    return { refused: MIC_REFUSALS.unwritten }
  }
}

/** Where the running listener answers, and its token, as its `readChannel` in the skill's listen.mjs reads them. */
export function readChannel(home = homedir()): { port: number; token: string } | undefined {
  try {
    const { port, token } = parse(readSmall(join(dirname(levelsFile(home)), 'listen.json'), MAX_CHANNEL_BYTES) ?? '') ?? {}
    if (typeof port === 'number' && Number.isInteger(port) && port >= 1 && port <= 65535 && typeof token === 'string' && /^[0-9a-f]{64}$/.test(token)) return { port, token }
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

function askChannel(channel: { port: number; token: string }, line: string, patienceMs: number): Promise<string> {
  return new Promise(done => {
    let answer = ''
    const socket = connect({ host: '127.0.0.1', port: channel.port }, () => socket.write(line))
    const patience = setTimeout(() => socket.destroy(), patienceMs)
    socket.setEncoding('utf8')
    socket.on('data', data => {
      answer += data
      if (answer.length > MAX_CHANNEL_BYTES) socket.destroy()
    })
    socket.on('error', () => {})
    socket.on('close', () => {
      clearTimeout(patience)
      done(answer)
    })
  })
}

/** Takes the joined chat of this name out of the voice room. Answers whether it is out now. */
export async function removeJoined(name: unknown, home = homedir()): Promise<boolean> {
  const channel = readChannel(home)
  return isJoinedName(name) && channel !== undefined && ['out\n', 'nobody\n'].includes(await askChannel(channel, `remove ${channel.token} ${name}\n`, STOP_MS))
}

/** Best-effort live settings reload on a running listener (incantation C56). */
export async function reloadMic(home = homedir()): Promise<boolean> {
  const channel = readChannel(home)
  if (!channel) return false
  return (await askChannel(channel, `reload ${channel.token}\n`, STOP_MS)) === 'reloaded\n'
}

export type PreviewResult = { ok: true } | { status: 'no-listener' | 'older-listener' | 'voice-muted' | 'busy' | 'failed' }

/** Previews one cue phrase through a running listener (PC-only), detecting older listeners via ping (incantation C56). */
export async function previewMic(text: string, home = homedir(), patienceMs = 15_000): Promise<PreviewResult> {
  const channel = readChannel(home)
  if (!channel) return { status: 'no-listener' }
  const payload = `${JSON.stringify({ preview: text, token: channel.token })}\n`
  if (Buffer.byteLength(payload, 'utf8') > MAX_CHANNEL_BYTES) return { status: 'failed' }
  const answer = await askChannel(channel, payload, patienceMs)
  if (answer === 'previewed\n') return { ok: true }
  if (answer === 'voice-muted\n') return { status: 'voice-muted' }
  if (answer === 'busy\n') return { status: 'busy' }
  if (answer === '') {
    const alive = (await askChannel(channel, `ping ${channel.token}\n`, 1500)) === 'alive\n'
    return { status: alive ? 'older-listener' : 'no-listener' }
  }
  return { status: 'failed' }
}
