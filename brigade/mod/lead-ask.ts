// Make lead on the Brigade page (GRIM-859), as this chat's mod answers it. The mod tells the service that this chat is open
// and can lead. When the service's bell file names this chat, the mod asks whether the press still stands, and then runs
// head-chef as if the person had typed it here.

import type { EngineInterface } from 'claude-code'
// @ts-ignore TS5097: Node needs the extension.
import { SESSION_ID } from '../roster.ts'
import type { VoiceInput } from '../start-run.ts'
// @ts-ignore TS5097: Node needs the extension.
import { ask, place } from '../voice-page.ts'
// @ts-ignore TS5097: Node needs the extension.
import { ownFolder } from './reads.ts'
// @ts-ignore TS5097: Node needs the extension.
import { isLead, seatedLoad, seating } from './seat.ts'
// @ts-ignore TS5097: Node needs the extension.
import { shared } from './state.ts'

const HEAD_CHEF = 'grimoire:head-chef'
/** How often the chat says that it is open: a service that started again knows of no chat. */
const HERE_MS = 30_000
/** How often the bell is read. */
const BELL_MS = 2000
/** As the service names it (service/lead-asks.ts). */
const BELL_FILE = 'lead-asks'

type Here = NonNullable<VoiceInput['here']>

let toldAt = -Infinity
let toldId = ''
let readAt = -Infinity
/** One call at a time, so none that left before a press was taken arrives after it. */
let isOut = false
/** How the command of a press stands, until the service has heard its end. */
let asked: Here['asked']
let toldAsked: Here['asked']
let bell: string | undefined

async function isRung($: EngineInterface, id: string, config: string): Promise<boolean> {
  if (bell === undefined) {
    const folder = await ownFolder($, config)
    if (folder === undefined) return false
    bell = `${folder}${folder.includes('\\') ? '\\' : '/'}${BELL_FILE}`
  }
  const text = await $.fs.read(bell).then(String, () => '')
  return text.split('\n').includes(id)
}

/** Runs head-chef here, and says whether this chat then leads. The engine settles the call once the chat has been idle. */
async function makeLead($: EngineInterface, args: string | undefined): Promise<boolean> {
  if (isLead) return true
  const heard = shared.headChefLoads
  const { text } = await $.command.run({ command: HEAD_CHEF, ...(args !== undefined && { args }) })
  // One that the person typed meanwhile may still be on its way.
  await seating()
  // A managed security default skips the skill's hook (./seat.ts). Where it ran, it has judged whose copy loaded.
  // Claude Code answers this call with no text and no `ref`, so text is of another plugin that answered in its place
  // (scripts/make-lead-check.mts), and no skill loaded. One that answered with nothing is not told apart.
  if (!isLead && shared.headChefLoads === heard && text === undefined) await seatedLoad($, HEAD_CHEF)
  return isLead
}

/** One beat of the mic band, which waits for none of this. */
export async function leadBeat($: EngineInterface, now: number): Promise<void> {
  if (isOut) return
  isOut = true
  try {
    const id = await $.session.id()
    if (!SESSION_ID.test(id)) return
    let isAsking = false
    if (asked === undefined && Math.abs(now - readAt) >= BELL_MS) {
      const at = await place($)
      if (at === undefined) return
      readAt = now
      isAsking = await isRung($, id, at.config)
    }
    if (!isAsking && asked === toldAsked && id === toldId && Math.abs(now - toldAt) < HERE_MS) return
    const at = await place($)
    if (at === undefined) return
    const said = asked
    const answer = await ask($, at, { here: { session: at.id, canLead: true, canTell: true, ...(isAsking && { asks: true }), ...(said && { asked: said }) } })
    // The service did not take it, so the next beat says it again.
    if (answer === undefined || 'refused' in answer) return
    ;[toldId, toldAt, toldAsked] = [at.id, now, said]
    if (said !== undefined && said !== 'pending' && asked === said) asked = toldAsked = undefined
    if (answer.lead !== true || asked !== undefined) return
    asked = 'pending'
    // The beat does not wait: the command is queued until the chat is idle.
    void makeLead($, answer.args).then(leads => (asked = leads ? 'done' : 'failed'), () => (asked = 'failed'))
  } finally {
    isOut = false
  }
}
