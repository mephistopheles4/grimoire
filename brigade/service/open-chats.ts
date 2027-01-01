// The Claude Code chats that are open now, as their mods tell of them: any voice call of a mod does, and each says it again
// every 30 seconds (GRIM-859). The Incantation page starts voice in one (incantation C173), and the Brigade page lists those
// that lead nothing. In memory alone, and a chat leaves with its connection.

import type { Caller } from './members.ts'

export type OpenChat = {
  chat: string
  who: Caller
  /** Its mod said that it can make this chat a lead. An older mod says nothing of it. */
  canLead: boolean
  /** Its mod tells how far a press on Start listening has got. An older mod does not. */
  canTell: boolean
}
export type OpenChats = {
  note(who: Caller, chat: string, can?: { canLead?: boolean; canTell?: boolean }): void
  on(connection: string): OpenChat | undefined
  /** One for each connection. Two windows can hold the same chat. */
  all(): OpenChat[]
  left(connection: string): void
  /** Hears that a chat came, went, or is another one now. */
  onChange(heard: () => void): void
}

export function openOpenChats(): OpenChats {
  const chats = new Map<string, OpenChat>()
  const listeners: (() => void)[] = []
  const changed = () => listeners.forEach(heard => heard())

  return {
    note(who, chat, { canLead = false, canTell = false } = {}) {
      const was = chats.get(who.connection)
      chats.set(who.connection, { chat, who, canLead: canLead || was?.canLead === true, canTell: canTell || was?.canTell === true })
      if (was?.chat !== chat) changed()
    },
    on: connection => chats.get(connection),
    all: () => [...chats.values()],
    left(connection) {
      if (chats.delete(connection)) changed()
    },
    onChange: heard => void listeners.push(heard),
  }
}
