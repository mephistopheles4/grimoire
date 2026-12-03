// Claude Code members (docs/spec/0017-brigade-service.md, S5): background sessions
// of Claude Code's own, which go on without the service. Claude Code's folder trust
// decides where one may start, and its own permission prompts are not relayed.

import { baseSentence, fetchSentence, installAfterStart, notInstalled, startAnswer, worktreeBranch } from '../start.ts'
import { startedJob, startRefusal, startRun } from '../start-run.ts'
import type { Adapter } from './members.ts'
import { nodePorts, PLATFORM, programPath } from './ports.ts'
import { run } from './processes.ts'
import type { RunOptions } from './processes.ts'
import { StartFailed } from './words.ts'

const RUN_MS = 15000

/**
 * What tells a program which Claude Code session it belongs to, and the variable that
 * turns the folder trust check off. The service has these from whichever session
 * started it, which is not the one that calls now.
 */
const OF_A_SESSION = [
  'CLAUDECODE', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_LAUNCHED_BY_SESSION_IDS', 'CLAUDE_CODE_CHILD_SESSION', 'CLAUDE_CODE_CHILD_NOTES_DIR',
  'CLAUDE_CODE_BRIDGE_SESSION_ID', 'CLAUDE_CODE_HOST_SESSION_ID', 'CLAUDE_CODE_MESSAGING_SOCKET', 'CLAUDE_CODE_MESSAGING_TOKEN', 'CLAUDE_JOB_DIR',
  'CLAUDE_PID', 'CLAUDE_PROJECT_DIR', 'CLAUDE_PLUGIN_ROOT', 'CLAUDE_PLUGIN_DATA', 'CLAUDE_CODE_SESSION_KIND', 'CLAUDE_CODE_SESSION_ACCESS_TOKEN',
  'CLAUDE_CODE_SANDBOXED',
]

/** The environment of a program run for one session, or for none. */
const envFor = (session?: string): RunOptions['env'] => ({
  ...Object.fromEntries(OF_A_SESSION.map(name => [name, undefined])),
  ...(session ? { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: session } : {}),
})

/** `runs` is for a test, which has no Claude Code. */
export function claudeAdapter(runs: typeof run = run): Adapter {
  // The signal ends the install and keeps `claude` from running. It cuts no run off: a `claude` that was may have made its session.
  const ports = (folder: string, signal: AbortSignal, session?: string) => ({
    ...nodePorts(folder, signal),
    run: (argv: string[], init: Partial<RunOptions>) => runs(argv, { timeoutMs: RUN_MS, ...init, env: { ...envFor(session), ...init.env } }),
  })

  async function stopJob(job: string) {
    const claude = programPath('claude', process.cwd())
    return 'value' in claude ? runs([claude.value, 'stop', job], { timeoutMs: RUN_MS, env: envFor() }) : undefined
  }

  const running = (job: string) => ({
    job,
    async stop() {
      if ((await stopJob(job))?.exitCode !== 0) throw new StartFailed('stop')
    },
  })

  return {
    outlives: running,
    stopJob,
    refusal: (input, known) => startRefusal(ports(input.folder, new AbortController().signal), input, known, PLATFORM),

    async start({ input, signal, session }, events) {
      const at = ports(input.folder, signal, session)
      const started = await startRun(at, input)
      if ('refused' in started) throw new StartFailed(signal.aborted ? 'abandoned' : 'start')
      const { ran, fetched } = started
      const job = startedJob(ran, input, PLATFORM)
      if (!job) throw new StartFailed('claude')

      const told = (base: string | undefined, installed: string) => {
        const words = `${fetchSentence(fetched)} ${baseSentence(base)} ${installed}`
        return { ...running(job), toMod: startAnswer(ran, input, PLATFORM, words), said: `Job: ${job}. Branch: ${worktreeBranch(input.name)}. ${words}` }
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
