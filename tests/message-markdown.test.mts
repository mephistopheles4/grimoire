// What the Brigade makes of a message's Markdown (GRIM-569): the parts the page draws and the links the service opens.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { addressesIn, addressOf, readMessage } from '../brigade/message-markdown.mjs';
import type { Part } from '../brigade/message-markdown.mjs';
import { markdownLibrary } from '../brigade/panel/markdown-library.ts';
import { loadBrigadeDeps } from '../brigade/service/deps.ts';

const deps = await loadBrigadeDeps();
/** Read with a clock that stands still, so that a slow computer fails no test. */
const read = (text: string) => readMessage(deps.markdown, text, () => 0);
/** A part that holds others: any but plain text. */
type Holder = Exclude<Part, string>;
/** The parts of one paragraph. */
const inline = (text: string) => (read(text)![0] as Holder).kids;
const addressOfLength = (length: number) => 'https://a.example/'.padEnd(length, 'x');
const p = (...kids: unknown[]) => ({ is: 'p', kids });

// Holds brigade-panel C131.
test('C131: HTML, a definition and a ticked box in a message stay the letters that were typed', () => {
  assert.deepEqual(read('<div onclick="x()">\nhi</div>'), [p('<div onclick="x()">\nhi</div>')]);
  assert.deepEqual(inline('a <b>c</b> <img src=x>').join(''), 'a <b>c</b> <img src=x>');
  assert.deepEqual(read('[r]: https://a.example'), [p('[r]: https://a.example')]);
  assert.deepEqual(((read('- [x] done')![0] as Holder).kids[0] as Holder).kids, ['[x] ', 'done']);
  // The page's build of the lexer writes its rule for a comment in another way (markdown-library.ts).
  assert.deepEqual(inline('a <!-- b -->').join(''), 'a <!-- b -->');
  assert.deepEqual(inline('a &lt;b&gt; &amp; `&amp;`'), ['a <b> & ', { is: 'code', kids: ['&amp;'] }]);
});

// Holds brigade-panel C131.
test('C131: a link names the site it opens unless its label is that very address, and an image is a link', () => {
  const link = (url: string, site: string | undefined, ...kids: unknown[]) => ({ is: 'link', url, site, kids });
  for (const [text, want] of [
    ['[t](https://a.example/b)', link('https://a.example/b', 'a.example', 't')],
    ['https://a.example/b', link('https://a.example/b', undefined, 'https://a.example/b')],
    ['https://a.example', link('https://a.example/', undefined, 'https://a.example')],
    ['[https://good.example](https://evil.example)', link('https://evil.example/', 'evil.example', 'https://good.example')],
    ['[https://a.example/\u202Emoc](https://a.example/\u202Emoc)', link('https://a.example/%E2%80%AEmoc', 'a.example', 'https://a.example/moc')],
    ['[p](https://\u0440aypal.example)', link('https://xn--aypal-uye.example/', 'xn--aypal-uye.example', 'p')],
    ['![shot](https://a.example/p.png)', link('https://a.example/p.png', 'a.example', 'shot')],
    ['[a&nbsp;\u00A0 b\\\n\\\nc\u2069](https://a.example/b)', link('https://a.example/b', 'a.example', 'a b', ' ', ' ', 'c')],
    ['[github.com\u2800\u200B \u3164\u2060\u2800](https://a.example/b)', link('https://a.example/b', 'a.example', 'github.com ')],
    ['[&nbsp;](https://a.example/b)', link('https://a.example/b', undefined, 'https://a.example/b')],
    ['[q](https://a.example/?a=1&amp;b=2)', link('https://a.example/?a=1&b=2', 'a.example', 'q')],
    ['[](https://a.example/b)', link('https://a.example/b', undefined, 'https://a.example/b')],
    ['[![shot](https://img.example/p.png)](https://a.example/b)', link('https://a.example/b', 'a.example', 'shot')],
  ] satisfies [string, object][]) assert.deepEqual(inline(text), [want], text);
});

// Holds brigade-panel C131.
test('C131: an address that may not open is text beside its label', () => {
  for (const href of ['http://a.example', 'javascript:alert(1)', 'data:text/html,x', 'file:///etc/hosts', 'https://u:p@a.example', 'https://u@a.example', 'https://a.example:8443', 'https://127.0.0.1', 'https://localhost', '/a', addressOfLength(401)]) {
    assert.equal(addressOf(href), undefined, href);
    assert.equal(inline(`[t](${href})`).join(''), `t (${href})`);
  }
  assert.equal(addressOf(addressOfLength(400)), addressOfLength(400));
  assert.deepEqual([inline('www.a.example'), inline('x@a.example')], [['www.a.example'], ['x@a.example']]);
});

test('C131: the links a message opens are found wherever they stand', () => {
  assert.deepEqual(addressesIn(read('# [a](https://a.example/1)\n\n> - **[b](https://a.example/2)**\n\n|h|\n|-|\n|https://a.example/3|\n\n`https://a.example/4`')!), ['https://a.example/1', 'https://a.example/2', 'https://a.example/3']);
});

// Holds brigade-panel C131.
test('C131: a message that is too long, or that the lexer cannot read, is not read, and what is nested too deep stays as typed', () => {
  assert.equal(read('x'.repeat(20_001)), undefined);
  assert.notEqual(read('x'.repeat(20_000)), undefined);
  assert.equal(readMessage({ ...deps.markdown, lexer: () => { throw new RangeError('stack'); } }, 'x', () => 0), undefined);
  let [part] = read(`${'>'.repeat(60)} x`)!;
  let depth = 1;
  for (; typeof part !== 'string'; [part] = part.kids) depth++;
  assert.deepEqual([depth, part.startsWith('>>>'), part.endsWith('> x')], [18, true, true]);
});

// Holds brigade-panel C131.
test('C131: a message that takes too long to read, or a table far larger than its text, is not read, and an ordinary one as long is', () => {
  const row = (cell: string, count: number) => cell.repeat(count);
  // Each look at this clock takes a millisecond, so it counts the looks: nesting, where the time goes, has many.
  const readSlowly = (text: string) => {
    let looks = 0;
    return readMessage(deps.markdown, text, () => looks++);
  };
  for (const text of [`${row('- ', 300)}x\na`, `${row('>', 300)}www.a${row(',', 300)}\nb`, `${row('+ ', 300)}x\n${row('a\n', 300)}`, `${row('*a ', 300)}b${row(' a*', 300)}`]) assert.equal(readSlowly(text), undefined, text.slice(0, 20));
  assert.notEqual(readSlowly('- a\n- **b**'), undefined);
  for (const [head, rows] of [[300, 9000], [100, 98]]) assert.equal(read(`${row('|a', head)}\n${row('|-', head)}\n${row('a\n', rows)}`), undefined);
  const ordinary = '## Found\n\n- **three** `faults` in [it](https://a.example/b), _all_ ~~new~~\n- one more\n\n> said\n\n|a|b|\n|-|-|\n|1|2|\n\n';
  assert.equal(addressesIn(read(ordinary.repeat(150))!).length, 150);
  assert.notEqual(read('|h|\n|-|\n|x|'), undefined);
});

test('C131: the page\'s lexer is the same one as the service\'s', () => {
  const text = '# a\n\n- **b** `c` <i>d</i>\n\n<!-- e -->\n\n[f](https://a.example)';
  const library = markdownLibrary(deps.dir);
  assert.doesNotMatch(library, /<!--|<\/(script|style)|sourceMappingURL/i);
  const page = runInNewContext(`${library}; Markdown`);
  assert.deepEqual(Object.keys(page), ['lexer', 'Tokenizer']);
  const parts = read(text);
  assert.ok(parts, 'the service reads the text');
  assert.deepEqual(JSON.stringify(readMessage(page, text, () => 0)), JSON.stringify(parts));
});
