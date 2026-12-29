// Skill-page HTML assembler for both loopback browser responses and the unified
// MCP App bundle (`ui://brigade/pages/skill-page.html`) (GRIM-465).

import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { appLibrary } from '../panel/app-library.ts'
import { readPart, wrapModule } from '../panel/assemble.ts'
import { markdownLibrary } from '../panel/markdown-library.ts'
import type { HtmlModule } from '../service/mcp-types.ts'
import { nodesOf, sha256Csp } from './page-parts.ts'
import type { PageParts } from './page-parts.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..', '..')

let cachedBridge: string | undefined
/** The page's script, with the decisions it asks for inside one function, so that neither meets a name of the page's own. */
function readBridge(): string {
  cachedBridge ??= `(() => {\n${wrapModule(readPart(HERE, 'page-decisions.mjs'), 'pageDecisions')}${readPart(HERE, 'page-bridge.js')}})();\n`
  return cachedBridge
}

/** Escapes `<`, `>`, `&`, and JS line separators so JSON embeds safely inside `<script>` tags. */
export const escapeScriptJson = (value: unknown): string =>
  JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')

// The bar is docked to the bottom edge. `--sp-dock-h`, which page-bridge.js sets, is what a page takes
// off the window's height: the dock's height, and what the app's own controls cover at the top edge
// (`--sp-safe-*`, page-link C35). Pages sized to the window end above the bar, and the last control
// scrolls clear of it. The dock stays below the pages' menus (20) and Vellum's tour and tips (40); the
// menus and tips place themselves against the whole window. `html body` is weak on purpose: it undoes
// eagle-eye's `height:100%`, which would end the page a window down, and loses to groundtrack's own.
// In a chat (`sp-in-chat`, page-link C42) the window is as tall as the page asks, so nothing may take its height from the
// window.
const HOSTED_BAR_CSS = `
html.sp-hosted{padding:var(--sp-safe-top,0px) var(--sp-safe-right,0px) calc(var(--sp-dock-h,0px) - var(--sp-safe-top,0px)) var(--sp-safe-left,0px);scroll-padding:var(--sp-safe-top,0px) 0 calc(var(--sp-dock-h,0px) - var(--sp-safe-top,0px))}
html.sp-in-app dialog:modal{inset:var(--sp-safe-top,0px) var(--sp-safe-right,0px) var(--sp-safe-bottom,0px) var(--sp-safe-left,0px);max-width:calc(100vw - var(--sp-safe-left,0px) - var(--sp-safe-right,0px));max-height:calc(100vh - var(--sp-safe-top,0px) - var(--sp-safe-bottom,0px) - 24px)}
html.sp-in-app dialog:modal>.vl-tool-sheet{max-height:calc(100vh - var(--sp-safe-top,0px) - var(--sp-safe-bottom,0px) - 24px)}
html.sp-in-app .vl-tour{width:min(44ch,calc(100vw - var(--sp-safe-left,0px) - var(--sp-safe-right,0px) - 2*var(--vl-s2)));max-height:calc(100vh - var(--sp-safe-top,0px) - var(--sp-safe-bottom,0px) - 2*var(--vl-s2))}
html.sp-in-app :is(.sp-hosted-bar,.sp-hosted-left,.sp-hosted-right){flex-wrap:wrap}
html.sp-in-app body{margin:0}
html.sp-in-app .sp-hosted-dock{line-height:normal}
html.sp-hosted,html body{height:auto}
html.sp-hosted body,html.sp-hosted .vl-tool{min-height:calc(100vh - var(--sp-dock-h,0px))}
html.sp-in-chat body,html.sp-in-chat .vl-tool{height:auto;min-height:0;overflow:visible}
.sp-hosted-dock{position:fixed;left:0;right:0;bottom:0;z-index:10;padding:0 var(--sp-safe-right,0px) var(--sp-safe-bottom,0px) var(--sp-safe-left,0px);background:var(--vl-paper,#fffdf7)}
.sp-hosted-bar{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:6px 14px;background:var(--vl-surface,#f6f4ee);border-top:1px solid var(--vl-ink-30,#c8c3b8);font-family:var(--vl-font-sans,system-ui,sans-serif);font-size:12px;color:var(--vl-ink,#1c1b18)}
.sp-draft-line{padding:4px 14px 0;font-size:12px;color:var(--vl-ink-70,#57534a);background:var(--vl-surface,#f6f4ee)}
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
@media (max-width:400px){.sp-hosted-bar{flex-wrap:wrap}}
@media (pointer:coarse){.sp-hosted-btn{min-width:44px;min-height:44px}.sp-hosted-btn:has(.sp-hosted-icon){justify-content:center}}
.sp-hosted-btn[aria-disabled="true"]{opacity:.5;cursor:default}
.sp-hosted-icon{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:1.4;stroke-linecap:round;stroke-linejoin:round}
.sp-detached-banner{padding:8px 14px;background:#fff4d6;color:#4a3300;border-top:1px solid #d4a72c;font-family:var(--vl-font-sans,system-ui,sans-serif);font-size:12px}
.sp-elsewhere-banner:not([hidden]){display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 14px;border-top:1px solid var(--vl-ink-30,#c8c3b8);font-family:var(--vl-font-sans,system-ui,sans-serif);font-size:12px;color:var(--vl-ink,#1c1b18)}
.sp-elsewhere-banner .sp-hosted-btn{flex:none}
.sp-popout-card{margin:24px auto;max-width:460px;padding:20px;border:1px solid var(--vl-ink-30,#c8c3b8);background:var(--vl-paper,#fffdf7);font-family:var(--vl-font-sans,system-ui,sans-serif)}
.sp-popout-card h2{margin:0 0 8px;font-size:16px}
.sp-popout-card p{margin:0 0 14px;font-size:13px;line-height:1.5;color:var(--vl-ink-70,#57534a)}
/* No box of its own, so a page can take the height of the body. */
.sp-skill-mount{display:contents}
.sp-skill-mount[hidden]{display:none}
.sp-opening{margin:0;padding:16px;font-family:var(--vl-font-sans,system-ui,sans-serif);font-size:13px;line-height:1.5;color:var(--vl-ink,#1c1b18);white-space:pre-line}
`.trim()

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

export function assembleSkillPageBrowser(templateHtml: string, options: BrowserAssembleOptions, parts: PageParts): { html: string; cspHeader: string; cspMeta: string } {
  const { headStart, headEnd, bodyStart, top, scriptHashes, policies } = parts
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
  const bridge = readBridge()
  const bridgeScripts = `<script id="skill-page-config" type="application/json">${configPayload}</script>\n<script>${bridge}</script>`

  const allowed = new Set([sha256Csp(bridge), ...scriptHashes])
  const cspMeta = [
    "default-src 'none'",
    `script-src ${[...allowed].join(' ')}`,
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

  // The page's own policies go, since a browser would hold it to both.
  const changes = [
    { start: headStart ?? top, end: headStart ?? top, text: `\n${metaTag}` },
    { start: headEnd ?? top, end: headEnd ?? top, text: `${styleTag}\n` },
    { start: bodyStart ?? top, end: bodyStart ?? top, text: `\n${bridgeScripts}` },
    ...policies.map(place => ({ ...place, text: '' })),
  ].sort((one, other) => one.start - other.start)
  let html = ''
  let at = 0
  for (const { start, end, text } of changes) {
    html += templateHtml.slice(at, start) + text
    at = end
  }
  html += templateHtml.slice(at)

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
  kind: 'eagle-eye' | 'contract' | 'groundtrack' | 'self-check'
  styleCss: string
  bodyHtml: string
  mountScript: string
}

/** A page of our own, taken apart: its style without the shared fonts and Vellum, its body without scripts, and what those scripts hold. */
function splitTemplate(html: string, parse: HtmlModule['parse']): { styleCss: string; bodyHtml: string; boot: string } {
  const tags = [...nodesOf(html, parse)]
    .flatMap(node => {
      const at = 'tagName' in node ? node.sourceCodeLocation : undefined
      return at?.startTag && at.endTag ? [{ name: node.nodeName, start: at.startOffset, end: at.endOffset, from: at.startTag.endOffset, to: at.endTag.startOffset }] : []
    })
    .sort((one, other) => one.start - other.start)
  const body = tags.find(({ name }) => name === 'body') ?? { from: 0, to: html.length }
  const scripts = tags.filter(({ name, start }) => name === 'script' && start >= body.from)
  let bodyHtml = ''
  let at = body.from
  for (const { start, end } of scripts) {
    bodyHtml += html.slice(at, start)
    at = end
  }
  const insides = (of: typeof tags) => of.map(({ from, to }) => html.slice(from, to))
  return {
    styleCss: insides(tags.filter(({ name }) => name === 'style')).filter(css => !css.includes('/*FONTS*/') && !css.includes('/*VELLUM*/')).join('\n'),
    bodyHtml: (bodyHtml + html.slice(at, body.to)).trim(),
    boot: insides(scripts).join('\n'),
  }
}

type SkillSource = {
  template: string
  module: string
  /** What stands for the page's data in its script. */
  data: string
  /** Marks in the body that the module fills once the data is there: the id that holds the place, and the function that makes the markup. */
  slots?: readonly { mark: string; id: string; markup: string }[]
  /** Runs before the page's own script. */
  before?: string
}

function buildSkillView(kind: SkillTemplateView['kind'], parse: HtmlModule['parse'], { template, module, data, slots = [], before = '' }: SkillSource): SkillTemplateView {
  const dir = join(ROOT, 'skills', kind)
  const { styleCss, bodyHtml, boot } = splitTemplate(readOptional(join(dir, template)), parse)
  // The shared scripts come first in the function below: a second copy would answer each press again, and undo it.
  const script = boot.replace(/\/\*(?:BEHAVIOURS|VELLUM_JS|MODULE|MARKED)\*\//g, '').replace('/*DATA*/', () => data)
  const mountScript = `window.__skillMounts['${kind}'] = function(__DATA__, __EXTRA__) {
  ${readOptional(join(dir, 'assets', 'vellum.behaviours.js'))}
  ${readOptional(join(dir, module)).replace(/\nif \(typeof module[^\n]*\n?$/, '\n')}
  ${slots.map(({ id, markup }) => `__skillFill('${id}', ${markup}(__DATA__));`).join('\n  ')}
  ${before}
  ${script}
};`
  return { kind, styleCss, bodyHtml: slots.reduce((html, { mark, id }) => html.replace(mark, `<span id="${id}"></span>`), bodyHtml), mountScript }
}

const buildViews = (parse: HtmlModule['parse']): SkillTemplateView[] => [
  buildSkillView('eagle-eye', parse, {
    template: 'lib/template.html',
    module: 'lib/eagle-eye.js',
    data: '(__DATA__)',
    slots: [{ mark: '<!--TOUR-->', id: 'sp-ee-tour-slot', markup: 'EagleEye.tourButtonMarkup' }],
  }),
  buildSkillView('contract', parse, {
    template: 'assets/template.html',
    module: 'scripts/interview.js',
    data: 'contractPayload',
    before: `var fallbackKinds = ${readOptional(join(ROOT, 'skills', 'contract', 'scripts', 'kinds.json')) || '[]'};
  var contractPayload = (__DATA__ && __DATA__.draft) ? __DATA__ : {
    draft: __DATA__,
    kinds: (__EXTRA__ && __EXTRA__.kinds) || fallbackKinds,
    hashes: (__EXTRA__ && __EXTRA__.hashes) || { draft: '', kinds: '' },
    site: false,
    shared: false,
    folder: null
  };`,
  }),
  buildSkillView('groundtrack', parse, {
    template: 'assets/template.html',
    module: 'scripts/groundtrack.js',
    data: '(__DATA__)',
    slots: [
      { mark: '<!--SHEETS-->', id: 'sp-gt-sheets-slot', markup: 'Groundtrack.sheetPickerMarkup' },
      { mark: '<!--TOUR-->', id: 'sp-gt-tour-slot', markup: 'Groundtrack.tourButtonMarkup' },
    ],
  }),
  buildSelfCheckView(parse),
]

/** The page of the self-check (brigade/service/self-check.ts), which only a Claude chat that draws pages can open. */
function buildSelfCheckView(parse: HtmlModule['parse']): SkillTemplateView {
  const { styleCss, bodyHtml, boot } = splitTemplate(readFileSync(join(HERE, 'self-check.html'), 'utf8'), parse)
  return { kind: 'self-check', styleCss, bodyHtml, mountScript: `window.__skillMounts['self-check'] = function(__DATA__, __EXTRA__) {\n  ${boot}\n};` }
}

let cachedApp: { depsDir: string; html: string; cspMeta: string } | undefined

/** The skill pages' MCP App; its bridge speaks through the ext-apps App class, from the deps folder `depsDir`. */
export function assembleSkillPageApp(depsDir: string, parse: HtmlModule['parse'], options: { views?: SkillTemplateView[] } = {}): { html: string; cspMeta: string } {
  if (!options.views && cachedApp?.depsDir === depsDir) return cachedApp

  const eeDir = join(ROOT, 'skills', 'eagle-eye')
  const contractDir = join(ROOT, 'skills', 'contract')
  const gtDir = join(ROOT, 'skills', 'groundtrack')
  const fontsCss = readSharedFonts(eeDir) || readSharedFonts(contractDir) || readSharedFonts(gtDir)
  const vellumCss = readOptional(join(eeDir, 'assets', 'vellum.bundle.css')) || readOptional(join(contractDir, 'assets', 'vellum.bundle.css'))

  const views = options.views ?? buildViews(parse)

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
    `function __skillFill(id, markup) {
  var slot = document.getElementById(id);
  if (!slot || !markup) return;
  var tmp = document.createElement('div');
  tmp.innerHTML = __skillTrustedHtml(markup);
  slot.replaceWith.apply(slot, Array.prototype.slice.call(tmp.childNodes));
}`,
    ...views.map(v => v.mountScript),
  ].join('\n\n')

  const scripts = [appLibrary(depsDir), markdownLibrary(depsDir), readBridge(), mountsScript]
  const bodySkeleton = [
    `<main id="skill-mount" class="sp-skill-mount" aria-live="polite"><p id="sp-opening" class="sp-opening">Opening the page…</p></main>`,
    templatesMarkup,
    ...scripts.map(script => `<script>${script}</script>`),
  ].join('\n')

  const cspMeta = [
    "default-src 'none'",
    "connect-src 'none'",
    `script-src ${scripts.map(sha256Csp).join(' ')}`,
    "style-src 'unsafe-inline'",
    'font-src data:',
    'img-src data: blob:',
    "base-uri 'none'",
    "form-action 'none'",
    "require-trusted-types-for 'script'",
  ].join('; ')

  // `vl-paper` as each skill's own page has it: without it, text with no colour of its own takes the app's (GRIM-838).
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
<body class="vl-paper">
${bodySkeleton}
</body>
</html>`

  const built = { html, cspMeta }
  if (!options.views) cachedApp = { depsDir, ...built }
  return built
}
