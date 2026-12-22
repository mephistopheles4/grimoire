// Minimal Antigravity hook entrypoint (GRIM-578) for SessionStart and Stop.
// Exits immediately with `{}` when `GRIMOIRE_BRIGADE_MEMBER` is unset without
// importing any Brigade service module. When set, hands `transcriptPath` to the
// running Brigade service over the `burn_path` control frame and fails open.

const member = process.env.GRIMOIRE_BRIGADE_MEMBER
if (!member) {
  process.stdout.write('{}\n')
  process.exit(0)
}

const DEADLINE_MS = 500

let activeSocket: { destroy(): void } | undefined
let timer: NodeJS.Timeout | undefined

const done = (): void => {
  if (timer) clearTimeout(timer)
  activeSocket?.destroy()
  process.stdout.write('{}\n')
  process.exit(0)
}

timer = setTimeout(done, DEADLINE_MS)

void (async () => {
  try {
    const [{ connect }, { json }, { ownPlace, VERSION }, { onLines, parse, send }] = await Promise.all([
      import('node:net'),
      import('node:stream/consumers'),
      import('./names.ts'),
      import('./wire.ts'),
    ])
    const input = await json(process.stdin) as {
      conversationId?: unknown
      rootConversationId?: unknown
      transcriptPath?: unknown
    } | null
    const transcriptPath = typeof input?.transcriptPath === 'string' ? input.transcriptPath : ''
    if (!transcriptPath) return done()

    const conversationId = typeof input?.conversationId === 'string' ? input.conversationId : undefined
    const rootConversationId = typeof input?.rootConversationId === 'string' ? input.rootConversationId : undefined

    const socket = connect(ownPlace().address)
    activeSocket = socket
    socket.on('error', done)
    socket.on('close', done)
    onLines(socket, line => {
      const msg = parse(line)
      if (msg?.brigade === 'welcome') {
        send(socket, {
          brigade: 'burn_path',
          ...(conversationId ? { conversationId } : {}),
          ...(rootConversationId ? { rootConversationId } : {}),
          transcriptPath,
        })
      } else if (msg?.brigade === 'ok') {
        done()
      }
    })
    send(socket, { brigade: 'hello', version: VERSION, folder: process.cwd(), member })
  } catch {
    done()
  }
})()
