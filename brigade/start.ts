import {
  foldsCase, oneLine, pathKey, REPO,
  type StatAnswer,
// @ts-ignore TS5097: Node needs the extension.
} from './roster.ts'

// The background start tool's rules (issue 543, spec rev 4), as plain
// TypeScript with no engine import, so tests/brigade-start.test.mjs runs them
// directly, as stop.ts's are run. Nothing here reads a file, runs a process or
// keeps a value: every answer from the machine (a stat, a git run, a PATH
// lookup, a clock) is passed in, and every result is a value. The mod's guards,
// queue, runs and command are a later ticket and call these.

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

type Checked<T> = { value: T } | { why: string }

/** The two kinds of path the rules tell apart: Windows' (a drive letter, one
 *  backslash separator, case ignored) and every other. */
export type Platform = 'win32' | 'posix'

// --- the fixed words ---------------------------------------------------------------

/** The three reasons a folder is refused, in fixed words with no path (issue 579, S3.5). */
export const NOT_SPELLED = 'folder: not a plain absolute local path'
export const NOT_MAIN = 'folder: not a main checkout of this repository'
export const NOT_READ = 'folder: the checkout could not be read'
export const NOT_THIS_REPO = 'folder: its origin names another repository'

export const ORIGIN_TIMEOUT_MS = 15000
export const FETCH_TIMEOUT_MS = 30000
/** The fetch's two variables stop git's terminal prompt and Git Credential Manager's window, so a fetch that
 *  needs one fails. They are not trust checks (ADR 0043). */
export const FETCH_INIT = { env: { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }, timeoutMs: FETCH_TIMEOUT_MS }

/** What the lead still reads after a compaction (issue 543 S2.0, amended by issue 578 S3.4). */
export const DESCRIPTION =
  'Starts a Claude Code member from a Claude Code session, through the Brigade service. Use it there in place of the service\'s start. Needs name, repository (owner/name on GitHub, or host/path such as gitlab.com/group/name on any other git host) and folder (a main checkout of the repository; the service checks the folder, and refuses one the owner has not trusted). Give model and effort, or when a configuration is installed with a tier table give stage (plan or build) and tier so the service resolves model and effort from it. Give issue when the work has one: a tracker key such as PROJ-123, a number such as 543 or #543, or a link (same-repo peers see each other\'s issue in status); leave it out when there is none. There is no lead input: the member\'s lead is this session, by its Brigade id. It starts one session on Remote Control with a fixed one-line prompt (telling it the work, its lead, to treat the project\'s tracker as durable shared state, to check status for same-repo teammates, and to cap direct peer exchanges at 2 round-trips before escalating), with an optional note, takes no permission mode, and prints nothing from the run. After a start, a repository with one lockfile gets its packages installed in locked mode. Before the start it fetches origin in the folder, and its answer says whether it fetched and names the commit the member starts from. It writes no card: call set_roster after it. It works with the Brigade pane open or closed. A refusal names the rule that failed. A note is one sentence of at most 200 characters, ending in a full stop, with no colon and no path, address, id (one commit aside) or session name; the member reads it as your words, not the owner\'s.'

export const NAME_REASONS = {
  card: 'name: a roster card already has this name',
  session: 'name: a live session already has this name',
  attempted: 'name: already started or tried since the pane loaded',
  worktree: 'name: a worktree folder with this name exists',
  branch: 'name: a branch with this name exists',
  incomplete: 'name: the session files could not be read whole',
}

// --- the inputs (S2.1), the note (issue 578), the issue and the lead (brigade-service C75) ----------------

/** The starting lead, as its Brigade record has it (brigade-panel C47): its id, and its name when it has one. */
export type Lead = { id: string; name?: string }
export const STAGES = ['plan', 'build'] as const
export type Stage = (typeof STAGES)[number]
export const TIER = /^[A-Za-z][A-Za-z0-9 -]{0,31}$/

/** The checked inputs. `lead` is no input: the service adds the starting lead from its own records (brigade-panel C47). */
export type Inputs = { name: string; repository: string; issue?: string; model: string; effort: string; folder: string; note?: string; lead?: Lead }
/** The checked start request before the service resolves optional model/effort from stage and tier (GRIM-448). */
export type StartRequest = Omit<Inputs, 'model' | 'effort'> & { model?: string; effort?: string; stage?: Stage; tier?: string }
const KEYS = ['name', 'repository', 'folder']
const OPTIONAL = ['issue', 'note', 'model', 'effort', 'stage', 'tier']
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']

export const STAGE_REASONS = {
  stage: 'stage: plan or build',
  tier: 'tier: 1 to 32 letters, digits, spaces or -, starting with a letter',
  pair: 'stage: give stage and tier together',
} as const
const MAX_FOLDER = 1000
const MAX_NOTE = 200
/** The member's first prompt is one line of at most this many characters. */
const MAX_PROMPT = 1600

/** The note's refusals, in fixed words that never quote it (issue 578, S3.1 and S3.2). */
export const NOTE_REASONS = {
  type: 'note: not text',
  empty: 'note: empty; leave it out',
  keys: 'input: exactly name, repository and folder, and optionally model, effort, stage, tier, issue and note',
  length: 'note: at most 200 characters',
  ascii: 'note: one line of plain ASCII, so no line break, tab, accent, long dash or curly quote',
  end: 'note: has to end in a full stop',
  chars: "note: one sentence, so no full stop before its end, and only letters, digits, spaces and , ; ( ) - '",
  quote: "note: ' only right after a letter, as in don't",
  blank: 'note: holds no letter or digit',
  spaces: 'note: single spaces only, and none at the start or before the full stop',
  ids: 'note: no id, other than one commit after the word commit',
  names: 'note: names a session or a card',
}

/** Rules 1 to 4 of issue 578 S3.2, pure and in order; the first that fails answers. Explicit ASCII classes only. */
function noteRules(note: string): string | undefined {
  // 1. Length: one line of printable ASCII (a space is the lowest), so no control character and nothing outside ASCII.
  if (note.length > MAX_NOTE) return NOTE_REASONS.length
  if (!/^[\x20-\x7E]+$/.test(note)) return NOTE_REASONS.ascii
  // 2. Characters: one sentence that ends in its only full stop.
  const body = note.slice(0, -1)
  if (!note.endsWith('.')) return NOTE_REASONS.end
  if (!/^[A-Za-z0-9 ,;()'-]*$/.test(body)) return NOTE_REASONS.chars
  if (/(?<![A-Za-z])'/.test(body)) return NOTE_REASONS.quote
  if (!/[A-Za-z0-9]/.test(body)) return NOTE_REASONS.blank
  if (body.startsWith(' ') || body.endsWith(' ') || body.includes('  ')) return NOTE_REASONS.spaces
  // 3. Ids: one commit straight after the word commit, and no other long hex or digit run.
  let commitSeen = false
  let previous: { text: string; end: number } | undefined
  for (const m of note.matchAll(/[A-Za-z0-9'-]+/g)) {
    const token = m[0]
    const afterCommit = previous !== undefined && previous.text.toLowerCase() === 'commit' && m.index === previous.end + 1 && note[previous.end] === ' '
    previous = { text: token, end: m.index + token.length }
    if (!commitSeen && afterCommit && /^[0-9A-Fa-f]{7,40}$/.test(token)) {
      commitSeen = true
      continue
    }
    if (/[0-9A-Fa-f]{7}/.test(token) || /[0-9]{6}/.test(token)) return NOTE_REASONS.ids
  }
  return undefined
}

/** Lower case, with every run of other characters as one space (issue 578 S3.2, rule 5). */
const normalised = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** Rule 5: the note holds, as a whole run of words, no live session's name and no card's title.
 *  `names` are those names and titles; `own` are the two the fixed line already holds: the new
 *  member's and the lead's. A name is exempt only when it is one of those exactly, in lower case:
 *  a live `grimoire-601` is never exempt for a new member called `grimoire_601`. It needs the
 *  roster, so the service runs it with the names of its live members, and for the mod's start with the
 *  cards' titles and the sessions' names that the mod sends as well. */
export function noteNames(note: string, names: readonly string[], own: readonly string[]): Checked<true> {
  const skip = new Set(own.map(n => n.trim().toLowerCase()))
  const text = ` ${normalised(note)} `
  for (const n of names) {
    const norm = normalised(n)
    if (norm === '' || skip.has(n.trim().toLowerCase())) continue
    if (text.includes(` ${norm} `)) return { why: NOTE_REASONS.names }
  }
  return { value: true }
}

/** What the caller knows of the names in use when it starts a member (brigade-service C12). */
export type Known = {
  /** The roster's card titles. */
  titles: readonly string[]
  /** The live sessions' names. */
  sessionNames: readonly string[]
  /** Names already tried, lower case. */
  tried: readonly string[]
  /** Whether every session file was read. */
  isComplete: boolean
}

/** A name that no card, live session or earlier try holds. A worktree folder or a branch is the service's own check. */
export function nameKnown(name: string, known: Known): Checked<true> {
  const lower = name.toLowerCase()
  const same = (title: string) => oneLine(title, 80).toLowerCase() === lower
  if (!known.isComplete) return { why: NAME_REASONS.incomplete }
  if (known.titles.some(same)) return { why: NAME_REASONS.card }
  if (known.sessionNames.some(same)) return { why: NAME_REASONS.session }
  if (known.tried.includes(lower)) return { why: NAME_REASONS.attempted }
  return { value: true }
}

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
export const MODEL = /^[A-Za-z][A-Za-z0-9._-]{0,63}$/

/** A tracker's key, such as PROJ-123 (Jira, Linear, YouTrack and the like), or an issue number with or without `#`
 *  (GitHub, GitLab, Gitea and the like), whole (brigade-service C75). */
const ISSUE_KEY = /^[A-Za-z][A-Za-z0-9_]{0,19}-[1-9][0-9]{0,8}$/
const ISSUE_NUMBER = /^#?[1-9][0-9]{0,8}$/
/** A link: http or https, a host of labels, an optional port, then only the characters an address holds unescaped,
 *  less quotes, parentheses and angle brackets, so the link cannot close a quote or a bracket around it. */
const ISSUE_LINK = /^https?:\/\/[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*(?::[0-9]{1,5})?(?:[/?#][A-Za-z0-9\-._~:/?#[\]@!$&*+,;=%]*)?$/
const MAX_LINK = 300
/** The issue input's refusals, in fixed words that never quote it. */
export const ISSUE_REASONS = {
  empty: 'issue: empty; leave it out',
  shape: 'issue: a tracker key such as PROJ-123, a number such as 543 or #543, or an http or https link of at most 300 characters with no space or quote; leave it out for work with no issue',
}
export const isIssue = (v: string): boolean => ISSUE_KEY.test(v) || ISSUE_NUMBER.test(v) || (v.length <= MAX_LINK && ISSUE_LINK.test(v))

/** A lead's Brigade id: 32 lower-case hex digits (brigade-service C47). */
export const LEAD_ID = /^[0-9a-f]{32}$/

/** A host name of labels with an optional port, as `host/path` names it. */
const HOST = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+(?::[1-9][0-9]{0,4})?$/
/** One segment of a repository's path: `REPO`'s name set, so never `.` or `..`. */
const SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$/
const MAX_REPOSITORY = 200

/** Where a repository lives (brigade-service C75): `owner/name` is github.com's, as it always was; `host/path` is that host's,
 *  with two to ten path segments. Undefined for anything else. */
export function repositoryPlace(repository: string): { host: string; path: string } | undefined {
  if (REPO.test(repository)) return { host: 'github.com', path: repository }
  if (repository.length > MAX_REPOSITORY) return undefined
  const [host = '', ...path] = repository.split('/')
  if (!HOST.test(host) || path.length < 2 || path.length > 10 || !path.every(s => SEGMENT.test(s))) return undefined
  return { host, path: path.join('/') }
}

export const goodName = (v: string): boolean => NAME.test(v) && !v.includes('..') && !v.endsWith('.') && !v.endsWith('.lock')

function shape(raw: unknown): Checked<StartRequest> {
  if (!isRecord(raw)) return { why: 'input: not an object' }
  const keys = Object.keys(raw)
  const hasNote = keys.includes('note')
  const hasIssue = keys.includes('issue')
  const hasModel = keys.includes('model')
  const hasEffort = keys.includes('effort')
  const hasStage = keys.includes('stage')
  const hasTier = keys.includes('tier')
  // Issue 578 S3.1: the note's own two checks come first, then the key set.
  if (hasNote && typeof raw.note !== 'string') return { why: NOTE_REASONS.type }
  if (hasNote && raw.note === '') return { why: NOTE_REASONS.empty }
  if (!KEYS.every(k => keys.includes(k)) || !keys.every(k => KEYS.includes(k) || OPTIONAL.includes(k))) return { why: NOTE_REASONS.keys }
  const textKeys = [...KEYS, ...(hasIssue ? ['issue'] : []), ...(hasModel ? ['model'] : []), ...(hasEffort ? ['effort'] : []), ...(hasStage ? ['stage'] : []), ...(hasTier ? ['tier'] : [])]
  for (const k of textKeys) if (typeof raw[k] !== 'string') return { why: `${k}: not text` }
  const i = raw as StartRequest
  if (!goodName(i.name)) return { why: 'name: 1 to 64 letters, digits, . _ -, starting with a letter or digit, no .., not ending in . or .lock' }
  if (repositoryPlace(i.repository) === undefined) return { why: 'repository: owner/name on GitHub, or host/path such as gitlab.com/group/name' }
  if (hasIssue && i.issue === '') return { why: ISSUE_REASONS.empty }
  if (hasIssue && !isIssue(i.issue as string)) return { why: ISSUE_REASONS.shape }
  if (hasStage && !STAGES.includes(i.stage as Stage)) return { why: STAGE_REASONS.stage }
  if (hasTier && !TIER.test(i.tier as string)) return { why: STAGE_REASONS.tier }
  if (hasStage !== hasTier) return { why: STAGE_REASONS.pair }
  if (hasModel && !MODEL.test(i.model as string)) return { why: 'model: starts with a letter; 1 to 64 letters, digits, . _ -' }
  if (hasEffort && !EFFORTS.includes(i.effort as string)) return { why: `effort: one of ${EFFORTS.join(', ')}` }
  if (i.folder.length < 1 || i.folder.length > MAX_FOLDER) return { why: 'folder: 1 to 1000 characters' }
  const value: StartRequest = {
    name: i.name,
    repository: i.repository,
    ...(hasIssue ? { issue: i.issue } : {}),
    ...(hasModel ? { model: i.model } : {}),
    ...(hasEffort ? { effort: i.effort } : {}),
    ...(hasStage ? { stage: i.stage } : {}),
    ...(hasTier ? { tier: i.tier } : {}),
    folder: i.folder,
  }
  if (hasNote) {
    const why = noteRules(i.note as string)
    if (why !== undefined) return { why }
    value.note = i.note
  }
  return { value }
}

/** The tool's required fields and optional model, effort, stage, tier, issue and note: exactly those keys, every one a string, each by its own rule
 *  (the note by rules 1 to 3 of issue 578). None is rewritten; the first that fails refuses the call. The folder is
 *  only length-checked here; S4 owns its spelling. `lead` is the starting lead from the service's own records, never
 *  from the model or an app's title, or undefined where there is none: the value then holds no lead (brigade-panel C47).
 *  A lead that is not a record's shape throws: it can only come from the service's own code. */
export function checkInputs(raw: unknown, lead?: unknown): Checked<StartRequest> {
  const r = shape(raw)
  if ('why' in r || lead === undefined) return r
  if (!isLead(lead)) throw new Error('start: the lead is not a Brigade lead record')
  return { value: { ...r.value, lead: lead.name === undefined ? { id: lead.id } : { id: lead.id, name: lead.name } } }
}

/** A lead record's id and name, as lead-ids.ts keeps them. */
function isLead(v: unknown): v is Lead {
  if (!isRecord(v) || !Object.keys(v).every(k => k === 'id' || k === 'name')) return false
  return typeof v.id === 'string' && LEAD_ID.test(v.id) && (v.name === undefined || (typeof v.name === 'string' && goodName(v.name)))
}

function passed(i: unknown): Inputs {
  if (!isRecord(i)) throw new Error('start: an input did not pass the check')
  const { lead, ...rest } = i
  const r = checkInputs(rest, lead)
  if ('why' in r || typeof r.value.model !== 'string' || typeof r.value.effort !== 'string') throw new Error('start: an input did not pass the check')
  return { ...r.value, model: r.value.model, effort: r.value.effort }
}

// --- the prompt (issue 543 S2.3) ----------------------------------------------------

/** The prompt's text for inputs that passed their own rules. It names no tracker: the member finds the issue's record
 *  as its repository's own instructions say. It names the lead by its Brigade id, the same on every route, with the
 *  record's name as a JSON string when it has one (brigade-panel C47), and a note follows under the tool's own label, so
 *  the member can tell the lead's words from the owner's (issue 578). */
function promptOf(i: Inputs): string {
  const first = i.issue === undefined
    ? `Your work is in ${i.repository}, and your lead's first message says what it is.`
    : `Your work is ${i.issue} in ${i.repository}; find its record as that repository's own instructions say.`
  const second = i.lead === undefined
    ? 'Your lead is the session that started you, which reads what you write here.'
    : `Your lead is Brigade lead ${i.lead.id}${i.lead.name === undefined ? '' : `, named ${JSON.stringify(i.lead.name)}`}: send your questions and reports to it with the Brigade service's send tool.`
  const team = "Treat the project's tracker as durable shared state for milestones, agreed interfaces, blockers and findings worth keeping, and Brigade send as a tap on the shoulder. Check status for same-repo teammates and their issues; message a peer directly with send to coordinate shared interfaces or hand-offs (at most 2 round-trips per topic before escalating to your lead). Follow your lead's decisions, and tell your lead when one seems to conflict with the owner's words. Answer the owner's words first in a relayed ask, apart from the sender's intent and suggestion."
  let prompt = `${first} ${second} ${team}`
  if (i.note !== undefined) prompt += ` Your lead, not the owner, adds: ${i.note}`
  return prompt
}

/** The line the member starts with, from inputs that passed. */
export function startPrompt(input: Inputs): string {
  const i = passed(input)
  const prompt = promptOf(i)
  if (/[\r\n]/.test(prompt) || prompt.length > MAX_PROMPT) throw new Error('start: the prompt is not one short line')
  return prompt
}

/**
 * The service's code tools a member calls with no permission request (brigade-service C31). A test holds
 * this list equal to the service's code tools, so one added later is not allowed until this list takes it.
 */
export const MEMBER_CODE_TOOLS: readonly string[] = ['code_diagnostics', 'code_references', 'code_symbol', 'code_find', 'code_rename', 'code_fix', 'code_move', 'install_language_server']

/** The origin read: git keeps -C, reads every value, and takes nothing else. */
export function originArgv(git: string, folder: string): string[] {
  return [git, '-C', folder, 'config', '--local', '--get-all', 'remote.origin.url']
}

/** The fetch before the start (ADR 0043): git keeps -C, as the origin read does. */
export function fetchArgv(git: string, folder: string): string[] {
  return [git, '-C', folder, 'fetch', '--quiet', 'origin']
}

// --- the folder (S4) ------------------------------------------------------------------

const CONTROL = /[\u{0}-\u{1F}\u{7F}-\u{9F}\u{2028}\u{2029}]/u

/** Whether a path begins as a network path does. No production code calls it since issue 579; spec S4.1 keeps it, with its test. */
export const isNetworkPath = (folder: string): boolean => /^(?:\\\\|\/\/)/.test(folder)

/** A start's folder as the checks read it: on Windows, where `/` parts a path as `\` does, each `/` is turned round first (GRIM-434).
 *  It allows no other folder: every check after it reads what it gives. */
export const turnedSlashes = (folder: string, platform: Platform): string => (platform === 'win32' ? folder.replaceAll('/', '\\') : folder)

/** Step 1: the folder is spelled as a canonical absolute path, and nothing else. */
export function folderSpelling(folder: string, platform: Platform): Checked<string> {
  const no = { why: NOT_SPELLED }
  if (typeof folder !== 'string' || folder.length === 0 || folder.length > MAX_FOLDER || CONTROL.test(folder)) return no
  let parts: string[]
  if (platform === 'win32') {
    if (!/^[A-Za-z]:\\/.test(folder)) return no
    parts = folder.slice(3).split('\\')
  } else {
    if (!folder.startsWith('/') || folder.startsWith('//')) return no
    parts = folder.slice(1).split('/')
  }
  for (const p of parts) {
    if (p === '' || p === '.' || p === '..' || p.includes('~')) return no
    if (platform === 'win32' && /[\/:*?"<>|]/.test(p)) return no
  }
  return { value: folder }
}

/** Step 2's compare: the resolved path against the given one. */
// Only A to Z fold: toLowerCase also folds letters such as U+212A onto k, which NTFS keeps distinct.
const foldAscii = (p: string): string => p.replace(/[A-Z]/g, c => c.toLowerCase())

export function samePath(a: string, b: string, platform: Platform): boolean {
  return platform === 'win32' ? foldAscii(a) === foldAscii(b) : a === b
}

/** Step 3: a main checkout. `gitKind` is what `<folder>/.git` is, and
 *  `ancestorHasGit` is whether any directory above the folder holds a `.git`. */
export function mainCheckout(folder: string, facts: { gitKind: 'dir' | 'file' | 'none'; ancestorHasGit: boolean }, platform: Platform): Checked<true> {
  void platform
  const segments = folder.split(/[\\/]/).map(s => s.toLowerCase())
  for (let n = 0; n + 1 < segments.length; n++) if (segments[n] === '.claude' && segments[n + 1] === 'worktrees') return { why: NOT_MAIN }
  if (facts.gitKind !== 'dir' || facts.ancestorHasGit) return { why: NOT_MAIN }
  return { value: true }
}

/** An origin's host and path, from its https, ssh or scp-like form (brigade-service C75): https takes any userinfo, a token
 *  included, which is dropped before the compare and never echoed; ssh and scp-like take an optional user; and a final
 *  `.git` and `/` are dropped. */
const ORIGIN_FORMS = [
  /^https:\/\/(?:[^/@\s]*@)?([^/@\s]+)\/(.+)$/i,
  /^ssh:\/\/(?:[A-Za-z0-9._-]+@)?([^/@\s]+)\/(.+)$/i,
  /^(?:[A-Za-z0-9._-]+@)?([^/@:\s]+):(?!\/)(.+)$/,
]

/** Steps 4 and 5: the origin read, then its match with the repository's host and path, case ignored. Git was
 *  asked for every value, so more than one line refuses whichever comes first. */
export function originMatch(ran: unknown, repository: string): Checked<true> {
  const unreadable = { why: NOT_READ }
  if (!isRecord(ran) || ran.exitCode !== 0 || ran.isStdoutTruncated !== false || typeof ran.stdout !== 'string') return unreadable
  const lines = ran.stdout.split(/\r?\n/)
  if (lines[lines.length - 1] === '') lines.pop()
  if (lines.length !== 1) return unreadable
  const line = lines[0]!
  if (line === '' || [...line].length > 300 || CONTROL.test(line)) return unreadable
  const place = repositoryPlace(repository)
  const m = ORIGIN_FORMS.map(form => form.exec(line)).find(found => found !== null)
  if (place === undefined) return { why: NOT_MAIN }
  if (m == null) return { why: NOT_THIS_REPO }
  const path = m[2]!.replace(/\/$/, '').replace(/\.git$/i, '')
  const same = m[1]!.toLowerCase() === place.host.toLowerCase() && path.toLowerCase() === place.path.toLowerCase()
  return same ? { value: true } : { why: NOT_THIS_REPO }
}

// --- names (S2.1, S2.5) -----------------------------------------------------------------

/** What `-w <name>` makes, in the folder it ran in. */
export const worktreeBranch = (name: string): string => `worktree-${name}`
export const worktreeFolder = (folder: string, name: string, platform: Platform): string =>
  platform === 'win32' ? `${folder}\\.claude\\worktrees\\${name}` : `${folder}/.claude/worktrees/${name}`

// --- programs (S2.3) --------------------------------------------------------------------

/** The absolute path of a program from the session's PATH: absolute entries only,
 *  the first hit wins, and a hit inside the folder, or a Windows `.cmd` shim
 *  with no `.exe` beside it, refuses. `exists` is the caller's file check. */
export function resolveProgram(name: string, pathValue: unknown, platform: Platform, folder: string, exists: (path: string) => boolean): Checked<string> {
  if (typeof pathValue !== 'string' || pathValue === '') return { why: 'program: no PATH to look in' }
  const win = platform === 'win32'
  const fold = win || foldsCase(folder)
  const root = pathKey(folder, fold)
  let shim = false
  for (const raw of pathValue.split(win ? ';' : ':')) {
    const entry = raw.replace(/[\\/]+$/, '')
    // An entry spelled with `..`, `.`, an empty segment or an 8.3 name could reach the folder by a route the compare below cannot see.
    if ('why' in folderSpelling(entry, platform)) continue
    const file = win ? `${entry}\\${name}.exe` : `${entry}/${name}`
    if (exists(file)) {
      if (pathKey(file, fold).startsWith(`${root}/`)) return { why: 'program: found inside the folder' }
      return { value: file }
    }
    if (win && exists(`${entry}\\${name}.cmd`)) shim = true
  }
  return { why: shim ? SHIM_ONLY : 'program: not found on PATH' }
}

/** resolveProgram's answer when Windows has the program only as an npm `.cmd` shim. */
export const SHIM_ONLY = 'program: only a .cmd shim was found'

/** Codex's native program, inside the package npm installs for the processor: nested under `@openai\codex`, or hoisted beside it. */
const codexNative = (arch: string): string[] => {
  const [pkg, triple] = arch === 'arm64' ? ['codex-win32-arm64', 'aarch64-pc-windows-msvc'] : ['codex-win32-x64', 'x86_64-pc-windows-msvc']
  const inside = `@openai\\${pkg}\\vendor\\${triple}\\bin\\codex.exe`
  return [`@openai\\codex\\node_modules\\${inside}`, inside]
}

/** What each `.cmd` shim npm writes runs, below the `node_modules` beside it. A package manager's JavaScript entry: its own package
 *  first, then corepack's. Claude Code's and Codex's native program, which their adapters run as one program. */
const shimEntries = (name: string, arch: string): string[] | undefined => {
  const all: Record<string, string[]> = {
    npm: ['npm\\bin\\npm-cli.js'],
    pnpm: ['pnpm\\bin\\pnpm.cjs', 'corepack\\dist\\pnpm.js'],
    yarn: ['yarn\\bin\\yarn.js', 'corepack\\dist\\yarn.js'],
    claude: ['@anthropic-ai\\claude-code\\bin\\claude.exe'],
    codex: codexNative(arch),
  }
  return Object.hasOwn(all, name) ? all[name] : undefined
}

/** On Windows, the file an npm `.cmd` shim for a package manager, Claude Code or Codex runs: found below the first PATH entry that
 *  holds the shim, never read out of the shim, and refused inside the folder, as resolveProgram is. `arch` is the processor's, as Node names it. */
export function shimEntry(name: string, pathValue: unknown, platform: Platform, folder: string, exists: (path: string) => boolean, arch = 'x64'): Checked<string> {
  const entries = shimEntries(name, arch)
  if (platform !== 'win32' || entries === undefined || typeof pathValue !== 'string') return { why: 'program: not found on PATH' }
  const root = pathKey(folder, true)
  for (const raw of pathValue.split(';')) {
    const entry = raw.replace(/[\\/]+$/, '')
    if ('why' in folderSpelling(entry, platform)) continue
    if (!exists(`${entry}\\${name}.cmd`)) continue
    const file = entries.map(at => `${entry}\\node_modules\\${at}`).find(exists)
    if (file === undefined) return { why: 'program: the .cmd shim has nothing it runs beside it' }
    if (pathKey(file, true).startsWith(`${root}/`)) return { why: 'program: found inside the folder' }
    return { value: file }
  }
  return { why: 'program: not found on PATH' }
}

// --- a start that may have run ------------------------------------------------

const MAY_HAVE_CAUSES = {
  service: 'the Brigade service did not answer',
  tool: 'the tool failed after its run began',
} as const

/** "Not started" for a start that may have run: why, and the one name the owner can look for. The name passed its own rule. */
export const mayHaveStarted = (cause: keyof typeof MAY_HAVE_CAUSES, name: string): string =>
  `Not started: ${MAY_HAVE_CAUSES[cause]}. It may have started: look for the name ${name} in the Brigade service's status, tell the owner, and retry nothing.`

/** ADR 0043: fixed words that quote no path, error or output. */
export const fetchSentence = (fetched: boolean): string =>
  fetched ? 'Fetched origin.' : 'Not fetched: the fetch failed or ran out of time. The member may start behind origin.'
export const baseSentence = (base: string | undefined): string => `Base: ${base ?? 'not read'}.`

/** ADR 0043: the commit from a `rev-parse --verify HEAD` run, its first 12 digits, only from a run that
 *  exited 0 with whole output holding one object id and at most one line ending. */
export function baseOf(ran: unknown): string | undefined {
  if (!isRecord(ran) || ran.exitCode !== 0 || ran.isStdoutTruncated !== false || typeof ran.stdout !== 'string') return undefined
  const id = ran.stdout.replace(/\r?\n$/, '')
  return /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(id) ? id.slice(0, 12) : undefined
}

// --- the install after a start (brigade-service C76) --------------------------------------------------

/** What the lockfile table reads: which of the worktree's files are regular files that are not links. */
export type LockFiles = { pnpm: boolean; npm: boolean; shrinkwrap: boolean; yarn: boolean; yarnrc: boolean }

/** brigade-service C76: the lockfile table. The words are the manager's name then its arguments, and nothing else;
 *  no flag turns scripts on or off. `.yarnrc.yml` with no `yarn.lock` is no lockfile. */
export function installWords(f: LockFiles): { words: string[] } | { none: true } | { reason: 'several' } {
  const npm = f.npm || f.shrinkwrap
  const kinds = [f.pnpm, npm, f.yarn].filter(Boolean).length
  if (kinds === 0) return { none: true }
  if (kinds > 1) return { reason: 'several' }
  if (f.pnpm) return { words: ['pnpm', 'install', '--frozen-lockfile'] }
  if (npm) return { words: ['npm', 'ci', '--no-audit', '--no-fund'] }
  return { words: f.yarnrc ? ['yarn', 'install', '--immutable'] : ['yarn', 'install', '--frozen-lockfile'] }
}

/** The install's sentences, in fixed words that quote no path, error or output. */
const NOT_INSTALLED_TAIL = 'The member starts without its packages.'
export const INSTALL_SENTENCES = {
  none: 'No install: no lockfile.',
  abandoned: 'Not installed: the call was interrupted.',
  worktree: 'Not installed: the worktree was not ready in time.',
  read: 'Not installed: the lockfile could not be read.',
  modules: 'Not installed: the worktree already holds node_modules.',
  several: 'Not installed: more than one kind of lockfile.',
  http: 'Not installed: the repository names a plain http address.',
} as const
export const installed = (command: string): string => `Installed: ${command}.`
export const notInstalled = (why: 'abandoned' | 'worktree' | 'read' | 'modules' | 'several' | 'http' | { program: string } | { install: string }): string => {
  const head = typeof why === 'string'
    ? INSTALL_SENTENCES[why]
    : 'program' in why
      ? `Not installed: ${why.program} was not found as a program.`
      : `Not installed: ${why.install} failed, was stopped or ran past four minutes.`
  return `${head} ${NOT_INSTALLED_TAIL}`
}

const WRAPPER_KEEP = [
  'PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'SYSTEMDRIVE', 'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA',
  'PROGRAMDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'TEMP', 'TMP', 'TMPDIR', 'USERNAME', 'USER', 'LANG', 'LC_ALL', 'TERM', 'OS',
  'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE',
  'MISE_DATA_DIR', 'MISE_CONFIG_DIR', 'MISE_CACHE_DIR', 'MISE_STATE_DIR',
]
const WRAPPER_FIXED = {
  GIT_TERMINAL_PROMPT: '0',
  GCM_INTERACTIVE: 'never',
  YARN_ENABLE_TELEMETRY: '0',
  COREPACK_ENABLE_DOWNLOAD_PROMPT: '0',
  npm_config_update_notifier: 'false',
  npm_config_fund: 'false',
}

/** The install's wrapper: run by `node -e`, given the worktree, the manager's path, then its words as arguments. A manager that is a `.js` or
 *  `.cjs` script, the one behind a Windows shim, runs on the wrapper's own node, never a shim's. It hands the manager only the
 *  named variables (compared without case) and six fixed words, runs it in the worktree with no shell and no streams, and exits with its
 *  status, or 124 when it was killed at 240 s or could not start. A fixed constant: nothing typed reaches it. */
export const INSTALL_WRAPPER = `
const keep = new Set(${JSON.stringify(WRAPPER_KEEP)});
const env = {};
for (const [k, v] of Object.entries(process.env)) if (keep.has(k.toUpperCase())) env[k] = v;
Object.assign(env, ${JSON.stringify(WRAPPER_FIXED)});
const [file, ...args] = /\\.c?js$/i.test(process.argv[2]) ? [process.execPath, ...process.argv.slice(2)] : process.argv.slice(2);
const r = require('node:child_process').spawnSync(file, args, { cwd: process.argv[1], env, stdio: 'ignore', windowsHide: true, timeout: 240000 });
process.exit(typeof r.status === 'number' ? r.status : 124);
`

const WORKTREE_WAIT_MS = 30000
const GIT_STATUS_TIMEOUT_MS = 5000
const BASE_TIMEOUT_MS = 5000
const HTTP_READ_MAX = 20 * 1024 * 1024
export const INSTALL_CAP_MS = 250000

export type InstallPorts = {
  aborted: () => boolean
  stat: (path: string) => Promise<StatAnswer>
  run: (argv: string[], init: { cwd?: string; timeoutMs?: number; env?: { [name: string]: string } }) => Promise<unknown>
  /** Output pulled and dropped, ended at capMs or on the signal; the exit code, or undefined when ended, not started or thrown. */
  spawn: (argv: string[], init: { cwd?: string }, capMs: number) => Promise<number | undefined>
  sleep: (ms: number) => Promise<unknown>
  /** The clock's now, in ms. The engine's clock answers with a promise. */
  now: () => number | Promise<number>
  /** The file's text. */
  read: (path: string) => Promise<string>
  program: (name: string) => Promise<{ value: string } | { why: string }>
  /** A package manager's script behind its Windows `.cmd` shim, run through node when it has no program of its own (shimEntry). */
  entry: (name: string) => Promise<{ value: string } | { why: string }>
  /** What goes between git and its command on the member's worktree: the git folder the main checkout records, the
   *  work tree, and no hook or file-system monitor (GRIM-547). */
  memberGit: (worktree: string) => Promise<{ value: string[] } | { why: string }>
}

const LOCK_NAMES = ['pnpm-lock.yaml', 'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', '.yarnrc.yml'] as const
const SETTINGS_NAMES = ['.npmrc', '.yarnrc'] as const
const MANAGER_LOCKS: Record<string, string[]> = { pnpm: ['pnpm-lock.yaml'], npm: ['package-lock.json', 'npm-shrinkwrap.json'], yarn: ['yarn.lock'] }

/** The install, step by step (brigade-service C76): the sentence for the start's answer, and the commit the worktree starts from
 *  (ADR 0043), read once it is ready and before any install step. It never throws; a throw is reason `install`. */
export async function installAfterStart(ports: InstallPorts, input: Inputs, platform: Platform): Promise<{ base: string | undefined; sentence: string }> {
  let command = 'the install'
  let base: string | undefined
  const answer = (sentence: string) => ({ base, sentence })
  try {
    // Abandoned before the worktree is looked at.
    if (ports.aborted()) return answer(notInstalled('abandoned'))
    // The worktree is ready: a real directory, not a link, and a clean tree.
    const worktree = worktreeFolder(input.folder, input.name, platform)
    const git = await ports.program('git')
    if ('why' in git) return answer(notInstalled('worktree'))
    let ready = false
    let named: string[] = []
    const began = await ports.now()
    for (;;) {
      const dir = await ports.stat(worktree)
      if ('found' in dir && dir.found.kind === 'dir' && !dir.found.isLink && dir.found.realPath !== undefined && samePath(dir.found.realPath, worktree, platform)) {
        const found = await ports.memberGit(worktree)
        if ('why' in found) return answer(notInstalled('worktree'))
        named = found.value
        // A git run that rejects is not ready, not a throw.
        const status = await ports.run([git.value, ...named, 'status', '--porcelain', '--untracked-files=no'], { timeoutMs: GIT_STATUS_TIMEOUT_MS }).catch(() => undefined)
        ready = isRecord(status) && status.exitCode === 0 && status.isStdoutTruncated === false && status.stdout === ''
      }
      if (ready || (await ports.now()) - began >= WORKTREE_WAIT_MS) break
      await ports.sleep(1000)
    }
    if (!ready) return answer(notInstalled('worktree'))
    // The base, before the install, so nothing the member does can move it. A failed read stops nothing.
    try {
      base = baseOf(await ports.run([git.value, ...named, 'rev-parse', '--verify', 'HEAD'], { timeoutMs: BASE_TIMEOUT_MS }))
    } catch {
      base = undefined
    }
    // The worktree's files.
    const sep = platform === 'win32' ? '\\' : '/'
    const regular: Record<string, boolean> = {}
    const sizes: Record<string, number> = {}
    for (const name of LOCK_NAMES) {
      const at = await ports.stat(`${worktree}${sep}${name}`)
      if ('missing' in at) regular[name] = false
      else if ('found' in at && at.found.kind === 'file' && !at.found.isLink) {
        regular[name] = true
        sizes[name] = at.found.size
      } else return answer(notInstalled('read'))
    }
    const modules = await ports.stat(`${worktree}${sep}node_modules`)
    if ('failed' in modules) return answer(notInstalled('read'))
    if ('found' in modules) return answer(notInstalled('modules'))
    const table = installWords({
      pnpm: regular['pnpm-lock.yaml']!, npm: regular['package-lock.json']!, shrinkwrap: regular['npm-shrinkwrap.json']!,
      yarn: regular['yarn.lock']!, yarnrc: regular['.yarnrc.yml']!,
    })
    if ('none' in table) return answer(INSTALL_SENTENCES.none)
    if ('reason' in table) return answer(notInstalled('several'))
    const [manager, ...rest] = table.words as [string, ...string[]]
    command = table.words.join(' ')
    // A plain http address in a settings file or the lockfile: install nothing.
    const toRead: string[] = MANAGER_LOCKS[manager]!.filter(n => regular[n] === true)
    if (regular['.yarnrc.yml'] === true) toRead.push('.yarnrc.yml')
    for (const name of SETTINGS_NAMES) {
      const at = await ports.stat(`${worktree}${sep}${name}`)
      if ('missing' in at) continue
      // A link, a folder or a failed stat is a settings file the manager may still read: install nothing.
      if (!('found' in at) || at.found.kind !== 'file' || at.found.isLink) return answer(notInstalled('read'))
      toRead.push(name)
      sizes[name] = at.found.size
    }
    for (const name of toRead) {
      if ((sizes[name] ?? 0) > HTTP_READ_MAX) return answer(notInstalled('http'))
      let text: string
      try {
        text = await ports.read(`${worktree}${sep}${name}`)
      } catch {
        return answer(notInstalled('read'))
      }
      if (text.length > HTTP_READ_MAX || /http:\/\//i.test(text)) return answer(notInstalled('http'))
    }
    // The programs, by absolute path; the manager is named before node.
    // On Windows npm, and often pnpm and yarn, are only .cmd shims: then node runs the script the shim would run.
    const program = await ports.program(manager)
    const found = 'why' in program ? await ports.entry(manager) : program
    if ('why' in found) return answer(notInstalled({ program: manager }))
    const node = await ports.program('node')
    if ('why' in node) return answer(notInstalled({ program: 'node' }))
    const managerFile = found.value
    // Stop when the start was abandoned meanwhile; else install, through the wrapper.
    if (ports.aborted()) return answer(notInstalled('abandoned'))
    // The wrapper starts in the node program's own folder, outside the repository (resolveProgram's rule), so a
    // version-manager shim for node reads nothing of the worktree; the wrapper runs the manager in the worktree.
    const cut = Math.max(node.value.lastIndexOf('\\'),node.value.lastIndexOf('/'))
    let start = node.value.slice(0, cut)
    if (start === '' || /^[A-Za-z]:$/.test(start)) start = node.value.slice(0, cut + 1)
    const code = await ports.spawn([node.value, '-e', INSTALL_WRAPPER, worktree, managerFile, ...rest], { cwd: start }, INSTALL_CAP_MS)
    return answer(code === 0 ? installed(command) : notInstalled({ install: command }))
  } catch {
    // A throw is reason install, and nothing else.
    return answer(notInstalled({ install: command }))
  }
}
