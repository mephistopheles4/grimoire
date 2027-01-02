// What Antigravity's hook after an edit runs (brigade-service C46). It
// asks the Brigade service for the errors that the edit brought, and prints the edit's result
// with them. It starts no service and asks none to restart: the session's shim does that.
// Whatever is missing or broken, it prints `{}`, which leaves the result as it is.

import { isAbsolute, join } from 'node:path'
import { text } from 'node:stream/consumers'
import type { Readable, Writable } from 'node:stream'
import { DEFAULTS, ERRORS_SINCE_EDIT, MEMBER_VARIABLE, ownPlace } from './names.ts'
import type { Place } from './names.ts'
import { callOnce } from './once.ts'
import { parse } from './wire.ts'
import type { Message } from './wire.ts'

/** How long after its own limit the service's answer may still take to get here. Then the hook has a little of its 3 seconds left. */
const GRACE_MS = 200

type Call = { file: string; session: string; result: string; made: object }

/** The edit that a hook's input is about, or undefined for one that was not made, which has another result. */
function editOf(input: Message): Call | undefined {
  const { conversationId: session, cwd, result, toolCall } = input
  const { name, args } = (toolCall ?? {}) as { name?: string; args?: Message }
  if (typeof session !== 'string' || typeof result !== 'string' || typeof args?.Path !== 'string') return undefined
  const file = isAbsolute(args.Path) ? args.Path : join(String(cwd), args.Path)
  const call = { file, session, result }
  // The app puts these two lines before what the command line gives.
  const says = result.replace(/^Created At: .*\r?\nCompleted At: .*\r?\n/, '')
  // An overwrite and an appended text have this result too.
  if (name === 'write_file' && says === 'Created file.') return { ...call, made: { isNew: !args.Overwrite && !args.Append } }
  if (name !== 'edit_file' || !/^Made \d+ replacements? in /.test(says)) return undefined
  const edits = (Array.isArray(args.Edits) && args.Edits.length > 0 ? args.Edits : [args]) as (Message | null)[]
  return { ...call, made: { edits: edits.map(edit => ({ target: String(edit?.Target ?? ''), replacement: String(edit?.Replacement ?? '') })) } }
}

/** The errors that the edit brought, as the service says them, or undefined when there are none or it does not say. */
async function ask({ file, session, made }: Call, place: Place, member: string | undefined, end: number, now: () => number): Promise<string | undefined> {
  const answer = await callOnce(place, {
    name: ERRORS_SINCE_EDIT, member, ms: end + GRACE_MS - now(),
    args: () => ({ step: 'after', session, file, made, ms: end - now() }),
  })
  return 'text' in answer && answer.text !== '' ? answer.text : undefined
}

type Options = {
  place?: Place
  env: NodeJS.ProcessEnv
  /** Here for the tests: what the hook is given, where its answer goes, and its clock. */
  input?: Readable
  output?: Writable
  now?: () => number
}

/** `performance.now()` counts from the start of this process, and so does the time. */
export async function runEdited({ place = ownPlace(), env, input = process.stdin, output = process.stdout, now = () => performance.now() }: Options): Promise<void> {
  const edit = editOf(parse(await text(input)) ?? {})
  const errors = edit && (await ask(edit, place, env[MEMBER_VARIABLE], DEFAULTS.errorsAfterEditMs, now))
  const answer = JSON.stringify(errors ? { overwriteResult: `${edit.result}\n\n${errors}` } : {})
  await new Promise<void>(done => output.write(answer, () => done()))
}
