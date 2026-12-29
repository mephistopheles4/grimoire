// What a page's HTML is made of, for the policy and the page link that assemble.ts puts in. It imports nothing of the
// panel's, so that the worker that checks a page's file starts fast.

import { createHash } from 'node:crypto'
import type { HtmlModule, HtmlNode } from '../service/mcp-types.ts'

export type PageParts = {
  /** Where the page's own tags stand; undefined where it leaves the tag out. */
  headStart?: number
  headEnd?: number
  bodyStart?: number
  /** Where a page without those tags takes its first one: below its doctype. */
  top: number
  /** What the policy lets run: each script of the page's own, by its hash. */
  scriptHashes: string[]
  policies: { start: number; end: number }[]
}

/** A browser hashes a script after it has made each line end an LF, and a Windows checkout ends lines in CRLF. */
export const sha256Csp = (text: string): string => `'sha256-${createHash('sha256').update(text.replace(/\r\n?/g, '\n'), 'utf8').digest('base64')}'`

/** Every node of the page, in no set order. Only a parser tells a tag from the same text in a comment, a script or an attribute. */
export function* nodesOf(html: string, parse: HtmlModule['parse']): Generator<HtmlNode> {
  const left: HtmlNode[] = [parse(html, { sourceCodeLocationInfo: true })]
  for (let node = left.pop(); node; node = left.pop()) {
    yield node
    // A template's insides are apart from its children, and a page may put a script of theirs to use.
    if ('content' in node) left.push(node.content)
    if ('childNodes' in node) for (const child of node.childNodes) left.push(child)
  }
}

/** What a browser finds in the page. */
export function partsOf(html: string, parse: HtmlModule['parse']): PageParts {
  const parts: PageParts = { top: 0, scriptHashes: [], policies: [] }
  for (const node of nodesOf(html, parse)) {
    if (node.nodeName === '#documentType') parts.top = node.sourceCodeLocation?.endOffset ?? 0
    if (!('tagName' in node)) continue
    const at = node.sourceCodeLocation
    const attr = (name: string) => node.attrs.find(one => one.name === name)?.value
    if (node.tagName === 'head') {
      parts.headStart = at?.startTag?.endOffset
      parts.headEnd = at?.endTag?.startOffset
    }
    if (node.tagName === 'body') parts.bodyStart = at?.startTag?.endOffset
    if (node.tagName === 'script' && attr('src') === undefined) parts.scriptHashes.push(sha256Csp(node.childNodes.map(child => ('value' in child ? child.value : '')).join('')))
    if (node.tagName === 'meta' && at && attr('http-equiv')?.trim().toLowerCase() === 'content-security-policy') parts.policies.push({ start: at.startOffset, end: at.endOffset })
  }
  return parts
}
