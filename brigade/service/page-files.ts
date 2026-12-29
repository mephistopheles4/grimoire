// Reads and checks a skill's page file, and a contract's answers, in a worker with a memory limit and a deadline
// (GRIM-851). A child process and not a thread: a thread that runs out of memory can take its whole process along.

import { fork } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import type { PageParts } from '../pages/page-parts.ts'
import { htmlParserOf } from './deps.ts'
import type { ContractValidationResult, SkillKind, SkillLoadInput, SkillLoadResult } from './skill-pages.ts'
import { SKILL_PAGE_REFUSAL_NEXTS, SKILL_PAGE_REFUSALS } from './words.ts'

const MIB = 1024 * 1024

/** SKILL_PAGE_REFUSALS names these numbers. The largest flightpath of this repository is 1.5 MB and is checked within a second. */
export const PAGE_FILE_LIMITS = {
  /** What a file's check may take in time, once its worker runs. */
  fileMs: 10_000,
  /** What a worker may take to start: a busy computer's own time, not the file's. */
  startMs: 30_000,
  heapMb: 512,
  mostJson: 16 * MIB,
  /** A page's HTML and its data together. */
  mostPage: 64 * MIB,
  /** Workers at once, so their memory together has a bound. One more file waits for one of them. */
  atOnce: 4,
  /** How long a worker with nothing to do stays for the next file. */
  idleMs: 5 * 60_000,
}

const WORKER = fileURLToPath(new URL('./page-file-worker.ts', import.meta.url))

type RefusalCode = 'builderUnavailable' | 'badFile' | 'notAFile' | 'fileTooLarge' | 'fileOverLimits' | 'answersUnchecked'
type Refusal = { ok: false; error: string; next: string }

export type PageRequest =
  | { op: 'load'; skill: string; input: string; htmlParser: string; mostBytes: number; mostPage: number }
  | { op: 'answers'; input: string }

/** What a worker answers. A page's data goes over as JSON text and its HTML as it is, so that neither is nested in the other. */
export type PageReply =
  | { refused: RefusalCode }
  | { failed: { error: string; next: string } }
  | { rest: string; templateHtml: string; parts: PageParts }
  | { verdict: ContractValidationResult }

/** `size` is what the service keeps of it, in characters. */
export type LoadedPage = Extract<SkillLoadResult, { ok: true }> & { parts: PageParts; size: number }

export type PageFiles = {
  load: (skill: SkillKind, input: SkillLoadInput) => Promise<LoadedPage | Refusal>
  checkAnswers: (input: { draftPath?: string; draftData?: unknown; answersText: string; scratchFolder?: string; shared?: boolean }) => Promise<ContractValidationResult>
  close: () => Promise<void>
}

const refusalOf = (code: RefusalCode): Refusal => ({ ok: false, error: SKILL_PAGE_REFUSALS[code], next: SKILL_PAGE_REFUSAL_NEXTS[code] })

export function openPageFiles(options: { depsDir: string; limits?: Partial<typeof PAGE_FILE_LIMITS>; worker?: string }): PageFiles {
  const limits = { ...PAGE_FILE_LIMITS, ...options.limits }
  const workers = new Set<ChildProcess>()
  const waiting: (() => void)[] = []
  let idle: ChildProcess | undefined
  let idleTimer: NodeJS.Timeout | undefined
  let isClosed = false

  function start(): ChildProcess {
    const child = fork(options.worker ?? WORKER, [], { execArgv: [`--max-old-space-size=${limits.heapMb}`], serialization: 'advanced', stdio: 'ignore', windowsHide: true })
    workers.add(child)
    const gone = () => {
      workers.delete(child)
      if (idle === child) idle = undefined
      waiting.shift()?.()
    }
    child.once('exit', gone)
    // One that never started has no exit.
    child.on('error', () => {
      if (child.pid === undefined) gone()
    })
    return child
  }

  /** Keeps one worker for the next file, and nothing here keeps the service up for it. */
  function rest(child: ChildProcess): void {
    if (isClosed || idle || !child.connected) return void child.kill('SIGKILL')
    idle = child
    child.unref()
    child.channel?.unref()
    idleTimer = setTimeout(() => child.kill('SIGKILL'), limits.idleMs)
    idleTimer.unref()
    waiting.shift()?.()
  }

  async function ask(request: PageRequest): Promise<PageReply> {
    while (!isClosed && !idle && workers.size >= limits.atOnce) await new Promise<void>(free => waiting.push(free))
    if (isClosed) return { refused: 'builderUnavailable' }
    const hasRested = idle !== undefined
    const child = idle ?? start()
    idle = undefined
    clearTimeout(idleTimer)
    child.ref()
    child.channel?.ref()
    return new Promise(resolve => {
      let hasBegun = false
      let hasEnded = false
      const end = (reply?: PageReply) => {
        if (hasEnded) return
        hasEnded = true
        clearTimeout(timer)
        child.off('message', hear)
        child.off('exit', fail)
        child.off('error', fail)
        if (reply) rest(child)
        else child.kill('SIGKILL')
        // One that rested can have ended meanwhile, which says nothing of this file.
        if (!reply && !hasBegun && hasRested) return resolve(ask(request))
        resolve(reply ?? { refused: hasBegun ? 'fileOverLimits' : 'builderUnavailable' })
      }
      const fail = () => end()
      const hear = (message: unknown) => {
        if (message !== 'begun') return end(message as PageReply)
        hasBegun = true
        clearTimeout(timer)
        timer = setTimeout(fail, limits.fileMs)
      }
      let timer = setTimeout(fail, limits.startMs)
      child.on('message', hear)
      child.once('exit', fail)
      child.once('error', fail)
      child.send(request, problem => {
        if (problem) fail()
      })
    })
  }

  return {
    async load(skill, given) {
      let input: string
      try {
        input = JSON.stringify(given)
      } catch {
        return refusalOf('fileOverLimits')
      }
      if (input.length > limits.mostJson) return refusalOf('fileTooLarge')
      const reply = await ask({ op: 'load', skill, input, htmlParser: htmlParserOf(options.depsDir), mostBytes: skill === 'page' ? limits.mostPage : limits.mostJson, mostPage: limits.mostPage })
      if ('refused' in reply) return refusalOf(reply.refused)
      if ('failed' in reply) return { ok: false, ...reply.failed }
      if (!('rest' in reply)) return refusalOf('builderUnavailable')
      return { ...JSON.parse(reply.rest), templateHtml: reply.templateHtml, parts: reply.parts, size: reply.rest.length + reply.templateHtml.length }
    },

    async checkAnswers(input) {
      const reply = await ask({ op: 'answers', input: JSON.stringify(input) })
      return 'verdict' in reply ? reply.verdict : refusalOf('answersUnchecked')
    },

    async close() {
      isClosed = true
      clearTimeout(idleTimer)
      for (const free of waiting.splice(0)) free()
      await Promise.all([...workers].map(child => new Promise<void>(gone => {
        child.once('exit', () => gone())
        if (child.exitCode !== null || child.signalCode !== null || child.pid === undefined) gone()
        child.ref()
        child.kill('SIGKILL')
      })))
    },
  }
}
