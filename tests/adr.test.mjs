// Decisions say only what holds now: no page is marked as replaced instead of edited, no link leads to a deleted
// page, and every deleted page has a row in the Deleted list. Backs the rule "When a decision changes" in
// docs/adr/README.md. Adapted from gates/tests/adr.test.mjs in mephistopheles4/the-pact, at 7916ddc8.
// It can't tell whether a page is true, and it knows only the words in MARK. It doesn't read a link written
// `[x](<path>)` or `[x]: path`, a citation with no link ("ADR 0008"), or a capital mark on an indented, numbered, italic or
// quoted line below a heading. A page deleted from the end of the numbers, with no row, gets past it. That TO_REWRITE
// never grows is held by review.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { posix, relative, sep } from 'node:path';
import { root } from './helpers.mjs';
import { walk } from '../scripts/lib/tree.mjs';

const README = 'docs/adr/README.md';
const RULE = `The rule is "When a decision changes" in ${README}.`;

/** Pages that still carry a mark, by the item that rewrites them. A rewrite takes its page off; nothing is ever added. */
const TO_REWRITE = {
  'GRIM-613': ['0010', '0038', '0052', '0077', '0085'],
  'GRIM-614': ['0001'],
};

/** Numbers that no page on the main branch ever had. */
const NEVER_USED = ['0057', '0058', '0059', '0063', '0064', '0069'];

/** The two pages that took one number at once. Links use the file name, so both stay; no other number may be shared. */
const SHARED = ['docs/adr/0023-multiplayer-voice-everyone-steers-talks-and-hears.md', 'docs/adr/0023-releases-come-from-conventional-titles.md'];

const PAGE = /^docs\/adr\/(\d{4})-[^/]+\.md$/;
/** Above a page's first section, any of these words with a capital. A quoted word is talk about marks, not one. */
const MARK = /(?<!["“`])\b(?:Superseded|Amended|Replaced|Reversed|No longer true)\b/;
/** Below it, only a line that starts with one: a dated line may say what changed. */
const MARK_LINE = /^(?:[-*] )?(?:\*\*)?(?:Superseded|Amended|Replaced|Reversed|No longer true)\b/m;
/** Anywhere but in "How this was decided", whose dated lines may say it: a mark inside a sentence, which names what replaced it. */
const MARK_BY = /\b(?:superseded|amended|replaced|reversed)\s+(?:in\s+part\s+)?by\s+(?:\[|ADR\b|[A-Z]+-\d|#\d|(?:issue|spec)\s+\d)/;
const DECIDED = /^## How this was decided\n[\s\S]*?(?=^## |(?![\s\S]))/m;
const LINK = /\]\(([^)\s#]+)/g;

const isMarked = text => MARK.test(text.split(/^## /m)[0]) || MARK_LINE.test(text) || MARK_BY.test(text.replace(DECIDED, ''));

/** What is wrong in `tree`, each Markdown file's text by its path: one refusal each, with its next step. */
function problems(tree, { toRewrite, neverUsed, shared }) {
  const out = [];
  const fail = (what, next) => out.push(`${what}\nNEXT: ${next} ${RULE}`);
  const pages = Object.keys(tree).filter(f => PAGE.test(f)).map(file => ({ file, n: PAGE.exec(file)[1] }));
  const rows = [...(tree[README] ?? '').matchAll(/^\| (\d{4}) \|/gm)].map(m => m[1]);

  for (const { file, n } of pages) {
    const others = pages.filter(p => p.n === n && p.file !== file);
    const isShared = shared.includes(file);
    // Once one of the shared pages is deleted, its row stands beside the page that is left.
    const isTaken = (rows.includes(n) && !(isShared && others.length === 0)) || others.some(p => !(isShared && shared.includes(p.file)));
    if (isTaken) fail(`${file} takes a number already used`, 'Give the page the next number after the highest file and the highest row in the Deleted list; or, for a page brought back, take its row off that list.');
    if (isMarked(tree[file]) && !toRewrite.includes(n)) fail(`${file} carries a line saying a later decision replaced or changed it`, 'Edit the page so it says only what holds now and drop the line, or delete the page if nothing in it holds.');
  }
  for (const n of toRewrite) {
    if (!pages.some(p => p.n === n && isMarked(tree[p.file]))) fail(`ADR ${n} is on the list of pages to rewrite, and no page of that number carries a mark`, 'Take its number off TO_REWRITE in tests/adr.test.mjs.');
  }

  for (const [file, text] of Object.entries(tree)) {
    for (const [, link] of text.matchAll(LINK)) {
      const to = posix.join(posix.dirname(file), link);
      if (PAGE.test(to) && !(to in tree)) fail(`${file} links to ${to}, which isn't there`, 'Point the link at the page that replaced it, or make it plain text; in a dated log, link the file on GitHub at a commit that has it.');
    }
  }

  for (const file of shared) {
    const n = PAGE.exec(file)[1];
    if (!(file in tree) && !rows.includes(n)) fail(`${file} is gone, and ADR ${n} has no row in the Deleted list of ${README}`, 'Add its row: number, old title, what replaced it, date.');
  }
  const used = new Set([...pages.map(p => p.n), ...rows, ...neverUsed]);
  const last = Math.max(0, ...[...pages.map(p => p.n), ...rows].map(Number));
  for (let i = 1; i <= last; i++) {
    const n = String(i).padStart(4, '0');
    if (!used.has(n)) fail(`ADR ${n} has no page, and no row in the Deleted list of ${README}`, 'Add its row: number, old title, what replaced it, date.');
  }
  return out;
}

test('every ADR says only what holds, every link to one leads to a page, and every deleted one has a row', () => {
  const files = walk(root).files.map(f => relative(root, f).split(sep).join('/')).filter(f => f.endsWith('.md'));
  assert.ok(files.includes(README) && files.some(f => PAGE.test(f)), 'control: the README and the pages were found');
  const tree = Object.fromEntries(files.map(f => [f, readFileSync(`${root}/${f}`, 'utf8').replaceAll('\r\n', '\n')]));
  assert.deepEqual(problems(tree, { toRewrite: Object.values(TO_REWRITE).flat(), neverUsed: NEVER_USED, shared: SHARED }), []);
});

{
  const A = 'docs/adr/0001-a.md';
  const base = () => ({
    [README]: '# Decision records\n\n## Deleted\n\n| 0002 | Old | [0003](0003-c.md) | 2026-01-01 |\n',
    [A]: '# A\n\nReplaces ADR 0002. The file is replaced by a rename. A page used to say "Superseded by" at its top.\n\n## Why\n\nIt was superseded by habit.\n\n## How this was decided\n\n- **2026-01-01.** Amended by X-1: the name, replaced by X-2.\n',
    'docs/adr/0003-c.md': '# C\n\nAmended by [ADR 0001](0001-a.md): not rewritten yet.\n',
    'docs/adr/0005-e.md': '# E\n',
    'docs/adr/0006-one.md': '# One\n',
    'docs/adr/0006-two.md': '# Two\n',
    'docs/logs/old.md': 'See [ADR 0001](../adr/0001-a.md#why) and [ADR 0002](https://github.com/o/r/blob/abc/docs/adr/0002-b.md).\n',
  });
  const run = tree => problems(tree, { toRewrite: ['0003'], neverUsed: ['0004'], shared: ['docs/adr/0006-one.md', 'docs/adr/0006-two.md'] });
  const opens = line => ({ [A]: `# A\n\n${line}\n` });
  const marked = /^docs\/adr\/0001-a\.md carries a line .*\nNEXT: Edit the page/;
  const taken = /takes a number already used\nNEXT: Give the page the next number/;
  const listed = /^ADR 0003 is on the list of pages to rewrite, .*\nNEXT: Take its number off/;
  // Each case's files go over the base's, and `undefined` takes a file away. `says` is each refusal, in order.
  const cases = {
    'the old habit': { plant: opens('Superseded in part by [ADR 0003](0003-c.md).'), says: [marked] },
    'a mark in the middle of its line': { plant: opens('X-1. Reversed by [ADR 0003](0003-c.md).'), says: [marked] },
    'a mark in part': { plant: opens('Its second half is superseded in part by ADR 0003.'), says: [marked] },
    'a mark inside a sentence below a heading': { plant: opens('Text.\n\n## Why\n\nOne. (Partly superseded by issue 4 on that.)\n\n## How this was decided\n\n- **2026-01-01.** X-1.'), says: [marked] },
    'a mark wrapped over two lines': { plant: opens('(Partly superseded by\n[ADR 0003](0003-c.md).)'), says: [marked] },
    'a mark that names an item': { plant: opens('The folder is reversed by X-1.'), says: [marked] },
    'a mark below a heading': { plant: opens('Text.\n\n## Status\n\nReplaced by [ADR 0003](0003-c.md).'), says: [marked] },
    'an undated bullet': { plant: opens('Text.\n\n## How this was decided\n\n- **No longer true above:** the name.'), says: [marked] },
    'a rewritten page still listed': { plant: { 'docs/adr/0003-c.md': '# C\n' }, says: [listed] },
    'a listed page deleted with its row': { plant: { 'docs/adr/0003-c.md': undefined, [README]: '| 0002 | Old | 0005 | 2026-01-01 |\n| 0003 | C | 0005 | 2026-01-01 |\n' }, says: [listed] },
    'a link to a deleted page': { plant: { 'docs/logs/old.md': 'See [ADR 0002](../adr/0002-b.md#why).\n' }, says: [/^docs\/logs\/old\.md links to docs\/adr\/0002-b\.md, which isn't there\nNEXT: Point the link/] },
    'a page deleted with no row': { plant: { [README]: '# Decision records\n' }, says: [/^ADR 0002 has no page, and no row .*\nNEXT: Add its row/] },
    'one of the shared pages deleted with no row': { plant: { 'docs/adr/0006-two.md': undefined }, says: [/^docs\/adr\/0006-two\.md is gone, .*\nNEXT: Add its row/] },
    'a link to a shared page deleted with its row': { plant: { 'docs/adr/0006-two.md': undefined, [README]: '| 0002 | Old | 0003 | 2026-01-01 |\n| 0006 | Two | 0005 | 2026-01-01 |\n', 'docs/logs/old.md': '[Two](../adr/0006-two.md)\n' }, says: [/^docs\/logs\/old\.md links to docs\/adr\/0006-two\.md/] },
    "a deleted page's number used again": { plant: { 'docs/adr/0002-new.md': '# New\n' }, says: [taken] },
    'two pages with one number': { plant: { 'docs/adr/0005-f.md': '# F\n' }, says: [taken, taken] },
    'a third page on the shared number': { plant: { 'docs/adr/0006-three.md': '# Three\n' }, says: [taken, taken, taken] },
  };
  for (const [name, { plant, says }] of Object.entries(cases)) {
    test(`the check fails on ${name}, and names the next step`, () => {
      const got = run(Object.fromEntries(Object.entries({ ...base(), ...plant }).filter(([, text]) => text !== undefined)));
      assert.equal(got.length, says.length, got.join('\n'));
      for (const [i, one] of says.entries()) assert.match(got[i], one);
      for (const one of got) assert.ok(one.endsWith(RULE), one);
    });
  }
}
