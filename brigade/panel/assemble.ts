// Puts a page's files into the one HTML document that an MCP App is
// (docs/spec/0020-brigade-panel-antigravity.md, S7.1): the Brigade panel's here, and the voice
// page's in ../voice/page.ts. It also makes the panel's document for a browser
// (docs/spec/0021-brigade-panel-browser.md, S4.1), which has its own file that talks to what is
// around it, and its own template. A page's policy names the script and the style by their
// hashes, so the page runs nothing else and loads nothing.

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Where the page gets the name of the app it is for. */
export const HOST_MARK = '{{host}}'

// A browser hashes what it parsed, and there every line ends in \n.
export const readPart = (folder: string, name: string) => readFileSync(join(folder, name), 'utf8').replaceAll('\r\n', '\n')
const read = (name: string) => readPart(import.meta.dirname, name)
const hash = (text: string) => createHash('sha256').update(text).digest('base64')

/** What each page has: the look, the way to the app, and what it draws with. */
export const sharedStyle = () => read('panel.css')
export const sharedScript = () => read('bridge.js') + read('draw.js')

/** The whole page, with `HOST_MARK` in place of the app. */
export function assemblePage(style = sharedStyle(), script = sharedScript() + read('panel.js'), template = read('template.html')): string {
  if (/<\/(script|style)/i.test(style + script)) throw new Error('A part of the page would end its own element.')
  const parts: { [name: string]: string } = { style, script, styleHash: hash(style), scriptHash: hash(script) }
  return template.replace(/\{\{(\w+)\}\}/g, (mark, name) => parts[name] ?? mark)
}

/** The same of a page in a browser. */
export const browserScript = () => read('browser.js') + read('draw.js')

/** A page for a browser, by default the panel, and the policy that goes with it as a header, which alone can forbid another page to frame it. */
export function assembleBrowserPage(style = sharedStyle(), script = browserScript() + read('panel.js'), template = read('browser.html')): { html: string; policy: string } {
  return {
    html: assemblePage(style, script, template),
    policy: `default-src 'none'; script-src 'sha256-${hash(script)}'; style-src 'sha256-${hash(style)}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'`,
  }
}
