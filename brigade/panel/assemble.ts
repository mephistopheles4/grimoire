// Puts a page's files into the one HTML document that an MCP App is
// (docs/spec/brigade-panel/03-modules.md): the Brigade panel's here, and the voice
// page's in ../voice/page.ts. It also makes the panel's document for a browser,
// which has its own file that talks to what is
// around it, and its own template. A page's policy names the script and the style by their
// hashes, so the page runs nothing else and loads nothing.

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { appLibrary } from './app-library.ts'
import { markdownLibrary } from './markdown-library.ts'
import { MARK } from './mark.ts'
import { BRIGADE_APP, PHONE_APPS } from './phone-app.ts'
import { WORKER } from '../service/web.ts'

/** Where the page gets the name of the app it is for. */
export const HOST_MARK = '{{host}}'

// A browser hashes what it parsed, and there every line ends in \n.
export const readPart = (folder: string, name: string) => readFileSync(join(folder, name), 'utf8').replaceAll('\r\n', '\n')
const read = (name: string) => readPart(import.meta.dirname, name)
const hash = (text: string) => createHash('sha256').update(text).digest('base64')

/** A module the page shares with the mod and the service (brigade-panel C40),
 *  as a script: `const <name> = (() => { … return { … } })();`. It may hold no `import`, and
 *  an `export` only as `export const` or `export function` at the start of a line. */
export function wrapModule(text: string, name: string): string {
  // A comment opens with `//` after a space or at the line's start, so the `//` of an address in a string hides nothing.
  const code = (part: string) => part.replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, '$1')
  if (/\bimport\b/.test(code(text))) throw new Error(`${name}: a shared module may import nothing.`)
  const names: string[] = []
  const body = text.replace(/^export (const|function) ([A-Za-z_$][\w$]*)/gm, (_, kind, found) => {
    names.push(found)
    return `${kind} ${found}`
  })
  if (/\bexport\b/.test(code(body))) throw new Error(`${name}: a shared module exports only by \`export const\` or \`export function\` at the start of a line.`)
  return `const ${name} = (() => {\n${body}\nreturn { ${names.join(', ')} };\n})();\n`
}

/** The view rules, as the page's `viewModel`. */
export const viewModelScript = () => wrapModule(readPart(join(import.meta.dirname, '..'), 'view-model.mjs'), 'viewModel')
/** The snapshot's shape and its check, as the page's `viewShape`. */
export const viewShapeScript = () => wrapModule(readPart(join(import.meta.dirname, '..'), 'view-shape.mjs'), 'viewShape')

/** What a member's message is made of, as the page's `messageMarkdown`. */
const messageMarkdownScript = () => wrapModule(readPart(join(import.meta.dirname, '..'), 'message-markdown.mjs'), 'messageMarkdown')

/** What each app can do and is called, as a page's `apps`. */
export const appsScript = () => wrapModule(readPart(join(import.meta.dirname, '..'), 'apps.mjs'), 'apps')

/** Where a popover stands, as a page's `popover`. */
export const popoverScript = () => wrapModule(readPart(join(import.meta.dirname, '..'), 'popover.mjs'), 'popover')

/** What each page has: the look, the way to the app, and what it draws with. */
export const sharedStyle = () => read('panel.css')
export const sharedScript = () => appsScript() + read('bridge.js') + read('draw.js')

/**
 * The panel's code without its indentation and the comments that stand on lines of their own, and its look without any
 * comment or space around its braces and semicolons: those are for the people who read the files, and the page has a size
 * target (docs/spec/brigade-panel/03-modules.md). A block comment goes only when nothing but space follows its end on
 * that line, so no code goes with it.
 */
export function slim(text: string, kind: 'script' | 'style'): string {
  if (kind === 'style') {
    // A comment's mark inside a quoted value would be cut as a comment.
    if (/(['"])[^'"\n]*\/\*/.test(text)) throw new Error('A quoted value in the style holds /*, so its comments are not cut.')
    const rules = text.replace(/\/\*(?:(?!\*\/)[\s\S])*\*\//g, '')
    if ((rules.match(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/g) ?? []).some(value => /[{};]/.test(value))) throw new Error('A quoted value in the style holds a brace or a semicolon, so the space around those is not cut.\nNEXT: Write that character as a CSS escape, such as \\3b for a semicolon.')
    return rules.replace(/\s*([{};])\s*/g, '$1').trim()
  }
  const cut = text.replace(/^[ \t]*\/\*(?:(?!\*\/)[\s\S])*\*\/[ \t]*\n/gm, '').replace(/^[ \t]*\/\/.*\n/gm, '')
  // Strings and regexes end on their line, so only a template can hold a line that looks like a comment.
  if (cut.split('\n').some(line => (line.replace(/\\./g, '').match(/`/g) ?? []).length % 2 === 1)) throw new Error('A template runs over lines, so a line in it could be cut as a comment.')
  return cut.replace(/^[ \t]+/gm, '')
}

const panelStyle = () => slim(sharedStyle(), 'style')
/** The popup's own look holds inside it alone: the panel has classes of the same names. */
const roomStyle = () => slim(`${voicePart('pop.css')}\n#multiplayer {\n${voicePart('multiplayer.css')}}\n`, 'style')
const panelScript = (way: string) => slim(way + viewModelScript() + viewShapeScript() + messageMarkdownScript() + read('motion.js') + read('panel.js'), 'script')

/** The whole page, with `HOST_MARK` in place of the app. */
export function assemblePage(style = panelStyle(), script = panelScript(sharedScript()), template = read('template.html')): string {
  if (/<\/(script|style)/i.test(style + script)) throw new Error('A part of the page would end its own element.')
  const parts: { [name: string]: string } = { style, script, styleHash: hash(style), scriptHash: hash(script) }
  return template.replace(/\{\{(\w+)\}\}/g, (mark, name) => parts[name] ?? mark)
}

/** The Brigade panel's page for an app, with the ext-apps App class its bridge speaks through and the Markdown lexer, from the deps folder `depsDir`. */
export const panelPage = (depsDir: string) => assemblePage(panelStyle() + roomStyle(), appLibrary(depsDir) + markdownLibrary(depsDir) + `${qrPackage(depsDir)}\n` + panelScript(sharedScript() + popoverScript() + voicePart('qr.js') + voicePart('multiplayer.js')))

/** The same of a page in a browser. */
export const browserScript = () => read('browser.js') + read('browser-link.js') + read('draw.js')

/**
 * A page for a browser, and the policy that goes with it as a header, which alone can forbid another page to frame it.
 * `app` is what the page has besides: a phone's its icons and manifest (./phone-app.ts), the panel's here its icon.
 */
export function assembleBrowserPage(style: string, script: string, template = read('browser.html'), app = { head: '', policy: '' }): { html: string; policy: string } {
  return {
    html: assemblePage(style, script, template.replace('{{app}}', app.head)),
    policy: `default-src 'none'; script-src 'sha256-${hash(script)}'; style-src 'sha256-${hash(style)}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'${app.policy}`,
  }
}

/** What a phone's page has last, over every other rule: the Brigade page and the voice page alike. */
export const phoneStyle = () => slim(read('phone-page.css'), 'style')

/** The phone room's popup is the voice page's (../voice/multiplayer.js), so there is one switch to keep right. */
const voicePart = (name: string) => readPart(join(import.meta.dirname, '..', 'voice'), name)

/** The QR code's package as its authors ship it, licence and all, from the deps folder `depsDir`. The voice pages carry it too. */
export const qrPackage = (depsDir: string) => readFileSync(join(depsDir, 'node_modules', 'qrcode-generator', 'dist', 'qrcode.js'), 'utf8').replaceAll('\r\n', '\n')

/**
 * What the browser keeps beside a sign-in, for when nothing answers (incantation C174, ADR 0103): the worker, with the page
 * it answers with. `again` says there how to sign in again, once the port has moved or the sign-in has ended.
 */
export const workerScript = ({ name, again }: { name: string; again: string }) => {
  const template = voicePart('no-answer.html').replaceAll('{{name}}', name).replace('{{again}}', again)
  return `const NO_ANSWER = ${JSON.stringify(assembleBrowserPage(sharedStyle() + voicePart('page.css'), voicePart('no-answer.js'), template))};\n${voicePart('worker.js')}`
}
const BRIGADE_AGAIN = 'If a lead’s chat is open and this stays, open the Brigade page from it in your browser, then press Keep the app signed in.'

/**
 * The Brigade panel's page for a browser, with the Markdown lexer and the QR code's package from the deps folder `depsDir`:
 * `page` on a free port, and `keptPage` on the kept one, whose mark tells ./browser-link.js that others stand beside it there.
 * That one alone is an app that a browser may install, by its manifest, its icons and its worker in `files`.
 * Each deps folder's are made once: they are a third of a megabyte each, and the tests start hundreds of services in one process.
 */
export function browserPanelPages(depsDir: string) {
  const made = pagesMade.get(depsDir) ?? makeBrowserPages(depsDir)
  pagesMade.set(depsDir, made)
  return made
}
const pagesMade = new Map<string, ReturnType<typeof makeBrowserPages>>()
function makeBrowserPages(depsDir: string) {
  const style = panelStyle() + roomStyle()
  const script = markdownLibrary(depsDir) + `${qrPackage(depsDir)}\n` + panelScript(browserScript() + popoverScript() + voicePart('qr.js') + voicePart('multiplayer.js') + voicePart('install.js'))
  const icon = `<link rel="icon" type="image/svg+xml" href="${MARK}">`
  const pageWith = (app: { head: string; policy: string }) => assembleBrowserPage(style, script, read('browser.html'), app)
  return {
    page: pageWith({ head: icon, policy: '; img-src data:' }),
    keptPage: {
      ...pageWith({ head: `${BRIGADE_APP.head}\n<meta name="kept-port" content="brigade">`, policy: BRIGADE_APP.policy }),
      files: BRIGADE_APP.files().set(WORKER, { body: workerScript({ name: 'Brigade', again: BRIGADE_AGAIN }), type: 'text/javascript; charset=utf-8' }),
    },
  }
}

/** The same for a phone that joined the room: it joins in place of the sign-in of a link. */
export const phonePanelPage = (depsDir: string) =>
  assembleBrowserPage(
    panelStyle() + roomStyle() + slim(read('phone-bridge.css'), 'style') + phoneStyle(),
    markdownLibrary(depsDir) + `${qrPackage(depsDir)}\n` + panelScript(popoverScript() + voicePart('qr.js') + voicePart('multiplayer.js') + read('browser.js') + read('phone-bridge.js') + read('draw.js')),
    read('browser.html'),
    PHONE_APPS.brigade,
  )
