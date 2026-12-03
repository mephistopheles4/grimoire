// The fixed words of the Brigade service (docs/spec/0017-brigade-service.md,
// S3.9): every refusal and every reason a member failed for comes from here or
// from the mod's own lists in ../start.ts and ../send.ts. Nothing here quotes an
// input, a path or an error.

import { NOT_STARTED } from '../start.ts'
import { MAY_HAVE_RUN } from '../start-run.ts'

export const REFUSALS = {
  stranger: 'this connection gave the id of a member the service does not know',
  callerEnded: 'you are a member that has ended or is being stopped, so you may only call status',
  leadOnly: "only a lead may call this, never a member's connection",
  member: 'member: not the id or the name of a member',
  notYours: 'you did not start that member and did not take it over',
  message: 'message: not text, or empty',
  decision: 'decision: allow or deny',
  harness: 'harness: not one this service can start',
  input: 'input: exactly harness, name, repository, issue, model, effort, lead and folder, and optionally note',
  config: "service: the Brigade service runs with another Claude Code config folder than this session's. It ends ten minutes after the last session with the plugin closes, when no member needs it",
  account: "service: the Brigade service runs with another Claude API key, gateway or provider setting than this session's, so the member would work under another account. The service ends ten minutes after the last session with the plugin closes, when no member needs it",
  depth: 'members are nested as deep as the limit allows',
  full: 'as many members are live as the limit allows',
  name: 'name: a live member already has this name',
  record: 'the dispatch record could not be written',
  trust: 'folder: Antigravity does not trust this exact folder. The owner must open it once in Antigravity and trust it',
  trustUnread: "folder: Antigravity's list of trusted folders could not be read, so no folder passes",
  program: "harness: its command is not a program the service can run, or is one inside the folder",
  closing: 'the service is ending',
  ended: 'that member has ended',
  notHeld: 'an earlier run of the service started that member, and this one cannot reach it',
  byHarness: 'a Claude Code member takes no message and gives no text through this service',
  held: 'as many messages are held for that member as the limit allows',
  cold: 'that member has been idle for over an hour, so a message makes it read its whole context again: stop it and start a new one, or make the first line COLD WAKE: <reason>',
  request: 'request: no waiting request has this id',
  cut: 'the end of its input was not kept, so nobody can read all of it: it can only be denied',
  noOption: 'the request offers no option that gives this answer once, so it still waits',
  leadConnected: "that member's lead is still connected",
  service: MAY_HAVE_RUN,
} as const

/** Why a member failed. */
export const FAILED = {
  start: 'the harness did not start it',
  abandoned: 'the call was interrupted before the harness started it',
  claude: NOT_STARTED,
  signIn: 'the harness did not start it: the owner may have to sign in to it',
  base: "origin's default branch is not known in the folder: git remote set-head origin --auto sets it",
  worktree: 'its worktree could not be made',
  turn: 'a turn of it broke off with an error',
  crash: 'the service ended while it ran',
  send: 'a message could not be handed to it',
  stop: 'it could not be stopped cleanly',
  ended: 'its program ended by itself',
} as const

export type FailedReason = keyof typeof FAILED

/** Why a start failed once its record was written. */
export class StartFailed extends Error {
  reason: FailedReason
  constructor(reason: FailedReason) {
    super(reason)
    this.reason = reason
  }
}
