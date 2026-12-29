// Runtime loader for Brigade's pinned MCP, MCP Apps, ACP, JSON-RPC, WebSocket, QR, X.509, TOML, HTML, and Markdown packages
// (brigade/deps/deps-package.json + deps-package-lock.json).
// Resolves packages from GRIMOIRE_DEPS_DIR, <data>/deps/<lockSha256_16>/, or
// installs them atomically via npm ci --ignore-scripts --omit=optional.
// Zero bare module specifiers (scripts/check.mjs rule 6).

import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { APP_BUNDLE } from '../panel/app-library.ts'
import { MARKDOWN_BUNDLE } from '../panel/markdown-library.ts'
import type { Noted } from './files.ts'
import type { AcpModule, BrigadeDeps, ExtAppsModule, HtmlModule, JsonRpcModule, MarkdownModule, SdkModule, TomlModule, WsModule } from './mcp-types.ts'
import { ownPlace } from './names.ts'
import { npmCi } from './npm.ts'

/** How long a pinned runtime package install may take before failing. */
export const DEPS_INSTALL_MS = 5 * 60 * 1000

/** Where the plugin keeps its pinned package manifest and lockfile. */
export const SHIPPED_DEPS = join(import.meta.dirname, '..', 'deps')

/** Pre-populated container dependency folder used inside athanor runs. */
const CONTAINER_DEPS_DIR = '/opt/grimoire-deps'

const DEPS_FILES = [
  ['deps-package.json', 'package.json'],
  ['deps-package-lock.json', 'package-lock.json'],
] as const

const DONE_LOCK = 'installed-lock.json'

const ENTRY_PARTS = {
  sdkServer: ['@modelcontextprotocol', 'sdk', 'dist', 'esm', 'server', 'index.js'],
  sdkTypes: ['@modelcontextprotocol', 'sdk', 'dist', 'esm', 'types.js'],
  sdkAjv: ['@modelcontextprotocol', 'sdk', 'dist', 'esm', 'validation', 'ajv-provider.js'],
  extAppsServer: ['@modelcontextprotocol', 'ext-apps', 'dist', 'src', 'server', 'index.js'],
  extAppsApp: ['@modelcontextprotocol', 'ext-apps', 'dist', 'src', 'app.js'],
  // Not imported here: its text goes into each MCP App page (../panel/app-library.ts).
  extAppsBundle: APP_BUNDLE,
  ws: ['ws', 'wrapper.mjs'],
  acp: ['@agentclientprotocol', 'sdk', 'dist', 'v1', 'stable', 'acp.js'],
  jsonrpc: ['vscode-jsonrpc', 'lib', 'node', 'main.js'],
  // Never imported here: the voice pages carry this browser file as text (../voice/page.ts, qrLibrary).
  qr: ['qrcode-generator', 'dist', 'qrcode.js'],
  // Never imported here: ./x509.ts loads both at the first in-memory certificate, since the first patches the global Reflect.
  reflect: ['reflect-metadata', 'Reflect.js'],
  x509: ['@peculiar', 'x509', 'build', 'index.js'],
  toml: ['smol-toml', 'dist', 'index.js'],
  html: ['parse5', 'dist', 'index.js'],
  marked: ['marked', 'lib', 'marked.esm.js'],
  // Not imported here: its text goes into the panel's page (../panel/markdown-library.ts).
  markedBundle: MARKDOWN_BUNDLE,
} as const

export const DEPS_REFUSAL_NEXT = 'Connect once to install Brigade\'s pinned runtime packages (or set GRIMOIRE_DEPS_DIR).'

export const DEPS_REFUSALS = {
  missing: "Brigade's pinned runtime packages are not installed",
  invalidDir: "GRIMOIRE_DEPS_DIR does not hold Brigade's pinned runtime packages",
  failed: "Brigade's pinned runtime packages could not be installed",
} as const

export function depsRefusalMessage(why: string): string {
  return `Refused: ${why}.\nNEXT: ${DEPS_REFUSAL_NEXT}`
}

export class DepsRefused extends Error {
  constructor(why: string, cause?: unknown) {
    super(depsRefusalMessage(why), cause === undefined ? undefined : { cause })
  }
}

export type EnsureDepsOptions = {
  folder?: string
  env?: NodeJS.ProcessEnv
  from?: string
  signal?: AbortSignal
  noted?: (line: Noted) => void
  ms?: number
  ci?: typeof npmCi
  containerDir?: string
  /** False for a process that only reads what the Brigade service installed, as the voice server does: it refuses where it would install. */
  canInstall?: boolean
}

const inFlight = new Map<string, Promise<string>>()

function readBytes(path: string): Buffer | undefined {
  try {
    return readFileSync(path)
  } catch {
    return undefined
  }
}

export function lockHash16(from = SHIPPED_DEPS): string {
  const bytes = readFileSync(join(from, DEPS_FILES[1][0]))
  return createHash('sha256').update(bytes).digest('hex').slice(0, 16)
}

function entryPath(dir: string, parts: readonly string[]): string {
  return join(dir, 'node_modules', ...parts)
}

/** The HTML parser's file, for the worker that loads it alone. */
export const htmlParserOf = (dir: string): string => entryPath(dir, ENTRY_PARTS.html)

export function hasDepsEntries(dir: string): boolean {
  return Object.values(ENTRY_PARTS).every(parts => statSync(entryPath(dir, parts), { throwIfNoEntry: false })?.isFile() === true)
}

function isWholeInstalled(dir: string, shippedLock: Buffer): boolean {
  const done = readBytes(join(dir, DONE_LOCK))
  return done !== undefined && shippedLock.equals(done) && hasDepsEntries(dir)
}

function removeDir(folder: string): void {
  rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
}

async function installAtomically({
  from,
  to,
  shippedLock,
  signal,
  noted,
  ms,
  ci,
}: {
  from: string
  to: string
  shippedLock: Buffer
  signal: AbortSignal
  noted?: (line: Noted) => void
  ms: number
  ci: typeof npmCi
}): Promise<string> {
  const made = `${to}.new`
  const old = `${to}.old`
  let failed = 'failed'
  let isIntegrity = false
  try {
    removeDir(made)
    removeDir(old)
    mkdirSync(made, { recursive: true })
    for (const [shipped, named] of DEPS_FILES) copyFileSync(join(from, shipped), join(made, named))
    const ran = signal.aborted ? ({ end: 'stopped', isIntegrity: false } as const) : await ci(made, ms, signal)
    if (ran.end !== 'done') {
      failed = ran.end
      isIntegrity = 'isIntegrity' in ran && ran.isIntegrity
      throw new Error(ran.end)
    }
    writeFileSync(join(made, DONE_LOCK), readFileSync(join(made, DEPS_FILES[1][1])))
    if (!isWholeInstalled(made, shippedLock)) throw new Error('not whole')
    failed = 'replace'
    if (statSync(to, { throwIfNoEntry: false })) renameSync(to, old)
    try {
      renameSync(made, to)
    } catch (problem) {
      if (statSync(old, { throwIfNoEntry: false })) renameSync(old, to)
      throw problem
    }
    try {
      removeDir(old)
    } catch {
      // The new copy is in place: the next install removes this one first.
    }
    return to
  } catch (problem) {
    removeDir(made)
    noted?.({ what: 'deps install', end: failed, integrity: isIntegrity ? 'yes' : 'no' })
    throw new DepsRefused(DEPS_REFUSALS.failed, problem)
  }
}

/**
 * Resolves the directory containing Brigade's pinned runtime packages (`node_modules/`),
 * installing atomically into `<data>/deps/<lockSha256_16>/` when needed and `canInstall` allows;
 * otherwise it refuses with `DEPS_REFUSALS.missing`.
 */
export async function ensureDepsDir({
  folder,
  env = process.env,
  from = SHIPPED_DEPS,
  signal = new AbortController().signal,
  noted,
  ms = DEPS_INSTALL_MS,
  ci = npmCi,
  containerDir = CONTAINER_DEPS_DIR,
  canInstall = true,
}: EnsureDepsOptions = {}): Promise<string> {
  const envDir = env.GRIMOIRE_DEPS_DIR?.trim()
  if (envDir) {
    if (!hasDepsEntries(envDir)) throw new DepsRefused(DEPS_REFUSALS.invalidDir)
    return envDir
  }

  const dataFolder = folder ?? ownPlace().folder
  const shippedLock = readFileSync(join(from, DEPS_FILES[1][0]))
  const hash = createHash('sha256').update(shippedLock).digest('hex').slice(0, 16)
  const target = join(dataFolder, 'deps', hash)

  if (isWholeInstalled(target, shippedLock)) return target

  if (env.GRIMOIRE_NO_INSTALL === '1') throw new DepsRefused(DEPS_REFUSALS.missing)

  if (containerDir && hasDepsEntries(containerDir)) return containerDir

  if (!canInstall) throw new DepsRefused(DEPS_REFUSALS.missing)

  let running = inFlight.get(target)
  if (!running) {
    running = installAtomically({ from, to: target, shippedLock, signal, noted, ms, ci }).finally(() => {
      if (inFlight.get(target) === running) inFlight.delete(target)
    })
    inFlight.set(target, running)
  }
  return running
}

/** Dynamically imports `@modelcontextprotocol/sdk`, `@modelcontextprotocol/ext-apps`, `@agentclientprotocol/sdk`, `vscode-jsonrpc`, `ws`, `smol-toml`, `parse5`, and `marked` from `dir`. */
export async function loadDepsFrom(dir: string): Promise<BrigadeDeps> {
  if (!hasDepsEntries(dir)) throw new DepsRefused(DEPS_REFUSALS.invalidDir)

  const load = (parts: readonly string[]) => import(pathToFileURL(entryPath(dir, parts)).href)

  const [sdkServer, sdkTypes, sdkAjv, extAppsServer, extAppsApp, wsMod, acpMod, jsonrpcMod, tomlMod, htmlMod, markedMod] = await Promise.all([
    load(ENTRY_PARTS.sdkServer),
    load(ENTRY_PARTS.sdkTypes),
    load(ENTRY_PARTS.sdkAjv),
    load(ENTRY_PARTS.extAppsServer),
    load(ENTRY_PARTS.extAppsApp),
    load(ENTRY_PARTS.ws),
    load(ENTRY_PARTS.acp),
    load(ENTRY_PARTS.jsonrpc),
    load(ENTRY_PARTS.toml),
    load(ENTRY_PARTS.html),
    load(ENTRY_PARTS.marked),
  ])

  const sdk: SdkModule = {
    Server: sdkServer.Server,
    McpError: sdkTypes.McpError,
    ErrorCode: sdkTypes.ErrorCode,
    InitializeRequestSchema: sdkTypes.InitializeRequestSchema,
    InitializedNotificationSchema: sdkTypes.InitializedNotificationSchema,
    PingRequestSchema: sdkTypes.PingRequestSchema,
    ListToolsRequestSchema: sdkTypes.ListToolsRequestSchema,
    CallToolRequestSchema: sdkTypes.CallToolRequestSchema,
    ListResourcesRequestSchema: sdkTypes.ListResourcesRequestSchema,
    ReadResourceRequestSchema: sdkTypes.ReadResourceRequestSchema,
    CancelledNotificationSchema: sdkTypes.CancelledNotificationSchema,
    AjvJsonSchemaValidator: sdkAjv.AjvJsonSchemaValidator,
  }

  const extApps: ExtAppsModule = {
    EXTENSION_ID: extAppsServer.EXTENSION_ID,
    RESOURCE_MIME_TYPE: extAppsServer.RESOURCE_MIME_TYPE,
    RESOURCE_URI_META_KEY: extAppsServer.RESOURCE_URI_META_KEY,
    getUiCapability: extAppsServer.getUiCapability,
    schemas: {
      McpUiInitializeRequestSchema: extAppsApp.McpUiInitializeRequestSchema,
      McpUiInitializedNotificationSchema: extAppsApp.McpUiInitializedNotificationSchema,
      McpUiToolInputNotificationSchema: extAppsApp.McpUiToolInputNotificationSchema,
      McpUiToolResultNotificationSchema: extAppsApp.McpUiToolResultNotificationSchema,
      McpUiMessageRequestSchema: extAppsApp.McpUiMessageRequestSchema,
      McpUiOpenLinkRequestSchema: extAppsApp.McpUiOpenLinkRequestSchema,
      McpUiSizeChangedNotificationSchema: extAppsApp.McpUiSizeChangedNotificationSchema,
      McpUiResourceCspSchema: extAppsApp.McpUiResourceCspSchema,
      McpUiResourceMetaSchema: extAppsApp.McpUiResourceMetaSchema,
      McpUiToolMetaSchema: extAppsApp.McpUiToolMetaSchema,
    },
  }

  const ws: WsModule = {
    WebSocket: wsMod.WebSocket,
    WebSocketServer: wsMod.WebSocketServer,
  }

  const acp: AcpModule = {
    client: acpMod.client,
    ndJsonStream: acpMod.ndJsonStream,
    RequestError: acpMod.RequestError,
  }

  // A CommonJS module: what it exports is its default.
  const rpc = jsonrpcMod.default
  const jsonrpc: JsonRpcModule = {
    createMessageConnection: rpc.createMessageConnection,
    StreamMessageReader: rpc.StreamMessageReader,
    StreamMessageWriter: rpc.StreamMessageWriter,
    ResponseError: rpc.ResponseError,
    ErrorCodes: rpc.ErrorCodes,
  }

  const toml: TomlModule = { parse: tomlMod.parse }
  const html: HtmlModule = { parse: htmlMod.parse }
  const markdown: MarkdownModule = { lexer: markedMod.lexer, Tokenizer: markedMod.Tokenizer }

  return { dir, sdk, extApps, ws, acp, jsonrpc, toml, html, markdown }
}

/** Ensures Brigade's pinned runtime packages are present and returns the loaded modules. */
export async function loadBrigadeDeps(options?: EnsureDepsOptions): Promise<BrigadeDeps> {
  const dir = await ensureDepsDir(options)
  return loadDepsFrom(dir)
}
