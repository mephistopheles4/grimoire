// Reads a Codex lead's own chat for the Brigade page (GRIM-869), from the items that Codex's own program lists of it. That
// program runs beside the app's and only reads: it does not resume the chat. Brigade's and Incantation's own lines stand there
// as the person's messages, so each is told by how it begins. The codes that let such a line count as the owner's in that chat
// reach no page. As for a Claude Code lead (./lead-talk.ts), nothing read here is written to disk, and no error of it is logged.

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
/** The most requests that one ask of a page makes. */
const MAX_REQUESTS = 20

type Fields = Record<string, unknown>
const fieldsOf = (v: unknown): Fields => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Fields) : {})

// --- the codes ---

const CODE = '[a-z0-9]{6}'
/** A code in its tag, wherever it stands. */
const TAGS = new RegExp(`\\[(brigade|voice|room) ${CODE}(?=\\]| from )`, 'g')
/** Where a tag is surely one with a code, so that no word of six letters that someone put in such brackets is taken for one: the sentence that vouches for it, and a line of Brigade's or Incantation's own. */
const VOUCHED = new RegExp(`begins with \\[(?:brigade|voice|room) (${CODE})\\]`, 'g')
const BRIGADES = new RegExp(`^\\[brigade (${CODE})\\] (?:The owner pressed|Someone who joined|A message from|Brigade inbox)`)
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

/** One message in the person's place: the owner's words, a guest's, or a line that Brigade or Incantation brought. `hasCode`: it began with a tag that had one. */
function sorted(text: string, hasCode: boolean): Said[] {
  if (SENTENCE_OPENS.test(text)) {
    const sentence = SENTENCES.find(one => text.startsWith(one))
    return [CONNECTED, ...(sentence === undefined ? [] : person(text.slice(sentence.length)))]
  }
  if (text.startsWith(OWNER_OPENS)) return hasCode ? person(text.slice(OWNER_OPENS.length)).map(({ text: words }) => ({ from: 'owner', text: words })) : [OTHER]
  if (text.startsWith(`[brigade] ${GUEST_OPENS}`)) return text.includes(GUEST_ENDS) ? person(text.slice('[brigade] '.length)) : [OTHER]
  if (text.startsWith(`[brigade] ${FIRST_LINES.voice}`)) return delivery(text.slice('[brigade] '.length))!
  if (/^\[(?:brigade|voice|room)/.test(text)) return (!text.startsWith('[room') && delivery(text)) || [OTHER]
  return person(text)
}

function ofPerson(given: string): Said[] {
  const isBeside = BESIDE.test(given)
  const at = isBeside ? given.lastIndexOf(REQUEST) : -1
  // What stands beside the words can hold such a heading itself, so the last one counts.
  const text = (!isBeside ? given : at < 0 ? '' : given.slice(at + REQUEST.length)).trim()
  const said = sorted(withoutTags(text), new RegExp(TAGS.source).exec(text)?.index === 0)
  if (!isBeside) return said
  const last = said.findLast(({ from }) => from !== 'brigade')
  if (last) last.text += `\n${LEFT_OUT}`
  return last || text !== '' ? said : [{ from: 'owner', text: LEFT_OUT }]
}

type Item = { id: string; isKnown: boolean; at?: number; said: Said[]; codes: string[] }

/** What one entry of Codex's list adds to the conversation. Anything that no line here names stays out. */
function letIn(entry: unknown): Item {
  const { item, startedAtMs, completedAtMs } = fieldsOf(entry)
  const { type, id, content, text, moderation } = fieldsOf(item)
  if (typeof id !== 'string') throw new Error('no id')
  const at = type === 'userMessage' ? startedAtMs : completedAtMs
  const its = { id, ...(typeof at === 'number' && { at }) }
  const codesIn = (one: string) => [...one.matchAll(VOUCHED)].map(found => found[1]!)
  if (type === 'userMessage' && Array.isArray(content)) {
    const whole = content.map(fieldsOf).flatMap(({ type: is, text: words }) => (is === 'text' && typeof words === 'string' ? [words] : is === 'image' || is === 'localImage' ? ['[image]'] : is === 'audio' || is === 'localAudio' ? ['[file]'] : [])).join('\n')
    return { ...its, isKnown: true, said: ofPerson(whole), codes: [...codesIn(whole), ...[BRIGADES, SPOKEN].flatMap(own => own.exec(whole)?.[1] ?? [])] }
  }
  if (type === 'agentMessage' && typeof text === 'string') {
    // What the app itself does not show.
    const isHidden = ['hide', 'block'].includes(fieldsOf(fieldsOf(moderation).display).mode as string)
    const said: Said[] = isHidden ? [{ from: 'brigade', text: 'The app hid an answer of the lead.' }] : text.trim() === '' ? [] : [{ from: 'lead', text }]
    return { ...its, isKnown: true, said, codes: codesIn(text) }
  }
  return { ...its, isKnown: KINDS.has(type as string) && type !== 'userMessage' && type !== 'agentMessage', said: [], codes: [] }
}

// --- the reader ---

/** `older` is where the items before the first one are asked for, and null when there are none. */
type Known = { items: Item[]; older: string | null; codes: Set<string>; isOdd: boolean }
type Kept = { known?: Known; isNoted?: boolean }

export function openCodexTalk({ codex, noted }: { codex: KeptCodex; /** Takes a fixed word for the log. */ noted(what: string): void }): CodexTalk {
  let isOpen = true
  const kept = keepChats((): Kept => ({}))

  /** Up to `limit` items before `cursor`, the newest first. Fewer are asked for when their answer is too big, as pictures can make it. */
  async function listed(session: string, cursor: string | undefined, limit: number): Promise<{ items: Item[]; next: string | null }> {
    const answer = await codex.ask('thread/items/list', { threadId: session, limit, sortDirection: 'desc', ...(cursor !== undefined && { cursor }) })
    if (answer === 'big' && limit > 1) return listed(session, cursor, Math.ceil(limit / 5))
    const { data, nextCursor } = fieldsOf(typeof answer === 'string' ? undefined : answer.result)
    if (!Array.isArray(data)) throw new Error('none')
    return { items: data.map(letIn), next: typeof nextCursor === 'string' ? nextCursor : null }
  }

  /** What is known with what is new. An item that is known and stands no more above an older one was taken back. */
  async function newest(session: string, known: Known | undefined): Promise<Known> {
    const places = new Map(known?.items.map(({ id }, n) => [id, n]))
    const fresh: Item[] = []
    let cursor: string | null | undefined
    let place: number | undefined
    for (let asked = 0; asked < (known ? MAX_REQUESTS : 1) && cursor !== null && place === undefined; asked++) {
      const { items, next } = await listed(session, cursor, known && asked === 0 ? FEW : MANY)
      const to = items.findIndex(({ id }) => places.has(id))
      fresh.push(...(to < 0 ? items : items.slice(0, to)))
      if (to >= 0) place = places.get(items[to]!.id)
      cursor = next
    }
    const isOdd = fresh.length > 0 ? !fresh.some(({ isKnown }) => isKnown) : known?.isOdd === true
    const codes = new Set([...(known?.codes ?? []), ...fresh.flatMap(one => one.codes)])
    fresh.reverse()
    // With no known item among the newest, what is known is too far up to go on from.
    return known && place !== undefined ? { ...known, items: [...known.items.slice(0, place + 1), ...fresh], codes, isOdd } : { items: fresh, older: cursor ?? null, codes, isOdd }
  }

  const messagesOf = ({ items }: Known): Talk[] => items.flatMap(({ id, at, said }) => said.map((one, n) => ({ mark: markOf(id, n), ...(at !== undefined && { at }), ...one })))
  /** A message as a page gets it. The codes go first, so that no cut leaves half of one. */
  const shown = (text: string, codes: readonly string[], known: Known | undefined) => cut(withoutCodes(text, new Set([...codes, ...(known?.codes ?? [])])))

  async function answer(one: Kept, session: string, codes: readonly string[], ask: Ask): Promise<Conversation> {
    try {
      const known = (one.known = await newest(session, one.known))
      let messages = messagesOf(known)
      for (let asked = 0; asked < MAX_REQUESTS && known.older !== null && !isEnough(messages, false, ask); asked++) {
        const { items, next } = await listed(session, known.older, MANY)
        known.items = [...items.reverse(), ...known.items]
        known.older = next
        for (const code of items.flatMap(item => item.codes)) known.codes.add(code)
        messages = messagesOf(known)
      }
      one.isNoted = false
      const part = partFor(messages, known.older === null, ask)
      return { ...part, messages: part.messages.map(message => ({ ...message, ...shown(message.text, codes, known) })), ...(known.isOdd && { isLost: true as const }) }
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
      return found && shown(found.text, codes, known).text
    },
    shownAs(session, codes, text) {
      const [first] = ofPerson(text)
      return first && shown(first.text, codes, kept.of(session)?.known).text
    },
    close() {
      isOpen = false
      kept.close()
      return codex.close()
    },
  }
}
