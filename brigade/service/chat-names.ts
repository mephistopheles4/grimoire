// What a page calls a chat (GRIM-858): its session title, its folder, and when it was last active. Claude Code's come from
// its own session files and Codex's title from its own thread index. Antigravity gives no title. This says facts alone: the
// words are the page's (../panel/draw.js). Whatever cannot be read costs the title and nothing else.

import { realpathSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { App } from '../apps.mjs'
import { MAX_NAME, readSessions } from '../view.ts'
import { oneLine } from '../roster.ts'
import type { SessionRow } from '../roster.ts'
import { codexHome, ownConfig } from './ports.ts'
import { fileCalls } from './sessions.ts'

/** A chat to name: its session's id, its app (Claude Code with none), the folder its connection gave, and what it goes by with no title. */
export type ChatAt = { session: string; app?: App; folder?: string; name?: string }
export type ChatFacts = {
  title?: string
  /** The folder's name to show, never a path: for a worktree in `.claude/worktrees`, its repository's, and "home" for the home folder. */
  folder?: string
  /** When its status last changed. */
  activeAt?: number
  startedAt?: number
  isWorking?: true
  /** The start of its id, only where another chat of the same call reads the same on a list, and as long as it takes to differ. */
  shortId?: string
}
export type ChatNames = {
  /** The facts of each chat, in the order given, from the last read. It asks for the next read and waits for none. */
  of(chats: readonly ChatAt[]): ChatFacts[]
  /** Settles once a read that is due is over, or after `FIRST_MS`: for a page that draws once and looks again seconds later. */
  fresh(): Promise<void>
  close(): void
}

const CLAUDE_CODE: App = 'claude-code'
const EVERY_MS = 5000
/** The longest that a page's answer waits for a read. */
const FIRST_MS = 500
/** A larger file is not read. */
const MAX_INDEX_BYTES = 8 * 1024 * 1024

/** How much of a title counts when two are compared: about what two lines show on a phone. */
const SEEN = 50

const partsOf = (path: string) => path.split(/[\\/]+/).filter(Boolean)
const spelled = (path: string) => partsOf(path).join('/').toLowerCase()

/** The home folder as it is spelled, and as it is with its links followed: a chat can give either. */
function homesOf(home: string): string[] {
  try {
    return [spelled(home), spelled(realpathSync.native(home))]
  } catch {
    return [spelled(home)]
  }
}

/** The name of a folder's checkout, for any system's paths. The home folder is "home": its own name is often the person's, and phones show this. */
function folderName(folder: string, homes: readonly string[]): string | undefined {
  const parts = partsOf(folder)
  const at = parts.findIndex((part, i) => part.toLowerCase() === '.claude' && parts[i + 1]?.toLowerCase() === 'worktrees' && parts[i + 2] !== undefined)
  const own = at > 0 ? parts.slice(0, at) : parts
  if (homes.includes(own.join('/').toLowerCase())) return 'home'
  return oneLine(own.at(-1) ?? '', MAX_NAME) || undefined
}

/** A name for each folder, for a list to pick from: those that read the same have as many of the folders above as tell them apart. */
export function folderNames(folders: readonly string[], home: string): string[] {
  const homes = homesOf(home)
  const names = folders.map(folder => folderName(folder, homes) ?? 'a folder')
  /** Each name's folders above it, the nearest first. None is given for the home folder. */
  const above = folders.map(folder => {
    const own = partsOf(folder)
    if (homes.includes(own.join('/').toLowerCase())) return []
    const parts = own.slice(0, -1)
    const at = parts.findIndex((_, i) => homes.includes(parts.slice(0, i + 1).join('/').toLowerCase()))
    return [...(at < 0 ? [] : ['home']), ...parts.slice(at + 1).map(part => oneLine(part, MAX_NAME))].reverse()
  })
  for (;;) {
    const alike = names.map((name, n) => above[n]!.length > 0 && names.some((one, i) => i !== n && one.toLowerCase() === name.toLowerCase()))
    if (!alike.includes(true)) return names
    alike.forEach((isAlike, n) => isAlike && (names[n] = `${above[n]!.shift()}/${names[n]}`))
  }
}

/** The title of each thread in Codex's index: the newest line of a thread counts. */
function threadTitles(text: string): Map<string, string> {
  const titles = new Map<string, string>()
  for (const line of text.split('\n')) {
    try {
      const { id, thread_name: name } = JSON.parse(line)
      if (typeof id === 'string' && typeof name === 'string') titles.set(id.toLowerCase(), name)
    } catch {
      // A line half written, or none.
    }
  }
  return titles
}

/** What it is given is for a test. */
export function openChatNames({ config = ownConfig(), codex = codexHome(), home = homedir(), everyMs = EVERY_MS }: { config?: string; codex?: string; home?: string; everyMs?: number } = {}): ChatNames {
  let isOpen = true
  let reading: Promise<void> | undefined
  let readAt = 0
  let sessions = new Map<string, SessionRow>()
  let threads = new Map<string, string>()
  let threadsOf = '' // the size and time of the index as it was read
  const files = fileCalls(() => isOpen)
  const homes = homesOf(home)

  async function readThreads(): Promise<void> {
    const path = join(codex, 'session_index.jsonl')
    const found = await stat(path).catch(() => undefined)
    if (!found?.isFile() || found.size > MAX_INDEX_BYTES) {
      threads = new Map()
      threadsOf = ''
      return
    }
    const now = `${found.size} ${found.mtimeMs}`
    if (now === threadsOf) return
    threads = threadTitles(await readFile(path, 'utf8'))
    threadsOf = now
  }

  async function readClaude(): Promise<void> {
    const read = await readSessions(config, files, true)
    if (!read) return
    const next = new Map<string, SessionRow>()
    // One session can be open twice for a moment: the file that changed last counts.
    for (const row of read.rows) {
      const id = row.sessionId!.toLowerCase()
      if (!((next.get(id)?.updatedAt ?? -1) > (row.updatedAt ?? 0))) next.set(id, row)
    }
    sessions = next
  }

  function look(): void {
    const since = Date.now() - readAt
    // Less than 0 when the computer's clock went back.
    if (!isOpen || reading || (since >= 0 && since < everyMs)) return
    readAt = Date.now()
    // A read that fails is tried again at the next look, and what was known stays.
    reading = Promise.allSettled([readClaude(), readThreads()]).then(() => void (reading = undefined))
  }

  function factsOf({ session, app = CLAUDE_CODE, folder, name }: ChatAt): ChatFacts {
    const id = session.toLowerCase()
    const row = app === CLAUDE_CODE ? sessions.get(id) : undefined
    const title = oneLine((app === 'codex' ? threads.get(id) : row?.name) ?? '', MAX_NAME) || oneLine(name ?? '', MAX_NAME)
    const at = folder ?? row?.cwd
    const named = at === undefined ? undefined : folderName(at, homes)
    return {
      ...(title && { title }),
      ...(named && { folder: named }),
      ...(row?.updatedAt !== undefined && { activeAt: row.updatedAt }),
      ...(row?.startedAt !== undefined && { startedAt: row.startedAt }),
      ...(row?.status === 'busy' && { isWorking: true as const }),
    }
  }

  return {
    of(chats) {
      look()
      return withShortIds(chats.map(({ session }) => session), chats.map(factsOf))
    },
    async fresh() {
      look()
      let timer: NodeJS.Timeout | undefined
      await Promise.race([reading, new Promise(done => (timer = setTimeout(done, FIRST_MS)))])
      clearTimeout(timer)
    },
    close: () => void (isOpen = false),
  }
}

/** Gives each chat that reads as another of the list does the start of its id. Times are left out: they would make ids come and go. */
function withShortIds(ids: readonly string[], facts: readonly ChatFacts[]): ChatFacts[] {
  const keys = facts.map(({ title = 'Untitled chat', folder = '' }) => JSON.stringify([title.slice(0, SEEN).toLowerCase(), folder.toLowerCase()]))
  return facts.map((one, n) => {
    const id = ids[n]!
    const twins = ids.filter((other, at) => other !== id && keys[at] === keys[n])
    if (twins.length === 0) return one
    // Codex's ids start with the time, so two chats of one minute share their first 8 characters.
    let length = 8
    while (length < id.length && twins.some(other => other.slice(0, length) === id.slice(0, length))) length++
    return { ...one, shortId: id.slice(0, length) }
  })
}
