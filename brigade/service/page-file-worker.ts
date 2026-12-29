// The worker that reads and checks a skill's page file, and the answers a person sends for a contract. page-files.ts
// starts it with a memory limit and ends it past a deadline, so whatever a file holds, the service goes on.

import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { partsOf } from '../pages/page-parts.ts'
import type { PageReply, PageRequest } from './page-files.ts'
import type { SkillBuilderModule } from './skill-pages.ts'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

const BUILDERS: Record<string, string> = {
  'eagle-eye': join(ROOT, 'skills', 'eagle-eye', 'lib', 'page.mjs'),
  contract: join(ROOT, 'skills', 'contract', 'scripts', 'page.mjs'),
  groundtrack: join(ROOT, 'skills', 'groundtrack', 'scripts', 'page.mjs'),
}

/** The page file as it is, but for its line ends, which a browser makes one kind before it checks a script's hash. */
const OUTSIDE_PAGE: SkillBuilderModule = {
  async loadPageInput({ sourcePath = '', title }) {
    const bytes = readFileSync(sourcePath)
    const mark = bytes.subarray(0, 2).toString('hex')
    const html = new TextDecoder(mark === 'fffe' ? 'utf-16le' : mark === 'feff' ? 'utf-16be' : 'utf-8').decode(bytes)
    return {
      ok: true,
      kind: 'page',
      title: title?.trim() || 'Page',
      data: null,
      summary: 'A self-contained page, open in the browser.',
      templateHtml: html.replace(/\r\n?/g, '\n'),
      stateKey: '',
    }
  },
}

/** A list of findings can be long, and a chat reads all of it. It ends at a line's end. */
const MOST_LINES = 20_000
function shortened(lines: string): string {
  if (lines.length <= MOST_LINES) return lines
  const end = lines.lastIndexOf('\n', MOST_LINES)
  return `${lines.slice(0, end > 0 ? end : MOST_LINES)}\n… and more`
}

/** The title stands on one line of the chat, and the page's data keeps it whole. */
const MOST_TITLE = 500
const shortTitle = (title: string): string => (title.length <= MOST_TITLE ? title : `${title.slice(0, MOST_TITLE).toWellFormed()}…`)

/** The service writes page data out as JSON, which nests one call in another. */
const MOST_LEVELS = 1000
function isTooDeep(value: unknown): boolean {
  let level: unknown[] = [value]
  for (let depth = 0; level.length > 0; depth++) {
    if (depth > MOST_LEVELS) return true
    const next: unknown[] = []
    for (const one of level) if (one && typeof one === 'object') for (const inner of Object.values(one)) next.push(inner)
    level = next
  }
  return false
}

async function builderOf(skill: string): Promise<SkillBuilderModule | undefined> {
  if (skill === 'page') return OUTSIDE_PAGE
  const target = BUILDERS[skill]
  if (target === undefined || !existsSync(target)) return undefined
  try {
    return (await import(pathToFileURL(target).href)) as SkillBuilderModule
  } catch {
    return undefined
  }
}

async function answerOf(request: PageRequest): Promise<PageReply> {
  if (request.op === 'answers') {
    const builder = await builderOf('contract')
    if (!builder?.validateContractAnswers) return { refused: 'builderUnavailable' }
    const { ok, error, next, summary } = await builder.validateContractAnswers(JSON.parse(request.input))
    return { verdict: { ok, ...(error === undefined ? {} : { error: shortened(error) }), ...(next === undefined ? {} : { next }), ...(summary === undefined ? {} : { summary }) } }
  }

  const { skill, htmlParser, mostBytes } = request
  const input = JSON.parse(request.input) as Parameters<SkillBuilderModule['loadPageInput']>[0]
  const isPage = skill === 'page'
  if (isPage && !(input.sourcePath !== undefined && isAbsolute(input.sourcePath) && /\.html?$/i.test(input.sourcePath))) return { refused: 'badFile' }
  if (input.sourcePath !== undefined) {
    const found = statSync(input.sourcePath, { throwIfNoEntry: false })
    if (found && !found.isFile()) return { refused: isPage ? 'badFile' : 'notAFile' }
    if (found && found.size > mostBytes) return { refused: 'fileTooLarge' }
    if (!found && isPage) return { refused: 'badFile' }
  }
  const builder = await builderOf(skill)
  if (!builder) return { refused: 'builderUnavailable' }
  const loaded = await builder.loadPageInput(input)
  if (!loaded.ok) return { failed: { error: shortened(loaded.error), next: loaded.next } }
  const { templateHtml, ...rest } = loaded
  if (isTooDeep(rest)) return { refused: 'fileOverLimits' }
  rest.summary = shortened(rest.summary)
  rest.title = shortTitle(rest.title)
  const data = JSON.stringify(rest)
  if (data.length + templateHtml.length > request.mostPage) return { refused: 'fileTooLarge' }
  const { parse } = await import(pathToFileURL(htmlParser).href)
  return { rest: data, templateHtml, parts: partsOf(templateHtml, parse) }
}

process.on('disconnect', () => process.exit())
process.on('message', (request: PageRequest) => {
  // The service counts the file's time from here. The work holds this process, so it starts once this is sent.
  process.send?.('begun', () => {
    answerOf(request)
      .catch((): PageReply => ({ refused: 'fileOverLimits' }))
      .then(reply => process.send?.(reply))
  })
})
