// What the Brigade makes of a message's Markdown (GRIM-569): the parts the page draws and the links the service opens.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { addressesIn, addressOf, MOST_READ, readMessage } from '../brigade/message-markdown.mjs';
import { markdownLibrary } from '../brigade/panel/markdown-library.ts';
import { loadBrigadeDeps } from '../brigade/service/deps.ts';

const deps = await loadBrigadeDeps();
const read = text => readMessage(deps.markdown.lexer, text);
/** The parts of one paragraph. */
const inline = text => read(text)[0].kids;
const p = (...kids) => ({ is: 'p', kids });

test('C131: HTML, a definition and a ticked box in a message stay the letters that were typed', () => {
  assert.deepEqual(read('<div onclick="x()">\nhi</div>'), [p('<div onclick="x()">\nhi</div>')]);
  assert.deepEqual(inline('a <b>c</b> <img src=x>').join(''), 'a <b>c</b> <img src=x>');
  assert.deepEqual(read('[r]: https://a.example'), [p('[r]: https://a.example')]);
  assert.deepEqual(read('- [x] done')[0].kids[0].kids, ['[x] ', 'done']);
  assert.deepEqual(read('a\u0000<!-- b -->').flatMap(part => part.kids).join('').includes('<!-- b -->'), true);
});

test('C131: a link names the site it opens unless its label is that very address, and an image is a link', () => {
  const link = (url, site, ...kids) => ({ is: 'link', url, site, kids });
  for (const [text, want] of [
    ['[t](https://a.example/b)', link('https://a.example/b', 'a.example', 't')],
    ['https://a.example/b', link('https://a.example/b', undefined, 'https://a.example/b')],
    ['https://a.example', link('https://a.example/', undefined, 'https://a.example')],
    ['[https://good.example](https://evil.example)', link('https://evil.example/', 'evil.example', 'https://good.example')],
    ['[https://a.example/\u202Emoc](https://a.example/\u202Emoc)', link('https://a.example/%E2%80%AEmoc', 'a.example', 'https://a.example/\u202Emoc')],
    ['[p](https://\u0440aypal.example)', link('https://xn--aypal-uye.example/', 'xn--aypal-uye.example', 'p')],
    ['![shot](https://a.example/p.png)', link('https://a.example/p.png', 'a.example', 'shot')],
    ['[](https://a.example/b)', link('https://a.example/b', undefined, 'https://a.example/b')],
    ['[![shot](https://img.example/p.png)](https://a.example/b)', link('https://a.example/b', 'a.example', 'shot')],
  ]) assert.deepEqual(inline(text), [want], text);
});

test('C131: an address that may not open is text beside its label', () => {
  for (const href of ['http://a.example', 'javascript:alert(1)', 'data:text/html,x', 'file:///etc/hosts', 'https://u:p@a.example', 'https://a.example:8443', 'https://127.0.0.1', 'https://localhost', '/a', `https://a.example/${'x'.repeat(400)}`]) {
    assert.equal(addressOf(href), undefined, href);
    assert.equal(inline(`[t](${href})`).join(''), `t (${href})`);
  }
  assert.deepEqual([inline('www.a.example'), inline('x@a.example')], [['www.a.example'], ['x@a.example']]);
});

test('C131: the links a message opens are found wherever they stand', () => {
  assert.deepEqual(addressesIn(read('# [a](https://a.example/1)\n\n> - **[b](https://a.example/2)**\n\n|h|\n|-|\n|https://a.example/3|\n\n`https://a.example/4`')), ['https://a.example/1', 'https://a.example/2', 'https://a.example/3']);
});

test('C131: a message that is too long, or that the lexer cannot read, is not read, and what is nested too deep stays as typed', () => {
  assert.equal(read('x'.repeat(MOST_READ + 1)), undefined);
  assert.notEqual(read('x'.repeat(MOST_READ)), undefined);
  assert.equal(readMessage(() => { throw new RangeError('stack'); }, 'x'), undefined);
  let [part] = read(`${'>'.repeat(60)} x`);
  let depth = 1;
  for (; typeof part !== 'string'; [part] = part.kids) depth++;
  assert.deepEqual([depth < 20, part.startsWith('>>>'), part.endsWith('> x')], [true, true, true]);
});

test('C131: the page\'s lexer is the same one as the service\'s', () => {
  const text = '# a\n\n- **b** `c` <i>d</i>\n\n<!-- e -->\n\n[f](https://a.example)';
  const library = markdownLibrary(deps.dir);
  assert.doesNotMatch(library, /<!--|<\/(script|style)|sourceMappingURL/i);
  const page = runInNewContext(`${library}; Markdown`);
  assert.deepEqual(Object.keys(page), ['lexer']);
  assert.deepEqual(JSON.stringify(readMessage(page.lexer, text)), JSON.stringify(read(text)));
});
