// The Brigade mod's shared state: each value that more than one part of the mod
// writes. A value that one part writes stays in that part, where the type check
// keeps every other part from assigning to it.
//
// It lives in this module's memory, and starts over when Claude Code loads the
// mod anew. From the mod's other files it imports types alone, so that it loads
// before any of them.
//
// Three rules of a mod in several files, so that nobody tidies them away:
// - Claude Code reads an atom only in the file that declares it, so each file
//   that uses one declares it again, with the same key and default.
// - It follows `$` into another file only through a `function` declaration.
// - The files import each other in circles, so none may use a value of another
//   while it loads, only inside a function..

import { atom, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'
import type { Card } from '../types'
// @ts-ignore TS5097: Node needs the extension.
import type { SessionRow } from '../roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { Level } from '../decisions.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { KeyLack } from '../owner-waits.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { OnLead } from '../reminder.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { Held, TabRead } from './log.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { PaneWait, ResetWhy, StoredLevel } from './level.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { Seat } from './browser.ts'

const decisionsSeen = atom({ plugin: 'grimoire', key: 'decisionsSeen' } as const, 0)
export const EMPTY_READ: TabRead = { logs: [], marks: [], sid: '', skipped: 0 }

export function redraw($: EngineInterface) {
  return update($, decisionsSeen, n => ((typeof n === 'number' ? n : 0) + 1) % 1000000)
}

export const shared = {
  // The ids of this connection's own members, as the service's list of what waits gave them last
  // (GRIM-292). Undefined until it has, or with an older service: the watch then goes by every member.
  ownMembers: undefined as ReadonlySet<string> | undefined,
  // By kind and session id, what the last read of each file of the decision log gave.
  held: new Map<string, Held>(),
  // What the Decisions tab draws from, as of the last read, and this session's id.
  tabRead: EMPTY_READ as TabRead,
  // Each running session's name and id, from the live poll's session files,
  // for each log's writer.
  sessionRows: [] as SessionRow[],
  // Whether the last marks write was refused because the caps would push out a
  // mark that is still an entry's newest state, so the line can say why.
  marksFull: false,
  /** The session whose report the service last kept: a clear or a resume moves to another. */
  keptSid: undefined as string | undefined,
  // The lead's own owner/name, which a card means that names none and has no member in another: the first one a snapshot
  // gave, the origin of the lead's folder, for the whole session. A member session can change that origin.
  watchedRepo: undefined as string | undefined,
  // The lead's own turns, from the turn hooks: whether one runs, and when the last one ended. The engine queues a prompt
  // submitted while one runs, and a pull request note could be false by the time it is handed over.
  leadTurns: { running: false, endedAt: 0 },
  // When /brigade last woke the lead with a turn, and when a level command last did.
  lastWake: undefined as number | undefined,
  lastLevelWake: undefined as number | undefined,
  // Whether a load of the head-chef skill waits for its answer.
  loadPending: false,
  /** How many head-chef loads the skill's hook has heard, whoever's copy it was. A press on Make lead looks whether its own was among them (./lead-ask.ts). */
  headChefLoads: 0,
  // When a level 3 was set, by session id. A copy beside the stored level puts it back after a reload or a reopening of the chat.
  pressedAt: new Map<string, number>(),
  // The reset entries waiting to be logged, by session id.
  paneWaits: new Map<string, PaneWait>(),
  // A reset that could not land, for want of the session id or because a step
  // threw: tried again at each tick of the level poll, and while it waits the
  // level in force is 1, whatever the session.
  resetWaits: undefined as ResetWhy | undefined,
  // The band above the lead's prompt (spec 402 rev 6.2, S3). A Dismiss of the
  // level-3 line, by the session id and the press time it was drawn for. A copy in the level's record puts it back after a
  // reload or a reopening of the chat.
  bandDismissed: undefined as { sid: string; at: number } | undefined,
  // The session id the mod last offered the tools that read and write the
  // level and the log for, since its last reload: under any other
  // id, or none, each refuses (#430's C9, from the build's q1, and #430's C11, from Test round 1's q3f). A clear or a resume to a new id
  // offers them again, page or not (GRIM-346).
  toolsOfferedFor: undefined as string | undefined,
  // The raise whose Owner entry is being written, by session id, named by the
  // turn that started it, with the level it raises to.
  raising: new Map<string, { turn: number; to: Level }>(),
  // Whether the last press was a raise that could not be logged, and the line
  // the page then says.
  raiseFailed: false,
  // A goal the owner's mode command set (issue 464, spec v5 S4.1; an Auto's since
  // GRIM-54), by session id: its time, which for a 3 is also its press time, and
  // its cleaned goal. Only a mode command that lands writes it; setting any level
  // clears it, and it counts only while commandHolds says so. A copy goes into the
  // `autonomy` plugin state and the plugin's store, so a reload or a reopening of the chat can put it back.
  commanded: new Map<string, { at: number; goal: string }>(),
  // Who joined the phone room and set the level, by session id. Setting any level clears it, and gives it again for their press.
  levelGuests: new Map<string, string>(),
  // The last checked session id the level code read: under another, no command 3 counts.
  lastLevelSid: undefined as string | undefined,
  // What the plugin's store is still to hold of a session's level (brigade-panel C4), by session id: its record, or null for
  // none. An entry goes once it is written; one that failed is tried again at the level's poll.
  toKeep: new Map<string, StoredLevel | null>(),
  // Moves at every clear or resume, so a level command still being logged then never lands.
  commandsVoided: 0,
  // The level-3 note's one module-wide memory (issue 610): a note went out, or a
  // reload reset a stored 3, so the ended form is owed once the level is no longer
  // 3. It holds no text and no tool reads it. A reload's fresh module starts it false.
  levelNoted: false,
  // The waiting-member note (GRIM-76), at a lead turn's start while the mod is
  // open: reminder.ts's line for each member the lead's own last kept
  // set_roster call marked, under that session's id alone. Module memory only, so
  // a reload holds none until the next set_roster; a change to plugin state or to
  // the roster file reaches nothing here.
  onLead: { sid: '', members: [] } as { sid: string; members: OnLead[] },
  // The cards the last roster-file read passed, kept only in this module: plugin
  // state is the engine's, and another plugin can rewrite it.
  loadedCards: [] as Card[],
  browserSeat: undefined as Seat | undefined,
  keyLack: 'asking' as KeyLack | undefined,
  /** Whether the last list said this connection has a key, so the next one that says so after none is a change (brigade-service C30). */
  listHadKey: false,
  /** A session.start ran since the mod loaded. */
  isStarted: false,
  /** The last report the service answered, and the key that signed it. The digest is missing for one it refused. */
  reported: undefined as { text: string; key: Uint8Array; digest?: string } | undefined,
  // The lead's roster reminder (issue 532): whether this turn's last send or
  // logged decision came after its last set_roster call. Module memory only; it
  // holds one boolean and no text from the turn.
  owedRoster: { owed: false },
}
