// Reads an Antigravity lead's own chat for the Brigade page (GRIM-869), from the record that Antigravity keeps of it. The app's
// hook gives its path (./hook-burn.ts), and a whole copy can stand beside it, since the one that it names cuts long
// texts. The format is Antigravity's own and not documented; the rows are those of its desktop app on 1 January 2027. What
// reaches a page is a list of what is let in: `letIn`. As for a Claude Code lead (./lead-talk.ts), nothing read here is
// written to disk, and no error of it is logged.

import { lstat, realpath } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { realPath } from './checkout.ts'
import { sortLine } from './codex-talk.ts'
import { cut, delivery, keepChats, OTHER, partFor, person, readRecord } from './lead-talk.ts'
import type { Ask, Conversation, Fields, Format, Said, Talk, Talked } from './lead-talk.ts'
import { isLocal, isNamedInside, localPath } from './local-files.ts'
import { FIRST_LINES } from './words.ts'

export type AgyTalk = {
  /** What the hook told of a chat that is no member's. The first good path of a chat stays. */
  seen(told: { conversation?: unknown; transcript?: unknown }): void
  /** What the chat `session` holds `before` or `after` a mark, or its newest. Never rejects. */
  read(session: string, ask: Ask): Promise<Conversation>
  /** The text of one message that a page was given, while it is in memory: to open a link of it. */
  textOf(session: string, mark: string): string | undefined
  /** How a message that goes in from the Brigade page will read in the conversation, so that the page knows it there. */
  shownAs(text: string): string | undefined
  close(): void
}

const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const MAX_PATH = 4096
/** Whether a real path lies in the folder `outer`, which may be gone. */
const holds = (outer: string, real: string) => {
  try {
    return isNamedInside(real, realPath(outer))
  } catch {
    return false
  }
}
/** How many chats' paths are kept. */
const MOST_CHATS = 500

/** The record that the hook names, and the one beside it that cuts no text. */
const NAMED = 'transcript.jsonl'
const WHOLE = 'transcript_full.jsonl'
/** Whether a path ends as the record of the chat `id` does. */
const isRecordOf = (path: string, id: string, name: string) => path.replaceAll('\\', '/').toLowerCase().endsWith(`/${id}/.system_generated/logs/${name}`)

// --- what is let in ---

const OPENS = '<USER_REQUEST>'
const CLOSES = '</USER_REQUEST>'
/** The end of a request: what follows is nothing, or the app's own next part. The words of the request and that part can both hold the tag too. */
const ENDS = /<\/USER_REQUEST>(?=\s*(?:$|<[A-Z_]+>)|\n<)/

/** How each line begins or ends that Brigade itself brings (an entry of the inbox, what a skill's page sent, a wake), and how a voice line ends, the room's or Incantation's. */
const BRIGADES_OWN = /^\[brigade\] (?:Brigade inbox, message \d+\.|Skill page submission: )| · note \d+-[\w-]+$/
const VOICES_OWN = /^\[voice[^\n]*(?: ·|\]) line \d+(?:-\w+)?$/m

/**
 * One message in the person's place. Brigade's and Incantation's own lines stand there too. They have no code in this app, so any
 * page in the chat can copy one, and the lead takes its words for the owner's. Only the forms that are real hide words here;
 * another line that begins like one says that something else came. `isCut`: the record cut the text, and so the end of its form.
 */
function ofPerson(content: string, isCut?: boolean): Said[] {
  const text = content.trim()
  const isVoice = text.startsWith('[voice') || text.startsWith(FIRST_LINES.voice)
  if (isVoice) return isCut || VOICES_OWN.test(text) ? delivery(text)! : [OTHER]
  // Claude Code's own form of a command, of which `person` shows a part. Here somebody wrote it.
  if (text.startsWith('<command-')) return [{ from: 'owner', text }]
  if (!/^\[(?:brigade|room)/.test(text)) return person(text)
  const said = sortLine(text, true)
  return said[0]?.from === 'brigade' && !isCut && !BRIGADES_OWN.test(text) ? [OTHER] : said
}

/** What stands in a request, from the text after its opening tag. Undefined when it has no end and the record did not cut it. */
function ofRequest(request: string, isCut?: boolean): Said[] | undefined {
  const end = request.search(ENDS)
  // In a cut text the app's next part may not be whole, so there any end tag ends the request.
  const to = end < 0 && isCut ? request.indexOf(CLOSES) : end
  if (to < 0 && !isCut) return undefined
  // With a second end tag, or a cut that may have taken it, the first can be the person's own, and then there was more.
  const isShort = isCut || request.includes(CLOSES, to + CLOSES.length)
  return ofPerson(to < 0 ? request : request.slice(0, to), end < 0).map(one => (isShort && one.from !== 'brigade' ? { ...one, isCut: true } : one))
}

/** A text that the record cut has a line in its middle that says how much is gone. Only what stands before that line is kept. */
function startOfCut({ content, truncated_fields: fields }: Fields): { text: unknown; isCut?: true } {
  const at = typeof content === 'string' && Array.isArray(fields) && fields.includes('content') ? content.search(/\n?<truncated \d+ bytes>/) : -1
  return at < 0 ? { text: content } : { text: (content as string).slice(0, at), isCut: true }
}

type Sorted = { said: Said[]; isKnown: boolean }

/** What one row adds to the conversation. Anything that no line here names stays out. */
function letIn(row: Fields): Sorted {
  const { type, source, status } = row
  const { text: content, isCut } = startOfCut(row)
  if (type === 'USER_INPUT') {
    // What stands beside the request, such as the open file, is the app's.
    const from = typeof content === 'string' ? content.indexOf(OPENS) : -1
    const said = from < 0 ? undefined : ofRequest((content as string).slice(from + OPENS.length), isCut)
    return { said: said ?? [OTHER], isKnown: said !== undefined }
  }
  if (type === 'PLANNER_RESPONSE') {
    if (content !== undefined && content !== null && typeof content !== 'string') return { said: [], isKnown: false }
    // One still being written comes again once it is whole.
    return { said: status === 'RUNNING' || !content || content.trim() === '' ? [] : [{ from: 'lead', text: content, ...(isCut && { isCut }) }], isKnown: true }
  }
  // A step, whose kinds are many. Something new in a person's place is not one.
  const isStep = typeof type === 'string' && (source === 'MODEL' || source === 'SYSTEM')
  return { said: isStep ? [] : [OTHER], isKnown: isStep }
}

type Row = { step: number; /** When the step was made: a new message at an old step has another. */ madeAt: string; isPersons: boolean; messages: Talk[] }

const ANTIGRAVITY: Format<Row> = {
  rowOf(row) {
    const { step_index: step, created_at: at, type } = row
    if (typeof step !== 'number' || !Number.isSafeInteger(step)) return undefined
    return { step, madeAt: String(at), id: `${step} ${String(at)}`, at, isPersons: type === 'USER_INPUT', ...letIn(row) }
  },
  chain(rows, isAllRead) {
    const on: Row[] = []
    const places = new Map<number, number>()
    for (const row of rows) {
      const known = places.get(row.step)
      const place = known !== undefined && on[known]?.step === row.step ? known : undefined
      if (place !== undefined && !(row.isPersons && row.madeAt !== on[place]!.madeAt)) {
        // The same step, written again.
        on[place] = row
        continue
      }
      // A person's new message at a step that is there, or above all that was read: what stood from it on was taken back.
      if (place !== undefined) on.length = place
      else if (row.isPersons && on.length > 0 && row.step < on[0]!.step) on.length = 0
      places.set(row.step, on.length)
      on.push(row)
    }
    return { messages: on.flatMap(({ messages }) => messages), isToStart: isAllRead }
  },
  isRewritten: true,
}

// --- the reader ---

/**
 * `before` has the messages as they were last read. `turn` goes up each time that something changed among them, and each mark
 * that a page gets ends with it. It starts from the time, so a mark from before this chat left memory fits no more.
 */
type Kept = { talked?: Talked<Row>; before?: Talk[]; turn: number; isNoted?: boolean }
const isSame = (one: Talk, other: Talk | undefined) => one.mark === other?.mark && one.text === other.text && one.isCut === other.isCut

/** Whether `now` has the messages of `before` as they stood, as far as both reach, and only adds at the ends. */
function onlyAdds(before: readonly Talk[], now: readonly Talk[]): boolean {
  const placeIn = (all: readonly Talk[], one: Talk | undefined) => all.findIndex(({ mark }) => mark === one?.mark)
  const [from, at] = [placeIn(before, now[0]), placeIn(now, before[0])]
  const [older, newer] = from >= 0 ? [before.slice(from), now] : at >= 0 ? [before, now.slice(at)] : [before, []]
  return older.every((one, n) => isSame(one, newer[n]))
}

type Parts = {
  /** Takes a fixed word for the log. */
  noted(what: string): void
  /** Whether a live lead has this id, in lower case. Its path is never let go. */
  isLive(id: string): boolean
  /** The worktrees of the members. What lies in one, a member can write. */
  worktrees(): readonly string[]
}

export function openAgyTalk({ noted, isLive, worktrees }: Parts): AgyTalk {
  let isOpen = true
  const kept = keepChats((): Kept => ({ turn: Date.now() }))
  /** Where each chat's record is, by the chat's id, in the order they were first told of. */
  const paths = new Map<string, string>()

  /** The real path of one record, or a throw. It is checked at each read, since a link and a member can come later. */
  async function checked(path: string, id: string, name: string): Promise<string> {
    const real = await realpath(path)
    if (!isLocal(real) || !isRecordOf(real, id, name) || worktrees().some(one => holds(one, real)) || !(await lstat(real)).isFile()) throw new Error('refused')
    return real
  }
  const placeOf = (path: string, id: string) =>
    checked(join(dirname(path), WHOLE), id, WHOLE).catch((problem: NodeJS.ErrnoException) => {
      if (problem.code !== 'ENOENT') throw problem
      return checked(path, id, NAMED)
    })

  /** The messages with the marks that a page gets. With a changed turn no mark that it holds fits, so it gets the newest anew: a message can come in above one that it has. */
  const messagesOf = ({ talked, turn }: Kept) => talked!.chain().messages.map(one => ({ ...one, mark: `${one.mark}.${turn}` }))

  async function answer(one: Kept, id: string, ask: Ask): Promise<Conversation> {
    const path = paths.get(id)
    if (path === undefined) return { messages: [], hasOlder: false, isUnplaced: true }
    try {
      const bare = (mark: string | undefined) => mark?.split('.')[0]
      const talked = (one.talked = await readRecord(ANTIGRAVITY, await placeOf(path, id), one.talked, { before: bare(ask.before), after: bare(ask.after) }))
      const { messages, isToStart } = talked.chain()
      if (one.before?.length && !onlyAdds(one.before, messages)) one.turn++
      one.before = messages
      one.isNoted = false
      // A chat that leads has messages, so a whole record with none is one whose kinds have changed.
      const isOdd = talked.isOdd || (isToStart && messages.length === 0 && talked.rows.length > 0)
      return { ...partFor(messagesOf(one), isToStart, ask), ...(isOdd && { isLost: true as const }) }
    } catch {
      one.talked = undefined
      if (!one.isNoted && isOpen) noted('lead chat unread')
      one.isNoted = true
      return { messages: [], hasOlder: false, isLost: true }
    }
  }

  return {
    seen({ conversation, transcript }) {
      if (!isOpen || typeof conversation !== 'string' || !ID.test(conversation) || typeof transcript !== 'string' || transcript.length > MAX_PATH) return
      const id = conversation.toLowerCase()
      // By its spelling alone: nothing on disk is looked at, as a look at a network path already signs in there.
      const path = localPath(transcript)
      if (paths.has(id) || path === undefined || !isRecordOf(path, id, NAMED)) return
      paths.set(id, path)
      if (paths.size <= MOST_CHATS) return
      const oldest = [...paths.keys()].find(other => other !== id && !isLive(other))
      if (oldest !== undefined) paths.delete(oldest)
    },
    read(session, ask) {
      const id = session.toLowerCase()
      return kept.inTurn(id, one => answer(one, id, ask))
    },
    textOf(session, mark) {
      const one = kept.of(session.toLowerCase())
      return one?.talked && messagesOf(one).find(message => message.mark === mark)?.text
    },
    shownAs(text) {
      const [first] = ofRequest(`${text}${CLOSES}`) ?? []
      return first && cut(first.text).text
    },
    close() {
      isOpen = false
      kept.close()
      paths.clear()
    },
  }
}
