// Structural TypeScript interfaces for the Brigade service's pinned runtime packages
// (@modelcontextprotocol/sdk, @modelcontextprotocol/ext-apps, and ws). Pure types only.
// Schema & export parity is checked in ./deps.test.mjs. @agentclientprotocol/sdk's are
// the types it ships, which `node scripts/typecheck.mjs --deps` reads (GRIM-519).

import type * as Acp from '@agentclientprotocol/sdk'

export type JsonRpcId = string | number | null

export type JsonRpcRequest = {
  jsonrpc: '2.0'
  id: JsonRpcId
  method: string
  params?: Record<string, unknown>
}

export type JsonRpcNotification = {
  jsonrpc: '2.0'
  method: string
  params?: Record<string, unknown>
}

export type JsonRpcResultResponse = {
  jsonrpc: '2.0'
  id: JsonRpcId
  result: Record<string, unknown>
}

export type JsonRpcErrorResponse = {
  jsonrpc: '2.0'
  id: JsonRpcId
  error: {
    code: number
    message: string
    data?: unknown
  }
}

export type JsonRpcMessage =
  | JsonRpcRequest
  | JsonRpcNotification
  | JsonRpcResultResponse
  | JsonRpcErrorResponse
  | { [key: string]: unknown }

export type TransportSendOptions = {
  relatedRequestId?: string | number
  resumptionToken?: string
  onresumptiontoken?: (token: string) => void
}

export type Transport = {
  start(): Promise<void>
  send(message: JsonRpcMessage, options?: TransportSendOptions): Promise<void>
  close(): Promise<void>
  onclose?: () => void
  onerror?: (error: Error) => void
  onmessage?: (message: JsonRpcMessage, extra?: Record<string, unknown>) => void
  sessionId?: string
}

export type RequestHandlerExtra = {
  signal: AbortSignal
  sessionId?: string
  _meta?: Record<string, unknown>
  requestId: string | number
  sendNotification(notification: { method: string; params?: Record<string, unknown> }): Promise<void>
}

export type SdkServer = {
  connect(transport: Transport): Promise<void>
  close(): Promise<void>
  setRequestHandler<T = unknown>(
    schema: unknown,
    handler: (request: T, extra: RequestHandlerExtra) => unknown | Promise<unknown>,
  ): void
  setNotificationHandler<T = unknown>(
    schema: unknown,
    handler: (notification: T) => void | Promise<void>,
  ): void
  registerCapabilities(capabilities: Record<string, unknown>): void
  sendToolListChanged(): Promise<void>
  sendResourceListChanged(): Promise<void>
}

export type SdkServerConstructor = new (
  serverInfo: { name: string; version: string },
  options?: { capabilities?: Record<string, unknown>; instructions?: string },
) => SdkServer

export type McpErrorInstance = Error & {
  code: number
  data?: unknown
}

export type McpErrorConstructor = new (code: number, message: string, data?: unknown) => McpErrorInstance

export type SdkErrorCode = {
  readonly ConnectionClosed: number
  readonly RequestTimeout: number
  readonly ParseError: number
  readonly InvalidRequest: number
  readonly MethodNotFound: number
  readonly InvalidParams: number
  readonly InternalError: number
}

export type SdkModule = {
  Server: SdkServerConstructor
  McpError: McpErrorConstructor
  ErrorCode: SdkErrorCode
  InitializeRequestSchema: unknown
  InitializedNotificationSchema: unknown
  PingRequestSchema: unknown
  ListToolsRequestSchema: unknown
  CallToolRequestSchema: unknown
  ListResourcesRequestSchema: unknown
  ReadResourceRequestSchema: unknown
  CancelledNotificationSchema: unknown
}

export type SafeParseResult = {
  success: boolean
  data?: unknown
  error?: unknown
}

export type SchemaLike = {
  safeParse(input: unknown): SafeParseResult
}

export type ExtAppsModule = {
  EXTENSION_ID: string
  RESOURCE_MIME_TYPE: string
  RESOURCE_URI_META_KEY: string
  getUiCapability(capabilities: unknown): { mimeTypes?: string[] } | undefined
  registerAppTool?: (...args: unknown[]) => unknown
  registerAppResource?: (...args: unknown[]) => unknown
  schemas: {
    McpUiInitializeRequestSchema: SchemaLike
    McpUiInitializedNotificationSchema: SchemaLike
    McpUiToolInputNotificationSchema: SchemaLike
    McpUiToolResultNotificationSchema: SchemaLike
    McpUiMessageRequestSchema: SchemaLike
    McpUiOpenLinkRequestSchema: SchemaLike
    McpUiSizeChangedNotificationSchema: SchemaLike
    McpUiResourceCspSchema: SchemaLike
    McpUiResourceMetaSchema: SchemaLike
    McpUiToolMetaSchema: SchemaLike
  }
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

/** The parts of the pinned `@agentclientprotocol/sdk` the service uses, with the types the package ships. */
export type AcpModule = Pick<typeof Acp, 'client' | 'ndJsonStream' | 'RequestError'>

/** A disposable that `vscode-jsonrpc`'s events hand back. */
export type JsonRpcDisposable = { dispose(): void }

/** The reader of messages with a length header, on a byte stream. */
export type JsonRpcReader = {
  onError(listener: (error: Error) => void): JsonRpcDisposable
}

export type JsonRpcWriter = object

/** What `vscode-jsonrpc` reads from and writes to. */
export type JsonRpcConnection = {
  /** A handler for one method, or with no method a handler for every request no other handler takes. */
  onRequest(method: string, handler: (params: unknown) => unknown): JsonRpcDisposable
  onRequest(handler: (method: string, params: unknown) => unknown): JsonRpcDisposable
  sendRequest(method: string, params: object): Promise<unknown>
  sendNotification(method: string, params: object): Promise<void>
  listen(): void
  dispose(): void
}

export type JsonRpcResponseError = Error & { code: number; data?: unknown }

export type JsonRpcModule = {
  createMessageConnection(reader: JsonRpcReader, writer: JsonRpcWriter): JsonRpcConnection
  StreamMessageReader: new (readable: NodeJS.ReadableStream) => JsonRpcReader
  StreamMessageWriter: new (writable: NodeJS.WritableStream) => JsonRpcWriter
  ResponseError: abstract new (...args: never[]) => JsonRpcResponseError
  /** The codes `vscode-jsonrpc` gives an answer that never came, as when a message could not be written. */
  ErrorCodes: { MessageWriteError: number }
}

export type BrigadeDeps = {
  dir: string
  sdk: SdkModule
  extApps: ExtAppsModule
  ws: WsModule
  acp: AcpModule
  jsonrpc: JsonRpcModule
}
