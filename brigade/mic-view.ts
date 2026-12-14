// The Incantation mic band: what its levels file says, and how the band draws
// it. Pure text and numbers, so the plain tests can drive every line of it.
//
// The listener (skills/incantation) writes ~/.grimoire/incantation/run/levels:
// one line, `<epoch ms> <state word> <24 digits>`. The digits are the
// loudness of the mic, or of Claude's own line while one plays, 0 to 8, one per
// quarter second: no audio and no text. The band
// reads that line and run/voice (`muted` or `on`), and a click on a button
// writes one of four words, `mute`, `unmute`, `mute-voice` or `unmute-voice`,
// to run/command, which the listener reads once and removes. It also reads
// run/spoken, the newest lines Claude has said and where the current group of
// them begins, as JSON; never the person's own words. The band holds no
// path of the plugin and runs no process: it only reads and writes those
// files in the person's own folder.

export type MicWord = 'listening' | 'hearing' | 'thinking' | 'working' | 'speaking' | 'muted'
export type MicFrame = { stamp: number; word: MicWord; digits: string }

export const WORDS: readonly MicWord[] = ['listening', 'hearing', 'thinking', 'working', 'speaking', 'muted']
export const BARS = 24
const LINE = /^(\d{1,16}) (listening|hearing|thinking|working|speaking|muted) ([0-8]{24})\r?\n?$/

/** A reading older than this is no reading: the listener has gone. */
export const FRESH_MS = 10_000
/** The band polls this often while a listener is writing, and this often
 *  again at a slow beat while none is. */
export const TICK_MS = 250
export const SLOW_EVERY = 8
/** The colour of a new state takes this many steps, this far apart. */
export const EASE_STEPS = 4
export const EASE_MS = 75

/** The file's text as a frame, or null: any other shape, or a stamp more than
 *  FRESH_MS from `now` either way. */
export function parseLevels(text: unknown, now: number): MicFrame | null {
  if (typeof text !== 'string' || text.length > 80) return null
  const m = LINE.exec(text)
  if (m === null) return null
  const stamp = Number(m[1])
  if (!Number.isFinite(now) || Math.abs(now - stamp) > FRESH_MS) return null
  return { stamp, word: m[2] as MicWord, digits: m[3]! }
}

const BLOCKS = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█', '█']
/** One block per digit, lightly smoothed with its neighbours so the row moves
 *  as a wave and not as steps; a muted mic is a flat line of dots. */
export function bars(digits: string, word: MicWord): string {
  if (word === 'muted') return '·'.repeat(BARS)
  const d = [...digits].map(c => Number(c))
  return d
    .map((v, i) => {
      const a = d[i - 1] ?? v
      const b = d[i + 1] ?? v
      return BLOCKS[Math.min(8, Math.max(0, Math.round((a + 2 * v + b) / 4)))]
    })
    .join('')
}

export const HUES: Record<MicWord, string> = {
  listening: '#6f9bd1',
  hearing: '#7ec27e',
  thinking: '#d9b25b',
  working: '#e09a5b',
  speaking: '#b490e0',
  muted: '#8a8f9c',
}

const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)
/** The colour k of the way from one hex colour to another, k from 0 to 1. */
export function mix(a: string, b: string, k: number): string {
  const t = Math.min(1, Math.max(0, k))
  return `#${[0, 1, 2].map(i => Math.round(channel(a, i) + (channel(b, i) - channel(a, i)) * t).toString(16).padStart(2, '0')).join('')}`
}

/** The word's colour at a step of the change from the word before it. */
export const colorAt = (from: MicWord, to: MicWord, step: number): string => mix(HUES[from], HUES[to], step / EASE_STEPS)

export const labelOf = (word: MicWord): string => `mic: ${word}`
/** What the button says, and the one word a click writes. */
export const toggleFor = (word: MicWord): { label: string; command: 'mute' | 'unmute' } =>
  word === 'muted' ? { label: 'Unmute mic', command: 'unmute' } : { label: 'Mute mic', command: 'mute' }
/** The second button: the listener's own voice, apart from the mic. */
export const voiceToggleFor = (muted: boolean): { label: string; command: 'mute-voice' | 'unmute-voice' } =>
  muted ? { label: 'Unmute voice', command: 'unmute-voice' } : { label: 'Mute voice', command: 'mute-voice' }

const sepOf = (dir: string): string => (dir.includes('\\') ? '\\' : '/')
const runFile = (home: string, name: string): string => {
  const s = sepOf(home)
  return [home.replace(/[\\/]+$/, ''), '.grimoire', 'incantation', 'run', name].join(s)
}
export const levelsFile = (home: string): string => runFile(home, 'levels')
export const commandFile = (home: string): string => runFile(home, 'command')
/** `muted` or `on`: whether the listener's voice is muted, written by the listener. */
export const voiceFile = (home: string): string => runFile(home, 'voice')

/**
 * `phone` while a phone holds the mic, `left` once it left; no file is the PC's own mic (docs/spec/incantation/03-modules.md).
 * `page` while the PC's Incantation page holds it, and `page-left` once the page let go and the PC's own mic holds it again (incantation C28).
 */
export const micFile = (home: string): string => runFile(home, 'mic')
export const PHONE_LEFT = "The phone left. Unmute here to use this PC's mic."
export const PAGE_LEFT = "The page let go of the mic, so the PC's mic is used."
/** The band's line for what run/mic holds: a phone that left, or a page that let go. */
export const micNote = (text: unknown): string | null => {
  const word = typeof text === 'string' ? text.trim() : ''
  return word === 'left' ? PHONE_LEFT : word === 'page-left' ? PAGE_LEFT : null
}

/** One word a line, written by the listener while it runs (docs/spec/incantation/03-modules.md): what the band says about the voices. */
export const voicesFile = (home: string): string => runFile(home, 'voices')
/** S8.2's line: the listener and the Brigade service speak different pipe versions. */
export const VERSIONS_LINE = 'Voice and the Brigade service are from different versions. Stop voice and start it again.'
/** S8.7.2's lines for the voices, in the order the band shows them. */
export const VOICES_LINES: ReadonlyArray<readonly [string, string]> = [
  ['heard', 'Joined phones hear this mic.'],
  ['no-echo', "This PC has no echo canceller, so phones don't hear this mic."],
  ['unmixed', "This PC can't play the phones' voices here; the lines still play."],
]
/** The band's line for what run/voices holds: the versions line alone, else each word's line, in one. */
export const voicesNote = (text: unknown): string | null => {
  const words = typeof text === 'string' && text.length <= 200 ? text.split('\n').map(w => w.trim()) : []
  if (words.includes('mismatch')) return VERSIONS_LINE
  const lines = VOICES_LINES.filter(([word]) => words.includes(word)).map(([, line]) => line)
  return lines.length ? lines.join(' ') : null
}

/** The newest lines said, written by the listener; no file is no lines. */
export const spokenFile = (home: string): string => runFile(home, 'spoken')

/** Who the listener hears now, or heard within the last second (incantation C55). */
export const speakersFile = (home: string): string => runFile(home, 'speakers')
/** A name of docs/spec/incantation/03-modules.md, as it stands in a phone's tag: letters, digits, spaces and hyphens. */
export const TAG_NAME = String.raw`[\p{L}\p{N}][\p{L}\p{N} -]{0,39}`
/** The most sources heard at once: this computer's mic and six phones (docs/spec/incantation/03-modules.md). */
export const MAX_SPEAKERS = 7
const SPEAKER_TAG = new RegExp(`^\\[voice from (?:the owner|${TAG_NAME}) on "${TAG_NAME}"\\]$`, 'u')

/** That file's tags, `''` for this computer's mic, or none for any other shape and for one that is not fresh (S3.2). */
export function parseSpeakers(text: unknown, now: number): string[] {
  try {
    const { stamp, tags } = JSON.parse(String(text)) as { stamp?: unknown; tags?: unknown }
    const isFresh = typeof stamp === 'number' && Number.isFinite(now) && Math.abs(now - stamp) <= FRESH_MS
    const isTags = Array.isArray(tags) && tags.length <= MAX_SPEAKERS && tags.every(tag => tag === '' || (typeof tag === 'string' && SPEAKER_TAG.test(tag)))
    if (isFresh && isTags) return tags as string[]
  } catch {
    // Not the listener's file.
  }
  return []
}

/** That file's word for joined devices, there while this computer's mic is muted; undefined with none, or with an older listener (incantation C55). */
export function parseRoomWord(text: unknown, now: number): MicWord | undefined {
  try {
    const { stamp, room } = JSON.parse(String(text)) as { stamp?: unknown; room?: unknown }
    const isFresh = typeof stamp === 'number' && Math.abs(now - stamp) <= FRESH_MS
    return isFresh ? WORDS.find(word => word === room) : undefined
  } catch {
    return undefined
  }
}

/** The Incantation page's request to start voice, written by the Brigade service: `<epoch ms> <chat id>`. */
export const startFile = (home: string): string => runFile(home, 'start')

/** A request older than this starts nothing, so one left behind opens no mic later. */
export const START_MS = 10_000

/** That file's request, or null for any other shape and for one that is too old. */
export function parseStart(text: unknown, now: number): { stamp: number; chat: string } | null {
  const m = typeof text === 'string' && text.length <= 80 ? /^(\d{1,16}) ([0-9a-f-]{36})\r?\n?$/.exec(text) : null
  return m && Math.abs(now - Number(m[1])) <= START_MS ? { stamp: Number(m[1]), chat: m[2]! } : null
}

/** The mark that the person sent a typed message, which the listener reads once and removes. */
export const typedFile = (home: string): string => runFile(home, 'typed')

/** Whether a prompt is the person's own message: typed here, on the phone, or in an app that hosts the
 *  session. A plugin's (a heard turn's included), another session's, a task's and a hidden one are not. */
export const isTyped = (e: { origin?: { kind?: string }; isMeta?: boolean }): boolean =>
  e.isMeta !== true && ['composer', 'bridge', 'sdk'].includes(e.origin?.kind ?? '')

/** The lines said, and the index of the first one said after the person's last message. */
export type Spoken = { from: number; lines: string[] }

/** That file's lines, or none for any other shape. */
export function parseSpoken(text: unknown): Spoken {
  try {
    const { from, lines } = JSON.parse(String(text)) as { from?: unknown; lines?: unknown }
    if (Array.isArray(lines) && lines.every(l => typeof l === 'string')) return { from: Math.max(0, Math.trunc(Number(from)) || 0), lines }
  } catch {
    // Not the listener's file.
  }
  return { from: 0, lines: [] }
}

/** This many rows of spoken lines show at once, and a press moves this many. */
export const SPOKEN_ROWS = 6
export const SPOKEN_STEP = 5

const cells = (s: string): number => [...s].reduce((n, c) => n + (c.codePointAt(0)! >= 0x1100 ? 2 : 1), 0)

/** One line as rows of at most `cols` cells, broken at spaces, a longer word broken inside. */
function wrapLine(text: string, cols: number): string[] {
  const rows: string[] = []
  let row = ''
  for (const word of text.split(' ')) {
    const joined = row === '' ? word : `${row} ${word}`
    if (cells(joined) <= cols) {
      row = joined
      continue
    }
    if (row !== '') rows.push(row)
    row = ''
    for (const c of word) {
      if (cells(row + c) > cols) {
        rows.push(row)
        row = ''
      }
      row += c
    }
  }
  return [...rows, row]
}

/** The rows to show: at most SPOKEN_ROWS, opening at the newest and at no line
 *  before the current group, then `up` rows above that. With them, how many lines
 *  begin above them, and how far up the window really is. */
export function spokenWindow({ from, lines }: Spoken, cols: number, up: number): { rows: string[]; earlier: number; up: number } {
  const width = Math.max(8, Math.trunc(cols) || 80) - 2
  const all = lines.flatMap((l, line) => wrapLine(l, width).map((text, i) => ({ text: `${i === 0 ? '› ' : '  '}${text}`, first: i === 0, line })))
  const newest = Math.max(0, all.length - SPOKEN_ROWS, all.findIndex(r => r.line === from))
  const at = Math.min(newest, Math.max(0, Math.trunc(up) || 0))
  const start = newest - at
  return { rows: all.slice(start, start + SPOKEN_ROWS).map(r => r.text), earlier: all.slice(0, start).filter(r => r.first).length, up: at }
}

/** The person's home folder from the engine's environment: an absolute path
 *  of sane length, else undefined. */
export function homeFrom(profile: unknown, home: unknown): string | undefined {
  for (const v of [profile, home]) {
    if (typeof v !== 'string' || v.length === 0 || v.length > 260 || /[\0\r\n]/.test(v)) continue
    if (/^[A-Za-z]:[\\/]/.test(v) || v.startsWith('/')) return v
  }
  return undefined
}

const UP = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█', '█']
const DOWN = ['▔', '▔', '▀', '▀', '▀', '█', '█', '█', '█']
/** The terminal's wave: two mirrored rows of blocks meeting at a centre line,
 *  the 24 readings stretched with a cosine blend to `cols` columns, so the rows
 *  are as wide as the terminal (8 to 2000). A muted mic is a flat line. */
export function fullWidth(digits: string, word: MicWord, cols: number): [string, string] {
  const n = Math.max(8, Math.min(2000, Math.trunc(cols) || 80))
  if (word === 'muted') return ['▁'.repeat(n), '▔'.repeat(n)]
  const d = [...digits].map(c => Number(c) || 0)
  const m = d.length || 1
  const s = Array.from({ length: n }, (_, i) => {
    const x = (i / (n - 1)) * (m - 1)
    const a = d[Math.floor(x)] ?? 0
    const b = d[Math.min(m - 1, Math.floor(x) + 1)] ?? 0
    const v = a + (b - a) * ((1 - Math.cos(Math.PI * (x - Math.floor(x)))) / 2)
    return Math.min(8, Math.max(0, Math.round(v)))
  })
  return [s.map(v => UP[v]).join(''), s.map(v => DOWN[v]).join('')]
}

/** The newest reading's moment as the mod keeps it. The listener's stamp is
 *  when it wrote the file, which can be a reading early or late, and that slid
 *  the whole loudness outline by a reading against the wave. Instead, match the
 *  new readings against the last ones to see how many places they moved, and
 *  advance by exactly that many readings (the stamp's expected shift weighs the
 *  match). The stamp only resets the count when it drifts by more than two
 *  readings. Returns the new line; its `t` is the moment. */
export type Line = { t: number; stamp: number; digits: string }
export function advanceLine(line: Line, stamp: number, digits: string, ms: number): Line {
  if (line.t < 0 || line.digits.length !== digits.length) return { t: stamp, stamp, digits }
  const n = digits.length
  const expected = (stamp - line.stamp) / ms
  let best = 0
  let bestScore = Infinity
  for (let k = 0; k <= Math.min(8, n - 4); k++) {
    let miss = 0
    for (let i = 0; i < n - k; i++) if (digits[i] !== line.digits[i + k]) miss++
    const score = miss / (n - k) + 0.15 * Math.abs(k - expected)
    if (score < bestScore) {
      bestScore = score
      best = k
    }
  }
  let t = line.t + best * ms
  if (Math.abs(t - stamp) > 2 * ms) t = stamp
  return { t, stamp, digits }
}

// Phone access (docs/spec/incantation/03-modules.md): while its switch is on, the
// Brigade service writes run/network, and every chat's band draws one line of it. No file is a switch
// that is off.

/** What the service writes while phone access is on: its address or why nothing listens, and who has joined. */
export const phoneFile = (home: string): string => runFile(home, 'network')

export type PhoneWhy = 'public' | 'adapter' | 'unread' | 'moved' | 'unsupported' | 'port' | 'expired' | 'certificate' | 'renew'
/** `owner` is the owner's display name, when one is set, and `host` marks the owner's own phones (S6.8.3). */
export type PhoneBand = { link?: string; why?: PhoneWhy; endsAt?: number; owner?: string; joined: { person: string; phone: string; host?: true }[] }

const WHYS: readonly unknown[] = ['public', 'adapter', 'unread', 'moved', 'unsupported', 'port', 'expired', 'certificate', 'renew']
const BAND_NAME = /^[\p{L}\p{N} -]{1,32}$/u
const BAND_LINK = /^https:\/\/[0-9A-Za-z.:[\]-]{1,80}\/$/

/** The file's text as the band's line, or null for any other shape. */
export function parsePhoneBand(text: unknown): PhoneBand | null {
  if (typeof text !== 'string' || text.length > 8192) return null
  let given: { link?: unknown; why?: unknown; endsAt?: unknown; owner?: unknown; joined?: unknown }
  try {
    given = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof given !== 'object' || given === null || !Array.isArray(given.joined) || given.joined.length > 32) return null
  const joined: PhoneBand['joined'] = []
  for (const one of given.joined as { person?: unknown; phone?: unknown; host?: unknown }[]) {
    if (typeof one?.person !== 'string' || typeof one?.phone !== 'string' || !BAND_NAME.test(one.person) || !BAND_NAME.test(one.phone)) return null
    if (one.host !== undefined && one.host !== true) return null
    joined.push({ person: one.person, phone: one.phone, ...(one.host ? { host: true as const } : {}) })
  }
  const why = WHYS.includes(given.why) ? (given.why as PhoneWhy) : undefined
  const link = typeof given.link === 'string' && BAND_LINK.test(given.link) ? given.link : undefined
  if (why === undefined && link === undefined) return null
  const endsAt = typeof given.endsAt === 'number' && Number.isFinite(given.endsAt) ? given.endsAt : undefined
  if (given.owner !== undefined && (typeof given.owner !== 'string' || !BAND_NAME.test(given.owner))) return null
  const owner = given.owner as string | undefined
  return { ...(link ? { link } : {}), ...(why ? { why } : {}), ...(endsAt !== undefined ? { endsAt } : {}), ...(owner ? { owner } : {}), joined }
}

/** Why nothing listens, in the band's and the reply's words (S4.4, S5.4, S5.5). */
export const PHONE_WHY_SAYS: { [why in PhoneWhy]: string } = {
  public: 'This network is not marked Private in Windows, so nothing listens. Mark it Private in Windows settings, or use another network.',
  adapter: 'Multiplayer needs one Wi-Fi or Ethernet network. Nothing listens.',
  unread: 'This computer did not say which network it is on, so nothing listens. It tries again by itself.',
  moved: 'This computer is not on the network you turned multiplayer on for, so nothing listens. Go back to that network, or turn multiplayer off and on to use it here.',
  unsupported: 'Multiplayer works on Windows, macOS and Linux.',
  port: 'The phone port is in use, so nothing listens.',
  expired: 'The phone certificate has ended, so nothing listens. Type /incantation phone renew.',
  certificate: 'The phone certificate could not be made or read, so nothing listens. Type /incantation phone renew.',
  renew: "This computer's address changed. Type /incantation phone renew; each phone then goes past the warning once more.",
}

/** How near its end the phone certificate is when the band and the on reply say to renew it. */
export const RENEW_MS = 30 * 24 * 60 * 60 * 1000

/** The band's lines: `Multiplayer is on` with the address and who has joined, or why nothing listens; then what to do. */
export function phoneBandLines(band: PhoneBand, now: number): string[] {
  if (band.why || !band.link) return [`Multiplayer is on. ${PHONE_WHY_SAYS[band.why ?? 'unread']}`]
  // `(host)` holds brackets, which no name can, so a look-alike name never reads as the owner (S6.8.3).
  const who = band.joined.length === 0 ? 'No phone has joined.' : band.joined.map(({ person, phone, host }) => `${person}${host ? ' (host)' : ''} joined on "${phone}"`).join(' · ')
  const lines = [`Multiplayer is on${band.owner ? `, hosted by ${band.owner}` : ''}: ${band.link} · ${who}`]
  if (band.joined.length === 0) lines.push('If this computer asks whether Node may accept connections, allow it. On Windows, allow Private networks only. On a Mac, this lets every Node program accept connections.')
  if (band.endsAt !== undefined && band.endsAt - now < RENEW_MS) lines.push(`The phone certificate ends on ${new Date(band.endsAt).toISOString().slice(0, 10)}. Type /incantation phone renew.`)
  return lines
}
