// Each part's folder under docs/spec/ holds its four documents, and the index
// links each one (docs/spec/README.md, "A part's four documents").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'spec');
const DOCS = ['01-philosophy.md', '02-design-patterns.md', '03-modules.md', '04-claims.md'];

// One problem for each fault: `parts` is each folder's file names by its name.
function problems({ parts, readme }: { parts: Record<string, string[]>; readme: string }) {
  const out = [];
  for (const [part, names] of Object.entries(parts)) {
    for (const d of DOCS) {
      if (!names.includes(d)) out.push(`docs/spec/${part}/${d}: missing\nNEXT: Write it, or remove the part's folder.`);
      else if (!readme.includes(`(${part}/${d})`)) out.push(`docs/spec/${part}/${d}: no link in docs/spec/README.md\nNEXT: Link it from the part's line under "## Parts".`);
    }
  }
  return out;
}

test('each part under docs/spec has its four documents, linked from the README', () => {
  const parts = Object.fromEntries(readdirSync(dir, { withFileTypes: true })
    .filter(e => e.isDirectory()).map(e => [e.name, readdirSync(join(dir, e.name))]));
  assert.ok(Object.keys(parts).length, 'docs/spec has no part folder');
  assert.deepEqual(problems({ parts, readme: readFileSync(join(dir, 'README.md'), 'utf8') }), []);
});

test('a missing document and one with no link are each a problem with its next step', () => {
  const whole = { parts: { one: DOCS }, readme: DOCS.map(d => `[x](one/${d})`).join(' ') };
  assert.deepEqual(problems(whole), []);
  for (const [change, what] of [
    [{ parts: { one: DOCS.slice(1) } }, 'docs/spec/one/01-philosophy.md: missing'],
    [{ readme: whole.readme.replace('one/04', 'two/04') }, 'docs/spec/one/04-claims.md: no link in docs/spec/README.md'],
  ] satisfies [{ parts?: Record<string, string[]>; readme?: string }, string][]) {
    const found = problems({ ...whole, ...change }).map(p => p.split('\nNEXT: '));
    assert.deepEqual(found.map(p => p[0]), [what]);
    assert.ok(found[0][1], `${what}: no NEXT: line`);
  }
});
