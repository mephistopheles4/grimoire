// The ext-apps `App` class for a page that is an MCP App (GRIM-518): the browser build of
// `@modelcontextprotocol/ext-apps`, from Brigade's pinned packages (../service/deps.ts), as one
// classic script that sets `McpApps` to `{ App, PostMessageTransport }`. The panel's and the voice
// page's bridge.js and the skill pages' page-bridge.js talk to the app through it alone. A page
// is one document whose policy names its script by its hash, so the build goes inline, not as a file.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** The MIME type of an MCP App's page: ext-apps' `RESOURCE_MIME_TYPE`, which deps.test.mts holds it to. */
export const RESOURCE_MIME_TYPE = 'text/html;profile=mcp-app'

/** Where the browser build lies in the deps folder's `node_modules`. */
export const APP_BUNDLE = ['@modelcontextprotocol', 'ext-apps', 'dist', 'src', 'app-with-deps.js'] as const

const made = new Map<string, string>()

/** The build's one `export { a as B, … }`, at its end. */
const EXPORTS = /export\s*\{([^}]*)\};?\s*$/

/**
 * `const McpApps = (() => { … return { App, PostMessageTransport } })();`, made from the build in `depsDir`.
 * It throws when the build is not one module that ends in its exports, or would end the page's script element.
 */
// A build the page cannot carry is a broken install, which a fresh one mends.
const REINSTALL = '\nNEXT: Remove the Brigade packages folder for this version and start the Brigade service again; it reinstalls them. Tell the owner when it fails again.'

export function appLibrary(depsDir: string): string {
  const known = made.get(depsDir)
  if (known !== undefined) return known
  const bundle = readFileSync(join(depsDir, 'node_modules', ...APP_BUNDLE), 'utf8').replaceAll('\r\n', '\n')
  const end = EXPORTS.exec(bundle)
  if (!end) throw new Error('The ext-apps browser build does not end in its exports.' + REINSTALL)
  const names = new Map(end[1]!.split(',').map(part => {
    const [local, as = local] = part.trim().split(/\s+as\s+/) as [string, string?]
    return [as, local] as const
  }))
  const app = names.get('App')
  const transport = names.get('PostMessageTransport')
  if (!app || !transport) throw new Error('The ext-apps browser build exports no App or no PostMessageTransport.' + REINSTALL)
  const body = bundle.slice(0, end.index)
  if (/\b(import|export)\s*[{*]|<\/(script|style)|<!--/i.test(body)) throw new Error('The ext-apps browser build cannot stand inline in a page.' + REINSTALL)
  // A module runs in strict mode; the function keeps it so.
  const text = `const McpApps = (() => {\n'use strict';\n${body}\nreturn { App: ${app}, PostMessageTransport: ${transport} };\n})();\n`
  made.set(depsDir, text)
  return text
}
