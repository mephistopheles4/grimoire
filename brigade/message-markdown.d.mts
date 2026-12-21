// The types of message-markdown.mjs, for the service's TypeScript.

export type Part =
  | string
  | { is: 'p' | 'strong' | 'em' | 'del' | 'code' | 'block' | 'quote' | 'rule' | 'item' | 'table' | 'cell'; kids: Part[] }
  | { is: 'heading'; depth: number; kids: Part[] }
  | { is: 'list'; start: number | undefined; kids: Part[] }
  | { is: 'row'; isHead: boolean; kids: Part[] }
  | { is: 'link'; url: string; site: string | undefined; kids: Part[] }

/** Of `marked`: its lexer, whose tokens are read by their documented fields alone, and the tokenizer that the lexer works by. */
export type Markdown = Pick<typeof import('marked'), 'lexer' | 'Tokenizer'>

export const MOST_READ: number
export function addressOf(href: string): string | undefined
export function readMessage(markdown: Markdown, text: string, now: () => number): Part[] | undefined
export function addressesIn(parts: readonly Part[]): string[]
