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
import type { Kept } from '../messages.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { KeyLack, Shown } from '../owner-waits.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { TerminalAct } from '../pane-key.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { OnLead } from '../reminder.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { Held, TabRead } from './log.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { PaneWait, ResetWhy } from './level.ts'
// @ts-ignore TS5097: Node needs the extension.
import type { Seat } from './browser.ts'

const decisionsSeen = atom({ plugin: 'grimoire', key: 'decisionsSeen' } as const, 0)

/** The view the pane opens on. */
export const FIRST_VIEW = 'sessions'
export const EMPTY_READ: TabRead = { logs: [], marks: [], sid: '', skipped: 0 }

export function redraw($: EngineInterface) {
  return update($, decisionsSeen, n => ((typeof n === 'number' ? n : 0) + 1) % 1000000)
}

export const shared = {
  // The group the open popover's card was in when it opened, so a card that changed group closes it.
  popoverGroup: undefined as string | undefined,
  // The title of the card the popover opened on, kept with its group, so a card
  // that goes and another that takes its place closes it.
  popoverTitle: undefined as string | undefined,
  // Idle cards the owner dismissed, for one wait (issue 513, S9; issue 581): title to
  // the card's `since` at the dismissal. Module memory, so the lead cannot read
  // it; the `dismissed` atom keeps its rule of never hiding an idle card. A pane
  // open and a reload clear it.
  waitDismissed: new Map<string, number | undefined>(),
  // The ids of this connection's own members, as the service's list of what waits gave them last
  // (GRIM-292). Undefined until it has, or with an older service: the watch then goes by every member.
  ownMembers: undefined as ReadonlySet<string> | undefined,
  // The member whose messages the pane shows, and its file as last read: undefined while it can't be.
  // Module memory only, so no tool of the session reads them.
  openedMember: undefined as { id: string; kept?: Kept } | undefined,
  // The question under a member's row before a press that ends a program, and the command that opens a
  // member's terminal by hand when no window did. The command holds a one-time ticket, so all of it is module memory only.
  terminalAsked: undefined as { id: string; act: TerminalAct } | undefined,
  terminalCommands: new Map<string, { said: string; command: string; until: number }>(),
  // By kind and session id, what the last read of each file of the decision log gave.
  held: new Map<string, Held>(),
  // What the Decisions tab draws from, as of the last read, and this session's id.
  tabRead: EMPTY_READ as TabRead,
  // Each running session's name and id, from the live poll's session files,
  // for each log's writer.
  sessionRows: [] as SessionRow[],
  // The entries skipped, the History and Flagged rows opened, the Flagged rows
  // picked for the Dismiss island and History's pages, for this pane's life;
  // and whether the last mark could not be written. Each set holds mark keys,
  // which name a session id, so they stay in this object and never reach
  // plugin state or a button's key. The one value derived from them that does
  // reach a key is Mark all as read's hash: the first 16 hex digits of a SHA-256
  // of the set's sorted mark keys, a staleness check that holds no session id.
  skipped: new Set<string>(),
  openedRows: new Set<string>(),
  openedFlagged: new Set<string>(),
  pickedRows: new Set<string>(),
  historyPages: 1,
  flaggedPages: 1,
  markFailed: false,
  // Whether the last marks write was refused because the caps would push out a
  // mark that is still an entry's newest state, so the line can say why.
  marksFull: false,
  /** The session whose report the service last kept: a clear or a resume moves to another. */
  keptSid: undefined as string | undefined,
  // The lead's own owner/name, which a card means that names none and has no member in another: the first one a snapshot gave, the origin of the lead's folder, for the
  // whole session. Before any snapshot,
  // and after a reload, the one that the first good answer of a run with no GH_REPO named: `gh` then answers for the
  // repository the environment and the working folder's git config choose, which a member session can change; an answer
  // naming another repository counts as no answer.
  watchedRepo: undefined as string | undefined,
  isRepoGiven: false,
  // The lead's own turns, from the turn hooks, pane open or not: how many started,
  // and whether one runs. The engine queues a prompt submitted while one runs, and a
  // pull request note could be false by the time it is handed over.
  leadTurns: { started: 0, running: false },
  // Set when a head-chef load leaves the pane waiting (#380), and read by the
  // turn.start hook: 'offer' when the pane is open but not shown, or open
  // without its reads, so the next turn that finds it shown starts the reads,
  // offers the tool and says so in a note; 'arm' when the tool is offered
  // already and only the reads wait for the engine to list the pane, so that
  // turn starts them and says in a note that the tool now works.
  lateOffer: false as false | 'offer' | 'arm',
  // When /brigade last woke the lead with a turn, and when a level command last did.
  lastWake: undefined as number | undefined,
  lastLevelWake: undefined as number | undefined,
  // Whether a load of the head-chef skill waits for its answer.
  loadPending: false,
  // When a level 3 was set, by session id. A copy beside the stored level puts it back after a reload.
  pressedAt: new Map<string, number>(),
  // The Owner entries this pane wrote, each by its log's session id, id, time, level and pick.
  ownerWrote: new Set<string>(),
  // The reset entries waiting to be logged, by session id.
  paneWaits: new Map<string, PaneWait>(),
  // A reset that could not land, for want of the session id or because a step
  // threw: tried again at each tick of the level poll, and while it waits the
  // level in force is 1, whatever the session.
  resetWaits: undefined as ResetWhy | undefined,
  // The band above the lead's prompt (spec 402 rev 6.2, S3). A Dismiss of the
  // level-3 line, by the session id and the press time it was drawn for.
  bandDismissed: undefined as { sid: string; at: number } | undefined,
  // The session id the mod last offered the tools that read and write the
  // level and the log for, since its last reload: under any other
  // id, or none, each refuses (#430's C9, from the build's q1, and #430's C11, from Test round 1's q3f). A clear or a resume to a new id
  // offers them again, pane or not (GRIM-346).
  toolsOfferedFor: undefined as string | undefined,
  // The raise whose Owner entry is being written, by session id, named by the
  // turn that started it, with the level it raises to.
  raising: new Map<string, { turn: number; to: Level }>(),
  // Whether the last press was a raise that could not be logged, and the line
  // the slider and the footer's popover then say.
  raiseFailed: false,
  /** What the last press on Open in browser said, until the pane opens again. */
  browserSaid: undefined as string | undefined,
  // A goal the owner's mode command set (issue 464, spec v5 S4.1; an Auto's since
  // GRIM-54), by session id: its time, which for a 3 is also its press time, and
  // its cleaned goal. Only a mode command that lands writes it; setting any level
  // clears it, and it counts only while commandHolds says so. A copy goes into the
  // `autonomy` plugin state, so a reload can put it back.
  commanded: new Map<string, { at: number; goal: string }>(),
  // The last checked session id the level code read: under another, no command 3 counts.
  lastLevelSid: undefined as string | undefined,
  // Moves at every clear or resume, so a level command still being logged then never lands.
  commandsVoided: 0,
  // The level-3 note's one module-wide memory (issue 610): a note went out, or a
  // reload reset a stored 3, so the ended form is owed once the level is no longer
  // 3. It holds no text and no tool reads it. A reload's fresh module starts it false.
  levelNoted: false,
  // The waiting-member note (GRIM-76), at a lead turn's start while the pane is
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
  /** The inputs shown, by request or entry id, each with its nonce for one press. */
  shownInputs: new Map<string, Shown>(),
  /** Why an input could not be shown, by item, until it goes from the list. */
  waitSaid: new Map<string, string>(),
  /** What the service said of the last press, under the group until the next one. */
  waitNote: undefined as string | undefined,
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
