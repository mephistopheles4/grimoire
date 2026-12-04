// Puts the Brigade panel's files into the one HTML document that an MCP App is
// (docs/spec/0020-brigade-panel-antigravity.md, S7.1), and into the one for a browser
// (docs/spec/0021-brigade-panel-browser.md, S4.1). Each has its own file that talks to what is
// around it, and its own template. Its policy names the script and the style by their hashes,
// so the page runs nothing else and loads nothing.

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
export const assemblePage = (style = read('panel.css'), script = read('bridge.js') + read('panel.js')): string => assemble('template.html', style, script)

/** The page for a browser, and the policy that goes with it as a header, which alone can forbid another page to frame it. */
export function assembleBrowserPage(style = read('panel.css'), script = read('browser.js') + read('panel.js')): { html: string; policy: string } {
  return {
    html: assemble('browser.html', style, script),
    policy: `default-src 'none'; script-src 'sha256-${hash(script)}'; style-src 'sha256-${hash(style)}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'`,
  }
}

function assemble(template: string, style: string, script: string): string {
  if (/<\/(script|style)/i.test(style + script)) throw new Error('A part of the panel would end its own element.')
  const parts: { [name: string]: string } = { style, script, styleHash: hash(style), scriptHash: hash(script) }
  return read(template).replace(/\{\{(\w+)\}\}/g, (mark, name) => parts[name] ?? mark)
}
