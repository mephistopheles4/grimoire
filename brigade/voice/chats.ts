// The voice page's list of chats (incantation C124): who is in the voice room, who can join, and the presses that change
// it. The Brigade service's page and the voice server's use it alike, each with its own way to ask the service and to send
// a chat out. Nothing here knows how a page's call came.

import { readJoined } from '../service/mic.ts'
import { nameOf } from '../apps.mjs'
import type { ChatFacts } from '../service/chat-names.ts'
import type { RoomList } from '../service/members.ts'
import type { JoinedChat, RoomApp } from '../mic-view.ts'
import { VOICE_CHATS } from '../service/names.ts'
import type { Place } from '../service/names.ts'
import { callOnce } from '../service/once.ts'
import { parse } from '../service/wire.ts'
import { voiceListRefusal } from '../service/words.ts'
import { readWispSettings } from './settings.ts'

/** How long one look may take, and one **Add**: the chat's own link has 55 seconds (../service/room.ts). */
const LOOK_MS = 3 * 1000
const ADD_MS = 55 * 1000

/** Why nobody can be added now: no service runs, it is one that does not know the list, or it did not answer. */
type Why = 'no-service' | 'version' | 'late'
export type ChatList = {
  /** The room chat first. */
  chats: ({ name: string; app: RoomApp; is?: JoinedChat['is']; isRoom?: true } & ChatFacts)[]
  canJoin: RoomList['canJoin']
  why?: Why
}
/** The service's part of the list, with the chat of the id `add` brought in first. Undefined with no voice. */
export type AskChats = (add?: string) => Promise<RoomList | { why: Why } | undefined>

type Voice = {
  home: string
  /** The app that runs voice. */
  app: RoomApp
  ask: AskChats
  /** Sends the joined chat of this name out. Answers whether it is out. */
  remove(name: unknown): Promise<boolean>
}

/** The refusal of an **Add** for each. `version` among the refusals is another fault: the listener and the service differ. */
const REFUSED_WHY = { 'no-service': 'no-service', version: 'old', late: 'late' } as const

const NOBODY: RoomList = { canJoin: [], facts: {} }

/** One call of the page's: a look, or a press on **Add** or **Remove** and then a look. */
export async function voiceChats({ home, app, ask, remove }: Voice, inputs: unknown): Promise<{ data: ChatList } | { refused: string }> {
  const { add, remove: name } = (inputs ?? {}) as { add?: unknown; remove?: unknown }
  if (add !== undefined && (typeof add !== 'string' || name !== undefined)) return { refused: voiceListRefusal('not-listed') }
  if (name !== undefined && !(await remove(name))) return { refused: voiceListRefusal('unremoved') }
  const answer = await ask(add as string | undefined)
  if (add !== undefined) {
    if (!answer) return { refused: voiceListRefusal('voice-off') }
    if ('why' in answer) return { refused: voiceListRefusal(REFUSED_WHY[answer.why]) }
    if (answer.refused !== undefined) return { refused: answer.refused }
  }
  const { canJoin, facts, room, why } = answer && 'why' in answer ? { ...NOBODY, why: answer.why } : { ...NOBODY, ...answer, why: undefined }
  const joined = readJoined(home).map(({ chat, name, app, is }) => ({ name, app, ...(is && { is }), ...(Object.hasOwn(facts, chat) && facts[chat]) }))
  return { data: { chats: [{ name: readWispSettings(home).name, app, isRoom: true, ...room }, ...joined], canJoin, ...(why && { why }) } }
}

const isText = (value: unknown): value is string => typeof value === 'string'
const isTime = (value: unknown): value is number => typeof value === 'number'

/** What the service said of one chat, with nothing else that came along. */
function readFacts(value: unknown): ChatFacts {
  const { title, folder, shortId, activeAt, startedAt, isWorking } = (value ?? {}) as { [key in keyof ChatFacts]: unknown }
  return {
    ...(isText(title) && { title }), ...(isText(folder) && { folder }), ...(isText(shortId) && { shortId }),
    ...(isTime(activeAt) && { activeAt }), ...(isTime(startedAt) && { startedAt }), ...(isWorking === true && { isWorking }),
  }
}

/** The list as the service sent it over its pipe, or undefined for anything else. */
function readList(text: string): RoomList | undefined {
  const { canJoin, facts, room, refused } = parse(text) ?? {}
  if (!Array.isArray(canJoin) || typeof facts !== 'object' || facts === null) return undefined
  return {
    canJoin: canJoin.flatMap(one => (isText(one?.id) && nameOf(one.app) !== undefined ? [{ id: one.id, app: one.app, ...readFacts(one) }] : [])),
    facts: Object.fromEntries(Object.entries(facts).map(([id, one]) => [id, readFacts(one)])),
    ...(room !== undefined && { room: readFacts(room) }),
    ...(isText(refused) && { refused }),
  }
}

/** Asks the running service over its own pipe, for the voice server, which has no other line to it. It starts none. */
export function askService(place: Pick<Place, 'address'>, conversation: string): AskChats {
  return async add => {
    const answer = await callOnce(place, { name: VOICE_CHATS, args: () => ({ conversation, ...(add !== undefined && { add }) }), ms: add === undefined ? LOOK_MS : ADD_MS })
    if ('text' in answer) return answer.text === '' ? undefined : (readList(answer.text) ?? { why: 'version' })
    return { why: answer.why === 'none' ? 'no-service' : answer.why === 'late' ? 'late' : 'version' }
  }
}
