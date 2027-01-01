// Reads a Codex lead's own chat for the Brigade page (GRIM-869), from the items that Codex's own program lists of it. That
// program runs beside the app's and only reads: it does not resume the chat. Brigade's and Incantation's own lines stand there
// as the person's messages, so each is told by how it begins. The codes that let such a line count as the owner's in that chat
// are taken out of what a page gets, but for the cases that brigade-service C214 names. As for a Claude Code lead (./lead-talk.ts), nothing read here is written to disk, and no error of it is logged.

import { sentenceOf as voiceSentenceOf } from '../voice/tools.ts'
import type { KeptCodex } from './codex-app-server.ts'
import { cut, delivery, isEnough, keepChats, LEFT_OUT, markOf, OTHER, partFor, person } from './lead-talk.ts'
import type { Ask, Conversation, Said, Talk } from './lead-talk.ts'
import { FIRST_LINES, guestPressed, ownerLineOf, panelSentenceOf, sentenceOf } from './words.ts'

export type CodexTalk = {
  /** What the chat `session` holds `before` or `after` a mark, or its newest. `codes` are those the service gave that chat. Never rejects. */
  read(session: string, codes: readonly string[], ask: Ask): Promise<Conversation>
  /** The text of one message as a page was given it, while it is in memory: to open a link of it. */
  textOf(session: string, codes: readonly string[], mark: string): string | undefined
  /** How a message that goes in from the Brigade page will read in the conversation, so that the page knows it there. */
  shownAs(session: string, codes: readonly string[], text: string): string | undefined
  /** Settles once Codex's program has ended. */
  close(): Promise<void>
}

/** How many items one request asks for: first a few, since mostly nothing is new, then more. */
const FEW = 5
const MANY = 50
/** The most lists that one ask of a page asks for of what is new, and again of what is older. The smaller ones after a too big answer are not counted. */
const MAX_REQUESTS = 20

type Fields = Record<string, unknown>
const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}
const fieldsOf = (v: unknown): Fields => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Fields) : {})

// --- the codes ---

const CODE = '[a-z0-9]{6}'
/** A code in its tag, wherever it stands. */
const TAGS = new RegExp(`\\[(brigade|voice|room) ${CODE}(?=\\]| from )`, 'g')
/** Where a tag is surely one with a code, so that no word of six letters that someone put in such brackets is taken for one: in the sentence that vouches for it, and first in a line of Brigade's or Incantation's own. */
const VOUCHED = new RegExp(`begins with \\[(?:brigade|voice|room) (${CODE})\\]`, 'g')
const BRIGADES = new RegExp(`^\\[brigade (${CODE})\\] (?:The owner pressed|Someone who joined|A message from|Brigade inbox|Skill page submission)`)
const SPOKEN = new RegExp(`^\\[voice (${CODE})(?:\\]| from )[\\s\\S]* line \\d+-[a-z0-9]{4}(?:\\n|$)`)

const withoutTags = (text: string) => text.replace(TAGS, '[$1')
const withoutCodes = (text: string, codes: Iterable<string>) => {
  let left = withoutTags(text)
  for (const code of codes) left = left.replaceAll(code, LEFT_OUT)
  return left
}

// --- what is let in ---

/** The kinds of items that Codex 0.180.0 has. Of these the two first are messages. */
const KINDS = new Set(['userMessage', 'agentMessage', 'hookPrompt', 'functionCallOutput', 'plan', 'reasoning', 'commandExecution', 'fileChange', 'mcpToolCall', 'dynamicToolCall', 'collabAgentToolCall', 'subAgentActivity', 'webSearch', 'imageView', 'sleep', 'imageGeneration', 'enteredReviewMode', 'exitedReviewMode', 'contextCompaction'])

const OWNER_OPENS = withoutTags(ownerLineOf('000000'))
const [GUEST_OPENS, GUEST_ENDS] = guestPressed('\0').split('\0') as [string, string]
const SENTENCES = [panelSentenceOf, sentenceOf, voiceSentenceOf].map(of => withoutTags(of('000000')))
const SENTENCE_OPENS = /^(?:Brigade delivers here|Voice is on) from now on\. In this chat, /
const CONNECTED: Said = { from: 'brigade', text: 'Brigade was connected to this chat.' }

/** What the app and an editor put before the words that someone typed, and the heading that the words stand under. */
const BESIDE = /^# (?:Context from my IDE setup|Files mentioned by the user):/
const REQUEST = '\n## My request for Codex:'

/** What stands as the owner's own, whoever it says it is from. */
const typed = (text: string): Said[] => (text.trim() === '' ? [] : [{ from: 'owner', text: text.trim() }])

/** One message in the person's place: the owner's words, a guest's, or a line that Brigade or Incantation brought. `isOurs`: a line with a tag may count as Brigade's or Incantation's. In Codex it does when the tag had a code. */
export function sortLine(text: string, isOurs: boolean): Said[] {
  if (SENTENCE_OPENS.test(text)) {
    const sentence = SENTENCES.find(one => text.startsWith(one))
    return [CONNECTED, ...(sentence === undefined ? [] : typed(text.slice(sentence.length)))]
  }
  if (/^\[(?:brigade|voice|room)/.test(text) && !isOurs) return [OTHER]
  if (text.startsWith(OWNER_OPENS)) return typed(text.slice(OWNER_OPENS.length))
  if (text.startsWith(`[brigade] ${GUEST_OPENS}`)) return text.includes(GUEST_ENDS) ? person(text.slice('[brigade] '.length)) : [OTHER]
  if (text.startsWith(`[brigade] ${FIRST_LINES.voice}`)) return delivery(text.slice('[brigade] '.length))!
  if (/^\[(?:brigade|voice|room)/.test(text)) return (!text.startsWith('[room') && delivery(text)) || [OTHER]
  return typed(text)
}

const hasCodeFirst = (text: string) => new RegExp(TAGS.source).exec(text)?.index === 0
/** Any page in the chat can put words in, so only a line with a coded tag is taken for Brigade's or Incantation's. */
const ofApp = (words: string | null): Said[] => (words !== null && hasCodeFirst(words) ? sortLine(withoutTags(words), true) : [OTHER])

/** What someone wrote, without what the app or an editor put before it. `isBeside`: something was. */
function requestIn(whole: string): { text: string; isBeside: boolean } {
  const given = whole.trimStart()
  // Another heading with the request's own under it is the app's too.
  const isBeside = BESIDE.test(given) || (/^# [^\n]*:\s*\n/.test(given) && given.includes(REQUEST))
  // What stands beside the words can hold such a heading itself, so the last one counts.
  const at = isBeside ? given.lastIndexOf(REQUEST) : -1
  return { text: (!isBeside ? given : at < 0 ? '' : given.slice(at + REQUEST.length)).trim(), isBeside }
}

function ofPerson(given: string): Said[] {
  const { text, isBeside } = requestIn(given)
  const said = answered(text) ?? sortLine(withoutTags(text), hasCodeFirst(text))
  return isBeside ? withBeside(said, [LEFT_OUT]) : said
}

// --- what the Codex app wraps ---

/** What the app gives as the text of a message that a page in the chat put in. Its words stand beside it, in a placeholder. */
const APP_SAYS = 'An MCP app initiated this message. Read the untrusted_input tool output.'
const APP_INPUT = 'codex-untrusted-app-input:'

/** The words that a page put in, or null when they can't be read, and undefined for a message that no page put in. */
function appWords({ text, text_elements: elements }: Fields): string | null | undefined {
  const given = (Array.isArray(elements) ? elements : []).flatMap(one => {
    const { placeholder } = fieldsOf(one)
    return typeof placeholder === 'string' && placeholder.startsWith(APP_INPUT) ? [placeholder.slice(APP_INPUT.length)] : []
  })
  if (given.length === 0 && text !== APP_SAYS) return undefined
  if (given.length !== 1 || text !== APP_SAYS) return null
  const { version, message } = fieldsOf(parsed(given[0]!))
  const { source, text: words } = fieldsOf(message)
  return version === 1 && source === 'mcp_app' && typeof words === 'string' ? words : null
}

const REPLY_TAG = 'send_user_message_question_reply'
/** The owner's answers to what the lead asked with the app's own question, or undefined for any other text. */
function answered(text: string): Said[] | undefined {
  if (!text.startsWith(`<${REPLY_TAG}>`)) return undefined
  const end = `</${REPLY_TAG}>`
  const given = text.endsWith(end) ? parsed(text.slice(REPLY_TAG.length + 2, -end.length)) : undefined
  const answers = (Array.isArray(given) ? given : []).map(one => fieldsOf(one).answer)
  return answers.length > 0 && answers.every(one => typeof one === 'string' && one.trim() !== '') ? [{ from: 'owner', text: answers.join('\n') }] : [OTHER]
}

/** Adds what stood beside the words, such as `[image]`, to the last of them. */
function withBeside(said: Said[], beside: string[]): Said[] {
  if (beside.length === 0) return said
  const last = said.findLastIndex(({ from }) => from !== 'brigade')
  if (last < 0) return said.length > 0 ? said : [{ from: 'owner', text: beside.join('\n') }]
  return said.map((one, n) => (n === last ? { ...one, text: [one.text, ...beside].join('\n') } : one))
}

type Item = { id: string; isKnown: boolean; at?: number; said: Said[]; codes: string[] }

/** What one entry of Codex's list adds to the conversation. Anything that no line here names stays out. */
function letIn(entry: unknown): Item {
  const { item, startedAtMs, completedAtMs } = fieldsOf(entry)
  const { type, id, content, text, moderation } = fieldsOf(item)
  if (typeof id !== 'string') throw new Error('no id')
  const at = type === 'userMessage' ? startedAtMs : completedAtMs
  const its = { id, ...(typeof at === 'number' && { at }) }
  const codesIn = (one: string) => [...(SENTENCE_OPENS.test(one) ? one.matchAll(VOUCHED) : [])].map(found => found[1]!)
  const linesCodesIn = (one: string, kinds = [BRIGADES, SPOKEN]) => kinds.flatMap(own => own.exec(one)?.[1] ?? [])
  if (type === 'userMessage' && Array.isArray(content)) {
    const parts = content.map(fieldsOf)
    // The words are told by how they begin, and a picture can stand before them.
    const texts = parts.filter(({ type: is, text: words }) => is === 'text' && typeof words === 'string')
    const beside = parts.flatMap(({ type: is }) => (is === 'image' || is === 'localImage' ? ['[image]'] : is === 'audio' || is === 'localAudio' ? ['[file]'] : []))
    // Any page can put a line in, and a code learned from it is a word that goes. Brigade's own the service knows, or learns from what was typed.
    const put = texts.map(appWords).filter(one => one !== undefined)
    if (put.length > 0) return { ...its, isKnown: true, said: put.length === 1 && texts.length === 1 ? withBeside(ofApp(put[0]!), beside) : [OTHER], codes: put.flatMap(one => (one === null ? [] : linesCodesIn(one, [SPOKEN]))) }
    const whole = texts.map(one => one.text as string).join('\n')
    return { ...its, isKnown: true, said: withBeside(ofPerson(whole), beside), codes: [...codesIn(requestIn(whole).text), ...linesCodesIn(requestIn(whole).text)] }
  }
  if (type === 'agentMessage' && typeof text === 'string') {
    // What the app itself does not show.
    const isHidden = ['hide', 'block'].includes(fieldsOf(fieldsOf(moderation).display).mode as string)
    const said: Said[] = isHidden ? [{ from: 'brigade', text: 'The app hid an answer of the lead.' }] : text.trim() === '' ? [] : [{ from: 'lead', text }]
    return { ...its, isKnown: true, said, codes: [] }
  }
  return { ...its, isKnown: KINDS.has(type as string) && type !== 'userMessage' && type !== 'agentMessage', said: [], codes: [] }
}

// --- the reader ---

/** `older` is where the items before the first one are asked for, and null when there are none. */
type Known = { items: Item[]; older: string | null; isOdd: boolean; /** Not asked again before this time. */ restsUntil?: number }
/** Stands for an item that is over the limit by itself. Its answer gives no way to go on, so nothing before it can be read. */
const WALL: Item = { id: 'wall', isKnown: true, said: [{ from: 'brigade', text: 'Something here is too large to show. What came before it is in Codex.' }], codes: [] }
const REST_MS = 30_000
/** `size`: the most items to ask for at once, after an answer that was too big. */
type Kept = { known?: Known; isNoted?: boolean; size?: number }

export function openCodexTalk({ codex, noted }: { codex: KeptCodex; /** Takes a fixed word for the log. */ noted(what: string): void }): CodexTalk {
  let isOpen = true
  const kept = keepChats((): Kept => ({}))
  /** The codes that were read in each chat. They outlast the chat's text, so that one which was known never shows later. */
  const learned = new Map<string, Set<string>>()
  const learn = (session: string, items: Item[]) => learned.set(session, new Set([...(learned.get(session) ?? []), ...items.flatMap(one => one.codes)]))

  /** Up to `limit` items before `cursor`, the newest first. Fewer are asked for when their answer is too big, as pictures can make it. */
  async function listed(one: Kept, session: string, cursor: string | undefined, most: number): Promise<{ items: Item[]; next: string | null }> {
    const limit = Math.min(most, one.size ?? most)
    const answer = await codex.ask('thread/items/list', { threadId: session, limit, sortDirection: 'desc', ...(cursor !== undefined && { cursor }) })
    if (answer === 'big') {
      // It stays so for this chat, or the program would end and start again at each ask.
      one.size = Math.ceil(limit / 5)
      return limit > 1 ? listed(one, session, cursor, one.size) : { items: [WALL], next: null }
    }
    const { data, nextCursor } = fieldsOf(typeof answer === 'string' ? undefined : answer.result)
    if (!Array.isArray(data)) throw new Error('none')
    return { items: data.map(letIn), next: typeof nextCursor === 'string' ? nextCursor : null }
  }

  /** What is known with what is new. An item that is known and stands no more above an older one was taken back. */
  async function newest(one: Kept, session: string): Promise<Known> {
    const { known } = one
    if (known?.restsUntil !== undefined && Date.now() < known.restsUntil) return known
    const places = new Map(known?.items.map(({ id }, n) => [id, n]))
    const fresh: Item[] = []
    let cursor: string | null | undefined
    let place: number | undefined
    for (let asked = 0; asked < (known ? MAX_REQUESTS : 1) && cursor !== null && place === undefined; asked++) {
      const { items, next } = await listed(one, session, cursor, known && asked === 0 ? FEW : MANY)
      const to = items.findIndex(({ id }) => places.has(id))
      fresh.push(...(to < 0 ? items : items.slice(0, to)))
      if (to >= 0) place = places.get(items[to]!.id)
      cursor = next
    }
    const isOdd = fresh.length > 0 ? !fresh.some(({ isKnown }) => isKnown) : known?.isOdd === true
    learn(session, fresh)
    fresh.reverse()
    // With no known item among the newest, what is known is too far up to go on from.
    const items = known && place !== undefined ? [...known.items.slice(0, place + 1), ...fresh] : fresh
    return { items, older: known && place !== undefined ? known.older : (cursor ?? null), isOdd, ...(items.length === 1 && items[0] === WALL && { restsUntil: Date.now() + REST_MS }) }
  }

  const messagesOf = ({ items }: Known): Talk[] => items.flatMap(({ id, at, said }) => said.map((one, n) => ({ mark: markOf(id, n), ...(at !== undefined && { at }), ...one })))
  /** A message as a page gets it. The codes go first, so that no cut leaves half of one. */
  const shown = (session: string, text: string, codes: readonly string[]) => cut(withoutCodes(text, new Set([...codes, ...(learned.get(session) ?? [])])))

  async function answer(one: Kept, session: string, codes: readonly string[], ask: Ask): Promise<Conversation> {
    try {
      const known = (one.known = await newest(one, session))
      let messages = messagesOf(known)
      for (let asked = 0; asked < MAX_REQUESTS && known.older !== null && !isEnough(messages, false, ask); asked++) {
        const { items, next } = await listed(one, session, known.older, MANY)
        known.items = [...items.reverse(), ...known.items]
        known.older = next
        learn(session, items)
        messages = messagesOf(known)
      }
      one.isNoted = false
      const part = partFor(messages, known.older === null, ask)
      return { ...part, messages: part.messages.map(message => ({ ...message, ...(message.name !== undefined && { name: shown(session, message.name, codes).text }), ...shown(session, message.text, codes) })), ...(known.isOdd && { isLost: true as const }) }
    } catch {
      one.known = undefined
      if (!one.isNoted && isOpen) noted('lead chat unread')
      one.isNoted = true
      return { messages: [], hasOlder: false, isLost: true }
    }
  }

  return {
    read: (session, codes, ask) => kept.inTurn(session, one => answer(one, session, codes, ask)),
    textOf(session, codes, mark) {
      const known = kept.of(session)?.known
      const found = known && messagesOf(known).find(one => one.mark === mark)
      return found && shown(session, found.text, codes).text
    },
    shownAs(session, codes, text) {
      const [first] = ofPerson(text)
      return first && shown(session, first.text, codes).text
    },
    close() {
      isOpen = false
      kept.close()
      return codex.close()
    },
  }
}
