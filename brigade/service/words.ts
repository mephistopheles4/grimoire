// The fixed words of the Brigade service (docs/spec/0017-brigade-service.md,
// S3.9): every refusal and every reason a member failed for comes from here or
// from the mod's own lists in ../start.ts and ../send.ts. Nothing here quotes an
// input, a path or an error.

import { NONE_STARTED, NOT_STARTED } from '../start.ts'
import { MAY_HAVE_RUN } from '../start-run.ts'

export const REFUSALS = {
  stranger: 'this connection gave the id of a member the service does not know',
  callerEnded: 'you are a member that has ended or is being stopped, so you may only call status',
  subagent: 'a subagent may not call this, only the conversation it belongs to',
  codexForm: 'Codex did not say which chat this call comes from, or whether it is a helper agent of it, so nothing was done. Tell the owner that grimoire may have to be updated',
  leadOnly: "only a lead may call this, never a member's connection",
  member: 'member: not the id or the name of a member',
  notYours: 'you did not start that member and did not take it over',
  message: 'message: not text, or empty',
  decision: 'decision: deny, with a reason, or owner, to pass it to the owner',
  leadAllows: "Only the owner allows a member's request. Deny it with a reason, or pass it to the owner",
  ownerOnly: "only the owner answers an entry on the owner's list",
  notKept: "the input of this entry was not kept after the service restarted, so it cannot be shown or allowed: it can only be left",
  reason: 'reason: what the member should do instead, 1 to 500 characters in one paragraph',
  noReason:
    "reason: missing; give what the member should do instead, 1 to 500 characters in one paragraph. If your tool list shows no reason for answer, it is an older Brigade service's list: reconnect the Brigade server (in Claude Code, /mcp) to list the tools again",
  note: 'note: text of at most 300 characters',
  entryDecision: 'decision: allow or leave',
  entry: "entry: not on the owner's list of a member this lead leads",
  noPass: 'its input was cut when held, or names no raw input, so no pass can cover it: it can only be left',
  harness: 'harness: not one this service can start',
  input: 'input: exactly harness, name, repository, issue, model, effort, lead and folder, and optionally note',
  config: "service: the Brigade service runs with another Claude Code config folder than this session's. It ends ten minutes after the last session with the plugin closes, when no member needs it",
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
  // A session that left asks to rejoin (docs/spec/0038-brigade-rejoin.md).
  rejoinInput: 'member: the id or the name of a member, at most 80 characters',
  rejoinLive: 'member: that member is live, so it has not left the brigade',
  rejoinHelper: 'member: a helper, started by another member, cannot rejoin',
  rejoinTied: 'member: a session has rejoined as that member: ask again once its tie ends',
  rejoinLiveCaller: 'you are a live member, so you have not left the brigade',
  rejoinOwn:'you may ask to rejoin only as the member whose worktree or id you connected with',
  rejoinOpen: 'you already have a request open: call rejoin for that member to learn its answer',
  rejoinTiedCaller: 'you have rejoined as another member: end that tie first',
  rejoinFull: 'as many sessions ask to rejoin as the limit allows',
  admitDecision: 'decision: allow or refuse',
  admitRequest: 'request: no open request to rejoin has this id',
  admitAsker: 'the connection that asked to rejoin cannot decide it',
  admitAllow: 'only the lead that steered that member when it ended may allow, and only while one request is open: refuse it, or leave it to the owner',
  notRejoined: 'You are not a rejoined member. Call rejoin first',
  reportText: 'text: at most 20,000 characters',
  rejoinSends: 'messages to a rejoined member are switched off until the owner turns them on',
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
  lead: 'lead: none of the leads the panel shows, or not the conversation this call comes from',
  unread: 'its input is longer than the panel shows at first: load the whole input before you allow it',
  action: 'action: read or flag with one or two ids, unflag with ids, or mark_all_read with the digest that was shown',
  unkept: 'the choice could not be written, so it is as it was',
  notInBrowser: 'the Brigade panel in a browser has no such tool',
  browserAllow: 'the Brigade panel in a browser cannot allow: a model can drive that page. Allow it from the pane or the panel in the app',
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

/** What the owner is told of the Incantation page in a browser, and on it (docs/spec/0028-voice-page-in-a-browser.md). */
export const VOICE_PAGE_SAYS = {
  opened: 'Opened the Incantation page in your browser.',
  failed: 'The browser could not be opened on this machine.',
  unsupported: 'The Incantation page works on Windows only for now. The mic band in the chat has the same switches.',
  notSetUp: 'Incantation is not set up on this computer yet. Type /incantation install in the chat.',
  unmuted: 'That could not be passed on. Use the mic band in the chat.',
  unstopped: 'Incantation did not answer, so the mic may still be open. Look in the chat.',
  tool: 'The Incantation page has no such tool here.',
} as const

/** What a phone is told (docs/spec/0034-incantation-from-a-phone.md, S7.8): fixed lines only. */
export const PHONE_SAYS = {
  name: 'A name may hold only letters, digits, spaces and hyphens, up to 32 characters, and may not be "owner", "the owner" or "you", nor look like them.',
  /** A name that is the owner's display name (docs/spec/0034-incantation-from-a-phone.md, S6.8.4). */
  ownerName: 'That is the name of the person at the computer. Pick another one. If this is your own phone, join with another name or none, and mark it as yours at the computer.',
  full: 'As many phones have joined as this computer takes. Ask the owner to disconnect one.',
  code: 'That is not the code. Scan the QR code on the computer again, or type the code it shows.',
  tries: 'Too many wrong codes from this phone. Wait a minute, then scan the QR code on the computer again.',
  call: 'The Incantation page has no such call on a phone.',
  unmute: 'Unmute the mic at the computer.',
  noSocket: 'This phone lost its line to the computer. Press Use this phone again.',
  voiceOff: 'Voice is off. Start it in a chat at the computer.',
  failed: 'The computer did not answer. Try again.',
} as const

/** What the popup says of a display name it did not save (docs/spec/0034-incantation-from-a-phone.md, S6.8). */
export const OWNER_NAME_SAYS = {
  name: PHONE_SAYS.name,
  guest: 'That is how guests with no name are shown. Pick another one.',
  taken: 'Someone who joined goes by that name. Pick another one, or turn Multiplayer off, save, and turn it on again.',
} as const

/** Why the mod of a Claude Code lead, or a press for one, was refused (docs/spec/0021-brigade-panel-browser.md, S5). */
export const SEAT_REFUSALS = {
  client: 'only the Brigade mod of a Claude Code session may ask for this',
  session: 'session: not an id that a Claude Code session can have in the panel',
  seat: 'seat: this connection has none with that key',
  state: 'input: not what the Brigade mod sends',
  /** A heard line from any mod but the one whose chat holds voice (docs/spec/0035-voice-page-shows-who-said-what.md, S3.3). */
  holder: 'heard: this connection and chat do not hold voice',
  refused: "the lead's session does not take that press",
  level: "the lead's level or goal is not what you set: look again",
  /** The panel says this as it is. */
  unheard: "The lead's session did not answer, so nothing changed.",
} as const

/** The refusals of the pane's key and its presses (docs/spec/0033-brigade-permission-policy.md, S5.2). */
export const PANE_KEY_REFUSALS = {
  given: 'this connection was given its key already, and gets none again',
  noKey: 'this connection holds no key, so its presses count for nothing',
  nonce: 'nonce: not one the service gave this connection, or one used already',
  mac: 'the press is not signed with this connection\'s key over what the service holds',
  decision: 'decision: allow or deny for a held request, allow or leave for an entry',
  item: 'that request or entry is not waiting on the owner among your members',
  input: 'input: not what the Brigade mod sends',
} as const

/** The refusals of the panel's mic buttons (GRIM-111, S5). */
export const MIC_REFUSALS = {
  command: 'command: mute, unmute or stop',
  noFolder: 'Incantation has not run on this machine, so there is no mic to command',
  unwritten: 'the command could not be written',
  unstopped: 'Incantation did not answer, so the mic may still be open',
} as const

/** A refusal in fixed words, from anywhere below a call. `more` goes to the caller alone, and into no record or log. */
export class Refused extends Error {
  readonly more?: string
  constructor(why: string, more?: string) {
    super(why)
    this.more = more
  }
}
export const refuse = (why: string, more?: string): never => {
  throw new Refused(why, more)
}

/** The refusals of the code tools (S6). */
export const CODE_REFUSALS = {
  input: 'input: file; for a symbol also line (a whole number from 1), symbol, and optionally occurrence (a whole number from 1); for a rename also new_name; for code_symbol also kind, one of those it lists; for code_find file and name alone; for code_diagnostics optionally fixes (true or false); for code_fix title, and for the fix of a problem both its line and its column; for code_move new_path',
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
  leftOut: 'file: nothing was changed, because the code tools fix and move no file in a folder that they leave out, such as node_modules, or one whose name starts with a dot. Reading it works',
  newPath: 'new_path: the file can move only to a full path, or one from the top of your own worktree, in the same project, with an ending of the same language. No link may lead out of the checkout there, and no folder of it may be one that the code tools leave out, such as node_modules, one whose name starts with a dot, or a checkout of its own',
  taken: 'new_path: something is there already, so nothing was moved',
  noMove: 'nothing was moved, because the language server for this language does not say which imports a moved file changes',
  notOffered: 'nothing was changed, because the language server offers no fix with that title there',
  noProblem: 'nothing was changed, because no problem starts at that line and column. code_diagnostics with fixes lists them',
  stale: 'nothing was changed, because a file has changed since the language server was given it: ask again',
  notGiven: 'nothing was changed, because it would also change a file that the language server was not given: one outside the project, one too large, or a settings file',
  noTypescript: 'no language server for TypeScript is installed, or no TypeScript 6 beside it. install_language_server with typescript installs both',
  noPyright: 'no language server for Python is installed. install_language_server with python installs it',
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

/** What the service tells a member and its lead of a permission request (docs/spec/0033-brigade-permission-policy.md, S4 and S5.3). */
export const POLICY_SAYS = {
  /** The reason of a request the lead passed to the owner. */
  passed: 'Your lead passed this to the owner, who may be away. Go on with what does not need it. You will get a message if the owner allows it.',
  /** The reason of a request nobody answered. */
  timedOut: 'Nobody answered within 5 minutes, so this did not run. Go another way, or stop and say in your report what you need.',
  /** The reason of the owner's own Deny. */
  ownerDenied: 'The owner denied this. Go another way, or stop and say in your report what you need.',
  /** An ACP member's next message after a denial: the title is its own, the reason is the lead's or one above. */
  denied: (title: string, reason: string, isLeads: boolean) => (isLeads ? `Your lead denied ${title}. Its reason, in its own words: ${reason}` : `${title} was denied. ${reason}`),
  /** What a Claude Code member reads as its call's result when its lead passed the request to the owner. The service can send it no message, so the owner's later allow runs only when it makes the call again. */
  passedHere: 'Your lead passed this to the owner, who may be away. Go on with what does not need it. If you need it later, make the same call again: it runs if the owner has allowed it by then.',
  /** A Claude Code member's result of the call it was denied (S4.3): the lead's reason marked as its own words, or the service's or the owner's words. */
  deniedHere: (reason: string, isLeads: boolean) => (isLeads ? `Your lead denied this. Its reason, in its own words: ${reason}` : reason),
  allowed: (title: string) => `The owner allowed ${title}. Run it again now.`,
} as const

/** What a lead that names no conversation is told, once, of members whose lead has gone (S3.6). */
export const leftToTakeBack = (names: readonly string[]): string =>
  `These members lost their lead when the app or the Brigade service restarted: ${names.join(', ')}. The service cannot tell which chat started each, so some may be another chat's. Take back each one you started with take_over; its helpers come back with it. Until you do, you see none of their permission requests.`

/** What the lead's `restart` tool says (spec 0017, S3.14): what a restart now would end, before the owner says to. */
export const RESTART_SAYS = {
  /** Beside `initialize` while a restart waits. */
  waits: (version: string, newer: string | undefined): string =>
    `A newer version of the Brigade service${newer ? `, ${newer},` : ''} is installed, and this one, ${version}, goes on serving: its restart waits until no member is live. The restart tool says what restarting now would end; restart only on the owner's word.`,
  none: (version: string): string => `The Brigade service is version ${version}, and no newer copy of the plugin has asked it to restart. Nothing to restart.`,
  ends: (ending: readonly { name: string; hasUnread: boolean }[], starts: number, open: number): string => {
    const unread = ending.filter(({ hasUnread }) => hasUnread).map(({ name }) => name)
    return [
      ending.length > 0 ? `It ends these members, and each loses its lead: ${ending.map(({ name }) => name).join(', ')}.` : 'It ends no member.',
      ...(unread.length > 0 ? [`What these wrote that no lead has read is lost: ${unread.join(', ')}.`] : []),
      ...(starts > 0 ? [`It cuts ${starts === 1 ? 'a start' : `${starts} starts`} under way.`] : []),
      ...(open > 0 ? [`${open === 1 ? 'A call' : `${open} calls`} not answered yet ${open === 1 ? 'gets an error and is' : 'get an error and are'} not sent again.`] : []),
      'A page it serves in a browser, the Incantation page or the Brigade panel, stops working until it is reloaded.',
    ].join(' ')
  },
  ask: (version: string, newer: string | undefined, ends: string): string =>
    `The Brigade service is version ${version}, and ${newer ? `version ${newer}` : 'a newer version'} is installed. Nothing restarts until you call restart again with confirm yes. ${ends} Tell the owner this, and confirm only on their own words.`,
  now: (newer: string | undefined, ends: string): string =>
    `The Brigade service restarts now${newer ? ` as version ${newer}` : ''}. ${ends} Your next call reaches the new service.`,
} as const

/** Why a member failed. */
export const FAILED = {
  start: 'the harness did not start it',
  abandoned: 'the call was interrupted before the harness started it',
  claude: NOT_STARTED,
  none: NONE_STARTED,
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
