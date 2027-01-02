import type { EngineInterface, On } from 'claude-code'

// What the owner's rules in Claude Code say of the listener's command, before the mod starts it itself for a press on Start
// listening (incantation C202). The mod's own start passes every rule, so it asks first. The question raises no prompt.

/** `press`: the mod may open the mic. `chat`: the skill runs in the chat, which asks as it always did. `deny`: no mic opens. */
export type Way = 'press' | 'chat' | 'deny'

const SHELLS = ['Bash', 'PowerShell']
/** The modes in which a press may open the mic. Claude Code's check gives the same answer in plan mode and don't-ask mode, so the mode itself decides: those two, and any mode not listed, take the chat's way. */
const PRESS_MODES: readonly unknown[] = [undefined, 'default', 'acceptEdits', 'auto', 'bypassPermissions']

type Verdict = { decision?: unknown; rule?: unknown; setting?: unknown; plugin?: unknown; ceiling?: unknown }

/** What the verdicts of one command, in each of its forms and shells, let the press do: the strictest counts. */
export function wayOf(verdicts: readonly Verdict[], mode: unknown): Way {
  if (verdicts.some(({ decision }) => decision === 'deny')) return 'deny'
  if (verdicts.length === 0 || !PRESS_MODES.includes(mode)) return 'chat'
  const isPlain = ({ decision, rule, setting, plugin, ceiling }: Verdict) =>
    decision === 'allow' || (decision === 'ask' && [rule, setting, plugin].every(one => one === undefined) && ceiling !== 'ask')
  return verdicts.every(isPlain) ? 'press' : 'chat'
}

/** The listener's command in each form that the chat may write it in. */
export function startCommands(root: string): string[] {
  const script = `${root.replace(/[\\/]+$/, '')}/skills/incantation/scripts/listen.mjs`
  return [...new Set([script, script.replace(/\\/g, '/'), script.replace(/\//g, '\\')].filter(path => root.includes('\\') || !path.includes('\\')).flatMap(path => [`node ${path} start`, `node "${path}" start`]))]
}

// The mode of the chat, as the last prompt or turn end told it. A change of it since then is not told.
const modeAt = { plugin: 'grimoire', key: 'chatMode' } as const
let chatMode: string | undefined

async function keepMode($: EngineInterface, told: unknown): Promise<void> {
  if (typeof told !== 'string' || told === chatMode) return
  chatMode = told
  await $.state.set(modeAt, told).catch(() => undefined)
}

async function modeNow($: EngineInterface): Promise<unknown> {
  if (chatMode !== undefined) return chatMode
  const { value } = await $.state.get(modeAt).catch(() => ({ value: undefined }))
  if (typeof value === 'string') return value
  // No prompt yet: the chat is in the mode that it opens in.
  const settings = (await $.settings.read()) as { permissions?: { defaultMode?: unknown } }
  return settings.permissions?.defaultMode
}

/** Asks Claude Code. No answer, or an error, is the chat's way. */
export async function pressWay($: EngineInterface): Promise<Way> {
  try {
    const root = $.plugin.root
    if (typeof root !== 'string') return 'chat'
    const shells = (await $.tool.list()).map(({ name }) => name).filter(name => SHELLS.includes(name))
    const asks = shells.flatMap(tool => startCommands(root).map(command => $.tool.check({ tool, input: { command } })))
    return wayOf(await Promise.all(asks), await modeNow($))
  } catch {
    return 'chat'
  }
}

export function registerChatMode(on: On): void {
  on('classic.UserPromptSubmit', async ($, e, next) => {
    if (e.agent_id === undefined) await keepMode($, e.permission_mode)
    return next(e)
  })
  on('classic.Stop', async ($, e, next) => {
    if (e.agent_id === undefined) await keepMode($, e.permission_mode)
    return next(e)
  })
}
