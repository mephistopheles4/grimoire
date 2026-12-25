// What a service leaves out of the environment it was started with (docs/spec/brigade-service/03-modules.md). It has the
// environment of whichever program started it, serves every session until it ends, and hands that environment to each program
// it runs. So what belongs to the starting program alone goes once, before the service does anything (GRIM-721). What one
// program must not get and another may is left out where it is run.

import { MEMBER_VARIABLE } from './names.ts'

/**
 * What tells a program which Claude Code session or which member it belongs to, and the
 * variable that turns the folder trust check off.
 */
const OF_A_SESSION: ReadonlySet<string> = new Set([
  'CLAUDECODE', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_LAUNCHED_BY_SESSION_IDS', 'CLAUDE_CODE_CHILD_SESSION', 'CLAUDE_CODE_CHILD_NOTES_DIR',
  'CLAUDE_CODE_BRIDGE_SESSION_ID', 'CLAUDE_CODE_HOST_SESSION_ID', 'CLAUDE_CODE_MESSAGING_SOCKET', 'CLAUDE_CODE_MESSAGING_TOKEN', 'CLAUDE_JOB_DIR',
  'CLAUDE_PID', 'CLAUDE_PROJECT_DIR', 'CLAUDE_PLUGIN_ROOT', 'CLAUDE_PLUGIN_DATA', 'CLAUDE_CODE_SESSION_KIND', 'CLAUDE_CODE_SESSION_ACCESS_TOKEN',
  'CLAUDE_CODE_SANDBOXED', MEMBER_VARIABLE,
])
/** Single git settings, as `git -c` hands them to the programs it starts (GRIM-713). */
const OF_ONE_SETTING = /^GIT_CONFIG_(PARAMETERS|COUNT|(KEY|VALUE)_\d+)$/i
/** A session's GitHub App settings: each member's harness takes its own from its own settings (GRIM-543). */
const OF_AN_APP = /^GH_APP_/i

/** Takes out of a service's environment what belongs to the program that started it. */
export function leaveOutStarter(env: NodeJS.ProcessEnv): void {
  for (const name of Object.keys(env)) if (OF_A_SESSION.has(name.toUpperCase()) || OF_ONE_SETTING.test(name) || OF_AN_APP.test(name)) delete env[name]
}
