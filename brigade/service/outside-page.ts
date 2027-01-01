// Reads a self-contained page, which no skill has a builder for. It stands apart from the worker that runs it, because
// that file starts to answer messages when it is loaded, and the tests read pages in their own process.

import { readFileSync } from 'node:fs'
import type { SkillBuilderModule } from './skill-pages.ts'

/** The page file as it is, but for its line ends, which a browser makes one kind before it checks a script's hash. */
export const OUTSIDE_PAGE: SkillBuilderModule = {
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
