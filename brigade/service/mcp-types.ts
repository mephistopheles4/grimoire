// Types of the Brigade service's pinned runtime packages (brigade/deps/deps-package.json), from the
// packages' own declarations: the type check reads them from the deps folder (scripts/typecheck.mts --deps).
// Type imports only: Node erases them, so nothing here loads at run time, where deps.ts imports each package
// from the deps folder by its path. ws ships no declarations, so its shapes stay written here. Schema & export
// parity is checked in ./deps.test.mts.

import type * as ExtAppsApp from '@modelcontextprotocol/ext-apps/dist/src/app.js'
import type * as ExtAppsServer from '@modelcontextprotocol/ext-apps/dist/src/server/index.js'
import type { Server } from '@modelcontextprotocol/sdk/dist/esm/server/index.js'
import type { RequestHandlerExtra as Extra } from '@modelcontextprotocol/sdk/dist/esm/shared/protocol.js'
import type * as SdkTypes from '@modelcontextprotocol/sdk/dist/esm/types.js'
import type * as Acp from '@agentclientprotocol/sdk'
import type * as Rpc from 'vscode-jsonrpc/lib/node/main'
import type { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/dist/esm/validation/ajv-provider.js'
import type * as SmolToml from 'smol-toml'
import type * as Parse5 from 'parse5'
import type * as Marked from 'marked'

export type { Transport, TransportSendOptions } from '@modelcontextprotocol/sdk/dist/esm/shared/transport.js'

export type JsonRpcMessage = SdkTypes.JSONRPCMessage

/** What the SDK's Server hands each request handler beside the request. */
export type RequestHandlerExtra = Extra<SdkTypes.ServerRequest, SdkTypes.ServerNotification>

export type SdkModule = Pick<
  typeof SdkTypes,
  | 'McpError'
  | 'ErrorCode'
  | 'InitializeRequestSchema'
  | 'InitializedNotificationSchema'
  | 'PingRequestSchema'
  | 'ListToolsRequestSchema'
  | 'CallToolRequestSchema'
  | 'ListResourcesRequestSchema'
  | 'ReadResourceRequestSchema'
  | 'CancelledNotificationSchema'
> & { Server: typeof Server; AjvJsonSchemaValidator: typeof AjvJsonSchemaValidator }

export type ExtAppsModule = Pick<typeof ExtAppsServer, 'EXTENSION_ID' | 'RESOURCE_MIME_TYPE' | 'RESOURCE_URI_META_KEY' | 'getUiCapability'> & {
  schemas: Pick<
    typeof ExtAppsApp,
    | 'McpUiInitializeRequestSchema'
    | 'McpUiInitializedNotificationSchema'
    | 'McpUiToolInputNotificationSchema'
    | 'McpUiToolResultNotificationSchema'
    | 'McpUiMessageRequestSchema'
    | 'McpUiOpenLinkRequestSchema'
    | 'McpUiSizeChangedNotificationSchema'
    | 'McpUiResourceCspSchema'
    | 'McpUiResourceMetaSchema'
    | 'McpUiToolMetaSchema'
  >
}

export type WsWebSocket = {
  readonly readyState: number
  readonly OPEN: number
  readonly CLOSING: number
  readonly CLOSED: number
  send(data: string | Uint8Array, cb?: (err?: Error) => void): void
  close(code?: number, reason?: string): void
  terminate(): void
  ping(data?: unknown, mask?: boolean, cb?: (err?: Error) => void): void
  pong(data?: unknown, mask?: boolean, cb?: (err?: Error) => void): void
  on(event: string, listener: (...args: unknown[]) => void): WsWebSocket
  once(event: string, listener: (...args: unknown[]) => void): WsWebSocket
  off(event: string, listener: (...args: unknown[]) => void): WsWebSocket
}

export type WsWebSocketConstructor = {
  readonly CONNECTING: number
  readonly OPEN: number
  readonly CLOSING: number
  readonly CLOSED: number
  new (...args: unknown[]): WsWebSocket
}

export type WsVerifyClientInfo = {
  origin: string
  req: unknown
  secure: boolean
}

export type WsWebSocketServer = {
  readonly clients: Set<WsWebSocket>
  handleUpgrade(request: unknown, socket: unknown, head: unknown, callback: (ws: WsWebSocket, request: unknown) => void): void
  close(cb?: (err?: Error) => void): void
  on(event: string, listener: (...args: unknown[]) => void): WsWebSocketServer
  off(event: string, listener: (...args: unknown[]) => void): WsWebSocketServer
}

export type WsWebSocketServerConstructor = new (options: {
  noServer?: boolean
  maxPayload?: number
  verifyClient?: (info: WsVerifyClientInfo, cb?: (res: boolean, code?: number, message?: string) => void) => boolean | void
}) => WsWebSocketServer

export type WsModule = {
  WebSocket: WsWebSocketConstructor
  WebSocketServer: WsWebSocketServerConstructor
}

// acp.ts's handlers do not fit the package's own types: a guard answers undefined for an agent that broke, where
// ClientRequestHandler (bindings.d.ts) wants a response. Until acp.ts changes, these shapes stay written here.

/** The parts of the pinned `@agentclientprotocol/sdk` the service uses, with the types the package ships. */
export type AcpModule = Pick<typeof Acp, 'client' | 'ndJsonStream' | 'RequestError'>

/** What lsp.ts takes from vscode-jsonrpc, with the types the package ships. */
export type JsonRpcModule = Pick<typeof Rpc, 'createMessageConnection' | 'StreamMessageReader' | 'StreamMessageWriter' | 'ResponseError' | 'ErrorCodes'>

/** `smol-toml`'s `parse`: TOML text to plain values. It throws on text that is not TOML. */
export type TomlModule = Pick<typeof SmolToml, 'parse'>

/** `parse5`'s `parse`: a page's text to the tree a browser builds, each node with its place in the text. */
export type HtmlModule = Pick<typeof Parse5, 'parse'>
export type HtmlNode = Parse5.DefaultTreeAdapterTypes.Node

/** `marked`'s lexer and the tokenizer it works by: Markdown to tokens. Nothing here renders. */
export type MarkdownModule = Pick<typeof Marked, 'lexer' | 'Tokenizer'>

export type BrigadeDeps = {
  dir: string
  sdk: SdkModule
  extApps: ExtAppsModule
  ws: WsModule
  acp: AcpModule
  jsonrpc: JsonRpcModule
  toml: TomlModule
  html: HtmlModule
  markdown: MarkdownModule
}
