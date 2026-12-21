// The Markdown lexer for the panel's page (GRIM-569): the browser build of `marked`, from Brigade's pinned packages
// (../service/deps.ts), as one classic script that sets `Markdown` to `{ lexer, Tokenizer }`. It goes inline as the ext-apps build
// does (./app-library.ts). The page takes the lexer and its tokenizer alone: marked's renderer makes markup strings, which the page's
// policy refuses.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Where the browser build lies in the deps folder's `node_modules`. */
export const MARKDOWN_BUNDLE = ['marked', 'lib', 'marked.umd.js'] as const

const made = new Map<string, string>()

/** `const Markdown = (() => { … return { lexer, Tokenizer } })();`, made from the build in `depsDir`. */
export function markdownLibrary(depsDir: string): string {
  const known = made.get(depsDir)
  if (known !== undefined) return known
  const bundle = readFileSync(join(depsDir, 'node_modules', ...MARKDOWN_BUNDLE), 'utf8')
    .replaceAll('\r\n', '\n')
    .replace(/^\/\/# sourceMappingURL=.*\n?/m, '')
    // Its rule for an HTML comment holds this mark, which would start one in the page. In a string and in a regular expression this is the same character.
    .replaceAll('<!--', '\\x3C!--')
  if (!bundle.includes('module.exports') || /<\/(script|style)|\{\{\w+\}\}/i.test(bundle)) {
    // A build the page cannot carry is a broken install, which a fresh one mends.
    throw new Error('The marked browser build cannot stand inline in a page.\nNEXT: Remove the Brigade packages folder for this version and start the Brigade service again; it reinstalls them. Tell the owner when it fails again.')
  }
  const text = `const Markdown = (() => {\nconst module = { exports: {} }, exports = module.exports;\n${bundle}\nreturn { lexer: module.exports.lexer, Tokenizer: module.exports.Tokenizer };\n})();\n`
  made.set(depsDir, text)
  return text
}
