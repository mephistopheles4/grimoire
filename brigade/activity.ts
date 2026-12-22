// Safe, zero-model live activity labels and pinned stage extraction for Brigade
// member chats (GRIM-585). Plain erasable TypeScript with no Node or DOM imports,
// so tests import it directly without starting a service.

export type LiveActivity = { label: string; since: number }

export type ToolCallInfo = {
  kind?: unknown
  title?: unknown
  locations?: unknown
  rawInput?: unknown
}

export type StageMessage = {
  from?: unknown
  text: string
}

const MAX_BASENAME = 48
const MAX_PLAIN_WORDS = 48
const MAX_STAGE = 120

const CONTROL_AND_HIDDEN = /[\u{0}-\u{1F}\u{7F}-\u{9F}\p{Default_Ignorable_Code_Point}\u{61C}\u{200E}\u{200F}\u{202A}-\u{202E}\u{2066}-\u{2069}]/gu
const BREAKS = /\r\n|[\r\u{2028}\u{2029}\u{85}]/gu
const STAGE_LINE = /^▸\s*stage:\s*(.*)$/i
const FENCE_OPEN = /^(`{3,}|~{3,})/

const recordOf = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

const clip = (text: string, max: number): string => {
  const chars = Array.from(text)
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join('')}…`
}

const oneLine = (text: string, max: number): string =>
  clip(text.replace(BREAKS, ' ').replace(CONTROL_AND_HIDDEN, '').replace(/\s+/g, ' ').trim(), max)

function baseNameOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  if (CONTROL_AND_HIDDEN.test(value)) {
    CONTROL_AND_HIDDEN.lastIndex = 0
    return undefined
  }
  const trimmed = value.trim()
  if (trimmed === '' || trimmed.endsWith('/') || trimmed.endsWith('\\')) return undefined
  const parts = trimmed.split(/[\\/]/)
  const last = parts.at(-1)
  if (!last || last === '.' || last === '..') return undefined
  // Reject bare Windows drive prefixes like "C:" or drive-relative "C:file" without slash.
  if (last.includes(':')) return undefined
  // Reject whitespace-only or strings with URL schemes.
  if (/\s/.test(last) && last.trim() === '') return undefined
  return clip(last, MAX_BASENAME)
}

function fileBase(call: ToolCallInfo): string | undefined {
  const locs = Array.isArray(call.locations) ? call.locations : []
  const firstLoc = recordOf(locs[0])
  const input = recordOf(call.rawInput)
  for (const candidate of [firstLoc.path, input.file_path, input.path, input.Path, input.TargetFile]) {
    const base = baseNameOf(candidate)
    if (base !== undefined) return base
  }
  return undefined
}

/**
 * Strict plain-words filter for tool descriptions / summaries, matching the
 * safety posture of `stepWords` in `brigade/voice-relay.ts`: 3–48 characters of
 * plain words with no paths, digits, flags, URLs, quotes, or camelCase/token names.
 */
function plainWords(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const text = value.trim().replace(/\.$/, '')
  if (text.length < 3 || text.length > MAX_PLAIN_WORDS) return undefined
  if (!/^[A-Za-z][A-Za-z ,'-]*$/.test(text)) return undefined
  const [first = '', ...later] = text.split(/[ ,]+/)
  if ([first, ...later].some(w => w.length > 20 || !/^[A-Za-z']*(?:[A-Za-z]-[A-Za-z][A-Za-z']*)?$/.test(w))) return undefined
  if (/[a-z].*[A-Z]/.test(first) || later.some(w => /[A-Z]/.test(w) && !/^[A-Z]{1,5}$/.test(w))) return undefined
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function commandStringOf(input: Record<string, unknown>): string | undefined {
  for (const raw of [input.command, input.CommandLine]) {
    if (typeof raw === 'string' && raw.trim() !== '') return raw.trim()
    if (Array.isArray(raw) && raw.every(part => typeof part === 'string')) {
      const joined = raw.join(' ').trim()
      if (joined !== '') return joined
    }
  }
  return undefined
}

function stripQuotes(text: string): string {
  const trimmed = text.trim()
  if (trimmed.length >= 2 && ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'")))) {
    return trimmed.slice(1, -1).trim()
  }
  return trimmed
}

const SHELL_WRAPPERS = [
  /^(?:\/[\w./-]+\/)?bash\s+-l?c\s+([\s\S]+)$/i,
  /^(?:\/[\w./-]+\/)?sh\s+-c\s+([\s\S]+)$/i,
  /^(?:pwsh|powershell)(?:\.exe)?\s+(?:-\w+\s+)*-Command\s+([\s\S]+)$/i,
  /^cmd(?:\.exe)?\s+\/c\s+([\s\S]+)$/i,
]

function unwrapShell(command: string): string {
  let current = command.trim()
  for (let i = 0; i < 2; i++) {
    let matched = false
    for (const pattern of SHELL_WRAPPERS) {
      const hit = pattern.exec(current)
      if (hit?.[1]) {
        current = stripQuotes(hit[1])
        matched = true
        break
      }
    }
    if (!matched) break
  }
  return current.replace(/^&\s*/, '')
}

const EXECUTE_ALLOW_LIST: readonly [RegExp, string][] = [
  [/^(?:athanor\s+run\s+check|node\s+--test|npm\s+test|pnpm\s+test|pytest|vitest|jest|cargo\s+test|go\s+test)(?:\s|$)/i, 'Running tests'],
  [/^athanor\s+run\s+scan(?:\s|$)/i, 'Running scan'],
  [/^git(?:\.exe)?(?:\s|$)/i, 'Running git'],
  [/^(?:tsc|typecheck)(?:\.exe)?(?:\s|$)/i, 'Type-checking'],
  [/^(?:npm|pnpm|yarn|pip|uv)(?:\.exe|\.cmd)?(?:\s|$)/i, 'Running package manager'],
]

function executeLabel(call: ToolCallInfo): string {
  const input = recordOf(call.rawInput)
  const desc = plainWords(input.description) ?? plainWords(input.toolSummary)
  if (desc !== undefined) return desc
  const raw = commandStringOf(input)
  if (raw !== undefined) {
    const normalized = unwrapShell(raw)
    for (const [pattern, label] of EXECUTE_ALLOW_LIST) {
      if (pattern.test(normalized)) return label
    }
  }
  return 'Running a command'
}

const isWebSearch = (call: ToolCallInfo): boolean => {
  const title = typeof call.title === 'string' ? call.title : ''
  return /\bweb\b|web_?search|websearch/i.test(title)
}

/**
 * Turns an ACP `tool_call` / `tool_call_update` payload into a short, safe
 * label. Never echoes raw commands, arguments, flags, URLs, or full paths.
 */
export function toolLabel(call: ToolCallInfo): string {
  const kind = typeof call.kind === 'string' ? call.kind : 'other'
  switch (kind) {
    case 'read': {
      const base = fileBase(call)
      return base ? `Reading ${base}` : 'Reading files'
    }
    case 'edit': {
      const base = fileBase(call)
      return base ? `Editing ${base}` : 'Editing files'
    }
    case 'delete': {
      const base = fileBase(call)
      return base ? `Deleting ${base}` : 'Deleting files'
    }
    case 'move': {
      const base = fileBase(call)
      return base ? `Moving ${base}` : 'Moving files'
    }
    case 'search':
      return isWebSearch(call) ? 'Searching the web' : 'Searching files'
    case 'execute':
      return executeLabel(call)
    case 'fetch':
      return 'Fetching a page'
    case 'think':
      return 'Thinking'
    case 'switch_mode':
      return 'Switching mode'
    default: {
      const input = recordOf(call.rawInput)
      return plainWords(input.description) ?? plainWords(input.toolSummary) ?? 'Working'
    }
  }
}

/**
 * Formats the currently open own-session tool calls into a single `{ label, since }`
 * entry using the newest call and a ` (+N more)` suffix when parallel calls are open.
 */
export function formatNow(openCalls: Iterable<{ label: string; startedAt: number }>): LiveActivity | undefined {
  const list = Array.from(openCalls)
  const newest = list.at(-1)
  if (!newest) return undefined
  const extra = list.length - 1
  return {
    label: extra > 0 ? `${newest.label} (+${extra} more)` : newest.label,
    since: newest.startedAt,
  }
}

/**
 * Scans non-owner messages from newest to oldest and returns the newest
 * `▸ Stage: …` line outside fenced code blocks and blockquotes.
 * By default (`includeOpenLine: false`), ignores a trailing unterminated line
 * on the newest message while a turn is streaming.
 */
export function stageFromMessages(
  messages: readonly StageMessage[],
  options: { includeOpenLine?: boolean } = {},
): string | undefined {
  const includeOpenLine = options.includeOpenLine === true
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]!
    if (message.from) continue
    const text = message.text
    if (text === '') continue
    const normalized = text.replace(BREAKS, '\n')
    const lines = normalized.split('\n')
    const isNewest = i === messages.length - 1
    if (!includeOpenLine && isNewest && !normalized.endsWith('\n')) {
      lines.pop()
    }
    let fence: string | undefined
    let found: string | undefined
    for (const rawLine of lines) {
      const trimmed = rawLine.trim()
      if (fence !== undefined) {
        if (trimmed.startsWith(fence) && trimmed.slice(fence.length).trim() === '') fence = undefined
        continue
      }
      const open = FENCE_OPEN.exec(trimmed)
      if (open?.[1]) {
        fence = open[1]
        continue
      }
      if (trimmed.startsWith('>')) continue
      const match = STAGE_LINE.exec(trimmed)
      if (match) {
        const cleaned = oneLine(match[1] ?? '', MAX_STAGE)
        if (cleaned !== '') found = cleaned
      }
    }
    if (found !== undefined) return found
  }
  return undefined
}
