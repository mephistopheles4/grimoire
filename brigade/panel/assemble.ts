// Puts a page's files into the one HTML document that an MCP App is
// (docs/spec/0020-brigade-panel-antigravity.md, S7.1): the Brigade panel's here, and the voice
// page's in ../voice/page.ts. Its policy names the script and the
// style by their hashes, so the page runs nothing else and loads nothing.

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Where each reading of the page gets a key of its own. */
export const KEY_MARK = '{{key}}'
/** Where the app's name goes, in a page that asks for it. */
export const HOST_MARK = '{{host}}'

// A browser hashes what it parsed, and there every line ends in \n.
export const readPart = (folder: string, name: string) => readFileSync(join(folder, name), 'utf8').replaceAll('\r\n', '\n')
const read = (name: string) => readPart(import.meta.dirname, name)
const hash = (text: string) => createHash('sha256').update(text).digest('base64')

/** What each page has: the look, the way to the app, and what it draws with. */
export const sharedStyle = () => read('panel.css')
export const sharedScript = () => read('bridge.js') + read('draw.js')

/** The whole page, with `KEY_MARK` in place of a key. */
export function assemblePage(style = sharedStyle(), script = sharedScript() + read('panel.js'), template = read('template.html')): string {
  if (/<\/(script|style)/i.test(style + script)) throw new Error('A part of the page would end its own element.')
  const parts: { [name: string]: string } = { style, script, styleHash: hash(style), scriptHash: hash(script) }
  return template.replace(/\{\{(\w+)\}\}/g, (mark, name) => parts[name] ?? mark)
}
