// What a session's start does, a clear, a resume and a compaction included, and the
// offer of the permission warning's tool.

import { atom, read, update } from 'claude-code'
import type { Args, EngineInterface, Next, Timer } from 'claude-code'
import {
  DESCRIPTION as WARNING_DESCRIPTION, SCHEMA as WARNING_SCHEMA, STORE_KEY as WARNING_KEY, TOOL as WARNING_TOOL, ackFrom,
// @ts-ignore TS5097: Node needs the extension.
} from '../warning.tsx'
// @ts-ignore TS5097: Node needs the extension.
import { HINT } from '../command-hint.ts'
// @ts-ignore TS5097: Node needs the extension.
import { leadRelayStart } from '../lead-relay.ts'
// @ts-ignore TS5097: Node needs the extension.
import { heardIn } from '../quiet.ts'
// @ts-ignore TS5097: Node needs the extension.
import { SESSION_ID } from '../roster.ts'
// @ts-ignore TS5097: Node needs the extension.
import { relayStart } from '../voice-relay.ts'
// @ts-ignore TS5097: Node needs the extension.
import { writerEpoch, writerSession } from '../writer.ts'
// @ts-ignore TS5097: Node needs the extension.
import { shared } from './state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { compacted, ensureLevelPoll, forgetOtherLevels, resetPressed, restoreKept, restoreLevel, stopLevelPoll, voidRaises } from './level.ts'
// @ts-ignore TS5097: Node needs the extension.
import { quietRows, watch } from './reads.ts'
// @ts-ignore TS5097: Node needs the extension.
import { clearOldFolders } from './start-tool.ts'
// @ts-ignore TS5097: Node needs the extension.
import { reportLead, seatHolds } from './browser.ts'
// @ts-ignore TS5097: Node needs the extension.
import { askPaneKey, keyReached, startKeyOver, syncHold } from './key.ts'
// @ts-ignore TS5097: Node needs the extension.
import { leads, offerTool } from './seat.ts'

const leading = atom({ plugin: 'grimoire', key: 'leading' } as const, false)
// The engine's record of a session's start, the last one raised; writer.ts reads the same key.
const started = atom({ plugin: 'grimoire', key: 'start' } as const, { sessionId: '', transcript: '' })

// The owner's "Don't show again", read from the store at each start. The
// band in warning.tsx reads the same key.
const warningAck = atom({ plugin: 'grimoire', key: 'warningAck' } as const, null)

async function offerWarning($: EngineInterface) {
  await $.tool.register({ name: WARNING_TOOL, description: WARNING_DESCRIPTION, inputSchema: WARNING_SCHEMA })
}

/** At each session start: read the owner's "Don't show again" back from the
 *  store, and offer the permission warning's tool. A failure leaves no tool,
 *  and the skill then says the warning in chat. */
export async function warningStart($: EngineInterface) {
  try {
    let kept: ReturnType<typeof ackFrom> = null
    try {
      kept = ackFrom(await $.store.get(WARNING_KEY))
    } catch {
      // An unreadable store is no acknowledgement.
    }
    await update($, warningAck, () => kept)
    await offerWarning($)
  } catch {
    // No warning tool this time.
  }
}

/** At each classic.SessionStart, a startup, a clear or a resume: offer the
 *  tool again, since a clear or a resume does not fire session.start, and
 *  registering a name again replaces it. */
export async function warningOfferAgain($: EngineInterface) {
  try {
    await offerWarning($)
  } catch {
    // As above.
  }
}

export async function sessionStarted($: EngineInterface, e: Args<'session.start'>, next: Next<'session.start'>) {
  // The usage summary writer's clock and session: the engine's epoch and
  // this session's id, read once here and never awaited. Only numbers and
  // text cross into writer.ts.
  const perf = performance.now()
  $.clock.now().then(t => writerEpoch(t, perf), () => undefined)
  $.session.id().then(id => writerSession(id), () => undefined)
  // After a reload Incantation's relay goes on with the listener this session started.
  void relayStart($).catch(() => undefined)
  // And the Brigade lead's queue comes into this chat (lead-relay.ts; brigade-panel C45).
  void leadRelayStart($, folder => void $.clock.now().then(now => heardIn(watch, shared.loadedCards, quietRows, folder, now), () => undefined)).catch(() => undefined)
  // The pane's key, asked for first, so that no turn of a model runs before it (brigade-service C29).
  // A service that does not answer within 10 s leaves the mod with no key.
  // A load takes back what an earlier one of this session kept, as its first key ask (GRIM-523). A second start in one
  // module, as the tests raise a reload, starts the key's memory over as a fresh module would.
  if (shared.isStarted) await startKeyOver()
  shared.isStarted = true
  let keyTimer: Timer | undefined
  await Promise.race([askPaneKey($), new Promise<void>(res => (keyTimer = $.clock.after(10000, () => res())))]).catch(() => undefined)
  keyTimer?.cancel()
  if (shared.keyLack === 'asking') shared.keyLack = 'unreached'
  // This load's claim on what a reload takes back.
  await syncHold($)
  await $.command.register({
    name: 'brigade',
    description:
      'Open the Brigade page in a browser on this computer: the sessions this lead session started. /brigade manual, /brigade auto [goal] or /brigade turbo <goal> sets the autonomy mode.',
    argumentHint: HINT,
  })
  // The permission warning's tool, offered in every session: the head chef
  // calls it before its first launch.
  await warningStart($)
  await clearOldFolders($)
  // A module reload or a reopened chat keeps the stored level, its time and a command's goal
  // when its record passes its check (brigade-panel C4), and otherwise resets a
  // level above 1 to 1 with a Pane entry, before any read starts. What the
  // module knew of the level starts over, as it does in a reload's fresh module.
  shared.pressedAt.clear()
  shared.paneWaits.clear()
  shared.commanded.clear()
  shared.levelGuests.clear()
  shared.levelNoted = false
  shared.lastLevelSid = undefined
  shared.bandDismissed = undefined
  shared.resetWaits = undefined
  shared.toKeep.clear()
  shared.toolsOfferedFor = undefined
  shared.lastWake = undefined
  shared.lastLevelWake = undefined
  stopLevelPoll()
  // A raise still being logged is forgotten only after the restore, whose
  // reset counts it as a level above 1, so its Owner entry is followed by a Pane one.
  await restoreLevel($).catch(() => undefined)
  shared.raising.clear()
  // A session that led before a reload of the module leads again (GRIM-678). The lead's tools are offered in every session
  // (GRIM-346); in one that never led, the reads wait for a lead tool's call.
  if (await read($, leading)) leads($)
  try {
    await offerTool($)
  } catch {
    // No tool this time: a clear, a resume or /brigade offers it again.
  }
  return next(e)
}

// The engine's own record of a session: its id and transcript path, one
// place the config folder can be read from when the plugin's location does
// not name it (else Desktop's synced install folder). A clear or a resume fires this again with the new id,
// and session.start does not, so the lead's tools are offered again here,
// page or not (GRIM-346); registering a name again replaces it.
export async function sessionStartedAnew($: EngineInterface, e: Args<'classic.SessionStart'>, next: Next<'classic.SessionStart'>) {
  writerSession(e.session_id)
  // Where session.start could not name the config folder yet, the key is asked for here,
  // with the transcript's path that names it; an ask that reached the service is never repeated.
  if (!keyReached) await askPaneKey($).catch(() => undefined)
  // The lead with the old id leaves the panel in a browser.
  if (seatHolds()) $.clock.after(0, () => void reportLead($))
  // A clear ends the level, the same id included (issue 504, S1). After it and after any other swap, a raise still
  // being logged never lands.
  if (e.source === 'clear') await resetPressed($, e.session_id).catch(() => undefined)
  else if (e.source !== 'compact') await voidRaises()
  await forgetOtherLevels($, e.session_id).catch(() => undefined)
  // The second sign of a compaction: this branch reads only `source`.
  if (e.source === 'compact') await compacted($).catch(() => undefined)
  if (SESSION_ID.test(e.session_id) && typeof e.transcript_path === 'string') {
    await update($, started, () => ({ sessionId: e.session_id, transcript: e.transcript_path }))
  }
  // A chat that was opened again gets its level back (brigade-panel C4), once the transcript's path can name the log.
  if (e.source !== 'clear' && e.source !== 'compact') await restoreKept($, true)
  try {
    await offerTool($)
  } catch {
    // No tool this time: the next /brigade offers it again.
  }
  await warningOfferAgain($)
  // A Pane entry still waiting for this id is logged by the level poll, with
  // whether the reads run or not.
  await ensureLevelPoll($)
  return next(e)
}

// A compaction of the lead's main conversation keeps the level (issue 504,
// S1). It reads only the trigger, the agent id and
// whether the result is a skip, passes the event on as received and
// returns the result unchanged. A
// `precompute` is the engine computing a summary ahead of time, which
// installs nothing, so it is no compaction of the conversation.
export async function sessionCompacted($: EngineInterface, e: Args<'session.compact'>, next: Next<'session.compact'>) {
  const result = await next(e)
  try {
    if (e.agentId === undefined && e.trigger !== 'precompute' && result.skip === undefined) {
      await compacted($)
    }
  } catch {
    // The result goes back as it came.
  }
  return result
}
