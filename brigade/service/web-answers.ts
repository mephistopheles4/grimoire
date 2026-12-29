// How the page on this computer (web.ts) and the phone room's door (room-door.ts) read a request's body and send an answer.

import type { IncomingMessage, ServerResponse } from 'node:http'
import { finished } from 'node:stream/promises'

const MAX_BODY = 64 * 1024

/** On every answer of both, a refusal too. */
const HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  // Else a browser may look up the site of a link before anyone presses it.
  'X-DNS-Prefetch-Control': 'off',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  // A connection that is kept could close just as the page uses it again.
  Connection: 'close',
}

type Headers = { [name: string]: string | string[] }

/** Sends one answer, and settles when it is sent or its connection has gone. */
export async function reply(response: ServerResponse, status: number, body: string | Buffer = '', headers: Headers = {}): Promise<void> {
  response.writeHead(status, { ...HEADERS, ...headers }).end(body)
  await finished(response).catch(() => {})
}

export const replyJson = (response: ServerResponse, value: object, headers: Headers = {}) =>
  reply(response, 200, JSON.stringify(value), { 'Content-Type': 'application/json', ...headers })

/** The whole body, or undefined when it is too long. One that is too long is read to its end too, or the browser may not get the answer. */
export async function bodyOf(request: IncomingMessage): Promise<string | undefined> {
  const parts: Buffer[] = []
  let size = 0
  for await (const part of request) {
    size += part.length
    if (size <= MAX_BODY) parts.push(part)
  }
  return size <= MAX_BODY ? Buffer.concat(parts).toString('utf8') : undefined
}

export function parsed(body: string): unknown {
  try {
    return JSON.parse(body)
  } catch {
    return undefined
  }
}
