import {
  folderSpelling, LEAD_ID, mainCheckout, NOT_MAIN, NOT_READ, ORIGIN_TIMEOUT_MS, originArgv, originMatch, samePath,
// @ts-ignore TS5097: Node needs the extension.
} from './start.ts'
import type { InstallPorts, Known, Platform } from './start.ts'
import type { ArchivePart, DecisionLog, MarksFile } from './decisions.ts'
import type { ServiceAnswer } from './service-client.ts'
import type { StepReport } from './start-steps.ts'
import type { LoosePr, Pair, Report, Roster } from './types'
import {
  SESSION_ID,
// @ts-ignore TS5097: Node needs the extension.
} from './roster.ts'

// The folder's and the origin's checks of a start (issue 579), by the rules of start.ts, and what the
// mod and the Brigade service tell each other (docs/spec/brigade-service/03-modules.md). Every answer
// from the machine comes through the ports, and there is no engine or Node import, so the mod's
// in-engine tests run it too, over their own files and programs.

export type StartPorts = Pick<InstallPorts, 'aborted' | 'stat' | 'run' | 'read' | 'program' | 'sleep'>

export type { Known } from './start.ts'

/** What only the mod's engine holds, sent with a start (S5.2): its own session id, the names in use, and the lead id the
 *  mod learned from the service, which names the member's lead (brigade-panel C47). */
export type EngineFacts = Known & { session: string; leadId: string }

/** What the mod's `engine` input holds for a start. `config` is its session's Claude Code config folder. */
export type EngineInput = EngineFacts & { config: string }

/** The facts in a start's `engine` input, or undefined when it holds anything else. */
export function engineFacts(value: unknown): EngineFacts | undefined {
  const { session, titles, sessionNames, tried, isComplete, leadId } = (value ?? {}) as { [key: string]: unknown }
  const isList = (v: unknown) => Array.isArray(v) && v.every(one => typeof one === 'string')
  const isWhole = typeof session === 'string' && SESSION_ID.test(session) && [titles, sessionNames, tried].every(isList) && typeof isComplete === 'boolean' && typeof leadId === 'string' && LEAD_ID.test(leadId)
  return isWhole ? ({ session, titles, sessionNames, tried, isComplete, leadId } as EngineFacts) : undefined
}

/** What the service answers the mod's start, as JSON. */
export type EngineAnswer =
  /** The rule that refused it, and what to do instead. Nothing ran. */
  | { refused: string; next?: string }
  /** The member started, or may have. */
  | { result: string }

// --- the Brigade panel in a browser (brigade-panel C31 and C102) ---
//
// The mod's `status` calls for it have `engine: { config, browser }`. The seat is the place
// that the service gives one session on one connection, and `seat` is its key.

/** What the mod asks: to open a page, to sit with none opened, for a phone's page (GRIM-712), to give its seat another session id, to hear of a press, or to end the seat. */
export type BrowserInput =
  | { open: { session: string; isInPane?: boolean }; seat?: string }
  | { sit: { session: string }; seat?: string }
  | { seat: string; move: { session: string } }
  | { seat: string; listen: { results: PressResult[] } }
  | { seat: string; leave: true }
  /** Ends every sign-in that a browser keeps for the Brigade page, and each page on its port. */
  | { signOut: true }

/**
 * What the mod asks for the Incantation page in a browser, in `engine: { config, voice }`
 * (incantation C27): to open one, where `isInPane` asks for its link
 * in place of a browser, or whether one is there. `started` also makes this chat the one that
 * **Start listening** asks, as voice has started in it. `isThere` changes nothing, but with
 * `isSent`, from a chat that sent its owner's phone to the page, a phone's **Start listening** asks that chat. The answer to `open` holds a
 * `pageKey`, and `started` gives it back: by it a chat on a new connection takes its open page over (incantation C48).
 */
export type VoiceInput = {
  /** `setup` opens the page on the setup's summary, for `/incantation install` (incantation C64). */
  open?: { session: string; isInPane?: boolean; setup?: boolean }
  started?: { session: string; pageKey?: string }
  isThere?: { session: string; isSent?: true }
  /** One heard line of the chat that holds voice, or the end of its voice (incantation C48). */
  heard?: { session: string; text?: string; ended?: true }
  /** This chat can take a press on Start listening, so the page that a browser installed lists it (incantation C173). With `canLead` its mod can make it a lead for a press on the Brigade page, which lists it for that (GRIM-859). */
  here?: {
    session: string
    canLead?: true
    /** Its mod tells how far a press on Start listening has got, so silence after one is a failure (incantation C199). */
    canTell?: true
    /** The bell names this chat, so its mod asks whether a press on Make lead still stands (service/lead-asks.ts). */
    asks?: true
    /** How the command of such a press stands: it waits or runs, the chat leads by it, or it does not. */
    asked?: 'pending' | 'done' | 'failed'
  }
  /** How far the chat has got with a press on Start listening (incantation C199). */
  step?: StepReport
  /** Whether the press of that time on Start listening still stands. With `take` the chat takes it, which one chat can do once (incantation C202). */
  press?: { session: string; at: number; take?: true }
  /** Ends every sign-in that a browser keeps for the page, and a page that is open (ADR 0101). */
  signOut?: { session: string }
}

/** What a Claude Code lead's mod keeps, as it reports it to the service (./service/reports.ts). A list that the mod cannot read is left out. */
export type LeadState = {
  /** The Claude Code session it is of. */
  session: string
  name: string
  roster?: Roster
  /** The roster's pull requests with no session (GRIM-581), beside it: an older service refuses a roster with them inside. */
  prs?: LoosePr[]
  ticks: { ticking: Pair[]; done: string[] }
  level: { level: 1 | 2 | 3; setAt: number; goal?: string }
  /** The entries the page draws, and null when there is no log. */
  log?: DecisionLog | null
  /** The entries of its archive that the page draws, none when it has none. A mod from before GRIM-444 sends none. */
  archive?: ArchivePart
  /** How many archived entries that report leaves out for its size (GRIM-678). A mod from before then sends none. */
  archiveLeft?: number
  marks: MarksFile
  /** The last reports that came into the lead's chat, the newest last: who sent each, its line and its time. A mod from before GRIM-442 sends none. */
  reports?: Report[]
}

/** The whole state in JSON, in UTF-8 bytes. */
export const MAX_STATE_BYTES = 1024 * 1024

/** What a press in the browser asks of the mod. An entry is named by its id and its time. */
export type PressAct =
  | { act: 'level'; level: 1 | 2 | 3; goal?: string }
  | { act: 'mark'; state: 'read' | 'flagged' | 'unflagged'; entries: { id: string; at: number }[] }
  | { act: 'mark_all'; digest: string }
  | { act: 'tick'; todo: string; isTicked: boolean }
  | { act: 'say'; line: string }
  /** A message for the lead, of one line or more. Unlike `say` it is answered within a second, so that a second one is fetched while the first waits for a step to end (GRIM-869). */
  | { act: 'write'; text: string }

/** The same, from someone who joined the phone room, by name. It is an act of its own, so a mod from before guests refuses it and never takes it for the owner's. */
export type GuestAct = { act: 'guest'; guest: string; press: PressAct }

export type Press = (PressAct | GuestAct) & { id: string }

/** Whether a message may go into a lead's chat as someone's words: it says something, and holds no control character and no line break but the plain one. */
export const isWritten = (v: unknown): v is string => typeof v === 'string' && /\S/.test(v) && !/[^\P{Cc}\n]|[\p{Zl}\p{Zp}]/u.test(v)

/** What came of a press. Something changed only when it is `done`, `unsaved`: a level that is set but could not be saved, or `waiting`: a line for the chat that goes in once the step that runs has ended. */
export type PressResult = { id: string; result: 'done' | 'waiting' | 'changed' | 'no room' | 'unwritten' | 'unsaved' | 'refused' }

/** What the service answers the mod, as JSON. `said` is for the owner, and `isOver` ends the seat. `link`, `isThere` and `pageKey` are the Incantation page's. */
export type BrowserAnswer = { said?: string; seat?: string; isOver?: true; presses?: unknown[]; link?: string; isThere?: boolean; pageKey?: string; /** Whether a press on Start listening still stands. */ stands?: boolean; /** Make this chat a lead, with `args` for head-chef: someone pressed for it (GRIM-859). */ lead?: true; args?: string }

/** What one answer of the service tells the mod of a page: an empty one is an older service's, and undefined a failure. */
export function browserAnswer(answer: ServiceAnswer): BrowserAnswer | { refused: string; next?: string } | undefined {
  if ('failed' in answer) {
    if (answer.failed === 'unparsed') return answer.isOlder ? {} : undefined
    // The step of a call that reached no service is written for the lead.
    return { refused: answer.refused, ...(answer.failed === 'refused' && answer.next !== undefined ? { next: answer.next } : {}) }
  }
  const { said, seat, isOver, presses, link, isThere, pageKey, stands, lead, args } = answer.data
  return {
    ...(typeof said === 'string' ? { said } : {}),
    ...(typeof seat === 'string' ? { seat } : {}),
    ...(isOver === true ? { isOver } : {}),
    ...(Array.isArray(presses) ? { presses } : {}),
    ...(typeof link === 'string' ? { link } : {}),
    ...(typeof isThere === 'boolean' ? { isThere } : {}),
    ...(typeof pageKey === 'string' ? { pageKey } : {}),
    ...(typeof stands === 'boolean' ? { stands } : {}),
    ...(lead === true ? { lead, ...(typeof args === 'string' ? { args } : {}) } : {}),
  }
}

/** The lead id in the service's answer to the mod's `status({engine: {lead: true}})`, or undefined when it holds none, as
 *  an older service's or a failure's (brigade-panel C47). */
export function leadIdAnswer(answer: { isError?: boolean; content?: unknown }): string | undefined {
  const text = (answer.content as { text?: unknown }[] | undefined)?.[0]?.text
  if (answer.isError || typeof text !== 'string') return undefined
  try {
    const { leadId } = JSON.parse(text)
    return typeof leadId === 'string' && LEAD_ID.test(leadId) ? leadId : undefined
  } catch {
    // An older service answers with the members, as to any other `status`.
    return undefined
  }
}

/** What the shim answers when it reached no service: no call has run. */
export const NO_SERVICE = 'The Brigade service did not start.'

export const MAY_HAVE_RUN = 'the service failed on this call, which may have run in part'

/** What one tool answer of the service tells the mod, or undefined when nobody can tell whether the call ran. */
export function engineAnswer(answer: { isError?: boolean; content?: unknown }): EngineAnswer | undefined {
  const text = (answer.content as { text?: unknown }[] | undefined)?.[0]?.text
  if (typeof text !== 'string') return undefined
  if (answer.isError) {
    // A refusal of the service's that is not this tool's own, such as an older service's. Its failure on a call is the one that may have run.
    // A newer service gives its next step on a line of its own; an older one gives none.
    const [, why, next] = /^Refused: (.+?)(?:\nNEXT: (.+))?$/.exec(text) ?? []
    const refused = text === NO_SERVICE ? text : why
    if (refused === undefined || refused === `${MAY_HAVE_RUN}.`) return undefined
    return { refused: refused.replace(/\.$/, ''), ...(next === undefined ? {} : { next }) }
  }
  try {
    const { refused, next, result } = JSON.parse(text)
    if (typeof refused === 'string') return { refused, ...(typeof next === 'string' ? { next } : {}) }
    if (typeof result === 'string') return { result }
  } catch {
    // Not the service's answer.
  }
  return undefined
}

/**
 * Why the folder is not a main checkout, in fixed words, or undefined when it is
 * one. The spelling comes first, so no file-system call sees a folder spelled as a
 * network path or badly; a link or mapped drive on the way can still reach a share.
 */
export async function folderRefusal({ stat }: Pick<StartPorts, 'stat'>, folder: string, platform: Platform): Promise<string | undefined> {
  const spelled = folderSpelling(folder, platform)
  if ('why' in spelled) return spelled.why
  const dir = await stat(folder)
  if ('failed' in dir) return NOT_READ
  if ('missing' in dir || dir.found.kind !== 'dir') return NOT_MAIN
  if (dir.found.realPath === undefined || !samePath(dir.found.realPath, folder, platform)) return NOT_MAIN
  const sep = platform === 'win32' ? '\\' : '/'
  const git = await stat(`${folder}${sep}.git`)
  if ('failed' in git) return NOT_READ
  const gitKind = 'missing' in git ? 'none' : !git.found.isLink && git.found.kind === 'dir' ? 'dir' : 'file'
  const main = mainCheckout(folder, gitKind)
  return 'why' in main ? main.why : undefined
}

/** Why the checkout's origin is not the repository, in fixed words, or undefined when it is. Git keeps -C and takes no working folder. */
export async function originRefusal({ run }: Pick<StartPorts, 'run'>, git: string, folder: string, repository: string): Promise<string | undefined> {
  // Git passes by a `.git` that holds no repository, and would go on to the folders above.
  const env = { GIT_CEILING_DIRECTORIES: folder.replace(/[^\\/]+$/, '') }
  const ran = await run(originArgv(git, folder), { timeoutMs: ORIGIN_TIMEOUT_MS, env }).catch(() => undefined)
  const matched = originMatch(ran, repository)
  return 'why' in matched ? matched.why : undefined
}
