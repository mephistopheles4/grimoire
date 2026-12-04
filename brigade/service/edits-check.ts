// The errors that an edit brings to a file, told to the agent that made it with no call of
// its own (docs/spec/0027-errors-after-an-edit.md). An app's hooks call this, before and after
// an edit. Claude Code and Codex have the file's old text taken before it. Antigravity can't,
// so there the edit is undone where that is certain. Whatever is missing or broken, the answer
// is nothing, and the edit stands.

import { lstatSync, statSync } from 'node:fs'
import { LANGUAGE_NAMES, linesOf, printed } from './code.ts'
import type { Asked, Code } from './code.ts'
import { languageOf, MAX_FILE_BYTES, textOf } from './language-servers.ts'
import type { Ready } from './language-servers.ts'
import { localPath } from './local-files.ts'
import type { Args, Caller } from './members.ts'
import type { Settings } from './names.ts'
import { problemsOf } from './problems.ts'
import type { Problem } from './problems.ts'

/** An edit in Antigravity: what it put in place of what, or that it made the file. */
export type Made = { edits?: { target: string; replacement: string }[]; isNew?: boolean }

export type EditsCheck = {
  /** The texts of the answer to an app's hook: one, or none when there is nothing to tell. */
  call(caller: Caller, args: unknown, meta: unknown): Promise<string[]>
}

/**
 * A file's text from before an edit. It is open from the hook after the edit until an answer
 * for it was sent, so an error that came too late is told at the chat's next edit.
 */
type Kept = { chat: string; path: string; text: string; isOpen: boolean; at: number }

/** A problem with the text of its first line. */
type Seen = Problem & { source: string }

const MAX_ERRORS = 10
const MAX_MESSAGE = 300
const MAX_PATCHED = 20
const MAX_OTHERS = 5
const MAX_KEPT = 200
const KEPT_MS = 60 * 60 * 1000

export function openEditsCheck({ code, settings, failed }: { code: Code; settings: Settings; failed: (what: string, problem: unknown) => void }): EditsCheck {
  /** By chat and path, the oldest first. They are in memory alone. */
  const texts = new Map<string, Kept>()
  let forgetting: NodeJS.Timeout | undefined

  const keyOf = (chat: string, path: string) => `${chat}\0${path}`

  /**
   * The service's own TypeScript answers here, also where the project's may run. An agent that
   * may write files could put its own program in that place, and before a hook nobody is asked.
   */
  function reading(who: Caller, path: string): Asked | undefined {
    const asked = code.reading(who, path)
    return asked && { ...asked, own: undefined }
  }

  function keep(chat: string, path: string, text: string, isOpen: boolean): void {
    texts.delete(keyOf(chat, path))
    texts.set(keyOf(chat, path), { chat, path, text, isOpen, at: Date.now() })
    for (const key of texts.keys()) {
      if (texts.size <= MAX_KEPT) break
      texts.delete(key)
    }
    clearTimeout(forgetting)
    forgetting = setTimeout(forget, KEPT_MS + 1000).unref()
  }

  function forget(): void {
    for (const [key, { at }] of texts) if (Date.now() - at > KEPT_MS) texts.delete(key)
  }

  function before(who: Caller, chat: string, path: string): void {
    const key = keyOf(chat, path)
    if (texts.get(key)?.isOpen) return
    texts.delete(key)
    const asked = reading(who, path)
    if (!asked) {
      if (lstatSync(path, { throwIfNoEntry: false }) === undefined) keep(chat, path, '', false)
      return
    }
    const text = textWithin(asked.file)
    if (text === undefined) return
    keep(chat, path, text, false)
    // The edit goes on meanwhile.
    setImmediate(() => void code.use(asked, async () => {}, settings.errorsAfterEditMs).catch(problem => failed('errors after an edit', problem)))
  }

  /** Opens what there is of a file's old text, now that the edit is made. */
  function open(who: Caller, chat: string, path: string, made: Made | undefined): void {
    const kept = texts.get(keyOf(chat, path))
    if (!made) {
      if (kept) keep(chat, path, kept.text, true)
      return
    }
    const asked = reading(who, path)
    const now = asked && textWithin(asked.file)
    if (now === undefined) return
    const old = kept?.isOpen ? kept.text : (textBefore(now, made) ?? kept?.text)
    // With no old text, the next edit is compared with this one.
    keep(chat, path, old ?? now, old !== undefined)
  }

  async function newErrors(asked: Asked, server: Ready, old: string): Promise<Seen[]> {
    const seen = async (text: string): Promise<Seen[]> => {
      const lines = linesOf(text)
      const problems = await problemsOf(asked.file, asked.language, server)
      return problems.filter(({ severity }) => severity === 'error').map(problem => ({ ...problem, source: (lines[problem.start.line - 1] ?? '').trim() }))
    }
    const errors = await seen(textOf(asked.file))
    // A file that the edit made had none.
    return errors.length === 0 || old === '' ? errors : newProblems(errors, await server.withText(old, () => seen(old)))
  }

  async function afterEdit(who: Caller, chat: string, paths: string[], made: Made | undefined, ms: number): Promise<string[]> {
    const end = performance.now() + ms
    for (const path of paths) open(who, chat, path, made)
    const openOnes = [...texts.values()].filter(kept => kept.chat === chat && kept.isOpen).reverse()
    const own = paths.flatMap(path => openOnes.filter(kept => kept.path === path))
    const others = openOnes.filter(kept => !own.includes(kept)).slice(0, MAX_OTHERS)

    const found: { name: string; asked: Asked; error: Seen }[] = []
    const says = new Set<string>()
    for (const kept of [...own, ...others]) {
      const left = end - performance.now()
      if (left <= 0) break
      const key = keyOf(chat, kept.path)
      const drop = () => texts.get(key) === kept && texts.delete(key)
      const asked = reading(who, kept.path)
      const now = asked && textWithin(asked.file)
      if (!asked || now === undefined) {
        drop()
        continue
      }
      try {
        const given = await code.use(asked, async server => ({ errors: await newErrors(asked, server, kept.text), says: code.answeredBy(asked, server) }), left)
        // It stays open, and the work goes on.
        if ('not' in given && given.not === 'slow') break
        const isLast = drop()
        if ('not' in given) continue
        if (made && isLast) keep(chat, kept.path, now, false)
        for (const error of given.value.errors) found.push({ name: code.shown(asked), asked, error })
        if (given.value.errors.length > 0) for (const line of given.value.says) says.add(line)
      } catch (problem) {
        drop()
        failed('errors after an edit', problem)
      }
    }
    if (found.length === 0) return []
    const languages = joined(found.map(({ asked }) => LANGUAGE_NAMES[asked.language]))
    const rest = found.slice(MAX_ERRORS)
    return [
      [
        `New errors since your edit, from the ${languages} language server${languages.includes(' and ') ? 's' : ''}:`,
        ...found.slice(0, MAX_ERRORS).map(({ name, error }) => printed(name, error, MAX_MESSAGE)),
        ...(rest.length > 0 ? [`${rest.length} more, in ${joined(rest.map(({ name }) => name))}. code_diagnostics lists them.`] : []),
        ...says,
      ].join('\n'),
    ]
  }

  return {
    async call(who, args, meta) {
      const { step, session, agent, file, patch, cwd, made, ms } = (args ?? {}) as Args
      if (!settings.languageServers || !settings.errorsAfterEdits || typeof session !== 'string') return []
      forget()
      // A helper agent in Codex has its chat's session, and a thread of its own.
      const chat = JSON.stringify([who.member?.record.id, session, agent, ((meta ?? {}) as Args).threadId])
      const from = typeof cwd === 'string' ? cwd : undefined
      const given = typeof patch === 'string' ? patched(patch) : typeof file === 'string' ? [file] : []
      // Nothing on disk is looked at before the path is known to be local.
      const paths = [...new Set(given.flatMap(one => localPath(one, from) ?? []).filter(languageOf))]
      try {
        if (step === 'before') for (const path of paths) before(who, chat, path)
        if (step !== 'after') return []
        const texts = await afterEdit(who, chat, paths, made as Made | undefined, Math.min(settings.errorsAfterEditMs, typeof ms === 'number' ? ms : Infinity))
        // Antigravity's own hook makes its answer from the text.
        return made ? texts : texts.map(additionalContext => JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext } }))
      } catch (problem) {
        failed('errors after an edit', problem)
        return []
      }
    },
  }
}

/** The names, each once: `a`, `a and b`, `a, b and c`. */
const joined = (names: string[]) => [...new Set(names)].join(', ').replace(/, ([^,]*)$/, ' and $1')

/** A file's text, or undefined for one that a language server is not given. */
const textWithin = (file: string) => (statSync(file).size > MAX_FILE_BYTES ? undefined : textOf(file))

/** The files that a patch in Codex's form changes or makes. One that it moves is gone after it, so that one is not checked. */
const patched = (patch: string) => [...patch.matchAll(/^\*\*\* (?:Update|Add) File: (.+?)[ \t\r]*$/gm)].map(([, file]) => file).slice(0, MAX_PATCHED)

/**
 * The problems of `after` that `before` has not. Each of `before` pairs once: first with one of
 * the same line's text, so that of two with the same words the new one is told, and then by its words.
 */
export function newProblems<One extends Pick<Seen, 'code' | 'text' | 'source'>>(after: One[], before: One[]): One[] {
  let left = after
  let old = before
  for (const keyOf of [({ code, text, source }: One) => JSON.stringify([code, text, source]), ({ code, text }: One) => JSON.stringify([code, text])]) {
    const unpaired = Map.groupBy(old, keyOf)
    left = left.filter(one => !unpaired.get(keyOf(one))?.pop())
    old = [...unpaired.values()].flat()
  }
  return left
}

/**
 * The text before an edit that Antigravity made, or undefined where that is not certain. It
 * replaces each match of a target, so one whose replacement stands there once was made there.
 */
export function textBefore(now: string, { edits = [], isNew }: Made): string | undefined {
  if (isNew) return ''
  const alike = (text: string) => text.replaceAll('\r\n', '\n')
  let text = alike(now)
  const places = edits.map(({ target, replacement }) => ({ target: alike(target), start: text.indexOf(alike(replacement)), end: text.indexOf(alike(replacement)) + alike(replacement).length, isOnce: replacement !== '' && text.indexOf(alike(replacement)) === text.lastIndexOf(alike(replacement)) }))
  places.sort((a, b) => b.start - a.start)
  let from = text.length
  for (const { target, start, end, isOnce } of places) {
    if (start < 0 || !isOnce || end > from) return undefined
    text = text.slice(0, start) + target + text.slice(end)
    from = start
  }
  return places.length > 0 ? text : undefined
}
