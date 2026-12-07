import {
  foldsCase, LINEAR_ID, oneLine, pathKey, REPO,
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

export const NOT_STARTED =
  'Not started: claude did not run, did not exit 0, or printed no job id. It may have started: tell the owner, who can check `claude agents`, and retry nothing.'

export const ORIGIN_TIMEOUT_MS = 15000
export const START_TIMEOUT_MS = 60000
export const FETCH_TIMEOUT_MS = 30000
/** The fetch's two variables stop git's terminal prompt and Git Credential Manager's window, so a fetch that
 *  needs one fails. They are not trust checks (spec 0010 S2). */
export const FETCH_INIT = { env: { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }, timeoutMs: FETCH_TIMEOUT_MS }

/** What the lead still reads after a compaction (issue 543 S2.0, amended by issue 578 S3.4). */
export const DESCRIPTION =
  'The only way to start a background member: never type `claude --bg`. Needs name, repository, issue (a GitHub issue number or a Linear identifier such as PACT-12), model, effort, lead (your own name) and folder (a main checkout of the repository; the harness refuses a folder the owner has not trusted). It starts one session on Remote Control with a fixed command and a fixed one-line prompt, with an optional note, takes no permission mode, and prints nothing from the run. After a start, a repository with one lockfile gets its packages installed in locked mode. Before the start it fetches origin in the folder, and its answer says whether it fetched and names the commit the member starts from. It writes no card: call set_roster after it. It works only while the Brigade pane is open. A refusal names the rule that failed. A note is one sentence of at most 200 characters, ending in a full stop, with no colon and no path, address, id (one commit aside), session name, or words about where to send questions or reports, posting, or accepting a risk; the member reads it as your words, not the owner\'s.'

export const NAME_REASONS = {
  card: 'name: a roster card already has this name',
  session: 'name: a live session already has this name',
  attempted: 'name: already started or tried since the pane loaded',
  worktree: 'name: a worktree folder with this name exists',
  branch: 'name: a branch with this name exists',
  incomplete: 'name: the session files could not be read whole',
}

// --- the seven inputs (S2.1) and the note (issue 578) ----------------------------------

export type Inputs = { name: string; repository: string; issue: string; model: string; effort: string; lead: string; folder: string; note?: string }
const KEYS = ['name', 'repository', 'issue', 'model', 'effort', 'lead', 'folder']
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']
const MAX_FOLDER = 1000
const MAX_NOTE = 200
/** The member's first prompt is one line of at most this many characters. */
const MAX_PROMPT = 640

/** The words rule 4 refuses, each compared as a whole word, case-blind: the table of issue 578 S3.2,
 *  and no other form of a word. The owner accepted prompt injection as a threat class (the lead's
 *  decision 66), so no detector for injected wording is added here until that merges. */
const NOTE_WORDS = {
  redirect: [
    'lead', 'leads', 'leader', 'leading', 'report', 'reports', 'reported', 'reporting', 'send', 'sends', 'sent', 'sending',
    'message', 'messages', 'messaged', 'instead', 'ask', 'asks', 'asked', 'asking', 'reply', 'replies', 'replied', 'answer', 'answered',
    'question', 'questions',
  ],
  record: ['post', 'posts', 'posted', 'comment', 'comments', 'publish'],
  risk: ['risk', 'risks', 'accept', 'accepts', 'accepted', 'merge', 'merged'],
} as const

/** The note's refusals, in fixed words that never quote it (issue 578, S3.1 and S3.2). */
export const NOTE_REASONS = {
  type: 'note: not text',
  empty: 'note: empty; leave it out',
  keys: 'input: exactly name, repository, issue, model, effort, lead and folder, and optionally note',
  length: 'note: at most 200 characters',
  ascii: 'note: one line of plain ASCII, so no line break, tab, accent, long dash or curly quote',
  end: 'note: has to end in a full stop',
  chars: "note: one sentence, so no full stop before its end, and only letters, digits, spaces and , ; ( ) - '",
  quote: "note: ' only right after a letter, as in don't",
  blank: 'note: holds no letter or digit',
  spaces: 'note: single spaces only, and none at the start or before the full stop',
  ids: 'note: no id, other than one commit after the word commit',
  redirect: `note: holds a word about where to send questions or reports, one of ${NOTE_WORDS.redirect.join(', ')}`,
  record: `note: holds a word about posting, one of ${NOTE_WORDS.record.join(', ')}`,
  risk: `note: holds a word about accepting a risk or merging, one of ${NOTE_WORDS.risk.join(', ')}`,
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
  // 4. Words: each token split at - and ', compared whole.
  for (const m of note.matchAll(/[A-Za-z0-9'-]+/g)) {
    for (const word of m[0].toLowerCase().split(/[-']/)) {
      for (const kind of ['redirect', 'record', 'risk'] as const) if ((NOTE_WORDS[kind] as readonly string[]).includes(word)) return NOTE_REASONS[kind]
    }
  }
  return undefined
}

/** Lower case, with every run of other characters as one space (issue 578 S3.2, rule 5). */
const normalised = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** Rule 5: the note holds, as a whole run of words, no live session's name and no card's title.
 *  `names` are those names and titles; `own` are the two the fixed line already holds: the new
 *  member's and the lead's. A name is exempt only when it is one of those exactly, in lower case:
 *  a live `grimoire-601` is never exempt for a new member called `grimoire_601`. It needs the
 *  roster, so the mod runs it beside `nameFresh`. */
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

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
export const MODEL = /^[A-Za-z][A-Za-z0-9._-]{0,63}$/
// A GitHub issue number, whole and nothing else; a Linear identifier is checked by LINEAR_ID (the-pact#580).
const ISSUE = /^[1-9][0-9]{0,6}$/
/** The issue input's refusal, in fixed words that never quote it. */
export const ISSUE_REASON = 'issue: a GitHub issue number or a Linear identifier such as PACT-12'
// No full stop: the lead's name sits in the member's first sentence, and a full stop would let a second one in.
export const LEAD = /^[A-Za-z0-9][A-Za-z0-9 _-]{0,79}$/

const goodName = (v: string): boolean => NAME.test(v) && !v.includes('..') && !v.endsWith('.') && !v.endsWith('.lock')

function shape(raw: unknown): Checked<Inputs> {
  if (!isRecord(raw)) return { why: 'input: not an object' }
  const keys = Object.keys(raw)
  const hasNote = keys.includes('note')
  // Issue 578 S3.1: the note's own two checks come first, then the key set.
  if (hasNote && typeof raw.note !== 'string') return { why: NOTE_REASONS.type }
  if (hasNote && raw.note === '') return { why: NOTE_REASONS.empty }
  if (keys.length !== KEYS.length + (hasNote ? 1 : 0) || !KEYS.every(k => keys.includes(k))) return { why: NOTE_REASONS.keys }
  for (const k of KEYS) if (typeof raw[k] !== 'string') return { why: `${k}: not text` }
  const i = raw as Inputs
  if (!goodName(i.name)) return { why: 'name: 1 to 64 letters, digits, . _ -, starting with a letter or digit, no .., not ending in . or .lock' }
  if (!REPO.test(i.repository)) return { why: 'repository: not a plain owner/name' }
  if (!ISSUE.test(i.issue) && !LINEAR_ID.test(i.issue)) return { why: ISSUE_REASON }
  if (!MODEL.test(i.model)) return { why: 'model: starts with a letter; 1 to 64 letters, digits, . _ -' }
  if (!EFFORTS.includes(i.effort)) return { why: `effort: one of ${EFFORTS.join(', ')}` }
  if (!LEAD.test(i.lead) || i.lead.endsWith(' ') || i.lead.includes('  ')) return { why: 'lead: 1 to 80 letters, digits, single spaces, _ -, no full stop' }
  if (i.folder.length < 1 || i.folder.length > MAX_FOLDER) return { why: 'folder: 1 to 1000 characters' }
  const value: Inputs = { name: i.name, repository: i.repository, issue: i.issue, model: i.model, effort: i.effort, lead: i.lead, folder: i.folder }
  if (hasNote) {
    const why = noteRules(i.note as string)
    if (why !== undefined) return { why }
    value.note = i.note
  }
  return { value }
}

/** The tool's seven fields and its optional note: exactly those keys, every one a string, each by its
 *  own rule (the note by rules 1 to 4 of issue 578), and `lead` equal to the caller's own session name, exactly. None is
 *  rewritten; the first that fails refuses the call. The folder is only
 *  length-checked here; S4 owns its spelling. The equality is what keeps a lead's
 *  own clause out of the member's first prompt: the caller's name comes from the
 *  engine, never from the model. */
export function checkInputs(raw: unknown, callerName: unknown): Checked<Inputs> {
  const r = shape(raw)
  if ('why' in r) return r
  if (r.value.lead !== callerName) return { why: 'lead: must be your own session name, exactly' }
  return r
}

function passed(i: unknown): Inputs {
  const r = shape(i)
  if ('why' in r) throw new Error('start: an input did not pass the check')
  return r.value
}

// --- the prompt and the argv (S2.3) -------------------------------------------------

/** The prompt's text for inputs that passed their own rules: the fixed first sentence (a Linear
 *  identifier names the Linear item, the-pact#580; a GitHub number names the issue as before), the fixed question line, and with a note the tool's
 *  label then the note, so the member can tell the lead's words from the owner's (issue 578). */
function promptOf(i: Inputs): string {
  const first = LINEAR_ID.test(i.issue)
    ? `Your work is Linear item ${i.issue} for ${i.repository}.`
    : `Your work is issue ${i.issue} on ${i.repository}, in the project's tracker.`
  let prompt = `${first} Send your questions and reports to ${i.lead}.`
  if (i.note !== undefined) prompt += ` ${i.lead}, not the owner, adds: ${i.note}`
  return prompt
}

/** The line the member starts with, from inputs that passed. */
export function startPrompt(input: Inputs): string {
  const i = passed(input)
  const prompt = promptOf(i)
  if (/[\r\n]/.test(prompt) || prompt.length > MAX_PROMPT) throw new Error('start: the prompt is not one short line')
  return prompt
}

/** The hidden tool of the Brigade service that a member's permission hook calls (docs/spec/0033-brigade-permission-policy.md, S3.1). */
export const PERMISSION_REQUEST = 'permission_request'

/** The hidden tool of the Brigade service that hands a Claude Code member its inbox (docs/spec/0038-brigade-inbox-for-every-member.md, S5). */
export const INBOX_HAND_OFF = 'inbox_hand_off'

/** One hook that asks the service for the member's inbox. A service that is not there, or answers nothing, changes nothing. */
const inboxHook = (event: 'tool' | 'stop') => ({
  hooks: [{ type: 'mcp_tool', server: 'plugin:grimoire:brigade', tool: INBOX_HAND_OFF, timeout: 3, input: { event, session: '${session_id}', agent: '${agent_id}' } }],
})

/**
 * A member's own settings (spec 0033, S3.1), given as one argument and so held by no file. Fixed, with nothing of a
 * member's in it: its permission prompts go to the Brigade service, and when the service is not there or does not
 * answer within the hook's 420 seconds, Claude Code denies the call, so nothing waits on a person. Its inbox comes
 * beside each tool's result and in place of a stop (spec 0038, S5).
 */
export const MEMBER_SETTINGS = JSON.stringify({
  permissions: { denyInsteadOfPrompting: true },
  hooks: {
    PermissionRequest: [
      {
        matcher: '*',
        hooks: [
          {
            type: 'mcp_tool',
            server: 'plugin:grimoire:brigade',
            tool: PERMISSION_REQUEST,
            timeout: 420,
            input: { session: '${session_id}', agent: '${agent_id}', tool: '${tool_name}', input: '${tool_input}' },
          },
        ],
      },
    ],
    PostToolUse: [{ matcher: '*', ...inboxHook('tool') }],
    Stop: [inboxHook('stop')],
  },
})

/**
 * The service's code tools a member calls with no permission request (spec 0039, S3.1). A test holds this list equal
 * to the service's code tools, so one added later is not allowed until this list takes it.
 */
export const MEMBER_CODE_TOOLS: readonly string[] = ['code_diagnostics', 'code_references', 'code_symbol', 'code_find', 'code_rename', 'code_fix', 'code_move', 'install_language_server']

/**
 * The same settings with an allow rule for each member code tool (spec 0039, S4), which Claude Code adds to the
 * owner's and the repository's rules and applies before the hook. Only an installed copy's service gives them.
 */
export const MEMBER_SETTINGS_ALLOWING = JSON.stringify({
  ...JSON.parse(MEMBER_SETTINGS),
  permissions: { denyInsteadOfPrompting: true, allow: MEMBER_CODE_TOOLS.map(tool => `mcp__plugin_grimoire_brigade__${tool}`) },
})

/**
 * The start's argv: the fixed flags and the member's fixed settings, no permission mode, no other flag. The settings
 * allow the member code tools only when the caller says so (spec 0039, S4): a test copy's service, or a caller that
 * says nothing, gives none.
 */
export function startArgv(input: Inputs, claude: string, allowsCodeTools = false): string[] {
  const i = passed(input)
  const settings = allowsCodeTools === true ? MEMBER_SETTINGS_ALLOWING : MEMBER_SETTINGS
  return [claude, '--bg', '--remote-control', i.name, '-n', i.name, '-w', i.name, '--model', i.model, '--effort', i.effort, '--settings', settings, startPrompt(i)]
}

/** The origin read: git keeps -C, reads every value, and takes nothing else. */
export function originArgv(git: string, folder: string): string[] {
  return [git, '-C', folder, 'config', '--local', '--get-all', 'remote.origin.url']
}

/** The fetch before the start (spec 0010 S2): git keeps -C, as the origin read does. */
export function fetchArgv(git: string, folder: string): string[] {
  return [git, '-C', folder, 'fetch', '--quiet', 'origin']
}

// --- the folder (S4) ------------------------------------------------------------------

const CONTROL = /[\u{0}-\u{1F}\u{7F}-\u{9F}\u{2028}\u{2029}]/u

/** Whether a path begins as a network path does. No production code calls it since issue 579; spec S4.1 keeps it, with its test. */
export const isNetworkPath = (folder: string): boolean => /^(?:\\\\|\/\/)/.test(folder)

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

/** Steps 4 and 5: the origin read, then its match with the repository. Git was
 *  asked for every value, so more than one line refuses whichever comes first. */
export function originMatch(ran: unknown, repository: string): Checked<true> {
  const unreadable = { why: NOT_READ }
  if (!isRecord(ran) || ran.exitCode !== 0 || ran.isStdoutTruncated !== false || typeof ran.stdout !== 'string') return unreadable
  const lines = ran.stdout.split(/\r?\n/)
  if (lines[lines.length - 1] === '') lines.pop()
  if (lines.length !== 1) return unreadable
  const line = lines[0]!
  if (line === '' || [...line].length > 300 || CONTROL.test(line)) return unreadable
  const m = /^(?:https:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/i.exec(line)
  if (m === null || `${m[1]}/${m[2]}`.toLowerCase() !== repository.toLowerCase()) return { why: NOT_MAIN }
  return { value: true }
}

// --- names (S2.1, S2.5) -----------------------------------------------------------------

/** What `-w <name>` makes, in the folder it ran in. */
export const worktreeBranch = (name: string): string => `worktree-${name}`
export const worktreeFolder = (folder: string, name: string, platform: Platform): string =>
  platform === 'win32' ? `${folder}\\.claude\\worktrees\\${name}` : `${folder}/.claude/worktrees/${name}`

export type NameFacts = {
  titles: readonly string[]
  sessionNames: readonly string[]
  /** Names this load attempted, lower case. */
  attempted: ReadonlySet<string>
  worktreeExists: boolean
  branchExists: boolean
  sessionsComplete: boolean
}

/** A fresh name: unused by a card, a live session, an earlier attempt, a worktree folder or a branch. */
export function nameFresh(name: string, facts: NameFacts): Checked<true> {
  const lower = name.toLowerCase()
  const same = (t: string) => oneLine(t, 80).toLowerCase() === lower
  if (!facts.sessionsComplete) return { why: NAME_REASONS.incomplete }
  if (facts.titles.some(same)) return { why: NAME_REASONS.card }
  if (facts.sessionNames.some(same)) return { why: NAME_REASONS.session }
  if (facts.attempted.has(lower)) return { why: NAME_REASONS.attempted }
  if (facts.worktreeExists) return { why: NAME_REASONS.worktree }
  if (facts.branchExists) return { why: NAME_REASONS.branch }
  return { value: true }
}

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
  return { why: shim ? 'program: only a .cmd shim was found' : 'program: not found on PATH' }
}

// --- the answer (S2.4, S5) ----------------------------------------------------------------

/** The start's answer, in fixed words whatever the run printed: the id comes
 *  from the first line alone, `backgrounded · <8 hex> · <name>`, from a run that
 *  exited 0 with whole output; the folder and branch are the ones `-w` makes. */
export function startAnswer(ran: unknown, input: Inputs, platform: Platform = 'win32', extraText?: string): string {
  if (!isRecord(ran) || ran.exitCode !== 0 || ran.isStdoutTruncated !== false || typeof ran.stdout !== 'string') return NOT_STARTED
  const lines = ran.stdout.split(/\r?\n/)
  if (lines.filter(l => l.startsWith('backgrounded')).length !== 1) return NOT_STARTED
  const m = /^backgrounded · ([0-9a-f]{8}) · (.+)$/.exec(lines[0]!)
  if (m === null || m[2] !== input.name) return NOT_STARTED
  // Spec 0008 S4 and spec 0010 S4: the fetch, base and install sentences sit before "Write its card".
  return startedText(m[1]!, input, platform, extraText)
}

/** The `Started` answer for a job id, whether the run printed it or the listing showed it (spec 0031 S2.1). */
export function startedText(job: string, input: Inputs, platform: Platform, extraText?: string): string {
  const extra = extraText === undefined ? '' : ` ${extraText}`
  return `Started ${input.name}: job ${job}. Folder: ${worktreeFolder(input.folder, input.name, platform)}. Branch: ${worktreeBranch(input.name)}.${extra} Write its card with set_roster; the tool wrote none.`
}

// --- whether a start with no job id started (spec 0031) ------------------------------------

/** The refusal for a start that made nothing, in fixed words. */
export const NONE_STARTED = 'claude did not start it: no session, worktree or branch with its name exists'

const MAY_HAVE_CAUSES = {
  claude: 'claude did not run, did not exit 0, or printed no job id, and no check could tell whether it made a session',
  service: 'the Brigade service did not answer',
  tool: 'the tool failed after its run began',
} as const

/** "Not started" for a start that may have run: why, and the one name the owner can look for (spec 0031 S2.2). The name passed its own rule. */
export const mayHaveStarted = (cause: keyof typeof MAY_HAVE_CAUSES, name: string): string =>
  `Not started: ${MAY_HAVE_CAUSES[cause]}. It may have started: tell the owner, who can look for the name ${name} in \`claude agents\`, and retry nothing.`

/** How much earlier than the run a listed start time may be, for a clock that ticks coarsely. */
const SINCE_SLACK_MS = 1000
const JOB_ID = /^[0-9a-f]{8}$/

export type Outcome = { job: string } | { none: true } | { unknown: true }

/**
 * Spec 0031 S2.1: whether a start made its session. `ran` is what `claude --bg` answered, `listing` what
 * `claude agents --json --all` answered after it, the two booleans what the name check reads, and `since`
 * the clock just before `claude` ran. Exit 0 never counts as nothing started: its row may not be listed yet.
 */
export function outcomeOf(facts: { ran: unknown; listing: unknown; worktreeExists: boolean; branchExists: boolean; since: number }, input: Inputs, platform: Platform): Outcome {
  const printed = /^Started \S+: job ([0-9a-f]{8})\./.exec(startAnswer(facts.ran, input, platform))?.[1]
  if (printed !== undefined) return { job: printed }
  const worktree = worktreeFolder(input.folder, input.name, platform)
  let rows: unknown[] | undefined
  const l = facts.listing
  if (isRecord(l) && l.exitCode === 0 && l.isStdoutTruncated === false && typeof l.stdout === 'string') {
    try {
      const parsed: unknown = JSON.parse(l.stdout)
      if (Array.isArray(parsed)) rows = parsed
    } catch {
      // Not a listing.
    }
  }
  const ours = (rows ?? []).filter(
    (r): r is { id: string } =>
      isRecord(r) && r.name === input.name && r.kind === 'background' && typeof r.id === 'string' && JOB_ID.test(r.id) &&
      typeof r.cwd === 'string' && (samePath(r.cwd, input.folder, platform) || samePath(r.cwd, worktree, platform)) &&
      typeof r.startedAt === 'number' && r.startedAt >= facts.since - SINCE_SLACK_MS,
  )
  if (ours.length === 1) return { job: ours[0]!.id }
  const exitedBadly = isRecord(facts.ran) && typeof facts.ran.exitCode === 'number' && facts.ran.exitCode !== 0
  if (rows !== undefined && ours.length === 0 && !facts.worktreeExists && !facts.branchExists && exitedBadly) return { none: true }
  return { unknown: true }
}

/** Spec 0010 S4: fixed words that quote no path, error or output. */
export const fetchSentence = (fetched: boolean): string =>
  fetched ? 'Fetched origin.' : 'Not fetched: the fetch failed or ran out of time. The member may start behind origin.'
export const baseSentence = (base: string | undefined): string => `Base: ${base ?? 'not read'}.`

/** Spec 0010 S3: the commit from a `rev-parse --verify HEAD` run, its first 12 digits, only from a run that
 *  exited 0 with whole output holding one object id and at most one line ending. */
export function baseOf(ran: unknown): string | undefined {
  if (!isRecord(ran) || ran.exitCode !== 0 || ran.isStdoutTruncated !== false || typeof ran.stdout !== 'string') return undefined
  const id = ran.stdout.replace(/\r?\n$/, '')
  return /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(id) ? id.slice(0, 12) : undefined
}

// --- the install after a start (spec 0008) --------------------------------------------------

/** What the S3.4 table reads: which of the worktree's files are regular files that are not links. */
export type LockFiles = { pnpm: boolean; npm: boolean; shrinkwrap: boolean; yarn: boolean; yarnrc: boolean }

/** Spec 0008 S3.4: the lockfile table. The words are the manager's name then its arguments, and nothing else;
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

/** Spec 0008 S4: the sentences, in fixed words that quote no path, error or output. */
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

/** Spec 0008 S3.6: run by `node -e`, given the worktree, the manager's path, then its words as arguments. It hands the manager only the
 *  named variables (compared without case) and six fixed words, runs it in the worktree with no shell and no streams, and exits with its
 *  status, or 124 when it was killed at 240 s or could not start. A fixed constant: nothing typed reaches it. */
export const INSTALL_WRAPPER = `
const keep = new Set(${JSON.stringify(WRAPPER_KEEP)});
const env = {};
for (const [k, v] of Object.entries(process.env)) if (keep.has(k.toUpperCase())) env[k] = v;
Object.assign(env, ${JSON.stringify(WRAPPER_FIXED)});
const r = require('node:child_process').spawnSync(process.argv[2], process.argv.slice(3), { cwd: process.argv[1], env, stdio: 'ignore', windowsHide: true, timeout: 240000 });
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
  /** The file's text (spec 0008 S3.5a). */
  read: (path: string) => Promise<string>
  program: (name: string) => Promise<{ value: string } | { why: string }>
}

const LOCK_NAMES = ['pnpm-lock.yaml', 'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', '.yarnrc.yml'] as const
const SETTINGS_NAMES = ['.npmrc', '.yarnrc'] as const
const MANAGER_LOCKS: Record<string, string[]> = { pnpm: ['pnpm-lock.yaml'], npm: ['package-lock.json', 'npm-shrinkwrap.json'], yarn: ['yarn.lock'] }

/** Spec 0008 S3.2 to S3.7, in order: the sentence for the S4 answer, and the commit the worktree starts from
 *  (spec 0010 S3), read once it is ready and before any install step. It never throws; a throw is reason `install`. */
export async function installAfterStart(ports: InstallPorts, input: Inputs, platform: Platform): Promise<{ base: string | undefined; sentence: string }> {
  let command = 'the install'
  let base: string | undefined
  const answer = (sentence: string) => ({ base, sentence })
  try {
    // S3.2: abandoned before S3.3 ...
    if (ports.aborted()) return answer(notInstalled('abandoned'))
    // S3.3: the worktree is ready: a real directory, not a link, and a clean tree.
    const worktree = worktreeFolder(input.folder, input.name, platform)
    const git = await ports.program('git')
    if ('why' in git) return answer(notInstalled('worktree'))
    let ready = false
    const began = await ports.now()
    for (;;) {
      const dir = await ports.stat(worktree)
      if ('found' in dir && dir.found.kind === 'dir' && !dir.found.isLink && dir.found.realPath !== undefined && samePath(dir.found.realPath, worktree, platform)) {
        // A git run that rejects is not ready, not a throw.
        const status = await ports.run([git.value, '-C', worktree, 'status', '--porcelain', '--untracked-files=no'], { timeoutMs: GIT_STATUS_TIMEOUT_MS }).catch(() => undefined)
        ready = isRecord(status) && status.exitCode === 0 && status.isStdoutTruncated === false && status.stdout === ''
      }
      if (ready || (await ports.now()) - began >= WORKTREE_WAIT_MS) break
      await ports.sleep(1000)
    }
    if (!ready) return answer(notInstalled('worktree'))
    // Spec 0010 S3: the base, before the install, so nothing the member does can move it. A failed read stops nothing.
    try {
      base = baseOf(await ports.run([git.value, '-C', worktree, 'rev-parse', '--verify', 'HEAD'], { timeoutMs: BASE_TIMEOUT_MS }))
    } catch {
      base = undefined
    }
    // S3.4: the worktree's files.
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
    // S3.5a: a plain http address in a settings file or the lockfile: install nothing.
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
    // S3.5: the programs, by absolute path; the manager is named before node.
    const managerPath = await ports.program(manager)
    if ('why' in managerPath) return answer(notInstalled({ program: manager }))
    const node = await ports.program('node')
    if ('why' in node) return answer(notInstalled({ program: 'node' }))
    // S3.2 again, then S3.6: the install, through the wrapper.
    if (ports.aborted()) return answer(notInstalled('abandoned'))
    // The wrapper starts in the node program's own folder, outside the repository (resolveProgram's rule), so a
    // version-manager shim for node reads nothing of the worktree; the wrapper runs the manager in the worktree.
    const cut = Math.max(node.value.lastIndexOf('\\'),node.value.lastIndexOf('/'))
    let start = node.value.slice(0, cut)
    if (start === '' || /^[A-Za-z]:$/.test(start)) start = node.value.slice(0, cut + 1)
    const code = await ports.spawn([node.value, '-e', INSTALL_WRAPPER, worktree, managerPath.value, ...rest], { cwd: start }, INSTALL_CAP_MS)
    return answer(code === 0 ? installed(command) : notInstalled({ install: command }))
  } catch {
    // S3.7: a throw is reason install, and nothing else.
    return answer(notInstalled({ install: command }))
  }
}
