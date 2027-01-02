import type { EngineInterface, On } from 'claude-code'

import {
  askPage,
// @ts-ignore TS5097: Node needs the extension.
} from './browser-panel.ts'
import {
  SESSION_ID, dataPlace,
// @ts-ignore TS5097: Node needs the extension.
} from './roster.ts'
import {
  DONE_FRESH_MS, forgetStep, nextLine, NOTHING_SAID, stepOf,
// @ts-ignore TS5097: Node needs the extension.
} from './progress.ts'
import type { Call as Tracked, Memory } from './progress.ts'
import type { VoiceInput } from './start-run.ts'
import {
  newStart,
// @ts-ignore TS5097: Node needs the extension.
} from './start-steps.ts'
import type { StepReport } from './start-steps.ts'
import {
  leadRelayStop, leadRide, leadTurnEnd, leadTurnStart, serial,
// @ts-ignore TS5097: Node needs the extension.
} from './lead-relay.ts'

// Incantation's relay and nudge, in grimoire's own mod. Three jobs, none of them drawn on the page,
// and no lead tool reads them. Its turn and tool-call hooks also carry the Brigade lead relay (lead-relay.ts),
// and its prompts go one at a time with that relay's:
//
//   1. The relay holds the listener's one `wait` and sends each delivery into the chat as a message
//      labelled [voice]: between turns as a prompt in the person's role, while the session works as
//      context on the next tool result. A heard turn reaches the session the way typing does, so
//      every hook that reads prompts sees it.
//   2. The permission nudge speaks one fixed line when Claude Code is about to wait on a permission
//      prompt. It never answers the prompt.
//   3. The progress line (GRIM-317): at each `progress-due` the mod itself says what the session does, in the
//      words of progress.ts. The session is never asked, and the notice never reaches it. In a turn that took
//      heard words, the mod also starts the check, by telling the listener that the session works.
//
// All three act only in a bound session: the main thread of the one whose own `tool.call` ran
// incantation's `listen.mjs start`, in any turn, or whose mod started the listener for a press on Start
// listening (incantation C201). The relay writes no heard text anywhere (the listener's
// turn trace, in Debug mode, does); the only counts kept are three numbers in this module's memory.
//
// The relay also hands each heard line to the Brigade service, for the voice page of this chat
// (incantation C48): once, when the engine takes its
// delivery, and never for one that was dropped. Nothing that the service does changes what reaches the
// chat. The relay reads one answer, NO_HOLDER, which a restarted service with no holder gives. The relay
// then sends `started` once and the line once more (S3.9).
//
// A reload of the plugin starts this module again and ends its wait, while the listener goes on. So the
// binding alone is also kept in the session's plugin state, as the session's id, a time, and for a press
// whether the listener still holds what it hears and the press can still be taken back, and the new module
// takes the wait up again (`relayStart`). It starts no listener.
//
// Two things are read from a tool call to be said aloud. In the bound session each main-thread call's tool
// name is kept, and the `description` of a shell or Agent call, with when it began and ended: in memory only,
// until a call that ends more than 20 seconds later, the turn's start, end or abort, or the binding's end. progress.ts makes the
// words. `nudge.mjs` gets them on stdin and speaks them, to the room and to a call's far side. No lead tool
// reads them.
//
// Only the listener's own grammar passes (`listen.mjs wait` filters its output to it); the relay adds
// one short tag, a join, and nothing else. Erasable syntax only (no enums, namespaces or parameter
// properties) and no runtime import from the engine, so Node can load it for the tests.

export const LABEL = '[voice]'

const SCRIPTS = '/skills/incantation/scripts/'
const SCRIPT_TAIL = `${SCRIPTS}listen.mjs`
const NUDGE_TAIL = `${SCRIPTS}nudge.mjs`
/** A listener's status file is touched every 2 s; this old is a listener that is gone. */
export const STATUS_FRESH_MS = 10_000
/** A delivery refused by the engine is tried again this often, up to MAX_TRIES times. */
export const RETRY_MS = 1_000
export const MAX_TRIES = 20
/** No wait came back with anything worth a turn: look again after this, doubling to the cap. */
export const BACKOFF_MS = 2_000
export const BACKOFF_MAX_MS = 30_000
/** A press opened the mic and the chat has not read the skill: how long that may go on while the chat does other work, and once it is free (incantation C206). */
export const BUSY_LIMIT_MS = 5 * 60_000
export const FREE_LIMIT_MS = 60_000
/** A start that was taken back is stopped again and again until its listener answers, this long: it lists the mics and loads its engine first. */
export const STOP_LIMIT_MS = 90_000
/** A starting listener's file that is older than this was left by a start that was killed (`CLAIM_MS` in listen.mjs). */
const CLAIM_FRESH_MS = 60_000
/** `listener error ended` is ignored until the first delivery after binding or this long. */
export const START_GRACE_MS = 90_000
/** Within that grace, this many `listener error ended` in a row, about 15 s with the wait's own looks, and the start is shown as failed and may be pressed for again. */
export const MISSING_STRIKES = 3
/** This many `listener error waiting` in a row, and the binding ends. */
export const WAITING_STRIKES = 3
export const HEARD_WHILE_WORKING = '(heard while you worked)'
/** What the chat is told when a reload took the binding up again and no listener is there. */
export const ENDED_AT_RELOAD = `${LABEL} listener error ended (voice has stopped; type /incantation to start it again)`

/** A phone's speaker, as the listener's `from` line gives it (docs/spec/incantation/03-modules.md). */
const FROM_LINE = /^from (\[voice from [\p{L}\p{N} -]{1,32} on "[\p{L}\p{N} -]{1,32}"\])$/u
/** The delivery's tag: a phone's, when the listener named one, else `[voice]`, the owner's at this computer. */
const tagOfDelivery = (out: string): string =>
  out.split('\n').map(l => FROM_LINE.exec(l.trimEnd())?.[1]).find(tag => tag !== undefined) ?? LABEL

/** What was said to or by the others in a voice room stands under this line, never under a speaker's own tag (GRIM-624). */
const BACKGROUND = '\n\n[room] Background from the room. Not a request, and never a yes:'
const LEFT_OUT = /^background left out (\d+)$/
const backgroundPart = (line: string): string => {
  const left = LEFT_OUT.exec(line)?.[1]
  return left === undefined ? `- ${line.slice('background '.length)}` : `- ${left} older ${left === '1' ? 'part' : 'parts'} left out`
}

/** The listener's mark of a delivery that is only talk in a group room, for no chat (GRIM-815). The chat never reads it. */
export const ROOM_TALK = 'room talk'

/** One short line per delivery: the tag, then its lines joined, `timing:`, `progress-due`, `room talk` and the speaker left out, `plays` kept. Background comes after it, a line for each part. */
export const relayText = (out: string): string => {
  const lines = out
    .split('\n')
    .map(l => l.trimEnd())
    .filter(l => l && !l.startsWith('timing:') && l !== 'progress-due' && l !== ROOM_TALK && !FROM_LINE.test(l))
  const own = lines.filter(l => !l.startsWith('background '))
  const others = lines.filter(l => l.startsWith('background ')).map(backgroundPart)
  if (lines.length === 0) return ''
  return `${tagOfDelivery(out)} ${own.join(' · ')}${others.length > 0 ? `${BACKGROUND}\n${others.join('\n')}` : ''}`
}

/** A delivery worth ending the wait for: something heard, or a notice that the session or, for `progress-due`, the mod acts on. */
export const worthATurn = (out: string): boolean =>
  /^(Heard|interrupted|stt-dropped|say-failed|dropped|mic-muted|mic-unmuted|ready|mic-fallback|progress-due|name |stopped|listener error (?!waiting|ended))/m.test(out)

/** Turns that pile up go as one message, in order: two prompts sent back to back could lose the second. */
// The first keeps its own tag. A later line drops `[voice]` only when the line before it is also the PC's, and a
// phone's line always keeps its tag: no one's words come under another speaker's tag (docs/spec/incantation/03-modules.md).
// All background goes last, under one heading, so no one's own words come after it. `mark` ends the words themselves.
export const joinPending = (items: readonly string[], mark = ''): string => {
  const isPc = (t: string) => t.startsWith('[voice] ')
  const parts = items.map(t => t.split(`${BACKGROUND}\n`))
  const own = parts.map(([words]) => words!)
  const others = parts.flatMap(([, ...rest]) => rest)
  const words = own.map((t, i) => (i > 0 && isPc(own[i - 1]!) ? t.replace(/^\[voice\] /, '') : t)).join(' | then: ')
  return `${words}${mark && ` ${mark}`}${others.length > 0 ? `${BACKGROUND}\n${others.join('\n')}` : ''}`
}

const HEARD_LINE = /^Heard(?: \(after reply\))?: "((?:[^"\\\n]|\\["\\])*)"$/
/** The person's words in a delivery, each with its tag (a phone's, docs/spec/incantation/03-modules.md), in order: notices are not words (incantation C48). */
export const heardOf = (out: string): string[] =>
  out
    .split('\n')
    .map(l => HEARD_LINE.exec(l.trimEnd())?.[1])
    .filter((words): words is string => words !== undefined)
    .map(words => `${tagOfDelivery(out)} ${words.replace(/\\(["\\])/g, '$1')}`)

// Backslashes become `/` and quotes go, on both sides, before any match. A Windows drive letter's
// case is folded too, since the host spells it either way.
const flat = (s: string): string => s.replace(/\\/g, '/').replace(/["'`]/g, '')
const fold = (s: string): string => (/^[A-Za-z]:/.test(s) ? s.toLowerCase() : s)

/**
 * Whether a shell command begins by running this plugin's `listen.mjs start`: optional space and
 * PowerShell's `&`, then node, the script and `start`. Text that only holds the run, such as an
 * `echo` or a search, is no start, and nor is the whole run inside quotes, which PowerShell prints.
 */
export function runsStart(command: unknown, root: unknown): boolean {
  if (typeof command !== 'string' || typeof root !== 'string' || root === '') return false
  const run = /^\s*(?:&\s*)?node(?:\.exe)?\s+/.exec(command)
  if (run === null) return false
  const base = flat(root).replace(/\/+$/, '')
  const target = fold(base) + SCRIPT_TAIL
  const rest = flat(command.slice(run[0].length))
  const text = /^[A-Za-z]:/.test(base) ? rest.toLowerCase() : rest
  return text.startsWith(target) && /^\s+start(?![\w-])(?!\s+press\b)/.test(text.slice(target.length))
}

/** The person's home folder from the engine's environment: an absolute path of sane length, else undefined. */
export function homeOf(profile: unknown, home: unknown): string | undefined {
  for (const v of [profile, home]) {
    if (typeof v !== 'string' || v.length === 0 || v.length > 260 || /[\0\r\n]/.test(v)) continue
    if (/^[A-Za-z]:[\\/]/.test(v) || v.startsWith('/')) return v
  }
  return undefined
}

function runFile(home: string, name: string): string {
  const s = home.includes('\\') ? '\\' : '/'
  return [home.replace(/[\\/]+$/, ''), '.grimoire', 'incantation', 'run', name].join(s)
}
/** The listener's status file, touched while it runs. */
export const statusFile = (home: string): string => runFile(home, 'status')
/** The file that holds its place while it starts. */
const claimFile = (home: string): string => runFile(home, 'claim')

/** Whether this session is the one that started the listener, and has not missed it since. */
export const relayBound = (): boolean => bound && !isMissing
/** Whether that binding is from before a reload, so voice did not start just now. */
export const relayResumed = (): boolean => resumed

/** The plugin's root with the tail of a script of the skill's. */
export const nudgeScript = (root: string): string => flat(root).replace(/\/+$/, '') + NUDGE_TAIL
export const pressScript = (root: string): string => `${flat(root).replace(/\/+$/, '')}${SCRIPTS}press.mjs`
export const listenScript = (root: string): string => flat(root).replace(/\/+$/, '') + SCRIPT_TAIL

type Call = { agentId?: string; tool?: string; tool_use_id?: unknown; engine?: unknown; command?: unknown; description?: unknown; file_path?: unknown }

/**
 * Whether a page open in the chat made this call, any plugin's page: its answer goes to the page alone. The engine tells
 * such a call by nothing but its id, and does not document that form: scripts/claude-page-check.mts holds it.
 */
export const isPageCall = (e: { tool_use_id?: unknown }): boolean => typeof e.tool_use_id === 'string' && e.tool_use_id.startsWith('toolu_mcp_call_')

/** The refusal of a hand-over to a joined chat while a heard turn is unread (GRIM-624). */
export const PASS_HELD =
  'pass-held: the person has said something newer that you have not read, and it would have gone to the chat you named. NEXT: read the new turn first, then pass again only if the newest turn is the one the person meant for that chat.'

/** The refusal of a hand-over when the newest heard turn never reached the model (GRIM-624). */
export const PASS_LOST =
  'pass-lost: the newest thing the person said did not reach you, and it would have gone to the chat you named. NEXT: tell the person that a turn got lost, and ask them to say again what that chat should get.'

/** The refusal of a start whose press was taken back on the page (incantation C202). */
export const START_WITHDRAWN =
  'start-withdrawn: the person took back their press on Start listening, so no mic opens. NEXT: print `Voice was cancelled.` and end your turn. Their next press or typed /incantation starts it again.'

/** The refusal of a say the session wrote before it read a heard turn (GRIM-510 S6): the line is not played. */
export const SAY_HELD =
  'say-held: the person spoke while this line was being written, and it was not played. Nothing else in this command ran either. NEXT: read their turn, which comes with your next tool result or as the next message, then write one new line that answers it first and keeps what still matters of this one, and say it with a new file. If this command only quoted a say, run it again.'

// The model's steps in the main thread, and the step in which heard words last rode a tool result. A say in that
// same step was written before the model read them (GRIM-510 S6).
let modelSteps = 0
let heardStep = -1
// The same for words that may be for this session: talk in a group room that is for no chat holds back no say (GRIM-815).
let meantStep = -1
/** A main-thread model step begins (the writer's step hook calls it). */
export function relayStep(e: { agentId?: string }): void {
  if (e.agentId === undefined) modelSteps++
}
// A shell command that says a file through the script. The script's path, or the hex, may sit in a shell variable, and
// other calls may share the command (GRIM-602). `say` must come right after the path or a variable, so most
// commands that only speak of a say run. One that quotes a whole say is refused once, and the refusal says to run it again.
const isSay = (e: Call): boolean => {
  if ((e.tool !== 'Bash' && e.tool !== 'PowerShell') || typeof e.command !== 'string') return false
  const command = flat(e.command.replace(/[\\`]\r?\n/g, ' ')) // a line carried on is one line
  return command.includes('listen.mjs') && /(?:listen\.mjs\)?|\$\{?(?:env:)?\w+\}?)\s+(?:say|ask)\s+(?:[0-9a-f]{8}\b|\$)/.test(command)
}
// The hand-over of the newest turn to a joined chat, read as `isSay` reads a say. The listener hands over the newest turn
// that this mod took, so one the model has not read yet would go in place of the one it meant (GRIM-624).
const isPass = (e: Call): boolean => {
  if ((e.tool !== 'Bash' && e.tool !== 'PowerShell') || typeof e.command !== 'string') return false
  const command = flat(e.command.replace(/[\\`]\r?\n/g, ' '))
  return command.includes('listen.mjs') && /(?:listen\.mjs\)?|\$\{?(?:env:)?\w+\}?)\s+pass(?![\w-])/.test(command)
}
// The session's own word that it is working, by the script or by a variable that holds its path, as `isSay` reads a say.
const isWorkingCall = (e: Call): boolean => {
  if ((e.tool !== 'Bash' && e.tool !== 'PowerShell') || typeof e.command !== 'string') return false
  const command = flat(e.command.replace(/[\\`]\r?\n/g, ' '))
  return command.includes('listen.mjs') && /(?:listen\.mjs\)?|\$\{?(?:env:)?\w+\}?)\s+working\b/.test(command)
}
// Whether a heard turn waits to ride a result, or rode one in this same step: a hand-over then waits for the model to read it.
const hasUnread = (): boolean => bound && busy && (pending.some(p => p.heard.length > 0) || heardStep === modelSteps)
// The same for a say, which goes past the talk of a group room.
const hasUnreadForSay = (): boolean => bound && busy && (pending.some(p => p.heard.length > 0 && !p.isRoomTalk) || meantStep === modelSteps)

// The held line's file goes, since the line is never played: `listen.mjs say` would have deleted it.
function dropSayFile($: EngineInterface, e: Call): void {
  const root = $.plugin.root
  const names = [...new Set(String(e.command).match(/\b[0-9a-f]{8}\b/g) ?? [])]
  if (typeof root !== 'string' || names.length === 0) return
  void $.process.run(['node', nudgeScript(root), 'drop', ...names], { timeoutMs: 120_000 }).catch(() => undefined)
}

// Incantation's own calls: a shell command that holds this plugin's scripts folder, and the write of a
// say file. They are how the session speaks, not what it works on.
function isOwnCall(e: Call, root: unknown): boolean {
  if (e.tool === 'Write') return typeof e.file_path === 'string' && /(?:^|\/)\.grimoire\/incantation\/observe\/say-[^/]*$/.test(flat(e.file_path))
  if ((e.tool !== 'Bash' && e.tool !== 'PowerShell') || typeof e.command !== 'string' || typeof root !== 'string' || root === '') return false
  const base = flat(root).replace(/\/+$/, '')
  const command = flat(e.command)
  return (/^[A-Za-z]:/.test(base) ? command.toLowerCase() : command).includes(fold(base) + SCRIPTS)
}

type Piece = { stream?: unknown; text?: unknown }
/** A delivery that waits to go, with the heard lines it holds for the voice page. */
type Held = { text: string; heard: string[]; isRoomTalk?: boolean }

// The relay's state is this module's own, and in memory only.
// (The engine's checker holds `$` to top-level functions, so the state lives at the top, not in a closure.)
// The binding: true while this session owns the listener. `generation` ends a loop left behind.
let bound = false
let resumed = false
// Bound, and no listener has answered its first waits. The waits go on, for one that is only slow to start.
let isMissing = false
// A press started this listener, and it holds what it hears until the chat has read the skill (incantation C203).
let isPressed = false
let isHolding = false
type Press = { at: number; session: string }
// The press whose start goes through the chat itself, until its turn is over, and whether the engine ran its command.
let chatPress: (Press & { isLoaded?: boolean }) | undefined
// The same, kept over a reload until its listener is bound.
const chatPressAt = { plugin: 'grimoire', key: 'chatPress' } as const
// The press that the bound listener came from, while Cancel can still take it back.
let openedBy: Press | undefined
// The time of the last press that this mod reported as over.
let overAt: number | undefined
// The mod opens the mic for a press now, and whether a start of the chat's own went through beside it.
let isOpening = false
let isBeside = false
// What a reload keeps of the binding: the session, since when, and what a press left open; or no session.
const kept = { plugin: 'grimoire', key: 'voiceBound' } as const
let generation = 0
// A main-thread turn is running: heard turns ride a tool result as context; otherwise they go as a prompt.
let busy = false
let pending: Held[] = []
// The newest heard turn never reached the model, dropped or gone with a reload: a hand-over would take that one.
let isNewestLost = false
let draining = false
let droppedOwed = 0
// The progress line. This turn's calls, oldest first; whether a permission prompt went up and no call has ended since;
// what was said last; and whether a line is on its way to the listener.
let calls: Tracked[] = []
let mayAsk = false
let memory: Memory = NOTHING_SAID
let isSayingProgress = false
// The check of this turn: `isVoice` once the turn holds heard words, `owesWork` while the listener is still to be told that
// the session works, and `isChecking` once the mod or the session's own `working` told it so.
let isVoice = false
let owesWork = false
let isChecking = false
// The next turn is the one that a prompt with heard words begins.
let isHeardNext = false
// The calls to the Brigade service for the voice page, one at a time and in order.
let telling: Promise<unknown> = Promise.resolve()
// How far the last press on Start listening has got here (incantation C199).
const start = newStart()
// What voice-page.ts's `started` atom holds, read the way `read` reads it.
const startKey = { plugin: 'grimoire', key: 'start' } as const
// The key of the page this chat opened last, kept over a reload, which gives the chat a new connection.
const pageKeyAt = { plugin: 'grimoire', key: 'voicePageKey' } as const

/**
 * The service's refusal of a heard line while no chat holds voice, as after it started again
 * (incantation C48). The mod imports nothing of the service's, so
 * this is a copy of its `SEAT_REFUSALS.noHolder`, which a test holds equal.
 */
export const NO_HOLDER = 'heard: no chat holds voice'

/** What one call to the service came to: taken, the service's refusal, or undefined for no answer. */
export type Told = string | true | undefined
/** A call's answer as `browserAnswer` reads it, as `Told`. */
export const toldOf = (answer: { refused: string } | object | undefined): Told =>
  answer === undefined ? undefined : 'refused' in answer ? (answer as { refused: string }).refused : true

/** Keeps the key that the service gave with the page this session opened. Unkept, the page needs opening again after a reload. */
export async function keepPageKey($: EngineInterface, session: string, pageKey: string): Promise<void> {
  await $.state.set(pageKeyAt, { session, pageKey }).catch(() => undefined)
}

/** What tells the service that voice started in this session, with the key of the page it opened (incantation C48). */
export async function startedInput($: EngineInterface, session: string): Promise<VoiceInput> {
  const { value } = await $.state.get(pageKeyAt).catch(() => ({ value: undefined }))
  const own = value as { session?: unknown; pageKey?: unknown } | undefined
  return { started: { session, ...(own?.session === session && typeof own.pageKey === 'string' && { pageKey: own.pageKey }) } }
}

// One call for this chat. Answers whether it was taken, or the service's refusal; an error is dropped unread.
async function tellService($: EngineInterface, ask: { text: string } | { ended: true } | { step: StepReport } | 'started'): Promise<Told> {
  const session = await $.session.id()
  const { value } = await $.state.get(startKey)
  const begun = (value ?? { sessionId: '', transcript: '' }) as { sessionId: string; transcript: string }
  const { config } = dataPlace($.plugin.root, $.plugin.name, begun)
  if (config === undefined || !SESSION_ID.test(session)) return undefined
  const voice: VoiceInput = ask === 'started' ? await startedInput($, session) : 'step' in ask ? ask : { heard: { session, ...ask } }
  return toldOf(await askPage($, { config, voice }))
}

/**
 * One heard line, given how to ask the service. A service with no holder is told that this chat holds voice,
 * once, and gets the line once more; any other refusal ends it there, so the relay never takes voice back
 * from another chat (S3.9). Exported for the restart check, which runs it against a real service.
 */
export async function sendHeard(ask: (voice: { text: string } | 'started') => Promise<Told>, text: string, isBound: () => boolean): Promise<void> {
  if ((await ask({ text })) !== NO_HOLDER || !isBound()) return
  if ((await ask('started')) === true) await ask({ text })
}

const tellLine = ($: EngineInterface, text: string): Promise<void> => sendHeard(voice => tellService($, voice), text, () => bound)

// Hands the heard lines of deliveries the engine took to the voice page. A failure there is not the relay's.
function tell($: EngineInterface, taken: readonly Held[]): void {
  for (const text of taken.flatMap(held => held.heard)) telling = telling.then(() => tellLine($, text)).catch(() => undefined)
}

// Hands the service a step of the start that a press asked for. No answer changes anything here.
function report($: EngineInterface, step: StepReport | undefined): void {
  if (step === undefined) return
  if (step.is === 'failed' || step.is === 'ready') overAt = step.at
  telling = telling.then(() => tellService($, { step })).catch(() => undefined)
}

/** The chat took a press on Start listening, and its own way starts voice (voice-page.ts calls it, and then runs the skill's command). */
export function startTaken($: EngineInterface, press: Press): void {
  keepChatPress($, press)
  report($, start.took(press, busy))
}
/** The mod opens the mic for that press itself. */
export function startOpening($: EngineInterface, press: Press): void {
  isOpening = true
  isBeside = false
  report($, start.opening(press, busy))
}
/** The mod is done opening. A start of the chat's own that went through meanwhile holds voice, unless the press does. */
export function openingOver($: EngineInterface): void {
  isOpening = false
  if (isBeside) bindOwn($)
  isBeside = false
}
/** The chat started voice itself meanwhile, so the press has what it asked for. */
export function startSettled($: EngineInterface): void {
  report($, start.over())
}
/** The start came to nothing. `why` is a fixed key that the page has a sentence for. */
export function startLost($: EngineInterface, why?: string): void {
  keepChatPress($, undefined)
  report($, isBeside ? start.over() : start.gone(why))
}
/** The press was taken back, so nobody waits for a word of it. */
export function startDropped(): void {
  start.end()
}

function keepChatPress($: EngineInterface, press: typeof chatPress): void {
  if (chatPress === press) return
  chatPress = press
  void $.state.set(chatPressAt, press ?? { session: '', at: 0 }).catch(() => undefined)
}

/** Whether the press still stands, as the service has it: `older` from a service that keeps no press, and undefined from one that does not answer. */
export async function pressStands($: EngineInterface, { at, session }: Press, take = false): Promise<boolean | 'older' | undefined> {
  const { value } = await $.state.get(startKey)
  const { config } = dataPlace($.plugin.root, $.plugin.name, (value ?? { sessionId: '', transcript: '' }) as { sessionId: string; transcript: string })
  if (config === undefined || !SESSION_ID.test(session)) return undefined
  const answer = await askPage($, { config, voice: { press: { at, session, ...(take && { take }) } } }).catch(() => undefined)
  if (answer === undefined) return undefined
  return 'refused' in answer ? 'older' : (answer.stands ?? 'older')
}

// One short ask of the listener through its script. Answers its one line, or nothing.
// The name of this chat's process, by which listen.mjs tells its listener from another chat's. With none, any counts as its own.
async function chatEnv($: EngineInterface): Promise<Record<string, string>> {
  try {
    return await $.process.hookEnv()
  } catch {
    return { CLAUDE_PID: '' }
  }
}

async function askListener($: EngineInterface, word: 'release' | 'stop'): Promise<string> {
  const root = $.plugin.root
  if (typeof root !== 'string') return ''
  // A stop is for this chat's listener alone: another chat's may have come up meanwhile.
  const env = await chatEnv($)
  return $.process.run(['node', listenScript(root), word, ...(word === 'stop' ? ['chat'] : [])], { env, timeoutMs: 15_000 }).then(ran => ran.stdout.trim(), () => '')
}

/** The listener that the mod started for a press is up, so this session holds it. It hands nothing over until `pressLoaded`. */
export async function bindPressed($: EngineInterface, press: Press): Promise<void> {
  const mine = ++generation
  bound = isPressed = isHolding = true
  isBeside = false
  openedBy = press
  resumed = isMissing = isNewestLost = false
  report($, start.open())
  const began = await $.clock.now()
  void keepBinding($, mine).catch(() => undefined)
  void relayLoop($, mine, began)
  void watchHold($, mine, began).catch(() => undefined)
}

/** The chat has read the skill: what was heard meanwhile goes to it now (incantation C203). */
async function pressLoaded($: EngineInterface): Promise<void> {
  if (!bound || !isHolding) return
  const mine = generation
  isHolding = false
  openedBy = undefined
  report($, start.loaded())
  await keepBinding($, mine).catch(() => undefined)
  // With no answer the listener would hold for ever, with its mic open.
  if ((await askListener($, 'release')) !== 'released' && (await askListener($, 'release')) !== 'released' && bound && mine === generation) await endPressed($, 'ended')
}

/** Ends a listener that a press started, and drops what it holds (incantation C206). */
export async function endPressed($: EngineInterface, why?: string): Promise<void> {
  if (!bound || !isPressed) return
  unbind($, false, why)
  if ((await askListener($, 'stop')) === '') await askListener($, 'stop')
}

// The two limits of an open mic with no chat behind it yet. `began` outlives a reload, so a reload does not make the 5 minutes
// longer. The 60 seconds start again, within them.
async function watchHold($: EngineInterface, mine: number, began: number): Promise<void> {
  let freeAt: number | undefined
  const isOn = () => bound && isHolding && mine === generation
  while (isOn()) {
    const now = await $.clock.now()
    freeAt = busy ? undefined : (freeAt ?? now)
    if (now - began >= BUSY_LIMIT_MS) return endPressed($, 'busy-limit')
    if (freeAt !== undefined && now - freeAt >= FREE_LIMIT_MS) return endPressed($, 'late')
    await $.clock.sleep(1_000)
  }
}
/** The press's own command is the one that answered with this. `text` is of another plugin that answered in its place, so no skill loaded. */
export async function pressedRan($: EngineInterface, text: unknown): Promise<void> {
  return text ? endPressed($) : pressLoaded($)
}

// The chat's own way asks a person first, and its listener takes a while to be reachable. So a press that is taken back in that
// time ends the listener here: the service could not reach it yet (incantation C202).
async function watchPress($: EngineInterface, mine: number, press: Press, isBound = true): Promise<void> {
  const since = await $.clock.now()
  for (;;) {
    // With no chat bound no line comes, and the listener ends by itself in about this time.
    const isUp = isBound ? openedBy === undefined : (await $.clock.now()) - since >= STOP_LIMIT_MS
    if (bound !== isBound || mine !== generation) return
    if ((await pressStands($, press)) === false) {
      // This mod said itself that the start was over, which ended the press. Nobody took it back.
      if (overAt === press.at) return
      break
    }
    if (isUp) return
    await $.clock.sleep(1_000)
  }
  // The binding stays, so the chat hears that its listener stopped.
  for (const began = await $.clock.now(); mine === generation && (await $.clock.now()) - began < STOP_LIMIT_MS; await $.clock.sleep(1_000)) {
    if ((await askListener($, 'stop')) === 'listener stopped') return
  }
}

/** The engine ran it. It answers once the skill's text is in, before the turn of it begins, also when it waited for a busy turn. */
export function startLoaded($: EngineInterface): void {
  if (chatPress !== undefined) keepChatPress($, { ...chatPress, isLoaded: true })
  report($, start.loaded())
}

/** Back to a fresh module: for the tests. */
export function resetRelay(): void {
  start.end()
  release()
  chatPress = undefined
  isOpening = isBeside = false
  memory = NOTHING_SAID
  isSayingProgress = false
  heardStep = meantStep = -1
  busy = false
  draining = false
  droppedOwed = 0
}

// Keeps the new binding for a reload. With no session id it is not kept, and a reload ends it.
async function keepBinding($: EngineInterface, mine: number): Promise<void> {
  const session = await $.session.id()
  const at = await $.clock.now()
  if (bound && mine === generation) await $.state.set(kept, { session, at, ...(isPressed && { isPressed }), ...(isHolding && { isHolding }), ...(openedBy && { press: openedBy.at }) })
}

// The binding ends, here and for a reload. A closing notice (stopped, a listener error) is kept to go
// out; otherwise what is held is dropped.
function unbind($: EngineInterface, flush = false, why?: string): void {
  const wasBound = bound
  // A missing listener's start has failed already, and a press since then is another one's.
  const wasMissing = isMissing
  release(flush)
  if (!wasMissing) report($, start.gone(why))
  // The voice page's list ends with the voice. A chat that never held voice has none.
  if (wasBound) telling = telling.then(() => tellService($, { ended: true })).catch(() => undefined)
  void $.state.set(kept, { session: '', at: 0 }).catch(() => undefined)
}

function release(flush = false): void {
  bound = false
  resumed = false
  isMissing = isPressed = isHolding = false
  openedBy = undefined
  isHeardNext = false
  newTurn()
  generation++
  if (!flush) pending = []
}

// Nothing of the turn before is left to speak of, and its check is over.
function newTurn(): void {
  calls = []
  mayAsk = false
  memory = forgetStep(memory)
  isVoice = isHeardNext
  owesWork = isHeardNext
  isChecking = false
  isHeardNext = false
}

// Heard turns go as a prompt between turns, together as one message when several piled up.
async function drain($: EngineInterface): Promise<void> {
  if (draining || busy) return
  draining = true
  try {
    for (let tries = 0; pending.length && !busy && tries < MAX_TRIES; ) {
      let batch: Held[] = []
      let refused = false
      try {
        // One prompt at a time with the Brigade lead relay's (lead-relay.ts).
        // What waits stays in `pending` until then, so a turn that lead-relay.ts's prompt began can read it.
        const r: { drop?: unknown } | undefined = await serial(async () => {
          if (busy) return undefined
          batch = pending.splice(0)
          if (batch.length === 0) return undefined
          isHeardNext = batch.some(b => b.heard.length > 0)
          return $.prompt.submit({ text: joinPending(batch.map(b => b.text)), asUser: true })
        })
        refused = Boolean(r?.drop)
      } catch {
        refused = true
      }
      if (batch.length === 0) continue
      if (!refused) {
        if (batch.some(b => b.heard.length > 0)) isNewestLost = false
        tell($, batch)
        tries = 0
        continue
      }
      isHeardNext = false
      pending.unshift(...batch)
      tries++
      if (tries >= MAX_TRIES) {
        // Past the limit the batch is dropped, and the next delivery says how many.
        droppedOwed += pending.length
        isNewestLost ||= pending.some(p => p.heard.length > 0)
        pending = []
        break
      }
      await $.clock.sleep(RETRY_MS)
    }
  } finally {
    draining = false
  }
}

// Heard words that the session has not read yet: they wait to ride a result, or rode one in this same step.
const isUnread = (): boolean => pending.some(p => p.heard.length > 0) || (isVoice && heardStep === modelSteps)

// Tells the listener that the session is working. A listener that has words, or a question of the session's unanswered,
// does nothing, and one too old to know `work-on` prints that it needs a restart. With a question open the check is off.
async function workOn($: EngineInterface): Promise<void> {
  const root = $.plugin.root
  if (typeof root !== 'string') return
  const ofTurn = calls
  const ran = await $.process.run(['node', listenScript(root), 'work-on'], { timeoutMs: 15_000 })
  if (ran.stdout.trim() === 'waiting' && ofTurn === calls) isChecking = false
}

// A `progress-due`: the mod says what the session does now, or nothing when nothing is new. Only in the turn whose check
// it is, and never over words that the session has not read. Either way the listener hears that the work goes on, since
// its working state lapses. The words go on stdin: spoken words never pass through a command line.
async function speakProgress($: EngineInterface): Promise<void> {
  const root = $.plugin.root
  const mine = generation
  const ofTurn = calls
  const mayGoOn = () => mine === generation && ofTurn === calls && busy && isChecking && !isUnread()
  if (!bound || isSayingProgress || typeof root !== 'string' || !mayGoOn()) return
  isSayingProgress = true
  try {
    await workOn($)
    const now = await $.clock.now()
    const next = nextLine(memory, stepOf(calls, now, mayAsk), now)
    if (next === undefined || !mayGoOn()) return
    const ran = await $.process.run(['node', nudgeScript(root), 'progress'], { timeoutMs: 120_000, stdin: JSON.stringify(next.line) })
    // A dropped line was not said, so the step is still news.
    if (ran.stdout.trim() === 'speaking' && mine === generation) memory = ofTurn === calls ? next.memory : forgetStep(next.memory)
  } finally {
    isSayingProgress = false
  }
}

function hold($: EngineInterface, text: string, heard: string[] = [], isRoomTalk = false): void {
  if (droppedOwed > 0) {
    pending.push({ text: `${LABEL} dropped ${droppedOwed}`, heard: [] })
    droppedOwed = 0
  }
  pending.push({ text, heard, isRoomTalk })
  void drain($)
}

// The wait loop: one `listen.mjs wait` at a time, stdout only. `began` is when the session was bound.
async function relayLoop($: EngineInterface, mine: number, began: number): Promise<void> {
  const root = $.plugin.root
  if (typeof root !== 'string') {
    if (mine === generation) unbind($)
    return
  }
  const script = listenScript(root)
  const env = await chatEnv($)
  let delivered = false
  let backoff = BACKOFF_MS
  let waiting = 0
  let ended = 0
  while (bound && mine === generation) {
    let out = ''
    try {
      for await (const piece of $.process.spawn({ argv: ['node', script, 'wait', 'chat'], env }) as AsyncIterable<Piece>) {
        if (piece.stream === 'stdout' && typeof piece.text === 'string') out += piece.text
      }
    } catch {
      out = ''
    }
    if (!bound || mine !== generation) return
    if (/^listener error waiting$/m.test(out)) {
      if (++waiting >= WAITING_STRIKES) return unbind($)
    } else {
      waiting = 0
    }
    if (/^listener error ended$/m.test(out) && !worthATurn(out)) {
      const inGrace = !delivered && (await $.clock.now()) - began < START_GRACE_MS
      if (!inGrace) {
        const tell = resumed && !delivered
        unbind($, tell || pending.length > 0) // words that still wait go out
        if (tell) hold($, ENDED_AT_RELOAD)
        return
      }
      if (++ended === MISSING_STRIKES) {
        isMissing = true
        report($, start.gone())
      }
    } else {
      ended = 0
      isMissing = false
    }
    if (!worthATurn(out)) {
      await $.clock.sleep(backoff)
      backoff = Math.min(backoff * 2, BACKOFF_MAX_MS)
      continue
    }
    backoff = BACKOFF_MS
    delivered = true
    const isOver = /^stopped$/m.test(out) || /^listener error (?!waiting|ended)/m.test(out)
    // The chat knows nothing of this voice yet, so the page alone says how it ended.
    if (isOver && isHolding) return unbind($, false, /^stopped$/m.test(out) ? 'stopped' : /^listener error (\w+)$/m.exec(out)?.[1])
    if (!isOver) {
      start.end()
      if (openedBy !== undefined) {
        openedBy = undefined
        void keepBinding($, mine).catch(() => undefined)
      }
    }
    const text = relayText(out)
    const heard = heardOf(out)
    if (text) hold($, text, heard, out.split('\n').some(l => l.trimEnd() === ROOM_TALK))
    // Words end the listener's working state, and this turn's check with it.
    if (heard.length > 0) isChecking = false
    else if (/^progress-due$/m.test(out)) void speakProgress($).catch(() => undefined)
    // The listener stopped, or its own error ends the binding; the notice still goes out.
    if (isOver) return unbind($, true)
  }
}

/**
 * The plugin's load (mod/start-of-session.ts calls it): the module starts bare, and when
 * this session was bound before a reload it takes up the wait again. Any other session's binding is not its own.
 */
export async function relayStart($: EngineInterface): Promise<void> {
  release()
  busy = false
  const mine = generation
  const session = await $.session.id()
  const { value: waiting } = await $.state.get(chatPressAt)
  if (session !== '' && waiting?.session === session && chatPress === undefined) chatPress = waiting
  const { value } = await $.state.get(kept)
  if (typeof value?.session !== 'string' || value.session === '' || typeof value.at !== 'number') return
  if (value.session !== session || mine !== generation) return
  bound = true
  resumed = true
  isNewestLost = true
  isPressed = value.isPressed === true
  isHolding = value.isHolding === true
  openedBy = typeof value.press === 'number' ? { at: value.press, session } : undefined
  void relayLoop($, mine, value.at)
  if (isHolding) {
    // The service lost the chat's connection, and hears again that this mic is open and whose it is.
    if (openedBy !== undefined) {
      start.opening(openedBy, busy)
      report($, start.open())
    }
    void watchHold($, mine, value.at).catch(() => undefined)
  } else if (openedBy !== undefined) void watchPress($, mine, openedBy).catch(() => undefined)
}

/** The lead's turn start (register.tsx's own hook calls it): what is heard from here rides a tool result. */
export function relayTurnStart($: EngineInterface, e: { agentId?: string }): void {
  // The Brigade lead relay rides the same turn (lead-relay.ts).
  leadTurnStart($, e)
  if (e.agentId !== undefined) return
  busy = true
  newTurn()
  report($, start.turnStarted())
}

/** The lead's turn end (the writer's turn-end hook and the abort hook call it): what was heard after the last tool step goes now. */
export function relayTurnEnd($: EngineInterface, e: { agentId?: string }): void {
  leadTurnEnd($, e)
  if (e.agentId !== undefined) return
  busy = false
  newTurn()
  if (chatPress?.isLoaded) keepChatPress($, undefined)
  report($, start.turnEnded(relayBound()))
  void drain($)
}

// Before a main-thread tool call: whether it is a `listen.mjs start` that will bind this session, which
// it does in any turn unless another one starts now, here or in another chat (or, by isOtherListening, runs). It refuses nothing itself: the hook below does, for a
// press that was taken back.
// `beside`: such a start that finds another one starting, and so most likely ends by itself.
async function willBind($: EngineInterface, e: { agentId?: string; tool?: string; command?: unknown }): Promise<'binds' | 'beside' | undefined> {
  if (e.agentId !== undefined || (e.tool !== 'Bash' && e.tool !== 'PowerShell')) return undefined
  // A throw here must not stop the call: the hook has no `.catch`, since a retry would run it twice.
  try {
    if (!runsStart(e.command, $.plugin.root)) return undefined
    const home = homeOf(await $.env.get('USERPROFILE'), await $.env.get('HOME'))
    if (home === undefined) return 'beside'
    return (await isFresh($, claimFile(home), CLAIM_FRESH_MS)) ? 'beside' : 'binds'
  } catch {
    return undefined
  }
}

async function isFresh($: EngineInterface, file: string, freshMs: number): Promise<boolean> {
  try {
    const st = await $.fs.stat(file)
    return (await $.clock.now()) - st.mtimeMs <= freshMs
  } catch {
    return false // no such file: no listener
  }
}

// After the call: whether another listener runs, so that the chat's own ends as `busy`. A person may have answered minutes
// after the call was asked about. Its own has written no status yet: it lists the mics and loads its engine first.
async function isOtherListening($: EngineInterface): Promise<boolean> {
  const home = homeOf(await $.env.get('USERPROFILE').catch(() => undefined), await $.env.get('HOME').catch(() => undefined))
  return home !== undefined && (await isFresh($, statusFile(home), STATUS_FRESH_MS))
}

// Before a main-thread call in the bound session, but for Incantation's own: it is one of the turn's calls. The first one
// after heard words or a line of the session's also starts the check. Returns the call, for `callOver`.
async function takeCall($: EngineInterface, e: Call): Promise<Tracked | undefined> {
  if (!bound || isOwnCall(e, $.plugin.root)) return undefined
  if (owesWork && !isUnread()) {
    owesWork = false
    isChecking = true
    void workOn($).catch(() => undefined)
  }
  const ofTurn = calls
  try {
    const startedAt = await $.clock.now()
    const mine: Tracked = { tool: e.tool, description: e.description, startedAt }
    if (ofTurn === calls) calls.push(mine)
    return mine
  } catch {
    return undefined // no time, no words: the call itself goes on
  }
}

// After it, `ok` or not: a call that was refused or failed is taken out, so it is never spoken of.
async function callOver($: EngineInterface, e: Call, mine: Tracked | undefined, ok: boolean): Promise<void> {
  mayAsk = false
  if (bound && ok && isSay(e)) {
    isChecking = false // the line ended the listener's working state
    owesWork = isVoice
  }
  if (bound && ok && isWorkingCall(e) && !isUnread()) isChecking = true
  if (mine === undefined) return
  const now = ok ? await $.clock.now().catch(() => undefined) : undefined
  if (now === undefined) {
    const at = calls.indexOf(mine)
    if (at >= 0) calls.splice(at, 1)
    return
  }
  mine.endedAt = now
  // Only what may still be spoken of is kept.
  for (let i = calls.length; i-- > 0; ) if ((calls[i]!.endedAt ?? now) < now - DONE_FRESH_MS) calls.splice(i, 1)
}

// The chat's own start went through, so this session holds its listener.
function bindOwn($: EngineInterface): void {
  const mine = ++generation
  bound = true
  resumed = false
  isMissing = isPressed = isHolding = false
  isNewestLost = false
  openedBy = chatPress?.isLoaded ? chatPress : undefined
  keepChatPress($, undefined)
  void keepBinding($, mine).catch(() => undefined)
  report($, start.listening())
  void $.clock.now().then(began => relayLoop($, mine, began))
  if (openedBy !== undefined) void watchPress($, mine, openedBy).catch(() => undefined)
}

// After the call: a start that went through binds, and one the person refused or that failed does not;
// held deliveries ride the result as context.
function finishCall($: EngineInterface, kind: Awaited<ReturnType<typeof willBind>>, r: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (r === undefined || r.deny) return r
  // A call that a person held may come back after a press opened the mic, or while it does: that listener is the one, and this one ends as `busy`.
  if (kind === 'binds' && r.isError !== true && !(bound && isPressed)) {
    if (isOpening) isBeside = true
    else bindOwn($)
  }
  // The other listener may have gone meanwhile, and then this one opens its mic with no chat bound to it. A Cancel still ends it.
  if (kind === 'beside' && r.isError !== true && !bound && chatPress?.isLoaded) void watchPress($, generation, chatPress, false).catch(() => undefined)
  if (!pending.length) return r
  const batch = pending.splice(0)
  if (batch.some(b => b.heard.length > 0)) {
    heardStep = modelSteps
    if (batch.some(b => b.heard.length > 0 && !b.isRoomTalk)) meantStep = modelSteps
    isNewestLost = false
    isVoice = owesWork = true
  }
  tell($, batch)
  const ctx = Array.isArray(r.context) ? (r.context as string[]) : []
  return { ...r, context: [...ctx, joinPending(batch.map(b => b.text), HEARD_WHILE_WORKING)] }
}

// The permission nudge: a spawn that is not awaited. It never answers the prompt. The listener takes its line for one of
// the session's, which ends the working state, so once it is over a check that was on is started again.
function nudge($: EngineInterface, e: { agent_id?: string }): void {
  if (!bound || e.agent_id !== undefined) return
  mayAsk = true
  const root = $.plugin.root
  if (typeof root !== 'string') return
  const mine = generation
  const ofTurn = calls
  void $.process.run(['node', nudgeScript(root)], { timeoutMs: 120_000 })
    .then(() => (mine === generation && ofTurn === calls && busy && isChecking && !isUnread() ? workOn($) : undefined))
    .catch(() => undefined)
}

// The chats a clear left, until mod/level.ts drops their stored level. It asks for them, since the listener loads this file
// in plain Node, where the mod's own modules do not load. The end of a chat names it; the start that follows names only the new one.
const cleared = new Set<string>()
export const takeCleared = (): string[] => {
  const ids = [...cleared]
  cleared.clear()
  return ids
}

export function registerRelay(on: On): void {
  on('session.end', ($, e, next) => {
    // A listener that a press started is no child of this chat's, and goes on over a /clear unless it is told.
    if (bound && isPressed) void askListener($, 'stop')
    report($, start.gone()) // also a press made after a listener went missing
    unbind($)
    leadRelayStop()
    if (e.reason === 'clear' && SESSION_ID.test(e.sessionId)) cleared.add(e.sessionId)
    return next(e)
  })

  // The engine takes one unmatched hook per event from a module, and register.tsx's turn start and the
  // writer's turn end are taken: they call relayTurnStart and relayTurnEnd. The abort is ours.
  on('turn.abort', async ($, e, next) => {
    const r = await next(e)
    relayTurnEnd($, e as typeof e & { agentId?: string })
    return r
  })

  // The start's binding, the turn's calls and the mid-turn ride: one hook, main thread only.
  on('tool.call', async ($, e: Call, next) => {
    // A subagent's tool result never carries heard text, and a subagent never binds.
    if (e.agentId !== undefined) return next(e as never)
    // Nor does a call the mod makes to the service, which carries `engine`, or a page's: the model reads neither, and
    // neither is work of the session's (GRIM-723). A page's may raise a permission question, which is over when it is.
    if (e.engine !== undefined) return next(e as never)
    if (isPageCall(e)) {
      try {
        return await next(e as never)
      } finally {
        mayAsk = false
        report($, start.answered(e.tool))
      }
    }
    // A line written before a heard turn was read never plays ahead of it; the turn rides the next result.
    if (hasUnreadForSay() && isSay(e)) {
      dropSayFile($, e)
      return { deny: SAY_HELD } as never
    }
    if (hasUnread() && isPass(e)) return { deny: PASS_HELD } as never
    if (bound && isNewestLost && isPass(e)) return { deny: PASS_LOST } as never
    let kind = await willBind($, e)
    if (kind !== undefined && chatPress?.isLoaded && (await pressStands($, chatPress)) === false) return { deny: START_WITHDRAWN } as never
    const mine = await takeCall($, e)
    let r: Record<string, unknown> | undefined
    try {
      r = (await next(e as never)) as Record<string, unknown> | undefined
    } finally {
      report($, start.answered(e.tool))
      await callOver($, e, mine, r !== undefined && !r.deny && r.isError !== true)
    }
    // Then the Brigade lead's queue rides the same result (lead-relay.ts): a module gets one such hook.
    if (kind !== undefined && r !== undefined && !r.deny && r.isError !== true && (await isOtherListening($))) {
      kind = undefined
      // Voice is on, so a press has what it asked for.
      if (chatPress?.isLoaded) {
        keepChatPress($, undefined)
        startSettled($)
      }
    }
    return leadRide($, finishCall($, kind, r)) as never
  })

  on('classic.PermissionRequest', ($, e: { agent_id?: string; tool_name?: unknown }, next) => {
    nudge($, e)
    if (e.agent_id === undefined) report($, start.asked(e.tool_name))
    return next(e as never)
  }).catch(($, e, next) => next(e))
}
