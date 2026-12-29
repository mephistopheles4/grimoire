// The leads' inboxes (brigade-service C51 to C54; ADRs 0052, 0089 and 0090): each one's messages, limits, timers, waiters
// and hand-overs, in memory alone. Who calls, who may send, and the first line that names a sender are the member rules'
// (./members.ts). A lead is its Brigade id here, and nothing else of it is known.

import { createHash } from 'node:crypto'
import { QUIET_MAX_MS, ROUTINE } from '../routine.ts'
import { MAX_CARRIED_TEXT, MAX_ITEMS } from './hand-over.ts'
import type { CarriedLead, CarriedLeadEntry, CarriedNews } from './hand-over.ts'
import type { Settings } from './names.ts'
import type { VoiceItem } from './room.ts'
import { FIRST_LINES, INBOX_SAYS } from './words.ts'

const HOUR_MS = 60 * 60 * 1000
/** A deliverer is one from its call until this long after its last (brigade-service C54). */
const DELIVERER_MS = 60 * 1000
/** An entry out to a chat with no outcome in this long failed its try. */
const OUT_MS = 30 * 1000
/** After this many failed tries an entry goes to the pull. */
const MAX_DELIVERY_TRIES = 3
/** How often a lead's note may wake it, and its oracle's messages; and the oracle's room in its inbox (GRIM-558, D3 and D4). */
const NOTE_WAKE_MS = 5 * 60000
const ORACLE_WAKE_MS = 60000
const MAX_ORACLE_HELD = 20

/** Who sent an entry (GRIM-558, D7). */
type HeldKind = 'member' | 'lead' | 'oracle' | 'ownerCopy' | 'service' | 'note'

/**
 * An entry with its delivery (brigade-service C54): the connection that holds it out to a chat and until when,
 * the tries that failed, whether it went to the pull after its third, and the connection whose answer carries it
 * by pull until that answer is written.
 */
type Held = {
  kind: HeldKind
  text: string
  /** Names who sent it. */
  firstLine: string
  n: number
  tries: number
  out?: { connection: string; timer: NodeJS.Timeout }
  toPull?: boolean
  pulledBy?: AbortSignal
  /** A wake of an oracle's registration that has ended (brigade-service C118). */
  isDropped?: boolean
  /** The member's id: the sender's, for the repeat (GRIM-403), or the one an owner's copy went to. */
  from?: string
  /** The sending lead's Brigade id, for a hand-over to name it (GRIM-559 D4). */
  fromLead?: string
  /** A routine kind's message (ROUTINE), with when it came and the timer that lets it wake the lead at QUIET_MAX_MS. */
  routine?: { at: number; timer: NodeJS.Timeout }
  /** The folder a sender that is no member of the service says it was launched in, for the lead's quiet-member watch to match to a session (GRIM-425). */
  folder?: string
  /** Called once the lead has an owner's copy (GRIM-538). */
  onSeen?: () => void
  /** It goes beside the lead's next answer and wakes nobody (GRIM-558): an oracle message within the minute, or a note within 5 minutes. */
  rides?: boolean
  /** What a line of the service's own tells of lost messages, for a hand-over to carry it (brigade-service C192). */
  news?: CarriedNews
  /** It is for this lead alone, so a take-over leaves it here (GRIM-773). */
  stays?: boolean
  /** An oracle message's own text, before a count of dropped ones was put ahead of it. */
  base?: string
}

/** A line of the service's own that `put` or `replace` left in an inbox, to hand back to this module. */
export type ServiceLine = Held

/** The chat's deliverer of a lead's queue: its connection, when it last called, and the waits it has open (brigade-service C54). */
type Deliverer = { connection: string; at: number; waiting: number; leave?: () => void; isWorking?: boolean }

/** One turn of the voice room on its way to a lead: its number in the queue, its failed tries, and the connection that holds it out. */
type LeadVoice = VoiceItem & { n: number; tries: number; out?: string; timer?: NodeJS.Timeout }

/** One entry a deliverer takes out to its chat, by its number. */
export type Delivery = { n: number; text: string; routine?: true; folder?: string; voice?: true }
/** What a deliverer says of an entry: the chat took it, refused it, never answered, or it waited for the owner's own message. */
export type DeliveryOutcome = 'taken' | 'refused' | 'silent' | 'deferred'

type Box = {
  held: Held[]
  /** The voice room's turns for this lead, the oldest first. They go to its chat's deliverer alone, never beside an answer. */
  voice: LeadVoice[]
  /** The numbers of those a deliverer took out and the room has since thrown away, which it is told to drop. */
  dropped: number[]
  next: number
  /** When each member's message of the last hour was handed out. */
  handed: number[]
  waits: Set<() => void>
  /** The inbox a merge moved this one into, where a wait still open on this one looks from then on (GRIM-683). */
  mergedInto?: Box
  deliverer?: Deliverer
  hourTimer?: NodeJS.Timeout
  /** Each member's message of the last hour that went out, by sender and its text's digest alone: the same again is a repeat (GRIM-403). */
  told: { from: string; digest: string; at: number }[]
  /** Sends refused since the count was last shown, by sender name, and those a hand-over carried as one number (GRIM-558, GRIM-562). */
  refused: Map<string, number>
  refusedCarried: number
  /** The oracle's messages its room dropped since the lead last took one (GRIM-558). */
  oracleDropped: number
  /** Whether the note may be written at three quarters of the room again, and when the note and the oracle last woke the lead. */
  noteArmed: boolean
  noteWokeAt?: number
  oracleWokeAt?: number
  oracleTimer?: NodeJS.Timeout
  /** The answers of read with no member on their way: once one is written, the counts were shown (GRIM-558, D6). */
  readBy: Set<AbortSignal>
}

/** A session's message to a lead. */
export type Sent = {
  kind: 'member' | 'lead' | 'oracle'
  text: string
  firstLine: string
  /** The name a refused sender goes by in the note. */
  sender: string
  /** The sending member's id. */
  from?: string
  /** The sending lead's Brigade id. */
  fromLead?: string
  folder?: string
}

/** What became of a send: refused for a full room, held by the hour's cap, on its way to the chat, or waiting for the lead's next call. */
export type SendEnd = 'full' | 'capped' | 'delivered' | 'waiting'

/** A message a hand-over file carried, with its sender as this run knows it. */
export type TakenOn = Pick<Held, 'n' | 'text' | 'firstLine' | 'from' | 'fromLead'> & { kind: 'member' | 'lead' | 'oracle' }

/** One wait's look at an inbox. When a merge ends that inbox, it goes on in the one that got its messages (GRIM-683). */
export type Watch = {
  /** Whether something may wake the lead: not an entry that only rides (GRIM-558). */
  mayWake(): boolean
  /** Calls `then` at each change that may matter to a wait. Answers the way to stop it. */
  onChange(then: () => void): () => void
}

export type LeadInboxesOptions = {
  settings: Pick<Settings, 'maxHeld' | 'maxWakesPerHour'>
  /** Whether a connection that has called is still open. */
  isOpen: (connection: string) => boolean
  /** Called when a session's message came or left, and once a lead took news of lost messages. */
  onLosable?: () => void
  /** The words that tell of a crash, by the ids of the members it names. */
  crashSays: (members: readonly string[]) => string
}

const digestOf = (text: string) => createHash('sha256').update(text).digest('hex')
const wakeAll = (box: Box) => {
  for (const wake of [...box.waits]) wake()
}
/** Whether a session sent it: the service's own lines and the copies of the owner's messages are not lost with it. */
const isMessage = ({ kind }: Held) => kind === 'member' || kind === 'lead' || kind === 'oracle'
const isHandedOut = (held: Held) => held.out !== undefined || held.pulledBy !== undefined
const entryOf = (held: Held) => INBOX_SAYS.entry(held.n, held.firstLine, held.text)
/** The entries that take room of the 20: not the owner's copies, the oracle's or the note (GRIM-538, GRIM-558). */
const inRoom = ({ kind }: Held) => kind !== 'ownerCopy' && kind !== 'oracle' && kind !== 'note'
const roomOf = (box: Box) => box.held.filter(inRoom).length
const waitingOf = (box: Box) => box.held.filter(held => held.kind !== 'note').length
const refusedOf = (box: Box) => [...box.refused.values()].reduce((all, n) => all + n, box.refusedCarried)

export function openLeadInboxes({ settings, isOpen, onLosable, crashSays }: LeadInboxesOptions) {
  const boxes = new Map<string, Box>()

  function boxOf(id: string): Box {
    let box = boxes.get(id)
    if (!box) boxes.set(id, (box = { held: [], voice: [], dropped: [], next: 1, handed: [], waits: new Set(), told: [], refused: new Map(), refusedCarried: 0, oracleDropped: 0, noteArmed: true, readBy: new Set() }))
    return box
  }

  // --- what may go, and when ---

  /** The messages that may go now, in order: a member's only while the hour's cap has room, and every other always. */
  function takable(box: Box): Held[] {
    box.handed = box.handed.filter(at => at > Date.now() - HOUR_MS)
    let room = settings.maxWakesPerHour - box.handed.length
    return box.held.filter(held => held.kind !== 'member' || room-- > 0)
  }

  /** Whether an entry goes only beside an answer, waking nobody: past the cap, or riding (GRIM-558). */
  const rides = (held: Held, free: ReadonlySet<Held>) => held.rides === true || !free.has(held)

  /** Whether a chat's deliverer waits on this queue now: from its call until a minute after its last, on an open connection. */
  function hasDelivererIn({ deliverer: d }: Box, lapseMs = DELIVERER_MS): boolean {
    return d !== undefined && isOpen(d.connection) && (d.waiting > 0 || Date.now() - d.at < lapseMs)
  }

  /** What the pull may hand out: everything that may go while no deliverer waits, else what failed three tries. */
  function pullable(box: Box): Held[] {
    const going = box.held.filter(held => held.pulledBy === undefined)
    if (!hasDelivererIn(box)) return going
    // Past the cap, or riding, an entry goes beside the next answer even with a deliverer attached (GRIM-558, D2).
    const free = new Set(takable(box))
    return going.filter(held => held.toPull || (!held.out && rides(held, free)))
  }

  function mayWake(box: Box): boolean {
    const free = new Set(takable(box))
    return pullable(box).some(held => !rides(held, free))
  }

  /**
   * What a chat's deliverer may take now (GRIM-403): everything that may go while the lead works, or once one message that
   * wakes it may go, else nothing: a routine message waits for either, or for QUIET_MAX_MS, when its timer clears it.
   */
  function forChat(box: Box): Held[] {
    // Past the cap, a member's message rides with what goes, and never wakes the lead itself (GRIM-558, D2).
    if (box.deliverer?.isWorking === true) return box.held
    const free = new Set(takable(box))
    // Only a waking message not yet out counts, so one out to the chat lets no routine message through as a wake of its
    // own; and it goes first, so a page that takes one at a time (panel.ts) wakes for it and not for a routine one.
    const wakes = box.held.filter(held => !rides(held, free) && held.routine === undefined)
    if (!wakes.some(held => !held.toPull && !isHandedOut(held))) return []
    return [...wakes, ...box.held.filter(held => !wakes.includes(held))]
  }

  /** A member's message the cap holds frees when the oldest of the hour leaves it: a lead that waits, or its deliverer, hears it then. */
  function armHour(box: Box): void {
    clearTimeout(box.hourTimer)
    box.hourTimer = undefined
    const free = takable(box)
    if (free.length === box.held.length || box.handed.length === 0) return
    const at = Math.min(...box.handed) + HOUR_MS
    box.hourTimer = setTimeout(() => {
      box.hourTimer = undefined
      wakeAll(box)
      armHour(box)
    }, Math.max(0, at - Date.now()) + 10)
    box.hourTimer.unref()
  }

  // --- what comes in ---

  function add(box: Box, entry: Omit<Held, 'n' | 'tries'>): Held {
    const held: Held = { ...entry, n: box.next++, tries: 0 }
    box.held.push(held)
    if (isMessage(held)) onLosable?.()
    return held
  }

  /** Whether a member's message is of a routine kind, or a repeat of one that went out in the last hour (GRIM-403). */
  function isRoutine(box: Box, from: string | undefined, text: string): boolean {
    if (ROUTINE.moving(text) || ROUTINE.progress(text)) return true
    box.told = box.told.filter(told => told.at > Date.now() - HOUR_MS)
    const digest = digestOf(text)
    return box.told.some(told => told.from === from && told.digest === digest)
  }

  /** Holds an entry back as a routine one, until its time since `at` is over. */
  function quiet(box: Box, held: Held, at = Date.now()): void {
    const timer = setTimeout(() => {
      if (held.routine?.timer !== timer) return
      held.routine = undefined
      wakeAll(box)
    }, at + QUIET_MAX_MS - Date.now())
    timer.unref()
    held.routine = { at, timer }
  }

  /** Writes the one note of a lead's inbox, in place; it wakes the lead at most once in 5 minutes, else rides (GRIM-558, D4). */
  function writeNote(box: Box): void {
    const text = INBOX_SAYS.note(waitingOf(box), [...box.refused].map(([name, count]) => ({ name, count })), box.refusedCarried)
    const note = box.held.find(held => held.kind === 'note') ?? add(box, { kind: 'note', text, firstLine: FIRST_LINES.serviceToLead })
    note.text = text
    const now = Date.now()
    note.rides = box.noteWokeAt !== undefined && now - box.noteWokeAt < NOTE_WAKE_MS
    if (note.rides) return
    box.noteWokeAt = now
    wakeAll(box)
  }

  /** After an oracle message came to its own room: a full room drops its oldest, and it wakes at most once a minute (GRIM-558, D3). */
  function admitOracle(box: Box, held: Held): void {
    const room = box.held.filter(one => one.kind === 'oracle' && !isHandedOut(one))
    const over = room.slice(0, Math.max(0, room.length - MAX_ORACLE_HELD))
    if (over.length > 0) {
      box.oracleDropped += over.length
      box.held = box.held.filter(one => !over.includes(one))
      const oldest = room[over.length]
      oldest.base ??= oldest.text
      oldest.text = `${INBOX_SAYS.oracleDropped(box.oracleDropped)}\n\n${oldest.base}`
    }
    const now = Date.now()
    if (box.oracleWokeAt === undefined || now - box.oracleWokeAt >= ORACLE_WAKE_MS) {
      box.oracleWokeAt = now
      wakeAll(box)
      return
    }
    held.rides = true
    armOracle(box, box.oracleWokeAt)
  }

  /** The oracle's messages that ride wake the lead a minute after the last one that woke it. */
  function armOracle(box: Box, wokeAt: number): void {
    if (box.oracleTimer) return
    box.oracleTimer = setTimeout(() => {
      box.oracleTimer = undefined
      box.oracleWokeAt = Date.now()
      for (const one of box.held) if (one.kind === 'oracle') one.rides = undefined
      wakeAll(box)
    }, wokeAt + ORACLE_WAKE_MS - Date.now())
    box.oracleTimer.unref()
  }

  /** Puts a line of the service's own in a lead's inbox. One that rides wakes nobody. */
  function put(id: string, { text, firstLine = FIRST_LINES.serviceToLead, folder, isRiding = false, news, stays }: { text: string; firstLine?: string; folder?: string; isRiding?: boolean; news?: CarriedNews; stays?: boolean }): ServiceLine {
    const box = boxOf(id)
    const held = add(box, { kind: 'service', text, firstLine, ...(folder === undefined ? {} : { folder }), ...(isRiding ? { rides: true } : {}), ...(news ? { news } : {}), ...(stays ? { stays } : {}) })
    if (!isRiding) wakeAll(box)
    return held
  }

  /** A session's message. The owner's copies, the oracle's messages and the note have rooms of their own, so they never crowd out a member's report (GRIM-538, GRIM-558). */
  function send(id: string, { sender, ...entry }: Sent): SendEnd {
    const box = boxOf(id)
    if (entry.kind !== 'oracle' && roomOf(box) >= settings.maxHeld) {
      box.refused.set(sender, (box.refused.get(sender) ?? 0) + 1)
      writeNote(box)
      return 'full'
    }
    const held = add(box, entry)
    if (held.kind === 'oracle') {
      admitOracle(box, held)
      return hasDelivererIn(box) || !held.rides ? 'delivered' : 'waiting'
    }
    if (held.kind === 'member' && isRoutine(box, held.from, held.text)) quiet(box, held)
    if (box.noteArmed && roomOf(box) >= Math.ceil((settings.maxHeld * 3) / 4)) {
      box.noteArmed = false
      writeNote(box)
    }
    // A member's message counts toward the cap; another lead's does not, as a lead's to a member does not.
    if (!takable(box).includes(held)) {
      armHour(box)
      return 'capped'
    }
    const isAwaited = box.waits.size > 0
    wakeAll(box)
    return isAwaited || hasDelivererIn(box) ? 'delivered' : 'waiting'
  }

  /** The copy of the owner's message to a member, which waits as a routine message does (GRIM-538). `onSeen` is called once the lead has it. */
  function copy(id: string, entry: { text: string; firstLine: string; from: string; onSeen: () => void }): void {
    const box = boxOf(id)
    // A full room drops its oldest copy, which nobody then says was seen: the owner's own sends never refuse the next (GRIM-538).
    const copies = box.held.filter(one => one.kind === 'ownerCopy')
    if (copies.length >= settings.maxHeld) {
      const [oldest] = copies
      clearTimeout(oldest.routine?.timer)
      clearTimeout(oldest.out?.timer)
      box.held = box.held.filter(one => one !== oldest)
    }
    quiet(box, add(box, { kind: 'ownerCopy', ...entry }))
  }

  // --- the oracle's wakes and its registration (brigade-service C115 to C119) ---

  /** Where a line of the service's own is: it waits, it is on its way into the chat, or it has left. */
  function stateOf(id: string, line: ServiceLine): 'waiting' | 'out' | 'gone' {
    return !boxes.get(id)?.held.includes(line) ? 'gone' : isHandedOut(line) ? 'out' : 'waiting'
  }

  /** Writes a line that still waits anew, else puts a new one. */
  function replace(id: string, line: ServiceLine | undefined, text: string): ServiceLine {
    // One that its chat failed to take goes by the pull alone, which an oracle that acts on wakes may never make: a new one takes its place.
    if (line && !line.toPull) {
      line.text = text
      return line
    }
    const box = boxOf(id)
    box.held = box.held.filter(held => held !== line)
    return put(id, { text, stays: true })
  }

  /** Takes a line back, and any taken back before that still waits here. One on its way into the chat goes if it fails to get there. */
  function withdraw(id: string, line: ServiceLine | undefined): void {
    if (line) line.isDropped = true
    const box = boxes.get(id)
    if (box) dropEnded(box)
  }

  function dropEnded(box: Box): void {
    box.held = box.held.filter(held => !held.isDropped || isHandedOut(held))
  }

  /** Takes out every entry with that text that is not out to the chat. */
  function forget(id: string, text: string): void {
    const box = boxes.get(id)
    if (box) box.held = box.held.filter(held => held.text !== text || held.out !== undefined)
  }

  /** That lead is the oracle now: its entries that a hand-over carried as a lead's go back to the oracle's room (GRIM-558 D7). */
  function nameOracle(lead: string): void {
    for (const box of boxes.values()) for (const held of box.held) if (held.kind === 'lead' && held.fromLead === lead) held.kind = 'oracle'
  }

  // --- the voice room's turns (docs/spec/brigade-service/03-modules.md) ---
  // They wait in lists of their own, in memory alone, so nothing that keeps, counts, copies, moves or hands over a held
  // message reaches one.

  function speak(id: string, item: VoiceItem): void {
    const box = boxOf(id)
    const voice: LeadVoice = { ...item, n: box.next++, tries: 0 }
    box.voice.push(voice)
    watchVoice(box, voice)
    wakeAll(box)
  }

  /** Throws away every turn the lead's chat has not taken. */
  function hush(id: string): void {
    const box = boxes.get(id)
    if (!box) return
    for (const voice of [...box.voice]) withdrawVoice(box, voice)
    wakeAll(box)
  }

  /** Takes a turn out of the queue: its chat took it. */
  function removeVoice(box: Box, voice: LeadVoice): void {
    clearTimeout(voice.timer)
    box.voice = box.voice.filter(one => one !== voice)
  }

  /** Takes a turn out of the queue, and tells a deliverer that holds it to drop it. */
  function withdrawVoice(box: Box, voice: LeadVoice): void {
    if (voice.out !== undefined) box.dropped.push(voice.n)
    removeVoice(box, voice)
  }

  /** Gives a lead's turn `OUT_MS` to be taken, as an entry has. A chat that says it works on holds it for its next tool call. */
  function watchVoice(box: Box, voice: LeadVoice): void {
    clearTimeout(voice.timer)
    voice.timer = setTimeout(() => {
      if (voice.out !== undefined && box.deliverer?.isWorking === true && hasDelivererIn(box)) watchVoice(box, voice)
      else failVoice(box, voice)
    }, OUT_MS)
    voice.timer.unref()
  }

  /** A try that failed: it is offered again, and after the third the room chat gets it. */
  function failVoice(box: Box, voice: LeadVoice, isFree = false): void {
    if (!isFree && ++voice.tries >= MAX_DELIVERY_TRIES) {
      withdrawVoice(box, voice)
      voice.lost()
    } else {
      voice.out = undefined
      watchVoice(box, voice)
    }
    wakeAll(box)
  }

  // --- the queue's delivery into the lead's chat (brigade-service C54) ---

  /** Makes a connection the queue's deliverer, and ends the wait of another chat's. */
  function attach(id: string, connection: string): { box: Box; deliverer: Deliverer } {
    const box = boxOf(id)
    if (box.deliverer?.connection !== connection) {
      box.deliverer?.leave?.()
      box.deliverer = { connection, at: Date.now(), waiting: 0 }
    }
    box.deliverer.at = Date.now()
    return { box, deliverer: box.deliverer }
  }

  /**
   * The entries that a deliverer may take out to the chat now, at most `max`, each held out until its outcome or 30 seconds.
   * `isWorking`, when given, first records whether the lead works, as `setWorking` does.
   */
  function take(id: string, connection: string, max: number, isWorking?: boolean): Delivery[] {
    const { box, deliverer } = attach(id, connection)
    if (isWorking !== undefined) deliverer.isWorking = isWorking
    // The owner's turns in the voice room go first.
    const spoken = box.voice.filter(({ out }) => out === undefined).slice(0, Math.max(0, max))
    for (const voice of spoken) {
      voice.out = connection
      watchVoice(box, voice)
    }
    const going = forChat(box).filter(held => !held.toPull && !isHandedOut(held)).slice(0, Math.max(0, max - spoken.length))
    for (const held of going) {
      const timer = setTimeout(() => held.out?.timer === timer && failTry(box, held), OUT_MS)
      timer.unref()
      held.out = { connection, timer }
    }
    return [
      ...spoken.map(({ n, text }) => ({ n, text, voice: true as const })),
      ...going.map(held => ({ n: held.n, text: entryOf(held), ...(held.routine ? { routine: true as const } : {}), ...(held.folder === undefined ? {} : { folder: held.folder }) })),
    ]
  }

  /** Calls `then` once when a message comes, or an entry is free to go again. Answers the way to stop it. */
  function onQueue(id: string, connection: string, then: () => void): () => void {
    const { box, deliverer: d } = attach(id, connection)
    d.waiting++
    let isDone = false
    const stop = () => {
      if (isDone) return
      isDone = true
      d.waiting--
      d.at = Date.now()
      box.waits.delete(fire)
      if (d.leave === stop) d.leave = undefined
    }
    const fire = () => (stop(), then())
    box.waits.add(fire)
    // A newer chat's deliverer ends this one's wait.
    d.leave = fire
    return stop
  }

  /** Whether the lead works: while it does, routine messages may go to ride its tool results (GRIM-403). */
  function setWorking(id: string, connection: string, isWorking: boolean): void {
    const { box, deliverer } = attach(id, connection)
    deliverer.isWorking = isWorking
    wakeAll(box)
  }

  /** The numbers of the turns the voice room threw away while a deliverer held them, each told once. */
  const takeDropped = (id: string, connection: string): number[] => attach(id, connection).box.dropped.splice(0)
  const hasDropped = (id: string): boolean => (boxes.get(id)?.dropped.length ?? 0) > 0

  /** A deliverer's outcome for one entry it took out. Answers false for an entry it does not hold. */
  function settle(id: string, connection: string, n: number, how: DeliveryOutcome): boolean {
    const box = boxes.get(id)
    if (!box) return false
    const voice = box.voice.find(one => one.n === n && one.out === connection)
    if (voice) {
      if (how === 'taken') {
        removeVoice(box, voice)
        voice.taken()
      } else failVoice(box, voice, how === 'deferred')
      return true
    }
    const held = box.held.find(one => one.n === n && one.out?.connection === connection)
    if (!held) return false
    if (box.deliverer?.connection === connection) box.deliverer.at = Date.now()
    if (how === 'taken') takeOut(box, [held])
    // The owner's own message went first: no try is spent (brigade-panel C17).
    else failTry(box, held, how === 'deferred')
    return true
  }

  /** An entry whose try failed: it stays first, and after the third it goes to the pull, so the rest move on. */
  function failTry(box: Box, held: Held, isFree = false): void {
    clearTimeout(held.out?.timer)
    held.out = undefined
    if (!isFree && ++held.tries >= MAX_DELIVERY_TRIES) held.toPull = true
    dropEnded(box)
    foldCrashes(box)
    wakeAll(box)
  }

  /** Takes entries out of the inbox: each leaves it, and a member's counts toward the hour. */
  function takeOut(box: Box, going: readonly Held[]): void {
    // A message that rode past the cap spent no wake of the hour (GRIM-558, D2).
    const free = new Set(takable(box))
    // The counts are shown once the note reaches the chat or a pull (GRIM-558, D6).
    if (going.some(held => held.kind === 'note')) clearRefused(box)
    if (going.some(held => held.kind === 'oracle')) box.oracleDropped = 0
    box.told = box.told.filter(told => told.at > Date.now() - HOUR_MS)
    for (const held of going) {
      held.onSeen?.()
      clearTimeout(held.out?.timer)
      clearTimeout(held.routine?.timer)
      if (held.from !== undefined) box.told.push({ from: held.from, digest: digestOf(held.text), at: Date.now() })
      if (held.kind === 'member' && free.has(held)) box.handed.push(Date.now())
    }
    box.held = box.held.filter(held => !going.includes(held))
    if (going.some(held => held.news || isMessage(held))) onLosable?.()
    if (roomOf(box) < settings.maxHeld / 2) box.noteArmed = true
    armHour(box)
  }

  /** The refused count starts again: it was shown to the lead, or went to another's. */
  function clearRefused(box: Box): void {
    box.refused.clear()
    box.refusedCarried = 0
  }

  // --- the pull ---
  // What it hands out leaves once the answer that carries it is written (`written`), so a write that fails loses none. The
  // answer, not the connection, holds it: another answer on the same connection settles none of it.

  function holdFor(going: readonly Held[], answer: AbortSignal): string[] {
    for (const held of going) held.pulledBy = answer
    return going.map(entryOf)
  }

  /** Takes what may go by pull, as the texts to go beside an answer. */
  const pull = (id: string, answer: AbortSignal): string[] => holdFor(pullable(boxOf(id)), answer)

  /** Every entry that waits, oldest first, but one already on its way (GRIM-558, D1). */
  function readAll(id: string, answer: AbortSignal): string[] {
    const box = boxOf(id)
    // The counts reset only once this answer is written, so a failed write keeps them.
    box.readBy.add(answer)
    return holdFor(box.held.filter(held => !isHandedOut(held)), answer)
  }

  /** That answer was written, or could not be: the entries it carried by pull leave, or stay. */
  function written(answer: AbortSignal, isWritten: boolean): void {
    for (const box of boxes.values()) {
      if (box.readBy.delete(answer) && isWritten) clearRefused(box)
      const carried = box.held.filter(held => held.pulledBy === answer)
      if (carried.length === 0) continue
      if (isWritten) takeOut(box, carried)
      else {
        for (const held of carried) held.pulledBy = undefined
        dropEnded(box)
        foldCrashes(box)
        wakeAll(box)
      }
    }
  }

  function watch(id: string): Watch {
    let box = boxOf(id)
    const now = () => {
      while (box.mergedInto) box = box.mergedInto
      return box
    }
    return {
      mayWake: () => mayWake(now()),
      onChange: then => {
        now().waits.add(then)
        return () => void now().waits.delete(then)
      },
    }
  }

  /** How many messages wait, how many sends were refused, and `entries`: the messages and the note together. */
  function counts(id: string): { waiting: number; refused: number; entries: number } {
    const box = boxes.get(id)
    return box ? { waiting: waitingOf(box), refused: refusedOf(box), entries: box.held.length } : { waiting: 0, refused: 0, entries: 0 }
  }

  // --- the hand-overs ---

  /** Puts an entry in another inbox as a new one there, with no try spent. A routine one still wakes the lead when it was to (GRIM-683). */
  function handOn(held: Held, to: Box): void {
    if (held.routine) {
      clearTimeout(held.routine.timer)
      quiet(to, held, held.routine.at)
    }
    clearTimeout(held.out?.timer)
    held.out = undefined
    held.pulledBy = undefined
    held.toPull = undefined
    held.tries = 0
    held.n = to.next++
    to.held.push(held)
  }

  function addRefused(from: Box, to: Box): void {
    for (const [name, n] of from.refused) to.refused.set(name, (to.refused.get(name) ?? 0) + n)
    to.refusedCarried += from.refusedCarried
  }

  /**
   * The oracle's messages that came over riding wake the new lead when they were to wake the old one, and the others at the
   * hand-over, but in all at most once a minute (GRIM-683).
   */
  function handOnOracleWake(from: Box, to: Box, moved: readonly Held[]): void {
    const riding = moved.filter(held => held.kind === 'oracle' && held.rides)
    const waking = moved.filter(held => held.kind === 'oracle' && !held.rides)
    const now = Date.now()
    if (waking.length > 0) {
      if (to.oracleWokeAt === undefined || now - to.oracleWokeAt >= ORACLE_WAKE_MS) to.oracleWokeAt = now
      else for (const held of waking) held.rides = true
    }
    // A wake the new lead already waits for takes them all.
    if (to.oracleTimer || !moved.some(held => held.kind === 'oracle' && held.rides)) return
    to.oracleWokeAt = Math.max(riding.length > 0 ? (from.oracleWokeAt ?? 0) : 0, to.oracleWokeAt ?? 0)
    armOracle(to, to.oracleWokeAt)
  }

  const hasNote = (box: Box) => box.held.some(held => held.kind === 'note')
  const mayMove = (held: Held) => !held.isDropped && held.kind !== 'note'

  /**
   * Makes the news of crashes that waits in one inbox one line, with every member it names: two leads that became one hear
   * of a crash once (GRIM-772). What is on its way to the lead is left to its outcome.
   */
  function foldCrashes(box: Box): void {
    const [first, ...rest] = box.held.filter(held => held.news?.kind === 'crash' && !isHandedOut(held))
    if (rest.length === 0) return
    const members = [...new Set([first, ...rest].flatMap(({ news }) => (news?.kind === 'crash' ? news.members : [])))]
    first.news = { kind: 'crash', members }
    first.text = crashSays(members)
    box.held = box.held.filter(held => !rest.includes(held))
    onLosable?.()
  }

  /** Moves every waiting message of an id merged into another into that one's inbox, oldest first, and ends the merged inbox (GRIM-539). */
  function merge(fromId: string, toId: string): void {
    const from = boxes.get(fromId)
    boxes.delete(fromId)
    if (!from) return
    clearTimeout(from.hourTimer)
    clearTimeout(from.oracleTimer)
    const to = boxOf(toId)
    to.dropped.push(...from.dropped)
    addRefused(from, to)
    to.oracleDropped += from.oracleDropped
    const moving = from.held.filter(mayMove)
    for (const held of moving) {
      const { pulledBy } = held
      handOn(held, to)
      // The answer that carries news of a crash goes to the chat that is this lead now, so it still takes that out.
      if (held.news?.kind === 'crash') held.pulledBy = pulledBy
    }
    foldCrashes(to)
    handOnOracleWake(from, to, moving)
    to.handed.push(...from.handed)
    to.told.push(...from.told)
    // A merge keeps one note, the receiving lead's, rewritten with the sum (GRIM-558, D4).
    if (hasNote(from) || hasNote(to)) writeNote(to)
    armHour(to)
    // A wait still open on the merged inbox goes on in this one. The Set is shared, so a queue's wait takes itself out here too.
    for (const wake of from.waits) to.waits.add(wake)
    from.waits = to.waits
    from.mergedInto = to
    wakeAll(to)
  }

  /**
   * Moves a gone lead's waiting messages to the lead that takes over, while its room lasts: those of `members` alone,
   * when given (GRIM-526). News of lost messages stays, for the lead that sent them may come back (GRIM-770): the other
   * gets a copy, once, but none of a crash's, which every lead was told of. What is for the gone lead alone stays too.
   */
  function move(fromId: string, toId: string, members?: ReadonlySet<string>): void {
    const from = boxes.get(fromId)
    if (!from || from.held.length === 0) return
    const to = boxOf(toId)
    if (!members) {
      for (const held of from.held) {
        if (held.news?.kind !== 'lost' || held.news.copied) continue
        put(toId, { text: held.text, news: held.news })
        held.news = { ...held.news, copied: true }
      }
      // Saved now: a crash may come before anything else saves the copies (GRIM-854).
      onLosable?.()
    }
    const eligible = from.held.filter(held => mayMove(held) && !held.news && !held.stays && (!members || (held.from !== undefined && members.has(held.from))))
    const moving = eligible.slice(0, Math.max(0, settings.maxHeld - roomOf(to)))
    if (moving.length === 0) return
    for (const held of moving) handOn(held, to)
    handOnOracleWake(from, to, moving)
    from.held = from.held.filter(held => !moving.includes(held))
    if (hasNote(from)) {
      addRefused(from, to)
      from.held = from.held.filter(held => held.kind !== 'note')
      clearRefused(from)
      writeNote(to)
    }
    armHour(to)
    wakeAll(to)
  }

  const newsIn = (box: Box): CarriedNews[] => box.held.flatMap(held => held.news ?? []).slice(-MAX_ITEMS)

  /** Whether a message that a session sent waits in any inbox. */
  const holdsMessages = (): boolean => [...boxes.values()].some(box => box.held.some(isMessage))

  /** The news of lost messages that each lead has not taken. */
  const news = (): { id: string; news: CarriedNews[] }[] =>
    [...boxes].flatMap(([id, box]) => {
      const waiting = newsIn(box)
      return waiting.length > 0 ? [{ id, news: waiting }] : []
    })

  /**
   * Each inbox for a hand-over file: its members' and leads' messages, the oracle's as a lead's, each with its number. The
   * owner's copies are not carried, and of the service's own lines only its news of lost messages (GRIM-558 D7).
   */
  function carried(): CarriedLead[] {
    return [...boxes].flatMap(([id, box]) => {
      const entries = box.held.flatMap(({ kind, n, text, from = '', fromLead = '' }): CarriedLeadEntry[] => {
        if (text.length > MAX_CARRIED_TEXT) return []
        if (kind === 'member') return [{ n, kind, from, text }]
        return kind === 'lead' || kind === 'oracle' ? [{ n, kind: 'lead', from: fromLead, text }] : []
      })
      // The refused and dropped counts go too, so the warnings survive the restart (GRIM-558 D7).
      const refused = refusedOf(box)
      const news = newsIn(box)
      return entries.length + news.length > 0 || refused > 0 || box.oracleDropped > 0 ? [{ id, entries, refused, oracleDropped: box.oracleDropped, ...(news.length > 0 ? { news } : {}) }] : []
    })
  }

  /** Takes on what a hand-over file carried for one lead, each entry with the number it had. */
  function takeOn(id: string, entries: readonly TakenOn[], { refused, oracleDropped }: Pick<CarriedLead, 'refused' | 'oracleDropped'>): void {
    const box = boxOf(id)
    box.held.push(...entries.map(entry => ({ ...entry, tries: 0 })))
    box.held.sort((a, b) => a.n - b.n)
    box.next = Math.max(box.next, ...box.held.map(held => held.n + 1))
    box.refusedCarried += refused
    box.oracleDropped += oracleDropped
    if (refused > 0) writeNote(box)
  }

  /** Whether the lead's chat has a deliverer now: one that waits, or that called less than `lapseMs` ago. */
  const hasDeliverer = (id: string, lapseMs?: number): boolean => {
    const box = boxes.get(id)
    return box !== undefined && hasDelivererIn(box, lapseMs)
  }

  return {
    put, send, copy,
    stateOf, replace, withdraw, forget, nameOracle,
    speak, hush, hasDeliverer, holdsMessages,
    take, onQueue, setWorking, takeDropped, hasDropped, settle,
    pull, readAll, written, watch, counts,
    merge, move, news, carried, takeOn,
  }
}
