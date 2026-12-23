import type { EngineInterface, On } from 'claude-code'

import {
  askPage,
// @ts-ignore TS5097: Node needs the extension.
} from './browser-panel.ts'
import {
  SESSION_ID, dataPlace,
// @ts-ignore TS5097: Node needs the extension.
} from './roster.ts'
import type { VoiceInput } from './start-run.ts'
import {
  leadRelayStop, leadRide, leadTurnEnd, leadTurnStart, serial,
// @ts-ignore TS5097: Node needs the extension.
} from './lead-relay.ts'

// Incantation's relay and nudge, in grimoire's own mod. Three jobs, none of them drawn in the pane,
// and no lead tool reads them. Its turn and tool-call hooks also carry the Brigade lead relay (lead-relay.ts),
// and its prompts go one at a time with that relay's:
//
//   1. The relay holds the listener's one `wait` and sends each delivery into the chat as a message
//      labelled [voice]: between turns as a prompt in the person's role, while the session works as
//      context on the next tool result. A heard turn reaches the session the way typing does, so
//      every hook that reads prompts sees it.
//   2. The permission nudge speaks one fixed line when Claude Code is about to wait on a permission
//      prompt. It never answers the prompt.
//   3. The progress fallback speaks one line when a progress beat found no tool call to ride on: the
//      session's current or last step, or a fixed line when none is known.
//
// All three act only in a bound session: the main thread of the one whose own `tool.call` ran
// incantation's `listen.mjs start`, in any turn. No heard text is written anywhere; the only counts
// kept are three numbers in this module's memory.
//
// The relay also hands each heard line to the Brigade service, for the voice page of this chat
// (incantation C48): once, when the engine takes its
// delivery, and never for one that was dropped. Nothing that the service does changes what reaches the
// chat. The relay reads one answer, NO_HOLDER, which a restarted service with no holder gives. The relay
// then sends `started` once and the line once more (S3.9).
//
// A reload of the plugin starts this module again and ends its wait, while the listener goes on. So the
// binding alone is also kept in the session's plugin state, as the session's id and a time, and the new
// module takes the wait up again (`relayStart`). It starts no listener.
//
// The step is the one thing read from a tool call to be said aloud. In the bound session each
// main-thread call's tool name is read, and the `description` of a shell or Agent call. Only words that
// pass `stepWords` are kept, or fixed words for the tool: one step, in memory only, until the next call,
// the turn's start, end or abort, or the binding's end. `nudge.mjs` gets them on stdin and speaks them,
// to the room and to a call's far side. No lead tool reads the step.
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
/** A `progress-due` that no tool call carried in this long is spoken by the mod instead. */
export const PROGRESS_FALLBACK_MS = 10_000
/** `listener error ended` is ignored until the first delivery after binding or this long. */
export const START_GRACE_MS = 90_000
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

/** One short line per delivery: the tag, then its lines joined, `timing:` and the speaker left out, `plays` kept. */
export const relayText = (out: string): string => {
  const lines = out
    .split('\n')
    .map(l => l.trimEnd())
    .filter(l => l && !l.startsWith('timing:') && !FROM_LINE.test(l))
  return lines.length ? `${tagOfDelivery(out)} ${lines.join(' · ')}` : ''
}

/** A delivery worth a turn: something heard, or a notice the session must act on. */
export const worthATurn = (out: string): boolean =>
  /^(Heard|interrupted|stt-dropped|say-failed|dropped|mic-muted|mic-unmuted|ready|mic-fallback|progress-due|name |stopped|listener error (?!waiting|ended))/m.test(out)

/** Turns that pile up go as one message, in order: two prompts sent back to back could lose the second. */
// The first keeps its own tag. A later line drops `[voice]` only when the line before it is also the PC's, and a
// phone's line always keeps its tag: no one's words come under another speaker's tag (docs/spec/incantation/03-modules.md).
export const joinPending = (items: readonly string[]): string => {
  if (items.length === 1) return items[0]!
  const isPc = (t: string) => t.startsWith('[voice] ')
  return items.map((t, i) => (i > 0 && isPc(items[i - 1]!) ? t.replace(/^\[voice\] /, '') : t)).join(' | then: ')
}

const HEARD_LINE = /^Heard(?: \(after reply\))?: "((?:[^"\\\n]|\\["\\])*)"$/
/** The person's words in a delivery, each with its tag (a phone's, docs/spec/incantation/03-modules.md), in order: notices are not words (incantation C48). */
export const heardOf = (out: string): string[] =>
  out
    .split('\n')
    .map(l => HEARD_LINE.exec(l.trimEnd())?.[1])
    .filter((words): words is string => words !== undefined)
    .map(words => `${tagOfDelivery(out)} ${words.replace(/\\(["\\])/g, '$1')}`)

/** A delivery that is only `progress-due`: the one kind the mod may speak for. */
export const onlyProgress = (out: string): boolean => {
  const lines = out.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('timing:'))
  return lines.length === 1 && lines[0] === 'progress-due'
}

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
  return text.startsWith(target) && /^\s+start(?![\w-])/.test(text.slice(target.length))
}

/** The person's home folder from the engine's environment: an absolute path of sane length, else undefined. */
export function homeOf(profile: unknown, home: unknown): string | undefined {
  for (const v of [profile, home]) {
    if (typeof v !== 'string' || v.length === 0 || v.length > 260 || /[\0\r\n]/.test(v)) continue
    if (/^[A-Za-z]:[\\/]/.test(v) || v.startsWith('/')) return v
  }
  return undefined
}

/** The listener's status file, touched while it runs. */
export function statusFile(home: string): string {
  const s = home.includes('\\') ? '\\' : '/'
  return [home.replace(/[\\/]+$/, ''), '.grimoire', 'incantation', 'run', 'status'].join(s)
}

/** Whether this session is the one that started the listener. */
export const relayBound = (): boolean => bound
/** Whether that binding is from before a reload, so voice did not start just now. */
export const relayResumed = (): boolean => resumed

/** The plugin's root with the tail of a script of the skill's. */
export const nudgeScript = (root: string): string => flat(root).replace(/\/+$/, '') + NUDGE_TAIL
export const listenScript = (root: string): string => flat(root).replace(/\/+$/, '') + SCRIPT_TAIL

// What a step is called by its tool; a tool not here has no words.
const COMMAND = 'run a command'
const FILE_CHANGE = 'change a file'
const FILE_READ = 'read some files'
const LOOKUP = 'look something up'
const TOOL_WORDS = new Map([
  ['Bash', COMMAND],
  ['PowerShell', COMMAND],
  ['Agent', 'hand work to a helper'],
  ['Edit', FILE_CHANGE],
  ['Write', FILE_CHANGE],
  ['NotebookEdit', FILE_CHANGE],
  ['Read', FILE_READ],
  ['Grep', FILE_READ],
  ['Glob', FILE_READ],
  ['WebFetch', LOOKUP],
  ['WebSearch', LOOKUP],
])
const DESCRIBED = new Set(['Bash', 'PowerShell', 'Agent'])

/**
 * A step's description as it may be spoken, or undefined: 3 to 80 characters of plain words, with no
 * path, digit, flag or code, and no capitalised name after the first word. `nudge.mjs` holds the same
 * filter, since the mod imports nothing from a skill; a test holds the two to the same answers.
 */
export function stepWords(said: unknown): string | undefined {
  if (typeof said !== 'string') return undefined
  const text = said.trim().replace(/\.$/, '')
  if (text.length < 3 || text.length > 80 || !/^[A-Za-z][A-Za-z ,'-]*$/.test(text)) return undefined
  const [first = '', ...later] = text.split(/[ ,]+/)
  if ([first, ...later].some(w => w.length > 20 || !/^[A-Za-z']*(?:[A-Za-z]-[A-Za-z][A-Za-z']*)?$/.test(w))) return undefined
  if (/[a-z].*[A-Z]/.test(first) || later.some(w => /[A-Z]/.test(w) && !/^[A-Z]{1,5}$/.test(w))) return undefined
  return /^.['-]?[A-Z]/.test(text) ? text : text.charAt(0).toLowerCase() + text.slice(1)
}

/** A call's words: its own description when it has one that passes, else its tool's, else none. */
export const callWords = (tool: string | undefined, description: unknown): string | undefined =>
  (DESCRIBED.has(tool ?? '') ? stepWords(description) : undefined) ?? TOOL_WORDS.get(tool ?? '')

type Call = { agentId?: string; tool?: string; command?: unknown; description?: unknown; file_path?: unknown }

/** The refusal of a say the session wrote before it read a heard turn (GRIM-510 S6): the line is not played. */
export const SAY_HELD =
  'say-held: the person spoke while this line was being written, and it was not played. Nothing else in this command ran either. NEXT: read their turn, which comes with your next tool result or as the next message, then write one new line that answers it first and keeps what still matters of this one, and say it with a new file. If this command only quoted a say, run it again.'

// The model's steps in the main thread, and the step in which heard words last rode a tool result. A say in that
// same step was written before the model read them (GRIM-510 S6).
let modelSteps = 0
let heardStep = -1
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
  return command.includes('listen.mjs') && /(?:listen\.mjs\)?|\$\{?(?:env:)?\w+\}?)\s+say\s+(?:[0-9a-f]{8}\b|\$)/.test(command)
}
// A say to hold: the session's own say, while a heard turn waits to ride a result, or rode one in this same step.
const sayToHold = (e: Call): boolean => bound && busy && isSay(e) && (pending.some(p => p.heard.length > 0) || heardStep === modelSteps)

// The held line's file goes, since the line is never played: `listen.mjs say` would have deleted it.
function dropSayFile($: EngineInterface, e: Call): void {
  const root = $.plugin.root
  const names = [...new Set(String(e.command).match(/\b[0-9a-f]{8}\b/g) ?? [])]
  if (typeof root !== 'string' || names.length === 0) return
  void nameFindable($)
    .then(ok => (ok ? $.process.run(['node', nudgeScript(root), 'drop', ...names], { timeoutMs: 120_000 }) : undefined))
    .catch(() => undefined)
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
type Held = { text: string; progress: boolean; heard: string[] }

export type RelayStats = { relayed: number; refused: number; dropped: number }

// The relay's state is this module's own, and in memory only: three counts and nothing that was said.
// (The engine's checker holds `$` to top-level functions, so the state lives at the top, not in a closure.)
let stats: RelayStats = { relayed: 0, refused: 0, dropped: 0 }
// The binding: true while this session owns the listener. `generation` ends a loop left behind.
let bound = false
let resumed = false
// What a reload keeps of it: the session that is bound and when it was, or no session.
const kept = { plugin: 'grimoire', key: 'voiceBound' } as const
let generation = 0
// A main-thread turn is running: heard turns ride a tool result as context; otherwise they go as a prompt.
let busy = false
// Held deliveries, each with whether it is a `progress-due` the mod may speak for.
let pending: Held[] = []
let draining = false
let droppedOwed = 0
let progressTimer: { cancel: () => void } | undefined
// What the session does now or did last, in words that may be spoken. A new call replaces it.
type Step = { words: string; running: boolean }
let step: Step | undefined
// The calls to the Brigade service for the voice page, one at a time and in order.
let telling: Promise<unknown> = Promise.resolve()
// What voice-page.ts's `started` atom holds, read the way `read` reads it.
const startKey = { plugin: 'grimoire', key: 'start' } as const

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

// One call for this chat. Answers whether it was taken, or the service's refusal; an error is dropped unread.
async function tellService($: EngineInterface, ask: { text: string } | { ended: true } | 'started'): Promise<Told> {
  const session = await $.session.id()
  const { value } = await $.state.get(startKey)
  const start = (value ?? { sessionId: '', transcript: '' }) as { sessionId: string; transcript: string }
  const { config } = dataPlace($.plugin.root, $.plugin.name, start)
  if (config === undefined || !SESSION_ID.test(session)) return undefined
  const voice: VoiceInput = ask === 'started' ? { started: { session } } : { heard: { session, ...ask } }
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

/** The counts, for the tests. */
export const relayStats = (): Readonly<RelayStats> => stats
/** Whether the session is bound and what is held: for the tests. */
export const relayState = () => ({ bound, busy, pending: pending.map(p => p.text) })
/** Back to a fresh module: for the tests. */
export function resetRelay(): void {
  release()
  stats = { relayed: 0, refused: 0, dropped: 0 }
  busy = false
  draining = false
  droppedOwed = 0
}

// The pane's host rule for a program found by name (brigade.md): on Windows the engine runs the real
// program and no PATH is checked; elsewhere every PATH entry must be absolute, since an empty or
// relative one could let a file in the project folder run in its place.
async function nameFindable($: EngineInterface): Promise<boolean> {
  try {
    if (
      (await $.env.get('OS')) === 'Windows_NT' ||
      typeof (await $.env.get('SystemRoot')) === 'string' ||
      typeof (await $.env.get('windir')) === 'string'
    )
      return true
    const path = await $.env.get('PATH')
    return typeof path === 'string' && path !== '' && path.split(':').every(entry => entry.startsWith('/'))
  } catch {
    return false
  }
}

// Keeps the new binding for a reload. With no session id it is not kept, and a reload ends it.
async function keepBinding($: EngineInterface, mine: number): Promise<void> {
  const session = await $.session.id()
  const at = await $.clock.now()
  if (bound && mine === generation) await $.state.set(kept, { session, at })
}

// The binding ends, here and for a reload. A closing notice (stopped, a listener error) is kept to go
// out; otherwise what is held is dropped.
function unbind($: EngineInterface, flush = false): void {
  const wasBound = bound
  release(flush)
  // The voice page's list ends with the voice. A chat that never held voice has none.
  if (wasBound) telling = telling.then(() => tellService($, { ended: true })).catch(() => undefined)
  void $.state.set(kept, { session: '', at: 0 }).catch(() => undefined)
}

function release(flush = false): void {
  bound = false
  resumed = false
  step = undefined
  generation++
  if (!flush) pending = []
  progressTimer?.cancel()
  progressTimer = undefined
}

// Heard turns go as a prompt between turns, together as one message when several piled up.
async function drain($: EngineInterface): Promise<void> {
  if (draining || busy) return
  draining = true
  try {
    for (let tries = 0; pending.length && !busy && tries < MAX_TRIES; ) {
      const batch = pending.splice(0)
      const text = joinPending(batch.map(b => b.text))
      let refused = false
      try {
        // One prompt at a time with the Brigade lead relay's (lead-relay.ts).
        const r: { drop?: unknown } | undefined = await serial(() => $.prompt.submit({ text, asUser: true }))
        refused = Boolean(r?.drop)
      } catch {
        refused = true
      }
      if (!refused) {
        tell($, batch)
        stats.relayed += batch.length
        tries = 0
        continue
      }
      stats.refused++
      pending.unshift(...batch)
      tries++
      if (tries >= MAX_TRIES) {
        // Past the limit the batch is dropped, and the next delivery says how many.
        stats.dropped += pending.length
        droppedOwed += pending.length
        pending = []
        break
      }
      await $.clock.sleep(RETRY_MS)
    }
  } finally {
    draining = false
  }
}

// A `progress-due` that no tool call carried: the mod speaks the step itself, or the fixed
// line with none, and drops it. The words go on stdin: spoken words never pass through a command line.
async function speakProgress($: EngineInterface): Promise<void> {
  progressTimer = undefined
  if (!bound || !pending.some(p => p.progress)) return
  pending = pending.filter(p => !p.progress)
  const root = $.plugin.root
  if (typeof root !== 'string' || !(await nameFindable($))) return
  const said = step
  const when = said === undefined ? [] : [said.running ? 'now' : 'last']
  const options = { timeoutMs: 120_000, ...(said && { stdin: said.words }) }
  void $.process.run(['node', nudgeScript(root), 'progress', ...when], options).catch(() => undefined)
}

function hold($: EngineInterface, text: string, progress: boolean, heard: string[] = []): void {
  if (progress && !busy) return // nothing works, so there is nothing to report on
  if (droppedOwed > 0 && !progress) {
    pending.push({ text: `${LABEL} dropped ${droppedOwed}`, progress: false, heard: [] })
    droppedOwed = 0
  }
  pending.push({ text, progress, heard })
  if (progress) {
    progressTimer?.cancel()
    progressTimer = $.clock.after(PROGRESS_FALLBACK_MS, () => void speakProgress($))
  }
  void drain($)
}

// The wait loop: one `listen.mjs wait` at a time, stdout only. `began` is when the session was bound.
async function relayLoop($: EngineInterface, mine: number, began: number): Promise<void> {
  const root = $.plugin.root
  if (typeof root !== 'string' || !(await nameFindable($))) {
    if (mine === generation) unbind($)
    return
  }
  const script = listenScript(root)
  let delivered = false
  let backoff = BACKOFF_MS
  let waiting = 0
  while (bound && mine === generation) {
    let out = ''
    try {
      for await (const piece of $.process.spawn({ argv: ['node', script, 'wait'] }) as AsyncIterable<Piece>) {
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
        unbind($, tell)
        if (tell) hold($, ENDED_AT_RELOAD, false)
        return
      }
    }
    if (!worthATurn(out)) {
      await $.clock.sleep(backoff)
      backoff = Math.min(backoff * 2, BACKOFF_MAX_MS)
      continue
    }
    backoff = BACKOFF_MS
    delivered = true
    const text = relayText(out)
    if (text) hold($, text, onlyProgress(out), heardOf(out))
    // The listener stopped, or its own error ends the binding; the notice still goes out.
    if (/^stopped$/m.test(out) || /^listener error (?!waiting|ended)/m.test(out)) return unbind($, true)
  }
}

/**
 * The plugin's load (register.tsx's own session.start hook calls it): the module starts bare, and when
 * this session was bound before a reload it takes up the wait again. Any other session's binding is not its own.
 */
export async function relayStart($: EngineInterface): Promise<void> {
  release()
  busy = false
  const mine = generation
  const { value } = await $.state.get(kept)
  if (typeof value?.session !== 'string' || value.session === '' || typeof value.at !== 'number') return
  if (value.session !== (await $.session.id()) || mine !== generation) return
  bound = true
  resumed = true
  void relayLoop($, mine, value.at)
}

/** The lead's turn start (register.tsx's own hook calls it): what is heard from here rides a tool result. */
export function relayTurnStart($: EngineInterface, e: { agentId?: string }): void {
  // The Brigade lead relay rides the same turn (lead-relay.ts).
  leadTurnStart($, e)
  if (e.agentId !== undefined) return
  busy = true
  step = undefined
}

/** The lead's turn end (the writer's turn-end hook and the abort hook call it): what was heard after the last tool step goes now. */
export function relayTurnEnd($: EngineInterface, e: { agentId?: string }): void {
  leadTurnEnd($, e)
  if (e.agentId !== undefined) return
  busy = false
  step = undefined
  // What reported on work that is over is dropped; the rest goes as a prompt.
  pending = pending.filter(p => !p.progress)
  void drain($)
}

// Before a main-thread tool call: whether it is a `listen.mjs start` that will bind this session, which
// it does in any turn unless another listener is alive. No call is refused.
async function willBind($: EngineInterface, e: { agentId?: string; tool?: string; command?: unknown }): Promise<boolean> {
  if (e.agentId !== undefined || (e.tool !== 'Bash' && e.tool !== 'PowerShell')) return false
  // A throw here must not stop the call: the hook has no `.catch`, since a retry would run it twice.
  try {
    if (!runsStart(e.command, $.plugin.root)) return false
    const home = homeOf(await $.env.get('USERPROFILE'), await $.env.get('HOME'))
    if (home === undefined) return false
    try {
      const st = await $.fs.stat(statusFile(home))
      if ((await $.clock.now()) - st.mtimeMs <= STATUS_FRESH_MS) return false
    } catch {
      // no status file: no listener
    }
    return true
  } catch {
    return false
  }
}

// Before a main-thread call in the bound session: it becomes the step, or clears it when its tool has
// no words. Returns the call's own step, for `stepDone`.
function takeStep($: EngineInterface, e: Call): Step | undefined {
  if (!bound || isOwnCall(e, $.plugin.root)) return undefined
  const words = callWords(e.tool, e.description)
  step = words === undefined ? undefined : { words, running: true }
  return step
}

// After it: the step is done, or cleared when the call was refused or failed, so a refused act is never
// spoken as done. Only the call's own step: a later call's stays.
function stepDone(mine: Step | undefined, ok: boolean): void {
  if (mine === undefined || step !== mine) return
  if (ok) mine.running = false
  else step = undefined
}

// After the call: a start that went through binds, and one the person refused or that failed does not;
// held deliveries ride the result as context.
function finishCall($: EngineInterface, bind: boolean, r: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (r === undefined || r.deny) return r
  if (bind && r.isError !== true) {
    const mine = ++generation
    bound = true
    resumed = false
    void keepBinding($, mine).catch(() => undefined)
    void $.clock.now().then(began => relayLoop($, mine, began))
  }
  if (!pending.length) return r
  const batch = pending.splice(0)
  if (batch.some(b => b.heard.length > 0)) heardStep = modelSteps
  progressTimer?.cancel()
  progressTimer = undefined
  stats.relayed += batch.length
  tell($, batch)
  const ctx = Array.isArray(r.context) ? (r.context as string[]) : []
  return { ...r, context: [...ctx, `${joinPending(batch.map(b => b.text))} ${HEARD_WHILE_WORKING}`] }
}

// The permission nudge: a spawn that is not awaited. It never answers the prompt.
function nudge($: EngineInterface, e: { agent_id?: string }): void {
  if (!bound || e.agent_id !== undefined) return
  const root = $.plugin.root
  if (typeof root !== 'string') return
  void nameFindable($)
    .then(ok => (ok ? $.process.run(['node', nudgeScript(root)], { timeoutMs: 120_000 }) : undefined))
    .catch(() => undefined)
}

export function registerRelay(on: On): void {
  on('session.end', ($, e, next) => {
    unbind($)
    leadRelayStop()
    return next(e)
  })

  // The engine takes one unmatched hook per event from a module, and register.tsx's turn start and the
  // writer's turn end are taken: they call relayTurnStart and relayTurnEnd. The abort is ours.
  on('turn.abort', async ($, e, next) => {
    const r = await next(e)
    relayTurnEnd($, e as typeof e & { agentId?: string })
    return r
  })

  // The start's binding, the step and the mid-turn ride: one hook, main thread only.
  on('tool.call', async ($, e: Call, next) => {
    // A subagent's tool result never carries heard text, and a subagent never binds.
    if (e.agentId !== undefined) return next(e as never)
    // A line written before a heard turn was read never plays ahead of it; the turn rides the next result.
    if (sayToHold(e)) {
      dropSayFile($, e)
      return { deny: SAY_HELD } as never
    }
    const bind = await willBind($, e)
    const mine = takeStep($, e)
    let r: Record<string, unknown> | undefined
    try {
      r = (await next(e as never)) as Record<string, unknown> | undefined
    } finally {
      stepDone(mine, r !== undefined && !r.deny && r.isError !== true)
    }
    // Then the Brigade lead's queue rides the same result (lead-relay.ts): a module gets one such hook.
    return leadRide($, finishCall($, bind, r), e) as never
  })

  on('classic.PermissionRequest', ($, e: { agent_id?: string }, next) => {
    nudge($, e)
    return next(e as never)
  }).catch(($, e, next) => next(e))
}
