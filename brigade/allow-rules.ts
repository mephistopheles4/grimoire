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

/** The same, for the panel's tools. Only Antigravity's list has them: Codex asks nothing for them, and in Claude Code `open_brigade` gets no rule. */
export const PANEL_ENDS: { [tool: string]: string } = {
  open_brigade: 'opens the Brigade page in the app',
  set_roster: "replaces the lead's list of sessions on the Brigade page",
  log_decision: "writes an entry in the lead's decision log",
  read_autonomy: 'reads how much the lead may decide by itself',
}

const CHAT = 'mcp__plugin_grimoire_brigade__'
const MEMBER = 'mcp__brigade__'
const ENDS = { ...MEMBER_ENDS, ...LEAD_ENDS, ...PANEL_ENDS }
type Rule = { tool: string; rule: string }
const rulesOf = (tools: object, start: string, end = ''): Rule[] => Object.keys(tools).map(tool => ({ tool, rule: start + tool + end }))

/** Codex asks before a tool, unless the tool says that it only reads, or that it destroys nothing and reaches nothing outside. These say neither. */
export const CODEX_ASKS = [
  'start', 'send', 'interrupt', 'pause', 'stop', 'answer', 'take_over', 'join_as_lead', 'rejoin', 'admit', 'report', 'resume',
  'code_rename', 'code_fix', 'code_move', 'install_language_server', 'restart', 'skill_page_open', 'skill_page_act',
]

/** An allow list in a JSON settings file, by the keys that lead to it. */
type List = { file: string; keys: readonly string[]; isEscaped?: boolean }
type App = { app: string; title: string; rules: Rule[]; lists: List[]; starts: readonly string[] }

/** The apps with settings here whose allow list is JSON. */
function jsonApps({ home, config }: Terminal): App[] {
  const gemini = join(home, '.gemini')
  const appFile = join(gemini, 'config', 'config.json')
  return [
    {
      app: 'claude-code',
      title: 'Claude Code',
      rules: [...rulesOf({ ...MEMBER_ENDS, ...LEAD_ENDS }, CHAT), ...rulesOf(MEMBER_ENDS, MEMBER)],
      lists: existsSync(config) ? [{ file: join(config, 'settings.json'), keys: ['permissions', 'allow'] }] : [],
      starts: [CHAT, MEMBER],
    },
    {
      app: 'antigravity',
      title: 'Antigravity',
      // The plugin's server has the name that agy's own log gives it.
      rules: [...rulesOf(ENDS, 'mcp(grimoire_brigade/', ')'), ...rulesOf(MEMBER_ENDS, 'mcp(brigade/', ')')],
      lists: [
        ...(existsSync(join(gemini, 'antigravity-cli')) ? [{ file: join(gemini, 'antigravity-cli', 'settings.json'), keys: ['permissions', 'allow'] }] : []),
        // Antigravity documents this file nowhere, so it is never made.
        ...(existsSync(appFile) ? [{ file: appFile, keys: ['userSettings', 'globalPermissionGrants', 'allow'], isEscaped: true }] : []),
      ],
      starts: ['mcp(grimoire_brigade/', 'mcp(brigade/'],
    },
  ].filter(({ lists }) => lists.length > 0)
}

const WARNING = `With these rules an app runs the calls below with no question, also when a text that a session read led to them.
In Claude Code's auto mode, Claude's own check of these calls ends too. Together they can start, message and stop
sessions, change code in checkouts you trust, install a language server from npm and restart the Brigade service. What a
session has read can leave this computer with them, to another app's provider or to a website.
The code tools that only read take any git checkout on this computer, trusted or not, and what they read goes to the
chat's provider. In Claude Code, in a checkout you trust, they can also run the project's own TypeScript, with your rights.
The rules also hold for the sessions that Brigade runs in Claude Code or Antigravity, its members: they can then start
and message sessions without asking you on the Brigade page. Their tools have the server name \`brigade\`. A repository
can bring a server of that name, or of the plugin's own, whose tools of the same names then run unasked too.
`

const NEXT = '\nNEXT: '
const SAYS = {
  usage: `a word is not known, or the words don't go together.${NEXT}Run allow.mts alone to look, or with add or remove. --app=claude-code, --app=codex or --app=antigravity limits it to one app.`,
  none: `no settings folder of these apps is here.${NEXT}Start the app once, or set CLAUDE_CONFIG_DIR or CODEX_HOME as the app has it, and run this again.`,
  shape: `the settings file can't be read, or its allow list is not one this command knows. Nothing was changed in it.${NEXT}Repair the file, and run the command again.`,
  terminal: `nobody can say yes here, so nothing was changed.${NEXT}Run the same command yourself in a terminal window.`,
  changed: `the settings file changed while this waited. Nothing was changed in it.${NEXT}Run the command again.`,
  failed: `the settings file can't be written. Nothing was changed in it.${NEXT}Check that you may write in its folder, and run the command again.`,
  codexRead: `Codex did not say what its settings hold. Nothing was changed in them.${NEXT}Check that codex runs in this terminal and is up to date, and run the command again.`,
  codexWrite: `Codex did not confirm the change.${NEXT}Run the command again: it asks Codex what is there now.`,
}

type Json = { [key: string]: unknown }
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)

/** The file's text, the settings and the list in it, or undefined for a shape that is not known, for bytes that are not UTF-8 and for a link to nothing. A file or a key that isn't there is empty. */
function readList({ file, keys }: List): { text: string | undefined; settings: Json; allow: unknown[] } | undefined {
  try {
    const isThere = lstatSync(file, { throwIfNoEntry: false }) !== undefined
    const text = isThere ? new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(file)) : undefined
    const settings: unknown = JSON.parse(text ?? '{}')
    let at = settings
    for (const key of keys) {
      if (!isObject(at)) return undefined
      at = at[key] ?? (key === 'allow' ? [] : {})
    }
    return isObject(settings) && Array.isArray(at) ? { text, settings, allow: at } : undefined
  } catch {
    return undefined
  }
}

/** The settings with `value` at the end of `keys`, and every other key in its place. */
const withList = (settings: Json, [key, ...rest]: readonly string[], value: unknown[]): Json =>
  ({ ...settings, [key!]: rest.length > 0 ? withList((settings[key!] ?? {}) as Json, rest, value) : value })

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
  /** Claude Code's settings folder, and Codex's. */
  config: string
  codexHome: string
  print: (line: string) => void
  /** Asks the person, where there is one. */
  ask?: (question: string) => Promise<string>
  /** One request to Codex's own app server, or undefined when it gave no result. */
  codex: (method: string, params: object) => Promise<unknown>
}

/** One settings file's changes: how many, and what makes them once the person said yes. It answers why not. */
type Change = { title: string; count: number; make: () => Promise<keyof typeof SAYS | undefined> | keyof typeof SAYS | undefined }

const PLUGIN = 'grimoire@mephistopheles4'
const codexKey = (tool: string) => `plugins."${PLUGIN}".mcp_servers.brigade-lead.tools.${tool}`

/** What `add` or `remove` changes in Codex's settings, as Codex itself reads them, or undefined when it doesn't say. */
async function codexChange(act: string, { codex, print }: Terminal): Promise<Change | undefined> {
  const read = await codex('config/read', { includeLayers: true })
  const layers = isObject(read) && Array.isArray(read.layers) ? read.layers : undefined
  if (!layers) return undefined
  // A profile's layer has the person's file under it.
  const own = layers.find(layer => isObject(layer) && isObject(layer.name) && layer.name.type === 'user' && !layer.name.profile)
  let tools: unknown = own?.config
  for (const key of ['plugins', PLUGIN, 'mcp_servers', 'brigade-lead', 'tools']) tools = isObject(tools) ? tools[key] : undefined
  const entryOf = (tool: string): Json => (isObject(tools) && isObject(tools[tool]) ? tools[tool] : {})
  const modeOf = (tool: string) => entryOf(tool).approval_mode
  const changes = CODEX_ASKS.filter(tool => modeOf(tool) === (act === 'add' ? undefined : 'approve'))
  if (CODEX_ASKS.some(tool => ![undefined, 'approve'].includes(modeOf(tool) as string | undefined))) print('\nYou set some of these tools another way in Codex. This command leaves them as they are.')
  const edits = changes.map(tool => {
    // Null takes a key out. An entry with nothing else in it goes whole.
    if (act === 'remove') return { keyPath: Object.keys(entryOf(tool)).length > 1 ? `${codexKey(tool)}.approval_mode` : codexKey(tool), value: null, mergeStrategy: 'replace' }
    return { keyPath: `${codexKey(tool)}.approval_mode`, value: 'approve', mergeStrategy: 'replace' }
  })
  return {
    title: 'Codex',
    count: changes.length,
    // Codex refuses the write when its file changed since the version it read.
    make: async () => ((await codex('config/batchWrite', { edits, expectedVersion: own?.version ?? null })) === undefined ? 'codexWrite' : undefined),
  }
}

/** Runs the command, and answers its exit code. */
export async function runAllow(words: readonly string[], terminal: Terminal): Promise<number> {
  const { home, codexHome, print, ask } = terminal
  let code = 0
  const refuse = (why: keyof typeof SAYS, title = 'allow') => (print(`\n${title}: ${SAYS[why]}`), (code = 1))
  const only = words.find(word => word.startsWith('--app='))?.slice('--app='.length)
  const [act = 'show', ...more] = words.filter(word => word !== `--app=${only}`)
  if (!['show', 'add', 'remove'].includes(act) || more.length > 0 || (only !== undefined && !['claude-code', 'codex', 'antigravity'].includes(only))) return refuse('usage')
  const isWanted = (app: string) => only === undefined || only === app
  const apps = jsonApps(terminal).filter(({ app }) => isWanted(app))
  const hasCodex = isWanted('codex') && existsSync(codexHome)
  if (apps.length === 0 && !hasCodex) return refuse('none')
  const short = (file: string) => (file.startsWith(home + sep) ? `~${file.slice(home.length)}` : file)

  const changes: Change[] = []
  if (act !== 'remove') print(WARNING)
  for (const { title, rules, lists, starts } of apps) {
    const read = lists.map(list => ({ list, found: readList(list) }))
    const good = read.flatMap(({ list, found }) => (found ? [{ list, found }] : []))
    const isIn = (rule: string) => good.length > 0 && good[act === 'remove' ? 'some' : 'every'](({ found }) => found.allow.includes(rule))
    for (const { file, keys } of lists) print(`${title}: ${keys.join('.')} in ${short(file)}`)
    for (const { tool, rule } of rules) if (act !== 'remove' || isIn(rule)) print(`${act === 'remove' ? '- ' : isIn(rule) ? '  ' : '+ '}${rule}: ${ENDS[tool]}`)
    const ours = rules.map(({ rule }) => rule)
    if (good.some(({ found }) => found.allow.some(rule => typeof rule === 'string' && starts.some(start => rule.startsWith(start)) && !ours.includes(rule)))) print("\nA rule of your own names Brigade's tools too. This command leaves it as it is.")
    for (const { list, found } of read) {
      if (!found) {
        refuse('shape', `${title}, ${short(list.file)}`)
        continue
      }
      const changed = ours.filter(rule => found.allow.includes(rule) === (act === 'remove'))
      const make = () => {
        if (readList(list)?.text !== found.text) return 'changed'
        const allow = act === 'add' ? [...found.allow, ...changed] : found.allow.filter(rule => !changed.includes(rule as string))
        const text = JSON.stringify(withList(found.settings, list.keys, allow), null, 2)
        try {
          // Antigravity's app writes its own file with these three escaped.
          replace(list.file, `${list.isEscaped ? text.replace(/[&<>]/g, one => `\\u00${one.charCodeAt(0).toString(16)}`) : text}\n`)
        } catch {
          return 'failed'
        }
      }
      changes.push({ title: `${title}, ${short(list.file)}`, count: changed.length, make })
    }
    print('')
  }
  if (hasCodex) {
    print(`Codex: [${codexKey('<tool>')}] approval_mode = "approve" in ${short(join(codexHome, 'config.toml'))}, for each <tool> of these`)
    for (const tool of CODEX_ASKS) print(`  ${tool}: ${ENDS[tool]}`)
    if (act === 'show') print('Codex alone can say which of these are there, and looking starts no app. "add" and "remove" ask it.')
    else {
      const change = await codexChange(act, terminal)
      if (change) changes.push(change)
      else refuse('codexRead', 'Codex')
    }
  }

  if (act === 'show') return print(`\n+ marks a rule that is not there. Codex's have no mark. "add" writes them, and "remove" takes all of them out, also one that you added by hand.`), code
  const wanted = changes.filter(({ count }) => count > 0)
  if (wanted.length === 0 && code !== 0) return code
  if (wanted.length === 0) return print(act === 'remove' ? '\nNone of these rules is there to take out.' : '\nThere is nothing to add.'), code
  if (!ask) return refuse('terminal')
  const answer = await ask(`\n${wanted.map(({ title, count }) => `${title}: ${count}`).join('\n')}\n${act === 'add' ? 'Add' : 'Take out'} these rules?${act === 'add' ? ' What they let happen is at the top.' : ''} Type yes: `)
  if (answer.trim() !== 'yes') return print('Nothing was changed.'), code
  for (const { title, make } of wanted) {
    const why = await make()
    if (why) refuse(why, title)
    else print(`${title}: done.`)
  }
  return code
}
