// Puts the Brigade panel's files into the one HTML document that an MCP App is
// (docs/spec/0020-brigade-panel-antigravity.md, S7.1). Its policy names the script and the
// style by their hashes, so the page runs nothing else and loads nothing.

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Where each reading of the page gets a key of its own, and the name of the app it is for. */
export const KEY_MARK = '{{key}}'
export const HOST_MARK = '{{host}}'

// A browser hashes what it parsed, and there every line ends in \n.
const read = (name: string) => readFileSync(join(import.meta.dirname, name), 'utf8').replaceAll('\r\n', '\n')
const hash = (text: string) => createHash('sha256').update(text).digest('base64')

/** The whole page, with `KEY_MARK` in place of a key and `HOST_MARK` in place of the app. */
export function assemblePage(style = read('panel.css'), script = read('bridge.js') + read('panel.js')): string {
  if (/<\/(script|style)/i.test(style + script)) throw new Error('A part of the panel would end its own element.')
  const parts: { [name: string]: string } = { style, script, styleHash: hash(style), scriptHash: hash(script) }
  return read('template.html').replace(/\{\{(\w+)\}\}/g, (mark, name) => parts[name] ?? mark)
}
