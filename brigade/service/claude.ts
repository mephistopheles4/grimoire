// Claude Code members (docs/spec/0017-brigade-service.md, S5): background sessions
// of Claude Code's own, which go on without the service. Claude Code's folder trust
// decides where one may start. Its permission prompts reach the service through a hook
// that the start's settings add (docs/spec/0033-brigade-permission-policy.md, S3.1).

import { baseSentence, fetchSentence, installAfterStart, notInstalled, startedText, worktreeBranch } from '../start.ts'
import { startOutcome, startRefusal, startRun } from '../start-run.ts'
import { JOB } from './files.ts'
import type { Adapter, Seen } from './members.ts'
import { isTestCopy, MEMBER_VARIABLE } from './names.ts'
import { configDigest, nodePorts, PLATFORM, programPath } from './ports.ts'
import { run } from './processes.ts'
import type { RunOptions } from './processes.ts'
import { StartFailed } from './words.ts'

const RUN_MS = 15000
const POLL_MS = 15000

/**
 * What `claude agents --json` says of a background session, as a record says it.
 * `blocked` is a session that waits on the owner. `done` is one whose last turn has
 * ended: a next prompt makes it `working` again.
 */
const STATES = new Map<unknown, Seen['state']>([
  ['working', 'working'],
  ['blocked', 'waiting'],
  ['done', 'done'],
  ['failed', 'failed'],
  ['stopped', 'stopped'],
])

/**
 * A session that the backstop denied with no hook to ask stays `blocked` with `status: idle`, though nothing
 * waits on anyone, until its next prompt makes it `working` (spec 0033, S3.4 and P2).
 */
const stateOf = (row: { state?: unknown; status?: unknown }): Seen['state'] => (row.state === 'blocked' && row.status === 'idle' ? 'idle' : STATES.get(row.state))

/** The background sessions of one listing, by job id. Undefined when it is no listing. Nothing else of it is kept. */
function seenIn(listing: string): Map<string, Seen> | undefined {
  try {
    const rows: unknown = JSON.parse(listing)
    if (!Array.isArray(rows)) return undefined
    return new Map(rows.filter(row => JOB.test(row?.id)).map(row => [row.id, { state: stateOf(row), hasProcess: row.pid !== undefined }]))
  } catch {
    return undefined
  }
}

/**
 * What tells a program which Claude Code session or which member it belongs to, and the
 * variable that turns the folder trust check off. The service has these from whichever session
 * started it, which is not the one that calls now.
 */
const OF_A_SESSION = [
  'CLAUDECODE', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_LAUNCHED_BY_SESSION_IDS', 'CLAUDE_CODE_CHILD_SESSION', 'CLAUDE_CODE_CHILD_NOTES_DIR',
  'CLAUDE_CODE_BRIDGE_SESSION_ID', 'CLAUDE_CODE_HOST_SESSION_ID', 'CLAUDE_CODE_MESSAGING_SOCKET', 'CLAUDE_CODE_MESSAGING_TOKEN', 'CLAUDE_JOB_DIR',
  'CLAUDE_PID', 'CLAUDE_PROJECT_DIR', 'CLAUDE_PLUGIN_ROOT', 'CLAUDE_PLUGIN_DATA', 'CLAUDE_CODE_SESSION_KIND', 'CLAUDE_CODE_SESSION_ACCESS_TOKEN',
  'CLAUDE_CODE_SANDBOXED', MEMBER_VARIABLE,
]

/** The environment of a program run for one session, or for none. */
export const envFor = (session?: string): RunOptions['env'] => ({
  ...Object.fromEntries(OF_A_SESSION.map(name => [name, undefined])),
  ...(session ? { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: session } : {}),
})

/**
 * `runs` is for a test, which has no Claude Code, and so are `everyMs` and `root`, the root of the copy of the plugin
 * the service runs from. A member's start allows the code tools only when that copy is installed (spec 0039, S4).
 */
export function claudeAdapter(runs: typeof run = run, everyMs = POLL_MS, root?: string): Adapter {
  const allowsCodeTools = !isTestCopy(root)
  // The signal ends the install and keeps `claude` from running. It cuts no run off: a `claude` that was may have made its session.
  const ports = (folder: string, signal: AbortSignal, session?: string) => ({
    ...nodePorts(folder, signal),
    run: (argv: string[], init: Partial<RunOptions>) => runs(argv, { timeoutMs: RUN_MS, ...init, env: { ...envFor(session), ...init.env } }),
  })

  async function ask(...args: string[]) {
    const claude = programPath('claude', process.cwd())
    return 'value' in claude ? runs([claude.value, ...args], { timeoutMs: RUN_MS, env: envFor() }) : undefined
  }
  const listAll = () => ask('agents', '--json', '--all')
  const stopJob = (job: string) => ask('stop', job)

  const running = (job: string) => ({
    job,
    async stop() {
      if ((await stopJob(job))?.exitCode !== 0) throw new StartFailed('stop')
    },
  })

  return {
    outlives: running,
    stopJob,
    listing: {
      everyMs,
      source: configDigest(),
      // Without --all it leaves out a finished session that has no process, which then looks like one that was removed.
      async read() {
        const ran = await ask('agents', '--json', '--all')
        return ran?.exitCode === 0 ? seenIn(ran.stdout) : undefined
      },
    },
    refusal: (input, known) => startRefusal(ports(input.folder, new AbortController().signal), input, known, PLATFORM),

    async start({ input, signal, session }, events) {
      const at = ports(input.folder, signal, session)
      const started = await startRun(at, input, allowsCodeTools)
      if ('refused' in started) throw new StartFailed(signal.aborted ? 'abandoned' : 'start')
      const { fetched } = started
      // Spec 0031: with no job id printed, the listing, the worktree and the branch say whether it started.
      const outcome = await startOutcome(at, input, started, PLATFORM, listAll)
      if ('none' in outcome) throw new StartFailed('none')
      if ('unknown' in outcome) throw new StartFailed('claude')
      const { job } = outcome

      const told = (base: string | undefined, installed: string) => {
        const words = `${fetchSentence(fetched)} ${baseSentence(base)} ${installed}`
        return { ...running(job), toMod: startedText(job, input, PLATFORM, words), said: `Job: ${job}. Branch: ${worktreeBranch(input.name)}. ${words}` }
      }
      // The member runs from here on, whatever becomes of the install.
      const broken = told(undefined, notInstalled({ install: 'the install' }))
      events.runs(broken)
      events.state('working')
      return installAfterStart(at, input, PLATFORM).then(
        ({ base, sentence }) => told(base, sentence),
        () => broken,
      )
    },
  }
}
