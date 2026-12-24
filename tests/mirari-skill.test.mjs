// Tests of the mirari skill's files (docs/spec/mirari/04-claims.md): the two
// settings that keep an app from starting it on its own, and the made-up entries
// that show the ledger's form. What the prose says is not held here.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = file => readFileSync(new URL(`../skills/mirari/${file}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');

test('mirari C1: neither Claude Code nor Codex may start the skill on its own', () => {
  const front = /^---\n([\s\S]*?)\n---\n/.exec(read('SKILL.md'))[1];
  assert.match(front, /^disable-model-invocation: true$/m);
  assert.equal(read('agents/openai.yaml'), 'policy:\n  allow_implicit_invocation: false\n');
});

test('mirari C4: each example entry parses and holds the documented fields, in order, with values the table allows', () => {
  const text = read('references/ledger.md');
  const fields = [...text.matchAll(/^\| `(\w+)` \|/gm)].map(m => m[1]);
  assert.deepEqual(fields, ['v', 'date', 'chat', 'by', 'words', 'kind', 'move', 'question', 'note', 'outcome', 'crossed_out']);
  const entries = /^```json\n([\s\S]*?)\n```$/m.exec(text)[1].split('\n').map(line => {
    const entry = JSON.parse(line);
    // The search for one app's lines needs the form with no spaces.
    assert.equal(JSON.stringify(entry), line);
    return entry;
  });
  assert.deepEqual(entries.map(e => e.kind), ['sharp', 'question', 'move', 'doubt']);
  const questions = ['information', 'events', 'boundaries', 'building blocks', 'delivery', 'people', 'talk', null];
  for (const entry of entries) {
    assert.deepEqual(Object.keys(entry), fields);
    assert.equal(entry.v, 1);
    assert.match(entry.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(entry.chat, /^[a-z-]+:\S+$/);
    assert.ok(['person', 'agent'].includes(entry.by), entry.by);
    assert.ok(questions.includes(entry.question), entry.question);
    assert.equal(typeof entry.crossed_out, 'boolean');
  }
});
