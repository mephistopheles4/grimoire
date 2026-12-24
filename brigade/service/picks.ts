// A model or an effort that the owner picked in a member's terminal (docs/adr/0094; GRIM-628). The window opens on what
// the member runs on, so an answer in it on anything else is the owner's pick. Of a session file, only each line's
// kind and time are looked at, an answer's model and effort, and the marks of a turn that a skill or a keyword put on another. Only
// the last pair is kept, in memory. A file that cannot be read has no pick.

import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { EFFORTS, MODEL } from '../start.ts'
import { isoTime } from '../view.ts'
import { readIncremental } from './burn-reader.ts'
import type { Choices } from './files.ts'

/** The window a member comes back from: when it opened, and the transcripts that Antigravity's own hook has named for the member. */
export type LeftWindow = { openedAt: number; transcripts: readonly string[] }

/** The last answer of a session, by its model in the harness's own words, which its adapter may name otherwise. */
export type LastTurn = Choices

type Row = Record<string, unknown>
/** `prompt` is the id of the prompt being answered, and `raised` that of the last one whose keyword raised its own effort. */
type Kept = { last?: LastTurn; prompt?: unknown; raised?: unknown }
/** What one line does to what is kept. An answer whose model cannot be named leaves none, so that no older answer stands for it. */
type Look = (row: Row, kept: Kept) => void

/** The most of a session file's end that is read. An answer further back is not found. */
const MAX_TAIL = 32 * 1024 * 1024

/** The last answer that `turnOf` finds in the file since the window opened. */
async function lastIn(path: string, openedAt: number, time: string, turnOf: Look): Promise<LastTurn | undefined> {
  const size = (await stat(path).catch(() => undefined))?.size ?? 0
  const state: Kept = {}
  const look = (row: Row, kept: Kept) => {
    const at = typeof row[time] === 'string' ? isoTime(row[time]) : undefined
    // Antigravity gives whole seconds.
    if (at === undefined || !(at >= Math.floor(openedAt / 1000) * 1000)) return undefined
    turnOf(row, kept)
    return undefined
  }
  // A line that the start cuts in two does not parse, and is passed over.
  await readIncremental(path, { offset: Math.max(0, size - MAX_TAIL), remainder: Buffer.alloc(0), state }, look, () => ({}))
  return state.last
}

const effortIn = (value: unknown): { effort?: string } => (EFFORTS.includes(value as string) ? { effort: value as string } : {})

/**
 * Claude Code's. A skill can set a model and an effort for its own turn, and the word `ultrathink` an effort for its own: the
 * session goes back after it, so neither is a pick. `inPlaceOfModel` is then the session's own model, and the effort stays the one before.
 */
function claudeTurn({ type, isSidechain, promptId, attachment, requestedModel, inPlaceOfModel, attributionSkill, effort }: Row, kept: Kept): void {
  if (isSidechain === true) return
  if (type === 'user') kept.prompt = promptId ?? kept.prompt
  if (type === 'attachment' && (attachment as Row | undefined)?.type === 'ultrathink_effort') kept.raised = kept.prompt
  if (type !== 'assistant') return
  const model = inPlaceOfModel ?? requestedModel
  // An error that Claude Code wrote itself asked no model.
  if (model === undefined) return
  const isOneTurn = attributionSkill !== undefined || (kept.raised !== undefined && kept.raised === kept.prompt)
  kept.last = typeof model === 'string' && MODEL.test(model) ? { model, ...(isOneTurn ? effortIn(kept.last?.effort) : effortIn(effort)) } : undefined
}

/** The session's file is in the folder of whichever project it began in. `config` is Claude Code's own folder. */
export async function lastClaudeTurn(config: string, session: string, { openedAt }: LeftWindow): Promise<LastTurn | undefined> {
  const projects = join(config, 'projects')
  for (const project of await readdir(projects).catch(() => [])) {
    const path = join(projects, project, `${session}.jsonl`)
    if ((await stat(path).catch(() => undefined))?.isFile()) return lastIn(path, openedAt, 'timestamp', claudeTurn)
  }
  return undefined
}

/** Antigravity's: one word for both, such as `some-model-low`. Without an effort at its end, it is a model alone. */
function antigravityTurn({ type, status, model: word }: Row, kept: Kept): void {
  if (type !== 'PLANNER_RESPONSE' || status !== 'DONE') return
  kept.last = undefined
  if (typeof word !== 'string' || !MODEL.test(word)) return
  const effort = EFFORTS.find(effort => word.endsWith(`-${effort}`))
  kept.last = effort ? { model: word.slice(0, -effort.length - 1), effort } : { model: word }
}

/** A subagent's transcript is named for the member too, so only one in the session's own folder counts. */
export async function lastAntigravityTurn(session: string, { openedAt, transcripts }: LeftWindow): Promise<LastTurn | undefined> {
  const path = transcripts.find(path => path.split(/[\\/]/).includes(session))
  return path === undefined ? undefined : lastIn(path, openedAt, 'created_at', antigravityTurn)
}

/**
 * Whether Codex's adapter answers a resume with the session's own model and effort, a pick with no message after it
 * included. With one of the two in its own settings, it answers those instead.
 */
export const saysCodexTurn = (settings = process.env.CODEX_CONFIG): boolean => !/"model(_reasoning_effort)?"/.test(settings ?? '')
