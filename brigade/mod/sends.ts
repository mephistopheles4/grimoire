// The lead's sends to its members: what is refused before one goes, and what the
// mod notes once it has gone.

import type { Args, EngineInterface } from 'claude-code'
// @ts-ignore TS5097: Node needs the extension.
import { sentTo } from '../quiet.ts'
// @ts-ignore TS5097: Node needs the extension.
import { sendsMessage, stillOnLead, tally } from '../reminder.ts'
// @ts-ignore TS5097: Node needs the extension.
import { coldRefusal, needsListing, resolveListed } from '../send.ts'
// @ts-ignore TS5097: Node needs the extension.
import { readSessions } from '../view.ts'
// @ts-ignore TS5097: Node needs the extension.
import { shared } from './state.ts'
// @ts-ignore TS5097: Node needs the extension.
import { landed } from './words.ts'
// @ts-ignore TS5097: Node needs the extension.
import { sessionIo, where } from './host.ts'
// @ts-ignore TS5097: Node needs the extension.
import { quietRows, timers, watch } from './reads.ts'

// A send that reached its member: not refused, no error and no `success: false`.
const delivered = (r: unknown) => {
  const a = r as { isError?: unknown; result?: { success?: unknown } } | undefined
  return landed(r) && a?.isError !== true && a?.result?.success !== false
}

// The roster reminder (issue 532). The lead's send with a message is seen;
// the turn's end (the writer's turn.complete hook, ../writer.ts, through what register.tsx
// gives it) adds one fixed note if the last send or decision came after the last set_roster. It
// reminds only, never writes the roster. First, a lead's send to a name that
// lists twice is refused (send.ts, GRIM-41); the hook never rewrites the
// send's input, which auto mode judges (GRIM-298). A listing that fails
// passes the send on as sent, and
// the engine judges the name. After that, a lead's message to a member idle
// for over an hour is refused (send.ts, GRIM-86) unless it opens with the wake
// line (GRIM-87); no usable time passes it
// on. All do nothing while the reads are stopped.
export async function messageSent<E extends Args<'tool.call'>, R>($: EngineInterface, e: E, next: (e: E) => Promise<R>) {
  try {
    const to = (e as { to?: unknown }).to
    if (e.agentId === undefined && timers.length > 0 && needsListing(to)) {
      const found = await resolveListed(to, async cursor => (await $.tool.call({ tool: 'ListAgents', ...(cursor === undefined ? {} : { cursor }) })).result)
      if (found.deny !== undefined) return { deny: found.deny }
    }
  } catch {
    // The send goes on as sent.
  }
  try {
    if (e.agentId === undefined && timers.length > 0) {
      const at = await where($)
      if (!('error' in at)) {
        const cold = coldRefusal(e, (await readSessions(at.config, sessionIo($)))?.rows, await $.clock.now())
        if (cold !== undefined) return { deny: cold }
      }
    }
  } catch {
    // The send goes on as sent.
  }
  const r = await next(e)
  try {
    if (e.agentId === undefined && sendsMessage(e)) {
      if (timers.length > 0) tally(shared.owedRoster, 'send')
      if (delivered(r)) shared.onLead = { ...shared.onLead, members: stillOnLead(shared.onLead.members, e) }
      if (timers.length > 0 && delivered(r)) sentTo(watch, shared.loadedCards, quietRows, (e as { to?: unknown }).to, await $.clock.now())
    }
  } catch {
    // The send goes on unchanged.
  }
  return r
}

// The lead's message by the service's own `send` (GRIM-298), the way a lead
// reaches a member or another lead on every harness (brigade-panel C16): a
// delivered one ends that member's waiting line, owes the roster an update
// and moves the quiet watch's window, as a message tool send does. The
// service holds the cold rule itself (COLD WAKE). The call goes on unchanged.
export async function serviceSent<E extends Args<'tool.call'>, R>($: EngineInterface, e: E, next: (e: E) => Promise<R>) {
  const r = await next(e)
  try {
    if (e.agentId === undefined && delivered(r)) {
      shared.onLead = { ...shared.onLead, members: stillOnLead(shared.onLead.members, e) }
      if (timers.length > 0 && sendsMessage(e)) {
        tally(shared.owedRoster, 'send')
        sentTo(watch, shared.loadedCards, quietRows, (e as { member?: unknown }).member, await $.clock.now())
      }
    }
  } catch {
    // The send goes on unchanged.
  }
  return r
}
