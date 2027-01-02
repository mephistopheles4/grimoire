/** The status the head chef writes on a card, from a fixed set. */
export type Status = 'working' | 'idle' | 'done' | 'stopped'

/** One session the lead started, as its roster card says. */
export type Card = {
  title: string
  work: string
  settings: string
  status: Status
  /** A Desktop session's local id (local_...). */
  desktopId?: string
  /** A member's id, as the start answered it (GRIM-298); an older card may hold a background session's job id. */
  bgId?: string
  /** The session's https link on claude.ai, when the head chef knows it. */
  url?: string
  /** The session's PR number as text, 1 to 7 digits. */
  pr?: string
  /** The head chef's last-known state of that PR, used when `gh` has no answer. */
  prState?: PrState
  /** The PR's repository, when it is not the lead's own working folder's: owner/name on
   *  github.com, or host/path on another host, which `cardRepo` keeps from `gh`. */
  repo?: string
  /** GRIM-415: the session's pull requests, at most three, in place of `pr` and
   *  `prState`; an item with no `repo` takes the card's. Read through `cardPrs`. */
  prs?: CardPr[]
  /** The lead's mark that this idle session's last report waits on the lead
   *  (GRIM-76). Only an idle card carries it, and it is never `false`. */
  waitsOnLead?: true
  /** When the card entered its current status, in milliseconds on
   *  the engine clock. The tool stamps it; the file may hold it. */
  since?: number
}

/** A PR's state, as the card keeps it and as `gh`'s answer is read. */
export type PrState = 'open' | 'draft' | 'merged' | 'closed'

/** One pull request on a card's `prs` (GRIM-415). */
export type CardPr = { pr: string; prState?: PrState; repo?: string }

/** Something waiting on the owner that no card already shows. */
export type Todo = { id: string; text: string; session?: string; link?: string }

/** A lead session's roster file, after its shape check. */
export type Roster = { cards: Card[]; todos: Todo[]; prs?: LoosePr[] }

/** A pull request no session works on (GRIM-581), such as a release one. */
export type LoosePr = { repo: string; pr: string }

/** A report from another session: its claimed sender and first line. */
export type Report = { from: string; line: string; at: string }

/** A pair from a lookup, kept as a list so no key reaches a prototype. */
export type Pair = { name: string; value: string }

/** Where the roster file is, and the one before a clear or a resume. */
export type Files = { current: string; previous: string }

/** What the engine said at session start: the id and its transcript path. */
export type Start = { sessionId: string; transcript: string }

/** One card's cache warmth, from its session's summary file or its
 *  transcript: the last real model call's time, its context tokens and its
 *  cache window (from a transcript, absent when no call that wrote cache says
 *  it; from a summary file, a fixed hour, absent when no call wrote or read
 *  cache); or unknown, because the transcript is too
 *  large to read or two sessions share the card's name; or not read yet,
 *  because the session has been working since the mod first saw it; or not
 *  found, because no transcript passed the finder's checks. No path is kept. */
export type Warmth =
  | { name: string; kind: 'call'; at: number; tokens: number; windowMs?: number }
  | { name: string; kind: 'too-large' }
  | { name: string; kind: 'shared' }
  | { name: string; kind: 'unread' }
  | { name: string; kind: 'not-found' }

/** One card's call series, from its session's summary file or its
 *  transcript: the time its burn buckets end, the end of the clock minute
 *  of the read or the write that gave it; the context window of its model's
 *  family, in tokens, from a fixed table (absent when the table has none);
 *  the new tokens of each of the 30 clock minutes up to that time, oldest
 *  first; and the context size of each of the last 30 calls, oldest first. Numbers only: no path, model or message
 *  id is kept. */
export type Meter = { name: string; at: number; window?: number; burn?: number[]; context?: number[] }

declare module 'claude-code' {
  interface PluginState {
    grimoire: {
      /** True once this session leads. A reload of the plugin starts its reads again by it, with a view or without one (GRIM-678). */
      leading: boolean
      /** What a reload of the plugin takes back (GRIM-523): the pane's key and renewal secret, each 64 hex characters or
       *  null, the browser seat's key and session id, and the id of the load that wrote it. Never written with `lasts`;
       *  only the mod's own writes land, and it is read only through its shape check. */
      paneHold: { v: 1; gen: string; key: string | null; renew: string | null; seat?: { key: string; sid: string } }
      start: Start
      files: Files
      roster: Roster
      rosterError: string
      reports: Report[]
      doneTodos: string[]
      /** Ticked to-dos still inside their grace period: the to-do's id and
       *  the tick's time in epoch ms, as text. A second press removes one;
       *  the roster timer's sweep moves a due one to `doneTodos`. */
      ticking: Pair[]
      /** A counter the decision reads move so the band redraws. It carries
       *  no decision, mark or session id: those stay in module memory. */
      decisionsSeen: number
      /** The autonomy level in force, keyed by this session's checked id and
       *  holding only its own, with how it was set and the log entry that set
       *  it. Read only through storedLevel and keptLevel: anything but the
       *  number 1, 2 or 3 reads as 1. */
      autonomy: { session: string; level: number; by?: string; guest?: string; at?: number; goal?: string; entry?: { id: string; at: number }; isDismissed?: true }[]
      /** The permission warning is shown in this session: set by its tool. */
      warningShown: boolean
      /** The id of the session whose owner pressed "I understand", or empty. */
      warningHidden: string
      /** The warning's "Don't show again" box is ticked, for this session. */
      warningTicked: boolean
      /** The owner's "Don't show again", as the store holds it: when, and the
       *  version of the wording. Checked again before use. */
      warningAck: { at: string; version: string } | null
      /** The Incantation mic band's last reading of the listener's levels
       *  file: the file's stamp, a state word and 24 digits, 0 to 8. Numbers
       *  only. Checked again by the file's own pattern before it is drawn;
       *  null when no listener is writing. */
      micFrame: { stamp: number; word: string; digits: string } | null
      /** The colour change of the state word: the word before, the word now
       *  and the step of the change, 0 to 4. Read through the fixed word list. */
      micEase: { from: string; to: string; step: number }
      /** The 24 digits of the reading before micFrame's, or '' with none: the
       *  desktop picture draws the move from one to the other. Numbers only. */
      micPrev: string
      /** Whether the listener's voice is muted, as run/voice says (`muted`
       *  or `on`): a flag. A missing or unreadable file is a voice that is on. */
      micVoiceMuted: boolean
      /** The band's line once a phone left the mic, from run/mic (docs/spec/incantation/03-modules.md):
       *  fixed text, or empty. Nothing that was said. No tool gives the lead this state. */
      micPhoneNote: string
      /** A count that moves when the spoken lines in the mic band change. The
       *  lines themselves are in the module's memory, never in state. */
      micSpoken: number
      /** How many rows above the newest the mic band's spoken lines show. */
      micSpokenUp: number
      /** The joined chats in the voice room: each one's name, app and what
       *  it does now, or an empty list. Nothing that was said. No tool gives the lead this
       *  state. */
      micJoined: { name: string; app: 'claude-code' | 'codex' | 'antigravity'; is?: 'answering' | 'busy' | 'gone' }[]
      /** Whether the owner has hidden the mic band in this chat: a flag. */
      micHidden: boolean
      /** The session that started the voice listener and when, so that a
       *  reload goes on with it; an empty id for none. Whether a press started it,
       *  whether it still holds what it hears, and in `press` the time of a press that can still
       *  be taken back. Nothing that was said. */
      voiceBound: { session: string; at: number; isPressed?: boolean; isHolding?: boolean; press?: number }
      /** The press whose start goes the chat's own way, kept over a reload, and whether the
       *  engine ran its command; an empty id for none. */
      chatPress: { session: string; at: number; isLoaded?: boolean }
      /** The permission mode of the chat, as its last prompt or turn end told it. */
      chatMode: string
      /** The key of the Incantation page that a session opened last, which outlives a reload (incantation C48). */
      voicePageKey: { session: string; pageKey: string }
    }
  }
}
