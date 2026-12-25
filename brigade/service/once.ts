// One call to the running Brigade service over its own pipe, from a program that is no session: the hook after an edit
// (edited.ts) and the voice server's list of chats (../voice/chats.ts). It starts no service and asks none to restart:
// a session's shim does that.

import net from 'node:net'
import { VERSION } from './names.ts'
import type { Place } from './names.ts'
import { onLines, parse, send } from './wire.ts'

/** The first text of the tool's answer, empty when it has none. `none`: no service runs. `unknown`: it has no such tool. `late`: it did not answer within `ms`. */
export type Once = { text: string } | { why: 'none' | 'unknown' | 'late' }

/** `args` is made once the service is there, so it can say how much time is left. */
export function callOnce({ address }: Pick<Place, 'address'>, { name, args, ms, member }: { name: string; args: () => object; ms: number; member?: string }): Promise<Once> {
  return new Promise(resolve => {
    const socket = net.connect(address)
    const end = (answer: Once) => {
      clearTimeout(patience)
      resolve(answer)
      socket.destroy()
    }
    const patience = setTimeout(() => end({ why: 'late' }), Math.max(0, ms))
    socket.on('connect', () => send(socket, { brigade: 'hello', version: VERSION, folder: process.cwd(), ...(member ? { member } : {}) }))
    socket.on('error', () => end({ why: 'none' }))
    socket.on('close', () => end({ why: 'none' }))
    onLines(socket, line => {
      const message = parse(line)
      if (message?.brigade === 'welcome') {
        send(socket, { brigade: 'client', ui: true })
        send(socket, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args() } })
      } else if (message?.id === 1) {
        const text = (message.result as { content?: { text?: unknown }[] } | undefined)?.content?.[0]?.text
        end(message.error ? { why: 'unknown' } : { text: typeof text === 'string' ? text : '' })
      }
    })
  })
}
