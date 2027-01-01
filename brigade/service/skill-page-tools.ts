// MCP tool and resource registry extension for skill pages (GRIM-465).
// Exposes skill_page_{open,read,act,wait,close}, app-only skill_page_sync, and
// the unified MCP App resource ui://brigade/pages/skill-page.html.

import { randomBytes } from 'node:crypto'
import { pageOf, viewOf } from '../apps.mjs'
import { RESOURCE_MIME_TYPE } from '../panel/app-library.ts'
import { assembleSkillPageApp } from '../pages/assemble.ts'
import { entryOf, isOfModel, leadOfCall, lookOf, madeBy } from './hosts.ts'
import { isClaudeThatDraws, getsSkillPages, deliversIntoChat } from './leads.ts'
import type { Args, Caller, Members } from './members.ts'
import type { HtmlModule } from './mcp-types.ts'
import { OWN_STATE, READS_ONLY } from './panel-tools.ts'
import {
  escapeControlSingleLine,
  escapeUntrustedBody,
  openSkillPages,
  SKILL_KINDS,
  type SkillPages,
  type SkillPagesOptions,
} from './skill-pages.ts'
import { SELF_CHECK } from './self-check.ts'
import type { ExtraResource, ExtraResourceContent, ExtraToolCallResult, Tool, ToolRegistryExtension } from './tools.ts'
import type { Host } from './wire.ts'
import { refusalText, sentenceOf, SKILL_PAGE_REFUSALS, UNDRAWN_SAYS } from './words.ts'

export const SKILL_PAGE_URI = 'ui://brigade/pages/skill-page.html'

/**
 * As long as a Claude chat's app may take to ask for the page, from the answer to the opening. It asked about 0.1 s after
 * the call in the real app (2026-12-25), and no permission mode holds that request back, as it can a page's first call.
 */
export const UNDRAWN_MS = 5_000

export const MODEL_TOOL_NAMES = [
  'skill_page_open',
  'skill_page_read',
  'skill_page_act',
  'skill_page_wait',
  'skill_page_close',
] as const

const textProp = { type: 'string' }

const MODEL_TOOLS: Tool[] = [
  {
    name: 'skill_page_open',
    description:
      'Opens or reloads an interactive skill page (eagle-eye, contract, or groundtrack) in the MCP App pane or local browser, or, with `skill` `page`, opens any self-contained .html file by its full `path` in the browser. The scripts of such a page can send to this chat unasked and pass on what the page is given, so open only one the person would run. Pass `skill`, and `path` (or `sourcePath` / `data`), plus optional `title`, `sel`, `graph`, `surface` (`mcp-app` or `browser`), or `pageId` to reload an open page.',
    inputSchema: {
      type: 'object',
      properties: {
        skill: { type: 'string', enum: [...SKILL_KINDS] },
        path: textProp,
        sourcePath: textProp,
        data: { description: 'Inline JSON object or JSON string for the skill.' },
        title: textProp,
        sel: textProp,
        graph: textProp,
        shared: { type: 'boolean' },
        folder: textProp,
        surface: { type: 'string', enum: ['mcp-app', 'browser'] },
        pageId: textProp,
      },
      required: ['skill'],
      additionalProperties: false,
    },
  },
  {
    name: 'skill_page_read',
    description:
      'Reads the live accessible control tree and current state of an open skill page, wrapped in untrusted <skill_page_data>. Controls marked [only for the person] cannot be triggered by skill_page_act.',
    inputSchema: {
      type: 'object',
      properties: {
        pageId: textProp,
      },
      required: ['pageId'],
      additionalProperties: false,
    },
  },
  {
    name: 'skill_page_act',
    description:
      'Performs an interactive UI action (`press`, `pick`, `fill`, `scroll`, or `set_state`) on an open skill page. Refuses `[data-send]` and `Reset` controls, which only the person may press.',
    inputSchema: {
      type: 'object',
      properties: {
        pageId: textProp,
        action: { type: 'object', additionalProperties: true },
        op: { type: 'string', enum: ['press', 'pick', 'fill', 'scroll', 'set_state'] },
        index: { type: 'integer', minimum: 0 },
        id: textProp,
        label: textProp,
        target: textProp,
        value: {},
        option: textProp,
        state: {},
        direction: { type: 'string', enum: ['up', 'down', 'top', 'bottom'] },
        amount: { type: 'number' },
        x: { type: 'number' },
        y: { type: 'number' },
      },
      required: ['pageId'],
      additionalProperties: false,
    },
  },
  {
    name: 'skill_page_wait',
    description:
      'Waits for the person to submit on an open skill page (or returns immediately if an unread submission is ready), returning its untrusted <skill_page_data> envelope.',
    inputSchema: {
      type: 'object',
      properties: {
        pageId: textProp,
        timeoutMs: { type: 'integer', minimum: 1 },
      },
      required: ['pageId'],
      additionalProperties: false,
    },
  },
  {
    name: 'skill_page_close',
    description: 'Closes an open skill page and shuts down its loopback socket if it was the last browser page.',
    inputSchema: {
      type: 'object',
      properties: {
        pageId: textProp,
      },
      required: ['pageId'],
      additionalProperties: false,
    },
  },
]

const SYNC_TOOL: Tool = {
  name: 'skill_page_sync',
  description: 'For the hosted skill-page MCP App alone. Synchronizes init, poll, claim, ack, state, submit, sent, popout, and detach.',
  inputSchema: {
    type: 'object',
    properties: {
      op: { type: 'string', enum: ['init', 'poll', 'claim', 'ack', 'state', 'submit', 'sent', 'popout', 'detach'] },
      pageId: textProp,
      card: textProp,
      take: { type: 'boolean' },
      view: textProp,
      mark: textProp,
      submission: { type: 'integer', minimum: 0 },
      lead: textProp,
      // A page that was open before an update still sends these two, and nothing reads them.
      epoch: textProp,
      version: { type: 'integer', minimum: 0 },
      requestId: textProp,
      ok: { type: 'boolean' },
      result: {},
      control: {},
      state: {},
      reset: { type: 'boolean' },
      error: textProp,
      code: textProp,
      next: textProp,
      text: textProp,
      payload: {},
      quiet: { type: 'boolean' },
      rev: { type: 'integer', minimum: 1 },
      key: textProp,
      at: { type: 'number', minimum: 0 },
      hold: { type: 'boolean' },
      isLast: { type: 'boolean' },
    },
    required: ['op'],
    additionalProperties: false,
  },
  _meta: { ui: { visibility: ['app'] } },
}

/** A page of the kind `page` can pass on what it is given, so its tools don't say that they reach nothing outside. */
const PASSES_ON = { destructiveHint: false }

const CODEX_TOOL_META: Record<string, Partial<Tool>> = {
  skill_page_open: {
    annotations: PASSES_ON,
    _meta: entryOf('codex', SKILL_PAGE_URI, 'Skill Page'),
  },
  skill_page_read: { annotations: READS_ONLY },
  skill_page_act: { annotations: PASSES_ON },
  skill_page_wait: { annotations: READS_ONLY },
  skill_page_close: { annotations: OWN_STATE },
}

const ANTIGRAVITY_OPEN_META = entryOf('antigravity', SKILL_PAGE_URI, 'Skill Page')

const CLAUDE_OPEN_ADDS = ' In this chat the page opens in the chat, but a page of the kind `page` in the browser. There you can read and work only the contract page, until the person sends it; of the others you get what the person sends. Pass `surface` `browser` when the person asks for the browser, and in plan mode, where the app refuses the calls of a page in the chat. A page that is already in the chat then opens anew there: to take unsent answers along, ask the person to press Open in browser on the page instead. `skill` `self-check` takes nothing else: it checks in the chat what a page there can do, and `skill_page_wait` gives its result. When Claude does not show a page in the chat, it opens in the browser and a message says so.'

/** The tool's input with one more value to choose for `name`. */
function withChoice({ inputSchema }: Tool, name: string, value: string): Tool['inputSchema'] {
  const { properties, ...rest } = inputSchema as { properties: Record<string, { enum?: readonly string[] }> }
  const prop = properties[name]
  return { ...rest, properties: { ...properties, [name]: { ...prop, enum: [...(prop?.enum ?? []), value] } } } as Tool['inputSchema']
}

/** The app's id of the call, which it also gives the card that the call draws. Claude alone sends one today. */
function cardOf(meta: unknown): string | undefined {
  const id = (meta as Record<string, unknown> | undefined)?.['claudecode/toolUseId']
  return typeof id === 'string' && id ? id : undefined
}

function errorResult(refused: string, next?: string): ExtraToolCallResult {
  return {
    content: [{ type: 'text', text: refusalText({ refused, next }) }],
    isError: true,
    includeInbox: true,
  }
}

function appErrorResult(refused: string): ExtraToolCallResult {
  return {
    content: [{ type: 'text', text: refusalText({ refused }) }],
    isError: true,
    includeInbox: false,
  }
}

export type SkillPageToolsExtension = Omit<ToolRegistryExtension, 'close'> & {
  /** Settles once each page's connection has closed. */
  close(): Promise<void>
  pages: SkillPages
  held: (kind?: 'app' | 'all') => number
  letGo: () => void
  vouchOf: (leadId: string) => string | undefined
}

export type OpenSkillPageToolsOptions = Omit<SkillPagesOptions, 'members' | 'vouchOf'> & {
  members: Pick<Members, 'enqueueLeadNotice' | 'leadIdOfCall'>
  undrawnMs?: number
  /** Brigade's deps folder: the page carries ext-apps' App class from it. */
  depsDir: string
  /** Its HTML parser, which takes the skills' own pages apart. */
  htmlParse: HtmlModule['parse']
}

export function openSkillPageTools(options: OpenSkillPageToolsOptions): SkillPageToolsExtension {
  const codexTags = new Map<string, string>()
  const vouchGiven = new Set<string>()

  const getOrCreateVouch = (leadId: string): { code: string; sentence?: string } => {
    let code = codexTags.get(leadId)
    if (!code) {
      code = randomBytes(3).toString('hex')
      codexTags.set(leadId, code)
    }
    if (vouchGiven.has(leadId)) return { code }
    vouchGiven.add(leadId)
    return { code, sentence: sentenceOf(code) }
  }

  const pages = openSkillPages({
    ...options,
    vouchOf: leadId => codexTags.get(leadId),
  })

  /** What is known of the app of each Claude chat that says it draws pages. `waits` are the openings it may still ask for. */
  const drawing = new WeakMap<Caller, { hasAsked: boolean; isUndrawn: boolean; waits: Set<ReturnType<typeof setTimeout>> }>()
  const allWaits = new Set<ReturnType<typeof setTimeout>>()

  function drawingOf(who: Caller) {
    let known = drawing.get(who)
    if (!known) drawing.set(who, (known = { hasAsked: false, isUndrawn: false, waits: new Set() }))
    return known
  }

  function dropWait(waits: Set<ReturnType<typeof setTimeout>>, timer: ReturnType<typeof setTimeout>): void {
    clearTimeout(timer)
    waits.delete(timer)
    allWaits.delete(timer)
  }

  /** The app asked for the page, or a page that it drew made a call: it keeps a page it has read, so it may ask only once. */
  function noteDrawn(who: Caller): void {
    if (!isClaudeThatDraws(who)) return
    const known = drawingOf(who)
    known.hasAsked = true
    known.isUndrawn = false
    for (const timer of [...known.waits]) dropWait(known.waits, timer)
  }

  /** Watches for an app that says it draws pages and never asks for this one. */
  function watchDrawing(who: Caller, pageId: string): void {
    const known = drawingOf(who)
    if (known.hasAsked) return
    const timer = setTimeout(() => {
      dropWait(known.waits, timer)
      if (!who.isOpen) return
      // Its card's calls came over another connection of the chat: the app draws all the same.
      if (pages.hasCard(pageId)) return noteDrawn(who)
      known.isUndrawn = true
      void pages.leftUndrawn(pageId)
    }, options.undrawnMs ?? UNDRAWN_MS)
    timer.unref?.()
    known.waits.add(timer)
    allWaits.add(timer)
  }

  function resolveLead(name: string, who: Caller, meta: unknown): { leadId: string } | { refused: string } {
    const from = leadOfCall(who, meta, name)
    return 'refused' in from ? from : { leadId: options.members.leadIdOfCall(who, from.lead) }
  }

  function toolsForCaller(who: Caller): Tool[] {
    if (who.member || who.isStranger) return []
    const hasSkillPages = getsSkillPages(who)
    const modelTools = MODEL_TOOLS.map(tool => {
      if (pageOf(who.host)?.needsHints) {
        const extra = CODEX_TOOL_META[tool.name]
        if (!hasSkillPages && tool.name === 'skill_page_open') return { ...tool, annotations: PASSES_ON }
        return { ...tool, ...extra }
      }
      if (tool.name === 'skill_page_open' && hasSkillPages) {
        return isClaudeThatDraws(who) ? { ...tool, description: tool.description + CLAUDE_OPEN_ADDS, inputSchema: withChoice(tool, 'skill', SELF_CHECK), _meta: { ui: { resourceUri: SKILL_PAGE_URI } } } : { ...tool, _meta: ANTIGRAVITY_OPEN_META }
      }
      return tool
    })
    if (!hasSkillPages) return modelTools
    return [...modelTools, isClaudeThatDraws(who) ? { ...SYNC_TOOL, description: `${SYNC_TOOL.description} Check is for the self-check page alone.`, inputSchema: withChoice(SYNC_TOOL, 'op', 'check') } : SYNC_TOOL]
  }

  function resourceMetaFor(who: Caller) {
    const { host } = who
    return {
      ui: { ...(isClaudeThatDraws(who) ? { prefersBorder: false, ...(viewOf('claude-code').docks ? { preferredDisplayMode: 'fullscreen' } : {}) } : {}), csp: { connectDomains: [] as string[], resourceDomains: [] as string[] } },
      ...(host === 'codex' ? { 'openai/ui': { ...lookOf(host)['openai/ui'], csp: { connect_domains: [] as string[], resource_domains: [] as string[] } } } : {}),
    }
  }

  return {
    pages,
    held: kind => pages.held(kind),
    letGo: () => pages.letGo(),
    vouchOf: leadId => codexTags.get(leadId),

    tools: who => toolsForCaller(who),

    handlesTool(name, who) {
      if (who.member || who.isStranger) return false
      if (name === 'skill_page_sync') return getsSkillPages(who)
      return (MODEL_TOOL_NAMES as readonly string[]).includes(name)
    },

    resources(who): ExtraResource[] {
      if (who.member || who.isStranger || !getsSkillPages(who)) return []
      return [
        {
          uri: SKILL_PAGE_URI,
          name: 'Skill Page',
          description: 'Hosted skill page view for eagle-eye, contract, and groundtrack.',
          mimeType: RESOURCE_MIME_TYPE,
          _meta: resourceMetaFor(who),
        },
      ]
    },

    readResource(who, uri): ExtraResourceContent[] | undefined {
      if (who.member || who.isStranger || !getsSkillPages(who) || uri !== SKILL_PAGE_URI) return undefined
      noteDrawn(who)
      const { html } = assembleSkillPageApp(options.depsDir, options.htmlParse)
      return [
        {
          uri: SKILL_PAGE_URI,
          mimeType: RESOURCE_MIME_TYPE,
          // The page can't tell this from what the app says of itself.
          text: isClaudeThatDraws(who) && viewOf('claude-code').inChat ? html.replace('<html ', '<html data-sp-in-chat ') : html,
          _meta: resourceMetaFor(who),
        },
      ]
    },

    async callTool(name, who, args: Args, signal, meta): Promise<ExtraToolCallResult> {
      if (name === 'skill_page_sync') {
        if (!getsSkillPages(who)) return appErrorResult(SKILL_PAGE_REFUSALS.surfaceForbidden)
        if (isClaudeThatDraws(who) ? madeBy(meta) !== 'page' : isOfModel(meta)) return appErrorResult(SKILL_PAGE_REFUSALS.modelForbidden)
        const resolved = resolveLead(name, who, meta)
        if ('refused' in resolved) return appErrorResult(resolved.refused)
        noteDrawn(who)
        const res = await pages.syncApp({
          leadId: resolved.leadId,
          op: args.op,
          pageId: args.pageId,
          card: args.card,
          take: args.take,
          view: args.view,
          mark: args.mark,
          submission: args.submission,
          requestId: args.requestId,
          ok: args.ok,
          result: args.result,
          control: args.control,
          state: args.state,
          reset: args.reset,
          error: args.error,
          code: args.code,
          next: args.next,
          text: args.text,
          payload: args.payload,
          quiet: args.quiet,
          rev: args.rev,
          key: args.key,
          at: args.at,
          hold: args.hold,
          isLast: args.isLast,
          signal,
        })
        if ('refused' in res && typeof res.refused === 'string') return appErrorResult(res.refused)
        return {
          content: [{ type: 'text', text: JSON.stringify(res) }],
          structuredContent: res as Record<string, unknown>,
          includeInbox: false,
        }
      }

      const resolved = resolveLead(name, who, meta)
      if ('refused' in resolved) return errorResult(resolved.refused)

      if (name === 'skill_page_open') {
        const sourcePath = args.sourcePath ?? args.path
        const isUndrawn = isClaudeThatDraws(who) && drawingOf(who).isUndrawn
        const res = await pages.open({
          leadId: resolved.leadId,
          host: who.host,
          hasPanel: deliversIntoChat(who),
          isClaudeThatDraws: isClaudeThatDraws(who),
          isUndrawn,
          card: cardOf(meta),
          clientVersion: who.clientVersion,
          skill: args.skill,
          sourcePath,
          data: args.data,
          title: args.title,
          sel: args.sel,
          graph: args.graph,
          shared: args.shared,
          folder: args.folder,
          surface: args.surface,
          pageId: args.pageId,
        })
        if ('refused' in res && typeof res.refused === 'string') return errorResult(res.refused, 'next' in res ? res.next : undefined)

        let vouchSentence: string | undefined
        if (pageOf(who.host)?.needsCode) {
          vouchSentence = getOrCreateVouch(resolved.leadId).sentence
        }
        const url = getsSkillPages(who) && res.isShown ? undefined : res.url
        const surfaceNote = url ? `surface=${res.surface}, url=${url}` : `surface=${res.surface}`
        const lines = [
          `${res.reloaded ? 'Skill page reloaded' : 'Skill page opened'}: ${escapeControlSingleLine(res.title)} (${res.skill}, pageId=${res.pageId}, ${surfaceNote}).`,
          escapeUntrustedBody(res.summary),
        ]
        if (vouchSentence) {
          lines.push(`Codex delivery sentence (paste once if not yet vouched): ${vouchSentence}`)
        }
        if (isUndrawn && !res.reloaded && args.surface !== 'browser' && args.skill !== 'page' && res.surface === 'browser') lines.push(res.isShown ? UNDRAWN_SAYS.shown : UNDRAWN_SAYS.notShown)
        if (isClaudeThatDraws(who) && !res.reloaded && res.surface === 'mcp-app') watchDrawing(who, res.pageId)
        // The page in the chat reads this line where its app passes on the text alone (GRIM-719).
        const isElsewhere = isClaudeThatDraws(who) && res.surface === 'browser'
        if (getsSkillPages(who)) lines.push(`page_id: ${res.pageId}${isElsewhere ? ` surface=browser${res.isShown ? '' : ' not_shown'}` : ''}`)
        return {
          content: [{ type: 'text', text: lines.join('\n') }],
          structuredContent: {
            // Nothing of what is on the page: the app gives this to its model. The page asks for its data itself.
            ...res.structuredContent,
            surface: res.surface,
            ...(isElsewhere ? { inBrowser: true, isShown: res.isShown } : {}),
            ...(url ? { url } : {}),
            ...(vouchSentence ? { vouchSentence } : {}),
          },
          includeInbox: true,
        }
      }

      if (name === 'skill_page_read') {
        const res = await pages.read({ leadId: resolved.leadId, pageId: args.pageId })
        if ('refused' in res) return errorResult(res.refused)
        return {
          content: [{ type: 'text', text: res.envelope }],
          includeInbox: true,
        }
      }

      if (name === 'skill_page_act') {
        const action =
          args.action && typeof args.action === 'object'
            ? args.action
            : {
                op: args.op,
                ...(args.index !== undefined ? { index: args.index } : {}),
                ...(args.id !== undefined ? { id: args.id } : {}),
                ...(args.label !== undefined ? { label: args.label } : {}),
                ...(args.target !== undefined ? { target: args.target } : {}),
                ...(args.value !== undefined ? { value: args.value } : {}),
                ...(args.option !== undefined ? { option: args.option } : {}),
                ...(args.state !== undefined ? { state: args.state } : {}),
                ...(args.direction !== undefined ? { direction: args.direction } : {}),
                ...(args.amount !== undefined ? { amount: args.amount } : {}),
                ...(args.x !== undefined ? { x: args.x } : {}),
                ...(args.y !== undefined ? { y: args.y } : {}),
              }
        const res = await pages.act({ leadId: resolved.leadId, pageId: args.pageId, action })
        if ('refused' in res) return errorResult(res.refused)
        return {
          content: [{ type: 'text', text: res.envelope }],
          includeInbox: true,
        }
      }

      if (name === 'skill_page_wait') {
        const timeoutMs = typeof args.timeoutMs === 'number' ? args.timeoutMs : undefined
        const res = await pages.wait({ leadId: resolved.leadId, pageId: args.pageId, timeoutMs, signal })
        if ('refused' in res) return errorResult(res.refused)
        if (res.status === 'submitted') {
          return {
            content: [{ type: 'text', text: `${res.submission.firstLine}\n${res.submission.envelope}` }],
            includeInbox: true,
          }
        }
        if (res.status === 'checked') {
          const { text, ...result } = res.result
          return { content: [{ type: 'text', text }], structuredContent: { status: 'checked', pageId: args.pageId, ...result }, includeInbox: true }
        }
        return {
          content: [{ type: 'text', text: `Skill page ${res.status} (pageId=${String(args.pageId)}).` }],
          includeInbox: true,
        }
      }

      if (name === 'skill_page_close') {
        const res = await pages.closePage({ leadId: resolved.leadId, pageId: args.pageId })
        if ('refused' in res) return errorResult(res.refused)
        return {
          content: [{ type: 'text', text: `Skill page closed (pageId=${res.pageId}).` }],
          includeInbox: true,
        }
      }

      return errorResult(SKILL_PAGE_REFUSALS.noPage)
    },

    close() {
      for (const timer of allWaits) clearTimeout(timer)
      allWaits.clear()
      return pages.close()
    },
  }
}
