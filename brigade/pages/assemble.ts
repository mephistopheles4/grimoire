// Skill-page HTML assembler for both loopback browser responses and the unified
// MCP App bundle (`ui://brigade/pages/skill-page.html`) (GRIM-465).

import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { appLibrary } from '../panel/app-library.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..', '..')

let cachedBridge: string | undefined
function readBridge(): string {
  if (cachedBridge === undefined) cachedBridge = readFileSync(join(HERE, 'page-bridge.js'), 'utf8')
  return cachedBridge
}

export const sha256Csp = (text: string): string => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`

/** Escapes `<`, `>`, `&`, and JS line separators so JSON embeds safely inside `<script>` tags. */
export const escapeScriptJson = (value: unknown): string =>
  JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')

// The bar is docked to the bottom edge, and `--sp-dock-h`, which page-bridge.js keeps at the dock's
// height, is the room it takes: pages sized to the window end above it, and the last control
// scrolls clear of it. The dock stays below the pages' menus (20) and Vellum's tour and tips (40),
// which place themselves against the whole window. `html body` is weak on purpose: it undoes
// eagle-eye's `height:100%`, which would end the page a window down, and loses to groundtrack's own.
const HOSTED_BAR_CSS = `
html.sp-hosted{padding-bottom:var(--sp-dock-h,0px);scroll-padding-bottom:var(--sp-dock-h,0px)}
html.sp-hosted,html body{height:auto}
html.sp-hosted body,html.sp-hosted .vl-tool{min-height:calc(100vh - var(--sp-dock-h,0px))}
.sp-hosted-dock{position:fixed;left:0;right:0;bottom:0;z-index:10;background:var(--vl-paper,#fffdf7)}
.sp-hosted-bar{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:6px 14px;background:var(--vl-surface,#f6f4ee);border-top:1px solid var(--vl-ink-30,#c8c3b8);font-family:var(--vl-font-sans,system-ui,sans-serif);font-size:12px;color:var(--vl-ink,#1c1b18)}
.sp-hosted-left,.sp-hosted-right{display:flex;align-items:center;gap:8px;min-width:0}
.sp-hosted-badge{text-transform:uppercase;letter-spacing:.06em;font-weight:600;font-size:11px;padding:2px 6px;border:1px solid var(--vl-ink-30,#c8c3b8);border-radius:3px}
.sp-hosted-title{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:44vw}
.sp-hosted-notice{color:var(--vl-ink-70,#57534a)}
.sp-hosted-status{font-size:11px;padding:2px 7px;border-radius:999px;border:1px solid var(--vl-ink-30,#c8c3b8)}
.sp-status-live{border-color:#2e6f40;color:#2e6f40}
.sp-status-closed{border-color:#9e342b;color:#9e342b}
@media screen{
[data-vl-scheme="dark"] .sp-status-live{border-color:var(--vl-dark-normal,#4fae6d);color:var(--vl-dark-normal,#4fae6d)}
[data-vl-scheme="dark"] .sp-status-closed{border-color:var(--vl-dark-failure,#ef6f52);color:var(--vl-dark-failure,#ef6f52)}
}
.sp-hosted-btn{font:inherit;font-size:12px;padding:3px 10px;border:1px solid var(--vl-ink-55,#6b665c);border-radius:3px;background:var(--vl-paper,#fffdf7);color:inherit;cursor:pointer}
.sp-hosted-btn:hover{background:var(--vl-ink-12,#ece8de)}
.sp-hosted-btn:not([hidden]):has(.sp-hosted-icon){display:inline-flex;align-items:center;gap:5px;flex:none}
.sp-hosted-btn-icon{padding:4px}
.sp-hosted-btn[aria-disabled="true"]{opacity:.5;cursor:default}
.sp-hosted-icon{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:1.4;stroke-linecap:round;stroke-linejoin:round}
.sp-detached-banner{padding:8px 14px;background:#fff4d6;color:#4a3300;border-top:1px solid #d4a72c;font-family:var(--vl-font-sans,system-ui,sans-serif);font-size:12px}
.sp-elsewhere-banner:not([hidden]){display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 14px;border-top:1px solid var(--vl-ink-30,#c8c3b8);font-family:var(--vl-font-sans,system-ui,sans-serif);font-size:12px;color:var(--vl-ink,#1c1b18)}
.sp-elsewhere-banner .sp-hosted-btn{flex:none}
.sp-popout-card{margin:24px auto;max-width:460px;padding:20px;border:1px solid var(--vl-ink-30,#c8c3b8);background:var(--vl-paper,#fffdf7);font-family:var(--vl-font-sans,system-ui,sans-serif)}
.sp-popout-card h2{margin:0 0 8px;font-size:16px}
.sp-popout-card p{margin:0 0 14px;font-size:13px;line-height:1.5;color:var(--vl-ink-70,#57534a)}
.sp-skill-mount{min-height:0}
`.trim()

const META_RE = /<meta\b[^<>]*>\s*/gi
const IS_CSP_RE = /\bhttp-equiv\s*=\s*["']?Content-Security-Policy\b/i

/**
 * The page with its comments and the insides of its scripts, styles and text fields blanked, each place unmoved, so that a tag
 * found here is a tag of the page. A script may well hold `</head>` or `<body>` as text.
 */
function blankText(html: string): string {
  const opens = /<!--|<(script|style|textarea|title)(?=[\s/>])/gi
  let out = ''
  let at = 0
  for (let open = opens.exec(html); open; open = opens.exec(html)) {
    const inside = open.index + open[0].length
    const close = open[1] ? new RegExp(`</${open[1]}(?=[\\s/>])`, 'gi') : /-->/g
    close.lastIndex = inside
    const end = close.exec(html)?.index ?? html.length
    out += html.slice(at, open.index) + ' '.repeat(end - open.index)
    at = end
    opens.lastIndex = end
  }
  return out + html.slice(at)
}

/** Takes out the policies a page brings, since a browser would hold it to both. */
function withoutPolicies(html: string): string {
  let out = ''
  let at = 0
  for (const tag of blankText(html).matchAll(META_RE)) {
    if (!IS_CSP_RE.test(tag[0])) continue
    out += html.slice(at, tag.index)
    at = tag.index + tag[0].length
  }
  return out + html.slice(at)
}

/** Puts `text` before or after the first tag that `tag` finds, or, in a page that leaves the tag out, at its start, below its doctype. */
function putAt(html: string, tag: RegExp, side: 'before' | 'after', text: string): string {
  const blank = blankText(html)
  const found = tag.exec(blank)
  const doctype = /^\s*<!doctype\b[^<>]*>/i.exec(blank)?.[0].length ?? 0
  const at = found ? found.index + (side === 'after' ? found[0].length : 0) : doctype
  return `${html.slice(0, at)}${side === 'after' && found ? '\n' : ''}${text}${side === 'after' && found ? '' : '\n'}${html.slice(at)}`
}

function findTagOpenEnd(html: string, afterName: number): number {
  let quote = ''
  for (let i = afterName; i < html.length; i++) {
    const ch = html[i]
    if (quote) {
      if (ch === quote) quote = ''
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (ch === '>') {
      return i
    }
  }
  return -1
}

function isTagBoundary(ch: string | undefined): boolean {
  return ch === '>' || ch === '/' || ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f'
}

function isAsciiSpaceOnly(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c !== ' ' && c !== '\t' && c !== '\n' && c !== '\r' && c !== '\f') return false
  }
  return true
}

export type HtmlTagBlock = { start: number; end: number; attrs: string; body: string }

export function scanHtmlTagBlocks(html: string, tagName: string): HtmlTagBlock[] {
  const asciiLower = (s: string) => s.replace(/[A-Z]/g, ch => ch.toLowerCase())
  const lower = asciiLower(html)
  const openToken = `<${asciiLower(tagName)}`
  const closeToken = `</${asciiLower(tagName)}`
  const blocks: HtmlTagBlock[] = []
  let pos = 0
  while (pos < html.length) {
    const openStart = lower.indexOf(openToken, pos)
    if (openStart < 0) break
    const afterName = openStart + openToken.length
    if (!isTagBoundary(html[afterName])) {
      pos = afterName
      continue
    }
    const openEnd = findTagOpenEnd(html, afterName)
    if (openEnd < 0) break
    let searchClose = openEnd + 1
    let closeStart = -1
    let closeEnd = -1
    while (searchClose < html.length) {
      const candidate = lower.indexOf(closeToken, searchClose)
      if (candidate < 0) break
      const candidateEnd = lower.indexOf('>', candidate + closeToken.length)
      if (candidateEnd < 0) break
      if (isAsciiSpaceOnly(html.slice(candidate + closeToken.length, candidateEnd))) {
        closeStart = candidate
        closeEnd = candidateEnd
        break
      }
      searchClose = candidate + closeToken.length
    }
    if (closeStart < 0 || closeEnd < 0) break
    blocks.push({
      start: openStart,
      end: closeEnd + 1,
      attrs: html.slice(afterName, openEnd),
      body: html.slice(openEnd + 1, closeStart),
    })
    pos = closeEnd + 1
  }
  return blocks
}

function stripHtmlTagBlocks(html: string, tagName: string): string {
  let current = html
  for (;;) {
    const blocks = scanHtmlTagBlocks(current, tagName)
    if (blocks.length === 0) break
    let out = ''
    let cursor = 0
    for (const b of blocks) {
      out += current.slice(cursor, b.start)
      cursor = b.end
    }
    out += current.slice(cursor)
    current = out
  }
  return current
}

function executableScriptHashes(html: string): string[] {
  const hashes: string[] = []
  for (const block of scanHtmlTagBlocks(html, 'script')) {
    const typeMatch = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(block.attrs)
    const type = typeMatch?.[1]?.toLowerCase()
    if (type && type !== 'text/javascript' && type !== 'application/javascript' && type !== 'module') continue
    hashes.push(sha256Csp(block.body))
  }
  return hashes
}

export type BrowserAssembleOptions = {
  pageId: string
  wsPort: number
  skill: string
  title: string
  kind: string
  savedState?: unknown
  poppedOut?: boolean
  paneDetached?: boolean
}

export function assembleSkillPageBrowser(templateHtml: string, options: BrowserAssembleOptions): { html: string; cspHeader: string; cspMeta: string } {
  const cleaned = withoutPolicies(templateHtml)
  const styleTag = `<style id="sp-hosted-style">${HOSTED_BAR_CSS}</style>`
  const configPayload = escapeScriptJson({
    surface: 'browser',
    pageId: options.pageId,
    wsPort: options.wsPort,
    skill: options.skill,
    title: options.title,
    kind: options.kind,
    savedState: options.savedState ?? null,
    poppedOut: Boolean(options.poppedOut),
    paneDetached: Boolean(options.paneDetached),
  })
  const bridgeScripts = `<script id="skill-page-config" type="application/json">${configPayload}</script>\n<script>${readBridge()}</script>`

  const withHead = putAt(cleaned, /<\/head>/i, 'before', styleTag)
  const withBody = putAt(withHead, /<body\b[^<>]*>/i, 'after', bridgeScripts)

  const scriptHashes = executableScriptHashes(withBody)
  const cspMeta = [
    "default-src 'none'",
    `script-src ${scriptHashes.join(' ')}`,
    "style-src 'unsafe-inline'",
    'font-src data:',
    'img-src data: blob:',
    `connect-src 'self' ws://127.0.0.1:${options.wsPort}`,
    "base-uri 'none'",
    "form-action 'none'",
    "require-trusted-types-for 'script'",
  ].join('; ')
  const cspHeader = `${cspMeta}; frame-ancestors 'none'`
  const metaTag = `<meta http-equiv="Content-Security-Policy" content="${cspMeta}">`

  const html = putAt(withBody, /<head\b[^<>]*>/i, 'after', metaTag)

  return { html, cspHeader, cspMeta }
}

const FONT_DEF_LATIN = 'U+0020-007E,U+00A0-00FF,U+2013-2014,U+2018-201D,U+2022,U+2026,U+2190-2193'

function readOptional(path: string): string {
  return existsSync(path) ? readFileSync(path, 'utf8') : ''
}

function readSharedFonts(skillDir: string): string {
  const assetsDir = join(skillDir, 'assets')
  const defs: readonly [string, string, string][] = [
    ['Public Sans', '100 900', 'public-sans-latin.woff2'],
    ['Archivo', '100 900', 'archivo-latin.woff2'],
    ['Chivo Mono', '100 900', 'chivo-mono-latin.woff2'],
  ]
  return defs
    .map(([family, weight, file]) => {
      const full = join(assetsDir, file)
      if (!existsSync(full)) return ''
      const b64 = readFileSync(full).toString('base64')
      return `@font-face{font-family:'${family}';font-style:normal;font-weight:${weight};font-display:block;unicode-range:${FONT_DEF_LATIN};src:url(data:font/woff2;base64,${b64}) format('woff2')}`
    })
    .filter(Boolean)
    .join('\n')
}

export type SkillTemplateView = {
  kind: 'eagle-eye' | 'contract' | 'groundtrack'
  styleCss: string
  bodyHtml: string
  mountScript: string
}

function extractOwnStyles(template: string): string {
  const styles = scanHtmlTagBlocks(template, 'style').map(b => b.body)
  return styles.filter(s => !s.includes('/*FONTS*/') && !s.includes('/*VELLUM*/')).join('\n')
}

function extractBodyWithoutScripts(template: string): string {
  const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(template)
  const rawBody = bodyMatch ? (bodyMatch[1] ?? '') : template
  return stripHtmlTagBlocks(rawBody, 'script').trim()
}

function extractShellBootScript(template: string): string {
  const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(template)
  const body = bodyMatch ? (bodyMatch[1] ?? '') : template
  const scripts = scanHtmlTagBlocks(body, 'script').map(b => b.body)
  return scripts.filter(s => !/^\s*\/\*(?:BEHAVIOURS|VELLUM_JS|MODULE)\*\/\s*$/.test(s)).join('\n')
}

function buildEagleEyeView(): SkillTemplateView {
  const dir = join(ROOT, 'skills', 'eagle-eye')
  const template = readOptional(join(dir, 'lib', 'template.html'))
  const moduleJs = readOptional(join(dir, 'lib', 'eagle-eye.js')).replace(/\nif \(typeof module[^\n]*\n?$/, '\n')
  const behaviours = readOptional(join(dir, 'assets', 'vellum.behaviours.js'))
  const ownStyle = extractOwnStyles(template)
  const bodyHtml = extractBodyWithoutScripts(template).replace('<!--TOUR-->', '<span id="sp-ee-tour-slot"></span>')
  const rawBoot = extractShellBootScript(template)
  const fills: Record<string, () => string> = {
    '/*BEHAVIOURS*/': () => behaviours,
    '/*MODULE*/': () => moduleJs,
    '/*DATA*/': () => '(__DATA__)',
  }
  const boot = rawBoot.replace(/\/\*(?:BEHAVIOURS|MODULE|DATA)\*\//g, s => fills[s]())
  const mountScript = `window.__skillMounts['eagle-eye'] = function(__DATA__, __EXTRA__) {
  ${behaviours}
  ${moduleJs}
  var slot = document.getElementById('sp-ee-tour-slot');
  if (slot && typeof EagleEye !== 'undefined' && typeof EagleEye.tourButtonMarkup === 'function') {
    var tourHtml = EagleEye.tourButtonMarkup(__DATA__);
    if (tourHtml) {
      var tmp = document.createElement('div');
      tmp.innerHTML = __skillTrustedHtml(tourHtml);
      slot.replaceWith.apply(slot, Array.prototype.slice.call(tmp.childNodes));
    }
  }
  ${boot}
};`
  return { kind: 'eagle-eye', styleCss: ownStyle, bodyHtml, mountScript }
}

function buildContractView(): SkillTemplateView {
  const dir = join(ROOT, 'skills', 'contract')
  const template = readOptional(join(dir, 'assets', 'template.html'))
  const moduleJs = readOptional(join(dir, 'scripts', 'interview.js')).replace(/\nif \(typeof module[^\n]*\n?$/, '\n')
  const behaviours = readOptional(join(dir, 'assets', 'vellum.behaviours.js'))
  const kindsJson = readOptional(join(dir, 'scripts', 'kinds.json')) || '[]'
  const ownStyle = extractOwnStyles(template)
  const bodyHtml = extractBodyWithoutScripts(template)
  const rawBoot = extractShellBootScript(template)
  const boot = rawBoot.replace('/*DATA*/', () => 'contractPayload')
  const mountScript = `window.__skillMounts['contract'] = function(__DATA__, __EXTRA__) {
  ${behaviours}
  ${moduleJs}
  var fallbackKinds = ${kindsJson};
  var contractPayload = (__DATA__ && __DATA__.draft) ? __DATA__ : {
    draft: __DATA__,
    kinds: (__EXTRA__ && __EXTRA__.kinds) || fallbackKinds,
    hashes: (__EXTRA__ && __EXTRA__.hashes) || { draft: '', kinds: '' },
    site: false,
    shared: false,
    folder: null
  };
  ${boot}
};`
  return { kind: 'contract', styleCss: ownStyle, bodyHtml, mountScript }
}

function buildGroundtrackView(): SkillTemplateView {
  const dir = join(ROOT, 'skills', 'groundtrack')
  const template = readOptional(join(dir, 'assets', 'template.html'))
  const moduleJs = readOptional(join(dir, 'scripts', 'groundtrack.js')).replace(/\nif \(typeof module[^\n]*\n?$/, '\n')
  const behaviours = readOptional(join(dir, 'assets', 'vellum.behaviours.js'))
  const ownStyle = extractOwnStyles(template)
  const bodyHtml = extractBodyWithoutScripts(template)
    .replace('<!--SHEETS-->', '<span id="sp-gt-sheets-slot"></span>')
    .replace('<!--TOUR-->', '<span id="sp-gt-tour-slot"></span>')
  const rawBoot = extractShellBootScript(template)
  const boot = rawBoot.replace('/*DATA*/', () => '(__DATA__)')
  const mountScript = `window.__skillMounts['groundtrack'] = function(__DATA__, __EXTRA__) {
  ${behaviours}
  ${moduleJs}
  var sheetsSlot = document.getElementById('sp-gt-sheets-slot');
  if (sheetsSlot && typeof Groundtrack !== 'undefined' && typeof Groundtrack.sheetPickerMarkup === 'function') {
    var sheetsHtml = Groundtrack.sheetPickerMarkup(__DATA__);
    if (sheetsHtml) {
      var sTmp = document.createElement('div');
      sTmp.innerHTML = __skillTrustedHtml(sheetsHtml);
      sheetsSlot.replaceWith.apply(sheetsSlot, Array.prototype.slice.call(sTmp.childNodes));
    }
  }
  var tourSlot = document.getElementById('sp-gt-tour-slot');
  if (tourSlot && typeof Groundtrack !== 'undefined' && typeof Groundtrack.tourButtonMarkup === 'function') {
    var tourHtml = Groundtrack.tourButtonMarkup(__DATA__);
    if (tourHtml) {
      var tTmp = document.createElement('div');
      tTmp.innerHTML = __skillTrustedHtml(tourHtml);
      tourSlot.replaceWith.apply(tourSlot, Array.prototype.slice.call(tTmp.childNodes));
    }
  }
  ${boot}
};`
  return { kind: 'groundtrack', styleCss: ownStyle, bodyHtml, mountScript }
}

let cachedApp: { depsDir: string; html: string; cspMeta: string } | undefined

/** The skill pages' MCP App; its bridge speaks through the ext-apps App class, from the deps folder `depsDir`. */
export function assembleSkillPageApp(depsDir: string, options: { views?: SkillTemplateView[]; forceRebuild?: boolean } = {}): { html: string; cspMeta: string } {
  if (!options.views && !options.forceRebuild && cachedApp?.depsDir === depsDir) return cachedApp

  const eeDir = join(ROOT, 'skills', 'eagle-eye')
  const contractDir = join(ROOT, 'skills', 'contract')
  const gtDir = join(ROOT, 'skills', 'groundtrack')
  const fontsCss = readSharedFonts(eeDir) || readSharedFonts(contractDir) || readSharedFonts(gtDir)
  const vellumCss = readOptional(join(eeDir, 'assets', 'vellum.bundle.css')) || readOptional(join(contractDir, 'assets', 'vellum.bundle.css'))

  const views = options.views ?? [buildEagleEyeView(), buildContractView(), buildGroundtrackView()]

  const templatesMarkup = views
    .map(v => `<template id="skill-tpl-${v.kind}">\n<style>${v.styleCss}</style>\n${v.bodyHtml}\n</template>`)
    .join('\n')

  const mountsScript = [
    'window.__skillMounts = window.__skillMounts || Object.create(null);',
    `function __skillTrustedHtml(s) {
  if (!window.__grimoireSkillMarkupPolicy && window.trustedTypes && typeof window.trustedTypes.createPolicy === 'function') {
    try {
      window.__grimoireSkillMarkupPolicy = window.trustedTypes.createPolicy('grimoire-skill-markup', { createHTML: function (x) { return x; } });
    } catch (_) {}
  }
  return window.__grimoireSkillMarkupPolicy ? window.__grimoireSkillMarkupPolicy.createHTML(s) : s;
}`,
    ...views.map(v => v.mountScript),
  ].join('\n\n')

  const bodySkeleton = [
    `<main id="skill-mount" class="sp-skill-mount" aria-live="polite"></main>`,
    templatesMarkup,
    `<script>${appLibrary(depsDir)}</script>`,
    `<script>${readBridge()}</script>`,
    `<script>${mountsScript}</script>`,
  ].join('\n')

  const scriptHashes = executableScriptHashes(bodySkeleton)
  const cspMeta = [
    "default-src 'none'",
    "connect-src 'none'",
    `script-src ${scriptHashes.join(' ')}`,
    "style-src 'unsafe-inline'",
    'font-src data:',
    'img-src data: blob:',
    "base-uri 'none'",
    "form-action 'none'",
    "require-trusted-types-for 'script'",
  ].join('; ')

  const html = `<!doctype html>
<html lang="en" data-vl-theme="sheet">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${cspMeta}">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Skill Page</title>
<style>${fontsCss}</style>
<style>${vellumCss}</style>
<style>${HOSTED_BAR_CSS}</style>
</head>
<body>
${bodySkeleton}
</body>
</html>`

  const built = { html, cspMeta }
  if (!options.views) cachedApp = { depsDir, ...built }
  return built
}
