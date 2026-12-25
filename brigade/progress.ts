// What a progress line says while the session works (GRIM-317, incantation C20): the one filter on a description that
// may be spoken, the words for tools, the shapes of a line, and the rule against saying the same thing twice. The mod
// (voice-relay.ts) and the voice server (voice/voice.ts) both use it. It imports nothing and keeps nothing: the caller
// holds the memory. Every sentence here is fixed but for the step's words, and those come from a description that
// passed the filter, from a fixed list, or from a tool's name. Erasable syntax only, so Node can load it.

/** A call of this turn, as far as a progress line needs it. Times are clock ms. */
export type Call = { tool: string | undefined; description: unknown; startedAt: number; endedAt?: number }

/** What is going on, for one line. `words` begins with an "-ing" form; `plain` is what is said with other people in the room. */
export type Step = { kind: 'running' | 'done' | 'question'; words?: string; plain?: string; since?: number }

/** What was spoken last. `openings` are those of the last line's two versions: the next line begins with neither. */
export type Memory = { key: string | undefined; firstAt: number; lastAt: number; times: number; lines: number; openings: string[] }

export type Line = { text: string; plain: string }

/** A call that ended this long ago is no longer news. */
export const DONE_FRESH_MS = 20_000
/** The same step again: first after this, and then after each AGAIN_MS. */
export const FIRST_AGAIN_MS = 60_000
export const AGAIN_MS = 120_000

/**
 * A step's description as it may be spoken, or undefined: 3 to 80 characters of plain words, with no
 * path, digit, flag or code, and no capitalised name after the first word but for up to five capitals.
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

/** The verbs that may begin a description, each with its "-ing" form. One that is not here is never guessed. */
export const VERBS: ReadonlyMap<string, string> = new Map(
  `add adding, apply applying, build building, check checking, clean cleaning, commit committing, compare comparing,
  confirm confirming, correct correcting, create creating, delete deleting, draft drafting, drop dropping, edit editing,
  extract extracting, fetch fetching, find finding, finish finishing, fix fixing, get getting, inspect inspecting,
  install installing, keep keeping, list listing, load loading, locate locating, look looking, make making, mark marking,
  measure measuring, merge merging, move moving, open opening, post posting, prepare preparing, print printing,
  probe probing, push pushing, read reading, rebase rebasing, rebuild rebuilding, recheck rechecking, record recording,
  refresh refreshing, remove removing, rename renaming, replace replacing, rerun rerunning, resolve resolving,
  restore restoring, retry retrying, review reviewing, rewrite rewriting, run running, save saving, scan scanning,
  search searching, see seeing, send sending, set setting, show showing, start starting, stop stopping,
  summarize summarizing, survey surveying, test testing, trace tracing, trim trimming, try trying, update updating,
  upload uploading, verify verifying, wait waiting, watch watching, write writing`
    .split(',')
    .map(pair => pair.trim().split(' ') as [string, string]),
)
const DOING: ReadonlySet<string> = new Set(VERBS.values())

/**
 * A description as "reading the issue", or undefined when the filter stops it or its first word is no known verb.
 * A verb already in its "-ing" form stays. A second act ("and run the tests") is left out, since only the first word
 * is turned.
 */
export function doingWords(said: unknown): string | undefined {
  const [first = '', ...rest] = stepWords(said)?.split(' ') ?? []
  const doing = DOING.has(first) ? first : VERBS.get(first)
  if (doing === undefined) return undefined
  const isVerb = (word: string | undefined) => word !== undefined && (VERBS.has(word) || DOING.has(word))
  const next = rest.findIndex((word, i) => (/^(?:and|then)$/.test(word) || word.endsWith(',')) && isVerb(rest[i + 1] === 'then' || rest[i + 1] === 'and' ? rest[i + 2] : rest[i + 1]))
  const kept = next < 0 ? rest : rest.slice(0, rest[next]!.endsWith(',') ? next + 1 : next)
  // Cut with no object left ("Find and fix the bug"), or one that reads as a verb ("Compare build, test and lint results").
  if (next >= 0 && (kept.length === 0 || isVerb(kept.at(-1)!.replace(/,$/, '')))) return undefined
  return [doing, ...kept].join(' ').replace(/,$/, '')
}

const each = (names: string, words: string): [string, string][] => names.split(' ').map(name => [name, words])

/** grimoire's own tools, by the last part of their names. */
export const OWN_TOOLS: ReadonlyMap<string, string> = new Map([
  ...each('send', 'messaging another session'),
  ...each('read status read_context', 'checking on the other sessions'),
  ...each('wait', 'waiting for another session'),
  ...each('start start_background_session', 'starting another session'),
  ...each('stop stop_background_session', 'stopping another session'),
  ...each('set_roster', 'updating the board'),
  ...each('log_decision', 'noting a decision'),
  ...each('read_autonomy', 'checking what I may decide'),
  ...each('code_diagnostics', 'checking the code for errors'),
  ...each('code_references code_find code_symbol', 'looking through the code'),
  ...each('code_fix code_move code_rename', 'changing the code'),
])
const OWN_SERVERS: ReadonlySet<string> = new Set(['brigade', 'grimoire', 'plugin_grimoire_brigade'])

/** The app's own tools. */
export const APP_TOOLS: ReadonlyMap<string, string> = new Map([
  ...each('Bash PowerShell', 'running a command'),
  ...each('Agent', 'handing work to a helper'),
  ...each('Edit Write NotebookEdit', 'changing a file'),
  ...each('Read Grep Glob', 'reading some files'),
  ...each('WebFetch WebSearch', 'looking something up'),
  ...each('Skill', 'reading my instructions'),
  ...each('ToolSearch', 'finding the right tool'),
])

// Any other server's tool, by its name alone. Its words are said to the room and to a call's far side, and never with
// other people in the room. This list stands on its own: with `namedWords` and its one use gone, such a tool has no words.
const NAMED: ReadonlyMap<string, string> = new Map([
  ...each('get read fetch view', 'reading the'),
  ...each('list search find query', 'looking through the'),
  ...each('save update edit', 'updating the'),
  ...each('create add', 'adding the'),
  ...each('delete remove', 'removing the'),
])
/** `save_comment` as "updating the comment": a known verb and one to three small-letter words, else undefined. */
function namedWords(name: string): string | undefined {
  const [, verb = '', what = ''] = /^([a-z]+)((?:_[a-z]+){1,3})$/.exec(name) ?? []
  if (/^_(?:my|me|or|and)(?:_|$)/.test(what)) return undefined // no thing's name: "updating the my profile"
  const doing = NAMED.get(verb)
  return doing && stepWords(`${doing}${what.replaceAll('_', ' ')}`)
}

/** A tool's words, and those for a room with other people in it: only the two fixed lists give any of the second. */
export function toolWords(tool: string | undefined): { words?: string; plain?: string } {
  const [, server = '', name = ''] = /^mcp__(.+)__(.+)$/.exec(tool ?? '') ?? []
  const fixed = server === '' ? APP_TOOLS.get(tool ?? '') : OWN_SERVERS.has(server) ? OWN_TOOLS.get(name) : undefined
  if (fixed !== undefined) return { words: fixed, plain: fixed }
  const words = server === '' || OWN_SERVERS.has(server) ? undefined : namedWords(name)
  return words === undefined ? {} : { words }
}

const DESCRIBED: ReadonlySet<string | undefined> = new Set(['Bash', 'PowerShell', 'Agent'])
const THINKING = 'working out the next step'

/** What to say of a turn's calls, oldest first: the first of S2's five cases that fits. A refused or failed call is not in `calls`. */
export function stepOf(calls: readonly Call[], now: number, mayAsk: boolean): Step {
  if (mayAsk) return { kind: 'question' }
  const newest = calls.toReversed()
  const running = newest.filter(call => call.endedAt === undefined)
  const done = newest.filter(call => call.endedAt !== undefined && now - call.endedAt <= DONE_FRESH_MS).sort((a, b) => b.endedAt! - a.endedAt!)
  const own = (call: Call) => (DESCRIBED.has(call.tool) ? doingWords(call.description) : undefined)
  for (const [kind, some] of [['running', running], ['done', done]] as const) {
    const call = some.find(call => own(call) !== undefined)
    if (call) return { kind, words: own(call)!, since: call.startedAt }
  }
  if (running[0]) return { kind: 'running', ...toolWords(running[0].tool), since: running[0].startedAt }
  const last = done.find(call => toolWords(call.tool).words !== undefined)
  if (last) return { kind: 'done', ...toolWords(last.tool), since: last.startedAt }
  return { kind: 'running', words: THINKING, plain: THINKING }
}

// The shapes of a line (decision 1064). `{w}` is the step's words, `{W}` the same with a capital, `{d}` how long. Each
// list has three openings or more, so one is always left that the last line did not begin with.
export const SHAPES = {
  running: ["I'm {w}.", '{W} now.', 'Just {w}.', "Right now I'm {w}."],
  done: ['I just finished {w}.', 'Done {w}.', "I've finished {w}.", 'Finished {w}.'],
  again: ['Still {w}.', "I'm still {w}.", 'Not done {w} yet.'],
  more: ['Still {w}.', "I'm still {w}.", 'Another round of {w}.'], // the same step again, and the last call of it is over
  long: ['Still {w}, {d} now.', "I'm still {w}, {d} now.", "It's been {d} of {w}."],
  wordless: ["I'm still working on it.", 'Still working on it.', "It's still going."],
  wordlessLong: ["I'm still working on it, {d} now.", 'Still working on it, {d} now.', "It's been {d}, and it's still going."],
  question: ['There may be a question on your screen.', 'You may have a question on your screen.', 'Please check your screen for a question.'],
} as const
export const openingOf = (shape: string): string => shape.split(' ')[0]!

// In words, since no line holds a digit.
const MINUTES: [number, string][] = [
  [1, 'a minute'], [2, 'two minutes'], [3, 'three minutes'], [4, 'four minutes'], [5, 'five minutes'], [6, 'six minutes'],
  [7, 'seven minutes'], [8, 'eight minutes'], [9, 'nine minutes'], [10, 'ten minutes'], [15, 'fifteen minutes'],
  [20, 'twenty minutes'], [30, 'half an hour'], [45, 'three quarters of an hour'], [60, 'an hour'],
]
/** "about three minutes". */
export function longWords(ms: number): string {
  const minutes = ms / 60_000
  if (minutes >= 75) return 'more than an hour'
  return `about ${MINUTES.reduce((best, one) => (Math.abs(one[0] - minutes) < Math.abs(best[0] - minutes) ? one : best))[1]}`
}

export const NOTHING_SAID: Memory = { key: undefined, firstAt: 0, lastAt: 0, times: 0, lines: 0, openings: [] }
/** New work: its first step is news, whatever was said before. The next line still takes another shape. */
export const forgetStep = (memory: Memory): Memory => ({ ...memory, key: undefined })

/**
 * The next line, and the memory to keep once it was spoken, or undefined when there is nothing new to say (S5). Two steps
 * are the same when their words are, running or done.
 */
export function nextLine(memory: Memory, step: Step, now: number): { line: Line; memory: Memory } | undefined {
  const key = step.kind === 'question' ? '?' : (step.words ?? '')
  const isSame = key === memory.key
  if (isSame && now - memory.lastAt < (memory.times === 1 ? FIRST_AGAIN_MS : AGAIN_MS)) return undefined
  // Only when one call ran all the time since the step was first spoken.
  const long = isSame && step.kind === 'running' && step.since !== undefined && step.since <= memory.firstAt ? longWords(now - step.since) : undefined
  const openings: string[] = []
  const made = (words: string | undefined): string => {
    const shapes = SHAPES[
      step.kind === 'question' ? 'question'
      : words === undefined ? (long ? 'wordlessLong' : 'wordless')
      : isSame ? (long ? 'long' : step.kind === 'done' ? 'more' : 'again')
      : step.kind
    ]
    const at = memory.lines % shapes.length
    const shape = [...shapes.slice(at), ...shapes.slice(0, at)].find(one => !memory.openings.includes(openingOf(one))) ?? shapes[at]!
    openings.push(openingOf(shape))
    const w = words ?? ''
    return shape.replace('{w}', () => w).replace('{W}', () => w.charAt(0).toUpperCase() + w.slice(1)).replace('{d}', () => long ?? '')
  }
  const line = { text: made(step.words), plain: made(step.plain) }
  return { line, memory: { key, firstAt: isSame ? memory.firstAt : now, lastAt: now, times: isSame ? memory.times + 1 : 1, lines: memory.lines + 1, openings } }
}
