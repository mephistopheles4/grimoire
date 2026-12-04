// The fixed words of the Brigade service (docs/spec/0017-brigade-service.md,
// S3.9): every refusal and every reason a member failed for comes from here or
// from the mod's own lists in ../start.ts and ../send.ts. Nothing here quotes an
// input, a path or an error.

import { NOT_STARTED } from '../start.ts'
import { MAY_HAVE_RUN } from '../start-run.ts'

export const REFUSALS = {
  stranger: 'this connection gave the id of a member the service does not know',
  callerEnded: 'you are a member that has ended or is being stopped, so you may only call status',
  subagent: 'a subagent may not call this, only the conversation it belongs to',
  codexForm: 'Codex sent this call in a form that this version of grimoire does not know, so nothing was done. Tell the owner that grimoire has to be updated',
  codexMember: 'this chat is that of a member the service started, or a fork of it, so it is no lead',
  olderService: 'an older version of the Brigade service still runs, and it cannot tell a Codex chat from a helper agent of it, so nothing was done. It makes way for the newer one once its members have ended: ask again then',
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
  trust: "folder: the owner has not trusted this exact folder in Antigravity. They must open it in Antigravity's terminal and trust it, or add it as a project in the Antigravity app",
  trustUnread: "folder: neither Antigravity's list of trusted folders nor its projects could be read, so no folder passes",
  codexTrust: 'folder: the owner has not trusted this exact folder in Codex. They must open it in Codex and trust it',
  codexUnread: "folder: Codex's settings file is missing or in a form the service does not read, so no folder passes",
  codexUnset: "harness: the service's settings file names no usable command for codex. The owner must install the adapter and name it there, as grimoire's README says",
  codexShape: "harness: the command for codex is not a program and one full path, that of the adapter's file",
  codexAdapter: "harness: the adapter's file in the command for codex is not there, or is inside the folder",
  codexProgram: 'harness: Codex itself was not found as a program on the PATH of the service, outside the folder. On Windows a .cmd launcher does not count',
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

const damaged = (file: string) => `the ${file} on disk failed its check, so it was neither used nor changed: the owner can mend or delete it`

/** Why a lead's state could not be read or changed (docs/spec/0020-brigade-panel-antigravity.md, S3). The mod's own rules have words of their own. */
export const LEAD_REFUSALS = {
  roster: damaged('roster'),
  ticks: damaged('list of ticked to-dos'),
  decisions: damaged('decision log'),
  marks: damaged("list of the owner's marks"),
  unwritten: 'it could not be written, so nothing was kept',
  workspace: 'workspace: not a plain absolute local path of at most 260 characters',
  todo: 'that to-do is done or not in the roster',
  entry: 'that entry is not in the decision log',
  changed: 'what is to review has changed since: look again',
  marksFull: 'no more marks fit without losing one that still counts',
  level: 'level: 1, 2 or 3',
  levelUnwritten: 'the level could not be written, so it is 1, whatever the decision log says: set it again',
} as const

/** A refusal as a model and a page are told it. The page knows one of them by these words. */
export const refusalText = ({ refused, more }: { refused: string; more?: string }): string => `Refused: ${refused}${refused.endsWith('.') ? '' : '.'}${more ? ` ${more}` : ''}`

/** Why a tool for the panel, or one of the panel itself, was refused (S6). */
export const PANEL_REFUSALS = {
  input: 'input: it holds something this tool does not take',
  noConversation: 'this call names no conversation, so there is no lead to keep it for',
  ownerOnly: 'only the Brigade panel may call this, when the owner presses something there',
  key: 'this page of the Brigade panel is no longer known: close the panel and open it again',
  lead: 'lead: none of the leads the panel shows, or not the conversation this call comes from',
  unread: 'its input is longer than the panel shows at first: load the whole input before you allow it',
  unproven: 'the buttons work once the lead has used Brigade in this chat',
  changed: 'Codex has changed how it marks calls, so the buttons are off and the level is 1. Update grimoire. Until then, tell the lead in the chat',
  action: 'action: read or flag with one or two ids, unflag with ids, or mark_all_read with the digest that was shown',
  unkept: 'the choice could not be written, so it is as it was',
  notInBrowser: 'the Brigade panel in a browser has no such tool',
  onlyDown: 'in a browser the level only goes down and takes no goal, so it is as it was',
  noChat: 'this member has no chat that the Codex app on this computer can open',
  unopened: 'the Codex app could not be opened on this machine',
} as const

/** What names the place of the Brigade panel, by the app it stands in. */
export const APP_WORDS = {
  antigravity: {
    opens: 'Opens the Brigade panel in the side pane, where the owner sees your roster, its pull requests, your decisions and the autonomy level. Takes no input. The answer says in one line what waits there.',
    byHand: "Open Brigade from the side pane's + menu if it did not open automatically.",
  },
  codex: {
    opens: 'Opens the Brigade panel beside this chat, where the owner sees your roster, its pull requests, your decisions and the autonomy level. Takes no input. The answer says in one line what waits there. Each call leaves a page in the chat, so call it once.',
    byHand: "If Brigade does not stand beside this chat, the owner can press Expand on it in the chat, or open it from the app's own list.",
  },
} as const

/** What the owner is told of a browser that was to open on the Brigade panel (docs/spec/0021-brigade-panel-browser.md, S3.2 and S3.5). */
export const WEB_SAYS = {
  opened: 'Opened the Brigade panel in your browser.',
  failed: 'The browser could not be opened on this machine.',
  unsupported: 'The browser panel works on Windows only for now.',
} as const

/** Why the mod of a Claude Code lead, or a press for one, was refused (docs/spec/0021-brigade-panel-browser.md, S5). */
export const SEAT_REFUSALS = {
  client: 'only the Brigade mod of a Claude Code session may ask for this',
  session: 'session: not an id that a Claude Code session can have in the panel',
  taken: 'This session still has an earlier seat. Try again in 15 seconds.',
  seat: 'seat: this connection has none with that key',
  state: 'input: not what the Brigade mod sends',
  refused: "the lead's session does not take that press",
  /** The panel says this as it is. */
  unheard: "The lead's session did not answer, so nothing changed.",
} as const

/** The refusals of the panel's mic buttons (GRIM-111, S5). */
export const MIC_REFUSALS = {
  command: 'command: mute, unmute or stop',
  noFolder: 'Incantation has not run on this machine, so there is no mic to command',
  unwritten: 'the command could not be written',
  unstopped: 'Incantation did not answer, so the mic may still be open',
} as const

/** The refusals of the code tools (S6). */
export const CODE_REFUSALS = {
  input: 'input: file; for a symbol also line (a whole number from 1), symbol, and optionally occurrence (a whole number from 1); for a rename also new_name',
  off: 'the code tools are off in the settings',
  fullPath: 'file: your session has no worktree of its own, so give the full path',
  notLocal: 'file: not a plain path on this machine, which is a drive letter and a folder on Windows, and starts with one / elsewhere',
  elsewhere: "file: a link leads it off this machine's local disks, where the code tools stay",
  file: 'file: no file is there',
  noCheckout: 'file: no folder above it is a git checkout',
  untrusted: "nothing was changed, because your app's own list of trusted folders does not name the file's git checkout. Reading it works. The owner adds it: they open that folder in the app and answer its question about trust",
  noList: 'nothing was changed, because your session may change files of its own worktree alone. Reading works in any',
  language: 'file: neither TypeScript, JavaScript nor Python',
  noMarker: 'the code tools are off for this file: no folder from its own up to the top of its worktree holds a tsconfig.json or a package.json, or for Python a pyproject.toml',
  symbol: 'symbol: not on that line as a whole word, or not that often',
  newName: 'new_name: not an identifier of the language, or only one of it and the symbol starts with #',
  noTypescript: 'no language server for TypeScript is installed, or no TypeScript 6 beside it. install_language_server with typescript installs both',
  noPyright: 'no language server for Python is installed. install_language_server with python installs it',
  noPython: "Python's language server is not started while the service's tools folder holds something named no-python, with any ending",
  installLanguage: 'language: typescript or python, and no other input',
  installing: 'a language server is being installed: ask again when that is done',
  noNpm: 'the Node that runs the service has no npm beside it, so nothing was installed: tell the owner',
  npmFailed: 'npm could not install it, and a language server that worked before still does: ask again later, and tell the owner when it fails again',
  npmStopped: 'npm was stopped before it was done, so no language server for that language is installed now: ask again',
  busy: 'as many language servers are working as may run: ask again later',
  slow: 'the language server took too long, so nothing was changed or answered: ask again, for it goes on working',
  ended: 'the language server ended before it answered',
  refused: 'the language server cannot do this here',
  definition: 'nothing was changed: a rename from here would not reach the symbol itself, for it, or one it overrides or implements, is defined in another project of the worktree, or it gets this name at an export. Ask there',
  outside: 'an edit is in a file outside the worktree, or in a link, so nothing was changed',
  unfit: 'an edit does not fit the text of its file, so nothing was changed',
  unwritten: 'a file could not be written, so every file is as it was',
  halfWritten: 'a file could not be written, and not every other could be put back: look at what changed',
} as const

/** Why a member failed. */
export const FAILED = {
  start: 'the harness did not start it',
  abandoned: 'the call was interrupted before the harness started it',
  claude: NOT_STARTED,
  signIn: 'the harness did not start it: the owner may have to sign in to it',
  model: 'its harness does not offer that model',
  effort: 'its harness does not offer that effort for that model',
  unset: 'its harness did not take the model or the effort',
  mode: 'its harness did not take the mode its members start in',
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
  /** What the caller is told after the reason. No record and no log has it. */
  more?: string
  constructor(reason: FailedReason, more?: string) {
    super(reason)
    this.reason = reason
    this.more = more
  }
}
