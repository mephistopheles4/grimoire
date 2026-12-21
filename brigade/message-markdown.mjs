// What a message in a member's chat is made of, read from its Markdown (GRIM-569): a small tree of named parts, which the
// page draws through `h` and in which the Brigade service finds the links it may open. The lexer is the pinned package
// `marked`; its renderer is never used, so no markup string is made anywhere.
//
// A message comes from a session that may be steered, so nothing of it is trusted. HTML is shown as it was typed, an image
// is a link and is never loaded, and a link names the site it goes to.
//
// This file runs where view-model.mjs runs, under the same rules: it imports nothing, touches no DOM and no Node, and
// exports only `export const` and `export function` at the start of a line.

/** The longest message that is read. */
export const MOST_READ = 20_000

/**
 * The most work the lexer may do on a message, since its length alone does not bound that. `steps` are the parts it tries,
 * `scanned` the letters it looks through for the end of an emphasis or of a tag, `lines` those that a list or a quote goes
 * through, once for each it stands in, and `cells` those of its tables, whose short rows it fills up. Each grows with the
 * message, so that many short messages are held as one long one is.
 */
const mostWork = ({ length }) => ({ steps: 200 + 3 * length, scanned: 1000 + 100 * length, lines: 200 + 5 * length, cells: 100 + length })

/** How deep parts may stand in each other. What is deeper is shown as it was typed. */
const DEEPEST = 16

/** The longest address a link may have, as the opener takes it. */
const LONGEST_ADDRESS = 400

/** The address a link may open, in the form `URL` writes it: https, a named host, no user and no port. Else undefined. */
export function addressOf(href) {
  let url
  try {
    url = new URL(href)
  } catch {
    return undefined
  }
  const last = url.hostname.split('.').at(-1) ?? ''
  const isOpen = url.protocol === 'https:' && url.username === '' && url.password === '' && url.port === '' && url.hostname.includes('.') && /^[a-z]/.test(last)
  return isOpen && url.href.length <= LONGEST_ADDRESS ? url.href : undefined
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: '\u00A0' }
/** The lexer leaves an entity as it was typed. */
const plain = text => text.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name) => ENTITIES[name])

/** Text as it is drawn. In a link's label no run of blanks and no unseen character can move the site away from it. */
const words = (text, isInLink) => (isInLink ? text.replace(/\p{Default_Ignorable_Code_Point}/gu, '').replace(/[\s\u2800]+/g, ' ') : text)

const SPANS = { strong: 'strong', em: 'em', del: 'del' }

function partsOf(tokens, depth, isInLink) {
  return tokens.flatMap(token => partOf(token, depth, isInLink))
}

/** A link: its label, and the site it goes to unless the label is that address. One that may not open is text. */
function linkOf(token, kids) {
  const label = plain(token.text)
  const url = addressOf(plain(token.href))
  if (url === undefined) return token.autolink ? kids : [...kids, ` (${token.href})`]
  if (words(label, true).trim() === '') kids = []
  // Character for character: a label that `URL` would mend can hold a mark that turns its direction.
  const isOwn = kids.length === 0 || label === url || `${label}/` === url
  return [{ is: 'link', url, site: isOwn ? undefined : new URL(url).hostname, kids: kids.length > 0 ? kids : [url] }]
}

function partOf(token, depth, isInLink) {
  if (token.type === 'space') return []
  if (depth > DEEPEST) return [words(token.raw, isInLink)]
  const inside = (tokens = token.tokens, inLink = isInLink) => partsOf(tokens ?? [], depth + 1, inLink)
  switch (token.type) {
    case 'text':
      return token.tokens ? inside() : [words(plain(token.text), isInLink)]
    case 'escape':
      return [token.text]
    case 'br':
      return [words('\n', isInLink)]
    case 'codespan':
      return [{ is: 'code', kids: [words(token.text, isInLink)] }]
    case 'strong':
    case 'em':
    case 'del':
      return [{ is: SPANS[token.type], kids: inside() }]
    case 'link':
      return isInLink ? inside() : linkOf(token, inside(token.tokens, true))
    case 'image':
      return isInLink ? [words(plain(token.text), true)] : linkOf(token, [words(plain(token.text), true)])
    case 'paragraph':
      return [{ is: 'p', kids: inside() }]
    case 'heading':
      return [{ is: 'heading', depth: token.depth, kids: inside() }]
    case 'code':
      return [{ is: 'block', kids: [token.text] }]
    case 'blockquote':
      return [{ is: 'quote', kids: inside() }]
    case 'hr':
      return [{ is: 'rule', kids: [] }]
    case 'list':
      return [{ is: 'list', start: token.ordered ? Number(token.start) : undefined, kids: token.items.map(item => ({ is: 'item', kids: partsOf(item.tokens, depth + 1, isInLink) })) }]
    case 'table':
      return [{ is: 'table', kids: [token.header, ...token.rows].map((row, index) => ({ is: 'row', isHead: index === 0, kids: row.map(cell => ({ is: 'cell', kids: inside(cell.tokens) })) })) }]
    default: // HTML, a link's definition, a ticked box, and whatever a later version adds: as typed.
      return token.block === true || token.type === 'def' ? [{ is: 'p', kids: [token.raw.trimEnd()] }] : [words(token.raw, isInLink)]
  }
}

/** How many lines stand before the first match of `end`. */
function linesTo(end, text) {
  const at = text.search(end)
  return (at < 0 ? text : text.slice(0, at)).split('\n').length
}

/** The package's tokenizer, which throws once the message has taken more than `mostWork`. */
function limited(Tokenizer, message) {
  const left = mostWork(message)
  const spend = (kind, count) => {
    left[kind] -= count
    if (left[kind] < 0) throw new RangeError(`The message takes too many ${kind}.`)
  }
  return new (class extends Tokenizer {
    // The lexer asks these two first, for each block and for each span.
    space(text) {
      spend('steps', 1)
      return super.space(text)
    }
    escape(text) {
      spend('steps', 1)
      return super.escape(text)
    }
    emStrong(text, ...rest) {
      if (/^[*_]/.test(text)) spend('scanned', text.length)
      return super.emStrong(text, ...rest)
    }
    del(text, ...rest) {
      if (text.startsWith('~')) spend('scanned', text.length)
      return super.del(text, ...rest)
    }
    tag(text) {
      if (/^<[?!]/.test(text)) spend('scanned', text.length)
      return super.tag(text)
    }
    // Its lines go on past an empty one only to an indented line or another item, and a quote's never.
    list(text) {
      if (/^ {0,3}(?:[*+-]|\d{1,9}[.)])(?:\s|$)/.test(text)) spend('lines', linesTo(/\n[ \t]*\n(?![ \t\n]|[*+-]|\d)/, text))
      return super.list(text)
    }
    blockquote(text) {
      if (/^ {0,3}>/.test(text)) spend('lines', linesTo(/\n[ \t]*\n/, text))
      return super.blockquote(text)
    }
    table(text) {
      const found = this.rules.block.table.exec(text)
      if (found) spend('cells', found[1].split('|').length * ((found[3] ?? '').split('\n').length + 1))
      return super.table(text)
    }
  })()
}

/**
 * The parts of a message, by the package's `lexer` and `Tokenizer`. Undefined for one that is too long, that takes too much
 * work or that the lexer cannot read, which is shown as typed.
 */
export function readMessage({ lexer, Tokenizer }, text) {
  if (text.length > MOST_READ) return undefined
  try {
    return partsOf(lexer(text, { gfm: true, tokenizer: limited(Tokenizer, text) }), 0, false)
  } catch {
    return undefined
  }
}

/** Every address a message's links open. */
export function addressesIn(parts) {
  return parts.flatMap(part => (typeof part === 'string' ? [] : [...(part.is === 'link' ? [part.url] : []), ...addressesIn(part.kids)]))
}
