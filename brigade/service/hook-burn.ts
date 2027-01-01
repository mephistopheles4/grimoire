// Minimal Antigravity hook entrypoint for SessionStart and Stop. It hands one line to the running Brigade service and ends:
// in a member's chat, where `GRIMOIRE_BRIGADE_MEMBER` is set, the `transcriptPath` in a `burn_path` frame (GRIM-578), and in
// any other the chat's id, folder, the first line of its last message and the same path in a `chat_seen` frame (GRIM-863,
// GRIM-869). It starts no service, and every way out prints `{}` with code 0 within the deadline, so no chat's start or turn fails for it.

const DEADLINE_MS = 500
/** The most of a line that leaves this program. */
const MAX_LINE = 300
/** What Brigade's own pages put before a line that they send into a chat. */
const BRIGADES_OWN = '[brigade]'

const member = process.env.GRIMOIRE_BRIGADE_MEMBER

let activeSocket: { destroy(): void } | undefined

const done = (): void => {
  clearTimeout(timer)
  activeSocket?.destroy()
  process.stdout.write('{}\n')
  process.exit(0)
}

const timer = setTimeout(done, DEADLINE_MS)

const textOf = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined)

/** What the service is told of a member's chat, or nothing. */
function burnPath(input: Record<string, unknown>): object | undefined {
  const [conversationId, rootConversationId, transcriptPath] = [input.conversationId, input.rootConversationId, input.transcriptPath].map(textOf)
  return transcriptPath === undefined ? undefined : { brigade: 'burn_path', ...(conversationId && { conversationId }), ...(rootConversationId && { rootConversationId }), transcriptPath }
}

/** What the service is told of any other chat, or nothing for a helper agent's, whose root is another chat. */
function chatSeen(input: Record<string, unknown>): object | undefined {
  const conversation = textOf(input.conversationId)
  if (conversation === undefined || (textOf(input.rootConversationId) ?? conversation) !== conversation) return undefined
  const folder = textOf(Array.isArray(input.workspacePaths) ? input.workspacePaths[0] : undefined) ?? textOf(input.cwd)
  const first = textOf(input.lastUserInput)?.split(/[\r\n\u2028\u2029]/).map(line => line.trim()).find(line => line !== '')
  const transcript = textOf(input.transcriptPath)
  // A cut between the two halves of a character leaves out the first half too.
  const line = first?.startsWith(BRIGADES_OWN) ? undefined : first?.slice(0, MAX_LINE).replace(/[\uD800-\uDBFF]$/, '')
  return { brigade: 'chat_seen', conversation, ...(folder && { folder }), ...(line && { line }), ...(transcript && { transcript }) }
}

void (async () => {
  try {
    const { json } = await import('node:stream/consumers')
    const input = await json(process.stdin) as Record<string, unknown> | null
    const told = member ? burnPath(input ?? {}) : chatSeen(input ?? {})
    if (!told) return done()
    const [{ connect }, { ownPlace, VERSION }, { onLines, parse, send }] = await Promise.all([import('node:net'), import('./names.ts'), import('./wire.ts')])
    const socket = connect(ownPlace().address)
    activeSocket = socket
    socket.on('error', done)
    socket.on('close', done)
    onLines(socket, line => {
      const answer = parse(line)?.brigade
      if (answer === 'welcome') send(socket, told as { [key: string]: unknown })
      else if (answer === 'ok') done()
    })
    // Any other chat's hello leaves out the folder: with it, the service would take a chat in a member's worktree for that member.
    send(socket, { brigade: 'hello', version: VERSION, ...(member && { folder: process.cwd(), member }) })
  } catch {
    done()
  }
})()
