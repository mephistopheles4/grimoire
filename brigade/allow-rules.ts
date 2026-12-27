// The allow rules for Brigade's own tools, which a person adds to their own settings with ./allow.mts (GRIM-818).
// It writes only on a typed yes, and prints nothing of a settings file but Brigade's own rules.

import { chmodSync, existsSync, lstatSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'

/** What a rule lets happen with no question, for each tool that a lead and a member are offered. */
export const MEMBER_ENDS: { [tool: string]: string } = {
  start: "starts another session. Its task and the code it reads go to that app's provider, and the repository's packages are installed, its own install scripts included",
  send: 'sends a message to any session or lead',
  interrupt: "ends a session's turn and gives it a new message",
  pause: "ends a session's turn and leaves it idle",
  read: 'reads what a session wrote, or the inbox',
  wait: 'waits for a change of a session',
  status: "reads which sessions there are, and the whole input of a waiting request, with any secret in it",
  stop: 'ends a session',
  rejoin: 'asks to be a member again',
  report: 'sends a report to the lead',
  resume: 'starts a stopped session again',
  voice_room: 'speaks in the voice room, or brings a chat into it, whose provider then gets what is said',
  code_diagnostics: "reads a file's errors, in any git checkout on this computer",
  code_references: 'reads where a symbol is used, in any git checkout on this computer',
  code_symbol: 'reads what a symbol is, in any git checkout on this computer',
  code_find: 'reads where a symbol is defined, in any git checkout on this computer',
  code_rename: 'changes files, in any checkout you trust',
  code_fix: 'changes files, in any checkout you trust',
  code_move: 'moves and changes files, in any checkout you trust',
  install_language_server: 'downloads a language server from npm, which then runs on this computer',
}

/** The same, for each tool that a lead alone is offered. */
export const LEAD_ENDS: { [tool: string]: string } = {
  view: 'reads all that the Brigade page shows of its own sessions',
  answer: "denies a session's permission request, or passes it to you. It can allow none",
  take_over: 'becomes the lead of a session whose lead has gone',
  join_as_lead: 'becomes a lead, or any lead whose id it names, with its sessions',
  admit: 'lets a session in that asks to be a member again, with no check but what it says of itself',
  restart: "restarts the Brigade service, which ends every session's program. Only the tool's own description tells the model to wait for your words",
  skill_page_open: 'opens a page from a file, which can send what it is given to any website',
  skill_page_read: 'reads what you entered on a page',
  skill_page_act: 'changes a page that is open, and puts text in it',
  skill_page_wait: 'waits for what you do on a page',
  skill_page_close: 'closes a page',
}

const CHAT = 'mcp__plugin_grimoire_brigade__'
const MEMBER = 'mcp__brigade__'
const rulesOf = (start: string, tools: object) => Object.keys(tools).map(tool => start + tool)
const RULES = [...rulesOf(CHAT, { ...MEMBER_ENDS, ...LEAD_ENDS }), ...rulesOf(MEMBER, MEMBER_ENDS)]
const endsOf = (rule: string) => ({ ...MEMBER_ENDS, ...LEAD_ENDS })[rule.replace(/^mcp__.+?__/, '')]

const WARNING = `With these rules Claude Code runs the calls below with no question, also when a text that a session read led to
them. In auto mode, Claude's own check of these calls ends too. Together they can start, message and stop sessions,
change code in checkouts you trust, install programs from npm and restart the Brigade service. What a session has
read can leave this computer with them, to another app's provider or to a website.
The code tools that only read take any git checkout on this computer, trusted or not, and what they read goes to the
chat's provider. In a checkout you trust they can also run the project's own TypeScript, with your rights.
The rules also hold for the sessions that Brigade runs in Claude Code, its members: they can then start and message
sessions without asking you on the Brigade page. Their tools have the server name \`brigade\`. A repository can bring a server of that name, or of
the plugin's own, whose tools of the same names then run unasked too.`

const NEXT = '\nNEXT: '
const SAYS = {
  usage: `allow: a word is not known, or the words don't go together.${NEXT}Run allow.mts alone to look, or with add or remove.`,
  none: `allow: Claude Code has no settings folder here.${NEXT}Start Claude Code once, or set CLAUDE_CONFIG_DIR as Claude Code has it, and run this again.`,
  shape: `allow: the settings file can't be read, or its allow list is not one this command knows. Nothing was changed.${NEXT}Repair the file, and run the command again.`,
  terminal: `allow: nobody can say yes here, so nothing was changed.${NEXT}Run the same command yourself in a terminal window.`,
  changed: `allow: the settings file changed while this waited. Nothing was changed.${NEXT}Run the command again.`,
  failed: `allow: the settings file can't be written. Nothing was changed.${NEXT}Check that you may write in its folder, and run the command again.`,
}

type Json = { [key: string]: unknown }
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)

/** The file's text, and the settings and allow list in it, or undefined for a shape that is not known, for bytes that are not UTF-8 and for a link to nothing. A file that isn't there is empty. */
function readRules(file: string): { text: string | undefined; settings: Json; permissions: Json; allow: unknown[] } | undefined {
  try {
    const isThere = lstatSync(file, { throwIfNoEntry: false }) !== undefined
    const text = isThere ? new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(file)) : undefined
    const settings: unknown = JSON.parse(text ?? '{}')
    if (!isObject(settings)) return undefined
    const { permissions = {} } = settings
    if (!isObject(permissions)) return undefined
    const { allow = [] } = permissions
    return Array.isArray(allow) ? { text, settings, permissions, allow } : undefined
  } catch {
    return undefined
  }
}

/** Replaces the file whole, through a link, with its own rights. The text can hold keys, so the one beside it is the person's alone, and never stays. */
function replace(file: string, text: string): void {
  const target = existsSync(file) ? realpathSync(file) : file
  const beside = `${target}.grimoire-allow`
  try {
    rmSync(beside, { force: true })
    writeFileSync(beside, text, { mode: 0o600, flag: 'wx' })
    if (existsSync(target)) chmodSync(beside, statSync(target).mode & 0o777)
    renameSync(beside, target)
  } finally {
    rmSync(beside, { force: true })
  }
}

export type Terminal = {
  home: string
  /** Claude Code's settings folder. */
  config: string
  print: (line: string) => void
  /** Asks the person, where there is one. */
  ask?: (question: string) => Promise<string>
}

/** Runs the command, and answers its exit code. */
export async function runAllow(words: readonly string[], { home, config, print, ask }: Terminal): Promise<number> {
  const refuse = (why: keyof typeof SAYS) => (print(SAYS[why]), 1)
  const [act = 'show', ...more] = words
  if (!['show', 'add', 'remove'].includes(act) || more.length > 0) return refuse('usage')
  if (!existsSync(config)) return refuse('none')

  const file = join(config, 'settings.json')
  const found = readRules(file)
  const has = (rule: string) => found?.allow.includes(rule) ?? false
  const listed = act === 'remove' ? RULES.filter(has) : RULES
  const changes = act === 'remove' ? listed : listed.filter(rule => !has(rule))

  print(`Claude Code: permissions.allow in ${file.startsWith(home + sep) ? `~${file.slice(home.length)}` : file}\n`)
  if (act !== 'remove') print(`${WARNING}\n`)
  for (const rule of listed) print(`${act === 'remove' ? '- ' : has(rule) ? '  ' : '+ '}${rule}: ${endsOf(rule)}`)
  if (!found) return refuse('shape')
  if (found.allow.some(rule => typeof rule === 'string' && [CHAT, MEMBER].some(start => rule.startsWith(start)) && !RULES.includes(rule))) print("\nA rule of your own names Brigade's tools too. This command leaves it as it is.")
  if (changes.length === 0) return print(act === 'remove' ? '\nNone of these rules is there.' : '\nAll of these rules are there.'), 0
  if (act === 'show') return print(`\n+ marks a rule that is not there. "add" writes them, and "remove" takes all of them out, also one that you added by hand.`), 0

  if (!ask) return refuse('terminal')
  const answer = await ask(`\n${act === 'add' ? 'Add' : 'Take out'} these ${changes.length} rules?${act === 'add' ? ' What they let happen is at the top.' : ''} Type yes: `)
  if (answer.trim() !== 'yes') return print('Nothing was changed.'), 0
  if (readRules(file)?.text !== found.text) return refuse('changed')
  const allow = act === 'add' ? [...found.allow, ...changes] : found.allow.filter(rule => !changes.includes(rule as string))
  try {
    replace(file, `${JSON.stringify({ ...found.settings, permissions: { ...found.permissions, allow } }, null, 2)}\n`)
  } catch {
    return refuse('failed')
  }
  print('Done.')
  return 0
}
